"""
Checks on the groundwater observation well file. If any check fails, the
nightly job turns red and the new data is not saved, so the website keeps
the last good copy.

  counts - about the right number of wells
  fields - each well has exactly the contract's fields, with sensible values,
           and no field that could hold an owner's name or address
  dates  - the levels are recent
  known well - the Independence well must always be there
  Groundwater tab - aquifer, lookbacks, status, river basin and watershed
           are filled in for most wells, and most recorder wells have a
           400-day history file
"""

import json
import re
import unittest
from datetime import date, datetime, timedelta

from pipeline.common import DATA_DIR
from pipeline.hub_tabs import (HISTORY_DAYS, HISTORY_DIR, LOOKBACK_FIELDS, is_in_missouri,
                               load_missouri_shapes)
from pipeline.sources import obs_wells
from pipeline.tests.helpers import FORBIDDEN_FIELD_WORDS, age_days, load
from pipeline.usgs_water_data import MISSOURI_AREA_BBOX, percentile_class

FIELDS = {"id", "name", "county", "level_ft", "level_date", "change_30d_ft", "trend",
          "percentile", "percentile_class",
          # Added for the hub's Groundwater tab.
          "aquifer", *LOOKBACK_FIELDS, "data_status", "river_basin", "huc8",
          # Added for the statewide map: inside the Missouri state line?
          "in_missouri"}
TRENDS = {"Rising", "Falling", "Steady", "Not enough data"}
STATUSES = {"Current", "Stale", "not available"}
HISTORY_FOLDER = HISTORY_DIR / "wells"
# The history files of all tabs must stay under 15 MB together; the wells'
# share is 3 MB (about 1.4 MB in December 2026).
MAX_HISTORY_BYTES = 3_000_000


class TestObsWells(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.data = load(obs_wells.OUTPUT_FILE)
        cls.wells = {f["properties"]["id"]: f for f in cls.data["features"]}

    def test_count(self):
        # In December 2026: about 150 Missouri Geological Survey recorder wells,
        # plus about 275 USGS wells measured in the last 13 months.
        # Far fewer means a download failed; far more means a filter broke.
        self.assertGreaterEqual(len(self.wells), 150)
        self.assertLessEqual(len(self.wells), 900)
        recorder = [w for w in self.wells if w.startswith("MO005-")]
        # The Missouri Geological Survey network has about 150 wells.
        self.assertGreaterEqual(len(recorder), 100)

    def test_only_contract_fields(self):
        for feature in self.data["features"]:
            self.assertEqual(set(feature["properties"]), FIELDS, feature["properties"]["id"])

    def test_no_private_fields(self):
        for feature in self.data["features"]:
            for name in feature["properties"]:
                for word in FORBIDDEN_FIELD_WORDS:
                    self.assertFalse(name.lower().startswith(word) or f"_{word}" in name.lower(),
                                     f"field {name} looks private")

    def test_fields(self):
        west, south, east, north = MISSOURI_AREA_BBOX
        for feature in self.data["features"]:
            p = feature["properties"]
            self.assertTrue(p["id"].startswith(("MO005-", "USGS-")), p)
            self.assertTrue(p["name"], p)
            # Depth to water: a number; a few artesian wells can be slightly above ground.
            self.assertIsInstance(p["level_ft"], (int, float), p)
            self.assertTrue(-50 < p["level_ft"] < 2000, p)
            date.fromisoformat(p["level_date"])
            self.assertIn(p["trend"], TRENDS, p)
            if p["change_30d_ft"] is None:
                self.assertEqual(p["trend"], "Not enough data", p)
            else:
                expected = ("Steady" if abs(p["change_30d_ft"]) < obs_wells.STEADY_FEET
                            else "Rising" if p["change_30d_ft"] > 0 else "Falling")
                self.assertEqual(p["trend"], expected, p)
            if p["percentile"] is None:
                self.assertIsNone(p["percentile_class"], p)
            else:
                self.assertTrue(0 <= p["percentile"] <= 100, p)
                self.assertEqual(p["percentile_class"], percentile_class(p["percentile"]), p)
            lon, lat = feature["geometry"]["coordinates"]
            self.assertTrue(west <= lon <= east and south <= lat <= north, p)

    def test_recorder_wells_have_trends(self):
        # Recorder wells report daily, so nearly all should have a 30-day change.
        recorder = [f for f in self.data["features"] if f["properties"]["id"].startswith("MO005-")
                    and f["properties"]["level_date"] >= self.data["metadata"]["data_date"]]
        with_change = [f for f in recorder if f["properties"]["change_30d_ft"] is not None]
        self.assertGreaterEqual(len(with_change), len(recorder) * 0.8)

    def test_dates(self):
        # Refreshed every night, plus 2 days of slack for a missed night.
        self.assertLess(age_days(self.data), obs_wells.REFRESH_DAYS + 2)
        data_date = date.fromisoformat(self.data["metadata"]["data_date"])
        self.assertLessEqual(date.today() - data_date,
                             timedelta(days=obs_wells.REFRESH_DAYS + 2))
        oldest_allowed = date.today() - timedelta(days=obs_wells.HAND_MEASURED_WITHIN_DAYS + 2)
        for feature in self.data["features"]:
            self.assertGreaterEqual(date.fromisoformat(feature["properties"]["level_date"]),
                                    oldest_allowed)

    def test_known_well(self):
        # Independence (Jackson County), a long-running Missouri Geological Survey well.
        well = self.wells.get(obs_wells.SANITY_WELL)
        self.assertIsNotNone(well)
        self.assertIsNotNone(well["properties"]["level_ft"])
        self.assertEqual(well["properties"]["county"], "Jackson County, MO")
        self.assertTrue(well["properties"]["in_missouri"])

    def test_file_size(self):
        self.assertLess((DATA_DIR / obs_wells.OUTPUT_FILE).stat().st_size, 5_000_000)

    def test_in_missouri(self):
        # The outline test is the rule, so every well must match it.
        shapes = load_missouri_shapes()
        for well, feature in self.wells.items():
            in_missouri = feature["properties"]["in_missouri"]
            self.assertIsInstance(in_missouri, bool, well)
            lon, lat = feature["geometry"]["coordinates"]
            self.assertEqual(in_missouri, is_in_missouri(lon, lat, shapes), well)
        # In December 2026, 283 of 427 wells were inside Missouri.
        inside = sum(1 for f in self.wells.values() if f["properties"]["in_missouri"])
        self.assertGreaterEqual(inside, 150)
        self.assertLess(inside, len(self.wells))
        # A USGS well in Jackson County, Kansas, when listed.
        kansas = self.wells.get("USGS-391644095505601")
        if kansas:
            self.assertFalse(kansas["properties"]["in_missouri"])
            self.assertEqual(kansas["properties"]["county"], "Jackson County, KS")

    def test_county_names_carry_the_state(self):
        # "Adair County, MO" and "Adair County, OK", never a bare "Adair County".
        for well, feature in self.wells.items():
            county = feature["properties"]["county"]
            if county is not None:
                self.assertRegex(county, r"^[^,]+, [A-Z]{2}$", well)


class TestObsWellsGroundwaterTab(unittest.TestCase):
    """The fields and files added for the hub's Groundwater tab."""

    @classmethod
    def setUpClass(cls):
        cls.data = load(obs_wells.OUTPUT_FILE)
        cls.features = cls.data["features"]
        cls.data_date = cls.data["metadata"]["data_date"]
        cls.retrieved = datetime.strptime(cls.data["metadata"]["retrieved_utc"],
                                          "%Y-%m-%dT%H:%M:%SZ").date()
        # Recorder wells that reported on the data date.
        cls.current_recorders = [f["properties"] for f in cls.features
                                 if f["properties"]["id"].startswith("MO005-")
                                 and f["properties"]["level_date"] == cls.data_date]

    def test_field_values(self):
        for feature in self.features:
            p = feature["properties"]
            if p["aquifer"] is not None:
                self.assertIsInstance(p["aquifer"], str, p)
                self.assertTrue(p["aquifer"].strip(), p)
            for field in LOOKBACK_FIELDS:
                if p[field] is not None:
                    self.assertIsInstance(p[field], (int, float), p)
                    self.assertTrue(-50 < p[field] < 2000, p)
            self.assertIn(p["data_status"], STATUSES, p)
            # Current means the latest reading is at most 14 days old (one
            # day of slack either way for the time zone).
            age = (self.retrieved - date.fromisoformat(p["level_date"])).days
            if p["data_status"] == "Current":
                self.assertLessEqual(age, obs_wells.CURRENT_WITHIN_DAYS + 1, p)
            else:
                self.assertGreaterEqual(age, obs_wells.CURRENT_WITHIN_DAYS - 1, p)
            if p["huc8"] is not None:
                self.assertRegex(p["huc8"], r"^\d{8}$", p)
            if p["river_basin"] is not None:
                # "Name (1234)", where 1234 is the first 4 digits of huc8.
                match = re.fullmatch(r".+ \((\d{4})\)", p["river_basin"])
                self.assertIsNotNone(match, p)
                self.assertEqual(match.group(1), p["huc8"][:4], p)

    def test_coverage(self):
        # In December 2026: 412 of 427 wells had an aquifer and 426 a watershed.
        count = len(self.features)
        with_aquifer = sum(1 for f in self.features if f["properties"]["aquifer"])
        with_huc8 = sum(1 for f in self.features if f["properties"]["huc8"])
        with_basin = sum(1 for f in self.features if f["properties"]["river_basin"])
        self.assertGreaterEqual(with_aquifer, count * 0.8)
        self.assertGreaterEqual(with_huc8, count * 0.9)
        self.assertGreaterEqual(with_basin, count * 0.9)

    def test_lookbacks(self):
        # "Today" is the data date, so a well read on that day shows the
        # same depth in level_ft and lb_today.
        for feature in self.features:
            p = feature["properties"]
            if p["level_date"] == self.data_date:
                self.assertEqual(p["lb_today"], p["level_ft"], p)
        # Recorder wells report daily, so nearly all have every lookback
        # except where a recorder is new or had a gap.
        self.assertGreaterEqual(len(self.current_recorders), 100)
        for field in LOOKBACK_FIELDS:
            filled = sum(1 for p in self.current_recorders if p[field] is not None)
            self.assertGreaterEqual(filled, len(self.current_recorders) * 0.8, field)

    def test_history_files(self):
        listed = {f["properties"]["id"]: f["properties"] for f in self.features}
        files = {path.stem: path for path in HISTORY_FOLDER.glob("*.json")}
        # Most recorder wells have one; no file is left for a well no longer listed.
        with_file = sum(1 for p in self.current_recorders if p["id"] in files)
        self.assertGreaterEqual(with_file, len(self.current_recorders) * 0.9)
        self.assertTrue(set(files) <= set(listed), set(files) - set(listed))

        oldest = self.retrieved - timedelta(days=HISTORY_DAYS + 1)
        total_bytes = 0
        for well, path in files.items():
            total_bytes += path.stat().st_size
            with open(path, encoding="utf-8") as f:
                document = json.load(f)
            metadata = document["metadata"]
            for key in ("source", "publisher", "source_url", "retrieved_utc", "record_count",
                        "data_date", "unit", "label"):
                self.assertIn(key, metadata, well)
            self.assertEqual(metadata["unit"], "ft", well)
            series = document["series"]
            self.assertEqual(metadata["record_count"], len(series), well)
            self.assertTrue(series, well)
            days = [date.fromisoformat(day) for day, _ in series]
            self.assertEqual(days, sorted(set(days)), well)  # one value per day, in order
            self.assertGreaterEqual(days[0], oldest, well)
            self.assertLessEqual(days[-1], self.retrieved, well)
            self.assertEqual(metadata["data_date"], series[-1][0], well)
            for _, value in series:
                self.assertIsInstance(value, (int, float), well)
                self.assertTrue(-50 < value < 2000, well)
            # A recorder well read on the data date ends its history on that reading.
            p = listed[well]
            if p["id"].startswith("MO005-") and p["level_date"] == self.data_date:
                self.assertEqual(series[-1], [p["level_date"], p["level_ft"]], well)
        self.assertLess(total_bytes, MAX_HISTORY_BYTES)

    def test_known_well_history(self):
        path = HISTORY_FOLDER / f"{obs_wells.SANITY_WELL}.json"
        self.assertTrue(path.exists())
        with open(path, encoding="utf-8") as f:
            # Nearly a full 400 days for this long-running daily recorder.
            self.assertGreater(len(json.load(f)["series"]), 300)


if __name__ == "__main__":
    unittest.main()
