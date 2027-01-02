// Which run the site screen leads with, and that run's drop by distance and by day.
//
// DEC-85 and ARCHITECTURE section 5.4: where the DNR county workbook has a row for the county and the aquifer the well
// draws from, its values drive the worst case, the central value and its range, the evidence rating and the site-test
// check, and the statewide map runs as the second answer. So the big number, the cone and its ring labels, the time
// player and the "big drop" comparison all follow the county central value (result.mgs_method.central). Where no row
// fits, or the reader typed their own rock values, the statewide map leads as before, and the screen says so.
//
// The engine gives the county runs at the rings (0.25 to 10 miles) and at the reading distance, on the day the pump
// stops. The cone and the time player need the drop between those points and on other days, so this file works them
// out with the engine's own well-function code (engine/drawdown.js makeField and fieldDropsForDraws) and the same
// values, wells, rivers, walls and thinning. Before anything is drawn from them, they are checked against the engine's
// own county numbers at every ring and at the reading distance. Only when they agree are they used; otherwise the cone
// is drawn through the engine's ring values alone, on the last day of pumping only, and the time player keeps the statewide
// map's film and says so (dayShown).
import { makeField, fieldDropsForDraws, reachNeeded } from "../../engine/drawdown.js";
import { thinnedDrop } from "../../engine/thinning.js";
import { feetFrom } from "../../engine/site.js";
import { feet, countyLabel } from "../lib/format.js";

/** How close the drops worked out here must come to the engine's county numbers: 0.2 percent, or 0.0005 ft. */
const AGREE = { share: 0.002, floor: 0.0005 };
/** Distances of the drawn curve, as in the engine's profile: 35 steps, even on a log scale, 0.05 to 10.4 miles. */
const PROFILE_MI = Array.from({ length: 35 }, (_, i) => +(0.05 * (10.4 / 0.05) ** (i / 34)).toFixed(3));

/**
 * The county run the screen leads with, or null when the statewide map leads.
 * Returns { best, low, high, worst, at_mi, central, worstRun, used }, every number the engine's own.
 */
export function leadOf(result) {
  const m = result?.ok ? result.mgs_method : null;
  if (!m || m.values_used?.source !== "county_workbook") return null;
  if (result.values?.evidence?.typed?.length) return null;          // the reader's own values lead, as before
  const c = m.central, w = m.worst;
  if (![c?.drop_ft_at_check, c?.range?.low_ft, c?.range?.high_ft].every(Number.isFinite)) return null;
  return {
    best: c.drop_ft_at_check, low: c.range.low_ft, high: c.range.high_ft, at_mi: c.at_mi,
    worst: Number.isFinite(w?.drop_ft_at_check) ? w.drop_ft_at_check : null,
    central: c, worstRun: w, used: m.values_used
  };
}

/**
 * What the low-T case is called. The workbook calls it "Worst case (low T)", but low T does not always give the larger drop
 * at a distance: where it gives less, "worst" would be wrong, so it goes by "Low-T case". A screen shows it at several
 * distances (under the big number, in the table From above, as a drawn line) and calls it by one name everywhere: one
 * distance with less, the reading distance or a ring, is enough. A ring where both drops are printed the same (under 0.01 ft,
 * for example) does not count, as no reader can see a difference there.
 * m = result.mgs_method. onDay: on another day than the last day of pumping, the two drops [low T, central] at a distance.
 */
export const WORST_CASE = "Worst case (low T)", LOW_T_CASE = "Low-T case";
export function lowTName(m, onDay = null) {
  const low = m.worst?.rings ?? [], rings = m.central?.rings ?? [];
  const here = onDay?.(m.central.at_mi) ?? [m.worst?.drop_ft_at_check, m.central?.drop_ft_at_check];
  const less = here[0] < here[1] || rings.map((r, i) => onDay?.(r.mi) ?? [low[i]?.drop_ft, r.drop_ft]).some(([a, b]) => a < b && feet(a) !== feet(b));
  return less ? LOW_T_CASE : WORST_CASE;
}

/**
 * The drop 1 mile away by the county workbook's central values: { drop, note }. It is the county run's own number, with this
 * place's river, walls, thinning and wells, so every sheet and panel gives the one the answer gives. result.workbook holds a
 * simpler run (one well, no river or walls); only where there is no county run is that one given, with the note that says so.
 */
export function workbookMile(result) {
  const m = result.mgs_method, own = m?.values_used?.row_key === result.workbook.key ? m.central?.rings?.find((r) => r.mi === 1)?.drop_ft : null;
  return Number.isFinite(own) ? { drop: own, note: "" } : { drop: result.workbook.drop_1mi, note: result.workbook.note };
}
/** One of the engine's sentences that gives that drop (result.workbook.text, or the caution made from it), with the number of workbookMile. */
export function workbookWords(result, text) {
  const { drop, note } = workbookMile(result), said = text.replace(/(central values give ).+?( feet at 1 mile)/, `$1${feet(drop)}$2`);
  return said !== text && note ? `${said} ${note}` : said;
}

/** A caution as the screen gives it. Two of them quote drops of the statewide map: where the county run leads, they say so, as the big number is another. */
export const cautionWords = (result, c) => (!leadOf(result) ? c.text : c.text.replace("If it holds water back, ", "By the statewide map, if it holds water back, ").replace("decides much of this answer: ", "decides much of this answer. By the statewide map the drop is "));

/** "the Vernon County Bedrock row", for sentences that say where the big number comes from. */
export const rowWords = (lead) => `the ${countyLabel(lead.used.county)} ${lead.used.slot} row`;

const kept = new WeakMap();          // one set of worked-out drops per result

/** The aquifer values of a county run, as engine/drawdown.js takes them. */
const aquiferOf = (run) => ({ T: run.T, S: run.S, leakance: run.leakance ?? 0 });

/** The engine's thinning and bottom-of-aquifer correction (engine/assess.js), from the well the result describes. */
function correction(result) {
  const thick = result.well?.wet_thickness_ft ?? null, cap = result.well?.most_it_can_fall_ft ?? Infinity;
  if (thick === null) return (s) => Math.min(s, cap);
  return (s) => (s <= 0 ? s : thinnedDrop(s, thick).drop_ft ?? thick);
}

/** True when two drops agree within AGREE. */
const agrees = (a, b) => Math.abs(a - b) <= Math.max(AGREE.floor, Math.abs(b) * AGREE.share);

/**
 * Sets up the drops of the central and worst runs at the rings, the reading distance and the profile, along the line
 * the engine reads on, and checks them against the engine's county numbers. Kept per result.
 */
function workedOut(result, site, lead) {
  if (kept.has(result)) return kept.get(result);
  const s = result.scenario, days = s.days, rings = lead.central.rings ?? [], bearing = (result.profile?.bearing_deg ?? 90) * Math.PI / 180;
  const along = (mi) => ({ x: mi * 5280 * Math.sin(bearing), y: mi * 5280 * Math.cos(bearing) });
  const mi = [...rings.map((r) => r.mi), lead.at_mi, ...PROFILE_MI];
  const wells = [{ x: 0, y: 0, gpm: s.rate_gpd / 1440, startDay: 0, stopDay: days },
    ...(s.others ?? []).map((o) => ({ ...feetFrom(site.point, { lat: +o.lat, lon: +o.lon }), gpm: +o.rate_gpd / 1440, startDay: 0, stopDay: days }))];
  const draws = [aquiferOf(lead.central), aquiferOf(lead.worstRun)], real = correction(result);
  let field = null;
  try {
    field = makeField({ wells, receptors: mi.map(along), boundaries: result.method.draw_lines ?? [], reachFt: reachNeeded(draws, 2 * days) });
  } catch (error) {
    console.warn("The county run is drawn through its ring values only:", error.message);
  }
  /** Central and worst drops at every distance on one day; zero before pumping starts. */
  const on = (day) => {
    if (!field || !(day > 0)) return { central: mi.map(() => 0), worst: mi.map(() => 0) };
    const raw = fieldDropsForDraws(field, draws, day);
    return { central: mi.map((_, i) => real(raw[2 * i])), worst: mi.map((_, i) => real(raw[2 * i + 1])) };
  };
  // The check: on the day the pump stops, every ring and the reading distance must match the engine's own numbers.
  let ok = Boolean(field) && rings.length > 0;
  if (ok) {
    const end = on(days), worstRings = lead.worstRun.rings ?? [];
    ok = rings.every((r, i) => agrees(end.central[i], r.drop_ft)) && worstRings.every((r, i) => agrees(end.worst[i], r.drop_ft))
      && agrees(end.central[rings.length], lead.best) && (lead.worst === null || agrees(end.worst[rings.length], lead.worst));
  }
  const out = { ok, mi, rings: rings.length, on, days };
  kept.set(result, out);
  return out;
}

/** Puts distances and drops in rising order of distance, one row per distance, the engine's ring values kept exact. */
function asCurve(mi, central, worst, ringCount, exact) {
  const rows = mi.map((m, i) => ({ mi: m, p50: central[i], p90: worst[i], ring: i <= ringCount }));
  rows.sort((a, b) => a.mi - b.mi || b.ring - a.ring);
  const out = [];
  for (const r of rows) if (!out.length || Math.abs(out.at(-1).mi - r.mi) > r.mi * 0.03) out.push(r); else if (r.ring && exact) out[out.length - 1] = r;
  return { mi: out.map((r) => r.mi), p10: out.map((r) => r.p50), p50: out.map((r) => r.p50), p90: out.map((r) => r.p90) };
}

/**
 * The drawn curve of the county run: p50 is the central value, p90 the worst case (low T), p10 the central value again
 * (the county method gives its range at the reading distance only). day null or the last day of pumping: the engine's
 * ring values, exact. Other days: worked out here, or null when the check above did not pass (no screen asks then: dayShown).
 */
export function leadCurve(result, site, lead, day = null) {
  const w = workedOut(result, site, lead), D = result.scenario.days;
  if (day === null || Math.abs(day - D) < 1e-9) {
    if (!w.ok) return ringCurve(lead);
    // Between the rings: worked out here. At the rings and the reading distance: the engine's own numbers.
    const end = w.on(D), worstRings = lead.worstRun.rings ?? [];
    const central = end.central.map((v, i) => (i < w.rings ? lead.central.rings[i].drop_ft : i === w.rings ? lead.best : v));
    const worst = end.worst.map((v, i) => (i < w.rings ? worstRings[i]?.drop_ft ?? v : i === w.rings ? lead.worst ?? v : v));
    return asCurve(w.mi, central, worst, w.rings, true);
  }
  if (!w.ok) return null;
  const d = w.on(day);
  return asCurve(w.mi, d.central, d.worst, w.rings, false);
}

/** The drop of the central run at the reading distance on one day, or null when the check did not pass. */
export function leadOnDay(result, site, lead, day) {
  const w = workedOut(result, site, lead);
  if (Math.abs(day - result.scenario.days) < 1e-9) return lead.best;
  if (!w.ok) return null;
  return w.on(day).central[w.rings];
}

/** True when the cone and the time player can follow the county run on every day. */
export const leadFilms = (result, site, lead) => workedOut(result, site, lead).ok;

/**
 * The day the answer and the drawings show: the film's, or null for the day the pump stops. Where the county run leads but
 * cannot be worked out for other days, they stay on that day and only the time player moves (js/site/time.js). Otherwise
 * the big number would jump to the statewide map's and back.
 */
export function dayShown({ result, site, day }) {
  const lead = day === null ? null : leadOf(result);
  return lead && !leadFilms(result, site, lead) ? null : day;
}

/**
 * Only the engine's ring values: used where the drops worked out here do not match them (a field of several wells, for
 * example). Inside the first ring the line goes on straight on a log scale, as the drop does close to a pumping well
 * (Cooper and Jacob, 1946); nothing is read there.
 */
function ringCurve(lead) {
  const c = lead.central.rings ?? [], w = lead.worstRun.rings ?? [];
  if (c.length < 2) return { mi: [lead.at_mi], p10: [lead.best], p50: [lead.best], p90: [lead.worst ?? lead.best] };
  const inward = (list, mi) => list[0].drop_ft + (list[0].drop_ft - list[1].drop_ft) * Math.log(list[0].mi / mi) / Math.log(list[1].mi / list[0].mi);
  const worst = w.length >= 2 ? w : c, near = [0.05, 0.1].filter((m) => m < c[0].mi);
  const mi = [...near, ...c.map((r) => r.mi), lead.at_mi];
  const central = [...near.map((m) => inward(c, m)), ...c.map((r) => r.drop_ft), lead.best];
  const low = [...near.map((m) => inward(worst, m)), ...worst.map((r) => r.drop_ft), lead.worst ?? lead.best];
  return asCurve(mi, central, low, mi.length, true);
}
