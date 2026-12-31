"""
packet-tests: the review packet and run receipt tests (brief item 7).

    node --test tests/packet/

The receipt link encodes a run's inputs, versions and results; reopening it
and "Re-check with today's data" depend on site/packet/receipt.js and
recheck.js, which these tests hold to their contract (the checksum, reading a
link back, refusing a changed or oversized one, and the side-by-side
comparison). Needs Node.js; without it the check skips on a maintainer's
computer and fails on CI.
"""

import checklib

FOLDER = "tests/packet"


def main():
    args = checklib.options(__doc__.strip().splitlines()[0])
    report = checklib.Report("packet-tests")
    folder = args.root / FOLDER
    if not folder.is_dir():
        report.fail(f"{FOLDER}/ is missing.")
        report.finish("")
    files = sorted(p.relative_to(args.root).as_posix() for p in folder.iterdir()
                   if p.is_file() and p.name.endswith((".test.mjs", ".test.js")))
    if not files:
        report.fail(f"{FOLDER}/ holds no test files (*.test.mjs or *.test.js).")
        report.finish("")
    if not checklib.need_tool(report, "node", "the review packet and run receipt tests"):
        report.finish("", skip="Node.js (node) is not installed here, so the packet tests did not run.")
    code, counts, failed = checklib.run_node_tests(report, args.root, files)
    for name, error in failed[:30]:
        report.fail(f"{name}" + (f": {error}" if error else ""))
    if len(failed) > 30:
        report.fail(f"and {len(failed) - 30} more failed tests (run: node --test {FOLDER}/).")
    if code != 0 and not failed:
        report.fail(f"node --test ended with exit code {code}.")
    if code == 0 and not counts.get("tests"):
        report.fail("node --test found no tests.")
    report.finish(f"node --test {FOLDER}/ ({len(files)} files): {checklib.node_summary(counts)}.")


if __name__ == "__main__":
    main()
