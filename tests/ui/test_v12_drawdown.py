#!/usr/bin/env python3
"""
Browser test of what version 1.2 changed in the drawdown tool (site/drawdown/).
Each part below is one function; later changes add their own.

  names      No plate number is shown anywhere: the words on every screen, each
             printed report and the methods page, the browser tab's title, the
             page description, and the names screen readers hear. The tab list
             has the hub's names and addresses in the hub's order, with
             Drawdown's Draft tag. The box at the top right names the survey's
             Drawdown section, and shows only when the visitor came from one.
  figures    On the statewide screen, the site screen and the printed report,
             figures are numbered from "Figure 1." without a gap.
  streams    The question "How does that amount compare with the streams?" is
             gone: from the site screen, from "Ask next", from the longer
             reports, and from the files. The three questions left are in
             order, and the longer reports still have their "Asked next" part.
  ask next   The link to the hub's Overview is set as the hub sets it: the
             question, an arrow, then the tab's name, small and not underlined,
             on the same line as the question's last word.
  early      The statewide screen can be used before its files are in: a
             starting site opens at once, and the keyboard and "Show as a
             table by county" cause no error.
  squeezed   A moment without any width (the browser taking a full-page
             picture) does not leave the rock column drawn for that width.
  made       "How this was made": in its first figure the drawn cone falls as
             far at 1 mile as the big number says, and the line under the
             number names the pair of values that disagree. The label in the
             rock and the caption say which source each value is from, and the
             caption says the curve is cut off. The words beside the drawing
             run into nothing below them, at seven widths and on paper. The
             counts and ratios on "What the public record leaves open", and in
             the note on rock values, are worked out again from the county
             values file.
  header     The first screen says that a click on the map drills a well, at both
             desktop sizes, with the whole map still on it, and not while the
             county table stands in the map's place. "Return to the
             survey" shows only when there is a survey to go back to, on every
             screen, and it works. The date in the spine says what it dates.
             Every tab name shows at 390 and 640 px, without a sideways scroll.
  moved      Dragging the well, in the cutaway or in Map and section, or moving
             it with the arrow keys, adds one step to the browser's history.
             Back returns to the first place with its depth, its day and its
             picked well, also when it is pressed while the new place still loads.
             Alt and the left arrow, the browser's own key for Back, is left to it.
  reasons    Where one well cannot make the amount, the amount to try says how
             many gallons a minute it is and where it comes from.
  crowd      The wells at their true depth: no label runs off the drawing; past
             150 wells only those past the reader's number are drawn in full,
             each of them can be hovered, and the caption points to the table. A
             well that stands alone answers over the whole width of its symbol.
  loading    The loading message never says "undefined".
  phone      The statewide screen is drawn at 390 px too, without a sideways
             scroll.

It serves site/ on a free local port and refuses every outside request.

Run from the top folder of the repository:
    python3 tests/ui/test_v12_drawdown.py [--shots DIR]
Prints PASS or FAIL per check. Exit status 0 means every check passed. Needs
Python Playwright with Chromium.
"""

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "scripts"))
import ui_check  # noqa: E402  (the shared server and agreement click)
from playwright.sync_api import sync_playwright  # noqa: E402

DESKTOP = {"width": 1280, "height": 800}
PLACE = "lat=38.0191&lon=-94.2937&depth=1050&rate=1000000&days=180"
SURVEY = "%23%2Fsurvey%3Flat%3D38.01910%26lon%3D-94.29370"          # "#/survey?lat=38.01910&lon=-94.29370"
HOME = "drawdown/index.html#/"
SITE = f"drawdown/index.html#/site?{PLACE}"
FROM_SURVEY = f"{SITE}&from=survey&back={SURVEY}"
REPORT = f"drawdown/index.html#/report?{PLACE}"
TABS = ["Overview", "Lakes", "Lake groups", "Streamflow", "Groundwater", "Drought", "Site survey", "Drawdown", "About"]
ASKS = ["Is that a big drop for this place?", "What if it pumps for years?", "Would another spot pull less from the neighbors?"]
GONE = "compare with the streams"
# Every file the removed question had, and the names that led to them.
GONE_FILES = ["js/site/deeper-streams.js", "js/site/deeper-streams-map.js", "css/deeper-streams.css", "engine/streams-near.js",
              "engine/tests/streams-near.test.js", "data/streams", "tools/make_streams.py"]
GONE_NAMES = r"deeper-streams|streams-near|make_streams|data/streams|compare with the streams"
# "Plate 8", "Plates 1 to 7", "section 7.4", "Figure 8.4." A map plate in a cited report is written "WR-15, plate 2", so
# only the capital letter, the hub's own style, is looked for.
NUMBERED = re.compile(r"\bPlates?\s+\d|\b[Ss]ection 7\.\d|\bFigures? \d+\.\d")

RESULTS = []

# Runs in the page: everything a visitor can read or hear, shown or not (a closed part is one click away).
WORDS = r"""
() => {
  const parts = [document.title, document.querySelector('meta[name=description]')?.content ?? ''];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (!n.parentElement.closest('script, style')) parts.push(n.textContent);
  for (const el of document.querySelectorAll('[aria-label], [title], [alt], [placeholder]')) for (const k of ['aria-label', 'title', 'alt', 'placeholder']) parts.push(el.getAttribute(k) ?? '');
  // Joined by blocks, so a number split into its own element ("Plate <span>8</span>") is still found.
  return parts.join('\n') + '\n' + document.body.innerText.replace(/\s+/g, ' ');
}
"""
# Runs in the page: the numbers of the figures that show, in reading order.
FIGURES = r"""
() => [...document.querySelectorAll('figcaption, .cap')].filter((c) => c.getClientRects().length > 0)
  .map((c) => c.innerText.trim().match(/^Figure ([\d.]+?)\. /)?.[1]).filter(Boolean)
"""
# Runs in the page: a list of tabs as [name, place]. The Draft tag is told apart from the name.
TAB_LIST = r"""
(where) => [...document.querySelectorAll(where + ' a')].map((a) => {
  const copy = a.cloneNode(true), tag = copy.querySelector('.dtag, .at-draft'), draft = tag?.textContent.trim() ?? ''; tag?.remove();
  return { name: copy.textContent.trim().replace(/\s+/g, ' '), place: new URL(a.getAttribute('href'), document.baseURI.split('#')[0]).href.replace(/#\/$/, ''), draft };
})
"""


# Runs in the page: how the link to the hub's Overview is set.
ASK_LINK = r"""
() => {
  const link = document.querySelector(".next a[href='../index.html#/overview']"), name = link?.querySelector('.where'), arrow = link?.querySelector('svg');
  if (!name || !arrow) return null;
  // The question's last letter, to compare its line with the tab name's line.
  const letters = document.createTreeWalker(link, NodeFilter.SHOW_TEXT); let last = null;
  for (let n = letters.nextNode(); n; n = letters.nextNode()) if (!name.contains(n) && n.textContent.trim()) last = n;
  const spot = document.createRange(); spot.setStart(last, last.length - 1); spot.setEnd(last, last.length);
  const a = spot.getBoundingClientRect(), b = name.getBoundingClientRect(), c = arrow.getBoundingClientRect(), look = getComputedStyle(name);
  return { question: last.parentElement.closest('a').textContent.replace(/\s+/g, ' ').trim(), name: name.textContent.trim(), small: parseFloat(look.fontSize) < parseFloat(getComputedStyle(link).fontSize),
    // An underline is drawn through inline boxes only, so an inline-block without its own stays clear of the link's.
    plain: look.display === 'inline-block' && look.textDecorationLine === 'none', order: a.right <= c.left + 1 && c.right <= b.left + 1, line: b.top < a.bottom && b.bottom > a.top };
}
"""


def check(name, ok, more=""):
    RESULTS.append((name, bool(ok)))
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok or not more else f"  ({more})"), flush=True)


class Browser:
    """One browser window that has agreed to the first-visit box. It notes errors, outside requests and every file asked for."""

    def __init__(self, playwright, base, shots):
        self.base, self.shots, self.errors, self.asked = base, shots, [], []
        self.browser = playwright.chromium.launch()
        self.ctx = self.browser.new_context(viewport=DESKTOP)
        self.ctx.route(lambda url: not url.startswith((base, "data:", "blob:")), lambda route: (self.errors.append("outside: " + route.request.url[:80]), route.abort()))
        self.page = self.ctx.new_page()
        self.page.on("pageerror", lambda e: self.errors.append(f"page error: {e}"))
        self.page.on("console", lambda m: self.errors.append(f"console: {m.text[:200]}") if m.type == "error" and "Failed to load resource" not in m.text else None)
        self.page.on("request", lambda r: self.asked.append(r.url.replace(base, "")))
        self.page.on("response", lambda r: self.errors.append(f"HTTP {r.status} {r.url.replace(base, '')}") if r.status >= 400 and not any(p in r.url for p in ui_check.LOCAL_ONLY) else None)

    def open(self, address, ready):
        """Opens an address afresh (a change of the part after # alone would keep the old page) and waits for `ready`."""
        self.page.goto("about:blank")
        self.page.goto(self.base + address)
        self.page.wait_for_timeout(300)
        ui_check.accept_agreement(self.page)
        self.page.wait_for_selector(ready, timeout=90000)
        self.page.wait_for_timeout(800)
        return self.page

    def shot(self, name):
        if self.shots:
            self.page.screenshot(path=str(self.shots / f"{name}.png"))


def hold(page, pattern):
    """Holds back every file whose address matches `pattern` until the function it gives is called."""
    waiting, letting = [], []
    page.route(re.compile(pattern), lambda route: route.continue_() if letting else waiting.append(route))

    def let_go():
        letting.append(True)
        for route in waiting:
            route.continue_()
    return let_go


def no_numbers(page, where):
    """No plate number, no "section 7.n" and no "Figure 8.n" in anything the page says."""
    words = page.evaluate(WORDS)
    found = sorted({words[max(0, m.start() - 30):m.end() + 20].replace("\n", " ") for m in NUMBERED.finditer(words)})
    check(f"{where}: no plate number in the words, the title or the labels", not found, "; ".join(found[:4]))
    check(f"{where}: the streams question is not named", GONE not in words)


def in_order(page, where, least):
    """Figures run 1, 2, 3 ... with at least `least` of them."""
    numbers = page.evaluate(FIGURES)
    check(f"{where}: figures run from Figure 1 without a gap", len(numbers) >= least and numbers == [str(i + 1) for i in range(len(numbers))], f"found {numbers}")


# Runs in the page: how wide the rock column (Figure 2) is drawn, and the room it has.
COLUMN = "() => { const box = document.querySelector('.home .ruler'); return [+box.querySelector('svg.col').getAttribute('width'), box.clientWidth]; }"


def box_words(page):
    """The words of the box at the top right of every screen."""
    return " ".join(page.inner_text("#return").split())


def squeezed(page):
    """The pointer leaves the map while the page has no width, as when Chromium takes a full-page picture. The width is back at once, or some frames later."""
    for ms in (0, 100):
        page.hover(".home .touch")
        page.evaluate("""async (ms) => { const home = document.querySelector('.home'); home.style.display = 'none';
          home.querySelector('.touch').dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' })); if (ms) await new Promise((done) => setTimeout(done, ms)); home.style.display = ''; }""", ms)
        page.wait_for_timeout(600)
        drawn, room = page.evaluate(COLUMN)
        check(f"statewide: after {ms} ms without width, the rock column is drawn for the room it has", drawn == room > 0, f"drawn {drawn} px wide in {room} px")
        check(f"statewide: after {ms} ms without width, Figure 3 is still described as drawn", "at the map's scale across" in page.inner_text("#fig-3"), page.inner_text("#fig-3"))


def phone(b):
    """The statewide screen in one narrow column: drawn, captioned, and no sideways scroll."""
    b.page.set_viewport_size({"width": 390, "height": 844})
    page = b.open(HOME, ".home[data-ready]")
    drawn, room = page.evaluate(COLUMN)
    check("statewide at 390 px: the rock column is drawn for the room it has", drawn == room > 0, f"drawn {drawn} px wide in {room} px")
    in_order(page, "statewide at 390 px", 3)
    check("statewide at 390 px: no sideways scroll", page.evaluate("document.documentElement.scrollWidth <= innerWidth"))
    b.shot("statewide_390")
    page.set_viewport_size(DESKTOP)


def early(b):
    """The statewide screen used before its files are in. The files are held back, so nothing here depends on the speed of the machine."""
    page = b.open("drawdown/index.html#/notes", ".screen-notes h1")
    before, let_go = len(b.errors), hold(page, r"/js/home/made/|/data/lens/")
    page.evaluate("location.hash = '#/'")
    page.wait_for_selector("button[data-start='0']")
    page.focus(".home .touch")
    for key in ("ArrowUp", "PageDown", "Enter", "Escape"):
        page.keyboard.press(key)
    for spot in ("button[data-start='1']", ".home .touch", ".mast .name"):
        page.hover(spot)
    check("before the map is in: the keyboard and the pointer cause no error", len(b.errors) == before, "; ".join(b.errors[before:]))
    page.click("button[data-start='0']")
    page.wait_for_timeout(1500)
    where = page.evaluate("location.hash")
    check("before the map is in: a starting site opens at once", where.startswith("#/site?lat=38.0191&lon=-94.2937"), where)
    let_go()
    if where.startswith("#/site"):
        page.wait_for_selector(".deeper .deep", timeout=90000)
    check("before the map is in: and it stays open, without an error", page.evaluate("location.hash").startswith("#/site?lat=38.0191") and len(b.errors) == before, "; ".join(b.errors[before:]))
    page.unroute_all()

    page = b.open("drawdown/index.html#/notes", ".screen-notes h1")
    before, let_go = len(b.errors), hold(page, r"/data/lens/layers")
    page.evaluate("location.hash = '#/'")
    page.wait_for_function("() => document.querySelector('.home .by-county')?.textContent")
    page.click(".home .by-county")
    page.wait_for_timeout(600)
    check("before the rock layers are in: Show as a table by county causes no error", len(b.errors) == before, "; ".join(b.errors[before:]))
    let_go()
    page.wait_for_selector(".home[data-ready]", timeout=90000)
    check("before the rock layers are in: and the table fills once they are", page.locator(".home .counties tbody tr").count() == 115, str(page.locator(".home .counties tbody tr").count()))
    page.unroute_all()


def statewide(b):
    page = b.open(HOME, ".home[data-ready]")
    page.wait_for_function("() => /^Figure/.test(document.querySelector('#fig-3')?.innerText ?? '')", timeout=60000)
    check("statewide: the browser tab reads Drawdown (draft)", page.title() == "Drawdown (draft) | Missouri Water Data Hub", page.title())
    no_numbers(page, "statewide")
    in_order(page, "statewide", 3)
    link = page.evaluate(ASK_LINK)
    check("statewide: Ask next names the hub's Overview after an arrow, small, not underlined, on the line of the question's last word",
          link and link["name"] == "Overview" and link["question"] == "Which rivers are lowest for the date? Overview" and all(link[k] for k in ("small", "plain", "order", "line")), str(link))
    b.shot("statewide")
    tabs = page.evaluate(TAB_LIST, ".plates")
    check("the tab list is names only, in the hub's order", [t["name"] for t in tabs] == TABS, str([t["name"] for t in tabs]))
    check("only Drawdown has the Draft tag", [t["name"] for t in tabs if t["draft"]] == ["Drawdown"] and {t["draft"].lower() for t in tabs if t["draft"]} == {"draft"})
    check("without a survey, no box at the top right offers a return to one", not page.is_visible("#return"), box_words(page))
    squeezed(page)
    page = b.open("index.html#/about", "nav[aria-label='Hub sections'] a")
    hub = page.evaluate(TAB_LIST, "nav[aria-label='Hub sections']")
    pairs = [(t["name"], t["place"]) for t in tabs]
    check("the hub has the same tabs, at the same addresses", [(t["name"], t["place"]) for t in hub] == pairs, f"hub {hub}")


def site(b):
    page = b.open(FROM_SURVEY, ".deeper .deep")
    page.wait_for_function("() => document.querySelectorAll('figcaption, .cap').length >= 4", timeout=60000)
    strip = page.inner_text("#arrive")
    check("from the survey: the strip says where the values came from", "From the Site survey:" in strip and "Return to the survey" in strip, strip)
    check("from the survey: both links go back to the survey's own address",
          page.eval_on_selector_all("[data-return]", "(all) => all.map((a) => a.getAttribute('href'))") == ["../index.html#/survey?lat=38.01910&lon=-94.29370"] * 2)
    check("from the survey: the box at the top right names the survey's Drawdown section", box_words(page) == "Return to the survey Site survey, Drawdown section", box_words(page))
    b.shot("site")
    asks = page.eval_on_selector_all(".deeper .deep h2", "(all) => all.map((h) => h.textContent)")
    check("site: the three longer questions follow, in order", asks == ASKS, str(asks))
    links = page.eval_on_selector_all("#next [data-next]", "(all) => all.map((a) => a.dataset.next)")
    check("site: Ask next leads to the same three", links == ["normal", "years", "elsewhere"], str(links))
    # Every part is opened and drawn, so its figures have their numbers.
    for part in ["#next"] + [f"#ask-{i}" for i in links]:
        page.evaluate("(q) => document.querySelector(q).scrollIntoView()", part)
        page.wait_for_timeout(600)
    page.wait_for_function("() => document.querySelector('#ask-normal .n-draw svg') && document.querySelector('#ask-years .yrs-draw svg path') && !document.querySelector('#ask-years .yrs-busy')", timeout=120000)
    page.wait_for_timeout(1000)
    no_numbers(page, "site")
    in_order(page, "site", 6)
    check("site: the browser tab reads This site, Drawdown (draft)", page.title() == "This site | Drawdown (draft) | Missouri Water Data Hub", page.title())


def reports(b):
    page = b.open(REPORT, ".report[data-ready=yes] .sheets [id^=sheet]")
    no_numbers(page, "one-page report")
    in_order(page, "one-page report", 1)
    b.shot("report_one_page")
    page.check("input[name=kind][value=full]")
    # The rail's busy line is empty once the map, the cutaway and all the longer questions are in.
    page.wait_for_function("() => document.querySelector('.report').dataset.kind === 'full' && document.querySelector('.report .busy').textContent === ''", timeout=300000)
    page.wait_for_timeout(500)
    no_numbers(page, "full report")
    text = page.inner_text(".sheets")
    spots = [text.find(ask) for ask in ASKS]
    check("full report: the Asked next part has the three questions, in order", "Asked next" in text and -1 not in spots and spots == sorted(spots), str(spots))


# Runs in the page: the drop drawn 1 mile from the well of the first figure, in feet, read from the picture itself: the lowest
# stretch of the water line's own blue in that column. 1330, -880, 19.75 and 55 are the drawing's scale (js/notes/chain.js).
DRAWN_DROP = r"""
async () => {
  const chain = await (await fetch(new URL('data/notes/fig/chain.json', document.baseURI))).json();
  const { exampleAnswer } = await import(new URL('js/notes/chain.js', document.baseURI).href), result = await exampleAnswer(chain.pump);
  const c = document.querySelector('.step-drop canvas'), x = Math.round((chain.pump_at + 1 - 3 * 19.75) / 19.75 * c.width), px = c.getContext('2d').getImageData(x, 0, 1, c.height).data;
  const blue = (y) => px[4 * y] === 0x1F && px[4 * y + 1] === 0x5F && px[4 * y + 2] === 0x8B;
  let low = c.height - 1; while (low > 0 && !blue(low)) low--; let high = low; while (high > 0 && blue(high - 1)) high--;
  const mile = chain.pump_at / 0.5, i = Math.floor(mile), land = chain.ground[i] + (chain.ground[i + 1] - chain.ground[i]) * (mile - i);
  const line = 1330 - (low + high + 1) / 2 / c.height * (1330 + 880);
  return { drawn: (land - result.well.static_ft - line) / 55, answer: result.mgs_method.central.drop_ft_at_check, near: result.cone.p50[0], rest: result.well.static_ft, depth: result.scenario.depth_ft };
}
"""
# Runs in the page: the least room, in pixels, between the words of the first figure's last column and whatever stands below
# them (the links, or the caption where the links stand beside); how far those words spill out of their own box, which is what
# a page break needs to know; and how far the drawing is stretched (1 = not at all).
ROOM = r"""
() => {
  const boxes = (q) => [...document.querySelectorAll(q)].map((e) => e.getBoundingClientRect()).filter((r) => r.height > 0);
  const words = boxes('.nt-answer p, .nt-answer strong, .nt-answer > a'), around = boxes('.step-answer .nt-links li, .nt-scale');
  const room = Math.min(...words.flatMap((a) => around.filter((b) => a.left < b.right && b.left < a.right).map((b) => b.top - a.bottom)));
  const c = document.querySelector('.step-drop canvas'), r = c.getBoundingClientRect();
  const spill = Math.max(...words.map((a) => a.bottom)) - document.querySelector('.step-answer .nt-slice').getBoundingClientRect().bottom;
  return { room: Math.round(room), spill: Math.round(spill), stretch: (c.width / c.height) / (r.width / r.height), side: document.documentElement.scrollWidth - innerWidth };
}
"""


def made(b):
    """The front page of How this was made: the picture, the number and the line under it agree."""
    page = b.open("drawdown/index.html#/notes", ".nt-answer strong")
    shown, line, drop = page.inner_text(".nt-answer strong"), page.inner_text(".nt-used"), page.evaluate(DRAWN_DROP)
    check("How this was made: the cone drawn at 1 mile is the big number", abs(drop["drawn"] - drop["answer"]) < 0.3 and re.sub(r"\s", "", shown) == f"{drop['answer']:.0f}ft", f"{drop}, shown {shown!r}")
    row = values_rows()["Vernon|Bedrock"]
    apart = round(row["disagreement_against"]["T"] / row["T"]["central"], 1)
    check("How this was made: the line under it names the pair that disagrees", f"the county's tests and the USGS model are {apart} times apart" in line and "the two differ" not in line, line)
    check("How this was made: the line under it says what T is", "On how easily water moves (T)," in line and "where water moves least easily (low T)" in page.inner_text(".nt-answer"), line)
    label, caption = (" ".join(page.inner_text(where).split()) for where in (".step-values .nt-slice", ".nt-scale"))
    check("How this was made: the label in the rock says its value is the statewide map's", "square feet a day, statewide map" in label, label)
    check("How this was made: the caption gives the county workbook's value behind the answer",
          f"The values labeled in the rock are the statewide map's. The answer uses the DNR county workbook's value for Vernon County, {row['T']['central']:,} square feet a day." in caption, caption)
    # The curve really leaves the drawing: near the well, a foot of drop drawn as 55 feet of rock reaches below the well, and the real drop does not.
    foot = drop["depth"] - drop["rest"]
    check("How this was made: the caption says the curve is cut off at the foot of the well, and it is",
          "it is cut off at the foot of the well. The water does not fall that far." in caption and drop["near"] < foot < 55 * drop["near"], f"{drop}, {caption}")
    steps = " ".join(page.inner_text(".nt-chain").split())
    check("How this was made: no step says the answer is checked against its own source, or that well records measure storage",
          "Set beside the statewide map's answer." in steps and "Storage comes from tests and models in USGS reports." in steps and "how much is stored" not in steps, steps[:400])
    b.shot("made")
    for wide in (1440, 1280, 1240, 1100, 768, 390, 320):
        page.set_viewport_size({"width": wide, "height": 800})
        for _ in range(20):                                          # the drawing is painted again a frame or more after the width changes
            page.wait_for_timeout(250)
            seen = page.evaluate(ROOM)
            if abs(seen["stretch"] - 1) < 0.02:
                break
        check(f"How this was made at {wide} px: the words beside the drawing run into nothing below them", seen["room"] >= 8 and seen["spill"] <= 0, str(seen))
        check(f"How this was made at {wide} px: the drawing is painted for the room it has, without a sideways scroll", abs(seen["stretch"] - 1) < 0.02 and seen["side"] <= 0, str(seen))
    # On paper: the print rules at the width of a Letter sheet, with the drawing painted for paper. Words that spill out of their
    # box are printed over the caption when the box ends a page.
    page.set_viewport_size({"width": 816, "height": 1056})
    page.emulate_media(media="print")
    page.evaluate("dispatchEvent(new Event('beforeprint'))")
    page.wait_for_timeout(400)
    seen = page.evaluate(ROOM)
    check("How this was made on paper: the words beside the drawing stay in their box and run into nothing", seen["room"] >= 8 and seen["spill"] <= 0, str(seen))
    b.shot("made_print")
    page.evaluate("dispatchEvent(new Event('afterprint'))")
    page.emulate_media(media="screen")
    page.set_viewport_size(DESKTOP)


def values_rows():
    """The county workbook's rows by "County|Aquifer", from the values file the tool reads."""
    return {r["key"]: r for r in json.loads((REPO / "site/drawdown/data/values/county_values.json").read_text(encoding="utf-8"))["rows"]}


def leaves_open(b):
    """What the public record leaves open, and the note on rock values: each count and ratio, worked out again from the files and printed."""
    rows = values_rows()
    grid = {r[0]: r[6] for r in json.loads((REPO / "site/drawdown/data/notes/fig/counties.json").read_text(encoding="utf-8"))["rows"]}   # the middle of the statewide map inside the county line
    karst = [(rows[f"{c}|Bedrock"]["model"]["T"]["median"], grid[c], rows[f"{c}|Bedrock"]["T"]["central"]) for c in ("Oregon", "Ozark", "Howell", "Carter", "Ripley")]
    to_map, to_book = sorted(model / grid_T for model, grid_T, _ in karst), sorted(model / book for model, _, book in karst)
    citing = lambda *ids: sum(any(s["id"] in ids for s in r["sources"]) for r in rows.values())   # noqa: E731
    reports = {n: citing(f"M{n}") for n in (30, 34, 36, 41, 43, 46)}
    print(f"      the USGS model over the map {to_map[0]:.1f} to {to_map[-1]:.1f}, over the workbook {to_book[0]:.1f} to {to_book[-1]:.1f}; {citing('P01', 'P02')} of {len(rows)} rows cite the Survey's tests; rows by report {reports}")
    # The river sand of the upper Mississippi: every county whose row rests on one of the Survey's pumped-well tests.
    sand = {r["county"]: r["basis"] for r in rows.values() if r["aquifer"] == "Mississippi River alluvium" and {"P01", "P02"} & {s["id"] for s in r["sources"]}}
    *most, last = sorted(sand)
    unsure = [county for county, basis in sand.items() if "the result is uncertain" in basis]
    print(f"      river sand with pumped-well tests: {', '.join(sorted(sand))}; called uncertain: {', '.join(unsure)}")
    karst_words = f"{to_map[0]:.0f} to {to_map[-1]:.0f} times higher than the statewide map, which follows the tested wells, and {to_book[0]:.0f} to {to_book[-1]:.0f} times higher than the county workbook's central values"
    says = [
        karst_words,
        f"{citing('P01', 'P02')} of its {len(rows)} county and aquifer rows cite the pumping-test list or the Pump Test Chart",
        f"cites {['none', 'one', 'two', 'three', 'four', 'five', 'six'][sum(n > 0 for n in reports.values())]} of them: Report 46 in {reports[46]} rows, 36 in {reports[36]}, and 41 and 43 in {reports[41]} each",
        f"pumped-well tests of the river sand in {', '.join(most)} and {last} Counties. It calls the {' and '.join(unsure)} County result uncertain.",
    ]
    page = b.open("drawdown/index.html#/notes/next", ".nt-better")
    text = page.inner_text(".nt-better")
    for words in says:
        check(f"What the public record leaves open: {words[:60]}...", words in text)
    check("What the public record leaves open: nothing says the workbook's sources were not used", "were not used here" not in text and "from here" not in text)
    text = b.open("drawdown/index.html#/notes/bedrock-values", ".nt-limits").inner_text(".nt-limits")
    check("How easily water moves through bedrock: the karst sentence gives the same ratios", karst_words in text and "the wells suggest" not in text, text[:300])


def other_pages(b):
    page = b.open("drawdown/index.html#/notes", ".screen-notes h1")
    no_numbers(page, "How this was made")
    page = b.open("drawdown/index.html#/notes/workbook", ".screen-notes figcaption")
    page.wait_for_timeout(1500)
    no_numbers(page, "How this was made, the workbook page")
    in_order(page, "How this was made, the workbook page", 1)
    page = b.open("drawdown/methods.html", "#main h1")
    no_numbers(page, "Methods and math")
    b.shot("methods")


def files():
    """The question's files are gone, and nothing kept in the repository names them (this test aside)."""
    left = [f for f in GONE_FILES if (REPO / "site/drawdown" / f).exists()]
    check("the streams question's files are gone", not left, ", ".join(left))
    found = subprocess.run(["git", "grep", "-lE", GONE_NAMES, "--", ".", ":!tests/ui/test_v12_drawdown.py"], cwd=REPO, capture_output=True, text=True)
    check("nothing points to them", found.returncode == 1, found.stdout.replace("\n", " ") or found.stderr)


# Runs in the page: where the drilling sentence and the map are, and whether the sentence can be seen.
FIRST_SCREEN = r"""
() => {
  const box = (q) => { const r = document.querySelector(q).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }, tap = document.querySelector('.home .tap'), r = tap.getBoundingClientRect();
  const note = document.querySelector('.home .note').getBoundingClientRect();
  return { note: note.height > 0 && note.bottom <= innerHeight, says: tap.innerText.trim(), seen: r.width > 0 && r.top >= 0 && r.bottom <= innerHeight && tap.contains(document.elementFromPoint(r.left + 20, r.top + r.height / 2)), map: box('.stand'), high: innerHeight, scrolled: scrollY };
}
"""
# Runs in the page: the tab names that do not show whole in the window, and how far the page scrolls sideways.
HIDDEN_TABS = r"""
() => {
  const tabs = [...document.querySelectorAll('.plates a')], list = document.querySelector('.plates').getBoundingClientRect();
  const out = tabs.filter((a) => { const r = a.getBoundingClientRect(); return !(r.width > 0 && r.left >= Math.max(0, list.left) - 1 && r.right <= Math.min(innerWidth, list.right) + 1); }).map((a) => a.textContent.trim());
  return { out, tabs: tabs.length, sideways: document.documentElement.scrollWidth - innerWidth };
}
"""


def header(b):
    for width, height in ((1440, 900), (1280, 800)):
        b.page.set_viewport_size({"width": width, "height": height})
        page = b.open(HOME, ".home .stand .pull")
        page.wait_for_function("() => /^At /.test(document.querySelector('.home .answer')?.innerText ?? '')", timeout=60000)
        page.wait_for_timeout(800)
        now = page.evaluate(FIRST_SCREEN)
        check(f"statewide at {width}x{height}: the first screen says a click drills a well", now["seen"] and now["says"] == "Click anywhere on the map to drill a well there.", str(now))
        check(f"statewide at {width}x{height}: and the whole map is still on it", now["scrolled"] == 0 and now["map"][3] <= now["high"] + 1, str(now))
        check(f"statewide at {width}x{height}: and so is the line about the gold handles", now["note"], str(now))
        b.shot(f"header-{width}")
    page.click(".home .by-county")
    page.wait_for_selector(".home .counties table")
    check("statewide, as a table by county: no word of clicking a map that is not there", not page.is_visible(".home .tap"))
    check("statewide, as a table by county: nor of gold handles", not page.is_visible(".home .note"), page.inner_text(".home .note"))
    page.click(".home .by-county")
    page.wait_for_timeout(600)
    check("statewide, back on the map: both are said again", page.is_visible(".home .tap") and page.is_visible(".home .note") and "gold handle" in page.inner_text(".home .note"))
    check("the date in the spine is said to be the rock layers'", re.fullmatch(r"Rock layers built \w+ \d+, 20\d\d", " ".join(page.inner_text("#data-date").split())), page.inner_text("#data-date"))
    for name, address, ready in (("This site", SITE, "#big:not(:empty)"), ("How this was made", "drawdown/index.html#/notes", ".nt-head h1")):
        check(f"{name}, opened without a survey: no Return to the survey", not b.open(address, ready).is_visible("#return"))
    page = b.open(FROM_SURVEY, "#big:not(:empty)")
    check("This site, from a survey: Return to the survey shows", page.is_visible("#return"))
    page.click("nav.screens [data-go=home]")
    page.wait_for_selector(".home .stand")
    check("Statewide, later in that visit: it still shows", page.is_visible("#return"))
    page.wait_for_load_state("networkidle")
    page.click("#return")
    page.wait_for_function("() => location.hash.startsWith('#/survey')", timeout=60000)
    check("and it goes back to that survey", page.url.endswith("index.html#/survey?lat=38.01910&lon=-94.29370") and "/drawdown/" not in page.url, page.url)
    for width in (390, 640, 1100):
        b.page.set_viewport_size({"width": width, "height": 844})
        for name, address, ready in (("Statewide", HOME, ".home .stand"), ("This site, from a survey", FROM_SURVEY, "#big:not(:empty)")):
            now = b.open(address, ready).evaluate(HIDDEN_TABS)
            check(f"{name} at {width} px: every tab name shows, without a sideways scroll", now["tabs"] == len(TABS) and not now["out"] and now["sideways"] <= 0, str(now))
        b.shot(f"header-{width}")
    b.page.set_viewport_size(DESKTOP)


COLE = "drawdown/index.html#/site?lat=38.6251&lon=-92.4183"
READY = "() => document.querySelector('#big')?.textContent && !document.querySelector('.is-loading')"
PLACE_NOW = "async () => { const { store } = await import('./js/store.js'), { scenario, status } = store.get(); return [scenario.lat, scenario.lon, scenario.depth_ft, status]; }"


ALL_NOW = "async () => { const { store } = await import('./js/store.js'), { scenario: s, status, day, selected } = store.get(); return [s.lat, s.lon, s.depth_ft, status, day, selected, location.hash]; }"
# Runs in the page: presses Alt and the left arrow on the element with the keyboard. True when the page left the key to the browser.
ALT_LEFT = "() => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', altKey: true, bubbles: true, cancelable: true }))"


def moved(b):
    def drag(page, grip, by):
        box = page.locator(grip).bounding_box()
        x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
        page.mouse.move(x, y)
        page.mouse.down()
        for i in range(1, 7):
            page.mouse.move(x + by[0] * i / 6, y + by[1] * i / 6)
        page.mouse.up()

    def keys(page, grip, _):
        page.focus(grip)
        for _ in range(4):
            page.keyboard.press("ArrowRight")

    for name, view, grip, how, by in (("the well dragged in the cutaway", "cut", "#world .well-grip", drag, (60, -14)), ("the well moved with the arrow keys in the cutaway", "cut", "#world .well-grip", keys, None),
                                      ("the well dragged in Map and section", "sheet", ".sheet-star", drag, (70, -40)), ("the well moved with the arrow keys in Map and section", "sheet", ".sheet-star", keys, None)):
        page = b.open(f"{COLE}&depth=850&view={view}", "#big:not(:empty)")
        page.wait_for_selector(grip, state="visible")
        page.wait_for_timeout(1500 if view == "sheet" else 300)
        first, steps = page.evaluate(PLACE_NOW), page.evaluate("history.length")
        how(page, grip, by)
        page.evaluate("import('./js/store.js').then((m) => { window.__store = m.store; })")
        page.wait_for_function("([lat, lon]) => { const s = window.__store.get(); return s.status === 'ready' && (s.scenario.lat !== lat || s.scenario.lon !== lon); }", arg=first[:2], timeout=60000)
        page.wait_for_timeout(600)
        check(f"{name}: one step more in the browser's history", page.evaluate("history.length") == steps + 1, f"{steps} then {page.evaluate('history.length')}")
        place, on_grip, left = page.evaluate(PLACE_NOW), page.evaluate("(grip) => document.activeElement.matches(grip)", grip), page.evaluate(ALT_LEFT)
        page.wait_for_timeout(1300)
        check(f"{name}: then Alt and the left arrow is the browser's Back, not a move of the well", on_grip and left and page.evaluate(PLACE_NOW) == place, f"keyboard on the well: {on_grip}, left to the browser: {left}, {place} then {page.evaluate(PLACE_NOW)}")
        page.go_back()
        page.wait_for_timeout(300)
        page.wait_for_function(READY, timeout=60000)
        page.wait_for_timeout(500)
        back = page.evaluate(PLACE_NOW)
        check(f"{name}: Back returns to the first place and its depth", back == first, f"{first}, after Back {back}")

    page = b.open(f"{COLE}&depth=850&day=300&well=w11_14_1050&view=block", "#big:not(:empty)")
    page.wait_for_timeout(600)
    first = page.evaluate(ALL_NOW)
    drag(page, "#world .well-grip", (60, -14))
    page.wait_for_timeout(2000)
    page.go_back()
    page.wait_for_timeout(2000)
    back = page.evaluate(ALL_NOW)
    check("Back from a moved well: the day of the film and the picked well return too", first[4:6] == [300, "w11_14_1050"] and back == first, f"{first}, after Back {back}")

    # A slow connection, the page opened at its full address, and a move far enough to need new files.
    page = b.open(f"{COLE}&rate=1000000&days=180&depth=850&limit=10&view=sheet", ".sheet-answer .big b")
    page.wait_for_timeout(1500)
    first = page.evaluate(ALL_NOW)
    page.evaluate("() => { const quick = window.fetch; window.fetch = async (...a) => { await new Promise((r) => setTimeout(r, 700)); return quick(...a); }; }")
    drag(page, ".sheet-star", (420, 110))
    page.wait_for_timeout(250)
    going = page.evaluate(ALL_NOW)
    page.evaluate("history.back()")
    page.wait_for_timeout(300)
    page.wait_for_function(READY, timeout=60000)
    page.wait_for_timeout(1500)
    back = page.evaluate(ALL_NOW)
    check("Back while the new place still loads: the first place returns", going[3] == "loading" and going[:2] != first[:2] and back == first, f"{first}, on the way {going}, after Back {back}")
    page.go_forward()
    page.wait_for_timeout(300)
    page.wait_for_function(READY, timeout=60000)
    page.wait_for_timeout(1500)
    there = page.evaluate(ALL_NOW)
    check("and Forward goes to the new place", there[:2] == going[:2] and there[3] == "ready", str(there))


def reasons(b):
    page = b.open(f"{COLE}&depth=150", "#big:not(:empty)")
    said, button = " ".join(page.inner_text("#can").split()), page.inner_text("#can [data-try]")
    amount = int(re.sub(r"\D", "", button))
    check("an amount to try says how many gallons a minute it is, and why that much", re.search(re.escape(button) + r" \(" + f"{amount / 1440:.0f}" + r" gallons a minute\)\. That is about (what a nearby well lists|the most one well can make here)", said), said)
    b.shot("reasons")


# Runs in the page: the labels of the wells figure that run past its edges, and its words.
LABELS = r"""
() => {
  const svg = document.querySelector('.nbchart'), edge = svg.getBoundingClientRect(), all = [...svg.querySelectorAll('text')];
  return { cut: all.filter((t) => { const r = t.getBoundingClientRect(); return r.left < edge.left - 1 || r.right > Math.min(edge.right, innerWidth) + 1; }).map((t) => t.textContent), words: all.map((t) => t.textContent), named: all.filter((t) => /drops/.test(t.textContent)).map((t) => t.textContent) };
}
"""
# Runs in the page: how the wells figure draws a crowd, and the colored wells no spot of the figure answers to.
CROWD = r"""
async () => {
  const [{ store }, { wellNote }] = await Promise.all([import('./js/store.js'), import('./js/site/plan.js')]), { result } = store.get(), svg = document.querySelector('.nbchart'), edge = svg.getBoundingClientRect(), tip = document.querySelector('.nbwrap .hovertip');
  const drawn = [...svg.querySelectorAll('.w')], full = drawn.filter((g) => g.tagName === 'g'), plain = document.createElement('p'), missed = [];
  for (const g of full) {
    const n = result.neighbors.find((q) => q.id === g.dataset.id), x = Math.round(edge.left + g.querySelector('path').getBBox().x); let found = false; plain.innerHTML = wellNote(n, result);
    for (let y = edge.top; y < edge.bottom && !found; y += 1) { (document.elementFromPoint(x, y) ?? svg).dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: x, clientY: y })); found = !tip.hidden && tip.textContent === plain.textContent; }
    if (!found) missed.push(plain.textContent);
  }
  return { wells: result.neighbors.length, past: result.neighbors.filter((n) => n.drop && n.drop.p50 > result.scenario.limit_ft).length, full: full.length, thin: drawn.length - full.length, missed, caption: document.querySelector('.nbfig figcaption').innerText };
}
"""


# Runs in the page: how far left and right of the one colored well of the wells figure, in pixels, the pointer still names it.
REACH = r"""
async () => {
  const { store } = await import('./js/store.js'), one = store.get().result.neighbors.filter((n) => n.drop), svg = document.querySelector('.nbchart'), edge = svg.getBoundingClientRect(), tip = document.querySelector('.nbwrap .hovertip');
  const x = edge.left + [...svg.querySelectorAll('.w')].find((g) => g.dataset.id === one[0].id).querySelector('path').getBBox().x, { wellNote } = await import('./js/site/plan.js'), plain = document.createElement('p'), names = []; plain.innerHTML = wellNote(one[0], store.get().result);
  for (let d = -9; d <= 9; d += 0.5) { svg.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: x + d, clientY: edge.top + 150 })); if (!tip.hidden && tip.textContent === plain.textContent) names.push(d); }
  return { colored: one.length, from: names[0], to: names.at(-1), none: names.length !== (names.at(-1) - names[0]) * 2 + 1 };
}
"""


def crowd(b):
    for width, height in ((1440, 900), (1280, 800)):
        b.page.set_viewport_size({"width": width, "height": height})
        page = b.open("drawdown/index.html#/site?lat=39.96&lon=-93.98", "#big:not(:empty)")
        page.evaluate("document.querySelector('.nbchart').scrollIntoView({ block: 'center' })")
        page.wait_for_selector(".nbchart text")
        page.wait_for_timeout(600)
        now = page.evaluate(LABELS)
        check(f"Daviess County at {width}x{height}: no label of the wells figure runs off it", now["words"] and not now["cut"], str(now["cut"]))
        check(f"Daviess County at {width}x{height}: a drop under 0.01 ft is said once", now["named"] and all(len(re.findall("0\\.01", t)) == 1 for t in now["named"]), str(now["named"]))
        b.shot(f"crowd-daviess-{width}")
    page = b.open(COLE, "#big:not(:empty)")
    page.evaluate("document.querySelector('.nbchart').scrollIntoView({ block: 'center' })")
    page.wait_for_selector(".nbchart text")
    page.wait_for_timeout(600)
    now = page.evaluate(CROWD)
    b.shot("crowd-cole")
    check("Cole County: of more than 150 wells, those past the number are drawn in full and the rest as thin lines", now["wells"] > 150 and now["full"] in (now["past"], now["past"] + 1) and now["thin"] == now["wells"] - now["full"], str({k: now[k] for k in ("wells", "past", "full", "thin")}))
    check("Cole County: every well drawn in full can be hovered", now["full"] > 5 and not now["missed"], f"{len(now['missed'])} missed: {now['missed'][:2]}")
    page = b.open(SITE, "#big:not(:empty)")
    page.evaluate("document.querySelector('.nbchart').scrollIntoView({ block: 'center' })")
    page.wait_for_selector(".nbchart text")
    page.wait_for_timeout(600)
    wide = page.evaluate(REACH)
    check("Vernon County: the one colored well is named over the whole width of its symbol", wide["colored"] == 1 and wide["from"] <= -6 and wide["to"] >= 3, str(wide))
    check("Cole County: the caption says what the thin lines are and points to the table", "are thin lines; the table of all" in now["caption"], now["caption"])
    b.page.set_viewport_size(DESKTOP)


def loading(b):
    page = b.open(COLE, "#big:not(:empty)")
    # Every drawn frame is made to have begun a second before the code that asked for it, as a busy page can do by a few milliseconds.
    said = page.evaluate(r"""async () => {
      const real = window.requestAnimationFrame.bind(window), seen = new Set(); window.requestAnimationFrame = (f) => real((t) => f(t - 1000));
      const words = document.querySelector('#laying p'), watch = new MutationObserver(() => seen.add(words.textContent)); watch.observe(words, { childList: true, characterData: true, subtree: true });
      const { store } = await import('./js/store.js'), slow = window.fetch; window.fetch = async (...a) => { await new Promise((r) => setTimeout(r, 600)); return slow(...a); };
      await store.openSite(37.2, -93.3); watch.disconnect(); window.requestAnimationFrame = real; window.fetch = slow; return [...seen];
    }""")
    check("the loading message is always words", said and all(re.match(r"[A-Z][a-z]", t) and "undefined" not in t for t in said), str(said))


def main():
    parser = argparse.ArgumentParser(description="What version 1.2 changed in the drawdown tool.")
    parser.add_argument("--shots", type=Path, help="save screenshots in this folder")
    options = parser.parse_args()
    if options.shots:
        options.shots.mkdir(parents=True, exist_ok=True)
    files()
    server = ui_check.serve()
    with sync_playwright() as p:
        b = Browser(p, f"http://127.0.0.1:{server.server_address[1]}/", options.shots)
        for part in (statewide, header, phone, early, site, moved, reasons, crowd, loading, reports, made, leaves_open, other_pages):
            try:
                part(b)
            except Exception as error:  # noqa: BLE001 (a step that cannot go on is a failed check, not a crash)
                check(f"{part.__name__}: ran to the end", False, f"{type(error).__name__}: {str(error)[:300]}")
        check("no file of the streams question was asked for", not [u for u in b.asked if re.search(GONE_NAMES, u)])
        check("no browser error, no missing file and no request to another website", not b.errors, "; ".join(b.errors[:5]))
        b.browser.close()
    server.shutdown()
    failed = [name for name, ok in RESULTS if not ok]
    print(f"{len(RESULTS) - len(failed)} of {len(RESULTS)} checks passed.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
