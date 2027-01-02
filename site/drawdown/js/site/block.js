// The living block: a square of real Missouri ground with a quarter cut away at the well, drawn in 3D.
// Size, depth and the scale of the water cone fit the place. x runs along the cut's first side, z along its second,
// y is up, and 10 units reach from the well to the edge. This file draws the model and points at it; the site screen's "3D"
// view (block-3d.js) adds the hands, the words (block-labels.js) and the key. The printed report photographs the same block
// (report/cutaway.js) in its own inks (LOOKS.print). The screens' other drawings read the curve helpers below.
import { layersAt } from "../../engine/column.js";
import { makeField, fieldDrops, reachNeeded } from "../../engine/drawdown.js";
import { ROCKS, paintBed } from "../lib/rocks.js";
import { landPicture } from "./block-land.js";
import { graphics } from "./sheet-map.js";

const TALL = 9.6;
/**
 * The inks of the block. print = the colors the printed report has had from the start. atlas = the site screen's plate (the
 * D1 inks of css/site.css and js/site/engrave.js): river blue for water, gold for the water this pumping takes, red past
 * the reader's own number. The rock colors are the same in both (js/lib/rocks.js). land = the top of the block (block-land.js).
 */
export const LOOKS = {
  print: { ink: 0x1f1b33, river: 0x0b3fb8, riverWall: 0x1f6fe0, rockWall: 0x4a4660, glass: 0xffffff, water: 0x0b3fb8, otherWater: 0x8fa6c4, taken: 0xf2a900, over: 0xb3261e, picked: 0xf2a900, cap: 0xf2a900, open: 0x0b3fb8,
    gone: 0xffffff, goneShare: 0.62, range: 0x0b2f9a, pinned: 0xf2a900, line: 0x0b3fb8, sheet: ["#58B4F5", "#1F6FE0", "#0B2F9A"], corner: [45, 20, 60], shade: 0xdcd8e2,
    land: { ground: "#DCE8BC", valley: "#F7EC9E", stream: "#1C62C9", ink: "#1F1B33", relief: 0.86 } },
  atlas: { ink: 0x1d1a15, river: 0x1f5f8b, riverWall: 0x1f5f8b, rockWall: 0x4f483d, glass: 0xfaf7f0, water: 0x1f5f8b, otherWater: 0x8fa9ba, taken: 0xe0a02a, over: 0xa3271b, picked: 0xf1d38a, cap: 0xa3271b, open: 0xa3271b,
    gone: 0xf6d98e, goneShare: 0.78, range: 0x1d1a15, pinned: 0x4f483d, line: 0x1d1a15, sheet: ["#8FB9D3", "#4A86AC", "#17486B"], corner: [40, 30, 20], shade: 0xddd8cf,
    land: { ground: "#EFE8D6", valley: "#F0E2A2", stream: "#1F5F8B", ink: "#1D1A15", relief: 0.5 } }
};
/** The water a neighbor well loses is drawn at the depth scale, but never thinner than this, so a small drop still shows: about a pixel on the screen, two on paper. */
const LEAST = { screen: 0.03, print: 0.07 };
const NICE = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000];
const lerp = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), rad = (d) => d * Math.PI / 180;

/** Loads three.js the first time it is needed. */
let loading = null;
export const loadThree = () => (loading ??= window.THREE ? Promise.resolve(window.THREE) : new Promise((done, fail) => {
  const s = document.createElement("script"); s.src = new URL("../../vendor/three.min.js", import.meta.url).href;
  s.onload = () => done(window.THREE); s.onerror = () => fail(new Error("three.js did not load")); document.head.append(s);
}));

/** Reads a curve kept on rising distances, evenly on a log scale. */
export function readCurve(mi, list, at) {
  if (at <= mi[0]) return list[0];
  for (let i = 1; i < mi.length; i++) if (at <= mi[i]) return lerp(list[i - 1], list[i], Math.log(at / mi[i - 1]) / Math.log(mi[i] / mi[i - 1]));
  return list[list.length - 1];
}
/** One curve from a result or a film day: the profile with the exact ring values worked in, so 5 miles reads the same everywhere. */
export function curveOf({ profile, rings }) {
  const rows = [...profile.mi.map((mi, i) => ({ mi, p10: profile.p10?.[i], p50: profile.p50[i], p90: profile.p90?.[i] })).filter((r) => !rings.some((q) => Math.abs(q.mi - r.mi) < r.mi * 0.03)), ...rings].sort((a, b) => a.mi - b.mi);
  return { mi: rows.map((r) => r.mi), p10: rows.map((r) => r.p10), p50: rows.map((r) => r.p50), p90: rows.map((r) => r.p90) };
}
/** How far the block reaches: far enough that the drop at its edge is small beside the drop near the well. */
export function fitHalf(result, curve = null) {
  if (result.still) return 5;
  // curve: the drop the screen draws (js/site/lead.js); the result's own profile and rings when none is given.
  const line = curve ?? result.profile, near = curve ? readCurve(curve.mi, curve.p50, 0.25) : result.rings[0].p50;
  return [2.5, 5].find((h) => readCurve(line.mi, line.p50, h) < Math.max(0.05, near * 0.08)) ?? 10;
}
export const ringsFor = (half) => ({ 1: [0.25, 0.5, 1], 2.5: [0.5, 1, 2], 5: [1, 2, 5], 10: [1, 5, 10] })[half];
/** Which way the first side of the cut runs: along the valley where there is one, otherwise the section line's direction. */
export function fitFacing(result, bearing) {
  const lines = result.method.boundaries;
  if (!lines.length) return bearing;
  const off = Math.abs((((bearing - lines[0].runs_deg) % 180) + 180) % 180); if (bearing !== 90 && off > 2 && off < 178) return bearing;      // turned by hand to some other direction
  const run = lines[0].runs_deg, room = (toward) => Math.min(...lines.filter((l) => l.kind === "wall").map((l) => { const a = Math.cos(rad(l.toward_deg - toward)); return a > 0.3 ? l.distance_ft / a : 1e9; }));
  return room(run + 90) >= room(run + 270) ? run % 360 : (run + 180) % 360;
}

/**
 * look: one of LOOKS. whole = true (the screen's model) also walls the two sides behind the cut, so it can be turned all the
 * way round, draws every well that stands in the cut, and goes deep enough for the wells of the pumped aquifer.
 */
export function makeBlock(THREE, host, { still = false, fine = false, look = LOOKS.print, whole = false, onDraw = () => {}, onLost = () => {} } = {}) {
  // Without a graphics card every dot is worked out by the processor: no edge smoothing then, and half the dots across while something moves. fine = true (the printed picture) always gets every dot.
  const slow = !fine && graphics() === "software", sharp = slow ? 1 : Math.min(2, Math.max(1, devicePixelRatio || 1)), ROUGH = 0.5; let rest = 0, lost = 0, ended = false;
  const renderer = new THREE.WebGLRenderer({ antialias: !slow, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(sharp); renderer.outputColorSpace = THREE.SRGBColorSpace;
  const canvas = renderer.domElement; canvas.className = "ground"; canvas.setAttribute("aria-hidden", "true"); host.prepend(canvas);
  // The graphics can stop, for example after sleep or in a remote session. They usually come back at once; when they do not, the caller is told.
  canvas.addEventListener("webglcontextlost", () => { if (!ended) lost = setTimeout(onLost, 2500); });
  canvas.addEventListener("webglcontextrestored", () => { clearTimeout(lost); ask(); });
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(17, 1, 5, 500);
  const paint = (color, more = {}) => new THREE.MeshBasicMaterial({ color, ...more });
  let ground = new THREE.Group(), g = null;               // everything that belongs to one place; g = its measurements
  scene.add(ground);

  // ---- the ground: built once per place, size and direction ---------------------------------------------------
  /** Block x, z to longitude and latitude, and back. */
  function placeOf(x, z) { const X = x / g.mi, Z = z / g.mi, s = Math.sin(rad(g.facing)), c = Math.cos(rad(g.facing)), e = X * s + Z * c, n = X * c - Z * s; return { lat: g.point.lat + n / 69, lon: g.point.lon + e / g.kx }; }
  function blockOf({ lat, lon }) { const e = (lon - g.point.lon) * g.kx, n = (lat - g.point.lat) * 69, s = Math.sin(rad(g.facing)), c = Math.cos(rad(g.facing)); return [(e * s + n * c) * g.mi, (e * c - n * s) * g.mi]; }
  /** Real ground height at a spot, in block units above the ground at the well. */
  function land(x, z) {
    const { lat, lon } = placeOf(x, z), y = (lat - 35.75) * 64 - 0.5, X = (lon + 96) * 64 - 0.5, r = Math.floor(y), c = Math.floor(X), fy = y - r, fx = X - c; let sum = 0, w = 0;
    for (const [a, b, k] of [[r, c, (1 - fy) * (1 - fx)], [r, c + 1, (1 - fy) * fx], [r + 1, c, fy * (1 - fx)], [r + 1, c + 1, fy * fx]]) { const v = g.site.grid.at("ground_ft", a, b); if (v !== null) { sum += k * v; w += k; } }
    return w ? (sum / w - g.groundFt) * g.ft : 0;
  }
  const SLOTS = ["SOIL", "SEL", "ALV", "DRF", "BVD", "DRF2", "WLX", "PCC", "MCN", "SOIL2", "PEN", "MIS", "OCU", "OZU", "OZM", "OZL", "SCU", "STF", "PCB"];
  /** The bottom of every bed at a spot, as heights in block units. A bed that is missing has no thickness. */
  function bedsAt(x, z) {
    const p = placeOf(x, z), found = layersAt(g.site, p.lat, p.lon, g.bedrock), top = land(x, z), by = {}; let sawSand = false, below = 0;
    for (const l of found?.layers ?? []) { let k = l.code; if (k === "BVD") sawSand = true; if (k === "DRF" && sawSand) k = "DRF2"; if (k === "SOIL" && l.top > 1) k = "SOIL2"; by[k] = l.bot; }
    if (by.PCB) by.PCB = Math.max(by.PCB, g.deep + 2 * Math.max(0, top / g.ft));
    return { top, bottoms: SLOTS.map((k) => { below = Math.max(below, by[k] ?? below); return top - below * g.ft; }) };
  }

  /** Takes a group off the scene and gives back its memory on the graphics card: shapes, paints and pictures. */
  function clear(group) { scene.remove(group); group.traverse((m) => { m.geometry?.dispose(); if (m.material) { m.material.map?.dispose(); m.material.dispose(); } }); }
  /** The deepest well of the pumped aquifer on the block, in feet, but no deeper than `most`. */
  function deepestNear(result, half, most) { return result.neighbors.reduce((deep, n) => (n.same_aquifer && n.dist_mi <= half * 1.3 && n.depth_ft > deep && n.depth_ft <= most ? n.depth_ft : deep), 0); }
  /** Measures a place, then builds land, cut sides, outlines, edges of the aquifer and wells. */
  function build({ site, result, half, facing }) {
    const point = site.point, w = result.well, need = Math.max(result.scenario.depth_ft, w.aquifer_bot_ft), bottom = whole ? Math.max(need, deepestNear(result, half, need * 1.35)) : need, lowest = result.column[result.column.length - 1], last = lowest.code === "PCB" ? Math.max(lowest.bot_ft, result.scenario.depth_ft * 1.06) : lowest.bot_ft;      // basement rock has no bottom, so the block goes as deep as the well
    clear(ground); ground = new THREE.Group(); scene.add(ground);
    g = { site, point, half, facing, mi: 10 / half, kx: 69.17 * Math.cos(rad(point.lat)), groundFt: result.place.ground_ft, bedrock: result.scenario.bedrock_ft, ft: 1, unit: w.unit };
    let hi = -1e9, lo = 1e9; for (let x = -10; x <= 10; x += 2) for (let z = -10; z <= 10; z += 2) { const v = land(x, z); hi = Math.max(hi, v); lo = Math.min(lo, v); }
    const deep = Math.max(200, Math.min(last, Math.max(bottom * 1.26 + 50, (hi - lo) * 1.45, 60 - lo)));
    Object.assign(g, { deep, ft: TALL / deep, floorFt: Math.min(deep * 0.93, Math.max(bottom * 1.05 + 8, 20 - lo)), hi: hi * TALL / deep, base: -TALL });
    g.floor = -g.floorFt * g.ft; g.top = g.hi + 0.15;
    const map = new THREE.CanvasTexture(landPicture(g, placeOf, blockOf, () => { if (ended) return; map.needsUpdate = true; ask(); }, look.land)); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    const piece = (x0, z0, extra) => {
      const m = 40, p = [], uv = [], ix = [];
      for (let j = 0; j <= m; j++) for (let i = 0; i <= m; i++) { const x = x0 + 10 * i / m, z = z0 + 10 * j / m; p.push(x, land(x, z), z); uv.push((x + 10) / 20, 1 - (z + 10) / 20); if (i < m && j < m) { const a = j * (m + 1) + i; ix.push(a, a + m + 1, a + 1, a + 1, a + m + 1, a + m + 2); } }
      const s = new THREE.BufferGeometry(); s.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); s.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); s.setIndex(ix);
      const mesh = new THREE.Mesh(s, new THREE.MeshBasicMaterial({ map, ...extra })); ground.add(mesh); return mesh;
    };
    // What the pointer can meet (under): the land and the two sides of the cut, where a drop can be read, and the rock round them, where none can.
    g.land = [piece(-10, -10), piece(0, -10), piece(-10, 0)]; g.cut = []; g.round = [];
    g.lid = piece(0, 0, { transparent: true, opacity: 0 }); g.lid.visible = false; g.lid.renderOrder = 9;
    g.outlines = [];
    const cutA = (t) => [t, 0], cutB = (t) => [0, t], base = () => g.base, floor = () => g.floor, SHADE = look.shade;
    g.cut.push(side(cutA, land, floor, 0xffffff, true), side(cutB, land, floor, SHADE, true));
    g.round.push(side((t) => [-10 + t, 10], land, base), side((t) => [10, -10 + t], land, base, SHADE));
    g.round.push(side((t) => [t, 10], floor, base), side((t) => [10, t], floor, base, SHADE));
    if (whole) g.round.push(side((t) => [-10, 10 - t], land, base, SHADE, false, 20), side((t) => [10 - t, -10], land, base, 0xffffff, false, 20));
    for (const [x, z, top] of [[-10, 10, land], [0, 10, land], [10, 0, land], [10, -10, land], [10, 10, floor], [0, 0, land], ...(whole ? [[-10, -10, land]] : [])]) rod([[x, top(x, z), z], [x, x || z ? g.base : g.floor, z]], 0.035, look.ink);
    floorPlate(result.column); edges(result); wellTubes(result); g.fieldKey = null;
    g.column = result.column; aim();
  }

  /** A line with thickness that follows points. */
  function rod(points, r, color, keep) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, "catmullrom", 0);
    const m = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(1, points.length * 2), r, 5), paint(color)); ground.add(m); if (!keep) g.outlines.push(m); return m;
  }
  /** One side of the block, `long` units from end to end, painted bed by bed on a canvas and hung on the 3D shape. Gives the shape. */
  function side(at, upper, lower, tint = 0xffffff, dark = false, long = 10) {
    const U = 92 * 10 / long, w = long * U, y = (v) => (g.top - v) * U, h = Math.round((g.top - g.base) * U), c = document.createElement("canvas"), n = 48, cuts = Array.from({ length: n + 1 }, (_, i) => bedsAt(...at(long * i / n)));
    c.width = w; c.height = h; const p = c.getContext("2d"), read = (get) => (x) => { const f = clamp(x / w * n, 0, n), i = Math.min(n - 1, Math.floor(f)); return y(lerp(get(cuts[i]), get(cuts[i + 1]), f - i)); };
    let above = read((s) => s.top);
    SLOTS.forEach((slot, k) => { const below = slot === "PCB" ? () => h + 4 : read((s) => Math.min(s.top, s.bottoms[k])); paintBed(p, slot.slice(0, 4) === "SOIL" ? "SOIL" : slot.slice(0, 3), 0, w, above, below, 0.27 * U, 0.026 * U); above = below; });
    if (dark) { const s = p.createLinearGradient(0, 0, w * 0.45, 0); s.addColorStop(0, `rgba(${look.corner},.36)`); s.addColorStop(1, `rgba(${look.corner},0)`); p.fillStyle = s; p.fillRect(0, 0, w, h); }
    const pos = [], uv = [], ix = [], v = (Y) => 1 - (g.top - Y) / (g.top - g.base);
    for (let i = 0; i <= n; i++) { const q = at(long * i / n), a = upper(...q), b = Math.min(a, lower(...q)); pos.push(q[0], a, q[1], q[0], b, q[1]); uv.push(i / n, v(a), i / n, v(b)); if (i < n) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3); }
    const s = new THREE.BufferGeometry(); s.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); s.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); s.setIndex(ix);
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    const mesh = new THREE.Mesh(s, new THREE.MeshBasicMaterial({ map, color: tint, side: THREE.DoubleSide })); ground.add(mesh);
    const edge = (f) => Array.from({ length: 41 }, (_, i) => { const q = at(long * i / 40); return [q[0], f(...q), q[1]]; });
    rod(edge(upper), 0.035, look.ink); rod(edge(lower), 0.035, look.ink); return mesh;
  }
  /** The floor of the cut, in the color of the rock at that depth, darker toward the well's corner. */
  function floorPlate(column) {
    const code = (column.find((l) => g.floorFt >= l.top_ft && g.floorFt < l.bot_ft) ?? column[column.length - 1]).code, far = new THREE.Color(ROCKS[code].fill), near = far.clone().multiplyScalar(0.62), s = new THREE.PlaneGeometry(10, 10, 12, 12), col = [], q = new THREE.Color(), a = s.attributes.position;
    s.rotateX(-Math.PI / 2); s.translate(5, g.floor, 5);
    for (let i = 0; i < a.count; i++) { const x = a.getX(i), z = a.getZ(i); q.lerpColors(near, far, Math.pow(clamp(Math.min(x, z) / 7 * 0.75 + Math.hypot(x, z) / 14 * 0.4, 0, 1), 0.6)); col.push(q.r, q.g, q.b); }
    s.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)); const mesh = new THREE.Mesh(s, new THREE.MeshBasicMaterial({ vertexColors: true })); ground.add(mesh); g.round.push(mesh);
  }

  /** Rivers and valley walls the method uses: a line on the land, and a curtain down through the aquifer inside the cut. */
  function edges(result) {
    g.edges = result.method.boundaries.map((b) => {
      const d = b.distance_ft / 5280 * g.mi, t = rad(b.toward_deg), run = rad(b.runs_deg), s = Math.sin(rad(g.facing)), c = Math.cos(rad(g.facing));
      const turn = (e, n) => [e * s + n * c, e * c - n * s], [px, pz] = turn(d * Math.sin(t), d * Math.cos(t)), [ux, uz] = turn(Math.sin(run), Math.cos(run));
      const inside = (k, from) => { const x = px + ux * k, z = pz + uz * k; return x >= from && x <= 10 && z >= from && z <= 10; }, whole = [], cut = [];
      for (let k = -30; k <= 30; k += 0.1) { if (inside(k, -10)) whole.push(k); if (inside(k, 0)) cut.push(k); }
      const at = (k) => [px + ux * k, pz + uz * k], color = b.kind === "river" ? look.river : look.ink;
      if (cut.length > 3) {
        const [a, z] = [at(cut[0]), at(cut[cut.length - 1])], top = 0.02, low = Math.max(g.floor, -result.well.aquifer_bot_ft * g.ft), s3 = new THREE.BufferGeometry();
        s3.setAttribute("position", new THREE.Float32BufferAttribute([a[0], top, a[1], a[0], low, a[1], z[0], top, z[1], z[0], low, z[1]], 3)); s3.setIndex([0, 1, 2, 2, 1, 3]);
        const m = new THREE.Mesh(s3, paint(b.kind === "river" ? look.riverWall : look.rockWall, { transparent: true, opacity: b.kind === "river" ? 0.34 : 0.3, side: THREE.DoubleSide, depthWrite: false })); m.renderOrder = 5; ground.add(m); g.curtains = [...(g.curtains ?? []), m];
        rod([[a[0], top, a[1]], [z[0], top, z[1]]], 0.05, color); rod([[a[0], low, a[1]], [z[0], low, z[1]]], 0.03, color);
      }
      return { ...b, ends: whole.length > 3 ? [at(whole[0]), at(whole[whole.length - 1])] : null, cutMid: cut.length > 3 ? at(cut[Math.floor(cut.length * 0.72)]) : null, whole: whole.map(at) };
    });
  }

  // ---- wells ----------------------------------------------------------------------------------------------------
  const tube = (parent, x, z, top, bottom, r, color, more) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 10), paint(color, more)); m.userData = { x, z }; stretch(m, top, bottom); parent.add(m); return m; };
  function stretch(m, top, bottom) { const h = Math.max(0.01, top - bottom); m.scale.y = h; m.position.set(m.userData.x, bottom + h / 2, m.userData.z); }
  /** Neighbor wells: a place on the block for each, and an upright glass, as deep as the well, for the ones that stand in the cut. */
  function wellTubes(result) {
    let glasses = 0; const most = whole ? [Infinity, Infinity] : [34, 46];
    g.wells = [...result.neighbors].sort((a, b) => (b.drop?.p50 ?? -1) - (a.drop?.p50 ?? -1)).map((n) => {
      const [x, z] = blockOf(n); if (Math.abs(x) > 9.9 || Math.abs(z) > 9.9) return null;
      const well = { n, x, z, y: land(x, z), inCut: x > 0.05 && z > 0.05 };
      if (well.inCut && n.depth_ft && (n.drop ? glasses < most[0] : glasses < most[1]) && (whole || Math.abs(x * 0.93 - z * 0.366) > 0.32)) {              // in the picture for paper, a glass right behind the pumping well would look like part of it
        glasses++; const low = Math.max(well.y - n.depth_ft * g.ft, g.floor + 0.02), thin = n.drop ? 1 : 0.55, top = well.y + 0.05;
        well.low = low; well.cut = well.y - n.depth_ft * g.ft < low - 0.001;          // cut = the well goes on below the floor of the cut
        well.rim = tube(ground, x, z, top, low, 0.105 * thin, look.ink, { side: THREE.BackSide }); well.glass = tube(ground, x, z, top, low, 0.075 * thin, look.glass);
        well.level = n.water_ft === null ? null : Math.max(low, well.y - n.water_ft * g.ft); if (well.level !== null) { well.water = tube(ground, x, z, well.level, low, 0.08 * thin, n.drop ? look.water : look.otherWater); if (n.drop) well.lost = tube(ground, x, z, well.level, well.level - 0.05, 0.088, look.taken); }
      }
      return well;
    }).filter(Boolean);
  }
  // The pumping well is drawn over the water, so it always reads.
  const bore = new THREE.Group(); scene.add(bore);
  const over = { depthTest: false, transparent: true }, hole = tube(bore, 0.02, 0.02, 0, -1, 0.17, 0xffffff, over), casing = tube(bore, 0.02, 0.02, 0.5, -1, 0.17, look.ink, over), cap = tube(bore, 0.02, 0.02, 0.8, 0.35, 0.3, look.cap, over);
  const slots = Array.from({ length: 16 }, () => tube(bore, 0.02, 0.02, 0, -0.1, 0.175, look.open, over)); [hole, casing, cap].forEach((m) => { m.renderOrder = 6; }); slots.forEach((m) => { m.renderOrder = 7; });

  // ---- the water --------------------------------------------------------------------------------------------------
  const RN = 44, AN = 24, FN = 60, SHEET = (AN + 1) * RN, SPOTS = SHEET + 2 * (FN + 1);
  const reach = (a) => 10 / Math.max(Math.cos(a / AN * Math.PI / 2), Math.sin(a / AN * Math.PI / 2)), radius = (i, a) => 0.07 * (reach(a) / 0.07) ** (i / (RN - 1));
  const spots = [];                                        // where the water height is worked out: the sheet, then the two far sides
  for (let a = 0; a <= AN; a++) for (let i = 0; i < RN; i++) { const r = radius(i, a), t = a / AN * Math.PI / 2; spots.push([Math.cos(t) * r, Math.sin(t) * r]); }
  for (let i = 0; i <= FN; i++) spots.push([-10 * i / FN, 10]); for (let i = 0; i <= FN; i++) spots.push([10, -10 * i / FN]);
  const now = { drop: new Float32Array(SPOTS), low: new Float32Array(RN), high: new Float32Array(RN), ghost: new Float32Array(2 * RN), still: 0, ghostStill: 0, depth: 100, from: 50 }; let goal = null, shown = { range: false, ghost: false }, pull = 100;
  const plain = (d) => (g ? d * pull : 0);
  /** Height of the water for a drop in feet. Near the floor of the cut the cone is eased so it stays inside the drawing. */
  function waterY(drop, still = now.still) { const room = Math.max(1, g.floorFt * 0.97 - still), soft = room * 0.72, d = plain(drop); return -(still + (d <= soft ? d : soft + (room - soft) * (1 - Math.exp(-(d - soft) / (room - soft))))) * g.ft; }

  const sheetPos = new Float32Array(SHEET * 3), sheetCol = new Float32Array(SHEET * 4), sheetIx = [];
  for (let a = 0; a < AN; a++) for (let i = 0; i < RN - 1; i++) { const k = a * RN + i; sheetIx.push(k, k + RN, k + 1, k + 1, k + RN, k + RN + 1); }
  const sheetGeo = new THREE.BufferGeometry(); sheetGeo.setAttribute("position", new THREE.BufferAttribute(sheetPos, 3)); sheetGeo.setAttribute("color", new THREE.BufferAttribute(sheetCol, 4)); sheetGeo.setIndex(sheetIx);
  const sheet = new THREE.Mesh(sheetGeo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, side: THREE.DoubleSide, depthWrite: false })); sheet.renderOrder = 3; sheet.frustumCulled = false; scene.add(sheet);
  sheetGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 40);          // for pointing at it: the shape moves, so it is given one that always holds it
  const wire = (n, opacity) => { const s = new THREE.BufferGeometry(); s.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3)); const l = new THREE.Line(s, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity })); l.renderOrder = 4; l.frustumCulled = false; scene.add(l); return l; };
  const spokes = [3, 6, 9, 12, 15, 18, 21].map((a) => Object.assign(wire(RN, 0.3), { a })), contours = Array.from({ length: 26 }, () => wire(AN + 1, 0.62));
  const [pale, mid, dark] = look.sheet.map((c) => new THREE.Color(c)), tint = new THREE.Color();

  /** A flat band on a cut side between two moving heights: the water line, the range, the water already gone. */
  function band(at, n, off, color, opacity = 1, dash = 0) {
    const pos = new Float32Array((n + 1) * 6), ix = [], s = new THREE.BufferGeometry();
    for (let i = 0; i < n; i++) if (!dash || i % (dash + 1) !== dash) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    s.setAttribute("position", new THREE.BufferAttribute(pos, 3)); s.setIndex(ix); const m = new THREE.Mesh(s, paint(color, { transparent: opacity < 1, opacity, side: THREE.DoubleSide, depthWrite: false })); m.frustumCulled = false; m.renderOrder = 2; scene.add(m);
    return (hi, lo) => { m.visible = !!hi; if (!hi) return; for (let i = 0; i <= n; i++) { const [x, z] = at(i); pos.set([x + off[0], hi(i), z + off[1], x + off[0], lo(i), z + off[1]], i * 6); } s.attributes.position.needsUpdate = true; };
  }
  const W = 0.05, onA = (i) => spots[i], onB = (i) => spots[AN * RN + i], onC = (i) => spots[SHEET + i], onD = (i) => spots[SHEET + FN + 1 + i];
  const sides = [[onA, RN - 1, [0, 0.02], 0], [onB, RN - 1, [0.02, 0], AN * RN], [onC, FN, [0, 0.02], SHEET], [onD, FN, [0.02, 0], SHEET + FN + 1]].map(([at, n, off, first], k) => ({ at, first,
    lost: band(at, n, off, look.gone, look.goneShare), high: k < 2 && band(at, n, off, look.range, 1, 2), low: k < 2 && band(at, n, off, look.range, 1, 2), ghost: k < 2 && band(at, n, [off[0] * 1.6, off[1] * 1.6], look.pinned), before: band(at, n, off, look === LOOKS.print ? look.ink : look.river, 1, 2), line: band(at, n, [off[0] * 1.5, off[1] * 1.5], look.line) }));

  /** With a river, walls or a second well the drop differs by direction, so it is worked out at every point of the sheet with the middle values, or with `aquifer` when the screen leads with another run (js/site/lead.js). */
  function fieldFor(result, aquifer = null) {
    g.field = null; g.fieldKey = fieldKey(result, aquifer); const lines = result.method.boundaries, others = result.scenario.others; if (result.still || (!lines.length && !others.length)) return;
    // draw_lines puts the river at the middle state of its bed; without them the river counts at its mapped distance.
    const boundaries = result.method.draw_lines ?? lines.map((l) => ({ kind: l.kind, x: l.distance_ft * Math.sin(rad(l.toward_deg)), y: l.distance_ft * Math.cos(rad(l.toward_deg)), bearing_deg: l.runs_deg }));
    const receptors = spots.map(([x, z]) => { const p = placeOf(x, z); return { x: (p.lon - g.point.lon) * g.kx * 5280, y: (p.lat - g.point.lat) * 69 * 5280 }; });
    g.aquifer = aquifer ?? { T: result.values.T.p50, S: result.values.S.p50, leakance: result.values.leakance?.p50 ?? 0 };
    try { g.field = makeField({ wells: [{ x: 0, y: 0, gpm: result.scenario.rate_gpd / 1440 }, ...others.map((o) => ({ x: (o.lon - g.point.lon) * g.kx * 5280, y: (o.lat - g.point.lat) * 69 * 5280, gpm: o.rate_gpd / 1440 }))].map((w) => ({ ...w, startDay: 0, stopDay: result.scenario.days })), receptors, boundaries, reachFt: reachNeeded([g.aquifer], 2 * result.scenario.days) }); } catch (error) { console.warn("The drawing uses one direction only:", error.message); }
    }
  const fieldKey = (r, aquifer) => JSON.stringify([r.method.draw_lines ?? r.method.boundaries, aquifer ?? [r.values.T.p50, r.values.S.p50], r.scenario.days, r.scenario.rate_gpd, r.scenario.others]);

  /** How many feet of rock one foot of drop is drawn as. Kept steady while a slider moves, so the cone grows and shrinks. */
  function fitPull(result, curve) {
    const line = whole ? curve : result.profile, near = readCurve(line.mi, line.p50, g.half * 0.1), room = Math.max(5, g.floorFt * 0.97 - result.well.static_ft), key = g.unit + g.half + Math.round(g.deep), share = near * pull / room;
    if (g.pullKey === key && share > 0.2 && share < 1.6) return;
    g.pullKey = key; const want = 0.8 * room / Math.max(near, 1e-6); pull = [...NICE].reverse().find((v) => v <= want) ?? 1;
  }

  /**
   * Sets where the water should go. curve = { mi, p50 } on this day; range = also draw low and high; ghost = a pinned result: { well, at(bearing, miles) }, its drop on both sides of the cut.
   * aquifer = the values the cone is worked out with where it differs by direction. dropOf(neighbor) = the drop to draw in a
   * neighbor well, in feet: the screen gives the same number it prints for that well. Without it the cone is read at the well.
   */
  let dropOf = null;
  function water(result, { curve, day, range, ghost = null, jump = false, aquifer = null, neighborDrop = null }) {
    dropOf = neighborDrop;
    if (g.fieldKey !== fieldKey(result, aquifer)) fieldFor(result, aquifer);
    fitPull(result, curve);
    const next = { drop: new Float32Array(SPOTS), low: new Float32Array(RN), high: new Float32Array(RN), ghost: new Float32Array(2 * RN), still: result.well.static_ft, ghostStill: ghost?.well.static_ft ?? 0, depth: Math.min(result.scenario.depth_ft, g.deep * 0.985), from: Math.min(result.well.open_from_ft, result.scenario.depth_ft, g.deep * 0.98) };
    if (g.field) { const list = day > 0 ? fieldDrops(g.field, g.aquifer, day) : new Float64Array(SPOTS), cap = result.well.most_it_can_fall_ft; g.away = !result.method.boundaries.length ? null : g.field.sides.map((s) => (s === "same" ? 0 : s === "across_river" ? 2 : 1)); for (let i = 0; i < SPOTS; i++) next.drop[i] = Math.min(cap, Math.max(0, list[i])); }
    else { g.away = null; spots.forEach(([x, z], i) => { next.drop[i] = readCurve(curve.mi, curve.p50, Math.hypot(x, z) / g.mi); }); }
    const { mi, p10, p90 } = whole ? curve : result.profile;
    for (let i = 0; i < RN; i++) { const r = spots[i][0] / g.mi; next.low[i] = readCurve(mi, p10, r); next.high[i] = readCurve(mi, p90, r); if (ghost) for (const k of [0, 1]) next.ghost[k * RN + i] = ghost.at(g.facing + 90 * k, r); }
    shown = { range: range && !g.field, ghost: !!ghost }; goal = next;
    if (jump || still) settle(); ask();
  }
  function settle() { for (const k of ["drop", "low", "high", "ghost"]) now[k].set(goal[k]); Object.assign(now, { still: goal.still, ghostStill: goal.ghostStill, depth: goal.depth, from: goal.from }); goal = null; shape(); }

  /** Puts the water, glasses and bore at their present heights. */
  function shape() {
    for (let a = 0; a <= AN; a++) for (let i = 0; i < RN; i++) {
      const k = a * RN + i, [x, z] = spots[k], d = now.drop[k], t = clamp(d * pull / Math.max(1, g.floorFt - now.still) * 0.9, 0, 1), ang = a / AN * Math.PI / 2;
      const lean = clamp((now.drop[a * RN + Math.max(0, i - 2)] - now.drop[a * RN + Math.min(RN - 1, i + 2)]) * pull / g.floorFt * 5, 0, 1), lit = 1 + lean * 0.7 * (Math.sin(ang) - Math.cos(ang));
      t < 0.4 ? tint.lerpColors(pale, mid, t / 0.4) : tint.lerpColors(mid, dark, (t - 0.4) / 0.6);
      sheetPos.set([x, waterY(d), z], k * 3); sheetCol.set([Math.min(1, tint.r * lit + Math.max(0, lit - 1) * 0.22), Math.min(1, tint.g * lit + Math.max(0, lit - 1) * 0.16), Math.min(1, tint.b * lit), g.away?.[k] === 1 ? 0 : g.away?.[k] === 2 ? 0.42 : 0.74], k * 4);
    }
    sheetGeo.attributes.position.needsUpdate = sheetGeo.attributes.color.needsUpdate = true;
    spokes.forEach((l) => { const p = l.geometry.attributes.position.array; for (let i = 0; i < RN; i++) { const k = (l.a * RN + i) * 3; p.set([sheetPos[k], sheetPos[k + 1] + 0.008, sheetPos[k + 2]], i * 3); } l.geometry.attributes.position.needsUpdate = true; l.visible = !g.away; });
    // Contour lines: one per foot of drop, or per bigger or smaller even step where feet would crowd or not show.
    const most = now.drop[Math.round(RN * 0.3)], step = NICE_STEPS.find((s) => most / s <= contours.length) ?? 100; g.step = step;
    contours.forEach((l, n) => {
      const want = (n + 1) * step, p = l.geometry.attributes.position.array; let ok = !g.field && want < most;
      for (let a = 0; a <= AN && ok; a++) { let i = 0; while (i < RN - 1 && now.drop[a * RN + i + 1] > want) i++; if (i >= RN - 1) { ok = false; break; } const u = a * RN + i, f = clamp((now.drop[u] - want) / (now.drop[u] - now.drop[u + 1] || 1), 0, 1); p.set([lerp(spots[u][0], spots[u + 1][0], f), waterY(want) + 0.01, lerp(spots[u][1], spots[u + 1][1], f)], a * 3); }
      l.visible = ok; l.userData.ok = ok; l.geometry.attributes.position.needsUpdate = true;
    });
    const stillY = -now.still * g.ft;
    sides.forEach((s, k) => {
      const cover = (i, y) => Math.min(y, land(...s.at(i)) - 0.03), y = (i) => cover(i, g.away?.[s.first + i] ? stillY : waterY(now.drop[s.first + i])), before = (i) => cover(i, stillY);
      s.lost(before, y); s.line((i) => y(i) + W, (i) => y(i) - W); s.before((i) => before(i) + W * 0.45, (i) => before(i) - W * 0.45);
      if (k < 2) { for (const id of ["low", "high"]) shown.range ? s[id]((i) => waterY(now[id][i]) + W * 0.6, (i) => waterY(now[id][i]) - W * 0.6) : s[id](null); shown.ghost ? s.ghost((i) => waterY(now.ghost[k * RN + i], now.ghostStill) + W * 0.7, (i) => waterY(now.ghost[k * RN + i], now.ghostStill) - W * 0.7) : s.ghost(null); }
    });
    // Water in each neighbor is drawn at its true depth, with the part it loses in gold, so no well looks dry that is not.
    for (const w of g.wells) if (w.lost) { const d = dropOf ? dropOf(w.n) : dropNear(w.x, w.z), lost = d < 0.05 ? 0 : Math.min(w.level - w.low, Math.max(whole ? LEAST.screen : LEAST.print, d * g.ft)); w.lost.visible = lost > 0; if (lost) stretch(w.lost, w.level, w.level - lost); stretch(w.water, w.level - lost, w.low); w.lost.material.color.set(w.over ? look.over : look.taken); w.drawn = d; }
    stretch(casing, 0.5, -now.from * g.ft); stretch(hole, -now.from * g.ft, -now.depth * g.ft); casing.visible = now.from > 0.5;
    const n = clamp(Math.round((now.depth - now.from) * g.ft / 0.32), 2, slots.length); slots.forEach((s, i) => { s.visible = i < n; if (i < n) stretch(s, -lerp(now.from, now.depth, (i + 0.35) / n) * g.ft, -lerp(now.from, now.depth, (i + 0.8) / n) * g.ft); });
  }
  const NICE_STEPS = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50];
  const turnOf = (x, z) => clamp(Math.atan2(z, x) / (Math.PI / 2) * AN, 0, AN), stepOf = (x, z, a) => clamp(Math.log(Math.max(Math.hypot(x, z), 0.07) / 0.07) / Math.log(reach(a) / 0.07) * (RN - 1), 0, RN - 1);          // where a spot is on the sheet: which spoke, and how far along it
  /** Drop at a spot in the cut, read from the sheet. */
  function dropNear(x, z) { const f = turnOf(x, z), a = Math.min(AN - 1, Math.floor(f)), read = (b) => { const i = stepOf(x, z, b), j = Math.min(RN - 2, Math.floor(i)); return lerp(now.drop[b * RN + j], now.drop[b * RN + j + 1], i - j); }; return lerp(read(a), read(a + 1), f - a); }
  /** True past a valley wall, where the sheet is not drawn. */
  const pastWall = (x, z) => { const a = Math.round(turnOf(x, z)); return g.away?.[a * RN + Math.round(stepOf(x, z, a))] === 1; };

  // ---- the camera ---------------------------------------------------------------------------------------------------
  const VIEWS = { cut: { az: 21.5, el: whole ? 15 : 10, lid: 0 }, above: { az: 0, el: 89.2, lid: 1 }, front: { az: 3, el: 3.5, lid: 0 } };
  let eye = { ...VIEWS.cut }, move = null, rect = { x: 0, y: 0, w: 100, h: 100 }, size = { w: 100, h: 100 }; const v = new THREE.Vector3();
  const MOST = 6;                                        // how many times closer than the whole block the reader can go
  let part = { k: 1, x: 0, y: 0 };                      // k = how many times closer; x, y = the corner of the part shown, in pixels of the whole picture
  function aim() {
    if (!g) return;
    const az = rad(eye.az), el = rad(eye.el), high = Math.max(0.3, g.hi), target = new THREE.Vector3(0, (g.base + high) / 2, 0), corners = [];
    for (const x of [-10, 10]) for (const z of [-10, 10]) for (const y of [land(x, z), g.base]) corners.push([x, y, z]); corners.push([0, 0.9, 0], [0, land(0, -10), -10], [-10, land(-10, 0), 0]);
    camera.aspect = size.w / size.h; camera.clearViewOffset(); let far = 90, box;
    for (let k = 0; k < 6; k++) {
      camera.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(far).add(target);
      camera.up.set(0, 1, 0); if (eye.el > 80) camera.up.set(-Math.sin(az), 0, -Math.cos(az)); camera.lookAt(target); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
      box = [1e9, 1e9, -1e9, -1e9]; for (const c of corners) { v.set(...c).project(camera); const X = (v.x + 1) / 2 * size.w, Y = (1 - v.y) / 2 * size.h; box = [Math.min(box[0], X), Math.min(box[1], Y), Math.max(box[2], X), Math.max(box[3], Y)]; }
      far *= Math.max((box[2] - box[0]) / rect.w, (box[3] - box[1]) / rect.h);
    }
    camera.setViewOffset(size.w, size.h, (box[0] + box[2]) / 2 - (rect.x + rect.w / 2) + part.x, (box[1] + box[3]) / 2 - (rect.y + rect.h / 2) + part.y, size.w / part.k, size.h / part.k); camera.updateMatrixWorld();
    const open = eye.lid < 0.98, solid = eye.lid < 0.5; g.lid.visible = eye.lid > 0.01; g.lid.material.opacity = eye.lid; sheet.visible = open; spokes.forEach((l) => { l.visible = open && !g.away; }); contours.forEach((l) => { l.visible = open && !!l.userData.ok; });
    g.outlines.forEach((m) => { m.visible = solid; }); hole.visible = solid; const seen = !solid ? 0 : whole && !api.cutSeen ? 0.45 : 1;          // from behind, the well is seen through the rock: fainter
    slots.forEach((m) => { m.material.opacity = seen; }); casing.material.opacity = seen; hole.material.opacity = seen;
  }
  const spot = (x, y, z) => { v.set(x, y, z).project(camera); return [(v.x + 1) / 2 * size.w, (1 - v.y) / 2 * size.h]; };

  let queued = false, lastDraw = 0;
  function draw(t) {
    // A frame asked for just before the view closed still comes: by then the shapes and the graphics context are gone. While a lost context is away there is nothing to draw on; a new frame is asked for when it is back.
    queued = false; if (ended || !g || renderer.getContext().isContextLost()) return; let again = false;
    if (goal) {
      const k = 1 - Math.exp(-Math.min(600, Math.max(16, t - lastDraw)) / 85);      // eased by the clock, so a slow machine is not a slow animation
      for (const key of ["drop", "low", "high", "ghost"]) for (let i = 0; i < now[key].length; i++) now[key][i] = lerp(now[key][i], goal[key][i], k); for (const key of ["still", "ghostStill", "depth", "from"]) now[key] = lerp(now[key], goal[key], k);
      Math.abs(now.drop[8] - goal.drop[8]) * pull * g.ft < 0.01 && Math.abs(now.depth - goal.depth) * g.ft < 0.01 && Math.abs(now.still - goal.still) * g.ft < 0.01 ? settle() : (shape(), again = true);
    }
    if (move) { const p = still ? 1 : clamp((t - move.t0) / 900, 0, 1), e = 1 - (1 - p) ** 4; for (const key of ["az", "el", "lid"]) eye[key] = lerp(move.a[key], move.b[key], e); if (p >= 1) move = null; else again = true; aim(); }
    if (slow) sharpen(t - lastDraw < 400 || again);
    lastDraw = t; renderer.render(scene, camera); onDraw(api); if (again) ask();
  }
  /** Slow graphics only: rough while moving, sharp again a third of a second after the last move. */
  function sharpen(moving) {
    clearTimeout(rest); const want = moving ? ROUGH : sharp; if (renderer.getPixelRatio() !== want) renderer.setPixelRatio(want);
    if (moving) rest = setTimeout(() => { lastDraw = 0; ask(); }, 350);
  }
  function ask() { if (!queued) { queued = true; requestAnimationFrame((t) => { if (lastDraw && t - lastDraw > 1500) lastDraw = t - 16; draw(t); }); } }

  // ---- pointing at the block -------------------------------------------------------------------------------------------
  const ray = new THREE.Raycaster(), hit = new THREE.Vector3(), plane = new THREE.Plane();
  const cast = (px, py) => ray.setFromCamera(new THREE.Vector2(px / size.w * 2 - 1, 1 - py / size.h * 2), camera);
  /**
   * The spot the eye sees at a pixel: { on, mi, at, x, z }, on = "water" (the surface in the cut), "land" or "cut" (a side of
   * it). Null off the block, and on rock where no drop can be read. It is found on the shapes that are drawn, so the distance
   * is that of the very spot under the pointer, however deep the cone is and however the block is turned.
   */
  function under(px, py) {
    if (!g) return null; cast(px, py); const lid = eye.lid > 0.5, first = ray.intersectObjects([...g.land, ...g.cut, ...g.round, lid ? g.lid : sheet], false).find((h) => h.object !== sheet || !pastWall(h.point.x, h.point.z));
    if (!first || g.round.includes(first.object)) return null;
    const { x, y, z } = first.point, on = first.object === sheet ? "water" : g.cut.includes(first.object) ? "cut" : "land"; return on === "cut" && pastWall(x, z) ? null : { on, mi: Math.hypot(x, z) / g.mi, at: [x, y, z], x, z };
  }
  /** True when rock stands between the eye and a spot: walks from the spot toward the eye until it is clear of the block. */
  function hidden(x, y, z) {
    const to = v.copy(camera.position).sub(hit.set(x, y, z)).normalize(), [dx, dy, dz] = [to.x, to.y, to.z];
    for (let s = 0.2; s < 30; s += 0.2) {
      const X = x + dx * s, Y = y + dy * s, Z = z + dz * s; if (Math.abs(X) > 10 || Math.abs(Z) > 10 || Y > g.top) return false;
      if ((X < 0 || Z < 0) && Y < land(X, Z)) return true;
    }
    return false;
  }
  /** Where the pointer meets the level of the land at the well, for moving the well. */
  function landUnder(px, py) { cast(px, py); plane.set(new THREE.Vector3(0, 1, 0), 0); return ray.ray.intersectPlane(plane, hit) && Math.abs(hit.x) < 10 && Math.abs(hit.z) < 10 ? { x: hit.x, z: hit.z, ...placeOf(hit.x, hit.z) } : null; }

  const api = {
    build, water, spot, land: (x, z) => land(x, z), waterY, dropNear, under, hidden, landUnder, placeOf, blockOf, ask, canvas, onSheet: (mi, a) => { const x = mi * g.mi * Math.cos(a), z = mi * g.mi * Math.sin(a); return spot(x, waterY(dropNear(x, z)), z); },
    get g() { return g; }, get eye() { return eye; }, get now() { return now; }, get pull() { return pull; }, get shown() { return shown; }, get leastDrawn() { return whole ? LEAST.screen : LEAST.print; }, get size() { return size; },
    resize(w, h, r) { size = { w, h }; rect = r; renderer.setSize(w, h, false); aim(); ask(); },
    /** Turns the block to a view. now = at once, for a page that opens on it. */
    view(name, now = false) { const b = { ...VIEWS[name] }; if (name === "above") b.az = g.facing - 90; move = { a: { ...eye }, b, t0: performance.now() }; if (still || now) { eye = b; move = null; aim(); } ask(); },
    /** Turns the block by degrees: all the way round, and from almost level to almost straight down. */
    turnBy(az, el) { move = null; eye.az = ((eye.az + az) % 360 + 360) % 360; eye.el = clamp(eye.el + el, 3, 80); eye.lid = 0; aim(); ask(); },
    /** Goes `times` closer (under 1: back), keeping the spot at (px, py) where it is. Never further back than the whole block. */
    closer(times, px = size.w / 2, py = size.h / 2) {
      const k = clamp(part.k * times, 1, MOST), keep = (from, at, all) => clamp(from + at / part.k - at / k, 0, all - all / k);
      part = { k, x: keep(part.x, px, size.w), y: keep(part.y, py, size.h) }; aim(); ask(); return k;
    },
    /** Back to the first view: the whole block, seen into the cut. */
    reset() { part = { k: 1, x: 0, y: 0 }; eye.az = eye.az > 180 + VIEWS.cut.az ? eye.az - 360 : eye.az; api.view("cut"); },
    /** Which sides of the cut face the eye: a = the one along the cut's first side, b = the one along its second. */
    get sidesSeen() { const a = rad(eye.az); return { a: Math.cos(a) > 0.04, b: Math.sin(a) > 0.04 }; },
    /** True when the eye looks straight into the cut, so the pumping well in its corner can be seen. */
    get cutSeen() { const { a, b } = api.sidesSeen; return a && b; },
    get closeness() { return part.k; },
    light(id) { for (const w of g?.wells ?? []) if (w.glass) { const on = w.n.id === id; w.glass.material.color.set(on ? look.picked : look.glass); w.rim.material.color.set(on ? look.picked : look.ink); } ask(); },
    picture() { draw(performance.now()); return canvas.toDataURL("image/png"); },
    /** Stops for good, and gives back the graphics memory and the browser's graphics context. */
    end() { queued = ended = true; move = goal = null; clearTimeout(rest); clearTimeout(lost); clear(scene); renderer.dispose(); renderer.forceContextLoss?.(); canvas.width = canvas.height = 0; canvas.remove(); }
  };
  return api;
}
