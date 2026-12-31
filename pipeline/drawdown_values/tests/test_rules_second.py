"""
Tests for rules_second.py, the second, separately written implementation of rules A to I.

One test class per rule on hand-made cases (TestA1 ... TestI), written for this file and not
taken from fixtures/rules_cases.json, so these tests check rules_second.py on its own terms.
The worked examples are the county-level numbers the DNR county workbook (reviewed by Missouri
Geological Survey staff, December 30, 2026) already states: Wright 471, 513 and 521 gives 513;
Hickory 743 and 112 gives about 288; Montgomery 5,160 and 960 gives about 2,230; Henry 2,096
and 984 gives about 1,440; Wright local 513 against model 2,337 is a DISAGREEMENT; the 1991
Norwood test (328, 2,451, 513) uses 513; Cassville 1B gives T 799 and Monett Well #1 gives 210.

The last classes (TestAgainstTheWorkbook...) check rules_second.py against the workbook's own
answers (the Used column, Storage check, Estimated T). They need the workbook and skip, saying
so, unless MGS_WORKBOOK names it. Rows are named by sheet cell and county, not by well name.

Run from the top folder:
  python -m unittest pipeline.drawdown_values.tests.test_rules_second -v
  MGS_WORKBOOK=/path/to/workbook.xlsx python -m unittest pipeline.drawdown_values.tests.test_rules_second -v
"""

import math
import os
import re
import unittest

from pipeline.drawdown_values import rules_second as rules
from pipeline.drawdown_values.records import Cell, PublicWellTest, PumpTest, Range3


def pump_test(**values):
    """A pump test with every field empty except the ones given."""
    fields = dict(county="Example", well_group="Example 01", aquifer=None, slot="Bedrock", rate_gpm=None,
                  minutes_pumped=None, analysis_method="Cooper-Jacob straight line", T_values=[],
                  storage_reported=None, storage_check=None, used_in_workbook=None, notes="", source_id=None,
                  cell=Cell("Pump Tests", 5, "A"))
    fields.update(values)
    return PumpTest(**fields)


def public_record(**values):
    """A public well record with every field empty except the ones given."""
    fields = dict(county="Example", water_system="EXAMPLE PWS", well="Well #1", aquifer=None, depth_ft=None,
                  casing_ft=None, static_level_ft=None, yield_gpm=None, drawdown_ft=None,
                  specific_capacity=None, T_estimated=None, used_in_workbook=None,
                  cell=Cell("Public Well Tests", 5, "A"))
    fields.update(values)
    return PublicWellTest(**fields)


YIELD_METHOD = "Yield and drawdown, Theis 1 day, calculated for this workbook"


class RuleCase(unittest.TestCase):
    def assertClose(self, actual, expected, rel=1e-9, msg=None):
        self.assertIsNotNone(actual, msg)
        self.assertTrue(math.isclose(actual, expected, rel_tol=rel, abs_tol=1e-12),
                        msg or f"{actual} is not within {rel} of {expected}")

    def assertPlainReason(self, answer):
        """Every answer says why, in words, with no em dash."""
        self.assertIsInstance(answer.reason, str)
        self.assertTrue(answer.reason.strip())
        self.assertNotIn("\u2014", answer.reason)


class TestSettings(RuleCase):
    """The settled numbers, as ARCHITECTURE 5.3 writes the values file's rules block."""

    def test_settings_block(self):
        self.assertEqual(rules.SETTINGS, {
            "A3_floor": {"drawdown_ft": 5, "rate_gpm": 50,
                         "aquifers": ["Ozark", "Cambrian-Ordovician", "St. Francois", "Wilcox"]},
            "B1_fit_start_min": 15, "D_fallback_T": 984, "G_ratio": 3, "H_T_per_specific_capacity": 267,
            "F_plausible": [0.00001, 0.3], "F_karst": {"low": 0.0002, "high_max": 0.02},
            "large_withdrawal": None,
        })

    def test_three_significant_figures_as_the_workbook_shows(self):
        self.assertEqual(rules.sig3(2225.668), 2230)
        self.assertEqual(rules.sig3(1436.128), 1440)
        self.assertEqual(rules.sig3(288.47), 288)
        self.assertEqual(rules.sig3(0.00163), 0.00163)
        self.assertIsNone(rules.sig3(None))

    def test_percentile_is_excel_inclusive(self):
        self.assertClose(rules.percentile([100, 200, 300, 400, 500], 0.10), 140)
        self.assertClose(rules.percentile([500, 100, 400, 200, 300], 0.90), 460)
        self.assertClose(rules.percentile([7], 0.10), 7)

    def test_aquifer_kinds(self):
        for text, kind in (("Ozark Aquifer", "bedrock"), ("Tributary", "alluvium"), ("Alluvial Aquifer", "alluvium"),
                           ("Mississippi River alluvium", "alluvium"), ("Glacial Drift Aquifer", "drift"),
                           ("Upland drift", "drift"), ("Buried valley", "drift"), ("Glacial Deposits", "drift"),
                           ("McNairy Aquifer", "bedrock"), (None, "bedrock")):
            with self.subTest(text):
                self.assertEqual(rules.aquifer_kind(text), kind)


class TestA1(RuleCase):
    """A1. Tests MGS marked questionable or bad are listed, not used."""

    def check(self, notes, flagged):
        answer = rules.a1_flagged(pump_test(notes=notes))
        self.assertIs(answer.value, flagged, notes)
        self.assertPlainReason(answer)

    def test_mgs_list_marks(self):
        self.check("MGS list: questionable", True)
        self.check("MGS list: likely did not stress the well", True)
        self.check("MGS list: poor quality test, not enough data only 9-data points in total", True)
        self.check("MGS list: discrepency between SWL", True)  # spelled as MGS wrote it

    def test_chart_note_and_mgs_analysis(self):
        self.check('Chart note: "Bad PT - don\'t use"', True)
        self.check("MGS analysis says there is not enough data for a conclusive test.", True)
        self.check("MGS analysis lists it under the next county; the file name says this one.", False)

    def test_mgs_note_on_a_reported_result_is_a_caution(self):
        self.check("MGS note: may not have stressed well, can at least calculate recovery though", False)
        self.check("MGS note: *could be moved to questionable folder due to the inadequate length", False)
        self.check("MGS note: variable rate, poor quality data", False)

    def test_a_list_mark_after_a_note_still_flags(self):
        self.check("MGS note: reported results. MGS list: questionable", True)

    def test_the_workbook_calls_it_too_short(self):
        self.check("Drawdown 12.6 ft. Pump ran only about 10 minutes, too short to use.", True)
        self.check("Early data only; drawdown steadied after 70 minutes", True)

    def test_plain_notes(self):
        self.check("", False)
        self.check("Drawdown steady at 40 ft from about 4 minutes, so T is from yield and drawdown.", False)


class TestA2(RuleCase):
    """A2. No measurable drawdown: not used. SPADE well 1 and Eureka well 9 are removed."""

    def test_spade_well_1_and_eureka_well_9_are_removed(self):
        for county, well in (("Montgomery", "SPADE (Couloir Development), well 1"), ("St. Louis", "City of Eureka, well 9")):
            with self.subTest(well):
                answer = rules.a2_no_measurable_drawdown(pump_test(county=county, well=well, analysis_method=YIELD_METHOD))
                self.assertTrue(answer.value)
                self.assertIn("December 30, 2026", answer.reason)

    def test_their_neighbors_stay(self):
        for county, well in (("Montgomery", "SPADE (Couloir Development), well 2"), ("St. Louis", "City of Eureka, well 19"),
                             ("St. Louis", "City of Eureka, well 8"), ("Franklin", "City of Eureka, well 9")):
            with self.subTest(well):
                self.assertFalse(rules.a2_no_measurable_drawdown(pump_test(county=county, well=well)).value)

    def test_no_measurable_drawdown_in_the_notes(self):
        for notes in ("Drawdown change too small to measure T",
                      "Level came back to static while still pumping 178 gpm; no drawdown to analyze.",
                      "Water level fell below the end of the airline, so the true drawdown is not known.",
                      "Not used: drawdown only 1 ft 3 in (Rules A2 and A3: under 5 ft and under 50 gpm)."):
            with self.subTest(notes):
                answer = rules.a2_no_measurable_drawdown(pump_test(notes=notes))
                self.assertTrue(answer.value)
                self.assertPlainReason(answer)

    def test_no_drawdown_recorded_in_the_method(self):
        self.assertTrue(rules.a2_no_measurable_drawdown(pump_test(analysis_method="None; no drawdown recorded")).value)

    def test_an_ordinary_test(self):
        answer = rules.a2_no_measurable_drawdown(pump_test(notes="Fit from 15 minutes."))
        self.assertFalse(answer.value)
        self.assertPlainReason(answer)


class TestA3(RuleCase):
    """A3. The 5 ft and 50 gpm floors, for Ozark, Cambrian-Ordovician, St. Francois and Wilcox only."""

    def record(self, aquifer, gpm, ft):
        return public_record(aquifer=aquifer, yield_gpm=gpm, drawdown_ft=ft)

    def test_floored_aquifers(self):
        for aquifer, gpm, ft, below in (("Ozark Aquifer", 300, 4, True), ("Ozark Aquifer", 50, 5, False),
                                        ("Cambrian-Ordovician Aquifer", 49, 60, True),
                                        ("St. Francois Aquifer", 30, 80, True), ("Wilcox Aquifer", 600, 4, True),
                                        ("Ozark-St. Francois Aquifers", 45, 40, True)):
            with self.subTest(aquifer=aquifer, gpm=gpm, ft=ft):
                answer = rules.a3_below_floor(self.record(aquifer, gpm, ft))
                self.assertIs(answer.value, below)
                self.assertPlainReason(answer)

    def test_drift_and_alluvium_have_no_floor(self):
        answer = rules.a3_below_floor(self.record("Alluvial Aquifer", 1370, 4))
        self.assertFalse(answer.value)
        self.assertIn("alluvium", answer.reason)
        answer = rules.a3_below_floor(pump_test(aquifer="Glacial Drift Aquifer", slot="Upland drift", rate_gpm=40,
                                                analysis_method=YIELD_METHOD, notes="Drawdown steady at 12 ft."))
        self.assertFalse(answer.value)
        self.assertIn("glacial drift", answer.reason)

    def test_other_aquifers_have_no_floor(self):
        self.assertFalse(rules.a3_below_floor(self.record("McNairy Aquifer", 40, 30)).value)

    def test_floors_are_for_yield_records_only(self):
        self.assertFalse(rules.a3_below_floor(pump_test(aquifer="Ozark", rate_gpm=22)).value)

    def test_st_clair_county_test_is_listed_not_used(self):
        # The Brush Creek test: 40 gpm and 1 ft 3 in of drawdown, given only in the notes.
        test = pump_test(county="St. Clair", aquifer="Ozark", rate_gpm=40, analysis_method=YIELD_METHOD,
                         notes="Not used: drawdown only 1 ft 3 in (Rules A2 and A3: under 5 ft and under 50 gpm).")
        answer = rules.a3_below_floor(test)
        self.assertTrue(answer.value)
        self.assertClose(answer.detail["drawdown_ft"], 1.25)
        self.assertIn("under 5 ft of drawdown", answer.reason)
        self.assertIn("under 50 gpm", answer.reason)

    def test_drawdown_read_from_the_notes(self):
        test = pump_test(aquifer="Ozark", rate_gpm=235, analysis_method=YIELD_METHOD,
                         notes="Drawdown steady at 4.6 ft from about 15 minutes, so T is from yield and drawdown.")
        self.assertTrue(rules.a3_below_floor(test).value)
        self.assertClose(rules.drawdown_of(test), 4.6)
        self.assertClose(rules.drawdown_of(pump_test(notes="Drawdown 18.28 ft at the end.")), 18.28)
        self.assertClose(rules.drawdown_of(pump_test(notes="Level steady at 41 ft of drawdown from minute 5")), 41)
        self.assertIsNone(rules.drawdown_of(pump_test(notes="Drawdown measured from the first reading (90 ft)")))

    def test_unnamed_aquifer_uses_the_county_row(self):
        test = pump_test(aquifer=None, rate_gpm=20, analysis_method=YIELD_METHOD, notes="Drawdown steady at 30 ft.")
        self.assertTrue(rules.a3_below_floor(test, "Ozark Aquifer (confined, leaky)").value)
        self.assertFalse(rules.a3_below_floor(test, "Shallow Mississippian limestone (low yield)").value)
        self.assertFalse(rules.a3_below_floor(test).value)


class TestA4(RuleCase):
    """A4. A usable pump test replaces the public-well record of the same well."""

    def test_matching(self):
        tests = [
            pump_test(well="City of Hilltop #15", well_group="E1", T_values=[320]),
            pump_test(well="Sample Water Co. Bluebird, well 2", well_group="E2", T_values=[900]),
            pump_test(well="Example Co PWSD #1 Well #5", well_group="E3", T_values=[255]),
            pump_test(well="City of Lakeview, Pier well 3", well_group="E4", T_values=[275]),
            pump_test(well="City of Rockport #3", well_group="E5", notes="MGS list: questionable", T_values=[3400]),
            pump_test(well="City of Dryville #7", well_group="E6", T_values=[]),
        ]
        cases = [
            (dict(water_system="HILLTOP PWS", well="Well #15"), True),
            (dict(water_system="HILLTOP PWS", well="Well #21"), False),
            (dict(water_system="RIVERSIDE PWS", well="Bluebird Well #2"), True),       # the well's own name
            (dict(water_system="EXAMPLE COUNTY PWSD 1", well="Well #5"), True),        # district number
            (dict(water_system="EXAMPLE COUNTY PWSD 2", well="Well #5"), False),
            (dict(water_system="LAKEVIEW WEST PWS", well="Well #3"), False),           # another system
            (dict(water_system="ROCKPORT PWS", well="Well #3"), False),                # only test flagged (A1)
            (dict(water_system="DRYVILLE PWS", well="Well #7"), False),                # test has no T
            (dict(county="Elsewhere", water_system="HILLTOP PWS", well="Well #15"), False),
        ]
        answers = rules.a4_test_beats_record(tests, [public_record(**values) for values, _ in cases])
        self.assertEqual(len(answers), len(cases))
        for (values, replaced), answer in zip(cases, answers):
            with self.subTest(values):
                self.assertIs(answer.value, replaced)
                self.assertPlainReason(answer)

    def test_another_matching_rule_can_be_given(self):
        answers = rules.a4_test_beats_record([pump_test(well="Unnumbered", T_values=[500])],
                                             [public_record(well="Well #9")], same_well=lambda t, r: True)
        self.assertTrue(answers[0].value)


class TestB1(RuleCase):
    """B1. Cooper-Jacob straight line from 15 minutes on."""

    def line(self, T, gpm, minutes, offset=3.0):
        """Drawdowns that fall on the straight line for T exactly."""
        per_cycle = math.log(10) * gpm * rules.CUBIC_FEET_PER_DAY_PER_GPM / (4 * math.pi * T)
        return [(m, offset + per_cycle * math.log10(m)) for m in minutes]

    def test_fit_from_15_minutes_recovers_T(self):
        readings = [(1, 0.5), (2, 1.0), (5, 2.0), (10, 9.0)] + self.line(500, 300, [15, 30, 60, 120, 240])
        answer = rules.b1_cooper_jacob(readings, 300)
        self.assertClose(answer.value, 500, rel=1e-9)
        self.assertEqual(answer.detail["start_min"], 15)
        self.assertEqual(answer.detail["readings"], 5)
        self.assertPlainReason(answer)

    def test_15_and_20_minutes_make_a_line(self):
        answer = rules.b1_cooper_jacob([(5, 1.0)] + self.line(800, 200, [15, 20]), 200)
        self.assertClose(answer.value, 800, rel=1e-9)
        self.assertEqual([m for m, _ in rules.b1_fit_window([(14.9, 9.0), (15, 1.0), (20, 2.0)])], [15, 20])

    def test_end_time(self):
        readings = self.line(650, 250, [15, 30, 60, 120]) + [(240, 90.0), (480, 140.0)]
        self.assertClose(rules.b1_cooper_jacob(readings, 250, end_min=120).value, 650, rel=1e-9)

    def test_formula_hartville(self):
        # MGS plot for the Hartville well: 101.5 gpm, 7.6 ft per log cycle, T 3,526 gpd/ft (about 471 ft²/day).
        self.assertClose(rules.b1_cooper_jacob([(15, 10.0), (150, 17.6)], 101.5).value, 471.3, rel=0.001)

    def test_no_line(self):
        for readings in ([(15, 30.0), (30, 30.0), (60, 30.0)], [(1, 2.0), (5, 8.0), (10, 12.0)], [(20, 5.0)]):
            with self.subTest(readings):
                answer = rules.b1_cooper_jacob(readings, 200)
                self.assertIsNone(answer.value)
                self.assertPlainReason(answer)
        self.assertIsNone(rules.b1_cooper_jacob(self.line(500, 300, [15, 60]), None).value)


class TestB2(RuleCase):
    """B2. Theis, 1 day, no well loss, S 0.0001 bedrock, 0.001 drift, 0.2 alluvium."""

    def test_public_well_tests_examples(self):
        self.assertEqual(round(rules.b2_theis_from_yield(375, 130, "Ozark Aquifer", 12).value), 799)  # Cassville 1B
        self.assertEqual(round(rules.b2_theis_from_yield(235, 293, "Ozark Aquifer", 10).value), 210)  # Monett Well #1

    def test_high_T_from_a_tiny_drawdown_stays_on_the_well_side(self):
        # 350 gpm and 1 ft in a 48 in well: the Public Well Tests sheet gives 108,000 ft²/day.
        self.assertEqual(rules.sig3(rules.b2_theis_from_yield(350, 1, "St. Francois Aquifer", 48).value), 108000)

    def test_storage_by_kind(self):
        for slot, S in (("Bedrock", 0.0001), ("Upland drift", 0.001), ("Alluvial Aquifer", 0.2), ("Tributary", 0.2)):
            with self.subTest(slot):
                self.assertEqual(rules.b2_theis_from_yield(500, 40, slot, 10).detail["S"], S)

    def test_solved_T_gives_back_the_drawdown(self):
        answer = rules.b2_theis_from_yield(980, 25, "Alluvial", 10)
        self.assertAlmostEqual(rules.theis_drawdown(answer.value, 0.2, 980, 10 / 2 / 12, 1), 25, places=6)
        self.assertPlainReason(answer)

    def test_missing_inputs(self):
        self.assertIsNone(rules.b2_theis_from_yield(375, 130, "Bedrock", None).value)
        self.assertIsNone(rules.b2_theis_from_yield(375, 0, "Bedrock", 12).value)
        self.assertIsNone(rules.b2_theis_from_yield(None, 130, "Bedrock", 12).value)

    def test_well_function(self):
        for u, w in ((1e-4, 8.6332), (0.01, 4.0379), (0.5, 0.5598), (1.0, 0.21938), (5.0, 0.001148)):
            with self.subTest(u=u):
                self.assertClose(rules.well_function(u), w, rel=0.0005)


class TestB3(RuleCase):
    """B3. Several lines: the last (late-time) line."""

    def test_lines(self):
        self.assertEqual(rules.b3_late_line([328, 2451, 513]).value, 513)  # 1991 Norwood test
        self.assertEqual(rules.b3_late_line([521]).value, 521)
        answer = rules.b3_late_line([])
        self.assertIsNone(answer.value)
        self.assertPlainReason(answer)


class TestC(RuleCase):
    """C. Evidence rating 1 to 5 with its words."""

    def test_ratings(self):
        for evidence, rating, words in (
                ({"published_test_in_county": True, "local_wells": 23, "model_value": True}, 1, "Aquifer test in county"),
                ({"local_wells": 3}, 2, "Well tests (3 or more)"),
                ({"local_wells": 2, "model_value": True}, 3, "Well tests (1 or 2) plus model"),
                ({"local_wells": 1}, 3, "Well tests (1 or 2) plus model"),
                ({"local_wells": 0, "model_value": True}, 4, "Calibrated model only"),
                ({}, 5, "Regional or analog value"),
                (None, 5, "Regional or analog value")):
            with self.subTest(evidence):
                answer = rules.c_rating(evidence)
                self.assertEqual(answer.value, rating)
                self.assertEqual(answer.reason, words)


class TestD(RuleCase):
    """D. The central value ladder."""

    def test_worked_examples(self):
        self.assertEqual(rules.sig3(rules.d_central(pump_tests=[471, 513, 521]).value), 513)           # Wright
        self.assertEqual(rules.sig3(rules.d_central(pump_tests=[743], yield_estimates=[112]).value), 288)  # Hickory
        self.assertEqual(rules.sig3(rules.d_central(yield_estimates=[5160], regional=960).value), 2230)  # Montgomery
        self.assertEqual(rules.sig3(rules.d_central(model_median=2096).value), 1440)                    # Henry

    def test_steps(self):
        for kwargs, central, step in (
                (dict(published=2480, pump_tests=[100, 200, 300]), 2480, 1),
                (dict(pump_tests=[400, 500, 600], yield_estimates=[5000]), 500, 2),
                (dict(pump_tests=[400, 600], yield_estimates=[5000]), 600, 2),
                (dict(pump_tests=[400, 600, 700, 900]), 650, 2),
                (dict(pump_tests=[100, 400]), 200, 3),
                (dict(pump_tests=[100], model_median=400, regional=10000), 200, 4),
                (dict(pump_tests=[100], regional=10000), 1000, 4),
                (dict(pump_tests=[100]), 100, 4),
                (dict(model_median=313, fallback_T=None), 313, 5),
                (dict(regional=820), 820, 5)):
            with self.subTest(kwargs):
                answer = rules.d_central(**kwargs)
                self.assertClose(answer.value, central)
                self.assertEqual(answer.detail["step"], step)
                self.assertPlainReason(answer)

    def test_repeat_analyses_of_one_well_are_combined_first(self):
        tests = [pump_test(county="Example", well_group="W1", T_values=[400]),
                 pump_test(county="Example", well_group="W1", T_values=[900]),
                 pump_test(county="Example", well_group="W2", T_values=[328, 2451, 513])]
        self.assertEqual(len(rules.well_values(tests)), 2)
        answer = rules.d_central(pump_tests=tests)
        self.assertClose(answer.value, math.sqrt(600 * 513))   # two wells: 600 (geometric mean of 400, 900) and 513
        self.assertEqual(answer.detail["step"], 3)

    def test_public_records_count_as_yield_estimates(self):
        answer = rules.d_central(pump_tests=[743], yield_estimates=[public_record(T_estimated=112)])
        self.assertEqual(rules.sig3(answer.value), 288)

    def test_nothing_is_not_available(self):
        answer = rules.d_central()
        self.assertIsNone(answer.value)
        self.assertPlainReason(answer)


class TestE(RuleCase):
    """E. Low and high: percentiles at 5+ wells, else full spread, widened for 1 or 2 wells."""

    def check(self, wells, model_range, also_cover, low, high):
        answer = rules.e_low_high(wells, model_range, also_cover)
        self.assertPlainReason(answer)
        self.assertClose(answer.value[0], low)
        self.assertClose(answer.value[1], high)

    def test_ranges(self):
        self.check([471, 513, 521], (1499, 4286), (), 471, 521)               # Wright: three wells, full spread
        self.check([100, 200, 300, 400, 500], None, (), 140, 460)            # five wells: percentiles
        self.check([743, 112], (1110, 3970), (), 112, 3970)                  # Hickory: widened to the model
        self.check([5160], (605, 1100), (), 605, 5160)                       # Montgomery: one well widened
        self.check([], Range3(1287, 2096, 3271), [984], 984, 3271)           # Henry: model range and the 984
        self.check([1000, 2000, 2500, 2600, 2700], None, [2146, 2821], 1400, 2821)

    def test_nothing_is_not_available(self):
        answer = rules.e_low_high([], None)
        self.assertIsNone(answer.value)
        self.assertPlainReason(answer)


class TestF(RuleCase):
    """F. Storage from USGS; plausible 0.00001 to 0.3; karst runs 0.0002 and up to 0.02."""

    def test_plausible(self):
        for S, plausible in ((0.00001, True), (0.3, True), (0.0000099, False), (0.31, False), (1e-10, False),
                             (14.1, False), (0.0001, True), (None, None)):
            with self.subTest(S=S):
                answer = rules.f_plausible(S)
                self.assertIs(answer.value, plausible)
                self.assertPlainReason(answer)

    def test_karst_runs(self):
        for S, high in ((0.02, 0.02), (0.05, 0.02), (0.0044, 0.0044), (None, 0.02), (0.0002, 0.0002),
                        (0.0001, 0.02), (0.5, 0.02), (Range3(0.0002, 0.0046, 0.01), 0.01), ({"high": 0.3}, 0.02)):
            with self.subTest(S=S):
                answer = rules.f_karst_runs(S)
                self.assertEqual(answer.value, {"low": 0.0002, "high": high})
                self.assertPlainReason(answer)

    def test_karst_runs_only_for_the_karst_method(self):
        self.assertIsNotNone(rules.f_karst_runs(0.02, method=" b2 ").value)
        for method in ("B1", "B4", "B5", "A1", "D2"):
            with self.subTest(method):
                self.assertIsNone(rules.f_karst_runs(0.02, method=method).value)

    def test_storage_comes_from_usgs(self):
        answer = rules.f_storage([0.0002, 0.0036, 0.02], [0.63, 0.0001])
        self.assertEqual(answer.value, [0.0002, 0.0036, 0.02])
        self.assertEqual(answer.detail["reported_checked"], [(0.63, False), (0.0001, True)])
        self.assertIsNone(rules.f_storage(None, [0.0001]).value)
        self.assertPlainReason(answer)


class TestG(RuleCase):
    """G. Local and model more than 3 times apart: DISAGREEMENT, run both."""

    def test_wright_is_a_disagreement(self):
        answer = rules.g_disagreement(513, 2337)
        self.assertTrue(answer.value)
        self.assertTrue(answer.detail["run_both"])
        self.assertIn("DISAGREEMENT", answer.reason)
        self.assertIn("0.22 times", answer.reason)
        self.assertClose(answer.detail["ratio"], 513 / 2337)

    def test_edges(self):
        for local, model, flagged in ((300, 100, False), (100, 300, False), (0.7, 2.1, False), (2.1, 0.7, False),
                                      (301, 100, True), (100, 301, True), (1440, 2096, False), (5160, 960, True)):
            with self.subTest(local=local, model=model):
                answer = rules.g_disagreement(local, model)
                self.assertIs(answer.value, flagged)
                self.assertPlainReason(answer)

    def test_missing_or_zero_cannot_be_compared(self):
        for local, model in ((513, None), (None, 820), (0, 820)):
            with self.subTest(local=local, model=model):
                answer = rules.g_disagreement(local, model)
                self.assertIsNone(answer.value)
                self.assertFalse(answer.detail["run_both"])


class TestH(RuleCase):
    """H. River-pooled alluvium: 267 ft²/day per gpm/ft, range half to 1.5 times."""

    def test_conversion(self):
        T = rules.h_pooled_alluvium(16).value  # Grand River
        self.assertIsInstance(T, Range3)
        self.assertEqual((rules.sig3(T.low), rules.sig3(T.central), rules.sig3(T.high)), (2140, 4270, 6410))
        T = rules.h_pooled_alluvium(1).value
        self.assertEqual((T.low, T.central, T.high), (133.5, 267, 400.5))

    def test_no_specific_capacity(self):
        answer = rules.h_pooled_alluvium(None)
        self.assertIsNone(answer.value)
        self.assertPlainReason(answer)


class TestI(RuleCase):
    """I. Site test when the rating is 4 or 5, or the high case affects a well; never by size alone."""

    def test_triggers(self):
        for rating, affects, needed, reasons in (
                (4, False, True, ["rating 4 or 5"]),
                (5, None, True, ["rating 4 or 5"]),
                (1, "Neighbor well A", True, ["the high case affects Neighbor well A"]),
                (2, True, True, ["the high case affects a well"]),
                (5, ["Well A", "Well B"], True, ["rating 4 or 5", "the high case affects Well A",
                                                 "the high case affects Well B"]),
                (3, False, False, []),
                (None, False, False, [])):
            with self.subTest(rating=rating, affects=affects):
                answer = rules.i_site_test(rating, affects)
                self.assertIs(answer.value, needed)
                self.assertEqual(answer.detail["reasons"], reasons)
                self.assertPlainReason(answer)

    def test_size_alone_never_requires_a_site_test(self):
        for gallons in (1_000_000, 10_000_000, 50_000_000):
            with self.subTest(gallons=gallons):
                answer = rules.i_site_test(3, False, gallons)
                self.assertFalse(answer.value)
                self.assertIn("large withdrawal is undefined", answer.reason)


# ---------------------------------------------------------------- against the workbook's own answers

_WORKBOOK = {}


def workbook():
    """The workbook named by MGS_WORKBOOK, read once; skips the test, saying why, when it is not set."""
    path = os.environ.get("MGS_WORKBOOK")
    if not path:
        raise unittest.SkipTest("MGS_WORKBOOK is not set, so the checks against the DNR county workbook are skipped.")
    if path not in _WORKBOOK:
        from pipeline.drawdown_values.read_workbook import read_workbook
        _WORKBOOK[path] = read_workbook(path)
    return _WORKBOOK[path]


def where(record):
    return f"{record.cell.ref()} ({record.county})"


class TestAgainstTheWorkbookPartA(RuleCase):
    """Rules A1 to A3 never drop a test the workbook used, and drop every test it set aside by these rules."""

    @classmethod
    def setUpClass(cls):
        cls.book = workbook()
        cls.aquifer = {row.key: row.aquifer for row in cls.book.aquifer_rows}

    def dropped(self, test):
        aquifer = self.aquifer.get(f"{test.county}|{test.slot}")
        return (rules.a1_flagged(test).value or rules.a2_no_measurable_drawdown(test).value
                or rules.a3_below_floor(test, aquifer).value)

    def test_no_used_test_is_dropped(self):
        wrong = [where(t) for t in self.book.pump_tests if t.used_in_workbook and self.dropped(t)]
        self.assertEqual(wrong, [], "tests the workbook used but rules A1 to A3 drop")

    def test_tests_set_aside_by_these_rules_are_dropped(self):
        said = ("Not used: under 50 gpm", "Not used: under 5 ft", "MoDNR's direction", "MGS list:", "Bad PT",
                "too small to measure", "below the end of the airline", "No drawdown recorded", "Rules A2 and A3")
        missed = [where(t) for t in self.book.pump_tests
                  if t.used_in_workbook is False and any(s in t.notes for s in said) and not self.dropped(t)]
        self.assertEqual(missed, [], "tests the workbook set aside for an A rule but rules_second.py keeps")

    def test_spade_well_1_eureka_well_9_and_st_clair(self):
        removed = [t for t in self.book.pump_tests if rules.a2_no_measurable_drawdown(t).detail.get("removed_well")]
        self.assertEqual(sorted(t.county for t in removed), ["Montgomery", "St. Louis"])
        st_clair = [t for t in self.book.pump_tests if t.county == "St. Clair"]
        self.assertTrue(st_clair, "the St. Clair County test should be listed")
        self.assertTrue(all(self.dropped(t) for t in st_clair))

    def test_public_records_under_the_floors(self):
        for record in self.book.public_well_tests:
            if record.used_text and "under" in record.used_text:
                with self.subTest(where(record)):
                    self.assertTrue(rules.a3_below_floor(record).value)
            if record.used_in_workbook:
                with self.subTest(where(record)):
                    self.assertFalse(rules.a3_below_floor(record).value)

    def test_a4_matches_the_workbook_on_nearly_every_record(self):
        answers = rules.a4_test_beats_record(self.book.pump_tests, self.book.public_well_tests)
        differ = [where(r) for r, a in zip(self.book.public_well_tests, answers)
                  if a.value != (r.used_text or "").startswith("No: pump test used instead")
                  and not (a.value and not r.used_in_workbook)]   # replaced and also dropped by the workbook: same end
        # Three records the workbook matched to a test that names another well number or none,
        # which a name match cannot see: Moniteau PWSD 2 well 2, Koshkonong well 3, American Foods Group well 2.
        self.assertLessEqual(len(differ), 3, differ)


class TestAgainstTheWorkbookPartsBF(RuleCase):
    """B2 rebuilds the Public Well Tests sheet's Estimated T; F matches its Storage check column."""

    @classmethod
    def setUpClass(cls):
        cls.book = workbook()

    def test_b2_gives_the_estimated_T_of_all_public_records(self):
        for record in self.book.public_well_tests:
            with self.subTest(where(record)):
                T = rules.b2_theis_from_yield(record.yield_gpm, record.drawdown_ft, record.aquifer,
                                              record.diameter_in).value
                # The sheet shows T to 3 significant figures (29 for 29.4), so allow half a unit or 0.6 percent.
                self.assertLessEqual(abs(T - record.T_estimated), max(0.5, 0.006 * record.T_estimated),
                                     f"{T} against {record.T_estimated}")

    def test_f_matches_the_storage_check(self):
        checked = [t for t in self.book.pump_tests if t.storage_check]
        self.assertTrue(checked)
        for test in checked:
            with self.subTest(where(test)):
                self.assertIs(rules.f_plausible(test.storage_reported).value,
                              test.storage_check.startswith("Plausible"))

    def test_karst_rows(self):
        karst = [row for row in self.book.aquifer_rows if row.method == "B2"]
        self.assertEqual(len(karst), 40)
        for row in karst:
            with self.subTest(row.key):
                self.assertEqual(rules.f_karst_runs(row.S.high, method=row.method).value, {"low": 0.0002, "high": 0.02})

    def test_h_rows(self):
        """
        River-pooled alluvium rows: each river's specific capacity converts at 267 (a river with its
        own test keeps that T), each gets the half to 1.5 times range, and a county on several rivers
        takes the geometric mean of the rivers and the widest range. Rows set by a published test in
        the county (rating 1) or that blend in a local well ("Central value = ...") are rule D's
        business and are left out here.
        """
        pooled = [row for row in self.book.aquifer_rows
                  if "converted at 267" in row.basis and "Central value" not in row.basis and row.rating != 1]
        self.assertGreaterEqual(len(pooled), 15)
        for row in pooled:
            with self.subTest(row.key):
                rivers = [rules.h_pooled_alluvium(float(sc.replace(",", ""))).value
                          for sc in re.findall(r"specific capacity (\d[\d,]*(?:\.\d+)?)", row.basis)]
                rivers += [Range3(0.5 * float(T.replace(",", "")), float(T.replace(",", "")), 1.5 * float(T.replace(",", "")))
                           for T in re.findall(r"T (\d[\d,]*(?:\.\d+)?)(?:, S [\d.]+)? \(test", row.basis)]
                self.assertTrue(rivers, row.basis)
                central = rules.geometric_mean([T.central for T in rivers])
                low, high = min(T.low for T in rivers), max(T.high for T in rivers)
                self.assertEqual((rules.sig3(low), rules.sig3(central), rules.sig3(high)),
                                 (row.T.low, row.T.central, row.T.high))

if __name__ == "__main__":
    unittest.main()
