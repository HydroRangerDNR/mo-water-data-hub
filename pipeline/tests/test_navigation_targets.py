"""
Checks on the Missouri River navigation flow targets
(navigation_targets.json). If any check fails, this source keeps its last good
files.

  published - the published file is the hand-kept table, unchanged, with
              its checked time and metadata, and it passes every check. (When
              the table has a mistake, the last good file is kept and is not
              compared with it.)
  values    - the four locations and their full and minimum service flows
              as the 2018 Master Manual states them (Table VII-1, section
              7-03.2.1): each target is the service level (35,000 cfs full,
              29,000 cfs minimum) plus the location's fixed difference
              (-4,000 Sioux City and Omaha, +2,000 Nebraska City, +6,000
              Kansas City)
  citations - each has a title, revision, place in the document and an
              https address
  checker   - the checks catch each kind of mistake, tried on a made-up table
              (samples/navigation_targets.json)
  run list  - the source is on the list, so build_all runs it
"""

import copy
import unittest

from pipeline.reference_check import load_reference
from pipeline.sources import ALL_SOURCES, navigation_targets as source
from pipeline.tests.helpers import age_days, load, sample, skip_if_kept

# Master Manual Table VII-1: target minus service level at each location.
DIFFERENCE_FROM_SERVICE_LEVEL = {
    "Sioux City, Iowa": -4000,
    "Omaha, Nebraska": -4000,
    "Nebraska City, Nebraska": 2000,
    "Kansas City, Missouri": 6000,
}
EDITED = "the table was edited; publish it with: python -m pipeline.build_all navigation_targets"


class TestNavigationTargets(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.data = load(source.OUTPUT_FILE)

    def test_same_as_hand_kept_table(self):
        skip_if_kept(self, self.data)
        reference = load_reference(source.REFERENCE_FILE)
        # After an edit, first what is wrong with the table (if anything), then that it is not published yet.
        self.assertEqual(source.validate(reference), [])
        self.assertTrue(source.is_published(), EDITED)
        for key in ("as_of", "note", "service_levels_cfs", "targets", "season_at_mouth",
                    "citations", "not_verified"):
            self.assertEqual(self.data[key], reference[key], key)
        self.assertEqual(self.data["metadata"]["record_count"], 4)

    def test_checked_recently(self):
        self.assertLessEqual(age_days(self.data), source.REFRESH_DAYS + 2)

    def test_passes_every_check(self):
        self.assertEqual(source.validate(self.data), [])

    def test_values_follow_the_manual(self):
        levels = self.data["service_levels_cfs"]
        self.assertEqual((levels["full_service"], levels["minimum_service"]), (35000, 29000))
        for target in self.data["targets"]:
            difference = DIFFERENCE_FROM_SERVICE_LEVEL[target["location"]]
            self.assertEqual(target["full_service_cfs"], levels["full_service"] + difference)
            self.assertEqual(target["minimum_service_cfs"], levels["minimum_service"] + difference)

    def test_kansas_city(self):
        kansas_city = self.data["targets"][-1]
        self.assertEqual(kansas_city["location"], "Kansas City, Missouri")
        self.assertEqual((kansas_city["full_service_cfs"], kansas_city["minimum_service_cfs"]),
                         (41000, 35000))
        self.assertEqual((kansas_city["season_opening"], kansas_city["season_closing"]),
                         ("03-28", "11-27"))

    def test_citations(self):
        self.assertGreaterEqual(len(self.data["citations"]), 1)
        self.assertIn("Master Water Control Manual", self.data["citations"][0]["title"])
        self.assertIn("Table VII-1", self.data["citations"][0]["where"])

    def test_on_the_run_list(self):
        self.assertIn(source, ALL_SOURCES)


class TestChecker(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.good = sample("navigation_targets.json")

    def problems_after(self, change):
        """The problems found after applying change(table copy)."""
        document = copy.deepcopy(self.good)
        change(document)
        return source.validate(document)

    def test_good_table_passes(self):
        self.assertEqual(source.validate(self.good), [])

    def test_minimum_must_be_below_full(self):
        self.assertTrue(self.problems_after(lambda d: d["targets"][0].update(minimum_service_cfs=40000)))

    def test_flows_are_whole_numbers_or_null(self):
        self.assertTrue(self.problems_after(lambda d: d["targets"][0].update(full_service_cfs="31,000")))
        self.assertEqual(self.problems_after(lambda d: d["targets"][0].update(full_service_cfs=None)), [])

    def test_locations_and_dates(self):
        self.assertTrue(self.problems_after(lambda d: d["targets"].pop()))
        self.assertTrue(self.problems_after(lambda d: d["targets"][0].update(season_opening="March 23")))

    def test_citation_needs_https(self):
        self.assertTrue(self.problems_after(lambda d: d["citations"][0].update(url="ftp://example")))
        self.assertTrue(self.problems_after(lambda d: d.update(citations=[])))


if __name__ == "__main__":
    unittest.main()
