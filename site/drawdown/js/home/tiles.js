// Small repeating pictures of each rock symbol and each answer class. The block, the keys, the column and the section are all
// painted from these, so a unit looks the same everywhere on the screen.
import { ROCKS } from "../lib/rocks.js";

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export const packed = (r, g, b) => (255 << 24 | b << 16 | g << 8 | r) >>> 0;
/** Height of one brick row on screen, in CSS pixels. The printed plate engraves its rock finely. */
export const BRICK = 5;

/** The same random marks every time, so nothing flickers. */
function dice(seed) { let s = seed % 2147483647 || 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

/** Draws one symbol over a filled tile. w, h = tile size; u = height of a brick row; every mark wraps round the edges. */
function drawSymbol(c, symbol, line, w, h, u, alpha, seed) {
  const rnd = dice(seed), wrap = (x, y, mark) => { for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) mark(x + dx, y + dy); };
  c.strokeStyle = c.fillStyle = line; c.globalAlpha = alpha; c.lineWidth = Math.max(1, u / 7); c.beginPath();
  const bw = w / 4, rows = Math.round(h / u);
  const bricks = (lean) => { for (let k = 0; k < rows; k++) { const y = k * u; c.moveTo(0, y + 0.5); c.lineTo(w, y + 0.5); for (let x = -bw + (k % 2) * bw / 2; x < w + bw; x += bw) { c.moveTo(x + lean, y); c.lineTo(x - lean, y + u); } } };
  // A short dash in the middle of every brick: the printed sign for shale beds inside tight limestone.
  const brickDashes = () => { for (let k = 0; k < rows; k++) for (let x = -bw + (k % 2) * bw / 2 + bw / 2; x < w + bw; x += bw) { c.moveTo(x - bw * 0.22, k * u + u / 2); c.lineTo(x + bw * 0.22, k * u + u / 2); } };
  const dots = (each, size) => { for (let i = 0; i < w * h / (u * u) * each; i++) wrap(rnd() * w, rnd() * h, ((s) => (x, y) => { c.moveTo(x + s, y); c.arc(x, y, s, 0, 7); })(size * u * (0.7 + rnd() * 0.6))); };
  const ticks = (each, long) => { for (let i = 0; i < w * h / (u * u) * each; i++) { const a = rnd() * 3, l = long * u; wrap(rnd() * w, rnd() * h, (x, y) => { c.moveTo(x - l * Math.cos(a), y - l * Math.sin(a)); c.lineTo(x + l * Math.cos(a), y + l * Math.sin(a)); }); } };
  const pebbles = (each) => { for (let i = 0; i < w * h / (u * u) * each; i++) { const a = u * (0.2 + rnd() * 0.14), t = rnd() * 3; wrap(rnd() * w, rnd() * h, (x, y) => { c.moveTo(x + a * Math.cos(t), y + a * Math.sin(t)); c.ellipse(x, y, a, a * 0.8, t, 0, 7); }); } };
  // Small upright crosses on a staggered grid: the printed sign for granite and other hard rock.
  const crosses = () => { const step = u * 2.2, arm = u * 0.34; for (let k = 0, y = step / 2; y < h; y += step, k++) for (let x = (k % 2) * step / 2 + step / 4; x < w; x += step) wrap(x, y, (px, py) => { c.moveTo(px - arm, py); c.lineTo(px + arm, py); c.moveTo(px, py - arm); c.lineTo(px, py + arm); }); };
  const slants = (gap, back) => { const step = w / Math.max(1, Math.round(w / gap)); for (let x = -h * 2; x < w + h * 2; x += step) { const run = Math.round(h * 0.9 / step) * step; back ? (c.moveTo(x, 0), c.lineTo(x + run, h)) : (c.moveTo(x, h), c.lineTo(x + run, 0)); } };
  const fill = () => { c.fill(); c.beginPath(); };
  if (symbol === "limestone") bricks(0);
  else if (symbol === "shalelime") { bricks(0); brickDashes(); }
  else if (symbol === "dolomite") bricks(u * 0.3);
  else if (symbol === "sandydolomite") { dots(0.55, 0.075); fill(); bricks(u * 0.3); }
  else if (symbol === "dolomitesand") { dots(1.5, 0.07); fill(); bricks(u * 0.3); }
  else if (symbol === "shale") for (let k = 0; k < rows * 2; k++) for (let i = 0; i < 4; i++) { const x = i * bw + (k % 3) * bw * 0.34, y = (k + 0.5) * u / 2; for (const d of [-w, 0]) { c.moveTo(x + d, y); c.lineTo(x + d + bw * 0.56, y); } }
  else if (symbol === "sand") { dots(1.6, 0.08); fill(); }
  else if (symbol === "gravel") { dots(0.9, 0.07); fill(); pebbles(0.3); }
  else if (symbol === "drift") { dots(0.6, 0.07); fill(); pebbles(0.12); ticks(0.25, 0.2); }
  else if (symbol === "granite") crosses();
  else if (symbol === "soil") { dots(0.5, 0.075); fill(); }
  else if (symbol === "hatch") slants(u * 1.1);
  else if (symbol === "wide") slants(u * 2.2);
  else if (symbol === "cross") { slants(u * 1.1); slants(u * 1.1, true); }
  else if (symbol === "few") { dots(0.35, 0.09); fill(); }
  c.stroke(); c.globalAlpha = 1;
}

const drawn = new Map(), MOST_KEPT = 300;
/**
 * One tile as it is drawn: { el, its canvas; w, h; pixels(), its colors }. scale = canvas pixels per brick-sized unit of 10.
 * Each is drawn once and kept, because the same tile is asked for many times: the block's walls are one drawing in ten shades.
 */
function tileOf({ fill, line, symbol }, scale, { alpha = 0.4, seed = 11 } = {}) {
  const u = Math.max(3, Math.round(10 * scale)), w = Math.max(8, Math.round(6.5 * scale)) * 16, h = u * 8, key = [fill, line, symbol, u, w, alpha, seed].join();
  if (drawn.has(key)) return drawn.get(key);
  const el = document.createElement("canvas"); el.width = w; el.height = h;
  const c = el.getContext("2d", { willReadFrequently: true }); c.fillStyle = fill; c.fillRect(0, 0, w, h);
  if (symbol) drawSymbol(c, symbol, line, w, h, u, alpha, seed);
  let pixels = null; const tile = { el, w, h, pixels: () => (pixels ??= c.getImageData(0, 0, w, h).data) };
  if (drawn.size >= MOST_KEPT) drawn.clear();                       // other window sizes use other tiles
  drawn.set(key, tile); return tile;
}
const tileCanvas = (style, scale, how) => tileOf(style, scale, how).el;

/** One tile as ready-to-copy pixels. shade darkens it (walls); wash (0 to 1) fades it toward paper (not picked). */
export function makeTile(style, scale, { alpha = 0.4, shade = 1, wash = 0, seed = 11 } = {}) {
  const tile = tileOf(style, scale, { alpha, seed }), { w, h } = tile, d = tile.pixels(), px = new Uint32Array(w * h);
  const paper = [246, 242, 233], f = (v, k) => (v * shade) * (1 - wash) + paper[k] * wash;
  for (let i = 0; i < px.length; i++) px[i] = packed(f(d[i * 4], 0), f(d[i * 4 + 1], 1), f(d[i * 4 + 2], 2));
  const base = rgb(style.fill), ink = [29, 26, 21], mix = base.map((v, i) => f(v * 0.38 + ink[i] * 0.62, i));
  return { w, h, px, edge: packed(...mix) };
}

/** Rock styles for the layer numbers used in the lens files, plus soil as number 16 (press inks from js/lib/rocks.js). */
export const rockStyles = (codes) => [...codes, "SOIL"].map((code) => ({ ...(ROCKS[code] ?? ROCKS.SOIL), code }));

const swatches = new Map();
/** A small picture of one class with an ink border, for keys. Each is drawn once. (A picture, not a canvas: the browser redraws the page more slowly for every canvas on it.) */
export function swatch(style, w = 30, h = 18) {
  const key = [style.fill, style.line, style.symbol, style.alpha, w, h].join();
  if (!swatches.has(key)) {
    const k = 2, el = document.createElement("canvas"); el.width = w * k; el.height = h * k;
    const c = el.getContext("2d"); c.fillStyle = c.createPattern(tileCanvas(style, BRICK / 10 * k, { alpha: style.alpha ?? 0.6, seed: 7 }), "repeat"); c.fillRect(0, 0, w * k, h * k);
    c.strokeStyle = "#1D1A15"; c.lineWidth = k; c.strokeRect(k / 2, k / 2, w * k - k, h * k - k); swatches.set(key, el.toDataURL());
  }
  const img = new Image(w, h); img.decoding = "sync"; img.alt = ""; img.className = "swatch"; img.src = swatches.get(key); return img;
}

/** An SVG <pattern> that repeats the same tile, for drawings made of SVG (the column and the section). id = prefix + code. */
export function svgPattern(style, id, { alpha = 0.55, k = 2 } = {}) {
  const el = tileCanvas(style, BRICK / 10 * k, { alpha, seed: 31 }), w = el.width / k, h = el.height / k;
  return `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${w}" height="${h}"><image href="${el.toDataURL()}" width="${w}" height="${h}"/></pattern>`;
}

/** Canvas patterns of the rock tiles, for quick drawings on a canvas (the drill going in). dpr = canvas pixels per CSS pixel. */
export function canvasPatterns(c, styles, dpr = 1) {
  return styles.map((s, i) => { const p = c.createPattern(tileCanvas(s, BRICK / 10 * dpr, { alpha: 0.55, seed: 31 + i }), "repeat"); p.setTransform(new DOMMatrix().scale(1 / dpr)); return p; });
}
