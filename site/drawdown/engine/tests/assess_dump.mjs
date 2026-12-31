// Prints what assess.js gives at the 20 test places, for the separate Python check (assess_check.py).
import { readFileSync } from "node:fs";
import { loadSite, feetFrom } from "../site.js";
import { assess, RING_MI } from "../assess.js";
const app = new URL("../../", import.meta.url).pathname, get = (path) => JSON.parse(readFileSync(app + path)), out = [];
for (let s of get("engine/tests/assess_sites.json").sites) {
  const site = await loadSite(s, { radius_mi: 5, get }); let r = assess(s, site);
  if (r.capacity?.field && r.suggest) { s = { ...s, rate_gpd: r.suggest.rate_gpd }; r = assess(s, site); }      // one well only: the check has no well field
  if (!r.ok) { console.error(s.id, r.problems.join(" ")); continue; }
  const way = r.profile.bearing_deg * Math.PI / 180, at = (mi) => ({ x: mi * 5280 * Math.sin(way), y: mi * 5280 * Math.cos(way) }), points = r.rings.map((q, i) => ({ ...at(RING_MI[i]), p10: q.p10, p50: q.p50, p90: q.p90 }));
  if (!r.method.boundaries.length) for (const n of r.neighbors.filter((n) => n.drop).slice(0, 3)) points.push({ ...feetFrom(s, n), ...n.drop });
  const group = r.well.group, key = group === "ALV" ? r.well.unit : group;
  out.push({ id: s.id, lat: s.lat, lon: s.lon, key, method: r.method.code, rate_gpd: s.rate_gpd, gpm: s.rate_gpd / 1440, days: s.days, values: r.values, boundaries: r.method.boundaries, well: { wet: r.well.wet_thickness_ft, cap: r.well.most_it_can_fall_ft }, mile: Object.values(at(1)), sensitivity: r.sensitivity, points, river_states: r.method.river_states && r.method.river_states.map(({ extra_ft, weight, drops }) => ({ extra_ft, weight, drops })) });
}
console.log(JSON.stringify(out));
