"""
Checks for the scenario parts of the survey: border and county distances,
wells by distance band, the Theis drawdown screening, the evidence board's
statute quotes, the saved review package, and files that may be missing.

Reference values were worked out separately from the engine:
  - Distances to the state line and county line: computed with the
    Shapely and pyproj libraries on the WGS84 ellipsoid (the line densified
    to 15 m), against the same simplified files the engine reads. The
    engine also measures on the WGS84 ellipsoid (Vincenty's method) and
    agrees with them to within 0.001 mile at all three points (December
    2026); the tests allow 0.1%, since the engine finds the nearest spot on
    each straight piece on a small flat map.
  - W(u): the standard table of the Theis well function (for example
    Wenzel, 1942; reproduced in most groundwater textbooks).
"""

import copy
import json
import math
import os
import re
import unittest
from pathlib import Path

from analysis import border, drawdown, evidence, flow, query, review, scenario, wells
from analysis.tests.saved_data import DATA

FIXTURES = Path(__file__).parent / "fixtures"
QUOTES_FILE = FIXTURES / "wpa_640_406_quotes.txt"

# Reference distances (miles) to the simplified state outline (missouri_outline.geojson), WGS84 geodesic.
CLAY_SITE = (39.1269, -94.4653)          # beside the Missouri River in Clay County
CLAY_SITE_TO_LINE = 6.7597
KC_DOWNTOWN = (39.0997, -94.5786)         # a point near Kansas City
KC_TO_LINE = 1.5340
WICHITA = (37.6872, -97.3301)             # an end use outside Missouri
WICHITA_TO_LINE = 148.6284
CLAY_SITE_TO_JACKSON_LINE = 0.0994       # on the simplified county lines


def load(names):
    """Read data files from the saved copy by name (only those that exist)."""
    return {name: json.loads((DATA / name).read_text()) for name in names if (DATA / name).exists()}


def survey_data(site, scenario_extra=None):
    """The data files the web page would download for a site (what is in the saved copy)."""
    indexes = {layer: json.loads((DATA / layer / "index.json").read_text()) for layer in query.GRID_LAYERS}
    files = query.files_needed(site["lat"], site["lon"], site["radius_mi"], indexes, scenario_extra)
    data = load(files)
    data.update({f"{layer}/index.json": index for layer, index in indexes.items()})
    return data


def point(label, role, lat, lon):
    """One scenario point, as the scenario step makes them."""
    return {"label": label, "role": role, "lat": lat, "lon": lon}


class TestBorderDistances(unittest.TestCase):
    """Distances to the state line against values worked out separately."""

    @classmethod
    def setUpClass(cls):
        # Only the simplified files: the detailed Census line is tested separately.
        cls.data = load(["missouri_outline.geojson", "missouri_counties.geojson"])

    def check(self, lat, lon, expected, inside, role="withdrawal"):
        """Measure one point and compare it with the reference distance (0.1% allowed) and side."""
        result = border.check_points([point("P", role, lat, lon)], self.data)
        found = result["points"][0]
        self.assertAlmostEqual(found["miles_to_line"], expected, delta=expected * 0.001 + 0.005)
        self.assertEqual(found["inside_missouri"], inside)
        return result

    def test_point_near_kansas_city(self):
        self.check(*KC_DOWNTOWN, KC_TO_LINE, True)

    def test_clay_county_site(self):
        result = self.check(*CLAY_SITE, CLAY_SITE_TO_LINE, True)
        self.assertTrue(result["line_approximate"])  # the simplified outline was used, and says so

    def test_end_use_outside_missouri(self):
        result = self.check(*WICHITA, WICHITA_TO_LINE, False, role="end_use")
        self.assertIsNone(result["points"][0]["county"])
        self.assertEqual(result["outside"], [])  # an end use may be anywhere

    def test_distance_to_a_known_line(self):
        # A straight east-west line along 39 degrees north: a point 0.1 degree north of it
        # is 6.8982 miles away on the WGS84 ellipsoid (pyproj.Geod("WGS84").inv from
        # (-94.0, 39.1) to (-94.0, 39.0): 11,101.6 m). A round earth would say 6.909.
        data = {"missouri_line.geojson": {"metadata": {}, "features": [{"geometry": {
            "type": "LineString", "coordinates": [[-95.0, 39.0], [-93.0, 39.0]]}}]}}
        line = border.state_line(data)
        miles, spot = border.distance_to_index(39.1, -94.0, line["bundles"])
        self.assertAlmostEqual(miles, 6.8982, places=3)
        self.assertAlmostEqual(spot[0], -94.0, places=4)
        self.assertFalse(line["approximate"])

    def test_near_threshold_flag(self):
        data = {"missouri_line.geojson": {"metadata": {}, "features": [{"geometry": {
            "type": "LineString", "coordinates": [[-95.0, 39.0], [-93.0, 39.0]]}}]}}
        degrees_for = lambda miles: miles / (math.pi / 180 * 3958.8)
        for miles, near in ((29.5, True), (30.9, True), (28.5, False), (31.5, False)):
            result = border.check_points([point("P", "end_use", 39.0 + degrees_for(miles), -94.0)], data)
            self.assertEqual(result["points"][0]["near_threshold"], near, miles)

    def test_detailed_line_is_used_when_present(self):
        if not (DATA / "missouri_line.geojson").exists():
            self.skipTest("missouri_line.geojson is not in the saved copy; the simplified outline is tested above")
        data = load(["missouri_line.geojson", "missouri_outline.geojson", "missouri_counties.geojson"])
        result = border.check_points([point("P", "withdrawal", *CLAY_SITE)], data)
        self.assertFalse(result["line_approximate"])
        self.assertAlmostEqual(result["points"][0]["miles_to_line"], CLAY_SITE_TO_LINE, delta=0.15)


class TestCountyLine(unittest.TestCase):
    """The county of a point and how close it is to a county line."""

    def test_clay_county_site_is_near_the_jackson_county_line(self):
        data = load(["missouri_outline.geojson", "missouri_counties.geojson"])
        found = border.check_points([point("P", "withdrawal", *CLAY_SITE)], data)["points"][0]
        self.assertEqual(found["county"], "Clay County")
        self.assertAlmostEqual(found["county_line_miles"], CLAY_SITE_TO_JACKSON_LINE, delta=0.002)
        self.assertTrue(found["near_county_line"])
        self.assertEqual(found["nearest_other_county"], "Jackson County")
        self.assertFalse(found["line_is_state_line"])

    def test_point_in_the_middle_of_a_county_is_not_flagged(self):
        data = load(["missouri_outline.geojson", "missouri_counties.geojson"])
        found = border.check_points([point("P", "withdrawal", 38.99, -92.31)], data)["points"][0]
        self.assertEqual(found["county"], "Boone County")
        self.assertGreater(found["county_line_miles"], 0.25)
        self.assertFalse(found["near_county_line"])

    def test_county_on_the_state_line_names_the_state_line(self):
        # Kansas City's West Bottoms, a few hundred feet from the Kansas line.
        data = load(["missouri_outline.geojson", "missouri_counties.geojson"])
        found = border.check_points([point("P", "withdrawal", 39.10, -94.605)], data)["points"][0]
        self.assertTrue(found["line_is_state_line"])

    def test_simplified_counties_are_labeled(self):
        data = load(["missouri_outline.geojson", "missouri_counties.geojson"])
        self.assertTrue(border.check_points([point("P", "withdrawal", *CLAY_SITE)], data)["county_approximate"])


class TestWellsByBand(unittest.TestCase):
    """Well records counted by distance band and type, out to 10 miles."""

    def test_bands_count_synthetic_records(self):
        # Records due north of a point at 0.5, 1.5, 3, 7 and 12 miles.
        lat, lon = 38.5, -92.5
        rows = []
        for miles, kind in ((0.5, "Domestic"), (1.5, "High Yield"), (3, "Domestic"), (7, "Multi-Family"),
                            (7.5, "Domestic"), (12, "Domestic")):
            rows.append([lat + miles / 69.09, lon, kind, 100, 20, 10, 2000])
        fields = ["lat", "lon", "type", "depth_ft", "water_level_ft", "yield_gpm", "year"]
        cells = {}
        for row in rows:
            cells.setdefault(query.cells_near(row[0], row[1], 0)[0], []).append(row)
        data = {"water_wells/index.json": {"fields": fields, "cells": {k: len(v) for k, v in cells.items()}}}
        data.update({f"water_wells/{k}.json": {"rows": v} for k, v in cells.items()})
        result = wells.wells_by_band({"lat": lat, "lon": lon}, data, {"county": None}, {"miles_to_line": 50})
        totals = [band["total"] for band in result["bands"]]
        self.assertEqual(totals, [1, 1, 1, 2])  # the 12-mile record is outside the 10-mile circle
        self.assertEqual(result["bands"][3]["counts"]["multi_family"], 1)
        self.assertEqual(result["bands"][1]["counts"]["high_yield"], 1)
        self.assertEqual(result["nearest"][0]["type"], "Domestic")
        self.assertAlmostEqual(result["nearest"][0]["dist_mi"], 0.5, delta=0.01)
        self.assertFalse(result["crosses_state_line"])

    def test_clay_county_site_bands_match_the_public_records(self):
        site = {"lat": CLAY_SITE[0], "lon": CLAY_SITE[1], "radius_mi": 2}
        data = survey_data(site)
        place = {"county": {"name": "Clay County", "geoid": "29047"}}
        result = wells.wells_by_band(site, data, place, {"miles_to_line": 6.7})
        self.assertEqual([b["total"] for b in result["bands"]], [1, 0, 13, 61])
        high = sum(b["counts"]["high_yield"] for b in result["bands"])
        domestic = sum(b["counts"]["domestic"] for b in result["bands"])
        self.assertEqual((high, domestic), (28, 47))
        self.assertEqual(sum(b["in_alluvium"]["high_yield"] for b in result["bands"]), 27)
        self.assertEqual(result["public_supply"], {"county": "Clay County", "count": 25})
        self.assertTrue(result["crosses_state_line"])

    def test_files_needed_include_ten_mile_well_squares(self):
        indexes = {layer: json.loads((DATA / layer / "index.json").read_text()) for layer in query.GRID_LAYERS}
        files = query.files_needed(CLAY_SITE[0], CLAY_SITE[1], 2, indexes)
        for key in query.cells_near(CLAY_SITE[0], CLAY_SITE[1], 10):
            if key in indexes["water_wells"]["cells"]:
                self.assertIn(f"water_wells/{key}.json", files)
        # Other grid layers stay at the radius.
        far = [k for k in query.cells_near(CLAY_SITE[0], CLAY_SITE[1], 10)
               if k not in query.cells_near(CLAY_SITE[0], CLAY_SITE[1], 2) and k in indexes["karst"]["cells"]]
        for key in far:
            self.assertNotIn(f"karst/{key}.json", files)


class TestTheis(unittest.TestCase):
    """The well function, the Theis drop and the river image well."""

    def test_well_function_matches_the_table(self):
        table = {1e-4: 8.6332, 1e-3: 6.3315, 0.01: 4.0379, 0.1: 1.8229, 0.5: 0.5598,
                 1.0: 0.2194, 2.0: 0.04890, 5.0: 0.001148}
        for u, expected in table.items():
            self.assertAlmostEqual(drawdown.well_function(u), expected, delta=expected * 2e-4 + 1e-6, msg=u)

    def test_theis_drop_is_q_over_4_pi_t_times_w(self):
        # 1,000 gpm for 1 day, T = 10,000 ft2/day, S = 0.0002, r = 100 ft.
        q = 1000 * 1440 / drawdown.GALLONS_PER_CUBIC_FOOT
        u = 100 ** 2 * 0.0002 / (4 * 10000 * 1)
        expected = q / (4 * math.pi * 10000) * drawdown.well_function(u)
        self.assertAlmostEqual(drawdown.drop_ft(100, None, q, 10000, 0.0002, 1), expected, places=9)
        self.assertAlmostEqual(u, 5e-5)
        # By hand from the table: W(5e-5) = 9.3263, Q / (4 pi T) = 192,506 / 125,664 = 1.5319 ft, s = 14.29 ft.
        self.assertAlmostEqual(drawdown.well_function(5e-5), 9.3263, places=3)
        self.assertAlmostEqual(expected, 14.29, places=2)

    def test_image_well_reduces_the_drop(self):
        q, t_value, s_value, a = 133_681, 5000, 0.15, 2600  # 1 MGD; river 2,600 ft away
        for r in (500, 2500, 5000):
            alone = drawdown.drop_ft(r, None, q, t_value, s_value, 180)
            with_river = drawdown.drop_ft(r, r + 2 * a, q, t_value, s_value, 180)
            self.assertLess(with_river, alone)
            self.assertGreater(with_river, 0)
        # On the river line itself (as far from the well as from its image) the drop is zero.
        self.assertAlmostEqual(drawdown.drop_ft(a, a, q, t_value, s_value, 180), 0.0, places=9)
        # After a very long time the transient form reaches the steady image-well form.
        steady = drawdown.drop_ft(2556, 2556 + 2 * a, q, t_value, s_value, "long term")
        late = drawdown.drop_ft(2556, 2556 + 2 * a, q, t_value, s_value, 1e7)
        self.assertAlmostEqual(late, steady, delta=0.01)

    def test_steady_image_well_matches_the_worked_value(self):
        # Directly inland at 0.484 mi, T = 5,000 ft2/day, river 2,600 ft: about 4.72 ft long term.
        r = 0.484 * 5280
        self.assertAlmostEqual(drawdown.drop_ft(r, r + 5200, 1e6 / 7.48052, 5000, 0.15, "long term"), 4.72, delta=0.01)


class TestDrawdownAtClayCountySite(unittest.TestCase):
    """The drawdown screening at the Clay County test site, with the real well records."""

    @classmethod
    def setUpClass(cls):
        site = {"lat": CLAY_SITE[0], "lon": CLAY_SITE[1], "radius_mi": 2, "gpd": 1_000_000}
        cls.site = site
        cls.data = survey_data(site, {"drawdown": True})
        cls.place = {"in_alluvium": True, "aquifer": None}
        cls.trace = {"river_name": "Missouri River"}

    def run_case(self, settings):
        """Run the screening with these drawdown settings."""
        found, problems = scenario.read_scenario({"drawdown": settings}, self.site["lat"], self.site["lon"], 1e6)
        self.assertEqual(problems, [])
        return drawdown.screening(self.site, found, self.place, self.trace, self.data)

    def test_default_case(self):
        result = self.run_case({"enabled": True})
        if not self.data.get("rivers.geojson"):
            self.skipTest("rivers.geojson is not in the saved copy")
        self.assertEqual(result["aquifer"], "Missouri River alluvium")
        self.assertEqual(result["days"], 180)
        self.assertTrue(result["river_boundary"])
        self.assertAlmostEqual(result["measured_river_ft"], 842, delta=15)
        nearest = result["section"]
        # 0.4855 mi on the WGS84 ellipsoid (pyproj.Geod); shown rounded to 0.49.
        self.assertAlmostEqual(nearest["distance_mi"], 0.4855, delta=0.01)
        self.assertLess(nearest["low_ft"], nearest["high_ft"])
        self.assertEqual(nearest["water_column_ft"], 52)
        graphic = drawdown.drawdown_graphic(result, self.data)
        self.assertEqual(graphic["label"], "Screening estimate with assumed aquifer values; not a finding")
        self.assertEqual([r["feet"] for r in graphic["rings"]], [4, 2, 1, 0.5])
        reach = [max(math.hypot(x, y) for x, y in r["polygon"]) for r in graphic["rings"]]
        self.assertEqual(reach, sorted(reach))  # each smaller drop reaches at least as far
        self.assertEqual(graphic["assumptions"]["transmissivity_gpd_ft"], [37403, 224416])
        self.assertEqual(graphic["assumptions"]["basis"]["transmissivity"], "assumed")
        # Fields the drawing reads: the river's name, the frame's center, and each well's type key.
        self.assertEqual(graphic["river_name"], "Missouri River")
        self.assertEqual(graphic["frame"]["center"], [0, 0])
        self.assertIsNone(graphic["river_width_mi"])  # not in public data
        types = {w["type"] for w in graphic["wells"]}
        self.assertTrue(types <= {"domestic", "high_yield", "multi_family", "other"}, types)
        self.assertEqual(graphic["wells"][0]["type"], "high_yield")  # the nearest, 0.49 mi

    def test_old_channel_between_site_and_nearest_well(self):
        # The straight line from the site to the nearest record (0.49 mi west-southwest) crosses
        # the Old Channel Missouri River, which the Clay-Jackson county line follows. The well
        # keeps its estimate, and its row carries the note for staff.
        if not self.data.get("rivers.geojson"):
            self.skipTest("rivers.geojson is not in the saved copy")
        result = self.run_case({"enabled": True})
        nearest = result["wells"][0]
        self.assertFalse(nearest["across_river"])
        self.assertEqual(nearest["channels_between"], ["Old Channel Missouri River"])
        self.assertEqual(nearest["note"], drawdown.CHANNEL_NOTE)
        self.assertIsNotNone(nearest["low_ft"])
        self.assertIsNotNone(nearest["high_ft"])
        self.assertEqual(result["section"]["note"], drawdown.CHANNEL_NOTE)
        rows = {t["id"]: t for t in drawdown.drawdown_section(result, self.data)["tables"]}["drawdown_wells"]["rows"]
        self.assertEqual(rows[0]["note"], drawdown.CHANNEL_NOTE + " (Old Channel Missouri River).")
        graphic = drawdown.drawdown_graphic(result, self.data)
        self.assertEqual(graphic["wells"][0]["note"], drawdown.CHANNEL_NOTE)

    def test_long_term_matches_the_worked_range(self):
        # With the river at 800 to 2,600 ft, long term, the nearest high-yield record in its own
        # direction reads about 0.3 to 4.3 ft (the direct-inland value would be 4.72 ft).
        result = self.run_case({"enabled": True, "days": "long term", "river_distance_ft": [800, 2600]})
        if not result.get("river_boundary"):
            self.skipTest("no river line near the site in the data present")
        nearest = result["section"]
        self.assertAlmostEqual(nearest["high_ft"], 4.3, delta=0.15)
        self.assertAlmostEqual(nearest["low_ft"], 0.3, delta=0.1)

    def test_off_unless_turned_on(self):
        result = self.run_case({"enabled": False})
        self.assertEqual(result, {"enabled": False})
        self.assertFalse(drawdown.drawdown_graphic(result, self.data)["enabled"])

    def test_no_values_for_other_aquifers(self):
        found, _ = scenario.read_scenario({"drawdown": True}, 37.2, -93.3, 1e6)
        result = drawdown.screening({"lat": 37.2, "lon": -93.3, "radius_mi": 2, "gpd": 1e6}, found,
                                    {"in_alluvium": False, "aquifer": "Ozark Plateaus aquifer system"}, {}, {})
        self.assertFalse(result["available"])
        self.assertIn("Not available", result["note"])


class TestChannelBetween(unittest.TestCase):
    """The check for a river channel between the site and a well, on made-up lines."""

    def test_crossing_and_not_crossing(self):
        site = (39.0, -94.0)
        # A north-south channel 0.5 mile east of the site (0.5 / 53.8 degrees of longitude at 39 degrees north).
        east = -94.0 + 0.5 / 53.8
        data = {"rivers.geojson": {"features": [
            {"properties": {"name": "Made-up Creek"},
             "geometry": {"type": "LineString", "coordinates": [[east, 38.95], [east, 39.05]]}},
            {"properties": {"name": None},
             "geometry": {"type": "LineString", "coordinates": [[-95.5, 40.0], [-95.4, 40.1]]}},  # far away
        ]}}
        channels = drawdown._channels_near(*site, data, 3)
        self.assertEqual([name for name, _ in channels], ["Made-up Creek"])
        # A well 1 mile east: the channel is in between.
        self.assertEqual(drawdown._crossed_channels(1.0, 0.0, channels), ["Made-up Creek"])
        # A well 1 mile west, and one 0.4 mile east: nothing in between.
        self.assertEqual(drawdown._crossed_channels(-1.0, 0.0, channels), [])
        self.assertEqual(drawdown._crossed_channels(0.4, 0.0, channels), [])


class TestEvidenceQuotes(unittest.TestCase):
    """The statute quotes are exact, and each card's status is fixed by its item."""

    def saved_quotes(self, path):
        """Read a quotes file: one subsection and its exact words in double quotes per line."""
        found = {}
        for line in path.read_text(encoding="utf-8").splitlines():
            match = re.match(r'^(\.[0-9()]+(?: \w+)?) "(.*)"$', line)
            if match:
                found[match.group(1)] = match.group(2)
        return found

    def test_quotes_equal_the_saved_statute_text(self):
        saved = self.saved_quotes(QUOTES_FILE)
        self.assertEqual(set(saved), set(evidence.QUOTES))
        for cite, text in evidence.QUOTES.items():
            self.assertEqual(text, saved[cite], cite)

    def test_quotes_equal_another_copy_when_given(self):
        # Set STATUTE_EXCERPTS_FILE to a second copy of the excerpts (same line format) to compare with it too.
        other = os.environ.get("STATUTE_EXCERPTS_FILE")
        if not other or not Path(other).exists():
            self.skipTest("STATUTE_EXCERPTS_FILE is not set; the saved copy is checked above")
        saved = self.saved_quotes(Path(other))
        for cite, text in evidence.QUOTES.items():
            self.assertEqual(text, saved[cite], cite)

    def test_every_card_has_its_exact_quote_and_a_fixed_status(self):
        expected_status = {".4(2)": "not in public data", ".4(4)": "not in public data",
                           ".4(5)": "not in public data", ".4(6)": "staff determination",
                           ".5(1)": "staff determination", ".9": "not in public data", ".2(2)": "not in public data"}
        cites = [cite for cite, _, _ in evidence.CARDS]
        self.assertEqual(cites, [".2(1)", ".2(2)", ".3", ".4(1)", ".4(2)", ".4(3)", ".4(4)", ".4(5)", ".4(6)", ".4(7)",
                                 ".5(1)", ".7", ".9", ".12"])
        for cite, heading, status in evidence.CARDS:
            self.assertEqual(status, expected_status.get(cite, "public facts"), cite)


class TestReviewPackage(unittest.TestCase):
    """Saving a survey, reading it back and comparing it with a new run."""

    def sample_result(self):
        """A small survey result with the fields the package reads."""
        return {
            "request": {"cfs": 1.547},
            "border": {"points": [{"label": "Withdrawal 1", "role": "withdrawal", "miles_to_line": 6.74,
                                   "inside_missouri": True, "near_threshold": False, "county": "Clay County",
                                   "county_line_miles": 0.1}]},
            "graphics": {"flow": {"gage_id": "USGS-06893000", "today_cfs": 34600, "today_date": "2026-12-21"},
                         "profile": {"river_name": "Missouri River", "items": [{"kind": "site"}, {"kind": "gage"}]},
                         "wells_bands": {"bands": [{"from_mi": 0, "to_mi": 1, "total": 1}],
                                         "public_supply_by_county": {"county": "Clay County", "count": 25}},
                         "drawdown": {"enabled": False}, "evidence": []},
            "headline": ["Drought category at the site on the U.S. Drought Monitor map of Dec 15, 2026: None."],
            "data_dates": {"streamgages.geojson": "2026-12-21", "alluvium.geojson": "2014-04-04"},
        }

    def test_round_trip_shows_no_change(self):
        entered = {"lat": "39.1269", "lon": "-94.4653", "gpd": "1,000,000", "end_use": {"lat": 37.6872, "lon": -97.3301}}
        package = review.build_package(entered, self.sample_result(), "test-app")
        reread, problem = review.read_package(json.dumps(package))
        self.assertIsNone(problem)
        self.assertEqual(reread["scenario"], entered)  # kept exactly as entered, text and all
        self.assertEqual(reread["kind"], "mo-water-data-hub-survey")
        self.assertEqual(reread["version"], 1)
        rows = review.diff(reread, self.sample_result())
        self.assertTrue(rows)
        self.assertFalse(any(row["changed"] for row in rows), [r for r in rows if r["changed"]])

    def test_diff_lists_what_changed(self):
        package = review.build_package({"lat": 39.1269}, self.sample_result(), "test-app")
        newer = copy.deepcopy(self.sample_result())
        newer["data_dates"]["streamgages.geojson"] = "2026-12-22"
        newer["graphics"]["flow"]["today_cfs"] = 33000
        changed = {row["item"]: row for row in review.diff(package, newer) if row["changed"]}
        self.assertEqual(set(changed), {"data date: streamgages.geojson", "flow.today_cfs"})
        self.assertEqual(changed["flow.today_cfs"]["before"], 34600)
        self.assertEqual(changed["flow.today_cfs"]["after"], 33000)

    def test_other_files_are_refused_plainly(self):
        self.assertIsNotNone(review.read_package("not json")[1])
        self.assertIsNotNone(review.read_package({"kind": "something else"})[1])


class TestScenarioInputs(unittest.TestCase):
    """Gentle checks on what the visitor enters."""

    def test_gentle_checks(self):
        found, problems = scenario.read_scenario(
            {"months": [7, 8, "13", "x"], "transport": "Truck", "source_type": "groundwater", "peak_gpm": "900"},
            39.0, -94.0, 1e6)
        self.assertEqual(problems, [])
        self.assertEqual(found["months"], [7, 8])
        self.assertEqual(found["months_text"], "Jul, Aug")
        self.assertEqual(found["transport"], "not stated")
        self.assertEqual(found["source_type_text"], "Groundwater")
        self.assertAlmostEqual(found["peak_cfs"], 900 / 448.831, places=6)
        self.assertEqual(len(found["notes"]), 2)  # the months left out, and the transport answer

    def notes(self, gpd=1_000_000, **entered):
        found, problems = scenario.read_scenario(entered, 39.0, -94.0, gpd)
        self.assertEqual(problems, [])  # a contradiction never stops the survey
        return found["notes"]

    def test_entries_that_disagree_get_a_plain_note(self):
        self.assertEqual(self.notes(peak_gpm=10), [
            "The peak rate entered, 10 gallons a minute, is 14,400 gallons over a whole day, less than the 1,000,000 gallons a day entered."])
        self.assertEqual(self.notes(months=[7], pumping_days=365), [
            "The 365 days of pumping entered are more than the 31 days in the months of use (Jul)."])
        self.assertEqual(self.notes(withdrawals=[{"lat": 39.0, "lon": -94.0}, {"lat": 38.5, "lon": -94.0}, [38.50001, -94.0]]), [
            "Withdrawal 2 is at the same place as Withdrawal 1.", "Withdrawal 4 is at the same place as Withdrawal 3."])

    def test_entries_that_agree_get_none(self):
        self.assertEqual(self.notes(peak_gpm=694), [])  # 1,000,000 gallons a day, rounded
        self.assertEqual(self.notes(gpd=None, peak_gpm=10), [])
        self.assertEqual(self.notes(months=[6, 7], pumping_days=61), [])
        self.assertEqual(self.notes(pumping_days=366), [])  # all year
        self.assertEqual(self.notes(withdrawals=[[39.001, -94.0]], end_use={"lat": 39.0, "lon": -94.0}), [])  # used where it is taken

    def test_too_many_points_and_bad_end_use_are_problems(self):
        _, problems = scenario.read_scenario({"withdrawals": [{"lat": 39, "lon": -94}] * 5,
                                              "end_use": {"lat": "x", "lon": 1}}, 39.0, -94.0, None)
        self.assertEqual(len(problems), 2)

    def test_extra_withdrawal_outside_missouri_stops_the_survey(self):
        site = {"lat": 39.13274, "lon": -94.43694, "gpd": 1_000_000, "radius_mi": 2, "trace_mi": 30,
                "withdrawals": [{"lat": 38.98, "lon": -94.67}]}  # Overland Park, Kansas
        report = json.loads(query.run_query(site, survey_data(site), {}))
        self.assertFalse(report["ok"])
        self.assertEqual(report["problems"], ["Withdrawal 2 must be inside Missouri."])


class TestMissingOptionalFiles(unittest.TestCase):
    """Optional files that are not published read "not available", never zero, and never stop the survey."""

    @classmethod
    def setUpClass(cls):
        cls.site = {"lat": 39.13274, "lon": -94.43694, "gpd": 1_000_000, "radius_mi": 2, "trace_mi": 30}
        cls.base = survey_data(cls.site)
        for name in query.OPTIONAL_FILES:
            cls.base.pop(name, None)
        cls.live = json.loads((FIXTURES / "sugar_creek_live.json").read_text())

    def run_survey(self, data):
        """Run the full survey at Sugar Creek with these files and check it ran."""
        report = json.loads(query.run_query(self.site, data, self.live))
        self.assertTrue(report["ok"], report.get("problems"))
        return report

    def test_missing_files_read_not_available(self):
        report = self.run_survey(copy.deepcopy(self.base))
        sections = {s["id"]: s for s in report["sections"]}
        self.assertIn("not available", " ".join(sections["declarations"]["summary"]))
        flow_tables = {t["id"]: t for t in sections["flow"]["tables"]}
        flow_rows = {t["id"]: t for t in sections["surface"]["tables"]}["gages"]["rows"]
        self.assertTrue(flow_rows)
        for row in flow_rows:
            self.assertIsNone(row["low_p10_cfs"])
        # Record lows and medians come from the statistics file: none without it.
        self.assertEqual(flow_tables["flow_record"]["rows"], [])
        self.assertEqual(report["graphics"]["flow"]["monthly"], {})
        self.assertEqual(report["graphics"]["flow"]["regulated_monthly"], {})
        self.assertIsNone(report["graphics"]["flow"]["regulated_record_low_cfs"])
        self.assertIn("not available", report["graphics"]["flow"]["note"])
        self.assertIn("approximate, simplified line", report["graphics"]["border"]["note"].lower())
        card = next(c for c in report["graphics"]["evidence"] if c["cite"] == ".12")
        self.assertIn("not available", card["facts"][1]["text"])

    def test_published_files_are_read(self):
        data = copy.deepcopy(self.base)
        data["gage_statistics.json"] = {"metadata": {"source": "test"}, "gages": {"06893000": {
            "id": "USGS-06893000", "monthly": {str(m): {"p10": 20000 + 1000 * m, "p25": 30000, "p50": 40000,
                                                        "p75": 50000, "p90": 60000, "years": 50} for m in range(1, 13)},
            "median_cfs": 41000, "record_low_cfs": 1500, "record_low_date": "1940-01-01",
            "begin_year": 1928, "end_year": 2025,
            # Since October 1967 (made-up numbers): a higher low and higher percentiles.
            "regulated": {"period": "1967-10-01 to 2025-09-30", "begin_year": 1967, "end_year": 2025,
                          "monthly": {str(m): {"p10": 30000 + 1000 * m, "p25": 35000, "p50": 45000, "p75": 55000,
                                               "p90": 65000, "years": 57} for m in range(1, 13)},
                          "median_cfs": 50000, "record_low_cfs": 6690, "record_low_date": "1990-12-27",
                          "record_low_repeated": False, "note": "Made-up note about 1967."}}}}
        data["navigation_targets.json"] = {"metadata": {}, "targets": [
            {"location": "Kansas City, Missouri", "full_service_cfs": 41000, "minimum_service_cfs": 35000,
             "season_opening": "03-28", "season_closing": "11-27"}]}
        data["drought_declarations.json"] = {"metadata": {"data_date": "2026-12-22"}, "declarations": [
            {"id": "EO 99-01", "signed": "2026-12-01", "expires": "2027-03-01", "status": "in force",
             "area": ["Jackson County"], "area_geoids": ["29095"], "states_emergency_under_44_100": True},
            {"id": "EO 98-01", "signed": "2025-01-01", "expires": "2025-03-01", "status": "expired",
             "area": ["Jackson County"], "states_emergency_under_44_100": False}]}
        scenario_site = {**self.site, "months": [6, 7, 8]}
        report = json.loads(query.run_query(scenario_site, data, self.live))
        by_id = {s["id"]: s for s in report["sections"]}
        gages = next(t for t in by_id["surface"]["tables"] if t["id"] == "gages")["rows"]
        kansas_city = next(g for g in gages if g["id"] == "USGS-06893000")
        self.assertEqual(kansas_city["low_p10_cfs"], 26000)  # June is the lowest of Jun, Jul, Aug
        self.assertEqual(kansas_city["low_p10_month"], "Jun")
        self.assertEqual(kansas_city["share_p10"], "1 part in 17,000")   # 1.547 of 26,000 cfs
        flow_tables = {t["id"]: t for t in by_id["flow"]["tables"]}
        lows = {r["item"]: r for r in flow_tables["flow_record"]["rows"] if r["gage"] == kansas_city["name"]}
        self.assertEqual(lows["Lowest daily flow, whole record (1928-2025)"]["cfs"], 1500)
        since = lows["Lowest daily flow since the reservoir system filled (Oct 1967-2025)"]
        self.assertEqual((since["cfs"], since["when"], since["share"]), (6690, "Dec 27, 1990", "1 part in 4,300"))
        # Percentiles for the chosen months, for both periods.
        periods = [(r["period"], r["month"]) for r in flow_tables["flow_months"]["rows"] if r["gage"] == kansas_city["name"]]
        self.assertEqual(periods, [("Whole record (1928-2025)", "Jun"), ("Whole record (1928-2025)", "Jul"),
                                   ("Whole record (1928-2025)", "Aug"),
                                   ("Since the reservoir system filled (Oct 1967-2025)", "Jun"),
                                   ("Since the reservoir system filled (Oct 1967-2025)", "Jul"),
                                   ("Since the reservoir system filled (Oct 1967-2025)", "Aug")])
        notes = " ".join(by_id["flow"]["notes"])
        self.assertIn("Made-up note about 1967.", notes)
        self.assertIn("Long records include years before upstream dams changed flows", notes)
        self.assertIn("Today's flow is provisional", report["graphics"]["flow"]["note"])
        graphic = report["graphics"]["flow"]
        self.assertEqual(graphic["months"], [6, 7, 8])
        self.assertEqual(len(graphic["monthly"]), 12)
        # The graphic keeps the old fields and adds the period since October 1967.
        self.assertEqual((graphic["record_low_cfs"], graphic["record_low_date"]), (1500, "1940-01-01"))
        self.assertEqual(graphic["record_low_label"], "Lowest daily flow, whole record (1928-2025)")
        self.assertEqual((graphic["regulated_record_low_cfs"], graphic["regulated_record_low_date"]),
                         (6690, "1990-12-27"))
        self.assertEqual(graphic["regulated_period"], "1967-10-01 to 2025-09-30")
        self.assertEqual(graphic["regulated_record_low_label"],
                         "Lowest daily flow since the reservoir system filled (Oct 1967-2025)")
        self.assertEqual(len(graphic["regulated_monthly"]), 12)
        # The flow table beside the amount uses the years since the reservoirs filled: June again, 36,000 cfs.
        beside = next(b["table"] for b in report["body"]["river"] if "table" in b)["rows"]
        dry = next(r for r in beside if r["flow"].startswith("A dry day in the driest month"))
        self.assertEqual((dry["when"], dry["cfs"]), ("June days, October 1967 to 2025", "36,000"))
        self.assertEqual([t["cfs"] for t in graphic["targets"]], [41000, 35000])
        declarations = next(s for s in report["sections"] if s["id"] == "declarations")
        rows = declarations["tables"][0]["rows"]
        self.assertEqual([r["order"] for r in rows], ["EO 99-01"])
        self.assertTrue(rows[0]["under_44_100"].startswith("Yes"))
        self.assertEqual(len(declarations["tables"][1]["rows"]), 2)

    def test_history_series_feeds_the_chart(self):
        data = copy.deepcopy(self.base)
        names = query.history_files_needed(data, self.live)
        self.assertIn("history/gages/USGS-06893000.json", names)
        data["history/gages/USGS-06893000.json"] = {"metadata": {"data_date": "2026-12-21"},
                                                    "series": [["2026-12-20", 34900], ["2026-12-21", 34600]]}
        report = self.run_survey(data)
        self.assertEqual(report["graphics"]["flow"]["series"],
                         [{"date": "2026-12-20", "cfs": 34900}, {"date": "2026-12-21", "cfs": 34600}])


class TestNeutralWording(unittest.TestCase):
    """The survey describes; it never rates. Words that read as a verdict stay out of the new text."""

    def test_no_verdict_words_in_new_sections_or_cards(self):
        site = {"lat": CLAY_SITE[0], "lon": CLAY_SITE[1], "gpd": 1_000_000, "radius_mi": 2, "trace_mi": 30,
                "end_use": {"lat": WICHITA[0], "lon": WICHITA[1]}, "drawdown": {"enabled": True}}
        report = json.loads(query.run_query(site, survey_data(site, site),
                                            json.loads((FIXTURES / "clay_county_live.json").read_text())))
        quotes = set(evidence.QUOTES.values())
        texts = list(report["headline"])
        for section in report["sections"]:
            if section["id"] in ("scenario", "river", "flow", "wells", "drawdown", "declarations", "evidence"):
                texts += section["summary"] + [n for n in section["notes"] if not any(q in n for q in quotes)]
        for card in report["graphics"]["evidence"]:
            # A fixed fact says what a subsection is about ("not a new application"); it says nothing of the survey.
            texts += [card["heading"], card["status_text"]] + [
                f["text"] for f in card["facts"] if f["text"] and not f.get("fixed")]
        words = re.compile(r"\b(exempt\w*|approv\w*|meets?|fail\w*|pass(es|ed)?|requests?|applications?|compliant)\b",
                           re.IGNORECASE)
        for text in texts:
            self.assertIsNone(words.search(text), text)


if __name__ == "__main__":
    unittest.main()
