// Puts a pumping amount beside the gaged streams of the well's own watershed and downstream of it.
// It compares amounts. The share a well takes from a stream is worked out elsewhere, in stream.js.
// Flows are cubic feet a second. The gage facts come from data/streams/, packed by tools/make_streams.py.
import { milesBetween } from "./site.js";
import { GALLONS_PER_FT3 } from "./units.js";

const SECONDS_PER_DAY = 86400;

/** Gallons a day to cubic feet a second. 1,000,000 gallons a day is 1.547. */
export const gpdToCfs = (gpd) => gpd / GALLONS_PER_FT3 / SECONDS_PER_DAY;

/** True when a point is inside a shape made of rings (a second ring is a hole). */
export function insideRings(rings, lat, lon) {
  let inside = false;
  for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[j], [bx, by] = ring[i];
    if ((ay > lat) !== (by > lat) && lon < (bx - ax) * (lat - ay) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

/** The river basins whose box holds the point. index = data/streams/index.json. */
export const basinsAround = (index, { lat, lon }) => Object.keys(index.basins).filter((code) => {
  const [w, s, e, n] = index.basins[code].box;
  return lon >= w && lon <= e && lat >= s && lat <= n;
});

/** The small watershed the point is in, or null outside every one of them. basins = the opened basin files. */
export function watershedAt(basins, { lat, lon }) {
  for (const basin of basins) for (const shed of basin.watersheds) if (insideRings(shed.rings, lat, lon)) return { ...shed, basin: basin.code, basin_name: basin.name };
  return null;
}

const BIG_RIVER_SQMI = 20000;                 // the Missouri and the Mississippi: one gage on them is enough
const FAR_MI = 100;

/** True when a gage has a low flow or an August flow to compare with. */
const hasLow = (g) => g.low !== null || g.august !== null;

/**
 * The gages to show, nearest first along the water.
 *   "own"        inside the well's own small watershed (at most two, the larger streams first)
 *   "down"       on the river below that watershed, in order (at most three)
 *   "near"       only when nothing else is found: same river basin, but not downstream
 * A downstream gage is passed over when it has no low flow to show, drains less than 15 percent more land than the one before it,
 * or is outside Missouri when two gages are already found. The list ends at the first gage on a very large river, or 100 miles away.
 */
export function chooseGages(shed, index, point, { most = 4 } = {}) {
  const gage = (id) => ({ id, ...index.gages[id], miles: milesBetween(point, index.gages[id]) });
  const own = shed.own.map(gage).sort((a, b) => (b.drains_sqmi ?? 0) - (a.drains_sqmi ?? 0)).filter(hasLow).slice(0, 2).map((g) => ({ ...g, where: "own" }));
  const down = [];
  for (const g of shed.down.map(gage)) {
    const before = down.at(-1);
    const shown = own.length + down.length;
    if (shown >= most || down.length >= 3 || [...own, ...down].some((o) => o.drains_sqmi > BIG_RIVER_SQMI) || (shown > 1 && g.miles > FAR_MI)) break;
    if (!hasLow(g) || own.some((o) => o.id === g.id) || (!g.in_missouri && shown > 1)) continue;
    if (before && g.drains_sqmi !== null && before.drains_sqmi !== null && g.drains_sqmi < before.drains_sqmi * 1.15) continue;
    down.push({ ...g, where: "down" });
  }
  if (own.length + down.length) return [...own, ...down];
  return Object.keys(index.gages).map(gage).filter((g) => g.basin === shed.basin && hasLow(g)).sort((a, b) => a.miles - b.miles).slice(0, 2).map((g) => ({ ...g, where: "near" }));
}

/** The gage the answer sentence names: the first one with a driest-week flow, else the first one. */
export const mainGage = (gages) => gages.find((g) => g.low !== null) ?? gages[0] ?? null;

const PARTS = [[1 / 10, "a tenth"], [1 / 9, "a ninth"], [1 / 8, "an eighth"], [1 / 7, "a seventh"], [1 / 6, "a sixth"], [1 / 5, "a fifth"], [1 / 4, "a quarter"], [1 / 3, "a third"], [2 / 5, "two fifths"], [1 / 2, "half"], [3 / 5, "three fifths"], [2 / 3, "two thirds"], [3 / 4, "three quarters"]];

/** One amount against another in plain words, ready for "... what the river carries". */
export function inWords(amount, flow) {
  const share = amount / flow;
  if (share < 0.001) return "less than a thousandth of";
  if (share < 0.01) return `about ${(share * 100).toPrecision(1)} percent of`;
  if (share < 0.095) return `about ${Math.round(share * 100)} percent of`;
  if (share < 0.85) return `about ${PARTS.reduce((best, part) => (Math.abs(Math.log(part[0] / share)) < Math.abs(Math.log(best[0] / share)) ? part : best))[1]} of`;
  if (share < 1.15) return "about the same as";
  if (share >= 1.9 && share < 2.1) return "about twice";
  return `about ${share < 10 ? +share.toFixed(1) : Math.round(share).toLocaleString("en-US")} times`;
}

/** A flow with as many figures as it can carry: 0.32, 3.1, 51, 1,830, 21,000. */
export function flowText(cfs) {
  if (cfs === 0) return "0";
  if (cfs < 0.01) return "less than 0.01";
  if (cfs < 10) return String(+cfs.toPrecision(2));
  return Math.round(cfs < 1000 ? cfs : +cfs.toPrecision(3)).toLocaleString("en-US");
}

/** Whole days between a flow's date and today, both as "2026-12-27". */
export const daysOld = (date, today) => Math.round((Date.parse(today + "T00:00Z") - Date.parse(date + "T00:00Z")) / 864e5);

/** "the James River near Boaz", but "Big Creek near Blairstown" with no "the". */
export const streamName = (gage) => `${/(river|fork|meramec|bourbeuse)$/i.test(gage.river) ? "the " : ""}${gage.river} ${gage.spot}`.trim();

/** The answer in one or two sentences. */
export function answerSentence(rate_gpd, gage) {
  const amount = gpdToCfs(rate_gpd), start = `${rate_gpd.toLocaleString("en-US")} gallons a day is ${flowText(amount)} cubic feet a second`;
  if (!gage) return `${start}. No gaged stream was found in this watershed or below it.`;
  const name = streamName(gage), august = gage.august && gage.august.middle > 0 ? `${inWords(amount, gage.august.middle)} what it carries on a usual August day` : null;
  if (gage.low && gage.low.cfs >= 0.005) return `${start}, ${inWords(amount, gage.low.cfs)} what ${name} carries in its driest week in ten years.`;
  if (gage.low) return `${start}. In its driest week in ten years, ${name} stops flowing.${august ? ` The amount is ${august}.` : ""}`;
  return `${start}${gage.august && gage.august.middle > 0 ? `, ${inWords(amount, gage.august.middle)} what ${name} carries on a usual August day` : ""}.`;
}
