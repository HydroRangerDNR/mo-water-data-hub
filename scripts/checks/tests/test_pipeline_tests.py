"""pipeline-tests: only the eight known history tests become SKIP, and only when site/data/history/ is absent;
only the known data-date tests become SKIP, and only when their own source is overdue for a refresh."""

import ast
import datetime
import json
import sys
import textwrap
import unittest

from . import helpers

sys.path.insert(0, str(helpers.CHECKS))
import pipeline_tests  # noqa: E402  the check itself, for its list of date tests

# Made-up pipeline tests with the same ids as the eight real history tests. Each fails the way the real
# ones do on a computer without site/data/history/: the folder is missing.
HISTORY_MODULES = {
    "test_lakes.py": ("TestLakeHistory", ["test_lookbacks_match_the_chart", "test_series", "test_one_file_per_lake"]),
    "test_obs_wells.py": ("TestObsWellsGroundwaterTab", ["test_history_files", "test_known_well_history"]),
    "test_streamgages.py": ("TestStreamgagesStreamflowTab", ["test_history_files", "test_known_gages_history",
                                                              "test_today_is_the_history_value_for_the_data_date"]),
}


def module(class_name, tests, extra=""):
    body = "\n".join(f"    def {name}(self):\n        self.assertTrue((HISTORY / 'needed.json').is_file(), 'no history file')\n" for name in tests)
    return textwrap.dedent(f"""\
        import unittest
        from pathlib import Path
        HISTORY = Path(__file__).resolve().parents[2] / "site" / "data" / "history"

        class {class_name}(unittest.TestCase):
        """) + body + "\n    def test_other_data(self):\n        self.assertEqual(1 + 1, 2)\n" + extra


# Made-up date tests with the ids of two of the real ones. Each fails the way the real ones do when the committed
# data is a few days old.
DATE_TEST = textwrap.dedent("""\
    import unittest
    class {cls}(unittest.TestCase):
        def {name}(self):
            self.fail("value_date is 4 days before today")
    """)


def manifest(kept=(), **hours_old):
    """A manifest of daily sources, each last downloaded this many hours ago. kept: those whose last refresh failed."""
    now = datetime.datetime.now(datetime.timezone.utc)
    return json.dumps({"datasets": [
        {"id": name, "refresh_days": 1, "kept": {"reason": "the refresh did not finish"} if name in kept else None,
         "retrieved_utc": (now - datetime.timedelta(hours=hours)).strftime("%Y-%m-%dT%H:%M:%SZ")}
        for name, hours in hours_old.items()]})


class PipelineTests(helpers.CheckCase):

    def setUp(self):
        super().setUp()
        self.write("pipeline/tests/__init__.py", "")
        for file, (class_name, tests) in HISTORY_MODULES.items():
            self.write(f"pipeline/tests/{file}", module(class_name, tests))

    def test_history_absent_reports_only_the_eight_as_skip(self):
        output = self.assertAnswer("pipeline-tests", "PASS", contains=["8 history tests reported as SKIP"])
        self.assertEqual(output.count("note: SKIP pipeline.tests."), 8)

    def test_history_absent_after_a_refresh_fails(self):
        for setting in ("CHECK_CHARTS", "CHECK_DATA_AGE"):
            with self.subTest(setting=setting):
                self.assertAnswer("pipeline-tests", "FAIL", env=self.env(**{setting: "1"}),
                                  contains=["site/data/history/ is missing or empty"])
                self.assertAnswer("pipeline-tests", "PASS", env=self.env(**{setting: "0"}))

    def test_a_kept_source_without_charts_does_not_hold_back_the_others(self):
        # The Corps was down on a refresh that began with no histories: wells and gages have theirs, lakes none.
        after_refresh = self.env(CHECK_CHARTS="1", CHECK_DATA_AGE="1")
        for folder in ("wells", "gages"):
            self.write(f"site/data/history/{folder}/1.json", "[]")
        for file, (class_name, tests) in HISTORY_MODULES.items():
            if file != "test_lakes.py":
                self.write(f"pipeline/tests/{file}", module(class_name, tests).replace("needed.json", "wells/1.json"))
        sources = {"lakes": 5, "obs_wells": 0.1, "streamgages": 0.1}
        self.write("site/data/manifest.json", manifest(["lakes"], **sources))
        output = self.assertAnswer("pipeline-tests", "PASS", env=after_refresh, contains=["the refresh of lakes failed"])
        self.assertEqual(output.count("note: SKIP pipeline.tests.test_lakes.TestLakeHistory."), 3)
        # Not marked kept, or another source is: the charts are missing for no good reason.
        for kept in ([], ["obs_wells"]):
            self.write("site/data/manifest.json", manifest(kept, **sources))
            self.assertAnswer("pipeline-tests", "FAIL", env=after_refresh, contains=["test_lakes.TestLakeHistory.test_series"])
        # With a chart of its own, its history tests count.
        self.write("site/data/manifest.json", manifest(["lakes"], **sources))
        self.write("site/data/history/lakes/HAST.json", "[]")
        self.assertAnswer("pipeline-tests", "FAIL", env=after_refresh, contains=["test_lakes.TestLakeHistory.test_series"])

    def test_another_failure_is_never_hidden(self):
        self.write("pipeline/tests/test_rivers.py", textwrap.dedent("""\
            import unittest
            class TestRivers(unittest.TestCase):
                def test_planted_problem(self):
                    self.assertEqual("Missouri", "Mississippi")
            """))
        self.assertAnswer("pipeline-tests", "FAIL", contains=["pipeline.tests.test_rivers.TestRivers.test_planted_problem"])

    def test_a_test_that_skips_itself_says_why(self):
        self.write("pipeline/tests/test_rivers.py", textwrap.dedent("""\
            import unittest
            class TestRivers(unittest.TestCase):
                def test_list(self):
                    self.skipTest("the last good file was kept")
            """))
        self.assertAnswer("pipeline-tests", "PASS", contains=[
            "1 skipped", "note: SKIP pipeline.tests.test_rivers.TestRivers.test_list: the last good file was kept"])

    def test_a_history_test_in_another_class_is_not_skipped(self):
        # Same method name as a known history test, but a different id: it must fail.
        self.write("pipeline/tests/test_lakes_extra.py", module("TestLakeHistoryCopy", ["test_series"]))
        self.assertAnswer("pipeline-tests", "FAIL", contains=["test_lakes_extra.TestLakeHistoryCopy.test_series"])

    def test_with_history_present_every_test_must_pass(self):
        # The folder is there (as on GitHub after the cache is restored), but a file the tests need is not.
        self.write("site/data/history/lakes/HAST.json", "[]")
        self.assertAnswer("pipeline-tests", "FAIL", contains=["test_lakes.TestLakeHistory.test_series"])

    def test_with_history_present_and_tests_passing(self):
        self.write("site/data/history/needed.json", "[]")
        self.assertAnswer("pipeline-tests", "PASS", contains=["11 passed, 0 skipped."])

    def test_a_passing_tests_made_up_warning_is_not_shown(self):
        # GitHub turns such a line into a warning on the run, which would look like a real outage.
        self.write("site/data/history/needed.json", "[]")
        self.write("pipeline/tests/test_gage_statistics.py", textwrap.dedent("""\
            import unittest
            class TestOutage(unittest.TestCase):
                def test_reference_copy(self):
                    print("::warning title=Gage statistics::200 gages use the reference copy")
            """))
        output = self.assertAnswer("pipeline-tests", "PASS", contains=["12 tests"])
        self.assertNotIn("::warning", output)

    def plant_date_tests(self, corps_reservoirs, drought, kept=()):
        """One failing date test in each of two sources, last downloaded this many hours ago."""
        self.write("pipeline/tests/test_corps_reservoirs.py", DATE_TEST.format(cls="TestCorpsReservoirs", name="test_dates"))
        self.write("pipeline/tests/test_drought.py", DATE_TEST.format(cls="TestDroughtByCounty", name="test_dates"))
        self.write("site/data/manifest.json", manifest(kept, corps_reservoirs=corps_reservoirs, drought=drought))

    def test_date_tests_skip_when_their_sources_are_overdue(self):
        self.plant_date_tests(80, 80)
        output = self.assertAnswer("pipeline-tests", "PASS", contains=["2 data-date tests reported as SKIP", "3.3 days ago"])
        self.assertIn("Merge main, or run the data refresh", output)

    def test_date_tests_fail_on_fresh_data(self):
        self.plant_date_tests(3, 3)
        self.assertAnswer("pipeline-tests", "FAIL", contains=["test_corps_reservoirs.TestCorpsReservoirs.test_dates",
                                                              "test_drought.TestDroughtByCounty.test_dates"])

    def test_one_overdue_source_does_not_excuse_another(self):
        # After a drought run: the Corps lakes are overdue, drought was just downloaded.
        self.plant_date_tests(corps_reservoirs=80, drought=0.1)
        output = self.assertAnswer("pipeline-tests", "FAIL", contains=["test_drought.TestDroughtByCounty.test_dates: "])
        self.assertIn("note: SKIP pipeline.tests.test_corps_reservoirs.TestCorpsReservoirs.test_dates", output)

    def test_date_tests_fail_when_asked_to_count(self):
        self.plant_date_tests(80, 80)
        self.assertAnswer("pipeline-tests", "FAIL", env=self.env(CHECK_DATA_AGE="1"),
                          contains=["test_corps_reservoirs.TestCorpsReservoirs.test_dates"])

    def test_after_a_full_refresh_only_a_kept_source_is_excused(self):
        # The Corps has not answered for three days. The manifest says its last good file was kept.
        full = self.env(CHECK_DATA_AGE="1")
        self.write("site/data/history/needed.json", "[]")
        self.plant_date_tests(corps_reservoirs=80, drought=80, kept=["corps_reservoirs"])
        output = self.assertAnswer("pipeline-tests", "FAIL", env=full, contains=["test_drought.TestDroughtByCounty.test_dates: "])
        self.assertIn("note: SKIP pipeline.tests.test_corps_reservoirs.TestCorpsReservoirs.test_dates", output)
        self.plant_date_tests(corps_reservoirs=80, drought=80, kept=["corps_reservoirs", "drought"])
        self.assertAnswer("pipeline-tests", "PASS", env=full, contains=["2 data-date tests reported as SKIP"])

    def test_date_tests_fail_when_the_data_age_is_unknown(self):
        self.plant_date_tests(80, 80)
        (self.root / "site/data/manifest.json").unlink()
        self.assertAnswer("pipeline-tests", "FAIL", contains=["TestDroughtByCounty.test_dates"])

    def test_old_data_hides_no_other_failure(self):
        self.plant_date_tests(80, 80)
        self.write("pipeline/tests/test_lakes_dates.py", DATE_TEST.format(cls="TestLakesCopy", name="test_dates"))
        self.assertAnswer("pipeline-tests", "FAIL", contains=["test_lakes_dates.TestLakesCopy.test_dates"])

    def test_an_import_error_fails(self):
        self.write("pipeline/tests/test_broken.py", "import a_module_that_does_not_exist\n")
        self.assertAnswer("pipeline-tests", "FAIL", contains=["test_broken"])

    def test_no_tests_folder_fails(self):
        for file in list(HISTORY_MODULES) + ["__init__.py"]:
            (self.root / "pipeline/tests" / file).unlink()
        (self.root / "pipeline/tests").rmdir()
        self.assertAnswer("pipeline-tests", "FAIL", contains=["pipeline/tests/ is missing"])


class TheListOfDateTests(unittest.TestCase):
    """DATA_AGE_TESTS names real tests, and every test that checks how old a published file is."""

    FOLDER = helpers.REPO / "pipeline" / "tests"

    def sources_of(self, path):
        """{"test_x.Class.method": its source} for one test file."""
        text = path.read_text(encoding="utf-8")
        return {f"{path.stem}.{group.name}.{test.name}": ast.get_source_segment(text, test)
                for group in ast.parse(text).body if isinstance(group, ast.ClassDef)
                for test in group.body if isinstance(test, ast.FunctionDef) and test.name.startswith("test_")}

    def test_the_list_is_complete(self):
        real = {}
        for path in sorted(self.FOLDER.glob("test_*.py")):
            real.update(self.sources_of(path))
        listed = [test for tests in pipeline_tests.DATA_AGE_TESTS.values() for test in tests]
        self.assertEqual([test for test in listed if test not in real], [])
        ages = [test for test, source in real.items() if "age_days(self." in source]
        self.assertGreater(len(ages), 15)
        self.assertEqual([test for test in ages if test not in listed], [])
        # How old a file's newest value is counts from the day it was downloaded (helpers.download_day). Counted
        # from today, a value that passed in the morning fails the evening's streamflow run.
        # pipeline/tests/test_data_dates.py replays such a day.
        self.assertEqual([test for test in listed if "today()" in real[test]], [])
