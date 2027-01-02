#!/usr/bin/env python3
"""
Browser test of zooming the maps with the mouse wheel or a trackpad
(addWheelZoom in site/js/mapview.js). Real wheel events are sent on
Overview, Lakes, Streamflow, Groundwater, Drought and Site survey.

On every one of those tabs:
  1. the wheel zooms the map after the pointer has rested on it, with no
     click, and the page does not scroll;
  2. the place under the pointer stays under it, the zoom comes to rest on a
     quarter level, and it moves through levels in between (a glide);
  3. a page scroll that carries the pointer onto the map keeps scrolling the
     page and leaves the map alone, then the wheel zooms after a rest;
  4. nothing covers the map while the wheel is waking, and no words tell the
     reader to click first;
  5. leaving the map gives the wheel back to the page;
  6. a click gives the wheel to the map at once and does not move the map;
  7. the + and - buttons and keys still work, also in the middle of a zoom.
  8. one long page scroll that began on the map goes on scrolling the page,
     and never zooms the map, when the pointer leaves the map or the map is
     pressed in the middle of it; the next page scroll is the page's too;
  9. a trackpad pinch begun just after the pointer reaches the map zooms the
     map and never magnifies the page.
On the Overview also: trackpad-sized wheel events, the small notches of a
mouse on a Mac, a pinch, a page that was magnified beside the map (pinching
back on the map undoes it), turning past the closest level, the base map's drawings at rest, the pointer on an open card,
a card taller than its map (the wheel scrolls it, and at its end neither the map nor the page moves),
names that stay behind after a zoom (every layer), reduced motion, a window
with no browser bars (as the installed app has), and a phone-sized touch
screen, where also the map's scale stands clear of its credit and a chosen
gage's name stays inside the frame. On Lakes also: which lakes are named on a closer map, and that a
drag leaves the names where they were; and on a small laptop (1366 x 768) no
lake's name is under the map's credit. On Streamflow also: a river's box goes
when its gage is outside the map.
No browser error and no request to another website.

Run from the top folder of the repository:
    python3 tests/ui/test_v12_wheel.py [--shots DIR]
Exit status 0 means every check passed. Needs Python Playwright with Chromium.
"""

import argparse
import functools
import http.server
import re
import socketserver
import sys
import threading
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "scripts"))
import ui_check  # noqa: E402  (the shared agreement click)
from playwright.sync_api import sync_playwright  # noqa: E402

SITE = REPO / "site"
TABS = ["overview", "lakes", "streamflow", "groundwater", "drought", "survey"]
LOAD_MS = 90000    # generous: the test may share a busy machine
REST_MS = 800      # longer than the half second a map waits
CLICK_FIRST = re.compile(r"\bclick\b[^.;]{0,40}\bto zoom|\bzooms?\b[^.;]{0,40}\b(after|once) (you|a) click|mouse wheel", re.I)

RESULTS = []

# Keep every Leaflet map the page makes, so the test can read its zoom.
KEEP_MAPS = """
(() => {
  let leaflet;
  window.__maps = [];
  Object.defineProperty(window, "L", {
    configurable: true,
    get: () => leaflet,
    set: (value) => { leaflet = value; value.Map.addInitHook(function () { window.__maps.push(this); }); },
  });
  window.__map = () => window.__maps.find((m) => m.getContainer().isConnected && m.getContainer().clientWidth > 0);
})();
"""

STATE = """
() => {
  const map = window.__map();
  const box = map.getContainer().getBoundingClientRect();
  return { zoom: map.getZoom(), lat: map.getCenter().lat, lng: map.getCenter().lng, scroll: window.scrollY,
           left: box.left, top: box.top, width: box.width, height: box.height, tall: window.innerHeight };
}
"""

# How much each set of base-map drawings on the map is stretched (1: not at all).
BASE_LEVELS = r"""
() => [...window.__map().getContainer().querySelectorAll(".leaflet-tile-container")]
  .filter((c) => c.querySelector("canvas")).map((c) => Number((c.style.transform.match(/scale\(([\d.]+)\)/) || [0, 1])[1]))
"""


class RangeHandler(http.server.SimpleHTTPRequestHandler):
    """Serves site/, and pieces of a file when asked (the base map needs them)."""

    def log_message(self, *args):
        pass

    def do_GET(self):
        wanted = re.fullmatch(r"bytes=(\d+)-(\d+)", self.headers.get("Range", ""))
        path = Path(self.translate_path(self.path))
        if not wanted or not path.is_file():
            return super().do_GET()
        first, last = int(wanted[1]), min(int(wanted[2]), path.stat().st_size - 1)
        with path.open("rb") as file:
            file.seek(first)
            piece = file.read(last - first + 1)
        self.send_response(206)
        self.send_header("Content-Range", f"bytes {first}-{last}/{path.stat().st_size}")
        self.send_header("Content-Length", str(len(piece)))
        self.end_headers()
        self.wfile.write(piece)
        return None


def serve():
    server = socketserver.ThreadingTCPServer(("127.0.0.1", 0), functools.partial(RangeHandler, directory=str(SITE)))
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def check(name, ok, detail=""):
    RESULTS.append((name, bool(ok)))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok or not detail else "\n    " + str(detail)[:600]), flush=True)


def state(page):
    return page.evaluate(STATE)


def settle(page):
    """Wait until the map has held still for a quarter second and its own zoom is over (until then Leaflet drops the next zoom)."""
    page.evaluate("""() => new Promise((done) => {
      const map = window.__map(); let last = map.getZoom(); let since = performance.now(); const begin = since;
      const look = () => {
        const now = performance.now();
        if (map.getZoom() !== last) { last = map.getZoom(); since = now; }
        if ((now - since > 250 && !map._animatingZoom) || now - begin > 8000) done(); else requestAnimationFrame(look);
      };
      look();
    })""")


def show_map(page):
    """Put the pointer away and the map's middle in the middle of the window."""
    page.mouse.move(2, 2)
    page.evaluate("() => window.__map().getContainer().scrollIntoView({ block: 'center', behavior: 'instant' })")
    page.wait_for_timeout(150)
    return state(page)


def spot(now, x=0.6, y=0.45):
    """A place on the map, inside the window."""
    top, bottom = max(now["top"], 0), min(now["top"] + now["height"], now["tall"])
    return now["left"] + now["width"] * x, top + (bottom - top) * y


def rest_on(page, x, y):
    page.mouse.move(x, y)
    page.wait_for_timeout(REST_MS)


def ground(page, x, y):
    """The place under a point of the window, as [lat, lng]."""
    return page.evaluate("""([x, y]) => { const map = window.__map(); const b = map.getContainer().getBoundingClientRect();
      const c = map.getContainer(); const p = map.containerPointToLatLng([x - b.left - c.clientLeft, y - b.top - c.clientTop]); return [p.lat, p.lng]; }""", [x, y])


def pixels_apart(page, a, b):
    return page.evaluate("([a, b]) => { const m = window.__map(); return m.latLngToContainerPoint(a).distanceTo(m.latLngToContainerPoint(b)); }", [a, b])


def open_tab(page, base, tab):
    page.goto(f"{base}index.html#/{tab}")
    page.wait_for_timeout(300)
    ui_check.accept_agreement(page)
    page.wait_for_function("() => window.__map && window.__map()", timeout=LOAD_MS)
    page.wait_for_function("""() => { const v = document.querySelector("main > .view:not([hidden])");
      return v && !v.querySelector('[aria-busy="true"], .at-head .at-skeleton'); }""", timeout=LOAD_MS)
    page.wait_for_timeout(1200)


def long_scroll(page, x, y, pixels, halfway):
    """One long scroll of the wheel that begins at (x, y), sent as a browser gets it from a trackpad: the browser
    keeps sending it to the place where it began. halfway() is called about half a second in."""
    def hear(message):
        if message.text == "half way":
            halfway()
    page.on("console", hear)   # (a handler may move the pointer while the scroll below goes on)
    page.evaluate("() => { setTimeout(() => console.debug('half way'), 500); }")
    tools = page.context.new_cdp_session(page)
    tools.send("Input.synthesizeScrollGesture", {"x": x, "y": y, "yDistance": -pixels, "speed": 250, "gestureSourceType": "mouse", "preventFling": True})
    tools.detach()
    page.remove_listener("console", hear)
    page.wait_for_timeout(200)


def pinch(page, x, y, factor):
    """One two-finger pinch on a trackpad at a place in the window (factor above 1: fingers apart), sent as the browser
    gets it. Returns how much the page itself is magnified afterwards (1: not at all)."""
    page_scale = page.evaluate("() => window.visualViewport.scale")
    tools = page.context.new_cdp_session(page)
    tools.send("Input.synthesizePinchGesture", {"x": x / page_scale, "y": y / page_scale, "scaleFactor": factor, "relativeSpeed": 800, "gestureSourceType": "mouse"})
    tools.detach()
    settle(page)
    page.wait_for_timeout(REST_MS)
    return round(page.evaluate("() => window.visualViewport.scale"), 2)


def to_top(page):
    """The page at its top, the pointer off the map, and every earlier scroll over."""
    page.mouse.move(2, 2)
    page.evaluate("() => window.scrollTo({ top: 0, behavior: 'instant' })")
    page.wait_for_timeout(REST_MS)
    return state(page)


def test_rest(page, tab, shots):
    now = show_map(page)
    x, y = spot(now)
    # While the wheel is waking, the map itself is on top where the pointer is, and no words about it show.
    page.mouse.move(x, y)
    page.wait_for_timeout(120)
    found = page.evaluate("""([x, y]) => { const c = window.__map().getContainer(); const el = document.elementFromPoint(x, y);
      return { onMap: c.contains(el), words: [...c.parentElement.querySelectorAll("*")].map((e) => e.children.length ? "" : e.textContent).join(" ") }; }""", [x, y])
    check(f"{tab}: nothing covers the map while the wheel is waking", found["onMap"])
    words = page.evaluate("() => document.body.innerText") + " " + found["words"]
    check(f"{tab}: no words say to click before zooming", not CLICK_FIRST.search(words), CLICK_FIRST.search(words))

    page.wait_for_timeout(REST_MS)
    before = state(page)
    under = ground(page, x, y)
    page.evaluate("() => { window.__zooms = []; window.__map().on('zoom', () => window.__zooms.push(window.__map().getZoom())); }")
    page.mouse.wheel(0, -100)
    page.wait_for_timeout(60)
    page.mouse.wheel(0, -100)
    settle(page)
    after = state(page)
    check(f"{tab}: the wheel zooms in after the pointer rests, no click", after["zoom"] > before["zoom"], f"{before['zoom']} to {after['zoom']}")
    check(f"{tab}: two notches are one level", abs(after["zoom"] - before["zoom"] - 1) < 0.01, f"{before['zoom']} to {after['zoom']}")
    check(f"{tab}: the page holds still while the map zooms", after["scroll"] == before["scroll"])
    drift = pixels_apart(page, under, ground(page, x, y))
    check(f"{tab}: the place under the pointer stays there (within 2 px)", drift <= 2, f"{drift:.1f} px")
    check(f"{tab}: at rest on a quarter level", after["zoom"] * 4 % 1 == 0, after["zoom"])
    zooms = page.evaluate("() => window.__zooms")
    between = [z for z in zooms if before["zoom"] < z < after["zoom"]]
    check(f"{tab}: the zoom glides, always the same way", len(between) >= 3 and zooms == sorted(zooms), zooms)
    if shots:
        page.wait_for_timeout(1500)
        page.screenshot(path=str(shots / f"{tab}-in.png"))
    page.mouse.wheel(0, 200)
    settle(page)
    check(f"{tab}: the wheel zooms back out", abs(state(page)["zoom"] - before["zoom"]) < 0.01, f"{state(page)['zoom']}, was {before['zoom']}")


def test_page_scroll(page, tab):
    """Start above the map and scroll until the pointer is well inside it."""
    now = show_map(page)
    x = now["left"] + now["width"] * 0.6
    page.evaluate("() => window.scrollTo({ top: 0, behavior: 'instant' })")
    page.wait_for_timeout(100)
    first = state(page)
    room = page.evaluate("() => document.documentElement.scrollHeight - window.innerHeight")
    # Just above the map if it starts lower in the window, else over it from the start (after a move, no rest).
    page.mouse.move(x, max(5, min(first["top"] - 15, first["tall"] - 60)))
    page.wait_for_timeout(REST_MS)
    asleep_ok, inside = True, 0
    for _ in range(9):
        old = state(page)
        if old["scroll"] >= room - 1 or old["top"] + old["height"] < 80:
            break
        page.mouse.wheel(0, 40)
        page.wait_for_timeout(170)
        new = state(page)
        asleep_ok = asleep_ok and new["zoom"] == first["zoom"] and new["scroll"] > old["scroll"]
        inside += page.evaluate("() => window.__map().getContainer().matches(':hover')")
    check(f"{tab}: a page scroll carried onto the map keeps scrolling the page ({inside} turns on the map)", asleep_ok and inside >= 3,
          f"inside {inside}, from {first}, to {state(page)}")
    page.wait_for_timeout(REST_MS)
    held = state(page)
    page.mouse.wheel(0, -100)
    settle(page)
    after = state(page)
    check(f"{tab}: after the scroll stops for half a second, the wheel zooms the map", after["zoom"] > held["zoom"] and after["scroll"] == held["scroll"], f"{held} {after}")
    page.mouse.wheel(0, 100)
    settle(page)


def test_leave_and_click(page, tab):
    now = show_map(page)
    x, y = spot(now)
    rest_on(page, x, y)
    page.mouse.move(2, y)
    page.wait_for_timeout(60)
    page.mouse.move(x, y)
    before = state(page)
    step = -60 if before["scroll"] > 60 else 60
    page.mouse.wheel(0, step)
    page.wait_for_timeout(200)
    after = state(page)
    check(f"{tab}: leaving the map gives the wheel back to the page", after["zoom"] == before["zoom"] and after["scroll"] != before["scroll"], f"{before} {after}")
    # A click on a clear corner of the map, then the wheel at once.
    now = show_map(page)
    x, y = now["left"] + now["width"] - 60, max(now["top"], 0) + 60
    page.mouse.move(x, y)
    before = state(page)
    page.mouse.down()
    page.mouse.up()
    page.wait_for_timeout(50)
    clicked = state(page)
    check(f"{tab}: a click does not move or zoom the map", (clicked["zoom"], clicked["lat"], clicked["lng"]) == (before["zoom"], before["lat"], before["lng"]))
    page.mouse.wheel(0, -100)
    settle(page)
    after = state(page)
    check(f"{tab}: a click gives the wheel to the map at once", after["zoom"] > before["zoom"] and after["scroll"] == clicked["scroll"], f"{before} {after}")
    page.mouse.wheel(0, 100)
    settle(page)


def test_long_scroll(page, tab):
    """A long page scroll that begins on the map. The browser sends all of it to the map, wherever the pointer goes."""
    page.evaluate("() => { window.__away = 0; window.__map().getContainer().addEventListener('wheel', (e) => { if (!e.currentTarget.matches(':hover')) window.__away += 1; }, { capture: true, passive: true }); }")
    start = to_top(page)
    x = start["left"] + start["width"] * 0.5
    y = (max(start["top"], 0) + min(start["top"] + start["height"], start["tall"])) / 2
    # The pointer leaves the map half way.
    page.mouse.move(x, y)
    page.wait_for_timeout(50)
    long_scroll(page, x, y, 400, lambda: page.mouse.move(2, 300))
    after = state(page)
    away = page.evaluate("() => window.__away")
    check(f"{tab}: a long page scroll goes on when the pointer leaves the map in the middle of it ({away} turns came after it left)",
          after["scroll"] > 300 and after["zoom"] == start["zoom"], f"{start} {after}")
    # The same as the browser sends it late, in case this browser did not.
    page.evaluate("() => window.__map().getContainer().dispatchEvent(new WheelEvent('wheel', { deltaY: 40, bubbles: true }))")
    page.wait_for_timeout(REST_MS)
    page.evaluate("() => { window.addEventListener('wheel', (e) => window.__turns.push(Math.round(e.timeStamp)), { capture: true, passive: true }); }")
    for _ in range(4):
        to_top(page)
        page.mouse.move(x, max(5, start["top"] - 60))
        page.wait_for_timeout(REST_MS)
        page.evaluate("() => { window.__turns = []; }")
        path = []
        for _ in range(5):
            page.mouse.wheel(0, 60)
            page.wait_for_timeout(150)
            path.append((round(state(page)["scroll"]), state(page)["zoom"]))
        gaps = page.evaluate("() => window.__turns.slice(1).map((t, i) => t - window.__turns[i])")
        if max(gaps) < 400:
            break
        # A busy machine sent two turns so far apart that the map woke between them, as it should: once more.
        page.evaluate("([lat, lng, zoom]) => window.__map().setView([lat, lng], zoom, { animate: false })", [start["lat"], start["lng"], start["zoom"]])
    check(f"{tab}: the next page scroll carried onto the map is the page's too", path[-1][0] > 240 and all(z == start["zoom"] for _, z in path), [path, "ms between turns", gaps])
    # The map is pressed half way: the browser has already given this scroll to the page.
    page.evaluate("([lat, lng, zoom]) => window.__map().setView([lat, lng], zoom, { animate: false })", [start["lat"], start["lng"], start["zoom"]])
    start = to_top(page)
    page.mouse.move(x, y)
    page.wait_for_timeout(50)
    press = "() => window.__map().getContainer().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }))"
    long_scroll(page, x, y, 300, lambda: page.evaluate(press))
    after = state(page)
    check(f"{tab}: the map pressed in the middle of a page scroll does not zoom while the page moves", after["scroll"] > 250 and after["zoom"] == start["zoom"], f"{start} {after}")
    page.evaluate("() => window.__map().getContainer().dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: false }))")
    settle(page)
    check(f"{tab}: a turn the page already has never zooms the map", state(page)["zoom"] == start["zoom"], state(page)["zoom"])
    show_map(page)


def test_early_pinch(page, tab):
    """A pinch is never a page scroll, so it is the map's also before the wheel has woken."""
    now = show_map(page)
    x, y = spot(now)
    page.wait_for_timeout(REST_MS)
    page.mouse.move(x, y)
    page.wait_for_timeout(250)
    magnified = pinch(page, x, y, 2)
    after = state(page)
    check(f"{tab}: a pinch just after the pointer reaches the map zooms the map, never the page", magnified == 1 and after["zoom"] > now["zoom"] and after["scroll"] == now["scroll"],
          f"page {magnified} times its size, map {now['zoom']} to {after['zoom']}")
    magnified = pinch(page, x, y, 0.5)
    check(f"{tab}: a pinch back zooms the map out again", magnified == 1 and state(page)["zoom"] < after["zoom"], f"page {magnified}, map {after['zoom']} to {state(page)['zoom']}")
    page.evaluate("([lat, lng, zoom]) => window.__map().setView([lat, lng], zoom, { animate: false })", [now["lat"], now["lng"], now["zoom"]])


def test_magnified_page(page):
    """The page magnified by a pinch beside the map: on the map it is never magnified further, and a pinch back undoes it."""
    now = show_map(page)
    x, y = spot(now)
    beside = pinch(page, 400, 20, 1.6)
    rest_on(page, x, y)
    on_map = page.evaluate("() => window.__map().getContainer().matches(':hover')")
    apart = pinch(page, x, y, 1.5)
    nearer = state(page)["zoom"]
    back = pinch(page, x, y, 0.5)
    held = state(page)["zoom"]
    again = pinch(page, x, y, 0.5)
    check("pinch on a page already magnified: fingers apart zoom the map and leave the page as it is", on_map and beside > 1.3 and apart == beside and nearer > now["zoom"], [on_map, beside, apart, now["zoom"], nearer])
    check("pinch on a page already magnified: fingers together bring the page back first, then zoom the map out", back == 1 and held == nearer and again == 1 and state(page)["zoom"] < held, [back, nearer, held, again, state(page)["zoom"]])


def test_buttons_and_keys(page, tab):
    show_map(page)
    zoom = lambda: state(page)["zoom"]  # noqa: E731
    start = zoom()
    page.evaluate("() => window.__map().getContainer().querySelector('.leaflet-control-zoom-in').click()")
    settle(page)
    one = zoom()
    page.evaluate("() => window.__map().getContainer().querySelector('.leaflet-control-zoom-out').click()")
    settle(page)
    two = zoom()
    page.evaluate("() => window.__map().getContainer().focus({ preventScroll: true })")
    page.keyboard.press("+")
    settle(page)
    three = zoom()
    page.keyboard.press("-")
    settle(page)
    check(f"{tab}: + and - buttons and keys zoom", one > start and two == start and three > start and zoom() == start, [start, one, two, three, zoom()])
    # The + key in the middle of a wheel zoom: the map must end whole and on a step.
    now = state(page)
    rest_on(page, *spot(now))
    page.mouse.wheel(0, -100)
    page.wait_for_timeout(50)
    page.keyboard.press("+")
    settle(page)
    middle = zoom()
    check(f"{tab}: a key pressed during a wheel zoom is added to it", middle > start + 0.5 and middle * 4 % 1 == 0, f"{start} to {middle}")
    page.mouse.wheel(0, 100)
    page.wait_for_timeout(50)
    page.keyboard.press("-")
    settle(page)


def test_trackpad(page, shots):
    now = show_map(page)
    x, y = spot(now)
    rest_on(page, x, y)
    start = state(page)
    # A two-finger swipe: many small events that fade out, 16 ms apart.
    for delta in [2, 6, 12, 18, 22, 22, 20, 17, 14, 11, 9, 7, 5, 4, 3, 2, 2, 1, 1, 1]:
        page.mouse.wheel(0, -delta)
        page.wait_for_timeout(16)
    settle(page)
    swiped = state(page)
    check("trackpad: one swipe zooms by about one level, not to the end", 0.5 <= swiped["zoom"] - start["zoom"] <= 1.75 and swiped["zoom"] * 4 % 1 == 0, f"{start['zoom']} to {swiped['zoom']}")
    page.mouse.wheel(0, 1)
    settle(page)
    check("trackpad: a pixel the other way, as the fingers lift, undoes nothing", state(page)["zoom"] == swiped["zoom"], state(page)["zoom"])
    page.wait_for_timeout(1000)   # sooner, a turn would count as the end of the swipe
    for delta in (-2, 2, 2, -1):
        page.mouse.wheel(0, delta)
        page.wait_for_timeout(800)
    check("trackpad: four light touches, a pixel or two each, leave the map alone", state(page)["zoom"] == swiped["zoom"], state(page)["zoom"])
    # Chrome on a Mac sends 4 pixels for one slow notch of an ordinary mouse.
    for gap in (900, 400):
        levels = [state(page)["zoom"]]
        for delta in (-4.000244140625, 4.000244140625):
            page.wait_for_timeout(1000)
            for _ in range(3):
                page.mouse.wheel(0, delta)
                page.wait_for_timeout(gap)
            settle(page)
            levels.append(state(page)["zoom"])
        check(f"small mouse notches of 4 pixels, {gap} ms apart: each moves the map one step", [round(z - levels[0], 2) for z in levels] == [0, 0.75, 0], levels)
    for _ in range(8):
        page.mouse.wheel(0, -2)
        page.wait_for_timeout(40)
    settle(page)
    check("trackpad: a slow turn of small events adds up to one step", state(page)["zoom"] == swiped["zoom"] + 0.25, state(page)["zoom"])
    # The other way in the middle of a zoom: a pixel changes nothing, a real turn back counts.
    page.wait_for_timeout(1000)
    for delta in (-100, 1, 1):
        page.mouse.wheel(0, delta)
        page.wait_for_timeout(30)
    settle(page)
    check("trackpad: a pixel the other way during a zoom does not cut it short", state(page)["zoom"] == swiped["zoom"] + 0.75, state(page)["zoom"])
    for delta in (-100, 100, 100):
        page.mouse.wheel(0, delta)
        page.wait_for_timeout(30)
    settle(page)
    check("turning back during a zoom turns the map back", state(page)["zoom"] < swiped["zoom"] + 0.75 and state(page)["zoom"] * 4 % 1 == 0, state(page)["zoom"])
    # A pinch arrives as small wheel events with Ctrl held.
    before = state(page)["zoom"]
    page.keyboard.down("Control")
    for _ in range(15):
        page.mouse.wheel(0, 6)
        page.wait_for_timeout(16)
    page.keyboard.up("Control")
    settle(page)
    check("trackpad: a pinch zooms the map", 0.5 <= before - state(page)["zoom"] <= 1.5, f"{before} to {state(page)['zoom']}")
    # Far past the closest level: stops there, page still.
    for _ in range(30):
        page.mouse.wheel(0, -120)
        page.wait_for_timeout(20)
    settle(page)
    end = state(page)
    check("turning on and on stops at the closest level and the page holds still", end["zoom"] == page.evaluate("() => window.__map().getMaxZoom()") and end["scroll"] == start["scroll"], end)
    for _ in range(30):
        page.mouse.wheel(0, 120)
        page.wait_for_timeout(20)
    settle(page)
    end = state(page)
    check("and at the farthest", end["zoom"] == page.evaluate("() => window.__map().getMinZoom()"), end["zoom"])
    levels = []
    for _ in range(40):   # the base map draws itself in the background
        page.wait_for_timeout(500)
        levels = page.evaluate(BASE_LEVELS)
        if levels and all(0.7 < s < 1.42 for s in levels):
            break
    if shots:
        page.screenshot(path=str(shots / "overview-far.png"))
    if (SITE / "basemap/missouri.pmtiles").is_file():
        # At rest only the drawings of the nearest whole level are on the map, none stretched from another.
        check("base map at rest: drawn for this level, never stretched from another", levels and all(0.7 < s < 1.42 for s in levels), levels)
    else:
        print("    note: the base map file is not here, so its drawings were not checked")


OPEN_NAMES = "() => [...document.querySelectorAll('.ov-hover')].filter((e) => getComputedStyle(e).opacity > 0).map((e) => e.textContent.trim())"

# Middles of the symbols that can be clicked: well inside the map, with nothing over them.
CLEAR_GAGES = """
() => {
  const c = window.__map().getContainer(); const box = c.getBoundingClientRect();
  return [...c.querySelectorAll(".ov-symbol")].map((e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, e]; })
    .filter(([x, y, e]) => x > box.x + 300 && x < box.right - 300 && y > box.y + 260 && y < Math.min(box.bottom, innerHeight) - 60 && e.contains(document.elementFromPoint(x, y)))
    .map(([x, y]) => [x, y]);
}
"""
# The name of the gage under a point, or null.
NAME_UNDER = """
([x, y]) => {
  const found = document.elementFromPoint(x, y); const symbol = found && found.closest(".ov-symbol"); let name = null;
  window.__map().eachLayer((l) => { if (symbol && l.getElement && l.getElement() === symbol && l.getTooltip && l.getTooltip()) { const d = document.createElement("div"); d.innerHTML = l.getTooltip().getContent(); name = d.textContent.trim(); } });
  return name;
}
"""


def test_overview_names(page, shots):
    """Zoom in and out over each layer's symbols, take the pointer away, and look for names left on the map."""
    for layer in ["streamflow", "lakes", "groundwater", "drought"]:
        page.locator(f"#ov-show-{layer}").evaluate("(button) => button.click()")
        page.wait_for_function("(id) => window.Hub && document.querySelector(`#ov-show-${id}`).getAttribute('aria-pressed') === 'true'", arg=layer, timeout=LOAD_MS)
        page.wait_for_timeout(1500)
        now = show_map(page)
        left = []
        for x, y in [(0.55, 0.45), (0.4, 0.5), (0.5, 0.6)]:
            rest_on(page, *spot(now, x, y))
            for delta in [-100] * 4 + [100] * 5:
                page.mouse.wheel(0, delta)
                page.wait_for_timeout(100)
            settle(page)
            page.mouse.move(2, 2, steps=4)
            page.wait_for_timeout(700)
            left.append(page.evaluate(OPEN_NAMES))
        check(f"overview, {layer}: no name stays on the map after a zoom once the pointer has left", not any(left), left)
        if shots:
            page.screenshot(path=str(shots / f"overview-names-{layer}.png"))
        page.evaluate("([lat, lng, zoom]) => window.__map().setView([lat, lng], zoom, { animate: false })", [now["lat"], now["lng"], now["zoom"]])
    # Zoomed with the pointer on a gage: the one name open is the one of the symbol under the pointer.
    page.locator("#ov-show-streamflow").evaluate("(button) => button.click()")
    page.wait_for_timeout(1500)
    now = show_map(page)
    wrong, on_symbol = [], 0
    for gage in page.evaluate(CLEAR_GAGES)[::7][:6]:
        rest_on(page, *gage)
        page.mouse.wheel(0, -100)
        page.wait_for_timeout(60)
        page.mouse.wheel(0, -100)
        settle(page)
        page.wait_for_timeout(600)
        under = page.evaluate(NAME_UNDER, gage)
        names = page.evaluate(OPEN_NAMES)
        on_symbol += under is not None
        if names != ([under] if under else []):
            wrong.append({"under the pointer": under, "open": names})
        page.mouse.move(2, 2)
        page.evaluate("([lat, lng, zoom]) => window.__map().setView([lat, lng], zoom, { animate: false })", [now["lat"], now["lng"], now["zoom"]])
        page.wait_for_timeout(200)
    check(f"overview: after a zoom on a gage, the name shown is the one under the pointer ({on_symbol} of 6 still on a symbol)", on_symbol >= 2 and not wrong, wrong)


def test_overview_card(page, shots):
    """The wheel with the pointer on a gage's open card zooms the map, as it does beside the card."""
    page.locator("#ov-show-streamflow").evaluate("(button) => button.click()")
    page.wait_for_timeout(1500)
    show_map(page)
    gage = page.evaluate(CLEAR_GAGES)[0]
    page.mouse.click(*gage)
    page.wait_for_timeout(500)
    card = page.evaluate("() => { const r = document.querySelector('.leaflet-popup-content').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }")
    page.mouse.move(*card, steps=4)
    page.wait_for_timeout(REST_MS)
    before = state(page)
    page.mouse.wheel(0, -100)
    settle(page)
    after = state(page)
    check("overview: with the pointer on an open card the wheel zooms the map, and the page holds still", after["zoom"] == before["zoom"] + 0.5 and after["scroll"] == before["scroll"], f"{before} {after}")
    check("overview: the card stays open", page.locator(".leaflet-popup-content").count() == 1)
    if shots:
        page.screenshot(path=str(shots / "overview-card.png"))

    # The same card with more words than the map is tall: placed again, it scrolls, and so does the wheel over it.
    page.evaluate("""() => { const more = document.createElement("div"); more.style.height = "1200px"; more.textContent = "More words";
      document.querySelector(".leaflet-popup-content").append(more); window.__map().fire("moveend"); }""")
    card = page.evaluate("() => { const r = document.querySelector('.leaflet-popup-content').getBoundingClientRect(); return [r.x + r.width / 2, (Math.max(r.top, 0) + Math.min(r.bottom, innerHeight)) / 2]; }")
    page.mouse.move(2, 2)
    rest_on(page, *card)
    before, read = state(page), "() => { const c = document.querySelector('.leaflet-popup-content'); return [c.scrollTop, c.scrollHeight - c.clientHeight - c.scrollTop]; }"
    page.mouse.wheel(0, 300)
    settle(page)
    after, moved = state(page), page.evaluate(read)
    check("overview: over a card taller than the map the wheel scrolls the card, and the map and the page hold still",
          moved[0] > 200 and (after["zoom"], after["scroll"]) == (before["zoom"], before["scroll"]), f"{moved} {before} {after}")
    page.evaluate("() => { document.querySelector('.leaflet-popup-content').scrollTop = 99999; }")
    page.wait_for_timeout(REST_MS)   # a new turn of the wheel, not the rest of the last one
    page.mouse.wheel(0, 300)
    settle(page)
    after = state(page)
    check("overview: at the card's end the wheel moves neither the page nor the map", page.evaluate(read)[1] < 1 and (after["zoom"], after["scroll"]) == (before["zoom"], before["scroll"]), f"{before} {after}")


# The lakes named on the map, those of them outside the frame, those in the frame with no name, and names whose
# words lie over each other or over one of the map's controls.
LAKE_NAMES = """
() => {
  const map = window.__map(); const c = map.getContainer(); const frame = c.getBoundingClientRect();
  const names = [...c.querySelectorAll(".at-maplabel")].map((e) => ({
    name: e.querySelector(".at-maplabel__name").textContent.trim(),
    boxes: [...e.querySelectorAll(".at-maplabel__name, .at-maplabel__sub")].map((s) => { const r = document.createRange(); r.selectNodeContents(s); return r.getBoundingClientRect(); }) }));
  const controls = [...c.querySelectorAll(".leaflet-control-zoom, .at-scalebar, .leaflet-control-attribution")].filter((e) => e.offsetWidth)
    .map((e) => ({ name: e.className.split(" ")[0], boxes: [e.getBoundingClientRect()] }));
  const over = (p, q) => Math.min(p.right, q.right) - Math.max(p.left, q.left) > 2 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 3;
  const crossed = [];
  names.forEach((a, i) => { for (const b of [...names.slice(i + 1), ...controls]) if (a.boxes.some((p) => b.boxes.some((q) => over(p, q)))) crossed.push(`${a.name} over ${b.name}`); });
  const symbols = [...c.querySelectorAll(".lk-symbol")].filter((e) => { const r = e.getBoundingClientRect(); const x = r.x + r.width / 2; const y = r.y + r.height / 2; return x > frame.left + 2 && x < frame.right - 2 && y > frame.top + 2 && y < frame.bottom - 2; }).length;
  return { names: names.length, symbols, all: c.querySelectorAll(".lk-symbol").length, crossed };
}
"""


def test_lake_names(page, shots):
    """A closer map names the lakes in view, and only those: the others' names used to pile up along its edge."""
    start = show_map(page)
    look = lambda: page.evaluate(LAKE_NAMES)  # noqa: E731
    found = look()
    check("lakes: on the whole state every lake is named", found["names"] == found["symbols"] == found["all"] and not found["crossed"], found)
    for zoom in (8, 9, 10):
        page.evaluate("(zoom) => window.__map().setView([38.0, -93.4], zoom, { animate: false })", zoom)
        page.wait_for_timeout(600)
        found = look()
        check(f"lakes: at level {zoom} the lakes in view are named, and only those ({found['symbols']} of {found['all']})", found["names"] == found["symbols"] < found["all"], found)
        check(f"lakes: at level {zoom} no name lies over another, or over the zoom buttons, the scale bar or the credit", not found["crossed"], found["crossed"])
        if shots:
            page.screenshot(path=str(shots / f"lakes-level-{zoom}.png"))
    # Dragged to other lakes at the same level, the map names those.
    now = state(page)
    x, y = spot(now, 0.5, 0.5)
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x - 300, y + 150, steps=8)
    page.wait_for_timeout(300)   # held still, so the map doesn't run on
    page.mouse.up()
    page.wait_for_timeout(600)
    moved = look()
    check("lakes: a dragged map names the lakes now in view", moved["names"] == moved["symbols"], moved)
    page.evaluate("([lat, lng, zoom]) => window.__map().setView([lat, lng], zoom, { animate: false })", [start["lat"], start["lng"], start["zoom"]])
    page.wait_for_timeout(600)


# Each lake's name: how far it sits from its gauge, and whether all of it is well inside the frame and clear of the controls.
NAME_PLACES = """
() => {
  const c = window.__map().getContainer(); const f = c.getBoundingClientRect(); const places = {};
  const controls = [...c.querySelectorAll(".leaflet-control")].filter((e) => e.offsetWidth).map((e) => e.getBoundingClientRect());
  for (const e of c.querySelectorAll(".at-maplabel")) {
    const b = e.getBoundingClientRect(); const gauge = e.closest(".leaflet-marker-icon").getBoundingClientRect();
    const whole = b.left >= f.left + 8 && b.right <= f.right - 8 && b.top >= f.top + 8 && b.bottom <= f.bottom - 8
      && !controls.some((o) => b.left < o.right + 6 && b.right > o.left - 6 && b.top < o.bottom + 6 && b.bottom > o.top - 6);
    places[e.querySelector(".at-maplabel__name").textContent.trim()] = { x: b.left - gauge.left, y: b.top - gauge.top, whole };
  }
  return places;
}
"""


# Middles of the lakes' gauges that can be clicked, with nothing over them.
CLEAR_LAKES = """
() => [...document.querySelectorAll(".lk-symbol")].map((e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, e]; })
  .filter(([x, y, e]) => y > 0 && y < innerHeight && e.contains(document.elementFromPoint(x, y))).map(([x, y]) => [x, y])
"""


def test_lake_names_stay(page):
    """Letting go of a dragged map, or choosing a lake, leaves the other names where the reader found them."""
    show_map(page)   # the whole state, as the tab opens: the names are closest together there
    jumped = lambda was, then: [n for n in was if was[n]["whole"] and n in then and abs(was[n]["x"] - then[n]["x"]) + abs(was[n]["y"] - then[n]["y"]) > 3]  # noqa: E731
    moved, whole = [], 0
    for dx, dy in [(40, 20), (-90, 30), (60, -70)]:
        x, y = spot(state(page), 0.5, 0.4)
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + dx, y + dy, steps=6)
        page.wait_for_timeout(300)   # held still, so the map doesn't run on
        held = page.evaluate(NAME_PLACES)
        page.mouse.up()
        page.wait_for_timeout(600)
        whole += sum(place["whole"] for place in held.values())
        moved += jumped(held, page.evaluate(NAME_PLACES))
    # (one or two may have to make room for the name of a lake that comes into view)
    check(f"lakes: names stay at their places when a dragged map is let go ({len(moved)} of {whole} moved in three drags)", whole >= 20 and len(moved) <= 2, moved)
    found = page.evaluate(LAKE_NAMES)
    check("lakes: and the lakes in view are all named, none over another or over the controls", found["names"] == found["symbols"] and not found["crossed"], found)
    before = page.evaluate(NAME_PLACES)
    moved, chosen = [], []
    for lake in page.evaluate(CLEAR_LAKES)[:4]:
        page.mouse.click(*lake)
        page.wait_for_timeout(600)
        after = page.evaluate(NAME_PLACES)
        chosen.append(page.locator(".at-maplabel--chosen .at-maplabel__name").inner_text())
        # (the chosen lake's own name makes room for its larger ring, and the one chosen before goes back to its size)
        moved += [n for n in jumped(before, after) if n not in chosen]
        before = after
    check(f"lakes: choosing four lakes, one after another, leaves the other names where they are ({len(moved)} moved)", len(set(chosen)) == 4 and len(moved) <= 3, [chosen, moved])


# The river boxes on the Streamflow map: whether each one's gage is in view.
RIVER_BOXES = """
() => { const f = window.__map().getContainer().getBoundingClientRect();
  return [...document.querySelectorAll(".sf-callout")].map((e) => { const a = e.getBoundingClientRect(); return { name: e.textContent.trim(), inView: a.x > f.x && a.x < f.right && a.y > f.y && a.y < f.bottom }; }); }
"""


def test_river_boxes(page):
    """A river's box goes when a closer map leaves its gage outside, and comes back with it."""
    now = show_map(page)
    whole_state = page.evaluate(RIVER_BOXES)
    page.evaluate("() => window.__map().setView([38.0, -92.4], 8.5, { animate: false })")
    page.wait_for_timeout(400)
    closer = page.evaluate(RIVER_BOXES)
    page.evaluate("([lat, lng, zoom]) => window.__map().setView([lat, lng], zoom, { animate: false })", [now["lat"], now["lng"], now["zoom"]])
    page.wait_for_timeout(400)
    back = page.evaluate(RIVER_BOXES)
    check("streamflow: the whole state shows every river box", len(whole_state) >= 3 and all(b["inView"] for b in whole_state) and len(back) == len(whole_state), [whole_state, back])
    check("streamflow: a closer map keeps only the boxes of gages in view", len(closer) < len(whole_state) and all(b["inView"] for b in closer), closer)


def test_reduced_motion(browser, base):
    page = browser.new_page(viewport={"width": 1440, "height": 900}, reduced_motion="reduce")
    page.add_init_script(KEEP_MAPS)
    open_tab(page, base, "overview")
    rest_on(page, *spot(show_map(page)))
    page.evaluate("() => { window.__ends = 0; window.__map().on('zoomend', () => { window.__ends += 1; }); }")
    before = state(page)["zoom"]
    page.mouse.wheel(0, -100)
    settle(page)
    check("reduced motion: one notch is one jump, with no glide", state(page)["zoom"] == before + 0.5 and page.evaluate("() => window.__ends") == 1, f"{before} to {state(page)['zoom']}")
    page.close()


def test_touch(browser, base):
    context = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
    page = context.new_page()
    page.add_init_script(KEEP_MAPS)
    open_tab(page, base, "overview")
    now = show_map(page)
    page.touchscreen.tap(now["left"] + now["width"] - 40, max(now["top"], 0) + 50)
    page.wait_for_timeout(300)
    after = state(page)
    check("phone: a tap does not zoom the map, and there is no sideways scroll", after["zoom"] == now["zoom"] and page.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1"))
    context.close()


def test_phone_frame(browser, base):
    """What stands at the edges of a small map: the scale, the credit and the names beside them."""
    credit = "() => { const c = window.__map().attributionControl; if (!c.getContainer().textContent.includes('OpenStreetMap')) c.addAttribution(BASEMAP_CREDIT); }"   # the whole credit, also where the base map, which brings it, is missing
    page = browser.new_page(viewport={"width": 1366, "height": 768})
    page.add_init_script(KEEP_MAPS)
    open_tab(page, base, "lakes")
    page.evaluate(credit)
    page.evaluate("() => window.__map().fire('moveend')")
    page.wait_for_timeout(600)
    under = page.evaluate("""() => { const c = window.__map().getContainer().querySelector(".leaflet-control-attribution").getBoundingClientRect();
      return [...document.querySelectorAll(".view--lakes .at-maplabel :is(.at-maplabel__name, .at-maplabel__sub)")].filter((e) => { const words = document.createRange(); words.selectNodeContents(e); const r = words.getBoundingClientRect(); return r.right > c.left && r.left < c.right && r.bottom > c.top && r.top < c.bottom; }).map((e) => e.textContent); }""")
    check("lakes at 1366 x 768: no lake's name or reading is under the map's credit", not under and page.locator(".view--lakes .at-maplabel").count() > 12, under)
    page.close()
    context = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True)
    page = context.new_page()
    page.add_init_script(KEEP_MAPS)
    open_tab(page, base, "streamflow")
    page.evaluate(credit)
    show_map(page)
    page.wait_for_timeout(300)
    boxes = page.evaluate("() => ['.at-scalebar svg', '.leaflet-control-attribution'].map((s) => { const r = window.__map().getContainer().querySelector(s).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); })")
    (_, _, right, bottom), (left, top, _, _) = boxes
    check("streamflow, on a phone: the scale is not under the map's credit", bottom <= top or right <= left, boxes)
    for name, gage in (("Gasconade River near Rich Fountain, MO", "USGS-06934000"), ("South Fabius River near Taylor, MO", "USGS-05500000")):
        page.goto("about:blank")
        open_tab(page, base, f"streamflow?id={gage}")
        page.wait_for_selector(".hub-map-label", timeout=LOAD_MS)
        now = show_map(page)
        page.wait_for_timeout(300)
        label, mark = page.evaluate("""() => ['.hub-map-label', '.hub-symbol--chosen'].map((s) => { const r = window.__map().getContainer().querySelector(s).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); })""")
        check(f"on a phone: \"{name}\" is whole inside the map's frame", page.inner_text(".hub-map-label") == name and label[0] >= now["left"] and label[2] <= now["left"] + now["width"]
              and label[1] >= now["top"] and label[3] <= now["top"] + now["height"], (label, now))
        check("and off its gage's symbol", label[3] <= mark[1] + 2 or label[1] >= mark[3] - 2 or label[2] <= mark[0] + 2 or label[0] >= mark[2] - 2, (label, mark))
    context.close()


def test_app_window(playwright, base):
    """A window opened the way the installed app opens: no tabs or address bar (Chromium's --app)."""
    import tempfile
    with tempfile.TemporaryDirectory() as folder:
        context = playwright.chromium.launch_persistent_context(folder, args=[f"--app={base}index.html#/lakes"], viewport={"width": 1280, "height": 800})
        page = context.pages[0] if context.pages else context.new_page()
        page.add_init_script(KEEP_MAPS)
        page.goto("about:blank")
        open_tab(page, base, "lakes")
        rest_on(page, *spot(show_map(page)))
        before = state(page)
        page.mouse.wheel(0, -100)
        settle(page)
        after = state(page)
        check("app window: the wheel zooms after a rest, no click", after["zoom"] == before["zoom"] + 0.5 and after["scroll"] == before["scroll"], f"{before} {after}")
        context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--shots", type=Path, help="save a screenshot of each zoomed map here")
    parser.add_argument("--only", choices=TABS, help="one tab")
    options = parser.parse_args()
    if options.shots:
        options.shots.mkdir(parents=True, exist_ok=True)
    server = serve()
    base = f"http://127.0.0.1:{server.server_address[1]}/"
    errors, outside = [], []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        for tab in [options.only] if options.only else TABS:
            page = browser.new_page(viewport={"width": 1280, "height": 800})
            page.add_init_script(KEEP_MAPS)
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("request", lambda r: None if r.url.startswith((base, "data:", "blob:")) else outside.append(r.url))
            open_tab(page, base, tab)
            for part in (lambda: test_rest(page, tab, options.shots), lambda: test_page_scroll(page, tab),
                         lambda: test_leave_and_click(page, tab), lambda: test_long_scroll(page, tab), lambda: test_early_pinch(page, tab),
                         lambda: test_buttons_and_keys(page, tab)):
                part()
            if tab == "overview":
                test_magnified_page(page)
                test_trackpad(page, options.shots)
            if tab == "streamflow":
                test_river_boxes(page)
            page.close()
            if tab in ("overview", "lakes"):   # at the larger desktop size, from a fresh page
                page = browser.new_page(viewport={"width": 1440, "height": 900})
                page.add_init_script(KEEP_MAPS)
                page.on("pageerror", lambda error: errors.append(str(error)))
                open_tab(page, base, tab)
                if tab == "overview":
                    test_overview_names(page, options.shots)
                    test_overview_card(page, options.shots)
                else:
                    test_lake_names(page, options.shots)
                    test_lake_names_stay(page)
                page.close()
        if not options.only:
            test_reduced_motion(browser, base)
            test_touch(browser, base)
            test_phone_frame(browser, base)
            test_app_window(playwright, base)
        browser.close()
    server.shutdown()
    check("no browser error", not errors, errors[:5])
    check("no request to another website", not outside, outside[:5])
    failed = [name for name, ok in RESULTS if not ok]
    print(f"\n{len(RESULTS) - len(failed)} of {len(RESULTS)} checks passed.")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
