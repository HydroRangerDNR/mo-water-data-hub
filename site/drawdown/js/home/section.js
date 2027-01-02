// Figure 3: section A-A', a slice through the state along one latitude, drawn with the land's true height above sea level.
// The rock comes from the same lens layers as the block (data/lens); the ground height from the tool's value grid (data/grid,
// field ground_ft, cut to this one line by tools/make_slim_files.mjs), so the section and the site screen stand on the same
// ground. The heights load only when the figure comes near the window.
//
//   const section = makeSection(el, ground, { lat, tags });
//   section.setLayers(layers)                  once the rock layers are here
//   section.draw({ depth, x, width })          x(lon) gives the drawing's pixel across; width = the drawing's width
import { whole, safe } from "../lib/format.js";
import { put } from "../lib/put.js";
import { FLOOR_FT } from "./solid.js";
import { rockStyles, svgPattern } from "./tiles.js";
import { pumpSymbol, milesPerDegLon } from "./frame.js";
import { UNIT_ORDER } from "../lib/rocks.js";
import { FONT } from "./names.js";
import { LONGER } from "./questions.js";
import { serif } from "./inks.js";

const NONE = 65535;
/** Feet of height per pixel, as a share of the width: the same depth stretch as the printed plate's section. */
const FT_PER_WIDTH = 8000;
const SMOOTH = 2;                                         // beds are averaged over five cells (about 4 miles), as drafted sections are
const pen = document.createElement("canvas").getContext("2d");
const f = (v) => v.toFixed(1);

/** A smooth line through points (Catmull-Rom as cubic curves), so contacts read as drafted, not as cell steps. */
function smooth(pts) {
  if (pts.length < 3) return "M" + pts.map(([x, y]) => `${f(x)} ${f(y)}`).join("L");
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
    d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d;
}

/** The ground height of each lens cell along the section. Gives a Map of lens column -> feet. */
async function groundAlong(lat) {
  const r = await fetch(new URL("./made/section_ground.json", import.meta.url)); if (!r.ok) throw new Error("Could not load the ground heights");
  const ground = await r.json(); if (ground.lat !== lat) throw new Error(`The ground heights are for latitude ${ground.lat}, not ${lat}`);
  return new Map(ground.cells.map((c, i) => [c, ground.ground_ft[i]]).filter(([, feet]) => feet !== null));
}

/** Keeps words off each other: taken = the boxes [left, top, right, bottom] already used; free = nothing there yet; take = use it. */
function room(used = []) {
  const taken = [...used]; return { taken, free: (x0, y0, x1, y1) => !taken.some((b) => x0 < b[2] && x1 > b[0] && y0 < b[3] && y1 > b[1]), take: (...b) => taken.push(...b) };
}

export function makeSection(el, ground, { lat, tags = [] }) {
  const { grid, county, index, shapes } = ground, codes = [...index.layers.codes, "SOIL"], styles = rockStyles(index.layers.codes);
  const row = Math.floor((lat - grid.lat0) * grid.per), cols = []; for (let c = 0; c < grid.cols; c++) if (county[row * grid.cols + c] !== 255) cols.push(c);
  let layers = null, heights = null, failed = false, asked = false, last = "", job = null, plate = null, plateFor = "";
  el.innerHTML = `<p class="wait">Loading the section.</p>`;

  /** Loads the ground heights once, when the figure is near the window. */
  function load() { if (asked) return job; asked = true; job = groundAlong(lat).then((h) => { heights = h; }).catch((error) => { console.error(error); failed = true; }); return job; }
  const watch = new IntersectionObserver((seen) => { if (seen.some((s) => s.isIntersecting)) { watch.disconnect(); load().then(() => { last = plateFor = ""; el.dispatchEvent(new CustomEvent("section-ready")); }); } }, { rootMargin: "400px" });
  watch.observe(el);

  /** The beds of every column along the line, with land height, averaged over a few cells. */
  function columns() {
    const raw = cols.filter((c) => heights.has(c)).map((c) => {
      const cell = row * grid.cols + c, beds = [];
      layers.tops.forEach((t, u) => { if (t[cell] !== NONE) beds.push({ u, top: t[cell] }); });
      if (!beds.length || beds[0].top > 0) beds.unshift({ u: 16, top: 0 });
      return { c, lon: grid.lon0 + (c + 0.5) / grid.per, ground: heights.get(c), beds: beds.filter((b, i) => (beds[i + 1]?.top ?? Infinity) > b.top) };
    });
    return raw.map((col, i) => {
      const near = raw.slice(Math.max(0, i - SMOOTH), i + SMOOTH + 1), groundFt = near.reduce((a, k) => a + k.ground, 0) / near.length;
      let floor = 0; const beds = col.beds.map((b) => { const v = near.map((k) => k.beds.find((x) => x.u === b.u)?.top).filter((x) => x !== undefined); floor = Math.max(floor, v.reduce((a, x) => a + x, 0) / v.length); return { u: b.u, top: floor }; });
      return { ...col, ground: groundFt, beds };
    });
  }

  /** Draws the section. The rock, the land and the scales are drawn once for each size; a new depth moves only the cut's line and the words that keep clear of it. */
  function draw({ depth, x, width, aligned = true }) {
    const size = [Math.round(width), !!heights, !!layers, failed, Math.round(x(-92))].join("|"), key = Math.round(depth) + "|" + size; if (key === last) return; last = key;
    if (failed) { el.innerHTML = `<p class="wait">The ground heights for this section did not load. Reload the page to try again.</p>`; return; }
    if (!heights || !layers) { if (!el.querySelector(".wait")) el.innerHTML = `<p class="wait">Loading the section.</p>`; return; }
    if (plateFor !== size) { plate = drawPlate({ x, width, aligned }); plateFor = size; }
    if (plate) drawCut(plate, depth);
  }

  /** Everything that stays while the cut moves. Gives what drawCut needs, or null when there is nothing to draw. */
  function drawPlate({ x, width, aligned }) {
    const list = columns(); if (list.length < 3) { el.innerHTML = `<p class="wait">Not available: no ground heights along this line.</p>`; return null; }
    const xs = list.map((k) => x(k.lon)), half = (xs[1] - xs[0]) / 2, xa = xs[0] - half, xb = xs.at(-1) + half;
    // Height is drawn at a fixed share of the plan's width, so the stretch is the same at every window size.
    const pxPerDeg = x(-91) - x(-92), pxFt = pxPerDeg * (shapes.east - shapes.west) / FT_PER_WIDTH;
    // Height range from the data: a little above the highest ground, down to the floor of the block under the lowest ground.
    const highest = Math.max(...list.map((k) => k.ground)), lowest = Math.min(...list.map((k) => k.ground)), topFt = Math.ceil((highest + 250) / 100) * 100, botFt = Math.floor((lowest - FLOOR_FT) / 100) * 100;
    const T = 34, Y = (elev) => T + (topFt - elev) * pxFt, H = Y(botFt), g = [];
    const used = new Set(list.flatMap((k) => k.beds.map((b) => b.u)));
    g.push(`<defs>${[...used].map((u) => svgPattern(styles[u], "hk-sec-" + codes[u], { alpha: 0.6 })).join("")}<clipPath id="hk-sec-clip"><rect x="${f(xa)}" y="${f(T - 60)}" width="${f(xb - xa)}" height="${f(H - T + 60)}"/></clipPath></defs>`);
    // Each bed as one band per unbroken run along the line. A bed runs from its top down to the next bed's top.
    const bands = [], tops = new Map();
    for (const code of UNIT_ORDER) {
      const u = codes.indexOf(code); let run = [];
      const flush = () => { if (run.length) bands.push({ u, run }); run = []; };
      list.forEach((k, i) => { const j = k.beds.findIndex((b) => b.u === u); if (j < 0) return flush(); const t = k.ground - k.beds[j].top, b = j + 1 < k.beds.length ? k.ground - k.beds[j + 1].top : botFt; if (t <= b || t <= botFt) return flush(); run.push({ x: xs[i], t: Math.min(t, k.ground), b: Math.max(b, botFt), i }); });
      flush();
    }
    g.push(`<g clip-path="url(#hk-sec-clip)">`);
    for (const { u, run } of bands) {
      const top = run.map((p) => [p.x, Y(p.t)]), bot = run.map((p) => [p.x, Y(p.b)]), ma = (top[0][1] + bot[0][1]) / 2, mb = (top.at(-1)[1] + bot.at(-1)[1]) / 2;
      const tp = [[top[0][0] - half, ma], ...top, [top.at(-1)[0] + half, mb]], bp = [[bot[0][0] - half, ma], ...bot, [bot.at(-1)[0] + half, mb]];
      g.push(`<path d="M${tp.map(([a, b]) => `${f(a)} ${f(b)}`).join("L")}L${bp.reverse().map(([a, b]) => `${f(a)} ${f(b)}`).join("L")}Z" fill="url(#hk-sec-${codes[u]})"/>`);
      if (codes[u] !== "SOIL") g.push(`<path class="contact" d="${smooth(tp)}"/>`);
      if (codes[u] !== "SOIL") tops.set(u, [...(tops.get(u) ?? []), run]);
    }
    g.push("</g>");
    g.push(`<path class="ground" d="${smooth(list.map((k, i) => [xs[i], Y(k.ground)]))}"/><g class="cuts"></g>`);
    g.push(`<rect class="frame" x="${f(xa)}" y="${f(T)}" width="${f(xb - xa)}" height="${f(H - T)}"/>`);
    // Heights above and below sea level, every 500 feet.
    for (let e = Math.ceil(botFt / 500) * 500; e <= topFt; e += 500) {
      const y = Y(e); if (y < T + 6 || y > H - 6) continue;
      g.push(`<path class="tk" d="M${f(xa)} ${f(y)}h-7M${f(xb)} ${f(y)}h7"/><text class="ax" x="${f(xa - 11)}" y="${f(y + 4)}" text-anchor="end">${e === 0 ? "Sea level" : e > 0 ? `${whole(e)} ft` : `${whole(-e)} ft below`}</text>`);
      if (e === 0) g.push(`<path class="datum" d="M${f(xa)} ${f(y)}H${f(xb)}"/>`);
    }
    // Words on the section: its ends, the places it passes, the cut, and the beds where they are thick enough to hold a name.
    const { taken, free, take } = room();
    const at = (lon) => { let i = 0, far = Infinity; list.forEach((k, j) => { const d = Math.abs(k.lon - lon); if (d < far) { far = d; i = j; } }); return { x: xs[i], y: Y(list[i].ground), i, inside: far < 0.03 }; };
    g.push(`<text class="end" x="${f(xa - 11)}" y="${f(T - 12)}" text-anchor="end">A</text><text class="end" x="${f(xb + 11)}" y="${f(T - 12)}">A′</text>`);
    pen.font = `600 13px ${FONT}`;
    // County ticks first, so a well's name, with its paper halo, is printed over a tick that crosses it.
    for (const tag of [...tags].sort((a, b) => (a.kind === "well") - (b.kind === "well"))) {
      const p = at(tag.lon); if (!p.inside) continue;
      if (tag.kind === "well") {
        g.push(pumpSymbol(p.x, p.y - 10, 0.75)); const w = pen.measureText(tag.name).width, x = p.x + 11;
        // One line when it has room; otherwise two, so it never runs over a county's tick.
        if (free(x - 2, p.y - 34, x + w + 2, p.y - 14)) { g.push(`<text class="tag" x="${f(x)}" y="${f(p.y - 20)}">${safe(tag.name)}</text>`); take([x - 2, p.y - 34, x + w + 2, p.y - 14]); }
        else { const words = tag.name.split(" "), k = Math.ceil(words.length / 2), two = [words.slice(0, k).join(" "), words.slice(k).join(" ")], w2 = Math.max(...two.map((t) => pen.measureText(t).width));
          g.push(`<text class="tag" x="${f(x)}" y="${f(p.y - 34)}"><tspan x="${f(x)}">${safe(two[0])}</tspan><tspan x="${f(x)}" dy="15">${safe(two[1])}</tspan></text>`); take([x - 2, p.y - 48, x + w2 + 2, p.y - 14]); }
      } else { const w = pen.measureText(tag.name).width, tx = Math.max(xa + w / 2, Math.min(xb - w / 2, p.x)); g.push(`<path class="tk" d="M${f(p.x)} ${f(p.y)}V${f(T - 4)}"/><text class="tag" x="${f(tx)}" y="${f(T - 9)}" text-anchor="middle">${safe(tag.name)}</text>`); take([tx - w / 2 - 4, T - 24, tx + w / 2 + 4, T - 4], [p.x - 3, T - 4, p.x + 3, p.y]); }
    }
    const river = "Mississippi River"; pen.font = `italic 400 14px ${serif()}`; const rw = pen.measureText(river).width;
    if (free(xb - rw - 4, T - 24, xb, T - 4)) { g.push(`<text class="tag river" x="${f(xb - 4)}" y="${f(T - 9)}" text-anchor="end">${river}</text>`); take([xb - rw - 4, T - 24, xb, T - 4]); }
    const stretch = Math.round(pxFt * milesPerDegLon(lat) * 5280 / pxPerDeg / 10) * 10;          // how many times taller than distance
    el.innerHTML = `<svg class="plate-sec" width="${f(width)}" height="${f(H + 10)}" viewBox="0 0 ${f(width)} ${f(H + 10)}" role="img" aria-label="Section A to A prime across Missouri along latitude ${lat.toFixed(2)} north, from the ground down to ${whole(-botFt)} feet below sea level">${g.join("")}<g class="words"></g></svg>`;
    el.dataset.stretch = stretch; el.dataset.aligned = aligned ? "yes" : "no";
    return { list, xs, xa, xb, Y, tops, taken, cuts: el.querySelector(".cuts"), words: el.querySelector(".words") };
  }

  /** The dashed line of the cut with its words, and the names of the beds, which keep clear of it. */
  function drawCut({ list, xs, xa, xb, Y, tops, taken, cuts, words }, depth) {
    const { free, take } = room(taken), cut = list.map((k, i) => [xs[i], Y(k.ground - depth)]), line = depth > 0 ? smooth(cut) : "", g = [];
    put(cuts, depth > 0 ? `<path class="cut-halo" d="${line}"/><path class="cut" d="${line}"/>` : "");
    if (depth > 0) {
      const said = `${whole(depth)} feet below the land`; pen.font = `650 12.5px ${FONT}`; const w = pen.measureText(said).width;
      // Where the cut line is flattest over the width of its words, in the western half where the land is plain.
      let best = null; for (let i = 0; i < list.length; i++) { const x0 = xs[i], j = xs.findIndex((v) => v > x0 + w); if (j < 0 || x0 > (xa + xb) / 2) break; const ys = cut.slice(i, j + 1).map((p) => p[1]), lift = Math.min(...ys) - 10, bend = Math.max(...ys) - Math.min(...ys); if (!free(x0, lift - 13, x0 + w, lift + 3)) continue; if (!best || bend < best.bend) best = { x: x0, y: lift, bend }; }
      if (best) { g.push(`<text class="pl" x="${f(best.x)}" y="${f(best.y)}">${said}</text>`); take([best.x - 3, best.y - 13, best.x + w + 3, best.y + 4]); }
    }
    // Bed names: for each unit, the stretch of its band where the band is thickest over the whole width of the name.
    pen.font = `600 12.5px ${FONT}`;
    const spots = [], cutAt = list.map((k) => (depth > 0 ? Y(k.ground - depth) : -1));
    for (const [u, runs] of tops) for (const [rank, name] of [...new Set([LONGER[codes[u]] ?? styles[u].short, styles[u].short])].entries()) {
      const w = pen.measureText(name).width;
      for (const run of runs) for (let i = 0, j = 0; i < run.length; i += 2) {
        while (j < run.length && run[j].x < run[i].x + w) j++; if (j >= run.length) break;
        let lo = -Infinity, hi = Infinity, cutLo = Infinity, cutHi = -Infinity;
        for (let k = i; k <= j; k++) { lo = Math.max(lo, Y(run[k].t)); hi = Math.min(hi, Y(run[k].b)); const c = cutAt[run[k].i]; if (c >= 0) { cutLo = Math.min(cutLo, c); cutHi = Math.max(cutHi, c); } }
        // Where the cut line runs through the band, the name goes in the larger part above or below it.
        if (cutHi > lo && cutLo < hi) { const up = cutLo - 4 - lo, down = hi - cutHi - 4; if (up >= down) hi = cutLo - 4; else lo = cutHi + 4; }
        if (hi - lo >= 17) spots.push({ room: hi - lo - rank * 6, x: run[i].x, y: (lo + hi) / 2, name, w, u });          // the full name wins a near tie
      }
    }
    // The roomiest place first; each unit is named once, where its words fit clear of the others.
    const named = new Set();
    for (const p of spots.sort((a, b) => b.room - a.room)) {
      if (named.has(p.u) || !free(p.x - 4, p.y - 10, p.x + p.w + 4, p.y + 8)) continue;
      g.push(`<text class="bed" x="${f(p.x)}" y="${f(p.y + 4.5)}">${safe(p.name)}</text>`); take([p.x - 4, p.y - 10, p.x + p.w + 4, p.y + 8]); named.add(p.u);
    }
    put(words, g.join(""));
  }

  return { setLayers(l) { layers = l; last = plateFor = ""; }, draw, load, get stretch() { return +el.dataset.stretch || null; }, get ready() { return !!heights && !!layers; }, stop() { watch.disconnect(); } };
}
