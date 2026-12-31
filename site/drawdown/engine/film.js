// Drops through time: the lines on the time chart and the frames of the time film. Both show the middle (p50) of the 400 draws.
// Pumping runs from day 0 to `days`; after that the water level recovers.
import { makeField, fieldDrops, reachNeeded } from "./drawdown.js";
import { makeMixedField, mixedDrops, linesWithBed, MIDDLE_BED } from "./riverbed.js";

const FRACTIONS = [0.01, 0.02, 0.04, 0.08, 0.15, 0.25, 0.4, 0.6, 0.8, 1];      // key days, as shares of the pumping time; the film reads between them

/** The middle value of a list, by the same rule as percentile(list, 0.5) in ensemble.js. */
function middleOf(list) {
  const n = list.length, k = n >> 1, high = nth(list, k);
  if (n % 2) return high;
  let low = -Infinity; for (let i = 0; i < k; i++) if (list[i] > low) low = list[i];
  return (low + high) / 2;
}
/** Puts the k-th smallest number at place k, with smaller ones before it, without sorting the whole list. About four times faster than sort(). */
function nth(list, k) {
  let from = 0, to = list.length - 1;
  while (from < to) {
    const pick = list[(from + to) >> 1]; let i = from, j = to;
    while (i <= j) { while (list[i] < pick) i++; while (list[j] > pick) j--; if (i <= j) { const t = list[i]; list[i] = list[j]; list[j] = t; i++; j--; } }
    if (k <= j) to = j; else if (k >= i) from = i; else break;
  }
  return list[k];
}

/** Everything the film needs. wells: rates at times = 1 (a rate change with no other wells only changes `times`). */
export function makeFilm({ wells, points, lines, draws, days, minRadiusFt }) {
  return { wells: wells.map((w) => ({ ...w, startDay: 0, stopDay: days })), points, lines, draws, days, minRadiusFt, field: null, keys: new Map() };
}

/** Middle drop at every point on one exact day, all 400 draws, before thinning. */
export function middleOnDay(film, day) {
  if (!(day > 0)) return new Float64Array(film.points.length);
  film.field ??= makeMixedField({ wells: film.wells, receptors: film.points, lines: film.lines, draws: film.draws, lastDay: 2 * film.days, minRadiusFt: film.minRadiusFt });
  const rows = mixedDrops(film.field, day), n = film.draws.length;
  return Float64Array.from(film.points, (_, i) => Math.max(0, middleOf(rows.subarray(i * n, (i + 1) * n))));
}

/** A key day, worked out the first time it is needed and then kept. */
function keyDay(film, day) {
  if (!film.keys.has(day)) film.keys.set(day, middleOnDay(film, day));
  return film.keys.get(day);
}

/** Middle drop at every point on any day, read between the two nearest key days. */
export function frame(film, day) {
  const { days } = film, after = day > days, elapsed = Math.min(after ? day - days : day, days), base = after ? days : 0;
  if (!(elapsed > 0)) return keyDay(film, base);
  const k = FRACTIONS.findIndex((f) => f * days >= elapsed * (1 - 1e-12)), high = FRACTIONS[k] * days, b = keyDay(film, base + high);
  if (Math.abs(high - elapsed) < 1e-9 * days) return b;
  const low = k ? FRACTIONS[k - 1] * days : 0, a = keyDay(film, base + low), share = k ? Math.log(elapsed / low) / Math.log(high / low) : elapsed / high;
  return a.map((v, i) => v + share * (b[i] - v));
}

/** How the drop inside the pumping well moves through time, as a share of its value on the day pumping stops (middle values only). */
export function wellShare(film, middle, day) {
  film.inside ??= makeField({ wells: film.wells, receptors: [{ x: 0, y: 0 }], boundaries: linesWithBed(film.lines, MIDDLE_BED.extra_ft), reachFt: reachNeeded([middle], 2 * film.days), minRadiusFt: 0.5 });
  const at = (d) => (d > 0 ? fieldDrops(film.inside, middle, d)[0] : 0), end = at(film.days);
  return end > 0 ? Math.max(0, at(Math.min(day, 2 * film.days)) / end) : 0;
}
