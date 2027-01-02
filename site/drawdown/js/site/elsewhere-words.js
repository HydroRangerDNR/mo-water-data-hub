// The sentences and tables of "Would another spot pull less from the neighbors?" Facts only: lowest, highest, how many.
import { feet, range, miles, plural, whole, bearingWord, directionWord, safe } from "../lib/format.js";
import { ROCKS } from "../lib/rocks.js";
import { wellKind } from "../lib/symbols.js";
import { passing } from "../../engine/elsewhere.js";
import { riverName } from "./deeper-common.js";

const ft = (v) => (v < 0.01 ? "under 0.01 ft" : `${feet(v)} ft`), number = (v) => String(+(+v).toFixed(1));
/** The aquifer a well pumps, as it reads inside a sentence. */
export const aquifer = (r) => (["OZ", "STF"].includes(r.group) ? `the ${r.group_name}` : ROCKS[r.unit]?.say ?? "an aquifer");
const Upper = (text) => text[0].toUpperCase() + text.slice(1);
/** Where a spot is, seen from the reader's well. */
export const place = (r) => (r.mi ? `${miles(r.mi)} mile${r.mi >= 0.95 && r.mi < 1.05 ? "" : "s"} ${bearingWord(r.bearing_deg)}` : "Your spot");
/** "no neighbor drops more than 10 ft" or "3 neighbors drop more than 10 ft". */
export function past(r, limit) { const n = passing(r, limit); return n === 0 ? `no neighbor drops more than ${number(limit)} ft` : `${plural(n, "neighbor")} ${n === 1 ? "drops" : "drop"} more than ${number(limit)} ft`; }

/** Can one well make the amount, in a few words. */
export function canMake(r) {
  if (!r.verdict) return "Not worked out";
  if (r.verdict !== "no") return r.verdict === "yes" ? "One well can make it" : "One well may make it";
  return r.wells_needed ? `One well cannot make it: ${r.more_wells ? `more than ${r.wells_needed} wells` : `about ${plural(r.wells_needed, "well")}`}` : "One well cannot make it";
}

/** The one plain answer. s = sumUp(rows), here = the reader's own spot. */
export function answer(s, here, reach, limit) {
  const all = `${plural(s.tried, "spot")} within ${reach} miles`, said = [];
  if (!s.ranked) said.push(`None of the ${all} has a neighbor on record in the aquifer the well would pump, so a drop to compare is not available.`, s.never_one ? "One well cannot make this amount at any of them." : "");
  else {
    const lead = s.by_groups ? `One well cannot make this amount at any of the ${all}. With a group of wells, the drop at the hardest-hit neighbor` : s.ranked === s.tried ? `Of ${all}, the drop at the hardest-hit neighbor` : `At ${whole(s.ranked)} of ${all}, one well can or may make the amount and has a neighbor on record. There the drop at the hardest-hit neighbor`;
    said.push(s.small === s.ranked ? `${lead} is <b>under 0.01 ft</b>, too small to measure.` : `${lead} runs from <b>${ft(s.low.drop.p50).replace(/ ft$/, "")} to ${ft(s.high.drop.p50)}</b>.`);
    if (s.small > 1) said.push(`${s.small === s.ranked ? "The nearest" : `${whole(s.small)} of them are under 0.01 ft, too small to measure. The nearest of those`} is ${place(s.low)}, in ${aquifer(s.low)}, where ${past(s.low, limit)}.`);
    else said.push(`The lowest is ${place(s.low)}, in ${aquifer(s.low)}: <b>${ft(s.low.drop.p50)}</b>, and ${past(s.low, limit)}.`);
  }
  if (s.ranked && s.low.others > s.low.reached) said.push(`That counts ${plural(s.low.reached, "well")} in the same aquifer; ${plural(s.low.others, "well")} in other aquifers nearby ${s.low.others === 1 ? "is" : "are"} not compared.`);
  if (here?.drop) said.push(here.verdict === "no" ? `At your spot one well cannot make the amount; ${here.more_wells ? `${here.wells_needed} wells` : `about ${plural(here.wells_needed, "well")}`} together lower the hardest-hit neighbor by ${ft(here.drop.p50)}.` : `At your spot it is <b>${ft(here.drop.p50)}</b>.`);
  else if (here && s.ranked) said.push(here.state === "no_neighbor" ? "Your spot has no neighbor on record in the aquifer your well pumps." : "Your spot has no answer yet.");
  return said.filter(Boolean).join(" ");
}

/** Every spot the answer leaves out, counted by reason. */
export function leftOut(s) {
  const parts = [[s.cannot, "one well cannot make the amount, so the drop shown is from a group of wells"], [s.none, "no well on record draws from the aquifer the new well would pump, so there is no neighbor to compare"], [s.outside, "outside Missouri"], [s.crowded, "no clear ground among the wells on record"], [s.no_answer, "no answer from the tool"]].filter(([n]) => n);
  const salty = s.salty ? `<p class="els-rest">Salty water is mapped in the pumped aquifer at ${plural(s.salty, "spot")}.</p>` : "";
  return (parts.length && s.none < s.tried ? `<p class="els-rest">${s.ranked ? "Not in that range:" : "Why:"}</p><ul>${parts.map(([n, why]) => `<li><b>${whole(n)}</b> ${n === 1 ? "spot" : "spots"}: ${why}.</li>`).join("")}</ul>` : "") + salty;
}

/** The numbers of one spot, as rows of a list. */
export function numbers(r, ask) {
  if (!["ok", "no_neighbor"].includes(r.state)) return `<p>${safe(r.why)}</p>`;
  const row = (name, text, more = "") => `<div><dt>${name}</dt><dd>${text}${more ? `<small>${more}</small>` : ""}</dd></div>`, missed = r.same - r.reached, n = passing(r, ask.limit_ft);
  const hit = r.hit && `${r.hit.name ? safe(r.hit.name) : wellKind(r.hit.kind).name}, ${r.hit.dist_mi < 0.1 ? `${whole(r.hit.dist_mi * 5280)} ft` : `${miles(r.hit.dist_mi)} mile${r.hit.dist_mi >= 0.95 && r.hit.dist_mi < 1.05 ? "" : "s"}`} ${directionWord(r.hit.bearing)} of ${r.mi ? "the spot" : "your well"}`;
  return `<dl>${r.drop ? row("Hardest-hit neighbor", `<b class="els-big">${ft(r.drop.p50)}</b> lower`, `Likely range ${range(r.drop)}. ${hit}.`) : row("Hardest-hit neighbor", "None on record", `No well within ${ask.radius_mi} miles draws from this aquifer.`)}
${r.drop ? row(`Neighbors past ${number(ask.limit_ft)}&nbsp;ft`, `<b${n ? ' class="over"' : ""}>${whole(n)}</b> of ${whole(r.reached)}`, `Wells on record in the same aquifer, within ${ask.radius_mi} miles.${missed ? ` ${whole(missed)} more ${missed === 1 ? "is" : "are"} across the river or past the valley edge, where no drop is worked out.` : ""}${r.left_out ? ` ${whole(r.left_out)} very close or roughly placed ${r.left_out === 1 ? "well is" : "wells are"} not used for the hardest hit.` : ""}`) : ""}
${r.others ? row("Wells in other aquifers", whole(r.others), "Within the same distance. The method gives them no drop, though pumping can still lower them a little.") : ""}
${row("The well", `${whole(r.depth_ft)} ft deep`, `${Upper(aquifer(r))}. ${canMake(r)}.`)}
${r.stream ? row("Stream water", `${r.stream.share_pct} percent`, `of the pumping comes from ${safe(riverName(r.stream.name))} by the last day.`) : ""}
${r.salty ? row("Water quality", "Mapped as salty", "The state maps salty water in this aquifer here.") : ""}</dl>`;
}

/** The table under the map: your well, then one well in each other aquifer at the same place. */
export function hereTable(rows, ask) {
  return `<table class="els-table"><thead><tr><th scope="col">Aquifer at your spot</th><th scope="col">Hardest-hit neighbor</th><th scope="col">Past ${number(ask.limit_ft)} ft</th><th scope="col">One well</th><th><span class="hide">Action</span></th></tr></thead><tbody>${rows.map((r, i) => cells(r, ask, `<b>${i ? Upper(aquifer(r)) : "Your well"}</b><small>${i ? "" : `${Upper(aquifer(r))}, `}${r.depth_ft ? `${whole(r.depth_ft)} ft deep` : ""}${r.salty ? ", mapped as salty" : ""}</small>`, i && r.depth_ft ? `<button type="button" class="plain" data-well="${r.id}">Look at this well</button>` : "")).join("")}</tbody></table>`;
}
/** Every spot as a list, lowest drop first. */
export function spotTable(rows, ask) {
  const size = (r) => (r.drop ? r.drop.p50 : r.state === "no_neighbor" ? 1e6 : 1e7), list = [...rows].sort((a, b) => size(a) - size(b) || a.mi - b.mi);
  return `<table class="els-table"><thead><tr><th scope="col">Spot</th><th scope="col">Hardest-hit neighbor</th><th scope="col">Past ${number(ask.limit_ft)} ft</th><th scope="col">One well</th><th><span class="hide">Action</span></th></tr></thead><tbody>${list.map((r) => cells(r, ask, `<b>${Upper(place(r))}</b><small>${r.unit ? `${Upper(aquifer(r))}, ${whole(r.depth_ft)} ft deep${r.salty ? ", mapped as salty" : ""}` : ""}</small>`, `<button type="button" class="plain" data-show="${r.id}" aria-label="Show ${place(r)} on the map">Show</button>`)).join("")}</tbody></table>`;
}
function cells(r, ask, name, button) {
  const n = passing(r, ask.limit_ft), drop = r.drop ? `<b>${ft(r.drop.p50)}</b><small>${range(r.drop)}</small>` : r.state === "no_neighbor" ? "None on record" : `No answer<small>${safe(r.why)}</small>`;
  return `<tr><th scope="row">${name}</th><td data-name="Hardest hit">${drop}</td><td data-name="Past ${number(ask.limit_ft)} ft">${r.drop ? `<span${n ? ' class="over"' : ""}>${whole(n)}</span> of ${whole(r.reached)}` : ""}</td><td data-name="One well">${r.verdict ? canMake(r).replace(/^One well (.)/, (_, c) => c.toUpperCase()) : ""}</td><td>${button}</td></tr>`;
}

/** How neighbors are compared, and what the comparison leaves out. */
export function rules(s, ask, typed, reach) {
  return `<div><h3>How the spots are compared</h3><p>The hardest-hit neighbor is the well on record with the largest drop after ${plural(ask.days, "day")}, by the statewide map's best estimate. It must draw from the aquifer the new well pumps and stand within ${ask.radius_mi} miles of the spot. So each spot has its own neighbors. In one aquifer, a spot's number depends mostly on how far away its nearest neighbor stands.</p>
<p>No spot stands closer than 500 feet to a well on record, or a quarter mile where that well's location is rough. That is this comparison's own rule, not a state rule.${s.shifted ? ` ${plural(s.shifted, "spot was", "spots were")} shifted for it, by up to ${miles(s.most_shift_mi)} mile.` : " No spot had to be shifted."} Your spot stays where you put it.</p>
<p>Each well goes through the full aquifer a large well there would most likely use. The spots are ${String(+(reach / 4).toFixed(2))} mile${reach > 4 ? "s" : ""} apart, so a narrow band of river sand can fall between them. A shorter reach looks closer.${typed ? " Your typed rock values and second pumping well are left out at every spot, yours included." : ""}</p></div>
<div><h3>What this does not weigh</h3><ul><li>Who owns the land, what stands on it, or the cost. A spot can fall in a lake or on a street.</li><li>Water quality, apart from the mark for mapped salty water.</li><li>The river or stream a well takes water from. A spot in river sand shows that share.</li><li>Wells no one has recorded, and wells in other aquifers.</li><li>Whether one well can make the amount is shown for each spot. It comes from the formula and from yields on record, not from a test at the spot.</li></ul></div>`;
}
