#!/usr/bin/env python3
"""
Browser test of the four longer questions under the drawdown site screen (Plate 8):

  "Is that a big drop for this place?"            (js/site/deeper-normal.js)
  "How does that amount compare with the streams?" (js/site/deeper-streams.js)
  "What if it pumps for years?"                    (js/site/deeper-years.js)
  "Would another spot pull less from the neighbors?" (js/site/deeper-elsewhere.js)

It serves site/ on a free local port, opens the Vernon County test well
(38.0191, -94.2937; 1,050 ft deep; 1,000,000 gallons a day for 180 days),
accepts the "I agree" box if it shows, opens each question the way a reader
does (its "Ask next" button, or by scrolling down to it), and checks that each
one shows a result or a plain "Not available here." sentence. For the last
question it presses "Try other spots" and waits for all 60 spots.

For each question it also checks that every figure drawn has a numbered
caption ("Figure 8.8."), that no text is under 11 px, that no two labels of a
drawing sit on top of each other, and that there is no em dash. The figure
numbers of the whole screen must run on in one manner, the questions' after
the site screen's own. Clicking a spot on the map of spots must not move the map or change the
address. Over the whole visit there must be no console error, no page error,
no failed request (files that only the published site has are allowed, as in
scripts/ui_check.py) and no request to another website.

A second, shorter visit opens the same place with a well only 149 ft deep, in
shale that cannot give the amount. There the first three questions must say,
in words, what is not available.

Run from the top folder of the repository:
    python3 tests/ui/test_deeper.py
Exit status 0 means every check passed. Needs Python Playwright with Chromium.
"""

import sys
import time
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "scripts"))
import ui_check  # noqa: E402  (the shared server, agreement click and list of local-only files)
from playwright.sync_api import sync_playwright  # noqa: E402

VERNON = "drawdown/index.html#/site?lat=38.0191&lon=-94.2937&depth=1050&rate=1000000&days=180"
SHALLOW = "drawdown/index.html#/site?lat=38.0191&lon=-94.2937&depth=149&rate=1000000&days=180"
SIZES = [(1440, 900), (1280, 800)]          # the two desktop targets
NONE = "Not available here."
QUESTIONS = ["normal", "streams", "years", "elsewhere"]

# Runs in the page: true once a question shows its answer, or says plainly what is not available.
DONE = r"""
(id) => {
  const part = document.querySelector('#ask-' + id), body = part?.querySelector('.deep-body');
  if (!body || body.classList.contains('is-coming')) return false;
  const text = body.innerText, none = text.includes('Not available here.'), drawn = (q) => { const el = body.querySelector(q); return !!el && el.getClientRects().length > 0; };
  if (text.includes('did not load')) return 'failed: ' + text.slice(0, 160);
  if (id === 'normal') return none || (drawn('.n-answer') && drawn('.n-draw svg'));
  if (id === 'streams') return none || (drawn('.st-table') && !text.includes('Looking up the streams.'));
  if (id === 'years') return !body.classList.contains('yrs-busy') && (none || (drawn('.yrs-say') && drawn('.yrs-draw svg path') && !text.includes('Counting the neighbors.')));
  if (id === 'elsewhere') { const stop = body.querySelector('[data-do=stop]'), answer = body.querySelector('.els-answer'); return !!stop && stop.hidden && !!answer && !answer.hidden && answer.innerText.trim().length > 20; }
  return false;
}
"""

# Runs in the page: problems inside one question, as plain sentences.
MEASURE = r"""
({ id, minPx }) => {
  const part = document.querySelector('#ask-' + id), problems = [];
  const visible = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  // Every figure that is drawn has a caption that starts with its number.
  for (const fig of part.querySelectorAll('figure')) {
    if (!visible(fig)) continue;
    const cap = fig.querySelector('figcaption');
    if (!cap || !/^Figure \d+(\.\d+)?\. \S/.test(cap.innerText.trim())) problems.push(`figure without a numbered caption: "${(cap?.innerText ?? '').slice(0, 60)}"`);
  }
  // No text under the smallest size. SVG text is measured as drawn on the screen.
  const walker = document.createTreeWalker(part, NodeFilter.SHOW_TEXT), seen = new Set();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement; if (!node.textContent.trim() || !el || seen.has(el) || !visible(el) || el.closest('.hide')) continue; seen.add(el);
    let size = parseFloat(getComputedStyle(el).fontSize);
    if (el instanceof SVGElement && el.getScreenCTM) { const m = el.getScreenCTM(); if (m) size *= Math.hypot(m.a, m.b); }
    if (size > 0 && size + 0.01 < minPx) problems.push(`text too small: ${size.toFixed(1)}px "${node.textContent.trim().slice(0, 40)}"`);
  }
  // No two labels of a drawing on top of each other.
  for (const svg of part.querySelectorAll('svg')) {
    const boxes = [...svg.querySelectorAll('text')].filter((t) => t.textContent.trim() && visible(t)).map((t) => [t, t.getBoundingClientRect()]);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const [a, ra] = boxes[i], [b, rb] = boxes[j], w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left), h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
      if (w > 2 && h > 2) problems.push(`labels on top of each other: "${a.textContent.trim().slice(0, 24)}" and "${b.textContent.trim().slice(0, 24)}"`);
    }
  }
  if (part.innerText.includes('\u2014')) problems.push('em dash (U+2014) in the text');
  return problems.slice(0, 12);
}
"""


# Runs in the page: the figure numbers of the whole site screen, in reading order, must run on without a gap in the manner
# ("Figure 8.4." is followed by "Figure 8.5.", never by "Figure 9." or a second "Figure 8.4.").
ORDER = r"""
() => {
  const labels = [...document.querySelectorAll('figcaption')].filter((c) => c.getClientRects().length > 0).map((c) => c.innerText.match(/Figure (\d+)\.(?:(\d+)\.)?/)).filter(Boolean);
  const problems = [], forms = new Set(labels.map((m) => (m[2] ? 'plate ' + m[1] : 'plain')));
  if (forms.size > 1) problems.push(`figures are numbered in two manners: ${[...forms].join(' and ')}`);
  const numbers = labels.map((m) => +(m[2] ?? m[1]));
  for (let i = 1; i < numbers.length; i++) if (numbers[i] !== numbers[i - 1] + 1) problems.push(`figure numbers do not run on: ${labels[i - 1][0]} then ${labels[i][0]}`);
  return problems;
}
"""


def open_question(page, qid):
    """Opens one question as a reader would: its Ask next button if the site screen shows one, else by scrolling down to it.
    Returns True when the button was used."""
    page.evaluate("() => scrollTo(0, 0)")
    button = page.locator(f'[data-next="{qid}"]')
    if button.count() and button.first.is_visible():
        button.first.click()
        return True
    page.evaluate("(id) => document.querySelector('#ask-' + id).scrollIntoView()", qid)
    return False


# Runs in the page: true when the question's headline can be seen, not covered by the bar that stays at the top.
IN_SIGHT = r"""
(id) => { const h = document.querySelector('#ask-' + id + ' h2'), r = h.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight) return false;
  const at = document.elementFromPoint(r.left + Math.min(40, r.width / 2), r.top + r.height / 2); return !!at && h.contains(at); }
"""


def wait_done(page, qid, seconds):
    """Waits for a question's answer. Returns a problem sentence, or None."""
    end = time.time() + seconds
    while time.time() < end:
        state = page.evaluate(DONE, qid)
        if isinstance(state, str):
            return f"{qid}: {state}"
        if state:
            return None
        page.wait_for_timeout(500)
    text = page.evaluate("(id) => document.querySelector('#ask-' + id)?.innerText ?? ''", qid)
    return f"{qid}: no result and no 'not available' sentence after {seconds} s. It showed: {text[:240]!r}"


def map_stays_put(page):
    """Clicks one spot on the map of spots and checks that the map, the address and the page stay where they were."""
    def ground():
        # The map underneath, without the honeycomb and discs drawn over it.
        page.evaluate("for (const el of document.querySelectorAll('.els-cells, .els-discs, .els-credit')) el.style.visibility = 'hidden'")
        shot = page.locator(".els-map").screenshot()
        page.evaluate("for (const el of document.querySelectorAll('.els-cells, .els-discs, .els-credit')) el.style.visibility = ''")
        return shot

    where = "() => { const r = document.querySelector('.els-map').getBoundingClientRect(); return [location.hash, Math.round(r.left), Math.round(r.top + scrollY), Math.round(r.width), Math.round(r.height)]; }"
    disc = page.locator(".els-discs .els-disc:not(.own):not([disabled])").nth(7)
    disc.scroll_into_view_if_needed()
    page.wait_for_timeout(800)
    before, picture = page.evaluate(where), ground()
    disc.click()
    page.wait_for_timeout(800)
    after, picture_after = page.evaluate(where), ground()
    problems = []
    if before != after:
        problems.append(f"elsewhere: clicking a spot moved the map or changed the address: {before} then {after}")
    changed = share_changed(picture, picture_after)
    if changed is not None and changed > 0.005:
        problems.append(f"elsewhere: clicking a spot changed {changed:.1%} of the map underneath (it must not move or zoom)")
    if not page.locator(".els-spot").is_visible():
        problems.append("elsewhere: clicking a spot did not show its numbers")
    return problems


def share_changed(png_a, png_b):
    """The share of pixels that differ between two screenshots, or None when Pillow is not installed."""
    try:
        from io import BytesIO
        from PIL import Image, ImageChops
    except ImportError:
        return None
    a, b = (Image.open(BytesIO(p)).convert("RGB") for p in (png_a, png_b))
    if a.size != b.size:
        return 1.0
    diff = ImageChops.difference(a, b).convert("L").point(lambda v: 255 if v > 24 else 0)
    return diff.histogram()[255] / (a.size[0] * a.size[1])


def visit(browser, base, address, size, questions, expect_none=()):
    """Opens one address at one window size and checks the questions asked for. Returns a list of problem sentences."""
    problems, errors, outside = [], [], []
    page = browser.new_page(viewport={"width": size[0], "height": size[1]})
    page.on("pageerror", lambda error: errors.append(f"page error: {error}"))
    page.on("console", lambda m: errors.append(f"console error: {m.text}") if m.type == "error" and "Failed to load resource" not in m.text else None)
    page.on("response", lambda r: errors.append(f"HTTP {r.status} {r.url.replace(base, '')}") if r.status >= 400 and not any(p in r.url for p in ui_check.LOCAL_ONLY) else None)
    page.on("request", lambda r: outside.append(r.url) if not r.url.startswith((base, "data:", "blob:")) else None)
    page.goto(base + address)
    page.wait_for_timeout(400)
    ui_check.accept_agreement(page)
    page.wait_for_selector(".deeper .deep", timeout=60000)
    for qid in questions:
        by_button = open_question(page, qid)
        if qid == "elsewhere":
            page.wait_for_function("() => !document.querySelector('#ask-elsewhere .deep-body').classList.contains('is-coming')", timeout=60000)
            page.locator("#ask-elsewhere [data-do=go]").click()
        problem = wait_done(page, qid, 300 if qid == "elsewhere" else 120)
        if problem:
            problems.append(problem)
            continue
        page.wait_for_timeout(600)                       # the figure numbers are written a moment after the answer
        if by_button:
            page.wait_for_timeout(1200)                  # the page settles on the question a moment after the jump
            if not page.evaluate(IN_SIGHT, qid):
                problems.append(f"{qid}: after its Ask next button, the question's headline is out of sight or under the top bar")
        text = page.evaluate("(id) => document.querySelector('#ask-' + id).innerText", qid)
        if qid in expect_none and NONE not in text:
            problems.append(f"{qid}: expected the sentence '{NONE}' here")
        problems += [f"{qid}: {p}" for p in page.evaluate(MEASURE, {"id": qid, "minPx": 11})]
        print(f"    {qid}: {'not available, said in words' if NONE in text else 'result shown'}")
        if qid == "elsewhere":
            problems += map_stays_put(page)
    page.wait_for_timeout(600)
    problems += page.evaluate(ORDER)
    page.close()
    problems += errors[:10]
    problems += [f"request to another website: {url}" for url in outside[:5]]
    return problems


def main():
    server = ui_check.serve()
    base = f"http://127.0.0.1:{server.server_address[1]}/"
    # Each visit: the address, the questions to open, and the ones that must say what is not available there.
    cases = [(VERNON, QUESTIONS, ()), (SHALLOW, QUESTIONS[:3], ("normal", "years"))]
    visits = [(address, size, questions, expect_none) for address, questions, expect_none in cases for size in SIZES]
    failed = 0
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for address, size, questions, expect_none in visits:
            print(f"{address} at {size[0]}x{size[1]}")
            try:
                problems = visit(browser, base, address, size, questions, expect_none)
            except Exception as error:  # a page that does not open is a failed check
                problems = [f"could not check: {error}"]
            print("PASS" if not problems else "FAIL")
            for problem in problems:
                print(f"    {problem}")
            failed += bool(problems)
        browser.close()
    server.shutdown()
    print(f"{failed} of {len(visits)} visits failed.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
