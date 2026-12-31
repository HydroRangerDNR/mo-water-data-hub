// Would another spot pull less from the neighbors? Runs the same engine at a ring of spots around a well, and in the other aquifers under it.
// No page access. The caller passes get(path), as in loadSite(). Every number comes from assess(); nothing here estimates a drop.
import { loadSite, placeAlong, milesBetween, feetFrom } from "./site.js";
import { assess } from "./assess.js";
import { suggestWell, tryAquifer } from "./likely.js";
import { columnAt } from "./column.js";
import { groupOf, GROUPS } from "./names.js";

export const REACHES = [2, 5, 10];            // miles the reader can choose
export const RINGS = 4;                       // rings of spots around the well: 6 + 12 + 18 + 24 = 60 spots
export const CLEAR_FT = 500;                  // a spot keeps this far from a well on record. Our own rule for a fair comparison, not a state rule
export const CLEAR_ROUGH_MI = 0.25;           // and this far from a well whose location is rough, because the engine does not count those when they are closer
export const DEEPEST_FT = 3500;               // the deepest well the page takes, the same as its depth control
const MOST_SHIFT_MI = 0.5, SMALL_FT = 0.01;   // a spot is shifted at most half a mile, or half the gap between spots; drops under a hundredth of a foot are too small to rank

/** Miles between spots next to each other. */
export const stepOf = (reach_mi) => reach_mi / RINGS;

/** The 60 spots around a point, nearest ring first. q and r say where a spot sits in the honeycomb: q steps east, r steps to the south-east. */
export function spotsAround(point, reach_mi) {
  const step = stepOf(reach_mi), spots = [];
  for (let ring = 1; ring <= RINGS; ring++) {
    let q = -ring, r = 0;                     // start at the west corner and walk the six sides
    for (const [dq, dr] of [[1, -1], [1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1]]) for (let k = 0; k < ring; k++) {
      spots.push({ id: spots.length + 1, ring, q, r, ...exact(offset(point, step * (q + r / 2), -step * r * Math.sqrt(3) / 2)) });
      q += dq; r += dr;
    }
  }
  return spots;
}
/** The place some miles east and north of a point. */
const offset = (point, east, north) => placeAlong(placeAlong(point, north, 0), east, 90);
/** Five decimals, the same as the address, so opening a spot gives the same place to the last digit. */
const exact = ({ lat, lon }) => ({ lat: +lat.toFixed(5), lon: +lon.toFixed(5) });

/** True when no well on record is too close to this place. */
export function isClear(at, wells) {
  return wells.every((w) => milesBetween(at, w) >= (w.rough_location ? CLEAR_ROUGH_MI : CLEAR_FT / 5280));
}
/** The nearest clear ground to a spot, or null when there is none within the limit. */
export function clearGround(spot, wells, most_mi) {
  if (isClear(spot, wells)) return { lat: spot.lat, lon: spot.lon };
  for (let mi = 0.05; mi <= most_mi + 1e-9; mi += 0.05) for (let turn = 0; turn < 24; turn++) { const at = exact(placeAlong(spot, mi, turn * 15)); if (isClear(at, wells)) return at; }
  return null;
}

/** What every spot is asked: the reader's amount, days and distances. Typed rock values and a second well belong to one spot, so they are left out everywhere. */
export const askOf = (s) => ({ rate_gpd: s.rate_gpd, days: s.days, limit_ft: s.limit_ft, radius_mi: s.radius_mi, river: s.river, walls: s.walls });

/** The few numbers the comparison needs from a full answer. drops = every counted neighbor's best estimate, largest first; others = wells nearby in other aquifers, which have no drop. */
export function shorten(result, extra = {}) {
  const { well, capacity: can, closest } = result, base = { why: result.ok ? null : result.problems[0], group: well?.group ?? null, group_name: well?.group_name ?? null, unit: well?.unit ?? null, unit_name: well?.unit_name ?? null, depth_ft: result.scenario.depth_ft,
    salty: result.place.saline === null ? null : result.place.saline && ["OZ", "STF"].includes(well?.group), verdict: can?.verdict ?? null, wells_needed: can?.wells_needed ?? null, more_wells: can?.more_wells_than_shown ?? false, ...extra };
  if (!result.ok) return { ...base, state: "no_answer", drop: null, hit: null, drops: [], reached: 0, same: 0, others: 0, left_out: 0, stream: null };
  const counted = result.neighbors.filter((n) => n.drop);
  return { ...base, state: closest ? "ok" : "no_neighbor", drop: closest?.drop ?? null, hit: closest && { kind: closest.kind, name: closest.name, dist_mi: closest.dist_mi, bearing: closest.bearing }, drops: counted.map((n) => n.drop.p50).sort((a, b) => b - a),
    reached: result.counts.reached, same: result.counts.same_aquifer, others: result.counts.total - result.counts.same_aquifer, left_out: closest?.left_out ?? 0, stream: result.stream && { name: result.stream.name, share_pct: result.stream.share_pct } };
}
/** How many counted neighbors drop more than the reader's number. */
export const passing = (row, limit_ft) => row.drops.filter((d) => d > limit_ft).length;

/** Moves the well to one spot, picks the depth that fits the rock there, and runs the engine. */
export async function trySpot(spot, from, ask, { get, most_shift_mi = MOST_SHIFT_MI }) {
  const open = (at) => loadSite(at, { radius_mi: ask.radius_mi, get }), empty = { drop: null, hit: null, drops: [], reached: 0, same: 0 };
  const where = (at) => ({ ...spot, lat: at.lat, lon: at.lon, mi: milesBetween(from, at), bearing_deg: bearingTo(from, at), shifted_mi: milesBetween(spot, at) });
  let site = await open(spot), at = spot;
  if (!site.place.in_missouri) return { ...where(at), ...empty, state: "outside", why: "This spot is outside Missouri." };
  if (!isClear(spot, site.wells)) {
    at = clearGround(spot, site.wells, most_shift_mi);
    if (!at) return { ...where(spot), ...empty, state: "crowded", why: "Wells on record stand too close together here to find clear ground." };
    site = await open(at); if (!site.place.in_missouri) return { ...where(at), ...empty, state: "outside", why: "This spot is outside Missouri." };
  }
  const well = suggestWell(site, { rate_gpd: ask.rate_gpd, days: ask.days });
  if (!well) return { ...where(at), ...empty, state: "no_answer", why: "No aquifer is mapped here." };
  return { ...where(at), ...shorten(assess({ ...ask, lat: at.lat, lon: at.lon, depth_ft: well.depth_ft }, site)) };
}
/** Compass direction from one place to another, degrees from north. */
function bearingTo(from, to) { const { x, y } = feetFrom(from, to); return (Math.atan2(x, y) * 180 / Math.PI + 360) % 360; }

/** The reader's own well, then one well through each other aquifer at the same spot. well = { lat, lon, depth_ft, casing_ft, bedrock_ft, unit }. */
export async function tryHere(well, ask, { get }) {
  const site = await loadSite(well, { radius_mi: ask.radius_mi, get }), at = { id: 0, ring: 0, q: 0, r: 0, lat: well.lat, lon: well.lon, mi: 0, bearing_deg: 0, shifted_mi: 0 };
  const own = { ...at, ...shorten(assess({ ...ask, ...well }, site)) }, column = columnAt(site, well.lat, well.lon)?.column; if (!column || !site.place.in_missouri) return [own];
  const { row, col } = site.grid.cellOf(well.lat, well.lon), saline = site.grid.at("saline_flag", row, col), rows = [own];
  for (const group of new Set(column.map((l) => groupOf(l.code)).filter((g) => g && g !== own.group))) {
    const top = column.find((l) => groupOf(l.code) === group), empty = { group, unit: top.code, depth_ft: null, drop: null, hit: null, drops: [], reached: 0, same: 0, others: 0 };
    if (top.top_ft >= DEEPEST_FT) { rows.push({ ...at, id: "in-" + group, ...empty, group_name: GROUPS[group].name, state: "no_answer", why: `It starts ${top.top_ft.toLocaleString("en-US")} ft down, deeper than this page goes.` }); continue; }
    const one = tryAquifer(site, column, group, { gpm: ask.rate_gpd / 1440, days: ask.days, saline }); if (!one) continue;
    const question = { ...ask, lat: well.lat, lon: well.lon, depth_ft: Math.min(one.depth_ft, DEEPEST_FT) }; let unit = null, result = assess(question, site);
    if (result.well?.group !== group) { unit = one.unit; result = assess({ ...question, unit }, site); }        // the depth alone can point to a neighbor layer, so the aquifer is named
    rows.push({ ...at, id: "in-" + group, ...shorten(result, { set_unit: unit }), group, unit: one.unit });
  }
  return rows;
}

/**
 * Counts the spots by what came of them, and finds the lowest and the highest drop. Every spot is in exactly one count, except shifted.
 * The range and the lowest are read where one well can or may make the amount. Only when no spot is like that are the groups of wells used (by_groups = true).
 */
export function sumUp(rows) {
  const of = (state) => rows.filter((r) => r.state === state), ok = of("ok"), one = ok.filter((r) => r.verdict !== "no"), by_groups = one.length === 0 && ok.length > 0, ranked = by_groups ? ok : one;
  return { tried: rows.length, ranked: ranked.length, by_groups, cannot: ok.length - ranked.length, none: of("no_neighbor").length, outside: of("outside").length, crowded: of("crowded").length, no_answer: of("no_answer").length,
    shifted: rows.filter((r) => r.shifted_mi > 0).length, most_shift_mi: Math.max(0, ...rows.map((r) => r.shifted_mi)), salty: rows.filter((r) => r.salty).length, never_one: rows.filter((r) => r.verdict).every((r) => r.verdict === "no"),
    low: lowestOf(ranked), high: ranked.reduce((most, r) => (!most || r.drop.p50 > most.drop.p50 ? r : most), null), small: ranked.filter((r) => r.drop.p50 < SMALL_FT).length };
}
/** The spot with the lowest drop. Drops under a hundredth of a foot count as equal, and then the nearest spot is named. */
function lowestOf(rows) { const size = (r) => (r.drop.p50 < SMALL_FT ? 0 : r.drop.p50); return rows.reduce((best, r) => (!best || size(r) < size(best) || (size(r) === size(best) && r.mi < best.mi) ? r : best), null); }

/**
 * Everything in turn: the reader's own spot first, then outward. tell({ here } or { row }) is called as each part is ready; pause() lets the page breathe between spots.
 * Two helpers can share the work: share = [0, 2] does the reader's spot and every other spot, share = [1, 2] does the rest.
 */
export async function tryAll({ well, ask, reach_mi, share = [0, 1] }, { get, tell, pause = async () => true }) {
  const [mine, helpers] = share; if (mine === 0) tell({ here: await tryHere(well, ask, { get }) });
  const most_shift_mi = Math.min(MOST_SHIFT_MI, stepOf(reach_mi) / 2);
  for (const spot of spotsAround(well, reach_mi).filter((_, i) => i % helpers === mine)) {
    if (!(await pause())) return;
    let row; try { row = await trySpot(spot, well, ask, { get, most_shift_mi }); }
    catch (error) { row = { ...spot, mi: milesBetween(well, spot), bearing_deg: bearingTo(well, spot), shifted_mi: 0, state: "no_answer", why: "This spot could not be worked out: " + (/load/.test(error.message) ? "its files did not load." : "the calculation stopped."), drop: null, hit: null, drops: [], reached: 0, same: 0 }; }
    tell({ row });
  }
}
