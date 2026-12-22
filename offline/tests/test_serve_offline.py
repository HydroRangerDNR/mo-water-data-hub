"""
Tests for the offline copy's local web server (offline/serve_offline.py)
and the script that builds the download package (offline/build_offline_zip.py).

The server is started on a free port with a small test folder, then asked
for files the way a web browser asks: whole files, and pieces ("range
requests") such as the background map uses. Each answer is checked:
status, headers and the exact bytes.

Run from the top folder of the repository:
    python -m unittest discover -s offline/tests -t . -v
"""

import http.client
import os
import shutil
import tempfile
import threading
import unittest
import zipfile
from pathlib import Path

from offline import build_offline_zip, serve_offline

# A test "map" file: 100,000 bytes, each byte different from its neighbor,
# so a piece sent from the wrong place in the file is noticed.
MAP_BYTES = bytes(i % 251 for i in range(100_000))


class LocalServerTests(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.folder = Path(tempfile.mkdtemp())
        (cls.folder / "index.html").write_text("<!doctype html><title>Hub</title>", encoding="utf-8")
        (cls.folder / "basemap").mkdir()
        (cls.folder / "basemap" / "missouri.pmtiles").write_bytes(MAP_BYTES)
        (cls.folder / "data").mkdir()
        (cls.folder / "data" / "manifest.json").write_text('{"refreshed_utc": "2026-12-22T00:00:00Z"}', encoding="utf-8")
        for name in ("app.js", "pyodide.asm.mjs", "pyodide.asm.wasm", "manifest.webmanifest", "empty.txt"):
            (cls.folder / name).write_bytes(b"" if name == "empty.txt" else b"x")
        # Port 0: the computer picks a free port.
        cls.server = serve_offline.make_server(cls.folder, 0, offline_copy=True)
        cls.port = cls.server.server_address[1]
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        shutil.rmtree(cls.folder, ignore_errors=True)

    def ask(self, path, headers=None, method="GET"):
        """Ask the server for a path; returns (status, headers, body)."""
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        try:
            connection.request(method, path, headers=headers or {})
            response = connection.getresponse()
            return response.status, {k.lower(): v for k, v in response.getheaders()}, response.read()
        finally:
            connection.close()

    # ---- Safety -------------------------------------------------------------------------

    def test_listens_on_this_computer_only(self):
        self.assertEqual(self.server.server_address[0], "127.0.0.1")

    def test_refuses_other_web_addresses(self):
        status, _, _ = self.ask("/index.html", {"Host": "example.com"})
        self.assertEqual(status, 403)
        status, _, _ = self.ask("/index.html", {"Host": f"localhost:{self.port}"})
        self.assertEqual(status, 200)

    def test_stays_inside_the_site_folder(self):
        status, _, _ = self.ask("/../../etc/passwd")
        self.assertEqual(status, 404)
        status, _, _ = self.ask("/%2e%2e/%2e%2e/etc/passwd")
        self.assertEqual(status, 404)

    def test_never_lists_a_folder(self):
        status, _, body = self.ask("/basemap/")
        self.assertEqual(status, 404)
        self.assertNotIn(b"missouri.pmtiles", body)

    def test_refuses_changes(self):
        status, _, _ = self.ask("/index.html", method="POST")
        self.assertEqual(status, 501)

    # ---- Whole files ------------------------------------------------------------------------

    def test_main_page(self):
        status, headers, body = self.ask("/")
        self.assertEqual(status, 200)
        self.assertIn(b"<title>Hub</title>", body)
        self.assertTrue(headers["content-type"].startswith("text/html"))

    def test_whole_file(self):
        status, headers, body = self.ask("/basemap/missouri.pmtiles")
        self.assertEqual(status, 200)
        self.assertEqual(body, MAP_BYTES)
        self.assertEqual(headers["content-length"], str(len(MAP_BYTES)))
        self.assertEqual(headers["accept-ranges"], "bytes")

    def test_marks_answers_as_offline_copy(self):
        _, headers, _ = self.ask("/data/manifest.json")
        self.assertEqual(headers.get("x-hub-offline-copy"), "1")
        self.assertEqual(headers.get("x-content-type-options"), "nosniff")

    def test_file_types(self):
        expected = {
            "/app.js": "text/javascript",
            "/pyodide.asm.mjs": "text/javascript",
            "/pyodide.asm.wasm": "application/wasm",
            "/manifest.webmanifest": "application/manifest+json",
            "/data/manifest.json": "application/json",
        }
        for path, file_type in expected.items():
            _, headers, _ = self.ask(path)
            self.assertTrue(headers["content-type"].startswith(file_type), path)

    def test_missing_file(self):
        status, _, _ = self.ask("/sw.js")
        self.assertEqual(status, 404)

    # ---- Pieces of a file (range requests) -----------------------------------------------------

    def test_first_piece(self):
        status, headers, body = self.ask("/basemap/missouri.pmtiles", {"Range": "bytes=0-16383"})
        self.assertEqual(status, 206)
        self.assertEqual(body, MAP_BYTES[:16384])
        self.assertEqual(headers["content-range"], f"bytes 0-16383/{len(MAP_BYTES)}")
        self.assertEqual(headers["content-length"], "16384")

    def test_piece_in_the_middle(self):
        status, headers, body = self.ask("/basemap/missouri.pmtiles", {"Range": "bytes=50000-50099"})
        self.assertEqual(status, 206)
        self.assertEqual(body, MAP_BYTES[50000:50100])
        self.assertEqual(headers["content-range"], f"bytes 50000-50099/{len(MAP_BYTES)}")

    def test_piece_to_the_end(self):
        status, headers, body = self.ask("/basemap/missouri.pmtiles", {"Range": "bytes=99990-"})
        self.assertEqual(status, 206)
        self.assertEqual(body, MAP_BYTES[99990:])
        self.assertEqual(headers["content-range"], f"bytes 99990-99999/{len(MAP_BYTES)}")

    def test_last_bytes(self):
        status, headers, body = self.ask("/basemap/missouri.pmtiles", {"Range": "bytes=-10"})
        self.assertEqual(status, 206)
        self.assertEqual(body, MAP_BYTES[-10:])
        self.assertEqual(headers["content-range"], f"bytes 99990-99999/{len(MAP_BYTES)}")

    def test_piece_running_past_the_end_is_cut_at_the_end(self):
        status, headers, body = self.ask("/basemap/missouri.pmtiles", {"Range": "bytes=99000-200000"})
        self.assertEqual(status, 206)
        self.assertEqual(body, MAP_BYTES[99000:])
        self.assertEqual(headers["content-range"], f"bytes 99000-99999/{len(MAP_BYTES)}")

    def test_piece_past_the_end(self):
        status, headers, body = self.ask("/basemap/missouri.pmtiles", {"Range": "bytes=100000-100010"})
        self.assertEqual(status, 416)
        self.assertEqual(headers["content-range"], f"bytes */{len(MAP_BYTES)}")
        self.assertEqual(body, b"")

    def test_several_pieces_at_once_get_the_whole_file(self):
        status, _, body = self.ask("/basemap/missouri.pmtiles", {"Range": "bytes=0-9,20-29"})
        self.assertEqual(status, 200)
        self.assertEqual(body, MAP_BYTES)

    def test_piece_headers_only(self):
        status, headers, body = self.ask("/basemap/missouri.pmtiles", {"Range": "bytes=0-99"}, method="HEAD")
        self.assertEqual(status, 206)
        self.assertEqual(headers["content-length"], "100")
        self.assertEqual(body, b"")

    def test_empty_file(self):
        status, headers, body = self.ask("/empty.txt")
        self.assertEqual(status, 200)
        self.assertEqual(body, b"")
        status, _, _ = self.ask("/empty.txt", {"Range": "bytes=0-10"})
        self.assertEqual(status, 416)


class ByteRangeTests(unittest.TestCase):
    """The Range header reading on its own."""

    def test_forms(self):
        self.assertIsNone(serve_offline.byte_range(None, 100))
        self.assertIsNone(serve_offline.byte_range("bytes=-", 100))
        self.assertIsNone(serve_offline.byte_range("items=0-5", 100))
        self.assertEqual(serve_offline.byte_range("bytes=0-0", 100), (0, 0))
        self.assertEqual(serve_offline.byte_range("bytes=10-", 100), (10, 99))
        self.assertEqual(serve_offline.byte_range("bytes=-200", 100), (0, 99))
        self.assertEqual(serve_offline.byte_range("bytes=-0", 100), "unsatisfiable")
        self.assertEqual(serve_offline.byte_range("bytes=5-4", 100), "unsatisfiable")


class PackageTests(unittest.TestCase):
    """The download package, built from a small test site."""

    def setUp(self):
        self.folder = Path(tempfile.mkdtemp())
        site = self.folder / "site"
        (site / "data" / "history" / "gages").mkdir(parents=True)
        (site / "basemap").mkdir()
        (site / "index.html").write_text("<!doctype html>", encoding="utf-8")
        (site / "sw.js").write_text("// service worker", encoding="utf-8")
        (site / "data" / "manifest.json").write_text('{"refreshed_utc": "2026-12-21T23:56:00Z"}', encoding="utf-8")
        (site / "data" / "history" / "gages" / "USGS-1.json").write_text("{}", encoding="utf-8")
        (site / "basemap" / "missouri.pmtiles").write_bytes(MAP_BYTES)
        (site / "py" / "analysis").mkdir(parents=True)
        (site / "py" / "analysis" / "query.py").write_text("# analysis", encoding="utf-8")
        self.zip_path = build_offline_zip.build(site, self.folder / "package.zip")

    def tearDown(self):
        shutil.rmtree(self.folder, ignore_errors=True)

    def test_contents(self):
        top = build_offline_zip.TOP
        with zipfile.ZipFile(self.zip_path) as archive:
            names = set(archive.namelist())
            for name in ("Start Water Data Hub.bat", "start.sh", "README-OFFLINE.txt", "server/serve_offline.py",
                         "server/serve_offline.ps1", "site/index.html", "site/data/manifest.json",
                         "site/data/history/gages/USGS-1.json", "site/basemap/missouri.pmtiles"):
                self.assertIn(f"{top}/{name}", names)
            # The service worker is left out of the offline copy.
            self.assertNotIn(f"{top}/site/sw.js", names)
            # The map is stored unchanged.
            self.assertEqual(archive.read(f"{top}/site/basemap/missouri.pmtiles"), MAP_BYTES)

    def test_windows_files_have_windows_line_endings(self):
        with zipfile.ZipFile(self.zip_path) as archive:
            for name in ("Start Water Data Hub.bat", "server/serve_offline.ps1", "README-OFFLINE.txt"):
                data = archive.read(f"{build_offline_zip.TOP}/{name}")
                self.assertEqual(data.count(b"\n"), data.count(b"\r\n"), name)
                self.assertTrue(data.isascii(), f"{name} must be plain ASCII for Windows tools")

    def test_start_script_is_runnable_and_has_unix_line_endings(self):
        with zipfile.ZipFile(self.zip_path) as archive:
            info = archive.getinfo(f"{build_offline_zip.TOP}/start.sh")
            self.assertEqual((info.external_attr >> 16) & 0o777, 0o755)
            self.assertNotIn(b"\r\n", archive.read(info))

    def test_readme_has_the_data_date(self):
        with zipfile.ZipFile(self.zip_path) as archive:
            text = archive.read(f"{build_offline_zip.TOP}/README-OFFLINE.txt").decode("ascii")
        self.assertNotIn("{{", text)
        # 2026-12-21 23:56 UTC is 5:56 PM Central on December 21.
        self.assertIn("December 21, 2026, 5:56 PM Central", text)

    def test_unpacked_package_serves_the_site(self):
        unpacked = self.folder / "unpacked"
        with zipfile.ZipFile(self.zip_path) as archive:
            archive.extractall(unpacked)
        site = unpacked / build_offline_zip.TOP / "site"
        server = serve_offline.make_server(site, 0)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            connection = http.client.HTTPConnection("127.0.0.1", server.server_address[1], timeout=10)
            connection.request("GET", "/basemap/missouri.pmtiles", headers={"Range": "bytes=10-19"})
            response = connection.getresponse()
            self.assertEqual(response.status, 206)
            self.assertEqual(response.read(), MAP_BYTES[10:20])
            connection.close()
        finally:
            server.shutdown()
            server.server_close()


if __name__ == "__main__":
    unittest.main()
