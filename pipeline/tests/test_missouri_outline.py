"""
Checks on the Missouri state outline. If any check fails, the nightly job
turns red and the new data is not saved, so the website keeps the last
good copy.

  count    - exactly one feature, the state
  fields   - only the name, "Missouri"; a polygon shape
  dates    - retrieved within the last year
  size     - small enough for a phone
  location - known places fall inside or outside it: Sugar Creek, Jefferson
             City, St. Louis and Kansas City, Missouri inside; Kansas City,
             Kansas, East St. Louis, Illinois and Fayetteville, Arkansas outside
  extent   - the outline's edges are where Missouri's are
  rule     - the shared in-Missouri test (pipeline/hub_tabs.py) on made-up
             and known points
"""

import unittest

from pipeline import hub_tabs
from pipeline.sources import missouri_outline
from pipeline.tests.helpers import age_days, load
from pipeline.tests.shape_checks import file_bytes, point_in_geometry

# (name, longitude, latitude)
INSIDE = [
    ("Sugar Creek", -94.43694, 39.13274),
    ("Jefferson City", -92.1735, 38.5767),
    ("St. Louis (Gateway Arch)", -90.1848, 38.6247),
    ("Kansas City, Missouri", -94.5786, 39.0997),
    ("Cape Girardeau", -89.5181, 37.3059),
    ("Bootheel, Caruthersville", -89.6551, 36.1931),
]
OUTSIDE = [
    ("Kansas City, Kansas", -94.6275, 39.1141),
    ("East St. Louis, Illinois", -90.1501, 38.6245),
    ("Fayetteville, Arkansas", -94.1574, 36.0822),
    ("Des Moines, Iowa", -93.6091, 41.6005),
    ("Overland Park, Kansas", -94.6708, 38.9822),
]


class TestMissouriOutline(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.data = load(missouri_outline.OUTPUT_FILE)
        cls.feature = cls.data["features"][0]

    def test_one_state(self):
        self.assertEqual(len(self.data["features"]), 1)
        self.assertEqual(self.data["metadata"]["record_count"], 1)

    def test_fields(self):
        self.assertEqual(self.feature["properties"], {"name": "Missouri"})
        self.assertIn(self.feature["geometry"]["type"], ("Polygon", "MultiPolygon"))

    def test_date(self):
        # Refreshed every 365 days, plus 2 days of slack for a missed night.
        self.assertLessEqual(age_days(self.data), missouri_outline.REFRESH_DAYS + 2)

    def test_size(self):
        # About 22 KB in December 2026 (about 1,050 outline points).
        self.assertLess(file_bytes(missouri_outline.OUTPUT_FILE), 500_000)
        points = missouri_outline.count_points(self.feature["geometry"])
        self.assertGreater(points, 300)

    def test_known_places(self):
        for name, lon, lat in INSIDE:
            self.assertTrue(point_in_geometry(lon, lat, self.feature["geometry"]), name)
        for name, lon, lat in OUTSIDE:
            self.assertFalse(point_in_geometry(lon, lat, self.feature["geometry"]), name)

    def test_extent(self):
        # Missouri reaches from about 95.77 to 89.10 degrees west and from
        # 36.00 (the Bootheel) to 40.61 degrees north.
        rings = hub_tabs.outline_rings(self.data["features"])
        lons = [point[0] for ring in rings for point in ring]
        lats = [point[1] for ring in rings for point in ring]
        self.assertAlmostEqual(min(lons), -95.77, delta=0.05)
        self.assertAlmostEqual(max(lons), -89.10, delta=0.05)
        self.assertAlmostEqual(min(lats), 36.00, delta=0.05)
        self.assertAlmostEqual(max(lats), 40.61, delta=0.05)


class TestInMissouriRule(unittest.TestCase):
    """The shared test behind in_missouri on gages, wells and lakes."""

    @classmethod
    def setUpClass(cls):
        cls.shapes = hub_tabs.load_missouri_shapes()
        cls.outline = load(missouri_outline.OUTPUT_FILE)["features"]

    def test_known_places(self):
        for name, lon, lat in INSIDE:
            self.assertTrue(hub_tabs.is_in_missouri(lon, lat, self.shapes), name)
        for name, lon, lat in OUTSIDE:
            self.assertFalse(hub_tabs.is_in_missouri(lon, lat, self.shapes), name)

    def test_known_gage_locations(self):
        # Where USGS puts these gages: Mississippi River at St. Louis and
        # Missouri River at Kansas City are in Missouri; Kansas River at
        # De Soto, Kansas is not.
        self.assertTrue(hub_tabs.is_in_missouri(-90.17978, 38.629, self.shapes))
        self.assertTrue(hub_tabs.is_in_missouri(-94.58814, 39.11172, self.shapes))
        self.assertFalse(hub_tabs.is_in_missouri(-94.96469, 38.98334, self.shapes))

    def test_miles_outside(self):
        # Inside: 0. Kansas River at De Soto is about 17 miles west of the line.
        self.assertEqual(hub_tabs.miles_outside_missouri(-92.1735, 38.5767, self.outline), 0.0)
        de_soto = hub_tabs.miles_outside_missouri(-94.96469, 38.98334, self.outline)
        self.assertTrue(15 < de_soto < 20, de_soto)
        # Pontiac, Illinois, the farthest gage in December 2026: about 150 miles.
        pontiac = hub_tabs.miles_outside_missouri(-88.636, 40.87783, self.outline)
        self.assertTrue(140 < pontiac < 160, pontiac)


if __name__ == "__main__":
    unittest.main()
