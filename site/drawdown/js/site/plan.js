// Maps from above, in the plate's manner: a neat line with graticule ticks, stippled ground, rivers in blue with their
// names, the rings around the well, the town, every well on record by kind, a scale bar and a north arrow.
// Used for Figure 3 (the wells within 5 miles) and for the "From above" view of the block.
// The map never moves or zooms: hovering a well shows what it is, and a click only picks the well.
//
//   drawPlan({ result, site, size, reach, rings, ringDrops, cutLine, selected, towns, id }) -> SVG text
import { whole, miles, feet, safe } from "../lib/format.js";
import { wellKind } from "../lib/symbols.js";
import { feetFrom } from "../../engine/site.js";
import { leadOf } from "./lead.js";
import { spanNote } from "./findings.js";
import { INK, PAPER_HI, RED, HYDRO, stipple, line, label, wellSymbol, pumpSymbol, wellFill, textWidth, SANS, touches } from "./engrave.js";

const f1 = (v) => v.toFixed(1);
/** Miles east and north of the well. */
const eastNorth = (point, lat, lon) => { const f = feetFrom(point, { lat, lon }); return [f.x / 5280, f.y / 5280]; };
/** Degrees and minutes, the way map margins print them: 38°05′. */
const dm = (v) => { const a = Math.abs(v), d = Math.floor(a + 1e-9), m = Math.round((a - d) * 60); return `${m === 60 ? d + 1 : d}°${String(m === 60 ? 0 : m).padStart(2, "0")}′`; };
const KIND_WORDS = { domestic: "Home well", multi_family: "Shared home well", observation: "Observation well", public_supply: "Public supply well", high_yield: "High-yield well", other: "Well" };

/**
 * What a well is, in words, for the hover notes of the drawings. film = { day, drop } on a day of the film: the day, and the
 * well's drop then; null on the day the pump stops, which also has a range.
 */
export function wellNote(n, result, film = null) {
  const limit = result.scenario.limit_ft, by = leadOf(result) ? " by the statewide map" : "";          // the county runs give no drop at each well
  const deep = n.depth_ft ? `${whole(n.depth_ft)} ft deep` : "depth not on record";
  const fall = film ? film.drop : n.drop?.p50;
  const drop = n.drop ? `Drops ${feet(fall)} ft${film ? ` on day ${Math.round(film.day)}` : ""}${by}${film ? "" : spanNote(result, n.drop)}${fall > limit ? `, more than your ${limit} ft` : ""}.` : safe(n.why_not ?? "Not estimated.");
  return `<b>${n.name ? safe(n.name) + ", " : ""}${KIND_WORDS[n.kind] ?? wellKind(n.kind).name}, ${miles(n.dist_mi)} mi ${n.bearing}</b>. ${deep}. ${drop}`;
}

/**
 * One map, `size` pixels square, `reach` miles from the well to each side of the neat line.
 * dropOf(n): a neighbor's drop on the day shown, in feet.
 * rings: distances to draw; ringDrops: optional { mi: "6.9 ft" } words beside each ring; cutLine: { bearing, half } draws the cut.
 */
export function drawPlan({ result, site, size, reach, rings, ringDrops = null, cutLine = null, selected = null, towns = [], id = "pm", ticks = true, dropOf = (n) => n.drop?.p50 }) {
  const pad = ticks ? 28 : 4, inner = size - 2 * pad, k = inner / (2 * reach), point = site.point, limit = result.scenario.limit_ft;
  const p = (x, y) => [pad + (x + reach) * k, pad + (reach - y) * k], inside = ([x, y]) => x > pad && x < pad + inner && y > pad && y < pad + inner;
  const out = [`<defs><clipPath id="${id}-clip"><rect x="${pad}" y="${pad}" width="${f1(inner)}" height="${f1(inner)}"/></clipPath>${stipple(id + "-st", "#9A8F78")}</defs>`];
  out.push(`<rect x="${pad}" y="${pad}" width="${f1(inner)}" height="${f1(inner)}" fill="${PAPER_HI}"/><rect x="${pad}" y="${pad}" width="${f1(inner)}" height="${f1(inner)}" fill="url(#${id}-st)"/><g clip-path="url(#${id}-clip)">`);
  // Rivers, the larger ones drawn heavier.
  const rivers = (site.streams ?? []).map((s) => ({ ...s, pts: (s.lines ?? []).map((ln) => ln.map(([lon, lat]) => eastNorth(point, lat, lon))) }));
  for (const r of rivers) for (const ln of r.pts) if (ln.length > 1) out.push(`<path d="${line(ln.map(([x, y]) => p(x, y)))}" fill="none" stroke="${HYDRO}" stroke-width="${(r.order ?? 3) >= 6 ? 2 : (r.order ?? 3) >= 5 ? 1.5 : 1.1}" stroke-linejoin="round"/>`);
  const [cx, cy] = p(0, 0);
  rings.forEach((r) => out.push(`<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(r * k)}" fill="none" stroke="${INK}" stroke-width="1"${r >= 10 ? ' stroke-dasharray="5 4"' : ""}/>`));
  if (cutLine) {
    const b = cutLine.bearing * Math.PI / 180, e = cutLine.half * Math.sin(b), n = cutLine.half * Math.cos(b), [ax, ay] = p(-e, -n), [bx, by] = p(e, n);
    out.push(`<path d="M${f1(ax)} ${f1(ay)}L${f1(bx)} ${f1(by)}" stroke="${RED}" stroke-width="1.4" stroke-dasharray="7 4"/>`);
  }
  // Towns: a small square and the name, the largest first. The name stands at the left of its square where the right has no room.
  const words = [], took = [];
  const place = (x, y, text, cls, font, anchor = "start") => { const w = textWidth(text, font), b = { x: anchor === "end" ? x - w : x, y: y - 11, w, h: 14 }; if (took.some((t) => touches(t, b))) return false; took.push(b); words.push(label(x, y, text, cls, { anchor })); return true; };
  took.push({ x: cx - 12, y: cy - 12, w: 24, h: 24 });
  for (const t of towns.map((t) => ({ ...t, at: p(...eastNorth(point, t.lat, t.lon)) })).filter((t) => inside(t.at)).sort((a, b) => b.size - a.size).slice(0, 3)) {
    const [tx, ty] = t.at; out.push(`<rect x="${f1(tx - 3)}" y="${f1(ty - 3)}" width="6" height="6" fill="${INK}"/>`); const font = `600 14px ${SANS}`, fits = tx + 8 + textWidth(t.name, font) < pad + inner - 2; place(tx + (fits ? 8 : -8), ty + 4, t.name, "mp-t", font, fits ? "start" : "end");
  }
  // Wells on record, same aquifer on top, each with its own note for hover.
  for (const n of [...result.neighbors].sort((a, b) => !!a.drop - !!b.drop || (a.id === selected) - (b.id === selected))) {
    const [x, y] = p(...eastNorth(point, n.lat, n.lon)); if (!inside([x, y])) continue;
    const pick = n.id === selected;
    out.push(`<g class="w" data-id="${safe(n.id)}">${pick ? `<circle cx="${f1(x)}" cy="${f1(y)}" r="8" fill="none" stroke="${INK}" stroke-width="1.4"/>` : ""}${wellSymbol(n.kind, x, y, { r: n.drop ? 3.8 : 3.1, fill: wellFill(n, limit, dropOf(n)), width: 1.1 })}<circle cx="${f1(x)}" cy="${f1(y)}" r="9" fill="transparent"/></g>`);
  }
  for (const o of result.scenario.others ?? []) { const [x, y] = p(...eastNorth(point, o.lat, o.lon)); if (inside([x, y])) out.push(pumpSymbol(x, y, 0.7)); }
  out.push("</g>");
  out.push(pumpSymbol(cx, cy, 0.95));
  // Ring words, then river names where they find room.
  rings.forEach((r) => { const a = 40 * Math.PI / 180, x = cx + r * k * Math.cos(a) + 4, y = cy - r * k * Math.sin(a) - 4; if (!(y > pad + 12 && x < pad + inner - 40)) return;
    // Words that would run across the neat line stand inside the ring instead, to the left of the same spot.
    const text = ringDrops?.[r] ? `${miles(r)} mi: ${ringDrops[r]}` : `${miles(r)} mi`, font = `${ringDrops ? 650 : 500} 13.5px ${SANS}`, fits = x + textWidth(text, font) < pad + inner - 2; place(fits ? x : x - 10, fits ? y : y + 20, text, ringDrops ? "mp-c" : "mp-s", font, fits ? "start" : "end"); });
  // River names: the larger rivers first, then the ones closest to the well, each set beside its own line and inside the neat line.
  const close = (r) => Math.min(...r.pts.flat().map(([x, y]) => Math.hypot(x, y)), 99), byName = new Map();
  for (const r of rivers.filter((q) => q.name)) { const have = byName.get(r.name); if (!have) byName.set(r.name, { ...r, near: close(r) }); else { have.pts = [...have.pts, ...r.pts]; have.near = Math.min(have.near, close(r)); } }
  const named = [...byName.values()].filter((r) => r.near < reach).sort((a, b) => ((b.order ?? 3) >= 5) - ((a.order ?? 3) >= 5) || a.near - b.near);
  let put = 0;
  for (const r of named) {
    if (put >= 3) break;
    const font = "italic 400 14.5px Georgia, serif", w = textWidth(r.name, font), pts = r.pts.flat().map(([x, y]) => p(x, y)).filter(([x, y]) => x > pad + 8 && x + w < pad + inner - 14 && y > pad + 30 && y < pad + inner - 34);
    for (const at of [0.5, 0.35, 0.65, 0.2, 0.8]) { const q = pts[Math.floor(pts.length * at)]; if (q && (place(q[0] + 6, q[1] + 15, r.name, "mp-r", font) || place(q[0] + 6, q[1] - 7, r.name, "mp-r", font))) { put++; break; } }
  }
  out.push(words.join(""));
  // Neat line, ticks of latitude and longitude, scale bar and north arrow.
  out.push(`<rect x="${pad}" y="${pad}" width="${f1(inner)}" height="${f1(inner)}" fill="none" stroke="${INK}" stroke-width="1.2"/>`);
  if (ticks) {
    out.push(`<rect x="${pad - 4}" y="${pad - 4}" width="${f1(inner + 8)}" height="${f1(inner + 8)}" fill="none" stroke="${INK}" stroke-width=".5"/>`);
    const kx = 69.17 * Math.cos(point.lat * Math.PI / 180), step = reach > 8 ? 5 / 60 : 2.5 / 60, every = 2;          // a short tick every step, a labeled one every other
    const lat0 = point.lat - reach / 69.05, lat1 = point.lat + reach / 69.05, lon0 = point.lon - reach / kx, lon1 = point.lon + reach / kx;
    for (let v = Math.ceil(lat0 / step) * step, i = Math.round(Math.ceil(lat0 / step)); v < lat1; v += step, i++) {
      const [, yy] = p(0, (v - point.lat) * 69.05), big = i % every === 0, L = big ? 6 : 3;
      out.push(`<path d="M${pad - 4} ${f1(yy)}h-${L}M${f1(pad + inner + 4)} ${f1(yy)}h${L}" stroke="${INK}" stroke-width=".9"/>`);
      if (big && yy > pad + 30 && yy < pad + inner - 30) out.push(`<text class="mp-g" x="${pad - 14}" y="${f1(yy)}" text-anchor="middle" transform="rotate(-90 ${pad - 14} ${f1(yy)})">${dm(v)}</text>`);
    }
    for (let v = Math.ceil(lon0 / step) * step, i = Math.round(Math.ceil(lon0 / step)); v < lon1; v += step, i++) {
      const [xx] = p((v - point.lon) * kx, 0), big = i % every === 0, L = big ? 6 : 3;
      out.push(`<path d="M${f1(xx)} ${pad - 4}v-${L}M${f1(xx)} ${f1(pad + inner + 4)}v${L}" stroke="${INK}" stroke-width=".9"/>`);
      if (big && xx > pad + 30 && xx < pad + inner - 30) out.push(`<text class="mp-g" x="${f1(xx)}" y="${f1(pad + inner + 21)}" text-anchor="middle">${dm(v)}</text>`);
    }
  }
  const bar = reach > 8 ? 5 : reach > 3 ? 2 : 1, unit = bar * k / 2, sx = pad + 14, sy = pad + inner - 16;
  out.push(`<rect x="${f1(sx)}" y="${f1(sy)}" width="${f1(unit)}" height="4.5" fill="${INK}" stroke="${INK}" stroke-width=".8"/><rect x="${f1(sx + unit)}" y="${f1(sy)}" width="${f1(unit)}" height="4.5" fill="${PAPER_HI}" stroke="${INK}" stroke-width=".8"/>`
    + label(sx, sy - 5, "0", "mp-s", { anchor: "middle" }) + label(sx + unit, sy - 5, miles(bar / 2), "mp-s", { anchor: "middle" }) + label(sx + 2 * unit, sy - 5, `${miles(bar)} mi`, "mp-s", { anchor: "middle" }));
  const nx = pad + inner - 20, ny = pad + inner - 32;
  out.push(`<path d="M${nx} ${ny - 22}L${nx + 6} ${ny + 3}L${nx} ${ny - 3}Z" fill="${INK}"/><path d="M${nx} ${ny - 22}L${nx - 6} ${ny + 3}L${nx} ${ny - 3}Z" fill="${PAPER_HI}" stroke="${INK}" stroke-width=".8"/>${label(nx, ny + 17, "N", "mp-s", { anchor: "middle" })}`);
  return out.join("");
}

/** Wells on record by kind, within 1 mile and within the search distance, for the table under the map. */
export function countsByKind(result) {
  const far = result.scenario.radius_mi ?? 5, kinds = new Map();
  for (const n of result.neighbors) { const c = kinds.get(n.kind) ?? { near: 0, all: 0 }; c.all++; if (n.dist_mi <= 1) c.near++; kinds.set(n.kind, c); }
  if (!kinds.has("public_supply")) kinds.set("public_supply", { near: 0, all: 0 });          // public supply wells matter most here, so a zero is said
  const order = ["domestic", "public_supply", "high_yield", "observation", "multi_family", "other"];
  return { far, rows: [...kinds.entries()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).map(([kind, c]) => ({ kind, name: wellKind(kind).short, ...c })) };
}
