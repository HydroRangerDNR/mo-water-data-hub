#!/usr/bin/env python3
"""
Browser test of the Site survey report rebuilt for version 1.2 (tasks 022 and 023).

It serves site/ on a free local port, answers the survey's live services (USGS
and NOAA) from recordings in analysis/tests/fixtures, and runs real surveys in
Chromium, on the tab and on the printable report (report.html):

  places     Jefferson City (a large river with a gage at the point), the Little
             Osage River in Vernon County (the gage measures too little of the
             basin), a small stream north of Rolla, a creek that runs into the
             Missouri River, a creek in Platte County above four of that river's power
             plants, the Mississippi at New Madrid (a gage the trace service does not
             list), Daviess County (one well can't make the amount), Troy and Columbia
             (nearby public pumping alone reaches neighbors' pumps), the Castor
             River's gage (which the trace service puts on a side channel) and the
             Mississippi's gage at New Madrid (where the land drains to a river miles
             away), Bennett Spring (a gage on a spring, which the trace service never
             lists), the Joachim Creek gage (under 10 years of record), the Lake of the
             Ozarks (where the NOAA model has no flow) and the Eleven Point River above
             Greer Spring (the nearest working gage also measures the spring's water).
  page one   six questions, each with a bold answer and a link to its section; the
             same bold answer opens that section and stands in "Facts at a glance";
             with several withdrawal points it says which answers are about the first;
             the drawdown answer is worked out again here from the engine's numbers.
  low flow   at a gaged river, a stream with no gage (USGS StreamStats, answered here
             step by step from a recording) and a river whose gage can't stand for the
             point: page one, section 2, the chart's line and Appendix B2 agree; a
             service that is down or never answers ends in a plain sentence; StreamStats
             is not asked where a gage is used; offline the survey still finishes; the
             saved survey and the receipt carry the value, its source and its date.
  order      sections 1 to 6, appendices A to E, the same on the tab and on
             paper; figures number 1 up in reading order, the same on both; no
             plate number, no "7." number, no judging word.
  nothing    every table of the survey's result is on the page, and every fact
  lost       of the evidence board has its words.
  fit        page one is one Letter page at three places and for the longest case.
  legible    text 11 px or more on the tab and 9 px or more on paper, no
             overlapping labels, nothing clipped, no sideways scroll (390 px too), and
             on a phone no column of section 2's flows is off the screen;
             every number on an axis says what its line is, and no two lines read
             the same; the map's key counts what the map shows; every symbol on a
             crowded river strip has its name, its number or a line under the ruler.
  drawings   the flow chart has a line across it at the amount, and the days drawn below it are
             as many as its caption says; a bar of wells too short for its numbers has them in
             words beside it; "0.1 mile", not "0.1 miles"; a single gage's months name it once;
             no line of the scenario sentence starts with a comma.
  map        the point's ring is drawn above and round a gage that stands at the point, and the
             gage still opens; the scale is never under the map's credit, on a phone too.
  print      no printed page ends with a heading, a table's head or a law card's number whose text
             is on the next page; a list printed in two columns has no box standing open.
  behavior   appendices fold on the tab and open from a link, with the page moved
             there; all are open on
             paper; the print button waits for the drawdown answer; an address
             with section=drawdown or the older section=7.4 opens section 5; a
             receipt and a saved survey from the version before still open.

Run from the top folder of the repository:
    python3 tests/ui/test_v12_survey.py [--shots DIR] [--only low_flow,places]
Prints PASS or FAIL per check. Exit status 0 means every check passed. Needs
Python Playwright with Chromium.
"""

import argparse
import json
import math
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO), str(REPO / "scripts"), str(REPO / "tests" / "ui")]
import ui_check  # noqa: E402  (the shared server and agreement click)
from analysis import evidence, words  # noqa: E402
from analysis.answers import RULE_30  # noqa: E402
from analysis.tests.test_page_one import longest_river_row  # noqa: E402  (question 2 at its longest, by the rules themselves)
from playwright.sync_api import sync_playwright  # noqa: E402
from test_survey_handoff import MEASURE, copy_analysis  # noqa: E402  (the shared legibility measure)

FIXTURES = REPO / "analysis" / "tests" / "fixtures"
PLACES = {
    "Jefferson City": (38.58711, -92.17864, "jefferson_city"),
    "Vernon County": (38.0191, -94.2937, "little_osage"),
    "Rolla": (37.97539, -91.7611, "north_of_rolla"),
    "the Callaway County creek": (38.625, -92.165, "callaway_creek"),
    "Daviess County": (39.96, -93.98, None),
    "the Platte County creek": (39.185, -94.64, "platte_creek"),
    "New Madrid": (36.5828, -89.5328, "new_madrid"),
    "the Castor River gage": (37.14664, -90.0755, "castor_gage"),
    "the New Madrid gage": (36.58261, -89.54792, "new_madrid_gage"),
    "Macon County": (39.74, -92.47, None),
    "Troy": (38.97, -90.9675, None),
    "Columbia": (38.95, -92.33, None),
    "Bennett Spring": (37.71715, -92.85757, "bennett_spring"),
    "the Joachim Creek gage": (38.12667, -90.55639, "joachim_gage"),
    "the Lake of the Ozarks": (38.1215, -92.806, "lake_of_the_ozarks"),
    "the Eleven Point River": (36.8068, -91.3886, "above_greer_spring"),
}
LIVE = ("https://api.water.usgs.gov/**", "https://api.water.noaa.gov/**", "https://api.waterdata.usgs.gov/**")
SECTIONS = [("1", "Where it is"), ("2", "River and flow"), ("3", "Existing uses"), ("4", "Groundwater and wells"),
            ("5", "Drawdown"), ("6", "Drought")]
APPENDICES = [("A", "The law and the facts, item by item"), ("B", "Every table"), ("C", "Flow by month and by day"),
              ("D", "Sources and every file used"), ("E", "Methods and limits")]
# Words that judge, old numbers and leftovers. Quotes of the law and the titles of executive orders are left out before looking.
FORBIDDEN = re.compile(r"\b(enough|approv\w+|grant(?:ed|s)?|deny|denied|should|safe(?:ly)?|sufficient|adequate)\b|\bPlates? \d|section 7\.|"
                       r"Figure \d+\.\d|\w\(s\)|Not yet connected|\b0 rely|0\.00302|4420|4,420|\u2014", re.I)
# Letter paper less the report's margins (css/views.css @page), in CSS pixels.
PAGE_PX = {"width": 701, "height": round(9.55 * 96)}
SURVEY_MS = 240000
RESULTS = []


def check(name, ok, detail=""):
    RESULTS.append((name, bool(ok)))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok or not detail else "\n    " + str(detail)[:900]), flush=True)
    return ok


# ---- The live services, answered from a recording ---------------------------------------------------

SQ_METERS_PER_SQ_MI = 2589988
REGION_CODES = {1: "GC1605", 2: "GC1606", 3: "GC1607"}


def box_of_land(sqmi):
    """A stream network answer whose basin has this many square miles: a box from latitude 38 to 39."""
    wide = math.degrees(sqmi / 3958.76 ** 2 / (math.sin(math.radians(39)) - math.sin(math.radians(38))))
    return {"features": [{"geometry": {"type": "Polygon", "coordinates": [[[-92, 38], [-92 + wide, 38], [-92 + wide, 39], [-92, 39], [-92, 38]]]}}]}


# What USGS writes beside an estimate for a basin outside the equation's range.
OUTSIDE_NOTE = "One or more of the parameters is outside the suggested range. Estimates were extrapolated with unknown errors. "


def streamstats_answer(url, answer):
    """
    StreamStats' reply to one step of the page's estimate (js/data.js liveStreamStatsLowFlow), worked back from the recorded
    result; None when nothing was recorded (the service is down).
    """
    if not answer:
        return None
    regions, point = answer.get("regions") or [], answer.get("point")
    inputs = {i["code"]: i for region in regions for i in region["inputs"]}
    if "/ExcludePolygon" in url:
        stop = answer["reason"].split("at this point. ")[1] if "not to use StreamStats" in answer.get("reason", "") else None
        return {"response": [{"inExclude": bool(stop), "message": {"text": stop}}]}
    if "/snap/" in url:
        return {"scope": "stream", "output": {"coordinates": [point["lon"], point["lat"]]}} if point else {"scope": "none"}
    if "PolyLineIntersection" in url:
        return {"response": []}
    if url.endswith("/jobs/draw"):
        shape = {"type": "Feature", "geometry": {"type": "Polygon", "coordinates": []},
                 "properties": {"GlobalWshd": 1, "Shape_Area": answer["site_drainage_sqmi"] * SQ_METERS_PER_SQ_MI}}
        return {"bcrequest": {"wsresp": {"featurecollection": [[{"name": "globalwatershed", "feature": {"features": [shape]}}]]}}}
    if url.endswith("/jobs/measure"):
        return [{"code": code, "value": i["value"]} for code, i in inputs.items()]
    if "/v2/delineate/" in url:
        return {"jobId": "draw", "status": "queued"}
    if "/basin-characteristics/" in url:
        return {"jobId": "measure", "status": "queued"}
    if "/regressionregions/bylocation" in url:
        return [{"code": REGION_CODES[region["number"]], "percentWeight": region["share_pct"]} for region in regions]
    if "/nssservices/scenarios" in url:
        return [{"regressionRegions": [{
            "code": REGION_CODES[region["number"]], "results": [{"code": "M7D10Y", "value": region["q7_10_cfs"], "equation": region["equation"]}],
            "disclaimer": OUTSIDE_NOTE if any(not i["in_range"] for i in region["inputs"]) else None,
            "parameters": [{"code": i["code"], "name": i["name"], "value": i["value"], "unitType": {"unit": i["unit"]}, "limits": {"min": i["min"], "max": i["max"]}}
                           for i in region["inputs"]]} for region in regions]}]
    return None


def land_answer(url, recording):
    """The network's replies about the land that drains to the point's reach: its basin, and the one reach above it that drains the land at its top."""
    nldi, top = recording["nldi"], recording.get("reach_top_sqmi")
    basin = re.search(r"/comid/(\w+)/basin", url)
    if basin:
        area = recording.get("reach_drainage_sqmi") if basin.group(1) == str(nldi["comid"]) else top
        return box_of_land(area) if area else None
    if "/navigation/UT/flowlines" in url:
        own = next(f for f in nldi["um_flowlines"]["features"] if str(f["properties"]["nhdplus_comid"]) == str(nldi["comid"]))
        lon, lat = own["geometry"]["coordinates"][0]
        above = {"properties": {"nhdplus_comid": "above"}, "geometry": {"type": "LineString", "coordinates": [[lon - 0.01, lat + 0.01], [lon, lat]]}}
        return {"features": [own] + ([above] if top else [])}
    return None


def answer_from(context, recording, asked=None):
    """
    Answer the survey's USGS and NOAA questions from one recording; None answers nothing (the services are down). asked: a list
    that gets the address of every question.
    """
    def body_for(url):
        if "/streamstats/" in url:
            return streamstats_answer(url, recording.get("streamstats"))
        land = land_answer(url, recording)
        if land:
            return land
        nldi = recording["nldi"]
        gage = re.search(r"/nwissite/([^/]+)/navigation/UM/flowlines", url)
        if gage:
            on_river = recording.get("same_river", {}).get(gage.group(1))
            return None if on_river is None else {"features": [{"properties": {"nhdplus_comid": nldi["comid"] if on_river else "0"}}]}
        # Which traced reaches are on another reach's own main stem: where the point's water runs into a bigger river.
        stem = re.search(r"/comid/(\d+)/navigation/UM/flowlines", url)
        if stem and stem.group(1) != str(nldi["comid"]):
            on_stem = recording.get("main_stems", {}).get(stem.group(1))
            return None if on_stem is None else {"features": [{"properties": {"nhdplus_comid": reach}} for reach in on_stem]}
        if "/comid/position" in url:
            return {"features": [{"properties": {"comid": nldi["comid"]}}]}
        for part, key in (("UM/flowlines", "um_flowlines"), ("DM/flowlines", "dm_flowlines"), ("UM/nwissite", "um_sites"), ("DM/nwissite", "dm_sites")):
            if f"/navigation/{part}" in url:
                return nldi[key]
        if "/navigation/UT/nwissite" in url:
            gages = recording.get("tributary_gages", [])
            return None if gages is None else {"features": [{"properties": {"identifier": i}} for i in gages]}
        if "/reaches/" in url:
            model = recording["nwm"]
            return {"analysisAssimilation": {"series": {"data": [{"flow": model["flow_cfs"], "validTime": model["time"]}]}}, "reach": {"name": model["reach_name"]}}
        if "latest-continuous" in url:
            reading = recording.get("gage_latest", {}).get(re.search(r"monitoring_location_id=([^&]+)", url).group(1))
            return {"features": [{"properties": {"value": str(reading["flow_cfs"]), "time": reading["time"]}}] if reading else []}
        return None   # anything else: no answer

    def handle(route):
        if asked is not None:
            asked.append(route.request.url)
        body = body_for(route.request.url) if recording else None
        route.fulfill(status=200 if body is not None else 503, content_type="application/json",
                      headers={"access-control-allow-origin": "*"}, body=json.dumps(body or {}))
    for pattern in LIVE:
        context.route(pattern, handle)


# ---- Reading the page ----------------------------------------------------------------------------------

READY = "() => { const p = document.querySelector('.rp-one'), r = document.querySelector('#report'), e = document.querySelector('#form-error');" \
        " return (p && p.dataset.ready === 'true' && !(r && r.hidden)) || Boolean(e && e.textContent.trim()); }"

# The report's outline and words: page one, each section, the figures and tables.
READ = r"""() => {
  const text = (n) => (n ? n.textContent.replace(/\s+/g, " ").trim() : null);
  const report = document.querySelector("#report-body") || document.querySelector("#report-root");
  const rows = [...report.querySelectorAll(".rp-answers tbody tr")].map((r) => ({ question: text(r.children[0]), id: r.children[1].dataset.answer,
    answer: text(r.querySelector(".rp-answer")), facts: text(r.querySelector(".rp-facts")) || "", link: text(r.querySelector("a")), href: r.querySelector("a").getAttribute("href") }));
  const parts = [...report.querySelectorAll(".report-group:not(.report-group--compare)")].map((g) => ({ title: text(g.querySelector(".report-group__title")),
    answer: text(g.querySelector(".report-answer")), folded: g.tagName === "DETAILS" ? !g.open : null, words: g.innerText.split(/\s+/).length }));
  const place = document.querySelector(".view--survey") || document.body;
  const figures = [...place.querySelectorAll(".at-figure")].map((f) => [text(f.querySelector(".at-caption__no")), text(f.querySelector(".at-caption__title, .hg-cap__title")).replace(/^Figure \d+\./, "")]);
  // Everything a reader can meet, with the statute's quotes and the executive orders' own words left out.
  const copy = report.cloneNode(true);
  for (const n of copy.querySelectorAll("blockquote, .report-group--drought table, .sd-facts__more, script, style")) n.remove();
  return { title: text(report.querySelector(".rp-one__title")), ask: text(report.querySelector(".rp-one__ask")), rows, parts, figures,
    missing: [...report.querySelectorAll(".rp-one__missing li")].map(text), said: text(copy), all: text(report),
    captions: [...report.querySelectorAll("caption, .table-empty strong, figcaption")].map(text), quotes: [...report.querySelectorAll(".hg-entry__quote p, .statute-quote > p:first-child")].map(text),
    glance: [...document.querySelectorAll(".glance [data-answer]")].map(text),
    waiting: [...report.querySelectorAll("[data-placeholder], [data-from-drawdown]:not([hidden])")].filter((n) => !n.textContent.trim() || /Being worked out/.test(n.textContent)).length,
    ids: (() => { const seen = new Set(), twice = []; for (const n of document.querySelectorAll("[id]")) { if (seen.has(n.id)) twice.push(n.id); seen.add(n.id); } return twice; })(),
    dead: [...report.querySelectorAll('a[href^="#"]')].filter((a) => !document.getElementById(a.getAttribute("href").slice(1))).map((a) => a.getAttribute("href")) };
}"""

# How many pixels a printed page needs for section 2's heading, words, river strip and flow chart, under the notice that heads every page.
# The figures are first drawn as for paper, as the print button and the browser's own print command do.
RIVER_PX = r"""() => {
  HubGraphics.layoutForPrint();
  const group = document.querySelector(".report-group--river"), box = (selector, from = group) => from.querySelector(selector).getBoundingClientRect();
  const needs = Math.ceil(box(".hg-figure--flow").bottom - box(".report-group__head").top + box(".rp-frame > thead", document).height);
  window.dispatchEvent(new Event("afterprint"));   // back to the drawings for the screen
  return needs;
}"""

# How many pixels page one takes from the top of the first printed page (print styles, the paper's width).
PAGE_ONE_PX = "() => Math.ceil(document.querySelector('.rp-one').getBoundingClientRect().bottom + window.scrollY)"


def run_survey(page, base, name, drawdown=True, amount="1,000,000", days="180", more=None):
    """
    Fill in a place (more() fills in anything else), run the survey and read the report on the tab. Returns (what the page
    shows, the finished result).
    """
    lat, lon, _ = PLACES[name]
    page.goto("about:blank")
    page.goto(f"{base}index.html#/survey?lat={lat}&lon={lon}")
    ui_check.accept_agreement(page)
    page.wait_for_selector("#run")
    page.fill("#gpd", amount)
    page.fill("#dd-days", days)
    (page.check if drawdown else page.uncheck)("#drawdown")
    if more:
        more()
    # A survey of this browser tab shows again; wait for the new one.
    page.evaluate("() => { for (const p of document.querySelectorAll('.rp-one')) p.remove(); }")
    page.click("#run")
    page.wait_for_function(READY, timeout=SURVEY_MS)
    page.wait_for_timeout(300)
    return page.evaluate(READ), json.loads(page.evaluate("sessionStorage.getItem('wdh-last-report')"))


def open_print(page, base):
    """The printable report of the survey just run."""
    page.goto(base + "report.html")
    ui_check.accept_agreement(page)
    page.wait_for_function(READY, timeout=120000)
    page.wait_for_timeout(500)
    return page.evaluate(READ)


def shot(page, shots, name):
    if shots:
        page.screenshot(path=str(Path(shots) / f"{name}.png"), full_page=True)


# ---- The checks -----------------------------------------------------------------------------------------

def check_answers(label, shown, result, where):
    """Page one's six rows, and the same bold answer at the head of each section."""
    python = {r["id"]: r for r in result["answers"]}
    check(f"{label}, {where}: page one asks the six questions, in section order",
          [r["question"] for r in shown["rows"]] == [r["question"] for r in result["answers"]]
          and [r["link"] for r in shown["rows"]] == [f"Section {n}" for n, _ in SECTIONS], shown["rows"])
    wrong = [r for r in shown["rows"] if r["id"] != "drawdown" and (r["answer"], r["facts"]) != (python[r["id"]]["answer"], " ".join(python[r["id"]]["facts"]))]
    check(f"{label}, {where}: each answer and its facts are the analysis's own", not wrong, wrong)
    titles = {part["title"]: part for part in shown["parts"]}
    differs = [r["question"] for r, (no, title) in zip(shown["rows"], SECTIONS)
               if no != "6" and next((p["answer"] for t, p in titles.items() if t.startswith(f"{no}. {title}")), None) != r["answer"]]
    check(f"{label}, {where}: sections 1 to 5 open with page one's bold answer, word for word", not differs, differs)
    check(f"{label}, {where}: nothing is still being worked out", not shown["waiting"] and "Being worked out" not in shown["all"], shown["waiting"])


def check_outline(label, tab, paper):
    """The same parts in the same order on the tab and on paper, with figures numbered 1 up on both."""
    wanted = [f"{no}. {title}" for no, title in SECTIONS] + [f"Appendix {no}. {title}" for no, title in APPENDICES]
    for where, shown in (("tab", tab), ("paper", paper)):
        titles = [re.sub(r" Draft$", "", p["title"]) for p in shown["parts"]]
        check(f"{label}, {where}: sections 1 to 6, then appendices A to E", titles == wanted, titles)
        numbers = [f[0] for f in shown["figures"]]
        check(f"{label}, {where}: figures number 1 up in reading order", numbers == [f"Figure {i + 1}." for i in range(len(numbers))], numbers)
        check(f"{label}, {where}: no two parts share an id, and every link inside the report leads somewhere", not shown["ids"] and not shown["dead"], (shown["ids"][:5], shown["dead"][:5]))
        found = sorted({m.group(0) for m in FORBIDDEN.finditer(shown["said"])})
        check(f"{label}, {where}: no judging word, old number or leftover", not found, found)
    check(f"{label}: the figures are the same, with the same numbers, on the tab and on paper", tab["figures"] == paper["figures"], (tab["figures"], paper["figures"]))
    check(f"{label}: the appendices are folded on the tab and open on paper",
          [p["folded"] for p in tab["parts"]] == [None] * 6 + [True] * 5 and [p["folded"] for p in paper["parts"]] == [None] * 6 + [False] * 5)
    check(f"{label}: \"Facts at a glance\" shows the same six answers", tab["glance"] == [r["answer"] for r in tab["rows"]], tab["glance"])


def check_nothing_lost(label, shown, result):
    """Every table of the result is on the page (or is drawn as a figure's own table), and every fact of the board has its words."""
    # The engine's table: what shows its rows on the page instead.
    drawn = {"scenario/border_points": "Distances from Missouri's state line", "river/profile": "Along the", "wells/wells_bands": "Well records by distance band",
             "wells/wells_public": "Public supply wells, counted by county", "evidence/evidence": None}
    captions, missing = shown["captions"], []
    for section in result["sections"]:
        for table in section["tables"]:
            name = f"{section['id']}/{table['id']}"
            wanted = drawn.get(name, table["caption"])
            if wanted and not any(c.rstrip(":").startswith(wanted.rstrip(".")) for c in captions):
                missing.append(name)
    check(f"{label}: every table of the survey's result is on the page", not missing, missing)
    facts = [f["text"] for card in result["graphics"]["evidence"] for f in card["facts"] if f["text"]]
    lost = [t for t in facts if t not in shown["all"]]
    check(f"{label}: every fact of the evidence board is in Appendix A", not lost, lost[:3])
    files = [name for name in result["data_dates"] if name not in shown["all"]]
    check(f"{label}: every data file is listed in Appendix D", not files, files)
    law = (FIXTURES / "statute_640_406.txt").read_text(encoding="utf-8").replace(" ,", ",")
    unknown = [q for q in shown["quotes"] if q.strip("“”") not in law and not q.startswith("*")]
    check(f"{label}: every quotation is in the statute, word for word", len(shown["quotes"]) >= 13 and not unknown, unknown[:2])


# The drawdown sentence written again from the engine's own numbers (js/survey-drawdown.js run).
DRAWDOWN_RUN = "() => window.HubSurveyDrawdown.run(window.HubSurvey.current())"
# The engine's own list of wells: those without a drop, the home wells among them, and whether the nearest home well is one.
HOME_WELLS = r"""async () => {
  const at = new URL("drawdown/", document.baseURI).href, s = window.HubSurvey.current().scenario, run = await window.HubSurveyDrawdown.run(window.HubSurvey.current());
  const [{ loadSite }, { assess }] = await Promise.all([import(at + "engine/site.js"), import(at + "engine/assess.js")]);
  const site = await loadSite({ lat: Number(s.lat), lon: Number(s.lon) }, { radius_mi: 5, get: (path) => fetch(at + path).then((r) => r.json()) });
  const { neighbors, counts } = assess({ lat: Number(s.lat), lon: Number(s.lon), rate_gpd: run.inputs.rate_gpd, days: run.inputs.days, depth_ft: run.inputs.depth_ft, radius_mi: 5 }, site);
  const homes = neighbors.filter((n) => n.kind === "domestic").sort((a, b) => a.dist_mi - b.dist_mi), left = homes.filter((n) => !n.drop);
  return { total: counts.total, none: counts.total - counts.reached, all: homes.length, left: left.length, nearestLeft: left[0] === homes[0] };
}"""


def feet(v):
    """The engine's feet (engine/names.js feetText) in a sentence."""
    if v < 0.01:
        return "less than 0.01 foot"
    text = f"{v:.2f}" if v < 1 else f"{v:.1f}" if v < 10 else f"{round(v):,}"
    return f"{text} {'foot' if v <= 1 else 'feet'}"


def check_drawdown_row(page, label, shown):
    """Row 5 says what the engine's numbers say."""
    got, row = page.evaluate(DRAWDOWN_RUN), next(r for r in shown["rows"] if r["id"] == "drawdown")
    low, high = got["range_ft"]["low"], got["range_ft"]["high"]
    near, drop = (("" if text.startswith("less") else "about ") + text for text in (feet(got["near_ft"]), feet(got["central_ft"])))
    ground = {"ALV": "sand and gravel", "OZ": "rock", "PEN": "rock", "MIS": "rock", "STF": "rock"}.get(got["well_group"], "aquifer")
    answer = f"After 180 days of pumping, water in wells in the same {ground} would drop {near} a quarter mile away and {drop} {got['at_mi']} mile away."
    if high >= 0.01:
        answer += f" At {got['at_mi']} mile the range is {feet(low).rsplit(' ', 1)[0]} to {feet(high)}."
    homes = page.evaluate(HOME_WELLS)
    who = ("all home wells" if homes["left"] == homes["none"] else
           f"among them {'all ' + format(homes['left'], ',') if homes['left'] == homes['all'] else format(homes['left'], ',') + ' of the ' + format(homes['all'], ',')} home wells")
    check(f"{label}: the answer says how many wells and home wells have no estimate, and that the nearest one has none when it has none",
          f"No drop is worked out for {homes['none']:,} of the {homes['total']:,}, {who}" in row["facts"]
          and (" and the nearest one, " in row["facts"]) == homes["nearestLeft"], (homes, row["facts"]))
    check(f"{label}: the drawdown answer gives the engine's drop, near and at a mile, and its range", row["answer"] == answer, f"shown: {row['answer']}\n    wanted: {answer}")
    grades = ["strongest", "second strongest", "middle", "second weakest", "weakest"]
    check(f"{label}: it says what it assumes, how sure it is and whether a site test is called for",
          f"This assumes a {got['inputs']['depth_ft']:,}-foot well at this point, not a " in row["facts"]
          and f"The tool grades its own evidence here the {grades[got['rating'] - 1]} of five grades" in row["facts"]
          and ("call for a site test (a pumping test at the site)" in row["facts"]) == got["site_test_needed"], row["facts"])
    return got


def check_legible(page, label, selector, min_px, sizes):
    for width, height in sizes:
        page.set_viewport_size({"width": width, "height": height})
        page.wait_for_timeout(500)
        problems = page.evaluate(MEASURE, {"selector": selector, "minPx": min_px})
        # Cut off on purpose: page one's column heads on paper (kept for screen readers) and the map's edges.
        problems = [p for p in problems if "map--print" not in p and "clipped text in thead" not in p]
        problems += page.evaluate(LABELS, selector)
        check(f"{label} at {width} px wide: legible, no overlap, no sideways scroll", not problems, "; ".join(problems))
        wrong = page.evaluate(AXES, selector)
        check(f"{label} at {width} px wide: every axis number says what its line is", not wrong["bad"] and wrong["read"] >= 15, wrong)


# Labels of the report's own drawings (js/graphics.js) that touch each other or run out of the drawing.
LABELS = r"""(selector) => {
  const problems = [];
  for (const svg of document.querySelectorAll(`${selector} svg.hg-svg`)) {
    const frame = svg.getBoundingClientRect();
    if (!frame.width) continue;
    const boxes = [...svg.querySelectorAll("text.hg-lbl")].map((t) => ({ t: t.textContent, r: t.getBoundingClientRect() }));
    for (const { t, r } of boxes) if (r.left < frame.left - 1 || r.right > frame.right + 1 || r.top < frame.top - 1 || r.bottom > frame.bottom + 1) problems.push(`runs out of its figure: "${t}"`);
    boxes.forEach(({ t, r }, i) => { for (const o of boxes.slice(i + 1)) if (r.left < o.r.right - 1 && o.r.left < r.right - 1 && r.top < o.r.bottom - 3 && o.r.top < r.bottom - 3) problems.push(`overlap: "${t}" and "${o.t}"`); });
  }
  return problems.slice(0, 10);
}"""

# Each axis number beside the value its line stands for (data-axis-value): the words must give that value to 3 figures (so a line
# at 0.01 never reads 0.0, and 0.2 and 0.4 never both read 0).
AXES = r"""(selector) => {
  const bad = [], labels = [...document.querySelectorAll(`${selector} svg text.hg-lbl[data-axis-value], ${selector} svg text.at-gr[data-axis-value]`)];
  for (const label of labels) {
    const value = Number(label.dataset.axisValue), said = Number(label.textContent.replace(/,/g, "").replace(" ft", ""));
    if (!(Math.abs(said - value) <= 0.005 * Math.abs(value))) bad.push(`"${label.textContent}" at ${value}`);
  }
  return { read: labels.length, bad };
}"""

# The longest page one the rules can write (build spec 1.9): three points, a place of use, one well not enough, an emergency in five counties.
LONGEST = {
    "border": ("At 3 points in Vernon and Bates Counties, 12.1 to 17.5 miles inside Missouri's state line and inside the 30-mile band.",
               f"{RULE_30} The place of use entered is 41.2 miles outside Missouri. Withdrawal 2 is only 0.11 mile from the Bates County "
               "line; a land survey would settle its county. An application would mean written notice to the county commissions "
               "of Vernon and Bates Counties."),
    "river": longest_river_row(),
    # As at Winfield, the longest of 236 towns tried.
    "drawdown": ("After 180 days of pumping, water in wells in the same rock would drop about 193 feet a quarter mile away and about 129 feet 1 mile away. "
                 "At 1 mile the range is 67 to 682 feet.",
                 "This assumes a 1,353-foot well at this point, not a river intake. One well could make this amount, but the deep "
                 "water here is mapped as salty; whether pumping would draw it toward other wells is not worked out. Of 246 wells on record within 5 miles, "
                 "108 draw from the same rock, and the river or the edge of the aquifer cuts off 38 of those. At the high end, not today's levels, "
                 "nearby public pumping alone would reach the estimated pump of 1 of the 62 checked; this withdrawal adds to it and reaches 58 more; 3 are not reached. No drop is worked out "
                 "for 176 of the 246, among them 124 of the 188 home wells. The tool grades its own evidence here the second strongest of five grades, and its "
                 "rules call for a site test (a pumping test at the site) before any finding."),
    "drought": ("A drought emergency under section 44.100 is in force for Butler, Carter, Ripley, Stoddard and Wayne Counties (EO 00-00, signed Jan 1, 2027).",
                "In an emergency, the law has the department reevaluate existing export permits. The order does not name Vernon County. This point is in "
                "moderate drought (D1) on the map of Dec 22, 2026."),
}
LONGEST_QUESTION = "What if 1,000,000 gallons of surface water and groundwater a day were taken in all, at 3 points, and moved by pipeline, from June to September?"
LONGEST_AMOUNT = ("That is 694 gallons a minute, 1.55 cubic feet per second (cfs), or home use for about 10,000 people. Withdrawal 1: "
                  "38.01910, \u221294.29370. The peak rate entered is 1,200 gallons a minute. Answers and sections "
                  "2 to 6 put the whole amount at Withdrawal 1 only.")
LONGEST_MISSING = ("how low the river gets here. The gage measures too small a share of the basin to scale from, and USGS says not to use its StreamStats "
                   "estimate here.")


def check_flows_on_a_phone(page, label):
    """At 390 px every value of section 2's flow table is on the screen, in its own space under its column's name, and the table is still one for a screen reader."""
    page.set_viewport_size({"width": 390, "height": 844})
    page.wait_for_timeout(200)
    got = page.evaluate("""() => {
      const wrap = document.querySelector("#group-river .table-wrap--stacks"), rows = [...wrap.querySelectorAll("tbody tr")];
      const off = [...wrap.querySelectorAll("tbody :is(th, td)")].filter((c) => c.textContent && (() => { const b = c.getBoundingClientRect(); return b.width < 1 || b.left < 0 || b.right > innerWidth || c.scrollWidth > c.clientWidth + 1 || c.scrollHeight > c.clientHeight + 1; })());
      const last = rows.map((r) => r.lastElementChild).filter((c) => c.textContent);
      return { rows: rows.length, off: off.map((c) => c.textContent), scrolls: wrap.scrollWidth > wrap.clientWidth + 1, labels: [...new Set(last.map((c) => getComputedStyle(c, "::before").content))],
        roles: [wrap.querySelector("table"), rows[0], rows[0].firstElementChild, rows[0].lastElementChild].map((e) => e.getAttribute("role")) };
    }""")
    check(f"{label}, on a phone: no column of the flow table is off the screen, and each value has its column's name", got["rows"] > 3 and not got["off"] and not got["scrolls"]
          and len(got["labels"]) == 1 and "This amount is" in got["labels"][0] and got["roles"] == ["table", "row", "rowheader", "cell"], got)
    page.set_viewport_size({"width": 1440, "height": 900})


def check_fits(page, label):
    """Page one ends on the first Letter page. The page is laid out at the paper's width with the print styles."""
    page.set_viewport_size(PAGE_PX)
    page.emulate_media(media="print")
    page.wait_for_timeout(300)
    used = page.evaluate(PAGE_ONE_PX)
    check(f"{label}: page one fits one Letter page", used <= PAGE_PX["height"], f"{used} of {PAGE_PX['height']} px")
    print(f"     ({label}: page one takes {used} of {PAGE_PX['height']} px)")


def places(page, base, shots, recordings):
    """The full checks at the places with a recording."""
    for label in ("Jefferson City", "Vernon County", "Rolla"):
        recordings["now"] = PLACES[label][2]
        tab, result = run_survey(page, base, label)
        check_answers(label, tab, result, "tab")
        got = check_drawdown_row(page, label, tab)
        section5 = page.inner_text("#group-drawdown")
        check(f"{label}: section 5 assumes a well, then answers, then shows the one map",
              section5.index("This section assumes a well at this point") < section5.index(tab["rows"][4]["answer"]) < section5.index("Figure")
              and page.locator("#group-drawdown svg.sd-map").count() == 1 and page.locator("#group-drawdown svg.sd-profile").count() == 0, section5[:400])
        check(f"{label}: Appendix A holds what one well could make and the drop, marked draft",
              f"Drawdown (draft): {got['capacity_sentence']}" in tab["all"] and f"Drawdown (draft): {tab['rows'][4]['answer']}" in tab["all"])
        check_legible(page, f"{label}, the tab's report", "#report", 11, ((1440, 900), (1280, 800)) if label != "Jefferson City" else ((1440, 900), (1280, 800), (390, 844)))
        page.set_viewport_size({"width": 1440, "height": 900})
        if label == "Jefferson City":
            check_flows_on_a_phone(page, label)
        if label == "Rolla":    # a basin of 0.098 square mile: USGS calls the estimate's error unknown, so no answer rests on it
            b2 = page.evaluate(LOW_FLOW)["b2"]
            check("Rolla: outside the equation's range page one gives the NOAA model's flow and says the low flow is not known, no percent is given, and Appendix B2 has USGS's own note",
                  tab["rows"][1]["answer"].startswith("A NOAA model puts the flow of this stream at ") and tab["rows"][1]["answer"].endswith("How low it gets here in a dry spell is not known.") and "typically off by" not in tab["all"]
                  and b2.get("USGS's note on that value") == OUTSIDE_NOTE.strip(), (tab["rows"][1], b2))
        shot(page, shots, f"{PLACES[label][2]}_tab")
        check(f"{label}, the tab: page one's list of sections is left to the contents line under it", not page.locator(".rp-one__next").is_visible()
              and page.locator(".report-toc").is_visible())
        if label == "Vernon County":
            check("Vernon County: where the deep water is mapped as salty, page one says what was not worked out for the neighbors",
                  "mapped as salty; whether pumping would draw it toward other wells is not worked out." in tab["rows"][4]["facts"], tab["rows"][4]["facts"])
            figure = page.locator("#group-river .hg-figure--flow")
            check("Vernon County: under the flow chart, where a flow of 0 is drawn", figure.locator(".hg-note--read").is_visible()
                  and "Flows of 0 cfs are drawn on the bottom line" in figure.inner_text() and "Record low 0" in figure.text_content(), figure.inner_text()[-300:])
        paper = open_print(page, base)
        check_answers(label, paper, result, "paper")
        check_outline(label, tab, paper)
        check_nothing_lost(label, paper, result)
        shot(page, shots, f"{PLACES[label][2]}_report")
        check_fits(page, label)
        check(f"{label}, on paper: letters are spaced by their true widths, so small words don't run together",
              page.evaluate("getComputedStyle(document.querySelector('.rp-answers td')).textRendering").lower() == "geometricprecision")
        if label == "Jefferson City":   # section 2 starts on a page of its own here; without the chart a third of it stays blank
            needs = page.evaluate(RIVER_PX)
            check("Jefferson City, on paper: the flow chart follows the river strip on the same page", needs <= PAGE_PX["height"], f"{needs} of {PAGE_PX['height']} px")
        check(f"{label}, on paper: page one's last line lists the sections and appendices", page.locator(".rp-one__next").is_visible()
              and not page.locator(".report-toc").is_visible())
        check(f"{label}, on paper: page one says where the map is", "has the map. Law: parts" in page.inner_text(".rp-answers tbody tr:first-child"), page.inner_text(".rp-answers tbody tr:first-child"))
        check_legible(page, f"{label}, the printed report", "#report-root", 9, ((PAGE_PX["width"], PAGE_PX["height"]),))
        if label == "Vernon County":
            page.evaluate("""([rows, missing, amount, question]) => {
              document.querySelector(".rp-one__ask").textContent = question;
              document.querySelector(".rp-one__amount").textContent = amount;
              for (const [id, [answer, facts]] of Object.entries(rows)) for (const cell of document.querySelectorAll(`.rp-answers [data-answer="${id}"]`)) cell.innerHTML = answerHtml({ answer, facts: [facts] });
              document.querySelector(".rp-one__missing li").lastChild.textContent = ` ${missing}`;
            }""", [{**LONGEST, "drawdown": max(LONGEST["drawdown"], (paper["rows"][4]["answer"], paper["rows"][4]["facts"]), key=lambda texts: len(texts[0] + texts[1]))},
                   LONGEST_MISSING, LONGEST_AMOUNT, LONGEST_QUESTION])
            check_fits(page, "the longest case")
        page.emulate_media(media="screen")
        page.set_viewport_size({"width": 1440, "height": 900})


def creek_and_daviess(page, base, recordings):
    """A creek is never the big river it runs into; and where one well can't make the amount, the first words say so."""
    recordings["now"] = "callaway_creek"
    shown, _ = run_survey(page, base, "the Callaway County creek", drawdown=False)
    flow = next(f["properties"]["flow_cfs"] for f in json.loads((REPO / "site/data/streamgages.geojson").read_text(encoding="utf-8"))["features"] if f["properties"]["id"] == "USGS-06910450")
    row = shown["rows"][1]
    check("the creek: named as an unnamed stream, and never compared with the Missouri River", shown["title"] == "Site survey: unnamed stream near Holts Summit, Callaway County"
          and words.cfs(flow) not in row["answer"] + row["facts"] and "measures a different river and is not used" in row["facts"], (shown["title"], row))
    check("the creek: Appendix A does not claim to quote the whole law, and Appendix E sends a reader only to counts and maps that are there",
          "The parts of section 640.406 that bear on this report are quoted" in shown["all"] and "Each part of section 640.406 is quoted" not in shown["all"]
          and "counted by county in section 3; when the survey includes drawdown, section 5 maps the ones" in shown["all"])
    # The observation well here is in river sand and gravel; a well in section 5 that reaches rock is in other ground, and section 4 says so.
    said = page.evaluate("""() => { const report = window.HubSurvey.current().result;
      const line = document.querySelector('[data-block="obs-well"]'), before = line.textContent;
      fillDrawdown(document.querySelector("#report"), { ...report }, { state: "ready", well_group: "OZ", page_answer: "", page_facts: [] });
      return line.textContent.slice(before.length).trim(); }""")
    check("the creek: section 4 says when the observation well is in other ground than section 5's well",
          said == "That observation well is in other ground than the rock the well in section 5 would draw from.", said)
    check("drawdown left out: page one and section 5 say so, with how to add it", shown["rows"][4]["answer"] == "Not included in this survey."
          and shown["rows"][4]["facts"] == "To add it, include drawdown and run the survey again.", shown["rows"][4])

    recordings["now"] = None
    shown, _ = run_survey(page, base, "Daviess County")
    row = shown["rows"][4]
    check("Daviess County: the drawdown answer opens with \"One well cannot make this amount here.\"", row["answer"].startswith("One well cannot make this amount here. With the "), row)
    section5 = page.inner_text("#group-drawdown")
    check("Daviess County: no sentence gives one well's depth as the source of the drop", not re.search(r"\d-foot well|well is [\d,]+ feet deep", section5 + row["facts"] + page.evaluate("document.querySelector('[data-survey-drawdown-full]').textContent")))
    ring = page.evaluate("[...document.querySelectorAll('#group-drawdown .sd-map__labeltext.is-read')].map((t) => t.textContent)[0]")
    drop = re.search(r"water levels drop ([\d.,]+) feet", row["answer"])
    check("Daviess County: the map's 1-mile ring shows the drop the answer gives", drop and ring == f"1 mi: {drop.group(1)} ft", (ring, row["answer"]))
    check("with the river service down, the report says so and still finishes", shown["rows"][1]["answer"] == "Not known today: the USGS river service did not answer."
          and re.fullmatch(r"Site survey: (a point near .+, )?Daviess County", shown["title"]), shown["rows"][1])


def wells_add_up(page, base, recordings):
    """
    Where nearby public pumping alone reaches neighbors' pumps, every place that counts the wells gives the same split, and it
    adds up (tests/packet/survey-drawdown.test.mjs reads the sentences back at many more places).
    """
    recordings["now"] = None
    for label in ("Troy", "Columbia"):
        shown, _ = run_survey(page, base, label)
        got, facts = page.evaluate(DRAWDOWN_RUN), shown["rows"][4]["facts"]
        said = re.search(r"At the high end, not today's levels, nearby public pumping alone would reach the estimated pumps of (?:all )?([\d,]+)(?: of the ([\d,]+))? checked; this withdrawal adds to it(?: and reaches the other ([\d,]+))?\.", facts)
        b5 = page.evaluate("document.querySelector('[data-survey-drawdown-full]').textContent")
        engine = re.search(r"([\d,]+) of [\d,]+ neighboring wells .*?In (none|[\d,]+) .*?in ([\d,]+) the nearby public pumping alone", b5)
        nearby, checked, reached = [int((n or "0").replace(",", "")) for n in said.groups()] if said else (0, 0, 0)
        checked = checked or nearby
        check(f"{label}: page one's wells at the pump are the ones Appendix B5 lists, and they add up to the number checked",
              said and engine and nearby + reached == checked and [checked, reached, nearby] == [int(n.replace(",", "").replace("none", "0")) for n in engine.groups()], (facts, b5[-900:]))
        places = {"section 5": page.inner_text("#group-drawdown [data-line='which']"), "the 4(3) card": page.evaluate("[...document.querySelectorAll(\"[data-from-drawdown='neighbors']\")].map((n) => n.textContent).join(' ')")}
        missing = [where for where, text in places.items() if not said or said.group(0) not in " ".join(text.split())]
        check(f"{label}: section 5 and the 4(3) card give the same split, word for word", not missing and got["neighbors"] in places["the 4(3) card"], (missing, places))


# The river strip's own words: where the bigger river comes in, and where each name stands.
STRIP = r"""() => {
  const svg = document.querySelector("#group-river .hg-figure--profile svg"), lead = document.querySelector("#group-river .hg-figure--profile .hg-cap__what").textContent;
  const at = (words) => { const t = [...svg.querySelectorAll("text.hg-lbl")].find((n) => n.textContent === words); return t ? t.getBoundingClientRect() : null; };
  const site = svg.querySelector(".hg-water.hg-lbl");
  return { lead, words: [...svg.querySelectorAll("text.hg-lbl")].map((t) => t.textContent), creek: (at("Burlington Creek") || {}).right, here: (at("here") || {}).left, first: site && site.textContent };
}"""


# What section 2, the chart and Appendix B2 say of the low flow.
LOW_FLOW = r"""() => {
  const cells = (row) => [...row.children].map((c) => c.textContent.replace(/\s+/g, " ").trim());
  return { table: [...document.querySelectorAll("#group-river tr[data-row^='low-flow']")].map(cells), says: document.querySelector("#group-river").innerText,
    chart: [...document.querySelectorAll("#group-river .hg-figure--flow svg text.hg-lbl")].map((t) => t.textContent).filter((t) => /^Low flow/.test(t)),
    b2: Object.fromEntries([...document.querySelectorAll("#group-tables-b2 table")].filter((t) => /^The low flow at this point/.test(t.caption.textContent)).flatMap((t) => [...t.tBodies[0].rows].map(cells))),
    status: document.querySelector("#engine-status").textContent };
}"""
OFFLINE_REASON = "USGS StreamStats did not answer. It may be busy; run the survey again later."


def low_flow(page, base, recordings, asked):
    """The low flow at the point, from each source, and when a source fails."""
    file = json.loads((REPO / "site/data/gage_low_flow.json").read_text(encoding="utf-8"))["gages"]["06910450"]
    flow = file["q7_10_cfs"]
    recordings["now"] = "jefferson_city"
    asked.clear()
    shown, result = run_survey(page, base, "Jefferson City", drawdown=False)
    got = page.evaluate(LOW_FLOW)
    check("Jefferson City: page one opens with the gage's own low flow, in gallons a day and as a multiple of the amount",
          shown["rows"][1]["answer"] == f"In a dry spell that comes about 1 year in 10, the river still carries about {words.gallons(flow)} gallons a day, "
          f"{words.number(flow / (1e6 / words.GALLONS_PER_DAY_PER_CFS), 2)} times this amount.", shown["rows"][1])
    check("Jefferson City: with how and from what it was worked out, its years of record and the lowest day ever measured there",
          f"{words.cfs(flow)} cfs here, worked out from the daily flows at the USGS gage at this point, with only {file['years']} years of record, April 2015 to " in shown["rows"][1]["facts"]
          and "Dams upstream control this river's low flow, so it is used as it is." in shown["rows"][1]["facts"]
          and "The lowest day since daily records began at the gage in 2014 was " in shown["rows"][1]["facts"], shown["rows"][1]["facts"])
    check("Jefferson City: the table, the chart's line and Appendix B2 give the same value", [r[2] for r in got["table"]] == [words.cfs_exact(flow)]
          and len(got["chart"]) == 1 and words.cfs_exact(flow) in got["chart"][0] and got["b2"]["Low flow at that gage"] == f"{words.cfs_exact(flow)} cfs", got)
    check("Jefferson City: StreamStats is not asked where a gage is used", not [u for u in asked if "/streamstats/" in u], asked)
    receipt = page.evaluate("async () => { const s = window.HubSurvey.current(); return window.HubSurveyPacket.runOf ? await window.HubSurveyPacket.runOf(s) : null; }")
    kept = result["package"]["summary"]
    check("Jefferson City: the saved survey carries the value, its source and its date", kept["low_flow.cfs"] == flow and "USGS-06910450" in kept["low_flow.source"]
          and kept["low_flow.date"] == file["end"] and result["data_dates"].get("gage_low_flow.json"), {k: v for k, v in kept.items() if k.startswith("low_flow")})
    if receipt:
        check("Jefferson City: so does the run receipt", receipt["results"]["low_flow.cfs"] == flow and "results.low_flow.source" in receipt["labels"], receipt["results"])
    check("page one names the town and the county notice, and cites the law in words", shown["title"] == "Site survey: Missouri River at Jefferson City, Cole County"
          and "An application would mean written notice to the county commission of Cole County." in shown["rows"][0]["facts"] and "Law: parts 2, 3, 4(7)" in page.inner_text(".rp-answers"),
          (shown["title"], shown["rows"][0]))

    recordings["now"] = "callaway_creek"
    asked.clear()
    page.evaluate("() => { window.said = []; }")
    shown, result = run_survey(page, base, "the Callaway County creek", drawdown=False,
                               more=lambda: page.evaluate("() => { window.said = []; new MutationObserver(() => said.push(document.querySelector('#engine-status').textContent)).observe(document.querySelector('#engine-status'), { childList: true, characterData: true, subtree: true }); }"))
    got = page.evaluate(LOW_FLOW)
    check("the creek: the estimate comes from StreamStats, asked step by step as its website does", len([u for u in asked if "/streamstats/" in u]) >= 9 and result["low_flow"]["cfs"] == 0.00239, result["low_flow"])
    check("the creek: page one calls it an estimate, says how far off it can be and what it assumes", shown["rows"][1]["answer"].endswith("carries under 65,000 gallons a day, less than this amount, by a USGS estimate.")
          and "typically off by about 81%" in shown["rows"][1]["facts"] and "assumes no large dam, diversion or wastewater discharge upstream" in shown["rows"][1]["facts"], shown["rows"][1])
    check("the creek: under the equations' floor the table gives a bound, and Appendix B2 the equation's inputs", got["table"][0][2:] == ["under 0.1", "under 65,000", "more than 15 times the flow"]
          and all(words in got["b2"]["Equation for region 1, Central Lowlands (northern and western Missouri)"] for words in ("Drainage Area 2.4 square miles", "7Q10 = 0.057 x (Drainage Area)^2.379 x ")), got)
    check("the creek: Appendix E gives the steps for a gage's low flow, so it can be worked out again from Appendix B2", all(words in shown["all"] for words in (
          "lowest average of 7 days in a row", "Pearson type III", "April 1 to March 31", "(0.1 - p) / (1 - p)")), shown["all"][-3000:])
    check("the creek: while it waits, the status line says for what and how long", any("USGS StreamStats is working out the low flow" in s and "stops after 2 minutes" in s for s in page.evaluate("window.said")), page.evaluate("window.said"))
    check("the creek: StreamStats is named among the sources, with the day it was asked", "StreamStats (low-flow equations" in shown["all"] and result["package"]["summary"]["low_flow.date"] is not None)

    recordings["now"] = "callaway_creek without streamstats"
    shown, _ = run_survey(page, base, "the Callaway County creek", drawdown=False)
    check("StreamStats down: the report says so, and everything else is there", shown["rows"][1]["answer"] == "How low this stream gets is not known."
          and shown["missing"][0] == f"Not available for this point: how low the stream gets here. {OFFLINE_REASON}" and "A NOAA model, not a measurement" in shown["rows"][1]["facts"]
          and page.evaluate(LOW_FLOW)["table"][0][2] == "not available", (shown["rows"][1], shown["missing"]))

    # A service that never answers: the two minutes are made short here.
    recordings["now"] = "callaway_creek"
    shown, _ = run_survey(page, base, "the Callaway County creek", drawdown=False, more=lambda: page.evaluate("""() => {
      const real = window.setTimeout;
      window.setTimeout = (run, ms, ...more) => real(run, ms === STREAMSTATS_LIMIT_MS ? 300 : ms, ...more);
      window.liveStreamStatsLowFlow = () => new Promise(() => {});
    }"""))
    check("StreamStats never answers: the survey stops waiting and says so", "USGS StreamStats did not answer within 2 minutes." in shown["missing"][0], shown["missing"])
    page.goto("about:blank")

    recordings["now"] = "little_osage"
    shown, _ = run_survey(page, base, "Vernon County", drawdown=False)
    got = page.evaluate(LOW_FLOW)
    check("Vernon County: no value is carried from a gage that measures a third of the basin, and both reasons are given",
          shown["missing"][0] == f"Not available for this point: {LONGEST_MISSING}" and [r[2] for r in got["table"]] == ["0", "not available"]
          and got["b2"]["Not used: Little Osage River at Horton, MO"] == "The gage measures too small a share of the basin to scale from.", (shown["missing"], got))

    # Offline: this site's own files are there, and no outside service answers.
    recordings["now"] = None
    shown, _ = run_survey(page, base, "Jefferson City", drawdown=False)
    row = shown["rows"][1]
    check("offline: the survey finishes, and says what can't be known", row["answer"] == "Not known today: the USGS river service did not answer."
          and row["facts"].startswith("So this report can't say which stream is here") and "The nearest gage, Missouri River at Jefferson City, is at this point" in row["facts"]
          and re.search(r"On \w+ \d+, \d{4} it carried [\d.]+ billion gallons a day", row["facts"])
          and len(shown["rows"]) == 6, row)
    for page_file, services, names in (("index.html", ["https://api.water.noaa.gov", "https://api.water.usgs.gov", "https://api.waterdata.usgs.gov"], "the three live services"),
                                       ("report.html", [], "no outside service")):
        policy = re.search(r"connect-src ([^;\"]+)", (REPO / "site" / page_file).read_text(encoding="utf-8")).group(1).split()
        check(f"{page_file}: the security policy names {names} and nothing else", sorted(policy) == ["'self'", *services], policy)


def gages_on_springs_and_short_records(page, base, recordings, asked):
    """A spring's gage gives the low flow although the trace service never lists it; a gage with a short record is given as the reason; a lake has no model flow."""
    file = json.loads((REPO / "site/data/gage_low_flow.json").read_text(encoding="utf-8"))["gages"]["06923500"]
    recordings["now"] = "bennett_spring"
    asked.clear()
    shown, result = run_survey(page, base, "Bennett Spring", drawdown=False)
    row, got = shown["rows"][1], page.evaluate(LOW_FLOW)
    check("Bennett Spring: the gage at the spring gives the low flow, as it is", result["low_flow"]["cfs"] == file["q7_10_cfs"]
          and f"{words.cfs(file['q7_10_cfs'])} cfs here, worked out from the daily flows at the USGS gage at this point" in row["facts"]
          and got["b2"]["Low flow at that gage"] == f"{words.cfs_exact(file['q7_10_cfs'])} cfs", (row, got["b2"]))
    check("Bennett Spring: no estimate is asked for or shown, and nothing says that no gage is here", not [u for u in asked if "/streamstats/" in u]
          and not re.search(r"StreamStats estimate|[Nn]o streamgage|real low flow may be", page.inner_text(".rp-one") + page.inner_text("#group-river")), row)
    check("Bennett Spring: its daily flows are on the chart", page.locator("#group-river .hg-figure--flow svg path").count() > 3)

    # The value is worked out between a closed gage above the point and a working one below it, without the big spring that joins in between.
    recordings["now"] = "above_greer_spring"
    asked.clear()
    shown, result = run_survey(page, base, "the Eleven Point River", drawdown=False)
    row, got, low = shown["rows"][1], page.evaluate(LOW_FLOW), result["low_flow"]
    check("the Eleven Point River above Greer Spring: the spring's water is left out, and page one says so", 4 < low["cfs"] < 8 and "Greer Spring joins below this point, so its " in row["facts"]
          and "Half of such values are off by over 43%." in row["facts"] and "closed in 1976" in row["facts"] and "the real low flow may be much lower or much higher" in row["facts"], (low["cfs"], row))
    check("the Eleven Point River: the table and Appendix B2 give the same value, both gages and the spring", got["table"][-1][2] == words.cfs_exact(low["cfs"])
          and got["b2"]["Low flow at that gage"] == "4.28 cfs" and "Low flow at that second gage" in got["b2"] and "Low flow of Greer Spring" in got["b2"]
          and not [u for u in asked if "/streamstats/" in u], got)

    recordings["now"] = "joachim_gage"
    shown, _ = run_survey(page, base, "the Joachim Creek gage", drawdown=False)
    check("the Joachim Creek gage: page one gives the real reason the gage is not used", shown["rows"][1]["facts"].startswith("The gage here has under 10 years of record, so its low flow is not used.")
          and "close enough in size" not in shown["all"], shown["rows"][1])

    recordings["now"] = "lake_of_the_ozarks"
    shown, _ = run_survey(page, base, "the Lake of the Ozarks", drawdown=False)
    model = [text for text in page.evaluate("[...document.querySelectorAll('#report tr')].map((r) => r.innerText.replace(/\\s+/g, ' '))") if "NOAA model" in text or "National Water Model (NOAA), not" in text]
    check("the Lake of the Ozarks: the service's -9999 reads as not available, never as a flow", "The NOAA model's flow here is not available." in shown["rows"][1]["facts"]
          and not re.search(r"9,?999|\u221210,000|\u2212\d+(\.\d+)? billion", shown["all"]) and len(model) >= 2 and all("not available" in text for text in model), (shown["rows"][1], model))

    # A gage away from the point is used, and only the land that drains here is asked for: the status line says that.
    recordings["now"] = "callaway_creek"
    run_survey(page, base, "the Callaway County creek", drawdown=False, more=lambda: page.evaluate("""() => {
      window.said = [];
      new MutationObserver(() => said.push(document.querySelector('#engine-status').textContent)).observe(document.querySelector('#engine-status'), { childList: true, characterData: true, subtree: true });
      engine.needsEstimate = () => "land";
    }"""))
    said = page.evaluate("window.said")
    check("asked only for the land that drains to the point, the status line says so", any(s.startswith("USGS StreamStats is measuring the land that drains to this point, to scale the nearest gage's low flow.") for s in said)
          and not any("No gage can stand" in s for s in said), said)
    page.goto("about:blank")


def rivers_below_and_gages_left_out(page, base, recordings):
    """What is past the place where a creek runs into a bigger river is on that river; and a gage the trace service leaves out is used."""
    recordings["now"] = "platte_creek"
    shown, _ = run_survey(page, base, "the Platte County creek", drawdown=False)
    sentence = "4 power plants are on the Missouri River, not on Burlington Creek; the nearest is 3.7 river miles downstream."
    section = page.inner_text("#group-uses")
    check("the Platte County creek: page one says the four plants are on the Missouri River", sentence in shown["rows"][2]["facts"], shown["rows"][2])
    check("the Platte County creek: section 3 puts each plant on the Missouri River", section.count("Power plant on the Missouri River") == 4 and "Power plant on the stream" not in section and "Power plant on Burlington" not in section, section[-900:])
    strip = page.evaluate(STRIP)
    check("the Platte County creek: the strip's caption says where the creek ends and whose plants they are",
          "Burlington Creek runs into the Missouri River 1.3 river miles downstream" in strip["lead"] and sentence in strip["lead"] and "on it" not in strip["lead"], strip["lead"])
    check("the Platte County creek: the strip names the creek only on its own stretch, and the Missouri River where it comes in",
          "Missouri River" in strip["words"] and strip["creek"] and strip["creek"] < strip["here"] and "This point, river mile 0" in strip["words"], strip)
    check_legible(page, "the Platte County creek, the tab's report", "#report", 11, ((1440, 900), (390, 844)))
    page.set_viewport_size({"width": 1440, "height": 900})

    recordings["now"] = "new_madrid"
    shown, _ = run_survey(page, base, "New Madrid", drawdown=False)
    row = shown["rows"][1]
    check("New Madrid: the gage the trace service leaves out is used, with its daily flows", "at the New Madrid gage, 0.5 river mile downstream" in row["facts"]
          and "No streamgage" not in shown["all"] and page.locator("#group-river .hg-figure--flow svg path").count() > 3, row)

    # A day when the lists of gages do not load, at a place with a gage and on a creek.
    recordings["now"] = "jefferson_city without lists"
    shown, _ = run_survey(page, base, "Jefferson City", drawdown=False)
    check("when the lists of gages do not load, the hub's own file still gives Jefferson City's gage", shown["rows"][1]["answer"].startswith("In a dry spell that comes about 1 year in 10, the river still carries about ")
          and "No streamgage" not in shown["all"], shown["rows"][1])
    recordings["now"] = "callaway_creek without lists"
    shown, _ = run_survey(page, base, "the Callaway County creek", drawdown=False)
    check("when they do not load at a creek, the report says that, not that there is no gage",
          shown["rows"][1]["facts"].startswith("The list of streamgages along it did not load") and "No streamgage" not in shown["all"], shown["rows"][1])


# The survey map's key beside the map itself: for each kind, how many the key counts and how many symbols stand inside the picture.
ON_MAP = r"""([selector, key, points]) => {
  const box = document.querySelector(selector).getBoundingClientRect(), names = Object.entries(LAYER_NAMES);
  const markers = [...document.querySelectorAll(`${selector} .map-symbol`)], out = {};
  markers.forEach((m, i) => { const r = m.getBoundingClientRect(), x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2, layer = points[i].layer;
    out[layer] = (out[layer] || 0) + (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom ? 1 : 0); });
  const counted = {};
  for (const row of document.querySelectorAll(`${key} tbody tr`)) {
    const layer = names.find(([, name]) => name === row.querySelector(".hub-keytable__name").textContent), n = row.querySelector("td.num");
    if (layer && n) counted[layer[0]] = Number(n.textContent);
  }
  return { drawn: markers.length, inPicture: Object.fromEntries(Object.entries(out).filter(([, n]) => n)), counted };
}"""


def check_map_key(page, label, result, selector, key):
    """The key's "On the map" numbers are what the picture shows."""
    got = page.evaluate(ON_MAP, [selector, key, result["map"]["points"]])
    check(f"{label}: the key counts the symbols the map shows", got["drawn"] == len(result["map"]["points"]) and got["inPicture"] == got["counted"], got)


def side_channel_far_stream_and_map(page, base, recordings):
    """A side channel is its river; a stream miles away is said to be; and Figure 1 says what was found and what it shows."""
    recordings["now"] = "castor_gage"
    shown, result = run_survey(page, base, "the Castor River gage", drawdown=False)
    row = shown["rows"][1]
    check("the Castor River gage, on a side channel: the gage at the point measures this river", shown["title"] == "Site survey: Castor River at Zalma, Bollinger County"
          and row["answer"].startswith("In a dry spell that comes about 1 year in 10, the river still carries about ")
          and not re.search(r"different river|No streamgage|runs into", page.inner_text(".rp-one") + page.inner_text("#group-river")), (shown["title"], row))
    check("the Castor River gage: Figure 1 and the strip say that only the river below the side channel was followed",
          "around the point and 30 river miles down. It found" in page.inner_text("#map-caption") and "This point is on a side channel, so the strip follows the river below it only."
          in page.evaluate(STRIP)["lead"], page.evaluate(STRIP)["lead"])

    recordings["now"] = "new_madrid_gage"
    shown, result = run_survey(page, base, "the New Madrid gage")
    row, caption = shown["rows"][1], page.inner_text("#map-caption")
    check("the New Madrid gage: the report says the Little River is 5.2 miles away, and names the gage beside the point", row["answer"] == "How low the Little River gets is not known."
          and row["facts"].startswith("Water here drains to the Little River, 5.2 miles away.")
          and "The Mississippi River at New Madrid gage is at this point and measures a different river, so it is not used" in row["facts"], row)
    strip = page.evaluate(STRIP)
    check("the New Madrid gage: the strip says so too, and marks the nearest place on the river", strip["lead"].startswith("Water here drains to the Little River, 5.2 miles away.")
          and "Nearest place to this point, river mile 0" in strip["words"] and "here" not in strip["words"], strip)
    check("the New Madrid gage: Figure 1 counts the gage that Appendix B6 lists", "It found 1 streamgage and 1 dam." in caption, caption)
    check("the New Madrid gage: the observation well is said to be miles away, not found", re.search(r"The nearest (recently measured )?observation well is \d+\.\d miles away\.", caption), caption)
    check_map_key(page, "the New Madrid gage, the tab", result, "#map", "#survey-key")
    check_legible(page, "the New Madrid gage, the tab's report", "#report", 11, ((1440, 900),))
    open_print(page, base)
    check_map_key(page, "the New Madrid gage, on paper", result, "#report-map", "#report-key")
    check_fits(page, "the New Madrid gage")
    page.emulate_media(media="screen")
    page.set_viewport_size({"width": 1440, "height": 900})

    recordings["now"] = "little_osage"
    _, result = run_survey(page, base, "Vernon County", drawdown=False)
    caption = page.inner_text("#map-caption")
    check("Vernon County: Figure 1's caption keeps the well 6.4 miles away out of what was found", re.search(r"It found 1 streamgage and \d+ dams?\. The nearest observation well is \d+\.\d miles away\.", caption), caption)
    check_map_key(page, "Vernon County, the tab", result, "#map", "#survey-key")
    # With no river to draw, the map shows little more than the search circle, and the wells are outside it.
    recordings["now"] = None
    _, result = run_survey(page, base, "the Castor River gage", drawdown=False)
    caption = page.inner_text("#map-caption")
    check("with the river service down: no well is counted on a map that shows none", "Observation well" not in page.inner_text("#survey-key")
          and "observation well is 6.9 miles away." in caption, (caption, page.inner_text("#survey-key")[-200:]))
    check_map_key(page, "with the river service down", result, "#map", "#survey-key")


# A crowded strip, drawn at one width: its words, one label to a line (a label's halo copy left out).
CROWDED = r"""([block, width]) => {
  const box = document.createElement("div");
  box.style.width = `${width}px`;
  document.body.append(box);
  box.append(HubGraphics.riverProfile(block));
  box.querySelector(".hg-plot").__hgFigure.render(width);
  const svg = box.querySelector("svg"), frame = svg.getBoundingClientRect(), labels = [...svg.querySelectorAll("text.hg-lbl")];
  const out = labels.filter((t) => { const r = t.getBoundingClientRect(); return r.left < frame.left - 1 || r.right > frame.right + 1 || r.bottom > frame.bottom + 1; }).map((t) => t.textContent);
  const words = labels.map((t) => t.textContent);
  box.remove();
  return { words, out };
}"""


def crowded_strips(page, base):
    """Every symbol on a crowded river strip can be told: by its name, its number, its group's miles or the line under the ruler."""
    page.goto("about:blank")
    page.goto(base + "index.html#/survey")
    page.wait_for_function("() => window.HubGraphics && document.fonts.status === 'loaded'")   # a function: the page's CSP refuses words read again at each look
    for place, block in json.loads((FIXTURES / "crowded_strips.json").read_text(encoding="utf-8")).items():
        for width in (1040, 701, 360):
            got = page.evaluate(CROWDED, [block, width])
            said = " ".join(got["words"])
            silent = [item["label"] for no, item in enumerate(block["items"], start=1) if item["kind"] != "site" and item["label"] not in said
                      and str(no) not in got["words"] and f"{abs(item['river_mi']):.1f}" not in said]
            check(f"{place}, {width} px wide: every symbol on the river strip has a name or a number", not silent and not got["out"], (silent, got["out"], got["words"]))


# A figure drawn from made-up data, at one width: its words, its caption, its key and whether a label runs out of it.
DRAWN = r"""([name, block, width]) => {
  const box = document.createElement("div");
  box.style.width = `${width}px`;
  document.body.append(box);
  box.append(HubGraphics[name](block));
  box.querySelector(".hg-plot").__hgFigure.render(width);
  const svg = box.querySelector("svg.hg-svg"), frame = svg.getBoundingClientRect(), labels = [...svg.querySelectorAll("text.hg-lbl")];
  const line = svg.querySelector(".hg-amount"), flow = [...svg.querySelectorAll("path")].map((p) => p.getAttribute("d")).find((d) => (d.match(/L/g) || []).length > 5 && /^M/.test(d));
  const at = (n) => Number(line.getAttribute(n));
  const out = { words: labels.map((t) => t.textContent), caption: box.querySelector("figcaption").textContent, key: box.querySelector(".hg-key").textContent,
    off: labels.filter((t) => { const r = t.getBoundingClientRect(); return r.left < frame.left - 1 || r.right > frame.right + 1; }).map((t) => t.textContent),
    line: line && { from: at("x1"), to: at("x2"), level: at("y1") === at("y2"), below: [...flow.matchAll(/[ML]([\d.]+) ([\d.]+)/g)].filter((m) => Number(m[2]) > at("y1")).length,
      reaches: [...flow.matchAll(/[ML]([\d.]+) /g)].every((m) => Number(m[1]) >= at("x1") - 0.2 && Number(m[1]) <= at("x2") + 0.2) } };
  box.remove();
  return out;
}"""
# The wells near Jefferson City by distance, as the survey counted them on January 1, 2027.
FEW_NEAR_MANY_FAR = {"as_of": "2026-12-20", "source": "a made-up source", "bands": [
    {"from_mi": 0, "to_mi": 1, "counts": {"domestic": 8, "high_yield": 3, "multi_family": 1}}, {"from_mi": 1, "to_mi": 2, "counts": {"domestic": 4, "high_yield": 6, "multi_family": 0}},
    {"from_mi": 2, "to_mi": 5, "counts": {"domestic": 260, "high_yield": 22, "multi_family": 1}}, {"from_mi": 5, "to_mi": 10, "counts": {"domestic": 1252, "high_yield": 8, "multi_family": 2}}]}


def drawings(page, base):
    """The report's drawings, drawn here from made-up data."""
    page.goto("about:blank")
    page.goto(base + "index.html#/survey")
    page.wait_for_function("() => window.HubGraphics && document.fonts.status === 'loaded'")   # a function: the page's CSP refuses words read again at each look
    flows = [9, 6, 3, 1.2, 0.9, 1.4, 2.5, 8, 20, 1.1, 5, 40]
    block = {"gage_label": "Made-up River at Town, MO", "gage_town": "Town", "as_of": "2026-06-12", "source": "a made-up source", "monthly": {"6": {"p10": 2, "p25": 4, "p50": 8, "p75": 20, "p90": 100}},
             "series": [{"date": f"2026-06-{i + 1:02d}", "cfs": v} for i, v in enumerate(flows)], "record_low_cfs": 0.02, "record_low_date": "1988-08-01", "low_flow_cfs": 0.5}
    for amount, scale in ((1.55, "logarithmic"), (1.55, "linear")):
        these = {**block, "amount_cfs": amount, **({"series": [{**p, "cfs": min(p["cfs"], 10)} for p in block["series"]], "monthly": {}} if scale == "linear" else {})}
        for width in (1040, 701, 360):
            got = page.evaluate(DRAWN, ["flowContext", these, width])
            below = sum(v < amount for v in flows)
            line = got["line"] or {}
            check(f"flow chart, {scale} scale, {width} px wide: a line at the amount crosses the chart, and {below} days are drawn below it, as its caption says",
                  line.get("level") and line["reaches"] and line["below"] == below == 4 and f"ran below this amount on {below} of the {len(flows)} days shown" in got["caption"]
                  and any(scale in w for w in got["words"]) | (width == 360) and not got["off"], got)
            check(f"flow chart, {scale} scale, {width} px wide: the key names the amount and claims no scale for it", "This amount: 1.55 cfs" in got["key"] and "to scale" not in got["key"], got["key"])
    for width in (1040, 701, 360):
        got = page.evaluate(DRAWN, ["wellsByBand", FEW_NEAR_MANY_FAR, width])
        check(f"wells by distance, {width} px wide: bars too short for their numbers have them in words", "12 wells: 8 home, 3 high-yield, 1 shared" in got["words"] and "10 wells: 4 home, 6 high-yield" in got["words"]
              and "283 wells" in got["words"] and "1,262 wells" in got["words"] and not got["off"], got)
        check(f"wells by distance, {width} px wide: the caption says the outer bands cover more land", got["caption"].count("The outer bands cover much more land.") == 1, got["caption"])
    one_kind = {**FEW_NEAR_MANY_FAR, "bands": [{"from_mi": 0, "to_mi": 1, "counts": {"domestic": 0}}, {"from_mi": 1, "to_mi": 2, "counts": {"domestic": 2}}, {"from_mi": 2, "to_mi": 5, "counts": {"domestic": 1}}, {"from_mi": 5, "to_mi": 10, "counts": {"domestic": 900}}]}
    got = page.evaluate(DRAWN, ["wellsByBand", one_kind, 1040])
    check("wells by distance: no well, one well and wells of one kind read right", all(w in got["words"] for w in ("0 wells", "2 wells: all home", "1 well: home")), got["words"])
    none = {**one_kind, "bands": [{**band, "counts": {"domestic": 0}} for band in one_kind["bands"]]}
    got = page.evaluate(DRAWN, ["wellsByBand", none, 1040])
    check("wells by distance: with no well on record the caption says only that", "0 wells are on record within 10 miles. Data of" in got["caption"] and got["words"].count("0 wells") == 4, got)
    for away, said in ((0.1, "0.1 mile"), (0.98, "1.0 mile"), (2.36, "2.4 miles"), (0.02, "under 0.1 mile")):
        ruler = {"as_of": "2026-06-12", "source": "a made-up source", "band_miles": 30, "points": [{"label": "Withdrawal 1", "role": "withdrawal", "lat": 36.58, "lon": -89.53, "miles_to_line": away, "inside_missouri": True}]}
        caption = page.evaluate(DRAWN, ["borderRuler", ruler, 701])["caption"]
        check(f"the distance ruler's caption says \"{said}\"", f" is {said} inside the state line." in caption and words.miles(away) == said, caption)
    table = {"id": "flow_months", "caption": "Usual flow by month", "columns": [{"key": k, "label": k} for k in ("gage", "period", "month", "p10_cfs")],
             "rows": [{"gage": "Made-up River at Town, MO", "period": "Whole record (1988-2026)", "month": m, "p10_cfs": 5} for m in ("January", "February")]}
    months = lambda: page.evaluate("(table) => { const t = monthsSideBySide(table); return [t.caption, t.columns.map((c) => c.label), t.rows.length]; }", table)  # noqa: E731
    got, named = months(), "Usual flow by month: Made-up River at Town, MO, whole record (1988-2026)"
    check("flow by month at one gage: its name and its period stand once, in the caption, and each row opens with its month", got == [named, ["month", "p10_cfs"], 2], got)
    table["rows"] += [{**r, "gage": "Made-up River near Ford, MO", "period": "Whole record (2001-2026)", "p10_cfs": 7} for r in table["rows"]]
    got = months()
    check("flow by month at two gages: side by side, each period once in the caption", got == [f"{named}; and Made-up River near Ford, MO, whole record (2001-2026)", ["Month", "Town: p10_cfs", "Ford: p10_cfs"], 2], got)
    ui_check.accept_agreement(page)
    page.fill("#lat", "38.58711")
    page.fill("#lon", "-92.17864")
    loose = []
    for width in (*range(1440, 1100, -20), 390):
        page.set_viewport_size({"width": width, "height": 900})
        page.wait_for_timeout(60)
        loose += page.evaluate("""() => { const out = [], walk = document.createTreeWalker(document.querySelector("#scenario-sentence"), NodeFilter.SHOW_TEXT);
          for (let n = walk.nextNode(); n; n = walk.nextNode()) if (n.textContent.trimStart().startsWith(",")) {
            const comma = document.createRange(), at = n.textContent.indexOf(","); comma.setStart(n, at); comma.setEnd(n, at + 1);
            const before = n.previousSibling || n.parentNode.previousSibling, c = comma.getBoundingClientRect(), b = [...before.getClientRects()].pop();
            if (c.top > b.bottom - 2 || c.left < b.right - 2) out.push([innerWidth, before.textContent || before.id]); }
          return out; }""")
    page.set_viewport_size({"width": 1440, "height": 900})
    check("the scenario sentence: at every width a comma stays on the line of the word or blank before it", not loose, loose)
    table["rows"] = [{**r, "gage": "Made-up River at Town, MO"} for r in table["rows"]]
    got = months()
    check("flow by month at one gage with two periods: each row says which", got == ["Usual flow by month: Made-up River at Town, MO", ["month", "period", "p10_cfs"], 4], got)


# The point's ring and the symbols over or under it, and the scale bar beside the map's credit.
RING = r"""(selector) => {
  const map = document.querySelector(selector), pane = map.querySelector(".leaflet-survey-site-pane") , ring = pane && pane.querySelector("path");
  if (!ring) return { missing: [...map.querySelectorAll(".leaflet-pane")].map((p) => p.className) };
  const box = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 }; };
  const r = box(ring), gages = [...map.querySelectorAll(".leaflet-marker-pane .map-symbol")].map((el) => box(el.querySelector("svg"))).filter((g) => Math.hypot(g.x - r.x, g.y - r.y) < 3);
  const scale = box(map.querySelector(".at-scalebar svg")), credit = box(map.querySelector(".leaflet-control-attribution"));
  return { above: Number(getComputedStyle(pane).zIndex) > Number(getComputedStyle(map.querySelector(".leaflet-marker-pane")).zIndex), hollow: ring.getAttribute("fill"),
    gages: gages.length, round: gages.every((g) => r.left < g.left && r.right > g.right && r.top < g.top && r.bottom > g.bottom), at: [r.x, r.y],
    under: scale.right > credit.left && scale.bottom > credit.top, scale, credit };
}"""


def ring_and_scale(page, base, recordings):
    """Figure 1 at Jefferson City, where a gage stands at the point, on the tab, on a phone and on the printable report."""
    recordings["now"] = "jefferson_city"
    run_survey(page, base, "Jefferson City", drawdown=False)
    for where, selector, size in (("the tab", "#map", (1440, 900)), ("a phone", "#map", (390, 844)), ("the printable report", "#report-map", (1280, 800)), ("the printable report on a phone", "#report-map", (390, 844))):
        page.set_viewport_size({"width": size[0], "height": size[1]})
        if where == "the printable report":
            open_print(page, base)
        page.locator(selector).scroll_into_view_if_needed()
        page.wait_for_timeout(600)
        # The whole credit, as on the site: this test's server cannot send the base map, which brings most of it.
        page.evaluate("(selector) => { const credit = document.querySelector(`${selector} .leaflet-control-attribution`); if (!credit.textContent.includes('OpenStreetMap')) credit.append(' | Protomaps \u00a9 OpenStreetMap'); }", selector)
        page.wait_for_timeout(300)
        got = page.evaluate(RING, selector)
        check(f"Figure 1, {where}: the point's ring is above and round the gage at the point", got.get("above") and got["hollow"] == "none" and got["gages"] == 1 and got["round"], got)
        check(f"Figure 1, {where}: the scale is not under the map's credit", got.get("under") is False, got)
        if where == "the tab":
            page.mouse.click(*got["at"])
            page.wait_for_timeout(400)
            opened = page.evaluate("() => [...document.querySelectorAll('#map .leaflet-popup-content')].map((c) => c.textContent)")
            check("Figure 1: a click inside the ring opens the gage", len(opened) == 1 and opened[0].startswith("Missouri River at Jefferson City") and "Streamgage" in opened[0], opened)
            page.keyboard.press("Escape")
    page.set_viewport_size({"width": 1440, "height": 900})


def printed_pages(page):
    """
    The page printed to Letter: each page's lines of text, top to bottom, then the same for the law cards' left column alone
    (2.2 inches, where a card's number and title are). None, None where pdftotext is not installed.
    """
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "report.pdf"
        page.evaluate("() => HubGraphics.layoutForPrint()")   # as the print button does
        page.pdf(path=str(path), format="Letter", prefer_css_page_size=True)
        if not shutil.which("pdftotext"):
            return None, None
        texts = [subprocess.run(["pdftotext", "-layout", *part, str(path), "-"], capture_output=True, text=True, check=True).stdout for part in ([], ["-x", "0", "-y", "0", "-W", "158", "-H", "792"])]
    return [[[line for line in (" ".join(line.split()) for line in page_text.split("\n")) if line] for page_text in text.split("\f")] for text in texts]


def paper_breaks(page, base, recordings):
    """Where the printed report's pages end, at three places whose reports end their pages at different lines."""
    for label in ("Jefferson City", "Vernon County", "Daviess County"):
        recordings["now"] = PLACES[label][2]
        run_survey(page, base, label)
        open_print(page, base)
        page.emulate_media(media="print")
        lists = page.evaluate("""() => [...document.querySelectorAll(".print-page .table-wrap")].filter((w) => w.getClientRects().length).map((w) => { const t = w.querySelector("table"), s = getComputedStyle(w);
          const last = t.querySelector("tbody tr:last-child > *"); return { caption: t.caption.textContent, columns: s.columnCount, box: getComputedStyle(t).borderLeftWidth, rule: getComputedStyle(last).borderBottomWidth, inDrought: Boolean(w.closest(".report-group--drought")) }; })""")
        split = [t for t in lists if t["columns"] != "auto"]
        check(f"{label}, on paper: a list in two columns has no box, and a rule under its last row", split and all(t["box"] == "0px" and t["rule"] != "0px" for t in split), split)
        check(f"{label}, on paper: the drought section's tables stay in one column", any(t["inDrought"] for t in lists) and not any(t["inDrought"] for t in split), split)
        page.emulate_media(media="null")   # the PDF is made with the print styles only when no medium is set
        pages, left = printed_pages(page)
        if pages is None:
            print("     (pdftotext is not installed: where the printed pages end is not checked)")
            continue
        # What may not be the last words of a page: a heading, a law card's number, a table's head, the drawdown notice.
        titles = [*(f"{no}. {t}" for no, t in SECTIONS), *(f"Appendix {no}. {t}" for no, t in APPENDICES), *page.locator(".report-part__title, .report-group h4, .report-group h5").all_inner_texts()]
        heads = {"".join(t.split()).lower() for t in titles} - {""}
        bad = []
        for number, lines in enumerate(pages, start=1):
            end = ([""] + [line for line in lines if not re.match(r"Page \d+ of \d+$", line)])[-1]
            said = end.lower().replace(" ", "")
            if re.sub("draft$", "", said) in heads or said in heads or re.match("sourcepublisherdataof|sourcesusedinthisreport", said) or said.endswith("nottobeusedforanypurposeyet."):
                bad.append((number, end))
        check(f"{label}, on paper: no page ends with a heading, a table's head or the drawdown notice", not bad, bad)
        short = [(number, lines[2:]) for number, lines in enumerate(pages[:-1], start=1) if 2 < len(lines) < 6]   # the first two: the running head and the notice
        check(f"{label}, on paper: no page holds only a line or two", not short, short)
        # (pdftotext sets a space inside some words, so the words are compared without spaces)
        cards = ["".join(t.split()) for t in page.locator(".hg-entry__title").all_inner_texts()]
        apart = [card for card in cards if not any(card in "".join(lines).replace(" ", "") for lines in left)]
        check(f"{label}, on paper: each law card's number and title are on one page", len(cards) > 10 and not apart, apart)


APPENDIX_LINK = r"""(id) => {
  const target = document.getElementById(id), heading = document.getElementById(`${id}-h`), r = heading.getBoundingClientRect();
  const top = document.elementFromPoint(r.left + 5, (r.top + r.bottom) / 2);
  return { seen: r.top > -1 && r.bottom <= innerHeight && Boolean(top) && (heading.contains(top) || top.contains(heading)), y: Math.round(r.top), focus: target.contains(document.activeElement) && document.activeElement !== document.body };
}"""


def appendix_links(page, base, recordings):
    """The links at the foot of sections 1 to 5 open the folded Appendix B and move the page to its part, by mouse and by keyboard."""
    recordings["now"] = "jefferson_city"
    run_survey(page, base, "Jefferson City", drawdown=False)
    for width, height in ((1280, 800), (1440, 900)):
        page.set_viewport_size({"width": width, "height": height})
        wrong = []
        for no in range(1, 6):
            for act in ("click", "Enter"):
                page.evaluate("() => { for (const d of document.querySelectorAll('#report details')) d.open = false; window.scrollTo(0, 0); }")
                link = page.locator(f'#report .report-more a[href="#group-tables-b{no}"]')
                link.scroll_into_view_if_needed()
                if act == "click":
                    link.click()
                else:
                    link.focus()
                    page.keyboard.press("Enter")
                page.wait_for_timeout(150)
                got = page.evaluate(APPENDIX_LINK, f"group-tables-b{no}")
                if not (got["seen"] and got["focus"]):
                    wrong.append((f"B{no}", act, got))
        check(f"{width}x{height}: each \"Every table\" link opens Appendix B, brings its heading into view and moves focus there", not wrong, wrong)
    page.set_viewport_size({"width": 1440, "height": 900})


def several_points(page, base, recordings):
    """With two withdrawal points, page one and sections 2 to 4 say they are about the first; both counties get notice."""
    recordings["now"] = "little_osage"
    def add_point():
        page.click("#edit-scenario")
        words = page.inner_text("#scenario-more")
        check("the form and the report use the same words: place of use, how it would be moved", "Place of use" in words and "How it would be moved" in words
              and not re.search(r"\bend use\b|\btransport\b", words, re.I), words[:600])
        check("the form says the amount is for all the points together", "The amount is for all the points together" in page.inner_text("#more-help"), page.inner_text("#more-help"))
        page.click("#add-point")
        page.fill("#extra-0-lat", "36.6")
        page.fill("#extra-0-lon", "-90.0")
    shown, _ = run_survey(page, base, "Vernon County", drawdown=False, more=add_point)
    amount = page.inner_text(".rp-one__amount")
    key = page.inner_text("#survey-key")
    check("two points: the map's key names the second point, and doesn't read as a count", re.search(r"^Withdrawal 2$", key, re.M) and "Other withdrawal points" not in key, key[:300])
    check("two points: page one says the amount is the total, and where the comparisons put it", "were taken in all, at 2 points, " in page.inner_text(".rp-one")
          and "put the whole amount at Withdrawal 1" in amount, amount)
    check("two points: page one says which answers are about Withdrawal 1", "Withdrawal 1: 38.01910" in amount
          and amount.endswith("Answers and sections 2 to 6 put the whole amount at Withdrawal 1 only."), amount)
    heads = [page.inner_text(f"#group-{part} .report-group__what") for part in ("river", "uses", "groundwater")]
    check("two points: sections 2 to 4 say so too", all(h.endswith("Withdrawal 1 only.") for h in heads), heads)
    check("section 1, whose title is its question, does not ask it again", page.locator("#group-border .report-group__what").count() == 0)
    glance = page.locator(".glance a").all_inner_texts()
    check("two points: \"Facts at a glance\" marks the answers that are about Withdrawal 1", [g.endswith("(Withdrawal 1)") for g in glance] == [False] + [True] * 5, glance)
    check("two points: notice goes to both counties", "of each county where the water is, here Vernon and Dunklin Counties." in page.inner_text("#group-border"))
    page.evaluate("sessionStorage.clear()")   # the next survey starts from one point again


def no_amount_and_links(page, base, recordings):
    """No amount entered; then folding, links and addresses."""
    recordings["now"] = "jefferson_city"
    shown, _ = run_survey(page, base, "Jefferson City", amount="", drawdown=False)
    check("no amount: the question changes and nothing is compared", shown["ask"] == "What does the public record show at this place?"
          and "This amount is" not in shown["all"], shown["ask"])
    # The form refuses drawdown without an amount (test_v12_form.py), but a survey kept from before may have it.
    page.evaluate("""() => { const kept = JSON.parse(sessionStorage.getItem("wdh-last-report")); kept.entered.drawdown.enabled = true;
      sessionStorage.setItem("wdh-last-report", JSON.stringify(kept)); }""")
    page.goto("about:blank")
    page.goto(base + "index.html#/survey")
    page.wait_for_function(READY, timeout=SURVEY_MS)
    row = page.evaluate(READ)["rows"][4]
    check("no amount, in a survey kept from before: the drawdown answer says why there is none", row["answer"] == "Not worked out: no amount was entered.", row)
    run_survey(page, base, "Jefferson City")
    page.click('#group-river .report-more a[href="#group-tables-b2"]')
    check("a link into a folded appendix opens it", page.evaluate("document.querySelector('#group-tables').open") and page.locator("#group-tables-b2-h").is_visible())
    check("the other appendices stay folded", page.evaluate("[...document.querySelectorAll('#report details.report-appendix')].filter((d) => d.open).length") == 1)
    address = page.evaluate("window.HubSurvey.current().address")
    check("the survey's own address opens the drawdown section by name", address == "#/survey?lat=38.58711&lon=-92.17864&gpd=1000000&radius=2&trace=30&drawdown=yes&days=180&section=drawdown", address)
    for section in ("drawdown", "7.4"):
        page.goto("about:blank")
        page.goto(f"{base}index.html#/survey?lat=38.58711&lon=-92.17864&section={section}")
        page.wait_for_function(READY, timeout=120000)
        page.wait_for_timeout(500)
        focus = page.evaluate("document.activeElement && document.activeElement.id")
        check(f"an address with section={section} opens at section 5", focus == "group-drawdown-h", focus)


def order_to_check(page, base, shots, recordings):
    """
    An order in force that also covers counties entering drought later: named, with its link, where it does not name the
    county, and with the day it ended when it has ended since the list was checked.
    """
    recordings["now"] = None
    orders = json.loads((REPO / "site/data/drought_declarations.json").read_text(encoding="utf-8"))
    orders["as_of"] = orders["metadata"]["data_date"] = "2025-11-18"
    order = next(o for o in orders["declarations"] if o["id"] == "EO 25-29")
    address = "**/data/drought_declarations.json*"
    page.context.route(address, lambda route: route.fulfill(content_type="application/json", body=json.dumps(orders)))
    for status, covers in (("in force", "EO 25-29 also covers counties that later enter"),
                           ("expired", "EO 25-29, which ended Dec 1, 2025, also covered counties that later entered")):
        order["status"] = status
        said = f"{covers} moderate drought or worse. It does not name Macon County; check the order."
        for where, shown in ((f"tab, order {status}", run_survey(page, base, "Macon County", drawdown=False)[0]),
                             (f"printed report, order {status}", open_print(page, base))):
            check(f"{where}: page one and the orders section say to check EO 25-29 for Macon County", shown["all"].count(said) >= 2, shown["rows"][5])
            links = page.locator("[id$=section-declarations] .section-summary a").evaluate_all("(all) => all.map((a) => [a.textContent, a.getAttribute('href')])")
            check(f"{where}: the order is linked", links == [["Read EO 25-29", order["url"]]], links)
            if shots:
                page.locator("[id$=section-declarations]").scroll_into_view_if_needed()
                page.screenshot(path=str(Path(shots) / f"order_to_check_{where.split()[0].strip(',')}_{status.replace(' ', '_')}.png"))
    page.context.unroute(address)
    # The published orders: an end date that a later order moved takes no width from the words on what the order covers.
    run_survey(page, base, "Jefferson City", drawdown=False)
    for where in ("tab", "printed report"):
        if where == "printed report":
            open_print(page, base)
        table = page.locator("table[id$=declarations_recent]")
        wide = table.evaluate("(t) => Object.fromEntries([...t.tHead.rows[0].cells].map((c) => [c.textContent, c.offsetWidth]))")
        ends = table.evaluate("(t) => [...t.tBodies[0].rows].map((r) => r.cells[2].innerText.trim())")
        broken = [e for e in ends if not re.fullmatch(r"\S+(;\nextended to\n\S+\nby EO \S+)?", e)]   # no date is cut at its hyphen
        ends = [" ".join(e.split()) for e in ends]
        check(f"{where}: the drought orders' end dates are in one style and their column is narrow",
              "2026-04-01; extended to 2026-09-01 by EO 26-09" in ends and all(re.match(r"\d{4}-\d\d-\d\d(;|$)", e) for e in ends)
              and not broken and wide["Ends"] <= 1.2 * wide["Signed"] and wide["What the order's area covers"] >= 3 * wide["Ends"], [wide, ends, broken, table.evaluate("(t) => t.offsetHeight")])
        print("   ", wide, table.evaluate("(t) => t.offsetHeight"))
        if shots:
            table.screenshot(path=str(Path(shots) / f"orders_{where.split()[0]}.png"))


def run_survey_for_print(page, base, recordings):
    """A survey for the print button to wait for."""
    recordings["now"] = "jefferson_city"
    run_survey(page, base, "Jefferson City")


def print_button(page, base):
    """The print button waits for page one's drawdown answer."""
    page.goto(base + "report.html")
    early = page.evaluate("({ off: document.querySelector('#print').disabled, words: document.querySelector('#print-wait').textContent })")
    ui_check.accept_agreement(page)
    page.wait_for_function(READY, timeout=120000)
    page.wait_for_timeout(200)
    late = page.evaluate("({ off: document.querySelector('#print').disabled, words: document.querySelector('#print-wait').textContent })")
    check("the print button waits while the drawdown is worked out, then works", early == {"off": True, "words": "Working out the drawdown..."} and late == {"off": False, "words": ""}, (early, late))
    page.emulate_media(media="print")
    heads = page.evaluate("[...document.querySelectorAll('.rp-frame > thead p')].filter((n) => n.getClientRects().length).map((n) => n.textContent)")
    wanted = page.evaluate("[HubDraft.SITE, HubDraft.DRAWDOWN]")
    check("on paper both draft sentences, word for word, head every page (the head row, which browsers repeat), and the site's is not said twice on page one",
          heads == wanted and page.locator("#report-site-draft").is_hidden(), heads)
    page.emulate_media(media="screen")
    check("on screen the site's sentence stands once, under the masthead", page.locator("#report-site-draft").is_visible() and page.locator(".rp-page-draft").is_hidden())


def from_the_version_before(page, base, recordings):
    """A run receipt and a saved survey made by version 1.1 still open, in today's words."""
    recordings["now"] = "jefferson_city"
    old = {"kind": "survey", "title": "Missouri River, Cole County", "made": "2026-12-30T22:15:00Z", "engine_version": "2.0.0 (2026-12-22)", "values_version": None,
           "inputs": {"lat": 38.58711, "lon": -92.17864, "gpd": 1000000, "radius_mi": 2, "trace_mi": 30, "source_type": "not stated", "transport": "not stated",
                      "drawdown": {"enabled": True, "depth_ft": None, "days": 180, "days_basis": "default"}},
           "results": {"river.name": "Missouri River", "section_7_4": {"central_ft": 0.00225, "worst_ft": 0.00281}},
           "labels": {"results.section_7_4.central_ft": "Section 7.4: central value, drop at the reading distance (feet)", "inputs.drawdown.enabled": "Section 7.4, drawdown, included"},
           "data_dates": {"streamgages.geojson": "2026-12-29"}, "sources": []}
    page.goto(base + "index.html#/survey")
    link = page.evaluate("async (run) => (await import(new URL('packet/receipt.js', document.baseURI).href)).makeReceipt(run)", old)
    page.evaluate("sessionStorage.clear()")
    page.goto("about:blank")
    page.goto(link)
    page.wait_for_selector("#survey-run button.button--primary", timeout=60000)
    panel = page.inner_text("#survey-run")
    check("a receipt from the version before opens, in today's words", "Reopened from a run receipt" in panel and "Drawdown: central value" in panel and "7.4" not in panel, panel[:500])
    check("its drops too small to measure say so", panel.count("less than 0.01") == 2 and "0.00225" not in panel, panel[:900])

    package = {"kind": "mo-water-data-hub-survey", "version": 1, "saved": "2026-12-30T22:15:00Z", "app_version": "test", "engine_version": "2.0.0 (2026-12-22)",
               "scenario": old["inputs"], "data_dates": old["data_dates"], "summary": {"river.name": "Missouri River", "flow.today_cfs": 50000}}
    page.goto("about:blank")
    page.goto(base + "index.html#/survey")
    page.wait_for_selector("#open-saved-toggle")
    page.click("#open-saved-toggle")
    page.set_input_files("#open-saved input[type=file]", {"name": "old.json", "mimeType": "application/json", "buffer": json.dumps(package).encode()})
    page.wait_for_function(READY, timeout=SURVEY_MS)
    order = page.evaluate("[...document.querySelectorAll('#report-body > .survey-groups > *')].slice(0, 4).map((n) => n.className.split(' ').pop())")
    check("a saved survey from the version before runs again, with what changed right after page one", order == ["rp-one", "report-toc", "report-group--compare", "report-group--border"], order)


# The number words are written twice, in Python and on the page: the same list through both.
FLOWS = (51300, 49300, 17500, 15700, 88.3, 75.9, 29.4, 1.547, 0.853, 0.3531, 0.035, 0.0024, 0, 202, 999.6, 0.996)


def number_words(page, base):
    page.goto(base + "index.html#/survey")
    amount = 1e6 / words.GALLONS_PER_DAY_PER_CFS
    shown = page.evaluate("([flows, amount]) => flows.map((f) => { const w = HubGraphics.words; return [w.cfs(f), w.gallons(f), w.gallons(f, 3), w.share(amount, f), f ? w.times(f, amount) : ''] })", [FLOWS, amount])
    wanted = [[words.cfs(f), words.gallons(f), words.gallons(f, 3), words.share(amount, f), words.times(f, amount) if f else ""] for f in FLOWS]
    differ = [(f, a, b) for f, a, b in zip(FLOWS, shown, wanted) if a != b]
    check("the page and the analysis write numbers the same way", not differ, differ[:3])


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[1])
    parser.add_argument("--shots", help="folder for screenshots")
    parser.add_argument("--only", help="run only these parts, by the names in main(), separated by commas")
    options = parser.parse_args(argv)
    shots, only = options.shots, set((options.only or "").split(",")) - {""}
    if shots:
        Path(shots).mkdir(parents=True, exist_ok=True)
    copy_analysis()
    server = ui_check.serve()
    server.handle_error = lambda *_: None   # a download the browser gave up on is not a problem
    base = f"http://127.0.0.1:{server.server_address[1]}/"
    errors, outside = [], []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context(viewport={"width": 1440, "height": 900})
        context.route(lambda url: not url.startswith((base, "data:", "blob:", "about:")), lambda route: (outside.append(route.request.url), route.abort()))
        # The recording in use; each part of the test names its own.
        recordings, loaded = {"now": None}, {}

        class Current(dict):
            """The recording of the moment, read when a request comes."""
            def __bool__(self):
                return recordings["now"] is not None

            def __getitem__(self, key):
                return self.get(key)

            def get(self, key, default=None):
                name = recordings["now"]
                if name not in loaded:
                    answer = json.loads((FIXTURES / f"{name.split(' without ')[0]}_live.json").read_text(encoding="utf-8"))
                    if name.endswith(" without streamstats"):
                        answer["streamstats"] = None
                    if name.endswith(" without lists"):   # the questions about gages get no answer
                        answer["nldi"].update(um_sites=None, dm_sites=None)
                        answer.update(same_river={}, tributary_gages=None)
                    loaded[name] = answer
                return loaded[name].get(key, default)
        asked = []
        answer_from(context, Current(), asked)
        page = context.new_page()
        page.on("pageerror", lambda e: errors.append(f"page error: {e}"))
        page.on("console", lambda m: errors.append(f"console error: {m.text[:200]}") if m.type == "error" and "Failed to load resource" not in m.text else None)
        parts = {"number_words": lambda: number_words(page, base), "places": lambda: places(page, base, shots, recordings),
                 "low_flow": lambda: low_flow(page, base, recordings, asked), "springs": lambda: gages_on_springs_and_short_records(page, base, recordings, asked), "creek_and_daviess": lambda: creek_and_daviess(page, base, recordings),
                 "wells_add_up": lambda: wells_add_up(page, base, recordings),
                 "rivers": lambda: rivers_below_and_gages_left_out(page, base, recordings), "several_points": lambda: several_points(page, base, recordings),
                 "side_channel": lambda: side_channel_far_stream_and_map(page, base, recordings), "strips": lambda: crowded_strips(page, base),
                 "drawings": lambda: drawings(page, base), "map": lambda: ring_and_scale(page, base, recordings), "print": lambda: paper_breaks(page, base, recordings),
                 "links": lambda: (appendix_links(page, base, recordings), no_amount_and_links(page, base, recordings)),
                 "order": lambda: order_to_check(page, base, shots, recordings),
                 "saved": lambda: (run_survey_for_print(page, base, recordings), print_button(page, base), from_the_version_before(page, base, recordings))}
        for name, part in parts.items():
            if only and name not in only:
                continue
            try:
                part()
            except Exception as error:  # noqa: BLE001 (a part that cannot go on is a failed check, not a crash)
                check("the test ran to the end", False, f"{type(error).__name__}: {error}")
        browser.close()
    server.shutdown()
    check("no browser error", not errors, "; ".join(errors[:5]))
    check("no request to another website (the survey's own services are answered from recordings)", not outside, "; ".join(outside[:5]))
    failed = [name for name, ok in RESULTS if not ok]
    print(f"{len(RESULTS) - len(failed)} of {len(RESULTS)} checks passed.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
