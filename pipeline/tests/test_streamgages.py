"""
Checks on the streamgage file. If any check fails, the nightly job turns red
and the new data is not saved, so the website keeps the last good copy.

  counts - about the right number of gages
  fields - each gage has exactly the contract's fields, with sensible values
  dates  - the flows are recent
  known gages - two Missouri River gages that must always be there
"""

import re
import unittest
from datetime import date, timedelta

from pipeline.common import DATA_DIR
from pipeline.sources import streamgages
from pipeline.tests.helpers import age_days, load
from pipeline.usgs_water_data import MISSOURI_AREA_BBOX, percentile_class

FIELDS = {"id", "name", "drainage_sqmi", "flow_cfs", "flow_date", "percentile",
          "percentile_class", "q7_10_cfs", "active"}


class TestStreamgages(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.data = load(streamgages.OUTPUT_FILE)
        cls.gages = {f["properties"]["id"]: f for f in cls.data["features"]}

    def test_count(self):
        # In December 2026 about 490 gages in the Missouri area reported flow.
        # Far fewer means a download failed; far more means the area or the
        # "reported in the last 30 days" filter broke.
        self.assertGreaterEqual(len(self.gages), 300)
        self.assertLessEqual(len(self.gages), 800)
        self.assertEqual(self.data["metadata"]["record_count"], len(self.gages))

    def test_only_contract_fields(self):
        for feature in self.data["features"]:
            self.assertEqual(set(feature["properties"]), FIELDS, feature["properties"]["id"])

    def test_fields(self):
        west, south, east, north = MISSOURI_AREA_BBOX
        for feature in self.data["features"]:
            p = feature["properties"]
            self.assertRegex(p["id"], r"^USGS-\d{8,15}$")
            self.assertTrue(p["name"], p)
            # Every listed gage has a flow; a missing flow would be null, never 0.
            self.assertIsInstance(p["flow_cfs"], (int, float), p)
            self.assertGreaterEqual(p["flow_cfs"], 0, p)
            date.fromisoformat(p["flow_date"])
            self.assertIsInstance(p["active"], bool, p)
            if p["drainage_sqmi"] is not None:
                self.assertGreater(p["drainage_sqmi"], 0, p)
            if p["q7_10_cfs"] is not None:
                self.assertGreaterEqual(p["q7_10_cfs"], 0, p)
            if p["percentile"] is None:
                self.assertIsNone(p["percentile_class"], p)
            else:
                self.assertIsInstance(p["percentile"], int, p)
                self.assertTrue(0 <= p["percentile"] <= 100, p)
                self.assertEqual(p["percentile_class"], percentile_class(p["percentile"]), p)
            lon, lat = feature["geometry"]["coordinates"]
            self.assertTrue(west <= lon <= east and south <= lat <= north, p)

    def test_most_gages_have_a_percentile(self):
        # USGS publishes day-of-year statistics for most long-running gages
        # (about 90% here). If few have one, the statistics download broke.
        with_pct = sum(1 for f in self.data["features"] if f["properties"]["percentile"] is not None)
        self.assertGreaterEqual(with_pct, len(self.gages) * 0.5)

    def test_dates(self):
        # Refreshed every night, plus 2 days of slack for a missed night.
        self.assertLess(age_days(self.data), streamgages.REFRESH_DAYS + 2)
        data_date = date.fromisoformat(self.data["metadata"]["data_date"])
        self.assertLessEqual(date.today() - data_date,
                             timedelta(days=streamgages.REFRESH_DAYS + 2))
        for feature in self.data["features"]:
            self.assertLessEqual(date.fromisoformat(feature["properties"]["flow_date"]),
                                 date.today() + timedelta(days=1))

    def test_known_gages(self):
        # Missouri River at Kansas City and at Napoleon must be listed with flows.
        for gage in streamgages.SANITY_GAGES:
            self.assertIn(gage, self.gages)
            self.assertIsNotNone(self.gages[gage]["properties"]["flow_cfs"])
            self.assertTrue(self.gages[gage]["properties"]["active"])

    def test_file_size(self):
        self.assertLess((DATA_DIR / streamgages.OUTPUT_FILE).stat().st_size, 5_000_000)


class TestSevenQTenReader(unittest.TestCase):
    """
    The 7Q10 reader is checked on a small made-up GageStats record, so a
    change in how it reads GageStats shows up even on a night when GageStats
    itself is not answering.
    """

    def test_preferred_7q10_is_chosen(self):
        station = {
            "code": "06893000",
            "statistics": [
                {"value": 9.5, "isPreferred": False, "yearsofRecord": 40,
                 "regressionType": {"code": "M7D10Y", "name": "7 Day 10 Year Low Flow"},
                 "unitType": {"abbreviation": "ft^3/s"}},
                {"value": 12.0, "isPreferred": True, "yearsofRecord": 30,
                 "regressionType": {"code": "M7D10Y", "name": "7 Day 10 Year Low Flow"},
                 "unitType": {"abbreviation": "ft^3/s"}},
                {"value": 300.0, "isPreferred": True, "yearsofRecord": 30,
                 "regressionType": {"code": "M7D2Y", "name": "7 Day 2 Year Low Flow"},
                 "unitType": {"abbreviation": "ft^3/s"}},
            ],
        }
        self.assertEqual(streamgages.seven_q_ten_from_station(station), 12)

    def test_no_7q10(self):
        self.assertIsNone(streamgages.seven_q_ten_from_station({"statistics": []}))
        self.assertIsNone(streamgages.seven_q_ten_from_station(None))


if __name__ == "__main__":
    unittest.main()
