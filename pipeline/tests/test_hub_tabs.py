"""
Checks on the shared pieces behind the hub's data tabs (pipeline/hub_tabs.py)
and on the 400-day daily-value cache (pipeline/usgs_water_data.py).

These use small made-up records, so they check the rules themselves
(which reading a lookback picks, how a watershed is found, how the cache
merges a night's download) whatever the real data look like tonight. No
web requests are made.
"""

import json
import tempfile
import unittest
from collections import Counter
from datetime import date, timedelta
from pathlib import Path
from unittest import mock

from pipeline import hub_tabs, usgs_water_data


class TestLookbacks(unittest.TestCase):

    def setUp(self):
        self.today = date(2026, 12, 20)

    def test_exact_day_wins(self):
        values = {date(2026, 12, 13): 5.0, date(2026, 12, 12): 4.0, date(2026, 12, 14): 6.0}
        self.assertEqual(hub_tabs.reading_near(values, date(2026, 12, 13)), 5.0)

    def test_nearest_within_three_days_later_day_on_a_tie(self):
        values = {date(2026, 12, 11): 1.0, date(2026, 12, 15): 2.0}
        # Both are 2 days from the 13th: the later one is used.
        self.assertEqual(hub_tabs.reading_near(values, date(2026, 12, 13)), 2.0)
        values = {date(2026, 12, 10): 1.0}
        self.assertEqual(hub_tabs.reading_near(values, date(2026, 12, 13)), 1.0)  # 3 days: counts

    def test_nothing_close_enough_is_null(self):
        values = {date(2026, 12, 9): 1.0, date(2026, 12, 17): 2.0}  # 4 days either side
        self.assertIsNone(hub_tabs.reading_near(values, date(2026, 12, 13)))

    def test_all_six_lookbacks(self):
        values = {self.today - timedelta(days=days): float(days) for days in range(0, 400)}
        found = hub_tabs.lookback_values(values, self.today, lambda v: round(v, 2))
        self.assertEqual(found, {"lb_today": 0.0, "lb_1wk": 7.0, "lb_1mo": 30.0,
                                 "lb_3mo": 91.0, "lb_6mo": 182.0, "lb_1yr": 365.0})
        self.assertEqual(hub_tabs.lookback_values({}, self.today, round),
                         hub_tabs.empty_lookbacks())

    def test_exact_today(self):
        # A gage whose newest daily mean is 3 days old: normally the 3-day
        # slack lets it stand in for today, but with exact_today it does not
        # (lb_today must be the value of today itself). The other lookbacks
        # keep their slack either way.
        values = {self.today - timedelta(days=3): 20.5, self.today - timedelta(days=8): 5.2}
        loose = hub_tabs.lookback_values(values, self.today, float)
        exact = hub_tabs.lookback_values(values, self.today, float, exact_today=True)
        self.assertEqual(loose["lb_today"], 20.5)
        self.assertIsNone(exact["lb_today"])
        self.assertEqual(exact["lb_1wk"], 5.2)
        values[self.today] = 7.0
        self.assertEqual(hub_tabs.lookback_values(values, self.today, float, exact_today=True)["lb_today"], 7.0)


class TestSentenceDate(unittest.TestCase):

    def test_written_like_the_site(self):
        self.assertEqual(hub_tabs.sentence_date("2026-12-21"), "Dec 21, 2026")
        self.assertEqual(hub_tabs.sentence_date(date(2026, 1, 5)), "Jan 5, 2026")


class TestWatershedLabels(unittest.TestCase):

    def setUp(self):
        square = {"type": "Polygon", "coordinates": [[[-93, 38], [-92, 38], [-92, 39],
                                                      [-93, 39], [-93, 38]]]}
        self.watersheds = {
            "outlines": [{"type": "Feature", "properties": {"huc8": "10290109"}, "geometry": square}],
            "basin_names": {"1029": "Gasconade-Osage", "1027": "Kansas"},
        }

    def test_inside_an_outline(self):
        self.assertEqual(hub_tabs.watershed_labels(-92.5, 38.5, self.watersheds, "10270104"),
                         {"river_basin": "Gasconade-Osage (1029)", "huc8": "10290109"})

    def test_outside_uses_the_usgs_code(self):
        self.assertEqual(hub_tabs.watershed_labels(-96.0, 39.0, self.watersheds, "102701040305"),
                         {"river_basin": "Kansas (1027)", "huc8": "10270104"})

    def test_unknown_is_null(self):
        self.assertEqual(hub_tabs.watershed_labels(-96.0, 39.0, self.watersheds, None),
                         {"river_basin": None, "huc8": None})


class TestDailyValueCache(unittest.TestCase):
    """daily_values_with_history: first download, daily merge, trimming."""

    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.patch_dir = mock.patch.object(usgs_water_data, "CACHE_DIR", Path(self.folder.name))
        self.patch_dir.start()
        self.params = {"bbox": "0,0,1,1", "parameter_code": "00060"}

    def tearDown(self):
        self.patch_dir.stop()
        self.folder.cleanup()

    def run_night(self, today, records, **options):
        """
        Run the cache for one night, with records as the download: (site, day,
        value) or (site, day, value, remarks). Return (result, query).
        """
        asked = {}

        def fake_download(collection, params):
            asked.update(params)
            return [{"properties": {"monitoring_location_id": site, "statistic_id": "00003",
                                    "time_series_id": "ts1", "time": day, "value": value,
                                    "qualifier": remarks[0] if remarks else None}}
                    for site, day, value, *remarks in records]

        with mock.patch.object(usgs_water_data, "collection_items", fake_download), \
                mock.patch("builtins.print"):
            result = usgs_water_data.daily_values_with_history(
                "test_cache", self.params, today, recent_days=30, keep_days=405, **options)
        return result, asked

    def test_first_run_then_only_recent_days(self):
        first = date(2026, 12, 20)
        result, asked = self.run_night(first, [
            ("USGS-1", "2025-12-01", "10"),
            ("USGS-1", "2026-12-19", "20"),
            ("USGS-1", "2026-12-20", "99"),  # today: not finished, so left out
            ("USGS-1", "2026-12-18", None),  # a blank is left out
        ])
        self.assertTrue(asked["datetime"].startswith((first - timedelta(days=405)).isoformat()))
        self.assertEqual(result["USGS-1"]["00003"]["values"],
                         {date(2025, 12, 1): 10.0, date(2026, 12, 19): 20.0})

        # Next night: only the last 30 days are asked for, and they replace
        # the saved copy of those days (the 19th was revised to 21).
        second = date(2026, 12, 21)
        result, asked = self.run_night(second, [
            ("USGS-1", "2026-12-19", "21"),
            ("USGS-1", "2026-12-20", "22"),
        ])
        self.assertTrue(asked["datetime"].startswith((second - timedelta(days=30)).isoformat()))
        self.assertEqual(result["USGS-1"]["00003"]["values"],
                         {date(2025, 12, 1): 10.0, date(2026, 12, 19): 21.0,
                          date(2026, 12, 20): 22.0})

    def test_a_blank_with_a_remark_counts_as_an_answer(self):
        today = date(2026, 12, 20)
        self.run_night(today, [("USGS-1", "2026-12-19", "20")])
        before = (Path(self.folder.name) / "test_cache.json").read_bytes()
        month = [(today - timedelta(days=n)).isoformat() for n in range(1, 31)]

        # Ice at both sites all month: no flows, but USGS answered for both.
        iced = [(site, day, None, ["ICE"]) for site in ("USGS-1", "USGS-2") for day in month]
        posted = Counter()
        unfinished = [("USGS-1", today.isoformat(), "9")]  # today's record is not counted
        self.run_night(today, iced + unfinished, min_per_day=2, posted=posted)
        self.assertEqual(posted, {date.fromisoformat(day): 2 for day in month})

        # Blanks with no remark, or too few records, are not an answer: the
        # run stops, and the saved copy is left as it was.
        (Path(self.folder.name) / "test_cache.json").write_bytes(before)
        for records in ([(site, day, None) for site, day, _, _ in iced], iced[:30]):
            with self.assertRaisesRegex(RuntimeError, "daily records for an average day"):
                self.run_night(today, records, min_per_day=2)
            self.assertEqual((Path(self.folder.name) / "test_cache.json").read_bytes(), before)

    def test_old_values_dropped_and_whole_period_reloaded_monthly(self):
        self.run_night(date(2026, 12, 20), [("USGS-1", "2025-11-12", "5"),
                                            ("USGS-1", "2026-12-19", "6")])
        later = date(2026, 12, 20) + timedelta(days=usgs_water_data.FULL_RELOAD_DAYS + 1)
        result, asked = self.run_night(later, [("USGS-1", "2026-12-19", "6"),
                                               ("USGS-1", "2027-01-19", "7")])
        # A month on, the whole period is downloaded again rather than only
        # the recent days, and values older than 405 days are gone.
        self.assertTrue(asked["datetime"].startswith((later - timedelta(days=405)).isoformat()))
        self.assertEqual(result["USGS-1"]["00003"]["values"],
                         {date(2026, 12, 19): 6.0, date(2027, 1, 19): 7.0})
        with open(Path(self.folder.name) / "test_cache.json", encoding="utf-8") as f:
            self.assertEqual(json.load(f)["full_download"], later.isoformat())


class TestCachedTable(unittest.TestCase):

    def test_failed_download_uses_saved_copy(self):
        with tempfile.TemporaryDirectory() as folder, \
                mock.patch.object(hub_tabs, "CACHE_DIR", Path(folder)), \
                mock.patch("builtins.print"):
            today = date(2026, 12, 21)
            self.assertEqual(hub_tabs.cached_table("names", today, 30, lambda: {"a": "A"}), {"a": "A"})

            def broken():
                raise RuntimeError("no answer")
            later = today + timedelta(days=60)
            self.assertEqual(hub_tabs.cached_table("names", later, 30, broken), {"a": "A"})
            self.assertEqual(hub_tabs.cached_table("other", later, 30, broken), {})


if __name__ == "__main__":
    unittest.main()


class TestReferenceFallback(unittest.TestCase):
    """A failed download with no saved copy falls back to pipeline/reference/."""

    def test_reference_copy_used_when_no_saved_copy(self):
        import tempfile
        from datetime import date
        from pathlib import Path
        from unittest import mock
        from pipeline import hub_tabs

        def failing_download():
            raise RuntimeError("HTTP 502 Bad Gateway")

        with tempfile.TemporaryDirectory() as empty_cache:
            with mock.patch.object(hub_tabs, "CACHE_DIR", Path(empty_cache)):
                table = hub_tabs.cached_table("river_basin_names", date.today(), 365, failing_download)
        self.assertEqual(table.get("1029"), "Gasconade-Osage")
        self.assertGreater(len(table), 200)
