// The engraved block (Figure 1): the ground under the well drawn as a printed atlas figure, in the approved D1 look.
// The front face is a section cut through the well; the top face is the land behind it, with rivers, rings and wells;
// the right face is the rock the cut leaves standing. The drop is drafted on the cut: gold hatching for the water the
// pumping takes, a dotted line for the high end of the likely range. Every number comes from the engine's result.
//
//   const block = mountBlock(host, { onWell, onRead, onDepth, onMove, depthAsked });   depthAsked(): the well's depth last asked for
//   block.paint({ site, result, curve, day, view, bearing, half, selected, pinned, keyTop, room, checkMile, towns });
//   block.info  ->  { across_mi, exag, ve, from, to, field }   for the words under the figure
//
// view "cut" draws the block at an angle (the cutaway); "front" draws the cut face alone, straight on.
// Drawn at the figure's own width in pixels, so every word is set at its true size on screen.
import { layersAt, LOOSE } from "../../engine/column.js";
import { placeAlong, feetFrom } from "../../engine/site.js";
import { makeField, fieldDrops, reachNeeded } from "../../engine/drawdown.js";
import { whole, feet, feetShort, miles, mileWords, safe, bearingWord, countyLabel } from "../lib/format.js";
import { layerName, UNIT_ORDER } from "../lib/rocks.js";
import { wallTicks } from "../lib/symbols.js";
import { readCurve, ringsFor } from "./block.js";
import { put } from "../lib/put.js";
import { pinnedDrop } from "./sheet-math.js";
import { wellNote } from "./plan.js";
import { rangeless } from "./findings.js";
import { INK, INK2, PAPER_HI, RED, HYDRO, TAKEN, TAKEN_FILL, HIGH_FILL, rockInk, patterns, hatch, stipple, line, smooth, arrow, label, wellSymbol, pumpSymbol, wellFill, textWidth, SANS, touches } from "./engrave.js";

export const HALVES = [1, 2.5, 5, 10];                  // miles from the well to each end of the cut
const NICE = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000];
const STEPS = 40, SIDE_STEPS = 20;                      // stations along the cut, and along the right face
const LEAST_FACE = 200;                                 // the cut is never drawn less tall than this, in pixels
const LEAN_X = 0.5185, LEAN_Y = -0.2778;                // the receding side, per mile of depth into the block, as parts of a mile across (D1: 14 and -7.5 against 27)
const rad = (d) => d * Math.PI / 180, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), f1 = (v) => v.toFixed(1);
const cap1 = (t) => t.charAt(0).toUpperCase() + t.slice(1);

// ---- the ground: measured once per place, direction and size --------------------------------------------------

/** Miles along the cut (x) and toward the back of the block (y) of a point; the back is to the left of the cut's direction. */
export function toCut(G, lat, lon) {
  const f = feetFrom(G.point, { lat, lon }), e = f.x / 5280, n = f.y / 5280, b = rad(G.bearing);
  return [e * Math.sin(b) + n * Math.cos(b), -e * Math.cos(b) + n * Math.sin(b)];
}
/** The point at x miles along the cut and y miles toward the back. */
export const fromCut = (G, x, y) => placeAlong(placeAlong(G.point, x, G.bearing), y, G.bearing - 90);

/**
 * The rock along a line, as elevations: the same reading as the engine's sectionAt (engine/column.js), for a line of any
 * length that need not pass through the well. A rock missing at a station is null there. Drift above and below
 * buried-valley sand is one band behind the sand, as in sectionAt.
 */
function rockAlong(site, start, bearing, steps, step, bedrock) {
  const mi = [], ground = [], units = {};
  for (let i = 0; i <= steps; i++) {
    const spot = placeAlong(start, i * step, bearing), found = layersAt(site, spot.lat, spot.lon, bedrock?.at === i ? bedrock.ft : null);
    mi.push(i * step); ground.push(found ? found.ground_ft : null);
    for (const { code, top, bot } of found?.layers ?? []) {
      const u = (units[code] ??= { top: Array(steps + 1).fill(null), bot: Array(steps + 1).fill(null) });
      if (u.top[i] === null) u.top[i] = found.ground_ft - top;
      u.bot[i] = code === "PCB" ? -Infinity : found.ground_ft - bot;          // basement rock has no bottom: it reaches the floor of the block, set below
    }
  }
  return { mi, ground, units };
}

/** How deep the block goes: through the well and its aquifer, and to the basement when that is not much deeper. Where the
    land is rough, deeper still, so hills and valleys do not tower over the rock (relief = feet from the lowest to the highest ground). */
function floorDepth(result, relief = 0) {
  const need = Math.max(result.scenario.depth_ft, result.well.aquifer_bot_ft ?? 0), last = result.column.at(-1)?.bot_ft ?? need;
  return Math.max(200, need * 1.12, Math.min(last + 20, Math.max(need * 1.5, relief * 1.45)));
}
/** A line of rock with every bed cut at the floor of the block. Beds wholly below it drop out. */
function floorAt(run, floorE) {
  const cut = (list) => list.map((v) => (v === null ? null : Math.max(v, floorE)));
  return { ...run, units: Object.fromEntries(Object.entries(run.units).map(([code, u]) => [code, { top: cut(u.top), bot: cut(u.bot) }])) };
}

let lastLines = { key: "" };
/** The rock along the cut and along the right face, and the rivers turned to the cut. They do not depend on the well's depth, so the last ones are kept. */
function linesOf(site, { point, bearing, half }, bedrock_ft) {
  const key = [bearing, half, bedrock_ft].join();
  if (lastLines.site === site && lastLines.key === key) return lastLines;
  const step = 2 * half / STEPS, front = rockAlong(site, placeAlong(point, half, bearing + 180), bearing, STEPS, step, bedrock_ft === null ? null : { at: STEPS / 2, ft: bedrock_ft });
  front.mi = front.mi.map((m) => m - half);
  const side = rockAlong(site, placeAlong(point, half, bearing), bearing - 90, SIDE_STEPS, half / SIDE_STEPS, null);
  // The engine's site files hold the rivers near the well as lines of longitude and latitude.
  const rivers = (site.streams ?? []).map((s) => ({ name: s.name, order: s.order ?? 3, lines: (s.lines ?? []).map((ln) => ln.map(([lon, lat]) => toCut({ point, bearing }, lat, lon))) }));
  return (lastLines = { site, key, front, side, rivers });
}

/** Measures the ground for one place, direction and size. */
function groundOf(site, result, { bearing, half }) {
  const point = site.point, groundFt = result.place.ground_ft, G = { point, bearing, half, groundFt }, { front, side, rivers } = linesOf(site, G, result.scenario.bedrock_ft);
  const known = [...front.ground, ...side.ground].filter((v) => v !== null);
  G.highest = known.length ? Math.max(...known, groundFt) : groundFt;
  G.deep = floorDepth(result, G.highest - Math.min(...known, groundFt)); G.floorE = groundFt - G.deep;
  G.front = floorAt(front, G.floorE); G.side = floorAt(side, G.floorE); G.rivers = rivers;
  G.walls = (result.method?.boundaries ?? []).filter((b) => b.kind === "wall").map((b) => wallLine(G, b));
  return G;
}
/** A valley wall as a straight line in cut miles: its nearest point, running along its direction. */
function wallLine(G, b) {
  const d = b.distance_ft / 5280, t = rad(b.toward_deg), r = rad(b.runs_deg), e = d * Math.sin(t), n = d * Math.cos(t), s = rad(G.bearing);
  const turn = (E, N) => [E * Math.sin(s) + N * Math.cos(s), -E * Math.cos(s) + N * Math.sin(s)], L = G.half * 3;
  return { name: b.name, a: turn(e - L * Math.sin(r), n - L * Math.cos(r)), b: turn(e + L * Math.sin(r), n + L * Math.cos(r)) };
}

/** Feet of rock one foot of drop is drawn as: a round number that shows the cone without letting it run out of the cut. Kept steady while numbers change. */
/** curve: the drop drawn (the run the screen leads with); the result's own profile when none is given. */
export function fitExag(G, result, before, curve = null) {
  const line = curve ?? result.profile, level = G.groundFt - result.well.static_ft, room = Math.max(20, level - G.floorE), near = readCurve(line.mi, line.p50, G.half * 0.1);
  if (!(near > 0)) return before ?? 1;
  if (before && near * before / room > 0.12 && near * before / room < 0.7) return before;
  const want = 0.35 * room / near; return [...NICE].reverse().find((v) => v <= want) ?? 1;
}

// ---- where things stand on the figure ----------------------------------------------------------------------------

/**
 * Scales and positions for one width, view and the room kept above the key. room = the height the window leaves for the
 * whole figure: the cut is drawn at the width's own height, and less tall when that would run past the bottom of the
 * window (never under LEAST_FACE, so the rock stays readable in a very low window, which then scrolls).
 */
function frame(G, { W, view, keyTop, narrow, room = Infinity }) {
  const cut = view === "cut", keyW = narrow ? 0 : clamp(W * 0.27, 232, 266), x0 = narrow ? 14 : 24, right = W - keyW - (narrow ? 14 : 22);
  const SX = (right - x0) / (2 * G.half + (cut ? LEAN_X * G.half : 0)), OX = cut ? LEAN_X * SX : 0, OY = cut ? LEAN_Y * SX : 0, top = G.highest + (G.highest - G.floorE) * 0.02;
  const F = { W, view, cut, narrow, keyW, x0, SX, OX, OY, SZ: 1, top, y0: 0, half: G.half };
  F.X = (mi) => x0 + (mi + G.half) * SX; F.Y = (e) => F.y0 + (top - e) * F.SZ;
  // The land on top of the block is drawn as a plane through its edges: the cut's own ground line at the front, a straight
  // back edge, so wells, rivers and rings sit on it, not above or below it, even where the cut's ground rises or falls.
  const at = (list, i) => list[clamp(i, 0, list.length - 1)] ?? G.groundFt;
  const front = (x) => { const t = (x + G.half) / (2 * G.half) * STEPS, i = Math.floor(t); return at(G.front.ground, i) + (at(G.front.ground, i + 1) - at(G.front.ground, i)) * (t - i); };
  const back = (x) => at(G.front.ground, 0) + (at(G.side.ground, SIDE_STEPS) - at(G.front.ground, 0)) * (x + G.half) / (2 * G.half);
  F.landE = (x, y) => front(x) + clamp(y / G.half, 0, 1) * (back(x) - front(x));
  F.P = (x, y, e = F.landE(x, y)) => [F.X(x) + y * OX, F.Y(e) + y * OY];
  /** Sets the figure up with a cut faceH pixels tall. */
  const setTall = (faceH) => {
    F.SZ = faceH / (top - G.floorE); F.y0 = 0;
    // Room above: the land rising behind the cut, the label over the well, and the box beside the figure (keyTop).
    const groundY = F.Y(G.groundFt), tops = [groundY - (cut ? 72 : 48)];
    if (cut) { G.side.ground.forEach((g, i) => g !== null && tops.push(F.Y(g) + G.side.mi[i] * OY - 6)); tops.push(F.Y(G.front.ground[0] ?? G.groundFt) + G.half * OY - 6); }
    F.y0 = Math.max(6 - Math.min(...tops), narrow ? 0 : (keyTop ?? 0) + 34 - groundY);
    F.H = Math.ceil(F.Y(G.floorE) + (narrow ? 44 : 48));
  };
  let faceH = clamp(W * (cut ? 0.34 : 0.4), narrow ? 200 : 230, cut ? 370 : 420); setTall(faceH);
  // The land and the labels above the cut do not shrink in step with it, so the height is found in a few passes.
  for (let pass = 0; pass < 4 && F.H > room && faceH > LEAST_FACE; pass++) { faceH = Math.max(LEAST_FACE, faceH - (F.H - room)); setTall(faceH); }
  F.ve = F.SZ / (SX / 5280);
  return F;
}

// ---- the parts that change only with the ground ----------------------------------------------------------------

/** A bed as runs of stations where it is there, each a closed shape with its top line. */
function bedShapes(run, half, xf, yf, pinch) {
  const out = [];
  for (const [code, u] of Object.entries(run.units)) {
    let at = [];
    const close = () => {
      if (!at.length) return;
      const a = at[0], b = at.at(-1), ma = (a[1] + a[2]) / 2, mb = (b[1] + b[2]) / 2;
      const top = [[a[0] - half, pinch ? ma : a[1]], ...at.map((s) => [s[0], s[1]]), [b[0] + half, pinch ? mb : b[1]]];
      const bot = [[a[0] - half, pinch ? ma : a[2]], ...at.map((s) => [s[0], s[2]]), [b[0] + half, pinch ? mb : b[2]]];
      const pts = [...top.map(([m, e]) => [xf(m), yf(m, e)]), ...bot.reverse().map(([m, e]) => [xf(m), yf(m, e)])];
      out.push({ code, d: line(pts, true), top: top.map(([m, e]) => [xf(m), yf(m, e)]) }); at = [];
    };
    run.mi.forEach((m, i) => { const t = u.top[i], b = u.bot[i]; if (t !== null && b !== null && t > b + 0.5) at.push([m, t, b]); else close(); });
    close();
  }
  return out.sort((p, q) => UNIT_ORDER.indexOf(p.code) - UNIT_ORDER.indexOf(q.code));
}

/** Land, faces and outlines: everything drawn under the water and the words. */
function drawGround(G, F, id) {
  const codes = [...new Set([...Object.keys(G.front.units), ...Object.keys(G.side.units)])], half = G.half, out = [];
  out.push(`<defs>${patterns(id + "b", codes)}${patterns(id + "s", codes, { opacity: 0.42 })}${hatch(id + "taken", TAKEN, { gap: 4.2, width: 1.1 })}${hatch(id + "shade", INK, { gap: 3.2, width: 0.5, angle: -35, opacity: 0.33 })}${stipple(id + "stip")}`
    + `<clipPath id="${id}front"><rect x="${f1(F.X(-half))}" y="0" width="${f1(2 * half * F.SX)}" height="${f1(F.Y(G.floorE))}"/></clipPath></defs>`);
  const frontGround = G.front.mi.map((m, i) => [F.X(m), F.Y(G.front.ground[i] ?? G.groundFt)]);
  if (F.cut) {
    // The land behind the cut, as a small engraved map on the top of the block.
    const backTop = G.side.mi.map((m, i) => [F.X(half) + m * F.OX, F.Y(G.side.ground[i] ?? G.groundFt) + m * F.OY]);
    const plane = [...frontGround, ...backTop.slice(1), [frontGround[0][0] + half * F.OX, frontGround[0][1] + half * F.OY]], pd = line(plane, true);
    out.push(`<path d="${pd}" fill="${PAPER_HI}"/><path d="${pd}" fill="url(#${id}stip)"/><clipPath id="${id}plane"><path d="${pd}"/></clipPath><g clip-path="url(#${id}plane)">`);
    for (const r of G.rivers) for (const ln of r.lines) {
      const pts = ln.filter(([x, y]) => Math.abs(x) < half * 1.06 && y > -half * 0.03 && y < half * 1.06).map(([x, y]) => F.P(x, y));
      if (pts.length > 1) out.push(`<path d="${line(pts)}" fill="none" stroke="${HYDRO}" stroke-width="${r.order >= 6 ? 1.8 : r.order >= 5 ? 1.4 : 1}" stroke-linejoin="round"/>`);
    }
    for (const w of G.walls) out.push(`<path d="${wallTicks(...F.P(...w.a), ...F.P(...w.b), 1, 8, 5)}" fill="none" stroke="${INK}" stroke-width="1"/>`);
    ringsFor(half).forEach((r, i, all) => { const arc = Array.from({ length: 61 }, (_, k) => F.P(r * Math.cos(k * Math.PI / 60), r * Math.sin(k * Math.PI / 60))); out.push(`<path d="${line(arc)}" fill="none" stroke="${INK}" stroke-width=".9"${i === all.length - 1 ? ' stroke-dasharray="4 3"' : ""}/>`); });
    out.push("</g>");
    // The face the cut leaves standing at the right, shaded as an engraver shades the side away from the light.
    const rf = [...backTop, [F.X(half) + half * F.OX, F.Y(G.floorE) + half * F.OY], [F.X(half), F.Y(G.floorE)]], rfd = line(rf, true);
    out.push(`<clipPath id="${id}side"><path d="${rfd}"/></clipPath><g clip-path="url(#${id}side)">`);          // the beds are drawn half a step past each end, so none shows a gap there
    for (const s of bedShapes(G.side, half / SIDE_STEPS / 2, (m) => F.X(half) + m * F.OX, (m, e) => F.Y(e) + m * F.OY, true)) out.push(`<path d="${s.d}" fill="${rockInk(s.code).fill}" stroke="${rockInk(s.code).fill}" stroke-width=".5"/><path d="${s.d}" fill="url(#${id}s-${s.code})"/>`);
    out.push(`</g><path d="${rfd}" fill="url(#${id}shade)"/><path d="${rfd}" fill="none" stroke="${INK}" stroke-width="1.2" stroke-linejoin="round"/><path d="${pd}" fill="none" stroke="${INK}" stroke-width="1.2" stroke-linejoin="round"/>`);
  }
  // The front face: the section through the well.
  out.push(`<g clip-path="url(#${id}front)">`);
  const shapes = bedShapes(G.front, half / STEPS, F.X, (m, e) => F.Y(e), false);
  for (const s of shapes) out.push(`<path d="${s.d}" fill="${rockInk(s.code).fill}" stroke="${rockInk(s.code).fill}" stroke-width=".5"/><path d="${s.d}" fill="url(#${id}b-${s.code})"/>`);
  for (const s of shapes) if (!["SOIL", "ALV", "SEL"].includes(s.code)) out.push(`<path d="${line(s.top)}" fill="none" stroke="${INK}" stroke-width=".7" stroke-opacity=".75"/>`);
  out.push("</g>");
  return out.join("");
}

/** Outlines and the distance scale: drawn over the water. */
function drawFrame(G, F) {
  const half = G.half, out = [], frontGround = G.front.mi.map((m, i) => [F.X(m), F.Y(G.front.ground[i] ?? G.groundFt)]), floor = F.Y(G.floorE);
  out.push(`<path d="${line(frontGround)}" fill="none" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/>`);
  out.push(`<path d="M${f1(F.X(-half))} ${f1(frontGround[0][1])}V${f1(floor)}H${f1(F.X(half))}V${f1(frontGround.at(-1)[1])}" fill="none" stroke="${INK}" stroke-width="1.3"/>`);
  const marks = [...new Set([half, ...ringsFor(half)])].sort((a, b) => a - b), by = floor + 18;
  for (const m of [...marks.map((v) => -v), 0, ...marks]) {
    const end = Math.abs(m) === half, t = m === 0 ? "Well" : `${miles(Math.abs(m))}${end ? " mi" : ""}`;
    out.push(`<path d="M${f1(F.X(m))} ${f1(floor)}v6" stroke="${INK}" stroke-width=".9"/>${label(F.X(m), by + 4, t, "bk-s", { anchor: end ? (m < 0 ? "start" : "end") : "middle", halo: false })}`);
  }
  out.push(label(F.X(-half), by + 21, cap1(bearingWord(G.bearing + 180)), "bk-s", { halo: false }) + label(F.X(half), by + 21, cap1(bearingWord(G.bearing)), "bk-s", { anchor: "end", halo: false }));
  return out.join("");
}

// ---- the parts that change with every answer -----------------------------------------------------------------------

/** Distances along the cut where the drop is drafted: close together near the well, where the cone is steep. */
function spots(half) {
  const out = []; for (let k = 1; k <= 100; k++) out.push(half * k / 100);
  return [half * 0.005, half * 0.012, half * 0.025, ...out].sort((a, b) => a - b);
}

/** The drop in feet at every drafted spot on each side of the well: from the curve, or from the field where a river, wall or second well makes it differ by direction. */
function dropsAlong(G, result, curve, field, day) {
  const xs = spots(G.half), most = result.well.most_it_can_fall_ft ?? Infinity, keep = (v) => clamp(v || 0, 0, most);
  // Day 0 of the film: nothing has pumped yet, so there is no drop (the engine asks for a day above zero).
  if (day !== null && !(day > 0)) { const flat = xs.map(() => 0); return { xs, west: flat, east: flat }; }
  if (field) {
    const list = fieldDrops(field.field, field.aquifer, day ?? result.scenario.days), n = xs.length;
    return { xs, west: xs.map((_, i) => keep(list[i])), east: xs.map((_, i) => keep(list[n + i])) };
  }
  const one = xs.map((x) => keep(readCurve(curve.mi, curve.p50, x))); return { xs, west: one, east: one };
}
/** The drop at a distance between two drafted spots: straight from one to the next, so the pointer reads the line that is drawn. */
function dropAt(xs, list, mi) {
  const i = xs.findIndex((v) => v >= mi); if (i <= 0) return list[i < 0 ? list.length - 1 : 0];
  return list[i - 1] + (list[i] - list[i - 1]) * (mi - xs[i - 1]) / (xs[i] - xs[i - 1]);
}
/** Sets up the drop field along the cut when a river, valley wall or second well makes the drop differ by direction. */
/** aquifer: the values the drop is worked out with; the statewide map's middle values unless the screen leads with another run. */
function fieldFor(G, result, aquifer = null) {
  const lines = result.method.boundaries, others = result.scenario.others;
  if (result.still || (!lines.length && !others.length)) return null;
  const xs = spots(G.half), receptors = [...xs.map((x) => -x), ...xs].map((x) => { const f = feetFrom(G.point, fromCut(G, x, 0)); return { x: f.x, y: f.y }; });
  // draw_lines puts the river at the middle state of its bed; without them the river counts at its mapped distance (as js/site/block.js does).
  const boundaries = result.method.draw_lines ?? lines.map((l) => ({ kind: l.kind, x: l.distance_ft * Math.sin(rad(l.toward_deg)), y: l.distance_ft * Math.cos(rad(l.toward_deg)), bearing_deg: l.runs_deg }));
  const values = aquifer ?? { T: result.values.T.p50, S: result.values.S.p50, leakance: result.values.leakance?.p50 ?? 0 }, days = result.scenario.days;
  const wells = [{ x: 0, y: 0, gpm: result.scenario.rate_gpd / 1440 }, ...others.map((o) => ({ ...feetFrom(G.point, o), gpm: o.rate_gpd / 1440 }))].map((w) => ({ ...w, startDay: 0, stopDay: days }));
  try { return { field: makeField({ wells, receptors, boundaries, reachFt: reachNeeded([values], 2 * days) }), aquifer: values }; }
  catch (error) { console.warn("The cut is drawn the same in every direction:", error.message); return null; }
}

/** The cone of depression, drafted: the water taken in gold hatching, the high end dotted, the level before pumping dashed. ghost(bearing, miles) = the pinned answer's drop, or null. */
function drawWater(G, F, result, drops, { range, curve, ghost, id }) {
  const out = [], level = G.groundFt - result.well.static_ft, yl = F.Y(level), floor = F.Y(G.floorE) - 1, k = F.exag * F.SZ;
  const at = (x, d) => [F.X(x), Math.min(yl + d * k, floor)];
  out.push(`<g clip-path="url(#${id}front)">`);
  for (const [sgn, list] of [[-1, drops.west], [1, drops.east]]) {
    const side = drops.xs.map((x, i) => at(sgn * x, list[i])), ordered = sgn < 0 ? [...side].reverse() : side;
    if (range) {
      const high = drops.xs.map((x) => at(sgn * x, readCurve(curve.mi, curve.p90, x))), hi = sgn < 0 ? [...high].reverse() : high;
      out.push(`<path d="${line([...ordered, ...[...hi].reverse()], true)}" fill="${HIGH_FILL}" fill-opacity=".3"/><path d="${smooth(hi)}" fill="none" stroke="${INK}" stroke-width="1" stroke-dasharray="1.2 2.6" stroke-linecap="round"/>`);
    }
    const taken = [...ordered, [ordered.at(-1)[0], yl], [ordered[0][0], yl]];
    out.push(`<path d="${line(taken, true)}" fill="${TAKEN_FILL}"/><path d="${line(taken, true)}" fill="url(#${id}taken)"/><path d="${smooth(ordered)}" fill="none" stroke="${INK}" stroke-width="1.7"/>`);
    if (ghost) { const g = drops.xs.map((x) => at(sgn * x, ghost(G.bearing + (sgn < 0 ? 180 : 0), x))); out.push(`<path d="${smooth(sgn < 0 ? g.reverse() : g)}" fill="none" stroke="${INK2}" stroke-width="1.3" stroke-dasharray="6 3"/>`); }
  }
  out.push(`<path d="M${f1(F.X(-G.half))} ${f1(yl)}H${f1(F.X(G.half))}" stroke="${HYDRO}" stroke-width="1.5" stroke-dasharray="8 4"/></g>`);
  return { svg: out.join(""), yl, at };
}

/** Neighbor wells on the land, and those close to the cut hanging at their true depth on the face. */
function drawNeighbors(G, F, result, selected, dropOf) {
  const out = [], limit = result.scenario.limit_ft, near = G.half * 0.1, groundAt = (x) => { const i = clamp(Math.round((x + G.half) / (2 * G.half) * STEPS), 0, STEPS); return G.front.ground[i] ?? G.groundFt; };
  const list = [...result.neighbors].sort((a, b) => !!a.drop - !!b.drop || (a.id === selected) - (b.id === selected));
  for (const n of list) {
    const [x, y] = toCut(G, n.lat, n.lon), fill = n.id === selected ? "#F1D38A" : wellFill(n, limit, dropOf(n)), r = n.drop ? 3 : 2.6, tag = ` data-id="${safe(n.id)}"`;
    if (Math.abs(x) > G.half) continue;
    if (F.cut && y > G.half * 0.015 && y < G.half) { const [px, py] = F.P(x, y); out.push(`<g class="nb"${tag}>${wellSymbol(n.kind, px, py, { r, fill, width: n.id === selected ? 1.8 : 0.9 })}</g>`); }
    if (Math.abs(y) <= near && n.depth_ft) {
      const gx = F.X(x), gy = F.Y(groundAt(x)), bottom = Math.min(F.Y(groundAt(x) - n.depth_ft), F.Y(G.floorE));
      out.push(`<g class="nb"${tag}><path d="M${f1(gx)} ${f1(gy)}V${f1(bottom)}" stroke="${INK}" stroke-width="${n.id === selected ? 2 : 1.1}"/>${wellSymbol(n.kind, gx, gy - 5, { r: 2.8, fill, width: 0.9 })}</g>`);
    }
  }
  for (const o of result.scenario.others ?? []) { const [x, y] = toCut(G, o.lat, o.lon); if (F.cut && Math.abs(x) <= G.half && y > 0 && y < G.half) out.push(pumpSymbol(...F.P(x, y), 0.55)); }
  return out.join("");
}

/** The pumping well: casing to the top of the open rock, open hole below, the pump at the top. */
function drawWell(G, F, result) {
  const s = result.scenario, w = result.well, wx = F.X(0), wg = F.Y(G.groundFt), floor = F.Y(G.floorE) - 2;
  const wc = Math.min(F.Y(G.groundFt - Math.min(w.open_from_ft, s.depth_ft)), floor), wb = Math.min(F.Y(G.groundFt - s.depth_ft), floor);
  return { wx, wg, wc, wb, svg: `<rect x="${f1(wx - 3.2)}" y="${f1(wg)}" width="6.4" height="${f1(wb - wg)}" fill="${PAPER_HI}"/>`
    + `<path d="M${f1(wx - 3.2)} ${f1(wg)}V${f1(wc)}M${f1(wx + 3.2)} ${f1(wg)}V${f1(wc)}" stroke="${INK}" stroke-width="1.4"/>`
    + `<path d="M${f1(wx - 3.2)} ${f1(wc)}V${f1(wb)}M${f1(wx + 3.2)} ${f1(wc)}V${f1(wb)}" stroke="${RED}" stroke-width="1.6" stroke-dasharray="4 2.4"/><path d="M${f1(wx - 3.2)} ${f1(wb)}H${f1(wx + 3.2)}" stroke="${RED}" stroke-width="1.6"/>`
    + `<path d="M${f1(wx - 7)} ${f1(wg - 2)}h14v-7h-14z" fill="${INK}"/>${pumpSymbol(wx, wg - 22, 0.78)}` };
}

/** The rock at the well on the block's own depth scale, with its names spread so none touch. */
function drawColumn(G, F, result) {
  if (F.narrow) return "";
  const out = [], w = result.well, s = result.scenario, layers = result.column.filter((c) => (c.code !== "SOIL" || c.bot_ft - c.top_ft > 8) && c.top_ft < G.deep);          // only the rock the block reaches
  const cx = Math.round(F.W - F.keyW + 6), cw = 20, floor = F.Y(G.floorE), y = (ft) => Math.min(F.Y(G.groundFt - ft), floor);
  for (const c of layers) { const a = y(c.top_ft), b = y(c.bot_ft); if (b - a < 0.3) continue; out.push(`<rect x="${cx}" y="${f1(a)}" width="${cw}" height="${f1(b - a)}" fill="${rockInk(c.code).fill}"/><rect x="${cx}" y="${f1(a)}" width="${cw}" height="${f1(b - a)}" fill="url(#${F.id}b-${c.code})"/><path d="M${cx} ${f1(a)}h${cw}" stroke="${INK}" stroke-width=".8"/>`); }
  const ct = y(layers[0]?.top_ft ?? 0), cb = y(layers.at(-1)?.bot_ft ?? 0), o0 = y(Math.min(w.open_from_ft, s.depth_ft)), o1 = y(s.depth_ft);
  out.push(`<rect x="${cx}" y="${f1(ct)}" width="${cw}" height="${f1(cb - ct)}" fill="none" stroke="${INK}" stroke-width="1.1"/><path d="M${cx - 4} ${f1(o0)}h-4V${f1(o1)}h4" fill="none" stroke="${RED}" stroke-width="1.6"/>`);
  out.push(label(cx + cw / 2, ct - 10, "At your well", "bk-s", { anchor: "middle", halo: false }));
  // Spread the names so no two touch, then draw elbows from each band to its name.
  // 30 px apart, or closer (never under 26, two lines of words) when a less tall figure has many layers.
  const gap = clamp((F.H - 26 - ct) / Math.max(1, layers.length - 1), 26, 30), want = layers.map((c) => (y(c.top_ft) + y(c.bot_ft)) / 2), ys = [...want];
  for (let pass = 0; pass < 200; pass++) {
    for (let i = 1; i < ys.length; i++) if (ys[i] - ys[i - 1] < gap) { const push = (gap - (ys[i] - ys[i - 1])) / 2; ys[i] += push; ys[i - 1] -= push; }
    for (let i = 0; i < ys.length; i++) ys[i] = clamp(ys[i], ct + 4, Math.max(ct + 4, F.H - 22));
  }
  const kx = cx + cw + 30;
  layers.forEach((c, i) => {
    const open = c.bot_ft > w.open_from_ft && c.top_ft < s.depth_ft, words = `${whole(c.top_ft)} to ${whole(c.bot_ft)} ft${open ? ", open to your well" : ""}`;
    out.push(`<path d="M${cx + cw} ${f1(want[i])}H${cx + cw + 8}L${kx - 8} ${f1(ys[i] - 4)}H${kx - 3}" fill="none" stroke="${INK}" stroke-width=".8"/>${label(kx, ys[i] - 1, layerName(c), "key-n", { halo: false })}${label(kx, ys[i] + 12, words, "key-d" + (open ? " open" : ""), { halo: false })}`);
  });
  return out.join("");
}

/** Words on the figure, each placed clear of the others, with a leader drawn from the point it names. worstLine: the name of the dotted line when the county run leads (js/site/lead.js lowTName). */
function drawWords(G, F, result, water, well, drops, { range, curve, checkMile, field, worstLine = null }) {
  const out = [], taken = [], s = result.scenario, w = result.well, half = G.half, faceL = F.X(-half) + 4, faceR = F.X(half) - 4, floor = F.Y(G.floorE) - 4;
  const box = (x, y, text, font, anchor) => { const wd = textWidth(text, font); return { x: anchor === "end" ? x - wd : anchor === "middle" ? x - wd / 2 : x, y: y - 11, w: wd, h: 15 }; };
  const free = (b) => !taken.some((t) => touches(t, b)) && b.x >= faceL && b.x + b.w <= faceR && b.y + b.h <= floor;          // words on the cut stay on the cut
  // The well's name, up and to the left of the pump.
  // The well's name, up and to the left of the pump; to the right when the left has no room (a narrow screen).
  // On a phone a long county name has room on neither side: the caption under the figure still gives it.
  const county = countyLabel(result.place.county), long = `Your well, ${county}`, wide = textWidth(long, `650 13px ${SANS}`), name = county && (well.wx - 46 - wide >= 4 || well.wx + 46 + wide <= F.W - 4) ? long : "Your well", ly = well.wg - (F.cut ? 64 : 40);
  const right = well.wx - 46 - textWidth(name, `650 13px ${SANS}`) < 4, sign = right ? 1 : -1, lx = well.wx + sign * 40;
  out.push(`<path d="M${f1(well.wx + sign * 7)} ${f1(well.wg - 27)}L${f1(lx - sign * 4)} ${f1(ly + 4)}H${f1(lx + sign * 2)}" fill="none" stroke="${INK}" stroke-width=".9"/>${label(lx + sign * 6, ly + 8, name, "bk-l", { anchor: right ? "start" : "end" })}`);
  taken.push(box(lx + sign * 6, ly + 8, name, `650 13px ${SANS}`, right ? "start" : "end"), { x: well.wx - 10, y: well.wg - 34, w: 20, h: 34 });
  // The level before pumping.
  const before = `Water before pumping, ${w.static_ft > 0 ? `${whole(w.static_ft)} ft down` : "at the ground"}`;
  const edgeY = F.Y(G.front.ground[0] ?? G.groundFt), by = water.yl - 6 - 12 < edgeY + 2 ? water.yl + 15 : water.yl - 6;          // under the line when the water stands close to the ground
  out.push(label(F.X(-half) + 6, by, before, "bk-s")); taken.push(box(F.X(-half) + 6, by, before, `500 12px ${SANS}`, "start"));
  // Where the well is open to the rock, pointed at from the left, below the cone.
  const openFrom = Math.min(w.open_from_ft, s.depth_ft), ox = F.X(-0.34 * half), cone = water.at(-0.34 * half, drops.west[Math.round(drops.xs.length * 0.34)] ?? 0)[1];
  let oy = Math.max(F.Y(G.groundFt - (openFrom + s.depth_ft) / 2), cone + 26); oy = Math.min(oy, floor - 16);
  const o1 = LOOSE.includes(w.unit) ? "Screened in the sand" : "Open to the rock", o2 = `${whole(openFrom)} to ${whole(s.depth_ft)} ft deep`;
  out.push(arrow(ox + 6, oy, well.wx - 5, oy) + label(ox, oy - 4, o1, "bk-l", { anchor: "end" }) + label(ox, oy + 11, o2, "bk-s", { anchor: "end" }));
  taken.push(box(ox, oy - 4, o1, `650 13px ${SANS}`, "end"), box(ox, oy + 11, o2, `500 12px ${SANS}`, "end"));
  // The high end of the range, when it is drawn.
  if (range) {
    const hx = -0.16 * half, hy = water.at(hx, readCurve(curve.mi, curve.p90, -hx))[1], tx = F.X(-0.4 * half) - 4, t = worstLine || "High end of the range", b = box(tx, hy + 40, t, `500 12px ${SANS}`, "end");
    if (hy < floor - 30 && free(b)) { out.push(arrow(F.X(-0.4 * half), hy + 30, F.X(hx) - 2, hy + 3) + label(tx, hy + 40, t, "bk-s", { anchor: "end" })); taken.push(b); }
  }
  // The drop read at each ring, and at the reader's own distance. Not with a field: the drop there differs by direction.
  if (!field && !result.still) {
    const read = [...new Set([...ringsFor(half), ...(checkMile <= half ? [checkMile] : [])])].sort((a, b) => a - b);
    for (const mi of read) {
      const v = readCurve(curve.mi, curve.p50, mi), [px, py] = water.at(mi, v), key = Math.abs(mi - checkMile) < 1e-6, cls = "bk-c" + (key ? " key" : ""), font = key ? `750 14.5px ${SANS}` : `650 12.5px ${SANS}`, t = `${miles(mi)} mi: ${feetShort(v)} ft`;
      let placed = null;
      for (const [dx, dy] of [[16, 36], [16, 54], [-16, 36], [16, 72], [-16, 54], [-16, 72], [16, 90], [-16, 90], [16, -14], [-16, -14]]) {
        const anchor = dx > 0 ? "start" : "end", b = box(px + dx, py + dy, t, font, anchor);
        if (free(b)) { placed = { dx, dy, anchor, b }; break; }
      }
      out.push(`<circle cx="${f1(px)}" cy="${f1(py)}" r="2.6" fill="${INK}"/>`);
      if (!placed) continue;
      const { dx, dy, anchor, b } = placed, tx = px + dx, ty = py + dy, ex = anchor === "start" ? b.x - 2 : b.x + b.w + 2;
      out.push((dy > 0 ? arrow(ex, ty - 13, px + Math.sign(dx) * 1.5, py + 2.5) : arrow(ex, ty + 4, px + Math.sign(dx) * 1.5, py - 2.5)) + label(tx, ty, t, cls, { anchor }));
      taken.push(b);
    }
  }
  // Valley walls on the cut, by name.
  if (field) for (const wl of G.walls) { const mid = [(wl.a[0] + wl.b[0]) / 2, (wl.a[1] + wl.b[1]) / 2]; if (F.cut && Math.abs(mid[0]) < half && mid[1] > 0 && mid[1] < half) { const [px, py] = F.P(...mid); out.push(label(px + 6, py - 6, wl.name, "bk-s")); taken.push(box(px + 6, py - 6, wl.name, `500 12px ${SANS}`, "start")); } }
  // The land behind: rings, a town or two, and which way is which.
  if (F.cut) out.push(topWords(G, F, result, taken, box));
  return out.join("");
}

/**
 * The words on the land behind the cut: each ring's distance, and the arrow that says which way is which. Each is placed
 * clear of the words already set (taken, which holds the well's label) and inside the figure, trying other spots in turn.
 * Of the clear spots the one over the fewest well pins is taken (the words have a paper halo, so a pin under one stays
 * readable); a word with no clear spot is left out rather than drawn over another word.
 */
function topWords(G, F, result, taken, box) {
  const out = [], half = G.half, font = `500 12px ${SANS}`, { pins } = F;
  const inside = (b) => b.x >= 2 && b.x + b.w <= F.W - 2 && b.y >= 2;
  const pinsUnder = (b) => pins.filter((p) => touches(p, b, 1)).length;
  /** The spot of a list with no word under it and the fewest pins, or null. */
  const pick = (spots) => {
    let best = null;
    for (const spot of spots) {
      if (!spot.boxes.every((b) => inside(b) && !taken.some((t) => touches(t, b)))) continue;
      const under = spot.boxes.reduce((n, b) => n + pinsUnder(b), 0);
      if (!best || under < best.under) best = { ...spot, under };
      if (!under) break;
    }
    return best;
  };
  for (const r of ringsFor(half).slice(0, -1)) {
    const t = `${miles(r)} mi`, spots = [62, 48, 76, 34, 90].map((deg) => {
      const [px, py] = F.P(r * Math.cos(rad(deg)), r * Math.sin(rad(deg)));
      return { svg: label(px + 3, py - 3, t, "bk-s"), boxes: [box(px + 3, py - 3, t, font, "start")] };
    });
    const got = pick(spots); if (got) { out.push(got.svg); taken.push(...got.boxes); }
  }
  // The arrow points across the cut, toward the back of the block. Its first spot is D1's, at the left of the land.
  const word = cap1(bearingWord(G.bearing - 90));
  const spots = [[-0.76, 0.34], [-0.9, 0.3], [-0.6, 0.48], [0.62, 0.34], [0.8, 0.5], [-0.42, 0.56]].map(([fx, fy]) => {
    const [ax, ay] = F.P(fx * half, fy * half), [bx, by] = F.P(fx * half, (fy + 0.34) * half);
    const line = { x: Math.min(ax, bx) - 5, y: Math.min(ay, by) - 5, w: Math.abs(bx - ax) + 10, h: Math.abs(by - ay) + 10 };
    return { svg: arrow(ax, ay, bx, by, { width: 1.3, head: 7.5 }) + label(ax + 9, ay + 3, word, "bk-s"), boxes: [line, box(ax + 9, ay + 3, word, font, "start")] };
  });
  const got = pick(spots); if (got) { out.push(got.svg); taken.push(...got.boxes); }
  return out.join("");
}

/** Boxes round the well pins drawn on the land behind the cut (drawNeighbors), so words can keep off them. */
function pinBoxes(G, F, result) {
  const out = [];
  for (const n of result.neighbors) {
    const [x, y] = toCut(G, n.lat, n.lon);
    if (Math.abs(x) > G.half || !(y > G.half * 0.015 && y < G.half)) continue;
    const [px, py] = F.P(x, y); out.push({ x: px - 4, y: py - 4, w: 8, h: 8 });
  }
  return out;
}

/** Towns on the land behind the cut: the largest one or two, set clear of the well's words. */
function drawTowns(G, F, towns) {
  if (!F.cut || !towns?.length) return "";
  const out = [], seen = towns.map((t) => ({ ...t, at: toCut(G, t.lat, t.lon) })).filter((t) => Math.abs(t.at[0]) < G.half * 0.9 && t.at[1] > G.half * 0.12 && t.at[1] < G.half * 0.9).sort((a, b) => b.size - a.size).slice(0, 2);
  for (const t of seen) { const [px, py] = F.P(...t.at); out.push(`<circle cx="${f1(px)}" cy="${f1(py)}" r="2.6" fill="${PAPER_HI}" stroke="${INK}" stroke-width="1.1"/>${label(px + 6, py + 4, t.name, "bk-s")}`); }
  return out.join("");
}

// ---- the figure on the page ------------------------------------------------------------------------------------------

let made = 0;
export function mountBlock(host, { onWell = () => {}, onRead = () => {}, onDepth = () => {}, onMove = () => {}, depthAsked = () => last.result.scenario.depth_ft } = {}) {
  const id = `eb${++made}`;
  host.insertAdjacentHTML("beforeend", `<svg class="block" role="img"><g class="g-ground"></g><g class="g-water"></g><g class="g-frame"></g><g class="g-towns"></g><g class="g-wells"></g><g class="g-well"></g><g class="g-column"></g><g class="g-words"></g><g class="g-probe"></g></svg><p class="hovertip" role="status" hidden></p>`);
  const svg = host.querySelector("svg.block"), [gGround, gWater, gFrame, gTowns, gWells, gWell, gColumn, gWords, gProbe] = svg.children, tip = host.querySelector(".hovertip");
  let G = null, F = null, groundKey = "", frameKey = "", wellsKey = "", marks = new Map(), lastFills = [], exag = null, fieldKey = "", field = null, last = null, info = null;

  /** Draws the figure for a state. The ground is worked out again only when the place, direction, size or depth needs it, and the neighbor wells when one of them looks different; of the rest, only what changed is written to the page. */
  function paint(state) {
    const { site, result, curve, day, view, bearing, half, selected, pinned, keyTop, room, checkMile, towns, W, aquifer = null, worstLine = null, dropOf = (n) => n.drop?.p50 } = state; last = state;
    if (!site || !result?.ok && !result?.still) return;
    const need = Math.round(Math.max(result.scenario.depth_ft, result.well.aquifer_bot_ft ?? 0) / 10), gk = [site.point.lat, site.point.lon, bearing, half, need, result.scenario.bedrock_ft, result.place.ground_ft].join();
    if (gk !== groundKey) { if (!groundKey.startsWith(`${site.point.lat},${site.point.lon},`)) exag = null; groundKey = gk; G = groundOf(site, result, { bearing, half }); frameKey = ""; fieldKey = ""; }          // the drop scale is kept while the well deepens, so the cone does not jump
    const narrow = W < 620, fk = [gk, W, view, Math.round(keyTop ?? 0), Math.round(room ?? 0), narrow].join();
    if (fk !== frameKey) { frameKey = fk; wellsKey = ""; F = frame(G, { W, view, keyTop, narrow, room }); F.id = id; svg.setAttribute("viewBox", `0 0 ${W} ${F.H}`); svg.setAttribute("width", W); svg.setAttribute("height", F.H); gGround.innerHTML = drawGround(G, F, id); gFrame.innerHTML = drawFrame(G, F); }
    exag = fitExag(G, result, exag, curve); F.exag = exag;
    const k = JSON.stringify([gk, result.method.draw_lines ?? result.method.boundaries, aquifer ?? [result.values.T.p50, result.values.S.p50], result.scenario.days, result.scenario.rate_gpd, result.scenario.others]);
    if (k !== fieldKey) { fieldKey = k; field = fieldFor(G, result, aquifer); }
    const range = day === null && !field && !result.still && !rangeless(result), drops = dropsAlong(G, result, curve, field, day), near = pinned && Math.hypot(pinned.scenario.lat - site.point.lat, pinned.scenario.lon - site.point.lon) < 0.05 && pinned.result.ok ? pinnedDrop(pinned) : null;
    const water = drawWater(G, F, result, drops, { range, curve, ghost: near, id }), well = drawWell(G, F, result);
    put(gWater, water.svg); put(gTowns, drawTowns(G, F, towns)); put(gWell, well.svg); put(gColumn, drawColumn(G, F, result));
    paintNeighbors(result, selected, dropOf, fk);
    put(gWords, drawWords(G, F, result, water, well, drops, { range, curve, checkMile, field: !!field, worstLine }));
    F.water = water; F.well = well; F.drops = drops;
    const from = bearingWord(bearing + 180), to = bearingWord(bearing);
    svg.setAttribute("aria-label", `${view === "cut" ? "Cutaway" : "Section"} of the ground at the well, ${miles(2 * half)} miles across, cut ${from} to ${to}, with the drop in water level drawn on the cut. ${result.still ? result.headline?.answer ?? "" : `${cap1(mileWords(checkMile))} away the water drops ${feet(readCurve(curve.mi, curve.p50, checkMile))} feet.`}`);          // the number on the screen, as in 3D
    info = { across_mi: 2 * half, exag, ve: F.ve, from, to, field: !!field, range, well: { x: well.wx, bottom: well.wb, top: well.wg - 22 }, height: F.H };
  }

  /**
   * The neighbor wells. There can be hundreds, so they are drawn again only when they stand elsewhere, one is picked, or one
   * gains or loses its drop. A step of a dial, or of the film (dropOf gives the day's drop), takes some of them past the reader's number or back: those change color in place.
   */
  function paintNeighbors(result, selected, dropOf, frameKey) {
    const s = result.scenario, fills = result.neighbors.map((n) => wellFill(n, s.limit_ft, dropOf(n))), key = [frameKey, selected, s.radius_mi, JSON.stringify(s.others), result.neighbors.map((n) => (n.drop ? 1 : 0)).join("")].join("|");
    if (key !== wellsKey) {
      wellsKey = key; F.pins = pinBoxes(G, F, result); gWells.innerHTML = drawNeighbors(G, F, result, selected, dropOf); marks = new Map();
      for (const g of gWells.querySelectorAll(".nb")) marks.set(g.dataset.id, [...(marks.get(g.dataset.id) ?? []), g.lastElementChild]);          // a well can stand both on the land and on the cut
    } else result.neighbors.forEach((n, i) => { if (fills[i] !== lastFills[i] && n.id !== selected) for (const mark of marks.get(n.id) ?? []) mark.setAttribute("fill", fills[i]); });
    lastFills = fills;
  }

  // ---- reading the figure with the pointer: names of wells, and the drop anywhere on the cut ----------------------
  const neighbor = (el) => { const g = el.closest?.(".nb"); return g && last?.result.neighbors.find((n) => n.id === g.dataset.id); };
  /** Miles along the cut under the pointer, when it is on the cut face. */
  function onFace(x, y) {
    if (!F || !G) return null; const mi = (x - F.x0) / F.SX - G.half;
    return Math.abs(mi) <= G.half && y >= F.Y(G.highest) && y <= F.Y(G.floorE) ? mi : null;
  }
  const at = (e) => { const b = svg.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  function show(html, x, y) { tip.innerHTML = html; tip.hidden = false; const w = tip.offsetWidth, left = clamp(x + 14, 4, (F?.W ?? 400) - w - 4); tip.style.transform = `translate(${f1(left)}px, ${f1(Math.max(0, y - tip.offsetHeight - 12))}px)`; }
  svg.addEventListener("pointermove", (e) => {
    if (drag) return; const [x, y] = at(e), n = neighbor(e.target);
    if (n) { gProbe.innerHTML = ""; return show(wellNote(n, last.result, last.day === null ? null : { day: last.day, drop: last.dropOf(n) }), x, y); }
    const mi = onFace(x, y);
    if (mi === null || !F?.drops || last.result.still) { tip.hidden = true; gProbe.innerHTML = ""; return; }
    const list = mi < 0 ? F.drops.west : F.drops.east, d = dropAt(F.drops.xs, list, Math.abs(mi)), [px, py] = F.water.at(mi, d), way = Math.abs(mi) < 0.02 ? "" : ` ${bearingWord(mi < 0 ? G.bearing + 180 : G.bearing)}`;
    gProbe.innerHTML = `<path d="M${f1(px)} ${f1(F.water.yl)}V${f1(py)}" stroke="${INK}" stroke-width=".8" stroke-dasharray="2 2"/><circle cx="${f1(px)}" cy="${f1(py)}" r="4" fill="#F1D38A" stroke="${INK}" stroke-width="1.3"/>`;
    show(`<b>${miles(Math.abs(mi))} mi${way}: ${feetShort(d)} ft</b>. Click to read the drop here.`, x, y);
  });
  svg.addEventListener("pointerleave", () => { tip.hidden = true; gProbe.innerHTML = ""; });
  // A click names a well or reads the drop at a distance. It never moves the drawing.
  svg.addEventListener("click", (e) => {
    const n = neighbor(e.target); if (n) return onWell(n.id);
    const [x, y] = at(e), mi = onFace(x, y); if (mi !== null && Math.abs(mi) > 0.05 && !last?.result.still) onRead(Math.min(10, +Math.abs(mi).toFixed(Math.abs(mi) < 1 ? 2 : 1)));
  });

  // ---- the grips: the well bottom, pulled through the rock, and the well itself, carried across the land -------------
  host.insertAdjacentHTML("beforeend", `<button class="grip depth-grip" role="slider" aria-orientation="vertical" aria-label="Well depth in feet. Drag down through the rock, or use the arrow keys."></button><button class="grip well-grip" aria-label="Your well. Drag it across the land to move it, or use the arrow keys."></button>`);
  const bit = host.querySelector(".depth-grip"), cap = host.querySelector(".well-grip"); let drag = null, carry = null, wait = 0, steps = { x: 0, y: 0 };
  /** Puts the grips on the well, after each drawing. */
  function grips() {
    if (!info || !last?.result.ok) { bit.hidden = cap.hidden = true; return; }
    const d = last.result.scenario.depth_ft; bit.hidden = false; cap.hidden = !F.cut;
    bit.style.transform = `translate(${f1(info.well.x)}px, ${f1(info.well.bottom)}px)`; cap.style.transform = `translate(${f1(info.well.x)}px, ${f1(info.well.top)}px)`;
    bit.setAttribute("aria-valuenow", d); bit.setAttribute("aria-valuemin", 20); bit.setAttribute("aria-valuemax", 3500); bit.setAttribute("aria-valuetext", `${whole(d)} feet, in ${last.result.well.unit_name}`);
  }
  const depthStep = (d) => (d < 200 ? 5 : d < 1000 ? 10 : 25);
  bit.addEventListener("pointerdown", (e) => { bit.setPointerCapture(e.pointerId); drag = { y: e.clientY, d: last.result.scenario.depth_ft, k: 1 / F.SZ }; tip.hidden = true; });
  bit.addEventListener("pointermove", (e) => {
    if (!drag) return; const raw = drag.d + (e.clientY - drag.y) * drag.k, step = drag.k > 1.5 ? 10 : 5, d = clamp(Math.round(raw / step) * step, 20, 3500);
    const l = last.result.column.find((q) => d > q.top_ft && d <= q.bot_ft) ?? last.result.column.at(-1); show(`<b>${whole(d)} ft</b>, ${safe(layerName(l))}`, info.well.x, info.well.bottom);
    if (d !== depthAsked()) onDepth(d);          // the answer drawn can be a step behind the hand
  });
  const letGo = () => { drag = null; tip.hidden = true; };
  bit.addEventListener("pointerup", letGo); bit.addEventListener("pointercancel", letGo);
  /** With Alt, Ctrl or Cmd held a key is the browser's: Alt and the left arrow is Back, which undoes a moved well. */
  const browsers = (e) => e.altKey || e.ctrlKey || e.metaKey;
  bit.addEventListener("keydown", (e) => { const d = depthAsked(), by = depthStep(d), k = { ArrowDown: by, ArrowUp: -by, PageDown: by * 5, PageUp: -by * 5 }[e.key]; if (k && !browsers(e)) { e.preventDefault(); onDepth(clamp(d + k, 20, 3500)); } });
  /** The land under the pointer, from the top of the block. */
  const landUnder = (x, y) => {
    if (!F?.cut) return null; let e = G.groundFt, back = 0, along = 0;
    for (let k = 0; k < 4; k++) { back = (y - F.Y(e)) / F.OY; along = (x - back * F.OX - F.x0) / F.SX - G.half; e = F.landE(along, back); }          // the land is a gentle plane, so a few steps find the spot
    return Math.abs(along) <= G.half && back >= -G.half * 0.02 && back <= G.half ? fromCut(G, along, back) : null;
  };
  cap.addEventListener("pointerdown", (e) => { cap.setPointerCapture(e.pointerId); carry = { moved: 0, to: null }; cap.classList.add("carried"); });
  cap.addEventListener("pointermove", (e) => { if (!carry) return; const [x, y] = at(e), to = landUnder(x, y); carry.moved++; cap.style.transform = `translate(${f1(x)}px, ${f1(y)}px)`; if (to) { carry.to = to; cap.dataset.where = `${to.lat.toFixed(4)}, ${to.lon.toFixed(4)}`; } });
  const set = () => { cap.classList.remove("carried"); delete cap.dataset.where; const to = carry?.to; if (carry && to && carry.moved > 3) onMove(to.lat, to.lon); else grips(); carry = null; };
  cap.addEventListener("pointerup", set); cap.addEventListener("pointercancel", () => { carry = null; set(); });
  cap.addEventListener("keydown", (e) => {
    const k = { ArrowUp: ["y", 1], ArrowDown: ["y", -1], ArrowRight: ["x", 1], ArrowLeft: ["x", -1] }[e.key]; if (!k || browsers(e)) return; e.preventDefault(); steps[k[0]] += k[1] * 0.1;
    cap.dataset.where = `${Math.abs(steps.x).toFixed(1)} mi ${bearingWord(steps.x < 0 ? G.bearing + 180 : G.bearing)}, ${Math.abs(steps.y).toFixed(1)} mi ${bearingWord(steps.y < 0 ? G.bearing + 90 : G.bearing - 90)}`;
    clearTimeout(wait); wait = setTimeout(() => { const to = fromCut(G, steps.x, steps.y); steps = { x: 0, y: 0 }; delete cap.dataset.where; onMove(to.lat, to.lon); }, 550);
  });

  return {
    paint(state) { paint(state); grips(); },
    get info() { return info; },
    clear() { tip.hidden = true; gProbe.innerHTML = ""; },
    end() { clearTimeout(wait); host.replaceChildren(); }
  };
}
