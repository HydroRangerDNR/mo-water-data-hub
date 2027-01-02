#!/usr/bin/env python3
"""
Browser test of where the Site survey's Python runs (version 1.2, js/engine.js and js/engine-worker.js).

It serves site/ on a free local port, answers the survey's live services (USGS and NOAA) from recordings in
analysis/tests/fixtures, and runs real surveys in Chromium:

  same      at four places, the whole result is the same whether Python works in a Worker or, in a browser without
            Workers, in the page itself; only the times differ.
  smooth    while Python starts and works in a Worker, the page is never busy for even half as long as it is without.
  steps     with drawdown in the survey, no single piece of the page's work takes 200 ms of processor time: opening the tab,
            running a survey, and showing the last survey again. While a report is being drawn a second survey cannot
            start; a survey started while the last one is being shown again takes its place.
  trouble   a Worker that cannot start: Python runs in the page instead. A file that does not download: the page says so,
            and the next run tries again. A Worker that stops during a survey: the page says so, and the next run works.
  offline   after one survey on a first visit, a survey runs with no connection at all.

Run from the top folder of the repository:
    python3 tests/ui/test_v12_engine.py [--only same steps trouble offline]
Prints PASS or FAIL per check. Exit status 0 means every check passed. Needs Python Playwright with Chromium.
"""

import argparse
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO), str(REPO / "scripts"), str(REPO / "tests" / "ui")]
import ui_check  # noqa: E402  (the shared server and agreement click)
from playwright.sync_api import sync_playwright  # noqa: E402
from test_survey_handoff import copy_analysis  # noqa: E402
from test_v12_survey import FIXTURES, PLACES, RESULTS, answer_from, check  # noqa: E402  (the recorded services, PASS and FAIL lines)

FOUR_PLACES = ["Jefferson City", "Vernon County", "Rolla", "the Platte County creek"]
WAIT_MS = 240000
NO_WORKER = "delete window.Worker;"
# A Worker whose script is not there, as when something blocks it.
BROKEN_WORKER = "{ const Real = Worker; window.Worker = class extends Real { constructor(address, options) { super('js/not-there.js', options); } }; }"
# Keeps the page's Worker where the test can reach it.
KEEP_WORKER = "{ const Real = Worker; window.Worker = class extends Real { constructor(...args) { super(...args); window.testWorker = this; } }; }"
# The longest time the page was busy with one piece of work, in milliseconds.
WATCH_BUSY = "window.busy = [0]; new PerformanceObserver((list) => list.getEntries().forEach((e) => window.busy.push(Math.round(e.duration)))).observe({ entryTypes: ['longtask'] });"

STARTED = "() => /^(Ready|The analysis engine could not)/.test(document.querySelector('#engine-status')?.textContent)"
ENDED = "() => /^(Survey finished|Something went wrong)/.test(document.querySelector('#engine-status').textContent)"
# Python has been asked for the report.
ANALYZING = "() => document.querySelector('#engine-status').textContent === 'Running the analysis...'"


def status(page):
    return page.inner_text("#engine-status")


def open_survey(page, base):
    """The Site survey as a new visitor finds it, once Python has started or said why not."""
    page.goto(base + "index.html#/survey")
    ui_check.accept_agreement(page)
    page.wait_for_function(STARTED, timeout=WAIT_MS)


def press_run(page, place):
    lat, lon, _ = PLACES[place]
    page.fill("#lat", str(lat))
    page.fill("#lon", str(lon))
    page.fill("#gpd", "1,000,000")
    page.click("#run")


def recording(place):
    return json.loads((FIXTURES / f"{PLACES[place][2]}_live.json").read_text(encoding="utf-8"))


def run_survey(page, place):
    """Run a survey and return its whole result, with the word "now" for each time of today's that it was made or asked at."""
    press_run(page, place)
    page.wait_for_function(ENDED, timeout=WAIT_MS)
    text = page.evaluate("sessionStorage.getItem('wdh-last-report')") or "{}"
    return json.loads(re.sub(rf"{datetime.now(timezone.utc):%Y-%m-%d}T[\d:.]+Z", "now", text))


def python_is_in(page):
    """Where Python is: "a Worker" or "the page"."""
    return "the page" if page.evaluate("typeof loadPyodide === 'function'") else "a Worker" if page.workers else "nowhere"


class Visitors:
    """New visitors, each with the live services answered from one place's recording."""

    def __init__(self, browser, base, errors):
        self.browser, self.base, self.errors = browser, base, errors

    def new(self, place, script="", service_worker=False):
        context = self.browser.new_context(viewport={"width": 1280, "height": 800}, service_workers="allow" if service_worker else "block")
        answer_from(context, recording(place))
        context.add_init_script(WATCH_BUSY + script)
        page = context.new_page()
        page.on("pageerror", lambda e: self.errors.append(f"page error: {e}"))
        return page


def same_and_smooth(visitors, server):
    """One survey per place each way: the results are compared, and so is how long the page was busy."""
    for place in FOUR_PLACES:
        results, busy, asked = {}, {}, []
        for where, script in (("a Worker", ""), ("the page", NO_WORKER)):
            page = visitors.new(place, script)
            page.on("request", lambda request: asked.append(request.url))
            open_survey(page, visitors.base)
            check(f"{place}: Python runs in {where}", python_is_in(page) == where, (python_is_in(page), status(page)))
            starting = page.evaluate("Math.max(...busy.splice(0))")
            results[where] = run_survey(page, place)
            busy[where] = (starting, page.evaluate("Math.max(0, ...busy)"))
            page.context.close()
        worker, in_page = results["a Worker"], results["the page"]
        differ = [key for key in {**worker, **in_page} if worker.get(key) != in_page.get(key)]
        check(f"{place}: the whole result is the same either way", worker.get("ok") and not differ and json.dumps(worker) == json.dumps(in_page), differ)
        # Python decides whether StreamStats has to be asked: a promise taken for its answer would always say yes, or always no.
        needed = "streamstats" in recording(place)
        check(f"{place}: StreamStats is {'asked' if needed else 'not asked'} for the low flow", any("/streamstats/" in url for url in asked) == needed)
        check(f"{place}: with the Worker the page is busy at most half as long at a time, starting and running",
              all(2 * w < p for w, p in zip(busy["a Worker"], busy["the page"])), busy)


# The most processor time one piece of the page's work may take, in milliseconds (task I-41).
LIMIT_MS = 200
WHOLE = "#report .rp-one[data-ready]"   # page one has its drawdown answer, the last thing to arrive
# Presses Run, once, as soon as the map shows a survey: its report is then still being made, out of sight.
PRESS_RUN = """const press = new MutationObserver(() => { if (document.querySelector("#run")?.textContent !== "Run the survey again") return;
    press.disconnect(); window.pressed = document.querySelector("#report").hidden; document.querySelector("#run").click(); });
  press.observe(document, { subtree: true, childList: true });"""
PARTS_SHOWN = "[...document.querySelector('#report-body .survey-groups').children].map((n) => n.id || n.className)"


def longest_task(trace):
    """
    The most processor time the page spent on one task, in milliseconds. Time on the clock would depend on what else the
    computer is doing. 0 when the recording stopped before the work did (its space is limited).
    """
    events = json.loads(trace)["traceEvents"]
    if not any(e["name"] == "the end" for e in events):
        return 0
    pages = {(e["pid"], e["tid"]) for e in events if e["name"] == "thread_name" and e["args"]["name"] == "CrRendererMain"}
    return round(max(e.get("tdur", 0) for e in events if e["name"].endswith("RunTask") and (e["pid"], e["tid"]) in pages) / 1000)


def steps(visitors, server):
    for place in ("Jefferson City", "Vernon County", "Rolla"):
        page = visitors.new(place)
        page.goto(visitors.base + "index.html#/about")
        ui_check.accept_agreement(page)
        page.wait_for_timeout(1000)
        took = {}

        def timed(name, work, until):
            visitors.browser.start_tracing(page=page, categories=["toplevel", "devtools.timeline", "blink.user_timing"])
            work()
            page.wait_for_function(until, timeout=WAIT_MS)
            page.wait_for_timeout(1000)
            page.evaluate("performance.mark('the end') && 0")
            took[name] = longest_task(visitors.browser.stop_tracing())

        def run():
            page.check("#drawdown")
            press_run(page, place)

        whole = f"() => document.querySelector('{WHOLE}')"
        timed("opening the tab", lambda: page.evaluate("location.hash = '#/survey'"), STARTED)
        timed("running a survey", run, whole)
        parts = page.evaluate(PARTS_SHOWN)
        page.goto("about:blank")
        timed("showing it again", lambda: page.goto(visitors.base + "index.html#/survey"), whole)
        check(f"{place}: no piece of the page's work takes {LIMIT_MS} ms of processor time", 0 < min(took.values()) and max(took.values()) < LIMIT_MS, took)
        check(f"{place}: shown again, the report has the same {len(parts)} parts", len(parts) == 13 and page.evaluate(PARTS_SHOWN) == parts, parts)
        page.context.close()

    place = "Jefferson City"
    page = visitors.new(place, PRESS_RUN)
    asked = []
    page.on("request", lambda request: asked.append(request.url) if "/linked-data/comid/position" in request.url else None)
    open_survey(page, visitors.base)
    press_run(page, place)
    page.wait_for_function(ENDED, timeout=WAIT_MS)
    page.wait_for_selector(WHOLE)
    check("Run pressed while the report is being drawn: no second survey starts", page.evaluate("window.pressed") and len(asked) == 1 and status(page).startswith("Survey finished")
          and page.evaluate(PARTS_SHOWN) == parts, (len(asked), status(page)))
    page.goto("about:blank")
    page.goto(visitors.base + "index.html#/survey")
    page.wait_for_function(ENDED, timeout=WAIT_MS)
    page.wait_for_selector(WHOLE)
    check("Run pressed while the last survey is being shown again: the new survey takes its place, whole", page.evaluate("window.pressed") and len(asked) == 2
          and page.evaluate(PARTS_SHOWN) == parts and page.locator("#report-body > *").count() == 1, (len(asked), status(page)))
    page.context.close()


def trouble(visitors, server):
    place = "Jefferson City"
    page = visitors.new(place, BROKEN_WORKER)
    open_survey(page, visitors.base)
    check("a Worker that cannot start: Python runs in the page", status(page).startswith("Ready") and python_is_in(page) == "the page", status(page))
    check("a Worker that cannot start: a survey finishes", run_survey(page, place).get("ok"), status(page))
    page.context.close()

    page = visitors.new(place)
    page.context.route("**/py/analysis/words.py", lambda route: route.fulfill(status=503))
    open_survey(page, visitors.base)
    check("a Python file that does not download: the page says the engine could not start", status(page).startswith("The analysis engine could not start"), status(page))
    page.context.unroute("**/py/analysis/words.py")
    check("the next run starts it again and finishes", run_survey(page, place).get("ok") and python_is_in(page) != "nowhere", status(page))
    page.context.close()

    page = visitors.new(place, KEEP_WORKER)
    open_survey(page, visitors.base)
    press_run(page, place)
    page.wait_for_function(ANALYZING, timeout=WAIT_MS)
    page.evaluate("window.testWorker ? (testWorker.terminate(), testWorker.dispatchEvent(new ErrorEvent('error', { message: 'out of memory' }))) : 0")
    page.wait_for_function(ENDED, timeout=WAIT_MS)
    check("a Worker that stops during a survey: the page says the survey did not finish", status(page).startswith("Something went wrong"), status(page))
    check("the next run starts a new Worker and finishes", run_survey(page, place).get("ok") and python_is_in(page) == "a Worker", status(page))
    page.context.close()


# Every saved file of Python, by its address inside the site.
SAVED_PYTHON = """async () => { const found = [];
  for (const name of await caches.keys()) for (const request of await (await caches.open(name)).keys()) found.push(new URL(request.url).pathname.slice(1));
  return found.filter((path) => /^(vendor\\/pyodide|py\\/analysis)\\//.test(path)); }"""


def offline(visitors, server):
    """Last, because it stops the server. Nothing outside answers either, as with no connection."""
    place = "Jefferson City"
    page = visitors.new(place, service_worker=True)
    open_survey(page, visitors.base)
    check("first visit: a survey finishes", run_survey(page, place).get("ok"), status(page))
    wanted = {f"py/analysis/{path.name}" for path in (REPO / "analysis").glob("*.py")} \
        | {f"vendor/pyodide/{name}" for name in ("pyodide.js", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json")}
    missing = wanted
    for _ in range(120):
        missing = wanted - set(page.evaluate(SAVED_PYTHON))
        if not missing:
            break
        page.wait_for_timeout(500)
    check("first visit: every file Python needs is kept for offline use", not missing, sorted(missing))
    server.shutdown()
    server.server_close()
    page.evaluate("sessionStorage.clear()")
    page.goto("about:blank")
    open_survey(page, visitors.base)
    check("no connection: Python starts, in a Worker", status(page).startswith("Ready") and python_is_in(page) == "a Worker", status(page))
    check("no connection: a survey finishes", run_survey(page, place).get("ok"), status(page))
    page.context.close()


PARTS = {"same": same_and_smooth, "steps": steps, "trouble": trouble, "offline": offline}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[1])
    parser.add_argument("--only", nargs="*", choices=PARTS, default=list(PARTS), help="parts to run")
    options = parser.parse_args(argv)
    copy_analysis()
    server = ui_check.serve()
    server.handle_error = lambda *_: None   # a download the browser gave up on is not a problem
    base = f"http://127.0.0.1:{server.server_address[1]}/"
    errors = []
    with sync_playwright() as p:
        # Names outside this computer lead nowhere, whoever asks: the page, the Worker or the service worker.
        browser = p.chromium.launch(args=["--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1"])
        for name in PARTS:
            if name not in options.only:
                continue
            try:
                PARTS[name](Visitors(browser, base, errors), server)
            except Exception as error:  # noqa: BLE001 (a part that cannot go on is a failed check, not a crash)
                check(f"{name}: the test ran to the end", False, f"{type(error).__name__}: {error}")
        browser.close()
    server.shutdown()
    check("no browser error", not errors, "; ".join(errors[:5]))
    failed = [name for name, ok in RESULTS if not ok]
    print(f"{len(RESULTS) - len(failed)} of {len(RESULTS)} checks passed.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
