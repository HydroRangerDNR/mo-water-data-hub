"""
Checks on the dams file. If any check fails, this source keeps its last good
files.
"""

import unittest

from pipeline.common import DATA_DIR
from pipeline.sources import dams
from pipeline.tests.helpers import FORBIDDEN_FIELD_WORDS, age_days, check_no_column_went_blank, load

CONTRACT_FIELDS = {
    "nid", "name", "river", "purposes", "hazard", "height_ft",
    "normal_storage_acft", "max_storage_acft", "owner_type", "year",
}

# owner_type contains the word "owner" but holds only a category such as
# Private or Local Government; test_owner_type_is_a_category checks that.
ALLOWED_DESPITE_WORD = {"owner_type"}

OWNER_CATEGORIES = {"Federal", "State", "Local Government", "Public Utility", "Private", "Tribal Government", None}
HAZARD_CLASSES = {"Low", "Significant", "High", "Undetermined", None}

FIVE_MB = 5 * 1024 * 1024


class TestDams(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.data = load(dams.OUTPUT_FILE)
        cls.props = [f["properties"] for f in cls.data["features"]]

    def test_count(self):
        # About 5,400 dams in Missouri and 12,600 in the whole box around it
        # (December 2026). The inventory grows slowly.
        self.assertGreater(len(self.props), 10_000)
        self.assertLess(len(self.props), 16_000)
        self.assertEqual(self.data["metadata"]["record_count"], len(self.props))
        missouri = sum(1 for p in self.props if p["nid"].startswith("MO"))
        self.assertGreater(missouri, 4_500)

    def test_known_dams_present(self):
        by_id = {p["nid"]: p for p in self.props}
        self.assertIn("MO11999", by_id)
        self.assertEqual(by_id["MO11999"]["name"], "Lorelei Lake #2 Dam")
        self.assertIn("MO12001", by_id)

    def test_only_contract_fields(self):
        for p in self.props:
            self.assertEqual(set(p), CONTRACT_FIELDS)

    def test_no_column_went_blank(self):
        check_no_column_went_blank(self, dams.OUTPUT_FILE)

    def test_no_forbidden_field_names(self):
        for field in CONTRACT_FIELDS - ALLOWED_DESPITE_WORD:
            for word in FORBIDDEN_FIELD_WORDS:
                self.assertNotIn(word, field.lower(), f"field {field!r} looks like personal information")

    def test_owner_type_is_a_category(self):
        for p in self.props:
            self.assertIn(p["owner_type"], OWNER_CATEGORIES, p)

    def test_values(self):
        west, south, east, north = dams.AREA_BOX
        ids = set()
        for feature in self.data["features"]:
            p = feature["properties"]
            self.assertNotIn(p["nid"], ids, "the same dam appears twice")
            ids.add(p["nid"])
            lon, lat = feature["geometry"]["coordinates"]
            self.assertTrue(west <= lon <= east and south <= lat <= north, p)
            self.assertIn(p["hazard"], HAZARD_CLASSES, p)
            # Missing values are null; heights and maximum storage are never 0.
            self.assertTrue(p["height_ft"] is None or p["height_ft"] > 0, p)
            self.assertTrue(p["max_storage_acft"] is None or p["max_storage_acft"] > 0, p)
            self.assertTrue(p["normal_storage_acft"] is None or p["normal_storage_acft"] >= 0, p)
            self.assertTrue(p["year"] is None or 1700 <= p["year"] <= 2100, p)

    def test_file_size(self):
        self.assertLessEqual((DATA_DIR / dams.OUTPUT_FILE).stat().st_size, FIVE_MB)

    def test_date(self):
        # Refreshed every 30 days, plus 2 days of slack for missed nights.
        self.assertLess(age_days(self.data), dams.REFRESH_DAYS + 2)


if __name__ == "__main__":
    unittest.main()
