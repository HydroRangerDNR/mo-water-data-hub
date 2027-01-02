// The DNR county workbook's method on the site screen (result.mgs_method; ARCHITECTURE section 6; engine/method.js).
// Where a county row leads (js/site/lead.js), the big number is its central value: the worst case goes directly under it
// (worstLine) and the statewide map's answer under the range scale (secondHtml). Otherwise the cases sit under the big
// number (casesHtml). Then the evidence rating and the site-test check. Under the cutaway: a band with both runs of a DISAGREEMENT, the karst storage runs, the nearby
// pumping wells and the values each number used. The neighbor wells at drought water levels are drawn by ledger.js.
// Every number is the engine's own; a missing one says "not available", never zero.
import { feet, whole, value, mileWords, plural, safe, range as rangeWords, longDate, miles, withCommas, countyLabel } from "../lib/format.js";
import { INK, GOLD } from "./engrave.js";
import { lowTName, LOW_T_CASE, WORST_CASE } from "./lead.js";
import { rangeless, T_MEANS } from "./findings.js";

/** The workbook's word for local and model values more than 3 times apart. */
export const DISAGREEMENT = "DISAGREEMENT";
const NA = "not available";
const cap = (text) => String(text ?? "").replace(/^./, (c) => c.toUpperCase());
const lower = (text) => String(text ?? "").replace(/^./, (c) => c.toLowerCase());
/** "A, B and C". */
const andList = (list) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);
/** Feet with the unit, or "not available" alone. */
const ft = (v) => (v === null || v === undefined || !Number.isFinite(v) ? NA : `${feet(v)} ft`);
/** One decimal at most, for drought levels and water above a pump (the engine gives tenths). */
const tenth = (v) => (v === null || v === undefined || !Number.isFinite(v) ? NA : withCommas(+v.toFixed(1)));
const where = (m) => `${mileWords(m.worst.at_mi)} away`;

// The marks the range scale and the words beside it share, so the scale never relies on color alone.
export const CENTRAL_MARK = `<svg class="mk" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="4.4" fill="${GOLD}" stroke="${INK}" stroke-width="1.3"/></svg>`;
export const WORST_MARK = `<svg class="mk" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 .8L11.2 6L6 11.2L.8 6z" fill="${INK}"/></svg>`;

/** The name of the low-T run on this screen (js/site/lead.js lowTName), inside a sentence. */
export const lowTSaid = (m) => (lowTName(m) === LOW_T_CASE ? "low-T case" : "worst case");

/** Where the values came from, in a few words: "the Vernon County Bedrock row" or "the statewide map". */
function fromWords(used) {
  return used.source === "county_workbook" ? `the ${countyLabel(used.county)} ${used.slot} row` : "the statewide map";
}

/**
 * The worst case and the central value with its range, read at the reading distance after the days of pumping.
 * The highest of the nine T and S pairings is added when it is above the worst case: low T is not always the worst case
 * at a distance, and the engine says so.
 */
export function casesHtml(m, days) {
  const c = m.central, w = m.worst, h = m.highest, higher = h && Number.isFinite(h.drop_ft_at_check) && h.drop_ft_at_check > Math.max(w.drop_ft_at_check ?? 0, c.range?.high_ft ?? 0) * 1.01 + 0.005;
  const head = m.values_used.source === "county_workbook" ? "The DNR county workbook's values" : "The county method on the statewide map's values";
  const span = c.range ? rangeWords({ p10: c.range.low_ft, p90: c.range.high_ft }) : NA;
  return `<p class="ch">${head}, ${where(m)} after ${plural(days, "day")}</p>
    <table class="cases"><tbody>
      <tr class="cw"><th scope="row">${WORST_MARK} ${lowTName(m)}</th><td><b>${safe(ft(w.drop_ft_at_check))}</b></td></tr>
      <tr class="cc"><th scope="row">${CENTRAL_MARK} Central value</th><td><b>${safe(ft(c.drop_ft_at_check))}</b></td></tr>
      <tr class="cr"><th scope="row">Its range</th><td>${safe(span)}</td></tr>
      ${higher ? `<tr class="ch2"><th scope="row">Highest of the nine T and S pairings</th><td>${safe(ft(h.drop_ft_at_check))}</td></tr>` : ""}
    </tbody></table><p class="cn">${T_MEANS}.${w.drop_ft_at_check < c.drop_ft_at_check ? ` Low T is not always the worst case at a distance: ${where(m)}, the central value gives more.` : ""}</p>`;
}

/**
 * The line directly under the big number when the county central value leads (js/site/lead.js): the worst case (low T),
 * with the mark the range scale uses. `drop` is that case on the day shown, and `name` what the screen calls it then.
 */
export function worstLine(drop, name) {
  return `${WORST_MARK} ${name}: <b>${safe(ft(drop))}</b>`;
}

/**
 * Under the range scale when the county central value leads: the statewide map's answer as the second answer, in the
 * words section 7.4 uses, and the highest of the nine T and S pairings when it is above the worst case.
 * statewide = { p10, p50, p90 } of the statewide map at the reading distance; both = the two answers of the statewide
 * map itself where well tests and the USGS model disagree (findings.js twoAnswers), or null.
 */
export function secondHtml(m, statewide, both) {
  const c = m.central, w = m.worst, h = m.highest, at = where(m);
  const higher = h && Number.isFinite(h.drop_ft_at_check) && h.drop_ft_at_check > Math.max(w.drop_ft_at_check ?? 0, c.range?.high_ft ?? 0) * 1.01 + 0.005;
  const map = both
    ? `${safe(ft(statewide.p50))} ${at} by well tests or ${safe(ft(both.p50))} by the USGS model's rock values, likely ${safe(rangeWords(both.span))}`
    : `${safe(ft(statewide.p50))} ${at}, likely ${safe(rangeWords(statewide))}`;
  const lines = [`<p class="second"><b>Statewide map, the second answer:</b> ${map}.</p>`];
  if (higher) lines.push(`<p class="cn">The highest of the nine T and S pairings gives ${safe(ft(h.drop_ft_at_check))} ${at}.</p>`);
  if (w.drop_ft_at_check < c.drop_ft_at_check) lines.push(`<p class="cn">Low T is not always the worst case at a distance: ${at}, the central value gives more.</p>`);
  return lines.join("");
}

/** The scale row for the county method: its range, the central value and the worst case, in feet. */
export function countyRow(m) {
  const c = m.central, low = c.range?.low_ft, high = c.range?.high_ft;
  if (![low, high, c.drop_ft_at_check].every(Number.isFinite)) return null;
  return { low, high, central: c.drop_ft_at_check, worst: Number.isFinite(m.worst.drop_ft_at_check) ? m.worst.drop_ft_at_check : null, worstSaid: lowTSaid(m) };
}

/** "Evidence rating 2 of 5: well tests (3 or more)", and the scale it is on. */
export function ratingHtml(m) {
  const r = m.rating, used = m.values_used;
  const title = r.value ? `Evidence rating ${r.value} of 5${r.words ? `: ${lower(r.words)}` : ""}` : `Evidence rating ${NA}`;
  const from = used.source === "county_workbook" ? `From ${fromWords(used)}.` : "From the statewide map: no county row fits this well.";
  return { title, scale: `On the DNR county workbook's scale, where 1 is strongest. ${from}` };
}

/** Rule I: a site test when the rating is 4 or 5 or the high case affects a well. Never by size alone. */
export function siteTestHtml(m) {
  const t = m.site_test, rating = m.rating.value, wells = t.reasons.filter((r) => r.startsWith("the high case affects ")).map((r) => r.slice("the high case affects ".length));
  const compared = m.drought?.compared ?? 0, lines = [];
  if (t.reasons.includes("rating 4 or 5")) lines.push(`The evidence rating is ${rating}, and a rating of 4 or 5 calls for one.`);
  if (wells.length) lines.push(`The high case affects ${t.wells_affected === 1 ? "a well" : `${whole(t.wells_affected)} wells`}: at drought water levels its drop reaches the estimated pump of ${safe(andList(wells))}.`);
  const none = compared === 1 ? "the high case does not affect the one neighboring well compared at drought water levels" : compared ? `the high case affects none of the ${whole(compared)} neighboring wells compared at drought water levels` : "no neighboring well could be compared at drought water levels";
  if (!t.needed) lines.push(`The evidence rating is ${rating ?? NA}${rating ? ", not 4 or 5" : ""}, and ${none}.`);
  return `<p><b>Site test: ${t.needed ? "called for by these rules" : "not called for by these rules"}.</b></p>${t.needed ? `<ul>${lines.map((l) => `<li>${l}</li>`).join("")}</ul>` : `<p>${lines.join(" ")}</p>`}
    ${t.listed_apart ? `<p class="soft">${safe(t.listed_apart)}</p>` : ""}<p class="soft">No pumping rate alone calls for a site test: the Missouri Geological Survey review left a "large" withdrawal undefined.</p>`;
}

/** The band under the cutaway: the runs (DISAGREEMENT, karst) on the left, the nearby pumping wells and the values used on the right. */
export function bandHtml(m, result) {
  const runs = [disagreementHtml(m), karstHtml(m)].filter(Boolean), side = [nearbyHtml(m), usedHtml(m, result)];
  const cols = runs.length ? [runs.join(""), side.join("")] : side;
  return `<h2 class="mh">How the county method ran here</h2><div class="mcols">${cols.map((c) => `<div class="mcol">${c}</div>`).join("")}</div>`;
}

/** Both runs when the county value and another value are more than 3 times apart (rule G), or the workbook flags the row. */
function disagreementHtml(m) {
  const d = m.disagreement; if (!d) return "";
  const used = m.values_used, at = where(m), runs = [d, d.also].filter(Boolean);
  const why = (run) => {
    const ratio = run.ratio ? `${withCommas(+run.ratio.toFixed(1))} times` : "more than 3 times";
    if (run.by === "rule_g") return `The county's central T and ${safe(run.model.label)} are ${ratio} apart, more than the 3 times of rule G.`;
    const quote = run.text?.match(/\("([^"]+)"\)/)?.[1]?.replace(/\.$/, "");          // the row's own words, without their full stop
    return `The DNR county workbook flags the ${safe(countyLabel(used.county))} ${safe(used.slot)} row: its local tests and ${safe(run.model.label)} are ${ratio} apart${quote ? ` ("${safe(quote)}")` : ""}.`;
  };
  const row = (r) => `<tr><th scope="row">${safe(cap(r.label))}</th><td>${safe(value(r.T))}</td><td><b>${safe(ft(r.drop_ft_at_check))}</b>${r.range ? `<span class="lk">likely ${safe(rangeWords({ p10: r.range.low_ft, p90: r.range.high_ft }))}</span>` : ""}</td></tr>`;
  return `<section class="dis" aria-label="Disagreement: both runs">
    <h3><span class="flag">${DISAGREEMENT}</span> Both runs are shown</h3>
    <p>${runs.map(why).join(" ")}</p>
    <table class="pair"><thead><tr><th scope="col">Run</th><th scope="col">T, ft²/day</th><th scope="col">Drop ${at}</th></tr></thead>
    <tbody>${row(d.local)}${runs.map((r) => row(r.model)).join("")}</tbody></table>
    <p class="soft">Neither is known to be right at this spot. The ${lowTSaid(m)} and the range above use the county values.</p></section>`;
}

/** Karst Ozark rock: storage run low (the quick, deep response) and high (long-term draining), both with the central T. */
function karstHtml(m) {
  const k = m.karst; if (!k) return "";
  const row = (s) => `<tr><th scope="row">${safe(s.label ?? NA)}, S ${safe(value(s.S))}</th><td><b>${safe(ft(s.drop_ft_at_check))}</b></td></tr>`;
  return `<section class="karst" aria-label="Karst storage runs">
    <h3>Karst: two storage runs</h3>
    <p>Karst rock is run twice, with the central T ${safe(value(k.T))} ft²/day. Drop ${where(m)}:</p>
    <table class="pair"><tbody>${row(k.low_S)}${row(k.high_S)}</tbody></table></section>`;
}

const SHOW_PUMPING = 4;          // nearby pumping wells listed by name; the rest are in the list that opens below
/** Drawdown added by nearby pumping wells with public rates, and where each rate comes from. */
function nearbyHtml(m) {
  const p = m.nearby_pumping, at = where(m);
  if (!p.available || !p.wells.length) return `<section class="near" aria-label="Nearby pumping wells"><h3>Nearby pumping wells</h3><p>Drawdown from nearby pumping wells: ${NA}.</p><p class="soft">${safe(p.note)}</p></section>`;
  const list = [...p.wells].sort((a, b) => b.drop_added_ft - a.drop_added_ft), n = list.length;
  const row = (w) => `<tr><th scope="row">${safe(w.label)}</th><td>${safe(whole(w.gpm))}</td><td>${safe(miles(w.distance_mi))}</td><td>${safe(ft(w.drop_added_ft))}</td></tr>`;
  const head = `<thead><tr><th scope="col">Well</th><th scope="col">Gallons a minute</th><th scope="col">Miles</th><th scope="col">Adds ${at}</th></tr></thead>`;
  const sources = [...new Map(list.map((w) => [w.source, w])).values()].map((w) => (w.link ? `<a href="${safe(w.link)}" target="_blank" rel="noopener">${safe(w.source)}</a>` : safe(w.source)));
  const both = [m.worst.with_nearby_pumping_ft, m.central.with_nearby_pumping_ft];
  // Nearby wells can turn the two around: then this sentence says what low T gives, as it is not the worst case here.
  const lowT = both[0] < both[1] && lowTName(m) === WORST_CASE ? "low T gives" : `the ${lowTSaid(m)} is`;
  // The engine's note after its first sentence (nearby-pumping.js noteAdded), which the numbers above already say: that
  // sentence ends with its sources in brackets. What follows says which wells are left out and why. No bracket: all of it.
  const cut = p.note.indexOf("). "), rest = cut >= 0 ? p.note.slice(cut + 3) : p.note;
  return `<section class="near" aria-label="Nearby pumping wells"><h3>Nearby pumping wells</h3>
    <p>${plural(n, "well")} within ${whole(p.radius_mi)} miles with a public pumping rate ${n === 1 ? "adds" : "add"} <b>${safe(ft(p.total_added_ft))}</b> ${at} with the central values. With ${n === 1 ? "it" : "them"}, ${lowT} ${safe(ft(both[0]))} and the central value ${safe(ft(both[1]))}.</p>
    <table class="pair">${head}<tbody>${list.slice(0, SHOW_PUMPING).map(row).join("")}</tbody></table>
    ${n > SHOW_PUMPING ? `<details class="all-pumping"><summary>All ${plural(n, "pumping well")}</summary><div class="pscroll" tabindex="0"><table class="pair">${head}<tbody>${list.map(row).join("")}</tbody></table></div></details>` : ""}
    <p class="soft">Rates from ${andList(sources)}.${rest ? ` ${safe(rest)}` : ""}</p></section>`;
}

/** Which source each number used, and the versions every result, report and receipt carries. */
function usedHtml(m, result) {
  const u = m.values_used, typed = result.values?.evidence?.typed?.length > 0;
  const county = u.source === "county_workbook"
    ? `<b>${safe(u.label)}</b>, ${safe(fromWords(u).replace(/^the /, ""))}${u.aquifer ? ` (${safe(u.aquifer)}, method ${safe(u.method ?? NA)})` : ""}.${u.sources?.length ? ` Sources: ${safe(u.sources.map((s) => s.name).join(", "))}.` : ""}`
    : `<b>the statewide map</b>: its 10th percentile, median and 90th percentile here. The county values have no row that fits this well${u.county ? ` in ${safe(countyLabel(u.county))}` : ""}.`;
  const map = `the statewide map, data of ${safe(longDate(u.grid_built ?? result.meta?.data_date))}`;
  // Which run the big number follows (js/site/lead.js): the county central value where a county row fits and no value was typed.
  const big = typed ? `Big number${rangeless(result) ? "" : " and likely range"}: the values you typed. The statewide map's own run is not shown here.`
    : u.source === "county_workbook" ? `The big number, its range and the drawings follow the central value. The second answer is ${map}.`
    : `Big number and likely range: ${map}.`;
  return `<section class="used" aria-label="Values used"><h3>Values used</h3>
    <p>${cap(lowTSaid(m))}, central value, range, evidence rating and site test: ${county}</p>
    <p>${big}</p>
    <p class="ver">Values ${safe(u.values_version ?? NA)}. Engine ${safe(u.engine_version ?? result.meta?.engine_version ?? NA)}.</p>
    <p><button class="plain" type="button" data-how="county">Method notes</button></p></section>`;
}

/** One line for screen readers. */
export function spokenCases(m) {
  return `By the DNR county workbook's method, ${lowTSaid(m)} ${ft(m.worst.drop_ft_at_check)}, central value ${ft(m.central.drop_ft_at_check)} ${where(m)}. Site test ${m.site_test.needed ? "called for" : "not called for"} by these rules.`;
}
