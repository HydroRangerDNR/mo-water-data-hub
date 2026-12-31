// Correction for unconfined aquifers, where pumping thins the very layer the water flows through.
// Units: feet.

export const THINNING_MATTERS_AT = 0.10;   // share of saturated thickness; the DNR county workbook's Methods sheet (A3) says 10 to 20 percent
export const THINNING_IS_LARGE_AT = 0.50;  // our own caution level: past half the thickness, a flow model is the better tool

/**
 * Real drop in an unconfined aquifer, from the drop worked out as if the aquifer kept its full thickness.
 * Answers: how much farther the water falls because there is less wet sand left to carry it.
 * Equation: s_full = s - s^2/(2b), solved for s:  s = b (1 - sqrt(1 - 2 s_full/b)).
 * Source: Jacob (1963), as given in Lohman (1972), USGS Professional Paper 708, equation 33 and table 4.
 * Units: feet. thickness_ft is the wet thickness before pumping.
 * Guard: when s_full is more than half of b there is no answer. The aquifer cannot give that much water there, so
 * drop_ft is null and status is "dry". Never show a number in that case.
 * Order: add up all wells and images first, then correct the total once (the full-thickness drops are what add).
 * Do not use for: confined aquifers, or a drop taken with specific yield still building up (first hours of pumping).
 * status: "small" (under 10% of thickness), "corrected" (10 to 50%), "large" (over 50%), "dry".
 */
export function thinnedDrop(fullThicknessDrop_ft, thickness_ft) {
  if (!(thickness_ft > 0)) throw new RangeError("saturated thickness must be above zero, feet");
  const share = 2 * fullThicknessDrop_ft / thickness_ft;
  if (share > 1) return { drop_ft: null, share_of_thickness: null, status: "dry" };
  // Written this way so a tiny drop keeps all its digits.
  const drop_ft = 2 * fullThicknessDrop_ft / (1 + Math.sqrt(1 - share));
  const used = drop_ft / thickness_ft;
  const status = used < THINNING_MATTERS_AT ? "small" : used <= THINNING_IS_LARGE_AT ? "corrected" : "large";
  return { drop_ft, share_of_thickness: used, status };
}

/**
 * The reverse: the full-thickness drop that goes with a real drop. Equation: s - s^2/(2b) (Jacob, 1963).
 * Used by solve.js to turn a limit on the real drop into a limit on the part that is proportional to rate.
 * A limit deeper than the aquifer is cut to its full thickness.
 */
export function fullThicknessDrop(realDrop_ft, thickness_ft) {
  if (!(thickness_ft > 0)) throw new RangeError("saturated thickness must be above zero, feet");
  const s = Math.min(realDrop_ft, thickness_ft);
  return s - s * s / (2 * thickness_ft);
}
