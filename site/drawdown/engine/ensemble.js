// The range around each answer: 400 fixed, evenly spread guesses at the aquifer values, run together.
// Units: T ft2/day, S no unit, leakance 1/day, drops in feet.
import { mustBePositive } from "./units.js";
import { erfc } from "./wellfunctions.js";
import { makeField, fieldDropsForDraws, reachNeeded, dropAt, MIN_RADIUS_FT } from "./drawdown.js";
import { thinnedDrop, fullThicknessDrop } from "./thinning.js";

const Z90 = 1.2815515655446004;            // the 90th percentile of a standard bell curve
const ORDER = [[251, 57], [169, 46]];    // slice order of S and of leakance; see evenScores

/** The point on a standard bell curve with share p below it (0 < p < 1). Acklam's formula plus one Newton-type polish. */
export function normalPoint(p) {
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  let x;
  if (p < 0.02425 || p > 0.97575) {
    const q = Math.sqrt(-2 * Math.log(Math.min(p, 1 - p)));
    x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    if (p > 0.5) x = -x;
  } else {
    const q = p - 0.5, r = q * q;
    x = (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  const e = (0.5 * erfc(-x / Math.SQRT2) - p) * Math.sqrt(2 * Math.PI) * Math.exp(x * x / 2);
  return x - e / (1 + x * e / 2);
}

/** A small repeatable random-number maker (mulberry32): the same seed always gives the same numbers. */
function randomFrom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const saved = new Map();

/**
 * Evenly spread bell-curve scores for T, S and leakance (Latin hypercube sampling; McKay, Beckman and Conover, 1979).
 * Each input's range is cut into `count` equal-chance slices and every slice is used exactly once, at its middle.
 * How slices are matched between inputs: for the standard 400 draws, by the fixed rule in ORDER, chosen because it covers
 * every combination of the three inputs more evenly than shuffling does (tools/pick_draw_order.js repeats the
 * choice). For any other count, by a shuffle with a fixed seed. Either way the result is the same on every run.
 * Returns three lists of `count` scores.
 */
export function evenScores(count = 400, seed = 1935) {
  const key = `${count}/${seed}`;
  if (saved.has(key)) return saved.get(key);
  if (!(count >= 2)) throw new RangeError("at least 2 draws are needed");
  const score = (slice) => normalPoint((slice + 0.5) / count), index = Array.from({ length: count }, (_, i) => i);
  const random = randomFrom(seed);
  const shuffled = () => {
    const list = [...index];
    for (let i = count - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    return list;
  };
  const orders = count === 400 ? [index, ...ORDER.map(([times, plus]) => index.map((i) => (i * times + plus) % 400))]
    : [index, shuffled(), shuffled()];
  const scores = orders.map((order) => Float64Array.from(order, score));
  saved.set(key, scores);
  return scores;
}

/** One lognormal value from its p10, p50 and p90 and a bell-curve score, with its own spread below and above the median. */
function valueAt({ p10, p50, p90 }, score) {
  return p50 * Math.exp(score / Z90 * (score < 0 ? Math.log(p50 / p10) : Math.log(p90 / p50)));
}

/** Stops with a clear message unless 0 < p10 <= p50 <= p90. */
function checkRange(range, name) {
  mustBePositive(range.p10, `${name} p10`); mustBePositive(range.p50, `${name} p50`); mustBePositive(range.p90, `${name} p90`);
  if (range.p10 > range.p50 || range.p50 > range.p90) throw new RangeError(`${name}: p10, p50 and p90 must be in rising order`);
}

/**
 * The fixed set of aquifer values to run: `count` draws of { T, S, leakance }.
 * Answers: what the aquifer could plausibly be, given the 10th, 50th and 90th percentiles of each value.
 * Each value follows a lognormal curve that passes through its three percentiles (the two halves may differ). T, S and
 * leakance are drawn independently of each other: no public Missouri data set was used to set a link between them.
 * leakance: null = no leakage; T and S draws do not change when leakage is switched on or off.
 * Give a site value as { p10: v, p50: v, p90: v } to hold it fixed.
 */
export function makeDraws({ T, S, leakance = null, count = 400, seed = 1935 }) {
  checkRange(T, "T"); checkRange(S, "S");
  if (leakance) checkRange(leakance, "leakance");
  const [zT, zS, zL] = evenScores(count, seed);
  return Array.from({ length: count }, (_, i) => ({ T: valueAt(T, zT[i]), S: valueAt(S, zS[i]),
    leakance: leakance ? valueAt(leakance, zL[i]) : 0 }));
}

/**
 * Where a percentile sits in a rising list of n values: [index, share of the way to the next value].
 * Each value stands for the middle of its own 1/n slice (Hazen's rule), which matches how the draws are made, so the
 * draws give back exactly the p10, p50 and p90 they came from. (NumPy's and Excel's default rule differs slightly.)
 */
function placeOf(share, n) {
  const place = Math.min(n - 1, Math.max(0, share * n - 0.5)), low = Math.floor(place);
  return [low, place - low];
}

/** Percentile of a list already in rising order; share is 0 to 1. */
export function percentile(sorted, share) {
  const [low, part] = placeOf(share, sorted.length);
  return part ? sorted[low] + part * (sorted[low + 1] - sorted[low]) : sorted[low];
}

/**
 * Puts each point's drops in rising order, in place. rows holds `count` points of nDraws drops each. Points near each other
 * rank the draws nearly alike, so each row starts from the order of the row before it and only a few drops have to move.
 */
export function sortRows(rows, count, nDraws) {
  const order = Uint16Array.from({ length: nDraws }, (_, d) => d), row = new Float64Array(nDraws);
  for (let i = 0; i < count; i++) {
    const from = i * nDraws;
    for (let d = 0; d < nDraws; d++) {
      const draw = order[d], drop = rows[from + draw];
      let at = d;
      for (; at > 0 && row[at - 1] > drop; at--) { row[at] = row[at - 1]; order[at] = order[at - 1]; }
      row[at] = drop; order[at] = draw;
    }
    rows.set(row, from);
  }
}

/**
 * Runs every draw at every receptor.
 * Answers: the likely drop at each neighbor, its low and high, and the chance it passes a limit.
 * wells, receptors, boundaries, day: as in drawdown.js. thickness_ft (one number, or one per receptor): unconfined
 * aquifers only; applies the thinning correction to each draw. limit_ft: optional, the user's own number.
 * Returns the summary from summarize() plus: draws, sides, notes, images, converged, and `sorted` (every drop, in rising
 * order for each receptor, before thinning), which summarize() can reuse when only the rate changes.
 */
export function runEnsemble({ wells, receptors, boundaries = [], draws, day, limit_ft = null, thickness_ft = null,
  minRadiusFt = MIN_RADIUS_FT }) {
  const field = makeField({ wells, receptors, boundaries, reachFt: reachNeeded(draws, day), minRadiusFt });
  const sorted = fieldDropsForDraws(field, draws, day);
  for (let i = 0; i < receptors.length; i++) sorted.subarray(i * draws.length, (i + 1) * draws.length).sort();
  return { ...summarize({ sorted, nDraws: draws.length, limit_ft, thickness_ft }), sorted, draws, sides: field.sides,
    notes: field.notes, images: field.images, converged: field.converged };
}

/**
 * Percentiles and chances from the sorted drops of runEnsemble.
 * factor: multiplies every rate. With one pumping well (or all wells scaled together) this re-answers a rate slider in
 * well under a millisecond, because drop is proportional to rate. Not valid when only some of the wells change.
 * Returns lists, one entry per receptor: p10, p50, p90 (feet), chanceOver (share of draws over limit_ft, or null),
 * chanceDry (share of draws in which an unconfined aquifer runs dry there). A dry draw counts as a drop of the full
 * thickness and as over any limit; if p90 equals the thickness, say "could run dry", not a number of feet.
 */
export function summarize({ sorted, nDraws, factor = 1, limit_ft = null, thickness_ft = null }) {
  const count = sorted.length / nDraws, list = () => new Float64Array(count);
  const p10 = list(), p50 = list(), p90 = list(), chanceDry = list(), chanceOver = limit_ft == null ? null : list();
  for (let i = 0; i < count; i++) {
    const row = sorted.subarray(i * nDraws, (i + 1) * nDraws), b = Array.isArray(thickness_ft) ? thickness_ft[i] : thickness_ft;
    const real = b == null ? (s) => s * factor : (s) => thinnedDrop(s * factor, b).drop_ft ?? b;
    const at = (share) => {
      const [low, part] = placeOf(share, nDraws), first = real(row[low]);
      return part ? first + part * (real(row[low + 1]) - first) : first;
    };
    p10[i] = at(0.1); p50[i] = at(0.5); p90[i] = at(0.9);
    if (b != null) chanceDry[i] = shareAbove(row, b / 2 / factor);
    if (chanceOver) {
      const full = b == null ? limit_ft : fullThicknessDrop(limit_ft, b);
      chanceOver[i] = shareAbove(row, full / factor);
    }
  }
  return { p10, p50, p90, chanceOver, chanceDry };
}

/** Share of a rising list that is above a value (halving search). */
function shareAbove(row, value) {
  let low = 0, high = row.length;
  while (low < high) { const mid = (low + high) >> 1; if (row[mid] > value) high = mid; else low = mid + 1; }
  return (row.length - low) / row.length;
}

/**
 * One input at a time: how much the answer moves when T, S or leakance alone goes from its p10 to its p90 while the
 * others stay at their medians.
 * Answers: which unknown matters most, so which test is worth doing.
 * Returns [{ input, at_p10_ft, at_p90_ft, low_ft, high_ft }], largest swing first. thickness_ft as above; a dry result
 * is given as the full thickness.
 */
export function sensitivity({ wells, point, boundaries = [], day, T, S, leakance = null, thickness_ft = null }) {
  const middle = { T: T.p50, S: S.p50, leakance: leakance?.p50 ?? 0 };
  const run = (change) => {
    const full = dropAt({ wells, boundaries, point, day, aquifer: { ...middle, ...change } });
    return thickness_ft == null ? full : thinnedDrop(full, thickness_ft).drop_ft ?? thickness_ft;
  };
  const inputs = { T, S, ...(leakance ? { leakance } : {}) };
  return Object.entries(inputs).map(([input, range]) => {
    const at_p10_ft = run({ [input]: range.p10 }), at_p90_ft = run({ [input]: range.p90 });
    return { input, at_p10_ft, at_p90_ft, low_ft: Math.min(at_p10_ft, at_p90_ft), high_ft: Math.max(at_p10_ft, at_p90_ft) };
  }).sort((a, b) => (b.high_ft - b.low_ft) - (a.high_ft - a.low_ft));
}
