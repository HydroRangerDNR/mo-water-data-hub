// Asks the tool whether each public supply well could make the amount DNR's own list says it makes. node tools/yield_test.mjs  -> tools/yield_test.json
// Each well is tried twice: with its own record hidden (the fair test of the formula and its neighbors), and as the tool really runs.
import { readFileSync, writeFileSync } from "node:fs";
import { loadSite } from "../engine/site.js";
import { assess } from "../engine/assess.js";
import { groupOf } from "../engine/names.js";
const app = new URL("../", import.meta.url).pathname, files = new Map(), get = (path) => { if (!files.has(path)) files.set(path, JSON.parse(readFileSync(app + path))); return files.get(path); };
const index = get("data/wells/index.json"), all = [];
for (const name of Object.keys(index.squares)) { const s = get(`data/wells/${name}.json`); s.id.forEach((id, i) => { if (id.startsWith("PW") && s.unit_how[i] === 3 && s.yield_gpm[i] > 0 && s.depth_ft[i] > 0) all.push({ id, lat: s.lat[i], lon: s.lon[i], depth: s.depth_ft[i], casing: s.casing_ft[i], gpm: s.yield_gpm[i], unit: index.units[s.unit[i]] }); }); }
const sand = all.filter((w) => groupOf(w.unit) === "ALV"), rock = all.filter((w) => !["ALV", "DRF", "BVD", "WLX", "MCN"].includes(groupOf(w.unit))), deepSand = all.filter((w) => ["WLX", "MCN"].includes(groupOf(w.unit)));
const step = Number(process.argv[2] ?? 4), sets = { "river and lowlands sand": sand, "rock": rock.filter((_, i) => i % step === 0), "Wilcox and McNairy sand": deepSand }, report = { made: "2026-12-30", days: 1, note: "Verdict at each well's own listed yield, for one day. Hidden = the well's own record, and any other at the same spot, left out.", sets: {} };
for (const [name, wells] of Object.entries(sets)) {
  const tally = { wells: wells.length, right_aquifer: 0, hidden: { yes: 0, stretch: 0, no: 0, none: 0 }, as_run: { yes: 0, stretch: 0, no: 0, none: 0 }, cannot: [] };
  for (const w of wells) {
    const site = await loadSite(w, { radius_mi: 5, get }), ask = { lat: w.lat, lon: w.lon, depth_ft: w.depth, rate_gpd: w.gpm * 1440, days: 1 }; if (!site.place.in_missouri) { tally.wells--; continue; }
    const others = { ...site, wells: site.wells.filter((x) => x.id !== w.id && x.dist_mi > 0.02) }, hidden = assess(ask, others), full = assess(ask, site);
    if (groupOf(hidden.well?.unit) === groupOf(w.unit)) tally.right_aquifer++;
    tally.hidden[hidden.capacity?.verdict ?? "none"]++; tally.as_run[full.capacity?.verdict ?? "none"]++;
    if ((hidden.capacity?.verdict ?? "no") === "no") tally.cannot.push({ id: w.id, lat: w.lat, lon: w.lon, depth_ft: w.depth, gpm: w.gpm, unit: w.unit, tool_unit: hidden.well?.unit ?? null, allows_gpm: hidden.capacity ? Math.round(hidden.capacity.formula_max_gpm) : null, why: hidden.capacity?.sentence ?? hidden.problems[0] });
  }
  const share = (t) => +(100 * (t.yes + t.stretch) / tally.wells).toFixed(1);
  tally.can_or_may_pct = { hidden: share(tally.hidden), as_run: share(tally.as_run) }; tally.right_aquifer_pct = +(100 * tally.right_aquifer / tally.wells).toFixed(1); report.sets[name] = tally;
  console.log(name, "wells", tally.wells, "| right aquifer", tally.right_aquifer_pct, "% | can or may, own record hidden", tally.can_or_may_pct.hidden, "% | as the tool runs", tally.can_or_may_pct.as_run, "%", JSON.stringify(tally.hidden));
}
writeFileSync(app + "tools/yield_test.json", JSON.stringify(report, null, 1));
