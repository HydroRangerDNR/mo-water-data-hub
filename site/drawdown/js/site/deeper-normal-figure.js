// The picture for "Is that a big drop for this place?". Left: a usual year where it stands around the well's usual level, and the drop and the
// lowest on record hanging from that level.
// Right: the well's whole record on the same scale, so a foot is the same length everywhere. Water blue is measured water; gold is this pumping.
import { feet, feetShort, whole } from "../lib/format.js";
import { usualYear } from "../../engine/normal.js";

// Colors used when the page gives none. The page's own tokens are passed in as colors (deeper-common.js colorsOf), so the figure follows the stylesheet.
const COLORS = { ink: "#1D1A15", water: "#1F5F8B", pale: "#A9CBF2", gold: "#C98A12", rule: "#B5AB98", paper: "#FAF7F0" };
const ROOM_ABOVE = 58, ROOM_BELOW = 26, KEY_GAP = 34, NARROW = 700;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Aug 5, 2012" from "2012-08-05". */
export const shortDay = (iso) => `${MONTHS[+iso.slice(5, 7) - 1]} ${+iso.slice(8, 10)}, ${iso.slice(0, 4)}`;
/** Years as a number with a fraction, from "2012-08-05". */
const yearNumber = (iso) => +iso.slice(0, 4) + (+iso.slice(5, 7) - 1) / 12 + (+iso.slice(8, 10) - 1) / 365;

/** How deep the picture must reach. A very high end of the likely range is cut, so it cannot flatten everything else. */
export function reachOf(well, drop) {
  const most = Math.max(drop.p50, drop.second ?? 0), needed = Math.max(well.lowest + drop.p50, usualYear(well).top + well.swing_wild, well.usual + most * 1.03), full = well.usual + drop.p90;
  const top = Math.min(well.highest, usualYear(well).top), limit = top + (needed - top) * 1.35;
  return { top, bottom: Math.max(needed, Math.min(full, limit)), cut: full > limit && full > needed };
}

/** Moves labels apart so none sits on another, keeping their order. */
function spread(labels, gap, low, high) {
  labels.sort((a, b) => a.y - b.y); labels.forEach((l, i) => { l.at = Math.max(low, l.y, i ? labels[i - 1].at + gap : low); });
  for (let i = labels.length - 1, limit = high; i >= 0; i--) { labels[i].at = Math.min(labels[i].at, limit); limit = labels[i].at - gap; }
  return labels;
}

/** A step for the depth scale that gives four to seven lines. */
const niceStep = (span) => [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200].find((s) => span / s <= 6) ?? 500;

/** The three lengths. y(depth) places a depth; x0 and w are the space they have. */
function threeBars({ well, drop }, reach, y, x0, w, c) {
  const each = w / 3, thick = Math.min(54, each * 0.5), short = each < 118, two = drop.second !== null, year = usualYear(well), at = (i) => x0 + i * each + 4;
  const bar = (x, wide, from, to, fill) => `<rect x="${x}" y="${y(from)}" width="${wide}" height="${Math.max(2, y(to) - y(from))}" fill="${fill}" stroke="${c.ink}" stroke-width="1.5"/>`;
  const span = (i, a, b, cut) => { const x = at(i) + thick + 10, ya = y(a), yb = Math.min(y(b), y(reach.bottom)); return `<path d="M${x - 5} ${ya}h10M${x} ${ya}V${yb}${cut ? `M${x - 5} ${yb - 7}L${x} ${yb}L${x + 5} ${yb - 7}` : `M${x - 5} ${yb}h10`}" fill="none" stroke="${c.ink}" stroke-width="2.5"/>`; };
  // A missing value is said in words, in the smaller type of the names, so it fits its own column.
  const title = (i, from, name, value, missing = false) => `<text class="bar-name" x="${at(i)}" y="${y(from) - 31}">${name}</text><text class="${missing ? "bar-none" : "bar-value"}" x="${at(i)}" y="${y(from) - 9}">${value}</text>`;
  const low = Math.max(0, well.lowest - well.usual), pumped = two ? [drop.p50, drop.second] : [drop.p50];
  return title(0, year.top, short ? "Usual year" : "A usual year", `${feet(well.swing)} ft`) + bar(at(0), thick, year.top, year.bottom, c.water) + span(0, year.top + well.swing_quiet, year.top + well.swing_wild)
    + title(1, well.usual, "This pumping", drop.none ? "not available" : `${pumped.map(feetShort).join(" or ").replace(/</g, "&lt;")}${two && short ? "" : " ft"}`, drop.none) + (drop.none ? "" : pumped.map((v, i) => bar(at(1) + i * thick / 2, thick / pumped.length, well.usual, well.usual + v, c.gold)).join("")) + (drop.p90 >= 0.05 && drop.p90 > drop.p10 * 1.002 ? span(1, well.usual + drop.p10, well.usual + drop.p90, reach.cut) : "")
    + title(2, well.usual, short ? "Record low" : "Lowest on record", `${feet(Math.max(low, 0.01))} ft${short ? "" : " lower"}`) + bar(at(2), thick, well.usual, well.lowest, c.pale);
}

/** The record as one line of monthly averages with the month's own range behind it. Missing months leave a gap. */
function recordShapes(months, x, y, floor, c) {
  const [y0, m0] = months.from.split("-").map(Number), at = (i) => x(y0 + (m0 - 1 + i + 0.5) / 12), runs = []; let run = null;
  months.mean.forEach((v, i) => { if (v === null) { run = null; return; } if (!run) runs.push(run = []); run.push(i); });
  const P = (i, list) => `${at(i).toFixed(1)} ${y(list[i] / 10).toFixed(1)}`;
  return runs.map((r) => { const half = (x(1 / 12 + 2000) - x(2000)) / 2, a = r[0], b = r[r.length - 1], line = r.map((i) => P(i, months.mean)).join("L"), left = (at(a) - half).toFixed(1), right = (at(b) + half).toFixed(1), ya = y(months.mean[a] / 10).toFixed(1), yb = y(months.mean[b] / 10).toFixed(1);
    return `<path d="M${left} ${floor}V${ya}L${line}L${right} ${yb}V${floor}Z" fill="${c.pale}" opacity=".5"/><path d="M${r.map((i) => P(i, months.high)).join("L")}L${[...r].reverse().map((i) => P(i, months.low)).join("L")}Z" fill="${c.water}" opacity=".32" stroke="${c.water}" stroke-opacity=".32" stroke-width="1"/><path d="M${left} ${ya}L${line}L${right} ${yb}" fill="none" stroke="${c.water}" stroke-width="1.75" stroke-linejoin="round"/>`; }).join("");
}

/** What a year's button says to a screen reader, and under the picture. */
export function yearWords(row, drop, day) {
  const place = `Year ending September ${row.water_year}`;
  if (!row.full) return { head: place, text: `Not a full year of good readings (${whole(row.days)} days${row.days >= 300 ? ", some months short" : ""}), so it is not counted. What was read: ${feet(row.high_ft)} to ${feet(row.low_ft)} ft down.` };
  const moved = row.low_ft - row.high_ft, down = (v) => (v < 0 ? `${feet(-v)} ft above ground` : `${feet(v)} ft down`);
  return { head: place, text: `Highest ${down(row.high_ft)} (${day(row.high_day)}), lowest ${down(row.low_ft)} (${day(row.low_day)}). It moved ${feet(moved)} ft.${drop.none ? "" : ` This pumping on top of that low: ${down(row.low_ft + drop.p50)}.`}` };
}

/**
 * Draws the picture into box and returns { mark(year) }, which lights one year.
 * data = { well, months, rows, drop }; drop.none = no drop is given, so nothing is drawn in gold. onYear(year, how) is called with "look" (hover or focus), "keep" (click) or "leave".
 */
export function drawFigure(box, data, { onYear, say, year, colors = {} }) {
  const c = { ...COLORS, ...colors }, { well, months, rows, drop } = data, W = box.clientWidth, narrow = W < NARROW, reach = reachOf(well, drop), span = Math.max(0.5, reach.bottom - reach.top);
  const plot = narrow ? 250 : 330, k = plot / span, first = Math.min(rows[0].water_year - 0.75, yearNumber(well.first)), last = Math.max(rows[rows.length - 1].water_year + 0.75, yearNumber(well.last));
  const gutter = narrow ? 98 : 128, scale = narrow ? 34 : 46, barsW = narrow ? W : Math.max(300, Math.min(400, W * 0.31)), hx = narrow ? gutter : barsW + gutter, hw = W - hx - scale;
  const barsFrom = narrow ? usualYear(well).top : reach.top, barsTop = ROOM_ABOVE - (barsFrom - reach.top) * k, barsH = narrow ? ROOM_ABOVE + (reach.bottom - barsFrom) * k + 14 : ROOM_ABOVE + plot + ROOM_BELOW;
  const shift = narrow ? barsH + 34 : 0, yBars = (v) => barsTop + (v - reach.top) * k, y = narrow ? (v) => shift + (v - reach.top) * k : yBars, x = (t) => hx + (t - first) / (last - first) * hw;
  const H = narrow ? shift + plot + ROOM_BELOW : barsH, floor = y(reach.bottom), usualY = y(well.usual), withY = y(well.usual + drop.p50), lowY = y(well.lowest);
  const step = niceStep(span), marks = []; for (let v = Math.ceil(reach.top / step) * step; v <= reach.bottom + 1e-6; v += step) marks.push(+v.toFixed(2));
  const everyYears = (last - first) / (hw / 58), yearStep = [1, 2, 5, 10, 20].find((s) => s >= everyYears) ?? 20, ticks = []; for (let t = Math.ceil(first / yearStep) * yearStep; t <= last - (narrow ? 1 : 0.4); t += yearStep) ticks.push(t);
  const keys = spread([{ y: usualY, name: "Usual level", v: well.usual, color: c.ink }, { y: withY, name: narrow ? "With drop" : "With this drop", v: well.usual + drop.p50, color: c.gold }, { y: lowY, name: narrow ? "Record low" : "Lowest on record", v: well.lowest, color: c.water }].filter((l) => !(drop.none && l.color === c.gold)), KEY_GAP, y(reach.top) + 4, floor - 4);
  const depth = (v) => (v < 0 ? `${feet(-v)} ft above` : `${feet(v)} ft down`), kx = hx - gutter;
  box.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">
    <defs><clipPath id="normal-clip"><rect x="${hx}" y="${y(reach.top) - 2}" width="${hw}" height="${plot + 4}"/></clipPath></defs>
    ${marks.map((v) => `<path d="M${hx} ${y(v)}H${hx + hw}" stroke="${c.rule}" stroke-width="1" opacity=".55"/><text class="scale" x="${hx + hw + 7}" y="${y(v) + 4.5}">${v < 0 ? "+" + -v : v}</text>`).join("")}
    <g clip-path="url(#normal-clip)">${recordShapes(months, x, y, floor, c)}</g>
    <path d="M${hx} ${usualY}H${hx + hw}" stroke="${c.ink}" stroke-width="1.5"/><path d="M0 ${yBars(well.usual)}H${barsW - (narrow ? 0 : 6)}" stroke="${c.ink}" stroke-width="1.5"/>
    ${drop.none ? "" : `<path d="M${hx} ${withY}H${hx + hw}" stroke="${c.ink}" stroke-width="5"/><path d="M${hx} ${withY}H${hx + hw}" stroke="${c.gold}" stroke-width="2.5"/>`}
    <circle cx="${x(yearNumber(well.lowest_day))}" cy="${lowY}" r="5.5" fill="${c.paper}" stroke="${c.water}" stroke-width="2.5"/><g class="lit"></g>
    ${threeBars(data, reach, yBars, 0, narrow ? W : barsW - 12, c)}
    ${keys.map((l) => `<path d="M${kx + gutter - 14} ${l.at}L${kx + gutter - 1} ${l.y}" stroke="${c.ink}" stroke-width="1.25" fill="none"/><rect x="${kx}" y="${l.at - 13}" width="4" height="27" fill="${l.color}"/><text class="key-name" x="${kx + 9}" y="${l.at - 2}">${l.name}</text><text class="key-value" x="${kx + 9}" y="${l.at + 13}">${depth(l.v)}</text>`).join("")}
    ${ticks.map((t) => `<path d="M${x(t)} ${floor}v5" stroke="${c.ink}"/><text class="scale" x="${x(t)}" y="${floor + 20}" text-anchor="middle">${t}</text>`).join("")}<path d="M${hx} ${floor}H${hx + hw}" stroke="${c.ink}" stroke-width="1.5"/>
    <text class="scale" x="${hx + hw + 7}" y="${y(reach.top) - 12}">ft</text>
  </svg><div class="years" role="group" aria-label="Years of the record. Use the arrow keys to move.">${rows.map((r) => { const a = Math.max(hx, x(r.water_year - 0.25)), b = Math.min(hx + hw, x(r.water_year + 0.75)); return `<button data-year="${r.water_year}" tabindex="-1" style="left:${a.toFixed(1)}px;width:${Math.max(1, b - a).toFixed(1)}px;top:${y(reach.top) - 2}px;height:${plot + 4}px" aria-label="${say(r)}"></button>`; }).join("")}</div>`;
  const lit = box.querySelector(".lit"), buttons = new Map([...box.querySelectorAll("[data-year]")].map((b) => [+b.dataset.year, b]));
  /** Lights a year: its own movement in blue and the drop hung from its lowest level in gold. */
  function mark(water_year) {
    const r = rows.find((q) => q.water_year === water_year); if (!r) return; const a = Math.max(hx, x(water_year - 0.25)), b = Math.min(hx + hw, x(water_year + 0.75)), mid = (a + b) / 2, wide = Math.max(7, Math.min(16, (b - a) * 0.5)), end = Math.min(y(r.low_ft + drop.p50), floor + 8);
    lit.innerHTML = `<rect x="${a}" y="${y(reach.top) - 2}" width="${b - a}" height="${plot + 2}" fill="${c.paper}" opacity=".62"/><rect x="${mid - wide / 2}" y="${y(r.high_ft)}" width="${wide}" height="${Math.max(2, y(r.low_ft) - y(r.high_ft))}" fill="${c.water}" stroke="${c.ink}" stroke-width="1.25"/>${r.full && !drop.none ? `<rect x="${mid - wide / 2}" y="${y(r.low_ft)}" width="${wide}" height="${Math.max(2, end - y(r.low_ft))}" fill="${c.gold}" stroke="${c.ink}" stroke-width="1.25"/>` : ""}`;
    for (const [n, q] of buttons) { q.tabIndex = n === water_year ? 0 : -1; q.setAttribute("aria-pressed", n === water_year); }
  }
  const overlay = box.querySelector(".years"), yearOf = (e) => { const b = e.target.closest("[data-year]"); return b ? +b.dataset.year : null; };
  overlay.addEventListener("pointerover", (e) => { const n = yearOf(e); if (n && e.pointerType === "mouse") onYear(n, "look"); }); overlay.addEventListener("pointerleave", () => onYear(null, "leave"));
  overlay.addEventListener("click", (e) => { const n = yearOf(e); if (n) onYear(n, "keep"); }); overlay.addEventListener("focusin", (e) => { const n = yearOf(e); if (n) onYear(n, "look"); });
  overlay.addEventListener("keydown", (e) => {
    const list = [...buttons.keys()], i = list.indexOf(yearOf(e)), to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: list.length - 1, PageDown: i + 5, PageUp: i - 5 }[e.key]; if (to === undefined || i < 0 || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault(); const n = list[Math.max(0, Math.min(list.length - 1, to))]; onYear(n, "keep"); buttons.get(n).focus();
  });
  mark(year); return { mark };
}
