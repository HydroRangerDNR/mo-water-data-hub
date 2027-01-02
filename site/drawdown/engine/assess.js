// Turns a place and a well into the full answer. This is the one function the screens and the report call.
// No page access and no network: `site` comes from loadSite().
import { columnAt, sectionAt } from "./column.js";
import { UNITS, WORKBOOK_FIRST, feetText, withCommas } from "./names.js";
import { ENGINE_VERSION } from "./version.js";
import { feetFrom } from "./site.js";
import { GROUPS, LOOSE_GROUPS, groupOf, groupName, chooseMethod, boundariesFor, nearFault, workbookRow, settingOf, prepareCounty, countyMethod } from "./method.js";
import { valuesFor } from "./values.js";
import { unitForDepth, noAquiferText, openHole, restingLevel, UNCONFINED_SAND } from "./pumpedwell.js";
import { prepareWell, capacityOf, wellsFor, listedNearby, layoutOf, ringBearing, suggestRate, MOST_WELLS } from "./capacity.js";
import { makeDraws, percentile, sortRows } from "./ensemble.js";
import { makeMixedField, mixedDrops, linesWithBed, RIVERBED, RIVERBED_CHECK, MIDDLE_BED } from "./riverbed.js";
import { dropAt } from "./drawdown.js";
import { thinnedDrop } from "./thinning.js";
import { streamShare, streamVolumeShare } from "./stream.js";
import { placeNeighbors } from "./wellunits.js";
import { makeFilm, middleOnDay, frame, wellShare } from "./film.js";
export { sectionAt, ENGINE_VERSION, feetText };      // ENGINE_VERSION is set in version.js only; feetText lives in names.js
export const RING_MI = [0.25, 0.5, 1, 2, 5, 10];
const PROFILE_MI = Array.from({ length: 35 }, (_, i) => +(0.05 * (10.4 / 0.05) ** (i / 34)).toFixed(3));
const DAY_STEPS = [1, 3, 7, 14, 30, 60, 90, 120, 180, 270, 365], AFTER_STEPS = [1, 7, 30, 90, 180, 365], TIME_MI = [0.25, 1, 5];
const READ_MI = 1, FARTHEST_READ_MI = 10;      // the answer is read at 1 mile, the same as the statewide map, unless the reader picks another distance
const COMPARE_MI = 1, ROUGH_NEAR_MI = 0.25, SAME_SPOT_MI = 50 / 5280;
const UNIT_ORDER = ["OZU", "OZM", "OZL"];      // a shallow Ozark neighbor of a deep well likely drops less than shown, because the layers pass water between them slowly
const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const behind = new WeakMap();               // result -> what dropsOnDay needs
const lastPlaced = new WeakMap();           // site -> where its neighbors stand against the river and the valley walls
const lastRun = new WeakMap();              // site -> the last set of drops, so moving the rate alone is fast
const lastWell = new WeakMap();             // site -> the last well made ready (capacity.js prepareWell), which does not depend on the rate

const whole = (v) => withCommas(Math.round(v));
const tidy = (v) => (Math.abs(v) < 1e-6 ? 0 : +v.toPrecision(6));      // under a millionth of a foot is round-off, not a drop
const three = (r) => r && { p10: tidy(r.p10), p50: tidy(r.p50), p90: tidy(r.p90) };
const digits = (v) => +v.toPrecision(6), threeValues = (r) => r && { p10: digits(r.p10), p50: digits(r.p50), p90: digits(r.p90) };      // for T, S and leakance, where tiny numbers are real

/**
 * Fills in what the scenario leaves out, lists what is wrong with it, and records every number that was changed.
 * adjusted: [{ field, asked, used, why }], so a screen can say "Up to 365 days. Showing 365."
 */
function tidyScenario(s, site) {
  const problems = [], adjusted = [], blank = (v) => v === null || v === undefined || v === "", change = (field, asked, used, why) => { adjusted.push({ field, asked, used, why }); return used; };
  const number = (field, other) => { const v = s[field]; if (blank(v)) return other; return Number.isFinite(+v) ? +v : change(field, String(v), other, `Not understood as a number.${other === null ? " It is left out." : ` Showing ${whole(other)}.`}`); };
  const out = { lat: +s.lat, lon: +s.lon, rate_gpd: number("rate_gpd", 1e6), days: number("days", 180), depth_ft: number("depth_ft", null), casing_ft: number("casing_ft", null), bedrock_ft: number("bedrock_ft", null),
    unit: s.unit || null, T_override: number("T_override", null), S_override: number("S_override", null), leakance_override: number("leakance_override", null), river: s.river === "off" ? "off" : "auto", walls: s.walls === "off" ? "off" : "auto",
    others: (s.others ?? []).filter((o) => o && !blank(o.lat) && !blank(o.lon) && Number.isFinite(+o.lat) && Number.isFinite(+o.lon) && +o.rate_gpd > 0 && Number.isFinite(+o.rate_gpd)), limit_ft: number("limit_ft", 10), radius_mi: number("radius_mi", site.radius_mi), check_mi: number("check_mi", null) };
  if (!Number.isFinite(out.lat) || !Number.isFinite(out.lon)) problems.push("Pick a place first. The latitude and longitude given are not numbers.");
  if (!(out.rate_gpd > 0)) problems.push("Enter a pumping amount above zero.");
  if (!(out.days > 0)) problems.push("Enter at least one day of pumping.");
  if (!(out.depth_ft > 0)) problems.push("Enter how deep the well is.");
  if (!(out.limit_ft > 0)) problems.push("Enter a drop above zero to check neighbors against.");
  if (out.casing_ft !== null && out.casing_ft >= out.depth_ft) problems.push("The casing must end above the bottom of the well.");
  for (const [k, v] of [["T_override", "how easily water moves"], ["S_override", "storage"]]) if (out[k] !== null && !(out[k] > 0)) problems.push(`The site value for ${v} must be above zero.`);
  if (out.leakance_override !== null && out.leakance_override < 0) problems.push("Leakage cannot be negative.");
  if (out.days > 365) out.days = change("days", out.days, 365, "Up to 365 days. Showing 365.");
  if (out.casing_ft !== null && out.casing_ft < 0) out.casing_ft = change("casing_ft", out.casing_ft, null, "Casing depth cannot be below zero. The estimated casing is used.");
  if (out.bedrock_ft !== null && out.bedrock_ft < 0) out.bedrock_ft = change("bedrock_ft", out.bedrock_ft, null, "Depth to bedrock cannot be below zero. The mapped depth is used.");
  if (out.check_mi !== null && !(out.check_mi > 0)) out.check_mi = change("check_mi", out.check_mi, READ_MI, `The distance must be above zero. Showing ${READ_MI} mile.`);
  if (out.check_mi > FARTHEST_READ_MI) out.check_mi = change("check_mi", out.check_mi, FARTHEST_READ_MI, `Up to ${FARTHEST_READ_MI} miles. Showing ${FARTHEST_READ_MI}.`);
  if (!(out.radius_mi > 0) || out.radius_mi > site.radius_mi) out.radius_mi = change("radius_mi", out.radius_mi, site.radius_mi, `Wells are loaded out to ${site.radius_mi} miles. Showing ${site.radius_mi}.`);
  const asked = (s.others ?? []).length; if (out.others.length < asked) change("others", asked, out.others.length, "A second pumping well needs a place and an amount above zero. The ones without are left out.");
  return { scenario: out, problems, adjusted };
}

/** The same shape as a full result, for a place or well that cannot be worked out. */
function noAnswer(scenario, site, place, column, problems, known = {}) {
  return { ok: false, problems, meta: metaOf(site), scenario, place, column: column ?? [], section: column ? sectionAt(site, 90, { bedrock_ft: scenario.bedrock_ft }) : null,
    well: null, method: null, values: null, capacity: null, rings: [], profile: { mi: [], p10: [], p50: [], p90: [] }, time: null, neighbors: [], counts: null, solve: null, stream: null, workbook: null,
    compare: [], checks: [], cautions: [], headline: { answer: problems[0], range: "", context: "", near: "", at_mi: scenario.check_mi ?? READ_MI, p10: null, p90: null }, notes: ["bedrock-column", "wells"], sensitivity: [], default_check_mi: READ_MI, suggest: null, closest: null, peak: null, range_driver: null, fault: null, second_answer: null, adjusted: [], mgs_method: null, ...known };
}

/**
 * What every result says about how it was made: the engine version, the county values version (values_version, from
 * data/values/county_values.json; null when that file could not be opened) and the date the statewide map was built.
 */
const metaOf = (site) => ({ engine_version: ENGINE_VERSION, values_version: site.workbook?.values_version ?? null, data_date: site.data_date });

/**
 * Rows of drops per draw, sorted, for a set of points. own = the new pumping at 1 gallon a minute in all, shared equally by the wells of the layout; rest = the other
 * pumping wells at their rates. Inside a field, water is read half a spacing from the nearest well.
 * Many wells on record stand at one spot (the middle of a survey section), so each spot is worked out once; row = which row of drops each point reads.
 */
function runDraws({ points, lines, draws, days, others, layout, onlyBed = null }) {
  const rows = new Map(), spots = [], row = points.map((p) => { const spot = `${p.x},${p.y}`; if (!rows.has(spot)) { rows.set(spot, spots.length); spots.push(p); } return rows.get(spot); });
  const at = { receptors: spots, lines, draws, lastDay: days, onlyBed }, n = draws.length, mixed = makeMixedField({ wells: ownWells(layout, 1), ...at, minRadiusFt: nearestRead(layout) }), own = mixedDrops(mixed, days);
  const rest = others.length ? mixedDrops(makeMixedField({ wells: [{ x: 0, y: 0, gpm: 0 }, ...others], ...at }), days) : null;
  if (!rest) sortRows(own, spots.length, n);
  return { own, rest, row, sides: row.map((k) => mixed.sides[k]), nDraws: n, notes: mixed.notes };
}
/** The wells of the new pumping, sharing an amount. */
const ownWells = (layout, gpm) => (layout ? layout.wells.map((w) => ({ ...w, gpm: gpm / layout.count })) : [{ x: 0, y: 0, gpm }]);
const nearestRead = (layout) => (layout && layout.count > 1 ? layout.spacing_ft / 2 : undefined);

/** The best estimate at each ring for each state of the riverbed: all 400 draws with that one state. */
function riverStates(kept, { lines, draws, days, others, layout }, gpm, real, at_mi) {
  kept.beds ??= RIVERBED.map((bed) => runDraws({ points: kept.points.slice(0, RING_MI.length), lines, draws, days, others, layout, onlyBed: bed }));
  return RIVERBED.map((bed, k) => {
    const drops = RING_MI.map((mi, i) => ({ mi, p50: tidy(rangeAt(kept.beds[k], i, gpm, real).p50) }));
    return { ...bed, chance_pct: Math.round(100 * bed.weight), drops, at_mi, p50: drops.find((d) => d.mi === at_mi).p50 };
  });
}

/** Rising list of total drops at one point for a pumping rate, before thinning. */
function totalsAt(run, i, gpm) {
  const from = run.row[i] * run.nDraws, own = run.own.subarray(from, from + run.nDraws);
  if (!run.rest) return { row: own, times: gpm };
  const rest = run.rest.subarray(from, from + run.nDraws);
  return { row: Float64Array.from(own, (v, d) => v * gpm + rest[d]).sort(), times: 1 };
}

/** Low, middle and high at one point, with the thinning correction and the bottom of the aquifer applied. */
function rangeAt(run, i, gpm, real) {
  const { row, times } = totalsAt(run, i, gpm);
  const at = (share) => real(percentile(row, share) * times);
  return { p10: at(0.1), p50: at(0.5), p90: at(0.9), full50: percentile(row, 0.5) * times };
}

/** Share of draws in which the drop passes the limit. */
function chanceOver(run, i, gpm, real, limit) {
  const { row, times } = totalsAt(run, i, gpm);
  let low = 0, high = row.length;
  while (low < high) { const mid = (low + high) >> 1; if (real(row[mid] * times) > limit) high = mid; else low = mid + 1; }
  return (row.length - low) / row.length;
}

/** Why a neighbor has no drop, in plain words. */
function whyNot(well, group, side, column) {
  if (side === "across_river") return "Not estimated: it is across the river, where this method stops.";
  if (side === "beyond_wall") return "Not estimated: it is beyond the edge of the aquifer or around a bend in the valley, where this method stops.";
  if (!well.unit) return well.depth_ft === null ? "Not estimated: its depth is not on record, so its aquifer is not known." : "Not estimated: its aquifer could not be worked out from its depth.";
  const own = groupOf(well.unit), top = (g) => column.find((l) => (g ? GROUPS[g].units.includes(l.code) : l.code === well.unit))?.top_ft;
  const mine = top(own), theirs = top(group), where = mine === undefined || theirs === undefined ? "a different aquifer" : mine < theirs ? "above the pumped aquifer" : "below the pumped aquifer";
  return own ? `Not estimated: it draws from ${UNITS[well.unit].say}, ${where}. Pumping can still lower it a little, slowly, through the rock between.` : `Not estimated: it is open to ${UNITS[well.unit].say}, which gives little water.`;
}

/** Largest rate that keeps every counted neighbor's best estimate at or under the limit. Halving search, so it holds with thinning and other wells. */
function largestRate({ run, first, wells, counted, limit, real, cap }) {
  let best = Infinity, id = null, already = false;
  if (limit < cap) for (const [k, w] of wells.entries()) {
    if (!counted(w)) continue;
    const at = (gpm) => rangeAt(run, first + w.at, gpm, real).p50;
    if (best < Infinity && at(best) <= limit) continue;
    if (at(0) > limit) { best = 0; id = w.id; already = true; break; }
    let low = 0, high = best < Infinity ? best : 1;
    if (best === Infinity) { while (at(high) <= limit && high < 1e9) high *= 4; if (high >= 1e9) continue; }
    for (let i = 0; i < 60; i++) { const mid = (low + high) / 2; if (at(mid) <= limit) low = mid; else high = mid; }
    best = low; id = w.id;
  }
  return { gpm: best === Infinity ? null : best, id, already };
}

export function assess(input, site) {
  const { scenario, problems, adjusted } = tidyScenario({ ...site.point, ...input }, site), refuse = (column, why, known = {}) => noAnswer(scenario, site, place, column, why, { adjusted, ...known });
  const { grid, point } = site, found = columnAt(site, point.lat, point.lon, scenario.bedrock_ft), cell = grid.cellOf(point.lat, point.lon);
  const saline = grid.at("saline_flag", cell.row, cell.col), rough = site.wells.filter((w) => w.rough_location).length;
  const place = { county: site.county, in_missouri: site.place.in_missouri, state_line_mi: site.place.state_line_mi, nearest_state: site.place.nearest_state, setting: found ? settingOf(site, found.column) : null, ground_ft: found ? Math.round(found.ground_ft) : null,
    bedrock_ft: found ? Math.round(found.rock_top_ft) : null, valley: site.valley?.name ?? null, saline: saline === null ? null : saline === 1, karst: site.karst,
    rough_note: rough ? `${rough} of ${site.wells.length} wells here are drawn at a rough location, most often the center of a one-mile survey section.` : null };
  if (!found) problems.unshift("No rock layers are mapped here.");
  if (!site.place.in_missouri) problems.unshift("This spot is outside Missouri. Pick a point inside the state.");
  if (problems.length) return refuse(found?.column, problems);

  // 1. Which aquifer, and where the hole is open.
  const column = found.column, unit = scenario.unit ?? unitForDepth(column, scenario.depth_ft, scenario.casing_ft), group = unit && groupOf(unit), layer = column.find((l) => l.code === unit);
  if (!unit) return refuse(column, [noAquiferText(column, scenario.depth_ft)]);
  // A unit code comes from the address, so only a code the rock list knows is named back; any other text is never echoed.
  if (!group || !layer) return refuse(column, [Object.hasOwn(UNITS, unit) ? `${UNITS[unit].name} is not mapped as an aquifer at this spot.` : "The rock unit given is not one this tool knows. Leave it out to let the well depth pick the rock."]);
  if (scenario.unit && scenario.depth_ft <= layer.top_ft) return refuse(column, [`A ${whole(scenario.depth_ft)}-foot well does not reach ${layer.name}, which starts at ${whole(layer.top_ft)} feet.`]);
  const open = openHole(site, column, group, scenario.depth_ft, scenario.casing_ft);
  if (open.from >= Math.min(open.bottom, scenario.depth_ft)) return refuse(column, ["The casing covers the whole aquifer. Enter a shorter casing or a deeper well."]);
  const values = valuesFor(site, group, column, open, { T: scenario.T_override, S: scenario.S_override, leakance: scenario.leakance_override }, scenario.days);
  if (!values) return refuse(column, [`No values are mapped for ${layer.name} near this spot.`]);
  if (values.problems.length) return refuse(column, values.problems);
  const level = restingLevel(site, group, scenario.depth_ft, open, values.static_map_ft), gpm = scenario.rate_gpd / 1440, { days } = scenario;

  // 2. Rivers, walls, and how far the aquifer can fall.
  const bounds = boundariesFor({ group, site, column, needed_gpm: gpm, river: scenario.river, walls: scenario.walls }), lines = bounds.lines, river = lines.find((l) => l.kind === "river");
  const leaky = values.leakance !== null, method = chooseMethod({ group, site, column, leaky, boundaries: lines, drained: values.drained && group === "OZ" });
  const thickness = UNCONFINED_SAND.includes(unit) ? Math.max(3, open.bottom - Math.max(level.ft, open.top)) : null, cap = thickness ?? Math.max(3, open.bottom - level.ft);
  const real = thickness === null ? (s) => Math.min(s, cap) : (s) => (s <= 0 ? s : thinnedDrop(s, thickness).drop_ft ?? thickness);

  // 3. Neighbors: which ones are in the pumped aquifer.
  const pumpedName = groupName(group, site, column), others = scenario.others.map((o) => ({ ...feetFrom(point, { lat: +o.lat, lon: +o.lon }), gpm: +o.rate_gpd / 1440 })), inside = site.wells.filter((w) => w.dist_mi <= scenario.radius_mi);
  const reached = inside.filter((w) => groupOf(w.unit) === group).map((w, at) => ({ ...w, at }));

  const placedKey = JSON.stringify([group, lines, scenario.radius_mi]), placedNow = lastPlaced.get(site)?.key === placedKey ? lastPlaced.get(site).placed : placeNeighbors(site, group, lines, reached); lastPlaced.set(site, { key: placedKey, placed: placedNow });

  // 4. The well itself: the formula, and what wells nearby already make. When one well is not enough, the drop is for a field of them: a line in sand, a block in rock.
  const bearing = ringBearing(lines), listed = listedNearby(reached.map((w, i) => ({ ...w, side: placedNow[i].side })), scenario.depth_ft), prepared = wellOnce(site, { days, group, values, open, depth: scenario.depth_ft, level: level.ft, boundaries: lines, others, thickness, listed, sandRule: values.sand_rule });
  const capacity = capacityOf(prepared, gpm), suggest = suggestRate(capacity), possible = capacity.wells_needed !== null, layout = capacity.wells_needed > 1 ? layoutOf(capacity.wells_needed, prepared.plan) : null;
  const reachable = Math.min(layer.bot_ft, scenario.depth_ft);
  const known = { scenario, adjusted, well: { unit, unit_name: layer.name, group, group_name: pumpedName, open_from_ft: open.from, open_to_ft: Math.round(open.to), casing_known: open.known, casing_note: open.note, map_note: open.map_note, aquifer_top_ft: open.top, aquifer_bot_ft: open.bottom, reach_pct: Math.min(100, Math.max(1, Math.round(100 * openFeet(column, group, open.from, reachable, scenario.depth_ft) / groupFeet(column, group)))),
      static_ft: level.ft, static_note: level.note, static_basis: level.basis, most_it_can_fall_ft: Math.round(cap), wet_thickness_ft: thickness === null ? null : Math.round(thickness) },
    method: { ...method, boundaries: lines.map(({ kind, name, distance_ft, toward_deg, runs_deg, typical_miss_ft, aug_cfs, width_ft }) => ({ kind, name, distance_ft, toward_deg, runs_deg, typical_miss_ft: typical_miss_ft ?? null, aug_cfs: aug_cfs ?? null, width_ft: width_ft ?? null, bed_extra_ft: kind === "river" ? MIDDLE_BED.extra_ft : 0 })), river_states: null, river_check: river ? RIVERBED_CHECK : null,
      // For drawing the shape of the drop with middle values: engine-ready lines, the river at its middle state. Draw the river itself at distance_ft.
      draw_lines: linesWithBed(lines, MIDDLE_BED.extra_ft).map(({ kind, name, x, y, bearing_deg }) => ({ kind, name, x: Math.round(x), y: Math.round(y), bearing_deg })) },
    values: { T: threeValues(values.area), T_spot: threeValues(values.spot), S: threeValues(values.S), leakance: threeValues(values.leakance), evidence: values.evidence, sources: values.sources, basis: values.basis, range_note: values.range_note, drained: values.drained, normal: { T: threeValues(values.normal.T), S: threeValues(values.normal.S), leakance: threeValues(values.normal.leakance) } },
    capacity: { ...capacity, drop_at_well_ft: three(capacity.drop_at_well_ft), gpm_each: capacity.gpm_each && tidy(capacity.gpm_each), max_gpm: tidy(capacity.max_gpm), formula_max_gpm: tidy(capacity.formula_max_gpm), usual_max_gpm: tidy(capacity.usual_max_gpm), field: layout && { wells: layout.count, spacing_ft: layout.spacing_ft, shape: layout.shape, length_mi: +(layout.length_ft / 5280).toFixed(2), bearing_deg: Math.round(layout.bearing_deg), positions_ft: layout.wells.map((w) => [+w.x.toFixed(1), +w.y.toFixed(1)]) } }, hypothetical: capacity.verdict === "no", suggest };
  if (!possible) {
    const dry = capacity.water_in_hole_ft <= 0, why = dry ? capacity.sentence : `One well cannot make this amount here, and it would take more than ${MOST_WELLS} wells. No drop is given: one well in this rock makes under 25 gallons a minute, and a field that size would not be drilled.`;
    return refuse(column, suggest ? [why, suggest.text] : [why], { ...known, cautions: cautionList({ adjusted, site, column, group, unit, values, thickness, saline, cell, workbook: null, capacity, place }), notes: noteIds({ column, group, unit, leaky, lines, stream: river, thickness, workbook: null }),
      headline: { answer: dry ? "This well may not reach water." : "One well cannot make this amount here.", range: dry ? capacity.sentence : `It would take more than ${MOST_WELLS} wells, so no drop is given.`, context: suggest?.text ?? "", near: "", at_mi: scenario.check_mi ?? READ_MI, p10: null, p90: null } });
  }

  // 5. The drops: rings, profile and neighbors, 400 draws each. Kept, so a new rate alone skips this step.
  const along = (mi) => ({ x: mi * 5280 * Math.sin(bearing * Math.PI / 180), y: mi * 5280 * Math.cos(bearing * Math.PI / 180) });
  const key = JSON.stringify([unit, days, values.area, values.S, values.leakance, lines, others, scenario.radius_mi, layout?.count ?? 1]);
  let kept = lastRun.get(site);
  if (kept?.key !== key) {
    const draws = makeDraws({ T: values.area, S: values.S, leakance: values.leakance }), placed = placedNow, points = [...RING_MI, ...PROFILE_MI].map(along).concat(placed);
    kept = { key, draws, points, run: runDraws({ points, lines, draws, days, others, layout }) };
    placed.forEach((spot, i) => { if (spot.side !== "same") kept.run.sides[RING_MI.length + PROFILE_MI.length + i] = spot.side; }); lastRun.set(site, kept);
  }
  const { run, draws, points } = kept, first = RING_MI.length + PROFILE_MI.length, ranges = points.map((_, i) => rangeAt(run, i, gpm, real));
  const rings = RING_MI.map((mi, i) => ({ mi, ...three(ranges[i]) })), curve = ranges.slice(RING_MI.length, first), default_check_mi = READ_MI;
  const profile = { mi: PROFILE_MI, p10: curve.map((r) => tidy(r.p10)), p50: curve.map((r) => tidy(r.p50)), p90: curve.map((r) => tidy(r.p90)), bearing_deg: bearing,
    note: lines.length ? "Read along the valley, because the river and the walls make the drop differ by direction." : layout ? "Read east of the first well. Close to a group of wells the drop differs by direction." : "The same in every direction." };
  const place1 = new Map(reached.map((w) => [w.id, w.at]));
  const neighbors = inside.map((w) => {
    const at = place1.get(w.id), side = at === undefined ? null : run.sides[first + at], hit = side === "same", drop = hit ? three(ranges[first + at]) : null, room = w.depth_ft !== null && w.water_ft !== null && w.depth_ft > w.water_ft ? Math.round(w.depth_ft - w.water_ft) : null;
    const turn = Math.atan2((w.lon - point.lon) * Math.cos(point.lat * Math.PI / 180), w.lat - point.lat) * 180 / Math.PI;
    return { id: w.id, name: ["public_supply", "observation"].includes(w.kind) ? w.name : null, lat: w.lat, lon: w.lon, kind: w.kind, depth_ft: w.depth_ft, water_ft: w.water_ft, casing_ft: w.casing_ft, yield_gpm: w.yield_gpm, year: w.year, source: w.source, room_ft: room,
      unit: w.unit, same_aquifer: at !== undefined, side: hit || side === null ? null : side, rough_location: w.rough_location, dist_mi: +w.dist_mi.toFixed(3), bearing: COMPASS[Math.round(((turn + 360) % 360) / 45) % 8], bearing_deg: Math.round((turn + 360) % 360),
      drop, share_pct: drop && room ? +(100 * drop.p50 / room).toFixed(1) : null, chance_over_limit: hit ? +chanceOver(run, first + at, gpm, real, scenario.limit_ft).toFixed(3) : null, why_not: hit ? null : whyNot(w, group, side, column), likely_less: hit && group === "OZ" && w.depth_ft !== null && (w.depth_ft < scenario.depth_ft / 2 || UNIT_ORDER.indexOf(w.unit) < UNIT_ORDER.indexOf(unit)) };
  });
  const counts = { total: neighbors.length, same_aquifer: neighbors.filter((n) => n.same_aquifer).length, reached: neighbors.filter((n) => n.drop).length, over_limit_p50: neighbors.filter((n) => n.drop && n.drop.p50 > scenario.limit_ft).length,
    over_limit_p90: neighbors.filter((n) => n.drop && n.drop.p90 > scenario.limit_ft).length, by_kind: {} };
  for (const n of neighbors) counts.by_kind[n.kind] = (counts.by_kind[n.kind] ?? 0) + 1;

  // 6. The largest rate that keeps neighbors under the user's number.
  const skip = (w) => (w.rough_location && w.dist_mi < ROUGH_NEAR_MI) || w.dist_mi < SAME_SPOT_MI, left = reached.filter((w) => run.sides[first + w.at] === "same" && skip(w));
  const counted = (w) => run.sides[first + w.at] === "same" && !skip(w), rateWith = (count) => {
    // The same wells as the answer: its own rows are read. Any other number of wells: only the neighbors are worked out again.
    const same = count === (layout?.count ?? 1), use = same ? run : (kept.layouts ??= {})[count] ??= runDraws({ points: points.slice(first), lines, draws, days, others, layout: count > 1 ? layoutOf(count, prepared.plan) : null });
    return largestRate({ run: use, first: same ? first : 0, wells: reached, counted, limit: scenario.limit_ft, real, cap });
  };
  const { most, tooMany } = settleRate(rateWith, (rate) => wellsFor(prepared, rate)), solve = solveBlock(scenario, most, left, capacity, counts, tooMany);

  // 7. Stream water, time, comparisons, what matters most.
  const middle = { T: values.area.p50, S: values.S.p50, leakance: values.leakance?.p50 ?? 0 }, stream = river ? streamBlock(river, lines, middle, days, scenario.rate_gpd) : null;
  const alone = others.length === 0, filmId = alone ? "alone" : gpm, filmWells = alone ? ownWells(layout, 1) : [...ownWells(layout, gpm), ...others];
  if (kept.filmId !== filmId) { kept.filmId = filmId; kept.film = makeFilm({ wells: filmWells, points, lines, draws, days, minRadiusFt: nearestRead(layout) }); }
  const film = { film: kept.film, middle, times: alone ? gpm : 1, real, inside: capacity.drop_at_well_ft?.p50 ?? 0, ids: neighbors.filter((n) => n.drop).map((n) => [n.id, first + place1.get(n.id)]) };
  const filmNow = { film: kept.film, points: kept.points };
  const againP50 = (id, change) => {
    kept.again ??= {};
    if (!kept.again[id]) {
      const set = { T: values.area, S: values.S, leakance: values.leakance, lines, others, ...change }, d = change.T || change.S || "leakance" in change ? makeDraws({ T: set.T, S: set.S, leakance: set.leakance }) : draws;
      kept.again[id] = runDraws({ points: [change.at ?? along(COMPARE_MI)], lines: set.lines, draws: d, days, others: set.others, layout });
    }
    return tidy(rangeAt(kept.again[id], 0, gpm, change.real ?? real).p50);
  };
  const read_mi = scenario.check_mi ?? default_check_mi, ring = RING_MI.indexOf(read_mi);
  if (ring < 0) { kept.again ??= {}; kept.again["read" + read_mi] ??= runDraws({ points: [along(read_mi)], lines, draws, days, others, layout }); }
  const check = ring >= 0 ? ranges[ring] : rangeAt(kept.again["read" + read_mi], 0, gpm, real), states = river ? riverStates(kept, { lines, draws, days, others, layout }, gpm, real, ring >= 0 ? read_mi : READ_MI) : null;
  const compare = [{ id: "answer", label: "This answer", at_mi: COMPARE_MI, p50: rings.find((r) => r.mi === COMPARE_MI).p50 }], fixed = (v) => ({ p10: v, p50: v, p90: v });
  if (river) compare.push({ id: "no_river", label: "Without the river", at_mi: COMPARE_MI, p50: againP50("no_river", { lines: lines.filter((l) => l.kind !== "river") }) });
  if (lines.some((l) => l.kind === "wall")) compare.push({ id: "no_walls", label: "Without the walls", at_mi: COMPARE_MI, p50: againP50("no_walls", { lines: lines.filter((l) => l.kind !== "wall") }) });
  if (leaky) compare.push({ id: "no_leakage", label: "Without leakage (upper bound)", at_mi: COMPARE_MI, p50: againP50("no_leakage", { leakance: null }) });
  if (method.code === "B2") compare.push({ id: "low_storage", label: "Low storage: the quick, deep response", at_mi: COMPARE_MI, p50: againP50("low_storage", { S: fixed(values.S.p10) }) }, { id: "high_storage", label: "High storage: long-term draining", at_mi: COMPARE_MI, p50: againP50("high_storage", { S: fixed(values.S.p90) }) });
  if (group === "BVD") {      // the mapped zone is where sand is likely, often wider than the channel itself, so show the narrow case too
    const [a, b] = lines.filter((l) => l.kind === "wall"), half = (l) => ({ ...l, distance_ft: 2640, x: l.x * 2640 / l.distance_ft, y: l.y * 2640 / l.distance_ft });
    if (a) compare.push({ id: "narrow_channel", label: "If the channel is 1 mile wide", at_mi: COMPARE_MI, p50: againP50("narrow", { lines: [half(a), b ? half(b) : half({ ...a, x: -a.x, y: -a.y, toward_deg: (a.toward_deg + 180) % 360 })] }) });
  }
  const second = secondBlock({ values, kept, points, lines, draws, days, others, layout, gpm, real, rings, read_mi, along });
  if (second) compare.push({ id: "second", label: second.label, at_mi: COMPARE_MI, p50: second.drop_1mi });
  const fault = nearFault(site, group);
  if (fault) compare.push({ id: "fault_wall", label: `If ${fault.name}, ${fault.dist_mi < 0.1 ? "under 0.1 mile" : `${fault.dist_mi} mile${fault.dist_mi < 1.05 ? "" : "s"}`} away, holds water back`, at_mi: COMPARE_MI, p50: againP50("fault", { lines: [...lines, fault.line], at: { x: 5280 * Math.sin(fault.line.runs_deg * Math.PI / 180), y: 5280 * Math.cos(fault.line.runs_deg * Math.PI / 180) } }) });
  const row = workbookRow(site, group, method.code);
  let workbook = null;
  if (row?.T && row?.S) {
    const his = { T: fixed(row.T.central), S: fixed(row.S.central), leakance: row.leakance && leaky ? fixed(row.leakance.central) : null, lines: [], others: [], real: (s) => s }, drop = againP50("workbook", his), ours = compare[0].p50;
    workbook = { county: row.county, slot: row.slot, aquifer: row.aquifer, method: row.method, T: row.T, S: row.S, leakance: row.leakance, evidence: row.evidence, basis: row.basis, drop_1mi: drop, ratio: ours > 0.005 ? +(drop / ours).toFixed(2) : null, note: "The county's central values, one pumping well, no river or walls.", label: WORKBOOK_FIRST,
      key: row.key, rating: row.rating, rating_words: row.rating_words, values_version: site.workbook.values_version,
      text: `The DNR county workbook's central values give ${feetText(drop)} feet at 1 mile; this answer gives ${feetText(ours)} feet.` };
    compare.push({ id: "workbook", label: "The DNR county workbook's values", at_mi: COMPARE_MI, p50: drop });
  }
  const swings = spans({ wells: [...ownWells(layout, gpm), ...others], minRadiusFt: nearestRead(layout), point: along(READ_MI), day: days, lines, values, middle, river, real, best: ranges[RING_MI.indexOf(READ_MI)].full50 });
  const mgs_method = countyBlock({ kept, site, group, method, values, leaky, lines, layout, others, days, read_mi, along, reached, neighbors, gpm, real, check, placedKey });
  const closest = closestBlock(neighbors, counts, left, scenario.limit_ft);

  // 8. Words: headline, guardrails, cautions, notes.
  const checks = checkList({ adjusted, capacity, thickness, cap, rings, lines, run, bounds, leaky, column, group, level, open, left, saline }), cautions = cautionList({ adjusted, site, column, group, unit, values, thickness, saline, cell, workbook, capacity, place, states, fault, faultDrop: compare.find((c) => c.id === "fault_wall")?.p50, mileDrop: compare[0].p50 });
  const result = { ok: true, problems: [], meta: metaOf(site), place, column, section: null, ...known,
    method: { ...known.method, river_states: states }, rings, profile, neighbors, counts, solve, stream, workbook, compare, checks, cautions, default_check_mi, second_answer: second, closest, peak: null, fault: fault && { name: fault.name, dist_mi: fault.dist_mi, drop_1mi: faultDropOf(compare) }, range_driver: driverOf(swings, values.evidence.typed), headline: headline({ days, read_mi, check, near: rings[0], capacity, counts, radius_mi: scenario.radius_mi, lines, second, fixedNote: values.every_value_typed ? (river ? "The values are all yours, so the only range left is the state of the riverbed." : values.range_note) : null }),
    notes: noteIds({ column, group, unit, leaky, lines, stream, thickness, workbook }), sensitivity: swings, mgs_method };
  // Three parts that few screens read are built the first time they are read, not on every result: the time chart (about
  // half the work of a new number of days), the drop after the pump stops, and the rock section. Each keeps the film this
  // answer was made with, so a part read late is still this answer's own.
  const filmHere = { film: kept.film, filmId: kept.filmId, peaks: (kept.peaks ??= {}) };
  whenRead(result, "time", () => timeBlock(filmNow, film, days));
  whenRead(result, "peak", () => peakBlock(filmHere, film, along(read_mi), read_mi, days, check));
  whenRead(result, "section", () => sectionAt(site, 90, { bedrock_ft: scenario.bedrock_ft }));
  behind.set(result, film);
  return result;
}

/** The parts of a result that are worked out when they are first read. A copy of a result (between a worker and the page) cannot hold them. */
const WHEN_READ = ["time", "peak", "section"];
/** A result as plain values, ready to be copied. Nothing is worked out for it: the parts above are null. */
export function toCopy(result) {
  return Object.fromEntries(Object.entries(Object.getOwnPropertyDescriptors(result)).map(([name, part]) => [name, "value" in part ? part.value : null]));
}
const filmDay = new WeakMap();              // copied result -> { day, drops }: dropsOnDay for the one day that came with it
/**
 * A copied result, whole again at its place: a part that was not copied is worked out here the first time it is read.
 * film = { day, drops }: what dropsOnDay gave for the day on the screen, when it was worked out with the result.
 */
export function fromCopy(copy, site, film = null) {
  if (film) filmDay.set(copy, film);
  if (copy.ok) for (const name of WHEN_READ) if (copy[name] === null) whenRead(copy, name, () => runAgain(copy, site)[name]);
  return copy;
}
const ranAgain = new WeakMap();             // copied result -> the same answer, worked out here
function runAgain(copy, site) {
  if (!ranAgain.has(copy)) ranAgain.set(copy, assess(copy.scenario, site));
  return ranAgain.get(copy);
}

/** Gives the result a part that is worked out the first time it is read, then kept. */
function whenRead(result, name, make) {
  let made = null;
  Object.defineProperty(result, name, { enumerable: true, configurable: true, get: () => (made ??= make()), set: (value) => { made = value; } });
}

/** The well made ready for its capacity. It does not depend on the rate, so a step of the rate alone reads the last one. */
function wellOnce(site, asked) {
  const key = JSON.stringify(asked);
  if (lastWell.get(site)?.key !== key) lastWell.set(site, { key, well: prepareWell(asked) });
  return lastWell.get(site).well;
}

/**
 * The DNR county workbook's method on this well (result.mgs_method; method.js prepareCounty and countyMethod). The
 * points are the rings, the reading point and the neighbors in the pumped aquifer, the same spots as the main answer.
 * What does not depend on the rate is kept with the main answer's drops, so a new rate alone only rescales it.
 */
function countyBlock({ kept, site, group, method, values, leaky, lines, layout, others, days, read_mi, along, reached, neighbors, gpm, real, check, placedKey }) {
  const id = `at${read_mi}`;
  kept.county ??= {};
  if (!kept.county[id]) {
    const placed = kept.points.slice(RING_MI.length + PROFILE_MI.length), point = new Map(reached.map((w) => [w.id, placed[w.at]]));
    // The distance and day curves of the worst case and the central value, at the same points and days as the main
    // answer's profile and time chart, so a screen can draw the county runs the same way.
    const curves = { profile_mi: PROFILE_MI, profile: PROFILE_MI.map(along), time_mi: TIME_MI, time: TIME_MI.map(along), ...timeDays(days) };
    kept.county[id] = prepareCounty({ site, group, code: method.code, values, leaky, lines, wells: ownWells(layout, 1), minRadiusFt: nearestRead(layout), others, days,
      rings: RING_MI.map(along), check: along(read_mi), neighbors: neighbors.filter((n) => n.drop).map((n) => ({ ...n, point: point.get(n.id) })), key: `${placedKey}|${read_mi}`, curves });
  }
  return countyMethod(kept.county[id], { gpm, real, rings_mi: RING_MI, read_mi, check, site, values, engine_version: ENGINE_VERSION });
}

/** Where well tests and the USGS model disagree about the rock, the same pumping worked out with the model's rock. */
function secondBlock({ values, kept, lines, days, others, layout, gpm, real, rings, read_mi, along }) {
  if (!values.second_T) return null;
  kept.second ??= {}; const id = `s${read_mi}`;
  if (!kept.second[id]) { const draws = makeDraws({ T: values.second_T, S: values.S, leakance: values.leakance }); kept.second[id] = runDraws({ points: [...RING_MI, read_mi].map(along), lines, draws, days, others, layout }); }
  const run = kept.second[id], rows = RING_MI.map((mi, i) => ({ mi, ...three(rangeAt(run, i, gpm, real)) })), here = three(rangeAt(run, RING_MI.length, gpm, real)), mile = RING_MI.indexOf(COMPARE_MI);
  return { label: "With the USGS model's rock values", source: values.second_T.source === 2 ? "USGS Professional Paper 1305" : "USGS Ozark model", why: `Two sources disagree about how easily water moves here: tested wells give ${whole(values.area.p50)} square feet a day, the USGS model ${whole(values.second_T.p50)}. Neither is known to be right at this spot.`, T: threeValues(values.second_T), rings: rows, at_mi: read_mi, here, drop_1mi: rows[mile].p50,
    text: `Two sources disagree here. Well tests give ${feetText(rings[mile].p50)} feet at 1 mile; the USGS model's rock values give ${feetText(rows[mile].p50)}.` };
}

/**
 * What moves the answer most, at 1 mile: the lowest and highest drop found while one input goes through its whole range and the others stay at their
 * middles. The drop can peak between the two ends, so 13 values are tried. Every bar is tied to the best answer, which is therefore always inside it.
 */
function spans({ wells, minRadiusFt, point, day, lines, values, middle, river, real, best }) {
  const drop = (aquifer, extra) => dropAt({ wells, minRadiusFt, point, day, aquifer: { ...middle, ...aquifer }, boundaries: linesWithBed(lines, extra) }), base = drop({}, MIDDLE_BED.extra_ft), tie = base > 0 && best > 0 ? best / base : 1;
  const bar = (input, drops) => { const ft = [base, ...drops].map((d) => real(Math.max(0, d * tie))); return { input, low_ft: tidy(Math.min(...ft)), high_ft: tidy(Math.max(...ft)), best_ft: tidy(real(Math.max(0, base * tie))) }; };
  const through = (r) => Array.from({ length: 13 }, (_, i) => r.p10 * (r.p90 / r.p10) ** (i / 12)), list = [];
  for (const [input, range] of [["T", values.area], ["S", values.S], ["leakance", values.leakance]]) if (range) list.push(bar(input, through(range).map((v) => drop({ [input]: v }, MIDDLE_BED.extra_ft))));
  if (river) { const last = RIVERBED[RIVERBED.length - 1].extra_ft; list.push(bar("riverbed", Array.from({ length: 13 }, (_, i) => drop({}, last * i / 12)))); }
  return list.sort((a, b) => (b.high_ft - b.low_ft) - (a.high_ft - a.low_ft));
}

const faultDropOf = (compare) => compare.find((c) => c.id === "fault_wall")?.p50 ?? null;

const DRIVERS = { T: ["how easily water moves", "It changes from well to well."], S: ["storage", "It was not measured here."], leakance: ["leakage through the shale", "It comes from a regional model."], riverbed: ["the state of the riverbed", "It was not measured here."] };

/** Which unknown sets most of the range, in one line. null when nothing moves the answer. */
function driverOf(swings, typed) {
  const top = swings[0]; if (!top || top.high_ft - top.low_ft < 0.01) return null;
  const [name, why] = DRIVERS[top.input]; return { input: top.input, text: `Most of the range comes from ${name}. ${typed.includes(top.input) ? "This is your value, with a small range." : why}` };
}

const KINDS = { domestic: "home well", high_yield: "high-yield well", public_supply: "public well", observation: "observation well", multi_family: "shared home well", other: "well" };

/** The neighbor with the largest drop, and how many drop more than the reader's number. Wells at this very spot, or roughly placed close by, are not used. */
function closestBlock(neighbors, counts, left, limit_ft) {
  const skip = new Set(left.map((w) => w.id)), top = neighbors.filter((n) => n.drop && !skip.has(n.id)).sort((a, b) => b.drop.p50 - a.drop.p50 || a.dist_mi - b.dist_mi)[0];
  if (!top) return null;
  const kind = KINDS[top.kind] ?? "well", what = top.name ?? `a ${kind}`, far = top.dist_mi < 0.1 ? "under 0.1 mile" : `${+top.dist_mi.toFixed(1)} mile${top.dist_mi >= 1.05 ? "s" : ""}`, small = top.drop.p50 < 0.01, over = counts.over_limit_p50, number = feetText(limit_ft).replace(/\.0$/, "");
  const drops = small ? `the drop is too small to measure (under 0.01 foot)${top.drop.p90 >= 0.01 ? `, up to ${feetText(top.drop.p90)} ft` : ""}` : `drops ${feetText(top.drop.p50)} ft${top.drop.p10 === top.drop.p90 ? "" : ` (${feetText(top.drop.p10)} to ${feetText(top.drop.p90)})`}`;
  return { id: top.id, name: top.name, kind: top.kind, dist_mi: top.dist_mi, bearing: top.bearing, drop: top.drop, room_ft: top.room_ft, share_pct: top.share_pct, rough_location: top.rough_location, over, reached: counts.reached, total: counts.total, limit_ft, left_out: left.length,
    text: `Hardest-hit well on record: ${what}, ${far} away, ${drops}. ${counts.reached === 1 ? "It is the only well on record in the same aquifer." : `${over === 0 ? "None" : whole(over)} of ${whole(counts.reached)} wells in the same aquifer drop${over < 2 ? "s" : ""} more than ${number} ft.`}` };
}

const AFTER = [0.05, 0.15, 0.3, 0.5, 0.75, 1];      // days looked at after the pump stops, as shares of the pumping time; two more are tried beside the best one

/** The largest middle drop at the reading distance, up to twice the pumping time. Far from the well it can come after the pump stops. */
function peakBlock(kept, { times, real }, point, at_mi, days, check) {
  const id = `${kept.filmId}/${at_mi}`;
  if (!kept.peaks[id]) {
    const one = makeFilm({ ...kept.film, points: [point] }), tried = new Map(); one.wells = kept.film.wells;
    const at = (after) => { const day = Math.round(days + after); if (!tried.has(day)) tried.set(day, middleOnDay(one, day)[0]); return tried.get(day); }, end = at(0);
    if (at(Math.max(1, AFTER[0] * days)) > 0.9 * end) {              // close to the well the water rises at once, so there is nothing to look for
      for (const share of AFTER) at(share * days);
      const list = [...tried].sort((p, q) => p[0] - q[0]), k = list.reduce((most, row, i) => (row[1] > list[most][1] ? i : most), 0);
      for (const beside of [k - 1, k + 1]) if (list[beside]) at((list[k][0] + list[beside][0]) / 2 - days);
    }
    const [day, full] = [...tried].reduce((most, row) => (row[1] > most[1] ? row : most)), best = { day, full };
    kept.peaks[id] = { ...best, still_growing: best.day >= 2 * days };
  }
  const { day, full, still_growing } = kept.peaks[id], p50 = day === days ? check.p50 : real(full * times), later = day > days && p50 > 1.05 * check.p50 && p50 >= 0.01;
  return { day, p50: tidy(p50), at_mi, after_shutoff: later, still_growing: later && still_growing, text: later ? `It keeps falling after the pump stops, to ${feetText(p50)} ft on day ${whole(day)}${still_growing ? ", the last day shown" : ""}.` : null };
}

/** Feet of the aquifer group open to the hole, and its whole thickness. */
const openFeet = (column, group, from, _bottom, depth) => column.filter((l) => GROUPS[group].units.includes(l.code)).reduce((sum, l) => sum + Math.max(0, Math.min(l.bot_ft, depth) - Math.max(l.top_ft, from)), 0);
const groupFeet = (column, group) => column.filter((l) => GROUPS[group].units.includes(l.code)).reduce((sum, l) => sum + l.bot_ft - l.top_ft, 0);

/**
 * The largest rate and the number of wells it takes depend on each other: more pumping needs more wells, and spread-out wells hurt one neighbor less.
 * rateWith(n) = the rate that brings the first neighbor to the reader's number with n wells. ceiling(n) = the most n wells can make. The answer is the fewest wells whose rate they can make.
 */
function settleRate(rateWith, wellsAt) {
  const ceiling = (n) => { if (wellsAt(1e7) <= n) return Infinity; let low = 0, high = 1e7; for (let i = 0; i < 40; i++) { const mid = (low + high) / 2; if (wellsAt(mid) <= n) low = mid; else high = mid; } return low; };
  const tried = new Map(), at = (n) => { if (!tried.has(n)) tried.set(n, { ...rateWith(n), top: ceiling(n) }); return tried.get(n); }, fits = (n) => at(n).gpm === null || at(n).gpm <= at(n).top;
  if (at(1).gpm === null) return { most: at(1), tooMany: false };
  if (fits(1)) return { most: { ...at(1), wells: 1 }, tooMany: false };
  if (!fits(MOST_WELLS)) return { most: at(MOST_WELLS), tooMany: true };
  let low = 1, high = MOST_WELLS; while (high - low > 1) { const mid = (low + high) >> 1; if (fits(mid)) high = mid; else low = mid; }
  // When the rate for `high` wells is one that fewer wells could also make, the answer sits at the most those fewer wells can make.
  return at(high).gpm > at(low).top ? { most: { ...at(high), wells: high }, tooMany: false } : { most: { ...at(low), gpm: at(low).top * 0.999, wells: low, atWellLimit: true }, tooMany: false };
}

/** The answer to "how much could be pumped before a neighbor passes my number?" beyond = that rate would take more wells than the tool allows. */
function solveBlock(scenario, most, left, capacity, counts, beyond) {
  const number = feetText(scenario.limit_ft).replace(/\.0$/, ""), max = most.gpm === null || beyond ? null : Math.floor(most.gpm * 1440), skipped = left.length ? ` ${left.length} well${left.length === 1 ? "" : "s"} with a rough location or at this very spot ${left.length === 1 ? "is" : "are"} not counted.` : "";
  const shown = max === null ? null : max >= 1000 ? +max.toPrecision(3) > max ? Math.floor(max / 10 ** (String(max).length - 3)) * 10 ** (String(max).length - 3) : +max.toPrecision(3) : max;
  const sentence = counts.reached === 0 ? "No neighboring well on record is reached in the same aquifer, so there is no drop to compare with your number."
    : max === null ? `Even ${MOST_WELLS} wells here could not pump enough to make a counted neighbor drop more than ${number} feet.${skipped}`
    : most.already ? `The other pumping wells alone make a neighbor drop more than ${number} feet.${skipped}`
    : `About ${whole(shown)} gallons a day is the largest amount that keeps each counted neighbor's drop at or under ${number} feet (your number), by the best estimate${(most.wells ?? 1) > 1 ? `, from about ${most.wells} wells` : ""}.${max / 1440 > capacity.max_gpm ? ` One well here can make about ${whole(+(capacity.max_gpm * 1440).toPrecision(2))}.` : ""}${skipped}`;
  return { limit_ft: scenario.limit_ft, max_rate_gpd: max, wells: max === null ? null : most.wells ?? 1, at_well_limit: Boolean(max !== null && most.atWellLimit), controlling_id: max === null ? null : most.id, left_out: left.map((w) => w.id), sentence };
}

/** Water taken from the stream instead of from storage: the middle state of the bed, and the open and silted ends. */
function streamBlock(river, lines, { T, S }, days, rate_gpd) {
  // The wall that matters is the one behind the well, on the far side from the river.
  const behindWell = lines.filter((l) => l.kind === "wall" && Math.abs(((l.toward_deg - river.toward_deg + 540) % 360) - 180) > 170 && Math.abs((l.runs_deg - river.runs_deg) % 180) < 1)[0];
  const at = (extra) => ({ T, S, distance_ft: river.distance_ft + extra, days, wall_ft: behindWell ? river.distance_ft + extra + behindWell.distance_ft : null }), percent = (v) => Math.round(v * 100);
  const [open, middle, silted] = RIVERBED.map((bed) => streamShare(at(bed.extra_ft))), volume = streamVolumeShare(at(MIDDLE_BED.extra_ft)), cfs = rate_gpd / 1440 * 0.002228 * middle;
  return { name: river.name, share_pct: percent(middle), share_low_pct: percent(silted), share_high_pct: percent(open), volume_share_pct: percent(volume), rate_gpd: Math.round(rate_gpd * middle), days, distance_ft: river.distance_ft, august_flow_cfs: river.aug_cfs, share_of_august_flow_pct: river.aug_cfs > 0 ? +(100 * cfs / river.aug_cfs).toPrecision(2) : null };
}

/** The days the time chart reads: during pumping, ending on the last day, and after the pump stops (days after it). */
const timeDays = (days) => ({ during: [...new Set([...DAY_STEPS.filter((d) => d < days), days])], after: AFTER_STEPS.filter((d) => d <= Math.max(days, 30)) });

const charts = new WeakMap();                // film -> its time chart rows, kept while only the rate changes

/**
 * Drop through time at three distances, during pumping and after it stops. The rows are kept with the film they were
 * made from (a new film comes with a new number of days or other wells), so a result read later still gets its own.
 */
function timeBlock({ film, points }, { times, real }, days) {
  const { during, after } = timeDays(days);
  if (!charts.has(film)) {
    // One small table per distance: far fewer table points than one table covering all three.
    const parts = TIME_MI.map((mi) => { const c = makeFilm({ ...film, points: [points[RING_MI.indexOf(mi)]] }); c.days = Math.max(days, 15); c.wells = film.wells; return c; }), rowOn = (d) => parts.map((c) => middleOnDay(c, d)[0]);
    charts.set(film, { during: during.map(rowOn), after: after.map((d) => rowOn(days + d)) });
  }
  const chart = charts.get(film), lines = (rows) => TIME_MI.map((mi, i) => ({ mi, p50: rows.map((r) => tidy(real(r[i] * times))) }));
  return { days: during, series: lines(chart.during), recovery: { days: after, series: lines(chart.after) }, note: "The middle estimate through time." };
}

/**
 * Drops on one day for the time film, middle estimate. day 0 to `days` is pumping; later days, up to twice `days`, are recovery.
 * On the day pumping stops these equal the p50 values of the result.
 */
export function dropsOnDay(result, site, day) {
  if (!result.ok) return { neighbors: [], profile: { mi: [], p50: [] }, rings: [], inside_well_ft: null };
  if (filmDay.get(result)?.day === day) return filmDay.get(result).drops;
  if (!behind.has(result)) behind.set(result, behind.get(runAgain(result, site)));
  const { film, middle, times, real, inside, ids } = behind.get(result), drops = frame(film, day).map((v) => real(v * times)), n = RING_MI.length;
  return { neighbors: ids.map(([id, i]) => ({ id, p50: drops[i] })), profile: { mi: PROFILE_MI, p50: Array.from(drops.subarray(n, n + PROFILE_MI.length)) }, rings: RING_MI.map((mi, i) => ({ mi, p50: drops[i] })),
    inside_well_ft: Math.min(inside * wellShare(film, middle, day), Math.max(inside, 0)) };
}

/** A distance in words. */
const milesText = (mi) => ({ 0.25: "a quarter mile", 0.5: "half a mile", 1: "1 mile" }[mi] ?? `${mi} miles`);

/** Short sentences: the answer, its range, what is around, and the drop close in (for valleys, where little reaches 5 miles). */
function headline({ days, read_mi, check, near, capacity, counts, radius_mi, lines, second, fixedNote }) {
  const where = `${milesText(read_mi)} away${lines.length ? " along the valley" : ""}`, when = `after ${whole(days)} day${days === 1 ? "" : "s"}`, many = capacity.verdict === "no", tiny = check.p50 < 0.01;
  const drop = tiny ? `he drop ${where} ${when} is too small to measure (under 0.01 foot).` : `ater levels drop ${feetText(check.p50)} feet ${where} ${when}.`;
  const answer = many ? `One well cannot make this amount here. With ${capacity.more_wells_than_shown ? `${capacity.wells_needed} wells sharing it` : `the ${capacity.wells_needed} wells it would take`}, ${tiny ? "t" : "w"}${drop}` : `${tiny ? "T" : "W"}${drop}`;
  const bare = fixedNote && !lines.some((l) => l.kind === "river"), range = bare ? fixedNote : check.p90 < 0.01 ? "The high end of the range is too small to measure as well (under 0.01 foot)." : `The likely range is ${feetText(check.p10)} to ${feetText(check.p90)} feet.${fixedNote ? ` ${fixedNote}` : ""}`;
  const low = tidy(second ? Math.min(check.p10, second.here.p10) : check.p10), high = tidy(second ? Math.max(check.p90, second.here.p90) : check.p90), wide = second ? `Counting both, the likely range is ${feetText(low)} to ${feetText(high)} feet.` : range;
  const { total, same_aquifer: same, reached } = counts, within = `on record within ${radius_mi} miles`, cut = same - reached, drawing = `${whole(same)} of ${whole(total)} well${total === 1 ? "" : "s"} ${within} draw${same === 1 ? "s" : ""} from the same aquifer`;
  const wells = total === 0 ? `No wells are ${within}.` : same === 0 ? (total === 1 ? `The one well ${within} does not draw from this aquifer.` : `None of the ${whole(total)} wells ${within} draws from this aquifer.`)
    : cut ? `${drawing}; the river or the edge of the aquifer cuts off ${cut === same ? (same === 1 ? "it" : "all of them") : whole(cut)}.` : `${drawing}.`;
  const close = near.p90 < 0.01 ? "At a quarter mile the drop is too small to measure (under 0.01 foot)." : near.p50 < 0.01 ? `At a quarter mile the drop is likely too small to measure, and at most about ${feetText(near.p90)} feet.` : `At a quarter mile the drop is ${feetText(near.p50)} feet${bare ? "" : ` (${feetText(near.p10)} to ${feetText(near.p90)})`}.`;
  return { answer, second: second && (read_mi === COMPARE_MI ? second.text : `Two sources disagree here. Well tests give ${feetText(check.p50)} feet ${milesText(read_mi)} away; the USGS model's rock values give ${feetText(second.here.p50)}.`), range: wide, context: wells, near: close, at_mi: read_mi, p10: low, p90: high };
}

/** Guardrails that ran, each with what it found. ok = false means the reader should look. */
function checkList({ adjusted, capacity, thickness, cap, rings, lines, run, bounds, level, open, left, saline }) {
  const list = [], add = (id, ok, text) => list.push({ id, ok, text });
  const capped = adjusted.some((c) => c.field === "days"); add("year_cap", !capped, capped ? "Pumping was cut to one year, the longest this tool covers." : "Pumping time is within one year.");
  add("capacity", capacity.verdict !== "no", capacity.sentence);
  if (capacity.below_top_of_aquifer && capacity.verdict !== "no") add("below_top", false, "The water level inside the well falls below the top of the aquifer, so the rock beside the well starts to drain.");
  const near = rings[0], dry = near.p90 >= cap * 0.999;
  if (thickness !== null) {
    const share = near.p50 / thickness;
    add("thinning", !dry, dry ? `At a quarter mile the high end of the range would drain all ${whole(thickness)} feet of wet ground. Drops are held at that thickness.` : `The aquifer thins as it drains, so each drop is corrected for its ${whole(thickness)} feet of wet thickness.${share > 0.1 ? ` At a quarter mile the best estimate uses ${Math.round(100 * share)} percent of it.` : ""}`);
  } else add("bottom", !dry, dry ? `At a quarter mile the high end of the range reaches the bottom of the aquifer. Drops are held at ${whole(cap)} feet, all the water there is.` : "The drop stays above the bottom of the aquifer at every distance checked.");
  list.push(...bounds.notes);
  for (const text of run.notes) add("lines", true, text);
  if (lines.some((l) => l.typical_miss_ft > l.distance_ft / 2)) add("wall_fit", false, "The valley wall winds here. A straight line stands in for it, so the drop near the wall is rough.");
  if (level.basis === "assumed") add("static", false, level.note);
  if (level.dry) add("dry_well", false, `Nearby wells in this aquifer find water at about ${whole(level.ft)} feet, below the bottom of this well or its aquifer. It may be dry here.`);
  if (left.length) add("rough_neighbors", false, `${left.length} well${left.length === 1 ? "" : "s"} within a quarter mile ${left.length === 1 ? "has" : "have"} a rough location or sit${left.length === 1 ? "s" : ""} at this very spot, so ${left.length === 1 ? "it is" : "they are"} left out of the largest-rate answer.`);
  if (!open.known) add("casing", true, open.note);
  if (open.map_note) add("map_miss", true, open.map_note);
  if (capacity.more_wells_than_shown) add("many_wells", false, `It would take more than ${MOST_WELLS} wells. The drop shown is for ${MOST_WELLS} sharing the whole amount.`);
  return list;
}

/** Short warnings that apply at this place only. */
function cautionList({ adjusted, site, group, unit, values, thickness, saline, cell, capacity, place, workbook, states, fault, faultDrop, mileDrop }) {
  const list = [], add = (id, text) => list.push({ id, text }), { row, col } = cell, { karst } = site, deep = ["OZ", "STF"].includes(group);
  if (saline === 1 && deep) add("saline", "DNR's map puts the deep water here on the salty side of its line (over 1,000 milligrams of dissolved solids per liter).");
  if (["OZ", "MIS", "STF"].includes(group) && (karst.sinkholes || karst.springs || karst.losing_stream_mi !== null)) {
    const parts = [karst.sinkholes && `${karst.sinkholes} sinkhole${karst.sinkholes === 1 ? "" : "s"}`, karst.springs && `${karst.springs} spring${karst.springs === 1 ? "" : "s"}`, karst.losing_stream_mi !== null && "a losing stream"].filter(Boolean);
    add("karst", `Karst: ${parts.length > 1 ? parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1] : parts[0]} within 2 miles. Openings in the rock can carry a drop farther in one direction.`);
  }
  if (fault) add("fault", `${fault.name[0].toUpperCase()}${fault.name.slice(1)} is mapped ${fault.dist_mi < 0.1 ? "under 0.1 mile" : `${fault.dist_mi} mile${fault.dist_mi < 1.05 ? "" : "s"}`} away. ${feetText(faultDrop) === feetText(mileDrop) ? "If it holds water back, the drop 1 mile along it hardly changes." : `If it holds water back, the drop 1 mile along it is about ${feetText(faultDrop)} feet instead of ${feetText(mileDrop)}.`}`);
  if (values.drained && group === "OZ") add("drained", "The usual water level here is below the top of the aquifer, so the rock has started to drain. Storage for an open aquifer is used.");
  if (group === "MIS") add("direction", "In limestone the drop follows cracks and openings, so one direction can see many times the drop of the other.");
  if (states) { const low = states[0].p50, high = states[states.length - 1].p50, mi = states[0].at_mi; if (high >= 0.1 && high >= 2 * low) add("riverbed", `The riverbed decides much of this answer: ${feetText(low)} feet ${milesText(mi)} away if it is open, ${feetText(high)} if it is silted.`); }
  if (adjusted.some((c) => c.field === "days")) add("one_year", "This tool covers one year at most. Longer pumping needs a model.");
  if (thickness !== null && thickness < 25) add("thin", `Only about ${whole(thickness)} feet of wet ground is mapped in this aquifer here.`);
  if (group === "ALV" && unit === "ALV") { const share = site.grid.at("sandshare_ALV", row, col); if (share !== null && share < 0.5) add("sand_not_sure", `${share === 0 ? "None" : `About ${Math.round(share * 100)} in 100`} of the nearby valley logs found 5 feet or more of water-bearing sand. Only a test hole shows what is under this spot.`); }
  if (group === "BVD") { const chance = site.grid.at("chance_BVD", row, col); if (chance !== null) add("buried_chance", `About ${Math.round(chance * 100)} in 100 deep holes here find 10 feet or more of sand. Only a test hole shows what is under this spot.`); }
  if (values.evidence.rating >= 4 || (values.evidence.rating === 3 && !(group === "OZ" && site.grid.at("two_OZ", row, col) === 1))) add("few_tests", `Few tests: ${values.evidence.why}`);
  if (place.state_line_mi <= 5) add("state_line", `The ${place.nearest_state} line is ${place.state_line_mi < 0.1 ? "under 0.1 mile" : `${place.state_line_mi.toFixed(1)} miles`} away.`);
  if (workbook?.ratio && (workbook.ratio >= 2 || workbook.ratio <= 0.5) && Math.max(workbook.drop_1mi, workbook.drop_1mi / workbook.ratio) >= 0.5) add("county_values", workbook.text);
  return list;
}

/** Which explanatory notes go with this answer. */
function noteIds({ column, group, unit, leaky, lines, stream, thickness, workbook }) {
  const ids = ["bedrock-column"], sand = LOOSE_GROUPS.includes(group);
  if (!sand) ids.push("bedrock-values");
  if (unit === "ALV") ids.push("river-sand");
  if (["DRF", "BVD"].includes(group) || column.some((l) => l.code === "DRF")) ids.push("drift");
  if (["SEL", "WLX", "MCN"].includes(unit)) ids.push("bootheel");
  ids.push("range", "wells", "storage", "formulas");
  if (leaky) ids.push("leaky");
  if (group === "OZ") ids.push("usgs-model-test");
  if (lines.length) ids.push("river-edge");
  if (thickness !== null) ids.push("thinning");
  if (stream) ids.push("stream-share");
  if (workbook) ids.push("workbook");
  return ids;
}

