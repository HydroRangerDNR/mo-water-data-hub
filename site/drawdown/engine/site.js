// Loads everything known about one place: rock grid, wells, rivers, valley shapes, county, springs and sinkholes, the
// county values, drought water levels and the nearby wells with public pumping rates.
// The caller passes `get(path)`, which returns the parsed file, so this runs in the browser and in Node.
// Everything assess() needs is loaded here, so assess() itself stays synchronous.
import { squaresAround, wellsNear } from "./wells.js";
import { locate } from "./locate.js";
import { findBoundaries } from "./valleyedges.js";
import { unitOfWell } from "./wellunits.js";
import { GROUPS } from "./names.js";
import { countyFile, countyValuesFor } from "./values.js";
import { LEVELS_PATH } from "./drought.js";
import { nearbyPumping, PUMPING_RADIUS_MI } from "./nearby-pumping.js";

export const SECTION_MI = 10;                 // section lines reach this far each way
const MILES_PER_DEG_LAT = 69;
const milesPerDegLon = (lat) => 69.17 * Math.cos(lat * Math.PI / 180);
const kept = new Map();                       // files already opened, shared between sites (oldest dropped first)
const KEEP_FILES = 160;

/** Opens a file once and remembers it. A file that is not listed counts as "nothing there". */
function openOnce(get, path) {
  const key = path;
  if (!kept.has(key)) {
    if (kept.size >= KEEP_FILES) kept.delete(kept.keys().next().value);
    kept.set(key, Promise.resolve(get(path)).catch((error) => { kept.delete(key); throw error; }));
  }
  return kept.get(key);
}

/** The rock and value grid around a point. at(field, row, col) gives one number, or null when not available. */
export function makeGrid(squares) {
  const byName = new Map(squares.map((s) => [`${s.row}_${s.col}`, { raw: s.fields, read: {} }]));
  const list = (square, field) => {
    if (!(field in square.read)) {
      const text = square.raw[field];
      square.read[field] = text === undefined ? null : text.includes(",") ? text.split(",").map((v) => (v === "" ? null : +v)) : [+text];
    }
    return square.read[field];
  };
  const at = (field, row, col) => {
    const square = byName.get(`${row >> 4}_${col >> 4}`);
    if (!square) return null;
    const values = list(square, field);
    return values === null ? null : values.length === 1 ? values[0] : values[(row & 15) * 16 + (col & 15)];
  };
  const cellOf = (lat, lon) => ({ row: Math.floor((lat - 35.75) * 64), col: Math.floor((lon + 96) * 64) });
  return { at, cellOf, has: (field) => [...byName.values()].some((s) => field in s.raw),
    centerOf: (row, col) => ({ lat: 35.75 + (row + 0.5) / 64, lon: -96 + (col + 0.5) / 64 }) };
}

/** Straight-line miles between two points. */
export function milesBetween(a, b) {
  return Math.hypot((a.lon - b.lon) * milesPerDegLon(a.lat), (a.lat - b.lat) * MILES_PER_DEG_LAT);
}

/** Feet east and north of the pumping well. */
export function feetFrom(origin, { lat, lon }) {
  return { x: (lon - origin.lon) * milesPerDegLon(origin.lat) * 5280, y: (lat - origin.lat) * MILES_PER_DEG_LAT * 5280 };
}

/** The spot a number of miles from a point along a compass direction. */
export function placeAlong({ lat, lon }, miles, bearing_deg) {
  const a = bearing_deg * Math.PI / 180;
  return { lat: lat + miles * Math.cos(a) / MILES_PER_DEG_LAT, lon: lon + miles * Math.sin(a) / milesPerDegLon(lat) };
}

/** Springs, sinkholes and losing streams within `miles` of the point. */
function karstNear(point, places, miles) {
  let sinkholes = 0, springs = 0, losing = Infinity, losingName = null;
  const kx = milesPerDegLon(point.lat);
  for (const p of places) {
    for (const [lat, lon, kind] of p.karst) if (milesBetween(point, { lat, lon }) <= miles) kind === "spring" ? springs++ : sinkholes++;
    for (const { name, line } of p.losing) for (let i = 1; i < line.length; i++) {
      const ax = (line[i - 1][0] - point.lon) * kx, ay = (line[i - 1][1] - point.lat) * MILES_PER_DEG_LAT;
      const bx = (line[i][0] - point.lon) * kx - ax, by = (line[i][1] - point.lat) * MILES_PER_DEG_LAT - ay, len2 = bx * bx + by * by;
      const t = len2 ? Math.max(0, Math.min(1, -(ax * bx + ay * by) / len2)) : 0, mi = Math.hypot(ax + t * bx, ay + t * by);
      if (mi < losing) { losing = mi; losingName = name; }
    }
  }
  return { sinkholes, springs, losing_stream_mi: losing <= miles ? +losing.toFixed(2) : null, losing_stream: losing <= miles ? losingName : null };
}

const BAND = 0.02;                            // degrees of latitude; edges are sorted into bands so an inside test looks at few of them

/** True when the point is inside any of the valley shapes (holes count as outside). Gives the valley's name and kind, or null. */
export function valleyAt(valleys, lat, lon) {
  for (const v of valleys) {
    if (lon < v.box[0] || lon > v.box[2] || lat < v.box[1] || lat > v.box[3]) continue;
    const e = v.bands.get(Math.floor(lat / BAND));
    if (!e) continue;
    let inside = false;
    for (let i = 0; i < e.length; i += 4) if ((e[i + 1] > lat) !== (e[i + 3] > lat) && lon < (e[i + 2] - e[i]) * (lat - e[i + 1]) / (e[i + 3] - e[i + 1]) + e[i]) inside = !inside;
    if (inside) return v.properties;
  }
  return null;
}

/** A valley shape with its outline box and its edges sorted into latitude bands. */
export function readyValley(feature, allRings = false) {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const [x, y] of allRings ? feature.geometry.coordinates.flat() : feature.geometry.coordinates[0]) { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; }
  const bands = new Map();
  for (const ring of feature.geometry.coordinates) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[j], [bx, by] = ring[i];
    for (let k = Math.floor(Math.min(ay, by) / BAND); k <= Math.floor(Math.max(ay, by) / BAND); k++) { if (!bands.has(k)) bands.set(k, []); bands.get(k).push(ax, ay, bx, by); }
  }
  return { ...feature, box: [w, s, e, n], bands };
}
/** A county made ready for the same inside test. */
export const readyCounty = (feature) => readyValley({ ...feature, geometry: { type: "Polygon", coordinates: feature.geometry.coordinates.flat() } }, true);
const ready = new WeakMap();                  // shapes already prepared, so a second site in the same valley does not repeat the work
const withBox = (feature) => { if (!ready.has(feature)) ready.set(feature, readyValley(feature)); return ready.get(feature); };

/**
 * Everything about one place. get(path) -> parsed JSON, or a promise of it; paths start at the app folder ("data/...").
 * radius_mi: how far to look for wells. Returns the `site` object that assess() and sectionAt() read.
 */
export async function loadSite({ lat, lon }, { radius_mi = 5, get }) {
  if (!Number.isFinite(+lat) || !Number.isFinite(+lon) || lat === null || lon === null || lat === "" || lon === "") throw new RangeError("Pick a place first. The latitude and longitude given are not numbers.");
  lat = +lat; lon = +lon;
  const point = { lat, lon }, open = (path) => openOnce(get, path);
  // The county values and the drought levels are newer files. Without one the answer still comes, from the statewide map
  // alone, and the method notes say what was missing: a file that cannot be opened reads as null, never as an error.
  const maybe = (path) => Promise.resolve().then(() => open(path)).catch(() => null);
  const [gridIndex, wellIndex, riverIndex, placeIndex, stateLine, valueSources] = await Promise.all(["data/grid/index.json", "data/wells/index.json",
    "data/rivers/index.json", "data/place/index.json", "data/state_line.json", "data/value_sources.json"].map(open));
  const levels = maybe(LEVELS_PATH);
  const gridThere = new Set(gridIndex.squares.map(([r, c]) => `${r}_${c}`)), placeThere = new Set(placeIndex.squares);
  const wide = squaresAround(point, SECTION_MI + 1.2), near = squaresAround(point, radius_mi);
  const listed = (index, name) => !index.squares || (Array.isArray(index.squares) ? index.squares.some((s) => (Array.isArray(s) ? s.join("_") : s) === name) : name in index.squares);
  const openAll = (folder, names) => Promise.all(names.map((name) => open(`data/${folder}/${name}.json`)));
  const [grid, wells, rivers, places] = await Promise.all([
    openAll("grid", wide.filter((n) => gridThere.has(n))), openAll("wells", near.filter((n) => listed(wellIndex, n))),
    openAll("rivers", wide.filter((n) => listed(riverIndex, n))), openAll("place", wide.filter((n) => placeThere.has(n)))]);
  const longValleys = await Promise.all([...new Set(places.flatMap((p) => p.big))].map((n) => open(`data/place/big_${n}.json`)));
  const byId = new Map([...places.flatMap((p) => p.valleys), ...longValleys].map((v) => [v.id, v]));
  const valleys = [...byId.values()].map(withBox), streams = rivers.flatMap((r) => r.streams);
  const counties = [...new Map(places.flatMap((p) => p.counties).map((c) => [c.properties.geoid, c])).values()];
  const place = locate(point, { features: counties }, stateLine), home = counties.find((c) => c.properties.geoid === place.geoid);
  const [valuesFile, droughtFile, pumping] = await Promise.all([maybe(countyFile(place.county)), levels, pumpingByGroup(point, open)]);
  const site = {
    point, radius_mi, place, county: place.county ? place.county.replace(/ County$/, "") : null,
    grid: makeGrid(grid), wells: wellsNear(point, radius_mi, wells, wellIndex), streams, valleys,
    home_county: home ? readyCounty(home) : null, valley: valleyAt(valleys, lat, lon), edges: findBoundaries(point, valleys, streams),
    karst: karstNear(point, places, 2), faults: places.flatMap((p) => p.faults ?? []),
    // The county values (the DNR county workbook, reviewed by Missouri Geological Survey staff), this county's rows only.
    // method.js workbookRow() picks the row for the aquifer the well uses.
    workbook: countyValuesFor(valuesFile, place.county),
    drought: droughtFor(droughtFile, point, radius_mi),
    pumping,
    sources: valueSources, sand_rule: valueSources.sand_well_rule ?? null, data_date: gridIndex.built, made: { wells: wellIndex.made, grid: gridIndex.built, values: valuesFile?.made ?? null, drought: droughtFile?.made ?? null }
  };
  for (const well of site.wells) well.unit = unitOfWell(site, well);        // from the column at the well's own spot
  return site;
}

/**
 * The drought levels file (engine/drought.js) with only the observation wells that can matter here. A neighbor within
 * radius_mi borrows its drought level from the nearest observation well in its aquifer within near_mi of itself, and that
 * well is always within radius_mi + near_mi of the site, so leaving out the rest changes no answer. It keeps
 * engine/drought.js from searching the whole state for each neighbor. null when the file could not be opened.
 */
function droughtFor(levels, point, radius_mi) {
  if (!levels?.wells) return null;
  const reach = radius_mi + (levels.drought?.near_mi ?? 30) + 1;
  return { ...levels, wells: levels.wells.filter((w) => milesBetween(point, w) <= reach), wells_in_file: levels.wells.length };
}

/**
 * The wells with a public pumping rate within PUMPING_RADIUS_MI miles, sorted for each aquifer group the pumped well
 * may use (engine/nearby-pumping.js nearbyPumping, which also writes the method note). The files are opened once and
 * shared, so asking for every group costs little, and assess() can pick its group without waiting.
 */
async function pumpingByGroup(point, open) {
  const groups = Object.keys(GROUPS);
  const lists = await Promise.all(groups.map((group) => nearbyPumping({ site: { point }, radius_mi: PUMPING_RADIUS_MI, get: open, group })));
  return Object.fromEntries(groups.map((group, i) => [group, lists[i]]));
}
