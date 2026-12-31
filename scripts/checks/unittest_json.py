"""
Run one folder of Python tests and write what happened as JSON.

    python unittest_json.py START TOP OUTPUT.json [TEST_ID ...]

The same as "python -m unittest discover -s START -t TOP", but the answer is
written to a file the checks can read exactly (which test ids failed, which
were skipped and why), instead of being picked out of printed text. The tests'
own printing is held back (buffer=True), so a check shows only its summary.
checklib.run_unittest runs this in a separate Python, so the tests of one
folder never share imported modules with a check or with another folder.
With TEST_IDs (as unittest writes them), only those tests run: a check uses
that to run a known timing test once more on its own.
"""

import io
import json
import os
import sys
import unittest


def entry(test, text):
    return {"id": test.id(), "text": text}


def main(argv):
    start, top, output, *ids = argv
    # Python puts this script's own folder first on the import path. Take it
    # off, so a test that imports a module by a short name cannot get one of
    # the check scripts that live next to this file.
    here = os.path.dirname(os.path.abspath(__file__))
    sys.path[:] = [p for p in sys.path if os.path.abspath(p or ".") != here]

    loader = unittest.TestLoader()
    if ids:
        sys.path.insert(0, os.path.abspath(top))   # discover does this itself; loading by name does not
        suite = loader.loadTestsFromNames(ids)
    else:
        suite = loader.discover(start, top_level_dir=top)
    stream = io.StringIO()
    result = unittest.TextTestRunner(stream=stream, verbosity=0, buffer=True).run(suite)
    data = {
        "start": start,
        "ran": result.testsRun,
        "failures": [entry(t, text) for t, text in result.failures],
        "errors": [entry(t, text) for t, text in result.errors],
        "skipped": [entry(t, reason) for t, reason in result.skipped],
        "unexpected_successes": [{"id": t.id(), "text": ""} for t in result.unexpectedSuccesses],
        "load_errors": list(getattr(loader, "errors", [])),
    }
    with open(output, "w", encoding="utf-8") as handle:
        json.dump(data, handle, indent=1)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
