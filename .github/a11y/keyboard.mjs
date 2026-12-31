/*
  Keyboard-only test of the tabs and the site survey.

  A person who uses only a keyboard must be able to move between the tabs
  and run a whole survey. This script opens the main page and, using only
  the Tab key, typing and Enter (no mouse, no map):
    1. tabs through the tab bar and checks that every tab link is reached,
       in order, right after the "Skip to main content" link,
    2. opens the Site survey tab by pressing Enter on its link, and checks
       that the address, the marked tab and the focus (the tab's heading)
       all follow,
    3. records the order in which Tab moves through the scenario form
       ("The scenario") and, with "Change more" open, the rest of the form,
       and checks both follow the form's order,
    4. fills in a whole scenario with the keyboard: the sample site's
       latitude and longitude, "Add another withdrawal point" (Enter) and
       its latitude and longitude, an end use outside Missouri and its
       description (under "Change more", opened with Enter), one month of
       use cleared (Space), and section 7.4, drawdown, turned on (Space);
       then moves to "Run site survey" and presses Enter,
    5. checks that focus moves to the results and the report appears, with
       section 7.4 (drawdown), and that "Change more" still opens and
       closes with Enter,
    6. checks the printable report link can be reached with Tab, and that
       pressing Enter on it opens the printable report.
  Before step 1 it agrees to the first-visit agreement box with Enter on
  "I agree", the way a keyboard user would, and checks that the box closes.
  Any failure stops the check with exit code 1.

  Run (with the site served at SITE_URL): node keyboard.mjs
*/
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const SITE_URL = (process.env.SITE_URL || "http://127.0.0.1:8000/").replace(/\/?$/, "/");

// The plate index links, read from the tab bar in site/index.html, in page order. Plate 8 (drawdown/index.html) is a
// plain link to its own page, not a "#/" view, but it is a stop in the same Tab order.
const here = dirname(fileURLToPath(import.meta.url));
const indexHtml = readFileSync(resolve(here, "..", "..", "site", "index.html"), "utf8");
const navHtml = (indexHtml.match(/<nav[^>]*aria-label="Hub sections"[^>]*>([\s\S]*?)<\/nav>/) || [])[1] || "";
const TAB_ADDRESSES = [...navHtml.matchAll(/href="(#\/[^"?]+|drawdown\/index\.html)"/g)].map((m) => m[1]);

/* A short description of whatever has keyboard focus right now. */
async function focused(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return "(page)";
    const label = el.id && document.querySelector(`label[for="${el.id}"]`);
    const name = (label && label.textContent) || el.getAttribute("aria-label") || el.textContent || el.id;
    const href = el.tagName === "A" ? ` [${el.getAttribute("href")}]` : "";
    return `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}${href}: ${name.trim().replace(/\s+/g, " ").slice(0, 60)}`;
  });
}

/* Fails unless every id in expected has a stop in stops, in the same order. */
function checkOrder(stops, expected) {
  let position = -1;
  for (const id of expected) {
    const at = stops.findIndex((s) => s.includes(`${id}:`) || s.includes(`${id} `) || s.endsWith(id));
    if (at <= position) throw new Error(`Tab order problem: ${id} is missing or out of order.`);
    position = at;
  }
}

async function main() {
  if (TAB_ADDRESSES.length === 0) throw new Error("Could not find the tab bar in site/index.html.");
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(SITE_URL + "index.html", { waitUntil: "load" });
  await page.waitForSelector("#app-ready", { state: "attached", timeout: 60000 });

  // 0. A first visit opens the agreement box (site/js/agreement.js) with focus inside it. A keyboard user agrees with
  //    Enter on "I agree"; the box must close and hand focus back to the page, so step 1 starts from the top.
  const boxOpen = () => page.evaluate(() => Boolean(document.querySelector("#agree-dialog[open]")));
  if (await boxOpen()) {
    const where = await focused(page);
    if (!where.includes("I agree")) throw new Error(`The agreement box is open but focus is not on "I agree" (${where}).`);
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => !document.querySelector("#agree-dialog[open]"), null, { timeout: 5000 });
    console.log("Agreement box: agreed with Enter, box closed.");
    // Start the tab order from the top of the page, as a visitor arriving after agreeing would.
    await page.evaluate(() => { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); });
  }

  // 1. The skip link, then every tab link, in order.
  console.log("Tab order from the top of the page:");
  const top = [];
  for (let i = 0; i < TAB_ADDRESSES.length + 1; i += 1) {
    await page.keyboard.press("Tab");
    top.push(await focused(page));
    console.log(`  ${i + 1}. ${top[i]}`);
  }
  if (!top[0].includes("Skip to main content")) throw new Error("The first Tab stop is not the skip link.");
  TAB_ADDRESSES.forEach((address, i) => {
    if (!top[i + 1].includes(`[${address}]`)) throw new Error(`Tab bar problem: expected the ${address} link at stop ${i + 2}.`);
  });

  // 2. Open the Site survey tab with the keyboard: Shift+Tab back to its link, then Enter.
  let onSurveyLink = false;
  for (let i = 0; i < TAB_ADDRESSES.length && !onSurveyLink; i += 1) {
    await page.keyboard.press("Shift+Tab");
    onSurveyLink = (await focused(page)).includes("[#/survey]");
  }
  if (!onSurveyLink) throw new Error("The Site survey tab link could not be reached with the keyboard.");
  await page.keyboard.press("Enter");
  // Wait until the page has switched tabs (the address changes a moment
  // before the tab bar and focus are updated).
  await page.waitForFunction(() => location.hash === "#/survey"
    && document.querySelector('nav[aria-label="Hub sections"] a[aria-current="page"]')?.getAttribute("href") === "#/survey",
    null, { timeout: 10000 }).catch(() => {});
  const opened = await page.evaluate(() => ({
    current: document.querySelector('nav[aria-label="Hub sections"] a[aria-current="page"]')?.getAttribute("href"),
  }));
  const afterOpen = await focused(page);
  console.log(`Focus after opening the Site survey tab: ${afterOpen}`);
  if (opened.current !== "#/survey") throw new Error("The tab bar does not mark the Site survey tab as the current one.");
  if (!afterOpen.includes("Site survey") || !afterOpen.startsWith("h")) throw new Error("Focus did not move to the Site survey heading.");
  await page.waitForSelector("text=Ready. The analysis runs in your browser.", { timeout: 60000 });

  // 3. Tab order through the scenario form.
  console.log("Tab order in the Site survey tab:");
  const stops = [];
  for (let i = 0; i < 45; i += 1) {
    await page.keyboard.press("Tab");
    stops.push(await focused(page));
    console.log(`  ${i + 1}. ${stops[i]}`);
    if (stops[i].includes("#run")) break;
  }
  // Plate 7's scenario is a sentence whose blanks are fields, then the drawdown line, then "Change more" (closed).
  const expectedStart = ["#gpd", "#lat", "#lon", "#months-blank", "#radius", "#trace", "#pick", "#use-center", "#sample",
    "#drawdown", "#dd-depth", "#dd-days", "#edit-scenario", "#open-saved-toggle", "#run"];
  checkOrder(stops, expectedStart);

  /* Press Tab (or Shift+Tab) until the element with this id has focus. */
  async function tabTo(id, back = false, limit = 60) {
    for (let i = 0; i < limit; i += 1) {
      if (await page.evaluate((want) => document.activeElement && document.activeElement.id === want, id)) return;
      await page.keyboard.press(back ? "Shift+Tab" : "Tab");
    }
    if (!(await page.evaluate((want) => document.activeElement && document.activeElement.id === want, id))) {
      throw new Error(`${id} could not be reached with ${back ? "Shift+Tab" : "Tab"}.`);
    }
  }

  // 3b. "Change more" opens the rest of the scenario with Enter; its fields follow it in the Tab order.
  await tabTo("edit-scenario", true);
  await page.keyboard.press("Enter");
  const moreOpen = await page.evaluate(() => !document.getElementById("scenario-more").hidden
    && document.getElementById("edit-scenario").getAttribute("aria-expanded") === "true");
  if (!moreOpen) throw new Error('"Change more" did not open the rest of the scenario with Enter.');
  console.log('Tab order under "Change more":');
  const more = [];
  for (let i = 0; i < 45; i += 1) {
    await page.keyboard.press("Tab");
    more.push(await focused(page));
    console.log(`  ${i + 1}. ${more[i]}`);
    if (more[i].includes("#run")) break;
  }
  checkOrder(more, ["#add-point", "#end-lat", "#end-lon", "#end-pick", "#end-clear", "#end-desc", "#peak", "#month-1",
    "#month-12", "#months-all", "#source-type", "#transport", "#run"]);

  // 4. A whole scenario, with the keyboard only.
  await tabTo("lat", true, 80);
  await page.keyboard.type("39.13274");
  await page.keyboard.press("Tab");
  await page.keyboard.type("-94.43694");
  await tabTo("add-point");
  await page.keyboard.press("Enter");
  const afterAdd = await focused(page);
  console.log(`Focus after "Add another withdrawal point": ${afterAdd}`);
  if (!afterAdd.includes("#extra-0-lat")) throw new Error("Focus did not move to the new point's latitude.");
  await page.keyboard.type("39.1500");
  await page.keyboard.press("Tab");
  await page.keyboard.type("-94.4000");
  await tabTo("end-lat");
  await page.keyboard.type("37.6872");
  await page.keyboard.press("Tab");
  await page.keyboard.type("-97.3301");
  await tabTo("end-desc");
  await page.keyboard.type("Example end use outside Missouri");
  await tabTo("month-1");
  await page.keyboard.press("Space");  // clears January
  await tabTo("drawdown", true, 80);
  await page.keyboard.press("Space");  // turns section 7.4, drawdown, on
  const form = await page.evaluate(() => ({
    january: document.getElementById("month-1").checked,
    drawdown: document.getElementById("drawdown").checked,
    extra: document.getElementById("extra-0-lat").value,
    end: document.getElementById("end-lon").value,
  }));
  console.log(`Form filled by keyboard: ${JSON.stringify(form)}`);
  if (form.january || !form.drawdown || !form.extra || !form.end) throw new Error("The scenario form did not take the keyboard input.");
  await tabTo("run");
  await page.keyboard.press("Enter");

  // 5. The report appears, with the drawdown screening, and focus moves to the results heading.
  await page.waitForSelector("#report:not([hidden])", { timeout: 120000 });
  const afterRun = await focused(page);
  console.log(`Focus after the survey: ${afterRun}`);
  if (!afterRun.includes("#results")) throw new Error("Focus did not move to the results after the survey.");
  if (!(await page.$("#report .report-group--drawdown"))) throw new Error("Section 7.4, drawdown, is missing from the report.");
  console.log("The report has section 7.4, drawdown.");

  // 5b. "Change more" (Shift+Tab back from the results) closes and opens the rest of the scenario with Enter.
  await tabTo("edit-scenario", true, 80);
  const before = await page.evaluate(() => document.getElementById("edit-scenario").getAttribute("aria-expanded"));
  await page.keyboard.press("Enter");
  const after = await page.evaluate(() => ({ expanded: document.getElementById("edit-scenario").getAttribute("aria-expanded"),
    hidden: document.getElementById("scenario-more").hidden }));
  console.log(`"Change more" after the survey: aria-expanded ${before} -> ${after.expanded}`);
  if (after.expanded === before || after.hidden !== (after.expanded === "false")) throw new Error('"Change more" did not toggle with Enter after the survey.');

  // 6. The printable report link can be reached with Tab, and opens with Enter.
  let reached = false;
  for (let i = 0; i < 200 && !reached; i += 1) {
    await page.keyboard.press("Tab");
    reached = (await focused(page)).includes("#open-print");
  }
  if (!reached) throw new Error("The printable report link could not be reached with the Tab key.");
  console.log("Reached the printable report link with Tab.");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".report-group--drawdown", { timeout: 60000 });
  console.log("Opened the printable report with Enter (with section 7.4, drawdown).");

  await browser.close();
  console.log("PASS: the tabs can be used, and a whole scenario can be described and run, with the keyboard only.");
}

main().catch((error) => {
  console.error(`FAIL: ${error.message}`);
  process.exit(1);
});
