#!/usr/bin/env python3
"""Browser test of the review packet and the run receipt (task-20261230-031).

Run from the repository top:

    python3 tests/ui/test_packet.py [--shots DIR]

It serves site/ from a small local web server on a free port and drives
Chromium (Playwright) through both kinds of run, as a reviewer would:

  Plate 8, a drawdown site result (Vernon County, 1,050 ft, 1,000,000
  gallons a day, 180 days):
    - "Review packet and run receipt" opens the printable packet, which
      holds the exact DRAFT sentence, the inputs, results, data dates,
      engine and values versions, sources and the receipt link; the run in
      the receipt is the result on screen;
    - saved as a PDF, the packet holds the whole receipt link as a link, on
      one page (so does the Site survey's packet);
    - the receipt link, opened in a fresh browser, puts the same inputs
      back on the site screen and shows the saved results;
    - "Re-check with today's data" sets the saved run and today's run side
      by side; a saved run with an older engine, older data and a different
      number shows exactly those items as changed (recheck=1 opens straight
      to the comparison);
    - a damaged or cut-short receipt, a Site survey's receipt and a
      receipt carrying HTML fail cleanly or stay plain text;
    - changing an input afterwards takes run= out of the address.
  Plate 7, a Site survey (the same point), and the printable report page:
    - the same, with the survey run in the browser (Python) and its saved
      scenario put back in the form.

Throughout: no browser error, the reopened panels and comparisons are
legible at 1440x900 and 1280x800 (text 11 px or more, nothing clipped, no
em dash, no sideways scroll), and no request leaves the site. The survey's
own public services (USGS and NOAA, which the survey has always asked for
the river trace and flows) are answered by this test with a local stand-in,
so nothing leaves the machine; the packet page and Plate 8 ask for none.

Prints PASS or FAIL per check and exits with 1 when any check fails.
Owner: survey-packet (task-20261230-031).
"""

import argparse
import functools
import http.server
import json
import re
import socketserver
import sys
import threading
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
SITE = ROOT / "site"
DRAFT_JS = (SITE / "js" / "draft.js").read_text(encoding="utf-8")
DRAFT = re.search(r'DRAWDOWN:\s*"([^"]+)"', DRAFT_JS).group(1)
AGREEMENT_VERSION = re.search(r'AGREEMENT_VERSION:\s*"([^"]+)"', DRAFT_JS).group(1)
ENGINE_VERSION = re.search(r'ENGINE_VERSION\s*=\s*"([^"]+)"', (SITE / "drawdown" / "engine" / "version.js").read_text(encoding="utf-8")).group(1)
VALUES_VERSION = json.loads((SITE / "drawdown" / "data" / "values" / "county_values.json").read_text(encoding="utf-8"))["values_version"]
GRID_DATE = json.loads((SITE / "drawdown" / "data" / "grid" / "index.json").read_text(encoding="utf-8"))["built"][:10]
# The survey's own public services (index.html's connect-src), answered here by a local stand-in.
SURVEY_SERVICES = ("https://api.water.usgs.gov/", "https://api.water.noaa.gov/", "https://api.waterdata.usgs.gov/")
# Files only the published site has (scripts/ui_check.py LOCAL_ONLY).
LOCAL_ONLY = ("basemap/missouri.pmtiles", "py/analysis/", "data/history/")
VERNON = "drawdown/index.html#/site?lat=38.0191&lon=-94.2937&depth=1050&rate=1000000&days=180"
SURVEY = "index.html#/survey?lat=38.0191&lon=-94.2937"
LINK_TARGET_CHARS = 6000
SIZES = [(1440, 900), (1280, 800)]
MIN_PX = 11
HOSTILE = '<img src=x onerror="window.__owned=1"><script>window.__owned=2</script>'

# ---- In-page helpers ---------------------------------------------------------------------------

# The run held in this page's address (the packet page, or any page with run=).
READ_RUN = """async () => {
  const m = await import(new URL("%s", document.baseURI).href);
  return m.readReceipt(location.href);
}"""

# A new receipt link for a changed copy of a run (made with the site's own receipt.js).
MAKE_RECEIPT = """async ({ run, extra }) => {
  const m = await import(new URL("%s", document.baseURI).href);
  return (await m.makeReceipt(run)) + (extra || "");
}"""

# Plate 8's store, the one js/main.js uses (the same module address gives the same module).
DD_STATE = """async () => {
  const { store } = await import(new URL("js/store.js", document.baseURI).href);
  const s = store.get();
  return { scenario: s.scenario, checkMile: s.checkMile, status: s.status, carry: s.carry,
           worst: s.result && s.result.mgs_method ? s.result.mgs_method.worst.drop_ft_at_check : null,
           answer: s.result && s.result.headline ? s.result.headline.answer : null };
}"""

# How many items a part of a run has, as the packet and the panels list them.
COUNT_ITEMS = """async ({ part }) => {
  const m = await import(new URL("%s", document.baseURI).href);
  return m.flatten(part).length;
}"""

# Measured legibility of one part of the page: text size, clipping, em dash, sideways scroll.
MEASURE = r"""({ selector, minPx }) => {
  const root = document.querySelector(selector);
  if (!root) return [`nothing matches ${selector}`];
  const problems = [];
  const doc = document.documentElement;
  if (doc.scrollWidth > window.innerWidth + 1) problems.push(`sideways scroll: ${doc.scrollWidth}px in a ${window.innerWidth}px window`);
  const visible = (el) => { const s = getComputedStyle(el), r = el.getBoundingClientRect(); return s.visibility !== "hidden" && s.display !== "none" && r.width > 0 && r.height > 0; };
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement, text = node.textContent.trim();
    if (!text || !el || !visible(el) || el.closest(".visually-hidden")) continue;
    const size = parseFloat(getComputedStyle(el).fontSize);
    if (size + 0.01 < minPx) problems.push(`text ${size}px: "${text.slice(0, 40)}"`);
  }
  for (const el of root.querySelectorAll("*")) {
    if (!visible(el) || !el.textContent.trim()) continue;
    const s = getComputedStyle(el), hides = (v) => v === "hidden" || v === "clip";
    if ((hides(s.overflowX) && el.scrollWidth > el.clientWidth + 1) || (hides(s.overflowY) && el.scrollHeight > el.clientHeight + 1)) problems.push(`clipped: "${el.textContent.trim().slice(0, 40)}"`);
  }
  // A word broken letter by letter: a table cell narrower than its longest word.
  for (const cell of root.querySelectorAll("th, td")) {
    if (!visible(cell)) continue;
    const words = cell.textContent.trim().split(/\s+/).filter((w) => w.length > 3);
    if (words.length && cell.scrollWidth > cell.clientWidth + 1) problems.push(`cell wider than its column: "${cell.textContent.trim().slice(0, 30)}"`);
  }
  if (root.innerText.includes("\u2014")) problems.push("em dash (U+2014)");
  return problems.slice(0, 12);
}"""


def until(page, expression, timeout_ms=15000):
    """Waits until a function run in the page returns something true. (page.wait_for_function turns its
    predicate into code from a string, which the pages' security policy rightly refuses.)"""
    waited = 0
    while waited <= timeout_ms:
        if page.evaluate(expression):
            return True
        page.wait_for_timeout(100)
        waited += 100
    raise TimeoutError(f"still false after {timeout_ms} ms: {expression}")


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def serve():
    handler = functools.partial(Quiet, directory=str(SITE))
    server = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


class Run:
    """The browser, the record of every request and error, and the PASS/FAIL list."""

    def __init__(self, browser, base, shots):
        self.browser, self.base, self.shots = browser, base, shots
        self.results = []
        self.requests = []      # (page address, request address)
        self.errors = []        # (page address, error)
        self.contexts = []

    def check(self, name, ok, detail=""):
        self.results.append((name, bool(ok), detail))
        print(f"{'PASS' if ok else 'FAIL'} {name}" + (f"\n    {detail}" if detail and not ok else ""), flush=True)
        return ok

    def context(self, size=SIZES[0]):
        """A fresh browser (no history, no storage) with the agreement already given."""
        ctx = self.browser.new_context(viewport={"width": size[0], "height": size[1]})
        ctx.add_init_script(f"try {{ localStorage.setItem('wdh-agreement', {json.dumps(AGREEMENT_VERSION)}); }} catch (e) {{}}")

        def stand_in(route):
            route.fulfill(status=503, body="Test stand-in: the live service is not asked during this test.",
                          headers={"access-control-allow-origin": "*", "content-type": "text/plain"})
        for host in SURVEY_SERVICES:
            ctx.route(host + "**", stand_in)
        ctx.on("page", self.watch)
        self.contexts.append(ctx)
        return ctx

    def watch(self, page):
        page.on("request", lambda request: self.requests.append((page.url, request.url)))
        page.on("pageerror", lambda error: self.errors.append((page.url, f"page error: {error}")))

        def console(message):
            text = message.text
            if message.type != "error" or "Failed to load resource" in text:
                return  # a 404 of a published-only file or the stand-in's 503
            self.errors.append((page.url, f"console error: {text[:200]}"))
        page.on("console", console)

        def response(resp):
            url = resp.url
            if resp.status >= 400 and url.startswith(self.base) and not any(part in url for part in LOCAL_ONLY):
                self.errors.append((page.url, f"HTTP {resp.status} {url.replace(self.base, '')}"))
        page.on("response", response)

    def shot(self, page, name, full=False):
        if self.shots:
            page.screenshot(path=str(Path(self.shots) / f"{name}.png"), full_page=full)

    def measure(self, page, selector, label):
        """The measured checks of one part of the page at both desktop sizes."""
        problems = []
        for width, height in SIZES:
            page.set_viewport_size({"width": width, "height": height})
            page.wait_for_timeout(250)
            problems += [f"{width}x{height}: {p}" for p in page.evaluate(MEASURE, {"selector": selector, "minPx": MIN_PX})]
        page.set_viewport_size({"width": SIZES[0][0], "height": SIZES[0][1]})
        self.check(f"{label}: legible at 1440x900 and 1280x800", not problems, "; ".join(problems[:6]))

    def module(self, path):
        return self.base + path


# ---- the packet page -----------------------------------------------------------------------------

def packet_checks(run, packet, kind, label, expect_receipt_start):
    """The packet page: DRAFT sentence, the six parts, the receipt link. Returns (receipt link, run in it)."""
    packet.wait_for_selector(".packet-receipt__link", timeout=30000)
    text = packet.inner_text("#packet")
    draft_lines = packet.locator("#packet [data-draft-sentence]").all_inner_texts()
    run.check(f"{label}: the packet holds the exact DRAFT sentence", DRAFT in draft_lines or any(line.strip() == DRAFT for line in draft_lines), f"found {draft_lines}")
    parts = ["1. Inputs", "2. Results", "3. Data dates", "4. Engine and values versions", "5. Sources", "6. Run receipt"]
    missing = [p for p in parts if p not in text]
    run.check(f"{label}: the packet has inputs, results, data dates, versions, sources and the receipt", not missing, f"missing {missing}")
    link = packet.input_value(".packet-receipt__link")
    run.check(f"{label}: the receipt link reopens the run on its own plate and is short", link.startswith(run.base + expect_receipt_start) and len(link) < LINK_TARGET_CHARS,
              f"{link[:90]}... ({len(link)} characters)")
    saved = packet.evaluate(READ_RUN % run.module("packet/receipt.js"))
    run.check(f"{label}: the packet's receipt is a {kind} run", saved.get("kind") == kind, f"kind {saved.get('kind')}")
    return link, saved, text


def pdf_links(pdf):
    """The web links on each page of a PDF that Chromium made, as [[address, ...], ...]. Chromium leaves everything but the
    drawing itself as plain text: a page lists its links by object number, and each link object holds its address."""
    objects = dict(re.findall(rb"\n(\d+) 0 obj\n(.*?)\nendobj", pdf, re.S))
    pages = []
    for body in objects.values():
        if body.startswith(b"<</Type /Page\n"):
            listed = re.search(rb"/Annots \[([^\]]*)\]", body)
            links = [re.search(rb"/URI \((.*?)(?<!\\)\)", objects[n]) for n in re.findall(rb"(\d+) 0 R", listed[1])] if listed else []
            pages.append([re.sub(rb"\\(.)", rb"\1", found[1]).decode("latin-1") for found in links if found])
    return pages


def check_pdf(run, packet, label, link):
    """Saved as a PDF, the packet still opens its run with a click, and no page foot cuts the receipt in two."""
    pages = pdf_links(packet.pdf(prefer_css_page_size=True))
    holding = [number for number, links in enumerate(pages, 1) if link in links]
    run.check(f"{label}: the saved PDF holds the whole receipt link, on one page", len(holding) == 1, f"on pages {holding} of {len(pages)}; {sum(map(len, pages))} links in all")


def open_packet(ctx, page, selector):
    with ctx.expect_page(timeout=30000) as info:
        page.click(selector)
    packet = info.value
    packet.wait_for_load_state("domcontentloaded")
    return packet


# ---- Plate 8 ---------------------------------------------------------------------------------------

def drawdown(run):
    ctx = run.context()
    page = ctx.new_page()
    page.goto(run.base + VERNON)
    page.wait_for_selector(".rt__packet", timeout=90000)
    run.check("drawdown: the site result has the Review packet button", page.locator(".rt__packet").inner_text().strip() == "Review packet and run receipt")
    state = page.evaluate(DD_STATE)
    packet = open_packet(ctx, page, ".rt__packet")
    link, saved, text = packet_checks(run, packet, "drawdown", "drawdown", "drawdown/index.html#/site?run=")
    run.shot(packet, "drawdown_packet", full=True)
    check_pdf(run, packet, "drawdown", link)
    want = {"lat": 38.0191, "lon": -94.2937, "rate_gpd": 1000000, "days": 180, "depth_ft": 1050}
    got = {k: saved["inputs"].get(k) for k in want}
    run.check("drawdown: the receipt holds the inputs on screen", got == want and saved["inputs"].get("check_mi") == state["checkMile"], f"{got}, check_mi {saved['inputs'].get('check_mi')}")
    run.check("drawdown: the receipt holds the results on screen (answer, worst case)",
              saved["results"].get("answer") == state["answer"] and abs(saved["results"].get("worst_ft") - state["worst"]) <= 1e-5 * abs(state["worst"]),
              f"{saved['results'].get('answer')} / {saved['results'].get('worst_ft')} against {state['answer']} / {state['worst']}")
    run.check("drawdown: engine and values versions and the grid's data date are recorded",
              saved["engine_version"] == ENGINE_VERSION and saved["values_version"] == VALUES_VERSION and saved["data_dates"].get("data/grid/index.json") == GRID_DATE
              and ENGINE_VERSION in text and VALUES_VERSION in text,
              f"{saved['engine_version']}, {saved['values_version']}, {saved['data_dates']}")
    needed = ["worst_ft", "central_ft", "central_low_ft", "central_high_ft", "rating", "site_test", "disagreement"]
    run.check("drawdown: the results carry the worst case, central value and range, rating, site test and disagreement", all(k in saved["results"] for k in needed),
              f"missing {[k for k in needed if k not in saved['results']]}")
    run.check("drawdown: sources are listed by name", len(saved["sources"]) >= 2 and any("county workbook" in s["name"] for s in saved["sources"]), f"{[s['name'] for s in saved['sources']][:4]}")
    status_link = page.locator(".rt__status a.rt__receipt")
    run.check("drawdown: the line under the button offers the same receipt link", status_link.count() == 1 and status_link.get_attribute("href") == link)
    packet.close()

    # The receipt in a fresh browser.
    ctx2 = run.context()
    again = ctx2.new_page()
    again.goto(link)
    again.wait_for_selector("#rt-open [data-recheck]:not([disabled])", timeout=90000)
    back = again.evaluate(DD_STATE)
    s = back["scenario"]
    restored = {k: s.get(k) for k in ["lat", "lon", "rate_gpd", "days", "depth_ft", "limit_ft", "radius_mi"]}
    expected = {k: saved["inputs"].get(k) for k in restored}
    run.check("drawdown: the receipt reopens the same inputs", restored == expected and back["checkMile"] == saved["inputs"]["check_mi"] and back["carry"].get("run"),
              f"{restored} against {expected}; mile {back['checkMile']}; carry {list(back['carry'])}")
    dials = again.evaluate("() => [...document.querySelectorAll('.say .sentence input.num')].map((field) => field.value)")
    run.check("drawdown: the sentence's dials show the saved amount, days and depth", dials[:3] == ["1,000,000", "180", "1,050"], f"{dials}")
    panel = again.inner_text("#rt-open")
    run.check("drawdown: the panel shows the saved results", "Reopened from a run receipt" in panel and saved["results"]["answer"] in panel and saved["made"][:4] in panel)
    again.click("#rt-open .rt-open__all summary")
    rows = again.locator("#rt-open .rt-open__all tbody tr").count()
    items = again.evaluate(COUNT_ITEMS % run.module("packet/recheck.js"), {"part": saved["inputs"]}) + again.evaluate(COUNT_ITEMS % run.module("packet/recheck.js"), {"part": saved["results"]})
    run.check("drawdown: every saved input and result is listed", rows == items, f"{rows} rows, {items} items")
    run.shot(again, "drawdown_reopened")
    run.measure(again, "#rt-open", "drawdown: the reopened panel")

    again.click("#rt-open [data-recheck]")
    again.wait_for_selector("#rt-open section.rc", timeout=30000)
    summary = again.inner_text("#rt-open .rc__summary")
    heads = again.locator("#rt-open section.rc thead th").all_inner_texts()
    run.check("drawdown: re-check shows the saved run and today's run side by side", any(h.startswith("Saved run") for h in heads) and any(h.startswith("Today's run") for h in heads)
              and re.match(r"^0 of \d+ items changed\. Nothing changed\.$", summary), f"{summary}; {heads}")
    until(again, "() => location.hash.includes('recheck=1')", 5000)
    run.check("drawdown: the address says the comparison is showing (recheck=1)", "recheck=1" in again.evaluate("location.hash"))
    run.shot(again, "drawdown_recheck", full=True)
    run.measure(again, "#rt-open", "drawdown: the comparison")

    # A saved run that differs: older engine, older grid date, a different worst case.
    changed = json.loads(json.dumps(saved))
    changed["engine_version"] = "2026.12.30.0"
    changed["data_dates"]["data/grid/index.json"] = "2026-11-30"
    changed["results"]["worst_ft"] = round(saved["results"]["worst_ft"] * 2, 3)
    other = again.evaluate(MAKE_RECEIPT % run.module("packet/receipt.js"), {"run": changed, "extra": "&recheck=1"})
    page3 = ctx2.new_page()
    page3.goto(other)
    page3.wait_for_selector("#rt-open section.rc", timeout=90000)
    marked = page3.evaluate("""() => [...document.querySelectorAll('#rt-open .rc__row--changed')].map((r) => ({
        what: r.querySelector('th').textContent, flag: r.querySelector('.rc__flag').textContent, note: r.querySelector('.rc__note').textContent }))""")
    names = sorted(m["what"] for m in marked)
    want_names = sorted(["Engine version", "data/grid/index.json", "Worst case (low T): drop at the reading distance (feet)"])
    run.check("drawdown: re-check marks exactly what changed, in words", names == want_names and all("Changed" in m["flag"] for m in marked)
              and any("engine changed" in m["note"] for m in marked) and any("Newer data" in m["note"] for m in marked), json.dumps(marked)[:400])
    run.check("drawdown: recheck=1 opens straight to the comparison", page3.locator("#rt-open .rc__summary").inner_text().startswith("3 of "))
    run.shot(page3, "drawdown_recheck_changed", full=True)

    # Changing an input afterwards: the screen no longer shows the saved run.
    again.evaluate("""async () => { const { store } = await import(new URL("js/store.js", document.baseURI).href); store.change({ rate_gpd: 2000000 }); }""")
    until(again, "() => !document.querySelector('#rt-open') && !location.hash.includes('run=')", 15000)
    note = again.inner_text(".rt__status")
    run.check("drawdown: changing an input takes the saved run off the screen and run= out of the address", "no longer shows the reopened run" in note, note)
    return link


def drawdown_failures(run, survey_link):
    ctx = run.context()
    good = run.base + VERNON
    page = ctx.new_page()
    page.goto(good)
    page.wait_for_selector(".rt__packet", timeout=90000)
    with ctx.expect_page() as info:
        page.click(".rt__packet")
    packet = info.value
    packet.wait_for_selector(".packet-receipt__link", timeout=30000)
    link = packet.input_value(".packet-receipt__link")
    packet.close()
    r = link.split("run=", 1)[1]
    middle = len(r) // 2
    swapped = r[:middle] + ("A" if r[middle] != "A" else "B") + r[middle + 1:]
    cases = {
        "one letter changed": f"{run.base}drawdown/index.html#/site?run={swapped}",
        "cut short": f"{run.base}drawdown/index.html#/site?run={r[: len(r) // 2]}",
        "not a receipt": f"{run.base}drawdown/index.html#/site?run=hello",
    }
    for name, address in cases.items():
        p = ctx.new_page()
        p.goto(address)
        p.wait_for_selector("#rt-open [role=alert]", timeout=60000)
        said = p.inner_text("#rt-open [role=alert]")
        heading = p.inner_text("#rt-open h2")
        place = p.evaluate(DD_STATE)["scenario"]["lat"]
        run.check(f"drawdown: a damaged receipt ({name}) fails cleanly", "damaged or incomplete" in said and heading == "This run receipt could not be opened" and place is None,
                  f"{heading}: {said}; place {place}")
        if name == "one letter changed":
            run.shot(p, "drawdown_damaged")
            run.measure(p, "#rt-open", "drawdown: the damaged-receipt notice")
        p.close()
    # A Site survey's receipt opened on Plate 8.
    p = ctx.new_page()
    p.goto(f"{run.base}drawdown/index.html#/site?run={survey_link.split('run=', 1)[1]}")
    p.wait_for_selector("#rt-open [role=alert]", timeout=60000)
    to = p.locator("#rt-open a.solid")
    run.check("drawdown: a Site survey's receipt points to the Site survey", "for a Site survey" in p.inner_text("#rt-open") and "Open it on the Site survey" in p.inner_text("#rt-open") and to.count() == 1
              and to.get_attribute("href") == survey_link, to.get_attribute("href") if to.count() else "no link")
    p.close()
    # A receipt that carries HTML (anyone can make a receipt with a good check number).
    hostile = {
        "kind": "drawdown", "title": HOSTILE, "made": "2026-12-30T22:15:00Z", "engine_version": HOSTILE, "values_version": None,
        "inputs": {"lat": 38.0191, "lon": -94.2937, "rate_gpd": 1000000, "days": 180, "depth_ft": 1050, "unit": HOSTILE},
        "results": {"answer": HOSTILE, HOSTILE: HOSTILE}, "data_dates": {HOSTILE: HOSTILE}, "sources": [{"name": HOSTILE, "url": "javascript:alert(1)"}],
        "labels": {"results.answer": HOSTILE},
    }
    address = page.evaluate(MAKE_RECEIPT % run.module("packet/receipt.js"), {"run": hostile, "extra": ""})
    p = ctx.new_page()
    p.goto(address)
    p.wait_for_selector("#rt-open [data-recheck]:not([disabled])", timeout=90000)
    p.click("#rt-open .rt-open__all summary")
    injected = p.evaluate("() => ({ owned: window.__owned ?? null, imgs: document.querySelectorAll('#rt-open img, #rt-open script').length, text: document.querySelector('#rt-open').innerText.includes('<img src=x') })")
    p.click("#rt-open [data-recheck]")
    p.wait_for_selector("#rt-open section.rc", timeout=30000)
    after = p.evaluate("() => ({ owned: window.__owned ?? null, imgs: document.querySelectorAll('#rt-open img, #rt-open script').length, unit: new URLSearchParams(location.hash.split('?')[1]).get('unit') })")
    run.check("drawdown: a receipt carrying HTML stays plain text in the panel and the comparison",
              injected["owned"] is None and injected["imgs"] == 0 and injected["text"] and after["owned"] is None and after["imgs"] == 0 and after["unit"] is None,
              json.dumps([injected, after]))
    with ctx.expect_page() as info:
        p.click("#rt-open a.line")
    pk = info.value
    pk.wait_for_selector(".packet-receipt__link", timeout=30000)
    pk_state = pk.evaluate("() => ({ owned: window.__owned ?? null, imgs: document.querySelectorAll('#packet img, #packet script').length, js: [...document.querySelectorAll('#packet a')].some((a) => a.href.startsWith('javascript')) })")
    run.check("drawdown: its packet stays plain text and links no script", pk_state == {"owned": None, "imgs": 0, "js": False}, json.dumps(pk_state))


# ---- Plate 7 and the printable report -----------------------------------------------------------------

SV_CURRENT = "() => { const s = window.HubSurvey.current(); return s ? { scenario: s.scenario, title: s.result.title, summary: s.result.package.summary } : null; }"


def run_survey(page):
    page.wait_for_selector("#run", timeout=30000)
    page.click("#run")
    page.wait_for_selector("#survey-packet-tools button", timeout=180000)


def survey(run):
    ctx = run.context()
    page = ctx.new_page()
    page.goto(run.base + SURVEY)
    run_survey(page)
    button = page.locator("#survey-packet-tools button")
    run.check("survey: the report has the Review packet button", button.inner_text().strip() == "Review packet and run receipt")
    current = page.evaluate(SV_CURRENT)
    packet = open_packet(ctx, page, "#survey-packet-tools button")
    link, saved, text = packet_checks(run, packet, "survey", "survey", "index.html#/survey?run=")
    run.shot(packet, "survey_packet", full=True)
    check_pdf(run, packet, "survey", link)
    run.check("survey: the receipt holds the scenario as entered", saved["inputs"] == current["scenario"], f"{saved['inputs']} against {current['scenario']}")
    run.check("survey: the receipt holds the key results", saved["results"] == current["summary"] and saved["title"] == current["title"], f"{saved['title']}")
    run.check("survey: data dates, the engine version and sources are recorded",
              len(saved["data_dates"]) >= 10 and saved["engine_version"] and saved["engine_version"] in text and len(saved["sources"]) >= 5,
              f"{len(saved['data_dates'])} dates, engine {saved['engine_version']}, {len(saved['sources'])} sources")
    status = page.locator(".sv-packet-status a.sv-packet-receipt")
    run.check("survey: the toolbar line offers the same receipt link", status.count() == 1 and status.get_attribute("href") == link)
    # With section 7.4 on, the run carries the numbers the section shows (HubSurveyDrawdown.run) and the drawdown
    # engine's and the values' versions.
    part = page.evaluate("""async () => {
      const s = window.HubSurvey.current();
      const run = await window.HubSurveyPacket.runOf({ ...s, scenario: { ...s.scenario, drawdown: { ...s.scenario.drawdown, enabled: true } } });
      return { part: run.results.section_7_4, engine: run.engine_version, values: run.values_version }; }""")
    seven = part["part"] if isinstance(part["part"], dict) else {}
    run.check("survey: with section 7.4 on, the run carries its worst case, central value, rating and versions",
              isinstance(seven.get("worst_ft"), (int, float)) and isinstance(seven.get("central_ft"), (int, float)) and "rating" in seven
              and part["engine"].endswith(f"drawdown engine {ENGINE_VERSION}") and part["values"] == VALUES_VERSION, json.dumps(part)[:300])
    packet.close()

    # The printable report page has the same button (same browser tab, so it has this survey).
    page.goto(run.base + "report.html")
    page.wait_for_selector("#report-packet-tools button", timeout=60000)
    report_packet = open_packet(ctx, page, "#report-packet-tools button")
    _, from_report, _ = packet_checks(run, report_packet, "survey", "report page", "index.html#/survey?run=")
    run.check("report page: its packet holds the same scenario and results", from_report["inputs"] == saved["inputs"] and from_report["results"] == saved["results"])
    report_packet.close()

    # The receipt in a fresh browser.
    ctx2 = run.context()
    again = ctx2.new_page()
    again.goto(link)
    again.wait_for_selector("#survey-run .sv-run__title", timeout=60000)
    again.wait_for_selector("#survey-run button.button--primary", timeout=60000)
    form = again.evaluate("() => ({ lat: document.getElementById('lat').value, lon: document.getElementById('lon').value, gpd: document.getElementById('gpd').value, report: !document.getElementById('report').hidden, current: window.HubSurvey.current() })")
    run.check("survey: the receipt puts the same scenario back in the form", form["lat"] == "38.01910" and form["lon"] == "-94.29370" and form["gpd"] == "1,000,000", json.dumps(form)[:200])
    run.check("survey: nothing runs on opening (no report is shown until re-checked)", not form["report"] and form["current"] is None)
    panel = again.inner_text("#survey-run")
    rows = again.locator("#survey-run .sv-run__table").first.locator("tbody tr").count()
    items = again.evaluate(COUNT_ITEMS % run.module("packet/recheck.js"), {"part": saved["results"]})
    run.check("survey: the panel shows every saved key result", "Reopened from a run receipt" in panel and "Vernon County" in panel and rows == items, f"{rows} rows, {items} items")
    run.shot(again, "survey_reopened")
    run.measure(again, "#survey-run", "survey: the reopened panel")

    again.click("#survey-run button.button--primary")
    again.wait_for_selector("#survey-run section.rc", timeout=180000)
    summary = again.inner_text("#survey-run .rc__summary")
    inputs_head = again.locator("#survey-run .rc__group-head").first.inner_text()
    heads = again.locator("#survey-run section.rc thead th").all_inner_texts()
    report_shown = again.evaluate("() => !document.getElementById('report').hidden")
    run.check("survey: re-check runs the survey again and sets the two runs side by side",
              report_shown and any(h.startswith("Saved run") for h in heads) and any(h.startswith("Today's run") for h in heads) and inputs_head.startswith("Inputs0 of"),
              f"{summary}; {inputs_head}; report shown {report_shown}")
    run.check("survey: with the same data nothing changed", summary.startswith("0 of"), summary)
    run.shot(again, "survey_recheck", full=True)
    run.measure(again, "#survey-run", "survey: the comparison")

    # A saved run that differs: an older streamgage file and a different well count.
    changed = json.loads(json.dumps(saved))
    changed["data_dates"]["streamgages.geojson"] = "2026-11-30"
    changed["results"]["wells.2_to_5_mi"] = (saved["results"].get("wells.2_to_5_mi") or 0) + 5
    other = again.evaluate(MAKE_RECEIPT % run.module("packet/receipt.js"), {"run": changed, "extra": "&recheck=1"})
    page3 = ctx2.new_page()
    page3.goto(other)
    page3.wait_for_selector("#survey-run section.rc", timeout=180000)
    marked = page3.evaluate("() => [...document.querySelectorAll('#survey-run .rc__row--changed th')].map((th) => th.textContent)")
    run.check("survey: re-check marks exactly what changed (recheck=1 opens straight to it)",
              sorted(marked) == sorted(["streamgages.geojson", "Well records 2 to 5 miles away"]), json.dumps(marked))
    return link


def survey_failures(run, survey_link, drawdown_link):
    ctx = run.context()
    r = survey_link.split("run=", 1)[1]
    middle = len(r) // 2
    swapped = r[:middle] + ("A" if r[middle] != "A" else "B") + r[middle + 1:]
    for name, value in {"one letter changed": swapped, "cut short": r[: len(r) // 2]}.items():
        p = ctx.new_page()
        p.goto(f"{run.base}index.html#/survey?run={value}")
        p.wait_for_selector("#survey-run [role=alert]", timeout=60000)
        said = p.inner_text("#survey-run [role=alert]")
        lat = p.input_value("#lat")
        run.check(f"survey: a damaged receipt ({name}) fails cleanly", "damaged or incomplete" in said and lat == "", f"{said}; lat '{lat}'")
        if name == "one letter changed":
            run.shot(p, "survey_damaged")
            run.measure(p, "#survey-run", "survey: the damaged-receipt notice")
        p.close()
    p = ctx.new_page()
    p.goto(f"{run.base}index.html#/survey?run={drawdown_link.split('run=', 1)[1]}")
    p.wait_for_selector("#survey-run [role=alert]", timeout=60000)
    to = p.locator("#survey-run a.button--primary")
    run.check("survey: a drawdown receipt points to Plate 8", "for a drawdown site result" in p.inner_text("#survey-run") and to.count() == 1
              and to.get_attribute("href") == drawdown_link, to.get_attribute("href") if to.count() else "no link")
    # A receipt that carries HTML.
    hostile = {
        "kind": "survey", "title": HOSTILE, "made": HOSTILE, "engine_version": HOSTILE, "values_version": HOSTILE,
        "inputs": {"lat": 38.0191, "lon": -94.2937, "gpd": 1000000, "end_use_description": HOSTILE},
        "results": {HOSTILE: HOSTILE, "river.name": HOSTILE}, "data_dates": {HOSTILE: HOSTILE}, "sources": [{"name": HOSTILE}],
        "labels": {"results.river.name": HOSTILE},
    }
    address = p.evaluate(MAKE_RECEIPT % run.module("packet/receipt.js"), {"run": hostile, "extra": ""})
    q = ctx.new_page()
    q.goto(address)
    q.wait_for_selector("#survey-run button.button--primary", timeout=60000)
    q.click("#survey-run details summary")
    state = q.evaluate("() => ({ owned: window.__owned ?? null, imgs: document.querySelectorAll('#survey-run img, #survey-run script').length, text: document.querySelector('#survey-run').innerText.includes('<img src=x'), desc: document.getElementById('end-desc').value.includes('<img') })")
    run.check("survey: a receipt carrying HTML stays plain text", state == {"owned": None, "imgs": 0, "text": True, "desc": True}, json.dumps(state))


def timed(what, step, *args):
    """Runs one part of the test and says how long it took."""
    started = time.monotonic()
    try:
        return step(*args)
    finally:
        print(f"     ({what}: {time.monotonic() - started:.0f} s)", flush=True)


def main(argv=None):
    parser = argparse.ArgumentParser(description="Browser test of the review packet and run receipt.")
    parser.add_argument("--shots", help="folder for screenshots")
    options = parser.parse_args(argv)
    if options.shots:
        Path(options.shots).mkdir(parents=True, exist_ok=True)
    server = serve()
    base = f"http://127.0.0.1:{server.server_address[1]}/"
    with sync_playwright() as p:
        browser = p.chromium.launch()
        run = Run(browser, base, options.shots)
        try:
            survey_link = timed("the Site survey and its report page", survey, run)
            drawdown_link = timed("Plate 8", drawdown, run)
            timed("Plate 8 with damaged and odd receipts", drawdown_failures, run, survey_link)
            timed("the Site survey with damaged and odd receipts", survey_failures, run, survey_link, drawdown_link)
        except Exception as error:  # a step that cannot go on is a failed check, not a crash
            run.check("the test ran to the end", False, f"{type(error).__name__}: {error}")
        outside = [(page, url) for page, url in run.requests if not url.startswith((base, "data:", "blob:")) and not url.startswith(SURVEY_SERVICES)]
        run.check("no request leaves the site", not outside, "; ".join(f"{u[:80]} (from {pg[:60]})" for pg, u in outside[:5]))
        live = [(page, url) for page, url in run.requests if url.startswith(SURVEY_SERVICES)]
        wrong = [(page, url) for page, url in live if not page.startswith((base + "index.html", base + "report.html"))]
        run.check("only the Site survey asks its public services (answered here by a stand-in); the packet and Plate 8 ask none",
                  not wrong, "; ".join(f"{u[:60]} from {pg[:60]}" for pg, u in wrong[:5]))
        run.check("no browser error on any page", not run.errors, "; ".join(f"{e} (on {pg.replace(base, '')[:50]})" for pg, e in run.errors[:6]))
        for ctx in run.contexts:
            ctx.close()
        browser.close()
    server.shutdown()
    failed = [name for name, ok, _ in run.results if not ok]
    print(f"{len(run.results) - len(failed)} of {len(run.results)} checks passed.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
