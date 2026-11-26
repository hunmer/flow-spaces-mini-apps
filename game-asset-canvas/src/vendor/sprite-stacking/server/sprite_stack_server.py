#!/usr/bin/env python3
"""sprite-stack 本地程序：四视图 → 切片条 → 透明旋转 WebM 视频。

上游切片器是同仓库 skills/sprite-stacking/scripts/views_to_slices.py
（GitHub danielwh2/sprite-stacking），本文件是 game-asset-canvas 的
包装器（安装自检 / 切片 / 渲染），安装布局：

  <installDir>/skills/sprite-stacking/scripts/views_to_slices.py
  <installDir>/server/sprite_stack_server.py
  <installDir>/server/requirements.txt
  <installDir>/output/            运行产物（slices.png / check.png / turntable.webm）

子命令：
  install --directory DIR   依赖自检 + ffmpeg 可用 + 渲染冒烟测试
  validate --directory DIR  轻量校验（import + ffmpeg 存在）
  carve                     stdin JSON { directory, image, params } → 切片条 + 检查图（可选法线/自发光切片条）
  render                    stdin JSON { directory, slices, params } → 透明 WebM（output='video'，默认）或 N 方向横拼 sprite sheet PNG（output='sheet'）

stdout 协议：每行一个 JSON 对象；进度事件 { stage, message, progress }；
最后一行 { result: { ... } }。大二进制一律写 output/ 目录，result 只带
绝对路径（宿主对 stdout 有 4MB 上限，见 local-python-program.cjs）。
进度事件同时镜像到 output/progress.json（宿主轮询用）。
"""

import argparse
import base64
import io
import json
import shutil
import subprocess
import sys
import tempfile
import traceback
from pathlib import Path

import numpy as np
from PIL import Image

# 上游切片器与本脚本一起被复制进安装目录，按相对结构定位并导入。
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "skills" / "sprite-stacking" / "scripts"))

from views_to_slices import compute_normals, detect_emissive, render_stack_image, thin_runs, views_to_slices as carve_volume  # noqa: E402

NEAREST = getattr(getattr(Image, "Resampling", Image), "NEAREST")

# 进度镜像文件（output_dir() 设置）：emit() 时同步写一份 JSON 到磁盘，
# 供宿主 sprite_stack_progress 轻量轮询（无需排队进 Python）。
PROGRESS_PATH = None


def emit(stage, message, progress, **extra):
    event = {"stage": stage, "message": message, "progress": int(progress), **extra}
    print(json.dumps(event), flush=True)
    if PROGRESS_PATH is not None:
        try:
            PROGRESS_PATH.write_text(json.dumps(event, ensure_ascii=False), encoding="utf-8")
        except OSError:
            pass


def finish(**payload):
    print(json.dumps({"result": payload}), flush=True)


def clamp(value, low, high, default):
    try:
        number = float(value)
    except (TypeError, ValueError):
        number = float(default)
    return min(high, max(low, number))


def int_clamp(value, low, high, default):
    return int(round(clamp(value, low, high, default)))


def output_dir(directory):
    """准备（并清空）本次运行的输出目录，并挂上进度镜像文件。"""
    global PROGRESS_PATH
    target = Path(directory) / "output"
    target.mkdir(parents=True, exist_ok=True)
    for child in target.iterdir():
        try:
            if child.is_file() or child.is_symlink():
                child.unlink()
        except OSError:
            pass
    PROGRESS_PATH = target / "progress.json"
    return target


def decode_data_url(text, field):
    if not isinstance(text, str) or not text.startswith("data:") or "," not in text:
        raise ValueError(f"{field} 必须是 data URL（data:image/png;base64,...）")
    try:
        return base64.b64decode(text.split(",", 1)[1])
    except Exception as error:
        raise ValueError(f"{field} base64 解码失败：{error}") from error


def load_rgba(data_url, field):
    image = Image.open(io.BytesIO(decode_data_url(data_url, field))).convert("RGBA")
    array = np.array(image)
    if array.ndim != 3 or array.shape[2] != 4:
        raise ValueError(f"{field} 不是有效的 RGBA 图像")
    return array


def ffmpeg_exe():
    import imageio_ffmpeg

    exe = imageio_ffmpeg.get_ffmpeg_exe()
    if not exe or not Path(exe).exists():
        raise RuntimeError("imageio-ffmpeg 未提供可用的 ffmpeg 可执行文件")
    return exe


# ---------------------------------------------------------------- install / validate


def cmd_install(directory):
    emit("install", "正在验证 Python 依赖…", 20)
    exe = ffmpeg_exe()
    emit("install", "正在检查 ffmpeg…", 45)
    probe = subprocess.run([exe, "-version"], capture_output=True, text=True, timeout=90)
    if probe.returncode != 0:
        raise RuntimeError("ffmpeg -version 探测失败")
    version = (probe.stdout or "").splitlines()[0] if (probe.stdout or "").strip() else "ffmpeg"
    emit("install", "正在做渲染冒烟测试…", 75)
    volume = np.zeros((2, 8, 8, 4), dtype=np.uint8)
    volume[..., :3] = 200
    volume[..., 3] = 255
    frame = render_stack_image(volume, 45.0, squash=0.75, spacing=1.0, shadow=False, outline=True)
    if frame.width < 8 or frame.height < 8:
        raise RuntimeError("渲染冒烟测试失败")
    emit("install", "安装自检完成", 95)
    finish(ok=True, ffmpeg=version, output=str(output_dir(directory)))


def cmd_validate(directory):
    exe = ffmpeg_exe()
    if not Path(directory).is_dir():
        raise RuntimeError(f"安装目录不存在：{directory}")
    finish(ok=True, ffmpeg=Path(exe).name)


# ---------------------------------------------------------------- carve


def build_check_sheet(volume, views):
    """检查图：上行 = 切片器对齐后的四视图；下行 = 0/90/180/270 渲染帧。"""
    view_cells = []
    cell = 96
    for view in views:
        image = Image.fromarray(np.ascontiguousarray(view))
        canvas = Image.new("RGBA", (cell, cell), (250, 250, 252, 255))
        ratio = min((cell - 8) / image.width, (cell - 8) / image.height, 1.0)
        if ratio < 1.0:
            image = image.resize((max(1, int(image.width * ratio)), max(1, int(image.height * ratio))), NEAREST)
        canvas.paste(image, ((cell - image.width) // 2, (cell - image.height) // 2), image)
        view_cells.append(canvas)
    frames = [render_stack_image(volume, angle, shadow=False, outline=True) for angle in (0, 90, 180, 270)]
    gap = 10
    top_w = cell * 4 + gap * 3
    bottom_w = sum(f.width for f in frames) + gap * 3
    width = max(top_w, bottom_w)
    height = cell + gap + max(f.height for f in frames)
    sheet = Image.new("RGBA", (width, height), (250, 250, 252, 255))
    x = 0
    for view in view_cells:
        sheet.paste(view, (x, 0), view)
        x += cell + gap
    x = 0
    for frame in frames:
        sheet.paste(frame, (x, cell + gap), frame)
        x += frame.width + gap
    return sheet


def cmd_carve():
    request = json.load(sys.stdin)
    directory = request.get("directory")
    if not isinstance(directory, str) or not directory:
        raise ValueError("缺少安装目录 directory")
    params = request.get("params") or {}
    sheet = load_rgba(request.get("image"), "image")
    emit("carve", "正在识别四视图并对齐切片…", 15)
    volume, views = carve_volume(
        sheet,
        slices=params.get("slices") if isinstance(params.get("slices"), int) else None,
        top_nose=str(params.get("topNose") or "auto"),
        side_nose=str(params.get("sideNose") or "left"),
        order=str(params.get("order") or "auto"),
        colours=int_clamp(params.get("colours"), 0, 256, 24),
        shade=clamp(params.get("shade"), 0.0, 1.0, 0.2),
        dark_thresh=int_clamp(params.get("darkThresh"), 0, 255, 70),
        bg_tol=int_clamp(params.get("bgTol"), 0, 255, 28),
        round_=bool(params.get("round")),
    )
    count, plane_h, plane_w = volume.shape[:3]
    emit("carve", f"已得到 {count} 层切片（{plane_w}×{plane_h}），正在生成切片条…", 60)
    strip = np.concatenate(list(volume), axis=1)
    out = output_dir(directory)
    slices_path = out / "slices.png"
    Image.fromarray(strip).save(slices_path)
    emit("carve", "正在生成检查图…", 80)
    check_path = out / "check.png"
    build_check_sheet(volume, views).save(check_path)
    normals_path = None
    if bool(params.get("normals")):
        emit("carve", "正在生成法线切片条…", 86)
        normals_path = out / "normals.png"
        Image.fromarray(np.concatenate(list(compute_normals(volume)), axis=1)).save(normals_path)
    emissive_path = None
    if bool(params.get("emissive")):
        emit("carve", "正在检测自发光切片条…", 90)
        emissive_path = out / "emissive.png"
        Image.fromarray(np.concatenate(list(detect_emissive(volume)), axis=1)).save(emissive_path)
    warnings = [
        f"切片 {z0}-{z1} 是 1px 细部件，旋转时会闪烁；建议把视图里的柱子/天线画到 2px 以上"
        for z0, z1 in thin_runs(volume)
    ]
    emit("carve", "切片完成", 99)
    finish(
        ok=True,
        slicesPath=str(slices_path),
        checkPath=str(check_path),
        normalsPath=str(normals_path) if normals_path else None,
        emissivePath=str(emissive_path) if emissive_path else None,
        count=int(count),
        width=int(plane_w),
        height=int(plane_h),
        warnings=warnings,
    )


# ---------------------------------------------------------------- render


def cmd_render():
    request = json.load(sys.stdin)
    directory = request.get("directory")
    if not isinstance(directory, str) or not directory:
        raise ValueError("缺少安装目录 directory")
    params = request.get("params") or {}
    strip = load_rgba(request.get("slices"), "slices")
    count = int_clamp(params.get("count"), 2, 512, 0)
    if count < 2:
        raise ValueError("count 必须是 ≥2 的整数")
    strip_h, strip_w = strip.shape[:2]
    if strip_w % count:
        raise ValueError(f"切片条宽度 {strip_w} 不能被切片数 {count} 整除")
    slice_w = strip_w // count
    volume = np.stack([np.ascontiguousarray(strip[:, i * slice_w : (i + 1) * slice_w]) for i in range(count)])

    frames = int_clamp(params.get("frames"), 1, 240, 48)
    fps = int_clamp(params.get("fps"), 1, 60, 24)
    scale = int_clamp(params.get("scale"), 1, 8, 2)
    squash = clamp(params.get("squash"), 0.2, 1.0, 0.75)
    spacing = clamp(params.get("spacing"), 0.25, 4.0, 1.0)
    shadow = bool(params.get("shadow"))
    outline = bool(params.get("outline", True))
    turn_start = clamp(params.get("turnStart"), -360.0, 360.0, 0.0)
    turn_span = clamp(params.get("turnSpan"), 15.0, 360.0, 360.0)
    crf = int_clamp(params.get("crf"), 10, 40, 20)

    out = output_dir(directory)
    work = Path(tempfile.mkdtemp(prefix="sprite-stack-"))
    output_mode = str(params.get("output") or "video")
    try:
        frame_images = []
        for index in range(frames):
            angle = turn_start + turn_span * index / frames
            frame = render_stack_image(volume, angle, squash=squash, spacing=spacing, shadow=shadow, outline=outline)
            if scale > 1:
                frame = frame.resize((frame.width * scale, frame.height * scale), NEAREST)
            if output_mode == "sheet":
                frame_images.append(frame)
            else:
                frame.save(work / f"f_{index:04d}.png")
            if index % 6 == 0 or index == frames - 1:
                emit("render", f"渲染帧 {index + 1}/{frames}", 5 + int(70 * (index + 1) / frames), frame=index + 1, frames=frames)
        if output_mode == "sheet":
            # 序列帧模式：N 方向横拼成一张 sprite sheet PNG（各帧画布同尺寸）
            frame_w, frame_h = frame_images[0].size
            sheet = Image.new("RGBA", (frame_w * frames, frame_h), (0, 0, 0, 0))
            for index, image in enumerate(frame_images):
                sheet.paste(image, (index * frame_w, 0))
            sheet_path = out / "sheet.png"
            sheet.save(sheet_path)
            emit("render", "序列图完成", 99, done=True)
            finish(
                ok=True,
                sheetPath=str(sheet_path),
                frameW=int(frame_w),
                frameH=int(frame_h),
                width=int(frame_w),
                height=int(frame_h),
                frames=frames,
                bytes=sheet_path.stat().st_size,
            )
            return
        emit("render", "正在编码透明视频（VP9 yuva420p）…", 80)
        exe = ffmpeg_exe()
        video_path = out / "turntable.webm"
        command = [
            exe, "-y", "-loglevel", "error",
            "-framerate", str(fps), "-i", str(work / "f_%04d.png"),
            "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p",
            "-crf", str(crf), "-b:v", "0",
            "-deadline", "good", "-cpu-used", "4", "-row-mt", "1",
            "-auto-alt-ref", "0",
            str(video_path),
        ]
        probe = subprocess.run(command, capture_output=True, text=True, timeout=900)
        if probe.returncode != 0:
            raise RuntimeError(f"ffmpeg 编码失败：{(probe.stderr or '').strip()[:600]}")
        if not video_path.exists() or video_path.stat().st_size == 0:
            raise RuntimeError("ffmpeg 未产出视频文件")
        emit("render", "编码完成", 97, done=True)
        finish(
            ok=True,
            videoPath=str(video_path),
            width=frame.width,
            height=frame.height,
            frames=frames,
            fps=fps,
            bytes=video_path.stat().st_size,
        )
    finally:
        shutil.rmtree(work, ignore_errors=True)


# ---------------------------------------------------------------- main


def main():
    parser = argparse.ArgumentParser(description="sprite-stack 四视图转透明旋转视频（本地渲染）")
    parser.add_argument("command", choices=["install", "validate", "carve", "render"])
    parser.add_argument("--directory", type=str, default=None, help="安装目录（install/validate 用）")
    args = parser.parse_args()
    try:
        if args.command == "install":
            cmd_install(args.directory or ".")
        elif args.command == "validate":
            cmd_validate(args.directory or ".")
        elif args.command == "carve":
            cmd_carve()
        elif args.command == "render":
            cmd_render()
    except Exception:
        traceback.print_exc()
        sys.exit(1)


if __name__ == "__main__":
    main()
