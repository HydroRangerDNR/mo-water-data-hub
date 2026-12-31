#!/usr/bin/env python3
"""Browser test of the first-visit agreement box (site/js/agreement.js).

Run from the repository top:

    python3 tests/ui/test_agreement.py [--shots DIR]

It serves site/ from a small local web server on a free port and opens each
of the four pages that carry the box (index.html, report.html,
drawdown/index.html, packet/packet.html) in Chromium (Playwright). For each
page it checks that:

  - the box shows on a first visit, as a modal dialog labelled by its
    heading, with focus inside and the page behind out of reach;
  - Tab and Shift+Tab keep focus inside the box;
  - Escape (and a click outside) leaves it open;
  - "I agree" (a button with exactly that name) stores the version key
    localStorage["wdh-agreement"] = HubDraft.AGREEMENT_VERSION and closes it;
  - a reload shows no box;
  - focus returns to where it was after "I agree", using the keyboard only;
  - an old version value in storage brings the box back;
  - with localStorage blocked, the box shows on each visit and still closes;
  - in a browser without <dialog>.showModal, the box still keeps the page
    behind inert (also parts added while it is open) and gives it back;
  - the page's HTML has the <noscript> notice (class agree-noscript, the
    words of HubDraft.SITE), and with JavaScript off it is shown and legible;
  - the box is legible at 1440x900, 1280x800 and on a phone: inside the
    window, text 11 px or more, contrast 4.5:1 or better, nothing clipped;
  - no request leaves the site (and the box's files make no network call).

Prints PASS or FAIL per check and exits with 1 when any check fails.
Owner: survey-packet (task-20261230-012).
"""

import argparse
import functools
import http.server
import re
import socketserver
import sys
import threading
from html.parser import HTMLParser
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
SITE = ROOT / "site"
PAGES = ["index.html", "report.html", "drawdown/index.html", "packet/packet.html"]
KEY = "wdh-agreement"
BUTTON = "I agree"
OLD_VERSION = "2000-01-01.0"
# The files the box depends on. A failed load of any of them is a failure.
BOX_FILES = ("js/agreement.js", "css/agreement.css", "js/draft.js", "fonts/archivo-latin.woff2")
SIZES = {
    "1440x900": {"viewport": {"width": 1440, "height": 900}},
    "1280x800": {"viewport": {"width": 1280, "height": 800}},
    "phone 390x844": {"viewport": {"width": 390, "height": 844}, "is_mobile": True, "has_touch": True, "device_scale_factor": 2},
}
MIN_PX = 11
MIN_CONTRAST = 4.5

# ---- In-page helpers (JavaScript run by Playwright) ----------------------

# The state of the box: open, modal, labelled, where focus is.
STATE = r"""
() => {
  const box = document.querySelector("dialog.agree-dialog");
  const active = document.activeElement;
  const labelId = box && box.getAttribute("aria-labelledby");
  const label = labelId ? document.getElementById(labelId) : null;
  let modal = false;
  if (box) {
    try { modal = box.matches(":modal"); } catch (e) { modal = false; }
    // Without showModal, every other part of the page must be inert.
    if (!modal) modal = [...document.body.children].every((part) => part === box || part.inert);
  }
  let stored = null, storage = "ok";
  try { stored = window.localStorage.getItem("wdh-agreement"); } catch (e) { storage = "blocked"; }
  return {
    present: Boolean(box),
    count: document.querySelectorAll("dialog.agree-dialog").length,
    open: Boolean(box && box.open),
    modal,
    role: box ? box.getAttribute("role") || "dialog" : null,
    ariaModal: box ? box.getAttribute("aria-modal") : null,
    labelTag: label ? label.tagName.toLowerCase() : null,
    labelText: label ? label.textContent.trim() : null,
    labelInside: Boolean(box && label && box.contains(label)),
    focusInside: Boolean(box && active && box.contains(active)),
    focusOn: active ? (active.tagName.toLowerCase() + (active.className && typeof active.className === "string" ? "." + active.className.trim().split(/\s+/)[0] : "")) : null,
    focusTarget: Boolean(active && active.dataset && active.dataset.agreeTest === "target"),
    focusConnected: Boolean(active && active.isConnected),
    version: window.HubDraft ? window.HubDraft.AGREEMENT_VERSION : null,
    site: window.HubDraft ? window.HubDraft.SITE : null,
    hubAgreement: Boolean(window.HubAgreement),
    stored,
    storage,
  };
}
"""

# Tries to put focus on a control behind the box; reports where focus ended.
FOCUS_BEHIND = r"""
() => {
  const box = document.querySelector("dialog.agree-dialog");
  if (!box) return { tried: "nothing (no box)", stayedInside: false };
  let target = [...document.querySelectorAll("a[href], button, input, select, textarea, [tabindex]")]
    .find((el) => !box.contains(el));
  if (!target) {
    // A page with no control of its own (the packet stub): add one for the test.
    target = document.createElement("button");
    target.textContent = "Behind the box";
    document.body.prepend(target);
  }
  target.focus();
  return { tried: target.tagName.toLowerCase(), stayedInside: box.contains(document.activeElement) };
}
"""

# Adds a button to the page, focuses it and opens the box again on request.
PREPARE_FOCUS_RETURN = r"""
() => {
  const target = document.createElement("button");
  target.type = "button";
  target.textContent = "Test target";
  target.dataset.agreeTest = "target";
  document.body.prepend(target);
  target.focus();
  const focused = document.activeElement === target;
  window.HubAgreement.show();
  return focused;
}
"""

# Measured legibility of the box (or the noscript notice): inside the
# window, text size, contrast against the real background, clipping.
MEASURE = r"""
({ selector, minPx, minContrast }) => {
  const root = document.querySelector(selector);
  if (!root) return ["not found: " + selector];
  const problems = [];
  const parse = (value) => {
    const m = /rgba?\(([^)]+)\)/.exec(value || "");
    if (!m) return null;
    const p = m[1].split(/[\s,\/]+/).filter(Boolean).map(Number);
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const over = (top, bottom) => ({
    r: top.r * top.a + bottom.r * (1 - top.a),
    g: top.g * top.a + bottom.g * (1 - top.a),
    b: top.b * top.a + bottom.b * (1 - top.a), a: 1,
  });
  // The color behind an element: its own and its ancestors' backgrounds,
  // laid over white paper from the outside in.
  const background = (el) => {
    const chain = [];
    for (let node = el; node && node.nodeType === 1; node = node.parentElement) chain.push(node);
    let color = { r: 255, g: 255, b: 255, a: 1 };
    for (const node of chain.reverse()) {
      const c = parse(getComputedStyle(node).backgroundColor);
      if (c && c.a > 0) color = over(c, color);
    }
    return color;
  };
  const luminance = (c) => {
    const ch = [c.r, c.g, c.b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  };
  const ratio = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

  const box = root.getBoundingClientRect();
  const vw = document.documentElement.clientWidth, vh = window.innerHeight;
  if (box.width <= 0 || box.height <= 0) problems.push("not shown (zero size)");
  if (box.left < -0.5 || box.right > vw + 0.5) problems.push(`sideways outside the window: ${Math.round(box.left)} to ${Math.round(box.right)} in ${vw}`);
  if (box.top < -0.5 || box.bottom > vh + 0.5) problems.push(`up or down outside the window: ${Math.round(box.top)} to ${Math.round(box.bottom)} in ${vh}`);
  if (root.scrollWidth > root.clientWidth + 1) problems.push("scrolls sideways inside");

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let texts = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent.trim();
    const el = node.parentElement;
    if (!text || !el) continue;
    texts += 1;
    const s = getComputedStyle(el);
    const size = parseFloat(s.fontSize);
    if (size + 0.01 < minPx) problems.push(`text ${size}px under ${minPx}px: "${text.slice(0, 30)}"`);
    const fg = parse(s.color);
    if (fg) {
      const bg = background(el);
      const r = ratio(fg.a < 1 ? over(fg, bg) : fg, bg);
      if (r + 0.005 < minContrast) problems.push(`contrast ${r.toFixed(2)}:1 under ${minContrast}:1: "${text.slice(0, 30)}"`);
    }
    if (el.scrollWidth > el.clientWidth + 1 && /hidden|clip/.test(s.overflowX)) problems.push(`clipped: "${text.slice(0, 30)}"`);
    const r = el.getBoundingClientRect();
    if (r.right > box.right + 0.5 || r.left < box.left - 0.5) problems.push(`text out of the box: "${text.slice(0, 30)}"`);
  }
  if (!texts) problems.push("no text");
  // The one control must be fully on screen and reachable at this size.
  const button = root.querySelector("button");
  if (button) {
    const b = button.getBoundingClientRect();
    if (b.top < 0 || b.bottom > vh || b.left < 0 || b.right > vw) problems.push("the button is not fully in the window");
    if (b.height < 24) problems.push(`the button is only ${Math.round(b.height)} px tall`);
  }
  return problems;
}
"""

# ---- Local web server ---------------------------------------------------


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def serve():
    """Serve site/ on a free local port, in a background thread."""
    handler = functools.partial(QuietHandler, directory=str(SITE))
    server = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


# ---- Reporting ----------------------------------------------------------


class Report:
    def __init__(self):
        self.failed = 0
        self.passed = 0

    def check(self, page, name, ok, detail=""):
        if ok:
            self.passed += 1
            print(f"PASS {page}: {name}")
        else:
            self.failed += 1
            print(f"FAIL {page}: {name}" + (f" ({detail})" if detail else ""))
        return ok


# ---- The pieces of the test ---------------------------------------------


class Watch:
    """Watches one browser context: requests leaving the site, failed loads
    of the box's own files, and script errors raised by the box's files."""

    def __init__(self, context, base):
        self.base = base
        self.outside = []
        self.bad_files = []
        self.errors = []
        context.on("request", self.on_request)
        context.on("response", self.on_response)
        # Nothing may leave the site; stop it before it reaches the network.
        context.route("**/*", self.route)

    def on_request(self, request):
        if not request.url.startswith((self.base, "data:", "blob:")):
            self.outside.append(request.url)

    def on_response(self, response):
        if response.status >= 400 and response.url.split("?")[0].endswith(BOX_FILES):
            self.bad_files.append(f"HTTP {response.status} {response.url}")

    def route(self, route):
        if route.request.url.startswith(self.base):
            route.continue_()
        else:
            route.abort()

    def watch_page(self, page):
        page.on("pageerror", self.on_error)
        return page

    def on_error(self, error):
        where = f"{error.message}\n{error.stack or ''}"
        if "agreement.js" in where or "draft.js" in where:
            self.errors.append(error.message)


def new_context(browser, base, watches, **options):
    context = browser.new_context(service_workers="block", **options)
    # A broken box should fail a check quickly, not hang on a missing button.
    context.set_default_timeout(8000)
    watches.append(Watch(context, base))
    return context, watches[-1]


def state(page):
    return page.evaluate(STATE)


def wait_for_box(page, timeout=8000):
    try:
        page.locator("dialog.agree-dialog").wait_for(state="visible", timeout=timeout)
        return True
    except Exception:
        return False


def no_box_after_load(page):
    """True when, once the page has parsed, no box is showing. The box is
    made while the page loads, so a short wait after that is enough."""
    page.wait_for_timeout(400)
    s = state(page)
    return not s["present"], s


def check_flow(browser, base, path, report, watches):
    """The whole first-visit story for one page, at 1440x900."""
    context, watch = new_context(browser, base, watches, **SIZES["1440x900"])
    page = watch.watch_page(context.new_page())
    page.goto(base + path, wait_until="domcontentloaded")

    shown = wait_for_box(page)
    s = state(page)
    report.check(path, "the box shows on a first visit", shown and s["open"], str(s))
    if not shown:
        context.close()
        return None
    report.check(path, "it is a modal dialog with aria-modal", s["role"] == "dialog" and s["ariaModal"] == "true" and s["modal"], str(s))
    report.check(path, "it is labelled by its heading", bool(s["labelText"]) and s["labelInside"] and re.fullmatch(r"h[1-6]", s["labelTag"] or "") is not None, str(s))
    named = page.get_by_role("dialog", name=s["labelText"] or "?", exact=True).count()
    report.check(path, "its accessible name is the heading", named == 1, f"{named} dialogs named {s['labelText']!r}")
    report.check(path, "focus is inside the box", s["focusInside"], f"focus on {s['focusOn']}")
    buttons = page.get_by_role("button", name=BUTTON, exact=True).count()
    report.check(path, f'one button named exactly "{BUTTON}"', buttons == 1, f"{buttons} found")
    report.check(path, "nothing is stored before agreeing", s["stored"] is None, f"stored {s['stored']!r}")

    # Tab and Shift+Tab never leave the box.
    places = []
    for key in ["Tab"] * 4 + ["Shift+Tab"] * 4:
        page.keyboard.press(key)
        places.append(state(page)["focusInside"])
    report.check(path, "Tab and Shift+Tab cycle inside the box", all(places), str(places))

    # Escape, pressed more than once, and a click outside leave it open.
    for _ in range(3):
        page.keyboard.press("Escape")
        page.wait_for_timeout(120)
    s = state(page)
    report.check(path, "Escape leaves it open", s["open"] and s["present"] and page.locator("dialog.agree-dialog").is_visible() and s["focusInside"], str(s))
    page.mouse.click(4, 4)
    page.wait_for_timeout(120)
    s = state(page)
    report.check(path, "a click outside leaves it open", s["open"] and s["present"], str(s))

    # The page behind is out of reach.
    behind = page.evaluate(FOCUS_BEHIND)
    report.check(path, "the page behind cannot take focus", behind["stayedInside"], f"tried a {behind['tried']}")

    # "I agree" stores the version and closes the box.
    version = s["version"]
    site_words = s["site"]
    page.get_by_role("button", name=BUTTON, exact=True).click()
    page.wait_for_timeout(150)
    s = state(page)
    report.check(path, "HubDraft.AGREEMENT_VERSION is set", bool(version), f"version {version!r}")
    report.check(path, f'"{BUTTON}" stores {KEY} = the version', s["stored"] == version, f"stored {s['stored']!r}, version {version!r}")
    report.check(path, f'"{BUTTON}" closes the box', not s["present"], str(s))
    report.check(path, "focus is not left on a removed element", s["focusConnected"] or s["focusOn"] is None, f"focus on {s['focusOn']}")

    # A reload shows no box.
    page.reload(wait_until="domcontentloaded")
    gone, s = no_box_after_load(page)
    report.check(path, "a reload shows no box", gone, str(s))

    # Focus returns to where it was, keyboard only (Enter on "I agree").
    focused = page.evaluate(PREPARE_FOCUS_RETURN)
    s = state(page)
    ok = focused and s["present"] and s["focusInside"]
    if ok:
        page.keyboard.press("Enter")
        page.wait_for_timeout(150)
        s = state(page)
        ok = not s["present"] and s["focusTarget"]
    report.check(path, "after agreeing, focus returns to where it was (keyboard only)", ok, str(s))

    # An old version in storage brings the box back.
    page.evaluate("([key, old]) => window.localStorage.setItem(key, old)", [KEY, OLD_VERSION])
    page.reload(wait_until="domcontentloaded")
    back = wait_for_box(page)
    s = state(page)
    report.check(path, "an old version value brings the box back", back and s["focusInside"], str(s))
    page.get_by_role("button", name=BUTTON, exact=True).click()
    page.wait_for_timeout(150)
    report.check(path, "agreeing again stores the new version", state(page)["stored"] == version)
    context.close()
    return site_words


# Makes localStorage throw, as some private modes and locked-down browsers do.
BLOCK_STORAGE = r"""
Object.defineProperty(window, "localStorage", {
  configurable: true,
  get() { throw new DOMException("localStorage is blocked for this test", "SecurityError"); },
});
"""


def check_blocked_storage(browser, base, path, report, watches):
    """Without localStorage the box shows on each visit and still closes."""
    context, watch = new_context(browser, base, watches, **SIZES["1280x800"])
    context.add_init_script(BLOCK_STORAGE)
    page = watch.watch_page(context.new_page())
    page.goto(base + path, wait_until="domcontentloaded")
    shown = wait_for_box(page)
    s = state(page)
    report.check(path, "blocked storage: the test really blocks it", s["storage"] == "blocked", str(s))
    report.check(path, "blocked storage: the box shows", shown and s["focusInside"], str(s))
    if shown:
        page.get_by_role("button", name=BUTTON, exact=True).click()
        page.wait_for_timeout(150)
        report.check(path, f'blocked storage: "{BUTTON}" still closes it', not state(page)["present"])
    page.reload(wait_until="domcontentloaded")
    report.check(path, "blocked storage: it shows again on the next visit", wait_for_box(page))
    context.close()


# Takes showModal away, as in browsers that do not have it.
NO_SHOW_MODAL = r"""
if (window.HTMLDialogElement) delete HTMLDialogElement.prototype.showModal;
"""

# Adds a part to the page while the box is open; it must be inert too.
ADD_PART = r"""
() => {
  const part = document.createElement("div");
  part.id = "agree-test-late";
  part.textContent = "Added while the box was open";
  document.body.appendChild(part);
  return new Promise((done) => setTimeout(() => done(part.inert === true), 50));
}
"""

INERT_LEFT = r"""
() => [...document.body.children].filter((el) => el.inert).map((el) => el.tagName.toLowerCase() + (el.id ? "#" + el.id : ""))
"""


def check_plain_dialog(browser, base, path, report, watches):
    """Without showModal, the box opens in place, the page behind is made
    inert by hand (including parts added later), and agreeing undoes it."""
    context, watch = new_context(browser, base, watches, **SIZES["1280x800"])
    context.add_init_script(NO_SHOW_MODAL)
    page = watch.watch_page(context.new_page())
    page.goto(base + path, wait_until="domcontentloaded")
    shown = wait_for_box(page)
    s = state(page)
    report.check(path, "without showModal: the box shows, focus inside", shown and s["focusInside"], str(s))
    if not shown:
        context.close()
        return
    late = page.evaluate(ADD_PART)
    s = state(page)
    report.check(path, "without showModal: the page behind is inert, also parts added later", s["modal"] and late, f"modal {s['modal']}, late part inert {late}")
    for key in ["Tab", "Tab", "Shift+Tab", "Escape", "Escape"]:
        page.keyboard.press(key)
    page.wait_for_timeout(120)
    s = state(page)
    report.check(path, "without showModal: Tab stays inside and Escape leaves it open", s["present"] and s["focusInside"], str(s))
    page.get_by_role("button", name=BUTTON, exact=True).click()
    page.wait_for_timeout(150)
    left = page.evaluate(INERT_LEFT)
    report.check(path, "without showModal: agreeing closes it and gives the page back", not state(page)["present"] and not left, f"still inert: {left[:5]}")
    context.close()


def check_sizes(browser, base, path, report, watches, shots):
    """The box is legible and fits at the target sizes and on a phone."""
    for size, options in SIZES.items():
        context, watch = new_context(browser, base, watches, **options)
        page = watch.watch_page(context.new_page())
        page.goto(base + path, wait_until="domcontentloaded")
        if not wait_for_box(page):
            report.check(path, f"legible at {size}", False, "no box")
            context.close()
            continue
        # Let the box's font arrive, so the measures are of the real text.
        page.evaluate("document.fonts.ready.then(() => true)")
        page.wait_for_timeout(250)
        problems = page.evaluate(MEASURE, {"selector": "dialog.agree-dialog", "minPx": MIN_PX, "minContrast": MIN_CONTRAST})
        report.check(path, f"legible and inside the window at {size}", not problems, "; ".join(problems[:6]))
        if shots:
            page.screenshot(path=str(Path(shots) / f"{shot_name(path)}_{size.split()[-1]}.png"))
        context.close()


class NoscriptFinder(HTMLParser):
    """Finds the text of each <noscript> notice of class agree-noscript, and
    whether it sits inside <body>."""

    def __init__(self):
        super().__init__()
        self.in_body = False
        self.in_noscript = False
        self.capture = None
        self.found = []

    def handle_starttag(self, tag, attrs):
        if tag == "body":
            self.in_body = True
        elif tag == "noscript":
            self.in_noscript = True
        elif self.in_noscript and "agree-noscript" in (dict(attrs).get("class") or "").split():
            self.capture = {"text": "", "in_body": self.in_body}

    def handle_endtag(self, tag):
        if tag == "noscript":
            if self.capture is not None:
                self.found.append(self.capture)
            self.capture = None
            self.in_noscript = False

    def handle_data(self, data):
        if self.capture is not None:
            self.capture["text"] += data


def check_noscript(browser, base, path, site_words, report, watches, shots):
    """The page's HTML holds the notice, and it shows with JavaScript off."""
    finder = NoscriptFinder()
    finder.feed((SITE / path).read_text(encoding="utf-8"))
    notices = [n for n in finder.found if n["in_body"]]
    report.check(path, "the HTML has the <noscript> notice (class agree-noscript, in <body>)", len(notices) >= 1, f"{len(finder.found)} found")
    if notices and site_words:
        words = " ".join(notices[0]["text"].split())
        report.check(path, "the <noscript> notice says HubDraft.SITE word for word", words == site_words, f"{words!r}")
    for size in ("1440x900", "phone 390x844"):
        context, watch = new_context(browser, base, watches, java_script_enabled=False, **SIZES[size])
        page = watch.watch_page(context.new_page())
        page.goto(base + path, wait_until="domcontentloaded")
        page.wait_for_timeout(300)
        notice = page.locator(".agree-noscript")
        visible = notice.count() >= 1 and notice.first.is_visible()
        problems = page.evaluate(MEASURE, {"selector": ".agree-noscript", "minPx": MIN_PX, "minContrast": MIN_CONTRAST}) if visible else ["not shown"]
        # Nothing on the page may cover it.
        if visible:
            covered = page.evaluate("""() => { const n = document.querySelector('.agree-noscript'); const r = n.getBoundingClientRect();
                const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !(hit && n.contains(hit)); }""")
            if covered:
                problems.append("covered by another element")
        report.check(path, f"with JavaScript off the notice shows, legible, at {size}", visible and not problems, "; ".join(problems[:6]))
        if shots:
            page.screenshot(path=str(Path(shots) / f"{shot_name(path)}_noscript_{size.split()[-1]}.png"))
        context.close()


def check_source(report):
    """The box's own files make no network call and keep no tracker."""
    banned = re.compile(r"\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|document\.cookie|new\s+Image\s*\(|navigator\.sendBeacon|importScripts|https?://")
    for name in ("js/agreement.js", "js/draft.js", "css/agreement.css"):
        text = (SITE / name).read_text(encoding="utf-8")
        hits = sorted(set(m.group(0) for m in banned.finditer(text)))
        report.check(name, "no network call, cookie or outside address in the file", not hits, ", ".join(hits))
        report.check(name, "no em dash (U+2014)", "\u2014" not in text)
    draft = (SITE / "js/draft.js").read_text(encoding="utf-8")
    for key in ("SITE", "DRAWDOWN", "AGREEMENT_VERSION"):
        report.check("js/draft.js", f"keeps the key {key}", re.search(rf"^\s*{key}\s*:", draft, re.M) is not None)
    sentence = "DRAFT. This drawdown tool is still being built and checked. Its results are not to be used for any purpose yet."
    report.check("js/draft.js", "DRAWDOWN is the exact brief sentence", f'DRAWDOWN: "{sentence}"' in draft)


def shot_name(path):
    return path.replace("/", "_").replace(".html", "")


def main(argv=None):
    parser = argparse.ArgumentParser(description="Browser test of the first-visit agreement box.")
    parser.add_argument("--shots", help="folder for screenshots of the box and the noscript notice")
    parser.add_argument("--pages", nargs="*", default=PAGES, help="pages inside site/ (default: all four)")
    options = parser.parse_args(argv)
    if options.shots:
        Path(options.shots).mkdir(parents=True, exist_ok=True)

    report = Report()
    check_source(report)
    server = serve()
    base = f"http://127.0.0.1:{server.server_address[1]}/"
    watches = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            for path in options.pages:
                try:
                    site_words = check_flow(browser, base, path, report, watches)
                    check_blocked_storage(browser, base, path, report, watches)
                    check_plain_dialog(browser, base, path, report, watches)
                    check_sizes(browser, base, path, report, watches, options.shots)
                    check_noscript(browser, base, path, site_words, report, watches, options.shots)
                except Exception as error:  # a page that cannot be tested is a failure
                    report.check(path, "could be tested", False, f"{type(error).__name__}: {error}")
                outside = sorted({url for w in watches for url in w.outside})
                report.check(path, "no request leaves the site", not outside, ", ".join(outside[:5]))
                bad = sorted({b for w in watches for b in w.bad_files})
                report.check(path, "the box's files load", not bad, ", ".join(bad[:5]))
                errors = sorted({e for w in watches for e in w.errors})
                report.check(path, "no script error from agreement.js or draft.js", not errors, " | ".join(errors[:3]))
                watches.clear()
            browser.close()
    finally:
        server.shutdown()
    print(f"{report.passed} checks passed, {report.failed} failed.")
    return 1 if report.failed else 0


if __name__ == "__main__":
    sys.exit(main())
