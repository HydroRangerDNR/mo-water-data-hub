// The real map under the plan. It only shows land, water, roads and names; everything about wells is drawn on top by sheet-plan.js.
// If the browser cannot draw it (no WebGL), a plain map of rivers and county lines takes its place.
const HERE = new URL("../../basemap/", import.meta.url).href;

/** The plate's own colors for the map (the D1 paper and inks of css/site.css): paper ground, blue water, ink names. */
const PALETTE = { paper: "#F2EDE2", land: "#EEE7D8", "relief-shadow": "#7A6E5A", "relief-light": "#FFFFFF", water: "#A9C6D6", "water-ink": "#1F5F8B", "river-casing": "#4F7FA3",
  road: "#CFC5B0", "road-major": "#A99F8A", county: "#6B6253", "state-line": "#1D1A15", label: "#1D1A15", "label-halo": "#FAF7F0", outside: "#E6DFD0" };

/** Loads the map software once. */
let loading = null;
function loadMapLibre() {
  loading ??= new Promise((yes, no) => { if (globalThis.maplibregl) return yes(globalThis.maplibregl); const s = document.createElement("script"); s.src = HERE + "vendor/maplibre/maplibre-gl-csp.js"; s.onload = () => yes(globalThis.maplibregl); s.onerror = no; document.head.append(s); });
  return loading;
}
/** What draws this browser's 3D graphics: "none", "software" (slow) or "hardware". */
export function graphics() {
  try { const gl = document.createElement("canvas").getContext("webgl2"); if (!gl) return "none"; const info = gl.getExtension("WEBGL_debug_renderer_info"), name = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : ""; gl.getExtension("WEBGL_lose_context")?.loseContext(); return /swiftshader|llvmpipe|software|basic render/i.test(name) ? "software" : "hardware"; }
  catch { return "none"; }
}
/** Zoom level that gives a number of pixels per mile at a latitude. */
const zoomFor = (perMile, lat) => Math.log2(perMile * 24901.46 * Math.cos(lat * Math.PI / 180) / 512);

/**
 * Makes the map in `box`. Returns { place(view), turn(bearing), kind, stop() }.
 * view = { w, h, S (pixels a mile), lat, lon, bearing } with the well at the center.
 * On slow graphics the finished picture is spun as it is, then redrawn with upright names when the hand stops.
 */
export async function makeMap(box, { force } = {}) {
  let kind = force ?? graphics(); const inner = document.createElement("div"); inner.className = "sheet-map-in"; box.append(inner);
  if (kind === "none") return plainMap(inner);
  let map, view = null, drawnAt = 0, settle = 0, slow = kind === "software", tested = 0, spent = 0;
  try {
    const [gl, { basemapStyle, prepareMapLibre }] = await Promise.all([loadMapLibre(), import("../../basemap/basemap.js")]); if (!prepareMapLibre.done) { prepareMapLibre(gl); prepareMapLibre.done = true; }
    const style = basemapStyle({ mode: "light", palette: PALETTE });
    for (const l of style.layers) if (l.id === "state-line") l.paint = { ...l.paint, "line-width": 0 };               // drawn on the plan instead, so it shows with and without this map
    // refreshExpiredTiles: no map tile is asked for again when it expires (the map software's timers for that keep a removed map in memory).
    map = new gl.Map({ refreshExpiredTiles: false, container: inner, style, center: [-92.5, 38.5], zoom: 6, interactive: false, attributionControl: false, fadeDuration: 0, pixelRatio: slow ? 1 : Math.min(2, devicePixelRatio), maxPitch: 0 });
  } catch { inner.replaceChildren(); return plainMap(inner); }
  const size = (v) => { const side = Math.ceil(Math.hypot(v.w, v.h)) + 4, W = slow ? side : v.w, H = slow ? side : v.h; inner.style.cssText = `width:${W}px;height:${H}px;left:${(v.w - W) / 2}px;top:${(v.h - H) / 2}px`; map.resize(); };
  const show = () => { settle = 0; inner.style.transform = ""; drawnAt = view.bearing; map.jumpTo({ center: [view.lon, view.lat], zoom: zoomFor(view.S, view.lat), bearing: view.bearing - 90 }); };
  return {
    get kind() { return slow ? "software" : "hardware"; }, map,
    place(v) { view = { ...v }; size(v); show(); },
    turn(bearing) {
      if (!view) return; view.bearing = bearing;
      if (!slow) { const t = performance.now(); show(); map.redraw?.(); spent += performance.now() - t; if (++tested === 12 && spent / 12 > 26) { slow = true; size(view); show(); } return; }
      inner.style.transform = `rotate(${drawnAt - bearing}deg)`; clearTimeout(settle); settle = setTimeout(show, 450);
    },
    /** Slow graphics only: wait with the upright redraw while something else is moving. */
    hold() { if (settle) { clearTimeout(settle); settle = setTimeout(show, 450); } },
    stop() { clearTimeout(settle); map.remove(); inner.remove(); }
  };
}

/** The plain map: rivers and county lines from the same files, drawn without WebGL. */
async function plainMap(inner) {
  const cv = document.createElement("canvas"); inner.append(cv); let view = null, shapes = null, gone = false;
  const draw = () => {
    if (!view || gone) return; const r = Math.min(2, devicePixelRatio), { w, h, S, lat, lon, bearing } = view, c = cv.getContext("2d"), kx = 69.17 * Math.cos(lat * Math.PI / 180), a = bearing * Math.PI / 180;
    cv.width = w * r; cv.height = h * r; cv.style.cssText = `width:${w}px;height:${h}px`; inner.style.cssText = `width:${w}px;height:${h}px;left:0;top:0`;
    c.setTransform(r, 0, 0, r, 0, 0); c.fillStyle = PALETTE.land; c.fillRect(0, 0, w, h); if (!shapes) return;
    const px = ([x, y]) => { const e = (x - lon) * kx, n = (y - lat) * 69; return [w / 2 + S * (e * Math.sin(a) + n * Math.cos(a)), h / 2 - S * (-e * Math.cos(a) + n * Math.sin(a))]; }, near = 16 / 69;
    const trace = (line) => { let on = false; for (const p of line) { if (Math.abs(p[0] - lon) > near * 1.4 || Math.abs(p[1] - lat) > near) { on = false; continue; } const q = px(p); on ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); on = true; } };
    const all = (file, color, width) => { c.beginPath(); for (const f of file.features) { const g = f.geometry, parts = g.type === "LineString" ? [g.coordinates] : g.type === "Polygon" || g.type === "MultiLineString" ? g.coordinates : g.coordinates.flat(); parts.forEach(trace); } c.strokeStyle = color; c.lineWidth = width; c.lineJoin = c.lineCap = "round"; c.stroke(); };
    all(shapes[1], "#98A093", 1); all(shapes[0], PALETTE["river-casing"], 2.4);
  };
  Promise.all(["rivers", "county_lines"].map((n) => fetch(`${HERE}overlays/${n}.geojson`).then((r) => r.json()))).then((s) => { shapes = s; draw(); }).catch(() => {});
  return { kind: "none", place(v) { view = { ...v }; draw(); }, turn(b) { if (view) { view.bearing = b; draw(); } }, stop() { gone = true; inner.remove(); } };
}
