// The report screen, in the look of the approved D1 mockup: a rail of choices at the left, and the printed sheets themselves at the
// right, shown at their real size (8.5 by 11 inches). What is on screen is what prints: printing moves these same sheets onto paper.
// Every sheet carries the draft sentence (sheet.js reads it from ../lib/draft.js). The sheets are built as soon as there is an answer,
// then built again as the slower pieces arrive: the background map, the cutaway and the longer questions.
import { sectionAt } from "../../engine/assess.js";
import { safe, whole } from "../lib/format.js";
import { photographBlock } from "./cutaway.js";
import { photograph, wellsWithin10, stateLines, writtenNotes, hindcastFile } from "./areamap.js";
import { buildPages, PRINT_MAP, PRINT_BLOCK } from "./pages.js";
import { BRIEF_MAP } from "./brief.js";
import { citationsFile } from "./methods.js";
import { askNext } from "./asked-next.js";
import { downloadCsv, downloadMethodCsv, downloadJson } from "./files.js";
import { mileWord } from "./words.js";
import { METHODS_PAGE } from "./public.js";
import { getFile } from "../store.js";
import { colophon } from "../lib/colophon.js";

const LONGEST_WAIT = 60000;                    // printing waits this long for the longer questions, then goes on with those that are ready
const KINDS = { brief: "One page, to hand out", short: "Short report, the main parts", full: "Full, with every well" };
const FRAME = `
<div class="desk">
  <div class="rail">
    <fieldset class="kinds"><legend>Printed report</legend>${Object.entries(KINDS).map(([value, label]) => `<label><input type="radio" name="kind" value="${value}"> ${label}</label>`).join("")}</fieldset>
    <p class="do"><button class="solid" data-do="print">Print one page</button><button class="line" data-do="csv">Wells, as a table (CSV)</button><button class="line" data-do="method-csv">Method results (CSV)</button><button class="line" data-do="json">Whole answer (JSON)</button></p>
    <p class="rnote" data-w="count">The sheet is shown at its printed size, 8.5 by 11 inches.</p>
    <p class="busy" role="status" aria-live="polite"></p>
    <p class="notice" role="status" data-w="notice"></p>
    <nav class="contents" aria-label="Sheets of this report" hidden><p class="nh">Sheet by sheet</p><ol></ol></nav>
    <p class="math"><a href="${safe(METHODS_PAGE)}">Methods and math</a> The equations, the rules and worked cases, for technical reviewers.</p>
  </div>
  <div class="sheets" role="region" aria-label="The report at its printed size"></div>
</div>
<p class="colophon" data-w="colophon"></p>`;

export function mount(el, { store, go }) {
  el.classList.add("report"); el.innerHTML = '<p class="wait" role="status">Reading the ground at this place.</p>';
  let r = null, ready = false, gone = false, kind = "brief", spotKey = "", paper = null, onPaper = false, later = 0, soon = 0;
  let wells = null, states = null, notes = null, hindcast = null, citations = null, next = null, asking = null, briefMap = null, printMap = null, block = null, noMap = false;
  const $ = (q) => el.querySelector(q), $$ = (q) => [...el.querySelectorAll(q)], quiet = matchMedia("(prefers-reduced-motion: reduce)");
  const site = () => store.get().site;

  /* ---- the frame: rail and sheet holder ---- */
  function open() {
    el.innerHTML = FRAME; ready = true;
    $$("[name=kind]").forEach((q) => { q.checked = q.value === kind; q.addEventListener("change", () => { kind = q.value; sayPrint(); compose(); preparing(); }); });
    sayPrint();
  }
  /** The big button names what will be printed. */
  const sayPrint = () => { $("[data-do=print]").textContent = kind === "brief" ? "Print one page" : "Print the report"; };
  const busy = (t) => { const b = $(".busy"); if (b && b.textContent !== t) b.textContent = t; };
  function clicked(e) {
    const act = e.target.closest("[data-do]")?.dataset.do, to = e.target.closest("[data-to]");
    if (act === "print") print(); else if (act === "csv") downloadCsv(r); else if (act === "method-csv") downloadMethodCsv(r); else if (act === "json") downloadJson(r);
    // Sheet links scroll inside the page; the address is not changed, so the screen stays the report.
    if (to) { e.preventDefault(); document.getElementById(to.dataset.to)?.scrollIntoView({ behavior: quiet.matches ? "auto" : "smooth", block: "start" }); }
  }

  /* ---- the sheets ---- */
  /** What the sheets are made from at this moment. Pieces still on their way are left out, and the sheets are built again when they come. */
  const given = () => ({ site: site(), sectionAt, map: kind === "brief" ? briefMap : printMap, wells, states, notes, hindcast, citations, next: next ?? (kind === "brief" ? [] : "waiting"), kind, cutaway: block?.of === r && block.done ? block : null, checkMile: store.get().checkMile, towns });
  // Towns for the names on the one-page map (data/places.json, the same list the site screen names towns from).
  let towns = null;
  getFile("data/places.json").then((p) => { if (gone) return; towns = p.rows.filter((q) => q[1] === "town").map(([name, , lat, lon, , size]) => ({ name, lat, lon, size: size || 0 })); if (r?.ok && ready) recompose(); }).catch(() => {});
  /** Builds the sheets for the chosen kind out of sight, then puts them in place of the old ones in one step, so the page never jumps. */
  function compose() {
    clearTimeout(soon); if (gone) return; if (!r?.ok) return trouble(); if (!ready) open(); if (onPaper) return;
    const holder = $(".sheets"), stage = document.createElement("div"); stage.className = "setting"; holder.append(stage);
    let made = null;
    try { made = buildPages(r, { ...given(), into: stage }); }
    catch (error) { console.error(error); stage.remove(); busy("The sheets could not be set for this answer."); return; }
    colophon($("[data-w=colophon]"), r);
    paper?.remove(); holder.append(made.paper); stage.remove(); paper = made.paper; el.dataset.sheets = made.sheets; el.dataset.kind = kind; el.dataset.builds = (+el.dataset.builds || 0) + 1;
    sayContents(made);
  }
  /** Builds again a moment later, once, however many pieces arrive together. */
  const recompose = () => { clearTimeout(soon); soon = setTimeout(() => !gone && compose(), 60); };
  /** The rail's count of sheets and, for the longer reports, a list of them by their first heading. */
  function sayContents(made) {
    const count = $("[data-w=count]"), many = made.sheets > 1, nav = $(".contents");
    count.textContent = many ? `${whole(made.sheets)} sheets, shown at their printed size, 8.5 by 11 inches.` : "The sheet is shown at its printed size, 8.5 by 11 inches.";
    nav.hidden = !many; if (!many) return;
    nav.querySelector("ol").innerHTML = (made.heads ?? []).map((t, i) => `<li><button class="plain" data-to="sheet-${i + 1}"><span class="no">${i + 1}</span> ${safe(t || `Sheet ${i + 1}`)}</button></li>`).join("");
  }
  function trouble() {
    const s = store.get(); ready = false; paper = null;
    el.innerHTML = `<div class="stop"><h1>${s.status === "loading" ? "Reading the ground at this place." : s.scenario.lat === null ? "No place is chosen yet." : "There is no answer for this well."}</h1><p>${safe(s.status === "loading" ? "" : s.message || r?.problems?.join(" ") || "Pick a place on the statewide map to make a report.")}</p>${s.status === "loading" ? "" : `<button class="solid">${s.scenario.lat === null ? "Open the statewide map" : "Change the well"}</button>`}</div>`;
    el.querySelector("button")?.addEventListener("click", () => go(s.scenario.lat === null ? "home" : "site"));
  }
  /** The notice the store keeps about an odd address, shown in the rail. */
  function sayNotice() { const n = $("[data-w=notice]"); if (n) n.textContent = [store.get().notice, noMap ? "There is no background map on this computer, so the maps show the wells and rings on plain paper." : ""].filter(Boolean).join(" "); }

  /* ---- the slower pieces ---- */
  /** Works out the longer questions for the present answer, once. Only the longer reports carry them. */
  function longer() {
    if (!r?.ok || gone) return Promise.resolve(); const of = r; if (asking?.of === of) return asking.wait;
    const s = store.get(), job = { of, wait: null }; asking = job;
    job.wait = askNext({ r: of, site: s.site, checkMile: s.checkMile, deep: s.deep ?? {}, alive: () => !gone && r === of }, { have: next ?? [], slow: true, tell: (got) => { if (r === of) { next = got; recompose(); } } })
      .then((got) => { if (!got || gone || r !== of) return; next = got; recompose(); }).catch((error) => { console.error(error); if (r === of) { next = []; recompose(); } });
    return job.wait;
  }
  /** Takes one picture of the map for paper and keeps it for as long as the place stays the same. */
  function mapPicture(kept, { W, H }, sharp, spot) {
    if (kept?.spot === spot) return kept;
    const mine = { spot, src: null };
    mine.wait = photograph(r.scenario, W, H, sharp).then((got) => { Object.assign(mine, got); if (spot === spotKey) recompose(); })
      .catch((error) => { console.error(error); if (spot === spotKey && !noMap) { noMap = true; sayNotice(); } });
    return mine;
  }
  /** Gets the pieces ready for the kind of report chosen. One page needs a small map; the longer ones a large map, the cutaway once per answer and the longer questions. */
  async function preparing(wait = false) {
    if (!r?.ok || gone) return; const spot = spotKey, mine = r, want = kind;
    if (want === "brief") { busy(briefMap?.src ? "" : "Drawing the map for the sheet."); briefMap = mapPicture(briefMap, BRIEF_MAP, 3.4, spot); await briefMap.wait; if (!gone && spot === spotKey && kind === want) busy(""); return; }
    busy("Drawing the map, the cutaway and the longer questions for the sheets.");
    printMap = mapPicture(printMap, PRINT_MAP, 2.75, spot);
    if (block?.of !== mine) {
      const job = { of: mine }; block = job;
      job.wait = photographBlock(mine, site(), PRINT_BLOCK.W, PRINT_BLOCK.H).then(async (got) => { if (!got) return; const i = new Image(); i.src = got.src; await i.decode(); Object.assign(job, got, { H: PRINT_BLOCK.H, done: true }); if (r === mine) recompose(); }).catch((error) => console.error(error));
    }
    const asked = longer(), all = Promise.all([printMap.wait, block.wait, asked]);
    await (wait ? Promise.race([all, new Promise((done) => setTimeout(done, LONGEST_WAIT))]) : all);
    if (!gone && spot === spotKey && kind === want) busy("");
  }

  /* ---- paper ---- */
  async function print() {
    if (!r?.ok) return; busy(kind === "brief" ? "Setting the page." : "Setting the sheets. This takes up to a minute.");
    await preparing(true); if (gone) return; next ??= []; compose(); busy(""); window.print();
  }
  // Printing shows only the sheets: they move to the top of the page for as long as the print lasts, then come back.
  function toPaper() { if (!paper || onPaper) return; onPaper = true; document.documentElement.classList.add("on-paper"); document.body.append(paper); }
  function offPaper() { if (!onPaper) return; onPaper = false; document.documentElement.classList.remove("on-paper"); if (paper && !gone) $(".sheets")?.append(paper); else paper?.remove(); }

  /* ---- the store ---- */
  function fresh() {
    const s = store.get(); if (r !== s.result) { next = null; asking = null; } r = s.result; if (!r) { trouble(); return; }
    const key = `${s.scenario.lat},${s.scenario.lon}`;
    if (key !== spotKey) {
      spotKey = key; briefMap = printMap = wells = null; noMap = false; el.dataset.ready = "no";
      // The files for this place come in together; the sheets are set at once with what is there, and again when the rest has come.
      Promise.all([wellsWithin10(s.scenario).then((x) => { if (key === spotKey) wells = x; }), states ? 0 : stateLines().then((x) => (states = x)), notes ? 0 : writtenNotes().then((x) => (notes = x)), hindcast ? 0 : hindcastFile().then((x) => (hindcast = x)), citations ? 0 : citationsFile().then((x) => (citations = x))])
        .catch((error) => console.error(error)).then(() => { if (gone || key !== spotKey) return; compose(); el.dataset.ready = "yes"; preparing(); });
    } else if (el.dataset.ready === "yes") { clearTimeout(later); later = setTimeout(() => !gone && preparing(), 600); }
    compose(); sayNotice();
  }
  const stop = store.subscribe((s, keys) => { if (gone) return; if (keys.some((k) => ["result", "status", "message", "site"].includes(k))) fresh(); else if (r?.ok && keys.includes("checkMile")) { next = null; asking = null; recompose(); } else if (keys.includes("notice")) sayNotice(); });
  el.addEventListener("click", clicked); addEventListener("beforeprint", toPaper); addEventListener("afterprint", offPaper);
  fresh();
  return { unmount() { gone = true; stop(); clearTimeout(later); clearTimeout(soon); offPaper(); paper?.remove(); removeEventListener("beforeprint", toPaper); removeEventListener("afterprint", offPaper); } };
}
export { mileWord };
