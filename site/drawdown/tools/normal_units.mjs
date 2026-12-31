// Says which aquifer each observation well draws from, by the tool's own rule (engine/wellunits.js, from the rock column at the well).
// Used by make_normal.py. In: a JSON list of { id, lat, lon, depth_ft, casing_ft } on standard input. Out: the same list with what was found.
import { readFileSync, existsSync } from "node:fs";
import { loadSite } from "../engine/site.js";
import { layersAt } from "../engine/column.js";
import { unitOfWell } from "../engine/wellunits.js";
import { groupOf } from "../engine/names.js";
import { isNorth } from "../engine/normal.js";

const APP = new URL("../", import.meta.url);
/** Reads one of the app's own files. */
const get = (path) => { const file = new URL(path, APP); if (!existsSync(file)) throw new Error("no file " + path); return JSON.parse(readFileSync(file, "utf8")); };

const out = [];
for (const well of JSON.parse(readFileSync(0, "utf8"))) {
  try {
    const site = await loadSite(well, { radius_mi: 0.1, get }), found = layersAt(site, well.lat, well.lon), unit = unitOfWell(site, { ...well, unit: null, unit_how: null });
    const { row, col } = site.grid.cellOf(well.lat, well.lon);
    out.push({ id: well.id, unit, group: unit ? groupOf(unit) : null, column: found ? found.layers.map((l) => [l.code, Math.round(l.top), Math.round(l.bot)]) : null, north: isNorth(site),
      valley: site.valley?.name ?? null, big_river: !!site.valley?.big_river, under_shale: site.grid.at("confined_OZ", row, col) === 1, county: site.county, state_line_mi: site.place.state_line_mi });
  } catch (error) { out.push({ id: well.id, unit: null, group: null, column: null, trouble: String(error.message) }); }
}
process.stdout.write(JSON.stringify(out));
