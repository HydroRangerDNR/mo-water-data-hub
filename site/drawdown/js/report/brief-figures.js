// The three drawings on the one-page brief: the well down the left edge, the drop under the map at the map's own scale, and the evidence steps.
// Colors mean the same as everywhere: blue is water, pale blue the likely range, gold the pump and the water it takes, red past the reader's number.
import { ROCKS, rockPattern, layerName } from "../lib/rocks.js";
import { PUMP_MARK } from "../lib/symbols.js";
import { feetShort, whole } from "../lib/format.js";
import { text, line, svg, dropAtMile, INK, WATER, PALE, PUMP, TAKEN, TAKEN_FILL } from "./figures.js";

const HIGH = "#F4E3B4", SHEET_PAPER = "#FBF8F1";          // D1's pale gold of the high end, and the sheet's own paper
const NICE = [0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 3, 5, 8, 12, 20, 30, 45, 70, 100, 150, 250, 400, 700, 1200];
/** D1's water taken: cream with gold hatching. */
const gold = (id) => `<pattern id="${id}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="${TAKEN_FILL}"/><path d="M0 0V6" stroke="${TAKEN}" stroke-width="1.4"/></pattern>`;
const num = (v) => v.toFixed(1);

/** Breaks a name into lines short enough for the narrow column. The two longest names are hyphenated. */
function wrapped(words, most) {
  words = words.replace("Pennsylvanian", "Pennsyl- vanian").replace("Mississippian", "Missis- sippian");
  const lines = [""];
  for (const word of words.split(" ")) { const last = lines.at(-1); if (last && (last + " " + word).length > most) lines.push(word); else lines[lines.length - 1] = last ? `${last} ${word}` : word; }
  return lines;
}

/**
 * The rock under the well, drawn to scale from the land to just below the hole, as D1's slim column at the left margin of
 * the sheet: a narrow strip of rock with the well inside it, and the words beside it. Gold inside the well is how far the
 * pumping lowers the water in the well itself. W = the whole width; the strip is COLUMN wide at its left.
 */
const COLUMN = 26;
export function wellDown(r, { W = 100, H = 860, land = 40, fs = 10 }) {
  const w = r.well, depth = r.scenario.depth_ft, deep = depth * 1.06, k = (H - land) / deep, Y = (ft) => land + ft * k, x = COLUMN / 2, half = 4.5, cw = COLUMN;
  const layers = r.column.filter((c) => c.top_ft < deep && c.bot_ft > c.top_ft); let s = `<defs>${layers.map((c) => rockPattern(c.code, 12, "b-")).join("")}${gold("b-gold")}</defs>`;
  for (const c of layers) s += `<rect x="0.5" y="${num(Y(c.top_ft))}" width="${cw - 1}" height="${num((Math.min(deep, c.bot_ft) - c.top_ft) * k)}" fill="url(#b-${c.code})" stroke="${INK}" stroke-width=".8"/>`;
  s += line(0, land, cw, land, INK, 2) + `<rect x="0.5" y="${land}" width="${cw - 1}" height="${num(H - land - 0.5)}" fill="none" stroke="${INK}" stroke-width="1.2"/>`;
  // The hole: a solid casing, then the open part, with water standing in it.
  const open = Y(w.open_from_ft), end = Y(depth), wet = Y(Math.max(0, w.static_ft)), taken = Math.min(end, wet + (r.capacity?.drop_at_well_ft?.p50 ?? 0) * k);
  s += `<rect x="${x - half}" y="${land}" width="${half * 2}" height="${num(open - land)}" fill="#fff" stroke="${INK}" stroke-width="2"/>`;
  let left = `M${x - half} ${num(open)}`, right = `M${x + half} ${num(open)}`; for (let y = open, i = 0; y < end; y += 8, i++) { left += `L${num(x - half - (i % 3) * 0.8)} ${num(y)}`; right += `L${num(x + half + ((i + 1) % 3) * 0.8)} ${num(y)}`; }
  s += `<rect x="${x - half + 1}" y="${num(open)}" width="${half * 2 - 2}" height="${num(end - open)}" fill="#fff"/><rect x="${x - half + 1.4}" y="${num(wet)}" width="${half * 2 - 2.8}" height="${num(Math.max(0, end - wet - 1))}" fill="${WATER}"/>`;
  s += `<rect x="${x - half + 1.4}" y="${num(wet)}" width="${half * 2 - 2.8}" height="${num(Math.max(1.5, taken - wet - 1))}" fill="url(#b-gold)"/><path d="${left}M${x - half} ${num(end)}H${x + half}${right}" fill="none" stroke="${INK}" stroke-width="1.4"/>`;
  s += `<g transform="translate(${x} ${land - 11}) scale(1.3)">${PUMP_MARK}</g>`;
  // Words beside the strip: the well's own three levels first, then the names of the layers wherever there is room left.
  const tx = cw + 5, taken_ = [], free = (top, tall) => taken_.every((q) => top + tall + 3 < q.top || top > q.top + q.tall + 3), put = (y, lines, { move = 0, fill = INK, plain = 1 } = {}) => {
    const tall = lines.length * (fs + 2) + 3; let top = Math.min(H - tall, Math.max(land + 2, y)); for (let d = 0; !free(top, tall) && d <= move; d += 3) top = Math.min(H - tall, Math.max(land + 2, y) + d);
    if (!free(top, tall)) return; taken_.push({ top, tall });
    s += lines.map((t, i) => text(tx, top + (i + 1) * (fs + 2) - 1.5, t, { b: i < lines.length - plain, fill, size: fs })).join("");
    s += line(cw, Math.max(land, Math.min(H, y + 2)), tx - 1, top + fs * 0.6, INK, 0.8);
  };
  put(wet - 4, ["Water", `${whole(w.static_ft)} ft`], { move: 60, fill: WATER }); put(open - 4, ["Open from", `${whole(w.open_from_ft)} ft`], { move: 90 }); put(end - 22, ["Bottom", `${whole(depth)} ft`], { move: 40 });
  for (const c of layers) { const top = Y(c.top_ft), low = Math.min(H, Y(c.bot_ft)), lines = wrapped(layerName(c), 12), deep_ = c.top_ft >= 1 ? [`${whole(c.top_ft)} ft`] : [], tall = (lines.length + deep_.length) * (fs + 2) + 3; if (low - top < tall + 4) continue; for (let y = top + 3; y + tall < low; y += 6) if (free(y, tall)) { put(y, [...lines, ...deep_], { plain: deep_.length }); break; } }
  return svg(W, H, s, `The rock under the well to ${whole(deep)} feet. The well is ${whole(depth)} feet deep.`, fs).replace("<svg ", '<svg class="down" ');
}

/** Reads a curve kept on rising distances, evenly on a log scale (as js/site/block.js readCurve). */
function readAt(mi, list, at) {
  if (at <= mi[0]) return list[0];
  for (let i = 1; i < mi.length; i++) if (at <= mi[i]) return list[i - 1] + (list[i] - list[i - 1]) * Math.log(at / mi[i - 1]) / Math.log(mi[i] / mi[i - 1]);
  return list[list.length - 1];
}

/**
 * The drop seen from the side, straight under the map and at the map's own scale, so each ring on the map stands over its own
 * distance here. In D1's manner: cream with gold hatching is the water taken by the middle answer, a paler band reaches to
 * the dotted line of the high end, and the ground water that stays is left as paper.
 * mile = picture units in one mile, the same number the map uses. curve = { mi, p50, p90 }, the run the sheet leads with
 * (js/site/lead.js: the county central value and its worst case); the statewide map's profile when none is given.
 */
export function dropUnderMap(r, { W, H, mile, fs = 10, curve = null }) {
  const prof = curve ?? r.profile, read = (m, key) => readAt(prof.mi, prof[key], m);
  const top = 17, mid = W / 2, two = curve ? null : r.second_answer, high = Math.max(read(0.25, "p50"), read(1, "p90"), 0.012) * 1.12, deep = NICE.find((v) => v >= high) ?? high, k = (H - top) / deep, far = W / 2 / mile;
  const mi = prof.mi.filter((m) => m <= far + 0.4), drop = (m, key) => top + prof[key][prof.mi.indexOf(m)] * k;
  // From edge to edge: the farthest reading is carried level past both sides of the drawing.
  const edge = (key) => { const end = drop(mi.at(-1), key), right = mi.map((m) => [mid + m * mile, drop(m, key)]), left = mi.map((m) => [mid - m * mile, drop(m, key)]).reverse(); return [[-9, end], ...left, ...right, [W + 9, end]]; };
  const path = (list) => list.map(([x, y], i) => `${i ? "L" : "M"}${num(x)} ${num(Math.min(y, H + 40))}`).join("");
  const between = (upper, lower) => `${path(upper)}${path([...lower].reverse()).replace(/^M/, "L")}Z`, level = [[-9, top], [W + 9, top]];
  let s = `<defs>${gold("d-gold")}<clipPath id="d-clip"><rect width="${W}" height="${H}"/></clipPath></defs><g clip-path="url(#d-clip)">`;
  s += `<path d="${between(edge("p50"), edge("p90"))}" fill="${HIGH}"/><path d="${between(level, edge("p50"))}" fill="url(#d-gold)"/>`;
  s += `<path d="${path(edge("p90"))}" fill="none" stroke="${INK}" stroke-width="1.2" stroke-dasharray="1.4 2.8" stroke-linecap="round"/><path d="${path(edge("p50"))}" fill="none" stroke="${INK}" stroke-width="2"/>`;
  // Where two sources disagree, the other best answer is a dotted line.
  if (two) { const rings = two.rings.filter((q) => q.mi <= far + 0.5); s += `<path d="${path([...rings.map((q) => [mid - q.mi * mile, top + q.p50 * k]).reverse(), ...rings.map((q) => [mid + q.mi * mile, top + q.p50 * k])])}" fill="none" stroke="${WATER}" stroke-width="1.6" stroke-dasharray="1.5 3.4" stroke-linecap="round"/>`; }
  s += "</g>" + line(0, top, W, top, WATER, 1.3, 'stroke-dasharray="7 4"');
  // The distance lines start under the level line, so they never cross its words.
  for (const m of [1, 5, 10]) for (const side of [-1, 1]) s += line(mid + side * m * mile, top + 2, mid + side * m * mile, H, INK, 1, 'stroke-dasharray="1.5 3.5" stroke-linecap="round"');
  s += `<rect x="${num(mid - 2.6)}" y="2" width="5.2" height="${H - 2}" fill="#fff" stroke="${INK}" stroke-width="1.3"/><rect x="${num(mid - 6)}" y="0" width="12" height="8" fill="${PUMP}" stroke="${INK}" stroke-width="1.5"/>`;
  s += text(5, top - 5, "Water level before pumping", { size: fs, plate: SHEET_PAPER });
  // The ruler of feet stands at the right edge.
  const step = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500].find((v) => deep / v <= Math.max(2, Math.min(5, (H - top) / 22))) ?? 500;
  for (let v = step; top + v * k < H - 3; v += step) { const y = top + v * k; s += line(W - 6, y, W, y, INK, 1.5) + text(W - 9, y + fs * 0.35, `${+v.toFixed(2)} ft`, { a: "end", size: fs, b: 1, plate: SHEET_PAPER }); }
  s += `<rect x=".5" y=".5" width="${W - 1}" height="${H - 1}" fill="none" stroke="${INK}" stroke-width="1"/>`;
  return svg(W, H, s, `The drop from the side, at the scale of the map: ${feetShort(read(1, "p50"))} feet at 1 mile.`, fs);
}

/** Five steps from strong to weak, the one that applies filled in. */
export function evidenceSteps(rating, { W, fs = 10.5 }) {
  const words = ["Strong", "Good", "Fair", "Thin", "Weak"], w = W / 5, H = 34; let s = "";
  words.forEach((word, i) => { const tall = H - 1 - i * 3.6, on = i + 1 === rating; s += `<rect x="${num(i * w + 0.7)}" y="${num(H - tall - 0.7)}" width="${num(w)}" height="${num(tall)}" fill="${on ? INK : "#fff"}" stroke="${INK}" stroke-width="1.2"/>` + text(i * w + w / 2 + 0.7, H - 7, word, { a: "middle", b: on ? 1 : 0, fill: on ? "#fff" : INK, size: fs }); });
  return svg(W + 1.5, H, s, `Evidence: ${words[rating - 1] ?? "your own values"}.`, fs);
}

/**
 * A small index map in the corner of the page: Missouri's outline from the state line file, and a mark where the well is.
 * states = the state line file (data/state_line.json): Missouri's border, one run of points for each neighbor state. Null draws nothing.
 */
export function indexMap(states, point, { W = 96, fs = 10 } = {}) {
  const runs = Object.values(states?.states ?? {}).flat(); if (!runs.length) return "";
  const all = runs.flat(), lons = all.map((q) => q[0]), lats = all.map((q) => q[1]), west = Math.min(...lons), east = Math.max(...lons), south = Math.min(...lats), north = Math.max(...lats);
  // Degrees of longitude are shorter than degrees of latitude this far north, so the shape is drawn with that ratio and not stretched.
  const squeeze = Math.cos(((north + south) / 2) * Math.PI / 180), k = (W - 4) / ((east - west) * squeeze), H = Math.ceil((north - south) * k + 4);
  const xy = (lon, lat) => [2 + (lon - west) * squeeze * k, 2 + (north - lat) * k], [px, py] = xy(point.lon, point.lat);
  const border = runs.map((run) => `<path d="${run.map(([o, a], i) => `${i ? "L" : "M"}${xy(o, a).map(num).join(" ")}`).join("")}" fill="none" stroke="${INK}" stroke-width="1" stroke-linejoin="round"/>`).join("");
  const mark = `<circle cx="${num(px)}" cy="${num(py)}" r="3.6" fill="${PUMP}" stroke="${INK}" stroke-width="1.3"/>`;
  return svg(W, H, border + mark, "Index map: where the well is in Missouri.", fs).replace("<svg ", '<svg class="imap" ');
}
