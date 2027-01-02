"""
Checks on the shared test for columns gone blank (helpers.py), on made-up
records: a check that never fails would protect nothing.
"""

import unittest
from unittest import mock

from pipeline.tests import helpers


def rows(filled, column="hazard", of=100, value="High"):
    """of records, filled of them with a value in the column and the rest blank."""
    return [{"id": n, column: value if n < filled else None} for n in range(of)]


class TestEmptierColumns(unittest.TestCase):

    def columns(self, now, before, own_minimum=None):
        """The names of the columns reported."""
        return [line.split(":")[0] for line in helpers.emptier_columns(now, before, own_minimum or {})]

    def test_a_blank_or_much_emptier_column_is_reported(self):
        self.assertEqual(self.columns(rows(0), rows(95)), ["hazard"])
        self.assertEqual(self.columns(rows(74), rows(95)), ["hazard"])
        # A column few records have: losing 8 points of 8 is losing it all.
        self.assertEqual(self.columns(rows(0), rows(8)), ["hazard"])

    def test_small_changes_pass(self):
        for now, before in ((95, 95), (75, 95), (100, 80), (5, 8), (0, 0)):
            self.assertEqual(self.columns(rows(now), rows(before)), [], (now, before))

    def test_zero_and_false_are_values(self):
        for value in (0, False):
            self.assertEqual(self.columns(rows(95, value=value), rows(95)), [])
        self.assertEqual(self.columns(rows(95, value=""), rows(95)), ["hazard"])

    def test_own_minimum(self):
        # A hard freeze: 45 of 98 flows are gone, which is expected.
        self.assertEqual(self.columns(rows(53), rows(98), {"hazard": 0.5}), [])
        self.assertEqual(self.columns(rows(49), rows(98), {"hazard": 0.5}), ["hazard"])

    def test_columns_in_one_file_only_are_left_alone(self):
        self.assertEqual(self.columns(rows(0, "new"), rows(95, "old")), [])

    def test_record_layouts(self):
        records = rows(1, of=2)
        for document in ({"features": [{"properties": r} for r in records]}, {"data": records},
                         {"data": {r["id"]: r for r in records}}, {"gages": {r["id"]: r for r in records}}):
            self.assertEqual(helpers.records_of(document), records)

    def test_skipped_without_an_earlier_file(self):
        self.assertIsNone(helpers.last_committed("no-such-file.json"))
        with mock.patch.object(helpers, "last_committed", return_value=None), \
                self.assertRaisesRegex(unittest.SkipTest, "no earlier dams.geojson"):
            helpers.check_no_column_went_blank(self, "dams.geojson")


if __name__ == "__main__":
    unittest.main()
