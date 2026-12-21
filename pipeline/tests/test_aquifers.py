"""
Checks on the principal aquifer file and the alluvium file. If any check
fails, the nightly job turns red and the new data is not saved, so the
website keeps the last good copy.

Checks:
  counts   - a sensible number of areas
  fields   - each area has the fields the site needs
  public   - no fields beyond the ones the site publishes
  dates    - the data was retrieved recently
  size     - each file is small enough for a web browser
  location - well-known places land in the aquifer and alluvium they should
"""

import unittest

from pipeline.sources import aquifers
from pipeline.tests.helpers import age_days, load
from pipeline.tests.shape_checks import MAX_FILE_BYTES, features_containing, file_bytes

# Places whose answer is well known, as (longitude, latitude).
SPRINGFIELD = (-93.292, 37.209)          # on the Ozark Plateaus aquifer system
SIKESTON = (-89.58, 36.88)               # Bootheel lowlands, on the alluvial aquifer
CHESTERFIELD_VALLEY = (-90.62, 38.665)   # Missouri River floodplain near St. Louis
KIRKSVILLE = (-92.58, 40.19)             # upland in north Missouri, no alluvium


def all_points(geometry):
    """Every [longitude, latitude] point in a Polygon or MultiPolygon."""
    polygons = [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]
    return [point for rings in polygons for ring in rings for point in ring]


class TestAquifers(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.aquifers = load(aquifers.AQUIFER_FILE)
        cls.alluvium = load(aquifers.ALLUVIUM_FILE)

    def test_counts(self):
        # 91 aquifer areas reach into the box around Missouri (December 2026).
        # The 2003 map does not change, so a count outside 70 to 120 means the
        # download or the trimming went wrong.
        self.assertGreaterEqual(len(self.aquifers["features"]), 70)
        self.assertLessEqual(len(self.aquifers["features"]), 120)
        # 832 alluvium areas statewide (December 2026). The map was last
        # published in 2014; 700 to 1,000 allows for a modest revision.
        self.assertGreaterEqual(len(self.alluvium["features"]), 700)
        self.assertLessEqual(len(self.alluvium["features"]), 1000)
        for document in (self.aquifers, self.alluvium):
            self.assertEqual(document["metadata"]["record_count"], len(document["features"]))

    def test_aquifer_fields(self):
        names = set()
        for feature in self.aquifers["features"]:
            props = feature["properties"]
            self.assertIsInstance(props["aquifer"], str, props)
            self.assertTrue(props["aquifer"].strip(), props)
            names.add(props["aquifer"])
            # Every named principal aquifer has a rock type; only the
            # "Other rocks" areas (no principal aquifer) may leave it empty.
            if props["aquifer"] != "Other rocks":
                self.assertTrue(props["rock_type"], props)
            self.assertIn(feature["geometry"]["type"], ("Polygon", "MultiPolygon"))
        # Missouri's three main aquifer areas must all be present.
        for expected in ("Ozark Plateaus aquifer system", "Mississippian aquifers",
                         "Mississippi River Valley alluvial aquifer"):
            self.assertIn(expected, names)

    def test_aquifers_inside_box(self):
        # Shapes are trimmed to Missouri plus about 30 miles.
        for feature in self.aquifers["features"]:
            for lon, lat in all_points(feature["geometry"]):
                self.assertTrue(aquifers.BOX_WEST <= lon <= aquifers.BOX_EAST, (lon, lat))
                self.assertTrue(aquifers.BOX_SOUTH <= lat <= aquifers.BOX_NORTH, (lon, lat))

    def test_alluvium_fields(self):
        for feature in self.alluvium["features"]:
            name = feature["properties"]["name"]
            # The source names no deposits today, so null is expected;
            # if a name appears later it must be real text.
            self.assertTrue(name is None or (isinstance(name, str) and name.strip()))
            self.assertIn(feature["geometry"]["type"], ("Polygon", "MultiPolygon"))

    def test_only_public_fields(self):
        for feature in self.aquifers["features"]:
            self.assertEqual(set(feature["properties"]), {"aquifer", "rock_type"})
        for feature in self.alluvium["features"]:
            self.assertEqual(set(feature["properties"]), {"name"})

    def test_dates(self):
        # Refreshed every 180 days, plus 2 days of slack for a missed night.
        limit = aquifers.REFRESH_DAYS + 2
        for document in (self.aquifers, self.alluvium):
            self.assertLessEqual(age_days(document), limit)
            data_date = document["metadata"].get("data_date")
            if data_date is not None:
                self.assertRegex(data_date, r"^\d{4}-\d{2}-\d{2}$")

    def test_file_sizes(self):
        self.assertLessEqual(file_bytes(aquifers.AQUIFER_FILE), MAX_FILE_BYTES)
        self.assertLessEqual(file_bytes(aquifers.ALLUVIUM_FILE), MAX_FILE_BYTES)

    def test_known_aquifers(self):
        found = features_containing(*SPRINGFIELD, self.aquifers["features"])
        self.assertEqual([f["properties"]["aquifer"] for f in found],
                         ["Ozark Plateaus aquifer system"])
        found = features_containing(*SIKESTON, self.aquifers["features"])
        self.assertEqual([f["properties"]["aquifer"] for f in found],
                         ["Mississippi River Valley alluvial aquifer"])

    def test_known_alluvium(self):
        self.assertTrue(features_containing(*CHESTERFIELD_VALLEY, self.alluvium["features"]))
        self.assertFalse(features_containing(*KIRKSVILLE, self.alluvium["features"]))


if __name__ == "__main__":
    unittest.main()
