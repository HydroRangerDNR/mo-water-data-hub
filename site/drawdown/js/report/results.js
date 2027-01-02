// The upgraded method's results on paper: the county screening values of the DNR county workbook, reviewed by Missouri
// Geological Survey staff, as the engine works them out for each answer (result.mgs_method, ARCHITECTURE section 6).
//   methodStrip   the four numbers on the first sheet and the one-page brief: worst case (low T), central value with its
//                 range, evidence rating with its words, and the site-test flag with its reasons
//   methodPart    the method-results sheet of the longer reports: every run, the drought table, nearby pumping, the
//                 values used with their versions, and the method notes
//   droughtPart   every neighbor well at drought water levels, at the end of the full report
//   methodCsvText and methodJson   the same fields in the downloads
// Every number is read from the result; nothing here works anything out again. A value the engine does not have is
// written "not available" (n/a in a table), never zero.
import { safe, feet, feetShort, whole, miles, value, plural, longDate, mileWords, countyLabel } from "../lib/format.js";
import { publicWords, WORKBOOK, WORKBOOK_UP, REVIEWED } from "./public.js";
import { methodsLine } from "./sheet.js";
import { reachCell, reachKey, listedApart } from "../lib/reach.js";

/** The method results of an answer, or null when the engine gave none. */
export const methodOf = (r) => (r?.ok && r.mgs_method ? r.mgs_method : null);

const NONE = '<abbr title="not available">n/a</abbr>';
const ft = (v) => (v === null || v === undefined || !Number.isFinite(v) ? "not available" : v < 0.01 ? "less than 0.01 ft" : `${feet(v)} ft`);
const cellFt = (v) => (v === null || v === undefined || !Number.isFinite(v) ? NONE : feetShort(v).replace("<", "&lt;"));
const cellNum = (v) => (v === null || v === undefined || !Number.isFinite(v) ? NONE : safe(value(v)));
/** Depths and levels to a tenth of a foot, as the drought file records them. */
const tenth = (v) => (v === null || v === undefined || !Number.isFinite(v) ? null : (Math.round(v * 10) / 10).toLocaleString("en-US"));
const cellTenth = (v) => tenth(v) ?? NONE;
const upper = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t);
const lower = (t) => (t ? t[0].toLowerCase() + t.slice(1) : t);
const yesNo = (v) => (v === true ? "yes" : v === false ? "no" : "not available");
const p = (t, cls = "") => (t ? `<p${cls ? ` class="${cls}"` : ""}>${safe(t)}</p>` : "");
/** A small table that never splits. head = column titles; a title that starts with "#" is set to the right, as a number. */
const smallTable = (cls, head, rows) => `<table class="${cls}"><thead><tr>${head.map((h) => (h.startsWith("#") ? `<th class="n">${h.slice(1)}</th>` : `<th>${h}</th>`)).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table>`;

/** Which values the method used, in a phrase: "the DNR county workbook's Vernon County Bedrock row". */
function sourcePhrase(m, up = false) {
  const u = m.values_used, county = u.county ? countyLabel(u.county) : "this county";
  const said = u.source === "county_workbook" ? `${WORKBOOK}'s ${county} ${u.slot} row` : `the statewide map, standing in because ${WORKBOOK} has no row for ${county} and this aquifer`;
  return up ? upper(said) : said;
}
/**
 * The site test in a word, and its reasons in plain words. Rule I: a rating of 4 or 5, or the high case affects a well.
 * short = the reasons in a sentence; tiny = the same in a few words, for the brief.
 */
export function siteTestWords(m) {
  const t = m.site_test, rating = m.rating.value, hit = t.wells_affected ?? t.reasons.filter((q) => q.startsWith("the high case affects")).length, checked = m.drought.compared ?? 0, reasons = [], tiny = [];
  if (t.reasons.includes("rating 4 or 5")) { reasons.push(`the evidence rating is ${rating}, and a rating of 4 or 5 calls for one`); tiny.push(`rating ${rating}`); }
  if (hit) { reasons.push(`the high case reaches the estimated pump in ${plural(hit, "neighbor well")} at drought water levels`); tiny.push(`the high case reaches ${plural(hit, "estimated pump")}`); }
  if (t.needed) return { word: "Needed", reasons, short: upper(reasons.join("; ")) + ".", tiny: upper(tiny.join("; ")) + "." };
  const ratingPart = rating === null ? "the evidence rating is not available" : `the evidence rating is ${rating}`;
  const wellPart = checked ? "the high case reaches no estimated pump that was checked" : "no neighbor well could be checked at drought water levels";
  return { word: "Not called for", reasons: [], short: `${upper(ratingPart)}, and ${wellPart}.`, tiny: `${rating === null ? "Rating not available" : `Rating ${rating}`}; ${checked ? "no estimated pump reached" : "no well could be checked"}.` };
}
/** The sentence of the site-test note that says size alone never calls for a test (the "large" withdrawal is undefined). */
const sizeSentence = (m) => m.site_test.note.match(/No withdrawal size[^]*$/)?.[0] ?? "";
/** The evidence rating with its words: "2 of 5", "Well tests (3 or more)". */
export const ratingWords = (m) => ({ value: m.rating.value === null ? "not available" : `${m.rating.value} of 5`, words: m.rating.words ? upper(m.rating.words) : "not available" });

/** The disagreement runs as rows: the county's central value first, then each second source. */
function splitRuns(m) {
  const d = m.disagreement; if (!d) return [];
  const runs = [{ name: "County central value", label: d.local.label, source: d.local.source, T: d.local.T, drop: d.local.drop_ft_at_check, range: m.central.range ?? null }];
  for (const q of [d, d.also].filter(Boolean)) runs.push({ name: "Second run", label: q.model.label, source: q.model.source, T: q.model.T, drop: q.model.drop_ft_at_check, range: q.model.range ?? null, ratio: q.ratio, by: q.by });
  return runs;
}
/** A second source in a few words, for the brief. */
const SHORT_SOURCE = { statewide_grid: "the statewide map", usgs_model_county_median: "the USGS model's county median", county_workbook: "the county's central value" };
const shortLabel = (q) => SHORT_SOURCE[q.source] ?? q.label;
/** The workbook's own words where it flags a row, as the engine quotes them. */
const flagWords = (q) => q?.text?.match(/\("([^"]+)"\)/)?.[1] ?? null;
/** Why both are run, in one sentence for each way rule G is applied. */
function splitWhy(q) {
  if (q.by === "rule_g") return `Rule G: ${q.local.label} (T ${value(q.local.T)} ft²/day) and ${q.model.label} (T ${value(q.model.T)} ft²/day) are ${q.ratio === null ? "far" : `${+q.ratio.toFixed(2)} times`} apart, more than 3 times.`;
  const words = flagWords(q);
  return `${WORKBOOK_UP} flags this row as a DISAGREEMENT${words ? `: "${words}"` : "."}${words && !/[.!?]$/.test(words) ? "." : ""}`;
}

/* ---------------- The four numbers, on the first sheet and the brief ---------------- */

/**
 * The method results in one ruled band: worst case (low T), central value with its range, evidence rating and site test,
 * all at the reading distance. Under them, a line when two sources disagree and both are run, and the karst storage runs.
 * size = "full" on the first sheet of the longer reports (the reasons and rules in words); "short" under the answer on the
 * one-page brief (a few words each); "side" at the top of the brief's right column, two by two, when the page is full.
 */
export function methodStrip(r, { size = "full" } = {}) {
  const m = methodOf(r), full = size === "full";
  if (!m) return `<section class="mres${size === "side" ? " side" : ""}"><p class="mr-head">The county screening values are not available for this answer.</p></section>`;
  const at = mileWords(m.worst.at_mi), days = plural(r.scenario.days, "day"), test = siteTestWords(m), rating = ratingWords(m), range = m.central.range, county = m.values_used.source === "county_workbook";
  const head = full ? `<p class="mr-head">${county ? `<b>By the county screening values</b>, ${safe(sourcePhrase(m))}, ${safe(REVIEWED)}` : `<b>By the county screening method</b>, with ${safe(sourcePhrase(m))}`}. ${safe(upper(at))} away after ${safe(days)}. The answer above uses the statewide map.</p>`
    : size === "short" ? `<p class="mr-head">${county ? `<b>By the county screening values</b> (${safe(WORKBOOK)}, ${safe(REVIEWED)}), ${safe(at)} away:` : `<b>By the county screening method</b>, with the statewide map standing in (no county row fits), ${safe(at)} away:`}</p>`
    : `<h2>By the county screening ${county ? "values" : "method"}, ${safe(at)} away</h2>`;
  const cell = (cls, label, big, small) => `<div class="mr-cell${cls ? ` ${cls}` : ""}"><dt>${label}</dt><dd><b>${big}</b><span>${small}</span></dd></div>`;
  const cells = [
    cell("", safe(m.worst.label), safe(ft(m.worst.drop_ft_at_check)), `T ${safe(value(m.worst.T))} ft²/day, S ${safe(value(m.worst.S))}`),
    cell("", "Central value", safe(ft(m.central.drop_ft_at_check)), range ? `Range ${safe(feet(range.low_ft))} to ${safe(ft(range.high_ft))}` : "Range not available"),
    cell("", "Evidence rating", safe(rating.value), `${safe(rating.words)}.${full ? " 1 is strongest." : ""}`),
    cell(m.site_test.needed ? "mr-test needed" : "mr-test", "Site test", safe(test.word), safe(full ? test.short : test.tiny))
  ].join("");
  const d = m.disagreement, runs = splitRuns(m), others = runs.slice(1).map((q) => `${safe(ft(q.drop))} by ${safe(shortLabel(q))}`);
  const split = !d ? "" : full ? `<p class="mr-split"><b>DISAGREEMENT, both run:</b> ${runs.slice(1).map((q) => `${safe(ft(q.drop))} with ${safe(q.label)} (T ${safe(value(q.T))} ft²/day)`).join("; ")}, against ${safe(ft(runs[0].drop))} with the county's central T ${safe(value(runs[0].T))} ft²/day. ${safe(splitWhy(d))}</p>`
    : `<p class="mr-split"><b>DISAGREEMENT:</b> ${others.join(" and ")}, against ${safe(ft(runs[0].drop))} by the county's central value. Both are run.</p>`;
  const karst = m.karst && full ? `<p class="mr-split"><b>Karst storage runs:</b> ${safe(ft(m.karst.low_S.drop_ft_at_check))} with S ${safe(value(m.karst.low_S.S))} and ${safe(ft(m.karst.high_S.drop_ft_at_check))} with S ${safe(value(m.karst.high_S.S))}.</p>` : "";
  const by = size === "side" ? `<p class="mr-by">${safe(sourcePhrase(m, true))}${county ? `, ${safe(REVIEWED)}` : ""}.</p>` : "";
  return `<section class="mres${size === "full" ? "" : ` ${size}`}" aria-label="County screening values">${head}<dl class="mr-cells">${cells}</dl>${split}${karst}${by}</section>`;
}

/* ---------------- The method-results sheet ---------------- */

const RING_HEAD = (m) => m.worst.rings.map((q) => `#${q.mi === 0.25 ? "¼" : q.mi === 0.5 ? "½" : miles(q.mi)} mi`);
/** One case as a table row: its values, then its drop at each ring, the reading distance in bold. */
function caseRow(m, c, name) {
  const rings = c.rings ?? null, at = m.worst.at_mi;
  const drops = rings ? rings.map((q) => `<td class="n${q.mi === at ? " at" : ""}">${cellFt(q.drop_ft)}</td>`).join("") : m.worst.rings.map((q) => `<td class="n${q.mi === at ? " at" : ""}">${q.mi === at ? cellFt(c.drop_ft_at_check) : ""}</td>`).join("");
  return `<tr><th scope="row">${safe(name)}</th><td class="n">${cellNum(c.T)}</td><td class="n">${cellNum(c.S)}</td><td class="n">${cellNum(c.leakance)}</td>${drops}</tr>`;
}
/** The drought rows, the wells nearest to losing their pump first: those the high case reaches, then the least water left, then those listed apart (lib/reach.js), then those not compared. */
export function droughtOrder(m) {
  const rank = (w) => (w.affected === true ? 0 : listedApart(w) ? 2 : w.affected === false ? 1 : 3), left = (w) => (w.water_above_pump_ft ?? Infinity) - (w.high_case_drop_ft ?? 0);
  return m.drought.wells.slice().sort((a, b) => rank(a) - rank(b) || left(a) - left(b) || String(a.label).localeCompare(String(b.label)));
}
const levelFrom = (w) => (w.level_source ? `${safe(w.level_source.name)}, ${safe(miles(w.level_source.dist_mi))} mi` : NONE);
const droughtRow = (w) => `<tr${w.affected === true ? ' class="over"' : ""}><td>${safe(w.label)}</td><td class="n">${cellTenth(w.drought_level_ft)}</td><td>${levelFrom(w)}</td><td class="n">${w.pump_depth_ft === null || w.pump_depth_ft === undefined ? NONE : `${safe(whole(w.pump_depth_ft))} est.`}</td><td class="n">${cellTenth(w.water_above_pump_ft)}</td><td class="n best">${cellFt(w.high_case_drop_ft)}</td><td class="n hit">${w.affected === null || w.affected === undefined ? NONE : safe(reachCell(w))}</td></tr>`;
export const DROUGHT_HEAD = `<colgroup><col style="width:23%"><col style="width:9.5%"><col style="width:27%"><col style="width:10.5%"><col style="width:10.5%"><col style="width:10%"><col style="width:9.5%"></colgroup><thead><tr><th>Neighbor well</th><th class="n">Drought level, ft down</th><th>Level from observation well</th><th class="n">Pump depth, ft, estimated</th><th class="n">Water above pump, ft</th><th class="n">High-case drop, ft</th><th class="n">Reaches the pump</th></tr></thead>`;
// The table of nearby pumping wells. When every rate has one source (the usual case), the source is named once above the table.
const pumpingSource = (w) => `${w.link && /^https?:/.test(w.link) ? `<a href="${safe(w.link)}">${safe(w.source)}</a>` : safe(w.source ?? "not available")}${w.period ? `, ${safe(w.period)}` : ""}`;
const pumpingHead = (one) => (one ? `<colgroup><col style="width:52%"><col style="width:16%"><col style="width:14%"><col style="width:18%"></colgroup><thead><tr><th>Pumping well</th><th class="n">Rate, gpm</th><th class="n">Miles</th><th class="n">Drop added, ft</th></tr></thead>`
  : `<colgroup><col style="width:30%"><col style="width:11%"><col style="width:10%"><col style="width:13%"><col style="width:36%"></colgroup><thead><tr><th>Pumping well</th><th class="n">Rate, gpm</th><th class="n">Miles</th><th class="n">Drop added, ft</th><th>Source of the rate</th></tr></thead>`);
const pumpingRow = (w, one) => `<tr><td>${safe(w.label)}</td><td class="n">${cellNum(w.gpm)}</td><td class="n">${w.distance_mi === null || w.distance_mi === undefined ? NONE : safe(miles(w.distance_mi))}</td><td class="n">${cellFt(w.drop_added_ft)}</td>${one ? "" : `<td>${pumpingSource(w)}</td>`}</tr>`;
const MOST_DROUGHT = 12, MOST_PUMPING = 10;

/** The heading of the drought part: what the comparison found. */
function droughtHead(m) {
  const d = m.drought, hit = d.wells.filter((w) => w.affected === true).length;
  if (!d.available) return "The drought comparison is not available here";
  if (hit) return `At drought water levels, the high case reaches the estimated pump in ${whole(hit)} of ${plural(d.compared, "well")} compared`;
  return d.compared === 1 ? "At drought water levels, the high case does not reach the estimated pump in the one well compared" : `At drought water levels, the high case reaches the estimated pump in none of the ${whole(d.compared)} wells compared`;
}
/** Where each cell of the county row is, in short: "Aquifer Values!F343, G343, H343". */
function cellsWords(cells) {
  if (!cells) return "";
  const group = (prefix) => { const refs = Object.entries(cells).filter(([k]) => k === prefix || k.startsWith(prefix + ".")).map(([, v]) => v); if (!refs.length) return ""; const sheet = refs[0].split("!")[0]; return `${sheet}!${refs.map((q) => (q.startsWith(sheet + "!") ? q.slice(sheet.length + 1) : q)).join(", ")}`; };
  return [["T", "T"], ["S", "S"], ["leakance", "leakance"], ["rating", "rating"], ["model.T", "USGS model T"]].map(([k, name]) => { const g = group(k); return g ? `${name}: ${g}` : ""; }).filter(Boolean).join("; ");
}
/** What the method used, row by row: the source, the row, its cells and sources, and the versions. */
function valuesUsedRows(r, m) {
  const u = m.values_used, county = u.source === "county_workbook";
  const rows = [["Values used", county ? `${u.label}` : `${u.label}. ${WORKBOOK_UP} has no row for ${u.county ? countyLabel(u.county) : "this place"} and the aquifer this well uses.`],
    county && ["County row", `${countyLabel(u.county)}, ${u.slot}: ${u.aquifer}, method ${u.method}`],
    county && u.cells && ["Cells of the workbook", cellsWords(u.cells)],
    county && u.sources?.length && ["Sources of the row", u.sources.map((q) => `${q.id} ${q.name}`).join("; ")],
    ["Values version", u.values_version ?? "not available"], ["Engine version", u.engine_version ?? r.meta.engine_version ?? "not available"],
    ["Values file", county ? u.file : `${u.file} (the statewide map)`], ["Statewide map built", u.grid_built ? longDate(u.grid_built) : "not available"]].filter(Boolean);
  return rows.map(([k, v]) => `<tr><th scope="row">${safe(k)}</th><td>${safe(publicWords(v))}</td></tr>`);
}
/** The method note that says how the two value sources relate, for the short report (the table above says which were used). */
const SOURCE_NOTES = /^How the two sources relate/;

/**
 * The method-results part of the longer reports. It always starts its own sheet (pages.js), the sheet after the finding.
 * full = the full report: every method note; the drought table lists every well in its own part at the end.
 */
export function methodPart(r, { full = false } = {}) {
  const m = methodOf(r);
  if (!m) return { id: "method", label: "Method results", head: "The county screening values are not available for this answer", blocks: [p("The engine gave no county method results for this answer, so none are shown.")] };
  const at = mileWords(m.worst.at_mi), days = plural(r.scenario.days, "day"), test = siteTestWords(m), rating = ratingWords(m), range = m.central.range, u = m.values_used, blocks = [];
  const head = `${u.source === "county_workbook" ? "By the county screening values" : "By the county screening method, with the statewide map standing in"}, the worst case is ${ft(m.worst.drop_ft_at_check).replace(/ ft$/, " feet")} and the central value ${ft(m.central.drop_ft_at_check).replace(/ ft$/, " feet")} ${at} away`;
  // The cases, ring by ring.
  const intro = `${sourcePhrase(m, true)}${u.source === "county_workbook" ? `, ${REVIEWED}` : ""}. The worst case (low T) uses the low T and low storage; the central value uses the central values, with a range from the high-T case to the low-T case. The main answer on sheet 1 and the rest of this report use the statewide map's 400-draw range.`;
  const nearby = m.nearby_pumping.available && m.worst.with_nearby_pumping_ft !== null ? ` With the nearby pumping wells added: worst case ${ft(m.worst.with_nearby_pumping_ft)}, central value ${ft(m.central.with_nearby_pumping_ft)}.` : "";
  blocks.push(`${p(intro)}${smallTable("mr-cases", ["Case", "#T, ft²/day", "#S", "#Leakance, per day", ...RING_HEAD(m)], [caseRow(m, m.worst, m.worst.label), caseRow(m, m.central, "Central value"), caseRow(m, m.highest, "Highest of the nine T and S pairings")])}
    ${p(`Drops in feet after ${days}. At ${at} the central value's range is ${range ? `${feet(range.low_ft)} to ${ft(range.high_ft)}` : "not available"}. Low T is not always the worst case at a distance, so all nine pairings of low, central and high T and S were run; the highest is shown at ${at} only.${nearby}`, "fine")}`);
  // Evidence rating and site test, side by side.
  const reasons = test.reasons.length ? `<ul class="dots">${test.reasons.map((t) => `<li>${safe(upper(t))}.</li>`).join("")}</ul>` : p(test.short);
  blocks.push(`<div class="two-up mr-two"><div><h3>Evidence rating: ${safe(rating.value)}</h3>${p(`${rating.words}. On the scale of ${WORKBOOK}, 1 is strongest and 5 weakest.${m.rating.source === "county_workbook" ? " The rating is the county row's." : " The rating is the statewide map's, as no county row fits."}`)}</div>
    <div class="${m.site_test.needed ? "mr-need" : ""}"><h3>Site test: ${safe(lower(test.word))}</h3>${reasons}${p(`Rule I calls for a site aquifer test when the evidence rating is 4 or 5, or when the high case reaches a neighbor well's estimated pump at drought water levels. ${sizeSentence(m)}`, "fine")}</div></div>`);
  // Both runs where two sources disagree (rule G), and karst storage both ways (rule F).
  const runs = splitRuns(m);
  if (runs.length) {
    const d = m.disagreement, whys = [d, d.also].filter(Boolean).map(splitWhy).join(" ");
    blocks.push(`<h3>DISAGREEMENT: ${runs.length === 2 ? "two sources are" : "the sources are"} more than 3 times apart, so both are run</h3>${p(whys)}${smallTable("mr-runs", ["Run", "Value used", "#T, ft²/day", `#Drop at ${miles(m.worst.at_mi)} mi, ft`, "#Its range, ft"], runs.map((q) => `<tr><th scope="row">${safe(q.name)}</th><td>${safe(upper(publicWords(q.label)))}</td><td class="n">${cellNum(q.T)}</td><td class="n best">${cellFt(q.drop)}</td><td class="n">${q.range ? `${cellFt(q.range.low_ft)} to ${cellFt(q.range.high_ft)}` : NONE}</td></tr>`))}`);
  }
  if (m.karst) {
    const k = m.karst;
    blocks.push(`<h3>Karst rock: storage is run both ways</h3>${p(publicWords(k.note))}${smallTable("mr-runs", ["Run", "#S", "#T, ft²/day", `#Drop at ${miles(m.worst.at_mi)} mi, ft`], [k.low_S, k.high_S].map((q) => `<tr><th scope="row">${safe(q.label)}</th><td class="n">${cellNum(q.S)}</td><td class="n">${cellNum(k.T)}</td><td class="n best">${cellFt(q.drop_ft_at_check)}</td></tr>`))}`);
  }
  // Nearby pumping wells, from public pumping rates, or the note that there are none.
  const np = m.nearby_pumping, pumping = np.wells.slice().sort((a, b) => (b.drop_added_ft ?? 0) - (a.drop_added_ft ?? 0) || (a.distance_mi ?? 0) - (b.distance_mi ?? 0));
  const npHead = np.available && np.wells.length ? `${plural(np.wells.length, "pumping well")} with a public pumping rate within ${whole(np.radius_mi)} miles ${np.wells.length === 1 ? "adds" : "add"} ${ft(np.total_added_ft)} ${at} away` : "No other pumping well with a public pumping rate is added";
  const sources = [...new Set(pumping.map(pumpingSource))], one = sources.length === 1;
  blocks.push(`<h3>${safe(npHead)}</h3>${p(publicWords(np.note))}${one ? `<p class="fine">Rates: ${sources[0]}. Drops added are ${safe(at)} away, with the central values.</p>` : ""}`);
  if (pumping.length) blocks.push({ table: "mr-pump", title: !full && pumping.length > MOST_PUMPING ? `The ${MOST_PUMPING} that add the most, of ${whole(pumping.length)}. The full report lists every one.` : "", again: "Nearby pumping wells", head: pumpingHead(one), rows: pumping.slice(0, full ? pumping.length : MOST_PUMPING).map((w) => pumpingRow(w, one)) });
  // The drought comparison, neighbor by neighbor.
  const order = droughtOrder(m), shown = order.slice(0, MOST_DROUGHT);
  blocks.push(`<h3>${safe(droughtHead(m))}</h3>${p(publicWords(m.drought.note))}${p(`Pump depths are estimates, not records: no public record gives the pump depth of a private well. A well counts as reached when the high-case drop is at least the water above its estimated pump at drought water levels.${reachKey(m.drought.wells) ? ` ${reachKey(m.drought.wells)}` : ""}`, "fine")}`);
  if (shown.length) blocks.push({ table: "mr-drought", title: order.length > shown.length ? `The first ${shown.length} of ${whole(order.length)}: the wells the high case reaches, then the least water left above the estimated pump. ${full ? "The last pages list every one." : "The full report lists every one."}` : "Every neighbor well in the same aquifer", again: "Neighbor wells at drought water levels", head: DROUGHT_HEAD, rows: shown.map(droughtRow) });
  // The values and versions behind every number above.
  blocks.push(`<h3>Values used</h3><table class="mr-used"><colgroup><col style="width:24%"><col style="width:76%"></colgroup><tbody>${valuesUsedRows(r, m).join("")}</tbody></table>`);
  // The notes go down in pairs, so a long list can run on to the next sheet instead of running off this one.
  const notes = [...(full ? m.notes : m.notes.filter((t) => SOURCE_NOTES.test(t))).map((t) => safe(publicWords(t))), ...(full ? [] : [`The full report lists all ${whole(m.notes.length)} method notes.`])];
  // The Methods and math line goes with the last group, so it never stands alone on a sheet.
  for (let i = 0; i < notes.length; i += 2) blocks.push(`${i ? "" : "<h3>Method notes</h3>"}<ul class="dots mr-notes">${notes.slice(i, i + 2).map((t) => `<li>${t}</li>`).join("")}</ul>${i + 2 >= notes.length ? methodsLine() : ""}`);
  return { id: "method", label: "Method results", head, blocks };
}

/**
 * Every neighbor well at drought water levels, for the end of the full report. Wells with neither a drought level nor an
 * estimated pump depth are counted, not listed: a row of n/a says nothing more (the downloads keep each one with its reason).
 * Null when the list is short enough for the method sheet.
 */
export function droughtPart(r) {
  const m = methodOf(r); if (!m || m.drought.wells.length <= MOST_DROUGHT) return null;
  const order = droughtOrder(m), hit = order.filter((w) => w.affected === true).length, listed = order.filter((w) => w.drought_level_ft !== null || w.pump_depth_ft !== null), rest = order.length - listed.length;
  const said = `${plural(listed.length, "neighbor well")} in the same aquifer with a drought water level or an estimated pump depth: the ${whole(hit)} the high case reaches first, then the least water left above the pump, then the wells listed apart. Pump depths are estimated. n/a means not available.${reachKey(listed) ? ` ${reachKey(listed)}` : ""}${rest ? ` The other ${plural(rest, "well")} ${rest === 1 ? "has" : "have"} neither; the wells table (CSV) gives each one's reason.` : ""}`;
  return { id: "drought", label: "Every well at drought levels", head: "Every neighbor well at drought water levels", blocks: [p(said), { table: "mr-drought", title: "", again: "Every neighbor well at drought water levels", head: DROUGHT_HEAD, rows: listed.map(droughtRow) }] };
}

/* ---------------- The downloads ---------------- */

/** The drought rows by neighbor record id, for the wells table (CSV). A neighbor with no row (another aquifer) is not in it. */
export function droughtById(r) { const m = methodOf(r); return new Map((m?.drought.wells ?? []).map((w) => [w.id, w])); }

/**
 * The method results as rows of part, item, value, unit and note, for a table program. Missing values say "not available".
 * The first rows carry the draft sentence and the versions, so the file is never read without them.
 */
export function methodCsvRows(r, { draft, publisher }) {
  const m = methodOf(r), rows = [], add = (part, item, v, unit = "", note = "") => rows.push([part, item, v === null || v === undefined || v === "" ? "not available" : v, unit, note]);
  add("report", "draft", draft); add("report", "made_by", `${publisher}. Screening estimate.`); add("report", "engine_version", r.meta?.engine_version); add("report", "values_version", r.meta?.values_version ?? m?.values_used.values_version);
  add("report", "data_date", r.meta?.data_date); add("report", "latitude", r.scenario.lat); add("report", "longitude", r.scenario.lon); add("report", "rate", r.scenario.rate_gpd, "gallons a day"); add("report", "days", r.scenario.days, "days"); add("report", "well_depth", r.scenario.depth_ft, "ft");
  if (!m) { add("method", "results", null, "", "The engine gave no county method results for this answer."); return rows; }
  const u = m.values_used;
  for (const k of ["source", "label", "values_version", "engine_version", "row_key", "county", "slot", "aquifer", "method", "file", "grid_built"]) add("values_used", k, u[k]);
  for (const q of u.sources ?? []) add("values_used", `source ${q.id}`, q.name);
  for (const [k, v] of Object.entries(u.cells ?? {})) add("values_used", `cell ${k}`, v);
  add("rating", "value", m.rating.value, "1 to 5, 1 strongest"); add("rating", "words", m.rating.words); add("rating", "source", m.rating.source);
  for (const [part, c] of [["worst", m.worst], ["central", m.central], ["highest", m.highest]]) {
    add(part, "label", c.label); add(part, "T", c.T, "ft2/day"); add(part, "S", c.S); add(part, "leakance", c.leakance, "per day"); add(part, "at_mi", c.at_mi, "miles"); add(part, "drop_at_reading_distance", c.drop_ft_at_check, "ft");
    if ("with_nearby_pumping_ft" in c) add(part, "drop_with_nearby_pumping", c.with_nearby_pumping_ft, "ft");
    if (c.range) { add(part, "range_low", c.range.low_ft, "ft"); add(part, "range_high", c.range.high_ft, "ft"); }
    for (const q of c.rings ?? []) add(part, `drop_at_${q.mi}_mi`, q.drop_ft, "ft");
  }
  if (!m.disagreement) add("disagreement", "flagged", "no");
  for (const [i, q] of [m.disagreement, m.disagreement?.also].filter(Boolean).entries()) {
    const part = i ? "disagreement_also" : "disagreement"; add(part, "flagged", "yes"); add(part, "by", q.by); add(part, "ratio", q.ratio, "times");
    add(part, "local_T", q.local.T, "ft2/day", publicWords(q.local.label)); add(part, "local_drop", q.local.drop_ft_at_check, "ft"); add(part, "model_T", q.model.T, "ft2/day", publicWords(q.model.label)); add(part, "model_source", q.model.source); add(part, "model_drop", q.model.drop_ft_at_check, "ft");
    if (q.model.range) { add(part, "model_range_low", q.model.range.low_ft, "ft"); add(part, "model_range_high", q.model.range.high_ft, "ft"); }
    add(part, "text", publicWords(q.text));
  }
  if (!m.karst) add("karst", "run", "no");
  else { add("karst", "T", m.karst.T, "ft2/day"); for (const [k, q] of [["low_S", m.karst.low_S], ["high_S", m.karst.high_S]]) { add("karst", k, q.S, "", q.label); add("karst", `${k}_drop`, q.drop_ft_at_check, "ft"); } add("karst", "note", publicWords(m.karst.note)); }
  add("site_test", "needed", yesNo(m.site_test.needed)); add("site_test", "wells_affected", m.site_test.wells_affected, "wells");
  add("site_test", "wells_short_before_pumping", m.site_test.wells_short_before_pumping, "wells"); add("site_test", "wells_short_from_existing_pumping", m.site_test.wells_short_from_existing_pumping, "wells"); if (m.site_test.listed_apart) add("site_test", "listed_apart", m.site_test.listed_apart);
  for (const t of m.site_test.reasons) add("site_test", "reason", t); add("site_test", "note", m.site_test.note);
  add("drought", "available", yesNo(m.drought.available)); add("drought", "compared", m.drought.compared, "wells"); add("drought", "wells_listed", m.drought.wells.length, "wells", "Each well's numbers are in the wells table (CSV) and the JSON download."); add("drought", "note", m.drought.note);
  const np = m.nearby_pumping; add("nearby_pumping", "available", yesNo(np.available)); add("nearby_pumping", "radius", np.radius_mi, "miles"); add("nearby_pumping", "total_added", np.total_added_ft, "ft"); add("nearby_pumping", "note", publicWords(np.note));
  for (const w of np.wells) { add("nearby_pumping_well", `${w.id} rate`, w.gpm, "gpm", w.label); add("nearby_pumping_well", `${w.id} distance`, w.distance_mi, "miles", w.label); add("nearby_pumping_well", `${w.id} drop_added`, w.drop_added_ft, "ft", `${w.source ?? ""}${w.period ? `, ${w.period}` : ""}`); }
  m.notes.forEach((t, i) => add("notes", String(i + 1), publicWords(t)));
  return rows;
}

/**
 * The method results at the top of the JSON download: the versions, which values were used, and the whole result.mgs_method.
 * The key is the result's own, so spreading the result after it keeps it here, near the top, and never writes it twice.
 */
export function methodJson(r) {
  const m = methodOf(r);
  return { engine_version: r.meta?.engine_version ?? null, values_version: r.meta?.values_version ?? m?.values_used.values_version ?? null, values_source: m?.values_used.source ?? null, mgs_method: m };
}
