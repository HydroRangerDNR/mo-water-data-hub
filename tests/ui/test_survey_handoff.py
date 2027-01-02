#!/usr/bin/env python3
"""Browser test of section 7.4 of the Site survey and its handoff to Plate 8 and back.

Run from the repository top:

    python3 tests/ui/test_survey_handoff.py [--shots DIR]

It copies analysis/*.py into site/py/analysis (as the publish step does;
site/py/ is not committed), serves site/ from a small local web server on a
free port and, in Chromium (Playwright), with the first-visit agreement
accepted:

  1. runs a survey at the Vernon County Marmaton River point (38.0191,
     -94.2937) at 1,000,000 gallons a day for 180 days, with the brief's
     1,050 ft well, and checks that section 7.4 shows the drawdown draft
     sentence word for word, the worst case (low T), the central value with
     its range at the reading distance, the evidence rating and the site
     test, a ring map and a drop profile, and "Open in Drawdown"; that its
     numbers equal the same engine run on its own in Node (the answer key);
     and that its text is legible at 1440x900 and 1280x800 (11 px or more,
     nothing clipped, no em dash, no sideways scroll, no two labels of a
     figure on top of each other);
  2. checks the "Open in Drawdown" address against ARCHITECTURE 7.2, follows
     it, and checks that Plate 8 lands on its site screen with the strip of
     carried values and "Return to the survey", that Plate 8's engine result
     has the same worst case, central value, range, rating and site test,
     and that the same central number shows on the site screen;
  3. follows "Return to the survey" and checks that the survey is back (the
     form as it was, the report, section 7.4 with the same number, focus on
     its heading);
  4. opens the printable report (report.html) and checks section 7.4 there,
     also with print styles (text 9 px or more);
  5. runs the survey again with the well depth left blank: the address
     leaves depth out, Plate 8 fills it in (and says so), and both pages
     use the same suggested depth and give the same central value;
  6. with Plate 8's files out of reach, and with the browser offline,
     section 7.4 says "Drawdown needs an internet connection; not available
     offline.";
  7. the flow chart (section 7.2) draws gages whose record low is 0 cfs,
     on the logarithmic and the linear scale, and when every value is 0;
  8. no browser error, no failed request (except files only the published
     site has), and no request to another website. The survey's own live
     services (USGS and NOAA) are refused, so the test needs no internet.

Prints PASS or FAIL per check and exits with 1 when any check fails.
Owner: survey-packet (task-20261230-030).
"""

import argparse
import functools
import http.server
import json
import os
import re
import shutil
import socketserver
import subprocess
import sys
import threading
import time
from pathlib import Path
from urllib.parse import quote

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
SITE = ROOT / "site"
SENTENCE = ("DRAFT. This drawdown tool is still being built and checked. "
            "Its results are not to be used for any purpose yet.")
OFFLINE = "Drawdown needs an internet connection; not available offline."
VERNON = {"lat": 38.0191, "lon": -94.2937, "gpd": 1000000, "days": 180, "depth": 1050}
# The survey's own public services. Refused here, so the run never depends on them.
LIVE_SERVICES = ("api.water.usgs.gov", "api.water.noaa.gov", "api.waterdata.usgs.gov")
# Files that only the published site has (built or restored at publish).
LOCAL_ONLY = ("basemap/missouri.pmtiles", "py/analysis/", "data/history/")
SIZES = [(1440, 900), (1280, 800)]
SURVEY_TIMEOUT_MS = 240000

results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(f"{'PASS' if ok else 'FAIL'} {name}" + (f"\n    {detail}" if detail and not ok else ""))
    return ok


def feet_text(v):
    """The engine's feet format (engine/names.js feetText)."""
    if v is None:
        return "not available"
    if v < 0.01:
        return "under 0.01"
    if v < 1:
        return f"{v:.2f}"
    if v < 10:
        return f"{v:.1f}"
    return f"{round(v):,}"


# ---- The answer key: the engine run on its own in Node ------------------------------------

# The same entry points and settings Plate 8 uses (drawdown/js/store.js): loadSite
# with a 5-mile well search, the engine's suggested depth (else 300 ft) when none
# is given, Plate 8's starting settings, the engine's own reading distance.
NODE_KEY = r"""
import { readFileSync } from "node:fs";
const app = process.env.APP, spec = JSON.parse(process.env.SPEC);
const { loadSite, assess, suggestWell } = await import(app + "engine/index.js");
const get = (p) => JSON.parse(readFileSync(app + p));
const site = await loadSite({ lat: spec.lat, lon: spec.lon }, { radius_mi: 5, get });
const depth = spec.depth ?? (suggestWell(site, { rate_gpd: spec.gpd, days: spec.days })?.depth_ft ?? 300);
const start = { casing_ft: null, bedrock_ft: null, unit: null, T_override: null, S_override: null, leakance_override: null, river: "auto", walls: "auto", others: [], limit_ft: 10, radius_mi: 5 };
const r = assess({ ...start, lat: spec.lat, lon: spec.lon, rate_gpd: spec.gpd, days: spec.days, depth_ft: depth }, site);
const m = r.mgs_method;
console.log(JSON.stringify({ depth, central: m.central.drop_ft_at_check, worst: m.worst.drop_ft_at_check, low: m.central.range.low_ft,
  high: m.central.range.high_ft, at_mi: m.central.at_mi, rating: m.rating.value, site_test: m.site_test.needed, wells: r.counts.total,
  engine_version: r.meta.engine_version, values_version: r.meta.values_version }));
"""


def answer_key(depth):
    spec = dict(VERNON, depth=depth)
    env = dict(os.environ, APP=str(SITE / "drawdown") + "/", SPEC=json.dumps(spec), NODE_NO_WARNINGS="1")
    out = subprocess.run(["node", "--input-type=module", "-e", NODE_KEY], env=env, capture_output=True, text=True, timeout=300)
    if out.returncode:
        raise RuntimeError(f"the engine did not run in Node: {out.stderr.strip()[:400]}")
    return json.loads(out.stdout.strip().splitlines()[-1])


# ---- In-page helpers -----------------------------------------------------------------------

# Measured problems inside one element: small, clipped or em-dash text,
# figure labels on top of each other, sideways scroll.
MEASURE = r"""
({ selector, minPx }) => {
  const root = document.querySelector(selector);
  if (!root) return [`${selector} is not on the page`];
  const problems = [];
  const doc = document.documentElement;
  if (doc.scrollWidth > window.innerWidth + 1) problems.push(`sideways scroll: page is ${doc.scrollWidth}px wide in a ${window.innerWidth}px window`);
  const visible = (el) => { const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return s.visibility !== "hidden" && s.display !== "none" && r.width > 0 && r.height > 0; };
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent.trim(), el = node.parentElement;
    if (!text || !el || el.closest("title,script,style,.visually-hidden") || !visible(el)) continue;
    let size = parseFloat(getComputedStyle(el).fontSize);
    if (el instanceof SVGElement && el.getScreenCTM) { const m = el.getScreenCTM(); if (m) size *= Math.hypot(m.a, m.b); }
    if (size > 0 && size + 0.01 < minPx) problems.push(`text too small: ${size.toFixed(1)}px "${text.slice(0, 40)}"`);
  }
  for (const el of root.querySelectorAll("*")) {
    if (!visible(el) || el.closest("svg") || !el.textContent.trim()) continue;
    const s = getComputedStyle(el), hides = (v) => v === "hidden" || v === "clip";
    if (el.closest(".visually-hidden")) continue;
    if ((hides(s.overflowX) && el.scrollWidth > el.clientWidth + 1) || (hides(s.overflowY) && el.scrollHeight > el.clientHeight + 1)) problems.push(`clipped text in ${el.tagName.toLowerCase()}.${el.className}: "${el.textContent.trim().slice(0, 40)}"`);
  }
  // In each figure: no two labels overlap, and none runs out of its picture.
  for (const svg of root.querySelectorAll("svg.sd-map, svg.sd-profile")) {
    const frame = svg.getBoundingClientRect();
    const boxes = [...svg.querySelectorAll("text")].filter((t) => t.textContent.trim() && visible(t)).map((t) => ({ t: t.textContent.trim(), r: t.getBoundingClientRect() }));
    for (const b of boxes) if (b.r.left < frame.left - 0.5 || b.r.right > frame.right + 0.5 || b.r.top < frame.top - 0.5 || b.r.bottom > frame.bottom + 0.5) problems.push(`label runs out of its figure: "${b.t}"`);
    for (let i = 0; i < boxes.length; i += 1) for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i].r, b = boxes[j].r, pad = 1;
      if (a.left < b.right - pad && b.left < a.right - pad && a.top < b.bottom - pad && b.top < a.bottom - pad) problems.push(`labels overlap: "${boxes[i].t}" and "${boxes[j].t}"`);
    }
  }
  if (root.innerText.includes("\u2014")) problems.push("em dash (U+2014) in section 7.4");
  return problems.slice(0, 30);
}
"""

# Plate 8's own state (its one store), read from the page: the result Plate 8 shows.
PLATE8_STATE = r"""
async () => {
  const { store } = await import(new URL("js/store.js", location.href).href);
  const s = store.get(), m = s.result && s.result.mgs_method;
  return { status: s.status, route: s.route, scenario: s.scenario, arrival: s.arrival,
    m: m && { central: m.central.drop_ft_at_check, worst: m.worst.drop_ft_at_check, low: m.central.range.low_ft, high: m.central.range.high_ft,
      at_mi: m.central.at_mi, rating: m.rating.value, site_test: m.site_test.needed } };
}
"""

# An element of Plate 8's site screen that names the central value and gives the number in feet.
CENTRAL_SHOWN = r"""
(number) => {
  const pattern = new RegExp(`(^|[^0-9.,])${number.replace(/[.]/g, "\\.")}\\s*(ft|feet)\\b`);
  const screen = document.querySelector("#screen, main") || document.body;
  return [...screen.querySelectorAll("*")].some((el) => {
    const text = (el.innerText || "").replace(/\s+/g, " ");
    return text.length < 400 && /central/i.test(text) && pattern.test(text) && el.getBoundingClientRect().width > 0;
  });
}
"""


# ---- Serving the site ------------------------------------------------------------------------

class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def serve():
    handler = functools.partial(QuietHandler, directory=str(SITE))
    server = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def copy_analysis():
    """Copy analysis/*.py to site/py/analysis, as the publish step does."""
    target = SITE / "py" / "analysis"
    target.mkdir(parents=True, exist_ok=True)
    for source in (ROOT / "analysis").glob("*.py"):
        shutil.copy2(source, target / source.name)


class Watch:
    """Browser errors, failed requests and outside requests, for the last check."""

    def __init__(self, base):
        self.base, self.errors, self.outside, self.on = base, [], [], True

    def attach(self, page):
        page.on("pageerror", lambda e: self.on and self.errors.append(f"page error: {e}"))
        page.on("console", lambda m: self.on and m.type == "error" and "Failed to load resource" not in m.text and self.errors.append(f"console error: {m.text[:200]}"))
        page.on("response", lambda r: self.on and r.status >= 400 and not any(p in r.url for p in LOCAL_ONLY) and self.errors.append(f"HTTP {r.status} {r.url.replace(self.base, '')}"))

    def route(self, route):
        url = route.request.url
        if not any(host in url for host in LIVE_SERVICES):
            self.outside.append(url)
        route.abort()


def accept_agreement(page):
    page.wait_for_timeout(300)
    button = page.get_by_role("button", name="I agree")
    if button.count() and button.first.is_visible():
        button.first.click()


def box_state(page, selector="[data-survey-drawdown]"):
    page.wait_for_selector(f"{selector}[data-state]:not([data-state='working'])", timeout=SURVEY_TIMEOUT_MS)
    return page.evaluate(f"(() => {{ const b = document.querySelector(\"{selector}\"); return {{ ...b.dataset, text: b.innerText }}; }})()")


def run_survey(page, depth):
    page.fill("#lat", str(VERNON["lat"]))
    page.fill("#lon", str(VERNON["lon"]))
    page.fill("#gpd", f"{VERNON['gpd']:,}")
    page.check("#drawdown")
    page.fill("#dd-depth", "" if depth is None else str(depth))
    page.fill("#dd-days", str(VERNON["days"]))
    # A survey run before leaves its 7.4 drawn; wait for the new one.
    page.evaluate("() => { const b = document.querySelector('[data-survey-drawdown]'); if (b) b.dataset.state = 'working'; }")
    page.click("#run")
    page.wait_for_selector("#report:not([hidden])", timeout=SURVEY_TIMEOUT_MS)
    return box_state(page)


def same(a, b):
    return a is not None and b is not None and abs(float(a) - float(b)) <= 1e-9 * max(1.0, abs(float(b)))


def wait_plate8(page):
    page.wait_for_url(re.compile(r"/drawdown/index\.html#/site\?"), timeout=60000)
    deadline = time.time() + 120
    state = None
    while time.time() < deadline:
        state = page.evaluate(PLATE8_STATE)
        if state["status"] in ("ready", "error") and (state["m"] or state["status"] == "error"):
            break
        page.wait_for_timeout(300)
    page.wait_for_timeout(800)   # the screen draws on the next frames
    return state


def shot(page, shots, name, selector=None, full=False):
    if not shots:
        return
    path = str(Path(shots) / f"{name}.png")
    if selector and page.query_selector(selector):
        page.query_selector(selector).screenshot(path=path)
    else:
        page.screenshot(path=path, full_page=full)


# ---- The scenario ------------------------------------------------------------------------------

def main(argv=None):
    parser = argparse.ArgumentParser(description="Section 7.4 and the handoff to Plate 8 and back.")
    parser.add_argument("--shots", help="folder for screenshots")
    options = parser.parse_args(argv)
    if options.shots:
        Path(options.shots).mkdir(parents=True, exist_ok=True)

    copy_analysis()
    key = answer_key(VERNON["depth"])
    key_blank = answer_key(None)
    print(f"Answer key (Node, same engine): 1,050 ft well: central {key['central']:.4g} ft, worst {key['worst']:.4g} ft at {key['at_mi']} mi; "
          f"blank depth: the engine suggests {key_blank['depth']} ft.")

    server = serve()
    base = f"http://127.0.0.1:{server.server_address[1]}/"
    watch = Watch(base)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context(viewport={"width": 1440, "height": 900})
        context.route(lambda url: not url.startswith((base, "data:", "blob:")), watch.route)
        page = context.new_page()
        watch.attach(page)
        try:
            scenario(page, context, base, key, key_blank, watch, options.shots)
        except Exception as error:  # a step that cannot run is a failed check
            check("the scenario ran to the end", False, f"{type(error).__name__}: {error}")
        try:
            flow_chart_zero(page, base)
        except Exception as error:
            check("the flow chart checks ran", False, f"{type(error).__name__}: {error}")
        browser.close()
    server.shutdown()

    check("no browser errors or failed requests", not watch.errors, "; ".join(watch.errors[:8]))
    check("no request to another website (the survey's USGS and NOAA services are refused on purpose)", not watch.outside, "; ".join(watch.outside[:5]))
    failed = [name for name, ok, _ in results if not ok]
    print(f"{len(results) - len(failed)} of {len(results)} checks passed.")
    return 1 if failed else 0


# Flow charts (section 7.2, js/graphics.js flowContext) for gages whose record low is 0 cfs:
# 111 of the 327 gages in data/gage_statistics.json. A zero once made the logarithmic scale's
# grid loop run until the browser ran out of room ("Invalid array length").
# Each case: the daily flows' base (cfs), the month's percentiles, the amount, and the scale it should get.
FLOW_ZERO_CASES = {
    # A zero record low and a small amount: the logarithmic scale, zeros on its bottom line.
    "log scale, record low 0 cfs": {"base": 3, "month": [0, 4, 9, 20, 60], "amount_cfs": 0.31, "want_log": True},
    # A zero record low and no amount, the other values close together: the linear scale shows the zero where it is.
    "linear scale, record low 0 cfs": {"base": 30, "month": [20, 25, 30, 40, 60], "amount_cfs": None, "want_log": False},
    # Every value 0 (a dry gage) and an amount of 0: still a chart with a scale.
    "every value 0 cfs": {"base": 0, "month": [0, 0, 0, 0, 0], "amount_cfs": 0, "want_log": True},
}


def flow_chart_zero(page, base):
    """HubGraphics.flowContext draws a gage with a record low of 0 cfs, on either scale."""
    page.goto(base + "index.html#/survey")
    accept_agreement(page)
    page.wait_for_function("() => window.HubGraphics && typeof window.HubGraphics.flowContext === 'function'")
    for name, case in FLOW_ZERO_CASES.items():
        got = page.evaluate("""(c) => {
          const days = [];
          for (let d = 1; d <= 28; d += 1) days.push({ date: `2026-12-${String(d).padStart(2, "0")}`, cfs: c.base ? c.base + (d % 5) : 0 });
          const [p10, p25, p50, p75, p90] = c.month;
          const monthly = { "12": { p10, p25, p50, p75, p90 } };
          try {
            const fig = window.HubGraphics.flowContext({ gage_label: "Test gage", gage_id: "USGS-00000000", as_of: "2026-12-29",
              source: "Made-up values for this test", series: days, monthly, record_low_cfs: 0, record_low_date: "1956-08-01",
              amount_cfs: c.amount_cfs });
            const svg = fig.querySelector(".hg-svg");
            return { ok: true, svg: Boolean(svg), bad: svg ? /NaN|Infinity/.test(svg.outerHTML) : true,
              summary: (fig.querySelector("p.hg-summary") || {}).textContent || "", note: (fig.querySelector("p.hg-note") || {}).textContent || "",
              text: fig.textContent };
          } catch (error) {
            return { ok: false, error: `${error.name}: ${error.message}` };
          }
        }""", case)
        check(f"flow chart, {name}: drawn without an error", got.get("ok") and got.get("svg") and not got.get("bad"), str(got)[:300])
        if not got.get("ok"):
            continue
        log = "logarithmic scale" in got["summary"]
        check(f"flow chart, {name}: {'logarithmic' if case['want_log'] else 'linear'} scale", log == case["want_log"], got["summary"][:200])
        zero_note = "Flows of 0 cfs are drawn on the bottom line" in got["note"]
        check(f"flow chart, {name}: {'says' if case['want_log'] else 'needs no note'} where 0 cfs is drawn", zero_note == case["want_log"], got["note"][:200])
        check(f"flow chart, {name}: the record low reads 0 cfs", "Lowest daily flow on record" in got["text"] and "0 cfs (" in got["text"], got["text"][:200])


def scenario(page, context, base, key, key_blank, watch, shots):
    # 1. The survey and its section 7.4.
    page.goto(base + "index.html#/survey")
    accept_agreement(page)
    page.wait_for_selector("#run")
    box = run_survey(page, VERNON["depth"])
    check("section 7.4 is drawn by the drawdown engine", box.get("state") == "ready", f"state {box.get('state')}: {box.get('text', '')[:200]}")
    section = page.inner_text("#group-drawdown")
    check("HubDraft.DRAWDOWN is the brief's sentence", page.evaluate("window.HubDraft.DRAWDOWN") == SENTENCE)
    check("7.4 shows the drawdown draft sentence word for word", SENTENCE in section)
    # Section 5 leads with the answer; the worst case, the rating's figures and the site test's reasons are in Appendix B5.
    text = box.get("text", "") + page.evaluate("document.querySelector('[data-survey-drawdown-full]').textContent")
    check("7.4 shows the worst case (low T)", "Worst case (low T)" in text and f"{feet_text(key['worst'])} ft" in text and same(box.get("worstFt"), key["worst"]),
          f"shown {box.get('worstFt')}, answer key {key['worst']}")
    wanted_range = f"range {feet_text(key['low'])} to {feet_text(key['high'])} ft"
    check("7.4 shows the central value and its range at the reading distance",
          "Central value" in text and f"{feet_text(key['central'])} ft" in text and wanted_range in text
          and same(box.get("centralFt"), key["central"]) and same(box.get("lowFt"), key["low"]) and same(box.get("highFt"), key["high"])
          and f"{key['at_mi']} mile" in text,
          f"shown central {box.get('centralFt')} ({box.get('lowFt')} to {box.get('highFt')}), answer key {key['central']} ({key['low']} to {key['high']}); looked for '{wanted_range}'")
    check("7.4 shows the evidence rating", "Evidence rating" in text and f"{key['rating']} of 5" in text and box.get("rating") == str(key["rating"]))
    test_words = "Needed" if key["site_test"] else "Not called for"
    check("7.4 shows the site-test flag", "Site test" in text and test_words in text and box.get("siteTest") == ("needed" if key["site_test"] else "not needed"))
    figures = page.evaluate("""() => { const b = document.querySelector('#report-body');
      const fig = (sel) => { const s = b.querySelector(sel); const f = s && s.closest('figure.at-figure'); return f ? (f.querySelector('.at-caption__no') || {}).textContent : null; };
      return { map: fig('svg.sd-map'), profile: fig('svg.sd-profile'), rings: b.querySelectorAll('svg.sd-map .sd-map__ring').length,
               wells: b.querySelectorAll('svg.sd-map .sd-map__well').length, lines: b.querySelectorAll('svg.sd-profile .sd-profile__central, svg.sd-profile .sd-profile__worst').length }; }""")
    check("7.4 has a numbered ring map and drop profile",
          bool(figures["map"] and figures["profile"] and re.fullmatch(r"Figure \d+\.", figures["map"]) and re.fullmatch(r"Figure \d+\.", figures["profile"]))
          and figures["rings"] == 4 and figures["wells"] == key["wells"] and figures["lines"] == 2, json.dumps(figures))

    survey = page.evaluate("window.HubSurvey.current()")
    address = survey["address"]
    link = page.evaluate("window.HubSurveyDrawdown.openLink(window.HubSurvey.current())")
    expected = (f"drawdown/index.html#/site?lat=38.0191&lon=-94.2937&depth=1050&rate=1000000&days=180"
                f"&from=survey&back={quote(address, safe='')}")
    check("openLink follows ARCHITECTURE 7.2", link == expected and address == "#/survey?lat=38.01910&lon=-94.29370&gpd=1000000&radius=2&trace=30&drawdown=yes&depth=1050&days=180&section=drawdown", f"{link} (address {address})")
    go = page.get_by_role("link", name="Open in Drawdown")
    check("7.4 has \"Open in Drawdown\" with that address", go.count() == 1 and go.first.get_attribute("href") == link, str(go.first.get_attribute("href") if go.count() else None))

    for width, height in SIZES:
        page.set_viewport_size({"width": width, "height": height})
        page.wait_for_timeout(400)
        problems = page.evaluate(MEASURE, {"selector": "#group-drawdown", "minPx": 11})
        check(f"7.4 is legible at {width}x{height}", not problems, "; ".join(problems))
        page.query_selector("#group-drawdown").scroll_into_view_if_needed()
        shot(page, shots, f"survey_74_{width}x{height}", "#group-drawdown")
    page.set_viewport_size({"width": 1440, "height": 900})

    # Appendix B5, folded until opened, holds the rest of what the engine says.
    page.evaluate("document.querySelector('#group-tables').open = true")
    page.wait_for_timeout(300)
    problems = page.evaluate(MEASURE, {"selector": "#group-tables-b5", "minPx": 11})
    check("Appendix B5, the drawdown in full, is legible at 1440x900", not problems, "; ".join(problems))
    page.evaluate("document.querySelector('#group-tables').open = false")

    # 2. Open in Drawdown: Plate 8's site screen with the strip, and the same numbers.
    go.first.click()
    state = wait_plate8(page)
    check("Open in Drawdown lands on Plate 8's site screen", state and state["route"] == "site" and state["status"] == "ready" and "from=survey" in page.url,
          f"{page.url} {state and state['status']}")
    strip = page.inner_text("#arrive") if page.query_selector("#arrive:not([hidden])") else ""
    check("Plate 8 shows the strip of carried values",
          all(t in strip for t in ("From the Site survey", "38.0191, -94.2937", "1,000,000 gallons a day", "180 days", "1,050 ft deep")) and "filled in here" not in strip, strip)
    back = page.query_selector("#arrive a[data-return]")
    check("Plate 8 shows \"Return to the survey\" to the survey's own address",
          bool(back) and "Return to the survey" in back.inner_text() and back.get_attribute("href") == "../index.html" + address,
          back.get_attribute("href") if back else "no link in the strip")
    m = state and state["m"]
    check("Plate 8's engine gives the same worst case, central value, range, rating and site test",
          bool(m) and all(same(m[k], key[k]) for k in ("central", "worst", "low", "high")) and m["at_mi"] == key["at_mi"] and m["rating"] == key["rating"] and m["site_test"] == key["site_test"],
          json.dumps(m))
    shown = page.evaluate(CENTRAL_SHOWN, feet_text(key["central"]))
    check(f"the same central number ({feet_text(key['central'])} ft) shows on Plate 8's site screen", shown,
          "no element of the site screen names the central value with that number")
    shot(page, shots, "plate8_from_survey", full=False)

    # 3. Return to the survey: the survey as it was, at section 7.4.
    page.click("#arrive a[data-return]")
    page.wait_for_url(re.compile(r"/index\.html#/survey\?"), timeout=60000)
    box = box_state(page)
    page.wait_for_timeout(500)
    restored = page.evaluate("""() => ({ report: !document.querySelector('#report').hidden, lat: document.querySelector('#lat').value,
      lon: document.querySelector('#lon').value, gpd: document.querySelector('#gpd').value, dd: document.querySelector('#drawdown').checked,
      depth: document.querySelector('#dd-depth').value, days: document.querySelector('#dd-days').value,
      focus: document.activeElement && document.activeElement.id, hash: location.hash })""")
    check("Return to the survey restores the survey",
          restored["report"] and restored["lat"] == "38.01910" and restored["lon"] == "-94.29370" and restored["gpd"] == "1,000,000"
          and restored["dd"] and restored["depth"] == "1,050" and restored["days"] == "180" and "section=drawdown" in restored["hash"],
          json.dumps(restored))
    check("the restored survey shows 7.4 with the same central value, its heading in focus",
          box.get("state") == "ready" and same(box.get("centralFt"), key["central"]) and restored["focus"] == "group-drawdown-h",
          f"state {box.get('state')}, central {box.get('centralFt')}, focus {restored['focus']}")

    # 4. The printable report.
    page.goto(base + "report.html")
    accept_agreement(page)
    pbox = box_state(page)
    ptext = "".join(page.inner_text(part) for part in ("#r-group-drawdown", "#r-group-tables-b5") if page.query_selector(part))
    check("the print view has section 7.4 with its sentence and results",
          pbox.get("state") == "ready" and SENTENCE in ptext and "Worst case (low T)" in ptext and f"{feet_text(key['central'])} ft" in ptext
          and wanted_range in ptext and "Evidence rating" in ptext and "Site test" in ptext and same(pbox.get("centralFt"), key["central"])
          and page.query_selector("#r-group-drawdown svg.sd-map") is not None and page.query_selector("#r-group-tables-b5 svg.sd-profile") is not None,
          f"state {pbox.get('state')}: {ptext[:200]}")
    # About a Letter sheet's width, with the print styles.
    page.set_viewport_size({"width": 760, "height": 1000})
    page.emulate_media(media="print")
    page.wait_for_timeout(400)
    printed = page.evaluate("() => { const s = document.querySelector('#r-group-drawdown'); const r = s && s.getBoundingClientRect(); return Boolean(r && r.height > 200 && getComputedStyle(s).display !== 'none'); }")
    problems = page.evaluate(MEASURE, {"selector": "#r-group-drawdown", "minPx": 9})
    problems = [p for p in problems if not p.startswith("sideways scroll")]
    check("section 7.4 prints, its text 9 px or more", printed and not problems, "; ".join(problems) or "not shown in print")
    shot(page, shots, "report_74_print", "#r-group-drawdown")
    page.emulate_media(media="screen")
    page.set_viewport_size({"width": 1440, "height": 900})

    # 5. The well depth left blank: Plate 8 fills it in, and both use the same depth.
    page.goto(base + "index.html#/survey")
    page.wait_for_selector("#run")
    box = run_survey(page, None)
    link = page.evaluate("window.HubSurveyDrawdown.openLink(window.HubSurvey.current())")
    check("with a blank depth, the address leaves depth out", "depth=" not in link and "rate=1000000" in link and "days=180" in link, link)
    check("with a blank depth, 7.4 uses the engine's suggested depth",
          box.get("state") == "ready" and box.get("depthFt") == str(key_blank["depth"]) and same(box.get("centralFt"), key_blank["central"])
          and f"{key_blank['depth']:,}-foot well here (the depth the tool suggests)" in page.evaluate("document.querySelector('[data-survey-drawdown-full]').textContent"),
          f"depth {box.get('depthFt')}, central {box.get('centralFt')}; answer key {key_blank['depth']} ft, {key_blank['central']}")
    page.get_by_role("link", name="Open in Drawdown").first.click()
    state = wait_plate8(page)
    strip = page.inner_text("#arrive") if page.query_selector("#arrive:not([hidden])") else ""
    m = state and state["m"]
    check("Plate 8 fills in the same depth, says so, and gives the same central value",
          bool(m) and state["scenario"]["depth_ft"] == key_blank["depth"] and f"{key_blank['depth']:,} ft deep filled in here" in strip and same(m["central"], key_blank["central"]),
          f"depth {state and state['scenario']['depth_ft']}, strip '{strip}', central {m and m['central']}")
    page.click("#arrive a[data-return]")
    page.wait_for_url(re.compile(r"/index\.html#/survey\?"), timeout=60000)
    box_state(page)

    # 6. Offline: Plate 8's files out of reach (an offline copy), then the browser offline.
    watch.on = False
    page.route(re.compile(r"/drawdown/"), lambda route: route.abort("internetdisconnected"))
    # A fresh load of the page (a change of the address after # alone would
    # keep the engine already loaded); the survey comes back from this tab.
    page.goto(base + "index.html#/survey")
    page.reload()
    box = box_state(page)
    check("with Plate 8's files out of reach, 7.4 says it needs an internet connection",
          box.get("state") == "offline" and OFFLINE in box.get("text", ""), f"state {box.get('state')}: {box.get('text', '')[:160]}")
    # Then the browser offline, in that page (its engine never loaded).
    page.unroute(re.compile(r"/drawdown/"))
    context.set_offline(True)
    text = page.evaluate("""async () => { const box = document.createElement('div'); document.body.append(box);
      await window.HubSurveyDrawdown.mount(box, window.HubSurvey.current()); const t = box.innerText; box.remove(); return t; }""")
    context.set_offline(False)
    check("with the browser offline, 7.4 says it needs an internet connection", OFFLINE in text, text[:160])
    watch.on = True


if __name__ == "__main__":
    sys.exit(main())
