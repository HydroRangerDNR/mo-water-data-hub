#!/usr/bin/env python3
"""
Browser test of one rule of the drawdown tool (site/drawdown/): one place, one
answer. The big number, every drawing, the comparison table, the longer
questions, the packet and the printed report give the same drop for the same
distance, or say in the same spot which source they follow. Each part below is
one function.

  views      At six places, the drop at the reading distance is read off the
             big number, the cutaway, the 3D model, From above, Map and section
             and both columns of Pin to compare. All are the same number, and
             Map and section names its source. Beside a river too.
  pinned     Pinning moves the drawing by nothing, and the pinned dashed line
             lies on the present line while nothing has changed, in the cutaway
             and at every distance, with and without a river.
  uncovered  In Map and section the answer box covers neither the gold handle that
             sets the reading distance nor the letters at the ends of the cut, at
             both desktop sizes, beside a river and on a day of the film too. On a
             phone the longest box is whole.
  compared   Each column of Pin to compare names where its rock values come from,
             the reader's own among them, and the line on the wells speaks only of
             the columns it is true of. Another reading distance keeps the range
             in both columns, the one the engine gives there. On a day of the film
             it says both columns are for the day the pump stops.
  typed      Where every rock value is the reader's own there is no range, and no
             view, figure or note gives one. Beside a river there still is one.
  named      "Worst case" is never the name of a number below the central
             value, on the screen or in the packet, and no drop is written as 0.
             The low-T number has one name on a screen, in the line, the table
             From above, the drawings, the captions, the packet and "How we got
             this". The City of St. Louis is never called a county.
             Where the county value leads, the years question, the well colors
             and the notes on single wells say they follow the statewide map.
  played     After Play ends, one button brings back the answer and the address
             the page started with. Wells take the color of the day shown. Where
             the county value can't be worked out by day, the big number keeps
             still and only the time chart moves, naming its source. Nothing
             under the button jumps back and forth as the film passes the last
             day of pumping. Map and section has the same button in its box.
  hardest    On any day, the title, the wells figure, the answer and Map and section
             name the same hardest-hit well, with the same drop.
  printed    The report's heading on the neighbors, its drawing of them and the
             one-page table name the hardest-hit well of the screen first. The
             City of St. Louis is called a county on no sheet.
  years      The years question calls the first year the main answer only when
             both are for the same number of days, and else gives both. Where
             the best estimate reaches the bottom of the aquifer it says so.
  saved      The table of all wells and its CSV say whose drops they give. The
             CSV has no record number of a private well, and ends with the
             DRAFT sentence. A limit typed in meters is printed as it is shown,
             and a message under Change more goes with the next good entry.
  valley     In a river valley Map and section turns its cut along the valley by
             itself. The other views keep their own direction, unless the
             reader turns it.
  reported   The one-page and the short report give one county workbook value at
             1 mile, on every sheet: the county run's own. The drop set beside
             a usual year is the one sheet 1 leads with. "How we got this" on
             the screen gives the same value and names the statewide map's.

It serves site/ on a free local port and refuses every outside request.

Run from the top folder of the repository:
    python3 tests/ui/test_v12_answers.py [--shots DIR] [--only NAME]
Prints PASS or FAIL per check. Exit status 0 means every check passed. Needs
Python Playwright with Chromium.
"""

import argparse
import re
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "scripts"))
import ui_check  # noqa: E402  (the shared server and agreement click)
from playwright.sync_api import sync_playwright  # noqa: E402

DESKTOP = {"width": 1440, "height": 900}
VERNON = "lat=38.0191&lon=-94.2937&depth=1050"
COLUMBIA = "lat=38.9517&lon=-92.3341"
COLE = "lat=38.6251&lon=-92.4183"
SIKESTON = "lat=36.88&lon=-89.59"
DAVIESS = "lat=39.96&lon=-93.98"                       # one well cannot make the amount: 24 share it
WARREN = "lat=38.79&lon=-91.4"
RIVER = "lat=38.595&lon=-92.15&line=124"                # the Missouri River valley, a river and two valley walls, cut along it: the drop differs by direction
NEW_MADRID = "lat=36.59&lon=-89.53&depth=100"          # low T gives less at 5 miles only, where both drops are under 0.01 ft
JEFFERSON = "lat=38.58711&lon=-92.17864&depth=90"      # river sand: every drop 1 mile away is under 0.01 ft
NO_ROW = "lat=37.1&lon=-89.6&depth=69"                 # Scott County river sand: the workbook has no row, so the statewide map leads
HERMANN = "lat=38.70&lon=-91.44"                       # the Missouri River valley again, with a long box in Map and section
HOLT = "lat=39.98&lon=-95.2"                            # the hardest-hit well on day 360 is not the one of day 180
BOONE = "lat=38.97&lon=-92.54"                         # a well only roughly placed close by drops the most; the answer does not name it
SUGAR_CREEK = "lat=39.13274&lon=-94.43694"                # Missouri River sand, where how open the riverbed is matters most
ST_LOUIS = "lat=38.65&lon=-90.25"                       # a city of its own, in no county
TWO_ANSWERS = "lat=37.95&lon=-91.77&s=0.0003"           # near Rolla with a typed S: well tests and the USGS model disagree, so the box has both
ALL_TYPED = "lat=38.0191&lon=-94.2937&depth=1050&rate=300000&t=900&s=0.0003&leak=0.00001&mi=2"
PLACES = {"Vernon County": VERNON, "Columbia": COLUMBIA, "Cole County": COLE, "Sikeston": SIKESTON, "Daviess County": DAVIESS, "Warren County": WARREN}
WORKBOOK = "DNR county workbook"
RESULTS = []


def check(name, ok, more=""):
    RESULTS.append((name, bool(ok)))
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok or not more else f"  ({more})"), flush=True)


def words(text):
    """Text on one line, with plain spaces."""
    return re.sub(r"\s+", " ", text or "").strip()


def number(text):
    """The first drop in a text, as it is printed: "12", "0.36", "<0.01"."""
    found = re.search(r"<\s?0\.01|\d[\d,]*(?:\.\d+)?", words(text).replace("less than ", "<").replace("under ", "<"))
    return found.group(0) if found else None


class Browser:
    """One browser window that has agreed to the first-visit box. It notes page errors, console errors and outside requests."""

    def __init__(self, playwright, base, shots):
        self.base, self.shots, self.errors = base, shots, []
        self.browser = playwright.chromium.launch()
        self.ctx = self.browser.new_context(viewport=DESKTOP)
        self.ctx.route(lambda url: not url.startswith((base, "data:", "blob:")), lambda route: (self.errors.append("outside: " + route.request.url[:80]), route.abort()))
        self.page = self.ctx.new_page()
        self.page.on("pageerror", lambda e: self.errors.append(f"page error: {e}"))
        self.page.on("console", lambda m: self.errors.append(f"console: {m.text[:200]}") if m.type == "error" and "Failed to load resource" not in m.text else None)          # the page catches the error of a part that fails to draw and only writes it there

    def open(self, address, ready="#big:not(:empty)"):
        """Opens an address of the tool afresh and waits for `ready`."""
        self.page.goto("about:blank")
        self.page.goto(f"{self.base}drawdown/index.html#{address}")
        self.page.wait_for_timeout(300)
        ui_check.accept_agreement(self.page)
        self.page.wait_for_selector(ready, timeout=90000)
        self.page.wait_for_timeout(700)
        return self.page

    def shot(self, name):
        if self.shots:
            self.page.screenshot(path=str(self.shots / f"{name}.png"))


def text(page, where):
    """The words of the first match, or "" when it is not there."""
    spot = page.locator(where)
    return words(spot.first.evaluate("e => e.innerText ?? e.textContent")) if spot.count() else ""


# Runs in the page: what the cutaway says for a distance when the pointer rests on its cut there.
READ_CUT = r"""
async (mile) => {
  const svg = document.querySelector('#world svg.block'), well = document.querySelector('#world .depth-grip').getBoundingClientRect(), x0 = well.x + well.width / 2, y = well.y - 20;
  const say = (x) => { document.elementFromPoint(x, y)?.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: x, clientY: y })); return document.querySelector('#world > .hovertip').textContent; };
  // The slip rounds the distance, so the middle of the spots that read this distance is the one.
  const found = []; for (let x = x0 + 6; x < x0 + 700; x += 0.5) { const m = say(x).match(/^([\d.]+) mi[^:]*: (<?[\d.,]+) ft/); if (m && +m[1] === mile) found.push(m[2]); }
  svg.dispatchEvent(new PointerEvent('pointerleave')); return found[found.length >> 1] ?? null;
}
"""
# Runs in the page: how far apart, in pixels, the present water line and the pinned dashed line are at any point they are drawn through.
LINES = r"""
() => {
  const paths = [...document.querySelectorAll('#world .g-water path')], ends = (path) => path.getAttribute('d').slice(1).split('C').map((c) => c.trim().split(/\s+/).slice(-2).map(Number));
  const pinned = paths.filter((p) => p.getAttribute('stroke-dasharray') === '6 3'), present = paths.filter((p) => p.getAttribute('stroke-width') === '1.7');
  if (!pinned.length || pinned.length !== present.length) return null;
  return Math.max(...pinned.flatMap((p, i) => { const now = ends(present[i]); return ends(p).map(([x, y], k) => Math.hypot(x - now[k][0], y - now[k][1])); }));
}
"""


def press(page, view):
    page.locator(f"[data-view='{view}']").click()
    page.wait_for_timeout(500)


def read_views(b, place):
    """The drop at 1 mile off every view of the open site, by the view's name."""
    page = b.page
    seen = {"big number": number(text(page, "#big"))}
    seen["cutaway"] = number(text(page, "#world .bk-c.key").split(":")[-1]) or page.evaluate(READ_CUT, 1)
    press(page, "above")
    seen["From above"] = number(page.locator("#above table tr", has_text="1 mile").first.locator("td").nth(1).inner_text())
    press(page, "3d")
    page.wait_for_function("() => document.querySelector('#model .tag.key')?.textContent", timeout=60000)
    seen["3D"] = number(page.locator("#model .tag.key").text_content().split(":")[-1])
    press(page, "sheet")
    page.wait_for_selector(".sheet-answer .big b", timeout=60000)
    page.wait_for_timeout(900)
    seen["Map and section"] = number(text(page, ".sheet-answer .big b"))
    b.shot(f"sheet-{place}")
    return seen


def views(b):
    for place, address in {**PLACES, "Missouri River valley": RIVER}.items():
        page = b.open(f"/site?{address}")
        seen = read_views(b, place.split()[0])
        said = text(page, ".sheet-answer")
        check(f"{place}: every view gives the same drop 1 mile away", None not in seen.values() and len(set(seen.values())) == 1, str(seen))
        check(f"{place}: Map and section names its source in its box and its caption", WORKBOOK in said and WORKBOOK in text(page, "#cap"), f"{said} | {text(page, '#cap')}")
        press(page, "cut")
        page.locator("#pin").click()
        page.wait_for_timeout(400)
        row = [number(t) for t in page.locator("#pinned tr", has_text="Drop, 1 mile away").locator("td").all_inner_texts()]
        check(f"{place}: both pinned columns give that drop too", row == [seen["big number"]] * 2, f"{row}, big number {seen['big number']}")
        check(f"{place}: the comparison names its source", "county workbook" in text(page, "#pinned"), text(page, "#pinned"))


def pinned(b):
    for place, address in {"Vernon County": VERNON, "Cole County": COLE, "Missouri River valley": RIVER}.items():
        for width, height in ((1440, 900), (1280, 800)):
            b.page.set_viewport_size({"width": width, "height": height})
            page = b.open(f"/site?{address}")
            spot = "() => { const r = document.querySelector('#world svg.block').getBoundingClientRect(), g = document.querySelector('#world .depth-grip').getBoundingClientRect(); return [r.top, r.height, g.top, g.left]; }"
            before = page.evaluate(spot)
            page.locator("#pin").click()
            page.wait_for_timeout(500)
            after = page.evaluate(spot)
            check(f"{place} at {width}x{height}: pinning moves the drawing by 0 px", before == after, f"{before} then {after}")
        apart = page.evaluate(LINES)
        check(f"{place}: the pinned dashed line lies on the present line", apart is not None and apart <= 1.5, f"{apart} px apart")
        b.shot(f"pinned-{place.split()[0]}")
    b.page.set_viewport_size(DESKTOP)


# Runs in the page: how much of the gold handle and of the letters A and A' the answer box covers, 0 to 1, as they are drawn.
COVERED = r"""
() => {
  const box = document.querySelector('.sheet-answer').getBoundingClientRect(), ink = document.querySelector('.sheet-ink'), from = ink.getBoundingClientRect();
  const under = (c) => { const r = +c.getAttribute('r') + 1.2, x = from.left + +c.getAttribute('cx'), y = from.top + +c.getAttribute('cy'), both = (a, b, c, d) => Math.max(0, Math.min(b, d) - Math.max(a, c)) / (2 * r); return +(both(box.left, box.right, x - r, x + r) * both(box.top, box.bottom, y - r, y + r)).toFixed(2); };
  return { handle: [...ink.querySelectorAll('circle[r="9"]')].map(under), ends: [...ink.querySelectorAll('circle[r="12.5"]')].map(under) };
}
"""


def uncovered(b):
    places = {"Vernon County": VERNON, "Cole County": COLE, "Cole County on day 300": f"{COLE}&day=300", "Sikeston": SIKESTON, "Hermann": HERMANN, "typed values": ALL_TYPED, "two answers": TWO_ANSWERS}
    for width, height in ((1280, 800), (1440, 900)):
        b.page.set_viewport_size({"width": width, "height": height})
        for place, address in places.items():
            page = b.open(f"/site?{address}&view=sheet", ".sheet-answer .big b")
            page.wait_for_timeout(900)
            seen = page.evaluate(COVERED)
            check(f"{place} at {width}x{height}: the answer box leaves the gold handle and the ends of the cut in sight", len(seen["handle"]) == 1 and len(seen["ends"]) == 2 and not any(seen["handle"] + seen["ends"]), f"{seen} {text(page, '.sheet-answer')}")
            b.shot(f"uncovered-{width}-{place.replace(' ', '-')}")
    # On a phone the longest box, with a drop that goes on after the pump stops, is whole.
    b.page.set_viewport_size({"width": 390, "height": 844})
    page = b.open(f"/site?{NO_ROW}&view=sheet", ".sheet-answer .later")
    page.wait_for_timeout(900)
    page.evaluate("document.querySelector('.sheet-draw').scrollIntoView({ block: 'center' })")
    box, seen = page.locator(".sheet-answer").bounding_box(), page.evaluate(COVERED)
    check("Scott County on a phone: the answer box is whole and leaves the gold handle in sight", box["x"] >= 0 and box["x"] + box["width"] <= 390 and not any(seen["handle"]), f"{box} {seen}")
    b.shot("uncovered-390")
    b.page.set_viewport_size(DESKTOP)


def pair(page, row):
    """The Pinned and Now cells of one row of the comparison."""
    return [words(t) for t in page.locator("#pinned tr", has_text=row).locator("td").all_inner_texts()]


# Runs in the page: waits until the answer on the screen is the one for the newest values, and it is drawn.
ANSWERED = """async () => {
  const { store } = await import('./js/store.js'), frame = () => new Promise(requestAnimationFrame);
  do await frame(); while (store.asked()); await frame(); await frame();
}"""


def type_rock(page, **typed):
    """Types the reader's own rock values under Change more: T_override, S_override. "" takes one back."""
    if not page.is_visible("#more"):
        page.click("#more-open")
    for name, value in typed.items():
        page.fill(f"[name={name}]", value)
        page.keyboard.press("Tab")
        page.evaluate(ANSWERED)
    page.wait_for_timeout(500)          # the pinned side of the comparison follows once the numbers rest


def compared(b):
    page = b.open(f"/site?{VERNON}")
    page.click("#pin")
    type_rock(page, T_override="900")
    check("Vernon County, T typed: the Now column says whose T and S it is", pair(page, "Source")[0] == "county workbook" and pair(page, "Source")[1].startswith("your T, statewide map S"), str(pair(page, "Source")))
    type_rock(page, S_override="0.0003")
    source, said = pair(page, "Source"), text(page, "#pinned")
    check("Vernon County, T and S typed: neither number is called the statewide map's", source[0] == "county workbook" and source[1].startswith("your ") and not re.search("map [TS]", source[1]) and pair(page, "Drop, 1 mile")[1] == f"{text(page, '#big')} ft", f"{source} {pair(page, 'Drop, 1 mile')}")
    check("Vernon County: the line on the wells speaks of the pinned column only", "In the Pinned column, the drops at the wells are by the statewide map." in said and " The drops at the wells" not in said, said)
    b.shot("compared-typed")
    page.click("#pin")
    page.click("#pin")
    type_rock(page, T_override="", S_override="")
    source, said = pair(page, "Source"), text(page, "#pinned")
    check("Vernon County, the typed values pinned: the sources and the line change sides", source[0].startswith("your ") and source[1] == "county workbook" and "In the Now column, the drops at the wells are by the statewide map." in said, f"{source} {said}")
    page = b.open(f"/site?{NO_ROW}")
    page.click("#pin")
    check("Scott County, no county row: no source is listed while both are the statewide map's", not pair(page, "Source"), str(pair(page, "Source")))
    type_rock(page, T_override="900", S_override="0.0003")
    source, said = pair(page, "Source"), text(page, "#pinned")
    check("Scott County, T and S typed: the sources are listed, and nothing is said of the wells", source[:1] == ["statewide map"] and source[1].startswith("your ") and "drops at the wells" not in said, f"{source} {said}")
    # The golden range 5 miles away at Vernon County: 0.89 to 12.
    page = b.open(f"/site?{VERNON}")
    page.click("#pin")
    page.evaluate("async () => (await import('./js/store.js')).store.set({ checkMile: 5, checkChosen: true })")
    page.wait_for_timeout(900)
    check("Vernon County, read at 5 miles after pinning: both columns have the drop and its range", pair(page, "Drop, 5 miles") == ["3.9 ft"] * 2 and pair(page, "Range") == ["0.89 to 12"] * 2, f"{pair(page, 'Drop, 5 miles')} {pair(page, 'Range')}")
    page.evaluate("async () => (await import('./js/store.js')).store.change({ rate_gpd: 500000 })")
    page.wait_for_function("() => /500,000/.test(document.querySelector('#pinned').textContent)", timeout=30000)
    page.wait_for_timeout(900)
    half = text(page, "#range")
    check("Vernon County, half the amount at 5 miles: the pinned range stays, the other is the screen's", pair(page, "Range")[0] == "0.89 to 12" and f"Its range is {pair(page, 'Range')[1]} ft" in half and pair(page, "Range")[1] != "0.89 to 12", f"{pair(page, 'Range')} {half}")
    b.shot("compared-miles")
    # On a day of the film the big number is that day's, and the table says it is not.
    page, line = b.open(f"/site?{COLE}&day=360"), "Both columns are for the day the pump stops, not the day shown above."
    page.click("#pin")
    page.wait_for_timeout(500)
    check("Cole County, pinned on day 360: the table says which day it is for", line in text(page, "#pinned") and pair(page, "Drop, 1 mile") != [f"{text(page, '#big')} ft"] * 2, f"{text(page, '#big')} | {text(page, '#pinned')}")
    dotted = """() => [...document.querySelectorAll('#world .g-water path')].filter((p) => p.getAttribute('stroke-dasharray') === '1.2 2.6').length"""
    drawn = "the dotted line is the worst case (low T)"
    check("Cole County, day 360: the caption does not speak of a dotted line that is not drawn", page.evaluate(dotted) == 0 and drawn not in text(page, "#cap"), text(page, "#cap"))
    b.shot("compared-day")
    page.click("#back-day button")
    page.wait_for_timeout(500)
    check("Cole County, back on day 180: the line is gone and the columns have the big number", line not in text(page, "#pinned") and pair(page, "Drop, 1 mile") == [f"{text(page, '#big')} ft"] * 2, f"{text(page, '#big')} | {text(page, '#pinned')}")
    check("Cole County, back on day 180: the dotted line is drawn and the caption names it", page.evaluate(dotted) == 2 and drawn in text(page, "#cap"), text(page, "#cap"))


# Two numbers that print the same, one after the other: a range that is none, like "15 to 15 ft".
NO_SPAN = re.compile(r"(?<![\d.,])(\d[\d,]*(?:\.\d+)?) to \1(?![\d,]|\.\d)")
# Runs in the page: every text a reader can see, in the page and in the drawings, and the words read aloud for a drawing.
SEEN = "() => document.body.innerText + ' ' + [...document.querySelectorAll('svg text')].filter((e) => e.getClientRects().length).map((e) => e.textContent).join(' | ') + ' ' + [...document.querySelectorAll('svg[aria-label]')].filter((e) => e.getClientRects().length).map((e) => e.getAttribute('aria-label')).join(' | ')"


def typed(b):
    page = b.open(f"/site?{ALL_TYPED}")
    check("All values typed: the answer gives no range and says why", "No range is given, because the rock values are yours." in text(page, "#range"), text(page, "#range"))
    said = {}
    for view in ("cut", "above", "3d", "sheet"):
        press(page, view)
        if view == "3d":
            page.wait_for_function("() => document.querySelector('#model .tag.key')?.textContent", timeout=60000)
        page.wait_for_timeout(1200)
        said[view] = words(page.evaluate(SEEN))
        b.shot(f"typed-{view}")
        wrong = re.findall("high end of the[^.|]{0,20}range|likely range|dotted line", said[view], re.I) + [m.group(0) for m in NO_SPAN.finditer(said[view])]
        check(f"All values typed, {view}: no range is drawn, named or given", not wrong, str(wrong))
    check("All values typed: Map and section says it in its box", text(page, ".sheet-answer .likely") == "No range: your values", text(page, ".sheet-answer"))
    press(page, "cut")
    # The figures below, and the longer questions, each drawn once it is on screen.
    for part, ready in (("#film", "#film .tchart circle"), ("#wells", ".nbchart text"), (".n-answer", ".n-answer"), (".yrs", ".yrs-say:not(:empty)")):
        page.locator(part).first.scroll_into_view_if_needed()
        page.wait_for_selector(ready, timeout=90000)
        page.wait_for_timeout(900)
    lower = words(page.evaluate(SEEN))
    wrong = [m.group(0) for m in NO_SPAN.finditer(lower)] + re.findall("The bar is the likely range|the likely range of the drop|Likely range there", lower)
    check("All values typed: the figures and questions below give none either", not wrong, str(wrong))
    b.shot("typed-below")
    # Beside a river the riverbed is not the reader's, so the range stays, and the sentence says where it is from.
    page = b.open(f"/site?{SUGAR_CREEK}&t=9000&s=0.2")
    page.wait_for_timeout(500)
    said = text(page, "#range")
    press(page, "above")
    check("All values typed beside a river: the range stays, in the answer and From above", "The likely range is" in said and "how open the riverbed is" in said and "Likely range" in text(page, "#above thead"), f"{said} {text(page, '#above')}")


def hardest(b):
    for place, spot, day in (("Holt County", HOLT, None), ("Holt County", HOLT, 200), ("Holt County", HOLT, 360), ("Boone County", BOONE, None), ("Boone County", BOONE, 170)):
        address = spot + (f"&day={day}" if day else "")
        page = b.open(f"/site?{address}")
        drop = number(re.sub(r"^.*? away, ", "", text(page, "#closest")))
        page.locator("#wells").scroll_into_view_if_needed()
        page.wait_for_selector(".nbchart text")
        page.wait_for_timeout(500)
        title = re.search(r"The most affected (?:loses|is down) ([\d.,]+) of its", text(page, "#wells h2"))
        chart = page.evaluate("() => [...document.querySelectorAll('.nbchart text')].map((e) => e.textContent).filter((t) => t.startsWith('drops'))")
        b.shot(f"hardest-{day}")
        page = b.open(f"/site?{address}&view=sheet", ".sheet-answer .big b")
        page.wait_for_timeout(900)
        sheet = page.evaluate("() => [...document.querySelectorAll('.sheet-ink text')].map((e) => e.textContent).find((t) => t.startsWith('Hardest hit'))")
        seen = {"answer": drop, "figure": number(chart[0]) if chart else None, "Map and section": number(sheet)}
        if spot == HOLT:                               # where wells pass the reader's number the title counts them instead
            seen["title"] = title and title.group(1)
        check(f"{place}, {f'day {day}' if day else 'the day the pump stops'}: every view gives one hardest-hit drop", None not in seen.values() and len(set(seen.values())) == 1, f"{seen} {text(page, '#wells h2')}")


# Runs in the page: every shown line that gives the low-T case by name, and the packet of the answer on the screen.
NAMES = r"""
() => [...document.querySelectorAll('#worst, #county, #range, #above th, #cap, #method, #rscale, #world text, .nbfig, #speak')].filter((e) => e.getClientRects().length || e.id === 'speak')
  .map((e) => e.id === 'rscale' ? e.getAttribute('aria-label') : e.innerText ?? e.textContent).filter((t) => /worst case|low-T case/i.test(t)).map((t) => t.replace(/\s+/g, ' ').trim())
"""
PACKET = r"""
async () => {
  const [{ drawdownRun }, { packetHtml }, { store }] = await Promise.all([import('./js/run/run-of.js'), import('../packet/packet.js'), import('./js/store.js')]);
  const page = document.createElement('div'); page.innerHTML = packetHtml(drawdownRun(store.get()), { open: 'x', recheck: 'x', packet: 'x' });
  return [...page.querySelectorAll('.packet-table tr')].filter((r) => r.children.length === 2).map((r) => [...r.children].map((c) => c.textContent.replace(/\s+/g, ' ').trim()));
}
"""
# "How we got this" in its own words: the two sentences that name the ends of the county range are not a name of the low-T number.
HIGH_TO_LOW = re.compile(r"between the high-T case \(.*?\) and the low-T case")


def how_words(page):
    """The text of "How we got this", opened and closed again."""
    page.locator("#how-open").click()
    page.wait_for_selector("#how[open] #how-county")
    said = HIGH_TO_LOW.sub("", words(page.inner_text("#how")))
    page.locator("#how [data-act=close]").click()
    return said


# Said where the engine's low T gives less: the one sentence that explains why it is not called the worst case.
EXPLAINED = "Low T is not always the worst case at a distance"
LOW_T_LESS = {"Sikeston": SIKESTON, "Daviess County": DAVIESS}


def one_name(place, seen, rows):
    """The low-T number has the same name everywhere on the screen and in the packet. Returns that name."""
    said = [t.replace(EXPLAINED, "").replace("from the high-T case to the low-T case", "") for t in [*seen, *(" ".join(r) for r in rows if re.search("leads with|drop at the reading distance", r[0]))]]
    found = {m.lower() for t in said for m in re.findall(r"worst case|low-T case", t, re.I)}
    check(f"{place}: the low-T number has one name on the screen and in the packet", len(found) == 1, f"{found} " + " | ".join(said)[:400])
    return found.pop() if len(found) == 1 else None


def named(b):
    for place, address in {"Vernon County": VERNON, "Columbia": COLUMBIA, "Warren County": WARREN, **LOW_T_LESS}.items():
        page = b.open(f"/site?{address}")
        page.wait_for_timeout(900)                     # the words for screen readers wait for a pause
        press(page, "above")
        above = page.evaluate(NAMES)
        b.shot(f"above-{place.split()[0]}")
        colors = "The wells are colored by the statewide map"
        check(f"{place}: From above says whose number each ring is and whose color each well is", WORKBOOK in text(page, "#cap") and colors in text(page, "#cap"), text(page, "#cap"))
        press(page, "cut")
        how = how_words(page)
        seen, rows = above + page.evaluate(NAMES) + [how], page.evaluate(PACKET)
        wrong = [t for t in seen if "worst case" in t.replace(EXPLAINED, "").lower()]
        one_name(place, seen, rows)
        lead, low = next(r[1] for r in rows if "leads with" in r[0]), next(r for r in rows if "drop at the reading distance (feet)" in r[0] and re.match("Worst case|Low-T case", r[0]))
        if place in LOW_T_LESS:
            check(f"{place}: nothing calls the smaller low-T number the worst case", seen and not wrong, " | ".join(wrong)[:300])
            check(f"{place}: How we got this calls it the low-T case, says why, and does not give the range from the high-T case to it", "Low-T case: T" in how and EXPLAINED in how and "set the low-T case, the central value" in how and "across the low, central and high T cases" in how, how[how.find("workbook's method"):][:900])
            check(f"{place}: the range is not said to run from the high-T case to the low-T case", "across the low, central and high T cases" in text(page, "#range"), text(page, "#range"))
            check(f"{place}: the packet calls it the low-T case too", "low-T case" in lead and "worst case" not in lead and low[0].startswith("Low-T case"), f"{lead} | {low}")
        else:
            check(f"{place}: the worst case keeps its name, with the range beside it", "Worst case (low T):" in text(page, "#worst") and "from the high-T case to the low-T case" in text(page, "#range"), f"{text(page, '#worst')} {text(page, '#range')}")
            check(f"{place}: and in How we got this", "Worst case (low T): T" in how and "set the worst case, the central value" in how, how[how.find("workbook's method"):][:600])
            check(f"{place}: and in the packet", "The worst case (low T) is" in lead and low[0].startswith("Worst case (low T)"), f"{lead} | {low}")
        drops = [r for r in rows if len(r) == 2 and "(feet)" in r[0] and re.search("drop|estimate|range", r[0], re.I)]
        zero = [r for r in drops if re.fullmatch(r"0|0\.00\d*", r[1])] + ([lead] if re.search(r"(?<![\d.,])0 (feet|to)", lead) else [])
        check(f"{place}: the packet never writes a drop as 0", drops and not zero, str(zero)[:200])
        page.locator("#mapfig").scroll_into_view_if_needed()
        page.wait_for_function("() => document.querySelector('#map-cap').textContent", timeout=30000)
        check(f"{place}: the map of wells says whose colors they are", colors in text(page, "#map-cap"), text(page, "#map-cap"))
        page.locator("[data-next='years']").click()
        page.wait_for_function("() => document.querySelector('.yrs-under')?.textContent && document.querySelector('.yrs-say')?.textContent", timeout=90000)
        under, big = text(page, ".yrs-under"), text(page, "#county .second")
        drop = number(big.split(":")[-1])
        check(f"{place}: the years question says it follows the statewide map, with that map's drop", "main answer above" not in under and "statewide map, the second answer" in under and f"gives {drop.replace('<', 'less than ')} ft 1 mile away" in under, f"{under} | {big}")
        b.shot(f"years-{place.split()[0]}")
    # A far ring decides the name where its drops can be read (2 miles in the river valley), and not where both are under 0.01 ft.
    for place, address, name in (("New Madrid", NEW_MADRID, "worst case"), ("Missouri River valley", RIVER, "low-t case")):
        page = b.open(f"/site?{address}")
        page.wait_for_timeout(900)
        press(page, "above")
        seen, table = page.evaluate(NAMES), [[number(t) for t in r.locator("td").all_inner_texts()[1:]] for r in page.locator("#above tbody tr").all()]
        less = any(float(low.strip("<")) < float(mid.strip("<")) for mid, low in table)
        b.shot(f"above-{place.split()[0]}")
        press(page, "cut")
        check(f"{place}: and it is the one the table From above bears out", one_name(place, seen + page.evaluate(NAMES), page.evaluate(PACKET)) == name and less == (name == "low-t case"), f"{name}, {table}")
    page = b.open(f"/site?{NO_ROW}")
    for place, said in (("Scott County, where the statewide map leads", text(page, "#county")), ("Vernon County", text(b.open(f"/site?{VERNON}"), "#range"))):
        check(f"{place}: the letter T is explained once beside the cases named by it", said.count("T is how easily water moves through the ground") == 1, said)
    page = b.open(f"/site?{ST_LOUIS}")
    said = f"{text(page, '#range')} {words(page.evaluate('document.body.textContent'))} {how_words(page)}"
    check("City of St. Louis: nothing calls it a county", "the St. Louis city Bedrock row" in text(page, "#range") and not re.search("city County", said, re.I), str(re.findall(".{40}city County.{20}", said, re.I)) + text(page, "#range"))
    b.shot("city")
    b.open(f"/site?{JEFFERSON}")
    lead = next(r[1] for r in b.page.evaluate(PACKET) if "leads with" in r[0])
    check("Jefferson City: the packet says once that the whole range is under 0.01 ft", "with a range under 0.01 feet." in lead and "less than 0.01 to" not in lead, lead)


# Runs in the page: how many wells are drawn red, by view, and how many pass the reader's number on the day shown.
REDS = r"""
async () => {
  const [{ store }, { dropsOnDay }] = await Promise.all([import('./js/store.js'), import('./engine/assess.js')]), { result, site, day } = store.get(), RED = '#A3271B';
  const drops = day === null ? result.neighbors.filter((n) => n.drop).map((n) => n.drop.p50) : dropsOnDay(result, site, day).neighbors.map((n) => n.p50);
  const reds = (where) => new Set([...document.querySelectorAll(where)].filter((g) => [...g.children].some((c) => c.getAttribute('fill') === RED && c.tagName !== 'rect')).map((g) => g.dataset.id)).size;
  return { past: drops.filter((v) => v > result.scenario.limit_ft).length, cutaway: reds('#world .nb'), map: reds('#wmap .w'), figure: reds('.nbchart .w') };
}
"""


def answer_of(page):
    """Everything the answer says, and the address."""
    return [text(page, q) for q in ("#when", "#big", "#worst", "#range", "#closest")] + [page.evaluate("location.hash")]


# Runs in the page: plays the film from the day the pump stops to its end. Returns where the line on the hardest-hit well and the
# time chart stood each time one of them moved, with the day, in pixels.
JUMPS = r"""
async () => {
  const { store } = await import('./js/store.js'), line = document.querySelector('#closest'), chart = document.querySelector('.tchart'), film = document.querySelector('#film'), seen = [];
  const look = () => { const now = [Math.round(line.getBoundingClientRect().top + scrollY), Math.round(chart.getBoundingClientRect().top - film.getBoundingClientRect().top)], last = seen.at(-1); if (!last || last[1] !== now[0] || last[2] !== now[1]) seen.push([store.get().day, ...now]); };
  document.querySelector('#film .play').click();
  await new Promise((done) => { const end = performance.now() + 60000, step = () => { const { day } = store.get(); if (day !== null) look(); if (day >= 360 || performance.now() > end) done(); else requestAnimationFrame(step); }; requestAnimationFrame(step); });
  return seen;
}
"""


def played(b):
    page = b.open(f"/site?{COLE}")
    page.wait_for_function("() => !location.hash.includes('day=')")
    page.wait_for_timeout(600)
    start = answer_of(page)
    page.locator("#film").scroll_into_view_if_needed()
    page.wait_for_selector("#film .tchart circle")
    check("Cole County: no way back is offered on the last day of pumping", not page.locator("#back-day").is_visible() and not page.locator("#film .pb").is_visible())
    page.locator("#film .play").click()
    page.wait_for_function("() => /day=360/.test(location.hash)", timeout=60000)
    page.wait_for_timeout(600)
    later = answer_of(page)
    check("Cole County: at the end of the film the answer is that day's", later[0].startswith("180 days after the pump stops") and later[1] != start[1], str(later[:2]))
    for part in ("#mapfig", "#wells"):
        page.locator(part).scroll_into_view_if_needed()
        page.wait_for_timeout(500)
    reds = page.evaluate(REDS)
    check("Cole County: on day 360 wells are red only where that day's drop passes the limit", reds["cutaway"] <= reds["past"] and reds["map"] == reds["figure"] == reds["past"] == 0, str(reds))
    b.shot("played-end")
    page.evaluate("scrollTo(0, 0)")
    b.shot("played-top")
    for where in ("#back-day", "#film .pb"):
        button = page.locator(f"{where} button")
        check(f"Cole County: {where} reads Back to day 180", words(button.text_content()) == "Back to day 180", button.text_content())
        button.click()
        page.wait_for_timeout(900)
        check(f"Cole County: {where} brings back the answer and the address of the start", answer_of(page) == start and not button.is_visible(), f"{answer_of(page)} against {start}"[:400])
        check(f"Cole County: {where} leaves the keyboard on the page, not nowhere", page.evaluate("document.activeElement !== document.body"))
        if where == "#back-day":
            page.evaluate("async () => (await import('./js/store.js')).store.set({ day: 360 })")
            page.wait_for_timeout(600)
    page.set_viewport_size({"width": 1280, "height": 800})
    page = b.open(f"/site?{COLE}")
    page.locator("#film").scroll_into_view_if_needed()
    page.wait_for_selector("#film .tchart circle")
    jumps = page.evaluate(JUMPS)
    jumps = [j for i, j in enumerate(jumps) if i + 1 == len(jumps) or jumps[i + 1][0] > 20]          # in the first days the words above it change their length
    check("Cole County at 1280x800: through the film nothing under the button moves back up", all(a[1] <= c[1] and a[2] <= c[2] for a, c in zip(jumps, jumps[1:])) and jumps[-1][0] > 180, str(jumps))
    page.set_viewport_size(DESKTOP)
    # The same button in Map and section, in the box on the map.
    page = b.open(f"/site?{COLE}&depth=850&view=sheet", ".sheet-answer .big b")
    page.wait_for_timeout(900)
    start, back = [text(page, ".sheet-answer"), *answer_of(page)], page.locator(".sheet-back button")
    check("Cole County, Map and section: no way back is offered on the last day of pumping", not back.is_visible())
    page.evaluate("async () => (await import('./js/store.js')).store.set({ day: 300 })")
    page.wait_for_timeout(700)
    spot = back.bounding_box()
    check("Cole County, Map and section: the way back stands with the day, on the first screen", back.is_visible() and words(back.inner_text()) == "Back to day 180" and spot["y"] + spot["height"] < DESKTOP["height"] and spot["height"] >= 24 and "120 days after the pump stops" in text(page, ".sheet-answer"), f"{spot} {text(page, '.sheet-answer')}")
    b.shot("sheet-back")
    page.evaluate("document.querySelector('#film .play').click()")
    page.wait_for_timeout(400)
    page.mouse.click(spot["x"] + spot["width"] / 2, spot["y"] + spot["height"] / 2)
    page.wait_for_timeout(900)
    now = [text(page, ".sheet-answer"), *answer_of(page)]
    check("Cole County, Map and section: it ends the film and brings back the answer and the address", now == start and not back.is_visible(), f"{now} against {start}"[:500])
    check("Cole County, Map and section: and leaves the keyboard in the box", page.evaluate("document.activeElement.className") == "sheet-answer", page.evaluate("document.activeElement.outerHTML")[:100])
    # One well cannot make the amount here, so the county value has no film of its own.
    said = {}
    for day in (None, 170, 190, 360):
        page = b.open(f"/site?{DAVIESS}" + (f"&day={day}" if day else ""))
        page.locator("#film").scroll_into_view_if_needed()
        page.wait_for_selector("#film .tchart circle")
        said[day] = [text(page, "#when"), text(page, "#big"), text(page, ".scrub output")]
        if day == 170:
            b.shot("held-170")
    check("Daviess County: the big number is the same at days 170, 180, 190 and 360", len({tuple(v[:2]) for v in said.values()}) == 1, str(said))
    check("Daviess County: the time chart's own number moves and names its source", len({v[2] for v in said.values()}) == 4 and all("by the statewide map" in v[2] for v in said.values()), str(said))


# What a printed report says the county workbook gives at 1 mile: in a sentence, and in a row of "Other ways to work it out".
BOOK_SAYS = re.compile(r"central values? gives? (less than 0\.01|[\d.,]+) f(?:ee|oo)t at 1 mile|The DNR county workbook's values\s+(<0\.01|[\d.,]+)\s")
# Runs in the page: the county run's drop at 1 mile, as the report prints a number, and whether the sheets lead with the county value.
COUNTY_RUN = "async () => { const { store } = await import('./js/store.js'), { feet } = await import('./js/lib/format.js'), r = store.get().result; return [feet(r.mgs_method.central.rings.find((q) => q.mi === 1).drop_ft), r.mgs_method.values_used.source === 'county_workbook' && !r.hypothetical]; }"
SHEETS = ".report[data-ready=yes] .sheets [id^=sheet]"


def reported(b):
    for place, address in {"Vernon County": VERNON, "Jefferson City": JEFFERSON, "Holt County": "lat=39.98&lon=-95.2", "Daviess County": DAVIESS, "St. Charles County": "lat=38.70&lon=-90.55"}.items():
        page = b.open(f"/report?{address}", SHEETS)
        own, leads = page.evaluate(COUNTY_RUN)
        for kind in ("one-page", "short"):
            if kind == "short":
                page.check("input[name=kind][value=short]")
                page.wait_for_function("() => document.querySelector('.report').dataset.kind === 'short' && document.querySelector('.report .busy').textContent === ''", timeout=300000)
                page.wait_for_timeout(400)
            sheets = words(page.inner_text(".sheets"))
            said = {number(m.group(1) or m.group(2)) for m in BOOK_SAYS.finditer(sheets)}
            check(f"{place}, {kind} report: one county workbook value at 1 mile, the county run's own", said == {number(own)} or (kind == "one-page" and not said), f"{said} against {own}")
        usual = re.search(r"This pumping would add (?:under |)([\d.,]+) ft at 1 mile", sheets)
        first = re.search(r"lowers water (less than 0\.01|[\d.,]+) f", sheets)
        if leads:
            check(f"{place}, short report: the drop beside a usual year is the one the report leads with", usual and first and number(first.group(1)).strip("< ") == usual.group(1), f"{usual and usual.group(0)} | {first and first.group(0)}")
        b.shot(f"report-{place.split()[0]}")
    page = b.open(f"/site?{DAVIESS}")
    page.locator("#how-open").click()
    page.wait_for_selector("#how[open] table")
    said = words(page.inner_text("#how"))
    rows = re.findall(r"The DNR county workbook's values (<?[\d.,]+) ft|Drop at 1 mile (<?[\d.,]+) ft", said)
    check("Daviess County: How we got this gives the big number as the county value", {a or c for a, c in rows} == {text(page, "#big")}, f"{rows}, big number {text(page, '#big')}")
    check("Daviess County: and names the statewide map's number as the second answer", "The statewide map, the second answer" in said and "This answer" not in said, said[:200])


def valley(b):
    page = b.open(f"/site?{RIVER.split('&line')[0]}")
    page.wait_for_timeout(600)
    line, cap = "async () => (await import('./js/store.js')).store.get().bearing", text(page, "#cap")
    check("Missouri River valley: the cutaway runs west to east", page.evaluate(line) == 90 and "line=" not in page.evaluate("location.hash"), cap)
    press(page, "sheet")
    page.wait_for_selector(".sheet-answer .big b")
    page.wait_for_timeout(1500)
    along = page.evaluate(line)
    check("Missouri River valley: Map and section cuts along the valley by itself", along not in (90, 270), str(along))
    press(page, "cut")
    page.wait_for_timeout(900)
    check("and the cutaway is as it was after it, with no direction in the address", page.evaluate(line) == 90 and text(page, "#cap") == cap and "line=" not in page.evaluate("location.hash"), f"{page.evaluate(line)}, {page.evaluate('location.hash')}")
    press(page, "sheet")
    page.wait_for_timeout(900)
    check("back in Map and section the cut runs along the valley again", page.evaluate(line) == along, str(page.evaluate(line)))
    page.focus(".sheet-turn")
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(600)
    by_hand = page.evaluate(line)
    press(page, "cut")
    page.wait_for_timeout(600)
    check("a direction set by hand is kept in every view", by_hand == along + 5 and page.evaluate(line) == by_hand, f"{by_hand}, {page.evaluate(line)}")


# A well in Wright County that stands on the pump's own spot drops 153 ft. The answer passes it over and names one 0.3 mile away.
ON_THE_SPOT = {"Wright County": "lat=37.26&lon=-92.31", "St. Clair County": "lat=38&lon=-93.72"}


def printed(b):
    for place, address in ON_THE_SPOT.items():
        page = b.open(f"/site?{address}")
        drop = number(re.sub(r"^.*? away, ", "", text(page, "#closest")))
        most = page.evaluate("async () => { const { store } = await import('./js/store.js'); return Math.max(...store.get().result.neighbors.filter((n) => n.drop).map((n) => n.drop.p50)); }")
        check(f"{place}: here another well, on the pump's own spot or only roughly placed, drops more than the one the answer names", most > 1.5 * float(drop), f"{most} against {drop}")
        page = b.open(f"/report?{address}", SHEETS)
        first = text(page, ".sheets table:has(th:text-is('Hardest hit')) tbody td.best")
        check(f"{place}: the one-page table starts with the answer's hardest-hit well", number(first) == drop, f"{first} against {drop}")
        b.shot(f"printed-{place.split()[0]}")
        page.check("input[name=kind][value=short]")
        page.wait_for_function("() => document.querySelector('.report').dataset.kind === 'short' && document.querySelector('.report .busy').textContent === ''", timeout=300000)
        head, drawing = re.search(r"The most affected neighbor drops ([\d.,]+) f", words(page.inner_text(".sheets"))), page.evaluate("() => [...document.querySelectorAll('.sheets svg[aria-label]')].map((e) => e.getAttribute('aria-label')).find((t) => /most affected neighbors/.test(t))") or ""
        check(f"{place}: the report's heading and its drawing name the same one", head and head.group(1) == drop and f"The most affected drops {drop} feet." in drawing, f"{head and head.group(0)} | {drawing} against {drop}")
    page = b.open(f"/report?{ST_LOUIS}", SHEETS)
    for kind in ("one-page", "full"):
        if kind == "full":
            page.check("input[name=kind][value=full]")
            page.wait_for_function("() => document.querySelector('.report').dataset.kind === 'full' && document.querySelector('.report .busy').textContent === ''", timeout=300000)
        sheets = words(page.evaluate("document.querySelector('.sheets').textContent"))
        found = re.findall(r".{40}city county.{20}", sheets, re.I)
        check(f"City of St. Louis, {kind} report: no sheet calls it a county", "St. Louis city" in sheets and not found, str(found)[:600])


def years(b):
    def asked(address):
        page = b.open(f"/site?{address}")
        page.locator("[data-next='years']").click()
        page.wait_for_function("() => document.querySelector('.yrs-under')?.textContent && document.querySelector('.yrs-say')?.textContent && !document.querySelector('.yrs-busy')", timeout=90000)
        return page, text(page, ".yrs-under"), number(text(page, "#big")), re.search(r"against ([\d.,]+) ft in year 1", text(page, ".yrs-say"))
    page, under, big, first = asked(NO_ROW + "&days=180")
    check("Scott County, 180 days: the first year is said to be for other days than the answer above, which it gives", f"The first year is the same pumping for 365 days, not the 180 days of the main answer above ({big} ft)." in under and first and first.group(1) != big, f"{under} | {big}, {first and first.group(0)}")
    said = text(page, ".yrs-say")
    check("Scott County: where the line stands still at the bottom of the aquifer, the words don't say it keeps falling", re.search(r"By year \d+ the low point is at the bottom of the aquifer, so it falls no further\.", said) and "keeps falling" not in said, said)
    b.shot("years-scott")
    page, under, big, first = asked(NO_ROW + "&days=365")
    check("Scott County, 365 days: the first year is the main answer above, the same number", "The first year is the main answer above, for 365 days." in under and first and first.group(1) == big, f"{under} | {big}, {first and first.group(0)}")


def saved(b):
    # A private well's code in the published files is "w<row>_<col>_<n>": it is no record number, so a download never has one.
    for place, address, by in (("Vernon County", VERNON, "by the statewide map"), ("Vernon County with a typed T", VERNON + "&t=900", "by the rock values you typed and the statewide map's for the rest"), ("Vernon County with every rock value typed", ALL_TYPED, "by the rock values you typed;")):
        page = b.open(f"/site?{address}")
        page.locator("#wells").scroll_into_view_if_needed()
        page.locator("#wells .all").click()
        said = text(page, "#wells dialog > p")
        check(f"{place}: the table of all wells says whose drops they are", f"The drops, their ranges and the chances are {by}" in said and "the high case is by the county method" in said, said)
        b.shot(f"saved-{len(address)}")
        with page.expect_download() as got:
            page.locator("#wells [data-act=csv]").click()
        lines = Path(got.value.path()).read_text(encoding="utf-8").splitlines()
        rows = [line.split(",")[0] for line in lines[2:-1]]
        check(f"{place}: so does the CSV, on its first line", f"are {by}" in lines[0], lines[0])
        check(f"{place}: the CSV ends with the DRAFT sentence", lines[-1].strip('"').startswith("DRAFT. This drawdown tool is still being built and checked.") and lines[1].startswith("record,"), lines[-1])
        check(f"{place}: the CSV has no code of a private well", rows and "not published" in rows and not re.search(r"\bw\d+_\d+_\d+\b", "\n".join(lines)), str(sorted(set(rows))[:6]))
    page = b.open(f"/site?{VERNON}")
    page.fill("#limit-ft", "0.3 m")
    page.keyboard.press("Enter")
    page.wait_for_timeout(1500)
    shown = page.input_value("#limit-ft")
    check("a limit typed in meters is printed as the sentence shows it", shown == "0.98" and "0.984252" not in text(page, ".site") and f"more than {shown} ft" in text(page, ".site"), f"{shown}: {re.findall('more than [^ ]+ ft', text(page, '.site'))[:4]}")
    page.locator("#more-open").click()
    page.fill("#more [name=T_override]", "-5")
    page.keyboard.press("Enter")
    page.wait_for_selector("#more .oops")
    page.fill("#more [name=S_override]", "0.0002")
    page.keyboard.press("Enter")
    page.wait_for_timeout(1500)
    check("Change more: a message goes with the next good entry, in another box too", page.locator("#more .oops").count() == 0 and page.input_value("#more [name=S_override]") == "0.0002", text(page, "#more"))


PARTS = [views, pinned, uncovered, compared, typed, named, played, hardest, printed, years, saved, valley, reported]


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--shots", type=Path, help="folder for screenshots")
    parser.add_argument("--only", help="run one part, by its name above")
    args = parser.parse_args()
    if args.shots:
        args.shots.mkdir(parents=True, exist_ok=True)
    server = ui_check.serve()
    with sync_playwright() as playwright:
        b = Browser(playwright, f"http://127.0.0.1:{server.server_address[1]}/", args.shots)
        for part in PARTS:
            if not args.only or args.only == part.__name__:
                part(b)
        check("no page error, no console error and no outside request", not b.errors, "; ".join(b.errors[:4]))
        b.browser.close()
    server.shutdown()
    failed = [name for name, ok in RESULTS if not ok]
    print(f"\n{len(RESULTS) - len(failed)} of {len(RESULTS)} checks passed.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
