// Water a pumping well takes from a stream.
// Units: feet, days; T ft2/day; streambed conductance ft/day; answers are shares from 0 to 1 of the pumping rate.
import { mustBePositive, FT3_DAY_PER_GPM } from "./units.js";
import { erfc, erfcx, theisW } from "./wellfunctions.js";

/**
 * Share of the pumping rate that comes from the stream after `days` of steady pumping.
 * Answers: of every gallon pumped now, how much is stream water rather than stored groundwater.
 *
 * Fully connected stream (bedConductance left out): share = erfc( sqrt(d^2 S/(4 T t)) ).
 *   Source: Glover and Balmer (1954), as given in USGS Circular 1376, box C; Jenkins (1968), USGS TWRI 4-D1.
 * Silty bed (bedConductance given): share = erfc(z) - exp(a^2 + 2 a z) erfc(a + z), with z as above and
 *   a = sqrt(c^2 t/(4 S T)). Source: Hunt (1999), as given in USGS Open-File Report 2008-1166, equations 5 and 12.
 *   c = bed conductivity x stream width / bed thickness, ft/day.
 * Wall behind the well (wall_ft = distance from stream to the far wall): the same images as in drawdown.js,
 *   share = sum over k of (-1)^k [ erfc((2kw + d)/L) + erfc((2(k+1)w - d)/L) ], with L = sqrt(4 T t/S).
 *
 * Do not use when: leakage or lost evaporation also feeds the well (the stream share is then smaller), the stream
 * goes dry, or the water table has dropped below the streambed. A silty bed plus a wall together is not covered.
 */
export function streamShare({ T, S, distance_ft, days, bedConductance = null, wall_ft = null }) {
  mustBePositive(T, "transmissivity T (ft2/day)");
  mustBePositive(S, "storage S");
  if (!(distance_ft >= 0)) throw new RangeError("distance to the stream must be zero or more, feet");
  if (!(days > 0)) return 0;
  const spread = Math.sqrt(4 * T * days / S), z = distance_ft / spread;
  if (bedConductance != null) {
    if (wall_ft != null) throw new RangeError("a silty streambed and a wall cannot be combined in this formula");
    if (!(bedConductance >= 0)) throw new RangeError("streambed conductance must be zero or more, ft/day");
    const a = bedConductance * Math.sqrt(days / (4 * S * T));
    return erfc(z) - Math.exp(-z * z) * erfcx(a + z);     // same as exp(a^2 + 2az) erfc(a + z), without overflow
  }
  return wallSum(distance_ft, wall_ft, spread, erfc);
}

/** Adds one term for the well and one for each image behind the wall, until they are too small to matter. */
function wallSum(d, w, spread, f) {
  if (w == null) return f(d / spread);
  if (!(w >= d)) throw new RangeError("the wall must be farther from the stream than the well is");
  let total = 0;
  for (let k = 0; ; k++) {
    const near = f((2 * k * w + d) / spread), far = f((2 * (k + 1) * w - d) / spread);
    total += (k % 2 ? -1 : 1) * (near + far);
    if ((2 * k * w + d) / spread > 6.5) return total;     // erfc(6.5) = 4e-20
    if (k > 200000) throw new RangeError("valley too narrow for this pumping time");
  }
}

/**
 * Share of all the water pumped so far that came from the stream, after `days` of steady pumping (volume, not rate).
 * Equation: v/(Q t) = (1 + 2 z^2) erfc(z) - (2 z/sqrt(pi)) exp(-z^2), z = sqrt(d^2 S/(4 T t)).
 * Source: Jenkins (1968), USGS TWRI 4-D1, curve B and table 1. Fully connected stream only; a wall is allowed.
 */
export function streamVolumeShare({ T, S, distance_ft, days, wall_ft = null }) {
  mustBePositive(T, "transmissivity T (ft2/day)");
  mustBePositive(S, "storage S");
  if (!(days > 0)) return 0;
  const f = (z) => (1 + 2 * z * z) * erfc(z) - 2 * z / Math.sqrt(Math.PI) * Math.exp(-z * z);
  return wallSum(distance_ft, wall_ft, Math.sqrt(4 * T * days / S), f);
}

/**
 * Water taken from the stream on a given day, gallons per minute, during pumping, after it stops, or for seasons.
 * Answers: how long the stream keeps losing water after the pump is off.
 * How: when a well stops, an equal well starts putting water back; the stream feels the difference (superposition;
 * "residual effects" in Jenkins, 1968).
 * periods: [{ gpm, startDay = 0, stopDay = never }]; other inputs as in streamShare.
 */
export function streamLoss({ periods, day, ...stream }) {
  let gpm = 0;
  for (const p of periods) {
    gpm += p.gpm * streamShare({ ...stream, days: day - (p.startDay ?? 0) });
    if (p.stopDay != null && p.stopDay !== Infinity) gpm -= p.gpm * streamShare({ ...stream, days: day - p.stopDay });
  }
  return gpm;
}

const GL_X = [0.0950125098376374, 0.281603550779259, 0.458016777657227, 0.617876244402644, 0.755404408355003,
  0.865631202387832, 0.944575023073233, 0.98940093499165];
const GL_W = [0.189450610455068, 0.182603415044924, 0.169156519395003, 0.149595988816577, 0.124628971255534,
  0.0951585116824928, 0.0622535239386479, 0.0271524594117541];

/**
 * Drop near a stream whose silty bed lets water through slowly, feet.
 * Answers: a case between "river as a perfect fixed level" and "no river at all".
 * Equation: s = Q/(4 pi T) { W(u) - integral from 0 of exp(-k) W( S[(d + |x| + 2Tk/c)^2 + y^2] / (4Tt) ) dk }.
 * Source: Hunt (1999). The original paper was not opened; the tests check the formula against the physics instead
 * (flow through the bed equals the jump in slope across the stream) and against both limits.
 * c = streambed conductance, ft/day. The stream is thin, so the far side also draws down.
 * x_ft: distance of the point from the stream (negative = across the stream); y_ft: distance along the stream from
 * the well; distance_ft: distance of the pumping well from the stream.
 * Do not use with: leakage, walls, or a stream that cuts the whole aquifer (use a river line in drawdown.js).
 */
export function dropNearSiltyStream({ gpm, T, S, distance_ft, bedConductance, x_ft, y_ft, days, minRadiusFt = 1 }) {
  mustBePositive(T, "transmissivity T (ft2/day)"); mustBePositive(S, "storage S"); mustBePositive(days, "days");
  const perR2 = S / (4 * T * days), r2 = Math.max((distance_ft - x_ft) ** 2 + y_ft ** 2, minRadiusFt ** 2);
  let bracket = theisW(r2 * perR2);
  if (bedConductance > 0) {
    const start = distance_ft + Math.abs(x_ft), stretch = 2 * T / bedConductance;
    const last = Math.min(40, Math.sqrt(40 / perR2) / stretch);      // past this the term is nil either way
    let high = last;
    for (let panel = 0; panel < 24; panel++) {                       // panels halve toward zero, where it changes fastest
      const low = panel === 23 ? 0 : high / 2, half = (high - low) / 2, mid = (high + low) / 2;
      for (let i = 0; i < 8; i++) for (const k of [mid - half * GL_X[i], mid + half * GL_X[i]]) {
        const image2 = Math.max((start + stretch * k) ** 2 + y_ft ** 2, minRadiusFt ** 2);
        bracket -= half * GL_W[i] * Math.exp(-k) * theisW(image2 * perR2);
      }
      high = low;
    }
  }
  return gpm * FT3_DAY_PER_GPM / (4 * Math.PI * T) * bracket;
}
