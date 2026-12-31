// How the water is today: streams, observation wells, lakes and drought from data/conditions.json, with their dates.
// Every mark is filled with water from the bottom: empty = much below normal, half = normal, full = much above normal.
import { whole, longDate } from "../lib/format.js";

const LEVEL = { "Much below normal": 0, "Below normal": 0.28, Normal: 0.52, "Above normal": 0.76, "Much above normal": 1 };
export const DROUGHT = [
  { label: "No drought", fill: "#F3F0E4", line: "#6B5230", symbol: "" }, { label: "D0, abnormally dry", fill: "#E9DDC3", line: "#6B5230", symbol: "few" }, { label: "D1, moderate drought", fill: "#D8BF98", line: "#6B5230", symbol: "wide" },
  { label: "D2, severe drought", fill: "#BC9466", line: "#4A3216", symbol: "hatch" }, { label: "D3, extreme drought", fill: "#946540", line: "#2E1C0A", symbol: "cross", ink: "#FFFFFF" }, { label: "D4, exceptional drought", fill: "#5F3A20", line: "#F3E3CC", symbol: "cross", ink: "#FFFFFF" }
];
const SHAPES = { stream: "M-6.4-5.4H6.4L0 6Z", well: "M0-7L6 0 0 7-6 0Z", lake: "M-9-4.5H9Q8 5.5 0 5.5T-9-4.5Z" };
const paths = Object.fromEntries(Object.entries(SHAPES).map(([k, d]) => [k, new Path2D(d)])), SPAN = { stream: [-5.4, 6], well: [-7, 7], lake: [-4.5, 5.5] };

/** How high the water stands in a mark, so that half full looks half full in a shape that narrows downward. */
const tall = (kind, level) => { const v = Math.max(0, Math.min(1, level)); return kind === "stream" ? Math.sqrt(v) : v; };
/** One mark as SVG text, for keys and lines of text. */
export const icon = (kind, level = 0.52, px = 18) => { const [a, b] = SPAN[kind], y = b - (b - a) * tall(kind, level); return `<svg class="mark" width="${px}" height="${px}" viewBox="-10 -10 20 20" aria-hidden="true"><defs><clipPath id="w-${kind}-${Math.round(level * 100)}"><path d="${SHAPES[kind]}"/></clipPath></defs><path d="${SHAPES[kind]}" fill="#fff"/><rect x="-10" y="${y}" width="20" height="20" fill="#0B3FB8" clip-path="url(#w-${kind}-${Math.round(level * 100)})"/><path d="${SHAPES[kind]}" fill="none" stroke="#1F1B33" stroke-width="1.5"/></svg>`; };

/** The date most rows share. */
const usual = (list) => { const n = {}; for (const d of list) if (d) n[d] = (n[d] ?? 0) + 1; return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null; };
const short = (iso) => (iso ? longDate(iso).replace(/, \d{4}$/, "") : "date not available");
const rowsOf = (part) => part.rows.map((r) => Object.fromEntries(part.columns.map((k, i) => [k, r[i]])));

/** Reads the file and writes the four plain readings. */
export function readWater(data, ground) {
  const { grid, county, shapes } = ground, cellOf = (r) => grid.cell(r.lat, r.lon), here = (r) => { const i = cellOf(r); return i >= 0 && county[i] !== 255; };
  const streams = rowsOf(data.streams).filter((r) => r.in_missouri), wells = rowsOf(data.wells).filter((r) => r.in_missouri && r.data_status === "Current"), lakes = rowsOf(data.lakes).filter(here), dry = rowsOf(data.drought_counties);
  const marks = [
    ...streams.map((r) => ({ kind: "stream", lat: r.lat, lon: r.lon, level: LEVEL[r.percentile_class] ?? null, head: r.name, text: `${r.flow_cfs === null ? "Flow not available" : whole(r.flow_cfs) + " cubic feet a second"}. ${r.percentile_class === "Not ranked" || !r.percentile_class ? "Not ranked: the record is too short" : `${r.percentile_class}: ${r.percentile < 1 ? "lower than nearly all" : r.percentile > 99 ? "higher than nearly all" : `higher than ${r.percentile} percent of`} past flows for this date`}. ${short(r.flow_date)}.` })),
    ...wells.map((r) => ({ kind: "well", lat: r.lat, lon: r.lon, level: LEVEL[r.percentile_class] ?? null, head: `Observation well, ${r.name}`, text: `${r.level_ft === null ? "Level not available" : r.level_ft < 0 ? `Water stands ${whole(-r.level_ft)} ft above ground` : `Water ${whole(r.level_ft)} ft down`}, ${r.change_30d_ft === null ? "30-day change not available" : Math.abs(r.change_30d_ft) < 0.05 ? "steady over 30 days" : `${r.change_30d_ft > 0 ? "up" : "down"} ${Math.abs(r.change_30d_ft).toFixed(1)} ft in 30 days`}. ${r.percentile_class ?? "Not ranked"}. ${short(r.level_date)}.` })),
    ...lakes.map((r) => ({ kind: "lake", lat: r.lat, lon: r.lon, level: r.pct_full === null ? null : r.pct_full / 100, label: r.pct_full === null ? "" : `${Math.round(r.pct_full)}%`, name: r.lake_name, head: r.lake_name, text: `${r.pct_full === null ? "Percent full not available" : `${Math.round(r.pct_full)} percent full`}${r.ft_above_cons_top === null ? "" : `, ${Math.abs(r.ft_above_cons_top).toFixed(1)} ft ${r.ft_above_cons_top < 0 ? "below" : "above"} its usual full level`}. ${short(r.obs_date)}.` }))
  ];
  const ranked = (list) => list.filter((r) => r.percentile_class in LEVEL), low = (list) => list.filter((r) => LEVEL[r.percentile_class] < 0.5).length;
  const s = ranked(streams), w = ranked(wells), falling = wells.filter((r) => r.trend === "Falling").length, rising = wells.filter((r) => r.trend === "Rising").length, tally = (list) => `${list.filter((r) => LEVEL[r.percentile_class] === 0).length} much below, ${list.filter((r) => LEVEL[r.percentile_class] > 0.7).length} above normal`, group = data.statewide.lake_groups.find((g) => g.group_name === "Lakes in Missouri"), d = data.statewide.drought_latest, inDrought = d.d1 + d.d2 + d.d3 + d.d4;
  const level = Uint8Array.from({ length: county.length }, (_, i) => (county[i] === 255 ? 255 : 200)), dryBy = new Map(dry.map((r) => [r.geoid, r])), classOf = shapes.counties.map((k) => dryBy.get(k[1]));
  for (let i = 0; i < county.length; i++) if (county[i] !== 255 && classOf[county[i]]) level[i] = classOf[county[i]].dm_class + 1;
  return {
    marks, cells: level, classes: DROUGHT,
    answer: `<b>${low(s)} of ${s.length}</b> ranked streams and <b>${low(w)} of ${w.length}</b> ranked observation wells are below normal, and <b>${Math.round(inDrought)} percent</b> of Missouri is in drought.`,
    readings: [
      { kind: "stream", icon: icon("stream", 0.28, 20), name: "Streams", text: `${tally(s)}`, more: `${s.length} ranked gauges, flow of ${short(usual(streams.map((r) => r.flow_date)))}` },
      { kind: "well", icon: icon("well", 0.28, 20), name: "Wells", text: `${falling} fell, ${rising} rose in 30 days`, more: `${wells.length} observation wells, levels of ${short(usual(wells.map((r) => r.level_date)))}` },
      { kind: "lake", icon: icon("lake", 0.84, 20), name: "Lakes", text: group ? `${Math.round(group.pct_full)} percent full, ${Math.round(group.lb_1yr)} a year ago` : "Levels not available", more: group ? `${group.lakes_counted} of ${group.lakes_total} lakes, ${short(group.as_of)}` : "" },
      { kind: "drought", icon: '<svg class="mark" width="20" height="20" viewBox="-10 -10 20 20" aria-hidden="true"><path d="M-8-7H8V7H-8Z" fill="#BC9466" stroke="#1F1B33" stroke-width="1.5"/><path d="M-8 3L2-7M-4 7L8-5M4 7L8 3" stroke="#4A3216" stroke-width="1.5"/></svg>', name: "Drought", text: `${Math.round(d.d3 + d.d4)} percent extreme or worse`, more: `Share of the state, Drought Monitor map of ${short(d.map_date)}` }
    ],
    readAt(cell) { const r = classOf[county[cell]]; return r ? { head: r.dm_class < 0 ? "No drought" : DROUGHT[r.dm_class + 1].label.replace(/^D(\d), (.*)/, (_, n, t) => `${t[0].toUpperCase()}${t.slice(1)} (D${n})`), text: `${r.d1_d4_pct < 0.5 && r.d1_d4_pct > 0 ? "Under 1" : Math.round(r.d1_d4_pct)} percent of the county is in drought, map of ${short(r.map_date)}.` } : { head: "Not available", text: "No drought reading for this county." }; },
    table() {
      const count = (list, i) => { const k = ranked(list).filter((r) => { const c = cellOf(r); return c >= 0 && county[c] === i; }); return k.length ? `${low(k)} of ${k.length}` : "None ranked"; };
      return { note: `Streams and wells: how many of the ranked ones are below normal. Drought map of ${short(d.map_date)}.`, columns: ["County", "Drought, main class", "In drought, percent", "Streams below normal", "Wells below normal"], numbers: [2], rows: shapes.counties.map((k, i) => [k[0], classOf[i] ? (classOf[i].dm_class < 0 ? "None" : DROUGHT[classOf[i].dm_class + 1].label) : "Not available", classOf[i] ? Math.round(classOf[i].d1_d4_pct) : null, count(streams, i), count(wells, i)]) };
    }
  };
}

/** Repeatable order that has nothing to do with how dry a reading is, so thinning never tilts the picture. */
const lot = (m) => { let h = 7; for (const c of m.head + m.lat) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
let laid = { key: "" };
/**
 * Decides which marks are drawn. Each stands at its true place; where they crowd, only some have room. Lakes go first, then the
 * rest in a chance order, and `also` counts what was left out beside each mark. keepClear = boxes of town names.
 * Gives { placed: [{ m, x, y, also: { stream, well } }], total }.
 */
export function layMarks(water, solid, show, small, keepClear = []) {
  const { x: bx, y: by, w } = solid.box, key = [show, small, bx, by, w].join(); if (laid.key === key && laid.water === water) return laid;
  const gap = small ? 13 : 15, size = small ? 4 : 6, placed = [], left = [], blocks = keepClear.map((b) => b.slice());
  const list = water.marks.filter((m) => show === "all" || show === m.kind).sort((a, b) => (b.kind === "lake") - (a.kind === "lake") || lot(a) - lot(b));
  const free = (x, y) => !placed.some((p) => Math.hypot(p.x - x, p.y - y) < gap) && !blocks.some((b) => x + size > b[0] && x - size < b[2] && y + size > b[1] && y - size < b[3]);
  for (const m of list) {
    const [x, y] = solid.pointOf(m.lat, m.lon); if (m.kind !== "lake" && !free(x, y)) { left.push({ m, x, y }); continue; }
    placed.push({ m, x, y, also: { stream: 0, well: 0 } }); if (m.kind === "lake" && m.label && (!small || show === "lake")) blocks.push([x - 14, y, x + 14, y + 20]);
  }
  for (const o of left) { let best = null, far = Infinity; for (const p of placed) { const d = Math.hypot(p.x - o.x, p.y - o.y); if (d < far) { far = d; best = p; } } if (best) best.also[o.m.kind]++; }
  return laid = { key, water, placed, total: list.length };
}

/** Draws the marks on the land. picked = the mark under the pointer. */
export function drawMarks(c, laidOut, solid, show, picked, small) {
  const box = solid.box, size = small ? 0.66 : 0.92, order = { stream: 0, well: 1, lake: 2 }, taken = [];
  for (const { m, x: px, y: py } of laidOut.placed.slice().sort((a, b) => order[a.m.kind] - order[b.m.kind] || a.y - b.y)) {
    const [a, b] = SPAN[m.kind], path = paths[m.kind], k = size * (m === picked ? 1.5 : 1);
    c.save(); c.translate(px - box.x, py - box.y); c.scale(k, k); c.lineJoin = "round";
    if (m.level === null) { c.fillStyle = "#D3DDD5"; c.fill(path); c.strokeStyle = "#4A4660"; c.lineWidth = 1; c.stroke(path); c.restore(); continue; }
    c.fillStyle = "#fff"; c.fill(path); c.save(); c.clip(path); c.fillStyle = "#0B3FB8"; const y = b - (b - a) * tall(m.kind, m.level); c.fillRect(-10, y, 20, 20); c.restore();
    c.strokeStyle = "#1F1B33"; c.lineWidth = m.level < 0.5 ? 1.7 : 1.1; c.stroke(path); c.restore();
    if (m.kind === "lake" && m.label && (!small || show === "lake")) lakeName(c, m, px - box.x, py - box.y, k, show, taken);
  }
}
/** Percent full under a lake mark, with the lake's name when only lakes are shown. */
function lakeName(c, m, px, py, k, show, taken) {
  c.font = '640 12px "Commissioner", Arial, sans-serif'; c.textAlign = "center"; c.textBaseline = "top"; c.lineWidth = 4; c.strokeStyle = "#fff"; c.lineJoin = "round";
  const t = show === "lake" ? `${m.name.replace(/ Lake$|^Lake (of )?/, "")} ${m.label}` : m.label, w = c.measureText(t).width; let x = px, y = py + 7 * k;
  if (taken.some((o) => Math.abs(o[0] - x) < (o[2] + w) / 2 + 3 && Math.abs(o[1] - y) < 14)) { if (show !== "lake") return; x += w / 2 + 13 * k; y -= 14 * k; }
  taken.push([x, y, w]); c.strokeText(t, x, y); c.fillStyle = "#1F1B33"; c.fillText(t, x, y);
}
/** Boxes the marks cover, so other town names can keep clear of them. */
export const markBoxes = (laidOut) => laidOut.placed.map(({ x, y }) => [x - 5, y - 5, x + 5, y + 5]);
/** "Also here: 3 streams and 1 well." for marks that had no room, or nothing. */
export function alsoHere({ stream, well }) { const parts = [stream && `${stream} ${stream === 1 ? "stream" : "streams"}`, well && `${well} ${well === 1 ? "well" : "wells"}`].filter(Boolean); return parts.length ? `Also near here: ${parts.join(" and ")}, not drawn for lack of room.` : ""; }
/** The nearest drawn mark within reach of a point, or null: { m, also }. */
export function markNear(laidOut, x, y, reach = 13) { let best = null, far = reach; for (const p of laidOut.placed) { const d = Math.hypot(p.x - x, p.y - y); if (d < far) { far = d; best = p; } } return best; }
