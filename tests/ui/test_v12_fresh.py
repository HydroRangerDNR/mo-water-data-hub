#!/usr/bin/env python3
"""
Browser test: newer data reach a window that stays open (version 1.2, task 015).

It copies the hub's files to a temporary folder, stamps the service worker as
the publish workflow does, and serves the copy on a free local port. Then it
"publishes" newer data there (a later time in data/manifest.json and changed
readings) while the page is open, gives the window the focus again, and checks:

  1. Lakes: the masthead's time and the chosen lake's reading are the new
     ones; the lake, the filters, the sort order, the scroll places and the
     map's view are as they were; only the manifest and the changed files were
     asked for, and no app file; while the tab is drawn again, every part of
     the old one keeps its place, size and letter style (1440 and 390 px
     wide, with the page scrolled);
  2. nothing new: a look costs one small request;
  3. 30 minutes in view do the same as the focus;
  4. a streamflow-only publish redraws Streamflow and leaves Lakes alone;
  5. typing in the search box: the button, and nothing changes until it is
     pressed; the typed words and the keyboard's place stay;
  6. Site survey, with real runs: typed entries stay; a finished survey and
     its time stay under the button, which runs that survey again, never the
     next site being typed; with no new report the old one and the button
     stay; the same after the page is opened again, with or without new code;
     typing goes on while it runs; beside a survey reopened from its run
     receipt, the comparison follows the new report, also after new code;
  7. every other tab comes back whole, also with its map zoomed, and holds
     still meanwhile; a click meanwhile is made on the new tab;
  8. a failed download changes nothing, and the next look gets the data;
  9. a changed app file: the button, and the page reloads with the new code
     and what the visitor had set;
 10. offline: the saved copy opens and says how old it is, with the newest
     data this computer had;
 11. a tab drawn again many times keeps no old copy of itself in memory.

Run from the top folder of the repository:
    python3 tests/ui/test_v12_fresh.py            (or only some steps: ... survey receipt memory)
Exit status 0 means every check passed. Needs Python Playwright with Chromium.
"""

import functools
import json
import shutil
import socketserver
import subprocess
import sys
import tempfile
import threading
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "scripts"))
import ui_check  # noqa: E402  (the shared quiet server and agreement click)
from playwright.sync_api import sync_playwright  # noqa: E402

RESULTS = []
LAKE = "HAST"
WAIT = 30000


def check(name, ok, detail=""):
    RESULTS.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok or not detail else "\n    " + str(detail)[:600]), flush=True)


class Site:
    """A published copy of the hub that newer data can be published to, and that counts requests."""

    def __init__(self, folder):
        self.folder = Path(folder) / "site"
        source = REPO / "site"
        shutil.copytree(source, self.folder, ignore=lambda where, names: [
            n for n in names if Path(where) == source and n in ("drawdown", "basemap")])
        self.stamp()
        self.asked = []
        self.answers = []  # (name, status) of everything sent
        self.broken = set()
        self.slow = {}  # the start of a name -> seconds to wait before it is sent
        self.minute = 0
        # "Newer" is the morning after the newest data in the repository, or after today: a fixed date would pass.
        newest = max(datetime.fromisoformat(entry["retrieved_utc"].replace("Z", "+00:00"))
                     for entry in self.read("manifest.json")["datasets"])
        newer = max(newest, datetime.now(timezone.utc)) + timedelta(days=1)
        self.newer = newer.replace(hour=11, minute=0, second=0, microsecond=0)
        self.port = 0
        self.start()

    def start(self):
        site = self

        class Handler(ui_check.QuietHandler):
            def send_response(self, code, message=None):
                site.answers.append((self.path.lstrip("/"), code))
                super().send_response(code, message)

            def do_GET(self):
                name = self.path.lstrip("/")
                site.asked.append(name)
                time.sleep(max([0, *(wait for start, wait in site.slow.items() if name.startswith(start))]))
                if name.split("?")[0] in site.broken:
                    self.send_error(503)
                    return
                super().do_GET()

        class Server(socketserver.ThreadingTCPServer):
            daemon_threads = True
            allow_reuse_address = True

            def handle_error(self, *_):
                """Nothing to say: the browser gave up on a download, as when a page is closed."""

        self.server = Server(("127.0.0.1", self.port), functools.partial(Handler, directory=str(self.folder)))
        self.port = self.server.server_address[1]
        self.base = f"http://127.0.0.1:{self.port}/"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def stop(self):
        self.server.shutdown()
        self.server.server_close()

    def stamp(self):
        shutil.copy(REPO / "site" / "sw.js", self.folder / "sw.js")
        subprocess.run(["bash", str(REPO / ".github/scripts/stamp_service_worker.sh"), str(self.folder)], check=True, capture_output=True)

    def read(self, name):
        return json.loads((self.folder / "data" / name).read_text(encoding="utf-8"))

    def write(self, name, body):
        (self.folder / "data" / name).write_text(json.dumps(body), encoding="utf-8")

    def publish(self, *files, daily=True):
        """New data: these sources are newer. Returns the masthead's new time, such as "6:01 AM"."""
        self.minute += 1
        newer = self.newer + timedelta(minutes=self.minute)
        now = f"{newer:%Y-%m-%dT%H:%M:%SZ}"
        manifest = self.read("manifest.json")
        for entry in manifest["datasets"]:
            if entry["file"] in files:
                entry["retrieved_utc"] = now
        if daily:
            manifest["refreshed_utc"] = now
        self.write("manifest.json", manifest)
        return f"{newer.astimezone(ZoneInfo('America/Chicago')):%-I:%M %p}"

    def set_drought(self, category):
        """The whole drought map in one category: 0 for D0 to 4 for D4."""
        drought = self.read("drought.geojson")
        for feature in drought["features"]:
            feature["properties"]["dm"] = category
        self.write("drought.geojson", drought)

    def set_lake(self, percent):
        lakes = self.read("lakes.geojson")
        for feature in lakes["features"]:
            if feature["properties"]["lake_id"] == LAKE:
                feature["properties"]["pct_full"] = percent
        self.write("lakes.geojson", lakes)


def refocus(page):
    """The window gets the focus again, more than 5 seconds after the last look."""
    page.wait_for_timeout(5200)
    page.evaluate("window.dispatchEvent(new Event('focus'))")


def time_shown(page):
    return page.inner_text("#data-status")


def until(page, script, arg=None, timeout=WAIT):
    try:
        if script.startswith("async"):   # wait_for_function takes an async function's promise for a yes, before its answer
            end = time.monotonic() + timeout / 1000
            while not page.evaluate(script, arg):
                if time.monotonic() > end:
                    return False
                page.wait_for_timeout(100)
        else:
            page.wait_for_function(script, arg=arg, timeout=timeout)
        return True
    except Exception:  # noqa: BLE001 (what never comes is the failure being checked)
        return False


def until_time(page, text, timeout=WAIT):
    return until(page, "(t) => document.getElementById('data-status').textContent.includes(t) && !document.querySelector('main [inert]')", text, timeout)


def open_tab(page, site, address):
    page.goto(site.base + "index.html" + address)
    page.wait_for_selector("#app-ready", state="attached", timeout=WAIT)
    ui_check.accept_agreement(page)
    until(page, "() => !document.querySelector('main [aria-busy=true]')")
    page.wait_for_timeout(700)


BUTTON = "#newer-data button"
STATE = """() => {
  const view = document.querySelector('main > section:not([hidden])');
  const box = view.querySelector('.leaflet-container');
  const wrap = view.querySelector('.hub-table-wrap');
  const side = view.querySelector('.hub-side');
  const mark = box && box.querySelector('.leaflet-marker-icon');
  return {
    hash: location.hash, y: Math.round(scrollY), sections: document.querySelectorAll('main > section').length,
    fields: [...view.querySelectorAll('select, input')].map((e) => `${e.id}=${e.value}`),
    sort: [...view.querySelectorAll('th[aria-sort]')].map((e) => e.innerText.trim() + e.getAttribute('aria-sort')),
    table: wrap ? wrap.scrollTop : 0, side: side ? side.scrollTop : 0,
    chosen: [...view.querySelectorAll('tr.is-selected')].map((e) => e.dataset.id),
    figures: [...view.querySelectorAll('.at-caption__no')].map((e) => e.textContent),
    rows: view.querySelectorAll('tbody tr').length,
    map: mark && (() => { const a = mark.getBoundingClientRect(), b = box.getBoundingClientRect(); return [Math.round(a.x - b.x), Math.round(a.y - b.y)]; })(),
    ids: [...document.querySelectorAll('[id]')].length - new Set([...document.querySelectorAll('[id]')].map((e) => e.id)).size,
  };
}"""


# Follows every part of the tab on screen (but not inside its map and drawings), frame by frame until the old tab is gone:
# which ones moved, changed size or changed their letters while the new one was drawn. Of a long table, the first 40 rows.
WATCH_PARTS = """() => {
  const old = document.querySelector('main > section:not([hidden])');
  const look = (el) => { const b = el.getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; };
  const letters = (el) => { const s = getComputedStyle(el); return [s.fontFamily, s.fontStyle, s.fontWeight, s.fontSize, s.color].join(); };
  const parts = [old, ...old.querySelectorAll('*')].filter((el) => !el.closest('svg, .leaflet-container, tbody tr:nth-child(n+41)') && el.getClientRects().length)
    .map((el) => [el, el.id || `${el.localName}.${el.className}`, look(el), letters(el)]);
  window.changed = {}; window.coveredFrames = 0;
  (function watch() {
    if (!old.isConnected) return;
    if (old.inert) {
      coveredFrames += 1;
      for (const [el, name, was, wrote] of parts) {
        const by = Math.round(Math.max(...look(el).map((n, i) => Math.abs(n - was[i]))));
        if (by > 1) changed[name] = `${Math.max(by, parseInt(changed[name], 10) || 0)} pixels`;
        else if (coveredFrames === 1 && letters(el) !== wrote) changed[name] = letters(el);
      }
    }
    requestAnimationFrame(watch);
  })();
}"""

# The stylesheets' rules that name an id of the tab on screen. Its ids are taken off while it is drawn again, so such a rule stops working then.
ID_RULES = """() => {
  const view = document.querySelector('main > section:not([hidden])'), found = new Set();
  (function read(rules) {
    for (const rule of rules) {
      for (const id of (rule.selectorText || '').match(/#[a-z][\\w-]*/gi) || []) if (view.matches(id) || view.querySelector(id)) found.add(rule.selectorText);
      if (rule.cssRules) read(rule.cssRules);
    }
  })([...document.styleSheets].flatMap((sheet) => [...sheet.cssRules]));
  return [...found];
}"""


def holds_still(page, where):
    changed, frames = page.evaluate("[window.changed, window.coveredFrames]")
    check(f"{where}: every part of the old tab stays as it was while the new one is drawn", frames > 0 and not changed, f"{frames} frames, {len(changed)} parts changed: {changed}")
    rules = page.evaluate(ID_RULES)
    check(f"{where}: no style of the tab depends on an id", not rules, rules)


def phone(page, site):
    page.set_viewport_size({"width": 390, "height": 844})
    open_tab(page, site, f"#/lakes?id={LAKE}")
    page.wait_for_timeout(600)
    new_time = site.publish("lakes.geojson")
    page.evaluate(WATCH_PARTS)
    refocus(page)
    check("390 px wide: the new time is shown", until_time(page, new_time), time_shown(page))
    holds_still(page, "390 px wide")
    page.set_viewport_size({"width": 1440, "height": 900})


def lakes(page, site):
    open_tab(page, site, f"#/lakes?id={LAKE}")
    until(page, "() => navigator.serviceWorker.controller")
    page.wait_for_timeout(1500)
    # A filter, a sort order, a moved map and scrolled places.
    page.evaluate("""() => {
      const filter = [...document.querySelectorAll('#view-lakes select[id*=filter]')].find((s) => s.options.length > 2);
      filter.value = filter.options[1].value; filter.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('#lakes-table th:first-child button').click();
      document.querySelector('#lakes-table th:first-child button').click();
      document.activeElement.blur();
    }""")
    page.click("#view-lakes .leaflet-control-zoom-in")
    page.mouse.move(2, 2)
    page.wait_for_timeout(600)
    page.evaluate("""() => { scrollTo(0, 500); const w = document.querySelector('#view-lakes .hub-table-wrap'); w.scrollTop = 37; }""")
    page.wait_for_timeout(500)
    before = page.evaluate(STATE)
    old = page.inner_text("#view-lakes .hub-details")
    site.set_lake(12.3)
    new_time = site.publish("lakes.geojson")
    page.evaluate(WATCH_PARTS)
    site.asked.clear()
    refocus(page)
    ok = until_time(page, new_time)
    page.wait_for_timeout(1200)
    holds_still(page, "Lakes")
    asked = list(site.asked)
    after = page.evaluate(STATE)
    details = page.inner_text("#view-lakes .hub-details")
    check("Lakes: the masthead shows the new time after the window gets the focus", ok, time_shown(page))
    check("Lakes: the chosen lake shows its new reading", "12.3" not in old and "12" in details and details != old, details[:200])
    for part, words in (("hash", "address"), ("fields", "filters"), ("sort", "sort order"), ("chosen", "chosen lake"), ("map", "map's view"),
                        ("y", "page's scroll place"), ("table", "table's scroll place"), ("rows", "rows shown"), ("figures", "figure numbers")):
        check(f"Lakes: kept, the {words}", before[part] == after[part], f"{before[part]} -> {after[part]}")
    check("Lakes: the old section is gone and no id is used twice", after["sections"] == 1 and after["ids"] == before["ids"], after)
    # sw.js is read to see whether the code changed; the background map is asked for in pieces, as always.
    check("Lakes: no app file is downloaded again", not [a for a in asked if not a.startswith(("data/", "basemap/")) and a != "sw.js"], asked)
    unchanged = [a for a in asked if "rivers" in a or "streamgages" in a or "counties" in a or "outline" in a]
    check("Lakes: only the manifest and the changed files are asked for", not unchanged and len([a for a in asked if a.startswith("data/")]) <= 6, asked)
    print(f"     requests after a data-only publish: {asked}")

    site.asked.clear()
    refocus(page)
    page.wait_for_timeout(1500)
    check("nothing new: one look asks for the manifest only", site.asked == ["data/manifest.json?check"], site.asked)


def half_hour(browser, site, watch):
    ctx = browser.new_context(viewport={"width": 1280, "height": 800}, service_workers="block")
    page = watch(ctx.new_page())
    page.clock.install()
    page.goto(site.base + "index.html#/groups")
    page.clock.run_for(3000)
    ui_check.accept_agreement(page)
    page.clock.run_for(3000)
    page.wait_for_selector("#app-ready", state="attached", timeout=WAIT)
    new_time = site.publish("lakes.geojson")
    page.clock.run_for(29 * 60 * 1000)
    early = new_time in time_shown(page)
    for _ in range(40):
        page.clock.run_for(5000)
        page.wait_for_timeout(200)
        if new_time in time_shown(page):
            break
    check("30 minutes in view bring the newer data, and not before", not early and new_time in time_shown(page), time_shown(page))
    ctx.close()


def streamflow_only(page, site):
    open_tab(page, site, f"#/lakes?id={LAKE}")
    page.evaluate("document.querySelector('#view-lakes .hub-view').dataset.mine = '1'")
    page.evaluate("location.hash = '#/streamflow'")
    until(page, "() => document.querySelector('#view-streamflow') && !document.querySelector('#view-streamflow [aria-busy=true]')")
    page.evaluate("document.querySelector('#view-streamflow .hub-view').dataset.mine = '1'")
    before = time_shown(page)
    site.publish("streamgages.geojson", daily=False)
    refocus(page)
    redrawn = until(page, "() => !document.querySelector('#view-streamflow .hub-view[data-mine]')")
    check("a streamflow-only publish draws Streamflow again", redrawn)
    until(page, "() => !document.querySelector('main [inert]')")
    check("a streamflow-only publish leaves the masthead's time, which covers every daily source", time_shown(page) == before, time_shown(page))
    page.evaluate("location.hash = '#/lakes'")
    page.wait_for_timeout(2500)
    check("a streamflow-only publish leaves Lakes as it is", page.locator("#view-lakes .hub-view[data-mine]").count() == 1)


def typing(page, site):
    open_tab(page, site, "#/streamflow")
    page.fill("#streamflow-search", "gascon")
    page.wait_for_timeout(1500)
    before, old_time = page.evaluate(STATE), time_shown(page)
    new_time = site.publish("streamgages.geojson")
    refocus(page)
    shown = until(page, "(b) => document.querySelector(b)", BUTTON)
    page.wait_for_timeout(2500)
    check("typing: the button is shown, in plain words", shown and page.inner_text(BUTTON) == "Newer data is available. Show it")
    check("typing: nothing else changes", time_shown(page) == old_time and page.evaluate(STATE) == before, [before, page.evaluate(STATE)])
    box = page.locator(BUTTON).bounding_box() or {}
    check("the button is inside the window", box and box["x"] >= 0 and box["y"] + box["height"] <= 900, box)
    page.focus(BUTTON)
    page.wait_for_timeout(1000)
    check("typing: the button stays while the keyboard is on it", page.evaluate("document.activeElement.closest('#newer-data') !== null"))
    page.keyboard.press("Enter")
    check("typing: pressing it shows the newer data", until_time(page, new_time), time_shown(page))
    check("typing: the keyboard is back in the search box", page.evaluate("document.activeElement.id") == "streamflow-search", page.evaluate("document.activeElement.outerHTML.slice(0, 80)"))
    after = page.evaluate(STATE)
    check("typing: the typed words and the rows they find stay", after["fields"] == before["fields"] and after["rows"] == before["rows"], after)
    check("typing: the button is gone", page.locator("#newer-data").count() == 0)
    page.evaluate("() => { const title = document.querySelector('#streamflow-title'); title.tabIndex = -1; title.focus(); }")
    new_time = site.publish("streamgages.geojson")
    refocus(page)
    check("the keyboard on the tab's heading stays there", until_time(page, new_time) and page.evaluate("document.activeElement.id") == "streamflow-title",
          page.evaluate("document.activeElement.outerHTML.slice(0, 80)"))


ON_PURPOSE = "left out on purpose by the test"
RUN_BUTTON = "Newer data is available. Run this survey again: Vernon County"  # names the report's own site: the form may hold another
SURVEY = """() => {
  const now = window.HubSurvey.current(), value = (id) => document.getElementById(id)?.value;
  return {
    place: now && now.result.title, made: now && now.result.package.saved, shown: !document.querySelector('#report').hidden,
    running: document.querySelector('#run').matches(':disabled, [aria-disabled="true"]'),
    form: [value('lat'), value('lon'), value('extra-0-lat'), value('extra-0-lon'), value('gpd')],
    time: document.querySelector('#data-status').textContent, head: document.querySelector('#survey-subtitle time')?.dateTime,
    button: document.querySelector('#newer-data')?.innerText || null,
  };
}"""
FINISHED = "() => !document.querySelector('#run').matches(':disabled, [aria-disabled=\"true\"]') && !document.querySelector('#report').hidden"


def survey_state(page):
    return page.evaluate(SURVEY)


def type_next_site(page, lat, lon):
    """The visitor begins the next survey: a new main point, a second one half typed, another amount. Nothing is run."""
    if not page.locator("#scenario-more").is_visible():
        page.click("#edit-scenario")
    if not page.locator("#extra-0-lat").count():
        page.click("#add-point")
    page.fill("#extra-0-lat", "37.")
    page.fill("#gpd", "2,500,0")
    page.fill("#lat", lat)
    page.fill("#lon", lon)
    return [lat, lon, "37.", "", "2,500,0"]


def press_and_wait(page, time, timeout=120000):
    """Press the button and wait for the finished report. Returns what the page said about its data's time meanwhile."""
    page.evaluate("""() => { window.said = []; window.saying = setInterval(() => {
      if (document.querySelector('#run').matches(':disabled, [aria-disabled="true"]')) said.push(document.querySelector('#data-status').textContent); }, 20); }""")
    page.click(BUTTON)
    until(page, "(t) => document.getElementById('data-status').textContent.includes(t) && !document.querySelector('#newer-data')", time, timeout)
    until(page, FINISHED, timeout=timeout)
    return page.evaluate("() => { clearInterval(saying); return [...new Set(said)]; }")


def typing_while_it_runs(page, site):
    """The run is slow, and the visitor goes on typing the next site all the while. Then the same button on a phone."""
    page.fill("#lon", "-9")
    new_time = site.publish("lakes.geojson", "water_wells/index.json")
    refocus(page)
    until(page, "(b) => document.querySelector(b)", BUTTON)
    site.slow["data/water_wells/"] = 2
    page.click("#lon")
    page.click(BUTTON)
    page.keyboard.press("End")
    page.wait_for_timeout(300)
    ran, place, typed = not page.evaluate(FINISHED), page.evaluate("scrollY"), "-9"
    while not page.evaluate(FINISHED) and len(typed) < 400:
        page.keyboard.type("1")
        typed += "1"
        page.wait_for_timeout(150)
    page.keyboard.type("22")
    site.slow.clear()
    until_time(page, new_time)
    after = page.evaluate("[document.querySelector('#lon').value, document.activeElement.id, scrollY]")
    check("survey: what is typed while it runs again all stays in its box, and the page stays where it is",
          ran and len(typed) > 8 and after == [typed + "22", "lon", place], [ran, typed + "22", place, after])

    site.publish("lakes.geojson")
    refocus(page)
    until(page, "(b) => document.querySelector(b)", BUTTON)
    page.set_viewport_size({"width": 390, "height": 844})
    page.evaluate("""() => {
      const run = document.querySelector('#run');
      const stops = [...document.querySelectorAll('#view-survey :is(a[href], button, input, select)')].filter((el) => !el.disabled && el.getClientRects().length);
      stops[stops.indexOf(run) - 1].focus({ preventScroll: true });
      scrollBy(0, run.getBoundingClientRect().bottom - innerHeight + 20);   // just under the notice
    }""")
    page.wait_for_timeout(300)
    covered = "() => document.querySelector('#newer-data').getBoundingClientRect().top < document.querySelector('#run').getBoundingClientRect().bottom"
    before = page.evaluate(covered)
    page.keyboard.press("Tab")
    page.wait_for_timeout(500)
    check("390 px wide: the Tab key brings the form's own button out from under the notice",
          before and page.evaluate("document.activeElement.id") == "run" and not page.evaluate(covered), [before, page.evaluate("document.activeElement.id")])
    page.set_viewport_size({"width": 1440, "height": 900})


def survey(page, site):
    """The Site survey with its real analysis (outside services do not answer here, as when one is down)."""
    page.goto("about:blank")
    open_tab(page, site, "#/about")
    page.evaluate("() => { window.madeMaps = []; L.Map.addInitHook(function () { madeMaps.push(this); }); }")
    open_tab(page, site, "#/survey")
    until(page, "() => navigator.serviceWorker.controller")
    page.fill("#lat", "38.0191")
    page.fill("#lon", "-94.2937")
    new_time = site.publish("streamgages.geojson", "lakes.geojson")
    refocus(page)
    check("survey: with no report, the time changes by itself", until_time(page, new_time), time_shown(page))
    check("survey: what was typed stays", page.input_value("#lat") == "38.0191" and page.input_value("#lon") == "-94.2937")
    page.click("#run")
    check("survey: it runs", until(page, FINISHED, timeout=180000), page.inner_text("#engine-status"))
    page.wait_for_timeout(800)
    first = survey_state(page)
    check("survey: a report made with the newest data has no button", first["button"] is None and new_time in first["time"] and first["place"].startswith("Vernon County"), first)

    # Newer data while another survey runs (the run button is only marked as running here), then the button.
    old_time = first["time"]
    new_time = site.publish("streamgages.geojson")
    page.evaluate("document.querySelector('#run').setAttribute('aria-disabled', 'true')")
    refocus(page)
    says = until(page, "() => /run this survey again when it finishes/.test(document.querySelector('#newer-data p')?.textContent || '')")
    check("survey: while one runs, a line says it can be run again after it", says and page.locator(BUTTON).count() == 0)
    page.evaluate("document.querySelector('#run').removeAttribute('aria-disabled')")
    shown = until(page, "(b) => document.querySelector(b)", BUTTON)
    page.wait_for_timeout(1000)
    now = survey_state(page)
    check("survey: a finished report and its time stay, with a button that says what it does",
          shown and now["button"] == RUN_BUTTON and now["time"] == old_time and now["shown"] and now["made"] == first["made"], now)

    # No new report: the old one, its time and the button stay.
    page.evaluate("(why) => { window.realFiles = window.siteFiles; window.siteFiles = () => Promise.reject(new Error(why)); }", ON_PURPOSE)
    page.click(BUTTON)
    page.wait_for_timeout(500)
    back = until(page, FINISHED, timeout=60000) and until(page, "(b) => document.querySelector(b)", BUTTON)
    page.evaluate("() => { window.siteFiles = window.realFiles; }")
    now = survey_state(page)
    check("survey: when it cannot run, the old report, its time and the button stay",
          back and now["made"] == first["made"] and now["time"] == old_time and now["button"] == RUN_BUTTON and "could not be run again" in page.inner_text("#engine-status"), now)

    # The next site is being typed: the survey on screen runs again, and the typed entries stay.
    typed = type_next_site(page, "36.6", "-91.5")
    page.evaluate("document.querySelector('#view-survey .leaflet-container').scrollIntoView({ block: 'center' })")
    page.click("#view-survey .leaflet-control-zoom-out")
    page.wait_for_timeout(600)
    page.evaluate("() => { const map = madeMaps.at(-1); window.viewBefore = [map.getCenter(), map.getZoom()]; }")
    said = press_and_wait(page, new_time)
    page.wait_for_timeout(500)
    now = survey_state(page)
    check("survey: with the next site typed in, the button runs the survey on screen again", now["place"].startswith("Vernon County") and now["made"] > first["made"], now)
    check("survey: with the next site typed in, every entry stays as typed", now["form"] == typed, [typed, now["form"]])
    check("survey: the time changes when the new report is there, not before", said == [old_time] and new_time in now["time"] and now["button"] is None, [said, now])
    moved = page.evaluate("""() => { const map = madeMaps.at(-1), [center, zoom] = viewBefore;
      return [map.latLngToContainerPoint(center).distanceTo(map.getSize().divideBy(2)), map.getZoom() - zoom]; }""")
    check("survey: the map's view stays", moved[0] < 3 and moved[1] == 0, f"{moved[0]:.1f} pixels, {moved[1]} zoom steps")

    # Half a form: the same, and no complaint about the form.
    typed = type_next_site(page, "", "-91.5")
    old, new_time = now, site.publish("lakes.geojson")
    refocus(page)
    until(page, "(b) => document.querySelector(b)", BUTTON)
    press_and_wait(page, new_time)
    now = survey_state(page)
    check("survey: with half a form, the button runs the survey on screen again", now["place"].startswith("Vernon County") and now["made"] > old["made"] and new_time in now["time"], now)
    check("survey: half a form stays, with no error shown", now["form"] == typed and not page.inner_text("#form-error").strip(), [now["form"], page.inner_text("#form-error")])

    typing_while_it_runs(page, site)
    now = survey_state(page)

    # A saved survey that was opened: its "what changed" table is there after the new run too.
    saved = page.evaluate("window.HubSurvey.current().result.package")
    page.click("#open-saved-toggle")
    page.set_input_files("#open-saved input[type=file]", {"name": "saved.json", "mimeType": "application/json", "buffer": json.dumps(saved).encode()})
    compared = "(made) => { const now = window.HubSurvey.current(); return Boolean(now && now.result.compare) && now.result.package.saved > made; }"
    opened = until(page, compared, now["made"], 120000) and until(page, FINISHED)
    now, new_time = survey_state(page), site.publish("lakes.geojson")
    refocus(page)
    until(page, "(b) => document.querySelector(b)", BUTTON)
    press_and_wait(page, new_time)
    check("survey: an opened saved survey is still compared with after the button ran it again",
          opened and page.evaluate(compared, now["made"]) and page.evaluate("window.HubSurvey.current().result.compare.saved") == saved["saved"], [now, survey_state(page)])
    now = survey_state(page)

    # Opened again by the visitor with newer data out: the kept report says how old it is.
    old, new_time = now, site.publish("streamgages.geojson")
    page.reload()
    page.wait_for_selector("#app-ready", state="attached", timeout=WAIT)
    shown = until(page, "(b) => document.querySelector(b)", BUTTON)
    page.wait_for_timeout(700)
    now = survey_state(page)
    check("survey: opened again, the kept report shows its own time and the button",
          shown and now["made"] == old["made"] and now["time"] == old["time"] and now["button"] == RUN_BUTTON, [old, now])
    page.evaluate("location.hash = '#/about'")
    check("survey: another tab shows the newest time meanwhile", until_time(page, new_time), time_shown(page))
    page.evaluate("location.hash = '#/survey'")
    check("survey: back on the survey, its own time again", until_time(page, old["time"]), time_shown(page))

    # The hub's code changed too: the page opens again, the survey runs, the typed entries are back.
    typed = type_next_site(page, "36.6", "-91.5")
    page.evaluate("window.stillThisPage = true")
    with (site.folder / "js" / "format.js").open("a", encoding="utf-8") as file:
        file.write("\nwindow.newCode = 'survey';\n")
    site.stamp()
    new_time = site.publish("lakes.geojson")
    refocus(page)
    until(page, "async () => await window.HubApp.codeChanged()")
    page.wait_for_timeout(2500)
    page.click(BUTTON)
    until(page, "() => !window.stillThisPage && document.getElementById('app-ready')", timeout=60000)
    done = until(page, "(t) => document.getElementById('data-status').textContent.includes(t)", new_time, 180000) and until(page, FINISHED, timeout=60000)
    page.wait_for_timeout(500)
    now = survey_state(page)
    check("survey: with changed app files, the page opens with the new code and runs the survey again",
          done and page.evaluate("window.newCode") == "survey" and now["place"].startswith("Vernon County") and now["made"] > old["made"] and now["button"] is None, now)
    check("survey: with changed app files, every typed entry is back", now["form"] == typed, [typed, now["form"]])


# The reopened run's comparison: the words that count the changes, and the drought category it gives for today's run.
COMPARED = """() => {
  const row = [...document.querySelectorAll('#survey-run tr')].find((tr) => tr.cells[0] && tr.cells[0].innerText.startsWith('Drought category'));
  return [document.querySelector('#survey-run').innerText.match(/\\d+ of \\d+ items changed/)?.[0], row && row.cells[2] && row.cells[2].innerText];
}"""


def says_today(page, category):
    """Waits until the comparison's own column for today's run has this category; returns whether the report has it too."""
    there = until(page, f"(c) => (({COMPARED})()[1] || '').includes(c)", category, 60000)
    return there and category in page.inner_text("#report-body")


def receipt(page, site):
    """A survey reopened from its run receipt: the saved run and today's run, side by side above the report."""
    page.goto("about:blank")
    site.set_drought(0)
    site.publish("drought_by_county.json")
    open_tab(page, site, "#/survey")
    page.fill("#lat", "38.0191")
    page.fill("#lon", "-94.2937")
    page.click("#run")
    until(page, FINISHED, timeout=180000)
    page.locator("#survey-packet-tools button").first.click()
    until(page, "() => document.querySelector('a.sv-packet-receipt')")
    address = page.evaluate("new URL(document.querySelector('a.sv-packet-receipt').href).hash")
    for other in page.context.pages:
        if other != page:
            other.close()
    page.goto("about:blank")
    open_tab(page, site, address)
    page.get_by_role("button", name="Re-check with today's data").click()
    first = says_today(page, "D0")
    counted = page.evaluate(COMPARED)[0]
    check("receipt: re-checked with the same data, nothing changed", first and counted.startswith("0 of"), page.evaluate(COMPARED))

    # Newer data, and the next site typed in: the report and the comparison above it change together.
    site.set_drought(4)
    new_time = site.publish("drought_by_county.json")
    refocus(page)
    until(page, "(b) => document.querySelector(b)", BUTTON)
    typed = type_next_site(page, "36.6", "-91.5")
    press_and_wait(page, new_time)
    both = says_today(page, "D4 Exceptional drought")
    now = page.evaluate(COMPARED)
    check("receipt: after the button, the comparison gives the new report's answer", both and not now[0].startswith("0 of"), now)
    check("receipt: after the button, every entry stays as typed", survey_state(page)["form"] == typed, [typed, survey_state(page)["form"]])

    # The hub's code changed too: the page opens again, and both come back without another press.
    page.evaluate("window.stillThisPage = true")
    with (site.folder / "js" / "format.js").open("a", encoding="utf-8") as file:
        file.write("\nwindow.newCode = 'receipt';\n")
    site.stamp()
    site.set_drought(2)
    new_time = site.publish("drought_by_county.json")
    refocus(page)
    until(page, "async () => await window.HubApp.codeChanged()")
    page.wait_for_timeout(2500)
    page.click(BUTTON)
    until(page, "() => !window.stillThisPage && document.getElementById('app-ready')", timeout=60000)
    done = until(page, FINISHED, timeout=120000)
    both = says_today(page, "D2 Severe drought")
    now = survey_state(page)
    check("receipt: with changed app files, the page opens with the new code, runs the survey again and compares it",
          done and both and page.evaluate("window.newCode") == "receipt" and now["place"] == "Vernon County" and new_time in now["time"] and now["button"] is None, [done, page.evaluate(COMPARED), now])
    check("receipt: with changed app files, every typed entry is back", now["form"] == typed, [typed, now["form"]])


def other_tabs(page, site):
    # Overview twice, with nothing chosen and then with a record chosen: only with nothing chosen does it fit its map to a changed frame.
    for tab, address in (("overview", "#/overview"), ("overview", "#/overview?layer=lakes"), ("groups", "#/groups"), ("streamflow", "#/streamflow"),
                         ("groundwater", "#/groundwater"), ("drought", "#/drought"), ("about", "#/about")):
        page.goto("about:blank")
        open_tab(page, site, address)
        if tab == "groups":
            page.locator("#view-groups button[data-id]").nth(2).click()
        elif tab != "about" and address != "#/overview":
            page.locator("#view-" + tab + " .hub-table:visible .hub-row-button").nth(3).click()
        zoom = page.locator(f"#view-{tab} .leaflet-control-zoom-in")
        if zoom.count():
            zoom.first.click()
        page.mouse.move(2, 2)
        page.evaluate("() => { document.activeElement.blur(); scrollTo(0, 500); }")  # far enough for a side column to be held in the window
        page.wait_for_timeout(900)
        before = page.evaluate(STATE)
        words = len(page.inner_text(f"#view-{tab}"))
        new_time = site.publish("lakes.geojson", "streamgages.geojson", "obs_wells.geojson", "drought_by_county.json")
        page.evaluate(WATCH_PARTS)
        refocus(page)
        ok = until_time(page, new_time)
        page.wait_for_timeout(900)
        holds_still(page, f"{tab} ({address})")
        after = page.evaluate(STATE)
        check(f"{tab} ({address}): comes back whole with the newer data", ok and before == after and abs(len(page.inner_text(f"#view-{tab}")) - words) < 40,
              {k: (before[k], after[k]) for k in before if before[k] != after[k]} or time_shown(page))


# The next tab drawn again is kept from finishing, until the mark is taken away.
HOLD = """() => new MutationObserver((changes, watcher) => {
  const section = changes.flatMap((change) => [...change.addedNodes]).find((node) => node.localName === 'section');
  if (!section) return;
  watcher.disconnect();
  section.insertAdjacentHTML('beforeend', '<i id="held" aria-busy="true" hidden></i>');
}).observe(document.querySelector('main'), { childList: true })"""


def click_meanwhile(page, site):
    """A record is clicked in the old tab's picture, while the new tab is drawn under it."""
    for tab, address in (("lakes", f"#/lakes?id={LAKE}"), ("streamflow", "#/streamflow")):
        page.goto("about:blank")
        open_tab(page, site, address)
        button = page.locator(f"#view-{tab} .hub-table:visible .hub-row-button").nth(4)
        button.scroll_into_view_if_needed()
        page.wait_for_timeout(500)
        record, box = button.evaluate("(el) => el.closest('tr').dataset.id"), button.bounding_box()
        page.evaluate(HOLD)
        new_time = site.publish("lakes.geojson", "streamgages.geojson")
        refocus(page)
        held = until(page, "() => document.querySelector('#held') && document.querySelector('main > section[inert]')")
        page.mouse.click(box["x"] + 6, box["y"] + 6)
        page.wait_for_timeout(300)
        page.evaluate("document.querySelector('#held')?.remove()")
        ok = until_time(page, new_time)
        page.wait_for_timeout(700)
        chosen, where = page.evaluate(STATE)["chosen"], page.evaluate("location.hash")
        check(f"{tab}: a record clicked while the tab is drawn again is the chosen one, and the address says so",
              held and ok and chosen == [record] and f"id={record}" in where, [held, ok, record, chosen, where])


def failed_download(page, site):
    open_tab(page, site, "#/groundwater")
    old_time = time_shown(page)
    new_time = site.publish("obs_wells.geojson")
    site.broken.add("data/obs_wells.geojson")
    refocus(page)
    page.wait_for_timeout(3000)
    check("a failed download changes nothing", time_shown(page) == old_time and page.locator("#newer-data").count() == 0)
    site.broken.clear()
    refocus(page)
    check("the next look gets the newer data", until_time(page, new_time), time_shown(page))


def new_code(page, site):
    page.goto("about:blank")
    open_tab(page, site, f"#/lakes?id={LAKE}")
    until(page, "() => navigator.serviceWorker.controller")
    page.evaluate("""() => {
      const filter = [...document.querySelectorAll('#view-lakes select[id*=filter]')].find((s) => s.options.length > 2);
      filter.value = filter.options[1].value; filter.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('#lakes-table th:first-child button').click();
    }""")
    page.click("#view-lakes .leaflet-control-zoom-in")
    page.wait_for_timeout(900)
    page.evaluate("window.stillThisPage = true; scrollTo(0, 120); document.activeElement.blur()")
    page.wait_for_timeout(500)
    before = page.evaluate(STATE)
    with (site.folder / "js" / "format.js").open("a", encoding="utf-8") as file:
        file.write("\nwindow.newCode = true;\n")
    site.stamp()
    new_time = site.publish("lakes.geojson")
    refocus(page)
    check("changed app files: the button, not a mix of old and new code", until(page, "(b) => document.querySelector(b)", BUTTON))
    page.click(BUTTON)
    until(page, "() => !window.stillThisPage && document.getElementById('app-ready')")
    check("changed app files: the page opens again with the new code and data", page.evaluate("window.newCode === true") and until_time(page, new_time), time_shown(page))
    page.wait_for_timeout(2500)
    after = page.evaluate(STATE)
    check("changed app files: the filters, sort order, chosen lake, map's view and scroll place are back", before == after, {k: (before[k], after[k]) for k in before if before[k] != after[k]})


def memory(page, site):
    """Each redraw must let go of the old tab. Counted after a cleanup of the memory, as the browser's own tools do."""
    tools = page.context.new_cdp_session(page)
    for tab, address in (("streamflow", "#/streamflow?id=06933500"), ("groundwater", "#/groundwater")):
        page.goto("about:blank")
        open_tab(page, site, address)
        counts = []
        for _ in range(4):
            new_time = site.publish("streamgages.geojson", "obs_wells.geojson")
            refocus(page)
            until_time(page, new_time)
            page.wait_for_timeout(600)
            tools.send("HeapProfiler.collectGarbage")
            tools.send("HeapProfiler.collectGarbage")
            counts.append(tools.send("Memory.getDOMCounters")["nodes"])
        check(f"{tab}: after 4 redraws the page holds about as many elements as after 1", counts[-1] < counts[0] * 1.15, counts)


def offline(page, site):
    open_tab(page, site, "#/overview")
    # Groundwater and Drought are not opened: their saved copies must still be the newest.
    wells = site.read("obs_wells.geojson")
    day = site.newer.date() - timedelta(days=1)
    wells["metadata"]["data_date"] = day.isoformat()
    site.write("obs_wells.geojson", wells)
    new_time = site.publish("obs_wells.geojson", "lakes.geojson")
    page.goto("about:blank")
    open_tab(page, site, "#/about")       # opened with newer data out: the saved copies follow
    page.wait_for_timeout(6000)
    site.stop()
    page.goto("about:blank")
    open_tab(page, site, "#/groundwater")
    line = time_shown(page)
    check("offline: the saved copy opens and says how old it is", line.startswith("Offline: data as of") and new_time in line, line)
    check("offline: the saved data are as new as the line says", any(
        f"{day:{month}} {day.day}, {day.year}" in page.inner_text("#view-groundwater") for month in ("%B", "%b")))
    site.start()
    newer = site.publish("obs_wells.geojson")
    refocus(page)
    check("back online: the newer data come by themselves", until_time(page, newer) and "Offline" not in time_shown(page), time_shown(page))


def main():
    errors = []

    def watch(page):
        page.on("pageerror", lambda e: errors.append(f"page error: {e.stack}"))
        page.on("console", lambda m: m.type == "error" and "Failed to load resource" not in m.text and ON_PURPOSE not in m.text and errors.append(f"console error: {m.text[:200]}"))
        return page

    started = time.monotonic()
    with tempfile.TemporaryDirectory() as folder, sync_playwright() as p:
        site = Site(folder)
        browser = p.chromium.launch()
        ctx = browser.new_context(viewport={"width": 1440, "height": 900})
        ctx.route(lambda url: not url.startswith(site.base), lambda route: route.abort())
        page = watch(ctx.new_page())
        only = sys.argv[1:]
        for step in (lakes, phone, streamflow_only, typing, survey, receipt, other_tabs, click_meanwhile, failed_download, new_code, memory, offline):
            if not only or step.__name__ in only:
                step(page, site)
        if not only or "half_hour" in only:
            half_hour(browser, site, watch)
        check("no browser error", not errors, errors[:4])
        browser.close()
        site.stop()
    failed = RESULTS.count(False)
    print(f"{len(RESULTS) - failed} of {len(RESULTS)} checks passed in {time.monotonic() - started:.0f}s")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
