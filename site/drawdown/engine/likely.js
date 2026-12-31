// Which aquifer a large well would most likely use at a place, and how deep that well would be.
import { columnAt } from "./column.js";
import { GROUPS, groupOf, boundariesFor } from "./method.js";
import { valuesFor } from "./values.js";
import { openHole, restingLevel, UNCONFINED_SAND } from "./pumpedwell.js";
import { prepareWell, capacityOf, listedNearby } from "./capacity.js";
import { placeNeighbors } from "./wellunits.js";

export const LIKELY_RULE = "Only aquifers with a yield on record within 25 miles count, plus the sand of the big rivers and the Bootheel. The shallowest fresh one where one well can make the amount. If none can, the shallowest salty one that can, marked as salty. If none can at all, the fresh one where a well makes the most.";

/** One aquifer at this place, tried with a well through its full thickness. */
export function tryAquifer(site, column, group, { gpm, days, saline }) {
  const layers = column.filter((l) => GROUPS[group].units.includes(l.code)), last = layers[layers.length - 1], depth = last.bot_ft;
  if (depth - layers[0].top_ft < 5) return null;
  const open = openHole(site, column, group, depth, null), values = valuesFor(site, group, column, open, { T: null, S: null, leakance: null }, days);
  if (!values) return null;
  const level = restingLevel(site, group, depth, open, values.static_map_ft), { lines } = boundariesFor({ group, site, column, needed_gpm: gpm, river: "auto", walls: "auto" });
  const thickness = UNCONFINED_SAND.includes(last.code) ? Math.max(3, open.bottom - Math.max(level.ft, open.top)) : null;
  const near = site.wells.filter((w) => groupOf(w.unit) === group), sides = lines.length && near.length ? placeNeighbors(site, group, lines, near) : null, same = near.map((w, i) => ({ ...w, side: sides ? sides[i].side : "same" })), capacity = capacityOf(prepareWell({ days, group, values, open, depth, level: level.ft, boundaries: lines, others: [], thickness, listed: listedNearby(same, depth), sandRule: values.sand_rule }), gpm);
  return { group, unit: last.code, depth_ft: depth, top_ft: open.top, values, lines, thickness, cap: thickness ?? Math.max(3, open.bottom - level.ft), capacity, salty: saline === 1 && ["OZ", "STF"].includes(group) };
}

/** The most likely aquifer for a large well, by LIKELY_RULE. Returns null where no aquifer is mapped. */
export function likelyAquifer(site, { gpm = 1e6 / 1440, days = 180, column = null } = {}) {
  column ??= columnAt(site, site.point.lat, site.point.lon)?.column;
  if (!column) return null;
  const { row, col } = site.grid.cellOf(site.point.lat, site.point.lon), saline = site.grid.at("saline_flag", row, col);
  const counts = (t) => t.capacity.best_nearby_gpm !== null || (t.group === "ALV" && (t.unit === "SEL" || site.valley?.big_river)), can = (t) => counts(t) && t.capacity.verdict !== "no", tries = [];
  // Layers run from the top down, so the first that fits is the shallowest, and the deeper ones need not be tried.
  for (const group of new Set(column.map((l) => groupOf(l.code)).filter(Boolean))) { const one = tryAquifer(site, column, group, { gpm, days, saline }); if (!one) continue; if (can(one) && !one.salty) return one; tries.push(one); }
  const most = (list) => [...list].sort((a, b) => b.capacity.max_gpm - a.capacity.max_gpm)[0], fresh = tries.filter((t) => !t.salty);
  return tries.find(can) ?? most(fresh.filter(counts)) ?? most(fresh) ?? most(tries) ?? null;
}

/** A depth to start with at a new place: a well through the aquifer a large well would most likely use. null when no aquifer is mapped. */
export function suggestWell(site, { rate_gpd = 1e6, days = 180 } = {}) {
  const one = likelyAquifer(site, { gpm: rate_gpd / 1440, days });
  return one && { depth_ft: one.depth_ft, unit: one.unit, group: one.group, salty: one.salty, verdict: one.capacity.verdict, rule: LIKELY_RULE };
}
