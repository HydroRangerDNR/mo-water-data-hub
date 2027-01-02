// The engraver's kit for the site screen's figures, in the look of the approved D1 "Survey atlas" plate:
// press-ink colors for each rock, lithology patterns, well and pump symbols, leaders with arrowheads, and drafted curves.
// Every figure on the screen (the cutaway, the maps, the wells at true depth, the time chart) draws with these, so they match.
//
//   INK, PAPER, ...            the plate's colors (the same values as css/site.css)
//   rockInk(code)              { fill, line, symbol } of a rock, from js/lib/rocks.js
//   patterns(prefix, codes)    <pattern> elements as text, ids "<prefix>-<code>"
//   hatch(id, color, ...)      a diagonal hatch <pattern>
//   wellSymbol(kind, x, y)     a neighbor well's map symbol, by kind of well
//   pumpSymbol(x, y)           the pumping well: a red overprint ring with a cross
//   arrow(x1, y1, x2, y2)      a straight leader with a filled head whose angle comes from the line itself
//   smooth(points)             a curve through points, drafted as a spline
//   label(x, y, text, cls)     SVG text with a paper halo
//   textWidth(text, font)      measured width, so labels can be set clear of each other
import { ROCKS } from "../lib/rocks.js";
import { safe } from "../lib/format.js";

export const INK = "#1D1A15", INK2 = "#4F483D", PAPER = "#F2EDE2", PAPER_HI = "#FAF7F0", RULE_SOFT = "#B5AB98";
export const RED = "#A3271B", HYDRO = "#1F5F8B", GOLD = "#C98A12", TAKEN = "#C8860F", TAKEN_FILL = "#F6D98E", HIGH_FILL = "#F4E3B4";

/** Fill, line color and pattern of a rock: the shared press inks of js/lib/rocks.js (D1's colors, one place for them). */
export function rockInk(code) {
  const r = ROCKS[code] ?? ROCKS.SOIL; return { fill: r.fill, line: r.line, symbol: r.symbol };
}

/** One tile of a lithology pattern: [width, height, svg], drawn in the rock's own dark ink. */
function tile(symbol, ink) {
  const s = `stroke="${ink}" stroke-width=".8" fill="none" stroke-linecap="round"`, f = `fill="${ink}"`;
  switch (symbol) {
    case "gravel": return [18, 14, `<circle cx="4" cy="4" r="1.9" ${s}/><circle cx="12.5" cy="10.5" r="1.5" ${s}/><circle cx="14" cy="3" r=".8" ${f}/><circle cx="6" cy="11" r=".75" ${f}/><circle cx="9.5" cy="6.5" r=".6" ${f}/>`];
    case "drift": return [20, 14, `<path d="M2 4L6 3M12 10.5L16 11.5M14 2.5L16 5.5L12.5 5.2Z" ${s}/><circle cx="5" cy="10" r="1.2" ${s}/>`];
    case "sand": return [10, 10, `<circle cx="2" cy="2" r=".75" ${f}/><circle cx="7" cy="4" r=".7" ${f}/><circle cx="4" cy="7.3" r=".75" ${f}/><circle cx="9" cy="9" r=".6" ${f}/>`];
    case "shale": return [18, 8, `<path d="M1 2.5H8M10 6.5H17" ${s}/>`];
    case "shalelime": return [24, 12, `<path d="M0 0H24M0 6H24M0 0V6M12 6V12" ${s}/><path d="M3 3H9M15 9H21" ${s} stroke-width=".7"/>`];
    case "limestone": return [24, 12, `<path d="M0 0H24M0 6H24M0 0V6M12 6V12" ${s}/>`];
    case "dolomite": return [24, 12, `<path d="M0 0H24M0 6H24M0 0L2.6 6M12 6L14.6 12" ${s}/>`];
    case "sandydolomite": return [24, 12, `<path d="M0 0H24M0 6H24M0 0L2.6 6M12 6L14.6 12" ${s}/><circle cx="7" cy="3" r=".75" ${f}/><circle cx="19" cy="9" r=".75" ${f}/>`];
    case "dolomitesand": return [24, 14, `<path d="M0 0H24M6 0L8.6 7" ${s}/><circle cx="3" cy="10" r=".75" ${f}/><circle cx="11" cy="11.5" r=".7" ${f}/><circle cx="17" cy="8.5" r=".75" ${f}/><circle cx="21" cy="12" r=".65" ${f}/><circle cx="15" cy="3.5" r=".7" ${f}/>`];
    case "granite": return [20, 18, `<path d="M5 2.6V7.4M2.6 5H7.4M12 10.5L14 14L16 10.5M16 3.5V6.5M14.5 5H17.5" ${s}/>`];
    default: return [12, 8, `<circle cx="3" cy="3" r=".6" ${f}/><path d="M9 4V7" ${s}/>`];
  }
}
/** Lithology patterns for the rocks in `codes`, as <pattern> text with ids "<prefix>-<code>". */
export function patterns(prefix, codes, { scale = 0.9, opacity = 0.55 } = {}) {
  return [...new Set(codes)].map((code) => {
    const r = rockInk(code), [w, h, body] = tile(r.symbol, r.line);
    return `<pattern id="${prefix}-${code}" patternUnits="userSpaceOnUse" width="${w}" height="${h}" patternTransform="scale(${scale})"><g opacity="${opacity}">${body}</g></pattern>`;
  }).join("");
}
/** A diagonal hatch, as an engraver shades a surface. */
export const hatch = (id, color, { gap = 4, width = 0.9, angle = 45, opacity = 1 } = {}) =>
  `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${gap}" height="${gap}" patternTransform="rotate(${angle})"><path d="M0 0V${gap}" stroke="${color}" stroke-width="${width}" opacity="${opacity}"/></pattern>`;
/** Fine stipple for the land surface and map ground. */
export const stipple = (id, color = "#8C826C") => `<pattern id="${id}" patternUnits="userSpaceOnUse" width="9" height="7"><circle cx="2" cy="2" r=".55" fill="${color}"/><circle cx="6.5" cy="5.5" r=".5" fill="${color}"/></pattern>`;

const f1 = (v) => v.toFixed(1);
/** Points as an SVG path. */
export const line = (pts, close = false) => (pts.length ? "M" + pts.map(([x, y]) => `${f1(x)} ${f1(y)}`).join("L") + (close ? "Z" : "") : "");
/** A curve through the points (Catmull-Rom as cubic Beziers), so curves read as drafted with a spline, not as joined segments. */
export function smooth(pts) {
  if (pts.length < 3) return line(pts);
  let d = `M${f1(pts[0][0])} ${f1(pts[0][1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
    d += `C${f1(p1[0] + (p2[0] - p0[0]) / 6)} ${f1(p1[1] + (p2[1] - p0[1]) / 6)} ${f1(p2[0] - (p3[0] - p1[0]) / 6)} ${f1(p2[1] - (p3[1] - p1[1]) / 6)} ${f1(p2[0])} ${f1(p2[1])}`;
  }
  return d;
}
/** A straight leader from (x1, y1) to (x2, y2) with a filled head at the end. */
export function arrow(x1, y1, x2, y2, { color = INK, width = 0.9, head = 6 } = {}) {
  const a = Math.atan2(y2 - y1, x2 - x1), l = a + Math.PI - 0.38, r = a + Math.PI + 0.38, ex = x2 - head * 0.8 * Math.cos(a), ey = y2 - head * 0.8 * Math.sin(a);
  return `<path d="M${f1(x1)} ${f1(y1)}L${f1(ex)} ${f1(ey)}" stroke="${color}" stroke-width="${width}" fill="none"/><path d="M${f1(x2)} ${f1(y2)}L${f1(x2 + head * Math.cos(l))} ${f1(y2 + head * Math.sin(l))}L${f1(x2 + head * Math.cos(r))} ${f1(y2 + head * Math.sin(r))}Z" fill="${color}"/>`;
}
/** Text on a figure, with a paper halo so it reads over patterns. */
export const label = (x, y, text, cls, { anchor = "start", halo = true, extra = "" } = {}) =>
  `<text class="${cls}${halo ? " halo" : ""}" x="${f1(x)}" y="${f1(y)}"${anchor === "start" ? "" : ` text-anchor="${anchor}"`}${extra}>${safe(text)}</text>`;

/** A neighbor well's symbol by kind, as the app keys them: home circle, shared home hexagon, observation diamond, public triangle, high-yield square. */
export function wellSymbol(kind, x, y, { r = 4, fill = PAPER_HI, stroke = INK, width = 1.1, extra = "" } = {}) {
  const at = (pts) => `<path d="${line(pts, true)}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"${extra}/>`;
  if (kind === "multi_family") return at(Array.from({ length: 6 }, (_, k) => [x + r * 1.1 * Math.cos(Math.PI / 6 + k * Math.PI / 3), y + r * 1.1 * Math.sin(Math.PI / 6 + k * Math.PI / 3)]));
  if (kind === "observation") { const q = r * 1.25; return at([[x, y - q], [x + q, y], [x, y + q], [x - q, y]]); }
  if (kind === "public_supply") { const q = r * 1.3; return at([[x, y - q], [x + q * 0.9, y + q * 0.6], [x - q * 0.9, y + q * 0.6]]); }
  if (kind === "high_yield") { const q = r * 0.95; return at([[x - q, y - q], [x + q, y - q], [x + q, y + q], [x - q, y + q]]); }
  if (kind === "other") return `<path d="M${f1(x - r)} ${f1(y + r * 0.4)}A${f1(r)} ${f1(r)} 0 0 1 ${f1(x + r)} ${f1(y + r * 0.4)}Z" fill="${fill}" stroke="${stroke}" stroke-width="${width}"${extra}/>`;
  return `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(r)}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"${extra}/>`;
}
/** A well symbol in its own small picture, for keys and table rows. */
export const wellKey = (kind, fill = PAPER_HI, px = 14) => `<svg class="si" width="${px}" height="${px}" viewBox="-7 -7 14 14" aria-hidden="true">${wellSymbol(kind, 0, 0, { fill, width: 1.2 })}</svg>`;

/** The pumping well: a red overprint ring with a cross, the way structure symbols are printed in red on geologic maps. */
export function pumpSymbol(x, y, s = 1) {
  const r = 6.5 * s;
  return `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(r)}" fill="${PAPER_HI}" stroke="${RED}" stroke-width="${(2 * s).toFixed(2)}"/>`
    + `<path d="M${f1(x - r * 1.55)} ${f1(y)}H${f1(x - r * 0.45)}M${f1(x + r * 0.45)} ${f1(y)}H${f1(x + r * 1.55)}M${f1(x)} ${f1(y - r * 1.55)}V${f1(y - r * 0.45)}M${f1(x)} ${f1(y + r * 0.45)}V${f1(y + r * 1.55)}" stroke="${RED}" stroke-width="${(1.6 * s).toFixed(2)}"/>`
    + `<circle cx="${f1(x)}" cy="${f1(y)}" r="${(1.9 * s).toFixed(2)}" fill="${RED}"/>`;
}

/**
 * The fill of a neighbor well's symbol: blue for the same aquifer, red past the reader's own number, paper for the rest.
 * drop: the well's drop on the day shown, in feet; when the pump stops unless given.
 */
export function wellFill(n, limit_ft, drop = n.drop?.p50) {
  if (!n.drop) return PAPER_HI;
  return drop > limit_ft ? RED : HYDRO;
}

// Figures measure their words so labels can be set clear of each other. The fonts are the screen's own (css/site.css).
export const SANS = '"Commissioner", "Commissioner Fallback", Arial, sans-serif';
let pen = null;
/** Width in pixels of a line of text in a CSS font, such as `650 13px ${SANS}`. */
export function textWidth(text, font) {
  pen ??= document.createElement("canvas").getContext("2d");
  pen.font = font; return pen.measureText(String(text)).width;
}
/** True when two boxes { x, y, w, h } overlap, with a margin. */
export const touches = (a, b, m = 2) => a.x < b.x + b.w + m && b.x < a.x + a.w + m && a.y < b.y + b.h + m && b.y < a.y + a.h + m;

/** A round number at or above v, for chart scales: 1, 2 or 5 times a power of ten. */
export function niceCeil(v) {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v)), m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
}
/** Ticks from 0 at a round step, about `count` of them, the last at or above `top` so the scale covers it. */
export function ticks(top, count = 4) {
  const step = niceCeil(top / count), out = []; for (let v = 0; v < top + step * 0.999; v += step) out.push(+v.toFixed(6)); return out;
}

/** A figure number and caption, counted fresh on each screen: "Figure 1. The ground ...". */
export const caption = (n, text) => `<b>Figure ${n}.</b> ${text}`;
