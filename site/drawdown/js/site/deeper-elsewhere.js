// "Would another spot pull less from the neighbors?" The same well, tried at 60 spots around the reader's own and in the other aquifers under it.
// The numbers come from engine/elsewhere.js, in a worker so the page never freezes. Only "Look at this spot" moves the well.
import { spotsAround, sumUp, askOf, tryAll, REACHES } from "../../engine/elsewhere.js";
import { getFile, query } from "../store.js";
import { whole, plural } from "../lib/format.js";
import { makeSpots, keyOf } from "./elsewhere-map.js";
import { answer, leftOut, numbers, hereTable, spotTable, rules, place } from "./elsewhere-words.js";
import { caption } from "./deeper-common.js";

const PAGE = `
<div class="els">
  <div class="els-side">
    <p class="els-lead">The same amount for the same days, with the well moved to 60 spots around yours. At each spot its depth fits the rock there.</p>
    <form class="els-ask"><fieldset><legend>Try spots within</legend><div>${REACHES.map((mi) => `<label><input type="radio" name="reach" value="${mi}"><span>${mi}</span></label>`).join("")}<em>miles</em></div></fieldset>
      <button class="solid" data-do="go">Try other spots</button><button type="button" class="line" data-do="stop" hidden>Stop</button></form>
    <p class="els-stale" hidden></p>
    <div class="els-going" hidden><progress max="60" value="0" aria-label="Spots done"></progress><p></p></div>
    <div class="els-answer" hidden></div>
    <section class="els-spot" aria-label="The spot you picked" hidden></section>
  </div>
  <figure class="els-right" hidden><div class="els-map"></div><div class="els-keyspot"></div><figcaption></figcaption></figure>
  <div class="els-below" hidden></div>
  <p class="hide" aria-live="polite"></p>
</div>`;

export function mount(el, { store }) {
  el.innerHTML = PAGE; const $ = (q) => el.querySelector(q), side = { go: $("[data-do=go]"), stop: $("[data-do=stop]"), stale: $(".els-stale"), going: $(".els-going"), answer: $(".els-answer"), spot: $(".els-spot") };
  let asked = null, rows = [], here = [], picked = null, chosen = false, state = "idle", workers = [], map = null, began = 0, read = {}, run = 0;          // state: idle, going, done, stopped, failed

  const reachNow = () => (REACHES.includes(store.get().deep.reach) ? store.get().deep.reach : 5);
  const setReach = () => { for (const i of el.querySelectorAll("[name=reach]")) i.checked = +i.value === reachNow(); };
  setReach(); $(".els-ask").addEventListener("change", (e) => { if (e.target.name === "reach") store.set({ deep: { ...store.get().deep, reach: +e.target.value } }); });

  // ---- running it -----------------------------------------------------------------------------------------------
  /** Starts a new comparison for what is on the screen now. */
  function start() {
    const { scenario } = store.get(); if (scenario.lat === null || scenario.depth_ft === null) return; halt(); const mine = ++run;
    const { lat, lon, depth_ft, casing_ft, bedrock_ft, unit } = scenario, well = { lat, lon, depth_ft, casing_ft, bedrock_ft, unit };
    asked = { scenario: { ...scenario }, address: `#/site?${query()}`, well, ask: askOf(scenario), reach: reachNow() }; rows = []; here = []; picked = null; chosen = false; state = "going"; began = performance.now(); read = {};
    $(".els-right").hidden = false; $(".els-right figcaption").innerHTML = caption(`The well moved to 60 spots within ${asked.reach} miles of yours, ${String(+(asked.reach / 4).toFixed(2))} mile${asked.reach > 4 ? "s" : ""} apart. Each cell has the color of the aquifer the well would pump there. The number in its disc is how many feet the hardest-hit neighbor drops. Hover a spot for its place; click it for its numbers. The map never moves or zooms.`); map ??= makeSpots($(".els-map"), { onPick: (id) => { chosen = true; pick(id); } }); map.start(well, asked.reach, spotsAround(well, asked.reach), asked.ask.limit_ft); paint();
    const question = { well, ask: asked.ask, reach_mi: asked.reach }, hear = (part) => mine === run && take(part);
    // Two helpers on a computer with four or more processor cores. The second starts when the first has read the files, so nothing is fetched twice.
    const helpers = navigator.hardwareConcurrency >= 4 ? 2 : 1; let working = helpers, ready = false;
    const hire = (i) => {
      const worker = new Worker(new URL("./elsewhere-worker.js", import.meta.url), { type: "module" }); workers.push(worker);
      worker.onmessage = ({ data }) => {
        if (data.ready) { ready = true; return worker.postMessage({ ...question, share: [i, helpers] }); }
        if (data.done) { Object.assign(read, data.read); return --working ? null : hear({ done: true }); }
        hear(data); if (data.here && helpers === 2 && mine === run) hire(1);
      };
      worker.onerror = (e) => { e.preventDefault?.(); if (mine !== run) return; halt(); if (ready) return take({ failed: e.message }); slices(question, hear, mine); };      // no worker in this browser: the page does it itself, one spot at a time
    };
    try { hire(0); } catch { halt(); slices(question, hear, mine); }
  }
  /** Without a worker: one spot at a time, with a pause between so the page can answer clicks. */
  function slices(question, tell, mine) {
    const pause = () => new Promise((next) => setTimeout(() => next(mine === run && state === "going"), 30));
    tryAll(question, { get: getFile, tell, pause }).then(() => { if (mine === run && state === "going") take({ done: true }); }).catch((error) => mine === run && take({ failed: error.message }));
  }
  function halt() { for (const w of workers) w.terminate(); workers = []; }
  /** One piece of the answer has come in. */
  function take(part) {
    if (part.here) { here = part.here; map.fill(here[0]); if (picked === null) pick(0); }
    else if (part.row) { rows.push(part.row); map.fill(part.row); }
    else if (part.done) { state = "done"; halt(); finish(); }
    else if (part.failed) { console.error(part.failed); state = "failed"; halt(); }
    paint();
  }
  function stop() { if (state !== "going") return; run++; halt(); state = "stopped"; finish(); paint(); }
  /** The answer is complete or stopped: mark the lowest, and show it unless the reader has picked a spot. */
  function finish() { const s = sumUp(rows); map.mark({ low: s.low?.id ?? null }); if (!chosen && s.low) pick(s.low.id); $("[aria-live]").textContent = rows.length ? strip(answer(s, here[0], asked.reach, limit())) : ""; }
  const strip = (html) => html.replace(/<[^>]+>/g, ""), limit = () => store.get().scenario.limit_ft ?? 10;

  // ---- showing it -------------------------------------------------------------------------------------------------
  function pick(id) { picked = id; map.mark({ pick: id }); paintSpot(); }
  const one = () => (picked === 0 ? here[0] : rows.find((r) => r.id === picked)), same = (r) => { const s = store.get().scenario; return r && s.lat === r.lat && s.lon === r.lon; };
  function paintSpot() {
    const r = one(); side.spot.hidden = !r; if (!r) return; const low = state !== "going" && r.id && sumUp(rows).low?.id === r.id, open = ["ok", "no_neighbor", "no_answer"].includes(r.state) && r.depth_ft;
    side.spot.innerHTML = `<h3>${r.id ? `${low ? "Lowest drop: " : ""}${low ? place(r) : place(r)[0].toUpperCase() + place(r).slice(1)}` : "Your spot"}</h3>${numbers(r, { ...asked.ask, limit_ft: limit() })}${!open ? "" : same(r) ? `<p class="els-now">${r.id ? "The page above shows this spot now." : "This is the well on the page above."}</p>` : `<button class="solid" data-do="look">${r.id ? "Look at this spot" : "Go back to this spot"}</button>`}`;
  }
  /** What has changed on the page since the comparison was made, in words. Empty when nothing has. */
  function changed() {
    const s = store.get().scenario, a = asked.scenario, moved = s.lat !== a.lat || s.lon !== a.lon;
    if (s.rate_gpd !== a.rate_gpd || s.days !== a.days) return `These spots are for ${whole(a.rate_gpd)} gallons a day for ${plural(a.days, "day")}. Press the button to try ${whole(s.rate_gpd)} for ${plural(s.days, "day")}.`;
    if (moved) return `These spots are around your earlier place. <button type="button" class="plain" data-do="back">Go back to it</button>`;
    if (reachNow() !== asked.reach) return `These spots are within ${asked.reach} miles. Press the button to try ${reachNow()}.`;
    return ["depth_ft", "unit", "casing_ft", "bedrock_ft", "river", "walls", "radius_mi"].some((k) => s[k] !== a[k]) ? "You changed the well since. Press the button to compare again." : "";
  }
  function paint() {
    // Try other spots and Stop take each other's place: the keyboard goes along with them.
    const going = state === "going", other = document.activeElement === (going ? side.go : side.stop) && (going ? side.stop : side.go);
    side.stop.hidden = !going; side.go.hidden = going; if (other) other.focus({ preventScroll: true });
    side.going.hidden = state !== "going"; side.go.textContent = state === "idle" ? "Try other spots" : "Try spots again"; if (!asked) return;
    const n = rows.length, s = sumUp(rows), old = changed(), ask = { ...asked.ask, limit_ft: limit() }, left = n > 4 ? Math.ceil((performance.now() - began) / n * (60 - n) / 5000) * 5 : null;
    side.stale.hidden = !old; side.stale.innerHTML = old; side.going.firstChild.value = n; side.going.lastChild.textContent = `${n} of 60 spots done.${left ? ` About ${plural(left, "second")} left.` : ""}`;
    side.answer.hidden = !n && state !== "failed"; if (state === "going") { side.answer.innerHTML = s.ranked ? `<p>So far, ${answer(s, here[0], asked.reach, limit()).replace(/^./, (c) => c.toLowerCase())}</p>` : ""; paintSpot(); return; }
    side.answer.innerHTML = state === "failed" ? "<p>The comparison stopped. Check the connection and press the button to try again.</p>" : `<p>${answer(s, here[0], asked.reach, limit())}</p>${state === "stopped" ? `<p class="els-rest">Stopped after ${n} of 60 spots.</p>` : ""}${leftOut(s)}`;
    $(".els-keyspot").replaceChildren(keyOf([...rows, ...here.slice(0, 1)], limit()));
    const typed = ["T_override", "S_override", "leakance_override"].some((k) => asked.scenario[k] !== null) || asked.scenario.others.length > 0, size = Object.values(read).reduce((a, b) => a + b, 0), opened = [...el.querySelectorAll("details")].some((d) => d.open);
    $(".els-below").hidden = !n; $(".els-below").innerHTML = `<h3>The same amount from another aquifer at your spot</h3>${here.length > 1 ? hereTable(here, ask) : "<p>No other aquifer is mapped at your spot.</p>"}
<details${opened ? " open" : ""}><summary>All ${n} spots as a list, lowest drop first</summary>${spotTable(rows, ask)}</details><div class="els-rules">${rules(s, ask, typed, asked.reach)}</div>${`<p class="els-size">${size ? `${(size / 1e6).toFixed(1)} MB of rock, well and river files read.` : ""} Every number is a screening estimate from the same engine as the page above.</p>`}`;
    paintSpot();
  }

  // ---- buttons -----------------------------------------------------------------------------------------------------
  /** To the top of the page for another place. The button pressed is drawn again or gone by then, so the page's heading takes the keyboard, as on a new screen (js/main.js). */
  const toTop = () => { scrollTo(0, 0); const h = document.querySelector("#stage h1"); h.tabIndex = -1; h.focus({ preventScroll: true }); };
  /** Opens one spot or one well on the page above, asked the same question. It goes by the address, as a link would, so nothing that belongs to the old place is carried over. */
  function look(r) {
    const q = new URLSearchParams(asked.address.split("?")[1]); for (const own of ["depth", "casing", "bedrock", "unit", "t", "s", "leak", "more", "well", "day"]) q.delete(own);
    if (!(r.id > 0)) q.set("depth", r.depth_ft);                              // at another spot the page picks the same fitting depth itself
    for (const [name, v] of Object.entries({ lat: r.lat, lon: r.lon, limit: limit(), deep: new URLSearchParams(query()).get("deep") })) if (v !== null) q.set(name, v); if (r.set_unit) q.set("unit", r.set_unit);
    location.hash = `#/site?${q}`; toTop();
  }
  const back = () => { location.hash = asked.address; toTop(); };          // the whole address, so the reader's own depth and typed values come back too
  $(".els-ask").addEventListener("submit", (e) => { e.preventDefault(); start(); });
  el.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.do === "stop") stop(); else if (b.dataset.do === "back") back(); else if (b.dataset.do === "look") { const r = one(); r.id ? look(r) : back(); }
    else if (b.dataset.well) look(here.find((r) => r.id === b.dataset.well)); else if (b.dataset.show) { chosen = true; pick(+b.dataset.show); $(".els-right").scrollIntoView({ block: "nearest" }); map.focus(+b.dataset.show); }
  });
  const quit = store.subscribe((s, keys) => { if (keys.includes("deep")) setReach(); if (!asked || !keys.some((k) => ["scenario", "deep", "site"].includes(k))) return; map.mark({ limit_ft: limit() }); if (state !== "going") paint(); else { side.stale.innerHTML = changed(); side.stale.hidden = !side.stale.innerHTML; paintSpot(); } });
  return { unmount() { run++; halt(); quit(); map?.stop(); } };
}
