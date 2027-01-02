#!/usr/bin/env python3
"""
A measured check of one or more pages of the site, in a real browser.

It serves site/ from a small local web server, opens each address at the
two desktop sizes (1440x900 and 1280x800), waits for it to draw, and checks:

  - the texts asked for with --text are on the page, word for word;
  - with --each SELECTOR --text ..., every matching element holds the text
    (for example the DRAFT sentence on every report sheet);
  - no sideways scroll;
  - no text clipped by its box (text wider or taller than an element that
    hides its overflow);
  - no visible text smaller than --min-px (11 px on screen; use 9 for
    report sheets);
  - no em dash (U+2014) in the page text;
  - no request to another website, and no browser error, except files that a
    local copy never has (see LOCAL_ONLY);
  - a screenshot of each address at each size in --shots.

The first-visit agreement box is accepted before checking unless
--keep-agreement is given, so it does not cover the page.

Run from the top folder of the repository, for example:
    python3 scripts/ui_check.py "index.html#/overview" "drawdown/index.html" \\
        --text "Drawdown" --shots /tmp/shots

Exit status 0 means every check passed on every address and size.
Needs Python Playwright with Chromium (installed on the build machine and
in the Checks workflow).
"""

import argparse
import functools
import http.server
import socketserver
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

SITE = Path(__file__).resolve().parents[1] / "site"
SIZES = [(1440, 900), (1280, 800)]
# Files that exist only on the published site (built or restored during
# publishing), so a local copy answers 404 for them. Not a page error.
LOCAL_ONLY = ("basemap/missouri.pmtiles", "py/analysis/", "data/history/")

# Runs in the page: every measured problem, as plain sentences.
MEASURE = r"""
({ minPx }) => {
  const problems = [];
  const doc = document.documentElement;
  if (doc.scrollWidth > window.innerWidth + 1) problems.push(`sideways scroll: page is ${doc.scrollWidth}px wide in a ${window.innerWidth}px window`);
  const visible = (el) => { const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return s.visibility !== "hidden" && s.display !== "none" && r.width > 0 && r.height > 0; };
  const label = (el) => (el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : ""));
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const small = new Map();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent.trim();
    const el = node.parentElement;
    if (!text || !el || el.closest("script,style,noscript,.visually-hidden,[aria-hidden='true'] title") || !visible(el)) continue;
    const size = parseFloat(getComputedStyle(el).fontSize);
    // SVG text is drawn at its own scale: measure its size on screen.
    let shown = size;
    if (el instanceof SVGElement && el.getScreenCTM) { const m = el.getScreenCTM(); if (m) shown = size * Math.hypot(m.a, m.b); }
    // Size 0 is a way of hiding text (it cannot be read at all), not small print.
    if (shown > 0 && shown + 0.01 < minPx && !small.has(el)) small.set(el, `${shown.toFixed(1)}px "${text.slice(0, 40)}" in ${label(el)}`);
  }
  for (const s of [...small.values()].slice(0, 15)) problems.push("text too small: " + s);
  for (const el of document.querySelectorAll("body *")) {
    if (!visible(el) || el.closest("svg") || !el.textContent.trim()) continue;
    const s = getComputedStyle(el);
    const hides = (v) => v === "hidden" || v === "clip";
    if ((hides(s.overflowX) && el.scrollWidth > el.clientWidth + 1) || (hides(s.overflowY) && el.scrollHeight > el.clientHeight + 1)) {
      if (el.closest(".visually-hidden, .leaflet-container, .maplibregl-map")) continue;
      // Text kept only for screen readers (a 1 px box, clipped on purpose) is not clipped by mistake.
      const box = el.getBoundingClientRect();
      if (box.width <= 1 || box.height <= 1 || s.clipPath.startsWith("inset(50%") || s.clip.startsWith("rect(")) continue;
      problems.push(`clipped text in ${label(el)}: "${el.textContent.trim().slice(0, 40)}"`);
    }
  }
  if (document.body.innerText.includes("\u2014")) problems.push("em dash (U+2014) in the page text");
  return problems.slice(0, 40);
}
"""


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def serve():
    handler = functools.partial(QuietHandler, directory=str(SITE))
    server = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def accept_agreement(page):
    """Click "I agree" if the first-visit box is showing (js/agreement.js)."""
    button = page.get_by_role("button", name="I agree")
    if button.count() and button.first.is_visible():
        button.first.click()


def check_one(page, base, address, size, options, shots):
    problems = []
    errors = []
    outside = []

    def on_response(response):
        if response.status >= 400 and not any(part in response.url for part in LOCAL_ONLY):
            errors.append(f"HTTP {response.status} {response.url.replace(base, '')}")

    def on_request(request):
        if not request.url.startswith((base, "data:", "blob:")):
            outside.append(request.url)

    page.on("response", on_response)
    page.on("request", on_request)
    page.on("pageerror", lambda error: errors.append(f"page error: {error}"))
    page.on("console", lambda m: errors.append(f"console error: {m.text}") if m.type == "error" and "Failed to load resource" not in m.text else None)
    page.set_viewport_size({"width": size[0], "height": size[1]})
    page.goto(base + address)
    if not options.keep_agreement:
        page.wait_for_timeout(300)
        accept_agreement(page)
    if options.wait_for:
        page.wait_for_selector(options.wait_for, timeout=options.timeout_ms)
    page.wait_for_timeout(options.settle_ms)

    text = page.evaluate("document.body.innerText")
    if options.each:
        boxes = page.query_selector_all(options.each)
        if not boxes:
            problems.append(f"no element matches {options.each}")
        for i, box in enumerate(boxes):
            inside = box.inner_text()
            for wanted in options.text:
                if wanted not in inside:
                    problems.append(f"{options.each} number {i + 1} lacks: {wanted}")
    else:
        for wanted in options.text:
            if wanted not in text:
                problems.append(f"missing text: {wanted}")
    problems += page.evaluate(MEASURE, {"minPx": options.min_px})
    problems += errors[:10]
    problems += [f"request to another website: {url}" for url in outside[:5]]
    if shots:
        name = address.replace("/", "_").replace("#", "_").replace("?", "_").replace("&", "_").replace("=", "-")[:80]
        page.screenshot(path=str(Path(shots) / f"{name}_{size[0]}x{size[1]}.png"), full_page=options.full_page)
    page.remove_listener("response", on_response)
    page.remove_listener("request", on_request)
    return problems


def main(argv=None):
    parser = argparse.ArgumentParser(description="Measured browser check of site pages.")
    parser.add_argument("addresses", nargs="+", help='addresses inside site/, such as "index.html#/lakes"')
    parser.add_argument("--text", action="append", default=[], help="text that must appear word for word (repeatable)")
    parser.add_argument("--each", help="CSS selector; every match must hold every --text")
    parser.add_argument("--min-px", type=float, default=11.0, help="smallest allowed text size in px (default 11)")
    parser.add_argument("--wait-for", help="CSS selector to wait for before checking")
    parser.add_argument("--timeout-ms", type=int, default=30000)
    parser.add_argument("--settle-ms", type=int, default=2500, help="extra wait after loading (default 2500)")
    parser.add_argument("--shots", help="folder for screenshots")
    parser.add_argument("--full-page", action="store_true", help="screenshot the whole page, not only the window")
    parser.add_argument("--keep-agreement", action="store_true", help="do not click I agree")
    parser.add_argument("--sizes", default="1440x900,1280x800", help="window sizes, such as 1440x900,1280x800")
    options = parser.parse_args(argv)
    sizes = [tuple(int(v) for v in s.split("x")) for s in options.sizes.split(",")]
    if options.shots:
        Path(options.shots).mkdir(parents=True, exist_ok=True)

    server = serve()
    base = f"http://127.0.0.1:{server.server_address[1]}/"
    failed = 0
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for address in options.addresses:
            for size in sizes:
                page = browser.new_page()
                try:
                    problems = check_one(page, base, address, size, options, options.shots)
                except Exception as error:  # a page that does not open is a failed check
                    problems = [f"could not check: {error}"]
                page.close()
                verdict = "PASS" if not problems else "FAIL"
                print(f"{verdict} {address} at {size[0]}x{size[1]}")
                for problem in problems:
                    print(f"    {problem}")
                failed += bool(problems)
        browser.close()
    server.shutdown()
    print(f"{failed} of {len(options.addresses) * len(sizes)} page checks failed.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
