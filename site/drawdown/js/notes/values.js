// What the notes say about the county values, worked out each time a page opens from the files the values pipeline
// writes (data/values/county_values.json and reproduction.json, made by pipeline/drawdown_values/). Nothing here is typed
// in by hand: a number the files do not hold comes back as null, and the page says "not available".
import { open } from "./kit.js";

const here = (path) => new URL(`../../data/${path}`, import.meta.url);
/** A file that may not be there yet is "not available", not an error on the page. */
const maybe = (path) => open(here(path)).catch(() => null);
const isObject = (x) => Boolean(x) && typeof x === "object" && !Array.isArray(x);
const number = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);

/**
 * The values file and, once the pipeline has compared its rules with the workbook, the reproduction file. The second
 * is asked for only when the values file says a comparison was made, so a copy made before that step asks for no file
 * it does not have.
 */
export async function valueFiles() {
  const values = await maybe("values/county_values.json");
  const compared = isObject(values?.reproduction) || (values?.rows ?? []).some((r) => isObject(r.reproduced));
  const reproduction = compared ? await maybe("values/reproduction.json") : null;
  return { values, reproduction };
}

/** The middle of a list of numbers (the mean of the two middle ones when the count is even). */
function median(list) {
  const s = [...list].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
const toTens = (v) => Math.round(v / 10) * 10;

/** What the values file holds: its version and dates, how many rows and counties, the ratings, the DISAGREEMENT flags. */
export function valuesSummary(values) {
  if (!Array.isArray(values?.rows)) return null;
  const rows = values.rows, ratings = [1, 2, 3, 4, 5].map((value) => {
    const these = rows.filter((r) => r.rating === value), words = new Map();
    for (const r of these) if (r.rating_words) words.set(r.rating_words, (words.get(r.rating_words) ?? 0) + 1);
    return { value, rows: these.length, words: [...words].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null };
  });
  return {
    version: values.values_version ?? null, reviewed: values.reviewed ?? null, made: values.made ?? null,
    workbook: values.source?.file_name ?? null, sha256: values.source?.sha256 ?? null,
    rows: rows.length, counties: new Set(rows.map((r) => r.county)).size,
    ratings, unrated: rows.filter((r) => !Number.isInteger(r.rating)).length,
    disagreements: rows.filter((r) => r.disagreement === true).length
  };
}

/** The first list found under any of these names. */
const firstList = (o, names) => (isObject(o) ? names.map((k) => o[k]).find(Array.isArray) ?? null : null);
/** One row that differs, whatever words the pipeline used for its parts. */
function differRow(d) {
  if (typeof d === "string") return { key: "", what: d, why: "" };
  if (!isObject(d)) return { key: "", what: "", why: "" };
  const key = d.key ?? [d.county, d.slot].filter(Boolean).join("|");
  const what = d.what ?? d.field ?? (Array.isArray(d.fields) ? d.fields.join(", ") : "");
  return { key: String(key ?? ""), what: String(what ?? ""), why: String(d.why ?? d.reason ?? d.note ?? "") };
}
/** Which parts of a row's own reproduced flags came out different. */
const partsThatDiffer = (flags) => ["T", "S", "rating"].filter((k) => flags[k] === false).join(", ");

/**
 * Whether the code gives the workbook's own answers, from the reproduction file, else the summary in the values file,
 * else the flags on each row. Returns null when no comparison has been made yet.
 * The pipeline (build_values.py) marks each row's T and S true (all agree), false (one differs) or null (none differs,
 * one cannot be traced), and its rating true or false. A row is matched, differs, or is untraced; the three add up.
 */
export function reproductionSummary(values, reproduction) {
  // reproduction.json keeps the summary under "reproduction" beside its per-row list; the values file keeps it at the top.
  const pick = (x) => { if (!isObject(x)) return null; const inner = isObject(x.reproduction) ? x.reproduction : isObject(x.summary) ? x.summary : null; return inner ? { ...x, ...inner } : x; };
  const block = pick(reproduction) ?? pick(values?.reproduction);
  const rows = Array.isArray(values?.rows) ? values.rows : [], flags = rows.filter((r) => isObject(r.reproduced));
  if (!block && !flags.length) return null;
  const count = (k) => (flags.length ? flags.filter((r) => r.reproduced[k] === true).length : null);
  const listed = firstList(block, ["differ", "differs", "differences", "different", "mismatches"]);
  const differ = (listed ?? flags.filter((r) => partsThatDiffer(r.reproduced)).map((r) => ({ key: r.key, what: partsThatDiffer(r.reproduced), why: r.reproduced.note ?? "" }))).map(differRow);
  const untraced = (firstList(block, ["untraced"]) ?? []).map(differRow);
  const total = number(block?.rows) ?? number(block?.rows_checked) ?? number(block?.total) ?? (Array.isArray(block?.rows) ? block.rows.length : null) ?? (flags.length || null);
  const matched = number(block?.matched) ?? (total !== null && (listed || flags.length) ? total - differ.length - untraced.length : null);
  return {
    rows: total, matched, differ, untraced, checkedRows: flags.length,
    parts: { T: count("T"), S: count("S"), rating: count("rating") },
    made: block?.made ?? null, sha256: block?.workbook_sha256 ?? block?.source?.sha256 ?? null
  };
}

// The bedrock methods whose counties the statewide grid was set beside: Ozark, Cambrian-Ordovician and St. Francois.
const COMPARED_METHODS = ["B1", "B2", "B3", "B4"];

/**
 * The reviewed county values beside the statewide grid. counties = data/notes/fig/counties.json, which holds, per county,
 * the grid's one-spot and area ranges (low, middle, high) inside the county line. The workbook's reviewed values come
 * from the values file, joined by county on its bedrock row.
 */
export function compareCounties(counties, values) {
  if (!Array.isArray(counties?.rows) || !Array.isArray(values?.rows)) return null;
  const byKey = new Map(values.rows.map((r) => [r.key, r])), rows = [];
  for (const c of counties.rows) {
    const w = byKey.get(`${c[0]}|Bedrock`), T = w?.T;
    if (!w || !COMPARED_METHODS.includes(w.method) || ![T?.low, T?.central, T?.high].every((v) => number(v) !== null && v > 0)) continue;
    rows.push({ county: c[0], method: w.method, spot: c.slice(2, 5), area: c.slice(5, 8), workbook: [T.low, T.central, T.high], disagreement: w.disagreement === true });
  }
  if (!rows.length) return null;
  const inside = (r, [low, , high]) => low <= r.workbook[1] && r.workbook[1] <= high;
  rows.sort((a, b) => a.area[1] - b.area[1]);
  return {
    rows,
    summary: {
      counties: rows.length,
      inside_spot: rows.filter((r) => inside(r, r.spot)).length,
      inside_area: rows.filter((r) => inside(r, r.area)).length,
      typical_ratio_area: 10 ** median(rows.map((r) => Math.log10(r.area[1] / r.workbook[1]))),
      middle_grid_area: toTens(median(rows.map((r) => r.area[1]))),
      middle_workbook: toTens(median(rows.map((r) => r.workbook[1])))
    }
  };
}

/** The comparison, from the files. null when either file is missing. */
export async function countyComparison() {
  const [{ values }, counties] = await Promise.all([valueFiles(), maybe("notes/fig/counties.json")]);
  return compareCounties(counties, values);
}

/** The words for the comparison's result, the same on the front page and the workbook page. */
export const comparisonResult = (c) => (c ? `${c.summary.inside_spot} and ${c.summary.inside_area} of ${c.summary.counties} counties` : "Not available");
