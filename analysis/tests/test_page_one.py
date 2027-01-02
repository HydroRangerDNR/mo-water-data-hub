"""
Page one of the survey report, at four real places, word for word.

The river traces and live readings are replayed from fixtures recorded on
2026-12-31, and the StreamStats answers on 2027-01-01. The data files are the
saved copy (saved_data.py), so a new well or a new order cannot fail these
tests. The words are fixed; a number that moves with the daily data is read
from the copy, never written down, so a new copy does not change it here. The
rules for the low flow itself are in test_low_flow.py; here they run as they
do on the page, or are given made-up values.
"""

import json
import re
import unittest
from pathlib import Path
from unittest import mock

from analysis import answers, body, border, evidence, flow, low_flow, query, rivers, springs, trace, words
from analysis.tests.saved_data import DATA, site_files

FIXTURES = Path(__file__).parent / "fixtures"
PLACES = {
    "jefferson_city": (38.58711, -92.17864),
    "little_osage": (38.0191, -94.2937),
    "north_of_rolla": (37.975386, -91.7611),
    "callaway_creek": (38.625, -92.165),
    "platte_creek": (39.185, -94.64),
    "labadie_creek": (38.53, -90.84),
    "new_madrid": (36.5828, -89.5328),
    "castor_gage": (37.14664, -90.0755),
    "new_madrid_gage": (36.58261, -89.54792),
    "bennett_spring": (37.71715, -92.85757),
    "greer_spring": (36.78661, -91.34753),
    "big_spring": (36.95094, -90.99186),
    "bonhomme_gage": (38.65844, -90.6185),
    "joachim_gage": (38.12667, -90.55639),
    "north_river_gage": (39.817, -91.54603),
    "huzzah_gage": (37.97478, -91.20403),
    "above_greer_spring": (36.8068, -91.3886),
    "below_bennett_spring": (37.74727, -92.85743),
    "below_big_spring": (36.9324, -90.9472),
    "below_alley_spring": (37.1573, -91.4015),
    "below_tunnel_dam": (37.9793, -92.7765),
    "huzzah_bank": (37.97478, -91.19117),
    "lake_of_the_ozarks": (38.1215, -92.806),
    # No recording for these: the river service is down.
    "gideon": (36.46, -89.93),           # beside a flowing observation well
    "st_louis": (38.63, -90.185),
    "springfield": (37.155, -93.235),
    "caruthersville": (36.19, -89.66),
}
EMPTY = {"status": "unknown", "cfs": None, "gage": None, "between": None, "springs": [], "other": None, "longer": None, "error_pct": None, "outside_range": False, "reason": "",
         "site_sqmi": None, "passed_over": [], "unmatched": None, "dam": None, "streamstats": None, "source": None, "date": None}
JEFFERSON_CITY_LOW = {**EMPTY, "status": "at_point", "cfs": 17500, "gage": {
    "id": "USGS-06910450", "name": "Missouri River at Jefferson City, MO", "town": "Jefferson City", "where": "Upstream",
    "river_mi": 0.0, "at_point": True, "spring": False, "q7_10_cfs": 17500, "p5_cfs": 28900, "p10_cfs": 34000, "begin": "2015-04-01",
    "end": "2026-03-31", "years": 11, "zero_flow_years": 0, "short_record": True,
    "drainage_sqmi": 507500.0, "ratio": 0.931, "dams": "the dams upstream", "nearest": True, "usgs": [], "closed": None}}
HORTON_LOW = {**EMPTY, "status": "gage_only", "gage": {
    "id": "USGS-06917060", "name": "Little Osage River at Horton, MO", "town": "Horton", "where": "Upstream", "river_mi": 12.2,
    "at_point": False, "spring": False, "q7_10_cfs": 0.0, "p5_cfs": 0.14, "p10_cfs": 0.94, "begin": "2001-04-01", "end": "2026-03-31",
    "years": 25, "zero_flow_years": 4, "short_record": False, "drainage_sqmi": 498.0, "ratio": 3.38, "dams": None, "nearest": True, "usgs": [], "closed": None},
    "reason": "The gage measures too small a share of the basin to scale from, and USGS says not to use its StreamStats estimate here."}
CREEK_LOW = {**EMPTY, "status": "estimate", "cfs": 0.0024, "error_pct": 81, "reason": ""}
NOT_IN_REPORT = re.compile(r"\b(enough|approve\w*|grant\w*|deny|denied|should|safe\w*|sufficient\w*|adequate\w*)\b|\w\(s\)|\u2014|"
                           r"[Pp]late \d|section 7\.|[Nn]ot yet connected|0 rely", re.I)


def orders_to_2026():
    """The governor's orders as the list had them on Dec 22, 2026, when none was in force: a later one would change the words."""
    document = json.loads((DATA / "drought_declarations.json").read_text())
    document["as_of"] = document["metadata"]["data_date"] = "2026-12-22"
    document["declarations"] = [order for order in document["declarations"] if order["signed"] <= document["as_of"]]
    return document


def files(site):
    """The data files the page would download for a site, from the saved copy."""
    return {**site_files(site), "drought_declarations.json": orders_to_2026()}


def survey(place, low=None, scenario=None, data=None, live=None):
    """Run the survey at one of PLACES; low stands in for what low_flow.at_site returns."""
    lat, lon = PLACES[place]
    site = {"lat": lat, "lon": lon, "gpd": 1_000_000, "radius_mi": 2, "trace_mi": 30, **(scenario or {})}
    recorded = FIXTURES / f"{place}_live.json"
    answer = json.loads(recorded.read_text()) if recorded.exists() else {}
    answer.update(live or {})
    with mock.patch.object(low_flow, "at_site", (lambda *_: low) if low else low_flow.at_site):
        report = json.loads(query.run_query(site, {**files(site), **(data or {})}, answer))
    assert report["ok"], report
    return report


def row(report, row_id):
    """One of page one's rows: (bold answer, facts joined)."""
    found = next(r for r in report["answers"] if r["id"] == row_id)
    return found["answer"], " ".join(found["facts"])


def gage(site_id):
    """A streamgage's record in today's data."""
    features = json.loads((DATA / "streamgages.geojson").read_text())["features"]
    return next(f["properties"] for f in features if f["properties"]["id"] == site_id)


def low_flow_of(site_id):
    """A gage's own low flow in today's file."""
    return json.loads((DATA / low_flow.LOW_FLOW_FILE).read_text())["gages"][site_id.replace("USGS-", "")]


def flow_lowest_day(site_id):
    """The lowest day on record at a gage in today's statistics."""
    return flow.gage_statistics({flow.GAGE_STATS_FILE: json.loads((DATA / flow.GAGE_STATS_FILE).read_text())})[site_id]["record_low_cfs"]


def carried(today, amount=1e6 / words.GALLONS_PER_DAY_PER_CFS):
    """ "33 billion gallons a day (51,300 cfs), normal for the date and about 33,000 times this amount", for a gage's latest day."""
    flow = today["flow_cfs"]
    beside = [today["percentile_class"] and f"{today['percentile_class'].lower()} for the date", answers.beside(flow, amount)]
    return f"{words.gallons(flow)} gallons a day ({words.cfs(flow)} cfs), " + " and ".join(b for b in beside if b)


def longest_river_row():
    """
    Question 2's answer and facts at their longest, written by the rules themselves for a made-up gage with a long name:
    the browser test checks that page one still fits one Letter page with them (tests/ui/test_v12_survey.py).
    """
    name = {"id": "USGS-1", "name": "Marmaton River at Burlington Junction, MO", "town": "Burlington Junction", "at_point": False, "spring": False}
    record = {**HORTON_LOW["gage"], **name, "years": 11, "begin": "1963-04-01", "short_record": True, "zero_flow_years": 3, "ratio": 0.9}
    near = {"away_mi": None, "where": "Upstream", "river_mi": 12.2}
    dry = {**EMPTY, "status": "gage_only", "gage": {**record, "q7_10_cfs": 0.11, "zero_flow_years": 0}}
    scaled = {**EMPTY, "status": "scaled", "cfs": 0.099, "gage": record}
    second = {**record, "town": "Lake Niangua near Macks Creek", "where": "Downstream", "river_mi": 23.7, "years": 104, "closed": 1976}
    # A river that a big spring feeds doesn't run dry, and no two of the springs are on one trace.
    fed = {**scaled, "cfs": 77.5, "gage": {**record, "zero_flow_years": 0}, "between": {**second, "zero_flow_years": 0},
           "springs": [{"id": "USGS-2", "name": "Maramec Spring", "q7_10_cfs": 60.6, "closed": 1986, "added": True}]}
    estimate = {**CREEK_LOW, "cfs": 0.843, "outside_range": True, "streamstats": {"moved_ft": 1442, "regions": [{"inputs": [
        {"code": "DRNAREA", "value": 0.257, "min": 119, "max": 2380, "in_range": False}]}]}, "passed_over": [{"said": (
        "A large dam, Thomas Hill Reservoir Dam, is between the Burlington Junction gage, 12.2 river miles downstream, and this point, so that gage's "
        "low flow is not used.")}]}
    context = {"id": "USGS-1", "regulated_record_low_cfs": None, "regulated_low_p10_cfs": None, "record_low_cfs": 0.02, "begin_year": 1928,
               "record_low_when": "more than one day, most recently in September 2012", "low_p10_cfs": 0.035, "low_p10_month": 9,
               "regulated_monthly": {}, "monthly": {str(month): {"p10": 0.035} for month in (6, 8, 9)}}
    joining = {"river": "North Fork Spring River", "q7_10_cfs": 0.853, "drainage_sqmi": 1074.0}
    rows = []
    dams = {**EMPTY, "status": "at_point", "cfs": 0.11, "gage": {**record, "dams": "a dam"}, "longer": {"town": "Hazelgreen", "years": 58, "q7_10_cfs": 0.12}}
    under = {**dams, "cfs": 0.019, "gage": {**dams["gage"], "zero_flow_years": 0}}     # lower than the lowest day
    for low in (scaled, {**scaled, "other": {**second, "cfs": 0.322}}, {**scaled, "between": second}, fed, dams, under, dry, estimate):
        parts = {"req": {"cfs": 1.547, "trace_mi": 30}, "low_flow": low, "river": rivers.describe_river("Marmaton River", []),
                 "trace": {"available": True, "springs": [{"name": s["name"], "mile": -2.0} for s in low["springs"]]},
                 "surface": {"gages": [{**name, **near, "flow_cfs": 88.3, "flow_date": "2026-12-30", "condition": "Much below normal", "drainage_sqmi": 498.0}],
                             "other_gages": [], "model": {}, "joining": joining, "site_sqmi": 1681.0, "off_trace": [], "joining_checked": True},
                 "flow": {"gages": [context]}, "scenario": {"months": [6, 7, 8, 9]}, "near": {"losing_streams": [1], "springs": [1], "gages": []}}
        answer, facts = answers.river_row(parts)
        rows.append((answer, " ".join(facts)))
    return max(rows, key=lambda texts: len(texts[0]) + len(texts[1]))


NOTICE_TO = " An application would mean written notice to the county commission of {}."


def drought_facts(county):
    """The facts of the drought row when no order is in force."""
    return (f"As of Dec 22, 2026, no governor's drought order in force covers {county}, and none declares a drought emergency "
            "anywhere in Missouri.")


def every_text(value):
    """Every piece of text in a result, however deep (statute quotes left out)."""
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for key, item in value.items():
            if key not in ("quote", "quotes", "quote_notes"):
                yield from every_text(item)
    elif isinstance(value, list):
        for item in value:
            yield from every_text(item)


class TestJeffersonCity(unittest.TestCase):
    """A large river with a gage at the point."""

    @classmethod
    def setUpClass(cls):
        cls.report = survey("jefferson_city")

    def test_top_of_the_page(self):
        self.assertEqual(self.report["title"], "Missouri River, Cole County")
        self.assertEqual(self.report["front"]["title"], "Missouri River at Jefferson City, Cole County")
        self.assertTrue(self.report["front"]["notice"]["text"].startswith(answers.ABOUT_EXPORT + " The place "))
        self.assertEqual(self.report["front"]["question"], "What if 1,000,000 gallons of water a day were taken here, all year?")
        self.assertEqual(self.report["front"]["amount"],
                         "That is 694 gallons a minute, 1.55 cubic feet per second (cfs), or home use for about "
                         "10,000 people. Point: 38.58711, \u221292.17864.")

    def test_where(self):
        self.assertEqual(row(self.report, "border"), (
            "In Cole County, at Jefferson City, 85.1 miles inside Missouri's line with Illinois.",
            "That is outside the 30-mile band along the border. " + answers.RULE_30 + " The Callaway County line is only 0.02 mile away; a land "
            "survey would settle which county the point is in." + NOTICE_TO.format("Cole County")))

    def test_river(self):
        today = gage("USGS-06910450")
        low = low_flow_of("USGS-06910450")
        flow, amount = low["q7_10_cfs"], 1e6 / words.GALLONS_PER_DAY_PER_CFS
        self.assertEqual(row(self.report, "river"), (
            f"In a dry spell that comes about 1 year in 10, the river still carries about {words.gallons(flow)} gallons a day, "
            f"{words.number(flow / amount, 2)} times this amount.",
            f"Low flow (the driest week expected in about 1 year in 10) is {words.cfs(flow)} cfs here, worked out from the daily flows at the USGS "
            f"gage at this point, with only {low['years']} years of record, April 2015 to {low_flow.period_words(low).split(' to ')[1]}. Dams upstream "
            f"control this river's low flow, so it is used as it is. On {query.day_text(today['flow_date'])}, the river carried {carried(today)}. The "
            "lowest day since daily records began at the gage in 2014 was Dec 29, 2022: 10 billion gallons a day (15,700 cfs), about 10,000 "
            "times this amount."))
        self.assertEqual(self.report["low_flow"]["status"], "at_point")

    def test_uses_groundwater_and_drought(self):
        self.assertEqual(row(self.report, "uses"), (
            "22 wells are on record within 2 miles: 12 home, 9 high-yield (filed as able to pump 70 gallons a minute or more) and 1 shared (one well for "
            "more than three homes or buildings).",
            "The nearest home well is 0.19 mile away. The community water systems that reach Cole County serve 72,677 people in all, counting any outside "
            "it; where their water comes from is not in this report. One power plant is 4.6 river miles downstream. Its record does not say what water it uses."))
        answer, facts = row(self.report, "groundwater")
        self.assertTrue(answer.endswith("the nearest observation well, 1.1 miles away, in river sand and gravel."), answer)
        self.assertTrue(facts.endswith("High-yield wells within 2 miles typically list 1,000 gallons a minute, more than this amount's 694."), facts)
        self.assertEqual(row(self.report, "drought")[1], drought_facts("Cole County"))

    def test_missing(self):
        self.assertEqual([(m["lead"], m["text"]) for m in self.report["missing"]], [
            ("Not entered for this survey:", "where the water would be used, whether it is river or well water, how it "
             "would be moved, and the peak rate."),
            ("Not in public data:", "what registered major water users take, projected in-state uses, and how much water the power "
             "plant takes."), answers.APPLICANT, answers.DECIDERS])

    def test_flow_table(self):
        table = next(b["table"] for b in self.report["body"]["river"] if "table" in b)
        rows = {r["flow"]: r for r in table["rows"]}
        low = rows["Low flow (driest week, about 1 year in 10)"]
        record = low_flow_of("USGS-06910450")
        flow = record["q7_10_cfs"]
        self.assertEqual((low["when"], low["cfs"], low["gallons"], low["share"]),
                         (f"{low_flow.period_words(record)}, {record['years']} years", words.cfs_exact(flow), words.gallons(flow, 3),
                          words.share(1e6 / words.GALLONS_PER_DAY_PER_CFS, flow)))
        # The newest reading, on Missouri's clock, unless the hub's own is newer.
        if not gage("USGS-06910450").get("latest_time"):
            self.assertEqual(rows["Latest reading"]["when"], "3:45 PM, Dec 31, 2026")
            self.assertEqual(rows["Latest reading"]["share"], "1 part in 32,000")
        self.assertNotIn("At this point: low flow", rows)

    def test_the_whole_circle_is_in_missouri(self):
        # The state line is 85 miles away: no "99% of the search radius" from gaps in simplified county shapes.
        self.assertFalse([t for t in every_text(self.report) if "% of the search" in t])

    def test_navigation_target(self):
        texts = [b["text"] for b in self.report["body"]["river"] if "text" in b]
        self.assertIn("The Corps of Engineers sets no navigation flow target at this gage.", texts)

    def test_a_short_record_says_so(self):
        texts = [b["text"] for b in self.report["body"]["river"] if "text" in b]
        self.assertTrue(any(re.fullmatch(r"Its record is short: 2014 to \d{4}\.", t) for t in texts), texts)


class TestLittleOsage(unittest.TestCase):
    """The nearest gage, 12.2 river miles upstream, measures too little of the basin."""

    @classmethod
    def setUpClass(cls):
        cls.report = survey("little_osage")

    def test_river(self):
        today, dry, marmaton = gage("USGS-06917060"), low_flow_of("USGS-06917060"), low_flow_of("USGS-06918060")["q7_10_cfs"]
        self.assertEqual(row(self.report, "river"), (
            "At the nearest gage, 12.2 river miles upstream, the river falls below this amount on more than 1 day in 10.",
            f"It stopped flowing there for a week or more in {dry['zero_flow_years']} of {dry['years']} years. On "
            f"{query.day_text(today['flow_date'])}, it carried {carried(today)}. Days below this amount are most common from July through December. "
            "The Marmaton River joins below that gage and above this point; its low flow is "
            f"{words.gallons(marmaton)} gallons a day ({words.cfs(marmaton)} cfs). Together the two gages measure 1,572 of the 1,681 square miles "
            "that drain here."))

    def test_where_uses_and_missing(self):
        self.assertEqual(self.report["title"], "Little Osage River, Vernon County")
        self.assertEqual(row(self.report, "border"), (
            "In Vernon County, about 7 miles from the center of Rich Hill, 17.5 miles inside Missouri's line with Kansas.",
            "That is inside the 30-mile band along the border. " + answers.RULE_30 + " No place of use was entered: this report knows where the "
            "water would be taken, not where it would be used." + NOTICE_TO.format("Vernon County")))
        self.assertEqual(row(self.report, "uses"), (
            "2 wells are on record within 2 miles, both home wells.",
            "The nearest is 1.63 miles away. The community water systems that reach Vernon County serve 23,750 people in all, counting any outside it; "
            "where their water comes from is not in this report. No power plant is on the river within 30 miles."))
        self.assertEqual(self.report["missing"][0]["text"], "how low the river gets here. " + HORTON_LOW["reason"])

    def test_private_wells_never_read_as_zero(self):
        texts = list(every_text(self.report))
        self.assertIn("All 22 people within 2 miles live inside a mapped public water area, so private well use is not estimated. "
                      "2 home wells are on record there.", texts)
        self.assertFalse([t for t in texts if re.search(r"\b0 (gal|gallons|rely)", t)])

    def test_the_laws_card_names_the_gage_that_ran_dry(self):
        # Page one has just named the gage; the card begins with this point, where "there" would read as the river stopping here.
        def card(low=None):
            return [f["text"] for c in survey("little_osage", low)["graphics"]["evidence"] if c["cite"] == ".4(1)" for f in c["facts"] if f["text"]]
        dry = low_flow_of("USGS-06917060")
        self.assertIn(f"At the Horton gage, 12.2 river miles upstream, the river stopped flowing for a week or more in {dry['zero_flow_years']} of {dry['years']} years.", card())
        wet = card({**HORTON_LOW, "gage": {**HORTON_LOW["gage"], "q7_10_cfs": 2.5, "zero_flow_years": 0}})
        self.assertIn(f"{answers.LOW_FLOW_MEANS} 2.5 cfs at the Horton gage, 12.2 river miles upstream, worked out from 25 years of the gage's USGS daily flows.", wet)
        self.assertFalse([t for t in card() + wet if "stopped flowing there" in t or "cfs there" in t])

    def test_months_below_the_amount(self):
        texts = [b["text"] for b in self.report["body"]["river"] if "text" in b]
        self.assertIn("From July through December, a dry day at the gage is below this amount.", texts)

    def test_repeated_record_low_has_words_not_a_missing_date(self):
        table = next(b["table"] for b in self.report["body"]["river"] if "table" in b)
        lowest = next(r for r in table["rows"] if r["flow"] == "Lowest day on record")
        self.assertEqual((lowest["when"], lowest["share"]), ("more than one day, most recently in August 2012", "more than all of it"))


class TestStreamsWithNoGage(unittest.TestCase):
    """A small stream north of Rolla, and a creek that runs into the Missouri River."""

    def test_rolla(self):
        report = survey("north_of_rolla")
        self.assertEqual(report["title"], "unnamed stream, Phelps County")
        self.assertEqual(report["front"]["title"], "unnamed stream near Rolla, Phelps County")
        self.assertEqual(row(report, "river"), (
            "A NOAA model puts the flow of this stream at 230,000 gallons a day on Dec 31, 2026, less than this amount. How low it gets here in a dry spell is not known.",
            "No streamgage is on it within 30 river miles. A USGS StreamStats estimate puts low flow (the driest week expected in about 1 year in 10) at under 0.1 cfs here. "
            "USGS made that equation for basins of 0.21 to 7,380 square miles; this one is 0.098, so its error is unknown. It is for the "
            "stream 1,442 feet from this point. The model's flow, 0.35 cfs at 2 PM, is not a measurement. " + answers.NO_DAMS_ASSUMED))
        self.assertEqual(row(report, "border")[0], "In Phelps County, about 2 miles from the center of Rolla, 78.2 miles inside Missouri's line with Illinois.")
        answer, facts = row(report, "uses")
        self.assertEqual(answer, "72 wells are on record within 2 miles, all home wells.")
        self.assertIn("No power plant is on the stream within 30 miles.", facts)
        self.assertTrue(row(report, "groundwater")[1].endswith("Within 2 miles, 3 sinkholes are mapped."))
        self.assertIn("whether it is stream or well water", report["missing"][1]["text"])

    def test_with_no_estimate(self):
        report = survey("north_of_rolla", live={"streamstats": {"status": "not_applicable", "site_drainage_sqmi": 0.1, "reach_drainage_sqmi": 1.07,
                                                                "reason": "USGS StreamStats could not be matched to the stream at this point."}})
        answer, facts = row(report, "river")
        self.assertEqual(answer, "How low this stream gets is not known.")
        self.assertTrue(facts.startswith("No streamgage is on it within 30 river miles, and USGS StreamStats could not be matched to it. A NOAA model"), facts)
        self.assertEqual(report["missing"][0]["text"], "how low the stream gets here. USGS StreamStats could not be matched to the stream at this point.")

    def test_creek_is_never_the_missouri_river(self):
        report = survey("callaway_creek")
        self.assertEqual(report["title"], "unnamed stream, Callaway County")
        answer, facts = row(report, "river")
        self.assertEqual(answer, "In a dry spell that comes about 1 year in 10, this stream carries under 65,000 gallons a day, less than this "
                                 "amount, by a USGS estimate.")
        self.assertEqual(facts, (
            "Low flow (the driest week expected in about 1 year in 10) is under 0.1 cfs here, a USGS StreamStats estimate, "
            "typically off by about 81%. It is for the stream 1,260 feet from this point. A NOAA model, not a measurement, puts the flow at "
            "460,000 gallons a day (0.71 cfs) at 3 PM on Dec 31, 2026, less than this amount. The Missouri River gage 4.0 river miles downstream "
            "measures a different river and is not used. " + answers.NO_DAMS_ASSUMED))
        flow = words.cfs(gage("USGS-06910450")["flow_cfs"])
        page_one = " ".join(every_text([report["title"], report["front"], report["answers"], report["body"]["river"]]))
        self.assertNotIn(flow, page_one)
        self.assertNotIn("17,500", page_one)
        other = next(t for s in report["sections"] for t in s["tables"] if t["id"] == "other_gages")["rows"]
        self.assertEqual([(r["id"], r["same_river"]) for r in other], [("USGS-06910450", "No: measures a different river")])

    def test_a_gage_that_could_not_be_checked_is_not_used(self):
        report = survey("callaway_creek", live={"same_river": {}, "river_joins": None, "streamstats": None})
        self.assertEqual(report["title"], "unnamed stream, Callaway County")
        answer, facts = row(report, "river")
        self.assertEqual(answer, "How low this stream gets is not known.")
        # It is not said that no gage is on the stream: that could not be checked.
        self.assertTrue(facts.startswith("The Missouri River gage 4.0 river miles downstream could not be checked against this stream, "
                                         "so it is not used."), facts)
        self.assertNotIn("No streamgage", facts)


def users(report, kind="Power plant"):
    """The rows of section 3's table whose user starts with these words."""
    table = next(b["table"] for b in report["body"]["uses"] if "table" in b)
    return [(r["user"], r["record"]) for r in table["rows"] if r["user"].startswith(kind)]


class TestWhereTheStreamRunsIntoABiggerRiver(unittest.TestCase):
    """What lies past that place is on the bigger river, never on the stream at the point."""

    def test_platte_county_creek(self):
        report = survey("platte_creek")
        self.assertEqual(report["title"], "Burlington Creek, Platte County")
        sentence = ("4 power plants are on the Missouri River, not on Burlington Creek; the nearest is 3.7 river miles downstream.")
        self.assertIn(sentence, row(report, "uses")[1])
        self.assertEqual(users(report), [("Power plant on the Missouri River", f"{name}, {away} river miles downstream") for name, away in (
            ("Quindaro", "3.7"), ("Grand Ave Plant", "11.0"), ("Northeast (MO)", "12.4"), ("Hawthorn", "18.3"))])
        strip = report["graphics"]["profile"]
        self.assertEqual(strip["lead"], "No streamgage is on Burlington Creek within 30 river miles. Burlington Creek runs into the Missouri River 1.3 river "
                         "miles downstream; the strip follows that river from there. " + sentence)
        self.assertEqual([(round(j["river_mi"], 1), j["label"]) for j in strip["joins"]], [(1.3, "Missouri River")])
        # The creek begins half a mile up, so the strip starts there.
        self.assertLess(strip["upstream_traced_mi"], 1)
        plants = next(t for s in report["sections"] for t in s["tables"] if t["id"] == "plants")
        self.assertEqual({r["side"] for r in plants["rows"]}, {"Downstream, on the Missouri River"})
        facts = [f["text"] for c in report["graphics"]["evidence"] if c["cite"] == ".4(3)" for f in c["facts"] if "ower plant" in (f["text"] or "")]
        self.assertEqual(len(facts), 4)
        self.assertTrue(all("river miles downstream, on the Missouri River: " in f for f in facts), facts)

    def test_when_the_service_does_not_say(self):
        # The gage 10.7 miles down is on the Missouri River, so what is past it is too; what is before it is not known.
        report = survey("platte_creek", live={"river_joins": None})
        facts = row(report, "uses")[1]
        self.assertIn("3 power plants are on the Missouri River, not on Burlington Creek; the nearest is 11.0 river miles downstream. "
                      "One power plant is 3.7 river miles downstream; which river it is on could not be checked.", facts)
        self.assertEqual(users(report)[0][0], "Power plant downstream")
        report = survey("platte_creek", live={"river_joins": {"at": [], "all": False}, "same_river": {}})
        # One plant's own record names the river it takes water from.
        self.assertIn("One power plant is 18.3 river miles downstream, on the Missouri River. 3 power plants are downstream within 30 miles, "
                      "the nearest 3.7 river miles away; which river they are on could not be checked.", row(report, "uses")[1])
        for text in every_text([report["answers"], report["body"], report["graphics"]["profile"]]):
            self.assertNotRegex(text, r"plants? (is|are) on (it|the stream|Burlington Creek)|[Pp]lant on (the stream|Burlington Creek)")

    def test_a_plant_where_the_two_rivers_meet(self):
        # The line passes the plant just above the place where the creek runs in; the plant's record names the Missouri River.
        report = survey("labadie_creek")
        self.assertIn("One power plant is 3.1 river miles downstream, on the Missouri River.", row(report, "uses")[1])
        self.assertEqual(users(report), [("Power plant on the Missouri River", "Labadie, 3.1 river miles downstream")])
        self.assertIn("The stream runs into the Missouri River 3.2 river miles downstream; the strip follows that river from there.",
                      report["graphics"]["profile"]["lead"])

    def test_which_river_a_plant_is_on(self):
        joins = [{"river_mi": 4.0, "river": "Blue River"}, {"river_mi": 16.0, "river": "Missouri River"}]
        def marked(source, where, river_mi, joins=joins, known=True):
            plant = {"layer": "plant", "where": where, "river_mi": river_mi, "props": {"cooling_water_source": source}}
            rivers.mark_features([plant], joins, known, "Brush Creek")
            return plant["on_river"], plant["river"]
        self.assertEqual(marked(None, "Downstream", 1.0), (True, None))
        self.assertEqual(marked(None, "Downstream", 14.4), (False, "Blue River"))
        self.assertEqual(marked("Missouri River; Well", "Downstream", 14.4), (False, "Missouri River"))
        self.assertEqual(marked("Missouri River", "Upstream", 2.7), (False, "Missouri River"))
        self.assertEqual(marked("Brush Creek", "Downstream", 14.4), (True, None))
        self.assertEqual(marked("Municipal", "Upstream", 2.7), (True, None))
        self.assertEqual(marked(None, "Downstream", 1.0, known=False), (None, None))
        self.assertEqual(rivers.water_source({"cooling_water_source": "South Grand River"}, ["Grand River"]), None)

    def test_two_bigger_rivers_in_a_row(self):
        parts = {"trace": {"available": True, "rows": [], "joins": [{"river_mi": 4.0, "river": "Blue River"}, {"river_mi": 15.8, "river": "Missouri River"}],
                           "gages_known": True}, "surface": {"gages": [], "other_gages": []}, "river": rivers.describe_river("Wolf Creek", []), "plants": [], "low_flow": EMPTY, "req": {"trace_mi": 30}}
        self.assertEqual(answers.along_the_river(parts), "No streamgage is on Wolf Creek within 30 river miles. Wolf Creek runs into the Blue River 4.0 river "
                         "miles downstream, and that runs into the Missouri River at 15.8 river miles; the strip follows them from there.")

    def test_no_gage_below_the_join(self):
        # With no gage to go by, the places where the stream joins bigger rivers are enough.
        live = {"nldi": {**json.loads((FIXTURES / "platte_creek_live.json").read_text())["nldi"], "dm_sites": {"features": []}}, "same_river": {}}
        report = survey("platte_creek", live=live)
        self.assertIn("4 power plants are on the Missouri River, not on Burlington Creek", row(report, "uses")[1])

    def test_other_places(self):
        creek = survey("callaway_creek")
        self.assertIn("One power plant is 8.6 river miles downstream, on the Missouri River.", row(creek, "uses")[1])
        self.assertEqual(users(creek), [("Power plant on the Missouri River", "Moreau, 8.6 river miles downstream")])
        self.assertEqual(users(survey("jefferson_city", JEFFERSON_CITY_LOW)), [("Power plant on the river", "Moreau, 4.6 river miles downstream")])
        # A creek's last reach touches the next river; the creek is not named after it.
        for place, join in (("little_osage", (5.0, "Osage River")), ("north_of_rolla", (18.3, "Gasconade River"))):
            joins = survey(place)["graphics"]["profile"]["joins"]
            self.assertEqual([(round(j["river_mi"], 1), j["label"]) for j in joins], [join])

    def test_a_river_is_not_named_after_the_one_it_joins(self):
        # A named line within a quarter mile of the point, which is the river the stream runs into.
        lines = [("Missouri River", [[-94.0, 39.0], [-93.0, 39.0]], (-94.0, 39.0, -93.0, 39.0))]
        req = {"lat": 39.002, "lon": -93.5}
        self.assertEqual(rivers.name_river(req, lines, [], "", None), "Missouri River")
        self.assertIsNone(rivers.name_river(req, lines, [], "", None, None, {"Missouri River"}))


NO_LISTS = {"um_sites": {"features": []}, "dm_sites": {"features": []}, "sites_failed": True}


def without_lists(place):
    """The live answers of a place on a day the lists of gages did not load (so no question about a gage was asked)."""
    answer = json.loads((FIXTURES / f"{place}_live.json").read_text())
    return {"nldi": {**answer["nldi"], **NO_LISTS}, "same_river": {}, "gage_latest": {}, "tributary_gages": None, "reach_drainage_sqmi": None,
            "site_drainage_sqmi": None, "streamstats": None}


class TestGagesTheServiceDoesNotList(unittest.TestCase):
    """ "No streamgage" is said only when the lists loaded and the hub's own file has none on this river either."""

    def said(self, report):
        return list(every_text([report[k] for k in ("answers", "missing", "body", "graphics")]))

    def test_new_madrid(self):
        report = survey("new_madrid")
        today = gage("USGS-07024175")
        self.assertEqual(report["title"], "Mississippi River, New Madrid County")
        answer, facts = row(report, "river")
        self.assertRegex(answer, r"^In a dry spell that comes about 1 year in 10, the river still carries about \d+ billion gallons a day, [\d,]+ times this amount\.$")
        self.assertIn("at the New Madrid gage, 0.5 river mile downstream, worked out from its USGS daily flows, with only ", facts)
        # The dams are the Missouri River's, and half of this low flow joins below them, from the Ohio.
        self.assertIn("The gage is within a mile, so it is used as it is.", facts)
        self.assertFalse([t for t in self.said(report) + list(every_text(report["sections"])) if "control this river" in t])
        far = {**JEFFERSON_CITY_LOW, "gage": {**JEFFERSON_CITY_LOW["gage"], "name": "Mississippi River at New Madrid, MO", "river_mi": 9.0, "at_point": False}}
        self.assertEqual(answers._why_as_it_is(far), ["Low flow on the Mississippi is not scaled by drainage area here, so it is used as it is."])
        self.assertIn("is not scaled by drainage area here", low_flow._how(far))
        self.assertIn(f"On {query.day_text(today['flow_date'])}, the river at that gage carried {carried(today)}", facts)
        self.assertFalse([t for t in self.said(report) if re.search(r"[Nn]o (active )?streamgage", t)])
        self.assertTrue(report["graphics"]["profile"]["lead"].startswith("The nearest gage on this river is 0.5 river mile downstream."))
        gages = next(t for s in report["sections"] for t in s["tables"] if t["id"] == "gages")
        self.assertEqual([g["id"] for g in gages["rows"]], ["USGS-07024175"])
        # The river is a mile wide here: the plant that takes its water stands more than half a mile from the middle.
        self.assertEqual(users(report), [("Power plant on the river", "New Madrid, 5.2 river miles downstream")])

    def test_its_daily_flows_are_asked_for(self):
        data = {"streamgages.geojson": json.loads((DATA / "streamgages.geojson").read_text())}
        live = json.loads((FIXTURES / "new_madrid_live.json").read_text())
        self.assertIn("history/gages/USGS-07024175.json", query.history_files_needed(data, {"nldi": live["nldi"]}))
        self.assertEqual(query.history_files_needed(data, {"nldi": {"error": "no answer"}}), [])

    def test_the_lists_did_not_load(self):
        # On a named river, the hub's own file still has the gage.
        report = survey("jefferson_city", live=without_lists("jefferson_city"))
        self.assertTrue(row(report, "river")[0].startswith("In a dry spell that comes about 1 year in 10, the river still carries about "), row(report, "river"))
        self.assertFalse([t for t in self.said(report) if re.search(r"[Nn]o (active )?streamgage", t)])
        # A river may join below an upstream gage, and that could not be looked up.
        facts = row(survey("little_osage", live=without_lists("little_osage")), "river")[1]
        self.assertIn("Whether a bigger river joins below that gage could not be checked.", facts)
        # On an unnamed creek nothing is known about its gages.
        report = survey("callaway_creek", live=without_lists("callaway_creek"))
        self.assertTrue(row(report, "river")[1].startswith("The list of streamgages along it did not load, so none is compared."))
        self.assertTrue(report["graphics"]["profile"]["lead"].startswith("The list of streamgages along this stream did not load"))
        self.assertFalse([t for t in self.said(report) if re.search(r"[Nn]o (active )?streamgage", t)])

    def test_no_trace_at_all(self):
        report, today = survey("jefferson_city", live={"nldi": {"error": "no answer", "comid_only": "1"}, "same_river": {}}), gage("USGS-06910450")
        self.assertEqual(row(report, "river"), (
            "Not known today: the USGS river service did not answer.",
            "So this report can't say which stream is here, whether a gage measures it or how low it gets. The nearest gage, Missouri River at "
            f"Jefferson City, is at this point; whether it is on the stream here could not be checked. On {query.day_text(today['flow_date'])} it carried "
            f"{words.gallons(today['flow_cfs'])} gallons a day ({words.cfs(today['flow_cfs'])} cfs), {answers.beside(today['flow_cfs'], 1e6 / words.GALLONS_PER_DAY_PER_CFS)}. "
            "Run the survey again later."))
        self.assertEqual(report["front"]["title"], "a point near Jefferson City, Cole County")
        card = next(c for c in report["graphics"]["evidence"] if c["cite"] == ".4(1)")
        self.assertIn("The USGS river service did not answer, so no streamgage could be looked up.", [f["text"] for f in card["facts"]])
        self.assertFalse([t for t in self.said(report) if re.search(r"No (active )?streamgage", t)])

    def test_no_internet_is_not_a_service_that_is_down(self):
        # The page marks a trace it could not ask for (js/data.js), and every part of the report gives that reason.
        error = "The national stream network service (USGS NLDI) needs an internet connection, and this survey ran without one."
        report = survey("jefferson_city", live={"nldi": {"error": error, "offline": True, "comid_only": None}, "same_river": {}, "nwm": None})
        answer, facts = row(report, "river")
        self.assertEqual(answer, "Not known: the USGS river service needs an internet connection, and this survey ran without one.")
        self.assertTrue(facts.endswith("Run the survey again with a connection."), facts)
        self.assertTrue(report["map"]["offline"])
        said = self.said(report)
        self.assertFalse([t for t in said if "did not answer" in t or "again later" in t])
        self.assertTrue([t for t in said if "so no streamgage could be looked up" in t and "without an internet connection" in t])
        self.assertFalse(survey("jefferson_city")["map"]["offline"])

    def test_no_stream_at_the_point_is_not_a_service_that_is_down(self):
        report = survey("jefferson_city", live={"nldi": {"comid_only": None, "no_stream": True, "error": "No stream was found at this point."}, "same_river": {},
                                                "nwm": None})
        answer, facts = row(report, "river")
        self.assertEqual(answer, "No stream was found at this point.")
        self.assertFalse([t for t in every_text([report["answers"], report["missing"], report["body"], report["graphics"]["evidence"]]) if "did not answer" in t])

    def test_a_gage_downstream_says_how_much_land_each_drains(self):
        surface = {"joining": None, "site_sqmi": 1000.0, "joining_checked": True}
        self.assertEqual(answers.basin_facts(surface, {"where": "Downstream", "drainage_sqmi": 1200}),
                         ["1,200 square miles drain to that gage and 1,000 to this point."])
        self.assertEqual(answers.basin_facts({**surface, "site_sqmi": None}, {"where": "Downstream", "drainage_sqmi": 1200}), [])


class TestSideChannel(unittest.TestCase):
    """
    The trace service puts the Castor River's gage at Zalma on a side channel, which comes back to the river 0.3 mile
    down. It is the same river, and the gage at the point measures it.
    """
    OTHER_RIVER = re.compile(r"different river|[Nn]o (active )?streamgage|runs into|not on this (river|stream)")

    def check(self, report):
        today = gage("USGS-07021000")
        answer, facts = row(report, "river")
        self.assertEqual(report["title"], "Castor River, Bollinger County")
        # The gage's low flow is used although the channel the service measured drains only 2 square miles.
        self.assertRegex(answer, r"^In a dry spell that comes about 1 year in 10, the river still carries about \d+ million gallons a day, \d+ times this amount\.$")
        self.assertIn(f"On {query.day_text(today['flow_date'])}, the river carried {carried(today)}", facts)
        self.assertTrue(report["graphics"]["profile"]["lead"].startswith("The gage is at this point."), report["graphics"]["profile"]["lead"])
        said = list(every_text([report[k] for k in ("answers", "missing", "body", "graphics", "sections")]))
        self.assertEqual([s for s in said if self.OTHER_RIVER.search(s)], [])
        self.assertEqual(report["graphics"]["profile"]["joins"], [])

    def test_the_gage_at_the_point_measures_its_river(self):
        self.assertEqual(json.loads((FIXTURES / "castor_gage_live.json").read_text())["same_river"], {"USGS-07021000": False})
        report = survey("castor_gage")
        self.check(report)
        # Only the channel itself was traced above the point, so nothing is said of the river up there.
        self.assertLess(report["graphics"]["profile"]["upstream_traced_mi"], 1)
        self.assertIn("This point is on a side channel, so the strip follows the river below it only.", report["graphics"]["profile"]["lead"])
        self.assertIn("No power plant is on the river within 30 miles downstream.", row(report, "uses")[1])
        self.assertIn(("Power plants on the river within 30 miles downstream", "none"), users(report))
        self.assertTrue(report["map"]["down_only"])
        self.assertEqual(next(s for s in report["sections"] if s["id"] == "search")["notes"], ["River traced 30 miles down."])
        self.assertFalse(survey("jefferson_city")["map"]["down_only"])

    def test_when_the_questions_about_the_gage_or_the_joins_get_no_answer(self):
        for live in ({"same_river": {}}, {"same_river": {}, "river_joins": None}, {"river_joins": None}):
            self.check(survey("castor_gage", live=live))

    def test_a_join_is_named_by_its_first_miles(self):
        # Farther down the Castor becomes the Diversion Channel; at the join it is still the Castor.
        report = survey("castor_gage", live={"nldi": {**json.loads((FIXTURES / "castor_gage_live.json").read_text())["nldi"], "reach_name": "Somebody's Branch"}})
        self.assertEqual([j["label"] for j in report["graphics"]["profile"]["joins"]], ["Upper Castor River"])

    def test_which_joins_are_only_a_side_channel_coming_back(self):
        joins = [{"river_mi": 1.0, "river": "Castor River"}, {"river_mi": 9.0, "river": "Mississippi River"}]
        self.assertEqual(rivers.without_side_channel(joins, None, "Upper Castor River"), (joins[1:], True))
        for name in (None, "", "Middle Castor River", "Crooked Creek"):
            self.assertEqual(rivers.without_side_channel(joins, None, name), (joins, False))

    def test_only_the_words_for_a_part_of_a_river_are_set_aside(self):
        def at_point(gage_name, reach_name, river_mi=0.0):
            rows = [{"layer": "gage", "name": gage_name, "river_mi": river_mi, "dist_mi": river_mi}]
            return rivers.gage_at_point(rows, {"reach_name": reach_name}) is not None
        self.assertTrue(at_point("Castor River at Zalma, MO", "Upper Castor River"))
        self.assertTrue(at_point("JAMES R AT GALENA, MO", "James River"))
        # These run into the river that the gage is on.
        self.assertFalse(at_point("Fabius River near Taylor, MO", "Middle Fabius River"))
        self.assertFalse(at_point("Osage River near Schell City, MO", "Little Osage River"))
        self.assertFalse(at_point("Missouri River at Jefferson City, MO", "Wears Creek"))
        self.assertFalse(at_point("Missouri River at Jefferson City, MO", None))
        self.assertFalse(at_point("Castor River at Zalma, MO", "Upper Castor River", 0.4))


class TestAStreamMilesAway(unittest.TestCase):
    """At the Mississippi's gage at New Madrid the land drains to the Little River, 5.2 miles away: the report says so first."""

    @classmethod
    def setUpClass(cls):
        cls.report = survey("new_madrid_gage")

    def test_page_one_says_how_far_and_names_the_gage_beside_the_point(self):
        answer, facts = row(self.report, "river")
        self.assertEqual(self.report["title"], "Little River, New Madrid County")
        self.assertEqual(answer, "How low the Little River gets is not known.")
        self.assertTrue(facts.startswith("Water here drains to the Little River, 5.2 miles away. No streamgage is on it within 30 river miles, and USGS StreamStats "
                                         "could not be matched to it."), facts)
        self.assertIn("The Mississippi River at New Madrid gage is at this point and measures a different river, so it is not used; "
                      "Appendix B6 has its flow.", facts)
        self.assertIn("No power plant is on the Little River within 30 miles.", row(self.report, "uses")[1])

    def test_nothing_says_the_river_is_at_the_point(self):
        said = list(every_text([self.report[k] for k in ("answers", "missing", "body", "graphics")]))
        self.assertEqual([s for s in said if re.search(r"(this|the) river (gets|carries|within)|[Aa]t this point: (low|NOAA)|[Ll]ow flow at this point|gets here", s)], [])
        rows = {r["item"]: r["value"] for b in self.report["body"]["border"] if "table" in b for r in b["table"]["rows"]}
        self.assertEqual(rows["River or stream"], "Little River, 5.2 miles away")
        flows = [r["flow"] for b in self.report["body"]["river"] if "table" in b for r in b["table"]["rows"]]
        self.assertEqual(flows, ["On the Little River: low flow", "On the Little River: NOAA model, not a measurement"])
        self.assertAlmostEqual(self.report["graphics"]["profile"]["away_mi"], 5.15, places=1)

    def test_the_map_shows_the_gages_the_radius_table_lists(self):
        for report in (self.report, survey("new_madrid"), survey("jefferson_city")):
            table = next(t for s in report["sections"] for t in s["tables"] if t["id"] == "radius_gages")
            shown = {p["name"] for p in report["map"]["points"] if p["layer"] == "gage"}
            self.assertLessEqual({r["name"] for r in table["rows"]}, shown)
            self.assertEqual(len(shown), len([p for p in report["map"]["points"] if p["layer"] == "gage"]))

    def test_a_point_beside_its_river_says_nothing_of_it(self):
        for place in ("jefferson_city", "little_osage", "north_of_rolla", "callaway_creek", "new_madrid", "castor_gage"):
            self.assertNotIn("Water here drains to", " ".join(every_text(survey(place))), place)

    def test_how_far_is_far(self):
        # The line of the Mississippi runs down the middle of a mile of water.
        self.assertFalse(rivers.far_from("Mississippi River", 0.9))
        self.assertTrue(rivers.far_from("Little River", 0.6))
        unnamed = rivers.describe_river(None, [], away_mi=0.6)
        self.assertEqual((unnamed["the"], unnamed["this"]), ("the stream", "the stream"))
        self.assertEqual(answers.drains_to(unnamed), "Water here drains to an unnamed stream 0.6 mile away.")
        parts = {"river": unnamed, "surface": {"off_trace": [{"name": "Spanish Lake Trib. nr Black Jack", "dist_mi": 0.0, "other_river": False}]}}
        self.assertEqual(answers.gage_off_the_trace(parts), ["The Spanish Lake Trib. nr Black Jack gage is at this point and is not on "
                                                             "that stream, so it is not used; Appendix B6 has its flow."])
        # A gage on that stream is its nearest one, not the nearest to the point; and the distance comes before the numbers.
        low = TestLowFlowRules()
        far = rivers.describe_river("River Des Peres", [], away_mi=1.5)
        answer, facts = low.answer(HORTON_LOW, river=far)
        self.assertEqual(answer, "At the nearest gage on the River Des Peres, 12.2 river miles upstream, it falls below this amount on more than 1 day in 10.")
        self.assertEqual(facts[0], "Water here drains to the River Des Peres, 1.5 miles away.")
        facts = low.answer({**JEFFERSON_CITY_LOW, "status": "scaled", "cfs": 40.0}, river=far)[1]
        self.assertIn(" is about 40 cfs there: the value at ", facts[1])
        # A gage at river mile 0 of a stream that is miles away is not at the point.
        row_ = {"name": "River Des Peres at Shrewsbury, MO", "river_mi": 0.0, "dist_mi": 1.5}
        rivers.name_gage(row_)
        self.assertFalse(row_["at_point"])

    def test_most_of_a_mile_from_a_creek_its_gage_is_not_at_the_point(self):
        # The gage stands where the creek passes nearest to the point, 0.7 mile away: its low flow is used, and not called "at this point".
        report, record = survey("huzzah_bank"), low_flow_of("USGS-07014000")
        self.assertEqual((report["low_flow"]["cfs"], report["low_flow"]["gage"]["at_point"]), (record["q7_10_cfs"], False))
        self.assertEqual(report["front"]["title"], "a point in Crawford County")
        answer, facts = row(report, "river")
        self.assertTrue(answer.startswith("In a dry spell that comes about 1 year in 10, Huzzah Creek still carries about "), answer)
        self.assertTrue(facts.startswith(f"Water here drains to Huzzah Creek, 0.7 mile away. Low flow (the driest week expected in about 1 year in 10) is {words.cfs(record['q7_10_cfs'])} "
                                         "cfs at the Steelville gage, 0.1 river mile upstream, worked out from its USGS daily flows"), facts)
        said = [t for k in ("answers", "missing", "body", "graphics", "sections") for t in every_text(report[k])]
        self.assertEqual([t for t in said if "gage is at this point" in t or "gage at this point" in t], [])
        for away, at_point in ((0.4, True), (0.6, False)):
            row_ = {"name": "Huzzah Creek near Steelville, MO", "river_mi": 0.0, "dist_mi": away}
            rivers.name_gage(row_)
            self.assertEqual(row_["at_point"], at_point)


class TestSpringGages(unittest.TestCase):
    """
    Three of Missouri's biggest springs have a USGS gage at the spring. The trace service lists surface water sites only, so
    never these, and from the land alone StreamStats gives Bennett Spring 0.44 cfs and Greer Spring 0.38.
    """

    def check(self, place, site_id, title):
        """The gage's own low flow stands on page one, with nothing of the estimate."""
        report, record = survey(place), low_flow_of(site_id)
        answer, facts = row(report, "river")
        self.assertEqual(report["front"]["title"], title)
        self.assertEqual((report["low_flow"]["status"], report["low_flow"]["cfs"]), ("at_point", record["q7_10_cfs"]))
        self.assertIn(f"{words.gallons(record['q7_10_cfs'])} gallons a day", answer)
        self.assertIn(f" is {words.cfs(record['q7_10_cfs'])} cfs here, worked out from the daily flows at the USGS gage at this point, with "
                      f"{low_flow.record_words(record)}.", facts)
        self.assertIn(f"On {query.day_text(gage(site_id)['flow_date'])}, {report['graphics']['profile']['river_name']} carried ", facts)
        said = " ".join(every_text([report[k] for k in ("answers", "missing", "body", "graphics")]))
        self.assertNotRegex(said, r"estimate, typically|[Nn]o (active )?streamgage|real low flow may be|by a USGS estimate")
        return report

    def test_the_three_springs(self):
        self.check("bennett_spring", "USGS-06923500", "Bennett Spring Branch at Bennett Springs, Dallas County")
        self.check("greer_spring", "USGS-07071000", "Greer Spring Branch at Greer, Oregon County")
        # No source names the stream that runs from Big Spring: it is the spring's.
        report = self.check("big_spring", "USGS-07067500", "Big Spring near Van Buren, Carter County")
        self.assertEqual(row(report, "border")[0], "In Carter County, about 4 miles from the center of Van Buren, 31.2 miles inside Missouri's line with Arkansas.")

    def test_appendix_b2_does_not_compare_the_land(self):
        report = survey("bennett_spring")
        rows = {r["item"]: r["value"] for s in report["sections"] for t in s["tables"] if t["id"] == "low_flow" for r in t["rows"]}
        self.assertEqual(rows["How it was worked out"], "From the gage's daily record, used as it is: the gage is at this point.")
        self.assertEqual(rows["Land that drains to this point"], "42.5 square miles; not used, because the gage is at this point")
        self.assertEqual(rows["Land that drains to that gage"], "100 square miles")

    def moved(self, lat, lon, reaches):
        """The live answers for a point so many reaches down Bennett Spring Branch, made from the recording at the spring."""
        live = json.loads((FIXTURES / "bennett_spring_live.json").read_text())
        nldi = live["nldi"]
        order = [reach for reach, _ in trace.chain_of(nldi["dm_flowlines"], nldi["comid"])]
        down = {str(f["properties"]["nhdplus_comid"]): f for f in nldi["dm_flowlines"]["features"]}
        nldi.update(comid=order[reaches], um_flowlines={"features": nldi["um_flowlines"]["features"] + [down[r] for r in order[1:reaches + 1]]},
                    dm_flowlines={"features": [down[r] for r in order[reaches:]]})
        site = {"lat": lat, "lon": lon, "gpd": 1_000_000, "radius_mi": 2, "trace_mi": 30}
        return json.loads(query.run_query(site, files(site), live))

    def test_below_the_spring_its_flow_is_used_as_it_is(self):
        report = self.moved(37.723067, -92.856180, 2)
        low, flow = report["low_flow"], low_flow_of("USGS-06923500")["q7_10_cfs"]
        self.assertEqual((low["status"], low["cfs"], low["gage"]["where"], low["gage"]["ratio"]), ("at_point", flow, "Upstream", None))
        facts = row(report, "river")[1]
        self.assertRegex(facts, rf"is {words.cfs(flow)} cfs at the Bennett Springs gage, 0\.\d river mile upstream, worked out from its USGS daily flows, with ")
        self.assertIn("The gage measures the spring this stream runs from, so it is used as it is.", facts)
        self.assertNotIn("square miles", facts)

    def test_above_the_spring_its_flow_is_not_used(self):
        # A third of a mile up the hollow: what the spring adds is not there yet.
        live = json.loads((FIXTURES / "bennett_spring_live.json").read_text())
        upper = next(f for f in live["nldi"]["um_flowlines"]["features"] if str(f["properties"]["nhdplus_comid"]) == "7397437")
        nldi = live["nldi"]
        own = [f for f in nldi["um_flowlines"]["features"] if str(f["properties"]["nhdplus_comid"]) in ("7397427", "7397437")]
        nldi.update(comid="7397437", dm_flowlines={"features": own + nldi["dm_flowlines"]["features"]})
        lon, lat = upper["geometry"]["coordinates"][0][:2]
        site = {"lat": lat, "lon": lon, "gpd": 1_000_000, "radius_mi": 2, "trace_mi": 30}
        report = json.loads(query.run_query(site, files(site), live))
        self.assertEqual(report["low_flow"]["status"], "estimate")
        facts = row(report, "river")[1]
        self.assertRegex(facts, r"^The Bennett Springs gage, 0\.\d river mile downstream, measures a spring that comes up below this point, so its low flow is not used\. ")
        self.assertNotIn(words.cfs(low_flow_of("USGS-06923500")["q7_10_cfs"]) + " cfs here", facts)

    def test_which_gages_are_on_the_stream(self):
        for gage_name, stream, near in (
                ("Bennett Spring at Bennett Springs, MO", "Bennett Spring Branch", 1.0), ("Greer Spring at Greer, MO", "Greer Springs Creek", 1.0),
                ("Big Spring near Van Buren, MO", None, rivers.ON_LINE_MILES),           # no name: only on the very line
                ("Big Spring near Van Buren, MO", "Current River", None), ("Big Spring near Van Buren, MO", "Big Creek", None),
                ("Bennett Spring at Bennett Springs, MO", "Bennett Creek", None), ("Spring River near Waco, MO", "Spring River Branch", None),
                ("Engelholm Creek near Wellston, MO", None, None), ("Mississippi River at New Madrid, MO", "Mississippi River", 1.0)):
            self.assertEqual(rivers.near_enough(gage_name, stream), near, (gage_name, stream))
        self.assertIsNone(rivers.spring_of_gage("Jacks Fork at Alley Spring, MO"))
        self.assertIsNone(rivers.spring_of_gage("Cave Springs Branch near South West City, MO"))

    def test_a_gage_at_the_point_that_cannot_be_placed(self):
        # The same spring when the model calls its stream something else: the gage is named, and no estimate is given.
        live = json.loads((FIXTURES / "greer_spring_live.json").read_text())
        live["nldi"]["reach_name"] = "Simpson Creek"
        report = survey("greer_spring", live=live)
        answer, facts = row(report, "river")
        flow = low_flow_of("USGS-07071000")["q7_10_cfs"]
        self.assertEqual(answer, "How low Simpson Creek gets is not known.")
        self.assertTrue(facts.startswith("The Greer Spring at Greer gage is at this point but could not be matched to Simpson Creek, so it is not used. "
                                         f"Its own low flow is {words.gallons(flow)} gallons a day ({words.cfs(flow)} cfs). "), facts)
        self.assertEqual(report["missing"][0]["text"], "how low Simpson Creek gets here. The Greer Spring at Greer gage, which is at this point, could not be "
                                                       "matched to this stream, so no estimate is given.")
        said = " ".join(every_text([report[k] for k in ("answers", "missing", "body", "graphics")]))
        self.assertNotRegex(said, r"[Nn]o (active )?streamgage|StreamStats estimate")


class TestBelowAndAboveBigSprings(unittest.TestCase):
    """
    Four rivers where a big spring joins between the point and a gage, recorded on 2027-01-01. Scaled by land alone they got
    102, 20, 570 and 39 cfs, where the gages and springs around them show about 6, 104, 850 and 94.
    """

    def low(self, place):
        report = survey(place)
        return report, report["low_flow"], row(report, "river")[1]

    def test_eleven_point_above_greer_spring(self):
        report, low, facts = self.low("above_greer_spring")
        # The gage that closed in 1976, 9 miles up, measured 4.28 cfs; USGS's own curve for this river gives about 8.
        self.assertTrue(4.28 < low["cfs"] < 8, low["cfs"])
        self.assertEqual((low["gage"]["id"], low["gage"]["closed"], low["between"]["id"]), ("USGS-07070500", 1976, "USGS-07071500"))
        self.assertEqual([(s["name"], s["added"]) for s in low["springs"]], [("Greer Spring", False)])
        self.assertIn(f"between the Thomasville gage, 8.8 river miles upstream (4.3 cfs, closed in 1976), and the Bardley gage, 25.8 river miles downstream "
                      f"({words.cfs(low_flow_of('USGS-07071500')['q7_10_cfs'])} cfs).", facts)
        self.assertIn(f"Greer Spring joins below this point, so its {words.cfs(low_flow_of('USGS-07071000')['q7_10_cfs'])} cfs is left out.", facts)
        # Today's flow is the Bardley gage's, so it is said to be below the spring; its lowest day would mislead.
        self.assertIn(", the river at the Bardley gage, below Greer Spring, carried ", facts)
        self.assertNotIn("lowest day", facts)
        self.assertTrue(facts.endswith("This area has losing streams and springs; the real low flow may be much lower or much higher."), facts)

    def test_without_the_closed_gage_there_is_no_value_from_below_the_spring(self):
        with mock.patch.dict(springs.CLOSED_GAGES, clear=True):
            report, low, facts = self.low("above_greer_spring")
        self.assertEqual((low["status"], low["cfs"]), ("gage_only", None))
        self.assertIn("The gage also measures the water of Greer Spring, which joins the river below this point", report["missing"][0]["text"])

    def test_niangua_below_bennett_spring(self):
        _, low, facts = self.low("below_bennett_spring")
        spring, upper, lower = (low_flow_of(f"USGS-{n}")["q7_10_cfs"] for n in ("06923500", "06923250", "06923940"))
        self.assertTrue(spring + upper < low["cfs"] < lower, low["cfs"])
        self.assertIn(f"Bennett Spring joins above this point, so its {words.cfs(spring)} cfs is counted whole.", facts)
        self.assertIn(", the river at the Windyville gage, above Bennett Spring, carried ", facts)

    def test_current_below_big_spring(self):
        _, low, facts = self.low("below_big_spring")
        spring, upper = (low_flow_of(f"USGS-{n}")["q7_10_cfs"] for n in ("07067500", "07067000"))
        self.assertEqual((low["status"], low["between"]), ("scaled", None))      # the gage at Doniphan is past the 30 miles
        self.assertAlmostEqual(low["cfs"] / (spring + upper), 1, delta=0.05)
        self.assertIn(", the river at that gage, above Big Spring, carried ", facts)

    def test_jacks_fork_below_alley_spring(self):
        # A spring whose own gage closed in 1979.
        report, low, facts = self.low("below_alley_spring")
        upper, lower = (low_flow_of(f"USGS-{n}")["q7_10_cfs"] for n in ("07065495", "07066000"))
        self.assertTrue(upper + 58.7 < low["cfs"] < lower, low["cfs"])
        self.assertTrue(row(report, "river")[0].startswith("In a dry spell that comes about 1 year in 10, the Jacks Fork still carries about "))
        self.assertEqual(report["answers"][1]["question"], "How much water is in the stream?")
        rows = {r["item"]: r["value"] for s in report["sections"] for t in s["tables"] if t["id"] == "low_flow" for r in t["rows"]}
        self.assertEqual(rows["Low flow of Alley Spring"], "58.7 cfs, from its gage's record, closed in 1979; it joins above this point, so all of it is counted and none of it is scaled")
        flows = [(r["flow"], r["cfs"]) for b in report["body"]["river"] if "table" in b for r in b["table"]["rows"]]
        self.assertIn(("At this point: low flow, worked out between the two gages", words.cfs_exact(low["cfs"])), flows)

    def test_two_gages_that_disagree_are_both_given(self):
        report, low, facts = self.low("below_tunnel_dam")
        self.assertGreater(low["other"]["cfs"], 2 * low["cfs"])
        self.assertRegex(row(report, "river")[0], r"^In a dry spell that comes about 1 year in 10, the river still carries about \d+ million to \d+ million gallons a day; two gages "
                                                  r"disagree\. That is at least \d+ times this amount\.$")
        self.assertIn(f"The next gage on it, the Lake Niangua near Macks Creek gage, 28.1 river miles upstream, gives {words.cfs(low['other']['cfs'])} cfs here instead.", facts)

    def test_where_each_spring_joins(self):
        # The place kept for each spring is on its river: on the traced line, and on the right side of the point.
        for place, name, upstream in (("above_greer_spring", "Greer Spring", False), ("below_bennett_spring", "Bennett Spring", True),
                                      ("below_big_spring", "Big Spring", True), ("below_alley_spring", "Alley Spring", True)):
            lat, lon = PLACES[place]
            live = json.loads((FIXTURES / f"{place}_live.json").read_text())
            found = query.step3_trace({"lat": lat, "lon": lon, "trace_mi": 30}, files({"lat": lat, "lon": lon, "radius_mi": 2}), live)["springs"]
            self.assertEqual([(s["name"], s["mile"] < 0) for s in found if s["name"] == name], [(name, upstream)], place)
        # From the spring's own branch, the place where it meets the river is already the river's.
        lat, lon = PLACES["bennett_spring"]
        live = json.loads((FIXTURES / "bennett_spring_live.json").read_text())
        self.assertEqual(query.step3_trace({"lat": lat, "lon": lon, "trace_mi": 30}, files({"lat": lat, "lon": lon, "radius_mi": 2}), live)["springs"], [])


class TestPointsAtAGage(unittest.TestCase):
    """What page one says at four other gages."""

    def test_measured_land_that_differs_changes_nothing(self):
        # The land measured here is 5% more than the gage's own number: it is the same place, and the value is the gage's.
        report, record = survey("bonhomme_gage"), low_flow_of("USGS-06935770")
        self.assertGreater(report["low_flow"]["site_sqmi"] / record["drainage_sqmi"], low_flow.SAME_AREA[1])
        self.assertEqual((report["low_flow"]["status"], report["low_flow"]["cfs"]), ("at_point", record["q7_10_cfs"]))
        facts = row(report, "river")[1]
        self.assertIn(f"is {words.cfs(record['q7_10_cfs'])} cfs here, worked out from the daily flows at the USGS gage at this point", facts)
        self.assertNotIn("scaled", " ".join(every_text([report["answers"], report["body"]])))

    def test_a_short_record_is_given_as_the_reason(self):
        report = survey("joachim_gage")
        facts = row(report, "river")[1]
        self.assertTrue(facts.startswith("The gage here has under 10 years of record, so its low flow is not used. Low flow ("), facts)
        self.assertNotIn("close enough in size", facts)

    def test_dry_weeks_and_the_lowest_day(self):
        report, record = survey("north_river_gage"), low_flow_of("USGS-05501000")
        self.assertGreater(record["q7_10_cfs"], 0)
        facts = row(report, "river")[1]
        self.assertIn(f"The river stopped flowing for a week or more in {record['zero_flow_years']} of {record['years']} years.", facts)
        self.assertRegex(facts, r"The lowest day's flow since daily records began at the gage in \d{4} came more than once, most recently in \w+ \d{4}: no flow\.")

    def test_a_town_miles_away_is_near_not_at(self):
        report = survey("huzzah_gage")
        self.assertEqual(report["front"]["title"], "Huzzah Creek near Steelville, Crawford County")
        self.assertEqual(row(report, "border")[0], "In Crawford County, about 8 miles from the center of Steelville, 49.1 miles inside Missouri's line with Illinois.")

    def test_the_gages_own_word_for_the_town(self):
        for name, found in (("Huzzah Creek near Steelville, MO", ("near", "Steelville")), ("Missouri River at Jefferson City, MO", ("at", "Jefferson City")),
                            ("Niangua River ab Lake Niangua nr Macks Creek, MO", ("above", "Lake Niangua near Macks Creek")), ("Big River", (None, "Big River"))):
            self.assertEqual(rivers.place_of_gage(name), found)
        def said(town, word, miles):
            """Page one's title and the town in its first answer, for a gage at the point."""
            parts = {"surface": {"gages": [{"at_point": True, "town": town, "town_word": word, "town_miles": miles}]}, "place": {},
                     "river": rivers.describe_river("Big River", []), "county_name": "Cole County"}
            return answers.title(parts), answers._by_town(answers._town(parts))
        self.assertEqual(said("Kansas City", "at", 11.6), ("Big River at Kansas City, Cole County", "at Kansas City"))
        self.assertEqual(said("Hazelgreen", "near", None), ("Big River near Hazelgreen, Cole County", "near Hazelgreen"))
        self.assertEqual(said("Desloge", "below", 1.1), ("Big River near Desloge, Cole County", "about 1 mile from the center of Desloge"))
        self.assertEqual(said("Brentwood", "near", 0.6), ("Big River near Brentwood, Cole County", "less than a mile from the center of Brentwood"))

    def test_a_low_flow_under_the_lowest_day_is_explained(self):
        facts = row(survey("new_madrid"), "river")[1]
        flow = low_flow_of("USGS-07024175")
        sentence = f"The low flow is worked out from {flow['years']} yearly lows, so it can fall a little below the lowest day on record."
        self.assertEqual(sentence in facts, flow["q7_10_cfs"] < flow_lowest_day("USGS-07024175"))
        self.assertNotIn("yearly lows", row(survey("jefferson_city"), "river")[1])


class TestTheModelHasNoFlow(unittest.TestCase):
    """In a lake the NOAA service writes -9999: no flow is given, and never a negative one."""

    def test_lake_of_the_ozarks(self):
        for flow in (-9999, -0.5, None):
            report = survey("lake_of_the_ozarks", live={"nwm": {"flow_cfs": flow, "time": "2026-12-31T23:00:00Z", "reach_name": None}})
            self.assertIn("The NOAA model's flow here is not available.", row(report, "river")[1])
            flows = {r["flow"]: r["cfs"] for b in report["body"]["river"] if "table" in b for r in b["table"]["rows"]}
            self.assertEqual(flows["At this point: NOAA model, not a measurement"], "not available")
            model = next(t for s in report["sections"] for t in s["tables"] if t["id"] == "model")["rows"]
            self.assertEqual(model[0]["value"], "not available")
            self.assertFalse([t for t in every_text([report[k] for k in ("answers", "body", "graphics", "sections")]) if re.search(r"9,?999|10,000 cfs|billion", t)])
        # A real zero is a flow.
        report = survey("lake_of_the_ozarks", live={"nwm": {"flow_cfs": 0.0, "time": "2026-12-31T23:00:00Z", "reach_name": None}})
        self.assertIn("puts the flow at zero", row(report, "river")[1])


class TestTheMapsWells(unittest.TestCase):
    """The caption under the map says what the search found; a well listed from outside the circle is only said to be that far."""

    def test_wells_outside_the_circle(self):
        report = survey("little_osage")
        away = next(t for s in report["sections"] for t in s["tables"] if t["id"] == "obs_wells")["rows"][0]["dist_mi"]
        self.assertGreater(away, 2)
        self.assertEqual(report["map"]["wells_note"], f"The nearest observation well is {words.miles(away)} away.")
        self.assertEqual([p["where"] for p in report["map"]["points"] if p["layer"] == "obs_well"][0], f"{words.miles(away)} away")

    def test_wells_in_the_circle(self):
        report = survey("jefferson_city")
        self.assertEqual(report["map"]["wells_note"], "")
        self.assertEqual({p["where"] for p in report["map"]["points"] if p["layer"] == "obs_well"}, {"Radius"})

    def test_a_closer_well_measured_long_ago_is_not_passed_over_in_silence(self):
        wells = json.loads((DATA / "obs_wells.geojson").read_text())
        near = json.loads(json.dumps(wells["features"][0]))
        near["properties"].update(id="USGS-1", name="Old well", level_date="2020-01-01")
        near["geometry"]["coordinates"] = [-94.2937, 38.0191 + 3 / 69]
        wells["features"].append(near)
        report = survey("little_osage", data={"obs_wells.geojson": wells})
        self.assertIn(" for the date at the nearest recently measured observation well, ", row(report, "groundwater")[0])
        self.assertTrue(report["map"]["wells_note"].startswith("The nearest recently measured observation well is "))


class TestLowFlowRules(unittest.TestCase):
    """The bold river answer for each case, with made-up low flows (the amount is 1.55 cfs)."""

    def answer(self, low, amount=1.547, word="river", river=None):
        parts = {"req": {"cfs": amount, "trace_mi": 30}, "low_flow": low, "river": river or rivers.describe_river("Big River" if word == "river" else None, []),
                 "surface": {"gages": [], "other_gages": [], "model": {}, "joining": None, "site_sqmi": None, "off_trace": []},
                 "scenario": {"months": list(range(1, 13))}, "near": {"losing_streams": [], "springs": [], "gages": []}, "trace": {}}
        return answers.river_row(parts)

    def test_known_low_flow(self):
        point, dry = {**JEFFERSON_CITY_LOW}, answers.DRY_SPELL
        for flow, expected in (
                (17500, f"{dry}the river still carries about 11 billion gallons a day, 11,000 times this amount."),
                (2.0, f"{dry}the river still carries about 1.3 million gallons a day. This amount is 77% of that."),
                (0.8, f"{dry}the river carries about 520,000 gallons a day, less than this amount."),
                (0.0, "In at least 1 year in 10, this river stops flowing for a week or more.")):
            self.assertEqual(self.answer({**point, "cfs": flow})[0], expected)
        self.assertEqual(self.answer(point, amount=None)[0], f"{dry}the river still carries about 11 billion gallons a day.")

    def test_estimate_and_nearest_gage(self):
        self.assertEqual(self.answer({**CREEK_LOW, "cfs": 5.0}, word="stream")[0],
                         f"{answers.DRY_SPELL}the stream still carries about 3.2 million gallons a day, 3.2 times this amount, by a USGS estimate.")
        horton = HORTON_LOW["gage"]
        for p5, p10, expected in ((0.1, 2.0, "falls below this amount on more than 1 day in 20."),
                                  (3.0, 5.0, "carries more than this amount at least 19 days in 20.")):
            got = self.answer({**HORTON_LOW, "gage": {**horton, "p5_cfs": p5, "p10_cfs": p10}})[0]
            self.assertEqual(got, f"At the nearest gage, 12.2 river miles upstream, the river {expected}")

    def test_no_value(self):
        self.assertEqual(self.answer({**EMPTY, "status": "short"})[0],
                         "How low the river gets here is not known. The nearest gage has under 10 years of record.")
        self.assertEqual(self.answer({**EMPTY, "status": "no_trace"})[0],
                         "Not known today: the USGS river service did not answer.")

    def test_scaled_and_longer_record(self):
        low = {**JEFFERSON_CITY_LOW, "status": "scaled", "cfs": 40.0,
               "gage": {**JEFFERSON_CITY_LOW["gage"], "river_mi": 5.0, "at_point": False, "town": "Hazelgreen"},
               "longer": {"town": "Boonville", "years": 58, "q7_10_cfs": 17400}}
        facts = " ".join(self.answer(low)[1])
        self.assertIn("is about 40 cfs here: the value at the Hazelgreen gage, 5.0 river miles upstream, scaled by drainage area. "
                      "Half of such values are off by over 43%. The gage's value is worked out from its USGS daily flows, with only 11 years of record, April 2015 to March 2026.", facts)
        self.assertIn("Boonville, with 58 years, gives 17,400 cfs.", facts)

    def test_until_the_low_flows_load(self):
        # Without the low-flow file the row says why, and leads with the driest month at the gage.
        report = survey("little_osage", data={low_flow.LOW_FLOW_FILE: None})
        answer, facts = row(report, "river")
        self.assertEqual(answer, "On a dry day in October, the river at the nearest gage, 12.2 river miles upstream, carries less "
                         "than this amount.")
        # 0.05 cfs is the 10th percentile of all 807 reviewed October days at the gage.
        self.assertIn("In October, the driest of the months entered, it carries more than 32,000 gallons a day (0.05 cfs) on 9 days in 10.", facts)
        texts = [b["text"] for b in report["body"]["river"] if "text" in b]
        self.assertIn(f"Low flow at this point: not available. {low_flow.NO_FILE}", texts)
        table = next(b["table"] for b in report["body"]["river"] if "table" in b)
        self.assertEqual(next(r for r in table["rows"] if r.get("row_id") == "low-flow-at-site")["cfs"], "not available")


class TestWhereAndWells(unittest.TestCase):
    """The first and fourth answers where the cold readers and a checker went wrong; the river service is down at all of these."""

    def test_the_distance_is_to_a_towns_center(self):
        self.assertRegex(row(survey("springfield"), "border")[0], r"^In Greene County, about 4 miles from the center of Springfield, [\d.]+ miles inside Missouri's line with Arkansas\.$")
        # In St. Louis city the county has named it: "about 3 miles from St. Louis" would be false there.
        report = survey("st_louis")
        self.assertRegex(row(report, "border")[0], r"^In St\. Louis city, [\d.]+ miles? inside Missouri's line with Illinois\.$")
        self.assertEqual(report["front"]["title"], "St. Louis city")
        at_gage = {"surface": {"gages": [{"at_point": True, "town": "St. Louis", "town_word": "at", "town_miles": 1.0}]}, "place": {}, "county_name": "St. Louis city"}
        self.assertIsNone(answers._town(at_gage))

    def test_the_state_across_the_line(self):
        for state, spots in {
                "Iowa": [(-94.0, 40.571), (-91.6, 40.45), (-95.7, 40.585)], "Nebraska": [(-95.76, 40.53), (-95.4, 40.05)], "Kansas": [(-95.1, 39.87), (-94.61, 39.1), (-94.618, 38.0)],
                "Oklahoma": [(-94.618, 36.8)], "Arkansas": [(-94.0, 36.499), (-91.0, 36.498), (-90.15, 36.4), (-90.2, 35.997), (-89.8, 36.0007)],
                "Tennessee": [(-89.6, 36.2), (-89.5, 36.48)], "Kentucky": [(-89.5, 36.51), (-89.1, 36.956)], "Illinois": [(-89.13, 36.99), (-90.2, 38.6), (-91.42, 40.3)]}.items():
            self.assertEqual({border.state_across(spot) for spot in spots}, {state}, state)

    def test_it_agrees_with_the_gages_of_the_neighbors(self):
        # Every gage in another state within 10 miles of the line: the nearest spot of the line is that state's, but for the few beside a corner.
        line = border.state_line({border.LINE_FILE: json.loads((DATA / border.LINE_FILE).read_text())})
        names = {"IA": "Iowa", "NE": "Nebraska", "KS": "Kansas", "OK": "Oklahoma", "AR": "Arkansas", "TN": "Tennessee", "KY": "Kentucky", "IL": "Illinois"}
        wrong, checked = [], 0
        for feature in json.loads((DATA / "streamgages.geojson").read_text())["features"]:
            (lon, lat), props = feature["geometry"]["coordinates"][:2], feature["properties"]
            state = names.get(str(props["county"])[-2:])
            if state and not props["in_missouri"]:
                away, spot = border.distance_to_index(lat, lon, line["bundles"])
                if away < 10:
                    checked += 1
                    wrong += [props["name"]] if border.state_across(spot) != state else []
        self.assertGreater(checked, 10)
        self.assertLessEqual(len(wrong), 1, wrong)

    def test_one_listed_yield_is_not_called_typical(self):
        # Two home wells in Vernon County, one with a yield on record.
        self.assertIn("The one home well within 2 miles with a yield on record lists 20 gallons a minute, less than this amount's 694.", row(survey("little_osage"), "groundwater")[1])
        # At Caruthersville one home well lists 4,000 gallons a minute; 17 high-yield wells are what is typical.
        self.assertRegex(row(survey("caruthersville"), "groundwater")[1], r"High-yield wells within 2 miles typically list 2,\d00 gallons a minute, more than this amount's 694\.")
        def said(*kinds):
            records = [{"type": kind, "count": n, "yields": yields, "median_yield_gpm": rate} for kind, n, yields, rate in kinds]
            parts = {"req": {"radius_mi": 2, "gpd": 0}, "ground": {"obs_rows": [], "surface_well": None, "closer_old_well": False, "record_rows": records}, "near": {"losing_streams": [], "springs": [], "sinkholes": []}}
            return answers.groundwater_row(parts)[1]
        kinds = [r["type"] for r in survey("little_osage")["sections"][5]["tables"][1]["rows"]]
        self.assertEqual(said((kinds[0], 1, 1, 30.0)), ["The one home well within 2 miles lists 30 gallons a minute."])
        self.assertEqual(said((kinds[0], 9, 0, None)), [])


class TestOtherScenarios(unittest.TestCase):
    """No amount, several points, a place of use, and a drought emergency elsewhere in the state."""

    def test_no_amount(self):
        report = survey("jefferson_city", JEFFERSON_CITY_LOW, {"gpd": None})
        self.assertEqual(report["front"]["question"], "What does the public record show at this place?")
        self.assertTrue(report["front"]["amount"].startswith("No amount was entered, so nothing is compared with one. Point: "))
        self.assertEqual(row(report, "river")[0], f"{answers.DRY_SPELL}the river still carries about 11 billion gallons a day.")
        self.assertFalse([t for t in every_text([report["answers"], report["body"]]) if "his amount is" in t])

    def test_several_points_and_a_place_of_use(self):
        report = survey("little_osage", HORTON_LOW, {
            "withdrawals": [{"lat": 38.05, "lon": -94.3}, {"lat": 38.09, "lon": -94.25}], "end_use": {"lat": 38.0, "lon": -95.4},
            "months": [6, 7, 8, 9], "transport": "pipeline"})
        self.assertEqual(report["front"]["question"],
                         "What if 1,000,000 gallons of water a day were taken in all, at 3 points, and moved by pipeline, from June to September?")
        answer, facts = row(report, "border")
        self.assertRegex(answer, r"^At 3 points in (Vernon County|Vernon and Bates Counties), \d+\.\d to \d+\.\d miles inside Missouri's "
                                 r"state line and inside the 30-mile band\.$")
        # The sections after the first look at the first point only, and page one says so.
        self.assertTrue(report["front"]["amount"].endswith("Withdrawal 1: 38.01910, \u221294.29370. Answers and "
                                                           "sections 2 to 6 put the whole amount at Withdrawal 1 only."), report["front"]["amount"])
        for cite in (".4(1)", ".4(3)"):
            card = next(c for c in report["graphics"]["evidence"] if c["cite"] == cite)
            self.assertEqual(card["facts"][0]["text"], "The facts about the river, wells and uses here are for Withdrawal 1 only.")
        self.assertRegex(facts, r"The place of use entered is \d+\.\d miles outside Missouri\.")
        self.assertIn(".7", [c["cite"] for c in report["graphics"]["evidence"]])
        self.assertNotIn("where the water would be used", report["missing"][1]["text"])
        # Of the months entered, the ones with a dry day below the amount are named; with none, the driest one is given with its dry day.
        self.assertRegex(row(report, "river")[1], r"Of the months entered, days below this amount are most common from July through September\.")
        small = survey("little_osage", HORTON_LOW, {"gpd": 1000, "months": [6, 7, 8, 9]})
        self.assertRegex(row(small, "river")[1], r"In \w+, the driest of the months entered, it carries more than .+ on 9 days in 10\.")
        # With a place of use outside Missouri, or none, the notice says what this is about; with one inside, it does not.
        self.assertIn(answers.ABOUT_EXPORT, report["front"]["notice"]["text"])
        inside = survey("little_osage", HORTON_LOW, {"end_use": {"lat": 38.05, "lon": -94.3}})
        self.assertTrue(inside["front"]["notice"]["text"].startswith(answers.LAW_ON_EXPORT))

    def test_the_question_says_the_source_and_the_move_that_were_entered(self):
        for source, move, words_of in (("not stated", "not stated", "water a day were taken here"), ("groundwater", "pipeline", "groundwater a day were taken here and moved by pipeline"),
                                       ("surface", "other", "surface water a day were taken here and moved without a pipeline"), ("both", "not stated", "surface water and groundwater a day were taken here")):
            front = survey("little_osage", HORTON_LOW, {"source_type": source, "transport": move})["front"]
            self.assertEqual(front["question"], f"What if 1,000,000 gallons of {words_of}, all year?")

    def test_every_withdrawal_county_gets_notice(self):
        report = survey("little_osage", scenario={"withdrawals": [{"lat": 36.6, "lon": -90.0}]})
        texts = [b["text"] for b in report["body"]["border"] if "text" in b]
        self.assertIn("An application would mean written notice to the county commission of each county where the water is, here Vernon and "
                      "Dunklin Counties.", texts)
        self.assertRegex(row(report, "border")[0], r"^At 2 points in Vernon and Dunklin Counties, ")
        texts = [b["text"] for b in survey("little_osage")["body"]["border"] if "text" in b]
        self.assertIn("An application would mean written notice to the county commission of the county where the water is, here Vernon County.", texts)

    def test_a_flowing_well_stands_above_ground(self):
        report = survey("gideon")
        well = next(t for s in report["sections"] for t in s["tables"] if t["id"] == "obs_wells")["rows"][0]
        self.assertIn("Gideon", well["name"])
        self.assertLess(well["level_ft"], 0)
        said = " ".join(every_text([report["answers"], report["body"]["groundwater"]]))
        self.assertIn(f"water stands {abs(well['level_ft']):.2f} feet above ground", said)
        self.assertNotRegex(said, "[\u2212-]\\d[\\d.]* feet below ground")
        self.assertEqual(answers.ground_level(22.67, 2), "22.67 feet below ground")

    def test_an_emergency_anywhere_in_the_state_shows(self):
        declarations = orders_to_2026()
        declarations["declarations"].append({
            "id": "EO 99-01", "title": "Made-up order for this test", "signed": "2026-12-01", "expires": None, "status": "in force",
            "area": ["Butler County"], "area_geoids": ["29023"], "states_emergency_under_44_100": True})
        report = survey("jefferson_city", JEFFERSON_CITY_LOW, data={"drought_declarations.json": declarations})
        answer, facts = row(report, "drought")
        self.assertEqual(answer, "A drought emergency under section 44.100 is in force for Butler County (EO 99-01, signed Dec 1, 2026).")
        self.assertTrue(facts.startswith("In an emergency, the law has the department reevaluate existing export permits. The order "
                                         "does not name Cole County. This point is "), facts)
        section = next(s for s in report["sections"] if s["id"] == "declarations")
        self.assertEqual(section["summary"][0], "EO 99-01, signed Dec 1, 2026, declares a drought emergency under section 44.100 for "
                         "Butler County. Subsection 12 covers an emergency in any part of the state.")
        self.assertEqual(section["tables"][0]["rows"][0]["order"], "EO 99-01")
        card = next(c for c in report["graphics"]["evidence"] if c["cite"] == ".12")
        self.assertTrue(any(f["text"].startswith("EO 99-01 (Butler County)") for f in card["facts"]))

    def test_an_order_not_yet_checked_is_never_counted_as_none(self):
        declarations = orders_to_2026()
        order = {"id": "EO 99-02", "title": "Made-up order for this test", "signed": "2026-12-01", "expires": None, "status": "not verified",
                 "area": ["Butler County"], "area_geoids": ["29023"], "states_emergency_under_44_100": None}
        declarations["declarations"].append(order)
        none = re.compile(r"none declares|No order in force (on .+ )?declares")
        for area, sentence in ((["Butler County"], "Whether EO 99-02, in force for Butler County, declares an emergency is not verified."),
                               (["Cole County"], "Whether EO 99-02 declares an emergency is not verified.")):
            order["area"] = area
            order["area_geoids"] = []
            report = survey("jefferson_city", JEFFERSON_CITY_LOW, data={"drought_declarations.json": declarations})
            answer, facts = row(report, "drought")
            self.assertFalse(answer.startswith("A drought emergency"))
            self.assertIn(sentence, facts)
            self.assertEqual("no governor's drought order in force covers Cole County." in facts, area == ["Butler County"])
            section = next(s for s in report["sections"] if s["id"] == "declarations")
            self.assertEqual(section["tables"][0]["rows"][0]["under_44_100"], "Not verified in the record")
            card = next(c for c in report["graphics"]["evidence"] if c["cite"] == ".12")
            self.assertTrue(any(f["text"].startswith("EO 99-02 (") and f["text"].endswith("is not verified.") for f in card["facts"]), card["facts"])
            self.assertEqual([s for s in every_text(report) if none.search(s)], [])
        # An order checked and found not to be one, in another county, still bears on nothing here.
        order.update(area=["Butler County"], states_emergency_under_44_100=False)
        facts = row(survey("jefferson_city", JEFFERSON_CITY_LOW, data={"drought_declarations.json": declarations}), "drought")[1]
        self.assertEqual(facts, drought_facts("Cole County"))

    def test_an_order_that_ended_after_the_list_was_checked(self):
        """In force on Dec 22, when a person checked the list; the data refresh has marked it expired since Dec 28."""
        declarations = orders_to_2026()
        order = {"id": "EO 99-03", "title": "Made-up order for this test", "signed": "2026-12-01", "expires": "2026-12-28",
                 "status": "expired", "area": ["Cole County"], "area_geoids": ["29051"], "states_emergency_under_44_100": False}
        declarations["declarations"].append(order)

        def said():
            report = survey("jefferson_city", JEFFERSON_CITY_LOW, data={"drought_declarations.json": declarations})
            return row(report, "drought"), next(s for s in report["sections"] if s["id"] == "declarations")

        (_, facts), section = said()
        self.assertEqual(facts, "As of Dec 22, 2026, drought order EO 99-03 covers Cole County until Dec 28, 2026. "
                                "No order in force declares a drought emergency anywhere in Missouri.")
        self.assertEqual(section["summary"][0], "1 declaration in force on Dec 22, 2026 covers Cole County or the whole state. EO 99-03 ended Dec 28, 2026.")
        self.assertEqual([t["rows"][0]["ends"] for t in section["tables"]], ["2026-12-28", "2026-12-28"])
        self.assertEqual(section["tables"][1]["rows"][0]["status"], "Expired")
        order["states_emergency_under_44_100"] = True
        (answer, facts), _ = said()
        self.assertEqual(answer, "A drought emergency under section 44.100 was in force on Dec 22, 2026 for Cole County "
                                 "(EO 99-03, signed Dec 1, 2026, ended Dec 28, 2026).")
        self.assertIn("The order names Cole County.", facts)
        # Not in force that day: ended before it, or rescinded (the file does not say when).
        for change in ({"expires": "2026-12-21"}, {"expires": "2026-12-28", "status": "rescinded"}):
            order.update(change)
            self.assertEqual(said()[0][1], drought_facts("Cole County"), change)


def card(report, cite):
    """One card of Appendix A."""
    return next(c for c in report["graphics"]["evidence"] if c["cite"] == cite)


def texts_of(report, section):
    """The sentences of one of sections 1 to 4."""
    return [b["text"] for b in report["body"][section] if "text" in b]


class TestTheLawInPlainWords(unittest.TestCase):
    """What page one and section 1 say of subsections 2, 3 and 4(7), beside the law itself."""

    def test_who_needs_no_permit_and_the_pipeline_rule_are_said_at_every_place(self):
        for scenario in ({}, {"end_use": {"lat": 39.8, "lon": -89.65}, "transport": "pipeline"}, {"withdrawals": [{"lat": 38.05, "lon": -94.3}]}):
            report = survey("little_osage", HORTON_LOW, scenario)
            self.assertIn(answers.RULE_30, row(report, "border")[1])
            self.assertTrue(texts_of(report, "border")[0].endswith(f"{answers.RULE_30} {answers.YEARLY_REPORT}"), texts_of(report, "border")[0])
        # Both exemptions of subsection 2, and subsection 3's rule with both of its ends.
        for words_ in ("Water both taken and used within 30 miles of the border needs no export permit", "nor does bottled water or water in single-use containers",
                       "by pipeline is unlawful unless the water is both taken and used that close"):
            self.assertIn(words_, answers.RULE_30)
        for about in (answers.ABOUT_EXPORT, answers.LAW_ON_EXPORT):
            self.assertRegex(about, r"requires a permit .+ with exceptions, and limits pipelines\.$")

    def test_a_point_too_close_to_the_bands_edge_is_never_called(self):
        # 38.05, -94.05 is 30.8 miles from the line, within a mile of 30.
        report = survey("little_osage", HORTON_LOW, {"withdrawals": [{"lat": 38.05, "lon": -94.05}]})
        self.assertRegex(row(report, "border")[0], r" 17\.5 to 30\.8 miles inside Missouri's state line, 1 inside the 30-mile band and 1 \(Withdrawal 2\) too "
                                                   r"close to its edge to call without a land survey\.$")
        self.assertIn(f"Withdrawal 2: St. Clair County, 30.8 miles inside the state line, {answers.TOO_CLOSE}.", texts_of(report, "border"))
        self.assertEqual(answers._band_counts(0, 1, [{"label": "Withdrawal 1"}]),
                         "1 outside the 30-mile band and 1 (Withdrawal 1) too close to its edge to call without a land survey")
        self.assertEqual(answers._band_counts(0, 0, [{"label": "Withdrawal 1"}] * 2), f"all of them {answers.TOO_CLOSE}")

    def test_st_louis_city_has_no_county_commission(self):
        report = survey("st_louis")
        who = "St. Louis city is not in a county, so who would get the notice is for staff to say."
        self.assertIn(f" of the county where the water is. {who}", row(report, "border")[1])
        self.assertIn(f"An application would mean written notice to the county commission of the county where the water is. {who}", texts_of(report, "border"))
        self.assertEqual([t for t in every_text(report) if re.search(r"(commissions? of|here) St\. Louis city", t)], [])
        both = {"points": [{"role": "withdrawal", "county": name} for name in ("St. Louis city", "Jefferson County")]}
        self.assertEqual(answers.withdrawal_counties(both), "St. Louis city and Jefferson County")
        self.assertEqual(answers.county_notice(both), ["An application would mean written notice to the county commission of Jefferson County.",
                                                       "St. Louis city is not in a county, so who would get its notice is for staff to say."])

    def test_a_quote_never_stops_partway_through_its_part_of_the_law(self):
        law, said = (FIXTURES / "statute_640_406.txt").read_text(encoding="utf-8"), evidence.QUOTES
        self.assertIn(f" 2. {said['.2(1)']} (2) {said['.2(2)']} 3. {said['.3']} 4. {said['.4']} (1) {said['.4(1)']} (2) {said['.4(2)']} (3) {said['.4(3)']} (4) "
                      f"{said['.4(4)']} (5) {said['.4(5)']} (6) {said['.4(6)']} and (7) {said['.4(7)']} 5. (1) {said['.5(1)']} (2) ", law)
        for cite, following in ((".7", 8), (".9", 10), (".12", 13)):
            self.assertIn(f" {cite[1:]}. {said[cite]} {following}. ", law)
        report = survey("jefferson_city", JEFFERSON_CITY_LOW)
        # The mark in the quote is explained under it.
        for cite in (".5(1)", ".9"):
            self.assertIn('*Subsection "3" appears in original rolls.', card(report, cite)["quote_notes"])

    def test_months_on_the_card_read_as_on_page_one(self):
        report = survey("jefferson_city", JEFFERSON_CITY_LOW, {"months": [6, 7, 8]})
        self.assertIn("This amount: 1,000,000 gallons a day (1.55 cfs), from June to August.", [f["text"] for f in card(report, ".4(1)")["facts"]])


class TestTwoPeriodsInOneTable(unittest.TestCase):
    """Below large dams the low flow counts the years since the dams, and the gage's other values its whole record: the report says so."""

    SAID = "so a dry day can be lower than the low flow."

    def test_at_every_gage_below_large_dams(self):
        file, statistics = (json.loads((DATA / name).read_text()) for name in (low_flow.LOW_FLOW_FILE, flow.GAGE_STATS_FILE))
        begins, told, lower = file["regulated_rivers"], set(), set()
        for site_no, record in file["gages"].items():
            stats = flow.gage_statistics({flow.GAGE_STATS_FILE: statistics}).get(f"USGS-{site_no}") if record["regulated_by"] else None
            if not stats or not stats["begin_year"]:
                continue
            since = stats["regulated"] or {}
            used = {"id": f"USGS-{site_no}", "dams_from": begins[record["regulated_by"]]["begins"]}
            context = {"id": used["id"], "begin_year": stats["begin_year"], "regulated_median_cfs": since.get("median_cfs")}
            if answers.two_periods({"low_flow": {"gage": used}, "flow": {"gages": [context]}}):
                told.add(site_no)
                self.assertLess(stats["begin_year"], int(used["dams_from"][:4]))
            monthly = [m["p10"] for m in (since.get("monthly") or stats["monthly"]).values() if m and m.get("p10") is not None]
            if monthly and min(monthly) < record["q7_10_cfs"]:
                lower.add(site_no)
        self.assertLessEqual({"07010000", "06921500", "05508000", "06904500"}, told & lower)   # St. Louis, Hermitage, New London, Novinger
        # Below the dams for its whole record, or with the other values cut to the same years, a gage gets no such sentence.
        self.assertFalse(told & {"06934500", "06910450", "06926080", "05490600"})              # Hermann, Jefferson City, Tuscumbia, St. Francisville

    def test_under_the_table_and_on_the_laws_card(self):
        low = {**JEFFERSON_CITY_LOW, "gage": {**HORTON_LOW["gage"], "at_point": True, "river_mi": 0.0, "dams": "Big Dam (2012)", "dams_from": "2014-04-01"}, "cfs": 0.0}
        report = survey("little_osage", low)
        cards = [f["text"] for c in report["graphics"]["evidence"] for f in c["facts"] if f["text"]]
        for texts in (texts_of(report, "river"), cards):
            self.assertEqual([t[-len(self.SAID):] for t in texts if t.startswith("The low flow counts only the years since the large dams upstream were in use.")], [self.SAID])
        self.assertFalse([t for t in every_text(survey("little_osage")) if self.SAID in t])


class TestNumbersThatSayWhatTheyAre(unittest.TestCase):
    """Figures that a reader took for something else (the reviews of 2027-01-01)."""

    def test_people_served_are_the_systems_whole_totals(self):
        report = survey("platte_creek")
        served = query.show(json.loads((DATA / "pws_by_county.json").read_text())["data"]["29165"]["population_served"])
        said = [t for t in every_text([report["answers"], report["body"], report["graphics"]["evidence"]]) if served in t]
        self.assertEqual(len(said), 3)       # page one, section 3's table and Appendix A
        for text in said:
            self.assertIn(f"{served} people in all, counting any outside it", text)

    def test_an_estimate_outside_its_range_has_no_percent_and_is_no_answer(self):
        live = json.loads((FIXTURES / "north_of_rolla_live.json").read_text())
        disclaimer = "One or more of the parameters is outside the suggested range. Estimates were extrapolated with unknown errors."
        live["streamstats"]["regions"][0]["disclaimer"] = disclaimer
        for place, made_for in (("north_of_rolla", "0.21 to 7,380 square miles; this one is 0.098"), ("platte_creek", "0.34 to 4,320 square miles; this one is 0.26")):
            shown = live if place == "north_of_rolla" else {}
            report = survey(place, live=shown)
            answer, facts = row(report, "river")
            # The estimate is no answer, so the NOAA model's flow comes first; with none, the answer says why nothing is known.
            self.assertRegex(answer, r"^A NOAA model puts the flow of .+ at (zero|[\d,]+ gallons a day) on \w+ \d+, 20\d\d(, less than this amount)?\. How low it gets here in a dry spell is not known\.$")
            dry = row(survey(place, live={**shown, "nwm": {"flow_cfs": 0.0, "time": "2027-01-01T23:00:00Z"}}), "river")
            self.assertRegex(dry[0], r" at zero on Jan 1, 2027, less than this amount\. How low it gets here ")
            self.assertIn("The model's flow, 0 cfs at 5 PM, is not a measurement.", dry[1])
            silent = row(survey(place, live={**shown, "nwm": {"flow_cfs": None}}), "river")
            self.assertRegex(silent[0], r"^How low .+ gets here is not known: the only estimate has an unknown error\.$")
            self.assertIn("The NOAA model's flow here is not available.", silent[1])
            self.assertIn(f"USGS made that equation for basins of {made_for}, so its error is unknown.", facts)
            self.assertEqual([t for t in every_text(report) if re.search(r"typically off by", t)], [])
            self.assertIn("The only estimate has an unknown error.", report["missing"][0]["text"])
            self.assertIn("error is unknown", report["low_flow"]["source"])
        rows = {r["item"]: r["value"] for s in survey("north_of_rolla", live=live)["sections"] for t in s["tables"] if t["id"] == "low_flow" for r in t["rows"]}
        self.assertEqual(rows["USGS's note on that value"], disclaimer)
        # Inside the range nothing changes.
        self.assertIn("typically off by about 81%.", row(survey("callaway_creek"), "river")[1])

    def test_the_observation_wells_ground_and_state_are_named(self):
        self.assertIn("12.1 miles away in Tennessee, in the Mississippi River Valley alluvial aquifer. ", row(survey("new_madrid"), "groundwater")[0])
        # The nearest well at Gideon is in deeper ground than the sand at the surface: the nearest one in that sand is given too.
        report = survey("gideon")
        answer, facts = row(report, "groundwater")
        self.assertRegex(answer, r" at the nearest observation well, 0\.5 mile away, in the Mississippi embayment aquifer system\. In the Mississippi River Valley "
                                 r"alluvial aquifer, which is at the surface here, the nearest one is [a-z ]+, 3\.6 miles away\.$")
        self.assertIn("On this date the first well stood ", facts)
        self.assertTrue(texts_of(report, "groundwater")[0].startswith("At the first well, water stands "))
        table = next(t for s in report["sections"] for t in s["tables"] if t["id"] == "obs_wells")
        self.assertEqual([(r["dist_mi"], r["aquifer"]) for r in table["rows"]], [(0.5, "Mississippi embayment aquifer system"), (3.6, "Mississippi River Valley alluvial aquifer")])
        self.assertLessEqual({"county", "aquifer"}, {c["key"] for c in table["columns"]})
        # River sand and gravel stands for a point that is on it; rock does for a point on rock.
        for place in ("jefferson_city", "springfield"):
            self.assertNotIn("at the surface here", row(survey(place), "groundwater")[0])

    def test_one_column_says_small_shares_one_way(self):
        shares = {}
        for place in ("little_osage", "jefferson_city"):
            table = next(b["table"] for b in survey(place)["body"]["river"] if "table" in b)
            shares[place] = [r["share"] for r in table["rows"] if r.get("share")]
        self.assertTrue([s for s in shares["little_osage"] if s.endswith("%")], shares)
        self.assertEqual([s for s in shares["little_osage"] if s.startswith("1 part")], [])
        self.assertTrue(all(s.startswith("1 part in ") for s in shares["jefferson_city"]), shares)     # every one is far under 1%
        self.assertEqual((words.share(1, 130, percent=True), words.share(1, 130)), ("0.77%", "1 part in 130"))

    def test_high_yield_wells_that_list_less_are_explained(self):
        def said(kind, count_, rate):
            records = [{"type": kind, "count": count_, "yields": count_, "median_yield_gpm": rate, "median_depth_ft": None, "median_level_ft": None}]
            parts = {"req": {"radius_mi": 2, "gpd": 0}, "near": {"losing_streams": [], "springs": [], "sinkholes": []},
                     "ground": {"obs_rows": [], "surface_well": None, "closer_old_well": False, "record_rows": records}}
            return " ".join(answers.groundwater_row(parts)[1]), " ".join(b["text"] for b in body.groundwater_blocks(parts) if "text" in b)
        note = "some records do not fit the state's definitions"
        facts, section = said("High Yield", 2, 34)
        self.assertEqual(facts, "High-yield wells within 2 miles typically list 34 gallons a minute. They are filed as high-yield, but their records list less.")
        self.assertIn(note, section)
        self.assertIn("It is filed as high-yield, but its record lists less.", said("High Yield", 1, 34)[0])
        self.assertIn(note, said("Domestic", 2, 550)[1])
        for kind, rate in (("High Yield", 70), ("Domestic", 20)):
            self.assertNotIn("filed", " ".join(said(kind, 2, rate)))

    def test_a_solar_farm_is_no_water_user(self):
        plants = json.loads((DATA / "power_plants.geojson").read_text())
        for number, fuel in enumerate(("Solar", "Petroleum")):
            plants["features"].append({"type": "Feature", "geometry": {"type": "Point", "coordinates": [-94.2937, 38.0191 + (1 + number) / 200]},
                                       "properties": {**plants["features"][0]["properties"], "plant_id": -1 - number, "name": f"Made-up {fuel}", "primary_fuel": fuel,
                                                      "cooling_water_source": None, "withdrawal_mgd": None, "consumption_mgd": None, "water_year": None}})
        report = survey("little_osage", HORTON_LOW, data={"power_plants.geojson": plants})
        facts = row(report, "uses")[1]
        self.assertTrue(facts.endswith("One power plant is 0.7 mile away. Its record does not say what water it uses. 1 solar plant is not counted: it takes no cooling water."), facts)
        self.assertIn("how much water the power plant takes.", " ".join(m["text"] for m in report["missing"]))
        self.assertEqual(users(report), [("Power plant nearby", "Made-up Petroleum, 0.7 mile away")])
        self.assertEqual([t for t in every_text([report["answers"], report["body"], report["graphics"]["evidence"]]) if "Made-up Solar" in t], [])
        table = next(t for s in report["sections"] for t in s["tables"] if t["id"] == "plants")
        self.assertEqual({r["name"]: r["cooling_water_source"] for r in table["rows"]}, {"Made-up Solar": "no cooling water", "Made-up Petroleum": None})
        plants["features"].pop()
        report = survey("little_osage", HORTON_LOW, data={"power_plants.geojson": plants})
        self.assertIn("No power plant is on the river within 30 miles. 1 solar plant is not counted: it takes no cooling water.", row(report, "uses")[1])
        self.assertEqual(users(report), [("Power plants on the river within 30 miles", "none that take cooling water")])
        self.assertNotIn("power plant", " ".join(m["text"] for m in report["missing"]))


class TestWordsAndRules(unittest.TestCase):
    """The number words, the river's name, and what must never be printed."""

    def test_small_amounts_and_dates(self):
        front = survey("jefferson_city", scenario={"gpd": 1000})["front"]
        self.assertIn("That is 0.69 gallons a minute, ", front["amount"])
        self.assertIn("That is 1 gallon a minute, ", survey("jefferson_city", scenario={"gpd": 1440})["front"]["amount"])
        self.assertIn("home use for about 1 person.", survey("jefferson_city", scenario={"gpd": 100})["front"]["amount"])
        # A flow with a date is in the past; a dry day's is not.
        statistics = json.loads((DATA / "gage_statistics.json").read_text())
        statistics["gages"] = {}
        answer = row(survey("little_osage", data={"gage_statistics.json": statistics, low_flow.LOW_FLOW_FILE: None}), "river")[0]
        self.assertRegex(answer, r"^On \w+ \d+, \d{4}, the river at the nearest gage, 12\.2 river miles upstream, carried ")

    def test_a_plant_in_the_circle_is_not_one_of_those_on_the_river(self):
        plant = {"river_mi": None, "dist_mi": 1.9}
        on_river = {"river_mi": 4.6, "where": "Downstream", "on_river": True, "river": None}
        parts = {"req": {"trace_mi": 30, "radius_mi": 2}, "river": rivers.describe_river("Missouri River", []), "trace": {"available": True}}
        self.assertEqual(answers.plant_facts({**parts, "plants": [on_river, plant]}), ["One power plant is 4.6 river miles downstream.",
                                                                                    "One more power plant is 1.9 miles away."])
        self.assertEqual(answers.plant_facts({**parts, "plants": [plant]}), ["No power plant is on the river within 30 miles.",
                                                                          "One power plant is 1.9 miles away."])

    def test_a_plant_at_river_mile_0_is_at_the_point_or_its_miles_away(self):
        parts = {"req": {"trace_mi": 30, "radius_mi": 2}, "river": rivers.describe_river("Missouri River", []), "trace": {"available": True}}
        for dist_mi, where in ((0.04, "at this point"), (0.38, "0.4 mile away")):
            for on_river, words_after in ((True, "."), (False, ", on the Osage River."), (None, "; which river it is on could not be checked.")):
                plant = {"river_mi": 0.0, "dist_mi": dist_mi, "where": "Downstream", "on_river": on_river, "river": "Osage River" if on_river is False else None}
                self.assertEqual(answers.plant_facts({**parts, "plants": [plant]}), [f"One power plant is {where}{words_after}"])
        farther = {"river_mi": 0.1, "dist_mi": 0.1, "where": "Upstream", "on_river": True, "river": None}
        self.assertEqual(answers.plant_miles(farther), "0.1 river mile upstream")

    def test_number_words(self):
        amount = 1e6 / words.GALLONS_PER_DAY_PER_CFS
        self.assertEqual([words.share(amount, f) for f in (0.035, 88.3, 202, 51300, 0, 0.853)],
                         ["44 times the flow", "1.8%", "1 part in 130", "1 part in 33,000", "more than all of it", "1.8 times the flow"])
        self.assertEqual([words.cfs(f) for f in (17500, 88.3, 0.853, 0.3531)], ["17,500", "88", "0.85", "0.35"])
        self.assertEqual([words.gallons(f) for f in (51300, 88.3, 0.035)], ["33 billion", "57 million", "23,000"])
        self.assertEqual(words.gallons(29.4, 3), "19.0 million")

    def test_central_time(self):
        self.assertEqual(words.central("2026-12-31T20:00:00Z"), ("2 PM", "2026-12-31"))
        self.assertEqual(words.central("2026-07-01T04:15:00+00:00"), ("11:15 PM", "2026-06-30"))
        # The clock changes on Mar 8 and Nov 1, 2026.
        self.assertEqual(words.central("2026-03-08T07:59:00Z")[0], "1:59 AM")
        self.assertEqual(words.central("2026-03-08T08:00:00Z")[0], "3 AM")
        self.assertEqual(words.central("2026-11-01T07:00:00Z")[0], "1 AM")

    def test_river_of_gage(self):
        self.assertEqual(rivers.river_of_gage("Missouri River at Kansas City, MO"), "Missouri River")
        self.assertEqual(rivers.river_of_gage("BIG R NR DE SOTO, MO"), "Big River")

    def test_no_word_that_judges(self):
        for place, low in (("jefferson_city", JEFFERSON_CITY_LOW), ("little_osage", None), ("north_of_rolla", None)):
            report = survey(place, low)
            shown = [report[k] for k in ("title", "front", "answers", "missing", "body")] + [
                [s["tables"] for s in report["sections"] if s["id"] != "declarations"], report["graphics"]["evidence"]]
            for text in every_text(shown):
                self.assertIsNone(NOT_IN_REPORT.search(text), text)

    def test_quotes_are_in_the_statute(self):
        law = (FIXTURES / "statute_640_406.txt").read_text(encoding="utf-8")
        for cite, text in evidence.QUOTES.items():
            self.assertEqual(law.count(text), 1, cite)
        for note in evidence.REVISOR_NOTES[".9"]:
            self.assertIn(note, law)
        self.assertTrue(evidence.QUOTES[".12"].startswith(evidence.QUOTE_12_SHORT))
        self.assertTrue(evidence.QUOTE_12_SHORT.endswith("existing water exportation permit."))

    def test_body_covers_the_four_sections(self):
        report = survey("jefferson_city", JEFFERSON_CITY_LOW)
        self.assertEqual(list(report["body"]), ["border", "river", "uses", "groundwater"])
        self.assertEqual(body.RULER_MILES, 40)
        self.assertNotIn({"figure": "ruler"}, report["body"]["border"])
        self.assertIn({"figure": "ruler"}, survey("little_osage")["body"]["border"])

    def test_a_dam_on_the_river_and_in_the_circle_counts_once(self):
        points = survey("little_osage")["map"]["points"]
        self.assertEqual(len(points), len({(p["layer"], p["name"], p["lat"], p["lon"]) for p in points}))


if __name__ == "__main__":
    unittest.main()
