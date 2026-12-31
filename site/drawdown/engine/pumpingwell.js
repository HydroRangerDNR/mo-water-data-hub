// The pumping well itself: how far its own water level falls, whether it can make the amount, and how many wells
// it would take. Units: feet, days, gallons per minute; T ft2/day; leakance 1/day.
import { FT3_DAY_PER_GPM, checkAquifer, mustBePositive } from "./units.js";
import { scaledBesselK } from "./wellfunctions.js";
import { dropAt } from "./drawdown.js";
import { thinnedDrop, fullThicknessDrop } from "./thinning.js";

/**
 * Drop inside a pumping well.
 * Answers: how far the water level in the pumped well falls while it runs.
 * Equation: aquifer drop at the well's edge (Theis or Hantush-Jacob at r = well radius), divided by efficiency.
 *   Well efficiency = aquifer drop / drop measured inside the well (the standard definition).
 *   An efficiency of 0.7 means 30% of the drop inside the well is lost getting through the screen and gravel pack.
 * wells: optional list of other pumping wells ({ x, y, gpm, ... }, the well itself at 0, 0) whose pull is added.
 * thickness_ft: give it only for unconfined aquifers; the thinning correction is then applied to the total, well loss
 *   included, which leans toward the deeper answer.
 * Returns { aquifer_ft, inside_ft, status }. inside_ft is null when the aquifer would run dry at the well.
 * Do not use for: the first minutes of pumping, or hand-dug and other wide wells (use largeDiameterDrop).
 */
export function dropInsideWell({ gpm, aquifer, days, wellRadius_ft = 0.5, efficiency = 1, boundaries = [], others = [],
  thickness_ft = null }) {
  mustBePositive(wellRadius_ft, "well radius (ft)");
  if (!(efficiency > 0 && efficiency <= 1)) throw new RangeError("efficiency must be above 0 and no more than 1");
  const place = { aquifer, day: days, boundaries, point: { x: 0, y: 0 }, minRadiusFt: wellRadius_ft };
  const own = dropAt({ ...place, wells: [{ x: 0, y: 0, gpm }] });
  const pulled = others.length ? dropAt({ ...place, wells: [{ x: 0, y: 0, gpm: 0 }, ...others] }) : 0;
  const full = own / efficiency + pulled;
  if (thickness_ft == null) return { aquifer_ft: own + pulled, inside_ft: full, status: "confined" };
  const aquiferDrop = thinnedDrop(own + pulled, thickness_ft), inside = thinnedDrop(full, thickness_ft);
  return { aquifer_ft: aquiferDrop.drop_ft, inside_ft: inside.drop_ft, status: inside.status };
}

/**
 * Can this well make the amount?
 * room_ft = feet of water that may be used: from the resting water level down to the pump, or to the top of the
 * aquifer unit if that comes first. (Below the top of a confined unit the well starts to drain the rock itself.)
 * drops_ft = drop inside the well at the wanted rate, { p10, p50, p90 } feet, from full-thickness (confined) values.
 * Returns max_gpm (at the best estimate), share_of_room, and verdict:
 *   "yes"      the bad case (p90) still fits in the room
 *   "stretch"  the best estimate fits but the bad case does not
 *   "no"       the best estimate does not fit
 * Drop is proportional to rate, so max_gpm = rate x room/drop. For an unconfined aquifer give thickness_ft; the room is
 * first turned into its full-thickness equal (Jacob, 1963), after which the same proportion holds.
 */
export function canMakeAmount({ gpm, drops_ft, room_ft, thickness_ft = null }) {
  mustBePositive(gpm, "rate (gpm)");
  if (!(room_ft > 0)) return { verdict: "no", max_gpm: 0, share_of_room: null };
  const room = thickness_ft == null ? room_ft : fullThicknessDrop(room_ft, thickness_ft);
  const verdict = drops_ft.p90 <= room ? "yes" : drops_ft.p50 <= room ? "stretch" : "no";
  return { verdict, max_gpm: gpm * room / drops_ft.p50, share_of_room: drops_ft.p50 / room };
}

/**
 * How many equal wells, in a line spacing_ft apart, it takes to make a total amount without any of them using more
 * than room_ft of water.
 * Each well's drop is its own (divided by efficiency) plus the pull of all the others. The middle well is the worst off.
 * Returns { wells, gpm_each, drop_ft } or { wells: null } when even maxWells cannot do it: past some point more wells
 * only pull on each other.
 * Do not use for: laying out a real well field, which needs a model.
 */
export function wellsNeeded({ total_gpm, aquifer, days, room_ft, spacing_ft, wellRadius_ft = 0.5, efficiency = 1,
  thickness_ft = null, maxWells = 50 }) {
  mustBePositive(total_gpm, "total rate (gpm)"); mustBePositive(spacing_ft, "spacing (ft)");
  if (!(room_ft > 0)) return { wells: null, gpm_each: null, drop_ft: null };
  const room = thickness_ft == null ? room_ft : fullThicknessDrop(room_ft, thickness_ft);
  const perGpm = (r) => dropAt({ wells: [{ x: 0, y: 0, gpm: 1 }], aquifer, day: days, point: { x: r, y: 0 }, minRadiusFt: wellRadius_ft });
  const own = perGpm(wellRadius_ft) / efficiency, pull = [0];
  for (let n = 1; n <= maxWells; n++) {
    const middle = Math.floor((n - 1) / 2);                 // position of the middle well in the line
    let sum = own;
    for (let i = 0; i < n; i++) {
      const steps = Math.abs(i - middle);
      if (steps && pull[steps] === undefined) pull[steps] = perGpm(steps * spacing_ft);
      sum += pull[steps];
    }
    const full = total_gpm / n * sum;
    if (full <= room) return { wells: n, gpm_each: total_gpm / n, drop_ft: thickness_ft == null ? full : thinnedDrop(full, thickness_ft).drop_ft };
  }
  return { wells: null, gpm_each: null, drop_ft: null };
}

// Stehfest (1970) weights for turning a Laplace-transform answer back into time, 14 terms.
const STEHFEST = (() => {
  const n = 14, half = n / 2, fact = (k) => (k < 2 ? 1 : k * fact(k - 1)), weights = [];
  for (let i = 1; i <= n; i++) {
    let sum = 0;
    for (let k = Math.floor((i + 1) / 2); k <= Math.min(i, half); k++) {
      sum += k ** half * fact(2 * k) / (fact(half - k) * fact(k) * fact(k - 1) * fact(i - k) * fact(2 * k - i));
    }
    weights.push((-1) ** (i + half) * sum);
  }
  return weights;
})();

/**
 * Papadopulos-Cooper function F(u, alpha, rho): the well function for a wide well that holds its own stored water.
 *   u = r^2 S/(4Tt) at the point; alpha = rw^2 S/rc^2 (rw = radius open to the aquifer, rc = radius where the level
 *   falls); rho = r/rw (1 = inside the well). betaW = rw x sqrt(leakance/T), 0 = no leakage.
 * Source: Papadopulos and Cooper (1967); table 8.1 of Reed (1980), USGS TWRI 3-B3.
 * How: the Laplace-transform answer, K0(rho q)/(p [q K1(q) + p K0(q)/(2 alpha)]) with q = sqrt(p + betaW^2), is turned
 * back into time with Stehfest's (1970) rule.
 * Checked two ways. Against SciPy's direct integration of the published integral: 5 digits at the well, 3 to 4 away
 * from it. Against the 32 published values at the well: 31 within 0.6 percent. Away from the well the printed table
 * is itself rough for u of 1 or more (up to 8 percent off SciPy's integration).
 * Leakage is our own addition to the 1967 formula, through q, as for Hantush and Jacob (1955).
 */
export function papadopulosCooperF(u, alpha, rho = 1, betaW = 0) {
  const time = rho * rho / (4 * u), ln2 = Math.LN2 / time;
  let sum = 0;
  for (let i = 1; i <= 14; i++) {
    const p = i * ln2, q = Math.sqrt(p + betaW * betaW);
    let k = scaledBesselK(q);
    const bottom = p * (q * k.scaledK1 + p * k.scaledK0 / (2 * alpha));
    const top = rho === 1 ? k.scaledK0 : (k = scaledBesselK(rho * q)).scaledK0 * Math.exp(-(rho - 1) * q);
    sum += STEHFEST[i - 1] * top / bottom;
  }
  return Math.max(0, 2 * sum * ln2);
}

/**
 * Drop in or near a large-diameter well (dug or bored wells in glacial drift), feet.
 * Answers: how far the level falls when much of the water at first comes out of the well itself.
 * Equation: s = Q/(4 pi T) F(u, alpha, r/rw), Papadopulos and Cooper (1967).
 * openRadius_ft: radius of the part open to the aquifer; casingRadius_ft: radius where the water level moves (same for a
 * plain dug well); r_ft: distance of the point, default the well itself. periods: optional [{ gpm, startDay, stopDay }]
 * for on-and-off pumping and refilling.
 * Check on every answer: the well can never fall more than the water taken out of it, Q t/(pi rc^2). `storage_cap_ft`
 * gives that ceiling.
 * Accuracy: 5 digits in the well and 3 to 4 digits away from it, checked against direct integration in SciPy.
 * Do not use when: the drop is a large share of the wet thickness (check with thinnedDrop) or the well goes dry.
 */
export function largeDiameterDrop({ gpm, aquifer, days, openRadius_ft, casingRadius_ft = openRadius_ft, r_ft = openRadius_ft,
  periods = null }) {
  const { T, S, leakance } = checkAquifer(aquifer);
  mustBePositive(openRadius_ft, "open radius (ft)"); mustBePositive(casingRadius_ft, "casing radius (ft)");
  const r = Math.max(r_ft, openRadius_ft), alpha = openRadius_ft ** 2 * S / casingRadius_ft ** 2;
  const betaW = openRadius_ft * Math.sqrt(leakance / T), perGpm = FT3_DAY_PER_GPM / (4 * Math.PI * T);
  const at = (elapsed) => (elapsed > 0 ? perGpm * papadopulosCooperF(r * r * S / (4 * T * elapsed), alpha, r / openRadius_ft, betaW) : 0);
  let drop = 0, taken = 0;
  for (const p of periods ?? [{ gpm, startDay: 0 }]) {
    const start = p.startDay ?? 0, stop = p.stopDay ?? Infinity;
    drop += p.gpm * (at(days - start) - at(days - stop));
    taken += p.gpm * FT3_DAY_PER_GPM * Math.max(0, Math.min(days, stop) - start);
  }
  return { drop_ft: drop, storage_cap_ft: taken / (Math.PI * casingRadius_ft ** 2) };
}
