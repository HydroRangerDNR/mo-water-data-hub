"""
Checks on the two watershed files (8-digit subbasins and 12-digit
subwatersheds). If any check fails, the nightly job turns red and the new
data is not saved, so the website keeps the last good copy.

Checks:
  counts   - a sensible number of watersheds
  fields   - each watershed has the fields the site needs, filled in
  public   - no fields beyond the ones the site publishes
  dates    - the data was retrieved recently
  size     - each file is small enough for a web browser
  location - a known place (Sugar Creek, near Kansas City) lands in the
             right subbasin
"""

import unittest

from pipeline.sources import watersheds
from pipeline.tests.helpers import age_days, load
from pipeline.tests.shape_checks import MAX_FILE_BYTES, features_containing, file_bytes

# Sugar Creek, Missouri, on the Missouri River east of Kansas City.
SUGAR_CREEK_LAT = 39.13274
SUGAR_CREEK_LON = -94.43694
SUGAR_CREEK_HUC8 = "10300101"   # Lower Missouri-Crooked


class TestWatersheds(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.huc8 = load(watersheds.HUC8_FILE)
        cls.huc12 = load(watersheds.HUC12_FILE)

    def test_counts(self):
        # 67 subbasins touch Missouri as of December 2026. Subbasin lines
        # almost never change, so anything outside 60 to 75 means a broken download.
        self.assertGreaterEqual(len(self.huc8["features"]), 60)
        self.assertLessEqual(len(self.huc8["features"]), 75)
        # 2,000 subwatersheds touch Missouri as of December 2026 (Missouri's
        # 69,700 square miles at roughly 35 square miles each, plus border units).
        # USGS edits shift this by a handful, so 1,800 to 2,200 is the safe range.
        self.assertGreaterEqual(len(self.huc12["features"]), 1800)
        self.assertLessEqual(len(self.huc12["features"]), 2200)
        # The metadata count must match what is in the file.
        self.assertEqual(self.huc8["metadata"]["record_count"], len(self.huc8["features"]))
        self.assertEqual(self.huc12["metadata"]["record_count"], len(self.huc12["features"]))

    def test_huc8_fields(self):
        for feature in self.huc8["features"]:
            props = feature["properties"]
            self.assertRegex(props["huc8"], r"^\d{8}$", props)
            self.assertTrue(props["name"], props)
            self.assertIsInstance(props["area_sqmi"], float, props)
            self.assertGreater(props["area_sqmi"], 0, props)
            self.assertIn(feature["geometry"]["type"], ("Polygon", "MultiPolygon"))

    def test_huc12_fields(self):
        subbasin_codes = {f["properties"]["huc8"] for f in self.huc8["features"]}
        for feature in self.huc12["features"]:
            props = feature["properties"]
            self.assertRegex(props["huc12"], r"^\d{12}$", props)
            self.assertTrue(props["name"], props)
            self.assertEqual(props["huc8"], props["huc12"][:8], props)
            # Every subwatershed's subbasin must be in the subbasin file.
            self.assertIn(props["huc8"], subbasin_codes, props)
            self.assertIn(feature["geometry"]["type"], ("Polygon", "MultiPolygon"))

    def test_no_duplicates(self):
        huc12_codes = [f["properties"]["huc12"] for f in self.huc12["features"]]
        self.assertEqual(len(huc12_codes), len(set(huc12_codes)))
        huc8_codes = [f["properties"]["huc8"] for f in self.huc8["features"]]
        self.assertEqual(len(huc8_codes), len(set(huc8_codes)))

    def test_only_public_fields(self):
        for feature in self.huc8["features"]:
            self.assertEqual(set(feature["properties"]), {"huc8", "name", "area_sqmi"})
        for feature in self.huc12["features"]:
            self.assertEqual(set(feature["properties"]), {"huc12", "name", "huc8"})

    def test_dates(self):
        # Refreshed every 90 days, plus 2 days of slack for a missed night.
        limit = watersheds.REFRESH_DAYS + 2
        for document in (self.huc8, self.huc12):
            self.assertLessEqual(age_days(document), limit)
            # The USGS load date, if given, must be a real YYYY-MM-DD date.
            data_date = document["metadata"].get("data_date")
            if data_date is not None:
                self.assertRegex(data_date, r"^\d{4}-\d{2}-\d{2}$")

    def test_file_sizes(self):
        self.assertLessEqual(file_bytes(watersheds.HUC8_FILE), MAX_FILE_BYTES)
        self.assertLessEqual(file_bytes(watersheds.HUC12_FILE), MAX_FILE_BYTES)

    def test_sugar_creek_subbasin(self):
        found = features_containing(SUGAR_CREEK_LON, SUGAR_CREEK_LAT, self.huc8["features"])
        codes = [f["properties"]["huc8"] for f in found]
        self.assertEqual(codes, [SUGAR_CREEK_HUC8])

    def test_sugar_creek_subwatershed(self):
        # The subwatershed under Sugar Creek must belong to the same subbasin.
        found = features_containing(SUGAR_CREEK_LON, SUGAR_CREEK_LAT, self.huc12["features"])
        self.assertEqual(len(found), 1)
        self.assertTrue(found[0]["properties"]["huc12"].startswith(SUGAR_CREEK_HUC8))


if __name__ == "__main__":
    unittest.main()
