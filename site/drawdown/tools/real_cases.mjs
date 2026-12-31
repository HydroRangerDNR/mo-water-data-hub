// Writes the full answer for four well-known places, for the screen builders. node tools/real_cases.mjs <folder>
// Each file is the whole result, with the county method on it (result.mgs_method: worst case, central value and range,
// rating, site test, disagreement and karst runs, drought rows and nearby pumping). The printed line gives both: the
// statewide map's answer and the county method's numbers at the same reading distance (1 mile).
import { readFileSync, writeFileSync } from "node:fs";
import { loadSite } from "../engine/site.js";
import { assess } from "../engine/assess.js";
import { feetText } from "../engine/names.js";
const app = new URL("../", import.meta.url).pathname, get = (path) => JSON.parse(readFileSync(app + path));
export const CASES = { vernon: { lat: 38.0191, lon: -94.2937, depth_ft: 1050, rate_gpd: 1e6, days: 180 }, sugarcreek: { lat: 39.13274, lon: -94.43694, depth_ft: 90, rate_gpd: 1e6, days: 180 },
  sikeston: { lat: 36.88, lon: -89.59, depth_ft: 120, rate_gpd: 1e6, days: 180 }, kirksville: { lat: 40.19, lon: -92.58, depth_ft: 250, rate_gpd: 50000, days: 180 } };

/** The county method in one line: which values, the worst case, the central value with its range, the rating and the site test. */
export function methodLine(result) {
  const m = result.mgs_method;
  if (!m) return "county method: none (no answer here)";
  const values = m.values_used.row_key ? `${m.values_used.row_key} (${m.values_used.values_version})` : "statewide map (no county row)";
  return `county method at ${m.central.at_mi} mi: ${values}; worst ${feetText(m.worst.drop_ft_at_check)} ft; central ${feetText(m.central.drop_ft_at_check)} ft (${feetText(m.central.range.low_ft)} to ${feetText(m.central.range.high_ft)}); `
    + `rating ${m.rating.value ?? "not available"}; site test ${m.site_test.needed ? "needed" : "not called for"}${m.disagreement ? "; DISAGREEMENT, both run" : ""}${m.karst ? "; karst runs" : ""}; `
    + `drought ${m.drought.compared} of ${m.drought.wells.length} compared; nearby pumping ${m.nearby_pumping.available ? `${m.nearby_pumping.wells.length} wells` : "not available"}`;
}

if (process.argv[2]) for (const [name, scenario] of Object.entries(CASES)) {
  const site = await loadSite(scenario, { radius_mi: 5, get }), result = assess(scenario, site);
  writeFileSync(`${process.argv[2]}/real_${name}.json`, JSON.stringify(result, null, 1));
  console.log(name, result.ok, result.problems.join(" "), result.headline?.answer, result.headline?.range, "|", methodLine(result));
}
