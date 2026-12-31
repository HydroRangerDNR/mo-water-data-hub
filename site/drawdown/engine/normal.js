// Is a drop big for this place? Sets the tool's drop beside what a real observation well does in a usual year.
// No page access and no network. Records come from data/normal/, made by tools/make_normal.py. Depths are feet DOWN to the water: bigger is lower.
import { northOfRiver } from "./method.js";
import { milesBetween } from "./site.js";

export const NEAR_MI = 30, MOST_WELLS_SHOWN = 3;
const NORTH_LAT = 38.7;                        // outside Missouri there is no county list, so this latitude stands in for the Missouri River
const GROUND_FT = 1;                           // levels are compared to the foot

/** True where the deep rock is the Cambrian-Ordovician aquifer (north of the Missouri River) and not the Ozark aquifer. */
export const isNorth = (site) => (site.county ? northOfRiver(site.county) : site.point.lat > NORTH_LAT);

/** One aquifer for this question. The deep rock north and south of the Missouri River is two aquifers, as elsewhere in the tool. */
export const aquiferKey = (group, north) => (group === "OZ" ? (north ? "OZ north" : "OZ south") : group);

/** Compass direction from one point to another, as N, NE, E and so on. */
function directionTo(from, to) {
  const east = (to.lon - from.lon) * Math.cos(from.lat * Math.PI / 180), deg = Math.atan2(east, to.lat - from.lat) * 180 / Math.PI;
  return ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(((deg + 360) % 360) / 45) % 8];
}

/**
 * The nearest observation wells in the same aquifer, nearest first: up to 3 within 30 miles.
 * None that near: the single nearest one, with far = true. None at all: an empty list.
 */
export function nearestWells(wells, point, group, north) {
  const key = aquiferKey(group, north);
  const same = wells.filter((w) => aquiferKey(w.group, w.north) === key).map((w) => ({ ...w, dist_mi: milesBetween(point, w), direction: directionTo(point, w) })).sort((a, b) => a.dist_mi - b.dist_mi);
  const near = same.filter((w) => w.dist_mi <= NEAR_MI).slice(0, MOST_WELLS_SHOWN);
  return near.length ? { wells: near, far: false } : { wells: same.slice(0, 1), far: same.length > 0 };
}

/** How one length compares with another, in words that finish "31 feet, ...": "about twice that", "about a tenth of that". */
export function timesWords(times) {
  if (times < 0.01) return "under a hundredth of that";
  if (times < 0.085) return `about ${Math.max(1, Math.round(times * 100))} percent of that`;
  if (times < 0.15) return "about a tenth of that";
  if (times < 0.29) return times < 0.225 ? "about a fifth of that" : "about a quarter of that";
  if (times < 0.42) return "about a third of that";
  if (times < 0.6) return "about half that";
  if (times < 0.85) return times < 0.7 ? "about two thirds of that" : "about three quarters of that";
  if (times <= 1.15) return "about the same";
  if (times < 1.35) return "about a quarter more than that";
  if (times < 1.75) return "about one and a half times that";
  if (times < 2.25) return "about twice that";
  if (times < 9.5) return `about ${times < 3.5 ? +(Math.round(times * 2) / 2).toFixed(1) : Math.round(times)} times that`;
  return times < 100 ? `about ${Math.round(times)} times that` : "over 100 times that";
}

/**
 * The drop laid on one well's record:
 *   times         the drop divided by how far water moves in the middle year
 *   level_ft      depth to water if the drop came on top of the usual level
 *   past_low_ft   how far below the lowest on record that is (minus = still above it)
 *   years_more    full water years in which water moved farther than the drop, of years_all
 */
export function layDrop(well, years, drop_ft) {
  const full = years.filter((y) => y.full), level_ft = well.usual + drop_ft;
  return { times: well.swing > 0 ? drop_ft / well.swing : Infinity, level_ft, past_low_ft: level_ft - well.lowest, years_more: full.filter((y) => y.low_ft - y.high_ft > drop_ft).length, years_all: full.length };
}

/** Where the drop would leave the water against the lowest on record: "below", "at" or "above". */
export const againstLowest = (past_low_ft) => (past_low_ft > GROUND_FT ? "below" : past_low_ft < -GROUND_FT ? "above" : "at");

/**
 * Where the middle year sits around the well's usual level: { top, bottom } in feet down.
 * Water stands high for part of a year and low for the rest, so the year reaches both above and below the usual level.
 */
export const usualYear = (well) => ({ top: well.usual - well.swing_up, bottom: well.usual - well.swing_up + well.swing });

/** The year to show first: the full year that went lowest. */
export function lowestYear(rows) { const full = rows.filter((r) => r.full); return full.reduce((a, b) => (b.low_ft > a.low_ft ? b : a), full[0]).water_year; }

/** A well's year rows as plain records: { water_year, high_ft, high_day, low_ft, low_day, days, full }. */
export const yearRows = (file) => file.years.map((row) => Object.fromEntries(file.year_columns.map((k, i) => [k, row[i]])));
