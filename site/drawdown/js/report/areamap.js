// The area map: the real basemap turned into a sharp picture, with rings, wells, the state line and any river or valley walls drawn over it as lines.
import { basemapStyle, prepareMapLibre } from "../../basemap/basemap.js";
import { wellsNear, squaresAround } from "../../engine/wells.js";
import { wellMark, wellFill, WELLS, PUMP_MARK, wallTicks } from "../lib/symbols.js";
import { text, INK, WATER } from "./figures.js";

const APP = new URL("../../", import.meta.url).href, open = async (path) => { const a = await fetch(APP + path); if (!a.ok) throw new Error(path); return a.json(); };
const PALETTE = { land: "#F4F2E9", paper: "#F4F2E9", water: "#A9C6EE", "water-ink": "#1C4C97", "river-casing": "#7FA3D8", road: "#D5CDBE", "road-major": "#B9AC97", county: "#77766F", "state-line": INK, label: "#1F1B33", "label-halo": "#FBFAF4", outside: "#FBFAF6" };
let library, wellFiles = new Map();

/** Brings in the map software the first time a map is needed. */
function loadLibrary() {
  library ??= new Promise((done, fail) => {
    if (window.maplibregl) return done(window.maplibregl);
    const css = document.createElement("link"); css.rel = "stylesheet"; css.href = APP + "basemap/vendor/maplibre/maplibre-gl.css"; document.head.append(css);
    const tag = document.createElement("script"); tag.src = APP + "basemap/vendor/maplibre/maplibre-gl-csp.js"; tag.onload = () => { prepareMapLibre(window.maplibregl); done(window.maplibregl); }; tag.onerror = fail; document.head.append(tag);
  });
  return library;
}

/** The part of the world shown: center, zoom and how to turn a place into picture units. */
export function frame({ lat, lon }, W, H, miles = 10.7) {
  const perPixel = (miles * 2 * 1609.344) / Math.min(W, H), zoom = Math.log2(40075016.686 * Math.cos(lat * Math.PI / 180) / (512 * perPixel)), size = 512 * 2 ** zoom;
  const world = (a, o) => [(o + 180) / 360 * size, (1 - Math.log(Math.tan(Math.PI / 4 + a * Math.PI / 360)) / Math.PI) / 2 * size], [cx, cy] = world(lat, lon);
  return { zoom, mile: 1609.344 / perPixel, xy: (a, o) => { const [x, y] = world(a, o); return [x - cx + W / 2, y - cy + H / 2]; } };
}

/** The map style with room kept for our own marks: a town's name steps aside for the pumping well, names keep clear of the words on the rings, and no name is cut by the edge of the picture. */
function roomyStyle(point, W, H) {
  const style = basemapStyle({ palette: PALETTE }), { mile } = frame(point, W, H), wide = 69.17 * Math.cos(point.lat * Math.PI / 180), keep = [];
  const mark = (x, y, size) => keep.push({ type: "Feature", properties: { size }, geometry: { type: "Point", coordinates: [point.lon + x / mile / wide, point.lat - y / mile / 69.05] } });
  mark(0, 0, 20); for (const miles of [1.25, 5.2, 9.8]) mark(0, -miles * mile, 14);
  for (let x = -W / 2; x <= W / 2; x += 18) { mark(x, -H / 2, 11); mark(x, H / 2, 11); } for (let y = -H / 2; y <= H / 2; y += 14) { mark(-W / 2, y, 11); mark(W / 2, y, 11); }
  style.sources["our-marks"] = { type: "geojson", data: { type: "FeatureCollection", features: keep } };
  // Only a town within 1.5 miles of the well moves, and only just clear of the pump. Every other name stands where the town is, or is left out.
  const away = ["distance", { type: "Point", coordinates: [point.lon, point.lat] }], close = style.layers.filter((q) => /^names-(town|city)$/.test(q.id)).map((q) => { const own = q.filter, twin = { ...q, id: q.id + "-close", filter: ["all", own, ["<=", away, 2400]], layout: { ...q.layout, "text-variable-anchor": ["top", "bottom", "left", "right"], "text-radial-offset": 2, "text-justify": "auto" } }; q.filter = ["all", own, [">", away, 2400]]; return twin; });
  style.layers.push(...close);
  style.layers.push({ id: "our-marks", type: "symbol", source: "our-marks", layout: { "text-field": "MM", "text-font": ["PublicSans-SemiBold"], "text-size": ["get", "size"], "text-allow-overlap": true, "text-padding": 1 }, paint: { "text-opacity": 0 } });
  return style;
}

/** Draws the basemap off screen. Gives two pictures: src, the whole map, and names, only its words on clear ground, to lay over the wells so they stay readable. */
export async function photograph(point, W, H, sharp = 3) {
  const maplibre = await loadLibrary(), holder = document.createElement("div"); holder.style.cssText = `position:fixed;left:-9999px;top:0;width:${W}px;height:${H}px`; document.body.append(holder);
  // Map tiles are never asked for again when they expire (refreshExpiredTiles): the map software's timers for that keep a removed map in memory.
  const map = new maplibre.Map({ refreshExpiredTiles: false, container: holder, style: roomyStyle(point, W, H), center: [point.lon, point.lat], zoom: frame(point, W, H).zoom, interactive: false, attributionControl: false, pixelRatio: sharp, fadeDuration: 0, canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true } });
  try {
    await new Promise((done) => { const late = setTimeout(done, 75000); map.once("idle", () => { clearTimeout(late); done(); }); });          // a slow machine gets time to load every road and river
    const take = async (...how) => { const picture = new Image(); picture.src = map.getCanvas().toDataURL(...how); await picture.decode(); return picture.src; }, src = await take("image/jpeg", 0.93);
    for (const layer of map.getStyle().layers) if (layer.type !== "symbol") map.setLayoutProperty(layer.id, "visibility", "none");
    await new Promise((done) => { const late = setTimeout(done, 9000); map.once("idle", () => { clearTimeout(late); done(); }); map.triggerRepaint(); }); return { src, names: await take("image/png") };
  } finally { map.remove(); holder.remove(); }
}

/** Every well on record within 10 miles, for the map only. */
export async function wellsWithin10(point) {
  const index = await open("data/wells/index.json"), there = index.squares ? new Set(Array.isArray(index.squares) ? index.squares.map((s) => (Array.isArray(s) ? s.join("_") : s)) : Object.keys(index.squares)) : null;
  const names = squaresAround(point, 10).filter((name) => !there || there.has(name));
  const files = await Promise.all(names.map((name) => { if (!wellFiles.has(name)) wellFiles.set(name, open(`data/wells/${name}.json`).catch(() => null)); return wellFiles.get(name); }));
  return wellsNear(point, 10, files.filter(Boolean), index);
}
/** The Notes screen's short wording, or null when that file is not there. */
export const writtenNotes = () => open("data/notes/notes.json").then((d) => d.notes).catch(() => null);
/** How the method did against published measurements, or null when that file is not there. */
export const hindcastFile = () => open("data/notes/hindcast.json").catch(() => null);
export const stateLines = () => open("data/state_line.json");

/** The end of the state line farthest from the well but still in the picture: room for the neighbor's name. */
function nearestLine(states, name, f, W, H) {
  let best = null; for (const run of states[name] ?? []) for (const [o, a] of run) { const [x, y] = f.xy(a, o), d = Math.hypot(x - W / 2, y - H / 2); if (x > 0 && x < W && y > 20 && y < H - 30 && (!best || d > best.d)) best = { x, y, d }; } return best;
}

/** The two pictures with the drawn marks between them. pictures = what photograph gave, or null while it is not there. */
export const layered = (pictures, marks) => `${pictures?.src ? `<img src="${pictures.src}" alt="">` : ""}${marks}${pictures?.names ? `<img class="names" src="${pictures.names}" alt="">` : ""}`;

/** Rings, wells, state line, river and walls, and the pumping well, as SVG over the picture. */
export function overlay(r, { W, H, wells = null, states = null, pick = null, fs = 13, dot = 1, site = null, towns = null, scaleBar = false }) {
  const f = frame(r.scenario, W, H), cx = W / 2, cy = H / 2, known = new Map(r.neighbors.map((q) => [q.id, q])); let s = "", stateName = "";
  if (states) { for (const runs of Object.values(states.states)) for (const run of runs) { const p = run.map(([o, a]) => f.xy(a, o)); if (p.some(([x, y]) => x > -60 && x < W + 60 && y > -60 && y < H + 60)) s += `<path d="M${p.map((q) => q.map((v) => v.toFixed(1)).join(" ")).join("L")}" fill="none" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round"/>`; }
    const b = r.place.nearest_state && nearestLine(states.states, r.place.nearest_state, f, W, H); if (b) { const u = [(b.x - cx) / b.d, (b.y - cy) / b.d], x = Math.max(44, Math.min(W - 44, b.x + u[0] * 46)), y = Math.max(20, Math.min(H - 12, b.y + u[1] * 30)); stateName = text(x, y, r.place.nearest_state.toUpperCase(), { a: "middle", b: 1, plate: "#FBFAF6", size: fs * 1.05 }); } }
  for (const b of r.method?.boundaries ?? []) {
    const t = b.toward_deg * Math.PI / 180, d = b.distance_ft / 5280 * f.mile, mx = cx + Math.sin(t) * d, my = cy - Math.cos(t) * d, a = b.runs_deg * Math.PI / 180, L = 5 * f.mile, x1 = mx - Math.sin(a) * L, y1 = my + Math.cos(a) * L, x2 = mx + Math.sin(a) * L, y2 = my - Math.cos(a) * L;
    if (b.kind === "wall") { const side = ((x2 - x1) * (cy - y1) - (y2 - y1) * (cx - x1)) > 0 ? -1 : 1; s += `<path d="${wallTicks(x1, y1, x2, y2, side, 11, 7)}" fill="none" stroke="${INK}" stroke-width="1.8"/>`; } else s += `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="#fff" stroke-width="6"/><path d="M${x1} ${y1}L${x2} ${y2}" stroke="${WATER}" stroke-width="3" stroke-dasharray="10 4"/>`;
  }
  const all = (wells ?? r.neighbors).map((q) => known.get(q.id) ?? { ...q, far: true }), rank = (q) => (q.far ? 0 : q.drop ? 2 : 1), size = dot * (all.length > 700 ? 0.5 : all.length > 250 ? 0.62 : 0.8);
  for (const q of all.sort((a, b) => rank(a) - rank(b) || (a.kind === "domestic" ? -1 : 1) - (b.kind === "domestic" ? -1 : 1))) {
    const [x, y] = f.xy(q.lat, q.lon), own = q.kind === "domestic" ? size * 0.72 : size, on = q.id === pick, fill = q.far ? "#E4E6E0" : wellFill(q, r.scenario.limit_ft);          // small marks are outlined in their own color, so blue and red can be told apart
    s += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"${q.far ? "" : ` data-id="${q.id}"`}>${on ? `<circle r="11" fill="#fff" stroke="${INK}" stroke-width="2.4"/>` : ""}${wellMark(q.kind, { fill, stroke: q.far ? "#767B76" : size < 0.65 && q.drop ? fill : INK, size: q.far ? own * 0.85 : own })}</g>`;
  }
  for (const m of [1, 5, 10]) s += `<circle cx="${cx}" cy="${cy}" r="${(m * f.mile).toFixed(1)}" fill="none" stroke="#fff" stroke-width="3" opacity=".8"/><circle cx="${cx}" cy="${cy}" r="${(m * f.mile).toFixed(1)}" fill="none" stroke="${INK}" stroke-width="1.5" stroke-dasharray="5 4"/>` + text(cx, cy - m * f.mile - (m === 10 ? -14 : 5), `${m} mi`, { a: "middle", b: 1, plate: "#FBFAF4" });
  s += `<g transform="translate(${cx} ${cy}) scale(1.15)"><circle r="12" fill="#fff" opacity=".85"/>${PUMP_MARK}</g>`;
  s += `<g transform="translate(${W - 20} 34)"><path d="M0 14V-12M-5 -4L0 -13L5 -4" fill="none" stroke="${INK}" stroke-width="2.2"/>${text(0, 27, "N", { a: "middle", b: 1 })}</g>${stateName}`;
  // D1's sheet map also names the nearest towns and rivers and has a short scale bar. Each name keeps clear of the rings'
  // words, the pumping well, the north arrow, the scale bar and the other names, and stays inside the frame.
  const taken = [{ x: cx - 16, y: cy - 16, w: 32, h: 32 }, { x: W - 32, y: 14, w: 26, h: 52 }, ...[1, 5, 10].map((m) => ({ x: cx - 22, y: cy - m * f.mile - (m === 10 ? -14 : 5) - fs, w: 44, h: fs + 4 }))];
  if (scaleBar) { const bar = scaleBarSvg(f.mile, H, fs); s += bar.svg; taken.push(bar.box); }
  if (site || towns) s += mapNames({ f, W, H, fs, site, towns, taken, point: r.scenario });
  return `<svg class="over" viewBox="0 0 ${W} ${H}" style="font-size:${fs}px" role="img" aria-label="Map of wells within 10 miles, with rings at 1, 5 and 10 miles.">${s}</svg>`;
}

/** A two-mile scale bar in the lower left corner, in D1's alternating black and white. */
function scaleBarSvg(mile, H, fs) {
  const x = 10, y = H - 12, unit = mile;
  const svg = `<rect x="${x}" y="${y}" width="${unit.toFixed(1)}" height="4" fill="${INK}" stroke="${INK}" stroke-width=".8"/><rect x="${(x + unit).toFixed(1)}" y="${y}" width="${unit.toFixed(1)}" height="4" fill="#fff" stroke="${INK}" stroke-width=".8"/>`
    + text(x, y - 4, "0", { a: "middle", size: fs * 0.9, plate: "#FBFAF4" }) + text(x + unit, y - 4, "1", { a: "middle", size: fs * 0.9, plate: "#FBFAF4" }) + text(x + 2 * unit, y - 4, "2 mi", { a: "start", size: fs * 0.9, plate: "#FBFAF4" });
  return { svg, box: { x: x - 6, y: y - 4 - fs, w: 2 * unit + 34, h: fs + 10 } };
}

const fits = (b, taken, W, H) => b.x > 4 && b.y > 4 && b.x + b.w < W - 4 && b.y + b.h < H - 4 && !taken.some((t) => b.x < t.x + t.w + 2 && t.x < b.x + b.w + 2 && b.y < t.y + t.h + 2 && t.y < b.y + b.h + 2);
/** About how wide a name is on the sheet (the sheet's sans and serif run close to this). */
const wide = (name, size, italic = false) => name.length * size * (italic ? 0.5 : 0.56);

/**
 * Names on the sheet map: up to three towns from the place list (the largest first, a small square at the town) and up to
 * three named rivers from the place's own stream lines (the larger first, set beside a point of their line, in italic).
 */
function mapNames({ f, W, H, fs, site, towns, taken, point }) {
  let s = "";
  const size = fs * 0.95, inFrame = ([x, y]) => x > 6 && x < W - 6 && y > 6 && y < H - 6;
  const near = (towns ?? []).map((t) => ({ ...t, at: f.xy(t.lat, t.lon) })).filter((t) => inFrame(t.at) && Math.hypot(t.at[0] - W / 2, t.at[1] - H / 2) > 18).sort((a, b) => b.size - a.size);
  let put = 0;
  for (const t of near) {
    if (put >= 3) break;
    const [x, y] = t.at, w = wide(t.name, size);
    for (const [dx, a] of [[7, "start"], [-7, "end"]]) {
      const b = { x: a === "end" ? x + dx - w : x + dx, y: y - size * 0.6, w, h: size + 2 };
      if (!fits(b, taken, W, H)) continue;
      s += `<rect x="${(x - 3).toFixed(1)}" y="${(y - 3).toFixed(1)}" width="6" height="6" fill="${INK}"/>` + text(x + dx, y + size * 0.35, t.name, { a, b: 1, size, plate: "#FBFAF4" });
      taken.push(b, { x: x - 4, y: y - 4, w: 8, h: 8 }); put++; break;
    }
  }
  const byName = new Map();
  for (const st of site?.streams ?? []) if (st.name) { const have = byName.get(st.name) ?? { name: st.name, order: st.order ?? 3, pts: [] }; have.order = Math.max(have.order, st.order ?? 3); for (const ln of st.lines ?? []) for (const [lon, lat] of ln) have.pts.push(f.xy(lat, lon)); byName.set(st.name, have); }
  const rivers = [...byName.values()].map((q) => ({ ...q, pts: q.pts.filter(inFrame) })).filter((q) => q.pts.length > 3).sort((a, b) => b.order - a.order || b.pts.length - a.pts.length);
  put = 0;
  for (const q of rivers) {
    if (put >= 3) break;
    const w = wide(q.name, size, true);
    find: for (const at of [0.5, 0.35, 0.65, 0.2, 0.8]) {
      const [x, y] = q.pts[Math.floor(q.pts.length * at)];
      for (const [dx, dy] of [[6, 13], [6, -6], [-6 - w, 13], [-6 - w, -6]]) {
        const b = { x: x + dx, y: y + dy - size * 0.85, w, h: size + 2 };
        if (!fits(b, taken, W, H)) continue;
        s += `<text x="${(x + dx).toFixed(1)}" y="${(y + dy).toFixed(1)}" fill="${WATER}" stroke="#FBFAF4" stroke-width="3.4" stroke-linejoin="round" paint-order="stroke" style="font: italic 400 ${size.toFixed(1)}px var(--r-serif, Georgia, serif)">${safeText(q.name)}</text>`;
        taken.push(b); put++; break find;
      }
    }
  }
  return s;
}
/** Text safe inside SVG. */
const safeText = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** Counts by kind for the legend: within 5 miles and within 10. */
export function legend(r, wells) {
  const count = (list) => list.reduce((c, q) => ((c[q.kind] = (c[q.kind] ?? 0) + 1), c), {}), five = count(r.neighbors), ten = wells ? count(wells) : null;
  return Object.keys(WELLS).filter((k) => five[k] || ten?.[k]).map((kind) => ({ kind, five: five[kind] ?? 0, ten: ten ? ten[kind] ?? 0 : null }));
}
