// Missouri as a solid block, the way the printed atlas plate draws it: the top is the plan of the state, and under every
// south-facing edge hangs a cut face that shows the rock layers down to the floor of the block.
//
//   const solid = makeSolid(canvas, ground);
//   solid.resize({ x, y, w, width, height, thick, lean })   where the block stands on the canvas, in screen pixels;
//                                                thick = face height / w; lean = how much north to south is shortened (1 = a true plan)
//   await solid.addLayers(layers)                after this it can be cut
//   solid.setFace(cells, styles)                 paints answer classes on the land surface (null = plain relief)
//   solid.draw({ depth, focus, over })           redraws; under 50 ms
//
// A cut at some depth moves the top down and paints it with the rock found there. The land that was taken away is kept as a
// dotted outline above, so the reader sees how deep the cut is.
import { makePlan, unpack, trace } from "./plan.js";
import { makeTile, rockStyles, packed, BRICK } from "./tiles.js";
import { INK, HYDRO, GOLD } from "./inks.js";

export const FLOOR_FT = 2000;          // the bottom of the block
const NONE = 65535;
/** Every third raster dot along a diagonal is darker: the engraver's hatching that tells a cut face from the top. */
const HATCH = 3;
/** Paper tones the land surface is printed in: shadow and light of the hill shading. */
const SHADOW = [176, 164, 140], LIGHT = [250, 247, 240];

export function makeSolid(canvas, ground) {
  const { shapes, relief, county, grid } = ground, plan = makePlan(shapes), c = canvas.getContext("2d");
  const outline = unpack(shapes.outline), rivers = shapes.rivers.map(([w, l]) => [w, unpack(l)]), borders = shapes.counties.map((k) => k[2].map(unpack));
  const fine = document.createElement("canvas"), fc = fine.getContext("2d", { willReadFrequently: true });
  let box = { x: 0, y: 0, w: 0, width: 0, height: 0, thick: 0.143, lean: 1 }, LEAN = 1, dpr = 1, R = null, layers = null, tiles = null, face = null, facePixels = null, statePath = null, lineArt = null, skirt = null, job = 0;
  const styles = { rock: null };

  /** Works out which picture dots are inside Missouri and where the south-facing edges are. Done once per size. */
  function buildRaster(W) {
    const PH = Math.ceil(W * plan.tall * LEAN), HW = Math.round(W * box.thick); fine.width = W; fine.height = PH;
    const path = new Path2D(); trace(path, outline, W, W * LEAN, true); fc.fillStyle = "#000"; fc.fill(path);
    const a = fc.getImageData(0, 0, W, PH).data, inside = new Uint8Array(W * PH), spans = []; let n = 0;
    for (let y = 0, i = 0; y < PH; y++) { let start = -1; for (let x = 0; x < W; x++, i++) { const on = a[i * 4 + 3] > 127; if (on) { inside[i] = 1; if (start < 0) start = x; } if (start >= 0 && (!on || x === W - 1)) { const end = on ? x + 1 : x; spans.push([y, start, end, n]); n += end - start; start = -1; } } }
    const at = new Int32Array(W * PH).fill(-1); for (const [y, s, e, p] of spans) for (let x = s; x < e; x++) at[y * W + x] = p + x - s;
    const col = new Int32Array(W), colPart = new Float32Array(W), row = new Int32Array(PH), rowPart = new Float32Array(PH);
    for (let x = 0; x < W; x++) { const g = (plan.place((x + 0.5) / W, 0).lon - grid.lon0) * grid.per - 0.5; col[x] = Math.min(grid.cols - 2, Math.max(0, Math.floor(g))); colPart[x] = Math.min(1, Math.max(0, g - col[x])); }
    for (let y = 0; y < PH; y++) { const g = (plan.place(0, (y + 0.5) / W / LEAN).lat - grid.lat0) * grid.per - 0.5; row[y] = Math.min(grid.rows - 2, Math.max(0, Math.floor(g))); rowPart[y] = Math.min(1, Math.max(0, g - row[y])); }
    // South-facing edges: every place where, going south, a column of dots leaves Missouri.
    const last = new Int32Array(W).fill(-1), edges = [];
    for (let x = 0; x < W; x++) for (let y = 0; y < PH; y++) if (inside[y * W + x] && (y === PH - 1 || !inside[(y + 1) * W + x])) { let next = y + 1; while (next < PH && !inside[next * W + x]) next++; edges.push({ x, y, next: next < PH ? next : -1, p: at[y * W + x], shade: 1 }); last[x] = y; }
    const slope = (e) => { let a = e.y, b = e.y, xa = e.x, xb = e.x; for (let i = 1; i <= 11; i++) { const l = last[e.x - i], r = last[e.x + i]; if (xa === e.x - i + 1 && l >= 0 && Math.abs(l - a) < 9) { a = l; xa = e.x - i; } if (xb === e.x + i - 1 && r >= 0 && Math.abs(r - b) < 9) { b = r; xb = e.x + i; } } return xb > xa ? (b - a) / (xb - xa) : 0; };
    for (const e of edges) { const lean = Math.max(-1.2, Math.min(1.2, slope(e))); e.shade = Math.max(0, Math.min(4, Math.round(2 - lean * 1.7))); }
    const image = fc.createImageData(W, PH + HW + 2), out = new Uint32Array(image.data.buffer);
    fc.imageSmoothingQuality = "medium"; fc.drawImage(relief, 0, 0, W, PH);
    // The hill shading is printed in paper tones, like an engraved relief: only its light and shadow are kept.
    const r = new Uint32Array(fc.getImageData(0, 0, W, PH).data.buffer), land = new Uint32Array(n), glow = new Uint8Array(n), tone = (k, g) => SHADOW[k] + (LIGHT[k] - SHADOW[k]) * Math.min(1, Math.max(0, (g - 120) / 110));
    for (const [y, s, e, p] of spans) for (let x = s; x < e; x++) { const v = r[y * W + x], g = Math.min(255, ((v & 255) + (v >> 8 & 255) * 2 + (v >> 16 & 255)) >> 2); glow[p + x - s] = g; land[p + x - s] = packed(tone(0, g), tone(1, g), tone(2, g)); }
    fine.height = PH + HW + 2;
    return { W, PH, HW, thick: box.thick, n, spans, at, col, colPart, row, rowPart, edges, last, image, out, land, glow, tops: null, strips: null, kinds: new Uint8Array(W) };
  }

  /** Copies edge values a few cells outward so the rock does not fade out at the state line. */
  function spread(src) {
    const { rows, cols } = grid, out = src.slice(), done = new Uint8Array(src.length); for (let i = 0; i < src.length; i++) done[i] = county[i] === 255 ? 0 : 1;
    for (let k = 0; k < 4; k++) { const was = done.slice(); for (let i = cols; i < cols * (rows - 1); i++) if (!was[i]) for (const j of [i - 1, i + 1, i - cols, i + cols]) if (was[j]) { out[i] = out[j]; done[i] = 1; break; } }
    return out;
  }

  /** Smooths each layer's top onto the picture dots, then prepares the walls. Works in short bursts so the page stays live. */
  async function fitLayers() {
    if (!layers || !R) return;
    const mine = ++job, S = R, { cols } = grid, tops = [];
    for (const src of layers.wide) {
      const dst = new Uint16Array(S.n).fill(NONE);
      for (const [y, s, e, p0] of S.spans) {
        const r0 = S.row[y] * cols, fr = S.rowPart[y], gr = 1 - fr;
        for (let x = s, p = p0; x < e; x++, p++) {
          const i = r0 + S.col[x], fc2 = S.colPart[x], gc = 1 - fc2, a = src[i], b = src[i + 1], u = src[i + cols], v = src[i + cols + 1];
          if (a !== NONE && b !== NONE && u !== NONE && v !== NONE) dst[p] = (a * gc + b * fc2) * gr + (u * gc + v * fc2) * fr;
          else { let w = 0, t = 0, k; if (a !== NONE) { k = gc * gr; w += k; t += k * a; } if (b !== NONE) { k = fc2 * gr; w += k; t += k * b; } if (u !== NONE) { k = gc * fr; w += k; t += k * u; } if (v !== NONE) { k = fc2 * fr; w += k; t += k * v; } if (w >= 0.5) dst[p] = t / w; }
        }
      }
      tops.push(dst); await new Promise((go) => setTimeout(go));
      if (mine !== job) return;
    }
    // A layer that is missing takes the top of the next one below, so the tops only ever go down. Finding the rock then takes two looks, not sixteen.
    for (let l = tops.length - 2; l >= 0; l--) { const a = tops[l], b = tops[l + 1]; for (let p = 0; p < S.n; p++) if (a[p] > b[p]) a[p] = b[p]; }
    const strips = new Uint8Array(S.edges.length * S.HW), last = tops.length - 1;
    S.edges.forEach((e, k) => { let u = -1; for (let d = 0, o = k * S.HW; d < S.HW; d++, o++) { const ft = (d + 0.5) / S.HW * FLOOR_FT; while (u < last && tops[u + 1][e.p] <= ft) u++; strips[o] = u < 0 ? 16 : u; } });
    S.tops = tops; S.strips = strips;
  }

  /** Paints the block's dots: walls first, then the top at its new height. quick = every second row, for while the blade is moving. */
  function paint(depth, focus, quick) {
    const { W, HW, out, spans, edges, strips, tops, kinds, land } = R, shift = Math.round(Math.min(FLOOR_FT, depth) / FLOOR_FT * HW), last = tops ? tops.length - 1 : -1;
    out.fill(0);
    if (strips) for (let k = 0; k < edges.length; k++) {
      const e = edges[k], set = (face ? tiles.quiet : tiles.walls)[e.shade], dark = (face ? tiles.quietDark : tiles.wallsDark)[e.shade], from = e.y + 1 + shift, to = Math.min(e.y + 1 + HW, e.next < 0 ? 1e9 : e.next + shift), beside = k && edges[k - 1].x === e.x - 1 && Math.abs(edges[k - 1].y - e.y) < 3 ? HW : 0; let was = -1;
      const by = quick ? 2 : 1; for (let y = from, o = k * HW + shift, q = from * W + e.x; y < to; y += by, o += by, q += W * by) { const u = strips[o], t = (e.x + y) % HATCH ? set[u] : dark[u]; out[q] = (u !== was && was >= 0) || strips[o - beside] !== u ? t.edge : t.px[(y % t.h) * t.w + e.x % t.w]; if (quick && y + 1 < to) out[q + W] = out[q]; was = u; }
    } else { const plain = packed(230, 223, 208); for (const e of edges) { const to = Math.min(e.y + 1 + HW, e.next < 0 ? 1e9 : e.next); for (let y = e.y + 1, q = y * W + e.x; y < to; y++, q += W) out[q] = plain; } }
    if (shift === 0 || !tops) { const from = facePixels ?? land; for (const [y, s, e, p] of spans) out.set(from.subarray(p, p + e - s), y * W + s); return; }
    const set = tiles.top.map((t, i) => (focus === null || focus === undefined || focus === i ? t : tiles.pale[i])); kinds.fill(255);
    for (const [y, s, e, p0] of spans) {
      if (quick && y & 1) { const q = (y - 1 + shift) * W; out.copyWithin(q + W + s, q + s, q + e); continue; }
      const line = y % tiles.top[0].h, w = tiles.top[0].w; let was = 255, k = last;
      for (let x = s, p = p0, q = (y + shift) * W + s, m = s % w; x < e; x++, p++, q++) {
        while (k < last && tops[k + 1][p] <= depth) k++; while (k >= 0 && tops[k][p] > depth) k--;
        const u = k < 0 ? 16 : k, t = set[u], above = kinds[x];
        out[q] = (u !== was && was !== 255) || (u !== above && above !== 255) ? t.edge : t.px[line * w + m];
        kinds[x] = was = u; if (++m === w) m = 0;
      }
    }
  }

  /** Paints answer classes over the land, smoothing the cell corners by letting the four nearest cells vote. */
  function setFace(cells, faceStyles, focus = null) {
    face = cells ? { cells, faceStyles, focus } : null; facePixels = null;
    if (!face || !R) return;
    const wideCells = spread(cells), { spans, col, colPart, row, rowPart, glow, W } = R, { cols } = grid, px = new Uint32Array(R.n), above = new Uint8Array(W).fill(254), scale = W / box.w;
    const set = faceStyles.map((s, i) => makeTile(s, scale, { alpha: s.alpha ?? 0.45, wash: focus === null || focus === i ? 0 : 0.72, seed: 5 + i })), none = makeTile({ fill: "#F4F4EE", line: "#4A4660", symbol: "few" }, scale);
    for (const [y, s, e, p0] of spans) {
      const r0 = row[y] * cols, fr = rowPart[y], gr = 1 - fr; let was = 254;
      for (let x = s, p = p0; x < e; x++, p++) {
        const i = r0 + col[x], a = wideCells[i], b = wideCells[i + 1], u = wideCells[i + cols], v = wideCells[i + cols + 1]; let k = a;
        if (a !== b || a !== u || a !== v) { const f = colPart[x], wa = (1 - f) * gr, wb = f * gr, wu = (1 - f) * fr, wv = f * fr, sa = wa + (b === a ? wb : 0) + (u === a ? wu : 0) + (v === a ? wv : 0), sb = wb + (u === b ? wu : 0) + (v === b ? wv : 0), su = wu + (v === u ? wv : 0); let m = sa; if (sb > m) { m = sb; k = b; } if (su > m) { m = su; k = u; } if (wv > m) k = v; }
        const t = set[k] ?? none, line = (k !== was && was !== 254) || (k !== above[x] && above[x] !== 254), z = line ? t.edge : t.px[(y % t.h) * t.w + x % t.w], g = 0.62 + glow[p] / 255 * 0.5;
        px[p] = packed(Math.min(255, (z & 255) * g), Math.min(255, (z >> 8 & 255) * g), Math.min(255, (z >> 16 & 255) * g)); above[x] = was = k;
      }
    }
    facePixels = px;
  }

  /** Rivers and county lines, drawn once per size and slid down with the cut. */
  function buildLines() {
    // County lines are dashed hairlines, as on the printed plate; rivers are river blue, the big ones heavier.
    const make = (river, countyLine, width) => { const el = document.createElement("canvas"); el.width = Math.ceil(box.w * dpr); el.height = Math.ceil(box.w * plan.tall * LEAN * dpr); const l = el.getContext("2d"); l.scale(dpr, dpr); l.lineJoin = l.lineCap = "round"; l.clip(statePath); const k = new Path2D(); for (const rings of borders) for (const ring of rings) trace(k, ring, box.w, box.w * LEAN, true); l.strokeStyle = countyLine; l.lineWidth = 0.7; l.setLineDash([2.4, 1.8]); l.stroke(k); l.setLineDash([]); l.strokeStyle = river; for (const [w, pts] of rivers) { const p = new Path2D(); trace(p, pts, box.w, box.w * LEAN); l.lineWidth = (w === 1 ? 2.2 : 1.1) * width; l.stroke(p); } return el; };
    lineArt = { land: make(HYDRO, "rgba(29,26,21,.42)", 1), rock: make("rgba(31,95,139,.82)", "rgba(29,26,21,.46)", 1) };
  }

  /** The lower edge of the block and its upright corners. */
  function buildSkirt() {
    const { W, HW, last, PH } = R, s = box.w / W, foot = new Path2D(), posts = []; let was = -1;
    for (let x = 0; x < W; x++) { if (last[x] < 0) continue; const y = (last[x] + HW) * s; if (was < 0) { foot.moveTo(x * s, y); posts.push([x * s + 0.7, last[x] * s]); } else { if (Math.abs(last[x] - was) > PH * 0.03) posts.push(last[x] > was ? [x * s, last[x] * s] : [(x - 1) * s, was * s]); foot.lineTo(x * s, y); } was = last[x]; }
    let end = W - 1; while (last[end] < 0) end--; posts.push([end * s, last[end] * s]);
    // Short walls that stand behind another part of the state: close their two ends.
    const high = R.edges.filter((e) => e.next >= 0 && e.next - e.y > PH * 0.025), ends = [], at = new Map();
    for (const e of high) at.set(e.x, [...(at.get(e.x) ?? []), e]);
    const goesOn = (e, x) => at.get(x)?.some((o) => Math.abs(o.y - e.y) < PH * 0.05);
    for (const e of high) { if (!goesOn(e, e.x - 1)) ends.push([e.x * s, e.y * s, e.next * s]); if (!goesOn(e, e.x + 1)) ends.push([(e.x + 1) * s, e.y * s, e.next * s]); }
    skirt = { foot, posts, ends, tall: HW * s };
  }

  async function resize(next) {
    box = { lean: 1, ...next }; LEAN = box.lean; dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(box.width * dpr); canvas.height = Math.round(box.height * dpr); canvas.style.width = box.width + "px"; canvas.style.height = box.height + "px";
    statePath = new Path2D(); trace(statePath, outline, box.w, box.w * LEAN, true);
    const W = Math.round(Math.min(1900, box.w * dpr * (dpr > 1.4 ? 1 : 1.4)));
    if (!R || Math.abs(R.W - W) > 6 || R.thick !== box.thick || R.lean !== LEAN) {
      R = buildRaster(W); R.lean = LEAN; const rock = rockStyles(ground.index.layers.codes), scale = W / box.w * BRICK / 10; styles.rock = rock;
      // Walls: five shades by how the edge faces the light, each with a darker copy for the engraver's hatching across the cut.
      const walls = (alpha, wash, shades) => shades.map((shade) => rock.map((s, i) => makeTile(s, scale, { alpha, shade, wash, seed: 31 + i })));
      tiles = { top: rock.map((s, i) => makeTile(s, scale, { alpha: 0.5, seed: 31 + i })), pale: rock.map((s, i) => makeTile(s, scale, { alpha: 0.3, wash: 0.74, seed: 31 + i })),
        walls: walls(0.55, 0, [1, 0.95, 0.9, 0.84, 0.78]), wallsDark: walls(0.55, 0, [0.8, 0.76, 0.72, 0.67, 0.62]), quiet: walls(0.35, 0.6, [1, 0.96, 0.92, 0.87, 0.82]), quietDark: walls(0.35, 0.6, [0.86, 0.83, 0.8, 0.76, 0.72]) };
    }
    buildLines(); buildSkirt(); if (face) setFace(face.cells, face.faceStyles, face.focus);
    await fitLayers();
  }
  async function addLayers(next) { layers = { ...next, wide: next.tops.map(spread) }; await fitLayers(); }

  const drop = (depth) => Math.min(FLOOR_FT, depth) / FLOOR_FT * box.w * box.thick;
  /** Redraws everything. over(c, lift) draws marks and names in the top's own pixels; lift = how far the top has sunk. blade = true lights the cut edge while it moves. */
  function draw({ depth = 0, focus = null, over = null, blade = false } = {}) {
    if (!R) return 0;
    const start = performance.now(), cut = R.tops ? depth : 0; paint(cut, focus, blade); fc.putImageData(R.image, 0, 0);
    const took = performance.now() - start, lift = drop(cut), sunk = Math.round(Math.min(FLOOR_FT, cut) / FLOOR_FT * R.HW) * box.w / R.W;
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, box.width, box.height); c.translate(box.x, box.y); c.lineJoin = "round";
    // Where the land stood before the cut: a dotted outline, with dotted posts down to the cut at the corners.
    if (lift > 1.5) { c.setLineDash([1.5, 3.5]); c.lineCap = "round"; c.lineWidth = 1.1; c.strokeStyle = INK; c.stroke(statePath); c.beginPath(); for (const [x, y] of skirt.posts) { c.moveTo(x, y); c.lineTo(x, y + lift); } c.stroke(); c.setLineDash([]); c.lineCap = "butt"; }
    c.imageSmoothingEnabled = true; c.imageSmoothingQuality = "medium"; c.drawImage(fine, 0, 0, R.W, R.image.height, 0, 0, box.w, R.image.height * box.w / R.W);
    c.save(); c.translate(0, sunk); c.globalAlpha = face && !cut ? 0.75 : 1; c.drawImage(cut ? lineArt.rock : lineArt.land, 0, 0, lineArt.land.width / dpr, lineArt.land.height / dpr); c.globalAlpha = 1;
    if (blade) { c.strokeStyle = GOLD; c.lineWidth = 5; c.stroke(statePath); }
    c.strokeStyle = INK; c.lineWidth = 1.8; c.stroke(statePath); c.restore();
    c.lineWidth = 1.2; c.strokeStyle = INK; c.stroke(skirt.foot); c.beginPath(); for (const [x, y] of skirt.posts) { c.moveTo(x, y + lift); c.lineTo(x, y + skirt.tall); } for (const [x, y, to] of skirt.ends) { c.moveTo(x, y + lift); c.lineTo(x, Math.min(y + skirt.tall, to + lift)); } c.stroke();
    if (over) { c.save(); c.translate(0, sunk); over(c, sunk); c.restore(); }
    return took;
  }
  /** Screen point (from the canvas corner) to a place on the top, a spot on a wall, or null. */
  function spotAt(sx, sy, depth = 0) {
    if (!R) return null;
    const x = Math.floor((sx - box.x) / box.w * R.W), s = R.W / box.w, y = Math.floor((sy - box.y - drop(depth)) * s), i = y >= 0 && y < R.PH && x >= 0 && x < R.W ? R.at[y * R.W + x] : -1;
    if (i >= 0) return plan.place((x + 0.5) / R.W, (y + 0.5) / R.W / LEAN);
    if (x >= 0 && x < R.W && R.last[x] >= 0 && R.strips) { const d = Math.round((sy - box.y) * s) - R.last[x] - 1; if (d >= 0 && d < R.HW) { const k = R.edges.findLastIndex((e) => e.x === x); return { wall: R.strips[k * R.HW + d], ft: d / R.HW * FLOOR_FT, ...plan.place((x + 0.5) / R.W, R.last[x] / R.W / LEAN) }; } }
    return null;
  }
  /** A place on the land surface, in canvas pixels. Add drop(depth) for its place on the cut. */
  const pointOf = (lat, lon) => { const [x, y] = plan.at(lat, lon); return [box.x + x * box.w, box.y + y * box.w * LEAN]; };
  return { resize, addLayers, setFace, draw, spotAt, pointOf, drop, plan, get box() { return box; }, get ready() { return !!R?.tops; }, get height() { return box.w * (plan.tall * LEAN + box.thick); }, get lean() { return plan.tall * LEAN; }, get squash() { return LEAN; }, sunk(depth) { return R ? Math.round(Math.min(FLOOR_FT, depth) / FLOOR_FT * R.HW) * box.w / R.W : 0; }, countyPath(i) { const p = new Path2D(); for (const ring of borders[i]) trace(p, ring, box.w, box.w * LEAN, true); return p; } };
}
