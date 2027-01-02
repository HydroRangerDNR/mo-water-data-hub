// The drop in water level at any point and time, for any number of pumping wells, with rivers and walls.
//
// Units: feet, days, gallons per minute; transmissivity T in ft2/day; storage S no unit; leakance 1/day.
// A well is { x, y, gpm, startDay = 0, stopDay = never } or { x, y, periods: [{ gpm, startDay, stopDay }, ...] }
// for seasonal pumping. x is feet east and y feet north of any origin you like.
//
// Two ways to get a number, both here on purpose:
//   dropAt()            adds up every well and image directly. Exact, simple to read, slower.
//   makeField() + ...   the fast path for hundreds of wells and hundreds of parameter draws. The tests hold the
//                       two together.
import { FT3_DAY_PER_GPM, checkAquifer, mustBePositive } from "./units.js";
import { theisW, leakyW, addWithSlopes } from "./wellfunctions.js";
import { layOutBoundaries, imagesOfWell, turned, sideOf } from "./boundaries.js";

export const MIN_RADIUS_FT = 1;           // a point closer than this to a pumping well is moved out to this distance
const REACH_U = 20;                       // images are kept out to u = 20 ...
const REACH_BETA = 20;                    // ... or r/B = 20, whichever comes first
const GRID_STEP = 1 / 8;                  // spacing of the fast table in ln(distance)

/**
 * How far away an image well can be and still matter, in feet.
 * Rule: keep every image nearer than the distance where u = r^2 S/(4 T t) reaches 20, or where r/B reaches 20 if
 * that is nearer. At u = 20 one image adds W = 1e-10; at r/B = 20 it adds at most 1.2e-9.
 * Bound on everything left out, for a valley of width w, in W (sum of the first image left out on each side, plus
 * the integral of the rest):
 *   cut by time:     4e-10 + 2.1e-11 x sqrt(4 T t/S)/w
 *   cut by leakage:  5e-9  + 2.3e-9 x sqrt(T/leakance)/w
 * With a drop scale Q/(4 pi T) of 100 ft, a one-mile valley and T/S of 10 million that is under a thousandth of an inch.
 */
export function reachNeeded(aquifers, day) {
  let reach = 0;
  for (const { T, S, leakance } of aquifers) {
    const byTime = Math.sqrt(4 * T * day * REACH_U / S);
    const byLeak = leakance > 0 ? REACH_BETA * Math.sqrt(T / leakance) : Infinity;
    reach = Math.max(reach, Math.min(byTime, byLeak));
  }
  return reach;
}

/** A well's pumping history as changes in rate: [{ day, change }] in gallons per minute. */
export function rateChanges(well) {
  const periods = well.periods ?? [{ gpm: well.gpm, startDay: well.startDay, stopDay: well.stopDay }];
  const changes = [];
  for (const { gpm, startDay = 0, stopDay } of periods) {
    if (!Number.isFinite(gpm)) throw new RangeError(`a well's rate must be a number, gallons per minute (got ${gpm})`);
    if (gpm === 0) continue;
    changes.push({ day: startDay ?? 0, change: gpm });
    if (stopDay != null && stopDay !== Infinity) {
      if (stopDay < startDay) throw new RangeError("a well cannot stop before it starts");
      changes.push({ day: stopDay, change: -gpm });
    }
  }
  return changes;
}

/**
 * The well function for one distance and one length of time.
 * Theis (1935) with no leakage; Hantush and Jacob (1955) with leakage.
 */
export function wellFunctionAt(r, elapsedDays, { T, S, leakance }) {
  const u = r * r * S / (4 * T * elapsedDays);
  return leakance > 0 ? leakyW(u, r * Math.sqrt(leakance / T)) : theisW(u);
}

/**
 * Drop at one point and one time, worked out directly.
 * Answers: how many feet the water level is below where it would have been without these wells.
 * Equation: s = sum over wells, their images and their rate changes of  sign x dQ x 192.5/(4 pi T) x W(u, r/B).
 * Adding wells and times together (superposition) is exact for this linear flow equation; it is also how recovery
 * works: after a well stops, an equal well starts putting water back.
 * Source: Theis (1935); Hantush and Jacob (1955); images: Ferris and others (1962).
 * wells: list; aquifer: { T, S, leakance }; point: { x, y } feet; day: days since day 0; boundaries: list of lines.
 * Do not use for: thin unconfined aquifers without the thinning correction; karst conduits; or a different aquifer
 * from the one pumped.
 */
export function dropAt({ wells, aquifer, point, day, boundaries = [], minRadiusFt = MIN_RADIUS_FT }) {
  const a = checkAquifer(aquifer);
  mustBePositive(day, "day");
  const layout = layOutBoundaries(boundaries, wells[0]);
  const reach = reachNeeded([a], day);
  const [p, q] = turned(layout, point.x, point.y);
  let total = 0;
  for (const well of wells) {
    const images = imagesOfWell(layout, well, reach);
    if (sideOf(images, p, q) !== "same") continue;
    for (const { day: from, change } of rateChanges(well)) {
      if (day <= from) continue;
      let sum = 0;
      for (const [ip, iq, sign] of images.list) {
        const r = Math.max(Math.hypot(ip - p, iq - q), minRadiusFt);
        if (r <= reach || images.list.length <= 4) sum += sign * wellFunctionAt(r, day - from, a);
      }
      total += change * sum;
    }
  }
  return total * FT3_DAY_PER_GPM / (4 * Math.PI * a.T);
}

/**
 * Sets up the fast path: everything that depends only on where things are, not on the aquifer values.
 *
 * Why it is fast. For one set of aquifer values, the drop from a well depends on distance alone. So the well function
 * is worked out exactly at about 100 fixed distances, evenly spaced in ln(distance), with its slope and curvature,
 * and read off between them. Each neighbor's wells and images turn into one short list of multipliers on that
 * table, worked out once here. After that a new aquifer value, day or rate costs only a few multiplications per
 * neighbor, and a valley with 500 images costs hardly more than an open aquifer.
 *
 * Proven error bound. Fifth-degree (quintic) Hermite interpolation with spacing h has error at most
 * h^6/46080 x (largest sixth derivative). In ln(distance) the sixth derivative of W(u) is
 * 64 (u - 15u^2 + 25u^3 - 10u^4 + u^5) exp(-u), never above 205 in size; the leaky function is the Theis function
 * with its early part turned down by a factor that only grows from 0 to 1, so (second mean value theorem) its sixth
 * derivative is never larger. With h = 1/8 the error in W is below 1.7e-8 per well or image, whatever the inputs:
 * two millionths of a foot for a drop scale Q/(4 pi T) of 100 ft.
 *
 * receptors: [{ x, y }]; reachFt: from reachNeeded(); returns an object for the functions below.
 */
export function makeField({ wells, receptors, boundaries = [], reachFt, minRadiusFt = MIN_RADIUS_FT }) {
  mustBePositive(reachFt, "reachFt");
  const layout = layOutBoundaries(boundaries, wells[0]);
  const spots = receptors.map((r) => turned(layout, r.x, r.y));
  const wellImages = wells.map((w) => imagesOfWell(layout, w, reachFt));

  // Wells that switch on and off together share a table; their rates go into the multipliers.
  const groups = new Map();
  wells.forEach((well, i) => {
    const changes = rateChanges(well);
    if (!changes.length) return;
    const scale = changes[0].change;
    const shape = changes.map((c) => ({ day: c.day, part: c.change / scale }));
    const key = JSON.stringify(shape);
    if (!groups.has(key)) groups.set(key, { shape, members: [] });
    groups.get(key).members.push({ scale, images: wellImages[i] });
  });

  let farthest = minRadiusFt;
  for (const { list } of wellImages) for (const [ip, iq] of list) for (const [p, q] of spots) {
    const r = Math.hypot(ip - p, iq - q);
    if (r > farthest) farthest = r;
  }
  const lnFirst = Math.log(minRadiusFt), nodeCount = Math.ceil((Math.log(farthest) - lnFirst) / GRID_STEP) + 2;
  const radii = Float64Array.from({ length: nodeCount }, (_, i) => minRadiusFt * Math.exp(i * GRID_STEP));
  const cutoff2 = Math.max(reachFt, minRadiusFt) ** 2, row = new Float64Array(3 * nodeCount);

  const tables = [...groups].map(([key, { shape, members }]) => {
    const first = new Int32Array(spots.length), start = new Int32Array(spots.length + 1), multipliers = [];
    let lowest = nodeCount, highest = 0;
    spots.forEach(([p, q], at) => {
      let low = nodeCount, high = -1;
      for (const { scale, images } of members) {
        if (sideOf(images, p, q) !== "same") continue;
        const few = images.list.length <= 4;
        for (const [ip, iq, sign] of images.list) {
          const d2 = (ip - p) * (ip - p) + (iq - q) * (iq - q);
          if (d2 > cutoff2 && !few) continue;
          const place = Math.max(0, (0.5 * Math.log(Math.max(d2, 1e-12)) - lnFirst) / GRID_STEP);
          const node = Math.floor(place);
          addMultipliers(row, 3 * node, place - node, sign * scale);
          if (node < low) low = node;
          if (node + 1 > high) high = node + 1;
        }
      }
      first[at] = high < 0 ? 0 : 3 * low;
      for (let k = 3 * low; k < 3 * (high + 1); k++) { multipliers.push(row[k]); row[k] = 0; }
      start[at + 1] = multipliers.length;
      if (high >= 0) { lowest = Math.min(lowest, low); highest = Math.max(highest, high); }
    });
    return { shape, key, first, start, multipliers: Float64Array.from(multipliers), lowest, highest };
  });
  const sides = spots.map(([p, q]) => sideOf(wellImages[0], p, q));
  return { count: receptors.length, radii, tables, sides, notes: layout.notes, layout, reachFt,
    images: Math.max(...wellImages.map((w) => w.list.length)) - 1, converged: wellImages.every((w) => w.full) };
}

/** Spreads one well or image over the two table points around it (quintic Hermite weights; t runs 0 to 1 between). */
function addMultipliers(row, at, t, amount) {
  const h = GRID_STEP, t3 = t * t * t, t4 = t3 * t, t5 = t4 * t;
  row[at] += amount * (1 - 10 * t3 + 15 * t4 - 6 * t5);
  row[at + 1] += amount * h * (t - 6 * t3 + 8 * t4 - 3 * t5);
  row[at + 2] += amount * h * h * 0.5 * (t * t - 3 * t3 + 3 * t4 - t5);
  row[at + 3] += amount * (10 * t3 - 15 * t4 + 6 * t5);
  row[at + 4] += amount * h * (-4 * t3 + 7 * t4 - 3 * t5);
  row[at + 5] += amount * h * h * 0.5 * (t3 - 2 * t4 + t5);
}

/** Fills part of one draw's table: value, slope and curvature of drop per gpm at table distances from..to. */
function fillTable(shape, radii, { T, S, leakance }, day, out, from, to) {
  const perGpm = FT3_DAY_PER_GPM / (4 * Math.PI * T), leakRoot = leakance > 0 ? Math.sqrt(leakance / T) : 0;
  for (const { day: start, part } of shape) {
    if (day <= start) continue;
    const uPerR2 = S / (4 * T * (day - start));
    for (let i = from; i <= to; i++) addWithSlopes(radii[i] * radii[i] * uPerR2, radii[i] * leakRoot, perGpm * part, out, 3 * i);
  }
}

const KEPT_TABLES = 3, tablesOf = new WeakMap();      // draw -> its last few tables

/**
 * One draw's table for one day and one pumping history, with at least the distances lowest..highest in it. A table does
 * not depend on where the wells and points are, and one answer reads the same draws at many sets of them (each state of a
 * riverbed, the answer without the river, other numbers of wells), so the last few tables of a draw are kept and only the
 * distances they lack are worked out. The table distances are the same for every set that starts at the same radius.
 */
function tableOf(draw, { shape, key, lowest, highest }, radii, day) {
  if (!tablesOf.has(draw)) tablesOf.set(draw, []);
  const kept = tablesOf.get(draw);
  let table = kept.find((t) => t.start === radii[0] && t.day === day && t.key === key);
  if (!table) {
    table = { start: radii[0], day, key, low: lowest, high: lowest - 1, values: new Float64Array(0) };
    if (kept.push(table) > KEPT_TABLES) kept.shift();
  }
  if (table.values.length < 3 * (highest + 1)) { const longer = new Float64Array(3 * (highest + 1)); longer.set(table.values); table.values = longer; }
  if (lowest < table.low) { fillTable(shape, radii, draw, day, table.values, lowest, table.low - 1); table.low = lowest; }
  if (highest > table.high) { fillTable(shape, radii, draw, day, table.values, table.high + 1, highest); table.high = highest; }
  return table.values;
}

/**
 * Drops at every receptor for one set of aquifer values, feet, at one day. Fast enough to call for each step of a
 * time chart. field comes from makeField with a reachFt that covers this aquifer and day.
 */
export function fieldDrops(field, aquifer, day) {
  return fieldDropsForDraws(field, [checkAquifer(aquifer)], day);
}

let desk = new Float64Array(0);                 // room for the tables while they are summed, used again by every call

/**
 * Drops at every receptor for many sets of aquifer values. draws: [{ T, S, leakance }].
 * Returns one long list: the drop at receptor i for draw d is result[i * draws.length + d], feet.
 */
export function fieldDropsForDraws(field, draws, day) {
  mustBePositive(day, "day");
  const nDraws = draws.length, result = new Float64Array(field.count * nDraws), sums = new Float64Array(nDraws);
  for (const table of field.tables) {
    const { first, start, multipliers, lowest, highest } = table, low = 3 * lowest, width = 3 * (highest + 1) - low;
    if (width <= 0) continue;                             // no well or image of this group reaches any point
    // The tables side by side, one row per table number with every draw in it, so the sums below read memory in order.
    if (desk.length < width * nDraws) desk = new Float64Array(width * nDraws);
    const rows = desk;
    draws.forEach((draw, d) => {
      const values = tableOf(draw, table, field.radii, day);
      for (let k = 0; k < width; k++) rows[k * nDraws + d] = values[low + k];
    });
    for (let i = 0; i < field.count; i++) {
      const from = start[i], length = start[i + 1] - from, top = first[i] - low;
      sums.fill(0);
      for (let k = 0; k < length; k++) {
        const times = multipliers[from + k], row = (top + k) * nDraws;
        for (let d = 0; d < nDraws; d++) sums[d] += times * rows[row + d];
      }
      for (let d = 0; d < nDraws; d++) result[i * nDraws + d] += sums[d];
    }
  }
  return result;
}

/**
 * The everyday call: drops at a list of points for one set of aquifer values.
 * Returns { drops: feet per receptor, sides: "same" | "across_river" | "beyond_wall" per receptor as seen from
 * wells[0], notes, images (image wells used for the busiest well), converged }.
 * A point across a river or beyond a wall gets 0 from wells on the other side; show it as "not reached by this
 * method", because the zero comes from assuming the line cuts the whole aquifer.
 */
export function drawdown({ wells, receptors, aquifer, day, boundaries = [], minRadiusFt = MIN_RADIUS_FT }) {
  const a = checkAquifer(aquifer);
  mustBePositive(day, "day");
  const field = makeField({ wells, receptors, boundaries, reachFt: reachNeeded([a], day), minRadiusFt });
  return { drops: fieldDrops(field, a, day), sides: field.sides, notes: field.notes, images: field.images,
    converged: field.converged };
}

/**
 * Drops through time at a list of points: result[k] is the list of drops (feet) on days[k].
 * Covers the pumping period and the recovery after it in one call.
 */
export function drawdownOverTime({ wells, receptors, aquifer, days, boundaries = [], minRadiusFt = MIN_RADIUS_FT }) {
  const a = checkAquifer(aquifer);
  const field = makeField({ wells, receptors, boundaries, reachFt: reachNeeded([a], Math.max(...days)), minRadiusFt });
  return days.map((day) => (day > 0 ? fieldDrops(field, a, day) : new Float64Array(receptors.length)));
}
