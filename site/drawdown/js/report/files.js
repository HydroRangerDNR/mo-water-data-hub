// The three downloads: every neighbor as a table (CSV), the method results as a table (CSV), and the whole answer (JSON).
// Each carries the county method's numbers (result.mgs_method), the engine and values versions, and the draft sentence.
// Text from other parts of the app goes through the public wording (public.js) on its way out, as the sheets do.
import { DRAWDOWN_DRAFT } from "../lib/draft.js";
import { PUBLISHER, publicWords } from "./public.js";
import { droughtById, methodCsvRows, methodJson } from "./results.js";
import { recordShown, placeShown } from "../lib/symbols.js";
/** Hands the reader a file. */
function give(name, type, body) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([body], { type })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
const stem = (r) => `drawdown-${(r.place.county ?? "site").toLowerCase().replace(/[^a-z]+/g, "-")}-${r.scenario.lat.toFixed(4)}N-${Math.abs(r.scenario.lon).toFixed(4)}W`;
/** One cell of a CSV file. Missing values are written "not available", never left as zero. */
const cell = (v) => { const s = v === null || v === undefined ? "not available" : publicWords(String(v)); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const yesNo = (v) => (v === true ? "yes" : v === false ? "no" : null);
// The wells table. The last columns are the drought comparison of the county method, for the neighbors in the same aquifer.
const COLUMNS = [["record", (q) => recordShown(q) ?? "not published"], ["name", (q) => q.name], ["kind", (q) => q.kind], ["latitude", (q) => placeShown(q, q.lat)], ["longitude", (q) => placeShown(q, q.lon)], ["miles", (q) => q.dist_mi], ["direction", (q) => q.bearing], ["depth_ft", (q) => q.depth_ft], ["water_level_ft_down", (q) => q.water_ft], ["water_in_well_ft", (q) => q.room_ft], ["rock_unit", (q) => q.unit], ["same_aquifer", (q) => (q.same_aquifer ? "yes" : "no")],
  ["drop_low_ft", (q) => q.drop?.p10], ["drop_best_ft", (q) => q.drop?.p50], ["drop_high_ft", (q) => q.drop?.p90], ["share_of_its_water_pct", (q) => q.share_pct], ["why_no_drop", (q) => q.why_not], ["year", (q) => q.year], ["source", (q) => q.source],
  ["drought_level_ft_down", (q, d) => d?.drought_level_ft], ["drought_level_from", (q, d) => d?.level_source?.text], ["pump_depth_ft_estimated", (q, d) => d?.pump_depth_ft], ["water_above_pump_ft", (q, d) => d?.water_above_pump_ft],
  ["high_case_drop_ft", (q, d) => d?.high_case_drop_ft], ["high_case_reaches_pump", (q, d) => yesNo(d?.affected)],
  ["drought_status", (q, d) => d?.status], ["existing_pumping_drop_ft", (q, d) => d?.existing_pumping_drop_ft], ["drought_note", (q, d) => d?.note]];
/** The wells table as text. */
export function csvText(r) {
  const drought = droughtById(r);
  // The table ends with the draft sentence, word for word, as every download does.
  return [COLUMNS.map((c) => c[0]).join(","), ...r.neighbors.map((q) => COLUMNS.map(([name, get]) => (name === "why_no_drop" && q.drop ? "" : cell(get(q, drought.get(q.id))))).join(",")), cell(DRAWDOWN_DRAFT)].join("\r\n");
}
/** The method results table as text: part, item, value, unit, note. */
export const methodCsvText = (r) => [["part", "item", "value", "unit", "note"].join(","), ...methodCsvRows(r, { draft: DRAWDOWN_DRAFT, publisher: PUBLISHER }).map((row) => row.map((v, i) => (i >= 3 && (v === "" || v === null) ? "" : cell(v))).join(","))].join("\r\n");
export const downloadCsv = (r) => give(`${stem(r)}-wells.csv`, "text/csv;charset=utf-8", "\ufeff" + csvText(r));
export const downloadMethodCsv = (r) => give(`${stem(r)}-method.csv`, "text/csv;charset=utf-8", "\ufeff" + methodCsvText(r));
/**
 * Every piece of text in the answer in public wording, and the record numbers of private wells left out: any object whose
 * id is one of those wells gets "not published" for its id and its place rounded to 3 decimals (lib/symbols.js), and so
 * does that id wherever it stands alone.
 */
const publicCopy = (value, hidden) => {
  if (typeof value?.toJSON === "function") return publicCopy(value.toJSON(), hidden);
  if (typeof value === "string") return hidden.has(value) ? "not published" : publicWords(value);
  if (Array.isArray(value) || ArrayBuffer.isView(value)) return Array.from(value, (v) => publicCopy(v, hidden));
  if (!value || typeof value !== "object") return value;
  const own = typeof value.id === "string" && hidden.has(value.id), out = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, publicCopy(v, hidden)]));
  if (own) { out.id = "not published"; for (const k of ["lat", "lon"]) if (typeof value[k] === "number") out[k] = Math.round(value[k] * 1000) / 1000; }
  return out;
};
/** The record numbers of the private wells in an answer. */
const privateIds = (r) => new Set((r.neighbors ?? []).filter((q) => !recordShown(q)).map((q) => q.id));
/** The whole answer as text, headed by who made it, the draft sentence (word for word as every report sheet carries it), the versions and the method results. */
export const jsonText = (r) => JSON.stringify(publicCopy({ made_by: `${PUBLISHER}. Screening estimate.`, draft: DRAWDOWN_DRAFT, run: new Date().toISOString(), ...methodJson(r), ...r }, privateIds(r)), null, 1);
export const downloadJson = (r) => give(`${stem(r)}.json`, "application/json", jsonText(r));
