// Missouri background map for MapLibre GL JS. Plain files only: no server, no keys, no outside addresses.
//
//   import { basemapStyle, prepareMapLibre, MISSOURI_BOUNDS, DATA_SLOT } from "./basemap/basemap.js";
//   prepareMapLibre(maplibregl);                                  // once, tells MapLibre where its worker file is
//   const map = new maplibregl.Map({ container, style: basemapStyle({ mode: "light" }), bounds: MISSOURI_BOUNDS });
//   map.addLayer(myLayer, DATA_SLOT);                             // draws data above the map and below the names
//
// To restyle: pass `palette` with any of the color names below. Nothing else needs to change.

/** Folder this file sits in, so the map works from any address. */
const HERE = new URL(".", import.meta.url).href;

/** West, south, east, north edges of Missouri, and how far the map may be dragged. */
export const MISSOURI_BOUNDS = [[-95.78, 35.98], [-89.09, 40.62]];
export const DRAG_LIMITS = [[-98.6, 34.2], [-86.4, 42.4]];

/** Name of the first label layer. Add data layers before it. */
export const DATA_SLOT = "names-water-big";

/** Credit line that must stay visible on the map. */
export const CREDIT = '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>, USGS, Mapzen, U.S. Census Bureau';

/** Starting colors. Every entry can be overridden by the caller. */
export const PALETTES = {
  light: {
    "paper": "#eef0ec",          // behind everything
    "land": "#f1eee4",           // Missouri ground before shading
    "relief-shadow": "#4a5a62",  // shaded side of hills
    "relief-light": "#fffdf4",   // lit side of hills
    "water": "#a9cbd8",          // lakes and rivers
    "water-ink": "#2f6880",      // names of water
    "river-casing": "#6fa0b3",   // banks and small streams
    "road": "#cbbfac",           // local roads
    "road-major": "#b39e83",     // highways
    "county": "#7d7c71",         // county lines and names
    "state-line": "#4d5250",
    "label": "#33383a",          // towns
    "label-halo": "#f7f4ec",
    "outside": "#f1f2ee"         // veil over other states
  },
  dark: {
    "paper": "#12181c",
    "land": "#1d2529",
    "relief-shadow": "#05090c",
    "relief-light": "#6f8489",
    "water": "#12394a",
    "water-ink": "#86bccf",
    "river-casing": "#2c667c",
    "road": "#3b4448",
    "road-major": "#59625f",
    "county": "#79868a",
    "state-line": "#a9b4b3",
    "label": "#d9dfdd",
    "label-halo": "#141b1f",
    "outside": "#12181c"
  }
};

/** How strongly each mode shows hill shading (0 to 1) and how pale other states get. */
const STRENGTH = {
  light: { shadow: 0.54, light: 0.85, veil: 0.66 },
  dark: { shadow: 0.66, light: 0.38, veil: 0.70 }
};

const SANS = ["PublicSans-Regular"], BOLD = ["PublicSans-SemiBold"], ITALIC = ["Newsreader-Italic"];

/** Any CSS color with an opacity, as text MapLibre reads. */
function faded(color, opacity) {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!hex) {
    const n = (color.match(/[\d.]+/g) || [0, 0, 0]).map(Number);
    return `rgba(${n[0]},${n[1]},${n[2]},${opacity})`;
  }
  const h = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join("") : hex[1];
  return `rgba(${[0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).join(",")},${opacity})`;
}

/** A size that grows smoothly with zoom: byZoom(5, 1, 10, 3) is 1 at zoom 5 and 3 at zoom 10. */
const byZoom = (...pairs) => ["interpolate", ["linear"], ["zoom"], ...pairs];

/** Tell MapLibre where its worker file is. Call once before making a map. */
export function prepareMapLibre(maplibregl) {
  maplibregl.setWorkerUrl(HERE + "vendor/maplibre/maplibre-gl-csp-worker.js");
}

/** Where the map reads its files. */
function sources() {
  const shapes = (name) => ({ type: "geojson", data: `${HERE}overlays/${name}.geojson`, tolerance: 0.2 });
  return {
    // The shading is stored as gray (128 = flat). Reading it as "heights" lets the palette choose both colors.
    relief: { type: "raster-dem", tiles: [`${HERE}relief/{z}/{x}/{y}.webp`], tileSize: 512, minzoom: 5, maxzoom: 10,
      bounds: [-96.6, 35.5, -88.7, 41.2], encoding: "custom", redFactor: 1, greenFactor: 1 / 256, blueFactor: 1 / 65536, baseShift: 0 },
    osm: { type: "vector", tiles: [`${HERE}tiles/{z}/{x}/{y}.mvt`], minzoom: 4, maxzoom: 11,
      bounds: [-96.25, 35.6, -88.7, 41.0], attribution: CREDIT },
    state: shapes("state"), outside: shapes("outside"), "county-lines": shapes("county_lines"),
    "county-names": shapes("county_names"), towns: shapes("towns"), rivers: shapes("rivers"), "river-names": shapes("river_names")
  };
}

/** Ground, shading, water. */
function groundLayers(c, s) {
  const line = { "line-cap": "round", "line-join": "round" };
  return [
    { id: "paper", type: "background", paint: { "background-color": c.paper } },
    { id: "land", type: "background", paint: { "background-color": c.land } },
    { id: "relief", type: "color-relief", source: "relief", paint: {
      "color-relief-opacity": byZoom(5, 0.8, 8, 0.95, 10, 1, 13, 0.75),
      "color-relief-color": ["interpolate", ["linear"], ["elevation"],
        6, faded(c["relief-shadow"], s.shadow), 70, faded(c["relief-shadow"], s.shadow * 0.42), 127, faded(c["relief-shadow"], 0),
        130, faded(c["relief-light"], 0), 190, faded(c["relief-light"], s.light * 0.5), 252, faded(c["relief-light"], s.light)] } },
    { id: "streams", type: "line", source: "osm", "source-layer": "creeks", minzoom: 11, layout: line,
      paint: { "line-color": c["river-casing"], "line-width": byZoom(11, ["match", ["get", "order"], 2, 0.6, 3, 0.8, 1.2], 15, ["match", ["get", "order"], 2, 1.4, 3, 2.2, 3.2]), "line-opacity": byZoom(11, 0.85, 13, 0.95) } },
    { id: "rivers-far", type: "line", source: "rivers", maxzoom: 10.4, layout: line,
      filter: ["<=", ["get", "width"], ["step", ["zoom"], 2, 6.2, 3]],
      paint: { "line-color": ["match", ["get", "width"], 3, c["river-casing"], c.water], "line-opacity": byZoom(9.8, 1, 10.4, 0),
        "line-width": byZoom(5, ["match", ["get", "width"], 1, 1.8, 2, 1.0, 0.4], 10, ["match", ["get", "width"], 1, 3.2, 2, 2.2, 1.1]) } },
    { id: "rivers-near-casing", type: "line", source: "osm", "source-layer": "streams", minzoom: 9.8, filter: ["==", ["get", "kind"], "river"], layout: line,
      paint: { "line-color": c["river-casing"], "line-width": byZoom(10, 1.7, 12, 3.2, 15, 6), "line-opacity": byZoom(9.8, 0, 10.4, 1) } },
    { id: "rivers-near", type: "line", source: "osm", "source-layer": "streams", minzoom: 9.8, filter: ["==", ["get", "kind"], "river"], layout: line,
      paint: { "line-color": c.water, "line-width": byZoom(10, 0.9, 12, 2, 15, 4.6), "line-opacity": byZoom(9.8, 0, 10.4, 1) } },
    { id: "water-banks", type: "line", source: "osm", "source-layer": "banks", minzoom: 8, layout: line,
      paint: { "line-color": c["river-casing"], "line-width": byZoom(8, 0.3, 11, 1.2, 14, 2.2) } },
    { id: "water", type: "fill", source: "osm", "source-layer": "water", filter: ["==", ["geometry-type"], "Polygon"],
      paint: { "fill-color": c.water, "fill-antialias": false } }
  ];
}

/** Roads: thin, and fewer the farther out you are. */
function roadLayers(c) {
  const line = { "line-cap": "round", "line-join": "round" };
  const road = (id, ranks, minzoom, color, width, extra = []) => ({ id, type: "line", source: "osm", "source-layer": "roads", minzoom, layout: line,
    filter: ["all", ["in", ["get", "rank"], ["literal", ranks]], ...extra],
    paint: { "line-color": color, "line-width": width, "line-opacity": byZoom(minzoom, 0, minzoom + 0.6, 1) } });
  const through = [["!", ["has", "link"]]];
  return [
    road("roads-local", [6], 11.8, c.road, byZoom(11.8, 0.3, 13, 0.8, 15, 2.2)),
    road("roads-lettered", [5], 10.7, c.road, byZoom(10.7, 0.4, 12, 0.9, 15, 2.8)),
    road("roads-state", [4], 9.3, c.road, byZoom(9.3, 0.5, 11, 1, 15, 3.2)),
    road("roads-us", [3], 7.6, c["road-major"], byZoom(7.6, 0.4, 10, 1, 15, 3.8), through),
    road("roads-ramps", [1, 2, 3], 11.5, c["road-major"], byZoom(11.5, 0.5, 15, 2.2), [["has", "link"]]),
    road("roads-highway", [2], 6.4, c["road-major"], byZoom(6.4, 0.5, 10, 1.3, 15, 4.4), through),
    road("roads-interstate", [1], 5, c["road-major"], byZoom(5, 0.6, 8, 1.2, 11, 2.2, 15, 5.4), through)
  ];
}

/** Everything outside Missouri gets paler; then county and state lines. */
function edgeLayers(c, s) {
  const join = { "line-join": "round", "line-cap": "round" };
  return [
    { id: "outside", type: "fill", source: "outside", paint: { "fill-color": c.outside, "fill-opacity": s.veil, "fill-antialias": false } },
    { id: "county-lines", type: "line", source: "county-lines", layout: join,
      paint: { "line-color": c.county, "line-width": byZoom(5, 0.3, 8, 0.7, 12, 1.2), "line-opacity": byZoom(5, 0.35, 8, 0.6) } },
    { id: "state-line-glow", type: "line", source: "state", layout: join, paint: { "line-color": c["state-line"], "line-width": byZoom(5, 3, 10, 9), "line-opacity": 0.1 } },
    { id: "state-line", type: "line", source: "state", layout: join, paint: { "line-color": c["state-line"], "line-width": byZoom(5, 0.9, 10, 1.6) } }
  ];
}

/** Names. Water in italic, towns in upright letters, counties in spaced capitals. */
function nameLayers(c) {
  const halo = (width = 1.4) => ({ "text-halo-color": faded(c["label-halo"], 0.9), "text-halo-width": width, "text-halo-blur": 0.4 });
  const inState = ["==", ["get", "mo"], 1], pop = ["get", "pop"];
  const along = (size, spacing) => ({ "symbol-placement": "line", "symbol-spacing": spacing, "text-font": ITALIC, "text-size": size, "text-letter-spacing": 0.06,
    "text-max-angle": 45, "text-padding": 6, "text-offset": [0, -0.75], "text-field": ["get", "name"] });
  const shield = ["match", ["get", "net"], "US:I", ["concat", "I-", ["get", "ref"]], "US:US", ["concat", "US ", ["get", "ref"]], "US:MO", ["concat", "MO ", ["get", "ref"]], ["get", "ref"]];
  const town = (id, minzoom, filter, font, size, opacity = 1, from = { source: "towns" }) => ({ id, type: "symbol", ...from, minzoom,
    filter: ["all", ...filter], layout: { "text-field": ["get", "name"], "text-font": font, "text-size": size, "text-max-width": 7, "text-padding": 8,
      "symbol-sort-key": ["-", 0, pop] }, paint: { "text-color": c.label, "text-opacity": opacity, ...halo() } });
  return [
    { id: DATA_SLOT, type: "symbol", source: "river-names", minzoom: 5.4, maxzoom: 12, filter: ["==", ["get", "band"], ["step", ["zoom"], 1, 7, 2, 8.4, 3, 10.3, 4]],
      layout: { ...along(["interpolate", ["linear"], ["zoom"], 6, ["match", ["get", "main"], 1, 12.5, 11.5], 10, ["match", ["get", "main"], 1, 17, 2, 15.5, 14]], 1), "symbol-placement": "line-center", "text-max-angle": 60 },
      paint: { "text-color": c["water-ink"], ...halo(1.2) } },
    { id: "names-river", type: "symbol", source: "osm", "source-layer": "streams", minzoom: 12, filter: ["all", ["==", ["get", "kind"], "river"], ["has", "name"]],
      layout: { ...along(byZoom(12, 14, 14, 16), 420), "text-max-angle": 33 }, paint: { "text-color": c["water-ink"], ...halo(1.2) } },
    { id: "names-stream", type: "symbol", source: "osm", "source-layer": "creeks", minzoom: 11, filter: ["all", ["has", "name"], [">=", ["get", "order"], ["step", ["zoom"], 4, 11.6, 3, 12.6, 2]]],
      layout: { ...along(byZoom(11, 12, 14, 14), 420), "text-max-angle": 28 }, paint: { "text-color": c["water-ink"], "text-opacity": 0.9, ...halo(1.2) } },
    { id: "names-road", type: "symbol", source: "osm", "source-layer": "roads", minzoom: 8.6,
      filter: ["all", ["has", "ref"], ["<=", ["get", "rank"], ["step", ["zoom"], 1, 9.6, 2, 10.6, 3, 11.4, 4, 12.4, 5]]],
      layout: { "symbol-placement": "line", "symbol-spacing": 520, "text-field": shield, "text-font": SANS, "text-size": byZoom(9, 9.5, 13, 11), "text-padding": 24,
        "text-rotation-alignment": "viewport", "text-letter-spacing": 0.03 },
      paint: { "text-color": c.label, "text-opacity": 0.62, ...halo(1.8) } },
    { id: "names-county", type: "symbol", source: "county-names", minzoom: 7.6, maxzoom: 11.2,
      layout: { "text-field": ["get", "name"], "text-transform": "uppercase", "text-font": SANS, "text-letter-spacing": 0.2, "text-size": byZoom(7.6, 8.5, 9, 10.5, 11, 13), "text-padding": 4, "text-max-width": 8 },
      paint: { "text-color": c.county, "text-opacity": byZoom(7.6, 0, 7.9, 0.95), ...halo(1.2) } },
    town("names-outside", 5, [["!", inState], [">=", pop, ["step", ["zoom"], 400000, 7, 100000, 8.5, 30000, 10, 5000]]], SANS, byZoom(5, 10.5, 10, 12.5), 0.5),
    town("names-hamlet", 11.5, [inState, ["==", ["get", "size"], "hamlet"]], SANS, byZoom(11.5, 10.5, 14, 13), 0.75, { source: "osm", "source-layer": "places" }),
    town("names-town", 7, [inState, ["<", pop, 25000], [">=", pop, ["step", ["zoom"], 12000, 7.8, 8000, 8.6, 3000, 9.5, 1000, 10.3, 200, 11, 0]]], SANS, byZoom(7, 11, 11, 13, 14, 16)),
    town("names-city", 5, [inState, [">=", pop, 25000], ["any", ["has", "capital"], [">=", pop, ["step", ["zoom"], 125000, 6.2, 70000, 6.8, 35000, 7.4, 25000]]]], BOLD,
      ["interpolate", ["linear"], ["zoom"], 5, ["case", [">=", pop, 250000], 13, 11], 10, ["case", [">=", pop, 250000], 19, [">=", pop, 60000], 16, 14.5]])
  ];
}

/** The whole map style. `palette` overrides any color by name; `mode` is "light" or "dark". */
export function basemapStyle({ palette = {}, mode = "light" } = {}) {
  const dark = mode === "dark", c = { ...PALETTES[dark ? "dark" : "light"], ...palette }, s = STRENGTH[dark ? "dark" : "light"];
  return {
    version: 8, name: `Missouri ${mode}`, glyphs: `${HERE}glyphs/{fontstack}/{range}.pbf`, sources: sources(),
    layers: [...groundLayers(c, s), ...roadLayers(c), ...edgeLayers(c, s), ...nameLayers(c)]
  };
}
