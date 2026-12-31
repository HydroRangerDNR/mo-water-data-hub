#!/usr/bin/env python3
"""
Browser test of Plate 8's router when a new address arrives while a screen is
still opening (verify round 2, click-through finding 1).

The statewide screen writes its question and depth into the address
("#/?ask=rock&depth=600") 300 ms after the last change, without a Back step.
That write once fired after the reader had already left: the new address was
replaced by the statewide one before the router's hashchange read it, so a
run receipt or a site address opened just after the statewide screen was
dropped with no word, and Back from Statewide lost its step.

It serves site/ on a free local port and, in a fresh browser each time:
  1. makes a real run receipt for the Vernon County test well (the site
     screen's "Review packet and run receipt" button);
  2. opens the statewide screen (#/) and, 100 ms and 300 ms later, the
     receipt in the same tab (and 1,000 ms later): the run must reopen ("Reopened from a run
     receipt"), and the address must keep run=;
  3. the same with a plain site address (#/site?lat=37.0&lon=-93.3): the site
     screen opens and the address stays a site address;
  4. on a site screen, "Statewide" and then Back within 300 ms: the site
     screen comes back with its own address, and Forward goes to Statewide;
  5. a starting site clicked right after the statewide screen opens: the
     address becomes the site's within 2 s and stays so.
Each check also waits past the statewide screen's 300 ms timer, so a late
write would show. No browser error and no request to another website.

Run from the top folder of the repository:
    python3 tests/ui/test_router.py
Exit status 0 means every check passed. Needs Python Playwright with Chromium.
"""

import re
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "scripts"))
import ui_check  # noqa: E402  (the shared server and agreement click)
from playwright.sync_api import sync_playwright  # noqa: E402

VERNON = "drawdown/index.html#/site?lat=38.0191&lon=-94.2937&depth=1050&rate=1000000&days=180"
PLAIN_SITE = "drawdown/index.html#/site?lat=37.0&lon=-93.3"
HOME = "drawdown/index.html#/"
NOTES = "drawdown/index.html#/notes"
GAPS_MS = (100, 300, 1000)
SETTLE_MS = 2500       # well past the statewide screen's 300 ms address timer

RESULTS = []


def check(name, ok, detail=""):
    RESULTS.append((name, bool(ok)))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok or not detail else "\n    " + str(detail)[:400]), flush=True)


def screen(page):
    """Which screen is showing, by the body's data-screen and the stage's words."""
    text = re.sub(r"\s+", " ", page.inner_text("#stage"))
    return page.evaluate("document.body.dataset.screen"), text


def wait_screen(page, name, timeout=60000):
    """Waits for a screen; False (not an exception) when it never comes, so the check fails and the test goes on."""
    try:
        page.wait_for_function("(name) => document.body.dataset.screen === name", arg=name, timeout=timeout)
        return True
    except Exception:  # noqa: BLE001 (a screen that never comes is the failure being checked)
        return False


def hash_of(page):
    return "#" + page.url.split("#", 1)[1] if "#" in page.url else ""


class Visit:
    """A fresh browser context that agrees to the first-visit box on the notes screen, and watches for errors."""

    def __init__(self, browser, base, errors):
        self.base = base
        self.ctx = browser.new_context(viewport={"width": 1440, "height": 900})
        self.ctx.route(lambda url: not url.startswith(base), lambda route: (errors.append("outside: " + route.request.url[:80]), route.abort()))
        self.page = self.ctx.new_page()
        self.page.on("pageerror", lambda e: errors.append(f"page error: {e}"))
        self.page.on("console", lambda m: m.type == "error" and errors.append(f"console error: {m.text[:200]}"))
        self.page.goto(base + NOTES)
        ui_check.accept_agreement(self.page)
        self.page.wait_for_timeout(1500)

    def close(self):
        self.ctx.close()


def make_receipt(browser, base, errors):
    visit = Visit(browser, base, errors)
    page = visit.page
    page.goto(base + VERNON)
    page.wait_for_selector(".rt__packet", timeout=90000)
    with visit.ctx.expect_page(timeout=30000) as info:
        page.click(".rt__packet")
    info.value.close()
    page.wait_for_selector(".rt__status a.rt__receipt", timeout=30000)
    link = page.get_attribute(".rt__status a.rt__receipt", "href")
    visit.close()
    return link if link.startswith("http") else base + "drawdown/" + link.lstrip("./")


def receipt_soon_after_home(browser, base, errors, link):
    for gap in GAPS_MS:
        visit = Visit(browser, base, errors)
        page = visit.page
        page.goto(base + HOME)
        page.wait_for_timeout(gap)
        page.goto(link)
        try:
            page.wait_for_selector("#rt-open", timeout=60000)
            page.wait_for_function("() => /Reopened from a run receipt/.test(document.querySelector('#rt-open')?.innerText || '')", timeout=90000)
        except Exception:  # noqa: BLE001 (a missing panel is the failure being checked)
            pass
        page.wait_for_timeout(SETTLE_MS)
        where, text = screen(page)
        check(f"a receipt opened {gap} ms after the statewide screen reopens the run",
              where == "site" and "Reopened from a run receipt" in text, f"screen {where}: {text[:120]}")
        check(f"a receipt opened {gap} ms after the statewide screen keeps its address (run=)",
              hash_of(page).startswith("#/site?") and "run=" in hash_of(page), hash_of(page)[:60])
        visit.close()


def site_soon_after_home(browser, base, errors):
    for gap in GAPS_MS:
        visit = Visit(browser, base, errors)
        page = visit.page
        page.goto(base + HOME)
        page.wait_for_timeout(gap)
        page.goto(base + PLAIN_SITE)
        wait_screen(page, "site")
        page.wait_for_timeout(SETTLE_MS)
        where, _ = screen(page)
        check(f"a site address opened {gap} ms after the statewide screen opens the site screen", where == "site", f"screen {where}")
        check(f"a site address opened {gap} ms after the statewide screen stays in the address",
              hash_of(page).startswith("#/site?lat=37"), hash_of(page)[:60])
        visit.close()


def back_from_statewide(browser, base, errors):
    visit = Visit(browser, base, errors)
    page = visit.page
    page.goto(base + VERNON)
    page.wait_for_selector(".rt__packet", timeout=90000)
    page.wait_for_timeout(1000)
    site_hash = hash_of(page)
    page.click("nav.screens a[data-go=home]")
    page.wait_for_timeout(150)
    page.go_back()
    wait_screen(page, "site")
    page.wait_for_timeout(SETTLE_MS)
    where, _ = screen(page)
    check("Statewide then Back within 300 ms comes back to the site screen", where == "site", f"screen {where}")
    check("Statewide then Back within 300 ms keeps the site's address",
          hash_of(page).startswith("#/site?lat=38.0191"), f"{hash_of(page)[:60]} (was {site_hash[:60]})")
    page.go_forward()
    wait_screen(page, "home")
    page.wait_for_timeout(SETTLE_MS)
    check("and Forward still goes to the statewide screen", page.evaluate("document.body.dataset.screen") == "home"
          and re.match(r"^#/(\?|$)", hash_of(page)), hash_of(page)[:60])
    visit.close()


def starting_site_soon_after_home(browser, base, errors):
    visit = Visit(browser, base, errors)
    page = visit.page
    page.goto(base + HOME)
    page.wait_for_selector("button[data-start='0']", timeout=60000)
    page.click("button[data-start='0']")
    page.wait_for_timeout(2000)
    first = hash_of(page)
    page.wait_for_timeout(SETTLE_MS)
    check("a starting site clicked as the statewide screen opens puts the site in the address within 2 s, and it stays",
          first.startswith("#/site?") and hash_of(page).startswith("#/site?"), f"after 2 s {first[:50]}, later {hash_of(page)[:50]}")
    visit.close()


def main():
    server = ui_check.serve()
    base = f"http://127.0.0.1:{server.server_address[1]}/"
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        try:
            link = make_receipt(browser, base, errors)
            check("a run receipt link was made", "#/site?run=" in link, link[:80])
            receipt_soon_after_home(browser, base, errors, link)
            site_soon_after_home(browser, base, errors)
            back_from_statewide(browser, base, errors)
            starting_site_soon_after_home(browser, base, errors)
        except Exception as error:  # noqa: BLE001 (a step that cannot go on is a failed check, not a crash)
            check("the test ran to the end", False, f"{type(error).__name__}: {error}")
        check("no browser error and no request to another website", not errors, "; ".join(errors[:5]))
        browser.close()
    server.shutdown()
    failed = [name for name, ok in RESULTS if not ok]
    print(f"{len(RESULTS) - len(failed)} of {len(RESULTS)} checks passed.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
