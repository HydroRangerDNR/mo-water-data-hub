#!/usr/bin/env python3
"""
Browser test: the hub as an app. Its saved copy (the installed app, or any
browser that has opened the site before) across a publish of new code and
offline, its Workers, and its Back button.

It serves published copies of the hub on a free local port and, in a browser
that keeps its copies within a step:

  first_opening  the real version before 1.2 is saved, this one is published,
                 and the visitor opens the hub and goes straight to the Site
                 survey: the page becomes this version by itself, on the tab
                 the visitor chose, the analysis starts and a survey runs;
  drawdown_place the same with the visitor going straight to a place in
                 Drawdown, before the new files are saved: the place opens;
                 and again at a later release whose Drawdown needs something
                 new of the hub's packet/recheck.js;
  two_windows    the same with a survey open in another window: only the
                 window in use is opened again;
  later_release  this version is saved and one with another Python file is
                 published: the Site survey opens the page again by itself,
                 with what was typed, and runs the survey that was asked for;
  code_only      newer code and no newer data: the button says so;
  first_visit_downloads   a first visit downloads no file twice;
  no_answer      a connection that is there but does not answer: the tab shows
                 the saved copy and its date, and the newest data once the
                 connection answers;
  offline        with no internet, the Site survey gives the true reason: its
                 analysis was never saved here, the place's data were not, or
                 the river service could not be asked; the links to a folded
                 appendix put the keyboard on the appendix's title line.
Then, on the site's own files with no saved copy:
  workers        the page and every Worker refuse to ask another website;
  paper          the printed survey report asks only this site, by its policy,
                 and its policy refuses nothing the page needs;
  back           Back and Forward return to the place the reader left, also
                 when the browser does not do it, and a new tab opens at its top.

Run from the top folder of the repository:
    python3 tests/ui/test_v12_app.py         (or only some steps: ... first_opening)
Exit status 0 means every check passed. Needs Python Playwright with Chromium.
"""

import io
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO / "scripts"), str(REPO / "tests" / "ui")]
import test_v12_fresh as fresh  # noqa: E402  (the published copy, and waiting)
import ui_check  # noqa: E402  (the agreement click)
from playwright.sync_api import sync_playwright  # noqa: E402

OLD_VERSION = "dedfd45e937742d50aad0c287ce2d899e7050c5c"  # what was live before version 1.2 (tag pre-v1.2)
RESULTS = []
WAIT = fresh.WAIT
STATUS = "document.querySelector('#engine-status')?.textContent || ''"
READY = f"() => ({STATUS}).startsWith('Ready.')"


def check(name, ok, detail=""):
    RESULTS.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok or not detail else "\n    " + str(detail)[:700]), flush=True)


class Releases(fresh.Site):
    """A published copy of the hub that other versions of it can be published over."""

    def old_files(self):
        """The version before 1.2, from the repository's history. (GitHub's copy for the tests has only the newest commit.)"""
        git = ["git", "-C", str(REPO)]
        if subprocess.run([*git, "cat-file", "-e", OLD_VERSION], capture_output=True).returncode:
            subprocess.run([*git, "fetch", "--quiet", "--depth=1", "origin", OLD_VERSION], check=True, timeout=300)
        files = subprocess.run([*git, "archive", OLD_VERSION, "site", "analysis", ":!site/drawdown"], check=True, capture_output=True).stdout
        folder = self.folder.parent / "old"
        with tarfile.open(fileobj=io.BytesIO(files)) as archive:
            archive.extractall(folder, filter="data")
        shutil.copytree(folder / "analysis", folder / "site" / "py" / "analysis", ignore=shutil.ignore_patterns("tests"))
        return folder / "site"

    def put(self, source):
        """Publish these files in place of what is there."""
        shutil.rmtree(self.folder)
        shutil.move(source, self.folder)
        for path in self.folder.rglob("*"):
            path.touch()    # this small server tells a browser by the time alone whether a file changed

    def new_files(self):
        """This version, as the publish workflow makes it, kept aside."""
        folder = self.folder.parent / "new"
        shutil.copytree(self.folder, folder)
        return folder

    def old_release(self):
        """Publish the version before 1.2. Returns this version's files, for put()."""
        new = self.new_files()
        self.put(self.old_files())
        subprocess.run(["bash", str(REPO / ".github/scripts/stamp_service_worker.sh"), str(self.folder), "before12"], check=True, capture_output=True)
        return new

    def add_drawdown(self):
        """Put Drawdown in the published copy, which is made without it: its scripts as copies that can be changed, the rest as links."""
        there, source = self.folder / "drawdown", REPO / "site" / "drawdown"
        there.mkdir()
        for item in source.iterdir():
            if item.name == "js":
                shutil.copytree(item, there / "js", copy_function=shutil.copyfile)    # new times, as put() gives the others
            else:
                (there / item.name).symlink_to(item)

    def add_word_for_drawdown(self):
        """Publish a later version whose Drawdown needs something new of a hub script."""
        recheck, bridge = self.folder / "packet" / "recheck.js", self.folder / "drawdown" / "js" / "run" / "receipt-bridge.js"
        recheck.write_text(recheck.read_text(encoding="utf-8") + "\nexport const LATER = true;\n", encoding="utf-8")
        bridge.write_text('import { LATER } from "../../../packet/recheck.js";\nwindow.laterRelease = LATER;\n' + bridge.read_text(encoding="utf-8"), encoding="utf-8")
        self.stamp()

    def add_python_file(self):
        """Publish a later version whose analysis needs one more file."""
        engine, query = self.folder / "js" / "engine.js", self.folder / "py" / "analysis" / "query.py"
        engine.write_text(engine.read_text(encoding="utf-8").replace('"springs.py",', '"springs.py", "later.py",', 1), encoding="utf-8")
        query.write_text(query.read_text(encoding="utf-8").replace("from analysis.words import", "from analysis.later import LATER\nfrom analysis.words import", 1), encoding="utf-8")
        (self.folder / "py" / "analysis" / "later.py").write_text("LATER = True\n", encoding="utf-8")
        self.stamp()


def visit(ctx, site, address):
    """A window on this address, as soon as its first tab is there."""
    page = ctx.new_page()
    page.goto(site.base + "index.html" + address)
    page.wait_for_selector("#app-ready", state="attached", timeout=WAIT)
    ui_check.accept_agreement(page)
    return page


def first_visit(ctx, site, address="#/about"):
    """Opens the hub once and closes it, so this browser has the whole saved copy."""
    page = visit(ctx, site, address)
    saved = False
    for _ in range(120):
        saved = page.evaluate("""async () => {
          const registration = await navigator.serviceWorker.getRegistration();
          return Boolean(navigator.serviceWorker.controller && registration && registration.active && registration.active.state === 'activated');
        }""")
        if saved:
            break
        page.wait_for_timeout(250)
    page.wait_for_timeout(500)
    return page, saved


def open_survey(page):
    page.click("nav[aria-label='Hub sections'] a[href='#/survey']")
    page.wait_for_selector("#engine-status", state="attached", timeout=WAIT)


def first_opening(ctx, site):
    new = site.old_release()
    page, saved = first_visit(ctx, site)
    check("first opening: the version before 1.2 is saved", saved and page.evaluate("!window.HubFresh"))
    page.close()
    site.put(new)
    page = visit(ctx, site, f"#/lakes?id={fresh.LAKE}")
    check("first opening: the page comes up from the saved copy, in the old version", page.evaluate("!window.HubFresh"))
    open_survey(page)
    changed = fresh.until(page, "() => window.HubFresh && document.getElementById('app-ready')", timeout=60000)
    where = page.evaluate("location.pathname + location.search + location.hash")
    check("first opening: the page becomes the new version by itself, on the tab that was open", changed and where == "/index.html#/survey", [changed, where])
    ready = fresh.until(page, READY, timeout=90000)
    check("first opening: the Site survey's analysis starts", ready, page.evaluate(STATUS))
    page.fill("#lat", "38.0191")
    page.fill("#lon", "-94.2937")
    page.click("#run")
    check("first opening: a survey runs", fresh.until(page, fresh.FINISHED, timeout=180000), page.evaluate(STATUS))
    page.close()


PLACE = "drawdown/index.html#/site?lat=38.58711&lon=-92.17864"
PLACE_SHOWN = "() => document.body.innerText.includes('This part did not load') || document.querySelector('#big:not(:empty)')"


def open_place(ctx, site):
    """A Drawdown place while the new version is still being saved. Returns the page, what it shows, and the saved copies then."""
    site.slow["icons/"] = 12    # the new version takes over only after all its files are saved
    page = ctx.new_page()
    page.goto(site.base + PLACE)
    ui_check.accept_agreement(page)
    fresh.until(page, PLACE_SHOWN)
    said = page.evaluate("document.querySelector('#big') ? 'the drop is shown' : document.querySelector('.screen')?.innerText")
    copies = [name for name in page.evaluate("caches.keys()") if name.startswith("wdh-app-")]
    site.slow.clear()
    return page, said or "", copies


def drawdown_place(ctx, site):
    new = site.old_release()
    page, saved = first_visit(ctx, site)
    page.close()
    site.put(new)
    site.add_drawdown()
    page, said, copies = open_place(ctx, site)
    check("first opening: a Drawdown place opens while the version before 1.2 is still the saved one", saved and "wdh-app-before12" in copies and said == "the drop is shown", [saved, copies, said])
    page.close()
    before = "wdh-app-" + re.search(r'^const APP_VERSION = "(.+)";$', (site.folder / "sw.js").read_text(encoding="utf-8"), re.M).group(1)
    page, _ = first_visit(ctx, site)
    saved = fresh.until(page, """async (name) => { const now = await navigator.serviceWorker.getRegistration();
      return await caches.has(name) && !now.installing && !now.waiting && now.active.state === 'activated'; }""", before)
    page.wait_for_timeout(1000)
    page.close()
    site.add_word_for_drawdown()
    page, said, copies = open_place(ctx, site)
    check("later release: a Drawdown place opens with the hub's newest scripts while the version before it is still the saved one",
          saved and before in copies and said == "the drop is shown" and page.evaluate("window.laterRelease === true"), [saved, copies, said])
    page.close()


def two_windows(ctx, site):
    new = site.old_release()
    other, saved = first_visit(ctx, site, "#/survey")
    other.fill("#lat", "38.0191")
    site.put(new)
    page = visit(ctx, site, "#/lakes")
    page.bring_to_front()
    page.mouse.click(5, 5)
    changed = fresh.until(page, "() => window.HubFresh && document.getElementById('app-ready')", timeout=60000)
    other.wait_for_timeout(3000)
    check("two windows: the one in use becomes the new version", saved and changed)
    check("two windows: a survey in the other window stays as it is", other.evaluate("!window.HubFresh && document.querySelector('#lat').value") == "38.0191")
    other.close()
    page.close()


def later_release(ctx, site):
    first_visit(ctx, site)[0].close()
    site.add_python_file()
    site.slow["js/"] = 0.2    # so the new files are still being saved when the survey is asked for
    page = visit(ctx, site, f"#/lakes?id={fresh.LAKE}")
    page.evaluate("window.stillThisPage = true")
    open_survey(page)
    page.fill("#lat", "38.0191")
    page.fill("#lon", "-94.2937")
    page.click("#run")
    typed = page.evaluate("Boolean(window.stillThisPage)")
    again = fresh.until(page, "() => !window.stillThisPage && document.getElementById('app-ready')", timeout=90000)
    site.slow.clear()
    check("later release: the Site survey opens the page again with the new files before its analysis starts", typed and again, [typed, again, page.evaluate(STATUS)])
    done = fresh.until(page, fresh.FINISHED, timeout=180000)
    check("later release: the survey that was asked for runs, from what was typed", done and page.input_value("#lat") == "38.0191", page.evaluate(STATUS))
    page.close()


def code_only(ctx, site):
    first_visit(ctx, site)[0].close()
    with (site.folder / "js" / "format.js").open("a", encoding="utf-8") as file:
        file.write("\nwindow.newCode = true;\n")
    site.stamp()
    page = visit(ctx, site, f"#/lakes?id={fresh.LAKE}")
    shown = fresh.until(page, "(b) => document.querySelector(b)", fresh.BUTTON)
    words = page.inner_text(fresh.BUTTON) if shown else None
    check("newer code alone: a button says so", words == "A newer version of the hub is available. Open it", words)
    if shown:
        page.click(fresh.BUTTON)
    fresh.until(page, "() => window.newCode && document.getElementById('app-ready')")
    page.wait_for_timeout(1500)
    check("newer code alone: pressing it opens the new version on the same record, and the button is gone",
          page.evaluate("window.newCode === true") and page.locator("#newer-data").count() == 0 and page.evaluate("location.hash") == f"#/lakes?id={fresh.LAKE}", page.url)
    # And in a window that stays open. Its clock is put on by 31 minutes, because it asks for newer code every 30.
    with (site.folder / "js" / "format.js").open("a", encoding="utf-8") as file:
        file.write("\nwindow.newCode = 2;\n")
    site.stamp()
    page.evaluate("() => { const now = performance.now.bind(performance); performance.now = () => now() + 31 * 60 * 1000; }")
    page.evaluate("window.dispatchEvent(new Event('focus'))")
    check("newer code alone, in a window that stays open: the button comes within half an hour", fresh.until(page, "(b) => document.querySelector(b)", fresh.BUTTON), page.url)
    page.close()


def first_visit_downloads(ctx, site):
    site.answers.clear()
    page, saved = first_visit(ctx, site, "#/lakes")
    page.wait_for_timeout(1500)
    sent = [name for name, status in site.answers if status == 200 and "?" not in name]
    twice = sorted({name for name in sent if sent.count(name) > 1})
    check("first visit: no file is downloaded twice", saved and len(sent) > 60 and not twice, [len(sent), twice])
    page.close()


def no_answer(ctx, site):
    first_visit(ctx, site, "#/about")[0].close()
    old = site.read("manifest.json")["refreshed_utc"]
    site.slow["data/"] = 40
    new_time = site.publish("lakes.geojson")
    page = ctx.new_page()
    page.goto(site.base + "index.html#/lakes")
    shown = fresh.until(page, "() => document.querySelectorAll('#view-lakes tbody tr').length > 10 && document.querySelector('#data-status time')", timeout=20000)
    ui_check.accept_agreement(page)
    line = fresh.time_shown(page)
    check("a connection that does not answer: within 20 seconds the saved copy is shown, with its date",
          shown and line.startswith("Offline: data as of") and page.get_attribute("#data-status time", "datetime")[:16] == old[:16], [shown, line, old])
    site.slow.clear()
    fresh.refocus(page)
    check("once it answers, the newest data come by themselves", fresh.until_time(page, new_time) and fresh.time_shown(page).startswith("Daily data refreshed"), fresh.time_shown(page))
    page.close()


NO_ANALYSIS = "The Site survey's analysis is not saved on this computer yet, and there is no internet connection to download it. Connect to the internet, then run the survey."
NO_PLACE_DATA = "Some of the data for this place are not saved on this computer, and there is no internet connection. Your scenario is fine. Connect to the internet and run the survey again."
NO_RIVER = "Not known: the USGS river service needs an internet connection, and this survey ran without one."
FINDINGS = "document.querySelector('#findings-body').textContent"


def run_at(page, lat, lon):
    page.fill("#lat", lat)
    page.fill("#lon", lon)
    page.click("#run")
    fresh.until(page, "() => !document.querySelector('#run').matches(':disabled, [aria-disabled=\"true\"]')", timeout=180000)
    page.wait_for_timeout(500)


def offline(ctx, site):
    def connect(on):
        ctx.set_offline(not on)
        (site.start if on else site.stop)()

    first_visit(ctx, site)[0].close()
    connect(False)
    page = visit(ctx, site, "#/survey")
    fresh.until(page, f"() => !({STATUS}).startsWith('Starting')", timeout=60000)
    check("offline, never used here: the Site survey says its analysis is not saved", page.evaluate(STATUS) == NO_ANALYSIS, page.evaluate(STATUS))
    run_at(page, "38.0191", "-94.2937")
    check("offline, never used here: so does a press of Run", page.evaluate(STATUS) == NO_ANALYSIS and page.evaluate(FINDINGS) == "No results. Connect to the internet and run the survey again.",
          [page.evaluate(STATUS), page.evaluate(FINDINGS)])

    connect(True)
    run_at(page, "38.0191", "-94.2937")
    said = page.evaluate(STATUS)
    check("online, with the river service down: the status says it did not answer", "the USGS river service did not answer" in said and said.endswith("Run it again to retry."), said)
    page.wait_for_timeout(6000)    # what the survey used is saved a moment after it
    page.close()
    connect(False)
    page = visit(ctx, site, "#/survey")
    run_at(page, "38.0191", "-94.2937")
    said, text = page.evaluate(STATUS), page.evaluate("document.querySelector('#view-survey').textContent")
    check("offline, a place surveyed before: the survey runs, and the status says the river needs a connection",
          page.evaluate(fresh.FINISHED) and said == "Survey finished, but the USGS river service needs an internet connection, so the river and flow parts are not available. Run it again with a connection.", said)
    check("offline: page one, the sections, the map and the appendices give the same reason, and none says the service did not answer",
          NO_RIVER in text and "The river is not drawn: the USGS river service needs an internet connection." in text and "river service did not answer" not in text
          and "(USGS NLDI) did not answer" not in text, re.findall(r"[^.]*did not answer[^.]*\.", text))
    page.locator("#view-survey a[href='#group-methods']:visible").last.click()
    page.wait_for_timeout(300)
    on = page.evaluate("[document.activeElement.localName, document.activeElement.textContent.trim().length, document.activeElement.parentElement.id, document.activeElement.parentElement.open]")
    check("a link to a folded appendix opens it and puts the keyboard on its title line", on[0] == "summary" and on[1] < 80 and on[2] == "group-methods" and on[3], on)

    run_at(page, "39.96", "-93.98")
    said = page.inner_text("#form-error").strip()
    check("offline, a place not surveyed before: the message says its data are not saved", said == NO_PLACE_DATA and page.evaluate(FINDINGS) == "No results. Connect to the internet and run the survey again.",
          [said, page.evaluate(FINDINGS)])
    page.close()
    site.start()


# ---- On the site's own files, with no saved copy -------------------------------------------------------------

OUTSIDE = "https://outside.example/x?lat=38.5"
ASK = "(address) => fetch(address).then(() => 'answered', (error) => `refused: ${error.message}`)"
OTHER_WAYS = "() => ['XMLHttpRequest', 'WebSocket', 'EventSource', 'WebTransport'].filter((name) => typeof globalThis[name] === 'function')"


def workers(ctx, base):
    asked = []
    ctx.route("https://outside.example/**", lambda route: (asked.append(route.request.url), route.fulfill(status=200, headers={"access-control-allow-origin": "*"}, body="{}")))
    page = ctx.new_page()
    page.goto(base + "index.html#/survey")
    page.wait_for_selector("#app-ready", state="attached", timeout=WAIT)
    ui_check.accept_agreement(page)
    check("Python starts in its Worker", fresh.until(page, READY, timeout=90000) and any("engine-worker" in worker.url for worker in page.workers), page.evaluate(STATUS))
    for file in ("drawdown/js/answer-worker.js", "drawdown/js/site/elsewhere-worker.js"):
        with page.expect_worker():
            page.evaluate("(file) => { (window.kept = window.kept || []).push(new Worker(file, { type: 'module' })); }", file)
    page.wait_for_timeout(1500)
    check("the page refuses to ask another website", page.evaluate(ASK, OUTSIDE).startswith("refused") and not asked, asked)
    for worker in page.workers:
        name, asked[:] = worker.url.replace(base, ""), []
        said, own, ways = worker.evaluate(ASK, OUTSIDE), worker.evaluate(ASK, base + "data/manifest.json"), worker.evaluate(OTHER_WAYS)
        check(f"{name} refuses to ask another website, and asks this one", said.startswith("refused") and not asked and own == "answered" and not ways, [said, asked, own, ways])
    page.close()


def paper(ctx, base):
    asked = []
    ctx.on("request", lambda request: request.url.startswith((base, "data:", "blob:")) or asked.append(request.url))
    page = ctx.new_page()
    page.goto(base + "index.html#/survey")
    page.wait_for_selector("#app-ready", state="attached", timeout=WAIT)
    ui_check.accept_agreement(page)
    run_at(page, "38.0191", "-94.2937")
    check("paper: a survey to print", page.evaluate(fresh.FINISHED), page.evaluate(STATUS))
    page.add_init_script("window.refusals = []; document.addEventListener('securitypolicyviolation', (event) => refusals.push(`${event.effectiveDirective}: ${event.blockedURI}`));")
    asked.clear()
    page.goto(base + "report.html")
    page.wait_for_load_state("networkidle")
    page.wait_for_timeout(4000)
    policy = page.get_attribute("meta[http-equiv='Content-Security-Policy']", "content")
    rules = dict(rule.strip().split(" ", 1) for rule in policy.split(";") if rule.strip())
    check("paper: the printed report's policy lets it ask only this site", rules["connect-src"] == "'self'" and rules["img-src"] == "'self' data:", policy)
    drawn = page.evaluate("[document.querySelectorAll('figure').length, document.body.innerText.length]")
    check("paper: the report is drawn, asks nothing else and is refused nothing", drawn[0] >= 3 and drawn[1] > 3000 and not asked and not page.evaluate("refusals"), [drawn, asked, page.evaluate("refusals")])
    page.close()


def back(ctx, base):
    page = ctx.new_page()
    page.goto(base + "index.html#/overview")
    page.wait_for_selector("#app-ready", state="attached", timeout=WAIT)
    ui_check.accept_agreement(page)
    fresh.until(page, "() => !document.querySelector('main [aria-busy=true]')")
    for who in ("manual", "auto"):    # first without the browser's own help, which comes at a moment of its own
        page.evaluate("(who) => { history.scrollRestoration = who; }", who)
        wrong = []
        for down in (900, 1300, 1100):
            page.evaluate("(down) => scrollTo(0, down)", down)
            page.wait_for_timeout(300)
            page.evaluate("location.hash = '#/groundwater'")
            page.wait_for_timeout(700)
            top = page.evaluate("scrollY")
            page.evaluate("scrollTo(0, 350)")
            page.wait_for_timeout(300)
            page.go_back()
            page.wait_for_timeout(700)
            there = page.evaluate("[location.hash.split('?')[0], scrollY, document.activeElement.localName]")
            page.go_forward()
            page.wait_for_timeout(700)
            again = page.evaluate("[location.hash.split('?')[0], scrollY]")
            page.go_back()
            page.wait_for_timeout(700)
            if [top, *there, *again] != [0, "#/overview", down, "h2", "#/groundwater", 350]:
                wrong.append([down, top, *there, *again])
        check(f"Back and Forward return to the place the reader left, and a link opens a tab at its top (scroll restoration {who})", not wrong, wrong)
    page.close()


STEPS = (first_opening, drawdown_place, two_windows, later_release, code_only, first_visit_downloads, no_answer, offline)
ON_THE_SITE = (workers, paper, back)


def main():
    errors = []
    started = time.monotonic()
    with sync_playwright() as p:
        # Names outside this computer lead nowhere. (Not by routes: with them the browser keeps no short-term copies of files.)
        browser = p.chromium.launch(args=["--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1"])
        for step in STEPS:
            if sys.argv[1:] and step.__name__ not in sys.argv[1:]:
                continue
            with tempfile.TemporaryDirectory() as folder:
                site = Releases(folder)
                ctx = browser.new_context(viewport={"width": 1440, "height": 900})
                ctx.on("weberror", lambda error, name=step.__name__: errors.append(f"{name}: {error.error}"))
                step(ctx, site)
                ctx.close()
                site.stop()
        server = ui_check.serve()
        base = f"http://127.0.0.1:{server.server_address[1]}/"
        for step in ON_THE_SITE:
            if sys.argv[1:] and step.__name__ not in sys.argv[1:]:
                continue
            ctx = browser.new_context(viewport={"width": 1280, "height": 800}, service_workers="block")
            ctx.on("weberror", lambda error, name=step.__name__: errors.append(f"{name}: {error.error}"))
            step(ctx, base)
            ctx.close()
        server.shutdown()
        check("no browser error", not errors, errors[:4])
        browser.close()
    failed = RESULTS.count(False)
    print(f"{len(RESULTS) - failed} of {len(RESULTS)} checks passed in {time.monotonic() - started:.0f}s")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
