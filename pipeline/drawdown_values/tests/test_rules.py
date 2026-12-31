"""
Tests for rules.py: one test class per rule (TestA1 ... TestI), plus TestSettings for the
numbers the MGS review settled.

Every case is a hand-made record or a few numbers in fixtures/rules_cases.json, so these
tests need no workbook and no network. They include every worked example in the rules guide
and the workbook's Start Here sheet (the workbook governs where the two differ):
  Wright 471, 513 and 521 gives 513; Hickory 743 and 112 gives about 288; Montgomery 5,160
  and 960 gives about 2,230; Henry 2,096 and 984 gives about 1,440; Wright local 513 against
  model 2,337 is a DISAGREEMENT; the 1991 Norwood test (328, 2,451, 513) uses 513; Cassville
  1B gives T 799 and Monett Well #1 gives T 210.

Run from the top folder:
  python -m unittest pipeline.drawdown_values.tests.test_rules -v
"""

import dataclasses
import json
import unittest
from pathlib import Path

from pipeline.drawdown_values import rules
from pipeline.drawdown_values.records import Cell, PublicWellTest, PumpTest, Range3

FIXTURE = Path(__file__).parent / "fixtures" / "rules_cases.json"
CASES = json.loads(FIXTURE.read_text(encoding="utf-8"))

# The fields a hand-made record leaves out are filled with these empty values.
PUMP_TEST_DEFAULTS = {
    "county": "Example", "well_group": "Example 01", "aquifer": None, "slot": "Bedrock",
    "rate_gpm": None, "minutes_pumped": None, "analysis_method": "Cooper-Jacob straight line",
    "T_values": [], "storage_reported": None, "storage_check": None, "used_in_workbook": None,
    "notes": "", "source_id": None,
}
PUBLIC_WELL_DEFAULTS = {
    "county": "Example", "water_system": "EXAMPLE PWS", "well": "Well #1", "aquifer": None,
    "depth_ft": None, "casing_ft": None, "static_level_ft": None, "yield_gpm": None,
    "drawdown_ft": None, "specific_capacity": None, "T_estimated": None, "used_in_workbook": None,
}


def make_record(kind, values, row=5):
    """Build a PumpTest or PublicWellTest from a fixture. A value for a field the record does
    not have yet (such as the pump test's well name, 'well') is set on the record afterward,
    so these tests work before and after read_workbook's task adds that field."""
    cls, defaults, sheet = {
        "PumpTest": (PumpTest, PUMP_TEST_DEFAULTS, "Pump Tests"),
        "PublicWellTest": (PublicWellTest, PUBLIC_WELL_DEFAULTS, "Public Well Tests"),
    }[kind]
    known = {f.name for f in dataclasses.fields(cls)}
    merged = {**defaults, **values}
    record = cls(cell=Cell(sheet, row, "A"), **{k: v for k, v in merged.items() if k in known})
    for key, value in merged.items():
        if key not in known:
            setattr(record, key, value)
    return record


def make_item(item, row=5):
    """A fixture item for rules D: a plain T number, or a record."""
    if isinstance(item, dict):
        return make_record(item["record"], item["values"], row)
    return item


def case(section, name, group=None):
    """One named case from the fixture."""
    cases = CASES[section] if group is None else CASES[section][group]
    for c in cases:
        if c["case"] == name:
            return c
    raise KeyError(f"No case '{name}' in section {section}")


class RuleTestCase(unittest.TestCase):
    def assertClose(self, actual, expected, rel=0.005, msg=None):
        """Equal within a relative tolerance (half a percent unless given)."""
        self.assertIsNotNone(actual, msg)
        self.assertAlmostEqual(actual, expected, delta=abs(expected) * rel, msg=msg)

    def assertGoodReason(self, answer):
        """Every answer says why, in plain text with no em dash."""
        self.assertIsInstance(answer.reason, str)
        self.assertTrue(answer.reason.strip())
        self.assertNotIn("\u2014", answer.reason)


class TestSettings(RuleTestCase):
    """The settled numbers, exactly as the values file's rules block states them."""

    def test_rules_block(self):
        self.assertEqual(rules.RULES_BLOCK, {
            "A3_floor": {"drawdown_ft": 5, "rate_gpm": 50,
                         "aquifers": ["Ozark", "Cambrian-Ordovician", "St. Francois", "Wilcox"]},
            "B1_fit_start_min": 15, "D_fallback_T": 984, "G_ratio": 3, "H_T_per_specific_capacity": 267,
            "F_plausible": [0.00001, 0.3], "F_karst": {"low": 0.0002, "high_max": 0.02},
            "large_withdrawal": None,
        })

    def test_round3_matches_the_workbook(self):
        self.assertEqual(rules.round3(1436.128), 1440)
        self.assertEqual(rules.round3(2225.668), 2230)
        self.assertEqual(rules.round3(288.47), 288)


class TestA1(RuleTestCase):
    """A1. Tests MGS marked questionable or bad are listed, not used."""

    def test_cases(self):
        for c in CASES["A1"]:
            with self.subTest(c["case"]):
                answer = rules.a1_flagged(make_record("PumpTest", c["test"]))
                self.assertIs(answer.value, c["flagged"])
                self.assertGoodReason(answer)


class TestA2(RuleTestCase):
    """A2. No measurable drawdown: not used. SPADE well 1 and Eureka well 9 are removed."""

    def test_spade_1_and_eureka_9_are_removed(self):
        for name in ("SPADE well 1 is removed", "Eureka well 9 is removed"):
            with self.subTest(name):
                answer = rules.a2_no_measurable_drawdown(make_record("PumpTest", case("A2", name)["test"]))
                self.assertTrue(answer.value)
                self.assertIn("December 30, 2026", answer.reason)

    def test_removed_wells_stop_the_test_counting(self):
        test = make_record("PumpTest", case("A2", "SPADE well 1 is removed")["test"])
        self.assertFalse(rules.a_counts(test).value)

    def test_cases(self):
        for c in CASES["A2"]:
            with self.subTest(c["case"]):
                answer = rules.a2_no_measurable_drawdown(make_record("PumpTest", c["test"]))
                self.assertIs(answer.value, c["removed"])
                self.assertGoodReason(answer)


class TestA3(RuleTestCase):
    """A3. The 5 ft and 50 gpm floors, for Ozark, Cambrian-Ordovician, St. Francois and Wilcox only."""

    def run_case(self, c):
        record = make_record(c["record"], c["values"])
        return rules.a3_below_floor(record, c.get("aquifer"))

    def test_ozark_record_at_4_ft_is_out(self):
        self.assertTrue(self.run_case(case("A3", "Ozark record at 4 ft is out")).value)

    def test_alluvium_record_at_4_ft_is_in(self):
        answer = self.run_case(case("A3", "alluvium record at 4 ft is in"))
        self.assertFalse(answer.value)
        self.assertIn("alluvium", answer.reason)

    def test_drift_record_at_40_gpm_is_in(self):
        answer = self.run_case(case("A3", "drift record at 40 gpm is in"))
        self.assertFalse(answer.value)
        self.assertIn("glacial drift", answer.reason)

    def test_st_clair_test_is_listed_not_used(self):
        answer = self.run_case(case("A3", "St. Clair County test, 1.25 ft at 40 gpm, is listed not used"))
        self.assertTrue(answer.value)
        self.assertIn("under 5 ft of drawdown", answer.reason)
        self.assertIn("under 50 gpm", answer.reason)

    def test_cases(self):
        for c in CASES["A3"]:
            with self.subTest(c["case"]):
                answer = self.run_case(c)
                self.assertIs(answer.value, c["below_floor"])
                self.assertGoodReason(answer)


class TestA4(RuleTestCase):
    """A4. A usable pump test replaces the public-well record of the same well."""

    def test_cases(self):
        fixture = CASES["A4"]
        tests = [make_record("PumpTest", values, row) for row, values in enumerate(fixture["tests"], start=5)]
        records = [make_record("PublicWellTest", c["values"], row)
                   for row, c in enumerate(fixture["records"], start=5)]
        answers = rules.a4_test_beats_record(tests, records)
        self.assertEqual(len(answers), len(records))
        for c, answer in zip(fixture["records"], answers):
            with self.subTest(c["case"]):
                self.assertIs(answer.value, c["replaced"])
                self.assertGoodReason(answer)

    def test_another_matching_rule_can_be_given(self):
        test = make_record("PumpTest", {"well": "Unnumbered test", "T_values": [500]})
        record = make_record("PublicWellTest", {"water_system": "ANY PWS", "well": "Well #9"})
        answers = rules.a4_test_beats_record([test], [record], same_well=lambda t, r: True)
        self.assertTrue(answers[0].value)


class TestB1(RuleTestCase):
    """B1. Cooper-Jacob straight-line fits start at 15 minutes (the guide's 30 is out of date)."""

    def test_fit_starts_at_15_minutes(self):
        self.assertEqual(rules.FIT_START_MIN, 15)
        c = case("B1", "readings at 15 and 20 minutes make a line (a 30-minute start would give none)")
        window = rules.b1_fit_window(c["readings"])
        self.assertEqual([m for m, _ in window], [15, 20])
        self.assertClose(rules.b1_cooper_jacob(c["readings"], c["rate_gpm"]).value, c["T"])

    def test_cases(self):
        for c in CASES["B1"]:
            with self.subTest(c["case"]):
                answer = rules.b1_cooper_jacob(c["readings"], c["rate_gpm"], c.get("end_min"))
                self.assertGoodReason(answer)
                if c["T"] is None:
                    self.assertIsNone(answer.value)
                    continue
                self.assertClose(answer.value, c["T"])
                self.assertEqual(answer.detail["start_min"], c["start_min"])
                self.assertEqual(answer.detail["readings"], c["readings_used"])

    def test_formula(self):
        # 2.303 Q / (4 pi ds): 101.5 gpm and 7.6 ft per log cycle is about 471 ft²/day.
        readings = [(15, 10.0), (150, 17.6)]
        self.assertClose(rules.b1_cooper_jacob(readings, 101.5).value, 471.1, rel=0.002)


class TestB2(RuleTestCase):
    """B2. Theis for 1 day, no well loss, S 0.0001 bedrock, 0.001 drift, 0.2 alluvium."""

    def test_cassville_1b_and_monett_well_1(self):
        for name, expected in (("Cassville 1B (Public Well Tests): 375 gpm, 130 ft, 12 in", 799),
                               ("Monett Well #1 (Public Well Tests): 235 gpm, 293 ft, 10 in", 210)):
            with self.subTest(name):
                c = case("B2", name)
                answer = rules.b2_theis_from_yield(c["rate_gpm"], c["drawdown_ft"], c["slot"], c["diameter_in"])
                self.assertEqual(round(answer.value), expected)

    def test_cases(self):
        for c in CASES["B2"]:
            with self.subTest(c["case"]):
                answer = rules.b2_theis_from_yield(c["rate_gpm"], c["drawdown_ft"], c["slot"], c["diameter_in"])
                self.assertGoodReason(answer)
                if "T" in c and c["T"] is None:
                    self.assertIsNone(answer.value)
                    continue
                if "T" in c:
                    self.assertClose(answer.value, c["T"], rel=0.002)
                self.assertEqual(answer.detail["S"], c["S"])

    def test_solved_T_gives_back_the_drawdown(self):
        answer = rules.b2_theis_from_yield(980, 25, "Alluvial", 10)
        back = rules.theis_drawdown(answer.value, 0.2, 980, 10 / 2 / 12, 1)
        self.assertAlmostEqual(back, 25, places=6)

    def test_well_function(self):
        # Standard table values of W(u).
        for u, w in ((1e-4, 8.6332), (0.01, 4.0379), (1.0, 0.21938), (5.0, 0.001148)):
            with self.subTest(u=u):
                self.assertClose(rules.theis_w(u), w, rel=0.0005)


class TestB3(RuleTestCase):
    """B3. Several lines on one analysis: the last (late-time) line."""

    def test_cases(self):
        for c in CASES["B3"]:
            with self.subTest(c["case"]):
                answer = rules.b3_late_line(c["T_values"])
                self.assertEqual(answer.value, c["T"])
                self.assertGoodReason(answer)


class TestC(RuleTestCase):
    """C. Evidence rating 1 to 5 with its words."""

    def test_cases(self):
        for c in CASES["C"]:
            with self.subTest(c["case"]):
                answer = rules.c_rating(c["evidence"])
                self.assertEqual(answer.value, c["rating"])
                self.assertEqual(answer.reason, c["words"])

    def test_rating_from_text(self):
        self.assertEqual(rules.rating_from_text("5 Regional or analog value"), 5)
        self.assertIsNone(rules.rating_from_text(""))


class TestD(RuleTestCase):
    """D. The central value ladder."""

    def run_case(self, c):
        kwargs = {
            "pump_tests": [make_item(x, row) for row, x in enumerate(c.get("pump_tests", []), start=5)],
            "yield_estimates": [make_item(x, row) for row, x in enumerate(c.get("yield_estimates", []), start=50)],
            "published": c.get("published"),
            "model_median": c.get("model_median"),
            "regional": c.get("regional"),
        }
        if "fallback_T" in c:
            kwargs["fallback_T"] = c["fallback_T"]
        return rules.d_central(**kwargs)

    def test_worked_examples(self):
        for name, shown in (("Wright: 471, 513 and 521 gives 513", 513),
                            ("Hickory: 743 and 112 gives about 288", 288),
                            ("Montgomery: 5,160 and 960 gives about 2,230", 2230),
                            ("Henry: 2,096 and 984 gives about 1,440", 1440)):
            with self.subTest(name):
                self.assertEqual(rules.round3(self.run_case(case("D", name)).value), shown)

    def test_repeat_analyses_are_averaged_first(self):
        c = case("D", "repeat analyses of one well are averaged first (geometric mean)")
        tests = [make_item(x) for x in c["pump_tests"]]
        self.assertEqual(len(rules.well_values(tests)), 1)
        self.assertClose(rules.well_values(tests)[0], 600, rel=1e-9)

    def test_cases(self):
        for c in CASES["D"]:
            with self.subTest(c["case"]):
                answer = self.run_case(c)
                self.assertGoodReason(answer)
                if c["central"] is None:
                    self.assertIsNone(answer.value)
                    continue
                self.assertClose(answer.value, c["central"])
                self.assertEqual(answer.detail["step"], c["step"])


class TestE(RuleTestCase):
    """E. Low and high: percentiles at 5+ wells, else full spread, widened for 1 or 2 wells."""

    def test_cases(self):
        for c in CASES["E"]:
            with self.subTest(c["case"]):
                answer = rules.e_low_high(c["wells"], c.get("model_range"), c.get("also_cover", ()))
                self.assertGoodReason(answer)
                if c["low"] is None:
                    self.assertIsNone(answer.value)
                    continue
                low, high = answer.value
                self.assertClose(low, c["low"], rel=1e-9)
                self.assertClose(high, c["high"], rel=1e-9)


class TestF(RuleTestCase):
    """F. Storage from USGS; plausible 0.00001 to 0.3; karst runs 0.0002 and up to 0.02."""

    def test_plausible_edges(self):
        for c in CASES["F"]["plausible"]:
            with self.subTest(c["case"]):
                answer = rules.f_plausible(c["S"])
                self.assertIs(answer.value, c["plausible"])
                self.assertGoodReason(answer)

    def test_karst_runs(self):
        for c in CASES["F"]["karst"]:
            with self.subTest(c["case"]):
                answer = rules.f_karst_runs(c["S"])
                self.assertEqual(answer.value, {"low": c["low"], "high": c["high"]})
                self.assertGoodReason(answer)

    def test_storage_comes_from_usgs(self):
        for c in CASES["F"]["storage"]:
            with self.subTest(c["case"]):
                answer = rules.f_storage(c["usgs"], c["reported"])
                self.assertEqual(answer.value, c["value"])
                self.assertEqual([list(x) for x in answer.detail["reported_checked"]], c["reported_checked"])
                self.assertGoodReason(answer)


class TestG(RuleTestCase):
    """G. Local and model more than 3 times apart: DISAGREEMENT, run both."""

    def test_wright_is_a_disagreement(self):
        answer = rules.g_disagreement(513, 2337)
        self.assertTrue(answer.value)
        self.assertTrue(answer.detail["run_both"])
        self.assertIn("DISAGREEMENT", answer.reason)
        self.assertIn("0.22 times", answer.reason)

    def test_cases(self):
        for c in CASES["G"]:
            with self.subTest(c["case"]):
                answer = rules.g_disagreement(c["local_T"], c["model_T"])
                self.assertIs(answer.value, c["disagreement"])
                self.assertGoodReason(answer)
                if c["disagreement"] is not None:
                    self.assertClose(answer.detail["ratio"], c["ratio"], rel=0.001)


class TestH(RuleTestCase):
    """H. River-pooled alluvium: 267 ft²/day per gpm/ft, range half to 1.5 times."""

    def test_cases(self):
        for c in CASES["H"]:
            with self.subTest(c["case"]):
                answer = rules.h_pooled_alluvium(c["specific_capacity"])
                self.assertGoodReason(answer)
                if c["central"] is None:
                    self.assertIsNone(answer.value)
                    continue
                self.assertIsInstance(answer.value, Range3)
                self.assertClose(answer.value.central, c["central"], rel=1e-9)
                self.assertClose(answer.value.low, c["low"], rel=1e-9)
                self.assertClose(answer.value.high, c["high"], rel=1e-9)

    def test_grand_river_matches_the_workbook(self):
        T = rules.h_pooled_alluvium(16).value
        self.assertEqual((rules.round3(T.low), rules.round3(T.central), rules.round3(T.high)), (2140, 4270, 6410))


class TestI(RuleTestCase):
    """I. Site test when the rating is 4 or 5, or the high case affects a well; never by size alone."""

    def test_rating_3_no_well_affected_ten_million_gallons_needs_no_site_test(self):
        c = case("I", "rating 3, no well affected, 10,000,000 gal/day: no site test")
        answer = rules.i_site_test(c["rating"], c["affects"], c["withdrawal_gal_per_day"])
        self.assertFalse(answer.value)
        self.assertIn("large withdrawal is undefined", answer.reason)

    def test_cases(self):
        for c in CASES["I"]:
            with self.subTest(c["case"]):
                answer = rules.i_site_test(c["rating"], c["affects"], c.get("withdrawal_gal_per_day"))
                self.assertIs(answer.value, c["needed"])
                self.assertEqual(answer.detail["reasons"], c.get("reasons", []))
                self.assertGoodReason(answer)


if __name__ == "__main__":
    unittest.main()
