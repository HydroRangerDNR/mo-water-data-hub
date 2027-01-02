// Can one well make the amount, and if not, how many wells would it take? Two kinds of proof are used: the formula, and what wells nearby already make.
import { GROUPS, LOOSE_GROUPS, groupOf, withCommas } from "./names.js";
import { makeField, fieldDropsForDraws, reachNeeded, dropAt } from "./drawdown.js";
import { makeMixedField, mixedDrops, linesWithBed, MIDDLE_BED } from "./riverbed.js";
import { largeDiameterDrop } from "./pumpingwell.js";
import { thinnedDrop, fullThicknessDrop } from "./thinning.js";
import { makeDraws, percentile } from "./ensemble.js";
import { layOutBoundaries, imagesOfWell } from "./boundaries.js";

export const WELL_RADIUS_FT = 0.5, WIDE_WELL_RADIUS_FT = 1.5;
export const MOST_WELLS = 25;                // no answer describes a field of more wells than this
const POOR_WELL_GPM = 25;                    // rock where one well makes less than this gets no drop when more than 25 wells would be needed
const SPACING_FT = { sand: 500, rock: 1320 };
const CAN_USE = 1 / 2, MAY_USE = 2 / 3;      // rock: share of the water standing in the hole. In 2,242 public rock wells the pump sits at 36 percent of it (middle well)
const SAND = { efficiency: 0.8, usable: 2 / 3 };      // sand: share of the drop that is the aquifer's own, and share of the standing water that can be used. data/value_sources.json carries the fitted rule
const LISTED_WITHIN_MI = 5;
const feet = (v) => withCommas(Math.round(v)), DECIMALS = [0, 1, 2].map((n) => new Intl.NumberFormat("en-US", { maximumFractionDigits: n }));
const WATER = "water in the hole", RECORD = "no well on record has made that much";
const KIND = { domestic: "home well", high_yield: "high-yield well", public_supply: "public well", observation: "observation well", multi_family: "shared home well", other: "well" };

/**
 * The largest yield listed for a well in the same aquifer within 5 miles. A much deeper well proves nothing about a shallow one, so it is kept apart.
 * A rock well under 200 feet that lists over 500 gallons a minute most likely draws from sand, so it is not used.
 */
export function listedNearby(wells, depth) {
  const sandy = (w) => LOOSE_GROUPS.includes(groupOf(w.unit)), all = wells.filter((w) => w.yield_gpm > 0 && (sandy(w) || !(w.yield_gpm > 500 && w.depth_ft < 200)) && w.dist_mi <= LISTED_WITHIN_MI && w.side !== "beyond_wall").sort((a, b) => b.yield_gpm - a.yield_gpm), like = (w) => w.depth_ft === null || w.depth_ft <= depth * 1.25 + 50;
  const pack = (w) => w && { id: w.id, name: w.name ?? null, kind: w.kind, gpm: w.yield_gpm, dist_mi: +w.dist_mi.toFixed(2), depth_ft: w.depth_ft };
  return { best: pack(all.find(like)) ?? null, deeper: pack(all.find((w) => !like(w))) ?? null };
}

const farText = (mi) => (mi < 0.1 ? "at this spot" : `${mi < 9.95 ? +mi.toFixed(1) : Math.round(mi)} mile${mi < 1.05 ? "" : "s"} away`);
const wellText = (w) => `a ${KIND[w.kind] ?? "well"} ${farText(w.dist_mi)}`;

/** Two amounts in words, with enough digits that a reader can see which is larger. */
function roughPair(a, b) {
  const say = (v, n) => (v < 1 ? (v < 0.1 ? "under 0.1" : v.toFixed(1)) : v < 10 ? String(+v.toFixed(1)) : v >= 100 && n === 0 ? withCommas(Math.round(+v.toPrecision(3))) : DECIMALS[n].format(v));
  for (let n = 0; n < 3; n++) if (say(a, n) !== say(b, n) || a === b) return [n === 0 && a >= 0.5 ? feet(a) : say(a, n), say(b, n)];
  return [say(a, 2), say(b, 2)];
}

/**
 * Where up to 25 wells of a field would stand, in the order they are added, feet east and north of the reader's point. The first always stands at the point itself.
 * Sand: a line along the nearest river or wall, 500 feet apart. Rock: a compact block a quarter mile apart. No well stands across a river, bluff or fault,
 * nor within 100 feet of one unless the reader's own well is closer. If there is no room for 25 wells, they stand closer together.
 */
export function fieldPlan(sand, lines) {
  const layout = layOutBoundaries(lines, { x: 0, y: 0 }), { roomP, roomQ } = imagesOfWell(layout, { x: 0, y: 0 }, 1), cos = layout.cos ?? 1, sin = layout.sin ?? 0, sign = cos * Math.sin(ringBearing(lines) * Math.PI / 180) + sin * Math.cos(ringBearing(lines) * Math.PI / 180) < -1e-9 ? -1 : 1;
  const fits = (v, { low, high }) => (!low || v >= low.at + Math.min(100, -low.at)) && (!high || v <= high.at - Math.min(100, high.at)), sides = sand ? 3 : 25;
  for (let spacing = sand ? SPACING_FT.sand : SPACING_FT.rock; ; spacing /= 2) {
    const spots = [];
    for (let i = -25; i <= 25; i++) for (let j = -sides; j <= sides; j++) { const p = sign * i * spacing, q = j * spacing; if ((i === 0 && j === 0) || (fits(p, roomP) && fits(q, roomQ))) spots.push({ i, j, p, q }); }
    if (spots.length < MOST_WELLS) continue;
    spots.sort((a, b) => (sand ? Math.abs(a.j) - Math.abs(b.j) || Math.abs(a.i) - Math.abs(b.i) : a.i * a.i + a.j * a.j - b.i * b.i - b.j * b.j) || b.i - a.i || b.j - a.j);
    return { spacing_ft: spacing, shape: sand ? "line" : "block", bearing_deg: ((Math.atan2(cos, sin) * 180 / Math.PI) % 180 + 180) % 180, spots: spots.slice(0, MOST_WELLS).map(({ p, q }) => ({ x: p * cos - q * sin, y: p * sin + q * cos, p })) };
  }
}

/** The first n wells of a plan. */
export function layoutOf(n, plan) {
  const spots = plan.spots.slice(0, n), along = spots.map((w) => w.p);
  return { count: n, spacing_ft: plan.spacing_ft, shape: plan.shape, bearing_deg: plan.bearing_deg, length_ft: Math.max(...along) - Math.min(...along), wells: spots.map(({ x, y }) => ({ x, y })) };
}

/** Direction to read the rings in: along the valley, so every ring point is on the well's side of the river and walls. */
export function ringBearing(lines) {
  const inside = (deg) => lines.every((l) => Math.sin(deg * Math.PI / 180) * l.x + Math.cos(deg * Math.PI / 180) * l.y < 1e-3 * l.distance_ft * l.distance_ft / 52800 + 1);
  const tries = lines.flatMap((l) => [l.runs_deg, (l.runs_deg + 180) % 360]);
  return tries.find(inside) ?? tries[0] ?? 90;
}

/** Everything about the hole that does not depend on the amount: drop per gallon a minute, usable water, and what is on record. */
export function prepareWell({ days, group, values, open, depth, level, boundaries, others, thickness, listed, sandRule = null }) {
  const sand = LOOSE_GROUPS.includes(group), wide = group === "DRF", rule = { ...SAND, ...(sandRule ?? {}) }, efficiency = sand && !wide ? rule.efficiency : 1, standing = Math.max(0, Math.min(depth, open.to) - level);
  const usable = sand && !wide ? { can: rule.usable, may: rule.usable } : { can: CAN_USE, may: MAY_USE }, above = sand && !wide ? Math.min(standing, Math.max(0, open.from - level)) : 0, room = { can: Math.max(above, standing * usable.can), may: Math.max(above, standing * usable.may) };      // sand: down to the top of the screen, or two thirds of the standing water if that is more
  const draws = makeDraws({ T: values.spot, S: values.S, leakance: values.leakance }), full = new Float64Array(draws.length), here = [{ x: 0, y: 0 }];
  if (wide) draws.forEach((aquifer, i) => { full[i] = largeDiameterDrop({ gpm: 1, aquifer, days, openRadius_ft: WIDE_WELL_RADIUS_FT }).drop_ft; });
  else full.set(mixedDrops(makeMixedField({ wells: [{ x: 0, y: 0, gpm: 1 }], receptors: here, lines: boundaries, draws, lastDay: days, minRadiusFt: WELL_RADIUS_FT }), days));
  full.sort();
  const middle = { T: values.area.p50, S: values.S.p50, leakance: values.leakance?.p50 ?? 0 }, mid = linesWithBed(boundaries, MIDDLE_BED.extra_ft);
  let pulled = 0;
  if (others.length) pulled = Math.max(0, fieldDropsForDraws(makeField({ wells: [{ x: 0, y: 0, gpm: 0 }, ...others], receptors: here, boundaries: mid, reachFt: reachNeeded([middle], days), minRadiusFt: WELL_RADIUS_FT }), [middle], days)[0]);
  const fullRoom = (r) => (thickness !== null && r > 0 ? fullThicknessDrop(Math.min(r, thickness), thickness) : r), per = (share) => percentile(full, share) / efficiency, pulls = new Map();
  const plan = fieldPlan(sand, boundaries), { spots } = plan;
  /** Drop per gallon a minute in well a of the field from well b. */
  const pull = (a, b) => { const from = spots[b], at = spots[a], id = boundaries.length ? `${a}/${b}` : Math.round(Math.hypot(from.x - at.x, from.y - at.y)); if (!pulls.has(id)) pulls.set(id, Math.max(0, dropAt({ wells: [{ x: 0, y: 0, gpm: 0 }, { x: from.x, y: from.y, gpm: 1 }], aquifer: middle, point: at, day: days, boundaries: mid }) || 0)); return pulls.get(id); };
  const known = Math.max(values.known_gpm ?? 0, values.best_gpm ?? 0, listed.best?.gpm ?? 0) || null, canRoom = Math.max(0, fullRoom(room.can) - pulled), mayRoom = Math.max(0, fullRoom(room.may) - pulled);
  return { sand, wide, standing, room, canRoom, mayRoom, per, pull, pulled, plan, known, listed, near5: sand ? values.known_gpm ?? null : null, level, open, thickness, spacing: plan.spacing_ft, typical: values.typical_gpm ?? null, best: values.best_gpm ?? null };
}

/** The most one well can make by the best estimate, gallons a minute: at the usual limit, and at the outer limit. */
const canMake = (w) => w.canRoom / w.per(0.5), mayMake = (w) => w.mayRoom / w.per(0.5);

/** The fewest wells that make the amount: each keeps to the outer limit of its water, with the pull of all the others, and to the largest yield on record nearby. Infinity past 25. */
export function wellsFor(w, gpm) {
  if (w.standing <= 0) return Infinity;
  if (gpm <= mayMake(w) || (w.listed.best && w.listed.best.gpm >= gpm) || (w.near5 ?? 0) >= gpm) return 1;
  // The well nearest the middle of the field is pulled hardest by the others.
  for (let n = Math.max(2, Math.ceil(gpm / Math.min(mayMake(w), w.known === null ? Infinity : w.known * 1.0001) - 1e-9)); n <= MOST_WELLS; n++) {
    const wells = w.plan.spots.slice(0, n), x = wells.reduce((t, q) => t + q.x, 0) / n, y = wells.reduce((t, q) => t + q.y, 0) / n, far = (q) => Math.hypot(q.x - x, q.y - y), middle = wells.reduce((best, q, i) => (far(q) < far(wells[best]) - 1e-6 ? i : best), 0);
    if (gpm / n * wells.reduce((sum, _, i) => (i === middle ? sum : sum + w.pull(middle, i)), w.per(0.5)) <= w.mayRoom) return n;
  }
  return Infinity;
}

/**
 * One well can, may or cannot make the amount.
 *   can: a like well in the same aquifer within 5 miles lists as much; or the best estimate stays inside the usual limit, the bad case leaves water in the hole, and some well within 25 miles lists as much.
 *   may: the best estimate stays inside the outer limit.
 */
export function capacityOf(w, gpm) {
  const raw = (share) => w.per(share) * gpm + w.pulled, shown = (s) => Math.min(w.standing, w.thickness !== null ? thinnedDrop(s, w.thickness).drop_ft ?? w.standing : s), usual = canMake(w), formula = mayMake(w), { best: near, deeper } = w.listed;
  const drops = w.standing > 0 ? { p10: shown(raw(0.1)), p50: shown(raw(0.5)), p90: shown(raw(0.9)) } : null, proven = (near && near.gpm >= gpm) || (w.near5 !== null && w.near5 >= gpm), recorded = w.known !== null && w.known >= gpm, safe = drops !== null && drops.p90 < w.standing * 0.999;
  const verdict = w.standing <= 0 ? "no" : proven ? "yes" : gpm <= usual && safe && recorded ? "yes" : gpm <= formula ? "stretch" : "no";
  const limited_by = verdict === "yes" ? null : verdict === "no" || gpm > usual || !safe ? WATER : RECORD, wells = verdict === "no" ? Math.max(2, wellsFor(w, gpm)) : 1, over = wells > MOST_WELLS, refused = w.standing <= 0 || (over && !w.sand && Math.max(formula, near?.gpm ?? 0, w.near5 ?? 0) < POOR_WELL_GPM);
  const count = refused ? null : Math.min(wells, MOST_WELLS), [need, allow] = roughPair(gpm, formula), amount = `${need} gallons a minute`;
  const lists = (v) => `lists ${feet(v.gpm)} gallons a minute`, record = near && near.gpm >= w.known ? `${wellText(near).replace(/^a/, "A")} ${lists(near)}.` : w.known !== null ? `The largest yield listed in this aquifer within 25 miles is ${roughPair(gpm, w.known)[1]}.` : "No yield is listed for this aquifer within 25 miles.";
  const many = over ? `it would take more than ${MOST_WELLS} wells` : `it would take about ${wells} wells, ${feet(w.spacing)} feet apart`, lower = deeper && deeper.gpm >= gpm ? ` A deeper well (${feet(deeper.depth_ft)} feet), ${farText(deeper.dist_mi)}, ${lists(deeper)}.` : "";
  const sentence = w.standing <= 0 ? `This well may not reach water: nearby wells find it at about ${feet(w.level)} feet.`
    : verdict === "yes" ? (proven ? `One well can make ${amount} here: ${near && near.gpm >= gpm ? `${wellText(near)} ${lists(near)}` : `a well within 5 miles lists ${feet(w.near5)} gallons a minute`}.` : `One well can make ${amount} here. The formula allows about ${allow}. ${record}`)
    : verdict === "stretch" ? (limited_by === WATER ? `One well may make ${amount} here. The formula allows about ${allow}, but that would draw the hole down close to its limit. ${record}${lower}`
      : `One well may make ${amount} here. The formula allows about ${allow}, but ${w.known === null ? "no yield is listed for this aquifer within 25 miles" : `no well on record within 25 miles lists more than ${roughPair(gpm, w.known)[1]}`}.${lower}`)
    : `One well${lower ? " this deep" : ""} cannot make ${amount} here; ${many}. The water in the hole allows about ${allow}. ${record}${lower}`;
  return { verdict, needed_gpm: Math.round(gpm * 10) / 10, best_nearby_gpm: w.known, tested_best_gpm: w.best, typical_nearby_gpm: w.typical, within_5_miles_gpm: w.near5, listed_nearby: near, listed_deeper: deeper, wells_needed: count, more_wells_than_shown: over && !refused, gpm_each: count ? gpm / count : null, max_gpm: formula, formula_max_gpm: formula, usual_max_gpm: usual,
    limited_by, spacing_ft: w.spacing, drop_at_well_ft: drops, runs_dry: drops !== null && drops.p50 >= w.standing - 1e-9, room_ft: Math.round(w.room.may), usual_room_ft: Math.round(w.room.can), water_in_hole_ft: Math.round(w.standing), sentence, below_top_of_aquifer: drops !== null && w.level < w.open.top && drops.p50 > w.open.top - w.level };
}

const roundDown = (v) => { const size = 10 ** Math.max(0, Math.floor(Math.log10(v)) - 1); return Math.floor(v / size) * size; };

/** When one well cannot make the amount: the most it can make here, as the next amount to try. null when even that is under 500 gallons a day. */
export function suggestRate(capacity) {
  if (capacity.verdict !== "no" || capacity.water_in_hole_ft <= 0) return null;
  const near = Math.max(capacity.listed_nearby?.gpm ?? 0, capacity.within_5_miles_gpm ?? 0), most = Math.max(capacity.formula_max_gpm, near), rate = most * 1440 >= 500 ? roundDown(most * 1440) : null;
  if (!rate) return null;
  const minute = rate / 1440;
  return { rate_gpd: rate, text: `Try ${feet(rate)} gallons a day (${minute < 1 ? "under 1 gallon" : `${feet(minute)} gallon${Math.round(minute) === 1 ? "" : "s"}`} a minute). That is about ${near >= capacity.formula_max_gpm ? "what a nearby well lists" : "the most one well can make here, by the best estimate"}.` };
}
export { GROUPS, groupOf };
