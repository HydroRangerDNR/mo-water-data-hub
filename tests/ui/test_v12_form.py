#!/usr/bin/env python3
"""
Browser test of the Site survey's form and of running a survey (version 1.2).

It serves site/ on a free local port, answers the survey's live services (USGS
and NOAA) from a recording in analysis/tests/fixtures, and uses the form in
Chromium the way a visitor does:

  match      once the form no longer describes the results on screen, one line
             says so beside the status, above the facts and above the report, and
             goes away when the form is put back: after typing, after an edit
             during a run, after an address fills in another point, and for a
             survey kept from before that the form would now refuse.
  why not    a survey that cannot run says why right under the field it is about,
             inside the window at four window sizes; the field is marked and tied to
             the message until it is changed; a file that does not download is not
             blamed on a field.
  refused    a point outside Missouri, an amount of zero, and drawdown without an
             amount are refused before anything is asked of the services or taken
             off the screen; points just inside the state line are not; entries
             that don't agree with each other run, with a note. A point the engine
             refuses is no longer called wrong once either of its numbers changes,
             and it has the same number in the form as in the message.
  reopened   a saved survey or a run receipt that the form refuses: the status says
             it did not run, and following what the page says gets it to run.
  services   each live service down in turn, then all: the status says what did not
             answer; with all answering it says only that the survey finished. The
             river service's later questions count too.
  focus      the Run button keeps the keyboard's place during a run; the results
             take the focus only when it is still there.
  placing    "Place on map" works on top of symbols and the point's own ring, brings
             an off-screen map into view, is canceled by Escape or by pressing the
             button again, never moves the map, and says how big a pixel is, under
             the point's own buttons, when that matters.

  showing    the first click on the map sets the main point; a run ends with the top
             of the report and the facts in view; one that fails leaves no word of
             the survey before under the map, which shows the new point; the comma
             after the months stays with them.
  returns    the way back from Drawdown in another tab brings the whole scenario;
             the printable report opens in a new tab; changes not run yet outlast a
             trip to Drawdown; a survey from an earlier version fills in the form;
             the tables file uses the report's own part names.
  compared   a receipt or a saved survey run again while a service is down says what
             did not answer above the count of changes; the keyboard keeps its place.

What the report says is checked in test_v12_survey.py.

Run from the top folder of the repository:
    python3 tests/ui/test_v12_form.py [--shots DIR]
Prints PASS or FAIL per check. Exit status 0 means every check passed. Needs
Python Playwright with Chromium.
"""

import argparse
import json
import re
import sys
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO), str(REPO / "scripts"), str(REPO / "tests" / "ui")]
import ui_check  # noqa: E402  (the shared server and agreement click)
from playwright.sync_api import sync_playwright  # noqa: E402
from test_survey_handoff import copy_analysis  # noqa: E402
from test_v12_survey import FIXTURES, PLACES, RESULTS, answer_from, check  # noqa: E402  (the recorded services, PASS and FAIL lines)

LAT, LON = "38.58711", "-92.17864"   # the Missouri River at Jefferson City, as recorded
DONE_MS = 240000
# A survey has ended: its report is on screen, or a message says why not.
ENDED = "() => !document.querySelector('#report').hidden || Boolean(document.querySelector('#form-error').textContent.trim())"


def open_form(page, base, address="#/survey"):
    """The tab as a new visitor finds it, with the analysis engine ready."""
    page.goto("about:blank")
    page.goto(base + "index.html" + address)
    ui_check.accept_agreement(page)
    page.evaluate("sessionStorage.clear()")
    page.wait_for_function("() => /^Ready|^Main withdrawal/.test(document.querySelector('#engine-status').textContent)", timeout=DONE_MS)
    page.evaluate("engine.load().then(() => true)")


def fill_point(page, lat=LAT, lon=LON):
    page.fill("#lat", lat)
    page.fill("#lon", lon)


def finish(page):
    """Wait for the running survey to end."""
    page.wait_for_function("() => /^(Survey finished|Ready|Something)/.test(document.querySelector('#engine-status').textContent)", timeout=DONE_MS)
    page.wait_for_function(ENDED, timeout=DONE_MS)


def status(page):
    return page.inner_text("#engine-status")


# ---- Results that no longer match the form -----------------------------------------------------------

EARLIER = (f"These results are for the earlier scenario ({LAT}, {LON}; 1,000,000 gallons a day). "
           "Run the survey again to update them.")


def match(page, base, shots):
    """The three lines that say the results are for an earlier scenario."""
    none, all_say = [""] * 3, [EARLIER] * 3

    def lines():
        return page.evaluate("[...document.querySelectorAll('[data-stale]')].map((n) => n.textContent)")

    open_form(page, base)
    fill_point(page)
    page.click("#run")
    page.wait_for_function("() => document.querySelector('#report').hidden")
    finish(page)
    check("after a survey, nothing says its results are old", lines() == none, lines())
    page.click("#edit-scenario")
    for name, change, back in (
            ("the amount", lambda: page.fill("#gpd", "50,000,000"), lambda: page.fill("#gpd", "1000000")),
            ("the radius", lambda: page.select_option("#radius", "5"), lambda: page.select_option("#radius", "2")),
            ("the months", lambda: page.uncheck("#month-7"), lambda: page.click("#months-all")),
            ("the point", lambda: page.fill("#lat", "38.6"), lambda: page.fill("#lat", LAT)),
            ("drawdown", lambda: page.check("#drawdown"), lambda: page.uncheck("#drawdown"))):
        change()
        said = lines()
        back()
        check(f"changing {name} says the results are for the earlier scenario, and putting it back clears that",
              said == all_say and lines() == none, (said, lines()))
    page.fill("#dd-depth", "900")
    check("a well depth typed while drawdown is off changes nothing in the survey, so nothing is said", lines() == none, lines())
    page.fill("#dd-depth", "")
    page.fill("#gpd", "50,000,000")
    if shots:
        page.locator("#run").scroll_into_view_if_needed()
        page.screenshot(path=f"{shots}/match_status.png")
        page.locator("#report").evaluate("(n) => n.scrollIntoView()")
        page.screenshot(path=f"{shots}/match_report.png")
    page.locator("#results").evaluate("(n) => n.scrollIntoView()")
    seen = page.evaluate("""() => { const facts = document.querySelector("#findings").getBoundingClientRect(), at = [...document.querySelectorAll("#findings [data-stale]")].map((n) => n.getBoundingClientRect());
      return at.map((r) => r.height > 0 && r.top >= 0 && r.bottom <= innerHeight && r.top < facts.top + 120); }""")
    check("a visitor reading Facts at a glance sees the line at its top", seen == [True], seen)
    if shots:
        page.screenshot(path=f"{shots}/match_facts.png")

    # Edited while it runs: the survey is for what was asked, and the page says so at its end.
    page.fill("#gpd", "1,000,000")
    during = page.evaluate("""() => {
      document.querySelector("#run").click();
      const amount = document.querySelector("#gpd");
      amount.value = "9,000,000";
      amount.dispatchEvent(new Event("input", { bubbles: true }));
      return [...document.querySelectorAll("[data-stale]")].map((n) => n.textContent);
    }""")
    check("while a survey runs, nothing is said about the results it replaces", during == none, during)
    finish(page)
    check("an edit made during the run is noticed when it ends", lines() == all_say, lines())
    page.evaluate("location.hash = '#/survey?lat=37.1&lon=-93.3'")
    page.fill("#gpd", "1,000,000")
    check("an address with another point, opened after a survey, shows the line", page.input_value("#lat") == "37.10000" and lines() == all_say, lines())
    page.goto("about:blank")
    page.goto(f"{base}index.html#/survey?lat=37.1&lon=-93.3")
    page.wait_for_function("() => !document.querySelector('#report').hidden", timeout=DONE_MS)
    check("so does opening that address in a tab that shows its last survey again", lines() == all_say, lines())

    # Kept in this tab from before the form refused drawdown without an amount. (The form holds the survey's point again, so
    # nothing typed is kept along with it: see returns.)
    fill_point(page)
    page.evaluate("""() => { const kept = JSON.parse(sessionStorage.getItem("wdh-last-report"));
      kept.entered.gpd = kept.request.gpd = null; kept.entered.drawdown.enabled = true; sessionStorage.setItem("wdh-last-report", JSON.stringify(kept)); }""")
    page.goto("about:blank")
    page.goto(base + "index.html#/survey")
    page.wait_for_function("() => !document.querySelector('#report').hidden", timeout=DONE_MS)
    old = [EARLIER.replace("1,000,000 gallons a day", "no amount entered")] * 3
    before = lines()
    page.select_option("#radius", "5")
    radius = lines()
    page.select_option("#radius", "2")
    back = lines()
    page.fill("#lat", "38.9")
    check("a kept survey with drawdown and no amount: changing the radius or the point shows the line, and putting it back clears it",
          [before, radius, back, lines()] == [none, old, none, old], [before, radius, back, lines()])


# ---- Why a survey cannot run ------------------------------------------------------------------------------

# The message and the field marked wrong: what they say, and whether each is wholly inside the window and not covered.
PROBLEM = """() => {
  const box = document.querySelector("#form-error"), marked = [...document.querySelectorAll('#site-form [aria-invalid="true"]')];
  const seen = (n) => { const r = n.getBoundingClientRect(), at = document.elementFromPoint(r.left + 4, r.top + r.height / 2);
    return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight && (at === n || n.contains(at)); };
  const f = marked[0];
  return { text: box.textContent, alerts: [...document.querySelectorAll('.view--survey [role="alert"]')].filter((n) => n.textContent.trim()).length, seen: seen(box), marked: marked.map((n) => n.id),
    fieldSeen: f ? seen(f) : null, at: f ? [f.getBoundingClientRect().top, box.getBoundingClientRect().bottom, innerHeight] : null, focus: document.activeElement.id, tied: f ? (f.getAttribute("aria-describedby") || "").split(" ") : [],
    below: f ? Math.round(box.getBoundingClientRect().top - f.getBoundingClientRect().bottom) : null };
}"""


def why_not(page, base, shots):
    open_form(page, base)

    def add_point():
        page.click("#add-point")
        page.fill("#extra-0-lat", "abc")
        page.fill("#extra-0-lon", "-92")
        page.click("#edit-scenario")   # shut again: the message must open it
    cases = [
        ("a blank latitude", "lat", "Main withdrawal point: enter a Missouri latitude between 35.99 and 40.62.", lambda: None, lambda: fill_point(page)),
        ("\"1 MGD\" as the amount", "gpd", "Enter the amount in gallons a day as a number, such as 1,000,000, or leave it blank.", lambda: page.fill("#gpd", "1 MGD"), lambda: page.fill("#gpd", "1,000,000")),
        ("an amount over Drawdown's limit", "gpd", "Drawdown works out 100 to 20,000,000 gallons a day. Enter an amount in that range, or leave drawdown out.",
         lambda: (page.check("#drawdown"), page.fill("#gpd", "50,000,000")), lambda: (page.fill("#gpd", "1,000,000"), page.uncheck("#drawdown"))),
        ("words as the peak rate", "peak", "Enter the peak rate in gallons a minute as a number, such as 1,200, or leave it blank.", lambda: page.fill("#peak", "lots"), lambda: page.fill("#peak", "")),
        ("a bad Withdrawal 2", "extra-0-lat", "Withdrawal 2: enter its latitude, or remove the point.", add_point, lambda: page.click("#extra-0-remove")),
        ("a bad place of use", "end-lon", "Place of use: enter a longitude from -180 to 180, or clear the place of use.",
         lambda: (page.fill("#end-lat", "39"), page.fill("#end-lon", "-999")), lambda: page.click("#end-clear")),
        ("no month", "month-1", "Choose at least one month of use (or choose all months).",
         lambda: page.evaluate("for (const b of document.querySelectorAll('[name=months]')) if (b.checked) b.click()"), lambda: page.check("#month-6")),
    ]
    for width, height in ((1280, 800), (1440, 900), (390, 844), (640, 400)):
        page.set_viewport_size({"width": width, "height": height})
        page.fill("#lat", "")
        for name, field, text, spoil, mend in cases:
            if page.locator("#scenario-more").is_hidden():
                page.click("#edit-scenario")
            spoil()
            help_before = page.get_attribute(f"#{field}", "aria-describedby")
            page.click("#run")
            got = page.evaluate(PROBLEM)
            check(f"{name} at {width}x{height}: the message is right under the field, both inside the window",
                  got["text"] == text and got["seen"] and got["fieldSeen"] and got["marked"] == [field] and got["focus"] == field
                  and 0 <= got["below"] < 320 and got["alerts"] == 1 and "form-error" in got["tied"], got)
            if shots and field in ("lat", "extra-0-lat"):
                page.screenshot(path=f"{shots}/why_{field}_{width}.png")
            mend()
            after = page.evaluate(PROBLEM)
            check(f"{name} at {width}x{height}: changing it takes the message, the mark and the tie away",
                  after["text"] == "" and not after["marked"] and (field == "extra-0-lat" or page.get_attribute(f"#{field}", "aria-describedby") == help_before), after)
        page.click("#months-all")
    page.set_viewport_size({"width": 1280, "height": 800})

    # One of this site's own files does not download. Everything in the form is fine.
    page.context.route("**/data/dams.geojson", lambda route: route.fulfill(status=503, body=""))
    page.click("#run")
    page.wait_for_function("() => document.querySelector('#form-error').textContent", timeout=DONE_MS)
    got = page.evaluate(PROBLEM)
    check("a file that does not download: no field is marked, and the message says the scenario is fine, in view, with Run still in focus",
          got["text"] == "A data file did not download. Your scenario is fine. Run the survey again." and not got["marked"] and got["focus"] == "run"
          and got["seen"] and "Fix the scenario" not in page.inner_text("#findings-body"), (got, page.inner_text("#findings-body")))
    if shots:
        page.screenshot(path=f"{shots}/why_download.png")
    page.context.unroute("**/data/dams.geojson")
    page.click("#run")
    finish(page)
    check("running it again then works, and the message is gone", status(page).startswith("Survey finished") and not page.evaluate(PROBLEM)["text"], status(page))


# ---- What the form refuses, and what it only notes --------------------------------------------------------

def refused(page, base, shots):
    asked = []
    page.on("request", lambda request: asked.append(request.url) if not request.url.startswith((base, "data:", "blob:")) else None)
    open_form(page, base)
    fill_point(page)
    page.click("#run")
    finish(page)
    title = page.inner_text("#report-body .rp-one__title")

    def is_refused(name, text, field):
        asked.clear()
        page.click("#run")
        got = page.evaluate(PROBLEM)
        kept = page.locator("#report").is_visible() and page.inner_text("#report-body .rp-one__title") == title
        check(f"{name}: refused at once under the field, with nothing asked of any service and the earlier report still on screen",
              got["text"] == text and got["marked"] == [field] and got["seen"] and kept and not asked, (got, kept, asked[:3]))

    fill_point(page, "39.05", "-94.75")
    is_refused("a point in Kansas", "This point is outside Missouri. Move it inside the state line.", "lat")
    if shots:
        page.screenshot(path=f"{shots}/refused_kansas.png")
    fill_point(page)
    page.click("#edit-scenario")
    page.click("#add-point")
    page.fill("#extra-0-lat", "38.63")
    page.fill("#extra-0-lon", "-90.0")
    is_refused("Withdrawal 2 in Illinois", "Withdrawal 2 is outside Missouri. Move it inside the state line.", "extra-0-lat")
    page.click("#extra-0-remove")
    page.fill("#gpd", "0")
    is_refused("an amount of 0", "Enter an amount above zero, or leave it blank.", "gpd")
    page.fill("#gpd", "")
    page.check("#drawdown")
    is_refused("drawdown with no amount", "Drawdown needs an amount. Enter gallons a day above zero, or leave drawdown out.", "gpd")
    page.uncheck("#drawdown")
    check("leaving drawdown out takes that message away", page.evaluate(PROBLEM)["text"] == "")
    page.fill("#gpd", "1,000,000")

    for place, lat, lon in (("Kansas City", "39.1000", "-94.6060"), ("Hannibal", "39.7100", "-91.3480")):
        fill_point(page, lat, lon)
        page.click("#run")
        finish(page)
        check(f"a point just inside the state line at {place} runs", status(page).startswith("Survey finished") and page.input_value("#lat") == lat, (status(page), page.evaluate(PROBLEM)["text"]))

    # So near the line that only the engine can tell, 0.09 mile outside. Here the longitude is the number to mend.
    def engine_refuses(field, text):
        page.click("#run")
        page.wait_for_function("() => document.querySelector('#form-error').textContent && !document.querySelector('#run').hasAttribute('aria-disabled')", timeout=DONE_MS)
        got = page.evaluate(PROBLEM)
        return got["text"] == text and got["marked"] == [field], got
    fill_point(page, "38.96321", "-94.60980")
    ok, got = engine_refuses("lat", "The site must be inside Missouri.")
    page.fill("#lon", "-94.55")
    after = page.evaluate(PROBLEM)
    check("a point the engine refuses: mending its longitude takes the message and the mark away", ok and not after["text"] and not after["marked"], (got, after))
    page.click("#add-point")   # left blank: the survey skips it, so the next one is its Withdrawal 2
    page.click("#add-point")
    page.fill("#extra-1-lat", "38.96321")
    page.fill("#extra-1-lon", "-94.60980")
    ok, got = engine_refuses("extra-0-lat", "Withdrawal 2 must be inside Missouri.")
    check("a row left blank goes when the survey starts, so the form and the message number the points alike",
          ok and page.input_value("#extra-0-lat") == "38.96321" and page.locator("#extra-list li").count() == 1, (got, page.inner_text("#extra-list")))
    page.fill("#gpd", "2,000,000")
    still = page.evaluate(PROBLEM)
    page.fill("#extra-0-lon", "-94.55")
    after = page.evaluate(PROBLEM)
    check("the same for Withdrawal 2; changing something else leaves the message", ok and still["marked"] == ["extra-0-lat"] and not after["text"] and not after["marked"], (got, still, after))
    page.click("#extra-0-remove")
    page.fill("#gpd", "1,000,000")

    page.fill("#peak", "10")
    page.click("#months-all")
    for month in range(1, 13):
        if month != 7:
            page.uncheck(f"#month-{month}")
    page.check("#drawdown")
    page.fill("#dd-days", "365")
    page.click("#run")
    finish(page)
    section = page.inner_text("#group-border")
    wanted = ("The peak rate entered, 10 gallons a minute, is 14,400 gallons over a whole day, less than the 1,000,000 gallons a day entered.",
              "The 365 days of pumping entered are more than the 31 days in the months of use (Jul).")
    check("entries that don't agree run, and section 1 notes each", status(page).startswith("Survey finished") and all(w in section for w in wanted), section)
    if shots:
        page.locator("#group-border").evaluate("(n) => n.scrollIntoView()")
        page.screenshot(path=f"{shots}/refused_notes.png")


# ---- A saved survey or a run receipt that the form refuses ---------------------------------------------------

NEEDS_AMOUNT = "Drawdown needs an amount. Enter gallons a day above zero, or leave drawdown out."
NO_AMOUNT = {"gpd": None, "drawdown": {"enabled": True, "depth_ft": None, "days": 180, "days_basis": "months"}}


def reopened(page, base, shots):
    open_form(page, base)
    fill_point(page)
    page.click("#run")
    finish(page)
    package = page.evaluate("JSON.parse(sessionStorage.getItem('wdh-last-report')).package")
    package.update(saved="2026-12-20T15:00:00Z", scenario={**package["scenario"], **NO_AMOUNT})
    receipt = page.evaluate("""async (entered) => {
      const run = JSON.parse(JSON.stringify(await window.HubSurveyPacket.runOf(window.HubSurvey.current())));
      Object.assign(run.inputs, entered);
      const { makeReceipt } = await import(new URL("packet/receipt.js", document.baseURI).href);
      return makeReceipt(run);
    }""", NO_AMOUNT)
    did_not_run = 'The saved survey is in the form but did not run. Fix the entry marked above, then choose "{}".'.format

    with tempfile.TemporaryDirectory() as folder:
        file = Path(folder) / "saved.json"
        file.write_text(json.dumps(package), encoding="utf-8")
        page.click("#open-saved-toggle")
        page.set_input_files("#open-saved input[type=file]", str(file))
        page.wait_for_function("() => document.querySelector('#form-error').textContent", timeout=DONE_MS)
    got = page.evaluate(PROBLEM)
    check("a saved survey the form refuses: the amount is marked, and the status says it did not run and what to do",
          got["text"] == NEEDS_AMOUNT and got["marked"] == ["gpd"] and status(page) == did_not_run("Run the survey again"), (got, status(page)))
    wide = page.evaluate("document.querySelector('#gpd').getBoundingClientRect().width")
    check("the empty amount is wide enough to see and to click", wide >= 24, wide)
    if shots:
        page.screenshot(path=f"{shots}/reopened_saved.png")
    page.fill("#gpd", "1,000,000")
    page.click("#run")
    finish(page)
    check("with the amount typed, it runs", status(page).startswith("Survey finished"), status(page))

    page.goto("about:blank")
    page.goto(receipt)
    recheck = page.locator(".sv-run__panel .button--primary")
    recheck.click(timeout=DONE_MS)
    page.wait_for_function("() => document.querySelector('#form-error').textContent", timeout=DONE_MS)
    page.wait_for_function("() => /did not run/.test(document.querySelector('.sv-run__panel [role=status]').textContent)")
    said = page.inner_text(".sv-run__panel [role=status]")
    page.evaluate("engine.load().then(() => true)")   # still starting when the link was opened; being ready must not replace the status
    check("a run receipt the form refuses: the status says it did not run", status(page) == did_not_run("Run site survey"), status(page))
    check("and its own note says to fix the entry and choose Run, since a re-check uses the saved scenario",
          said == f"The survey did not run again: {NEEDS_AMOUNT} A re-check always uses the saved scenario, so fix the entry marked in the form and choose \"Run site survey\" instead.", said)
    if shots:
        page.screenshot(path=f"{shots}/reopened_receipt.png")
    page.fill("#gpd", "1,000,000")
    page.click("#run")
    finish(page)
    check("doing that runs the survey", status(page).startswith("Survey finished") and page.input_value("#gpd") == "1,000,000", status(page))


# ---- What did not answer, and where the keyboard is ---------------------------------------------------------

# Not the patterns the recording is answered with: taking one of these off must leave the recording in place.
RIVER, MODEL, READINGS = "**/nldi/linked-data/**", "**/nwps/v1/**", "**/ogcapi/v1/**"
SAYS_RIVER = "the USGS river service did not answer, so the river and flow parts are not available"
SAYS_JOINS = "some questions to the USGS river service did not get an answer, so where other rivers join could not be fully checked"
SAYS_MODEL = "the NOAA river model did not answer, so the modeled flow is not available"
SAYS_READINGS = "the latest reading at 1 of 1 gage did not load"   # the recorded trace has one active gage


def services(page, base, shots):
    open_form(page, base)
    fill_point(page)

    def run_without(*down):
        for pattern in down:
            page.context.route(pattern, lambda route: route.fulfill(status=429, body=""))
        page.click("#run")
        finish(page)
        for pattern in down:
            page.context.unroute(pattern)
        return status(page)
    said = run_without()
    check("with every service answering, the status is only that the survey finished", re.fullmatch(r"Survey finished: [^;]+\.", said) and "but" not in said, said)
    for name, down, wanted in (("the river service", [RIVER], SAYS_RIVER), ("the river model", [MODEL], SAYS_MODEL),
                               ("the latest readings", [READINGS], SAYS_READINGS), ("all of them", [RIVER, MODEL, READINGS], SAYS_RIVER)):
        said = run_without(*down)
        check(f"without {name}, the status says what is missing and what to do", said == f"Survey finished, but {wanted}. Run it again to retry.", said)
        if shots and name == "the river service":
            page.locator("#run").scroll_into_view_if_needed()
            page.screenshot(path=f"{shots}/services_river.png")
    said = run_without(MODEL, READINGS)
    check("two that did not answer are both named", said == f"Survey finished, but {SAYS_MODEL}; {SAYS_READINGS}. Run it again to retry.", said)

    # The questions asked after the river trace: at Vernon County a bigger river joins below the nearest gage; the creek in
    # Callaway County runs into the Missouri River above the gage below it.
    above, below, into = "**/navigation/UT/**", "**/nwissite/*/navigation/UM/**", re.compile(r"/comid/(?!7359933/)\d+/navigation/UM/flowlines")
    for place, recorded, told, questions in (
            ("Vernon County", "little_osage", "The Marmaton River joins below that gage", (("which gages are on the streams above", above), ("where the water runs into a bigger river", into))),
            ("the Callaway County creek", "callaway_creek", "No: measures a different river", (("whether the gage below is on this river", below),))):
        answer_from(page.context, json.loads((FIXTURES / f"{recorded}_live.json").read_text(encoding="utf-8")))
        fill_point(page, *(str(number) for number in PLACES[place][:2]))
        said = run_without()
        check(f"at {place}, with every question answered, the report tells the rivers apart and the status is plain",
              re.fullmatch(r"Survey finished: [^;]+\.", said) and told in page.locator("#report-body").text_content(), said)
        for name, down in questions:
            said = run_without(down)
            check(f"at {place}, without an answer to {name}, the status says so", said == f"Survey finished, but {SAYS_JOINS}. Run it again to retry.", said)


def focus(page, base, shots):
    open_form(page, base)
    fill_point(page)
    held = []
    page.context.route(MODEL, lambda route: held.append(route))   # the run waits here until it is let go

    def start():
        page.focus("#run")
        page.keyboard.press("Enter")
        while not held:
            page.wait_for_timeout(50)

    def let_go():
        held.pop().fallback()
        finish(page)
    active = "document.activeElement.id"
    start()
    during = page.evaluate("({ id: document.activeElement.id, off: document.querySelector('#run').getAttribute('aria-disabled') })")
    page.keyboard.press("Enter")   # pressed again: nothing more is asked
    page.wait_for_timeout(500)
    check("during a run the keyboard is still on Run, which says it is off, and a second press starts nothing", during == {"id": "run", "off": "true"} and len(held) == 1, (during, len(held)))
    let_go()
    check("at the end focus moves to the results, and Run works again", page.evaluate(active) == "results" and page.get_attribute("#run", "aria-disabled") is None, page.evaluate(active))
    start()
    page.focus("#map")
    let_go()
    check("a visitor who moved to the map during the run stays there", page.evaluate(active) == "map", page.evaluate(active))
    page.focus("#gpd")
    page.keyboard.press("Enter")
    while not held:
        page.wait_for_timeout(50)
    let_go()
    check("a survey started with Enter in a field leaves the cursor in it", page.evaluate(active) == "gpd", page.evaluate(active))


# ---- Placing a point on the map ------------------------------------------------------------------------------

PIXEL = re.compile(r" At this zoom one pixel is about (\d\.\d) miles?\. Zoom in, press Place on map and click again for a closer point\.$")
# The line that stays under the point's buttons, whatever the zoom is later.
PIXEL_LINE = re.compile(r"^One pixel was about (\d\.\d) miles? when this point was placed\. Zoom in, press Place on map and click again for a closer point\.$")
NEAR = """(id) => { const n = document.getElementById(id), r = n.getBoundingClientRect(), at = document.elementFromPoint(r.left + 4, r.top + r.height / 2);
  return { text: n.textContent, top: r.top, bottom: r.bottom, high: innerHeight, seen: r.height > 0 && r.top >= 0 && r.bottom <= innerHeight && (at === n || n.contains(at)) }; }"""
MAP_STATE = """() => { const r = document.querySelector("#map").getBoundingClientRect(), pane = document.querySelector("#map .leaflet-map-pane");
  return { top: r.top, bottom: r.bottom, left: r.left, width: r.width, height: r.height, moved: getComputedStyle(pane).transform,
    armed: document.querySelector("#map").classList.contains("is-picking"), popups: document.querySelectorAll("#map .leaflet-popup").length }; }"""


def placing(page, base, shots):
    open_form(page, base)
    at = lambda: (page.input_value("#lat"), page.input_value("#lon"))

    page.click("#pick")
    before = page.evaluate(MAP_STATE)
    x, y = round(before["left"] + before["width"] * 0.5), round(before["top"] + before["height"] * 0.5)
    page.mouse.click(x, y)
    first, said, after = at(), status(page), page.evaluate(MAP_STATE)
    note = PIXEL.search(said)
    check("a point placed at the opening zoom: the status says a pixel is most of a mile", first[0] and note and 0.5 <= float(note.group(1)) <= 1.0, (first, said))
    near = page.evaluate(NEAR, "pixel-note")
    check("and so does a line under the button, inside the window", PIXEL_LINE.search(near["text"]) and near["seen"], near)
    check("placing does not move or zoom the map", after["moved"] == before["moved"] and not after["armed"], (before, after))
    if shots:
        page.screenshot(path=f"{shots}/placing_note_{page.viewport_size['width']}.png")
    page.click("#pick")
    page.mouse.click(x + 1, y)   # on the point's own ring
    check("the point moves by one pixel, though its own ring is under the pointer", at()[1] != first[1] and at()[0] == first[0] and not page.evaluate(MAP_STATE)["popups"], (first, at()))

    # The line's own steps, in its order: zoom in, press "Place on map", click again. A click without the button sets nothing, which is why it names the button.
    was, pixel = at(), float(PIXEL_LINE.search(page.inner_text("#pixel-note")).group(1))
    for _ in range(3):
        page.click("#map .leaflet-control-zoom-in")
        page.wait_for_timeout(400)
    page.mouse.click(x + 30, y + 20)
    without = at()
    page.click("#pick")
    page.mouse.click(x + 30, y + 20)
    closer = PIXEL_LINE.search(page.locator("#pixel-note").text_content())
    check("doing what that line says gives a closer point; the click alone does not move it", without == was and at() != was and (not closer or float(closer.group(1)) < pixel), (was, without, at(), closer))

    page.focus("#lat")
    page.keyboard.press("End")
    page.keyboard.type("1")
    page.keyboard.press("Tab")
    check("a typed point takes that line away", page.locator("#pixel-note").is_hidden())

    # Escape, from the button and from the map.
    here = at()
    page.click("#pick")
    page.keyboard.press("Escape")
    check("Escape cancels: the button is itself again and has the focus", page.inner_text("#pick") == "Place on map" and page.get_attribute("#pick", "aria-pressed") == "false"
          and page.evaluate("document.activeElement.id") == "pick" and "canceled" in status(page), status(page))
    page.click("#pick")
    page.focus("#map")
    page.keyboard.press("Escape")
    check("Escape on the map cancels too, and goes back to the button", page.evaluate("document.activeElement.id") == "pick" and not page.evaluate(MAP_STATE)["armed"])
    page.mouse.click(x + 40, y)
    check("a click after canceling places nothing", at() == here, (here, at()))

    # The place of use and Withdrawal 2, whose buttons are far below the map.
    page.click("#edit-scenario")
    page.click("#add-point")
    for button in ("pick", "end-pick", "extra-0-pick"):
        page.click(f"#{button}")
        armed = status(page)
        page.click(f"#{button}")
        check(f"pressing {button} again cancels: the status says so and the button has the focus", "Click the map" in armed and status(page) == "Placing canceled. The point was not changed."
              and not page.evaluate(MAP_STATE)["armed"] and page.evaluate("document.activeElement.id") == button, (armed, status(page)))
    page.click("#end-pick")
    state = page.evaluate(MAP_STATE)
    check("placing the place of use brings the whole map into view", state["top"] >= 0 and state["bottom"] <= page.viewport_size["height"], state)
    if shots:
        page.screenshot(path=f"{shots}/placing_end.png")
    page.mouse.click(state["left"] + state["width"] * 0.2, state["top"] + state["height"] * 0.5)
    check("and it is placed, with the pixel size in the status", page.input_value("#end-lat") and status(page).startswith("Place of use set to ") and PIXEL.search(status(page)), status(page))
    page.click("#end-clear")
    check("clearing the place of use takes its line away", page.locator("#end-pixel-note").is_hidden())
    for width, height in ((1280, 800), (1440, 900), (390, 844)):
        page.set_viewport_size({"width": width, "height": height})
        for button, lat, note in (("pick", "lat", "pixel-note"), ("end-pick", "end-lat", "end-pixel-note"), ("extra-0-pick", "extra-0-lat", "extra-0-pixel-note")):
            page.click(f"#{button}")
            state = page.evaluate(MAP_STATE)
            page.mouse.click(state["left"] + state["width"] * 0.5, state["top"] + state["height"] * 0.5)
            near = page.evaluate(NEAR, note)
            check(f"{lat} placed at {width}x{height}: its own line says how exact it is, inside the window", PIXEL_LINE.search(near["text"]) and near["seen"] and page.evaluate("document.activeElement.id") == lat, near)
            if shots:
                page.screenshot(path=f"{shots}/placing_line_{lat}_{width}.png")
        held = [page.evaluate(NEAR, note)["text"] for note in ("pixel-note", "end-pixel-note", "extra-0-pixel-note")]
        check(f"and the other points keep theirs at {width}x{height}", all(PIXEL_LINE.search(text) for text in held), held)
    page.set_viewport_size({"width": 1280, "height": 800})
    page.click("#add-point")
    page.click("#extra-0-remove")
    check("removing Withdrawal 2 takes its line along: the point that is now Withdrawal 2 was not placed", page.locator("#extra-0-pixel-note").is_hidden() and page.locator("#pixel-note").is_visible())
    page.click("#extra-0-remove")
    page.click("#end-clear")
    check("the main point, not moved, keeps its line", page.locator("#pixel-note").is_visible())

    # On top of a well's symbol, after a survey.
    fill_point(page)
    page.click("#run")
    finish(page)
    page.evaluate("window.scrollTo(0, 0)")
    marker = page.locator("#map .leaflet-marker-icon[title]").first
    box = marker.bounding_box()
    page.click("#pick")
    page.mouse.click(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    check("a point is placed on top of a symbol, and no popup opens", at() != (LAT, LON) and not page.evaluate(MAP_STATE)["popups"], at())
    check("zoomed in to a survey, nothing is said about pixels", page.locator("#pixel-note").is_hidden() and status(page) == f"Main withdrawal point set to {at()[0]}, {at()[1]}.", status(page))
    page.evaluate("window.scrollTo(0, 0)")
    page.mouse.click(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    check("when nothing is being placed, a symbol opens its popup as before", page.evaluate(MAP_STATE)["popups"] == 1)


# ---- What the page shows as a survey starts, fails and ends ---------------------------------------------------

def showing(page, base, shots):
    draft = "The main withdrawal point (red ring)"
    caption = lambda: page.inner_text("#map-caption")
    in_view = lambda: page.evaluate("""() => { const map = document.querySelector("#map").getBoundingClientRect(), ring = [...document.querySelectorAll("#map path")].filter((n) => n.getAttribute("fill") === "#fff").map((n) => n.getBoundingClientRect());
      return ring.some((r) => r.left >= map.left && r.right <= map.right && r.top >= map.top && r.bottom <= map.bottom); }""")
    open_form(page, base)
    box = page.locator("#map").bounding_box()
    page.mouse.click(box["x"] + box["width"] * 0.5, box["y"] + box["height"] * 0.5)
    first = page.input_value("#lat"), page.input_value("#lon")
    check("with no point yet, a click on the map sets the main point without the button, and the caption says so",
          all(first) and status(page).startswith("Main withdrawal point set to ") and "Until there is a main point, a click on the map sets it." in caption(), (first, status(page), caption()))
    box = page.locator("#map").bounding_box()
    page.mouse.click(box["x"] + box["width"] * 0.3, box["y"] + box["height"] * 0.4)
    check("once there is one, a click without the button moves nothing", (page.input_value("#lat"), page.input_value("#lon")) == first)

    # The comma after the months, at every width the column can have, for the longest and the usual words.
    alone = []
    for width in (*range(1000, 1460, 20), 390):
        page.set_viewport_size({"width": width, "height": 800})
        for months in ((), (2, 4, 7, 9, 11)):
            page.evaluate("(off) => { for (const b of document.querySelectorAll('[name=months]')) b.checked = !off.includes(Number(b.value)); document.querySelector('.month-grid').dispatchEvent(new Event('change')); }", months)
            apart = page.evaluate("""() => { const button = document.querySelector("#months-blank"), comma = document.createRange(); comma.setStart(button.nextSibling, 0); comma.setEnd(button.nextSibling, 1);
              const b = button.getBoundingClientRect(), c = comma.getBoundingClientRect(); return c.top > b.bottom - 4 || c.left < b.left || document.documentElement.scrollWidth > innerWidth; }""")
            if apart:
                alone.append((width, months))
    check("the comma after the months never starts a line, and the page never scrolls sideways", not alone, alone)
    page.evaluate("document.querySelector('#months-all').click()")

    for width, height in ((1280, 800), (1440, 900), (390, 844)):
        page.set_viewport_size({"width": width, "height": height})
        fill_point(page)
        page.focus("#run")
        page.keyboard.press("Enter")
        page.wait_for_function("() => document.querySelector('#report').hidden")
        finish(page)
        page.wait_for_timeout(300)
        at = page.evaluate("() => { const top = (id) => document.getElementById(id).getBoundingClientRect(); return { report: top('report').top, facts: [top('results').top, top('results').bottom], high: innerHeight, focus: document.activeElement.id }; }")
        check(f"after a run at {width}x{height}, the facts have the focus and are in view" + ("" if width < 500 else ", with the top of the report at the top of the window"),
              at["focus"] == "results" and at["facts"][0] >= 0 and at["facts"][1] <= at["high"] and (width < 500 or abs(at["report"]) <= 2), at)
        if shots:
            page.screenshot(path=f"{shots}/showing_done_{width}.png")
    check("the status names the place as the report does", status(page) == "Survey finished: Missouri River at Jefferson City, Cole County.", status(page))
    page.set_viewport_size({"width": 1280, "height": 800})

    # Another place, whose data do not arrive: nothing of the survey before is left under the map.
    found = caption()
    fill_point(page, "38.0191", "-94.2937")
    page.context.route("**/data/**", lambda route: route.fulfill(status=503, body=""))
    page.click("#run")
    page.wait_for_function("() => document.querySelector('#report').hidden")
    during = caption(), in_view()
    page.wait_for_function("() => document.querySelector('#form-error').textContent", timeout=DONE_MS)
    page.context.unroute("**/data/**")
    check("while a survey runs at another place, and after it fails, the caption no longer tells what the survey before found, and the map shows the new point",
          "It found" in found and during[0].startswith(draft) and during[1] and caption().startswith(draft) and in_view(), (found, during, caption(), in_view()))
    if shots:
        page.evaluate("window.scrollTo(0, 0)")
        page.screenshot(path=f"{shots}/showing_failed.png")


# ---- Another tab, the trip to Drawdown, and a survey from an earlier version -----------------------------------

BOXES = "() => { const { boxes, points } = window.HubSurvey.formNow(); return { boxes, points }; }"
NO_REPORT = "() => ({ off: document.querySelector('#print').disabled, words: document.querySelector('#report-root').innerText.trim() })"
# The engine's section names of before; the report has other ones now.
OLD_SECTIONS = ("Scenario and border", "Site location", "Surface water", "River profile", "Flow context", "Evidence by", "Existing water uses")


def returns(page, base, shots):
    open_form(page, base)
    fill_point(page)
    page.click("#edit-scenario")
    page.click("#add-point")
    page.fill("#extra-0-lat", "38.60000")
    page.fill("#extra-0-lon", "-92.30000")
    page.fill("#gpd", "500,000")
    page.fill("#peak", "1,200")
    page.select_option("#radius", "3")
    page.select_option("#source-type", "groundwater")
    page.uncheck("#month-1")
    page.check("#drawdown")
    page.fill("#dd-depth", "800")
    page.fill("#dd-days", "90")
    page.click("#run")
    finish(page)
    page.wait_for_selector("[data-survey-drawdown-full] .sd-table", state="attached", timeout=DONE_MS)
    named, form = page.inner_text("#report-body .rp-one__title").replace("Site survey: ", ""), page.evaluate(BOXES)
    check("the status calls the survey what its report does", status(page) == f"Survey finished: {named}.", (named, status(page)))

    with page.expect_download() as download:
        page.click("#download-csv")
    text = Path(download.value.path()).read_bytes().decode("utf-8")
    left = [words for words in OLD_SECTIONS if f'"{words}' in text]
    check("the tables file names each table by the part of the report that holds it", not left and all(f'\r\n"{words}' in text for words in
          ("Section 2. River and flow: ", "Appendix B1. Where it is: What was entered", "Appendix B6. Everything found: ", "Appendix C. Flow by month and by day: ", "Section 6. Drought: ")), left)
    rows = page.locator("[data-survey-drawdown-full] .sd-table tr").count()
    drops = text.split('"Appendix B5. Drawdown (draft): The drop after 90 days at each distance from the well, in feet"\r\n')
    check("and holds the drop at every distance", len(drops) == 2 and rows > 5 and len(drops[1].split("\r\n\r\n")[0].split("\r\n")) == rows, drops[-1][:400])

    # Drawdown opened in a new tab knows only the link: the way back brings the whole scenario.
    address = page.evaluate("window.HubSurvey.current().address")
    other = page.context.new_page()
    other.goto(f"{base}index.html{address}")
    other.wait_for_function("() => document.querySelector('#lat')?.value")
    check("back from Drawdown in another tab, the form holds the survey's whole scenario", other.evaluate(BOXES) == form, (address, other.evaluate(BOXES)))
    other.close()

    with page.context.expect_page() as opening:
        page.click("#open-print", modifiers=["Control"])
    report = opening.value
    report.wait_for_function("() => document.querySelector('.rp-one')?.dataset.ready === 'true' && !document.querySelector('#print').disabled", timeout=DONE_MS)
    title = lambda: report.inner_text(".rp-one__title").replace("Site survey: ", "")
    check("the printable report opened in a new tab shows the survey, and the window is called the same", title() == named and report.title().startswith(f"Site survey report: {named} ("), (title(), report.title()))
    report.reload()
    report.wait_for_selector(".rp-one")
    check("and again after a reload", title() == named)
    report.close()
    alone = page.context.new_page()
    for name, mark in (("with no survey", ""), ("when the tab with the survey is closed", "#2026-01-01T00:00:00Z")):
        alone.goto("about:blank")
        alone.goto(f"{base}report.html{mark}")
        alone.wait_for_selector("#app-ready", state="attached")
        got = alone.evaluate(NO_REPORT)
        check(f"the printable report {name} says so, and there is nothing to print", got["off"] and got["words"].startswith("No survey to show here yet.") and ("open the report from that tab" in got["words"]) == bool(mark), got)
    alone.close()

    # Typed after the survey, and not run yet.
    page.fill("#gpd", "600,000")
    page.click(".sd-handoff__go")
    page.wait_for_url(re.compile("/drawdown/index.html"))
    ui_check.accept_agreement(page)
    page.click("#return [data-return], [data-return]:visible")
    page.wait_for_function("() => document.querySelector('#report') && !document.querySelector('#report').hidden", timeout=DONE_MS)
    page.wait_for_timeout(500)
    got = page.input_value("#gpd"), page.evaluate("document.querySelector('[data-stale]').textContent"), page.evaluate("document.activeElement.id")
    check("a change typed before the trip to Drawdown is still in the form, marked as not run, and section 5 is open",
          got[0] == "600,000" and "500,000 gallons a day" in got[1] and got[2] == "group-drawdown-h" and page.input_value("#dd-depth") == "800", got)
    page.fill("#gpd", "500,000")
    page.reload()
    page.wait_for_function("() => document.querySelector('#report') && !document.querySelector('#report').hidden", timeout=DONE_MS)
    check("put back before leaving, nothing is marked", page.input_value("#gpd") == "500,000" and not page.evaluate("document.querySelector('[data-stale]').textContent"))

    # The report of version 1.1, which had no answers and no body.
    page.evaluate("""() => { const kept = JSON.parse(sessionStorage.getItem("wdh-last-report")); delete kept.answers; delete kept.body; delete kept.front; kept.entered.gpd = 2500000;
      sessionStorage.setItem("wdh-last-report", JSON.stringify(kept)); }""")
    page.goto("about:blank")
    page.goto(base + "index.html#/survey")
    page.wait_for_function("() => document.querySelector('#lat')?.value")
    page.evaluate("engine.load().then(() => true)")
    page.wait_for_timeout(200)
    got = page.input_value("#lat"), page.input_value("#gpd"), page.is_checked("#drawdown"), status(page)
    check("a survey kept from an earlier version: its scenario is in the form, and the status says to run it again",
          got[:3] == (LAT, "2,500,000", True) and got[3] == "Your last survey was made by an earlier version of this site, so its report can't be shown. Its scenario is in the form. Run it again.", got)
    page.goto(base + "report.html")
    page.wait_for_selector("#app-ready", state="attached")
    got = page.evaluate(NO_REPORT)
    check("and its printable report says the same", got["off"] and got["words"].startswith("Your last survey was made by an earlier version of this site, so its report can't be shown here. Go to the Site survey, where its scenario is in the form"), got)


# ---- A comparison with an earlier run while a service is down -----------------------------------------------------

def compared(page, base, shots):
    open_form(page, base)
    fill_point(page)
    page.click("#run")
    finish(page)
    package = page.evaluate("JSON.parse(sessionStorage.getItem('wdh-last-report')).package")
    receipt = page.evaluate("""async () => { const { makeReceipt } = await import(new URL("packet/receipt.js", document.baseURI).href);
      return makeReceipt(await window.HubSurveyPacket.runOf(window.HubSurvey.current())); }""")
    page.goto("about:blank")
    page.goto(receipt)
    again = page.locator(".sv-run__panel .button--primary")
    again.wait_for(timeout=DONE_MS)
    down = lambda: page.context.route(RIVER, lambda route: route.fulfill(status=503, body=""))
    down()
    again.focus()
    page.keyboard.press("Enter")
    held = page.evaluate("() => { const n = document.activeElement; return [n.textContent, n.getAttribute('aria-disabled')]; }")
    check("while a re-check runs, its button keeps the keyboard and says it is off", held == ["Re-check with today's data", "true"], held)
    page.wait_for_selector(".sv-run__compare", timeout=DONE_MS)
    lost = page.evaluate("[...document.querySelectorAll('.rc__row--changed')].filter((r) => r.cells[2].textContent === 'not available').length")
    says = f"When this survey ran again, {SAYS_RIVER}. {lost} items that had a value read \"not available\" now and could not be compared. Run it again to retry."
    notes = page.locator(".sv-run__compare :is(.rc__said, .rc__summary)").all_inner_texts()
    check("a receipt re-checked while the river service is down says so right above the count of changes", lost > 3 and len(notes) == 2 and notes[0] == says and "items changed" in notes[1], (lost, notes))
    if shots:
        page.screenshot(path=f"{shots}/compared_receipt.png")
    page.context.unroute(RIVER)
    page.locator(".sv-run__panel .button--primary").click()
    page.wait_for_function("() => document.querySelector('.sv-run__panel .button--primary').getAttribute('aria-disabled')")
    page.wait_for_selector(".sv-run__compare", timeout=DONE_MS)
    check("with every service answering, only the count is there", page.locator(".sv-run__compare .rc__said").count() == 0, page.locator(".sv-run__compare").inner_text()[:300])
    page.locator(".sv-run__panel button", has_text="Close").focus()
    page.keyboard.press("Enter")
    check("after Close, the keyboard is at the scenario, which is still in the form", page.evaluate("document.activeElement.id") == "form-title" and page.input_value("#lat") == LAT, page.evaluate("document.activeElement.id"))

    down()
    with tempfile.TemporaryDirectory() as folder:
        file = Path(folder) / "saved.json"
        file.write_text(json.dumps(package), encoding="utf-8")
        page.click("#open-saved-toggle")
        page.set_input_files("#open-saved input[type=file]", str(file))
        page.wait_for_selector(".report-group--compare", timeout=DONE_MS)
    page.context.unroute(RIVER)
    said = page.inner_text(".report-group--compare .report-says")
    check("a saved survey run again then says it above its count too", re.fullmatch(f"When this survey ran again, {SAYS_RIVER}\\. \\d+ items that had a value read \"not available\" now and could not be compared\\. Run it again to retry\\.", said)
          and page.evaluate("document.querySelector('.report-group--compare .report-says').nextElementSibling.matches('.hg-diff-box')"), said)
    if shots:
        page.locator(".report-group--compare").scroll_into_view_if_needed()
        page.screenshot(path=f"{shots}/compared_saved.png")


PARTS = {"match": match, "why_not": why_not, "refused": refused, "reopened": reopened, "services": services, "focus": focus, "placing": placing,
         "showing": showing, "returns": returns, "compared": compared}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[1])
    parser.add_argument("--shots", help="folder for screenshots")
    parser.add_argument("--only", nargs="*", choices=PARTS, default=list(PARTS), help="parts to run")
    options = parser.parse_args(argv)
    if options.shots:
        Path(options.shots).mkdir(parents=True, exist_ok=True)
    copy_analysis()
    server = ui_check.serve()
    server.handle_error = lambda *_: None   # a download the browser gave up on is not a problem
    base = f"http://127.0.0.1:{server.server_address[1]}/"
    errors, outside = [], []
    recording = json.loads((FIXTURES / "jefferson_city_live.json").read_text(encoding="utf-8"))
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for name in options.only:
            # Each part is its own visitor. Without the service worker, so that every download can be answered here.
            context = browser.new_context(viewport={"width": 1280, "height": 800}, service_workers="block")
            context.route(lambda url: not url.startswith((base, "data:", "blob:", "about:")), lambda route: (outside.append(route.request.url), route.abort()))
            answer_from(context, recording)
            page = context.new_page()
            page.on("pageerror", lambda e: errors.append(f"page error: {e}"))
            try:
                PARTS[name](page, base, options.shots)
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
