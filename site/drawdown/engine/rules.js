// Runtime rules F (karst storage runs), G (local and model values disagree) and I (site test needed).
// They run in the browser for each result. The values pipeline has the same rules in Python
// (pipeline/drawdown_values/rules.py: f_karst_runs, g_disagreement, i_site_test), and
// tests/fixtures/rules_shared.json holds cases that both versions must answer the same.
//
// Source: the DNR county workbook, reviewed by Missouri Geological Survey staff on December 30, 2026.
//   Rule F: Methods sheet, row B2 ("Theis run twice: low S (0.0002) for the fast, deep response and high S (up to 0.02)
//           for long-term drainage").
//   Rule G: Start Here ("Where local tests and the USGS model or map differ by more than 3 times, the Aquifer Values
//           sheet says DISAGREEMENT. Run both.").
//   Rule I: Start Here, step 5 ("If the evidence rating is 4 or 5, or the high case would affect a well, require a site
//           test (method G2) before a finding."). The same step says MGS left a "large" withdrawal undefined, so no
//           size requires a site test. The pumping rate is therefore never an input here.
//
// Every function is pure: it reads only its arguments and returns a new object. Nothing here changes a drop; the engine
// (assess.js) runs the drawdowns these rules ask for and fills result.mgs_method (ARCHITECTURE section 6).
// Owner: engine-method.

/** The Methods sheet code for the Ozark Aquifer, unconfined to semiconfined, in karst (the Salem Plateau). */
export const KARST_METHOD = "B2";

/** Rule F, karst: storage for the quick, deep response (Methods sheet, row B2). */
export const KARST_LOW_S = 0.0002;

/** Rule F, karst: the most storage the long-term run may use ("up to 0.02", Methods sheet, row B2). */
export const KARST_HIGH_S_MAX = 0.02;

/** Rule F: storage values outside this range are not believable for any Missouri aquifer. */
export const PLAUSIBLE_S = [0.00001, 0.3];

/** Rule G: local and model values this many times apart are still in agreement; more than this is a DISAGREEMENT. */
export const DISAGREEMENT_RATIO = 3;

/** Rule I: evidence ratings that need a site test on their own (4 = calibrated model only, 5 = regional or analog). */
export const SITE_TEST_RATINGS = [4, 5];

// Ratios are worked out in floating point, so 2.1 / 0.7 comes out a hair above 3. A ratio within this share of 3
// counts as exactly 3, which the workbook does not flag.
const SAME_SHARE = 1e-9;

// The labels the engine already uses for the two karst runs (assess.js, the B2 "compare" rows).
const LOW_LABEL = "Low storage: the quick, deep response";
const HIGH_LABEL = "High storage: long-term draining";

// ---------------------------------------------------------------------------------------------------------------
// Rule F, karst storage runs
// ---------------------------------------------------------------------------------------------------------------

/**
 * Rule F, karst runs. In karst Ozark rock (method B2) storage is run twice: 0.0002 for the quick, deep response, and the
 * high storage of the values used, at most 0.02, for long-term draining.
 *
 * Which high value: the workbook's 40 B2 rows of Aquifer Values all give S low 0.0002 and S high 0.02 (their basis says
 * "0.02 for the unconfined case (WRI 89-4079)"), and the Methods sheet says "up to 0.02". So the high run uses the row's
 * own S high, capped at 0.02. If the row has no usable S high (missing, outside the plausible 0.00001 to 0.3, or below
 * the low run's 0.0002, which could not be a long-term value), the Methods sheet's 0.02 is used and `from` says so.
 *
 * method:  the Methods sheet code of the result ("B2" is karst). It decides when it is given.
 * setting: the aquifer words of the values row, read only when there is no method code. The B2 rows say
 *          "Ozark Aquifer (unconfined to semiconfined, karst)"; words naming both Ozark and karst count as karst.
 * S:       the storage of the values used, { low, central, high } (county values file) or { p10, p50, p90 } (statewide
 *          grid). Only the high end is read: the low run is always 0.0002.
 *
 * Returns null where the rule does not apply. Otherwise
 * { low_S: { S, label }, high_S: { S, label, from: "row" | "capped" | "methods" }, note }.
 */
export function karstStorageRuns({ method, setting, S } = {}) {
  if (!isKarst(method, setting)) return null;
  const high = karstHighS(S);
  return {
    low_S: { S: KARST_LOW_S, label: LOW_LABEL },
    high_S: { S: high.S, label: HIGH_LABEL, from: high.from },
    note: karstNote(high)
  };
}

/** True when the result is karst Ozark rock: the method code when there is one, else the row's aquifer words. */
function isKarst(method, setting) {
  const code = typeof method === "string" ? method.trim().toUpperCase() : "";
  if (code) return code === KARST_METHOD;
  return typeof setting === "string" && /\bozark\b/i.test(setting) && /\bkarst\b/i.test(setting);
}

/** The high storage for the long-term run, and where it came from. */
function karstHighS(S) {
  const given = highEnd(S);
  if (!storagePlausible(given) || given < KARST_LOW_S) return { S: KARST_HIGH_S_MAX, from: "methods", given };
  if (given > KARST_HIGH_S_MAX) return { S: KARST_HIGH_S_MAX, from: "capped", given };
  return { S: given, from: "row", given };
}

/** The high end of a storage range in either shape, or null. */
function highEnd(S) {
  if (!S || typeof S !== "object") return null;
  return S.high ?? S.p90 ?? null;
}

/** Rule F, plausible: a storage value from 0.00001 to 0.3, ends included. */
export function storagePlausible(S) {
  return typeof S === "number" && Number.isFinite(S) && S >= PLAUSIBLE_S[0] && S <= PLAUSIBLE_S[1];
}

/** The method note for the two karst runs. */
function karstNote(high) {
  const runs = `Karst Ozark rock (method ${KARST_METHOD}): storage is run twice, S ${KARST_LOW_S} for the quick, deep response and S ${storageWords(high.S)} for long-term draining.`;
  if (high.from === "capped") return `${runs} The values used give a high storage of ${storageWords(high.given)}, above the ${KARST_HIGH_S_MAX} the Methods sheet allows for karst, so ${KARST_HIGH_S_MAX} is used.`;
  if (high.from === "methods") return `${runs} The values used give no usable high storage, so the Methods sheet's ${KARST_HIGH_S_MAX} is used.`;
  return `${runs} The high value is the high storage of the values used, at most ${KARST_HIGH_S_MAX} as the Methods sheet says.`;
}

/** A storage value as written in the workbook: plain decimals, no exponent. */
function storageWords(S) {
  return Number(S.toPrecision(3)).toFixed(10).replace(/0+$/, "").replace(/\.$/, "");
}

// ---------------------------------------------------------------------------------------------------------------
// Rule G, disagreement between the local and model values
// ---------------------------------------------------------------------------------------------------------------

/**
 * Rule G. Compares the local transmissivity (the DNR county workbook value) with the model or map value (the statewide
 * grid at the point). ratio = larger / smaller, so the order does not matter. Flagged only when the ratio is MORE than 3:
 * exactly 3 is not flagged. When flagged, the engine runs and shows both.
 *
 * localT, modelT: transmissivity, ft²/day. A value that is missing, zero or below zero cannot be compared: the answer is
 * then not flagged, its ratio is null and the text says which value is not available.
 * localLabel, modelLabel: optional words for the two values in the text.
 *
 * Returns { flagged, ratio, text }.
 */
export function disagreement({ localT, modelT, localLabel = "the local value", modelLabel = "the model value" } = {}) {
  const missing = [[localT, localLabel], [modelT, modelLabel]].filter(([T]) => !positive(T)).map(([, label]) => label);
  if (missing.length) {
    return { flagged: false, ratio: null, text: `${capital(localLabel)} and ${modelLabel} cannot be compared: ${andList(missing)} ${missing.length > 1 ? "are" : "is"} not available.` };
  }
  const ratio = Math.max(localT, modelT) / Math.min(localT, modelT);
  const flagged = ratio > DISAGREEMENT_RATIO * (1 + SAME_SHARE);
  return { flagged, ratio, text: disagreementText({ localT, modelT, localLabel, modelLabel, ratio, flagged }) };
}

/** The plain sentence for rule G, naming both values. */
function disagreementText({ localT, modelT, localLabel, modelLabel, ratio, flagged }) {
  const values = `${capital(localLabel)} is T ${transmissivityWords(localT)} ft²/day and ${modelLabel} is T ${transmissivityWords(modelT)} ft²/day`;
  if (flagged) return `DISAGREEMENT: ${values}, ${ratioWords(ratio, flagged)} times apart. That is more than ${DISAGREEMENT_RATIO} times, so both are run.`;
  return `${values}, ${ratioWords(ratio, flagged)} times apart. That is not more than ${DISAGREEMENT_RATIO} times, so they are not flagged as a disagreement.`;
}

/** A transmissivity as a reader would write it: whole numbers with commas from 100 up, 3 significant digits below. */
function transmissivityWords(T) {
  return T >= 100 ? withCommas(Math.round(T)) : String(Number(T.toPrecision(3)));
}

/** A ratio with up to 2 decimals below 10, whole above. A flagged ratio that rounds to 3 reads "just over 3". */
function ratioWords(ratio, flagged) {
  const words = ratio < 10 ? String(Number(ratio.toFixed(2))) : withCommas(Math.round(ratio));
  return flagged && words === String(DISAGREEMENT_RATIO) ? `just over ${DISAGREEMENT_RATIO}` : words;
}

// ---------------------------------------------------------------------------------------------------------------
// Rule I, site test needed
// ---------------------------------------------------------------------------------------------------------------

/**
 * Rule I. A site aquifer test (method G2) is needed before a finding when the evidence rating is 4 or 5, or when the
 * high case affects a well. MGS left a "large" withdrawal undefined, so no pumping rate or size is an input: size alone
 * never requires a site test.
 *
 * rating: the evidence rating, a whole number 1 to 5, or the workbook's words for it ("4 Calibrated model only").
 *   Anything else reads as "not available" and does not count as 4 or 5.
 * affectedWells: the wells the high case affects, as labels or as objects with a label, name or id (an object with
 *   affected: false is skipped, so the engine may pass its whole list). true and false are also accepted, for when the
 *   wells have no names (true reads as "a well").
 *
 * Returns { needed, reasons, note }. reasons holds "rating 4 or 5" and one "the high case affects <well>" per well.
 */
export function siteTestNeeded({ rating, affectedWells } = {}) {
  const value = ratingOf(rating), byRating = SITE_TEST_RATINGS.includes(value), wells = wellNames(affectedWells);
  const reasons = [...(byRating ? ["rating 4 or 5"] : []), ...wells.map((well) => `the high case affects ${well}`)];
  return { needed: reasons.length > 0, reasons, note: siteTestNote(value, wells, reasons.length > 0) };
}

/**
 * The evidence rating as a whole number 1 to 5, or null when it is not available. The workbook writes ratings as words
 * with the number first ("5 Regional or analog value"), so a string is read by its leading digit.
 */
function ratingOf(rating) {
  const value = typeof rating === "string" ? Number(rating.match(/^\s*([1-5])(?![\d.])/)?.[1] ?? NaN) : rating;
  return Number.isInteger(value) && value >= 1 && value <= 5 ? value : null;
}

/** Names of the affected wells, in the order given. */
function wellNames(affectedWells) {
  if (affectedWells === true) return ["a well"];
  if (!Array.isArray(affectedWells)) return [];
  return affectedWells
    .filter((well) => well && !(typeof well === "object" && well.affected === false))
    .map((well) => (typeof well === "string" ? well : String(well.label ?? well.name ?? well.id ?? "a well")));
}

/** The method note for rule I. It always says that no size alone requires a site test. */
function siteTestNote(rating, wells, needed) {
  const ratingPart = rating === null ? "the evidence rating is not available" : `the evidence rating is ${rating}`;
  const wellPart = wells.length ? `the high case affects ${andList(wells)}` : "the high case affects no well that was checked";
  const first = needed
    ? `A site aquifer test (method G2) is needed before a finding: ${ratingPart}, and ${wellPart}.`
    : `These rules do not call for a site aquifer test: ${ratingPart}, and ${wellPart}.`;
  return `${first} No withdrawal size alone requires a site test: the Missouri Geological Survey review left a "large" withdrawal undefined, so the pumping rate is not part of this check.`;
}

// ---------------------------------------------------------------------------------------------------------------
// The values file's rules block
// ---------------------------------------------------------------------------------------------------------------

/**
 * Compares the `rules` block of county_values.json (ARCHITECTURE section 5.3) with the numbers in this file, so the
 * browser never runs rules that differ from the ones the values were made with. Returns a list of plain sentences, one
 * per difference; an empty list means they match.
 */
export function rulesMismatch(rules) {
  if (!rules || typeof rules !== "object") return ["The values file has no rules block."];
  const checks = [
    ["G_ratio", rules.G_ratio, DISAGREEMENT_RATIO],
    ["F_karst.low", rules.F_karst?.low, KARST_LOW_S],
    ["F_karst.high_max", rules.F_karst?.high_max, KARST_HIGH_S_MAX],
    ["F_plausible low end", rules.F_plausible?.[0], PLAUSIBLE_S[0]],
    ["F_plausible high end", rules.F_plausible?.[1], PLAUSIBLE_S[1]]
  ];
  const found = checks.filter(([, got, want]) => got !== want).map(([name, got, want]) => `${name} is ${got === undefined ? "missing" : JSON.stringify(got)} in the values file; the engine uses ${want}.`);
  if (rules.large_withdrawal !== null) found.push(`large_withdrawal is ${rules.large_withdrawal === undefined ? "missing" : JSON.stringify(rules.large_withdrawal)} in the values file; it must be null (left undefined).`);
  return found;
}

// ---------------------------------------------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------------------------------------------

const positive = (value) => typeof value === "number" && Number.isFinite(value) && value > 0;
const capital = (words) => words.charAt(0).toUpperCase() + words.slice(1);
const withCommas = (whole) => String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** "a", "a and b", "a, b and c". */
function andList(items) {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
