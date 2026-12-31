"""
rules-tests: the drawdown values pipeline's tests (workbook reader, rules A to I, reproduction).

    python -m unittest discover -s pipeline/drawdown_values/tests -t .

The DNR county workbook is never committed (its Pump Tests sheet holds
per-well internal test analyses). Tests that need it skip themselves unless
MGS_WORKBOOK names the workbook file; this check says how many did. On GitHub
Actions, where the workbook is not available, a test checks the committed
reproduction record instead (pipeline/drawdown_values/tests/).
"""

import os
from collections import Counter
from pathlib import Path

import checklib

START = "pipeline/drawdown_values/tests"


def main():
    args = checklib.options(__doc__.strip().splitlines()[0])
    report = checklib.Report("rules-tests")
    if not (args.root / START).is_dir():
        report.fail(f"{START}/ is missing.")
        report.finish("")
    workbook = os.environ.get("MGS_WORKBOOK")
    if workbook and not Path(workbook).is_file():
        report.fail("MGS_WORKBOOK is set but names no file; set it to the workbook's path or unset it.")
    try:
        result = checklib.run_unittest(args.root, START)
    except Exception as error:
        report.fail(str(error))
        report.finish("")

    broken = result["failures"] + result["errors"] + result["unexpected_successes"]
    for test in broken:
        report.fail(f"{test['id']}: {checklib.first_line(test['text']) or 'failed'}")
    if result["ran"] == 0:
        report.fail(f"no tests were found in {START}/.")
    reasons = Counter(test["text"].strip() or "no reason given" for test in result["skipped"])
    for reason, count in reasons.most_common():
        report.note(f"{count} skipped: {reason}")

    passed = result["ran"] - len(broken) - len(result["skipped"])
    summary = f"{result['ran']} tests: {passed} passed, {len(result['skipped'])} skipped"
    if workbook and Path(workbook).is_file():
        summary += " (with the workbook from MGS_WORKBOOK)"
    elif result["skipped"]:
        summary += " (MGS_WORKBOOK is not set, so the tests that need the workbook skipped)"
    report.finish(summary + ".")


if __name__ == "__main__":
    main()
