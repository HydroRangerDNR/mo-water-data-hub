#!/usr/bin/env python3
"""
Browser test of the tables' scrolling boxes (version 1.2, js/scroll-boxes.js).

It serves site/ on a free local port, runs one survey in Chromium with the live services answered from a recording, and
opens the Site survey, the printable report, About and the methods page:

  stops      at 1440, 1280 and 390 pixels a table takes a Tab stop when its box has something to scroll, and only then,
             also in a run reopened from its receipt and re-checked, on the Site survey and on Drawdown; a box that has the
             keyboard keeps it when the window grows, and loses its Tab stop once the keyboard has moved on; the arrow
             keys scroll a box that has the keyboard.
  titles     at 390 pixels every table's title is whole inside its box, also after the table is scrolled sideways, and
             on paper it is as before.
  fit        at 320 pixels (400 percent zoom) no page is wider than its window, nor is a site on the Drawdown page.

Run from the top folder of the repository:
    python3 tests/ui/test_v12_tables.py [--shots DIR]
Prints PASS or FAIL per check. Exit status 0 means every check passed. Needs Python Playwright with Chromium.
"""

import argparse
import json
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO), str(REPO / "scripts"), str(REPO / "tests" / "ui")]
import ui_check  # noqa: E402  (the shared server and agreement click)
from playwright.sync_api import sync_playwright  # noqa: E402
from test_survey_handoff import copy_analysis  # noqa: E402
from test_v12_survey import FIXTURES, READY, RESULTS, answer_from, check, run_survey  # noqa: E402

# Every table box on screen: does it scroll, does it take a Tab stop, and is its title's text inside it (at rest, and
# scrolled to its end)?
BOXES = """() => [...document.querySelectorAll(".table-wrap, .about-table, .mt-table, .rc__scroll")].filter((b) => b.clientWidth > 0).map((b) => {
  const title = b.querySelector("caption"), edge = b.getBoundingClientRect(), text = document.createRange();
  const inside = () => { if (!title) return true; text.selectNodeContents(title); const r = text.getBoundingClientRect(); return r.left >= edge.left - 1 && r.right <= edge.right + 1; };
  const rest = inside(), was = b.scrollLeft;
  b.scrollLeft = b.scrollWidth;
  const end = inside();
  b.scrollLeft = was;
  return { name: (title ? title.textContent : b.getAttribute("aria-label") || "").slice(0, 60), named: b.getAttribute("role") === "region" && Boolean(b.getAttribute("aria-label") || document.getElementById(b.getAttribute("aria-labelledby"))), scrolls: b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1, stop: b.tabIndex === 0, title: rest && end };
})"""
SITE = "drawdown/index.html#/site?lat=38.0191&lon=-94.2937&depth=1050&rate=1000000&days=180"


def boxes_at(page, width, height):
    page.set_viewport_size({"width": width, "height": height})
    page.wait_for_timeout(600)
    return page.evaluate(BOXES)


def page_checks(page, name, shots):
    """One page at every width."""
    for width, height in ((1440, 900), (1280, 800), (390, 844)):
        boxes = boxes_at(page, width, height)
        wrong = [b["name"] for b in boxes if b["scrolls"] != b["stop"]]
        check(f"{name}, {width} px: of {len(boxes)} tables, the {sum(b['scrolls'] for b in boxes)} that scroll take a Tab stop, and no other", boxes and not wrong, wrong)
        if width == 390:
            cut = [b["name"] for b in boxes if not b["title"]]
            check(f"{name}, 390 px: every table's title is whole inside its box, scrolled or not", not cut, cut)
        if shots:
            page.screenshot(path=f"{shots}/{name.replace(' ', '_')}_{width}.png", full_page=True)
    fits(page, name, shots)


def fits(page, name, shots):
    page.set_viewport_size({"width": 320, "height": 640})
    page.wait_for_timeout(600)
    wide = page.evaluate("document.documentElement.scrollWidth")
    check(f"{name}, 320 px: the page is no wider than its window", wide <= 320, wide)
    if shots:
        page.screenshot(path=f"{shots}/{name.replace(' ', '_')}_320.png", full_page=True)


def rechecked(page, name, receipt, again, shots):
    """A run reopened from its receipt: its saved tables, then the two runs side by side. again: the button that re-checks."""
    page.goto("about:blank")
    page.goto(receipt)
    page.click(f"{again}:not([disabled])", timeout=120000)
    page.wait_for_selector(".rc .rc__scroll", timeout=120000)
    page.evaluate("document.querySelectorAll('#report details').forEach((d) => { d.open = true; })")   # a folded part's tables are looked at when it opens
    page.wait_for_timeout(1500)
    page_checks(page, name, shots)
    wide = page.evaluate("() => { const b = document.querySelector('.rc .rc__scroll'); return [b.scrollWidth, b.clientWidth]; }")
    check(f"{name}, 320 px: the two runs side by side are wider than their box", wide[0] > wide[1] + 1, wide)
    nameless = [b["name"] for b in page.evaluate(BOXES) if b["stop"] and not b["named"]]
    check(f"{name}, 320 px: each box with a Tab stop has a name", not nameless, nameless)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[1])
    parser.add_argument("--shots", help="folder for screenshots")
    shots = parser.parse_args(argv).shots
    if shots:
        Path(shots).mkdir(parents=True, exist_ok=True)
    copy_analysis()
    server = ui_check.serve()
    server.handle_error = lambda *_: None   # a download the browser gave up on is not a problem
    base = f"http://127.0.0.1:{server.server_address[1]}/"
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context(viewport={"width": 1280, "height": 800}, service_workers="block")
        answer_from(context, json.loads((FIXTURES / "little_osage_live.json").read_text(encoding="utf-8")))
        page = context.new_page()
        page.on("pageerror", lambda e: errors.append(f"page error: {e}"))

        run_survey(page, base, "Vernon County")
        page.evaluate("document.querySelectorAll('#report details').forEach((d) => { d.open = true; })")
        page_checks(page, "the Site survey", shots)
        # A narrow window, the keyboard on a table that scrolls there, then a wide one where it does not.
        boxes_at(page, 390, 844)
        page.evaluate("""() => { const scrolls = (b) => b.scrollWidth > b.clientWidth + 40 && b.scrollHeight <= b.clientHeight + 1;
          window.held = [...document.querySelectorAll("#report .table-wrap")].find(scrolls); window.held.focus(); }""")
        page.keyboard.press("ArrowRight")
        page.wait_for_timeout(300)
        check("the arrow keys scroll a table that has the keyboard", page.evaluate("window.held.scrollLeft") > 0)
        boxes_at(page, 1440, 900)
        check("a table that has the keyboard keeps it when the window grows", page.evaluate("document.activeElement === window.held && window.held.scrollWidth <= window.held.clientWidth + 1"))
        page.keyboard.press("Tab")
        page.wait_for_timeout(300)
        check("once the keyboard has moved on, it takes no Tab stop any more", page.evaluate("document.activeElement !== window.held && document.activeElement !== document.body && !window.held.hasAttribute('tabindex')"))
        page.evaluate("window.open = () => null")
        page.click("#survey-packet-tools button")
        receipt = page.locator(".sv-packet-receipt").get_attribute("href", timeout=60000)

        page.set_viewport_size({"width": 1280, "height": 800})
        page.goto(base + "report.html")
        page.wait_for_function(READY, timeout=120000)
        page.wait_for_timeout(500)
        page_checks(page, "the report", shots)
        page.set_viewport_size({"width": 701, "height": 900})
        page.emulate_media(media="print")
        page.wait_for_timeout(300)
        # Each title's place and size on paper, then again with what this file wrote taken away.
        sizes = """() => [...document.querySelectorAll(".table-wrap caption")].map((c) => [getComputedStyle(c).position, ...["x", "y", "width", "height"].map((k) => Math.round(c.getBoundingClientRect()[k]))].join(" "))"""
        printed = page.evaluate(sizes)
        page.evaluate("document.querySelectorAll('.table-wrap').forEach((b) => { b.style.removeProperty('--frame'); b.tabIndex = 0; })")
        check("on paper every title is where it was before", printed == page.evaluate(sizes) and not any("sticky" in p for p in printed), printed[:5])
        page.emulate_media(media="screen")

        page.goto(base + "index.html#/about")
        page.wait_for_selector(".about-table")
        page_checks(page, "About", shots)
        page.goto(base + "drawdown/methods.html")
        page_checks(page, "the methods page", shots)
        page.goto(base + SITE)
        page.wait_for_function("() => document.body.innerText.includes('Vernon County')", timeout=60000)
        page.wait_for_timeout(6000)
        fits(page, "a site in Drawdown", shots)
        page.set_viewport_size({"width": 1280, "height": 800})
        page.evaluate("window.open = () => null")
        page.click(".rt__packet")
        site_receipt = page.locator(".rt__receipt").get_attribute("href", timeout=60000)
        rechecked(page, "a re-checked site in Drawdown", site_receipt, "#rt-open [data-recheck]", shots)
        page.set_viewport_size({"width": 1280, "height": 800})
        rechecked(page, "a re-checked survey", receipt, ".sv-run__panel .button--primary", shots)
        browser.close()
    server.shutdown()
    check("no browser error", not errors, "; ".join(errors[:5]))
    failed = [name for name, ok in RESULTS if not ok]
    print(f"{len(RESULTS) - len(failed)} of {len(RESULTS)} checks passed.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
