#!/usr/bin/env python3
"""
Browser test of choosing a record on the hub's maps and lists (version 1.2
audits), and of the printed tabs. The test serves site/ on a free local port
and checks:
  1. the card a map opens for a clicked record: every county on the Overview
     and on Drought, every lake, gage and well on the Overview, at both
     desktop sizes and on a phone; the gages and wells nearest each edge of
     the map on Streamflow and Groundwater, and every lake on Lakes, on a
     phone (on wide screens those three tabs show details beside the map and
     open no card); and the site survey's own map. Each card is whole inside
     the map's frame, its Close button can be pressed, and the map does not
     move. At the desktop sizes it also lies off its record, off the map's
     buttons and scale, and points at the record. On Lakes, all 15 lakes
     clicked one after another are each chosen, Stockton right after Table
     Rock too. A record chosen from the table or by a link closes the card of
     the one chosen before (Drought, and on a phone Lakes and Streamflow);
  2. Drought and Lake groups by keyboard, where the details are far from the
     table: Enter on a county, a group's row or its bar puts the focus on the
     details' title, in the window, and the next Tab stop is a link that
     returns to the same row or bar in the same place; the reading is spoken.
     With no county left by the filters, the link goes to the words that say so.
     A mouse choice on Drought does not scroll the page; on Lake groups it
     brings the group's panel into the window, with a link back to what was
     clicked when that is out of sight now, and moves nothing when the
     panel is there already. A double click there, whose first click scrolls
     the page, chooses the bar or row it was made on;
  3. every data tab and the survey tab on Letter paper: each table has all its
     columns inside the page, no number or word is cut, the charts are there,
     a map's figure says where the map is, no figure is empty, the marks whose
     color is the reading keep it (a browser leaves backgrounds off paper), and
     the survey tab names the page made for printing. Drought takes 9 pages at
     most, and every word and number of its table is in the PDF (read with
     pdftotext, where that program is installed);
  4. one finished survey, run in the page with the live river services refused:
     the survey tab on paper as in 3, with the date of every data file it read
     whole in the PDF; and the cards on the map of the printable report
     (report.html), for its own records and for records at all four edges.
No browser error and no request to another website.

Run from the top folder of the repository (--only runs some of its parts, by
name; --shots saves screenshots):
    python3 tests/ui/test_v12_cards.py [--only cards] [--shots FOLDER]
Exit status 0 means every check passed. Needs Python Playwright with Chromium.
"""

import argparse
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "scripts"))
import ui_check  # noqa: E402  (the shared server and agreement click)
from playwright.sync_api import TimeoutError as PlaywrightTimeout, sync_playwright  # noqa: E402
from test_survey_handoff import LIVE_SERVICES, SURVEY_TIMEOUT_MS, copy_analysis  # noqa: E402

LOAD_MS = 90000   # generous: the test may share a busy machine
PHONE = (390, 844)
DAM = (37.9690, -94.3083)   # a survey point whose 2-mile circle has a dam at its top, close to the map's edge
RESULTS = []
SHOTS = []   # the folder for screenshots, when one is asked for


def shot(page, name):
    if SHOTS:
        page.screenshot(path=str(SHOTS[0] / f"{name}.png"))


def check(name, ok, detail=""):
    RESULTS.append((name, bool(ok)))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok or not detail else "\n    " + str(detail)[:700]), flush=True)
    return bool(ok)


# Keeps every map the page makes, so the test can read the one on screen.
KEEP_MAPS = """
(() => {
  let leaflet;
  window.testMaps = [];
  Object.defineProperty(window, "L", { configurable: true, get: () => leaflet, set(value) {
    leaflet = value;
    value.Map.addInitHook(function () { window.testMaps.push(this); });
  } });
  window.shownMap = () => window.testMaps.find((m) => m.getContainer().clientWidth > 0);
})();
"""

VIEW = "() => { const m = shownMap(), c = m.getCenter(); return [m.getZoom(), c.lat.toFixed(5), c.lng.toFixed(5), m.getPane('mapPane').style.transform]; }"


def open_tab(page, base, tab):
    """Open a tab afresh and wait until its records are on its map."""
    page.goto("about:blank")
    page.goto(f"{base}index.html#/{tab}")
    page.wait_for_timeout(200)
    ui_check.accept_agreement(page)
    page.wait_for_function("""() => { const view = document.querySelector("main > .view:not([hidden])");
        return view && view.querySelector(".at-head__title") && !view.querySelector('[aria-busy="true"], .at-skeleton'); }""", timeout=LOAD_MS)
    page.wait_for_timeout(600)   # the symbols and figure numbers follow on the next frames


# ---- 1. The cards on the maps --------------------------------------------------------------------

# Clicks records on the map in view one after another and gives the names of those whose card is wrong, by what is wrong.
# nearest: 0 for every record, or how many to take along each edge of the map. Without the cards' fading, so that only one
# is there at a time. A card closed by a click on its own record is opened again.
CLICK_RECORDS = """(nearest) => {
  const map = shownMap(), box = (el) => el.getBoundingClientRect();
  const frame = box(map.getContainer());
  const wrong = { none: [], cut: [], unreachable: [], onControl: [], onRecord: [], pointsAway: [], moved: [] };
  const meets = (a, b, by = 0) => a.left < b.right + by && b.left < a.right + by && a.top < b.bottom + by && b.top < a.bottom + by;
  const fades = map._fadeAnimated;
  map._fadeAnimated = false;
  const view = () => `${map.getZoom()} ${map.getCenter()} ${map.getPane("mapPane").style.transform}`;
  const before = view();
  let records = [];
  map.eachLayer((l) => {
    if (!l.getPopup || !l.getPopup() || !l.getElement()) return;
    const b = box(l.getElement()), x = (b.left + b.right) / 2, y = (b.top + b.bottom) / 2;
    if (b.width && x > frame.left && x < frame.right && y > frame.top && y < frame.bottom) records.push({ el: l.getElement(), layer: l, x, y });
  });
  if (nearest) {
    const edges = [(r) => r.y, (r) => -r.y, (r) => r.x, (r) => -r.x];
    records = [...new Set(edges.flatMap((by) => [...records].sort((a, b) => by(a) - by(b)).slice(0, nearest)))];
  }
  for (const r of records) {
    map.closePopup();
    r.el.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: r.x, clientY: r.y }));
    const el = r.layer.getElement();   // a chosen symbol is drawn anew
    const card = map.getContainer().querySelector(".leaflet-popup-content-wrapper");
    if (!card) { wrong.none.push(`record at ${r.x}, ${r.y}`); continue; }
    const name = card.querySelector("p, .leaflet-popup-content").textContent.trim().slice(0, 40);
    const c = box(card), close = box(map.getContainer().querySelector(".leaflet-popup-close-button"));
    if (c.left < frame.left || c.top < frame.top || c.right > frame.right || c.bottom > frame.bottom) wrong.cut.push(name);
    if (close.left < frame.left || close.top < frame.top || close.right > frame.right || close.bottom > frame.bottom) wrong.unreachable.push(name);
    const controls = [...map.getContainer().querySelectorAll(".leaflet-control")].filter((o) => getComputedStyle(o).visibility === "visible").map(box);
    if (controls.some((o) => o.width && meets(o, c))) wrong.onControl.push(name);
    const record = box(el), tip = map.getContainer().querySelector(".leaflet-popup-tip-container");
    if (meets(record, c)) wrong.onRecord.push(name);
    if (tip.hidden || !meets(record, box(tip), 3)) wrong.pointsAway.push(name);
    if (view() !== before) { wrong.moved.push(name); return { count: records.length, wrong }; }
  }
  map.closePopup();
  map._fadeAnimated = fades;
  return { count: records.length, wrong };
}"""
MUST_HOLD = ("none", "cut", "unreachable", "onControl", "moved")   # on any screen; a phone's map may have no room beside a record


def cards_are_whole(page, what, at_least, nearest=0, roomy=True):
    now = page.evaluate(CLICK_RECORDS, nearest)
    wrong = {k: [len(v), v[:3]] for k, v in now["wrong"].items() if v and (roomy or k in MUST_HOLD)}
    words = "whole inside the map, off its buttons" + (", beside its record and pointing at it" if roomy else "")
    check(f"{what}: each of {now['count']} cards is {words}, and the map stays still", now["count"] >= at_least and not wrong, [now["count"], wrong])


def overview_cards(page, base, size, roomy):
    open_tab(page, base, "overview")
    for layer, at_least in (("drought", 115), ("lakes", 13), ("streamflow", 200), ("groundwater", 150)):
        page.select_option("#ov-layer", layer)
        page.wait_for_function("(l) => !document.querySelector(`#ov-table-${l} .hub-loading`) && !document.querySelector(`#ov-table-${l}`).hidden", arg=layer, timeout=LOAD_MS)
        page.wait_for_timeout(400)
        cards_are_whole(page, f"{size}, Overview, {layer}", at_least, roomy=roomy)
        if layer in ("drought", "lakes"):
            page.evaluate("document.querySelector('#ov-map').scrollIntoView({ block: 'center' })")
            page.evaluate("() => { let top; shownMap().eachLayer((l) => { if (l.getPopup && l.getPopup() && l.getElement()) { const y = l.getElement().getBoundingClientRect().top; if (!top || y < top.y) top = { l, y }; } }); top.l.openPopup(); }")
            page.wait_for_timeout(400)
            shot(page, f"overview-{layer}-{size.split()[0]}")


def drought_cards(page, base, size, roomy):
    open_tab(page, base, "drought")
    cards_are_whole(page, f"{size}, Drought", 115, roomy=roomy)
    # A real click on a county at the top of the state, then closer in, where a county is larger than the map.
    page.evaluate("document.querySelector('.view--drought .hub-mapframe').scrollIntoView({ block: 'center' })")
    spot = page.evaluate("() => { const m = shownMap(), b = m.getContainer().getBoundingClientRect(), p = m.latLngToContainerPoint([40.48, -93.0]); return [b.left + p.x, b.top + p.y]; }")   # Putnam County
    before = page.evaluate(VIEW)
    page.mouse.click(*spot)
    page.wait_for_timeout(500)
    shot(page, f"drought-putnam-{size.split()[0]}")
    check(f"{size}, Drought: a click on Putnam County opens its card, and the map stays still",
          "Putnam County" in page.inner_text(".view--drought .hub-pop") and page.evaluate(VIEW) == before, [before, page.evaluate(VIEW)])
    try:   # a real click, which waits in vain if anything covers the button or it is out of the map
        page.click(".view--drought .leaflet-popup-close-button", timeout=5000)
    except PlaywrightTimeout:
        pass
    page.wait_for_timeout(400)
    check(f"{size}, Drought: its Close button closes it", page.locator(".view--drought .hub-pop").count() == 0)
    page.evaluate("() => shownMap().setView([38.6, -92.8], 11, { animate: false })")
    page.wait_for_timeout(400)
    cards_are_whole(page, f"{size}, Drought, zoomed in on one county", 1, roomy=False)


def lakes_in_turn(page, base, size):
    """On a wide screen: no card covers the next lake, so each lake clicked is the one chosen."""
    open_tab(page, base, "lakes")
    title = ".view--lakes .hub-details h3"
    places = page.evaluate("""() => { const all = []; shownMap().eachLayer((l) => { if (l.options.icon && /lk-symbol/.test(l.options.icon.options.className)) {
        const b = l.getElement().getBoundingClientRect(); all.push([(b.left + b.right) / 2, (b.top + b.bottom) / 2]); } }); return all; }""")
    chosen = []
    for place in places:
        page.mouse.click(*place)
        page.wait_for_timeout(120)
        chosen.append(page.inner_text(title))
    check(f"{size}, Lakes: all 15 lakes clicked in turn are each chosen, with no card over the map",
          len(places) == 15 and len(set(chosen)) == 15 and page.locator(".view--lakes .leaflet-popup").count() == 0, chosen)
    at = dict(zip(chosen, places))
    for lake in ("Table Rock Lake", "Stockton Lake"):
        page.mouse.click(*at.get(lake, (1, 1)))
        page.wait_for_timeout(200)
    check(f"{size}, Lakes: Stockton clicked right after Table Rock is chosen", page.inner_text(title) == "Stockton Lake", page.inner_text(title))


# Draws the symbols of a finished survey with the page's own code along all four edges of its map.
RECORDS_AT_EDGES = """() => {
  const map = shownMap(), size = map.getSize();
  const at = (x, y) => { const p = map.containerPointToLatLng([x, y]); return { lat: p.lat, lon: p.lng }; };
  const along = [0.3, 0.5, 0.7].flatMap((s) => [[s * size.x, 14], [s * size.x, size.y - 14], [14, s * size.y], [size.x - 14, s * size.y]]);
  const points = along.map(([x, y]) => ({ ...at(x, y), layer: "obs_well", where: "12.3 miles from the site", name: `INDEPENDENCE 01A, a test well with a long name, ${Math.round(x)}, ${Math.round(y)}` }));
  const view = [map.getCenter(), map.getZoom()];
  drawResults(map, L.layerGroup().addTo(map), { site: [38.5, -92.25], radius_mi: 5, points }, { points: [{ role: "end_use", ...at(size.x / 2, 30), main: false }] });
  map.setView(...view, { animate: false });
}"""


def survey_cards(page, base, size, roomy):
    """The survey's map, before a survey runs."""
    open_tab(page, base, "survey?lat=38.5&lon=-92.25")
    page.evaluate(RECORDS_AT_EDGES)
    page.wait_for_timeout(400)
    cards_are_whole(page, f"{size}, Site survey", 14, roomy=roomy)


def card_left_behind(new_page, base):
    """Choosing another record, from the table or by a link, closes the card of the record clicked on the map before."""
    for (width, height), tab in (((1280, 800), "drought"), (PHONE, "lakes"), (PHONE, "streamflow")):
        page = new_page(width, height)
        open_tab(page, base, tab)
        view, size = f".view--{tab}", f"{width} by {height}, {tab}"
        ids = page.locator(f"{view} .hub-row-button").evaluate_all("(all) => all.map((b) => b.dataset.id)")
        opened = page.evaluate("""() => { const map = shownMap(), frame = map.getContainer().getBoundingClientRect(); map._fadeAnimated = false;
            let at = null;
            map.eachLayer((l) => { if (at || !l.getPopup || !l.getPopup() || !l.getElement()) return; const b = l.getElement().getBoundingClientRect(), x = (b.left + b.right) / 2, y = (b.top + b.bottom) / 2;
              if (b.width && x > frame.left && x < frame.right && y > frame.top && y < frame.bottom) at = [l.getElement(), x, y]; });
            at[0].dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: at[1], clientY: at[2] }));
            return map.getContainer().querySelectorAll(".leaflet-popup").length; }""")
        page.wait_for_timeout(300)
        clicked = page.evaluate("() => location.hash").split("id=")[-1]
        others = [i for i in ids if i != clicked][:2]
        cards_open = f"document.querySelectorAll('{view} .leaflet-popup').length"
        check(f"{size}: a click on the map opens a card", opened == 1 and page.evaluate(cards_open) == 1 and len(others) == 2, [opened, clicked, others])
        page.locator(f'{view} .hub-row-button[data-id="{others[0]}"]').evaluate("(b) => b.click()")
        page.wait_for_timeout(300)
        check(f"{size}: a row chosen after it closes that card", page.evaluate(cards_open) == 0 and others[0] in page.url, page.url)
        page.evaluate("""() => { let at; shownMap().eachLayer((l) => { if (!at && l.getPopup && l.getPopup() && l.getElement()) at = l; }); at.fire("click", { latlng: at.getLatLng ? at.getLatLng() : at.getBounds().getCenter() }); }""")
        page.wait_for_timeout(300)
        again = page.evaluate(cards_open)
        page.evaluate("(to) => { location.hash = to; }", f"#/{tab}?id={others[1]}")
        page.wait_for_timeout(500)
        check(f"{size}: a link to another record closes the card too", again == 1 and page.evaluate(cards_open) == 0, [again, page.url])
        shot(page, f"card-left-{tab}-{width}")
        page.context.close()


def cards(new_page, base):
    for width, height in [*ui_check.SIZES, PHONE]:
        roomy = width > 1100
        size = f"{width} by {height}"
        page = new_page(width, height)
        overview_cards(page, base, size, roomy)
        drought_cards(page, base, size, roomy)
        survey_cards(page, base, size, roomy)
        if roomy:
            lakes_in_turn(page, base, size)
        else:
            for tab, at_least, nearest in (("lakes", 15, 0), ("streamflow", 15, 6), ("groundwater", 15, 6)):
                open_tab(page, base, tab)
                cards_are_whole(page, f"{size}, {tab}", at_least, nearest, roomy=False)
        page.context.close()


# ---- 2. Drought and Lake groups by keyboard ------------------------------------------------------------

FOCUS = """() => {
  const el = document.activeElement, b = el.getBoundingClientRect();
  return { id: el.id, text: el.textContent.trim(), record: el.dataset.id || null, top: Math.round(b.top), scroll: Math.round(window.scrollY),
    seen: b.width > 0 && b.top >= 0 && b.bottom <= window.innerHeight && b.left >= 0 && b.right <= window.innerWidth,
    links: document.querySelectorAll(".hub-way-back").length,
    spoken: [...document.querySelectorAll('[aria-live="polite"]')].map((e) => e.textContent).join(" ") };
}"""


def there_and_back(page, what, button, title_id, link, name, reading):
    """Enter on a button chooses its record: to the details' title, and back by the link after it."""
    page.evaluate("(css) => { const b = document.querySelector(css); b.scrollIntoView({ block: 'center' }); b.focus({ preventScroll: true }); }", button)
    before = page.evaluate(FOCUS)
    page.keyboard.press("Enter")
    page.wait_for_timeout(400)
    now = page.evaluate(FOCUS)
    check(f"{what}: Enter puts the focus on the title of its details, in the window", now["id"] == title_id and now["text"] == name and now["seen"], now)
    said = [f"{name} selected.", *reading]
    check(f"{what}: its name and reading are spoken, and no panel that has no such name", all(w in now["spoken"] for w in said) and "Details panel" not in now["spoken"], [said, now["spoken"]])
    page.keyboard.press("Tab")
    now = page.evaluate(FOCUS)
    if not check(f"{what}: the next Tab stop is \"{link}\", in sight", now["text"] == link and now["seen"], now):
        return
    shot(page, "-".join(what.replace(",", "").split()))
    page.keyboard.press("Enter")
    page.wait_for_timeout(200)
    now = page.evaluate(FOCUS)
    check(f"{what}: it returns to the same button, in the same place", now["record"] == before["record"] and abs(now["top"] - before["top"]) <= 2, [before, now])


def category(county):
    """How the tab's words for a county's main drought category begin: "None." or "D2 "."""
    return "None." if county["dm_class"] < 0 else f"D{county['dm_class']} "


def double_clicks(page, size):
    """Each bar, and two rows of the table, double-clicked: the one under the first click is chosen, though the page scrolls between the two."""
    chosen = "() => [...document.querySelectorAll('.lg-bar[aria-pressed=\"true\"]')].map((b) => b.dataset.id).join()"
    place = "([css, i]) => { const el = document.querySelectorAll(css)[i]; window.scrollTo(0, 0); let b = el.getBoundingClientRect(); if (b.bottom > window.innerHeight) { window.scrollBy(0, b.bottom - window.innerHeight + 20); b = el.getBoundingClientRect(); } return [b.left + 30, (b.top + b.bottom) / 2, el.dataset.id, window.scrollY]; }"
    for what, css, every in (("bar", ".lg-bar", 1), ("row of the table", "#groups-table .hub-row-button", 6)):
        wrong, moved = [], 0
        for i in range(0, page.locator(css).count(), every):
            x, y, group, scroll = page.evaluate(place, [css, i])
            page.mouse.dblclick(x, y)
            page.wait_for_timeout(150)
            moved += page.evaluate("window.scrollY") != scroll
            got = page.evaluate(chosen)
            if got != group or "#/groups" not in page.url:
                wrong.append([group, got, page.url.split("#")[-1]])
        check(f"{size}, Lake groups: a double click on a {what} chooses the group under its first click, also when that scrolls the page", moved and not wrong, [moved, wrong])


def percent(value):
    return "not available" if value is None else f"{value:.1f}%"


def keyboard(new_page, base):
    counties = json.loads((REPO / "site/data/drought_by_county.json").read_text(encoding="utf-8"))["data"]
    hickory = next(c for c in counties.values() if c["county_name"] == "Hickory County")
    dry = next((fips for fips, c in counties.items() if c["dm_class"] == -1), None)
    together = {(c["climate_division"], c["dm_class"]) for c in counties.values()}
    division, dm_class = next((d, str(k)) for d in sorted({d for d, _ in together}) for k in sorted({k for _, k in together}) if (d, k) not in together)
    groups = json.loads((REPO / "site/data/lake_groups.json").read_text(encoding="utf-8"))["data"]
    for width, height in [*ui_check.SIZES, PHONE]:
        size = f"{width} by {height}"
        page = new_page(width, height)

        open_tab(page, base, "drought")
        row = '#drought-table .hub-row-button[data-id="29085"]'   # Hickory County
        there_and_back(page, f"{size}, Drought, Hickory County", row, "drought-details-title", "Back to the table", "Hickory County", [f"Main drought category: {category(hickory)}", f"D1 to D4: {percent(hickory['d1_d4_pct'])}"])
        # The link's row is gone once a filter hides the county: then the table's first row.
        if page.locator(".view--drought .hub-filters__toggle").is_visible():   # a phone folds the filters away
            page.click(".view--drought .hub-filters__toggle")
        page.select_option("#drought-filter-division", index=1)
        page.evaluate("document.querySelector('.hub-way-back')?.focus()")
        page.keyboard.press("Enter")
        now = page.evaluate(FOCUS)
        check(f"{size}, Drought: with the county filtered out, the link goes to the table's first row", now["record"] and now["seen"], now)
        # A division and a category that no county has together: no row is left, and the words in the table's place take the focus.
        page.select_option("#drought-filter-division", division)
        page.select_option("#drought-filter-category", dm_class)
        page.evaluate("document.querySelector('.hub-way-back')?.focus()")
        page.keyboard.press("Enter")
        now = page.evaluate(FOCUS)
        check(f"{size}, Drought: with no county left ({division}, category {dm_class}), the link goes to the words that say so, in the window",
              page.locator("#drought-table .hub-row-button").count() == 0 and now["text"].startswith("No counties match these filters.") and now["seen"], now)
        shot(page, f"drought-no-county-{width}")
        page.click(".view--drought .hub-clear")
        # A mouse choice: the page stays where it is and the keyboard's link back is gone.
        page.evaluate("document.querySelector('#drought-table [data-id=\"29215\"]').scrollIntoView({ block: 'center' })")   # Texas County
        page.wait_for_timeout(100)
        before = page.evaluate("() => [window.scrollY, document.querySelector('#drought-table .hub-row-button[data-id=\"29215\"]').getBoundingClientRect().top]")
        page.click('#drought-table .hub-row-button[data-id="29215"]')
        page.wait_for_timeout(400)
        after = page.evaluate("() => [window.scrollY, document.querySelector('#drought-table .hub-row-button[data-id=\"29215\"]').getBoundingClientRect().top]")
        now = page.evaluate(FOCUS)
        # The row grows by the link "See its details" under the name, which may move the name 2 px in it. On a phone the details
        # are above the table, so the page follows the row (components.js, select).
        still = abs(before[1] - after[1]) <= 2 and (width <= 1100 or before[0] == after[0])
        check(f"{size}, Drought: a mouse choice leaves the row under the pointer, speaks the reading and leaves no link back to the table", still and now["links"] == 0 and "Texas County selected." in now["spoken"], [before, after, now])

        # A county with no drought at all: the words say what there is none of. (After the mouse choice, as its shorter details change the page's height.)
        if dry:
            page.evaluate("(id) => document.querySelector(`#drought-table .hub-row-button[data-id=\"${id}\"]`).focus()", dry)
            page.keyboard.press("Enter")
            page.wait_for_timeout(300)
            now = page.evaluate(FOCUS)
            check(f"{size}, Drought: for a county with no drought the words say \"Main drought category: None.\"", f"{counties[dry]['county_name']} selected. Main drought category: None." in now["spoken"], now["spoken"])

        for place, css, link in (("row", "#groups-table .hub-row-button", "Back to the table"), ("bar", ".lg-bar", "Back to the bars")):
            open_tab(page, base, "groups")
            group = groups[3]
            there_and_back(page, f"{size}, Lake groups, the {place} of {group['group_name']}", f'{css}[data-id="{group["group_id"]}"]', "groups-details-title", link,
                           group["group_name"], [f"Percent full: {percent(group['pct_full'])}", f"A year ago: {percent(group['lb_1yr'])}"])
        open_tab(page, base, "groups")
        title = "() => { const b = document.querySelector('#groups-details-title').getBoundingClientRect(); return [b.top >= 0 && b.bottom <= window.innerHeight, window.scrollY]; }"
        page.evaluate("document.querySelector('.lg-bar').scrollIntoView({ block: 'center' })")
        page.locator(".lg-bar").first.click()
        page.wait_for_timeout(300)
        seen, scroll = page.evaluate(title)
        check(f"{size}, Lake groups: a mouse choice of a bar brings the title of its panel into the window", seen, page.evaluate(FOCUS))
        shot(page, f"groups-mouse-{width}")
        bar = page.evaluate("() => [...document.querySelectorAll('.lg-bar')].map((b) => b.getBoundingClientRect()).filter((b) => b.top > 0 && b.bottom < window.innerHeight).map((b) => [b.left + 20, b.top + 8]).pop() || null")
        if bar:
            page.mouse.click(*bar)
            page.wait_for_timeout(300)
            check(f"{size}, Lake groups: a second choice, with the panel in the window, moves nothing", page.evaluate(title) == [True, scroll], [scroll, page.evaluate(title)])
        # A row clicked far under the panel: the page goes to the panel, and a link in sight returns to the row where it was.
        row = '#groups-table .hub-row-button[data-id="district_mvs"]'
        open_tab(page, base, "groups")
        page.evaluate("(css) => document.querySelector(css).scrollIntoView({ block: 'center' })", row)
        before = page.evaluate("(css) => document.querySelector(css).getBoundingClientRect().top", row)
        page.click(row)
        page.wait_for_timeout(300)
        link = page.evaluate("() => { const a = document.querySelector('.hub-way-back'), b = a && a.getBoundingClientRect(); return a && [a.textContent, b.top > 0 && b.bottom < window.innerHeight && b.left >= 0]; }")
        check(f"{size}, Lake groups: a mouse choice of a row shows \"Back to the table\" in the panel", page.evaluate(title)[0] and link == ["Back to the table", True], link)
        shot(page, f"groups-mouse-row-{width}")
        if link:
            page.click(".hub-way-back")
            page.wait_for_timeout(200)
            after = page.evaluate("(css) => [document.querySelector(css).getBoundingClientRect().top, document.activeElement.matches(css)]", row)
            check(f"{size}, Lake groups: and it returns to that row, in the same place", abs(after[0] - before) <= 2 and after[1], [before, after])
        double_clicks(page, size)
        page.context.close()


# ---- 3. The tabs on paper --------------------------------------------------------------------------------

PORTRAIT, LANDSCAPE = 701, 940   # Letter less its margins (0.6 in each side), in CSS pixels

# What the open tab would print, laid out at the paper's width.
ON_PAPER = """() => {
  const view = document.querySelector("main > .view:not([hidden])"), width = document.documentElement.clientWidth;
  const seen = (el) => el.offsetWidth > 0 && el.offsetHeight > 0;
  const after = (el, part) => getComputedStyle(el, part).content;
  const cut = [], off = [];
  // A list set in two columns: its table must fit one of them, or it runs over the other.
  for (const box of [...view.querySelectorAll(".table-wrap")].filter(seen)) {
    const s = getComputedStyle(box), n = Number(s.columnCount) || 1, table = box.querySelector("table");
    const room = (box.clientWidth - (n - 1) * (parseFloat(s.columnGap) || 0)) / n;
    if (n > 1 && table.getClientRects()[0].width > room + 1) cut.push(`${table.className || table.id}: ${Math.round(table.getClientRects()[0].width)} px wide in a column of ${Math.round(room)}`);
  }
  for (const table of [...view.querySelectorAll("table")].filter(seen)) {
    for (const cell of table.querySelectorAll("th, td")) {
      if (!cell.textContent.trim()) continue;   // a symbol, or a column with no words
      if (!seen(cell)) { off.push(`${table.id}: ${cell.textContent.trim().slice(0, 30)}`); continue; }
      const words = document.createRange();
      words.selectNodeContents(cell);
      const w = words.getBoundingClientRect(), box = cell.getBoundingClientRect();
      if (box.right > width + 1 || (!cell.querySelector(".visually-hidden") && (w.right > box.right + 1 || w.left < box.left - 1))) cut.push(`${table.id}: ${cell.textContent.trim().slice(0, 30)}`);
    }
  }
  return { cut, off, tables: [...view.querySelectorAll("table")].filter(seen).length,
    charts: [...view.querySelectorAll(".hub-chart")].map((c) => { const svg = c.querySelector(".hub-chart__plot svg").getBoundingClientRect(); return [Math.round(svg.width), Math.round(svg.height)]; }),
    maps: [...view.querySelectorAll(".hub-mapframe")].filter(seen).length,
    figures: [...view.querySelectorAll(".at-figure")].filter(seen).map((f) => ({ words: f.innerText.trim(), made: [after(f, "::before"), ...[...f.querySelectorAll(":scope > .at-caption")].map((c) => after(c, "::after"))].join(" "), parts: [...f.children].filter((c) => seen(c) && !c.matches(".at-caption, .visually-hidden")).length })) };
}"""


def pdf_words(page):
    """The page printed to Letter: how many pages, and its words (None where pdftotext is not installed)."""
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "tab.pdf"
        page.pdf(path=str(path), format="Letter", prefer_css_page_size=True)
        pages = len(re.findall(rb"/Type\s*/Page\b(?!s)", path.read_bytes()))
        if not shutil.which("pdftotext"):
            return pages, None
        return pages, " ".join(subprocess.run(["pdftotext", "-layout", str(path), "-"], capture_output=True, text=True, check=True).stdout.split())


# The marks of a tab that are drawn with a background: a browser prints those only where the page says "exact".
MARKS = {"drought": [".hub-bar-fill"], "lakes": [".lk-strip__now", ".lk-strip__then"], "groups": [".lg-bar__fill", ".lg-bar__then", ".lg-legend__bar", ".lg-legend__dot"], "overview": [".at-key__bar i"]}
COLORED = """(marks) => { const view = document.querySelector("main > .view:not([hidden])"), seen = (el) => el.getClientRects().length > 0;
  const exact = (el) => getComputedStyle(el).printColorAdjust === "exact";
  return [marks.filter((m) => ![...view.querySelectorAll(m)].some(seen)), [...new Set([...view.querySelectorAll([...marks, '[style*="background"]'].join())].filter((el) => seen(el) && !exact(el)).map((el) => el.className || el.tagName))]]; }"""


def on_paper(page, tab, width, charts, tables=1, where="The map is on the screen version."):
    """The checks of an open tab laid out at the paper's width."""
    page.emulate_media(media="print")
    page.set_viewport_size({"width": width, "height": 900})
    page.wait_for_timeout(300)
    now = page.evaluate(ON_PAPER)
    check(f"{tab} on paper: every column of its tables is inside the page and nothing in them is cut", not now["cut"] and not now["off"] and now["tables"] >= tables, [now["tables"], len(now["cut"]), now["cut"][:5], now["off"][:5]])
    check(f"{tab} on paper: its charts are there, at the paper's width", len(now["charts"]) == charts and all(w > 600 and h > 120 for w, h in now["charts"]), now["charts"])
    empty = [f for f in now["figures"] if not f["parts"] and "screen version" not in f["made"] and "Open printable report" not in f["made"]]
    says = " ".join(f["made"] for f in now["figures"])
    check(f"{tab} on paper: no figure is empty" + (f", and one says: {where}" if where else ""), not empty and not now["maps"] and (not where or says.count(where) == 1), [empty, says])
    missing, plain = page.evaluate(COLORED, MARKS.get(tab, []))
    check(f"{tab} on paper: every mark whose color is the reading keeps it", not missing and not plain, [missing, plain])


PRINT_IT = "To print this survey, use Open printable report."


def paper(new_page, base):
    page = new_page(1280, 800)
    for tab, width in (("drought", PORTRAIT), ("streamflow", LANDSCAPE), ("groundwater", LANDSCAPE), ("lakes", PORTRAIT), ("groups", PORTRAIT), ("overview", PORTRAIT), ("survey", PORTRAIT)):
        charts = 0
        page.emulate_media(media="screen")
        page.set_viewport_size({"width": 1280, "height": 800})
        open_tab(page, base, tab)
        if tab not in ("overview", "survey"):   # with a record chosen, and its chart drawn
            # The published chart files are not in the repository, so a copy may lack them; drought's chart is always there.
            saved = {"streamflow": "gages", "groundwater": "wells", "lakes": "lakes"}.get(tab)
            files = {f.stem for f in (REPO / "site/data/history" / saved).glob("*.json")} if saved else set()
            rows = page.evaluate("(css) => [...document.querySelectorAll(css)].map((b) => b.dataset.id)", f"#{tab}-table .hub-row-button")
            charts = 1 if tab == "drought" or files else 0
            row = next((r for r in rows if r in files), rows[0])
            page.click(f'#{tab}-table .hub-row-button[data-id="{row}"]')
            if charts:
                page.wait_for_selector("main > .view:not([hidden]) .hub-chart__plot svg", timeout=LOAD_MS)
            page.wait_for_timeout(500)
        if tab == "drought":
            cells = page.evaluate("() => [...document.querySelectorAll('#drought-table tbody :is(th, td)')].map((c) => { const cell = c.cloneNode(true); cell.querySelector('.hub-see-details')?.remove(); return cell.textContent.trim().split(/\\s+/); }).flat()")   # that link is for the screen only
            page.emulate_media(media="print")
            pages, words = pdf_words(page)
            check("Drought on paper: 9 pages at most", 0 < pages <= 9, pages)
            if words is not None:
                lost = sorted(set(cells) - set(words.split()))
                check("Drought on paper: every word and number of the county table is in the PDF", len(cells) > 1000 and not lost, lost[:20])
                on_pages = words.count("Main drought category")   # once in the county's facts
                check("Drought on paper: the table's headers are on each of its pages", on_pages >= 4, on_pages)
        on_paper(page, tab, width, charts, tables=0 if tab == "survey" else 1, where={"survey": PRINT_IT, "groups": None}.get(tab, "The map is on the screen version."))
    page.context.close()


# ---- 4. A finished survey: its tab on paper, and the cards on the report's map ---------------------------

DATE = re.compile(r"(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}, \d{4}")


def finished_survey(new_page, base):
    copy_analysis()
    page = new_page(1280, 800)
    page.route(lambda url: any(host in url for host in LIVE_SERVICES), lambda route: route.abort())   # the test never depends on them
    open_tab(page, base, f"survey?lat={DAM[0]}&lon={DAM[1]}")
    page.fill("#gpd", "1,000,000")
    page.select_option("#radius", "2")
    page.click("#run")
    page.wait_for_selector("#report:not([hidden])", timeout=SURVEY_TIMEOUT_MS)
    page.wait_for_timeout(1000)
    page.evaluate("document.querySelectorAll('.view--survey details').forEach((d) => { d.open = true; })")
    dates = [d for text in page.locator(".view--survey .dates-table td").all_inner_texts() for d in DATE.findall(text)]
    page.emulate_media(media="print")
    pages, words = pdf_words(page)
    if words is not None:
        printed = DATE.findall(words)
        lost = {d: [dates.count(d), printed.count(d)] for d in set(dates) if printed.count(d) < dates.count(d)}
        check(f"A finished survey on paper: each of the {len(dates)} dates in the list of data files is whole in the PDF", len(dates) > 15 and not lost, lost)
    on_paper(page, "a finished survey", PORTRAIT, 0, tables=10, where=PRINT_IT)
    page.emulate_media(media="screen")

    for width, height in [(1280, 800), PHONE]:
        size = f"{width} by {height}"
        page.set_viewport_size({"width": width, "height": height})
        page.goto(f"{base}report.html")
        page.wait_for_selector("#app-ready", state="attached", timeout=LOAD_MS)
        ui_check.accept_agreement(page)
        page.wait_for_timeout(1500)   # the state line and the fonts move the map's view
        cards_are_whole(page, f"{size}, the printable report's map, its own records", 2, roomy=False)
        page.evaluate("() => { const map = shownMap(); map.getContainer().scrollIntoView({ block: 'center' }); map.eachLayer((l) => { if (l.getPopup && l.getPopup() && /Dam/.test(l.getPopup().getContent())) l.openPopup(); }); }")
        page.wait_for_timeout(400)
        shot(page, f"report-map-{width}")
        page.evaluate(RECORDS_AT_EDGES)
        page.wait_for_timeout(300)
        cards_are_whole(page, f"{size}, the printable report's map, with records at its edges", 14, roomy=False)
    page.context.close()


PARTS = {"cards": cards, "one_card": card_left_behind, "keyboard": keyboard, "paper": paper, "survey": finished_survey}


def main(argv=None):
    parser = argparse.ArgumentParser(description="Browser test of records chosen on the hub's maps and lists.")
    parser.add_argument("--only", nargs="+", choices=list(PARTS), default=list(PARTS))
    parser.add_argument("--shots", type=Path)
    options = parser.parse_args(argv)
    if options.shots:
        options.shots.mkdir(parents=True, exist_ok=True)
        SHOTS.append(options.shots)
    server = ui_check.serve()
    base = f"http://127.0.0.1:{server.server_address[1]}/"
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch()

        def new_page(width, height):
            context = browser.new_context(viewport={"width": width, "height": height})
            context.route(lambda url: not url.startswith((base, "data:", "blob:")), lambda route: (errors.append("outside: " + route.request.url[:100]), route.abort()))
            context.add_init_script(KEEP_MAPS)
            page = context.new_page()
            page.on("pageerror", lambda e: errors.append(f"page error: {e}"))
            return page

        for name in options.only:
            PARTS[name](new_page, base)
        check("no browser error and no request to another website", not errors, errors[:5])
        browser.close()
    server.shutdown()
    failed = [name for name, ok in RESULTS if not ok]
    print(f"\n{len(RESULTS) - len(failed)} of {len(RESULTS)} checks passed.")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
