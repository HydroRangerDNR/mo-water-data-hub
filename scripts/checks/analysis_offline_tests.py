"""
analysis-offline-tests: the Site survey's analysis tests and the offline-package and app-file tests.

    python -m unittest discover -s analysis/tests -t .
    python -m unittest discover -s offline/tests -t .

The offline tests include the service worker's file lists and the check that
the offline zip leaves out Drawdown (offline/tests/, owned by the offline task).
Both folders must have tests, and every test must pass or skip itself.

One analysis test times a whole Site survey run with the wall clock
(TIMING_TESTS). On a heavily loaded computer it can run over its 10 seconds
once and pass on the next run, with no change to the code. When it is the
only failure in its folder, it is run again, once, on its own; the check
passes only if it passes then, and says it was retried.
"""

import checklib

FOLDERS = ["analysis/tests", "offline/tests"]

# Wall-clock timing tests, by unittest id.
TIMING_TESTS = {
    "analysis.tests.test_clay_county_site.TestClayCountySite.test_runs_in_a_few_seconds",
}


def broken_of(result):
    return result["failures"] + result["errors"] + result["unexpected_successes"]


def retry_timing(report, root, start, broken):
    """The failures that stand after one retry of the timing tests, when they are the only ones."""
    if not broken or not all(test["id"] in TIMING_TESTS for test in broken):
        return broken
    ids = sorted({test["id"] for test in broken})
    try:
        again = checklib.run_unittest(root, start, ids=ids)
    except Exception:
        return broken
    still = broken_of(again)
    if again["ran"] >= len(ids) and not still and not again.get("load_errors"):
        for test_id in ids:
            report.note(f"timing test passed on its one retry (it failed once, likely a busy computer): {test_id}")
        return []
    return still or broken


def main():
    args = checklib.options(__doc__.strip().splitlines()[0])
    report = checklib.Report("analysis-offline-tests")
    parts = []
    for start in FOLDERS:
        if not (args.root / start).is_dir():
            report.fail(f"{start}/ is missing.")
            continue
        try:
            result = checklib.run_unittest(args.root, start)
        except Exception as error:
            report.fail(str(error))
            continue
        broken = retry_timing(report, args.root, start, broken_of(result))
        for test in broken:
            report.fail(f"{test['id']}: {checklib.first_line(test['text']) or 'failed'}")
        if result["ran"] == 0:
            report.fail(f"no tests were found in {start}/.")
        skipped = len(result["skipped"])
        for test in result["skipped"]:
            report.note(f"skipped {test['id']}: {test['text']}")
        parts.append(f"{start}: {result['ran']} tests, {len(broken)} failed, {skipped} skipped")
    report.finish("; ".join(parts) + ".")


if __name__ == "__main__":
    main()
