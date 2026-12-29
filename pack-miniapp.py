"""从 Git 提交生成可直接导入 Flow Spaces 的 Mini App ZIP。"""
import argparse
import io
import json
import re
import subprocess
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parent
FIELDS = {
    "id", "name", "description", "version", "type", "tags", "mainFile",
    "enabledPlugins", "enabledWorkflows", "pagedConfigs", "devices",
    "requireLogin", "enableAgents", "agentChatPlacement", "icon", "avatarUrl", "backgroundUrl",
}
AGENT_FIELDS = {"id", "name", "avatar", "systemPrompt", "suggestions", "tools"}
ASSETS = {"icon.png", "icon.svg", "avatar.png", "background.png", "cover.jpg", "cover.png"}


def portable_manifest(manifest):
    result = {k: v for k, v in manifest.items() if k in FIELDS}
    if "agents" in manifest:
        result["agents"] = [
            {k: v for k, v in agent.items() if k in AGENT_FIELDS}
            for agent in manifest["agents"]
        ]
    return result


def is_source(path):
    parts = path.lower().split("/")
    return (
        parts[0] == "src"
        and not any(p.startswith(".") or p in {
            "data", "configs", "chat", "tmp", "cache", "node_modules", "uploads"
        } for p in parts)
        and Path(path).suffix.lower() in {
            ".js", ".jsx", ".ts", ".tsx", ".css", ".html", ".svg", ".png",
            ".jpg", ".jpeg", ".webp", ".woff", ".woff2",
        }
    )


def pack(app):
    if not re.fullmatch(r"[a-zA-Z0-9_-]+", app):
        raise ValueError("应用 ID 格式错误")
    # 从已提交的版本读取，避免将本地运行数据或未提交的配置带入发布包。
    snapshot = subprocess.check_output(
        ["git", "archive", "--format=zip", f"HEAD:{app}"], cwd=ROOT
    )
    with ZipFile(io.BytesIO(snapshot)) as source:
        manifest = portable_manifest(json.loads(source.read("manifest.json")))
        version = manifest["version"]
        if manifest["id"] != app or not re.fullmatch(r"[0-9A-Za-z._+-]+", version):
            raise ValueError("应用 ID 或版本号无效")
        files = [p for p in source.namelist() if p in ASSETS or is_source(p)]
        if "src/" + manifest["mainFile"] not in files:
            raise ValueError("缺少应用入口文件")
        target = ROOT / "exports" / f"{app}-{version}.zip"
        target.parent.mkdir(exist_ok=True)
        with ZipFile(target, "w", compression=ZIP_DEFLATED) as archive:
            archive.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2))
            for path in files:
                archive.writestr(path, source.read(path))
    return target


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("app", nargs="?", default="ai_image_video", help="应用 ID")
    try:
        print(pack(parser.parse_args().app))
    except (ValueError, KeyError, subprocess.CalledProcessError) as error:
        parser.error(str(error))
