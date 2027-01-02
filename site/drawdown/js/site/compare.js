// The pinned result and the present one, number beside number. Each side follows the run its big number followed
// (js/site/lead.js), and the table names that source, since one place can have a county row and the other none, and one side
// can use rock values the reader typed.
import { assess } from "../../engine/assess.js";
import { feetFrom, milesBetween } from "../../engine/site.js";
import { whole, feet, range, plural, rounded, mileWords, bearingWord, safe, countyLabel } from "../lib/format.js";
import { readCurve, curveOf } from "./block.js";
import { twoAnswers, noRange } from "./findings.js";
import { leadOf, dayShown } from "./lead.js";

const most = (r) => (r.closest?.drop?.p50 ?? Math.max(0, ...r.neighbors.filter((n) => n.drop).map((n) => n.drop.p50)));
const ft = (v) => feet(v).replace("less than", "under");
const noUnit = (span) => range(span).replace(/ ft$/, "");

const VALUES = { T: "T", S: "S", leakance: "leakage" }, listed = (keys) => keys.map((k) => VALUES[k]).join(" and ");
/** Where the rock values behind a side's drop come from: the county workbook, the statewide map, the reader, or the last two. */
function sourceOf(result) {
  if (leadOf(result)) return "county workbook";
  const typed = result.values.evidence.typed, map = Object.keys(VALUES).filter((k) => !typed.includes(k) && result.values[k]);
  return !typed.length ? "statewide map" : map.length ? `your ${listed(typed)}, statewide map ${listed(map)}` : "your values";
}

/** One side's answer at the distance its result was read at: { drop, range, source } in words. */
function answerOf(result) {
  const lead = leadOf(result), mile = result.headline.at_mi, source = sourceOf(result);
  if (lead) return { drop: `${ft(lead.best)} ft`, range: noUnit({ p10: lead.low, p90: lead.high }), source };
  const c = curveOf(result), [p10, p50, p90] = ["p10", "p50", "p90"].map((key) => readCurve(c.mi, c[key], mile)), both = twoAnswers(result, mile, { p10, p50, p90 });      // both = the two answers where sources disagree
  const span = both?.span ?? { p10, p90 };
  return { drop: `${ft(p50)}${both ? ` or ${ft(both.p50)}` : ""} ft`, range: noRange(result, span) ? "none given" : noUnit(span), source };
}

let kept = null;          // the pinned question answered again at another distance: { pinned, mile, result }
/**
 * The pinned result read at the distance the present one is read at. The engine gives a range only at the distance it was asked
 * for. The same question at both sides has the present answer. Another one needs one more run, which is kept until the
 * distance or the pin changes; null while rest is false, as that run is too slow for every step of a dragged dial.
 */
function pinnedAt(pinned, { result, scenario }, rest) {
  const mile = result.headline.at_mi;
  if (pinned.result.headline.at_mi === mile) return pinned.result;
  if (JSON.stringify(pinned.scenario) === JSON.stringify(scenario)) return result;
  if (kept?.pinned === pinned && kept.mile === mile) return kept.result;
  if (!rest) return null;
  kept = { pinned, mile, result: assess({ ...pinned.scenario, check_mi: mile }, pinned.site) };
  return kept.result;
}

/** Where the drops at the neighbor wells come from, when that is not the column's own source: the county runs give none there. */
function wellsNote(a, b) {
  if (!leadOf(a.r) && !leadOf(b.r)) return "";
  const typed = (r) => r.values.evidence.typed.length > 0, column = typed(a.r) ? "In the Now column, the" : typed(b.r) ? "In the Pinned column, the" : "The";
  return `<p class="soft">${column} drops at the wells are by the statewide map.</p>`;
}

/** On a day of the film the big number above is that day's. The table is not: both sides are read when their pump stops. */
const dayNote = (now) => ((dayShown(now) ?? null) === null ? "" : '<p class="soft">Both columns are for the day the pump stops, not the day shown above.</p>');

/** A side's second pumping well in words: how much it pumps, how far off and which way. */
const secondWell = ({ s }) => s.others.map((o) => { const { x, y } = feetFrom(s, o); return `${rounded(o.rate_gpd)} gallons a day, ${mileWords(milesBetween(s, o))} ${bearingWord(Math.atan2(x, y) * 180 / Math.PI)}`; }).join("; ") || "none";
/** What a side leaves out under Change more. */
const leftOut = ({ s }) => [s.river === "off" && "the river", s.walls === "off" && "the valley walls"].filter(Boolean).join(" and ") || "nothing";

/**
 * A small table: what was asked, then what came out, at the distance the present result was read at. Rows that differ are
 * set in bold. Returns null when the pinned side has to be worked out again first and rest is false (pinnedAt).
 */
export function compareTable(pinned, now, rest = false) {
  const { result, scenario } = now, again = pinnedAt(pinned, now, rest); if (!again) return null;
  const a = { s: pinned.scenario, r: again, said: answerOf(again) }, b = { s: scenario, r: result, said: answerOf(result) }, limit = scenario.limit_ft, mile = result.headline.at_mi;
  const over = (r) => r.neighbors.filter((n) => n.drop && n.drop.p50 > limit).length, moved = Math.hypot(a.s.lat - b.s.lat, a.s.lon - b.s.lon) > 0.002, county = Boolean(leadOf(a.r) || leadOf(b.r));
  const differ = (say) => say(a) !== say(b);          // the parts most people leave alone have a row only where the two sides differ
  const rows = [["Place", moved, ({ r }) => safe(countyLabel(r.place.county))], ["Gallons a day", 1, ({ s }) => rounded(s.rate_gpd)], ["Days", 1, ({ s }) => whole(s.days)], ["Well depth", 1, ({ s }) => `${whole(s.depth_ft)} ft`],
    ["Second well", differ(secondWell), secondWell], ["Left out", differ(leftOut), leftOut], ["Cased to", a.s.casing_ft !== b.s.casing_ft, ({ r }) => `${whole(r.well.open_from_ft)} ft`], ["Bedrock at", a.s.bedrock_ft !== b.s.bedrock_ft, ({ r }) => `${whole(r.place.bedrock_ft)} ft`],
    [`Drop, ${mileWords(mile)} away`, 1, ({ said }) => said.drop], [county ? "Range" : "Likely range", 1, ({ said }) => said.range], ["Source", [a, b].some(({ said }) => said.source !== "statewide map"), ({ said }) => said.source],
    ["Hardest-hit well", 1, ({ r }) => (r.counts.reached ? `${ft(most(r))} ft` : "none reached")], [`Over ${limit} ft`, 1, ({ r }) => plural(over(r), "well")]];
  const same = JSON.stringify([a.s, a.r.scenario?.lat]) === JSON.stringify([b.s, b.r.scenario?.lat]);
  return `${same ? '<p class="soft">Pinned. Change the sentence, and both sets of numbers show here.</p>' : ""}<table class="pair"><thead><tr><th scope="col"><span class="hide">Number</span></th><th scope="col"><i></i>Pinned</th><th scope="col">Now</th></tr></thead><tbody>${rows.filter((r) => r[1]).map(([name, , say]) => { const x = say(a), y = say(b); return `<tr class="${x === y ? "" : "differs"}"><th scope="row">${name}</th><td>${x}</td><td>${y}</td></tr>`; }).join("")}</tbody></table>${dayNote(now)}${wellsNote(a, b)}`;
}
