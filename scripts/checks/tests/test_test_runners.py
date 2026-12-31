"""analysis-offline-tests, rules-tests and engine-tests: a planted failing test fails the check."""

import os
import tempfile
import textwrap
import unittest

from . import helpers

PASSING = textwrap.dedent("""\
    import unittest
    class TestFine(unittest.TestCase):
        def test_fine(self):
            self.assertTrue(True)
    """)
FAILING = textwrap.dedent("""\
    import unittest
    class TestPlanted(unittest.TestCase):
        def test_planted_problem(self):
            self.assertEqual(2 + 2, 5)
    """)
NEEDS_WORKBOOK = textwrap.dedent("""\
    import os, unittest
    @unittest.skipUnless(os.environ.get("MGS_WORKBOOK"), "MGS_WORKBOOK is not set")
    class TestWithWorkbook(unittest.TestCase):
        def test_rows(self):
            self.assertTrue(os.path.isfile(os.environ["MGS_WORKBOOK"]))
    """)


# A stand-in for the Site survey's wall-clock test, with the real test's id. It fails on its first run only (as on a
# busy computer) when ONCE is set, and on every run otherwise.
SLOW_ONCE = textwrap.dedent("""\
    import unittest
    from pathlib import Path
    MARK = Path(__file__).with_name("tried.txt")
    class TestClayCountySite(unittest.TestCase):
        def test_runs_in_a_few_seconds(self):
            if ONCE and MARK.exists():
                return
            MARK.write_text("1")
            self.assertLess(20.3, 10)
    """)
# The same for the engine's processor-time tests, with a real test's name.
SPEED_TEST = "speed: 400 draws x 400 wells in under 150 ms of processor time"
SLOW_ONCE_JS = ('import test from "node:test";\nimport assert from "node:assert/strict";\n'
                'import { existsSync, writeFileSync } from "node:fs";\n'
                'const mark = new URL("./tried.txt", import.meta.url);\n'
                'test("' + SPEED_TEST + '", () => {\n'
                '  if (ONCE && existsSync(mark)) return;\n'
                '  writeFileSync(mark, "1"); assert.ok(180 < 150, "open aquifer took 180 ms");\n'
                '});\n')


class AnalysisOfflineTests(helpers.CheckCase):

    def setUp(self):
        super().setUp()
        for folder in ("analysis", "analysis/tests", "offline/tests"):
            self.write(f"{folder}/__init__.py", "")
        self.write("analysis/tests/test_fine.py", PASSING)
        self.write("offline/tests/test_fine.py", PASSING)

    def test_both_folders_passing(self):
        self.assertAnswer("analysis-offline-tests", "PASS", contains=["analysis/tests: 1 tests", "offline/tests: 1 tests"])

    def test_planted_offline_failure(self):
        self.write("offline/tests/test_planted.py", FAILING)
        self.assertAnswer("analysis-offline-tests", "FAIL", contains=["offline.tests.test_planted.TestPlanted.test_planted_problem"])

    def test_planted_analysis_failure(self):
        self.write("analysis/tests/test_planted.py", FAILING)
        self.assertAnswer("analysis-offline-tests", "FAIL", contains=["analysis.tests.test_planted"])

    def test_timing_test_that_passes_on_its_retry(self):
        self.write("analysis/tests/test_clay_county_site.py", "ONCE = True\n" + SLOW_ONCE)
        self.assertAnswer("analysis-offline-tests", "PASS", contains=["timing test passed on its one retry",
                                                                        "test_runs_in_a_few_seconds"])

    def test_timing_test_that_fails_twice(self):
        self.write("analysis/tests/test_clay_county_site.py", "ONCE = False\n" + SLOW_ONCE)
        self.assertAnswer("analysis-offline-tests", "FAIL", contains=["TestClayCountySite.test_runs_in_a_few_seconds"])

    def test_no_retry_beside_another_failure(self):
        self.write("analysis/tests/test_clay_county_site.py", "ONCE = True\n" + SLOW_ONCE)
        self.write("analysis/tests/test_planted.py", FAILING)
        output = self.assertAnswer("analysis-offline-tests", "FAIL", contains=["test_runs_in_a_few_seconds",
                                                                                "test_planted_problem"])
        self.assertNotIn("retry", output)

    def test_missing_folder(self):
        for name in ("test_fine.py", "__init__.py"):
            (self.root / "offline/tests" / name).unlink()
        (self.root / "offline/tests").rmdir()
        self.assertAnswer("analysis-offline-tests", "FAIL", contains=["offline/tests/ is missing"])


class RulesTests(helpers.CheckCase):

    def setUp(self):
        super().setUp()
        self.write("pipeline/drawdown_values/tests/__init__.py", "")
        self.write("pipeline/drawdown_values/tests/test_fine.py", PASSING)
        self.write("pipeline/drawdown_values/tests/test_workbook.py", NEEDS_WORKBOOK)

    def test_workbook_tests_skip_without_the_workbook(self):
        self.assertAnswer("rules-tests", "PASS", contains=["1 skipped: MGS_WORKBOOK is not set", "MGS_WORKBOOK is not set, so"])

    def test_with_the_workbook(self):
        with tempfile.NamedTemporaryFile(suffix=".xlsx") as workbook:
            self.assertAnswer("rules-tests", "PASS", env=self.env(MGS_WORKBOOK=workbook.name),
                              contains=["2 tests: 2 passed, 0 skipped (with the workbook"])

    def test_workbook_setting_naming_no_file(self):
        missing = os.path.join(str(self.root), "nowhere.xlsx")
        self.assertAnswer("rules-tests", "FAIL", env=self.env(MGS_WORKBOOK=missing), contains=["names no file"])

    def test_planted_rule_failure(self):
        self.write("pipeline/drawdown_values/tests/test_planted.py", FAILING)
        self.assertAnswer("rules-tests", "FAIL", contains=["test_planted.TestPlanted.test_planted_problem"])


@unittest.skipUnless(helpers.NODE, "Node.js is not installed here")
class EngineTests(helpers.CheckCase):

    def setUp(self):
        super().setUp()
        self.write("site/drawdown/engine/package.json", '{ "type": "module" }\n')
        self.write("site/drawdown/engine/tests/fine.test.js",
                   'import test from "node:test";\nimport assert from "node:assert/strict";\n'
                   'test("a drop is a number", () => assert.equal(typeof 1.8, "number"));\n')

    def test_passing(self):
        self.assertAnswer("engine-tests", "PASS", contains=["1 tests, 1 pass"])

    def test_planted_failing_test(self):
        self.write("site/drawdown/engine/tests/planted.test.js",
                   'import test from "node:test";\nimport assert from "node:assert/strict";\n'
                   'test("the planted drop", () => assert.equal(1.8, 5.1));\n')
        self.assertAnswer("engine-tests", "FAIL", contains=["the planted drop"])

    def test_a_test_file_that_cannot_load(self):
        self.write("site/drawdown/engine/tests/broken.test.js", 'import { nothing } from "./not-there.js";\n')
        self.assertAnswer("engine-tests", "FAIL")

    def test_timing_test_that_passes_on_its_retry(self):
        self.write("site/drawdown/engine/tests/ensemble_solve.test.js", "const ONCE = true;\n" + SLOW_ONCE_JS)
        self.assertAnswer("engine-tests", "PASS", contains=["timing test passed on its one retry", SPEED_TEST])

    def test_timing_test_that_fails_twice(self):
        self.write("site/drawdown/engine/tests/ensemble_solve.test.js", "const ONCE = false;\n" + SLOW_ONCE_JS)
        self.assertAnswer("engine-tests", "FAIL", contains=[SPEED_TEST])

    def test_no_retry_beside_another_failure(self):
        self.write("site/drawdown/engine/tests/ensemble_solve.test.js", "const ONCE = true;\n" + SLOW_ONCE_JS)
        self.write("site/drawdown/engine/tests/planted.test.js",
                   'import test from "node:test";\nimport assert from "node:assert/strict";\n'
                   'test("the planted drop", () => assert.equal(1.8, 5.1));\n')
        output = self.assertAnswer("engine-tests", "FAIL", contains=[SPEED_TEST, "the planted drop"])
        self.assertNotIn("retry", output)


class EngineWithoutNode(helpers.CheckCase):

    def setUp(self):
        super().setUp()
        self.write("site/drawdown/engine/tests/fine.test.js", "")
        self.empty_path = tempfile.TemporaryDirectory()
        self.addCleanup(self.empty_path.cleanup)

    def test_skips_on_a_maintainers_computer(self):
        self.assertAnswer("engine-tests", "SKIP", env=self.env(PATH=self.empty_path.name), contains=["not installed"])

    def test_fails_on_ci(self):
        self.assertAnswer("engine-tests", "FAIL", env=self.env(PATH=self.empty_path.name, CI="true"), contains=["CI runner"])


@unittest.skipUnless(helpers.NODE, "Node.js is not installed here")
class PacketTests(helpers.CheckCase):

    def setUp(self):
        super().setUp()
        self.write("tests/packet/receipt.test.mjs",
                   'import test from "node:test";\nimport assert from "node:assert/strict";\n'
                   'test("a receipt reads back", () => assert.equal("ok", "ok"));\n')

    def test_passing(self):
        self.assertAnswer("packet-tests", "PASS", contains=["1 tests, 1 pass"])

    def test_planted_failing_test(self):
        self.write("tests/packet/recheck.test.mjs",
                   'import test from "node:test";\nimport assert from "node:assert/strict";\n'
                   'test("the planted checksum", () => assert.equal("a1b2", "ffff"));\n')
        self.assertAnswer("packet-tests", "FAIL", contains=["the planted checksum"])

    def test_no_test_files(self):
        (self.root / "tests/packet/receipt.test.mjs").unlink()
        self.assertAnswer("packet-tests", "FAIL", contains=["holds no test files"])

    def test_without_node_on_ci(self):
        with tempfile.TemporaryDirectory() as empty:
            self.assertAnswer("packet-tests", "SKIP", env=self.env(PATH=empty), contains=["not installed"])
            self.assertAnswer("packet-tests", "FAIL", env=self.env(PATH=empty, CI="true"), contains=["CI runner"])
