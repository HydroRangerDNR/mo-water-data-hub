"""
file-size: nothing too big or private goes to GitHub.

GitHub refuses files over 100 MB; this project keeps every file under 95 MB.
Nothing from a private/ folder (the drawdown tool's private science review,
notes and lab work) and no spreadsheet workbook (.xlsx, .xlsm, .xls: the DNR
county workbook holds per-well internal test analyses) may be committed.

Looked at: every tracked file and every new file Git does not ignore, and, in
a Git repository, every file in the commits that are not on GitHub yet (a big
file committed and then deleted would still be pushed).
"""

import subprocess

import checklib

LIMIT_BYTES = 95 * 1000 * 1000
SPREADSHEETS = (".xlsx", ".xlsm", ".xls")


def megabytes(size):
    return f"{size / 1_000_000:.1f} MB"


def problems_with(path, size):
    """(kind, words) for each rule a file breaks."""
    out = []
    if size > LIMIT_BYTES:
        out.append(("size", f"is {megabytes(size)}, over the 95 MB limit"))
    if "private" in checklib.parts(path):
        out.append(("private", "is in a private/ folder, which is never published"))
    if path.lower().endswith(SPREADSHEETS):
        out.append(("workbook", "is a spreadsheet workbook, which is never committed"))
    return out


def unpushed_files(root):
    """
    (path, size) of every file in commits that no remote branch has yet. In a
    repository with no remotes this is the whole history of HEAD.
    """
    try:
        listing = subprocess.run(["git", "-C", str(root), "rev-list", "--objects", "HEAD", "--not", "--remotes"],
                                 capture_output=True, text=True, check=True).stdout
    except (OSError, subprocess.CalledProcessError):
        return []   # no commits yet
    wanted = [line for line in listing.splitlines() if " " in line]
    if not wanted:
        return []
    names = {line.split(" ", 1)[0]: line.split(" ", 1)[1] for line in wanted}
    batch = subprocess.run(["git", "-C", str(root), "cat-file", "--batch-check=%(objectname) %(objecttype) %(objectsize)"],
                           input="\n".join(names) + "\n", capture_output=True, text=True, check=True).stdout
    out = []
    for line in batch.splitlines():
        sha, kind, size = (line.split() + ["", "", ""])[:3]
        if kind == "blob":
            out.append((names[sha], int(size)))
    return out


def main():
    args = checklib.options(__doc__.strip().splitlines()[0])
    report = checklib.Report("file-size")
    root = args.root
    files = checklib.repo_files(root)
    largest = (0, "")
    reported = set()   # (path, kind) already reported, so a file is named once per rule
    for name in files:
        size = (root / name).stat().st_size
        largest = max(largest, (size, name))
        for kind, words in problems_with(name, size):
            reported.add((name, kind))
            report.fail(f"{name} {words}.")
    history = []
    if checklib.is_git_top(root):
        history = unpushed_files(root)
        for name, size in history:
            for kind, words in problems_with(name, size):
                if (name, kind) in reported:
                    continue
                reported.add((name, kind))
                report.fail(f"{name} (in a commit not yet on GitHub) {words}.")
    summary = f"{len(files)} files, largest {megabytes(largest[0])} ({largest[1] or 'none'})"
    if history:
        summary += f"; {len(history)} file versions in commits not yet on GitHub"
    report.finish(summary + ".", ok="None over 95 MB, none from private/, no workbook.")


if __name__ == "__main__":
    main()
