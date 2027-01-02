#!/usr/bin/env python3
"""
Browser test of the Upper Missouri River reservoirs on Lake groups
(site/index.html#/groups), added in version 1.2.

It serves site/ on a free local port and checks:
  1. the new group is one more bar, under its own heading, with the line that
     says why it is there; its numbers are the data file's;
  2. choosing it shows the system total, the total a year ago and the gap to
     56.1 million acre-feet, and each of the six reservoirs' storage, level
     and release beside the same day a year ago, with no link to the Lakes
     tab, where these lakes are not shown;
  3. the other groups are as they were: "Lakes in and near Missouri"
     still has 15 lakes, each linked to its card on the Lakes tab;
  4. none of the six is on the Lakes tab;
  5. on a normal morning, when the Corps has not posted the day's storages yet,
     the group is dated by its own day and never called "today"; readings more
     than 2 days old are marked "Stale";
  6. with one reservoir missing the page says "5 of 6 reservoirs reporting",
     compares no part total, and says the earlier percents are for all six;
     with all missing it says "not available", never 0; with flood storage in
     use the percent passes 100 and the bar stays inside;
  7. the words for screen readers and the CSV say what the percent is of;
  8. no sideways scroll and no text under 11 px at 1440, 1280 and 390 pixels
     wide, and the reservoir table takes keyboard focus;
  9. on paper Figure 1 starts on page 1, under the title, and each kind of group is whole on one page with its heading.
No browser error and no request to another website.

The records for 5 and 6 are made by the pipeline's own code from made-up
readings (made_up), so they are what a real run would write. The other groups
are dated the file's day with none kept, as when every lake answered: a late
lake in the published file is test_v12_lakes.py's subject, not this one's.

Run from the top folder of the repository:
    python3 tests/ui/test_v12_groups.py [--shots DIR]
Exit status 0 means every check passed. Needs Python Playwright with Chromium.
"""

import copy
import csv
import json
import re
import shutil
import subprocess
import sys
import tempfile
from datetime import date, timedelta
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "scripts"))
sys.path.insert(0, str(REPO))
import ui_check  # noqa: E402  (the shared server and agreement click)
from pipeline.sources import upper_missouri  # noqa: E402  (standard library only)
from playwright.sync_api import sync_playwright  # noqa: E402

GROUPS = json.loads((REPO / "site/data/lake_groups.json").read_text(encoding="utf-8"))
UPPER_ID = "upper_missouri"
UPPER = next(g for g in GROUPS["data"] if g["group_id"] == UPPER_ID)
# The page's day is the lakes file's: the groups file's is older while its statewide total is a kept one.
FILE_DAY = date.fromisoformat(json.loads((REPO / "site/data/lakes.geojson").read_text(encoding="utf-8"))["metadata"]["data_date"])
for other in GROUPS["data"]:
    if other is not UPPER:
        other["as_of"] = FILE_DAY.isoformat()
        other.pop("kept", None)
LAKE_NAMES = ["Fort Peck Lake", "Lake Sakakawea", "Lake Oahe", "Lake Sharpe", "Lake Francis Case", "Lewis and Clark Lake"]
WHICH = "The Corps' six reservoirs on the Missouri River upstream of Missouri, by their dams: Fort Peck, Garrison, Oahe, Big Bend, Fort Randall and Gavins Point."
WHY = "These lakes are outside Missouri. Their storage and releases affect the Missouri River's flow in Missouri."
CARD = ".view--groups .lg-chosen"
BAR = f'.view--groups .lg-bar[data-id="{UPPER_ID}"]'
NOTE = ".view--groups .lg-kind__note"
LEGEND = ".view--groups .lg-legend"
LOAD_MS = 90000   # generous: the test may share a busy machine

RESULTS = []
SHOTS = Path(sys.argv[sys.argv.index("--shots") + 1]) if "--shots" in sys.argv else None


def check(name, ok, detail=""):
    RESULTS.append((name, bool(ok)))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok or not detail else "\n    " + str(detail)[:600]), flush=True)


def words(page, selector):
    """An element's text on one line, or "" when it is not on the page."""
    found = page.query_selector(selector)
    return re.sub(r"\s+", " ", found.text_content()).strip() if found else ""


def million(acre_feet):
    return f"{acre_feet / 1e6:.1f} million acre-feet"


def long_date(day):
    return f"{day:%B} {day.day}, {day.year}"


def made_up(behind=0, silent=0, silent_days=400):
    """
    The group's record as the pipeline writes it on the file's day, from
    made-up readings: 80% of the base each day, 87% until half a year ago.
      behind       the newest storages and releases are this many days old
                   (levels are posted every hour, so they are not late)
      silent       how many reservoirs, from the last one up, stopped reporting
      silent_days  how many days ago they stopped (400: no reading at all)
    """
    readings = []
    for i, item in enumerate(upper_missouri.RESERVOIRS):
        stopped = silent_days if i >= len(upper_missouri.RESERVOIRS) - silent else 0
        days = {back: FILE_DAY - timedelta(days=back) for back in range(400)}
        readings.append({
            "storage": {day: round(item["base_af"] * (0.80 if back < 180 else 0.87), -3)
                        for back, day in days.items() if back >= max(behind, stopped)},
            "elevation": {day: 1500.25 for back, day in days.items() if back >= stopped},
            "outflow": {day: 10000 + i for back, day in days.items() if back >= max(behind, stopped)},
        })
    return upper_missouri.make_group(readings, FILE_DAY)


# The published record; made-up readings stand in on a day the Corps did not answer in full.
WHOLE = UPPER if UPPER["pct_full"] is not None and UPPER["storage_1yr_af"] is not None else made_up()


def reservoir_cells(page):
    """[[reservoir name, [latest storage, a year ago], [level, ...], [release, ...]], ...] as the page shows them."""
    return page.eval_on_selector_all(f"{CARD} .lg-members--upper tbody", """(bodies) => bodies.map((b) => {
        const name = b.querySelector('.lg-reservoir th').firstChild.textContent.trim();
        const rows = [...b.querySelectorAll('tr:not(.lg-reservoir)')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent.trim()));
        return [name, ...rows];
      })""")


def expected_cells(group):
    def text(value, places=0):
        return "not available" if value is None else f"{value:,.{places}f}"
    return [[r["lake_name"],
             [text(r["storage_af"]), text(r["storage_1yr_af"])],
             [text(r["elev_ft"], 2), text(r["elev_1yr_ft"], 2)],
             [text(r["outflow_cfs"]), text(r["outflow_1yr_cfs"])]] for r in group["reservoirs"]]


class Visit:
    """A fresh browser window on one address, past the agreement box. group replaces the new group's record."""

    def __init__(self, browser, base, address, errors, size=(1440, 900), group=None):
        self.ctx = browser.new_context(viewport={"width": size[0], "height": size[1]}, service_workers="block")
        self.ctx.route(lambda url: not url.startswith(base), lambda route: (errors.append("outside: " + route.request.url[:80]), route.abort()))
        body = copy.deepcopy(GROUPS)
        if group is not None:
            body["data"] = [group if g["group_id"] == UPPER_ID else g for g in body["data"]]
        self.ctx.route("**/data/lake_groups.json*", lambda route: route.fulfill(json=body))
        self.page = self.ctx.new_page()
        self.page.on("pageerror", lambda e: errors.append(f"page error: {e}"))
        # A local copy has no base map file; the lakes map says so in the console.
        self.page.on("console", lambda m: m.type == "error" and "404" not in m.text and errors.append(f"console error: {m.text[:200]}"))
        self.page.goto(base + address, timeout=LOAD_MS)
        ui_check.accept_agreement(self.page)
        view = "lakes" if "#/lakes" in address else "groups"
        self.page.wait_for_selector(f'.view--{view} .hub-view[aria-busy="false"], .view--{view} .hub-view:not([aria-busy])', timeout=LOAD_MS)
        self.page.wait_for_timeout(800)

    def shot(self, name):
        if SHOTS:
            SHOTS.mkdir(parents=True, exist_ok=True)
            self.page.screenshot(path=str(SHOTS / f"{name}.png"), full_page=True)

    def close(self):
        self.ctx.close()


def whole_group(browser, base, errors):
    visit = Visit(browser, base, "index.html#/groups", errors, group=WHOLE)
    page = visit.page
    bars = page.eval_on_selector_all(".view--groups .lg-bar", "(all) => all.map((b) => b.dataset.id)")
    check("one bar per group in the file, the new group last", len(bars) == len(GROUPS["data"]) and bars[-1] == UPPER_ID, bars)
    note = words(page, NOTE)
    check("the line under its heading names the six and says why they are there", note.startswith(f"{WHICH} {WHY}"), note)
    check("and says what the bar measures", "percent of 56.1 million acre-feet" in note, note)
    bar = words(page, BAR)
    check("the bar's numbers are the file's", f"{WHOLE['pct_full']:.1f}%" in bar and f"{WHOLE['lb_1yr']:.1f}%" in bar, bar)
    spoken = words(page, f"{BAR} .visually-hidden")
    check("the bar's words for screen readers say what the percent is of", spoken.startswith(f"{WHOLE['pct_full']:.1f} percent of 56.1 million acre-feet") and "full" not in spoken, spoken)

    page.click(BAR)
    page.wait_for_selector(f"{CARD} .lg-members--upper", timeout=LOAD_MS)
    card = words(page, f"{CARD} .lk-card__words")
    total = sum(r["storage_af"] for r in WHOLE["reservoirs"])
    before = sum(r["storage_1yr_af"] for r in WHOLE["reservoirs"])
    as_of = date.fromisoformat(WHOLE["as_of"])
    check("the card's total is the six storages added up, with its day", f"On {as_of:%B} {as_of.day} the six reservoirs held {million(total)}." in card, card)
    check("the total a year ago is the six added up", f"A year earlier they held {million(before)}." in card, card)
    gap = total - WHOLE["capacity_af"]
    check("the gap to 56.1 million acre-feet", f"{million(abs(gap))} {'below' if gap < 0 else 'above'} 56.1 million acre-feet" in card, card)
    ruler = words(page, f"{CARD} .lk-ruler .visually-hidden")
    check("the six readings' words for screen readers say what the percent is of", "percent of 56.1 million acre-feet at six readings" in ruler and "percent full" not in ruler, ruler)
    shown = reservoir_cells(page)
    check("six reservoirs, upstream to downstream", [r[0] for r in shown] == LAKE_NAMES, shown)
    check("each one's storage, level and release, latest and a year ago, match the file", shown == expected_cells(WHOLE), shown)
    check("no reservoir links to the Lakes tab", page.locator(f'{CARD} a[href*="#/lakes"]').count() == 0)
    page.focus(f"{CARD} .lg-members--upper")
    check("the reservoir table takes keyboard focus", page.evaluate("document.activeElement.classList.contains('lg-members--upper')"))
    check("the address keeps the group", page.url.endswith(f"#/groups?id={UPPER_ID}"), page.url)
    visit.shot("groups-upper-1440")

    # The CSV says what this group's percent and capacity are.
    with page.expect_download(timeout=LOAD_MS) as download:
        page.click(".view--groups .hub-download")
    rows = list(csv.DictReader(Path(download.value.path()).read_text(encoding="utf-8-sig").splitlines()))
    mine = [r for r in rows if r["Group"] == UPPER["group_name"]]
    check("the CSV's note says its percent and capacity are of a planning level",
          len(mine) == 1 and mine[0]["Capacity (acre-ft)"] == str(WHOLE["capacity_af"])
          and "56.1 million acre-feet, the base of the Corps' annual flood control and multiple use zone" in mine[0]["Note"]
          and "The lakes can hold more" in mine[0]["Note"], mine)
    check("and no other group has a note", not any(r["Note"] for r in rows if r not in mine), rows[:2])

    # The first group, the "in and near Missouri" total, is as it was.
    page.click('.view--groups .lg-bar[data-id="statewide"]')
    page.wait_for_function(f"() => !document.querySelector('{CARD} .lg-members--upper')", timeout=LOAD_MS)
    links = page.eval_on_selector_all(f"{CARD} .lg-members tbody a", "(all) => all.map((a) => [a.getAttribute('href'), a.textContent])")
    check("the in and near Missouri group still has its 15 lakes, each linked", len(links) == 15 and all(h.startswith("#/lakes?id=") for h, _ in links), links)
    check("and none of the six", not set(LAKE_NAMES) & {name for _, name in links}, links)
    visit.close()


def lakes_tab(browser, base, errors):
    visit = Visit(browser, base, "index.html#/lakes", errors)
    text = visit.page.locator("main > .view--lakes").text_content()
    check("none of the six is on the Lakes tab", "Truman Lake" in text and not [n for n in LAKE_NAMES if n in text])
    visit.close()


def own_day(browser, base, errors):
    """The Corps posts the six storages after the morning run, so this group's day is usually the day before the others'."""
    group = made_up(behind=1)
    day = FILE_DAY - timedelta(days=1)
    year_ago = day - timedelta(days=365)
    visit = Visit(browser, base, "index.html#/groups", errors, group=group)
    page = visit.page
    legend = words(page, LEGEND)
    check("a day behind: the legend keeps the other groups' day and gives this group's own",
          f"Today, {long_date(FILE_DAY)}" in legend and f"Upper Missouri River: {long_date(day)} and {long_date(year_ago)}" in legend, legend)
    figure = words(page, ".view--groups .lg-barsfig figcaption")
    check("a day behind: the bars' caption dates this group's bar", f"The Upper Missouri River group's latest readings are from {long_date(day)}" in figure, figure)
    table = words(page, ".view--groups .hub-tablebox figcaption")
    check("a day behind: the table's caption does too", f"The Upper Missouri River group's latest readings are from {long_date(day)}" in table, table)
    key = words(page, ".view--groups .lg-key")
    check("a day behind: the key's note does too", f"Upper Missouri River: {long_date(day)}" in key, key)

    page.click(BAR)
    page.wait_for_selector(f"{CARD} .lg-members--upper", timeout=LOAD_MS)
    chosen = words(page, CARD)
    check("a day behind: nothing in the card says today", "today" not in chosen.lower(), chosen)
    check("a day behind: the card gives the total its own day", f"On {day:%B} {day.day} the six reservoirs held" in chosen, chosen)
    stops = page.eval_on_selector_all(f"{CARD} .lk-ruler__lb", "(all) => all.map((t) => t.textContent)")
    check("a day behind: the last of the six readings is named Latest", stops[-1:] == ["Latest"], stops)
    check("a day behind: that is not marked Stale", page.locator(".view--groups .hub-status--stale").count() == 0)
    visit.shot("groups-upper-day-behind")

    # Shown alone, the plate's sentence, legend and caption take the group's own day.
    page.select_option("#groups-blank-type", "Upper Missouri River")
    page.wait_for_timeout(300)
    legend = words(page, LEGEND)
    check("a day behind, shown alone: the legend is this group's day", f"Latest, {long_date(day)}" in legend and long_date(FILE_DAY) not in legend, legend)
    figure = words(page, ".view--groups .lg-barsfig figcaption")
    check("a day behind, shown alone: so is the caption", f"on {long_date(day)} (the bar)" in figure and long_date(FILE_DAY) not in figure, figure)
    sentence = page.eval_on_selector("#groups-sentence", "(e) => e.innerText")
    check("a day behind, shown alone: the sentence does not say today", "today" not in sentence.lower(), sentence)
    page.select_option("#groups-blank-type", "")
    page.wait_for_timeout(300)
    check("showing every group again brings Today back", f"Today, {long_date(FILE_DAY)}" in words(page, LEGEND), words(page, LEGEND))

    page.click('.view--groups .lg-bar[data-id="statewide"]')
    page.wait_for_function(f"() => !document.querySelector('{CARD} .lg-members--upper')", timeout=LOAD_MS)
    stops = page.eval_on_selector_all(f"{CARD} .lk-ruler__lb", "(all) => all.map((t) => t.textContent)")
    check("the other groups' last reading is still Today", stops[-1:] == ["Today"], stops)
    visit.close()

    # Readings on the file's own day: one date for every group, nothing extra.
    visit = Visit(browser, base, "index.html#/groups", errors, group=made_up())
    legend = words(visit.page, LEGEND)
    check("the same day as the others: no second date in the legend", "Upper Missouri" not in legend, legend)
    visit.close()


def old_readings(browser, base, errors):
    group = made_up(behind=5)
    visit = Visit(browser, base, f"index.html#/groups?id={UPPER_ID}", errors, group=group)
    page = visit.page
    marks = {"card": f"{CARD} .lk-card .hub-status--stale", "line under the heading": f"{NOTE} .hub-status--stale",
             "table row": f'.view--groups .hub-tablebox tr[data-id="{UPPER_ID}"] .hub-status--stale'}
    for place, selector in marks.items():
        check(f"five days old: the {place} says Stale", words(page, selector) == "Stale", words(page, NOTE))
    check("five days old: the card says how old", "more than 2 days old" in words(page, f"{CARD} .lk-card"), words(page, f"{CARD} .lk-card"))
    check("five days old: nothing in the card says today", "today" not in words(page, CARD).lower(), words(page, CARD))
    check("five days old: no other group is marked", page.locator(".view--groups .hub-status--stale").count() == len(marks))
    visit.shot("groups-upper-stale")
    visit.close()


def missing_reservoirs(browser, base, errors):
    address = f"index.html#/groups?id={UPPER_ID}"
    # The likely case: one reservoir stopped 5 days ago, so the earlier percents are whole.
    group = made_up(silent=1, silent_days=5)
    visit = Visit(browser, base, address, errors, group=group)
    page = visit.page
    card = words(page, f"{CARD} .lk-card__words")
    check("one missing: the card says 5 of 6 reservoirs reporting", card.startswith("5 of 6 reservoirs reporting."), card)
    check("one missing: the part total is there with its day, and not compared",
          million(group["storage_af"]) in card and "it is not compared" in card
          and "A year earlier" not in card and "below" not in card and "above" not in card, card)
    check("one missing: no percent for the latest day", words(page, f"{CARD} .lk-card__big").startswith("not available") and "%" not in words(page, f"{CARD} .lk-card__big"), words(page, f"{CARD} .lk-card__big"))
    check("one missing: the card says the earlier percents are for all six", "The earlier percents are from days when all six reported." in card, card)
    caption = words(page, f"{CARD} figcaption")
    check("one missing: the caption does not count the missing reading", "of the five readings shown" in caption and "of the six" not in caption, caption)
    note = words(page, NOTE)
    check("one missing: the line under the heading says so, and what the dot is",
          "5 of 6 reservoirs reporting, so there is no latest percent." in note and "The dot is for an earlier day when all six reported, as a percent of 56.1 million acre-feet" in note, note)
    bar = words(page, BAR)
    check("one missing: its bar has no percent, only the earlier one", bar.count("not available") == 2 and f"{group['lb_1yr']:.1f}%" in bar and not page.query_selector(f"{BAR} .lg-bar__fill"), bar)
    row = reservoir_cells(page)[5][1:]
    check("one missing: its row keeps the year-ago readings", row == expected_cells(group)[5][1:] and row[0][0] == "not available" and row[0][1] != "not available", row)
    visit.shot("groups-upper-5of6")
    visit.close()

    # One reservoir has no reading in 400 days: no total for any day.
    visit = Visit(browser, base, address, errors, group=made_up(silent=1))
    page = visit.page
    card = words(page, f"{CARD} .lk-card")
    check("one never reported: no percent anywhere, and no word of earlier ones", "%" not in card and "earlier percents" not in card and "Percent full is not available at any of the six readings." in card, card)
    note = words(page, NOTE)
    check("one never reported: the line under the heading describes no dot", "5 of 6 reservoirs reporting" in note and "The dot" not in note, note)
    check("one never reported: its row says not available", reservoir_cells(page)[5][1:] == [["not available"] * 2] * 3, reservoir_cells(page)[5])
    visit.close()

    visit = Visit(browser, base, address, errors, group=made_up(silent=6))
    card = words(visit.page, f"{CARD} .lk-card")
    check("all missing: not available, never zero", "Water stored: not available" in card and "0.0 million" not in card and "NaN" not in words(visit.page, CARD) and "null" not in words(visit.page, ".view--groups"), card)
    visit.close()

    flood = copy.deepcopy(WHOLE)
    flood.update(pct_full=118.0, storage_af=round(WHOLE["capacity_af"] * 1.18))
    visit = Visit(browser, base, address, errors, group=flood)
    inside = visit.page.evaluate("""(bar) => { const t = document.querySelector(bar + ' .lg-bar__track').getBoundingClientRect();
        const f = document.querySelector(bar + ' .lg-bar__fill').getBoundingClientRect(); return f.right <= t.right + 0.5; }""", BAR)
    check("flood storage in use: 118.0% is written and the bar stays inside its track", inside and "118.0%" in words(visit.page, BAR), words(visit.page, BAR))
    card = words(visit.page, f"{CARD} .lk-card__words")
    check("flood storage in use: the card says above", "above 56.1 million acre-feet" in card, card)
    visit.close()


def widths(browser, base, errors):
    for size in ((1440, 900), (1280, 800), (390, 844)):
        visit = Visit(browser, base, f"index.html#/groups?id={UPPER_ID}", errors, size=size, group=made_up(behind=5))
        problems = visit.page.evaluate(ui_check.MEASURE, {"minPx": 11})
        check(f"{size[0]} px wide: nothing clipped, no sideways scroll, no text under 11 px", not problems, problems)
        box = visit.page.evaluate(f"() => {{ const b = document.querySelector('{CARD} .lg-members--upper'); return [b.scrollWidth, b.clientWidth, b.scrollHeight, b.clientHeight]; }}")
        check(f"{size[0]} px wide: all six reservoirs are in view, with no scroll box", box[0] <= box[1] + 1 and box[2] <= box[3] + 1, box)
        visit.shot(f"groups-upper-width-{size[0]}")
        visit.close()


def on_paper(browser, base, errors):
    """Lake groups printed to Letter: which page each kind of group and each bar is on."""
    visit = Visit(browser, base, "index.html#/groups", errors, group=WHOLE)
    kinds = visit.page.eval_on_selector_all(".view--groups .lg-kind", "(all) => all.map((h) => { let list = h; while (!list.matches('ul')) list = list.nextElementSibling; return [h.textContent, [...list.querySelectorAll('.lg-bar__name')].map((n) => n.textContent)]; })")
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "groups.pdf"
        visit.page.pdf(path=str(path), format="Letter", prefer_css_page_size=True)
        if not shutil.which("pdftotext"):
            print("     (pdftotext is not installed: which page each bar prints on is not checked)")
            return
        text = subprocess.run(["pdftotext", "-layout", str(path), "-"], capture_output=True, text=True, check=True).stdout
    pages = [" ".join(page.split()).lower() for page in text.split("\f")]
    check("on paper: Figure 1's first bars are on page 1, under the title", "lake groups in" in pages[0] and all(name.lower() in pages[0] for name in kinds[0][1]), pages[0][:400])
    # Long names wrap, so a bar is known by its name's first word; the page a heading is on must hold them all.
    apart = [title for title, names in kinds if not any(title.lower() in page and all(name.split()[0].lower() in page for name in names) for page in pages)]
    check("on paper: each kind of group is whole on one page, with its heading", len(kinds) == 4 and not apart, (apart, [page[:80] for page in pages]))
    visit.close()


def main():
    errors = []
    server = ui_check.serve()
    base = f"http://127.0.0.1:{server.server_address[1]}/"
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for part in (whole_group, lakes_tab, own_day, old_readings, missing_reservoirs, widths, on_paper):
            try:
                part(browser, base, errors)
            except Exception as error:  # noqa: BLE001 (a part that cannot run is a failed check, and the rest still run)
                check(f"{part.__name__} ran to its end", False, error)
        browser.close()
    server.shutdown()
    check("no browser error and no request to another website", not errors, errors[:5])
    failed = [name for name, ok in RESULTS if not ok]
    print(f"{len(RESULTS) - len(failed)} of {len(RESULTS)} checks passed.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
