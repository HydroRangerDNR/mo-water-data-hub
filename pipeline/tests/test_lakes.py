"""
Checks on the lake files: lakes.geojson, lake_groups.json and the daily
history files in history/lakes/. If any check fails, this source keeps its
last good files.

  counts  - every lake on the list is in the file, and enough have a percent full
  fields  - exactly the fields in docs/DATA_CONTRACT.md, with sensible values
  groups  - the two statewide groups exist ("Lakes in and near
            Missouri", all lakes, and "Lakes in Missouri", only lakes with
            in_missouri true), and every group's percent full can be
            re-added from the lakes file (sum of storage / sum of capacity),
            unless it is marked as kept from an earlier night
  in Missouri - in_missouri follows the state line: Bull Shoals and Norfork
            dams (Arkansas) are outside, the other 13 inside
  history - one file per lake, with at least 30 days when the lake has data,
            and every lookback equals the chart's value for its date
  headlines - dates written "Dec 21, 2026", never YYYY-MM-DD
  dates   - the data are recent
  method  - the percent-full arithmetic, checked on made-up numbers
  bad readings - zero, impossible and out-of-line readings are skipped; a
            lake at the top of its pool is full, but one high level cannot
            fill a lake
  outages - a lake that does not answer keeps last night's row and chart, and
            a group missing over 10 percent of its capacity its last total
  whole run - build() with five lakes out for 1 to 11 days, with and without
            last night's charts: every check above passes on what it saves
"""

import json
import re
import shutil
import tempfile
import time
import unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

from pipeline import common
from pipeline.common import DATA_DIR
from pipeline.hub_tabs import is_in_missouri, load_missouri_shapes, reading_near, sentence_date
from pipeline.source_tools import central_today
from pipeline.sources import lakes, upper_missouri
from pipeline.tests import helpers
from pipeline.tests.helpers import age_days, check_no_column_went_blank, download_day, file_problems, load

# Written out here from docs/DATA_CONTRACT.md, so the check does not just
# compare the source with itself.
LOOKBACK_KEYS = ["today", "1wk", "1mo", "3mo", "6mo", "1yr"]
LOOKBACK_DAYS = {"today": 0, "1wk": 7, "1mo": 30, "3mo": 91, "6mo": 182, "1yr": 365}
LAKE_FIELDS = {
    "lake_id", "lake_name", "owner", "corps_district", "river_basin", "huc8", "county",
    "elev_ft", "obs_date", "top_cons_ft", "cons_storage_af", "cons_capacity_af",
    "pct_full", "pct_date", "outflow_cfs", "data_status", "headline",
    # Added in version 1.2: the day outflow_cfs is the average of.
    "outflow_date",
    # Added: latest level minus the top of the conservation pool, ft.
    "ft_above_cons_top",
    # Added for the statewide map: is the dam inside the Missouri state line?
    "in_missouri",
} | {"lb_" + key for key in LOOKBACK_KEYS}
# A date written YYYY-MM-DD; headlines must not contain one.
ISO_DATE = re.compile(r"\d{4}-\d{2}-\d{2}")
GROUP_FIELDS = {
    "group_id", "group_type", "group_name", "pct_full", "storage_af", "capacity_af",
    "lakes_counted", "lakes_total", "members", "as_of", "headline",
} | {"lb_" + key for key in LOOKBACK_KEYS[1:]}
# The columns that hold a lake's readings. A long outage may empty them for as
# many lakes as the source itself accepts (at least 8 of the 15 must answer).
LAKE_READINGS = {
    "elev_ft", "obs_date", "top_cons_ft", "ft_above_cons_top", "cons_storage_af", "cons_capacity_af",
    "pct_full", "pct_date", "outflow_cfs", "outflow_date",
} | {"lb_" + key for key in LOOKBACK_KEYS}
# The same for a group. Four groups have a single lake, so up to half of the
# groups can lose their total in such an outage.
GROUP_READINGS = {"pct_full", "storage_af", "capacity_af", "as_of"} | {"lb_" + key for key in LOOKBACK_KEYS[1:]}
HISTORY_METADATA = {"source", "publisher", "source_url", "retrieved_utc", "record_count",
                    "data_date", "unit", "label"}
STATUSES = {"Current", "Stale", "not available"}
GROUP_TYPES = {"Statewide", "River basin", "Corps district"}
# The lakes whose dams are just over the line in Arkansas.
DAMS_IN_ARKANSAS = {"BULL", "NORF"}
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
                # The average of a whole day, so that day is over.
                self.assertTrue(is_date(p["outflow_date"]), p)
                self.assertLess(date.fromisoformat(p["outflow_date"]), central_today(), p)
            # A release without its day, or a day without a release, is an error.
            self.assertEqual(p["outflow_cfs"] is None, p["outflow_date"] is None, p)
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

    def test_no_column_went_blank(self):
        needed = lakes.MIN_LAKES_WITH_PERCENT / len(lakes.LAKES)
        check_no_column_went_blank(self, lakes.CHECK_FILE, dict.fromkeys(LAKE_READINGS, needed))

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
        # Refreshed every day, plus 2 days of slack for missed runs.
        self.assertLess(age_days(self.data), lakes.REFRESH_DAYS + 2)
        data_date = date.fromisoformat(self.data["metadata"]["data_date"])
        self.assertLessEqual(download_day(self.data) - data_date, timedelta(days=3))
        for p in self.props:
            for field in ("obs_date", "pct_date", "outflow_date"):
                if p[field] is not None:
                    # The latest reading is searched only this far back.
                    self.assertLessEqual(download_day(self.data) - date.fromisoformat(p[field]),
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

    def test_in_missouri(self):
        # The dam point decides; Bull Shoals and Norfork dams are in Arkansas.
        shapes = load_missouri_shapes()
        for feature in self.features:
            p = feature["properties"]
            self.assertIsInstance(p["in_missouri"], bool, p)
            lon, lat = feature["geometry"]["coordinates"]
            self.assertEqual(p["in_missouri"], is_in_missouri(lon, lat, shapes), p["lake_id"])
            self.assertEqual(p["in_missouri"], p["lake_id"] not in DAMS_IN_ARKANSAS, p["lake_id"])
            # The county file is Missouri only, so only Missouri dams have a county.
            self.assertEqual(p["county"] is not None, p["in_missouri"], p["lake_id"])


class TestLakeGroups(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.data = load(lakes.GROUPS_FILE)
        # The Upper Missouri River group, last in the file, is made of lakes
        # that are not in lakes.geojson; test_upper_missouri.py checks it.
        cls.all_groups = cls.data["data"]
        cls.groups = [g for g in cls.all_groups if g["group_id"] != upper_missouri.GROUP_ID]
        lake_file = load(lakes.CHECK_FILE)
        cls.lake_props = {f["properties"]["lake_id"]: f["properties"] for f in lake_file["features"]}

    def test_count_and_fields(self):
        self.assertEqual(self.data["metadata"]["record_count"], len(self.all_groups))
        self.assertEqual(len({g["group_id"] for g in self.all_groups}), len(self.all_groups))
        # Only the Upper Missouri River group is set aside.
        self.assertEqual(len(self.groups), len(self.all_groups) - 1)
        for group in self.groups:
            # "kept" is there only when the total is an earlier night's.
            self.assertEqual(set(group) - {"kept"}, GROUP_FIELDS, group["group_id"])
            self.assertIn(group["group_type"], GROUP_TYPES, group)
            self.assertTrue(group["group_name"] and group["headline"], group)
            self.assertEqual(group["lakes_total"], len(group["members"]), group)
            for key in LOOKBACK_KEYS[1:]:
                value = group["lb_" + key]
                self.assertTrue(value is None or 0 <= value <= MAX_PERCENT, group)

    def test_statewide(self):
        statewide = {g["group_id"]: g for g in self.groups if g["group_type"] == "Statewide"}
        self.assertEqual(set(statewide), {"statewide", "missouri_only"})
        # The all-lakes group comes first and says "in and near Missouri".
        everything = self.groups[0]
        self.assertEqual(everything["group_id"], "statewide")
        self.assertEqual(everything["group_name"], "Lakes in and near Missouri")
        self.assertTrue(everything["headline"].startswith("Lakes in and near Missouri"))
        self.assertEqual(sorted(everything["members"]), sorted(self.lake_props))
        self.assertIsNotNone(everything["pct_full"])
        self.assertGreaterEqual(everything["lakes_counted"], lakes.MIN_LAKES_WITH_PERCENT)
        # The Missouri-only group: exactly the lakes whose dams are in Missouri.
        missouri = statewide["missouri_only"]
        self.assertEqual(missouri["group_name"], "Lakes in Missouri")
        self.assertTrue(missouri["headline"].startswith("Lakes in Missouri"))
        in_state = sorted(i for i, p in self.lake_props.items() if p["in_missouri"])
        self.assertEqual(sorted(missouri["members"]), in_state)
        self.assertEqual(len(in_state), 13)
        self.assertIsNotNone(missouri["pct_full"])
        # Each Corps district has its own group too.
        districts = {g["group_name"] for g in self.groups if g["group_type"] == "Corps district"}
        self.assertEqual(districts, DISTRICTS)

    def test_ratio_of_sums(self):
        # Re-add every group from the lakes file: sum of storage / sum of capacity.
        for group in self.groups:
            for lake_id in group["members"]:
                self.assertIn(lake_id, self.lake_props, group["group_id"])
            if group.get("kept"):
                # An earlier night's total, so it cannot be re-added. It is
                # kept no longer than a lake's own last reading.
                self.assertIsNotNone(group["pct_full"], group)
                retrieved = date.fromisoformat(self.data["metadata"]["retrieved_utc"][:10])
                self.assertLessEqual(retrieved - date.fromisoformat(group["as_of"]),
                                     timedelta(days=lakes.LATEST_DAYS + 1), group)
                continue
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

    def test_no_column_went_blank(self):
        # Left out: "kept", and the Upper Missouri group's own columns, which
        # test_upper_missouri.py checks.
        others = {column for group in self.all_groups for column in group} - GROUP_FIELDS
        check_no_column_went_blank(self, lakes.GROUPS_FILE,
                                   {**dict.fromkeys(GROUP_READINGS, 0.5), **dict.fromkeys(others, 0)})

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
        # The file has the statewide total's own date, so that a total kept
        # from an earlier day is never shown as today's.
        statewide = self.groups[0]
        self.assertEqual(self.data["metadata"]["data_date"], statewide["as_of"])
        oldest = lakes.LATEST_DAYS + 1 if statewide.get("kept") else 3
        self.assertLessEqual(download_day(self.data) - date.fromisoformat(statewide["as_of"]), timedelta(days=oldest))
        for group in self.groups:
            self.assertIsNone(ISO_DATE.search(group["headline"]), group["headline"])


class TestLakeHistory(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        lake_file = load(lakes.CHECK_FILE)
        cls.lake_props = {f["properties"]["lake_id"]: f["properties"] for f in lake_file["features"]}
        cls.data_date = date.fromisoformat(lake_file["metadata"]["data_date"])
        cls.downloaded = download_day(lake_file)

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
            if not history["series"]:
                continue  # no chart to compare with; test_series checks that this is allowed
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
        oldest_allowed = self.downloaded - timedelta(days=lakes.HISTORY_DAYS)
        without_chart = []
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
            has_reading = p["pct_full"] is not None or p["elev_ft"] is not None
            if has_reading and not series:
                # Only a lake that did not answer may be without a chart (there
                # was none from an earlier run to keep), and its file says so.
                self.assertIn("did not arrive", metadata["label"], lake_id)
                without_chart.append(lake_id)
                continue
            if has_reading:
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
            if has_reading:
                # One late lake is shown with its own date and "Stale"; only
                # the file's date (TestLakes.test_dates) has a 3-day limit.
                self.assertLessEqual(self.downloaded - date.fromisoformat(series[-1][0]),
                                     timedelta(days=lakes.LATEST_DAYS + 1), lake_id)
        self.assertLessEqual(len(without_chart), len(lakes.LAKES) - lakes.MIN_LAKES_WITH_PERCENT, without_chart)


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


class TestBadReadings(unittest.TestCase):
    """read_lake() on a made-up lake with hourly readings for 40 days (no download)."""

    LAKE = lakes.kansas_city_lake("TEST", "Test Lake", -93.0, 38.0)
    # The pool is full at 700 ft, where the lake holds 100,000 acre-feet.
    LIMITS = {("Elev", "Top of Conservation"): {"constant-value": 700.0},
              ("Stor", "Top of Conservation"): {"constant-value": 100_000.0}}

    def setUp(self):
        newest = datetime.now(timezone.utc) - timedelta(hours=1)
        self.hours = [(newest - timedelta(hours=n)).timestamp() * 1000 for n in range(40 * 24)][::-1]
        # Half a foot below the top, moving a few hundredths up and down.
        self.levels = [(stamp, 699.5 + 0.01 * (n % 5)) for n, stamp in enumerate(self.hours)]
        self.storage = [(stamp, self.usual(level)) for stamp, level in self.levels]

    def usual(self, level):
        """What the lake holds at this level: 5,000 acre-feet for each foot."""
        return 100_000 + 5_000 * (level - 700)

    def read(self, limits=None, release=None):
        """read_lake() on self.levels, self.storage and this answer about the release."""
        series = {self.LAKE["elevation"]: self.levels, self.LAKE["storage"]: self.storage}
        with mock.patch.object(lakes, "fetch_series", lambda office, name, deadline: series[name]), \
                mock.patch.object(lakes, "fetch_pool_limits",
                                  lambda lake, deadline: self.LIMITS if limits is None else limits), \
                mock.patch.object(lakes, "latest_value", lambda *args, **kwargs: release), \
                mock.patch("builtins.print"):
            return lakes.read_lake(self.LAKE, time.monotonic() + 60)

    def three_feet_down(self):
        """Put the lake at 697 ft, 85 percent full, the whole time."""
        self.levels = [(stamp, 697.0 + 0.01 * (n % 5)) for n, stamp in enumerate(self.hours)]
        self.storage = [(stamp, self.usual(level)) for stamp, level in self.levels]

    def days_ago(self, stamp):
        """Full days between a reading and now."""
        return (self.hours[-1] - stamp) / lakes.DAY_MS

    def test_good_readings_are_all_used(self):
        row = self.read()
        self.assertTrue(97 < row["pct_full"] < 98, row["pct_full"])
        self.assertGreaterEqual(len(row["history"]), 40)

    def test_a_release_keeps_the_day_it_is_the_average_of(self):
        row = self.read(release={"value": 7989.4, "date": date(2026, 12, 29)})
        self.assertEqual((row["outflow_cfs"], row["outflow_date"]), (7989, "2026-12-29"))
        row = self.read(release=None)
        self.assertEqual((row["outflow_cfs"], row["outflow_date"]), (None, None))

    def test_zero_or_impossible_newest_reading(self):
        for bad in (0.0, -5.0):
            self.storage[-1] = (self.hours[-1], bad)
            self.assertTrue(97 < self.read()["pct_full"] < 98, bad)
        for bad in (0.0, 9_999.0):
            self.levels[-1] = (self.hours[-1], bad)
            self.assertTrue(699 < self.read()["elev_ft"] < 700, bad)

    def test_storage_that_does_not_fit_the_level(self):
        # Three days of storage 8 percent low at the same level, as at Truman
        # Lake on Oct 28 to 30, 2026: those days are left out of the chart.
        bad_days = set()
        for n, (stamp, value) in enumerate(self.storage):
            if 20 < self.days_ago(stamp) <= 23:
                self.storage[n] = (stamp, 0.92 * value)
                bad_days.add(lakes.central_date_text(stamp))
        row = self.read()
        self.assertTrue(all(97 < value < 98 for _, value in row["history"]), row["history"])
        self.assertLessEqual(len(bad_days - {day for day, _ in row["history"]}), 3)

    def at_the_top(self, storage_lately):
        """Put the lake at 700 ft, its usual 100,000 acre-feet, 10 to 20 days ago and, with this storage, the last 2."""
        for n, stamp in enumerate(self.hours):
            if self.days_ago(stamp) < 2 or 10 < self.days_ago(stamp) < 20:
                self.levels[n] = (stamp, 700.0)
                self.storage[n] = (stamp, storage_lately if self.days_ago(stamp) < 2 else 100_000.0)

    def test_full_at_the_top_when_storage_reads_a_little_low(self):
        # As at Truman Lake on Dec 10 to 16, 2026.
        self.at_the_top(96_000.0)
        row = self.read()
        self.assertEqual((row["pct_full"], row["cons_storage_af"]), (100.0, 100_000))
        self.assertEqual(row["ft_above_cons_top"], 0)
        self.assertEqual(row["history"][-1][1], 100.0)

    def test_not_full_when_storage_is_far_from_full(self):
        # Level and storage disagree by a fifth: one is wrong, so neither this
        # storage nor "full" is used, but the last reading that fits.
        self.at_the_top(80_000.0)
        self.assertTrue(97 < self.read()["pct_full"] < 98)

    def test_a_pool_size_the_lake_never_fills(self):
        # Pomme de Terre Lake: at the top of its pool its storage is always
        # about 92 percent of the published size. Another 0.01 ft changes nothing.
        for newest in (699.99, 700.0, 700.01):
            self.at_the_top(100_000.0)
            self.levels[-2:] = [(stamp, newest) for stamp in self.hours[-2:]]
            self.storage = [(stamp, 0.92 * self.usual(level)) for stamp, level in self.levels]
            self.assertEqual(self.read()["pct_full"], 92.0, newest)

    def test_a_high_level_cannot_fill_the_lake(self):
        # The level sensor reads high while the storage stays as it was.
        self.three_feet_down()
        good_level, good_percent = self.read()["elev_ft"], self.read()["pct_full"]
        levels = list(self.levels)
        for feet, hours in ((12, 1), (4, 1), (4, 5), (12, 5), (100, 24)):
            self.levels = levels[:-hours] + [(stamp, level + feet) for stamp, level in levels[-hours:]]
            row = self.read()
            self.assertAlmostEqual(row["pct_full"], good_percent, delta=0.3, msg=(feet, hours))
            if feet > hours * lakes.MOST_FEET_AN_HOUR:
                self.assertAlmostEqual(row["elev_ft"], good_level, delta=0.05, msg=(feet, hours))

    def test_one_high_level_cannot_fill_a_nearly_full_lake(self):
        self.at_the_top(100_000.0)
        for n, stamp in enumerate(self.hours):
            if self.days_ago(stamp) < 2:
                self.levels[n], self.storage[n] = (stamp, 699.5), (stamp, self.usual(699.5))
        self.levels[-1] = (self.hours[-1], 701.0)
        self.assertEqual(self.read()["pct_full"], 97.5)

    def test_a_level_that_really_moved_is_followed(self):
        # A flood like Clearwater Lake's on July 10, 2026: 3.3 ft an hour for 6 hours.
        for hour in range(6):
            self.levels[hour - 6] = (self.hours[hour - 6], 699.5 + 3.3 * (hour + 1))
            self.storage[hour - 6] = (self.hours[hour - 6], self.usual(self.levels[hour - 6][1]))
        row = self.read()
        self.assertEqual((row["elev_ft"], row["pct_full"]), (719.3, 100.0))

    def test_storage_with_nothing_to_compare_it_with(self):
        # No level beside the newest storage, or a level the lake has not been
        # at before: storage cannot halve (or double) in an hour all the same.
        for level in (None, 696.0, 697.4):
            for share in (0.5, 2.0, 1.0):
                self.three_feet_down()
                self.storage[-1] = (self.hours[-1], share * self.usual(level or 697.0))
                self.levels[-1:] = [] if level is None else [(self.hours[-1], level)]
                wanted = self.usual(level or 697.0) / 1000 if share == 1 else 85.1
                self.assertAlmostEqual(self.read()["pct_full"], wanted, delta=0.15, msg=(level, share))

    def test_out_of_line_for_days_is_stale(self):
        # The level is today's, but the percent full is 3 days old and says so.
        self.storage = [(stamp, value * (0.9 if self.days_ago(stamp) < 3 else 1)) for stamp, value in self.storage]
        row = self.read()
        self.assertEqual(row["obs_date"], lakes.central_date_text(self.hours[-1]))
        self.assertLess(row["pct_date"], row["obs_date"])
        self.assertEqual(row["data_status"], "Stale")

    def test_storage_that_stopped_shows_the_level(self):
        # One storage sensor silent for over 10 days: a level, and a chart in
        # feet. A chart in percent would fail test_series and hold every lake back.
        self.storage = [(stamp, value) for stamp, value in self.storage if self.days_ago(stamp) > lakes.LATEST_DAYS]
        row = self.read()
        self.assertEqual((row["pct_full"], row["data_status"]), (None, "Current"))
        self.assertEqual((row["history_unit"], row["history_kind"]), ("ft", "level"))
        self.assertEqual(row["history"][-1], [row["obs_date"], row["elev_ft"]])

    def test_a_new_storage_table_is_followed(self):
        # Every reading of the last 11 days is 5 percent lower: the Corps has
        # changed its table, so the lake does not go dark.
        self.storage = [(stamp, value * (0.95 if self.days_ago(stamp) < 11 else 1))
                        for stamp, value in self.storage]
        row = self.read()
        self.assertEqual(row["data_status"], "Current")
        self.assertTrue(92 < row["pct_full"] < 93, row["pct_full"])


class TestOutage(unittest.TestCase):
    """Lakes that do not answer, on made-up lakes and last night's made-up files."""

    TODAY = central_today()
    YESTERDAY = TODAY - timedelta(days=1)

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        for patch in (mock.patch.object(lakes, "HISTORY_FOLDER", Path(folder.name)), mock.patch("builtins.print")):
            patch.start()
            self.addCleanup(patch.stop)

    def row(self, lake_id, percent, capacity, day, days=lakes.HISTORY_DAYS - 5):
        """A lake that answered: this percent full on day and every day before."""
        row = lakes.empty_row(lakes.kansas_city_lake(lake_id, f"Lake {lake_id}", -93.0, 38.0))
        storage = percent / 100 * capacity
        row.update(obs_date=day.isoformat(), elev_ft=699.0, top_cons_ft=700.0, ft_above_cons_top=-1.0,
                   pct_date=day.isoformat(), pct_full=percent, cons_storage_af=round(storage),
                   cons_capacity_af=capacity, outflow_cfs=50, data_status="Current",
                   outflow_date=(day - timedelta(days=1)).isoformat(),
                   daily_parts={day - timedelta(days=n): (storage, capacity) for n in range(days)},
                   river_basin="Made-up (1029)", in_missouri=True)
        row.update(history_kind="percent", history=[[d.isoformat(), percent] for d in sorted(row["daily_parts"])])
        return row

    def silent(self, lake_id):
        """The same lake when nothing about it answers."""
        row = lakes.empty_row(lakes.kansas_city_lake(lake_id, f"Lake {lake_id}", -93.0, 38.0))
        row.update(river_basin="Made-up (1029)", in_missouri=True)
        return row

    def last_night(self, day, **lakes_then):
        """Save last night's charts; return its lakes {id: fields} and groups {id: group}."""
        rows = [self.row(lake_id, percent, capacity, day) for lake_id, (percent, capacity) in lakes_then.items()]
        lakes.add_lookbacks(rows, day.isoformat())
        lakes.write_history_files(rows)
        return ({row["lake_id"]: row for row in rows},
                {group["group_id"]: group for group in lakes.build_groups(rows, {})})

    def tonight(self, rows, last_lakes, last_groups):
        """The steps build() takes after reading; returns the statewide group."""
        for row in rows:
            lakes.keep_last_readings(row, last_lakes.get(row["lake_id"]), self.TODAY)
        lakes.add_lookbacks(rows, self.TODAY.isoformat())
        return lakes.build_groups(rows, last_groups)[0]

    def test_a_silent_lake_without_a_saved_chart(self):
        # The charts are not in the repository, so the folder can be empty.
        for days_old, look_back in ((1, 80.0), (3, 80.0), (4, None)):
            newest = self.TODAY - timedelta(days=days_old)
            last = self.last_night(newest, A=(50.0, 1000), B=(80.0, 50))
            for chart in lakes.HISTORY_FOLDER.glob("*.json"):
                chart.unlink()
            quiet, other = self.silent("B"), self.row("A", 60.0, 1000, self.TODAY)
            group = self.tonight([other, quiet], *last)
            self.assertEqual((quiet["pct_full"], quiet["pct_date"]), (80.0, newest.isoformat()))
            self.assertEqual((group["lakes_counted"], group["pct_full"]), (2, 61.0))
            # The look-backs are the last file's, until they are over 3 days off.
            self.assertEqual({quiet["lb_today"], quiet["lb_1mo"], quiet["lb_1yr"]}, {look_back}, days_old)
            lakes.write_history_files([other, quiet])
            saved = json.loads((lakes.HISTORY_FOLDER / "B.json").read_text(encoding="utf-8"))
            self.assertEqual((saved["series"], saved["metadata"]["unit"]), ([], "percent"))
            self.assertIn("did not arrive", saved["metadata"]["label"])

    def test_storage_silent_for_too_long_shows_the_level(self):
        # After 10 days the lake has tonight's level, its level chart and no percent.
        last = self.last_night(self.TODAY - timedelta(days=lakes.LATEST_DAYS + 1), B=(80.0, 50))
        row = self.silent("B")
        row.update(obs_date=self.TODAY.isoformat(), elev_ft=698.0, data_status="Current",
                   history=[[self.TODAY.isoformat(), 698.0]], history_unit="ft", history_kind="level")
        lakes.keep_last_readings(row, last[0]["B"], self.TODAY)
        self.assertEqual((row["pct_full"], row["elev_ft"]), (None, 698.0))
        self.assertEqual((row["history_unit"], row["history"][-1][1]), ("ft", 698.0))

    def test_a_silent_lake_keeps_its_row_and_chart(self):
        last = self.last_night(self.YESTERDAY, A=(50.0, 1000), B=(80.0, 50))
        quiet = self.silent("B")
        group = self.tonight([self.row("A", 60.0, 1000, self.TODAY), quiet], *last)
        for field in (*lakes.LEVEL_FIELDS, *lakes.PERCENT_FIELDS, "outflow_cfs", "outflow_date"):
            self.assertEqual(quiet[field], last[0]["B"][field], field)
        self.assertEqual(quiet["data_status"], "Current")
        self.assertEqual(quiet["history"][-1], [self.YESTERDAY.isoformat(), 80.0])
        self.assertGreater(len(quiet["history"]), 390)
        self.assertEqual(quiet["lb_1yr"], 80.0)
        self.assertIn("80.0% full as of", lakes.lake_headline(quiet))
        # Under 10 percent of the capacity: the total is tonight's, with its last reading.
        self.assertNotIn("kept", group)
        self.assertEqual((group["lakes_counted"], group["pct_full"]), (2, 61.0))

    def test_a_kept_release_has_its_own_day(self):
        last = self.last_night(self.YESTERDAY, B=(80.0, 50))
        # The last file is from before the release had a day: it is not kept without one.
        older = {name: value for name, value in last[0]["B"].items() if name != "outflow_date"}
        quiet = self.silent("B")
        lakes.keep_last_readings(quiet, older, self.TODAY)
        self.assertEqual((quiet["pct_full"], quiet["outflow_cfs"], quiet["outflow_date"]), (80.0, None, None))
        # Only the release answered tonight: it is not replaced by last night's.
        quiet = self.silent("B")
        quiet.update(outflow_cfs=70, outflow_date=self.YESTERDAY.isoformat())
        lakes.keep_last_readings(quiet, last[0]["B"], self.TODAY)
        self.assertEqual((quiet["pct_full"], quiet["outflow_cfs"], quiet["outflow_date"]),
                         (80.0, 70, self.YESTERDAY.isoformat()))

    def test_an_older_reading_is_stale_and_then_dropped(self):
        for days_old, status, percent in ((4, "Stale", 80.0), (lakes.LATEST_DAYS + 1, "not available", None)):
            last = self.last_night(self.TODAY - timedelta(days=days_old), B=(80.0, 50))
            quiet = self.silent("B")
            lakes.keep_last_readings(quiet, last[0]["B"], self.TODAY)
            self.assertEqual((quiet["data_status"], quiet["pct_full"]), (status, percent))
            self.assertEqual(quiet["history_unit"], "percent")
            self.assertGreater(len(quiet["history"]), 380)

    def test_only_the_storage_is_silent(self):
        # The level is tonight's; the percent and the chart stay a percent.
        last = self.last_night(self.YESTERDAY, B=(80.0, 50))
        row = self.silent("B")
        row.update(obs_date=self.TODAY.isoformat(), elev_ft=698.0, data_status="Current",
                   history=[[self.TODAY.isoformat(), 698.0]], history_unit="ft", history_kind="level")
        lakes.keep_last_readings(row, last[0]["B"], self.TODAY)
        self.assertEqual((row["elev_ft"], row["pct_full"], row["pct_date"]),
                         (698.0, 80.0, self.YESTERDAY.isoformat()))
        self.assertEqual((row["top_cons_ft"], row["ft_above_cons_top"]), (700.0, -2.0))
        self.assertEqual((row["history_unit"], row["history"][-1][1]), ("percent", 80.0))

    def test_an_older_answer_does_not_replace_a_newer_reading(self):
        # The Corps' answer ends a day and two days before the last file's reading.
        for late in (1, 2):
            last = self.last_night(self.TODAY, A=(50.0, 1000), B=(80.0, 50))
            row = self.row("B", 70.0, 50, self.TODAY - timedelta(days=late))
            row["elev_ft"] = 690.0
            group = self.tonight([self.row("A", 60.0, 1000, self.TODAY), row], *last)
            for field in (*lakes.LEVEL_FIELDS, *lakes.PERCENT_FIELDS, "outflow_cfs", "outflow_date"):
                self.assertEqual(row[field], last[0]["B"][field], field)
            self.assertEqual((row["data_status"], row["lb_today"]), ("Current", 80.0))
            # The chart is tonight's, and then the days that only the last one has.
            self.assertEqual([value for _, value in row["history"][-late - 1:]], [70.0] + late * [80.0])
            self.assertEqual(row["history"][-1][0], self.TODAY.isoformat())
            self.assertIsNone(row["history_retrieved"])
            self.assertEqual((group["lakes_counted"], group["pct_full"]), (2, 61.0))

    def test_an_older_level_does_not_replace_a_newer_one(self):
        # A lake that shows only its level, without and with a saved chart.
        bagnell = next(lake for lake in lakes.LAKES if lake["lake_id"] == "BAGL")

        def level(day, feet):
            row = lakes.empty_row(bagnell)
            row.update(obs_date=day.isoformat(), elev_ft=feet, data_status="Current", history_unit="ft",
                       history_kind="level", river_basin=None, in_missouri=True,
                       history=[[(day - timedelta(days=n)).isoformat(), feet] for n in range(40, -1, -1)])
            return row
        for charts in (False, True):
            last, row = level(self.TODAY, 659.0), level(self.YESTERDAY, 658.0)
            if charts:
                lakes.write_history_files([last])
            lakes.keep_last_readings(row, last, self.TODAY)
            self.assertEqual((row["obs_date"], row["elev_ft"]), (self.TODAY.isoformat(), 659.0))
            self.assertEqual(row["history"][-2:], [[self.YESTERDAY.isoformat(), 658.0], [self.TODAY.isoformat(), 659.0]])

    def test_a_pool_ten_times_too_big_is_not_used(self):
        # Truman Lake with a wrong top of its pool: 8 percent full, and so a year ago.
        for days_old, percent in ((1, 80.0), (lakes.LATEST_DAYS, 80.0), (lakes.LATEST_DAYS + 1, 8.0)):
            last = self.last_night(self.TODAY - timedelta(days=days_old), A=(50.0, 1000), B=(80.0, 1000))
            row = self.row("B", 8.0, 10_000, self.TODAY)
            group = self.tonight([self.row("A", 50.0, 1000, self.TODAY), row], *last)
            self.assertEqual((row["pct_full"], row["lb_1yr"]), (percent, percent), days_old)
            self.assertEqual({value for _, value in row["history"]}, {percent}, days_old)
            self.assertEqual(row["obs_date"], self.TODAY.isoformat(), "the level is tonight's")
            self.assertEqual(group.get("kept", False), percent == 80.0)
            self.assertEqual(group["pct_full"], 65.0 if percent == 80.0 else 11.8)

    def test_a_seasonal_pool_is_followed(self):
        # Clearwater Lake's pool grows by a third within a day in spring. The
        # last reading came before that, or after it.
        for last_size in (1000, 1330):
            last = self.last_night(self.YESTERDAY, B=(80.0, last_size))
            row = self.row("B", 80.0, 1330, self.TODAY)
            for day in row["daily_parts"]:
                if day < self.YESTERDAY:
                    row["daily_parts"][day] = (800.0, 1000)
            self.tonight([row], *last)
            self.assertEqual((row["cons_capacity_af"], row["pct_date"]), (1330, self.TODAY.isoformat()))

    def test_storage_that_stopped_at_the_limit(self):
        # Its last reading is just too old tonight, and the last file still has it, 10 days old. The level is
        # tonight's, so the chart read_lake() made is in feet; beside a percent full it must be in percent.
        last_day = self.TODAY - timedelta(days=lakes.LATEST_DAYS)
        last = self.last_night(last_day, B=(80.0, 50))
        row = self.row("B", 80.0, 50, last_day)
        row.update(dict.fromkeys(lakes.PERCENT_FIELDS), obs_date=self.TODAY.isoformat(), elev_ft=698.0,
                   history=[[self.TODAY.isoformat(), 698.0]], history_unit="ft", history_kind="level")
        lakes.keep_last_readings(row, last[0]["B"], self.TODAY)
        self.assertEqual((row["pct_full"], row["elev_ft"]), (80.0, 698.0))
        self.assertEqual((row["history_unit"], row["history_kind"]), ("percent", "percent"))
        self.assertEqual(row["history"][-1], [last_day.isoformat(), 80.0])

    def test_a_late_group_counts_back_from_the_files_day(self):
        # The lake answered, but its storage stopped four days ago. The total is not a
        # kept one: it has the reading's day, and its look-backs the file's (Lake groups shows both).
        row = self.row("B", 80.0, 1000, self.TODAY - timedelta(days=4))
        row["daily_parts"] = {day: (1000 - (self.TODAY - day).days, 1000) for day in row["daily_parts"]}
        lakes.add_lookbacks([row], self.TODAY.isoformat())
        group = lakes.build_groups([row], {})[0]
        self.assertNotIn("kept", group)
        self.assertEqual((group["as_of"], group["lb_1wk"]), ((self.TODAY - timedelta(days=4)).isoformat(), 99.3))

    def test_a_group_missing_much_capacity_keeps_its_last_total(self):
        last = self.last_night(self.YESTERDAY, A=(50.0, 1000), B=(80.0, 500))
        group = self.tonight([self.row("A", 90.0, 1000, self.TODAY), self.silent("B")], *last)
        self.assertEqual(group, {**last[1]["statewide"], "kept": True})
        self.assertEqual(group["as_of"], self.YESTERDAY.isoformat())
        # Once the last reading is too old, the group counts only the lakes
        # that answer, in the past as well as today.
        last = self.last_night(self.TODAY - timedelta(days=lakes.LATEST_DAYS + 1), A=(50.0, 1000), B=(80.0, 500))
        group = self.tonight([self.row("A", 90.0, 1000, self.TODAY), self.silent("B")], *last)
        self.assertNotIn("kept", group)
        self.assertEqual((group["lakes_counted"], group["pct_full"], group["lb_1yr"]), (1, 90.0, 90.0))


class TestWholeRun(unittest.TestCase):
    """
    build() from made-up Corps readings, in a folder of its own, and then the
    nightly job's checks (the classes above) on the files it saved: a long
    outage at five lakes must not stop the job.
    """

    FIVE_LARGEST = {"HAST", "STON", "TABR", "BULL", "NORF"}
    FILES = (lakes.CHECK_FILE, lakes.GROUPS_FILE)
    SERIES = {lake[kind]: (lake["lake_id"], kind) for lake in lakes.LAKES
              for kind in ("elevation", "storage", "outflow") if lake[kind]}

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name) / "data"
        self.healthy = Path(folder.name) / "healthy"     # a copy of a night without trouble
        self.folder.mkdir()
        self.charts = self.folder / "history" / "lakes"
        for name in (lakes.COUNTY_FILE, lakes.WATERSHED_FILE):
            shutil.copy(DATA_DIR / name, self.folder)
        newest = datetime.now(timezone.utc) - timedelta(hours=1)
        self.times = [(newest - timedelta(hours=12 * n)).timestamp() * 1000 for n in range(2 * 400)][::-1]
        self.silent = set()      # names of Corps series that do not answer
        self.last_files = {}
        for patch in (mock.patch.object(common, "DATA_DIR", self.folder),
                      mock.patch.object(lakes, "DATA_DIR", self.folder),
                      mock.patch.object(lakes, "HISTORY_FOLDER", self.charts),
                      mock.patch.object(helpers, "DATA_DIR", self.folder),
                      mock.patch.object(helpers, "last_committed", self.last_files.get),
                      mock.patch.object(lakes, "fetch_series", self.readings),
                      mock.patch.object(lakes, "fetch_pool_limits", self.limits),
                      mock.patch.object(lakes, "latest_value", self.release),
                      mock.patch.object(lakes, "river_basin_names", lambda codes: {code: "Basin" for code in codes}),
                      mock.patch.object(upper_missouri, "read_group", self.upper_missouri),
                      mock.patch("builtins.print")):
            patch.start()
            self.addCleanup(patch.stop)
        lakes.build()

    def readings(self, office, name, deadline):
        """Every 12 hours: level 650 ft, and 80 percent of the pool (1,000,000 acre-feet at the five, else 100,000)."""
        lake_id, kind = self.SERIES[name]
        value = 650.0 if kind == "elevation" else 800_000.0 if lake_id in self.FIVE_LARGEST else 80_000.0
        return [] if name in self.silent else [(stamp, value) for stamp in self.times]

    def limits(self, lake, deadline):
        if lake["elevation"] in self.silent:
            return {}
        pool = 1_000_000.0 if lake["lake_id"] in self.FIVE_LARGEST else 100_000.0
        return {("Elev", "Top of Conservation"): {"constant-value": 655.0},
                ("Stor", "Top of Conservation"): {"constant-value": pool}}

    def release(self, office, name, **how):
        return None if name in self.silent else {"value": 500.0, "date": central_today() - timedelta(days=1)}

    @staticmethod
    def upper_missouri(last):
        return {"group_id": upper_missouri.GROUP_ID, "group_type": "Upper Missouri River", "pct_full": 80.0,
                "group_name": "Upper Missouri River reservoirs", "lakes_counted": 6, "lakes_total": 6}

    def last_heard(self, days_ago):
        """Redate last night's files: the five lakes were last read on this day, and so were their groups' totals."""
        day = (central_today() - timedelta(days=days_ago)).isoformat()
        document = load(lakes.CHECK_FILE)
        for p in (feature["properties"] for feature in document["features"]):
            if p["lake_id"] in self.FIVE_LARGEST:
                p.update(obs_date=day, pct_date=day)
                chart = json.loads((self.charts / f"{p['lake_id']}.json").read_text(encoding="utf-8"))
                chart["series"] = [point for point in chart["series"] if point[0] <= day]
                (self.charts / f"{p['lake_id']}.json").write_text(json.dumps(chart), encoding="utf-8")
        groups = load(lakes.GROUPS_FILE)
        for group in groups["data"]:
            if self.FIVE_LARGEST & set(group.get("members", [])):
                group["as_of"] = day
        for name, changed in zip(self.FILES, (document, groups)):
            (self.folder / name).write_text(json.dumps(changed), encoding="utf-8")
            self.last_files[name] = changed

    def test_outage_at_five_lakes(self):
        self.last_files.update({name: load(name) for name in self.FILES})
        self.assertEqual(file_problems(TestLakes, TestLakeGroups, TestLakeHistory), [], "a healthy night")
        shutil.copytree(self.folder, self.healthy)
        everything = ("elevation", "storage", "outflow")
        for silent, days_ago, charts in ((everything, 1, True), (everything, 1, False), (everything, 4, True),
                                         (everything, 4, False), (everything, lakes.LATEST_DAYS, True),
                                         (everything, lakes.LATEST_DAYS + 1, True),
                                         (everything, lakes.LATEST_DAYS + 1, False),
                                         (("storage",), 4, True), (("storage",), 4, False),
                                         (("storage",), lakes.LATEST_DAYS + 1, True)):
            with self.subTest(silent=silent, days_ago=days_ago, charts=charts):
                shutil.copytree(self.healthy, self.folder, dirs_exist_ok=True)
                self.last_heard(days_ago)
                if not charts:
                    shutil.rmtree(self.charts)
                self.silent = {name for name, (lake_id, kind) in self.SERIES.items()
                               if lake_id in self.FIVE_LARGEST and kind in silent}
                lakes.build()
                self.assertEqual(file_problems(TestLakes, TestLakeGroups, TestLakeHistory), [])
                groups = load(lakes.GROUPS_FILE)
                total = groups["data"][0]
                kept = days_ago <= lakes.LATEST_DAYS
                self.assertEqual(total.get("kept", False), kept)
                expected = central_today() - timedelta(days=days_ago if kept else 0)
                # An hour ago can be yesterday, just after midnight.
                self.assertLessEqual(expected - date.fromisoformat(groups["metadata"]["data_date"]), timedelta(days=1))
                self.assertLessEqual(groups["metadata"]["data_date"], expected.isoformat())

    def test_a_blank_column_is_still_caught(self):
        self.last_files.update({name: load(name) for name in self.FILES})
        for name, columns in ((lakes.CHECK_FILE, LAKE_READINGS), (lakes.GROUPS_FILE, GROUP_READINGS)):
            for column in sorted(columns):
                changed = load(name)
                for record in helpers.records_of(changed):
                    record[column] = None
                with mock.patch.object(helpers, "load", lambda filename: changed):
                    problems = file_problems(TestLakes if name == lakes.CHECK_FILE else TestLakeGroups)
                self.assertTrue(any("went_blank" in line for line in problems), (name, column))


if __name__ == "__main__":
    unittest.main()
