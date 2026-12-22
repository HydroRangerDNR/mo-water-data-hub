"""
Checks on the two drought files. If any check fails, the nightly job turns
red and the new data is not saved, so the website keeps the last good copy.

  counts - all 115 Missouri counties; at most one area per drought level
  fields - exactly the contract's fields, percents that add up
  dates  - the map is this week's or last week's
  agreement - the map and the county table describe the same week, and a
              county with no drought at all is outside every drought area
  Drought tab - each level alone adds up to 100, the largest level and the
              changes follow from the numbers, and the Missouri weekly file
              covers about two years
  headlines - "main drought category (D0 to D4)" wording, dates written
              "Dec 15, 2026", changes to 1 decimal and never -0.0
"""

import math
import re
import unittest
from datetime import date, timedelta

from pipeline.common import DATA_DIR
from pipeline.hub_tabs import sentence_date
from pipeline.sources import drought
from pipeline.tests.helpers import age_days, load

COUNTY_FIELDS = {"none", "d0", "d1", "d2", "d3", "d4", "map_date",
                 # Added for the hub's Drought tab.
                 "county_name", "climate_division",
                 "cat_none", "cat_d0", "cat_d1", "cat_d2", "cat_d3", "cat_d4",
                 "d1_d4_pct", "dm_class", "dm_label", "change_4wk", "change_12wk",
                 "trend_4wk", "headline"}
CATEGORIES = ("cat_none", "cat_d0", "cat_d1", "cat_d2", "cat_d3", "cat_d4")
LEVELS = ("none", "d0", "d1", "d2", "d3", "d4")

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


class TestDroughtTabFields(unittest.TestCase):
    """The per-county fields added for the hub's Drought tab."""

    @classmethod
    def setUpClass(cls):
        cls.data = load(drought.COUNTY_FILE)
        cls.counties = cls.data["data"]

    def test_each_level_alone(self):
        for geoid, row in self.counties.items():
            for key in CATEGORIES:
                self.assertIsInstance(row[key], (int, float), geoid)
                self.assertTrue(0 <= row[key] <= 100, (geoid, row))
            # Each level alone: the six shares cover the whole county once.
            self.assertAlmostEqual(sum(row[key] for key in CATEGORIES), 100, delta=0.5, msg=geoid)
            d1_d4 = row["cat_d1"] + row["cat_d2"] + row["cat_d3"] + row["cat_d4"]
            self.assertAlmostEqual(row["d1_d4_pct"], d1_d4, delta=0.05, msg=geoid)
            # The same week's cumulative D1-or-worse share says the same.
            self.assertAlmostEqual(row["d1_d4_pct"], row["d1"], delta=0.5, msg=geoid)

    def test_largest_level(self):
        for geoid, row in self.counties.items():
            self.assertIn(row["dm_class"], range(-1, 5), geoid)
            self.assertEqual(row["dm_label"], drought.DM_LABELS[row["dm_class"]], geoid)
            shares = [row["cat_d0"], row["cat_d1"], row["cat_d2"], row["cat_d3"], row["cat_d4"]]
            if row["dm_class"] == -1:
                self.assertEqual(max(shares), 0, geoid)
            else:
                # Largest share among D0 to D4; nothing worse has as much.
                largest = shares[row["dm_class"]]
                self.assertEqual(largest, max(shares), geoid)
                self.assertTrue(all(share < largest for share in shares[row["dm_class"] + 1:]), geoid)

    def test_changes_and_labels(self):
        divisions = set(drought.CLIMATE_DIVISION_NAMES.values())
        for geoid, row in self.counties.items():
            self.assertTrue(row["county_name"], geoid)
            self.assertTrue(row["headline"] and row["headline"].startswith(row["county_name"]), geoid)
            if row["climate_division"] is not None:
                match = re.fullmatch(r"(.+) \(([1-6])\)", row["climate_division"])
                self.assertIsNotNone(match, geoid)
                self.assertIn(match.group(1), divisions, geoid)
            for key in ("change_4wk", "change_12wk"):
                if row[key] is not None:
                    self.assertTrue(-100.01 <= row[key] <= 100.01, (geoid, row))
            if row["change_4wk"] is None:
                self.assertIsNone(row["trend_4wk"], geoid)
            else:
                expected = ("Worse" if row["change_4wk"] > drought.TREND_POINTS
                            else "Better" if row["change_4wk"] < -drought.TREND_POINTS
                            else "No change")
                self.assertEqual(row["trend_4wk"], expected, geoid)

    def test_changes_are_tidy(self):
        # 1 decimal, and a change that rounds to nothing is 0.0, never -0.0.
        for geoid, row in self.counties.items():
            for key in ("change_4wk", "change_12wk"):
                value = row[key]
                if value is None:
                    continue
                self.assertEqual(value, round(value, 1), (geoid, key, value))
                if value == 0:
                    self.assertEqual(math.copysign(1, value), 1, (geoid, key, "-0.0"))
        # Made-up numbers: a tiny fall rounds to 0.0, not -0.0.
        tiny_fall = drought.change_since(10.0, 10.04)
        self.assertEqual(tiny_fall, 0.0)
        self.assertEqual(math.copysign(1, tiny_fall), 1)
        self.assertEqual(drought.change_since(30.12, 38.64), -8.5)
        self.assertIsNone(drought.change_since(5.0, None))

    def test_headlines(self):
        map_date = self.data["metadata"]["data_date"]
        for geoid, row in self.counties.items():
            headline = row["headline"]
            # Dates in sentences are written the way the site shows them.
            self.assertIn(sentence_date(map_date), headline, geoid)
            self.assertIsNone(re.search(r"\d{4}-\d{2}-\d{2}", headline), headline)
            self.assertNotIn("largest category", headline, geoid)
            if row["dm_class"] >= 0:
                self.assertIn(f"main drought category (D0 to D4) is {row['dm_label']}", headline, geoid)
                main_share = row["cat_d" + str(row["dm_class"])]
                self.assertIn(f"covering {main_share:.1f}% of the county", headline, geoid)
                self.assertIn(f"{row['cat_none']:.1f}% has no drought", headline, geoid)

    def test_coverage(self):
        # NOAA's county list and the earlier maps were there in December 2026.
        for key in ("climate_division", "change_4wk", "change_12wk"):
            filled = sum(1 for row in self.counties.values() if row[key] is not None)
            self.assertGreaterEqual(filled, 110, key)

    def test_largest_level_rule(self):
        # Made-up shares, so the rule is checked whatever this week's map shows.
        none = {"none": 100, "d0": 0, "d1": 0, "d2": 0, "d3": 0, "d4": 0}
        self.assertEqual(drought.largest_level(none), -1)
        tie = {"none": 20, "d0": 40, "d1": 0, "d2": 40, "d3": 0, "d4": 0}
        self.assertEqual(drought.largest_level(tie), 2)  # a tie goes to the worse level
        mostly_dry = {"none": 10, "d0": 50, "d1": 30, "d2": 10, "d3": 0, "d4": 0}
        self.assertEqual(drought.largest_level(mostly_dry), 0)


class TestDroughtState(unittest.TestCase):
    """drought_state.json: Missouri's weekly shares for about two years."""

    @classmethod
    def setUpClass(cls):
        cls.data = load(drought.STATE_FILE)
        cls.weeks = cls.data["data"]
        cls.table = load(drought.COUNTY_FILE)

    def test_weeks(self):
        self.assertGreaterEqual(len(self.weeks), 90)
        self.assertLessEqual(len(self.weeks), drought.STATE_WEEKS)
        self.assertEqual(self.data["metadata"]["record_count"], len(self.weeks))
        days = [date.fromisoformat(week["map_date"]) for week in self.weeks]
        self.assertEqual(days, sorted(set(days)))  # oldest first, one entry per map
        for day in days:
            self.assertEqual(day.weekday(), 1)  # maps are dated Tuesdays

    def test_fields(self):
        for week in self.weeks:
            self.assertEqual(set(week), {"map_date", *LEVELS}, week)
            for key in LEVELS:
                self.assertIsInstance(week[key], (int, float), week)
                self.assertTrue(0 <= week[key] <= 100, week)
            self.assertAlmostEqual(sum(week[key] for key in LEVELS), 100, delta=0.5, msg=week)

    def test_same_week_as_table(self):
        self.assertEqual(self.data["metadata"]["data_date"], self.table["metadata"]["data_date"])
        self.assertEqual(self.weeks[-1]["map_date"], self.table["metadata"]["data_date"])
        self.assertLess(age_days(self.data), drought.REFRESH_DAYS + 2)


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
