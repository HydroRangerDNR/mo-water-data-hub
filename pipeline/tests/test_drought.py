"""
Checks on the two drought files. If any check fails, the nightly job turns
red and the new data is not saved, so the website keeps the last good copy.

  counts - all 115 Missouri counties; at most one area per drought level
  fields - exactly the contract's fields, percents that add up
  dates  - the map is this week's or last week's
  agreement - the map and the county table describe the same week, and a
              county with no drought at all is outside every drought area
"""

import unittest
from datetime import date, timedelta

from pipeline.common import DATA_DIR
from pipeline.sources import drought
from pipeline.tests.helpers import age_days, load

COUNTY_FIELDS = {"none", "d0", "d1", "d2", "d3", "d4", "map_date"}

# The Drought Monitor is weekly (map dated Tuesday, released Thursday), so a
# map can be up to 9 days old just before the next release; 10 allows a
# short delay.
MAX_MAP_AGE_DAYS = 10


class TestDroughtByCounty(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.data = load(drought.COUNTY_FILE)
        cls.counties = cls.data["data"]

    def test_count(self):
        # 114 counties plus the independent City of St. Louis.
        self.assertEqual(len(self.counties), 115)
        self.assertEqual(self.data["metadata"]["record_count"], 115)

    def test_fields(self):
        for geoid, row in self.counties.items():
            self.assertRegex(geoid, r"^29\d{3}$")
            self.assertEqual(set(row), COUNTY_FIELDS, geoid)
            for level in ("none", "d0", "d1", "d2", "d3", "d4"):
                self.assertIsInstance(row[level], (int, float), geoid)
                self.assertTrue(0 <= row[level] <= 100, (geoid, row))
            # Cumulative: each level includes the worse ones, so they never rise.
            self.assertTrue(row["d0"] >= row["d1"] >= row["d2"] >= row["d3"] >= row["d4"],
                            (geoid, row))
            self.assertAlmostEqual(row["none"] + row["d0"], 100, delta=0.1, msg=geoid)
            self.assertEqual(row["map_date"], self.data["metadata"]["data_date"])

    def test_dates(self):
        self.assertLess(age_days(self.data), drought.REFRESH_DAYS + 2)
        map_date = date.fromisoformat(self.data["metadata"]["data_date"])
        self.assertLessEqual(date.today() - map_date, timedelta(days=MAX_MAP_AGE_DAYS))
        # Drought Monitor maps are always dated on a Tuesday.
        self.assertEqual(map_date.weekday(), 1)


class TestDroughtMap(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.data = load(drought.MAP_FILE)
        cls.table = load(drought.COUNTY_FILE)

    def test_levels(self):
        levels = [f["properties"]["dm"] for f in self.data["features"]]
        # At most one area per level, D0 to D4; none at all only if no drought nearby.
        self.assertEqual(len(levels), len(set(levels)))
        self.assertTrue(set(levels) <= {0, 1, 2, 3, 4}, levels)
        for feature in self.data["features"]:
            self.assertEqual(set(feature["properties"]), {"dm"})
            self.assertEqual(feature["geometry"]["type"], "MultiPolygon")

    def test_inside_the_area(self):
        west, south, east, north = drought.CLIP_BOX
        for feature in self.data["features"]:
            for polygon in feature["geometry"]["coordinates"]:
                for ring in polygon:
                    self.assertGreaterEqual(len(ring), 4)
                    self.assertEqual(ring[0], ring[-1])
                    for lon, lat in ring:
                        self.assertTrue(west - 1e-6 <= lon <= east + 1e-6
                                        and south - 1e-6 <= lat <= north + 1e-6)

    def test_same_week_as_table(self):
        self.assertEqual(self.data["metadata"]["data_date"], self.table["metadata"]["data_date"])
        self.assertLess(age_days(self.data), drought.REFRESH_DAYS + 2)

    def test_map_agrees_with_table(self):
        # A county entirely free of drought should sit outside every drought
        # area, and a county entirely in drought inside one. Checked at a
        # middle point of each county, if the county file is there.
        counties_path = DATA_DIR / "missouri_counties.geojson"
        if not counties_path.exists():
            self.skipTest("county outlines not built yet")
        counties = load("missouri_counties.geojson")
        areas = [f["geometry"]["coordinates"] for f in self.data["features"]]
        for county in counties["features"]:
            row = self.table["data"][county["properties"]["geoid"]]
            x, y = middle_point(county["geometry"])
            in_drought_area = any(inside_polygons(x, y, polygons) for polygons in areas)
            if row["none"] == 100:
                self.assertFalse(in_drought_area, county["properties"]["name"])
            if row["d0"] == 100:
                self.assertTrue(in_drought_area, county["properties"]["name"])

    def test_file_size(self):
        self.assertLess((DATA_DIR / drought.MAP_FILE).stat().st_size, 5_000_000)


def middle_point(geometry):
    """The average of the outline points of a county's largest part."""
    parts = ([geometry["coordinates"]] if geometry["type"] == "Polygon"
             else geometry["coordinates"])
    outline = max((part[0] for part in parts), key=len)
    return (sum(p[0] for p in outline) / len(outline),
            sum(p[1] for p in outline) / len(outline))


def inside_polygons(x, y, polygons):
    """True if (x, y) is inside any polygon (inside its outline, outside its holes)."""
    return any(inside_ring(x, y, polygon[0])
               and not any(inside_ring(x, y, hole) for hole in polygon[1:])
               for polygon in polygons)


def inside_ring(x, y, ring):
    """Even-odd test: count how many outline edges a line going east crosses."""
    inside = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
            inside = not inside
    return inside


if __name__ == "__main__":
    unittest.main()
