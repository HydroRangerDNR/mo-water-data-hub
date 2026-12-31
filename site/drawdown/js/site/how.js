// "How we got this": the method, the rock values, both ranges, the comparisons, the cautions and the sources behind the answer.
import { whole, feet, feetShort, range, value, miles, safe, evidenceWord, oneWell, mileWords } from "../lib/format.js";
import { rockInk, INK } from "./engrave.js";
import { publicWords, scaleWords } from "./public-names.js";

const INPUT = { T: "How easily water moves", S: "Storage", leakance: "Leakage through the shale", riverbed: "Silt on the riverbed" };
/** The county values' name and version, from the values file the engine read (engine/values.js). */
const book = (w) => `${w.label ? w.label.charAt(0).toLowerCase() + w.label.slice(1) : "the DNR county workbook"}${w.values_version ? ` (values ${w.values_version})` : ""}`;
/** Puts shouted words from working notes in plain case. Agency names and report codes stay as they are. */
const calm = (text) => String(text ?? "").replace(/\b[A-Z]{4,}(?:\s+[A-Z]{2,})*\b|\bNO(?:\s+[A-Z]{2,})+\b/g, (m) => (/USGS|WRIR|NWIS|MODFLOW|DNR/.test(m) ? m : m.toLowerCase())).replace(/(^|[.:]\s+)([a-z])/g, (_, a, b) => a + (a.includes(":") ? b : b.toUpperCase()));
const NOTE = { "bedrock-column": "The rock layers", "bedrock-values": "How easily water moves through rock", "river-sand": "Sand and gravel along rivers", drift: "Glacial drift and buried valleys", bootheel: "The Bootheel", range: "The likely range", wells: "Wells on record", storage: "Storage", leaky: "Leaky aquifers", "usgs-model-test": "Tested against the USGS model", "river-edge": "Rivers and valley walls", riverbed: "Silt on the riverbed", thinning: "When the sand thins", "stream-share": "Water taken from a stream", workbook: "The county workbook" };

/** Which limit decides, in the engine's own words, and what happens to the water inside the well. */
function wellWords(cap) {
  const inside = cap.runs_dry ? "At this amount the water inside the pumping well falls to the bottom." : cap.drop_at_well_ft ? `Water inside the pumping well drops about ${feet(cap.drop_at_well_ft.p50)} ft (${range(cap.drop_at_well_ft)}) of the ${whole(cap.room_ft)} ft it can use.` : "";
  return `${safe(cap.sentence.replace(/^One well (can|may) make [^.]*? here\. /, ""))} ${inside}`;
}

/** Cautions to list. "Few tests" is left out where the two-source note already says it better. */
const notes = (r) => r.cautions.filter((c) => !(c.id === "few_tests" && r.second_answer));

export function mountHow(box, { store, go }) {
  box.addEventListener("click", (e) => { if (e.target === box || e.target.closest("[data-act=close]")) box.close(); const n = e.target.closest("[data-note]"); if (n) { e.preventDefault(); box.close(); go("notes", { id: n.dataset.note }); } });
  const row = (name, r, show) => (r ? `<tr><th scope="row">${name}</th><td>${show(r.p10)}</td><td class="best">${show(r.p50)}</td><td>${show(r.p90)}</td></tr>` : "");
  /** One value as a bar from low to high on a shared scale, for the comparisons. */
  function bars(list, most) { return list.map((c) => `<tr><th scope="row">${safe(c.label)}</th><td class="bar"><i style="width:${Math.max(0.6, 100 * Math.min(1, c.p50 / most))}%" class="${c.id === "answer" ? "ours" : ""}"></i></td><td class="${c.id === "answer" ? "best" : ""}">${feet(c.p50)}${c.p50 < 0.01 ? "" : " ft"}</td></tr>`).join(""); }
  function open(at) {
    const { result: r } = store.get(); if (!r?.ok) return;
    const v = r.values, w = r.workbook, cap = r.capacity, most = Math.max(...r.compare.map((c) => c.p50), 0.01), swing = Math.max(...r.sensitivity.map((s) => s.high_ft), 0.01), million = (x) => value(x * 1e6), site = ["T_override", "S_override", "leakance_override"].some((k) => r.scenario[k] !== null);
    // Engine sentences are shown with public names only (public-names.js), so the whole panel is read through it.
    box.innerHTML = publicWords(`<div class="panel-head"><h2 id="how-title">How we got this</h2><button class="line" data-act="close" autofocus>Close</button></div>
      <p class="lead">${safe(r.place.setting)}. ${safe(r.method.why)}</p>
      ${r.second_answer ? `<h3>Two sources disagree here</h3><p>${safe(r.second_answer.why)} The big numbers show both, and the likely range covers both. The block, the wells and the chart are drawn from the well tests.</p>` : ""}
      ${notes(r).length ? `<section id="how-cautions"><h3>Cautions here</h3><ul>${notes(r).map((c) => `<li>${safe(c.text)}</li>`).join("")}</ul></section>` : ""}
      <h3>The method</h3><p>${safe(r.method.name)}. Equation: ${safe(r.method.equation)}.</p>${r.method.boundaries.length ? `<p>Edges counted: ${r.method.boundaries.map((b) => `${safe(b.name)} ${miles(b.distance_ft / 5280)} mi away`).join(", ")}.</p>` : ""}${r.method.limits.length ? `<ul>${r.method.limits.map((t) => `<li>${safe(t)}</li>`).join("")}</ul>` : ""}
      <h3>The rock values</h3>${site ? "<p>Some values below are the site test numbers you entered.</p>" : ""}
      <table><thead><tr><th scope="col"><span class="hide">Value</span></th><td>Low</td><td>Best</td><td>High</td></tr></thead><tbody>
      ${row("How easily water moves between wells (transmissivity, ft² a day)", v.T, value)}${row("The same, at this one spot", v.T_spot, value)}${row("Water the aquifer gives up as levels fall (storage)", v.S, value)}${row("Leakage through the shale (leakance, millionths a day)", v.leakance, million)}</tbody></table>${v.range_note ? `<p>${safe(v.range_note)}</p>` : ""}
      <p class="soft">${safe(v.basis)}.</p>
      <h3>Two ranges</h3><p>Drops at a distance use the first line: an average over the rock between wells, which is known better than any one spot. The drop inside the pumping well uses the second line, because one hole can hit good rock or poor rock. The low and high leave out the lowest tenth and highest tenth of 400 runs.</p>
      <h3>Can one well make it?</h3><p><b>${oneWell(cap.verdict)}</b> ${wellWords(cap)}</p>
      ${r.method.river_states ? `<h3>The riverbed</h3><p>How open the riverbed is matters most beside a big river, so the range covers three states of it. Drop ${mileWords(r.method.river_states[0].at_mi)} away in each:</p><table class="bars"><tbody>${bars(r.method.river_states.map((q) => ({ ...q, id: q.id })), Math.max(...r.method.river_states.map((q) => q.p50), 0.01))}</tbody></table>${r.method.river_check ? `<p class="soft">${safe(r.method.river_check.text)}${r.method.river_check.link ? ` <a href="${r.method.river_check.link}" target="_blank" rel="noopener">${safe(r.method.river_check.title)}</a>` : ""}</p>` : ""}` : ""}
      <h3>Other ways to work it out</h3><p>Drop at 1 mile after ${whole(r.scenario.days)} days:</p><table class="bars"><tbody>${bars(r.compare, most)}</tbody></table>
      ${w ? `<h3>The county value beside ours</h3><p>From ${safe(book(w))}.</p><table><thead><tr><th scope="col">${safe(w.county)} County, ${safe(w.aquifer)}</th><td>Workbook</td><td>Here</td></tr></thead><tbody><tr><th scope="row">How easily water moves (ft² a day)</th><td>${value(w.T.central)}</td><td class="best">${value(v.T.p50)}</td></tr><tr><th scope="row">Storage</th><td>${value(w.S.central)}</td><td class="best">${value(v.S.p50)}</td></tr><tr><th scope="row">Drop at 1 mile</th><td>${feet(w.drop_1mi)} ft</td><td class="best">${feet(r.compare[0].p50)} ft</td></tr></tbody></table><p class="soft">The workbook's central values are used with one pumping well and no river or walls. Its evidence rating: ${safe(w.evidence)}. Its note: ${safe(calm(w.basis))}</p>` : ""}
      ${r.mgs_method ? `<h3 id="how-county">The DNR county workbook's method</h3><p>The worst case, the central value and its range, the evidence rating and the site test on this screen come from these runs. Method notes, in the engine's words:</p><ul>${r.mgs_method.notes.map((t) => `<li>${safe(t)}</li>`).join("")}</ul>` : ""}
      <h3>What moves the answer most</h3><p>Drop at 1 mile when one value alone goes from its low to its high:</p><table class="bars"><tbody>${r.sensitivity.map((s) => `<tr><th scope="row">${INPUT[s.input] ?? s.input}</th><td class="bar"><i class="ours" style="margin-left:${100 * s.low_ft / swing}%;width:${Math.max(1, 100 * (s.high_ft - s.low_ft) / swing)}%"></i></td><td>${feetShort(s.low_ft)} to ${feetShort(s.high_ft)}${s.high_ft < 0.01 ? "" : " ft"}</td></tr>`).join("")}</tbody></table>
      <h3>The rock at this spot</h3><ol class="stack"></ol>
      <h3>The evidence: ${evidenceWord(v.evidence)}</h3><p>${safe(v.evidence.why)} ${v.evidence.rated === false ? "" : safe(v.evidence.label) + ": "}${safe(scaleWords(v.evidence))}</p>${v.evidence.not_measured?.length ? `<p>${v.evidence.not_measured.map(safe).join(" ")}</p>` : ""}<ul>${v.sources.map((s) => `<li>${s.link ? `<a href="${s.link}" target="_blank" rel="noopener">${safe(s.text)}</a>` : safe(s.text)}</li>`).join("")}</ul>
      <p>Water level before pumping, ${whole(r.well.static_ft)} ft down: ${safe(r.well.static_note)} ${safe(r.well.casing_note ?? "")} ${safe(r.place.rough_note ?? "")}</p>
      <h3>Checks that ran</h3><ul class="checks">${r.checks.map((c) => `<li class="${c.ok ? "" : "look"}">${safe(c.text)}</li>`).join("")}</ul>
      <h3>How to read the block</h3><p>Land height, rock and wells share one scale; depth is drawn taller than distance. Drops are drawn deeper than the rock so they can be seen, by the amount printed under the block. The tip of the cone close to the well is drawn shorter so it stays inside the cut. Water inside each neighbor well is drawn at its true depth, with the part it loses in gold. The level before pumping is drawn flat, at the depth it stands at your well. Printed numbers are the true ones.</p>
      <h3>Read more</h3><ul>${r.notes.map((n) => `<li><a href="#/notes/${n}" data-note="${n}">${NOTE[n] ?? n.replace(/-/g, " ")}</a></li>`).join("")}</ul>`);
    box.querySelector(".stack").append(...r.column.map((l) => { const li = document.createElement("li"); li.innerHTML = `<svg class="sw" width="44" height="32" viewBox="0 0 44 32" aria-hidden="true"><rect x=".5" y=".5" width="43" height="31" fill="${rockInk(l.code).fill}" stroke="${INK}"/></svg><b>${safe(l.name)}</b><span>${whole(l.top_ft)} to ${whole(l.bot_ft)} ft. ${safe(publicWords(l.note))}</span>`; return li; }));
    if (!box.open) box.showModal(); box.scrollTop = 0; if (at) box.querySelector("#how-" + at)?.scrollIntoView();
  }
  return { open };
}
