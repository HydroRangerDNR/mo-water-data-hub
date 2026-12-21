"""
Checks on the groundwater observation well file. If any check fails, the
nightly job turns red and the new data is not saved, so the website keeps
the last good copy.

  counts - about the right number of wells
  fields - each well has exactly the contract's fields, with sensible values,
           and no field that could hold an owner's name or address
  dates  - the levels are recent
  known well - the Independence well must always be there
"""

import unittest
from datetime import date, timedelta

from pipeline.common import DATA_DIR
from pipeline.sources import obs_wells
from pipeline.tests.helpers import FORBIDDEN_FIELD_WORDS, age_days, load
from pipeline.usgs_water_data import MISSOURI_AREA_BBOX, percentile_class

FIELDS = {"id", "name", "county", "level_ft", "level_date", "change_30d_ft", "trend",
          "percentile", "percentile_class"}
TRENDS = {"Rising", "Falling", "Steady", "Not enough data"}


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
        self.assertEqual(well["properties"]["county"], "Jackson County")

    def test_file_size(self):
        self.assertLess((DATA_DIR / obs_wells.OUTPUT_FILE).stat().st_size, 5_000_000)


if __name__ == "__main__":
    unittest.main()
