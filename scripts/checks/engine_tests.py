"""
engine-tests: the drawdown engine's own tests (Plate 8 and survey section 7.4 share this engine).

    cd site/drawdown/engine && node --test

They include the golden math cases (tests/golden/golden.json) and, once
recorded, the Vernon County and Rolla cases (tests/golden/cases.json). Needs
Node.js; without it the check skips on a maintainer's computer and fails on CI.

Three tests measure how much processor time a piece of work takes
(TIMING_TESTS). A heavily loaded computer can push one past its limit once,
which would stop a push or a nightly publish for no fault in the code. When
those are the only failures, they are run again, once, on their own; the
check passes only if they pass then, and says which test was retried.
"""

import checklib

ENGINE = "site/drawdown/engine"

# The engine's processor-time tests, by name, with the file that holds each.
TIMING_TESTS = {
    "moving a control is quick once the well is known, and no piece of work holds the screen": "tests/years.test.js",
    "a result is quick to work out (fastest of five tries at each place, against a fixed loop timed alongside)":
        "tests/assess.test.js",
    "speed: 400 draws x 400 wells in under 150 ms of processor time": "tests/ensemble_solve.test.js",
}


def main():
    args = checklib.options(__doc__.strip().splitlines()[0])
    report = checklib.Report("engine-tests")
    folder = args.root / ENGINE
    if not folder.is_dir():
        report.fail(f"{ENGINE}/ is missing.")
        report.finish("")
    if not checklib.need_tool(report, "node", "the engine tests"):
        report.finish("", skip="Node.js (node) is not installed here, so the engine tests did not run.")
    code, counts, failed = checklib.run_node_tests(report, folder)
    if failed:
        failed = checklib.retry_timing_tests(report, folder, failed, TIMING_TESTS)
        if not failed:
            code = 0
    for name, error in failed[:30]:
        report.fail(f"{name}" + (f": {error}" if error else ""))
    if len(failed) > 30:
        report.fail(f"and {len(failed) - 30} more failed tests (run: cd {ENGINE} && node --test).")
    if code != 0 and not failed:
        report.fail(f"node --test ended with exit code {code}.")
    if code == 0 and not counts.get("tests"):
        report.fail("node --test found no tests.")
    report.finish(f"node --test in {ENGINE}: {checklib.node_summary(counts)}.")


if __name__ == "__main__":
    main()
