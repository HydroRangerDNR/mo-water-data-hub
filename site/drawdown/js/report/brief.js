// The one-page brief: one letter sheet a director can hand to someone. It is composed on its own and always fills exactly one page.
// Across the top: the running head and the draft sentence, as on every sheet. Left edge: the rock and the well going down through it.
// Under the answer: the county method's four numbers (worst case, central value with its range, evidence rating, site test).
// Middle: the map over the drop seen from the side, both at one scale. Right: the wells, the amount, the evidence.
import { safe, feet, feetShort, whole, miles, range, longDate } from "../lib/format.js";
import { wellIcon, wellFill, wellKind, pumpIcon, EDGES } from "../lib/symbols.js";
import { overlay, layered, frame } from "./areamap.js";
import { wellDown, dropUnderMap, evidenceSteps, indexMap } from "./brief-figures.js";
import { leavesOut, aquiferName, foot, mileWord, sheetLead } from "./words.js";
import { mileShort, WATER, OVER, INK, PUMP, TAKEN } from "./figures.js";
import { sheetHead, methodsLine, SHEET } from "./sheet.js";
import { publicWords, PUBLISHER } from "./public.js";
import { methodStrip } from "./results.js";
import { leadOf, leadCurve, workbookWords } from "../site/lead.js";
import { hardestFirst } from "../site/findings.js";

export const BRIEF_MAP = { W: 340, H: 340 };            // the map and the drop under it share this width and scale, as in the D1 sheet
const BELOW_HEAD = 92;                                        // where the rock strip starts, under the running head and the draft line
// The rock strip stands inside the sheet's margins (css/report.css .brief .core: 24 px from the left edge), so a printer
// that cannot print to the edge of the paper keeps all of it, and it ends above the foot of the page.
const CORE = { W: 104, below: 96 };
const LEAST_SIDE = 84, MOST_SIDE = 236;                       // how low and how tall the drawing under the map may be
const make = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const feetWord = (v) => (feet(v) === "1.0" ? "foot" : "feet");
const plainRange = (q) => range(q).replace(/ ft$/, " feet");

/** The question, in one sentence. */
function question(r) {
  const s = r.scenario;
  return `If a ${whole(s.depth_ft)}-foot well here pumped ${whole(s.rate_gpd)} gallons a day for ${whole(s.days)} ${s.days === 1 ? "day" : "days"}, how far would water drop in the wells around it?`;
}

/** The answer as one sentence with its number set large, and the range under it. */
function answer(r, w, mi) {
  const big = (v) => `<b>${v < 0.01 ? "less than 0.01 foot" : `${feet(v)} ${feetWord(v)}`}</b>`, at = mi === 1 ? "1 mile away" : `${mileWord(mi)} away`, valley = w.valley ? " along the valley" : "", field = r.capacity.field?.wells;
  // Where a county row fits, the DNR county workbook's central value leads (DEC-85, js/site/lead.js), as on the site
  // screen and in section 7.4; the statewide map follows as the second answer.
  const lead = sheetLead(r, mi);
  if (lead) {
    const map = w.other ? `${feet(w.here.p50)} by well tests or ${feet(w.other.p50)} by the USGS model's rock values` : `${feet(w.here.p50)} ${feetWord(w.here.p50)}`;
    const worst = lead.worst === null ? "" : ` The worst case (low T) is ${feet(lead.worst)} ${feetWord(lead.worst)}.`;
    const spread = `That is the DNR county workbook's central value. Its range is ${plainRange({ p10: lead.low, p90: lead.high })}.${worst} The statewide map, the second answer, gives ${map}, likely ${plainRange(r.headline.at_mi === mi && r.headline.p90 !== null ? r.headline : w.here)}.`;
    return { main: `Water drops ${big(lead.best)} ${at}${valley}`, long: false, spread, first: "" };
  }
  const main = w.other ? `${big(w.here.p50)} ${at} by well tests, or ${big(w.other.p50)} by the USGS model's rock values`
    : r.hypothetical && field ? `With ${whole(field)} wells sharing it, water would drop ${big(w.here.p50)} ${at}` : r.hypothetical ? `If it could be pumped, water would drop ${big(w.here.p50)} ${at}` : `Water drops ${big(w.here.p50)} ${at}${valley}`;
  const both = r.headline.at_mi === mi && r.headline.p90 !== null ? r.headline : w.here;
  // With no county row (or typed values) the answer is the statewide map's; the line says so where it does not already name its sources.
  const spread = `The likely range is ${plainRange(both)}${w.other ? ", counting both sources. Neither is known to be right here." : " by the statewide map. Eight answers in ten fall inside it."}`;
  return { main, long: Boolean(w.other || r.hypothetical), spread, first: r.hypothetical ? "One well cannot make this amount." : "" };
}

/** A well's name in plain case: the observation list writes "INDEPENDENCE 01A". */
const wellName = (q) => (q.name ? q.name.replace(/\b[A-Z]{4,}\b/g, (t) => t[0] + t.slice(1).toLowerCase()) : wellKind(q.kind).name);
/** The hardest-hit wells as rows: what each one is, how far, its drop and the range. */
function wellRows(r, count) {
  const list = hardestFirst(r, (q) => q.drop.p50).slice(0, count), limit = r.scenario.limit_ft;
  return list.map((q) => `<tr${q.drop.p50 > limit ? ' class="over"' : ""}><td class="k">${wellIcon(q.kind, wellFill(q, limit), 11)}</td><td>${safe(wellName(q)).replace(/ (\S{1,3})$/, "&nbsp;$1")}</td><td class="n">${miles(q.dist_mi)} ${safe(q.bearing)}</td><td class="n best">${feetShort(q.drop.p50)}${q.likely_less ? "*" : ""}</td><td class="n">${q.drop.p90 < 0.01 ? "&lt;0.01" : `${feetShort(q.drop.p10)} to ${feetShort(q.drop.p90)}`}</td></tr>`).join("");
}

/** How many neighbors pass the reader's number, and the table of the hardest-hit ones. */
function neighborsBlock(r, w, count) {
  const c = r.counts, limit = r.scenario.limit_ft, rows = wellRows(r, w.top?.drop.p50 < 0.01 ? Math.min(3, count) : count);
  if (!c.reached) return `<section><h2>${c.total ? "No neighbor on record is in this aquifer" : "No well is on record here"}</h2><p>${safe(w.neighbors)}</p></section>`;
  const head = c.reached === 1 ? `The one well in reach drops ${foot(w.top.drop.p50)}` : `${c.over_limit_p50 ? whole(c.over_limit_p50) : "None"} of ${whole(c.reached)} wells ${c.over_limit_p50 > 1 ? "drop" : "drops"} more than ${limit} ft`;
  const high = c.over_limit_p90 > c.over_limit_p50 ? ` At the high end of the range, ${c.over_limit_p90 === c.reached && c.reached > 1 ? `all ${whole(c.reached)}` : whole(c.over_limit_p90)} would.` : "";
  const by = leadOf(r) ? " The drops at wells are by the statewide map." : w.two ? " Drops at wells use the well tests." : "";
  return `<section><h2>${safe(head)}</h2><p>These are the wells on record in the same aquifer within ${+r.scenario.radius_mi.toFixed(1)} ${r.scenario.radius_mi === 1 ? "mile" : "miles"}${c.total > c.reached && w.valley ? " and within reach" : ""}. ${limit} ft is the number set for this page, not a standard.${high}${by}</p>
  <table><thead><tr><th colspan="2">Hardest hit</th><th class="n">Miles</th><th class="n">Drop, ft</th><th class="n">Range, ft</th></tr></thead><tbody>${rows}</tbody></table>${rows.includes("*</td>") ? "<p>* Likely less than shown: the well is much shallower, or in rock above the part pumped.</p>" : ""}</section>`;
}

/** Can one well make the amount. The heading says it; the lines under it say why. */
function wellBlock(r, w, extra) {
  const said = r.capacity.sentence.replace(/^One well can make ([\d,.]+) gallons a minute here: (.)/, (all, gpm, letter) => `That is ${gpm} gallons a minute. ${letter.toUpperCase()}`).replace(/^One well (?:may|cannot) make ([\d,.]+) gallons a minute here([.;]) ?/, (all, gpm) => `That is ${gpm} gallons a minute. `).replace(/(\. )([a-z])/g, (all, dot, letter) => dot + letter.toUpperCase());
  return `<section><h2>${safe(w.wellHead.split(";")[0])}</h2><p>${safe(said)}</p>${extra && r.counts.reached ? `<p>${safe(w.solve.replace(" (your number)", ""))}</p>` : ""}</section>`;
}

/** Where the water comes from, for a well beside a river. */
const riverBlock = (r, w, extra) => (r.stream ? `<section><h2>${safe(w.riverHead)}</h2>${extra ? `<p>${safe(w.riverText.split(/(?<=\.) (?=The river is)/)[0])}</p>` : ""}</section>` : "");

/**
 * How strong the evidence is, what was not measured here, and the DNR county workbook's value beside it. The steps show the
 * rating the county method gives (words.js ratingOf); where the statewide map rates the spot differently, the words say so.
 */
function evidenceBlock(r, w, W, extra) {
  const e = r.values.evidence, other = w.rating.source === "county_workbook" && e.rated !== false && e.rating !== w.rating.value && e.rating ? ` The statewide map's own rating here is ${e.rating}.` : "", missing = (e.not_measured ?? []).map((t) => t.split(/ was not measured| were not measured/)[0].toLowerCase()).filter((t) => t.length < 40);
  const not = missing.length ? ` Not measured here: ${missing.join(" and ")}.` : "", book = extra && r.workbook?.text ? ` ${publicWords(workbookWords(r, r.workbook.text))}` : "";
  return `<section><h2>${safe(w.evidenceHead)}</h2>${e.rated === false ? "" : evidenceSteps(w.rating.value, { W: W - 2 })}<p>${safe(`${e.why}${w.capped ? ` ${w.capped}` : ""}${other}${not}${book}`)}</p></section>`;
}

/** What the page leaves out. The place's own cautions come first; when some do not fit, the page says how many are left. */
function leavesBlock(r, count) {
  const all = leavesOut(r), shown = all.slice(0, count), more = all.length - shown.length;
  return `<h2>What this leaves out</h2><ul>${shown.map((t) => `<li>${safe(publicWords(t).replace("unless you add them", "unless they are added").replace("unless you add it", "unless it is added"))}</li>`).join("")}${more > 0 ? `<li>The full report lists ${more} more.</li>` : ""}</ul>`;
}

/** Best drop and range at four distances, set under the drawing. With the county central value leading, its runs instead. */
function distances(r, lead) {
  if (lead) {
    const at = (list, m) => list?.find((q) => q.mi === m)?.drop_ft, show = (v) => (v === undefined || v === null ? "n/a" : feetShort(v).replace("<", "&lt;"));
    return `<table class="far lead"><thead><tr><th>Drop at</th>${[0.25, 1, 5, 10].map((m) => `<th>${mileShort(m)}</th>`).join("")}</tr></thead><tbody><tr class="best"><th>Central, ft</th>${[0.25, 1, 5, 10].map((m) => `<td>${show(at(lead.central.rings, m))}</td>`).join("")}</tr>
  <tr><th>Worst case, ft</th>${[0.25, 1, 5, 10].map((m) => `<td>${show(at(lead.worstRun.rings, m))}</td>`).join("")}</tr></tbody></table>`;
  }
  const two = r.second_answer?.rings;
  return `<table class="far"><thead><tr><th>Drop at</th>${[0.25, 1, 5, 10].map((m) => `<th>${mileShort(m)}</th>`).join("")}</tr></thead><tbody><tr class="best"><th>Best, ft</th>${[0.25, 1, 5, 10].map((m) => { const a = r.rings.find((q) => q.mi === m), b = two?.find((q) => q.mi === m); return `<td>${feetShort(a.p50).replace("<", "&lt;")}${b ? ` or ${feetShort(b.p50).replace("<", "&lt;")}` : ""}</td>`; }).join("")}</tr>
  <tr><th>Range, ft</th>${[0.25, 1, 5, 10].map((m) => { const a = r.rings.find((q) => q.mi === m), b = two?.find((q) => q.mi === m), low = Math.min(a.p10, b?.p10 ?? a.p10), high = Math.max(a.p90, b?.p90 ?? a.p90); return `<td>${high < 0.01 ? "under 0.01" : `${feetShort(low).replace("<", "&lt;")} to ${feetShort(high)}`}</td>`; }).join("")}</tr></tbody></table>`;
}

/** The key: only the marks that are on this map. */
function mapKey(r, wells) {
  const kinds = new Set((wells ?? r.neighbors).map((q) => q.kind)), b = r.method.boundaries, marks = [`${pumpIcon(14)} Pumping well`, ...["domestic", "public_supply", "high_yield", "observation", "multi_family", "other"].filter((k) => kinds.has(k)).map((k) => `${wellIcon(k, "#fff", 11)} ${wellKind(k).short}`)];
  if (r.counts.reached) marks.push(`${wellIcon("domestic", WATER, 11)} Same aquifer`); if (r.counts.over_limit_p50) marks.push(`${wellIcon("domestic", OVER, 11)} Drops more than ${r.scenario.limit_ft} ft`); marks.push(`${wellIcon("domestic", "#E4E6E0", 11).replace(INK, "#767B76")} Beyond 5 miles`);
  if (b.some((q) => q.kind === "river")) marks.push(`${EDGES.river.icon} ${safe(b.find((q) => q.kind === "river").name)}, as used`); if (b.some((q) => q.kind === "wall")) marks.push(`${EDGES.wall.icon} Valley wall`);
  return `<p class="key">${marks.map((m) => `<span>${m}</span>`).join(" ")}</p>`;
}

/** Every setting behind the page, so anyone can run it again. */
function settings(r) {
  const s = r.scenario, own = [s.T_override && "transmissivity", s.S_override && "storage", s.leakance_override && "leakage"].filter(Boolean), more = s.others.length;
  return `Settings: ${whole(s.rate_gpd)} gallons a day, ${whole(s.days)} ${s.days === 1 ? "day" : "days"}, ${whole(s.depth_ft)} ft deep, open ${whole(r.well.open_from_ft)} to ${whole(r.well.open_to_ft)} ft in the ${aquiferName(r.well.group_name)}. Wells compared with ${s.limit_ft} ft.${own.length ? ` Typed in: ${own.join(", ")}.` : ""}${more ? ` ${more} more pumping ${more === 1 ? "well is" : "wells are"} counted.` : ""} Method ${r.method.code}: ${r.method.equation}. Engine ${r.meta.engine_version}, values ${r.meta.values_version ?? "not available"}, data of ${longDate(r.meta.data_date)}.`;
}

/** Puts the page together once, with a given amount of optional text. The well and the map are left out: drawPictures puts them in. */
function compose(r, w, { wells, checkMile, index }, plan) {
  const a = answer(r, w, checkMile), side = 248, lead = leadOf(r);
  const water = lead ? "Cream with gold hatching is the water taken, by the DNR county workbook's central value; the paler band reaches to the dotted worst case (low T)." : "Cream with gold hatching is the water taken, by the best estimate; the paler band reaches to the dotted high end.";
  return make(`<section class="sheet brief${plan.close ? " close" : ""}" id="sheet-1" aria-label="One-page report">${sheetHead(w)}<div class="core"></div>
  <div class="page"><div class="lead${index ? " with-index" : ""}"><div><p class="place"><b>${safe(w.where)}</b>, ${safe(w.spot)}. ${safe(w.setting.length > 70 ? w.setting.split(/(?<=\.) /)[0] : w.setting)}</p>
    <p class="question">${safe(question(r)).replace(/a [\d,]+-foot/, (t) => `<span class="one-line">${t}</span>`)}</p><h1 class="${a.long ? "long" : ""}">${a.first ? `<span>${safe(a.first)}</span> ` : ""}${a.main}.</h1><p class="spread">${safe(a.spread)}${w.after ? ` ${safe(w.after)}` : ""}</p></div>${index ? `<figure class="sidx">${index}<figcaption>Index map</figcaption></figure>` : ""}</div>
  ${plan.side ? "" : methodStrip(r, { size: "short" })}
  <div class="middle"><div class="plan"><div class="themap" style="width:${BRIEF_MAP.W}px;height:${BRIEF_MAP.H}px"></div><div class="side"></div><p class="cap"><b>Figure 1.</b> Wells on record within 10 miles, and the drop seen from the side at the map's scale. ${water}</p>${distances(r, lead)}${mapKey(r, wells)}</div>
    <div class="tell">${plan.side ? methodStrip(r, { size: "side" }) : ""}${neighborsBlock(r, w, plan.wells)}${riverBlock(r, w, plan.extra)}${wellBlock(r, w, plan.extra)}${plan.side ? "" : evidenceBlock(r, w, side, plan.extra)}${plan.beside ? `<section class="beside-leaves">${leavesBlock(r, plan.leaves)}</section>` : ""}</div></div>
  ${plan.beside ? "" : `<div class="leaves">${leavesBlock(r, plan.leaves)}</div>`}
  <footer class="sfoot"><p>${safe(settings(r))}</p><p><b>Screening estimate.</b> ${safe(w.run)}. ${safe(PUBLISHER)}. Map: © OpenStreetMap contributors, USGS, Mapzen, U.S. Census Bureau.</p>${methodsLine(true)}<p class="count">Sheet 1 of 1</p></footer></div></section>`);
}

/**
 * The well down the left edge and the map. They cost far more than the words (the map has a mark for every well, thousands
 * in some places), and they change no fit: .core stands outside the page's flow and .themap has a fixed size. So they are
 * drawn once, on the layout chosen, and not for every layout tried.
 */
function drawPictures(sheet, r, { map, wells, states, site, towns }) {
  sheet.querySelector(".core").innerHTML = wellDown(r, { W: CORE.W, H: SHEET.H - BELOW_HEAD - CORE.below, land: 34 });
  sheet.querySelector(".themap").innerHTML = layered(map, overlay(r, { ...BRIEF_MAP, wells, states, fs: 10.5, dot: 0.8, site, towns, scaleBar: true }));
}

/**
 * From roomy to tight. The first plan that fits is used, so nothing on the page is ever cut off.
 * beside = what is left out goes under the evidence, for places with few wells to list; otherwise it runs across the foot of the page.
 */
const PLANS = [
  { wells: 6, leaves: 10, extra: true, beside: true }, { wells: 5, leaves: 8, extra: true, beside: true }, { wells: 4, leaves: 8, extra: true, beside: true, close: true },
  { wells: 10, leaves: 9, extra: true }, { wells: 8, leaves: 9, extra: true }, { wells: 7, leaves: 8, extra: true }, { wells: 6, leaves: 7, extra: true }, { wells: 6, leaves: 6, extra: true }, { wells: 5, leaves: 6, extra: true }, { wells: 5, leaves: 5, extra: true },
  { wells: 4, leaves: 6, extra: true, beside: true, close: true }, { wells: 4, leaves: 5, extra: true, beside: true, close: true }, { wells: 3, leaves: 4, beside: true, close: true },
  { wells: 6, leaves: 6, extra: true, close: true }, { wells: 5, leaves: 5, extra: true, close: true }, { wells: 5, leaves: 5, close: true }, { wells: 4, leaves: 4, close: true }, { wells: 3, leaves: 3, close: true }, { wells: 3, leaves: 2, close: true }
];

/**
 * The layout chosen last for an answer, and what it was chosen with. The sheet is set again when the map's picture and the
 * towns come in. They change no word on it, so the layouts that did not fit before are not all tried again.
 */
const chosen = new WeakMap();          // result -> { with: what the words and their sizes come from, n: which of the tries }
const fontsIn = () => [...document.fonts].filter((font) => font.status === "loaded").length;

/**
 * Builds the page inside `paper` and gives back how it came out. The county method's four numbers go under the answer; when no
 * plan fits with them there, they move to the top of the right column (side), where the plans can make room by listing less.
 * There they also stand in for the evidence part, since they carry the rating with its words.
 */
export function buildBrief(r, w, given, paper) {
  const tries = [false, true].flatMap((side) => PLANS.map((plan, i) => ({ ...plan, side, i }))), index = indexMap(given.states, r.scenario);
  const from = [given.wells, given.states, given.checkMile, fontsIn()], before = chosen.get(r);
  let first = before?.with.every((v, k) => v === from[k]) ? before.n : 0;
  for (let n = first; n < tries.length; n++) {
    const plan = tries[n], i = plan.i, last = n === tries.length - 1, sheet = compose(r, w, { ...given, index }, plan); paper.append(sheet);
    const page = sheet.querySelector(".page"), middle = sheet.querySelector(".middle"), side = sheet.querySelector(".side"), column = sheet.querySelector(".tell");
    side.style.height = LEAST_SIDE + "px";
    const need = Math.max(...[...middle.children].map((el) => el.scrollHeight)), spare = middle.clientHeight - need, fits = spare >= -0.5 && page.scrollHeight <= page.clientHeight + 0.5;
    if (!fits && !last) { sheet.remove(); if (first && n === first) { first = 0; n = -1; } continue; }          // the one chosen before no longer fits: all of them, from the top
    chosen.set(r, { with: from, n });
    const plan_ = sheet.querySelector(".plan"), tall = Math.min(MOST_SIDE, LEAST_SIDE + Math.max(0, middle.clientHeight - plan_.scrollHeight)); side.style.height = tall + "px";
    const lead = leadOf(r), curve = lead && given.site ? leadCurve(r, given.site, lead) : null;
    side.innerHTML = dropUnderMap(r, { W: BRIEF_MAP.W, H: tall, mile: frame(r.scenario, BRIEF_MAP.W, BRIEF_MAP.H).mile, curve });
    // When the words at the right are shorter than the drawings, they spread out to end level with them.
    column.style.minHeight = Math.min(plan_.scrollHeight, column.scrollHeight + 100) + "px";
    const left = middle.clientHeight - column.scrollHeight; drawPictures(sheet, r, given);          // last, so nothing is measured again with the pictures in
    return { sheet, plan: i, strip: plan.side ? "side" : "short", fits, side: tall, spare: left };
  }
  return null;
}
