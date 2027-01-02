"""
offline-exclusions: Drawdown (site/drawdown/, about 170 MB) stays out of the offline copies.

1. The service worker's lists of files saved at install (the string lists in
   site/sw.js, such as APP_FILES) have nothing under drawdown/.
2. Running site/sw.js in Node.js with a stand-in browser (sw_harness.mjs):
   after install, activate, and requests for Drawdown pages, scripts and data
   (online and with no connection), no saved copy is under drawdown/. Needs
   Node.js; without it this part is skipped on a maintainer's computer and
   fails on CI.
3. The offline download package built from site/ by
   offline/build_offline_zip.py has no file under site/drawdown/.
"""

import json
import re
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path, PurePosixPath

import checklib

SW = "site/sw.js"
BUILDER = "offline/build_offline_zip.py"
HARNESS = checklib.HERE / "sw_harness.mjs"
FOLDER = "drawdown"


def in_drawdown(path):
    """True for "drawdown", "drawdown/..." and "./drawdown/..." (an address relative to site/)."""
    parts = [p for p in PurePosixPath(path.split("?")[0].split("#")[0]).parts if p not in (".", "")]
    return bool(parts) and parts[0] == FOLDER


def check_lists(report, text):
    """Every string in a 'const NAME = [ ... ];' list of sw.js."""
    count = 0
    for name, body in re.findall(r"\bconst\s+(\w+)\s*=\s*\[(.*?)\]\s*;", text, re.S):
        for item in re.findall(r"[\"'`]([^\"'`]*)[\"'`]", body):
            count += 1
            if in_drawdown(item):
                report.fail(f"{SW}: {name} lists {item}; Plate 8 is never saved for offline use.")
    return count


def check_running(report, root):
    proc = subprocess.run(["node", str(HARNESS), str(root / SW)], capture_output=True, text=True, timeout=120)
    try:
        result = json.loads(proc.stdout.strip().splitlines()[-1])
    except (ValueError, IndexError):
        tail = (proc.stdout + proc.stderr).strip().splitlines()[-4:]
        report.fail(f"{SW} could not be run in the stand-in browser: " + " | ".join(tail))
        return None
    for error in result["errors"]:
        report.fail(f"{SW} raised an error in the stand-in browser: {checklib.first_line(error)}")
    bad = [s for s in result["saved"] if in_drawdown(s["path"])]
    for item in bad[:10]:
        report.fail(f"{SW} saved {item['path']} in its {item['cache']} cache; Plate 8 is never saved for offline use.")
    if len(bad) > 10:
        report.fail(f"{SW} saved {len(bad) - 10} more Plate 8 files.")
    if not result["saved"]:
        report.fail(f"{SW} saved nothing at all in the stand-in browser, so this check could not see it work.")
    return result


def check_zip(report, root):
    if not (root / BUILDER).is_file():
        report.fail(f"{BUILDER} is missing.")
        return None
    with tempfile.TemporaryDirectory() as scratch:
        output = Path(scratch) / "offline.zip"
        proc = subprocess.run([sys.executable, BUILDER, "site", str(output)], cwd=root,
                              capture_output=True, text=True, timeout=1200)
        if proc.returncode != 0 or not output.is_file():
            tail = (proc.stdout + proc.stderr).strip().splitlines()[-4:]
            report.fail(f"{BUILDER} did not build the offline package: " + " | ".join(tail))
            return None
        with zipfile.ZipFile(output) as archive:
            names = archive.namelist()
    bad = []
    for name in names:
        parts = PurePosixPath(name).parts
        if any(parts[i] == "site" and parts[i + 1] == FOLDER for i in range(len(parts) - 1)):
            bad.append(name)
    for name in bad[:5]:
        report.fail(f"the offline package holds {name}; Plate 8 stays out of it.")
    if len(bad) > 5:
        report.fail(f"the offline package holds {len(bad) - 5} more Plate 8 files ({len(bad)} in all).")
    return len(names)


def main():
    args = checklib.options(__doc__.strip().splitlines()[0])
    report = checklib.Report("offline-exclusions")
    root = args.root
    text = checklib.read_text(root / SW)
    done = []
    if text is None:
        report.fail(f"{SW} is missing.")
    else:
        done.append(f"{check_lists(report, text)} files in the service worker's lists")
        if checklib.need_tool(report, "node", "running the service worker"):
            result = check_running(report, root)
            if result:
                done.append(f"{len(result['saved'])} copies saved when sw.js was run")
        else:
            report.note("Node.js (node) is not installed here, so sw.js was read but not run.")
    files = check_zip(report, root)
    if files is not None:
        done.append(f"{files} files in the offline package")
    report.finish("; ".join(done) + ".", ok="None under drawdown/.")


if __name__ == "__main__":
    main()
