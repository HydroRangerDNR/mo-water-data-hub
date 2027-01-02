"""
Checks on the streamgage file. If any check fails, this source keeps its last
good files.

  counts - about the right number of gages
  fields - each gage has exactly the contract's fields, with sensible values
  dates  - the flows are recent
  known gages - two Missouri River gages are right when they are listed
  Streamflow tab - county, river basin, watershed and lookbacks are filled
           in for most gages, and most gages have a 400-day history file
  flow kind - only a daily mean is ranked, and lb_today is the history's
           daily mean for the data date
  latest reading - flow, stage and time are in range, not in the future, at
           most a day old, and there for most gages; ice and equipment
           remarks never become numbers; a gage-only run writes nothing
           when USGS is down or sends far fewer gages or readings than usual
  made-up answers - build() from end to end: water running backward, a run
           before USGS posts yesterday, a hard freeze, missing readings
  7Q10   - the GageStats reader, and a GageStats outage costing seconds only
  in Missouri - in_missouri follows the state line (outline or county
           outlines), Missouri River at Kansas City and Mississippi River at
           St. Louis are in, Kansas River at De Soto, Kansas is out, and
           every county name carries its state ("Jackson County, MO")
"""

import copy
import json
import re
import statistics
import tempfile
import time
import unittest
import urllib.error
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

from pipeline import build_all, usgs_water_data
from pipeline.common import DATA_DIR
from pipeline.hub_tabs import (HISTORY_DAYS, HISTORY_DIR, LOOKBACK_FIELDS, LOOKBACKS, county_where_it_stands,
                               is_in_missouri, load_county_outlines, load_missouri_shapes, lookback_values)
from pipeline.sources import streamgages
from pipeline.tests.helpers import age_days, check_no_column_went_blank, download_day, load
from pipeline.usgs_water_data import MISSOURI_AREA_BBOX, percentile_class

FIELDS = {"id", "name", "drainage_sqmi", "flow_cfs", "flow_date", "percentile",
          "percentile_class", "q7_10_cfs", "active",
          # Added for the hub's Streamflow tab.
          "county", "river_basin", "huc8", *LOOKBACK_FIELDS,
          # Added to say whether flow_cfs is a daily mean or a latest reading.
          "flow_kind",
          # Added for the statewide map: inside the Missouri state line?
          "in_missouri",
          # Added for the hub's Streamflow tab: the newest reading and its time (UTC).
          "latest_cfs", "latest_stage_ft", "latest_time"}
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
            # It can be negative: see plausible_flow.
            self.assertTrue(plausible_flow(p["flow_cfs"]), p)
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

    def test_no_column_went_blank(self):
        # Ice blanks flows for weeks, so they and what is made from them have
        # their own minimums (see test_coverage and test_most_gages_have_one).
        winter = {**dict.fromkeys((*LOOKBACK_FIELDS, "percentile"), 0.5), **streamgages.MIN_SHARE_WITH}
        check_no_column_went_blank(self, streamgages.OUTPUT_FILE, own_minimum=winter)

    def test_most_gages_have_a_percentile(self):
        # USGS publishes day-of-year statistics for most long-running gages
        # (about 90% here). If few have one, the statistics download broke.
        with_pct = sum(1 for f in self.data["features"] if f["properties"]["percentile"] is not None)
        self.assertGreaterEqual(with_pct, len(self.gages) * 0.5)

    def test_dates(self):
        # Refreshed every day, plus 2 days of slack for missed runs.
        self.assertLess(age_days(self.data), streamgages.REFRESH_DAYS + 2)
        data_date = date.fromisoformat(self.data["metadata"]["data_date"])
        self.assertLessEqual(download_day(self.data) - data_date,
                             timedelta(days=streamgages.REFRESH_DAYS + 2))
        for feature in self.data["features"]:
            self.assertLessEqual(date.fromisoformat(feature["properties"]["flow_date"]),
                                 download_day(self.data) + timedelta(days=1))

    def test_known_gages(self):
        # Missouri River at Kansas City and at Napoleon. A gage can fall
        # silent (20 of 481 had a gap of 8 days or more in the 400 days to
        # December 2026). That is not a bad file, and the other gages must not
        # wait for it: the build warns about it (warn_about_silent_gages).
        for gage, place in zip(streamgages.SANITY_GAGES, ("Kansas City", "Napoleon")):
            if gage in self.gages:
                p = self.gages[gage]["properties"]
                self.assertIn(place.upper(), p["name"].upper())
                self.assertTrue(p["in_missouri"], p)
                self.assertIsNotNone(p["flow_cfs"], p)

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
                    self.assertTrue(plausible_flow(p[field]), p)

    def enough_for_today(self):
        """
        How many gages must have a daily mean for the data date: 80% of the
        gages whose newest reading has a flow (484 of 493 on December 31,
        2026). In a hard freeze USGS leaves the flow blank at hundreds of
        gages, in the daily means and the readings alike, and that is not a
        broken download. Never fewer than 30% of all gages.
        """
        gages = [f["properties"] for f in self.features]
        return max(streamgages.count_with(gages, "latest_cfs") * 0.8,
                   len(gages) * streamgages.MIN_SHARE_WITH["latest_cfs"])

    def test_coverage(self):
        # In December 2026 all 493 gages had a county and a watershed, and
        # 479 a flow "today".
        count = len(self.features)
        for field in ("county", "huc8", "river_basin"):
            filled = sum(1 for f in self.features if f["properties"][field])
            self.assertGreaterEqual(filled, count * 0.9, field)
        for name, days_back in LOOKBACKS:
            filled = sum(1 for f in self.features if f["properties"]["lb_" + name] is not None)
            # Ice can leave a gage without a flow for weeks. On the worst days
            # of February 2021 and January 2026, about 60% of gages had a flow
            # within 3 days, so a look-back into December to March needs half.
            # test_today_is_the_history_value_for_the_data_date checks that an
            # empty one really has no flow near its day.
            month = (date.fromisoformat(self.data_date) - timedelta(days=days_back)).month
            enough = count * (0.5 if month in (12, 1, 2, 3) else 0.8)
            self.assertGreaterEqual(filled, self.enough_for_today() if name == "today" else enough, name)

    def test_today_matches_latest_flow(self):
        # "Today" is the data date, so every gage whose flow is the daily
        # mean of that day shows the same flow in flow_cfs and lb_today.
        on_date = [f["properties"] for f in self.features
                   if f["properties"]["flow_date"] == self.data_date
                   and f["properties"]["flow_kind"] == streamgages.FLOW_DAILY_MEAN]
        self.assertGreaterEqual(len(on_date), self.enough_for_today())
        for p in on_date:
            self.assertEqual(p["lb_today"], p["flow_cfs"], p["id"])

    def test_today_is_the_history_value_for_the_data_date(self):
        # The look-backs and the history chart must agree. lb_today is the
        # daily mean of the data date itself, never a nearby day's. Each of
        # the others is the flow nearest its day, and is empty only if the
        # history has none within 3 days of it.
        checked = 0
        for feature in self.features:
            p = feature["properties"]
            path = HISTORY_FOLDER / f"{p['id']}.json"
            by_day = {}
            if path.exists():
                with open(path, encoding="utf-8") as f:
                    by_day = {date.fromisoformat(day): value for day, value in json.load(f)["series"]}
            expected = lookback_values(by_day, date.fromisoformat(self.data_date), streamgages.tidy_number,
                                       exact_today=True)
            self.assertEqual({field: p[field] for field in LOOKBACK_FIELDS}, expected, p["id"])
            checked += p["lb_today"] is not None
        self.assertGreaterEqual(checked, self.enough_for_today())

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
                self.assertTrue(plausible_flow(value), (gage, value))
        self.assertLess(total_bytes, MAX_HISTORY_BYTES)

    def test_known_gages_history(self):
        # Most gages have nearly a full 400 days.
        charts = {}
        for path in HISTORY_FOLDER.glob("*.json"):
            with open(path, encoding="utf-8") as f:
                charts[path.stem] = json.load(f)["series"]
        self.assertGreater(statistics.median(map(len, charts.values())), 350)
        for p in (f["properties"] for f in self.features if f["properties"]["id"] in streamgages.SANITY_GAGES):
            # These start about 400 days back and end on the latest daily mean.
            series = charts[p["id"]]
            self.assertLess(date.fromisoformat(series[0][0]), self.retrieved - timedelta(days=350), p["id"])
            if p["flow_date"] == series[-1][0]:
                self.assertEqual(series[-1][1], p["flow_cfs"], p["id"])


def plausible_flow(value):
    """
    A number within the limits the source itself keeps to, for a daily mean
    and a reading alike. Either can be negative: USGS publishes a negative
    flow when water runs backward, for example where the Mississippi backs up
    a smaller river (Big Muddy, Kaskaskia) or below a dam.
    """
    return isinstance(value, (int, float)) and streamgages.within(value, streamgages.PLAUSIBLE_FLOW_CFS) is not None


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

    def test_counties_are_where_the_gages_stand(self):
        outlines = load_county_outlines()
        for gage, feature in self.gages.items():
            p = feature["properties"]
            if p["in_missouri"]:
                lon, lat = feature["geometry"]["coordinates"]
                self.assertEqual(county_where_it_stands(lon, lat, p["county"], outlines), p["county"], gage)
            self.assertNotIn("  ", p["county"] or "", gage)
        # USGS files these River Des Peres gages, 0.2 to 1.8 miles inside the City of St. Louis, under the county.
        for gage in ("USGS-07010038", "USGS-07010088", "USGS-07010097"):
            if gage in self.gages:
                self.assertEqual(self.gages[gage]["properties"]["county"], "St. Louis City, MO", gage)

    def test_a_gage_on_a_county_line_keeps_the_usgs_county(self):
        outlines = load_county_outlines()
        # Meramec River at Pacific: USGS says Franklin County, and its point is 0.07 mile into Jefferson County.
        self.assertEqual(county_where_it_stands(-90.73489, 38.46694, "Franklin County, MO", outlines), "Franklin County, MO")
        # Des Moines River at St. Francisville: on the state line, in no county outline.
        self.assertEqual(county_where_it_stands(-91.56696, 40.46241, "Clark County, MO", outlines), "Clark County, MO")
        self.assertEqual(usgs_water_data.county_label({"county_name": "Gentry  County", "state_code": "29"}),
                         "Gentry County, MO")
        self.assertIsNone(usgs_water_data.county_label({"county_name": " ", "state_code": "29"}))

    def test_known_gages(self):
        # When they are listed (their locations are checked in test_missouri_outline):
        # Missouri River at Kansas City, in Jackson County; Mississippi River
        # at St. Louis; and Kansas River at De Soto, Kansas.
        if "USGS-06893000" in self.gages:
            self.assertTrue(self.gages["USGS-06893000"]["properties"]["in_missouri"])
            self.assertEqual(self.gages["USGS-06893000"]["properties"]["county"], "Jackson County, MO")
        if "USGS-07010000" in self.gages:
            self.assertTrue(self.gages["USGS-07010000"]["properties"]["in_missouri"])
        if "USGS-06892350" in self.gages:
            self.assertFalse(self.gages["USGS-06892350"]["properties"]["in_missouri"])
            self.assertTrue(self.gages["USGS-06892350"]["properties"]["county"].endswith(", KS"))


class TestLatestReadingInTheFile(unittest.TestCase):
    """latest_cfs, latest_stage_ft and latest_time in the saved file."""

    @classmethod
    def setUpClass(cls):
        cls.data = load(streamgages.OUTPUT_FILE)
        cls.gages = [f["properties"] for f in cls.data["features"]]
        cls.retrieved = usgs_water_data.utc_moment(cls.data["metadata"]["retrieved_utc"])

    def test_ranges(self):
        for p in self.gages:
            for name, (low, high) in (("latest_cfs", streamgages.PLAUSIBLE_FLOW_CFS),
                                      ("latest_stage_ft", streamgages.PLAUSIBLE_STAGE_FT)):
                if p[name] is not None:
                    self.assertIsInstance(p[name], (int, float), p)
                    self.assertTrue(low <= p[name] <= high, p)

    def test_times(self):
        # Every number has a time and every time has a number. The time is
        # never after the download, and never more than a day before it
        # (plus 10 minutes, the longest a run should take to save the file).
        for p in self.gages:
            has_number = p["latest_cfs"] is not None or p["latest_stage_ft"] is not None
            self.assertEqual(p["latest_time"] is not None, has_number, p)
            if has_number:
                self.assertRegex(p["latest_time"], r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$", p)
                age = self.retrieved - usgs_water_data.utc_moment(p["latest_time"])
                self.assertGreaterEqual(age, timedelta(0), p)
                self.assertLessEqual(age, streamgages.LATEST_READING_MAX_AGE + timedelta(minutes=10), p)

    def test_most_gages_have_one(self):
        # On December 31, 2026, 492 of 493 gages had a reading from the last
        # 24 hours, 484 a flow and 491 a stage. In hard cold many flows are
        # lost to ice. All flows or all stages missing is a broken download.
        for name, share in streamgages.MIN_SHARE_WITH.items():
            self.assertGreaterEqual(streamgages.count_with(self.gages, name), len(self.gages) * share, name)


class TestLatestReadingRules(unittest.TestCase):
    """The rules for the latest reading, on made-up USGS answers."""

    NOW = datetime(2026, 12, 31, 19, 0, tzinfo=timezone.utc)

    def readings(self, *records):
        """latest_readings() for records of (parameter, time, value, remarks, sensor id)."""
        page = [{"properties": {"monitoring_location_id": "USGS-1", "parameter_code": parameter,
                                "time": when, "value": value, "qualifier": remarks,
                                "time_series_id": sensor}}
                for parameter, when, value, remarks, sensor in records]
        with mock.patch.object(usgs_water_data, "collection_items", return_value=page):
            return usgs_water_data.latest_readings({}, self.NOW).get("USGS-1", {})

    def latest(self, *records, places=None):
        """(latest_cfs, latest_stage_ft, latest_time) for those records."""
        fields = streamgages.latest_reading(self.readings(*records), self.NOW, places or {})
        self.assertEqual(set(fields), {"latest_cfs", "latest_stage_ft", "latest_time"})
        return fields["latest_cfs"], fields["latest_stage_ft"], fields["latest_time"]

    def test_the_offset_in_the_time_is_used(self):
        # 12:45 PM Central Standard Time is 18:45 UTC.
        for when in ("2026-12-31T12:45:00-06:00", "2026-12-31T18:45:00+00:00", "2026-12-31T18:45:00Z"):
            self.assertEqual(self.latest(("00060", when, "34900", None, "q"),
                                         ("00065", when, "7.05", None, "h")),
                             (34900, 7.05, "2026-12-31T18:45:00Z"))
        # In summer Missouri is 5 hours behind UTC, and the offset says so.
        self.assertEqual(usgs_water_data.utc_moment("2026-07-01T12:45:00-05:00"),
                         datetime(2026, 7, 1, 17, 45, tzinfo=timezone.utc))

    def test_a_time_without_an_offset_is_not_guessed(self):
        self.assertEqual(self.latest(("00060", "2026-12-31T12:45:00", "5", None, "q")),
                         (None, None, None))
        self.assertIsNone(usgs_water_data.utc_moment(None))

    def test_old_and_future_readings_are_left_out(self):
        for when in ("2026-12-30T18:59:00Z", "2026-12-31T19:01:00Z"):
            self.assertEqual(self.latest(("00060", when, "5", None, "q")), (None, None, None))
        self.assertEqual(self.latest(("00060", "2026-12-30T19:00:00Z", "5", None, "q")),
                         (5, None, "2026-12-30T19:00:00Z"))

    def test_ice_and_equipment_codes_are_never_numbers(self):
        when = "2026-12-31T18:45:00Z"
        stage = ("00065", when, "3.1", None, "h")
        for value, remarks in ((None, ["ICE"]), ("120", ["ICE"]), ("120", ["BACKWATER"]),
                               ("120", ["EQUIP"]), ("120", "Eqp"), ("120", ["UNAVAIL"]), ("-999999", None),
                               ("-999999.00", None), ("Ice", None), ("", None)):
            self.assertEqual(self.latest(("00060", when, value, remarks, "q"), stage),
                             (None, 3.1, when), (value, remarks))
        # USGS keeps publishing a number marked DEBRIS, so it is kept.
        self.assertEqual(self.latest(("00060", when, "5.42", ["DEBRIS"], "q"), stage), (5.42, 3.1, when))
        # Other remarks leave the number alone, and a real zero stays zero.
        self.assertEqual(self.latest(("00060", when, "0.00", ["REGULATED"], "q"), stage), (0, 3.1, when))
        # Water flowing backward is a real reading.
        self.assertEqual(self.latest(("00060", when, "-1180", None, "q")), (-1180, None, when))

    def test_stage_must_be_from_the_same_time_as_the_flow(self):
        flow = ("00060", "2026-12-31T18:00:00Z", "5", None, "q")
        self.assertEqual(self.latest(flow, ("00065", "2026-12-31T18:15:00Z", "2", None, "h")),
                         (5, 2, "2026-12-31T18:00:00Z"))
        self.assertEqual(self.latest(flow, ("00065", "2026-12-31T18:45:00Z", "2", None, "h")),
                         (5, None, "2026-12-31T18:00:00Z"))

    def test_two_stage_sensors(self):
        when = "2026-12-31T18:45:00Z"
        records = [("00060", when, "5", None, "q"), ("00065", when, "13", None, "above"),
                   ("00065", when, "-9", None, "below")]
        places = {"q": "Downstream", "above": "Upstream", "below": "Downstream"}
        self.assertEqual(self.latest(*records, places=places), (5, -9, when))
        # USGS does not say where the flow is measured: no stage, not a guess.
        self.assertEqual(self.latest(*records, places={**places, "q": None}), (5, None, when))
        self.assertEqual(self.latest(*records), (5, None, when))

    def test_a_silent_stage_sensor_is_not_replaced_by_the_other(self):
        # Kansas River at Lawrence: the sensor below the dam, where the flow
        # is measured, last reported 30 hours or 9 months ago. The stage
        # above the dam is not this gage's stage.
        when = "2026-12-31T18:45:00Z"
        places = {"q": "Downstream", "above": "Upstream", "below": "Downstream"}
        for silent_since in ("2026-12-30T13:00:00Z", "2026-03-31T13:00:00Z"):
            stages = [("00065", when, "13.74", None, "above"), ("00065", silent_since, "-9.17", None, "below")]
            self.assertEqual(self.latest(("00060", when, "6110", None, "q"), *stages, places=places),
                             (6110, None, when))
            # The flow is silent too: still not the other sensor's stage.
            self.assertEqual(self.latest(("00060", silent_since, "6110", None, "q"), *stages, places=places),
                             (None, None, None))
        # Only the flow is silent: the stage at the flow's place stands alone.
        self.assertEqual(self.latest(("00060", "2026-12-30T13:00:00Z", "6110", None, "q"),
                                     ("00065", when, "13.74", None, "above"),
                                     ("00065", when, "-9.17", None, "below"), places=places),
                         (None, -9.17, when))

    def test_a_year_of_sensors_is_asked_for(self):
        # A sensor must stay known long after it falls silent, or its gage
        # would look like one with a single sensor.
        with mock.patch.object(streamgages, "latest_readings") as ask:
            streamgages.recent_readings()
        asked_from = ask.call_args.args[1]
        self.assertGreaterEqual(datetime.now(timezone.utc) - asked_from, timedelta(days=365))


class TestGageOnlyRun(unittest.TestCase):
    """`python -m pipeline.build_all --run gages`: what it runs (more in test_build_all.py), and what a bad answer costs."""

    def test_it_runs_only_this_source(self):
        with mock.patch.object(build_all, "charts_missing", lambda source: False), \
                mock.patch.object(build_all, "list_edited", lambda source: False):
            self.assertEqual(build_all.sources_for("gages"), [streamgages])

    def run_with(self, answers):
        """
        Run build() with every USGS request answered by answers(collection).
        Returns the error, after checking that no published file changed.
        """
        def fake(collection, params):
            return answers(collection)

        with tempfile.TemporaryDirectory() as folder, \
                mock.patch.object(usgs_water_data, "CACHE_DIR", Path(folder)), \
                mock.patch.object(streamgages, "CACHE_DIR", Path(folder)), \
                mock.patch.object(usgs_water_data, "collection_items", fake), \
                mock.patch.object(streamgages, "write_geojson") as write_file, \
                mock.patch.object(streamgages, "write_history_files") as write_histories, \
                mock.patch("builtins.print"), self.assertRaises(RuntimeError) as caught:
            saved = Path(folder) / "streamgage_daily_values.json"
            saved.write_text("{}", encoding="utf-8")
            try:
                streamgages.build()
            finally:
                write_file.assert_not_called()
                write_histories.assert_not_called()
                self.saved_after = saved.read_text(encoding="utf-8")
        return str(caught.exception)

    def test_usgs_down(self):
        def down(collection):
            raise RuntimeError("Could not download")
        self.assertIn("Could not download", self.run_with(down))

    def test_a_partial_answer_changes_nothing(self):
        # Three gages where there are usually about 480: the run stops, and
        # the saved 400 days of flows are left as they were.
        yesterday = (date.today() - timedelta(days=1)).isoformat()
        few = [{"properties": {"monitoring_location_id": f"USGS-0000000{n}", "statistic_id": "00003",
                               "time_series_id": "q", "time": yesterday, "value": "5"}} for n in range(3)]
        self.assertIn("daily records for an average day", self.run_with(lambda collection: few))
        self.assertEqual(self.saved_after, "{}")

    def test_far_fewer_gages_or_readings_stops_the_run(self):
        def gages(count, daily, fresh, flows=None, stages=None):
            """count gages' fields, the first ones with a daily mean, a reading, a flow and a stage."""
            flows, stages = (fresh if n is None else n for n in (flows, stages))
            return [{"flow_kind": streamgages.FLOW_DAILY_MEAN if n < daily
                     else streamgages.FLOW_LATEST_READING,
                     "latest_time": "2026-12-31T18:45:00Z" if n < fresh else None,
                     "latest_cfs": 5 if n < flows else None,
                     "latest_stage_ft": 2 if n < stages else None}
                    for n in range(count)]
        last = gages(493, 478, 492, 484, 478)
        streamgages.check_enough_gages(gages(480, 460, 470, 460, 460), last)  # a usual run
        streamgages.check_enough_gages(gages(480, 460, 470, 250, 460), last)  # a hard freeze
        for bad in (gages(300, 300, 300),            # many gages missing
                    gages(492, 103, 492),            # daily means missing, readings in their place
                    gages(480, 460, 100),            # few fresh readings
                    gages(480, 460, 270),            # an answer cut to 55%
                    gages(480, 460, 478, 0, 478),    # no flows, only stages
                    gages(480, 460, 478, 478, 0)):   # no stages, only flows
            with self.assertRaises(RuntimeError):
                streamgages.check_enough_gages(bad, last)
        # No earlier file: at least 100 gages, and some flows and stages among their readings.
        streamgages.check_enough_gages(gages(480, 460, 470), [])
        for bad in (gages(99, 99, 99), gages(480, 460, 478, 0, 478), gages(480, 460, 478, 478, 0)):
            with self.assertRaises(RuntimeError):
                streamgages.check_enough_gages(bad, [])

    def test_places_are_asked_for_once_a_month(self):
        asked = []

        def fake(ids, properties):
            asked.append(sorted(ids))
            return {site: {"id": site} for site in ids}

        with tempfile.TemporaryDirectory() as folder, \
                mock.patch.object(usgs_water_data, "CACHE_DIR", Path(folder)), \
                mock.patch.object(usgs_water_data, "monitoring_locations", fake):
            def ask(ids, day):
                return usgs_water_data.saved_monitoring_locations(ids, ["name"], "places", day)
            ask(["a", "b"], date(2026, 12, 1))
            self.assertEqual(set(ask(["b", "c"], date(2026, 12, 2))), {"b", "c"})
            ask(["b", "c"], date(2027, 1, 1))
        self.assertEqual(asked, [["a", "b"], ["c"], ["b"]])


class TestBuildOnMadeUpAnswers(unittest.TestCase):
    """
    build() from end to end on made-up USGS answers for 120 gages, at a
    chosen moment. "Yesterday" is December 31, 2026, in Missouri.
    """

    GAGES = [f"USGS-{n:08d}" for n in range(1, 121)]
    YESTERDAY, DAY_BEFORE = date(2026, 12, 31), date(2026, 12, 30)
    BREAKFAST = datetime(2027, 1, 1, 11, 47, tzinfo=timezone.utc)   # 5:47 AM in Missouri
    ONE_AM = datetime(2027, 1, 1, 7, 0, tzinfo=timezone.utc)        # before USGS posts yesterday

    def daily(self, flow_of=lambda gage, day: "50", posted=lambda gage, day: True, remark=None):
        """Daily means for the last 30 days: flow_of gives the flow (None is a blank with the remark)."""
        days = [self.YESTERDAY - timedelta(days=n) for n in range(30)]
        return [{"properties": {"monitoring_location_id": gage, "statistic_id": "00003", "time_series_id": "q",
                                "time": day.isoformat(), "value": flow_of(gage, day),
                                "qualifier": remark if flow_of(gage, day) is None else None}}
                for gage in self.GAGES for day in days if posted(gage, day)]

    def newest(self, now, flow_of=lambda gage: "55", parameters=("00060", "00065"), gages=None):
        """A flow and a stage reading at each gage, 15 minutes old. A blank flow is marked ICE."""
        when = (now - timedelta(minutes=15)).isoformat()
        return [{"properties": {"monitoring_location_id": gage, "parameter_code": parameter, "time": when,
                                "time_series_id": gage + parameter,
                                "value": flow_of(gage) if parameter == "00060" else "3.1",
                                "qualifier": ["ICE"] if parameter == "00060" and flow_of(gage) is None else None}}
                for gage in gages or self.GAGES for parameter in parameters]

    def build(self, now, daily, newest, last=()):
        """Run build(). Returns the file it would save; keeps the chart histories in self.histories."""
        places = {gage: {"geometry": {"coordinates": [-92.5, 38.5]},
                         "properties": {"monitoring_location_name": f"Creek {gage}", "state_code": "29",
                                        "county_name": "Cole County"}} for gage in self.GAGES}
        normals = {gage: [{"ts": "q", "stat": "00003",
                           "days": {day.strftime("%m-%d"): [50, 1, 5, 10, 25, 50, 75, 90, 95, 200]
                                    for day in (self.YESTERDAY, self.DAY_BEFORE)}}] for gage in self.GAGES}
        answers = {"daily": daily, "latest-continuous": newest}
        saved = {}

        def save(name, features, source):
            saved.update(metadata={"data_date": None}, features=features)
            return Path(name)

        def save_histories(kind, series, labels, source, unit, today):
            self.histories = series
            return len(series), 0

        with tempfile.TemporaryDirectory() as folder, mock.patch.multiple(
                streamgages, datetime=mock.Mock(now=lambda zone: now),
                central_today=lambda: self.YESTERDAY + timedelta(days=1),
                last_file_gages=lambda: {gage["id"]: gage for gage in last},
                saved_monitoring_locations=lambda *asked: places,
                day_of_year_normals=lambda *asked: normals,
                seven_day_ten_year_low_flows=lambda *asked: {},
                load_watersheds=lambda today: [], load_missouri_shapes=lambda: [],
                watershed_labels=lambda *asked: {"river_basin": None, "huc8": None},
                is_in_missouri=lambda *asked: True,
                write_geojson=save, write_history_files=save_histories,
                add_data_date=lambda path, day: saved["metadata"].update(data_date=day)), \
                mock.patch.object(usgs_water_data, "CACHE_DIR", Path(folder)), \
                mock.patch.object(usgs_water_data, "collection_items", lambda name, asked: answers[name]), \
                mock.patch("builtins.print"):
            # A saved copy of older daily means, so only the last 30 days are asked for.
            (Path(folder) / "streamgage_daily_values.json").write_text(json.dumps({
                "query": {"bbox": usgs_water_data.bbox_text(), "parameter_code": "00060", "statistic_id": "00003"},
                "full_download": "2026-12-31", "updated": "2026-12-31", "sites": {}}), encoding="utf-8")
            streamgages.build()
        return saved

    def usual(self):
        """The fields of each gage after a usual run, for the next run to compare with."""
        saved = self.build(self.BREAKFAST, self.daily(), self.newest(self.BREAKFAST))
        return [feature["properties"] for feature in saved["features"]]

    def check_like_the_saved_file(self, saved):
        """Put a made-up file through the checks the real one gets."""
        for case, names in ((TestStreamgages, ("test_only_contract_fields", "test_fields")),
                            (TestStreamgagesStreamflowTab, ("test_field_values", "test_today_matches_latest_flow",
                                                            "test_only_daily_means_are_ranked"))):
            for name in names:
                test = case(name)
                test.data, test.features = saved, saved["features"]
                test.gages = {f["properties"]["id"]: f for f in saved["features"]}
                test.data_date = saved["metadata"]["data_date"]
                getattr(test, name)()

    def test_water_running_backward_passes(self):
        # Big Muddy River at Murphysboro had a daily mean of -568 cfs on
        # October 6, 2026. One such gage must not stop the whole refresh.
        backward, readings_only = self.GAGES[0], self.GAGES[1]
        saved = self.build(
            self.BREAKFAST,
            self.daily(lambda gage, day: "-568" if gage == backward else "50",
                       posted=lambda gage, day: gage != readings_only),
            self.newest(self.BREAKFAST, lambda gage: "-50" if gage == readings_only else "55"))
        gages = {f["properties"]["id"]: f["properties"] for f in saved["features"]}
        self.assertEqual((gages[backward]["flow_cfs"], gages[backward]["lb_today"]), (-568, -568))
        self.assertEqual(gages[readings_only]["flow_kind"], streamgages.FLOW_LATEST_READING)
        self.assertEqual((gages[readings_only]["flow_cfs"], gages[readings_only]["latest_cfs"]), (-50, -50))
        self.check_like_the_saved_file(saved)

    def test_an_impossible_flow_is_left_out(self):
        # One broken number costs that gage that day, not the whole file.
        broken = self.GAGES[0]
        saved = self.build(
            self.BREAKFAST,
            self.daily(lambda gage, day: "-1e39" if gage == broken and day == self.YESTERDAY else "50"),
            self.newest(self.BREAKFAST, lambda gage: "-1e39" if gage == broken else "55"))
        gage = next(f["properties"] for f in saved["features"] if f["properties"]["id"] == broken)
        self.assertEqual((gage["flow_cfs"], gage["flow_date"]), (50, "2026-12-30"))
        self.assertEqual((gage["latest_cfs"], gage["latest_stage_ft"]), (None, 3.1))
        self.check_like_the_saved_file(saved)

    def test_before_usgs_posts_yesterday(self):
        # At 1 AM Central USGS has posted yesterday's mean for a few gages
        # only. Every gage keeps the day before, with its rank, and the
        # newest readings still come through.
        early = set(self.GAGES[:15])
        saved = self.build(self.ONE_AM,
                           self.daily(lambda gage, day: "60" if day == self.YESTERDAY else "50",
                                      posted=lambda gage, day: day != self.YESTERDAY or gage in early),
                           self.newest(self.ONE_AM), self.usual())
        self.assertEqual(saved["metadata"]["data_date"], "2026-12-30")
        for feature in saved["features"]:
            p = feature["properties"]
            self.assertEqual((p["flow_kind"], p["flow_date"], p["flow_cfs"], p["percentile"], p["lb_today"]),
                             (streamgages.FLOW_DAILY_MEAN, "2026-12-30", 50, 50, 50), p)
            self.assertEqual((p["latest_cfs"], p["latest_time"]), (55, "2027-01-01T06:45:00Z"))
            # The chart ends on the same day, so it agrees with the numbers.
            self.assertEqual(max(self.histories[p["id"]]), self.DAY_BEFORE)
        self.check_like_the_saved_file(saved)

    def test_once_usgs_has_posted_yesterday(self):
        # By breakfast all but a few gages have yesterday's mean. Those few
        # show their latest reading, without a rank.
        late = set(self.GAGES[:5])
        saved = self.build(self.BREAKFAST,
                           self.daily(posted=lambda gage, day: day != self.YESTERDAY or gage not in late),
                           self.newest(self.BREAKFAST))
        self.assertEqual(saved["metadata"]["data_date"], "2026-12-31")
        for feature in saved["features"]:
            p = feature["properties"]
            self.assertEqual(p["flow_kind"] == streamgages.FLOW_LATEST_READING, p["id"] in late, p)
            self.assertEqual(p["percentile"] is None, p["id"] in late, p)
        self.check_like_the_saved_file(saved)

    def test_a_hard_freeze_is_not_a_broken_download(self):
        # Ice blanks 45% of the gages for four weeks (the worst days of
        # February 2021). USGS still sends a record marked ICE for each, so
        # the run goes on, and yesterday is still the newest full day.
        iced = set(self.GAGES[:54])
        freeze = self.YESTERDAY - timedelta(days=27)
        saved = self.build(self.BREAKFAST,
                           self.daily(lambda gage, day: None if gage in iced and day >= freeze else "50",
                                      remark=["ICE"]),
                           self.newest(self.BREAKFAST, lambda gage: None if gage in iced else "55"), self.usual())
        self.assertEqual(saved["metadata"]["data_date"], "2026-12-31")
        for feature in saved["features"]:
            p = feature["properties"]
            self.assertEqual((p["latest_cfs"], p["latest_stage_ft"]), (None if p["id"] in iced else 55, 3.1))
            self.assertEqual(p["lb_today"], None if p["id"] in iced else 50)
        # The same gaps with no record at all are a cut answer: the run stops.
        with self.assertRaisesRegex(RuntimeError, "daily records for an average day"):
            self.build(self.BREAKFAST,
                       self.daily(posted=lambda gage, day: gage not in iced or day < freeze),
                       self.newest(self.BREAKFAST), self.usual())

    def test_missing_readings_keep_the_last_file(self):
        now, last = self.BREAKFAST, self.usual()
        for newest, problem in (
                (self.newest(now, parameters=("00065",)), "a latest flow"),              # stages only
                (self.newest(now, lambda gage: None), "a latest flow"),                  # every flow blank
                (self.newest(now, parameters=("00060",)), "a latest stage"),             # flows only
                (self.newest(now, gages=self.GAGES[:66]), "a reading in the last 24"),   # cut to 55%
                ([], "a reading in the last 24")):                                       # nothing at all
            with self.assertRaisesRegex(RuntimeError, problem):
                self.build(now, self.daily(), newest, last)

    def test_zeros_in_place_of_flows_keep_the_last_file(self):
        # 120 gages that all had water. Up to 12 (10%) may dry up at once.
        now, last = self.BREAKFAST, self.usual()
        for dry, passes in ((self.GAGES[:12], True), (self.GAGES[:13], False), (self.GAGES, False)):
            daily = self.daily(lambda gage, day: "0" if gage in dry and day == self.YESTERDAY else "50")
            newest = self.newest(now, lambda gage: "0" if gage in dry else "55")
            for answers, name in (((daily, self.newest(now)), "flow_cfs"), ((self.daily(), newest), "latest_cfs")):
                if passes:
                    self.build(now, *answers, last)
                else:
                    with self.assertRaisesRegex(RuntimeError, f"had a {name} above 0 in the last"):
                        self.build(now, *answers, last)
        # A gage that was dry already is not news.
        self.build(now, daily, newest, [{**gage, "flow_cfs": 0, "latest_cfs": 0} for gage in last])


class TestASilentKnownGage(unittest.TestCase):
    """Kansas City or Napoleon falling silent must not hold back the other gages."""

    def test_silent_or_gone(self):
        healthy = load(streamgages.OUTPUT_FILE)
        for gage in streamgages.SANITY_GAGES:
            silent, gone = copy.deepcopy(healthy), copy.deepcopy(healthy)
            for feature in silent["features"]:
                if feature["properties"]["id"] == gage:
                    feature["properties"].update(active=False, latest_cfs=None, latest_stage_ft=None, latest_time=None)
            gone["features"] = [f for f in gone["features"] if f["properties"]["id"] != gage]
            for document in (silent, gone):
                for case in (TestStreamgages, TestStreamgagesInMissouri):
                    test = case("test_known_gages")
                    test.data, test.gages = document, {f["properties"]["id"]: f for f in document["features"]}
                    test.test_known_gages()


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
