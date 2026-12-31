// What every printed sheet shares, whatever kind of report it belongs to: its size, the running head with the draft sentence,
// and the line that sends technical reviewers to the methods page. Used by pages.js (the longer reports) and brief.js (one page).
import { safe } from "../lib/format.js";
import { draftParts, METHODS_PAGE, shortAddress } from "./public.js";

// A letter sheet is 816 by 1056 CSS pixels; one pixel less keeps a rounding error from spilling a sheet onto a second page.
export const SHEET = { W: 816, H: 1055 };

/** The running head and the draft line, the same on every sheet of every kind of report. */
export function sheetHead(w) {
  const { stamp, rest } = draftParts();
  return `<header class="rh"><p><span class="pub">Missouri Water Data Hub</span> Drawdown screening sheet</p><p>${safe(w.where)}, Missouri</p></header>
  <p class="sdraft"><span class="stamp">${safe(stamp)}</span> ${safe(rest)}</p>`;
}
/** The line that sends technical reviewers to the methods page, printed with its full address. short = without saying what is on it, for the one-page foot. */
export const methodsLine = (short = false) => `<p class="math"><b>Methods and math</b>, for technical reviewers${short ? "" : ": the equations, the rules and worked cases"}, at <a href="${safe(METHODS_PAGE)}">${safe(shortAddress(METHODS_PAGE))}</a></p>`;
