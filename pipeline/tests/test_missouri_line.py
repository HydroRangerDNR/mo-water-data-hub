"""
Checks on the detailed Missouri state line (missouri_line.geojson). If any
check fails, the nightly job turns red and the new data is not saved, so
the website keeps the last good copy.

  count    - exactly one feature
  fields   - the four properties the data contract lists, a MultiLineString
             whose lines close on themselves, offset_degrees recorded
  dates    - retrieved within the last year; vintage stated
  size     - under 1.5 MB, and far more detailed than the display outline
  agreement - every point of the detailed line lies within about 160 m of
             the simplified display outline (they trace the same line)
  distances - measured distances to the line are right at known places
  nightly  - the source is in the nightly list, so build_all runs it
"""

import unittest

from analysis.geo import locate_on_line
from pipeline import hub_tabs
from pipeline.sources import ALL_SOURCES, missouri_line, missouri_outline
from pipeline.tests.helpers import age_days, load
from pipeline.tests.shape_checks import file_bytes


def miles_to_line(lon, lat, lines):
    """Distance in miles from a point to the nearest of the state line's lines."""
    return min(locate_on_line(lat, lon, line)[1] for line in lines)


class TestMissouriLine(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.data = load(missouri_line.OUTPUT_FILE)
        cls.feature = cls.data["features"][0]
        cls.lines = cls.feature["geometry"]["coordinates"]

    def test_one_feature(self):
        self.assertEqual(len(self.data["features"]), 1)
        self.assertEqual(self.data["metadata"]["record_count"], 1)

    def test_fields(self):
        props = self.feature["properties"]
        self.assertEqual(set(props), {"source", "vintage", "retrieved", "offset_degrees"})
        self.assertIn("Census", props["source"])
        self.assertEqual(props["retrieved"], self.data["metadata"]["retrieved_utc"])
        self.assertEqual(props["offset_degrees"], self.data["offset_degrees"])
        self.assertIn(props["offset_degrees"], (0.0001, 0.0002, 0.0005, 0.001))

    def test_shape(self):
        self.assertEqual(self.feature["geometry"]["type"], "MultiLineString")
        self.assertGreaterEqual(len(self.lines), 1)
        for line in self.lines:
            self.assertEqual(line[0], line[-1], "each piece of the state line closes on itself")

    def test_dates(self):
        self.assertLessEqual(age_days(self.data), missouri_line.REFRESH_DAYS + 2)
        # The Census vintage is a date such as "January 1, 2026".
        self.assertRegex(self.feature["properties"]["vintage"] or "", r"^[A-Z][a-z]+ \d{1,2}, \d{4}$")
        self.assertRegex(self.data["metadata"].get("data_date") or "", r"^\d{4}-\d{2}-\d{2}$")

    def test_size_and_detail(self):
        # About 0.09 MB and 4,000 points in December 2026; the display
        # outline has about 1,050.
        self.assertLess(file_bytes(missouri_line.OUTPUT_FILE), missouri_line.MAX_BYTES)
        points = sum(len(line) for line in self.lines)
        outline_points = missouri_outline.count_points(
            load(missouri_outline.OUTPUT_FILE)["features"][0]["geometry"])
        self.assertGreater(points, 2_000)
        self.assertGreater(points, 2 * outline_points)

    def test_extent(self):
        # Missouri reaches from about 95.77 to 89.10 degrees west and from
        # 36.00 (the Bootheel) to 40.61 degrees north.
        lons = [p[0] for line in self.lines for p in line]
        lats = [p[1] for line in self.lines for p in line]
        self.assertAlmostEqual(min(lons), -95.77, delta=0.02)
        self.assertAlmostEqual(max(lons), -89.10, delta=0.02)
        self.assertAlmostEqual(min(lats), 36.00, delta=0.02)
        self.assertAlmostEqual(max(lats), 40.61, delta=0.02)

    def test_agrees_with_display_outline(self):
        # The display outline is simplified to about 100 m, so every
        # detailed point should be within about 0.1 mile (160 m) of it.
        rings = hub_tabs.outline_rings(load(missouri_outline.OUTPUT_FILE)["features"])
        for lon, lat in [p for line in self.lines for p in line][::25]:
            away = min(locate_on_line(lat, lon, ring)[1] for ring in rings)
            self.assertLess(away, 0.1, (lon, lat))

    def test_known_distances(self):
        # The Kansas state line runs along State Line Road in Kansas City
        # (about 94.607 degrees west): a point 0.01 degree east of it, at
        # 39.0 degrees north, is about half a mile from the line.
        self.assertAlmostEqual(miles_to_line(-94.5975, 39.0, self.lines), 0.55, delta=0.05)
        # Jefferson City is far from every edge of the state (about 85 miles).
        self.assertTrue(75 < miles_to_line(-92.1735, 38.5767, self.lines) < 95)
        # The Sugar Creek test site is about 8 miles from the Kansas line.
        self.assertAlmostEqual(miles_to_line(-94.43694, 39.13274, self.lines), 8.2, delta=0.3)

    def test_in_nightly_list(self):
        self.assertIn(missouri_line, ALL_SOURCES)
        self.assertEqual(missouri_line.CHECK_FILE, "missouri_line.geojson")


if __name__ == "__main__":
    unittest.main()
