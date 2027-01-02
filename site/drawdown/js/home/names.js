// Writes the name of each class on the map where that class is widest, and a few towns for bearings.
// Names are SVG text over the block (js/home/frame.js puts them in place), so they stay sharp and are read like other words.
import { safe } from "../lib/format.js";

export const TOWNS = [["Kansas City", 39.1, -94.58], ["St. Louis", 38.6357, -90.2446], ["Springfield", 37.1953, -93.2924], ["Columbia", 38.9473, -92.3264], ["Joplin", 37.0752, -94.5013], ["Cape Girardeau", 37.3094, -89.5584], ["St. Joseph", 39.7595, -94.8211], ["Rolla", 37.9464, -91.7611], ["Kirksville", 40.1982, -92.5746], ["Hannibal", 39.7086, -91.3995], ["West Plains", 36.7374, -91.868], ["Jefferson City", 38.5675, -92.1753]];
/** The four largest towns, which stay on a narrow screen. */
const MAIN = new Set(["Kansas City", "St. Louis", "Springfield", "Columbia"]);
const STEP = 2;                      // every second cell is enough to place a name
const pen = document.createElement("canvas").getContext("2d");
export const FONT = '"Commissioner", "Commissioner Fallback", Arial, sans-serif';
/** Type sizes on screen, in CSS pixels: big names for the three widest classes, the rest smaller, never under 11. */
const SIZE = { big: 15, name: 13, small: 12, town: 12.5 };

/** For each class, the point (or `twice`: the two far-apart points) farthest from its own edges, counting width as cheaper than height because words are wide. */
export function widest(cells, grid, classes, twice = false) {
  const R = Math.floor(grid.rows / STEP), C = Math.floor(grid.cols / STEP), d = new Float32Array(R * C), id = new Uint8Array(R * C), side = 0.42, up = 1.25, slant = 1.35;
  for (let r = 0, i = 0; r < R; r++) for (let c = 0; c < C; c++, i++) id[i] = cells[r * STEP * grid.cols + c * STEP];
  const near = (i, j, cost) => { const v = id[j] === id[i] ? d[j] + cost : cost * 0.5; if (v < d[i]) d[i] = v; };
  for (let r = 0, i = 0; r < R; r++) for (let c = 0; c < C; c++, i++) { if (id[i] === 255) continue; d[i] = 1e6; if (!c || !r || c === C - 1) { d[i] = 0.2; continue; } near(i, i - 1, side); near(i, i - C, up); near(i, i - C - 1, slant); near(i, i - C + 1, slant); }
  const best = Array.from({ length: classes }, () => null);
  for (let i = R * C - 1; i >= 0; i--) {
    if (id[i] === 255) continue; const c = i % C, r = (i / C) | 0;
    if (c && c < C - 1 && r < R - 1) { near(i, i + 1, side); near(i, i + C, up); near(i, i + C + 1, slant); near(i, i + C - 1, slant); } else d[i] = Math.min(d[i], 0.2);
    const u = id[i]; if (u < classes && (!best[u] || d[i] > best[u].room)) best[u] = { room: d[i], cell: r * STEP * grid.cols + c * STEP };
  }
  if (twice) for (let u = 0; u < classes; u++) { const a = best[u]; if (!a) continue; let b = null; for (let i = 0; i < R * C; i++) if (id[i] === u && d[i] > 5 && (!b || d[i] > b.room) && Math.hypot((a.cell % grid.cols) / STEP - i % C, Math.floor(a.cell / grid.cols) / STEP - ((i / C) | 0)) > 62) b = { room: d[i], cell: ((i / C) | 0) * STEP * grid.cols + (i % C) * STEP, second: true }; best.push(b); }
  return best;                       // room: about half the free height, in two-cell steps
}

/** Splits a name into one or two even lines. */
function lines(text, most) {
  if (pen.measureText(text).width <= most || !text.includes(" ")) return [text];
  const words = text.split(" "); let best = null;
  for (let k = 1; k < words.length; k++) { const a = words.slice(0, k).join(" "), b = words.slice(k).join(" "), w = Math.max(pen.measureText(a).width, pen.measureText(b).width); if (!best || w < best.w) best = { w, two: [a, b] }; }
  return best.two;
}

/** Decides which names fit. Returns boxes in canvas pixels on the land surface; the frame shifts them down with the cut. */
export function placeNames(spots, styles, solid, grid, { small = false, avoid = [] } = {}) {
  const span = solid.plan.at(38, -90)[0] - solid.plan.at(38, -91)[0], cellPx = solid.box.w * span / grid.per * STEP, out = [];
  const ranked = spots.map((s, i) => ({ ...s, i })).filter((s) => s.room).sort((a, b) => b.room - a.room);
  ranked.forEach((s, rank) => {
    const free = s.room * cellPx, style = styles[s.i % styles.length]; if (!style || free < (small ? 7 : 9)) return;
    const size = small ? SIZE.small : rank < 3 && free > 22 ? SIZE.big : SIZE.name, weight = size === SIZE.big ? 720 : 650; pen.font = `${weight} ${size}px ${FONT}`;
    const text = lines(style.label, Math.max(small ? 84 : 120, free * 5)), w = Math.max(...text.map((t) => pen.measureText(t).width)), h = text.length * size * 1.15, p = grid.center(s.cell), [x, y] = solid.pointOf(p.lat, p.lon);
    if (w > free * 7.5 + 16) return;
    const b = solid.box, fit = (xx) => Math.max(b.x + w / 2 + 6, Math.min(b.x + b.w - w / 2 - 6, xx));
    // A name that would cover a town moves a little, as long as it stays well inside its own class. Room across is about three
    // times the room up and down, because the free distance is measured with width counted as cheaper than height.
    const clash = (xx, yy) => out.some((o) => Math.abs(o.x - xx) < (o.w + w) / 2 + 6 && Math.abs(o.y - yy) < (o.h + h) / 2 + 3);
    const covers = (xx, yy) => avoid.some((t) => xx - w / 2 - 3 < t[2] && xx + w / 2 + 3 > t[0] && yy - h / 2 - 2 < t[3] && yy + h / 2 + 2 > t[1]);
    const up = Math.max(0, free - h / 2 - 4), across = Math.max(0, free * 3 - w / 2 - 6), tries = [];
    for (const dy of [0, 12, -12, 24, -24, 36, -36]) for (const dx of [0, 16, -16, 32, -32, 48, -48]) if (Math.abs(dy) <= up && Math.abs(dx) <= across) tries.push([dx, dy]);
    tries.sort((p, q) => Math.hypot(...p) - Math.hypot(...q));
    const at = tries.find(([dx, dy]) => !clash(fit(x + dx), y + dy) && !covers(fit(x + dx), y + dy)) ?? (clash(fit(x), y) ? null : [0, 0]); if (!at) return;
    out.push({ i: s.i, x: fit(x + at[0]), y: y + at[1], w, h, size, weight, text, ink: style.ink && style.ink !== "#FFFFFF" ? style.ink : "#1D1A15" });
  });
  return out;
}

/** The names as SVG text, each line centered on its box. Stand pixels, before the cut shifts them. */
export function svgNames(names) {
  return names.map((n) => `<text class="ul${n.size >= SIZE.big ? " big" : ""}" x="${n.x.toFixed(1)}" text-anchor="middle" style="font-size:${n.size}px;font-weight:${n.weight}">`
    + n.text.map((t, k) => `<tspan x="${n.x.toFixed(1)}" y="${(n.y + (k - (n.text.length - 1) / 2) * n.size * 1.15 + n.size * 0.36).toFixed(1)}">${safe(t)}</tspan>`).join("") + "</text>").join("");
}

const GLIDE = 0.5, FADE = 0.2, FAR = 90;          // share of the way a name goes each frame, how fast it fades in, and the step in pixels too long to glide
/**
 * Names glide to their new places as the cut moves, and fade in where they are new. Every name already has its place at the
 * end (x, y); dx, dy and alpha say how far from it, and how faint, it is drawn until then.
 *   start(names, before, still)   sets the names off from where the same names are drawn now; still = true puts them in place at once
 *   step(names)            one frame of the way; true while any is still under way
 */
export const glide = {
  start(names, before, still) {
    const was = new Map(before.map((n) => [n.i, n]));
    if (still) { for (const n of names) Object.assign(n, { dx: 0, dy: 0, alpha: 1 }); return; }
    for (const n of names) { const old = was.get(n.i), dx = old ? old.x + old.dx - n.x : Infinity, dy = old ? old.y + old.dy - n.y : Infinity, near = Math.hypot(dx, dy) <= FAR; Object.assign(n, near ? { dx, dy, alpha: old.alpha } : { dx: 0, dy: 0, alpha: 0.35 - FADE }); }
  },
  step(names) {
    let moving = false;
    for (const n of names) { if (Math.hypot(n.dx, n.dy) > 0.6) { n.dx *= 1 - GLIDE; n.dy *= 1 - GLIDE; moving = true; } else n.dx = n.dy = 0; n.alpha = Math.min(1, n.alpha + FADE); if (n.alpha < 1) moving = true; }
    return moving;
  }
};

/**
 * Where a town's dot and name go. The name stands right of the dot, or left of it near the east edge and on the Mississippi;
 * `turn` 1 takes the other side, 2 and 3 put the name centered above or below the dot.
 */
function townSpot([name, lat, lon], solid, turn = 0) {
  pen.font = `500 ${SIZE.town}px ${FONT}`;
  const box = solid.box, [x, y] = solid.pointOf(lat, lon), w = pen.measureText(name).width, left = (x + w + 12 > box.x + box.w || ["St. Louis", "Cape Girardeau", "Hannibal"].includes(name)) !== (turn === 1);
  if (turn >= 2) { const ty = turn === 2 ? y - 12 : y + 12; return { name, x, y, ty, w, mid: true, from: x - w / 2 - 3, to: x + w / 2 + 3 }; }
  return { name, x, y, ty: y, left, w, from: left ? x - w - 8 : x + 3, to: left ? x - 3 : x + w + 8 };
}
/** Boxes round the town names, for marks that should keep clear of them. */
export function townBoxes(solid, small) { return TOWNS.filter((t) => !small || MAIN.has(t[0])).map((t) => townSpot(t, solid)).map((s) => [s.from, s.ty - 8, s.to, s.ty + 8]); }
/** Towns that do not run into a class name or another mark, as SVG. Gives { svg, boxes }. */
export function svgTowns(names, solid, small = false, keepClear = []) {
  const taken = names.map((n) => [n.x - n.w / 2 - 4, n.y - n.h / 2 - 3, n.x + n.w / 2 + 4, n.y + n.h / 2 + 3]).concat(keepClear), out = [], boxes = [];
  for (const town of TOWNS) {
    if (small && !MAIN.has(town[0])) continue;
    // A name that would run into another word or mark tries the other side of its dot, then above and below it, then is left out.
    const b = solid.box, hits = (s) => s.from < b.x - 2 || s.to > b.x + b.w + 2 || taken.some((t) => s.from < t[2] && s.to > t[0] && s.ty - 8 < t[3] && s.ty + 8 > t[1]);
    const s = [0, 1, 2, 3].map((turn) => townSpot(town, solid, turn)).find((spot) => !hits(spot)); if (!s) continue;
    const box = [s.from, s.ty - 8, s.to, s.ty + 8]; const dot = [s.x - 4, s.y - 4, s.x + 4, s.y + 4]; taken.push(box, dot); boxes.push(box, dot);
    const tx = s.mid ? s.x : s.left ? s.x - 6 : s.x + 6, anchor = s.mid ? "middle" : s.left ? "end" : "start";
    out.push(`<g class="town"><circle cx="${s.x.toFixed(1)}" cy="${s.y.toFixed(1)}" r="2.8"/><text class="tw" x="${tx.toFixed(1)}" y="${(s.ty + 4.3).toFixed(1)}" text-anchor="${anchor}">${safe(s.name)}</text></g>`);
  }
  return { svg: out.join(""), boxes };
}
