"""
Checks on the county file. If any check fails, the nightly job turns red
and the new data is not saved, so the website keeps the last good copy.

Three kinds of checks, as the build plan requires:
  counts - the right number of records
  fields - each record has the fields the site needs, filled in
  dates  - the data was retrieved recently
"""

import json
import unittest
from datetime import datetime, timedelta, timezone

from pipeline.common import DATA_DIR

COUNTY_FILE = DATA_DIR / "missouri_counties.geojson"


class TestCensusCounties(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        with open(COUNTY_FILE, encoding="utf-8") as f:
            cls.data = json.load(f)

    def test_count(self):
        # 114 counties plus the independent City of St. Louis.
        self.assertEqual(len(self.data["features"]), 115)

    def test_fields(self):
        for feature in self.data["features"]:
            props = feature["properties"]
            self.assertTrue(props["geoid"].startswith("29"), props)
            self.assertEqual(len(props["geoid"]), 5, props)
            self.assertTrue(props["name"], props)
            self.assertIn(feature["geometry"]["type"], ("Polygon", "MultiPolygon"))

    def test_only_public_fields(self):
        # The file must carry only the two fields we chose, nothing extra.
        for feature in self.data["features"]:
            self.assertEqual(set(feature["properties"]), {"geoid", "name"})

    def test_date(self):
        retrieved = datetime.strptime(
            self.data["metadata"]["retrieved_utc"], "%Y-%m-%dT%H:%M:%SZ"
        ).replace(tzinfo=timezone.utc)
        # Refreshed every 30 days, plus 2 days of slack for a missed night.
        self.assertLess(datetime.now(timezone.utc) - retrieved, timedelta(days=32))


if __name__ == "__main__":
    unittest.main()
