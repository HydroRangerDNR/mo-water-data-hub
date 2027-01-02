// "Change more": the parts of the scenario most people leave alone, still written as sentences.
import { whole, value, bearingWord, miles, safe } from "../lib/format.js";
import { milesBetween, placeAlong } from "../../engine/site.js";
import { readNumber, KIND_OF } from "../lib/units.js";
import { leadOf } from "./lead.js";

const WAYS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];

export function mountMore(form, button, { store, go }) {
  const open = (on) => { form.hidden = !on; button.setAttribute("aria-expanded", on); button.textContent = on ? "Close" : "Change more"; if (on) { paint(true); form.querySelector("input").focus(); } };
  button.addEventListener("click", () => open(form.hidden)); form.addEventListener("submit", (e) => e.preventDefault());
  form.addEventListener("keydown", (e) => { if (e.key === "Escape") { open(false); button.focus(); } });
  const box = (name, v, label, wide = 6, hint = "") => `<input name="${name}" type="text" inputmode="decimal" autocomplete="off" aria-label="${label}" value="${v ?? ""}" placeholder="${hint}" style="width:${wide}ch">`;
  const reset = (key, text) => `<button type="button" class="plain" data-reset="${key}">${text}</button>`;
  let made = "", ours = null; const said = {};       // said = what was done with an odd entry, by field
  const says = (...names) => names.filter((n) => said[n]).map((n) => ` <span class="oops" role="alert">${safe(said[n])}</span>`).join("");
  /** Writes the sentences again when the values behind them change, but never under the user's hands. */
  function paint(force) {
    const { scenario: s, result: r } = store.get(), key = JSON.stringify([s, r?.well?.open_from_ft, r?.place?.bedrock_ft, r?.values?.T?.p50, leadOf(r)?.central.T, r?.method?.boundaries?.length]); if (form.hidden || (!force && (key === made || form.contains(document.activeElement)))) return; made = key;
    const w = r?.well, v = r?.values, edge = r?.method?.boundaries?.length || s.river === "off" || s.walls === "off", o = s.others[0], away = o ? milesBetween(s, o) : 1, turn = o ? (Math.atan2((o.lon - s.lon) * Math.cos(s.lat * Math.PI / 180), o.lat - s.lat) * 180 / Math.PI + 360) % 360 : 90;
    // The gray numbers are the values the big number is worked out with: the county workbook's where its row leads (lead.js), else the statewide map's.
    const lead = leadOf(r), gray = lead ? { T: lead.central.T, S: lead.central.S, leakance: lead.central.leakance ?? 0 } : v && { T: v.T.p50, S: v.S.p50, leakance: v.leakance?.p50 };
    form.innerHTML = `<p>The well is at ${box("where", `${s.lat}, ${s.lon}`, "Latitude and longitude", 19)}${says("where")}</p>
      <p>Cased to ${box("casing_ft", s.casing_ft, "Casing depth in feet", 6, w ? whole(w.open_from_ft) : "")} feet${s.casing_ft !== null ? ` ${reset("casing_ft", "Use our estimate")}` : ' <span class="soft">(our estimate)</span>'}${says("casing_ft")}</p>
      <p>Bedrock starts at ${box("bedrock_ft", s.bedrock_ft, "Depth to bedrock in feet", 6, whole(r?.place?.bedrock_ft ?? 0))} feet${s.bedrock_ft !== null ? ` ${reset("bedrock_ft", "Use the map")}` : ' <span class="soft">(from the map)</span>'}${says("bedrock_ft")}</p>
      ${edge ? `<p>The river is <span class="either"><button type="button" data-river="auto" aria-pressed="${s.river !== "off"}">counted</button><button type="button" data-river="off" aria-pressed="${s.river === "off"}">left out</button></span></p><p>The valley walls are <span class="either"><button type="button" data-walls="auto" aria-pressed="${s.walls !== "off"}">counted</button><button type="button" data-walls="off" aria-pressed="${s.walls === "off"}">left out</button></span></p>` : ""}
      <p>${o ? `A second well pumps ${box("o_rate", whole(o.rate_gpd), "Second well, gallons a day", 10)} gallons a day, ${box("o_mi", +away.toFixed(2), "Miles to the second well", 5)} miles <select name="o_dir" aria-label="Direction to the second well">${WAYS.map((d) => `<option${bearingWord(turn) === d ? " selected" : ""}>${d}</option>`).join("")}</select> ${reset("others", "Remove it")}${says("o_rate", "o_mi")}` : '<button type="button" class="plain" data-add="1">Add a second pumping well</button>'}</p>
      <p>A test at this site found water moves at ${box("T_override", s.T_override === null ? "" : value(s.T_override), "Transmissivity from a site test, square feet a day", 8, gray ? value(gray.T) : "")} ft² a day (T), storage is ${box("S_override", s.S_override ?? "", "Storage from a site test", 8, gray ? value(gray.S) : "")} (S)${v?.leakance || s.leakance_override !== null ? `, and leakage is ${box("leakance_override", s.leakance_override ?? "", "Leakance from a site test, per day", 11, v?.leakance ? value(gray.leakance) : "")} a day` : ""}. ${["T_override", "S_override", "leakance_override"].some((k) => s[k] !== null) ? reset("site", "Use the mapped values") : `<span class="soft">${lead ? "Gray numbers are the DNR county workbook's, which the big number uses. Once you type one, the statewide map gives the others." : "Gray numbers are ours."}</span>`}${says("T_override", "S_override", "leakance_override")}</p>`;
  }
  /** Writes the form again and puts the keyboard back where it belongs. */
  const again = (focus) => setTimeout(() => {
    const now = form.contains(document.activeElement) ? document.activeElement : null, tag = now && (now.name ? `[name=${now.name}]` : ["reset", "add", "river", "walls"].filter((k) => now.dataset[k]).map((k) => `[data-${k}="${now.dataset[k]}"]`)[0]);
    paint(true); if (focus || tag) form.querySelector(focus || tag)?.focus();
  }, 60);
  form.addEventListener("change", (e) => {
    const { name, value: text } = e.target, { scenario: s, result: r } = store.get(), o = s.others[0]; for (const k in said) delete said[k];          // what was said of an earlier entry goes, in every box
    if (s.S_override === null && r?.values) ours = r.values.S;
    if (name === "where") {
      const m = text.match(/(-?\d+\.?\d*)[°NnSs,\s]+(-?\d+\.?\d*)/); let [a, b] = m ? [+m[1], +m[2]] : [NaN, NaN]; if (a < 0 || a > 60) [a, b] = [b, a];
      if (m && a > 34 && a < 43) go("site", { lat: a, lon: -Math.abs(b) }); else said.where = `Not understood: ${text.slice(0, 24) || "empty"}. Type latitude, then longitude: 38.02, -94.29`;
    } else if (name === "o_dir" && o) store.change({ others: [{ ...o, ...spotFor(s, milesBetween(s, o), WAYS.indexOf(text)) }] });
    else if ((name === "o_mi" || name === "o_rate") && o) {
      const got = readNumber(text, name === "o_mi" ? "miles" : "rate"); if (got.note) said[name] = got.note;
      if (got.value !== null) store.change({ others: [name === "o_rate" ? { ...o, rate_gpd: got.value } : { ...o, ...spotFor(s, got.value, WAYS.indexOf(form.elements.o_dir.value)) }] });
    } else if (name) {
      if (text.trim() === "") store.change({ [name]: null });
      else {
        const got = readNumber(text, KIND_OF[name]); let note = got.note;
        if (got.tooBig && ours) note = `Storage above 0.4 is more water than sand or rock can hold. Here it is usually ${value(ours.p10)} to ${value(ours.p90)}. Nothing was changed.`;
        if (name === "casing_ft" && got.value !== null && got.value >= s.depth_ft) { said[name] = `The casing must end above the bottom of the well, ${whole(s.depth_ft)} ft. Nothing was changed.`; return again(); }
        if (note) said[name] = note; if (got.value !== null) store.change({ [name]: got.value });
      }
    }
    again();
  });
  /** Where the second well stands: so many miles in one of the eight directions. */
  const spotFor = (s, mi, way) => { const at = placeAlong(s, Math.max(0.05, mi), Math.max(0, way) * 45); return { lat: +at.lat.toFixed(5), lon: +at.lon.toFixed(5) }; };
  form.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return; const { scenario: s } = store.get(), what = b.dataset.reset; let focus = null;
    if (what === "site") { store.change({ T_override: null, S_override: null, leakance_override: null }); focus = "[name=T_override]"; } else if (what === "others") { store.change({ others: [] }); focus = "[data-add]"; } else if (what) { store.change({ [what]: null }); focus = `[name=${what}]`; }
    else if (b.dataset.river) { store.change({ river: b.dataset.river }); focus = `[data-river=${b.dataset.river}]`; } else if (b.dataset.walls) { store.change({ walls: b.dataset.walls }); focus = `[data-walls=${b.dataset.walls}]`; }
    else if (b.dataset.add) { store.change({ others: [{ ...spotFor(s, 1, 6), rate_gpd: s.rate_gpd, depth_ft: null, label: "Second well" }] }); focus = "[name=o_rate]"; }
    for (const k in said) delete said[k]; again(focus);
  });
  return { paint };
}
