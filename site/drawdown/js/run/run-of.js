// One drawdown site result as a "run" for the review packet and the run receipt (ARCHITECTURE.md, section 7.3):
//   { kind: "drawdown", title, made, engine_version, values_version, inputs, results, data_dates, sources, labels }
// and the way back: the Drawdown address that puts a run's inputs on the site screen again.
// Plain functions of the store's state, with no page work, so the same rules run in the browser and in a test.
// Only key results go in, never whole grids or every well, so the receipt link stays short.
// Owner: survey-packet.
import { ENGINE_VERSION } from "../../engine/version.js";
import { countyName } from "../../engine/names.js";
import { disagreementItems } from "../../../packet/recheck.js";
import { lowTName } from "../site/lead.js";

const PRECISION = 6;   // significant figures kept for numbers that are not shown in full (the packet shows 3)

/** A result number kept to PRECISION significant figures, or null when it is not a finite number ("not available"). */
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? +v.toPrecision(PRECISION) : null);
/** An input number exactly as given (a place keeps all its decimals), or null when it is not a finite number. */
const exact = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const text = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
/** "0.25" -> "0_25", so a distance can be part of a result's short name. */
const slug = (mi) => String(mi).replace(".", "_");
/** Miles in words for a label: "a quarter mile", "1 mile", "5 miles". */
const mileWords = (mi) => (mi === 0.25 ? "a quarter mile" : mi === 0.5 ? "half a mile" : mi === 1 ? "1 mile" : `${mi} miles`);

// ---- inputs ------------------------------------------------------------------------------------------------------
// The scenario as the store holds it (js/store.js BLANK), plus the reading distance. Settings left to the tool
// (null: casing, depth to bedrock, rock unit, values typed by hand) are left out, so the packet never lists
// "not available" for something the person did not set.
const ALWAYS = ["lat", "lon", "rate_gpd", "days", "depth_ft", "limit_ft", "radius_mi"];
const IF_SET = ["casing_ft", "bedrock_ft", "T_override", "S_override", "leakance_override"];

/** The inputs of the result on screen: what the person asked for, keyed by the store's own names. */
export function inputsOf(scenario, checkMile) {
  const s = scenario || {}, inputs = {};
  for (const key of ALWAYS) inputs[key] = exact(s[key]);
  inputs.check_mi = exact(checkMile);
  for (const key of IF_SET) if (exact(s[key]) !== null) inputs[key] = exact(s[key]);
  if (text(s.unit)) inputs.unit = text(s.unit);
  inputs.river = s.river === "off" ? "off" : "auto";
  inputs.walls = s.walls === "off" ? "off" : "auto";
  const others = Array.isArray(s.others) ? s.others.filter((o) => o && exact(o.lat) !== null && exact(o.lon) !== null) : [];
  if (others.length) inputs.others = others.map((o) => ({ lat: exact(o.lat), lon: exact(o.lon), rate_gpd: exact(o.rate_gpd), depth_ft: exact(o.depth_ft) }));
  return inputs;
}

// ---- results -----------------------------------------------------------------------------------------------------
/** Feet to three significant figures with commas, for a sentence. A drop too small to measure is never written as 0. */
const feetWords = (v) => (v < 0.01 ? "less than 0.01" : (+v.toPrecision(3)).toLocaleString("en-US"));
/**
 * The county lead in words, or null: the same test as js/site/lead.js leadOf (a county workbook row, no values typed
 * by the reader, and a central value with its range), so the record leads with what the screen leads with.
 */
function leadWords(result) {
  const m = result.mgs_method, c = m?.central, w = m?.worst;
  if (m?.values_used?.source !== "county_workbook" || result.values?.evidence?.typed?.length) return null;
  if (![c?.drop_ft_at_check, c?.range?.low_ft, c?.range?.high_ft, c?.at_mi].every(Number.isFinite)) return null;
  const { low_ft: low, high_ft: high } = c.range, range = high < 0.01 ? "under 0.01" : `of ${feetWords(low)} to ${feetWords(high)}`;
  const worst = Number.isFinite(w?.drop_ft_at_check) ? ` The ${lowTName(m).replace(/^./, (c) => c.toLowerCase())} is ${feetWords(w.drop_ft_at_check)} feet.` : "";
  return `Water drops ${feetWords(c.drop_ft_at_check)} feet ${mileWords(c.at_mi)} away by the DNR county workbook's central value, with a range ${range} feet.${worst}`;
}

/**
 * The key results of an engine result, as { results, labels }: each result has a short name and the words the
 * packet and the comparison show for it (labels["results.<name>"]). The numbers come from result.headline,
 * result.rings (the statewide map's main answer) and result.mgs_method (the DNR county workbook's method,
 * ARCHITECTURE.md section 6).
 */
export function resultsOf(result) {
  const results = {}, labels = {};
  const put = (key, words, value) => { results[key] = value === undefined ? null : value; labels[`results.${key}`] = words; };
  if (!result || !result.ok) {
    put("answer", "Answer, in words", text((result?.problems ?? []).join(" ")) ?? "No answer for these inputs.");
    return { results, labels };
  }
  const h = result.headline ?? {}, well = result.well ?? {}, m = result.mgs_method;
  // Where a DNR county workbook row fits, Drawdown leads with its central value and shows the statewide map as the
  // second answer (DEC-85, js/site/lead.js leadOf); the record keeps the same order and says which answer is which.
  const lead = leadWords(result);
  if (lead) put("lead", "Answer the tool leads with: the DNR county workbook's central value", lead);
  put("answer", lead ? "Statewide map answer, in words (the second answer here)" : "Answer, in words", text(h.answer));
  put("range", lead ? "Statewide map: likely range, in words" : "Likely range, in words", text(h.range));
  put("aquifer", "Aquifer the well draws from", text(well.group_name));
  put("rock", "Rock the well is open to", text(well.unit_name));
  put("method", "Method", result.method ? text(`${result.method.name}: ${result.method.equation}`) : null);
  put("read_mi", "Reading distance (miles)", num(h.at_mi));
  put("statewide_low_ft", "Statewide map: low end of the likely range at the reading distance (feet)", num(h.p10));
  put("statewide_high_ft", "Statewide map: high end of the likely range at the reading distance (feet)", num(h.p90));
  for (const ring of result.rings ?? []) put(`statewide_${slug(ring.mi)}_mi_ft`, `Statewide map: best estimate ${mileWords(ring.mi)} away (feet)`, num(ring.p50));
  if (m) {
    put("values_used", "Values used", text(m.values_used?.label) ?? text(m.values_used?.source));
    put("workbook_row", "County workbook row", text(m.values_used?.row_key));
    put("rating", "Evidence rating (1 is strongest, 5 weakest)", num(m.rating?.value));
    put("rating_words", "Evidence rating, in words", text(m.rating?.words));
    put("worst_T", `${lowTName(m)}: transmissivity (square feet a day)`, num(m.worst?.T));
    put("worst_S", `${lowTName(m)}: storage coefficient`, num(m.worst?.S));
    put("worst_ft", `${lowTName(m)}: drop at the reading distance (feet)`, num(m.worst?.drop_ft_at_check));
    put("central_T", "Central value: transmissivity (square feet a day)", num(m.central?.T));
    put("central_S", "Central value: storage coefficient", num(m.central?.S));
    put("central_ft", "Central value: drop at the reading distance (feet)", num(m.central?.drop_ft_at_check));
    put("central_low_ft", "Central value: low end of its range (feet)", num(m.central?.range?.low_ft));
    put("central_high_ft", "Central value: high end of its range (feet)", num(m.central?.range?.high_ft));
    // A DISAGREEMENT comes from rule G (the county value against the statewide map) or from the DNR county
    // workbook's own flag on the row (its local tests against a model value). The record names which one fired
    // and what the second value is, from the engine's block (packet/recheck.js disagreementItems).
    put("disagreement", "DISAGREEMENT flagged (rule G, or the DNR county workbook's own flag on the row)", Boolean(m.disagreement));
    for (const item of disagreementItems(m.disagreement)) put(item.key, item.label, typeof item.value === "string" ? text(item.value) : item.value);
    if (m.karst) {
      put("karst_low_S_ft", `Karst run, storage ${m.karst.low_S?.S ?? "not available"}: drop at the reading distance (feet)`, num(m.karst.low_S?.drop_ft_at_check));
      put("karst_high_S_ft", `Karst run, storage ${m.karst.high_S?.S ?? "not available"}: drop at the reading distance (feet)`, num(m.karst.high_S?.drop_ft_at_check));
    }
    put("site_test", "Site aquifer test called for (rule I)", Boolean(m.site_test?.needed));
    put("site_test_reasons", "Why a site test is called for", (m.site_test?.reasons ?? []).join("; ") || "none");
    const drought = m.drought?.available ? m.drought.wells ?? [] : null;
    put("drought_wells", "Neighbor wells compared with the water above the pump at drought water levels", drought ? (m.drought.compared ?? drought.filter((w) => w.affected !== null).length) : null);
    put("drought_wells_reached", "Of those, wells where this withdrawal's high case reaches the estimated pump", drought ? drought.filter((w) => w.affected).length : null);
    // Wells already at or below the pump at drought levels, or taken there by nearby public pumping alone, are listed
    // apart by the engine (engine/drought.js STATUS) and are not site-test reasons.
    put("drought_wells_listed_apart", "Of those, wells listed apart: already at the estimated pump at drought levels, or taken there by nearby public pumping alone", drought ? drought.filter((w) => w.status === "short_before_pumping" || w.status === "short_from_existing_pumping").length : null);
    const nearby = m.nearby_pumping?.available ? m.nearby_pumping : null;
    put("nearby_wells", "Nearby public pumping wells added", nearby ? (nearby.wells ?? []).length : null);
    put("nearby_added_ft", "Drop added by nearby public pumping wells at the reading distance (feet)", nearby ? num(nearby.total_added_ft) : null);
  }
  // The engine's sentence starts with the same words as the label; the packet shows them once.
  const hardest = text(String(result.closest?.text ?? "").replace(/^\s*Hardest-hit well on record:\s*/i, ""));
  put("hardest_hit", "Hardest-hit well on record", hardest && hardest.charAt(0).toUpperCase() + hardest.slice(1));
  put("largest_rate_gpd", "Largest amount that keeps each neighbor's drop under the drop limit (gallons a day)", num(result.solve?.max_rate_gpd));
  return { results, labels };
}

// ---- data dates and sources --------------------------------------------------------------------------------------
/** The date of each data file the result read (engine/site.js loadSite keeps them in site.made). */
export function datesOf(site) {
  const made = site?.made ?? {};
  return {
    "data/grid/index.json": text(made.grid) ?? text(site?.data_date),
    "data/wells/index.json": text(made.wells),
    "data/values/county_values.json": text(made.values),
    "data/drought/levels.json": text(made.drought),
  };
}

/** The sources behind the result, by report name, each with its link when it has one. */
export function sourcesOf(result, { methods = null } = {}) {
  const list = [], seen = new Set();
  const add = (name, url = null, note = null) => {
    const n = text(name);
    if (!n || seen.has(`${n}|${url ?? ""}`)) return;
    seen.add(`${n}|${url ?? ""}`);
    list.push({ name: n, ...(text(url) ? { url: text(url) } : {}), ...(text(note) ? { note: text(note) } : {}) });
  };
  const m = result?.ok ? result.mgs_method : null, used = m?.values_used;
  if (used?.source === "county_workbook") {
    add(`${used.label ?? "The DNR county workbook"}, values ${used.values_version ?? "not available"}`, null, used.row_key ? `Row ${used.row_key}` : null);
    for (const s of used.sources ?? []) add(s.name, null, "Cited by the DNR county workbook for this row");
  }
  for (const s of result?.ok ? result.values?.sources ?? [] : []) add(s.text ?? s.title, s.link, "Statewide map");
  for (const w of m?.drought?.available ? m.drought.wells ?? [] : []) {
    const level = w.level_source;
    if (level?.name) add(`${level.name} observation well (${level.id ?? "id not available"}), drought water level`, level.link);
  }
  for (const w of m?.nearby_pumping?.available ? m.nearby_pumping.wells ?? [] : []) add(w.source, w.link, "Public pumping rates");
  if (methods) add("Methods and math for Drawdown (docs/METHODS_DRAWDOWN.md)", methods);
  return list;
}

/** "38.0191, -94.2937, Vernon County": the place in words for the packet's title. */
export function titleOf(result, scenario) {
  const lat = exact(scenario?.lat), lon = exact(scenario?.lon), county = text(result?.place?.county);
  const where = lat !== null && lon !== null ? `${lat}, ${lon}` : "Place not available";
  return county ? `${where}, ${countyName(county)}` : where;
}

/** An ISO date and time to the second: "2026-12-31T05:40:12Z". */
export const isoSeconds = (date = new Date()) => date.toISOString().replace(/\.\d+Z$/, "Z");

/**
 * The run for the result on screen, from the store's state ({ scenario, result, site, checkMile }), or null
 * while there is no result. methods: the full address of the printable methods page, listed as a source.
 */
export function drawdownRun(state, { made = new Date(), methods = null } = {}) {
  const { scenario, result, site, checkMile } = state || {};
  if (!result || !scenario || scenario.lat === null || scenario.lat === undefined) return null;
  const { results, labels } = resultsOf(result);
  return {
    kind: "drawdown",
    title: titleOf(result, scenario),
    made: isoSeconds(made),
    engine_version: ENGINE_VERSION,
    values_version: result.meta?.values_version ?? result.mgs_method?.values_used?.values_version ?? null,
    inputs: inputsOf(scenario, checkMile),
    results,
    data_dates: datesOf(site),
    sources: sourcesOf(result, { methods }),
    labels,
  };
}

// ---- the way back: a run's inputs as a Drawdown address ---------------------------------------------------------------
// The tool's own short address names (js/store.js NUMBERS and readAddress; ARCHITECTURE.md section 7.2). The store
// reads them with its usual rules, so a value from a receipt is checked the same way as a typed one.
const SHORT = { rate_gpd: "rate", days: "days", depth_ft: "depth", casing_ft: "casing", bedrock_ft: "bedrock", limit_ft: "limit", radius_mi: "radius", T_override: "t", S_override: "s", leakance_override: "leak" };
// A rock unit code as the rock grid writes it ("OZL", "MIS"). Anything else in a receipt is left out.
const UNIT_CODE = /^[A-Z][A-Z0-9_]{0,11}$/;

/** What is missing from a run's inputs for it to open on the site screen, in plain words, or "". */
export function inputsProblem(inputs) {
  if (!inputs || typeof inputs !== "object") return "This run receipt has no inputs in it.";
  if (exact(inputs.lat) === null || exact(inputs.lon) === null) return "This run receipt has no place (latitude and longitude) in it, so it cannot open on the site screen.";
  return "";
}

/**
 * The site screen's address (the part after "#") for a run's inputs, with extra names kept after them (run=,
 * recheck=). Numbers that are not finite and unit codes that are not plain are left out, so the tool's own
 * defaults stand in for them.
 */
export function siteAddress(inputs, extra = {}) {
  const q = new URLSearchParams();
  q.set("lat", exact(inputs.lat)); q.set("lon", exact(inputs.lon));
  for (const [key, short] of Object.entries(SHORT)) if (exact(inputs[key]) !== null) q.set(short, exact(inputs[key]));
  if (typeof inputs.unit === "string" && UNIT_CODE.test(inputs.unit)) q.set("unit", inputs.unit);
  if (inputs.river === "off") q.set("river", "off");
  if (inputs.walls === "off") q.set("walls", "off");
  const others = Array.isArray(inputs.others) ? inputs.others.filter((o) => o && [o.lat, o.lon, o.rate_gpd].every((v) => exact(v) !== null)) : [];
  if (others.length) q.set("more", others.map((o) => [exact(o.lat), exact(o.lon), exact(o.rate_gpd), exact(o.depth_ft) ?? ""].join(",")).join(";"));
  if (exact(inputs.check_mi) !== null) q.set("mi", exact(inputs.check_mi));
  for (const [name, value] of Object.entries(extra)) if (value !== null && value !== undefined) q.set(name, value);
  return `#/site?${q.toString().replace(/%2C/g, ",").replace(/%3B/g, ";")}`;
}
