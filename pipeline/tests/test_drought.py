"""
Checks on the three drought files. If any check fails, this source keeps its
last good files.

  counts - all 115 Missouri counties; at most one area per drought level
  fields - exactly the contract's fields, percents that add up
  dates  - the map is this week's or last week's
  agreement - the map and the county table describe the same week, and a
              county with no drought at all is outside every drought area
  Drought tab - each level alone adds up to 100, the main category, the
              Drought Severity and Coverage Index and the changes follow
              from the numbers, and the Missouri weekly file covers about
              two years
  headlines - "main drought category" wording (None when most of the
              county has none), dates written "Dec 15, 2026", changes to
              1 decimal and never -0.0
  new maps - a map is used only once it is released and all its parts are
              there, a Thursday run acts only on a newer one, and the files
              never go back to an older one
  reference week - the map of Dec 15, 2026: Taney County improved (its
              D4 share fell from 84% to 51%) and St. Louis County reads
              None; checked only while that map is the latest
"""

import math
import re
import unittest
from datetime import date, datetime, timedelta
from pathlib import Path
from unittest import mock

from pipeline.common import DATA_DIR
from pipeline.hub_tabs import sentence_date
from pipeline.sources import drought
from pipeline.tests.helpers import age_days, download_day, load

COUNTY_FIELDS = {"none", "d0", "d1", "d2", "d3", "d4", "map_date",
                 # Added for the hub's Drought tab.
                 "county_name", "climate_division",
                 "cat_none", "cat_d0", "cat_d1", "cat_d2", "cat_d3", "cat_d4",
                 "d1_d4_pct", "dm_class", "dm_label", "change_4wk", "change_12wk",
                 "trend_4wk", "headline",
                 # Added for the map-first overview: Drought Severity and Coverage Index.
                 "dsci", "dsci_4wk_ago", "dsci_change_4wk"}
CATEGORIES = ("cat_none", "cat_d0", "cat_d1", "cat_d2", "cat_d3", "cat_d4")
LEVELS = ("none", "d0", "d1", "d2", "d3", "d4")

# The Drought Monitor is weekly (map dated Tuesday, released Thursday), so a
# map can be up to 9 days old just before the next release; 10 allows a
# short delay.
MAX_MAP_AGE_DAYS = 10


class TestDroughtByCounty(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.data = load(drought.COUNTY_FILE)
        cls.counties = cls.data["data"]

    def test_count(self):
        # 114 counties plus the independent City of St. Louis.
        self.assertEqual(len(self.counties), 115)
        self.assertEqual(self.data["metadata"]["record_count"], 115)

    def test_fields(self):
        for geoid, row in self.counties.items():
            self.assertRegex(geoid, r"^29\d{3}$")
            self.assertEqual(set(row), COUNTY_FIELDS, geoid)
            for level in ("none", "d0", "d1", "d2", "d3", "d4"):
                self.assertIsInstance(row[level], (int, float), geoid)
                self.assertTrue(0 <= row[level] <= 100, (geoid, row))
            # Cumulative: each level includes the worse ones, so they never rise.
            self.assertTrue(row["d0"] >= row["d1"] >= row["d2"] >= row["d3"] >= row["d4"],
                            (geoid, row))
            self.assertAlmostEqual(row["none"] + row["d0"], 100, delta=0.1, msg=geoid)
            self.assertEqual(row["map_date"], self.data["metadata"]["data_date"])

    def test_dates(self):
        self.assertLess(age_days(self.data), drought.REFRESH_DAYS + 2)
        map_date = date.fromisoformat(self.data["metadata"]["data_date"])
        self.assertLessEqual(download_day(self.data) - map_date, timedelta(days=MAX_MAP_AGE_DAYS))
        # Drought Monitor maps are always dated on a Tuesday.
        self.assertEqual(map_date.weekday(), 1)


class TestDroughtTabFields(unittest.TestCase):
    """The per-county fields added for the hub's Drought tab."""

    @classmethod
    def setUpClass(cls):
        cls.data = load(drought.COUNTY_FILE)
        cls.counties = cls.data["data"]

    def test_each_level_alone(self):
        for geoid, row in self.counties.items():
            for key in CATEGORIES:
                self.assertIsInstance(row[key], (int, float), geoid)
                self.assertTrue(0 <= row[key] <= 100, (geoid, row))
            # Each level alone: the six shares cover the whole county once.
            self.assertAlmostEqual(sum(row[key] for key in CATEGORIES), 100, delta=0.5, msg=geoid)
            d1_d4 = row["cat_d1"] + row["cat_d2"] + row["cat_d3"] + row["cat_d4"]
            self.assertAlmostEqual(row["d1_d4_pct"], d1_d4, delta=0.05, msg=geoid)
            # The same week's cumulative D1-or-worse share says the same.
            self.assertAlmostEqual(row["d1_d4_pct"], row["d1"], delta=0.5, msg=geoid)

    def test_main_category(self):
        for geoid, row in self.counties.items():
            self.assertIn(row["dm_class"], range(-1, 5), geoid)
            self.assertEqual(row["dm_label"], drought.DM_LABELS[row["dm_class"]], geoid)
            # None, D0, D1, D2, D3, D4 in order: position 0 is class -1.
            shares = [row[key] for key in CATEGORIES]
            main = shares[row["dm_class"] + 1]
            # The main category covers the most area, None included, and
            # nothing worse covers as much (ties go to the worse category).
            self.assertEqual(main, max(shares), geoid)
            self.assertTrue(all(share < main for share in shares[row["dm_class"] + 2:]), geoid)
            if row["cat_none"] > 50:
                self.assertEqual(row["dm_class"], -1, geoid)

    def test_severity_index(self):
        # Drought Severity and Coverage Index: the sum of the cumulative
        # percents in D0 or worse ... D4, a whole number from 0 to 500.
        for geoid, row in self.counties.items():
            cumulative = [sum(row[f"cat_d{n}"] for n in range(start, 5)) for start in range(5)]
            self.assertIsInstance(row["dsci"], int, geoid)
            self.assertTrue(0 <= row["dsci"] <= 500, (geoid, row["dsci"]))
            self.assertAlmostEqual(row["dsci"], sum(cumulative), delta=0.51, msg=geoid)
            # The same week's published cumulative shares give the same index.
            published = row["d0"] + row["d1"] + row["d2"] + row["d3"] + row["d4"]
            self.assertAlmostEqual(row["dsci"], published, delta=1.5, msg=geoid)
            if row["dsci_4wk_ago"] is None:
                self.assertIsNone(row["dsci_change_4wk"], geoid)
                self.assertIsNone(row["trend_4wk"], geoid)
                continue
            self.assertTrue(0 <= row["dsci_4wk_ago"] <= 500, geoid)
            self.assertEqual(row["dsci_change_4wk"], row["dsci"] - row["dsci_4wk_ago"], geoid)
            expected = ("Worse" if row["dsci_change_4wk"] > drought.TREND_INDEX_POINTS
                        else "Better" if row["dsci_change_4wk"] < -drought.TREND_INDEX_POINTS
                        else "No change")
            self.assertEqual(row["trend_4wk"], expected, geoid)

    def test_severity_index_rule(self):
        # Made-up shares, so the rule is checked whatever this week's map shows.
        all_d4 = {"none": 0, "d0": 0, "d1": 0, "d2": 0, "d3": 0, "d4": 100}
        self.assertEqual(drought.severity_index(all_d4), 500)
        clear = {"none": 100, "d0": 0, "d1": 0, "d2": 0, "d3": 0, "d4": 0}
        self.assertEqual(drought.severity_index(clear), 0)
        # D3 deepening to D4 raises the index although D1 to D4 stays 100%.
        d3 = {"none": 0, "d0": 0, "d1": 0, "d2": 0, "d3": 100, "d4": 0}
        self.assertEqual(drought.severity_index(d3), 400)
        self.assertEqual(drought.trend_word(500 - 400), "Worse")
        self.assertEqual(drought.trend_word(-5), "No change")   # 5 points is not more than 5
        self.assertEqual(drought.trend_word(-6), "Better")
        self.assertIsNone(drought.trend_word(None))

    def test_changes_and_labels(self):
        divisions = set(drought.CLIMATE_DIVISION_NAMES.values())
        for geoid, row in self.counties.items():
            self.assertTrue(row["county_name"], geoid)
            self.assertTrue(row["headline"] and row["headline"].startswith(row["county_name"]), geoid)
            if row["climate_division"] is not None:
                match = re.fullmatch(r"(.+) \(([1-6])\)", row["climate_division"])
                self.assertIsNotNone(match, geoid)
                self.assertIn(match.group(1), divisions, geoid)
            for key in ("change_4wk", "change_12wk"):
                if row[key] is not None:
                    self.assertTrue(-100.01 <= row[key] <= 100.01, (geoid, row))
            # trend_4wk follows the severity index (see test_severity_index).
            self.assertIn(row["trend_4wk"], ("Worse", "Better", "No change", None), geoid)

    def test_changes_are_tidy(self):
        # 1 decimal, and a change that rounds to nothing is 0.0, never -0.0.
        for geoid, row in self.counties.items():
            for key in ("change_4wk", "change_12wk"):
                value = row[key]
                if value is None:
                    continue
                self.assertEqual(value, round(value, 1), (geoid, key, value))
                if value == 0:
                    self.assertEqual(math.copysign(1, value), 1, (geoid, key, "-0.0"))
        # Made-up numbers: a tiny fall rounds to 0.0, not -0.0.
        tiny_fall = drought.change_since(10.0, 10.04)
        self.assertEqual(tiny_fall, 0.0)
        self.assertEqual(math.copysign(1, tiny_fall), 1)
        self.assertEqual(drought.change_since(30.12, 38.64), -8.5)
        self.assertIsNone(drought.change_since(5.0, None))

    def test_headlines(self):
        map_date = self.data["metadata"]["data_date"]
        for geoid, row in self.counties.items():
            headline = row["headline"]
            # Dates in sentences are written the way the site shows them.
            self.assertIn(sentence_date(map_date), headline, geoid)
            self.assertIsNone(re.search(r"\d{4}-\d{2}-\d{2}", headline), headline)
            self.assertNotIn("largest category", headline, geoid)
            self.assertNotIn("(D0 to D4) is", headline, geoid)   # the old wording
            self.assertIn(f"Drought Severity and Coverage Index (0 to 500, higher is worse): "
                          f"{row['dsci']}", headline, geoid)
            if row["cat_none"] >= 100:
                self.assertIn("no drought or abnormal dryness", headline, geoid)
            elif row["dm_class"] == -1:
                self.assertIn("main drought category is None (no drought or abnormal dryness), "
                              f"covering {drought.percent_text(row['cat_none'])} of the county",
                              headline, geoid)
            else:
                main_share = row["cat_d" + str(row["dm_class"])]
                self.assertIn(f"main drought category is {row['dm_label']}, covering "
                              f"{drought.percent_text(main_share)} of the county", headline, geoid)
                self.assertIn(f"{drought.percent_text(row['cat_none'])} has no drought", headline, geoid)
            # A sliver is never written as 0.0% or 100.0% of the main category.
            self.assertNotIn("covering 0.0%", headline, geoid)

    def test_coverage(self):
        # NOAA's county list and the earlier maps were there in December 2026.
        for key in ("climate_division", "change_4wk", "change_12wk", "dsci_4wk_ago"):
            filled = sum(1 for row in self.counties.values() if row[key] is not None)
            self.assertGreaterEqual(filled, 110, key)

    def test_main_category_rule(self):
        # Made-up shares, so the rule is checked whatever this week's map shows.
        none = {"none": 100, "d0": 0, "d1": 0, "d2": 0, "d3": 0, "d4": 0}
        self.assertEqual(drought.main_category(none), -1)
        tie = {"none": 20, "d0": 40, "d1": 0, "d2": 40, "d3": 0, "d4": 0}
        self.assertEqual(drought.main_category(tie), 2)  # a tie goes to the worse category
        mostly_dry = {"none": 10, "d0": 50, "d1": 30, "d2": 10, "d3": 0, "d4": 0}
        self.assertEqual(drought.main_category(mostly_dry), 0)
        # A sliver of D0 in a county otherwise free of drought: None.
        sliver = {"none": 99.99, "d0": 0.01, "d1": 0, "d2": 0, "d3": 0, "d4": 0}
        self.assertEqual(drought.main_category(sliver), -1)
        # Half None, half D1: the tie goes to D1.
        half = {"none": 50, "d0": 0, "d1": 50, "d2": 0, "d3": 0, "d4": 0}
        self.assertEqual(drought.main_category(half), 1)

    def test_percent_text(self):
        self.assertEqual(drought.percent_text(8.04), "8.0%")
        self.assertEqual(drought.percent_text(0.01), "less than 0.1%")
        self.assertEqual(drought.percent_text(99.99), "more than 99.9%")
        self.assertEqual(drought.percent_text(100), "100.0%")
        self.assertEqual(drought.percent_text(0), "0.0%")
        # An exact half goes up, as on the page (percent() in site/js/components.js): Pulaski County's D3
        # share on the Dec 29, 2026 map was 70.25. Python's own rounding gives 70.2, 0.1 and 84.3.
        for value, text in ((70.25, "70.3%"), (0.15, "0.2%"), (84.35, "84.4%"), (70.24, "70.2%")):
            self.assertEqual(drought.percent_text(value), text)

    def test_an_index_of_exactly_a_half_goes_up(self):
        # Pemiscot County, Dec 1, 2026: 104.5, which the Drought Monitor's own table gives as 105.
        self.assertEqual(drought.severity_index({"none": 0, "d0": 95.5, "d1": 4.5, "d2": 0, "d3": 0, "d4": 0}), 105)
        self.assertEqual(drought.severity_index({"none": 20.2, "d0": 55.1, "d1": 24.7, "d2": 0, "d3": 0, "d4": 0}), 105)


class TestDroughtReferenceWeek(unittest.TestCase):
    """
    Known values on the Drought Monitor map of Dec 15, 2026, the week the
    severity index and the new main-category rule were added. Checked only
    while that map is the latest, so a new week's map never fails the run.
    """

    REFERENCE_MAP = "2026-12-15"

    @classmethod
    def setUpClass(cls):
        cls.data = load(drought.COUNTY_FILE)
        if cls.data["metadata"]["data_date"] != cls.REFERENCE_MAP:
            raise unittest.SkipTest(f"the latest map is not the reference map of {cls.REFERENCE_MAP}")
        cls.counties = cls.data["data"]

    def test_taney_county_improved(self):
        # Taney County's D4 share fell from 84.2% (Nov 17) to 50.8% (Dec 15),
        # the rest D3. Its D1-to-D4 share stayed 100%, so the old 4-week
        # change read 0.0 "No change"; the index sees the improvement.
        taney = self.counties["29213"]
        self.assertEqual(taney["dm_class"], 4)
        self.assertEqual(taney["change_4wk"], 0.0)
        self.assertEqual((taney["dsci_4wk_ago"], taney["dsci"]), (484, 451))
        self.assertLess(taney["dsci_change_4wk"], 0)
        self.assertEqual(taney["trend_4wk"], "Better")

    def test_stone_county_improved(self):
        # Stone County: D4 fell from 88.7% to 22.4%; index 489 to 411.
        stone = self.counties["29209"]
        self.assertEqual(stone["dsci_change_4wk"], -78)
        self.assertEqual(stone["trend_4wk"], "Better")

    def test_st_louis_county_reads_none(self):
        # 99.99% None and 0.01% D0: the old rule called it D0.
        st_louis = self.counties["29189"]
        self.assertEqual(st_louis["dm_class"], -1)
        self.assertEqual(st_louis["dm_label"], "None")
        self.assertTrue(st_louis["headline"].startswith(
            "St. Louis County: main drought category is None"), st_louis["headline"])

    def test_boone_county(self):
        # 50.04% D0 against 49.96% None: D0 still covers the most.
        boone = self.counties["29019"]
        self.assertEqual(boone["dm_class"], 0)
        self.assertEqual((boone["dsci_4wk_ago"], boone["dsci"]), (150, 50))


class TestDroughtState(unittest.TestCase):
    """drought_state.json: Missouri's weekly shares for about two years."""

    @classmethod
    def setUpClass(cls):
        cls.data = load(drought.STATE_FILE)
        cls.weeks = cls.data["data"]
        cls.table = load(drought.COUNTY_FILE)

    def test_weeks(self):
        self.assertGreaterEqual(len(self.weeks), 90)
        self.assertLessEqual(len(self.weeks), drought.STATE_WEEKS)
        self.assertEqual(self.data["metadata"]["record_count"], len(self.weeks))
        days = [date.fromisoformat(week["map_date"]) for week in self.weeks]
        self.assertEqual(days, sorted(set(days)))  # oldest first, one entry per map
        for day in days:
            self.assertEqual(day.weekday(), 1)  # maps are dated Tuesdays

    def test_fields(self):
        for week in self.weeks:
            self.assertEqual(set(week), {"map_date", *LEVELS}, week)
            for key in LEVELS:
                self.assertIsInstance(week[key], (int, float), week)
                self.assertTrue(0 <= week[key] <= 100, week)
            self.assertAlmostEqual(sum(week[key] for key in LEVELS), 100, delta=0.5, msg=week)

    def test_same_week_as_table(self):
        self.assertEqual(self.data["metadata"]["data_date"], self.table["metadata"]["data_date"])
        self.assertEqual(self.weeks[-1]["map_date"], self.table["metadata"]["data_date"])
        self.assertLess(age_days(self.data), drought.REFRESH_DAYS + 2)


class TestNewestWholeMap(unittest.TestCase):
    """Which weekly map is used, on made-up statistics (no download)."""

    OLD, NEW = "2026-12-22", "2026-12-29"
    THURSDAY = date(2026, 12, 31)

    def setUp(self):
        full = {f"29{n:03d}": {} for n in range(drought.COUNTY_COUNT)}
        self.statistics = {"counties": {self.OLD: dict(full), self.NEW: dict(full)},
                           "levels": {self.OLD: dict(full), self.NEW: dict(full)},
                           "state": [{"map_date": self.OLD}, {"map_date": self.NEW}]}
        self.map_files = {self.OLD, self.NEW}
        for patch in (mock.patch.object(drought, "download_map", lambda day: {"map": day, "features": []} if day in self.map_files else None),
                      mock.patch("builtins.print")):
            patch.start()
            self.addCleanup(patch.stop)

    def newest(self, hour=7, minute=47, after=""):
        now = datetime.combine(self.THURSDAY, datetime.min.time()).replace(hour=hour, minute=minute)
        return drought.newest_whole_map(self.statistics, now, after)[0]

    def test_not_used_before_its_release(self):
        # The daily run, about 6:30 AM on Thursday: the files may be up, the map is not released.
        self.assertEqual(self.newest(6, 30), self.OLD)
        self.assertIsNone(self.newest(6, 30, after=self.OLD))
        self.assertEqual(self.newest(7, 30), self.NEW)

    def test_a_part_still_missing_keeps_the_map_before(self):
        whole = self.statistics
        for part, without in (("counties", {**whole["counties"], self.NEW: {"29001": {}}}),
                              ("levels", {self.OLD: whole["levels"][self.OLD]}),
                              ("state", whole["state"][:1])):
            with self.subTest(part=part):
                self.statistics = {**whole, part: without}
                self.assertEqual(self.newest(), self.OLD)
                self.assertIsNone(self.newest(after=self.OLD))
        self.statistics, self.map_files = whole, {self.OLD}
        self.assertEqual(self.newest(), self.OLD)
        self.assertIsNone(self.newest(after=self.OLD))

    def built(self, saved):
        """The map date build() writes to each file, when site/data/ holds the map of `saved`. Empty: it wrote nothing."""
        written = {}
        def fill(counties, *_):
            for row in counties.values():
                row.update({"dm_label": "None", "climate_division": None})
        with mock.patch.multiple(
                drought, saved_map_date=lambda: saved, central_now=lambda: datetime(2027, 1, 1, 6, 30),
                download_statistics=lambda today: self.statistics, add_hub_fields=fill,
                write_geojson=lambda name, *_, **__: Path(name), write_json=lambda name, *_, **__: Path(name),
                add_data_date=lambda path, day: written.update({path.name: day})):
            drought.build()
        return written

    def test_build_never_goes_back_to_an_older_map(self):
        # Friday: the site shows the new map, and one part of it is missing at the source for a while.
        every_file = (drought.MAP_FILE, drought.STATE_FILE, drought.COUNTY_FILE)
        whole = self.statistics
        self.assertEqual(self.built(saved=self.NEW), dict.fromkeys(every_file, self.NEW))
        outages = {
            "one county": ({**whole, "counties": {**whole["counties"], self.NEW: {"29001": {}}}}, {self.OLD, self.NEW}),
            "the week in the county table": ({**whole, "counties": {self.OLD: whole["counties"][self.OLD]}}, {self.OLD, self.NEW}),
            "the week level by level": ({**whole, "levels": {self.OLD: whole["levels"][self.OLD]}}, {self.OLD, self.NEW}),
            "Missouri's own row": ({**whole, "state": whole["state"][:1]}, {self.OLD, self.NEW}),
            "the national map": (whole, {self.OLD})}
        for missing, (self.statistics, self.map_files) in outages.items():
            with self.subTest(missing=missing):
                with self.assertRaisesRegex(RuntimeError, "missing at the source"):  # the saved files are kept (last_good.py)
                    self.built(saved=self.NEW)
                # A site that still shows the older map, or has none yet, gets the older one.
                for saved in (self.OLD, ""):
                    self.assertEqual(self.built(saved), dict.fromkeys(every_file, self.OLD))

    def test_a_thursday_run_acts_only_on_a_newer_map(self):
        now = datetime(2026, 12, 31, 7, 47)
        for saved, answer in ((self.OLD, True), (self.NEW, False), ("", True)):
            with self.subTest(saved=saved), mock.patch.multiple(
                    drought, saved_map_date=lambda: saved, central_now=lambda: now,
                    download_statistics=lambda today: self.statistics):
                self.assertIs(drought.newer_map_is_out(), answer)

    def test_build_with_no_map_at_all_writes_nothing(self):
        self.map_files = set()
        with mock.patch.object(drought, "download_statistics", lambda today: self.statistics), \
                mock.patch.object(drought, "central_now", lambda: datetime(2026, 12, 31, 7, 47)), \
                mock.patch.object(drought, "write_geojson") as write_map, self.assertRaises(RuntimeError):
            drought.build()
        write_map.assert_not_called()


class TestDroughtMap(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.data = load(drought.MAP_FILE)
        cls.table = load(drought.COUNTY_FILE)

    def test_levels(self):
        levels = [f["properties"]["dm"] for f in self.data["features"]]
        # At most one area per level, D0 to D4; none at all only if no drought nearby.
        self.assertEqual(len(levels), len(set(levels)))
        self.assertTrue(set(levels) <= {0, 1, 2, 3, 4}, levels)
        for feature in self.data["features"]:
            self.assertEqual(set(feature["properties"]), {"dm"})
            self.assertEqual(feature["geometry"]["type"], "MultiPolygon")

    def test_inside_the_area(self):
        west, south, east, north = drought.CLIP_BOX
        for feature in self.data["features"]:
            for polygon in feature["geometry"]["coordinates"]:
                for ring in polygon:
                    self.assertGreaterEqual(len(ring), 4)
                    self.assertEqual(ring[0], ring[-1])
                    for lon, lat in ring:
                        self.assertTrue(west - 1e-6 <= lon <= east + 1e-6
                                        and south - 1e-6 <= lat <= north + 1e-6)

    def test_same_week_as_table(self):
        self.assertEqual(self.data["metadata"]["data_date"], self.table["metadata"]["data_date"])
        self.assertLess(age_days(self.data), drought.REFRESH_DAYS + 2)

    def test_map_agrees_with_table(self):
        # A county entirely free of drought should sit outside every drought
        # area, and a county entirely in drought inside one. Checked at a
        # middle point of each county, if the county file is there.
        counties_path = DATA_DIR / "missouri_counties.geojson"
        if not counties_path.exists():
            self.skipTest("county outlines not built yet")
        counties = load("missouri_counties.geojson")
        areas = [f["geometry"]["coordinates"] for f in self.data["features"]]
        for county in counties["features"]:
            row = self.table["data"][county["properties"]["geoid"]]
            x, y = middle_point(county["geometry"])
            in_drought_area = any(inside_polygons(x, y, polygons) for polygons in areas)
            if row["none"] == 100:
                self.assertFalse(in_drought_area, county["properties"]["name"])
            if row["d0"] == 100:
                self.assertTrue(in_drought_area, county["properties"]["name"])

    def test_file_size(self):
        self.assertLess((DATA_DIR / drought.MAP_FILE).stat().st_size, 5_000_000)


def middle_point(geometry):
    """The average of the outline points of a county's largest part."""
    parts = ([geometry["coordinates"]] if geometry["type"] == "Polygon"
             else geometry["coordinates"])
    outline = max((part[0] for part in parts), key=len)
    return (sum(p[0] for p in outline) / len(outline),
            sum(p[1] for p in outline) / len(outline))


def inside_polygons(x, y, polygons):
    """True if (x, y) is inside any polygon (inside its outline, outside its holes)."""
    return any(inside_ring(x, y, polygon[0])
               and not any(inside_ring(x, y, hole) for hole in polygon[1:])
               for polygon in polygons)


def inside_ring(x, y, ring):
    """Even-odd test: count how many outline edges a line going east crosses."""
    inside = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
            inside = not inside
    return inside


if __name__ == "__main__":
    unittest.main()
