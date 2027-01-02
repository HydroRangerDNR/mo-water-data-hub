// The two findings that sit right under the big number: the neighbor with the largest drop, and a drop that peaks after the pump stops.
import { feet, range, whole, mileWords, plural, safe } from "../lib/format.js";
import { wellKind } from "../lib/symbols.js";

/** Said once on the screen, where the cases are first named by their T. */
export const T_MEANS = "T is how easily water moves through the ground";

/** True when every rock value is the reader's own: each is then one number, with no low and no high (engine/values.js). An amount the engine refused can come without values. */
export const allTyped = ({ values: v }) => Boolean(v?.evidence.typed.length) && [v.T, v.S, v.leakance].every((r) => !r || r.p10 === r.p90);
/**
 * True where there is no range to give: every rock value is the reader's own, and the low and the high come out the same, or are
 * printed the same ("15 to 15 ft"). Beside a river they can differ, as the riverbed is not the reader's. span = { p10, p90 }.
 */
export const noRange = (result, span) => allTyped(result) && (span.p90 - span.p10 <= span.p90 * 0.002 || (span.p90 >= 0.01 && feet(span.p10) === feet(span.p90)));
/** True when that is so at every ring where a drop can be read: the drawings then leave out the line of the high end, and the tables their column. */
export const rangeless = (result) => allTyped(result) && result.rings.every((r) => r.p90 < 0.01 || noRange(result, r));
/** A neighbor's range in brackets, to stand after its drop: " (0.9 to 8.3)", or nothing where there is none to give. */
export const spanNote = (result, drop) => (noRange(result, drop) ? "" : ` (${range(drop).replace(" ft", "")})`);

/**
 * The neighbors with a drop, in the order every view names the hardest-hit well by: the one that loses the most on the day
 * shown comes first. dropOf(n) is that day's drop. The engine names no well that is only roughly placed close by, or that
 * stands on the pump's own spot (result.closest). Such a well drops more than the one it names, and comes last here too.
 */
export function hardestFirst(result, dropOf) {
  const named = result.closest?.drop.p50 ?? Infinity, passedOver = (n) => n.drop.p50 > named;
  return result.neighbors.filter((n) => n.drop).sort((a, b) => passedOver(a) - passedOver(b) || dropOf(b) - dropOf(a) || a.dist_mi - b.dist_mi);
}

/** The neighbor with the largest drop, on the last day of pumping or on the day the film shows. */
function worst(result, days) {
  if (!days && result.closest) return { ...result.closest };
  const dropOf = (n) => (days ? days.get(n.id) ?? 0 : n.drop.p50), list = hardestFirst(result, dropOf); if (!list.length) return null;
  const n = list[0], limit = result.scenario.limit_ft;
  return { ...n, drop: days ? { p50: dropOf(n) } : n.drop, over: list.filter((q) => dropOf(q) > limit).length, reached: list.length };
}

/**
 * One or two short sentences: which well, how far, how much, and how many drop more than the reader's own number.
 * by: a few words set in front of the sentences that give a drop, naming the run they come from ("By the statewide map."),
 * for when the big number follows another run (js/site/lead.js).
 */
export function hardestHit(result, days, day, ended, by = "") {
  const out = hardestHitWords(result, days, day, ended), left = result.closest?.left_out ?? 0;
  if (left) out.html += ` ${plural(left, "well")} with a rough location or at this very spot ${left === 1 ? "is" : "are"} not used for the hardest hit.`;
  return by && out.id ? { ...out, html: `<span class="by">${safe(by)}</span> ${out.html}` } : out;
}
function hardestHitWords(result, days, day, ended) {
  const w = worst(result, days), { counts } = result, limit = result.scenario.limit_ft;
  if (!w) return { html: counts.total === 0 ? "No wells are on record within 5 miles." : counts.same_aquifer ? "The river or the edge of the aquifer cuts off every well on record in this aquifer." : `${counts.total === 1 ? "The one well" : `None of the ${whole(counts.total)} wells`} on record within 5 miles ${counts.total === 1 ? "does not draw" : "draws"} from this aquifer.` };
  if (w.drop.p50 < 0.01) return { id: w.id, html: `No neighbor on record drops as much as 0.01 ft${ended ? "" : ` on day ${Math.round(day)}`}.` };
  const name = w.name ? safe(w.name) : wellKind(w.kind).name.toLowerCase(), who = `<a class="plain" href="#well" data-well>${w.name ? name : `a ${name}`}</a>`;
  if (ended && result.closest?.text) {            // the engine's own sentence, with the well's name made a link to it
    const plain = safe(noRange(result, w.drop) ? result.closest.text.replace(/ \([^()]* to [^()]*\)(?=\.)/, "") : result.closest.text), cut = plain.search(/[^.]*\.$/), label = w.name ? name : `a ${name}`, last = plain.slice(cut);
    return { id: w.id, html: (plain.slice(0, cut) + (w.over ? ` <em>${last.trim()}</em>` : last)).replace(label, `<a class="plain" href="#well" data-well>${label}</a>`) };
  }
  const many = w.over ? `<em>${w.reached === 1 ? `That is more than ${limit} ft.` : `${w.over === 1 ? "One" : whole(w.over)} of ${whole(w.reached)} wells ${w.over === 1 ? "drops" : "drop"} more than ${limit} ft.`}</em>` : w.reached === 1 ? `It does not drop more than ${limit} ft.` : `None of the ${whole(w.reached)} wells reached drops more than ${limit} ft.`;
  return { id: w.id, html: `Hardest-hit well on record: ${who}, ${mileWords(+w.dist_mi.toFixed(1) || 0.1)} away, ${ended ? "drops" : "is down"} <b>${feet(w.drop.p50)} ft</b>${ended ? spanNote(result, w.drop) : ""}. ${many}` };
}

/** The engine's own sentence on the wells its largest amount does not count, or "" where it counts them all. */
export const notCounted = ({ solve }) => (solve.left_out.length ? solve.sentence.slice(solve.sentence.lastIndexOf(". ") + 2) : "");

/** Said only when the water keeps falling after the pump stops and ends up more than 5 percent lower. */
export function peakLine(result, mile, now) {
  const p = result.peak; if (p?.text && Math.abs(p.at_mi - mile) < 0.001) return p.text;
  if (!p || Math.abs((p.at_mi ?? mile) - mile) > 0.001 || p.day <= result.scenario.days || p.p50 < 0.05 || p.p50 <= now * 1.05) return "";
  return `It keeps falling after the pump stops, to ${feet(p.p50)} ft on day ${whole(p.day)}.`;
}

/** A refused amount as something the block can draw: the same ground and wells, with the water at rest. */
export function standStill(result, site) {
  const flat = [0.05, 10.4], none = flat.map(() => 0), rings = [0.25, 0.5, 1, 2, 5, 10].map((mi) => ({ mi, p10: 0, p50: 0, p90: 0 }));
  const neighbors = site.wells.filter((w) => w.dist_mi <= result.scenario.radius_mi).map((w) => ({ ...w, room_ft: w.depth_ft !== null && w.water_ft !== null && w.depth_ft > w.water_ft ? w.depth_ft - w.water_ft : null, drop: null, why_not: "Not estimated: no drop is given for this amount." })), by_kind = {};
  for (const n of neighbors) by_kind[n.kind] = (by_kind[n.kind] ?? 0) + 1;
  return { ...result, still: true, profile: { mi: flat, p10: none, p50: none, p90: none, bearing_deg: 90 }, rings, neighbors, counts: { total: neighbors.length, reached: 0, same_aquifer: 0, over_limit_p50: 0, by_kind } };
}

/** Where well tests and the USGS model disagree: both numbers, same size, each with its source, and the range that covers both. */
export function twoAnswers(result, mile, first) {
  const s = result.second_answer; if (!s) return null;
  let there = Math.abs((s.at_mi ?? 1) - mile) < 0.001 ? s.here : s.rings.find((r) => Math.abs(r.mi - mile) < 0.001); if (!there) return null;
  const show = (v) => (v < 0.01 ? "&lt;0.01" : feet(v)), long = [first.p50, there.p50].some((v) => v < 0.01 || feet(v).length > 3);
  return { html: `<span class="pairs${long ? " long" : ""}"><span><strong>${show(first.p50)}<small>ft</small></strong> <i>by well tests</i></span><span><strong>${show(there.p50)}<small>ft</small></strong> <i>by the USGS model's rock values</i></span></span>`,
    span: { p10: Math.min(first.p10, there.p10), p90: Math.max(first.p90, there.p90) }, p50: there.p50, alike: Math.abs(first.p50 - there.p50) <= Math.max(first.p50, there.p50) * 0.1, spoken: `${feet(first.p50)} feet by well tests, or ${feet(there.p50)} feet by the USGS model's rock values` };
}
