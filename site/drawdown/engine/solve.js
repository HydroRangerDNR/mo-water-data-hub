// Turning the question around: how much can be pumped, and how far does a given drop reach?
// Units: feet, days, gallons per minute.
import { drawdown, dropAt, makeField, fieldDrops, reachNeeded, MIN_RADIUS_FT } from "./drawdown.js";
import { fullThicknessDrop } from "./thinning.js";
import { checkAquifer } from "./units.js";

/**
 * Largest rate for one well that keeps every listed neighbor at or under a limit.
 * Answers: the most this well could pump before the first neighbor reaches the user's own number of feet.
 * How: drop is proportional to rate, so for each neighbor
 *   rate = (limit - drop already caused by the other wells) / (drop per gpm of this well),
 * and the smallest of these wins. For an unconfined aquifer (thickness_ft given) both the limit and the other wells'
 * drops are taken at full thickness, limit -> limit - limit^2/(2b) (Jacob, 1963), and the same proportion is exact.
 * wells[0] is the well being solved for (its rate is ignored; its start and stop days count). The rest stay as given.
 * limit_ft and thickness_ft: one number, or a list with one per receptor.
 * Returns { gpm, controlling (index of the first neighbor to reach the limit), alreadyOver: [indexes past the limit from the
 * other wells alone] }. gpm is null when no neighbor feels this well, and 0 when a neighbor is already over.
 * Do not read the answer as a safe or allowed rate: it uses one set of aquifer values.
 */
export function largestRate({ wells, receptors, aquifer, day, boundaries = [], limit_ft, thickness_ft = null }) {
  const pick = (v, i) => (Array.isArray(v) || ArrayBuffer.isView(v) ? v[i] : v);
  const { startDay, stopDay } = wells[0];
  const unit = drawdown({ wells: [{ x: wells[0].x, y: wells[0].y, gpm: 1, startDay, stopDay }], receptors, aquifer, day, boundaries }).drops;
  const others = wells.length > 1
    ? drawdown({ wells: [{ ...wells[0], periods: undefined, gpm: 0 }, ...wells.slice(1)], receptors, aquifer, day, boundaries }).drops
    : new Float64Array(receptors.length);
  let gpm = Infinity, controlling = null;
  const alreadyOver = [];
  receptors.forEach((_, i) => {
    const b = pick(thickness_ft, i), limit = b == null ? pick(limit_ft, i) : fullThicknessDrop(pick(limit_ft, i), b);
    if (others[i] > limit) alreadyOver.push(i);
    if (!(unit[i] > 1e-12)) return;                        // this well does not reach that neighbor
    const allowed = Math.max(0, (limit - others[i]) / unit[i]);
    if (allowed < gpm) { gpm = allowed; controlling = i; }
  });
  return { gpm: gpm === Infinity ? null : gpm, controlling, alreadyOver };
}

/**
 * Distance at which the drop falls to a given value, open aquifer (no rivers or walls), feet.
 * Answers: how far out the 1-foot (or any) drop reaches.
 * How: drop always shrinks with distance around a single well, so the gap is halved 60 times in ln(distance).
 * Returns 0 when even the drop at the well's edge (minRadiusFt) is smaller than drop_ft. thickness_ft: unconfined only.
 * well: { gpm, startDay, stopDay }, one pumping period. With boundaries use radiusAlong().
 */
export function radiusWhereDropIs({ well, aquifer, day, drop_ft, thickness_ft = null, minRadiusFt = MIN_RADIUS_FT }) {
  if (!(drop_ft > 0)) throw new RangeError("the drop to look for must be above zero, feet");
  const a = checkAquifer(aquifer), target = thickness_ft == null ? drop_ft : fullThicknessDrop(drop_ft, thickness_ft);
  const wells = [{ ...well, x: 0, y: 0 }];
  const at = (r) => dropAt({ wells, aquifer: a, day, point: { x: r, y: 0 }, minRadiusFt });
  let low = Math.log(minRadiusFt), high = Math.log(Math.max(reachNeeded([a], day), 2 * minRadiusFt));
  if (at(minRadiusFt) < target) return 0;
  for (let i = 0; i < 60; i++) { const mid = (low + high) / 2; if (at(Math.exp(mid)) >= target) low = mid; else high = mid; }
  return Math.exp((low + high) / 2);
}

/**
 * The same along compass bearings, with rivers and walls: the points of a ring of equal drop on the map.
 * bearings_deg: list (0 = north, 90 = east). wells[0] is the center of the ring.
 * Returns one { bearing_deg, distance_ft, stoppedBy } per bearing: the first place going outward where the drop falls
 * below drop_ft, or where the ray meets a river or wall (stoppedBy "river" or "wall"; otherwise null). Near a wall
 * the drop can dip and rise again farther on; only the first crossing is reported.
 */
export function radiusAlong({ wells, aquifer, day, boundaries = [], bearings_deg, drop_ft, thickness_ft = null,
  minRadiusFt = MIN_RADIUS_FT }) {
  if (!(drop_ft > 0)) throw new RangeError("the drop to look for must be above zero, feet");
  const a = checkAquifer(aquifer), target = thickness_ft == null ? drop_ft : fullThicknessDrop(drop_ft, thickness_ft);
  const reachFt = reachNeeded([a], day), steps = 64, ratio = Math.log(reachFt / minRadiusFt) / (steps - 1);
  const distances = Array.from({ length: steps }, (_, i) => minRadiusFt * Math.exp(i * ratio));
  const heading = bearings_deg.map((b) => [Math.sin(b * Math.PI / 180), Math.cos(b * Math.PI / 180)]);
  const spot = (b, r) => ({ x: wells[0].x + r * heading[b][0], y: wells[0].y + r * heading[b][1] });
  const look = (receptors) => {
    const field = makeField({ wells, receptors, boundaries, reachFt, minRadiusFt }), drops = fieldDrops(field, a, day);
    return { sides: field.sides, inside: (i) => field.sides[i] === "same" && drops[i] >= target };
  };
  // First pass: 64 distances on every ray, to find the gap where the ring lies.
  const coarse = look(bearings_deg.flatMap((_, b) => distances.map((r) => spot(b, r))));
  const rays = bearings_deg.map((bearing_deg, b) => {
    let i = 0;
    while (i < steps && coarse.inside(b * steps + i)) i++;
    return { bearing_deg, low: i ? distances[i - 1] : 0, high: i && i < steps ? distances[i] : i ? distances[steps - 1] : 0,
      side: i < steps ? coarse.sides[b * steps + i] : "same" };
  });
  // Then halve every gap together, 24 times.
  for (let k = 0; k < 24; k++) {
    const middle = rays.map((ray) => (ray.low + ray.high) / 2), pass = look(middle.map((r, b) => spot(b, r)));
    rays.forEach((ray, b) => {
      if (ray.low === ray.high) return;
      if (pass.inside(b)) ray.low = middle[b]; else { ray.high = middle[b]; ray.side = pass.sides[b]; }
    });
  }
  return rays.map(({ bearing_deg, low, high, side }) => ({ bearing_deg, distance_ft: (low + high) / 2,
    stoppedBy: high === 0 || side === "same" ? null : side === "across_river" ? "river" : "wall" }));
}
