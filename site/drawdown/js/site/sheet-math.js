// The arithmetic behind the map and section: how far to look, how deep to draw, and the drop at any spot.
// Drops come from the engine's result. Where a river, a valley wall or a second well makes the drop differ by
// direction, the engine's own formula gives the shape and the result's numbers set its size. Where the DNR county workbook's
// central value leads the screen (lead.js), the drop here is that run's too, so this view and the big number are one answer.
import { drawdown } from "../../engine/drawdown.js";
import { layersAt } from "../../engine/column.js";
import { placeAlong, feetFrom, milesBetween } from "../../engine/site.js";
import { dropsOnDay } from "../../engine/assess.js";
import { curveOf, readCurve as readPage } from "./block.js";      // the page and this view must read the same number
import { leadOf, leadCurve } from "./lead.js";

/** Drop at a distance. Same reading as the rest of the page; closer in than the curve starts, it goes on rising at the same rate. */
export function readCurve(mi, list, at) { return at >= mi[0] ? readPage(mi, list, at) : Math.max(list[0], list[0] + (list[1] - list[0]) * Math.log(at / mi[0]) / Math.log(mi[1] / mi[0])); }

export const RAD = Math.PI / 180;
export const SPANS = [{ half: 1.6, label: "1½ miles" }, { half: 3.2, label: "3 miles" }, { half: 5.4, label: "5 miles" }, { half: 10.6, label: "10 miles" }];
const STEPS = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000];

/** The largest step in the list that is not above v. */
export const stepUnder = (v) => [...STEPS].reverse().find((s) => s <= v) ?? STEPS[0];

/** How many miles each way to show first. In sand and gravel, 1½ to 5 miles: as far as the high estimate matters. In rock, 5 miles, or 10 on a wide screen where the drop still passes a foot at 5. */
export function firstSpan(result, wide, field) {
  const c = result?.profile?.mi?.length ? field.curve : null; if (!c) return SPANS[2].half;
  if (["ALV", "DRF", "BVD", "WLX", "MCN"].includes(result.well?.group)) return (SPANS.find((q) => readCurve(c.mi, c.p90, q.half) < 0.1) ?? SPANS[2]).half;
  return wide && readCurve(c.mi, c.p50, 5) >= 1 ? SPANS[3].half : SPANS[2].half;
}

/** Feet below the ground at the well that the section should show. */
export function depthToShow(scenario, result, wells) {
  const w = result.well, deepest = [...wells].filter((n) => n.same_aquifer && n.depth_ft).map((n) => n.depth_ft).sort((a, b) => a - b), d = scenario.depth_ft;
  if (!w?.aquifer_bot_ft) { const next = result.column?.find((l) => l.role === "aquifer" && l.bot_ft > d); return Math.max(60, d * 1.5, next ? next.top_ft * 1.25 : 0); }
  const base = Math.max(60, d * 1.2, w.aquifer_bot_ft * 1.08), many = deepest.length ? deepest[Math.floor(deepest.length * 0.9)] * 1.06 : 0;
  return Math.max(base, Math.min(many, base * 1.7));
}

/** How far off the cut line a well may be and still be drawn on the section: close where wells are many, wide where few. */
export function corridor(places, half) {
  const aside = [];                          // for each of nine directions of the line: how far from it every well in the span stands
  for (let b = 0; b < 180; b += 20) { const sn = Math.sin(b * RAD), cs = Math.cos(b * RAD); aside.push(places.filter((p) => Math.abs(p.e * sn + p.n * cs) <= half).map((p) => Math.abs(-p.e * cs + p.n * sn))); }
  for (const off of [5, 2, 1, 0.5, 0.25]) if (aside.every((list) => list.filter((v) => v <= off).length <= 34)) return off;
  return 0.1;
}

/** Miles east and north of the pumping well. */
export function milesFrom(point, spot) { const f = feetFrom(point, spot); return { e: f.x / 5280, n: f.y / 5280 }; }
/** The spot at a number of miles east and north of the well. */
export function spotAt(point, e, n) { return placeAlong(point, Math.hypot(e, n), Math.atan2(e, n) / RAD); }
export { milesBetween };

/** Rock along the cut: ground height and layers at evenly spaced stations. Heights in feet above sea level. */
export function cutAlong(site, bearing, half, stations, bedrock_ft) {
  const out = [];
  for (let i = 0; i <= stations; i++) {
    const u = -half + 2 * half * i / stations, spot = placeAlong(site.point, u, bearing), found = layersAt(site, spot.lat, spot.lon, Math.abs(u) < half / stations ? bedrock_ft : null);
    out.push(found ? { u, ground: found.ground_ft, layers: found.layers.map((l) => ({ code: l.code, top: found.ground_ft - l.top, bot: found.ground_ft - l.bot })) } : { u, ground: null, layers: [] });
  }
  return out;
}
const ORDER = ["SOIL", "ALV", "SEL", "DRF", "BVD", "DRF_LOW", "WLX", "PCC", "MCN", "PEN", "MIS", "OCU", "OZU", "OZM", "OZL", "SCU", "STF", "PCB"], FOLD_FT = 5, SOFT_MI = 0.45;
/**
 * Turns the stations into one smooth line per layer top. The rock grid has one value about every mile, so straight lines between them look
 * jagged; each height becomes a weighted average of its neighbors within about half a mile. An average never goes above or below what it averages, so
 * no hill or dip is made up. At the well itself the height is kept as it is. `thin` lists layers to fold into the one below where they are under 5 feet.
 */
export function smoothCut(cut, thin = []) {
  const n = cut.length, floor = cut.map((s) => (s.ground ?? 0) - 9000), tops = {}, found = cut.map((s) => { const m = {}; let sand = false; for (const l of s.layers) { const code = l.code === "DRF" && sand ? "DRF_LOW" : l.code; if (l.code === "BVD") sand = true; if (!(thin.includes(l.code) && l.top - l.bot < FOLD_FT)) m[code] = l; } return m; });
  let below = floor; for (const code of [...ORDER].reverse()) { tops[code] = found.map((m, i) => (m[code] ? m[code].top : below[i])); below = tops[code]; }
  tops.GROUND = cut.map((s, i) => s.ground ?? floor[i]);
  const step = cut[1].u - cut[0].u, r = Math.max(1, Math.round(SOFT_MI / step)), names = ORDER.filter((code) => found.some((m) => m[code]));
  const soft = (list) => list.map((v, i) => { let sum = 0, w = 0; for (let k = -r; k <= r; k++) { const q = list[Math.min(n - 1, Math.max(0, i + k))], h = r + 1 - Math.abs(k); sum += q * h; w += h; } const near = Math.min(1, Math.abs(cut[i].u) / SOFT_MI), t = near * near * (3 - 2 * near); return v * (1 - t) + (sum / w) * t; });
  const out = { names, known: cut.some((s) => s.ground !== null), u: cut.map((s) => s.u), tops: {} }; for (const code of [...names, "GROUND"]) out.tops[code] = soft(tops[code]);
  if (names.length) out.tops.GROUND = out.tops.GROUND.map((v, i) => Math.max(v, out.tops[names[0]][i]));
  return out;
}
/** Highest ground in every direction, so the picture does not jump while the land turns. */
export function highestGround(site, half) {
  let top = -Infinity;
  for (let b = 0; b < 360; b += 30) for (let k = 1; k <= 5; k++) { const s = placeAlong(site.point, half * k / 5, b), f = layersAt(site, s.lat, s.lon); if (f) top = Math.max(top, f.ground_ft); }
  return top;
}

const RADII = [0.004, 0.01, 0.025, 0.05, 0.09, 0.15, 0.25, 0.4, 0.6, 0.85, 1.2, 1.7, 2.4, 3.3, 4.5, 6, 8, 10.7];
const TURNS = 72;
/** The same lines as the drop sees them: silt on the riverbed acts like moving the river farther away. */
const waterLines = (result) => (result.method?.draw_lines ?? linesOf(result)).map((l) => ({ ...l, distance_ft: Math.hypot(l.x, l.y), toward_deg: ((Math.atan2(l.x, l.y) / RAD) + 360) % 360, runs_deg: l.bearing_deg }));
/** The river and walls where they are on the ground, for drawing them. */
export const linesOf = (result) => (result.method?.boundaries ?? []).map((b) => ({ ...b, x: b.distance_ft * Math.sin(b.toward_deg * RAD), y: b.distance_ft * Math.cos(b.toward_deg * RAD), bearing_deg: b.runs_deg }));

/**
 * The drop everywhere on one day. Returns { round, at(bearing, miles), edge(bearing), reach(bearing, feet), lead }.
 * round = true when the drop is the same in every direction. lead = the county run it follows (lead.js), or null when it
 * follows the statewide map: no county row leads, or its run cannot be worked out for that day.
 */
export function dropField(result, site, day) {
  const { days, others = [], rate_gpd } = result.scenario, last = day === days, now = last ? null : dropsOnDay(result, site, day), first = leadOf(result), run = first && leadCurve(result, site, first, last ? null : day), lead = run ? first : null;
  const p = lead ? leadCurve(result, site, lead) : curveOf(result), read = run ?? (last ? p : curveOf(now)), along = (mi) => readCurve(read.mi, read.p50, mi), lines = waterLines(result), bank = linesOf(result), round = !lines.length && !others.length;
  const nearest = (list) => (b) => { let best = { mi: Infinity }; for (const l of list) { const c = Math.cos((b - l.toward_deg) * RAD); if (c > 1e-6 && l.distance_ft / c / 5280 < best.mi) best = { mi: l.distance_ft / c / 5280, line: l }; } return best; };
  const edge = nearest(lines), shore = nearest(bank);                    // where the drop ends, and where the river or wall itself is
  let at = (b, mi) => along(mi), cells = null;
  if (!round && day > 0) {
    const aquifer = lead ? { T: lead.central.T, S: lead.central.S, leakance: lead.central.leakance ?? null } : { T: result.values.T.p50, S: result.values.S.p50, leakance: result.values.leakance?.p50 ?? null }, axis = result.profile.bearing_deg ?? 90, spots = [];
    for (const mi of RADII) spots.push({ x: mi * 5280 * Math.sin(axis * RAD), y: mi * 5280 * Math.cos(axis * RAD) });
    for (let i = 0; i < TURNS; i++) { const a = i * 2 * Math.PI / TURNS; const end = edge(a / RAD).mi * 0.998; for (const mi of RADII) { const m = Math.min(mi, end) * 5280; spots.push({ x: m * Math.sin(a), y: m * Math.cos(a) }); } }      // past a river or wall, the value at its edge stands in
    const wells = [{ x: 0, y: 0, gpm: rate_gpd / 1440, startDay: 0, stopDay: days }, ...others.map((o) => ({ ...feetFrom(site.point, o), gpm: o.rate_gpd / 1440, startDay: 0, stopDay: days }))];
    const { drops } = drawdown({ wells, receptors: spots, aquifer, day, boundaries: lines }), n = RADII.length;
    const size = RADII.map((mi, k) => (drops[k] > 1e-6 ? Math.min(20, Math.max(0.05, along(mi) / drops[k])) : 1));
    const table = Array.from({ length: TURNS }, (_, i) => RADII.map((_, k) => Math.max(0, drops[n + i * n + k] * size[k])));
    // With two pumping wells the zones have no simple outline, so the drop is also worked out on a grid of spots, north up.
    if (others.length) cells = (half) => { const m = 72, grid = []; for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) grid.push({ x: ((i + 0.5) / m * 2 - 1) * half * 5280, y: (1 - (j + 0.5) / m * 2) * half * 5280 });
      const g = drawdown({ wells, receptors: grid, aquifer, day, boundaries: lines }).drops; return { n: m, half, drops: grid.map((q, i) => Math.max(0, g[i]) * readCurve(RADII, size, Math.max(RADII[0], Math.hypot(q.x, q.y) / 5280))) }; };
    const shape = (b, mi) => { const x = (((b % 360) + 360) % 360) / 360 * TURNS, i = Math.floor(x), t = x - i; return readCurve(RADII, table[i % TURNS], mi) * (1 - t) + readCurve(RADII, table[(i + 1) % TURNS], mi) * t; };
    // Straight along the valley the drawing uses the printed curve itself, and eases into the worked-out shape within 8 degrees of it.
    at = (b, mi) => { const d = Math.abs(((b - axis) % 180 + 270) % 180 - 90) / 8, ahead = !others.length || Math.cos((b - axis) * RAD) > 0; if (d >= 1 || !ahead) return shape(b, mi); const w = d * d * (3 - 2 * d); return w ? shape(b, mi) * w + along(mi) * (1 - w) : along(mi); };
  }
  /** Miles out to where the drop falls to a number of feet in one direction. */
  const reach = (b, ft) => {
    const end = Math.min(edge(b).mi, 30); if (!(day > 0) || at(b, 0.004) < ft) return 0; if (at(b, end) >= ft) return end;
    let a = 0.004, z = end; for (let i = 0; i < 16; i++) { const m = Math.sqrt(a * z); at(b, m) > ft ? a = m : z = m; } return a;
  };
  return { round, at, edge, shore, reach, cells, lead, curve: p, along, inside: last ? result.capacity?.drop_at_well_ft?.p50 ?? null : now.inside_well_ft, neighbors: now && new Map(now.neighbors.map((d) => [d.id, d.p50])) };
}

let kept = null;
/**
 * The pinned answer's drop at (bearing, miles), for its dashed line in the drawings. Worked out once per pin. It follows
 * the run its big number followed, so a pinned answer that is also the present one lies on the present line. Nothing drops
 * past a river or wall. Where the drop is the same all round, the line stays level closer in than its curve starts (0.05
 * mile), as the present line does.
 */
export function pinnedDrop(pinned) {
  if (kept?.pinned !== pinned) {
    const field = dropField(pinned.result, pinned.site, pinned.scenario.days);
    kept = { pinned, at: (bearing, mi) => (mi > field.edge(bearing).mi ? 0 : field.at(bearing, field.round ? Math.max(0.05, mi) : mi)) };
  }
  return kept.at;
}

/** Up to four drops worth coloring, whose edges fit in the view on the day pumping stops. */
export function zoneSteps(field, half) {
  const reach = (ft) => { let far = 0; for (let b = 0; b < 360; b += 30) far = Math.max(far, field.reach(b, ft)); return far; };
  const list = STEPS.map((ft) => ({ ft, r: reach(ft) })).filter((q) => q.r > half * 0.05 && q.r < half * 1.6), seen = list.filter((q) => q.ft >= 0.1), fit = seen.length ? seen : list;
  while (fit.length > 4) { let k = 1, gap = Infinity; for (let i = 1; i < fit.length; i++) { const d = Math.log(fit[i - 1].r / fit[i].r); if (d < gap) { gap = d; k = i === fit.length - 1 ? i - 1 : i; } } fit.splice(k, 1); }   // drop the one that crowds its neighbor
  return fit.map((q) => q.ft);
}
