// Builds the printed report: letter sheets composed one by one. A heading always stays with what follows it, a figure never splits,
// and the table of wells runs on with its heading repeated. The strip at the left edge is the rock under the well, deeper with every sheet.
// The same sheets are shown on screen at their printed size and printed as they are (report.js), so what the reader sees is what prints.
// Every sheet carries the running head, the draft sentence (from ../lib/draft.js, never retyped) and a foot with the settings and its number.
import { rockPattern } from "../lib/rocks.js";
import { safe } from "../lib/format.js";
import { parts, legendHtml } from "./parts.js";
import { overlay, layered, legend } from "./areamap.js";
import { buildBrief } from "./brief.js";
import { words } from "./words.js";
import { scrubNames, PUBLISHER } from "./public.js";
import { SHEET, sheetHead, methodsLine } from "./sheet.js";
import { methodStrip } from "./results.js";

export const PRINT_MAP = { W: 514, H: 560 }, PRINT_BLOCK = { W: 684, H: 256 };
const MAP_SHRINK = 110;                   // 560 to 450 px tall: the map's 11.5 px words are then 9.2 px, still 9 or more on paper
const make = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; };
/**
 * The first sheet: the finding in one sentence, the range, the county method's four numbers (worst case, central value with its
 * range, evidence rating, site test), the map, and beside the map's key, where the methods are written out. The rating is in
 * the four numbers, so the facts under them leave it out. The map's place is left empty: drawMap fills it.
 */
function firstSheet(r, w, { wells }, level = 0) {
  const facts = (level > 2 ? [] : level ? [w.many] : [w.many, w.many ? "" : `${w.wellHead}.`, w.solve]).filter(Boolean);
  return `<div class="first"><h1>${safe(w.finding).replace(/(lowers water )(.*?)( at | by well tests, or )/, "$1<b>$2</b>$3").replace(/( by well tests, or )(.*?)( by the )/, "$1<b>$2</b>$3").replace(/a [\d,]+-foot/, (t) => `<span class="one-line">${t}</span>`)}</h1><p class="ranges">${safe(w.ranges)}</p>${methodStrip(r, { size: level > 1 ? "short" : "full" })}
  <p class="hard">${safe(w.hardest)} ${safe(w.overLine)}</p>${w.after ? `<p class="hard">${safe(w.after)}</p>` : ""}
  ${facts.length ? `<ul class="facts">${facts.map((t) => `<li>${safe(t)}</li>`).join("")}</ul>` : ""}
  <div class="mapline"><div class="themap" style="width:${PRINT_MAP.W}px;height:${PRINT_MAP.H}px"></div><div class="aside"><h2>${safe(w.mapHead)}</h2>${legendHtml(r, legend(r, wells))}${methodsLine()}<p class="credit">Map: © OpenStreetMap contributors, USGS, Mapzen, U.S. Census Bureau</p></div></div></div>`;
}

/** The map on the first sheet. It has a mark for every well, and its box has a size of its own, so it changes no fit: it is drawn once, when the sheets are chosen. */
function drawMap(made, r, { map, wells, states }) {
  made.paper.querySelector(".first .themap").innerHTML = layered(map, overlay(r, { ...PRINT_MAP, wells, states, fs: 11.5 })); return made;
}

/**
 * Fills sheets with blocks, starting a new sheet whenever the next block does not fit.
 * given.into = the element the sheets are built in (on screen, the report's sheet holder). It must be laid out, because every fit is measured.
 */
export function buildPages(r, given) {
  if (given.kind === "brief") return onePage(r, given);
  // Set once with room and, when the last sheet is mostly empty, once a little closer; the closer one is kept only when it saves a sheet.
  const easy = setPages(r, given, false), last = easy.paper.lastElementChild.querySelector(".body"), end = last.lastElementChild;
  if (easy.sheets < 4 || !end || end.offsetTop + end.offsetHeight > last.clientHeight * 0.6) return done(drawMap(easy, r, given));
  easy.paper.remove(); const close = setPages(r, given, true); if (close.sheets < easy.sheets) return done(drawMap(close, r, given));
  close.paper.remove(); (given.into ?? document.body).append(easy.paper); return done(drawMap(easy, r, given));
}
/** The finished paper, with any staff name left in words from other files replaced. */
function done(made) { scrubNames(made.paper); return made; }
/** A new, empty holder for the sheets. */
function newPaper(given, tight = false) {
  const paper = document.createElement("div"); paper.id = "paper"; if (tight) paper.className = "tight"; paper.dataset.kind = given.kind;
  (given.into ?? document.body).append(paper); return paper;
}
/** The one-page brief on its own sheet. */
function onePage(r, given) {
  const paper = newPaper(given), made = buildBrief(r, words(r, given.checkMile), given, paper);
  paper.dataset.plan = JSON.stringify({ plan: made?.plan, strip: made?.strip, fits: made?.fits, side: made?.side, spare: made?.spare });
  return done({ paper, sheets: 1 });
}
function setPages(r, given, tight) {
  const { site, sectionAt, wells, notes, hindcast, checkMile, cutaway, citations, next } = given, full = given.kind === "full", paper = newPaper(given, tight);
  const { words: w, list } = parts(r, { site, sectionAt, W: 684, fs: 12.5, checkMile, notes, hindcast, full, cutaway, citations, next }), sheets = []; let body = null;
  const fresh = () => { const s = make(`<section class="sheet" aria-label="Report sheet"><svg class="strip" aria-hidden="true"></svg>${sheetHead(w)}<div class="body"></div><footer class="sfoot"><p class="foot-set"><b>Screening estimate.</b> ${safe(w.run)}. ${safe(w.settings)} ${safe(PUBLISHER)}.</p><p class="count"></p></footer></section>`); paper.append(s); sheets.push(s); body = s.querySelector(".body"); return body; };
  const spills = () => body.scrollHeight > body.clientHeight + 0.5;
  /** Puts one block down; moves it to a new sheet when it does not fit. */
  const place = (el) => { body.append(el); if (spills() && body.children.length > 1) { el.remove(); fresh().append(el); } return el; };
  // The first sheet, from roomy to tight: with the facts under the finding, then without them (the later sheets say them), then
  // with the county numbers in a few words, then without the note on many wells (the finding says it too). A long first page also draws the map a little smaller, the whole of it at one
  // scale, so no ring, name or north arrow is cut off; at most MAP_SHRINK px, so the map's words stay 9 px or more.
  fresh();
  for (let level = 0; level < 4; level++) { body.replaceChildren(make(firstSheet(r, w, { wells }, level))); if (body.scrollHeight - body.clientHeight <= MAP_SHRINK) break; }
  const over = Math.min(MAP_SHRINK, Math.ceil(body.scrollHeight - body.clientHeight)), frame = body.querySelector(".themap");
  if (over > 0) { const k = (PRINT_MAP.H - over) / PRINT_MAP.H; frame.style.width = Math.floor(PRINT_MAP.W * k) + "px"; frame.style.height = Math.floor(PRINT_MAP.H * k) + "px"; }
  fresh();
  let alone = false;
  for (const part of list) {
    // The appendices always start their own sheet, and the method results keep theirs to themselves.
    if (part.id === "every" || part.id === "drought" || alone) fresh();
    alone = part.id === "method";
    let head = `<h2>${safe(part.head)}</h2>`;
    for (const block of part.blocks) {
      if (block.table) { layTable({ cls: block.table, ...block }); continue; }
      // A block that opens with its own small heading leads into what follows it, so it is kept with a table that moves on.
      const el = make(`<div class="block b-${part.id}${head ? " start" : /^\s*<h3/.test(block) ? " lead" : ""}">${head}${block}</div>`); head = ""; place(el);
    }
  }
  /** A long table: as many rows as fit, then the same heading on the next sheet. */
  // again = the title the table carries on the sheets after its first (with ", continued"), when it differs from its title.
  function layTable({ cls, title, head, rows, fill = null, again = null }) {
    const shell = (more) => { const said = more ? `${again || title || "Every well on record"}, continued` : title; return make(`<div class="block ${cls}">${said ? `<h3>${said}</h3>` : ""}<table class="${cls}">${head}<tbody></tbody></table></div>`); };
    /** Starts a new sheet for the table. A short heading that would be left alone at the foot of the page goes with it. */
    const nextSheet = () => { const lead = body.lastElementChild, goes = ((lead?.classList.contains("start") && lead.offsetHeight < 150) || (lead?.classList.contains("lead") && lead.offsetHeight < 220)) && body.children.length > 1; fresh(); if (goes) body.append(lead); };
    let i = 0, more = false; const room = body.clientHeight - (body.lastElementChild ? body.lastElementChild.offsetTop + body.lastElementChild.offsetHeight : 0);
    // In the short report a table of wells takes the rows that fit on this sheet, at least 8, and its title says how many that is.
    if (fill) {
      const count = () => { const el = shell(false); el.querySelector("tbody").innerHTML = rows.join(""); body.append(el); const limit = body.getBoundingClientRect().bottom - 18, n = [...el.querySelectorAll("tbody tr")].filter((t) => t.getBoundingClientRect().bottom <= limit).length; el.remove(); return n; };
      let n = count(); if (n < Math.min(8, rows.length)) { nextSheet(); n = count(); } rows = rows.slice(0, n); title = fill(n);
    }
    if (!fill && room < 190) nextSheet();
    // A table that fits on one sheet is never split: it moves to the next sheet whole.
    const whole = shell(false); whole.querySelector("tbody").innerHTML = rows.slice(0, 70).join(""); body.append(whole); const tall = whole.offsetHeight, spilled = spills(); whole.remove();
    if (spilled && rows.length <= 24 && tall < body.clientHeight * 0.8 && body.children.length) nextSheet();
    while (i < rows.length) {
      const el = shell(more), tb = el.querySelector("tbody"); body.append(el); tb.innerHTML = rows.slice(i, i + 60).join("");
      const trs = [...tb.children], limit = body.getBoundingClientRect().bottom - 18; let fit = trs.findIndex((t) => t.getBoundingClientRect().bottom > limit); if (fit < 0) fit = trs.length;
      if (fit > 1 && fit < trs.length && trs[fit - 1].classList.contains("group")) fit--;            // no group heading alone at the foot
      if (fit < trs.length && rows.length - i - fit < 3) fit = Math.max(2, fit - 3);                // no lone rows at the top of the next sheet
      if (fit < 2 && fit < trs.length) { el.remove(); fresh(); continue; }
      trs.slice(fit).forEach((t) => t.remove()); i += fit; more = true; if (i < rows.length) fresh();
    }
  }
  // A sheet left with nothing on it (a part that moved on whole) is taken out before the sheets are counted.
  for (const s of sheets.splice(0)) { if (s.querySelector(".body").children.length) sheets.push(s); else s.remove(); }
  paintStrips(r, sheets);
  sheets.forEach((s, i) => { s.querySelector(".count").textContent = `Sheet ${i + 1} of ${sheets.length}`; s.setAttribute("aria-label", `Report sheet ${i + 1} of ${sheets.length}`); s.id = `sheet-${i + 1}`; });
  return { paper, sheets: sheets.length, heads: sheetLabels(sheets, list) };
}

/** A short name for what each sheet holds, from the parts that start on it, for the list beside the sheets. */
function sheetLabels(sheets, list) {
  const label = Object.fromEntries(list.map((q) => [q.id, q.label])); let last = "";
  return sheets.map((s, i) => {
    if (i === 0) { last = "The finding"; return "The finding and the map"; }
    const here = [...s.querySelectorAll(".block.start")].map((el) => label[[...el.classList].find((c) => c.startsWith("b-"))?.slice(2)]).filter(Boolean);
    if (!here.length) return last ? `${last}, continued` : "";
    last = here.at(-1); return [...new Set(here)].join(", ");
  });
}

/** The rock core down the left edge, from the land surface on sheet 1 to below the aquifer on the last. */
function paintStrips(r, sheets) {
  const deep = Math.max(r.scenario.depth_ft * 1.25, Math.min(r.well.aquifer_bot_ft, r.scenario.depth_ft * 2)), k = (sheets.length * SHEET.H) / deep, W = 26;
  sheets.forEach((s, i) => {
    const y0 = i * SHEET.H, id = `k${i}-`, codes = r.column.filter((c) => c.top_ft < deep && c.bot_ft * k > y0 && c.top_ft * k < y0 + SHEET.H); let g = `<defs>${codes.map((c) => rockPattern(c.code, 10, id)).join("")}</defs>`;
    for (const c of codes) g += `<rect x="0" y="${(c.top_ft * k).toFixed(1)}" width="${W}" height="${((c.bot_ft - c.top_ft) * k).toFixed(1)}" fill="url(#${id}${c.code})" stroke="#1D1A15"/>`;
    const open = r.well.open_from_ft * k, end = r.scenario.depth_ft * k, wet = r.well.static_ft * k;
    g += `<rect x="9" y="0" width="8" height="${open}" fill="#fff" stroke="#1D1A15" stroke-width="2"/><rect x="9" y="${open}" width="8" height="${end - open}" fill="#fff" stroke="#1D1A15" stroke-width="1.4" stroke-dasharray="3 3"/><rect x="10.5" y="${wet}" width="5" height="${Math.max(0, end - wet - 1.5)}" fill="#0B3FB8"/><path d="M${W} 0V${sheets.length * SHEET.H}" stroke="#1D1A15" stroke-width="1.4"/>`;
    const el = s.querySelector(".strip"); el.setAttribute("viewBox", `0 ${y0} ${W} ${SHEET.H}`); el.setAttribute("width", W); el.setAttribute("height", SHEET.H); el.innerHTML = g;
  });
}
