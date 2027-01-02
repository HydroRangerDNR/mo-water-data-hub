"""v12-coverage: a change item with no row, no guard, or a guard that does not exist fails the check."""

import re
import sys

from . import helpers

sys.path.insert(0, str(helpers.CHECKS))
import v12_coverage  # noqa: E402  (the list of change items)

TABLE = "scripts/checks/V12_COVERAGE.md"


class V12Coverage(helpers.CheckCase):

    def setUp(self):
        super().setUp()
        self.write("scripts/check_all.sh", 'CHECKS=(\n  "links|links in the pages"\n  "browser-tests|tests/ui"\n)\n')
        self.write("tests/ui/test_v12_hub.py", "")
        self.write(".github/scripts/test_workflows.py", "")
        rows = [f"| {item} | A change | `tests/ui/test_v12_hub.py`, `links` |" for item in v12_coverage.ITEMS]
        rows[2] = rows[2].replace("`links`", "`.github/scripts/test_workflows.py`")
        self.write(TABLE, "\n".join(["| Item | Change | Guarded by |", "|---|---|---|", *rows]) + "\n")

    def test_complete_table(self):
        self.assertAnswer("v12-coverage", "PASS", contains=["22 change items and the 3 test files and checks",
                                                              "test_workflows.py is run by GitHub's check-tests job"])

    def test_named_test_file_that_does_not_exist(self):
        (self.root / "tests/ui/test_v12_hub.py").unlink()
        self.assertAnswer("v12-coverage", "FAIL", contains=["F-01, F-02", "tests/ui/test_v12_hub.py does not exist"])

    def test_named_check_that_does_not_exist(self):
        self.replace(TABLE, "`links`", "`linkz`")
        self.assertAnswer("v12-coverage", "FAIL", contains=["F-01: no check of scripts/check_all.sh is called linkz"])

    def test_item_without_a_row(self):
        self.write(TABLE, re.sub(r"\| F-29 .*\n", "", self.read(TABLE)))
        self.assertAnswer("v12-coverage", "FAIL", contains=["no row for F-29"])

    def test_row_without_a_guard(self):
        self.write(TABLE, re.sub(r"(\| F-29 \| A change \|).*\n", r"\1 to do |\n", self.read(TABLE)))
        self.assertAnswer("v12-coverage", "FAIL", contains=["F-29 names no guard"])

    def test_test_file_that_no_check_runs(self):
        self.write("tests/other/test_x.py", "")
        self.replace(TABLE, "`links`", "`tests/other/test_x.py`")
        self.assertAnswer("v12-coverage", "FAIL", contains=["no check runs tests/other/test_x.py"])

    def test_missing_table(self):
        (self.root / TABLE).unlink()
        self.assertAnswer("v12-coverage", "FAIL", contains=["V12_COVERAGE.md is missing"])
