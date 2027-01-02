"""
Checks on the power plants file. If any check fails, this source keeps its
last good files.
"""

import unittest
from datetime import datetime, timezone

from pipeline.common import DATA_DIR
from pipeline.sources import power_plants
from pipeline.tests.helpers import FORBIDDEN_FIELD_WORDS, age_days, check_no_column_went_blank, load

CONTRACT_FIELDS = {
    "plant_id", "name", "primary_fuel", "capacity_mw", "cooling_water_source",
    "withdrawal_mgd", "consumption_mgd", "water_year", "state",
}

FIVE_MB = 5 * 1024 * 1024

# EIA plant codes of two large Missouri plants that use river water:
# Labadie (coal, Missouri River) and Callaway (nuclear).
LABADIE = 2103
CALLAWAY = 6153


class TestPowerPlants(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.data = load(power_plants.OUTPUT_FILE)
        cls.props = [f["properties"] for f in cls.data["features"]]
        cls.by_id = {p["plant_id"]: p for p in cls.props}

    def test_count(self):
        # About 560 operating plants in the box around Missouri in late 2026
        # (about 140 in Missouri), many of them small solar farms. New solar
        # plants are added every month, so allow room to grow.
        self.assertGreater(len(self.props), 300)
        self.assertLess(len(self.props), 1_500)
        self.assertEqual(self.data["metadata"]["record_count"], len(self.props))
        missouri = sum(1 for p in self.props if p["state"] == "MO")
        self.assertGreater(missouri, 80)

    def test_only_contract_fields(self):
        for p in self.props:
            self.assertEqual(set(p), CONTRACT_FIELDS)

    def test_no_column_went_blank(self):
        check_no_column_went_blank(self, power_plants.OUTPUT_FILE)

    def test_no_forbidden_field_names(self):
        for field in CONTRACT_FIELDS:
            for word in FORBIDDEN_FIELD_WORDS:
                self.assertNotIn(word, field.lower(), f"field {field!r} looks like personal information")

    def test_values(self):
        west, south, east, north = power_plants.AREA_BOX
        this_year = datetime.now(timezone.utc).year
        self.assertEqual(len(self.by_id), len(self.props), "the same plant appears twice")
        for feature in self.data["features"]:
            p = feature["properties"]
            lon, lat = feature["geometry"]["coordinates"]
            self.assertTrue(west <= lon <= east and south <= lat <= north, p)
            self.assertIsInstance(p["plant_id"], int)
            self.assertTrue(p["name"], p)
            self.assertTrue(p["state"] and len(p["state"]) == 2, p)
            self.assertTrue(p["capacity_mw"] is None or p["capacity_mw"] > 0, p)
            if p["water_year"] is None:
                # No cooling data: the water values must be null, never 0.
                self.assertIsNone(p["withdrawal_mgd"], p)
                self.assertIsNone(p["consumption_mgd"], p)
            else:
                self.assertTrue(2015 <= p["water_year"] <= this_year, p)
                self.assertTrue(p["withdrawal_mgd"] is not None or p["consumption_mgd"] is not None, p)
            for value in (p["withdrawal_mgd"], p["consumption_mgd"]):
                self.assertTrue(value is None or value >= 0, p)

    def test_known_plants(self):
        # Labadie is Missouri's largest power plant water user: about
        # 1,200 million gallons a day of Missouri River water in 2024.
        self.assertIn(LABADIE, self.by_id)
        self.assertGreater(self.by_id[LABADIE]["withdrawal_mgd"], 100)
        self.assertIn(CALLAWAY, self.by_id)
        self.assertEqual(self.by_id[CALLAWAY]["primary_fuel"], "Nuclear")

    def test_cooling_data_joined(self):
        # About 47 plants in the box had cooling water data for 2024; if the
        # join failed, almost none would.
        with_water = sum(1 for p in self.props if p["water_year"] is not None)
        self.assertGreater(with_water, 20)

    def test_file_size(self):
        self.assertLessEqual((DATA_DIR / power_plants.OUTPUT_FILE).stat().st_size, FIVE_MB)

    def test_date(self):
        # Refreshed every 30 days, plus 2 days of slack for missed nights.
        self.assertLess(age_days(self.data), power_plants.REFRESH_DAYS + 2)


if __name__ == "__main__":
    unittest.main()
