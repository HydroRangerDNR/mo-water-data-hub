"""
Checks on the streamgage file. If any check fails, the nightly job turns red
and the new data is not saved, so the website keeps the last good copy.

  counts - about the right number of gages
  fields - each gage has exactly the contract's fields, with sensible values
  dates  - the flows are recent
  known gages - two Missouri River gages that must always be there
  Streamflow tab - county, river basin, watershed and lookbacks are filled
           in for most gages, and most gages have a 400-day history file
"""

import json
import re
import unittest
from datetime import date, datetime, timedelta

from pipeline.common import DATA_DIR
from pipeline.hub_tabs import HISTORY_DAYS, HISTORY_DIR, LOOKBACK_FIELDS
from pipeline.sources import streamgages
from pipeline.tests.helpers import age_days, load
from pipeline.usgs_water_data import MISSOURI_AREA_BBOX, percentile_class

FIELDS = {"id", "name", "drainage_sqmi", "flow_cfs", "flow_date", "percentile",
          "percentile_class", "q7_10_cfs", "active",
          # Added for the hub's Streamflow tab.
          "county", "river_basin", "huc8", *LOOKBACK_FIELDS}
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
                # "Jackson County" in Missouri, "Johnson County, KS" next door.
                self.assertRegex(p["county"], r"^[^,]+(, [A-Z]{2})?$", p)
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
        # "Today" is the data date, so a gage whose latest daily mean is from
        # that day shows the same flow in flow_cfs and lb_today. (A few gages
        # publish no daily mean; their flow is a recent reading instead.)
        on_date = [f["properties"] for f in self.features
                   if f["properties"]["flow_date"] == self.data_date]
        same = sum(1 for p in on_date if p["lb_today"] == p["flow_cfs"])
        self.assertGreaterEqual(same, len(on_date) * 0.9)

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
