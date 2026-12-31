// Draws the section under the plan: rock from the engine's own layers, the water, the wells and the pump.
import { ROCKS, UNIT_ORDER, rockPattern } from "../lib/rocks.js";
import { EDGES } from "../lib/symbols.js";

const INK = "#1D1A15", BLUE = "#1F5F8B", GOLD = "#C98A12", RED = "#A3271B", UNIT = 11, SHARP = 2;
const patterns = new Map();

/** Turns the shared rock symbols into small pictures the canvas can repeat. Done once. */
export async function readyRock() {
  await Promise.all(UNIT_ORDER.map((code) => new Promise((done) => {
    if (patterns.has(code)) return done(); const w = UNIT * 2.5 * SHARP, h = UNIT * 2 * SHARP, img = new Image(w, h);
    const inside = rockPattern(code, UNIT * SHARP).replace(/^<pattern[^>]*>|<\/pattern>$/g, "");
    img.onload = () => { const t = document.createElement("canvas"); t.width = Math.round(w); t.height = Math.round(h); t.getContext("2d").drawImage(img, 0, 0, t.width, t.height); patterns.set(code, t); done(); }; img.onerror = done;
    img.src = "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${inside}</svg>`);
  })));
}

/** The rock. Each layer is painted from its top down, and the next one covers what is below it. `land` comes from smoothCut. */
export function paintRock(c, g, land) {
  c.clearRect(0, 0, g.W, g.H); if (!land.known) return;
  const { names, tops } = land, n = land.u.length, xs = land.u.map((u) => g.cx + u * g.S), ground = tops.GROUND.map(g.y);
  c.save(); c.beginPath(); xs.forEach((x, i) => c.lineTo(x, ground[i])); c.lineTo(g.xB, g.H); c.lineTo(g.xA, g.H); c.closePath(); c.clip(); c.beginPath(); c.rect(g.xA, g.topY - 4, g.xB - g.xA, g.H); c.clip();
  names.forEach((name, k) => {
    const code = name === "DRF_LOW" ? "DRF" : name, t = tops[name].map(g.y), b = names[k + 1] ? tops[names[k + 1]].map(g.y) : t.map(() => g.H + 9);
    c.beginPath(); for (let i = 0; i < n; i++) c.lineTo(xs[i], t[i]); c.lineTo(g.xB, g.H + 9); c.lineTo(g.xA, g.H + 9); c.closePath();
    const p = patterns.get(code); if (p) { const f = c.createPattern(p, "repeat"); f.setTransform(new DOMMatrix([1 / SHARP, 0, 0, 1 / SHARP, g.cx, 0])); c.fillStyle = f; } else c.fillStyle = ROCKS[code].fill; c.fill();
    c.beginPath(); for (let i = 1; i < n; i++) if (b[i] - t[i] > 0.4 || b[i - 1] - t[i - 1] > 0.4) { c.moveTo(xs[i - 1], t[i - 1]); c.lineTo(xs[i], t[i]); } c.strokeStyle = INK; c.lineWidth = 1.15; c.stroke();
  });
  c.restore();
  c.save(); c.beginPath(); c.rect(g.xA - 2, g.topY - 6, g.xB - g.xA + 4, g.H); c.clip(); c.beginPath(); xs.forEach((x, i) => c.lineTo(x, ground[i])); c.strokeStyle = INK; c.lineWidth = 2.4; c.lineJoin = "round"; c.stroke(); c.restore();
  c.beginPath(); c.moveTo(g.xA, ground[0]); c.lineTo(g.xA, g.H); c.moveTo(g.xB, ground.at(-1)); c.lineTo(g.xB, g.H); c.lineWidth = 2; c.stroke();
}

let hatch = null;
/** Gold stripes for the likely range: water that could be gone. */
function stripes(c) { if (!hatch) { const t = document.createElement("canvas"); t.width = t.height = 12; const x = t.getContext("2d"); x.strokeStyle = GOLD; x.lineWidth = 4.4; x.beginPath(); for (const k of [-12, 0, 12]) { x.moveTo(k - 2, 14); x.lineTo(k + 14, -2); } x.stroke(); hatch = t; } const p = c.createPattern(hatch, "repeat"); p.setTransform(new DOMMatrix([0.5, 0, 0, 0.5, 0, 0])); return p; }

/** The water and the wells. `curve(side, miles, key)` gives the drop in feet, or null where the method stops. */
export function paintWater(c, g, { curve, showRange, wells, selected, hover, limit, well, scenario, marks }) {
  c.save(); c.beginPath(); c.rect(g.xA, g.topY - 40, g.xB - g.xA, g.H - g.topY + 40); c.clip(); c.lineJoin = "round";
  // Other-rock wells first: thin lines that stop where the well stops.
  c.strokeStyle = "rgba(31,27,51,.62)"; c.lineWidth = 1.2; c.beginPath(); for (const n of wells) if (n.cut && !n.drop && n.depth_ft) { const y = g.y(n.ground - n.depth_ft), top = g.y(n.land); if (y <= top) continue; c.moveTo(n.x, top); c.lineTo(n.x, y); c.moveTo(n.x - 3, y); c.lineTo(n.x + 3, y); } c.stroke();
  let line = null;
  if (well && g.rest !== null) {
    const steps = []; for (let i = 0; i <= 54; i++) steps.push(0.004 * (g.half / 0.004) ** (i / 54));
    // When the amount takes several wells, the curve dips between them; the cone is drawn as falling all the way in.
    const side = (s, key) => { const pts = [], drops = steps.map((mi) => curve(s, mi, key)); for (let i = drops.length - 2; i >= 0; i--) if (drops[i] !== null && drops[i + 1] !== null) drops[i] = Math.max(drops[i], drops[i + 1]); for (const [i, mi] of steps.entries()) { const v = drops[i]; if (v === null) break; const y0 = g.restAt(s * mi); pts.push([g.cx + s * mi * g.S, Math.min(Math.max(y0, g.floor), y0 + Math.min(v, g.cap) * g.EX * g.V), y0]); } return pts; };
    const both = (key) => [side(-1, key).reverse(), side(1, key)], area = ([l, r]) => { const a = [...l, ...r]; c.beginPath(); a.forEach((p) => c.lineTo(p[0], p[1])); [...a].reverse().forEach((p) => c.lineTo(p[0], p[2])); c.closePath(); };
    const best = both("p50"); if (best[0].length && best[1].length) {
      if (showRange) { const hi = both("p90"); area(hi); c.fillStyle = stripes(c); c.fill(); c.strokeStyle = GOLD; c.lineWidth = 1.6; c.beginPath(); [...hi[0], ...hi[1]].forEach((p) => c.lineTo(p[0], p[1])); c.stroke(); }
      area(best); c.fillStyle = GOLD; c.fill();
      if (showRange) { const lo = both("p10"); c.beginPath(); [...lo[0], ...lo[1]].forEach((p) => c.lineTo(p[0], p[1])); c.setLineDash([2, 4]); c.lineCap = "round"; c.strokeStyle = INK; c.lineWidth = 1.5; c.stroke(); c.setLineDash([]); c.lineCap = "butt"; }
      const flat = [...best[0], ...best[1]]; for (const [col, w, dash] of [["#FFFFFF", 4, []], [BLUE, 1.7, [9, 4]]]) { c.beginPath(); flat.forEach((p) => c.lineTo(p[0], p[2])); c.setLineDash(dash); c.strokeStyle = col; c.lineWidth = w; c.stroke(); } c.setLineDash([]);
      line = new Path2D(); [...best[0], ...best[1]].forEach((p) => line.lineTo(p[0], p[1]));
    }
  }
  // Rivers and walls where the cut crosses them: a river is a channel in the land, a wall is a line with rock behind it.
  for (const m of marks) {
    const y = g.y(m.ground); if (m.kind === "river") { c.beginPath(); c.ellipse(m.x, y, 15, 13, 0, 0, Math.PI); c.closePath(); c.fillStyle = BLUE; c.fill(); c.strokeStyle = "#FFFFFF"; c.lineWidth = 2; c.stroke(); c.beginPath(); c.moveTo(m.x, y - 16); c.lineTo(m.x, y); c.strokeStyle = BLUE; c.lineWidth = 1.6; c.stroke(); continue; }
    c.beginPath(); c.moveTo(m.x, y - 6); c.lineTo(m.x, g.H); c.strokeStyle = "#FFFFFF"; c.lineWidth = 6; c.stroke(); c.strokeStyle = EDGES.wall.color; c.lineWidth = 2.6; c.stroke(); c.beginPath(); for (let q = y + 8; q < g.H; q += 11) { c.moveTo(m.x, q); c.lineTo(m.x + m.side * 9, q - 5); } c.lineWidth = 1.6; c.stroke();
  }
  // Gauges: each neighbor's own hole. Blue is water above its bottom, gold is the part this pumping takes.
  const wide = g.size === "l" ? 7 : 5; for (const n of wells) if (n.cut && n.drop && n.depth_ft && n.id !== selected && n.id !== hover) gauge(c, g, n, wide, limit, false);
  if (line) { c.strokeStyle = "#FFFFFF"; c.lineWidth = 5.4; c.stroke(line); c.strokeStyle = BLUE; c.lineWidth = 2.8; c.stroke(line); }
  for (const n of wells) if (n.cut && n.depth_ft && (n.id === selected || n.id === hover)) gauge(c, g, n, wide + 4, limit, n.id === selected);
  bore(c, g, well, scenario); c.restore();
}
/** The top of a gauge is the land on the cut line; its water and its bottom are at their own true height, so the bottom stands in the right rock. */
function gauge(c, g, n, w, limit, picked) {
  const top = g.y(n.land), end = g.y(n.ground - n.depth_ft), wet = n.water_ft !== null && n.water_ft < n.depth_ft ? Math.max(top, g.y(n.ground - n.water_ft)) : end, x = n.x; if (end <= top) return;
  c.fillStyle = "#FFFFFF"; c.fillRect(x - w / 2 - 1.4, top, w + 2.8, end - top + 1.4); c.strokeStyle = picked ? "#8A5E00" : INK; c.lineWidth = picked ? 2.4 : 1; c.strokeRect(x - w / 2 - 1, top, w + 2, end - top + 1);
  if (wet < end) { c.fillStyle = BLUE; c.fillRect(x - w / 2, wet, w, end - wet); if (n.now > 0.005) { c.fillStyle = n.now > limit ? RED : GOLD; c.fillRect(x - w / 2, wet, w, Math.min(end - wet, Math.max(2.4, n.now * g.V))); } }
}
/** The pumping well: gold cap, dark casing, then open rock with its water. */
function bore(c, g, well, scenario) {
  const w = g.size === "s" ? 11 : 15, x = g.cx, top = g.y(g.ground), end = g.y(g.ground - scenario.depth_ft), open = g.y(g.ground - Math.min(scenario.depth_ft, well?.open_from_ft ?? scenario.casing_ft ?? scenario.depth_ft));
  c.fillStyle = "#FFFFFF"; c.fillRect(x - w / 2, top - 10, w, end - top + 10);
  if (well && g.rest !== null) { const fall = Math.min(g.insideFt ?? 0, scenario.depth_ft - g.rest), a = Math.min(end, g.yRest), b = Math.min(end, g.yRest + fall * g.V); c.fillStyle = BLUE; c.fillRect(x - w / 2, b, w, end - b); c.fillStyle = GOLD; c.fillRect(x - w / 2, a, w, b - a); }
  c.strokeStyle = INK; c.lineWidth = 1.2; c.strokeRect(x - w / 2, top - 10, w, end - top + 10); c.lineWidth = 5; c.beginPath(); c.moveTo(x - w / 2, top - 10); c.lineTo(x - w / 2, open); c.moveTo(x + w / 2, top - 10); c.lineTo(x + w / 2, open); c.stroke();
  c.lineWidth = 1.7; c.beginPath(); for (let y = open + 5; y < end - 12; y += 8) { c.moveTo(x - w / 2 - 3, y); c.lineTo(x - w / 2 + 3, y); c.moveTo(x + w / 2 - 3, y); c.lineTo(x + w / 2 + 3, y); } c.stroke();
  c.fillStyle = GOLD; c.strokeStyle = INK; c.lineWidth = 1.8; c.beginPath(); c.rect(x - w / 2 - 5, top - 19, w + 10, 10); c.fill(); c.stroke();
}
