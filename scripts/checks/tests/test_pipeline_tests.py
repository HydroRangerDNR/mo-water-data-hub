"""pipeline-tests: only the eight known history tests become SKIP, and only when site/data/history/ is absent;
only the ten known data-date tests become SKIP, and only when the committed data is over a day old."""

import textwrap

from . import helpers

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


def manifest(hours_old):
    import datetime
    when = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(hours=hours_old)
    return '{"refreshed_utc": "' + when.strftime("%Y-%m-%dT%H:%M:%SZ") + '"}'


class PipelineTests(helpers.CheckCase):

    def setUp(self):
        super().setUp()
        self.write("pipeline/tests/__init__.py", "")
        for file, (class_name, tests) in HISTORY_MODULES.items():
            self.write(f"pipeline/tests/{file}", module(class_name, tests))

    def test_history_absent_reports_only_the_eight_as_skip(self):
        output = self.assertAnswer("pipeline-tests", "PASS", contains=["8 history tests reported as SKIP"])
        self.assertEqual(output.count("note: SKIP pipeline.tests."), 8)

    def test_another_failure_is_never_hidden(self):
        self.write("pipeline/tests/test_rivers.py", textwrap.dedent("""\
            import unittest
            class TestRivers(unittest.TestCase):
                def test_planted_problem(self):
                    self.assertEqual("Missouri", "Mississippi")
            """))
        self.assertAnswer("pipeline-tests", "FAIL", contains=["pipeline.tests.test_rivers.TestRivers.test_planted_problem"])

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

    def plant_date_tests(self, hours_old):
        self.write("pipeline/tests/test_corps_reservoirs.py", DATE_TEST.format(cls="TestCorpsReservoirs", name="test_dates"))
        self.write("pipeline/tests/test_drought.py", DATE_TEST.format(cls="TestDroughtByCounty", name="test_dates"))
        self.write("site/data/manifest.json", manifest(hours_old))

    def test_date_tests_skip_when_the_data_is_old(self):
        self.plant_date_tests(hours_old=80)
        output = self.assertAnswer("pipeline-tests", "PASS", contains=["2 data-date tests reported as SKIP", "3.3 days old"])
        self.assertIn("Merge main, or run the nightly refresh", output)

    def test_date_tests_fail_on_fresh_data(self):
        self.plant_date_tests(hours_old=3)
        self.assertAnswer("pipeline-tests", "FAIL", contains=["test_corps_reservoirs.TestCorpsReservoirs.test_dates",
                                                              "test_drought.TestDroughtByCounty.test_dates"])

    def test_date_tests_fail_when_asked_to_count(self):
        self.plant_date_tests(hours_old=80)
        self.assertAnswer("pipeline-tests", "FAIL", env=self.env(CHECK_DATA_AGE="1"),
                          contains=["test_corps_reservoirs.TestCorpsReservoirs.test_dates"])

    def test_date_tests_fail_when_the_data_age_is_unknown(self):
        self.plant_date_tests(hours_old=80)
        (self.root / "site/data/manifest.json").unlink()
        self.assertAnswer("pipeline-tests", "FAIL", contains=["TestDroughtByCounty.test_dates"])

    def test_old_data_hides_no_other_failure(self):
        self.plant_date_tests(hours_old=80)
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
