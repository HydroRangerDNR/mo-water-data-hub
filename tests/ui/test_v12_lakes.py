#!/usr/bin/env python3
"""
Browser test of the words, dates and labels on Lakes (site/index.html#/lakes)
and Lake groups (#/groups), version 1.2.

It serves site/ on a free local port and checks:
  releases  a lake's card and its Outflow row give the release as one day's
            average, with that day; a file without the day says "date not
            available"; nothing says "Releasing"
  labels    the group of all 15 lakes is not called a Corps group; a group of one
            lake is written about as one lake; no chart's note has two periods
            in a row; a percent full chart stops at 100; the key's classes are
            true of a lake at 99.7 percent
  measure   the words say what percent full measures: Pomme de Terre is the
            exception at the top of its pool, Wappapello has only a winter
            pool (both on the card, in the first screen), four pools are larger
            in summer, totals are of conservation pools, a larger circle is a
            larger pool; and the lakes not counted are named from the records
  kept      a group total kept from an earlier day (kept: true) is given that
            day and is never called today's, on either tab, also when only
            such totals are shown
  late      a group whose lakes' newest readings are late, not kept, is given
            their day, and its look-backs still count back from the page's; a
            few lakes read just after midnight make no group look late
  new_year  a reading from last year is given its day, not only its month, and
            the six dates under a figure do not run into each other
  columns   Lake groups' Water stored figures are in view at 1280 pixels wide,
            and Capacity at 1440; also in January, when every look-back's
            column title needs a year, and when a group has no reading
  links     Ask next on Lakes: the drought question opens the chosen lake's own
            county, whatever county was chosen on Drought before, and one
            question leads to the Upper Missouri River reservoirs; no caption
            on either tab speaks of a "rail"
  names     a click on a lake's name on the map chooses that lake, as a click on
            its circle does, and the map does not move
  key       the heading of the map key is in the first screen of the panel
            beside the map, before a lake is chosen
  widths    nothing clipped, no sideways scroll, no text under 11 px at 1440,
            1280 and 390 pixels wide
No browser error and no request to another website.

Every expected word is worked out from the data files, or from a copy of them
with a few values changed (the changed copy is what the page then loads). The
published files can have late lakes or kept totals on any night, so a check
of an ordinary day loads the groups as they are when every lake answered
(ordinary_groups).

Run from the top folder of the repository:
    python3 tests/ui/test_v12_lakes.py [PART ...] [--shots DIR]
PART is one of the names above; without one, all are run.
Exit status 0 means every check passed. Needs Python Playwright with Chromium.
"""

import copy
import csv
import json
import re
import sys
from datetime import date, timedelta
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "scripts"))
import ui_check  # noqa: E402  (the shared server and agreement click)
from playwright.sync_api import sync_playwright  # noqa: E402

LAKES = json.loads((REPO / "site/data/lakes.geojson").read_text(encoding="utf-8"))
GROUPS = json.loads((REPO / "site/data/lake_groups.json").read_text(encoding="utf-8"))
LAKE = {f["properties"]["lake_id"]: f["properties"] for f in LAKES["features"]}
FILE_DAY = date.fromisoformat(LAKES["metadata"]["data_date"])
LAKES_VIEW = "main > .view--lakes"
GROUPS_VIEW = "main > .view--groups"
CARD = f"{LAKES_VIEW} .lk-card__words"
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


def short_date(day, page_day=FILE_DAY):
    """"Dec 29", with the year when it is not the page's own."""
    return f"{day:%b} {day.day}" + ("" if day.year == page_day.year else f", {day.year}")


def long_date(day):
    return f"{day:%B} {day.day}, {day.year}"


def list_words(names):
    """"A, B and C"."""
    return " and ".join([", ".join(names[:-1]), names[-1]]) if len(names) > 1 else "".join(names)


class Visit:
    """
    A fresh browser window on one tab ("lakes" or "groups"), past the
    agreement box. lakes and groups replace the two data files.
    """

    def __init__(self, browser, base, errors, tab, record=None, size=(1440, 900), lakes=None, groups=None):
        self.ctx = browser.new_context(viewport={"width": size[0], "height": size[1]}, service_workers="block")
        self.ctx.route(lambda url: not url.startswith(base), lambda route: (errors.append("outside: " + route.request.url[:80]), route.abort()))
        for name, body in (("lakes.geojson", lakes), ("lake_groups.json", groups)):
            if body is not None:
                self.ctx.route(f"**/data/{name}*", lambda route, _request, body=body: route.fulfill(json=body))
        self.page = self.ctx.new_page()
        self.page.on("pageerror", lambda e: errors.append(f"page error: {e}"))
        # A local copy has no base map file; the lakes map says so in the console.
        self.page.on("console", lambda m: m.type == "error" and "404" not in m.text and errors.append(f"console error: {m.text[:200]}"))
        self.page.goto(f"{base}index.html#/{tab}" + (f"?id={record}" if record else ""), timeout=LOAD_MS)
        ui_check.accept_agreement(self.page)
        self.page.wait_for_selector(f'.view--{tab} .hub-view[aria-busy="false"], .view--{tab} .hub-view:not([aria-busy])', timeout=LOAD_MS)
        self.page.wait_for_timeout(800)

    def choose_lake(self, lake_id):
        """Choose a lake in the table and wait for its card."""
        name = LAKE[lake_id]["lake_name"]
        self.page.evaluate("(id) => { location.hash = `#/lakes?id=${id}`; }", lake_id)
        self.page.wait_for_function("([view, name]) => document.querySelector(view + ' .hub-details').textContent.includes(name)"
                                    " && !document.querySelector(view + ' .hub-details .hub-loading')", arg=[LAKES_VIEW, name], timeout=LOAD_MS)

    def choose_group(self, group_id):
        """Choose a group by its bar and wait for its card."""
        self.page.click(f'{GROUPS_VIEW} .lg-bar[data-id="{group_id}"]')
        self.page.wait_for_selector(f"{GROUPS_VIEW} .lg-chosen .lk-card__words", timeout=LOAD_MS)

    def facts(self):
        """{label: value} of the chosen lake's facts."""
        pairs = self.page.eval_on_selector_all(f"{LAKES_VIEW} .hub-details dt", "(all) => all.map((dt) => [dt.textContent.trim(), dt.nextElementSibling.textContent.trim()])")
        return dict(pairs)

    def shot(self, name):
        if SHOTS:
            SHOTS.mkdir(parents=True, exist_ok=True)
            self.page.screenshot(path=str(SHOTS / f"{name}.png"))

    def close(self):
        self.ctx.close()


def with_lakes(**changes):
    """A copy of lakes.geojson with these values changed: with_lakes(HAST={"pct_full": 50})."""
    body = copy.deepcopy(LAKES)
    for feature in body["features"]:
        feature["properties"].update(changes.get(feature["properties"]["lake_id"], {}))
    return body


def ordinary_groups(lakes=LAKES):
    """
    A copy of lake_groups.json as it is when every lake answered: each total
    added up from these lakes and dated the lakes file's day, none kept.
    """
    lake = {f["properties"]["lake_id"]: f["properties"] for f in lakes["features"]}
    body = copy.deepcopy(GROUPS)
    body["metadata"]["data_date"] = lakes["metadata"]["data_date"]
    for group in body["data"]:
        group["as_of"] = lakes["metadata"]["data_date"]
        group.pop("kept", None)
        if "reservoirs" in group:
            continue
        counted = [lake[i] for i in group["members"] if lake[i]["pct_full"] is not None]
        storage, capacity = (sum(r[key] for r in counted) for key in ("cons_storage_af", "cons_capacity_af"))
        group.update(lakes_counted=len(counted), storage_af=storage or None, capacity_af=capacity or None,
                     pct_full=round(100 * storage / capacity, 1) if capacity else None)
    return body


def group_of(body, group_id):
    return next(g for g in body["data"] if g["group_id"] == group_id)


def dates_moved(body, days):
    """A copy of a data file with every date moved by this many days."""
    return json.loads(re.sub(r'"(\d{4}-\d\d-\d\d)"', lambda m: f'"{date.fromisoformat(m[1]) + timedelta(days=days)}"', json.dumps(body)))


ORDINARY = ordinary_groups()
NEW_YEAR = date(FILE_DAY.year + 1, 1, 1)


def releases(browser, base, errors):
    visit = Visit(browser, base, errors, "lakes")
    wrong = []
    for lake_id, lake in LAKE.items():
        visit.choose_lake(lake_id)
        card, row = words(visit.page, CARD), visit.facts().get("Outflow")
        if lake["outflow_cfs"] is None:
            expected, expected_row = "Release not available.", "not available"
        else:
            day = short_date(date.fromisoformat(lake.get("outflow_date") or "1900-01-01"))
            expected = f"Released an average of {lake['outflow_cfs']:,} cfs on {day}."
            expected_row = f"{lake['outflow_cfs']:,} cfs, daily average, {day}"
        if expected not in card or row != expected_row or "Releasing" in words(visit.page, LAKES_VIEW):
            wrong.append((lake_id, card, row))
    check("every lake's card and Outflow row give the release's daily average and its day, from the file", not wrong, wrong)
    visit.choose_lake("HAST")
    visit.shot("lakes-truman-1440")
    visit.close()

    # A file saved before the pipeline published the day, and a release from the year before.
    old_file = with_lakes(TABR={"outflow_cfs": 2470})
    for feature in old_file["features"]:
        feature["properties"].pop("outflow_date", None)
    visit = Visit(browser, base, errors, "lakes", "TABR", lakes=old_file)
    check("a file without the day says the date is not available",
          "Released an average of 2,470 cfs (date not available)." in words(visit.page, CARD)
          and visit.facts().get("Outflow") == "2,470 cfs, daily average, date not available", (words(visit.page, CARD), visit.facts()))
    visit.close()
    last_year = f"{FILE_DAY.year - 1}-12-30"
    visit = Visit(browser, base, errors, "lakes", "TABR", lakes=with_lakes(TABR={"outflow_cfs": 2470, "outflow_date": last_year}))
    check("a release from another year than the readings says its year", f"2,470 cfs on Dec 30, {FILE_DAY.year - 1}." in words(visit.page, CARD), words(visit.page, CARD))
    visit.close()


def labels(browser, base, errors):
    lakes = with_lakes(MKTW={"pct_full": None, "cons_storage_af": None})
    groups = ordinary_groups(lakes)
    group_of(groups, "basin_0711").update(as_of=None)
    visit = Visit(browser, base, errors, "groups", "basin_0711", lakes=lakes, groups=groups)
    card = words(visit.page, f"{GROUPS_VIEW} .lg-chosen .lk-card__words")
    check("a group whose one lake has no percent full says so", card == "Its one lake has no percent full right now, so there is no total. Water stored: not available.", card)
    visit.close()

    visit = Visit(browser, base, errors, "groups", groups=ORDINARY)
    page = visit.page
    check("the group of all 15 lakes is named Lakes in and near Missouri",
          words(page, f'{GROUPS_VIEW} .lg-bar[data-id="statewide"] .lg-bar__name') == "Lakes in and near Missouri"
          and "Corps lakes" not in words(page, GROUPS_VIEW), words(page, f"{GROUPS_VIEW} .lg-answer"))
    singles = [g for g in ORDINARY["data"] if g["lakes_total"] == 1]
    wrong = []
    for group in singles:
        visit.choose_group(group["group_id"])
        said = words(page, f"{GROUPS_VIEW} .lg-chosen") + " " + words(page, f"{GROUPS_VIEW} .lg-next")
        holds = ("Its one lake has no percent full right now" if group["storage_af"] is None else
                 f"Its one lake's conservation pool holds {group['storage_af']:,} of {group['capacity_af']:,} acre-feet")
        if holds not in said or re.search(r"1 of its|they hold|largest first|lowest lake|\b1 lakes", said):
            wrong.append((group["group_name"], said))
    check("the four groups of one lake are written about as one lake", len(singles) == 4 and not wrong, wrong)
    visit.shot("groups-one-lake-1440")
    visit.close()

    visit = Visit(browser, base, errors, "lakes")
    page = visit.page
    dots, over = [], []
    for lake_id in LAKE:
        visit.choose_lake(lake_id)
        page.wait_for_selector(f"{LAKES_VIEW} .hub-chart-slot .hub-chart__tick", timeout=LOAD_MS)
        slot = f"{LAKES_VIEW} .hub-details .hub-chart-slot"
        if ".." in words(page, slot):
            dots.append((lake_id, words(page, slot)[-200:]))
        ticks = page.eval_on_selector_all(f"{slot} .hub-chart__tick", "(all) => all.map((t) => Number(t.textContent)).filter((v) => !Number.isNaN(v))")
        if LAKE[lake_id]["pct_full"] is not None and (not ticks or max(ticks) > 100):
            over.append((lake_id, ticks))
    check("no chart's note has two periods in a row", not dots, dots)
    check("no percent full chart goes past 100 percent", not over, over)
    visit.choose_lake("WAPP")
    page.locator(f"{LAKES_VIEW} .hub-chart-slot").scroll_into_view_if_needed()
    visit.shot("lakes-wappapello-chart-1440")
    visit.close()

    visit = Visit(browser, base, errors, "lakes", "TABR", lakes=with_lakes(TABR={"pct_full": 99.7}))
    check("at 99.7 percent a lake's class is 90 to under 100% full",
          "class: 90 to under 100% full" in words(visit.page, f"{LAKES_VIEW} .lk-card__big")
          and "90 to under 100% full" in words(visit.page, f"{LAKES_VIEW} .hub-keybox"), words(visit.page, f"{LAKES_VIEW} .lk-card__big"))
    visit.close()


# 43,560 square feet of 7.48052 gallons a cubic foot.
POOLS = ("The conservation pool is the space for the water a lake normally keeps. The flood pool is the space above it, normally empty, for holding floods, "
         f"so a lake at 100 percent can still take in more. An acre-foot is the water that covers one acre a foot deep, about {43560 * 7.48052:,.0f} gallons.")


def measure(browser, base, errors):
    top_words = "except Pomme de Terre Lake, where the Corps' storage reads about 92 percent at the top"
    season = "At Table Rock, Bull Shoals, Norfork and Clearwater lakes the top of the conservation pool is higher in summer"
    circle = "a larger circle has a larger conservation pool"
    missouri = group_of(ORDINARY, "missouri_only")
    hold = f"{missouri['storage_af']:,} of {missouri['capacity_af']:,} acre-feet"
    left_out = [LAKE[i]["lake_name"] for i in missouri["members"] if LAKE[i]["pct_full"] is None]
    not_counted = f"{list_words(left_out)} {'are' if len(left_out) > 1 else 'is'} not counted"

    visit = Visit(browser, base, errors, "lakes", groups=ORDINARY)
    page = visit.page
    everything = words(page, LAKES_VIEW)
    answer = words(page, f"{LAKES_VIEW} .lk-answer-more")
    notes = words(page, f"{LAKES_VIEW} .hub-notes")
    check("Lakes: the table's caption, once, says which lake does not read 100 at the top",
          everything.count(top_words) == 1 and top_words in words(page, f"{LAKES_VIEW} .hub-tablebox figcaption"))
    check("Lakes: the notes say, once, that four pools are larger in summer",
          everything.count(season) == 1 and season in words(page, f"{LAKES_VIEW} .hub-notes"))
    check("Lakes: the notes give the total's acre-feet, as the conservation pools', with their day",
          f"Lakes in Missouri, {long_date(FILE_DAY)}: {missouri['lakes_counted']} of the {missouri['lakes_total']} lakes have a percent full; their conservation pools hold {hold}." in notes, notes)
    check("Lakes: the notes say what the two pools and an acre-foot are", POOLS in notes, notes)
    check("Lakes: the answer names the lakes not counted", not_counted in answer, answer)
    spoken = page.evaluate("(view) => [...document.querySelectorAll(view + ' [aria-label]')].map((e) => e.getAttribute('aria-label')).join(' ')", LAKES_VIEW)
    check("Lakes: a larger circle has a larger conservation pool, in the caption and the map's label",
          circle in everything and circle in spoken and not re.search("holds? more water", everything + spoken))
    visit.shot("lakes-answer-1440")
    carry = {}
    for lake_id in LAKE:
        visit.choose_lake(lake_id)
        details = words(page, f"{LAKES_VIEW} .hub-details")
        carry[lake_id] = ("about 92 percent full" in details, "only this lake's winter pool" in details)
    check("Lakes: only Pomme de Terre's and Wappapello's details carry their notes",
          {k: v for k, v in carry.items() if any(v)} == {"PODT": (True, False), "WAPP": (False, True)}, carry)
    visit.close()

    # On the card itself, beside the numbers that seem to disagree, and in the part of the panel in view.
    for lake_id, feet, said in (
            ("PODT", -1.01, "1.01 ft below the top of its conservation pool, where it reads about 92 percent, not 100."),
            ("WAPP", 1.17, "1.17 ft into its flood pool, above the top of its winter pool; the summer pool is about 5 ft higher.")):
        for size in ((1440, 900), (1280, 800)):
            visit = Visit(browser, base, errors, "lakes", lake_id, size=size, lakes=with_lakes(**{lake_id: {"ft_above_cons_top": feet}}))
            card = words(visit.page, CARD)
            below = visit.page.evaluate("""(card) => { const words = document.querySelector(card);
                return Math.min(innerHeight, words.closest('.at-rail').getBoundingClientRect().bottom) - words.getBoundingClientRect().bottom; }""", CARD)
            check(f"{LAKE[lake_id]['lake_name']}'s card says what its percent full leaves unsaid, in view at {size[0]}", card.startswith(said) and below > 0, (card, below))
            visit.shot(f"lakes-note-{lake_id}-{size[0]}")
            visit.close()

    visit = Visit(browser, base, errors, "groups", groups=ORDINARY)
    page = visit.page
    answer = words(page, f"{GROUPS_VIEW} .lg-answer")
    check("Lake groups: the answer names the lakes not counted", not_counted in answer, answer)
    check("Lake groups: the notes say, once, that four pools are larger in summer",
          words(page, GROUPS_VIEW).count(season) == 1 and season in words(page, f"{GROUPS_VIEW} .hub-notes"))
    check("Lake groups: its notes too", POOLS in words(page, f"{GROUPS_VIEW} .hub-notes"))
    check("Lake groups: the column of water stored names the conservation pools, and the caption the one row that is not of them",
          "Water stored (acre-ft) in conservation pools" in words(page, f"{GROUPS_VIEW} .hub-tablebox thead")
          and "For the Upper Missouri River reservoirs, water stored is all the water behind the dams." in words(page, f"{GROUPS_VIEW} .hub-tablebox figcaption"))
    visit.choose_group("missouri_only")
    card = words(page, f"{GROUPS_VIEW} .lg-chosen .lk-card__words")
    check("Lake groups: the card's acre-feet are the conservation pools'", f"Together their conservation pools hold {hold}." in card, card)
    with page.expect_download(timeout=LOAD_MS) as download:
        page.click(f"{GROUPS_VIEW} .hub-download")
    rows = list(csv.DictReader(Path(download.value.path()).read_text(encoding="utf-8-sig").splitlines()))
    stored = {r["Group"]: r.get("Water stored in conservation pools (acre-ft)") for r in rows}
    check("Lake groups: the CSV's column has the full title, and the same figures", stored.get("Lakes in Missouri") == str(missouri["storage_af"]), rows[:1])
    visit.close()

    # Another lake with no percent full is named too, once the total leaves it out.
    lakes = with_lakes(SMIE={"pct_full": None})
    visit = Visit(browser, base, errors, "groups", lakes=lakes, groups=ordinary_groups(lakes))
    answer = words(visit.page, f"{GROUPS_VIEW} .lg-answer")
    names = [LAKE[i]["lake_name"] for i in missouri["members"] if i == "SMIE" or LAKE[i]["pct_full"] is None]
    check("the lakes not counted come from the records", "Smithville Lake" in names and f"{list_words(names)} are not counted" in answer, answer)
    visit.close()


def kept(browser, base, errors):
    """Both statewide totals and one basin's were kept from two days before the other groups' day."""
    day = FILE_DAY - timedelta(days=2)
    long_day, page_day = long_date(day), long_date(FILE_DAY)
    groups = copy.deepcopy(ORDINARY)
    everything, missouri, basin = [g for g in groups["data"] if g["group_id"] in ("statewide", "missouri_only", "basin_1101")]
    for group in (everything, missouri, basin):
        group.update(as_of=day.isoformat(), kept=True)
    groups["metadata"]["data_date"] = day.isoformat()   # the pipeline dates the file by its statewide total
    percent = f"{missouri['pct_full']:.1f} percent"

    visit = Visit(browser, base, errors, "groups", groups=groups)
    page = visit.page
    head = words(page, f"{GROUPS_VIEW} .at-head")
    check("kept: Lake groups' heading has the day of the lakes' readings", page_day in head and long_day not in head, head)
    answer = words(page, f"{GROUPS_VIEW} .lg-answer")
    check("kept: its answer gives the totals their own day and the reason",
          f"Lakes in Missouri were {percent} full on {long_day}." in answer and "newer readings have not arrived from enough of its lakes" in answer
          and f"were {everything['pct_full']:.1f} percent full on {long_day}" in answer, answer)
    lines = page.eval_on_selector_all(f"{GROUPS_VIEW} .lg-kind__note", "(all) => all.map((p) => p.textContent)")
    check("kept: a line over the bars names each older total and its day",
          any(f"Lakes in and near Missouri, {long_day}; Lakes in Missouri, {long_day}." in line for line in lines)
          and any(f"{basin['group_name']}, {long_day}." in line for line in lines) and "Kansas City" not in " ".join(lines), lines)
    visit.shot("groups-kept-1440")
    visit.choose_group("missouri_only")
    chosen = words(page, f"{GROUPS_VIEW} .lg-chosen")
    check("kept: the chosen group's card never says today", "today" not in chosen.lower() and f"full, {short_date(day)}" in chosen and "Latest" in chosen, chosen)
    visit.choose_group("district_nwk")
    chosen = words(page, f"{GROUPS_VIEW} .lg-chosen")
    check("kept: another group's card still says Today", "Today" in chosen and "latest total" not in chosen, chosen)

    # Only the two statewide totals, both kept: nothing shown is of the page's day.
    parts = {"legend": ".lg-legend", "caption": ".lg-barsfig figcaption", "key": ".lg-key"}
    page.select_option("#groups-blank-type", "Statewide")
    page.wait_for_timeout(300)
    said = {name: words(page, f"{GROUPS_VIEW} {selector}") for name, selector in parts.items()}
    said["sentence"] = page.eval_on_selector("#groups-sentence", "(e) => e.innerText")
    year_ago = long_date(day - timedelta(days=365))
    check("kept, shown alone: the legend, the caption and the key give the totals' own day",
          f"Latest, {long_day}" in said["legend"] and f"on {long_day} (the bar)" in said["caption"] and f"Latest readings, {long_day}." in said["key"]
          and year_ago in said["legend"] and year_ago in said["caption"], said)
    check("kept, shown alone: nothing says today or the page's day", not [n for n, t in said.items() if "today" in t.lower() or page_day in t], said)
    visit.shot("groups-kept-statewide-1440")
    page.select_option("#groups-blank-type", "River basin")
    page.wait_for_timeout(300)
    check("kept: the river basins, one of them kept, are still Today's", f"Today, {page_day}" in words(page, f"{GROUPS_VIEW} .lg-legend"), words(page, f"{GROUPS_VIEW} .lg-legend"))
    visit.close()

    visit = Visit(browser, base, errors, "lakes", groups=groups)
    page = visit.page
    lead, more = words(page, f"{LAKES_VIEW} .hub-headline .hub-lead"), words(page, f"{LAKES_VIEW} .lk-answer-more")
    check("kept: Lakes' answer gives the total its own day and the reason",
          lead == f"Lakes in Missouri were {percent} full on {long_day}." and "newer readings have not arrived" in more
          and "a year earlier" in more and "ago" not in more, (lead, more))
    stops = page.eval_on_selector_all(f"{LAKES_VIEW} .lk-ruler__lb", "(all) => all.map((t) => t.textContent)")
    check("kept: its figure's last stop is Latest", stops[-1:] == ["Latest"], stops)
    visit.shot("lakes-kept-1440")
    page.select_option("#lakes-blank-date", "1mo")
    more = words(page, f"{LAKES_VIEW} .lk-answer-more")
    check("kept: at an earlier date the answer still dates the total", more.startswith(f"On {long_day} they were {percent} full.") and "Today" not in more, more)
    visit.close()

    visit = Visit(browser, base, errors, "groups", groups=ORDINARY)
    page_words = words(visit.page, GROUPS_VIEW)
    check("on a normal day no older total is named", "earlier day" not in page_words and "latest total" not in page_words, page_words[:400])
    visit.close()


def ruler_words(page, view):
    """The chosen record's six readings as a screen reader hears them, each with its day."""
    return words(page, f"{view} .lk-card .lk-ruler .visually-hidden")


def late(browser, base, errors):
    """Totals dated another day than the page's that were not kept: their look-backs count back from the page's day."""
    page_day, week_ago = long_date(FILE_DAY), long_date(FILE_DAY - timedelta(days=7))

    # Long Branch's storage stopped four days ago, so its group is that old.
    day = FILE_DAY - timedelta(days=4)
    groups = copy.deepcopy(ORDINARY)
    basin = group_of(groups, "basin_1028")
    basin["as_of"] = day.isoformat()
    lakes = with_lakes(LNGB={"pct_date": day.isoformat(), "pct_full": 94.7})
    visit = Visit(browser, base, errors, "groups", lakes=lakes, groups=groups)
    page = visit.page
    lines = page.eval_on_selector_all(f"{GROUPS_VIEW} .lg-kind__note", "(all) => all.map((p) => p.textContent)")
    everything = words(page, GROUPS_VIEW)
    check("late: a line over the bars gives the group's own day", f"Latest readings from an earlier day: {basin['group_name']}, {long_date(day)}." in lines, lines)
    check("late: and nothing says that its look-backs count back from that day", "No newer total" not in everything and "earlier readings count back" not in everything)
    visit.choose_group("basin_1028")
    chosen, spoken = words(page, f"{GROUPS_VIEW} .lg-chosen"), ruler_words(page, GROUPS_VIEW)
    check("late: its card has its own day and never says today", f"full, {short_date(day)}" in chosen and "today" not in chosen.lower(), chosen)
    check("late: its week-ago reading keeps the day the file counts it from",
          f"1 week ago ({week_ago})" in spoken and f"Latest reading ({long_date(day)})" in spoken, spoken)
    visit.shot("groups-late-1440")
    visit.close()
    visit = Visit(browser, base, errors, "lakes", "LNGB", lakes=lakes, groups=groups)
    chosen, spoken = words(visit.page, f"{LAKES_VIEW} .lk-card"), ruler_words(visit.page, LAKES_VIEW)
    check("late: the lake's own card and figure give that day too", f"full, {short_date(day)}" in chosen and "Today" not in chosen
          and f"1 week ago ({week_ago})" in spoken and f"Latest reading ({long_date(day)})" in spoken, (chosen, spoken))
    visit.close()

    # A run just after midnight: two lakes have a reading of the new day, the rest do not yet.
    next_day = FILE_DAY + timedelta(days=1)
    lakes = with_lakes(TABR={"pct_date": next_day.isoformat()}, NORF={"pct_date": next_day.isoformat()})
    groups = copy.deepcopy(ORDINARY)
    for group in groups["data"]:
        if {"TABR", "NORF"} & set(group["members"]):
            group["as_of"] = next_day.isoformat()
    groups["metadata"]["data_date"] = next_day.isoformat()   # the statewide total's
    missouri = group_of(groups, "missouri_only")
    lead = f"Lakes in Missouri are {missouri['pct_full']:.1f} percent full."
    visit = Visit(browser, base, errors, "groups", groups=groups, lakes=lakes)
    page = visit.page
    everything = words(page, GROUPS_VIEW)
    check("after midnight: no group is called late", "earlier day" not in everything and lead in words(page, f"{GROUPS_VIEW} .lg-answer"), everything[:600])
    check("after midnight: Lake groups' heading, legend and column titles keep the day most lakes were read",
          page_day in words(page, f"{GROUPS_VIEW} .at-head") and f"Today, {page_day}" in words(page, f"{GROUPS_VIEW} .lg-legend")
          and f"1 wk ago ({short_date(FILE_DAY - timedelta(days=7))})" in words(page, "#groups-table thead"), words(page, "#groups-table thead"))
    visit.choose_group("district_swl")
    chosen, spoken = words(page, f"{GROUPS_VIEW} .lg-chosen"), ruler_words(page, GROUPS_VIEW)
    check("after midnight: a group with the new day's reading has that day, and its look-backs the file's",
          f"full, {short_date(next_day)}" in chosen and f"1 week ago ({week_ago})" in spoken and f"Latest reading ({long_date(next_day)})" in spoken, (chosen, spoken))
    visit.shot("groups-after-midnight-1440")
    visit.close()
    visit = Visit(browser, base, errors, "lakes", groups=groups, lakes=lakes)
    said = words(visit.page, f"{LAKES_VIEW} .hub-headline .hub-lead")
    check("after midnight: Lakes' answer is as on any day", said == lead, said)
    visit.close()


def new_year(browser, base, errors):
    """The files moved to January 1, with a lake, a kept total and the Upper Missouri group still on December 30 or 31."""
    page_day = NEW_YEAR
    days = (page_day - FILE_DAY).days
    old, eve = page_day - timedelta(days=2), page_day - timedelta(days=1)
    lakes, groups = dates_moved(with_lakes(TABR={"pct_full": 76.3}), days), dates_moved(ORDINARY, days)
    next(f for f in lakes["features"] if f["properties"]["lake_id"] == "TABR")["properties"]["pct_date"] = old.isoformat()
    group_of(groups, "missouri_only").update(as_of=old.isoformat(), kept=True)
    upper = next(g for g in groups["data"] if "reservoirs" in g)
    upper["as_of"] = eve.isoformat()
    visit = Visit(browser, base, errors, "groups", "missouri_only", lakes=lakes, groups=groups)
    big = f"{GROUPS_VIEW} .lg-chosen .lk-card__big"
    check("January 1: a total kept from December 30 has its day", words(visit.page, big).endswith(f"full, {short_date(old, page_day)}"), words(visit.page, big))
    visit.shot("groups-new-year-1440")
    if upper["pct_full"] is not None:
        visit.page.click(f'{GROUPS_VIEW} .lg-bar[data-id="{upper["group_id"]}"]')
        visit.page.wait_for_selector(f"{GROUPS_VIEW} .lg-members--upper", timeout=LOAD_MS)
        check("January 1: the Upper Missouri total of December 31 has its day", words(visit.page, big).endswith(f"million, {short_date(eve, page_day)}"), words(visit.page, big))
        visit.shot("groups-new-year-upper-1440")
    visit.close()
    for size in ((1440, 900), (1280, 800)):
        visit = Visit(browser, base, errors, "lakes", "TABR", size=size, lakes=lakes, groups=groups)
        said = words(visit.page, f"{LAKES_VIEW} .lk-card__big")
        check(f"January 1 at {size[0]}: a lake's reading of December 30 has its day", f"full, {short_date(old, page_day)}" in said, said)
        # The dates are the last row of the figure's text: [words, left, right], left to right.
        dates = visit.page.evaluate("""(view) => { const row = [...document.querySelectorAll(view + " .lk-card .lk-ruler__ax")].map((t) => [t.textContent, t.getBoundingClientRect()]);
            const low = Math.max(...row.map(([, r]) => r.top)); return row.filter(([, r]) => r.top > low - 2).map(([t, r]) => [t, r.left, r.right]); }""", LAKES_VIEW)
        check(f"January 1 at {size[0]}: the six dates under its figure are apart", len(dates) == 6 and all(a[2] < b[1] for a, b in zip(dates, dates[1:])), dates)
        visit.shot(f"lakes-new-year-{size[0]}")
        visit.close()


def columns(browser, base, errors):
    """Without scrolling the table sideways: a column's title and its first figure are whole inside the table's frame."""
    days = (NEW_YEAR - FILE_DAY).days
    silent = copy.deepcopy(ORDINARY)
    group_of(silent, "basin_0711").update({key: None for key in ("pct_full", "storage_af", "capacity_af", "as_of", "lb_1wk", "lb_1mo", "lb_3mo", "lb_6mo", "lb_1yr")}, lakes_counted=0)
    for size, key, day, lakes, groups in (
            ((1280, 800), "storage_af", "", LAKES, ORDINARY), ((1440, 900), "capacity_af", "", LAKES, ORDINARY),
            ((1280, 800), "storage_af", " on January 1", dates_moved(LAKES, days), dates_moved(ORDINARY, days)),
            ((1440, 900), "capacity_af", " on January 1", dates_moved(LAKES, days), dates_moved(ORDINARY, days)),
            ((1440, 900), "storage_af", " with a group not available", LAKES, silent)):
        visit = Visit(browser, base, errors, "groups", size=size, lakes=lakes, groups=groups)
        boxes = visit.page.evaluate("""(key) => {
            const title = document.querySelector(`#groups-table .hub-sort[data-key="${key}"]`).closest("th");
            const figure = document.querySelector("#groups-table tbody tr").cells[title.cellIndex];
            const frame = title.closest(".hub-table-wrap").getBoundingClientRect();
            return { frame: [frame.left, frame.right], title: [title.getBoundingClientRect().left, title.getBoundingClientRect().right], figure: [figure.textContent, figure.getBoundingClientRect().right] };
          }""", key)
        visit.page.evaluate("document.querySelector('#groups-table-title').scrollIntoView()")
        visit.shot(f"groups-table-{size[0]}{day.replace(' ', '-').lower()}")
        check(f"Lake groups at {size[0]}{day}: the {'Water stored' if key == 'storage_af' else 'Capacity'} column is in view without scrolling the table",
              boxes["title"][1] <= boxes["frame"][1] and boxes["figure"][1] <= boxes["frame"][1] and re.fullmatch(r"[\d,]+", boxes["figure"][0].strip()), boxes)
        visit.close()


def links(browser, base, errors):
    """Where Ask next on Lakes leads, and the words for the panel beside the map."""
    counties = json.loads((REPO / "site/data/drought_by_county.json").read_text(encoding="utf-8"))["data"]
    geoid = {c["county_name"]: fips for fips, c in counties.items()}
    asked = f"{LAKES_VIEW} .at-next a"
    visit = Visit(browser, base, errors, "drought", geoid["Platte County"])
    page = visit.page
    worst = "Where in Missouri is the drought worst?"
    def drought_link(lake):  # noqa: E306
        page.evaluate("(hash) => { location.hash = hash; }", f"#/lakes?id={lake}")
        question = f"Is there drought around {LAKE[lake]['lake_name']}?" if LAKE[lake]["county"] else worst
        page.wait_for_function("(title) => document.querySelector('#lakes-details-title')?.textContent === title", arg=LAKE[lake]["lake_name"], timeout=LOAD_MS)
        page.wait_for_function("([css, name]) => [...document.querySelectorAll(css)].some((a) => a.textContent.replace(/\\s+/g, ' ').includes(name))", arg=[asked, question], timeout=LOAD_MS)
        page.wait_for_timeout(600)
        return page.locator(asked, has_text="drought").get_attribute("href")
    got = {lake: drought_link(lake) for lake in LAKE}
    want = {lake: f"#/drought?id={geoid[record['county']]}" if record["county"] else "#/drought?division=any&id=none" for lake, record in LAKE.items()}
    check("the drought question names each lake's own county; for the two dams in Arkansas it is about Missouri, with no county", got == want, {k: (got[k], want[k]) for k in got if got[k] != want[k]})
    drought_link("STON")
    page.locator(asked, has_text="Is there drought around").click()
    page.wait_for_timeout(600)
    county = words(page, "#drought-details-title")
    check("Platte County chosen before: from Stockton Lake the question opens Cedar County", county == "Cedar County" and page.url.endswith(f"#/drought?id={geoid['Cedar County']}"), (county, page.url))
    drought_link("BULL")
    page.locator(asked, has_text=worst).click()
    page.wait_for_timeout(600)
    county = [words(page, "#drought-details-title"), page.locator("#view-drought tr.is-selected").count(), page.url.split("#")[-1]]
    check("Cedar County chosen before: from Bull Shoals Lake the question opens Drought with no county chosen", county == ["Chosen county", 0, "/drought"], county)
    visit.shot("links-bull-shoals")
    page.evaluate("() => { location.hash = '#/lakes'; }")
    page.wait_for_timeout(600)
    page.locator(asked, has_text="upstream on the Missouri River").click()
    page.wait_for_function("() => document.querySelector('#groups-details-title') && document.querySelector('#groups-details-title').textContent !== 'Chosen group'", timeout=LOAD_MS)
    check("one question opens the Upper Missouri River reservoirs", words(page, "#groups-details-title") == "Upper Missouri River reservoirs", words(page, "#groups-details-title"))
    captions = page.eval_on_selector_all(f"{GROUPS_VIEW} figcaption", "(all) => all.map((c) => c.textContent)")
    page.evaluate("() => { location.hash = '#/lakes?date=1mo'; }")
    page.wait_for_timeout(600)
    captions += page.eval_on_selector_all(f"{LAKES_VIEW} figcaption", "(all) => all.map((c) => c.textContent)")
    check("no caption calls the panel beside the figure a rail", len(captions) > 5 and not [c for c in captions if re.search(r"\brail\b", c)], [c for c in captions if "rail" in c])
    check("and the map's says how its date was set", any("(1 month ago), the date set with the gold dot or in the sentence above the map." in c for c in captions), captions)
    visit.close()


def names(browser, base, errors):
    for size in ((1440, 900), (1280, 800)):
        visit = Visit(browser, base, errors, "lakes", size=size)
        page = visit.page
        page.evaluate("(view) => document.querySelector(view + ' .hub-map').scrollIntoView({ block: 'center' })", LAKES_VIEW)
        place = "(view) => document.querySelector(view + ' .leaflet-map-pane').style.transform"
        before, wrong = page.evaluate(place, LAKES_VIEW), []
        for lake_id, record in LAKE.items():
            box = page.evaluate("""([view, name]) => { const words = [...document.querySelectorAll(view + " .at-maplabel__name")].find((n) => n.textContent === name); if (!words) return null;
                const range = document.createRange(); range.selectNodeContents(words); const b = range.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; }""", [LAKES_VIEW, record["lake_name"]])
            if box:
                page.mouse.click(*box)
                page.wait_for_timeout(150)
            if not box or words(page, "#lakes-details-title") != record["lake_name"] or not page.url.endswith(f"id={lake_id}"):
                wrong.append((record["lake_name"], box, words(page, "#lakes-details-title")))
        check(f"at {size[0]}, a click on each of the {len(LAKE)} names chooses its lake, and the map stays", not wrong and page.evaluate(place, LAKES_VIEW) == before, wrong)
        visit.shot(f"lakes-names-{size[0]}")
        visit.close()


def key(browser, base, errors):
    for size in ((1280, 800), (1366, 768), (1440, 900)):
        visit = Visit(browser, base, errors, "lakes", size=size, groups=ORDINARY)
        gap = visit.page.evaluate("""(view) => { const part = (css) => document.querySelector(view + css).getBoundingClientRect();
            return Math.min(innerHeight, part(" .hub-side").bottom) - part(" .hub-keybox h3").bottom; }""", LAKES_VIEW)
        check(f"{size[0]} by {size[1]}: the key's heading is in the first screen, with the start of its table", gap > 16, gap)
        visit.shot(f"lakes-key-{size[0]}")
        visit.close()


def widths(browser, base, errors):
    for size in ((1440, 900), (1280, 800), (390, 844)):
        for tab, record in (("lakes", None), ("lakes", "WAPP"), ("groups", "basin_0711")):
            visit = Visit(browser, base, errors, tab, record, size=size)
            problems = visit.page.evaluate(ui_check.MEASURE, {"minPx": 11})
            name = f"{tab}{'-' + record if record else ''}-{size[0]}"
            check(f"{name}: nothing clipped, no sideways scroll, no text under 11 px", not problems, problems)
            visit.shot(name)
            visit.close()


def main():
    errors = []
    server = ui_check.serve()
    base = f"http://127.0.0.1:{server.server_address[1]}/"
    with sync_playwright() as p:
        browser = p.chromium.launch()
        parts = (releases, labels, measure, kept, late, new_year, columns, links, names, key, widths)
        for part in [p for p in parts if p.__name__ in sys.argv[1:]] or parts:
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
