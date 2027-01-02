// What if it pumps for years? The same well, aquifer values, river, walls and 400 draws as the main answer, followed for up to 30 years, all year or part of each year.
//
// How it works. The start of a pumping season is a step up in pumping, and its end is a step down. The drop on any day is the sum of all the steps so far (superposition).
// A step that is n days old counts exactly what the main tool gives for n days of pumping, with the storage the main tool uses for n days. So one year here is the main tool's one year.
// A year is 365 days; leap days are left out. Units: feet, days, gallons a minute.
import { boundariesFor, groupOf, LOOSE_GROUPS } from "./method.js";
import { RiverName, withCommas } from "./names.js";
import { valuesFor } from "./values.js";
import { openHole, restingLevel, UNCONFINED_SAND } from "./pumpedwell.js";
import { prepareWell, capacityOf, layoutOf, listedNearby, ringBearing } from "./capacity.js";
import { placeNeighbors } from "./wellunits.js";
import { feetFrom } from "./site.js";
import { makeDraws, percentile } from "./ensemble.js";
import { makeMixedField, mixedDrops, MIDDLE_BED } from "./riverbed.js";
import { thinnedDrop } from "./thinning.js";
import { streamVolumeShare } from "./stream.js";

export const YEAR = 365, MOST_YEARS = 30, FAR_MI = 5;
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31], DRAWS = 400;
const LONG_TIME = 200 * YEAR;                              // stands for "in the end" where leakage or a river stops the drop
const BREAKS = [3, 10, 30, 180, YEAR, MOST_YEARS * YEAR];   // storage changes its rule on days 10, 30 and 180, so no reading crosses them
const DENSE = 1 / 8;                                       // days worked out in full are this far apart in ln(days)
/**
 * How strongly streams and springs feed the Ozark rock where it lies at the surface, written as a leakance (1/day): the low, middle and high of the values that make this method follow the
 * USGS Ozark model for ten years at STREAM_SITES places there. It is never part of the main line; it gives the second line in that setting.
 */
const STREAM_SITES = 14;
export const STREAM_FED = { p10: 3.5e-6, p50: 1.3e-5, p90: 1.2e-4 };
const ON = [0.03, 0.1, 0.25, 0.5, 0.75, 1], OFF = [0.015, 0.05, 0.12, 0.25, 0.45, 0.7, 1];      // moments drawn in each season, as shares of it

/** Days in a season of whole months. from: 1 = January. Five months from May are 153 days. */
export function seasonDays(from, months) { let days = 0; for (let i = 0; i < months; i++) days += MONTH_DAYS[(from - 1 + i) % 12]; return days; }

/** A plan with every number inside its limits. Left blank, it is all 12 months for 10 years. */
export function tidyPlan({ years, months, from } = {}) {
  const inside = (v, low, high, other) => (v !== null && v !== undefined && Number.isFinite(+v) ? Math.min(high, Math.max(low, Math.round(+v))) : other);
  const plan = { years: inside(years, 1, MOST_YEARS, 10), months: inside(months, 1, 12, 12), from: inside(from, 1, 12, 5) };
  return { ...plan, season: seasonDays(plan.from, plan.months), all_year: plan.months === 12 };
}

// ---- the main answer's building blocks ---------------------------------------------------------------------------

/** Values, lines, wells, neighbors and the bottom of the aquifer, made again from the main answer by the main tool's own functions. */
function partsOf(result, site, season) {
  const s = result.scenario, { column } = result, { group, unit } = result.well, gpm = s.rate_gpd / 1440, open = openHole(site, column, group, s.depth_ft, s.casing_ft);
  const valuesOn = (days) => valuesFor(site, group, column, open, { T: s.T_override, S: s.S_override, leakance: s.leakance_override }, days), values = valuesOn(season), level = restingLevel(site, group, s.depth_ft, open, values.static_map_ft);
  const { lines } = boundariesFor({ group, site, column, needed_gpm: gpm, river: s.river, walls: s.walls }), others = s.others.map((o) => ({ ...feetFrom(site.point, { lat: +o.lat, lon: +o.lon }), gpm: +o.rate_gpd / 1440 }));
  const thickness = UNCONFINED_SAND.includes(unit) ? Math.max(3, open.bottom - Math.max(level.ft, open.top)) : null, cap = thickness ?? Math.max(3, open.bottom - level.ft), real = thickness === null ? (d) => Math.min(d, cap) : (d) => (d <= 0 ? d : thinnedDrop(d, thickness).drop_ft ?? thickness);
  const reached = site.wells.filter((w) => w.dist_mi <= s.radius_mi && groupOf(w.unit) === group), placed = placeNeighbors(site, group, lines, reached), listed = listedNearby(reached.map((w, i) => ({ ...w, side: placed[i].side })), s.depth_ft);
  const prepared = prepareWell({ days: season, group, values, open, depth: s.depth_ft, level: level.ft, boundaries: lines, others, thickness, listed, sandRule: values.sand_rule }), capacity = capacityOf(prepared, gpm), count = capacity.wells_needed, layout = count > 1 ? layoutOf(count, prepared.plan) : null;
  const own = layout ? layout.wells.map((w) => ({ ...w, gpm: 1 / count })) : [{ x: 0, y: 0, gpm: 1 }], bearing = ringBearing(lines) * Math.PI / 180, drawn = new Map();
  // Sand held under clay gives little water in its first days and drains by day 30. Read as a step, that would make the drop shrink while the pump runs, so in sand no step uses storage from before day 30 (or the season's own length).
  const settled = LOOSE_GROUPS.includes(group) ? Math.min(season, 30) : 1;
  /** The 400 draws, with the storage for a step this many days old. rock: "main", "second" (the other source's rock) or "sealed" (no leakage). fed = streams and springs give up water. */
  const drawsOn = (days, rock, fed = false) => {
    const age = Math.max(settled, Math.min(days, 180)), id = age + rock + fed;
    if (!drawn.has(id)) { const v = valuesOn(age); drawn.set(id, makeDraws({ T: rock === "second" ? v.second_T : v.area, S: v.S, leakance: fed ? STREAM_FED : rock === "sealed" ? null : v.leakance })); }
    return drawn.get(id);
  };
  return { s, group, code: result.method.code, gpm, values: valuesOn(YEAR), lines, river: lines.find((l) => l.kind === "river"), others, placed, count, own, along: (mi) => ({ x: mi * 5280 * Math.sin(bearing), y: mi * 5280 * Math.cos(bearing) }), drawsOn, settled, real, cap, nearest: layout ? layout.spacing_ft / 2 : undefined, refused: count === null ? capacity.sentence : null };
}

// ---- one step in pumping -----------------------------------------------------------------------------------------

/**
 * Everything needed to ask for the drops at some points, any number of days after a step. The new pumping is 1 gallon a minute in all; other wells keep their rates.
 * fed = streams and springs hold the drop back after the first year; twin = the same steps without them, whose first year is shared.
 */
function makeSteps(p, points, lastDay, rock = "main", fed = false, twin = null) {
  const field = (wells, near) => makeMixedField({ wells, receptors: points, lines: p.lines, draws: p.drawsOn(lastDay, rock), lastDay, minRadiusFt: near });
  return { p, rock, fed, twin, first_year: null, own: field(p.own, p.nearest), rest: p.others.length ? field([{ x: 0, y: 0, gpm: 0 }, ...p.others]) : null, table: new Map() };
}

/** Drops `days` after a step for one set of draws: 400 numbers for each point. */
function runStep(steps, days, fed) {
  const draws = steps.p.drawsOn(days, steps.rock, fed), run = (mixed) => mixed && mixedDrops({ ...mixed, parts: mixed.parts.map((q) => ({ ...q, draws: q.members.map((i) => draws[i]) })) }, days);
  return { own: run(steps.own), rest: run(steps.rest) };
}

/** Drops `days` after a step, worked out in full. With streams, the first year is the main answer's own, and later growth is what the leaky formula still allows once streams feed the rock. */
function inFull(steps, days) {
  if (steps.table.has(days)) return steps.table.get(days);
  let rows;
  if (!steps.fed) rows = runStep(steps, days, false);
  else if (days <= YEAR) rows = steps.twin ? inFull(steps.twin, days) : runStep(steps, days, false);
  else {
    steps.first_year ??= [steps.twin ? inFull(steps.twin, YEAR) : runStep(steps, YEAR, false), runStep(steps, YEAR, true)]; const [plain, held] = steps.first_year, later = runStep(steps, days, true);
    rows = { own: later.own.map((v, i) => plain.own[i] + v - held.own[i]), rest: later.rest && later.rest.map((v, i) => plain.rest[i] + v - held.rest[i]) };
  }
  steps.table.set(days, rows); return rows;
}

/** The days worked out in full: evenly spaced in ln(days) between the breaks. */
const KNOTS = BREAKS.slice(1).map((to, i) => { const from = BREAKS[i], n = Math.max(4, Math.ceil(Math.log(to / from) / DENSE)); return Array.from({ length: n + 1 }, (_, k) => (k === n ? to : k === 0 ? from : from * (to / from) ** (k / n))); });

/** Adds share x (drops `days` after a step) to a list. Days worked out in full are used as they are; others are read between the four nearest, with a cubic in ln(days). */
function add(list, steps, days, share = 1) {
  if (!(days > 0)) return;
  const put = (at, part) => { const { own, rest } = inFull(steps, at), g = steps.p.gpm * part * share, h = part * share; for (let i = 0; i < list.length; i++) list[i] += own[i] * g; if (rest) for (let i = 0; i < list.length; i++) list[i] += rest[i] * h; };
  if (steps.table.has(days)) return put(days, 1);
  const row = KNOTS.find((k) => days <= k[k.length - 1]) ?? KNOTS[KNOTS.length - 1], n = row.length - 1, place = Math.log(days / row[0]) / Math.log(row[n] / row[0]) * n;
  if (place < 0) return put(row[0], days / row[0]);        // the first three days after a change; only the look of the curve depends on them
  const first = Math.min(n - 3, Math.max(0, Math.floor(place) - 1)), t = place - first;
  [-(t - 1) * (t - 2) * (t - 3) / 6, t * (t - 2) * (t - 3) / 2, -t * (t - 1) * (t - 3) / 2, t * (t - 1) * (t - 2) / 6].forEach((part, k) => { if (part) put(row[first + k], part); });
}

/** Low, middle and high at one point, with thinning and the bottom of the aquifer, by the main tool's own rule. */
function spread(list, point, p) {
  const row = list.slice(point * DRAWS, (point + 1) * DRAWS).sort(), at = (share) => p.real(Math.max(0, percentile(row, share)));
  return { p10: at(0.1), p50: at(0.5), p90: at(0.9) };
}

/** The drop at the end of the last pumping season at one point, for another set of draws. */
function lastLow(p, plan, at_mi, rock, years = plan.years, fed = false) {
  const steps = makeSteps(p, [p.along(at_mi)], MOST_YEARS * YEAR, rock, fed), sum = new Float64Array(DRAWS), put = (day, share) => { inFull(steps, day); add(sum, steps, day, share); };
  if (plan.all_year) put(years * YEAR); else for (let k = 0; k < years; k++) { put(k * YEAR + plan.season); if (k) put(k * YEAR, -1); }
  return spread(sum, 0, p);
}

/** The water level through every year at the two reading distances, with each year's low. Last year's sum, plus the steps that are one year older. Pauses as it goes. */
function* track(steps, plan) {
  const { p } = steps, { season, years, all_year } = plan; for (const day of [season, YEAR, ...KNOTS.flat().filter((d, i, all) => d <= YEAR || all[i - 4] < years * YEAR)]) if (!steps.table.has(day)) { inFull(steps, day); yield; }
  const moments = [...ON.map((f) => f * season), ...(all_year ? [] : OFF.map((f) => season + f * (YEAR - season)))], sums = moments.map(() => new Float64Array(2 * DRAWS)), days = [0], lows = [[], []], series = [0, 1].map(() => ({ p10: [0], p50: [0], p90: [0] })), end = ON.length - 1;
  for (let k = 0; k < years; k++) {
    moments.forEach((d, m) => { const day = k * YEAR + d; if (all_year) sums[m].fill(0); add(sums[m], steps, day); if (!all_year) add(sums[m], steps, day - season, -1); days.push(day); });
    for (const i of [0, 1]) {
      const rows = sums.map((list) => spread(list, i, p)), deep = rows.reduce((most, r, m) => (r.p50 > rows[most].p50 * 1.0001 ? m : most), end), before = rows[rows.length - 1].p50;
      for (const r of rows) for (const q of ["p10", "p50", "p90"]) series[i][q].push(r[q]);
      lows[i].push({ year: k + 1, day: k * YEAR + moments[deep], ...rows[deep], before_next_ft: all_year ? null : before, back_ft: all_year ? null : rows[deep].p50 - before });
    }
    if (k % 4 === 3) yield;
  }
  return { days, lows, series, season_end: sums[end] };
}

const kept = new WeakMap();                                // the last well at each place, so moving a control uses its days again

/** The parts and the worked-out days for this well, kept until the well, its values or the reading distance change. */
function prepare(result, site, plan, at_mi) {
  const s = result.scenario, hole = [s.depth_ft, s.casing_ft, s.bedrock_ft, s.unit, s.T_override, s.S_override, s.leakance_override, s.river, s.walls, s.others, s.radius_mi], asked = JSON.stringify([hole, s.rate_gpd, plan.season]), old = kept.get(site);
  const p = old?.asked === asked ? old.p : partsOf(result, site, plan.season), id = JSON.stringify([hole, p.count, p.settled, p.lines, at_mi]), fed = p.code === "B2" && !p.values.leakance, make = (...how) => makeSteps(p, [p.along(at_mi), p.along(FAR_MI)], ...how);
  const steps = !p.count ? null : old?.id === id ? old.steps : make(p.values.leakance || p.river ? LONG_TIME : MOST_YEARS * YEAR), streams = !p.count || !fed ? null : old?.id === id ? old.streams : make(LONG_TIME, "main", true, steps);
  for (const s of [steps, streams]) if (s) s.p = p;        // a new rate or season keeps the worked-out days
  kept.set(site, { asked, p, id, steps, streams }); return { p, steps, streams };
}

// ---- what holds the drop, and where it is heading ------------------------------------------------------------------

/** Days' worth of pumping that leakage or the river has made up, for a step this old (middle values). */
function madeUpBy(p, days) {
  const { area, S, leakance } = p.values; if (!(days > 0)) return 0;
  if (leakance) return days - S.p50 / leakance.p50 * (1 - Math.exp(-leakance.p50 * days / S.p50));
  const away = p.river.distance_ft + MIDDLE_BED.extra_ft, wall = p.lines.find((l) => l.kind === "wall" && Math.abs(((l.toward_deg - p.river.toward_deg + 540) % 360) - 180) > 170);
  return days * streamVolumeShare({ T: area.p50, S: S.p50, distance_ft: away, days, wall_ft: wall ? away + wall.distance_ft : null });
}

/** Share of the last year's pumping that leakage or the river made up, 0 to 1. */
function madeUp(p, { years, season, all_year }) {
  const total = (day) => { if (all_year) return madeUpBy(p, day); let sum = 0; for (let k = 0; k * YEAR < day; k++) sum += madeUpBy(p, day - k * YEAR) - madeUpBy(p, day - k * YEAR - season); return sum; };
  return Math.min(1, Math.max(0, (total(years * YEAR) - total((years - 1) * YEAR)) / season));
}

/** The low point if the plan never ended: the seasons still to come are added as their yearly average. Only where leakage or a river can stop the drop. */
function inTheEnd(steps, seasonEnd, plan) {
  const list = Float64Array.from(seasonEnd), part = plan.season / YEAR; inFull(steps, LONG_TIME);
  add(list, steps, LONG_TIME, part); add(list, steps, plan.years * YEAR + (plan.season - YEAR) / 2, -part);
  return [0, 1].map((i) => spread(list, i, steps.p).p50);
}

/** One word for the way the yearly lows are going. "level" = at least 98 percent of the final low; "nearly" = at least 90 percent. */
function headingOf(lows, end, holds) {
  const last = lows[lows.length - 1].p50, grew = lows.length > 1 ? last - lows[lows.length - 2].p50 : null, word = !holds || end === null ? "falling" : last >= 0.98 * end ? "level" : last >= 0.9 * end ? "nearly" : "falling";
  return { word, end_ft: holds ? Math.max(end ?? 0, last) : null, last_year_ft: grew };
}

/**
 * How many years this method can be defended for in this setting, and why. The years come from ten-year runs of the USGS Ozark model and from long records; see the note.
 * Past that the tool still draws the answer, but says which way the real drop likely differs: "more", "less" or "unknown".
 */
function tested(p, holds, share) {
  if (p.group === "ALV" && holds === "river") return { years: MOST_YEARS, after: null, text: "This holds for as long as the river keeps flowing. A long drought would add to the drop." };
  if (p.code === "B4" && holds === "leakage") return { years: 20, after: "more", text: "Checked against Audrain County records. It matched how far wells came back between two irrigation seasons. For 79 years at the City of Mexico it gives 164 ft (75 to 354), where 225 to 250 ft was measured, so the real drop is likely more than shown." };
  if (p.group === "OZ" && holds === "leakage" && share >= 0.5) return { years: 10, after: "more", text: "Checked for 10 years against the USGS Ozark model. The rock above runs down slowly, so by year 10 the real drop is likely about a tenth more than shown 1 mile away, and more than that at 5 miles." };
  if (p.group === "OZ" && holds === "leakage") return { years: 10, after: "less", text: "Checked for 10 years against the USGS Ozark model. Streams and springs give up some water that this method leaves out, so by year 10 the real drop is likely somewhat less than shown." };
  if (p.code === "B2") return { years: 1, after: "less", text: `Good for 1 year. After that it depends on how much water streams and springs near the well give up, which was not measured here. The shallower line lets them feed the rock after year 1 as they do in the USGS Ozark model, fitted over 10 years at ${STREAM_SITES} places with rock like this.` };
  if (p.group === "OZ" && p.code !== "B4") return { years: 5, after: "less", text: "Checked for 5 years against the USGS Ozark model near Springfield. Later on, streams give up water that this method leaves out, so the real drop is likely less than shown." };
  if (p.code === "A2") return { years: 1, after: "less", text: "Good for 1 year. Rain refills this sand each year, so later lows are likely less than shown. Two state observation wells, near Malden and in Sikeston, showed no lasting fall from 1957 to 1977." };
  if (p.group === "ALV" || p.group === "DRF") return { years: 1, after: "less", text: "Good for 1 year. Rain and streams refill this ground each year, so later lows are likely less than shown." };
  return { years: 1, after: "unknown", text: "Good for 1 year. No longer check of this method was found for this aquifer, so later years show the direction, not the amount." };
}

/** Feet as a reader expects them, by the main tool's rule. */
const ft = (v) => (v < 0.01 ? "under 0.01" : v < 0.995 ? v.toFixed(2) : v < 9.95 ? v.toFixed(1) : withCommas(Math.round(v)));
const milesAway = (mi) => (mi === 0.25 ? "a quarter mile away" : mi === 0.5 ? "half a mile away" : `${+mi.toFixed(2)} mile${mi > 1 ? "s" : ""} away`), percent = (v) => (v >= 0.97 ? "nearly all" : `about ${Math.round(100 * v)}%`);

/** Two drops as "12 to 22", or one number when they read the same. */
const between = (a, b) => (ft(a) === ft(b) ? ft(b) : `${ft(Math.min(a, b))} to ${ft(Math.max(a, b))}`), count = withCommas;

/** The answer in plain sentences: the low points, where they are heading and why, what comes back, and the neighbors. */
export function wordsFor(a) {
  const { years, all_year } = a.plan, [first, last] = [a.lows[0][0], a.lows[0][years - 1]], [head] = a.heading, fed = a.streams?.lows[0][years - 1], fedHead = a.streams?.heading[0], where = milesAway(a.at_mi), tiny = last.p50 < 0.01, one = years === 1, inYear = one ? "" : ` in year ${years}`;
  const low = tiny ? `The low point ${where} stays too small to measure (under 0.01 ft), ${one ? "all year" : `even in year ${years}`}.` : one ? `The low point ${where} is ${ft(last.p50)} ft down.` : `In year ${years} the low point ${where} is ${fed ? between(fed.p50, last.p50) : ft(last.p50)} ft down, against ${ft(first.p50)} ft in year 1.`;
  const share = `${a.holds === "river" ? `${RiverName(a.river)} gives` : "Water seeping down from the rock above gives"} ${percent(a.made_up)} of the water${inYear}`, slow = head.last_year_ft === null || head.last_year_ft < 0.005 ? "" : `, by ${ft(head.last_year_ft)} ft in the last year`;
  const going = tiny ? "" : fed ? (one ? `With water from streams and springs it would be ${ft(fed.p50)} ft.` : `Streams and springs decide it. With the water they give up it ${fedHead.word === "falling" ? "falls more slowly" : fedHead.word === "level" ? "has leveled off" : "has nearly leveled off"} at ${ft(fed.p50)} ft. Without it ${a.bottom_year ? `the low point is at the bottom of the aquifer by year ${a.bottom_year}` : "nothing stops the drop"}.`)
    : a.bottom_year ? (one ? "That is the bottom of the aquifer, so it falls no further." : `By year ${a.bottom_year} the low point is at the bottom of the aquifer, so it falls no further.`) : a.holds && head.word === "level" ? `It has leveled off. ${share}.` : a.holds && head.word === "nearly" ? `It has nearly leveled off, on its way to ${ft(head.end_ft)} ft. ${share}.` : a.holds && a.made_up >= 0.5 ? `It is still falling${slow}, and would settle near ${ft(head.end_ft)} ft. ${share}.` : a.holds ? `It is still falling${slow}. ${share}, not enough to stop it yet.` : one ? "" : `It keeps falling${slow}. Nothing in this method stops it.`;
  const late = !all_year && !tiny && last.day > (years - 1) * YEAR + a.plan.season + 0.5 ? " This far out the low comes after the pump stops." : "";
  const back = all_year || tiny ? "" : last.back_ft >= 0.95 * last.p50 ? "In the months off, nearly all of it comes back." : last.back_ft < 0.05 * last.p50 ? "Little of it comes back in the months off, because the drop here is still spreading." : `In the months off, ${ft(last.back_ft)} of the ${ft(last.p50)} ft comes back${one ? "." : `. In year 1 it was ${ft(first.back_ft)} of ${ft(first.p50)}.`}`;
  const n = a.neighbors, limit = `${+a.limit_ft.toFixed(2)} ft (your number)`, pass = (k) => `${k === 0 ? "No" : count(k)} neighbor${k === 1 ? " passes" : "s pass"} ${limit}`, end = n && (n.last_low === null || n.last_low === n.last ? count(n.last) : `${count(n.last_low)} to ${count(n.last)}`), of = n && `of the ${count(n.counted)} estimated in this aquifer`;
  const wells = !n ? "" : !n.counted ? "No neighbor on record is reached in this aquifer." : n.counted === 1 ? `The one neighbor in this aquifer ${n.last ? `passes ${limit}${n.first ? "" : ` by year ${years}`}` : `does not pass ${limit}`}.`
    : one ? `${pass(n.first)}, ${of}.` : n.first === 0 && n.last === 0 ? `No neighbor passes ${limit} in year 1 or in year ${years}, ${of}.` : `${pass(n.first)} in year 1, and ${end} in year ${years}, ${of}.`;
  const second = !a.second ? "" : `Two sources disagree about the rock here. With the rock values of ${a.second.source}, the low point is ${a.second.last_low && !one ? between(a.second.last_low.p50, a.second.last.p50) : ft(a.second.last.p50)} ft${one ? "" : `${inYear}, against ${ft(a.second.first.p50)} ft in year 1`}.`;
  return { low, going, back: back + late, wells, second, range: tiny && last.p90 < 0.01 ? "" : `The likely range${inYear}${fed ? ", counting both," : ""} is ${ft(fed ? Math.min(fed.p10, last.p10) : last.p10)} to ${ft(last.p90)} ft.`,
    sealed: a.sealed && !tiny ? `If no water came down from the rock above, ${one ? "it" : `year ${years}`} would be ${ft(a.sealed.p50)} ft.` : "", bottom: a.at_bottom && !a.bottom_year ? "At the high end of the range the aquifer is drawn down to its bottom, so the drop stops there." : "", tested: a.tested.text };
}

// ---- the answer --------------------------------------------------------------------------------------------------

/**
 * Follows the pumping year by year. A generator: it pauses after each piece of work, so a screen stays quick. It yields { answer } once the chart is ready, then finishes with the neighbors.
 * result, site: the main tool's; wanted: { years, months, from }; at_mi: where the drop is read.
 */
export function* followYears(result, site, wanted, at_mi = result?.headline?.at_mi ?? 1) {
  const plan = tidyPlan(wanted), { season, years, all_year } = plan; if (!result?.ok) return { ok: false, plan, why: result?.problems?.[0] ?? "There is no answer for this well." };
  const { p, steps, streams } = prepare(result, site, plan, at_mi); if (p.refused) return { ok: false, plan, why: p.refused };
  const main = yield* track(steps, plan), source = p.values.leakance ? "leakage" : p.river ? "river" : null, share = source ? madeUp(p, plan) : 0, end = source ? inTheEnd(steps, main.season_end, plan) : [null, null], holds = share >= 0.1 ? source : null; yield;
  const answer = { ok: true, plan, at_mi, far_mi: FAR_MI, wells: p.count, limit_ft: p.s.limit_ft, days: main.days, series: main.series, lows: main.lows, holds, made_up: share, river: p.river?.name ?? null, heading: [0, 1].map((i) => headingOf(main.lows[i], end[i], holds)), tested: tested(p, holds, share),
    at_bottom: main.lows[0][years - 1].p90 >= p.cap * 0.999, bottom_year: main.lows[0].find((l) => l.p50 >= p.cap * 0.999)?.year ?? null, streams: null, second: null, sealed: null, neighbors: null };
  if (streams) { const fed = yield* track(streams, plan), last = inTheEnd(streams, fed.season_end, plan); answer.streams = { series: fed.series, lows: fed.lows, heading: [0, 1].map((i) => headingOf(fed.lows[i], last[i], "streams")) }; }
  yield { answer };
  if (p.values.second_T) { answer.second = { source: p.values.second_T.source === 2 ? "USGS Professional Paper 1305" : "the USGS Ozark model", first: lastLow(p, plan, at_mi, "second", 1), last: lastLow(p, plan, at_mi, "second"), last_low: streams ? lastLow(p, plan, at_mi, "second", years, true) : null }; yield { answer }; }
  if (holds === "leakage") { answer.sealed = lastLow(p, plan, at_mi, "sealed"); yield { answer }; }
  answer.neighbors = yield* countNeighbors(p, plan, streams ? [false, true] : [false]);
  return answer;
}

/** How many neighbors drop more than the reader's number at the end of the first and of the last season, by the best estimate, as the main tool counts them. last_low = the count when streams give up water. */
function* countNeighbors(p, plan, both) {
  const { season, years, all_year } = plan, out = { counted: 0, first: 0, last: 0, last_low: null }; if (!p.placed.length) return { ...out, last_low: both.length > 1 ? 0 : null };
  for (const fed of both) {
    const near = makeSteps(p, p.placed, years * YEAR, "main", fed), sum = new Float64Array(p.placed.length * DRAWS), counted = p.placed.map((spot, i) => spot.side === "same" && near.own.sides[i] === "same"); yield;
    const put = (day, sign = 1) => { inFull(near, day); add(sum, near, day, sign); near.table.clear(); }, over = function* () { let n = 0; for (const [i, yes] of counted.entries()) { if (yes && spread(sum, i, p).p50 > p.s.limit_ft) n++; if (i % 150 === 149) yield; } return n; };
    if (fed && years > 1) { near.first_year = [runStep(near, YEAR, false)]; yield; near.first_year.push(runStep(near, YEAR, true)); yield; }
    if (years === 1 || !all_year || !fed) { put(season); yield; } if (!fed) { out.counted = counted.filter(Boolean).length; out.first = yield* over(); yield; }
    if (all_year && years > 1) { sum.fill(0); put(years * YEAR); yield; } else for (let k = 1; k < years; k++) { put(k * YEAR + season); yield; put(k * YEAR, -1); yield; }
    const n = years > 1 || fed ? yield* over() : out.first; if (fed) out.last_low = n; else out.last = n;
  }
  return out;
}

/** The whole answer at once, for tests and the report. */
export function yearsAnswer(result, site, plan, at_mi) { const work = followYears(result, site, plan, at_mi); for (;;) { const { value, done } = work.next(); if (done) return value; } }
