// Cuts three large files down to the small part one screen reads, so that screen opens sooner. The large files stay as they
// are: they are the record, and the place to change a value. Run this again when one of them changes:
//
//     node site/drawdown/tools/make_slim_files.mjs            writes the small files
//     node site/drawdown/tools/make_slim_files.mjs --check    writes nothing; says which small files do not match (exit 1)
//
//   small file                          cut from                                            for
//   data/county_values/<county>.json    data/values/county_values.json, one county's rows   any place (engine/site.js)
//   js/home/made/section_ground.json    data/grid, the field ground_ft along one latitude   section A-A' (js/home/section.js)
//   js/home/made/river_names.json       basemap/overlays/river_names.geojson, five rivers   the statewide map (js/home/rivers.js)
//
// engine/tests/slim-files.test.js runs the same check with the engine's tests, so a small file can never fall behind unseen.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { VALUES_PATH, countyFile } from "../engine/values.js";
import { NAMED_RIVERS, SECTION_LAT } from "../js/home/plan.js";

const APP = fileURLToPath(new URL("../", import.meta.url)), json = (path) => JSON.parse(readFileSync(APP + path, "utf8"));

/** Each county's rows with what the whole file says about itself. The county "" (no county: outside Missouri) has no rows. */
function countyValues() {
  const { rows, reproduction, ...about } = json(VALUES_PATH), files = new Map([[countyFile(""), { ...about, rows: [] }]]);
  for (const row of rows) {
    const path = countyFile(row.county);
    if (!files.has(path)) files.set(path, { ...about, rows: [] });
    files.get(path).rows.push(row);
  }
  return files;
}

/** The land's height at every cell of the rock map (data/lens) that the section crosses in Missouri. null = no height in the grid. */
function sectionGround() {
  const lens = json("data/lens/index.json"), grid = json("data/grid/index.json"), county = readFileSync(APP + "js/home/made/counties.bin"), squares = new Map();
  const side = grid.cells_per_square, row = Math.floor((SECTION_LAT - grid.lat0) * grid.cells_per_degree), lensRow = Math.floor((SECTION_LAT - lens.lat0) * lens.cells_per_degree) * lens.cols;
  const heightAt = (lon) => {
    const col = Math.floor((lon - grid.lon0) * grid.cells_per_degree), name = [Math.floor(row / side), Math.floor(col / side)];
    if (!grid.squares.some((s) => s.join() === name.join())) return null;
    if (!squares.has(name.join())) squares.set(name.join(), json(`data/grid/${name.join("_")}.json`).fields.ground_ft.split(","));
    const text = squares.get(name.join())[(row % side) * side + (col % side)];
    return text ? +text : null;
  };
  const cells = Array.from({ length: lens.cols }, (_, c) => c).filter((c) => county[lensRow + c] !== 255);
  return { lat: SECTION_LAT, grid_built: grid.built, cells, ground_ft: cells.map((c) => heightAt(lens.lon0 + (c + 0.5) / lens.cells_per_degree)) };
}

/** The calm stretches of the rivers named on the statewide map, in the order of the whole file. */
function riverNames() {
  return json("basemap/overlays/river_names.geojson").features.filter((f) => f.geometry.type === "LineString" && NAMED_RIVERS.some(([name]) => name === f.properties.name))
    .map((f) => ({ name: f.properties.name, points: f.geometry.coordinates }));
}

/** Every small file as it should be: a Map of its path to its text. */
export function slimFiles() {
  const files = new Map([...countyValues(), ["js/home/made/section_ground.json", sectionGround()], ["js/home/made/river_names.json", riverNames()]]);
  return new Map([...files].map(([path, value]) => [path, JSON.stringify(value) + "\n"]));
}

/** What is wrong with the small files now in the app, one line each. */
export function slimProblems() {
  const files = slimFiles(), folder = dirname(countyFile("")), now = (path) => { try { return readFileSync(APP + path, "utf8"); } catch { return null; } };
  return [...[...files].filter(([path, text]) => now(path) !== text).map(([path]) => `${path} ${now(path) === null ? "is missing" : "does not match the file it is cut from"}`),
    ...readdirSync(APP + folder).map((name) => `${folder}/${name}`).filter((path) => !files.has(path)).map((path) => `${path} belongs to no county of ${VALUES_PATH}`)];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!process.argv.includes("--check")) for (const [path, text] of slimFiles()) { mkdirSync(dirname(APP + path), { recursive: true }); writeFileSync(APP + path, text); }
  const problems = slimProblems();
  console.log(problems.join("\n") || `${slimFiles().size} small files match the files they are cut from.`);
  process.exit(problems.length ? 1 : 0);
}
