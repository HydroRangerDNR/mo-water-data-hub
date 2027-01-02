#!/usr/bin/env python3
"""
Browser test of the drawdown tool (site/drawdown/) for a visitor who uses the
keyboard, a screen reader or a high contrast mode. Each part below is one
function.

  place      Pressing Enter on a button or link of "This site" leaves the
             keyboard on something that shows inside the window: Use this
             amount, Try ... gallons a day, a well in the drought table, the
             well named in the answer, Method notes, Back to the drawing, the
             last Later year, Try other spots and Stop. So does "Show only
             the ... estimated" in the table of all wells, and its way back.
  one voice  Once the page has been scrolled, one press of an arrow key on the
             amount, the days or the distance is spoken by one live region
             only, in the cutaway and in Map and section, and Play says
             nothing while it runs. The longer questions below speak for
             themselves while the keyboard is in them.
  contrast   In a dark high contrast mode (Chromium's own imitation of a
             Windows contrast theme) every word drawn in a figure of
             Statewide, This site (all five views) and Report stands 4.5 to 1
             or better against what is behind it, and the chosen view, screen
             and tab have a border the others do not. So does the hub's
             current tab, and its figures keep their paper. The focus ring of
             both depth handles, and the border of a chosen button inside a
             figure, stand 3 to 1 or better against the paper round them. In
             the normal mode and on paper none of this applies.

It serves site/ on a free local port and refuses every outside request.

Run from the top folder of the repository:
    python3 tests/ui/test_v12_ddaccess.py [--shots DIR]
Prints PASS or FAIL per check. Exit status 0 means every check passed. Needs
Python Playwright with Chromium.
"""

import argparse
import base64
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_v12_drawdown import DESKTOP, HOME, REPORT, RESULTS, SITE, Browser, check, ui_check  # noqa: E402  (the lane's browser window and its PASS or FAIL lines)
from playwright.sync_api import sync_playwright  # noqa: E402

WIDE, PHONE = {"width": 1440, "height": 900}, {"width": 390, "height": 844}
TOO_MUCH = "drawdown/index.html#/site?lat=38.03&lon=-94.2&depth=150&rate=20000000"
NO_ROW = "drawdown/index.html#/site?lat=37.95&lon=-91.77"          # the well of the answer is not one of the five listed at drought water levels
READY = "#can:not(:empty)"          # the answer is in

# Runs in the page: what has the keyboard, and whether it can be seen. The top of a part taller than the window is enough.
HELD = r"""
() => {
  const a = document.activeElement, r = a.getBoundingClientRect();
  const over = document.elementFromPoint(r.left + Math.min(r.width / 2, 40), r.top + Math.min(r.height / 2, 20));
  return { what: a === document.body ? 'nothing' : (a.id ? '#' + a.id : a.tagName.toLowerCase()) + ' "' + (a.value || a.textContent).trim().slice(0, 40) + '"',
    id: a.id, pick: a.dataset.pick ?? null, view: a.dataset.view ?? null, words: a.textContent.trim(), top: Math.round(r.top), bottom: Math.round(r.bottom),
    seen: a !== document.body && a.checkVisibility() && r.top >= 0 && r.bottom <= innerHeight && Boolean(over) && (a.contains(over) || over.contains(a)) };
}
"""
# Runs in the page: from now on, notes every live region whose words change while it is live. An <output> is one without saying so.
LISTEN = r"""
() => {
  const LIVE = '[aria-live], [role=status], [role=alert], output', words = new Map([...document.querySelectorAll(LIVE)].map((e) => [e, e.textContent]));
  const heard = window.heard = new Set();
  new MutationObserver((list) => {
    for (const m of list) {
      const e = (m.target.closest ? m.target : m.target.parentElement)?.closest(LIVE);
      if (!e || e.getAttribute('aria-live') === 'off' || e.textContent === (words.get(e) ?? '') || !e.textContent.trim()) continue;
      words.set(e, e.textContent); heard.add(e.id || e.className);
    }
  }).observe(document.body, { childList: true, characterData: true, subtree: true });
}
"""

# Runs in the page: hides (or shows again) every word drawn in a figure and every label on the 3D model. Where each one stands is kept.
LABELS = "svg text, #model .tag"
HIDE = "([labels, hide]) => { for (const e of document.querySelectorAll(labels)) e.style.visibility = hide ? 'hidden' : ''; }"
# Used by the two scripts below: how far apart two colors are (WCAG), and the colors in a picture of the window.
COLORS = r"""
  const bytes = Uint8Array.from(atob(picture), (c) => c.charCodeAt(0)), image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  const canvas = new OffscreenCanvas(image.width, image.height), pen = canvas.getContext('2d'); pen.drawImage(image, 0, 0);
  const light = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  /** The color met most often in these parts of the picture, each [left, top, width, height]. */
  const most = (...parts) => {
    const seen = new Map();
    for (const [x, y, w, h] of parts) {
      const { data } = pen.getImageData(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
      for (let i = 0; i < data.length; i += 4) { const key = `${data[i]},${data[i + 1]},${data[i + 2]}`; seen.set(key, (seen.get(key) ?? 0) + 1); }
    }
    return [...seen].sort((a, b) => b[1] - a[1])[0][0].split(',').map(Number);
  };
"""
# Runs in the page: the labels inside the window with less than `least` to 1 against what is behind them, read from a picture of
# the window taken without them. A label with a wide edge in another color (a halo) is read against that edge, a tag against its
# own background. `done` counts the labels read, each once.
FAINT = r"""
async ([labels, picture, least]) => {
""" + COLORS + r"""
  const read = (color) => { const one = new OffscreenCanvas(1, 1).getContext('2d'); one.fillStyle = color; one.fillRect(0, 0, 1, 1); return [...one.getImageData(0, 0, 1, 1).data]; };
  const top = document.querySelector('.bind')?.getBoundingClientRect().bottom ?? 0, faint = []; let done = 0;
  for (const e of document.querySelectorAll(labels)) {
    const r = e.getBoundingClientRect(), look = getComputedStyle(e);
    if (e.dataset.read || !e.textContent.trim() || !e.checkVisibility({ visibilityProperty: true }) || r.width < 2 || r.left < 0 || r.right > innerWidth || r.top < Math.max(0, top) || r.bottom > innerHeight) continue;
    e.dataset.read = 'yes'; done++;
    const drawn = e instanceof SVGElement, ink = read(drawn ? look.fill : look.color), edge = drawn ? (look.stroke !== 'none' && parseFloat(look.strokeWidth) >= 2 ? read(look.stroke) : null) : read(look.backgroundColor);
    const got = ratio(ink, edge && edge[3] > 127 ? edge : most([r.left, r.top, r.width, r.height]));
    if (got < least) faint.push(`${e.textContent.trim().slice(0, 24)} ${got.toFixed(1)}`);
  }
  return { done, faint };
}
"""
# Runs in the page: how far the line round an element stands from the color just outside it, in a picture of the window. The line is
# its focus ring, or its border. Both are read along the four sides, clear of the corners. Without a line the answer is 1.
LINE = r"""
async ([element, picture, ring]) => {
""" + COLORS + r"""
  const r = element.getBoundingClientRect(), look = getComputedStyle(element), wide = parseFloat(ring ? look.outlineWidth : look.borderTopWidth), from = ring ? parseFloat(look.outlineOffset) : -wide;
  /** The four sides of the element, `out` pixels outside it, one pixel wide. */
  const sides = (out) => [[r.left + 6, r.top - out, r.width - 12, 1], [r.left + 6, r.bottom + out - 1, r.width - 12, 1], [r.left - out, r.top + 6, 1, r.height - 12], [r.right + out - 1, r.top + 6, 1, r.height - 12]];
  const line = most(...sides(from + wide / 2 + 0.5)), outside = most(...sides(from + wide + 3));
  return { wide, ratio: +ratio(line, outside).toFixed(2), line: line.join(' '), outside: outside.join(' ') };
}
"""
# Runs in the page: for each group of choices, the borders of the chosen one and of the others.
MARKED = r"""
(groups) => groups.map((group) => {
  const border = (e) => { const s = getComputedStyle(e); return `${s.borderTopWidth} ${s.borderTopColor} ${s.borderLeftWidth}`; }, all = [...document.querySelectorAll(group)].filter((e) => e.checkVisibility());
  const chosen = all.filter((e) => e.matches('[aria-pressed=true], [aria-current=page]')), others = all.filter((e) => !chosen.includes(e)).map(border);
  return { group, ok: chosen.length === 1 && others.length > 0 && /^3px .* 3px$/.test(border(chosen[0])) && !others.includes(border(chosen[0])), chosen: chosen.map(border), others: [...new Set(others)] };
})
"""


def press(page, selector, wait=1000):
    """Puts the keyboard on the first match, presses Enter, and says where the keyboard is once the page has settled."""
    page.evaluate("(q) => document.querySelector(q).scrollIntoView({ block: 'center' })", selector)
    page.wait_for_timeout(500)          # parts drawn as they come near are in
    page.locator(selector).first.focus()
    page.keyboard.press("Enter")
    page.wait_for_timeout(wait)
    for _ in range(20):          # a smooth scroll takes longer on a busy machine
        if page.evaluate(HELD)["seen"]:
            break
        page.wait_for_timeout(200)
    page.wait_for_timeout(200)
    return page.evaluate(HELD)


def kept(name, held, right=True):
    """One check: the keyboard is on the right thing, and it shows."""
    check(name, held["seen"] and right, f"on {held['what']}, from {held['top']} to {held['bottom']} px")


def scrolled(page):
    """Goes down the page once, as a reader does, so the three longer questions are all in, and back up."""
    for part, answer in (("#ask-normal", ".n-answer"), ("#ask-years", ".yrs-more p"), ("#ask-elsewhere", ".els-ask")):
        page.evaluate("(q) => document.querySelector(q).scrollIntoView()", part)
        page.wait_for_selector(f"{part} {answer}", timeout=60000)
    page.wait_for_function("() => !document.querySelector('.yrs-busy') && !document.querySelector('.yrs-more').textContent.includes('Counting')", timeout=60000)
    page.evaluate("scrollTo(0, 0)")
    page.wait_for_timeout(1000)


def place_kept(b):
    """Enter on each control that used to drop the keyboard, or to send it out of the window."""
    for size in (DESKTOP, WIDE, PHONE):
        b.page.set_viewport_size(size)
        where, page = f"{size['width']} px", b.open(SITE, READY)
        held = press(page, "#use-most")
        kept(f"{where}: Use this amount: the keyboard is on the amount", held, held["id"] == "gpd")
        b.shot(f"place_amount_{size['width']}")

        # In the table of all wells, the button that shows fewer of them draws the table again, and so does its way back.
        press(page, "#wells .all")
        for words in ("Show every well", "Show only the "):
            held = press(page, "#wells dialog [data-act=reached]")
            kept(f"{where}: the table of all wells, {words.strip()}: the keyboard stays on the button", held, held["words"].startswith(words))

        # The well of the answer, also after the table of all wells was opened and closed: its rows stay in the page, unseen.
        page.keyboard.press("Escape")
        well = page.get_attribute("#closest", "data-id")
        held = press(page, "#closest [data-well]")
        kept(f"{where}: the well named in the answer: the keyboard is on its row", held, held["pick"] == well)
        b.shot(f"place_well_{size['width']}")

        page.focus("#gpd")
        page.keyboard.press("Escape")          # lets the well go, so choosing it again draws the table again
        held = press(page, f"#wells .drought [data-pick='{well}']")
        kept(f"{where}: a well in the drought table: the keyboard stays on it", held, held["pick"] == well)

        held = press(page, "#method [data-how]")
        kept(f"{where}: Method notes: the keyboard is on that part's heading", held, held["id"] == "how-county")
        b.shot(f"place_method_{size['width']}")
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
        held = page.evaluate(HELD)
        kept(f"{where}: and back on Method notes once it is closed", held, held["words"] == "Method notes")

        scrolled(page)
        held = press(page, "#ask-normal .up")
        kept(f"{where}: Back to the drawing: the keyboard is on the drawing's own button", held, held["view"] == "cut")
        b.shot(f"place_back_{size['width']}")

        for _ in range(60):          # to the newest year, where there is no later one
            if page.evaluate("() => document.querySelector('[data-turn=\"1\"]').matches(':disabled, [aria-disabled=true]')"):
                break
            page.locator("[data-turn='1']").focus()
            page.keyboard.press("Enter")
        held = page.evaluate(HELD)
        kept(f"{where}: the last Later year: the keyboard stays on it", held, held["words"] == "Later year")

        held = press(page, "[data-do=go]", 400)
        kept(f"{where}: Try other spots: the keyboard is on Stop", held, held["words"] == "Stop")
        page.keyboard.press("Enter")
        page.wait_for_timeout(600)
        held = page.evaluate(HELD)
        kept(f"{where}: Stop: the keyboard is on Try spots again", held, held["words"] == "Try spots again")
    b.page.set_viewport_size(DESKTOP)


def other_places(b):
    """The same at a place whose answer names a well without a row, and where the amount is too much for the well; then with a mouse."""
    page = b.open(NO_ROW, READY)
    held = press(page, "#closest [data-well]")
    kept("a well without a row: the keyboard is on the button for all wells", held, held["words"].startswith("All "))
    page = b.open(TOO_MUCH, READY)
    held = press(page, "#can [data-try]")
    kept("Try ... gallons a day: the keyboard is on the amount", held, held["id"] == "gpd")
    # A mouse click leaves the amount alone: no field is opened, so a phone shows no keyboard.
    page = b.open(SITE, READY)
    page.click("#use-most")
    page.wait_for_timeout(500)
    check("a mouse click on Use this amount does not open the amount for typing", page.evaluate("document.activeElement.id") != "gpd")


def one_voice(b):
    """What is spoken after one key press, at the top of the page and inside a question."""
    page = b.open(SITE, READY)
    scrolled(page)
    page.focus("#gpd")
    page.evaluate(LISTEN)
    before = page.inner_text(".n-say")
    page.keyboard.press("ArrowUp")
    page.wait_for_function("(was) => document.querySelector('.n-say').innerText !== was", arg=before, timeout=30000)
    page.wait_for_timeout(2500)          # the question about years is worked out again too
    heard = page.evaluate("[...window.heard]")
    check("one ArrowUp on the amount is spoken by one live region", heard == ["speak"], f"heard {heard}")
    for dial, name in (("days", "days"), ("mile", "distance")):
        page.evaluate("window.heard.clear()")
        page.focus(f"#{dial}")
        page.keyboard.press("ArrowUp")
        page.wait_for_timeout(3500)
        heard = page.evaluate("[...window.heard]")
        check(f"one ArrowUp on the {name} is spoken by one live region", heard == ["speak"], f"heard {heard}")

    page.evaluate("window.heard.clear()")
    still = page.inner_text("#film output")
    page.focus("#film .play")
    page.keyboard.press("Enter")
    page.wait_for_timeout(2500)
    heard, day = page.evaluate("[...window.heard]"), page.inner_text("#film output")
    page.keyboard.press("Enter")
    check("Play says nothing while it runs", heard == [] and day != still, f"heard {heard}, at {day}")
    page.wait_for_timeout(1500)          # the day it stopped on has been spoken

    page.evaluate("window.heard.clear()")
    page.focus("#yrs-years")
    page.keyboard.press("ArrowUp")
    page.wait_for_timeout(2500)
    heard = page.evaluate("[...window.heard]")
    check("inside the question about years, its own answer is spoken", "yrs-say" in heard and "n-say" not in heard, f"heard {heard}")

    page.evaluate("window.heard.clear()")
    press(page, ".n-pick [aria-pressed=false]")
    heard = page.evaluate("[...window.heard]")
    check("inside the question about a usual year, its own answer is spoken", "n-say" in heard and "yrs-say" not in heard, f"heard {heard}")

    # "Map and section" writes the answer on its drawing too.
    page = b.open(f"{SITE}&view=sheet", READY)
    page.wait_for_selector(".sheet-answer b", timeout=60000)
    page.wait_for_timeout(1500)
    page.evaluate(LISTEN)
    before = page.inner_text(".sheet-answer")
    page.focus("#gpd")
    page.keyboard.press("ArrowUp")
    page.wait_for_timeout(3500)
    heard = page.evaluate("[...window.heard]")
    check("Map and section: one ArrowUp on the amount is spoken by one live region", heard == ["speak"] and page.inner_text(".sheet-answer") != before, f"heard {heard}")


def readable(b, page, where, least):
    """Every label of a screen, a window at a time from the top of the page to its end."""
    done, faint, tall = 0, [], page.evaluate("document.documentElement.scrollHeight")
    for y in range(0, tall, page.viewport_size["height"] // 2):
        page.evaluate("(y) => scrollTo({ top: y, behavior: 'instant' })", y)
        page.wait_for_timeout(400)          # parts drawn as they come near are in
        page.evaluate(HIDE, [LABELS, True])
        picture = base64.b64encode(page.screenshot()).decode()
        page.evaluate(HIDE, [LABELS, False])
        got = page.evaluate(FAINT, [LABELS, picture, 4.5])
        done, faint = done + got["done"], faint + got["faint"]
    page.evaluate("scrollTo(0, 0)")
    check(f"high contrast, {where}: every word in the drawings is 4.5 to 1 or better", done >= least and not faint, f"{len(faint)} of {done} are not: {', '.join(faint[:6])}")


def marked(page, where, groups):
    """The chosen one of each group has a border of its own."""
    for got in page.evaluate(MARKED, groups):
        check(f"high contrast, {where}: the chosen one of {got['group']} is marked", got["ok"], f"chosen {got['chosen']}, others {got['others']}")


def stands_out(page, name, element, ring=False):
    """One check: the focus ring, or the border, of an element is 3 to 1 or better against what is round it."""
    element.scroll_into_view_if_needed()
    page.wait_for_timeout(500)
    got = page.evaluate(LINE, [element.element_handle(), base64.b64encode(page.screenshot()).decode(), ring])
    check(f"high contrast, {name} is 3 to 1 or better", got["wide"] == 3 and got["ratio"] >= 3, str(got))


def contrast(b):
    """Every drawing and every chosen button in a dark high contrast mode."""
    page = b.page
    page.emulate_media(forced_colors="active", color_scheme="dark")
    frame = [".screens a", ".plates a"]
    page = b.open(HOME, ".home[data-ready]")
    readable(b, page, "Statewide", 50)
    marked(page, "Statewide", frame)
    b.shot("contrast_statewide")
    for place, figure in (("map", ".plate"), ("rock column", ".colfig")):
        handle = page.locator(f"{figure} .pull")
        handle.focus()
        page.keyboard.press("ArrowDown")
        stands_out(page, f"Statewide: the focus ring of the depth handle on the {place}", handle, ring=True)
        b.shot(f"contrast_handle_{figure[1:]}")
    for view, least in (("cut", 90), ("3d", 60), ("above", 60), ("front", 90), ("sheet", 60)):
        page = b.open(f"{SITE}&view={view}", READY)
        page.wait_for_timeout(1500)
        readable(b, page, f"This site, {view}", least)
        marked(page, f"This site, {view}", [*frame, ".views button"])
        b.shot(f"contrast_site_{view}")
        if view == "cut":
            page.click("#pin")
            for button, name in (("#pin", "Unpin"), (".n-figure .years button", "the chosen year")):
                stands_out(page, f"This site: the border of {name}", page.locator(f"{button}[aria-pressed=true]"))
                b.shot(f"contrast_{name.split()[-1].lower()}")
        if view == "sheet":
            boxes = page.eval_on_selector_all(".sheet-key input[type=checkbox]", "(all) => all.map((e) => getComputedStyle(e).accentColor)")
            check("high contrast, This site, sheet: the boxes to tick are in the reader's own colors", set(boxes) == {"auto"}, str(boxes))
    page = b.open(REPORT, ".report[data-ready=yes] .sheets [id^=sheet]")
    readable(b, page, "Report", 20)
    marked(page, "Report", frame)
    b.shot("contrast_report")
    page = b.open("index.html#/groups", ".lg-bar")
    page.locator(".lg-bar").first.click()
    page.mouse.move(0, 0)
    stands_out(page, "the hub: the border of the chosen lake group", page.locator(".lg-bar[aria-pressed=true]"))
    b.shot("contrast_hub_groups")
    page = b.open("index.html#/streamflow", "figure .hub-ticks")
    page.wait_for_timeout(1500)
    marked(page, "the hub", [".at-index a"])
    kept_paper = "() => [...document.querySelectorAll('figure')].every((e) => getComputedStyle(e).forcedColorAdjust === 'none')"
    check("high contrast, the hub: its figures keep their own paper and ink", page.evaluate(kept_paper))
    b.shot("contrast_hub")
    page.emulate_media(media="print", forced_colors="active")
    check("high contrast on paper: nothing of this applies", not page.evaluate(kept_paper))
    page.emulate_media(media="screen", forced_colors="none", color_scheme="light")
    check("normal mode: nothing of this applies", not page.evaluate(kept_paper))


def main():
    parser = argparse.ArgumentParser(description="The drawdown tool by keyboard and by ear.")
    parser.add_argument("--shots", type=Path, help="save screenshots in this folder")
    parser.add_argument("--only", help="run only these parts, such as one_voice,contrast")
    options = parser.parse_args()
    if options.shots:
        options.shots.mkdir(parents=True, exist_ok=True)
    parts = [place_kept, other_places, one_voice, contrast]
    if options.only:
        parts = [p for p in parts if p.__name__ in options.only.split(",")]
    server = ui_check.serve()
    with sync_playwright() as p:
        b = Browser(p, f"http://127.0.0.1:{server.server_address[1]}/", options.shots)
        for part in parts:
            try:
                part(b)
            except Exception as error:  # noqa: BLE001 (a step that cannot go on is a failed check, not a crash)
                check(f"{part.__name__}: ran to the end", False, f"{type(error).__name__}: {str(error)[:300]}")
        check("no browser error, no missing file and no request to another website", not b.errors, "; ".join(b.errors[:5]))
        b.browser.close()
    server.shutdown()
    failed = [name for name, ok in RESULTS if not ok]
    print(f"{len(RESULTS) - len(failed)} of {len(RESULTS)} checks passed.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
