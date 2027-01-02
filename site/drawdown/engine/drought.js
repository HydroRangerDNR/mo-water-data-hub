// Step 4 of the DNR county workbook's Start Here sheet: "Compare drawdown with the water above the pump in each well, at
// drought water levels." It feeds rule I: a site test is needed when the high case affects a well.
// No page access and no network. The caller loads data/drought/levels.json (LEVELS_PATH), made by tools/make_drought_levels.mjs.
// Depths are feet DOWN from the ground to the water, so a bigger number is lower water. null means "not available", never zero.
//
// What this file gives (named exports, for engine integration; nothing here is wired into assess.js or index.js):
//
//   pumpComparison({ neighbors, highCaseDrops, existingDrops, site, levels })
//       The whole step. neighbors = wells as in result.neighbors or site.wells ({ id, kind, name, depth_ft, water_ft,
//       casing_ft, unit, lat, lon, dist_mi, bearing }). highCaseDrops = the high-case drop at each well in feet, with any
//       nearby public pumping added, as a Map or a plain object keyed by well id. existingDrops (optional, same shape) =
//       the high-case drop at each well from the nearby public pumping alone, without the new withdrawal. site = the
//       loadSite() object (only its county and point are read, to tell the aquifer north and south of the Missouri River
//       apart). levels = the parsed levels file.
//       Returns { available, note, wells: [{ id, label, drought_level_ft, level_source, pump_depth_ft,
//       pump_depth_estimated: true, water_above_pump_ft, high_case_drop_ft, existing_pumping_drop_ft, affected, status,
//       note }] }.
//       affected = true only when THIS withdrawal's high case reaches the pump: the drop with the new well reaches the
//       water above the pump, there was water above the pump to begin with, and the nearby pumping alone does not reach
//       it. null when the drop or the water above the pump is not available. status says which case it is (STATUS).
//       Rule I asks whether the proposed withdrawal's high case affects a well, so a well that is already at or below its
//       pump at drought levels, or that existing pumping alone would take there, is listed but is not "affected".
//   wellBase(well, { levels, north }), judgeWell(base, { drop, existing })
//       The same comparison in two parts: what does not depend on any drop (kept once per site by method.js, so a new
//       rate or day only re-judges each well), and the judgement for one high-case drop.
//   droughtLevel(well, { levels, north })   one well's drought water level and where it came from
//   pumpDepth(well, rule)                    one well's estimated pump depth (rule = levels.pump_rule)
//   observationLevels(file)                  drought and median levels of one data/normal/ well file (used by the generator)
//   nearestObservation(levels, point, group, north)   the observation well a drought level is borrowed from
//   methodNotes(levels)                      plain sentences for the method notes
//   percentileInc(values, p)                 the percentile rule used here (Excel PERCENTILE.INC, NumPy's default)
//
// The method, in short:
//   Drought level. The nearest observation well in the same aquifer within 30 miles gives two numbers from its monthly
//   average depth to water over its last 15 years of record: the 90th percentile (only the driest 10 percent of months
//   go that deep) and the median. The neighbor's drought level is its own recorded water level plus that difference.
//   The 90th percentile of depth to water is the 10th percentile of water level, the line below which USGS calls a
//   level "much below normal" (USGS National Ground-Water Monitoring Network, Statistics Methods,
//   https://www.usgs.gov/apps/ngwmn/provider/statistics-methods/).
//   Pump depth. No public record gives the pump depth of a private well, so it is estimated and always labeled so.
//   Missouri's public drinking water well records (MoDNR GIS, water/PubDrinkingWaterWells_SWA, fields TOTDEPTH,
//   STATICLEVE, PUMPDEPTH) do give one. In those wells the pump sits a fairly steady share of the way from the recorded
//   water level down to the bottom of the well, and that share shrinks as the water column grows. The generator measures
//   the median share for five sizes of water column and writes it to levels.pump_rule; this file applies it to every
//   neighboring well. That is an assumption: private wells may have their pumps set differently, and no public record says.
//   Casing is not used in the estimate. In the same records a rule built on casing (pump a share of the way from the
//   casing bottom to the well bottom) missed the water above the pump by more; levels.pump_rule.checked has the numbers.
//   Published precedent for estimating a pump intake that well records do not hold: Pauloo and others (2020),
//   Environmental Research Letters 15, 044010 (https://doi.org/10.1088/1748-9326/ab6f10).
import { aquiferKey, isNorth } from "./normal.js";
import { groupOf, withCommas } from "./names.js";
import { milesBetween } from "./site.js";

export const LEVELS_PATH = "data/drought/levels.json";
export const DROUGHT_PERCENTILE = 90;   // depth to water reached in only the driest 10 percent of months
export const LEVEL_YEARS = 15;          // the most recent 15 years of each record: several dry spells, and less of any long-term trend
export const LEAST_MONTHS = 60;         // an observation well needs 5 years of monthly levels in that span to be used
export const OBS_NEAR_MI = 30;          // farthest observation well a drought level is borrowed from (the same 30 miles normal.js uses)

// The same kind names the site screen's well symbols use (js/lib/symbols.js), so one well has one name on a screen.
const KIND_WORDS = { domestic: "Home well", high_yield: "High-yield well", multi_family: "Shared home well", public_supply: "Public well", observation: "Observation well", other: "Well" };
const NOT = "not available";
const tenth = (x) => Math.round(x * 10) / 10;
const hundredth = (x) => Math.round(x * 100) / 100;
const isNumber = (x) => typeof x === "number" && Number.isFinite(x);
// One number format for every note: Number.prototype.toLocaleString builds a new formatter on each call, which is slow
// when a few hundred wells are written on every slider step.
const NUMBER = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const feet = (x) => `${NUMBER.format(tenth(x))} ft`;
const count = (n) => NUMBER.format(n);

/**
 * What a compared well's row says (the `status` field):
 *   reaches_pump                  this withdrawal's high case reaches the estimated pump (affected: true, rule I)
 *   clear                         it does not (affected: false)
 *   short_before_pumping          at drought levels the water is already at or below the estimated pump, before any
 *                                 pumping (affected: false; listed, not a rule I reason)
 *   short_from_existing_pumping   the nearby public pumping alone already reaches the estimated pump, before this
 *                                 withdrawal (affected: false; listed, not a rule I reason)
 *   null                          not compared: a number is not available
 */
export const STATUS = { reaches: "reaches_pump", clear: "clear", shortBefore: "short_before_pumping", shortExisting: "short_from_existing_pumping" };

/** Percentile of a list of numbers, p from 0 to 100, by straight-line steps between ranks: Excel's PERCENTILE.INC and NumPy's default. */
export function percentileInc(values, p) {
  const sorted = values.filter(isNumber).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const place = (p / 100) * (sorted.length - 1), low = Math.floor(place), part = place - low;
  return part && low + 1 < sorted.length ? sorted[low] + part * (sorted[low + 1] - sorted[low]) : sorted[low];
}

/** A month as "YYYY-MM", counting on from a "YYYY-MM" start. */
function monthName(from, step) {
  const [year, month] = from.split("-").map(Number), n = year * 12 + month - 1 + step;
  return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`;
}

/**
 * Drought and median depth to water for one observation well, from its data/normal/ file.
 * Uses the monthly average levels (tenths of a foot in the file) of the last LEVEL_YEARS years of record, counted back from
 * the newest month with a reading. Returns { drought_ft, median_ft, shift_ft, months, from, to, percentile },
 * or { why } when the span holds fewer than LEAST_MONTHS months.
 */
export function observationLevels(file, { percentile = DROUGHT_PERCENTILE, years = LEVEL_YEARS, least_months = LEAST_MONTHS } = {}) {
  const mean = file?.months?.mean ?? [], last = mean.reduce((at, v, i) => (v === null ? at : i), -1);
  if (last < 0) return { why: "no monthly levels" };
  const span = [];
  for (let i = Math.max(0, last - years * 12 + 1); i <= last; i++) if (mean[i] !== null) span.push({ i, ft: mean[i] / 10 });
  if (span.length < least_months) return { why: `fewer than ${least_months} months with a level in the last ${years} years of record (${span.length})` };
  const depths = span.map((m) => m.ft), drought_ft = percentileInc(depths, percentile), median_ft = percentileInc(depths, 50);
  return { drought_ft: tenth(drought_ft), median_ft: tenth(median_ft), shift_ft: tenth(drought_ft - median_ft), months: span.length,
    from: monthName(file.months.from, span[0].i), to: monthName(file.months.from, span[span.length - 1].i), percentile };
}

/** The nearest observation well in levels.wells in the same aquifer, within near_mi: { ...well, dist_mi }, or null. */
export function nearestObservation(levels, point, group, north, near_mi = levels?.drought?.near_mi ?? OBS_NEAR_MI) {
  const key = aquiferKey(group, north);
  let best = null;
  for (const w of levels?.wells ?? []) {
    if (aquiferKey(w.group, w.north) !== key) continue;
    const dist_mi = milesBetween(point, w);
    if (dist_mi <= near_mi && (!best || dist_mi < best.dist_mi)) best = { ...w, dist_mi };
  }
  return best;
}

/** The aquifer group of a neighbor: its own group if it has one, else the group of its rock unit. */
const groupOfWell = (well) => well.group ?? (well.unit ? groupOf(well.unit) : null);

/**
 * One well's drought water level: { drought_level_ft, level_source, note }.
 * north: true where the deep rock is the Cambrian-Ordovician aquifer (normal.js isNorth). drought_level_ft is null when
 * the well has no recorded water level, its aquifer is not known, or no observation well in the same aquifer is near.
 */
export function droughtLevel(well, { levels, north }) {
  const none = (why) => ({ drought_level_ft: null, level_source: null, note: `Drought water level ${NOT}: ${why}.` });
  if (!levels?.wells) return none("the drought levels file is not loaded");
  if (!isNumber(well.water_ft)) return none("no water level is on record for this well");
  const group = groupOfWell(well);
  if (!group) return none("the well's aquifer is not known");
  if (!isNumber(well.lat) || !isNumber(well.lon)) return none("the well has no location");
  const near_mi = levels.drought?.near_mi ?? OBS_NEAR_MI, obs = nearestObservation(levels, well, group, north, near_mi);
  if (!obs) return none(`no observation well in the same aquifer within ${near_mi} miles`);
  const link = levels.drought?.link ? levels.drought.link.replace("{id}", obs.id) : null, dist_mi = hundredth(obs.dist_mi);
  return {
    drought_level_ft: tenth(well.water_ft + obs.shift_ft),
    level_source: { id: obs.id, name: obs.name, dist_mi, percentile: obs.percentile, from: obs.from, to: obs.to, months: obs.months,
      drought_ft: obs.drought_ft, median_ft: obs.median_ft, shift_ft: obs.shift_ft, link,
      text: `${obs.name} observation well, ${dist_mi} mi away: ${obs.percentile}th percentile depth to water ${feet(obs.drought_ft)} against a median of ${feet(obs.median_ft)}, from ${obs.months} monthly averages, ${obs.from} to ${obs.to}.` },
    note: `Drought water level: the recorded ${feet(well.water_ft)} plus ${feet(obs.shift_ft)}, how far the ${obs.name} observation well falls from its median to its ${obs.percentile}th percentile.`
  };
}

/** The rule's row for a water column of col_ft feet, or null. Rows are { from_ft, to_ft (null = no top), share }. */
const binFor = (rule, col_ft) => rule.bins.find((b) => col_ft >= b.from_ft && (b.to_ft === null || col_ft < b.to_ft)) ?? null;

/**
 * One well's pump depth, always an estimate: { pump_depth_ft, pump_depth_estimated: true, note }.
 * pump depth = recorded water level + share x (well depth - recorded water level), with the share for that size of
 * water column from Missouri's public drinking water well records (rule = levels.pump_rule). Rounded to the foot.
 */
export function pumpDepth(well, rule) {
  const none = (why) => ({ pump_depth_ft: null, pump_depth_estimated: true, note: `Pump depth ${NOT}: ${why}.` });
  if (!rule?.bins?.length) return none("the pump-depth rule is not loaded");
  if (!isNumber(well.depth_ft)) return none("the well depth is not on record");
  if (!isNumber(well.water_ft)) return none("no water level is on record, and the estimate starts from it");
  const col_ft = well.depth_ft - well.water_ft;
  if (!(col_ft > 0)) return none("the recorded water level is at or below the bottom of the well");
  const bin = binFor(rule, col_ft);
  if (!bin) return none("the water column is outside the rule's rows");
  const pump_depth_ft = Math.round(well.water_ft + bin.share * col_ft), top = bin.to_ft === null ? `over ${bin.from_ft}` : `${bin.from_ft} to ${bin.to_ft}`;
  return { pump_depth_ft, pump_depth_estimated: true,
    note: `Pump depth is estimated, not recorded: ${Math.round(bin.share * 100)} percent of the way from the recorded water level (${feet(well.water_ft)}) to the bottom of the well (${feet(well.depth_ft)}), the median share in ${count(bin.wells)} Missouri public drinking water wells with ${top} ft of water standing in them.` };
}

/** The high-case drop at one well from a Map or a plain object keyed by id, or null. */
function dropOf(highCaseDrops, id) {
  const drop = highCaseDrops instanceof Map ? highCaseDrops.get(id) : highCaseDrops?.[id];
  return isNumber(drop) ? drop : null;
}

/** A short public label: the name a public supply or observation well carries, else its kind, distance and direction. */
function labelOf(well) {
  if (well.name) return String(well.name).replace(/\s*\u2014\s*/g, ", ");      // some public source names hold an em dash; shown as a comma and a space
  const kind = KIND_WORDS[well.kind] ?? "Well";
  if (!isNumber(well.dist_mi)) return `${kind} ${well.id}`;
  return `${kind}, ${well.dist_mi < 0.1 ? "under 0.1" : tenth(well.dist_mi)} mi${well.bearing ? ` ${well.bearing}` : ""}`;
}

/**
 * The part of one neighbor's row that does not depend on any drop: its label, drought level, estimated pump depth and
 * the water above the pump. north: as droughtLevel. Kept once per site by method.js.
 */
export function wellBase(well, { levels, north }) {
  const level = droughtLevel(well, { levels, north }), pump = pumpDepth(well, levels?.pump_rule);
  const water = level.drought_level_ft !== null && pump.pump_depth_ft !== null ? pump.pump_depth_ft - level.drought_level_ft : null;
  const dry = level.drought_level_ft !== null && isNumber(well.depth_ft) && level.drought_level_ft >= well.depth_ft;
  return { id: well.id, label: labelOf(well), drought_level_ft: level.drought_level_ft, level_source: level.level_source, pump_depth_ft: pump.pump_depth_ft,
    water_above_pump_ft: water === null ? null : tenth(water), below_well_bottom: dry, note: `${level.note} ${pump.note}` };
}

/**
 * One neighbor's row for one high-case drop. base: wellBase(). drop: the high-case drop at the well with any nearby
 * public pumping added, feet, or null. existing: the high-case drop from the nearby public pumping alone, feet, or null
 * when no nearby pumping is added. See STATUS for what each row can say.
 */
export function judgeWell(base, { drop = null, existing = null } = {}) {
  const water = base.water_above_pump_ft, alone = isNumber(existing) ? existing : 0, more = [];
  let affected = null, status = null;
  // A row with no water above the pump is not compared; its own notes already say which number is missing.
  if (water !== null && drop === null) more.push(`High-case drop ${NOT}: this well has no drop worked out.`);
  else if (water !== null) {
    if (water <= 0) {
      status = STATUS.shortBefore; affected = false;
      more.push(`At drought water levels the water would already be at or below the estimated pump, before any new pumping${base.below_well_bottom ? " (the drought level is below the bottom of the well)" : ""}. Listed, not counted for the site test.`);
    } else if (alone >= water) {
      status = STATUS.shortExisting; affected = false;
      more.push(`The nearby public pumping alone (${feet(alone)} in the high case) already reaches the estimated pump at drought levels (${feet(water)} of water above it), before this withdrawal. Listed, not counted for the site test.`);
    } else if (drop >= water) {
      status = STATUS.reaches; affected = true;
      more.push(`The high-case drop (${feet(drop)}) is at least the water above the estimated pump at drought levels (${feet(water)}).${alone > 0 ? ` The nearby public pumping alone gives ${feet(alone)}, which does not reach it.` : ""}`);
    } else { status = STATUS.clear; affected = false; }
  }
  return { id: base.id, label: base.label, drought_level_ft: base.drought_level_ft, level_source: base.level_source, pump_depth_ft: base.pump_depth_ft, pump_depth_estimated: true,
    water_above_pump_ft: water, high_case_drop_ft: drop === null ? null : hundredth(drop), existing_pumping_drop_ft: isNumber(existing) ? hundredth(existing) : null,
    affected, status, note: more.length ? `${base.note} ${more.join(" ")}` : base.note };
}

/** Why the wells that were not compared were not, counted: "3 have no water level on record; 1 has no high-case drop". */
function missingWords(wells) {
  const counts = new Map(), add = (why) => counts.set(why, (counts.get(why) ?? 0) + 1);
  for (const w of wells.filter((x) => x.affected === null)) {
    if (w.drought_level_ft === null) add(w.note.includes("no water level") ? "no water level on record" : w.note.includes("aquifer is not known") ? "no known aquifer"
      : w.note.includes("no observation well") ? "no observation well in the same aquifer close enough" : "no drought level");
    else if (w.pump_depth_ft === null) add(w.note.includes("well depth is not on record") ? "no well depth on record" : "no pump-depth estimate");
    else add("no high-case drop");
  }
  return [...counts].map(([why, n]) => `${n} with ${why}`).join("; ");
}

/** Whether the deep rock at a well is the Cambrian-Ordovician aquifer, from the site when there is one. */
const northOf = (site, well) => isNorth(site?.point ? site : { county: null, point: { lat: well.lat, lon: well.lon } });

/** The drop-free part of every neighbor's row (wellBase), in the order given. */
export function wellBases({ neighbors = [], site = null, levels = null } = {}) {
  return neighbors.map((well) => wellBase(well, { levels, north: northOf(site, well) }));
}

/**
 * The sentence for a set of judged rows: how many were compared, how many this withdrawal's high case reaches, and the
 * wells listed apart (already at or below the pump, or taken there by the nearby pumping alone).
 */
export function comparisonWords(wells) {
  const compared = wells.filter((w) => w.affected !== null), by = (status) => compared.filter((w) => w.status === status).length;
  const hit = by(STATUS.reaches), before = by(STATUS.shortBefore), existing = by(STATUS.shortExisting), apart = [];
  if (before) apart.push(`${count(before)} ${before === 1 ? "is" : "are"} already at or below the estimated pump at drought levels before any new pumping`);
  if (existing) apart.push(`in ${count(existing)} the nearby public pumping alone already reaches it`);
  return (hit ? `In ${count(hit)} this withdrawal's high case reaches the estimated pump${hit === 1 ? "" : "s"}.` : "In none does this withdrawal's high case reach the estimated pump.")
    + (apart.length ? ` Listed apart, not counted for the site test: ${apart.join("; ")}.` : "");
}

/**
 * Drawdown against the water above the pump in each neighboring well, at drought water levels.
 * See the top of this file for the arguments. Wells keep the order they came in.
 */
export function pumpComparison({ neighbors = [], highCaseDrops = null, existingDrops = null, site = null, levels = null } = {}) {
  const bases = wellBases({ neighbors, site, levels });
  const wells = bases.map((base) => judgeWell(base, { drop: dropOf(highCaseDrops, base.id), existing: existingDrops ? dropOf(existingDrops, base.id) : null }));
  const compared = wells.filter((w) => w.affected !== null);
  if (!levels?.wells) return { available: false, note: `Drought comparison ${NOT}: the drought levels file is not loaded.`, wells };
  if (!wells.length) return { available: false, note: `Drought comparison ${NOT}: there are no neighboring wells on record to compare.`, wells };
  if (!compared.length) return { available: false, note: `Drought comparison ${NOT} for any of the ${wells.length} neighboring wells: ${missingWords(wells)}.`, wells };
  const rest = wells.length - compared.length;
  return { available: true, wells,
    note: `${compared.length} of ${wells.length} neighboring wells compared at drought water levels, with estimated pump depths. ${comparisonWords(wells)}`
      + (rest ? ` Not compared: ${missingWords(wells)}.` : "") };
}

/** Plain sentences for the method notes, with the numbers of the loaded levels file. */
export function methodNotes(levels) {
  const d = levels?.drought ?? {}, rule = levels?.pump_rule, notes = [
    `Drought water level: each neighboring well's recorded water level, lowered by how far the nearest observation well in the same aquifer (within ${d.near_mi ?? OBS_NEAR_MI} miles) falls from its median to its ${d.percentile ?? DROUGHT_PERCENTILE}th percentile depth to water, over up to its last ${d.years ?? LEVEL_YEARS} years of monthly averages. Only the driest 10 percent of months go that deep. USGS calls a water level below its 10th percentile "much below normal".`,
    "Where no observation well in the same aquifer is that close, or the well has no recorded water level, the drought level is not available. It is never set to zero."
  ];
  if (rule?.bins?.length) {
    const first = rule.bins[0], last = rule.bins[rule.bins.length - 1];
    notes.push(`Pump depth is an estimate, never a record: no public record gives the pump depth of a private well. Missouri's public drinking water well records do, and in ${withCommas(rule.records_used)} of them the pump sits a share of the way from the recorded water level to the bottom of the well, from a median of ${Math.round(first.share * 100)} percent where under ${first.to_ft} ft of water stands in the well to ${Math.round(last.share * 100)} percent where over ${last.from_ft} ft does. The same shares are used for every neighboring well. Half of those public wells have the pump set shallower than this, and private wells may be set differently; no public record shows how.`);
    if (rule.checked) notes.push(`Casing is not used in the estimate: in the same records, a rule built on casing missed the water above the pump by a median of ${rule.checked.casing_rule.median_miss_pct} percent, against ${rule.checked.water_column_rule.median_miss_pct} percent for the rule used.`);
  } else notes.push(`Pump depth ${NOT}: the pump-depth rule is not loaded.`);
  notes.push("A neighboring well counts as affected when this withdrawal's high-case drop, with any nearby public pumping added, is at least the water above its estimated pump at drought water levels, and the nearby pumping alone is not. That is the well condition in rule I (a site test is needed when the high case affects a well). Wells already at or below the estimated pump at drought levels, before any new pumping, and wells the nearby pumping alone takes there are listed apart and do not call for a site test: rule I is about the proposed withdrawal.");
  return notes;
}
