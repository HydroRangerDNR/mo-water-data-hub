// The aquifer values at a place: how easily water moves (T), how much is stored (S), how fast water leaks in, and how good the evidence is.
import { milesBetween } from "./site.js";
import { EVIDENCE, UNITS, GROUPS, LOOSE_GROUPS, withCommas } from "./names.js";
import { rulesMismatch } from "./rules.js";

const AVERAGE_MI = 2;                       // T is averaged over this distance; the USGS model test showed it cuts the miss
export const LENGTH_POWER = 0.6;            // a hole open to part of an aquifer gets (share open)^0.6 of its T, the power fitted in the bedrock map

/** The name of the grid fields for a group at this place. */
const fieldKey = (group, column) => (group === "ALV" && column.some((l) => l.code === "SEL") ? "SEL" : group);

/** The cell at the point, or the nearest cell within 3 miles that has this value. */
export function nearestCell(site, field) {
  const { row, col } = site.grid.cellOf(site.point.lat, site.point.lon);
  let best = null;
  for (let r = row - 4; r <= row + 4; r++) for (let c = col - 4; c <= col + 4; c++) {
    if (site.grid.at(field, r, c) === null) continue;
    const mi = r === row && c === col ? 0 : milesBetween(site.point, site.grid.centerOf(r, c));
    if (!best || mi < best.mi) best = { r, c, mi };
  }
  return best;
}

/** Average of a field over cells within 2 miles, on a log scale (the usual way to average transmissivity). */
function averageAround(site, field, home) {
  let sum = 0, n = 0;
  for (let r = home.r - 3; r <= home.r + 3; r++) for (let c = home.c - 3; c <= home.c + 3; c++) {
    const v = site.grid.at(field, r, c);
    if (!(v > 0) || (milesBetween(site.point, site.grid.centerOf(r, c)) > AVERAGE_MI && (r !== home.r || c !== home.c))) continue;
    sum += Math.log(v); n++;
  }
  return n ? Math.exp(sum / n) : null;
}

/** Puts a low, middle and high in rising order (rounding in the grid files can cross them by a hair). */
const inOrder = (p10, p50, p90) => ({ p10: Math.min(p10, p50), p50, p90: Math.max(p90, p50) });
const fixed = (v) => ({ p10: v, p50: v, p90: v });

/** Share of the aquifer's T that the open hole meets: each unit's T counted by the feet open in it. */
function openShare(site, group, column, open, home) {
  let all = 0, met = 0;
  for (const { code, top_ft, bot_ft } of column) {
    if (!GROUPS[group].units.includes(code)) continue;
    const T = (group === "OZ" ? site.grid.at("T50_" + code, home.r, home.c) : 1) ?? 1, feet = Math.max(0, Math.min(bot_ft, open.to) - Math.max(top_ft, open.from));
    all += T; met += T * feet / (bot_ft - top_ft);
  }
  return all > 0 ? Math.min(1, met / all) : 0;
}

// What a typed value may be. Outside these it is a slip, not rock.
const POSSIBLE = { T: [0.001, 1e6], S: [1e-7, 0.4], leakance: [1e-10, 1] };
// How far a typed (measured) value may still be off, either way, when other values come from the map. T: aquifer tests along the Missouri River scatter
// about 1.3 times around the mapped value, and 80 in 100 fall within 1.8 times; 1.5 is our judgment between them. S and leakage: tests pin them down less well; 2 is our judgment.
const MEASURED_SPREAD = { T: 1.5, S: 2, leakance: 2 };
const WORDS = { T: "how easily water moves (transmissivity)", S: "storage", leakance: "leakage" }, UNIT = { T: " square feet a day", S: "", leakance: " a day" };
const plain = (v) => (v >= 100 ? withCommas(Math.round(v)) : v >= 0.001 ? String(+v.toPrecision(2)) : (+v.toPrecision(2)).toFixed(12).replace(/0+$/, ""));

/** A typed value with its small range, kept inside what is possible. */
const measured = (kind, v) => ({ p10: Math.max(POSSIBLE[kind][0], v / MEASURED_SPREAD[kind]), p50: v, p90: Math.min(POSSIBLE[kind][1], v * MEASURED_SPREAD[kind]) });

/** Sentences for typed values that no rock can have, each with the normal values here. */
function impossible(typed, normal, aquiferName) {
  return Object.keys(POSSIBLE).flatMap((k) => {
    const v = typed[k], [low, high] = POSSIBLE[k], r = normal[k];
    if (v === null || v === undefined || (k === "leakance" && v === 0) || (v >= low && v <= high)) return [];
    const why = k === "S" && v > high ? `Storage of ${plain(v)} is not possible: no rock or sand gives up more than about 0.4 of its own volume as water.` : `${WORDS[k].charAt(0).toUpperCase()}${WORDS[k].slice(1)} cannot be ${plain(v)}${UNIT[k]}: values measured in rock and sand run from ${plain(low)} to ${plain(high)}.`;
    return [`${why} ${r ? `Normal values for ${aquiferName} here run from ${plain(r.p10)} to ${plain(r.p90)}${UNIT[k]}, with ${plain(r.p50)} the best estimate.` : `No ${WORDS[k]} is mapped for ${aquiferName} here.`}`];
  });
}

/** What the reader measured and what still comes from the map. */
function typedNote(given, storageText, leaks) {
  const list = (items) => (items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}` : items[0]), rest = ["T", "S", ...(leaks ? ["leakance"] : [])].filter((k) => !given.includes(k));
  return `You typed ${list(given.map((k) => WORDS[k]))}. This tool cannot check ${given.length > 1 ? "them" : "it"}. ${rest.length ? `${list(rest.map((k) => WORDS[k])).replace(/^./, (c) => c.toUpperCase())} still ${rest.length > 1 ? "come" : "comes"} from the map and ${rest.length > 1 ? "were" : "was"} not measured here.` : "Nothing comes from the map."}`;
}

/**
 * Storage for this many days of pumping. At first rock gives water only by being squeezed; over months it also drains. Sand is held under pressure by clay at first and empties later.
 * Rock: the map has storage for 1 day (S50d_) and for 180 days or more (S50_). Between them it grows on a log scale of time and of storage.
 * Sand (river and lowlands): rows for 1 and 10 days from the fitted rule, then the map's own value from 30 days on.
 */
function storageFor(days, { key, at, range, sandRule }) {
  const long = range("S", at), grown = (a, b, share) => Object.fromEntries(["p10", "p50", "p90"].map((p) => [p, Math.exp(Math.log(a[p]) + Math.min(1, Math.max(0, share)) * (Math.log(b[p]) - Math.log(a[p])))]));
  const rows = (sandRule?.storage_by_pumping_time?.[key] ?? []).filter((r) => r.days < 30).map((r) => ({ days: r.days, p10: Math.min(r.low, long.p10), p50: Math.min(r.middle, long.p50), p90: Math.min(r.high, long.p90) }));
  if (rows.length) {
    if (days >= 30) return long;
    const steps = [...rows, { days: 30, ...long }], k = Math.max(1, steps.findIndex((r) => r.days >= days)), a = steps[k - 1], b = steps[k]; return grown(a, b, Math.log(days / a.days) / Math.log(b.days / a.days));
  }
  if (at("S50d_" + key) === null || days >= 180) return long;
  return grown(inOrder(at("S10d_" + key), at("S50d_" + key), at("S90d_" + key)), long, Math.log(days) / Math.log(180));
}

/** The second T where two sources disagree: the USGS model's rock (already averaged within 2 miles), with the same width of range as the first. null where they agree. */
function secondT(site, key, home, first) {
  if (site.grid.at("two_" + key, home.r, home.c) !== 1) return null;
  const T = site.grid.at("U50_" + key, home.r, home.c); return T > 0 ? { p10: T * first.p10 / first.p50, p50: T, p90: T * first.p90 / first.p50, source: site.grid.at("Usrc_" + key, home.r, home.c) } : null;
}

/**
 * All values for the pumped aquifer. area = for drops at a distance; spot = for the open part of this hole.
 * overrides: values typed by the reader replace the map. Each keeps a small range for a measured value, unless every value is typed.
 */
export function valuesFor(site, group, column, open, { T, S, leakance }, days = 180) {
  const key = fieldKey(group, column), home = nearestCell(site, "T50_" + key) ;
  if (!home) return null;
  const at = (field) => site.grid.at(field, home.r, home.c), wide = site.grid.has("A50_" + key) ? "A" : "T", range = (letter, read) => inOrder(...["10", "50", "90"].map((p) => read(`${letter}${p}_${key}`)));
  const share = openShare(site, group, column, open, home), opened = Math.max(share, 0.02) ** LENGTH_POWER, times = (r) => ({ p10: r.p10 * opened, p50: r.p50 * opened, p90: r.p90 * opened });
  const capCode = group === "OZ" ? "OCU" : group === "STF" ? "SCU" : null, capped = capCode !== null && column.some((l) => l.code === capCode);
  const map = { T: range(wide, (f) => averageAround(site, f, home)), S: storageFor(days, { key, at, range, sandRule: site.sand_rule }), leakance: capped && at("L50_" + key) !== null ? range("L", at) : null };
  const typed = { T, S, leakance }, given = ["T", "S", "leakance"].filter((k) => typed[k] !== null && typed[k] !== undefined), leaks = map.leakance !== null || leakance > 0;
  const aquiferName = group === "OZ" ? "the Ozark aquifer" : UNITS[column.find((l) => GROUPS[group].units.includes(l.code)).code].say, problems = impossible(typed, map, aquiferName);
  const all = given.includes("T") && given.includes("S") && (given.includes("leakance") || !leaks), use = (k) => (all ? fixed(typed[k]) : measured(k, typed[k]));
  const area = given.includes("T") && !problems.length ? use("T") : map.T, spot = given.includes("T") && !problems.length ? times(use("T")) : times(range("T", at)), storage = given.includes("S") && !problems.length ? use("S") : map.S;
  const leak = leakance === 0 ? null : given.includes("leakance") && !problems.length ? use("leakance") : map.leakance;
  const spreads = given.map((k) => (k === "leakance" && leakance === 0 ? "leakage is off" : `${WORDS[k]}, ${MEASURED_SPREAD[k]} times either way`)), range_note = all ? "No range: every value is yours."
    : given.length ? `Your value${given.length > 1 ? "s keep small ranges" : " keeps a small range"} (${spreads.join("; ")}), because a test reads one spot and is never exact. The rest of the range comes from the map.` : null;
  const loose = LOOSE_GROUPS.includes(group), n = at("n_" + key) ?? 0, near = at("near_" + key), miles = loose ? 25 : 15, rating = Math.round(at("ev_" + key) ?? 5);
  const list = loose ? site.sources.sand : site.sources.rock, source = list.find((s) => s.id === at("src_" + key)), best = at("best_" + key), far = near !== null && near < 900, words = EVIDENCE[rating];
  // The map counts wells with a yield test. The distance is to the nearest well of any test, a published aquifer test too, so it can be
  // inside the limit where the count is 0 (or a fraction of a mile past it). Then the distance alone is said, not "none within 25 miles".
  const inside = far && Math.round(near) <= miles, away = near < 1 ? "under 1 mile" : `${Math.round(near)} mile${Math.round(near) === 1 ? "" : "s"}`;
  const tests = n > 0 ? `${n} tested well${n === 1 ? "" : "s"} in this aquifer within ${miles} miles; the nearest is ${away} away.`
    : inside ? `The nearest tested well in this aquifer is ${away} away.`
    : `No tested well in this aquifer within ${miles} miles${far ? `; the nearest is ${away} away` : ""}.`, storageText = STORAGE[group] ?? SAND_STORAGE;
  const evidence = given.length ? { rating, rated: false, word: "Your value", label: "Your own value, not checked by this tool", why: typedNote(given, storageText, leaks), typed: given, scale: `The map's own evidence here is ${words.word.toLowerCase()}, ${rating} on the DNR county workbook's scale, where 1 is strongest.` }
    : { rating, rated: true, word: words.word, label: words.label, why: tests, typed: [], scale: `${rating} on the DNR county workbook's scale, where 1 is strongest` };
  evidence.text = given.length ? `Evidence: ${evidence.why.charAt(0).toLowerCase()}${evidence.why.slice(1)}` : `Evidence: ${words.word.toLowerCase()}. ${n > 0 ? `${n} tested well${n === 1 ? "" : "s"} in this aquifer.` : inside ? `The nearest tested well in this aquifer is ${away} away.` : "No tested well in this aquifer nearby."}`;
  evidence.measured = given.includes("T") ? "How easily water moves: your value." : n > 0 ? `How easily water moves: ${n} tested well${n === 1 ? "" : "s"} within ${miles} miles.` : inside ? `How easily water moves: the nearest tested well is ${away} away.` : "How easily water moves: no well was tested nearby.";
  evidence.not_measured = [...(given.includes("S") ? [] : [storageText.replace(/^Storage: /, "Storage was not measured here: ")]), ...(leaks && !given.includes("leakance") ? ["Leakage was not measured here: it comes from regional models."] : [])];
  const sources = [];
  if (source) sources.push({ kind: n > 0 ? "well_tests" : "map", text: `${source.title}: ${source.used}`, n: n || null, near_mi: far ? +near.toFixed(1) : null, far_mi: n > 0 ? miles : null, link: source.link });
  if (!loose) sources.push({ kind: "storage", text: storageText, n: null, near_mi: null, far_mi: null, link: group === "PEN" ? null : "https://doi.org/10.5066/P9H0PQ93" });
  if (leak && !leakance) sources.push({ kind: "leakage", text: group === "STF" ? "Leakage through the St. Francois shale: how easily water passes down through it, divided by its thickness. The low comes from USGS rock cores (WRI 01-4270), the high from the USGS Ozark model, and the best value is ten times the middle core, our allowance for shafts and faults." : "Leakage through the shale above: how easily water passes down through it, divided by its thickness, from the USGS Ozark model in the south and USGS Professional Paper 1305 in the north. The low and high are the best value divided and multiplied by 30 in the southwest, held inside the published range, and by 10 elsewhere, our judgment.", n: null, near_mi: null, far_mi: null, link: "https://doi.org/10.5066/P9H0PQ93" });
  return { key, home, area, spot, S: storage, leakance: leak, capped, open_share: share, best_gpm: best, known_gpm: at("known_" + key), typical_gpm: at("y50_" + key), static_map_ft: key === "SEL" ? at("water_SEL") : at("static_" + key), problems, range_note, every_value_typed: all,
    normal: map, second_T: given.includes("T") ? null : secondT(site, key, home, map.T), drained: at("drained_" + key) === 1, sand_rule: loose && site.sand_rule ? { efficiency: site.sand_rule.settings.efficiency, usable: site.sand_rule.settings.usable_share_of_standing } : null, evidence, sources, basis: given.length ? `Your ${given.map((k) => WORDS[k]).join(" and ")}${all ? "" : "; the rest from the map"}` : `Average of the mapped values within ${AVERAGE_MI} miles` };
}

const SAND_STORAGE = "Storage: published values for sand and gravel. Clay over the sand holds it under pressure for the first days, so storage starts low and reaches its full value by day 30.";
const STORAGE = {
  OZ: "Storage: published tests for the first days, and the USGS Ozark model for months of pumping. It is blended across the edge of the shale, and set higher where the rock has started to drain.",
  MIS: "Storage: published values for shallow limestone, higher where it is at the surface.",
  PEN: "Storage: two tests in Bates County shale (USGS WRI 87-4204), with a low end from the DNR county workbook.",
  STF: "Storage: USGS Ozark model under the St. Francois shale; a USGS mine-area study where it is at the surface."
};

// ---------------------------------------------------------------------------------------------------------------
// The county values: the DNR county workbook, reviewed by Missouri Geological Survey staff (data/values/county_values.json)
// ---------------------------------------------------------------------------------------------------------------
// Two sources of aquifer values stand side by side (ARCHITECTURE 5.4, DEC-85). The statewide map (data/grid, read by
// valuesFor above) is run at the point as the second answer, with its 400-draw range. The county values file gives one row per county and
// aquifer slot with the workbook's own low, central and high values and its evidence rating. The county row drives
// result.mgs_method (worst case, central value and range, rating and site-test check); where a county has no row for the
// aquifer the well uses, the statewide map's values stand in, and the result says so.

/** The county values file, every county in it. It is made by pipeline/drawdown_values and never edited by hand. */
export const VALUES_PATH = "data/values/county_values.json";
/**
 * The same file cut to one county, which is what loadSite opens (the whole file is over a megabyte). Made by
 * tools/make_slim_files.mjs. With no county (outside Missouri) it is a file with no rows.
 */
export const countyFile = (county) => `data/county_values/${bareCounty(county).replace(/[^a-z]+/g, "_") || "none"}.json`;

/**
 * A workbook note in plain case for the screens. The workbook shouts two things: "DISAGREEMENT: the local tests are 0.27
 * times the model median; run both." becomes "Disagreement: the local tests are about 4 times below the USGS model here.",
 * and "NO PUBLISHED VALUE FOUND." becomes "No published value found." Everything else is kept as it is.
 * The DISAGREEMENT sentence comes in every wording the workbook uses: "the local tests are", "local tests are", "the
 * local test is" and "the test is", against "the model median", "the map value" (with its number, "the map value of
 * 960"), "the regional value" or "the Bootheel average".
 * (The same rule tools/make_site_files.py used for the older county file, widened to every wording.)
 */
export function plainNote(text) {
  if (!text) return text ?? null;
  const one = /MoDNR public-well tests: 1 usable|\b1 usable/.test(text);
  const loud = /DISAGREEMENT: (?:the )?(local )?(tests are|test is) ([\d.,]+) times the (model median|map value|regional value|Bootheel average)(?: of ([\d,]+))?; run both\./g;
  const AGAINST = { "model median": "the USGS model here", "map value": "the USGS map value here", "regional value": "the regional value", "Bootheel average": "the Bootheel average" };
  return text.replace(loud, (_, local, verb, number, against, of) => {
    const times = +number.replace(/,/g, ""), what = against === "map value" && of ? `the map value of ${of}` : AGAINST[against];
    const how = times <= 0.1 ? "far below" : times >= 10 ? "far above" : times < 1 ? `about ${Math.round(1 / times)} times below` : `about ${Math.round(times)} times above`;
    const who = verb === "tests are" ? (one ? "the one local test is" : "the local tests are") : `the ${local ?? ""}test is`;
    return `Disagreement: ${who} ${how} ${what}.`;
  }).replace("NO PUBLISHED VALUE FOUND.", "No published value found.");
}

/** A county name as the file and the county map both can match: "St. Louis County" and "St. Louis" agree. */
function bareCounty(name) { return String(name ?? "").replace(/ County$/i, "").trim().toLowerCase(); }

/**
 * One county's values, for loadSite. file: a parsed values file (countyFile, or the whole one), or null when it could not be
 * opened. county: the county the point is in ("Vernon"), or null outside Missouri.
 * Returns { available, from, title, values_version, reviewed, rules, rules_mismatch, rows, note }. Each row keeps every
 * field of the file and adds two the screens already read: evidence ("2 Well tests (3 or more)") and source_ids
 * ("R01, R02"); its basis is in plain case (plainNote).
 */
export function countyValuesFor(file, county) {
  if (!file || !Array.isArray(file.rows)) {
    return { available: false, from: null, title: null, values_version: null, reviewed: null, rules: null, rules_mismatch: [], rows: [],
      note: "The county values file (the DNR county workbook, reviewed by Missouri Geological Survey staff) could not be opened, so the statewide map's values are used for every number." };
  }
  const want = bareCounty(county);
  const rows = want ? file.rows.filter((r) => bareCounty(r.county) === want).map((r) => ({
    ...r, basis: plainNote(r.basis), evidence: r.rating ? `${r.rating} ${r.rating_words ?? ""}`.trim() : null,
    source_ids: (r.sources ?? []).map((s) => s.id).join(", ") || null
  })) : [];
  return { available: true, from: `${file.title} (values ${file.values_version})`, title: file.title, values_version: file.values_version ?? null,
    reviewed: file.reviewed ?? null, rules: file.rules ?? null, rules_mismatch: rulesMismatch(file.rules), rows, note: null };
}

/**
 * The statewide map's values in the county row's shape: low = 10th percentile, central = median, high = 90th percentile.
 * map: { T, S, leakance }, each { p10, p50, p90 } or null (valuesFor(...).normal, the map before any typed value).
 */
export function gridThree(map) {
  const three = (r) => (r ? { low: r.p10, central: r.p50, high: r.p90 } : null);
  return { T: three(map.T), S: three(map.S), leakance: three(map.leakance) };
}

const LEVELS = ["low", "central", "high"];

/**
 * The fixed sets of aquifer values the county runs use (the workbook's Drawdown Calculator, made the engine's way).
 * three: { T, S, leakance } each { low, central, high } (a county row, or gridThree). leaky: true where the main answer
 * uses leakage (shale is mapped above the aquifer); the row's leakance is used only then, as the main answer does.
 * karst: rules.js karstStorageRuns(), or null. modelT: a second T to run with the central S, or null.
 * longSand: true for river and lowlands sand pumped 30 days or more. The workbook's Drawdown Calculator says "For long
 *   pumping in unconfined alluvium, rely on the central and high columns": its low storage (0.001 or so) holds only while
 *   clay keeps the sand under pressure, the first days (by day 30 the main answer's sand storage has its full value). So
 *   the central storage takes the place of the low one in every case.
 * Cases, in this order:
 *   worst     low T, low S, low leakance        the workbook's "worst case (low T)"
 *   central   central T, S and leakance          the workbook's "data distribution (central T)"
 *   high_T    high T, high S, high leakance      the other end of the central value's range
 *   T_low_S_central ... (all nine T and S pairings, low leakance)   the workbook's "highest drawdown, any T and S pairing":
 *             low T is not always the worst case at a distance, so the high case at each well is the largest of these
 *   karst_low, karst_high   central T with the two karst storage values (rule F), when karst applies
 *   model     modelT with the central S and leakance, when a disagreement asks for a second run
 */
export function mgsCases(three, { leaky = false, karst = null, modelT = null, longSand = false } = {}) {
  const L = (level) => (leaky && three.leakance && three.leakance[level] > 0 ? three.leakance[level] : null);
  const S = (level) => (longSand && level === "low" ? Math.max(three.S.low, three.S.central) : three.S[level]);
  const one = (id, T, S, leakance) => ({ id, T, S, leakance });
  const cases = [one("worst", three.T.low, S("low"), L("low")), one("central", three.T.central, S("central"), L("central")), one("high_T", three.T.high, S("high"), L("high"))];
  for (const t of LEVELS) for (const s of LEVELS) cases.push(one(`T_${t}_S_${s}`, three.T[t], S(s), L("low")));
  if (karst) cases.push(one("karst_low", three.T.central, karst.low_S.S, L("central")), one("karst_high", three.T.central, karst.high_S.S, L("central")));
  if (modelT > 0) cases.push(one("model", modelT, three.S.central, L("central")));
  return cases;
}

/** True when a county row has every number the runs need: T and S, each with a low, central and high above zero. */
export function rowUsable(row) {
  const ok = (r) => r && LEVELS.every((k) => Number.isFinite(r[k]) && r[k] > 0);
  return Boolean(row && ok(row.T) && ok(row.S));
}
