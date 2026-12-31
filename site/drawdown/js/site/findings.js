// The two findings that sit right under the big number: the neighbor with the largest drop, and a drop that peaks after the pump stops.
import { feet, range, whole, mileWords, safe } from "../lib/format.js";
import { wellKind } from "../lib/symbols.js";

/** The neighbor with the largest drop, on the last day of pumping or on the day the film shows. */
function worst(result, days) {
  if (!days && result.closest) return { ...result.closest };
  const list = result.neighbors.filter((n) => n.drop); if (!list.length) return null;
  const dropOf = (n) => (days ? days.get(n.id) ?? 0 : n.drop.p50), n = list.reduce((a, b) => (dropOf(b) > dropOf(a) ? b : a)), limit = result.scenario.limit_ft;
  return { ...n, drop: days ? { p50: dropOf(n) } : n.drop, over: list.filter((q) => dropOf(q) > limit).length, reached: list.length };
}

/**
 * One or two short sentences: which well, how far, how much, and how many drop more than the reader's own number.
 * by: a few words set in front of the sentences that give a drop, naming the run they come from ("By the statewide map."),
 * for when the big number follows another run (js/site/lead.js).
 */
export function hardestHit(result, days, day, ended, by = "") {
  const out = hardestHitWords(result, days, day, ended);
  return by && out.id ? { ...out, html: `<span class="by">${safe(by)}</span> ${out.html}` } : out;
}
function hardestHitWords(result, days, day, ended) {
  const w = worst(result, days), { counts } = result, limit = result.scenario.limit_ft;
  if (!w) return { html: counts.total === 0 ? "No wells are on record within 5 miles." : counts.same_aquifer ? "The river or the edge of the aquifer cuts off every well on record in this aquifer." : `${counts.total === 1 ? "The one well" : `None of the ${whole(counts.total)} wells`} on record within 5 miles ${counts.total === 1 ? "does not draw" : "draws"} from this aquifer.` };
  if (w.drop.p50 < 0.01) return { id: w.id, html: `No neighbor on record drops as much as 0.01 ft${ended ? "" : ` on day ${Math.round(day)}`}.` };
  const name = w.name ? safe(w.name) : wellKind(w.kind).name.toLowerCase(), who = `<a class="plain" href="#well" data-well>${w.name ? name : `a ${name}`}</a>`;
  if (ended && result.closest?.text) {            // the engine's own sentence, with the well's name made a link to it
    const plain = safe(result.closest.text), cut = plain.search(/[^.]*\.$/), label = w.name ? name : `a ${name}`, last = plain.slice(cut);
    return { id: w.id, html: (plain.slice(0, cut) + (w.over ? ` <em>${last.trim()}</em>` : last)).replace(label, `<a class="plain" href="#well" data-well>${label}</a>`) };
  }
  const many = w.over ? `<em>${w.reached === 1 ? `That is more than ${limit} ft.` : `${w.over === 1 ? "One" : whole(w.over)} of ${whole(w.reached)} wells ${w.over === 1 ? "drops" : "drop"} more than ${limit} ft.`}</em>` : w.reached === 1 ? `It does not drop more than ${limit} ft.` : `None of the ${whole(w.reached)} wells reached drops more than ${limit} ft.`;
  return { id: w.id, html: `Hardest-hit well on record: ${who}, ${mileWords(+w.dist_mi.toFixed(1) || 0.1)} away, ${ended ? "drops" : "is down"} <b>${feet(w.drop.p50)} ft</b>${ended ? ` (${range(w.drop).replace(" ft", "")})` : ""}. ${many}` };
}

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
