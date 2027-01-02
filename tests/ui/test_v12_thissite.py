#!/usr/bin/env python3
"""
Browser test of faults that were found in "This site" of the drawdown tool
(site/drawdown/) after version 1.2 was built, and mended. Each part below is one
function.

  second     The amount of the second pumping well is read by one rule in Change
             more and on Map and section: "1 mgd" is a million gallons a day and
             "700 gpm" a minute's amount, with the same note and the same limits,
             and a word that is no number is not kept in the box.
  left_out   While the river or the valley walls are left out, a line under the
             big number says so. They count again once the well moves to another
             place more than 3 miles away.
  how_left_out  "How we got this" says which of the river and the valley walls are counted,
             and gives no limit of the riverbed when the river is left out.
  back       A place typed under Change more, and "Go to the nearest spot in
             Missouri", are steps of their own: Back returns to the place before.
  plain      What a visitor typed is shown back as it was typed, never as markup.
  held       Ten quick presses of the down arrow on the well's depth handle on the
             cutaway take ten steps, and a drag that returns to where it began
             leaves the depth as it was, however late the answers come.
  spoken     The label a screen reader gives each drawing holds the number on the
             screen. Each press of Next well in 3D says something new, in the words
             the other views use for that well, and the answer is not read over it.
  gray       The gray numbers of Change more are those the big number is worked out
             with: typed as they stand, they leave it as it is.
  sourced    Where the county value leads, the notes and tables that follow the
             statewide map say so, and "How we got this" gives the values behind
             the big number.
  one_way    Where a river, a valley wall or a second well makes the drop differ by
             direction, From above says along which line its numbers are read.
  in_view    In a narrower window a press of a view's button brings the drawing into
             the window, the 3D model with its buttons. In a wide one the page stays.
  clear      No words of a drawing leave it, run over its frame or lie on others:
             From above, the cutaway beside a river and on a phone, Map and section,
             and the box of the largest amount with its slider.
  differs    Pin to compare names what was changed when that was a second well, a
             river left out, or the casing, and has no such row otherwise.
  not_counted  Where wells stand at the pump's own spot or are only roughly
             placed close by, the largest amount and the hardest-hit well say
             that they leave them out, and elsewhere say nothing of it.
  on_paper   Printed, that box lies over nothing, a question whose answer was not
             loaded is left out, and the sheets have a margin.

It serves site/ on a free local port and refuses every outside request.

Run from the top folder of the repository:
    python3 tests/ui/test_v12_thissite.py [--shots DIR] [--only NAME,NAME]
Prints PASS or FAIL per check. Exit status 0 means every check passed. Needs
Python Playwright with Chromium.
"""

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_v12_drawdown import RESULTS, Browser, check, ui_check  # noqa: E402  (the lane's browser window and its PASS or FAIL lines)
from playwright.sync_api import sync_playwright  # noqa: E402

APP = "drawdown/index.html#/site?"
VERNON = "lat=38.0191&lon=-94.2937&depth=1050&rate=1000000&days=180"
HERMANN = "lat=38.70&lon=-91.44"                       # the Missouri River valley: a river and valley walls
SUGAR_CREEK = {"lat": 39.13274, "lon": -94.43694}      # Missouri River sand, far from Hermann
RIVER = "lat=38.595&lon=-92.15"                         # the same valley at Jefferson City, between two valley walls
READY = "#big:not(:empty)"
# Runs in the page: what the store holds of the question.
ASKED = "async () => (await import('./js/store.js')).store.get().scenario"


def asked(page):
    return page.evaluate(ASKED)


def rest(page, wait=900):
    """Waits until every new value has its answer on the screen, and a moment more."""
    for _ in range(600):   # asked again and again: wait_for_function takes an async function's promise for a yes, before its answer
        if page.evaluate("async () => { const { store } = await import('./js/store.js'), s = store.get(); return !store.asked() && s.status !== 'loading'; }"):
            break
        page.wait_for_timeout(100)
    page.wait_for_timeout(wait)


def open_more(page):
    if page.get_attribute("#more-open", "aria-expanded") == "false":
        page.click("#more-open")


def type_in(page, box, text):
    """Types over what a box holds and goes on with Tab, as a visitor does."""
    page.fill(box, text)
    page.press(box, "Tab")
    rest(page)


def second(b):
    other = "&more=38.0191,-94.3120,1000000,"
    for name, view, box, said in (("Change more", "", "#more [name=o_rate]", "#more .oops"), ("Map and section", "&view=sheet", ".sheet-key [name=rate2]", ".sheet-key .oops")):
        page = b.open(APP + VERNON + other + view, READY)
        if view:
            page.wait_for_selector(box, timeout=60000)
        else:
            open_more(page)
        rest(page)
        big = page.inner_text("#big")
        type_in(page, box, "1 mgd")
        check(f"{name}: 1 mgd is the same million gallons a day", asked(page)["others"][0]["rate_gpd"] == 1000000 and page.inner_text("#big") == big, f"{asked(page)['others'][0]['rate_gpd']}, {big} ft is now {page.inner_text('#big')}")
        type_in(page, box, "700 gpm")
        note = " ".join(page.locator(said).all_inner_texts())
        check(f"{name}: 700 gpm is 1,008,000 gallons a day, and the note says so", asked(page)["others"][0]["rate_gpd"] == 1008000 and "700 gallons a minute is 1,008,000 gallons a day." in note and page.input_value(box) == "1,008,000", f"{asked(page)['others'][0]['rate_gpd']}, box {page.input_value(box)}, note {note!r}")
        if view:
            b.shot("second_sheet")
        type_in(page, box, "abc")
        note = " ".join(page.locator(said).all_inner_texts())
        check(f"{name}: abc changes nothing, is not kept in the box, and the note says so", asked(page)["others"][0]["rate_gpd"] == 1008000 and page.input_value(box) == "1,008,000" and "Not understood: abc" in note, f"box {page.input_value(box)}, note {note!r}")
        type_in(page, box, "50,000,000")
        note = " ".join(page.locator(said).all_inner_texts())
        check(f"{name}: an amount over the limit is brought to it, and the note says so", asked(page)["others"][0]["rate_gpd"] == 20000000 and "Up to 20,000,000 gallons a day" in note, f"{asked(page)['others'][0]['rate_gpd']}, note {note!r}")


def left_out(b):
    page = b.open(APP + HERMANN, READY)
    rest(page)
    check("with the river and the walls counted, nothing is said about them", page.locator("#left-out").is_hidden() if page.locator("#left-out").count() else False)
    open_more(page)
    page.click("[data-river=off]")
    rest(page)
    check("with the river left out, a line under the big number says so", page.locator("#left-out").count() and page.locator("#left-out").is_visible() and page.inner_text("#left-out") == "The river is left out.")
    b.shot("left_out")
    page.click("[data-walls=off]")
    rest(page)
    check("with the walls left out too, the line names both", page.locator("#left-out").count() and page.inner_text("#left-out") == "The river and the valley walls are left out.")
    page.evaluate("async (to) => (await import('./js/store.js')).go('site', to)", SUGAR_CREEK)
    rest(page)
    moved, here = asked(page), page.inner_text("#big")
    page = b.open(APP + "lat={lat}&lon={lon}".format(**SUGAR_CREEK), READY)
    rest(page)
    check("at another place the river and the walls count again", moved["river"] == moved["walls"] == "auto" and here == page.inner_text("#big"), f"river {moved['river']}, walls {moved['walls']}, {here} ft, a fresh visit {page.inner_text('#big')} ft")
    page = b.open(APP + HERMANN + "&river=off", READY)
    rest(page)
    check("an address that leaves the river out still does", asked(page)["river"] == "off")


def how_left_out(b):
    """"How we got this" never says the river is counted, or gives a limit of the riverbed, when the reader left it out."""
    for name, edges, gone, kept in (("nothing", "", None, "The river feeds the aquifer and the bluff blocks it, so both are added as mirror-image wells."),
                                    ("the river", "&river=off", "The river is left out.", "The valley walls block the aquifer, so they are added as mirror-image wells."),
                                    ("the walls", "&walls=off", "The valley walls are left out.", "The river feeds the aquifer, so it is added as a mirror-image well."),
                                    ("both", "&river=off&walls=off", "The river and the valley walls are left out.", "This well is in the sand and gravel of a big river.")):
        page = b.open(APP + HERMANN + edges, READY)
        rest(page)
        page.get_by_role("button", name="How we got this").first.click()
        said = " ".join(page.inner_text("dialog[open]").split())
        river = "river" not in edges
        check(f"Hermann with {name} left out: How we got this says what is counted and what is not",
              kept in said and (gone is None or gone in said) and ("How open the riverbed is has not been measured here" in said) == river
              and ("both are added" in said) == (not edges), said[:900])
        b.shot(f"how_{name.split()[-1]}")


def back(b):
    page = b.open(APP + VERNON, READY)
    rest(page)
    open_more(page)
    type_in(page, "#more [name=where]", "38.9517, -92.3341")
    there = asked(page)
    page.go_back()
    page.wait_for_timeout(500)
    here = "#/site" in page.url
    if here:
        rest(page)
    check("Back from a place typed under Change more returns to the place before", there["lat"] == 38.9517 and here and asked(page)["lat"] == 38.0191, f"went to {there['lat']}, Back gives {page.url[-60:]}")
    page = b.open(APP + "lat=40.9&lon=-94.3", "#stuck button")
    rest(page)
    page.click("#stuck button:has-text('Go to the nearest spot in Missouri')")
    rest(page)
    there = asked(page)
    page.go_back()
    page.wait_for_timeout(500)
    here = "#/site" in page.url
    if here:
        rest(page)
    check("Back from the nearest spot in Missouri returns to the spot before", there["lat"] < 40.7 and here and asked(page)["lat"] == 40.9, f"went to {there['lat']}, Back gives {page.url[-60:]}")


def plain(b):
    page = b.open(APP + VERNON, READY)
    open_more(page)
    for box, typed in (("where", "<b>north of town</b>"), ("casing_ft", "<img src=x>")):
        type_in(page, f"#more [name={box}]", typed)
        notes = " ".join(page.locator("#more .oops").all_inner_texts())
        check(f"{typed} typed as the {box} is shown back as typed", typed in notes and page.locator("#more .oops *").count() == 0, notes)


def held(b):
    page = b.open(APP + VERNON.replace("1050", "500"), ".depth-grip")
    rest(page)
    page.focus(".depth-grip")
    for _ in range(10):
        page.keyboard.press("ArrowDown")
    rest(page)
    check("ten quick presses of the down arrow on the depth handle add 100 ft", asked(page)["depth_ft"] == 600, f"500 ft became {asked(page)['depth_ft']}")
    # Down and back again before any answer is in, as a fast hand does.
    page.evaluate("""() => { const bit = document.querySelector('.depth-grip'); bit.setPointerCapture = () => {};
      for (const [kind, y] of [['pointerdown', 300], ['pointermove', 340], ['pointermove', 300], ['pointerup', 300]]) bit.dispatchEvent(new PointerEvent(kind, { clientY: y, bubbles: true })); }""")
    rest(page)
    check("a drag that ends where it began leaves the depth as it was", asked(page)["depth_ft"] == 600, f"600 ft became {asked(page)['depth_ft']}")


def spoken(b):
    page = b.open(APP + VERNON, READY)
    rest(page)
    big = page.inner_text("#big")
    for view, drawing in (("cut", "svg.block"), ("front", "svg.block"), ("above", "#above svg"), ("3d", ".m3-view")):
        page.click(f"[data-view='{view}']")
        rest(page, 3000 if view == "3d" else 600)
        label = page.get_attribute(drawing, "aria-label")
        check(f"the label of the drawing {view} holds the number on the screen, {big}", f" {big} f" in label, label)
    b.shot("spoken_3d")
    page.wait_for_timeout(1500)
    page.evaluate("() => { window.said = 0; new MutationObserver((list) => { window.said += list.length; }).observe(document.querySelector('#speak'), { childList: true, characterData: true, subtree: true }); }")
    notes, same = [], []
    for _ in range(5):
        page.click("#model [data-act=next]")
        page.wait_for_timeout(1300)
        notes.append(page.inner_text("#model .hovertip"))
        same.append(page.evaluate("""async () => { const { store } = await import('./js/store.js'), { wellNote } = await import('./js/site/plan.js'), { result, selected } = store.get(), p = document.createElement('p');
          p.innerHTML = wellNote(result.neighbors.find((n) => n.id === selected), result); return p.textContent; }"""))
    check("3D: each press of Next well says something new", len(set(notes)) == 5 and notes[0].startswith("Well 1 of ") and notes[4].startswith("Well 5 of "), " | ".join(notes))
    check("3D: a well has the words of the other views, its kind, distance and recorded depth", all(w in n for w, n in zip(same, notes)), f"{notes[2]} | {same[2]}")
    check("3D: the answer is not read again after each of them", page.evaluate("window.said") == 0, f"written {page.evaluate('window.said')} times")


def gray(b):
    page = b.open(APP + "lat=38.9517&lon=-92.3341", READY)
    rest(page)
    big = page.inner_text("#big")
    open_more(page)
    boxes = ("T_override", "S_override", "leakance_override")
    ours = [page.get_attribute(f"#more [name={n}]", "placeholder") for n in boxes]
    check("Columbia: the gray numbers are said to be the county workbook's", "the DNR county workbook's, which the big number uses" in page.inner_text("#more"), page.inner_text("#more")[-200:])
    b.shot("gray")
    for name, number in zip(boxes, ours):
        type_in(page, f"#more [name={name}]", number)
    check("Columbia: typed as they stand, the gray numbers leave the big number as it is", page.inner_text("#big") == big, f"{ours}: {big} ft became {page.inner_text('#big')}")
    page = b.open(APP + "lat=37.1&lon=-89.6&depth=69", READY)          # Scott County river sand: no county row
    rest(page)
    open_more(page)
    used = page.evaluate("async () => { const { store } = await import('./js/store.js'), { value } = await import('./js/lib/format.js'); return value(store.get().result.values.T.p50); }")
    check("Scott County, no county row: the gray T is the one the big number uses", page.get_attribute("#more [name=T_override]", "placeholder") == used and "Gray numbers are ours." in page.inner_text("#more"), f"{page.get_attribute('#more [name=T_override]', 'placeholder')}, used {used}")


def sourced(b):
    page = b.open(APP + VERNON, READY)
    rest(page)
    notes = page.text_content("#cautions").replace("\u00a0", " ")
    check("Vernon County: the fault's two drops are said to be the statewide map's", "By the statewide map, if it holds water back, the drop 1 mile along it is about 13 feet instead of 6.9." in notes, notes)
    page.click("#how-open")
    page.wait_for_selector("#how[open]")
    words = page.inner_text("#how")
    used = page.evaluate("async () => { const { store } = await import('./js/store.js'), { value } = await import('./js/lib/format.js'); return value(store.get().result.mgs_method.central.T); }")
    check("How we got this gives the T behind the big number, and says whose values the table holds", f"water moves at {used} ft² a day" in words and "The table gives the statewide map's values, which the second answer uses." in words, used)
    check("and its other parts that follow the statewide map say so", "The statewide map's drops at a distance use the first line" in words and "Drop at 1 mile by the statewide map when one value alone" in words)
    page.evaluate("() => [...document.querySelectorAll('#how h3')].find((h) => h.textContent === 'The rock values').scrollIntoView()")
    b.shot("sourced")
    page = b.open(APP + "lat=37.1&lon=-89.6&depth=69", READY)
    page.click("#how-open")
    page.wait_for_selector("#how[open]")
    words = page.inner_text("#how")
    check("Scott County, no county row: the table is the answer's own", "Drops at a distance use the first line" in words and "second answer" not in words)


def one_way(b):
    for name, address, line in (("Vernon County", VERNON, None), ("with a second well", VERNON + "&more=38.0191,-94.3120,1000000,", "east of the well"), ("beside the Missouri River", RIVER, "along the valley")):
        page = b.open(APP + address + "&view=above", READY)
        rest(page)
        head, cap, label = page.inner_text("#above th >> nth=0"), page.inner_text("#cap"), page.get_attribute("#above svg", "aria-label")
        check(f"{name}: the table says {'only Drop at' if not line else 'along which line its drops are'}", head == (f"Drop {line} at" if line else "Drop at") and f" {head} " in label, f"{head}, {label}")
        check(f"{name}: and so does the caption", ("In other directions the drop differs." in cap) == bool(line) and (not line or f"are the drop {line} at each distance" in cap), cap)
        b.shot(f"one_way_{'valley' if line == 'along the valley' else 'second' if line else 'round'}")


def in_view(b):
    place = """() => { const box = (q) => { const r = document.querySelector(q).getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; }; return { model: box('.m3-view'), tools: box('.m3-tools'), tall: innerHeight, scrolled: scrollY }; }"""
    for wide, tall in ((1279, 800), (1152, 720), (1024, 640), (640, 400)):
        b.page.set_viewport_size({"width": wide, "height": tall})
        page = b.open(APP + VERNON, READY)
        rest(page)
        page.click("[data-view='3d']")
        page.wait_for_selector("#model canvas", timeout=60000)
        rest(page, 3000)
        at = page.evaluate(place)
        check(f"{wide} x {tall}: after a press of 3D the model and its buttons are in the window", at["model"][0] >= 0 and at["tools"][1] <= at["tall"], str(at))
        b.shot(f"in_view_{wide}")
    b.page.set_viewport_size({"width": 1280, "height": 800})
    page = b.open(APP + VERNON, READY)
    rest(page)
    for view in ("3d", "above", "front", "cut"):
        page.click(f"[data-view='{view}']")
        rest(page, 700)
    check("1280 x 800: the drawing is whole beside the answer, and the page stays where it is", page.evaluate("scrollY") == 0)


# Runs in the page: the words of a drawing that run over its frame, and pairs of them that lie on each other. Boxes are in pixels of the window.
CROWDED = r"""
([words, frame]) => {
  const box = (e) => e.getBoundingClientRect(), f = box(document.querySelector(frame)), all = [...document.querySelectorAll(words)].filter((e) => e.textContent.trim() && box(e).width);
  const over = all.filter((e) => box(e).left < f.left - 1 || box(e).right > f.right + 1).map((e) => e.textContent), on = [];
  all.forEach((a, i) => all.slice(i + 1).forEach((c) => { const p = box(a), q = box(c); if (p.left < q.right - 2 && q.left < p.right - 2 && p.top < q.bottom - 4 && q.top < p.bottom - 4) on.push(`${a.textContent} on ${c.textContent}`); }));
  return { looked: all.length, over, on };
}
"""


def clear(b):
    b.page.set_viewport_size({"width": 1440, "height": 900})
    page = b.open(APP + VERNON + "&view=above", READY)
    rest(page)
    got = page.evaluate(CROWDED, ["#above .mp-t, #above .mp-c", "#above svg > rect"])
    check("From above: every town and ring label stands inside the frame, Schell City too", got["looked"] >= 5 and not got["over"] and "Schell City" in page.text_content("#above svg"), str(got))
    page = b.open(APP + RIVER, READY)
    rest(page)
    got = page.evaluate(CROWDED, [".block .g-words .bk-s, .block .g-words .bk-l", "svg.block"])
    check("the cutaway beside a river: no words lie on the name of a valley wall", not [q for q in got["on"] if "valley wall" in q] and "valley wall" in page.text_content(".block .g-words"), str(got))
    page = b.open(APP + "lat=38.38883&lon=-91.72553&rate=1000000&days=180&depth=915", READY)
    rest(page)
    check("the cutaway: the rock of the right face is cut off at the edge of the block", page.evaluate("() => { const beds = [...document.querySelectorAll('.g-ground path[fill*=\"s-\"]')]; return beds.length > 2 && beds.every((e) => e.closest('g[clip-path*=side]')); }"))
    page = b.open(APP + VERNON + "&limit=5", READY)
    rest(page)
    at = page.evaluate("() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('#most')); const s = document.querySelector('#limit .dial').getBoundingClientRect(), i = document.querySelector('#limit input[type=range]')?.getBoundingClientRect() ?? s; return [Math.max(s.bottom, i.bottom), r.getBoundingClientRect().top]; }")
    b.shot("clear_limit")
    check("the slider of the limit stands clear of the amount under it", at[0] <= at[1] + 3, f"the slider ends at {at[0]}, the words start at {at[1]}")
    for wide, tall in ((1280, 800), (1366, 768), (1440, 900), (1920, 1080)):
        b.page.set_viewport_size({"width": wide, "height": tall})
        page = b.open(APP + VERNON + "&view=sheet", ".sheet-answer b")
        rest(page, 2500)
        at = page.evaluate("""() => { const box = (e) => e.getBoundingClientRect(), label = [...document.querySelectorAll('.sheet-ink text')].find((t) => t.textContent.startsWith('Hardest hit')), x = box(document.querySelector('.sheet-probe')), rect = label.previousElementSibling.previousElementSibling;
          const north = box([...document.querySelectorAll('.sheet-ink text')].find((t) => t.textContent === 'N')), said = box(document.querySelector('.sheet-answer'));
          return { north: north.right <= said.left || north.left >= said.right || north.top >= said.bottom, box: said.right, map: box(document.querySelector('.sheet-map')).right, line: x.left + x.width / 2, label: [box(rect).left, box(rect).right] }; }""")
        b.shot(f"clear_sheet_{wide}")
        check(f"Map and section at {wide}: the answer box stays on the map, clear of the letter for north", at["box"] <= at["map"] + 1 and at["north"], str(at))
        check(f"Map and section at {wide}: the reading line does not run through the hardest-hit label", not at["label"][0] < at["line"] < at["label"][1], str(at))
    b.page.set_viewport_size({"width": 390, "height": 844})
    page = b.open(APP + "lat=37.35&lon=-89.65", READY)
    rest(page)
    got = page.evaluate(CROWDED, [".block .g-words .bk-l", "svg.block"])
    check("the cutaway on a phone: the well's name stays in the drawing", got["looked"] and not got["over"], str(got))


def on_paper(b):
    page = b.open(APP + VERNON, READY)
    rest(page)
    page.emulate_media(media="print")
    page.set_viewport_size({"width": 720, "height": 960})          # a letter sheet without its margins
    page.wait_for_timeout(600)
    at = page.evaluate("""() => { const box = (q) => document.querySelector(q).getBoundingClientRect(), a = box('#limit'), d = box('svg.block');
      return { over: a.bottom > d.top + 1 && a.top < d.bottom && a.right > d.left && a.left < d.right, buttons: document.querySelector('#use-most').checkVisibility(), waiting: [...document.querySelectorAll('.coming')].filter((e) => e.checkVisibility()).length,
        margin: [...document.styleSheets].filter((s) => s.media.mediaText !== 'not all').flatMap((s) => [...s.cssRules]).filter((r) => r instanceof CSSPageRule).map((r) => r.style.margin) }; }""")
    check("on paper the box of the largest amount stands clear of the drawing, without its buttons", not at["over"] and not at["buttons"], str(at))
    check("on paper no question says only that it is loading", at["waiting"] == 0, str(at))
    check("on paper the sheets have a margin", at["margin"] == ["0.5in"], str(at["margin"]))
    page.emulate_media(media="screen")
    page.goto(b.base + "drawdown/index.html#/report?" + VERNON)
    page.wait_for_selector(".sheet, .paper", timeout=90000)
    page.wait_for_timeout(1000)
    margins = page.evaluate("() => [...document.styleSheets].filter((s) => s.media.mediaText !== 'not all').flatMap((s) => [...s.cssRules]).filter((r) => r instanceof CSSPageRule).map((r) => r.style.margin)")
    check("the report keeps its own paper, without that margin", "0.5in" not in margins, str(margins))


def compared(page):
    """Each row of Pin to compare: its name, and its Pinned and Now words."""
    rest(page)
    return {r[0]: r[1:] for r in page.evaluate("() => [...document.querySelectorAll('#pinned tbody tr')].map((tr) => [...tr.cells].map((c) => c.textContent.trim()))")}


def differs(b):
    rare = {"Second well", "Left out", "Cased to", "Bedrock at"}
    page = b.open(APP + VERNON, READY)
    page.click("#pin")
    check("pinned with nothing changed: no row for the parts most people leave alone", not rare & set(compared(page)), compared(page))
    open_more(page)
    page.click("#more [data-add]")
    got = compared(page)
    check("a second well added: its row says none, then how much, how far and which way", got.get("Second well") == ["none", "1,000,000 gallons a day, 1 mile west"] and rare & set(got) == {"Second well"}, got)
    b.shot("differs_second")
    page.select_option("#more [name=o_dir]", "north")
    page.click("#pin")
    page.click("#pin")
    page.select_option("#more [name=o_dir]", "east")
    got = compared(page)
    check("a second well moved to the other side: the row gives both places", got.get("Second well") == ["1,000,000 gallons a day, 1 mile north", "1,000,000 gallons a day, 1 mile east"], got)
    page = b.open(APP + VERNON, READY)
    page.click("#pin")
    open_more(page)
    type_in(page, "#more [name=casing_ft]", "500")
    got = compared(page)
    check("the casing typed: its row gives both depths", len(set(got.get("Cased to", []))) == 2 and got["Cased to"][1] == "500 ft" and rare & set(got) == {"Cased to"}, got)
    page = b.open(APP + HERMANN, READY)
    page.click("#pin")
    open_more(page)
    page.click("[data-river=off]")
    got = compared(page)
    check("the river left out: its row says nothing, then the river", got.get("Left out") == ["nothing", "the river"] and rare & set(got) == {"Left out"}, got)
    b.shot("differs_river")
    page.click("[data-walls=off]")
    got = compared(page)
    check("the walls left out too: the row names both", got.get("Left out") == ["nothing", "the river and the valley walls"], got)


def not_counted(b):
    page = b.open(APP + "lat=38.5767&lon=-92.1735", READY)   # Jefferson City: 20 wells filed at one rough spot close by
    rest(page)
    left = page.evaluate("async () => (await import('./js/store.js')).store.get().result.solve.left_out.length")
    for when in ("as it opens", "after Use this amount"):
        amount, hit = page.inner_text("#most-more"), page.inner_text("#closest")
        check(f"Jefferson City, {when}: under the largest amount it says {left} wells are not counted", left > 1 and f"{left} wells with a rough location or at this very spot are not counted." in amount, amount)
        check(f"Jefferson City, {when}: after the hardest-hit well it says they are not used for it", hit.endswith(f"{left} wells with a rough location or at this very spot are not used for the hardest hit."), hit)
        b.shot("not_counted_" + when.split()[0])
        page.click("#use-most") if page.is_visible("#use-most") else None
        rest(page)
    page = b.open(APP + VERNON, READY)
    rest(page)
    said = page.inner_text("#most-more") + page.inner_text("#closest")
    check("Vernon County, where every well counts: nothing is said of it", "rough location" not in said, said)


PARTS = {f.__name__: f for f in (second, left_out, how_left_out, back, plain, held, spoken, gray, sourced, one_way, in_view, clear, differs, not_counted, on_paper)}


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--shots", type=Path, help="save screenshots in this folder")
    parser.add_argument("--only", help="run only these parts, such as second,back")
    args = parser.parse_args()
    if args.shots:
        args.shots.mkdir(parents=True, exist_ok=True)
    wanted = args.only.split(",") if args.only else list(PARTS)
    server = ui_check.serve()
    with sync_playwright() as playwright:
        for name in wanted:
            b = Browser(playwright, f"http://127.0.0.1:{server.server_address[1]}/", args.shots)
            try:
                PARTS[name](b)
            except Exception as error:  # noqa: BLE001  (one part that stops must not hide the others)
                check(f"{name}: ran to its end", False, f"{type(error).__name__}: {str(error)[:300]}")
            check(f"{name}: no browser error, no missing file and no request to another website", not b.errors, "; ".join(b.errors[:3]))
            b.browser.close()
    server.shutdown()
    failed = [name for name, ok in RESULTS if not ok]
    print(f"\n{len(RESULTS) - len(failed)} of {len(RESULTS)} checks passed.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
