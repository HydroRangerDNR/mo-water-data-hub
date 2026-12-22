"""
Checks on the detailed county outlines (missouri_counties_detailed.geojson).
If any check fails, the nightly job turns red and the new data is not saved,
so the website keeps the last good copy.

  counts   - 115 areas: 114 counties and the City of St. Louis
  fields   - only name and geoid, the same names and codes as the display
             layer (missouri_counties.geojson); offset_degrees recorded
  dates    - retrieved within the refresh period; vintage stated
  size     - under 4 MB and far more detailed than the display layer
  location - the two test sites and other known places fall in the right
             county; places outside Missouri fall in none
  edges    - the counties' outer edges follow the detailed state line
  nightly  - the source is in the nightly list, so build_all runs it
"""

import unittest

from analysis.geo import locate_on_line
from pipeline.sources import ALL_SOURCES, counties_detailed, missouri_line
from pipeline.tests.helpers import age_days, load
from pipeline.tests.shape_checks import features_containing, file_bytes
from pipeline.tigerweb import count_points

# (place, longitude, latitude, county name)
KNOWN_PLACES = [
    ("Sugar Creek test site", -94.43694, 39.13274, "Jackson County"),
    # The second test site sits just north of the Missouri River, which is
    # the Clay-Jackson county line there: it is in Clay County.
    ("Second test site (north bank of the Missouri River)", -94.4653, 39.1269, "Clay County"),
    ("Jefferson City", -92.1735, 38.5767, "Cole County"),
    ("Gateway Arch, St. Louis", -90.1848, 38.6247, "St. Louis city"),
    ("Clayton", -90.3237, 38.6426, "St. Louis County"),
    ("Springfield", -93.2923, 37.2090, "Greene County"),
    ("Cape Girardeau", -89.5181, 37.3059, "Cape Girardeau County"),
]
OUTSIDE = [
    ("Kansas City, Kansas", -94.6275, 39.1141),
    ("East St. Louis, Illinois", -90.1501, 38.6245),
]


class TestCountiesDetailed(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.data = load(counties_detailed.OUTPUT_FILE)
        cls.features = cls.data["features"]

    def test_count(self):
        self.assertEqual(len(self.features), 115)
        self.assertEqual(self.data["metadata"]["record_count"], 115)

    def test_fields_match_display_layer(self):
        display = {f["properties"]["geoid"]: f["properties"]["name"]
                   for f in load("missouri_counties.geojson")["features"]}
        for feature in self.features:
            props = feature["properties"]
            self.assertEqual(set(props), {"name", "geoid"})
            self.assertEqual(display.get(props["geoid"]), props["name"], props)
            self.assertIn(feature["geometry"]["type"], ("Polygon", "MultiPolygon"))
        self.assertEqual(len({f["properties"]["geoid"] for f in self.features}), 115)

    def test_offset_and_vintage(self):
        self.assertIn(self.data["offset_degrees"], (0.0001, 0.0002, 0.0005, 0.001))
        self.assertRegex(self.data["vintage"] or "", r"^[A-Z][a-z]+ \d{1,2}, \d{4}$")

    def test_date(self):
        self.assertLessEqual(age_days(self.data), counties_detailed.REFRESH_DAYS + 2)

    def test_size_and_detail(self):
        # About 0.64 MB and 27,500 points in December 2026; the display
        # layer has about 5,000.
        self.assertLess(file_bytes(counties_detailed.OUTPUT_FILE), counties_detailed.MAX_BYTES)
        detailed = sum(count_points(f["geometry"]) for f in self.features)
        display = sum(count_points(f["geometry"]) for f in load("missouri_counties.geojson")["features"])
        self.assertGreater(detailed, 15_000)
        self.assertGreater(detailed, 2 * display)

    def test_known_places(self):
        for place, lon, lat, county in KNOWN_PLACES:
            names = [f["properties"]["name"] for f in features_containing(lon, lat, self.features)]
            self.assertEqual(names, [county], place)
        for place, lon, lat in OUTSIDE:
            self.assertEqual(features_containing(lon, lat, self.features), [], place)

    def test_outer_edges_follow_state_line(self):
        # Points on the detailed state line lie on (or within about 20 m
        # of) some county's outline, since the counties fill the state.
        state_line = load(missouri_line.OUTPUT_FILE)["features"][0]["geometry"]["coordinates"]
        rings = []
        for feature in self.features:
            geometry = feature["geometry"]
            polygons = [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]
            for polygon in polygons:
                for ring in polygon:
                    xs, ys = [p[0] for p in ring], [p[1] for p in ring]
                    rings.append(((min(xs), min(ys), max(xs), max(ys)), ring))
        for lon, lat in [p for line in state_line for p in line][::160]:
            # Only rings whose box comes within about 1 km of the point can be close.
            nearby = [ring for (west, south, east, north), ring in rings
                      if west - 0.01 <= lon <= east + 0.01 and south - 0.01 <= lat <= north + 0.01]
            away = min((locate_on_line(lat, lon, ring)[1] for ring in nearby), default=99)
            self.assertLess(away, 0.0125, (lon, lat))  # 0.0125 mile is about 20 m

    def test_in_nightly_list(self):
        self.assertIn(counties_detailed, ALL_SOURCES)


if __name__ == "__main__":
    unittest.main()
