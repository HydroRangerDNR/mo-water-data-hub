"""
Checks on the Corps of Engineers reservoir file. If any check fails, this
source keeps its last good files.

  counts - every lake on the list is in the file, most with values
  fields - exactly the contract's fields, with sensible values
  dates  - the values are recent
  known lake - Gavins Point Dam, with its release
  guards - an impossible value is skipped, and the time limit stops downloads
  outage - five silent lakes do not stop the nightly job, and keep their
           last values, date and place
"""

import copy
import json
import tempfile
import time
import unittest
import urllib.parse
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

from pipeline import common
from pipeline.common import DATA_DIR, now_utc_text
from pipeline.source_tools import central_today
from pipeline.sources import corps_reservoirs
from pipeline.tests import helpers
from pipeline.tests.helpers import age_days, check_no_column_went_blank, download_day, file_problems, load

FIELDS = {"name", "lat", "lon", "outflow_cfs", "pool_elev_ft", "storage_pct",
          "value_date", "mainstem"}


def publishes_percent(lake):
    """True if the Corps publishes this lake's percent full, or the storage to work it out from."""
    return bool(lake["percent"] or lake["storage"])


class TestCorpsReservoirs(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.data = load(corps_reservoirs.OUTPUT_FILE)
        cls.lakes = cls.data["data"]

    def test_count(self):
        # One record per lake on the source's list (23 lakes in December 2026).
        self.assertEqual(len(self.lakes), len(corps_reservoirs.LAKES))
        self.assertEqual(self.data["metadata"]["record_count"], len(self.lakes))
        # Most lakes should have a release and a level.
        with_outflow = [lake for lake in self.lakes if lake["outflow_cfs"] is not None]
        with_level = [lake for lake in self.lakes if lake["pool_elev_ft"] is not None]
        self.assertGreaterEqual(len(with_outflow), len(self.lakes) * corps_reservoirs.MIN_SHARE_REPORTING)
        self.assertGreaterEqual(len(with_level), len(self.lakes) * corps_reservoirs.MIN_SHARE_REPORTING)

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

    def test_no_column_went_blank(self):
        # A lake that does not answer is empty but for its name, so these
        # columns have the minimum test_count has: of all lakes, or of those
        # with a percent full.
        needed = dict.fromkeys(("lat", "lon", "outflow_cfs", "pool_elev_ft", "value_date"),
                               corps_reservoirs.MIN_SHARE_REPORTING)
        with_percent = sum(map(publishes_percent, corps_reservoirs.LAKES)) / len(corps_reservoirs.LAKES)
        needed["storage_pct"] = corps_reservoirs.MIN_SHARE_REPORTING * with_percent
        check_no_column_went_blank(self, corps_reservoirs.OUTPUT_FILE, needed)

    def test_dates(self):
        # Refreshed every day, plus 2 days of slack for missed runs.
        self.assertLess(age_days(self.data), corps_reservoirs.REFRESH_DAYS + 2)
        data_date = date.fromisoformat(self.data["metadata"]["data_date"])
        self.assertLessEqual(download_day(self.data) - data_date,
                             timedelta(days=corps_reservoirs.REFRESH_DAYS + 2))
        for lake in self.lakes:
            if lake["value_date"] is not None:
                # The service is searched 10 days back, so nothing older is possible.
                self.assertLessEqual(download_day(self.data) - date.fromisoformat(lake["value_date"]),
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
        self.assertLessEqual(download_day(self.data) - value_date,
                             timedelta(days=corps_reservoirs.REFRESH_DAYS + 2))

    def test_file_size(self):
        self.assertLess((DATA_DIR / corps_reservoirs.OUTPUT_FILE).stat().st_size, 5_000_000)

    def test_impossible_value_skipped(self):
        # A made-up Corps reply whose newest outflow is impossible, as Norfork
        # Lake's was in the 2026-12-23 run: the good value before it is used.
        now_ms = datetime.now(timezone.utc).timestamp() * 1000
        reply = {"values": [[now_ms - 2 * 86_400_000, 1500.0, 0],
                            [now_ms - 86_400_000, -1.0e39, 0]]}
        with mock.patch.object(corps_reservoirs, "fetch_json_polite", return_value=reply):
            value = corps_reservoirs.latest_value("SWL", "made-up series",
                                                  allowed=corps_reservoirs.OUTFLOW_RANGE_CFS)
        self.assertEqual(value["value"], 1500.0)

    def test_time_limit(self):
        # Once the time limit has passed, a lake asks the Corps for nothing
        # and is left empty.
        lake = next(lake for lake in corps_reservoirs.LAKES if not lake["mainstem"])
        refuse = mock.Mock(side_effect=AssertionError("asked the Corps after the time limit"))
        with mock.patch.object(corps_reservoirs, "fetch_json_polite", refuse):
            item = corps_reservoirs.read_lake(lake, deadline=time.monotonic() - 1)
        self.assertEqual(item["name"], lake["name"])
        for field in ("lat", "lon", "outflow_cfs", "pool_elev_ft", "storage_pct", "value_date"):
            self.assertIsNone(item[field], field)

    def test_a_failed_storage_sensor_is_not_an_empty_lake(self):
        # The newest storage reads 0 (or the newest percent 0 or less, as the
        # Corps' own sum gives for it): the good value before it is used.
        now_ms = datetime.now(timezone.utc).timestamp() * 1000
        limits = {"levels": [{"specified-level-id": "Top of Conservation", "constant-value": 1000.0},
                             {"specified-level-id": "Bottom of Conservation", "constant-value": 200.0}]}
        for kind, good, bad in (("storage", 600.0, 0.0), ("percent", 50.0, 0.0), ("percent", 50.0, -25.0)):
            lake = next(lake for lake in corps_reservoirs.LAKES if lake[kind])

            def corps(address, params=None, **how):
                if address.endswith("levels"):
                    return limits
                if params and params.get("name") == lake[kind]:
                    return {"values": [[now_ms - 7_200_000, good, 0], [now_ms - 3_600_000, bad, 0]]}
                return None

            with mock.patch.object(corps_reservoirs, "fetch_json_polite", corps), mock.patch("builtins.print"):
                item = corps_reservoirs.read_lake(lake, time.monotonic() + 60)
            self.assertEqual(item["storage_pct"], 50.0, (kind, bad))


class TestOutage(unittest.TestCase):
    """The checks above, on a made-up file in a folder of its own."""

    FIVE_LARGEST = {"Harry S. Truman Lake", "Stockton Lake", "Table Rock Lake", "Bull Shoals Lake", "Norfork Lake"}

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        yesterday = (date.today() - timedelta(days=1)).isoformat()
        self.last = {
            "metadata": {"retrieved_utc": now_utc_text(), "data_date": yesterday,
                         "record_count": len(corps_reservoirs.LAKES)},
            "data": [{"name": lake["name"], "lat": 38.0, "lon": -93.0, "outflow_cfs": 12_000, "pool_elev_ft": 700.0,
                      "storage_pct": 80.0 if publishes_percent(lake) else None, "value_date": yesterday,
                      "mainstem": lake["mainstem"]} for lake in corps_reservoirs.LAKES]}
        for patch in (mock.patch.object(helpers, "DATA_DIR", self.folder),
                      mock.patch.object(helpers, "last_committed", lambda filename: self.last)):
            patch.start()
            self.addCleanup(patch.stop)

    def problems(self, tonight):
        """What the nightly job would say about this file."""
        (self.folder / corps_reservoirs.OUTPUT_FILE).write_text(json.dumps(tonight), encoding="utf-8")
        return file_problems(TestCorpsReservoirs)

    def test_five_silent_lakes_pass_and_a_blank_column_does_not(self):
        self.assertEqual(self.problems(self.last), [])
        tonight = copy.deepcopy(self.last)
        for lake in tonight["data"]:
            if lake["name"] in self.FIVE_LARGEST:
                # As read_lake() leaves a lake that does not answer.
                lake.update({field: None for field in FIELDS - {"name", "mainstem"}})
        self.assertEqual(self.problems(tonight), [])
        for field in FIELDS - {"name", "mainstem"}:
            tonight = copy.deepcopy(self.last)
            for lake in tonight["data"]:
                lake[field] = None
            self.assertTrue(any("went_blank" in line for line in self.problems(tonight)), field)

    def build(self, silent):
        """Run build() on a folder that holds the last file; these lakes answer nothing. Returns {name: record}."""
        codes = {lake["location"] for lake in corps_reservoirs.LAKES if lake["name"] in silent}

        def corps(address, params=None, **how):
            asked = address + " " + (params or {}).get("name", "") + (params or {}).get("level-id-mask", "")
            if any(code in asked or urllib.parse.quote(code) in asked for code in codes):
                raise RuntimeError("no answer")
            if "/locations/" in address:
                return {"latitude": 39.0, "longitude": -94.0}
            if address.endswith("levels"):
                return {"levels": [{"specified-level-id": "Top of Conservation", "constant-value": 20_000.0},
                                   {"specified-level-id": "Bottom of Conservation", "constant-value": 0.0}]}
            value = 1100.0 if "Elev" in asked else 12_500.0
            return {"values": [[datetime.now(timezone.utc).timestamp() * 1000, value, 0]]}

        with mock.patch.object(corps_reservoirs, "DATA_DIR", self.folder), \
                mock.patch.object(common, "DATA_DIR", self.folder), mock.patch.object(time, "sleep"), \
                mock.patch.object(corps_reservoirs, "fetch_json_polite", corps), mock.patch("builtins.print"):
            corps_reservoirs.build()
        return {lake["name"]: lake for lake in helpers.load(corps_reservoirs.OUTPUT_FILE)["data"]}

    def test_a_silent_lake_keeps_its_last_values_and_place(self):
        path = self.folder / corps_reservoirs.OUTPUT_FILE
        before = {lake["name"]: lake for lake in self.last["data"]}
        path.write_text(json.dumps(self.last), encoding="utf-8")
        tonight = self.build(self.FIVE_LARGEST)
        for name in self.FIVE_LARGEST:
            self.assertEqual(tonight[name], before[name])
        other = tonight["Smithville Lake"]
        self.assertEqual((other["lat"], other["outflow_cfs"], other["pool_elev_ft"]), (39.0, 12_500, 1100.0))
        self.assertEqual(file_problems(TestCorpsReservoirs), [])
        # After 10 days its values are too old, but the dam has not moved.
        long_ago = (central_today() - timedelta(days=corps_reservoirs.LOOK_BACK_DAYS + 1)).isoformat()
        for lake in before.values():
            lake["value_date"] = long_ago
        path.write_text(json.dumps(self.last), encoding="utf-8")
        truman = self.build(self.FIVE_LARGEST)["Harry S. Truman Lake"]
        self.assertEqual((truman["lat"], truman["outflow_cfs"], truman["value_date"]), (38.0, None, None))

    def test_most_lakes_silent_keeps_the_last_file(self):
        path = self.folder / corps_reservoirs.OUTPUT_FILE
        path.write_text(json.dumps(self.last), encoding="utf-8")
        silent = {lake["name"] for lake in corps_reservoirs.LAKES[1:9]}  # 8 of 23
        with self.assertRaisesRegex(RuntimeError, "Only 15 of 23 lakes sent a release"):
            self.build(silent)
        self.assertEqual(json.loads(path.read_text(encoding="utf-8")), self.last)


if __name__ == "__main__":
    unittest.main()
