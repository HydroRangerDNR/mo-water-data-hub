/*
  Keyboard-only test of the tabs, the site survey, chosen records and
  Drawdown, and a check of the cards on the maps.

  Part "survey". A person who uses only a keyboard must be able to move between the tabs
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
  The first failure ends this part.

  The other three parts test the choices a visitor makes after a page opens,
  which the scan (scan.mjs) does not. Each lists every fault it finds:
    details   Drought and Lake groups, whose details are far from the table:
              Enter on a row puts the focus on the title of its details, in
              the window. Lakes, Streamflow and Groundwater, whose details
              are beside the map: the focus stays on the row, in the window,
              and the details are that row's.
    drawdown  This site (drawdown/index.html#/site): Enter on every button,
              one after another, leaves the focus on something that shows in
              the window, and so does Escape in a window it opened.
    cards     a click on each record in view opens a card that is whole
              inside the map's frame: the Overview's counties and gages and
              Drought's counties at desktop and phone width; lakes, gages
              and wells at phone width (on a wide screen they open no card).

  Any failure ends the check with exit code 1.

  Run (with the site served at SITE_URL): node keyboard.mjs
  KEYBOARD_PARTS runs only some parts, separated by commas (default: all of
  them, as on GitHub), for example KEYBOARD_PARTS=details,cards
*/
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const SITE_URL = (process.env.SITE_URL || "http://127.0.0.1:8000/").replace(/\/?$/, "/");

// The tab bar's links, read from the tab bar in site/index.html, in page order. Drawdown (drawdown/index.html) is a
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

// ---- Part "survey": the tabs, and a whole survey --------------------------------------------

async function surveyByKeyboard(browser) {
  if (TAB_ADDRESSES.length === 0) throw new Error("Could not find the tab bar in site/index.html.");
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
  // The scenario is a sentence whose blanks are fields, then the drawdown line, then "Change more" (closed).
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

  await page.close();
  console.log("PASS: the tabs can be used, and a whole scenario can be described and run, with the keyboard only.");
}

// ---- The parts on chosen records, Drawdown and the cards --------------------------------------

const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };
const LOAD_MS = 60000;

/* A page of a visitor who agreed in the first-visit box on an earlier page. */
async function agreedPage(browser, viewport) {
  const page = await (await browser.newContext({ viewport })).newPage();
  await page.goto(`${SITE_URL}index.html`);
  await page.waitForSelector("#agree-dialog[open]", { timeout: LOAD_MS });
  await page.keyboard.press("Enter");
  await page.waitForSelector("#agree-dialog[open]", { state: "detached", timeout: 5000 });
  return page;
}

/* Open a tab and wait until its records, which match `records`, are there. */
async function openTab(page, tab, records) {
  await page.goto("about:blank");   // so each tab opens afresh
  await page.goto(`${SITE_URL}index.html#/${tab}`);
  await page.waitForSelector(`#view-${tab} ${records}`, { state: "attached", timeout: LOAD_MS });
  await page.waitForSelector(`#view-${tab} [aria-busy="true"]`, { state: "detached", timeout: LOAD_MS });
  await page.waitForTimeout(500);   // the last symbols follow on the next frames
}

/* What has the focus, and whether a visitor can see it: inside the window (for a whole section of the page, its top), with nothing over it. */
const focusNow = (page) => page.evaluate(() => {
  const el = document.activeElement;
  if (!el || el === document.body) return { name: "nothing", seen: false };
  const box = el.getBoundingClientRect();
  const over = document.elementFromPoint(box.left + Math.min(box.width / 2, 40), box.top + Math.min(box.height / 2, 20));
  return {
    name: (el.getAttribute("aria-label") || el.textContent || el.id).trim().replace(/\s+/g, " ").slice(0, 60),
    title: /^H\d$/.test(el.tagName), at: Math.round(box.top),
    seen: el.checkVisibility() && box.top >= 0 && (el.tagName === "SECTION" ? box.top + 100 : box.bottom) <= window.innerHeight && Boolean(over) && (el.contains(over) || over.contains(el)),
  };
});

/* The focus once the page has settled: a smooth scroll gets up to 4 seconds to bring it into the window. */
async function settledFocus(page) {
  await page.waitForTimeout(600);
  let now = await focusNow(page);
  for (let i = 0; i < 20 && !now.seen; i += 1) {
    await page.waitForTimeout(200);
    now = await focusNow(page);
  }
  return now;
}

const placeOf = (now) => (now.name === "nothing" ? "the focus is lost" : `the focus is on "${now.name}", ${now.at} px down${now.seen ? "" : ", where it cannot be seen"}`);

async function chosenRecords(browser) {
  const faults = [];
  const tabs = [["drought", true], ["groups", true], ["lakes", false], ["streamflow", false], ["groundwater", false]];
  for (const size of [DESKTOP, PHONE]) {
    const page = await agreedPage(browser, size);
    for (const [tab, far] of tabs) {
      await openTab(page, tab, ".hub-row-button");
      const row = page.locator(`#view-${tab} .hub-row-button`).nth(4);
      const record = (await row.textContent()).trim().replace(/\s+/g, " ");
      await row.focus();
      await page.keyboard.press("Enter");
      const now = await settledFocus(page);
      const details = (await page.locator(`#${tab}-details-title`).textContent()).trim();
      const right = now.seen && now.title === far && now.name.startsWith(record) && details.startsWith(record);
      const words = `${tab} at ${size.width} px, Enter on ${record}`;
      if (right) console.log(`  ok    ${words}: the focus is on ${far ? "the title of its details" : "its row, with its details beside the map"}`);
      else faults.push(`${words}: ${placeOf(now)}${now.title ? "" : " (not a title)"}; the details are titled "${details}"`);
    }
    await page.context().close();
  }
  return faults;
}

// The Vernon County case of the golden cases, as in scan.mjs.
const THIS_SITE = "drawdown/index.html#/site?lat=38.0191&lon=-94.2937&depth=1050&rate=1000000&days=180";

/* Put the focus on the next button of This site that is not in `done`, and give what tells it from the others, or null.
   A button drawn again by the page is the same button, so they are told apart by their part of the page, id, kind and words
   (the rows of a table whose buttons say the same are tried once). */
const nextButton = (page, done) => page.evaluate((seen) => {
  // The well named in the answer is a link that works as a button.
  for (const el of document.querySelectorAll("#stage button, #closest a")) {
    if (!el.checkVisibility() || el.matches(":disabled, [aria-disabled=true]") || el.tabIndex < 0) continue;
    const part = el.closest("figure, section, nav, div[id]");
    const key = [part ? part.id : "", el.id || Object.keys(el.dataset).join(" "), el.getAttribute("aria-label") || el.textContent.trim().replace(/\s+/g, " ")].join(" | ");
    if (seen.includes(key)) continue;
    el.scrollIntoView({ block: "center", behavior: "instant" });
    el.focus({ preventScroll: true });
    return key;
  }
  return null;
}, done);

/* Wait until This site has stopped changing its height (at most 20 seconds). Its parts are drawn, and the years of
   pumping counted, as they come near the window, and that moves everything under them. */
async function stillPage(page) {
  for (let i = 0, same = 0, was = null; i < 100 && same < 2; i += 1) {
    const height = await page.evaluate(() => (/Counting/.test(document.querySelector(".yrs-more")?.textContent) ? "counting" : document.documentElement.scrollHeight));
    same = height === was && height !== "counting" ? same + 1 : 0;
    was = height;
    await page.waitForTimeout(200);
  }
}

async function drawdownButtons(browser) {
  const faults = [];
  const page = await agreedPage(browser, DESKTOP);
  await page.goto(`${SITE_URL}${THIS_SITE}`);
  await page.waitForSelector("#can:not(:empty)", { timeout: LOAD_MS });
  // Go down the page once, as a reader does, so the longer questions at its foot are drawn.
  for (const part of ["#ask-normal .up", "#ask-years .up", "#ask-elsewhere .up"]) {
    await page.locator(part).scrollIntoViewIfNeeded({ timeout: LOAD_MS });
    await page.waitForTimeout(800);
  }
  const done = [];
  while (done.length < 90) {
    let key = await nextButton(page, done);
    if (key === null) {   // the search for other spots may still be adding its answers, each with buttons of its own
      await page.waitForSelector("[data-do=stop]", { state: "hidden", timeout: LOAD_MS });
      key = await nextButton(page, done);
    }
    if (key === null) break;
    done.push(key);
    await page.keyboard.press("Shift");   // a reader's key press: the page stops keeping an earlier choice in view
    await stillPage(page);
    await page.evaluate(() => document.activeElement.scrollIntoView({ block: "center", behavior: "instant" }));
    await page.keyboard.press("Enter");
    let now = await settledFocus(page);
    if (!now.seen) faults.push(`Enter on [${key}]: ${placeOf(now)}`);
    if (await page.evaluate(() => Boolean(document.querySelector("dialog[open]")))) {
      await page.keyboard.press("Escape");
      now = await settledFocus(page);
      if (!now.seen) faults.push(`Escape from the window of [${key}]: ${placeOf(now)}`);
    }
  }
  console.log(`  ${done.length} buttons of This site pressed with Enter: ${done.map((key) => key.split(" | ")[2]).join("; ")}`);
  if (done.length < 25) faults.push(`only ${done.length} buttons were found; the page has more`);
  await page.context().close();
  return faults;
}

/* Runs in the page: click each record in view on this tab's map. Gives how many, and the cards that are not whole. */
function clickRecords(tab) {
  const map = document.querySelector(`#view-${tab} .leaflet-container`);
  const frame = map.getBoundingClientRect();
  const inside = (b) => b.left >= frame.left && b.top >= frame.top && b.right <= frame.right && b.bottom <= frame.bottom;
  const wrong = [];
  let count = 0;
  for (const symbol of [...map.querySelectorAll(".leaflet-interactive")]) {
    const box = symbol.getBoundingClientRect();
    const [x, y] = [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
    if (!box.width || x < frame.left || x > frame.right || y < frame.top || y > frame.bottom) continue;
    symbol.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: x, clientY: y }));
    const card = [...map.querySelectorAll(".leaflet-popup-content-wrapper")].at(-1);   // the one before may still be fading
    count += 1;
    if (!card) wrong.push("a record opened no card");
    else if (!inside(card.getBoundingClientRect())) wrong.push(card.querySelector("p, .leaflet-popup-content").textContent.trim().split(/\s{2,}/)[0].slice(0, 40));
  }
  return { count, wrong };
}

async function mapCards(browser) {
  const faults = [];
  const wide = [["overview", "drought"], ["overview", "streamflow"], ["drought"]];
  const narrow = [...wide, ["lakes"], ["streamflow"], ["groundwater"]];
  for (const [size, maps] of [[DESKTOP, wide], [PHONE, narrow]]) {
    const page = await agreedPage(browser, size);
    for (const [tab, layer] of maps) {
      await openTab(page, tab, ".leaflet-interactive");
      if (layer) {
        await page.selectOption("#ov-layer", layer);
        await page.waitForTimeout(1500);   // the layer's file, and its symbols
      }
      const { count, wrong } = await page.evaluate(clickRecords, tab);
      const words = `${tab}${layer ? `, ${layer}` : ""} at ${size.width} px: `;
      if (count < 10) faults.push(`${words}only ${count} records were found on the map`);
      else if (wrong.length) faults.push(`${words}${wrong.length} of ${count} cards are not whole inside the map (${wrong.slice(0, 3).join("; ")})`);
      else console.log(`  ok    ${words}${count} cards, each whole inside the map`);
    }
    await page.context().close();
  }
  return faults;
}

// ---- Run the parts --------------------------------------------------------------------------------

const PARTS = {
  survey: surveyByKeyboard,   // throws at the first fault; the others return a list
  details: chosenRecords,
  drawdown: drawdownButtons,
  cards: mapCards,
};

async function main() {
  const wanted = (process.env.KEYBOARD_PARTS || Object.keys(PARTS).join(",")).split(",").map((part) => part.trim());
  const unknown = wanted.filter((part) => !PARTS[part]);
  if (unknown.length) throw new Error(`Unknown part in KEYBOARD_PARTS: ${unknown.join(", ")}. The parts are: ${Object.keys(PARTS).join(", ")}.`);
  const browser = await chromium.launch();
  let failed = 0;
  for (const part of wanted) {
    const start = Date.now();
    console.log(`\nPart "${part}"`);
    const faults = (await PARTS[part](browser).catch((error) => [error.message])) || [];
    for (const fault of faults) console.log(`  FAIL  ${fault}`);
    console.log(`${faults.length ? "FAIL" : "PASS"}: part "${part}", ${Math.round((Date.now() - start) / 1000)} seconds`);
    failed += faults.length;
  }
  await browser.close();
  if (failed) throw new Error(`${failed} fault(s), listed above.`);
}

main().catch((error) => {
  console.error(`FAIL: ${error.message}`);
  process.exit(1);
});
