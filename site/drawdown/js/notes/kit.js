// Small pieces shared by every page of "How this was made": the tabs, the review credit, the parts of a note, tables and
// source lists. Each returns HTML text. Every word that comes from a data file goes through safe() before it is shown.
import { safe } from "../lib/format.js";

/** Opens a data file once and keeps the answer. A file that fails is asked for again the next time. */
const kept = new Map();
export const open = (url) => { const k = String(url); if (!kept.has(k)) kept.set(k, fetch(k).then((r) => { if (!r.ok) throw new Error(`${k} did not open`); return r.json(); }).catch((e) => { kept.delete(k); throw e; })); return kept.get(k); };

/** The printable methods page for technical reviewers (site/drawdown/methods.html), beside drawdown/index.html. */
export const METHODS_PAGE = new URL("../../methods.html", import.meta.url).href;

/** The review credit, word for word as the brief gives it. It must stand on every notes page. */
export const REVIEWED = "reviewed by Missouri Geological Survey staff";

// The four tabs of the screen. The workbook tab names the workbook, never a person.
const TABS = [["", "From records to answer"], ["methods", "Methods, code by code"], ["workbook", "The DNR county workbook"], ["next", "What the public record leaves open"]];
const OUT = '<svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true"><path d="M4 2H10V8M10 2L2.5 9.5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';

/**
 * The top of every notes page: the four tabs, "Methods and math" and Print at the right, and one line under them that
 * says where the county values come from and who reviewed them.
 * page = the page shown ("" = the front, "workbook", a note id ...); tab = the tab to mark as current (defaults to page).
 * The line links to the part about the two value sources, except on the page that holds that part.
 */
export function nav(page, credit, tab = page) {
  const tabs = TABS.map(([to, name]) => `<a href="#/notes${to && "/" + to}"${to === tab ? ' aria-current="page"' : ""}>${name}</a>`).join("");
  const more = page === "workbook" ? "" : ` <a href="#/notes/workbook?at=two-sources">How the two value sources relate</a>`;
  return `<nav class="nt-tabs" aria-label="How this was made">${tabs}<span class="nt-out"><a class="nt-math" href="${METHODS_PAGE}">Methods and math ${OUT}</a><button type="button" class="plain nt-print">Print</button></span></nav>`
    + `<p class="nt-credit">${safe(credit)}${more}</p>`;
}

/** Paragraphs from a list of sentences. */
export const list = (items) => items.map((t) => `<p>${safe(t)}</p>`).join("");

/** One part of a note: its question at the left, the answer at the right. id lets another page link straight to it. */
export const part = (title, body, id = "") => `<section class="nt-part"${id ? ` id="${id}"` : ""}><h2>${title}</h2><div>${body}</div></section>`;

/** A table ruled between rows. The first cell of each row is its heading. Cells arrive as HTML already made safe. */
export const resultTable = (rows, heads, cls = "") => `<table class="nt-table${cls ? " " + cls : ""}"><thead><tr>${heads.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((v, i) => (i ? `<td data-head="${heads[i]}">${v}</td>` : `<th scope="row">${v}</th>`)).join("")}</tr>`).join("")}</tbody></table>`;

/** The sources of a note: title (linked when there is a link), date, and whether it was opened. */
export const sourceList = (sources) => `<ul class="nt-sources">${sources.map((s) => `<li><span>${s.link ? `<a href="${safe(s.link)}" rel="noopener" target="_blank">${safe(s.title)}</a>` : safe(s.title)}</span><span>${safe(s.date)}</span><span class="${s.read === "opened" ? "" : "nt-unread"}">${s.read === "opened" ? "Opened" : "Not opened"}</span></li>`).join("")}</ul>`;

/** The five-step list of every note, beside a note page. */
export const contents = (pages, notes, id) => `<nav class="nt-side" aria-label="All notes"><details open><summary>All notes</summary>${pages.steps.map((s) => `<h2>${safe(s.title)}</h2><ul>${notes.filter((n) => n.step === s.id).map((n) => `<li><a href="#/notes/${n.id}"${n.id === id ? ' aria-current="page"' : ""}>${safe(n.title)}</a></li>`).join("")}</ul>`).join("")}</details></nav>`;

/** Next and previous note at the foot of a note page. */
export const near = (before, after) => `<nav class="nt-near" aria-label="Next and previous note">${before ? `<a href="#/notes/${before.id}"><span>Before this</span>${safe(before.title)}</a>` : "<i></i>"}${after ? `<a href="#/notes/${after.id}"><span>After this</span>${safe(after.title)}</a>` : `<a href="#/notes/next"><span>After this</span>What the public record leaves open</a>`}</nav>`;

/** On a wide screen the list of notes stays open beside the page; on a narrow one it folds. Returns stop(). */
export function foldSide(el) {
  const wide = matchMedia("(min-width: 1080px)"), sides = el.querySelector(".nt-side details");
  if (!sides) return () => {};
  const fit = () => { sides.open = wide.matches; }; fit(); wide.addEventListener("change", fit);
  return () => wide.removeEventListener("change", fit);
}
