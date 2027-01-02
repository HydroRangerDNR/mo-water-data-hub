/*
  Automatic accessibility scan of the Missouri Water Data Hub website.

  What it does, in order:
    1. Finds every published web page (.html file) in the site/ folder:
       not the third-party libraries kept in site/vendor/, and not the
       drawdown tool's developer tools (site/drawdown/tools/) and engine
       tests (site/drawdown/engine/tests/), which the publish step leaves
       out. The main page, index.html, has tabs, each with its own address
       (index.html#/lakes and so on); every tab listed in its tab bar is
       tested as a page of its own.
    2. Opens each page or tab in a real web browser (Chromium, with no
       window on screen) twice: at desktop width (1280 pixels) and at phone
       width (390 pixels). Every page shows a first-visit agreement box
       (site/js/agreement.js) until the visitor clicks "I agree". The scan
       tests each page as a visitor sees it after agreeing: the browser is
       given the saved answer before the page opens. The box itself is
       tested once, on a first visit (step 4e).
    3. Waits until the page has finished loading its data, or 60 seconds,
       whichever comes first (details at step 3 below).
    4. Tests the page with axe-core, a widely used free accessibility testing
       engine, against the WCAG 2.2 Level AA success criteria (these include
       the WCAG 2.0 and 2.1 Level A and AA criteria) and the WCAG 2.1
       criterion 4.1.1 (Parsing).
       It also runs the sample site survey and tests the Site survey tab
       with its results, and then the printable report (report.html);
       then a fuller scenario (a second withdrawal point, an end use
       outside Missouri and the drawdown screening): the filled-in form,
       the results, the report, and the saved survey opened and run again
       with "What changed since this survey was saved" (step 4b below).
       And it tests the graphics test page (fixtures/graphics-fixture.html,
       every report graphic drawn from test data, and the saved-surveys
       panel), which is handed to the browser as if it were in site/.
       Then, at 1440 by 900 (the project's main desktop size) and at phone
       width, Drawdown (drawdown/index.html): its statewide screen, a site
       result and that site's report, for the Vernon County case; the review packet
       (packet/packet.html) of a sample drawdown run; and the printable
       methods page (drawdown/methods.html) (step 4d).
       The "Install app" button, which appears only when a browser offers
       to install the hub, is shown for the test.
    5. Prints every problem found, saves the full results to a file
       (accessibility-report.json), and ends with an error if there is any
       problem, so the check shows red on the Actions tab.

  Why: this project commits to WCAG 2.2 Level AA. An automatic scan catches
  many problems (missing labels, low color contrast, small touch targets,
  duplicate IDs and more) on every change. It cannot catch everything, so
  testing by people (keyboard only, screen reader, zoom) is still needed.

  The page must already be served by a local web server. To run it on your
  own computer (optional), from the top folder of the repository:
      python -m http.server 8000 --bind 127.0.0.1 --directory site
  then, in a second window:
      cd .github/a11y
      npm ci --ignore-scripts
      npx playwright install chromium
      node scan.mjs

  Optional settings (environment variables):
      SITE_URL               web address of the local server
                             (default http://127.0.0.1:8000/)
      REPORT_FILE            where to save the results
                             (default accessibility-report.json in this folder)
      READY_TIMEOUT_SECONDS  longest wait for a page to get ready (default 60)
      SCAN_PARTS             which parts to run, separated by commas
                             (default all of them): pages (step 1 to 4),
                             survey (4b), graphics (4c), plate8 (4d),
                             agreement (4e). For example SCAN_PARTS=plate8
                             tests only Drawdown, the packet and the methods
                             page. GitHub always runs all of them.
*/

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { AxeBuilder } from "@axe-core/playwright";

// ---- Settings ---------------------------------------------------------------

// This file lives in .github/a11y/, so the website folder is two levels up.
const here = dirname(fileURLToPath(import.meta.url));
const SITE_DIR = resolve(here, "..", "..", "site");
const SITE_URL = (process.env.SITE_URL || "http://127.0.0.1:8000/").replace(/\/?$/, "/");
const REPORT_FILE = resolve(process.env.REPORT_FILE || join(here, "accessibility-report.json"));
const READY_TIMEOUT_MS = Number(process.env.READY_TIMEOUT_SECONDS || 60) * 1000;

// The groups of rules to test, using axe-core's names for them.
//   wcag2a, wcag2aa     WCAG 2.0 Level A and AA
//   wcag21a, wcag21aa   criteria added in WCAG 2.1, Level A and AA
//   wcag22aa            criteria added in WCAG 2.2, Level AA (target size)
//   wcag411             WCAG 2.1 criterion 4.1.1 Parsing (duplicate IDs).
const RULE_GROUPS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "wcag411"];

// WCAG 2.2 removed criterion 4.1.1, so axe-core switches its two 4.1.1 rules
// off by default. This project still checks 4.1.1, so it switches them on.
const RULES_SWITCHED_ON = {
  "duplicate-id": { enabled: true }, // two elements share the same id
  "duplicate-id-active": { enabled: true }, // two buttons, links or fields share the same id
};

// The two screen sizes each page is tested at.
const SCREEN_SIZES = [
  { name: "desktop", options: { viewport: { width: 1280, height: 800 } } },
  {
    name: "phone",
    options: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 },
  },
];

// The larger of the project's two desktop sizes (1440 by 900 and 1280 by 800,
// the sizes scripts/ui_check.py measures; see DESIGN.md), used with the phone's
// for Drawdown, the review packet and the methods page (step 4d).
const WIDE_SCREEN = { name: "wide desktop", options: { viewport: { width: 1440, height: 900 } } };

// The parts to run (SCAN_PARTS, default all).
const PARTS = ["pages", "survey", "graphics", "plate8", "agreement"];
const WANTED_PARTS = (process.env.SCAN_PARTS || PARTS.join(","))
  .split(",").map((part) => part.trim()).filter(Boolean);
for (const part of WANTED_PARTS) {
  if (!PARTS.includes(part)) {
    console.log(`Unknown part in SCAN_PARTS: ${part}. The parts are: ${PARTS.join(", ")}.`);
    process.exit(1);
  }
}

// ---- The first-visit agreement ------------------------------------------------
// site/js/agreement.js shows a box on every page until the visitor clicks
// "I agree", and keeps the answer only in the visitor's browser:
// localStorage["wdh-agreement"] = the AGREEMENT_VERSION in site/js/draft.js.
// The scan reads that version from draft.js and gives it to the browser
// before any page opens, as if the visitor had agreed on an earlier visit,
// so each page is tested as visitors use it, not under the box.

const AGREEMENT_KEY = "wdh-agreement";

function readAgreementVersion() {
  const text = readFileSync(join(SITE_DIR, "js", "draft.js"), "utf8");
  const match = text.match(/AGREEMENT_VERSION\s*:\s*["']([^"']+)["']/);
  return match ? match[1] : null;
}
const AGREEMENT_VERSION = readAgreementVersion();

// A new browser context (a fresh visitor). agreed: false leaves the
// agreement unanswered, for the test of the box itself.
async function newVisitor(browser, options, { agreed = true } = {}) {
  const context = await browser.newContext(options);
  if (agreed) {
    await context.addInitScript(([key, value]) => {
      // Blank and data: pages have no storage of their own; skip them.
      try { window.localStorage.setItem(key, value); } catch { /* nothing to set here */ }
    }, [AGREEMENT_KEY, AGREEMENT_VERSION]);
  }
  return context;
}

// True when the agreement box is open on the page. A page that still shows
// it after the saved agreement cannot be tested as visitors see it.
const agreementShowing = (page) => page.evaluate(() => Boolean(document.querySelector("#agree-dialog[open]")));

// ---- 1. Find the pages ------------------------------------------------------

// Folders under site/ that are not published: third-party code (tested by
// its makers) and the drawdown tool's developer tools and engine tests,
// which the publish step (pages.yml) leaves out of the site.
const NOT_PUBLISHED = ["vendor", "drawdown/tools", "drawdown/engine/tests", "node_modules"].map((name) => join(SITE_DIR, name));

// Every .html file under site/, in any sub-folder, except those folders.
function findPages(folder) {
  const pages = [];
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const fullPath = join(folder, entry.name);
    if (entry.isDirectory()) {
      if (NOT_PUBLISHED.includes(fullPath)) continue;
      pages.push(...findPages(fullPath));
    } else if (entry.name.toLowerCase().endsWith(".html")) {
      // Web addresses always use "/" between folder names.
      pages.push(relative(SITE_DIR, fullPath).split(sep).join("/"));
    }
  }
  return pages.sort();
}

// The tabs of index.html, read from its tab bar (<nav aria-label="Hub
// sections">), so a new tab is tested without changing this file.
// Returns addresses such as "index.html#/overview".
function tabAddresses() {
  const html = readFileSync(join(SITE_DIR, "index.html"), "utf8");
  const nav = html.match(/<nav[^>]*aria-label="Hub sections"[^>]*>([\s\S]*?)<\/nav>/);
  if (!nav) return [];
  return [...nav[1].matchAll(/href="(#\/[^"?]+)"/g)].map((m) => `index.html${m[1]}`);
}

// Pyodide (the Python engine, about 13 MB) must be downloaded only by the
// Site survey tab. Any other tab that downloads it fails this check.
const PYTHON_TAB = "index.html#/survey";
const PYTHON_FILES = /\/vendor\/pyodide\/|\/py\/analysis\//;

// Turn an axe-core criterion name such as "wcag143" into "1.4.3".
function criteriaOf(tags) {
  return tags
    .filter((tag) => /^wcag\d{3,}$/.test(tag))
    .map((tag) => {
      const digits = tag.slice(4);
      return `${digits[0]}.${digits[1]}.${digits.slice(2)}`;
    });
}

// ---- 2 to 4. Open, wait for and test one page at one screen size -------------

// How a page says it has finished setting itself up. The hub's pages add an
// element with id="app-ready". Drawdown (drawdown/index.html) marks its
// screen instead; see PLATE8_PAGES in step 4d. A sign is a CSS selector, or a
// function run in the page that returns true when it is ready.
const APP_READY = { sign: "#app-ready", words: 'an element with id="app-ready"' };

function readySignFor(pagePath) {
  const plate8 = PLATE8_PAGES.find((entry) => entry.page === pagePath);
  return plate8 ? plate8.ready : APP_READY;
}

function waitForSign(page, ready, timeout) {
  return typeof ready.sign === "function"
    ? page.waitForFunction(ready.sign, null, { timeout })
    : page.waitForSelector(ready.sign, { state: "attached", timeout });
}

// options: label (the name shown in the results, default the address),
// ready (how the page says it is ready, default readySignFor the address),
// receiptRun (step 4d: open the packet page with a receipt of this run).
async function scanPage(browser, pagePath, size, options = {}) {
  const ready = options.ready || readySignFor(pagePath);
  let url = new URL(pagePath, SITE_URL).href;
  const context = await newVisitor(browser, size.options);
  const page = await context.newPage();

  // Notes about anything that went wrong while the page loaded (for example a
  // missing data file). These do not fail the check by themselves, but they
  // help explain the results.
  const notes = [];
  page.on("pageerror", (error) => notes.push(`Script error: ${error.message}`));
  page.on("requestfailed", (request) => notes.push(`Could not load ${request.url()}`));
  page.on("response", (response) => {
    if (response.status() >= 400) notes.push(`HTTP ${response.status()} for ${response.url()}`);
  });
  const pythonRequests = [];
  page.on("request", (request) => {
    if (PYTHON_FILES.test(new URL(request.url()).pathname)) pythonRequests.push(request.url());
  });

  const result = { page: options.label || pagePath, url, screen: size.name, width: size.options.viewport.width };
  try {
    // The review packet draws one run, carried in its address after "#r=".
    // The receipt is made in the browser by the site's own code.
    if (options.receiptRun) {
      url = new URL(`${pagePath}#r=${await receiptFor(context, options.receiptRun)}`, SITE_URL).href;
      result.url = url;
    }

    // Step 3: the whole wait, from opening the page, is capped at
    // READY_TIMEOUT_MS (60 seconds unless changed).
    const deadline = Date.now() + READY_TIMEOUT_MS;
    const timeLeft = () => Math.max(1, deadline - Date.now()); // 0 would mean "wait forever"

    const response = await page.goto(url, { waitUntil: "load", timeout: READY_TIMEOUT_MS });
    result.http_status = response ? response.status() : null;
    if (!response || !response.ok()) {
      throw new Error(`the page did not open (HTTP status ${result.http_status})`);
    }

    // Wait, at the same time, for both of these (each gives up at the deadline):
    //   - "network idle": no downloads for half a second (data files,
    //     Pyodide and its packages), and
    //   - the page's ready sign: an element with id="app-ready", which the
    //     page adds when it has finished setting itself up (Drawdown has
    //     signs of its own, see readySignFor).
    const [idle, isReady] = await Promise.allSettled([
      page.waitForLoadState("networkidle", { timeout: timeLeft() }),
      waitForSign(page, ready, timeLeft()),
    ]);
    result.network_idle = idle.status === "fulfilled";
    result.app_ready = isReady.status === "fulfilled";
    if (!result.app_ready) {
      notes.push(`No sign of being ready (${ready.words}) within ${READY_TIMEOUT_MS / 1000} seconds; tested the page as it was.`);
    }
    // Screens that draw after their data arrives (Drawdown) get one more
    // moment, so the scan sees the finished screen.
    if (ready.settleMs) await page.waitForTimeout(ready.settleMs);
    // The saved agreement must keep the agreement box closed. If it is open,
    // the page would be tested under the box, so this counts as a failure.
    if (await agreementShowing(page)) {
      throw new Error(`the agreement box was still open although the browser held the saved agreement (localStorage "${AGREEMENT_KEY}" = "${AGREEMENT_VERSION}")`);
    }
    // The packet page must show the run, not "This packet cannot be shown".
    if (options.receiptRun) {
      const problem = await page.evaluate(() => document.querySelector(".packet-problem")?.textContent || "");
      if (problem) throw new Error(`the review packet could not show the sample run: ${problem.trim().replace(/\s+/g, " ")}`);
    }
    // The Site survey tab: also wait for the Python engine to finish starting.
    if (pagePath === PYTHON_TAB) {
      await page.waitForFunction(
        () => !/^Starting/.test(document.getElementById("engine-status")?.textContent || "Starting"),
        null, { timeout: timeLeft() },
      ).catch(() => notes.push("The analysis engine had not finished starting; tested the tab as it was."));
    }

    // The "Install app" button (index.html) appears only when the browser
    // offers to install the hub, which this test browser does not do. Show
    // it, so it is tested with the rest of the page. (On phone widths the
    // page's styles keep it hidden.)
    await page.evaluate(() => {
      const button = document.getElementById("install-app");
      if (button) button.hidden = false;
    });

    // Step 4: run axe-core.
    const axe = await new AxeBuilder({ page })
      .options({ runOnly: { type: "tag", values: RULE_GROUPS }, rules: RULES_SWITCHED_ON })
      .analyze();
    result.axe_version = axe.testEngine.version;
    result.violations = axe.violations; // problems: these fail the check
    result.needs_review = axe.incomplete; // axe could not decide: a person should look
    result.rules_passed = axe.passes.map((rule) => rule.id);
    result.rules_not_applicable = axe.inapplicable.map((rule) => rule.id);
    if (pagePath !== PYTHON_TAB && pythonRequests.length > 0) {
      result.error = `downloaded the Python engine, which only the Site survey tab may load (${pythonRequests[0]})`;
    }
  } catch (error) {
    // A page that cannot be opened or tested counts as a failure.
    result.error = String(error.message || error);
  } finally {
    result.notes = notes;
    await context.close();
  }
  return result;
}


// ---- 4b. The Site survey with results -------------------------------------------
// Most survey tables only appear after a survey runs. This opens the Site
// survey tab and, in one browser tab (each step's page is scanned):
//   1. runs the sample site (which calls the live public data services)
//      and scans the tab with its results, then the printable report;
//   2. back on the tab, fills in a fuller scenario: another withdrawal
//      point, an end use outside Missouri and the drawdown screening, and
//      scans the filled-in form;
//   3. runs it and scans the tab with every report section (drawdown on),
//      then the printable report with the drawdown screening;
//   4. saves the survey to a file, opens that file again (the survey runs
//      again and shows "What changed since this survey was saved") and
//      scans the tab with the comparison.

const SURVEY_TIMEOUT_MS = 120000;
// The fuller scenario: a point beside the Missouri River in Clay County, a
// second withdrawal point, and an end use near Wichita, Kansas.
const SCENARIO = { lat: "39.1269", lon: "-94.4653", extraLat: "39.1500", extraLon: "-94.4000", endLat: "37.6872", endLon: "-97.3301" };

async function axeScan(page) {
  const axe = await new AxeBuilder({ page })
    .options({ runOnly: { type: "tag", values: RULE_GROUPS }, rules: RULES_SWITCHED_ON })
    .analyze();
  return {
    axe_version: axe.testEngine.version,
    violations: axe.violations,
    needs_review: axe.incomplete,
    rules_passed: axe.passes.map((rule) => rule.id),
    rules_not_applicable: axe.inapplicable.map((rule) => rule.id),
  };
}

async function scanSurveyResults(browser, size) {
  const context = await newVisitor(browser, { ...size.options, acceptDownloads: true });
  const page = await context.newPage();
  const notes = [];
  page.on("pageerror", (error) => notes.push(`Script error: ${error.message}`));
  const steps = [
    [`${PYTHON_TAB} (after the sample survey)`, PYTHON_TAB],
    ["report.html (with the sample report)", "report.html"],
    [`${PYTHON_TAB} (scenario form filled in: second withdrawal point, end use, drawdown on)`, PYTHON_TAB],
    [`${PYTHON_TAB} (after the scenario survey, drawdown screening on)`, PYTHON_TAB],
    ["report.html (scenario report, drawdown screening on)", "report.html"],
    [`${PYTHON_TAB} (saved survey opened and run again, with what changed)`, PYTHON_TAB],
  ];
  const results = steps.map(([label, path]) => ({ page: label, url: new URL(path, SITE_URL).href, screen: size.name, width: size.options.viewport.width, notes }));
  let step = 0;
  const scanStep = async () => { Object.assign(results[step], await axeScan(page)); step += 1; };
  try {
    // 1. The sample survey and its printable report.
    await page.goto(new URL(PYTHON_TAB, SITE_URL).href, { waitUntil: "load", timeout: READY_TIMEOUT_MS });
    await page.waitForSelector("text=Ready. The analysis runs in your browser.", { timeout: READY_TIMEOUT_MS });
    await page.click("#sample");
    await page.click("#run");
    await page.waitForSelector("#report:not([hidden])", { timeout: SURVEY_TIMEOUT_MS });
    await scanStep();
    await page.click("#open-print");
    await page.waitForSelector(".report-group", { timeout: READY_TIMEOUT_MS });
    await scanStep();

    // 2. The fuller scenario, filled in (the tab shows the last survey again
    //    first, with the form folded: "Edit the scenario" opens it).
    await page.goto(new URL(PYTHON_TAB, SITE_URL).href, { waitUntil: "load", timeout: READY_TIMEOUT_MS });
    await page.waitForSelector("#report:not([hidden])", { timeout: READY_TIMEOUT_MS });
    await page.click("#edit-scenario");
    await page.fill("#lat", SCENARIO.lat);
    await page.fill("#lon", SCENARIO.lon);
    await page.click("#add-point");
    await page.fill("#extra-0-lat", SCENARIO.extraLat);
    await page.fill("#extra-0-lon", SCENARIO.extraLon);
    await page.fill("#end-lat", SCENARIO.endLat);
    await page.fill("#end-lon", SCENARIO.endLon);
    await page.fill("#end-desc", "Example end use outside Missouri");
    await page.check("#drawdown");
    await scanStep();

    // 3. Run it: every section, with the drawdown screening; then the report.
    await page.click("#run");
    await page.waitForSelector("#report:not([hidden]) .report-group--drawdown", { timeout: SURVEY_TIMEOUT_MS });
    await scanStep();
    await page.click("#open-print");
    await page.waitForSelector(".report-group--drawdown", { timeout: READY_TIMEOUT_MS });
    await scanStep();

    // 4. Save the survey to a file, open it again and scan the comparison.
    await page.goto(new URL(PYTHON_TAB, SITE_URL).href, { waitUntil: "load", timeout: READY_TIMEOUT_MS });
    await page.waitForSelector("#report:not([hidden])", { timeout: READY_TIMEOUT_MS });
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: READY_TIMEOUT_MS }),
      page.click("text=Save this survey to a file"),
    ]);
    const saved = join(tmpdir(), `wdh-scan-${size.name}-${Date.now()}.json`);
    await download.saveAs(saved);
    // "Open a saved survey" is at the top of the scenario form (open it first).
    await page.click("#edit-scenario");
    await page.setInputFiles("#open-saved input[type=file]", saved);
    await page.waitForSelector(".report-group--compare", { timeout: SURVEY_TIMEOUT_MS });
    await scanStep();
  } catch (error) {
    for (const r of results) if (!r.violations) r.error = String(error.message || error);
  } finally {
    await context.close();
  }
  return results;
}

// ---- 4c. The graphics test page ---------------------------------------------------
// The report graphics (js/graphics.js) and saved surveys (js/reviews.js) are
// drawn on a test page kept in fixtures/, not in the website. The browser is
// handed that page, its script and its test data as if they sat in site/, so
// the site's own styles, fonts and scripts load beside it from the server.

const FIXTURE_DIR = join(here, "fixtures");
const FIXTURE_FILES = {
  "graphics-fixture.html": "text/html; charset=utf-8",
  "graphics-fixture.js": "text/javascript; charset=utf-8",
  "graphics-fixture.json": "application/json; charset=utf-8",
};

async function scanGraphicsFixture(browser, size) {
  const context = await newVisitor(browser, size.options);
  for (const [name, type] of Object.entries(FIXTURE_FILES)) {
    await context.route(new URL(name, SITE_URL).href + "*", (route) =>
      route.fulfill({ status: 200, contentType: type, body: readFileSync(join(FIXTURE_DIR, name)) }));
  }
  const page = await context.newPage();
  const notes = [];
  page.on("pageerror", (error) => notes.push(`Script error: ${error.message}`));
  const url = new URL("graphics-fixture.html", SITE_URL).href;
  const result = { page: "graphics test page (fixtures/graphics-fixture.html)", url, screen: size.name, width: size.options.viewport.width, notes };
  try {
    await page.goto(url, { waitUntil: "load", timeout: READY_TIMEOUT_MS });
    await page.waitForSelector("#app-ready", { state: "attached", timeout: READY_TIMEOUT_MS });
    Object.assign(result, await axeScan(page));
  } catch (error) {
    result.error = String(error.message || error);
  } finally {
    await context.close();
  }
  return result;
}

// ---- 4d. Drawdown, the review packet and the methods page, desktop and phone --
// Drawdown (drawdown/index.html) is a page of its own with
// screens chosen by the part of the address after "#": the statewide screen
// (#/), a site result (#/site?...) and that site's printable report
// (#/report?...). Each screen marks itself when it has drawn; the scan waits
// for that mark (at most 60 seconds) and then tests the screen. The site and
// report use the Vernon County case of the project's golden cases (38.0191,
// -94.2937, a 1,050 ft well, 1,000,000 gallons a day for 180 days), the
// tool's own short address names (js/store.js).
const VERNON_CASE = "lat=38.0191&lon=-94.2937&depth=1050&rate=1000000&days=180";

// A drawdown run for the review packet, in the run format of
// site/packet/receipt.js. Sample inputs and results for this scan only: the
// packet page draws whatever the run in its receipt holds.
const SAMPLE_RUN = {
  kind: "drawdown",
  title: "Vernon County, 38.0191, -94.2937",
  made: "2026-12-30T12:00:00Z",
  engine_version: "sample",
  values_version: "sample",
  inputs: { lat: 38.0191, lon: -94.2937, depth_ft: 1050, rate_gpd: 1000000, days: 180, check_mi: 5 },
  results: {
    answer: "Water levels drop 1.8 feet 5 miles away after 180 days.",
    range: "The likely range is 0.25 to 5.1 feet.",
    at_mi: 5,
    drop: { p10: 0.25, p50: 1.8, p90: 5.1 },
  },
  data_dates: { grid: "2026-12-29" },
  sources: [],
};

// Each entry: page (address), label (the name in the results), ready (how
// the screen says it has drawn: a selector or a function run in the page,
// words for the notes, and settleMs, a short extra wait for drawing).
const PLATE8_PAGES = [
  {
    page: "drawdown/index.html",
    label: "drawdown/index.html (Drawdown, statewide screen)",
    ready: { sign: '#stage .screen-home[data-ready="yes"]', words: 'the statewide screen marked data-ready="yes"', settleMs: 500 },
  },
  {
    page: `drawdown/index.html#/site?${VERNON_CASE}`,
    label: "drawdown/index.html#/site (Drawdown, site result, Vernon County case)",
    ready: {
      // The line under the sentence is filled in when the result has arrived.
      sign: () => {
        const screen = document.querySelector("#stage .screen-site");
        const under = screen && screen.querySelector("#under");
        return Boolean(under && under.textContent.trim() && !screen.classList.contains("is-loading"));
      },
      words: "the site result drawn",
      settleMs: 1000,
    },
  },
  {
    page: `drawdown/index.html#/report?${VERNON_CASE}`,
    label: "drawdown/index.html#/report (Drawdown, report, Vernon County case)",
    ready: { sign: '#stage .screen-report[data-ready="yes"]', words: 'the report marked data-ready="yes"', settleMs: 500 },
  },
  {
    page: "packet/packet.html",
    label: "packet/packet.html (review packet of a sample drawdown run)",
    receiptRun: SAMPLE_RUN,
    ready: { sign: '#packet .packet-frame', words: "the packet drawn from its receipt" },
  },
  {
    page: "drawdown/methods.html",
    label: "drawdown/methods.html (methods and math)",
    ready: { sign: "main", words: "the page's main part" },
  },
];

// The receipt (the part after "#r=") for a run, made by the site's own
// packet/receipt.js in a page of the site, so it is exactly what the
// "Review packet" button makes.
async function receiptFor(context, run) {
  const page = await context.newPage();
  try {
    await page.goto(new URL("packet/packet.html", SITE_URL).href, { waitUntil: "load", timeout: READY_TIMEOUT_MS });
    return await page.evaluate(async (sample) => {
      const receipt = await import(new URL("receipt.js", window.location.href).href);
      return receipt.encodeRun(sample);
    }, run);
  } finally {
    await page.close();
  }
}

// The phone matters as much here: these screens fold into one column there.
const PLATE8_SIZES = [WIDE_SCREEN, SCREEN_SIZES.find((size) => size.name === "phone")];

async function scanPlate8(browser) {
  const results = [];
  for (const entry of PLATE8_PAGES) {
    for (const size of PLATE8_SIZES) results.push(await scanPage(browser, entry.page, size, entry));
  }
  return results;
}

// ---- 4e. The agreement box itself --------------------------------------------------
// A first visit to the hub at 1440 by 900, with no saved agreement: the box
// must open, and is tested by axe-core with the page behind it.
async function scanAgreementBox(browser) {
  const size = WIDE_SCREEN;
  const context = await newVisitor(browser, size.options, { agreed: false });
  const page = await context.newPage();
  const notes = [];
  page.on("pageerror", (error) => notes.push(`Script error: ${error.message}`));
  const url = new URL("index.html", SITE_URL).href;
  const result = { page: "index.html (first visit: the agreement box)", url, screen: size.name, width: size.options.viewport.width, notes };
  try {
    await page.goto(url, { waitUntil: "load", timeout: READY_TIMEOUT_MS });
    await page.waitForSelector("#agree-dialog[open]", { state: "visible", timeout: READY_TIMEOUT_MS });
    Object.assign(result, await axeScan(page));
  } catch (error) {
    result.error = `the agreement box did not open on a first visit (${String(error.message || error)})`;
  } finally {
    await context.close();
  }
  return result;
}

// ---- 5. Report --------------------------------------------------------------

function printResult(r) {
  const label = `${r.page} at ${r.screen} width (${r.width} px)`;
  if (r.error) {
    console.log(`FAIL  ${label}: could not be tested: ${r.error}`);
  } else {
    const places = r.violations.reduce((sum, v) => sum + v.nodes.length, 0);
    const status = r.violations.length === 0 ? "PASS" : "FAIL";
    console.log(
      `${status}  ${label}: ${r.violations.length} problem(s) in ${places} place(s); ` +
        `${r.rules_passed.length} rules passed; ${r.needs_review.length} item(s) for a person to review`,
    );
    for (const v of r.violations) {
      const wcag = criteriaOf(v.tags).join(", ") || "see link";
      console.log(`      [${v.impact}] ${v.id}: ${v.help} (WCAG ${wcag})`);
      console.log(`        How to fix: ${v.helpUrl}`);
      for (const node of v.nodes.slice(0, 10)) {
        console.log(`        Where: ${node.target.join(" ")}`);
      }
      if (v.nodes.length > 10) console.log(`        ...and ${v.nodes.length - 10} more (see the saved report)`);
    }
  }
  for (const note of r.notes) console.log(`      Note: ${note}`);
}

async function main() {
  if (!AGREEMENT_VERSION) {
    console.log("Could not read AGREEMENT_VERSION from site/js/draft.js, so the pages cannot be tested with the agreement accepted.");
    process.exit(1);
  }
  const files = findPages(SITE_DIR);
  if (files.length === 0) {
    console.log(`No .html pages found in ${SITE_DIR}.`);
    process.exit(1);
  }
  // index.html is tested once per tab; the other pages as they are.
  const tabs = tabAddresses();
  if (files.includes("index.html") && tabs.length === 0) {
    console.log("Could not find the tab bar (<nav aria-label=\"Hub sections\">) in site/index.html.");
    process.exit(1);
  }
  const pages = files.flatMap((file) => (file === "index.html" ? tabs : [file]));
  const wanted = (part) => WANTED_PARTS.includes(part);
  console.log(`Parts: ${WANTED_PARTS.join(", ")}. Agreement accepted as version ${AGREEMENT_VERSION}.`);
  if (wanted("pages")) {
    console.log(`Testing ${pages.length} page(s) and tab(s) at ${SCREEN_SIZES.length} screen sizes against ${SITE_URL}`);
  }
  if (wanted("plate8")) {
    console.log(`Testing ${PLATE8_PAGES.length} Drawdown, packet and methods page(s) at ${PLATE8_SIZES.map((size) => `${size.options.viewport.width} by ${size.options.viewport.height}`).join(" and ")}`);
  }
  console.log(`Rule groups: ${RULE_GROUPS.join(", ")}\n`);

  const browser = await chromium.launch();
  const results = [];
  const keep = (r) => { printResult(r); results.push(r); };
  if (wanted("pages")) {
    for (const pagePath of pages) {
      for (const size of SCREEN_SIZES) keep(await scanPage(browser, pagePath, size));
    }
  }
  if (wanted("survey")) {
    for (const size of SCREEN_SIZES) {
      for (const r of await scanSurveyResults(browser, size)) keep(r);
    }
  }
  if (wanted("graphics")) {
    for (const size of SCREEN_SIZES) keep(await scanGraphicsFixture(browser, size));
  }
  if (wanted("plate8")) {
    for (const r of await scanPlate8(browser)) keep(r);
  }
  if (wanted("agreement")) {
    keep(await scanAgreementBox(browser));
  }
  await browser.close();

  const failed = results.filter((r) => r.error || !r.violations || r.violations.length > 0);
  const report = {
    title: "Missouri Water Data Hub accessibility scan (axe-core)",
    standard: "WCAG 2.2 Level AA, plus WCAG 2.1 criterion 4.1.1",
    generated_utc: new Date().toISOString(),
    site_url: SITE_URL,
    rule_groups: RULE_GROUPS,
    parts: WANTED_PARTS,
    agreement_version: AGREEMENT_VERSION,
    tests_run: results.length,
    tests_failed: failed.length,
    results,
  };
  writeFileSync(REPORT_FILE, JSON.stringify(report, null, 2) + "\n");
  console.log(`\nSaved the full results to ${REPORT_FILE}`);

  if (failed.length > 0) {
    console.log(`${failed.length} of ${results.length} test(s) found problems. See the list above.`);
    process.exit(1);
  }
  console.log(`All ${results.length} test(s) passed: no accessibility problems found by axe-core.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
