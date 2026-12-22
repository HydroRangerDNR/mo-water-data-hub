"""
Checks on the lake files: lakes.geojson, lake_groups.json and the daily
history files in history/lakes/. If any check fails, the nightly job turns
red and the new data is not saved, so the website keeps the last good copy.

  counts  - every lake on the list is in the file, and enough have a percent full
  fields  - exactly the fields in docs/DATA_CONTRACT.md, with sensible values
  groups  - a statewide group exists, and every group's percent full can be
            re-added from the lakes file (sum of storage / sum of capacity)
  history - one file per lake, with at least 30 days when the lake has data,
            and every lookback equals the chart's value for its date
  headlines - dates written "Dec 21, 2026", never YYYY-MM-DD
  dates   - the data are recent
  method  - the percent-full arithmetic, checked on made-up numbers
"""

import json
import re
import unittest
from datetime import date, datetime, timedelta, timezone
from unittest import mock

from pipeline.common import DATA_DIR
from pipeline.hub_tabs import reading_near, sentence_date
from pipeline.source_tools import central_today
from pipeline.sources import lakes
from pipeline.tests.helpers import age_days, load

# Written out here from docs/DATA_CONTRACT.md, so the check does not just
# compare the source with itself.
LOOKBACK_KEYS = ["today", "1wk", "1mo", "3mo", "6mo", "1yr"]
LOOKBACK_DAYS = {"today": 0, "1wk": 7, "1mo": 30, "3mo": 91, "6mo": 182, "1yr": 365}
LAKE_FIELDS = {
    "lake_id", "lake_name", "owner", "corps_district", "river_basin", "huc8", "county",
    "elev_ft", "obs_date", "top_cons_ft", "cons_storage_af", "cons_capacity_af",
    "pct_full", "pct_date", "outflow_cfs", "data_status", "headline",
    # Added: latest level minus the top of the conservation pool, ft.
    "ft_above_cons_top",
} | {"lb_" + key for key in LOOKBACK_KEYS}
# A date written YYYY-MM-DD; headlines must not contain one.
ISO_DATE = re.compile(r"\d{4}-\d{2}-\d{2}")
GROUP_FIELDS = {
    "group_id", "group_type", "group_name", "pct_full", "storage_af", "capacity_af",
    "lakes_counted", "lakes_total", "members", "as_of", "headline",
} | {"lb_" + key for key in LOOKBACK_KEYS[1:]}
HISTORY_METADATA = {"source", "publisher", "source_url", "retrieved_utc", "record_count",
                    "data_date", "unit", "label"}
STATUSES = {"Current", "Stale", "not available"}
GROUP_TYPES = {"Statewide", "River basin", "Corps district"}
DISTRICTS = {"Kansas City District (NWK)", "Little Rock District (SWL)", "St. Louis District (MVS)"}

# Percent full can never be below 0; 150 leaves room for any future change
# in how flood storage is counted.
MAX_PERCENT = 150


def is_date(text):
    try:
        date.fromisoformat(text)
        return True
    except (TypeError, ValueError):
        return False


class TestLakes(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.data = load(lakes.CHECK_FILE)
        cls.features = cls.data["features"]
        cls.props = [feature["properties"] for feature in cls.features]
        cls.by_id = {p["lake_id"]: p for p in cls.props}

    def test_count(self):
        # One record per lake on the source's list (15 lakes in December 2026).
        self.assertEqual(len(lakes.LAKES), 15)
        self.assertEqual(len(self.features), len(lakes.LAKES))
        self.assertEqual(len(self.by_id), len(self.features), "lake ids must be unique")
        self.assertEqual(self.data["metadata"]["record_count"], len(self.features))
        with_percent = [p for p in self.props if p["pct_full"] is not None]
        self.assertGreaterEqual(len(with_percent), lakes.MIN_LAKES_WITH_PERCENT)

    def test_only_contract_fields(self):
        for p in self.props:
            self.assertEqual(set(p), LAKE_FIELDS, p["lake_id"])

    def test_fields(self):
        for feature in self.features:
            p = feature["properties"]
            self.assertEqual(feature["geometry"]["type"], "Point")
            lon, lat = feature["geometry"]["coordinates"]
            # Missouri and the dams just over its southern line in Arkansas.
            self.assertTrue(35.5 < lat < 41 and -96 < lon < -89, p)
            self.assertTrue(p["lake_name"] and p["owner"] and p["headline"], p)
            self.assertIn(p["data_status"], STATUSES, p)
            self.assertTrue(p["corps_district"] is None or p["corps_district"] in DISTRICTS, p)
            if p["corps_district"]:
                self.assertIn("Corps of Engineers", p["owner"], p)
            if p["river_basin"] is not None:
                # A basin name, then its 4-digit code in brackets: "Gasconade-Osage (1029)".
                name, code = p["river_basin"][:-1].rsplit(" (", 1)
                self.assertTrue(name and len(code) == 4 and code.isdigit(), p)
                self.assertTrue(p["huc8"].startswith(code), p)
            if p["huc8"] is not None:
                self.assertTrue(len(p["huc8"]) == 8 and p["huc8"].isdigit(), p)
            if p["elev_ft"] is not None:
                # Lake levels in feet above sea level, from about 355 (Wappapello) to 915.
                self.assertTrue(200 < p["elev_ft"] < 2000, p)
                self.assertTrue(is_date(p["obs_date"]), p)
            if p["outflow_cfs"] is not None:
                self.assertTrue(0 <= p["outflow_cfs"] < 1_000_000, p)
            if p["elev_ft"] is None or p["top_cons_ft"] is None:
                self.assertIsNone(p["ft_above_cons_top"], p)
            else:
                # The two published numbers' difference, 2 decimals; negative
                # when the lake is below the top of its conservation pool.
                self.assertEqual(p["ft_above_cons_top"], round(p["elev_ft"] - p["top_cons_ft"], 2), p)
                self.assertTrue(-100 < p["ft_above_cons_top"] < 100, p)
            if p["pct_full"] is not None:
                self.assertTrue(0 <= p["pct_full"] <= MAX_PERCENT, p)
                self.assertTrue(is_date(p["pct_date"]), p)
                # Missing values are null, never 0: a counted lake has a real capacity.
                self.assertGreater(p["cons_capacity_af"], 0, p)
                self.assertGreaterEqual(p["cons_storage_af"], 0, p)
                self.assertAlmostEqual(100 * p["cons_storage_af"] / p["cons_capacity_af"],
                                       p["pct_full"], delta=0.1, msg=p["lake_id"])
            else:
                self.assertIsNone(p["cons_storage_af"], p)
                self.assertIsNone(p["cons_capacity_af"], p)
            if p["data_status"] == "not available":
                self.assertIsNone(p["pct_full"], p)
                self.assertIsNone(p["elev_ft"], p)

    def test_lookbacks(self):
        for p in self.props:
            for key in LOOKBACK_KEYS:
                self.assertIn("lb_" + key, p)
                value = p["lb_" + key]
                if value is not None:
                    self.assertTrue(0 <= value <= MAX_PERCENT, (p["lake_id"], key, value))
        # Most lakes with a percent full today also have one a year ago.
        with_year = [p for p in self.props if p["pct_full"] is not None and p["lb_1yr"] is not None]
        self.assertGreaterEqual(len(with_year), lakes.MIN_LAKES_WITH_PERCENT)

    def test_headline_dates(self):
        # Sentences write dates the way the site shows them: "Dec 21, 2026".
        for p in self.props:
            self.assertIsNone(ISO_DATE.search(p["headline"]), p["headline"])
            day = p["pct_date"] or p["obs_date"]
            if day:
                self.assertIn(sentence_date(day), p["headline"], p["lake_id"])

    def test_dates(self):
        # Refreshed every night, plus 2 days of slack for a missed night.
        self.assertLess(age_days(self.data), lakes.REFRESH_DAYS + 2)
        data_date = date.fromisoformat(self.data["metadata"]["data_date"])
        self.assertLessEqual(central_today() - data_date, timedelta(days=3))
        for p in self.props:
            for field in ("obs_date", "pct_date"):
                if p[field] is not None:
                    # The latest reading is searched only this far back.
                    self.assertLessEqual(central_today() - date.fromisoformat(p[field]),
                                         timedelta(days=lakes.LATEST_DAYS + 1), p)

    def test_known_lake(self):
        # Truman Lake, the largest Corps lake in Missouri, in the Osage basin.
        truman = self.by_id["HAST"]
        self.assertEqual(truman["corps_district"], "Kansas City District (NWK)")
        self.assertTrue(truman["river_basin"].endswith("(1029)"), truman)
        self.assertEqual(truman["county"], "Benton County")
        # Lake of the Ozarks: a power company lake, level only.
        ozarks = self.by_id["BAGL"]
        self.assertIsNone(ozarks["corps_district"])
        self.assertIsNone(ozarks["pct_full"])

    def test_file_size(self):
        self.assertLess((DATA_DIR / lakes.CHECK_FILE).stat().st_size, 1_000_000)
        self.assertLess((DATA_DIR / lakes.GROUPS_FILE).stat().st_size, 1_000_000)


class TestLakeGroups(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.data = load(lakes.GROUPS_FILE)
        cls.groups = cls.data["data"]
        lake_file = load(lakes.CHECK_FILE)
        cls.lake_props = {f["properties"]["lake_id"]: f["properties"] for f in lake_file["features"]}

    def test_count_and_fields(self):
        self.assertEqual(self.data["metadata"]["record_count"], len(self.groups))
        self.assertEqual(len({g["group_id"] for g in self.groups}), len(self.groups))
        for group in self.groups:
            self.assertEqual(set(group), GROUP_FIELDS, group["group_id"])
            self.assertIn(group["group_type"], GROUP_TYPES, group)
            self.assertTrue(group["group_name"] and group["headline"], group)
            self.assertEqual(group["lakes_total"], len(group["members"]), group)
            for key in LOOKBACK_KEYS[1:]:
                value = group["lb_" + key]
                self.assertTrue(value is None or 0 <= value <= MAX_PERCENT, group)

    def test_statewide(self):
        statewide = [g for g in self.groups if g["group_type"] == "Statewide"]
        self.assertEqual(len(statewide), 1)
        self.assertEqual(sorted(statewide[0]["members"]), sorted(self.lake_props))
        self.assertIsNotNone(statewide[0]["pct_full"])
        self.assertGreaterEqual(statewide[0]["lakes_counted"], lakes.MIN_LAKES_WITH_PERCENT)
        # Each Corps district has its own group too.
        districts = {g["group_name"] for g in self.groups if g["group_type"] == "Corps district"}
        self.assertEqual(districts, DISTRICTS)

    def test_ratio_of_sums(self):
        # Re-add every group from the lakes file: sum of storage / sum of capacity.
        for group in self.groups:
            for lake_id in group["members"]:
                self.assertIn(lake_id, self.lake_props, group["group_id"])
            members = [self.lake_props[i] for i in group["members"]]
            counted = [p for p in members if p["pct_full"] is not None]
            self.assertEqual(group["lakes_counted"], len(counted), group["group_id"])
            if not counted:
                self.assertIsNone(group["pct_full"], group)
                continue
            storage = sum(p["cons_storage_af"] for p in counted)
            capacity = sum(p["cons_capacity_af"] for p in counted)
            self.assertEqual(group["storage_af"], storage, group["group_id"])
            self.assertEqual(group["capacity_af"], capacity, group["group_id"])
            self.assertAlmostEqual(group["pct_full"], 100 * storage / capacity, delta=0.1,
                                   msg=group["group_id"])
            self.assertEqual(group["as_of"], max(p["pct_date"] for p in counted), group)

    def test_every_lake_is_in_its_groups(self):
        basins = {g["group_name"]: set(g["members"]) for g in self.groups
                  if g["group_type"] == "River basin"}
        districts = {g["group_name"]: set(g["members"]) for g in self.groups
                     if g["group_type"] == "Corps district"}
        for lake_id, p in self.lake_props.items():
            if p["river_basin"]:
                self.assertIn(lake_id, basins[p["river_basin"]])
            if p["corps_district"]:
                self.assertIn(lake_id, districts[p["corps_district"]])

    def test_dates(self):
        self.assertLess(age_days(self.data), lakes.REFRESH_DAYS + 2)
        data_date = date.fromisoformat(self.data["metadata"]["data_date"])
        self.assertLessEqual(central_today() - data_date, timedelta(days=3))
        for group in self.groups:
            self.assertIsNone(ISO_DATE.search(group["headline"]), group["headline"])


class TestLakeHistory(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        lake_file = load(lakes.CHECK_FILE)
        cls.lake_props = {f["properties"]["lake_id"]: f["properties"] for f in lake_file["features"]}
        cls.data_date = date.fromisoformat(lake_file["metadata"]["data_date"])

    def test_lookbacks_match_the_chart(self):
        # The lookbacks come from the same daily series the chart shows (the
        # last reading of each day), counted back from the data date, so each
        # equals the chart's value on its date (or the nearest within 3 days).
        checked = 0
        for lake_id, p in self.lake_props.items():
            with open(lakes.HISTORY_FOLDER / f"{lake_id}.json", encoding="utf-8") as f:
                history = json.load(f)
            if history["metadata"]["unit"] != "percent":
                continue  # a level chart (no storage published); lookbacks are percent full
            by_day = {date.fromisoformat(day): value for day, value in history["series"]}
            for key in LOOKBACK_KEYS:
                expected = reading_near(by_day, self.data_date - timedelta(days=LOOKBACK_DAYS[key]))
                self.assertEqual(p["lb_" + key], expected, (lake_id, key))
                checked += 1
            if p["pct_date"] == self.data_date.isoformat():
                self.assertEqual(p["lb_today"], p["pct_full"], lake_id)
        self.assertGreaterEqual(checked, lakes.MIN_LAKES_WITH_PERCENT * len(LOOKBACK_KEYS))

    def test_one_file_per_lake(self):
        names = {path.stem for path in lakes.HISTORY_FOLDER.glob("*.json")}
        self.assertEqual(names, set(self.lake_props))

    def test_series(self):
        oldest_allowed = central_today() - timedelta(days=lakes.HISTORY_DAYS)
        for lake_id, p in self.lake_props.items():
            with open(lakes.HISTORY_FOLDER / f"{lake_id}.json", encoding="utf-8") as f:
                history = json.load(f)
            metadata, series = history["metadata"], history["series"]
            self.assertEqual(set(metadata), HISTORY_METADATA, lake_id)
            self.assertEqual(metadata["record_count"], len(series), lake_id)
            self.assertIn(p["lake_name"], metadata["label"], lake_id)
            if p["pct_full"] is not None:
                self.assertEqual(metadata["unit"], "percent", lake_id)
            elif p["elev_ft"] is not None:
                # No storage: lake level in feet, and the label says why.
                self.assertEqual(metadata["unit"], "ft", lake_id)
                self.assertIn("not available", metadata["label"], lake_id)
            if p["pct_full"] is not None or p["elev_ft"] is not None:
                self.assertGreaterEqual(len(series), 30, lake_id)
            days = [day for day, _ in series]
            self.assertEqual(days, sorted(set(days)), f"{lake_id}: one value per day, in order")
            for day, value in series:
                self.assertGreaterEqual(date.fromisoformat(day), oldest_allowed, lake_id)
                if metadata["unit"] == "percent":
                    self.assertTrue(0 <= value <= MAX_PERCENT, (lake_id, day, value))
                else:
                    self.assertTrue(200 < value < 2000, (lake_id, day, value))
            if series:
                self.assertEqual(metadata["data_date"], series[-1][0], lake_id)
                self.assertLessEqual(central_today() - date.fromisoformat(series[-1][0]),
                                     timedelta(days=3), lake_id)


class TestPercentFullMethod(unittest.TestCase):
    """The arithmetic, checked on made-up numbers (no download needed)."""

    LIMITS = {
        ("Stor", "Top of Conservation"): {"constant-value": 1000.0, "level-units-id": "ac-ft"},
        ("Stor", "Bottom of Conservation"): {"constant-value": 200.0, "level-units-id": "ac-ft"},
    }
    NOW = datetime(2026, 12, 21, tzinfo=timezone.utc)

    def test_percent_full_is_capped_at_the_pool(self):
        self.assertEqual(lakes.conservation_parts(self.LIMITS, 600.0, self.NOW), (400.0, 800.0))
        # Above the top of the pool: flood storage does not count, so 100% full.
        self.assertEqual(lakes.conservation_parts(self.LIMITS, 1500.0, self.NOW), (800.0, 800.0))
        # Below the bottom of the pool: 0% full, never negative.
        self.assertEqual(lakes.conservation_parts(self.LIMITS, 100.0, self.NOW), (0.0, 800.0))
        # No published top: no percent at all (empty, not 0).
        self.assertIsNone(lakes.conservation_parts({}, 600.0, self.NOW))

    def test_seasonal_limit(self):
        # A top of pool that rises from 100 on January 1 to 200 on July 1.
        seasonal = {"interval-origin": "2000-01-01T00:00:00Z", "interval-months": 12,
                    "seasonal-values": [{"value": 100, "offset-months": 0},
                                        {"value": 200, "offset-months": 6}]}
        self.assertAlmostEqual(lakes.limit_value(seasonal, datetime(2026, 1, 1, tzinfo=timezone.utc)), 100)
        self.assertAlmostEqual(lakes.limit_value(seasonal, datetime(2026, 7, 1, tzinfo=timezone.utc)), 200)
        middle = lakes.limit_value(seasonal, datetime(2026, 4, 1, tzinfo=timezone.utc))
        self.assertTrue(140 < middle < 160, middle)

    def test_group_is_a_ratio_of_sums(self):
        # A big lake at 50% and a small lake at 100% make 54.5%, not the 75% an average would give.
        big = {"lake_id": "A", "pct_full": 50.0, "cons_storage_af": 500, "cons_capacity_af": 1000,
               "pct_date": "2026-12-21", "lookback_parts": {key: None for key in LOOKBACK_KEYS}}
        small = {"lake_id": "B", "pct_full": 100.0, "cons_storage_af": 100, "cons_capacity_af": 100,
                 "pct_date": "2026-12-20", "lookback_parts": {key: None for key in LOOKBACK_KEYS}}
        group = lakes.make_group("test", "Statewide", "Test", "Test lakes", [big, small])
        self.assertEqual(group["pct_full"], 54.5)
        self.assertEqual(group["as_of"], "2026-12-21")
        self.assertEqual(group["lakes_counted"], 2)

    def test_run_stops_when_too_few_lakes(self):
        # If the Corps' service answers for no lake, nothing is saved and the run fails.
        before = (DATA_DIR / lakes.CHECK_FILE).read_bytes()
        with mock.patch.object(lakes, "read_lake_safely",
                               lambda lake, deadline: lakes.empty_row(lake)):
            with self.assertRaises(RuntimeError):
                lakes.build()
        self.assertEqual((DATA_DIR / lakes.CHECK_FILE).read_bytes(), before)


if __name__ == "__main__":
    unittest.main()
