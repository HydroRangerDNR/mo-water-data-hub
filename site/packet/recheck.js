// Re-check with today's data: compares a saved run with a fresh run of the
// same inputs, item by item, and draws the two side by side. Also holds the
// words and number formats the review packet uses (packet.js), so the packet
// and the comparison always show a value the same way. See ARCHITECTURE.md,
// section 7.3, and receipt.js for what a run holds.
//
// The rounding rule (ROUNDING_RULE below, shown with every comparison):
//   - a result number is compared at 3 significant figures, the precision the
//     packet and the comparison show, so differences in the last digits of the
//     arithmetic never count as a change;
//   - two whole numbers (counts, years, gallons a day as entered) are compared
//     exactly;
//   - an input number is compared exactly, except that differences smaller
//     than one part in a billion (computer rounding) are ignored;
//   - words, dates and versions are compared exactly.
// A value missing on one side counts as changed and shows "not available"
// there, never zero.
//
// Owner: survey-packet.

export const SIGNIFICANT_FIGURES = 3;
export const INPUT_TOLERANCE = 1e-9;
export const NOT_AVAILABLE = "not available";
export const ROUNDING_RULE = "How a change is counted: results are compared at 3 significant figures, the precision shown here. " +
  "Whole numbers, words, dates and versions are compared exactly. " +
  "Inputs are compared exactly, ignoring differences under one part in a billion (computer rounding). " +
  "A value missing from one run counts as a change.";

// The groups, in the order the comparison walks them.
export const GROUPS = Object.freeze([
  { id: "inputs", title: "Inputs" },
  { id: "results", title: "Results" },
  { id: "versions", title: "Engine and values versions" },
  { id: "data_dates", title: "Data dates" },
]);

// ---- Words ---------------------------------------------------------------------------

// Words for the short names runs use. A name not listed here is spelled out
// from its parts (see wordsFor), so a new result still reads plainly.
const WORDS = {
  // Both kinds
  lat: "latitude", lon: "longitude", days: "days of pumping",
  // Site survey inputs (js/survey.js readForm)
  gpd: "amount to compare (gallons a day)", radius_mi: "search radius (miles)", trace_mi: "river trace (miles)",
  withdrawals: "other withdrawal point", end_use: "end use", end_use_description: "end use description",
  peak_gpm: "peak rate (gallons a minute)", months: "months of use", source_type: "source of water",
  transport: "how the water is moved", drawdown: "drawdown", enabled: "included",
  amount_cfs: "amount (cubic feet a second)", inside_missouri: "inside Missouri",
  // Drawdown inputs (drawdown/js/store.js)
  rate_gpd: "pumping rate (gallons a day)", depth_ft: "well depth (feet)", casing_ft: "casing depth (feet)",
  bedrock_ft: "depth to bedrock (feet)", unit: "rock unit",
  others: "other pumping well", limit_ft: "drop limit (feet)", check_mi: "reading distance (miles)",
  T_override: "transmissivity set by hand (square feet a day)", S_override: "storage set by hand",
  leakance_override: "leakance set by hand (per day)",
  // Drawdown results (engine result.mgs_method, ARCHITECTURE.md section 6)
  T: "transmissivity (square feet a day)", S: "storage coefficient", p10: "low (10th percentile)",
  p50: "central (median)", p90: "high (90th percentile)", worst: "worst case (low T)", central: "central value",
  low_ft: "low (feet)", high_ft: "high (feet)", drop_ft_at_check: "drop at the reading distance (feet)",
  at_mi: "reading distance (miles)", rating: "evidence rating", site_test: "site test", needed: "needed",
  disagreement: "disagreement", ratio: "ratio", values_used: "values used", row_key: "workbook row",
  water_above_pump_ft: "water above the pump (feet)", drought_level_ft: "drought water level (feet)",
  pump_depth_ft: "pump depth, estimated (feet)", high_case_drop_ft: "high case drop (feet)",
  dist_mi: "distance (miles)", gpm: "gallons a minute",
};

// Words for a whole name in one part of a run only (the survey's results use
// "river" for the river itself; the drawdown inputs use it for a setting).
const EXACT = {
  "inputs.river": "River setting",
  "inputs.walls": "Valley walls setting",
};

// Unit endings of short names, spelled out.
const UNITS = { ft: "feet", mi: "miles", gpd: "gallons a day", gpm: "gallons a minute", cfs: "cubic feet a second", pct: "percent", sqft: "square feet" };

// Every lookup in these tables checks the table's own names only: a name from
// a receipt such as "x_constructor" must never reach an object's built-in
// parts (it would read "function Object() { [native code] }").
const own = (table, name) => (Object.prototype.hasOwnProperty.call(table, name) ? table[name] : null);

/** Plain words for one part of a short name, such as "miles_to_state_line" or "0_to_1_mi". */
function wordsFor(part) {
  const known = own(WORDS, part);
  if (known !== null) return known;
  const bits = String(part).split("_").filter(Boolean);
  const unit = bits.length > 1 ? own(UNITS, bits[bits.length - 1]) : null;
  if (unit !== null) bits.pop();
  return bits.join(" ") + (unit !== null ? ` (${unit})` : "");
}

/**
 * A receipt carries the words of the version that made it. Those made before version 1.2 call a survey's drawdown part
 * "Section 7.4", which no report has now: the same labels in today's words.
 */
export function todaysLabels(labels) {
  const today = (words) => words.replace(/^Section 7\.4, drawdown$/, "Drawdown (draft)").replace(/^Section 7\.4, drawdown, /, "Drawdown ").replace(/^Section 7\.4: /, "Drawdown: ");
  return labels && Object.fromEntries(Object.entries(labels).map(([key, words]) => [key, typeof words === "string" ? today(words) : words]));
}

/** The words for an item: a label the run carries, else one built from the parts of its name. */
export function labelFor(group, path, labels = null) {
  const key = path.join(".");
  if (labels && typeof own(labels, `${group}.${key}`) === "string") return labels[`${group}.${key}`];
  if (group === "data_dates" || group === "versions") return key;  // file and version names are shown as they are
  if (own(EXACT, `${group}.${key}`) !== null) return EXACT[`${group}.${key}`];
  // The survey's key facts use dotted names ("withdrawal_1.miles_to_state_line"): each piece reads as a part.
  const parts = path.flatMap((part) => (typeof part === "string" ? part.split(".").filter(Boolean) : [part]));
  const words = [];
  for (const part of parts) {
    if (typeof part === "number") words[words.length - 1] = `${words[words.length - 1] || "item"} ${part + 1}`;
    else words.push(wordsFor(part));
  }
  const text = words.join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// ---- A DISAGREEMENT, in words ------------------------------------------------------------
// The drawdown engine (result.mgs_method.disagreement, engine/method.js) flags a
// DISAGREEMENT in one of two ways, and runs both values each time:
//   by "rule_g":       the county workbook's central T against the statewide map
//                      value at the point, more than 3 times apart (rule G);
//   by "workbook_row": the DNR county workbook's own flag on the row (its local
//                      tests against a model value, such as the USGS Ozark
//                      model's county median).
// `also` holds the other one when both apply. A packet is a lasting record, so
// it names which one fired and what the second value is, from the block itself.

const keepNumber = (v) => (typeof v === "number" && Number.isFinite(v) ? +v.toPrecision(6) : null);
// An engine code such as "rule_g" or "county_workbook_basis": lower-case letters and underscores only, else null.
const codeOf = (v) => (typeof v === "string" && /^[a-z_]{1,40}$/.test(v) ? v : null);
const upperFirst = (text) => (text ? text.charAt(0).toUpperCase() + text.slice(1) : text);

/** The words for one DISAGREEMENT block: { flag, ratio, second }, or null when there is no block. */
export function disagreementWords(block) {
  if (!block || typeof block !== "object") return null;
  const local = (typeof block.local?.label === "string" && plainText(block.local.label)) || "the DNR county workbook's central value";
  const second = (typeof block.model?.label === "string" && plainText(block.model.label)) || "the second value";
  const ratio = `How many times apart ${local} and ${second} are`;
  if (block.by === "rule_g") return { flag: `Rule G: ${local} and ${second} are more than 3 times apart`, ratio, second };
  if (block.by === "workbook_row") {
    return { flag: `The DNR county workbook flags this row as a DISAGREEMENT between its local tests and a model or map value; the second run uses ${second}`, ratio, second };
  }
  return { flag: `DISAGREEMENT between ${local} and ${second}`, ratio, second };
}

/**
 * The items a run records for a DISAGREEMENT block, in order: what flagged it,
 * the ratio, what the second value is, the second run's T and drop and the
 * engine's codes for both (by, model.source); then
 * the same for `also` when both ways fired. [{ key, label, value }]; empty
 * when there is no block. Numbers keep 6 significant figures.
 */
export function disagreementItems(block) {
  const items = [];
  const first = disagreementWords(block);
  if (!first) return items;
  const add = (key, label, value) => items.push({ key, label, value });
  add("disagreement_by", "What flags the DISAGREEMENT", first.flag);
  add("disagreement_ratio", first.ratio, keepNumber(block.ratio));
  add("second_source", "Second run: the value used", upperFirst(first.second));
  add("second_T", "Second run: transmissivity (square feet a day)", keepNumber(block.model?.T));
  add("second_ft", "Second run: drop at the reading distance (feet)", keepNumber(block.model?.drop_ft_at_check));
  // The engine's own codes as well, so a reviewer can match the record to the engine without the words.
  add("disagreement_by_code", "What flags the DISAGREEMENT (engine code)", codeOf(block.by));
  add("second_source_code", "Second run: where the value comes from (engine code)", codeOf(block.model?.source));
  const also = disagreementWords(block.also);
  if (also) {
    const lower = (text) => text.charAt(0).toLowerCase() + text.slice(1);
    add("also_disagreement_by", "Also flagged by", also.flag);
    add("also_disagreement_ratio", `Also flagged: ${lower(also.ratio)}`, keepNumber(block.also.ratio));
    add("also_second_source", "Also flagged: the second run's value", upperFirst(also.second));
    add("also_second_T", "Also flagged: second run transmissivity (square feet a day)", keepNumber(block.also.model?.T));
    add("also_second_ft", "Also flagged: second run drop at the reading distance (feet)", keepNumber(block.also.model?.drop_ft_at_check));
    add("also_disagreement_by_code", "Also flagged by (engine code)", codeOf(block.also.by));
    add("also_second_source_code", "Also flagged: where the second value comes from (engine code)", codeOf(block.also.model?.source));
  }
  return items;
}

// ---- Values --------------------------------------------------------------------------

/** Text for the page: no em dash (some public records hold one in a name; shown as a comma and a space). */
export function plainText(text) {
  return String(text).replace(/\s*\u2014\s*/g, ", ");
}

/** Escapes text for HTML. Every value from a run passes through this: a receipt can come from anyone. */
export function escapeHtml(text) {
  return plainText(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const isMissing = (v) => v === null || v === undefined || v === "" || (typeof v === "number" && !Number.isFinite(v));

/** A number at 3 significant figures (the rounding rule), as a number. */
export function roundSignificant(value, figures = SIGNIFICANT_FIGURES) {
  return value === 0 ? 0 : Number(value.toPrecision(figures));
}

/**
 * A value as the packet and the comparison show it.
 *   mode "rounded" (results): whole numbers in full, other numbers at 3 significant figures;
 *   mode "exact" (inputs and everything else): numbers as given.
 * Missing values show "not available", never zero.
 */
export function formatValue(value, { mode = "exact", key = "" } = {}) {
  if (isMissing(value)) return NOT_AVAILABLE;
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "number") {
    // Years read as years (2014, not 2,014).
    const grouping = !/year/i.test(key);
    if (Number.isInteger(value)) return value.toLocaleString("en-US", { useGrouping: grouping, maximumFractionDigits: 0 });
    if (mode === "rounded") return roundSignificant(value).toLocaleString("en-US", { useGrouping: grouping, maximumSignificantDigits: SIGNIFICANT_FIGURES });
    return value.toLocaleString("en-US", { useGrouping: grouping, maximumFractionDigits: 12 });
  }
  if (Array.isArray(value)) return value.length ? value.map((v) => formatValue(v, { mode, key })).join(", ") : "none";
  if (typeof value === "object") return Object.keys(value).length ? JSON.stringify(value) : "none";
  return plainText(value);
}

// The drops in a drawdown run (site/drawdown/js/run/run-of.js). One under 0.01 ft is written "less than 0.01", as on the
// screen, never as 0 or as digits no one can measure. The comparison keeps the digits, since it is about small differences.
// (A survey keeps them under section_7_4.)
const DROP_KEYS = /^(?:section_7_4\.)?(worst|central|central_low|central_high|second|also_second|karst_low_S|karst_high_S|nearby_added|statewide_\w+)_ft$/;
/** formatValue for the packet and a reopened run: the same words, with a drop too small to measure said so. */
export function formatResult(value, { mode = "exact", key = "" } = {}) {
  return DROP_KEYS.test(key) && typeof value === "number" && value >= 0 && value < 0.01 ? "less than 0.01" : formatValue(value, { mode, key });
}

/**
 * Every item in a part of a run, as [{ path, value }], in the run's own order.
 * Objects are opened up; a list of plain values (such as months of use) stays
 * one item; a list of objects (such as other withdrawal points) is opened
 * item by item.
 */
export function flatten(value, path = [], out = []) {
  const plainList = Array.isArray(value) && value.every((v) => v === null || typeof v !== "object");
  if (value !== null && typeof value === "object" && !plainList && Object.keys(value).length) {
    if (Array.isArray(value)) value.forEach((v, i) => flatten(v, [...path, i], out));
    else for (const [k, v] of Object.entries(value)) flatten(v, [...path, k], out);
  } else if (path.length) {
    out.push({ path, value });
  }
  return out;
}

// ---- Comparing -----------------------------------------------------------------------

/** Two numbers the same under the rounding rule for their group? */
function sameNumber(a, b, mode) {
  if (a === b) return true;
  if (Number.isInteger(a) && Number.isInteger(b)) return false;
  if (mode === "rounded") return roundSignificant(a) === roundSignificant(b);
  return Math.abs(a - b) <= INPUT_TOLERANCE * Math.max(1, Math.abs(a), Math.abs(b));
}

/** Two values the same under the rounding rule? Missing equals missing. */
function sameValue(a, b, mode) {
  if (isMissing(a) && isMissing(b)) return true;
  if (isMissing(a) || isMissing(b)) return false;
  if (typeof a === "number" && typeof b === "number") return sameNumber(a, b, mode);
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => sameValue(v, b[i], mode));
  if (typeof a === "object" || typeof b === "object") return JSON.stringify(a) === JSON.stringify(b);
  return a === b;
}

/** Same value exactly, digit for digit (used to say when only rounding differs). */
function identical(a, b) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/** Which way a changed number moved: "up", "down", or null for anything that is not two numbers. */
function directionOf(savedValue, freshValue, changed) {
  if (!changed || typeof savedValue !== "number" || typeof freshValue !== "number") return null;
  if (!Number.isFinite(savedValue) || !Number.isFinite(freshValue) || savedValue === freshValue) return null;
  return freshValue > savedValue ? "up" : "down";
}

/** One row of the comparison. direction: "up" or "down" for a changed number, else null. */
function row(group, key, what, savedValue, freshValue, mode, changedNote) {
  const has = (v) => v !== undefined;
  const changed = !sameValue(savedValue, freshValue, mode);
  const direction = directionOf(savedValue, freshValue, changed);
  let note = "";
  if (changed && !has(savedValue)) note = "Not in the saved run.";
  else if (changed && !has(freshValue)) note = "Not in today's run.";
  else if (changed) note = changedNote || (direction === "up" ? "Higher in today's run." : direction === "down" ? "Lower in today's run." : "");
  else if (!identical(savedValue, freshValue) && !isMissing(savedValue) && !isMissing(freshValue)) {
    // The same under the rule, but not digit for digit: say so, so nobody wonders.
    note = mode === "rounded" ? `Differs only past ${SIGNIFICANT_FIGURES} significant figures.` : "Differs only by computer rounding.";
  }
  return {
    group, key, what,
    saved: formatValue(savedValue, { mode, key }),
    fresh: formatValue(freshValue, { mode, key }),
    changed,
    direction,
    note,
  };
}

/** Rows for one part of the two runs (inputs or results), saved run's order first. */
function partRows(group, savedPart, freshPart, mode, labels, changedNote) {
  const saved = new Map(flatten(savedPart || {}).map((item) => [item.path.join("."), item]));
  const fresh = new Map(flatten(freshPart || {}).map((item) => [item.path.join("."), item]));
  const keys = [...saved.keys(), ...[...fresh.keys()].filter((k) => !saved.has(k))];
  return keys.map((key) => {
    const path = (saved.get(key) || fresh.get(key)).path;
    return row(group, key, labelFor(group, path, labels), saved.get(key)?.value, fresh.get(key)?.value, mode, changedNote);
  });
}

/** A note for a data date that moved: newer or older data. */
function dateNote(saved, fresh) {
  if (typeof saved === "string" && typeof fresh === "string") {
    if (fresh > saved) return "Newer data in today's run.";
    if (fresh < saved) return "Today's run used older data than the saved run.";
  }
  return "";
}

/**
 * What changed between a saved run and a fresh run of the same inputs:
 * [{ group, key, what, saved, fresh, changed, note }], one row for every
 * input, result, version and data date in either run. saved and fresh are
 * the values as shown (text); changed follows the rounding rule above.
 */
export function compareRuns(saved, fresh) {
  if (!saved || typeof saved !== "object" || !fresh || typeof fresh !== "object") throw new TypeError("compareRuns needs two runs.");
  const labels = { ...(saved.labels || {}), ...(fresh.labels || {}) };
  const rows = [];
  if (saved.kind !== fresh.kind) {
    rows.push(row("versions", "kind", "Kind of run", saved.kind, fresh.kind, "exact", "These are different kinds of run, so they do not compare item by item."));
  }
  rows.push(...partRows("inputs", saved.inputs, fresh.inputs, "exact", labels, "The inputs differ, so this is not the same run."));
  rows.push(...partRows("results", saved.results, fresh.results, "rounded", labels, ""));
  rows.push(row("versions", "engine_version", "Engine version", saved.engine_version ?? null, fresh.engine_version ?? null, "exact",
    "The engine changed, so results can differ for that reason alone."));
  rows.push(row("versions", "values_version", "Values version", saved.values_version ?? null, fresh.values_version ?? null, "exact",
    "The aquifer values changed, so results can differ for that reason alone."));
  const savedDates = saved.data_dates || {}, freshDates = fresh.data_dates || {};
  const names = [...Object.keys(savedDates), ...Object.keys(freshDates).filter((k) => !(k in savedDates))];
  for (const name of names) {
    const r = row("data_dates", name, labelFor("data_dates", [name], labels), savedDates[name], freshDates[name], "exact", dateNote(savedDates[name], freshDates[name]));
    rows.push(r);
  }
  return rows;
}

/** How many rows changed, in all and by group. */
export function summarizeComparison(rows) {
  const byGroup = {};
  for (const r of rows) {
    byGroup[r.group] = byGroup[r.group] || { total: 0, changed: 0 };
    byGroup[r.group].total += 1;
    byGroup[r.group].changed += r.changed ? 1 : 0;
  }
  return { total: rows.length, changed: rows.filter((r) => r.changed).length, byGroup };
}

// ---- Drawing the comparison ------------------------------------------------------------

/** "December 30, 2026, 22:15 UTC" from an ISO date and time, or the text as given. */
export function formatMade(made) {
  if (isMissing(made)) return NOT_AVAILABLE;
  const date = new Date(made);
  if (Number.isNaN(date.getTime())) return plainText(made);
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const two = (n) => String(n).padStart(2, "0");
  return `${months[date.getUTCMonth()]} ${date.getUTCDate()}, ${date.getUTCFullYear()}, ${two(date.getUTCHours())}:${two(date.getUTCMinutes())} UTC`;
}

let tables = 0;

// The mark before "Changed": which way a number moved, or a plain dot for
// anything else (words, dates, yes or no). The note says it in words.
const MARKS = { up: "&#9650;", down: "&#9660;" };
const NEUTRAL_MARK = "&#9679;";

/**
 * The side-by-side table as HTML: every row, grouped (inputs, results,
 * versions, data dates). A changed row says "Changed" in words and carries a
 * marked edge, so a change never depends on color. Options: saved and fresh
 * (the two runs, for the column heads: when each was made and its versions),
 * heading (default "What changed since this run was saved"), level (heading
 * level, default 2), note (a sentence to read before the count, such as which
 * public service did not answer today).
 */
export function comparisonHtml(rows, { saved = null, fresh = null, heading = "What changed since this run was saved", level = 2, note = "" } = {}) {
  tables += 1;
  const id = `rc-title-${tables}`;
  const h = Math.min(6, Math.max(2, Number(level) || 2));
  const { total, changed } = summarizeComparison(rows);
  const head = (title, run) => {
    if (!run) return escapeHtml(title);
    return `${escapeHtml(title)}<span class="rc__run">Made ${escapeHtml(formatMade(run.made))}</span>` +
      `<span class="rc__run">Engine ${escapeHtml(formatValue(run.engine_version))}; values ${escapeHtml(formatValue(run.values_version))}</span>`;
  };
  const line = (r) => `<tr class="rc__row${r.changed ? " rc__row--changed" : ""}">` +
    `<th scope="row">${escapeHtml(r.what)}</th>` +
    `<td>${escapeHtml(r.saved)}</td>` +
    `<td>${escapeHtml(r.fresh)}</td>` +
    `<td class="rc__flag">${r.changed ? `<strong class="rc__changed"><span aria-hidden="true">${own(MARKS, r.direction) ?? NEUTRAL_MARK} </span>Changed</strong>` : "Same"}</td>` +
    `<td class="rc__note">${escapeHtml(r.note)}</td></tr>`;
  // Every row is drawn: rows of a group this file does not know go under "Other items".
  const known = new Set(GROUPS.map((g) => g.id));
  const groups = [...GROUPS, { id: null, title: "Other items" }];
  const body = groups.map(({ id: group, title }) => {
    const mine = rows.filter((r) => (group === null ? !known.has(r.group) : r.group === group));
    if (!mine.length) return "";
    const count = mine.filter((r) => r.changed).length;
    return `<tbody class="rc__group"><tr class="rc__group-head"><th scope="colgroup" colspan="5">${escapeHtml(title)}` +
      `<span class="rc__count">${count} of ${mine.length} changed</span></th></tr>${mine.map(line).join("")}</tbody>`;
  }).join("");
  return `<section class="rc" aria-labelledby="${id}">` +
    `<h${h} class="rc__title" id="${id}">${escapeHtml(heading)}</h${h}>` +
    (note ? `<p class="rc__said">${escapeHtml(note)}</p>` : "") +
    `<p class="rc__summary">${changed} of ${total} items changed.${changed ? " Each changed item is marked Changed." : " Nothing changed."}</p>` +
    `<p class="rc__rule">${escapeHtml(ROUNDING_RULE)}</p>` +
    `<div class="rc__scroll" role="region" aria-labelledby="${id}-table" tabindex="0"><table class="rc__table">` +
    `<caption class="rc__caption" id="${id}-table">The saved run and today's run, side by side</caption>` +
    `<thead><tr><th scope="col">Item</th><th scope="col">${head("Saved run", saved)}</th><th scope="col">${head("Today's run", fresh)}</th>` +
    `<th scope="col">Changed?</th><th scope="col">Note</th></tr></thead>${body}</table></div></section>`;
}

/** Draws the comparison into a container on the page. Returns the container. */
export function renderComparison(container, rows, options = {}) {
  container.innerHTML = comparisonHtml(rows, options);
  return container;
}
