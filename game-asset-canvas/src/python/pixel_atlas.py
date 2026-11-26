"""Pixel Art Atlas 的安全安装、校验与 JSON 搜索命令。"""
import argparse
import base64
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import stat
import sys
import tempfile
import time
import urllib.request
import zipfile

DATA_URL = "https://huggingface.co/datasets/Angais/pixel-art-atlas-1.4m/resolve/main/pixel-art-16x16-1.4m.zip"
DATA_SIZE = 259319416
DATA_SHA256 = "6c9771d1f0db422d7f360f3104bef1fc3cfebf87b6caba2dc7b1a6c1bcb7f24b"
FILES = ("tokens.npy", "palette.npy", "captions.json", "objects.json")


def emit(value):
    print(json.dumps(value, ensure_ascii=True), flush=True)


def download(url, target, expected_size, expected_sha256, timeout=60, total_timeout=1800):
    """只在大小、摘要均通过后发布下载文件，失败删除半成品。"""
    target = Path(target)
    part = target.with_name(target.name + ".part")
    digest = hashlib.sha256()
    size = 0
    started = time.monotonic()
    last_progress = -1
    try:
        with urllib.request.urlopen(url, timeout=timeout) as response, part.open("wb") as out:
            while True:
                if time.monotonic() - started > total_timeout:
                    raise TimeoutError("数据下载总时限已到")
                chunk = response.read(1024 * 1024)
                if not chunk:
                    break
                size += len(chunk)
                if size > expected_size:
                    raise ValueError("下载大小超过预期")
                out.write(chunk)
                digest.update(chunk)
                progress = int(size * 100 / expected_size)
                if progress != last_progress:
                    emit({"stage": "download", "progress": 25 + int(progress * .55), "message": "正在下载数据集"})
                    last_progress = progress
            out.flush()
            os.fsync(out.fileno())
        if size != expected_size or digest.hexdigest() != expected_sha256:
            raise ValueError("数据下载大小或 SHA-256 校验失败")
        os.replace(part, target)
    finally:
        part.unlink(missing_ok=True)


def extract(archive, destination):
    """先检查所有路径和解压体积，仅复制四个必需文件，ZIP CRC 同时验证。"""
    destination = Path(destination)
    destination.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(archive) as zf:
        if len(zf.infolist()) > 100:
            raise ValueError("ZIP 文件项过多")
        selected = {}
        total = 0
        for info in zf.infolist():
            path = PurePosixPath(info.filename.replace("\\", "/"))
            mode = info.external_attr >> 16
            if path.is_absolute() or ".." in path.parts or ":" in info.filename or stat.S_ISLNK(mode):
                raise ValueError("ZIP 含不安全路径或符号链接")
            total += info.file_size
            if total > 4 * 1024**3:
                raise ValueError("ZIP 解压体积超限")
            if path.name in FILES and not info.is_dir():
                if path.name in selected:
                    raise ValueError("ZIP 含重复必需文件")
                selected[path.name] = info
        if set(selected) != set(FILES):
            raise ValueError("ZIP 缺少必需数据文件")
        for name, info in selected.items():
            with zf.open(info) as source, (destination / name).open("wb") as output:
                shutil.copyfileobj(source, output, 1024 * 1024)


class Atlas:
    def __init__(self, directory):
        import numpy as np
        self.np = np
        directory = Path(directory)
        self.tokens = np.load(directory / "tokens.npy", mmap_mode="r", allow_pickle=False)
        self.palette = np.load(directory / "palette.npy", allow_pickle=False)
        with (directory / "captions.json").open(encoding="utf-8") as stream:
            self.captions = json.load(stream)
        with (directory / "objects.json").open(encoding="utf-8") as stream:
            self.subjects = json.load(stream)
        if self.tokens.ndim not in (2, 3) or self.tokens.shape[0] == 0 or self.tokens[0].size != 256:
            raise ValueError("tokens 必须每行包含 256 个像素")
        if self.tokens.dtype.kind not in "ui" or self.palette.dtype != np.uint8 or self.palette.ndim != 2 or self.palette.shape[1] != 3:
            raise ValueError("tokens/palette 数据类型或形状不合法")
        count = len(self.tokens)
        if not isinstance(self.captions, list) or not isinstance(self.subjects, list) or len(self.captions) != count or len(self.subjects) != count:
            raise ValueError("caption/subject 数量与 tokens 不一致")
        if any(not isinstance(x, str) for x in self.captions) or any(not isinstance(x, str) for x in self.subjects):
            raise ValueError("caption/subject 必须是字符串列表")
        # 按块扫描完整索引范围，避免只验证第一张后错误地进入 ready。
        for start in range(0, count, 8192):
            block = self.tokens[start:start + 8192]
            if int(block.min()) < 0 or int(block.max()) >= len(self.palette):
                raise ValueError("tokens 包含越界的调色板索引")
        self.png(0)

    def close(self):
        tokens = getattr(self, "tokens", None)
        if tokens is not None and getattr(tokens, "_mmap", None) is not None:
            tokens._mmap.close()
            self.tokens = None

    def __del__(self):
        self.close()

    def png(self, index):
        from PIL import Image
        np = self.np
        pixels = self.tokens[index].reshape(16, 16)
        rgba = np.dstack((self.palette[pixels], (pixels != 0).astype("uint8") * 255))
        output = io.BytesIO()
        Image.fromarray(rgba).save(output, format="PNG")
        return "data:image/png;base64," + base64.b64encode(output.getvalue()).decode("ascii")

    def search(self, keyword, search_in="both", max_results=50):
        if search_in not in ("both", "caption", "subject"):
            raise ValueError("searchIn 必须为 both/caption/subject")
        keyword = keyword.strip()
        if not keyword or len(keyword) > 500:
            raise ValueError("关键词不能为空且不能超过 500 字符")
        limit = max(1, min(100, int(max_results)))
        needle = keyword.casefold()
        results = []
        total = 0
        for index, (caption, subject) in enumerate(zip(self.captions, self.subjects)):
            match = ((search_in != "subject" and needle in caption.casefold()) or
                     (search_in != "caption" and needle in subject.casefold()))
            if match:
                total += 1
                if len(results) < limit:
                    results.append({"index": index, "caption": caption, "subject": subject, "url": self.png(index)})
        return {"results": results, "total": total, "keyword": keyword, "searchIn": search_in, "maxResults": limit}


def install(directory):
    directory = Path(directory)
    archive = directory / "pixel-art-16x16-1.4m.zip"
    download(DATA_URL, archive, DATA_SIZE, DATA_SHA256)
    emit({"stage": "extract", "progress": 82, "message": "正在安全解压数据"})
    # 数据永远发布到新目录；旧数据不在校验前被覆盖。
    with tempfile.TemporaryDirectory(prefix="atlas-staging-", dir=directory) as staging:
        extract(archive, staging)
        emit({"stage": "validate", "progress": 92, "message": "正在实际加载并校验数据"})
        atlas = Atlas(staging)
        count = len(atlas.tokens)
        atlas.close()
        del atlas  # Windows 下释放 mmap 后才能移动目录。
        destination = directory / ("data-" + str(time.time_ns()))
        os.replace(staging, destination)
    archive.unlink(missing_ok=True)
    return {"dataDir": str(destination), "count": count}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=("install", "validate", "search"))
    parser.add_argument("--directory", required=True)
    args = parser.parse_args()
    if args.command == "install":
        emit({"result": install(args.directory)})
    else:
        atlas = Atlas(args.directory)
        if args.command == "validate":
            emit({"result": {"count": len(atlas.tokens)}})
        else:
            request = json.load(sys.stdin)
            emit({"result": atlas.search(request.get("keyword", ""), request.get("searchIn", "both"), request.get("maxResults", 50))})


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
