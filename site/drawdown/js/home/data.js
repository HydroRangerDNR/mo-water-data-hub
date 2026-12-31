// Loads everything the opening screen shows. Small files first, so the map appears while the rest arrives.
//
// "Cells" are the lens grid made by the Assess tool: 299 rows south to north, 432 columns west to east, 64 per degree.

const HERE = new URL("./made/", import.meta.url).href, DATA = new URL("../../data/", import.meta.url).href;
const get = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`Could not load ${url.split("/").pop()}`); return r; };
const json = async (url) => (await get(url)).json();
/** A block of numbers. The packed copy (.gz) is a fifth of the size and the browser unpacks it. The plain file is for old browsers, and for when the packed one is missing. */
async function bytes(url) {
  if (typeof DecompressionStream === "undefined") return (await get(url)).arrayBuffer();
  try {
    const raw = await (await get(url + ".gz")).arrayBuffer(), start = new Uint8Array(raw, 0, 2);
    if (start[0] !== 0x1f || start[1] !== 0x8b) return raw;                       // the web host has unpacked it already
    return await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  } catch { return (await get(url)).arrayBuffer(); }
}

/** A picture file, ready to draw. */
async function picture(url) { const img = new Image(); img.src = url; await img.decode(); return img; }

/** First load: the relief picture, the outlines, and which county each cell is in. */
export async function loadGround() {
  const [shapes, relief, county, index] = await Promise.all([json(HERE + "shapes.json"), picture(HERE + "relief.webp"), bytes(HERE + "counties.bin"), json(DATA + "lens/index.json")]);
  return { shapes, relief, county: new Uint8Array(county), index, grid: makeGrid(index) };
}

/** The top of every rock layer, in feet below ground (65535 = the layer is not there). One array per layer, top to bottom. */
export async function loadLayers(index) {
  const all = new Uint16Array(await bytes(DATA + "lens/" + index.layers.file)), n = index.rows * index.cols;
  return { codes: index.layers.codes, tops: index.layers.codes.map((_, i) => all.subarray(i * n, i * n + n)) };
}

/** One answer map, such as "drop1mi". at(cell) gives the real value, or null when it is not available. */
export async function loadLens(index, name) {
  const about = index.lenses[name], wide = about.type === "uint16", raw = wide ? new Uint16Array(await bytes(DATA + "lens/" + about.file)) : new Uint8Array(await bytes(DATA + "lens/" + about.file)), none = wide ? 65535 : 255;
  return { about, raw, at: (cell) => (raw[cell] === none ? null : raw[cell] * about.scale) };
}
export const loadConditions = () => json(DATA + "conditions.json");

/** Turns latitude and longitude into a cell number and back. */
function makeGrid(index) {
  const { rows, cols, lat0, lon0, cells_per_degree: per } = index;
  return {
    rows, cols, lat0, lon0, per,
    cell(lat, lon) { const r = Math.floor((lat - lat0) * per), c = Math.floor((lon - lon0) * per); return r < 0 || c < 0 || r >= rows || c >= cols ? -1 : r * cols + c; },
    center: (cell) => ({ lat: lat0 + (Math.floor(cell / cols) + 0.5) / per, lon: lon0 + ((cell % cols) + 0.5) / per }),
    /** Cells near the pole side are narrower, so each row counts by its true width. */
    weight: Float64Array.from({ length: rows }, (_, r) => Math.cos((lat0 + (r + 0.5) / per) * Math.PI / 180))
  };
}

/** Which layer each cell is in at one depth: the layer with the deepest top at or above it. 16 = soil and loose material, 255 = outside. */
export function sliceCells(layers, county, depth, out) {
  const { tops } = layers, n = county.length, last = tops.length - 1;
  for (let i = 0; i < n; i++) {
    if (county[i] === 255) { out[i] = 255; continue; }
    let u = last; while (u >= 0 && tops[u][i] > depth) u--;
    out[i] = u < 0 ? 16 : u;
  }
  return out;
}

/** The rock column under one cell: [{ index, top, bottom }], top to bottom, down to `floor` feet. */
export function columnAt(layers, cell, floor) {
  const list = [];
  layers.tops.forEach((t, index) => { if (t[cell] < floor) list.push({ index, top: t[cell] }); });
  if (!list.length || list[0].top > 0) list.unshift({ index: 16, top: 0 });
  return list.map((b, i) => ({ ...b, bottom: list[i + 1]?.top ?? floor })).filter((b) => b.bottom > b.top);
}

/** Share of the state in each class: share = 0 to 1, pct = whole percents that add to exactly 100 with `missing` (the largest leftovers round up). */
export function shares(cells, grid, classes) {
  const sum = new Float64Array(classes); let all = 0, missing = 0;
  for (let r = 0, i = 0; r < grid.rows; r++) for (let c = 0; c < grid.cols; c++, i++) {
    const u = cells[i]; if (u === 255) continue;
    all += grid.weight[r]; if (u < classes) sum[u] += grid.weight[r]; else missing += grid.weight[r];
  }
  const share = Array.from(sum, (v) => v / all), exact = [...share, missing / all].map((v) => v * 100), pct = exact.map(Math.floor);
  let left = 100 - pct.reduce((a, b) => a + b, 0); for (const i of exact.map((v, i) => [v - pct[i], i]).sort((a, b) => b[0] - a[0]).map((e) => e[1])) if (left-- > 0) pct[i]++;
  return { share, missing: pct.pop(), pct };
}
