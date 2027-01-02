#!/usr/bin/env python3
"""
Browser test of what the version 1.2 audits changed on the Overview tab
(site/js/views/overview.js). Every expected number is counted here from the
files in site/data, not typed in. The test serves site/ on a free local port
and checks:
  1. dates and drought words: a low river's reading from another day than the
     figure's date shows its own date; the captions, the line under the title
     and the key's title give the figure's date plainly, and the map's caption
     says once how many gages have another day's flow;
     the drought answer counts the counties shaded D1 or worse and those with
     any severe (D2) or exceptional (D4) drought, and never says a category
     covers "most of" a county;
  2. groundwater leads with how low the water is (wells below normal), then
     the 30-day trend, in the Overview's line and answer and in the
     Groundwater tab's answer; a well's card on both maps and its details give
     both its trend and how it compares with past years;
  3. the map: a big river's box shows only while its gage is in the part of
     the map shown, sitting by its gage as before on the whole state; the
     visitor's zoom and place outlast a trip to another tab and a resized
     window; a map nobody moved fits Missouri again at each window size. The
     data tabs' maps use the same code (HubUI.keepView): Streamflow is checked;
  4. the list: a row chosen with the mouse brings the map and the record's
     card into the window without moving the map's own view, and "Back to
     the list" returns to that row where it was; Enter keeps the focus and the
     page, speaks the reading and its date, and offers a link to the card as
     the next Tab stop, which opens the card again if it was closed; the lakes
     list names each lake's county. Every record's card, from every row, is
     whole inside the map's frame and off its buttons and scale, and the whole
     state stays in view; a card opened on the map or after a zoom is too;
  5. the order: map, answer, key, the list of tabs, then the long table of low
     rivers, on the page as in the document (beside the map on a wide window,
     in one column on a narrow one). At 1440 by 900 every row of the key is on
     the first screen, at 1280 by 800 its title and first five; the key's
     title stays put from layer to layer; a second click in the same place
     on "Show on map" never opens another tab, also while the layer's file is
     still loading; most of the map is then in the window; and a visitor who
     scrolls while the file loads is left where they are.
No browser error and no request to another website.

Run from the top folder of the repository:
    python3 tests/ui/test_v12_overview.py
Exit status 0 means every check passed. Needs Python Playwright with Chromium.
"""

import json
import sys
from datetime import date, timedelta
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "scripts"))
import ui_check  # noqa: E402  (the shared server and agreement click)
from playwright.sync_api import sync_playwright  # noqa: E402

DATA = REPO / "site" / "data"
LAYERS = ["lakes", "streamflow", "groundwater", "drought"]
LOAD_MS = 90000   # generous: the test may share a busy machine
RESULTS = []


def check(name, ok, detail=""):
    RESULTS.append((name, bool(ok)))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok or not detail else "\n    " + str(detail)[:600]), flush=True)
    return bool(ok)


def missouri_records(file_name):
    """The records inside Missouri of one GeoJSON data file, and the date the file describes."""
    data = json.loads((DATA / file_name).read_text(encoding="utf-8"))
    rows = [f["properties"] for f in data["features"] if f["properties"].get("in_missouri") is True]
    return rows, data["metadata"]["data_date"]


def day(iso, year=True):
    """"Dec 30, 2026" (or "Dec 30") for "2026-12-30"."""
    when = date.fromisoformat(iso)
    return f"{when:%b} {when.day}" + (f", {when.year}" if year else "")


def long_day(iso):
    when = date.fromisoformat(iso)
    return f"{when:%B} {when.day}, {when.year}"


def open_overview(page, base, address="overview"):
    """Open the Overview afresh and wait until every layer's data is in."""
    page.goto("about:blank")
    page.goto(base + "index.html#/" + address)
    page.wait_for_timeout(200)
    ui_check.accept_agreement(page)
    page.wait_for_function("""() => { const view = document.querySelector("#view-overview, main > .view:not([hidden])");
        return view.querySelector(".ov-lowest__table") && !view.querySelector(".at-skeleton"); }""", timeout=LOAD_MS)
    page.wait_for_timeout(600)   # the map's symbols and figure numbers follow on the next frames


def show_layer(page, layer):
    page.select_option("#ov-layer", layer)
    page.wait_for_function("(layer) => !document.querySelector(`#ov-table-${layer} .hub-loading`) && !document.querySelector(`#ov-table-${layer}`).hidden",
                           arg=layer, timeout=LOAD_MS)
    page.wait_for_timeout(300)


def words(page, selector):
    return " ".join(page.inner_text(selector).split())


# ---- 1. Dates and drought words ----------------------------------------------------------------

def dates_and_drought_words(page, base):
    gages, flow_date = missouri_records("streamgages.geojson")
    gages = [g for g in gages if g.get("active") is not False]
    lowest = [g for g in gages if g["percentile"] == 0]
    open_overview(page, base)
    rows = {row[0]: " ".join(row[1].split()) for row in page.eval_on_selector_all(
        ".ov-lowest__table tbody tr", "(rows) => rows.map((r) => [r.querySelector('th').firstChild.textContent.trim(), r.innerText])")}
    wrong = [g["name"] for g in lowest
             if (f"({day(g['flow_date'], year=False)})" in rows.get(g["name"], "")) != (g["flow_date"] != flow_date)]
    check(f"the {len(lowest)} lowest rivers: a row shows its date when it is not {day(flow_date)}, and only then", rows and not wrong, wrong)
    others = sum(g["flow_date"] != flow_date for g in gages)
    said = f"aily mean flow for {long_day(flow_date)}"
    caption = words(page, "#ov-map-figure .at-caption")
    once = f"At {others} {'gage' if others == 1 else 'gages'} the newest flow is from another day; the list gives each gage's date."
    check(f"the map: the caption says d{said}, and once that {others} gages have another day", said in caption and caption.count("another day") == (1 if others else 0) and (once in caption) == bool(others), caption)
    caption = words(page, "#ov-lowest-figure .at-caption")
    own = any(g["flow_date"] != flow_date for g in lowest)
    check(f"the lowest rivers: the caption says D{said}, and that a row can have its own day only when one has", said in caption and ("the day given beside the name" in caption) == own, caption)
    on_day = f"on {long_day(flow_date)}."
    line = words(page, "#ov-sentence-rest")
    check(f"the line under the title ends: {on_day}", line.endswith(f"past years, {on_day}"), line)
    title = words(page, "#ov-key-body .at-key__title")
    check(f"the key's title says: {long_day(flow_date)}", f"Streamgages in each class, {long_day(flow_date)}." in title, title)
    check("the key: gages with no rank have no percentile for this reading", "no percentile for this reading" in words(page, "#ov-key-body"))

    counties = json.loads((DATA / "drought_by_county.json").read_text(encoding="utf-8"))["data"].values()
    shaded, severe, exceptional = (sum(1 for c in counties if test(c)) for test in
                                   (lambda c: c["dm_class"] >= 1, lambda c: c["d2"] > 0, lambda c: c["d4"] > 0))
    show_layer(page, "drought")
    answer = words(page, "#ov-answer-body")
    check(f"the drought answer: {shaded} counties shaded D1 or worse", f"By main category, {shaded} counties are shaded D1 or worse." in answer, answer)
    check(f"the drought answer: {severe} with some severe drought or worse", f"{severe} have some severe drought or worse" in answer, answer)
    check(f"the drought answer: {exceptional} with some exceptional drought", f"{exceptional} have some exceptional drought" in answer, answer)
    for layer in LAYERS:
        show_layer(page, layer)
        text = words(page, ".ov")
        found = [old for old in ("covering most of it", "mainly in", "today's reading", "trend yet") if old in text]
        check(f"{layer}: none of the old words", not found, found)


# ---- 2. Groundwater: how low first, then the trend ----------------------------------------------

def groundwater_leads_with_level(page, base):
    wells, newest = missouri_records("obs_wells.geojson")
    # A well last read more than a week before the newest day is neither ranked nor rising "now".
    lately = [w for w in wells if w["level_date"] >= str(date.fromisoformat(newest) - timedelta(days=7))]
    ranked = [w for w in lately if w.get("percentile_class")]
    below = sum("below normal" in w["percentile_class"].lower() for w in ranked)
    trending = [w for w in lately if w["trend"] in ("Rising", "Steady", "Falling")]
    rising = sum(w["trend"] == "Rising" for w in trending)
    # A well that is rising and still much below normal: both facts must show.
    well = next(w for w in wells if w["trend"] == "Rising" and w.get("percentile_class") == "Much below normal")

    open_overview(page, base, "overview?layer=groundwater")
    line = words(page, "#ov-line-groundwater")
    check(f"Overview's groundwater line: {below} of {len(ranked)} below normal, then {rising} of {len(trending)} rising",
          line.startswith(f"{below} of {len(ranked)} ranked wells below normal") and f"{rising} of {len(trending)} rising" in line, line)
    answer = words(page, "#ov-answer-body")
    check("Overview's groundwater answer: the same counts in the same order",
          answer.startswith(f"{below} of {len(ranked)} ranked") and f"{rising} of {len(trending)} wells with a 30-day trend" in answer, answer)
    note = "Arrows show the change in 30 days, not how high the water is."
    check("Overview's groundwater key says what the arrows do not show", note in words(page, "#ov-key-body"))
    page.click(f'#ov-table-groundwater .hub-row-button[data-id="{well["id"]}"]')
    card = words(page, ".ov-pop")
    check(f"Overview's card for {well['name']}: rising, and much below normal", "Rising" in card and "Compared with past years Much below normal" in card, card)

    lines = page.evaluate("""() => { const label = document.querySelector(".ov-pop__facts dt"); const text = document.createRange(); text.selectNodeContents(label);
        return [label.textContent, text.getClientRects().length]; }""")
    check("and the card is short: that label takes one line, and no note repeats what Rising says", lines == ["Compared with past years", 1] and "higher water" not in card, [lines, card])

    page.goto(base + f"index.html#/groundwater?id={well['id']}")
    page.wait_for_selector(".view--groundwater .hub-details .pp-card", timeout=LOAD_MS)
    text = words(page, ".view--groundwater .hub-details")
    check("Groundwater's details for that well: the same two facts", "Rising" in text and "Compared with past years: Much below normal" in text, text)
    answer = " ".join(page.text_content(".view--groundwater .hub-headline__body").split())
    check("Groundwater's answer: the same counts in the same order",
          answer.startswith(f"{below} of the {len(ranked)} ranked") and f"at {rising} of the {len(trending)} wells" in answer, answer)
    check("Groundwater's key says what the arrows do not show", note in page.text_content(".view--groundwater .hub-key__note"))
    # On a narrower screen the details are under the map, so the map shows the card.
    page.set_viewport_size({"width": 1000, "height": 800})
    page.wait_for_timeout(500)
    page.click(".view--groundwater .hub-map .hub-symbol--chosen")
    card = words(page, ".view--groundwater .hub-pop")
    check("Groundwater's card for that well: the same two facts", "Rising" in card and "Compared with past years Much below normal" in card, card)
    page.set_viewport_size({"width": 1280, "height": 800})


# ---- 3. The map's big-river boxes and its view ----------------------------------------------------

# Keeps every Leaflet map the page makes in window.testMaps, so the test can read and set the map's view.
KEEP_MAPS = """
(() => {
  let leaflet;
  window.testMaps = [];
  Object.defineProperty(window, "L", { configurable: true, get: () => leaflet, set(value) {
    leaflet = value;
    value.Map.addInitHook(function () { window.testMaps.push(this); });
  } });
})();
"""
OVERVIEW_MAP = 'const map = window.testMaps.find((m) => m.getContainer().id === "ov-map");'
VIEW = "() => {" + OVERVIEW_MAP + " const c = map.getCenter(); return [map.getZoom(), c.lat, c.lng]; }"
BOXES = '() => [...document.querySelectorAll("#ov-map .at-maplabel--callout .at-maplabel__name")].map((e) => e.textContent)'
WHOLE_STATE = "() => {" + OVERVIEW_MAP + """
  const b = map.getBounds(); const z = map.getZoom();
  return { all: b.contains([[35.99, -95.78], [40.62, -89.09]]), fits: map.getBoundsZoom([[35.99, -95.78], [40.62, -89.09]], false, [24, 24]) === z };
}"""
BIG_RIVERS = {"USGS-06893000": "Kansas City", "USGS-06934500": "Hermann", "USGS-07010000": "St. Louis"}


def same_view(a, b):
    """The same zoom, and the centers within 2 px (a center falls on half a pixel when a size is odd)."""
    two_px = 2 * 360 / (256 * 2 ** a[0])
    return a[0] == b[0] and abs(a[1] - b[1]) < two_px and abs(a[2] - b[2]) < two_px


def map_boxes_and_view(page, base):
    size = f"{page.viewport_size['width']} by {page.viewport_size['height']}"
    page.add_init_script(KEEP_MAPS)
    open_overview(page, base)
    page.wait_for_timeout(800)
    names = page.evaluate(BOXES)
    check(f"{size}: the whole state shows its three big-river boxes", len(names) == 3 and all(any(city in n for n in names) for city in BIG_RIVERS.values()), names)

    # Zoom with the map's own button, in steps, and compare the boxes with the gages in view each time.
    gages = {f["properties"]["id"]: f["geometry"]["coordinates"] for f in json.loads((DATA / "streamgages.geojson").read_text(encoding="utf-8"))["features"]}
    points = {city: gages[gage][::-1] for gage, city in BIG_RIVERS.items()}
    wrong = []
    for _ in range(6):
        page.click("#ov-map .leaflet-control-zoom-in")
        page.wait_for_timeout(700)
        inside = page.evaluate("(points) => {" + OVERVIEW_MAP + " return Object.keys(points).filter((city) => map.getBounds().contains(points[city])); }", points)
        names = page.evaluate(BOXES)
        if len(names) != len(inside) or not all(any(city in n for n in names) for city in inside):
            wrong.append([inside, names])
    check(f"{size}: zooming in, no box stays for a gage out of view", not wrong, wrong)
    page.evaluate("(at) => {" + OVERVIEW_MAP + " map.setView(at, 10, { animate: false }); }", points["Kansas City"])
    page.wait_for_timeout(700)
    names = page.evaluate(BOXES)
    check(f"{size}: zoomed to Kansas City, only its box shows", len(names) == 1 and "Kansas City" in names[0], names)

    before = page.evaluate(VIEW)
    page.click('nav[aria-label="Hub sections"] a[href="#/about"]')
    page.wait_for_timeout(700)
    page.go_back()
    page.wait_for_timeout(1200)
    after = page.evaluate(VIEW)
    check(f"{size}: open About, go Back: the map has the same zoom and place", same_view(before, after), [before, after])
    page.set_viewport_size({"width": 1100, "height": 800})
    page.wait_for_timeout(1000)
    after = page.evaluate(VIEW)
    check(f"{size}: a resized window keeps the visitor's zoom and place", same_view(before, after), [before, after])

    open_overview(page, base)
    for width in (1440, 1100, 1280):
        page.set_viewport_size({"width": width, "height": 800})
        page.wait_for_timeout(1000)
        now = page.evaluate(WHOLE_STATE)
        check(f"from {size} to {width} px wide: a map nobody moved fits Missouri again", now["all"] and now["fits"], now)

    page.click('nav[aria-label="Hub sections"] a[href="#/streamflow"]')
    page.wait_for_selector(".view--streamflow .hub-map .hub-symbol", timeout=LOAD_MS)
    page.wait_for_timeout(700)
    streamflow_view = VIEW.replace('getContainer().id === "ov-map"', 'getContainer().closest(".view--streamflow")')
    page.click(".view--streamflow .leaflet-control-zoom-in")
    page.wait_for_timeout(700)
    before = page.evaluate(streamflow_view)
    page.click('nav[aria-label="Hub sections"] a[href="#/about"]')
    page.wait_for_timeout(500)
    page.set_viewport_size({"width": 1400, "height": 850})   # a resize while the tab is hidden
    page.wait_for_timeout(500)
    page.go_back()
    page.wait_for_timeout(1000)
    after = page.evaluate(streamflow_view)
    check(f"{size}: Streamflow's map also keeps its zoom and place, with a resize in between", same_view(before, after), [before, after])


# ---- 4. Choosing a row in the list ------------------------------------------------------------------

# The map's frame and the open card, measured against the window; the focused element; the map's view.
AFTER_CHOICE = "(row) => {" + OVERVIEW_MAP + """
  const box = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); };
  const inside = (b, f) => Boolean(b && f) && b[0] >= f[0] - 1 && b[1] >= f[1] - 1 && b[2] <= f[2] + 1 && b[3] <= f[3] + 1;
  const view = [0, 0, window.innerWidth, window.innerHeight];
  const frame = box(document.querySelector("#ov-map"));
  const last = (css) => [...document.querySelectorAll(css)].pop();   // a card just closed stays a moment, before the open one
  const card = box(last("#ov-map .leaflet-popup-content-wrapper"));
  const button = document.querySelector(`.hub-row-button[data-id="${row}"]`);
  const c = map.getCenter();
  return { frame, card, mapShown: inside(frame, view), cardShown: inside(card, view) && inside(card, frame),
    backShown: inside(box(last(".ov-pop__back")), frame),
    rowTop: Math.round(button.getBoundingClientRect().top), onRow: document.activeElement === button, scroll: Math.round(window.scrollY),
    focus: document.activeElement.textContent.trim().slice(0, 40), view: [map.getZoom(), c.lat, c.lng],
    spoken: [...document.querySelectorAll('[aria-live="polite"]')].map((e) => e.textContent).join(" ") };
}"""


# Chooses every row of a layer's list in turn and gives the records whose card is cut by the map's frame or touches one of
# its controls, whose pointer is not at the record, or whose choice moves the map. Without the cards' fading, so that only
# one is there at a time.
EVERY_CARD = "(layer) => {" + OVERVIEW_MAP + """
  const wrong = { cut: [], onControl: [], away: [], moved: [] };
  const fades = map._fadeAnimated; map._fadeAnimated = false;
  const [center, zoom] = [map.getCenter(), map.getZoom()];
  const meets = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  const rows = [...document.querySelectorAll(`#ov-table-${layer} .hub-row-button`)];
  for (const row of rows) {
    row.click();
    if (map.getZoom() !== zoom || map.getCenter().distanceTo(center) > 1) { wrong.moved.push(row.textContent); map.setView(center, zoom, { animate: false }); }
    const frame = map.getContainer().getBoundingClientRect();
    const card = document.querySelector("#ov-map .leaflet-popup-content-wrapper").getBoundingClientRect();
    if (card.left < frame.left || card.top < frame.top || card.right > frame.right || card.bottom > frame.bottom) wrong.cut.push(row.textContent);
    const controls = [...document.querySelectorAll("#ov-map .leaflet-control")].filter((c) => getComputedStyle(c).visibility === "visible").map((c) => c.getBoundingClientRect());
    if (controls.some((c) => c.width && meets(c, card))) wrong.onControl.push(row.textContent);
    const symbol = document.querySelector("#ov-map .ov-symbol.is-selected"), tip = document.querySelector("#ov-map .leaflet-popup-tip-container");
    if (symbol && !tip.hidden) {
      const [s, t] = [symbol.getBoundingClientRect(), tip.getBoundingClientRect()];
      if (meets(s, card) || !meets({ left: t.left - 3, top: t.top - 3, right: t.right + 3, bottom: t.bottom + 3 }, s)) wrong.away.push(row.textContent);
    }
  }
  map.closePopup();
  map._fadeAnimated = fades;
  return { rows: rows.length, left: document.querySelectorAll("#ov-map .is-under-card").length, wrong, count: Object.values(wrong).flat().length };
}"""


def every_card_is_whole(page, base):
    size = f"{page.viewport_size['width']} by {page.viewport_size['height']}"
    page.add_init_script(KEEP_MAPS)
    open_overview(page, base)
    for layer in LAYERS:
        show_layer(page, layer)
        now = page.evaluate(EVERY_CARD, layer)
        check(f"{size}, {layer}: all {now['rows']} rows open a whole card, off the map's buttons and at its record, and the map stays still",
              now["rows"] > 10 and not now["count"] and not now["left"], {k: [len(v), v[:3]] for k, v in now["wrong"].items()})

    # A card opened by a click on the map, and the same card after the map has zoomed.
    show_layer(page, "streamflow")
    page.evaluate("document.querySelector('.ov-mapfig').scrollIntoView()")
    north = page.evaluate("""() => { const all = [...document.querySelectorAll("#ov-map .ov-symbol")].map((e) => e.getBoundingClientRect()).sort((a, b) => a.top - b.top);
        return [all[0].left + all[0].width / 2, all[0].top + all[0].height / 2]; }""")
    before = page.evaluate(VIEW)
    page.mouse.click(*north)
    page.wait_for_timeout(500)
    row = page.evaluate("() => document.querySelector('.ov-pop .ov-open-link').getAttribute('href').split('id=')[1]")
    now = page.evaluate(AFTER_CHOICE, row)
    check(f"{size}: a click on the northernmost gage opens its whole card, and the map stays still", now["cardShown"] and same_view(before, now["view"]), now)
    page.evaluate("() => {" + OVERVIEW_MAP + " map.zoomIn(0.5); }")
    page.wait_for_timeout(900)
    now = page.evaluate(AFTER_CHOICE, row)
    on_map = page.evaluate("""() => { const s = document.querySelector("#ov-map .ov-symbol.is-selected").getBoundingClientRect(), f = document.querySelector("#ov-map").getBoundingClientRect();
        return s.left >= f.left && s.right <= f.right && s.top >= f.top && s.bottom <= f.bottom; }""")
    check(f"{size}: and after a zoom the card is still whole while its gage is in view", now["cardShown"] or not on_map, now)


def northernmost():
    """The id of the northernmost gage, well and lake in Missouri, and of a county on the Iowa line."""
    ids = {"drought": "29227"}   # Worth County
    for layer, file_name, key in (("streamflow", "streamgages.geojson", "id"), ("groundwater", "obs_wells.geojson", "id"), ("lakes", "lakes.geojson", "lake_id")):
        inside = [f for f in json.loads((DATA / file_name).read_text(encoding="utf-8"))["features"] if f["properties"].get("in_missouri") and f["properties"].get("active") is not False]
        ids[layer] = str(max(inside, key=lambda f: f["geometry"]["coordinates"][1])["properties"][key])
    return ids


def choosing_in_the_list(page, base):
    size = f"{page.viewport_size['width']} by {page.viewport_size['height']}"
    page.add_init_script(KEEP_MAPS)
    for layer in LAYERS:
        open_overview(page, base, f"overview?layer={layer}")
        button = page.locator(f"#ov-table-{layer} .hub-row-button").nth(6)
        row, name = button.get_attribute("data-id"), button.inner_text()
        at = f"{size}, {layer}, row 7 ({name})"
        button.evaluate("(b) => b.scrollIntoView({ block: 'center' })")
        before = page.evaluate(AFTER_CHOICE, row)
        box = button.bounding_box()
        page.mouse.click(box["x"] + 12, box["y"] + box["height"] / 2)
        page.wait_for_timeout(500)
        now = page.evaluate(AFTER_CHOICE, row)
        check(f"{at}: a mouse choice puts the map and the whole card in the window", now["mapShown"] and now["cardShown"], now)
        check(f"{at}: the map's own view stays still", same_view(before["view"], now["view"]), [before, now])
        if page.locator(".ov-pop__back").count():
            page.click(".ov-pop__back")
            page.wait_for_timeout(300)
        now = page.evaluate(AFTER_CHOICE, row)
        check(f"{at}: Back to the list returns to the row, in the same place", now["onRow"] and abs(now["rowTop"] - before["rowTop"]) <= 2, [before, now])

    # The records nearest the map's top edge: the way back is in sight for a mouse and for a keyboard.
    open_overview(page, base)
    for layer, row in northernmost().items():
        show_layer(page, layer)
        button = page.locator(f'#ov-table-{layer} .hub-row-button[data-id="{row}"]')
        name = button.inner_text()
        button.click()
        page.wait_for_timeout(400)
        now = page.evaluate(AFTER_CHOICE, row)
        check(f"{size}, {layer}, the northernmost ({name}): the whole card and Back to the list are in the map", now["cardShown"] and now["backShown"], now)
        button.evaluate("(b) => b.focus()")
        page.keyboard.press("Enter")
        page.wait_for_timeout(300)
        page.keyboard.press("Tab")
        page.keyboard.press("Enter")
        page.wait_for_timeout(300)
        now = page.evaluate(AFTER_CHOICE, row)
        check(f"{size}, {layer}, {name}: the keyboard's link puts the focus on that button, in the map", now["backShown"] and now["cardShown"] and now["focus"] == "Back to the list", now)

    open_overview(page, base)
    button = page.locator("#ov-table-streamflow .hub-row-button").nth(6)
    row, name = button.get_attribute("data-id"), button.inner_text()
    gage = next(g for g in missouri_records("streamgages.geojson")[0] if g["id"] == row)
    button.evaluate("(b) => { b.scrollIntoView({ block: 'center' }); b.focus(); }")
    before = page.evaluate(AFTER_CHOICE, row)
    page.keyboard.press("Enter")
    page.wait_for_timeout(500)
    now = page.evaluate(AFTER_CHOICE, row)
    at = f"{size}, Enter on {name}"
    check(f"{at}: the focus and the page stay at the row", now["onRow"] and now["scroll"] == before["scroll"], [before, now])
    flow = f"Flow: {gage['flow_cfs']:,} cfs" + (f", {gage['flow_kind']}" if gage.get("flow_kind") else "") + f", {day(gage['flow_date'])}."
    check(f"{at}: its class, its flow and the flow's date are spoken", gage["percentile_class"] in now["spoken"] and flow in now["spoken"], [flow, now["spoken"]])
    page.keyboard.press("Tab")
    focus = page.evaluate(AFTER_CHOICE, row)["focus"]
    check(f"{at}: the next Tab stop is a link to the map", focus == "See it on the map", focus)
    page.keyboard.press("Enter")
    page.wait_for_timeout(300)
    now = page.evaluate(AFTER_CHOICE, row)
    check(f"{at}: the link shows the map and its card, with the focus there", now["mapShown"] and now["focus"] == "Back to the list", now)
    page.keyboard.press("Enter")
    page.wait_for_timeout(300)
    now = page.evaluate(AFTER_CHOICE, row)
    check(f"{at}: and Back to the list returns to the row", now["onRow"] and abs(now["rowTop"] - before["rowTop"]) <= 2, [before, now])
    page.evaluate("document.querySelector('#ov-map .leaflet-popup-close-button').click()")
    page.wait_for_timeout(400)
    closed = page.locator(".ov-pop").count() == 0
    page.keyboard.press("Tab")
    page.keyboard.press("Enter")
    page.wait_for_timeout(300)
    now = page.evaluate(AFTER_CHOICE, row)
    check(f"{at}: with its card closed, the link opens it again", closed and now["cardShown"] and now["focus"] == "Back to the list", [closed, now])
    wells = {w["id"]: w for w in missouri_records("obs_wells.geojson")[0]}
    show_layer(page, "groundwater")
    button = page.locator("#ov-table-groundwater .hub-row-button").first
    button.focus()
    page.keyboard.press("Enter")
    page.wait_for_timeout(300)
    well = wells[button.get_attribute("data-id")]
    spoken = page.evaluate(AFTER_CHOICE, well["id"])["spoken"]
    check(f"{size}, Enter on {well['name']}: the date of its level is spoken", f"Date: {day(well['level_date'])}." in spoken, spoken)

    show_layer(page, "lakes")
    heads = [h.strip() for h in page.locator("#ov-table-lakes thead th").all_inner_texts()]
    counties = {r["lake_name"]: r["county"] for r in missouri_records("lakes.geojson")[0]}
    rows = page.eval_on_selector_all("#ov-table-lakes tbody tr", "(rows) => rows.map((r) => [...r.cells].map((c) => c.innerText.trim()))")
    shown = {r[0]: r[heads.index("County")] for r in rows} if "County" in heads else {}
    check(f"{size}: the lakes list names the county of all {len(counties)} lakes", shown == counties, [heads, shown])


# ---- 5. The order of the page's parts -----------------------------------------------------------------

PARTS = [".ov-mapfig", ".ov-answer", ".ov-key", ".ov-contents", ".ov-next", ".ov-lowest", ".ov-records"]
ORDER = """(parts) => {
  const found = parts.map((p) => document.querySelector(p));
  const top = (e) => Math.round(e.getBoundingClientRect().top + window.scrollY);
  return {
    inDocument: found.slice(1).every((e, i) => found[i].compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING),
    tops: found.map(top), mapBottom: Math.round(found[0].getBoundingClientRect().bottom + window.scrollY),
    sideways: document.documentElement.scrollWidth > window.innerWidth + 1,
  };
}"""
KEY_ROWS = """() => ({ title: Math.round(document.querySelector("#ov-key-title").getBoundingClientRect().top + window.scrollY),
  rows: [...document.querySelectorAll("#ov-key-body tbody tr")].map((r) => Math.round(r.getBoundingClientRect().bottom + window.scrollY)) })"""


def order_of_the_parts(page, base):
    for width, height in [*ui_check.SIZES, (1024, 800), (390, 844)]:
        page.set_viewport_size({"width": width, "height": height})
        open_overview(page, base)
        now = page.evaluate(ORDER, PARTS)
        at = f"order at {width} by {height}"
        check(f"{at}: the document reads map, answer, key, tabs, low rivers, list", now["inDocument"], now)
        tops = dict(zip(PARTS, now["tops"]))
        if width > 1100:
            check(f"{at}: the answer is level with the map, and the low rivers are right under the map",
                  abs(tops[".ov-answer"] - tops[".ov-mapfig"]) <= 2 and 0 <= tops[".ov-lowest"] - now["mapBottom"] <= 40, now)
        else:
            check(f"{at}: the page shows the same order from the top down", now["tops"] == sorted(now["tops"]), now)
        check(f"{at}: no sideways scroll", not now["sideways"])
        if (width, height) in ui_check.SIZES:
            keys = {}
            for layer in LAYERS:
                show_layer(page, layer)
                keys[layer] = page.evaluate(KEY_ROWS)
            needed = 5 if width == 1280 else 99
            low = {layer: key for layer, key in keys.items() if max(key["rows"][:needed]) > height}
            check(f"{at}: the key's title and {'first five rows are' if needed == 5 else 'every row are'} on the first screen, for each layer", not low, low)
            check(f"{at}: the key's title stays in place from layer to layer", len({key["title"] for key in keys.values()}) == 1, keys)


# Where the page is after a click on "Show on map": the address, the layer, the map's share in the window, the button's place,
# and whether a link or button lies under the pointer (that button itself apart).
AFTER_SHOW = "([id, x, y]) => {" + OVERVIEW_MAP + """
  const button = document.getElementById(id);
  const frame = map.getContainer().getBoundingClientRect();
  const under = document.elementFromPoint(x, y)?.closest("a, button, select");
  return { hash: location.hash, layer: document.querySelector("#ov-layer").value, scroll: Math.round(window.scrollY),
    share: Math.round(100 * Math.max(0, Math.min(frame.bottom, window.innerHeight) - Math.max(frame.top, 0)) / frame.height),
    top: Math.round(button.getBoundingClientRect().top), under: under && under !== button ? under.textContent.trim() : null, zoom: map.getZoom() };
}"""


def stays(now, layer):
    """Still on the Overview, with this layer on the map."""
    return now["hash"].startswith("#/overview") and now["layer"] == layer


def good_after_show(now, layer):
    return stays(now, layer) and now["share"] >= 66 and not now["under"]


def press_show(page, layer, block="nearest"):
    """Click a layer's "Show on map", brought into the window from the top of the page; returns the button's id and the pointer's place."""
    page.evaluate("([id, block]) => { window.scrollTo(0, 0); document.getElementById(id).scrollIntoView({ block }); }", [f"ov-show-{layer}", block])
    box = page.locator(f"#ov-show-{layer}").bounding_box()
    at = [f"ov-show-{layer}", box["x"] + box["width"] / 2, box["y"] + box["height"] / 2]
    page.mouse.click(*at[1:])
    return at


def same_place_twice(page, base):
    """Click each "Show on map" twice without moving the pointer, from every other layer."""
    page.add_init_script(KEEP_MAPS)
    for width, height in [*ui_check.SIZES, (1366, 768), (1920, 1080), (1024, 768)]:
        page.set_viewport_size({"width": width, "height": height})
        open_overview(page, base)
        for layer in LAYERS:   # every layer's list is built, so that later changes take no time
            show_layer(page, layer)
        wrong, unseen = [], []
        for first in LAYERS:
            for then in LAYERS:
                if first == then:
                    continue
                show_layer(page, first)
                # As near the top of the page as the button can be seen: the hardest place to hold it still.
                at = press_show(page, then)
                page.wait_for_timeout(250)
                once = page.evaluate(AFTER_SHOW, at)
                if not good_after_show(once, then):
                    unseen.append([first, then, once])
                page.mouse.click(*at[1:])
                page.wait_for_timeout(250)
                twice = page.evaluate(AFTER_SHOW, at)
                if not stays(twice, then):
                    wrong.append([first, then, twice])
                    open_overview(page, base)
        at = f"{width} by {height}"
        check(f"{at}: each \"Show on map\" leaves most of the map in the window, and no link under the pointer", not unseen, unseen)
        check(f"{at}: two clicks in place on each \"Show on map\" show that layer and stay on the Overview", not wrong, wrong)

    # In one column the page goes up to the map, which is then under the pointer: a double click must not zoom it.
    show_layer(page, "lakes")
    page.evaluate("() => { window.scrollTo(0, 0); document.getElementById('ov-show-drought').scrollIntoView({ block: 'center' }); }")
    box = page.locator("#ov-show-drought").bounding_box()
    before = page.evaluate(VIEW)
    page.mouse.dblclick(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    page.wait_for_timeout(700)
    after, now = page.evaluate(VIEW), page.evaluate(AFTER_SHOW, ["ov-show-drought", 0, 0])
    check("1024 by 768: a double click on \"Show on map\" shows the map and does not zoom it", same_view(before, after) and good_after_show(now, "drought"), [before, after, now])

    # The keyboard: the button pressed keeps the focus and stays in sight.
    page.set_viewport_size({"width": 1280, "height": 800})
    show_layer(page, "streamflow")
    page.evaluate("() => { window.scrollTo(0, 0); document.getElementById('ov-show-drought').scrollIntoView({ block: 'nearest' }); document.getElementById('ov-show-drought').focus(); }")
    page.keyboard.press("Enter")
    page.wait_for_timeout(300)
    now = page.evaluate("""() => { const b = document.activeElement, r = b.getBoundingClientRect();
        return [b.id, r.top > -1 && r.bottom < window.innerHeight + 1, document.querySelector("#ov-layer").value]; }""")
    check("Enter on \"Show on map\" for drought: the focus stays on it, in the window", now == ["ov-show-drought", True, "drought"], now)


def hold_back(page, file_name):
    """Keep a data file's requests waiting; returns the list of them, to let go one by one."""
    held = []
    page.route(f"**/{file_name}*", lambda route: held.append(route))
    return held


def while_a_file_loads(new_page, base):
    """ "Show on map" for a layer whose file is slow: the test holds the file back and then lets it go."""
    for width, height in ui_check.SIZES:
        for layer, file_name in (("drought", "drought_by_county.json"), ("groundwater", "obs_wells.geojson"), ("lakes", "lakes.geojson")):
            at_size = f"{width} by {height}, {layer}'s file still loading"
            for scrolls in ((False, True) if width == 1280 else (False,)):   # (scrolling does not depend on the size)
                page = new_page(width, height)
                page.add_init_script(KEEP_MAPS)
                held = hold_back(page, file_name)
                page.goto(base + "index.html#/overview")
                page.wait_for_timeout(200)
                ui_check.accept_agreement(page)
                page.wait_for_selector(".ov-lowest__table", timeout=LOAD_MS)
                page.wait_for_timeout(600)
                at = press_show(page, layer, "center")
                page.wait_for_timeout(250)
                first = page.evaluate(AFTER_SHOW, at)
                if scrolls:
                    page.evaluate("window.scrollTo(0, 0)")
                else:
                    page.mouse.click(*at[1:])
                    page.wait_for_timeout(250)
                second = page.evaluate("() => location.hash")
                for route in held:
                    route.continue_()
                if scrolls:
                    page.wait_for_function("(layer) => document.querySelector(`#ov-table-${layer} tbody tr`)", arg=layer, timeout=LOAD_MS)
                    page.wait_for_timeout(300)
                    now = page.evaluate(AFTER_SHOW, at)
                    check(f"{at_size}: a visitor who scrolls to the top stays there when it arrives", now["scroll"] == 0 and now["layer"] == layer, [first, now])
                elif check(f"{at_size}: a second click in the same place stays on the Overview", second.startswith("#/overview"), [first, second]):
                    page.wait_for_function("(layer) => document.querySelector(`#ov-table-${layer} tbody tr`)", arg=layer, timeout=LOAD_MS)
                    page.wait_for_timeout(300)
                    now = page.evaluate(AFTER_SHOW, at)
                    check(f"{at_size}: when it arrives most of the map is in the window, with no link under the pointer", good_after_show(now, layer), [first, now])
                page.context.close()


def main():
    server = ui_check.serve()
    base = f"http://127.0.0.1:{server.server_address[1]}/"
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch()

        def new_page(width, height):
            context = browser.new_context(viewport={"width": width, "height": height})
            context.route(lambda url: not url.startswith((base, "about:")), lambda route: (errors.append("outside: " + route.request.url[:100]), route.abort()))
            page = context.new_page()
            page.on("pageerror", lambda e: errors.append(f"page error: {e}"))
            page.on("console", lambda m: m.type == "error" and "Failed to load resource" not in m.text and errors.append(f"console error: {m.text[:200]}"))
            return page

        page = new_page(1280, 800)
        dates_and_drought_words(page, base)
        groundwater_leads_with_level(page, base)
        page.context.close()
        for width, height in ui_check.SIZES:
            page = new_page(width, height)
            map_boxes_and_view(page, base)
            page.context.close()
            page = new_page(width, height)
            choosing_in_the_list(page, base)
            page.context.close()
        page = new_page(1280, 800)
        order_of_the_parts(page, base)
        same_place_twice(page, base)
        page.context.close()
        while_a_file_loads(new_page, base)
        for width, height in [*ui_check.SIZES, (390, 844)]:
            page = new_page(width, height)
            every_card_is_whole(page, base)
            page.context.close()
        check("no browser error and no request to another website", not errors, errors[:5])
        browser.close()
    server.shutdown()
    failed = [name for name, ok in RESULTS if not ok]
    print(f"\n{len(RESULTS) - len(failed)} of {len(RESULTS)} checks passed.")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
