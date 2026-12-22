"""
Checks on the streamgage file. If any check fails, the nightly job turns red
and the new data is not saved, so the website keeps the last good copy.

  counts - about the right number of gages
  fields - each gage has exactly the contract's fields, with sensible values
  dates  - the flows are recent
  known gages - two Missouri River gages that must always be there
  Streamflow tab - county, river basin, watershed and lookbacks are filled
           in for most gages, and most gages have a 400-day history file
  flow kind - only a daily mean is ranked, and lb_today is the history's
           daily mean for the data date
  7Q10   - the GageStats reader, and a GageStats outage costing seconds only
  in Missouri - in_missouri follows the state line (outline or county
           outlines), Missouri River at Kansas City and Mississippi River at
           St. Louis are in, Kansas River at De Soto, Kansas is out, and
           every county name carries its state ("Jackson County, MO")
"""

import json
import re
import tempfile
import time
import unittest
import urllib.error
from datetime import date, datetime, timedelta
from pathlib import Path
from unittest import mock

from pipeline.common import DATA_DIR
from pipeline.hub_tabs import (HISTORY_DAYS, HISTORY_DIR, LOOKBACK_FIELDS, is_in_missouri,
                               load_missouri_shapes)
from pipeline.sources import streamgages
from pipeline.tests.helpers import age_days, load
from pipeline.usgs_water_data import MISSOURI_AREA_BBOX, percentile_class

FIELDS = {"id", "name", "drainage_sqmi", "flow_cfs", "flow_date", "percentile",
          "percentile_class", "q7_10_cfs", "active",
          # Added for the hub's Streamflow tab.
          "county", "river_basin", "huc8", *LOOKBACK_FIELDS,
          # Added to say whether flow_cfs is a daily mean or a latest reading.
          "flow_kind",
          # Added for the statewide map: inside the Missouri state line?
          "in_missouri"}
FLOW_KINDS = {streamgages.FLOW_DAILY_MEAN, streamgages.FLOW_LATEST_READING}
HISTORY_FOLDER = HISTORY_DIR / "gages"
# The history files of all tabs must stay under 15 MB together; the gages'
# share is 8 MB (about 3.9 MB in December 2026).
MAX_HISTORY_BYTES = 8_000_000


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
            self.assertIn(p["flow_kind"], FLOW_KINDS, p)
            if p["percentile"] is None:
                self.assertEqual(p["percentile_class"], streamgages.NOT_RANKED, p)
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


class TestStreamgagesStreamflowTab(unittest.TestCase):
    """The fields and files added for the hub's Streamflow tab."""

    @classmethod
    def setUpClass(cls):
        cls.data = load(streamgages.OUTPUT_FILE)
        cls.features = cls.data["features"]
        cls.data_date = cls.data["metadata"]["data_date"]
        cls.retrieved = datetime.strptime(cls.data["metadata"]["retrieved_utc"],
                                          "%Y-%m-%dT%H:%M:%SZ").date()

    def test_field_values(self):
        for feature in self.features:
            p = feature["properties"]
            if p["county"] is not None:
                # Every county carries its state: "Jackson County, MO",
                # "Johnson County, KS".
                self.assertRegex(p["county"], r"^[^,]+, [A-Z]{2}$", p)
            if p["huc8"] is not None:
                self.assertRegex(p["huc8"], r"^\d{8}$", p)
            if p["river_basin"] is not None:
                match = re.fullmatch(r".+ \((\d{4})\)", p["river_basin"])
                self.assertIsNotNone(match, p)
                self.assertEqual(match.group(1), p["huc8"][:4], p)
            for field in LOOKBACK_FIELDS:
                if p[field] is not None:
                    # A flow; a missing one is null, never 0 in its place.
                    self.assertTrue(plausible_daily_flow(p[field]), p)

    def test_coverage(self):
        # In December 2026 all 493 gages had a county and a watershed, and
        # 479 a flow "today".
        count = len(self.features)
        for field in ("county", "huc8", "river_basin"):
            filled = sum(1 for f in self.features if f["properties"][field])
            self.assertGreaterEqual(filled, count * 0.9, field)
        for field in LOOKBACK_FIELDS:
            filled = sum(1 for f in self.features if f["properties"][field] is not None)
            self.assertGreaterEqual(filled, count * 0.8, field)

    def test_today_matches_latest_flow(self):
        # "Today" is the data date, so every gage whose flow is the daily
        # mean of that day shows the same flow in flow_cfs and lb_today.
        on_date = [f["properties"] for f in self.features
                   if f["properties"]["flow_date"] == self.data_date
                   and f["properties"]["flow_kind"] == streamgages.FLOW_DAILY_MEAN]
        self.assertGreaterEqual(len(on_date), len(self.features) * 0.8)
        for p in on_date:
            self.assertEqual(p["lb_today"], p["flow_cfs"], p["id"])

    def test_today_is_the_history_value_for_the_data_date(self):
        # lb_today and the history chart must agree: lb_today is the daily
        # mean of the data date itself, never a nearby day's.
        checked = 0
        for feature in self.features:
            p = feature["properties"]
            if p["lb_today"] is None:
                continue
            path = HISTORY_FOLDER / f"{p['id']}.json"
            self.assertTrue(path.exists(), p["id"])
            with open(path, encoding="utf-8") as f:
                by_day = dict((day, value) for day, value in json.load(f)["series"])
            self.assertIn(self.data_date, by_day, p["id"])
            self.assertEqual(p["lb_today"], by_day[self.data_date], p["id"])
            checked += 1
        self.assertGreaterEqual(checked, len(self.features) * 0.8)

    def test_only_daily_means_are_ranked(self):
        # The flow statistics are built from daily means, so a single latest
        # reading is never given a percentile.
        for feature in self.features:
            p = feature["properties"]
            if p["flow_kind"] == streamgages.FLOW_LATEST_READING:
                self.assertIsNone(p["percentile"], p)
                self.assertEqual(p["percentile_class"], streamgages.NOT_RANKED, p)
        # Readings stand in for daily means only now and then (15 of 493
        # gages in December 2026); many more would mean the daily download broke.
        readings = sum(1 for f in self.features
                       if f["properties"]["flow_kind"] == streamgages.FLOW_LATEST_READING)
        self.assertLessEqual(readings, len(self.features) * 0.2)

    def test_history_files(self):
        listed = {f["properties"]["id"]: f["properties"] for f in self.features}
        files = {path.stem: path for path in HISTORY_FOLDER.glob("*.json")}
        # Most gages have one; no file is left for a gage no longer listed.
        self.assertGreaterEqual(len(files), len(listed) * 0.9)
        self.assertTrue(set(files) <= set(listed), set(files) - set(listed))

        oldest = self.retrieved - timedelta(days=HISTORY_DAYS + 1)
        total_bytes = 0
        for gage, path in files.items():
            total_bytes += path.stat().st_size
            with open(path, encoding="utf-8") as f:
                document = json.load(f)
            metadata = document["metadata"]
            for key in ("source", "publisher", "source_url", "retrieved_utc", "record_count",
                        "data_date", "unit", "label"):
                self.assertIn(key, metadata, gage)
            self.assertEqual(metadata["unit"], "cfs", gage)
            series = document["series"]
            self.assertEqual(metadata["record_count"], len(series), gage)
            self.assertTrue(series, gage)
            days = [date.fromisoformat(day) for day, _ in series]
            self.assertEqual(days, sorted(set(days)), gage)  # one value per day, in order
            self.assertGreaterEqual(days[0], oldest, gage)
            self.assertLessEqual(days[-1], self.retrieved, gage)
            self.assertEqual(metadata["data_date"], series[-1][0], gage)
            for _, value in series:
                self.assertTrue(plausible_daily_flow(value), (gage, value))
        self.assertLess(total_bytes, MAX_HISTORY_BYTES)

    def test_known_gages_history(self):
        for gage in streamgages.SANITY_GAGES:
            path = HISTORY_FOLDER / f"{gage}.json"
            self.assertTrue(path.exists(), gage)
            with open(path, encoding="utf-8") as f:
                series = json.load(f)["series"]
            # Nearly a full 400 days, ending on the latest daily mean.
            self.assertGreater(len(series), 350, gage)
            p = next(f["properties"] for f in self.features if f["properties"]["id"] == gage)
            if p["flow_date"] == series[-1][0]:
                self.assertEqual(series[-1][1], p["flow_cfs"], gage)


def plausible_daily_flow(value):
    """
    A number between -100,000 and 2,000,000 cfs. Past daily means can be
    negative: USGS publishes a negative mean on days water flowed backward,
    for example where the Mississippi backs up a smaller river (Big Muddy,
    Kaskaskia) or below a dam. The Mississippi's record flows are about
    1,000,000 cfs.
    """
    return isinstance(value, (int, float)) and -100_000 < value < 2_000_000



class TestStreamgagesInMissouri(unittest.TestCase):
    """in_missouri: whether each gage is inside the Missouri state line."""

    @classmethod
    def setUpClass(cls):
        cls.data = load(streamgages.OUTPUT_FILE)
        cls.gages = {f["properties"]["id"]: f for f in cls.data["features"]}
        cls.shapes = load_missouri_shapes()

    def test_follows_the_state_line(self):
        # The outline test is the rule, so every gage must match it.
        for gage, feature in self.gages.items():
            in_missouri = feature["properties"]["in_missouri"]
            self.assertIsInstance(in_missouri, bool, gage)
            lon, lat = feature["geometry"]["coordinates"]
            self.assertEqual(in_missouri, is_in_missouri(lon, lat, self.shapes), gage)

    def test_count(self):
        # In December 2026, 231 of 493 gages were inside Missouri.
        inside = sum(1 for f in self.gages.values() if f["properties"]["in_missouri"])
        self.assertGreaterEqual(inside, 150)
        self.assertLessEqual(inside, 350)
        self.assertLess(inside, len(self.gages))

    def test_known_gages(self):
        # Missouri River at Kansas City: in Missouri, Jackson County.
        kansas_city = self.gages["USGS-06893000"]["properties"]
        self.assertTrue(kansas_city["in_missouri"])
        self.assertEqual(kansas_city["county"], "Jackson County, MO")
        # Mississippi River at St. Louis and Kansas River at De Soto, Kansas,
        # when listed (their locations are checked in test_missouri_outline).
        if "USGS-07010000" in self.gages:
            self.assertTrue(self.gages["USGS-07010000"]["properties"]["in_missouri"])
        if "USGS-06892350" in self.gages:
            self.assertFalse(self.gages["USGS-06892350"]["properties"]["in_missouri"])
            self.assertTrue(self.gages["USGS-06892350"]["properties"]["county"].endswith(", KS"))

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


class TestSevenQTenWhenGageStatsIsDown(unittest.TestCase):
    """
    USGS StreamStats (which runs GageStats) has had long outages in which
    every request times out. The 7Q10 step must then make one quick request,
    log one line, keep the saved values and let the run carry on. No real
    web request is made here: the connection is replaced by one that times out.
    """

    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.cache_dir = Path(self.folder.name)
        self.today = date(2026, 12, 21)
        # One gage checked recently (from the cache), one never checked (due).
        with open(self.cache_dir / "gagestats_7q10.json", "w", encoding="utf-8") as f:
            json.dump({"sites": {"USGS-00000001": {"checked": "2026-12-01", "q7_10_cfs": 4.2}}}, f)
        self.before = (self.cache_dir / "gagestats_7q10.json").read_bytes()

    def tearDown(self):
        self.folder.cleanup()

    def run_step(self, site_ids, urlopen):
        printed = []
        with mock.patch.object(streamgages, "CACHE_DIR", self.cache_dir), \
                mock.patch.object(streamgages, "previous_published_7q10",
                                  lambda: {"USGS-00000002": 7.5}), \
                mock.patch.object(streamgages.urllib.request, "urlopen", urlopen), \
                mock.patch("builtins.print", lambda *a, **k: printed.append(" ".join(map(str, a)))):
            started = time.monotonic()
            values = streamgages.seven_day_ten_year_low_flows(site_ids, self.today)
            seconds = time.monotonic() - started
        return values, printed, seconds

    def test_outage_costs_one_request_and_keeps_saved_values(self):
        calls = []

        def timed_out(request, timeout=None):
            calls.append(timeout)
            raise urllib.error.URLError("timed out")

        values, printed, seconds = self.run_step(["USGS-00000001", "USGS-00000002"], timed_out)
        # One probe, with the short timeout, and no retries or pauses.
        self.assertEqual(calls, [streamgages.GAGESTATS_PROBE_TIMEOUT_SECONDS])
        self.assertLess(streamgages.GAGESTATS_PROBE_TIMEOUT_SECONDS, 30)
        self.assertLess(seconds, 5)
        # The cached value and last night's published value are both kept,
        # and the saved cache is left exactly as it was.
        self.assertEqual(values, {"USGS-00000001": 4.2, "USGS-00000002": 7.5})
        self.assertEqual((self.cache_dir / "gagestats_7q10.json").read_bytes(), self.before)
        # One clear line in the log.
        self.assertEqual(len(printed), 1, printed)
        self.assertIn("not answering", printed[0])
        self.assertIn("timed out", printed[0])

    def test_nothing_due_means_no_request(self):
        def must_not_be_called(request, timeout=None):
            raise AssertionError("GageStats was asked although nothing was due")

        values, printed, _ = self.run_step(["USGS-00000001"], must_not_be_called)
        self.assertEqual(values, {"USGS-00000001": 4.2})
        self.assertEqual(len(printed), 1, printed)


if __name__ == "__main__":
    unittest.main()
