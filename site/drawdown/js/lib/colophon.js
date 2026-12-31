// "How this was made." The closing lines of the site and report screens, as D1 has them: where the rock layers, the
// ground, the rivers, the county lines and the wells come from, and the engine and data date of the answer shown.
// The counts are read from the notes file (data/notes/notes.json, the "one" line of each note), which states them with
// their sources, so the foot never carries a number of its own. The map sources are those of basemap/SOURCES.md.
import { getFile } from "../store.js";
import { safe, longDate } from "./format.js";

let notes = null;
/** The notes' one-line summaries by id, read once. */
const loadNotes = () => (notes ??= getFile("data/notes/notes.json").then((d) => new Map(d.notes.map((n) => [n.id, n.one]))).catch(() => new Map()));
const sentence = (t) => (t ? t.replace(/\.?$/, ".") : "");

/** Writes the colophon into `el` for a result (its meta gives the engine and data date). */
export async function colophon(el, result) {
  const one = await loadNotes(), m = result?.meta ?? {};
  const rock = one.get("bedrock-column"), wells = one.get("wells");
  el.innerHTML = `<b>How this was made.</b> Rock layers: ${safe(sentence(rock) || "the statewide grid of the rock layers.")} Ground height: Mapzen terrain tiles with USGS 3DEP data. Rivers: USGS National Hydrography Dataset. County lines: U.S. Census Bureau. Wells: ${safe(sentence(wells) || "Missouri DNR lists and observation wells.")} County values: the DNR county workbook, reviewed by Missouri Geological Survey staff${m.values_version ? ` (values ${safe(m.values_version)})` : ""}. Drop: the tool's engine ${safe(m.engine_version ?? "not available")}, data of ${safe(longDate(m.data_date))}.`;
}
