"""
Checks on the saved copies of USGS answers (pipeline/usgs_water_data.py): one
bad reply must never take the place of a good saved copy, and must be asked
for again on the next run. Everything here is made up; nothing is downloaded.

  daily values - an empty reply, a reply cut to its first page, a failed full
                 reload and a short ordinary night
  statistics   - an empty reply, a short one, one without percentiles, one
                 bad request among good ones, and sites that have none
  percentiles  - the class of a flow close to a limit, and of a dry stream
  collections  - a page that does not come is an error, not an empty list
"""

import json
import tempfile
import unittest
from datetime import date, timedelta
from pathlib import Path
from unittest import mock

from pipeline import usgs_water_data

PARAMS = {"bbox": "0,0,1,1", "parameter_code": "00060"}
SITES = [f"USGS-{n:08d}" for n in range(20)]   # one request for statistics
KEEP_DAYS, RECENT_DAYS = 405, 30
FIRST_NIGHT = date(2026, 12, 21)
# The night the whole period is due to be downloaded again.
RELOAD_NIGHT = FIRST_NIGHT + timedelta(days=usgs_water_data.FULL_RELOAD_DAYS + 1)


class SavedCopyTest(unittest.TestCase):
    """Runs each test with its own empty cache folder."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        for patch in (mock.patch.object(usgs_water_data, "CACHE_DIR", self.folder),
                      mock.patch.object(usgs_water_data, "PAUSE_SECONDS", 0),
                      mock.patch("builtins.print")):
            patch.start()
            self.addCleanup(patch.stop)

    def saved(self):
        """The saved copy, as a dictionary."""
        return json.loads((self.folder / "test.json").read_text(encoding="utf-8"))


class TestDailyValues(SavedCopyTest):

    def night(self, today, answer=lambda records, days: records, flow="5"):
        """
        One run. USGS has a flow for every site and day; answer(records, days
        asked for) is what it sends. Returns {site: {date: flow}}, and keeps
        the number of days of each request in self.asked.
        """
        self.asked = []

        def usgs(collection, params):
            first, last = (date.fromisoformat(day) for day in params["datetime"].split("/"))
            self.asked.append((last - first).days)
            days = [first + timedelta(days=n) for n in range((last - first).days)]
            records = [{"properties": {"monitoring_location_id": site, "statistic_id": "00003",
                                       "time_series_id": "q", "time": day.isoformat(), "value": flow}}
                       for day in reversed(days) for site in SITES]
            return answer(records, len(days))

        with mock.patch.object(usgs_water_data, "collection_items", usgs):
            result = usgs_water_data.daily_values_with_history(
                "test", PARAMS, today, recent_days=RECENT_DAYS, keep_days=KEEP_DAYS)
        return {site: statistics["00003"]["values"] for site, statistics in result.items()}

    def check_tried_again_and_replaced(self, night):
        """On the next run the whole period is asked for, and a healthy reply is used."""
        flows = self.night(night, flow="7")
        self.assertEqual(self.asked, [KEEP_DAYS])
        self.assertEqual(self.saved()["full_download"], night.isoformat())
        self.assertEqual({flow for days in flows.values() for flow in days.values()}, {7})

    def test_empty_reply(self):
        self.night(FIRST_NIGHT)
        before = self.saved()
        with self.assertRaisesRegex(RuntimeError, "Nothing was saved"):
            self.night(RELOAD_NIGHT, lambda records, days: [])
        self.assertEqual(self.saved(), before)
        self.check_tried_again_and_replaced(RELOAD_NIGHT + timedelta(days=1))

    def test_empty_reply_with_nothing_saved(self):
        with self.assertRaisesRegex(RuntimeError, "Nothing was saved"):
            self.night(FIRST_NIGHT, lambda records, days: [])
        self.assertFalse((self.folder / "test.json").exists())

    def check_reload_not_used(self, answer):
        """The run goes on with the saved copy and tonight's recent days."""
        self.night(FIRST_NIGHT)
        flows = self.night(RELOAD_NIGHT, answer, flow="6")
        self.assertEqual(self.asked, [KEEP_DAYS, 34])  # back to 3 days before the last update
        self.assertEqual(self.saved()["full_download"], FIRST_NIGHT.isoformat())
        for site in SITES:
            self.assertEqual(len(flows[site]), KEEP_DAYS, site)  # no day is missing
            self.assertEqual(flows[site][RELOAD_NIGHT - timedelta(days=365)], 5)
            self.assertEqual(flows[site][RELOAD_NIGHT - timedelta(days=1)], 6)
        self.check_tried_again_and_replaced(RELOAD_NIGHT + timedelta(days=1))

    def test_only_the_first_page(self):
        # USGS sends the newest quarter of a long request, and all of a short one.
        self.check_reload_not_used(lambda records, days: records[:len(records) // 4] if days > 100 else records)

    def test_only_some_sites(self):
        self.check_reload_not_used(lambda records, days: [
            r for r in records if days < 100 or r["properties"]["monitoring_location_id"] in SITES[:17]])

    def test_failed_reload(self):
        def fails_when_long(records, days):
            if days > 100:
                raise RuntimeError("HTTP 504 Gateway Timeout")
            return records
        self.check_reload_not_used(fails_when_long)

    def test_one_site_missing_from_a_good_reload_keeps_its_values(self):
        self.night(FIRST_NIGHT)
        flows = self.night(RELOAD_NIGHT, lambda records, days: [
            r for r in records if r["properties"]["monitoring_location_id"] != SITES[0]], flow="6")
        self.assertEqual(self.saved()["full_download"], RELOAD_NIGHT.isoformat())
        self.assertEqual(set(flows[SITES[0]].values()), {5})
        self.assertEqual(set(flows[SITES[1]].values()), {6})

    def test_short_ordinary_night_loses_no_days(self):
        self.night(FIRST_NIGHT)
        flows = self.night(FIRST_NIGHT + timedelta(days=1), lambda records, days: records[:len(records) // 2],
                           flow="6")
        self.assertEqual(self.asked, [RECENT_DAYS])
        for site in SITES:
            self.assertEqual(len(flows[site]), KEEP_DAYS, site)
            self.assertEqual(flows[site][FIRST_NIGHT], 6)
            self.assertEqual(flows[site][FIRST_NIGHT - timedelta(days=25)], 5)

    def test_a_flow_usgs_takes_back_for_ice_is_dropped(self):
        # A blank with a remark is an answer, so it replaces the saved number.
        self.night(FIRST_NIGHT)

        def iced(records, days):
            for r in records:
                r["properties"].update(value=None, qualifier=["ICE"])
            return records
        flows = self.night(FIRST_NIGHT + timedelta(days=1), iced)
        self.assertNotIn(FIRST_NIGHT - timedelta(days=5), flows[SITES[0]])
        self.assertIn(FIRST_NIGHT - timedelta(days=50), flows[SITES[0]])


class TestStatistics(SavedCopyTest):

    WHOLE_YEAR = [{"ts": "q", "stat": "00003", "days": {
        (date(2024, 1, 1) + timedelta(days=n)).strftime("%m-%d"): [30, 1, 2, 3, 4, 5, 6, 7, 8, 9]
        for n in range(366)}}]
    TWO_MONTHS = [{**WHOLE_YEAR[0], "days": dict(list(WHOLE_YEAR[0]["days"].items())[:60])}]
    # Every day with its lowest and highest flow, and no percentiles.
    NO_PERCENTILES = [{**WHOLE_YEAR[0], "days": {day: [30, 1, None, None, None, None, None, None, None, 9]
                                                 for day in WHOLE_YEAR[0]["days"]}}]

    def night(self, today, answer, sites=SITES):
        """One run with answer, {site: series}, from the statistics service; keeps the sites asked for."""
        self.asked = []

        def service(sites, parameter):
            self.asked += sites
            return {site: answer[site] for site in sites if site in answer}

        with mock.patch.object(usgs_water_data, "_download_normals", service):
            return usgs_water_data.day_of_year_normals(sites, "00060", "test", today)

    def test_empty_and_short_replies(self):
        # The last site has never had statistics.
        healthy = {site: self.WHOLE_YEAR for site in SITES[:-1]}
        self.assertEqual(self.night(FIRST_NIGHT, healthy)[SITES[-1]], [])
        before = self.saved()
        for bad in ({}, {site: self.TWO_MONTHS for site in healthy},
                    {site: self.NO_PERCENTILES for site in healthy},
                    {**healthy, SITES[0]: self.NO_PERCENTILES}):
            result = self.night(RELOAD_NIGHT, bad)
            self.assertLessEqual(set(healthy), set(self.asked))
            for site in healthy:
                self.assertEqual(result[site], self.WHOLE_YEAR, site)
                if bad.get(site) is not healthy[site]:
                    self.assertEqual(self.saved()["sites"][site], before["sites"][site])
        # Asked for again the next night; a healthy reply then lasts a month.
        next_night = RELOAD_NIGHT + timedelta(days=1)
        self.night(next_night, healthy)
        self.assertIn(SITES[0], self.asked)
        self.assertEqual(self.saved()["sites"][SITES[0]]["fetched"], next_night.isoformat())
        self.night(next_night + timedelta(days=1), healthy)
        self.assertNotIn(SITES[0], self.asked)

    def test_empty_reply_with_nothing_saved(self):
        # Not saved as "these sites have no statistics", so asked for again.
        for bad in ({}, {site: self.NO_PERCENTILES for site in SITES}):
            self.assertEqual(self.night(FIRST_NIGHT, bad), {})
            self.night(FIRST_NIGHT + timedelta(days=1), bad)
            self.assertEqual(self.asked, SITES)

    def test_one_bad_request_among_good_ones_with_nothing_saved(self):
        # 60 sites are three requests; the first comes back empty. The last
        # site has no statistics, in a request that is otherwise good.
        sites = [f"USGS-{n:08d}" for n in range(60)]
        healthy = {site: self.WHOLE_YEAR for site in sites[:-1]}
        result = self.night(FIRST_NIGHT, {site: healthy[site] for site in sites[20:-1]}, sites)
        self.assertEqual(sorted(result), sites[20:])
        self.assertEqual(result[sites[-1]], [])
        result = self.night(FIRST_NIGHT + timedelta(days=1), healthy, sites)
        self.assertEqual(self.asked, sites[:20])
        self.assertEqual(result[sites[0]], self.WHOLE_YEAR)


class TestPercentiles(unittest.TestCase):
    """Where a flow ranks, on USGS's own statistics for December 31 at real gages."""

    DAY = date(2026, 12, 31)

    def rank(self, flow, *row):
        """(the percentile the site shows, its class). row: years, lowest, the 5th to 95th percentiles, highest."""
        series = {"days": {"12-31": list(row)}}
        percentile = usgs_water_data.whole_percentile(usgs_water_data.percentile_for_day(flow, self.DAY, series))
        return percentile, usgs_water_data.percentile_class(percentile)

    def test_the_class_is_that_of_the_exact_percentile(self):
        # Big Piney River: 135 cfs is under USGS's 10th percentile, 135.4.
        self.assertEqual(self.rank(135, 96, 98, 118.55, 135.4, 176.25, 270.5, 500, 1166, 1667.5, 3310),
                         (9, "Much below normal"))
        # Illinois River at Highway 16: 198 is under the 25th, 198.25. Salt River: 949 is over the 75th, 883.
        self.assertEqual(self.rank(198, 28, 73, 88.3, 111.5, 198.25, 365.5, 501.75, 1585, 3396, 4620),
                         (24, "Below normal"))
        self.assertEqual(self.rank(949, 47, 31, 38.2, 47.84, 58.5, 83.2, 883, 4718, 7948, 10200), (76, "Above normal"))
        for exact, shown in ((0, 0), (9.4, 9), (10, 10), (24.4, 24), (25, 25), (75, 75), (90, 90), (90.07, 91),
                             (99.8, 100)):
            self.assertEqual(usgs_water_data.whole_percentile(exact), shown, exact)
        self.assertIsNone(usgs_water_data.whole_percentile(None))

    def test_a_dry_stream_is_not_below_the_years_that_were_dry_too(self):
        # Wilson Creek near Springfield: dry on this date in 14 of 38 years, so its 25th percentile is 0.
        self.assertEqual(self.rank(0, 38, 0, 0, 0, 0, 2.1, 9.617, 68.83, 130.2, 134), (25, "Normal"))
        # Two Mile Creek: dry in half of the years or more.
        self.assertEqual(self.rank(0, 23, 0, 0, 0, 0, 0, 4.6, 38.2, 92.92, 106), (50, "Normal"))
        # East Drywood Creek: dry in over a tenth of the years, and in under a quarter.
        self.assertEqual(self.rank(0, 25, 0, 0, 0, 0.005, 0.23, 2.06, 3.376, 23.458, 31.9), (10, "Below normal"))
        # Grand Glaize Creek: it has hardly ever been dry on this date.
        self.assertEqual(self.rank(0, 29, 0, 0.06, 0.2, 0.38, 0.69, 2.02, 10.5, 26.6, 36.3), (0, "Much below normal"))


class TestCollections(unittest.TestCase):

    def test_no_answer_is_never_taken_for_no_records(self):
        """None is "not found" or an empty reply. USGS answers a question with no matches with an empty list."""
        page = {"features": [1, 2], "links": [{"rel": "next", "href": "page 2"}]}
        for pages, expected in (([{"features": []}], []), ([page, {"features": [3]}], [1, 2, 3]),
                                ([None], None), ([page, None], None)):
            with mock.patch.object(usgs_water_data, "fetch_json_polite", mock.Mock(side_effect=pages)), \
                    mock.patch.object(usgs_water_data, "PAUSE_SECONDS", 0):
                if expected is None:
                    with self.assertRaisesRegex(RuntimeError, "no answer for daily"):
                        usgs_water_data.collection_items("daily", {})
                else:
                    self.assertEqual(usgs_water_data.collection_items("daily", {}), expected)


if __name__ == "__main__":
    unittest.main()
