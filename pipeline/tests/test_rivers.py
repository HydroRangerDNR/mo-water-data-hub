"""
Checks on the rivers file for the statewide map. If any check fails, the
nightly job turns red and the new data is not saved, so the website keeps
the last good copy.

  counts  - a sensible number of river lines, and the big rivers present
  fields  - only name and order; order a whole number, 5 or more except
            on the Missouri and Mississippi main stems
  shapes  - every line has at least two points, 4-decimal coordinates
  area    - every line reaches into Missouri or the 30-mile band around it
  dates   - retrieved within the refresh period
  size    - under 4 MB
  Sugar Creek - the Missouri River passes the Sugar Creek sample site
            (within half a mile) and Kansas City, with stream order 9
"""

import unittest

from analysis.geo import locate_on_line
from pipeline import hub_tabs
from pipeline.sources import rivers
from pipeline.tests.helpers import age_days, load
from pipeline.tests.shape_checks import file_bytes

# Sugar Creek, Missouri, on the Missouri River east of Kansas City.
SUGAR_CREEK_LAT = 39.13274
SUGAR_CREEK_LON = -94.43694
# USGS streamgage Missouri River at Kansas City.
KANSAS_CITY_GAGE_LAT = 39.11172
KANSAS_CITY_GAGE_LON = -94.58814

# Rivers any statewide map of Missouri should show.
EXPECTED_RIVERS = ("Missouri River", "Mississippi River", "Osage River", "Gasconade River",
                   "Meramec River", "Grand River", "Current River", "Black River",
                   "Salt River", "Chariton River", "James River", "White River")


def lines_of(feature):
    """The lines (lists of [lon, lat]) of a LineString or MultiLineString feature."""
    geometry = feature["geometry"]
    if geometry["type"] == "LineString":
        return [geometry["coordinates"]]
    return geometry["coordinates"]


def miles_from_river(lat, lon, features, name):
    """Distance in miles from a point to the nearest line of the named river."""
    return min(locate_on_line(lat, lon, line)[1]
               for feature in features if feature["properties"]["name"] == name
               for line in lines_of(feature))


class TestRivers(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.data = load(rivers.OUTPUT_FILE)
        cls.features = cls.data["features"]
        cls.names = {f["properties"]["name"] for f in cls.features}

    def test_counts(self):
        # About 690 joined river lines in December 2026 (order 5 and larger).
        # Far fewer means a broken download; far more means the order filter
        # or the joining broke.
        self.assertGreaterEqual(len(self.features), rivers.MIN_FEATURES)
        self.assertLessEqual(len(self.features), 3000)
        self.assertEqual(self.data["metadata"]["record_count"], len(self.features))

    def test_expected_rivers(self):
        for name in EXPECTED_RIVERS:
            self.assertIn(name, self.names)

    def test_fields(self):
        for feature in self.features:
            props = feature["properties"]
            self.assertEqual(set(props), {"name", "order"}, props)
            self.assertIsInstance(props["order"], int, props)
            self.assertLessEqual(props["order"], 12, props)
            if props["name"] not in rivers.MAIN_STEMS:
                self.assertGreaterEqual(props["order"], rivers.MIN_ORDER, props)
            if props["name"] is not None:
                # A real name: no blanks, no padding.
                self.assertEqual(props["name"], props["name"].strip(), props)
                self.assertTrue(props["name"], props)

    def test_shapes(self):
        for feature in self.features:
            self.assertIn(feature["geometry"]["type"], ("LineString", "MultiLineString"))
            for line in lines_of(feature):
                self.assertGreaterEqual(len(line), 2, feature["properties"])
                for lon, lat in line:
                    self.assertEqual(lon, round(lon, rivers.DECIMALS))
                    self.assertEqual(lat, round(lat, rivers.DECIMALS))

    def test_inside_the_area(self):
        # Every line was kept because it reaches into Missouri or the 30-mile
        # band. Checked with a box (Missouri's edges plus 30 miles, plus a
        # little for the 0.05-degree squares), which is quick and enough to
        # catch a broken filter.
        rings = hub_tabs.outline_rings(load(hub_tabs.MISSOURI_OUTLINE_FILE)["features"])
        lons = [p[0] for ring in rings for p in ring]
        lats = [p[1] for ring in rings for p in ring]
        west, east = min(lons) - 0.65, max(lons) + 0.65
        south, north = min(lats) - 0.5, max(lats) + 0.5
        for feature in self.features:
            points = [p for line in lines_of(feature) for p in line]
            reaches_in = any(west <= lon <= east and south <= lat <= north for lon, lat in points)
            self.assertTrue(reaches_in, feature["properties"])

    def test_date(self):
        self.assertLessEqual(age_days(self.data), rivers.REFRESH_DAYS + 2)

    def test_size(self):
        # About 0.45 MB in December 2026; the limit is 4 MB.
        self.assertLess(file_bytes(rivers.OUTPUT_FILE), rivers.MAX_FILE_BYTES)

    def test_missouri_river_at_sugar_creek(self):
        # The Sugar Creek sample site sits on the Missouri River.
        self.assertLess(miles_from_river(SUGAR_CREEK_LAT, SUGAR_CREEK_LON, self.features,
                                         "Missouri River"), 0.5)
        self.assertLess(miles_from_river(KANSAS_CITY_GAGE_LAT, KANSAS_CITY_GAGE_LON, self.features,
                                         "Missouri River"), 0.5)
        orders = {f["properties"]["order"] for f in self.features
                  if f["properties"]["name"] == "Missouri River"}
        self.assertIn(9, orders)

    def test_main_stems_are_joined(self):
        # Joining by river and order should leave each main stem in a few
        # long lines, not hundreds of short pieces, so a label can follow it.
        for name in rivers.MAIN_STEMS:
            pieces = sum(len(lines_of(f)) for f in self.features if f["properties"]["name"] == name)
            self.assertLessEqual(pieces, 10, name)


class TestRiverJoining(unittest.TestCase):
    """The joining and simplifying rules, on made-up pieces (no web requests)."""

    def piece(self, name, level_path, order, hydroseq, coords, divergence=0, kind="StreamRiver"):
        return {"type": "Feature",
                "properties": {"GNIS_NAME": name, "LevelPathI": level_path, "StreamOrde": order,
                               "Hydroseq": hydroseq, "Divergence": divergence, "FTYPE": kind},
                "geometry": {"type": "LineString", "coordinates": coords}}

    def test_pieces_join_upstream_to_downstream(self):
        # Given out of order, the pieces still join into one line (highest
        # Hydroseq first, as NHDPlus numbers them from upstream).
        pieces = [
            self.piece("Test River", 1, 6, 10, [[0.02, 0], [0.03, 0]]),
            self.piece("Test River", 1, 6, 30, [[0.0, 0], [0.01, 0]]),
            self.piece("Test River", 1, 6, 20, [[0.01, 0], [0.02, 0]]),
        ]
        [feature] = rivers.join_pieces(pieces)
        self.assertEqual(feature["properties"], {"name": "Test River", "order": 6})
        self.assertEqual(feature["geometry"]["type"], "LineString")
        # A straight line simplifies to its two ends.
        self.assertEqual(feature["geometry"]["coordinates"], [[0.0, 0], [0.03, 0]])

    def test_same_name_different_river_stays_apart(self):
        pieces = [
            self.piece("Turkey Creek", 1, 5, 10, [[0, 0], [0.01, 0]]),
            self.piece("Turkey Creek", 2, 5, 10, [[1, 1], [1.01, 1]]),
        ]
        self.assertEqual(len(rivers.join_pieces(pieces)), 2)

    def test_order_change_starts_a_new_line(self):
        pieces = [
            self.piece("Test River", 1, 5, 20, [[0, 0], [0.01, 0]]),
            self.piece("Test River", 1, 6, 10, [[0.01, 0], [0.02, 0]]),
        ]
        orders = sorted(f["properties"]["order"] for f in rivers.join_pieces(pieces))
        self.assertEqual(orders, [5, 6])

    def test_blank_name_is_null(self):
        [feature] = rivers.join_pieces([self.piece(" ", 1, 5, 10, [[0, 0], [0.01, 0]])])
        self.assertIsNone(feature["properties"]["name"])

    def test_side_channels_and_pipelines_left_out(self):
        near = lambda lon, lat: True  # everything is near Missouri in this check
        self.assertTrue(rivers.keep_piece(self.piece("A", 1, 5, 1, [[0, 0], [1, 1]]), near))
        side = self.piece("A", 1, 5, 1, [[0, 0], [1, 1]], divergence=rivers.MINOR_PATH)
        self.assertFalse(rivers.keep_piece(side, near))
        pipe = self.piece("A", 1, 5, 1, [[0, 0], [1, 1]], kind="Pipeline")
        self.assertFalse(rivers.keep_piece(pipe, near))
        far = lambda lon, lat: False
        self.assertFalse(rivers.keep_piece(self.piece("A", 1, 5, 1, [[0, 0], [1, 1]]), far))

    def test_simplify_keeps_bends(self):
        # With a tolerance of 0.001 degree, a bend 0.01 degree out is kept
        # and a wobble of 0.0001 degree is dropped.
        bend = [[0, 0], [0.5, 0.01], [1, 0]]
        self.assertEqual(rivers.simplify_line(bend, 0.001), bend)
        wobble = [[0, 0], [0.5, 0.0001], [1, 0]]
        self.assertEqual(rivers.simplify_line(wobble, 0.001), [[0, 0], [1, 0]])


if __name__ == "__main__":
    unittest.main()
