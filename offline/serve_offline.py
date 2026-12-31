"""
Runs the Missouri Water Data Hub on this computer, with no internet needed.

What it is: a small web server, written with Python's own standard
library (nothing to install). It hands the hub's files (the "site" folder)
to the web browser on this same computer. Web browsers will not run the hub
straight from files on disk, so a server like this is needed, even offline.

Safety:
  - It answers only this computer: it listens on the address 127.0.0.1,
    which other computers cannot reach.
  - It only hands out files from the site folder. It cannot change, upload
    or delete anything, and it never lists the folder's contents.
  - It refuses requests made under any web address other than this
    computer's own (127.0.0.1 or localhost), so a website cannot use it.
  - Nothing is sent anywhere. Closing the window stops it.

The background map file is large (about 180 MB), so the map asks for it in
small pieces ("range requests", HTTP status 206). Python's simplest built-in
server cannot answer those; this one can.

Plate 8, Drawdown, is not in the offline copy (it needs an internet
connection). Any address under /drawdown/ for a file that is not in the
site folder gets a short page that says so (DRAWDOWN_NOTICE), instead of a
bare "404 File not found". In the repository, where site/drawdown/ is
present, its files are handed out as usual.

How to start it:
  Windows:      double-click "Start Water Data Hub.bat"
  Mac or Linux: run start.sh
  Or by hand:   python serve_offline.py --open
                (add --port 9000 to choose another port)

To stop it: close its window, or press Ctrl+C in it.

It also works in the repository itself, for trying the site on a laptop with
the background map: python offline/serve_offline.py --open
"""

import argparse
import email.utils
import http.server
import io
import os
import posixpath
import re
import sys
import urllib.parse
import webbrowser
from pathlib import Path

# Only this computer can reach this address.
ADDRESS = "127.0.0.1"
# The first port tried; if another program uses it, the next ones are tried.
DEFAULT_PORT = 8765
PORTS_TO_TRY = 20
# The hub's files: the "site" folder next to the folder this script is in
# (in the download package and in the repository alike).
DEFAULT_SITE = Path(__file__).resolve().parent.parent / "site"

# The type of each kind of file, so the browser knows how to read it. Set
# here rather than read from the computer's settings, because some Windows
# computers have wrong settings (for example .js as plain text), which
# would stop the hub from running.
FILE_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".json": "application/json",
    ".geojson": "application/geo+json",
    ".webmanifest": "application/manifest+json",
    ".wasm": "application/wasm",
    ".zip": "application/zip",
    ".py": "text/plain; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
    ".md": "text/plain; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
    ".pmtiles": "application/octet-stream",
}

# A byte range as the browser asks for it: "bytes=START-END", "bytes=START-"
# (to the end) or "bytes=-COUNT" (the last COUNT bytes).
RANGE_PATTERN = re.compile(r"^bytes=(\d*)-(\d*)$")

# The header that tells the page its data are an offline copy, so its
# header line reads "Offline: data as of <date>" (see site/js/shell.js).
OFFLINE_HEADER = "X-Hub-Offline-Copy"

# ---- Plate 8, Drawdown: not in the offline copy ---------------------------------------
# Its folder in the site (offline/build_offline_zip.py leaves it out).
DRAWDOWN_FOLDER = "drawdown"
# The drawdown tool's draft sentence, word for word. A test checks that it
# equals HubDraft.DRAWDOWN in site/js/draft.js (offline/tests/test_drawdown_excluded.py).
DRAWDOWN_DRAFT = ("DRAFT. This drawdown tool is still being built and checked. "
                  "Its results are not to be used for any purpose yet.")
# The same sentence the Site survey's section 7.4 shows offline.
DRAWDOWN_OFFLINE = "Drawdown needs an internet connection; not available offline."
# The page given for Plate 8's addresses. serve_offline.ps1 holds the same
# page word for word (the same test compares them). It uses only its own
# inline style and the hub's font, and links back to the hub's main page.
DRAWDOWN_NOTICE = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Plate 8. Drawdown (draft) | Missouri Water Data Hub</title>
<style>
@font-face {{ font-family: "Archivo"; src: url("/fonts/archivo-latin.woff2") format("woff2"); font-weight: 100 900; }}
body {{ margin: 0; background: #EEF1F4; color: #1A2B42; font: 16px/1.5 "Archivo", system-ui, sans-serif; }}
main {{ max-width: 36rem; margin: 48px auto; padding: 24px 32px 32px; background: #FFFFFF; border-top: 4px solid #F2A900; }}
.kicker {{ margin: 0; color: #4A5869; font-size: 13px; letter-spacing: 0.04em; text-transform: uppercase; }}
h1 {{ margin: 8px 0 16px; color: #1E3A62; font-size: 28px; line-height: 1.2; }}
.lead {{ font-size: 18px; font-weight: 600; }}
.draft {{ padding: 12px 16px; background: #F5E4DC; color: #7A1D14; font-weight: 600; }}
a {{ color: #005A92; }}
a:focus-visible {{ outline: 3px solid #005A92; outline-offset: 2px; }}
</style>
</head>
<body>
<main>
<p class="kicker">Missouri Water Data Hub</p>
<h1>Plate 8. Drawdown</h1>
<p class="lead">{DRAWDOWN_OFFLINE}</p>
<p>This offline copy of the hub has every plate except this one: the drawdown tool and its data are not in it. Plate 8 and section 7.4 of the Site survey work only on the website, with an internet connection.</p>
<p class="draft">{DRAWDOWN_DRAFT}</p>
<p><a href="/index.html">Back to the Water Data Hub</a></p>
</main>
</body>
</html>
"""
# The notice's own security policy: its inline style and this site's font only.
DRAWDOWN_NOTICE_POLICY = "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'"


def in_drawdown(address):
    """True for a web address (such as "/drawdown/index.html?x=1") in Plate
    8's folder: "/drawdown", "/drawdown/" and everything under it. The
    address is decoded and tidied first ("%2F", "/./", "/x/../"), the way
    the file is looked up; any capitalization counts, as on Windows."""
    path = urllib.parse.unquote(urllib.parse.urlsplit(address).path)
    parts = [part for part in posixpath.normpath("/" + path).split("/") if part]
    return bool(parts) and parts[0].lower() == DRAWDOWN_FOLDER


def byte_range(header, size):
    """
    Which bytes of a file of `size` bytes the Range header asks for.

    Returns (start, end) with both ends included, None to send the whole
    file (no Range header, or a form this server does not handle, such as
    several ranges at once), or "unsatisfiable" when the range lies past
    the end of the file.
    """
    if not header:
        return None
    match = RANGE_PATTERN.match(header.strip())
    if not match or (match.group(1) == "" and match.group(2) == ""):
        return None
    first, last = match.group(1), match.group(2)
    if first == "":
        # The last N bytes.
        count = int(last)
        if count == 0 or size == 0:
            return "unsatisfiable"
        return max(0, size - count), size - 1
    start = int(first)
    end = int(last) if last else size - 1
    if start >= size or end < start:
        return "unsatisfiable"
    return start, min(end, size - 1)


class OfflineHandler(http.server.SimpleHTTPRequestHandler):
    """Answers the browser's requests with files from the site folder."""

    server_version = "WaterDataHubOffline/1.0"
    # Set by make_server(): mark answers as an offline copy (the launchers do).
    offline_copy = False

    # ---- Which requests are answered -------------------------------------------------

    def allowed_host(self):
        """True when the request was made to this computer's own address."""
        host = (self.headers.get("Host") or "").lower()
        name = host.rsplit(":", 1)[0] if not host.startswith("[") else host.split("]")[0] + "]"
        return name in ("127.0.0.1", "localhost")

    def do_GET(self):
        if not self.allowed_host():
            self.send_error(403, "This server answers only this computer's own address.")
            return
        super().do_GET()

    def do_HEAD(self):
        if not self.allowed_host():
            self.send_error(403, "This server answers only this computer's own address.")
            return
        super().do_HEAD()

    def list_directory(self, path):
        """Never list a folder's contents."""
        self.send_error(404, "File not found")
        return None

    # ---- Answers ----------------------------------------------------------------------

    def guess_type(self, path):
        return FILE_TYPES.get(Path(str(path)).suffix.lower(), "application/octet-stream")

    def end_headers(self):
        # Every answer: ask the browser to check back each time (so a newer
        # download package is used at once), never guess file types, and
        # (when started by a launcher) say the data are an offline copy.
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        if self.offline_copy:
            self.send_header(OFFLINE_HEADER, "1")
        super().end_headers()

    def send_head(self):
        """Send the status and headers for a file, and return the open file
        (positioned at the first byte to send), or None if nothing follows."""
        path = self.translate_path(self.path)
        if not os.path.exists(path) and in_drawdown(self.path):
            # Plate 8 is not in this copy: say so, instead of a bare 404.
            return self.send_drawdown_notice()
        if not os.path.isfile(path):
            # Folders (their index.html page) and missing files: the
            # standard answers (the page, or "404 File not found").
            self.bytes_left = None
            return super().send_head()

        size = os.path.getsize(path)
        wanted = byte_range(self.headers.get("Range"), size)
        if wanted == "unsatisfiable":
            self.send_response(416, "Range Not Satisfiable")
            self.send_header("Content-Range", f"bytes */{size}")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return None

        start, end = wanted if wanted else (0, size - 1)
        source = open(path, "rb")
        source.seek(start)
        self.bytes_left = end - start + 1
        self.send_response(206 if wanted else 200)
        self.send_header("Content-Type", self.guess_type(path))
        self.send_header("Content-Length", str(self.bytes_left))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Last-Modified", email.utils.formatdate(os.path.getmtime(path), usegmt=True))
        if wanted:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.end_headers()
        return source

    def send_drawdown_notice(self):
        """The status and headers of the Plate 8 notice (DRAWDOWN_NOTICE),
        and the page itself as a file to send. Status 404: the files are
        not in this copy, so a script or data request for one fails
        plainly too, while a visitor who opens Plate 8 reads why."""
        body = DRAWDOWN_NOTICE.encode("utf-8")
        self.bytes_left = None
        self.send_response(404, "Not in the offline copy")
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Content-Security-Policy", DRAWDOWN_NOTICE_POLICY)
        self.end_headers()
        return io.BytesIO(body)

    def copyfile(self, source, outputfile):
        """Send only the bytes asked for, in 64 KB steps."""
        left = getattr(self, "bytes_left", None)
        if left is None:
            super().copyfile(source, outputfile)
            return
        while left > 0:
            chunk = source.read(min(65536, left))
            if not chunk:
                break
            outputfile.write(chunk)
            left -= len(chunk)

    def log_message(self, format, *args):
        """Stay quiet, except for a refused request (403) or a server
        problem (500 and above). Missing files are normal: the hub says
        "not available" on its own."""
        status = str(args[1]) if len(args) > 1 else ""
        if status == "403" or (status.isdigit() and int(status) >= 500):
            sys.stderr.write(f"  note: {self.command} {self.path} -> {status}\n")


class OfflineServer(http.server.ThreadingHTTPServer):
    """Answers several requests at once (the map asks for many pieces)."""

    daemon_threads = True
    # On Windows, "reuse address" would let two programs share one port, so
    # it is turned off there; a port in use then simply moves to the next.
    allow_reuse_address = os.name != "nt"


def make_server(site, port, offline_copy=False):
    """A server for the site folder on the first free port from `port`."""
    site = Path(site).resolve()
    if not (site / "index.html").is_file():
        raise SystemExit(f"Could not find the hub's files (no index.html in {site}).")

    class Handler(OfflineHandler):
        pass

    Handler.offline_copy = offline_copy

    def handler(*args, **kwargs):
        return Handler(*args, directory=str(site), **kwargs)

    last_error = None
    for candidate in range(port, port + (PORTS_TO_TRY if port else 1)):
        try:
            return OfflineServer((ADDRESS, candidate), handler)
        except OSError as error:  # the port is in use: try the next one
            last_error = error
    raise SystemExit(f"Could not start: ports {port} to {port + PORTS_TO_TRY - 1} are all in use ({last_error}).")


def main(argv=None):
    parser = argparse.ArgumentParser(description="Run the Missouri Water Data Hub on this computer.")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help=f"first port to try (default {DEFAULT_PORT})")
    parser.add_argument("--open", action="store_true", help="open the hub in the web browser")
    parser.add_argument("--site", default=str(DEFAULT_SITE), help="the hub's site folder")
    parser.add_argument("--offline-copy", action="store_true",
                        help='mark the data as an offline copy (the page says "Offline: data as of")')
    options = parser.parse_args(argv)

    server = make_server(options.site, options.port, offline_copy=options.offline_copy)
    address = f"http://{ADDRESS}:{server.server_address[1]}/"
    print()
    print("  Missouri Water Data Hub is running on this computer at")
    print(f"      {address}")
    print()
    print("  Your web browser should open it now. If it does not, copy the address")
    print("  above into your web browser.")
    print()
    print("  Keep this window open while you use the hub.")
    print("  To stop: close this window, or press Ctrl+C.")
    print()
    if options.open:
        webbrowser.open(address)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("  Stopped.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
