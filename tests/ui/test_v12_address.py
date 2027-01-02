#!/usr/bin/env python3
"""
Browser test of what the page's address remembers (version 1.2).

It serves site/ on a free local port and uses the tabs in Chromium the way a visitor does:

  filters    on Streamflow, Groundwater, Lakes and Drought a choice in the sentence (on Lakes the date too), a search and a
             chosen record are written in the address; the address opened in a new page shows the same rows, the same
             sentence and the same record; Clear filters takes the filters out; names and values that don't exist are
             ignored. Lake groups: the same for the kind of group, the comparison and the chosen group.
  tabs       coming back by a tab's own link keeps what it showed and says so in the address; a link to a record alone
             leaves the filters; Back and Forward go to the tabs they went to before, and Back from a link with a filter,
             a date or a record takes it away again; data that arrive after the visitor has left never change another tab's address.
  survey     a finished survey's scenario is in the address; opened in a new page the form matches, the status says so and
             nothing has run; a link with only a point still fills in only the point; a point that can't be used is said,
             also one in Kansas, and no longer said once the address is mended; back from Drawdown, whose link names only
             the point, the address says the whole scenario again.
  away       a survey that finishes while the visitor is on another tab: Back (also after a reload, or to a step opened while
             it ran) brings the form, the address and the results of that survey, and keeps what was typed since; a link to
             the earlier scenario still fills the form in.
  values     a link with values the form can't take says which, or why the survey can't run; commas in an amount are read;
             a point that can't be used is also said right under the point, in the first screen, and only as long as it holds.

Run from the top folder of the repository:
    python3 tests/ui/test_v12_address.py [--only filters tabs survey away values]
Prints PASS or FAIL per check. Exit status 0 means every check passed. Needs Python Playwright with Chromium.
"""

import argparse
import json
import sys
from pathlib import Path
from urllib.parse import quote_plus

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO), str(REPO / "scripts"), str(REPO / "tests" / "ui")]
import ui_check  # noqa: E402  (the shared server and agreement click)
from playwright.sync_api import sync_playwright  # noqa: E402
from test_survey_handoff import copy_analysis  # noqa: E402
from test_v12_survey import FIXTURES, RESULTS, answer_from, check  # noqa: E402  (the recorded services, PASS and FAIL lines)

WAIT_MS = 240000
# A tab's records are in its table, and it is the open tab.
DRAWN = "(tab) => location.hash.startsWith('#/' + tab) && document.querySelectorAll(`#${tab}-table tbody tr[data-id]`).length > 0"
# What a tab shows: its rows, the count line, the words of its sentence's choices, and the chosen record's name and row.
SHOWS = """(tab) => { const view = document.querySelector(`#view-${tab}`), text = (n) => (n ? n.textContent.trim() : "");
  return { rows: [...view.querySelectorAll(`#${tab}-table tbody tr[data-id]`)].map((r) => r.dataset.id).sort(), count: text(view.querySelector(".hub-count")),
    sentence: [...view.querySelectorAll(`select[id^="${tab}-blank-"]`)].map((s) => text(s.selectedOptions[0])), search: (view.querySelector(`#${tab}-search`) || {}).value || "",
    chosen: text(view.querySelector(`#${tab}-details-title`)), marked: [...view.querySelectorAll("tr.is-selected")].map((r) => r.dataset.id) }; }"""


def open_page(context, base, address):
    """The address in a page of its own, as when it is pasted."""
    page = context.new_page()
    page.goto(base + "index.html" + address)
    ui_check.accept_agreement(page)
    return page


def open_tab(context, base, tab, settings=""):
    page = open_page(context, base, f"#/{tab}{settings}")
    page.wait_for_function(DRAWN, arg=tab, timeout=60000)
    page.wait_for_timeout(300)
    return page


def address(page):
    return page.evaluate("location.hash")


def choose(page, tab, key):
    """Choose one of the sentence's own choices for one filter (the second, or Missouri's lakes)."""
    blank = page.locator(f"#{tab}-blank-{key}")
    blank.select_option(index=1 if key == "where" else 2)
    page.wait_for_timeout(150)
    return blank.input_value()


def filters(context, base):
    for tab, keys, search in (("streamflow", ["basin"], "river"), ("groundwater", ["aquifer"], "a"), ("lakes", ["basin", "where", "date"], ""), ("drought", ["division"], "")):
        page = open_tab(context, base, tab)
        chosen = {key: choose(page, tab, key) for key in keys}
        if search and page.locator(f"#{tab}-search").count():
            page.fill(f"#{tab}-search", search)
            page.wait_for_timeout(500)
        else:
            search = ""
        page.locator(f"#{tab}-table tbody tr[data-id] button").first.click()
        page.wait_for_timeout(800)
        shown, copied = page.evaluate(SHOWS, tab), address(page)
        said = page.evaluate("Object.fromEntries(new URLSearchParams(location.hash.split('?')[1]))")
        wanted = {**chosen, "id": shown["marked"][0], **({"q": search} if search else {})}
        check(f"{tab}: the address names the filters, the search and the record", said == wanted, (said, wanted))
        other = open_tab(context, base, tab, copied[len(tab) + 2:])
        again = other.evaluate(SHOWS, tab)
        for _ in range(20):   # a chosen record's details may take a moment
            if again == shown:
                break
            other.wait_for_timeout(250)
            again = other.evaluate(SHOWS, tab)
        check(f"{tab}: the address in a new page shows the same rows, sentence and record",
              again == shown and "of the" in shown["count"] and address(other) == copied, ({key: (shown[key], again[key]) for key in shown if shown[key] != again[key]}, address(other)))
        other.close()
        if page.locator(f"#view-{tab} .hub-clear").is_visible():
            page.click(f"#view-{tab} .hub-clear")
            date = f"date={chosen['date']}&" if "date" in chosen else ""   # not a filter
            check(f"{tab}: Clear filters leaves only the record{' and the date' if date else ''} in the address", address(page) == f"#/{tab}?{date}id={shown['marked'][0]}", address(page))
        page.close()
    groups(context, base)
    page = open_tab(context, base, "streamflow", "?county=Atlantis&basin=&color=red")
    shown = page.evaluate(SHOWS, "streamflow")
    check("names and values that don't exist are ignored: every gage is shown", shown["count"].startswith("Showing all") and address(page) == "#/streamflow", (shown["count"], address(page)))
    page.close()
    page = open_tab(context, base, "lakes", "?date=2yr")
    check("a date that doesn't exist is ignored: the lakes are shown as they are today", page.input_value("#lakes-blank-date") == "today" and address(page) == "#/lakes", address(page))
    page.close()


# What Lake groups shows: the sentence, the bars' words, the table's rows and the chosen group.
GROUPS = """() => { const view = document.querySelector("#view-groups"), texts = (selector) => [...view.querySelectorAll(selector)].map((n) => n.textContent.replace(/\\s+/g, " ").trim());
  return { sentence: [...view.querySelectorAll("select[id^=groups-blank-]")].map((s) => s.value), bars: texts("button.lg-bar"), rows: texts("#groups-table tbody tr"), title: texts("#groups-details-title"),
    marked: [...view.querySelectorAll("button.lg-bar[aria-pressed=true]")].map((b) => b.dataset.id) }; }"""


def groups(context, base):
    page = open_page(context, base, "#/groups")
    page.wait_for_selector("#view-groups button.lg-bar")
    usual = page.evaluate(GROUPS)
    page.select_option("#groups-blank-type", "River basin")
    page.select_option("#groups-blank-compare", "6mo")
    page.locator("#view-groups button.lg-bar").nth(1).click()
    shown, copied = page.evaluate(GROUPS), address(page)
    check("groups: the address names the kind of group, the comparison and the chosen group",
          copied == f"#/groups?type=River+basin&compare=6mo&id={shown['marked'][0]}" and len(shown["bars"]) < len(usual["bars"]), copied)
    other = open_page(context, base, copied)
    other.wait_for_selector("#view-groups button.lg-bar[aria-pressed=true]")
    again = other.evaluate(GROUPS)
    check("groups: the address in a new page shows the same", again == shown and address(other) == copied, ({key: (shown[key], again[key]) for key in shown if shown[key] != again[key]}, address(other)))
    other.close()
    page.select_option("#groups-blank-type", "")
    page.select_option("#groups-blank-compare", "1yr")
    check("groups: the usual choices are left out of the address", address(page) == f"#/groups?id={shown['marked'][0]}" and page.evaluate(GROUPS)["bars"] == usual["bars"], address(page))
    page.close()
    page = open_page(context, base, "#/groups?type=Oceans&compare=2yr")
    page.wait_for_selector("#view-groups button.lg-bar")
    check("groups: values that don't exist are ignored", page.evaluate(GROUPS) == usual and address(page) == "#/groups", address(page))
    page.close()


def tabs(context, base):
    def go(page, tab, settings=""):
        page.evaluate("(hash) => { location.hash = hash; }", f"#/{tab}{settings}")
        page.wait_for_function("(tab) => !(document.querySelector(`#view-${tab}`) || { hidden: true }).hidden", arg=tab)
        page.wait_for_timeout(400)

    page = open_tab(context, base, "streamflow")
    basin = choose(page, "streamflow", "basin")
    rows = page.evaluate(SHOWS, "streamflow")["rows"]
    kept = address(page)
    page.click("a[href='#/about']")
    page.wait_for_timeout(400)
    page.click("a[href='#/streamflow']")
    page.wait_for_timeout(600)
    check("a tab's own link keeps its filter, and the address says so", address(page) == kept and basin and page.evaluate(SHOWS, "streamflow")["rows"] == rows, (kept, address(page)))
    page.go_back()
    page.wait_for_timeout(300)
    check("Back goes to the tab before", address(page) == "#/about", address(page))
    page.go_forward()
    page.wait_for_timeout(400)
    check("Forward returns to the filtered tab", address(page) == kept, address(page))
    go(page, "streamflow", f"?id={rows[0]}")
    shown = page.evaluate(SHOWS, "streamflow")
    check("a link to a record alone leaves the filters", shown["rows"] == rows and shown["marked"] == [rows[0]] and address(page) == f"{kept}&id={rows[0]}", address(page))

    go(page, "lakes")
    page.wait_for_function(DRAWN, arg="lakes", timeout=60000)
    page.locator("#lakes-table tbody tr[data-id] button").first.click()
    lake = address(page)
    go(page, "drought")
    go(page, "lakes")
    check("a lake still shown is still in the address", "id=" in lake and address(page) == lake, (lake, address(page)))
    go(page, "groups")
    page.wait_for_selector("#view-groups button[data-id]")
    page.locator("#view-groups button[data-id]").nth(1).click()
    group = address(page)
    go(page, "about")
    go(page, "groups")
    check("a lake group still shown is still in the address", "id=" in group and address(page) == group, (group, address(page)))

    # A link that brings a filter, opened from the tab itself, then Back and Forward.
    for tab, settings, drawn in (("streamflow", f"?basin={quote_plus(basin)}", SHOWS), ("lakes", "?where=Missouri&date=1yr", SHOWS), ("groups", "?type=River+basin&compare=1mo", GROUPS)):
        other = open_page(context, base, f"#/{tab}")
        other.wait_for_selector(f"#{tab}-table tbody tr[data-id]")
        see = lambda: other.evaluate(drawn, tab) if drawn is SHOWS else other.evaluate(drawn)
        before = see()
        go(other, tab, settings)
        filtered = see()
        other.go_back()
        other.wait_for_timeout(500)
        back = see()
        check(f"{tab}: Back from a link with {settings[1:]} shows what was shown before, under its own address", back == before != filtered and address(other) == f"#/{tab}",
              (address(other), {key: (len(before[key]), len(back[key])) for key in before if before[key] != back[key]}))
        other.go_forward()
        other.wait_for_timeout(500)
        check(f"{tab}: Forward shows the link's choices again", see() == filtered and address(other) == f"#/{tab}{settings}", address(other))
        other.close()

    # Nothing chosen, another tab, a link that names a record, then Back twice: nothing is chosen again.
    for tab, drawn in (("streamflow", SHOWS), ("lakes", SHOWS), ("drought", SHOWS), ("groups", GROUPS)):
        other = open_page(context, base, f"#/{tab}")
        other.wait_for_selector(f"#{tab}-table tbody tr[data-id]")
        other.wait_for_timeout(300)
        see = lambda: other.evaluate(drawn, tab) if drawn is SHOWS else other.evaluate(drawn)
        before, panel = see(), other.evaluate("(tab) => document.querySelector(`#view-${tab} .hub-details__body`).textContent", tab)
        record = other.locator(f"#{tab}-table tbody tr[data-id]").first.get_attribute("data-id")
        go(other, "about")
        go(other, tab, f"?id={record}")
        chosen = see()
        for _ in range(2):
            other.go_back()
            other.wait_for_timeout(400)
        check(f"{tab}: Back to an address with no record shows none, and the address still names none",
              chosen["marked"] == [record] and see() == before and other.evaluate("(tab) => document.querySelector(`#view-${tab} .hub-details__body`).textContent", tab) == panel and address(other) == f"#/{tab}",
              (address(other), chosen["marked"], see()["marked"]))
        for _ in range(2):
            other.go_forward()
            other.wait_for_timeout(400)
        check(f"{tab}: and Forward shows the record again", see() == chosen and address(other) == f"#/{tab}?id={record}", (address(other), see()["marked"]))
        other.close()

    page.evaluate("history.pushState(null, '', '#/about')")
    page.reload()
    page.wait_for_selector("#app-ready", state="attached")
    go(page, "overview")
    layer = "() => document.querySelector('#ov-layer').value"
    page.select_option("#ov-layer", "drought")
    go(page, "about")
    go(page, "overview")
    check("the Overview keeps the map it showed, and the address says so", page.evaluate(layer) == "drought" and address(page) == "#/overview?layer=drought", address(page))
    page.close()
    page = open_page(context, base, "#/overview")
    page.wait_for_selector("#app-ready", state="attached")
    first = page.evaluate(layer)
    go(page, "overview", "?layer=drought")
    page.go_back()
    page.wait_for_timeout(500)
    check("Back from a link to another map returns to the first one", page.evaluate(layer) == first != "drought" and address(page) == "#/overview", (page.evaluate(layer), address(page)))
    page.close()

    # The gages arrive only after the visitor has gone on to About.
    page = context.new_page()
    waiting = []
    page.route("**/data/streamgages.geojson", lambda route: waiting.append(route))
    page.goto(base + "index.html#/about")
    ui_check.accept_agreement(page)
    go(page, "streamflow", "?basin=Atlantis")
    go(page, "about")
    for route in waiting:
        route.continue_()
    page.wait_for_function("() => document.querySelectorAll('#streamflow-table tbody tr[data-id]').length > 0")
    page.wait_for_timeout(300)
    check("data that arrive after the visitor has left don't change the address", bool(waiting) and address(page) == "#/about", address(page))
    page.close()


# The form as typed, field by field.
FORM = """() => JSON.stringify([...document.querySelectorAll("#site-form input:not([type=file]), #site-form select")].filter((n) => n.id !== "end-desc")
  .map((n) => [n.id, n.type === "checkbox" ? n.checked : n.value.replace(/,/g, "")]))"""
STATUS = "document.querySelector('#engine-status').textContent"
READY = f"() => /^(Ready|Main withdrawal|The point|The scenario|Showing)/.test({STATUS})"
IN_THE_FORM = 'The scenario in this address is in the form. It has not run yet. Choose "Run site survey".'


def survey(context, base):
    answer_from(context, json.loads((FIXTURES / "jefferson_city_live.json").read_text(encoding="utf-8")))
    page = open_page(context, base, "#/survey")
    page.wait_for_function(READY, timeout=WAIT_MS)
    page.click("#edit-scenario")
    page.fill("#lat", "38.587114")
    page.fill("#lon", "-92.17864")
    page.fill("#gpd", "2,500,000")
    page.select_option("#radius", "5")
    for month in (1, 2, 12):
        page.uncheck(f"#month-{month}")
    page.check("#drawdown")
    page.fill("#dd-depth", "900")
    page.fill("#dd-days", "120")
    page.click("#add-point")
    page.fill("#extra-0-lat", "38.60000")
    page.fill("#extra-0-lon", "-92.20000")
    page.fill("#end-desc", "My own words")
    check("nothing is written before a survey has finished", address(page) == "#/survey", address(page))
    page.click("#run")
    page.wait_for_function(f"() => /^(Survey finished|Something)/.test({STATUS})", timeout=WAIT_MS)
    copied = address(page)
    said = page.evaluate("Object.fromEntries(new URLSearchParams(location.hash.split('?')[1]))")
    wanted = {"lat": "38.58711", "lon": "-92.17864", "gpd": "2500000", "radius": "5", "trace": "30", "months": "3,4,5,6,7,8,9,10,11", "drawdown": "yes", "depth": "900", "days": "120", "more": "38.60000,-92.20000"}
    check("a finished survey's scenario is in the address, without the visitor's own words", said == wanted, said)
    page.fill("#lat", "38.58711")
    form = page.evaluate(FORM)

    asked = []
    other = context.browser.new_context(viewport={"width": 1280, "height": 800}, service_workers="block")
    other.route(lambda url: not url.startswith((base, "data:", "blob:", "about:")), lambda route: (asked.append(route.request.url), route.abort()))
    new = open_page(other, base, copied)
    new.wait_for_function(READY, timeout=WAIT_MS)
    check("opened in a new page, the form matches", new.evaluate(FORM) == form, (new.evaluate(FORM), form))
    check("and nothing has run: no report, no question to another site", new.locator("#report").is_hidden() and not asked, asked)
    check("the status says so", new.evaluate(STATUS) == IN_THE_FORM, new.evaluate(STATUS))
    new.fill("#gpd", "77")
    new.evaluate("location.hash = '#/about'")
    new.wait_for_timeout(300)
    new.go_back()
    new.wait_for_timeout(400)
    check("coming back to the same address never overwrites what was typed since", new.input_value("#gpd") == "77", new.input_value("#gpd"))
    new.evaluate("location.hash = '#/survey?lat=37.1&lon=-93.3'")
    new.wait_for_timeout(400)
    check("a link with only a point fills in only the point", new.evaluate("[document.querySelector('#lat').value, document.querySelector('#gpd').value, document.querySelector('#radius').value]") == ["37.10000", "77", "5"])
    for point, words in (("lat=51.5&lon=-93", "The point in this address (51.5, -93) can't be used."), ("lat=north&lon=-93", "The point in this address (north, -93) can't be used."),
                         ("lat=38.9&lon=-95.2&gpd=1000000", "The point in this address (38.9, -95.2) can't be used."), ("gpd=5", "This address has no withdrawal point.")):
        new.evaluate("(query) => { location.hash = '#/survey?' + query; }", point)
        new.wait_for_timeout(300)
        text = new.evaluate(STATUS)
        check(f"said in the status: {words}", text.startswith(words) and new.input_value("#lat") == "37.10000", text)
    new.evaluate("location.hash = '#/survey?lat=38&lon=-93&gpd=lots&months=13,x&radius=99&trace=-4&days=9x&more=1,&use=a,b&source=%3Cb%3E&drawdown=yes'")
    new.wait_for_timeout(400)
    filled = dict(json.loads(new.evaluate(FORM)))
    check("settings that make no sense are left at their usual values",
          (filled["gpd"], filled["radius"], filled["trace"], filled["month-1"], filled["source-type"], filled["dd-days"], filled["end-lat"], filled["drawdown"]) == ("", "2", "30", True, "not stated", "", "", True), filled)
    for settings, mended in (("&gpd=1000000&radius=2&trace=30&months=6,7,8", IN_THE_FORM), ("", "Main withdrawal point set to 38.50000, -92.00000.")):
        bad = open_page(other, base, f"#/survey?lat=38.50000&lon=92.00000{settings}")
        bad.wait_for_function(READY, timeout=WAIT_MS)
        said = bad.evaluate(STATUS)
        bad.evaluate("location.hash = location.hash.replace('lon=92', 'lon=-92')")
        bad.wait_for_timeout(400)
        check(f"once a bad address is mended the status no longer says the point can't be used ({'a scenario' if settings else 'a point'})",
              "can't be used" in said and bad.evaluate(STATUS) == mended and bad.input_value("#lon") == "-92.00000", (said, bad.evaluate(STATUS)))
        bad.evaluate("location.hash = '#/survey?lat=51&lon=-92'")
        bad.wait_for_timeout(300)
        said = bad.evaluate(STATUS)
        bad.evaluate("(hash) => { location.hash = hash; }", f"#/survey?lat=38.50000&lon=-92.00000{settings}")
        bad.wait_for_timeout(300)
        check("and when the form already holds the mended address", "can't be used" in said and "in this address is in the form." in bad.evaluate(STATUS), (said, bad.evaluate(STATUS)))
        bad.close()
    # Kansas, inside the square around Missouri: the state outline, which shows it, arrives after the address is read.
    for settings in ("&gpd=5000&radius=4", ""):
        kansas = open_page(other, base, f"#/survey?lat=38.9&lon=-95.2{settings}")
        kansas.wait_for_function(f"() => {STATUS}.includes(\"can't be used\")", timeout=WAIT_MS)
        kansas.wait_for_timeout(300)
        check(f"a point in Kansas is said on opening, and is not left in the form ({settings or 'only a point'})",
              kansas.evaluate(STATUS).startswith("The point in this address (38.9, -95.2) can't be used.")
              and kansas.evaluate("['lat', 'lon', 'gpd', 'radius'].map((id) => document.getElementById(id).value)") == ["", "", "1,000,000", "2"], (kansas.evaluate(STATUS), kansas.evaluate(FORM)))
        kansas.close()
    other.close()

    # The way back from Drawdown opens the page again in the same browser tab, with a link that names only the point.
    page.goto("about:blank")
    page.goto(f"{base}index.html#/survey?lat=38.58711&lon=-92.17864&section=drawdown")
    page.wait_for_function("() => document.activeElement.id === 'group-drawdown-h'", timeout=WAIT_MS)
    check("back from Drawdown, the address says the whole scenario of the survey on screen", address(page) == f"{copied}&section=drawdown" and page.evaluate(FORM) == form, address(page))
    page.evaluate("location.hash = '#/survey?lat=38.9&lon=-95.2'")
    page.wait_for_timeout(300)
    check("a point in Kansas leaves the survey on screen as it is", page.evaluate(FORM) == form and "can't be used" in page.evaluate(STATUS), page.evaluate(STATUS))
    page.goto("about:blank")
    page.goto(f"{base}index.html#/survey?lat=38.5&lon=-92&gpd=5000")
    page.wait_for_function(READY, timeout=WAIT_MS)
    page.wait_for_selector("#report")
    check("a link with another scenario, in a tab that keeps an earlier survey: the status is about the link", page.evaluate(STATUS) == IN_THE_FORM.replace("Run site survey", "Run the survey again")
          and page.input_value("#gpd") == "5,000" and "earlier scenario" in page.inner_text(".sv-form [data-stale]"), page.evaluate(STATUS))
    page.goto("about:blank")
    page.goto(f"{base}index.html{copied}")
    page.wait_for_function(READY, timeout=WAIT_MS)

    page.evaluate("location.hash = '#/about'")
    page.wait_for_timeout(300)
    page.click("a[href='#/survey']")
    page.wait_for_timeout(500)
    check("the tab's own link names the survey still on screen", address(page) == copied, address(page))
    page.evaluate("window.scrollTo(0, 4000)")
    page.wait_for_timeout(300)
    page.reload()
    page.wait_for_function(READY, timeout=WAIT_MS)
    page.wait_for_selector("#report .rp-one[data-ready]")
    page.wait_for_timeout(500)
    stale = page.evaluate("[...document.querySelectorAll('[data-stale]')].map((n) => n.textContent).join('')")
    check("after a reload the survey shows again, for the scenario in the form", page.locator("#report").is_visible() and not stale and address(page) == copied, (stale, address(page)))
    place = page.evaluate("[scrollY, document.querySelector('#view-survey').style.minHeight]")
    check("and the page is still where it was scrolled", 3800 < place[0] < 5000 and not place[1], place)
    page.close()


# The survey's form, address and status at one moment. amount: as typed. stale: the line above results of another scenario.
NOW = """() => ({ amount: document.querySelector("#gpd").value, address: new URLSearchParams(location.hash.split("?")[1]).get("gpd"), status: document.querySelector("#engine-status").textContent,
  stale: [...document.querySelectorAll("[data-stale]")].map((n) => n.textContent).join(""), report: !document.querySelector("#report").hidden })"""


def away(context, base):
    answer_from(context, json.loads((FIXTURES / "jefferson_city_live.json").read_text(encoding="utf-8")))

    def run(page, amount):
        page.fill("#gpd", amount)
        page.click("#run")

    def go(page, tab):
        page.click(f"a[href='#/{tab}']")
        page.wait_for_timeout(300)

    def finish(page):
        page.wait_for_function(f"() => /^(Survey finished|Something)/.test({STATUS})", timeout=WAIT_MS)

    def back(page, steps=1):
        for _ in range(steps):
            page.go_back()
            page.wait_for_timeout(400)
        return page.evaluate(NOW)

    def newest(now, amount):
        return (now["amount"], now["address"], now["stale"], now["report"]) == (amount, amount.replace(",", ""), "", True) and now["status"].startswith(("Survey finished", "Showing your last survey"))

    page = open_page(context, base, "#/survey")
    page.wait_for_function(READY, timeout=WAIT_MS)
    page.fill("#lat", "38.58711")
    page.fill("#lon", "-92.17864")
    run(page, "1,000,000")
    finish(page)
    first = address(page)

    run(page, "2,500,000")
    go(page, "lakes")
    finish(page)
    check("a survey that finishes while another tab is open leaves that tab's address alone", address(page).startswith("#/lakes"), address(page))
    now = back(page)
    check("Back to it: the form, the address and the results are the new survey's", newest(now, "2,500,000"), now)
    page.evaluate("(hash) => { location.hash = hash; }", first)
    page.wait_for_timeout(400)
    now = page.evaluate(NOW)
    check("a link to the earlier scenario still fills it in", (now["amount"], now["address"]) == ("1,000,000", "1000000") and "It has not run yet." in now["status"], now)
    now = back(page)
    check("and Back from that link returns to the new survey's scenario", (now["amount"], now["address"], now["stale"]) == ("2,500,000", "2500000", ""), now)

    run(page, "3,000,000")
    go(page, "lakes")
    go(page, "survey")
    check("the tab's own link, while a survey runs, is not given the scenario before", address(page) == "#/survey", address(page))
    go(page, "about")
    finish(page)
    now = back(page)
    check("Back to a step opened while the survey ran", newest(now, "3,000,000"), now)
    now = back(page, 2)
    check("and back to the step it was started from", newest(now, "3,000,000"), now)

    run(page, "4,000,000")
    page.fill("#gpd", "77")
    go(page, "about")
    finish(page)
    now = back(page)
    check("what was typed while it ran stays, and the line says the results are for another scenario",
          (now["amount"], now["address"]) == ("77", "4000000") and "4,000,000 gallons a day" in now["stale"], now)

    run(page, "5,000,000")
    go(page, "about")
    finish(page)
    page.reload()
    page.wait_for_selector("#app-ready", state="attached")
    page.go_back()
    page.wait_for_selector("#report .rp-one[data-ready]", timeout=60000)
    now = page.evaluate(NOW)
    check("Back after the page was loaded again on the other tab", newest(now, "5,000,000"), now)
    page.close()

    page = open_page(context, base, first)
    page.wait_for_function(READY, timeout=WAIT_MS)
    run(page, "6,000,000")
    go(page, "about")
    finish(page)
    now = back(page)
    check("Back to a copied link whose amount was changed before the survey ran", newest(now, "6,000,000"), now)

    # A run receipt's link, on which another scenario is then run: the receipt leaves the tab, and its run= the address.
    with context.expect_page() as packet:
        page.click("#survey-packet-tools button")
    receipt = page.wait_for_selector("a.sv-packet-receipt", timeout=60000).get_attribute("href")
    packet.value.close()
    page.close()
    page = open_page(context, base, receipt[receipt.index("#"):])
    page.wait_for_selector("#survey-run .sv-run__title:text-is('Reopened from a run receipt')", timeout=60000)
    page.wait_for_function("() => document.querySelector('#gpd').value === '6,000,000'", timeout=60000)
    run(page, "7,000,000")
    go(page, "about")
    finish(page)
    page.wait_for_function("() => document.querySelector('#survey-run').hidden", timeout=60000)
    now = back(page)
    check("Back to a run receipt's link after another scenario was run there", newest(now, "7,000,000") and "run=" not in address(page), (now, address(page)[:120]))
    page.close()


# The message under the point: its words, whether it is wholly in the window, what has the keyboard, and the fields marked wrong.
UNDER_THE_POINT = """() => { const box = document.querySelector("#form-error"), r = box.getBoundingClientRect(), point = document.querySelector("#lat").getBoundingClientRect();
  return { text: box.textContent, seen: r.height > 0 && r.top >= point.bottom && r.bottom <= innerHeight, below: Math.round(r.top - point.bottom), scrolled: scrollY, keyboard: document.activeElement.closest("#site-form") !== null,
    wrong: document.querySelectorAll("#site-form [aria-invalid]").length, tied: document.querySelector("#lat").getAttribute("aria-describedby"), role: box.getAttribute("role") }; }"""


def values(context, base):
    page = open_page(context, base, "#/survey")
    page.wait_for_function(READY, timeout=WAIT_MS)

    def link(query):
        page.evaluate("(query) => { location.hash = '#/survey?' + query; }", query)
        page.wait_for_timeout(300)
        return page.evaluate(STATUS), {key: value for key, value in json.loads(page.evaluate(FORM))}

    site = "lat=38.5&lon=-92"
    for query, holds, left_out in (
        ("gpd=2500000&radius=9&trace=300&months=13,0", {"gpd": "2500000", "radius": "2", "trace": "30", "month-1": True}, "search radius, river trace, months of use"),
        ("gpd=abc&peak=-5", {"gpd": "", "peak": ""}, "amount, peak rate"),
        ("gpd=-5", {"gpd": ""}, "amount"),
        ("gpd=2,5&months=6,13", {"gpd": "", "month-6": True, "month-1": False}, "amount, months of use"),
        ("gpd=5000&more=1,2,3", {"gpd": "5000"}, "other withdrawal points"),
        ("gpd=5000&more=38.6,-92.2 1,&use=,", {"extra-0-lat": "38.60000", "end-lat": ""}, "other withdrawal points, place of use"),
        ("gpd=5000&drawdown=on&days=0&source=rain&transport=boat", {"drawdown": False, "source-type": "not stated", "transport": "not stated"}, "drawdown, days of pumping, source, how it would be moved"),
    ):
        said, form = link(f"{site}&{query}")
        check(f"the status says what can't be used in {query}", said == f"Part of this address can't be used: {left_out}. The rest is in the form. Check the form before you run it."
              and {key: form.get(key) for key in holds} == holds and not [key for key in form if key.startswith("extra-") and key not in holds and key != "extra-0-lon"], (said, form))
    for query, holds in (
        ("gpd=1,000,000&peak=1,200&radius=2", {"gpd": "1000000", "peak": "1200"}),
        ("gpd=1e6&radius=0.75&trace=12&months=7,6,6&drawdown=no&source=both", {"gpd": "1000000", "radius": "0.75", "trace": "12", "month-6": True, "month-8": False, "source-type": "both"}),
        ("gpd=5000&months=1,2,3,4,5,6,7,8,9,10,11,12&drawdown=yes&depth=1,200&days=90&more=38.6,-92.2+38.61234567,-92.3&use=39,-95", {"dd-depth": "1200", "dd-days": "90", "extra-1-lat": "38.61235", "end-lon": "-95.00000"}),
    ):
        said, form = link(f"{site}&{query}")
        check(f"every value of {query} is in the form, and the status says so", said == IN_THE_FORM and {key: form.get(key) for key in holds} == holds, (said, form))
    for query, why in (
        ("gpd=5000&more=1,2", "Withdrawal 2 must be in Missouri"), ("gpd=0", "Enter an amount above zero"), ("drawdown=yes", "Drawdown needs an amount."), ("gpd=5000&more=38.9,-95.2", "Withdrawal 2 is outside Missouri."),
    ):
        said, _ = link(f"{site}&{query}")
        check(f"the status says why {query} can't run", said.startswith(f"The scenario in this address is in the form, but it can't run as it is. {why}"), said)
    page.close()
    # The state outline, which shows that the other point is in Kansas, arrives after the address is read.
    page = open_page(context, base, f"#/survey?{site}&gpd=5000&more=38.9,-95.2")
    page.wait_for_function(f"() => {STATUS}.includes('outside Missouri')", timeout=60000)
    check("also on opening, for another point in Kansas", "Withdrawal 2 is outside Missouri." in page.evaluate(STATUS) and page.input_value("#gpd") == "5,000", page.evaluate(STATUS))
    page.close()

    for width, height in ((1440, 900), (1280, 800), (390, 844)):
        page = open_page(context, base, "#/about")
        page.set_viewport_size({"width": width, "height": height})
        page.goto("about:blank")
        page.goto(f"{base}index.html#/survey?lat=38.9&lon=-95.2&gpd=1000000")
        page.wait_for_function(f"() => {STATUS}.includes(\"can't be used\")", timeout=WAIT_MS)
        page.wait_for_timeout(300)
        shown, said = page.evaluate(UNDER_THE_POINT), page.evaluate(STATUS)
        check(f"a point that can't be used is said under the point at {width}x{height}{'' if width < 1000 else ', in the first screen'}, and the keyboard stays where it was",
              shown["text"] == said and 0 <= shown["below"] < 160 and (shown["seen"] or width < 1000) and not shown["scrolled"] and not shown["keyboard"] and not shown["wrong"] and "form-error" in shown["tied"] and not shown["role"], shown)
        page.close()

    page = open_page(context, base, "#/survey?lat=51&lon=-92")
    page.wait_for_function(READY, timeout=WAIT_MS)
    under = lambda: page.inner_text("#form-error")
    check("it is there for a point far from Missouri too", "can't be used" in under(), under())
    page.click("#run")
    shown = page.evaluate(UNDER_THE_POINT)
    check("Run then says what the form lacks, as an alert, with the field marked", shown["text"].startswith("Main withdrawal point:") and shown["role"] == "alert" and shown["wrong"] == 1 and shown["keyboard"], shown)
    link("lat=52&lon=-92")
    check("another bad address takes that one's place", "(52, -92)" in under() and not page.evaluate(UNDER_THE_POINT)["wrong"], under())
    page.fill("#lat", "38.5")
    check("it goes once the point is changed", under() == "" and page.get_attribute("#lat", "aria-describedby") == "coord-help" and page.get_attribute("#form-error", "role") == "alert", page.evaluate(UNDER_THE_POINT))
    page.fill("#lon", "-92")
    link("lat=53&lon=-92")
    there = under()
    link("lat=38.5&lon=-92")
    check("and once a good address arrives, also one the form already holds", "(53, -92)" in there and under() == "", (there, under()))
    link("lat=54&lon=-92")
    page.click("a[href='#/about']")
    page.click("a[href='#/survey']")
    page.wait_for_timeout(300)
    gone = [under(), page.evaluate(STATUS)]
    page.go_back()
    page.go_back()
    page.wait_for_timeout(300)
    check("and on the tab's own link, which names no point; Back to the bad address says it again", gone == ["", "Ready."] and "(54, -92)" in under() and "(54, -92)" in page.evaluate(STATUS), (gone, under(), page.evaluate(STATUS)))
    page.close()


PARTS = {"filters": filters, "tabs": tabs, "survey": survey, "away": away, "values": values}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[1])
    parser.add_argument("--only", nargs="*", choices=PARTS, default=list(PARTS), help="parts to run")
    options = parser.parse_args(argv)
    copy_analysis()
    server = ui_check.serve()
    server.handle_error = lambda *_: None   # a download the browser gave up on is not a problem
    base = f"http://127.0.0.1:{server.server_address[1]}/"
    errors, outside = [], []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for name in options.only:
            context = browser.new_context(viewport={"width": 1280, "height": 800}, service_workers="block")
            context.route(lambda url: not url.startswith((base, "data:", "blob:", "about:")), lambda route: (outside.append(route.request.url), route.abort()))
            context.on("weberror", lambda e: errors.append(f"page error: {e.error}"))
            # The hub's shell and Drawdown's store catch the error of a part that fails to draw and only write it to the console.
            context.on("console", lambda m: errors.append(f"console: {m.text[:200]}") if m.type == "error" and "Failed to load resource" not in m.text else None)
            try:
                PARTS[name](context, base)
            except Exception as error:  # noqa: BLE001 (a part that cannot go on is a failed check, not a crash)
                check(f"{name}: the test ran to the end", False, f"{type(error).__name__}: {error}")
            context.close()
        browser.close()
    server.shutdown()
    check("no browser error", not errors, "; ".join(errors[:5]))
    check("no request to another website (the survey's own services are answered from a recording)", not outside, "; ".join(outside[:5]))
    failed = [name for name, ok in RESULTS if not ok]
    print(f"{len(RESULTS) - len(failed)} of {len(RESULTS)} checks passed.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
