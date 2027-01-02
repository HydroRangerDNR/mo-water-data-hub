"""
Did this run change any data, or only the time it looked?

Every download rewrites its file with a new download time, even when the
source sent the same numbers. This compares site/data/ with the last commit
and leaves those times out. The refresh job (.github/workflows/refresh.yml)
saves and publishes only when a number, name or date really changed.

Run from the top folder of the repository, after pipeline.build_all:
    python -m pipeline.data_changes
It prints the files that changed. On GitHub it also hands changed=true or
changed=false to the job's later steps.
"""

import json
import os
import subprocess

from pipeline.common import DATA_DIR, REPO_ROOT

# The fields that say when this site looked, not what the source said.
DOWNLOAD_TIMES = {"refreshed_utc", "retrieved_utc", "retrieved", "checked"}


def without_times(value):
    """The same content with every download time left out, at any depth."""
    if isinstance(value, dict):
        return {key: without_times(item) for key, item in value.items() if key not in DOWNLOAD_TIMES}
    if isinstance(value, list):
        return [without_times(item) for item in value]
    return value


def git(*arguments):
    """What a git command prints, run in the top folder of the repository."""
    return subprocess.run(["git", *arguments], cwd=REPO_ROOT, capture_output=True, check=True).stdout


def rewritten_files():
    """Files in site/data/ that differ from the last commit in any way, new and removed ones included."""
    folder = DATA_DIR.relative_to(REPO_ROOT).as_posix()
    names = git("diff", "--name-only", "-z", "HEAD", "--", folder)
    names += git("ls-files", "--others", "--exclude-standard", "-z", "--", folder)
    return sorted(name for name in names.decode("utf-8").split("\0") if name)


def data_changed(name):
    """True if this file's data differ from the last commit's. A file that is new, gone or not JSON counts as changed."""
    try:
        before = json.loads(git("show", f"HEAD:{name}"))
        now = json.loads((REPO_ROOT / name).read_bytes())
    except (OSError, ValueError, subprocess.CalledProcessError):
        return True
    return without_times(before) != without_times(now)


def main():
    """Print what changed, and hand the answer to the job's later steps."""
    rewritten = rewritten_files()
    changed = [name for name in rewritten if data_changed(name)]
    for name in changed:
        print(f"changed: {name}")
    print(f"{len(changed)} data files changed; {len(rewritten) - len(changed)} others have only a new download time.")
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
            output.write(f"changed={'true' if changed else 'false'}\n")


if __name__ == "__main__":
    main()
