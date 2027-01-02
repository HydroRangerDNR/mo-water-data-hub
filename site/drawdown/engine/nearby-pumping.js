// Other pumping wells near a site, from public pumping rates, and the extra drop their pumping adds.
//
// The DNR county workbook (Start Here, step 3) says: "Add results for every nearby pumping well." That needs each
// well's real pumping rate. Only two public sources give one for wells at known places (data/pumping/README.md lists
// every source checked): the Census of Missouri Public Water Systems (average daily use of each community water
// system, spread evenly over its active wells) and the U.S. Energy Information Administration's cooling water data
// (plants whose only reported source is wells). tools/make_pumping.py builds data/pumping/ from them.
//
// A driller's tested yield or a pump's capacity is what a well CAN pump, not what it does, so neither is ever used
// here as a rate.
//
// Units: feet, days, gallons per minute (gpm). x is feet east and y feet north of the site, the same frame assess.js
// uses for neighbor wells (feetFrom(site.point, ...)).
import { squaresAround } from "./wells.js";
import { milesBetween, feetFrom } from "./site.js";
import { drawdown } from "./drawdown.js";
import { groupOf, GROUPS, withCommas } from "./names.js";

export const PUMPING_INDEX = "data/pumping/index.json";
export const PUMPING_RADIUS_MI = 10;          // how far to look when the caller does not say

// Sentences for the method notes. Each one says what was and was not counted, so a reader never takes a missing
// well for a well that does not pump.
const NOT_COVERED = "Other wells, such as those of homes, farms, businesses and industry, have no public pumping rates, so they are not included.";
export const NOTE_NOT_LOADED = "The list of public pumping rates could not be opened, so drawdown from other pumping wells is not included.";
export const noteNoneNear = (radius_mi, noRate = 0) =>
  `No well with a usable public pumping rate is within ${milesWords(radius_mi)} of this site, so drawdown from other pumping wells is not included. ` +
  (noRate ? `${plural(noRate, "community water system well is", "community water system wells are")} that close, but the census gives no usable average for ${noRate === 1 ? "its system" : "their systems"}. ` : "") +
  "The only public pumping rates found are for community water system wells and a few wells reported to the U.S. Energy Information Administration. " + NOT_COVERED;

const milesWords = (mi) => (+mi === 1 ? "1 mile" : `${+(+mi).toFixed(2)} miles`);
const plural = (n, one, many) => `${withCommas(n)} ${n === 1 ? one : many}`;
const sourceOf = (sources, id) => sources.find((s) => s.id === id) ?? sources[id] ?? { id, title: "not available", link: null, period: null };

/** The note when wells were found: how many, from which sources, and what is left out. */
function noteAdded({ wells, other_aquifer, no_rate }, radius_mi, sources) {
  const from = [...new Set(wells.map((w) => w.source_id))].sort().map((id) => sourceOf(sources, id)).map((s) => (s.id === 0
    ? `community water system wells (${s.title}; each system's average daily use is spread evenly over its active wells)`
    : `wells reported to the U.S. Energy Information Administration (${s.period ?? "period not available"}; placed at the plant)`));
  const unknown = wells.filter((w) => w.group === null).length;
  return [
    `Drawdown from ${plural(wells.length, "other pumping well", "other pumping wells")} within ${milesWords(radius_mi)} is added, using public average pumping rates: ${from.join(" and ")}.`,
    unknown ? `${plural(unknown, "of them has", "of them have")} no recorded aquifer and ${unknown === 1 ? "is" : "are"} counted as open to the same aquifer.` : "",
    other_aquifer.length ? `${plural(other_aquifer.length, "well", "wells")} open to a different aquifer ${other_aquifer.length === 1 ? "is" : "are"} not added.` : "",
    no_rate.length ? `${plural(no_rate.length, "community water system well", "community water system wells")} nearby ${no_rate.length === 1 ? "has" : "have"} no usable average in the census and ${no_rate.length === 1 ? "is" : "are"} not added.` : "",
    NOT_COVERED
  ].filter(Boolean).join(" ");
}

/**
 * Wells with a public pumping rate near a site.
 * site: the object from loadSite (only site.point = { lat, lon } is read), or a plain { lat, lon }.
 * radius_mi: how far to look. get(path): returns the parsed file, or a promise of it (paths start at the app folder).
 * group: optional aquifer group of the new well ("OZ", "ALV", ...; see names.js). Wells whose aquifer is known to be a
 *   different group go to other_aquifer instead of wells; wells with no recorded aquifer stay in wells.
 * Returns { available, note, radius_mi, wells, other_aquifer, no_rate, sources, made }. Each well:
 *   { id, label, gpm, rate_gpd, source, source_id, link, period, distance_mi, lat, lon, x, y, aquifer, unit, group,
 *     system, wells_sharing, placed, depth_ft, casing_ft }, nearest first. no_rate holds community water system wells
 *   nearby whose census average cannot be used (gpm null, with why); they are never counted as pumping zero.
 * available is false when the list cannot be opened or no well with a usable rate is within radius_mi; note says which,
 * in a plain sentence for the method notes.
 */
export async function nearbyPumping({ site, radius_mi = PUMPING_RADIUS_MI, get, group = null }) {
  const point = site?.point ?? site;
  if (!Number.isFinite(point?.lat) || !Number.isFinite(point?.lon)) throw new RangeError("nearbyPumping needs a site with a latitude and longitude.");
  if (!(radius_mi > 0)) throw new RangeError("radius_mi must be more than 0 miles.");
  if (group !== null && !(group in GROUPS)) throw new RangeError(`group must be one of ${Object.keys(GROUPS).join(", ")}, or null.`);
  const empty = (note, extra = {}) => ({ available: false, note, radius_mi, wells: [], other_aquifer: [], no_rate: [], sources: [], made: null, ...extra });

  let index, squares;
  try {
    index = await get(PUMPING_INDEX);
    const listed = squaresAround(point, radius_mi).filter((name) => name in (index.squares ?? {}));
    squares = await Promise.all(listed.map((name) => get(`data/pumping/${name}.json`)));
  } catch (error) {
    return empty(NOTE_NOT_LOADED, { error: String(error?.message ?? error) });
  }

  const sources = index.sources ?? [], found = [];
  for (const record of squares.flat()) {
    const distance_mi = milesBetween(point, record);
    if (distance_mi > radius_mi) continue;
    const source = sourceOf(sources, record.source);
    found.push({
      id: record.id, label: record.label, gpm: record.gpm ?? null, rate_gpd: record.gpm == null ? null : record.gpm * 1440,
      source: source.title, source_id: record.source, link: source.link ?? null, period: record.period ?? null,
      distance_mi: +distance_mi.toFixed(3), lat: record.lat, lon: record.lon, ...feetFrom(point, record),
      aquifer: record.aquifer ?? null, unit: record.unit ?? null, group: record.unit ? groupOf(record.unit) : null,
      system: record.system ?? null, wells_sharing: record.wells_sharing ?? null, placed: record.placed ?? null,
      depth_ft: record.depth_ft ?? null, casing_ft: record.casing_ft ?? null, ...(record.why ? { why: record.why } : {})
    });
  }
  found.sort((a, b) => a.distance_mi - b.distance_mi || a.id.localeCompare(b.id));
  const sameAquifer = (w) => group === null || w.group === null || w.group === group;
  const lists = {
    wells: found.filter((w) => w.gpm > 0 && sameAquifer(w)),
    other_aquifer: found.filter((w) => w.gpm > 0 && !sameAquifer(w)),
    no_rate: found.filter((w) => !(w.gpm > 0) && sameAquifer(w))
  };
  const made = index.made ?? null;
  if (!lists.wells.length) return empty(noteNoneNear(radius_mi, lists.no_rate.length), { ...lists, sources, made });
  return { available: true, note: noteAdded(lists, radius_mi, sources), radius_mi, ...lists, sources, made };
}

/**
 * The extra drop at each receptor from the nearby pumping wells, feet.
 * Superposition: drops from separate wells add up exactly for this linear flow equation, so each well is worked out on
 * its own with drawdown() from drawdown.js (Theis, or Hantush-Jacob with leakage, plus image wells for rivers and walls)
 * and the results are summed. Working one well at a time lets each well have its own side of a river or wall.
 * Each nearby well is taken as pumping its average rate for the same number of days as the new well, the way the
 * workbook's calculator adds wells. The caller passes only wells open to the same aquifer as the receptors.
 * wells: from nearbyPumping (x, y feet from the site, gpm); aquifer: { T, S, leakance }; receptors: [{ x, y, id? }];
 * day: days of pumping; boundaries: the site's rivers and walls (see boundaries.js).
 * A receptor that IS one of the pumping wells (same id) gets nothing from its own pumping: that is the well's own
 * operating drop, not an added one.
 * Returns { drops: ft per receptor, by_well: [{ id, label, gpm, drops, sides }], notes }.
 */
export function addedDrops({ wells, aquifer, receptors, day, boundaries = [] }) {
  const total = new Array(receptors.length).fill(0), by_well = [], notes = [];
  for (const well of wells ?? []) {
    if (!(well.gpm > 0) || !Number.isFinite(well.x) || !Number.isFinite(well.y)) {
      notes.push(`${well.label ?? well.id} has no usable rate or place and is not added.`);
      continue;
    }
    const result = drawdown({ wells: [{ x: well.x, y: well.y, gpm: well.gpm }], receptors, aquifer, day, boundaries });
    const isOwn = (i) => receptors[i].id != null && receptors[i].id === well.id;
    const drops = Array.from(result.drops, (ft, i) => (isOwn(i) ? 0 : ft));
    if (receptors.some((_, i) => isOwn(i))) notes.push(`${well.label ?? well.id} is itself a receptor; its own pumping is not added to it.`);
    drops.forEach((ft, i) => { total[i] += ft; });
    by_well.push({ id: well.id, label: well.label ?? well.id, gpm: well.gpm, drops, sides: result.sides });
    for (const note of result.notes) if (!notes.includes(note)) notes.push(note);
  }
  if (!by_well.length) notes.push("No nearby pumping well was added.");
  return { drops: total, by_well, notes };
}
