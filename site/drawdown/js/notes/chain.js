// The front drawing: one real slice of Missouri ground, about 79 miles long, that turns from separate well logs
// into joined layers, then values, then a pumped well, and ends in the answer. Each step is one column.
import { paintBed, ROCKS, INK } from "../lib/rocks.js";
import { feet, range, safe, whole, countyLabel } from "../lib/format.js";
import { open } from "./figure.js";
import { leadOf, leadCurve } from "../site/lead.js";

const WATER = "#1F5F8B", GOLD = "#C98A12", UNITS = ["PCB", "STF", "SCU", "OZL", "OZM", "OZU", "OCU", "MIS", "PEN"];
const COLUMN_MI = 19.75, SKY = 1330, LOW = -880, FALL = 55;      // miles per column; elevations at the top (on a wide screen) and bottom of the drawing; feet of rock drawn per foot of drop
const EXAMPLE = { rate_gpd: 1000000, days: 180, depth_ft: 1050, casing_ft: null, bedrock_ft: null, unit: null, T_override: null, S_override: null, leakance_override: null, river: "auto", walls: "auto", others: [], limit_ft: 10, radius_mi: 5 };

/** Runs the real engine for the example well, so the answer here is the one the site screen gives. Returns the engine's result with `cone`, the curve to draw. */
export async function exampleAnswer(pump) {
  const [{ loadSite }, { assess }] = await Promise.all([import("../../engine/site.js"), import("../../engine/assess.js")]), root = new URL("../../", import.meta.url), scenario = { ...EXAMPLE, lat: pump[0], lon: pump[1] };
  const site = await loadSite({ lat: pump[0], lon: pump[1] }, { radius_mi: 5, get: (p) => open(new URL(p, root)) });
  const result = assess(scenario, site); if (!result.ok) throw new Error("no answer"); return { ...result, cone: coneOf(result, site) };
}
/** The drop by distance that is drawn: the run behind the big number (js/site/lead.js), or the statewide grid's where no county row leads. */
function coneOf(result, site) { const lead = leadOf(result); return lead ? leadCurve(result, site, lead) : result.profile; }

const at = (list, data, mile) => { const t = Math.min(data.at.length - 1, Math.max(0, mile / 0.5)), a = Math.floor(t), b = Math.min(data.at.length - 1, a + 1), p = list[a], q = list[b]; return p === null ? q : q === null ? p : p + (q - p) * (t - a); };

/** Paints the ground between two mile marks on a new canvas. */
function paint(data, result, m0, m1, w, h, k, TOP) {
  const c = document.createElement("canvas"); c.width = Math.round(w * k); c.height = Math.round(h * k); const g = c.getContext("2d"), W = c.width, H = c.height;
  const x = (m) => (m - m0) / (m1 - m0) * W, mile = (px) => m0 + px / W * (m1 - m0), y = (ft) => (TOP - ft) / (TOP - LOW) * H, land = (px) => y(at(data.ground, data, mile(px)));
  const from = 17.5, full = 25.5;                                      // the logs join into layers between these miles
  if (m1 > from) {
    const beds = document.createElement("canvas"); beds.width = W; beds.height = H; const b = beds.getContext("2d");
    const line = (list) => (px) => Math.max(land(px), y(at(list, data, mile(px)) ?? -9999));
    b.fillStyle = "#EFE8CC"; b.beginPath(); b.moveTo(0, land(0)); for (let px = 0; px <= W; px += 4) b.lineTo(px, land(px)); b.lineTo(W, H); b.lineTo(0, H); b.fill();
    for (const u of UNITS) { const L = data.layers[u]; paintBed(b, u, 0, W, line(L.top), u === "PCB" ? () => H + 9 : line(L.bot), 12 * k, k); }
    b.fillStyle = ROCKS.ALV.fill; for (let i = 0; i < data.at.length; i++) if (data.sand[i] && data.at[i] >= m0 - 1 && data.at[i] <= m1) { const px = x(data.at[i] - 0.25), wide = x(data.at[i] + 0.25) - px + 1; b.fillRect(px, land(px + wide / 2), wide, 7 * k); }
    b.globalCompositeOperation = "destination-in"; const fade = b.createLinearGradient(x(from), 0, x(full), 0); fade.addColorStop(0, "rgba(0,0,0,0)"); fade.addColorStop(1, "#000"); b.fillStyle = fade; b.fillRect(0, 0, W, H); g.drawImage(beds, 0, 0);
  }
  g.strokeStyle = INK; g.lineWidth = 2.4 * k; g.beginPath(); for (let px = 0; px <= W; px += 3) px ? g.lineTo(px, land(px)) : g.moveTo(px, land(px)); g.stroke();
  let last = -9; const wide = 11 * k;                                  // the logs, as tubes filled with what was found
  for (const w of [...data.logs].sort((a, b) => b.depth - a.depth).filter((w, i, all) => !all.slice(0, i).some((o) => Math.abs(o.at - w.at) < 1.05)).sort((a, b) => a.at - b.at)) {
    if (w.at < m0 - 1 || w.at > Math.min(m1, 43) || w.at - last < 0) continue; last = w.at; const px = Math.max(x(w.at), wide * 0.8), lift = at(data.ground, data, w.at);
    for (const [u, a, b] of w.stack) paintBed(g, u === "OVB" || !ROCKS[u] ? "SOIL" : u, px - wide / 2, px + wide / 2, () => y(lift - a), () => y(lift - b), 7 * k, 0.8 * k, { outline: false });
    g.lineWidth = 1.5 * k; g.strokeRect(px - wide / 2, y(lift), wide, y(lift - w.depth) - y(lift));
  }
  const mid = (u, m) => (at(data.layers[u].top, data, m) + at(data.layers[u].bot, data, m)) / 2;
  if (m1 > 40 && m0 < 59) for (const u of ["MIS", "OZM", "OZL", "STF"]) {   // arrows: longer and thicker where water moves more easily
    const strong = Math.log10(data.values[u][1]) / 4, long = 1.2 + 8 * strong ** 2, m = 45.2 - long / 2; arrows(g, x(m), y(mid(u, 45)), x(m + long), k * (1.6 + 5 * strong ** 2));
  }
  if (result && m1 > 60) {
    const p = data.pump_at, lift = at(data.ground, data, p), rest = lift - result.well.static_ft, prof = result.cone, drop = (m) => { const d = Math.max(0.05, Math.abs(m - p)), i = prof.mi.findIndex((v) => v >= d); if (i <= 0) return prof.p50[i < 0 ? prof.p50.length - 1 : 0]; const t = (Math.log(d) - Math.log(prof.mi[i - 1])) / (Math.log(prof.mi[i]) - Math.log(prof.mi[i - 1])); return prof.p50[i - 1] + (prof.p50[i] - prof.p50[i - 1]) * t; };
    const level = (px) => y(rest - FALL * drop(mile(px))), start = Math.max(0, x(59.6)), px = x(p), foot = y(lift - EXAMPLE.depth_ft);
    // At this scale the cone is taller than the well beside it, so the cone is drawn down to the foot of the well and no farther.
    g.save(); g.beginPath(); g.rect(0, 0, W, foot); g.clip();
    g.fillStyle = WATER; g.globalAlpha = 0.24; g.beginPath(); g.moveTo(start, y(rest)); for (let px = start; px <= W; px += 2) g.lineTo(px, level(px)); g.lineTo(W, y(rest)); g.fill(); g.globalAlpha = 1;
    g.strokeStyle = WATER; g.lineWidth = 1.6 * k; g.setLineDash([3 * k, 6 * k]); g.beginPath(); g.moveTo(start, y(rest)); g.lineTo(W, y(rest)); g.stroke(); g.setLineDash([]); g.lineWidth = 4 * k; g.beginPath(); for (let px = start; px <= W; px += 2) px === start ? g.moveTo(px, level(px)) : g.lineTo(px, level(px)); g.stroke(); g.restore();
    g.strokeStyle = INK; g.lineWidth = 9 * k; g.beginPath(); g.moveTo(px, land(px) - 16 * k); g.lineTo(px, y(lift - (result.well.open_from_ft ?? 500))); g.stroke(); g.lineWidth = 7 * k; g.setLineDash([5 * k, 4 * k]); g.beginPath(); g.moveTo(px, y(lift - (result.well.open_from_ft ?? 500))); g.lineTo(px, foot); g.stroke(); g.setLineDash([]);
    g.fillStyle = GOLD; g.lineWidth = 1.8 * k; g.fillRect(px - 11 * k, land(px) - 28 * k, 22 * k, 15 * k); g.strokeRect(px - 11 * k, land(px) - 28 * k, 22 * k, 15 * k);
    for (const m of [p - 6, p - 3.6, p + 3.6, p + 6, p + 8.4]) down(g, x(m), y(at(data.layers.OCU.top, data, m)) - 4 * k, y(at(data.layers.OCU.bot, data, m)) + 12 * k, k);
  }
  return c;
}
function arrows(g, x0, y, x1, wide) { g.strokeStyle = WATER; g.fillStyle = WATER; g.lineWidth = wide; g.beginPath(); g.moveTo(x0, y); g.lineTo(x1 - wide * 1.6, y); g.stroke(); g.beginPath(); g.moveTo(x1, y); g.lineTo(x1 - wide * 2.4, y - wide * 1.5); g.lineTo(x1 - wide * 2.4, y + wide * 1.5); g.fill(); }
function down(g, x, y0, y1, k) { g.strokeStyle = WATER; g.fillStyle = WATER; g.lineWidth = 2.2 * k; g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y1 - 5 * k); g.stroke(); g.beginPath(); g.moveTo(x, y1); g.lineTo(x - 4.5 * k, y1 - 7 * k); g.lineTo(x + 4.5 * k, y1 - 7 * k); g.fill(); }

// The second value of a DISAGREEMENT, in few words: this line has to fit beside the drawing. Any other source is named by the engine's own label.
const SECOND = { statewide_grid: "the statewide map", usgs_model_county_median: "the USGS model" };
/** Which two values a DISAGREEMENT is between: not always the two answers named before it (engine/method.js disagreementOf). "" without a ratio. */
const splitWords = ({ by, model, ratio }) => (ratio === null ? "" : `the county's ${by === "workbook_row" ? "tests" : "value"} and ${SECOND[model.source] ?? model.label} are ${+ratio.toFixed(1)} times apart`);

/**
 * Which values the example's answer used, in words. As on the site screen (js/site/lead.js, DEC-85), the big number is
 * the DNR county workbook's central value where the well's county and aquifer have a row (result.mgs_method,
 * ARCHITECTURE section 6), and the statewide map runs as the second answer; with no row, the statewide map's answer.
 */
export function valuesLine(result) {
  const m = result?.mgs_method, used = m?.values_used;
  if (!used) return "From the statewide map.";
  if (!leadOf(result)) return "From the statewide map. The DNR county workbook has no row for this aquifer here.";
  const [county, slot] = String(used.row_key ?? "").split("|"), row = county ? ` row for ${countyLabel(county)}${slot ? ", " + slot : ""}` : "";
  const pairs = [m.disagreement, m.disagreement?.also].filter(Boolean).map(splitWords).filter(Boolean), split = pairs.length ? ` On how easily water moves (T), ${pairs.join("; ")}.` : "";
  return `The central value from the DNR county workbook${row}. The statewide map, the second answer, gives ${feet(result.rings.find((q) => q.mi === 1)?.p50)} ft.${split}`;
}

/**
 * For the caption: the rock value behind the answer. The values labeled in the rock are the statewide map's (data.values),
 * and the answer uses the county workbook's where the well's county and aquifer have a row. "" where none leads.
 */
export function valueWords(result) {
  const lead = leadOf(result);
  return lead ? `The answer uses the DNR county workbook's value for ${countyLabel(lead.used.county)}, ${whole(lead.central.T)} square feet a day.` : "";
}

/** Builds the five columns. Calls answered(result) once the example is worked out. Returns stop(). */
export function showChain(el, data, pages, notes, answered = () => {}) {
  const one = (id) => notes.find((n) => n.id === id);
  el.innerHTML = `<ol class="nt-chain">${pages.steps.map((s) => `<li class="step-${s.id}"><div class="nt-step"><h2>${safe(s.title)}</h2><p>${safe(s.say)}</p></div><div class="nt-slice" ${s.id === "answer" ? 'aria-live="polite"' : ""}></div><ul class="nt-links">${notes.filter((n) => n.step === s.id).map((n) => `<li><a href="#/notes/${n.id}">${safe(n.title)}</a><p>${safe(n.one)}</p></li>`).join("")}</ul></li>`).join("")}</ol>`;
  const slices = [...el.querySelectorAll(".nt-slice")]; let result = null, failed = false, lastW = 0, lastH = 0, live = true;
  let tops = [SKY, SKY, SKY, SKY];                                     // on a phone each piece gets its own sky, so no space is wasted
  const y = (ft, i) => (tops[i] - ft) / (tops[i] - LOW) * 100, spot = (m, i) => (m - i * COLUMN_MI) / COLUMN_MI * 100, mid = (u, m) => (at(data.layers[u].top, data, m) + at(data.layers[u].bot, data, m)) / 2, v = data.values, big = (n) => whole(+n.toPrecision(2));
  const plate = (id, text, m, ft, i, how = "") => `<a class="nt-tag ${how}" href="#/notes/${id}" style="left:${spot(m, i).toFixed(1)}%;top:${y(ft, i).toFixed(1)}%">${text}</a>`;
  const tags = () => [
    plate("wells", "A driller's log", 9.2, 1215, 0) + plate("bedrock-column", "Each color is a rock", 4.6, 60, 0),
    plate("bedrock-column", "Limestone", 33, mid("MIS", 33), 1) + plate("bedrock-column", "Shale", 36.4, mid("OCU", 36.4), 1) + plate("bedrock-column", "Ozark rock", 32.6, mid("OZL", 32.6), 1) + plate("bedrock-column", "Basement", 34.5, -800, 1),
    plate("bedrock-values", `${big(v.OZL[1])}<small>square feet a day,<br>statewide map</small>`, 53.6, mid("OZL", 53) + 90, 2) + plate("range", `Range ${big(v.OZL[0])} to ${big(v.OZL[2])}`, 49.6, mid("OZL", 53) - 260, 2) + plate("bedrock-values", big(v.MIS[1]), 53.4, mid("MIS", 53), 2) + plate("bedrock-values", big(v.STF[1]), 53.4, mid("STF", 53), 2),
    plate("leaky", "Leaks in", 75.6, mid("OCU", 75.6) + 120, 3) + plate("formulas", "The drop", 62.9, mid("OZM", 63) - 300, 3) + plate("river-edge", "River sand", 63.9, 945, 3)
  ];
  /** Draws at the current width: one long picture on a wide screen, one per step on a narrow one. */
  function paintAll(paper) {
    const w = paper?.w ?? slices[0].clientWidth, h = paper?.h ?? slices[0].clientHeight, k = Math.min(2, Math.max(1.5, devicePixelRatio || 1)), joined = !paper && slices[1].getBoundingClientRect().top === slices[0].getBoundingClientRect().top; lastW = w; lastH = h; if (!w) return;
    tops = tops.map((_, i) => (joined ? SKY : Math.max(...data.ground.slice(i * COLUMN_MI * 2, (i + 1) * COLUMN_MI * 2 + 1)) + [130, 60, 60, 230][i]));
    const whole_ = joined ? paint(data, result, 0, 4 * COLUMN_MI, 4 * w, h, k, SKY) : null, words = tags();
    for (let i = 0; i < 4; i++) { let c; if (whole_) { c = document.createElement("canvas"); c.width = Math.round(w * k); c.height = whole_.height; c.getContext("2d").drawImage(whole_, -Math.round(i * w * k), 0); } else c = paint(data, result, i * COLUMN_MI, (i + 1) * COLUMN_MI, w, h, k, tops[i]); c.setAttribute("aria-hidden", "true"); slices[i].innerHTML = words[i]; slices[i].prepend(c); }
  }
  /** The end of the chain: the engine's own answer for the well in the drawing. */
  function answer() {
    if (failed) { slices[4].innerHTML = `<p>The example answer is not available right now.</p>`; return; } if (!result) { slices[4].innerHTML = `<p>Working out the example.</p>`; return; }
    // The same big number as the site screen: the county central value and its range where a row fits (js/site/lead.js).
    const lead = leadOf(result), mapNear = { p50: result.rings.find((q) => q.mi === 1).p50, p10: result.headline.p10, p90: result.headline.p90 };
    const near = lead && lead.at_mi === 1 ? { p50: lead.best, p10: lead.low, p90: lead.high } : mapNear;
    const later = !lead && result.peak?.text ? " " + safe(result.peak.text) : "", second = !lead && result.headline.second ? `<p>${safe(result.headline.second)}</p>` : "", link = `#/site?lat=${data.pump[0]}&lon=${data.pump[1]}&rate=${EXAMPLE.rate_gpd}&days=${EXAMPLE.days}&depth=${EXAMPLE.depth_ft}`;
    const spread = lead ? `Its range is <b>${range(near)}</b>${lead.worst === null ? "" : `; the worst case, where water moves least easily (low T), is <b>${feet(lead.worst)} ft</b>`}.` : `The likely range is <b>${range(near)}</b>.`;
    slices[4].innerHTML = `<div class="nt-answer"><p>Pump 1,000,000 gallons a day for 180 days from this well, 1,050 feet deep. Water in wells 1 mile away drops</p><strong>${feet(near.p50)}<span>ft</span></strong>${second}<p>${spread}${later} This is a screening estimate.</p><p class="nt-used">${safe(valuesLine(result))} <a href="#/notes/workbook?at=two-sources">Two value sources</a></p><a href="${link}">Open this well</a></div>`;
  }
  paintAll(); answer(); document.fonts?.ready.then(() => { if (live) paintAll(); });
  exampleAnswer(data.pump).then((q) => { if (!live) return; result = q; answer(); paintAll(); answered(q); }).catch((e) => { console.error(e); if (live) { failed = true; answer(); } });
  // The height follows the words of the last column, which wrap anew at each width, so the drawing is painted again for either.
  const moved = () => Math.abs(slices[0].clientWidth - lastW) > 1 || Math.abs(slices[0].clientHeight - lastH) > 1;
  let wait = 0; const watch = new ResizeObserver(() => { if (moved() && !wait) wait = requestAnimationFrame(() => { wait = 0; paintAll(); }); }); watch.observe(slices[0]);
  const toPaper = () => paintAll({ w: 310, h: 225 }), toScreen = () => paintAll(); addEventListener("beforeprint", toPaper); addEventListener("afterprint", toScreen);
  return () => { live = false; watch.disconnect(); removeEventListener("beforeprint", toPaper); removeEventListener("afterprint", toScreen); };
}
