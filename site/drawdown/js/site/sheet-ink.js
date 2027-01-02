// Every word, tick and leader line on the map and section, written as one SVG so it stays sharp.
import { ROCKS } from "../lib/rocks.js";
import { wellKind } from "../lib/symbols.js";
import { feet, feetShort, whole, miles, bearingWord, range, safe } from "../lib/format.js";
import { RAD } from "./sheet-math.js";
import { peakLine, twoAnswers, noRange } from "./findings.js";                     // the same words and numbers as beside the drawing
import { leadOf, lowTName } from "./lead.js";

const INK = "#1D1A15", BLUE = "#1F5F8B", GOLD = "#C98A12", RED = "#A3271B", pen = document.createElement("canvas").getContext("2d");
const HALO = 'paint-order="stroke" stroke="#FAF7F0" stroke-width="3.6" stroke-linejoin="round"';
/** Said beside a drop at a neighbor well when the county run leads: the county runs give no drop at each well. */
const atWells = (result) => (leadOf(result) ? ", statewide map" : "");
/** Width of a line of text in pixels. */
const wide = (s, size, weight) => { pen.font = `${weight} ${size}px Commissioner`; return pen.measureText(s).width * 1.05; };
/** One line of text. */
function say(x, y, s, { size = 13, weight = 600, fill = INK, at = "start", halo = true, more = "" } = {}) { return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${at}" font-size="${size}" font-weight="${weight}" fill="${fill}" ${halo ? HALO : ""} ${more}>${safe(s)}</text>`; }
/** A white label with one or more lines. Returns { svg, w, h }. */
function plate(x, y, rows, { right = false, edge = INK } = {}) {
  const w = Math.max(...rows.map((r, i) => wide(r, i ? 13 : 14, i ? 450 : 700))) + 18, h = rows.length * 17 + 8, x0 = right ? x - w : x;
  return { w, h, x: x0, svg: `<rect x="${x0.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h}" fill="#fff"${edge ? ` stroke="${edge}" stroke-width="1.4"` : ""}/>` + rows.map((r, i) => say(x0 + 9, y + 17.5 + i * 17, r, { size: i ? 13 : 14, weight: i ? 450 : 700, halo: false })).join("") };
}

export function writeInk(svg, g, { s, wells, field, steps, off, cut, marks, look, others }) {
  const { result, scenario, bearing } = s, o = [], { cx, cy, S } = g, small = g.size === "s";
  o.push(`<clipPath id="sheet-plan-box"><rect x="${g.xA}" y="0" width="${g.xB - g.xA}" height="${g.planH}"/></clipPath><g clip-path="url(#sheet-plan-box)">`);
  if (!off.has("rings")) for (const mi of g.rings) { const r = mi * S; if (r < 62 || r > g.half * S) continue; o.push(say(cx - r + 5, cy - 7, mi === 0.5 ? "½ mi" : mi === 1.5 ? "1½ mi" : `${mi} mi`, { weight: 700 })); }
  let t = ""; for (let a = 0; a < 360; a += 15) { const z = (a - bearing + 90) * RAD, q = a % 90 ? 5 : 9; t += `M${(cx + 27 * Math.sin(z)).toFixed(1)} ${(cy - 27 * Math.cos(z)).toFixed(1)}L${(cx + (27 + q) * Math.sin(z)).toFixed(1)} ${(cy - (27 + q) * Math.cos(z)).toFixed(1)}`; }
  const north = (90 - bearing) * RAD; o.push(`<path d="${t}" stroke="#fff" stroke-width="4" opacity=".8"/><path d="${t}" stroke="${INK}" stroke-width="1.6"/>`, say(cx + (small ? 42 : 47) * Math.sin(north), cy - (small ? 42 : 47) * Math.cos(north) + 5.5, "N", { at: "middle", size: 16, weight: 800 }));
  const spot = (e, n) => [cx + (e * g.sn + n * g.cs) * S, cy - (-e * g.cs + n * g.sn) * S];
  for (const st of g.states ?? []) { const [x, y] = spot(st.x, st.y), d = Math.hypot(x - cx, y - cy) || 1, w = wide(st.name, 15, 700) + 24, ux = (x - cx) / d, uy = (y - cy) / d; const ty = y + uy * 22 + 5; o.push(say(x + ux * (w / 2 + 10), Math.abs(ty - cy) < 26 ? cy - 30 : ty, st.name.toUpperCase(), { at: "middle", size: 14, weight: 700, more: 'letter-spacing="2"' })); }
  if (!off.has("edges")) (result.method?.boundaries ?? []).forEach((l) => { const e = l.distance_ft / 5280 * Math.sin(l.toward_deg * RAD), n = l.distance_ft / 5280 * Math.cos(l.toward_deg * RAD), a = l.runs_deg * RAD, k = g.planH * 0.34 / S; for (const q of [k, -k]) { const [x, y] = spot(e + q * Math.sin(a), n + q * Math.cos(a)); if (y > 18 && y < g.planH - 10 && x > g.xA + 8 && x < g.xB - 8) { const [zx] = spot(e * 1.2, n * 1.2), [z0] = spot(e, n), right = zx >= z0; o.push(say(x + (right ? 14 : -14), y + 4, l.name, { at: right ? "start" : "end", fill: l.kind === "river" ? BLUE : INK, weight: 700 })); break; } } });
  let named = null;                                      // where the hardest-hit well's label stands
  const most = look.closest; if (most && most.now >= 0.05 && !g.fast && wells.includes(most)) { // The neighbor that loses the most, named on the map. Past the edge of the map, the line points toward it.
    const fit = Math.min(1, ((most.x > cx ? g.xB : g.xA) - cx) / ((most.x - cx) || 1e-6) || 1, ((most.y > cy ? g.planH - 24 : 4) - cy) / ((most.y - cy) || 1e-6) || 1), away = fit < 1, hit = away ? { ...most, x: cx + (most.x - cx) * fit, y: cy + (most.y - cy) * fit } : most;
    // The source stands on the first line, so the label is short enough to keep off the reading line.
    const rows = [(hit.name ?? wellKind(hit.kind).name) + (hit.rough_location ? ", rough location" : "") + (leadOf(result) ? ", by the statewide map" : ""), `Hardest hit: ${feet(hit.now)} ft lower${away ? `, ${miles(hit.dist_mi)} mi ${bearingWord(hit.bearing_deg)}` : ""}`], w = Math.max(...rows.map((r) => wide(r, 13, 650))) + 16, box = look.answerBox, clear = (x, y) => x > g.xA + 4 && x + w < g.xB - 4 && y > 4 && y + 38 < g.planH - 20 && !(box && x < box[2] + 6 && x + w > box[0] - 6 && y < box[3] + 6 && y + 38 > box[1] - 6) && !(x < cx + 48 && x + w > cx - 48 && y < cy + 40 && y + 38 > cy - 60),
      // The reading line runs down the map at the reader's distance (g.px): a label that it would cross is a last resort.
      crossesLine = (x) => Number.isFinite(g.px) && x < g.px + 6 && x + w > g.px - 6,
      corners = [[g.xA + 6, g.planH - 60], [g.xB - w - 6, g.planH - 60], [g.xA + 6, 34], [g.xA + 6, cy + 30]].map(([x, y]) => ({ x, y, near: 900 + (crossesLine(x) ? 2000 : 0), ok: clear(x, y) })), free = [[-1, 1], [-1, -1], [1, 1], [1, -1]].map(([a, b]) => { const x = a > 0 ? Math.max(hit.x + 22, cx + 56) : Math.min(hit.x - 22, cx - 56) - w, y = b > 0 ? Math.max(hit.y + 14, cy + 36) : Math.min(hit.y - 50, cy - 76); return { x, y, near: Math.hypot(x + w / 2 - hit.x, y + 18 - hit.y) + (crossesLine(x) ? 2000 : 0), ok: clear(x, y) }; }).concat(corners, away ? [hit.x + 12, hit.x - w - 12, g.px + 8, g.px - w - 8, g.xB - w - 6].map((x) => ({ x, y: hit.y > cy ? g.planH - 62 : 8 })).map((q, i) => ({ ...q, near: i + (crossesLine(q.x) ? 2000 : 0), ok: clear(q.x, q.y) })) : []).filter((q) => q.ok).sort((a, b) => a.near - b.near)[0];
    if (free) named = [free.x - 6, free.y - 6, free.x + w + 6, free.y + 44];
    if (free) { const tx = free.x > hit.x ? free.x : free.x + w, ty = free.y + 19, d = Math.hypot(tx - hit.x, ty - hit.y) || 1, R = away ? 0 : 10; o.push(`<path d="M${(hit.x + (tx - hit.x) / d * R).toFixed(1)} ${(hit.y + (ty - hit.y) / d * R).toFixed(1)}L${tx.toFixed(1)} ${ty.toFixed(1)}" stroke="#fff" stroke-width="4"/><path d="M${(hit.x + (tx - hit.x) / d * R).toFixed(1)} ${(hit.y + (ty - hit.y) / d * R).toFixed(1)}L${tx.toFixed(1)} ${ty.toFixed(1)}" stroke="${INK}" stroke-width="1.6"/><rect x="${free.x.toFixed(1)}" y="${free.y.toFixed(1)}" width="${w.toFixed(1)}" height="38" fill="#fff" stroke="${INK}" stroke-width="1.4"/>`, say(free.x + 8, free.y + 16, rows[0], { weight: 650, halo: false }), say(free.x + 8, free.y + 32, rows[1], { weight: 650, fill: hit.now > scenario.limit_ft ? RED : BLUE, halo: false })); }
  }
  // Each drop zone says what it means, up and to the left where the ring is in view, and clear of the two labels already there.
  if (field && !off.has("zones")) for (const ft of steps) {
    const text = `${ft} ft lower`, half = wide(text, 13, 700) / 2, box = look.answerBox, meets = (q, x, y) => q && x + half > q[0] - 4 && x - half < q[2] + 4 && y > q[1] - 6 && y - 12 < q[3] + 4;
    for (let z = -38; z >= -88; z -= 5) {
      const r = field.reach(bearing - 90 + z, ft) * S, x = cx + r * Math.sin(z * RAD), y = cy - r * Math.cos(z * RAD); if (r < 76 || y >= cy - 24) break;
      if (y < 16 || x < g.xA + 38 || meets(named, x, y + 4) || meets(box, x, y + 4)) continue;
      o.push(say(x, y + 4, text, { at: "middle", fill: "#5A3C00", weight: 700, more: 'style="stroke:#FCE9B8"' })); break;
    }
  }
  o.push("</g>");
  // Ends of the cut line.
  if (!small) for (const [x, letter, b, side] of [[g.xA + 15, "A", bearing + 180, 1], [g.xB - 15, "A′", bearing, -1]]) o.push(`<circle cx="${x}" cy="${cy}" r="12.5" fill="${INK}"/>`, say(x, cy + 5, letter, { at: "middle", size: 14, weight: 700, fill: "#fff", halo: false }), say(x - side * 11, cy + 30, bearingWord(b), { at: side > 0 ? "start" : "end", weight: 700 }));
  else o.push(say(8, cy + 18, bearingWord(bearing + 180), { weight: 700 }), say(g.xB - 8, cy + 18, bearingWord(bearing), { at: "end", weight: 700 }));
  for (const w of others) if (w.y > 0 && w.y < g.planH) o.push(say(w.x + 14, w.y + 5, "Second well", { weight: 700 }));

  // ---- the section
  const y5 = (v, u = 0) => Math.min(g.H - 3, Math.max(g.restAt(u), g.floor), g.restAt(u) + Math.min(v, g.cap) * g.EX * g.V), mid = [];
  if (g.size === "l") names(o, g, cut, s); else inside(o, g, cut, small ? g.yBit + 33 : -99);
  if (!small) { const step = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].find((v) => g.deep / v <= 7) ?? 1000; let d = `M${g.xB} ${g.y(g.ground)}V${g.H}`; for (let v = 0; v <= g.deep; v += step) { const y = g.y(g.ground - v); d += `M${g.xB} ${y}h7`; if (y < g.H - 5) o.push(say(g.xB + 10, y + 4.5, v ? whole(v) : "0 ft", { halo: false, weight: 550 })); } o.push(`<path d="${d}" stroke="${INK}" stroke-width="1.5" fill="none"/>`); }
  for (const m of marks) if (m.kind === "river") o.push(say(m.x, g.y(m.ground) - 20, m.name, { at: Math.abs(m.x - cx) > 60 ? "middle" : m.x > cx ? "start" : "end", fill: BLUE, weight: 700 })); else o.push(say(m.x - m.side * 7, Math.max(g.topY - 4, g.y(m.ground) - 12), m.name, { at: m.side > 0 ? "end" : "start", weight: 700 }));
  // Drop above each gauge, largest first; numbers that would touch are left to the well list.
  const used = [[cx - 26, cx + 26]]; if (!g.fast) for (const n of wells.filter((w) => w.cut && w.drop).sort((a, b) => b.now - a.now)) { if (n.now < 0.05 || used.length > 26) break; const text = feetShort(n.now), h = wide(text, 13, 700) / 2 + 3; if (used.some((q) => n.x + h > q[0] && n.x - h < q[1])) continue; used.push([n.x - h, n.x + h]); o.push(say(n.x, g.y(n.land) - 5, text, { at: "middle", weight: 700, fill: n.now > scenario.limit_ft ? RED : BLUE })); }
  if (field && result.ok) {
    if (!small) { // Feet of drop beside the well, at the scale the cone is drawn.
      const end = Math.min(g.cap, field.at(bearing, 0.004)), px = g.EX * g.V, step = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500].find((v) => v * px >= 21) ?? 500; let d = ""; for (let v = step, i = 0; v <= end * 1.02 && i < 12; v += step, i++) { const y = g.yRest + v * px; if (y > g.y(g.ground - scenario.depth_ft) - 16) break; d += `M${cx - 11} ${y}h-9`; o.push(say(cx - 23, y + 4.5, `${+v.toFixed(2)} ft`, { at: "end", weight: 700, fill: "#4A3000", more: 'style="stroke:#FBDD93"' })); } o.push(`<path d="${d}" stroke="${INK}" stroke-width="1.6"/>`);
      if (g.size === "l") { const end = Math.min(g.half * 0.985, field.edge(bearing).mi), base = field.edge(bearing + 180).mi, crowded = s.checkMile * S > end * S - 262 && s.checkMile * S < end * S + 4, right = !(crowded && base * S > 330) && (end * S > 330 || end >= base), u = right ? end : -Math.min(g.half * 0.985, base), text = `Water before pumping, ${whole(result.well.static_ft)} ft down${result.well.static_basis === "assumed" ? " (assumed)" : ""}`; o.push(say(cx + u * S + (right ? -6 : 6), Math.max(g.restAt(u) - 8, g.topY + 4), text, { at: right ? "end" : "start", weight: 650, fill: BLUE })); }
    }
    if (g.showRange && g.size === "l") { const mi = g.half * 0.36, v = g.spanAt(mi).p90, y = y5(v, -mi); if (y - g.restAt(-mi) > 26 && y < g.H - 10 && mi < field.edge(bearing + 180).mi) o.push(say(cx - mi * S, y + 16, field.lead ? lowTName(result.mgs_method) : "High end of the range", { at: "middle", weight: 650, fill: "#4A3000", more: 'style="stroke:#FBDD93"' })); }
    // The answer's line runs from the map to the water in the section.
    const past = s.checkMile > g.half * 0.985, x = cx + s.checkMile * S, stop = field.shore(bearing).mi; if (!past) { const v = s.checkMile > stop ? null : field.at(bearing, s.checkMile), { p10: lo, p90: hi, second } = g.spanAt(s.checkMile), U = s.checkMile, low = v === null ? g.topY : g.showRange ? Math.max(y5(hi, U), y5(v, U)) : y5(v, U);
      o.push(`<path d="M${x} ${small ? 6 : 14}V${low}" stroke="#fff" stroke-width="4.500"/><path d="M${x} ${small ? 6 : 14}V${low}" stroke="${INK}" stroke-width="2"/>`); if (v !== null) { if (g.showRange && y5(hi, U) - y5(lo, U) > 5) o.push(`<path d="M${x - 8} ${y5(lo, U)}h16M${x - 8} ${y5(hi, U)}h16" stroke="${INK}" stroke-width="2"/>`); o.push(`<circle cx="${x}" cy="${y5(v, U)}" r="5.500" fill="${BLUE}" stroke="#fff" stroke-width="2"/>`); if (second !== null && g.showRange && Math.abs(y5(second, U) - y5(v, U)) > 7) o.push(`<circle cx="${x}" cy="${y5(second, U)}" r="4.500" fill="#fff" stroke="${BLUE}" stroke-width="2.400"/>`); } }
  }
  // The bit says how deep it is and what rock it is in.
  const w0 = result.ok ? result.well : null, sits = w0 && scenario.depth_ft - w0.aquifer_bot_ft > 0 && scenario.depth_ft - w0.aquifer_bot_ft <= 5 ? w0.aquifer_bot_ft : scenario.depth_ft, at = result.column?.find((l) => sits > l.top_ft && sits <= l.bot_ft), by = g.y(g.ground - scenario.depth_ft), rows = [`${whole(scenario.depth_ft)} ft: ${ROCKS[at?.code]?.short ?? "below the mapped rock"}`], in50 = field?.inside;
  if (result.ok) { rows.push(`Open below ${whole(result.well.open_from_ft)} ft${result.well.casing_known ? "" : " (assumed)"}`); if (in50 !== null && in50 !== undefined) rows.push(result.capacity?.runs_dry && field && g.day === scenario.days ? "Water inside falls to the bottom" : `Water inside drops ${feet(in50)} ft${atWells(result)}`); } else rows.push("No answer at this depth");
  const width = Math.max(...rows.map((r, i) => wide(r, i ? 13 : 14, i ? 450 : 700))) + 18, tall = rows.length * 17 + 8, right = g.size !== "l" || cx - width - 34 < g.xA, py = Math.max(g.topY + 40, Math.min(by + 20, g.H - tall - 5)), qx = right ? cx + 30 : cx - 30;
  if (!small) { const p = plate(qx, py, rows, { right: !right }); o.push(`<path d="M${cx} ${by}L${qx} ${py + 14}" stroke="${INK}" stroke-width="1.6"/>`, p.svg); } else { const w = wide(rows[0], 14, 700) + 18, p = plate(Math.max(4, Math.min(g.xB - w - 4, cx - w / 2)), Math.min(by + 20, g.H - 28), [rows[0]]); o.push(p.svg); }
  // A reading under the pointer.
  if (look.over && field) { const u = (look.over - cx) / S, v = Math.abs(u) > field.edge(bearing + (u < 0 ? 180 : 0)).mi ? null : field.at(bearing + (u < 0 ? 180 : 0), Math.max(0.01, Math.abs(u))), y = v === null ? g.topY + 20 : y5(v, u), p = plate(look.over + (look.over > cx + (g.xB - cx) * 0.6 ? -10 : 10), Math.max(g.topY + 4, y - 38), [`${v === null ? "Not reached" : feetShort(v) + " ft lower"}`, `${miles(Math.abs(u))} mi ${bearingWord(bearing + (u < 0 ? 180 : 0))}`], { right: look.over > cx + (g.xB - cx) * 0.6 }); mid.push(`<path d="M${look.over} ${g.topY - 4}V${g.H}" stroke="${INK}" stroke-width="1" stroke-dasharray="3 3"/><circle cx="${look.over}" cy="${y}" r="4.500" fill="${GOLD}" stroke="${INK}" stroke-width="1.500"/>`, p.svg); }
  // The two handles are part of the picture, so they always sit where the bore and the reading are. The buttons over them are clear.
  o.push(`<g fill="${GOLD}" stroke="${INK}" stroke-width="2.4"><circle cx="${cx}" cy="${by.toFixed(1)}" r="13.500"/>${field && !(s.checkMile > g.half * 0.985) ? `<circle cx="${(cx + s.checkMile * S).toFixed(1)}" cy="${cy}" r="9"/>` : ""}</g><path d="M${cx} ${(by - 8).toFixed(1)}v14m-6-5l6 6 6-6" fill="none" stroke="${INK}" stroke-width="3.200"/>`);
  o.push(...mid);
  if (look.ghost) o.push(`<path d="M${cx} ${cy}L${look.ghost.x} ${look.ghost.y}" stroke="${INK}" stroke-width="1.6" stroke-dasharray="4 4"/><circle cx="${look.ghost.x}" cy="${look.ghost.y}" r="11" fill="${GOLD}" stroke="${INK}" stroke-width="2"/>`, say(look.ghost.x + 17, look.ghost.y + 5, look.ghost.other === undefined ? "Move the well here" : "Move the second well here", { weight: 700 }));
  svg.innerHTML = o.join("");
}

/** Rock names down the left side, each tied to its layer and moved apart where layers are thin. */
function names(o, g, cut, s) {
  const list = cut[0]?.layers ?? [], column = s.result.column ?? []; let last = g.topY - 12; const seen = new Set((g.thin ?? []).filter((code) => list.every((l) => l.code !== code || l.top - l.bot < 5))), rows = [];
  for (const l of list) { const top = Math.max(g.topY, g.y(l.top)), bot = Math.min(g.H, g.y(l.bot)); if (bot - top < 1.5 || seen.has(l.code)) continue; seen.add(l.code); rows.push({ l, name: l.code === "SOIL" && l !== list[0] ? "Loose material" : ROCKS[l.code].short, mid: (top + bot) / 2, here: column.find((c) => c.code === l.code) }); }
  // A thin layer is drawn as part of the one below it, and named there.
  column.forEach((t, i) => { if (rows.some((r) => r.l.code === t.code) || !(t.thin || (t.bot_ft - t.top_ft) * g.V < 4)) return; const row = rows.find((r) => r.l.code === column[i + 1]?.code), text = `${whole(t.bot_ft - t.top_ft)} ft of ${ROCKS[t.code].short.replace(/^(Shale|Soil|River|Glacial|Basement)/, (w) => w.toLowerCase())}`; if (row) row.extra = row.extra ? `${row.extra}, ${text}` : `with ${text}`; });
  const each = Math.min(36, (g.H - last - 4) / Math.max(1, rows.length)), two = each >= 31; let floor = g.H; const place = rows.map((r) => ({ ...r, h: two ? (r.extra ? 47 : 33) : 18 })); for (let i = place.length - 1; i >= 0; i--) { place[i].max = floor - place[i].h; floor = place[i].max - 2; }
  for (const r of place) { const y = Math.max(last, Math.min(r.mid - r.h / 2, r.max)); last = y + r.h + 2; const w = s.result.well, on = s.result.ok && r.here && w.open_from_ft < r.here.bot_ft && w.open_to_ft > r.here.top_ft; if (y + r.h > g.H + 2) continue;
    o.push(`<path d="M${g.xA - 2} ${r.mid.toFixed(1)}L${g.xA - 9} ${(y + 9).toFixed(1)}h-5" fill="none" stroke="${INK}" stroke-width="1.2"/>`, say(g.xA - 19, y + 13, r.name, { at: "end", size: 13, weight: on ? 750 : 600, halo: false }));
    if (two) o.push(say(g.xA - 19, y + 28, r.here ? `${whole(r.here.top_ft)} to ${whole(r.here.bot_ft)} ft${on ? (r.here.top_ft < 1000 ? ", open to your well" : ", open") : ""}` : "not under the well", { at: "end", size: 12.5, weight: on ? 650 : 450, fill: on ? BLUE : "#4A4660", halo: false })); if (two && r.extra) o.push(say(g.xA - 19, y + 42, r.extra, { at: "end", size: 12.5, weight: 450, fill: "#4A4660", halo: false })); }
}
/** Rock names written on the rock itself, where there is no room beside it. */
function inside(o, g, cut, clear) {
  const seen = new Set(), i = Math.round(cut.length * 0.06), list = cut[i]?.layers ?? []; let last = g.topY; for (const l of list) { const top = Math.max(g.topY, g.y(l.top)), bot = Math.min(g.H, g.y(l.bot)), y = (top + bot) / 2 + 4.5; if (bot - top < 17 || seen.has(l.code) || y - last < 17 || Math.abs(y - 4 - clear) < 24) continue; seen.add(l.code); last = y; const name = ROCKS[l.code].short, w = wide(name, 12.5, 700) + 10; o.push(`<rect x="${g.xA + 5}" y="${y - 13}" width="${w}" height="17" fill="${ROCKS[l.code].fill}"/>`, say(g.xA + 10, y, name, { size: 12.5, weight: 700, halo: false }));}
}

/** The answer, on the drawing. */
export function answerWords(s, field, g, past) {
  const { result, scenario, checkMile: mi, bearing } = s; if (!result.ok || !field) return `<p class="why">${safe(result.problems?.[0] ?? "No answer for this place.")}</p>`;
  const day = g.day, when = day > scenario.days ? `${whole(day - scenario.days)} days after the pump stops` : `after ${whole(day)} day${Math.round(day) === 1 ? "" : "s"}`, edge = field.shore(bearing), far = mi === 0.25 ? "a quarter mile" : mi === 0.5 ? "half a mile" : `${+mi.toFixed(2)} mile${mi === 1 ? "" : "s"}`;
  if (mi > edge.mi) return `<p class="why"><b>${far} ${bearingWord(bearing)} is past the ${edge.line.kind === "river" ? "river" : "valley wall"}.</b><br>The method stops there.<br>Along the valley, water is ${feet(field.along(mi))} ft lower.</p>`;
  const v = field.at(bearing, mi), way = field.round ? "" : ` ${bearingWord(bearing)}`, first = { ...g.spanAt(mi), p50: v }, own = { ...first.alone, p50: v };
  const both = g.showRange && !field.lead ? twoAnswers(result, mi, own) : null, peak = g.showRange && !field.lead && day === scenario.days ? peakLine(result, mi, v) : "", where = `<p>at ${far}${way}${past ? ", past this edge" : ""}, ${when}</p>`, big = (n) => feetShort(n).replace("<", "&lt;");
  const later = peak ? `<p class="later">Keeps falling after shutoff, to ${feet(result.peak.p50)} ft on day ${whole(result.peak.day)}${result.peak.still_growing ? ", the last day shown" : ""}</p>` : "";
  if (both) return `<div class="two"><p class="big"><b>${big(v)}</b> ft lower<i>by well tests</i></p><p class="big"><b>${big(both.p50)}</b> ft lower<i>by the USGS model</i></p></div>${where}<p class="likely">Counting both, likely ${range(both.span)}</p>${later}`;
  const aside = result.method.boundaries.length && Math.abs(Math.sin((bearing - (result.profile.bearing_deg ?? 90)) * RAD)) > 0.26;
  const beside = g.showRange && field.lead?.at_mi === mi ? `Range ${range({ p10: field.lead.low, p90: field.lead.high })}<br>` : aside ? `Along the valley: ${feet(field.along(mi))} ft<br>` : "";
  // Where the county run leads, this box gives the big number, its range and its source, as beside the drawing.
  if (field.lead) return `<p class="big"><b>${big(v)}</b> ft lower</p>${where}<p class="likely">${beside}By the DNR county workbook's central value</p>`;
  const none = day === scenario.days && noRange(result, first);
  return `<p class="big"><b>${big(v)}</b> ft lower</p>${where}<p class="likely">${g.showRange && !result.second_answer && !none ? `Likely ${range(first)}` : aside ? `Along the valley: ${feet(field.along(mi))} ft` : none ? "No range: your values" : `Best estimate${result.second_answer ? ", from well tests" : ""}`}</p>${later}`;
}
/** What a well's label says. */
export function tipWords(n, s, g) {
  const kind = wellKind(n.kind).name, water = n.water_ft === null ? "water level not available" : `water ${whole(n.water_ft)} ft down`, end = g.day === s.scenario.days;
  const drop = n.drop ? `<b>Drops ${feet(n.now)} ft</b>${leadOf(s.result) ? " by the statewide map" : ""}${end ? (noRange(s.result, n.drop) ? "" : ` (likely ${range(n.drop)})`) : ` on day ${whole(g.day)}`}${n.room_ft ? `, of ${whole(n.room_ft)} ft of water in it` : ""}.` : safe(n.why_not ?? "No estimate here.");
  return `<b>${safe(n.name ?? kind)}</b><br>${n.name ? kind + ", " : ""}${miles(n.dist_mi)} mi ${bearingWord(n.bearing_deg)}, ${n.depth_ft ? whole(n.depth_ft) + " ft deep" : "depth not available"}, ${water}<br>${drop}${n.drop && n.likely_less ? "<br>Likely less than this: the well is much shallower, or in rock above the part pumped." : ""}${n.rough_location ? "<br>Its location is rough." : ""}`;
}
