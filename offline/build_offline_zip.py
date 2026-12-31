"""
Builds the offline download package: Missouri-Water-Data-Hub-offline.zip.

The package is the whole published website (with its data, the chart
histories and the background map) plus what is needed to run it on a
computer with no internet connection:

    Missouri-Water-Data-Hub/
        Start Water Data Hub.bat   starts it on Windows
        start.sh                   starts it on a Mac or Linux
        README-OFFLINE.txt         what it is, how to start and stop it
        server/serve_offline.py    the small local web server (Python)
        server/serve_offline.ps1   the same, for Windows without Python
        site/                      the website files

The publish workflow (.github/workflows/pages.yml) runs this after each
publish and puts the zip on the repository's "offline-latest" release.
It can also be run by hand, on the folder of a built site:

    python offline/build_offline_zip.py SITE_FOLDER OUTPUT.zip

"A built site" is the site/ folder as published: with py/analysis/ copied
in, the chart histories (data/history/) and the background map
(basemap/missouri.pmtiles). If the map or the histories are missing, the
package is still made, with a warning.

Plate 8, Drawdown (site/drawdown/, about 170 MB with its data and map), is
never in the package: Plate 8 and section 7.4 of the Site survey need an
internet connection. The folder is left out whole, and the build stops
with an error if any drawdown/ file would still enter the zip (checked
twice: on the list of files before writing, and on the finished zip). In
the package, the local server answers Plate 8's addresses with a short
notice instead (serve_offline.py, serve_offline.ps1).

Standard library only.
"""

import argparse
import json
import os
import sys
import zipfile
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath

HERE = Path(__file__).resolve().parent
TOP = "Missouri-Water-Data-Hub"  # the one folder the zip unpacks to

# Files from this folder that go into the package: (file here, place in the zip).
LAUNCHERS = [
    ("Start Water Data Hub.bat", "Start Water Data Hub.bat"),
    ("start.sh", "start.sh"),
    ("README-OFFLINE.txt", "README-OFFLINE.txt"),
    ("serve_offline.py", "server/serve_offline.py"),
    ("serve_offline.ps1", "server/serve_offline.ps1"),
]
# Windows files get Windows line endings (CR LF), which Windows tools expect.
WINDOWS_TEXT = {".bat", ".ps1", ".txt"}
# Programs that must be marked as runnable on a Mac or Linux.
RUNNABLE = {"start.sh"}

# Site files left out of the package, with the reason.
LEFT_OUT = {
    # The service worker saves copies for offline use of the website. The
    # package is already offline and runs on this computer's own address,
    # where a service worker could later answer for other programs, so it
    # is not included (the page then simply works without one).
    "sw.js",
}
LEFT_OUT_FOLDERS = {"__pycache__", ".git"}

# Plate 8, Drawdown: its folder in site/ (the first part of a path). Left
# out whole, with everything in it. See the note at the top.
DRAWDOWN_FOLDER = "drawdown"

# Files that are already compressed are stored as they are (faster, and
# compressing them again saves nothing).
ALREADY_COMPRESSED = {".pmtiles", ".woff2", ".png", ".zip", ".gz", ".jpg", ".jpeg"}

# Parts of a built site that should be there; a missing one is a warning.
EXPECTED = [
    ("basemap/missouri.pmtiles", "the background map"),
    ("data/history", "the chart histories"),
    ("py/analysis/query.py", "the Site survey's Python files"),
]


def warn(message):
    """Print a warning (shown in yellow on GitHub's Actions page)."""
    print(f"::warning title=Offline package::{message}" if "GITHUB_ACTIONS" in os.environ
          else f"WARNING: {message}")


def fail(message):
    """Stop the build with an error (shown in red on GitHub's Actions page)."""
    raise SystemExit(f"::error title=Offline package::{message}" if "GITHUB_ACTIONS" in os.environ
                     else f"ERROR: {message}")


def in_drawdown(relative):
    """True for a path inside site/ (such as "drawdown/index.html") that is
    in Plate 8's folder. Any capitalization counts, because on Windows
    "Drawdown/" and "drawdown/" are the same folder."""
    parts = PurePosixPath(str(relative).replace("\\", "/")).parts
    return bool(parts) and parts[0].lower() == DRAWDOWN_FOLDER


def site_files(site):
    """
    The website files that go into the package, in a fixed order, as
    (file on disk, path inside site/ with "/" between folders).

    Left out: sw.js (LEFT_OUT), __pycache__ and .git folders anywhere, and
    Plate 8's whole drawdown/ folder, which is not even opened (it holds
    thousands of files that would never be used).
    """
    found = []
    for folder, subfolders, files in os.walk(site):
        here = Path(folder)
        subfolders[:] = [name for name in subfolders if name not in LEFT_OUT_FOLDERS
                         and not (here == site and in_drawdown(name))]
        for name in files:
            path = here / name
            relative = path.relative_to(site).as_posix()
            if relative not in LEFT_OUT:
                found.append((path, relative))
    return sorted(found, key=lambda item: item[1])


def refuse_drawdown(relatives):
    """Stop the build if any drawdown/ file is about to enter the package.
    site_files() already leaves the folder out; this catches a later change
    that lets one through by mistake."""
    found = [relative for relative in relatives if in_drawdown(relative)]
    if found:
        fail(f"{len(found)} file(s) from {DRAWDOWN_FOLDER}/ would enter the offline package "
             f"(first: {', '.join(found[:3])}). Plate 8, Drawdown, must stay out of it.")


def check_package(output):
    """Stop with an error if the finished zip holds anything from Plate 8's
    folder (read back from the zip itself). The faulty zip is deleted, so
    it cannot be published by mistake."""
    prefix = f"{TOP}/site/"
    with zipfile.ZipFile(output) as archive:
        found = [name for name in archive.namelist()
                 if name.startswith(prefix) and in_drawdown(name[len(prefix):])]
    if found:
        Path(output).unlink()
        fail(f"The offline package held {len(found)} file(s) from {DRAWDOWN_FOLDER}/ "
             f"(first: {', '.join(found[:3])}); it was deleted. Plate 8, Drawdown, must stay out of it.")


def data_date_text(site):
    """When the data in the site were refreshed, as words for the README."""
    try:
        manifest = json.loads((site / "data" / "manifest.json").read_text(encoding="utf-8"))
        when = datetime.fromisoformat(str(manifest["refreshed_utc"]).replace("Z", "+00:00"))
    except (OSError, ValueError, KeyError, TypeError):
        return "not available (see the line at the top right of the hub)"
    return central_time_text(when)


def central_time_text(when):
    """A time as words in Missouri time, such as "December 21, 2026, 5:56 PM Central"."""
    try:
        from zoneinfo import ZoneInfo
        local = when.astimezone(ZoneInfo("America/Chicago"))
        zone = "Central"
    except Exception:  # no time zone data on this computer: use UTC
        local = when.astimezone(timezone.utc)
        zone = "UTC"
    hour = local.strftime("%I").lstrip("0")
    return f"{local.strftime('%B')} {local.day}, {local.year}, {hour}:{local.strftime('%M %p')} {zone}"


def add_bytes(archive, name, data, runnable=False):
    """Add one file, given as bytes, to the zip."""
    info = zipfile.ZipInfo(name, date_time=datetime.now().timetuple()[:6])
    info.compress_type = zipfile.ZIP_DEFLATED
    # Permissions as on a Mac or Linux: readable by all; runnable if asked.
    info.external_attr = (0o755 if runnable else 0o644) << 16
    archive.writestr(info, data)


def build(site, output):
    site = Path(site).resolve()
    output = Path(output).resolve()
    if not (site / "index.html").is_file() or not (site / "data" / "manifest.json").is_file():
        raise SystemExit(f"{site} is not a built site (index.html and data/manifest.json are needed).")
    for part, words in EXPECTED:
        if not (site / part).exists():
            warn(f"Missing from the site: {words} ({part}). The package is made without it.")

    # The website's files, chosen and checked before anything is written.
    files = site_files(site)
    refuse_drawdown(relative for _, relative in files)

    output.parent.mkdir(parents=True, exist_ok=True)
    count = 0
    with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6, allowZip64=True) as archive:
        # 1. The launchers, the README (with this copy's dates) and the servers.
        for source, place in LAUNCHERS:
            data = (HERE / source).read_bytes()
            if source == "README-OFFLINE.txt":
                text = data.decode("utf-8")
                text = text.replace("{{DATA_DATE}}", data_date_text(site))
                text = text.replace("{{PACKAGED_DATE}}", central_time_text(datetime.now(timezone.utc)))
                data = text.encode("utf-8")
            if Path(source).suffix in WINDOWS_TEXT:
                data = data.replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")
            add_bytes(archive, f"{TOP}/{place}", data, runnable=source in RUNNABLE)
            count += 1

        # 2. The website, file by file (never Plate 8's drawdown/ folder).
        for path, relative in files:
            stored = path.suffix.lower() in ALREADY_COMPRESSED
            archive.write(path, f"{TOP}/site/{relative}",
                          compress_type=zipfile.ZIP_STORED if stored else zipfile.ZIP_DEFLATED)
            count += 1

    # 3. Read the finished zip back: nothing from drawdown/ may be in it.
    check_package(output)
    megabytes = output.stat().st_size / 1_000_000
    print(f"Made {output.name}: {count} files, {megabytes:.0f} MB.")
    if (site / DRAWDOWN_FOLDER).exists():
        print(f"Left out {DRAWDOWN_FOLDER}/ (Plate 8, Drawdown, needs an internet connection).")
    return output


def main(argv=None):
    parser = argparse.ArgumentParser(description="Build the offline download package (zip).")
    parser.add_argument("site", help="folder of the built site")
    parser.add_argument("output", help="the zip file to write")
    options = parser.parse_args(argv)
    build(options.site, options.output)


if __name__ == "__main__":
    sys.exit(main())
