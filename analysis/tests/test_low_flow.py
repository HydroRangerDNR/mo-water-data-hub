"""
Which low flow the survey gives for a point (analysis/low_flow.py), rule by
rule: with made-up gages and dams first, then at two real places below large
dams, recorded on 2027-01-01 (fixtures/low_flow_dam_cases.json).
"""

import json
import re
import unittest

from analysis import answers, body, low_flow, query, review
from analysis import springs as springs_module
from analysis.tests.test_page_one import DATA, FIXTURES, files, row, survey

RECORD = {"drainage_sqmi": 100.0, "q7_10_cfs": 10.0, "p5_cfs": 15.0, "p10_cfs": 20.0, "begin": "1990-04-01", "end": "2026-03-31", "years": 36,
          "zero_flow_years": 0, "short_record": False, "regulated_by": None, "usgs": []}
DAMS = {"regulated_rivers": {"Big River": {"dams": "Big Dam (1950)", "begins": "1952-04-01"}}}
ESTIMATE = {"status": "ok", "q7_10_cfs": 3.0, "site_drainage_sqmi": 90.0, "reach_drainage_sqmi": 95.0, "outside_range": False, "time": "2027-01-01T00:00:00Z",
            "regions": [{"number": 2, "name": "Ozark Plateaus", "standard_error_pct": 51, "share_pct": 100, "q7_10_cfs": 3.0, "inputs": []}]}
REQ = {"cfs": 1.547, "trace_mi": 30}


def gage_row(number, river_mi, where="Upstream", same_river=True, spring=False):
    """A gage of the trace."""
    return {"layer": "gage", "name": f"Big River at Town {number}, MO", "id": f"USGS-{number}", "where": where, "river_mi": river_mi, "dist_mi": river_mi,
            "town": f"Town {number}", "at_point": river_mi < 0.1, "spring": spring, "same_river": same_river, "props": {"drainage_sqmi": None}}


def dam(river_mi, where="Upstream", storage=50_000, name="Big Dam"):
    """A dam of the trace."""
    return {"layer": "dam", "name": name, "id": name, "where": where, "river_mi": river_mi, "dist_mi": river_mi, "props": {"max_storage_acft": storage}}


def choose(rows, records, site_sqmi=90.0, estimate=None, side_channel=False, unmatched=None, springs=()):
    """What at_site() says for a trace with these rows; records: {gage number: what differs from RECORD}; springs: (id, river miles), up is below zero."""
    joining = [{"id": site_id, "name": springs_module.SPRINGS[site_id]["name"], "mile": mile} for site_id, mile in springs]
    trace = {"available": True, "rows": rows, "river": {"side_channel": side_channel}, "unmatched_gage": unmatched, "springs": joining}
    data = {low_flow.LOW_FLOW_FILE: {"gages": {"x": RECORD, **{str(n): {**RECORD, **changes} for n, changes in records.items()}}, **DAMS}}
    return low_flow.at_site(REQ, trace, data, {"site_drainage_sqmi": site_sqmi, "streamstats": estimate})


class TestTheGageUsed(unittest.TestCase):
    """The nearest gage on the same river, of about the same size, with no large dam between."""

    def test_scaled_by_drainage_area(self):
        low = choose([gage_row(1, 5.0)], {1: {}})
        self.assertEqual((low["status"], low["cfs"], low["gage"]["ratio"]), ("scaled", 9.0, 0.9))
        self.assertIn("scaled by drainage area", low["source"])
        self.assertEqual(low["date"], "2026-03-31")

    def test_nearly_the_same_size_is_not_scaled(self):
        self.assertEqual(choose([gage_row(1, 5.0)], {1: {}}, site_sqmi=102.0)["status"], "at_point")
        self.assertEqual(choose([gage_row(1, 5.0)], {1: {}}, site_sqmi=102.0)["cfs"], 10.0)

    def test_where_dams_control_the_river_it_is_never_scaled(self):
        low = choose([gage_row(1, 5.0)], {1: {"regulated_by": "Big River"}})
        self.assertEqual((low["status"], low["cfs"], low["gage"]["dams"], low["gage"]["dams_from"]), ("at_point", 10.0, "Big Dam (1950)", "1952-04-01"))
        # Nor does it need the areas; but a basin of another size is another river's.
        self.assertEqual(choose([gage_row(1, 5.0)], {1: {"regulated_by": "Big River"}}, site_sqmi=None)["cfs"], 10.0)
        self.assertIsNone(choose([gage_row(1, 5.0)], {1: {"regulated_by": "Big River"}}, site_sqmi=20.0)["cfs"])

    def test_a_gage_on_another_river_is_never_used(self):
        for same in (False, None):
            low = choose([gage_row(1, 0.0, "Downstream", same_river=same)], {1: {"regulated_by": "Big River"}})
            self.assertEqual((low["status"], low["cfs"], low["gage"]), ("unknown", None, None))

    def test_the_basin_ratio_limits(self):
        for site, used in ((40.0, True), (39.0, False), (150.0, True), (151.0, False)):
            self.assertEqual(choose([gage_row(1, 5.0)], {1: {}}, site_sqmi=site)["cfs"] is not None, used, site)

    def test_a_large_dam_between(self):
        low = choose([gage_row(1, 5.0, "Downstream"), dam(3.0, "Downstream")], {1: {}})
        self.assertEqual((low["status"], low["cfs"]), ("gage_only", None))
        self.assertTrue(low["reason"].startswith("A large dam, Big Dam, is between the gage and this point, and "), low["reason"])
        # A small dam, a dam past the gage and a dam the other way change nothing.
        for other in (dam(3.0, "Downstream", storage=9_999), dam(6.0, "Downstream"), dam(3.0, "Upstream")):
            self.assertIsNotNone(choose([gage_row(1, 5.0, "Downstream"), other], {1: {}})["cfs"])

    def test_at_the_point_the_land_is_not_compared(self):
        # However the two were measured, the gage's water is the point's: 42.5 square miles against 100 at Bennett Spring.
        for site in (5.0, 42.5, 105.0, 500.0, None):
            low = choose([gage_row(1, 0.05)], {1: {}}, site_sqmi=site, estimate=ESTIMATE)
            self.assertEqual((low["status"], low["cfs"], low["gage"]["ratio"]), ("at_point", 10.0, None), site)
        self.assertEqual(choose([gage_row(1, 0.15)], {1: {}}, site_sqmi=105.0)["status"], "scaled")
        # A large dam between them, however near, still parts them.
        self.assertIsNone(choose([gage_row(1, 0.09, "Downstream"), dam(0.03, "Downstream")], {1: {}})["cfs"])

    def test_a_springs_gage(self):
        low = choose([gage_row(1, 1.2, spring=True)], {1: {"drainage_sqmi": 2.85}}, estimate=ESTIMATE)
        self.assertEqual((low["status"], low["cfs"], low["gage"]["ratio"]), ("at_point", 10.0, None))
        rows = {r["item"]: r["value"] for r in low_flow.low_flow_table(low, REQ)["rows"]}
        self.assertIn("the gage measures the spring that this stream runs from", rows["How it was worked out"])
        # Above the spring its water is not there yet.
        low = choose([gage_row(1, 1.2, "Downstream", spring=True)], {1: {}}, estimate=ESTIMATE)
        self.assertEqual((low["status"], low["passed_over"][0]["why"]), ("estimate", "The gage measures a spring that comes up below this point"))

    def test_the_length_of_the_record(self):
        said = {name: (low_flow.record_words({**RECORD, **changes}), low_flow.record_words({**RECORD, **changes}, table=True)) for name, changes in {
            "whole": {}, "short": {"begin": "2015-04-01", "years": 11, "short_record": True},
            "gaps": {"begin": "1963-04-01", "years": 11, "short_record": True}}.items()}
        self.assertEqual(said, {
            "whole": ("36 years of record, April 1990 to March 2026", "April 1990 to March 2026, 36 years"),
            "short": ("only 11 years of record, April 2015 to March 2026", "April 2015 to March 2026, 11 years"),
            "gaps": ("only 11 complete years between April 1963 and March 2026", "11 complete years between April 1963 and March 2026")})

    def test_dry_weeks_are_told_wherever_the_gage_is_used(self):
        river = {"away_mi": None, "the": "the river"}
        here = " ".join(answers.low_flow_source(choose([gage_row(1, 0.0)], {1: {"zero_flow_years": 3}}), river))
        self.assertIn("The river stopped flowing for a week or more in 3 of 36 years.", here)
        scaled = " ".join(answers.low_flow_source(choose([gage_row(1, 5.0)], {1: {"zero_flow_years": 1}}), river))
        self.assertIn("The river stopped flowing at that gage for a week or more in 1 of 36 years.", scaled)
        self.assertNotIn("stopped flowing", " ".join(answers.low_flow_source(choose([gage_row(1, 5.0)], {1: {}}), river)))
        both = [gage_row(1, 5.0), gage_row(2, 8.0, "Downstream")]
        for upper, lower, said in ((3, 1, "in 3 of 36 years at the upper gage and 1 of 36 years at the lower gage."), (3, 0, "in 3 of 36 years at the upper gage.")):
            low = choose(both, {1: {"zero_flow_years": upper, "drainage_sqmi": 50.0}, 2: {"zero_flow_years": lower, "drainage_sqmi": 150.0, "q7_10_cfs": 15.0}})
            self.assertIn(f"The river stopped flowing for a week or more {said}", answers.low_flow_source(low, river))

    def test_with_an_area_unknown_only_a_gage_within_a_mile(self):
        near, far = (choose([gage_row(1, away)], {1: {}}, site_sqmi=None) for away in (0.9, 1.1))
        self.assertEqual((near["status"], near["cfs"]), ("at_point", 10.0))
        self.assertEqual(far["status"], "gage_only")

    def test_the_next_gage_when_the_nearest_has_a_short_record(self):
        low = choose([gage_row(1, 2.0), gage_row(2, 8.0, "Downstream")], {2: {"drainage_sqmi": 60.0}})
        self.assertEqual((low["status"], low["cfs"], low["gage"]["id"]), ("scaled", 15.0, "USGS-2"))
        self.assertEqual(low["passed_over"], [{"name": "Big River at Town 1, MO", "id": "USGS-1", "why": "The gage has under 10 years of record",
                                               "said": "The Town 1 gage, 2.0 river miles upstream, has under 10 years of record, so its low flow is not used."}])
        low = choose([gage_row(1, 2.0), gage_row(2, 8.0)], {2: {"drainage_sqmi": 20.0}})
        self.assertEqual((low["status"], low["gage"]["nearest"]), ("gage_only", False))
        self.assertEqual(choose([gage_row(1, 2.0)], {})["status"], "short")

    def test_a_longer_record_is_named_beside_a_short_one(self):
        low = choose([gage_row(1, 2.0), gage_row(2, 8.0)], {1: {"short_record": True, "years": 11}, 2: {"q7_10_cfs": 9.0}})
        self.assertEqual(low["longer"], {"town": "Town 2", "years": 36, "q7_10_cfs": 9.0})

    def test_on_a_side_channel_the_channels_own_land_is_not_the_rivers(self):
        low = choose([gage_row(1, 0.0)], {1: {}}, site_sqmi=1.5, side_channel=True)
        self.assertEqual((low["status"], low["cfs"]), ("at_point", 10.0))
        low = choose([], {}, estimate=ESTIMATE, side_channel=True)
        self.assertEqual((low["status"], low["cfs"]), ("unknown", None))
        self.assertIn("side channel", low["reason"])


class TestBetweenTwoGages(unittest.TestCase):
    """With a gage above and one below, the value is on the line between the two, flow and land both on a log scale."""
    UP, DOWN = gage_row(1, 5.0), gage_row(2, 8.0, "Downstream")

    def test_on_the_line_between_them(self):
        low = choose([self.UP, self.DOWN], {1: {"drainage_sqmi": 50.0, "q7_10_cfs": 2.0}, 2: {"drainage_sqmi": 200.0, "q7_10_cfs": 32.0}}, site_sqmi=100.0)
        self.assertEqual((low["status"], low["gage"]["id"], low["between"]["id"], low["other"]), ("scaled", "USGS-1", "USGS-2", None))
        self.assertAlmostEqual(low["cfs"], 8.0)      # halfway in land on a log scale, so halfway in flow: 2, 8, 32
        self.assertEqual(low["passed_over"], [])
        said = answers.low_flow_source(low, {"away_mi": None, "the": "the river"})[0]
        self.assertIn("is about 8 cfs here, worked out by drainage area between the Town 1 gage, 5.0 river miles upstream (2 cfs), and "
                      "the Town 2 gage, 8.0 river miles downstream (32 cfs).", said)
        rows = {r["item"]: r["value"] for r in low_flow.low_flow_table(low, REQ)["rows"]}
        self.assertIn("log scale", rows["How it was worked out"])
        # How far off it can be: the middle error of the trial in docs/METHODS.md, so half are farther off.
        methods = " ".join((FIXTURES.parents[2] / "docs/METHODS.md").read_text(encoding="utf-8").split())
        middle = re.search(r"at 40 Missouri gages the middle error is (\d+%)", methods).group(1)
        self.assertIn(f"Half of such values are off by over {middle}.", said)
        self.assertIn(f"half the values worked out this way were off by more than {middle}.", rows["How it was worked out"])
        self.assertNotIn("typically", said + rows["How it was worked out"])
        self.assertTrue(rows["Low flow at that second gage"].startswith("32 cfs, from April 1990"))
        self.assertEqual([r["flow"] for r in body.low_flow_rows(low, None, 1.547)][-1], "At this point: low flow, worked out between the two gages")

    def test_it_meets_each_gages_own_value(self):
        records = {1: {"drainage_sqmi": 50.0, "q7_10_cfs": 2.0}, 2: {"drainage_sqmi": 200.0, "q7_10_cfs": 32.0}}
        for site, near in ((52.0, 2.0), (192.0, 32.0)):
            self.assertAlmostEqual(choose([self.UP, self.DOWN], records, site_sqmi=site)["cfs"] / near, 1, delta=0.1)

    def test_a_river_that_dries_up_at_the_upper_gage(self):
        low = choose([self.UP, self.DOWN], {1: {"drainage_sqmi": 50.0, "q7_10_cfs": 0}, 2: {"drainage_sqmi": 150.0, "q7_10_cfs": 4.0}}, site_sqmi=100.0)
        self.assertAlmostEqual(low["cfs"], 2.0)

    def test_when_the_nearest_gage_is_used_alone(self):
        fits = {1: {"drainage_sqmi": 80.0}, 2: {"drainage_sqmi": 150.0, "q7_10_cfs": 15.0}}
        for why, rows, records in (
                ("less water at the lower gage", [self.UP, self.DOWN], {**fits, 2: {"drainage_sqmi": 150.0, "q7_10_cfs": 9.0}}),
                ("more land here than at the lower gage", [self.UP, self.DOWN], {**fits, 2: {"drainage_sqmi": 95.0, "q7_10_cfs": 15.0}}),
                ("dams control the river", [self.UP, self.DOWN], {**fits, 2: {**fits[2], "regulated_by": "Big River"}}),
                ("a large dam between", [self.UP, self.DOWN, dam(3.0, "Downstream")], fits),
                ("the lower gage has a short record", [self.UP, gage_row(3, 8.0, "Downstream")], fits)):
            low = choose(rows, records, site_sqmi=100.0)
            self.assertEqual((low["status"], low["cfs"], low["between"]), ("scaled", 12.5, None), why)
        low = choose([self.UP, self.DOWN], {1: {"drainage_sqmi": 20.0}, 2: {"drainage_sqmi": 900.0, "q7_10_cfs": 90.0}}, site_sqmi=100.0)
        self.assertEqual((low["status"], low["between"]), ("gage_only", None))     # neither is of about the site's size


class TestTwoGagesThatDisagree(unittest.TestCase):
    """The next gage's value is given too when it is more than 2 times higher or lower."""

    def test_both_are_given(self):
        rows = [gage_row(1, 5.0), gage_row(2, 9.0)]
        low = choose(rows, {1: {"q7_10_cfs": 4.0}, 2: {"q7_10_cfs": 10.0}})
        self.assertEqual((low["cfs"], low["other"]["id"], low["other"]["cfs"]), (3.6, "USGS-2", 9.0))
        river = {"away_mi": None, "the": "the river", "this": "this river"}
        self.assertEqual(answers._known_low_flow(low, 1.547, river),
                         "In a dry spell that comes about 1 year in 10, the river still carries about 2.3 million to 5.8 million gallons a day; two gages disagree. "
                         "That is at least 2.3 times this amount.")
        for amount, said in ((None, "two gages disagree."), (3.0, "This amount is at most 83% of that."), (5.0, "This amount is between the two."),
                             (20.0, "Both are less than this amount.")):
            self.assertTrue(answers._known_low_flow(low, amount, river).endswith(said), amount)
        self.assertIn("The next gage on it, the Town 2 gage, 9.0 river miles upstream, gives 9 cfs here instead.", answers.low_flow_source(low, river))
        self.assertIn("By the next gage, Big River at Town 2, MO", [r["item"] for r in low_flow.low_flow_table(low, REQ)["rows"]])
        self.assertEqual([r["cfs"] for r in body.low_flow_rows(low, None, 1.547)], ["4", "3.6", "9"])
        # With a short record at the first, the second is named once.
        low = choose(rows, {1: {"q7_10_cfs": 4.0, "short_record": True, "years": 11}, 2: {"q7_10_cfs": 10.0}})
        self.assertEqual((low["other"]["id"], low["longer"]), ("USGS-2", None))

    def test_not_when_they_agree_or_measure_something_else(self):
        rows = [gage_row(1, 5.0), gage_row(2, 9.0)]
        for first, second in (({"q7_10_cfs": 4.0}, {"q7_10_cfs": 7.9}), ({"q7_10_cfs": 0.01}, {"q7_10_cfs": 0.09}), ({}, {"q7_10_cfs": 90.0, "regulated_by": "Big River"}),
                              ({}, {"q7_10_cfs": 90.0, "drainage_sqmi": 30.0})):
            self.assertIsNone(choose(rows, {1: first, 2: second})["other"])
        # A gage at the point measures the water here, whatever another gives.
        self.assertIsNone(choose([gage_row(1, 0.0), gage_row(2, 9.0)], {1: {"q7_10_cfs": 1.0}, 2: {}})["other"])


class TestBigSprings(unittest.TestCase):
    """A big spring's water is never scaled by land: counted whole below the spring, left out above it."""
    GREER, ROUND = "USGS-07071000", "USGS-07065000"     # a spring whose gage works (its value is in the file), and one whose gage closed
    FLOW = {"07071000": {"q7_10_cfs": 100.0}}

    def test_added_below_the_spring(self):
        low = choose([gage_row(1, 5.0)], {1: {}, **self.FLOW}, springs=[(self.GREER, -2.0)])
        self.assertEqual((low["status"], low["cfs"]), ("scaled", 109.0))           # 10 x 0.9, and all of the spring's 100
        self.assertEqual(low["springs"], [{"id": self.GREER, "name": "Greer Spring", "q7_10_cfs": 100.0, "closed": None, "added": True}])
        # Even where the two drain nearly the same land, and the gage would be used as it is.
        self.assertAlmostEqual(choose([gage_row(1, 5.0)], {1: {}, **self.FLOW}, site_sqmi=101.0, springs=[(self.GREER, -2.0)])["cfs"], 110.1)
        self.assertIn("with all of the low flow of Greer Spring", low["source"])

    def test_a_gage_below_the_spring_cannot_stand_for_a_site_above_it(self):
        rows = [gage_row(1, 5.0, "Downstream")]
        low = choose(rows, {1: {"q7_10_cfs": 150.0}, **self.FLOW}, springs=[(self.GREER, 2.0)])
        self.assertEqual((low["status"], low["cfs"]), ("gage_only", None))
        self.assertTrue(low["reason"].startswith("The gage also measures the water of Greer Spring, which joins the river below this point, and "), low["reason"])
        low = choose(rows, {1: {"q7_10_cfs": 150.0}, **self.FLOW}, estimate=ESTIMATE, springs=[(self.GREER, 2.0)])
        self.assertEqual(answers.low_flow_source(low, {"away_mi": None})[0], "The Town 1 gage, 5.0 river miles downstream, also measures the water of Greer Spring, "
                         "which joins the river below this point, so its low flow is not used.")
        # A spring past the gage changes nothing.
        self.assertEqual(choose(rows, {1: {}, **self.FLOW}, springs=[(self.GREER, 6.0)])["cfs"], 9.0)

    def test_between_two_gages_it_is_taken_out_first(self):
        rows, records = [gage_row(1, 5.0), gage_row(2, 8.0, "Downstream")], {
            1: {"drainage_sqmi": 50.0, "q7_10_cfs": 2.0}, 2: {"drainage_sqmi": 200.0, "q7_10_cfs": 132.0}, **self.FLOW}
        above = choose(rows, records, site_sqmi=100.0, springs=[(self.GREER, 2.0)])
        below = choose(rows, records, site_sqmi=100.0, springs=[(self.GREER, -2.0)])
        self.assertAlmostEqual(above["cfs"], 8.0)
        self.assertAlmostEqual(below["cfs"], 108.0)
        river = {"away_mi": None, "the": "the river"}
        self.assertIn("Greer Spring joins below this point, so its 100 cfs is left out.", answers.low_flow_source(above, river))
        self.assertIn("Greer Spring joins above this point, so its 100 cfs is counted whole.", answers.low_flow_source(below, river))

    def test_above_both_it_is_not_scaled(self):
        low = choose([gage_row(1, 5.0, "Downstream")], {1: {"q7_10_cfs": 110.0}, **self.FLOW}, springs=[(self.GREER, -2.0)])
        self.assertAlmostEqual(low["cfs"], 109.0)
        # Unless the river carries less than the spring gives it: then its water is gone again.
        low = choose([gage_row(1, 5.0, "Downstream")], {1: {"q7_10_cfs": 50.0}, **self.FLOW}, springs=[(self.GREER, -2.0)])
        self.assertEqual((low["cfs"], low["springs"]), (45.0, []))

    def test_a_closed_gages_value_and_year(self):
        low = choose([gage_row(1, 5.0)], {1: {}}, springs=[(self.ROUND, -2.0)])
        self.assertAlmostEqual(low["cfs"], 9.0 + 12.6)
        self.assertEqual(low["springs"][0]["closed"], 1979)

    def test_below_dams_nothing_is_added(self):
        self.assertEqual(choose([gage_row(1, 5.0)], {1: {"regulated_by": "Big River"}, **self.FLOW}, springs=[(self.GREER, -2.0)])["cfs"], 10.0)


class TestTheEstimate(unittest.TestCase):
    """USGS StreamStats, only with no gage to use and no large dam upstream."""

    def test_used_when_no_gage_can_be(self):
        low = choose([], {}, estimate=ESTIMATE)
        self.assertEqual((low["status"], low["cfs"], low["error_pct"], low["date"]), ("estimate", 3.0, 51, "2027-01-01"))
        self.assertEqual(choose([gage_row(1, 5.0)], {1: {}}, estimate=ESTIMATE)["status"], "scaled")

    def test_page_one_gives_the_real_reason_the_gage_is_not_used(self):
        below, far = [gage_row(1, 5.0, "Downstream")], "The Town 1 gage, 5.0 river miles {}, "
        for rows, records, site, reason in (
                ([gage_row(1, 0.0)], {}, 90.0, "The gage here has under 10 years of record, so its low flow is not used."),
                ([gage_row(1, 5.0)], {}, 90.0, far.format("upstream") + "has under 10 years of record, so its low flow is not used."),
                ([gage_row(1, 5.0)], {1: {"drainage_sqmi": 10.0}}, 90.0,
                 far.format("upstream") + "measures too small a share of the basin to scale from, so its low flow is not used."),
                (below, {1: {"drainage_sqmi": 900.0}}, 90.0,
                 far.format("downstream") + "measures a much larger basin than this point has, so its low flow is not used."),
                ([*below, dam(3.0, "Downstream")], {1: {}}, 90.0,
                 "A large dam, Big Dam, is between the Town 1 gage, 5.0 river miles downstream, and this point, so that gage's low flow is not used."),
                (below, {1: {}}, None, "How much land drains to this point is not known, so the value at the Town 1 gage, 5.0 river miles downstream, can't be scaled.")):
            low = choose(rows, records, site_sqmi=site, estimate={**ESTIMATE, "site_drainage_sqmi": site})
            self.assertEqual(low["status"], "estimate", reason)
            self.assertEqual(answers.low_flow_source(low, {"away_mi": None})[0], reason)

    def test_not_when_a_gage_at_the_point_could_not_be_placed(self):
        here = {"name": "Big Spring near Town 1", "id": "USGS-1"}
        low = choose([], {1: {}}, estimate=ESTIMATE, unmatched=here)
        self.assertEqual((low["status"], low["cfs"], low["unmatched"]), ("unknown", None, {**here, "q7_10_cfs": 10.0}))
        self.assertEqual(low["reason"], "The Big Spring near Town 1 gage, which is at this point, could not be matched to this stream, so no estimate is given.")
        rows = {r["item"]: r["value"] for r in low_flow.low_flow_table(low, REQ)["rows"]}
        self.assertTrue(rows["Not used: Big Spring near Town 1"].endswith("Its own low flow is 10 cfs."))
        # One with too short a record has no low flow to set against the estimate.
        self.assertEqual(choose([], {}, estimate=ESTIMATE, unmatched=here)["status"], "estimate")

    def test_which_way_karst_can_move_it(self):
        for losing, springs, said in (([1], [], ["This area has losing streams; the real low flow may be much lower."]),
                                      ([1], [1], ["This area has losing streams and springs; the real low flow may be much lower or much higher."]),
                                      ([], [1], ["This area has springs; the real low flow may be higher."]), ([], [], [])):
            self.assertEqual(answers.karst_caution({"losing_streams": losing, "springs": springs}), said)

    def test_not_below_a_large_dam(self):
        for dams, sentence in (([dam(9.3)], "Big Dam is 9.3 river miles upstream, and USGS's low-flow equations are not for rivers changed by large dams."),
                               ([dam(0.05, "Downstream")], "Big Dam is at this point, and USGS's low-flow equations are not for rivers changed by large dams.")):
            low = choose(dams, {}, estimate=ESTIMATE)
            self.assertEqual((low["status"], low["cfs"], low["reason"]), ("unknown", None, sentence))
            table = low_flow.low_flow_table(low, REQ)
            self.assertIn(("USGS StreamStats estimate, as if there were no dam upstream", "3 cfs, asked Jan 1, 2027"), [(r["item"], r["value"]) for r in table["rows"]])
        for dams in ([dam(9.3, storage=9_999)], [dam(0.2, "Downstream")]):
            self.assertEqual(choose(dams, {}, estimate=ESTIMATE)["status"], "estimate")

    def test_dams_beyond_the_trace_that_control_a_gage_upstream(self):
        low = choose([gage_row(1, 20.0)], {1: {"regulated_by": "Big River", "drainage_sqmi": 20.0}}, estimate=ESTIMATE)
        self.assertEqual((low["status"], low["cfs"]), ("gage_only", None))
        self.assertIn("Big Dam (1950) is upstream", low["reason"])

    def test_a_service_that_is_down_says_so(self):
        reason = "USGS StreamStats did not answer. It may be busy; run the survey again later."
        low = choose([], {}, estimate={"status": "no_answer", "reason": reason})
        self.assertEqual((low["status"], low["cfs"], low["reason"]), ("unknown", None, reason))

    def test_two_regions(self):
        two = {**ESTIMATE, "regions": [{**ESTIMATE["regions"][0], "share_pct": 60}, {**ESTIMATE["regions"][0], "number": 1, "standard_error_pct": 81, "share_pct": 40}]}
        low = choose([], {}, estimate=two)
        self.assertEqual(low["error_pct"], 81)
        self.assertEqual(len([r for r in low_flow.low_flow_table(low, REQ)["rows"] if r["item"].startswith("Equation for region")]), 2)

    def test_appendix_b2_prints_the_equation_so_the_value_can_be_worked_out_again(self):
        for place in ("north_of_rolla", "callaway_creek", "labadie_creek"):
            estimate = json.loads((FIXTURES / f"{place}_live.json").read_text())["streamstats"]
            rows = {r["item"]: r["value"] for r in low_flow.low_flow_table(choose([], {}, estimate=estimate), REQ)["rows"]}
            value = next(v for item, v in rows.items() if item.startswith("Equation for region"))
            equation, inputs = re.search(r"7Q10 = (.+?)\. (Drainage Area.+)", value).groups()
            for item in estimate["regions"][0]["inputs"]:
                self.assertIn(item["name"], equation)
                shown = re.search(re.escape(item["name"]) + r" ([\d.,]+)", inputs).group(1)
                equation = equation.replace(item["name"], shown.replace(",", ""))
            self.assertRegex(equation, r"^[\d. x^()e-]+$")      # no code or name is left over
            worked_out = eval(equation.replace("^", "**").replace(" x ", "*").replace("e*", "2.718281828*"))
            self.assertAlmostEqual(worked_out / estimate["regions"][0]["q7_10_cfs"], 1, delta=0.05, msg=(place, value))   # the inputs are shown to 3 figures

    def test_an_estimate_under_the_equations_floor_gives_only_a_bound(self):
        self.assertEqual(low_flow.share_of_tiny(1.547), "more than 15 times the flow")
        self.assertEqual(low_flow.share_of_tiny(0.05), "not compared: both are under 0.1 cfs")
        low = {**choose([], {}, estimate={**ESTIMATE, "q7_10_cfs": 0.002})}
        rows = body.low_flow_rows(low, None, 1.547)
        self.assertEqual([(r["cfs"], r["share"], r["when"]) for r in rows], [("under 0.1", "more than 15 times the flow", "asked Jan 1, 2027")])


class TestBelowLargeDams(unittest.TestCase):
    """StreamStats answers here (247 and 0.135 cfs), but the dams upstream set the flow: no low flow is given."""

    @classmethod
    def setUpClass(cls):
        cls.cases = json.loads((FIXTURES / "low_flow_dam_cases.json").read_text())

    def at(self, name):
        """The report at one of the two places."""
        case = self.cases[name]
        site = {"lat": case["lat"], "lon": case["lon"], "gpd": 1_000_000, "radius_mi": 2, "trace_mi": 30}
        live = {"nldi": case["nldi"], "streamstats": case["streamstats"], "same_river": case["same_river"]}
        return json.loads(query.run_query(site, files(site), live))

    def test_white_river_at_branson(self):
        report = self.at("White River at Branson")
        low = report["low_flow"]
        self.assertIsNone(low["cfs"])
        self.assertNotEqual(low["status"], "estimate")
        self.assertEqual(low["reason"], "Table Rock Dam is 9.3 river miles upstream, and USGS's low-flow equations are not for rivers changed by large dams.")
        self.assertEqual(report["missing"][0]["text"], "how low the river gets here. " + low["reason"])
        # The estimate is in Appendix B2 only, with its label.
        self.assertNotIn("247", " ".join([*row(report, "river"), str(report["body"]["river"])]))

    def test_below_thomas_hill(self):
        low = self.at("Below Thomas Hill Reservoir Dam")["low_flow"]
        self.assertIsNone(low["cfs"])
        self.assertIn("Thomas Hill Reservoir Dam is ", low["reason"])


class TestWhenThePageAsks(unittest.TestCase):
    """StreamStats takes up to 2 minutes, so it is asked only when it can change the answer."""

    def needs(self, place, **live):
        recorded = json.loads((FIXTURES / f"{place}_live.json").read_text())
        recorded.pop("streamstats", None)
        from analysis.tests.test_page_one import PLACES
        lat, lon = PLACES[place]
        data = {name: json.loads((DATA / name).read_text()) for name in ("streamgages.geojson", low_flow.LOW_FLOW_FILE, "dams.geojson", "rivers.geojson")}
        return low_flow.needs_estimate({"lat": lat, "lon": lon, "gpd": 1e6, "radius_mi": 2, "trace_mi": 30}, data, {**recorded, **live})

    def test_only_where_no_gage_stands_for_the_point(self):
        for place, asked in (("jefferson_city", None), ("new_madrid", None), ("castor_gage", None), ("callaway_creek", "low flow"), ("north_of_rolla", "low flow"),
                             ("little_osage", "low flow"), ("joachim_gage", "low flow")):
            self.assertEqual(self.needs(place), asked, place)
        self.assertIsNone(self.needs("callaway_creek", nldi={"error": "no answer", "comid_only": "1"}))

    def test_only_the_land_when_a_gage_away_from_the_point_is_used(self):
        # A reach that gains a lot of land: the estimate of the site's own area is rough, and StreamStats measures it.
        rough = {"reach_top_sqmi": 300000.0, "reach_drainage_sqmi": 900000.0}
        self.assertEqual(self.needs("new_madrid", **rough), "land")
        # At the gage, or for a spring, the land is not compared, so the survey does not wait.
        for place in ("jefferson_city", "bonhomme_gage", "bennett_spring", "greer_spring", "big_spring"):
            self.assertIsNone(self.needs(place, **rough), place)


class TestSavedSurveys(unittest.TestCase):
    """A saved survey keeps the low flow, its source and its date, and one saved before says "not available" beside them."""

    def test_the_saved_facts(self):
        report = survey("jefferson_city")
        kept = review.build_package({"lat": 1}, report, "test")["summary"]
        flow = json.loads((DATA / low_flow.LOW_FLOW_FILE).read_text())["gages"]["06910450"]
        self.assertEqual(kept["low_flow.cfs"], flow["q7_10_cfs"])
        self.assertEqual(kept["low_flow.source"], f"USGS daily flows at Missouri River at Jefferson City, MO (USGS-06910450), {low_flow.period_words(flow)}")
        self.assertEqual(kept["low_flow.date"], flow["end"])
        creek = review.summary_of(survey("callaway_creek"))
        self.assertEqual((creek["low_flow.cfs"], creek["low_flow.date"]), (0.00239, "2027-01-01"))
        self.assertIn("StreamStats", creek["low_flow.source"])
        # With no value, the reason is kept where the source would be.
        none = review.summary_of(survey("little_osage"))
        self.assertIsNone(none["low_flow.cfs"])
        self.assertIn("too small a share", none["low_flow.source"])
        old = {"summary": {k: v for k, v in kept.items() if not k.startswith("low_flow")}, "data_dates": {}}
        rows = {r["item"]: r for r in review.diff(old, report)}
        self.assertEqual(rows["low_flow.cfs"]["before"], "not available")

    def test_the_file_is_listed_with_its_date(self):
        report = survey("jefferson_city")
        self.assertEqual(report["data_dates"][low_flow.LOW_FLOW_FILE], json.loads((DATA / low_flow.LOW_FLOW_FILE).read_text())["metadata"]["data_date"])
        names = [s["name"] for section in report["sections"] for s in section["sources"]]
        self.assertTrue(any("Low flows computed from USGS daily" in n for n in names))
        self.assertFalse(any(n.startswith("StreamStats") for n in names))
        names = [s["name"] for section in survey("callaway_creek")["sections"] for s in section["sources"]]
        self.assertTrue(any(n.startswith("StreamStats") for n in names))


if __name__ == "__main__":
    unittest.main()
