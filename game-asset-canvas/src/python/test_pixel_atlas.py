"""只使用临时目录、小数据及本机 HTTP，不访问完整数据集。"""
import base64
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from unittest.mock import patch
import zipfile

import numpy as np
from PIL import Image

SPEC = importlib.util.spec_from_file_location("pixel_atlas", Path(__file__).with_name("pixel_atlas.py"))
atlas = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(atlas)


def fixture(directory):
    tokens = np.zeros((3, 256), dtype=np.uint8)
    tokens[0, 0] = 1
    tokens[1, 1] = 2
    np.save(Path(directory) / "tokens.npy", tokens)
    np.save(Path(directory) / "palette.npy", np.array([[0, 0, 0], [255, 0, 0], [0, 255, 0]], dtype=np.uint8))
    (Path(directory) / "captions.json").write_text(json.dumps(["Red sword", "Emerald blade", "A shield"]), encoding="utf-8")
    (Path(directory) / "objects.json").write_text(json.dumps(["weapon", "SWORD", "armor"]), encoding="utf-8")


class AtlasTests(unittest.TestCase):
    def test_search_ranges_and_exact_transparency(self):
        with tempfile.TemporaryDirectory() as directory:
            fixture(directory)
            data = atlas.Atlas(directory)
            both = data.search("sWoRd")
            self.assertEqual([x["index"] for x in both["results"]], [0, 1])
            self.assertEqual([x["index"] for x in data.search("sword", "caption")["results"]], [0])
            self.assertEqual([x["index"] for x in data.search("sword", "subject")["results"]], [1])
            limited = data.search("sword", max_results=1)
            self.assertEqual(limited["total"], 2)
            self.assertEqual(len(limited["results"]), 1)
            image = Image.open(io.BytesIO(base64.b64decode(both["results"][0]["url"].split(",")[1])))
            self.assertEqual(image.size, (16, 16))
            self.assertEqual(image.getpixel((0, 0)), (255, 0, 0, 255))
            self.assertEqual(image.getpixel((1, 0)), (0, 0, 0, 0))
            self.assertEqual(data.search("not found")["results"], [])
            with self.assertRaises(ValueError):
                data.search(" ")
            with self.assertRaises(ValueError):
                data.search("a", "invalid")
            data.close()

    def test_invalid_data_never_loads(self):
        with tempfile.TemporaryDirectory() as directory:
            fixture(directory)
            bad = np.zeros((3, 256), dtype=np.int16)
            bad[2, 255] = -1
            np.save(Path(directory) / "tokens.npy", bad)
            with self.assertRaisesRegex(ValueError, "越界"):
                atlas.Atlas(directory)
            fixture(directory)
            (Path(directory) / "objects.json").write_text('["one"]', encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "数量"):
                atlas.Atlas(directory)
            fixture(directory)
            (Path(directory) / "tokens.npy").write_bytes(b"broken")
            with self.assertRaises(ValueError):
                atlas.Atlas(directory)

    def test_safe_zip_accepts_nested_data_and_rejects_attack_and_missing(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            fixture(root)
            archive = root / "fixture.zip"
            with zipfile.ZipFile(archive, "w") as zf:
                for name in atlas.FILES:
                    zf.write(root / name, "dataset/" + name)
            atlas.extract(archive, root / "out")
            self.assertEqual(len(atlas.Atlas(root / "out").tokens), 3)
            for attack in ("../outside", "/absolute", "C:/escape", "..\\outside"):
                with zipfile.ZipFile(archive, "w") as zf:
                    zf.writestr(attack, b"bad")
                with self.assertRaisesRegex(ValueError, "不安全"):
                    atlas.extract(archive, root / "bad")
            with zipfile.ZipFile(archive, "w") as zf:
                link = zipfile.ZipInfo("link")
                link.external_attr = 0o120777 << 16
                zf.writestr(link, "target")
            with self.assertRaisesRegex(ValueError, "符号链接"):
                atlas.extract(archive, root / "bad")
            with zipfile.ZipFile(archive, "w") as zf:
                zf.writestr("tokens.npy", b"data")
            with self.assertRaisesRegex(ValueError, "缺少"):
                atlas.extract(archive, root / "bad")

    def test_download_checks_digest_and_removes_part_on_error(self):
        body = b"small zip fixture"
        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                self.send_response(200)
                self.end_headers()
                self.wfile.write(body)
            def log_message(self, *args):
                pass
        server = HTTPServer(("127.0.0.1", 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with tempfile.TemporaryDirectory() as directory:
                target = Path(directory) / "data.zip"
                url = "http://127.0.0.1:%s/data" % server.server_port
                atlas.download(url, target, len(body), hashlib.sha256(body).hexdigest())
                self.assertEqual(target.read_bytes(), body)
                target.unlink()
                for size, digest in ((len(body), "0" * 64), (len(body) + 1, hashlib.sha256(body).hexdigest())):
                    with self.assertRaises(ValueError):
                        atlas.download(url, target, size, digest)
                    self.assertFalse(target.exists())
                    self.assertFalse(target.with_suffix(".zip.part").exists())
                with patch.object(atlas.urllib.request, "urlopen", side_effect=socket.timeout("timeout")):
                    with self.assertRaises(socket.timeout):
                        atlas.download(url, target, len(body), "0" * 64)
                self.assertFalse(target.with_suffix(".zip.part").exists())
        finally:
            server.shutdown()
            server.server_close()
            thread.join()

    def test_real_cli_json_stdin_stdout(self):
        with tempfile.TemporaryDirectory() as directory:
            fixture(directory)
            command = [sys.executable, "-B", str(Path(__file__).with_name("pixel_atlas.py")), "search", "--directory", directory]
            completed = subprocess.run(command, input=json.dumps({"keyword": "SWORD", "searchIn": "both", "maxResults": 1}),
                                       stdout=subprocess.PIPE, stderr=subprocess.PIPE, universal_newlines=True, timeout=30)
            self.assertEqual(completed.returncode, 0, completed.stderr)
            value = json.loads(completed.stdout)["result"]
            self.assertEqual(value["total"], 2)
            self.assertEqual(len(value["results"]), 1)
            failed = subprocess.run(command, input=json.dumps({"keyword": "a", "searchIn": "bad"}),
                                    stdout=subprocess.PIPE, stderr=subprocess.PIPE, universal_newlines=True, timeout=30)
            self.assertNotEqual(failed.returncode, 0)

    def test_installer_publishes_only_after_real_load(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source = root / "source"
            source.mkdir()
            fixture(source)
            archive = root / "small.zip"
            with zipfile.ZipFile(archive, "w") as zf:
                for name in atlas.FILES:
                    zf.write(source / name, name)
            def fake_download(url, destination, size, digest):
                Path(destination).write_bytes(archive.read_bytes())
            with patch.object(atlas, "download", fake_download):
                installed = atlas.install(root)
            self.assertEqual(installed["count"], 3)
            self.assertEqual(atlas.Atlas(installed["dataDir"]).search("sword")["total"], 2)
            self.assertFalse((root / "pixel-art-16x16-1.4m.zip").exists())


if __name__ == "__main__":
    unittest.main()
