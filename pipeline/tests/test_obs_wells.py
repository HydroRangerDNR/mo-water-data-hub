"""
Checks on the groundwater observation well file. If any check fails, this
source keeps its last good files.

  counts - about the right number of wells
  fields - each well has exactly the contract's fields, with sensible values,
           and no field that could hold an owner's name or address
  dates  - the levels are recent
  known well - the Independence well is right when it is listed
  Groundwater tab - aquifer, lookbacks, status, river basin and watershed
           are filled in for most wells, and most recorder wells have a
           400-day history file
  newest reading - the newer of the recorder's and the hand measurement is
           shown, also when the recorder has stopped
  made-up answers - build() from end to end: a missing or empty answer from
           USGS keeps the last file, and an impossible depth is left out
"""

import json
import re
import statistics
import tempfile
import unittest
import urllib.parse
from datetime import date, datetime, timedelta
from pathlib import Path
from unittest import mock

from pipeline import usgs_water_data
from pipeline.common import DATA_DIR
from pipeline.hub_tabs import (HISTORY_DAYS, HISTORY_DIR, LOOKBACK_FIELDS, is_in_missouri,
                               load_missouri_shapes)
from pipeline.sources import obs_wells
from pipeline.tests.helpers import FORBIDDEN_FIELD_WORDS, age_days, check_no_column_went_blank, download_day, load
from pipeline.usgs_water_data import MISSOURI_AREA_BBOX, percentile_class

FIELDS = {"id", "name", "county", "level_ft", "level_date", "change_30d_ft", "trend",
          "percentile", "percentile_class",
          # Added for the hub's Groundwater tab.
          "aquifer", *LOOKBACK_FIELDS, "data_status", "river_basin", "huc8",
          # Added for the statewide map: inside the Missouri state line?
          "in_missouri"}
TRENDS = {"Rising", "Falling", "Steady", "Not enough data"}
STATUSES = {"Current", "Stale", "not available"}
HISTORY_FOLDER = HISTORY_DIR / "wells"
# The history files of all tabs must stay under 15 MB together; the wells'
# share is 3 MB (about 1.4 MB in December 2026).
MAX_HISTORY_BYTES = 3_000_000


class TestObsWells(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.data = load(obs_wells.OUTPUT_FILE)
        cls.wells = {f["properties"]["id"]: f for f in cls.data["features"]}

    def test_count(self):
        # In December 2026: about 150 Missouri Geological Survey recorder wells,
        # plus about 275 USGS wells measured in the last 13 months.
        # Far fewer means a download failed; far more means a filter broke.
        self.assertGreaterEqual(len(self.wells), 150)
        self.assertLessEqual(len(self.wells), 900)
        recorder = [w for w in self.wells if w.startswith("MO005-")]
        # The Missouri Geological Survey network has about 150 wells.
        self.assertGreaterEqual(len(recorder), 100)

    def test_only_contract_fields(self):
        for feature in self.data["features"]:
            self.assertEqual(set(feature["properties"]), FIELDS, feature["properties"]["id"])

    def test_no_column_went_blank(self):
        check_no_column_went_blank(self, obs_wells.OUTPUT_FILE)

    def test_no_private_fields(self):
        for feature in self.data["features"]:
            for name in feature["properties"]:
                for word in FORBIDDEN_FIELD_WORDS:
                    self.assertFalse(name.lower().startswith(word) or f"_{word}" in name.lower(),
                                     f"field {name} looks private")

    def test_fields(self):
        west, south, east, north = MISSOURI_AREA_BBOX
        for feature in self.data["features"]:
            p = feature["properties"]
            self.assertTrue(p["id"].startswith(("MO005-", "USGS-")), p)
            self.assertTrue(p["name"], p)
            # Depth to water: a number; a few artesian wells can be slightly above ground.
            self.assertIsInstance(p["level_ft"], (int, float), p)
            self.assertTrue(-50 < p["level_ft"] < 2000, p)
            date.fromisoformat(p["level_date"])
            self.assertIn(p["trend"], TRENDS, p)
            if p["change_30d_ft"] is None:
                self.assertEqual(p["trend"], "Not enough data", p)
            else:
                expected = ("Steady" if abs(p["change_30d_ft"]) < obs_wells.STEADY_FEET
                            else "Rising" if p["change_30d_ft"] > 0 else "Falling")
                self.assertEqual(p["trend"], expected, p)
            if p["percentile"] is None:
                self.assertIsNone(p["percentile_class"], p)
            else:
                self.assertTrue(0 <= p["percentile"] <= 100, p)
                self.assertEqual(p["percentile_class"], percentile_class(p["percentile"]), p)
            lon, lat = feature["geometry"]["coordinates"]
            self.assertTrue(west <= lon <= east and south <= lat <= north, p)

    def test_recorder_wells_have_trends(self):
        # Recorder wells report daily, so nearly all should have a 30-day change.
        recorder = [f for f in self.data["features"] if f["properties"]["id"].startswith("MO005-")
                    and f["properties"]["level_date"] >= self.data["metadata"]["data_date"]]
        with_change = [f for f in recorder if f["properties"]["change_30d_ft"] is not None]
        self.assertGreaterEqual(len(with_change), len(recorder) * 0.8)

    def test_dates(self):
        # Refreshed every day, plus 2 days of slack for missed runs.
        self.assertLess(age_days(self.data), obs_wells.REFRESH_DAYS + 2)
        data_date = date.fromisoformat(self.data["metadata"]["data_date"])
        self.assertLessEqual(download_day(self.data) - data_date,
                             timedelta(days=obs_wells.REFRESH_DAYS + 2))
        oldest_allowed = download_day(self.data) - timedelta(days=obs_wells.HAND_MEASURED_WITHIN_DAYS + 2)
        for feature in self.data["features"]:
            self.assertGreaterEqual(date.fromisoformat(feature["properties"]["level_date"]),
                                    oldest_allowed)

    def test_known_well(self):
        # Independence (Jackson County), a long-running Missouri Geological Survey
        # well. One silent well is not a bad file, and the others must not wait
        # for it, so the build only warns when it is missing.
        well = self.wells.get(obs_wells.SANITY_WELL)
        if well is None:
            self.skipTest(f"{obs_wells.SANITY_WELL} is not listed: USGS has sent no reading for it")
        self.assertEqual(well["properties"]["county"], "Jackson County, MO")
        self.assertTrue(well["properties"]["in_missouri"])

    def test_file_size(self):
        self.assertLess((DATA_DIR / obs_wells.OUTPUT_FILE).stat().st_size, 5_000_000)

    def test_in_missouri(self):
        # The outline test is the rule, so every well must match it.
        shapes = load_missouri_shapes()
        for well, feature in self.wells.items():
            in_missouri = feature["properties"]["in_missouri"]
            self.assertIsInstance(in_missouri, bool, well)
            lon, lat = feature["geometry"]["coordinates"]
            self.assertEqual(in_missouri, is_in_missouri(lon, lat, shapes), well)
        # In December 2026, 283 of 427 wells were inside Missouri.
        inside = sum(1 for f in self.wells.values() if f["properties"]["in_missouri"])
        self.assertGreaterEqual(inside, 150)
        self.assertLess(inside, len(self.wells))
        # A USGS well in Jackson County, Kansas, when listed.
        kansas = self.wells.get("USGS-391644095505601")
        if kansas:
            self.assertFalse(kansas["properties"]["in_missouri"])
            self.assertEqual(kansas["properties"]["county"], "Jackson County, KS")

    def test_county_names_carry_the_state(self):
        # "Adair County, MO" and "Adair County, OK", never a bare "Adair County".
        for well, feature in self.wells.items():
            county = feature["properties"]["county"]
            if county is not None:
                self.assertRegex(county, r"^[^,]+, [A-Z]{2}$", well)


class TestObsWellsGroundwaterTab(unittest.TestCase):
    """The fields and files added for the hub's Groundwater tab."""

    @classmethod
    def setUpClass(cls):
        cls.data = load(obs_wells.OUTPUT_FILE)
        cls.features = cls.data["features"]
        cls.data_date = cls.data["metadata"]["data_date"]
        cls.retrieved = datetime.strptime(cls.data["metadata"]["retrieved_utc"],
                                          "%Y-%m-%dT%H:%M:%SZ").date()
        # Recorder wells that reported on the data date.
        cls.current_recorders = [f["properties"] for f in cls.features
                                 if f["properties"]["id"].startswith("MO005-")
                                 and f["properties"]["level_date"] == cls.data_date]

    def test_field_values(self):
        for feature in self.features:
            p = feature["properties"]
            if p["aquifer"] is not None:
                self.assertIsInstance(p["aquifer"], str, p)
                self.assertTrue(p["aquifer"].strip(), p)
            for field in LOOKBACK_FIELDS:
                if p[field] is not None:
                    self.assertIsInstance(p[field], (int, float), p)
                    self.assertTrue(-50 < p[field] < 2000, p)
            self.assertIn(p["data_status"], STATUSES, p)
            # Current means the latest reading is at most 14 days old (one
            # day of slack either way for the time zone).
            age = (self.retrieved - date.fromisoformat(p["level_date"])).days
            if p["data_status"] == "Current":
                self.assertLessEqual(age, obs_wells.CURRENT_WITHIN_DAYS + 1, p)
            else:
                self.assertGreaterEqual(age, obs_wells.CURRENT_WITHIN_DAYS - 1, p)
            if p["huc8"] is not None:
                self.assertRegex(p["huc8"], r"^\d{8}$", p)
            if p["river_basin"] is not None:
                # "Name (1234)", where 1234 is the first 4 digits of huc8.
                match = re.fullmatch(r".+ \((\d{4})\)", p["river_basin"])
                self.assertIsNotNone(match, p)
                self.assertEqual(match.group(1), p["huc8"][:4], p)

    def test_coverage(self):
        # In December 2026: 412 of 427 wells had an aquifer and 426 a watershed.
        count = len(self.features)
        with_aquifer = sum(1 for f in self.features if f["properties"]["aquifer"])
        with_huc8 = sum(1 for f in self.features if f["properties"]["huc8"])
        with_basin = sum(1 for f in self.features if f["properties"]["river_basin"])
        self.assertGreaterEqual(with_aquifer, count * 0.8)
        self.assertGreaterEqual(with_huc8, count * 0.9)
        self.assertGreaterEqual(with_basin, count * 0.9)

    def test_lookbacks(self):
        # "Today" is the data date, so a well read on that day shows the
        # same depth in level_ft and lb_today.
        for feature in self.features:
            p = feature["properties"]
            if p["level_date"] == self.data_date:
                self.assertEqual(p["lb_today"], p["level_ft"], p)
        # Recorder wells report daily, so nearly all have every lookback
        # except where a recorder is new or had a gap.
        self.assertGreaterEqual(len(self.current_recorders), 100)
        for field in LOOKBACK_FIELDS:
            filled = sum(1 for p in self.current_recorders if p[field] is not None)
            self.assertGreaterEqual(filled, len(self.current_recorders) * 0.8, field)

    def test_history_files(self):
        listed = {f["properties"]["id"]: f["properties"] for f in self.features}
        files = {path.stem: path for path in HISTORY_FOLDER.glob("*.json")}
        # Most recorder wells have one; no file is left for a well no longer listed.
        with_file = sum(1 for p in self.current_recorders if p["id"] in files)
        self.assertGreaterEqual(with_file, len(self.current_recorders) * 0.9)
        self.assertTrue(set(files) <= set(listed), set(files) - set(listed))

        oldest = self.retrieved - timedelta(days=HISTORY_DAYS + 1)
        total_bytes = 0
        for well, path in files.items():
            total_bytes += path.stat().st_size
            with open(path, encoding="utf-8") as f:
                document = json.load(f)
            metadata = document["metadata"]
            for key in ("source", "publisher", "source_url", "retrieved_utc", "record_count",
                        "data_date", "unit", "label"):
                self.assertIn(key, metadata, well)
            self.assertEqual(metadata["unit"], "ft", well)
            series = document["series"]
            self.assertEqual(metadata["record_count"], len(series), well)
            self.assertTrue(series, well)
            days = [date.fromisoformat(day) for day, _ in series]
            self.assertEqual(days, sorted(set(days)), well)  # one value per day, in order
            self.assertGreaterEqual(days[0], oldest, well)
            self.assertLessEqual(days[-1], self.retrieved, well)
            self.assertEqual(metadata["data_date"], series[-1][0], well)
            for _, value in series:
                self.assertIsInstance(value, (int, float), well)
                self.assertTrue(-50 < value < 2000, well)
            # A recorder well read on the data date ends its history on that reading.
            p = listed[well]
            if p["id"].startswith("MO005-") and p["level_date"] == self.data_date:
                self.assertEqual(series[-1], [p["level_date"], p["level_ft"]], well)
        self.assertLess(total_bytes, MAX_HISTORY_BYTES)

    def test_known_well_history(self):
        # A recorder well has nearly a full 400 days: this one if it reports, and most of the others.
        days = {}
        for path in HISTORY_FOLDER.glob("*.json"):
            with open(path, encoding="utf-8") as f:
                days[path.stem] = json.load(f)["metadata"]["record_count"]
        self.assertGreater(statistics.median(days.values()), 300)
        if any(p["id"] == obs_wells.SANITY_WELL for p in self.current_recorders):
            self.assertIn(obs_wells.SANITY_WELL, days)


class TestNewestReading(unittest.TestCase):
    """Which reading a well shows, on made-up wells (no download)."""

    TODAY = date(2026, 12, 31)

    def shown(self, recorder_days_ago, hand_days_ago):
        """
        (who took it, days ago, 30-day change) for a well whose recorder read
        90 ft every day until recorder_days_ago, then 91 ft on its last day,
        and that was measured by hand at 80 ft.
        """
        last_day = self.TODAY - timedelta(days=recorder_days_ago)
        values = {last_day - timedelta(days=n): 90.0 for n in range(1, 100)}
        values[last_day] = 91.0
        daily = {"USGS-1": {"00003": {"time_series_id": "q", "values": values}}}
        hand = {"USGS-1": {"value": 80.0, "date": self.TODAY - timedelta(days=hand_days_ago),
                           "time_series_id": None, "change": None}} if hand_days_ago is not None else {}
        reading = obs_wells.newest_readings(
            obs_wells.recorder_levels(daily, self.TODAY),
            obs_wells.recorder_levels(daily, self.TODAY, obs_wells.HAND_MEASURED_WITHIN_DAYS), hand).get("USGS-1")
        return reading and ("recorder" if reading["value"] == 91 else "hand",
                            (self.TODAY - reading["date"]).days, reading["change"])

    def test_stopped_recorder(self):
        # South Jefferson County: measured June 16, recorder until July 10, 2026.
        self.assertEqual(self.shown(174, 198), ("recorder", 174, -1.0))
        # Measured after the recorder stopped, or the same day: the hand measurement.
        self.assertEqual(self.shown(174, 100), ("hand", 100, None))
        self.assertEqual(self.shown(174, 174), ("hand", 174, None))

    def test_reporting_recorder(self):
        self.assertEqual(self.shown(1, 0), ("recorder", 1, -1.0))  # a near tie
        self.assertEqual(self.shown(20, 3), ("hand", 3, None))

    def test_stopped_recorder_alone_is_not_listed(self):
        self.assertIsNone(self.shown(174, None))
        self.assertIsNone(self.shown(450, None))


class TestBuildOnMadeUpAnswers(unittest.TestCase):
    """
    build() from end to end on made-up USGS answers for 120 wells with a
    recorder and 200 measured by hand in October. Today is January 1, 2027.
    """

    TODAY, YESTERDAY = date(2027, 1, 1), date(2026, 12, 31)
    RECORDERS = [f"MO005-{n:015d}" for n in range(1, 121)]
    BY_HAND = [f"USGS-{n:015d}" for n in range(1, 201)]
    NEWEST, ALL_BY_HAND, PLACES = ("latest-field-measurements", "field-measurements", "monitoring-locations")

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.saved = None

        def save(name, features, source):
            self.saved = {"metadata": {"data_date": None, "retrieved_utc": "2027-01-01T11:47:00Z"},
                          "features": features}
            return Path(name)

        for patch in (mock.patch.multiple(
                          obs_wells, central_today=lambda: self.TODAY, day_of_year_normals=lambda *asked: {},
                          national_aquifer_names=lambda today: {}, load_watersheds=lambda today: [],
                          watershed_labels=lambda *asked: {"river_basin": None, "huc8": None},
                          load_missouri_shapes=lambda: [], is_in_missouri=lambda *asked: True,
                          write_geojson=save, write_history_files=lambda *asked: (0, 0),
                          add_data_date=lambda path, day: self.saved["metadata"].update(data_date=day)),
                      mock.patch.multiple(usgs_water_data, CACHE_DIR=Path(folder.name), PAUSE_SECONDS=0),
                      mock.patch("builtins.print")):
            patch.start()
            self.addCleanup(patch.stop)

    def reading(self, well, day, value="90.00"):
        """One USGS record of a depth to water."""
        return {"properties": {"monitoring_location_id": well, "time": day.isoformat(), "value": value,
                               "statistic_id": "00003", "time_series_id": "q"}}

    def usgs(self, url):
        """A healthy answer to one request."""
        asked = urllib.parse.parse_qs(urllib.parse.urlparse(url).query)
        collection = url.split("/collections/")[1].split("/")[0]
        if collection == "daily":
            days = [self.YESTERDAY - timedelta(days=n) for n in range(60)]
            return {"features": [self.reading(well, day) for well in self.RECORDERS for day in days]}
        if collection == self.PLACES:
            return {"features": [{"id": well, "geometry": {"coordinates": [-92.5, 38.5]},
                                  "properties": {"monitoring_location_name": f"Well {well}", "state_code": "29",
                                                 "county_name": "Cole County", "site_type_code": "GW"}}
                                 for well in asked["id"][0].split(",")]}
        records = [self.reading(well, date(2026, 10, 20), "80.00") for well in self.BY_HAND]
        if collection == self.ALL_BY_HAND:
            records += [self.reading(well, date(2026, 4, 20), "70.00") for well in self.BY_HAND]
        return {"features": records}

    def build(self, answer=None, last=()):
        """
        Run build() and return {well: its fields}. answer(collection, healthy
        answer) is what USGS sends; None is "not found" or an empty reply.
        """
        self.saved = None

        def fetch(url):
            healthy = self.usgs(url)
            return answer(url.split("/collections/")[1].split("/")[0], healthy) if answer else healthy

        with mock.patch.object(usgs_water_data, "fetch_json_polite", fetch), \
                mock.patch.object(obs_wells, "last_file_wells", lambda: list(last)):
            obs_wells.build()
        return {f["properties"]["id"]: f["properties"] for f in self.saved["features"]}

    def test_a_missing_or_empty_answer_keeps_the_last_file(self):
        last = self.build().values()
        self.assertEqual(len(last), 320)
        no_page, no_records = None, {"features": []}
        for collection in (self.NEWEST, self.ALL_BY_HAND, self.PLACES, "daily"):
            for bad in (no_page, no_records):
                with self.subTest(collection=collection, answer=bad), self.assertRaises(RuntimeError):
                    self.build(lambda name, healthy: bad if name == collection else healthy, last)
                self.assertIsNone(self.saved)

    def test_one_lost_request_for_names_keeps_the_last_file(self):
        # The names of 320 wells take four requests. The last one is for 20 wells.
        last = self.build().values()
        for lost in range(4):
            for bad in (None, {"features": []}):
                asked = []

                def answer(name, healthy):
                    asked.extend([name] if name == self.PLACES else [])
                    return bad if name == self.PLACES and len(asked) == lost + 1 else healthy
                with self.subTest(lost=lost, answer=bad), self.assertRaises(RuntimeError):
                    self.build(answer, last)
                self.assertIsNone(self.saved)

    def test_wells_measured_lately_still_count(self):
        # In October 2026 USGS measured 54 wells in one week. Those then have a
        # level for the data date, and none of them is gone.
        last = self.build().values()
        lately = [self.reading(well, self.YESTERDAY, "81.00") for well in self.BY_HAND[:60]]
        wells = self.build(lambda name, healthy: {"features": lately + healthy["features"]}
                           if name in (self.NEWEST, self.ALL_BY_HAND) else healthy, last)
        self.assertEqual(len(wells), 320)
        self.assertEqual(wells[self.BY_HAND[0]]["lb_today"], 81)

    def test_an_impossible_depth_is_left_out(self):
        # One broken number costs that well that day, not the whole file.
        recorder, by_hand = self.RECORDERS[0], self.BY_HAND[0]

        def answer(name, healthy):
            for record in healthy["features"] if name != self.PLACES else []:
                p = record["properties"]
                if (p["monitoring_location_id"], p["time"]) in ((recorder, "2026-12-31"), (by_hand, "2026-10-20")):
                    p["value"] = "9999"
            return healthy
        wells = self.build(answer, self.build().values())
        self.assertEqual((wells[recorder]["level_ft"], wells[recorder]["level_date"]), (90, "2026-12-30"))
        self.assertEqual((wells[by_hand]["level_ft"], wells[by_hand]["level_date"]), (70, "2026-04-20"))
        self.assertEqual(len(wells), 320)
        for case, names in ((TestObsWells, ("test_only_contract_fields", "test_fields")),
                            (TestObsWellsGroundwaterTab, ("test_field_values",))):
            for name in names:
                test = case(name)
                test.data, test.features = self.saved, self.saved["features"]
                test.data_date, test.retrieved = "2026-12-31", self.TODAY
                getattr(test, name)()


if __name__ == "__main__":
    unittest.main()
