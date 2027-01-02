#!/usr/bin/env python3
"""
Browser test of fixes on the Streamflow and Groundwater tabs made after the first review of version 1.2.

  boxes   a click on a big river's box, anywhere on it, chooses the gage the box names (Streamflow, and the Overview's
          boxes of the same kind), never a gage under the box; so does a click on the middle of its ring. The map holds.
  wheel   over the long table the wheel follows the maps' rule: a page scroll passes over the table, also with pauses
          and with the pointer moving; after the pointer has rested there half a second, or at once after a press, the
          wheel scrolls the table. A turn sideways is always the table's. Every record keeps its row, and a sort made
          from the middle of the table shows its first rows. The list under the Overview's map and Drought's table follow
          the same rule.
  far     where the details are far above the table (1024 px, a phone): a choice made by keyboard goes to the details
          and back, and a click leaves a link to them under the name. Every choice speaks the reading. (Also Lakes.)
          On Drought, where the details are above the table at every width, a click leaves the same link.
  rail    beside the map the rail's last line is never cut through by the rule at its foot; the rail's words end where
          the page's do; beside the table it is as tall as the window; a row chosen with the page at its foot shows
          its name and reading; a click on the map made before the table is drawn is not lost.
  asked   "Ask next" and the tabs: a link to Lakes, Streamflow or Groundwater opens the column beside the map at its top,
          also for the record already chosen, and Back finds it where it was; a general question about the rivers shows
          every gage, also after a question that filtered them.
  words   the head says how new the latest readings are; the captions say how many gages have another day's flow; the
          search knows counties; the card names the stage and its note says what it is; straight quotes.
  paper   the long tables on paper: fewer pages, with no controls.
  phone   the first number of each row stands beside its name; the caption names no boxes that are not there.

Run from the top folder of the repository:
    python3 tests/ui/test_v12_stream.py [--only PART[,PART]] [--shots DIR]
Prints PASS or FAIL per check. Exit status 0 means every check passed. Needs Python Playwright with Chromium.
"""

import argparse
import json
import re
import sys
from datetime import date, datetime
from io import BytesIO
from pathlib import Path
from zoneinfo import ZoneInfo

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "scripts"))
import ui_check  # noqa: E402  (the shared server and agreement click)
from playwright.sync_api import sync_playwright  # noqa: E402
from test_v12_cards import FOCUS, RESULTS, check, pdf_words, there_and_back  # noqa: E402

LOAD_MS = 90000   # generous: the test may share a busy machine
SHOTS = None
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
# The open tab has its data and its table.
READY = """() => { const v = document.querySelector("main > .view:not([hidden])");
  return v && !v.querySelector('[aria-busy="true"], .at-head .at-skeleton'); }"""
VIEW_OF_MAP = """() => { const m = window.testMaps.find((m) => m.getContainer().isConnected && m.getContainer().clientWidth); const c = m.getCenter();
  return [c.lat, c.lng, m.getZoom()].map((v) => v.toFixed(6)).join(" "); }"""


def read(name):
    return json.loads((REPO / "site/data" / name).read_text(encoding="utf-8"))


GAGE = {f["properties"]["id"]: f["properties"] for f in read("streamgages.geojson")["features"]}


def shot(page, name):
    if SHOTS:
        page.screenshot(path=str(SHOTS / f"{name}.png"))


def visit(browser, base, errors, address, size=(1440, 900), script=None):
    """A new window on one address, past the agreement box. script: runs in the page before its own."""
    context = browser.new_context(viewport={"width": size[0], "height": size[1]}, service_workers="block")
    context.route(lambda url: not url.startswith(base), lambda route: (errors.append("outside: " + route.request.url[:100]), route.abort()))
    context.add_init_script(KEEP_MAPS)
    if script:
        context.add_init_script(script)
    page = context.new_page()
    page.on("pageerror", lambda e: errors.append(f"page error: {e}"))
    page.goto(f"{base}index.html#/{address}")
    page.wait_for_timeout(300)
    ui_check.accept_agreement(page)
    page.wait_for_function(READY, timeout=LOAD_MS)
    page.wait_for_timeout(1000)
    return page


RIVER_GAGES = {"Missouri River at Kansas City": "USGS-06893000", "Missouri River at Hermann": "USGS-06934500",
               "Mississippi River at St. Louis": "USGS-07010000", "Mississippi River at New Madrid": "USGS-07024175"}
# Each river box: its words, its box, the middle of its ring.
BOXES = """() => [...document.querySelectorAll("main > .view:not([hidden]) .at-maplabel--callout")].filter((el) => el.checkVisibility()).map((el) => {
  const r = el.getBoundingClientRect(), ring = el.parentElement.querySelector(".at-maplabel__ring").getBoundingClientRect();
  return { name: el.firstElementChild.textContent, left: r.left, top: r.top, width: r.width, height: r.height, ring: [ring.left + ring.width / 2, ring.top + ring.height / 2] }; })"""


def boxes(browser, base, errors):
    for size in ui_check.SIZES:
        for tab, count in (("streamflow", 4), ("overview", 3)):
            page = visit(browser, base, errors, tab, size)
            at = f"{tab} at {size[0]}"
            found = page.evaluate(BOXES)
            check(f"{at}: {count} river boxes", len(found) == count and all(b["name"] in RIVER_GAGES for b in found), [b["name"] for b in found])
            held = page.evaluate(VIEW_OF_MAP)
            # What is chosen now: the gage in the address (Streamflow) or the record whose card is open (Overview).
            chosen = """() => document.querySelector("main > .view:not([hidden])").id === "view-overview"
              ? (document.querySelector(".ov-pop__link a") || { href: "" }).href.split("id=")[1] || null : new URLSearchParams(location.hash.split("?")[1]).get("id")"""
            for b in found:
                want, wrong = RIVER_GAGES[b["name"]], []
                places = [(b["left"] + b["width"] * (i + 0.5) / 5, b["top"] + b["height"] * (0.25 if i % 2 else 0.75)) for i in range(5)]
                for x, y in [*places, b["ring"]]:
                    page.evaluate("""() => { const back = document.querySelector("main > .view:not([hidden]) :is(.hub-back, .leaflet-popup-close-button)"); if (back && back.checkVisibility()) back.click(); }""")
                    page.wait_for_timeout(350)   # a closed card fades out first
                    page.mouse.click(x, y)
                    page.wait_for_timeout(250)
                    got = page.evaluate(chosen)
                    if got != want:
                        wrong.append([round(x), round(y), got, GAGE.get(got, {}).get("name")])
                check(f"{at}: five places on the box of the {b['name']}, and the middle of its ring, choose that gage", not wrong, wrong)
            check(f"{at}: and the map holds still", page.evaluate(VIEW_OF_MAP) == held)
            shot(page, f"boxes-{tab}-{size[0]}")
            page.context.close()


TABLE = """() => { const view = document.querySelector("main > .view:not([hidden])"), box = view.querySelector(".hub-tablebox .hub-table-wrap"), r = box.getBoundingClientRect();
  return { page: window.scrollY, room: document.documentElement.scrollHeight - window.innerHeight, table: box.scrollTop, side: box.scrollLeft, rows: box.querySelectorAll("tbody tr").length,
    left: r.left, top: r.top, bottom: r.bottom, under: box.matches(":hover") }; }"""


def wheel(browser, base, errors):
    for tab, file, size in (("streamflow", "streamgages.geojson", (1280, 800)), ("groundwater", "obs_wells.geojson", (1440, 900))):
        page = visit(browser, base, errors, tab, size)
        records = sum(f["properties"].get("active") is not False for f in read(file)["features"])
        now = lambda: page.evaluate(TABLE)   # noqa: E731
        # The table's top edge in the middle of the window, and the pointer above it, over the map's caption.
        page.evaluate("() => { const box = document.querySelector('main > .view:not([hidden]) .hub-tablebox .hub-table-wrap'); window.scrollBy({ top: box.getBoundingClientRect().top - innerHeight / 2, behavior: 'instant' }); }")
        page.wait_for_timeout(700)
        first = now()
        x, y = first["left"] + 200, first["top"] - 45
        page.mouse.move(x, y)
        # What the table hears, for a failure's detail: the event, its time, whether it can be held back, the page's and the table's scroll.
        page.evaluate("""() => { window.heard = []; const box = document.querySelector('main > .view:not([hidden]) .hub-tablebox .hub-table-wrap');
          for (const type of ["wheel", "pointerenter", "pointerleave", "scroll"]) box.addEventListener(type, (e) => window.heard.push([type, Math.round(e.timeStamp), Math.round(performance.now()), e.cancelable, Math.round(scrollY), box.scrollTop].join(" ")), { passive: true, capture: true }); }""")
        for turn in range(6):
            page.mouse.wheel(0, 60)
            page.wait_for_timeout(150)   # a pause, shorter than the rest that wakes the table (also on a busy machine)
            page.mouse.move(x + 15 * (turn % 2), y)
        page.wait_for_timeout(450)
        after, heard = now(), page.evaluate("window.heard")
        turns = sum(line.startswith("wheel") for line in heard)
        check(f"{tab}: a page scroll passes over the table, with pauses and with the pointer moving ({turns} turns on it)", after["table"] == 0 and turns >= 3 and after["page"] >= first["page"] + 340, [first["page"], after["page"], after["table"], heard])
        # Small steps, as a trackpad sends them, just after the pointer reaches the table: the page follows them to the pixel.
        page.mouse.move(2, y)
        page.evaluate("() => window.scrollBy({ top: -200, behavior: 'instant' })")
        page.wait_for_timeout(700)
        before = now()
        page.mouse.move(x, before["top"] + 120)
        for _ in range(10):
            page.mouse.wheel(0, 6)
            page.wait_for_timeout(16)
        page.wait_for_timeout(100)
        after = now()
        check(f"{tab}: a trackpad's small steps scroll the page over the table to the pixel", after["page"] - before["page"] == 60 and after["table"] == 0, [before, after])
        page.mouse.move(x, after["top"] + 160)
        page.wait_for_timeout(900)
        rested = now()
        page.mouse.wheel(0, 100)
        page.wait_for_timeout(500)
        after = now()
        check(f"{tab}: after the pointer rests on the table, the wheel scrolls the table and the page holds still", after["table"] >= rested["table"] + 90 and after["page"] == rested["page"], [rested, after])
        page.mouse.move(2, y)
        page.wait_for_timeout(60)
        page.mouse.move(x, after["top"] + 160)
        page.mouse.wheel(0, -60)
        page.wait_for_timeout(450)
        left = now()
        check(f"{tab}: leaving the table gives the wheel back to the page", left["table"] == after["table"] and left["page"] < after["page"], [after, left])
        page.mouse.move(2, y)
        page.wait_for_timeout(60)
        page.mouse.move(x, left["top"] + 160)
        page.mouse.wheel(80, 0)
        page.wait_for_timeout(400)
        side = now()
        check(f"{tab}: a turn sideways is the table's at once", side["side"] >= 70 and side["page"] == left["page"], [left, side])
        page.mouse.move(2, y)
        page.wait_for_timeout(60)
        page.mouse.click(x, side["top"] + 160)
        page.wait_for_timeout(60)
        pressed = now()
        page.mouse.wheel(0, 100)
        page.wait_for_timeout(400)
        after = now()
        check(f"{tab}: a press on a row gives the wheel to the table at once", after["table"] > pressed["table"] and after["page"] == pressed["page"], [pressed, after])
        check(f"{tab}: every record still has its row", after["rows"] == records > 300, [after["rows"], records])
        # A sort made from the middle of the table.
        page.evaluate("() => { const box = document.querySelector('main > .view:not([hidden]) .hub-tablebox .hub-table-wrap'); box.scrollTop = box.scrollHeight / 2; }")
        page.wait_for_timeout(200)
        middle = now()
        at = page.locator(f"#view-{tab} .hub-tablebox .hub-sort").nth(1).bounding_box()
        page.mouse.click(at["x"] + at["width"] - 20, at["y"] + 10)
        page.wait_for_timeout(300)
        after = now()
        check(f"{tab}: a sort made from the middle of the table shows its first rows, and the page holds still", middle["table"] > 5000 and after["table"] == 0 and after["page"] == middle["page"], [middle, after])
        page.context.close()


# The open tab's table of records, by its middle from left to right.
PASSED = """() => { const box = [...document.querySelectorAll("main > .view:not([hidden]) .hub-table-wrap")].find((b) => b.checkVisibility() && b.scrollHeight > b.clientHeight + 200), r = box.getBoundingClientRect();
  return { page: scrollY, table: box.scrollTop, x: (r.left + r.right) / 2, top: r.top, bottom: r.bottom }; }"""


def wheel_past(browser, base, errors):
    for tab in ("overview", "drought"):
        for size in ui_check.SIZES:
            page = visit(browser, base, errors, tab, size)
            at, now = f"{tab} at {size[0]}", lambda: page.evaluate(PASSED)
            page.evaluate("(by) => window.scrollBy({ top: by, behavior: 'instant' })", now()["top"] - size[1] + 120)   # only its first rows in the window
            page.wait_for_timeout(700)
            first = now()
            page.mouse.move(first["x"], size[1] / 2)
            for _ in range(8):   # until the table has gone by under the pointer
                page.mouse.wheel(0, 100)
                page.wait_for_timeout(150)
            page.wait_for_timeout(450)
            after = now()
            check(f"{at}: one page scroll passes over the table, and no turn of the wheel is the table's", after["table"] == 0 and after["page"] == first["page"] + 800 and first["top"] > size[1] / 2 > after["top"], [first, after])
            page.evaluate("(by) => window.scrollBy({ top: by, behavior: 'instant' })", after["top"] - 100)
            page.mouse.move(first["x"], 300)
            page.wait_for_timeout(900)
            rested = now()
            page.mouse.wheel(0, 100)
            page.wait_for_timeout(500)
            after = now()
            check(f"{at}: after the pointer rests on it, the wheel scrolls the table and the page holds still", after["table"] >= 90 and after["page"] == rested["page"], [rested, after])
            page.context.close()


def day_words(iso):
    """"Dec 31, 2026" for 2026-12-31."""
    day = date.fromisoformat(iso)
    return f"{day:%b} {day.day}, {day.year}"


# A record of each tab, with the words its reading is spoken in. (The first in Missouri that has every value.)
def spoken():
    gage = next(g for g in GAGE.values() if g["in_missouri"] and g["flow_kind"] == "daily mean" and g["percentile_class"] == "Below normal")
    well = next(f["properties"] for f in read("obs_wells.geojson")["features"] if f["properties"]["in_missouri"] and f["properties"]["trend"] == "Rising" and f["properties"]["level_ft"] > 0)
    lake = next(f["properties"] for f in read("lakes.geojson")["features"] if f["properties"]["pct_full"] is not None)
    return {
        "streamflow": (gage["id"], gage["name"], [f"Daily mean flow: {gage['flow_cfs']:,} cfs on {day_words(gage['flow_date'])}.", "Below normal for the date: "]),
        "groundwater": (well["id"], well["name"], [f"Depth to water: {well['level_ft']:.2f} ft below land surface on {day_words(well['level_date'])}.", "Rising: +"]),
        "lakes": (lake["lake_id"], lake["lake_name"], [f"{lake['pct_full']:.1f}% full on "]),
    }


def far(browser, base, errors):
    records = spoken()
    for size in ((1024, 640), (390, 844), (1280, 800)):
        for tab, (rid, name, reading) in records.items():
            page = visit(browser, base, errors, tab, size)
            at, view = f"{tab} at {size[0]}", f"#view-{tab}"
            row = f'{view} .hub-tablebox .hub-row-button[data-id="{rid}"]'
            title = "(id) => { const b = document.getElementById(id).getBoundingClientRect(); return b.top >= 0 && b.bottom <= window.innerHeight; }"
            page.evaluate("(css) => document.querySelector(css).scrollIntoView({ block: 'center' })", row)
            page.wait_for_timeout(200)
            place = f'{view} .hub-tablebox tr[data-id="{rid}"]'
            top = page.locator(place).bounding_box()["y"]
            page.click(row)
            page.wait_for_timeout(900)
            now = page.evaluate(FOCUS)
            check(f"{at}: a click on a row speaks its name and its reading", all(w in now["spoken"] for w in [f"{name} selected.", *reading]), now["spoken"])
            check(f"{at}: and the row stays under the pointer", abs(page.locator(place).bounding_box()["y"] - top) <= 1, [top, page.locator(place).bounding_box()])
            link = page.locator(f"{view} .hub-see-details")
            if size[0] > 1100:
                check(f"{at}: the details are beside the map, so there is no link to them", not link.is_visible() if link.count() else True)
                page.context.close()
                continue
            shot(page, f"far-{tab}-{size[0]}")
            seen = link.count() == 1 and link.is_visible() and page.evaluate("""(css) => { const link = document.querySelector(css).getBoundingClientRect(), row = document.querySelector(css).closest("tr").getBoundingClientRect(), box = document.querySelector(css).closest(".hub-table-wrap").getBoundingClientRect();
              return link.left >= box.left && link.right <= box.right && link.top >= row.top && link.bottom <= row.bottom + 1 && link.height >= 24; }""", f"{view} .hub-see-details")
            if check(f"{at}: a link under the name, \"See its details\", in sight", seen and link.text_content() == "See its details", now):
                link.click()
                page.wait_for_timeout(300)
                now = page.evaluate(FOCUS)
                check(f"{at}: it brings the details into the window, with the focus on their title", now["id"] == f"{tab}-details-title" and now["text"] == name and page.evaluate(title, f"{tab}-details-title"), now)
                shot(page, f"far-{tab}-{size[0]}-details")
                page.keyboard.press("Tab")
                page.keyboard.press("Enter")
                page.wait_for_timeout(200)
                now = page.evaluate(FOCUS)
                check(f"{at}: and the next Tab stop goes back to the row", now["record"] == str(rid) and now["seen"], now)
            there_and_back(page, f"{at}, by keyboard", row, f"{tab}-details-title", "Back to the table", name, reading)
            check(f"{at}: after a choice by keyboard no link is left in the table", link.count() == 0)
            check(f"{at}: nothing scrolls sideways", page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"))
            page.context.close()


def far_drought(browser, base, errors):
    counties = read("drought_by_county.json")["data"]
    rid = next(k for k, c in counties.items() if c["county_name"] == "Hickory County")
    row, link_css = f'#view-drought .hub-tablebox .hub-row-button[data-id="{rid}"]', "#view-drought .hub-see-details"
    for size in (*ui_check.SIZES, (390, 844)):
        page = visit(browser, base, errors, "drought", size)
        at = f"drought at {size[0]}"
        page.evaluate("(css) => document.querySelector(css).scrollIntoView({ block: 'center' })", row)
        page.wait_for_timeout(200)
        cell = page.locator(row).locator("xpath=ancestor::tr").bounding_box()
        page.mouse.click(cell["x"] + min(cell["width"], size[0]) - 30, cell["y"] + 12)   # on the row, not on its name
        page.wait_for_timeout(400)
        link, moved = page.locator(link_css), page.locator(row).locator("xpath=ancestor::tr").bounding_box()["y"] - cell["y"]
        shot(page, f"far-drought-{size[0]}")
        check(f"{at}: a click on a row leaves the row where it is, with one link under the name, \"See its details\"",
              abs(moved) <= 2 and link.count() == 1 and link.is_visible() and link.text_content() == "See its details" and link.bounding_box()["height"] >= 24, [moved, link.count()])
        if link.count() and link.is_visible():
            link.click()
            page.wait_for_timeout(300)
            now = page.evaluate(FOCUS)
            check(f"{at}: it brings the county's details into the window, with the focus on their title", now["id"] == "drought-details-title" and now["text"] == "Hickory County" and now["seen"], now)
            back = page.evaluate("(() => { const a = document.querySelector('#view-drought .hub-way-back'); return a && a.getBoundingClientRect().right; })()")
            check(f"{at}: the keyboard's link back to the table stays out of sight until it has the focus", back is not None and back < 0, back)
            page.keyboard.press("Tab")
            page.keyboard.press("Enter")
            page.wait_for_timeout(200)
            now = page.evaluate(FOCUS)
            check(f"{at}: and the next Tab stop goes back to the row", now["record"] == rid and now["seen"], now)
        check(f"{at}: nothing scrolls sideways", page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"))
        page.context.close()


RAIL = """() => {
  const view = document.querySelector("main > .view:not([hidden])"), rail = view.querySelector(".hub-side"), r = rail.getBoundingClientRect(), head = view.querySelector(".at-head").getBoundingClientRect();
  const title = view.querySelector(".hub-details h3").getBoundingClientRect(), card = view.querySelector(".hub-details .pp-card, .hub-details .lk-card");
  return { left: r.left, top: r.top, width: r.width, bottom: r.bottom, words: r.left + rail.clientLeft + rail.clientWidth - parseFloat(getComputedStyle(rail).paddingRight), page: head.right,
    title: title.top, card: card ? card.getBoundingClientRect().top : null, scroll: window.scrollY, tall: window.innerHeight };
}"""
# Holds back the drawing of the long table for two seconds, as a busy computer does.
LATE_TABLE = """(() => { const wait = window.setTimeout; window.setTimeout = (f, ms, ...rest) => wait(f, f && f.name === "drawTable" ? 2000 : ms, ...rest); })()"""


def rail(browser, base, errors):
    from PIL import Image
    records = spoken()
    for tab, (rid, _, _) in records.items():
        for size in (*ui_check.SIZES, (1366, 768)):
            for address in (tab, f"{tab}?id={rid}"):
                page = visit(browser, base, errors, address, size)
                now, at = page.evaluate(RAIL), f"{address} at {size[0]}"
                # The last 4 px over the rule, without the scroll bar: paper only. Words there would be cut through.
                picture = Image.open(BytesIO(page.screenshot(clip={"x": now["left"] + 8, "y": now["bottom"] - 5, "width": now["words"] - now["left"] - 8, "height": 4}))).convert("L")
                low, high = picture.getextrema()
                check(f"{at}: the rule at the rail's foot cuts through no words", high - low <= 24, [low, high])
                check(f"{at}: the rail's words end where the page's do", abs(now["words"] - now["page"]) <= 1, now)
                page.context.close()
    for tab in ("streamflow", "groundwater"):
        page = visit(browser, base, errors, tab, (1280, 800))
        view = f"#view-{tab}"
        page.evaluate("(css) => document.querySelector(css).scrollIntoView()", f"{view} .hub-tablebox")
        page.wait_for_timeout(300)
        page.locator(f"{view} .hub-tablebox .hub-row-button").nth(3).click()
        page.wait_for_timeout(600)
        now = page.evaluate(RAIL)
        check(f"{tab}: beside the table the rail is as tall as the window, or ends with the table", now["bottom"] - now["top"] >= 700 and now["top"] >= 0 and now["bottom"] <= 800, now)
        # A little farther down, with the table's foot in the window: the rail's top stays, and a choice moves nothing.
        page.mouse.move(2, 2)
        page.evaluate("() => window.scrollBy({ top: 120, behavior: 'instant' })")
        page.wait_for_timeout(300)
        page.locator(f"{view} .hub-tablebox .hub-row-button").nth(6).click()
        page.wait_for_timeout(600)
        then = page.evaluate(RAIL)
        check(f"{tab}: farther down the rail's top is still in the window, and a choice leaves the page where it is", then["scroll"] - now["scroll"] == 120 and 15 <= then["top"] <= 17, [now, then])
        page.evaluate("() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })")
        page.wait_for_timeout(300)
        before = page.evaluate(RAIL)
        box = page.evaluate("""(view) => { const wrap = document.querySelector(`${view} .hub-tablebox .hub-table-wrap`).getBoundingClientRect(), row = [...document.querySelectorAll(`${view} .hub-tablebox tbody tr`)].find((tr) => { const r = tr.getBoundingClientRect(); return r.top > Math.max(wrap.top + 40, 4); });
          const r = row.getBoundingClientRect(); return [r.left + 60, r.top + 18, row.dataset.id]; }""", view)
        page.mouse.dblclick(box[0], box[1])   # the second click falls on another row, which is not chosen
        page.wait_for_timeout(600)
        now = page.evaluate(RAIL)
        check(f"{tab}: a double click there chooses the row under its first click", page.evaluate("(view) => document.querySelector(`${view} tr.is-selected`).dataset.id", view) == box[2])
        row = page.locator(f'{view} .hub-tablebox tr[data-id="{box[2]}"]').bounding_box()
        check(f"{tab}: a row chosen with the page at its foot, where the rail has stopped above the window, shows its name and reading", before["top"] < 0 <= now["title"] and now["card"] < 500, [before, now])
        check(f"{tab}: and the row is still in the window", row["y"] >= 0 and row["y"] + row["height"] <= 800, row)
        shot(page, f"rail-foot-{tab}")
        page.context.close()
    # A well with no chart of its past year keeps no room for the link to one.
    well = next(f["properties"]["id"] for f in read("obs_wells.geojson")["features"] if not (REPO / "site/data/history/wells" / f"{f['properties']['id']}.json").exists())
    page = visit(browser, base, errors, f"groundwater?id={well}", (1280, 800))
    page.wait_for_selector("#view-groundwater .hub-details .hub-chart-slot.is-empty", timeout=LOAD_MS)
    gap = page.evaluate("() => { const box = (css) => document.querySelector(`#view-groundwater .hub-details ${css}`).getBoundingClientRect(); return box('.pp-facts').top - box('.at-caption__text, .at-caption__title').bottom; }")
    check("groundwater: a well with no chart leaves no gap under its card's caption", gap <= 24, gap)
    page.context.close()
    # A click on the map before the table under it is drawn.
    context = browser.new_context(viewport={"width": 1280, "height": 800}, service_workers="block")
    context.add_init_script(LATE_TABLE)
    page = context.new_page()
    page.goto(f"{base}index.html#/about")
    page.wait_for_timeout(300)
    ui_check.accept_agreement(page)
    page.goto(f"{base}index.html#/streamflow")
    page.wait_for_selector("#view-streamflow .hub-symbol", timeout=LOAD_MS)
    early = page.evaluate("""() => { const m = [...document.querySelectorAll("#view-streamflow .hub-symbol")].find((el) => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.left + 8, r.top + 8)); });
      m.click(); return [m.title, document.querySelectorAll("#view-streamflow .hub-tablebox tbody tr").length]; }""")
    page.wait_for_function(READY, timeout=LOAD_MS)
    page.wait_for_timeout(600)
    got = page.evaluate("() => [document.getElementById('streamflow-details-title').textContent, location.hash]")
    check("streamflow: a click on the map before the table is drawn opens its gage once it is", early[1] == 0 and got[0] == early[0] and "id=USGS-" in got[1], [early, got])
    context.close()


COLUMN = """(tab) => { const view = document.querySelector(`#view-${tab}`), name = view.querySelector(".hub-details h3").getBoundingClientRect();
  return { open: !view.hidden, column: Math.round(view.querySelector(".hub-side").scrollTop), page: scrollY, name: name.height > 0 && name.top >= 0 && name.bottom <= innerHeight }; }"""
TO_ITS_FOOT = "(tab) => { const column = document.querySelector(`#view-${tab} .hub-side`); column.scrollTop = column.scrollHeight; return Math.round(column.scrollTop); }"


def asked(browser, base, errors):
    def ask(question):
        page.locator("main > .view:not([hidden]) .at-next a", has_text=question).click()
        page.wait_for_function(READY, timeout=LOAD_MS)
        page.wait_for_timeout(600)

    def tab_link(tab):
        page.click(f"nav[aria-label='Hub sections'] a[href='#/{tab}']")
        page.wait_for_function(READY, timeout=LOAD_MS)
        page.wait_for_timeout(600)

    records = spoken()
    for size in ui_check.SIZES:
        page = visit(browser, base, errors, "about", size)
        for tab, question in (("lakes", "drought around"), ("streamflow", "groundwater levels"), ("groundwater", "drought spreading")):
            page.evaluate("(to) => { location.hash = to; }", f"#/{tab}?id={records[tab][0]}")
            page.wait_for_timeout(300)
            page.wait_for_function(READY, timeout=LOAD_MS)
            page.wait_for_timeout(1000)
            foot = page.evaluate(TO_ITS_FOOT, tab)
            ask(question)
            page.go_back()
            page.wait_for_timeout(700)
            back = page.evaluate(COLUMN, tab)
            check(f"{tab} at {size[0]}: after a question at the column's foot, Back finds the column where it was", back["open"] and foot > 200 and back["column"] == foot, [foot, back])
            ask(question)
            tab_link(tab)
            now = page.evaluate(COLUMN, tab)
            check(f"{tab} at {size[0]}: the tab's own link opens the column at its top, with the chosen record's name in sight", now == {"open": True, "column": 0, "page": 0, "name": True}, now)
        page.context.close()
    page = visit(browser, base, errors, "lakes?id=STON", (1280, 800))
    page.evaluate(TO_ITS_FOOT, "lakes")
    ask("basin's group of lakes")
    page.locator("#view-groups a[href='#/lakes?id=STON']").first.click()
    page.wait_for_timeout(700)
    now = page.evaluate(COLUMN, "lakes")
    shot(page, "asked-stockton")
    check("lakes: a link from Lake groups to the lake already chosen shows its name", now == {"open": True, "column": 0, "page": 0, "name": True}, now)
    gages = lambda: page.locator("#view-streamflow .hub-tablebox tbody tr").count()   # noqa: E731
    every = sum(g.get("active") is not False for g in GAGE.values())
    for tab, question in (("groundwater", "How are the rivers running"), ("lakes", "Are the rivers below the dams"), ("groups", "Are the rivers below the dams")):
        tab_link("overview")
        ask("much below normal")
        few = gages()
        tab_link(tab)
        ask(question)
        check(f"{tab}: after the question on much below normal, its question about the rivers shows all {every} gages", 0 < few < every == gages(), [few, gages(), page.url])
    shot(page, "asked-rivers")
    page.context.close()


def words(browser, base, errors):
    active = [g for g in GAGE.values() if g["active"]]
    newest = max(g["latest_time"] for g in active if g["latest_time"])
    when = datetime.fromisoformat(newest.replace("Z", "+00:00")).astimezone(ZoneInfo("America/Chicago"))
    page = visit(browser, base, errors, "streamflow?id=USGS-06934000", (1280, 800))
    text = lambda css: " ".join(page.text_content(f"#view-streamflow {css}").split())   # noqa: E731
    time = f"{when:%I:%M %p}".lstrip("0") + f" {when:%b} {when.day}"
    check(f"streamflow: the head says the latest readings run to {time}", f"Latest readings to {time} are in the gages' cards." in text(".at-head__meta"), text(".at-head__meta"))
    day = read("streamgages.geojson")["metadata"]["data_date"]
    others = sum(g["flow_date"] != day for g in active)
    check(f"streamflow: the map's caption says once that {others} gages have another day's flow", text(".hub-mapbox .at-caption").count(f"At {others} gages the newest flow is from another day; the table gives each gage's date.") == (1 if others else 0), text(".hub-mapbox .at-caption"))
    gage = GAGE["USGS-06934000"]
    check("streamflow: the card names the stage, and its note says what stage is",
          f"stage {gage['latest_stage_ft']:,} ft, " in text(".sf-latest").replace("\u00a0", " ") and "Stage is the height of the water measured from the gage's own zero mark, not its depth." in text(".hub-figure-note"), [text(".sf-latest"), text(".hub-figure-note")])
    page.context.close()
    for tab, file in (("streamflow", "streamgages.geojson"), ("groundwater", "obs_wells.geojson")):
        page = visit(browser, base, errors, tab, (1280, 800))
        records = [f["properties"] for f in read(file)["features"] if f["properties"].get("active") is not False]
        for typed in ("Boone", "Boone County"):
            want = sum(all(w in f"{r['name']} {r['county']} {r['id']}".lower() for w in typed.lower().split()) for r in records)
            page.fill(f"#{tab}-search", typed)
            page.wait_for_timeout(300)
            count = page.inner_text(f"#view-{tab} .hub-count")
            inside = sum((r["county"] or "").startswith("Boone County, MO") for r in records)
            check(f"{tab}: a search for {typed} finds the county's {inside} too", want >= inside > 0 and count.startswith(f"Showing {want} of"), [want, count])
        sentence = " ".join(page.text_content(f"#view-{tab} .at-sentence").split())
        check(f"{tab}: the sentence says what the search matches, in straight quotes", 'whose name, county or ID matches "Boone County"' in sentence, sentence)
        check(f"{tab}: no curly quotes", not re.search("[\u201c\u201d]", page.text_content(f"#view-{tab}")))
        page.context.close()


def paper(browser, base, errors):
    for tab, most in (("streamflow", 40), ("groundwater", 30)):
        page = visit(browser, base, errors, tab, (1280, 800))
        page.locator(f"#view-{tab} .hub-tablebox .hub-row-button").nth(3).click()
        page.wait_for_timeout(1500)
        pages, text = pdf_words(page)
        check(f"{tab} on paper: {most} pages at most", pages <= most, pages)
        if text is not None:
            # (The caption's own words name the button once.)
            left = [w for w, allowed in (("Download table", 1), ("Choose a column header", 0), ("Log scale", 0)) if text.count(w) > allowed]
            check(f"{tab} on paper: none of the screen's controls", not left, left)
        page.context.close()


def phone(browser, base, errors):
    for tab in ("streamflow", "groundwater"):
        page = visit(browser, base, errors, tab, (390, 844))
        got = page.evaluate("""(tab) => { const wrap = document.querySelector(`#view-${tab} .hub-tablebox .hub-table-wrap`), box = wrap.getBoundingClientRect(), rows = [...wrap.querySelectorAll("tbody tr")], head = wrap.querySelectorAll("thead th");
          const cut = rows.filter((tr) => { const b = tr.cells[0].firstChild.getBoundingClientRect(), r = tr.getBoundingClientRect(); return b.height > r.height || b.right > tr.cells[0].getBoundingClientRect().right; });
          const second = head[1].getBoundingClientRect(), cell = rows[3].cells[1].getBoundingClientRect();
          return { second: [second.left, second.right], cell: [cell.left, cell.right], box: [box.left, box.right], heights: [...new Set(rows.map((tr) => tr.getBoundingClientRect().height))], cut: cut.map((tr) => tr.cells[0].textContent) }; }""", tab)
        check(f"{tab} on a phone: the first reading's column is in sight beside the names", got["second"][1] <= got["box"][1] + 1 and abs(got["cell"][0] - got["second"][0]) <= 1, got)
        check(f"{tab} on a phone: every name is whole in its row, and the rows are of one height", not got["cut"] and len(got["heights"]) == 1, got)
        shot(page, f"phone-{tab}")
        page.context.close()
    page = visit(browser, base, errors, "streamflow", (390, 844))
    caption = page.inner_text("#view-streamflow .hub-mapbox .at-caption")
    check("streamflow on a phone: the caption says nothing of the river boxes, which are not drawn", "carry their readings" not in caption and "Hover a gage" in caption and not page.evaluate(BOXES), caption)
    page.context.close()


PARTS = {"boxes": boxes, "wheel": wheel, "wheel_past": wheel_past, "far": far, "far_drought": far_drought, "rail": rail, "asked": asked, "words": words, "paper": paper, "phone": phone}


def main():
    global SHOTS
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--only", help="parts to run, with commas between: " + ", ".join(PARTS))
    parser.add_argument("--shots", type=Path, help="folder for screenshots")
    options = parser.parse_args()
    if options.shots:
        SHOTS = options.shots
        SHOTS.mkdir(parents=True, exist_ok=True)
    errors = []
    server = ui_check.serve()
    server.handle_error = lambda *_: None   # a download the browser gave up on is not a problem
    base = f"http://127.0.0.1:{server.server_address[1]}/"
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for name in options.only.split(",") if options.only else PARTS:
            try:
                PARTS[name](browser, base, errors)
            except Exception as error:  # noqa: BLE001 (a part that cannot run is a failed check, and the rest still run)
                check(f"{name} ran to its end", False, error)
        browser.close()
    server.shutdown()
    check("no browser error and no request to another website", not errors, errors[:5])
    failed = [name for name, ok in RESULTS if not ok]
    print(f"{len(RESULTS) - len(failed)} of {len(RESULTS)} checks passed.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
