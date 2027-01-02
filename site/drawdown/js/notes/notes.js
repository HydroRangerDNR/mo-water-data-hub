// "How this was made": the front drawing, one page per note, the methods table, the DNR county workbook (with the review
// of December 30, 2026, rules A to I, the reproduction and the two value sources), the check of the workbook's draft, the
// separate science check, and what the public record leaves open.
// Addresses: #/notes, #/notes/<id>, #/notes/methods, #/notes/workbook, #/notes/audit, #/notes/review, #/notes/next.
// Words live in data/notes/*.json. Every page carries the review credit and the link to Methods and math (kit.js nav).
import { safe, feetShort } from "../lib/format.js";
import { rockSwatch } from "../lib/rocks.js";
import { plateTitle } from "../lib/screen.js";
import { showFigure } from "./figure.js";
import { showChain, valueWords } from "./chain.js";
import { open, nav, list, part, resultTable, sourceList, contents, near, foldSide } from "./kit.js";
import { workbookPage } from "./workbook.js";
import { countyComparison, comparisonResult } from "./values.js";

const file = (name) => new URL(`../../data/notes/${name}.json`, import.meta.url);
const idNow = () => (location.hash.match(/^#\/notes\/([\w-]+)/) ?? [])[1] ?? "";
const inside = () => /^#\/notes(\/|\?|$)/.test(location.hash) || !location.hash;

/** Front page: the whole chain as one drawing, then every test on one table. */
function front(el, { notes, pages, chain, credit }) {
  const rows = notes.map((n) => [`<a href="#/notes/${n.id}">${safe(n.title)}</a>`, safe(n.tested.head[0]), n.id === "workbook" ? '<span data-live="workbook">Working it out.</span>' : safe(n.tested.head[1])]);
  el.innerHTML = `${nav("", credit)}<header class="nt-head"><h1>How this was made</h1><p>${safe(pages.intro)}</p></header><div class="nt-chainbox"></div>
    <p class="nt-scale"><b>Figure 1.</b> A real slice of the map and real well logs, 79 miles from Greene County to Bates County by way of Dade, Cedar and Vernon. The well is an example, in Vernon County. The values labeled in the rock are the statewide map's. <span data-live="value"></span> Depth is drawn many times taller than distance, and one foot of drop is drawn as 55 feet of rock. At that scale the curve would run below the well, so it is cut off at the foot of the well. The water does not fall that far.</p>
    <section class="nt-check"><h2>A separate check, and what stays open</h2><p>${safe(pages.review.front)}</p><p><a href="#/notes/review">All 15 issues and what was done</a></p></section>
    <section class="nt-tested"><h2>What each test found</h2><p>Values were checked against wells, logs and tests the map had not seen. Formulas were checked against separate programs. Storage and leakage rates could not be tested this way, because well records do not measure them.</p>${resultTable(rows, ["Note", "What was checked", "Result"])}</section>`;
  // The workbook's line is worked out from the reviewed values file, so it can never disagree with the workbook page.
  countyComparison().then((c) => { const spot = el.querySelector('[data-live="workbook"]'); if (spot) spot.textContent = comparisonResult(c); });
  // The value behind the answer comes with the answer, from the values file (data/values/county_values.json).
  return showChain(el.querySelector(".nt-chainbox"), chain, pages, notes, (result) => { const spot = el.querySelector('[data-live="value"]'); if (spot) spot.textContent = valueWords(result); });
}

const EXTRA = { "river-edge": "riverbed" };            // a second, smaller figure inside "How we made it"

/** One note: its figure, then the six parts in the same order every time. */
function notePage(el, { notes, pages, credit }, note) {
  const i = notes.indexOf(note); let gone = false;
  el.innerHTML = `${nav(note.id, credit, "note")}<div class="nt-page">${contents(pages, notes, note.id)}<article><header class="nt-head"><h1>${safe(note.title)}</h1><p>${safe(note.one)}</p></header><div class="nt-figbox"></div>
    ${part("What it is", list(note.what))}${part("Why we need it", list(note.why))}${part("How we made it", list(note.how) + (EXTRA[note.id] ? '<div class="nt-figbox2"></div>' : ""))}
    ${part("How we tested it", list([note.tested.text]) + resultTable(note.tested.rows.map((r) => [safe(r.what), safe(r.got)]), ["What was checked", "Result"]))}
    ${part("Where not to rely on it", `<ul class="nt-limits">${note.limits.map((t) => `<li>${safe(t)}</li>`).join("")}</ul>`)}
    ${note.id === "measured" ? part("The 17 cases", '<div class="nt-cases"></div>') : ""}${part("Sources", sourceList(note.sources))}
    ${near(notes[i - 1], notes[i + 1])}</article></div>`;
  if (note.id === "measured") open(new URL("../../data/notes/fig/measured.json", import.meta.url)).then(({ cases }) => { const spot = el.querySelector(".nt-cases"); if (spot) spot.innerHTML = resultTable(cases.map((c) => [`${safe(c.place)}, ${safe(c.year)}`, `${safe(c.pumping)}. Read ${safe(c.where)}.`, `${safe(c.text)} ft`, `${feetShort(c.best)} ft (${feetShort(c.low)} to ${feetShort(c.high)})${c.inside ? "" : "<br><b>Outside</b>"}`, safe(c.how), `${safe(c.report)}, ${safe(c.page)}`]), ["Case", "Pumping", "Measured", "Tool, best (low to high)", "Part in the tool's values", "Report and page"]); }).catch(() => {});
  const unfold = foldSide(el), stops = [], keep = (s) => (gone ? s() : stops.push(s));
  showFigure(el.querySelector(".nt-figbox"), note.id, 1).then(keep); if (EXTRA[note.id]) showFigure(el.querySelector(".nt-figbox2"), EXTRA[note.id], 2).then(keep);
  return () => { gone = true; stops.forEach((s) => s()); unfold(); };
}

/** The workbook's method codes in plain words. */
function methods(el, { pages, notes, credit }) {
  const m = pages.methods, more = { B1: "leaky", B2: "storage", B3: "formulas", B4: "leaky", B5: "range", B6: "bootheel", A1: "river-edge", A2: "bootheel", A3: "stream-share", D1: "drift", D2: "drift" };
  el.innerHTML = `${nav("methods", credit)}<header class="nt-head"><h1>Methods, code by code</h1><p>${safe(m.intro)}</p></header><div class="nt-wide">${resultTable(m.rows.map((r) => [`<span class="nt-code">${r.code}</span><span class="nt-method">${safe(r.name)}<span class="nt-swatches" data-units="${r.units.join(" ")}"></span></span>`, safe(r.when), safe(r.workbook), safe(r.tool), `${safe(r.leaves)} <a href="#/notes/${more[r.code]}">${safe(notes.find((n) => n.id === more[r.code]).title)}</a>`]), ["Code", "When it is used", "In the DNR county workbook", "What the tool does", "What it leaves out"])}</div><p class="nt-after">${safe(m.after)}</p>`;
  for (const s of el.querySelectorAll(".nt-swatches")) s.append(...s.dataset.units.split(" ").map((u) => rockSwatch(u, 30, 14)));
}

/** The 15 issues the separate science check found, and what became of each. */
function review(el, { pages, credit }) {
  const r = pages.review; el.innerHTML = `${nav("review", credit, "")}<header class="nt-head"><h1>What the science check found</h1><p>${safe(r.intro)}</p></header><div class="nt-audit">${resultTable(r.rows.map((x) => x.map(safe)), ["Issue in the first version", "What was done", "Now"])}</div><p class="nt-back"><a href="#/notes/measured">Checked against real pumping</a></p>`;
}

/** What the check of the workbook's draft covered, sheet by sheet, as it was made before the review. */
function audit(el, { pages, credit }) {
  const d = pages.workbook.draft;
  el.innerHTML = `${nav("audit", credit, "workbook")}<header class="nt-head"><h1>What the check of the draft covered</h1><p>${safe(d.intro)}</p></header>
    <div class="nt-audit">${resultTable(d.covered.map((r) => [safe(r.sheet), safe(r.checked), safe(r.found)]), ["Sheet", "What was checked", "What we found"])}</div><p class="nt-after">${safe(d.not_covered)}</p>
    <div class="nt-drafts">${part("What held up in the draft", `<p>Every calculation we could run again came back the same. ${safe(d.audit)}</p>` + resultTable(d.held.map((r) => [safe(r.what), safe(r.got)]), ["What was checked", "Result"]))}
    ${part("Where the tool used a different input", `<p>The arithmetic was right in each case. The tool used a different input in these five places.</p>` + resultTable(d.look.map((r) => [safe(r.cell), safe(r.say), safe(r.tool)]), ["Where", "In the draft", "In the tool"]))}
    ${part("Where local well logs differed", `<p>${safe(d.logs)}</p>`)}</div>
    <p class="nt-back"><a href="#/notes/workbook">The reviewed workbook</a></p>`;
}

/** Open questions, widest first. */
function next(el, { pages, credit }) {
  const b = pages.better; el.innerHTML = `${nav("next", credit)}<header class="nt-head"><h1>What the public record leaves open</h1><p>${safe(b.intro)}</p></header><ol class="nt-better">${b.rows.map((r) => `<li><h2>${safe(r.title)}</h2><p>${safe(r.say)}</p><p class="nt-gain"><b>What it bears on:</b> ${safe(r.gain)}.</p></li>`).join("")}</ol>`;
}

// The pages that are not notes, with the browser tab's title for each.
const PAGES = { methods: [methods, "Methods, code by code"], next: [next, "What the public record leaves open"], review: [review, "What the science check found"], audit: [audit, "What the check of the draft covered"] };

/** Puts the screen in an element. Follows the address by itself while it is open. */
export function mount(el, ctx) {
  let stop = () => {}, gone = false, shown = null, data = null; el.classList.add("notes"); el.innerHTML = `<p class="nt-wait">Opening the notes.</p>`;
  const show = () => {
    if (gone || !data || !inside()) return; const id = idNow(); if (id === shown) return; const first = shown === null; shown = id; stop(); stop = () => {};
    const note = data.notes.find((n) => n.id === id); let title = "How this was made";
    if (note?.id === "workbook") { stop = workbookPage(el, data, note); title = data.pages.workbook.title; }
    else if (note) { stop = notePage(el, data, note); title = note.title; }
    else if (Object.hasOwn(PAGES, id)) { PAGES[id][0](el, data); title = PAGES[id][1]; }          // own pages only: "constructor" is not one
    else stop = front(el, data);
    document.title = plateTitle(title === "How this was made" ? title : `${title} | How this was made`); el.querySelector(".nt-print")?.addEventListener("click", () => print());
    const h = el.querySelector("h1"); h.tabIndex = -1; if (!first) { scrollTo(0, 0); h.focus({ preventScroll: true }); }
  };
  Promise.all([open(file("notes")), open(file("pages")), open(file("fig/chain"))]).then(([n, pages, chain]) => { data = { notes: n.notes, pages, chain, credit: pages.credit }; show(); }).catch((e) => { console.error(e); if (!gone) el.innerHTML = `<p class="nt-wait">The notes did not open. Check the connection, then reload this page.</p>`; });
  addEventListener("hashchange", show); addEventListener("popstate", show); const quiet = ctx?.store?.subscribe?.(show) ?? (() => {});
  return { unmount() { gone = true; stop(); quiet(); removeEventListener("hashchange", show); removeEventListener("popstate", show); el.classList.remove("notes"); el.innerHTML = ""; } };
}
