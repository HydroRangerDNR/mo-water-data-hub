"""
Checks on the public water systems by county file. If any check fails, the
nightly job turns red and the new data is not saved, so the website keeps
the last good copy.
"""

import unittest

from pipeline.common import DATA_DIR
from pipeline.sources import pws_by_county
from pipeline.tests.helpers import FORBIDDEN_FIELD_WORDS, age_days, load

CONTRACT_FIELDS = {"systems", "community_systems", "population_served"}

# The independent City of St. Louis.
ST_LOUIS_CITY = "29510"


class TestPwsByCounty(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.doc = load(pws_by_county.OUTPUT_FILE)
        cls.data = cls.doc["data"]

    def test_count(self):
        # Every one of Missouri's 115 counties (114 plus St. Louis city) had
        # at least one active public water system in December 2026.
        self.assertGreaterEqual(len(self.data), 110)
        self.assertLessEqual(len(self.data), 115)
        # About 2,800 active systems statewide (December 2026).
        systems = self.doc["metadata"]["record_count"]
        self.assertGreater(systems, 2_000)
        self.assertLess(systems, 4_000)

    def test_only_contract_fields(self):
        for geoid, entry in self.data.items():
            self.assertTrue(geoid.startswith("29") and len(geoid) == 5, geoid)
            self.assertEqual(set(entry), CONTRACT_FIELDS)

    def test_no_forbidden_field_names(self):
        for field in CONTRACT_FIELDS:
            for word in FORBIDDEN_FIELD_WORDS:
                self.assertNotIn(word, field.lower(), f"field {field!r} looks like personal information")

    def test_values(self):
        for geoid, entry in self.data.items():
            self.assertGreaterEqual(entry["systems"], 1, geoid)
            self.assertLessEqual(entry["community_systems"], entry["systems"], geoid)
            population = entry["population_served"]
            self.assertTrue(population is None or population >= 0, geoid)

    def test_known_county(self):
        # St. Louis city is served by its own large community system.
        city = self.data[ST_LOUIS_CITY]
        self.assertGreaterEqual(city["community_systems"], 1)
        self.assertGreater(city["population_served"], 200_000)

    def test_counts_only(self):
        # The file holds counts and population only: every value a whole number.
        for entry in self.data.values():
            for value in entry.values():
                self.assertTrue(value is None or isinstance(value, int))

    def test_file_size(self):
        self.assertLessEqual((DATA_DIR / pws_by_county.OUTPUT_FILE).stat().st_size, 5 * 1024 * 1024)

    def test_date(self):
        # Refreshed every 30 days, plus 2 days of slack for missed nights.
        self.assertLess(age_days(self.doc), pws_by_county.REFRESH_DAYS + 2)


if __name__ == "__main__":
    unittest.main()
