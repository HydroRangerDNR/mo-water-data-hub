"""
Checks on the Corps of Engineers reservoir file. If any check fails, the
nightly job turns red and the new data is not saved, so the website keeps
the last good copy.

  counts - every lake on the list is in the file, most with values
  fields - exactly the contract's fields, with sensible values
  dates  - the values are recent
  known lake - Gavins Point Dam, with its release
"""

import unittest
from datetime import date, timedelta

from pipeline.common import DATA_DIR
from pipeline.sources import corps_reservoirs
from pipeline.tests.helpers import age_days, load

FIELDS = {"name", "lat", "lon", "outflow_cfs", "pool_elev_ft", "storage_pct",
          "value_date", "mainstem"}


class TestCorpsReservoirs(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.data = load(corps_reservoirs.OUTPUT_FILE)
        cls.lakes = cls.data["data"]

    def test_count(self):
        # One record per lake on the source's list (23 lakes in December 2026).
        self.assertEqual(len(self.lakes), len(corps_reservoirs.LAKES))
        self.assertEqual(self.data["metadata"]["record_count"], len(self.lakes))
        # A lake's report can run late, but most should have a release and a level.
        with_outflow = [lake for lake in self.lakes if lake["outflow_cfs"] is not None]
        with_level = [lake for lake in self.lakes if lake["pool_elev_ft"] is not None]
        self.assertGreaterEqual(len(with_outflow), len(self.lakes) * 0.7)
        self.assertGreaterEqual(len(with_level), len(self.lakes) * 0.7)

    def test_only_contract_fields(self):
        for lake in self.lakes:
            self.assertEqual(set(lake), FIELDS, lake["name"])

    def test_fields(self):
        for lake in self.lakes:
            self.assertTrue(lake["name"], lake)
            self.assertIsInstance(lake["mainstem"], bool, lake)
            if lake["lat"] is not None:
                # Missouri and the lakes upstream of it, up to Gavins Point (South Dakota).
                self.assertTrue(35 < lake["lat"] < 44 and -99 < lake["lon"] < -88, lake)
            if lake["outflow_cfs"] is not None:
                self.assertTrue(0 <= lake["outflow_cfs"] < 1_000_000, lake)
            if lake["pool_elev_ft"] is not None:
                # Lake levels in feet above sea level, from about 350 (Wappapello) to 1,210.
                self.assertTrue(200 < lake["pool_elev_ft"] < 2000, lake)
            if lake["storage_pct"] is not None:
                self.assertTrue(0 <= lake["storage_pct"] <= 100, lake)
            if lake["value_date"] is not None:
                date.fromisoformat(lake["value_date"])

    def test_dates(self):
        # Refreshed every night, plus 2 days of slack for a missed night.
        self.assertLess(age_days(self.data), corps_reservoirs.REFRESH_DAYS + 2)
        data_date = date.fromisoformat(self.data["metadata"]["data_date"])
        self.assertLessEqual(date.today() - data_date,
                             timedelta(days=corps_reservoirs.REFRESH_DAYS + 2))
        for lake in self.lakes:
            if lake["value_date"] is not None:
                # The service is searched 10 days back, so nothing older is possible.
                self.assertLessEqual(date.today() - date.fromisoformat(lake["value_date"]),
                                     timedelta(days=corps_reservoirs.LOOK_BACK_DAYS + 2))

    def test_gavins_point(self):
        mainstem = [lake for lake in self.lakes if lake["mainstem"]]
        self.assertEqual(len(mainstem), 1)
        gavins = mainstem[0]
        self.assertIn("Gavins Point", gavins["name"])
        self.assertIsNotNone(gavins["outflow_cfs"])
        # Gavins Point releases are always at least several thousand cfs.
        self.assertGreater(gavins["outflow_cfs"], 1000)
        value_date = date.fromisoformat(gavins["value_date"])
        self.assertLessEqual(date.today() - value_date,
                             timedelta(days=corps_reservoirs.REFRESH_DAYS + 2))

    def test_file_size(self):
        self.assertLess((DATA_DIR / corps_reservoirs.OUTPUT_FILE).stat().st_size, 5_000_000)


if __name__ == "__main__":
    unittest.main()
