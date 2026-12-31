// Runs 17 published pumping measurements through the tool's own modules and the values in its grid, and compares. node tools/hindcast.mjs  -> data/notes/hindcast.json
// The screens take one steady amount for up to a year. These cases have several wells, short tests or many years, so they are run here with the same parts: the same rock
// column, aquifer rule, values, riverbed states, 400 draws and drawdown formulas.
// Each case is also run with the county method (result.mgs_method on the screens): the DNR county workbook's low, central and high values for the county and the
// aquifer the well uses (method.js workbookRow, values.js mgsCases), the river at its middle bed state, as engine/method.js runs them. Cases outside Missouri have no
// county row; their county results say so. node tools/hindcast.mjs dry prints without writing the file.
import { readFileSync, writeFileSync } from "node:fs";
import { loadSite } from "../engine/site.js";
import { columnAt } from "../engine/column.js";
import { GROUPS, groupOf, boundariesFor, chooseMethod, workbookRow, comparisonOf } from "../engine/method.js";
import { unitForDepth, openHole, restingLevel, UNCONFINED_SAND } from "../engine/pumpedwell.js";
import { valuesFor, mgsCases, rowUsable } from "../engine/values.js";
import { karstStorageRuns } from "../engine/rules.js";
import { makeDraws, percentile } from "../engine/ensemble.js";
import { makeMixedField, mixedDrops, MIDDLE_BED } from "../engine/riverbed.js";
import { thinnedDrop } from "../engine/thinning.js";
import { ENGINE_VERSION } from "../engine/version.js";
const app = new URL("../", import.meta.url).pathname, get = (path) => JSON.parse(readFileSync(app + path)), short = (v) => (v < 0.01 ? +v.toPrecision(1) : v < 10 ? +v.toFixed(2) : v < 100 ? +v.toFixed(1) : Math.round(v));

/**
 * The county method on one measured case: the worst case (low T), the central value and its range (between the high-T and low-T cases), the highest of the nine T and S
 * pairings, and the karst and DISAGREEMENT runs where the row calls for them, each with the case's own wells, rates, times and read points. null values with a note
 * when there is no county row.
 */
function countyRuns({ c, site, group, code, leaky, lines, wells, read, real }) {
  const row = workbookRow(site, group, code);
  if (!rowUsable(row)) {
    const why = !site.county ? "No county values: the test site is outside Missouri." : row ? `No county values: the ${row.key} row is missing a low, central or high T or S.` : `No county values: the DNR county workbook has no ${site.county} County row for the ${GROUPS[group]?.name ?? "aquifer"} that the well uses.`;
    return { row_key: null, worst: null, central: null, low: null, high: null, highest: null, inside: null, note: why };
  }
  const three = { T: row.T, S: row.S, leakance: row.leakance }, karst = karstStorageRuns({ method: row.method, setting: row.aquifer, S: three.S });
  // A DISAGREEMENT row is run against the value the workbook compared it with, as engine/method.js does.
  const modelT = row.disagreement ? comparisonOf(row)?.T ?? null : null;
  const cases = mgsCases(three, { leaky, karst, modelT, longSand: group === "ALV" && c.day >= 30 });
  const draws = cases.map((k) => ({ T: k.T, S: k.S, leakance: k.leakance ?? 0 }));
  const rows = mixedDrops(makeMixedField({ wells: [{ x: 0, y: 0, gpm: 0 }, ...wells], receptors: read, lines, draws, lastDay: c.day, minRadiusFt: c.in_well ? 0.5 : c.nearest_ft ?? 1, onlyBed: MIDDLE_BED }), c.day), n = draws.length;
  const dropOf = (id) => { const d = cases.findIndex((k) => k.id === id); if (d < 0) return null; let sum = 0; for (let i = 0; i < read.length; i++) sum += rows[i * n + d]; return real(Math.max(0, sum / read.length)); };
  const worst = dropOf("worst"), central = dropOf("central"), ends = [worst, central, dropOf("high_T")], low = Math.min(...ends), high = Math.max(...ends);
  const highest = Math.max(...cases.filter((k) => k.id.startsWith("T_")).map((k) => dropOf(k.id)));
  return { row_key: row.key, method: row.method, rating: row.rating, worst: short(worst), central: short(central), low: short(low), high: short(high), highest: short(highest),
    inside: low <= c.measured && c.measured <= high, inside_highest: low <= c.measured && c.measured <= Math.max(high, highest), central_over_measured: +(central / c.measured).toFixed(2),
    karst: karst ? { low_S: short(dropOf("karst_low")), high_S: short(dropOf("karst_high")) } : null, model: modelT ? short(dropOf("model")) : null, note: null };
}

/** One measured case: the low, best and high the tool gives at the same place and time, and the county method's numbers. */
export async function runCase(c, load = get) {
  const at = c.values_from ?? c, site = await loadSite(at, { radius_mi: 5, get: load }), column = columnAt(site, at.lat, at.lon)?.column; if (!column) return null;
  const unit = c.unit ?? unitForDepth(column, c.depth_ft, c.casing_ft ?? null), group = groupOf(unit), open = openHole(site, column, group, c.depth_ft, c.casing_ft ?? null), values = valuesFor(site, group, column, open, { T: null, S: null, leakance: null }, c.day);
  const level = restingLevel(site, group, c.depth_ft, open, values.static_map_ft), { lines } = boundariesFor({ group, site, column, needed_gpm: 1, river: "auto", walls: "auto" }), thick = UNCONFINED_SAND.includes(unit) ? Math.max(3, open.bottom - Math.max(level.ft, open.top)) : null;
  const wells = c.wells.map((w) => ({ x: w.x, y: w.y, periods: w.steps.filter(([, change]) => change).map(([day, change]) => ({ gpm: change, startDay: day })) })), read = c.read;
  // As in the engine (assess.js step 2): thin sand is corrected for thinning, and rock can fall no farther than the water above the bottom of the aquifer.
  const cap = Math.max(3, open.bottom - level.ft), real = (s) => (thick === null ? Math.min(s, cap) : thinnedDrop(s, thick).drop_ft ?? thick);
  const run = (T) => {
    const draws = makeDraws({ T, S: values.S, leakance: values.leakance }), rows = mixedDrops(makeMixedField({ wells: [{ x: 0, y: 0, gpm: 0 }, ...wells], receptors: read, lines, draws, lastDay: c.day, minRadiusFt: c.in_well ? 0.5 : c.nearest_ft ?? 1 }), c.day), n = draws.length;
    const drops = Float64Array.from({ length: n }, (_, d) => { let sum = 0; for (let i = 0; i < read.length; i++) sum += rows[i * n + d]; return real(Math.max(0, sum / read.length)); }).sort();
    return [0.1, 0.5, 0.9].map((share) => percentile(drops, share));
  };
  const [low, best, high] = run(c.in_well ? values.spot : values.area), second = values.second_T ? run(values.second_T) : null;
  const method = chooseMethod({ group, site, column, leaky: values.leakance !== null, boundaries: lines }).code;
  const county = countyRuns({ c, site, group, code: method, leaky: values.leakance !== null, lines, wells, read, real });
  return { case: c.case, place: c.place, report: c.report, page: c.page, pumping: c.pumping, where: c.where, measured: c.measured, measured_text: c.measured_text ?? null, best: short(best), low: short(low), high: short(high), best_over_measured: +(best / c.measured).toFixed(2), inside: low <= c.measured && c.measured <= high,
    helped_set_values: c.helped_set_values, second_best: second && short(second[1]), inside_either: (low <= c.measured && c.measured <= high) || Boolean(second && second[0] <= c.measured && c.measured <= second[2]), unit, method, T: short(values.area.p50), S: +values.S.p50.toPrecision(2), note: c.values_from ? `The test site is just off the map. The values come from the nearest mapped square mile, ${c.values_from.miles} miles away.` : null,
    county };
}

/** The county method's counts and sentence over the cases that have county values. */
function countySummary(out) {
  const ran = out.filter((r) => r.county?.row_key), own = ran.filter((r) => !r.helped_set_values), inside = ran.filter((r) => r.county.inside).length;
  const outside = out.filter((r) => /outside Missouri/.test(r.county?.note ?? "")).length, others = out.length - ran.length - outside;
  const factor = ran.map((r) => Math.max(r.county.central_over_measured, 1 / Math.max(r.county.central_over_measured, 1e-3))).sort((a, b) => a - b);
  return { what: "The county method (the DNR county workbook's values, reviewed by Missouri Geological Survey staff): the measured drop against the range between its high-T and low-T cases.",
    cases_run: ran.length, no_county_values: out.length - ran.length, inside, inside_with_highest_pairing: ran.filter((r) => r.county.inside_highest).length,
    independent: { cases: own.length, inside: own.filter((r) => r.county.inside).length }, typical_factor_off: factor.length ? factor[factor.length >> 1] : null,
    no_county_values_why: [...new Set(out.filter((r) => !r.county?.row_key).map((r) => r.county?.note ?? "Outside the area this tool covers."))],
    sentence: `With the county values, ${inside} of ${ran.length} published measurements fell inside the range from the high-T case to the low-T case. ${outside} ${outside === 1 ? "is" : "are"} outside Missouri${others ? ` and ${others} ${others === 1 ? "has" : "have"} no county row for the aquifer used` : ""}, so no county values apply there.` };
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const out = []; for (const c of get("tools/hindcast_cases.json").cases) { const r = await runCase(c); out.push(r ?? { case: c.case, place: c.place, report: c.report, page: c.page, measured: c.measured, best: null, low: null, high: null, inside: null, helped_set_values: c.helped_set_values, note: "Outside the area this tool covers.", county: null }); }
  const ran = out.filter((r) => r.best !== null), own = ran.filter((r) => !r.helped_set_values), factor = ran.map((r) => Math.max(r.best_over_measured, 1 / Math.max(r.best_over_measured, 1e-3))).sort((a, b) => a - b);
  const report = { made: new Date().toISOString().slice(0, 10), made_by: "site/drawdown/tools/hindcast.mjs", engine_version: ENGINE_VERSION, values_version: get("data/values/county_values.json").values_version,
    what: "Published measurements of how far pumping lowered water levels, against what this tool gives at the same place, amount and time. Collected by an outside review.", cases_run: ran.length, inside: ran.filter((r) => r.inside).length, independent: { cases: own.length, inside: own.filter((r) => r.inside).length }, typical_factor_off: factor[factor.length >> 1],
    sentence: `In checks against ${ran.length} published measurements, ${ran.filter((r) => r.inside).length} fell inside the range. ${ran.length - own.length} of them also helped set values somewhere in the build, so this is a consistency check, not a blind test. Of the ${own.length} that played no part, ${own.filter((r) => r.inside).length} are inside.`,
    county_method: countySummary(out), cases: out };
  if (process.argv[2] !== "dry") writeFileSync(app + "data/notes/hindcast.json", JSON.stringify(report, null, 1));
  for (const r of out) console.log(String(r.case).padStart(2), r.place.padEnd(42).slice(0, 42), "measured", String(r.measured).padEnd(6), "tool", r.best, `(${r.low} to ${r.high})`, r.inside ? "inside" : "OUTSIDE", r.best_over_measured, r.unit, r.method, "T", r.T, "S", r.S, r.second_best !== null && r.second_best !== undefined ? `second ${r.second_best}` : "", r.helped_set_values ? "*" : "",
    "| county", r.county?.row_key ? `${r.county.row_key} ${r.county.central} (${r.county.low} to ${r.county.high}) worst ${r.county.worst} ${r.county.inside ? "inside" : "OUTSIDE"}` : r.county?.note ?? "");
  console.log(report.sentence, "independent:", JSON.stringify(report.independent));
  console.log(report.county_method.sentence, "independent:", JSON.stringify(report.county_method.independent));
}
