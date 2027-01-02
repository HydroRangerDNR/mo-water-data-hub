#!/usr/bin/env python3
"""
Browser test of what version 1.2 did to make the drawdown tool quick
(site/drawdown/). It counts work, which is the same on a fast and a slow
machine, and never measures time. Each part below is one function.

  opening    The statewide screen asks for under 2.5 MB. It takes no square of
             the value grid, and no answer map until the reader points at a
             question that needs one. Then that question is answered.
  water      The old question about today's water is gone with its file: an old
             link to it opens the hub's Overview.
  slice      A step of the cut draws the block once and makes no rock pattern
             again. The names on the map still glide to their places, and both
             handles, the heading and Figure 3 end on the same depth.
  steps      A step of a dial on the site screen keeps every neighbor well that
             looks the same and lays the page out a few times at most, not once
             for every size it reads. Many steps in one frame are one answer.
  views      While a dial is stepped the page never runs the engine itself, in
             any of the views, in the flat drawing of a browser without 3D, on a
             chosen day, or where the statewide map leads: the worker sends every
             part of the answer the open view reads.
  towns      A place opened from its address shows the towns near it at once, not
             only after the next step of a dial.
  silent     A worker that stops answering: the old answer fades within a second
             and the line under the sentence says so, then the page answers.
  failing    Answer maps that do not load are asked for once for each click,
             not again and again while the pointer or the keyboard stays there,
             and the next question can still be picked.
  heading    The box of the number in the statewide heading is as wide as the
             number, on both sides of 1,000 feet, where its letters change size.
  exact      After a drag the screen shows the engine's own answer for the
             numbers in the sentence, to the last digit, at the Vernon County
             test well, at Rolla and at Jefferson City.
  hand       Dragging a gold dot one pixel at a time moves the number one way
             only, past a change in how many digits it has, and the line under
             the number is as wide before the drag as after it.
  report     However many layouts the one-page report tries, its map and its
             well are drawn once for each time the sheet is set. So is the map
             of the short report.
  kept       After the site screen, Map and section and the report are closed,
             none of their maps or fields is still in the browser's memory, nor
             is an old number of the statewide heading.

It serves site/ on a free local port and refuses every outside request.

Run from the top folder of the repository:
    python3 tests/ui/test_v12_speed.py [--only views,heading]
Prints PASS or FAIL per check. Exit status 0 means every check passed. Needs
Python Playwright with Chromium.
"""

import argparse
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "scripts"))
import ui_check  # noqa: E402  (the shared server and agreement click)
from playwright.sync_api import sync_playwright  # noqa: E402

APP = "drawdown/index.html"
VERNON = "#/site?lat=38.0191&lon=-94.2937&rate=1000000&days=180&depth=1050"
ROLLA = "#/site?lat=37.975386&lon=-91.7611&rate=1000000&days=180&depth=1121"
JEFFERSON_CITY = "#/site?lat=38.5767&lon=-92.1735&rate=1000000&days=180&depth=1000"
BESIDE_THE_RIVER = JEFFERSON_CITY.replace("depth=1000", "depth=100")          # its report tries the most layouts
MOST_BYTES = 2_500_000

# Runs in the page: counts how often a piece of the one-page report is written. layout = a whole sheet; well and map = its two pictures.
PIECES = r"""
() => { const piece = { layout: '<section class="sheet brief', well: '<svg class="down"', map: 'aria-label="Map of wells within 10 miles' }, was = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML'); window.__pieces = { layout: 0, well: 0, map: 0 };
  Object.defineProperty(Element.prototype, 'innerHTML', { ...was, set(html) { for (const k in piece) if (String(html).includes(piece[k])) window.__pieces[k]++; was.set.call(this, html); } }); }
"""
# Runs in the page: true once the report stands still. Its map is in and nothing is on its way.
REPORT_DONE = "() => Boolean(document.querySelector('#paper .themap img.names')) && !document.querySelector('.report .busy').textContent"

RESULTS = []

# The views of the site screen, and how each is opened. "flat" is what the 3D button gives without WebGL.
VIEWS = ("cut", "3d", "above", "front", "sheet", "flat")
LATE = "Working out the new numbers."

# Put into the engine as it is served: counts its runs on the page. A worker has no document, so its own runs are not counted.
ENGINE_RUNS = "export function assess(input, site) {", " if (typeof document !== 'undefined') window.__runs = (window.__runs ?? 0) + 1;"
# Runs in the page: steps each dial, the next step as soon as the last is answered, and gives { steps, answers, runs }.
STEP_ALL = r"""
async () => {
  const { store } = await import(new URL('js/store.js', document.baseURI).href), { rate_gpd, days, depth_ft } = store.get().scenario, day = store.get().day;
  const steps = [1, 2, 3].flatMap((k) => [{ rate_gpd: rate_gpd - k * 50000 }, { depth_ft: depth_ft - k * 10 }, { checkMile: 1 + k / 4 }, ...(day === null ? [{ days: days - k * 10 }] : [])]); let answers = 0; window.__runs = 0;
  for (const step of steps) {
    const before = store.get().result, answered = new Promise((done) => { const stop = store.subscribe((s) => { if (s.result !== before && s.result) { stop(); done(true); } }); setTimeout(() => { stop(); done(false); }, 15000); });
    if (step.checkMile) store.set({ ...step, checkChosen: true }); else store.change(step);
    if (await answered) answers++; await new Promise((next) => requestAnimationFrame(next));          // the drawing of Map and section comes on the frame after
  }
  return { steps: steps.length, answers, runs: window.__runs };
}
"""
# Runs in the page: turns the days dial faster than the answers come, as a hand does, and reads at every frame how many days the
# screen says its answer is for. Map and section is drawn a frame after its answer, so the answer before counts too.
# Gives { mixed: [days in the words, days of the answers], behind: how many answers came while the hand was already further, end, runs }.
OUTRUN = r"""
async () => {
  const { store } = await import(new URL('js/store.js', document.baseURI).href), frame = () => new Promise((next) => requestAnimationFrame(next)), mixed = []; let behind = 0, two = [store.get().result, store.get().result]; window.__runs = 0;
  const words = () => Number(/after (\d+) days?/i.exec(document.querySelector(store.get().view === 'sheet' ? '.sheet-answer' : '#when').textContent)?.[1]);
  const stop = store.subscribe((s) => { if (s.result === two[1]) return; two = [two[1], s.result]; if (s.scenario.days !== s.result.scenario.days) behind++; });
  for (let k = 0; k < 90; k++) { store.change({ days: 300 - 2 * k }); await frame(); const said = words(), of = two.map((r) => r.scenario.days); if (!of.includes(said)) mixed.push([said, of]); }
  stop(); await new Promise((next) => setTimeout(next, 1500)); return { mixed: mixed.slice(0, 4), behind, end: [words(), store.get().result.scenario.days, store.get().scenario.days], runs: window.__runs };
}
"""
# Runs in the page: the number in the statewide heading. box = the field it is edited in, number = the words themselves.
BOX = "() => { const at = (q) => document.querySelector('.home h1 ' + q).getBoundingClientRect().width, n = document.querySelector('.home h1 .num'); return { value: n.value, box: at('.num'), number: at('.twin'), size: getComputedStyle(n).fontSize }; }"

# Runs in the page before anything else: counts the block's drawings and the rock patterns made.
COUNTERS = r"""
window.__work = { blocks: 0, patterns: 0 };
const count = (owner, name, what) => { const was = owner.prototype[name]; owner.prototype[name] = function (...a) { window.__work[what]++; return was.apply(this, a); }; };
count(CanvasRenderingContext2D, 'putImageData', 'blocks'); count(HTMLCanvasElement, 'toDataURL', 'patterns');
"""
# Runs in the page: how the statewide screen stands.
DEPTHS = r"""
() => ({ handles: [...document.querySelectorAll('.home .pull b')].map((b) => b.textContent), heading: document.querySelector('.home h1 .num').value, seen: document.querySelector('.home h1 .twin').textContent, section: document.querySelector('.plate-sec .pl')?.textContent,
  gliding: document.querySelectorAll('.atlas .names [transform], .atlas .names [opacity]').length, names: document.querySelectorAll('.atlas .names text').length })
"""
# Runs in the page: the answer on the screen beside the engine's own, worked out again from nothing for the same numbers.
ANSWER = r"""
async () => {
  const at = (path) => import(new URL(path, document.baseURI).href), [{ store, getFile }, { loadSite }, { assess }, { leadOf }, { feet }] = await Promise.all(['js/store.js', 'engine/site.js', 'engine/assess.js', 'js/site/lead.js', 'js/lib/format.js'].map(at));
  const { scenario, result, checkMile } = store.get(), site = await loadSite({ lat: scenario.lat, lon: scenario.lon }, { radius_mi: scenario.radius_mi, get: (p) => getFile(p) }), own = assess({ ...scenario, check_mi: checkMile }, site), lead = leadOf(own);
  const number = (id) => +document.getElementById(id).value.replace(/,/g, '');
  return { same: JSON.stringify(own) === JSON.stringify(result), sentence: [number('gpd'), number('days'), number('depth')], asked: [scenario.rate_gpd, scenario.days, scenario.depth_ft],
    shown: document.getElementById('big').textContent, want: lead ? feet(lead.best) : null, led: Boolean(lead) };
}
"""


def check(name, ok, more=""):
    RESULTS.append((name, bool(ok)))
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok or not more else f"  ({more})"), flush=True)


class Browser:
    """One browser window that has agreed to the first-visit box. It notes errors, outside requests and every file asked for."""

    def __init__(self, playwright, base):
        self.base, self.errors, self.asked = base, [], []
        self.browser = playwright.chromium.launch()
        self.ctx = self.browser.new_context(viewport={"width": 1440, "height": 900})
        self.ctx.route(lambda url: not url.startswith((base, "data:", "blob:")), lambda route: (self.errors.append("outside: " + route.request.url[:80]), route.abort()))
        self.ctx.add_init_script(COUNTERS)
        self.page = self.ctx.new_page()
        self.page.on("pageerror", lambda e: self.errors.append(f"page error: {e}"))
        self.page.on("console", lambda m: self.errors.append(f"console: {m.text[:200]}") if m.type == "error" and "Failed to load resource" not in m.text else None)
        self.page.on("request", lambda r: self.asked.append(r.url.replace(base, "").split("#")[0].split("?")[0]))
        self.page.on("response", lambda r: self.errors.append(f"HTTP {r.status} {r.url.replace(base, '')}") if r.status >= 400 and not any(p in r.url for p in ui_check.LOCAL_ONLY) else None)
        self.page.goto(base + "drawdown/methods.html")
        self.page.wait_for_timeout(300)
        ui_check.accept_agreement(self.page)

    def open(self, address, ready):
        self.page.goto("about:blank")
        self.asked.clear()
        self.page.goto(self.base + APP + address)
        self.page.wait_for_selector(ready, timeout=120000, state="attached")
        self.page.wait_for_timeout(1500)
        return self.page

    def work(self):
        """What was counted since the last call."""
        return self.page.evaluate("() => { const was = window.__work; window.__work = { blocks: 0, patterns: 0 }; return was; }")


def size_of(asked):
    """Bytes of the files behind a list of addresses, each counted once."""
    files = {a: REPO / "site" / a for a in asked}
    return sum(f.stat().st_size for f in files.values() if f.is_file())


def opening(b):
    page = b.open("#/", ".home[data-ready]")
    page.wait_for_selector(".plate-sec", timeout=60000)
    page.wait_for_timeout(1500)
    took = size_of(b.asked)
    check("the statewide screen asks for under 2.5 MB", 0 < took < MOST_BYTES, f"{took / 1e6:.2f} MB")
    squares = [a for a in b.asked if a.startswith("drawdown/data/grid/") and not a.endswith("index.json")]
    check("and for no square of the value grid", not squares, ", ".join(squares[:3]))
    maps = [a for a in b.asked if a.startswith("drawdown/data/lens/") and "layers" not in a and not a.endswith("index.json")]
    check("and for no answer map before one is needed", not maps, ", ".join(maps[:3]))
    check("no file is asked for twice", len(b.asked) == len(set(b.asked)), str([a for a in set(b.asked) if b.asked.count(a) > 1][:3]))
    page.hover(".next [data-ask=well]")
    page.wait_for_timeout(1500)
    maps = [a for a in b.asked if a.startswith("drawdown/data/lens/") and "layers" not in a and not a.endswith("index.json")]
    check("pointing at a question loads its answer maps", len(maps) == 10, f"{len(maps)} files")
    page.click(".next [data-ask=well]")
    page.wait_for_function("() => /One well can make a million gallons a day in/.test(document.querySelector('.home .answer').textContent)", timeout=30000)
    check("and a click answers it", page.locator(".home .legend li").count() >= 3, page.inner_text(".home .answer"))


def water(b):
    page = b.open("#/", ".home[data-ready]")
    check("the file of the old water question is gone, and nothing asks for it", not (REPO / "site/drawdown/data/conditions.json").exists() and not [a for a in b.asked if "conditions" in a])
    page.goto("about:blank")
    page.goto(b.base + APP + "#/?ask=water")
    page.wait_for_function("() => location.pathname.endsWith('/index.html') && !location.pathname.includes('drawdown') && location.hash.startsWith('#/overview')", timeout=30000)
    check("an old link to it opens the hub's Overview", "#/overview" in page.url, page.url)


def slice_(b):
    page = b.open("#/?ask=rock&depth=600", ".home[data-ready]")
    page.wait_for_selector(".plate-sec .pl", timeout=60000)
    page.wait_for_timeout(1000)
    page.focus(".stand .pull")
    for key in ["PageDown"] * 8 + ["PageUp"] * 8:                 # every rock on the way is drawn once in the key beside the map
        page.keyboard.press(key)
        page.wait_for_timeout(150)
    page.wait_for_timeout(600)
    b.work()
    glided = 0
    for _ in range(8):
        page.keyboard.press("PageDown")
        glided = max(glided, page.evaluate("() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(document.querySelectorAll('.atlas .names [transform], .atlas .names [opacity]').length))))"))
        page.wait_for_timeout(500)
    work, now = b.work(), page.evaluate(DEPTHS)
    # One drawing for the press, and one for letting the key go, which draws the picture at its full fineness.
    check("a step of the cut draws the block once, and once more when the key is let go", 8 <= work["blocks"] <= 16, f"{work['blocks']} drawings in 8 steps")
    check("and makes no rock pattern again", work["patterns"] == 0, f"{work['patterns']} patterns")
    check("the names on the map still glide", glided > 0)
    check("and come to rest", now["gliding"] == 0 and now["names"] > 3, str(now))
    check("both handles, the heading and Figure 3 end on one depth", now["handles"] == ["1,400 ft"] * 2 and now["heading"] == now["seen"] == "1,400" and now["section"] == "1,400 feet below the land", str(now))


def steps(b):
    page = b.open(ROLLA, ".deeper .deep")
    page.wait_for_timeout(3000)
    page.evaluate("() => { window.__wells = [...document.querySelectorAll('svg.block .nb')]; window.__words = document.querySelector('svg.block .g-water path'); window.__answers = 0; }")
    page.evaluate("""async () => { const { store } = await import(new URL('js/store.js', document.baseURI).href); let last = store.get().result; store.subscribe((s) => { if (s.result !== last) { last = s.result; window.__answers++; } });
      for (let k = 1; k <= 12; k++) store.change({ rate_gpd: 1000000 - k * 10000 }); }""")
    page.wait_for_timeout(1200)
    after = page.evaluate("() => ({ answers: window.__answers, same: window.__wells.filter((g) => g.isConnected).length, all: window.__wells.length, moved: !window.__words.isConnected })")
    check("twelve changes in one frame are one answer, the latest", after["answers"] == 1 and page.input_value("#gpd") == "880,000", f"{after['answers']} answers, {page.input_value('#gpd')}")
    check("the cone is drawn again", after["moved"])
    check("and every neighbor well is kept, not built again", after["all"] > 300 and after["same"] == after["all"], f"{after['same']} of {after['all']}")
    red = page.evaluate("""async () => { const { store } = await import(new URL('js/store.js', document.baseURI).href), { result } = store.get(), over = new Set(result.neighbors.filter((n) => n.drop && n.drop.p50 > result.scenario.limit_ft).map((n) => n.id));
      const wrong = [...document.querySelectorAll('svg.block .nb')].filter((g) => (g.lastElementChild.getAttribute('fill') === '#A3271B') !== over.has(g.dataset.id)).length; return { over: over.size, wrong }; }""")
    check("and the wells past the reader's number are the red ones", red["over"] > 0 and red["wrong"] == 0, str(red))
    # The browser's own count of page layouts over ten steps, faster than the figures below the drawing are drawn again.
    cdp = b.ctx.new_cdp_session(page)
    cdp.send("Performance.enable")
    layouts = lambda: next(m["value"] for m in cdp.send("Performance.getMetrics")["metrics"] if m["name"] == "LayoutCount")
    page.focus("#gpd")
    page.keyboard.press("ArrowUp")
    page.wait_for_timeout(2500)
    before = layouts()
    for _ in range(10):
        page.keyboard.press("ArrowDown")
        page.wait_for_timeout(90)
    check("a step lays the page out a few times at most", layouts() - before <= 70, f"{(layouts() - before) / 10:.1f} layouts a step")


def counted(route):
    """Serves engine/assess.js with a counter of its runs on the page."""
    answer = route.fetch()
    start, count = ENGINE_RUNS
    text = answer.text()
    if text.count(start) != 1:
        raise AssertionError("engine/assess.js does not begin assess() the way this test knows")
    route.fulfill(response=answer, body=text.replace(start, start + count))


def views(b):
    engine = "**/engine/assess.js"
    b.ctx.route(engine, counted)
    typed = ROLLA + "&t=2000&s=0.0003"          # the reader's own rock values: no county row leads, so the page reads other parts
    for place, address, which in (("Rolla", ROLLA, VIEWS), ("Rolla, by the statewide map", typed, ("cut", "sheet")), ("Rolla on day 90", ROLLA + "&day=90", ("cut", "sheet"))):
        page = b.open(address, ".deeper .deep")
        page.wait_for_timeout(2000)
        for view in which:
            if view == "flat":
                page.evaluate("() => { document.querySelector('[data-view=cut]').click(); const was = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...more) { return /webgl/.test(kind) ? null : was.call(this, kind, ...more); }; }")
            page.click(f".views [data-view='{'3d' if view == 'flat' else view}']")
            page.wait_for_selector({"3d": "#model canvas", "flat": "#model.is-flat canvas", "sheet": ".sheet-ink text", "above": "#above svg *"}.get(view, "#world svg *"), timeout=60000, state="attached")
            page.wait_for_timeout(1500)
            did = page.evaluate(STEP_ALL)
            check(f"{place}, {view}: every step of a dial is answered and the page never runs the engine", did["answers"] == did["steps"] and did["runs"] == 0, str(did))
            if which == VIEWS and view in ("cut", "sheet"):
                raced = page.evaluate(OUTRUN)
                check(f"{place}, {view}: an answer that comes behind the hand is shown with its own days, without the engine on the page", raced["behind"] > 3 and not raced["mixed"] and raced["end"] == [122, 122, 122] and raced["runs"] == 0, str(raced))
        # With the hand at rest the time player works out the days between the engine's own, 22 of them, where the statewide map leads.
        page.wait_for_timeout(4000)
        runs = page.evaluate("window.__runs")
        check(f"{place}: nor once the hand rests", runs == 0, f"{runs} runs")
    b.ctx.unroute(engine, counted)


def towns(b):
    page = b.open(ROLLA + "&view=above", ".deeper .deep")
    names = page.evaluate("[...document.querySelectorAll('#above svg text')].map((t) => t.textContent)")
    check("opened from its address, the land from above names the town beside the well", "Rolla" in names, str(names[:12]))


def silent(b):
    worker = "**/js/answer-worker.js"
    b.ctx.route(worker, lambda route: route.fulfill(content_type="text/javascript", body="onmessage = ({ data }) => { if (data.open) postMessage({ ready: data.name }); };"))
    page = b.open(ROLLA, ".deeper .deep")
    page.wait_for_timeout(1000)
    state = "() => ({ late: document.querySelector('.site').classList.contains('is-late'), faded: +getComputedStyle(document.querySelector('.result')).opacity, under: document.getElementById('under').textContent, amount: document.getElementById('gpd').value, drop: document.getElementById('big').textContent })"
    before = page.evaluate(state)
    page.focus("#gpd")
    for _ in range(3):
        page.keyboard.press("ArrowDown")
    try:
        page.wait_for_function("() => document.querySelector('.site').classList.contains('is-late')", timeout=3000)
        page.wait_for_timeout(400)                                # the fade itself
    except Exception:  # noqa: BLE001 (the check below says it)
        pass
    now = page.evaluate(state)
    check("no answer comes: the old one fades and the words say so", not before["late"] and now["late"] and now["faded"] < 0.5 and now["under"].startswith(LATE) and now["drop"] == before["drop"], str(now))
    page.wait_for_function("() => !document.querySelector('.site').classList.contains('is-late')", timeout=15000)
    page.wait_for_timeout(600)
    now, answer = page.evaluate(state), page.evaluate(ANSWER)
    check("then the page answers, and the mark is gone", now["faded"] > 0.99 and LATE not in now["under"] and answer["same"] and answer["shown"] == answer["want"] and now["amount"] == "850,000", str(now))
    b.ctx.unroute(worker)


def failing(b):
    asked, down = [], [True]

    def maps(route):
        if "layers" in route.request.url or route.request.url.endswith("index.json"):
            return route.continue_()
        asked.append(route.request.url)
        return route.fulfill(status=503, body="busy") if down[0] else route.continue_()
    noted = len(b.errors)
    b.ctx.route("**/data/lens/*", maps)
    page = b.open("#/", ".home[data-ready]")
    page.evaluate("() => { window.__lists = 0; new MutationObserver((all) => { window.__lists += all.filter((m) => m.addedNodes.length).length; }).observe(document.querySelector('.next'), { childList: true }); }")
    page.click(".next [data-ask=well]")                           # the pointer stays where it clicked, over the question that took this one's place
    page.wait_for_function("() => /did not load/.test(document.querySelector('.home .answer').textContent)", timeout=30000)
    page.wait_for_timeout(2500)
    lists = page.evaluate("window.__lists")
    # Ten maps, and for each the packed file, then the plain one. Pointing at the question and picking it can be two tries.
    check("answer maps that do not load are not asked for again while the pointer rests", 0 < len(asked) <= 40, f"{len(asked)} requests")
    check("and the questions under it are not built again", lists == 1, f"built {lists} times")
    was = len(asked)
    page.mouse.move(700, 5)
    page.focus(".next [data-ask=evidence]")
    page.wait_for_timeout(1500)
    check("nor when the keyboard comes to a question, which keeps the keyboard", len(asked) == was and page.evaluate("document.activeElement.dataset.ask") == "evidence", f"{len(asked) - was} more requests")
    down[0] = False
    page.keyboard.press("Enter")
    page.wait_for_function("() => /The evidence is strong or good in/.test(document.querySelector('.home .answer').textContent)", timeout=30000)
    check("picking a question tries again, and answers it once the files are back", page.locator(".home .legend li").count() >= 5)
    b.ctx.unroute("**/data/lens/*")
    b.errors[noted:] = [e for e in b.errors[noted:] if "HTTP 503" not in e and "Could not load" not in e]          # the failures planted here


def heading(b):
    for width, height in ((1440, 900), (1280, 800), (390, 800)):
        b.page.set_viewport_size({"width": width, "height": height})
        page = b.open("#/?ask=rock&depth=1050", ".home[data-ready]")
        page.focus(".home h1 .num")
        seen = [page.evaluate(BOX)]
        for key in ("ArrowDown", "ArrowDown", "ArrowUp"):
            page.keyboard.press(key)
            page.wait_for_timeout(500)
            seen.append(page.evaluate(BOX))
        check(f"at {width} px the number's box is as wide as the number at 1,050, 1,000, 950 and 1,000 feet", [s["value"] for s in seen] == ["1,050", "1,000", "950", "1,000"] and all(0 <= s["box"] - s["number"] <= 4 for s in seen), str([(s["value"], round(s["box"]), round(s["number"]), s["size"]) for s in seen]))
    b.page.set_viewport_size({"width": 1440, "height": 900})


def drag(page, selector, by, step):
    """Drags a dial's gold dot `by` pixels, `step` at a time, and gives the value at every pixel. field = the number above it."""
    field = selector.split(" ")[0] + " .num"
    dot = page.evaluate("""(s) => { const t = document.querySelector(s), b = t.getBoundingClientRect(), part = (t.value - t.min) / (t.max - t.min); return [b.x + 8 + part * (b.width - 16), b.y + b.height / 2, b.width]; }""", selector)
    page.mouse.move(dot[0], dot[1])
    page.mouse.down()
    page.wait_for_timeout(100)
    seen = []
    for k in range(0, abs(by) + 1, step):
        page.mouse.move(dot[0] + (k if by > 0 else -k), dot[1])
        page.wait_for_timeout(40)
        seen.append(float(page.input_value(field).replace(",", "")))
    held = page.evaluate("(s) => document.querySelector(s).getBoundingClientRect().width", selector)
    page.mouse.up()
    page.wait_for_timeout(700)
    return seen, dot[2], held


def exact(b):
    for name, address in (("the Vernon County test well", VERNON), ("Rolla", ROLLA), ("Jefferson City", JEFFERSON_CITY)):
        page = b.open(address, ".deeper .deep")
        for selector, by in (("#d-rate .track", -24), ("#d-days .track", 12), ("#d-depth .track", -9)):
            drag(page, selector, by, 3)
        now = page.evaluate(ANSWER)
        check(f"{name}: after three drags the answer is for the numbers in the sentence", now["sentence"] == now["asked"] and now["asked"] != [1000000, 180, 1050], str(now["asked"]))
        check(f"{name}: and it is the engine's own, every number and word of it", now["same"])
        check(f"{name}: and the big number shows it", now["led"] and now["shown"] == now["want"], f"{now['shown']}, engine {now['want']}")


def hand(b):
    page = b.open("#/site?lat=38.5&lon=-92.25&rate=1000000&days=180&depth=980", ".deeper .deep")
    for name, selector, by in (("the amount, left past 1,000,000", "#d-rate .track", -16), ("the depth, right past 1,000 feet", "#d-depth .track", 14), ("the depth, back left", "#d-depth .track", -14)):
        seen, before, held = drag(page, selector, by, 1)
        way = sorted(seen, reverse=by < 0)
        check(f"dragging {name}, one pixel at a time: the number moves one way only", seen == way and len(set(seen)) > 4, str(seen))
        check(f"dragging {name}: the line under it keeps its width while it is held", abs(held - before) < 0.5, f"{before:.1f} px, then {held:.1f}")
    page.keyboard.press("Escape")
    page.fill("#gpd", "1000000")
    page.keyboard.press("Enter")
    page.wait_for_timeout(600)
    line, number = page.evaluate("() => ['.track', '.num'].map((q) => document.querySelector('#d-rate ' + q).getBoundingClientRect().width)")
    check("let go, the line is as wide as the number again", abs(line - number) < 1, f"{line:.1f} px under {number:.1f}")


def report(b):
    page = b.open(BESIDE_THE_RIVER, ".deeper .deep")
    page.evaluate(PIECES)
    page.evaluate("void (location.hash = location.hash.replace('#/site', '#/report'))")
    page.wait_for_function(REPORT_DONE, timeout=120000)
    page.wait_for_timeout(500)
    now = page.evaluate("() => ({ ...window.__pieces, builds: +document.querySelector('[data-builds]').dataset.builds, marks: document.querySelectorAll('#paper .themap .over [data-id]').length, rock: document.querySelectorAll('#paper .core svg.down rect').length })")
    check("the one-page report tries several layouts here", now["layout"] > 3 * now["builds"], str(now))
    check("and draws its map and its well once each time it is set, not for every layout", now["map"] == now["well"] == now["builds"] > 0, str(now))
    check("and the finished sheet has both", now["marks"] > 20 and now["rock"] > 3, str(now))
    page.evaluate("() => { window.__was = { maps: window.__pieces.map, builds: +document.querySelector('[data-builds]').dataset.builds }; document.querySelector('[name=kind][value=short]').click(); }")
    page.wait_for_function("() => Boolean(document.querySelector('#paper[data-kind=short] .themap img.names'))", timeout=120000)
    now = page.evaluate("() => ({ maps: window.__pieces.map - window.__was.maps, builds: +document.querySelector('[data-builds]').dataset.builds - window.__was.builds, marks: document.querySelectorAll('#paper .themap .over [data-id]').length })")
    check("the short report draws its map once each time it is set", now["maps"] == now["builds"] > 0 and now["marks"] > 20, str(now))


def alive(cdp, kind, test):
    """How many objects of a kind are still in memory and pass a test. The browser collects its garbage first."""
    made = cdp.send("Runtime.evaluate", {"expression": f"{kind}.prototype", "objectGroup": "alive"})["result"]["objectId"]
    found = cdp.send("Runtime.queryObjects", {"prototypeObjectId": made, "objectGroup": "alive"})["objects"]["objectId"]
    count = cdp.send("Runtime.callFunctionOn", {"objectId": found, "functionDeclaration": f"function () {{ return this.filter({test}).length; }}", "returnByValue": True})["result"]["value"]
    cdp.send("Runtime.releaseObjectGroup", {"objectGroup": "alive"})
    return count


def dated(route):
    """Serves a map tile the way the public site does: it may be kept for ten minutes. The map software sets a timer for that time."""
    answer = route.fetch()
    route.fulfill(response=answer, headers={**answer.headers, "cache-control": "max-age=600"})


def kept(b):
    tiles = "**/drawdown/basemap/relief/**"
    b.ctx.route(tiles, dated)
    page = b.open("#/", ".home[data-ready]")
    page.reload()                                                 # open() waits for an element, and a page keeps every element a test was given
    until = lambda what: page.wait_for_function("(q) => Boolean(document.querySelector(q))", arg=what, timeout=120000)
    until(".home[data-ready]")
    for _ in range(2):
        page.evaluate("(to) => void (location.hash = to)", BESIDE_THE_RIVER)
        until(".deeper .deep")
        page.wait_for_timeout(1000)
        page.evaluate("document.querySelector('.views [data-view=sheet]').click()")
        until(".sheet[data-map] .sheet-ink text")
        page.wait_for_timeout(1500)
        page.evaluate("document.getElementById('gpd').focus()")
        page.keyboard.type("many")                                # not understood, so a message shows beside the number for nine seconds
        page.keyboard.press("Enter")
        page.evaluate("void (location.hash = location.hash.replace('#/site', '#/report'))")
        page.wait_for_function(REPORT_DONE, timeout=120000)
        page.evaluate("void (location.hash = '#/')")
        until(".home[data-ready]")
    for question in ("well", "rock", "well", "rock"):
        page.evaluate("(q) => document.querySelector(`.next [data-ask=${q}]`).click()", question)
        page.wait_for_timeout(900)
    page.wait_for_timeout(9500)
    cdp = b.ctx.new_cdp_session(page)
    maps, fields = alive(cdp, "maplibregl.Map", "() => true"), alive(cdp, "HTMLInputElement", "(field) => field.matches('.num') && !field.isConnected")
    check("no map of a closed screen or report is still in memory", maps == 0, f"{maps} maps")
    check("and no number field of a closed screen or an earlier question", fields == 0, f"{fields} fields")
    b.ctx.unroute(tiles, dated)


PARTS = (opening, water, slice_, steps, views, towns, silent, failing, heading, exact, hand, report, kept)


def main():
    parser = argparse.ArgumentParser(description="Browser test of the drawdown tool's speed work.")
    parser.add_argument("--only", help="run only these parts, such as views,heading")
    only = parser.parse_args().only
    parts = [part for part in PARTS if not only or part.__name__.rstrip("_") in only.split(",")]
    server = ui_check.serve()
    with sync_playwright() as p:
        b = Browser(p, f"http://127.0.0.1:{server.server_address[1]}/")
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
