#!/usr/bin/env python3
"""
Browser test of the statewide Drawdown screen (site/drawdown/) in version 1.2:
the whole map is on the screen, and the cut has two gold handles.

  fits       At 1280x800, 1440x900, 1366x768 and 1920x1080, and in shorter
             windows, the whole of Figure 1 is on the screen before any
             scrolling, and so is the rock column of Figure 2, with its handle
             at the deepest cut too. The DRAFT band,
             the tabs and the masthead are all there above it. Changing the
             window's size fits the map again.
  handles    One handle stands on the map, at the block's lower-left corner,
             and one on the rock column. Each is at least 44 px tall, has a
             large up-down arrow and the depth in feet, shows a hand to grab
             with, and changes when pointed at, held or reached by keyboard.
             The words beside the map speak of either handle, not of one.
  together   Dragging either one moves both, the heading, the slice and
             Figure 3 in the same redraw: no frame shows two depths. A slow
             drag on the map's handle stops at every 50 feet on its way.
  keys       Arrow keys move 10 feet, Page Up and Page Down 100, Home and End
             go to the ends, on both. Page Up and Page Down do the same with
             the keyboard on the map itself. A screen reader hears one slider
             with one value, the same on both, and nothing else speaks.
  lines up   The handle on the map stands level with the edge of the cut. On
             the rock column the handle, the scale and every layer stand at
             the height of their depth. In a short window its names still
             keep apart.
  elsewhere  From another question a handle leads back to the rock question.
             On a phone both handles are there and nothing scrolls sideways.
  sources    "How far would a big well pull water down?" and "How good is the
             evidence?" say that their numbers are the statewide map's, and
             that a place with a row in the DNR county workbook leads with the
             workbook's: in the words beside the map, the caption, the callout,
             the table by county and its CSV. The callout's number is the one
             the site that opens there gives by the statewide map.
  typed      A depth typed in the heading may be 0 to 2,000 feet, in feet or
             meters. What can't be used gets one message, not two.
  asked      After Ask next the new question stands in full under the bar at the
             top, also when the page was scrolled to reach the link.
  finder     The place finder takes a name without its apostrophe, period or
             hyphen, St., Ste., Mt. and Ft. written out or not, and coordinates
             with a space before N and W. St. Louis is in no county.
  touch      On a phone a swipe that starts on the rock column scrolls the
             page and leaves the cut alone; a tap there moves the cut. A
             handle stays under the finger that moves it, and the page does
             not scroll.

It serves site/ on a free local port and refuses every outside request.

Run from the top folder of the repository:
    python3 tests/ui/test_v12_statewide.py [--shots DIR]
Prints PASS or FAIL per check. Exit status 0 means every check passed. Needs
Python Playwright with Chromium.
"""

import argparse
import re
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO / "scripts"), str(REPO / "tests/ui")]
import ui_check  # noqa: E402  (the shared server and agreement click)
from playwright.sync_api import sync_playwright  # noqa: E402
from test_v12_drawdown import RESULTS, Browser, check  # noqa: E402  (the lane's browser window and its PASS or FAIL lines)

DESKTOP = {"width": 1280, "height": 800}
HOME = "drawdown/index.html#/"
READY = ".home[data-ready]"
# The window sizes, each with the least width the block of Missouri should have there (so "it fits" is not reached by a tiny map).
# 1440x765 is a 1440x900 screen with a browser's own bars, and 1366x625 a 1366x768 one.
SHORT = {"width": 1366, "height": 625}
PHONE = {"width": 390, "height": 844}
WINDOWS = {(1280, 800): 490, (1440, 900): 590, (1366, 768): 500, (1920, 1080): 800, (1440, 765): 500, (1280, 650): 400, (1366, 625): 320}
ON_MAP, ON_COLUMN = ".stand .pull", ".ruler .pull"
# The middle of the state, the Bootheel and the northwest corner: few, many and deep layers.
PLACES_TO_POINT = ((38.02, -92.75), (36.3, -89.8), (40.3, -95.2))
HANDLES = {"the map's handle": ON_MAP, "the rock column's handle": ON_COLUMN}

# Runs in the page: where the parts of the screen are.
PLACES = r"""
() => {
  const box = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
  const shows = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth && e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); };
  const clip = document.querySelector('#hk-state path').getBBox();
  return { scroll: scrollY, high: innerHeight, sideways: document.documentElement.scrollWidth > innerWidth, map: box('.stand'), neat: box('.atlas .neat-out'), block: clip.width, column: box('.ruler'), onMap: box('.stand .pull'), onColumn: box('.ruler .pull'), head: box('#stage').top,
    draft: shows(document.querySelector('#draft')) && document.querySelector('#draft').innerText, tabs: [...document.querySelectorAll('.plates a')].filter(shows).length, mast: [...document.querySelectorAll('.mast .name a, .mast .find input, .mast .screens a:not([hidden])')].every(shows) };
}
"""
# Runs in the page: how one handle looks now.
LOOK = r"""
(s) => {
  const e = document.querySelector(s), r = e.getBoundingClientRect(), a = e.querySelector('.grab').getBoundingClientRect(), look = getComputedStyle(e), number = e.querySelector('b');
  const spots = [[.5, .5], [.06, .1], [.94, .1], [.06, .9], [.94, .9]].map(([x, y]) => document.elementFromPoint(r.left + r.width * x, r.top + r.height * y));
  return { wide: r.width, tall: r.height, arrow: [a.width, a.height], text: e.innerText.replace(/\s+/g, ' ').trim(), letters: parseFloat(getComputedStyle(number).fontSize), clear: spots.every((n) => e.contains(n)), cursor: look.cursor, fill: look.backgroundColor, edge: look.boxShadow, ring: look.outlineStyle === 'none' ? 0 : parseFloat(look.outlineWidth) };
}
"""
# Runs in the page: every place that says the depth, as numbers.
DEPTHS = r"""
() => {
  const first = (text) => { const m = text.match(/([\d,]+) (?:ft|feet)/); return m ? +m[1].replace(/,/g, '') : 0; }, q = (s) => document.querySelector(s), now = (s) => +q(s).getAttribute('aria-valuenow');
  return { map: now('.stand .pull'), column: now('.ruler .pull'), mapText: first(q('.stand .pull').innerText), columnText: first(q('.ruler .pull').innerText), heading: +q('h1 .num').value.replace(/,/g, ''), answer: first(q('.answer').innerText), caption: first(q('#fig-1').innerText.replace(/^.*? cut /, '')) };
}
"""
# Runs in the page: notes the depth on both handles, in the heading and in the answer on every frame until stop() is called.
WATCH = r"""
() => {
  const seen = [], read = () => { const q = (s) => document.querySelector(s); seen.push([q('.stand .pull').innerText, q('.ruler .pull').innerText, q('h1 .num').value + ' ft'].map((t) => t.replace(/[^\d]/g, '')).concat((q('.answer').innerText.match(/^At ([\d,]+) feet/)?.[1] ?? '0').replace(/,/g, ''))); };
  let on = true;
  // Read after the screen's own redraw of the same frame: a message goes out once the frame's callbacks are done.
  const late = () => { if (!on) return; const c = new MessageChannel(); c.port1.onmessage = () => { read(); requestAnimationFrame(late); }; c.port2.postMessage(0); };
  requestAnimationFrame(late); window.__watch = () => { on = false; return seen; };
}
"""
# Runs in the page: a small copy of the block's picture, to see that the slice was redrawn.
PICTURE = r"""
() => { const c = document.createElement('canvas'); c.width = 60; c.height = 60; const t = c.getContext('2d'); t.drawImage(document.querySelector('.stand .block'), 0, 0, 60, 60); return [...t.getImageData(0, 0, 60, 60).data].join(); }
"""
# Runs in the page: heights on the map and on the rock column, in screen pixels.
HEIGHTS = r"""
() => {
  const mid = (e) => { const r = e.getBoundingClientRect(); return r.top + r.height / 2; }, all = (s) => [...document.querySelectorAll(s)], feet = (t) => +t.replace(/^.*?([\d,]+)(?: ft)?$/, '$1').replace(/,/g, '');
  const col = document.querySelector('.ruler svg.col').getBoundingClientRect(), frame = document.querySelector('.col .frame').getBBox(), rects = all('.col .beds rect:not(.frame)').map((r) => r.getBBox());
  const sunk = new DOMMatrix(getComputedStyle(document.querySelector('.atlas .moving > g[transform]')).transform).f, state = document.querySelector('#hk-state path').getBBox();
  const face = document.querySelector('.facescale path').getBBox();
  return { map: mid(document.querySelector('.stand .pull')), mapLine: mid(document.querySelector('.facescale .lead')), mapRight: document.querySelector('.stand .pull').getBoundingClientRect().right, sunk, face: face.height, land: document.querySelector('.stand').getBoundingClientRect().top + face.y, scale: all('.facescale .fd').map((t) => [feet(t.textContent), mid(t)]),
    column: mid(document.querySelector('.ruler .pull')), columnLine: mid(document.querySelector('.col .cut')), top: col.top + frame.y, tall: frame.height, numbers: all('.col .axis .ax').filter((t) => /^[\d,]+$/.test(t.textContent)).map((t) => [feet(t.textContent), mid(t)]),
    beds: rects.map((r) => [(r.y - frame.y) / frame.height * 2000, (r.y + r.height - frame.y) / frame.height * 2000]), from: all('.col .beds .cd').filter((t) => /^from/.test(t.textContent)).map((t) => feet(t.textContent)), soil: all('.col .beds .cd').some((t) => /^Soil/.test(t.textContent)), names: all('.col .beds .cl').length };
}
"""
# Runs in the page: the smallest step down from one line of words beside the rock column to the next, in pixels.
CLOSEST = r"""
() => {
  const lines = [...document.querySelectorAll('.col .beds text')].flatMap((t) => { let y = +t.getAttribute('y'); const spans = [...t.querySelectorAll('tspan')]; return spans.length ? spans.map((s) => (y += +s.getAttribute('dy'))) : [y]; }).sort((a, b) => a - b);
  return Math.min(...lines.slice(1).map((y, i) => y - lines[i]));
}
"""


def middle(page, selector):
    box = page.locator(selector).bounding_box()
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2


def drag(page, selector, by, steps=12, hold=False):
    """Takes hold of a handle and moves it `by` pixels down the screen."""
    x, y = middle(page, selector)
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x, y + by, steps=steps)
    page.wait_for_timeout(300)
    if not hold:
        page.mouse.up()
        page.wait_for_timeout(500)


def set_depth(page, feet):
    """Puts the cut at a depth with the rock column's handle and the keyboard, and waits until the names stand still."""
    page.focus(ON_COLUMN)
    page.keyboard.press("Home")
    for _ in range(feet // 100):
        page.keyboard.press("PageDown")
    for _ in range(feet % 100 // 10):
        page.keyboard.press("ArrowDown")
    page.wait_for_timeout(900)


def depth_of(page, handle):
    return int(page.get_attribute(handle, "aria-valuenow"))


def one_depth(page):
    """The depth when every place on the screen says the same one, else what each says."""
    said = page.evaluate(DEPTHS)
    return next(iter(said.values())) if len(set(said.values())) == 1 else said


def fits_at(page, name, least):
    at = page.evaluate(PLACES)
    check(f"{name}: the whole map is on the screen without scrolling", at["scroll"] == 0 and at["map"]["top"] >= at["head"] and at["map"]["bottom"] <= at["high"] and at["neat"]["bottom"] <= at["high"],
          f"ends at {at['map']['bottom']:.0f} of {at['high']}")
    check(f"{name}: and it is as large as the room allows", at["block"] >= least, f"block {at['block']:.0f} px wide, expected {least} or more")
    check(f"{name}: the map's handle is inside the map's frame", at["onMap"]["left"] >= at["neat"]["left"] and at["onMap"]["bottom"] <= at["neat"]["bottom"], str(at["onMap"]))
    check(f"{name}: no sideways scroll", not at["sideways"])
    check(f"{name}: the rock column and its handle are on the screen too", at["column"]["bottom"] <= at["high"] and at["onColumn"]["bottom"] <= at["high"], f"column ends at {at['column']['bottom']:.0f} of {at['high']}")
    return at


def fits(b):
    page = b.page
    for (width, height), least in WINDOWS.items():
        name = f"{width}x{height}"
        page.set_viewport_size({"width": width, "height": height})
        b.open(HOME, READY)
        at = fits_at(page, name, least)
        check(f"{name}: the DRAFT band, the nine tabs and the masthead are above the map", str(at["draft"]).startswith("DRAFT. This drawdown tool is still being built and checked.") and at["tabs"] == 9 and at["mast"], f"draft {at['draft']}, {at['tabs']} tabs, masthead {at['mast']}")
        check(f"{name}: the header takes 130 px or less", at["head"] <= 130, f"{at['head']:.0f} px")
        b.shot(f"statewide_{name}")
        page.focus(ON_COLUMN)
        page.keyboard.press("End")
        page.wait_for_timeout(500)
        ends = [page.locator(h).bounding_box() for h in HANDLES.values()]
        check(f"{name}: at the deepest cut both handles are still on the screen, with no scroll", page.evaluate("scrollY") == 0 and all(e["y"] + e["height"] <= height for e in ends), str([round(e["y"] + e["height"]) for e in ends]))
    # The same page, its window changed under it.
    for width, height, least in ((1440, 900, 590), (1440, 700, 430), (1280, 800, 490)):
        page.set_viewport_size({"width": width, "height": height})
        page.wait_for_timeout(1500)
        fits_at(page, f"window changed to {width}x{height}", least)
    page.set_viewport_size(DESKTOP)


def handles(b):
    page = b.open(HOME, READY)
    map_box, column = page.locator(".stand").bounding_box(), page.locator(".ruler").bounding_box()
    (x, y), (cx, cy) = middle(page, ON_MAP), middle(page, ON_COLUMN)
    check("one handle is at the map's lower left", x < map_box["x"] + map_box["width"] * 0.3 and y > map_box["y"] + map_box["height"] * 0.6, f"{x:.0f}, {y:.0f} in {map_box}")
    check("the other is on the rock column, right of the map", cx > map_box["x"] + map_box["width"] and column["y"] <= cy <= column["y"] + column["height"])
    for name, handle in HANDLES.items():
        page.mouse.move(5, 300)
        page.evaluate("document.activeElement.blur()")
        page.wait_for_timeout(200)
        rest = page.evaluate(LOOK, handle)
        check(f"{name}: at least 44 px tall and wide", rest["tall"] >= 44 and rest["wide"] >= 44, f"{rest['wide']:.0f} by {rest['tall']:.0f}")
        check(f"{name}: a large up-down arrow", rest["arrow"][0] >= 18 and rest["arrow"][1] >= 32, str(rest["arrow"]))
        check(f"{name}: says Cut depth and the depth in feet, in large figures", rest["text"] == "Cut depth 600 ft" and rest["letters"] >= 15, f"{rest['text']}, {rest['letters']} px")
        check(f"{name}: nothing covers it", rest["clear"])
        check(f"{name}: the pointer turns into a hand to grab with", rest["cursor"] == "grab", rest["cursor"])
        page.mouse.move(*middle(page, handle))
        page.wait_for_timeout(200)
        over = page.evaluate(LOOK, handle)
        check(f"{name}: changes when pointed at", over["fill"] != rest["fill"] and over["edge"] != rest["edge"])
        page.mouse.down()
        page.wait_for_timeout(200)
        check(f"{name}: a closed hand while it is held", page.evaluate(LOOK, handle)["cursor"] == "grabbing")
        page.mouse.up()
        page.wait_for_timeout(300)
        check(f"{name}: a press without a move leaves the depth alone", one_depth(page) == 600, str(one_depth(page)))
        page.evaluate("document.activeElement.blur()")
        page.focus(".home .touch" if handle == ON_MAP else "button[data-start='2']")
        page.keyboard.press("Tab")
        on = page.evaluate("(s) => document.activeElement === document.querySelector(s)", handle)
        ring = page.evaluate(LOOK, handle)["ring"]
        check(f"{name}: Tab reaches it, with a clear ring", on and ring >= 2, f"reached {on}, ring {ring} px")
        b.shot("handle_" + ("map" if handle == ON_MAP else "column"))
    check("the words beside the map speak of either handle", page.inner_text(".home .note") == "Pull either gold handle to cut deeper or shallower.", page.inner_text(".home .note"))
    set_depth(page, 0)
    check("and so does the answer at the land surface", "Pull either gold handle down" in page.inner_text(".answer"), page.inner_text(".answer"))
    check("nothing on the page speaks of one gold handle", "the gold handle" not in page.inner_text("body"))


def together(b):
    page = b.open(HOME, READY)
    for name, handle, by in (("the map's handle", ON_MAP, 30), ("the rock column's handle", ON_COLUMN, 90), ("the map's handle, back up", ON_MAP, -40), ("the rock column's handle, back up", ON_COLUMN, -60)):
        before, was = one_depth(page), page.evaluate(PICTURE)
        page.evaluate(WATCH)
        drag(page, handle, by, hold=True)
        held = one_depth(page)
        seen = page.evaluate("window.__watch()")
        check(f"dragging {name}: both handles, the heading, the answer and the caption say one new depth", isinstance(held, int) and isinstance(before, int) and (held - before) * by > 0, f"from {before} to {held}")
        torn = [s for s in seen if len(set(s)) != 1]
        check(f"dragging {name}: no frame shows two depths", len(seen) > 3 and not torn, f"{len(torn)} of {len(seen)} frames, such as {torn[:2]}")
        check(f"dragging {name}: the slice is redrawn", page.evaluate(PICTURE) != was)
        page.mouse.up()
        page.wait_for_timeout(700)
        check(f"dragging {name}: the address keeps the depth", f"depth={held}" in page.evaluate("location.hash"), page.evaluate("location.hash"))
        figure3 = page.evaluate("document.querySelector('#fig-3').innerText")
        check(f"dragging {name}: Figure 3 shows the cut at the same depth", isinstance(held, int) and f"{held:,} feet below the land" in figure3, figure3)
    # Past the ends of the block.
    for handle, by, end in ((ON_MAP, 400, 2000), (ON_COLUMN, -700, 0), (ON_COLUMN, 700, 2000), (ON_MAP, -500, 0)):
        drag(page, handle, by, steps=4)
        depth = page.evaluate("(s) => +document.querySelector(s).getAttribute('aria-valuenow')", ON_MAP), page.evaluate("(s) => +document.querySelector(s).getAttribute('aria-valuenow')", ON_COLUMN)
        check(f"pulled past the end, both stop at {end:,} feet", depth == (end, end), str(depth))
    # The map's own travel is short, so it lands on round depths. Moved a pixel at a time it misses none of them, even in a short
    # window, where a pixel is worth the most; the arrow keys then set the last ten feet.
    set_depth(page, 610)
    drag(page, ON_MAP, 13, steps=5)
    check("the map's handle lands on round depths", one_depth(page) % 50 == 0 if isinstance(one_depth(page), int) else False, str(one_depth(page)))
    for size in (DESKTOP, SHORT):
        page.set_viewport_size(size)
        b.open(HOME, READY)
        x, y = middle(page, ON_MAP)
        page.mouse.move(x, y)
        page.mouse.down()
        stops = [600]
        for by in range(1, 30):
            if stops[-1] >= 1000:
                break
            page.mouse.move(x, y + by)
            stops.append(depth_of(page, ON_MAP))
        page.mouse.up()
        name = f"{size['width']}x{size['height']}"
        check(f"{name}: a slow drag on the map's handle stops at every 50 feet from 600 to 1,000", sorted(set(stops)) == list(range(600, 1001, 50)) and stops == sorted(stops), str(stops))
        page.keyboard.press("ArrowDown")
        page.wait_for_timeout(300)
        check(f"{name}: and the arrow key then sets 1,010 feet on both", one_depth(page) == 1010, str(one_depth(page)))
    page.set_viewport_size(DESKTOP)


def keys(b):
    page = b.open(HOME, READY)
    for name, handle in HANDLES.items():
        set_depth(page, 600)
        page.focus(handle)
        for key, feet in (("ArrowDown", 610), ("ArrowRight", 620), ("ArrowUp", 610), ("ArrowLeft", 600), ("PageDown", 700), ("PageUp", 600), ("End", 2000), ("PageUp", 1900), ("Home", 0), ("ArrowUp", 0), ("PageDown", 100)):
            page.keyboard.press(key)
            page.wait_for_timeout(250)
            now = [page.get_attribute(h, "aria-valuenow") for h in HANDLES.values()]
            check(f"{name}: {key} goes to {feet:,} feet on both", now == [str(feet)] * 2, str(now))
        check(f"{name}: the keys do not scroll the page", page.evaluate("scrollY") == 0)
        check(f"{name}: and the keyboard stays on it", page.evaluate("(s) => document.activeElement === document.querySelector(s)", handle))
    # The map takes the same keys, in the same steps.
    set_depth(page, 600)
    page.focus(".home .touch")
    for key, feet in (("PageDown", 700), ("PageDown", 800), ("PageUp", 700)):
        page.keyboard.press(key)
        page.wait_for_timeout(250)
        check(f"the map itself: {key} goes to {feet:,} feet, the same step as on a handle", one_depth(page) == feet, str(one_depth(page)))
    set_depth(page, 600)
    marks = ["role", "aria-orientation", "aria-valuemin", "aria-valuemax", "aria-valuenow"]
    said = {name: [page.get_attribute(h, k) for k in marks] for name, h in HANDLES.items()}
    check("both are upright sliders from 0 to 2,000 feet", all(v == ["slider", "vertical", "0", "2000", "600"] for v in said.values()), str(said))
    words = [page.get_attribute(h, "aria-valuetext") for h in HANDLES.values()]
    check("a screen reader hears the same value on both, the depth first", words[0] == words[1] and words[0].startswith("At 600 feet, "), str(words))
    names = [page.get_attribute(h, "aria-label") for h in HANDLES.values()]
    check("each says which one it is, starting with the words on it", names[0] != names[1] and all(n.startswith("Cut depth on the ") for n in names), str(names))
    # Anything else that speaks by itself would say the depth a second time.
    page.evaluate("""() => { window.__spoken = []; for (const e of document.querySelectorAll('[aria-live], [role=status], [role=alert]')) new MutationObserver(() => { if (e.textContent.trim()) window.__spoken.push(e.textContent); }).observe(e, { childList: true, subtree: true, characterData: true }); }""")
    page.focus(ON_MAP)
    page.keyboard.press("PageDown")
    page.keyboard.press("ArrowDown")
    page.wait_for_timeout(900)
    check("nothing else on the page speaks when a handle moves", page.evaluate("window.__spoken") == [], str(page.evaluate("window.__spoken")))


def lines_up(b):
    page = b.open(HOME, READY)
    for feet in (0, 250, 600, 1040, 1500, 2000):
        set_depth(page, feet)
        at = page.evaluate(HEIGHTS)
        level = at["land"] + at["sunk"]
        check(f"{feet:,} ft: the map's handle is level with the cut's edge", abs(at["map"] - level) <= 1 and abs(at["mapLine"] - level) <= 1, f"handle {at['map']:.1f}, line {at['mapLine']:.1f}, cut {level:.1f}")
        check(f"{feet:,} ft: and the cut is at its depth on the map's scale", abs(at["sunk"] - feet / 2000 * at["face"]) <= 1, f"{at['sunk']:.1f} of {at['face']:.1f} px")
        wrong = [n for n in at["scale"] if abs(n[1] - (at["land"] + n[0] / 2000 * at["face"])) > 2.5]
        check(f"{feet:,} ft: the numbers on the map's scale stand at their depths", not wrong and at["scale"], str(wrong))
        level = at["top"] + feet / 2000 * at["tall"]
        check(f"{feet:,} ft: the rock column's handle is level with its depth", abs(at["column"] - level) <= 1 and abs(at["columnLine"] - level) <= 1, f"handle {at['column']:.1f}, line {at['columnLine']:.1f}, depth {level:.1f}")
        wrong = [n for n in at["numbers"] if abs(n[1] - (at["top"] + n[0] / 2000 * at["tall"])) > 2.5]
        check(f"{feet:,} ft: the numbers on the column's scale stand at their depths", not wrong and len(at["numbers"]) >= 2, str(wrong))
    # The layers: each starts where the one above it ends, from the land to the floor, at the depth its own words give.
    for lat, lon in PLACES_TO_POINT:
        page.evaluate("""([lat, lon]) => { const t = document.querySelector('.home .touch'); t.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' })); }""", [lat, lon])
        point(page, lat, lon)
        at = page.evaluate(HEIGHTS)
        where = page.evaluate("document.querySelector('#fig-2').innerText.match(/Rock under (.*?), where/)?.[1]")
        beds = at["beds"]
        check(f"{where}: the layers run from the land surface to 2,000 feet without a gap", beds and abs(beds[0][0]) < 1 and abs(beds[-1][1] - 2000) < 2 and all(abs(a[1] - c[0]) < 2 for a, c in zip(beds, beds[1:])), str(beds))
        starts = [r[0] for r in beds[1 if at["soil"] else 0:]]
        lost = [f for f in at["from"] if min(abs(f - s) for s in starts) > 8]
        check(f"{where}: every \"from ... ft\" is the height its layer starts at", at["from"] and not lost, f"{lost} in {[round(s) for s in starts]}")
        check(f"{where}: every layer is named", at["names"] == len(starts), f"{at['names']} names, {len(starts)} layers")
    page.set_viewport_size(SHORT)
    b.open(HOME, READY)
    for lat, lon in PLACES_TO_POINT:
        point(page, lat, lon)
        where = page.evaluate("document.querySelector('#fig-2').innerText.match(/Rock under (.*?), where/)?.[1]")
        check(f"{where}, short window: the names beside the column keep apart", page.evaluate(CLOSEST) >= 12, f"{page.evaluate(CLOSEST):.1f} px between two lines")
    page.set_viewport_size(DESKTOP)


def point(page, lat, lon):
    """Points at a place on the map, by its latitude and longitude ticks."""
    spot = page.evaluate(r"""([lat, lon]) => {
      const line = (texts, across) => { const p = [...document.querySelectorAll(texts)].map((t) => { const r = t.getBoundingClientRect(); return [parseFloat(t.textContent), across ? r.left + r.width / 2 - 1.5 : r.top + r.height / 2]; }); const a = p[0], b = p.at(-1); return (v) => a[1] + (v - a[0]) / (b[0] - a[0]) * (b[1] - a[1]); };
      const lats = [...document.querySelectorAll('.atlas .gr.lat[text-anchor]')]; for (const t of document.querySelectorAll('.atlas .gr:not(.lat)')) t.dataset.lon = '';
      return [line('.atlas .gr[data-lon]', true)(-lon), line('.atlas .gr.lat[text-anchor]', false)(lat)]; }""", [lat, lon])
    page.mouse.move(*spot)
    page.wait_for_timeout(500)


def elsewhere(b):
    for handle, by in ((ON_MAP, 30), (ON_COLUMN, 80)):
        page = b.open(HOME + "?ask=drop", READY)
        check("another question: both handles stand at the land surface", [page.inner_text(h + " b") for h in HANDLES.values()] == ["0 ft"] * 2)
        drag(page, handle, by)
        page.wait_for_timeout(600)
        depth = one_depth(page)
        check("another question: pulling a handle opens the rock question at that depth", page.get_attribute(".home", "data-ask") == "rock" and isinstance(depth, int) and depth > 0, str(depth))
    page.set_viewport_size(PHONE)
    page = b.open(HOME, READY)
    sizes = [page.locator(h).bounding_box() for h in HANDLES.values()]
    check("390 px: both handles are at least 44 px tall and wide", all(s and s["height"] >= 44 and s["width"] >= 44 for s in sizes), str(sizes))
    check("390 px: no sideways scroll", page.evaluate("document.documentElement.scrollWidth <= innerWidth"))
    page.locator(ON_MAP).scroll_into_view_if_needed()
    drag(page, ON_MAP, 12, steps=4)
    depth = one_depth(page)
    check("390 px: the map's handle moves both", isinstance(depth, int) and depth > 600, str(depth))
    b.shot("statewide_390")
    page.set_viewport_size(DESKTOP)


LEADS = "Where the DNR county workbook has a row for the county and the aquifer, the answer at a place leads with the workbook's"
BOONE = (38.97, -92.33)          # the DNR county workbook has a row here, and its value is well above the statewide map's


def sources(b):
    page = b.open(HOME + "?ask=drop", READY)
    page.wait_for_selector(".home:not(.is-waiting)")
    for ask, whose, which in (("drop", "Drops are by the statewide map.", "value, which can be higher or lower."), ("evidence", "Ratings are by the statewide map,", "rating, which can be stronger or weaker.")):
        if ask != "drop":
            page.click(f".next [data-ask={ask}]")
            page.wait_for_timeout(1200)
        note = page.inner_text(".home .note")
        check(f"{ask}: the words beside the map say whose numbers these are, and when a place leads with another", note.startswith(whose) and f"{LEADS} {which}" in note, note)
        check(f"{ask}: so does the caption of Figure 1", "question on the left, by the statewide map." in page.inner_text("#fig-1"), page.inner_text("#fig-1"))
        point(page, *BOONE)
        tip = page.inner_text(".callout")
        check(f"{ask}: and the callout at a place", tip.startswith("Boone") and "By the statewide map." in tip, tip)
        b.shot(f"sources_{ask}")
        if ask == "drop":
            drop = re.search(r"([\d.,]+) ft lower, one mile away", tip).group(1)
            spot = page.evaluate("document.querySelector('.callout').innerText")
        page.click(".by-county")
        page.wait_for_selector(".counties table")
        said = page.inner_text(".counties .table-top p")
        check(f"{ask}: and the table by county", "by the statewide map" in said and f"{LEADS} {which}" in said, said)
        with page.expect_download() as got:
            page.click(".counties [data-save]")
        text = Path(got.value.path()).read_text(encoding="utf-8")
        check(f"{ask}: and its CSV, which still ends with the DRAFT sentence", f"{LEADS} {which}" in text and "by the statewide map" in text and text.strip().splitlines()[-1].startswith('"DRAFT. '), text[-700:])
        b.shot(f"sources_{ask}_table")
        page.click(".by-county")
        page.wait_for_timeout(600)
    check("another question of the map, can one well make that much, names no source, as the site agrees with it", "statewide map" not in page.evaluate("document.querySelector('.next [data-ask=well]').textContent"))
    # The same place, opened: its second answer, the statewide map's, is the number of the callout.
    page = b.open(f"drawdown/index.html#/site?lat={BOONE[0]}&lon={BOONE[1]}", "#county .second")
    second, big = page.inner_text("#county .second"), page.inner_text("#big")
    found = re.search(r"second answer:\s*([\d.,]+)\sft", second)
    check("the site that opens there leads with another number and calls the map's the second answer", found and abs(float(found.group(1)) - float(drop)) <= 0.15 * float(drop) and float(big.split()[0]) > 1.5 * float(drop), f"callout {spot!r}, site {big!r}, {second!r}")


def typed(b):
    page = b.open(HOME, READY)
    says = "() => [...document.querySelectorAll('.home h1 .says, .home .note')].filter((e) => !e.hidden && e.getClientRects().length).map((e) => e.textContent.trim()).filter((t) => t && !/^Pull either gold handle/.test(t))"
    for text, feet, wanted in (("-20", 600, "The cut cannot be less than zero. Nothing was changed."), ("0", 0, None), ("10", 10, None), ("5000", 2000, "Up to 2,000 ft. Showing 2,000."), ("300 m", 984, "300 m is 984 ft."), ("abc", 984, "Not understood: abc. Still 984."), ("1,500", 1500, None)):
        page.fill("h1 .num", text)
        page.keyboard.press("Enter")
        page.wait_for_timeout(500)
        said, now = page.evaluate(says), depth_of(page, ON_MAP)
        check(f"typed {text}: the cut is at {feet:,} feet, and {'one message says why' if wanted else 'nothing is said'}", now == feet and said == ([wanted] if wanted else []), f"{now}, {said}")
        if text == "-20":
            b.shot("typed_-20")
    page = b.open(HOME + "?ask=rock&depth=5000", READY)
    check("a link to 5,000 feet still says what was done", page.evaluate(says) == ["The cut goes from 0 to 2,000 feet, so 5,000 was read as 2,000."], str(page.evaluate(says)))
    page.focus("h1 .num")
    page.keyboard.press("ArrowDown")
    page.wait_for_timeout(500)
    check("and says it no longer once the depth is changed", page.evaluate(says) == [] and depth_of(page, ON_MAP) == 1950, f"{page.evaluate(says)}, {depth_of(page, ON_MAP)}")


def asked(b):
    page = b.open(HOME, READY)
    for ask in ("drop", "rock", "well", "evidence"):
        link = f".next [data-ask={ask}]"
        page.evaluate("(s) => { const r = document.querySelector(s).getBoundingClientRect(); scrollTo(0, scrollY + Math.max(r.bottom - innerHeight + 12, 200)); }", link)
        page.wait_for_timeout(300)
        page.click(link)
        page.wait_for_timeout(1300)
        head, bar = page.locator(".home h1").bounding_box(), page.locator(".bind").bounding_box()
        check(f"Ask next, {ask}: the new question stands in full under the bar", head["y"] >= bar["y"] + bar["height"] and head["y"] + head["height"] <= DESKTOP["height"], f"heading {head['y']:.0f} to {head['y'] + head['height']:.0f}, bar to {bar['y'] + bar['height']:.0f}")
        if ask == "drop":
            b.shot("asked_drop")
    page = b.open(HOME, READY)
    page.click(".next [data-ask=drop]") if page.locator(".next [data-ask=drop]").bounding_box()["y"] < DESKTOP["height"] - 30 else page.evaluate("document.querySelector('.next [data-ask=drop]').click()")
    page.wait_for_timeout(600)
    check("Ask next from the top of the page does not move it", page.evaluate("scrollY") == 0, str(page.evaluate("scrollY")))


# What is typed, and the first place it should find, with the words after its name.
FOUND = {"lees summit": "Lee's Summit Town, Jackson County", "lee\u2019s summit": "Lee's Summit Town, Jackson County", "ofallon": "O'Fallon Town, St. Charles County", "ste genevieve": "Ste. Genevieve Town, Ste. Genevieve County",
         "Saint Genevieve, MO": "Ste. Genevieve Town, Ste. Genevieve County", "mt vernon": "Mount Vernon Town, Lawrence County", "ft leonard wood": "Fort Leonard Wood Community, Pulaski County", "lake st louis": "Lake St. Louis Town, St. Charles County",
         "bel nor": "Bel-Nor Town, St. Louis County", "desoto": "De Soto Town, Jefferson County", "st louis": "St. Louis Town, St. Louis city", "St. Louis city": "St. Louis city Independent city", "st. louis county": "St. Louis County County",
         "stock": "Stockton Town, Cedar County", "rolla": "Rolla Town, Phelps County", "38.5\u00b0 N, 92.1\u00b0 W": "38.5, -92.1 Go to this point", "38.5N 92.1W": "38.5, -92.1 Go to this point"}


def finder(b):
    page = b.open(HOME, READY)
    for text, wanted in FOUND.items():
        page.fill("#find", text)
        page.wait_for_timeout(350)
        rows = [re.sub(r"\s+", " ", t).strip() for t in page.locator("#found li").all_inner_texts()]
        check(f"place finder: {text} finds {wanted}", rows and rows[0] == wanted and not [t for t in rows if re.search("city County", t)], str(rows[:3]))
        if text == "st louis":
            b.shot("finder")
    for text in ("xyzzy", "--"):
        page.fill("#find", text)
        page.wait_for_timeout(350)
        check(f"place finder: {text} is no place, and it says so", page.locator("#found li").count() == 0 and page.inner_text(".find-said").startswith("No Missouri town"), page.inner_text(".find-said"))


def touch(b):
    """The same screen under a finger: a window of its own, since only a touch screen scrolls by swiping."""
    ctx = b.browser.new_context(viewport=PHONE, has_touch=True, is_mobile=True)
    ctx.route(lambda url: not url.startswith((b.base, "data:", "blob:")), lambda route: (b.errors.append("outside: " + route.request.url[:80]), route.abort()))
    desk, b.page = b.page, ctx.new_page()
    try:
        page = b.open(HOME, READY)
        finger = ctx.new_cdp_session(page)

        def swipe(x, y, by):
            """One finger from x, y moving `by` pixels down the screen. Gives how far the page scrolled."""
            before = page.evaluate("scrollY")
            finger.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
            for i in range(1, 11):
                finger.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x, "y": y + by * i / 10}]})
                page.wait_for_timeout(20)
            finger.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
            page.wait_for_timeout(900)
            return page.evaluate("scrollY") - before

        def show(selector):
            page.evaluate("(s) => document.querySelector(s).scrollIntoView({ block: 'center' })", selector)
            page.wait_for_timeout(400)
            return page.locator(selector).first.bounding_box()

        beds = ".ruler .col .frame"
        for name, right in (("the layer names", 110), ("the rock column", 17), ("the depth scale", -30)):
            box = show(beds)
            moved = swipe(box["x"] + right, box["y"] + box["height"] * 0.75, -200)
            check(f"touch: a swipe that starts on {name} scrolls the page", moved > 100, f"{moved:.0f} px")
            check(f"touch: and a swipe on {name} leaves the cut alone", one_depth(page) == 600, str(one_depth(page)))
        box = show(beds)
        page.touchscreen.tap(box["x"] + 17, box["y"] + box["height"] * 0.75)
        page.wait_for_timeout(500)
        check("touch: a tap on the rock column moves the cut there, on both handles", one_depth(page) == 1500, str(one_depth(page)))
        # On the way the words above the drawing change their height and the browser scrolls to make up for it. The drawing must
        # stand still on the glass and the handle must stay under the finger, with no jump of the cut.
        for name, handle, drawing, way in (("the rock column's handle", ON_COLUMN, ".ruler", range(-4, -61, -4)), ("the map's handle", ON_MAP, ".stand", range(2, 17, 2))):
            set_depth(page, 600)
            show(handle)
            (x, y), top = middle(page, handle), page.locator(drawing).bounding_box()["y"]
            depths, off, shift = [600], 0, 0
            finger.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
            for by in way:
                finger.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x, "y": y + by}]})
                page.wait_for_timeout(120)
                depths.append(depth_of(page, handle))
                off = max(off, abs(middle(page, handle)[1] - y - by))
                shift = max(shift, abs(page.locator(drawing).bounding_box()["y"] - top))
            finger.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
            page.wait_for_timeout(600)
            check(f"touch: {name} follows the finger all the way, with no jump back", depths == sorted(depths, reverse=way.step < 0) and len(set(depths)) == len(depths) and off <= 3, f"{off:.0f} px off at most, {depths}")
            check(f"touch: and the page does not scroll under {name}", shift <= 1, f"moved {shift:.0f} px")
            check(f"touch: both handles then say the depth {name} was left at", one_depth(page) == depths[-1], f"{one_depth(page)}, left at {depths[-1]}")
    finally:
        ctx.close()
        b.page = desk


def main():
    parser = argparse.ArgumentParser(description="The statewide Drawdown screen in version 1.2.")
    parser.add_argument("--shots", type=Path, help="save screenshots in this folder")
    parser.add_argument("--only", help="run only the parts whose names match, such as 'fits|keys'")
    options = parser.parse_args()
    if options.shots:
        options.shots.mkdir(parents=True, exist_ok=True)
    server = ui_check.serve()
    with sync_playwright() as p:
        b = Browser(p, f"http://127.0.0.1:{server.server_address[1]}/", options.shots)
        for part in (fits, handles, together, keys, lines_up, elsewhere, sources, typed, asked, finder, touch):
            if options.only and not re.search(options.only, part.__name__):
                continue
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
