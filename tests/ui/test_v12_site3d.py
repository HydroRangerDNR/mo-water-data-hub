#!/usr/bin/env python3
"""
Browser test of two things version 1.2 changed on the drawdown tool's site
screen (site/drawdown/, "This site"). Each part below is one function.

  fits       Every drawing (Cutaway, 3D, From above, Straight on, Map and
             section) is whole on the first screen at 1280x800 and 1440x900,
             under the DRAFT notice, and "Largest amount" stands at its right.
             The same with the strip a visitor from the Site survey gets.
  opening    The drawn cutaway is the view the screen opens on, and three.js is
             asked for only when 3D is opened.
  numbers    The model and the words beside it give the same numbers: the drop
             at the reading distance is the big number, and the drop in each
             neighbor well is the one the list of wells prints, on the last day
             of pumping and on a day of the film. Each well in the cut is as
             deep as its record.
  names      Hovering a public supply well gives its name. Hovering any other
             well gives its kind, distance, depth and drop, the words every other
             view has for it, and never its id. "Next well" and the N key say
             which of the wells it is, then the same words.
  hands      Dragging, the arrow keys and the buttons turn the model; the wheel
             (once the pointer has rested on it), the keys and the buttons zoom;
             Reset view puts it back. A button turns the model the way the same
             drag does. A page scroll that passes over the model scrolls the
             page, and so does the wheel once the whole model is in view and
             there is no further out to go, but not before the wheel has rested.
             A click moves nothing.
  pointing   Pointing at a dot on the cone says what the label beside it says,
             and a click there reads that number. Anywhere else on the model the
             slip gives the number a click there reads. Past 10 miles, where the
             tool works out no drop, it offers none. The slip follows the numbers
             while the mouse rests.
  closing    A view closed while a frame is still to come draws nothing more.
  second     A second pumping well is named in the key, and on the model.
  leaving    Nothing of the 3D view stays behind in the other views: the rock
             list is gone, the table of From above and the controls of Map and
             section are clear, and a click on a distance changes the map.
  address    3D is in the address, so a reload, Back and a sent link open it.
  labels     Every drop written on the cone has a dot at its own spot, and the
             dots lie in order from the well outward. Beside a river, where the
             drop differs by direction, the big number stands on the cone too.
             A small turn leaves the numbers on, and all the way round none is
             written where rock hides its spot.
  loading    While a new place loads, a loading message covers the old drawing
             in every view.
  flat       Without WebGL one plain sentence and a flat drawing of the same
             ground show, and three.js is not asked for.
  memory     After 20 openings and closings every graphics context is given
             back, no canvas is left, and the page's memory has stopped growing.
  phone      At 390 px the model shows, without a sideways scroll.

It serves site/ on a free local port and refuses every outside request.

Run from the top folder of the repository:
    python3 tests/ui/test_v12_site3d.py [--shots DIR]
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

SIZES = [(1280, 800), (1440, 900)]
COLE = "lat=38.60&lon=-92.25"                                                    # just outside Jefferson City
VERNON = "lat=38.0191&lon=-94.2937&depth=1050&rate=1000000&days=180"
TOO_MUCH = "lat=38.03&lon=-94.2&depth=150&rate=20000000"
SPRINGFIELD = "lat=37.2&lon=-93.3"
RIVER = "lat=38.595&lon=-92.15"                                                  # in the Missouri River valley: two valley walls
SURVEY = "&from=survey&back=%23%2Fsurvey%3Flat%3D38.60000%26lon%3D-92.25000"      # "#/survey?lat=38.60000&lon=-92.25000"
VIEWS = {"cut": "#world svg.block", "3d": "#model .m3-stage", "above": "#above svg", "front": "#world svg.block", "sheet": "#map-spot .sheet-draw"}
OPENED = "() => Boolean(document.querySelector('#model')?.measured?.()) && [...document.querySelectorAll('#model .tag')].some((t) => !t.hidden)"
# The words of a well whose record is not public, as plan.js writes them for every view: its kind, how far off it is, its depth and its drop.
PRIVATE = re.compile(r"^(Well \d+ of \d+\. )?((Home|Shared home|High-yield) well|Well), [\d.]+ mi [NSEW]{1,2}\. ([\d,]+ ft deep|depth not on record)\. (Drops [\d.,]+ ft|Drops less than [\d.]+ ft|Not estimated)")
# What the slip says at a spot that can be read: the distance, the drop, and what a click does.
SLIP = re.compile(r"^([\d.]+) mi: (<?[\d.,]+) ft\. Click to read the drop here\.$")
SLIP_RIVER = re.compile(r"^([\d.]+) mi [a-z]+: <?[\d.,]+ ft\. Click to read the drop ([\d.]+) mi along the valley\.$")
RESULTS = []

# Runs in the page: where the drawing, the box at the right and the DRAFT notice are, in pixels of the window.
PLACES = r"""
(drawing) => {
  const box = (q) => { const e = document.querySelector(q), r = e?.getBoundingClientRect(); return e && r.width ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null; };
  return { drawing: box(drawing), largest: box('#limit'), draft: box('#draft'), scrolled: scrollY, wide: document.documentElement.scrollWidth - innerWidth, tall: innerHeight };
}
"""
# Runs in the page: the numbers on the screen, in the result they came from, and in the model.
NUMBERS = r"""
async () => {
  const { store } = await import('./js/store.js'), { feet } = await import('./js/lib/format.js'), { dropsOnDay } = await import('./engine/assess.js');
  const { result, site, day, checkMile } = store.get(), film = day === null ? null : new Map(dropsOnDay(result, site, day).neighbors.map((n) => [n.id, n.p50]));
  const neighbors = Object.fromEntries(result.neighbors.map((n) => [n.id, { depth: n.depth_ft, drop: n.drop ? (film ? film.get(n.id) ?? 0 : n.drop.p50) : null }]));
  return { big: document.querySelector('#big').textContent, key: document.querySelector('#model .tag.key')?.textContent ?? '', mile: checkMile, neighbors, model: document.querySelector('#model').measured(),
    hardest: document.querySelector('#closest').innerText.replace(/\s+/g, ' '), closest: result.closest ? { id: result.closest.id, said: feet(result.closest.drop.p50) } : null };
}
"""
TIP = "() => { const t = document.querySelector('#model .hovertip'); return t && !t.hidden ? t.innerText.replace(/\\s+/g, ' ').trim() : ''; }"
EYE = "() => { const m = document.querySelector('#model').measured(); return [m.turned, m.tilt, m.closeness].map((v) => +v.toFixed(2)); }"
# Runs in the page: which parts of a view have something of the 3D view's rock list over their middle, and whether the list shows.
COVERED = r"""
(parts) => {
  const list = document.querySelector('#column'), under = [...document.querySelectorAll(parts)].filter((e) => e.getBoundingClientRect().width > 0);
  const over = under.filter((e) => { const r = e.getBoundingClientRect(), top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return top && list.contains(top); });
  return { shows: list.getBoundingClientRect().height > 0, looked: under.length, covered: over.map((e) => e.textContent.trim().slice(0, 30)) };
}
"""
# Runs in the page: the words that show on the model, the dots of the drops, and where the pumping well stands on the stage.
LABELS = r"""
() => {
  const model = document.querySelector('#model').measured(), stage = document.querySelector('.m3-view').getBoundingClientRect(), marks = document.querySelector('#model .marks'), pen = marks.getContext('2d'), sharp = marks.width / stage.width;
  const tags = [...document.querySelectorAll('#model .tag')].filter((t) => !t.hidden).map((t) => { const r = t.getBoundingClientRect(); return { text: t.textContent, left: r.left - stage.left, top: r.top - stage.top, right: r.right - stage.left, bottom: r.bottom - stage.top }; });
  const inked = ([x, y]) => pen.getImageData(Math.round(x * sharp), Math.round(y * sharp), 1, 1).data[3] > 200;
  return { tags, drops: model.drops.map((d) => ({ ...d, inked: inked(d.at), tag: tags.find((t) => t.text === d.text) ?? null })), well: model.well_at };
}
"""
# Before any script of the page: a browser without WebGL.
NO_WEBGL = "const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...more) { return /webgl/.test(kind) ? null : get.call(this, kind, ...more); };"
# Before any script of the page: every WebGL context the page makes, held weakly so the list itself keeps nothing alive.
WATCH_WEBGL = "window.contexts = []; const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...more) { const c = get.call(this, kind, ...more); if (c && /webgl/.test(kind)) contexts.push(new WeakRef(c)); return c; };"


def check(name, ok, more=""):
    RESULTS.append((name, bool(ok)))
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok or not more else f"  ({more})"), flush=True)


class Browser:
    """One browser. Each part gets a fresh window that has agreed to the first-visit box; errors and every file asked for are noted."""

    def __init__(self, playwright, base, shots):
        self.base, self.shots, self.errors, self.asked = base, shots, [], []
        self.browser = playwright.chromium.launch()

    def window(self, size=SIZES[1], first=""):
        ctx = self.browser.new_context(viewport={"width": size[0], "height": size[1]})
        ctx.route(lambda url: not url.startswith((self.base, "data:", "blob:")), lambda route: (self.errors.append("outside: " + route.request.url[:80]), route.abort()))
        page = ctx.new_page()
        if first:
            page.add_init_script(first)
        page.on("pageerror", lambda e: self.errors.append(f"page error: {e}"))
        page.on("console", lambda m: self.errors.append(f"console: {m.text[:200]}") if m.type == "error" and "Failed to load resource" not in m.text else None)
        page.on("request", lambda r: self.asked.append(r.url.replace(self.base, "")))
        page.on("response", lambda r: self.errors.append(f"HTTP {r.status} {r.url.replace(self.base, '')}") if r.status >= 400 and not any(p in r.url for p in ui_check.LOCAL_ONLY) else None)
        return page

    def open(self, page, place, drawn="#world svg.block path"):
        """Opens the site screen at a place afresh and waits for its answer and its drawing (the cutaway's, unless the address asks for another)."""
        page.goto("about:blank")
        page.goto(f"{self.base}drawdown/index.html#/site?{place}")
        page.wait_for_timeout(300)
        ui_check.accept_agreement(page)
        page.wait_for_function("(drawn) => (document.querySelector('#big')?.textContent || document.querySelector('.site.refused')) && document.querySelector(drawn)", arg=drawn, timeout=90000)
        page.wait_for_timeout(600)
        return page

    def shot(self, page, name):
        if self.shots:
            page.screenshot(path=str(self.shots / f"{name}.png"))


def open_3d(page):
    page.click("[data-view='3d']")
    page.wait_for_function(OPENED, timeout=60000)
    page.wait_for_timeout(700)


def settled(page):
    """Waits until the model has stopped moving, and gives how it is turned, tilted and zoomed."""
    before = None
    for _ in range(40):
        now = page.evaluate(EYE)
        if now == before:
            return now
        before = now
        page.wait_for_timeout(250)
    return before


def whole_on_screen(page, view, where):
    """The drawing of a view, top to bottom, in the window with the page unscrolled; the DRAFT notice above it; the box at its right."""
    at = page.evaluate(PLACES, VIEWS[view])
    d, box, draft = at["drawing"], at["largest"], at["draft"]
    check(f"{where}: the whole drawing is on the first screen", d and at["scrolled"] == 0 and d["top"] >= 0 and d["bottom"] <= at["tall"] and d["bottom"] - d["top"] > 300, str(at))
    check(f"{where}: the DRAFT notice shows above it", draft and draft["top"] >= 0 and d and draft["bottom"] <= d["top"], str(draft))
    # The cutaway's own drawing reaches under the box with its rock names; the box ends above them.
    beside = d and box and box["top"] <= d["top"] + 2 and box["right"] > at["tall"] and (box["left"] >= d["right"] or view in ("cut", "front") and box["left"] > d["left"] + 0.6 * (d["right"] - d["left"]))
    check(f"{where}: Largest amount is at the right of it, from its top", beside, str(at))
    check(f"{where}: no sideways scroll", at["wide"] <= 0, str(at["wide"]))


def fits(b):
    for size in SIZES:
        page = b.window(size)
        for place, name in ((COLE, "Cole County"), (VERNON, "Vernon County")):
            b.open(page, place)
            for view in VIEWS:
                if view == "3d":
                    open_3d(page)
                else:
                    page.click(f"[data-view='{view}']")
                    page.wait_for_selector(VIEWS[view])
                page.wait_for_timeout(900)
                whole_on_screen(page, view, f"{name}, {view} at {size[0]}x{size[1]}")
                b.shot(page, f"{name.split()[0].lower()}_{view}_{size[0]}x{size[1]}")
        page.context.close()
    page = b.open(b.window(SIZES[0]), COLE + SURVEY)
    page.wait_for_selector("#arrive:not([hidden])")
    for view in ("cut", "above", "sheet"):
        page.click(f"[data-view='{view}']")
        page.wait_for_timeout(900)
        whole_on_screen(page, view, f"from the survey, {view} at {SIZES[0][0]}x{SIZES[0][1]}")
    # An amount one well cannot make: the box at the right is empty, and the drawings keep clear of its place all the same.
    b.open(page, TOO_MUCH)
    open_3d(page)
    at, names = page.evaluate(PLACES, VIEWS["3d"]), page.locator("#column").bounding_box()
    check("an amount one well cannot make: the 3D model is whole on the first screen, clear of the rock names", "refused" in page.get_attribute(".site", "class") and at["drawing"]["bottom"] <= at["tall"] and names["x"] >= at["drawing"]["right"], f"{at}, names {names}")
    page.click("[data-view='sheet']")
    page.wait_for_timeout(900)
    at = page.evaluate(PLACES, VIEWS["sheet"])
    check("an amount one well cannot make: the map and section are whole on the first screen", at["drawing"]["bottom"] <= at["tall"], str(at))
    page.context.close()


def same_numbers(page, where):
    """The model's numbers against the screen's: the big number, every neighbor's drop and every well's depth."""
    n = page.evaluate(NUMBERS)
    model, tubes = n["model"], [w for w in n["model"]["wells"] if w["tube"]]
    check(f"{where}: the drop written on the cone is the big number", n["key"] == f"{n['mile']:g} mi: {n['big']} ft", f"{n['key']} against {n['big']}")
    off = [c for c in model["cone"] if abs(c["drawn_ft"] - c["said_ft"]) > max(0.02, 0.01 * c["said_ft"])]
    check(f"{where}: the cone is as deep there as its number says", model["cone"] and not off, str(off))
    wrong = [w for w in model["wells"] if w["drop_ft"] is not None and abs(w["drop_ft"] - n["neighbors"][w["id"]]["drop"]) > 1e-9]
    check(f"{where}: each neighbor's drop is the number the list of wells has", not wrong, str(wrong[:3]))
    drawn = [w for w in tubes if w["drop_ft"] is not None and w["drop_ft"] >= max(0.05, w["least_ft"]) and w["lost_ft"] < 0.95 * (w["depth_ft"] or 0) and abs(w["lost_ft"] - w["drop_ft"]) > 0.01 * w["drop_ft"] + 0.01]
    # A well with less water than the drop is drawn empty, so only its own water is shown as taken.
    check(f"{where}: and it is drawn at that size", all(w["lost_ft"] < w["drop_ft"] for w in drawn), str(drawn[:3]))
    deep = [w for w in tubes if not w["below"] and abs(w["tube_ft"] - n["neighbors"][w["id"]]["depth"]) > 1]
    check(f"{where}: the wells in the cut are as deep as their records", tubes and not deep, f"{len(tubes)} wells, {deep[:3]}")
    return n


def opening_and_numbers(b):
    page, before = b.window(), len(b.asked)
    b.open(page, COLE)
    check("the site screen opens on the drawn cutaway", page.get_attribute("[data-view='cut']", "aria-pressed") == "true" and page.is_visible("#world svg.block") and page.is_hidden("#model"))
    asked = lambda: [u for u in b.asked[before:] if re.search(r"three\.min\.js|block-3d\.js", u)]  # noqa: E731
    page.evaluate("document.querySelector('#film').scrollIntoView()")
    page.wait_for_timeout(1500)
    check("three.js is not asked for before 3D is opened", not asked(), str(asked()))
    page.evaluate("scrollTo(0, 0)")
    open_3d(page)
    check("opening 3D asks for it", any("three.min.js" in u for u in asked()), str(asked()))
    n = same_numbers(page, "Cole County")
    check("Cole County: nearby wells stand in the cut", sum(w["tube"] for w in n["model"]["wells"]) >= 10, str(len(n["model"]["wells"])))
    check("Cole County: the well is drawn to its depth", abs(n["model"]["bore_ft"] - float(page.input_value("#depth").replace(",", ""))) < 1, str(n["model"]["bore_ft"]))
    check("Cole County: the hardest-hit well in the words and in the model have one number", n["closest"] and f"{n['closest']['said']} ft" in n["hardest"] and n["neighbors"][n["closest"]["id"]]["drop"] is not None, n["hardest"])
    page.evaluate("async () => (await import('./js/store.js')).store.set({ day: 60 })")
    page.wait_for_timeout(2500)
    same_numbers(page, "Cole County, day 60 of the film")
    page.evaluate("async () => (await import('./js/store.js')).store.set({ day: null })")
    page.fill("#gpd", "500,000")
    page.press("#gpd", "Enter")
    page.wait_for_timeout(2500)
    same_numbers(page, "Cole County, 500,000 gallons a day")
    page.evaluate("async () => (await import('./js/store.js')).store.set({ checkMile: 0.25, checkChosen: true })")
    page.wait_for_timeout(2500)
    same_numbers(page, "Cole County, read a quarter mile out")
    b.open(page, VERNON)
    open_3d(page)
    n = same_numbers(page, "Vernon County")
    tags = page.eval_on_selector_all("#model .tag:not([hidden])", "(all) => all.map((t) => t.textContent)")
    check("Vernon County: 3.9 ft at 5 miles, as in the golden case", any(t == "5 mi: 3.9 ft" for t in tags), str(tags))
    # A shallow well in a valley: the ground is built once, not again each time something else changes.
    b.open(page, "lat=38.58&lon=-92.14&depth=80")
    open_3d(page)
    for which in (0, 1):
        page.evaluate("async (i) => { const { store } = await import('./js/store.js'); store.set({ selected: store.get().result.neighbors[i].id }); }", which)
        page.wait_for_timeout(300)
    builds = page.evaluate("() => document.querySelector('#model').measured().builds")
    check("a shallow well beside the Missouri River: picking wells does not build the ground again", builds == 1, f"built {builds} times")
    page.context.close()


def spot_of(page, kind, named):
    """A well of one kind, with or without a public name, that has a depth and a drop and whose pin is clear of others: its record and its place in the window."""
    return page.evaluate("""async ([kind, named]) => {
      const { store } = await import('./js/store.js'), test = (n) => n.kind === kind && Boolean(n.name) === named && n.drop && n.depth_ft, box = document.querySelector('.m3-view').getBoundingClientRect(), wells = document.querySelector('#model').measured().wells.filter((w) => w.at);
      const byId = new Map(store.get().result.neighbors.map((n) => [n.id, n])), far = (w) => Math.min(...wells.filter((q) => q !== w).map((q) => Math.hypot(q.at[0] - w.at[0], q.at[1] - w.at[1])));
      const best = wells.filter((w) => test(byId.get(w.id))).sort((a, b) => far(b) - far(a))[0];
      return best && { id: best.id, name: byId.get(best.id).name, depth: byId.get(best.id).depth_ft, kind: byId.get(best.id).kind, x: box.left + best.at[0], y: box.top + best.at[1] };
    }""", [kind, named])


def names(b):
    page = b.open(b.window(), COLE)
    open_3d(page)
    public = spot_of(page, "public_supply", True)
    page.mouse.move(public["x"], public["y"])
    page.wait_for_timeout(400)
    said = page.evaluate(TIP)
    check("hovering a public supply well gives its name, depth and drop", re.match(re.escape(public["name"]) + rf", Public supply well, [\d.]+ mi [NSEW]{{1,2}}\. {public['depth']:,} ft deep\. Drops ", said), said)
    for kind in ("domestic", "high_yield"):
        private = spot_of(page, kind, False)
        page.mouse.move(private["x"], private["y"])
        page.wait_for_timeout(400)
        said = page.evaluate(TIP)
        check(f"hovering a private well ({kind}) gives its kind, distance, recorded depth and drop, and never its id", PRIVATE.match(said) and f" {private['depth']:,} ft deep. " in said and private["id"] not in said, said)
    b.shot(page, "hover")
    page.mouse.move(5, 500)
    page.wait_for_timeout(300)
    check("the words go when the pointer leaves", page.evaluate(TIP) == "", page.evaluate(TIP))
    said = []
    page.click("#model [data-act=next]")
    page.wait_for_timeout(500)
    said.append(page.evaluate(TIP))
    page.focus(".m3-view")
    for _ in range(6):
        page.keyboard.press("n")
        page.wait_for_timeout(350)
        said.append(page.evaluate(TIP))
    check("Next well and the N key name one well after another, in the same words", all(s and (PRIVATE.match(s) or "public supply well" in s.lower() or "observation well" in s.lower()) for s in said) and len(set(said)) > 3, str(said))
    page.context.close()


def hands(b):
    page = b.open(b.window(), COLE)
    open_3d(page)
    start, box = settled(page), page.locator(".m3-view").bounding_box()
    x, y = box["x"] + box["width"] * 0.4, box["y"] + box["height"] * 0.75
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 120, y - 40, steps=6)
    page.mouse.up()
    turned = settled(page)
    check("dragging turns the model and tilts it", abs(turned[0] - start[0]) > 15 and abs(turned[1] - start[1]) > 4, f"{start} to {turned}")
    page.click("#model [data-act=reset]")
    page.wait_for_timeout(1300)
    check("Reset view puts it back", settled(page) == start, f"{start} against {settled(page)}")
    page.mouse.click(x, y)
    page.wait_for_timeout(600)
    check("a click moves nothing", settled(page) == start, str(settled(page)))

    # Which way a short drag each way moves the model: the button and the key of that name must go the same way.
    drags = {}
    for act, dx, dy, which in (("left", -50, 0, 0), ("right", 50, 0, 0), ("up", 0, -30, 1), ("down", 0, 30, 1)):
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + dx, y + dy, steps=5)
        page.mouse.up()
        now = settled(page)
        drags[act] = (now[which] - start[which] + 540) % 360 - 180
        page.click("#model [data-act=reset]")
        page.wait_for_timeout(1300)
    steps = [("left", "ArrowLeft", 0, drags["left"]), ("right", "ArrowRight", 0, drags["right"]), ("up", "ArrowUp", 1, drags["up"]), ("down", "ArrowDown", 1, drags["down"]), ("in", "+", 2, 1), ("out", "-", 2, -1)]
    for act, key, which, way in steps:
        moved = []
        for by in ("button", "key"):
            page.click("#model [data-act=reset]")
            page.wait_for_timeout(1300)
            if act == "out":
                page.click("#model [data-act=in]")
            before = settled(page)
            if by == "button":
                page.click(f"#model [data-act={act}]")
            else:
                page.focus(".m3-view")
                page.keyboard.press(key)
            now = settled(page)
            moved.append(round(((now[which] - before[which] + 540) % 360 - 180) if which == 0 else now[which] - before[which], 1))
        check(f"the button and the {key} key do the same ({act}){', the way that drag goes' if act in drags else ''}", moved[0] == moved[1] and moved[0] * way > 0, f"{moved}, drag {way:+.1f}")
    page.keyboard.press("0")
    page.wait_for_timeout(1300)
    check("the 0 key resets the view", settled(page) == start, str(settled(page)))

    # The wheel: the page's while the page is being scrolled, the model's once the pointer has rested on it.
    page.evaluate("scrollTo(0, 0)")
    page.mouse.move(5, 400)
    page.wait_for_timeout(200)
    page.mouse.move(x, y)
    page.mouse.wheel(0, 120)
    page.wait_for_timeout(400)
    scrolled = page.evaluate("scrollY")
    check("a page scroll that passes over the model scrolls the page", scrolled > 50 and settled(page)[2] == 1, f"scrolled {scrolled}, {settled(page)}")
    page.evaluate("scrollTo(0, 0)")
    page.mouse.move(5, 400)
    page.mouse.move(x, y)
    page.wait_for_timeout(1100)
    page.mouse.wheel(0, -240)
    page.wait_for_timeout(500)
    near = settled(page)
    check("after the pointer has rested on it, the wheel zooms the model without a click, and the page stays", near[2] > 1.2 and page.evaluate("scrollY") == 0, f"{near}, scrolled {page.evaluate('scrollY')}")
    b.shot(page, "zoomed")
    # One quick turn of the wheel, as four events made in the page at once (a busy machine would space real ones too far apart).
    kept = page.evaluate("""([x, y]) => [1, 2, 3, 4].map(() => !document.querySelector('.m3-view').dispatchEvent(new WheelEvent('wheel', { deltaY: 400, clientX: x, clientY: y, bubbles: true, cancelable: true })))""", [x, y])
    check("zooming out ends at the whole model, and the end of that turn of the wheel does not move the page", settled(page)[2] == 1 and all(kept), f"{settled(page)}, kept from the page {kept}")
    # One long turn, 20 events over two and a half seconds: the model is whole long before the end, and the page still stays.
    page.click("#model [data-act=in]")
    page.click("#model [data-act=in]")
    page.mouse.move(x, y)
    page.wait_for_timeout(900)
    turn = page.evaluate("""async ([x, y]) => {
      const view = document.querySelector('.m3-view'), out = []; let before = performance.now();
      for (let i = 0; i < 20; i++) { const e = new WheelEvent('wheel', { deltaY: 100, clientX: x, clientY: y, bubbles: true, cancelable: true }); out.push({ gap: e.timeStamp - before, kept: !view.dispatchEvent(e) }); before = e.timeStamp; await new Promise((done) => setTimeout(done, 120)); }
      return out;
    }""", [x, y])
    rested = next((i for i, e in enumerate(turn) if i and e["gap"] > 500), len(turn))          # a busy machine can stall the turn itself: only the part before that counts
    check("one long turn of the wheel outward stays with the model to its end", settled(page)[2] == 1 and rested > 12 and all(e["kept"] for e in turn[:rested]), str(turn))
    page.wait_for_timeout(1100)
    for _ in range(3):
        page.mouse.wheel(0, 120)
        page.wait_for_timeout(60)
    page.wait_for_timeout(400)
    down = page.evaluate("scrollY")
    check("with the whole model in view, the wheel turned down after a rest scrolls the page", down > 200 and settled(page)[2] == 1, f"scrolled {down}, {settled(page)}")
    page.mouse.wheel(0, -120)
    page.wait_for_timeout(300)
    check("and turned up again at once it scrolls the page back, without zooming", page.evaluate("scrollY") < down and settled(page)[2] == 1, f"scrolled {page.evaluate('scrollY')}, {settled(page)}")
    page.evaluate("scrollTo(0, 0)")

    facing = page.evaluate("() => document.querySelector('#model').measured().bearing")
    page.click("#turn")
    page.wait_for_timeout(2500)
    check("Turn the cut opens another quarter", page.evaluate("() => document.querySelector('#model').measured().bearing") != facing and "southeast" in page.inner_text("#block-cap"), page.inner_text("#block-cap"))
    page.context.close()


def say_at(page, x, y):
    """Puts the mouse at a spot of the window and gives what the slip says there."""
    page.mouse.move(x, y)
    page.wait_for_timeout(120)
    return page.evaluate(TIP)


def reading(page):
    """The big number and the distance it is read at."""
    return page.evaluate("async () => [document.querySelector('#big').textContent, (await import('./js/store.js')).store.get().checkMile]")


def pointing(b):
    for size in SIZES:
        page, at = b.window(size), f"at {size[0]}x{size[1]}"
        for place, name in ((VERNON, "Vernon County"), (SPRINGFIELD, "Springfield"), (COLE, "Cole County"), (RIVER, "beside the river")):
            b.open(page, place)
            open_3d(page)
            box, drops = page.locator(".m3-view").bounding_box(), page.evaluate("() => document.querySelector('#model').measured().drops")
            said = [(d["text"], say_at(page, box["x"] + d["at"][0], box["y"] + d["at"][1])) for d in drops]
            check(f"{name} {at}: pointing at each dot says what its label says", said and all(tip.startswith(f"{text}. ") for text, tip in said), str(said))
            b.shot(page, f"dot_{name.split()[0].lower()}_{size[0]}x{size[1]}")
            before = reading(page)
            for d in drops:
                page.mouse.click(box["x"] + d["at"][0], box["y"] + d["at"][1])
                page.wait_for_timeout(1200)
                check(f"{name} {at}: a click on the dot '{d['text']}' reads that number", f"{reading(page)[1]:g} mi: {reading(page)[0]} ft" == d["text"] and page.evaluate("async () => (await import('./js/store.js')).store.get().selected") is None, str(reading(page)))
            page.evaluate("async (mi) => (await import('./js/store.js')).store.set({ checkMile: mi })", before[1])
            page.wait_for_timeout(1200)

            # Every 4 percent of the stage: what can be read there. Then a click on some of those spots.
            spots = [(box["x"] + box["width"] * i / 25, box["y"] + box["height"] * j / 25) for i in range(1, 25) for j in range(1, 25)]
            found = [(x, y, say_at(page, x, y)) for x, y in spots] if size == SIZES[0] and name in ("Vernon County", "beside the river") else []
            if name == "Vernon County" and found:
                offers = [(x, y, SLIP.match(tip)) for x, y, tip in found if "Click" in tip]
                check(f"{name} {at}: the slip offers a click only up to 10 miles away", len(offers) > 60 and all(m and 0.1 <= float(m[1]) <= 10 for _, _, m in offers), f"{len(offers)} spots")
                for x, y, m in offers[5 :: len(offers) // 5]:
                    page.mouse.click(x, y)
                    page.wait_for_timeout(1200)
                    check(f"{name} {at}: a click {m[1]} miles out reads what the slip said, {m[2]} ft", reading(page) == [m[2], float(m[1])], f"{m[0]} then {reading(page)}")
                far, now = [(x, y) for x, y, tip in found if tip == "More than 10 miles away. The drop is worked out up to 10 miles."], reading(page)
                check(f"{name} {at}: past 10 miles the slip says so", far, str(len(far)))
                page.mouse.click(*far[0])
                page.wait_for_timeout(900)
                check(f"{name} {at}: and a click there changes nothing", reading(page) == now, f"{now} then {reading(page)}")
            elif found:
                offers = [(x, y, SLIP_RIVER.match(tip)) for x, y, tip in found if "Click" in tip and not tip.startswith(drops[0]["text"])]
                check(f"{name} {at}: off the line of the big number the slip says which way, and what a click reads", len(offers) > 5 and all(m and m[1] == m[2] for _, _, m in offers), str([tip for _, _, tip in found if "Click" in tip][:3]))
                x, y, m = offers[len(offers) // 2]
                page.mouse.click(x, y)
                page.wait_for_timeout(1200)
                check(f"{name} {at}: and the click reads that distance along the valley", reading(page)[1] == float(m[1]), f"{m[0]} then {reading(page)}")
        # The mouse rests on the dot while the amount changes. The cone moves under it, so it may come to rest on another spot: either way the slip gives the new number there.
        b.open(page, VERNON)
        open_3d(page)
        key = page.evaluate("() => document.querySelector('#model').measured().drops.find((d) => d.key)")
        x, y = box["x"] + key["at"][0], box["y"] + key["at"][1]
        say_at(page, x, y)
        page.evaluate("async () => (await import('./js/store.js')).store.change({ rate_gpd: 1100000 })")
        page.wait_for_timeout(2500)
        label, tip = page.inner_text("#model .tag.key"), page.evaluate(TIP)
        spot = SLIP.match(tip)
        page.mouse.click(x, y)
        page.wait_for_timeout(1200)
        check(f"Vernon County {at}: with the mouse at rest on the dot, the slip follows a new amount", label != key["text"] and (tip.startswith(f"{label}. ") or spot and reading(page) == [spot[2], float(spot[1])]), f"{key['text']}, then {label}; {tip}; {reading(page)}")
        page.context.close()


def closing(b):
    page = b.open(b.window(SIZES[0]), COLE)
    before = len(b.errors)
    for first in ("document.querySelector('.m3-view').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))", "document.querySelector('#turn').click()"):
        for _ in range(2):
            open_3d(page)
            page.evaluate(f"() => {{ {first}; document.querySelector(\"[data-view='cut']\").click(); }}")          # a frame is asked for, and the view closes before it comes
            page.wait_for_timeout(700)
    check("closing 3D while a frame is still to come leaves no error", b.errors[before:] == [] and page.is_visible("#world svg.block"), str(b.errors[before:]))
    page.context.close()


def second(b):
    page = b.window(SIZES[0])
    for where in ("38.61,-92.235", "38.59,-92.27", "38.585,-92.24", "38.62,-92.26", "38.60,-92.22", "38.58,-92.21"):
        b.open(page, f"{COLE}&more={where},500000,900")
        open_3d(page)
        tags = page.eval_on_selector_all("#model .tag:not([hidden])", "(all) => all.map((t) => t.textContent)")
        check(f"a second well at {where}: the key and the model name it", "Second well" in page.inner_text("#key") and "Second well" in tags, f"{page.inner_text('#key')}; {tags}")
        b.shot(page, f"second_{where}")
    page.click("[data-view='above']")
    page.wait_for_timeout(700)
    check("and the key of From above names it", "Second well" in page.inner_text("#key"), page.inner_text("#key"))
    b.open(page, COLE)
    open_3d(page)
    check("with one well the key has no second", "Second well" not in page.inner_text("#key"), page.inner_text("#key"))
    page.context.close()


def leaving(b):
    for size in [*SIZES, (390, 844)]:
        page, at = b.window(size), f"at {size[0]}x{size[1]}"
        for place, name in ((COLE, "Cole County"), (VERNON, "Vernon County")):
            b.open(page, place)
            open_3d(page)
            check(f"{name} {at}: the 3D view has its list of rock", page.is_visible("#column li"))
            page.click("[data-view='above']")
            page.wait_for_timeout(700)
            seen = page.evaluate(COVERED, "#above th, #above td")
            check(f"{name} {at}: 3D, then From above: the list is gone and the table is clear", not seen["shows"] and seen["looked"] > 12 and not seen["covered"], str(seen))
            b.shot(page, f"left_{name.split()[0].lower()}_above_{size[0]}x{size[1]}")
            open_3d(page)
            page.click("[data-view='sheet']")
            page.wait_for_selector(".sheet-key .spans label")
            page.wait_for_timeout(1200)
            seen = page.evaluate(COVERED, ".sheet-key label, .sheet-key legend, .sheet-key button")
            check(f"{name} {at}: 3D, then Map and section: the list is gone and no control is covered", not seen["shows"] and seen["looked"] > 8 and not seen["covered"], str(seen))
            # A real click, where the number is: Playwright's own click would wait for whatever covers it to go.
            chosen = ".sheet-key .spans input:checked + span"
            before, other = page.inner_text(chosen), page.locator(".sheet-key .spans input:not(:checked) + span").last
            other.scroll_into_view_if_needed()
            spot, want = other.bounding_box(), other.inner_text()
            page.mouse.click(spot["x"] + spot["width"] / 2, spot["y"] + spot["height"] / 2)
            page.wait_for_timeout(900)
            check(f"{name} {at}: and a click on a distance under Show each way changes the map", page.inner_text(chosen) == want != before, f"{before}, clicked {want}, now {page.inner_text(chosen)}")
            b.shot(page, f"left_{name.split()[0].lower()}_sheet_{size[0]}x{size[1]}")
            if size[0] > 760:
                open_3d(page)
                for view in ("cut", "front"):
                    page.click(f"[data-view='{view}']")
                    page.wait_for_timeout(500)
                    check(f"{name} {at}: 3D, then {view}: the list is gone", page.is_hidden("#column"))
        page.context.close()


def in_3d(page):
    return page.get_attribute("[data-view='3d']", "aria-pressed") == "true" and page.is_visible("#model .m3-stage") and "view=3d" in page.url


def address(b):
    page = b.open(b.window(), COLE)
    open_3d(page)
    page.wait_for_timeout(600)
    check("3D is in the address", "view=3d" in page.url, page.url)
    page.reload()
    page.wait_for_function(OPENED, timeout=90000)
    page.wait_for_timeout(600)
    check("a reload opens 3D again", in_3d(page), page.url)
    page.click(".screens [data-go='home']")
    page.wait_for_function("() => document.body.dataset.screen === 'home'")
    page.wait_for_timeout(600)
    page.go_back()
    page.wait_for_function("() => document.body.dataset.screen === 'site'")
    page.wait_for_function(OPENED, timeout=60000)
    page.wait_for_timeout(600)
    check("Back from Statewide opens 3D again", in_3d(page), page.url)
    b.open(page, VERNON + "&view=3d", drawn="#model .m3-stage")
    page.wait_for_function(OPENED, timeout=60000)
    page.wait_for_timeout(600)
    check("a sent link with view=3d opens 3D", in_3d(page), page.url)
    b.shot(page, "link")
    page.context.close()


def labels(b):
    for size in SIZES:
        page, at = b.window(size), f"at {size[0]}x{size[1]}"
        for place, name in ((COLE, "Cole County"), (VERNON, "Vernon County")):
            b.open(page, place)
            open_3d(page)
            for turn in ("first view", "turned right", "turned right twice", "turned left"):
                if turn != "first view":
                    page.click("#model [data-act=reset]")
                    page.wait_for_timeout(1300)
                    for _ in range(2 if "twice" in turn else 1):
                        page.click(f"#model [data-act={turn.split()[1]}]")
                    settled(page)
                n = page.evaluate(LABELS)
                drops, well = n["drops"], n["well"]
                apart = lambda d: max(d["tag"]["left"] - d["at"][0], d["at"][0] - d["tag"]["right"], d["tag"]["top"] - d["at"][1], d["at"][1] - d["tag"]["bottom"])  # noqa: E731
                loose = [d for d in drops if not d["tag"] or not d["inked"] or not 0 <= apart(d) <= 16]
                written = [t["text"] for t in n["tags"] if re.match(r"^[\d.]+ mi: ", t["text"])]
                sunk = name == "Vernon County" and "twice" in turn          # there rock comes in front of the cone 1 mile out, and that number alone goes
                check(f"{name} {at}, {turn}: each drop on the cone has a dot beside it", len(drops) >= (1 if sunk else 2) and not loose and len(written) == len(drops), f"{loose} of {drops}, written {written}")
                far = [abs(d["at"][0] - well[0]) for d in sorted(drops, key=lambda d: d["mi"])]          # across the stage: nearer the well the cone is also deeper
                check(f"{name} {at}, {turn}: the dots lie in order from the well outward", far == sorted(far), f"{[round(f) for f in far]}")
                said = [t["text"] for t in n["tags"]]
                check(f"{name} {at}, {turn}: the big number, the level before pumping and a distance are on the model", (sunk or f"1 mi: {page.inner_text('#big')} ft" in said) and "Water before pumping" in said and sum(bool(re.match(r"^[\d.]+ mi [a-z]+$", t)) for t in said) >= 1, str(said))
            # All the way round: a number is on the model only where its spot on the cone can be seen.
            page.click("#model [data-act=reset]")
            page.wait_for_timeout(1300)
            round_, step = [], page.evaluate(EYE)[0]
            for _ in range(24):
                page.click("#model [data-act=left]")
                page.wait_for_timeout(350)
                round_.append(page.evaluate("() => { const m = document.querySelector('#model').measured(); return { turned: m.turned, drops: m.drops.map((d) => [d.text, d.seen_on]) }; }"))
            check(f"{name} {at}: all the way round, no number is written where rock hides its spot", abs(page.evaluate(EYE)[0] - step) < 0.01 and all(on in ("water", "cut") for r in round_ for _, on in r["drops"]), str([r for r in round_ if any(on not in ("water", "cut") for _, on in r["drops"])]))
            check(f"{name} {at}: and none is when the cut is turned away", any(not r["drops"] for r in round_), str([len(r["drops"]) for r in round_]))
        b.open(page, RIVER)
        open_3d(page)
        n, big = page.evaluate(LABELS), page.inner_text("#big")
        key = [d for d in n["drops"] if d["text"] == f"1 mi: {big} ft"]
        check(f"beside the river {at}: the big number stands on the cone, at its dot", len(key) == 1 and key[0]["tag"] and key[0]["inked"], f"{big} ft; {[t['text'] for t in n['tags']]}")
        check(f"beside the river {at}: the cone is that deep there", key and abs(key[0]["drawn_ft"] - float(big)) <= 0.02 * float(big), str(key))
        walls = [t for t in n["tags"] if "valley wall" in t["text"]]
        check(f"beside the river {at}: both valley walls are named, clear of the cone", len(walls) == 2 and key and all(t["bottom"] < key[0]["at"][1] - 20 or t["right"] < n["well"][0] - 20 for t in walls), str(walls))
        b.shot(page, f"river_3d_{size[0]}x{size[1]}")
        page.context.close()


def loading(b):
    page = b.window(SIZES[0])
    for view in ("3d", "cut", "above", "sheet"):
        b.open(page, COLE)
        open_3d(page)
        if view != "3d":
            page.click(f"[data-view='{view}']")
        page.wait_for_timeout(900)
        page.wait_for_function("() => !document.querySelector('.yrs-busy')", timeout=60000)          # the question about the years below has its answer
        net = page.context.new_cdp_session(page)
        net.send("Network.enable")
        net.send("Network.emulateNetworkConditions", {"offline": False, "latency": 400, "downloadThroughput": 250000, "uploadThroughput": 100000})
        page.evaluate("async () => { (await import('./js/store.js')).store.openSite(37.2, -93.3); }")
        page.wait_for_timeout(1500)
        now = page.evaluate("""async (drawing) => {
          const { status } = (await import('./js/store.js')).store.get(), box = document.querySelector('#laying').getBoundingClientRect(), old = document.querySelector(drawing).getBoundingClientRect(), list = document.querySelector('#column'), shows = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility === 'visible';
          const on = [[0.5, 0.5], [0.1, 0.1], [0.9, 0.9], [0.1, 0.9], [0.9, 0.1]].map(([a, b]) => document.elementFromPoint(old.left + a * old.width, old.top + b * old.height)).every((e) => e?.closest('#laying'));
          return { status, tall: box.height, words: document.querySelector('#laying p').textContent, covered: on, list: shows(list) };
        }""", VIEWS[view])
        b.shot(page, f"loading_{view}")
        check(f"a new place while {view} shows: a loading message covers the old drawing, and no old rock list is left", now["status"] == "loading" and now["tall"] > 300 and now["covered"] and now["words"].endswith(".") and not now["list"], str(now))
        net.send("Network.emulateNetworkConditions", {"offline": False, "latency": 0, "downloadThroughput": -1, "uploadThroughput": -1})
        page.wait_for_function("() => !document.querySelector('.site').classList.contains('is-loading')", timeout=60000)
        page.wait_for_timeout(1500)
        said = page.inner_text("#model .tags") if view == "3d" else page.inner_text("#block-cap")
        check(f"and when it is in, {view} shows the new place with no loading message over it", page.is_hidden("#laying") and page.is_visible(VIEWS[view]) and "Greene County" in said, said)
    page.context.close()


def flat(b):
    page, before = b.window(SIZES[0], NO_WEBGL), len(b.asked)
    b.open(page, VERNON)
    page.click("[data-view='3d']")
    page.wait_for_selector("#model canvas.flat")
    page.wait_for_timeout(600)
    said = page.inner_text("#model .m3-wait")
    check("without WebGL one plain sentence says so", said == "This browser cannot draw in 3D, so the same ground is shown flat.", said)
    inks = page.evaluate("() => { const c = document.querySelector('#model canvas.flat'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, seen = new Set(); for (let i = 0; i < d.length; i += 4 * 97) if (d[i + 3]) seen.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`); return seen.size; }")
    check("and the flat drawing has the rock in it", inks > 12, f"{inks} colors")
    check("the buttons that turn the model are not shown, and three.js is not asked for", page.is_hidden("#model .m3-tools") and not [u for u in b.asked[before:] if "three.min.js" in u])
    at = page.evaluate(PLACES, "#model canvas.flat")
    check("the flat drawing is whole on the first screen too", at["drawing"]["bottom"] <= at["tall"], str(at))
    b.shot(page, "flat")
    page.click("[data-view='cut']")
    check("and the cutaway is one click away", page.is_visible("#world svg.block") and page.is_hidden("#model"))
    page.context.close()


def memory(b):
    page = b.open(b.window(SIZES[0], WATCH_WEBGL), COLE)
    cdp = page.context.new_cdp_session(page)

    def used():
        page.wait_for_timeout(500)
        for _ in range(2):
            cdp.send("HeapProfiler.collectGarbage")
        return cdp.send("Runtime.getHeapUsage")["usedSize"] / 1e6

    sizes = []
    for i in range(1, 21):
        page.click("[data-view='3d']")
        page.wait_for_function(OPENED, timeout=60000)
        page.click("[data-view='cut']")
        if i in (5, 10, 20):
            sizes.append(round(used(), 1))
    state = page.evaluate("() => ({ made: contexts.length, alive: contexts.map((c) => c.deref()).filter((c) => c && !c.isContextLost()).length, left: document.querySelectorAll('#model canvas').length })")
    check("20 openings and closings: every graphics context is given back", state["made"] >= 20 and state["alive"] == 0, str(state))
    check("20 openings and closings: no canvas is left on the page", state["left"] == 0, str(state))
    check("20 openings and closings: the page's memory has stopped growing", sizes[2] - sizes[0] < 6, f"{sizes} MB after 5, 10 and 20")
    print(f"      memory after 5, 10 and 20 openings: {sizes} MB; {state['made']} contexts made, {state['alive']} alive", flush=True)
    page.context.close()


def phone(b):
    page = b.open(b.window((390, 844)), COLE)
    open_3d(page)
    page.evaluate("document.querySelector('#model').scrollIntoView()")
    page.wait_for_timeout(500)
    at = page.evaluate(PLACES, "#model .m3-stage")
    check("at 390 px the model shows, without a sideways scroll", at["drawing"] and at["drawing"]["right"] <= 390 and at["wide"] <= 0, str(at))
    b.shot(page, "phone")
    page.context.close()


def main():
    parser = argparse.ArgumentParser(description="The site screen's drawings on one screen, and the 3D model.")
    parser.add_argument("--shots", type=Path, help="save screenshots in this folder")
    parser.add_argument("--only", help="run only these parts, such as hands,flat")
    options = parser.parse_args()
    if options.shots:
        options.shots.mkdir(parents=True, exist_ok=True)
    parts = [fits, opening_and_numbers, names, hands, pointing, closing, second, leaving, address, labels, loading, flat, memory, phone]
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
