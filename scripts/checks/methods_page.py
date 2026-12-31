"""
methods-page: the printable methods page is up to date with its source.

    python scripts/make_methods_page.py --check

docs/METHODS_DRAWDOWN.md (the math, for technical reviewers) is turned into
site/drawdown/methods.html by scripts/make_methods_page.py. With --check that
script changes nothing and fails when the page is missing or older than the
document.
"""

import subprocess
import sys

import checklib

SOURCE = "docs/METHODS_DRAWDOWN.md"
MAKER = "scripts/make_methods_page.py"
PAGE = "site/drawdown/methods.html"


def main():
    args = checklib.options(__doc__.strip().splitlines()[0])
    report = checklib.Report("methods-page")
    root = args.root
    if not (root / SOURCE).is_file():
        report.fail(f"{SOURCE} is missing.")
    if not (root / MAKER).is_file():
        report.fail(f"{MAKER} is missing (the methods task adds it), so {PAGE} cannot be checked against {SOURCE}.")
    if report.problems:
        report.finish("")
    proc = subprocess.run([sys.executable, MAKER, "--check"], cwd=root, capture_output=True, text=True, timeout=600)
    output = [line for line in (proc.stdout + proc.stderr).splitlines() if line.strip()]
    if proc.returncode != 0:
        report.fail(f"{MAKER} --check failed (exit {proc.returncode}): " + " | ".join(output[-5:]))
    report.finish(f"{MAKER} --check on {SOURCE} and {PAGE}.", ok="The page is up to date.")


if __name__ == "__main__":
    main()
