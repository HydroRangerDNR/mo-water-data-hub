// How well the river is connected to the sand is the biggest unknown beside a big river, so it is part of the range.
// Silt on the riverbed holds water back. That works like moving the river farther from the well, so each state of the bed is an extra distance.
// The extra distance for a bed of leakance L (1/day) under a river of width w is B / tanh(w / B), with B = sqrt(T / L).
import { makeField, fieldDropsForDraws, reachNeeded } from "./drawdown.js";

/** The three states and how often each is drawn. 270 feet is the high end of the one published case; 1,800 feet is the high-end assumption of the hub's present public tool. */
export const RIVERBED = [
  { id: "open", label: "Open riverbed", extra_ft: 0, weight: 0.4 },
  { id: "partly_silted", label: "Partly silted riverbed", extra_ft: 270, weight: 0.4 },
  { id: "silted", label: "Silted riverbed", extra_ft: 1800, weight: 0.2 }
];
export const MIDDLE_BED = RIVERBED[1];         // the state in the middle of the mix, used where one river distance is needed

/** What the one published riverbed we found says about the three distances. */
export const RIVERBED_CHECK = { title: "USGS WRI 96-4250 (Kelly, 1996), table 1 and page 31, Missouri River at Kansas City and Independence", link: "https://pubs.usgs.gov/publication/wri964250",
  text: "A calibrated USGS model there calls the river well connected. It treats the bed as 1 meter thick and 0.1 to 0.4 times as open as the sand around it. At the Sugar Creek transmissivity that equals about 30 to 270 feet of extra distance, so 270 feet stands for the partly silted state. No published value was found for a badly silted reach: 1,800 feet is assumed, the high end used by the hub's present public tool." };

/** Which state each of the draws gets. The order was picked so that every state holds an even spread of T and S. */
function stateOfDraw(i, count) {
  const rank = ((91 * i + 273) % count) / count;
  let sum = 0;
  return RIVERBED.findIndex((s) => (sum += s.weight) > rank + 1e-12);
}

const sameWay = (a, b) => Math.abs(((a - b + 540) % 360) - 180) < 1;

/** The lines with the river moved out by `extra_ft`. A wall behind the river is dropped: the river, wherever it is placed, stands in front of it. */
export function linesWithBed(lines, extra_ft) {
  const river = lines.find((l) => l.kind === "river");
  if (!river) return lines;
  const grow = (river.distance_ft + extra_ft) / river.distance_ft;
  return lines.filter((l) => l.kind === "river" || !sameWay(l.toward_deg, river.toward_deg))
    .map((l) => (l === river ? { ...l, distance_ft: l.distance_ft + extra_ft, x: l.x * grow, y: l.y * grow } : l));
}

/**
 * Sets up drops for all the draws at once. With a river, each draw uses its own state of the riverbed; without one, there is a single state.
 * lastDay: the latest day that will be asked for. onlyBed: use this one state for every draw, to compare the states.
 */
export function makeMixedField({ wells, receptors, lines, draws, lastDay, minRadiusFt, onlyBed = null }) {
  const states = onlyBed ? [onlyBed] : lines.some((l) => l.kind === "river") ? RIVERBED : [RIVERBED[0]], which = draws.map((_, i) => (states.length > 1 ? stateOfDraw(i, draws.length) : 0));
  const parts = states.map((state, k) => {
    const members = which.flatMap((s, i) => (s === k ? [i] : [])), own = members.map((i) => draws[i]);
    return { state, members, draws: own, field: makeField({ wells, receptors, boundaries: linesWithBed(lines, state.extra_ft), reachFt: reachNeeded(own, lastDay), minRadiusFt }) };
  });
  return { parts, count: receptors.length, nDraws: draws.length, sides: [...parts[0].field.sides], notes: parts[0].field.notes };
}

/** Drops on one day: result[i * draws + d] is the drop at point i in draw d, feet. */
export function mixedDrops(mixed, day) {
  if (mixed.parts.length === 1) return fieldDropsForDraws(mixed.parts[0].field, mixed.parts[0].draws, day);
  const all = new Float64Array(mixed.count * mixed.nDraws);
  for (const { field, draws, members } of mixed.parts) {
    const rows = fieldDropsForDraws(field, draws, day), n = members.length;
    for (let i = 0; i < mixed.count; i++) for (let k = 0; k < n; k++) all[i * mixed.nDraws + members[k]] = rows[i * n + k];
  }
  return all;
}
