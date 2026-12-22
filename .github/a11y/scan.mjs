/*
  Automatic accessibility scan of the Missouri Water Data Hub website.

  What it does, in order:
    1. Finds every web page (.html file) in the site/ folder, except the
       third-party libraries kept in site/vendor/. The main page,
       index.html, has tabs, each with its own address (index.html#/lakes
       and so on); every tab listed in its tab bar is tested as a page of
       its own.
    2. Opens each page or tab in a real web browser (Chromium, with no
       window on screen) twice: at desktop width (1280 pixels) and at phone
       width (390 pixels).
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

// ---- 1. Find the pages ------------------------------------------------------

// Every .html file under site/, in any sub-folder, except site/vendor/.
function findPages(folder) {
  const pages = [];
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const fullPath = join(folder, entry.name);
    if (entry.isDirectory()) {
      if (fullPath === join(SITE_DIR, "vendor")) continue; // third-party code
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

async function scanPage(browser, pagePath, size) {
  const url = new URL(pagePath, SITE_URL).href;
  const context = await browser.newContext(size.options);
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

  const result = { page: pagePath, url, screen: size.name, width: size.options.viewport.width };
  try {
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
    //   - an element with id="app-ready", which the page adds when it has
    //     finished setting itself up.
    const [idle, ready] = await Promise.allSettled([
      page.waitForLoadState("networkidle", { timeout: timeLeft() }),
      page.waitForSelector("#app-ready", { state: "attached", timeout: timeLeft() }),
    ]);
    result.network_idle = idle.status === "fulfilled";
    result.app_ready = ready.status === "fulfilled";
    if (!result.app_ready) {
      notes.push(`No element with id="app-ready" within ${READY_TIMEOUT_MS / 1000} seconds; tested the page as it was.`);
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
  const context = await browser.newContext({ ...size.options, acceptDownloads: true });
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
  const context = await browser.newContext(size.options);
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
  console.log(`Testing ${pages.length} page(s) and tab(s) at ${SCREEN_SIZES.length} screen sizes against ${SITE_URL}`);
  console.log(`Rule groups: ${RULE_GROUPS.join(", ")}\n`);

  const browser = await chromium.launch();
  const results = [];
  for (const pagePath of pages) {
    for (const size of SCREEN_SIZES) {
      const r = await scanPage(browser, pagePath, size);
      printResult(r);
      results.push(r);
    }
  }
  for (const size of SCREEN_SIZES) {
    for (const r of await scanSurveyResults(browser, size)) {
      printResult(r);
      results.push(r);
    }
  }
  for (const size of SCREEN_SIZES) {
    const r = await scanGraphicsFixture(browser, size);
    printResult(r);
    results.push(r);
  }
  await browser.close();

  const failed = results.filter((r) => r.error || r.violations.length > 0);
  const report = {
    title: "Missouri Water Data Hub accessibility scan (axe-core)",
    standard: "WCAG 2.2 Level AA, plus WCAG 2.1 criterion 4.1.1",
    generated_utc: new Date().toISOString(),
    site_url: SITE_URL,
    rule_groups: RULE_GROUPS,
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
