// Units used everywhere in this engine: feet, days, and gallons per minute.
// One gallon per minute is exactly 192.5 cubic feet per day
// (1,440 minutes x 231 cubic inches per gallon / 1,728 cubic inches per cubic foot).

export const FT3_DAY_PER_GPM = 192.5;
export const GALLONS_PER_FT3 = 1728 / 231;      // 7.48052
export const FEET_PER_MILE = 5280;

/** Gallons per day to gallons per minute. */
export const gpdToGpm = (gpd) => gpd / 1440;

/** Gallons per minute to gallons per day. */
export const gpmToGpd = (gpm) => gpm * 1440;

/** Stops with a clear message when a value that must be above zero is not. */
export function mustBePositive(value, name) {
  if (!(value > 0) || !Number.isFinite(value)) throw new RangeError(`${name} must be a number above zero (got ${value})`);
}

/**
 * Checks the three aquifer values and returns them tidied.
 * aquifer = { T: transmissivity ft2/day, S: storage coefficient (no unit), leakance: 1/day or null }.
 * null, undefined or 0 leakance means "no leakage".
 */
export function checkAquifer({ T, S, leakance }) {
  mustBePositive(T, "transmissivity T (ft2/day)");
  mustBePositive(S, "storage S");
  const L = leakance ?? 0;
  if (!(L >= 0) || !Number.isFinite(L)) throw new RangeError(`leakance must be zero or more, 1/day (got ${leakance})`);
  return { T, S, leakance: L };
}
