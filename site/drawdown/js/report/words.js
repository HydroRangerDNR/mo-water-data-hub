// Writes the report's sentences from the result, so every heading states what was found. It describes and never recommends.
import { feet, range, whole, miles, rounded, plural, value, directionWord, longDate, countyLabel } from "../lib/format.js";
import { wellKind } from "../lib/symbols.js";
import { dropAtMile } from "./figures.js";
import { publicWords, WORKBOOK, WORKBOOK_UP } from "./public.js";
import { riverName } from "../../engine/names.js";
import { leadOf, workbookWords } from "../site/lead.js";
import { hardestFirst } from "../site/findings.js";

const COUNT = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"], count = (v) => COUNT[v] ?? whole(v);
/** The aquifer's name as it reads inside a sentence. */
export const aquiferName = (name) => { const t = name.replace(/ \(.*\)/, ""); return /^(River|Glacial|Buried|Shallow|Drift)/.test(t) ? t[0].toLowerCase() + t.slice(1) : t; };
const mileWord = (m) => (m === 0.25 ? "a quarter mile" : m === 0.5 ? "half a mile" : m === 1 ? "1 mile" : `${+m.toFixed(2)} miles`);
/** What the water moves through here: sand, drift or rock. */
export const stuff = (r) => (["ALV", "SEL", "BVD", "WLX", "MCN"].includes(r.well?.unit) ? "sand" : r.well?.unit === "DRF" ? "drift" : "rock");
const foot = (v) => (v < 0.01 ? "less than 0.01 foot" : `${feet(v)} ${feet(v) === "1.0" ? "foot" : "feet"}`), upper = (s) => s[0].toUpperCase() + s.slice(1);
export { mileWord, foot };

/** The distance worth reading: the one asked for, or the nearest ring where the drop is big enough to see. */
export function readAt(r, asked = 5) { if (dropAtMile(r, asked) >= 0.05) return asked; return [2, 1, 0.5, 0.25].find((m) => dropAtMile(r, m) >= 0.05) ?? 0.25; }

/** Low, best and high at the reading distance. */
export const ringAt = (r, mi) => r.rings.find((q) => q.mi === mi) ?? { mi, p10: dropAtMile(r, mi, "p10"), p50: dropAtMile(r, mi), p90: dropAtMile(r, mi, "p90") };
/** The neighbor with the largest drop, from the engine or worked out here. */
export function closestOf(r) { if (r.closest !== undefined) return r.closest; return r.neighbors.filter((q) => q.drop).sort((a, b) => b.drop.p50 - a.drop.p50)[0] ?? null; }
/** The deepest level after shutoff, only when it is more than 5 percent below the level on the day pumping stops. */
export function peakOf(r, mi) {
  if (r.peak !== undefined) return r.peak?.after_shutoff && r.peak.at_mi === mi ? r.peak : null;
  const i = r.time?.series.findIndex((q) => q.mi === mi) ?? -1; if (i < 0) return null; const end = r.time.series[i].p50.at(-1), back = r.time.recovery.series[i].p50, most = Math.max(...back);
  return most > end * 1.05 && most >= 0.01 ? { day: r.scenario.days + r.time.recovery.days[back.indexOf(most)], p50: most, at_mi: mi } : null;
}
/** Evidence in words. */
export const GRADES = [null, "Strong", "Good", "Fair", "Thin", "Weak"];
/**
 * The evidence rating the report gives, 1 to 5, with its words and where it came from: the county method's rating
 * (result.mgs_method.rating, the county row's, or the statewide map's where no row fits), else the statewide map's own.
 */
export function ratingOf(r) {
  const m = r.mgs_method?.rating, ev = r.values.evidence;
  if (m && m.value !== null && m.value !== undefined) return { value: m.value, words: m.words ?? GRADES[m.value], source: m.source };
  return { value: ev.rating ?? null, words: ev.label ?? GRADES[ev.rating] ?? "not available", source: "statewide_grid" };
}
/** His note in plain case: runs of capital words are set as a sentence. */
export const plainCase = (t) => (t ?? "").replace(/\b(?:[A-Z]{2,} ){2,}[A-Z]{2,}\b|\bDISAGREEMENT\b/g, (m) => m[0] + m.slice(1).toLowerCase());
/** Day after pumping stops when half of the drop at a distance is gone. */
function halfBack(r, mi) {
  const i = r.time.series.findIndex((q) => q.mi === mi), end = r.time.series[i]?.p50.at(-1), back = r.time.recovery.series[i]?.p50, days = r.time.recovery.days; if (!(end > 0.01)) return null;
  let d0 = 0, v0 = end; for (let j = 0; j < days.length; j++) { if (back[j] <= end / 2) return Math.max(1, Math.round(d0 + (days[j] - d0) * (v0 - end / 2) / (v0 - back[j]))); d0 = days[j]; v0 = back[j]; } return Infinity;
}

/** One neighbor in one sentence. */
export function neighborLine(r, id) {
  const q = r.neighbors.find((x) => x.id === id); if (!q) return ""; const who = `${q.name ? `${q.name}, a` : "A"} ${wellKind(q.kind).name.toLowerCase()} ${miles(q.dist_mi)} miles ${directionWord(q.bearing)}${q.depth_ft ? `, ${whole(q.depth_ft)} feet deep` : ""}.`;
  if (!q.drop) return `${who} ${q.why_not}`; return `${who} Its water drops ${foot(q.drop.p50)}, range ${range(q.drop)}. ${q.room_ft ? `The record shows ${whole(q.room_ft)} feet of water standing in it.` : "Its water level is not on record."}`;
}

/**
 * The county run the sheets lead with at this distance, or null when the statewide map leads: no county row fits, the reader
 * typed values, or one well cannot make the amount (the sheets then lead with the statewide map's field of wells).
 */
export function sheetLead(r, mile) {
  const lead = leadOf(r);
  return lead && Math.abs(lead.at_mi - mile) < 1e-9 && !r.hypothetical ? lead : null;
}

export function words(r, checkMile = 5) {
  const s = r.scenario, near = r.rings[0], five = r.rings.find((q) => q.mi === 5), at = readAt(r, checkMile), c = r.counts, cap = r.capacity, hit = hardestFirst(r, (q) => q.drop.p50), top = hit[0], w = {};          // the same order as the screen, so both name one hardest-hit well
  const valley = r.method.boundaries.length > 0, along = valley ? " along the valley" : "", amount = `${whole(s.rate_gpd)} gallons a day`, days = plural(s.days, "day");
  w.at = at; w.top = top; w.valley = valley;
  const here = ringAt(r, checkMile), near_ = checkMile === near.mi ? null : near;
  w.here = here; w.closest = closestOf(r); w.peak = peakOf(r, checkMile);
  const two = r.second_answer, other = two ? two.here ?? two.rings.find((q) => q.mi === checkMile) : null, both = r.headline.at_mi === checkMile && r.headline.p90 !== null ? r.headline : here;
  w.two = two; w.other = other;
  w.finding = `Pumping ${amount} for ${days} from a ${whole(s.depth_ft)}-foot well in the ${aquiferName(r.well.group_name)} lowers water ${other ? `${foot(here.p50)} by well tests, or ${foot(other.p50)} by the USGS model's rock values, at ${mileWord(checkMile)}` : `${foot(here.p50)} at ${mileWord(checkMile)}`}${along}.`;
  // Where a county row fits, the report leads with the DNR county workbook's central value, as the site screen does
  // (DEC-85, js/site/lead.js); the statewide map's numbers in the rest of the report are its second answer.
  const lead = sheetLead(r, checkMile);
  if (lead) {
    w.lead = lead;
    w.finding = `Pumping ${amount} for ${days} from a ${whole(s.depth_ft)}-foot well in the ${aquiferName(r.well.group_name)} lowers water ${foot(lead.best)} at ${mileWord(checkMile)}${along}, by the DNR county workbook's central value (range ${range({ p10: lead.low, p90: lead.high })}${lead.worst === null ? "" : `, worst case ${foot(lead.worst)}`}). The statewide map, the second answer, gives ${other ? `${foot(here.p50)} by well tests or ${foot(other.p50)} by the USGS model's rock values` : foot(here.p50)}.`;
  }
  if (r.hypothetical && cap.field?.wells) w.finding = `Pumping ${amount} for ${days} from ${whole(cap.field.wells)} wells, each ${whole(s.depth_ft)} feet deep, in the ${aquiferName(r.well.group_name)} lowers water ${foot(here.p50)} at ${mileWord(checkMile)}${along}. One well cannot make this amount.`;
  w.ranges = other ? `Counting both, the likely range at ${mileWord(checkMile)} is ${range(both)}. ${two.why}${near_ ? ` At a quarter mile the two give ${foot(near.p50).replace(/ (feet|foot)$/, "")} and ${foot(two.rings[0].p50)}.` : ""}`
    : `The likely range at ${mileWord(checkMile)} is ${range(here)}.${near_ ? ` At a quarter mile the drop is ${foot(near.p50)} (${range(near).replace(" ft", "")}); at 5 miles it is ${foot(five.p50)}.` : ""}`;
  if (w.lead) w.ranges = `By the statewide map: ${w.ranges.replace(/^The likely/, "the likely").replace(/^Counting/, "counting")}`;
  const c0 = w.closest, named = c0 && (c0.name ?? `a ${wellKind(c0.kind).name.toLowerCase()}`), far = c0 && `${miles(c0.dist_mi)} ${+miles(c0.dist_mi) <= 1 ? "mile" : "miles"} away`;
  w.hardest = !c0 ? "" : c0.drop.p50 < 0.01 ? `At the hardest-hit well on record, ${named} ${far}, the drop is too small to measure (under 0.01 foot).` : c0.text ? c0.text.split(/(?<=\)|ft)\. /)[0].replace(/\.?$/, ".") : `Hardest-hit well on record: ${named}, ${far}, drops ${feet(c0.drop.p50)} ft (${range(c0.drop).replace(" ft", "")}).`;
  w.overLine = !c.reached ? "" : c.reached === 1 ? "It is the only well on record in the same aquifer." : `${c.over_limit_p50 ? whole(c.over_limit_p50) : "None"} of ${whole(c.reached)} wells in the same aquifer ${c.over_limit_p50 > 1 ? "drop" : "drops"} more than ${s.limit_ft} ft.`;
  if (two && c.reached) w.overLine += " Drops at wells use the well-test values.";
  w.after = w.peak?.text ? w.peak.text : w.peak ? `It keeps falling after the pump stops, to ${feet(w.peak.p50)} ft${w.peak.at_mi === checkMile ? "" : ` at ${mileWord(w.peak.at_mi)}`} on day ${whole(w.peak.day)}.` : "";
  w.many = r.hypothetical ? (cap.wells_needed ? `One well cannot make this amount. The drops shown are for ${cap.more_wells_than_shown ? "" : "about "}${whole(cap.wells_needed)} wells close together, pumping it between them.` : "This aquifer cannot supply this amount here, even with 50 wells. The drops shown are for the amount if it could be pumped.") : "";
  w.neighbors = c.total === 0 ? "No well is on record within 5 miles." : c.reached === 0 ? `None of the ${whole(c.total)} wells on record within 5 miles draws from this aquifer.`.replace("None of the 1 wells", "The one well").replace("The one well on record within 5 miles draws from", "The one well on record within 5 miles does not draw from")
    : `${count(c.reached)} of ${plural(c.total, "well")} on record within 5 miles ${c.reached === 1 ? "is" : "are"} in the same aquifer and within reach. ${c.over_limit_p50 ? `${c.over_limit_p50 === c.reached && c.reached > 1 ? "All of them" : count(c.over_limit_p50)} ${c.over_limit_p50 === 1 ? "drops" : "drop"} more than ${s.limit_ft} feet by the best estimate.` : `None drops more than ${s.limit_ft} feet by the best estimate${c.over_limit_p90 ? `; ${count(c.over_limit_p90).toLowerCase()} could at the high end` : ", or at the high end of the range"}.`}`;
  if (!w.closest) w.hardest = w.neighbors;
  w.mapHead = c.total ? `${whole(c.total)} ${c.total === 1 ? "well is" : "wells are"} on record within 5 miles` : "No well is on record within 5 miles";
  w.sectionHead = near.p50 < 0.01 ? `The drop is under 0.01 foot a quarter mile out${along}` : `The drop is ${two ? `${foot(near.p50).replace(/ (feet|foot)$/, "")} or ${foot(two.rings[0].p50)}` : foot(near.p50)} a quarter mile out${along} and fades with distance`;
  w.sectionText = `${r.method.why} Water in the ${aquiferName(r.well.group_name)} stands about ${whole(r.well.static_ft)} feet below the land here. ${r.well.static_note.replace(/^Median/, "That is the median")}`;
  w.hitHead = !top ? (c.total ? "No neighbor on record is reached" : "No neighbor well is on record") : top.drop.p50 < 0.01 ? "No neighbor drops as much as 0.01 foot" : `The most affected neighbor drops ${foot(top.drop.p50)}${!top.room_ft ? "" : top.drop.p50 >= top.room_ft ? `, more than the ${whole(top.room_ft)} feet of water in it` : ` of the ${whole(top.room_ft)} feet of water in it`}`;
  w.hitText = !top ? w.neighbors : `${top.drop.p50 < 0.01 ? "The nearest one in reach is" : "It is"} a ${wellKind(top.kind).name.toLowerCase()} ${miles(top.dist_mi)} miles ${directionWord(top.bearing)}. ${top.drop.p50 < 0.01 ? "" : `Gold is the water this pumping takes${top.drop.p50 > s.limit_ft ? `, red where the drop is more than ${s.limit_ft} feet` : ""}; blue is the water that stays.`}${two ? " These drops use the well-test values." : ""}`;
  w.solve = r.solve.sentence;
  w.wellHead = cap.verdict === "yes" ? "One well can make this amount" : cap.verdict === "stretch" ? "One well may make this amount" : cap.wells_needed ? `One well cannot make this amount; it would take ${cap.more_wells_than_shown ? "more than" : "about"} ${whole(cap.wells_needed)}` : "This aquifer cannot supply this amount";
  w.wellText = `${cap.sentence} The hole is open from ${whole(r.well.open_from_ft)} to ${whole(r.well.open_to_ft)} feet, in the ${aquiferName(r.well.unit_name)}${/^(Upper|Middle|Lower)/.test(r.well.unit_name) ? " rock" : ""}. ${r.well.casing_known ? "" : r.well.casing_note}`;
  const tm = [1, 0.25].find((m) => (r.time.series.find((q) => q.mi === m)?.p50.at(-1) ?? 0) >= 0.05), half = tm ? halfBack(r, tm) : null;
  w.timeHead = !tm ? "The water level barely moves, during pumping or after" : half === Infinity ? `At ${mileWord(tm)}, less than half of the drop comes back in ${whole(r.time.recovery.days.at(-1))} days` : `At ${mileWord(tm)}, half of the drop is gone ${plural(half, "day")} after pumping stops`;
  w.timeText = tm ? `Water falls fastest in the first days. After ${days} the drop is ${foot(r.time.series[0].p50.at(-1))} at a quarter mile and ${foot(r.time.series[1].p50.at(-1))} at 1 mile.` : `After ${days} the drop is ${foot(r.time.series[0].p50.at(-1))} at a quarter mile.`;
  if (two) w.timeText += " These use the well-test values.";
  if (r.stream) { const t = r.stream, part = t.share_pct >= 99.5 ? "nearly all" : `about ${whole(t.share_pct)} percent`; w.riverHead = `By day ${whole(t.days)}, ${part} of the water comes from ${riverName(t.name)}`; w.riverText = `That is about ${rounded(t.rate_gpd, 2)} gallons a day taken from the river instead of from storage${t.share_of_august_flow_pct !== null && t.share_of_august_flow_pct !== undefined ? `, or ${t.share_of_august_flow_pct < 0.01 ? "under 0.01" : value(t.share_of_august_flow_pct)} percent of its average August flow (${rounded(t.august_flow_cfs)} cubic feet a second)` : ""}. The river is ${whole(t.distance_ft)} feet from the well.`; }
  else if (valley) { w.riverHead = "The edges of the aquifer change the answer"; w.riverText = "The walls of the valley block water, so the drop is larger on this side of them."; }
  w.rangeHead = five.p90 < 0.01 && at < 5 ? `Eight times in ten, the drop at ${mileWord(at)} is ${range({ p10: dropAtMile(r, at, "p10"), p90: dropAtMile(r, at, "p90") }).replace(" ft", " feet")}` : `Eight times in ten, the drop at ${mileWord(at)} is ${range({ p10: dropAtMile(r, at, "p10"), p90: dropAtMile(r, at, "p90") }).replace(" ft", " feet")}`;
  if (w.two && checkMile === w.two.at_mi) w.rangeHead = `Counting both sources, the drop at ${mileWord(checkMile)} is ${range(both).replace(" ft", " feet")}`;
  w.rangeText = `The values of the aquifer are known within limits, so the answer was worked out 400 times with likely values. Dots show ten equally likely answers at ${mileWord(at)}; blue ones are inside the likely range, and the pointer marks the best estimate.`;
  const big = r.sensitivity.slice().sort((a, b) => (b.high_ft - b.low_ft) - (a.high_ft - a.low_ft))[0], WHY = { T: `how easily water moves through the ${stuff(r)}`, S: `how much water the ${stuff(r)} gives up`, leakance: "how much water leaks in from above", riverbed: "how open the riverbed is" };
  w.driver = big && Math.max(big.low_ft, big.high_ft) < 0.01 ? "At 1 mile, every likely value gives a drop under 0.01 foot." : big ? `${r.range_driver?.text ?? `The largest unknown is ${WHY[big.input]}.`} Changing it alone moves the drop at 1 mile between ${foot(Math.min(big.low_ft, big.high_ft))} and ${foot(Math.max(big.low_ft, big.high_ft))}.` : "";
  const ev = r.values.evidence, rated = ev.rated !== false;
  // The evidence rating the report gives is the county method's (result.mgs_method.rating): the county row's where one fits,
  // else the statewide map's. When the statewide map rates this spot differently, the sentence says so.
  w.rating = ratingOf(r); const county = w.rating.source === "county_workbook", grade = (county ? GRADES[w.rating.value] ?? "not rated" : ev.word ?? GRADES[ev.rating] ?? "not rated").toLowerCase();
  const scale = publicWords(ev.scale ?? `${ev.rating} on the scale of ${WORKBOOK}, where 1 is strongest`).replace(/\.$/, "");
  const said = county ? `The county row rates it ${w.rating.value} of 5 on the scale of ${WORKBOOK}, where 1 is strongest: ${w.rating.words.toLowerCase()}.` : rated ? `That is ${scale}.` : `${scale}.`;
  const mapRating = county && rated && ev.rating !== w.rating.value && GRADES[ev.rating] ? ` The statewide map's own rating here is ${ev.rating}, ${GRADES[ev.rating].toLowerCase()}.` : "";
  w.evidence = `${county ? `Evidence: ${grade}. ${ev.why}` : publicWords(ev.text) || `Evidence: ${grade}. ${ev.why}`} ${said}${mapRating}`; w.evidenceHead = rated ? `The evidence is ${grade}` : "The answer uses your own values"; w.capped = !county && two && rated && ev.rating === 3 ? "Where two sources disagree, the rating goes no higher than fair." : ""; w.evidenceText = `${ev.why} ${w.capped ? `${w.capped} ` : ""}${said}${mapRating}`; w.unmeasured = ev.not_measured ?? [];
  w.sharpen = [rated && w.rating.value > 1 && "A pumping test in this aquifer within 10 miles would raise the rating to 1.", big && big.input === "S" && "An aquifer test with a second well to watch would measure storage, the largest unknown here.", big && big.input === "T" && "A pumping test at this spot would measure how easily water moves, the largest unknown here.", !r.well.casing_known && "The planned casing depth would replace an assumed one.", r.well.static_basis !== "nearby" && "A measured water level at the site would replace an estimated one.", c.reached > 0 && r.neighbors.some((q) => q.drop && q.water_ft === null) && `${plural(r.neighbors.filter((q) => q.drop && q.water_ft === null).length, "neighbor")} in reach ${r.neighbors.filter((q) => q.drop && q.water_ft === null).length === 1 ? "has" : "have"} no water level on record.`].filter(Boolean);
  w.run = longDate(new Date().toLocaleDateString("en-CA")); w.where = countyLabel(r.place.county); w.spot = `${s.lat.toFixed(4)}, ${s.lon.toFixed(4)}`;
  w.settings = `${amount}, ${days}, ${whole(s.depth_ft)} ft deep, wells compared with ${s.limit_ft} ft.`;
  w.setting = `${r.place.setting}. ${r.place.state_line_mi < 0.1 ? "On" : `${miles(r.place.state_line_mi)} miles from`} the ${r.place.nearest_state} line.`;
  return w;
}

/** The equation in plain words and in symbols. */
export function equationWords(r) {
  const leaky = /hantush/i.test(r.method.equation), mirrors = r.method.boundaries.length > 0;
  return { plain: `The drop equals the pumping rate, divided by how easily water moves through the ${stuff(r)}, times a factor that grows with time and shrinks with distance${leaky ? " and with water leaking in from above" : ""}.${mirrors ? ` ${[r.method.boundaries.some((q) => q.kind === "river") && "The river", r.method.boundaries.some((q) => q.kind === "wall") && "the valley walls"].filter(Boolean).join(" and ").replace(/^t/, "T")} ${r.method.boundaries.length === 1 && r.method.boundaries[0].kind === "river" ? "is" : "are"} added as mirror-image wells.` : ""}`,
    symbols: leaky ? "s = Q / (4πT) × W(u, r/B),  u = r²S / (4Tt),  B = √(T / leakance)" : "s = Q / (4πT) × W(u),  u = r²S / (4Tt)", key: "s is the drop, Q the pumping rate, T how easily water moves (transmissivity), S storage, r distance, t time." };
}
/** Every input with its low, best and high, where it came from, and a link. */
export function inputRows(r) {
  const v = r.values, s = r.scenario, src = (kind) => v.sources.find((q) => q.kind === kind) ?? null, main = src("well_tests") ?? src("map") ?? v.sources[0], unmeasured = v.evidence.not_measured?.find((t) => /^storage/i.test(t)), store = src("storage") ?? (unmeasured ? { text: unmeasured.replace(/^Storage was not measured here: /, "Not measured here. ").replace(/(\. )([a-z])/, (all, dot, letter) => dot + letter.toUpperCase()), link: null } : main), set = { text: "Set by the reader", link: null };
  const row = (name, unit, low, best, high, from, key = "") => ({ name, unit, low, best, high, key, from: from?.text ?? "not available", link: from?.link ?? null });
  return [row("Pumping rate", "gallons a day", null, whole(s.rate_gpd), null, set), row("Days of pumping", "days", null, whole(s.days), null, set), row("Well depth", "feet", null, whole(s.depth_ft), null, set),
    row("Open part of the hole", "feet down", null, `${whole(r.well.open_from_ft)} to ${whole(r.well.open_to_ft)}`, null, { text: r.well.casing_known ? "Casing set by the reader" : r.well.casing_note }), row("Water level before pumping", "feet down", null, whole(r.well.static_ft), null, { text: r.well.static_note }, "level"),
    row("How easily water moves, between wells (transmissivity)", "ft²/day", value(v.T.p10), value(v.T.p50), value(v.T.p90), main, "T"), row("How easily water moves, at this well", "ft²/day", value(v.T_spot?.p10), value(v.T_spot?.p50), value(v.T_spot?.p90), { ...main, text: "Same source, for the open part of this hole" }, "T"),
    row(`Water the ${stuff(r)} gives up (storage)`, "no unit", value(v.S.p10), value(v.S.p50), value(v.S.p90), store, "S"), ...(v.leakance ? [row("Leakage from above (leakance)", "per million days", ...["p10", "p50", "p90"].map((k) => value(v.leakance[k] * 1e6)), v.sources.find((q) => /^leak/i.test(q.text)) ?? store, "leak")] : [])];
}
const millions = (q) => q && Object.fromEntries(Object.entries(q).map(([k, x]) => [k, x * 1e6]));
/** The DNR county workbook's values for this county and aquifer, beside the ones this answer used. */
export function workbookRows(r) {
  const b = r.workbook, v = r.values; if (!b) return []; const row = (name, ours, his) => ({ name, ours: ours ? [ours.p10, ours.p50, ours.p90].map(value) : null, his: his ? [his.low, his.central, his.high].map(value) : null });
  return [row("How easily water moves, ft²/day", v.T, b.T), row("Storage", v.S, b.S), ...(v.leakance || b.leakance ? [row("Leakage from above, per million days", millions(v.leakance), millions(b.leakance))] : [])];
}
/** MoDNR's own pump-test fact sheet on why a value from one test holds only near it. Its words are quoted exactly (citations.json, pub3025). */
export const LOCAL_ONLY = 'MoDNR fact sheet PUB3025 says transmissivity values "are only locally accurate, and cannot be applied to other locations." The values here are screening values, not a test at this spot.';
/** What the answer does not cover: cautions for this place, MoDNR's caution on test values, the method's limits, and the limits of the well records. */
export function leavesOut(r) {
  const before = r.neighbors.length ? "Missouri's list of private wells starts in late 1986, so most wells drilled before 1987 are missing here." : "Missouri's list of private wells starts in late 1986, so older wells may stand nearby without a record.";
  return [...r.cautions.map((q) => (q.id === "county_values" ? workbookWords(r, q.text) : q.text)), LOCAL_ONLY, ...r.method.limits, ...r.checks.filter((q) => !q.ok && q.id !== "capacity" && !r.cautions.some((z) => z.text === q.text)).map((q) => q.text), before, r.place.rough_note, "The report does not cover water quality, pipelines, treatment or permits, and it sets no limit on pumping.", "Other pumping wells are counted only when the reader adds them."].filter(Boolean);
}
const NOTES = {
  "bedrock-column": ["The layers under the site", "They come from Missouri DNR well logs and formation picks, drillers' records of the depth to rock, the surfaces in the USGS Ozark model and the state bedrock map. Between logs, the layers are estimated."],
  "bedrock-values": ["How easily water moves through rock", "Values come from tested wells in Missouri DNR logs and from USGS models and maps. The drop at neighbors uses the average within 2 miles of the well; the drop inside the well uses the value at the spot."],
  drift: ["Glacial drift", "Drift is clay with sand in some places. Values come from drillers' logs and USGS tests. A hole may find little or no sand."],
  "river-sand": ["River sand and gravel", "Thickness comes from drillers' logs. Values come from tested wells, corrected to published aquifer tests."],
  bootheel: ["The Southeast Lowlands", "Values come from tested wells in DNR logs and from USGS aquifer tests in Missouri and Arkansas."],
  range: ["The likely range", "The answer is worked out with 400 fixed sets of aquifer values. Eight in ten answers fall between the low and high numbers. The same sets are used every time, so the range never changes by chance."],
  wells: ["Neighbor wells", "Depth, water level and yield are as the driller or agency recorded them. A well is matched to its aquifer by its depth and the layers at its own spot."],
  storage: ["Storage", "How much water rock gives up is seldom measured. The values are published ones for this kind of aquifer."],
  leaky: ["Leakage from above", "The tight rock above the aquifer lets a little water in as the level drops. The answer counts that leakage as it grows. The comparison shows the drop without it."],
  "usgs-model-test": ["Tested against the USGS Ozark model", "The same pumping was run in the USGS groundwater model. Averaging the rock within 2 miles brought this method closer to it."],
  "river-edge": ["Rivers and valley walls", "Each is treated as a straight line that cuts the whole aquifer. A river holds the water level at its edge. A wall lets no water through."],
  thinning: ["Thinning sand", "As sand drains, less of it carries water and the drop grows. Every drop is corrected for that."],
  "stream-share": ["Water from the river", "The share grows with time and shrinks with distance. It assumes water passes freely through the riverbed; silt would lower it."],
  workbook: ["The DNR county workbook", `${WORKBOOK_UP} gives low, central and high values for each county and aquifer. They are shown beside the mapped values.`]
};
/** The notes that apply, in short form: the Notes screen's own wording when it is loaded, else the lines above. */
export const shortNotes = (r, written, brief = false) => r.notes.map((id) => { const n = written?.find((q) => q.id === id); return { id, title: publicWords(n?.title ?? NOTES[id]?.[0]), text: publicWords((brief ? n?.one : n?.short) ?? NOTES[id]?.[1]) }; }).filter((q) => q.title);
