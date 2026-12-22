/*
  Checks the report graphics and the saved-surveys panel on the graphics
  test page (graphics-fixture.html, in this folder).

  What it does, at desktop width (1280 pixels), at phone width (390 pixels)
  and on paper (print styles, saved as a PDF):
    1. Opens the test page. The page is not part of the website, so this
       script hands it (and its script and test data) to the browser as if
       it sat in the site's top folder; everything else comes from the
       local web server, so the site's real styles, fonts and scripts load.
    2. Takes a picture of the whole page (and, for paper, saves a PDF).
    3. Tests the page with axe-core against WCAG 2.2 Level AA (the same
       rules as scan.mjs).
    4. Measures every label in every drawing and fails if any two overlap,
       if a label covers a symbol, or if a label runs off its drawing.
    5. Presses Tab through the page and fails if a button, link, file
       field or scrolling table cannot be reached with the keyboard.
    6. (Desktop only) Uses the saved-surveys panel: saves the test survey
       to a file, opens that file again, refuses a file that is not a
       saved survey, and deletes the entry from the recent list.
  It ends with an error if any check fails.

  To run it (from the top folder of the repository), first serve the site:
      python -m http.server 8000 --bind 127.0.0.1 --directory site
  then, in a second window:
      cd .github/a11y
      npm ci --ignore-scripts
      npx playwright install chromium
      node fixtures/graphics-check.mjs

  Optional settings (environment variables):
      SITE_URL    web address of the local server (default http://127.0.0.1:8000/)
      SHOTS_DIR   where to save the pictures and the PDF (default: a
                  "graphics-shots" folder in the computer's temporary folder)
*/

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { AxeBuilder } from "@axe-core/playwright";

const here = dirname(fileURLToPath(import.meta.url));
const SITE_URL = (process.env.SITE_URL || "http://127.0.0.1:8000/").replace(/\/?$/, "/");
const SHOTS_DIR = resolve(process.env.SHOTS_DIR || join(tmpdir(), "graphics-shots"));
const PAGE = "graphics-fixture.html";
const RULE_GROUPS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "wcag411"];
const RULES_SWITCHED_ON = { "duplicate-id": { enabled: true }, "duplicate-id-active": { enabled: true } };
const SIZES = [
  { name: "desktop", options: { viewport: { width: 1280, height: 900 } } },
  { name: "phone", options: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } },
];

// The test page's own files, handed to the browser from this folder.
const FIXTURE_FILES = {
  "graphics-fixture.html": "text/html; charset=utf-8",
  "graphics-fixture.js": "text/javascript; charset=utf-8",
  "graphics-fixture.json": "application/json; charset=utf-8",
};
async function serveFixtures(context) {
  for (const [name, type] of Object.entries(FIXTURE_FILES)) {
    await context.route(new URL(name, SITE_URL).href + "*", (route) =>
      route.fulfill({ status: 200, contentType: type, body: readFileSync(join(here, name)) }));
  }
}

// ---- Step 4: labels that overlap, cover a symbol, or run off the drawing ----------
// Runs inside the page. Each label's box is the box its letters take: the
// browser's box for the text, trimmed to the letters' height (the browser's
// box includes the space above and below a line of text).
function findLabelProblems() {
  const problems = [];
  const svgs = [...document.querySelectorAll("svg.hg-svg")];
  for (const svg of svgs) {
    const fig = svg.closest("figure");
    const name = fig ? fig.querySelector(".hg-cap__title")?.textContent : "drawing";
    const frame = svg.getBoundingClientRect();
    const scale = frame.width / Number(svg.getAttribute("width"));
    const boxOf = (t) => {
      const r = t.getBoundingClientRect();
      const size = parseFloat(getComputedStyle(t).fontSize) * scale;
      const trim = Math.max(0, (r.height - 0.98 * size) / 2);
      return { x0: r.left, x1: r.right, y0: r.top + trim, y1: r.bottom - trim, text: t.textContent, inBar: t.classList.contains("hg-inbar") };
    };
    const labels = [...svg.querySelectorAll("text.hg-lbl")].map(boxOf);
    const marks = [...svg.querySelectorAll(".hg-mark")].map((m) => {
      const r = m.getBoundingClientRect();
      return { x0: r.left + 1, x1: r.right - 1, y0: r.top + 1, y1: r.bottom - 1, text: m.tagName };
    });
    const overlap = (a, b, tol = 0.5) => a.x0 < b.x1 - tol && a.x1 > b.x0 + tol && a.y0 < b.y1 - tol && a.y1 > b.y0 + tol;
    for (let i = 0; i < labels.length; i++) {
      const a = labels[i];
      if (a.x0 < frame.left - 1 || a.x1 > frame.right + 1 || a.y0 < frame.top - 1 || a.y1 > frame.bottom + 1) {
        problems.push(`${name}: "${a.text}" runs off the drawing`);
      }
      for (let j = i + 1; j < labels.length; j++) if (overlap(a, labels[j])) problems.push(`${name}: "${a.text}" overlaps "${labels[j].text}"`);
      // A count written inside its own bar (on a white plate) is meant to sit there.
      if (!a.inBar) for (const m of marks) if (overlap(a, m)) problems.push(`${name}: "${a.text}" covers a symbol`);
    }
  }
  return { drawings: svgs.length, labels: document.querySelectorAll("svg.hg-svg text.hg-lbl").length, problems };
}

// ---- Step 5: every control reachable with Tab ------------------------------------------
async function keyboardCheck(page) {
  const wanted = await page.evaluate(() => {
    const list = [...document.querySelectorAll("main a[href], main button, main input, main summary, main [tabindex='0']")]
      .filter((el) => !el.disabled && (el.checkVisibility ? el.checkVisibility() : el.getClientRects().length > 0));
    list.forEach((el, i) => el.setAttribute("data-kb", String(i)));
    return list.length;
  });
  const reached = new Set();
  await page.focus("body");
  for (let i = 0; i < wanted * 2 + 20 && reached.size < wanted; i++) {
    await page.keyboard.press("Tab");
    const id = await page.evaluate(() => document.activeElement?.getAttribute("data-kb"));
    if (id !== null && id !== undefined) reached.add(id);
  }
  const missed = await page.evaluate((got) => [...document.querySelectorAll("[data-kb]")]
    .filter((el) => !got.includes(el.getAttribute("data-kb")))
    .map((el) => `${el.tagName.toLowerCase()} "${(el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 50)}"`), [...reached]);
  return { wanted, reached: reached.size, missed };
}

// ---- Step 6: the saved-surveys panel works ------------------------------------------------
async function reviewsCheck(page) {
  const problems = [];
  // The panel's messages: news in its status line, problems in an alert
  // (role="alert") beside the file field or the buttons; read both.
  const status = { textContent: async () => (await page.locator(".hg-reviews__status, .hg-reviews__alert").allTextContents()).join(" ").trim() };
  const items = page.locator(".hg-recent__item");
  // Save: a file named water-data-hub-survey-<date>.json, and one entry in the recent list.
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("text=Save this survey to a file")]);
  const name = download.suggestedFilename();
  if (!/^water-data-hub-survey-\d{4}-\d{2}-\d{2}\.json$/.test(name)) problems.push(`saved file is named ${name}`);
  const saved = JSON.parse(readFileSync(await download.path(), "utf8"));
  if (saved.kind !== "mo-water-data-hub-survey" || saved.version !== 1) problems.push("saved file is not a review package");
  await page.waitForFunction(() => document.querySelectorAll(".hg-recent__item").length === 1).catch(() => problems.push("save did not add a recent entry"));
  // Open: a file that is not a survey is refused with a plain message; the saved file opens.
  const input = page.locator(".hg-reviews input[type=file]");
  await input.setInputFiles({ name: "notes.json", mimeType: "application/json", buffer: Buffer.from('{"kind":"something else","version":1}') });
  await page.waitForTimeout(150);
  if (!/not a saved Water Data Hub survey/.test(await status.textContent())) problems.push(`wrong-kind file message: ${await status.textContent()}`);
  // A file that cannot be opened is reported in an alert (read out at once).
  if (!/not a saved Water Data Hub survey/.test((await page.locator(".hg-reviews [role=alert]").allTextContents()).join(" "))) problems.push("the file-open problem is not in an alert");
  await input.setInputFiles({ name: "broken.json", mimeType: "application/json", buffer: Buffer.from("{not json") });
  await page.waitForTimeout(150);
  if (!/could not be read/.test(await status.textContent())) problems.push(`broken file message: ${await status.textContent()}`);
  await input.setInputFiles({ name, mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ ...saved, version: 2 })) });
  await page.waitForTimeout(150);
  if (!/newer file format/.test(await status.textContent())) problems.push(`newer version message: ${await status.textContent()}`);
  await input.setInputFiles({ name, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(saved)) });
  await page.waitForTimeout(150);
  if (!/^Opened the survey saved/.test(await status.textContent())) problems.push(`opening the saved file: ${await status.textContent()}`);
  if (await items.count() !== 1) problems.push("opening the same survey again made a second recent entry");
  // The panel with an entry in its recent list passes axe too.
  const axe = await axeScan(page);
  for (const v of axe.violations) problems.push(`axe with a recent entry: ${v.id}: ${v.help}`);
  // Delete it with the keyboard: focus moves somewhere sensible (not lost to the page).
  await page.focus(".hg-recent__delete");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelectorAll(".hg-recent__item").length === 0).catch(() => problems.push("delete did not empty the list"));
  const focused = await page.evaluate(() => document.activeElement && document.activeElement !== document.body);
  if (!focused) problems.push("focus was lost after deleting");
  return problems;
}

async function axeScan(page) {
  const axe = await new AxeBuilder({ page }).options({ runOnly: { type: "tag", values: RULE_GROUPS }, rules: RULES_SWITCHED_ON }).analyze();
  return { violations: axe.violations, passes: axe.passes.length, review: axe.incomplete.length };
}

async function main() {
  mkdirSync(SHOTS_DIR, { recursive: true });
  const browser = await chromium.launch();
  const results = [];
  let failed = 0;
  for (const size of SIZES) {
    const context = await browser.newContext(size.options);
    await serveFixtures(context);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(new URL(PAGE, SITE_URL).href, { waitUntil: "load" });
    await page.waitForSelector("#app-ready", { state: "attached", timeout: 30000 });
    await page.waitForTimeout(300);
    const shot = join(SHOTS_DIR, `graphics-${size.name}.png`);
    await page.screenshot({ path: shot, fullPage: true });
    // One picture per drawing too, named by its kind (border, profile, flow, ...).
    const figures = page.locator("figure.hg-figure");
    for (let i = 0; i < await figures.count(); i++) {
      const kind = (await figures.nth(i).getAttribute("class")).match(/hg-figure--(\w+)/)[1];
      await figures.nth(i).locator(".hg-plot").screenshot({ path: join(SHOTS_DIR, `graphics-${size.name}-${i + 1}-${kind}.png`) });
    }
    const axe = await axeScan(page);
    const labels = await page.evaluate(findLabelProblems);
    const keys = await keyboardCheck(page);
    const reviews = size.name === "desktop" ? await reviewsCheck(page) : [];
    const r = { screen: size.name, errors, axe: axe.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`), labels, keys, reviews, shot };
    results.push(r);
    // On paper: print styles, drawings laid out for the page width, then a PDF.
    if (size.name === "desktop") {
      await page.emulateMedia({ media: "print" });
      await page.evaluate(() => window.HubGraphics.layoutForPrint());
      await page.waitForTimeout(200);
      const printLabels = await page.evaluate(findLabelProblems);
      const pdf = join(SHOTS_DIR, "graphics-print.pdf");
      await page.pdf({ path: pdf, format: "Letter", margin: { top: "0.6in", bottom: "0.6in", left: "0.6in", right: "0.6in" }, printBackground: true, tagged: true });
      results.push({ screen: "print", errors: [], axe: [], labels: printLabels, keys: { wanted: 0, reached: 0, missed: [] }, reviews: [], shot: pdf });
    }
    await context.close();
  }
  await browser.close();
  for (const r of results) {
    const bad = r.errors.length + r.axe.length + r.labels.problems.length + r.keys.missed.length + r.reviews.length;
    if (bad) failed += 1;
    console.log(`${bad ? "FAIL" : "PASS"}  ${r.screen}: ${r.labels.drawings} drawings, ${r.labels.labels} labels, ` +
      `${r.labels.problems.length} label problem(s); axe ${r.axe.length} problem(s); keyboard reached ${r.keys.reached} of ${r.keys.wanted}` +
      `${r.screen === "desktop" ? `; saved surveys ${r.reviews.length ? "FAILED" : "worked"}` : ""}; saved ${r.shot}`);
    for (const e of r.errors) console.log(`      Script error: ${e}`);
    for (const a of r.axe) console.log(`      axe: ${a}`);
    for (const p of r.labels.problems) console.log(`      Label: ${p}`);
    for (const m of r.keys.missed) console.log(`      Not reached with Tab: ${m}`);
    for (const m of r.reviews) console.log(`      Saved surveys: ${m}`);
  }
  writeFileSync(join(SHOTS_DIR, "graphics-check.json"), JSON.stringify(results, null, 2) + "\n");
  if (failed) { console.log(`${failed} of ${results.length} check(s) found problems.`); process.exit(1); }
  console.log(`All ${results.length} checks passed.`);
}

main().catch((error) => { console.error(error); process.exit(1); });
