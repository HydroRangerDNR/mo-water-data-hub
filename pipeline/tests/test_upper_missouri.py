"""
Checks on the Upper Missouri River reservoirs, the last group in
lake_groups.json (pipeline/sources/upper_missouri.py). If any check fails,
this source keeps its last good files.

  published - the group has exactly the fields in docs/DATA_CONTRACT.md; its
              total is its reservoirs' storage added up; a missing reservoir
              means no percent and no year-ago total
  apart     - none of the six is in lakes.geojson or in any other group
  base      - the six base storages add up to the Corps' 56.1 million acre-feet
  method    - the day chosen, the sums and the look-backs, on made-up numbers
"""

import json
import re
import unittest
from datetime import date, datetime, timedelta, timezone
from unittest import mock

from pipeline.sources import lakes, upper_missouri as upper
from pipeline.tests.helpers import load

# Written out here from docs/DATA_CONTRACT.md, so the check does not just
# compare the source with itself.
CODES = ["FTPK", "GARR", "OAHE", "BEND", "FTRA", "GAPT"]
GROUP_FIELDS = {
    "group_id", "group_type", "group_name", "pct_full", "storage_af", "capacity_af",
    "lakes_counted", "lakes_total", "members", "as_of", "headline",
    "lb_1wk", "lb_1mo", "lb_3mo", "lb_6mo", "lb_1yr",
    # Only this group has these.
    "storage_1yr_af", "date_1yr", "reservoirs",
}
RESERVOIR_FIELDS = {
    "lake_id", "lake_name", "dam_name", "place", "base_af", "storage_af", "storage_1yr_af",
    "elev_ft", "elev_1yr_ft", "outflow_cfs", "outflow_1yr_cfs", "data_status",
}
SYSTEM_BASE_AF = 56_128_227
ISO_DATE = re.compile(r"\d{4}-\d{2}-\d{2}")


class TestPublishedGroup(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.file = load(lakes.GROUPS_FILE)
        cls.groups = cls.file["data"]
        cls.group = next(g for g in cls.groups if g["group_id"] == "upper_missouri")

    def test_fields(self):
        g = self.group
        # "kept" is there only when the total is an earlier night's.
        self.assertEqual(set(g) - {"kept"}, GROUP_FIELDS)
        self.assertIs(self.groups[-1], g, "the group comes last")
        self.assertEqual(g["group_type"], "Upper Missouri River")
        self.assertEqual(g["members"], CODES)
        self.assertEqual([r["lake_id"] for r in g["reservoirs"]], CODES)
        self.assertEqual(g["lakes_total"], 6)
        self.assertIsNone(ISO_DATE.search(g["headline"]), g["headline"])
        for r in g["reservoirs"]:
            self.assertEqual(set(r), RESERVOIR_FIELDS)
            self.assertIn(r["data_status"], {"Current", "Stale", "not available"})
            for key in ("storage_af", "storage_1yr_af"):
                self.assertTrue(r[key] is None or 0 < r[key] < 30_000_000, r)
            for key in ("elev_ft", "elev_1yr_ft"):
                self.assertTrue(r[key] is None or 1100 < r[key] < 2300, r)
            for key in ("outflow_cfs", "outflow_1yr_cfs"):
                self.assertTrue(r[key] is None or 0 <= r[key] < 1_000_000, r)

    def test_total_is_the_sum(self):
        g = self.group
        counted = [r["storage_af"] for r in g["reservoirs"] if r["storage_af"] is not None]
        self.assertEqual(g["lakes_counted"], len(counted))
        self.assertEqual(g["storage_af"], sum(counted) if counted else None)
        if len(counted) < 6:
            # A part of the system is never compared with the whole.
            for key in ("pct_full", "capacity_af", "storage_1yr_af"):
                self.assertIsNone(g[key], key)
            return
        self.assertEqual(g["capacity_af"], SYSTEM_BASE_AF)
        self.assertEqual(g["pct_full"], round(100 * sum(counted) / SYSTEM_BASE_AF, 1))
        if g["storage_1yr_af"] is not None:
            self.assertEqual(g["storage_1yr_af"], sum(r["storage_1yr_af"] for r in g["reservoirs"]))
            self.assertEqual(g["lb_1yr"], round(100 * g["storage_1yr_af"] / SYSTEM_BASE_AF, 1))

    def test_apart_from_the_other_lakes(self):
        # Not on the Lakes map, and in no other group's total.
        on_map = {f["properties"]["lake_id"] for f in load(lakes.CHECK_FILE)["features"]}
        self.assertFalse(on_map & set(CODES))
        for g in self.groups[:-1]:
            self.assertFalse(set(g["members"]) & set(CODES), g["group_id"])

    def test_dates(self):
        # The group may be empty (the Corps did not answer), but never old
        # when it was read. (test_lakes.py checks how old the file is.)
        if self.group["as_of"] is not None:
            as_of = date.fromisoformat(self.group["as_of"])
            read_on = date.fromisoformat(self.file["metadata"]["retrieved_utc"][:10])
            self.assertLessEqual(read_on - as_of, timedelta(days=lakes.LATEST_DAYS + 1))
            back = as_of - date.fromisoformat(self.group["date_1yr"])
            self.assertLessEqual(abs(back.days - 365), 3)


class TestMethod(unittest.TestCase):
    """The arithmetic, checked on made-up numbers (no download needed)."""

    TODAY = date(2026, 12, 31)

    def readings(self, days=400, storage=1_000_000):
        """Six reservoirs that each report the same storage every day."""
        every = [self.TODAY - timedelta(days=n) for n in range(days)]
        return [{"storage": {d: storage for d in every}, "elevation": {d: 1500.0 for d in every},
                 "outflow": {d: 10_000.0 for d in every}} for _ in CODES]

    def test_base(self):
        # The Corps' bulletin prints 56,128,227; its annual plan, 56.1 million.
        self.assertEqual(upper.BASE_AF, SYSTEM_BASE_AF)
        self.assertEqual(round(upper.BASE_AF / 1e6, 1), 56.1)

    def test_whole_system(self):
        group = upper.make_group(self.readings(), self.TODAY)
        self.assertEqual((group["storage_af"], group["lakes_counted"]), (6_000_000, 6))
        self.assertEqual(group["pct_full"], 10.7)
        self.assertEqual(group["storage_1yr_af"], 6_000_000)
        self.assertEqual((group["as_of"], group["date_1yr"]), ("2026-12-31", "2025-12-31"))
        self.assertIn("A year earlier they held 6.0 million acre-feet.", group["headline"])

    def test_one_reservoir_missing(self):
        readings = self.readings()
        readings[2] = {"storage": {}, "elevation": {}, "outflow": {}}
        group = upper.make_group(readings, self.TODAY)
        self.assertEqual((group["storage_af"], group["lakes_counted"]), (5_000_000, 5))
        for key in ("pct_full", "capacity_af", "storage_1yr_af", "lb_1wk", "lb_1yr"):
            self.assertIsNone(group[key], key)
        self.assertIn("5 of 6 reservoirs reporting", group["headline"])
        self.assertNotIn("%", group["headline"])
        self.assertIsNone(group["reservoirs"][2]["storage_af"])
        self.assertEqual(group["reservoirs"][2]["data_status"], "not available")
        # The other five keep their own year-ago readings.
        self.assertEqual(group["reservoirs"][0]["storage_1yr_af"], 1_000_000)

    def test_one_reservoir_a_day_late(self):
        # The total moves back a day, so all six are added up for one day.
        readings = self.readings()
        del readings[4]["storage"][self.TODAY]
        group = upper.make_group(readings, self.TODAY)
        self.assertEqual((group["as_of"], group["lakes_counted"]), ("2026-12-30", 6))

    def test_normal_morning(self):
        # The daily run comes before the Corps posts the day's storages and
        # releases (levels come every hour). The whole group is yesterday's,
        # says so in as_of, and is not stale.
        readings = self.readings()
        for r in readings:
            r["elevation"][self.TODAY] = 1600.0
            for kind in ("storage", "outflow"):
                del r[kind][self.TODAY]
        group = upper.make_group(readings, self.TODAY)
        self.assertEqual((group["as_of"], group["date_1yr"], group["lakes_counted"]), ("2026-12-30", "2025-12-30", 6))
        self.assertIn("on Dec 30, 2026", group["headline"])
        self.assertEqual({r["data_status"] for r in group["reservoirs"]}, {"Current"})
        self.assertEqual({r["elev_ft"] for r in group["reservoirs"]}, {1500.0}, "the level is the same day's")

    def test_one_reservoir_stopped(self):
        # The last reading of one reservoir is 5 days old: a part total for
        # today, and look-backs from the days when all six reported.
        readings = self.readings()
        for kind, by_day in readings[1].items():
            readings[1][kind] = {d: v for d, v in by_day.items() if d <= self.TODAY - timedelta(days=5)}
        group = upper.make_group(readings, self.TODAY)
        self.assertEqual((group["as_of"], group["lakes_counted"], group["storage_af"]), ("2026-12-31", 5, 5_000_000))
        for key in ("pct_full", "capacity_af", "storage_1yr_af"):
            self.assertIsNone(group[key], key)
        self.assertEqual({group["lb_" + key] for key in ("1wk", "1mo", "3mo", "6mo", "1yr")}, {10.7})
        self.assertEqual(group["reservoirs"][1]["data_status"], "not available")

    def test_year_ago_day_missing(self):
        # One reservoir has no reading that day: the nearest day all six report is used.
        readings = self.readings()
        del readings[0]["storage"][date(2025, 12, 31)]
        group = upper.make_group(readings, self.TODAY)
        self.assertEqual((group["date_1yr"], group["storage_1yr_af"]), ("2026-01-01", 6_000_000))
        # No such day within 3 days: no year-ago total.
        for n in range(-3, 4):
            readings[0]["storage"].pop(date(2025, 12, 31) + timedelta(days=n), None)
        group = upper.make_group(readings, self.TODAY)
        self.assertIsNone(group["storage_1yr_af"])
        self.assertIsNone(group["lb_1yr"])
        self.assertEqual(group["pct_full"], 10.7)
        self.assertNotIn("year earlier", group["headline"])

    def test_old_and_empty(self):
        old = self.readings()
        for r in old:
            r["storage"] = {d: v for d, v in r["storage"].items() if d <= self.TODAY - timedelta(days=5)}
        group = upper.make_group(old, self.TODAY)
        self.assertEqual({r["data_status"] for r in group["reservoirs"]}, {"Stale"})
        # Nothing in the last 10 days, or no answer at all: empty, never 0.
        for readings in ([{"storage": {date(2026, 1, 1): 5.0}, "elevation": {}, "outflow": {}}] * 6,
                         [{"storage": {}, "elevation": {}, "outflow": {}}] * 6):
            group = upper.make_group(readings, self.TODAY)
            self.assertEqual(group["lakes_counted"], 0)
            for key in ("storage_af", "pct_full", "as_of", "storage_1yr_af", "lb_1wk"):
                self.assertIsNone(group[key], key)
            self.assertIn("not available", group["headline"])

    def test_first_reading_of_each_day(self):
        # 06:00 UTC is midnight in Missouri in winter. An impossible value is skipped.
        def ms(*when):
            return datetime(*when, tzinfo=timezone.utc).timestamp() * 1000
        series = [(ms(2026, 12, 30, 5), 1.0), (ms(2026, 12, 30, 6), -1e39),
                  (ms(2026, 12, 30, 7), 2.0), (ms(2026, 12, 30, 8), 3.0)]
        self.assertEqual(upper.first_reading_each_day(series, (0, 10)),
                         {date(2026, 12, 29): 1.0, date(2026, 12, 30): 2.0})

    def test_service_down(self):
        # The Corps does not answer: the last total stays, with its own date, for 10 days.
        def no_answer(last):
            with mock.patch.object(lakes, "fetch_json_polite", side_effect=RuntimeError("no answer")), \
                    mock.patch.object(upper, "central_today", lambda: self.TODAY), mock.patch("builtins.print"):
                return upper.read_group(last)
        for days_old, status in ((1, "Current"), (3, "Stale"), (lakes.LATEST_DAYS, "Stale")):
            day = self.TODAY - timedelta(days=days_old)
            last = upper.make_group(self.readings(), day)
            group = no_answer(last)
            self.assertEqual(group, {**last, "reservoirs": group["reservoirs"], "kept": True})
            self.assertEqual((group["as_of"], group["pct_full"], group["lb_1yr"]), (day.isoformat(), 10.7, 10.7))
            self.assertEqual({r["data_status"] for r in group["reservoirs"]}, {status})
            self.assertEqual(no_answer(group), group, "the next silent night changes nothing")
            json.dumps(group)
        # No last total, or one too old: an empty group, not a stopped run.
        too_old = upper.make_group(self.readings(), self.TODAY - timedelta(days=lakes.LATEST_DAYS + 1))
        for last in (None, too_old, no_answer(None)):
            group = no_answer(last)
            self.assertEqual((group["lakes_counted"], group["pct_full"]), (0, None))
            self.assertNotIn("kept", group)

    def test_one_silent_reservoir_keeps_the_last_total(self):
        # One failed request would blank the total and every look-back.
        yesterday = self.TODAY - timedelta(days=1)
        last = upper.make_group(self.readings(), yesterday)
        silent = self.readings()
        silent[2]["storage"] = {}
        older = [{kind: {d: v for d, v in by_day.items() if d < yesterday} for kind, by_day in r.items()}
                 for r in self.readings()]
        with mock.patch("builtins.print"):
            for readings in (silent, older):  # older: an answer that ends before the last total
                group = upper.keep_last_total(upper.make_group(readings, self.TODAY), last, self.TODAY)
                self.assertEqual((group["as_of"], group["pct_full"], group["kept"]), ("2026-12-30", 10.7, True))
            # All six answer again: tonight's total.
            group = upper.keep_last_total(upper.make_group(self.readings(), self.TODAY), group, self.TODAY)
        self.assertEqual(group["as_of"], "2026-12-31")
        self.assertNotIn("kept", group)


if __name__ == "__main__":
    unittest.main()
