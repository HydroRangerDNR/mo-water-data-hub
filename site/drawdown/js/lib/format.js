// Numbers and words the way every screen writes them.
import { withCommas, countyName } from "../../engine/names.js";

export { withCommas };
const DATE = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric" });          // kept: making one takes longer than the rest of a line

/** A whole number with commas. Missing values say so. */
export function whole(v) { return v === null || v === undefined || !Number.isFinite(v) ? "not available" : withCommas(Math.round(v)); }

/** Feet of drop: two decimals under 1, one under 10, none above. Same rule as the engine. */
export function feet(v) {
  if (v === null || v === undefined || !Number.isFinite(v)) return "not available";
  if (v < 0.01) return "less than 0.01";
  return v < 0.995 ? v.toFixed(2) : v < 9.95 ? v.toFixed(1) : whole(v);
}
/** Feet for tight places such as drawings: "<0.01" instead of words. */
export function feetShort(v) { return v !== null && v !== undefined && v < 0.01 ? "<0.01" : v === null || v === undefined ? "n/a" : feet(v); }

/** "0.9 to 8.3 ft", or one plain phrase when both ends are tiny. */
export function range(r) { return !r ? "not available" : r.p90 < 0.01 ? "under 0.01 ft" : `${r.p10 < 0.01 ? "under 0.01" : feet(r.p10)} to ${feet(r.p90)} ft`; }

/** Three meaningful digits with commas, for rates such as 1,530,000. */
export function rounded(v, digits = 3) { return v === null || v === undefined ? "not available" : withCommas(+Number(v).toPrecision(digits)); }

export const gpm = (gpd) => gpd / 1440;
export const plural = (n, one, many = one + "s") => `${whole(n)} ${n === 1 ? one : many}`;
export const miles = (v) => (v < 0.1 ? v.toFixed(2) : v < 9.95 ? v.toFixed(1) : whole(v)).replace(/\.0$/, "");

/** A small or large scientific value in plain digits: 7,660 or 0.0005. */
export function value(v) {
  if (v === null || v === undefined || !Number.isFinite(v)) return "not available";
  if (v === 0) return "0";
  return v >= 100 ? withCommas(+v.toPrecision(3)) : v >= 0.0001 ? String(+v.toPrecision(2)) : (+v.toPrecision(2)).toFixed(Math.min(12, 1 - Math.floor(Math.log10(v)))).replace(/0+$/, "");
}

/** A distance in words for sentences: "a quarter mile", "1 mile", "2.6 miles". */
export const mileWords = (v) => (v === 0.25 ? "a quarter mile" : v === 0.5 ? "half a mile" : v === 1 ? "1 mile" : v < 1 ? `${+v.toFixed(2)} mile` : `${v < 9.95 ? +v.toFixed(v < 3 ? 2 : 1) : whole(v)} miles`);

/** How well the answer is supported, in one word (1 is strongest). */
export const evidenceWord = (e) => (e?.word ?? ["", "Strong", "Good", "Fair", "Thin", "Weak"][e?.rating] ?? "not available").toLowerCase();
export const oneWell = (verdict) => ({ yes: "One well can make this amount.", stretch: "One well may make this amount." })[verdict] ?? "One well cannot make this amount.";

const WORDS = { N: "north", NE: "northeast", E: "east", SE: "southeast", S: "south", SW: "southwest", W: "west", NW: "northwest" };
export const directionWord = (short) => WORDS[short] ?? short;
/** Compass word for a bearing in degrees. */
export const bearingWord = (deg) => WORDS[["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round((((deg % 360) + 360) % 360) / 45) % 8]];

/**
 * A name from public source data, ready to show. Some source records put an em dash in a name (for example
 * "North Field \u2014 Well 2"); the tool's own text never uses one, so it is written as a comma and a space
 * ("North Field, Well 2"). The source files themselves are not edited (ARCHITECTURE.md, section 7.4).
 */
export function plainName(text) {
  // A dash at either end is dropped; one between two parts becomes ", ". Text without an em dash is returned as it was.
  return String(text ?? "").replace(/^\s*\u2014\s*|\s*\u2014\s*$/g, "").replace(/\s*\u2014\s*/g, ", ");
}

/** Makes text safe to put in HTML. Every name shown through it also gets plainName, so no em dash reaches the page. */
export const safe = (text) => plainName(text).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** "Vernon County" from the engine's "Vernon"; the independent city keeps its own name ("St. Louis city"). */
export const countyLabel = (name) => (!name ? "" : countyName(plainName(name)));

/** "December 29, 2026" from "2026-12-29". */
export function longDate(iso) {
  const day = new Date(`${iso?.slice(0, 10)}T12:00`); return Number.isNaN(day.getTime()) ? "not available" : DATE.format(day);
}
