#!/usr/bin/env python3
"""
Browser test of what version 1.2 changed on the hub (site/index.html).

Names, not numbers (V12-Q1). A visitor never meets a plate number: tabs,
headings, browser titles, links and prose use each tab's name, and figures
are numbered from 1 on every tab. The numbers stay inside the code
(data-plate, file names, css classes). The test serves site/ on a free local
port and checks:
  1. the tab bar: the nine names, each tab's internal data-plate number
     unchanged, one row at 1440 by 900 and 1280 by 800, no sideways scroll;
  2. a crawl of every tab, on its own and with a record chosen (Overview: with
     each map layer): no "Plate 4" and no "Figure 4.1" in any text (hidden and
     screen-reader text included), title, aria-label or other spoken
     attribute, text written by the styles, or the print view;
  3. on each tab the browser title starts with the tab's name, the heading has
     no number, and the figures read Figure 1, 2, 3 with none left out;
  4. the same crawl with the data files out of reach (the messages shown then);
  5. the Overview with a scrollbar showing, as on most Windows computers:
     choosing another map layer never moves the map up or down, even with the
     longest date, and its heading is as tall as the other tabs';
  6. the Overview's list "In this atlas": each row's words stand as far from
     its left edge as its links from its right edge, for every layer;
  7. About gives no count of tabs that differs from the tab bar, and no
     sentence that runs "Offline," into a tab's name, as if it were one;
  8. the pages given for Drawdown with no connection (sw.js and the offline
     copy's two servers), the offline copy's guide, and the code's own
     comments and guides (docs/FRONTEND.md, DESIGN.md), which must describe
     names, not the numbers taken out;
  9. no public guide or comment credits a decision to a person by name (this
     repository is public);
 10. a clicked lake, gage or well shows its details beside the map at once, at
     both desktop sizes: three lakes, three gages and two wells, clicked with
     the mouse one after another. Each one's name, reading, class, date, ruler
     and first facts are inside the first screen; the details are the rail's
     first part; the rail runs from the top of the map's column to the map's
     foot and is back at its top; the map's center and zoom and the page's
     scroll do not change; the map, the table and the screen reader's message
     all name the one chosen;
 11. the rest of that layout: the answer and a one-line hint before a click;
     only the rail scrolls; a row clicked lower down stays under the pointer;
     a gage outside the map's view offers a button instead of moving the map,
     and the screen reader's message says so; the button beside the name
     brings the answer and the map key back; nothing lost from the tab; a
     phone; Drought's own order as it was;
 12. the search box, the count and "Clear filters" are in the first screen at
     both desktop sizes, before and after a filter is chosen and while a
     search is typed, and typing never moves the box or the map;
 13. "Past year", beside the card's caption, is in the first screen whenever
     the record has a chart, and one click brings the whole chart into the
     rail: the page and the map hold still, and the keyboard is on the chart;
 14. "Show it on the map", pressed beside the table, brings the map into the
     window, pans it only as far as the gage needs, and is announced;
 15. the state names round Missouri that fit at 1440 by 900 are all there;
 16. the long tables (Streamflow, Groundwater) hold every record of the day's
     file, the browser skips the rows out of view, and nothing is lost by it:
     find in page, the keyboard, sorting, filtering, the columns (which line
     up with their headers, hold still while a filter changes the rows, and
     widen when a reader spaces the text out or a browser translates it), the
     roles and row count a screen reader is given, rows copied as plain text,
     and the printed table;
 17. four river gages carry their daily mean on the Streamflow map, New Madrid
     with "flow record since 2016": whole, apart and inside the frame at both
     sizes, and the caption says four;
 18. a gage's latest reading, with its Central time, is beside its daily mean,
     with the words that the percentile uses the daily mean; a gage without one
     shows nothing extra; no number is given twice under one name, and "latest"
     never names two; the first facts stay in the first screen.
No browser error and no request to another website.

Run from the top folder of the repository:
    python3 tests/ui/test_v12_hub.py
Exit status 0 means every check passed. Needs Python Playwright with Chromium.
"""

import json
import re
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "scripts"))
import ui_check  # noqa: E402  (the shared server and agreement click)
from playwright.sync_api import sync_playwright  # noqa: E402

SITE = REPO / "site"
SITE_NAME = "Missouri Water Data Hub"
TABS = [("overview", "Overview", "1"), ("lakes", "Lakes", "2"), ("groups", "Lake groups", "3"),
        ("streamflow", "Streamflow", "4"), ("groundwater", "Groundwater", "5"), ("drought", "Drought", "6"),
        ("survey", "Site survey", "7"), ("drawdown", "Drawdown", "8"), ("about", "About", None)]
HUB_TABS = [tab for tab in TABS if tab[0] != "drawdown"]   # Drawdown is its own page (test_v12_drawdown.py)
# A number a visitor must not meet: "Plate 4", "Plates 1 to 6", "Figure 4.1".
NUMBERED = re.compile(r"\bPlates?\s+\d|\bFigures?\s+\d+\.\d", re.I)
# The numbers as the code's comments and guides used to describe them: "Plate N", "Figure N.1", "tabs 1 to 8".
OLD_COMMENT = re.compile(r"Plates in this atlas|\bPlate N\b|\bFigure\s+N\.[\dNM]|numbered plates|\btabs\s+1\s+to\s+\d")
# A decision credited to a person: a capitalized name and a date in brackets. The private list of names holds full
# names only (a first name alone is also a dam's or an owner's name in public data), so this looks for the form.
CREDITED = re.compile(r"\((?:[A-Z][a-z]+\s+){0,2}[A-Z][a-z]+,\s+20\d\d-\d\d-\d\d\)")
COUNT_WORDS = {word: n for n, word in enumerate("one two three four five six seven eight nine ten eleven twelve".split(), 1)}
LOAD_MS = 90000   # generous: the test may share a busy machine

RESULTS = []

# Every piece of text on the page a person could see or hear, as a list of [where, text].
COLLECT = r"""
() => {
  const out = [["browser title", document.title]];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
  const spoken = ["title", "aria-label", "aria-description", "aria-roledescription", "aria-valuetext", "alt", "placeholder", "label"];
  const blocks = "p,li,h1,h2,h3,h4,h5,h6,td,th,dt,dd,a,button,option,label,figcaption,caption,summary,text,title";
  for (let el = walker.currentNode; el; el = walker.nextNode()) {
    if (el.closest("script,style,template")) continue;
    for (const name of spoken) if (el.hasAttribute(name)) out.push([`${el.tagName.toLowerCase()} ${name}`, el.getAttribute(name)]);
    for (const part of ["::before", "::after"]) {
      const made = getComputedStyle(el, part).content;
      if (made && made !== "none" && made !== "normal" && made !== '""') out.push([`${el.tagName.toLowerCase()}${part}`, made]);
    }
    // Whole blocks, so words split across elements ("Plate " + "4") are read together.
    if (el.matches(blocks)) out.push([el.tagName.toLowerCase(), el.textContent]);
  }
  out.push(["page text", document.body.innerText]);
  return out;
}
"""

# The open tab's heading and its figures' numbers, in page order.
OPEN_TAB = """
() => {
  const view = document.querySelector("main > .view:not([hidden])");
  const title = view && view.querySelector(".at-head__title");
  return {
    heading: title ? title.textContent.trim() : null,
    figures: view ? [...view.querySelectorAll(".at-figure .at-caption__no")].map((b) => b.textContent.trim()) : [],
  };
}
"""

READY = """
() => {
  const view = document.querySelector("main > .view:not([hidden])");
  return Boolean(view && view.querySelector(".at-head__title") && !view.querySelector('[aria-busy="true"], .at-head .at-skeleton'));
}
"""


def check(name, ok, detail=""):
    RESULTS.append((name, bool(ok)))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok or not detail else "\n    " + str(detail)[:600]), flush=True)
    return bool(ok)


def first_id(file_name, *keys):
    """The id of the first record of a data file: features (GeoJSON) or a list."""
    data = json.loads((SITE / "data" / file_name).read_text(encoding="utf-8"))
    rows = data.get("features") or data.get("data") if isinstance(data, dict) else data
    row = rows[0].get("properties", rows[0])
    return next(str(row[key]) for key in keys if row.get(key) is not None)


def numbered_text(page):
    """Each piece of the page's text that still carries a plate or a two-part figure number."""
    found = []
    for where, text in page.evaluate(COLLECT):
        hit = NUMBERED.search(text or "")
        if hit:
            found.append(f"{where}: ...{re.sub(r'\s+', ' ', text[max(0, hit.start() - 30):hit.end() + 30])}...")
    return list(dict.fromkeys(found))


def open_tab(page, base, address):
    page.goto(base + "index.html#/" + address)
    page.wait_for_timeout(200)
    ui_check.accept_agreement(page)
    try:
        page.wait_for_function(READY, timeout=LOAD_MS)
    except Exception:  # noqa: BLE001 (a tab that never finishes is reported by the checks that follow)
        print(f"    note: #/{address} was still loading after {LOAD_MS // 1000} s")
    page.wait_for_timeout(700)   # figures are numbered on the next frame; charts follow their data


def crawl(page, base, address, label):
    """Open one address and look for numbers on screen and in the print view."""
    open_tab(page, base, address)
    found = numbered_text(page)
    check(f"{label}: no plate number and no two-part figure number in text, titles or labels", not found, " | ".join(found[:6]))
    page.emulate_media(media="print")
    found = numbered_text(page)
    check(f"{label}: none in the print view", not found, " | ".join(found[:6]))
    page.emulate_media(media="screen")


def check_figures(page, label):
    """The figures of the open tab read Figure 1 to N, each once."""
    figures = page.evaluate(OPEN_TAB)["figures"]
    numbers = sorted(int(m.group(1)) for m in (re.fullmatch(r"Figure (\d+)\.", f) for f in figures) if m)
    check(f"{label}: figures are numbered 1 to {len(figures)}", numbers == list(range(1, len(figures) + 1)), figures)


def tab_bar(page, base):
    for width, height in ui_check.SIZES:
        page.set_viewport_size({"width": width, "height": height})
        open_tab(page, base, "overview")
        links = page.evaluate("""() => [...document.querySelectorAll('nav[aria-label="Hub sections"] a')].map((a) => {
            const name = a.querySelector(".at-index__name"); const box = a.getBoundingClientRect();
            return { words: a.textContent.replace(/\\s+/g, " ").trim(), name: name && name.textContent, plate: a.dataset.plate || null, top: Math.round(box.top) }; })""")
        at = f"tab bar at {width} by {height}"
        words = [link["words"] for link in links]
        check(f"{at}: names only", words == [name + (" Draft" if tab == "drawdown" else "") for tab, name, _ in TABS], words)
        check(f"{at}: the internal data-plate numbers are unchanged", [link["plate"] for link in links] == [no for _, _, no in TABS], links)
        check(f"{at}: one row", len({link["top"] for link in links}) == 1, links)
        check(f"{at}: no sideways scroll", page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"))


def every_tab(page, base):
    chosen = {
        "lakes": first_id("lakes.geojson", "lake_id"),
        "groups": first_id("lake_groups.json", "group_id"),
        "streamflow": first_id("streamgages.geojson", "id"),
        "groundwater": first_id("obs_wells.geojson", "id"),
        "drought": first_id("missouri_counties.geojson", "geoid"),
    }
    for tab, name, _ in HUB_TABS:
        crawl(page, base, tab, name)
        now = page.evaluate(OPEN_TAB)
        check(f"{name}: the browser title starts with the tab's name", page.title().startswith(f"{name}: {SITE_NAME}"), page.title())
        check(f"{name}: the heading has no plate number", now["heading"] and not re.match(r"(Plate\b|\d)", now["heading"]), now["heading"])
        if tab != "about":
            check(f"{name}: has numbered figures", now["figures"], now)
        check_figures(page, name)
        if tab in chosen:
            label = f"{name}, one chosen"
            crawl(page, base, f"{tab}?id={chosen[tab]}", label)
            check_figures(page, label)
        if tab == "overview":
            for layer in page.eval_on_selector_all("#ov-layer option", "(options) => options.map((o) => o.value)"):
                page.select_option("#ov-layer", layer)
                page.wait_for_timeout(1500)
                found = numbered_text(page)
                check(f"Overview with {layer} on the map: no numbers", not found, " | ".join(found[:6]))


# The shown tab's heading and map, measured from the top of the page, and the lines its sentence takes.
MEASURE_HEAD = """
() => {
  const view = document.querySelector("main > .view:not([hidden])");
  const sentence = view.querySelector(".at-sentence");
  const map = view.querySelector(".at-figure .leaflet-container");
  return {
    head: Math.round(view.querySelector(".at-head").getBoundingClientRect().height),
    lines: Math.round(sentence.getBoundingClientRect().height / parseFloat(getComputedStyle(sentence).lineHeight)),
    map: Math.round(map.getBoundingClientRect().top + window.scrollY),
  };
}
"""


def layers_hold_still(p, base):
    """Choosing another layer on the Overview never moves the map, in a browser that shows its scrollbar.

    Headless Chromium hides scrollbars, so this check starts its own browser
    that shows them: the 15 px they take can push a sentence onto a second line.
    """
    browser = p.chromium.launch(ignore_default_args=["--hide-scrollbars"])
    for width, height in ui_check.SIZES:
        context = browser.new_context(viewport={"width": width, "height": height})
        context.route(lambda url: not url.startswith(base), lambda route: route.abort())
        page = context.new_page()
        at = f"Overview with a scrollbar at {width} by {height}"
        open_tab(page, base, "lakes")
        lakes_head = page.evaluate(MEASURE_HEAD)["head"]
        open_tab(page, base, "overview")
        bar = page.evaluate("window.innerWidth - document.documentElement.clientWidth")
        check(f"{at}: the scrollbar shows", bar > 0, bar)
        seen, longest = {}, {}
        for layer in page.eval_on_selector_all("#ov-layer option", "(options) => options.map((o) => o.value)"):
            page.select_option("#ov-layer", layer)
            page.wait_for_function(READY, timeout=LOAD_MS)
            page.wait_for_timeout(800)
            seen[layer] = page.evaluate(MEASURE_HEAD)
            # The longest date a year holds, so the check does not depend on today's.
            page.evaluate("""() => { document.querySelector("#ov-sentence-rest time").textContent = "September 22, 2026"; }""")
            longest[layer] = page.evaluate(MEASURE_HEAD)
        check(f"{at}: four layers to choose", len(seen) == 4, seen)
        check(f"{at}: choosing a layer never moves the map", len({m["map"] for m in seen.values()}) == 1, seen)
        check(f"{at}: nor with the longest date", len({m["map"] for m in [*seen.values(), *longest.values()]}) == 1, longest)
        check(f"{at}: each sentence takes one line", all(m["lines"] == 1 for m in longest.values()), longest)
        check(f"{at}: its heading is as tall as Lakes'", {m["head"] for m in seen.values()} == {lakes_head}, [lakes_head, seen])
        context.close()
    browser.close()


# Each row of "In this atlas": how far its words and its links stand from its own edges, in px.
MEASURE_ROWS = """
() => [...document.querySelectorAll(".ov-plate")].map((row) => {
  const edge = row.getBoundingClientRect();
  const links = [...row.querySelector(".ov-plate__go").children].map((link) => link.getBoundingClientRect().right);
  return {
    name: row.querySelector(".ov-plate__name").textContent,
    on: row.classList.contains("is-on"),
    left: Math.round(row.querySelector(".ov-plate__name").getBoundingClientRect().left - edge.left),
    right: Math.round(edge.right - Math.max(...links)),
  };
})
"""


def atlas_list(page, base):
    """The gold row of the layer on the map is inset the same at both ends, and so is every other row."""
    for width, height in ui_check.SIZES:
        page.set_viewport_size({"width": width, "height": height})
        open_tab(page, base, "overview")
        uneven, chosen = [], set()
        for layer in page.eval_on_selector_all("#ov-layer option", "(options) => options.map((o) => o.value)"):
            page.select_option("#ov-layer", layer)
            page.wait_for_function(READY, timeout=LOAD_MS)
            page.wait_for_timeout(300)
            rows = page.evaluate(MEASURE_ROWS)
            chosen |= {row["name"] for row in rows if row["on"]}
            uneven += [f"{layer}: {row}" for row in rows if row["left"] != row["right"] or row["left"] < 8]
        at = f"Overview's list at {width} by {height}"
        check(f"{at}: each layer has its gold row", len(chosen) == 4, chosen)
        check(f"{at}: words and links are inset the same at both ends", not uneven, " | ".join(uneven[:4]))


def about_words(page, base):
    """If About says how many tabs there are, it is the number in the tab bar; "Offline" never reads as a tab."""
    open_tab(page, base, "about")
    text = page.evaluate("""document.querySelector("main > .view:not([hidden])").innerText""")
    said = re.findall(r"\b(\d+|" + "|".join(COUNT_WORDS) + r")\s+(?:numbered\s+)?(?:tabs|plates)\b", text, re.I)
    wrong = [word for word in said if (int(word) if word.isdigit() else COUNT_WORDS[word.lower()]) != len(TABS)]
    check("About: no count of tabs that differs from the tab bar", not wrong, wrong)
    run_in = re.findall(r"\bOffline,\s+(?:" + "|".join(name for _, name, _ in TABS) + r")\b", text)
    check("About: no sentence runs \"Offline,\" into a tab's name", not run_in, run_in)


def without_data(browser, base):
    """The messages a visitor reads when the data files cannot be reached."""
    context = browser.new_context(viewport={"width": 1280, "height": 800})
    context.route(lambda url: not url.startswith(base) or "/data/" in url, lambda route: route.abort())
    page = context.new_page()
    for tab, name, _ in HUB_TABS:
        page.goto(base + "index.html#/" + tab)
        page.wait_for_timeout(200)
        ui_check.accept_agreement(page)
        page.wait_for_timeout(2500)
        found = numbered_text(page)
        check(f"{name} without its data: no numbers in the messages", not found, " | ".join(found[:6]))
    context.close()


# ---- A click shows its details beside the map (Lakes, Streamflow, Groundwater) ----

# The lakes and gages to click, in order. Table Rock then Stockton is a pair whose map card used to cover the next lake.
CLICKS = {
    "lakes": ["Stockton Lake", "Table Rock Lake", "Stockton Lake", "Truman Lake"],
    "streamflow": ["Gasconade River near Rich Fountain, MO", "Gasconade River at Jerome, MO", "Meramec River near Steelville, MO"],
    "groundwater": [],   # two wells, picked from the day's data (wells_to_click)
}
# Every part each tab had before the details moved (its heading, label or button), and where it is now.
PARTS = {
    "lakes": {".hub-side": ["Key: percent full", "Ask next"], ".hub-tablebox": ["Every lake, a year ago and today", "Download table (CSV)"]},
    "streamflow": {".hub-side": ["Key: streamflow compared with normal", "Ask next"],
                   ".hub-filters": ["Filter streamgages", "Search by gage name, county or ID", "For example, Boone or 06934000."],
                   ".hub-tablebox": ["Every streamgage, latest flow back to a year ago", "Download table (CSV)"]},
    "groundwater": {".hub-side": ["Key: 30-day trend", "Ask next"],
                    ".hub-filters": ["Filter wells", "Search by well name, county or ID", "For example, Cardwell or MO005."],
                    ".hub-tablebox": ["Every observation well, latest reading back to a year ago", "Download table (CSV)"]},
}
# Each record's facts: first those its card does not give, then those that repeat it.
FACTS = {
    "lakes": ["Water stored (conservation pool)", "Conservation pool capacity", "Lake level", "Top of conservation pool", "River basin", "Data status", "Operated by",
              "Percent full (conservation pool)", "Flood pool", "Outflow", "County", "Corps district"],
    "streamflow": ["USGS ID", "7Q10 low flow", "Drainage area", "County", "River basin", "Watershed (HUC8)", "Daily mean flow"],
    "groundwater": ["Well ID", "County", "Aquifer", "River basin", "Data status", "Depth to water", "30-day change in water level"],
}
# How many of those facts are in the first screen at least, at 1440 by 900 and 1280 by 800, under the card.
FIRST_FACTS = {"lakes": {1440: 5, 1280: 3}, "streamflow": {1440: 6, 1280: 6}, "groundwater": {1440: 6, 1280: 5}}

# Keeps every Leaflet map the page makes, so the test can ask it for its center and zoom.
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

# What the open tab shows: its boxes in px from the window's top left, and what is marked.
MEASURE_CHOICE = """
() => {
  const view = document.querySelector("main > .view:not([hidden])");
  const box = (el) => { if (!el || !el.checkVisibility()) return null; const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
  const rail = view.querySelector(".hub-side");
  const details = view.querySelector(".hub-details");
  const map = window.testMaps.find((m) => view.contains(m.getContainer()));
  const center = map.getCenter();
  const shownParts = [...rail.children].filter((el) => el.checkVisibility());
  const chosen = [...view.querySelectorAll(".hub-symbol")].filter((m) => m.matches(".hub-symbol--chosen") || m.innerHTML.includes("--gold"));
  const card = details.querySelector(".lk-card, .pp-card");
  return {
    name: details.querySelector("h3").textContent,
    boxes: {
      name: box(details.querySelector("h3")), words: box(details.querySelector(".lk-card__words, .pp-card__words")),
      value: box(details.querySelector(".lk-card__big, .pp-card__big")), ruler: box(details.querySelector(".lk-ruler svg, .pp-ruler")), card: box(card),
    },
    card: card ? card.innerText.replace(/\\s+/g, " ") : "",
    facts: [...details.querySelectorAll(".hub-facts dt")].map((dt) => dt.textContent),
    factBoxes: [...details.querySelectorAll(".hub-facts > div")].map((row) => { const [a, b] = [...row.children].map(box); return { left: a.left, top: a.top, right: b.right, bottom: Math.max(a.bottom, b.bottom) }; }),
    cardClass: card ? { symbol: !!card.querySelector(".lk-card__big svg, .pp-card__words svg"), words: card.textContent } : null,
    rail: box(rail), frame: box(view.querySelector(".hub-mapframe")), row: box(view.querySelector(".hub-filters--row")), key: box(view.querySelector(".hub-keybox .hub-panel-title")),
    railTop: rail.scrollTop, railOrder: shownParts.map((el) => el.className.split(" ")[0]),
    reordered: [rail, ...rail.children, ...rail.parentElement.children].some((el) => getComputedStyle(el).order !== "0"),
    domOrder: [...view.querySelector(".hub-hero").children].filter((el) => el.checkVisibility()).map((el) => el.className.split(" ")[0]),
    address: location.hash, focus: document.activeElement.id,
    map: [center.lat, center.lng, map.getZoom()].map((v) => v.toFixed(6)).join(" "),
    scroll: [window.scrollX, window.scrollY],
    onMap: chosen.map((m) => m.title), cards: view.querySelectorAll(".leaflet-popup").length,
    rows: [...view.querySelectorAll(".hub-tablebox tr.is-selected .hub-row-button")].map((b) => b.textContent + (b.getAttribute("aria-pressed") === "true" ? "" : " (not pressed)")),
    said: document.getElementById("hub-announcer").textContent,
    hint: box(view.querySelector(".hub-hint")), hintLines: (() => { const h = view.querySelector(".hub-hint"); return h && h.checkVisibility() ? Math.round(h.getBoundingClientRect().height / parseFloat(getComputedStyle(h).lineHeight)) : 0; })(),
    answer: box(view.querySelector(".hub-headline .hub-lead")),
  };
}
"""

# The middle of a record's symbol, when nothing else on the map covers it.
SYMBOL_AT = """
(name) => {
  const view = document.querySelector("main > .view:not([hidden])");
  for (const marker of view.querySelectorAll(".hub-symbol")) {
    if (marker.title !== name && !marker.title.startsWith(name + ":")) continue;
    const box = marker.getBoundingClientRect();
    const at = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    const top = document.elementFromPoint(at.x, at.y);
    if (top && marker.contains(top)) return at;
  }
  return null;
}
"""


def inside(box, *frames):
    """True when a box is on the page and wholly inside every frame (1 px of rounding allowed)."""
    return bool(box) and all(box["left"] >= f["left"] - 1 and box["right"] <= f["right"] + 1 and box["top"] >= f["top"] - 1 and box["bottom"] <= f["bottom"] + 1 for f in frames)


def wells_to_click(page):
    """Two Missouri wells from the day's file with a ruler to draw, a symbol nothing covers and a name that takes one line (a second line takes a fact's room)."""
    rows = json.loads((SITE / "data/obs_wells.geojson").read_text(encoding="utf-8"))["features"]
    good = [r["properties"]["name"] for r in rows if r["properties"].get("in_missouri") and r["properties"].get("percentile_class")
            and all(r["properties"].get(key) is not None for key in ("lb_1yr", "lb_6mo", "level_ft", "level_date", "trend"))]
    names = [name for name in good if good.count(name) == 1 and len(name) < 25 and page.evaluate(SYMBOL_AT, name)]
    return [names[0], names[len(names) // 2]] if len(names) > 1 else names


def click_record(page, name):
    at = page.evaluate(SYMBOL_AT, name)
    if not at:
        return False
    page.mouse.click(at["x"], at["y"])
    page.wait_for_timeout(700)   # the message for screen readers, the figures' numbers, the chart
    return True


def details_beside_map(page, base, width, height):
    """Check 10: one click after another on each tab, with the mouse, on the map."""
    window = {"left": 0, "top": 0, "right": width, "bottom": height}
    for tab, name, _ in HUB_TABS:
        if tab not in CLICKS:
            continue
        open_tab(page, base, tab)
        at = f"{name} at {width} by {height}"
        rest = page.evaluate(MEASURE_CHOICE)
        check(f"{at}: before a click the rail opens with the answer, and no details", rest["railOrder"][0] == "hub-headline" and "hub-details" not in rest["railOrder"] and inside(rest["answer"], rest["rail"], window), rest["railOrder"])
        check(f"{at}: and a one-line hint in the first screen", rest["hintLines"] == 1 and inside(rest["hint"], rest["rail"], window), [rest["hintLines"], rest["hint"]])
        row = ["hub-filters"] if ".hub-filters" in PARTS[tab] else []
        check(f"{at}: the page's order is the search row if it has one, the map, the rail, the table, with no reordering by style", rest["domOrder"] == [*row, "hub-mapcol", "hub-side", "hub-below-map"] and not rest["reordered"], rest["domOrder"])
        if width == 1440:   # the strip over the state line is just tall enough for Iowa's name (fitMissouri, components.js)
            shown = page.evaluate("""() => [...document.querySelectorAll("main > .view:not([hidden]) .at-statename.is-shown")].map((name) => name.textContent)""")
            check(f"{at}: Iowa is named on the map, with the other states round Missouri", {"IOWA", "ILLINOIS", "KENTUCKY", "OKLAHOMA", "KANSAS"} <= set(shown), shown)
        names = CLICKS[tab] or wells_to_click(page)
        check(f"{at}: there are records to click", len(names) >= 2, names)
        for record in names:
            page.evaluate("""document.querySelector("main > .view:not([hidden]) .hub-side").scrollTop = 400""")
            label = f"{at}, {record}"
            if not check(f"{label}: its symbol can be clicked", click_record(page, record)):
                continue
            now = page.evaluate(MEASURE_CHOICE)
            check(f"{label}: its details are the first part of the rail", now["name"] == record and now["railOrder"][:2] == ["hub-details", "hub-headline"], [now["name"], now["railOrder"]])
            out = {part: box for part, box in now["boxes"].items() if not inside(box, now["rail"], window)}
            check(f"{label}: its name, reading, words and ruler are inside the first screen", not out, [out, now["rail"]])
            check(f"{label}: the card gives the reading and its date", re.search(r"\d.*\b(%|cfs|ft)", now["card"]) and re.search(r"[A-Z][a-z]{2} (\d{1,2}|20\d\d)", now["card"]), now["card"])
            # A gage with no daily mean yet shows its latest reading instead.
            facts = ["Daily mean flow" if fact == "Latest reading" else fact for fact in now["facts"]]
            check(f"{label}: no fact is missing", facts == FACTS[tab], now["facts"])
            seen = sum(inside(fact, now["rail"], window) for fact in now["factBoxes"])
            check(f"{label}: {FIRST_FACTS[tab][width]} facts or more are inside the first screen", seen >= FIRST_FACTS[tab][width], [seen, now["rail"], now["factBoxes"]])
            words = {"lakes": r"\(class: .*% full|At or above|reports a level only", "streamflow": r"normal( for the date)?:|^Normal|Not ranked", "groundwater": r"Rising|Falling|Steady|No 30-day trend"}[tab]
            check(f"{label}: the card shows its class as the map draws it, and says it", now["cardClass"]["symbol"] and re.search(words, now["cardClass"]["words"]), now["cardClass"])
            # The rail runs down the map's column: from the search row, where there is one, to the map's foot (8 px of air over its first line).
            rail, frame = now["rail"], now["frame"]
            top = now["row"]["top"] + 8 if now["row"] else frame["top"]
            check(f"{label}: the rail is as tall as the map's column and beside it", abs(rail["top"] - top) <= 1 and abs(rail["bottom"] - frame["bottom"]) <= 1 and rail["left"] > frame["right"], [rail, top, frame])
            check(f"{label}: the rail is back at its top", now["railTop"] == 0, now["railTop"])
            check(f"{label}: the map's center and zoom are unchanged", now["map"] == rest["map"], [rest["map"], now["map"]])
            check(f"{label}: the page's scroll is unchanged", now["scroll"] == rest["scroll"], [rest["scroll"], now["scroll"]])
            check(f"{label}: one symbol and one row are marked, both its own", len(now["onMap"]) == 1 and now["onMap"][0].startswith(record) and now["rows"] == [record], [now["onMap"], now["rows"]])
            check(f"{label}: a screen reader hears its name", now["said"].startswith(f"{record} selected."), now["said"])
            check(f"{label}: no card covers its neighbors on the map", now["cards"] == 0, now["cards"])
            past_year(page, f"#view-{tab}", label, window, now)


def past_year(page, view, label, window, before):
    """Check 13: one click on "Past year" shows the whole chart in the rail, and nothing else moves."""
    try:   # the year of readings is a file of its own
        page.wait_for_selector(f"{view} .hub-details .hub-chart__plot", timeout=8000)
    except Exception:  # noqa: BLE001 (no chart for this record)
        pass
    spot = """(css) => { const el = document.querySelector(css); if (!el || !el.checkVisibility({ visibilityProperty: true })) return null;
      const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; }"""
    plot, link = page.evaluate(spot, f"{view} .hub-details .hub-chart__plot"), page.evaluate(spot, f"{view} .hub-to-chart")
    if not plot:
        check(f"{label}: no chart of its past year, so no link to one", link is None, link)
        return
    if not check(f"{label}: 'Past year' is inside the first screen", inside(link, before["rail"], window), [link, before["rail"]]):
        return
    page.click(f"{view} .hub-to-chart")
    page.wait_for_timeout(200)
    now = page.evaluate(MEASURE_CHOICE)
    title, plot = page.evaluate(spot, f"{view} .hub-details .hub-chart__title"), page.evaluate(spot, f"{view} .hub-details .hub-chart__plot")
    check(f"{label}: one click on it shows the whole chart in the rail", inside(title, now["rail"], window) and inside(plot, now["rail"], window), [title, plot, now["rail"]])
    check(f"{label}: and the page and the map hold still", now["scroll"] == before["scroll"] and now["map"] == before["map"], [now["scroll"], now["map"]])
    check(f"{label}: and the keyboard is on the chart", page.evaluate("document.activeElement.matches('.hub-details .hub-chart__plot')"))


def open_fresh(page, base, tab):
    """Open a tab as a new visit: nothing chosen, no filter, the map where it starts."""
    page.goto("about:blank")
    open_tab(page, base, tab)


def rest_of_the_layout(page, base):
    """Check 11, at 1280 by 800."""
    page.set_viewport_size({"width": 1280, "height": 800})
    for tab, name, _ in HUB_TABS:
        if tab not in CLICKS:
            continue
        open_fresh(page, base, tab)
        view = f"#view-{tab}"
        # Only the rail scrolls when the pointer is over it.
        rail = page.locator(f"{view} .hub-side")
        box = rail.bounding_box()
        page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
        page.mouse.wheel(0, 120)
        page.wait_for_timeout(400)
        check(f"{name}: turning the wheel over the rail scrolls the rail only", rail.evaluate("(el) => el.scrollTop") > 0 and page.evaluate("window.scrollY") == 0)
        check(f"{name}: the rail takes keyboard focus and has a name", rail.evaluate("(el) => el.tabIndex === 0 && el.getAttribute('role') === 'region' && !!el.getAttribute('aria-label')"))
        # Nothing lost: each part is where it belongs, once (the search box's example is in the box).
        for where, parts in PARTS[tab].items():
            words = page.eval_on_selector_all(f"{view} {where} :is(h3, h4, label, button, p, input)", "(els) => els.filter((el) => el.checkVisibility()).map((el) => el.placeholder || el.textContent.trim())")
            gone = [part for part in parts if words.count(part) != 1]
            check(f"{name}: {where} has every part it should, once", not gone, [gone, words])
        # A row clicked lower down the page: the row stays put, the details change beside it, the map holds still.
        page.evaluate(f"document.querySelector('{view} .hub-tablebox').scrollIntoView()")
        page.wait_for_timeout(300)
        before = page.evaluate(MEASURE_CHOICE)
        row = page.locator(f"{view} .hub-tablebox tbody tr").nth(6)
        top, words = row.bounding_box()["y"], row.locator(".hub-row-button").text_content()
        row.locator(".hub-row-button").click()
        page.wait_for_timeout(700)
        now = page.evaluate(MEASURE_CHOICE)
        window = {"left": 0, "top": 0, "right": 1280, "bottom": 800}
        check(f"{name}: a row chosen lower down stays under the pointer", abs(row.bounding_box()["y"] - top) <= 1, [top, row.bounding_box()])
        check(f"{name}: and its details are in the window beside it", now["name"] == words and inside(now["boxes"]["card"], now["rail"], window), [words, now["name"], now["boxes"]["card"]])
        check(f"{name}: and the map has not moved", now["map"] == before["map"], [before["map"], now["map"]])
        check(f"{name}: a screen reader hears the row's name", now["said"].startswith(f"{words} selected."), now["said"])
        # The button beside the name: no record chosen again, the answer and the key back at the top of the rail.
        page.evaluate("scrollTo(0, 0)")
        page.click(f"{view} .hub-back")
        page.wait_for_timeout(500)
        back = page.evaluate(MEASURE_CHOICE)
        check(f"{name}: the button beside the name brings back the answer, the hint and the map key", back["railOrder"][:2] == ["hub-headline", "hub-keybox"] and back["railTop"] == 0 and inside(back["answer"], back["rail"], window) and inside(back["hint"], back["rail"], window) and back["key"], [back["railOrder"], back["key"]])
        check(f"{name}: and nothing is marked on the map, in the table or in the address", not back["onMap"] and not back["rows"] and back["address"] == f"#/{tab}" and back["map"] == before["map"], [back["onMap"], back["rows"], back["address"]])
        check(f"{name}: and a screen reader hears it, with the focus at the answer", back["said"].startswith("No ") and "map key" in back["said"] and back["focus"] == f"{tab}-headline-title", [back["said"], back["focus"]])

    # A gage in the table that the map's view does not reach.
    open_fresh(page, base, "streamflow")
    far = page.evaluate("""() => {
      const view = document.querySelector("#view-streamflow"), frame = view.querySelector(".hub-map").getBoundingClientRect();
      const out = [...view.querySelectorAll(".hub-symbol")].find((m) => { const r = m.getBoundingClientRect(); return r.right < frame.left - 20 || r.left > frame.right + 20 || r.top > frame.bottom + 20; });
      return out ? out.title : null;
    }""")
    row = page.locator("#view-streamflow .hub-row-button", has_text=far).first
    page.evaluate("document.querySelector('#view-streamflow .hub-tablebox').scrollIntoView()")
    row.scroll_into_view_if_needed()
    before = page.evaluate(MEASURE_CHOICE)
    row.click()
    page.wait_for_timeout(500)
    note = page.locator("#view-streamflow .hub-details__note")
    said = page.evaluate("document.getElementById('hub-announcer').textContent")
    check("Streamflow: and the screen reader's message says so too", said.startswith(f"{far} selected.") and said.endswith("outside the part of the map now shown.") and "marked on the map" not in said, said)
    check("Streamflow: a gage outside the map's view says so, and the map holds still", "outside the part of the map now shown" in note.inner_text() and page.evaluate(MEASURE_CHOICE)["map"] == before["map"], [far, note.inner_text()])
    note.locator("button").click()
    page.wait_for_timeout(500)
    now = page.evaluate(MEASURE_CHOICE)
    window = {"left": 0, "top": 0, "right": 1280, "bottom": 800}
    check("Streamflow: its button brings it into view, and the note goes", now["map"] != before["map"] and not note.inner_text().strip(), note.inner_text())
    spot = page.evaluate("""() => { const r = document.querySelector("#view-streamflow .hub-symbol--chosen").getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; }""")
    check("Streamflow: and the map, scrolled past before, is in the window with the gage on it", before["frame"]["top"] < 0 and inside(now["frame"], window) and inside(spot, now["frame"]), [before["frame"], now["frame"], spot])
    check("Streamflow: and its details are still beside it", inside(now["boxes"]["card"], now["rail"], window), now["boxes"]["card"])
    check("Streamflow: and a screen reader hears that", now["said"] == f"{far} is now shown on the map.", now["said"])
    missouri = page.evaluate("""() => { const map = window.testMaps.find((m) => document.querySelector("#view-streamflow").contains(m.getContainer()));
      return map.getBounds().contains([38.5767, -92.1735]) && map.getBounds().contains([39.0997, -94.5786]) && map.getBounds().contains([38.627, -90.1994]); }""")
    check("Streamflow: and the map still shows Jefferson City, Kansas City and St. Louis", missouri)

    # Filters: the sentence has every choice with its count; search, count and Clear work.
    for tab, name, blank in (("streamflow", "Streamflow", "condition"), ("groundwater", "Groundwater", "trend")):
        open_fresh(page, base, tab)
        view = f"#view-{tab}"
        pairs = page.evaluate("""(tab) => [...document.querySelectorAll(`#view-${tab} .at-blank`)].map((s) => {
          const menu = document.getElementById(s.id.replace("-blank-", "-filter-"));
          const numbers = (select) => [...select.options].slice(1).map((o) => (o.textContent.match(/, (\\d+) /) || [])[1]);
          return { id: s.id, same: [...s.options].map((o) => o.value).join("|") === [...menu.options].map((o) => o.value).join("|"), counts: numbers(s).join() === numbers(menu).join() && numbers(s).every(Boolean), menuHidden: !menu.checkVisibility(), chosen: s.selectedOptions[0].textContent };
        })""", tab)
        check(f"{name}: each filter shows once, in the sentence, with every choice and its count", len(pairs) == 3 and all(p["same"] and p["counts"] and p["menuHidden"] for p in pairs), pairs)
        check(f"{name}: the chosen words carry no count", not any(re.search(r", \d", p["chosen"]) for p in pairs), pairs)
        first = page.locator(f"{view} .hub-tablebox .hub-row-button").first.text_content()
        page.locator(f"{view} .hub-tablebox .hub-row-button").first.click()
        page.fill(f"#{tab}-search", "zzzz no such record")
        page.wait_for_timeout(500)
        count = page.inner_text(f"{view} .hub-count")
        check(f"{name}: a search counts its matches, and the chosen record's details say it is hidden", count.startswith("Showing 0 of") and "hidden by the current filters" in page.inner_text(f"{view} .hub-details__note"), [count, first])
        page.click(f"{view} .hub-clear")
        page.wait_for_timeout(300)
        check(f"{name}: Clear filters brings every record back and the note goes", page.inner_text(f"{view} .hub-count").startswith("Showing all") and not page.inner_text(f"{view} .hub-details__note").strip() and page.evaluate("document.activeElement.id") == f"{tab}-search")
        page.select_option(f"#{tab}-blank-{blank}", index=2)
        page.wait_for_timeout(300)
        check(f"{name}: a choice in the sentence filters the table", re.match(r"Showing [\d,]+ of the", page.inner_text(f"{view} .hub-count")), page.inner_text(f"{view} .hub-count"))

    # Drought keeps its own order: the answer, its filters, the key, then the county.
    open_fresh(page, base, "drought")
    now = page.evaluate("""() => ({ order: [...document.querySelectorAll("#view-drought .hub-side > *")].map((el) => el.className.split(" ")[0]),
      filters: [...document.querySelectorAll("#view-drought .hub-side .hub-filters :is(select, input)")].filter((el) => el.checkVisibility()).length, title: document.querySelector("#drought-details-title").textContent,
      scrolls: getComputedStyle(document.querySelector("#view-drought .hub-side")).overflowY })""")
    check("Drought: its rail is as it was", now["order"] == ["hub-headline", "hub-filters", "hub-keybox", "hub-details", "hub-rail-more", "hub-asknext"] and now["filters"] >= 1 and now["title"] == "Chosen county" and now["scrolls"] == "visible", now)


def filters_in_first_screen(page, base, width, height):
    """Check 12: search, count and Clear beside the map, whatever is chosen or typed."""
    window = {"left": 0, "top": 0, "right": width, "bottom": height}
    where = """(view) => Object.fromEntries([["search", "input[type=search]"], ["count", ".hub-count"], ["clear", ".hub-clear"], ["map", ".hub-mapframe"]].map(([name, css]) => {
      const el = document.querySelector(`${view} ${css}`); if (!el.checkVisibility()) return [name, null];
      const r = el.getBoundingClientRect(); return [name, { left: r.left, top: r.top, right: r.right, bottom: r.bottom }]; }))"""
    for tab, name, blank in (("streamflow", "Streamflow", "condition"), ("groundwater", "Groundwater", "trend")):
        open_fresh(page, base, tab)
        view, at = f"#view-{tab}", f"{name} at {width} by {height}"
        rest = page.evaluate(where, view)
        check(f"{at}: the search box and the count are in the first screen, over the map", all(inside(rest[part], window) and rest[part]["bottom"] <= rest["map"]["top"] for part in ("search", "count")), rest)
        check(f"{at}: the whole map frame is too", inside(rest["map"], window), rest["map"])
        page.select_option(f"#{tab}-blank-{blank}", index=3)
        page.wait_for_timeout(400)
        now = page.evaluate(where, view)
        check(f"{at}: after a filter is chosen so are the count and Clear filters", page.evaluate("scrollY") == 0 and all(inside(now[part], window) for part in ("search", "count", "clear")), now)
        check(f"{at}: and the count says how many match", re.match(r"Showing [\d,]+ of the", page.inner_text(f"{view} .hub-count")), page.inner_text(f"{view} .hub-count"))
        page.click(f"{view} .hub-clear")
        page.fill(f"#{tab}-search", "a river with a long name near a town")
        page.wait_for_timeout(600)
        now = page.evaluate(where, view)
        check(f"{at}: typing a search moves neither the box nor the map", now["search"] == rest["search"] and now["map"] == rest["map"] and inside(now["clear"], window), [rest, now])
        check(f"{at}: and the head's sentence says the search to a screen reader", "a river with a long name" in page.text_content(f"{view} .at-sentence"), page.text_content(f"{view} .at-sentence"))


LONG_TABLES = (("streamflow", "Streamflow", "streamgages.geojson"), ("groundwater", "Groundwater", "obs_wells.geojson"))
# What a long table shows: its rows, the ones the browser draws now, its columns' left and right edges, its roles.
MEASURE_TABLE = """
(tab) => {
  const table = document.querySelector(`#view-${tab} .hub-tablebox .hub-table`), wrap = table.parentElement, box = wrap.getBoundingClientRect();
  const rows = [...table.tBodies[0].rows];
  const edges = (row) => [...row.cells].map((c) => { const r = c.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)].join("-"); }).join(" ");
  const inBox = rows.filter((tr) => { const r = tr.getBoundingClientRect(); return r.bottom > box.top + 40 && r.top < box.bottom; });
  const drawn = (tr) => tr.cells[0].firstChild.checkVisibility({ contentVisibilityAuto: true });
  // A cell whose words reach past its own edges, on either side.
  const spills = (cell) => { const r = cell.getBoundingClientRect(), words = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT), at = document.createRange();
    for (let n = words.nextNode(); n; n = words.nextNode()) { at.selectNodeContents(n); const w = at.getBoundingClientRect(); if (w.width && (w.left < r.left - 1 || w.right > r.right + 1)) return true; } return false; };
  return { rows: rows.length, first: rows[0].cells[0].textContent, last: rows[rows.length - 1].cells[0].textContent, skipped: rows.filter((tr) => !drawn(tr)).length, blank: inBox.filter((tr) => !drawn(tr)).length,
    head: edges(table.tHead.rows[0]), body: inBox.map(edges).filter((e, i, all) => all.indexOf(e) === i), cut: [table.tHead.rows[0], ...inBox].flatMap((tr) => [...tr.cells]).filter(spills).map((c) => c.textContent),
    heights: [...new Set(rows.map((tr) => tr.getBoundingClientRect().height))], roles: [table, table.tHead, table.tBodies[0], rows[0], rows[0].cells[0], rows[0].cells[1], table.tHead.rows[0].cells[0]].map((el) => el.getAttribute("role")).join(" "),
    named: document.getElementById(table.getAttribute("aria-labelledby")).textContent, stops: table.querySelectorAll('tbody [tabindex="0"]').length, top: wrap.scrollTop };
}
"""


# The text spacing a reader may set (WCAG 2.2, success criterion 1.4.12), after the page has loaded.
SPACED = "* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; }"
# A browser's translation: each text it knows is put, longer, in <font> tags inside the page's own element.
TRANSLATE = """
([tab, part]) => {
  const words = { "Flow (cfs)": "Caudal (pies c\u00fabicos por segundo)", "Condition": "Condici\u00f3n", "Percentile": "Percentil", "USGS ID": "Identificaci\u00f3n del USGS", "30-day trend": "Tendencia de 30 d\u00edas",
    "Depth to water (ft below land surface)": "Profundidad del agua (pies debajo de la superficie terrestre)", "Much below normal": "Muy por debajo de lo normal", "Below normal": "Por debajo de lo normal",
    "Above normal": "Por encima de lo normal", "Much above normal": "Muy por encima de lo normal", "Not ranked": "Sin clasificar", "Not enough data": "No hay suficientes datos", "not available": "no disponible por ahora" };
  const all = document.createTreeWalker(document.querySelector(`#view-${tab} .hub-tablebox .hub-table ${part}`), NodeFilter.SHOW_TEXT), known = [];
  for (let n = all.nextNode(); n; n = all.nextNode()) if (words[n.data.trim()]) known.push(n);
  for (const n of known) { const font = document.createElement("font"); font.appendChild(document.createElement("font")).textContent = words[n.data.trim()]; n.replaceWith(font); }
  return known.length;
}
"""


def copied_rows(page, view):
    """Drag from the second cell of the first row to the third cell of the third, press Ctrl+C: what was copied, and what should be."""
    page.context.grant_permissions(["clipboard-read", "clipboard-write"])
    want, start, end = page.evaluate("""(css) => { const rows = [...document.querySelectorAll(css)].slice(0, 3), text = (c) => c.textContent, at = (c) => c.getBoundingClientRect();
      const lines = [[...rows[0].cells].slice(1), [...rows[1].cells], [...rows[2].cells].slice(0, 3)].map((cells) => cells.map(text)), from = at(rows[0].cells[1]), to = at(rows[2].cells[2]);
      return [lines, [from.left + 2, from.top + 18], [to.right - 3, to.top + 18]]; }""", f"{view} .hub-tablebox tbody tr")
    page.mouse.move(*start)
    page.mouse.down()
    page.mouse.move(*end, steps=4)
    page.mouse.up()
    page.keyboard.press("Control+C")
    plain, rich = page.evaluate("""async () => { getSelection().removeAllRanges(); const [item] = await navigator.clipboard.read(), html = await (await item.getType("text/html")).text();
      const rows = [...new DOMParser().parseFromString(html, "text/html").querySelectorAll("table tr")];
      return [await navigator.clipboard.readText(), rows.map((tr) => [...tr.cells].map((c) => c.textContent))]; }""")
    return [line.split("\t") for line in plain.splitlines()], rich, want


def long_tables(page, base, width):
    """Check 16."""
    for tab, name, file in LONG_TABLES:
        open_fresh(page, base, tab)
        records = [f for f in json.loads((SITE / "data" / file).read_text(encoding="utf-8"))["features"] if f["properties"].get("active") is not False]
        view, at = f"#view-{tab}", f"{name} table at {width}"
        page.evaluate("(css) => document.querySelector(css).scrollIntoView()", f"{view} .hub-tablebox")
        page.wait_for_timeout(300)
        now = page.evaluate(MEASURE_TABLE, tab)
        check(f"{at}: every record of the day's file has its row", now["rows"] == len(records) > 300, [now["rows"], len(records)])
        check(f"{at}: the browser skips most rows, and none of those in view", now["skipped"] > 0.8 * now["rows"] and now["blank"] == 0, [now["skipped"], now["blank"]])
        check(f"{at}: every row's cells line up with the headers, and no text is cut", now["body"] == [now["head"]] and not now["cut"], [now["head"], now["body"][:2], now["cut"][:3]])
        check(f"{at}: every row is 36 px tall", now["heights"] == [36], now["heights"])
        check(f"{at}: screen readers get a table of rows and cells, its name with the count, and one Tab stop", now["roles"] == "table rowgroup rowgroup row rowheader cell columnheader" and str(len(records)) in now["named"] and now["stops"] == 1, [now["roles"], now["named"], now["stops"]])
        # The page's own search, and then the step a browser takes to show what it found.
        found = page.evaluate("""(words) => { getSelection().removeAllRanges(); if (!window.find(words, true)) return null; const at = getSelection().anchorNode.parentElement.closest(".hub-tablebox tbody tr");
          if (at) at.querySelector("button").scrollIntoView(); return at && at.cells[0].textContent; }""", now["last"])
        page.wait_for_timeout(300)
        then = page.evaluate(MEASURE_TABLE, tab)
        check(f"{at}: find in page finds the last row, out of view until then, and the row is drawn", found == now["last"] and then["top"] > 10000 and then["blank"] == 0, [found, then["top"], now["last"]])
        page.locator(f"{view} .hub-tablebox .hub-row-button[tabindex='0']").focus()
        for key, words in (("End", now["last"]), ("Home", now["first"])):
            page.keyboard.press(key)
            page.wait_for_timeout(200)
            got = page.evaluate("""() => { const b = document.activeElement, r = b.getBoundingClientRect(), box = b.closest(".hub-table-wrap").getBoundingClientRect(); return [b.textContent, r.top >= box.top && r.bottom <= box.bottom]; }""")
            check(f"{at}: the {key} key goes to its row, in view", got == [words, True], [got, words])
        # A filter, a search and a sort: the right rows, in order, with the columns where they were.
        word = "river" if tab == "streamflow" else "mo005"
        page.fill(f"#{tab}-search", word)
        page.wait_for_timeout(300)
        few = page.evaluate(MEASURE_TABLE, tab)
        want = sum(word in f"{f['properties'].get('name') or ''} {f['properties']['id']}".lower() for f in records)
        check(f"{at}: a search shows its matches, and the columns hold still", few["rows"] == want > 1 and few["head"] == now["head"] and few["body"] == [now["head"]] and few["stops"] == 1, [few["rows"], want, few["head"], now["head"]])
        page.click(f"{view} .hub-clear")
        page.locator(f"{view} .hub-tablebox .hub-sort").first.click()
        page.wait_for_timeout(300)
        back = page.evaluate(MEASURE_TABLE, tab)
        check(f"{at}: Clear filters and a second press of the name's header give every row, last name first", back["rows"] == len(records) and back["first"] == now["last"] and back["stops"] == 1, [back["rows"], back["first"]])
        # The longest name, chosen, is bold: its column grows to hold it, the headers with it, and goes back after.
        longest = page.evaluate("(css) => { const all = [...document.querySelectorAll(css)].sort((a, b) => b.offsetWidth - a.offsetWidth); all[0].click(); return all[0].textContent; }", f"{view} .hub-tablebox .hub-row-button")
        page.evaluate("(css) => document.querySelector(css).scrollIntoView()", f"{view} .hub-tablebox tr.is-selected")
        page.wait_for_timeout(300)
        bold = page.evaluate(MEASURE_TABLE, tab)
        check(f"{at}: the longest name still fits its column when it is chosen and bold", not bold["cut"] and bold["body"] == [bold["head"]], [longest, bold["cut"], bold["head"], bold["body"][:2]])
        page.evaluate("(css) => { const s = document.createElement('style'); s.id = 'spaced'; s.textContent = css; document.head.append(s); }", SPACED)
        page.wait_for_timeout(400)
        spaced = page.evaluate(MEASURE_TABLE, tab)
        check(f"{at}: when a reader spaces the text out, the columns widen and nothing runs over its neighbor, the chosen name included", not spaced["cut"] and spaced["body"] == [spaced["head"]] != bold["body"], [spaced["cut"][:6], spaced["head"], spaced["body"][:2]])
        page.evaluate("() => document.getElementById('spaced').remove()")
        page.wait_for_timeout(400)
        check(f"{at}: and they go back when the spacing does", page.evaluate(MEASURE_TABLE, tab)["head"] == bold["head"], bold["head"])
        page.click(f"{view} .hub-back")
        page.wait_for_timeout(200)
        plain = page.evaluate(MEASURE_TABLE, tab)
        check(f"{at}: and with none chosen the columns are as they were", plain["head"] == now["head"] == plain["body"][0], [plain["head"], now["head"]])
        page.emulate_media(media="print")
        paper = page.evaluate("""(css) => { const t = document.querySelector(css); return [t, t.tHead, t.tBodies[0].rows[300], t.tBodies[0].rows[300].cells[2]].map((el) => getComputedStyle(el).display).join(" "); }""", f"{view} .hub-tablebox .hub-table")
        page.emulate_media(media="screen")
        check(f"{at}: on paper it is an ordinary table", paper == "table table-header-group table-row table-cell", paper)
        page.evaluate("(css) => { document.querySelector(css).scrollIntoView(); document.querySelector(css + ' .hub-table-wrap').scrollTop = 0; }", f"{view} .hub-tablebox")
        page.wait_for_timeout(300)
        text, rich, want = copied_rows(page, view)
        check(f"{at}: rows copied as plain text keep a tab between values and a line for each row", text == want, [text, want])
        check(f"{at}: and pasted with their form they are a table of the same rows and cells", rich == want, [rich, want])
        for part, least in (("thead", 2), ("tbody", 100)):   # the headers first, as a translation comes in pieces
            changed = page.evaluate(TRANSLATE, [tab, part])
            page.wait_for_timeout(400)
            longer = page.evaluate(MEASURE_TABLE, tab)
            check(f"{at}: when a browser translates the {'headers' if part == 'thead' else 'rows'} into longer words, the columns widen and no text is cut", changed >= least and not longer["cut"] and longer["body"] == [longer["head"]] != plain["body"], [changed, longer["cut"][:6], longer["head"], longer["body"][:2]])


RIVER_GAGES = {"USGS-06893000": "Missouri River at Kansas City", "USGS-06934500": "Missouri River at Hermann",
               "USGS-07010000": "Mississippi River at St. Louis", "USGS-07024175": "Mississippi River at New Madrid"}


def river_callouts(page, base, width):
    """Check 17."""
    open_fresh(page, base, "streamflow")
    day = {f["properties"]["id"]: f["properties"] for f in json.loads((SITE / "data/streamgages.geojson").read_text(encoding="utf-8"))["features"]}
    got = page.evaluate("""() => { const f = document.querySelector("#view-streamflow .hub-map").getBoundingClientRect();
      return { frame: { left: f.left, top: f.top, right: f.right, bottom: f.bottom }, boxes: [...document.querySelectorAll("#view-streamflow .sf-callout .at-maplabel")].map((el) => { const r = el.getBoundingClientRect();
        return { words: [...el.children].map((line) => line.textContent), left: r.left, top: r.top, right: r.right, bottom: r.bottom }; }) }; }""")
    boxes, at = got["boxes"], f"Streamflow map at {width}"
    want = []
    for gage, title in RIVER_GAGES.items():
        r = day[gage]
        rank = "not ranked" if r["percentile_class"] in (None, "Not ranked") else r["percentile_class"].lower()
        want.append([title, f"{r['flow_cfs']:,} cfs, {rank}", *(["flow record since 2016"] if "Madrid" in title else [])])
    check(f"{at}: four river gages carry the day's readings, New Madrid with its record's first year", [box["words"] for box in boxes] == want, [boxes, want])
    check(f"{at}: each box is whole inside the map's frame", all(inside(box, got["frame"]) for box in boxes), got)
    apart = all(a["right"] <= b["left"] or b["right"] <= a["left"] or a["bottom"] <= b["top"] or b["bottom"] <= a["top"] for i, a in enumerate(boxes) for b in boxes[:i])
    check(f"{at}: and none touches another", apart, boxes)
    caption = page.text_content("#view-streamflow .hub-mapbox .at-caption")
    check(f"{at}: the caption says four gages, and when New Madrid's record starts", "Four gages on the Missouri and Mississippi rivers" in caption and "New Madrid starts in 2016" in caption and "Three gages" not in caption, caption)


# A gage's latest reading as the file may give it, and the words the card must then hold.
READING = {"flow_kind": "latest reading", "flow_cfs": 1240, "flow_date": "2026-12-31", "percentile": None, "percentile_class": "Not ranked", "latest_cfs": 1240, "latest_time": "2026-12-31T18:45:00Z"}
LATEST = [
    ("both", {"latest_cfs": 1240, "latest_stage_ft": 4.1, "latest_time": "2026-12-31T18:45:00Z"}, "Latest reading 1,240 cfs, stage 4.1 ft, 12:45 PM Dec 31. The percentile uses the daily mean."),
    ("flow only, just before midnight", {"latest_cfs": 1240, "latest_stage_ft": None, "latest_time": "2027-01-01T05:59:00Z"}, "Latest reading 1,240 cfs, 11:59 PM Dec 31. The percentile uses the daily mean."),
    ("stage only, in summer", {"latest_cfs": None, "latest_stage_ft": 4.1, "latest_time": "2026-07-04T18:45:00Z"}, "Latest reading stage 4.1 ft, 1:45 PM Jul 4. The percentile uses the daily mean."),
    ("a gage with no rank", {"latest_cfs": 1240, "latest_stage_ft": 4.1, "latest_time": "2026-12-31T18:45:00Z", "percentile": None, "percentile_class": "Not ranked"}, "Latest reading 1,240 cfs, stage 4.1 ft, 12:45 PM Dec 31."),
    # Where a gage has no daily mean, its large figure is that reading already: only what the figure leaves out.
    ("the large figure is that reading", {**READING, "latest_stage_ft": 4.1}, "Stage 4.1 ft, read at 12:45 PM Dec 31."),
    ("the large figure is that reading, with no stage", {**READING, "latest_stage_ft": None}, "Read at 12:45 PM Dec 31."),
    ("nothing measured", {"latest_cfs": None, "latest_stage_ft": None, "latest_time": None}, None),
    ("no time", {"latest_cfs": 1240, "latest_stage_ft": 4.1, "latest_time": None}, None),
    ("an older file", {}, None),
]


# The names under the chosen gage's ruler: the last one, whether each is clear of the next and inside the card, and the spoken words.
RULER_NAMES = """
() => {
  const ruler = document.querySelector("#view-streamflow .hub-details .pp-ruler"), card = ruler.closest(".pp-card").getBoundingClientRect();
  const names = [...ruler.querySelectorAll(".pp-ruler__lb")], boxes = names.map((el) => el.getBoundingClientRect());
  return { last: names[names.length - 1].textContent, spoken: ruler.getAttribute("aria-label"), boxes: boxes.map((b) => [Math.round(b.left), Math.round(b.right)]),
    apart: boxes.every((b, i) => b.right <= card.right - 4 && (!i || b.left >= boxes[i - 1].right + 4)) };
}
"""


def latest_readings(browser, base, width, height):
    """Check 18, with the day's file changed for one gage (so without the offline copy, which would answer first)."""
    context = browser.new_context(viewport={"width": width, "height": height}, service_workers="block")
    context.add_init_script(KEEP_MAPS)
    page = context.new_page()
    open_tab(page, base, "about")
    window = {"left": 0, "top": 0, "right": width, "bottom": height}
    text = (SITE / "data/streamgages.geojson").read_text(encoding="utf-8")
    for label, fields, words in LATEST:
        data = json.loads(text)
        gage = next(f["properties"] for f in data["features"] if f["properties"]["id"] == "USGS-06934000")
        for key in ("latest_cfs", "latest_stage_ft", "latest_time"):
            gage.pop(key, None)
        gage.update(fields)
        page.route("**/streamgages.geojson*", lambda route, _, body=json.dumps(data): route.fulfill(status=200, content_type="application/json", body=body))
        page.goto("about:blank")
        page.goto(base + "index.html#/streamflow?id=USGS-06934000")
        page.wait_for_function(READY, timeout=LOAD_MS)
        page.wait_for_timeout(700)
        line = page.locator("#view-streamflow .sf-latest")
        got = line.text_content().replace("\u00a0", " ") if line.count() else None
        at = f"Streamflow at {width}, latest reading ({label})"
        check(f"{at}: {'the card gives it beside the daily mean' if words else 'the card says nothing extra'}", got == words, got)
        now = page.evaluate(MEASURE_CHOICE)
        check(f"{at}: the {gage['flow_kind']} is still the card's large figure", f"{gage['flow_cfs']:,} cfs {gage['flow_kind']}" in now["card"], now["card"])
        ruler = page.evaluate(RULER_NAMES)
        mean = bool(words) and gage["flow_kind"] == "daily mean"
        check(f"{at}: the ruler's last reading is named {'for its full day' if mean else 'Latest'}, and its names stand apart", ruler["last"] == ("Full day" if mean else "Latest") and ruler["apart"] and ("the newest full day" in ruler["spoken"]) == mean, ruler)
        note = page.text_content("#view-streamflow .hub-details .hub-figure-note")
        check(f"{at}: the note says the time is Central only when there is one", ("Central time" in note) == bool(words), note)
        if label == "both":
            seen = sum(inside(fact, now["rail"], window) for fact in now["factBoxes"])
            # Two lines also where the daily mean itself is long (New Madrid, 449,000 cfs).
            next(f["properties"] for f in data["features"] if f["properties"]["id"] == "USGS-07024175").update(latest_cfs=434000, latest_stage_ft=11.77, latest_time="2027-01-01T00:00:00Z")
            long_body = json.dumps(data)
            check(f"{at}: {FIRST_FACTS['streamflow'][width]} facts or more are still inside the first screen", seen >= FIRST_FACTS["streamflow"][width], [seen, now["factBoxes"], now["rail"]])
        page.unroute("**/streamgages.geojson*")
    page.route("**/streamgages.geojson*", lambda route: route.fulfill(status=200, content_type="application/json", body=long_body))
    page.goto("about:blank")
    page.goto(base + "index.html#/streamflow?id=USGS-07024175")
    page.wait_for_function(READY, timeout=LOAD_MS)
    page.wait_for_timeout(700)
    got = page.evaluate("""() => { const p = document.querySelector("#view-streamflow .sf-latest"); return [p.textContent.replace(/\\s/g, " "), Math.round(p.getBoundingClientRect().height / parseFloat(getComputedStyle(p).lineHeight))]; }""")
    check(f"Streamflow at {width}: New Madrid's latest reading takes two lines", got == ["Latest reading 434,000 cfs, stage 11.77 ft, 6:00 PM Dec 31. The percentile uses the daily mean.", 2], got)
    ruler = page.evaluate(RULER_NAMES)
    check(f"Streamflow at {width}: and the names under its ruler, closer than most, stand apart", ruler["last"] == "Full day" and ruler["apart"], ruler)
    note = page.text_content("#view-streamflow .hub-details .hub-figure-note")
    check(f"Streamflow at {width}: and its note says the record starts in 2016", "flow record starts in 2016" in note, note)
    context.close()


def on_a_phone(browser, base):
    """On a phone the details follow the map, and a tap still opens the record's card."""
    context = browser.new_context(viewport={"width": 390, "height": 844})
    context.route(lambda url: not url.startswith(base), lambda route: route.abort())
    context.add_init_script(KEEP_MAPS)
    page = context.new_page()
    for tab, name, _ in HUB_TABS:
        if tab not in CLICKS:
            continue
        open_tab(page, base, tab)
        names = (CLICKS[tab] or wells_to_click(page))[:1]
        page.evaluate("""document.querySelector("main > .view:not([hidden]) .hub-mapframe").scrollIntoView({ block: "center" })""")
        page.wait_for_timeout(300)
        # A phone's map is small and crowded, so the click goes to the symbol itself, not to a place on the screen.
        page.evaluate("""(name) => [...document.querySelectorAll("main > .view:not([hidden]) .hub-symbol")].find((m) => m.title === name || m.title.startsWith(name + ":")).click()""", names[0])
        page.wait_for_timeout(700)
        now = page.evaluate(MEASURE_CHOICE)
        check(f"{name} on a phone: the details follow the map, first in the rail", now["name"] == names[0] and now["railOrder"][0] == "hub-details" and now["rail"]["top"] >= now["frame"]["bottom"], [now["name"], now["railOrder"]])
        check(f"{name} on a phone: the map's card opens, and nothing scrolls sideways", now["cards"] == 1 and page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), now["cards"])
    context.close()


def offline_pages():
    """The short page shown for Drawdown with no connection, in the three places that write it."""
    for where in ("site/sw.js", "offline/serve_offline.py", "offline/serve_offline.ps1"):
        text = (REPO / where).read_text(encoding="utf-8")
        pages = re.findall(r"<!doctype html>.*?</html>", text, flags=re.S | re.I)
        found = [m.group(0) for p in pages for m in NUMBERED.finditer(p)]
        check(f"{where}: its offline page names Drawdown without a number", pages and not found and any("<h1>Drawdown" in p for p in pages), found)


def offline_guide():
    """The guide in the offline download names the survey's drawdown section by its name only."""
    text = (REPO / "offline/README-OFFLINE.txt").read_text(encoding="utf-8")
    found = [m.group(0) for m in re.finditer(r"\bsection\s+\d+\.\d|\(\d\.\d\)", text, re.I)] + [m.group(0) for m in NUMBERED.finditer(text)]
    check("offline/README-OFFLINE.txt: no plate, figure or section numbers", not found, found)


def found_in(files, pattern):
    """Every match of a pattern in some files, as "path: words"."""
    return [f"{path.relative_to(REPO)}: {re.sub(r'\s+', ' ', m.group(0))}" for path in files for m in pattern.finditer(path.read_text(encoding="utf-8"))]


def code_comments():
    """The styles' and scripts' comments, and the two guides to them, describe what the code draws now."""
    code = [path for folder in ("css", "js") for kind in ("*.css", "*.js") for path in sorted((SITE / folder).rglob(kind))]
    guides = [REPO / "DESIGN.md", REPO / "docs/FRONTEND.md"]
    found = found_in(code + guides, OLD_COMMENT)
    check("site/css, site/js, DESIGN.md and docs/FRONTEND.md: none describes the numbers taken out", code and not found, " | ".join(found[:12]))
    written = [*code, *sorted(REPO.glob("*.md")), *sorted((REPO / "docs").rglob("*.md")), *sorted((REPO / "offline").glob("*.*"))]
    # Reported by file only, so a name never lands in a public log.
    named = sorted({where.split(": ")[0] for where in found_in([path for path in written if path.is_file()], CREDITED)})
    check("guides and comments: no decision is credited to a person by name", not named, named)


def main():
    server = ui_check.serve()
    base = f"http://127.0.0.1:{server.server_address[1]}/"
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context(viewport={"width": 1440, "height": 900})
        context.route(lambda url: not url.startswith(base), lambda route: (errors.append("outside: " + route.request.url[:100]), route.abort()))
        page = context.new_page()
        page.on("pageerror", lambda e: errors.append(f"page error: {e}"))
        page.on("console", lambda m: m.type == "error" and "Failed to load resource" not in m.text and errors.append(f"console error: {m.text[:200]}"))
        tab_bar(page, base)
        every_tab(page, base)
        atlas_list(page, base)
        about_words(page, base)
        context.close()
        for width, height in ui_check.SIZES:
            context = browser.new_context(viewport={"width": width, "height": height})
            context.route(lambda url: not url.startswith(base), lambda route: (errors.append("outside: " + route.request.url[:100]), route.abort()))
            context.add_init_script(KEEP_MAPS)
            page = context.new_page()
            page.on("pageerror", lambda e: errors.append(f"page error: {e}"))
            details_beside_map(page, base, width, height)
            filters_in_first_screen(page, base, width, height)
            long_tables(page, base, width)
            river_callouts(page, base, width)
            latest_readings(browser, base, width, height)
            if width == 1280:
                rest_of_the_layout(page, base)
            context.close()
        check("no browser error and no request to another website", not errors, errors[:5])
        on_a_phone(browser, base)
        without_data(browser, base)
        browser.close()
        layers_hold_still(p, base)
    offline_pages()
    offline_guide()
    code_comments()
    server.shutdown()
    failed = [name for name, ok in RESULTS if not ok]
    print(f"\n{len(RESULTS) - len(failed)} of {len(RESULTS)} checks passed.")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
