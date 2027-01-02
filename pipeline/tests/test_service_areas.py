"""
Checks on the water system service area file. If any check fails, this source
keeps its last good files.

Checks:
  counts   - a sensible number of water systems
  fields   - each system has a name, a valid system ID and a sensible population
  public   - no fields beyond the ones the site publishes
  dates    - the data was retrieved recently
  size     - the file is small enough for a web browser
  location - well-known places (Kansas City, Columbia, rural Nodaway County)
             fall inside a service area
"""

import re
import unittest

from pipeline.sources import service_areas
from pipeline.tests.helpers import FORBIDDEN_FIELD_WORDS, age_days, check_no_column_went_blank, load
from pipeline.tests.shape_checks import MAX_FILE_BYTES, features_containing, file_bytes

# Places that must be on public water, as (longitude, latitude).
KANSAS_CITY = (-94.5786, 39.0997)
COLUMBIA = (-92.3341, 38.9517)
# A rural point in Nodaway County, well inside Nodaway County PWSD 1.
NODAWAY_POINT = (-94.9, 40.3)
NODAWAY_PWS_ID = "MO1024428"

# The box around Missouri (at least about 28 miles past the state line everywhere).
BOX_WEST, BOX_SOUTH, BOX_EAST, BOX_NORTH = -96.3, 35.5, -88.6, 41.1


class TestServiceAreas(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.data = load(service_areas.OUTPUT_FILE)
        cls.features = cls.data["features"]

    def test_count(self):
        # 1,272 Missouri community water systems are mapped (December 2026).
        # Systems open, merge or close a few dozen at a time between EPA
        # updates, so 1,100 to 1,450 catches a broken or partial download.
        self.assertGreaterEqual(len(self.features), 1100)
        self.assertLessEqual(len(self.features), 1450)
        self.assertEqual(self.data["metadata"]["record_count"], len(self.features))

    def test_fields(self):
        with_id = 0
        for feature in self.features:
            props = feature["properties"]
            self.assertIsInstance(props["system_name"], str, props)
            self.assertTrue(props["system_name"].strip(), props)
            # The system ID may be null if not published, but when present it
            # must be "MO" and 7 digits.
            if props["pws_id"] is not None:
                self.assertRegex(props["pws_id"], r"^MO\d{7}$", props)
                with_id += 1
            # Population may be null if not published, never a negative number.
            population = props["population_served"]
            self.assertTrue(population is None or (isinstance(population, int) and population >= 0), props)
            self.assertIn(feature["geometry"]["type"], ("Polygon", "MultiPolygon"))
        # Every system has an ID today; if many vanished, the field was lost.
        self.assertGreater(with_id, 0.95 * len(self.features))

    def test_inside_box(self):
        for feature in self.features:
            geometry = feature["geometry"]
            polygons = [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]
            for lon, lat in (p for rings in polygons for ring in rings for p in ring):
                self.assertTrue(BOX_WEST <= lon <= BOX_EAST and BOX_SOUTH <= lat <= BOX_NORTH, (lon, lat))

    def test_no_column_went_blank(self):
        check_no_column_went_blank(self, service_areas.OUTPUT_FILE)

    def test_only_public_fields(self):
        for feature in self.features:
            self.assertEqual(set(feature["properties"]), {"system_name", "pws_id", "population_served"})
            for field in feature["properties"]:
                for word in FORBIDDEN_FIELD_WORDS:
                    # Whole-word match, so "system_name" is not caught by "fn" or "ln".
                    self.assertFalse(re.search(rf"(^|_){word}(_|$)", field), field)

    def test_date(self):
        # Refreshed every 90 days, plus 2 days of slack for a missed night.
        self.assertLessEqual(age_days(self.data), service_areas.REFRESH_DAYS + 2)
        data_date = self.data["metadata"].get("data_date")
        if data_date is not None:
            self.assertRegex(data_date, r"^\d{4}-\d{2}-\d{2}$")

    def test_file_size(self):
        self.assertLessEqual(file_bytes(service_areas.OUTPUT_FILE), MAX_FILE_BYTES)

    def test_cities_on_public_water(self):
        # Overlapping areas are allowed, so "at least one" area is the test.
        self.assertGreaterEqual(len(features_containing(*KANSAS_CITY, self.features)), 1)
        self.assertGreaterEqual(len(features_containing(*COLUMBIA, self.features)), 1)

    def test_known_district(self):
        found = features_containing(*NODAWAY_POINT, self.features)
        self.assertIn(NODAWAY_PWS_ID, [f["properties"]["pws_id"] for f in found])


if __name__ == "__main__":
    unittest.main()
