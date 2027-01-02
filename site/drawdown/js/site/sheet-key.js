// The layer key beside the map. Each row names a mark and turns it on or off.
import { wellIcon, EDGES } from "../lib/symbols.js";
import { whole, safe } from "../lib/format.js";
import { keyOf } from "./sheet-plan.js";
import { SPANS } from "./sheet-math.js";

const ROWS = [["public_supply", "Public supply", "public_supply", 14], ["high_yield", "High-yield", "high_yield", 14], ["observation", "Observation", "observation", 14], ["home_deep", "Home wells over 400 ft", "domestic", 13], ["home_shallow", "Home wells, 400 ft or less", "domestic", 9], ["other", "Other", "other", 13]];
const RING = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.500" fill="none" stroke="#1F1B33" stroke-width="1.6" stroke-dasharray="3 2.500"/></svg>';
const ZONE = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7.500" fill="#FBDD93"/><circle cx="8" cy="8" r="4.500" fill="#F2A900"/></svg>';

/** The whole key as HTML. */
export function keyHtml(s, wells, off, g, look, lines) {
  const count = {}; let other = 0; for (const n of wells) { count[keyOf(n)] = (count[keyOf(n)] ?? 0) + 1; if (!n.drop) other++; }
  const row = (key, icon, name, n) => `<label><input type="checkbox" name="${key}" data-key="${key}"${off.has(key) ? "" : " checked"}><i>${icon}</i><span>${name}</span>${n === undefined ? "" : `<b>${whole(n)}</b>`}</label>`;
  const unknown = wells.some((n) => n.kind === "domestic" && !n.depth_ft), kinds = ROWS.filter(([k]) => count[k]).map(([k, name, mark, px]) => row(k, wellIcon(mark, "#0B3FB8", px), k === "home_shallow" && unknown ? "Home wells, 400 ft or less or not known" : name, count[k])).join(""), o = s.scenario.others[0];
  return `<fieldset><legend>Wells within ${s.scenario.radius_mi} miles</legend>${kinds || "<p>None on record.</p>"}${other ? row("other_rock", wellIcon("domestic", "#FFFFFF", 13), "White: other aquifer, or not reached", other) : ""}</fieldset>
<fieldset><legend>On the map</legend>${row("zones", ZONE, "Feet water drops")}${row("rings", RING, "Distance rings")}${lines.length ? row("edges", lines.some((l) => l.kind === "river") ? EDGES.river.icon.replace('width="26"', 'width="18"') : EDGES.wall.icon.replace('width="26"', 'width="18"'), lines.some((l) => l.kind === "river") ? "River and valley walls" : "Valley walls") : ""}</fieldset>
<fieldset class="spans"><legend>Show each way</legend><div>${SPANS.map((q) => `<label><input type="radio" name="span" value="${q.half}" data-key="span${q.half}"${Math.abs(g.half - q.half) < 0.01 ? " checked" : ""}><span>${q.label.replace(/ miles?/, "")}</span></label>`).join("")}<em>miles</em></div></fieldset>
${lines.length ? `<p class="ways"><button type="button" class="plain" data-key="along">Cut along the valley</button> <button type="button" class="plain" data-key="across">Cut across it</button></p>` : ""}${o ? `<p class="second"><label>Second well pumps <input type="text" inputmode="numeric" name="rate2" value="${whole(o.rate_gpd)}" size="9" data-key="rate2"></label> gal a day <button type="button" class="plain" data-key="drop">Remove it</button>${look.rateSaid ? ` <span class="oops" role="alert">${safe(look.rateSaid)}</span>` : ""}</p>` : `<button type="button" class="plain add" data-key="add" aria-pressed="${look.placing}">${look.placing ? "Click the map to place it" : "Add a second pumping well"}</button>`}`;
}
