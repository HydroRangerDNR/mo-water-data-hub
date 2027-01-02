"""
v12-coverage: each change asked for in version 1.2 has a check that guards it.

scripts/checks/V12_COVERAGE.md is a table with one row per change item: what
changed, and the test files and checks that would fail if it broke. This check
reads the table and fails when

- a change item has no row, or a row names no guard;
- a test file it names does not exist, or no check runs files in that place;
- a check it names is not one of scripts/check_all.sh.

It does not judge whether a test is a good one; people do that in review.
"""

import re

import checklib

TABLE = "scripts/checks/V12_COVERAGE.md"
CHECK_ALL = "scripts/check_all.sh"

# The change items of the 2026-12-31 walk-through (the "keep", "note" and "goal" items have no row).
ITEMS = [f"F-{n:02d}" for n in (1, 2, 4, 5, 6, 9, 10, 12, 14, 15, 17, 18, 19, 21, 22, 24, 26, 27, 28, 29, 31, 34)]

# Which check runs the test files of each place. ON_GITHUB: no check does; the check-tests job on GitHub runs it.
ON_GITHUB = "GitHub's check-tests job"
RUN_BY = [
    (r"tests/ui/test_\w+\.py", "browser-tests"),
    (r"pipeline/tests/test_\w+\.py", "pipeline-tests"),
    (r"pipeline/drawdown_values/tests/test_\w+\.py", "rules-tests"),
    (r"(analysis|offline)/tests/test_\w+\.py", "analysis-offline-tests"),
    (r"site/drawdown/engine/tests/[\w-]+\.test\.js", "engine-tests"),
    (r"tests/packet/[\w-]+\.test\.m?js", "packet-tests"),
    (r"\.github/scripts/test_workflows\.py", ON_GITHUB),
]


def table_rows(text):
    """{item: (line number, [guards])} from rows such as "| F-01 | words | `tests/ui/test_x.py`, `links` |"."""
    rows = {}
    for number, line in enumerate(text.splitlines(), start=1):
        match = re.match(r"\|\s*(F-\d+)\s*\|.*\|([^|]*)\|\s*$", line)
        if match:
            rows[match.group(1)] = (number, re.findall(r"`([^`]+)`", match.group(2)))
    return rows


def check_names(root):
    """The names of the checks in check_all.sh (its lines "name|what it looks at")."""
    return set(re.findall(r'^\s*"([a-z0-9-]+)\|', checklib.read_text(root / CHECK_ALL) or "", re.M))


def guard_problem(root, guard, names):
    """What is wrong with one guard, or None."""
    if "/" not in guard:
        return None if guard in names else f"no check of {CHECK_ALL} is called {guard}"
    if not (root / guard).is_file():
        return f"{guard} does not exist"
    if not any(re.fullmatch(pattern, guard) for pattern, _ in RUN_BY):
        return f"no check runs {guard}"
    return None


def main():
    args = checklib.options(__doc__.strip().splitlines()[0])
    report = checklib.Report("v12-coverage")
    text = checklib.read_text(args.root / TABLE)
    if text is None:
        report.fail(f"{TABLE} is missing.")
        report.finish("")
    rows, names = table_rows(text), check_names(args.root)
    for item in ITEMS:
        if item not in rows:
            report.fail(f"{TABLE}: no row for {item}.")
    guards = {}   # guard -> the items it guards, so a missing test file is one line, not one per item
    for item, (number, named) in rows.items():
        if not named:
            report.fail(f"{TABLE} line {number}: {item} names no guard (a test file or a check, in backquotes).")
        for guard in named:
            guards.setdefault(guard, []).append(item)
    for guard, items in guards.items():
        problem = guard_problem(args.root, guard, names)
        if problem:
            report.fail(f"{', '.join(items)}: {problem}.")
    for guard in sorted(guards):
        if any(re.fullmatch(pattern, guard) and by == ON_GITHUB for pattern, by in RUN_BY):
            report.note(f"{guard} is run by {ON_GITHUB}, not by this script.")
    report.finish(f"{len(rows)} change items and the {len(guards)} test files and checks that guard them looked at.",
                  ok="Every one exists.")


if __name__ == "__main__":
    main()
