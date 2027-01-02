// The pumping well itself: which aquifer it reaches, where it is open, and the resting water level. capacity.js says whether it can make the amount.
import { GROUPS, LOOSE_GROUPS, groupOf, withCommas } from "./names.js";
import { percentile } from "./ensemble.js";
import { MAP_MISS_FT, SAND_LAYERS } from "./column.js";

export const UNCONFINED_SAND = ["ALV", "SEL", "DRF"];
const median = (list) => percentile(Float64Array.from(list).sort(), 0.5);
const feet = (v) => withCommas(Math.round(v));

/** Thickness of a whole aquifer group in the column, feet. */
const thicknessOf = (column, group) => column.filter((l) => GROUPS[group].units.includes(l.code)).reduce((sum, l) => sum + l.bot_ft - l.top_ft, 0);


/**
 * The aquifer layer a hole draws from.
 *   1. Where river, lowlands or buried-valley sand is mapped, the well stays in it, unless its casing is known to pass the bottom of the sand or it goes well below (more than 50 feet beside a big river or in the lowlands; more than the sand's own thickness in a small valley).
 *   2. Otherwise the deepest aquifer it enters by at least 10 feet (or a quarter of a thin layer, but never under 3 feet). Under 5 feet of sand or 10 feet of rock is too thin to count.
 *   3. A hole that ends in shale or soil just short of an aquifer (within 50 feet) is taken to reach it, because the map can miss by that much.
 */
export function unitForDepth(column, depth, casing = null) {
  for (let i = column.length - 1; i >= 0; i--) {
    const { code, top_ft, bot_ft, miss_ft = MAP_MISS_FT } = column[i];
    if (SAND_LAYERS.includes(code) && thicknessOf(column, groupOf(code)) >= 5 && depth >= top_ft + 3 && depth <= bot_ft + miss_ft && !(casing !== null && casing > bot_ft)) return code;
  }
  let slight = null;
  for (let i = column.length - 1; i >= 0; i--) {
    const { code, top_ft, bot_ft } = column[i], into = Math.min(depth, bot_ft) - top_ft, group = groupOf(code);
    if (into <= 0 || !group || thicknessOf(column, group) < (LOOSE_GROUPS.includes(group) ? 5 : 10)) continue;
    if (into >= Math.max(3, Math.min(10, (bot_ft - top_ft) / 4))) return code;
    if (into >= 3) slight ??= code;
  }
  if (slight) return slight;
  const next = column.find((l) => l.top_ft > depth - 10 && groupOf(l.code) && thicknessOf(column, groupOf(l.code)) >= (LOOSE_GROUPS.includes(groupOf(l.code)) ? 5 : 10));
  return next && next.top_ft - depth <= MAP_MISS_FT ? next.code : null;
}

/** Says why a hole of this depth reaches no aquifer, and where the next one starts. */
export function noAquiferText(column, depth) {
  const end = column.find((l) => depth > l.top_ft && depth <= l.bot_ft) ?? column[column.length - 1];
  const next = column.find((l) => l.bot_ft > depth && groupOf(l.code) && thicknessOf(column, groupOf(l.code)) >= 10 && l.bot_ft - l.top_ft >= 5);
  if (groupOf(end.code) && thicknessOf(column, groupOf(end.code)) >= 10) return `A ${feet(depth)}-foot well only just reaches ${end.name}, which starts at ${feet(end.top_ft)} feet. Enter a deeper well.`;
  const name = { SOIL: "soil and loose material", OCU: "shale and tight limestone" }[end.code] ?? end.name;
  return `A ${feet(depth)}-foot well ends in ${name} here, which gives little water.${next ? ` The next aquifer down, ${next.name}, starts at ${feet(next.top_ft)} feet.` : ""}`;
}

/**
 * Where the hole is open. Casing rule when it is not known:
 *   rock: the typical (median) casing of the nearest 15 wells in the same rock, but never above the top of the pumped aquifer;
 *         with fewer than 3 such wells, casing ends at the top of the pumped aquifer.
 *   sand: a screen in the bottom third of the sand the hole goes through, at least 10 feet long.
 */
export function openHole(site, column, group, depth, casing) {
  const layers = column.filter((l) => GROUPS[group].units.includes(l.code)), mappedTop = layers[0].top_ft, mappedBottom = layers[layers.length - 1].bot_ft;
  // A sand well a little deeper than the mapped sand is taken to end in sand; a well just short of an aquifer is taken to reach it.
  const deeper = LOOSE_GROUPS.includes(group) && depth > mappedBottom && depth <= mappedBottom + (layers[layers.length - 1].miss_ft ?? 0), short = depth < mappedTop + 10, bottom = deeper ? depth : mappedBottom, top = short ? Math.max(0, depth - 20) : mappedTop;
  const map_note = deeper ? `The well goes ${feet(depth - mappedBottom)} feet below the mapped bottom of this sand. The map can miss by that much, so the sand is taken to reach the bottom of the well.` : short ? `The map puts the top of this aquifer at ${feet(mappedTop)} feet. The map can miss by up to ${MAP_MISS_FT} feet, so this well is taken to reach it.` : null;
  const end = Math.min(depth, bottom), into = end - top;
  if (casing !== null) return { from: casing, to: depth, top, bottom, map_note, note: "Casing depth as you entered it.", known: true };
  if (LOOSE_GROUPS.includes(group)) {
    const screen = Math.min(into, Math.max(10, into / 3));
    return { from: Math.round(end - screen), to: Math.min(depth, bottom), top, bottom, map_note, known: false, note: `Casing not given: the bottom third of the aquifer is assumed open, ${feet(end - screen)} to ${feet(end)} feet.` };
  }
  const near = site.wells.filter((w) => groupOf(w.unit) === group && w.casing_ft > 0 && w.casing_ft < (w.depth_ft ?? 0) - 5).slice(0, 15);
  const typical = near.length >= 3 ? median(near.map((w) => w.casing_ft)) : null, latest = end - Math.min(20, into / 2);
  const from = Math.round(Math.min(latest, Math.max(top, typical ?? top)));
  const note = typical === null || typical < top ? `Casing not given: it is assumed to end at the top of the pumped aquifer, ${feet(from)} feet.`
    : `Casing not given: ${feet(from)} feet is assumed, the typical casing of ${near.length} nearby wells in the same rock.`;
  return { from, to: depth, top, bottom, map_note, note, known: false };
}

/**
 * Resting water level: median of nearby wells in the same aquifer and of similar depth, then the wider map, then a stated assumption.
 * dry = nearby wells find their water below the bottom of this well or of its aquifer.
 */
export function restingLevel(site, group, depth, open, mapStatic) {
  const same = site.wells.filter((w) => w.water_ft !== null && w.water_ft >= 0 && groupOf(w.unit) === group && (w.depth_ft === null || w.water_ft < w.depth_ft));
  const alike = same.filter((w) => w.depth_ft > depth / 2 && w.depth_ft < depth * 2), used = (alike.length >= 3 ? alike : same).slice(0, 15);
  const reach = Math.min(depth, open.bottom);
  if (used.length) {
    const level = Math.round(median(used.map((w) => w.water_ft))), many = used.length >= 3;
    if (many || mapStatic === null || mapStatic === undefined || mapStatic >= reach) return { ft: level, basis: "nearby", n: used.length, dry: level >= reach,
      note: many ? `Median of the ${used.length} nearest wells in the same aquifer, as drillers reported it.` : `From ${used.length} nearby well${used.length === 1 ? "" : "s"} in the same aquifer.` };
  }
  if (mapStatic !== null && mapStatic !== undefined && mapStatic < reach) return { ft: Math.round(mapStatic), dry: false, note: group === "ALV" ? "From the USGS map of water levels, spring 2018." : "Median of the nearest logged wells in the same aquifer, within 25 miles.", basis: "map", n: null };
  const guess = Math.round(LOOSE_GROUPS.includes(group) ? Math.min(open.top + 15, reach / 2) : reach / 3);
  return { ft: guess, dry: false, note: `No water level on record nearby fits this well, so ${feet(guess)} feet is assumed.`, basis: "assumed", n: 0 };
}
