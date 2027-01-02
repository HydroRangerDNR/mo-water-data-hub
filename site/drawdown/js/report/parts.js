// The parts of the report, in order. Screen and paper both draw from this list, so they always say the same thing.
import * as F from "./figures.js";
import { fitHalf } from "../site/block.js";
import { words, stuff, plainCase, equationWords, inputRows, workbookRows, leavesOut, shortNotes, mileWord, neighborLine } from "./words.js";
import { safe, feet, feetShort, whole, miles, range, longDate, value, countyLabel } from "../lib/format.js";
import { references, methodBlocks } from "./methods.js";
import { wellIcon, wellFill, wellKind, pumpIcon, EDGES, recordShown } from "../lib/symbols.js";
import { publicWords, WORKBOOK, WORKBOOK_UP } from "./public.js";
import { riverName } from "../../engine/names.js";
import { methodPart, droughtPart } from "./results.js";
import { workbookMile } from "../site/lead.js";

const p = (t, cls = "", after = "") => (t ? `<p${cls ? ` class="${cls}"` : ""}>${safe(t)}${after}</p>` : ""), dash = '<span class="na">not available</span>', none = '<abbr title="not available">n/a</abbr>';
const link = (url, name) => (url && /^https?:/.test(url) ? `<a href="${safe(url)}">${safe(name ?? url)}</a>` : safe(name ?? ""));

/** How far the section reaches each way: 1.5 to 3 miles in a valley, elsewhere as far as the drop matters. */
export function sectionReach(r) {
  const lines = r.method.boundaries; if (lines.length) return Math.min(3, Math.max(1.5, Math.ceil(2 * 1.35 * Math.max(...lines.map((q) => q.distance_ft / 5280))) / 2));
  return fitHalf(r);
}
/** Section cut along the way the drop was read, and one straight across the valley toward the river or wall. */
export function cuts(r, site, sectionAt) {
  const along = r.profile.bearing_deg ?? 90, b = r.method.boundaries, river = b.find((q) => q.kind === "river"), wall = b.find((q) => q.kind === "wall"), main = river ?? wall, reach = sectionReach(r);
  const cut = (deg, far) => { try { return site ? sectionAt(site, deg, { step_mi: far <= 3 ? 0.1 : far <= 5 ? 0.25 : 0.5, bedrock_ft: r.scenario.bedrock_ft }) : null; } catch { return null; } };
  return { reach, along: cut(along, reach) ?? r.section, across: main ? cut(main.toward_deg, 3) : null, river };
}

const COLUMNS = 9;
/** One well as a table row. Drop comes right after the distance; the columns at the end are the first to go on a narrow screen. */
function wellRow(q, limit) {
  const drop = q.drop ? `<td class="n best">${feetShort(q.drop.p50)}${q.likely_less ? "*" : ""}</td><td class="n span">${q.drop.p90 < 0.01 ? "&lt;0.01" : `${feetShort(q.drop.p10)} to ${feetShort(q.drop.p90)}`}</td>` : `<td class="why" colspan="3">${safe(shortWhy(q))}</td>`;
  return `<tr${q.drop?.p50 > limit ? ' class="over"' : ""} data-id="${safe(q.id)}"><td class="k">${wellIcon(q.kind, wellFill(q, limit), 11)}</td><td class="kind">${safe(wellKind(q.kind).short)}</td><td class="id">${safe(q.name ?? recordShown(q) ?? "Not published")}</td><td class="n">${miles(q.dist_mi)} ${safe(q.bearing)}</td>${drop}${q.drop ? `<td class="n c1">${q.share_pct === null ? none : q.share_pct < 0.1 ? "&lt;0.1" : +q.share_pct.toFixed(1)}</td>` : ""}<td class="n c2">${q.depth_ft ? whole(q.depth_ft) : none}</td><td class="n c3">${q.water_ft === null ? none : whole(q.water_ft)}</td><td class="n c3">${q.room_ft === null ? none : whole(q.room_ft)}</td></tr>`;
}
const byDrop = (a, b) => (b.drop?.p50 ?? -1) - (a.drop?.p50 ?? -1) || a.dist_mi - b.dist_mi, group = (t) => `<tr class="group"><th colspan="${COLUMNS + 1}">${t}</th></tr>`;
/** Every neighbor: those the pumping reaches first, then the rest with the reason. */
export function neighborRows(r) {
  const limit = r.scenario.limit_ft, hit = r.neighbors.filter((q) => q.drop).sort(byDrop), rest = r.neighbors.filter((q) => !q.drop).sort((a, b) => a.dist_mi - b.dist_mi);
  return [...(hit.length ? [group(`In the same aquifer: ${whole(hit.length)}`)] : []), ...hit.map((q) => wellRow(q, limit)), ...(rest.length ? [group(`Not estimated, with the reason: ${whole(rest.length)}`)] : []), ...rest.map((q) => wellRow(q, limit))];
}
const MOST_OVER = 40, MOST_SHORT = 20, LESS = " * Likely less than shown: the well is much shallower, or in rock above the part pumped.";
/** The wells that drop more than the reader's number, worst first. */
export function overRows(r, most = MOST_OVER) { const all = r.neighbors.filter((q) => q.drop?.p50 > r.scenario.limit_ft).sort(byDrop); return { rows: all.slice(0, most).map((q) => wellRow(q, r.scenario.limit_ft)), all: all.length }; }
/** Why a neighbor has no number, short enough for a table. */
const shortWhy = (q) => (q.side === "across_river" ? "Across the river" : q.side === "beyond_wall" ? "Beyond the edge of the aquifer" : q.depth_ft === null ? "Depth not on record" : (q.why_not ?? "").replace(/^Not estimated: it (draws from|is open to) ([^,]*), ([^.]*)\..*$/, (all, how, rock, where) => `${rock[0].toUpperCase() + rock.slice(1)}${/above|below/.test(where) ? `, ${where.match(/above|below/)[0]}` : ""}`).replace("Pennsylvanian shale and limestone", "Pennsylvanian shale"));
export const NEIGHBOR_HEAD = `<colgroup><col style="width:2.6%"><col class="kind" style="width:10.4%"><col style="width:25%"><col style="width:9%"><col style="width:7%"><col style="width:13%"><col class="c1" style="width:8%"><col class="c2" style="width:7%"><col class="c3" style="width:9%"><col class="c3" style="width:9%"></colgroup><thead><tr><th><span class="hide">Symbol</span></th><th class="kind">Kind</th><th>Name or record number</th><th class="n">Miles</th><th class="n">Drop, ft</th><th class="n span">Likely range, ft</th><th class="n c1">Share of its water, %</th><th class="n c2">Depth, ft</th><th class="n c3">Water level, ft down</th><th class="n c3">Water in the well, ft</th></tr></thead>`;
const table = (cls, head, rows) => `<table class="${cls}"><thead><tr>${head.map((h) => `<th${h.n ? ' class="n"' : ""}>${h.t ?? h}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table>`, cell = (v) => `<td class="n">${v === null || v === undefined || v === "not available" ? "" : v}</td>`;

export function legendHtml(r, items) {
  const b = r.method.boundaries, ten = items.some((q) => q.ten !== null), fill = "#fff";
  return `<table class="legend"><thead><tr><th>Wells on record</th><th class="n">5 mi</th>${ten ? '<th class="n">10 mi</th>' : ""}</tr></thead><tbody>${items.map((q) => `<tr><td>${wellIcon(q.kind, fill, 13)} ${safe(wellKind(q.kind).short)}</td><td class="n">${whole(q.five)}</td>${ten ? `<td class="n">${whole(q.ten)}</td>` : ""}</tr>`).join("") || '<tr><td colspan="3">None</td></tr>'}</tbody></table>
  <ul class="keys"><li>${pumpIcon(16)} Pumping well</li><li>${wellIcon("domestic", F.WATER, 13)} Same aquifer</li>${r.counts.over_limit_p50 ? `<li>${wellIcon("domestic", F.OVER, 13)} Drops more than ${r.scenario.limit_ft} ft</li>` : ""}<li>${wellIcon("domestic", "#fff", 13)} Not estimated</li><li>${wellIcon("domestic", "#E4E6E0", 13).replace("#1F1B33", "#767B76")} Beyond 5 miles, not studied</li>${b.some((q) => q.kind === "river") ? `<li>${EDGES.river.icon} River, as used</li>` : ""}${b.some((q) => q.kind === "wall") ? `<li>${EDGES.wall.icon} Valley wall, as used</li>` : ""}</ul>`;
}

/** One longer question: the question, its answer in a paragraph, and one small figure beside it. */
function nextBlock(q, { W, fs, screen }) {
  const small = W < 640, wide = small ? W : Math.min(330, W * 0.44), figure = q.figure?.({ W: wide, fs: screen ? 13 : 11 }) ?? "";
  return `<div class="ask${small || !figure ? " one" : ""}"><div><h3>${safe(q.ask)}</h3><p>${q.html}</p>${q.note ? `<p class="fine">${safe(q.note)}</p>` : ""}</div>${figure ? `<figure>${figure}</figure>` : ""}</div>`;
}

/** The county workbook by its public name, with the edition the engine read when it says one. */
const workbookName = (r, up = false) => { const said = r.workbook?.label ? publicWords(r.workbook.label) : ""; return said ? (up ? said[0].toUpperCase() + said.slice(1) : said[0].toLowerCase() + said.slice(1)) : up ? WORKBOOK_UP : WORKBOOK; };
/** The heading of the county workbook part: what it found, not whose it is. */
const bookHead = (r) => (r.workbook ? `The DNR county workbook's values for ${countyLabel(r.workbook.county)}` : "The DNR county workbook");

const LADDER = [["Strong", "Aquifer test in the county or within 10 miles"], ["Good", "Three or more well tests"], ["Fair", "One or two well tests, plus a model"], ["Thin", "A model or drillers' logs only"], ["Weak", "Regional value, or one from similar ground"]];

/**
 * Every part after the first page: heading, words, figures. W is the width for drawings, fs their letter size.
 * full = with every well listed at the end; brief = the notes in one sentence each; cutaway = a ready picture of the block, for paper.
 */
export function parts(r, { site, sectionAt, W, fs, checkMile = 1, pick = null, screen = false, notes = null, full = true, cutaway = null, hindcast = null, citations = null, next = [] }) {
  const refs = references(r, { file: citations, notes, screen, long: screen || full, hindcast }), { mark } = refs;
  const w = words(r, checkMile), c = cuts(r, site, sectionAt), eq = equationWords(r), out = [], limit = r.scenario.limit_ft, add = (id, label, head, blocks) => out.push({ id, label, head, blocks: blocks.filter(Boolean) });
  // The county method's results come first, on the sheet after the finding: every run, the drought table, nearby pumping and the values used.
  const method = methodPart(r, { full }); add(method.id, method.label, method.head, method.blocks);
  const cut = F.section(r, { W, H: Math.min(W * (screen ? 0.56 : cutaway ? 0.3 : 0.56), 540), fs, cut: c.along, reach: c.reach });
  add("ground", "The ground", w.sectionHead, [p(w.sectionText, "", mark("column", "level")) + (cutaway ? `<figure class="cutaway" style="height:${cutaway.H}px"><img src="${cutaway.src}" alt="">${cutaway.marks}</figure><p class="fine">The ground cut open, ${miles(cutaway.half)} miles each way, with the water level in blue.${cutaway.pull > 1 ? ` One foot of drop is drawn as ${whole(cutaway.pull)} feet.` : ""}</p>` : ""),
    `<figure>${cut.markup}<figcaption>${cut.exaggerate > 1 ? `One foot of drop is drawn as ${cut.exaggerate} feet of depth, so it can be seen. ` : ""}Hatched gold is the water taken. The dashed line is the level before pumping. ${cut.shown ? `Wells within ${cut.beside === 1 ? "1 mile" : `${miles(cut.beside)} mile`} of this line are shown at their depth.` : ""}</figcaption></figure>`,
    `<h3>Drop by distance</h3><figure>${F.ringBars(r, { W, fs })}${w.valley ? `<figcaption>${safe(r.profile.note)}</figcaption>` : ""}${w.two ? "<figcaption>Bar: well tests. Circle: the USGS model's rock values. The drawings above use the well-test values.</figcaption>" : ""}</figure>`]);
  const g = F.glasses(r, { W, H: fs * (screen ? 21 : 16), fs, pick, most: 12 }), over = overRows(r, screen || full ? MOST_OVER : MOST_SHORT), brief_ = !screen && !full && over.rows.length > 8, more = brief_ ? " The full report lists every well." : over.all > over.rows.length ? ` The ${over.rows.length} with the largest drops are listed; the ${screen ? "table at the end lists" : "last pages list"} every well.` : "";
  add("neighbors", "Neighbors", w.hitHead, [p(w.hitText, "", mark("wells")) + (g ? `<figure>${g}<figcaption>Above each well: its drop in feet. Below: miles away and depth. Wells hang at true depth.${/data-dry/.test(g) ? " A line through a well means no water level is on record." : ""}</figcaption></figure>` : "") + (g || !r.neighbors.length ? "" : p(w.solve, "strong")), g ? p(`${w.overLine.replace(" Drops at wells use the well-test values.", "")}${more}${over.rows.some((q) => q.includes("n/a")) ? " In the table, n/a means not available." : ""}${over.rows.some((q) => q.includes("*</td>")) ? LESS : ""}`.trim()) + p(w.solve, "strong") : "",
    over.rows.length && { table: "wells", fill: brief_ ? (n) => (n < over.all ? `The ${n} largest drops, of ${whole(over.all)} wells past ${limit} ft (your number)` : `Wells that drop more than ${limit} ft (your number)`) : null, title: `Wells that drop more than ${limit} ft (your number)`, head: NEIGHBOR_HEAD, rows: over.rows }]);
  add("well", "The well", w.wellHead, [p(w.wellText) + (r.capacity.drop_at_well_ft ? `<figure>${F.wellRoom(r, { W: Math.min(W, 860), fs })}</figure>` : "")]);
  add("time", "Day by day", w.timeHead, [p([w.after, w.timeText].filter(Boolean).join(" "), "", mark("adding")) + `<figure>${F.time(r, { W, H: fs * (screen ? 20 : 15), fs })}</figure>`]);
  if (w.riverHead) {
    const river = c.river && { at: c.river.distance_ft / 5280, half_mi: 0.08, name: c.river.name }, far = Math.max(1, ...r.method.boundaries.map((q) => q.distance_ft / 5280)) * 1.35, states = r.method.river_states;
    const view = c.across ? F.section(r, { W, H: Math.min(W * (screen ? 0.38 : 0.3), 340), fs, cut: c.across, showCone: false, river, reach: Math.min(3, Math.max(1.5, far)) }) : null;
    add("river", "The river", w.riverHead, [p(w.riverText, "", mark("depletion", "images")) + (view ? `<figure>${view.markup}<figcaption>Straight across the valley, from this well toward ${safe(c.river ? riverName(c.river.name) : "the wall")}.</figcaption></figure>` : ""),
      `<div class="two-up">${states?.length ? `<div><h3>How open the riverbed is</h3>${p("Silt on the riverbed holds water back, so the drop is larger. The range mixes these three cases.", "", mark("riverbed"))}${table("plain-table", ["Riverbed", { t: "Share of answers", n: 1 }, { t: `Drop at ${mileWord(states[0].at_mi)}, ft`, n: 1 }], states.map((q) => `<tr><td>${safe(q.label)}</td><td class="n">${q.chance_pct}%</td><td class="n">${feetShort(q.p50)}</td></tr>`))}</div>` : ""}
      <div><h3>The edges used</h3>${table("plain-table", ["Edge", { t: "Distance, ft", n: 1 }, { t: "Map can miss by, ft", n: 1 }], r.method.boundaries.map((q) => `<tr><td>${EDGES[q.kind].icon} ${safe(q.name)}</td><td class="n">${whole(q.distance_ft)}</td><td class="n">${q.typical_miss_ft === null ? none : whole(q.typical_miss_ft)}</td></tr>`))}</div></div>`]);
  }
  const ten = F.tenAnswers(r, w.at, { W, fs }), dr = r.sensitivity.some((q) => q.high_ft >= 0.01) ? F.drivers(r, { W, fs, ground: stuff(r) }) : "";
  const checked = hindcast?.cases_run ? `Checked against ${hindcast.cases_run} published measurements of real pumping, ${hindcast.inside} fell inside the range. Most of those cases also helped set the values, so this is a consistency check, not a blind test.` : "";
  add("range", "The range", w.rangeHead, [(w.two ? p(w.two.why, "", mark("T", "T2")) + `<figure>${F.twoAnswers(r, w.two.at_mi, { W, fs })}</figure>` : ""), p(w.two ? w.rangeText.replace("Dots show", "For the well-test values, dots show") : w.rangeText, "", mark("range")) + (ten ? `<figure>${ten}</figure>` : ""), r.sensitivity.length ? `<h3>What moves the answer most</h3>${p(w.driver)}${dr ? `<figure>${dr}</figure>` : ""}${p(checked, "strong", mark("measured"))}` : p(checked, "strong", mark("measured"))]);
  const rate = w.rating.value;
  add("evidence", "The evidence", w.evidenceHead, [p(w.evidenceText, "", mark("T")) + (w.unmeasured.length ? p(w.unmeasured.join(" "), "", mark("S", "leak")) : "") + `<ol class="ladder">${LADDER.map(([word, t], i) => `<li style="--up:${5 - i}"${i + 1 === rate ? ' class="on" aria-current="true"' : ""}><b>${word}</b><span>${i + 1}. ${t}</span></li>`).join("")}</ol>`, w.sharpen.length ? `<h3>What would sharpen it</h3><ul class="dots">${w.sharpen.map((t) => `<li>${safe(t)}</li>`).join("")}</ul>` : ""]);
  const answered = next === "waiting" ? [] : next.filter((q) => !q.none);
  if (next === "waiting") add("next", "Asked next", "Asked next", [p("Working out the longer questions.")]); else if (answered.length) add("next", "Asked next", "Asked next", [...answered.map((q) => nextBlock(q, { W, fs, screen })), screen && !next.some((q) => q.id === "elsewhere") ? p("Trying other spots around this one.") : ""]);
  const inputs = inputRows(r), book = workbookRows(r), mile = r.workbook && workbookMile(r), three = (v) => (v ? v.map((q) => `<td class="n">${q}</td>`).join("") : `<td class="n" colspan="3">${dash}</td>`);
  add("how", "The method", "How we got this", [`<p><strong>${safe(r.method.name)}</strong> (method ${safe(r.method.code)}). ${safe(eq.plain)}${mark("theis", "leaky", "wide", "images")}</p><p class="formula">${safe(eq.symbols)}</p><p class="fine">Equation: ${safe(r.method.equation)}. ${safe(eq.key)} ${safe(publicWords(r.values.basis))}.</p>`,
    { table: "inputs", title: "Every number that went in", head: `<colgroup><col style="width:27%"><col style="width:11%"><col style="width:11.5%"><col style="width:10.5%"><col style="width:40%"></colgroup><thead><tr><th>Input</th><th class="n">Low</th><th class="n">Best</th><th class="n">High</th><th>Where it came from</th></tr></thead>`, rows: inputs.map((q) => `<tr><td>${safe(q.name)} <small>${safe(q.unit)}</small></td>${cell(q.low)}${cell(q.best)}${cell(q.high)}<td>${safe(q.from)}${mark(q.key)}</td></tr>`) },
    r.compare.length > 1 ? `<h3>Other ways to work it out</h3>${table("plain-table", ["Way", { t: "Drop at 1 mile, ft", n: 1 }], r.compare.map((q) => `<tr><td>${safe(publicWords(q.label))}</td><td class="n">${feetShort(q.id === "workbook" ? mile.drop : q.p50)}</td></tr>`))}${mile?.note ? p(`The DNR county workbook's values: ${mile.note.replace(/^The county's/, "the county's")}`, "fine") : ""}` : ""]);
  add("book", "County values", bookHead(r), [book.length ? `${p(`These come from ${workbookName(r)}.`, "", mark("workbook"))}<table class="book"><thead><tr><th rowspan="2">Value</th><th colspan="3" class="mid">This report</th><th colspan="3" class="mid">The workbook, ${safe(countyLabel(r.workbook.county))}</th></tr><tr><th class="n">Low</th><th class="n">Best</th><th class="n">High</th><th class="n">Low</th><th class="n">Central</th><th class="n">High</th></tr></thead><tbody>${book.map((q) => `<tr><td>${safe(q.name)}</td>${three(q.ours)}${three(q.his)}</tr>`).join("")}</tbody></table>${p(`The workbook's central value gives ${feet(mile.drop)} ${feet(mile.drop) === "less than 0.01" ? "foot" : "feet"} at 1 mile; this answer gives ${feet(r.rings.find((q) => q.mi === 1).p50)}.${mile.note ? ` ${mile.note}` : ""}`)}<p class="fine">The workbook row: ${safe(r.workbook.aquifer)}, method ${safe(r.workbook.method)}, evidence rating ${safe(r.workbook.evidence)}. Its note: ${safe(publicWords(plainCase(r.workbook.basis)))}</p>` : p(`${workbookName(r, true)} has no row for this county and aquifer.`)]);
  add("leaves", "Left out", "What this does not cover", [`<ul class="dots">${leavesOut(r).map((t) => `<li>${safe(publicWords(t))}</li>`).join("")}</ul>`]);
  add("notes", "Notes", "Notes on what was made", shortNotes(r, notes, !full).reduce((rows, q, i, all) => (i % 2 ? rows : [...rows, `<div class="pair">${all.slice(i, i + 2).map((z) => `<div><h3>${safe(z.title)}</h3>${p(z.text)}</div>`).join("")}</div>`]), []));
  add("sources", "Sources", "Methods and sources", methodBlocks(r, refs, { long: screen || full }));
  if (full && r.neighbors.length) add("every", "Every well", "Every well on record within 5 miles", [p(`${whole(r.counts.total)} ${r.counts.total === 1 ? "well" : "wells"}, largest drop first. n/a means not available.${r.neighbors.some((q) => q.likely_less) ? LESS : ""}`), { table: "wells", title: "", head: NEIGHBOR_HEAD, rows: neighborRows(r), all: true }]);
  const drought = full ? droughtPart(r) : null; if (drought) add(drought.id, drought.label, drought.head, drought.blocks);
  return { words: w, list: out };
}

export { p, table };
