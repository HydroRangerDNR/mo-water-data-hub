// Works out, for every grid cell in Missouri, what a large well there would do. Writes data/lens/ for the statewide screen. Run: node tools/statewide.mjs
// About 6 minutes. After a small change: node tools/statewide.mjs changed, or node tools/statewide.mjs squares 2_23,2_24
// Uses the same code as the site screen, without neighbors. About a square mile per cell.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { makeGrid, readyValley, readyCounty, valleyAt } from "../engine/site.js";
import { columnAt } from "../engine/column.js";
import { unitOfWell } from "../engine/wellunits.js";
import { findBoundaries } from "../engine/valleyedges.js";
import { likelyAquifer, LIKELY_RULE } from "../engine/likely.js";
import { makeMixedField, mixedDrops } from "../engine/riverbed.js";
import { makeDraws, percentile } from "../engine/ensemble.js";
import { thinnedDrop } from "../engine/thinning.js";

const app = new URL("../", import.meta.url).pathname, get = (path) => JSON.parse(readFileSync(app + path));
const GPD = 1e6, DAYS = 180, GPM = GPD / 1440, NONE16 = 65535, NONE8 = 255;
// The window of cells that holds Missouri: rows south to north, columns west to east, cut from the standard 320 x 448 grid.
const ROW0 = 14, ROWS = 299, COL0 = 13, COLS = 432, N = ROWS * COLS;
const UNITS = ["ALV", "SEL", "DRF", "BVD", "WLX", "MCN", "PEN", "MIS", "OZU", "OZM", "OZL", "STF"], STACK = ["ALV", "SEL", "DRF", "BVD", "WLX", "PCC", "MCN", "PEN", "MIS", "OCU", "OZU", "OZM", "OZL", "SCU", "STF", "PCB"];

const index = get("data/grid/index.json"), grid = makeGrid(index.squares.map(([r, c]) => get(`data/grid/${r}_${c}.json`)));
const places = new Map(get("data/place/index.json").squares.map((name) => [name, get(`data/place/${name}.json`)])), long = new Map(), sources = get("data/value_sources.json");
const longValley = (n) => { if (!long.has(n)) long.set(n, readyValley(get(`data/place/big_${n}.json`))); return long.get(n); };
const counties = get("data/counties.geojson").features.map(readyCounty);
const nearSquares = new Map();
/** Valley shapes and rivers for a quarter-degree square and the eight around it. */
function around(row, col) {
  const key = `${row}_${col}`;
  if (nearSquares.has(key)) return nearSquares.get(key);
  const byId = new Map(), streams = [];
  for (let r = row - 1; r <= row + 1; r++) for (let c = col - 1; c <= col + 1; c++) {
    const p = places.get(`${r}_${c}`); if (!p) continue;
    for (const v of p.valleys) if (!byId.has(v.id)) byId.set(v.id, readyValley(v)); for (const n of p.big) { const v = longValley(n); byId.set(v.id, v); }
    try { streams.push(...get(`data/rivers/${r}_${c}.json`).streams); } catch { /* no rivers in that square */ }
  }
  if (nearSquares.size > 60) nearSquares.clear();
  const found = { valleys: [...byId.values()], streams }; nearSquares.set(key, found); return found;
}

// Wells that list 100 gallons a minute or more, by tenth of a degree: what wells nearby already make counts here as on the site screen.
const wellIndex = get("data/wells/index.json"), strong = new Map(), box = (lat, lon) => `${Math.floor(lat * 10)}_${Math.floor(lon * 10)}`;
for (const name of Object.keys(wellIndex.squares)) { const w = get(`data/wells/${name}.json`); w.id.forEach((id, i) => { if (!(w.yield_gpm[i] >= 100)) return;
  const at = box(w.lat[i], w.lon[i]), well = { id, lat: w.lat[i], lon: w.lon[i], yield_gpm: w.yield_gpm[i], depth_ft: w.depth_ft[i], unit: w.unit[i] === null ? null : wellIndex.units[w.unit[i]], unit_how: w.unit_how[i], casing_ft: w.casing_ft[i], kind: wellIndex.kinds[w.kind[i]], water_ft: null, name: null };
  const { row, col } = grid.cellOf(well.lat, well.lon); well.unit = unitOfWell({ grid, valleys: around(row >> 4, col >> 4).valleys }, well); well.casing_ft = null;      // the same reading of its aquifer as the site screen
  if (!well.unit) return; if (!strong.has(at)) strong.set(at, []); strong.get(at).push(well); }); }
/** Strong wells within 5 miles of a cell. */
const strongNear = (lat, lon) => { const list = []; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const w of strong.get(box(lat + a / 10, lon + b / 10)) ?? []) { const dist_mi = Math.hypot((w.lon - lon) * 69.17 * Math.cos(lat * Math.PI / 180), (w.lat - lat) * 69); if (dist_mi <= 5) list.push({ ...w, dist_mi }); } return list; };

const drop = new Uint16Array(N).fill(NONE16), low = new Uint16Array(N).fill(NONE16), high = new Uint16Array(N).fill(NONE16), unit = new Uint8Array(N).fill(NONE8), makes = new Uint8Array(N).fill(NONE8), evidence = new Uint8Array(N).fill(NONE8), best = new Uint8Array(N).fill(NONE8), most = new Uint8Array(N).fill(NONE8), salty = new Uint8Array(N).fill(NONE8), depth = new Uint16Array(N).fill(NONE16);
const layers = STACK.map(() => new Uint16Array(N).fill(NONE16)), start = Date.now();
const hundredths = (v) => Math.min(NONE16 - 1, Math.round(v * 100)), whole = (v) => Math.min(NONE16 - 1, Math.round(v)), tens = (v) => Math.min(NONE8 - 1, Math.round(v / 10));
let cells = 0, failed = 0;
// "changed" keeps the files that are there and redoes only the cells whose rock column has changed or that hold river or Bootheel sand.
const changed = process.argv[2] === "changed", RIVER_SAND = ["ALV", "SEL", "WLX", "PCC", "MCN"];
// "squares 2_23,2_24" redoes every cell in those quarter-degree squares, for when tiles are packed again.
const squares = process.argv[2] === "squares" ? new Set(process.argv[3].split(",")) : null;
const part = process.argv[2] && !changed && !squares ? process.argv[2].split("/").map(Number) : [0, 1];      // "0/2" and "1/2" split the work between two runs
const answers = { drop1mi: drop, drop1mi_low: low, drop1mi_high: high, unit, one_well: makes, evidence, best_yield: best, most_one_well: most, salty, well_depth: depth }, fill = (data, bytes) => new Uint8Array(data.buffer).set(bytes);
if (changed || squares) {
  for (const [name, data] of Object.entries(answers)) fill(data, readFileSync(`${app}data/lens/${name}.bin`));
  const tops = readFileSync(`${app}data/lens/layers.bin`); layers.forEach((l, k) => fill(l, tops.subarray(k * N * 2, (k + 1) * N * 2)));
}
/** True when a stored cell can be kept: same layers, and no river or Bootheel sand. */
const same = (at, column) => { const tops = STACK.map(() => NONE16); for (const l of column) { const k = STACK.indexOf(l.code); if (k >= 0 && tops[k] === NONE16) tops[k] = whole(l.top_ft); } return !column.some((l) => RIVER_SAND.includes(l.code)) && tops.every((t, k) => t === layers[k][at]); };
let redone = 0;
for (let i = 0; i < ROWS; i++) {
  if (i % part[1] !== part[0]) continue;
  for (let j = 0; j < COLS; j++) {
    if (squares && !squares.has(`${(ROW0 + i) >> 4}_${(COL0 + j) >> 4}`)) continue;
    const row = ROW0 + i, col = COL0 + j, at = i * COLS + j, { lat, lon } = grid.centerOf(row, col);
    if (grid.at("ground_ft", row, col) === null) continue;
    const home = counties.find((c) => valleyAt([c], lat, lon)); if (!home) continue;
    const near = around(row >> 4, col >> 4), site = { point: { lat, lon }, grid, wells: strongNear(lat, lon), valleys: near.valleys, streams: near.streams, county: home.properties.name.replace(/ County$/, ""), home_county: home, sources, sand_rule: sources.sand_well_rule ?? null, faults: [], edges: null };
    site.valley = valleyAt(near.valleys, lat, lon); cells++;
    const found = columnAt(site, lat, lon); if (!found) { failed++; continue; }
    if (changed && same(at, found.column)) continue;
    redone++; for (const data of [...Object.values(answers), ...layers]) data[at] = data instanceof Uint8Array ? NONE8 : NONE16;
    for (const l of found.column) { const k = STACK.indexOf(l.code); if (k >= 0 && layers[k][at] === NONE16) layers[k][at] = whole(l.top_ft); }
    if (site.valley) site.edges = findBoundaries(site.point, near.valleys, near.streams);
    const one = likelyAquifer(site, { gpm: GPM, days: DAYS, column: found.column }); if (!one) { failed++; continue; }
    const draws = makeDraws({ T: one.values.area, S: one.values.S, leakance: one.values.leakance }), inside = (deg) => one.lines.every((l) => Math.sin(deg) * l.x + Math.cos(deg) * l.y < l.distance_ft);
    const way = [...one.lines.flatMap((l) => [l.runs_deg, l.runs_deg + 180]).map((d) => d * Math.PI / 180), Math.PI / 2].find((d) => inside(d)) ?? Math.PI / 2;
    const row1 = mixedDrops(makeMixedField({ wells: [{ x: 0, y: 0, gpm: GPM }], receptors: [{ x: 5280 * Math.sin(way), y: 5280 * Math.cos(way) }], lines: one.lines, draws, lastDay: DAYS }), DAYS).sort();
    const real = (s) => (one.thickness === null ? Math.min(s, one.cap) : s > 0 ? thinnedDrop(s, one.thickness).drop_ft ?? one.thickness : 0);
    // Where two sources disagree about the rock, the low and high ends count both answers.
    const other = one.values.second_T && mixedDrops(makeMixedField({ wells: [{ x: 0, y: 0, gpm: GPM }], receptors: [{ x: 5280 * Math.sin(way), y: 5280 * Math.cos(way) }], lines: one.lines, draws: makeDraws({ T: one.values.second_T, S: one.values.S, leakance: one.values.leakance }), lastDay: DAYS }), DAYS).sort();
    const end = (share, pick) => pick(...[row1, other].filter(Boolean).map((r) => Math.max(0, real(percentile(r, share)))));
    drop[at] = hundredths(Math.max(0, real(percentile(row1, 0.5)))); low[at] = hundredths(end(0.1, Math.min)); high[at] = hundredths(end(0.9, Math.max));
    unit[at] = UNITS.indexOf(one.unit); makes[at] = { no: 0, stretch: 1, yes: 2 }[one.capacity.verdict]; evidence[at] = one.values.evidence.rating; salty[at] = one.salty ? 1 : 0;
    if (one.capacity.best_nearby_gpm !== null) best[at] = tens(one.capacity.best_nearby_gpm); most[at] = tens(one.capacity.max_gpm); depth[at] = whole(one.depth_ft);
  }
  if (i % 20 < part[1]) console.log(`row ${i} of ${ROWS}, ${cells} cells, ${Math.round((Date.now() - start) / 1000)} s`);
}
const OUT = app + "data/lens/"; mkdirSync(OUT, { recursive: true });
const lens = { drop1mi: [drop, "uint16", "feet", 0.01, "Drop at 1 mile, best estimate"], drop1mi_low: [low, "uint16", "feet", 0.01, "Drop at 1 mile, low end of the likely range"], drop1mi_high: [high, "uint16", "feet", 0.01, "Drop at 1 mile, high end of the likely range"],
  unit: [unit, "uint8", "number into units", 1, "Rock at the bottom of the well the rule picks"], one_well: [makes, "uint8", "0 no, 1 stretch, 2 yes", 1, "Can one well make the amount"], evidence: [evidence, "uint8", "1 best to 5 weakest", 1, "Evidence rating"],
  best_yield: [best, "uint8", "gallons a minute", 10, "Largest yield on record within 25 miles in that aquifer (2,540 means 2,540 or more)"], most_one_well: [most, "uint8", "gallons a minute", 10, "Most one well can make, best estimate (2,540 means 2,540 or more)"], salty: [salty, "uint8", "0 no, 1 yes", 1, "The aquifer picked is mapped as salty"], well_depth: [depth, "uint16", "feet", 1, "Depth of the well the rule picks"] };
const tag = squares && process.argv[4] ? `.${process.argv[4]}` : part[1] > 1 ? `.part${part[0]}` : "";
for (const [name, [data]] of Object.entries(lens)) writeFileSync(`${OUT}${name}.bin${tag}`, Buffer.from(data.buffer));
writeFileSync(`${OUT}layers.bin${tag}`, Buffer.concat(layers.map((l) => Buffer.from(l.buffer))));
writeFileSync(OUT + "index.json", JSON.stringify({ made: "2026-12-29", rows: ROWS, cols: COLS, order: "rows south to north, columns west to east", lat0: 35.75 + ROW0 / 64, lon0: -96 + COL0 / 64, cells_per_degree: 64, byte_order: "little-endian", missing: { uint8: NONE8, uint16: NONE16 },
  well: { rate_gpd: GPD, days: DAYS, distance_mi: 1 }, rule: LIKELY_RULE, units: UNITS,
  lenses: Object.fromEntries(Object.entries(lens).map(([k, [, type, units, scale, title]]) => [k, { file: `${k}.bin`, type, shape: [ROWS, COLS], scale, units, title }])),
  layers: { file: "layers.bin", type: "uint16", shape: [STACK.length, ROWS, COLS], scale: 1, units: "feet below ground to the top of the unit", codes: STACK, note: "At depth d the rock is the unit with the deepest top at or above d; when two tops are equal, the later one in the list. Missing means the unit is not there. Where no listed unit starts at or above d, it is soil and loose material. Drift below buried-valley sand is not listed twice." },
  limits: "Cell centers only: a valley narrower than about a mile can fall between them. No other pumping wells. Where one_well is 0, do not show drop1mi: one well cannot make the amount there, and the site screen gives no drop past 25 wells." }, null, 1));
console.log("cells", cells, "worked out", redone, "without an answer", failed, "seconds", Math.round((Date.now() - start) / 1000));
