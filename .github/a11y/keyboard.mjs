/*
  Keyboard-only test of the site survey.

  A person who uses only a keyboard must be able to run a whole survey.
  This script opens the query page and, using only the Tab key, typing and
  Enter (no mouse, no map):
    1. records the order in which Tab moves through the page,
    2. types the sample site's latitude and longitude,
    3. presses Enter to run the survey,
    4. checks that focus moves to the results and the report appears,
    5. checks the printable report link can be reached with Tab.
  Any failure stops the check with exit code 1.

  Run (with the site served at SITE_URL): node keyboard.mjs
*/
import { chromium } from "playwright";

const SITE_URL = (process.env.SITE_URL || "http://127.0.0.1:8000/").replace(/\/?$/, "/");

/* A short description of whatever has keyboard focus right now. */
async function focused(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return "(page)";
    const label = el.id && document.querySelector(`label[for="${el.id}"]`);
    const name = (label && label.textContent) || el.getAttribute("aria-label") || el.textContent || el.id;
    return `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}: ${name.trim().replace(/\s+/g, " ").slice(0, 60)}`;
  });
}

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(SITE_URL + "index.html", { waitUntil: "load" });
  await page.waitForSelector("text=Ready. The analysis runs in your browser.", { timeout: 60000 });

  // 1. Tab order through the first stops of the page.
  console.log("Tab order:");
  const stops = [];
  for (let i = 0; i < 14; i += 1) {
    await page.keyboard.press("Tab");
    stops.push(await focused(page));
    console.log(`  ${i + 1}. ${stops[i]}`);
  }
  const expectedStart = ["#lat", "#lon", "#pick", "#use-center", "#sample", "#gpd", "#radius", "#trace", "#run"];
  let position = -1;
  for (const id of expectedStart) {
    const at = stops.findIndex((s) => s.includes(id));
    if (at <= position) throw new Error(`Tab order problem: ${id} is missing or out of order.`);
    position = at;
  }

  // 2 and 3. Type the site and press Enter, keyboard only.
  await page.focus("#lat");
  await page.keyboard.type("39.13274");
  await page.keyboard.press("Tab");
  await page.keyboard.type("-94.43694");
  await page.keyboard.press("Enter");

  // 4. The report appears and focus moves to the results heading.
  await page.waitForSelector("#report:not([hidden])", { timeout: 120000 });
  const afterRun = await focused(page);
  console.log(`Focus after the survey: ${afterRun}`);
  if (!afterRun.includes("#results")) throw new Error("Focus did not move to the results after the survey.");

  // 5. The printable report link can be reached with Tab.
  let reached = false;
  for (let i = 0; i < 60 && !reached; i += 1) {
    await page.keyboard.press("Tab");
    reached = (await focused(page)).includes("#open-print");
  }
  if (!reached) throw new Error("The printable report link could not be reached with the Tab key.");
  console.log("Reached the printable report link with Tab.");

  await browser.close();
  console.log("PASS: a full survey can be run with the keyboard only.");
}

main().catch((error) => {
  console.error(`FAIL: ${error.message}`);
  process.exit(1);
});
