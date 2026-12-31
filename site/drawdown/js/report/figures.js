// Draws the report's figures as SVG text. Every function takes the engine's result and a width, so screen and paper share them.
// Meaning of color, everywhere: blue is water, pale blue is the likely range, gold is the pump and the water it takes, red is past the reader's limit.
import { ROCKS, UNIT_ORDER, rockPattern } from "../lib/rocks.js";
import { wellMark, wellFill, wellKind, wallTicks } from "../lib/symbols.js";
import { feetShort, feet, whole, miles, rounded, safe } from "../lib/format.js";

// D1's printed palette (css/tokens.css): ink, river blue, river blue printed light, the gold of the pump and of the
// water it takes (cream with gold hatching), and the red overprint.
const INK = "#1D1A15", WATER = "#1F5F8B", PALE = "#B9D3E3", PUMP = "#C98A12", OVER = "#A3271B", TAKEN = "#C8860F", TAKEN_FILL = "#F6D98E";
let serial = 0;                                             // keeps pattern names apart when several drawings share a page
const n = (v) => (Math.round(v * 10) / 10).toString();
export const text = (x, y, s, { a = "start", b = 0, fill = "currentColor", size, plate } = {}) => {
  const style = `${size ? `font-size:${size}px;` : ""}${b ? "font-weight:680;" : ""}`, t = `<text x="${n(x)}" y="${n(y)}" text-anchor="${a}" fill="${fill}"${style ? ` style="${style}"` : ""}`;
  return plate ? `${t} stroke="${plate}" stroke-width="4" stroke-linejoin="round" paint-order="stroke">${s}</text>` : `${t}>${s}</text>`;
};
export const line = (x1, y1, x2, y2, c = INK, w = 1.4, more = "") => `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="${c}" stroke-width="${w}" ${more}/>`;
const box = (x, y, w, h, fill, more = "") => `<rect x="${n(x)}" y="${n(y)}" width="${n(Math.max(0, w))}" height="${n(Math.max(0, h))}" fill="${fill}" ${more}/>`;
/** Gold with thin slanted lines, so the water taken also reads in black and white. */
const goldDef = (id) => `<pattern id="${id}gold" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" fill="${TAKEN_FILL}"/><path d="M0 0V7" stroke="${TAKEN}" stroke-width="1.6"/></pattern>`;
const path = (points) => points.map(([x, y], i) => (i ? "L" : "M") + n(x) + " " + n(y)).join("");
const across = (q, cut) => { const a = (q.bearing_deg - cut.bearing_deg) * Math.PI / 180; return { at: q.dist_mi * Math.cos(a), off: Math.abs(q.dist_mi * Math.sin(a)) }; };
export const svg = (w, h, body, label, fs) => `<svg viewBox="0 0 ${n(w)} ${n(h)}" width="${n(w)}" height="${n(h)}" style="font-size:${fs}px" role="img" aria-label="${safe(label)}">${body}</svg>`;
const NICE = [0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 3, 5, 8, 12, 20, 30, 45, 70, 100, 150, 250, 400, 700, 1200, 2500, 5000];
const nice = (v) => NICE.find((s) => s >= v) ?? NICE.at(-1);
const stepFor = (span, most) => [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((s) => span / s <= most) ?? 2000;
const held = {};                                            // a drawing's scale stays put while a number is dragged, so the water moves and not the ruler
function hold(name, v, room, small) { if (!name) return nice(v * room); if (!held[name] || v > held[name] || v < held[name] * small) held[name] = nice(v * room); return held[name]; }

export const mileShort = (m) => (m === 0.25 ? "¼ mile" : m === 0.5 ? "½ mile" : m === 1 ? "1 mile" : `${+m.toFixed(2)} miles`);
/** Reads low, middle or high along the profile at any distance. */
export function dropAtMile(r, mi, key = "p50") {
  const ring = r.rings.find((q) => q.mi === mi); if (ring) return ring[key]; const m = r.profile.mi, v = r.profile[key]; if (!m.length) return null; if (mi <= m[0]) return v[0]; if (mi >= m.at(-1)) return v.at(-1);
  const i = m.findIndex((x) => x > mi), t = Math.log(mi / m[i - 1]) / Math.log(m[i] / m[i - 1]); return v[i - 1] + (v[i] - v[i - 1]) * t;
}
/** Ground height or a layer edge along the section, between its stations. */
function along(section, list, mi) {
  const s = section.stations_mi, next = s.findIndex((x) => x > mi), i = Math.max(0, Math.min(s.length - 2, (next < 0 ? s.length : next) - 1)), a = list[i], b = list[i + 1];
  if (a === null || b === null || a === undefined || b === undefined) return null; return a + (b - a) * Math.max(0, Math.min(1, (mi - s[i]) / (s[i + 1] - s[i])));
}

/** The drop from the side: water level against distance, with the land above it. */
export function cone(r, { W, H, fs = 15, wellX = W / 2, mark = 5, first = null, holdAs = "", sky = "var(--air)" }) {
  const small = W < 620, land0 = fs * 2.6, yS = land0 + fs * 5.6, px = Math.max(W - wellX, wellX) / 10.3, bottom = H - fs * 0.6;
  const top = hold(holdAs, Math.max(dropAtMile(r, 0.25) / 1.25, 0.012), 2.3, 0.09), k = (bottom - yS) / top, sec = r.section, base = along(sec, sec.ground_ft, 0) ?? 0;
  const spread = Math.max(1, ...sec.ground_ft.filter((v) => v !== null).map((v) => Math.abs(v - base))), land = (x) => land0 - ((along(sec, sec.ground_ft, (x - wellX) / px) ?? base) - base) * Math.min(0.3, (fs * 1.5) / spread);
  const mi = r.profile.mi, edge = (key, from = r) => { const right = mi.map((m, i) => [wellX + m * px, yS + from.profile[key][i] * k]), left = mi.map((m, i) => [wellX - m * px, yS + from.profile[key][i] * k]).reverse(); return left.concat(right); };
  const id = `c${++serial}`, best = edge("p50"), high = edge("p90"), low = edge("p10"), close = (p) => `${path(p)}L${W + 400} ${H + 9}L-400 ${H + 9}Z`, profile = [];
  for (let x = -6; x <= W + 6; x += 6) profile.push([x, land(x)]);
  let s = `<defs>${goldDef(id)}<clipPath id="${id}"><rect width="${W}" height="${n(bottom)}"/></clipPath></defs>`;
  s += `<path d="${path(profile)}L${W + 6} -4L-6 -4Z" fill="${sky}"/>`;
  s += `<g clip-path="url(#${id})">${box(0, yS, W, bottom - yS, `url(#${id}gold)`)}<path d="${close(best)}" fill="${PALE}"/><path d="${close(high)}" fill="${WATER}"/><path d="${path(low)}" fill="none" stroke="${INK}" stroke-width="1.2" stroke-dasharray="2 4"/><path d="${path(best)}" fill="none" stroke="${INK}" stroke-width="2.4"/></g>`;
  s += line(0, yS, W, yS, INK, 1.4, 'stroke-dasharray="8 5"') + `<path d="${path(profile)}" fill="none" stroke="${INK}" stroke-width="2.2"/>`;
  if (first && first.profile && first !== r) s += `<g clip-path="url(#${id})"><path d="${path(edge("p50", first))}" fill="none" stroke="#fff" stroke-width="3.4"/><path d="${path(edge("p50", first))}" fill="none" stroke="${INK}" stroke-width="1.6" stroke-dasharray="1 5" stroke-linecap="round"/></g>`;
  for (let m = 1; m <= 10; m++) for (const side of [1, -1]) {
    const x = wellX + side * m * px; if (x > W - fs || x < fs || (small && ![1, 5, 10].includes(m)) || (side > 0 && Math.abs(m - mark) * px < fs * 3.4)) continue;
    s += line(x, land(x), x, land(x) + 6, INK, 1.6) + text(x, land(x) + fs * 1.35, m === 1 ? "1 mi" : m, { a: "middle" });
  }
  const x = wellX + mark * px, d = dropAtMile(r, mark), hi = dropAtMile(r, mark, "p90"), yb = yS + d * k, yh = Math.min(yS + hi * k, bottom - 6), right = x > W - fs * 13, tx = right ? x - 9 : x + 9, a = right ? "end" : "start";
  s += line(x, land(x), x, yb, INK, 2) + line(x, yb, x, yh, INK, 1.4, 'stroke-dasharray="3 3"') + line(x - 6, yh, x + 6, yh, INK, 1.6) + `<circle cx="${n(x)}" cy="${n(yb)}" r="5" fill="${PUMP}" stroke="${INK}" stroke-width="2"/>`;
  s += text(tx, yS - fs * 0.7, `${feetShort(d)} ft`, { a, b: 1, size: fs * (small ? 1.8 : 2.5) }) + text(tx, land(x) + fs * 1.35, mileShort(mark), { a, b: 1 });
  const yt = Math.min(bottom - fs, Math.max(yh + fs * 0.4, yS + fs * 1.3)); const said = `${feetShort(hi)} ft at the high end`, wide = said.length * fs * 0.56; s += box(right ? tx - wide : tx, yt - fs * 0.95, wide, fs * 1.35, "#fff", 'rx="2"') + text(right ? tx - 5 : tx + 5, yt, said, { a, fill: INK });
  if (W - x > fs * 28 && r.well) s += text(W - 12, yS - 7, `Water stands ${whole(r.well.static_ft)} ft down before pumping`, { a: "end" });
  const step = stepFor(top, 5); for (let v = step; yS + v * k < bottom - 4; v += step) { const y = yS + v * k, at = dropAtMile(r, (W - wellX) / px, "p90"); s += line(W - 8, y, W, y, v > at ? "#fff" : INK, 1.8); if (Math.abs(y - yt) > fs || W - x > fs * 16) s += text(W - 13, y + fs * 0.35, `${+v.toFixed(2)} ft`, { a: "end", fill: v > at ? "#fff" : INK }); }
  const gy = land(wellX); s += box(wellX - 5, gy, 10, bottom - gy, "#fff", `stroke="${INK}" stroke-width="1.8"`) + box(wellX - 3.4, Math.min(bottom, yS + (r.capacity?.drop_at_well_ft?.p50 ?? 0) * k), 6.8, bottom - Math.min(bottom, yS + (r.capacity?.drop_at_well_ft?.p50 ?? 0) * k), WATER) + `<path d="M${n(wellX - 12)} ${n(gy - 12)}h24v13h-24z" fill="${PUMP}" stroke="${INK}" stroke-width="2"/>`;
  return { markup: svg(W, H, s, `Water level against distance. The drop is ${feet(dropAtMile(r, 0.25))} feet at a quarter mile, ${feet(dropAtMile(r, 1))} at 1 mile and ${feet(dropAtMile(r, 5))} at 5 miles.`, fs), groundY: gy, staticY: yS, px, stretch: k / (px / 5280) };
}

/** A cut through the real rock, with the wells near the line and the cone drawn taller than life. */
export function section(r, { W, H, fs = 15, cut = r.section, showCone = true, river = null, reach = 10 }) {
  const names = W > 560 ? fs * 12.6 : 0, w = W - names, wx = w / 2, px = w / 2 / (reach + 0.15), base = along(cut, cut.ground_ft, 0), depth = r.scenario.depth_ft, aquiferBottom = Math.min(...Object.values(r.well ? { b: r.well.aquifer_bot_ft } : { b: depth }));
  const inside = cut.stations_mi.map((m, i) => (Math.abs(m) <= reach + 0.5 ? cut.ground_ft[i] : null)).filter((v) => v !== null), high = Math.max(...inside), lowest = base - Math.max(depth * 1.1, Math.min(aquiferBottom + (aquiferBottom - (r.well?.aquifer_top_ft ?? 0)) * 0.12, depth * 1.8));
  const top = fs * 2.3, foot = fs * 1.9, k = (H - top - foot) / (high - lowest), Y = (el) => top + (high - el) * k, X = (m) => wx + m * px, id = `s${++serial}-`, codes = UNIT_ORDER.filter((c) => cut.units[c]?.top_ft?.some((v) => v !== null));
  const m0 = -reach - 0.15, m1 = reach + 0.15, stops = [m0, ...cut.stations_mi.filter((m) => m > m0 && m < m1), m1];
  let s = `<defs>${goldDef(id)}${codes.map((c) => rockPattern(c, fs * 0.95, id)).join("")}<clipPath id="${id}clip"><rect y="0" width="${n(w)}" height="${n(H - foot)}"/></clipPath></defs><g clip-path="url(#${id}clip)">`;
  // A layer that is missing at a station pinches out to nothing there, so no gap opens between its neighbors.
  const stack = cut.stations_mi.map((m, i) => { let z = cut.ground_ft[i]; const out = {}; for (const c of codes) { const t = cut.units[c].top_ft[i], b = cut.units[c].bot_ft[i]; out[c] = t === null || b === null || t === undefined ? [z, z] : [z, Math.min(z, b)]; z = out[c][1]; } return out; });
  for (const c of codes) {
    const tops = stack.map((q) => q[c][0]), bots = stack.map((q) => q[c][1]); let run = [];
    const flush = () => { if (run.length > 1) s += `<path d="${path(run.map((q) => [X(q[0]), Y(q[1])]))}${path(run.slice().reverse().map((q) => [X(q[0]), Y(q[2])])).replace("M", "L")}Z" fill="url(#${id}${c})" stroke="${INK}" stroke-width=".9"/>`; run = []; };
    stops.forEach((m, j) => { const at = (q) => [q, along(cut, tops, q), along(cut, bots, q)], here = at(m), thin = (q) => q === undefined || along(cut, tops, q) - along(cut, bots, q) < 0.5; if (here[1] === null || (thin(m) && thin(stops[j - 1]) && thin(stops[j + 1]))) flush(); else run.push(here); });
    flush();
  }
  const static_ = r.well ? base - r.well.static_ft : null; let exaggerate = 1;
  if (showCone && static_ !== null) {
    exaggerate = [1, 2, 5, 10, 20, 50, 100].filter((e) => dropAtMile(r, 0.1) * e < (high - lowest) * 0.3).at(-1) ?? 1;
    // Before pumping the level is flat, except that it cannot stand above lower land.
    const level = (m) => Math.min(static_, (along(cut, cut.ground_ft, Math.max(m0, Math.min(m1, m))) ?? static_) - 1), rest = stops.flatMap((m, i) => (i ? [(stops[i - 1] + m) / 2, m] : [m])).map((m) => [X(m), Y(level(m))]);
    const curve = (key) => { const a = [...new Set([...r.profile.mi, ...cut.stations_mi.filter((m) => m > 0.05)])].filter((m) => m <= reach + 0.3).sort((p, q) => p - q), one = (sign) => a.map((m) => [X(sign * m), Y(level(sign * m) - dropAtMile(r, m, key) * exaggerate)]); return one(-1).reverse().concat(one(1)); };
    s += `<path d="${path(curve("p50"))}${path(rest.slice().reverse()).replace("M", "L")}Z" fill="url(#${id}gold)" stroke="#fff" stroke-width="1"/><path d="${path(curve("p50"))}" fill="none" stroke="#fff" stroke-width="5"/><path d="${path(curve("p50"))}" fill="none" stroke="${WATER}" stroke-width="2.6"/>`;
    s += `<path d="${path(rest)}" fill="none" stroke="#fff" stroke-width="3.6"/><path d="${path(rest)}" fill="none" stroke="${WATER}" stroke-width="1.5" stroke-dasharray="7 4"/>`;
  }
  // Wells close to the line, where they fall along it
  const beside = Math.min(1, Math.max(0.3, reach / 5));
  const near = r.neighbors.filter((q) => q.depth_ft).map((q) => ({ q, ...across(q, cut) })).filter((q) => q.off <= beside && Math.abs(q.at) > reach / 60 && Math.abs(q.at) < reach).sort((a, b) => (b.q.drop ? 1 : 0) - (a.q.drop ? 1 : 0) || a.off - b.off).slice(0, W < 560 ? 12 : 26);
  for (const { q, at } of near) { const g = along(cut, cut.ground_ft, at), t = Y(g), x = X(at), b = Y(g - q.depth_ft), wet = q.water_ft === null ? null : Y(g - q.water_ft); s += box(x - 2.2, t, 4.4, b - t, "#fff", `stroke="${INK}" stroke-width="1.1"`) + (wet !== null && wet < b ? box(x - 1.6, wet, 3.2, b - wet, WATER) : ""); }
  const open = r.well?.open_from_ft ?? depth; s += box(-5 + wx, Y(base), 10, (open) * k, "#fff", `stroke="${INK}" stroke-width="2.6"`) + box(wx - 5, Y(base - open), 10, Math.max(3, (depth - open) * k), WATER, `stroke="${INK}" stroke-width="1.6" stroke-dasharray="3 3"`);
  if (river) { const x = X(river.at), y = Y(along(cut, cut.ground_ft, Math.max(-reach, Math.min(reach, river.at))) ?? base), half = Math.max(5, river.half_mi * px); s += `<path d="M${n(x - half)} ${n(y)}Q${n(x)} ${n(y + 16)} ${n(x + half)} ${n(y)}Z" fill="${WATER}" stroke="${INK}" stroke-width="1.6"/>`; }
  s += "</g>";
  for (const { q, at } of near) s += `<g transform="translate(${n(X(at))} ${n(Y(along(cut, cut.ground_ft, at)) - 6)})">${wellMark(q.kind, { fill: wellFill(q, r.scenario.limit_ft), size: 0.72 })}</g>`;
  if (river) s += text(X(river.at), Y(along(cut, cut.ground_ft, Math.max(-reach, Math.min(reach, river.at))) ?? base) - 8, safe(river.name), { a: river.at < 0 ? "end" : "start", b: 1, plate: "#fff", fill: WATER }).replace(/x="[^"]*"/, `x="${n(X(river.at) + (river.at < 0 ? -16 : 16))}"`);
  s += `<path d="M${n(wx - 9)} ${n(Y(base) - 14)}h18v13h-18z" fill="${PUMP}" stroke="${INK}" stroke-width="2"/>` + text(river && river.at >= 0 ? wx - 14 : wx + 14, Y(base) - 6 - (near.length ? fs * 0.9 : 0), "Pumping well", { a: river && river.at >= 0 ? "end" : "start", b: 1, plate: "#fff" });
  for (const m of [-10, -5, -2, -1, 1, 2, 5, 10].filter((m) => Math.abs(m) <= reach && (Math.abs(m) * px > fs * 2.2) && !(Math.abs(m) === 2 && reach > 5))) s += line(X(m), H - foot, X(m), H - foot + 5, INK, 1.4) + text(X(m), H - 4, Math.abs(m) === 1 ? "1 mi" : Math.abs(m), { a: m === -reach ? "start" : m === reach ? "end" : "middle" });
  s += text(4, fs, endName(cut.bearing_deg + 180), { b: 1 }) + text(w - 4, fs, endName(cut.bearing_deg), { a: "end", b: 1 });
  if (names) { let last = -99; for (const c of r.column) { const u = cut.units[c.code]; if (!u) continue; const b = along(cut, u.bot_ft, reach), t = along(cut, u.top_ft, reach); if (t === null || b === null || t <= lowest || b >= t) continue; const mid = (Y(t) + Math.min(H - foot, Y(b))) / 2, y = Math.max(mid, last + fs * 1.25); if (y > H - foot + 4) continue; last = y; s += line(w, mid, w + 8, y, INK, 1) + text(w + 11, y + fs * 0.35, ROCKS[c.code].short, { b: c.code === r.well?.unit ? 1 : 0, size: fs * 0.92 }); } }
  return { markup: svg(W, H, s, `Cut through the ground, ${endName(cut.bearing_deg + 180)} to ${endName(cut.bearing_deg)}, ${reach} miles each way.`, fs), exaggerate, shown: near.length, beside };
}
const endName = (deg) => ["North", "Northeast", "East", "Southeast", "South", "Southwest", "West", "Northwest"][Math.round((((deg % 360) + 360) % 360) / 45) % 8];

/** The most affected neighbors as glasses hanging in the ground: water standing in each, and the part this pumping takes. */
export function glasses(r, { W, H, fs = 15, pick = null, most = 12 }) {
  const list = r.neighbors.filter((q) => q.drop).sort((a, b) => b.drop.p50 - a.drop.p50 || a.dist_mi - b.dist_mi).slice(0, Math.min(most, Math.floor(W / (fs * 3.7)))); if (!list.length) return null;
  const cw = Math.min(W / list.length, fs * 6.2), y0 = fs * 3.2, foot = fs * 2.8, deep = Math.max(...list.map((q) => q.depth_ft ?? 0), r.well.static_ft) * 1.05, k = (H - y0 - foot) / deep, id = `g${++serial}-`, right = cw * list.length;
  let s = `<defs>${goldDef(id)}${r.column.map((c) => rockPattern(c.code, fs * 0.95, id)).join("")}</defs><g opacity=".6">`;
  for (const c of r.column) if (c.top_ft < deep) s += box(0, y0 + c.top_ft * k, right, (Math.min(deep, c.bot_ft) - c.top_ft) * k, `url(#${id}${c.code})`);
  s += "</g>" + line(0, y0, right, y0, INK, 2.2);
  list.forEach((q, i) => {
    const x = (i + 0.5) * cw, b = y0 + (q.depth_ft ?? deep * 0.5) * k, w = Math.min(20, cw * 0.36), on = q.id === pick, over = q.drop.p50 > r.scenario.limit_ft;
    s += `<g data-id="${q.id}">${box(i * cw, 0, cw, H, on ? "#fff" : "transparent", on ? 'fill-opacity=".75"' : "")}` + box(x - w / 2, y0, w, b - y0, "#fff", `stroke="${INK}" stroke-width="1.8"`);
    if (q.water_ft !== null) { const t = y0 + q.water_ft * k, d = Math.min(b - t, q.drop.p50 * k); s += box(x - w / 2 + 1, t, w - 2, b - t - 1, WATER) + box(x - w / 2 + 1, t, w - 2, Math.max(1.6, d), over ? OVER : d > 5 ? `url(#${id}gold)` : PUMP); }
    else s += line(x - w / 2 + 3, y0 + 9, x + w / 2 - 3, b - 9, INK, 1, "data-dry");
    s += text(x, fs * 1.1, feetShort(q.drop.p50), { a: "middle", b: 1, size: fs * 1.12, fill: over ? OVER : "currentColor" }) + `<g transform="translate(${n(x)} ${n(fs * 2.2)})">${wellMark(q.kind, { fill: wellFill(q, r.scenario.limit_ft), size: 0.85 })}</g>`;
    s += text(x, H - fs * 1.5, `${miles(q.dist_mi)} mi`, { a: "middle" }) + text(x, H - fs * 0.25, q.depth_ft ? `${whole(q.depth_ft)} ft` : "depth n/a", { a: "middle", size: fs * 0.88 }) + "</g>";
  });
  return svg(right, H, s, `The ${list.length} most affected neighbors, hung at true depth. The most affected drops ${feet(list[0].drop.p50)} feet.`, fs);
}

/** A label at a mark on a bar: beside it where there is room, else on two lines, and never past the edges of the drawing. Gives { svg, lines, under, from, to }; under = it had to go right below the mark, so the mark stops short of it. */
function markLabel(x, y, said, W, fs) {
  const wide = (t) => t.length * fs * 0.54, words = said.split(" "); let rows = [said];
  if (wide(said) > W) { let cut = 1; while (cut < words.length - 1 && wide(words.slice(0, cut + 1).join(" ")) < wide(said) / 2 + fs) cut++; rows = [words.slice(0, cut).join(" "), words.slice(cut).join(" ")]; }
  const most = Math.max(...rows.map(wide)), end = x > W * 0.5 && x - 5 - most > -4, start = !end && x + 5 + most < W + 4, at = end ? x - 5 : start ? x + 5 : Math.max(0, W - most);
  return { svg: rows.map((t, i) => text(at, y + i * fs * 1.2, t, { a: end ? "end" : "start" })).join(""), lines: rows.length, under: !end && !start, from: end ? at - most : at, to: end ? at : at + most };
}

/** Can one well make it: the amount against tested wells, and the drop inside the well against the water it can lose. */
export function wellRoom(r, { W, fs = 15 }) {
  const c = r.capacity, w = W - 4, bar = fs * 1.5, marks = [c.best_nearby_gpm && [c.best_nearby_gpm, `largest yield listed within 25 miles, ${whole(c.best_nearby_gpm)}`], c.max_gpm && [c.max_gpm, `most the formula allows here, about ${rounded(c.max_gpm)}`]].filter(Boolean).sort((a, b) => a[0] - b[0]);
  const top = Math.max(c.needed_gpm, ...marks.map((m) => m[0])) * 1.04, k = w / top; const id = `w${++serial}-`; let y = fs * 1.2, s = `<defs>${goldDef(id)}</defs>` + text(0, y, `Gallons a minute asked for: ${c.needed_gpm < 10 ? c.needed_gpm.toFixed(1) : whole(c.needed_gpm)}`, { b: 1 }); y += fs * 0.6;
  s += box(0, y, w, bar, "none", `stroke="${INK}" stroke-width="1.4"`) + box(0, y, c.needed_gpm * k, bar, PUMP, `stroke="${INK}" stroke-width="1.4"`); // The labels go one under the other in the order that lets no mark's line run through another label.
  const stacked = (order) => { let row = 0; const list = order.map((m) => { const x = m[0] * k, yy = y + bar + fs * (1.35 + row * 1.25), said = markLabel(x, yy, m[1], w, fs); row += said.lines; return { x, yy, said }; }); return { row, crossed: list.some((a, i) => list.slice(i + 1).some((b) => b.x > a.said.from - 2 && b.x < a.said.to + 2)), svg: list.map(({ x, yy, said }) => line(x, y - 3, x, said.under ? y + bar + 4 : yy - fs * 0.3, INK, 2.2) + said.svg).join("") }; };
  const first = stacked(marks), other = stacked([...marks].reverse()), { row, svg: labels } = first.crossed && !other.crossed ? other : first; s += labels;
  y += bar + fs * (1.4 + row * 1.25 + 1.4); const d = c.drop_at_well_ft, room = c.water_in_hole_ft, r2 = w / Math.max(room, 1);
  s += text(0, y, `Water standing in the well: ${whole(room)} feet`, { b: 1 }); y += fs * 0.6;
  s += box(0, y, w, bar, WATER) + box(0, y, Math.min(w, d.p90 * r2), bar, PALE) + box(0, y, Math.min(w, d.p50 * r2), bar, `url(#${id}gold)`) + box(0, y, w, bar, "none", `stroke="${INK}" stroke-width="1.4"`);
  const x = Math.min(w, d.p50 * r2), said = c.runs_dry ? "One well would pump itself dry at this amount" : `Pumping this amount drops it ${feet(d.p50)} feet, range ${feet(d.p10)} to ${d.p90 >= room - 0.5 ? "the bottom" : feet(d.p90)}`;
  const note = markLabel(x, y + bar + fs * 1.35, said, w, fs); s += line(x, y - 3, x, y + bar + (note.under ? 4 : fs), INK, 2.2) + note.svg;
  return svg(W, y + bar + fs * (0.7 + note.lines * 1.2), s, c.sentence, fs);
}

/** Water level through pumping and recovery at a quarter mile, 1 mile and 5 miles. */
export function time(r, { W, H, fs = 15 }) {
  const t = r.time, days = r.scenario.days, end = days * 2, y0 = fs * 3.6, foot = fs * 1.9, w = W - fs * 6.2, k0 = w / end, top = nice(Math.max(0.01, ...t.series.map((q) => Math.max(...q.p50))) * 1.02), k = (H - y0 - foot) / top;
  let s = box(0, fs * 0.4, days * k0, fs * 1.7, PUMP, `stroke="${INK}" stroke-width="1.4"`) + text(7, fs * 1.6, `Pumping, ${whole(days)} days`, { b: 1, fill: "#000" }) + text(days * k0 + 8, fs * 1.6, "Pump off", { b: 1 });
  const step = stepFor(top, 4); for (let v = step; v <= top + 1e-9; v += step) s += line(0, y0 + v * k, w, y0 + v * k, "#8C928E", 0.8) + text(w + 6, y0 + v * k + 4, `${+v.toFixed(2)} ft`);
  const looks = [["6 0", 3], ["9 4", 2.6], ["2 4", 2.8]], ends = [];
  t.series.forEach((q, i) => {
    const back = t.recovery.series[i], up = [[0, 0], ...t.days.map((d, j) => [d, q.p50[j]])], down = [[0, q.p50.at(-1)], ...t.recovery.days.map((d, j) => [d, back.p50[j]])], p = [];
    // Between the days the engine gives, water levels follow the logarithm of time.
    const read = (list, d) => { const j = list.findIndex((z) => z[0] >= d); if (j <= 0) return list[Math.max(0, j)]?.[1] ?? list.at(-1)[1]; const [a, x] = list[j - 1], [b, y] = list[j], f = a ? Math.log(d / a) / Math.log(b / a) : d / b; return x + (y - x) * f; };
    for (let j = 0; j <= 90; j++) { const d = days * (j / 90) ** 2.2; p.push([d, read(up, d)]); } for (let j = 1; j <= 90; j++) { const d = days * (j / 90) ** 2.2; p.push([days + d, read(down, d)]); }
    s += `<path d="${path(p.map(([d, v]) => [d * k0, y0 + v * k]))}" fill="none" stroke="${WATER}" stroke-width="${looks[i][1]}" ${i ? `stroke-dasharray="${looks[i][0]}"` : ""} stroke-linejoin="round"/>`; const peak = q.p50.at(-1); s += `<circle cx="${n(days * k0)}" cy="${n(y0 + peak * k)}" r="4" fill="${PUMP}" stroke="${INK}" stroke-width="1.6"/>`; ends.push([y0 + peak * k, `${q.mi === 0.25 ? "¼ mile" : q.mi === 1 ? "1 mile" : `${q.mi} miles`}: ${feetShort(peak)} ft`, i]);
  });
  // The key stands low at the right, where the water has already come back up. Where that is too narrow, it goes under the drawing.
  const wide = Math.max(...ends.map((e) => e[1].length)) * fs * 0.56 + 52, under = wide > w * 0.42, kx = under ? 6 : Math.max(days * k0 + 12, Math.min(days * k0 + w * 0.17, w - wide)), ky = under ? H + fs * 0.6 : H - foot - fs * 4.5; if (!under) s += box(kx - 6, ky, wide, fs * 4.2, "#fff", 'rx="2"');
  ends.forEach((e, i) => { const y = ky + fs * (1.15 + i * 1.3); s += `<path d="M${n(kx)} ${n(y - fs * 0.35)}h30" stroke="${WATER}" stroke-width="${looks[e[2]][1]}" ${e[2] ? `stroke-dasharray="${looks[e[2]][0]}"` : ""}/>` + text(kx + 38, y, e[1], { b: 1 }); });
  s += line(0, y0, w, y0, INK, 1.8) + line(days * k0, fs * 2.1, days * k0, H - foot, INK, 1.2) + text(w + 6, y0 + 5, "Before", { size: fs * 0.95 });
  for (const f of [0.25, 0.5, 0.75, 1]) { const d = Math.round(end * f); s += line(d * k0, H - foot, d * k0, H - foot + 5, INK, 1.4) + text(d * k0, H - 4, `${f === 0.25 ? "Day " : ""}${whole(d)}`, { a: "middle" }); }
  return svg(W, H + (under ? fs * 5 : 0), s, "Water level through pumping and recovery at a quarter mile, 1 mile and 5 miles.", fs);
}

/** Low, best and high at each ring, as bars on one ruler. Where two sources disagree, both best values are marked and the bar covers both. */
export function ringBars(r, { W, fs = 15 }) {
  const two = r.second_answer?.rings, rows = r.rings.map((q) => { const o = two?.find((z) => z.mi === q.mi); return { ...q, other: o?.p50, low: Math.min(q.p10, o?.p10 ?? q.p10), high: Math.max(q.p90, o?.p90 ?? q.p90) }; }), rh = fs * 1.95, x0 = fs * 5.2, x1 = W - fs * (two ? 22 : 13.5), top = Math.max(0.01, ...rows.map((q) => q.high)), k = (x1 - x0) / top, cols = two ? [1, 7.4, 14.2] : [1, 5.4];
  if (W < fs * 40) return ringBarsNarrow(rows, two, top, { W, fs });
  let s = text(0, fs, "Distance", { b: 1 }) + text(x1 + fs * cols[0], fs, two ? "Well tests" : "Best", { b: 1 }) + (two ? text(x1 + fs * cols[1], fs, "USGS model", { b: 1 }) : "") + text(x1 + fs * cols.at(-1), fs, two ? "Range of both" : "Likely range", { b: 1 });
  rows.forEach((q, i) => {
    const y = fs * 1.6 + i * rh, m = y + rh / 2, base = m + fs * 0.35;
    s += line(0, y, W, y, "#8C928E", 0.8) + text(0, base, mileShort(q.mi)) + box(x0 + q.low * k, m - fs * 0.42, Math.max(1.5, (q.high - q.low) * k), fs * 0.84, PALE, `stroke="${INK}" stroke-width=".9"`) + line(x0 + q.p50 * k, m - fs * 0.62, x0 + q.p50 * k, m + fs * 0.62, WATER, 4);
    if (two) s += `<circle cx="${n(x0 + q.other * k)}" cy="${n(m)}" r="${n(fs * 0.34)}" fill="#fff" stroke="${WATER}" stroke-width="2.6"/>` + text(x1 + fs * cols[1], base, `${feetShort(q.other)} ft`, { b: 1 });
    s += text(x1 + fs * cols[0], base, `${feetShort(q.p50)} ft`, { b: 1 }) + text(x1 + fs * cols.at(-1), base, q.high < 0.01 ? "under 0.01 ft" : `${feetShort(q.low)} to ${feetShort(q.high)} ft`);
  });
  return svg(W, fs * 1.6 + rows.length * rh + 2, s, "Drop by distance: best estimate and likely range.", fs);
}

/** The same bars for a narrow screen: the numbers on one line and the bar under them, as wide as the drawing. */
function ringBarsNarrow(rows, two, top, { W, fs }) {
  const rh = fs * 3, edge = fs * 0.5, k = (W - edge * 2) / top, cols = two ? [0, 0.23, 0.45, 0.69] : [0, 0.3, 0.58], heads = two ? ["Distance", "Well tests", "USGS model", "Range of both"] : ["Distance", "Best", "Likely range"]; let s = heads.map((t, i) => text(cols[i] * W, fs, t, { b: 1 })).join("");
  rows.forEach((q, i) => {
    const y = fs * 1.6 + i * rh, base = y + fs * 1.2, m = y + fs * 2.15, said = [mileShort(q.mi), `${feetShort(q.p50)} ft`, ...(two ? [`${feetShort(q.other)} ft`] : []), q.high < 0.01 ? "under 0.01 ft" : `${feetShort(q.low)} to ${feetShort(q.high)} ft`];
    s += line(0, y, W, y, "#8C928E", 0.8) + said.map((t, j) => text(cols[j] * W, base, t.replace("<", "&lt;"), { b: j && j < said.length - 1 ? 1 : 0 })).join("") + box(edge + q.low * k, m - fs * 0.36, Math.max(1.5, (q.high - q.low) * k), fs * 0.72, PALE, `stroke="${INK}" stroke-width=".9"`) + line(edge + q.p50 * k, m - fs * 0.55, edge + q.p50 * k, m + fs * 0.55, WATER, 4);
    if (two) s += `<circle cx="${n(edge + q.other * k)}" cy="${n(m)}" r="${n(fs * 0.32)}" fill="#fff" stroke="${WATER}" stroke-width="2.4"/>`;
  });
  return svg(W, fs * 1.6 + rows.length * rh + 2, s, "Drop by distance: best estimate and likely range.", fs);
}

/** Two sources that disagree, drawn alike on one ruler: best estimate and likely range of each. */
export function twoAnswers(r, mi, { W, fs = 15 }) {
  const t = r.second_answer, a = { p10: dropAtMile(r, mi, "p10"), p50: dropAtMile(r, mi), p90: dropAtMile(r, mi, "p90") }, b = t.here, small = W < fs * 40, lw = small ? 2 : fs * 13.5, k = (W - lw - fs * 9) / Math.max(a.p90, b.p90), rh = fs * (small ? 5 : 3.1), drop = small ? fs * 1.35 : 0; let s = "";
  [["Well tests", a], ["USGS model's rock values", b]].forEach(([name, q], i) => { const y = fs * 1.3 + drop + i * rh; s += text(0, small ? y - fs * 1.15 : y + fs * 0.35, name, { b: 1 }) + box(lw + q.p10 * k, y - fs * 0.6, Math.max(2, (q.p90 - q.p10) * k), fs * 1.2, PALE, `stroke="${INK}" stroke-width="1"`) + line(lw + q.p50 * k, y - fs * 0.85, lw + q.p50 * k, y + fs * 0.85, WATER, 4.5) + text(lw + q.p90 * k + 8, y + fs * 0.35, `${feetShort(q.p10)} to ${feetShort(q.p90)} ft`) + text(lw + q.p50 * k, y + fs * 1.75, `best ${feetShort(q.p50)} ft`, { b: 1, a: q.p50 * k < fs * 3 ? "start" : "middle" }); });
  return svg(W, fs * 1.3 + drop + rh * 2 - fs * (small ? 1.2 : 0.2), s, `Two answers at ${mileShort(mi)}: well tests ${feet(a.p50)} feet, the USGS model's rock values ${feet(b.p50)} feet.`, fs);
}

/** Ten equally likely answers at one distance, read off the low, best and high. */
export function tenAnswers(r, mi, { W, fs = 15 }) {
  const p = { low: dropAtMile(r, mi, "p10"), best: dropAtMile(r, mi), high: dropAtMile(r, mi, "p90") }, z = [-1.645, -1.036, -0.674, -0.385, -0.126, 0.126, 0.385, 0.674, 1.036, 1.645], lowest = Math.max(p.low, p.best * 1e-3);
  if (!(p.best > 0.001)) return null; const ten = z.map((v) => p.best * ((v < 0 ? lowest : p.high) / p.best) ** (Math.abs(v) / 1.2816)), rad = fs * 0.72, top = ten[9] * 1.05, k = (W - rad * 2 - fs * 3) / top, x0 = rad + 3, placed = []; let s = "";
  for (const v of ten) { const x = x0 + v * k; let y = -rad - 4; while (placed.some((q) => Math.hypot(q[0] - x, q[1] - y) < rad * 2 + 1.5)) y -= 2; placed.push([x, y, v >= p.low && v <= p.high]); }
  const y0 = 2 - Math.min(...placed.map((q) => q[1])) + rad; for (const [x, y, inside] of placed) s += `<circle cx="${n(x)}" cy="${n(y + y0)}" r="${n(rad)}" fill="${inside ? WATER : "#fff"}" stroke="${INK}" stroke-width="1.6"/>`;
  s += box(x0 + p.low * k, y0, Math.max(2, (p.high - p.low) * k), fs * 0.7, PALE, `stroke="${INK}" stroke-width="1"`) + `<path d="M${n(x0 + p.best * k)} ${n(y0 + fs * 0.7)}l-6 ${-fs * 0.7}h12z" fill="${INK}"/>` + line(0, y0 + fs * 0.7, W, y0 + fs * 0.7, INK, 1.6);
  const step = stepFor(top, 8); for (let v = 0; v <= top; v += step) s += line(x0 + v * k, y0 + fs * 0.7, x0 + v * k, y0 + fs * 1.1, INK, 1.4) + text(x0 + v * k, y0 + fs * 2.1, v ? +v.toFixed(2) : "0 ft", { a: "middle" });
  return svg(W, y0 + fs * 2.6, s, `Ten equally likely drops at ${miles(mi)} miles.`, fs);
}

/** How far the drop at 1 mile moves when one unknown at a time goes from its low to its high. */
export function drivers(r, { W, fs = 15, ground = "rock" }) {
  const NAMES = { T: `How easily water moves through the ${ground}`, S: `How much water the ${ground} gives up`, leakance: "How much leaks in from above", riverbed: "How open the riverbed is" }, best = r.rings.find((q) => q.mi === 1).p50, rows = r.sensitivity.map((q) => ({ input: q.input, low_ft: Math.min(q.low_ft, q.high_ft, best), high_ft: Math.max(q.low_ft, q.high_ft, best) })).sort((a, b) => (b.high_ft - b.low_ft) - (a.high_ft - a.low_ft)), small = W < 600, lw = small ? 0 : fs * 18.5, rh = small ? fs * 3.6 : fs * 2.1, top = Math.max(0.001, ...rows.map((q) => q.high_ft)), k = (W - lw - fs * 9) / top, x0 = lw + fs * 4; let s = "";
  rows.forEach((q, i) => { const y = i * rh + (small ? fs * 2.3 : fs * 0.95); s += small ? text(0, y - fs * 1.1, NAMES[q.input] ?? q.input, { b: 1 }) : text(0, y + fs * 0.35, NAMES[q.input] ?? q.input, { b: 1 }); s += box(x0 + q.low_ft * k, y - fs * 0.45, Math.max(2, (q.high_ft - q.low_ft) * k), fs * 0.9, PALE, `stroke="${INK}" stroke-width="1"`) + line(x0 + best * k, y - fs * 0.7, x0 + best * k, y + fs * 0.7, WATER, 4) + text(x0 + q.low_ft * k - 6, y + fs * 0.35, feetShort(q.low_ft), { a: "end" }) + text(x0 + q.high_ft * k + 6, y + fs * 0.35, `${feetShort(q.high_ft)} ft`); });
  return svg(W, rows.length * rh + fs * 0.4, s, "Which unknown moves the drop at 1 mile the most.", fs);
}
export { wallTicks, INK, WATER, PALE, PUMP, OVER, TAKEN, TAKEN_FILL, wellKind };
