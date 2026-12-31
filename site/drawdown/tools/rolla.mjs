// The two golden site cases of the drawdown method (MASTER_BRIEF item 5, DEC-80): Rolla and Vernon County.
//
//   node tools/rolla.mjs            reruns both and prints every number the Rolla case gives, then Vernon County's
//   node tools/rolla.mjs --json     the same, as the JSON that would be recorded
//   node tools/rolla.mjs --record   reruns both and writes engine/tests/golden/cases.json
//
// engine/tests/cases.test.js reruns both cases with these same functions and fails when any recorded number moves by
// more than TOLERANCE. No number here is typed in: each case is worked out by the engine from its inputs, and the Rolla
// inputs come from the data (Rolla's center from data/places.json, the depth from the rock grid at the point).
//
// Rerecording. When a change to the engine or its data moves a number on purpose: bump ENGINE_VERSION in
// engine/version.js, run node tools/rolla.mjs --record from site/drawdown, and read the "why_changed" lines it writes.
// --record refuses to write changed numbers under the same ENGINE_VERSION and values_version, so a number can never
// change quietly.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { loadSite, placeAlong, milesBetween } from "../engine/site.js";
import { assess, RING_MI } from "../engine/assess.js";
import { columnAt } from "../engine/column.js";
import { GROUPS, feetText, tText, sText } from "../engine/names.js";
import { ENGINE_VERSION } from "../engine/version.js";
import { VALUES_PATH } from "../engine/values.js";
import { FT3_DAY_PER_GPM, FEET_PER_MILE } from "../engine/units.js";

export const CASES_FILE = new URL("../engine/tests/golden/cases.json", import.meta.url).pathname;
const app = new URL("../", import.meta.url).pathname;
export const readApp = (path) => JSON.parse(readFileSync(app + path, "utf8"));

/** Where both cases are read: the brief gives the old Vernon County answer at 5 miles, so both are read there. */
export const READ_MI = 5;
/** Wells are loaded out to this many miles, as on the site screen. */
export const RADIUS_MI = 5;
/**
 * How far a recorded number may move before the test fails: 0.1 percent of itself, or 0.000001 when that is larger
 * (the engine writes drops to 6 significant digits and calls anything under a millionth of a foot zero, so a last-digit
 * change from another computer's arithmetic stays inside; any change to the method or the data does not).
 * Text that names something (units, methods, row keys, well ids and labels, sources) must match exactly.
 */
export const TOLERANCE = { share: 0.001, floor: 0.000001 };

/** The brief's Vernon County case (the Marmaton River case that the old tool answered with 1.8 ft at 5 miles). */
export const VERNON = { lat: 38.0191, lon: -94.2937, depth_ft: 1050, rate_gpd: 1000000, days: 180 };
/** What the tool gave for Vernon County before the method upgrade, as the brief records it. */
export const OLD_VERNON = { drop_ft_at_5_mi: 1.8, range_ft: { low: 0.25, high: 5.1 }, said: "1.8 ft at 5 miles, likely range 0.25 to 5.1 ft",
  source: "MASTER_BRIEF item 5: what the tool gave for this case before the method upgrade",
  checked: "On 2026-12-31 the engine from before the method upgrade (the D1-era drawdown tool) was run on these inputs read at 5 miles: 1.8 ft, likely 0.25 to 5.1 ft. That is the statewide map's answer (the middle and the 10th to 90th percentiles of 400 draws)." };
/** The Rolla case: a point this far and this way from Rolla's center, pumping this much for this long. */
export const ROLLA = { town: "Rolla", miles: 2, bearing_deg: 0, rate_gpd: 1000000, days: 180 };

// ---------------------------------------------------------------------------------------------------------------
// The inputs
// ---------------------------------------------------------------------------------------------------------------

/** Rolla's center: the U.S. Census Bureau town point in data/places.json. */
export function rollaCenter(get = readApp) {
  const places = get("data/places.json"), row = places.rows.find(([name, kind]) => name === ROLLA.town && kind === "town");
  if (!row) throw new Error(`data/places.json has no town row named "${ROLLA.town}".`);
  const [name, kind, lat, lon, county] = row;
  return { name, kind, lat, lon, county, source: places.source };
}

/** The deepest layer of the Ozark aquifer group (names.js GROUPS.OZ) in a rock column, or null. */
export function deepestOzark(column) {
  const ozark = column.filter((l) => GROUPS.OZ.units.includes(l.code));
  return ozark.length ? ozark[ozark.length - 1] : null;
}

/**
 * The Rolla inputs, worked out from the data: the point 2 miles due north of the center (site.js placeAlong), and a
 * well depth that reaches the bottom of the deepest Ozark aquifer layer in the rock column there (column.js columnAt).
 * Returns { scenario, site, how }.
 */
export async function rollaInputs(get = readApp) {
  const center = rollaCenter(get), point = placeAlong(center, ROLLA.miles, ROLLA.bearing_deg);
  const site = await loadSite(point, { radius_mi: RADIUS_MI, get }), found = columnAt(site, point.lat, point.lon);
  if (!found) throw new Error("No rock column is mapped 2 miles north of Rolla.");
  const deepest = deepestOzark(found.column);
  if (!deepest) throw new Error("The rock column 2 miles north of Rolla has no Ozark aquifer layer.");
  const depth_ft = Math.round(deepest.bot_ft);
  const scenario = { lat: point.lat, lon: point.lon, depth_ft, rate_gpd: ROLLA.rate_gpd, days: ROLLA.days };
  const how = {
    center: { name: center.name, lat: center.lat, lon: center.lon, county: center.county, from: "data/places.json, the town row \"Rolla\"", source: center.source },
    point: { rule: `placeAlong(center, ${ROLLA.miles}, ${ROLLA.bearing_deg}) in engine/site.js: ${ROLLA.miles} miles due north, at 69 miles to a degree of latitude`,
      lat: point.lat, lon: point.lon, miles_from_center: +milesBetween(center, point).toFixed(6) },
    column: found.column.map((l) => ({ code: l.code, top_ft: l.top_ft, bot_ft: l.bot_ft })),
    depth: { rule: "the bottom of the deepest Ozark aquifer layer (engine/names.js GROUPS.OZ: OZU, OZM, OZL) in the rock column at the point (engine/column.js columnAt), rounded to the foot",
      layer: deepest.code, layer_name: deepest.name, layer_top_ft: deepest.top_ft, layer_bot_ft: deepest.bot_ft, depth_ft },
    pumping: `${ROLLA.rate_gpd.toLocaleString("en-US")} gallons a day for ${ROLLA.days} days, as the brief sets it`
  };
  return { scenario, site, how };
}

/** The Vernon County inputs: the brief's, unchanged. */
export async function vernonInputs(get = readApp) {
  const site = await loadSite(VERNON, { radius_mi: RADIUS_MI, get });
  return { scenario: { ...VERNON }, site, how: { rule: "MASTER_BRIEF item 5 and ARCHITECTURE section 6: 38.0191, -94.2937; a 1,050-foot well; 1,000,000 gallons a day for 180 days. Nothing is worked out." } };
}

// ---------------------------------------------------------------------------------------------------------------
// The numbers kept from one result
// ---------------------------------------------------------------------------------------------------------------

const ringsOf = (rings) => rings.map((r) => ({ mi: r.mi, p10: r.p10, p50: r.p50, p90: r.p90 }));
const triple = (r) => r && { p10: r.p10, p50: r.p50, p90: r.p90 };
const dropRings = (rings) => rings.map((r) => ({ mi: r.mi, drop_ft: r.drop_ft }));
const runOf = (b) => b && { T: b.T, drop_ft_at_check: b.drop_ft_at_check, source: b.source ?? null };

/** The statewide map's answer (the main answer, 400 draws), read at the result's reading distance. */
function statewideOf(r) {
  return {
    unit: r.well.unit, group: r.well.group, method: r.method.code, boundaries: r.method.boundaries.length,
    open_from_ft: r.well.open_from_ft, open_to_ft: r.well.open_to_ft, static_ft: r.well.static_ft, most_it_can_fall_ft: r.well.most_it_can_fall_ft, wet_thickness_ft: r.well.wet_thickness_ft,
    values: { T: triple(r.values.T), S: triple(r.values.S), leakance: triple(r.values.leakance), evidence_rating: r.values.evidence.rating ?? null },
    at_mi: r.headline.at_mi, p10: r.headline.p10, p50: r.rings.find((q) => q.mi === r.headline.at_mi)?.p50 ?? null, p90: r.headline.p90,
    rings: ringsOf(r.rings),
    capacity: { verdict: r.capacity.verdict, wells_needed: r.capacity.wells_needed },
    neighbors: { total: r.counts.total, same_aquifer: r.counts.same_aquifer, reached: r.counts.reached },
    second_answer: r.second_answer ? { T: triple(r.second_answer.T), drop_1mi: r.second_answer.drop_1mi } : null,
    workbook_compare: r.workbook ? { key: r.workbook.key, drop_1mi: r.workbook.drop_1mi, ratio: r.workbook.ratio } : null
  };
}

/** Every number of result.mgs_method (ARCHITECTURE section 6), without its sentences. */
function methodOf(m) {
  const u = m.values_used;
  const disagreement = m.disagreement && { ratio: m.disagreement.ratio, by: m.disagreement.by, local: runOf(m.disagreement.local), model: runOf(m.disagreement.model),
    also: m.disagreement.also ? { ratio: m.disagreement.also.ratio, by: m.disagreement.also.by, local: runOf(m.disagreement.also.local), model: runOf(m.disagreement.also.model) } : null };
  return {
    values_used: { source: u.source, values_version: u.values_version, row_key: u.row_key, engine_version: u.engine_version, county: u.county, slot: u.slot, aquifer: u.aquifer, method: u.method,
      sources: u.sources, cells: u.cells, grid_built: u.grid_built },
    rating: { value: m.rating.value, words: m.rating.words, source: m.rating.source },
    worst: { T: m.worst.T, S: m.worst.S, leakance: m.worst.leakance, at_mi: m.worst.at_mi, drop_ft_at_check: m.worst.drop_ft_at_check, with_nearby_pumping_ft: m.worst.with_nearby_pumping_ft, rings: dropRings(m.worst.rings) },
    central: { T: m.central.T, S: m.central.S, leakance: m.central.leakance, at_mi: m.central.at_mi, drop_ft_at_check: m.central.drop_ft_at_check, range: { low_ft: m.central.range.low_ft, high_ft: m.central.range.high_ft },
      with_nearby_pumping_ft: m.central.with_nearby_pumping_ft, rings: dropRings(m.central.rings) },
    highest: { T: m.highest.T, S: m.highest.S, leakance: m.highest.leakance, at_mi: m.highest.at_mi, drop_ft_at_check: m.highest.drop_ft_at_check },
    disagreement,
    karst: m.karst && { T: m.karst.T, low_S: { S: m.karst.low_S.S, drop_ft_at_check: m.karst.low_S.drop_ft_at_check }, high_S: { S: m.karst.high_S.S, from: m.karst.high_S.from ?? null, drop_ft_at_check: m.karst.high_S.drop_ft_at_check } },
    site_test: { needed: m.site_test.needed, reasons: m.site_test.reasons, wells_affected: m.site_test.wells_affected,
      wells_short_before_pumping: m.site_test.wells_short_before_pumping, wells_short_from_existing_pumping: m.site_test.wells_short_from_existing_pumping },
    drought: droughtOf(m.drought),
    nearby_pumping: { available: m.nearby_pumping.available, radius_mi: m.nearby_pumping.radius_mi, at_mi: m.nearby_pumping.at_mi, total_added_ft: m.nearby_pumping.total_added_ft,
      other_aquifer: m.nearby_pumping.other_aquifer, no_rate: m.nearby_pumping.no_rate,
      wells: m.nearby_pumping.wells.map((w) => ({ id: w.id, label: w.label, gpm: w.gpm, source: w.source, period: w.period, distance_mi: w.distance_mi, drop_added_ft: w.drop_added_ft })) }
  };
}

/**
 * The drought rows. Many neighbors borrow their drought level from the same observation well, so each observation well
 * is written once (observation_wells) and each row names it by id with its own distance (level_dist_mi).
 */
function droughtOf(d) {
  const seen = new Map();
  for (const w of d.wells) if (w.level_source && !seen.has(w.level_source.id)) {
    const o = w.level_source;
    seen.set(o.id, { id: o.id, name: o.name, percentile: o.percentile, from: o.from, to: o.to, months: o.months, drought_ft: o.drought_ft, median_ft: o.median_ft, shift_ft: o.shift_ft });
  }
  return { available: d.available, compared: d.compared, rows: d.wells.length, affected: d.wells.filter((w) => w.affected === true).length,
    short_before_pumping: d.short_before_pumping, short_from_existing_pumping: d.short_from_existing_pumping,
    observation_wells: [...seen.values()],
    wells: d.wells.map((w) => ({ id: w.id, label: w.label, drought_level_ft: w.drought_level_ft, level_from: w.level_source?.id ?? null, level_dist_mi: w.level_source?.dist_mi ?? null,
      pump_depth_ft: w.pump_depth_ft, pump_depth_estimated: w.pump_depth_estimated, water_above_pump_ft: w.water_above_pump_ft, high_case_drop_ft: w.high_case_drop_ft,
      existing_pumping_drop_ft: w.existing_pumping_drop_ft, affected: w.affected, status: w.status })) };
}

/** The same county runs read at the screens' default distance (1 mile): the reading-distance numbers only. */
function atOneMileOf(r) {
  const m = r.mgs_method;
  return { at_mi: r.headline.at_mi, statewide: { p10: r.headline.p10, p50: r.rings.find((q) => q.mi === r.headline.at_mi).p50, p90: r.headline.p90 },
    worst_ft: m.worst.drop_ft_at_check, central_ft: m.central.drop_ft_at_check, range: { low_ft: m.central.range.low_ft, high_ft: m.central.range.high_ft }, highest_ft: m.highest.drop_ft_at_check,
    disagreement: m.disagreement && { local_ft: m.disagreement.local.drop_ft_at_check, model_ft: m.disagreement.model.drop_ft_at_check },
    karst: m.karst && { low_S_ft: m.karst.low_S.drop_ft_at_check, high_S_ft: m.karst.high_S.drop_ft_at_check } };
}

/** The sentences, for a reader of the file. They are not compared: wording can change without any number changing. */
function wordsOf(r) {
  const m = r.mgs_method;
  return { headline: { answer: r.headline.answer, range: r.headline.range, context: r.headline.context, near: r.headline.near, second: r.headline.second ?? null },
    values_label: m.values_used.label, disagreement: m.disagreement?.text ?? null, karst: m.karst?.note ?? null, site_test: m.site_test.note,
    drought: m.drought.note, nearby_pumping: m.nearby_pumping.note, notes: m.notes };
}

// ---------------------------------------------------------------------------------------------------------------
// By hand: the county runs at the reading distance from the textbook formula, so a reviewer can redo them
// ---------------------------------------------------------------------------------------------------------------

/**
 * The Hantush-Jacob leaky well function W(u, r/B), and the Theis W(u) when r/B is 0, worked out here directly from its
 * integral, not with the engine's code: W(u, b) = integral from u to infinity of exp(-y - b^2 / (4y)) / y dy.
 * With y = e^z it is the integral of exp(-e^z - b^2 e^-z / 4) dz, done with Simpson's rule on 20,000 steps.
 */
export function wellFunction(u, rOverB = 0) {
  const from = Math.log(u), to = Math.log(u + 60), steps = 20000, h = (to - from) / steps;
  const f = (z) => { const y = Math.exp(z); return Math.exp(-y - (rOverB * rOverB) / (4 * y)); };
  let sum = f(from) + f(to);
  for (let i = 1; i < steps; i++) sum += (i % 2 ? 4 : 2) * f(from + i * h);
  return (sum * h) / 3;
}

/**
 * One drop by hand: s = Q / (4 pi T) x W(u, r/B), with u = r^2 S / (4 T t) and r/B = r sqrt(leakance / T).
 * Q in ft3/day from gallons a day (1 gpm = 192.5 ft3/day). The rock well can fall no farther than the water above the
 * bottom of the aquifer (cap_ft), as in the engine.
 */
export function dropByHand({ rate_gpd, r_ft, days, T, S, leakance, cap_ft }) {
  const Q = (rate_gpd / 1440) * FT3_DAY_PER_GPM, u = (r_ft * r_ft * S) / (4 * T * days), rOverB = leakance > 0 ? r_ft * Math.sqrt(leakance / T) : 0;
  const W = wellFunction(u, rOverB), s = (Q / (4 * Math.PI * T)) * W;
  return { T, S, leakance: leakance > 0 ? leakance : null, u: +u.toPrecision(6), r_over_B: +rOverB.toPrecision(6), W: +W.toPrecision(6), Q_over_4piT_ft: +(Q / (4 * Math.PI * T)).toPrecision(6), drop_ft: +Math.min(s, cap_ft).toPrecision(6) };
}

/**
 * The county runs at the reading distance, by hand, when the case is one well in an open aquifer (no river, no wall,
 * no well field, no other wells), which is when the textbook formula alone gives the engine's number. Each run names the
 * engine number it must equal. null with a reason otherwise.
 */
function byHandOf(r, scenario, row) {
  if (r.method.boundaries.length || r.capacity.field || r.well.wet_thickness_ft !== null || (scenario.others ?? []).length) return { available: false, why: "Not one well in an open aquifer (a river, a wall, a well field, other wells or thin sand), so the textbook formula alone does not give the engine's number." };
  const m = r.mgs_method, leaky = r.values.leakance !== null, r_ft = m.central.at_mi * FEET_PER_MILE, cap_ft = r.well.most_it_can_fall_ft;
  const one = (id, T, S, leakance, engine_ft, what) => ({ id, what, ...dropByHand({ rate_gpd: scenario.rate_gpd, r_ft, days: scenario.days, T, S, leakance: leaky ? leakance : 0, cap_ft }), engine_ft });
  const L = (level) => row.leakance?.[level] ?? 0;
  // The engine shows the high-T case only as an end of the range, so its run carries no engine number of its own; the
  // range is checked instead: it runs from the smallest to the largest of the three.
  const runs = [
    one("worst", row.T.low, row.S.low, L("low"), m.worst.drop_ft_at_check, "Worst case: low T, low S, low leakance"),
    one("central", row.T.central, row.S.central, L("central"), m.central.drop_ft_at_check, "Central value: central T, S and leakance"),
    one("high_T", row.T.high, row.S.high, L("high"), null, "High-T case: high T, high S, high leakance (one end of the range)")
  ];
  const three = runs.map((x) => x.drop_ft), range = { low_ft: Math.min(...three), high_ft: Math.max(...three), engine: { low_ft: m.central.range.low_ft, high_ft: m.central.range.high_ft } };
  if (["usgs_model_county_median", "county_workbook_basis"].includes(m.disagreement?.model?.source)) runs.push(one("model", m.disagreement.model.T, row.S.central, L("central"), m.disagreement.model.drop_ft_at_check, `Second run for the DISAGREEMENT: ${m.disagreement.model.source === "usgs_model_county_median" ? "the USGS Ozark model's county median T" : "the T the workbook compared its local tests with"} with the central S and leakance`));
  if (m.karst) runs.push(one("karst_low", m.karst.T, m.karst.low_S.S, L("central"), m.karst.low_S.drop_ft_at_check, "Karst run, low storage"), one("karst_high", m.karst.T, m.karst.high_S.S, L("central"), m.karst.high_S.drop_ft_at_check, "Karst run, high storage"));
  // The statewide map's middle values, run once (not 400 draws), so the step from the old answer can be followed.
  const map = { T: r.values.T.p50, S: r.values.S.p50, leakance: r.values.leakance?.p50 ?? 0 };
  const steps = [
    one("map_middles", map.T, map.S, map.leakance, null, "The statewide map's middle T, S and leakance, run once. This is not the map's answer: the middle of 400 drops is not the drop at the middle values"),
    one("map_with_county_T", row.T.central, map.S, map.leakance, null, "The map's middles with the county's central T only"),
    one("map_with_county_S", map.T, row.S.central, map.leakance, null, "The map's middles with the county's central S only"),
    one("map_with_county_leakance", map.T, map.S, L("central"), null, "The map's middles with the county's central leakance only")
  ];
  return { available: true, formula: "s = Q / (4 pi T) x W(u, r/B); u = r^2 S / (4 T t); r/B = r x sqrt(leakance / T); Q = gallons a day / 1,440 x 192.5 ft3/day",
    Q_gpm: +(scenario.rate_gpd / 1440).toPrecision(6), Q_ft3_day: +((scenario.rate_gpd / 1440) * FT3_DAY_PER_GPM).toPrecision(6), r_ft, t_days: scenario.days, leaky, cap_ft, runs, range, map_steps: steps };
}

// ---------------------------------------------------------------------------------------------------------------
// One case, run and written down
// ---------------------------------------------------------------------------------------------------------------

/** Runs one case read at READ_MI and at the default distance, and returns its record. */
export async function runCase(id, get = readApp) {
  const { scenario, site, how } = id === "rolla" ? await rollaInputs(get) : id === "vernon" ? await vernonInputs(get) : (() => { throw new Error(`No golden case named ${id}.`); })();
  const r = assess({ ...scenario, check_mi: READ_MI }, site), r1 = assess(scenario, site);
  if (!r.ok) throw new Error(`The ${id} case gives no answer: ${r.problems.join(" ")}`);
  const valuesFile = get(VALUES_PATH), row = valuesFile.rows.find((q) => q.key === r.mgs_method.values_used.row_key) ?? null;
  const record = {
    id, name: id === "rolla" ? "Rolla, 2 miles due north of the town center" : "Vernon County (Marmaton River)",
    engine_version: r.meta.engine_version, values_version: r.meta.values_version, grid_built: r.meta.data_date,
    inputs: { ...scenario, read_mi: READ_MI, radius_mi: RADIUS_MI }, how_derived: how,
    statewide: statewideOf(r), mgs_method: methodOf(r.mgs_method), at_1_mile: atOneMileOf(r1),
    county_row: row && { key: row.key, aquifer: row.aquifer, method: row.method, T: row.T, S: row.S, leakance: row.leakance, rating: row.rating, disagreement: row.disagreement, model_T: row.model?.T ?? null, basis: row.basis },
    by_hand: row ? byHandOf(r, scenario, row) : { available: false, why: "No county row: the statewide map stands in." },
    words: wordsOf(r)
  };
  if (id === "vernon") { record.old_tool = OLD_VERNON; record.why_changed = whyVernonChanged(record); }
  else record.what_it_gives = rollaSummary(record);
  return record;
}

/** Both cases, Vernon County first. */
export async function runCases(get = readApp) {
  return [await runCase("vernon", get), await runCase("rolla", get)];
}

const ft = (v) => `${feetText(v)} ft`, list = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const side = (a, b) => (a < b ? "lower" : a > b ? "higher" : "the same");
const threeT = (t) => `${tText(t.low)}, ${tText(t.central)} and ${tText(t.high)} ft²/day`, threeS = (s) => `${sText(s.low)}, ${sText(s.central)} and ${sText(s.high)}`;

/**
 * Why the Vernon County numbers differ from the old tool's, in sentences made from the recorded numbers (never typed),
 * so they always match the file.
 */
function whyVernonChanged(c) {
  const s = c.statewide, m = c.mgs_method, row = c.county_row, hand = c.by_hand, step = (id) => hand.map_steps?.find((x) => x.id === id)?.drop_ft;
  // The old numbers were given to two significant figures, so the map's answer is compared as the tool rounds it.
  const same = s.at_mi === READ_MI && feetText(s.p50) === String(OLD_VERNON.drop_ft_at_5_mi) && feetText(s.p10) === String(OLD_VERNON.range_ft.low) && feetText(s.p90) === String(OLD_VERNON.range_ft.high);
  const lines = [
    `The old answer (${OLD_VERNON.said}) is the statewide map's answer: the middle and the 10th to 90th percentiles of 400 draws of the map's values at this point (T ${tText(s.values.T.p10)} to ${tText(s.values.T.p90)} ft²/day, middle ${tText(s.values.T.p50)}; S ${sText(s.values.S.p10)} to ${sText(s.values.S.p90)}, middle ${sText(s.values.S.p50)}). ${same ? "That answer is still given, unchanged as the tool rounds it" : "That answer has changed"}: ${ft(s.p50)} at ${s.at_mi} miles, likely ${feetText(s.p10)} to ${ft(s.p90)}.`,
    `The method upgrade adds the county runs. They use the ${row.key.replace("|", " County ")} row of the DNR county workbook, reviewed by Missouri Geological Survey staff (${row.aquifer}, method ${row.method}, evidence rating ${row.rating}): T ${threeT(row.T)} and S ${threeS(row.S)} (low, central, high)${row.leakance ? `, leakance ${threeS(row.leakance)} a day` : ""}. The row's basis: "${row.basis}"`,
    `Central value: ${ft(m.central.drop_ft_at_check)} at ${m.central.at_mi} miles (T ${tText(m.central.T)}, S ${sText(m.central.S)}${m.central.leakance ? `, leakance ${sText(m.central.leakance)}` : ""}). Against the map's middles here (T ${tText(s.values.T.p50)}, S ${sText(s.values.S.p50)}${s.values.leakance && m.central.leakance ? `, leakance ${sText(s.values.leakance.p50)}` : ""}), the county's central T is ${side(m.central.T, s.values.T.p50)}, its S ${side(m.central.S, s.values.S.p50)}${s.values.leakance && m.central.leakance ? ` and its leakance ${side(m.central.leakance, s.values.leakance.p50)}` : ""}.`
      + (hand.available ? ` By hand, the map's middles run once give ${ft(step("map_middles"))}; changing only T to the county's gives ${ft(step("map_with_county_T"))}, only S ${ft(step("map_with_county_S"))}, only leakance ${ft(step("map_with_county_leakance"))}.` : ""),
    `Worst case (low T): ${ft(m.worst.drop_ft_at_check)} at ${m.worst.at_mi} miles, with the row's low T ${tText(m.worst.T)} and low S ${sText(m.worst.S)}. The range, ${feetText(m.central.range.low_ft)} to ${ft(m.central.range.high_ft)}, runs from the high-T case to the low-T case, the ends of the county's values, where the old range was the 10th to 90th percentile of 400 draws.`,
    m.disagreement ? `The row is flagged DISAGREEMENT (ratio ${m.disagreement.ratio}), so a second run uses ${{ usgs_model_county_median: "the USGS Ozark model's county median", county_workbook_basis: "the value the workbook compared its local tests with" }[m.disagreement.model.source] ?? "the statewide map value here"}, T ${tText(m.disagreement.model.T)} ft²/day: ${ft(m.disagreement.model.drop_ft_at_check)} at ${m.worst.at_mi} miles, against the county central value's ${ft(m.disagreement.local.drop_ft_at_check)}.` : "No DISAGREEMENT: the county's central T and the statewide map value are within 3 times of each other, and the row is not flagged.",
    `Evidence rating ${m.rating.value} (${m.rating.words}). Site test ${m.site_test.needed ? `needed: ${list(m.site_test.reasons)}` : "not called for by these rules"}.`
  ];
  return lines;
}

/** The Rolla numbers in sentences, made from the record. */
function rollaSummary(c) {
  const s = c.statewide, m = c.mgs_method, h = c.how_derived;
  return [
    `Point: ${h.point.lat.toFixed(6)}, ${h.point.lon.toFixed(6)}, ${h.point.miles_from_center} miles due north of Rolla's center (${h.center.lat}, ${h.center.lon}, ${h.center.county} County).`,
    `Well: ${c.inputs.depth_ft.toLocaleString("en-US")} ft, the bottom of ${h.depth.layer_name} (${h.depth.layer}, ${h.depth.layer_top_ft} to ${h.depth.layer_bot_ft} ft); the engine takes unit ${s.unit}, group ${s.group} (${GROUPS[s.group]?.name ?? s.group}), method ${s.method}, open from ${s.open_from_ft} to ${s.open_to_ft} ft.`,
    `Statewide map: ${ft(s.p50)} at ${s.at_mi} miles, likely ${feetText(s.p10)} to ${ft(s.p90)}.`,
    `County runs (${m.values_used.row_key}, method ${m.values_used.method}): worst case ${ft(m.worst.drop_ft_at_check)}; central ${ft(m.central.drop_ft_at_check)}, range ${feetText(m.central.range.low_ft)} to ${ft(m.central.range.high_ft)}; highest pairing ${ft(m.highest.drop_ft_at_check)}, at ${m.central.at_mi} miles.`,
    m.karst ? `Karst runs (central T ${tText(m.karst.T)}): ${ft(m.karst.low_S.drop_ft_at_check)} with S ${sText(m.karst.low_S.S)}, ${ft(m.karst.high_S.drop_ft_at_check)} with S ${sText(m.karst.high_S.S)}.` : "No karst runs.",
    m.disagreement ? `DISAGREEMENT, ratio ${m.disagreement.ratio}.` : "No DISAGREEMENT.",
    `Evidence rating ${m.rating.value} (${m.rating.words}). Site test ${m.site_test.needed ? `needed (${m.site_test.wells_affected.toLocaleString("en-US")} wells affected by the high case)` : "not called for"}.`,
    `Drought: ${m.drought.compared} of ${m.drought.rows} neighboring wells compared, ${m.drought.affected} affected by this withdrawal's high case; listed apart, not counted: ${m.drought.short_before_pumping} already at or below the estimated pump before any pumping and ${m.drought.short_from_existing_pumping} taken there by the nearby public pumping alone. Nearby pumping: ${m.nearby_pumping.wells.length} wells with public rates within ${m.nearby_pumping.radius_mi} miles add ${ft(m.nearby_pumping.total_added_ft)} at ${m.nearby_pumping.at_mi} miles with the central values.`
  ];
}

// ---------------------------------------------------------------------------------------------------------------
// Comparing and recording
// ---------------------------------------------------------------------------------------------------------------

/** Parts of a case record that are for readers only and never compared. */
export const NOT_COMPARED = ["words", "why_changed", "what_it_gives", "how_derived.pumping", "how_derived.rule", "how_derived.center.source", "how_derived.point.rule", "how_derived.depth.rule", "old_tool"];

/** True when two numbers agree within TOLERANCE. */
export const sameNumber = (a, b, tol = TOLERANCE) => Math.abs(a - b) <= Math.max(tol.floor, tol.share * Math.abs(a));

/**
 * Every difference between a recorded value and a fresh one: [{ path, kind, text }]. kind "value" is a number, word or
 * yes-or-no that changed (numbers past the tolerance), "count" a list that got longer or shorter, "layout" a part that
 * is new, gone or of another shape (a change in how the file is written, not in what the engine gives).
 */
export function differences(recorded, now, path = "", out = [], tol = TOLERANCE) {
  if (NOT_COMPARED.includes(path)) return out;
  const show = (v) => (v === undefined ? "missing" : JSON.stringify(v)?.slice(0, 80)), add = (kind, text) => out.push({ path, kind, text: `${path}: ${text}` });
  const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  if (typeof recorded === "number" && typeof now === "number") { if (!sameNumber(recorded, now, tol)) add("value", `recorded ${recorded}, now ${now}`); return out; }
  if (Array.isArray(recorded) && Array.isArray(now)) {
    if (recorded.length !== now.length) add("count", `recorded ${recorded.length} items, now ${now.length}`);
    for (let i = 0; i < Math.min(recorded.length, now.length); i++) differences(recorded[i], now[i], `${path}[${i}]`, out, tol);
    return out;
  }
  if (isObject(recorded) && isObject(now)) {
    for (const key of new Set([...Object.keys(recorded), ...Object.keys(now)])) differences(recorded[key], now[key], path ? `${path}.${key}` : key, out, tol);
    return out;
  }
  if (recorded === now) return out;
  const plain = (v) => v === null || ["number", "string", "boolean"].includes(typeof v);
  add(plain(recorded) && plain(now) ? "value" : "layout", `recorded ${show(recorded)}, now ${show(now)}`);
  return out;
}

/** What to do when a case no longer matches. */
export const RERECORD = "If the change is meant, bump ENGINE_VERSION in site/drawdown/engine/version.js, then rerecord with node tools/rolla.mjs --record (run in site/drawdown) and check the why_changed lines it writes.";

/** The file: both cases with the versions and the tolerance they were recorded with. */
export function caseFile(cases) {
  return {
    what: "Golden site cases of the drawdown method (MASTER_BRIEF item 5): Vernon County and Rolla, each worked out by the engine from its inputs and recorded with every number it gives. engine/tests/cases.test.js reruns both and fails when a number moves past the tolerance.",
    made_by: "site/drawdown/tools/rolla.mjs --record", made: new Date().toISOString().slice(0, 10),
    engine_version: ENGINE_VERSION, values_version: cases[0].values_version,
    tolerance: { ...TOLERANCE, words: "A number may move by 0.1 percent of itself, or by 0.000001 when that is larger. Names, ids, labels and yes-or-no values must match exactly. Sentences (words, why_changed, what_it_gives, old_tool and the rule lines of how_derived) are for readers and are not compared." },
    rerecord: RERECORD, not_compared: NOT_COMPARED, cases
  };
}

/**
 * JSON that a person can read: anything that fits on one line of 150 characters stays on one line (a ring, a drought
 * row, a well), the rest is indented by one space per level.
 */
export function readableJson(value, indent = "") {
  const flat = JSON.stringify(value);
  if (flat === undefined || flat.length + indent.length <= 150 || value === null || typeof value !== "object") return flat;
  const inner = indent + " ";
  if (Array.isArray(value)) return `[\n${value.map((v) => inner + readableJson(v, inner)).join(",\n")}\n${indent}]`;
  return `{\n${Object.entries(value).filter(([, v]) => v !== undefined).map(([k, v]) => `${inner}${JSON.stringify(k)}: ${readableJson(v, inner)}`).join(",\n")}\n${indent}}`;
}

/** --record: writes the file, unless numbers changed while both versions stayed the same. */
function record(cases) {
  if (existsSync(CASES_FILE)) {
    const old = JSON.parse(readFileSync(CASES_FILE, "utf8"));
    for (const c of cases) {
      const before = old.cases?.find((x) => x.id === c.id);
      if (!before) continue;
      // A new layout of the file (parts added, gone or reshaped) is fine; a changed value under the same versions is not.
      const moved = differences(before, c).filter((d) => d.kind !== "layout");
      if (moved.length && before.engine_version === c.engine_version && before.values_version === c.values_version) {
        console.error(`${c.name}: ${moved.length} recorded values changed, but ENGINE_VERSION (${c.engine_version}) and values_version (${c.values_version}) did not:\n  ${moved.slice(0, 12).map((d) => d.text).join("\n  ")}\nBump ENGINE_VERSION in engine/version.js first, then record again. Nothing was written.`);
        process.exit(1);
      }
    }
  }
  writeFileSync(CASES_FILE, readableJson(caseFile(cases)) + "\n");
  console.log(`Wrote ${CASES_FILE}: ${cases.map((c) => c.name).join("; ")} (engine ${ENGINE_VERSION}, values ${cases[0].values_version}).`);
}

/** Prints a case for a person: the summary lines, then every number. */
function show(c) {
  console.log(`\n== ${c.name} (engine ${c.engine_version}, values ${c.values_version}) ==`);
  for (const line of c.what_it_gives ?? c.why_changed) console.log("- " + line);
  console.log(readableJson({ inputs: c.inputs, how_derived: c.how_derived, statewide: c.statewide, mgs_method: { ...c.mgs_method, drought: { ...c.mgs_method.drought, wells: `${c.mgs_method.drought.wells.length} rows (see --json)` } }, at_1_mile: c.at_1_mile, by_hand: c.by_hand }));
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const cases = await runCases();
  if (process.argv.includes("--record")) record(cases);
  else if (process.argv.includes("--json")) console.log(readableJson(caseFile(cases)));
  else { show(cases[1]); show(cases[0]); }
}
