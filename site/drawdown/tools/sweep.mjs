// Runs the whole tool at a spot near the center of every county and at 300 random spots, at several depths and amounts, and looks for anything wrong.
// node tools/sweep.mjs   -> writes tools/sweep_report.md and prints a summary. Uses the same code the screens use.
// Each answer is checked twice: the statewide map's answer (400 draws) and the county method on it (result.mgs_method,
// ARCHITECTURE section 6: worst case, central value and range, rating, site test, disagreement and karst runs, drought
// rows and nearby pumping), whose shape and rules are checked in mgsProblems below.
import { readFileSync, writeFileSync } from "node:fs";
import { loadSite } from "../engine/site.js";
import { assess, dropsOnDay, RING_MI } from "../engine/assess.js";
import { ENGINE_VERSION } from "../engine/version.js";
import { VALUES_PATH } from "../engine/values.js";
import { KARST_LOW_S, KARST_HIGH_S_MAX } from "../engine/rules.js";
import { makeDraws, percentile } from "../engine/ensemble.js";
import { drawdown } from "../engine/drawdown.js";
import { RIVERBED, linesWithBed } from "../engine/riverbed.js";
import { thinnedDrop } from "../engine/thinning.js";

const app = new URL("../", import.meta.url).pathname, files = new Map();
const get = (path) => { if (!files.has(path)) files.set(path, JSON.parse(readFileSync(app + path))); return files.get(path); };
let directTurn = 0, direct = 0, filmTurn = 0, solveTurn = 0;
const noteIds = new Set(get("data/notes/notes.json").notes.map((n) => n.id));
const DEPTHS = [60, 150, 400, 900, 1600], AMOUNTS = [[20000, 365], [1000000, 180]], RANDOM_SPOTS = 300;
const WORKBOOK_WORDS = "the DNR county workbook, reviewed by Missouri Geological Survey staff";
const VALUES_VERSION = get(VALUES_PATH).values_version, rowsByKey = new Map(get(VALUES_PATH).rows.map((r) => [r.key, r]));
const MGS_KEYS = ["values_used", "rating", "worst", "central", "highest", "disagreement", "karst", "site_test", "drought", "nearby_pumping", "notes"];
const DROUGHT_KEYS = ["id", "label", "drought_level_ft", "level_source", "pump_depth_ft", "pump_depth_estimated", "water_above_pump_ft", "high_case_drop_ft", "existing_pumping_drop_ft", "affected", "status", "note"];

/** True when a point is in one ring of corners. */
const inRing = (lon, lat, ring) => { let inside = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i], [c, d] = ring[j]; if ((b > lat) !== (d > lat) && lon < (c - a) * (lat - b) / (d - b) + a) inside = !inside; } return inside; };
const inside = (f, lon, lat) => f.geometry.coordinates.some((part) => inRing(lon, lat, part[0]));

/** A spot near the middle of a county. */
function centerOf(f) {
  const ring = f.geometry.coordinates.map((p) => p[0]).sort((a, b) => b.length - a.length)[0];
  let area = 0, x = 0, y = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const k = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]; area += k; x += k * (ring[i][0] + ring[j][0]); y += k * (ring[i][1] + ring[j][1]); }
  const lon = x / (3 * area), lat = y / (3 * area);
  if (inside(f, lon, lat)) return { lat, lon };
  for (let r = 0.02; r < 0.5; r += 0.02) for (let a = 0; a < 6.28; a += 0.4) if (inside(f, lon + r * Math.cos(a), lat + r * Math.sin(a))) return { lat: lat + r * Math.sin(a), lon: lon + r * Math.cos(a) };
}

/** Repeatable random numbers, so the same 300 spots are used every time. */
let seed = 20261229;
const random = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };

/**
 * Any number in the result that is not a real number, any key that is undefined, and any text with "NaN", "undefined" or
 * "Infinity" in it. The site-test note says on purpose that the review left a "large" withdrawal undefined, so that
 * phrase is not counted.
 */
const MEANT = /"large" withdrawal undefined/g;
function badNumbers(v, path = "", out = []) {
  if ((typeof v === "number" && !Number.isFinite(v)) || v === undefined || (typeof v === "string" && /NaN|undefined|Infinity|\[object/.test(v.replace(MEANT, "")))) out.push(path);
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) if (out.length < 5) badNumbers(x, `${path}.${k}`, out);
  return out;
}

/** A drop in feet: a real number, zero or more. */
const dropOk = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0;
const atMost = (a, b) => a <= b * (1 + 1e-9) + 1e-9;

/**
 * Every test on the county method of one result (result.mgs_method). The rules come from the workbook's Start Here
 * sheet as the engine applies them (method.js countyMethod): the worst case is the low T and low S, the range runs
 * between the high-T and low-T cases and holds the central value, no size alone calls for a site test, a rating of 4 or
 * 5 or a well the high case reaches does, and the karst runs use S 0.0002 and at most 0.02.
 */
function mgsProblems(result) {
  const m = result.mgs_method, wrong = [];
  if (!result.ok) { if (m !== null) wrong.push("mgs_method is given on a result with no answer"); return wrong; }
  if (!m || typeof m !== "object") return ["mgs_method is missing"];
  const keys = Object.keys(m); if (keys.join() !== MGS_KEYS.join()) wrong.push(`mgs_method keys are ${keys.join(", ")}`);
  const u = m.values_used;
  if (u.engine_version !== ENGINE_VERSION || result.meta.engine_version !== ENGINE_VERSION) wrong.push(`engine version ${u.engine_version} in mgs_method, ${result.meta.engine_version} in meta, not ${ENGINE_VERSION}`);
  if (u.values_version !== VALUES_VERSION || result.meta.values_version !== VALUES_VERSION) wrong.push(`values version ${u.values_version}, not ${VALUES_VERSION}`);
  if (!["county_workbook", "statewide_grid"].includes(u.source) || (u.source === "county_workbook") !== (u.row_key !== null)) wrong.push(`values source ${u.source} with row ${u.row_key}`);
  if (m.rating.source !== u.source || !(m.rating.value === null || [1, 2, 3, 4, 5].includes(m.rating.value))) wrong.push(`rating ${m.rating.value} from ${m.rating.source}`);
  const row = u.row_key ? rowsByKey.get(u.row_key) : null;
  if (u.source === "county_workbook") {
    if (!row) wrong.push(`row ${u.row_key} is not in the values file`);
    else {
      if (m.central.T !== row.T.central || m.central.S !== row.S.central || m.worst.T !== row.T.low) wrong.push(`${u.row_key}: worst or central values are not the row's (worst T ${m.worst.T}, central T ${m.central.T}, S ${m.central.S})`);
      if (m.worst.S !== row.S.low && m.worst.S !== Math.max(row.S.low, row.S.central)) wrong.push(`${u.row_key}: worst-case S ${m.worst.S} is neither the row's low S nor its central S`);
      if (m.rating.value !== row.rating) wrong.push(`${u.row_key}: rating ${m.rating.value}, the row says ${row.rating}`);
      if (!m.notes.some((n) => n.includes("reviewed by Missouri Geological Survey staff"))) wrong.push("the notes do not name the DNR county workbook and its review");
    }
  }
  for (const [name, block] of [["worst", m.worst], ["central", m.central]]) {
    if (block.rings.map((q) => q.mi).join() !== RING_MI.join()) wrong.push(`${name} rings are at ${block.rings.map((q) => q.mi).join(", ")} miles`);
    if (!block.rings.every((q) => dropOk(q.drop_ft))) wrong.push(`${name}: a ring drop is not a real number of zero or more`);
    if (block.at_mi !== result.headline.at_mi || block.drop_ft_at_check !== block.rings.find((q) => q.mi === block.at_mi)?.drop_ft) wrong.push(`${name}: the drop at ${block.at_mi} miles is not its ring there`);
    if (block.with_nearby_pumping_ft !== null && !(block.with_nearby_pumping_ft >= block.drop_ft_at_check - 1e-6)) wrong.push(`${name}: adding nearby pumping lowers the drop (${block.with_nearby_pumping_ft} against ${block.drop_ft_at_check})`);
  }
  const r = m.central.range;
  if (!(dropOk(r.low_ft) && atMost(r.low_ft, m.central.drop_ft_at_check) && atMost(m.central.drop_ft_at_check, r.high_ft))) wrong.push(`central ${m.central.drop_ft_at_check} is outside its range ${r.low_ft} to ${r.high_ft}`);
  if (!atMost(m.worst.drop_ft_at_check, r.high_ft)) wrong.push(`the worst case ${m.worst.drop_ft_at_check} is above the top of the range ${r.high_ft}`);
  if (!(atMost(m.worst.drop_ft_at_check, m.highest.drop_ft_at_check) && atMost(m.central.drop_ft_at_check, m.highest.drop_ft_at_check))) wrong.push(`the highest pairing ${m.highest.drop_ft_at_check} is below the worst case or the central value`);
  if (m.karst) {
    if (m.karst.low_S.S !== KARST_LOW_S || !(m.karst.high_S.S > 0 && m.karst.high_S.S <= KARST_HIGH_S_MAX)) wrong.push(`karst storage ${m.karst.low_S.S} and ${m.karst.high_S.S}`);
    if (!dropOk(m.karst.low_S.drop_ft_at_check) || !dropOk(m.karst.high_S.drop_ft_at_check) || (m.karst.high_S.S >= m.karst.low_S.S && !atMost(m.karst.high_S.drop_ft_at_check, m.karst.low_S.drop_ft_at_check))) wrong.push("karst: more storage gives a deeper drop, or a drop is not a real number");
  }
  if (m.disagreement) {
    const d = m.disagreement;
    if (!["rule_g", "workbook_row"].includes(d.by) || (d.by === "rule_g" && !(d.ratio > 3)) || !dropOk(d.local.drop_ft_at_check) || !dropOk(d.model.drop_ft_at_check)) wrong.push(`disagreement by ${d.by} at ratio ${d.ratio}`);
  } else if (row?.disagreement) wrong.push(`${row.key} is flagged DISAGREEMENT in the workbook, but only one run is shown`);
  const t = m.site_test, hit = m.drought.wells.filter((w) => w.affected === true);
  if (t.needed !== t.reasons.length > 0) wrong.push(`site test needed ${t.needed} with ${t.reasons.length} reasons`);
  if (m.rating.value >= 4 && !t.needed) wrong.push(`rating ${m.rating.value} and no site test`);
  if (t.wells_affected !== hit.length || (hit.length > 0 && !t.needed)) wrong.push(`site test counts ${t.wells_affected} wells affected, the drought rows ${hit.length}`);
  if (!/No withdrawal size alone requires a site test/.test(t.note)) wrong.push("the site-test note does not say that no size alone calls for a test");
  for (const w of m.drought.wells) {
    if (Object.keys(w).join() !== DROUGHT_KEYS.join() || w.pump_depth_estimated !== true) { wrong.push(`drought row ${w.id} has keys ${Object.keys(w).join(", ")}`); break; }
    // drought.js decides on the full numbers and writes the drop to 0.01 ft, so a row is read with that much slack.
    // Rule I is about the proposed withdrawal: affected only when there is water above the pump, the drop with the new
    // well reaches it and the nearby pumping alone does not. Wells already short are listed apart with their status.
    const existing = w.existing_pumping_drop_ft ?? 0;
    if (w.affected === true && !(w.status === "reaches_pump" && w.water_above_pump_ft > 0 && w.high_case_drop_ft >= w.water_above_pump_ft - 0.01 && existing <= w.water_above_pump_ft + 0.01)) { wrong.push(`drought row ${w.id} is affected (${w.status}), but its drop ${w.high_case_drop_ft} with ${existing} from the nearby pumping does not fit the water above the pump ${w.water_above_pump_ft}`); break; }
    if (w.affected === false && !({ clear: w.high_case_drop_ft <= w.water_above_pump_ft + 0.01, short_before_pumping: w.water_above_pump_ft <= 0, short_from_existing_pumping: existing >= w.water_above_pump_ft - 0.01 }[w.status])) { wrong.push(`drought row ${w.id} is not affected (${w.status}), but its numbers say otherwise: drop ${w.high_case_drop_ft}, nearby ${existing}, water above the pump ${w.water_above_pump_ft}`); break; }
    if (w.affected === null && w.status !== null) { wrong.push(`drought row ${w.id} was not compared but has status ${w.status}`); break; }
  }
  if (t.wells_short_before_pumping !== m.drought.wells.filter((w) => w.status === "short_before_pumping").length || t.wells_short_from_existing_pumping !== m.drought.wells.filter((w) => w.status === "short_from_existing_pumping").length) wrong.push("the site test's counts of wells listed apart do not match the drought rows");
  const p = m.nearby_pumping;
  if (typeof p.available !== "boolean" || typeof p.note !== "string" || !p.note) wrong.push("nearby pumping has no yes-or-no or no note");
  if (!p.wells.every((w) => dropOk(w.drop_added_ft) && w.gpm > 0)) wrong.push("a nearby pumping well has no rate or an impossible drop");
  if (p.available && Math.abs(p.wells.reduce((a, w) => a + w.drop_added_ft, 0) - p.total_added_ft) > 1e-4 * Math.max(1, p.total_added_ft) + p.wells.length * 1e-6) wrong.push(`nearby pumping adds ${p.total_added_ft} ft, its wells add up to something else`);
  if (!Array.isArray(m.notes) || !m.notes.length || !m.notes.every((n) => typeof n === "string" && n.length > 10 && !n.includes("\u2014"))) wrong.push("the method notes are missing, too short or hold an em dash");
  return wrong;
}

/** Every test on one result. Returns a list of what is wrong. */
function problemsWith(result, site, scenario) {
  const wrong = [], order = (r, name) => { if (r.p10 < 0 || r.p50 < 0) wrong.push(`${name}: negative drop`); if (r.p10 > r.p50 * (1 + 1e-9) + 1e-9 || r.p50 > r.p90 * (1 + 1e-9) + 1e-9) wrong.push(`${name}: low, middle and high out of order (${r.p10}, ${r.p50}, ${r.p90})`); };
  const bad = badNumbers(result); if (bad.length) wrong.push("not a number: " + bad.join(", "));
  for (let i = 0; i < result.column.length; i++) {
    const l = result.column[i], next = result.column[i + 1];
    if (i === 0 && l.top_ft !== 0) wrong.push(`column starts at ${l.top_ft} ft`);
    if (l.bot_ft <= l.top_ft) wrong.push(`layer ${l.code} has no thickness`);
    if (next && next.top_ft !== l.bot_ft) wrong.push(`gap or overlap between ${l.code} (${l.bot_ft}) and ${next.code} (${next.top_ft})`);
  }
  for (const id of result.notes) if (!noteIds.has(id)) wrong.push(`note ${id} does not exist`);
  if (/(^|[^\d.])0\.00/.test(JSON.stringify(Object.values(result.headline).filter((v) => typeof v === "string")))) wrong.push("a run of zeros in the headline");
  wrong.push(...mgsProblems(result));
  if (result.suggest) { const next = assess({ ...scenario, rate_gpd: result.suggest.rate_gpd }, site); if (!next.ok || next.capacity.verdict === "no") wrong.push(`the suggested ${result.suggest.rate_gpd} gallons a day does not work: ${next.problems[0] ?? next.capacity.sentence}`); }
  if (!result.ok) return wrong;
  result.rings.forEach((r) => order(r, `ring ${r.mi}`)); result.neighbors.forEach((n) => n.drop && order(n.drop, `neighbor ${n.id}`));
  order(result.values.T, "T"); order(result.values.S, "S"); if (result.values.leakance) order(result.values.leakance, "leakance"); if (result.capacity.drop_at_well_ft) order(result.capacity.drop_at_well_ft, "drop in the well");
  const half = Math.max(0, ...(result.capacity.field?.positions_ft ?? []).map(([x, y]) => Math.hypot(x, y))) / 5280;      // inside a field of wells the drop goes up and down with the nearest well
  result.rings.forEach((r, i) => { if (i && result.rings[i - 1].mi >= half && r.p50 > result.rings[i - 1].p50 * 1.0001 + 1e-9) wrong.push(`ring ${r.mi} is deeper than the ring inside it`); });
  // Rings against the engine called directly, one draw at a time, each draw with its own riverbed: every case with a river, walls or several wells, and one in eight of the rest.
  const lines = result.method.boundaries.map((b) => ({ ...b, x: b.distance_ft * Math.sin(b.toward_deg * Math.PI / 180), y: b.distance_ft * Math.cos(b.toward_deg * Math.PI / 180), bearing_deg: b.runs_deg })), river = lines.some((l) => l.kind === "river");
  const way = result.profile.bearing_deg * Math.PI / 180, thick = result.well.wet_thickness_ft, cap = result.well.most_it_can_fall_ft, spots = RING_MI.map((mi) => ({ x: mi * 5280 * Math.sin(way), y: mi * 5280 * Math.cos(way) }));
  const bedOf = (i) => { const rank = (91 * i + 273) % 400; return rank < 160 ? 0 : rank < 320 ? 270 : 1800; }, rows = spots.map(() => []);
  if (river !== (result.method.river_states !== null) || (river && result.method.river_states.length !== RIVERBED.length)) wrong.push("river states are missing");
  const field = result.capacity.field, pumps = field ? field.positions_ft.map(([x, y]) => ({ x, y, gpm: scenario.rate_gpd / 1440 / field.wells })) : [{ x: 0, y: 0, gpm: scenario.rate_gpd / 1440 }];      // a well field is a set of equal wells
  if (lines.length || field || directTurn++ % 8 === 0) makeDraws(result.values).forEach((aquifer, i) => drawdown({ wells: pumps, minRadiusFt: field ? field.spacing_ft / 2 : 1, receptors: spots, boundaries: river ? linesWithBed(lines, bedOf(i)) : lines, aquifer, day: scenario.days }).drops.forEach((d, k) => rows[k].push(d)));
  if (rows[0].length) direct++;
  if (rows[0].length) result.rings.forEach((r, i) => { const full = percentile(Float64Array.from(rows[i]).sort(), 0.5), d = thick === null ? Math.min(cap, full) : full > 0 ? thinnedDrop(full, thick).drop_ft ?? thick : 0; if (Math.abs(d - r.p50) > 1e-3 * Math.max(1, r.p50) + 1e-6) wrong.push(`ring ${r.mi}: ${r.p50} here, ${d} from the engine`); });
  // The largest rate, run again.
  if (result.solve.max_rate_gpd > 0 && solveTurn++ % 2 === 0) {
    const again = assess({ ...scenario, rate_gpd: result.solve.max_rate_gpd }, site), at = again.neighbors.find((n) => n.id === result.solve.controlling_id), counted = again.neighbors.filter((n) => n.drop && !again.solve.left_out.includes(n.id));
    if (result.solve.at_well_limit ? at.drop.p50 > scenario.limit_ft * 1.01 : Math.abs(at.drop.p50 - scenario.limit_ft) > 0.01 + 0.005 * scenario.limit_ft) wrong.push(`largest rate gives ${at.drop.p50} ft at ${at.id}, not ${scenario.limit_ft}`);
    const over = counted.filter((n) => n.drop.p50 > scenario.limit_ft * 1.01); if (over.length) wrong.push(`largest rate leaves ${over.length} counted neighbors over the limit`);
  }
  // The film on the last day must equal the answer.
  const film = dropsOnDay(result, site, scenario.days); film.rings.forEach((r, i) => { if (Math.abs(r.p50 - result.rings[i].p50) > 0.01 + 0.01 * result.rings[i].p50) wrong.push(`film ring ${r.mi}: ${r.p50} against ${result.rings[i].p50}`); });
  if (result.default_check_mi !== 1 || result.headline.at_mi !== 1) wrong.push(`read at ${result.headline.at_mi} miles, not 1`);
  if (filmTurn++ % 4 === 0) for (const day of [0, scenario.days * 0.013, scenario.days * 0.5, scenario.days * 1.3, scenario.days * 2]) { const f = badNumbers(dropsOnDay(result, site, day)); if (f.length) wrong.push(`film on day ${day}: not a number at ${f.join(", ")}`); }
  for (const b of result.sensitivity) if (!(b.low_ft <= b.best_ft && b.best_ft <= b.high_ft) || Math.abs(b.best_ft - result.rings[2].p50) > 0.01 + 0.02 * result.rings[2].p50) wrong.push(`${b.input}: the best answer ${result.rings[2].p50} is not inside its bar (${b.low_ft} to ${b.high_ft})`);
  if (result.closest && result.neighbors.some((n) => n.drop && n.drop.p50 > result.closest.drop.p50 && !result.solve.left_out.includes(n.id))) wrong.push("a neighbor drops more than the one called hardest hit");
  if (result.peak.p50 < result.rings[2].p50 * 0.999 - 1e-6) wrong.push("the largest drop through time is below the drop when the pump stops");
  const c = result.capacity, word = { yes: "can", stretch: "may", no: "cannot" }[c.verdict]; if (c.water_in_hole_ft > 0 && !new RegExp(`^One well (this deep )?${word} make `).test(c.sentence)) wrong.push(`capacity says ${c.verdict} but reads: ${c.sentence}`);
  if ((c.verdict === "yes") !== (c.limited_by === null) || (c.verdict === "no" && (c.needed_gpm < c.formula_max_gpm - 0.1 || (c.listed_nearby?.gpm ?? 0) >= c.needed_gpm)) || (c.limited_by === "no well on record has made that much" && c.best_nearby_gpm !== null && c.needed_gpm <= c.best_nearby_gpm - 0.1)) wrong.push(`the limit named does not match the numbers: ${c.sentence}`);
  if (result.capacity.verdict === "no" && !(result.capacity.wells_needed >= 1 && result.capacity.wells_needed <= 25)) wrong.push("a drop is shown for more than 25 wells");
  if (result.second_answer && (!result.headline.second || !(result.headline.p90 >= result.rings[2].p90 - 1e-9))) wrong.push("the second answer is not in the headline or the range");
  for (const n of result.neighbors) if (n.drop && n.dist_mi > 0.5 + 1.5 * half) { const k = result.rings.findLast((q) => q.mi <= (n.dist_mi - half) * 0.8) ?? result.rings[0]; if (n.drop.p50 > 2.5 * k.p50 + 0.2) wrong.push(`neighbor ${n.id} at ${n.dist_mi} miles drops ${n.drop.p50} ft, more than the ring at ${k.mi} miles (${k.p50})`); }
  for (const n of result.neighbors) if (!n.drop && !/^Not estimated: /.test(n.why_not ?? "")) wrong.push(`neighbor ${n.id} has no drop and no reason`);
  return wrong;
}

const counties = get("data/counties.geojson").features, spots = counties.map((f) => ({ name: f.properties.name.replace(" County", ""), ...centerOf(f) }));
while (spots.length < counties.length + RANDOM_SPOTS) { const lat = 35.99 + random() * 4.63, lon = -95.78 + random() * 6.7; const f = counties.find((c) => inside(c, lon, lat)); if (f) spots.push({ name: `${f.properties.name.replace(" County", "")} (random)`, lat, lon }); }
const tally = {}, odd = [], times = [], refused = {}, example = {}, wrongs = [], perCounty = [];
const number = (v) => (v === null || v === undefined ? "none" : v >= 100 ? Math.round(v).toLocaleString("en-US") : v < 0.01 ? (v === 0 ? "0" : "under 0.01") : +v.toPrecision(2));
let runs = 0;
/** Keeps a problem and prints it at once, so a long run can be watched. */
const say = (text) => { wrongs.push(text); console.log("PROBLEM", text); };
// node tools/sweep.mjs --try N runs only every Nth spot and writes no report: a quick look before the full run.
const tryEvery = process.argv.includes("--try") ? Math.max(1, +process.argv[process.argv.indexOf("--try") + 1] || 20) : 1;
for (const [turn, spot] of spots.entries()) {
  if (turn % tryEvery) continue;
  if (turn % 50 === 0) console.log(`${turn} of ${spots.length} spots`);
  const site = await loadSite(spot, { radius_mi: 5, get });
  for (const depth_ft of DEPTHS) for (const [rate_gpd, days] of AMOUNTS) {
    const scenario = { lat: spot.lat, lon: spot.lon, depth_ft, rate_gpd, days, limit_ft: 10 }; let result; runs++;
    try { const t = performance.now(); result = assess(scenario, site); times.push(performance.now() - t); for (const w of problemsWith(result, site, scenario)) say(`${spot.name} ${spot.lat.toFixed(4)},${spot.lon.toFixed(4)} ${depth_ft} ft ${rate_gpd} gal/day: ${w}`); }
    catch (error) { say(`${spot.name} ${spot.lat.toFixed(4)},${spot.lon.toFixed(4)} ${depth_ft} ft: ${error.stack.split("\n").slice(0, 3).join(" ")}`); continue; }
    if (!result.ok) { const why = result.problems[0].replace(/\d[\d,]*/g, "#"); refused[why] = (refused[why] ?? 0) + 1; example[why] ??= `${spot.name} ${spot.lat.toFixed(4)}, ${spot.lon.toFixed(4)}, ${depth_ft} ft`; continue; }
    const code = result.method.code, row = (tally[code] ??= { runs: 0, places: new Set(), t: [], drop: [], yes: 0, stretch: 0, no: 0, solved: 0, ratio: [], county: 0, worst: [], central: [], test: 0, split: 0, karst: 0 });
    row.runs++; row.places.add(spot.name); row.t.push(result.values.T.p50); row[result.capacity.verdict]++; if (result.solve.max_rate_gpd) row.solved++;
    const m = result.mgs_method; if (m.values_used.source === "county_workbook") row.county++; if (m.site_test.needed) row.test++; if (m.disagreement) row.split++; if (m.karst) row.karst++;
    if (rate_gpd === 1000000) { row.drop.push(result.rings[2].p50); if (result.workbook?.ratio) row.ratio.push(result.workbook.ratio); row.worst.push(m.worst.drop_ft_at_check); row.central.push(m.central.drop_ft_at_check);
      if (result.rings[2].p50 > 200) odd.push([code, "over 200 ft at 1 mile", spot, depth_ft, result.rings[2].p50, result.values.T.p50]);
      if (result.capacity.verdict !== "no" && result.capacity.best_nearby_gpm === null && result.values.evidence.rating >= 4) odd.push([code, "can make 694 gpm with no tested well nearby", spot, depth_ft, result.rings[2].p50, result.values.T.p50]);
      if (result.workbook?.ratio > 5 || result.workbook?.ratio < 0.2) odd.push([code, "county values over 5 times apart", spot, depth_ft, result.rings[2].p50, result.workbook.ratio]); }
    if (depth_ft === 900 && rate_gpd === 1000000 && !spot.name.includes("random")) perCounty.push(`| ${spot.name} | ${code} | ${result.well.unit} | ${Math.round(result.values.T.p50)} | ${result.rings[2].p50.toFixed(2)} | ${result.rings[4].p50.toFixed(2)} | ${result.capacity.verdict} | ${result.values.evidence.rating} | ${m.values_used.row_key ? m.values_used.slot : "statewide map"} | ${number(m.worst.drop_ft_at_check)} | ${number(m.central.drop_ft_at_check)} (${number(m.central.range.low_ft)} to ${number(m.central.range.high_ft)}) | ${m.rating.value ?? "not available"} | ${m.site_test.needed ? "yes" : "no"} | ${m.disagreement ? "yes" : "no"} | ${result.workbook?.ratio ?? "none"} |`);
  }
}
const mid = (list) => { const s = [...list].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : null; };
times.sort((a, b) => a - b);
const table = Object.keys(tally).sort().map((c) => { const r = tally[c]; return `| ${c} | ${r.runs} | ${r.places.size} | ${number(mid(r.t))} | ${number(mid(r.drop))} | ${number(Math.max(0, ...r.drop))} | ${r.yes} / ${r.stretch} / ${r.no} | ${r.solved} | ${number(mid(r.ratio))} |`; });
const countyTable = Object.keys(tally).sort().map((c) => { const r = tally[c]; return `| ${c} | ${r.runs} | ${r.county} | ${number(mid(r.worst))} | ${number(mid(r.central))} | ${r.test} | ${r.split} | ${r.karst} |`; });
const kinds = {}; for (const [code, what] of odd) kinds[`${code}: ${what}`] = (kinds[`${code}: ${what}`] ?? 0) + 1;
const worst = [...odd].sort((a, b) => b[4] - a[4]).slice(0, 12);
const automatic = `# Sweep: the whole tool at ${spots.length} spots\n\n**Run:** ${runs.toLocaleString("en-US")} cases: the middle of all ${counties.length} counties and ${RANDOM_SPOTS} random spots, at ${DEPTHS.join(", ")} feet, ${AMOUNTS.map(([a, d]) => `${a.toLocaleString("en-US")} gallons a day for ${d} days`).join(" and ")}.\n**Engine version: ${ENGINE_VERSION}.** Values version: ${VALUES_VERSION}. Run on ${new Date().toISOString().slice(0, 10)}.\n**Problems found: ${wrongs.length}.** Time per answer: middle ${times[times.length >> 1].toFixed(0)} ms, 95 in 100 under ${times[Math.floor(times.length * 0.95)].toFixed(0)} ms, longest ${times[times.length - 1].toFixed(0)} ms, on a shared two-core machine.\n\n`
  + `Each case was checked for: errors, missing or impossible numbers (also in the time film: one case in four, on five days), negative drops, low-middle-high order, rings that match the engine called directly one draw at a time (${direct.toLocaleString("en-US")} cases, every one with a river, walls or several wells), note ids that exist, a suggested amount that one well can make, a capacity sentence that agrees with its numbers, the best answer inside every bar of what moves it most, a largest rate that gives back the limit when run again (every second case), a time film that ends on the answer, a rock column with no gaps, and the county method on every answer (mgs_method: its shape, the versions, the county row's values, worst case and central value inside the range, the highest pairing, karst storage, DISAGREEMENT runs, the site-test rule, every drought row and the nearby pumping total). Where rock makes under 25 gallons a minute a well and more than 25 wells would be needed, the tool gives no drop. Those cases are counted below.\n\n`
  + `## By method\n\n| Method | Cases | Spots | T, middle (ft2/day) | Drop at 1 mile, 1 million gal/day, 180 days: middle (ft) | Largest (ft) | Can one well make it: yes / stretch / no | Cases with a largest rate | DNR county workbook's drop divided by ours, middle |\n|---|---|---|---|---|---|---|---|---|\n${table.join("\n")}\n\n`
  + `## The county method on each answer (result.mgs_method)\n\nValues from ${WORKBOOK_WORDS} (values ${VALUES_VERSION}) where the county has a row for the aquifer the well uses; the statewide map stands in where it has none. Drops at 1 mile, 1 million gallons a day for 180 days.\n\n| Method | Cases | Cases with county values | Worst case (low T), middle (ft) | Central value, middle (ft) | Site test needed (cases) | DISAGREEMENT, both runs shown (cases) | Karst runs (cases) |\n|---|---|---|---|---|---|---|---|\n${countyTable.join("\n")}\n\n`
  + `## Wells the tool turned down\n\n${Object.entries(refused).map(([k, v]) => `- ${v} cases: ${k} (for example ${example[k]})`).join("\n") || "None."}\n\n## Problems\n\n${wrongs.slice(0, 60).map((w) => `- ${w}`).join("\n") || "None."}\n\n`
  + `## Odd results, counted\n\n${Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, v]) => `- ${k}: ${v} cases`).join("\n") || "None."}\n\nLargest:\n\n| Method | What | Spot | Depth, ft | Drop at 1 mile, ft | T or ratio |\n|---|---|---|---|---|---|\n${worst.map(([c, w, s, d, x, t]) => `| ${c} | ${w} | ${s.name} ${s.lat.toFixed(3)}, ${s.lon.toFixed(3)} | ${d} | ${number(x)} | ${number(t)} |`).join("\n")}\n\n`
  + `## A 900-foot well at the middle of every county, 1 million gallons a day, 180 days\n\nThe statewide map's answer, then the county method at 1 mile (values: the county row's slot, or the statewide map where the county has no row).\n\n| County | Method | Rock | T, ft2/day | Drop at 1 mile, ft | Drop at 5 miles, ft | One well can make it | Evidence | Values | Worst case, ft | Central value (range), ft | Rating | Site test | DISAGREEMENT | County workbook / ours |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|\n${perCounty.join("\n")}\n`;
const notesFile = new URL("./sweep_notes.md", import.meta.url).pathname; let notes = ""; try { notes = readFileSync(notesFile, "utf8"); } catch { /* no written notes yet */ }
if (tryEvery === 1) writeFileSync(new URL("./sweep_report.md", import.meta.url).pathname, automatic + (notes ? `\n${notes}` : ""));
console.log("cases", runs, "problems", wrongs.length); console.log(wrongs.slice(0, 40).join("\n")); console.log(table.join("\n")); console.log(refused); console.log(kinds); console.log("ms", times[times.length >> 1].toFixed(1), times[Math.floor(times.length * 0.95)].toFixed(1), times[times.length - 1].toFixed(1));
