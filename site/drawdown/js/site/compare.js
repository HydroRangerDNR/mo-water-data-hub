// The pinned result and the present one, number beside number.
import { whole, feet, range, plural, rounded, mileWords, safe } from "../lib/format.js";
import { readCurve, curveOf } from "./block.js";
import { twoAnswers } from "./findings.js";

const most = (r) => (r.closest?.drop?.p50 ?? Math.max(0, ...r.neighbors.filter((n) => n.drop).map((n) => n.drop.p50)));

/** A small table: what was asked, then what came out. Rows that differ are set in bold. */
export function compareTable(pinned, { result, scenario, checkMile }) {
  const at = (r, key) => { const c = curveOf(r); return readCurve(c.mi, c[key], checkMile); }, a = { s: pinned.scenario, r: pinned.result }, b = { s: scenario, r: result }, limit = scenario.limit_ft;
  const all = (r) => ({ p10: at(r, "p10"), p50: at(r, "p50"), p90: at(r, "p90") }), both = (r) => twoAnswers(r, checkMile, all(r));      // both = the two answers where sources disagree
  const over = (r) => r.neighbors.filter((n) => n.drop && n.drop.p50 > limit).length, moved = Math.hypot(a.s.lat - b.s.lat, a.s.lon - b.s.lon) > 0.002;
  const rows = [["Place", moved, ({ r }) => `${safe(r.place.county)} County`], ["Gallons a day", 1, ({ s }) => rounded(s.rate_gpd)], ["Days", 1, ({ s }) => whole(s.days)], ["Well depth", 1, ({ s }) => `${whole(s.depth_ft)} ft`],
    [`Drop, ${mileWords(checkMile)} away`, 1, ({ r }) => { const b = both(r); return `${feet(at(r, "p50"))}${b ? ` or ${feet(b.p50)}` : ""} ft`.replace(/less than/g, "under"); }], ["Likely range", 1, ({ r }) => range(both(r)?.span ?? all(r)).replace(/ ft$/, "")], ["Hardest-hit well", 1, ({ r }) => (r.counts.reached ? `${feet(most(r))} ft`.replace("less than", "under") : "none reached")], [`Over ${limit} ft`, 1, ({ r }) => plural(over(r), "well")]];
  const same = JSON.stringify([a.s, a.r.scenario?.lat]) === JSON.stringify([b.s, b.r.scenario?.lat]);
  return `${same ? '<p class="soft">Pinned. Change the sentence, and both sets of numbers show here.</p>' : ""}<table class="pair"><thead><tr><th scope="col"><span class="hide">Number</span></th><th scope="col"><i></i>Pinned</th><th scope="col">Now</th></tr></thead><tbody>${rows.filter((r) => r[1]).map(([name, , say]) => { const x = say(a), y = say(b); return `<tr class="${x === y ? "" : "differs"}"><th scope="row">${name}</th><td>${x}</td><td>${y}</td></tr>`; }).join("")}</tbody></table>`;
}
