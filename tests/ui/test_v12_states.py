#!/usr/bin/env python3
"""
Browser test of what Streamflow, Groundwater and the tabs like them say about
each reading: where it comes from, how old it is, and why one is missing
(version 1.2).

It serves site/ on a free local port and checks:
  low_flow  a gage's 7Q10 low flow is the one from its own daily record
            (gage_low_flow.json), with its years, in the details, the table and
            the CSV, and is the number the Site survey uses; a gage without one
            shows the GageStats value under its own name, or the reason there is
            none; when that file does not load the page says so and asks for it
            again; About describes what the site does
  days      Groundwater says how many wells were read on its newest day and how old
            the oldest reading is; a well last read more than a week before that
            day has no look-back figure (an old reading would stand after newer
            ones), and its card says when it was last read and what the table has
            besides; its 30-day change is dated on its card and is no trend of
            today on the map, in the key, the table or the counts, here and on the
            Overview
  january   with data of January 1 the six dates under a gage's and a well's
            figure differ from one another and do not touch, and a reading of
            December 30 is given its day, not only its month
  old       the masthead says "update overdue" once the daily data are more than
            36 hours old, never for a saved copy, and a streamflow-only update
            does not move its time; "Current" and "Stale" hold on the day the
            page is read, by the daily run's own limits
  filters   on Streamflow, Groundwater, Lakes and Drought the note "hidden by the
            current filters" shows exactly while a filter hides the chosen
            record; a link to a gage that has stopped sending flow names the gage
            and its last day, with its stage when it still sends that, and the
            notes count such gages
  loading   a chart that is missing says why: blocked, offline, or a record with
            no daily readings at all; a tab whose data did not load asks again
            when the visitor presses "Try again" or comes back to it, and then
            shows all that its link asked for; the same for the Overview, the statewide
            drought chart, the lakes' statewide total and Lake groups
  overview  its Lake groups line has the Upper Missouri River reservoirs; a lake with no
            percent full has its level; the drought index has its scale; records with
            no class are last in a list sorted either way; the question about the
            lowest rivers leads to the Overview, which answers it; About names the
            parts of the survey's report as the report does; on the Drought map a county's
            open card is the only thing that names it
  reader    a reader's own text spacing cuts no word of the header, and a high
            contrast theme leaves the sentence's menus an arrow that can be seen
  names     a percentile of 0 or 100 reads "at or near the lowest (highest) on
            record" on a card; "no rank" and "no 30-day trend" have one name each
            and come last in a list; the wells' column sorts from low to high
            water and the CSV has the percentile; no gray dot covers an arrow; a
            log scale says how many days of zero flow it cannot draw
  drawing   pointing at a symbol draws no place name again, while a zoom and a
            filter still do; choosing another date on Lakes places the lakes'
            names once; a sort works out each row's values once, and the kept
            formatters write exactly what the browser's own would
No browser error and no request to another website.

Every expected word is worked out from the data files, or from a copy of them
with a few values changed (the changed copy is what the page then loads).

Run from the top folder of the repository:
    python3 tests/ui/test_v12_states.py [PART ...] [--shots DIR]
PART is one of the names above; without one, all are run. Exit status 0 means
every check passed. Needs Python Playwright with Chromium.
"""

import copy
import csv
import io
import json
import re
import sys
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO), str(REPO / "scripts")]
import ui_check  # noqa: E402  (the shared server and agreement click)
from analysis.words import cfs_exact  # noqa: E402  (the survey's own way to write a flow)
from playwright.sync_api import sync_playwright  # noqa: E402

LOAD_MS = 90000   # generous: the test may share a busy machine
RESULTS = []
SHOTS = Path(sys.argv[sys.argv.index("--shots") + 1]) if "--shots" in sys.argv else None


def read(name):
    return json.loads((REPO / "site/data" / name).read_text(encoding="utf-8"))


GAGES, WELLS = read("streamgages.geojson"), read("obs_wells.geojson")
LAKES, MANIFEST = read("lakes.geojson"), read("manifest.json")
LOW_FLOWS = read("gage_low_flow.json")["gages"]
WELL = {f["properties"]["id"]: f["properties"] for f in WELLS["features"]}
LOOK_BACKS = ("lb_1wk", "lb_1mo", "lb_3mo", "lb_6mo", "lb_1yr")
GAGE = {f["properties"]["id"]: f["properties"] for f in GAGES["features"] if f["properties"]["active"]}


def check(name, ok, detail=""):
    RESULTS.append((name, bool(ok)))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok or not detail else "\n    " + str(detail)[:600]), flush=True)


def day_words(day, year=True):
    """"Dec 30, 2025" for a YYYY-MM-DD day."""
    day = date.fromisoformat(day)
    return f"{day:%b} {day.day}" + (f", {day.year}" if year else "")


def changed(body, **records):
    """A copy of a GeoJSON file with some records' values changed: changed(WELLS, **{"USGS-1": {"level_ft": 5}})."""
    body = copy.deepcopy(body)
    for feature in body["features"]:
        feature["properties"].update(records.get(feature["properties"]["id"], {}))
    return body


def dates_moved(body, days):
    """A copy of a data file with every date moved by this many days."""
    return json.loads(re.sub(r'"(\d{4}-\d\d-\d\d)"', lambda m: f'"{date.fromisoformat(m[1]) + timedelta(days=days)}"', json.dumps(body)))


class Visit:
    """
    A fresh browser window on one address ("streamflow?id=..."), past the
    agreement box. files: {data file name: what the page gets for it}, a JSON
    body, or None for a file that does not answer. now: the time the browser
    reads on its clock. saved_copy: the manifest comes from a copy saved on the
    computer, as it does offline.
    """

    def __init__(self, browser, base, errors, address, size=(1440, 900), files=None, now=None, saved_copy=False):
        self.ctx = browser.new_context(viewport={"width": size[0], "height": size[1]}, service_workers="block", accept_downloads=True)
        self.ctx.route(lambda url: not url.startswith(base), lambda route: (errors.append("outside: " + route.request.url[:80]), route.abort()))
        for name, body in (files or {}).items():
            self.ctx.route(f"**/data/{name}*", lambda route, _request, body=body: route.abort() if body is None else route.fulfill(json=body))
        if saved_copy:
            self.ctx.route("**/data/manifest.json*", lambda route: route.fulfill(json=MANIFEST, headers={"X-Hub-Offline-Copy": "yes"}))
        self.page = self.ctx.new_page()
        if now:
            self.page.clock.set_fixed_time(now)
        self.page.on("pageerror", lambda e: errors.append(f"page error: {e}"))
        self.page.on("console", lambda m: m.type == "error" and "Failed to load resource" not in m.text and errors.append(f"console error: {m.text[:200]}"))
        self.base = base
        self.page.goto(f"{base}index.html#/{address}", timeout=LOAD_MS)
        ui_check.accept_agreement(self.page)
        self.drawn(address.split("?")[0])

    def drawn(self, tab):
        self.view = f"main > .view--{tab}"
        self.page.wait_for_function("(view) => { const v = document.querySelector(view); return v && !v.hidden && v.querySelector('.at-head__title') && !v.querySelector('[aria-busy=\"true\"], .at-head .at-skeleton'); }",
                                    arg=self.view, timeout=LOAD_MS)
        self.page.wait_for_timeout(500)

    def go(self, address):
        """Another address in the same window."""
        self.page.evaluate("(to) => { location.hash = '#/' + to; }", address)
        self.drawn(address.split("?")[0])

    def words(self, selector=""):
        """The text of a part of the open tab on one line, or "" when it is not there."""
        found = self.page.query_selector(f"{self.view} {selector}".strip())
        return re.sub(r"\s+", " ", found.text_content()).strip() if found else ""

    def facts(self):
        """{label: value} of the chosen record's facts."""
        return dict(self.page.eval_on_selector_all(f"{self.view} .hub-details dt", "(all) => all.map((dt) => [dt.textContent.trim(), dt.nextElementSibling.textContent.trim()])"))

    def table(self):
        """The table as [{column title: cell text}], in the order shown."""
        return self.page.evaluate("""(view) => { const t = document.querySelector(view + " .hub-tablebox .hub-table");
            const heads = [...t.tHead.rows[0].cells].map((c) => c.textContent.trim());
            return [...t.tBodies[0].rows].map((tr) => ({ id: tr.dataset.id, ...Object.fromEntries([...tr.cells].map((c, i) => [heads[i], c.textContent.trim()])) })); }""", self.view)

    def csv(self):
        with self.page.expect_download() as got:
            self.page.click(f"{self.view} .hub-download")
        return list(csv.DictReader(io.StringIO(Path(got.value.path()).read_text(encoding="utf-8-sig"))))

    def shot(self, name):
        if SHOTS:
            SHOTS.mkdir(parents=True, exist_ok=True)
            self.page.screenshot(path=str(SHOTS / f"{name}.png"))

    def close(self):
        self.ctx.close()


# ---- 7Q10 low flows ------------------------------------------------------------------------------

def years_of(record):
    """"only 11 years of record, 2015 to 2026": the record behind a low flow, as the survey counts it."""
    first, last = int(record["begin"][:4]), int(record["end"][:4])
    only = "only " if record["short_record"] else ""
    if last - first > record["years"]:
        return f"{only}{record['years']} complete years between {first} and {last}"
    return f"{only}{record['years']} years of record, {first} to {last}"


def low_flow_words(gage):
    """(the flow, where it is from) as the table gives them for one gage."""
    record = LOW_FLOWS.get(gage["id"][5:])
    if record:
        flow = record["q7_10_cfs"]
        return ("less than 0.01" if 0 < flow < 0.01 else cfs_exact(flow)), years_of(record)
    if gage["q7_10_cfs"] is not None:
        return cfs_exact(gage["q7_10_cfs"]), "USGS GageStats, which may be a regional estimate"
    return "not available", "fewer than 10 complete years of record"


def wrong_low_flows(rows):
    """The table's rows whose low flow is not the one the files give."""
    return [(r["id"], r.get("7Q10 low flow (cfs)"), r.get("7Q10 is from"), low_flow_words(GAGE[r["id"]])) for r in rows
            if (r.get("7Q10 low flow (cfs)"), r.get("7Q10 is from")) != low_flow_words(GAGE[r["id"]])]


def low_flow(browser, base, errors):
    visit = Visit(browser, base, errors, "streamflow")
    rows = visit.table()
    wrong = wrong_low_flows(rows)
    check(f"Streamflow's table: all {len(rows)} gages give the low flow from their own record with its years, or say what it is", len(rows) == len(GAGE) and not wrong, wrong[:4])
    saved = visit.csv()
    wrong = [r["USGS ID"] for r in saved if (r.get("7Q10 is from") != low_flow_words(GAGE[r["USGS ID"]])[1]
             or r["7Q10 low flow (cfs)"] != str((LOW_FLOWS.get(r["USGS ID"][5:]) or GAGE[r["USGS ID"]])["q7_10_cfs"] if low_flow_words(GAGE[r["USGS ID"]])[0] != "not available" else ""))]
    check("the CSV gives the same flows as plain numbers, each with where it is from", len(saved) == len(GAGE) and not wrong, wrong[:6])

    published = next(g for g in GAGE.values() if g["id"][5:] not in LOW_FLOWS and g["q7_10_cfs"] is not None)
    neither = next(g for g in GAGE.values() if g["id"][5:] not in LOW_FLOWS and g["q7_10_cfs"] is None)
    for gage in ("USGS-07189000", "USGS-06934500", "USGS-07024175", published["id"], neither["id"]):
        visit.go(f"streamflow?id={gage}")
        flow, source = low_flow_words(GAGE[gage])
        brief = re.match(r"(only )?\d+ |USGS GageStats", source)   # the facts have room for the number of years; the note says which years
        want = f"not available: {source}" if flow == "not available" else f"{flow} cfs, from {brief[0]}" + ("years" if brief[0].endswith(" ") else "")
        note = visit.words(".hub-details .hub-figure-note")
        check(f"{GAGE[gage]['name']}: its facts say \"{want}\", and the note says where that is from", visit.facts()["7Q10 low flow"] == want and (source in note) == (flow != "not available"), [visit.facts(), note])
    visit.go("streamflow?id=USGS-07189000")
    visit.shot("low-flow-1440")
    visit.close()

    # The file does not load once. The gage in neither file tells the reason; the others have their GageStats value, named.
    visit = Visit(browser, base, errors, f"streamflow?id={neither['id']}", files={"gage_low_flow.json": None})
    check("without the low flow file the tab still opens and gives the true reason", visit.facts()["7Q10 low flow"] == "not available: the low flows from gage records did not load", visit.facts())
    for gage in (published["id"], "USGS-07189000"):
        visit.go(f"streamflow?id={gage}")
        want = f"{cfs_exact(GAGE[gage]['q7_10_cfs'])} cfs, from USGS GageStats; the low flows from gage records did not load"
        check(f"and {GAGE[gage]['name']} shows \"{want}\"", visit.facts()["7Q10 low flow"] == want and "did not load" in visit.words(".hub-details .hub-figure-note"), visit.facts())
    visit.shot("low-flow-missing-1440")
    visit.page.click(f"{visit.view} .hub-sort[data-key=county]")
    visit.ctx.unroute("**/data/gage_low_flow.json*")
    visit.go("about")
    visit.go("streamflow")
    visit.page.wait_for_timeout(1500)
    rows = visit.table()
    check("once the file is back, leaving and returning gives every gage its own low flow, in the details and the table",
          visit.facts()["7Q10 low flow"].startswith(f"{low_flow_words(GAGE['USGS-07189000'])[0]} cfs, from {LOW_FLOWS['07189000']['years']} years") and len(rows) == len(GAGE) and not wrong_low_flows(rows), [visit.facts(), wrong_low_flows(rows)[:3]])
    marks = visit.page.evaluate("(view) => [document.querySelector(`${view} tbody tr.is-selected`).dataset.id, document.querySelector(`${view} th[aria-sort] button`).dataset.key]", visit.view)
    check("and the chosen gage and the table's order are as the visitor left them", marks == ["USGS-07189000", "county"], marks)
    visit.close()

    visit = Visit(browser, base, errors, "streamflow", files={"gage_low_flow.json": None})
    visit.ctx.unroute("**/data/gage_low_flow.json*")
    row = f"{visit.view} .hub-row-button[data-id='USGS-07189000']"
    visit.page.click(row)
    visit.page.wait_for_timeout(1500)
    check("choosing a gage in the table asks for the file too, and the keyboard stays on its row",
          "GageStats" not in visit.facts()["7Q10 low flow"] and visit.page.evaluate("(css) => document.activeElement === document.querySelector(css)", row), visit.facts())
    visit.close()

    visit = Visit(browser, base, errors, "about")
    text = visit.words()
    gone = [words for words in ("ot yet connected", "once USGS publishes one", "three public services", "The latest reading compared with readings") if words in text]
    check("About no longer says what is not so about low flows, StreamStats and ranks", not gone, gone)
    need = [words for words in ("works it out from each gage's own daily flows", "For Missouri gages the GageStats number is a regional estimate", "StreamStatsU.S. Geological Survey",
                                "A gage's newest daily mean flow", "Cubic feet per second (cfs)") if words not in text]
    check("About says where a low flow comes from, what is ranked and what cfs means", not need, need)
    visit.close()


# ---- How old a well's reading is ------------------------------------------------------------------

def days(browser, base, errors):
    newest = WELLS["metadata"]["data_date"]
    week_ago = str(date.fromisoformat(newest) - timedelta(days=7))
    read_on = [w["level_date"] for w in WELL.values()]
    earlier = [day for day in read_on if day < newest]
    said = f"{len(read_on) - len(earlier)} wells were read that day; {len(earlier)} were last read earlier, the oldest on {day_words(min(read_on))}."
    visit = Visit(browser, base, errors, "groundwater")
    for name, part in (("head", ".at-head__meta"), ("notes", ".hub-asof"), ("foot", ".at-foot")):
        words = visit.words(part)
        check(f"Groundwater's {name} says it is the newest readings that have this date, and counts the older ones", said in words and words.startswith("Newest"), [said, words])
    visit.shot("days-1440")
    tops = {}
    for size in ui_check.SIZES:
        visit.page.set_viewport_size({"width": size[0], "height": size[1]})
        for tab in ("streamflow", "groundwater"):
            visit.go(tab)
            tops[tab] = visit.page.evaluate("(view) => Math.round(document.querySelector(view + ' .hub-map').getBoundingClientRect().top + window.scrollY)", visit.view)
        check(f"at {size[0]} its map starts where Streamflow's does", tops["streamflow"] == tops["groundwater"], tops)
    visit.page.set_viewport_size({"width": 1440, "height": 900})

    def figure():
        return {"ruler": bool(visit.page.query_selector(f"{visit.view} .pp-ruler")), "none": visit.words(".hub-details .pp-card__none")}

    # South Jefferson County: a reading older than the one of a month ago, and a chart of its past year.
    old = [w for w in WELL.values() if w["level_date"] < week_ago and any(w[k] is not None for k in LOOK_BACKS)]
    for well in old:
        visit.go(f"groundwater?id={well['id']}")
        now = figure()
        more = any(well[k] not in (None, well["level_ft"]) for k in LOOK_BACKS)   # a look-back can be the latest reading itself
        if now["ruler"] or not now["none"].startswith(f"Last read {day_words(well['level_date'])}. "
                                                      + ("Its look-back readings are in the table." if more else "The table has no other level for this well back to a year ago.")):
            check(f"{well['name']}, last read {well['level_date']}", False, now)
            break
    else:
        check(f"all {len(old)} wells last read over a week ago, with older readings, have no look-back figure, and say when they were last read and whether the table has another level", bool(old), old)
    visit.go("groundwater?id=MO005-380435090281301")
    visit.page.wait_for_timeout(800)
    check("South Jefferson County keeps the chart of its past year", bool(visit.page.query_selector(f"{visit.view} .hub-chart__plot")), visit.words(".hub-details"))
    visit.shot("days-old-1440")
    today = next(w for w in WELL.values() if w["level_date"] == newest and all(w[k] is not None for k in LOOK_BACKS))
    visit.go(f"groundwater?id={today['id']}")
    check(f"{today['name']}, read on the newest day, has its figure as before", figure() == {"ruler": True, "none": ""}, figure())
    visit.close()
    old_trends(browser, base, errors)


TREND_NAMES = ("Rising", "Steady", "Falling", "No 30-day trend")


def trend_now(well, newest):
    """The 30-day trend the tabs give a well: none when it was last read more than a week before the newest day."""
    lately = well["level_date"] >= str(date.fromisoformat(newest) - timedelta(days=7))
    return well["trend"] if lately and well["trend"] in TREND_NAMES else TREND_NAMES[3]


def old_trends(browser, base, errors):
    """South Jefferson County fell before its last reading, months ago: that is not a trend of today."""
    newest = WELLS["metadata"]["data_date"]
    jefferson, bar = "MO005-380435090281301", "MO005-360252090173201"
    day = str(date.fromisoformat(newest) - timedelta(days=170))
    body = changed(WELLS, **{jefferson: {"level_date": day, "trend": "Falling", "change_30d_ft": -0.97, "percentile": 0, "percentile_class": "Much below normal"},
                             bar: {"level_date": day, "trend": "Steady", "change_30d_ft": 0.04}})
    wells = [f["properties"] for f in body["features"]]
    want = [sum(w["in_missouri"] and trend_now(w, newest) == name for w in wells) for name in TREND_NAMES]
    lately = [w for w in wells if w["in_missouri"] and w["percentile_class"] and w["level_date"] >= str(date.fromisoformat(newest) - timedelta(days=7))]
    low = sum("below normal" in w["percentile_class"].lower() for w in lately)
    visit = Visit(browser, base, errors, f"groundwater?id={jefferson}", size=(1280, 800), files={"obs_wells.geojson": body})
    fell = f"Fell 0.97 ft in the 30 days to {day_words(day)}."
    check(f"a well last read {day}: its card says \"{fell}\"", visit.words(".pp-card__words") == fell and visit.facts()["30-day change in water level"] == f"\u22120.97 ft (water fell), to {day_words(day)}", [visit.words(".pp-card__words"), visit.facts()])
    symbol = visit.page.evaluate("(view) => document.querySelector(view + ' .hub-symbol--chosen').innerHTML", visit.view)
    row = next(r for r in visit.table() if r["id"] == jefferson)
    check("it is a dot on the map and has no 30-day trend in the table", 'r="4.5"' in symbol and row["30-day trend"] == TREND_NAMES[3] and row["30-day change (ft, + is rising)"] == "not available", [symbol, row])
    visit.shot("days-old-trend-1280")
    counts = lambda css: visit.page.evaluate("([css, names]) => { const rows = [...document.querySelectorAll(css + ' tr')]; return names.map((name) => { const row = rows.find((tr) => tr.textContent.includes(name)); return row ? Number(row.cells[row.cells.length - 1].textContent.trim()) : null; }); }", [css, list(TREND_NAMES)])   # noqa: E731
    check(f"Groundwater's key counts {', '.join(f'{n} {name}' for n, name in zip(want, TREND_NAMES))} in Missouri", counts(f"{visit.view} .hub-keybox") == want, counts(f"{visit.view} .hub-keybox"))
    visit.go("groundwater")
    visit.page.click(f"{visit.view} .hub-back")
    words = visit.words(".hub-headline")
    check("and so does its answer, which ranks only the wells read lately", f"{low} of the {len(lately)} ranked observation wells" in words and f"at {want[0]} of the {sum(want[:3])} wells with a 30-day trend; {want[2]} fell and {want[1]} held steady" in words, [low, len(lately), want, words])
    visit.go(f"groundwater?id={bar}")
    check("a change under 0.1 ft is given as that", visit.words(".pp-card__words") == f"Moved less than 0.1 ft in the 30 days to {day_words(day)}.", visit.words(".pp-card__words"))
    visit.go("overview?layer=groundwater")
    visit.page.wait_for_timeout(1500)
    answer = visit.words("#ov-answer-body")
    check("the Overview counts the same wells", counts("#ov-key-body") == want and answer.startswith(f"{low} of {len(lately)} ranked") and f"{want[0]} of {sum(want[:3])} wells with a 30-day trend" in answer, [counts("#ov-key-body"), want, answer])
    visit.close()


def stop_dates(visit):
    """The dates under the chosen record's figure: [[words, left, right]], left to right."""
    return visit.page.evaluate("""(view) => { const all = [...document.querySelectorAll(view + " .pp-ruler__ax")].map((t) => [t.textContent, t.getBoundingClientRect()]);
        const low = Math.max(...all.map(([, r]) => r.top)); return all.filter(([, r]) => r.top > low - 2).map(([words, r]) => [words, r.left, r.right]); }""", visit.view)


def january(browser, base, errors):
    """The files moved to January 1, with one gage and one well last read on December 30."""
    for tab, name, body, record, day_field in (("streamflow", "streamgages.geojson", GAGES, "USGS-06934500", "flow_date"),
                                               ("groundwater", "obs_wells.geojson", WELLS, "MO005-360252090173201", "level_date")):
        file_day = date.fromisoformat(body["metadata"]["data_date"])
        page_day = date(file_day.year + 1, 1, 1)
        moved = dates_moved(body, (page_day - file_day).days)
        back = [page_day - timedelta(days=n) for n in (365, 182, 91, 30, 7)]
        want = [f"{back[0]:%b} {back[0].year}", *(day_words(str(day), year=False) for day in back[1:]), f"Jan {page_day.day}"]
        for size in ui_check.SIZES:
            visit = Visit(browser, base, errors, f"{tab}?id={record}", size=size, files={name: moved})
            dates = stop_dates(visit)
            check(f"{tab} at {size[0]}, January 1: the six dates are {', '.join(want)}", [d[0] for d in dates] == want, dates)
            check(f"{tab} at {size[0]}, January 1: and none touches the next", len(dates) == 6 and all(a[2] < b[1] for a, b in zip(dates, dates[1:])), dates)
            visit.shot(f"january-{tab}-{size[0]}")
            visit.close()
        late = str(page_day - timedelta(days=2))
        visit = Visit(browser, base, errors, f"{tab}?id={record}", files={name: changed(moved, **{record: {day_field: late}})})
        big = visit.words(".pp-card__big")
        check(f"{tab}, January 1: a reading of December 30 has its day and year", big.endswith(day_words(late)), big)
        visit.close()


# ---- Old data ------------------------------------------------------------------------------------

def limit(source, name):
    """A whole number a pipeline source sets at its top: limit("lakes", "STALE_HOURS")."""
    return int(re.search(rf"^{name} = (\d+)", (REPO / f"pipeline/sources/{source}.py").read_text(encoding="utf-8"), re.M)[1])


def old(browser, base, errors):
    refreshed = datetime.fromisoformat(MANIFEST["refreshed_utc"])
    masthead = lambda visit: re.sub(r"\s+", " ", visit.page.inner_text("#data-status"))   # noqa: E731
    visit = Visit(browser, base, errors, "lakes", now=refreshed + timedelta(hours=35))
    plain = masthead(visit)
    check("35 hours after the daily data, the masthead is as it was", re.fullmatch(r"Daily data refreshed \w+ \d+, \d+:\d\d [AP]M Central", plain), plain)
    visit.close()
    visit = Visit(browser, base, errors, "lakes", now=refreshed + timedelta(hours=37))
    check("37 hours after, the same line says the update is overdue", masthead(visit) == f"{plain}, update overdue", masthead(visit))
    visit.close()
    visit = Visit(browser, base, errors, "lakes", now=refreshed + timedelta(days=6), saved_copy=True)
    check("a saved copy says how old it is, and nothing about the site's updates", masthead(visit).startswith("Offline: data as of") and "overdue" not in masthead(visit), masthead(visit))
    visit.close()

    lakes, wells = limit("lakes", "STALE_HOURS") // 24, limit("obs_wells", "CURRENT_WITHIN_DAYS")
    for ahead in (6, wells + 2):
        now = refreshed + timedelta(days=ahead)
        today = now.astimezone(ZoneInfo("America/Chicago")).date()
        visit = Visit(browser, base, errors, "lakes", now=now)
        status = {r["Lake"]: r["Status"] for r in visit.csv()}
        check(f"{ahead} days on, no lake is Current", len(status) == len(LAKES["features"]) and "Current" not in status.values(), status)
        for tab in ("groups", "streamflow", "groundwater", "drought"):
            visit.go(tab)
            check(f"{ahead} days on, {tab} says the update is overdue", masthead(visit).endswith("update overdue"), masthead(visit))
            if tab == "groups":
                visit.page.click(f'{visit.view} .lg-bar[data-id="upper_missouri"]')
                visit.page.wait_for_timeout(500)
                check(f"{ahead} days on, the Upper Missouri reservoirs are not Current", "Stale" in visit.words(".lg-chosen"), visit.words(".lg-chosen"))
            if tab == "groundwater":
                want = {w["id"]: "Current" if (today - date.fromisoformat(w["level_date"])).days <= wells else "Stale" for w in WELL.values()}
                got = {r["id"]: r["Status"] for r in visit.table()}
                check(f"{ahead} days on, a well is Current only when it was read in the last {wells} days ({list(want.values()).count('Current')} are)", got == want, [(k, got[k], want[k]) for k in want if got.get(k) != want[k]][:5])
        if ahead == 6:
            visit.go("lakes?id=HAST")
            visit.shot("old-lakes-1440")
        visit.close()

    lake_day = max(date.fromisoformat(f["properties"]["pct_date"]) for f in LAKES["features"] if f["properties"]["pct_date"])
    visit = Visit(browser, base, errors, "lakes", now=datetime(lake_day.year, lake_day.month, lake_day.day, 18, tzinfo=timezone.utc) + timedelta(days=lakes))
    got = {r["Lake"]: r["Status"] for r in visit.csv()}
    want = {f["properties"]["lake_name"]: f["properties"]["data_status"] for f in LAKES["features"] if f["properties"]["pct_date"] == str(lake_day)}
    check(f"{lakes} days after their readings, the lakes' statuses are still the daily run's", all(got[k] == v.replace("not available", "") for k, v in want.items()), got)
    visit.close()

    # A streamflow-only update 6 hours later: the manifest gives streamgages a newer time and leaves refreshed_utc.
    later = refreshed + timedelta(hours=6)
    manifest = copy.deepcopy(MANIFEST)
    next(d for d in manifest["datasets"] if d["id"] == "streamgages")["retrieved_utc"] = f"{later:%Y-%m-%dT%H:%M:%SZ}"
    gages = changed(GAGES, **{"USGS-06934500": {"latest_cfs": 41000, "latest_stage_ft": 5.5, "latest_time": f"{later:%Y-%m-%dT%H:%M:%SZ}"}})
    visit = Visit(browser, base, errors, "streamflow?id=USGS-06934500", now=later + timedelta(minutes=30), files={"manifest.json": manifest, "streamgages.geojson": gages})
    local = later.astimezone(ZoneInfo("America/Chicago"))
    said = visit.words(".sf-latest").replace("\u00a0", " ")
    check("after a streamflow-only update the masthead's time has not moved, and the gage's has", masthead(visit) == plain and f"{local:%-I:%M %p} {local:%b} {local.day}" in said, [masthead(visit), said])
    visit.close()


# ---- Filters, and gages that are not on the map ----------------------------------------------------

def filters(browser, base, errors):
    visit = Visit(browser, base, errors, "streamflow")
    counties = read("drought_by_county.json")["data"]
    for tab, menu, record, key in (("streamflow", "condition", "USGS-06934500", lambda r: GAGE[r]["percentile_class"]),
                                   ("groundwater", "trend", "MO005-360252090173201", lambda r: WELL[r]["trend"]),
                                   ("lakes", None, "HAST", None), ("drought", None, next(iter(counties)), None)):
        visit.go(f"{tab}?id={record}")
        note = lambda: visit.words(".hub-details__note")   # noqa: E731
        first = note()
        selects = visit.page.eval_on_selector_all(f"{visit.view} .hub-filters select", "(all) => all.map((s) => [s.id, s.value, [...s.options].map((o) => o.value)])")
        hides = []
        for select, _, options in selects:
            if menu and not select.endswith(f"-{menu}"):
                continue
            for option in options[1:]:
                visit.page.evaluate("([id, value]) => { const s = document.getElementById(id); s.value = value; s.dispatchEvent(new Event('change', { bubbles: true })); }", [select, option])
                shown = visit.page.evaluate("([view, id]) => Boolean(document.querySelector(`${view} .hub-tablebox tbody tr[data-id=\"${id}\"]`))", [visit.view, record])
                hides.append((select, option, shown, "hidden by the current filters" in note()))
            visit.page.evaluate("(id) => { const s = document.getElementById(id); s.value = ''; s.dispatchEvent(new Event('change', { bubbles: true })); }", select)
        check(f"{tab}: the note shows while a filter hides the chosen record, and only then ({len(hides)} choices tried)",
              first == "" and all(shown != said for *_, shown, said in hides) and {shown for *_, shown, _ in hides} == {True, False}, [h for h in hides if h[2] == h[3]] or hides[:5])
        # Hidden first, then chosen from a link; then Clear filters.
        select, option, *_ = next(h for h in hides if not h[2])
        visit.page.evaluate("([id, value]) => { const s = document.getElementById(id); s.value = value; s.dispatchEvent(new Event('change', { bubbles: true })); }", [select, option])
        hidden = note()
        visit.page.click(f"{visit.view} .hub-clear", force=True) if visit.page.is_visible(f"{visit.view} .hub-clear") else visit.page.evaluate("(css) => document.querySelector(css).click()", f"{visit.view} .hub-clear")
        check(f"{tab}: Clear filters takes the note away", "hidden" in hidden and note() == "", [hidden, note()])
        # The same button in the note itself: on Lakes the other one is out of sight.
        set_filter = "([id, value]) => { const s = document.getElementById(id); s.value = value; s.dispatchEvent(new Event('change', { bubbles: true })); }"
        sentence = "(view) => [...document.querySelectorAll(view + ' .at-head select')].map((s) => s.value)"
        plain = visit.page.evaluate(sentence, visit.view)
        visit.page.evaluate(set_filter, [select, option])
        visit.page.click(f"{visit.view} .hub-details__note button")
        check(f"{tab}: so does the button in the note, the sentence follows, and the keyboard is on the record's name",
              note() == "" and visit.page.evaluate(sentence, visit.view) == plain and visit.page.evaluate("document.activeElement.id") == f"{tab}-details-title", [note(), visit.page.evaluate(sentence, visit.view), plain])
        # Filters that leave nothing: the words in the table's place have the button, and name no control that is not there.
        menus = visit.page.eval_on_selector_all(f"{visit.view} .hub-filters select", "(all) => all.map((s) => [s.id, [...s.options].map((o) => o.value).filter(Boolean)])")
        rows = lambda: visit.page.evaluate("(css) => document.querySelectorAll(css).length", f"{visit.view} .hub-tablebox tbody tr:not([hidden])")   # noqa: E731
        every, none = rows(), ""
        for first_value in menus[0][1]:
            for second_value in menus[1][1]:
                visit.page.evaluate(set_filter, [menus[0][0], first_value])
                visit.page.evaluate(set_filter, [menus[1][0], second_value])
                none = visit.words(".hub-table-empty") if not visit.page.evaluate("(css) => document.querySelector(css).hidden", f"{visit.view} .hub-table-empty") else ""
                if none:
                    break
            if none:
                break
        check(f"{tab}: with no record left, the table's place says what to press", re.fullmatch(r"No \w+ match these filters\.Clear filters to see every \w+\.", none), none)
        if none:
            visit.page.evaluate("(css) => document.querySelector(css).scrollIntoView({ block: 'center' })", f"{visit.view} .hub-table-empty")
            visit.shot(f"no-record-{tab}-1440")
            visit.page.click(f"{visit.view} .hub-table-empty button")
            check(f"{tab}: and pressing it brings all {every} back, in the sentence too", rows() == every and visit.page.evaluate(sentence, visit.view) == plain and visit.page.evaluate("document.activeElement.matches('.hub-row-button')"), [rows(), every])
    visit.close()

    quiet = [f["properties"] for f in GAGES["features"] if not f["properties"]["active"]]
    gages = GAGES
    if not any(g["id"] == "USGS-06918250" for g in quiet):   # Osage River at Taberville may report again one day
        gages = changed(GAGES, **{"USGS-06918250": {"active": False, "flow_date": "2026-12-07"}})
        quiet = [f["properties"] for f in gages["features"] if not f["properties"]["active"]]
    visit = Visit(browser, base, errors, "streamflow?id=USGS-06934500", files={"streamgages.geojson": gages})
    for gage in quiet:
        visit.go(f"streamflow?id={gage['id']}")
        want = f"{gage['name']} has sent no flow since {day_words(gage['flow_date'])}, so it is not on the map."
        if gage["latest_stage_ft"] is not None:
            at = datetime.fromisoformat(gage["latest_time"]).astimezone(ZoneInfo("America/Chicago"))
            want += f"It still reports its stage: {gage['latest_stage_ft']:g} ft, {at:%-I:%M %p} {at:%b} {at.day}. Choose a"
        if want not in visit.words(".hub-details").replace("\u00a0", " "):
            check(f"a link to {gage['name']} says what it has stopped sending, and since when", False, [want, visit.words(".hub-details")])
            break
    else:
        check(f"a link to each of the {len(quiet)} gages that sent no flow lately gives its name, its last day and the stage it still sends", bool(quiet))
    marks = visit.page.evaluate("(view) => document.querySelectorAll(`${view} tr.is-selected, ${view} .hub-symbol--chosen`).length", visit.view)
    check("and the gage chosen before is no longer marked", marks == 0, marks)
    check("the notes count them", f"{len(quiet)} more gages have sent no flow in the last 7 days" in visit.words(".hub-notes"), visit.words(".hub-notes"))
    visit.go("streamflow?id=USGS-06918250")
    visit.shot("quiet-gage-1440")
    visit.go("streamflow?id=USGS-00000000")
    check("an invented id is still an unknown one", 'No streamgage has the ID "USGS-00000000"' in visit.words(".hub-details"), visit.words(".hub-details"))
    visit.close()


# ---- Files that do not load -------------------------------------------------------------------------

def press_again(visit, place):
    """Press the "Try again" button in this part of the open tab from the keyboard, and give what has the keyboard then."""
    visit.page.focus(f"{visit.view} {place} .hub-again")
    visit.page.keyboard.press("Enter")
    visit.page.wait_for_timeout(2000)
    return visit.page.evaluate("() => document.activeElement.className + ' ' + document.activeElement.id")


def loading(browser, base, errors):
    charted = {kind: {path.stem for path in (REPO / f"site/data/history/{kind}").glob("*.json")} for kind in ("gages", "wells")}
    no_daily = next(w["id"] for w in WELL.values() if w["id"] not in charted["wells"] and w["in_missouri"])
    read_daily = next(w["id"] for w in WELL.values() if w["id"] in charted["wells"] and w["in_missouri"])
    undrawn = next(g["id"] for g in GAGE.values() if g["id"] not in charted["gages"])
    failed = "This chart could not be loaded.Choose this record again to try once more."
    visit = Visit(browser, base, errors, "about", files={"history/gages/USGS-06934500.json": None, "history/lakes/HAST.json": None})
    seen = {}
    def chart(address):
        visit.go(address)
        visit.page.wait_for_function("(view) => !document.querySelector(view + ' .hub-details .hub-loading')", arg=visit.view)
        return visit.words(".hub-details .hub-chart-slot")
    seen["a blocked file"] = chart("streamflow?id=USGS-06934500")
    check("a gage's chart that was blocked says it could not be loaded", seen["a blocked file"] == failed, seen)
    visit.shot("loading-blocked-1440")
    check("and a lake's says the same", chart("lakes?id=HAST") == failed, visit.words(".hub-details .hub-chart-slot"))
    # A missing file proves only that USGS gave no daily values: some of these wells have a recorder, and some gages had daily means years ago.
    seen["no daily levels"] = chart(f"groundwater?id={no_daily}")
    check("a well with no daily levels says that, and not how it is measured", seen["no daily levels"] == "No chart for this well.USGS publishes no daily water levels for it in the past year. Most wells like this are measured by hand.", seen)
    check("a gage with no daily means says so", "USGS has no daily mean flows for it in the past year." in chart(f"streamflow?id={undrawn}"), visit.words(".hub-details .hub-chart-slot"))
    visit.ctx.unroute("**/data/history/gages/USGS-06934500.json*")
    check("the blocked chart is drawn once the gage is chosen again", "Show the numbers as a table" in chart("streamflow?id=USGS-06934500"), visit.words(".hub-details .hub-chart-slot"))
    visit.ctx.set_offline(True)
    seen["offline"] = chart(f"groundwater?id={read_daily}")
    check("offline, a chart not opened before says that", seen["offline"] == "This chart could not be loaded.Charts open offline only for records you have already opened.", seen)
    check("and one opened before is there", "Show the numbers as a table" in chart("streamflow?id=USGS-06934500"), visit.words(".hub-details .hub-chart-slot"))
    visit.ctx.set_offline(False)
    visit.close()

    for tab, name, count, asks, kept in (
            ("streamflow", "streamgages.geojson", len(GAGE), "condition=Much+below+normal&id=USGS-06934500", sum(g["percentile_class"] == "Much below normal" for g in GAGE.values())),
            ("groundwater", "obs_wells.geojson", len(WELL), "county=Jefferson+County%2C+MO&q=south&id=MO005-360252090173201", sum(w["county"] == "Jefferson County, MO" and "south" in w["name"].lower() for w in WELL.values())),
            ("lakes", "lakes.geojson", len(LAKES["features"]), "id=HAST", len(LAKES["features"])),
            ("drought", "drought_by_county.json", 115, "category=-1&id=29510", sum(c["dm_class"] == -1 for c in read("drought_by_county.json")["data"].values()))):
        visit = Visit(browser, base, errors, tab, files={name: None})
        rows = lambda: visit.page.evaluate("(css) => document.querySelectorAll(css).length", f"{visit.view} .hub-tablebox tbody tr")   # noqa: E731
        first = (rows(), visit.words(".hub-headline"))
        visit.go("about")
        visit.go(tab)
        still = rows()
        visit.ctx.unroute(f"**/data/{name}*")
        visit.go("about")
        visit.go(tab)
        visit.page.wait_for_timeout(1500)
        check(f"{tab}: its file blocked, it has a button to try again; once the file is back, leaving and returning brings all {count} rows",
              first[0] == still == 0 and "could not be loaded. Other tabs still work.Try again" in first[1] and rows() == count, [first, still, rows()])
        text = visit.words()
        check(f"{tab}: and then nothing says that the data did not load", "could not be loaded" not in text and "not available right now" not in text
              and visit.page.evaluate("(view) => document.querySelectorAll(view + ' .drought-trend').length", visit.view) == (tab == "drought"), text[:500])
        if tab == "lakes":
            visit.shot("loading-again-lakes-1440")
        visit.close()

        # A link with a filter and a record: nothing it asks for is lost, whichever way the visitor tries again.
        for way in ("leaving and returning", "the button"):
            visit = Visit(browser, base, errors, f"{tab}?{asks}", files={name: None}, size=(1280, 800))
            if way == "the button":
                visit.shot(f"loading-failed-{tab}-1280")
                held = press_again(visit, ".hub-tablebox"), press_again(visit, ".hub-headline")
                check(f"{tab}: pressed in vain, the button is there again with the keyboard on it", all("hub-again" in h for h in held) and rows() == 0, held)
            visit.ctx.unroute(f"**/data/{name}*")
            if way == "the button":
                held = press_again(visit, ".hub-headline")
                check(f"{tab}: pressed once the file is back, the keyboard goes to the answer's heading", held.endswith(f"{tab}-headline-title"), held)
            else:
                visit.page.click('a[href="#/about"]')
                visit.drawn("about")
                visit.page.click(f'a[href="#/{tab}"]')
                visit.drawn(tab)
                visit.page.wait_for_timeout(1500)
            address = visit.page.evaluate("location.hash")
            check(f"{tab}: by {way}, the link's filter ({kept} rows) and record are there, and in the address", rows() == kept and address == f"#/{tab}?{asks}" and visit.words(".hub-details dt") != "", [rows(), address, visit.words(".hub-details")[:80]])
            visit.close()

    side_files(browser, base, errors)
    overview_again(browser, base, errors)


def overview_again(browser, base, errors):
    """The Overview asks again, when the visitor comes back, for each layer that did not load, and for the group totals alone."""
    blocked = ("lakes.geojson", "lake_groups.json", "obs_wells.geojson", "drought_by_county.json")
    visit = Visit(browser, base, errors, "overview?layer=groundwater", files={name: None for name in blocked})
    missing = lambda: [line for line in visit.page.eval_on_selector_all("#view-overview .ov-plate__line", "(all) => all.map((n) => n.textContent)") if "not available" in line]   # noqa: E731
    first = missing()
    for name in blocked:
        visit.ctx.unroute(f"**/data/{name}*")
    visit.go("about")
    visit.go("overview?layer=groundwater")
    visit.page.wait_for_timeout(2500)
    check("overview: four lines not available while the files are blocked, and none after leaving and returning", len(first) == 4 and not missing(), [first, missing()])
    shown = visit.page.evaluate("() => [document.querySelectorAll('#ov-table-groundwater tbody tr').length, document.querySelectorAll('#ov-map .leaflet-marker-icon').length]")
    wells = sum(w["in_missouri"] for w in WELL.values())
    check(f"overview: and the layer on the map has its {wells} wells in the answer, on the map and in the list",
          "not available" not in visit.words("#ov-answer-body") and "not available right now" not in visit.words("#ov-key-body") and shown[0] == wells and shown[1] >= wells, [shown, visit.words("#ov-answer-body")])
    visit.shot("loading-again-overview-1440")
    visit.close()
    visit = Visit(browser, base, errors, "overview", files={"lake_groups.json": None})
    first = missing()
    visit.ctx.unroute("**/data/lake_groups.json*")
    visit.go("about")
    visit.go("overview")
    visit.page.wait_for_timeout(1500)
    check("overview: the same when only the group totals were blocked", len(first) == 2 and not missing(), [first, missing()])
    visit.close()
    visit = Visit(browser, base, errors, "groups?id=district_mvs", files={"lakes.geojson": None})
    first = visit.words(".lg-chosen")
    visit.ctx.unroute("**/data/lakes.geojson*")
    visit.go("about")
    visit.go("groups")
    visit.page.wait_for_timeout(1000)
    check("groups: lakes blocked alone, its list names them once the visitor is back", "Mark Twain Lake" not in first and "Mark Twain Lake" in visit.words(".lg-chosen"), [first, visit.words(".lg-chosen")])
    visit.close()


# ---- What the Overview says -------------------------------------------------------------------------

def overview(browser, base, errors):
    groups = {g["group_id"]: g for g in read("lake_groups.json")["data"]}
    upper = groups["upper_missouri"]
    visit = Visit(browser, base, errors, "overview?layer=lakes")
    page = visit.page
    line = visit.words('.ov-plate[data-plate="3"]')
    want = f"Upper Missouri River reservoirs: {upper['pct_full']:.1f}% of {upper['capacity_af'] / 1e6:.1f} million acre-feet" + ("" if upper["as_of"] == groups["statewide"]["as_of"] else f", {day_words(upper['as_of'], year=False)}")
    check(f"its Lake groups line has \"{want}\"", want in line, line)
    asks = dict(page.eval_on_selector_all(f"{visit.view} .at-next a", "(all) => all.map((a) => [a.firstChild.textContent.trim(), a.getAttribute('href')])"))
    check("its questions do not send away the one it answers itself", not [q for q in asks if q.startswith("Which rivers are lowest")] and "#/streamflow?condition=Much+below+normal" in asks.values(), asks)

    def card(layer, record):
        page.select_option("#ov-layer", layer)
        page.wait_for_selector(f'#ov-table-{layer} .hub-row-button[data-id="{record}"]', timeout=LOAD_MS)
        page.evaluate("(css) => document.querySelector(css).click()", f'#ov-table-{layer} .hub-row-button[data-id="{record}"]')
        page.wait_for_timeout(600)
        return visit.words(".leaflet-popup")
    level = {f["properties"]["lake_id"]: f["properties"] for f in LAKES["features"]}
    for lake in ("TANY", "BAGL"):
        said, record = card("lakes", lake), level[lake]
        above = record["ft_above_cons_top"]
        want = f"{record['elev_ft']:,.2f} ft above sea level" if above is None else f"{abs(above):.2f} ft {'below' if above < 0 else 'above'} the top of the conservation pool"
        check(f"{record['lake_name']}'s card: percent full not available, and its level is {want}", "Percent full not available" in said and "not available full" not in said and want in said, said)
        visit.shot(f"overview-{lake}-1440")
    boone = read("drought_by_county.json")["data"]["29019"]
    said = card("drought", "29019")
    check("a county's drought index has its scale", f"{boone['dsci']:,} of 500" in said, said)

    for layer, key, nothing in (("groundwater", "trend", TREND_NAMES[3]), ("streamflow", "condition", "Not ranked")):
        page.select_option("#ov-layer", layer)
        page.wait_for_selector(f"#ov-table-{layer} tbody tr", timeout=LOAD_MS)
        last = []
        for _ in range(2):
            cells = page.evaluate("""([id, key]) => { const t = document.querySelector(`#ov-table-${id} table`), at = t.querySelector(`button[data-key="${key}"]`).closest("th").cellIndex;
                return [...t.tBodies[0].rows].map((r) => r.cells[at].textContent.trim()); }""", [layer, key])
            n = cells.count(nothing)
            last.append(0 < n < len(cells) and set(cells[-n:]) == {nothing})
            page.evaluate("([id, key]) => document.querySelector(`#ov-table-${id} button[data-key=\"${key}\"]`).click()", [layer, key])
        check(f"its list of {layer}: \"{nothing}\" comes last, sorted either way", last == [True, True], last)
    visit.go("drought")
    asks = dict(page.eval_on_selector_all(f"{visit.view} .at-next a", "(all) => all.map((a) => [a.textContent.replace(/\\s+/g, ' ').trim(), a.getAttribute('href')])"))
    check("Drought's question about the lowest rivers opens the Overview, where that is a heading", [h for q, h in asks.items() if q.startswith("Which rivers are lowest")] == ["#/overview"], asks)

    # A county clicked on the map: the card names it, and neither its label nor the one under the pointer does too.
    page.evaluate("document.querySelector('.view--drought .hub-map').scrollIntoView({ block: 'center' })")
    frame = page.evaluate("(view) => { const b = document.querySelector(view + ' .hub-map').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; }", visit.view)
    page.mouse.move(*frame)
    page.wait_for_timeout(300)
    labels = lambda: page.eval_on_selector_all(f"{visit.view} .leaflet-tooltip", "(all) => all.map((t) => t.textContent)")   # noqa: E731
    hovered = labels()
    page.mouse.click(*frame)
    page.mouse.move(frame[0] + 2, frame[1] + 2, steps=2)
    page.wait_for_timeout(400)
    name = visit.words("#drought-details-title")
    check(f"Drought: {name} has a label under the pointer, and once clicked only its card names it on the map", len(hovered) == 1 and hovered[0].startswith(name) and labels() == [] and name in visit.words(".leaflet-popup"), [hovered, labels()])
    visit.shot("drought-clicked-1440")
    page.click(f"{visit.view} .leaflet-popup-close-button")
    page.wait_for_timeout(500)
    page.mouse.move(frame[0] + 3, frame[1] + 3, steps=2)
    page.wait_for_timeout(300)
    check("Drought: with the card closed, its label is back, once", len(labels()) == 1 and labels()[0].startswith(name), labels())

    visit.go("about")
    text = visit.words()
    gone = [w for w in ("evidence board", "drawdown screening", "an end use", "Open a saved survey file") if w in text]
    check("About names no part of the old survey report", not gone, gone)
    render = (REPO / "site/js/render.js").read_text(encoding="utf-8")
    parts = re.findall(r'\{ no: "([1-6A-E])", id: "[\w-]+", title: "([^"]+)"', render)
    missing = [f"{no}, {title}" for no, title in parts if f"{no}, {title}" not in text]
    check(f"About names the report's {len(parts)} sections and appendices as the report does", len(parts) == 11 and not missing, missing)
    check("About says what the two pools and an acre-foot are", "Conservation pool, flood pool and acre-foot" in text and "about 325,851 gallons" in text)
    visit.close()


# ---- A reader's own spacing and colors ----------------------------------------------------------------

def reader(browser, base, errors):
    visit = Visit(browser, base, errors, "streamflow", size=(1280, 800))
    name = "() => { const words = document.createRange(); words.selectNodeContents(document.querySelector('.at-mark__name')); const head = document.querySelector('.at-cloth').getBoundingClientRect(); return [words.getBoundingClientRect().top, head.bottom - document.querySelector('.at-mark__sub').getBoundingClientRect().bottom, head.height]; }"
    plain = visit.page.evaluate(name)
    visit.page.add_style_tag(content="* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }")
    visit.page.wait_for_timeout(300)
    spaced = visit.page.evaluate(name)
    check("with a reader's own text spacing (WCAG 1.4.12) the site's name is whole, inside its header, which is 58 px tall without it",
          plain[2] == 58 and plain[0] >= 0 and spaced[0] >= 0 and spaced[1] >= 0, [plain, spaced])
    visit.shot("spacing-1280")
    visit.close()
    visit = Visit(browser, base, errors, "streamflow", size=(1280, 800))
    look = "(css) => { const s = getComputedStyle(document.querySelector(css)); return [s.appearance, s.backgroundImage]; }"
    visit.page.emulate_media(forced_colors="active", color_scheme="dark")
    for tab, css in (("streamflow", f"{visit.view} select.at-blank"), ("survey", ".view--survey .sv-sentence select.at-blank")):
        if tab == "survey":
            visit.page.evaluate("() => { location.hash = '#/survey'; }")
            visit.page.wait_for_selector(css, timeout=LOAD_MS)
        got = visit.page.evaluate(look, css)
        check(f"in a high contrast theme the menus in {tab}'s sentence have the browser's own arrow, not a navy drawing", got == ["auto", "none"], got)
        visit.shot(f"contrast-{tab}-1280")
    got = visit.page.evaluate("(css) => { const b = document.querySelector(css); return [getComputedStyle(b).backgroundImage, getComputedStyle(b, '::after').content]; }", ".view--survey button.sv-blank")
    check("and so has the survey's list of months", got == ["none", '"\u25be"'], got)
    visit.close()

    # Drawdown: its header and the numbers in its sentence, with the same spacing.
    ctx = browser.new_context(viewport={"width": 1280, "height": 800}, service_workers="block")
    ctx.route(lambda url: not url.startswith((base, "data:", "blob:")), lambda route: route.abort())
    page = ctx.new_page()
    page.goto(f"{base}drawdown/index.html#/site?lat=37.75&lon=-94.35", timeout=LOAD_MS)
    page.wait_for_timeout(1000)
    ui_check.accept_agreement(page)
    page.wait_for_function("() => [...document.querySelectorAll('.dial .num')].some((n) => n.value && n.offsetWidth)", timeout=LOAD_MS)
    page.wait_for_timeout(1500)
    parts = """() => ({ heads: ['.bind', '.mast'].map((css) => { const box = document.querySelector(css).getBoundingClientRect();
          return [Math.round(box.height), [...document.querySelectorAll(css + ' :is(a, b, input, .fresh)')].filter((n) => n.offsetWidth).every((n) => { const b = n.getBoundingClientRect(); return b.top >= box.top - 0.5 && b.bottom <= box.bottom + 0.5; })]; }),
        cut: [...document.querySelectorAll('.dial .num')].filter((n) => n.offsetWidth && n.scrollWidth > n.clientWidth).map((n) => n.value) })"""
    plain = page.evaluate(parts)
    page.add_style_tag(content="* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }")
    page.wait_for_timeout(500)
    spaced = page.evaluate(parts)
    check("Drawdown with that spacing: its two header lines hold their words, and every number in its sentence is whole", [h[0] for h in plain["heads"]] == [46, 46]
          and all(h[1] for h in spaced["heads"]) and not spaced["cut"] and not plain["cut"], [plain, spaced])
    if SHOTS:
        page.screenshot(path=str(SHOTS / "spacing-drawdown-1280.png"))
    ctx.close()


def side_files(browser, base, errors):
    """The smaller files a drawn tab can lack, and Lake groups: the true reason, and another try."""
    for tab, name, place, without, after in (
            ("drought", "drought_state.json", ".drought-trend", "The weekly statewide file could not be loaded. The county map and table do not need it.", "weeks."),
            ("lakes", "lake_groups.json", ".hub-headline", "The lake group file could not be loaded. Each lake's own reading is on the map and in the table.", "percent full"),
            ("groups", "lake_groups.json", ".lg-answer", "The lake group file could not be loaded. The Lakes tab may still list single lakes.", "percent full")):
        visit = Visit(browser, base, errors, f"{tab}{'?id=missouri_only' if tab == 'groups' else ''}", files={name: None})
        text = visit.words()
        check(f"{tab}: {name} blocked, it says it could not be loaded, and never that it is not published", without in visit.words(place) and "not published" not in text, visit.words(place))
        visit.shot(f"loading-{tab}-{name.split('.')[0]}-1440")
        if tab == "groups":
            key = visit.words(".lg-key")
            check("groups: its key counts nothing rather than zero groups", key.count("not available") >= 7 and not re.search(r"\b0\b(?! percent)", key.replace("50", "")), key)
        visit.ctx.set_offline(True)
        held = press_again(visit, place)
        check(f"{tab}: offline, it says that there is no connection", "There is no internet connection, and this device has no saved copy of the" in visit.words(place) and "hub-again" in held, [visit.words(place), held])
        visit.ctx.set_offline(False)
        visit.ctx.unroute(f"**/data/{name}*")
        held = press_again(visit, place)
        whole = lambda: after in visit.words(place) and not visit.page.query_selector(f"{visit.view} .hub-again") and "could not be loaded" not in visit.words()   # noqa: E731
        check(f"{tab}: the button brings it once the file is back, and the keyboard goes to its heading", whole() and held.strip().endswith("-title"), [held, visit.words(place)])
        if tab == "groups":
            check("groups: and the group its link asked for is chosen", visit.words("#groups-details-title") == "Lakes in Missouri" and visit.page.evaluate("location.hash") == "#/groups?id=missouri_only", visit.words("#groups-details-title"))
        visit.shot(f"loaded-{tab}-{name.split('.')[0]}-1440")
        visit.close()
        visit = Visit(browser, base, errors, tab, files={name: None})
        visit.ctx.unroute(f"**/data/{name}*")
        visit.go("about")
        visit.go(tab)
        visit.page.wait_for_timeout(1500)
        check(f"{tab}: so does leaving and returning", whole(), visit.words(place))
        if tab == "drought":
            check("drought: with the statewide share in the answer", "not available" not in visit.words(".hub-headline") and "not available" not in visit.words(".hub-summary"), visit.words(".hub-headline"))
        visit.close()


# ---- Names of ranks and trends, and their order -----------------------------------------------------

CLASSES = ["Much below normal", "Below normal", "Normal", "Above normal", "Much above normal"]
# Each map symbol whose middle another symbol covers, as [its title, the title on top].
COVERED = """(view) => { const map = document.querySelector(view + " .hub-map"), frame = map.getBoundingClientRect(), out = [];
  for (const el of map.querySelectorAll(".hub-symbol")) { const b = el.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2;
    if (x < frame.left || x > frame.right || y < frame.top || y > frame.bottom) continue;
    const top = document.elementsFromPoint(x, y).map((e) => e.closest(".hub-symbol")).find(Boolean);
    if (top && top !== el) out.push([el.title, top.title]); }
  return out; }"""


def names(browser, base, errors):
    visit = Visit(browser, base, errors, "groundwater")
    visit.page.click(f"{visit.view} .hub-sort[data-key=percentile_class]")
    column = [r["Compared with past years"] for r in visit.table()]
    want = [name for name in CLASSES for w in WELL.values() if w["percentile_class"] == name]
    check("the wells' comparison sorts from much below to much above normal, blanks last", column == want + ["not available"] * (len(WELL) - len(want)), column[::20])
    saved = {r["Well ID"]: r.get("Percentile (low means deeper)") for r in visit.csv()}
    check("the wells' CSV has the percentile", saved == {w["id"]: "" if w["percentile"] is None else str(w["percentile"]) for w in WELL.values()}, list(saved.items())[:5])
    text = visit.page.evaluate("document.body.innerText") + " ".join(visit.page.eval_on_selector_all("option", "(all) => all.map((o) => o.textContent)"))
    check("Groundwater calls it \"No 30-day trend\" everywhere", "ot enough data" not in text and "No 30-day trend" in text)
    named = {w["name"]: trend_now(w, WELLS["metadata"]["data_date"]) for w in WELL.values()}
    for size in ui_check.SIZES:
        visit.page.set_viewport_size({"width": size[0], "height": size[1]})
        visit.page.evaluate("window.scrollTo(0, 0)")
        visit.page.wait_for_timeout(900)
        covered = visit.page.evaluate(COVERED, visit.view)
        under = [pair for pair in covered if named[pair[0]] in ("Rising", "Falling") and named[pair[1]] not in ("Rising", "Falling")]
        check(f"Groundwater's map at {size[0]}: no rising or falling arrow has its middle under a dot or a bar", covered and not under, under)
    visit.page.set_viewport_size({"width": 1440, "height": 900})
    for end, words in ((0, "at or near the lowest on record for this date"), (100, "at or near the highest on record for this date")):
        well = next((w for w in WELL.values() if w["percentile"] == end), None)
        if well:
            visit.go(f"groundwater?id={well['id']}")
            said = visit.words(".gw-compared")
            check(f"a well at percentile {end} reads in words", said == f"Compared with past years: {well['percentile_class']}, {words} (low means deeper).", said)
    visit.shot("names-well-1440")

    # At St. Louis the flow beside those words is a long number, so they have the least room.
    files = {"streamgages.geojson": changed(GAGES, **{"USGS-07010000": {"percentile": 0, "percentile_class": "Much below normal"}, "USGS-06893000": {"percentile": 100, "percentile_class": "Much above normal"}})}
    visit.close()
    for size in ui_check.SIZES:
        visit = Visit(browser, base, errors, "streamflow?id=USGS-07010000", files=files, size=size)
        said, gaps = [], []
        for gage in ("USGS-07010000", "USGS-06893000"):
            visit.go(f"streamflow?id={gage}")
            said.append(visit.words(".pp-card__words"))
            gaps.append(visit.page.evaluate("""(view) => { const box = (css) => { const r = document.createRange(); r.selectNodeContents(document.querySelector(view + css)); return r.getBoundingClientRect(); };
                return Math.round(box(" .sf-latest").top - box(" .pp-card__words > span").bottom); }""", visit.view))
            visit.shot(f"names-end-{gage}-{size[0]}")
        check(f"at {size[0]} a gage at percentile 0 or 100 reads in words, and names the date once", said == ["Much below normal: at or near the lowest on record for this date.", "Much above normal: at or near the highest on record for this date."], said)
        check(f"at {size[0]} those words keep clear of the latest reading under them", all(gap >= 6 for gap in gaps), gaps)
        if size != ui_check.SIZES[-1]:
            visit.close()
    for reason, gage in (("fewer than 10 complete years of record", next(g for g in GAGE.values() if g["percentile"] is None and g["flow_kind"] == "daily mean" and g["id"][5:] not in LOW_FLOWS)),
                         ("USGS gives no percentile for this date", next((g for g in GAGE.values() if g["percentile"] is None and g["flow_kind"] == "daily mean" and g["id"][5:] in LOW_FLOWS), None))):
        if gage:
            visit.go(f"streamflow?id={gage['id']}")
            check(f"{gage['name']} has no rank: {reason}", visit.words(".pp-card__words") == f"Not ranked: {reason}.", visit.words(".pp-card__words"))
    last = visit.page.evaluate("() => { const s = document.getElementById('streamflow-filter-condition'); const o = s.options[s.options.length - 1]; s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); return o.textContent; }")
    sentence = visit.page.evaluate("(view) => { const s = document.getElementById('streamflow-blank-condition'); return s.options[s.selectedIndex].textContent; }", visit.view)
    unranked = sum(g["percentile_class"] not in CLASSES for g in GAGE.values())
    check("gages with no rank come last in the list, and the sentence says \"no rank for the date\"", last == f"Not ranked, {unranked} streamgages" and sentence == "no rank for the date" and len(visit.table()) == unranked, [last, sentence])
    visit.close()

    # Two Mile Creek at Ladue, dry most of the year: counted in its own file, over the year the chart shows.
    series = read("history/gages/USGS-07010061.json")["series"]
    start = str(date.fromisoformat(series[-1][0]) - timedelta(days=365))
    dry = sum(value is not None and value <= 0 for day, value in series if day >= start)
    visit = Visit(browser, base, errors, "streamflow?id=USGS-07010061")
    chart = f"{visit.view} .hub-details .hub-chart"
    visit.page.wait_for_selector(chart)
    before = visit.words(".hub-chart__note")
    visit.page.click(f"{chart}__controls button")
    after = visit.words(".hub-chart__note")
    check(f"a log chart counts the {dry} days of zero flow it cannot draw", dry > 1 and "log scale;" not in before and f"{dry} days with zero flow can't be drawn on a log scale; those gaps are readings, not missing data." in after, [before, after])
    visit.page.evaluate("(css) => document.querySelector(css).scrollIntoView()", chart)
    visit.shot("names-log-1440")
    visit.close()
    visit = Visit(browser, base, errors, "overview")
    for layer in ("streamflow", "groundwater"):
        visit.page.select_option("#ov-layer", layer)
        visit.page.wait_for_timeout(1200)
        text = visit.page.evaluate("document.body.innerText")
        check(f"Overview with {layer}: the same names", "ot enough data" not in text and "not ranked flow" not in text)
    visit.close()


# ---- Less drawing for the same picture ------------------------------------------------------------

# Counts how often the maps lay out their place names (js/basemap.js). A copy of the site without the base map file has
# only the state names, which are laid out at the same moments as the towns' and lakes'.
COUNT_NAMES = """() => { window.painted = 0; const was = window.basemapStateNames;
  window.basemapStateNames = (...args) => { const names = was(...args), place = names.place; names.place = () => { window.painted += 1; return place(); }; return names; }; }"""
# format.js and Intl beside toLocaleString, for many values: the first few that differ.
SAME_TEXT = """() => { const wrong = [], say = (...all) => { if (all[1] !== all[2]) wrong.push(all.join(" | ")); };
  const values = [0, -0, 0.004, -0.57, 0.1234, 5, 36.6, 99.949, 123.45, 999.5, 1234.5, -4321.25, 449000, 1e7];
  for (const v of values) { for (const d of [0, 1, 2]) say(`number ${v} ${d}`, HubUI.number(v, d), v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }));
    const a = Math.abs(v), d = a === 0 ? 0 : a < 0.01 ? 4 : a < 1 ? 3 : a < 100 ? 2 : a < 1000 ? 1 : 0;
    say(`cell ${v}`, formatCell("x", v, true), v.toLocaleString("en-US", { maximumFractionDigits: d })); }
  for (let i = 0; i < 400; i += 13) { const t = new Date(Date.UTC(2026, 0, 1 + i, i % 24)), day = t.toISOString().slice(0, 10), noon = new Date(day + "T00:00:00Z");
    say(`day ${day}`, dayText(day), noon.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }));
    say(`date ${day}`, HubUI.longDate(day), noon.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }));
    say(`time ${day}`, formatTime(t.toISOString()), t.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Chicago" }) + " Central"); }
  return wrong; }"""


def drawing(browser, base, errors):
    visit = Visit(browser, base, errors, "about")
    wrong = visit.page.evaluate(SAME_TEXT)
    check("numbers, dates and times read exactly as the browser's own formatting writes them", not wrong, wrong[:5])
    visit.page.evaluate(COUNT_NAMES)
    visit.go("streamflow")
    visit.page.wait_for_function("() => window.painted > 0", timeout=LOAD_MS)
    visit.page.wait_for_timeout(2500)
    settled = lambda: (visit.page.wait_for_timeout(1500), visit.page.evaluate("() => { const n = window.painted; window.painted = 0; return n; }"))[1]   # noqa: E731
    opened = settled()
    boxes = visit.page.evaluate("""(view) => { const f = document.querySelector(view + " .hub-map").getBoundingClientRect();
        return [...document.querySelectorAll(view + " .hub-symbol")].map((el) => el.getBoundingClientRect()).map((b) => [b.left + b.width / 2, b.top + b.height / 2])
          .filter(([x, y]) => x > f.left + 60 && x < f.right - 60 && y > f.top + 60 && y < f.bottom - 60).slice(0, 12); }""", visit.view)
    for x, y in boxes:
        visit.page.mouse.move(x, y)
        visit.page.wait_for_timeout(120)
    hovered = settled()
    check(f"pointing at {len(boxes)} gages one after another lays out no place name again", opened > 0 and len(boxes) == 12 and hovered == 0, [opened, hovered])
    visit.page.mouse.move(5, 5)
    visit.page.click(f"{visit.view} .leaflet-control-zoom-in")
    check("a zoom still lays them out", settled() > 0)
    visit.page.select_option("#streamflow-blank-condition", index=1)
    check("and so does a filter", settled() > 0)

    visit.go("streamflow")
    visit.page.evaluate("document.querySelector('#view-streamflow .hub-clear').click()")
    visit.page.click(f"{visit.view} .hub-sort[data-key=county]")
    order = [r["id"] for r in visit.table()]
    key = lambda word: [int(part) if part.isdigit() else part.casefold() for part in re.split(r"(\d+)", re.sub(r"[^\w ]", "", word))]   # noqa: E731
    counties = [GAGE[gage]["county"] or "" for gage in order]
    check("the county column sorts by county, blanks last", sorted(order) == sorted(GAGE) and counties == sorted((c for c in counties if c), key=key) + [c for c in counties if not c], counties[:12])

    visit.go("lakes")
    visit.page.evaluate("""(view) => { window.placed = 0; const pane = document.querySelector(view + " .leaflet-at-labels-pane");
        new MutationObserver((all) => { if (all.some((r) => [...r.removedNodes].some((n) => n.textContent.includes("Truman")))) window.placed += all.filter((r) => [...r.removedNodes].some((n) => n.textContent.includes("Truman"))).length; }).observe(pane, { childList: true, subtree: false }); }""", visit.view)
    for option in ("1wk", "1mo", "1yr", "today"):
        visit.page.evaluate("window.placed = 0")
        visit.page.select_option("#lakes-blank-date", option)
        visit.page.wait_for_timeout(700)
        placed = visit.page.evaluate("window.placed")
        check(f"Lakes, {option}: the names are placed once for the new date", placed == 1, placed)
    visit.close()


PARTS = {"low_flow": low_flow, "days": days, "january": january, "old": old, "filters": filters, "loading": loading, "overview": overview, "reader": reader, "names": names, "drawing": drawing}


def main():
    wanted = [name for name in PARTS if name in sys.argv[1:]] or list(PARTS)
    errors = []
    server = ui_check.serve()
    base = f"http://127.0.0.1:{server.server_address[1]}/"
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for name in wanted:
            try:
                PARTS[name](browser, base, errors)
            except Exception as error:  # noqa: BLE001 (a part that cannot run is a failed check, and the rest still run)
                check(f"{name} ran to its end", False, error)
        browser.close()
    server.shutdown()
    check("no browser error and no request to another website", not errors, errors[:5])
    failed = [name for name, ok in RESULTS if not ok]
    print(f"{len(RESULTS) - len(failed)} of {len(RESULTS)} checks passed.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
