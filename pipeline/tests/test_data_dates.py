"""
The date tests give one answer all day, whichever run asks.

The 5:47 AM run downloads everything. The streamflow runs after it, through
1:53 AM, download only the gages, but every test must still pass before they
can publish. So lake, well and drought values that were just new enough at
5:47 AM must still pass that evening and after midnight, and values that were
too old must fail at every hour.

These tests copy the published files, give their newest values the oldest age
allowed (or one day more), move the clock through a day, and run the real date
tests on the copies. Nothing is downloaded.
"""

import json
import tempfile
import unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

from pipeline.common import DATA_DIR
from pipeline.sources import (corps_reservoirs, drought, drought_declarations, lakes, obs_wells,
                              streamgages)
# The modules, not their classes: unittest would run a class named here a second time.
from pipeline.tests import (helpers, test_corps_reservoirs, test_drought, test_drought_declarations,
                            test_lakes, test_obs_wells, test_streamgages)

TEST_MODULES = (test_corps_reservoirs, test_drought, test_drought_declarations, test_lakes, test_obs_wells,
                test_streamgages)
# Each test that judges how old a daily source's newest value is.
DATE_TESTS = {
    "pipeline.tests.test_corps_reservoirs.TestCorpsReservoirs.test_dates",
    "pipeline.tests.test_corps_reservoirs.TestCorpsReservoirs.test_gavins_point",
    "pipeline.tests.test_drought.TestDroughtByCounty.test_dates",
    "pipeline.tests.test_lakes.TestLakeGroups.test_dates",
    "pipeline.tests.test_lakes.TestLakeHistory.test_series",
    "pipeline.tests.test_lakes.TestLakes.test_dates",
    "pipeline.tests.test_obs_wells.TestObsWells.test_dates",
    "pipeline.tests.test_streamgages.TestStreamgages.test_dates",
}
# Of those, the one that judges each file as a whole.
FILE_TESTS = {test for test in DATE_TESTS if test.endswith(".test_dates")}
ORDERS_TEST = "pipeline.tests.test_drought_declarations.TestPublishedFile.test_passes_every_check"

# The oldest a daily value and a Drought Monitor map may be when downloaded.
VALUE_DAYS = 3
MAP_DAYS = test_drought.MAX_MAP_AGE_DAYS

# When the 5:47 AM run has its files, in standard and in daylight time. Both
# are Fridays, so a map (always a Tuesday's) can be exactly 10 days old.
WINTER = datetime(2027, 1, 1, 11, 50, tzinfo=timezone.utc)
SUMMER = datetime(2026, 7, 10, 10, 50, tzinfo=timezone.utc)
# Hours later: the checks of that publish, then of each later run. From the
# evening on it is tomorrow on GitHub's computers, which keep UTC; for the last
# two it is tomorrow in Missouri too.
HOURS_LATER = (0.3, 4.5, 8.5, 12.7, 16.7, 20.7, 23.8)


def clock_at(moment):
    """Patches that make it this moment for the date tests, in every way one could ask the time."""
    class MovedDatetime(datetime):
        @classmethod
        def now(cls, tz=None):
            return moment.astimezone(tz)

    class MovedDate(date):
        @classmethod
        def today(cls):
            return moment.date()  # the UTC date, as on GitHub's computers

    moved = {"datetime": MovedDatetime, "date": MovedDate,
             "central_today": lambda: helpers.to_central_date(moment)}
    return [mock.patch.object(module, name, fake) for module in (helpers, *TEST_MODULES)
            for name, fake in moved.items() if hasattr(module, name)]


class TestOneAnswerAllDay(unittest.TestCase):

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        for patch in (mock.patch.object(helpers, "DATA_DIR", self.folder),
                      mock.patch.object(lakes, "HISTORY_FOLDER", self.folder)):
            patch.start()
            self.addCleanup(patch.stop)

    def copy(self, filename, downloaded, newest, fields=()):
        """Copy a published file, as if downloaded then with the day newest in these fields. Returns its records."""
        with open(DATA_DIR / filename, encoding="utf-8") as f:
            document = json.load(f)
        document["metadata"].update(retrieved_utc=downloaded.strftime("%Y-%m-%dT%H:%M:%SZ"),
                                    data_date=newest.isoformat())
        records = [f["properties"] for f in document["features"]] if "features" in document else document["data"]
        for field in fields:
            for record in records:
                if record[field] is not None:
                    record[field] = newest.isoformat()
        self.write(filename, document)
        return records

    def write(self, filename, document):
        (self.folder / filename).write_text(json.dumps(document), encoding="utf-8")

    def copy_all(self, downloaded, days_too_old=0):
        """Every daily source's file, its values at the oldest age allowed plus this many days."""
        morning = helpers.to_central_date(downloaded)
        newest = morning - timedelta(days=VALUE_DAYS + days_too_old)
        self.copy(corps_reservoirs.OUTPUT_FILE, downloaded, newest, ["value_date"])
        self.copy(obs_wells.OUTPUT_FILE, downloaded, newest, ["level_date"])
        self.copy(streamgages.OUTPUT_FILE, downloaded, newest, ["flow_date"])
        self.copy_lake_groups(downloaded, newest, kept=False)
        self.copy(drought.COUNTY_FILE, downloaded, morning - timedelta(days=MAP_DAYS + days_too_old))
        for lake in self.copy(lakes.CHECK_FILE, downloaded, newest, ["obs_date", "pct_date"]):
            self.write_chart(lake, newest)

    def copy_lake_groups(self, downloaded, newest, kept):
        """kept: the statewide total is an earlier day's, because too many lakes did not answer. The real one may be."""
        self.copy(lakes.GROUPS_FILE, downloaded, newest, ["as_of"])
        document = json.loads((self.folder / lakes.GROUPS_FILE).read_text(encoding="utf-8"))
        document["data"][0]["kept"] = kept
        self.write(lakes.GROUPS_FILE, document)

    def write_chart(self, lake, newest):
        """A made-up chart for one lake: the same value on each of 40 days."""
        unit, value = ("ft", 700) if lake["pct_full"] is None else ("percent", 80)
        series = [[(newest - timedelta(days=n)).isoformat(), value] for n in reversed(range(40))]
        metadata = dict.fromkeys(test_lakes.HISTORY_METADATA)
        metadata.update(unit=unit, record_count=len(series), data_date=series[-1][0],
                        label=f"{lake['lake_name']}, percent full (not available for a level chart)")
        self.write(f"{lake['lake_id']}.json", {"metadata": metadata, "series": series})

    def failed(self, tests, moment):
        """The ids of these tests that do not pass at this moment."""
        patches = clock_at(moment)
        for patch in patches:
            patch.start()
        try:
            result = unittest.TestResult()
            unittest.defaultTestLoader.loadTestsFromNames(sorted(tests)).run(result)
        finally:
            for patch in patches:
                patch.stop()
        self.assertEqual((result.testsRun, result.errors, result.skipped), (len(tests), [], []))
        return {test.id() for test, _ in result.failures}

    def check_all_day(self, tests, downloaded, expected):
        """Check that exactly the expected tests fail, at every hour."""
        for hours in HOURS_LATER:
            with self.subTest(downloaded=downloaded, hours_later=hours):
                self.assertEqual(self.failed(tests, downloaded + timedelta(hours=hours)), expected)

    def test_just_new_enough_in_the_morning_passes_all_day(self):
        for morning in (WINTER, SUMMER):
            self.copy_all(morning)
            self.check_all_day(DATE_TESTS, morning, set())

    def test_too_old_in_the_morning_fails_all_day(self):
        for morning in (WINTER, SUMMER):
            self.copy_all(morning, days_too_old=1)
            in_the_morning = self.failed(DATE_TESTS, morning)
            self.assertLessEqual(FILE_TESTS, in_the_morning)
            self.check_all_day(DATE_TESTS, morning, in_the_morning)

    def test_a_kept_lake_total_has_its_own_limit_all_day(self):
        test = "pipeline.tests.test_lakes.TestLakeGroups.test_dates"
        self.copy_all(WINTER)
        for days, expected in ((lakes.LATEST_DAYS + 1, set()), (lakes.LATEST_DAYS + 2, {test})):
            self.copy_lake_groups(WINTER, helpers.to_central_date(WINTER) - timedelta(days=days), kept=True)
            self.check_all_day([test], WINTER, expected)

    def test_a_file_not_refreshed_for_three_days_fails(self):
        self.copy_all(WINTER)
        self.assertEqual(self.failed(DATE_TESTS, WINTER + timedelta(days=3.1)), FILE_TESTS)

    def test_an_order_on_its_last_day_passes_all_day(self):
        # The list of drought orders was right when the full run checked it. (Made-up orders, not today's list.)
        document = helpers.sample("drought_declarations.json")
        document["metadata"] = {"retrieved_utc": WINTER.strftime("%Y-%m-%dT%H:%M:%SZ")}
        document["declarations"][-1].update(status="in force", expires=WINTER.date().isoformat())
        self.write(drought_declarations.OUTPUT_FILE, document)
        self.check_all_day([ORDERS_TEST], WINTER, set())


if __name__ == "__main__":
    unittest.main()
