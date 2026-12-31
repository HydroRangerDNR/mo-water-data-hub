// Draws on top of the map: colored drop zones, distance rings, the state line, river and valley walls, and every well.
import { WELLS, wellFill, EDGES } from "../lib/symbols.js";
import { RAD } from "./sheet-math.js";

const INK = "#1D1A15", GOLD = [250, 178, 0], TAU = Math.PI * 2;
const shapes = Object.fromEntries(Object.entries(WELLS).map(([k, w]) => [k, new Path2D(w.path)]));

/** Which row of the key a well belongs to. Homes are split at 400 feet, as on the director's own map. */
export function keyOf(n) {
  if (n.kind === "domestic") return n.depth_ft > 400 ? "home_deep" : "home_shallow";
  return ["public_supply", "high_yield", "observation"].includes(n.kind) ? n.kind : "other";
}
export const markSize = (n, many) => ({ home_deep: 0.8, home_shallow: 0.5, other: 0.75 })[keyOf(n)] ?? (many ? 0.82 : 1);

/** True when the filters let this well show. */
export const shows = (n, off) => !off.has(keyOf(n)) && !(off.has("other_rock") && !n.drop);

/** Gold steps: the deeper the drop, the stronger the gold. The canvas multiplies over the map, so names stay readable. */
export const stepColor = (i, n) => { const a = [0.15, 0.32, 0.52, 0.78][Math.min(3, i + 4 - n)]; return `rgb(${GOLD.map((v) => Math.round(255 + (v - 255) * a)).join(",")})`; };

/** The outline of one drop zone, in pixels. */
function zonePath(g, field, ft) {
  const p = new Path2D(); if (field.round) { const r = field.reach(0, ft) * g.S; if (r > 0.5) p.arc(g.cx, g.cy, r, 0, TAU); return p; }
  for (let a = 0; a < 360; a += 3) { const r = field.reach(a, ft) * g.S, z = (a - g.b + 90) * RAD; p.lineTo(g.cx + r * Math.sin(z), g.cy - r * Math.cos(z)); }
  p.closePath(); return p;
}
export function paintZones(c, g, field, steps, off) {
  c.clearRect(0, 0, g.W, g.planH); if (!field || off.has("zones")) return;
  c.save(); c.beginPath(); c.rect(g.xA, 0, g.xB - g.xA, g.planH); c.clip();
  if (field.cells) return paintCells(c, g, field, steps);
  steps.forEach((ft, i) => { const p = zonePath(g, field, ft); c.fillStyle = stepColor(i, steps.length); c.fill(p); c.strokeStyle = "#8A5E00"; c.lineWidth = 1.25; c.stroke(p); });
  c.restore();
}
/** Two pumping wells: the drop has no simple outline, so it is colored cell by cell. */
function paintCells(c, g, field, steps) {
  const key = `${g.half}|${steps}`; if (field.picture?.key !== key) field.picture = { key, img: cellPicture(field.cells(g.half * 1.03), steps) };
  c.translate(g.cx, g.cy); c.rotate((90 - g.b) * RAD); c.imageSmoothingEnabled = true; const w = 2 * g.half * 1.03 * g.S; c.drawImage(field.picture.img, -w / 2, -w / 2, w, w); c.restore();
}
/** The colored picture of those cells, made once per answer and then only turned. */
function cellPicture({ n, drops }, steps) {
  const img = document.createElement("canvas"), k = 8, m = n * k; img.width = img.height = m; const x = img.getContext("2d"), d = x.createImageData(m, m);
  const colors = steps.map((_, i) => stepColor(i, steps.length).match(/\d+/g).map(Number));
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
    const u = Math.min(n - 1.001, Math.max(0, (i + 0.5) / k - 0.5)), v = Math.min(n - 1.001, Math.max(0, (j + 0.5) / k - 0.5)), a = Math.floor(u), b = Math.floor(v), s = u - a, t = v - b;
    const f = (drops[b * n + a] * (1 - s) + drops[b * n + a + 1] * s) * (1 - t) + (drops[(b + 1) * n + a] * (1 - s) + drops[(b + 1) * n + a + 1] * s) * t; let q = -1; steps.forEach((ft, z) => { if (f >= ft) q = z; });
    if (q >= 0) d.data.set([...colors[q], 255], (j * m + i) * 4);
  }
  x.putImageData(d, 0, 0); return img;
}

/** Everything else on the plan. */
export function paintPlan(c, g, { wells, off, limit, selected, hover, others, line, lines, closest }) {
  c.save(); c.beginPath(); c.rect(g.xA, 0, g.xB - g.xA, g.planH); c.clip(); c.lineJoin = "round";
  const spot = (e, n) => { const u = e * g.sn + n * g.cs, v = -e * g.cs + n * g.sn; return [g.cx + u * g.S, g.cy - v * g.S]; };
  // Strip of ground whose wells are drawn on the section.
  if (g.off * g.S < g.planH / 2) { c.beginPath(); for (const y of [g.cy - g.off * g.S, g.cy + g.off * g.S]) { c.moveTo(g.xA, y); c.lineTo(g.xB, y); } c.strokeStyle = "#FFFFFF"; c.lineWidth = 2; c.setLineDash([2, 6]); c.lineCap = "round"; c.stroke(); c.setLineDash([]); c.lineCap = "butt"; }
  // State line, on every kind of map.
  if (line) { c.beginPath(); for (const part of line) { part.forEach((p, i) => { const q = spot(p[0], p[1]); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); }); } c.strokeStyle = "rgba(255,255,255,.6)"; c.lineWidth = 4.6; c.stroke(); c.strokeStyle = INK; c.lineWidth = 2.6; c.stroke(); }
  // The river and the valley walls, as the method sees them: straight lines.
  if (!off.has("edges")) for (const l of lines) {
    const x = l.x / 5280, y = l.y / 5280, a = l.runs_deg * RAD, far = 24, [x1, y1] = spot(x - far * Math.sin(a), y - far * Math.cos(a)), [x2, y2] = spot(x + far * Math.sin(a), y + far * Math.cos(a));
    c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.strokeStyle = "rgba(255,255,255,.85)"; c.lineWidth = l.kind === "river" ? 9 : 6; c.stroke(); c.strokeStyle = EDGES[l.kind].color; c.lineWidth = l.kind === "river" ? 5 : 2.6; c.stroke();
    if (l.kind === "wall") { const len = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / len, uy = (y2 - y1) / len, o = Math.sign((spot(x * 1.01, y * 1.01)[0] - g.cx) * -uy + (spot(x * 1.01, y * 1.01)[1] - g.cy) * ux) || 1; c.beginPath();
      const near = Math.max(0, len / 2 - g.W), stop = Math.min(len, len / 2 + g.W); for (let s = near; s < stop; s += 11) { const px = x1 + ux * s, py = y1 + uy * s; c.moveTo(px, py); c.lineTo(px + (-uy * o - ux * 0.5) * 9, py + (ux * o - uy * 0.5) * 9); } c.lineWidth = 1.6; c.stroke(); }
  }
  // Distance rings.
  if (!off.has("rings")) for (const mi of g.rings) { c.beginPath(); c.arc(g.cx, g.cy, mi * g.S, 0, TAU); c.setLineDash([6, 5]); c.strokeStyle = "rgba(255,255,255,.65)"; c.lineWidth = 3.6; c.stroke(); c.strokeStyle = INK; c.lineWidth = 1.4; c.stroke(); c.setLineDash([]); }
  // Wells on the section drop straight down to it.
  c.lineWidth = 1; for (const n of wells) if (n.cut && n.drop) { c.beginPath(); c.moveTo(n.x, Math.max(0, n.y)); c.lineTo(n.x, g.planH); c.strokeStyle = n.id === selected ? "#8A5E00" : "rgba(31,27,51,.5)"; c.lineWidth = n.id === selected ? 2.2 : 1; c.stroke(); }
  // The cut line.
  c.beginPath(); c.moveTo(g.xA, g.cy); c.lineTo(g.xB, g.cy); c.strokeStyle = "#FFFFFF"; c.lineWidth = 5; c.stroke(); c.strokeStyle = INK; c.lineWidth = 2.2; c.stroke();
  // While the land turns, wells are plain dots, drawn in one go for each color. Their own marks come back when it stops.
  if (g.fast) { const sets = {}; for (const n of wells) { if (n.x < g.xA || n.x > g.xB || n.y < 0 || n.y > g.planH) continue; const f = wellFill({ drop: n.drop ? { p50: n.now } : null }, limit, n.id === selected); (sets[f] ??= []).push(n); }
    for (const [f, list] of Object.entries(sets)) { c.beginPath(); for (const n of list) { const r = n.drop ? 3.6 : 2.6; c.moveTo(n.x + r, n.y); c.arc(n.x, n.y, r, 0, TAU); } c.fillStyle = f; c.fill(); if (f === "#FFFFFF") { c.strokeStyle = INK; c.lineWidth = 1; c.stroke(); } } }
  // Wells: other aquifers first and small, then the pumped one, then the picked one.
  else { const many = wells.length > 250; for (const pass of [0, 1, 2]) for (const n of wells) {
    const picked = n.id === selected || n.id === hover, group = picked ? 2 : n.drop ? 1 : 0; if (group !== pass || n.x < g.xA - 8 || n.x > g.xB + 8 || n.y < -8 || n.y > g.planH + 8) continue;
    const k = markSize(n, many) * (picked ? 1.35 : 1); c.save(); c.translate(n.x, n.y); c.scale(k, k); const p = shapes[n.kind] ?? shapes.other;
    if (picked) { c.lineWidth = 6 / k; c.strokeStyle = "#FFFFFF"; c.stroke(p); }
    c.fillStyle = wellFill({ drop: n.drop ? { p50: n.now } : null }, limit, n.id === selected); c.fill(p); c.strokeStyle = n.drop && !picked ? "#FFFFFF" : INK; c.lineWidth = (n.drop && !picked ? 1.1 : 1.2) / k; c.stroke(p); c.restore();
  } }
  // A ring around the well that loses the most.
  if (closest && closest.x > g.xA && closest.x < g.xB && closest.y > 0 && closest.y < g.planH) for (const [col, w] of [["#FFFFFF", 5], [INK, 2]]) { c.beginPath(); c.arc(closest.x, closest.y, 9.5, 0, TAU); c.strokeStyle = col; c.lineWidth = w; c.stroke(); }
  for (const [i, o] of others.entries()) star(c, o.x, o.y, 10, i);
  star(c, g.cx, g.cy, 14);
  c.restore();
}
/** The withdrawal point: a star, gold because it is the pump. */
export function star(c, x, y, r) {
  c.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5, q = i % 2 ? r * 0.45 : r; c.lineTo(x + q * Math.sin(a), y - q * Math.cos(a)); } c.closePath();
  c.lineJoin = "round"; c.strokeStyle = "#FFFFFF"; c.lineWidth = 6; c.stroke(); c.fillStyle = "#F2A900"; c.fill(); c.strokeStyle = INK; c.lineWidth = 2; c.stroke();
}
