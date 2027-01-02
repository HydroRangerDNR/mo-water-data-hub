// The site screen of Drawdown: one sentence in, one answer out, and the engraved block of ground that shows why.
// Laid out as the approved D1 plate: the sentence with its gold dials across the top; the answer at the left; the
// cutaway (Figure 1) beside it, or the same ground in 3D (js/site/block-3d.js, loaded when it is opened); Ask next; then
// the time player (2), the map of wells (3) and the wells at true depth (4). Each drawing is sized to be whole on the first
// screen (roomLeft). The longer questions (deeper.js, round 2) mount below. Every number comes from the engine's result.
// Which run the screen leads with is js/site/lead.js's choice (DEC-85): where the DNR county workbook has a row for the
// well's county and aquifer, the big number is its central value, with the worst case directly under it and its range,
// and the cone, the ring labels and the time player follow that run; the statewide map is the second answer under the
// range scale. Otherwise the statewide map leads, as before. The evidence rating and site test (county.js) come next;
// the county method's runs and sources fill the band under the cutaway.
import { dial } from "../lib/dial.js";
import { whole, feet, feetShort, range as rangeWords, mileWords, gpm, plural, safe, rounded, bearingWord, evidenceWord, longDate, countyLabel } from "../lib/format.js";
import { ROCKS, layerName, paintBed } from "../lib/rocks.js";
import { wellKind, EDGES } from "../lib/symbols.js";
import { dropsOnDay } from "../../engine/assess.js";
import { placeAlong } from "../../engine/site.js";
import { readCurve, curveOf, ringsFor, fitHalf } from "./block.js";
import { mountBlock, HALVES, toCut } from "./block-engraved.js";
import { drawPlan, countsByKind, wellNote } from "./plan.js";
import { mountTime } from "./time.js";
import { mountLedger } from "./ledger.js";
import { mountHow } from "./how.js";
import { mountMore } from "./more.js";
import { compareTable } from "./compare.js";
import { hardestHit, notCounted, peakLine, standStill, twoAnswers, allTyped, noRange, rangeless, T_MEANS } from "./findings.js";
import { mountDeeper, askNext } from "./deeper.js";
import { publicWords, scaleWords } from "./public-names.js";
import { INK, PAPER_HI, HYDRO, RED, GOLD, TAKEN, TAKEN_FILL, hatch, label, wellKey, pumpSymbol, rockInk, ticks, caption } from "./engrave.js";
import { casesHtml, countyRow, ratingHtml, siteTestHtml, bandHtml, spokenCases, worstLine, secondHtml } from "./county.js";
import { leadOf, leadCurve, leadOnDay, leadFilms, rowWords, lowTName, dayShown, cautionWords } from "./lead.js";
import { mountRunTools } from "../run/receipt-bridge.js";
import { getFile } from "../store.js";
import { isPhone } from "../lib/screen.js";
import { painter } from "../lib/seen.js";
import { put } from "../lib/put.js";
import { colophon } from "../lib/colophon.js";

const still = matchMedia("(prefers-reduced-motion: reduce)").matches, touch = matchMedia("(pointer: coarse)").matches;
const ARROW = '<svg class="ar" width="12" height="14" viewBox="0 0 12 14" aria-hidden="true"><path d="M6 1V11" stroke="currentColor" stroke-width="1.6"/><path d="M1.8 7.6L6 12.6L10.2 7.6" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
const PAGE = `
<section class="say" aria-label="The question">
  <h1 class="sentence">Pump <span class="hold"><span id="d-rate"></span> gallons</span> a day for <span class="hold"><span id="d-days"></span> days</span> from a well <span class="hold"><span id="d-depth"></span> feet</span> deep.</h1>
  <div class="under">
    <p class="tip"><span id="under"></span> <button class="plain" id="more-open" type="button" aria-expanded="false" aria-controls="more">Change more</button></p>
    <div class="views" role="group" aria-label="How to draw the ground"><button type="button" data-view="cut">Cutaway</button><button type="button" data-view="3d">3D</button><button type="button" data-view="above">From above</button><button type="button" data-view="front">Straight on</button><button type="button" data-view="sheet">Map and section</button></div>
  </div>
  <p class="notice" id="notice" role="status" hidden></p>
  <form class="more" id="more" hidden></form>
</section>
<section class="stuck" id="stuck" hidden></section>
<div class="work">
  <section class="result" aria-label="The answer">
    <div class="answer">
      <p class="lead"><span id="when"></span> <span class="hold"><span id="d-mile" class="slim"></span> <span id="unit"></span></span> <span id="verb"></span></p>
      <p class="big" id="one"><span class="tab" id="big"></span><small>ft</small></p>
      <div class="two" id="two" hidden></div>
      <p class="worst" id="worst" hidden></p>
      <p class="range" id="range" tabindex="-1"></p>
      <p class="left-out" id="left-out" hidden></p>
      <p class="back-day" id="back-day" hidden><button class="plain" type="button" data-back-day></button></p>
      <div class="county" id="county" hidden></div>
      <svg class="rscale" id="rscale" role="img"></svg>
    </div>
    <div class="about">
      <p class="hit" id="closest"></p><p class="hit" id="peak"></p>
      <p class="can" id="can"></p><p class="stream" id="stream"></p>
      <div class="ev"><p><b id="grade-title"></b> <button class="plain" id="how-open" type="button" aria-haspopup="dialog">How we got this</button></p><p class="soft" id="grade-scale"></p></div>
      <div class="test" id="test" hidden></div>
      <details class="cautions" id="cautions" hidden><summary></summary><ul></ul></details>
      <div class="run-tools" id="run-tools"></div>
    </div>
  </section>
  <figure class="figwrap" id="figwrap">
    <section class="largest" id="limit" aria-label="Largest amount under your number">
      <p class="lq">Largest amount that keeps each neighbor's drop under <span class="hold"><span id="d-limit" class="slim"></span> ft</span> <span class="yours">(your number)</span></p>
      <p class="lv" id="most"></p><p class="ln" id="most-more"></p>
      <p class="la"><button class="plain" id="use-most" type="button">Use this amount</button><button class="plain" id="pin" type="button" aria-pressed="false"></button></p>
    </section>
    <div class="drawn">
    <div class="laying" id="laying" hidden role="status"><canvas></canvas><p></p></div>
    <div class="world" id="world"></div>
    <section class="m3" id="model" hidden aria-label="The ground and the wells in 3D"></section>
    <div class="above" id="above" hidden><div class="mapwrap"><svg class="wmap" role="img"></svg><p class="hovertip" role="status" hidden></p></div><table class="counts rings-table"></table></div>
    <section class="map-spot" id="map-spot" hidden aria-label="Map and section"></section>
    </div>
    <ol class="keylist" id="column" aria-label="Rock layers at the well, top to bottom" hidden></ol>
    <figcaption id="block-cap"><span class="keyline" id="key"></span><span class="meta" id="meta"><span id="wide"></span><button class="plain" id="smaller" type="button">Narrower</button><button class="plain" id="larger" type="button">Wider</button><button class="plain" id="turn" type="button">Turn the cut</button><span id="scale"></span></span><span class="cap" id="cap"></span></figcaption>
    <div class="pinned" id="pinned"></div>
  </figure>
  <section class="method" id="method" aria-label="How the county method ran here" hidden></section>
</div>
<nav class="asknext" id="next" aria-label="Ask next"><h2>Ask next</h2><ul></ul></nav>
<div class="lower" id="lower">
  <figure class="player" id="film"></figure>
  <figure class="mapfig" id="mapfig"><div class="mapwrap"><svg class="wmap" id="wmap" role="img"></svg><p class="hovertip" role="status" hidden></p></div><table class="counts" id="counts"></table><figcaption id="map-cap"></figcaption></figure>
  <div class="nbfig" id="wells"></div>
</div>
<p class="foot" id="foot"></p>
<p class="colophon" id="colophon"></p>
<p class="hide" id="speak" aria-live="polite"></p>
<dialog class="panel how" id="how" aria-labelledby="how-title"></dialog>`;

/** Keeps a number and its unit on one line, and the words "Screening estimate" together. */
const tie = (html) => html.replace(/(\d) (ft|feet|miles?|percent|years?|days?)\b/g, "$1&nbsp;$2").replace(/Screening estimate\./g, "Screening&nbsp;estimate.");
/** True until the visitor has changed a number once on this device. */
const firstTime = () => { try { return !localStorage.getItem("mwdh-used"); } catch { return false; } };
/** Said while the newest values wait for their answer longer than a moment (store.js, late). */
const LATE = "Working out the new numbers. The faded ones are for the values before.";
const usedOnce = () => { try { localStorage.setItem("mwdh-used", "yes"); } catch { /* private window: the hint simply shows again */ } };
const f1 = (v) => v.toFixed(1);

/** Towns from the place list, read once and kept: the block and the maps name the nearest ones. */
let towns = null;
const loadTowns = () => (towns ??= getFile("data/places.json").then((p) => p.rows.filter((r) => r[1] === "town").map(([name, , lat, lon, , size]) => ({ name, lat, lon, size: size || 0 }))).catch(() => []));
const townsNear = (list, point, mi) => (list ?? []).filter((t) => Math.abs(t.lat - point.lat) * 69 < mi && Math.abs(t.lon - point.lon) * 54 < mi);

export function mount(el, ctx) {
  const { store, go } = ctx; el.innerHTML = PAGE; el.classList.add("site");
  const $ = (id) => el.querySelector("#" + id), world = $("world"), stops = [];
  if (store.get().scenario.lat === null) { nowhere(); return { unmount() {} }; }          // js/main.js mounts this screen again once a place is chosen

  // ---- the sentence -------------------------------------------------------------------------------------------
  let hint = firstTime(); const change = store.change, use = () => { if (hint) { hint = false; usedOnce(); } }, s0 = store.get(), sc = s0.scenario;
  const dials = {
    rate_gpd: dial($("d-rate"), { id: "gpd", label: "Gallons a day", min: 100, max: 20000000, log: true, kind: "rate", onUse: use, snap: (v) => (v < 1e4 ? 100 : v < 1e5 ? 1000 : v < 1e6 ? 10000 : v < 5e6 ? 50000 : 250000), step: (v) => (v <= 1e4 ? 500 : v <= 1e5 ? 5000 : v <= 1e6 ? 50000 : 250000), value: sc.rate_gpd, onChange: (v) => change({ rate_gpd: v }) }),
    days: dial($("d-days"), { id: "days", label: "Days of pumping, up to 365", kind: "days", onUse: use, min: 1, max: 365, step: 10, value: sc.days, onChange: (v) => { time.stop(); change({ days: Math.round(v) }); } }),
    depth_ft: dial($("d-depth"), { id: "depth", label: "Well depth in feet", kind: "depth", onUse: use, min: 20, max: 3500, log: true, snap: (v) => (v < 200 ? 5 : v < 1000 ? 10 : 25), step: (v) => (v <= 200 ? 5 : v <= 1000 ? 10 : 25), value: sc.depth_ft ?? 300, onChange: (v) => change({ depth_ft: v }) }),
    limit_ft: dial($("d-limit"), { id: "limit-ft", label: "Largest drop for any neighbor, in feet. Your own number.", kind: "drop", onUse: use, min: 0.1, max: 200, log: true, snap: (v) => (v < 1 ? 0.1 : v < 30 ? 1 : 5), step: (v) => (v <= 1 ? 0.1 : 1), value: sc.limit_ft, format: (v) => String(+v.toFixed(2)), onChange: (v) => change({ limit_ft: v }) })
  };
  const mile = dial($("d-mile"), { id: "mile", label: "Miles from the well to read the drop at", kind: "miles", onUse: use, min: 0.1, max: 10, log: true, snap: (v) => (v < 1 ? 0.05 : v < 3 ? 0.1 : 0.5), step: (v) => (v <= 1 ? 0.25 : 0.5), value: s0.checkMile, format: (v) => String(+v.toFixed(2)), onChange: (v) => store.set({ checkMile: v, checkChosen: true }) });
  const more = mountMore($("more"), $("more-open"), ctx), time = mountTime($("film"), ctx), ledger = mountLedger($("wells"), ctx), how = mountHow($("how"), ctx);
  $("how-open").addEventListener("click", () => how.open());
  $("method").addEventListener("click", (e) => { const b = e.target.closest("[data-how]"); if (b) how.open(b.dataset.how); });
  // A button that sets the amount goes away once it is used, so the keyboard moves on to the amount it set. (A press of a
  // key has no click count; a tap or a mouse click does, and is left alone, so a phone does not open its keyboard.)
  const setAmount = (gpd, e) => { change({ rate_gpd: gpd }); if (e.detail === 0) dials.rate_gpd.input.focus(); };
  $("use-most").addEventListener("click", (e) => { const m = store.get().result.solve.max_rate_gpd; if (m) setAmount(m, e); });
  $("pin").addEventListener("click", () => store.pin());
  // Ends the film, from beside the answer or from the box on Map and section: the answer, the drawings and the address are those
  // of the day the pump stops again. The button goes with it, so the keyboard moves to the words beside it.
  el.addEventListener("click", (e) => { const b = e.target.closest("[data-back-day]"); if (!b) return; time.stop(); store.set({ day: null }); (b.closest(".sheet-answer") ?? $("range")).focus({ preventScroll: true }); });
  el.addEventListener("click", (e) => { const b = e.target.closest("[data-try]"); if (b) setAmount(+b.dataset.try, e); });
  // The link redraws its own sentence, so the keyboard moves on to the chosen well's row under the wells figure (Figure 4),
  // or to the button for the table of all wells when the well has no row there. (Rows in that table's closed box cannot take it.)
  $("closest").addEventListener("click", (e) => {
    if (!e.target.closest("[data-well]")) return;
    e.preventDefault(); const id = $("closest").dataset.id; store.set({ selected: id });
    lowWells.ask(); const row = [...$("wells").querySelectorAll("button[data-id], button[data-pick]")].find((q) => (q.dataset.id ?? q.dataset.pick) === id && !q.closest("dialog"));
    const spot = row ?? $("wells").querySelector("button"), behavior = still ? "auto" : "smooth";
    if (e.detail === 0) spot.scrollIntoView({ behavior, block: "center" }); else $("wells").scrollIntoView({ behavior, block: "nearest" });          // the keyboard has to end in the window
    spot.focus({ preventScroll: true });
  });

  // ---- the block (Figure 1) ---------------------------------------------------------------------------------
  let opened3d = 0, half = 10, halfFor = "", halfChosen = false, curve = null, lowT = null, days = null, sheet = null, gone = false, nearby = [];
  const block = mountBlock(world, {
    onWell: (id) => store.set({ selected: id === store.get().selected ? null : id }),
    onRead: (mi) => store.set({ checkMile: Math.max(0.1, mi), checkChosen: true }),
    onDepth: (d) => change({ depth_ft: d }), depthAsked: () => store.get().scenario.depth_ft,
    onMove: (lat, lon) => go("site", { lat, lon })          // one step in the browser's history, so Back returns to the first place
  });
  /** The towns near the place, for the drawings. They come in a file of their own, so what stands is drawn again once they are in. */
  function findTowns(site) {
    loadTowns().then((list) => {
      if (gone || store.get().site !== site) return;
      const found = townsNear(list, site.point, 14), same = found.length === nearby.length && found.every((t, i) => t === nearby[i]); nearby = found;
      if (!same && store.get().result?.ok) paint(["result"]);
    });
  }
  $("smaller").addEventListener("click", () => resize(-1)); $("larger").addEventListener("click", () => resize(1));
  /** Narrower and Wider stay pressable at their ends (aria-disabled, not disabled), so the keyboard is never dropped. */
  function resize(by) {
    const at = HALVES.indexOf(half), to = Math.min(HALVES.length - 1, Math.max(0, at + by)); if (to === at) return;
    halfChosen = true; half = HALVES[to]; paint(["result"]);
  }
  /** How far the block reaches: fitted to each new place and aquifer, so the edge drop is small beside the drop near the well, until the reader picks a size. */
  function sizeFor(result, site, lead = null) { const key = `${site.point.lat},${site.point.lon},${result.well?.unit}`; if (key !== halfFor) { halfFor = key; if (!halfChosen) half = fitHalf(result, lead ? leadCurve(result, site, lead) : null); } }
  $("turn").addEventListener("click", () => store.set({ bearing: (store.get().bearing + 45) % 360 }));
  for (const b of el.querySelectorAll("[data-view]")) b.addEventListener("click", () => { const v = b.dataset.view; store.set(v === "sheet" ? { view: "sheet" } : { view: "block", camera: v }); reveal(); });
  /** Which drawing shows: the block at an angle, in 3D, straight on, from above, or the map and section. */
  const shown = () => { const { view, camera } = store.get(); return view === "sheet" ? "sheet" : ["3d", "above", "front"].includes(camera) ? camera : "cut"; };
  function paintViews() {
    const v = shown(); el.classList.toggle("mapped", v === "sheet"); el.classList.toggle("in-3d", v === "3d");
    world.hidden = v !== "cut" && v !== "front"; $("model").hidden = v !== "3d"; $("above").hidden = v !== "above"; $("map-spot").hidden = v !== "sheet";
    if (v === "3d") start3d(); else stop3d();
    for (const b of el.querySelectorAll("[data-view]")) b.setAttribute("aria-pressed", b.dataset.view === v);
    if (v === "sheet" && !sheet) { sheet = {}; import("./sheet.js").then((m) => { if (gone) return; sheet = m.mount($("map-spot"), ctx, () => ({ tall: roomLeft(), aside: boxAside(), below: Math.round(keyTop()) })); }).catch((error) => { console.warn(error); sheet = null; $("map-spot").innerHTML = "<p class=\"nodraw\">The map and section did not load. The cutaway shows the same answer.</p>"; }); }
  }

  // ---- the same ground in 3D ------------------------------------------------------------------------------------
  let model = null, asked3d = 0;
  /** Opens the 3D view. Its files, three.js among them, are fetched now and not before. */
  function start3d() {
    if (model || asked3d) return; const asked = asked3d = ++opened3d;
    import("./block-3d.js").then((m) => {
      if (gone || asked !== asked3d) return;                // closed again before the files were in
      model = m.mount3d($("model"), { still, onReady: () => { if (store.get().result) paint(["result"]); },
        onWell: (id, keep) => store.set({ selected: !keep && id === store.get().selected ? null : id }), onRead: (mi) => store.set({ checkMile: mi, checkChosen: true }) });
      if (store.get().result) paint(["result"]);
    }).catch((error) => { console.warn(error); if (asked === asked3d) $("model").innerHTML = "<p class=\"nodraw\">The 3D model did not load. The cutaway shows the same answer.</p>"; });
  }
  /** Closes it, and gives its graphics memory back. */
  function stop3d() { asked3d = 0; model?.end(); model = null; }
  // Two drawings read a part of the answer that the others leave alone: Map and section says how far the water falls after
  // the pump stops, and the flat drawing that stands in for the 3D model shows the rock section.
  store.reading(() => (shown() === "sheet" ? ["peak"] : model?.isFlat ? ["section"] : [])); stops.push(() => store.reading(null));

  // ---- words and numbers -----------------------------------------------------------------------------------------
  function paint(keys) {
    const st = store.get(), { result, site, status, scenario, answered, checkMile, pinned } = st, day = result?.ok ? dayShown(st) : st.day, has = (...k) => k.some((q) => keys.includes(q));
    if (scenario.lat === null) return; el.classList.toggle("no-depth", scenario.depth_ft === null);
    lay(status === "loading");
    if (status === "error") return stuck({ title: "This place did not open", text: st.message, buttons: [["Try again", () => store.openSite(scenario.lat, scenario.lon)]] });
    for (const [k, d] of Object.entries(dials)) if (scenario[k] !== null && scenario[k] !== d.value) d.set(scenario[k]);
    mile.set(checkMile); if (!result) return;
    if (has("site") && site) findTowns(site);
    const said = [st.notice, ...(result.adjusted ?? []).map((a) => a.why).filter((t) => t && !st.notice.includes(t))].filter(Boolean).join(" "); $("notice").hidden = !said; $("notice").textContent = said;
    $("under").textContent = hint ? "Drag a gold dot, or type over any number." : `${plural(Math.round(gpm(scenario.rate_gpd)) || 1, "gallon")} a minute, ${scenario.lat.toFixed(4)}, ${scenario.lon.toFixed(4)}${result.place.county ? `, ${countyLabel(result.place.county)}` : ""}.`;
    if (gpm(scenario.rate_gpd) < 0.95 && !hint) $("under").textContent = $("under").textContent.replace(/^1 gallon/, "Under 1 gallon");
    if (!result.ok) return result.well ? refuse(result, site) : cannot(result);
    $("stuck").hidden = true; el.classList.remove("is-stuck", "refused");
    // Which run leads (js/site/lead.js): the DNR county workbook's central value where a county row fits, else the
    // statewide map. On a day of the film the neighbors follow the statewide map (the county runs give no drop at each well).
    const D = answered.days, on = day ?? D, lead = leadOf(result), film = day === null ? null : dropsOnDay(result, site, on);
    days = film ? new Map(film.neighbors.map((n) => [n.id, n.p50])) : null;
    curve = lead ? leadCurve(result, site, lead, day) : film ? curveOf(film) : curveOf(result);
    // What the low-T case goes by on the day shown, the same in every part of the screen.
    lowT = lead && lowTName(result.mgs_method, day === null ? null : (mi) => [readCurve(curve.mi, curve.p90, mi), readCurve(curve.mi, curve.p50, mi)]);
    const end = curveOf(result), read = (key, mi) => readCurve(end.mi, end[key], mi), now = readCurve(curve.mi, curve.p50, checkMile);
    const way = readAlong(result) ?? "away";
    $("when").textContent = day === null ? `After ${plural(D, "day")}, water in wells` : on < D ? `On day ${Math.round(on)}, water in wells` : `${plural(Math.round(on - D), "day")} after the pump stops, water in wells`;
    $("unit").textContent = checkMile <= 1 ? "mile" : "miles"; $("verb").textContent = `${way} ${day === null ? "drops" : on <= D ? "is down" : "is still down"}`;
    $("big").textContent = now < 0.01 ? "<0.01" : feet(now); $("one").classList.toggle("long", $("big").textContent.length > 4);
    // The statewide map's own two answers (well tests and the USGS model's rock values), where they disagree.
    const statewide = { p10: read("p10", checkMile), p50: read("p50", checkMile), p90: read("p90", checkMile) };
    const both = day === null ? twoAnswers(result, checkMile, statewide) : null, twoUp = Boolean(both) && !lead;
    $("one").hidden = twoUp; $("two").hidden = !twoUp; put($("two"), twoUp ? both.html : "");
    const span = both?.span ?? statewide, none = noRange(result, span);
    const mg = result.mgs_method;
    $("worst").hidden = !lead; put($("worst"), lead ? tie(worstLine(readCurve(curve.mi, curve.p90, checkMile), lowT)) : "");
    put($("range"), tie(lead ? leadRange(lead, day) : day !== null ? `Best estimate for that day${result.second_answer ? ", from well tests" : ""}. Screening estimate.` : both ? `${both.alike ? "Two sources disagree about the rock here, but give about the same drop at this distance." : "Two sources disagree here."} Counting both, the likely range is <b>${rangeWords(span)}</b>. Screening estimate.` : none ? "No range is given, because the rock values are yours. Screening estimate." : `The likely range is <b>${rangeWords(span)}</b>.${allTyped(result) ? " It covers how open the riverbed is, as the rock values are yours." : result.values.evidence.typed.length ? " Your values are given a small range too, because a test reads one spot." : ""} Screening estimate.`));
    $("left-out").textContent = leftOut(answered); $("left-out").hidden = !leftOut(answered);
    $("back-day").hidden = day === null; $("back-day").firstChild.textContent = `Back to day ${whole(D)}`;
    paintCounty(result, lead && day === null ? secondHtml(mg, statewide, both) : null, Boolean(lead));
    const hit = hardestHit(result, days, on, day === null, lead ? "By the statewide map." : ""); put($("closest"), tie(hit.html)); $("closest").dataset.id = hit.id ?? "";
    put($("peak"), tie(day !== null ? "" : lead ? (leadFilms(result, site, lead) ? leadPeak(result, site, lead, checkMile) : "") : peakLine(result, checkMile, now)));
    const cap = result.capacity; const [first, rest] = splitFirst(cap.sentence); put($("can"), tie(`<b>${safe(first)}</b>${rest ? `<span class="extra">${safe(rest)}</span>` : ""}${cap.verdict === "no" ? ` The drops are for ${cap.wells_needed === 2 ? "both" : `all ${whole(cap.wells_needed)}`} together.${result.suggest ? ` <button class="plain" type="button" data-try="${result.suggest.rate_gpd}">Try ${whole(result.suggest.rate_gpd)} gallons a day</button>${safe(whyThat(result.suggest))}` : ""}` : ""}`));
    const e = result.values.evidence, rated = mg ? ratingHtml(mg) : null;          // the county method's rating; the statewide map's when no method ran
    $("grade-title").textContent = rated ? rated.title : `Evidence: ${evidenceWord(e)}`; $("grade-scale").textContent = rated ? rated.scale : scaleWords(e);
    paintCautions(result);
    const m = result.solve, digits = 10 ** (String(m.max_rate_gpd ?? 1).length - 3); $("most").textContent = m.max_rate_gpd ? `About ${rounded(Math.floor(m.max_rate_gpd / digits) * digits)} gallons a day` : !result.counts.reached ? "No neighbor on record is reached." : m.max_rate_gpd === 0 ? "The second well alone takes a neighbor past it." : "More than wells here could pump."; $("use-most").hidden = !m.max_rate_gpd || Math.abs(m.max_rate_gpd / scenario.rate_gpd - 1) < 0.004;
    const madeLess = m.max_rate_gpd && cap.best_nearby_gpm && m.max_rate_gpd / 1440 > cap.best_nearby_gpm ? "No tested well nearby made that much." : "";
    $("most-more").textContent = [madeLess, lead && m.max_rate_gpd ? "Worked out with the statewide map's values." : "", notCounted(result)].filter(Boolean).join(" ");
    const w = result.stream; put($("stream"), w ? `${EDGES.river.icon} The ${safe(w.name)} gives ${w.share_pct}% of this water by day ${whole(w.days)}${w.share_of_august_flow_pct !== null ? `, ${w.share_of_august_flow_pct < 0.01 ? "under 0.01" : w.share_of_august_flow_pct}% of its average August flow` : ""}.` : "");
    $("pin").textContent = pinned ? "Unpin" : "Pin to compare"; $("pin").setAttribute("aria-pressed", !!pinned); paintPair(); el.classList.toggle("comparing", !!pinned);
    if (has("result", "site", "scenario", "bearing")) more.paint();
    paintFoot(result);
    // Every word above is set before anything is measured, and everything is measured before anything is drawn, so the browser
    // lays the page out once for a step of a dial, not once for every size that is read.
    const at = measure();
    if (lead) rangeScale(at.scale, day === null ? span : null, both ? [statewide.p50, both.p50] : [statewide.p50], day === null ? countyRow(mg) : null, true);
    else rangeScale(at.scale, day === null && !none ? span : null, both ? [now, both.p50] : [now], day === null && mg ? countyRow(mg) : null, false);
    picture(result, site, on, day, lead, at);
    // The figures below the first view are drawn when they are on screen; a new answer (a dial being dragged) waits for a pause.
    const busy = has("result", "scenario", "site") && !has("day");
    lowTime.ask(busy); lowWells.ask(busy); lowMap.ask(busy); if (mg && !$("method").firstChild) paintBand(); else lowBand.ask(busy);
    const spoken = twoUp ? both.spoken : `${feet(now)} feet${lead ? ", the county central value" : ""}`;
    speakSoon(() => `${$("when").textContent} ${mileWords(checkMile)} ${way} ${day === null ? "drops" : "is down"} ${spoken}. ${day === null ? $("range").textContent : ""} ${leftOut(answered)} ${$("worst").hidden ? "" : $("worst").textContent + "."} ${mg ? spokenCases(mg) : ""} ${$("closest").textContent} ${$("can").textContent}`);
  }
  let pairing = 0;
  /** Pinned beside now. Where the pinned side has to be worked out again (compare.js), that waits until the numbers rest. */
  function paintPair(rest = false) {
    clearTimeout(pairing); const st = store.get(); if (!st.result?.ok) return;
    const html = st.pinned ? compareTable(st.pinned, { ...st, scenario: st.answered }, rest) : "";
    if (html === null) pairing = setTimeout(() => paintPair(true), 200); else put($("pinned"), html);
  }
  /** The county method: its cases under the big number and the site test under the rating. (Its band under the cutaway: lowBand.) */
  /** second: the statewide map's answer when the county central value leads (null on a day of the film); led: true then. */
  function paintCounty(result, second, led) {
    const mg = result.mgs_method, box = $("county"), test = $("test");
    box.hidden = test.hidden = $("method").hidden = !mg;
    if (!mg) { put(box, ""); put(test, ""); return; }
    // When the county central value is the big number, the box under the scale holds the second answer instead of the cases.
    box.hidden = led && !second; box.classList.toggle("led", led);
    put(box, tie(led ? second ?? "" : casesHtml(mg, result.scenario.days))); put(test, tie(siteTestHtml(mg)));
  }
  /** What the reader has left out of the answer under Change more, a form that is closed most of the time. */
  const leftOut = ({ river, walls }) => (river !== "off" && walls !== "off" ? "" : `${river !== "off" ? "The valley walls are" : walls !== "off" ? "The river is" : "The river and the valley walls are"} left out.`);
  /** The words under the big number when the county central value leads. */
  function leadRange(lead, day) {
    if (day !== null) return "The central value for that day, by the DNR county workbook. Screening estimate.";
    return `Its range is <b>${rangeWords({ p10: lead.low, p90: lead.high })}</b>, ${lead.worst < lead.best ? "across the low, central and high T cases" : "from the high-T case to the low-T case"} (${T_MEANS}). Central value from ${safe(rowWords(lead))} of the DNR county workbook. Screening estimate.`;
  }
  /** The county run keeps falling after the pump stops only where the time film shows it: more than 5 percent lower, at least 0.05 ft. */
  function leadPeak(result, site, lead, mile) {
    if (Math.abs(lead.at_mi - mile) > 1e-9) return "";
    const D = result.scenario.days, after = [1, 7, 30, 90, 180, 365].filter((d) => d <= D).map((d) => [D + d, leadOnDay(result, site, lead, D + d)]);
    const top = after.reduce((a, b) => ((b[1] ?? 0) > (a[1] ?? 0) ? b : a), [D, lead.best]);
    return top[0] > D && top[1] > lead.best * 1.05 && top[1] >= 0.05 ? `It keeps falling after the pump stops, to ${feet(top[1])} ft on day ${whole(top[0])}.` : "";
  }
  /** What the engine says about the amount to try, after the amount itself: how many gallons a minute it is, and where it comes from. */
  const whyThat = (suggest) => suggest.text.replace(/^Try [\d,]+ gallons a day/, "");
  /** The capacity sentence in two parts: the verdict, then what stands behind it. */
  function splitFirst(text) { const m = text.match(/^(One well (?:can|may|cannot) make .*? here)([;:.,].*)$/) ?? text.match(/^(.*?[^\d]\.)(\s+.*)$/); return m ? [m[1], m[2]] : [text, ""]; }
  /** A mapped fault goes first only when it would change the drop by more than a tenth. */
  function faultMatters(r) { const f = r.fault?.drop_1mi, d = r.compare[0]?.p50; return !!f && !!d && Math.abs(f / d - 1) > 0.1; }
  /** The cautions, folded under one line that says how many. "Few tests" is left out, as "How we got this" says it better, and so is the county value against the statewide map's where the answer already gives both. */
  function paintCautions(result) {
    const list = result.cautions.filter((c) => c.id !== "few_tests" && !(c.id === "county_values" && leadOf(result))).sort((a, b) => (b.id === "fault" && faultMatters(result)) - (a.id === "fault" && faultMatters(result))), box = $("cautions");
    box.hidden = !list.length; box.querySelector("summary").textContent = plural(list.length, "caution"); put(box.querySelector("ul"), list.map((c) => `<li>${tie(safe(publicWords(cautionWords(result, c))))}</li>`).join(""));
  }
  /**
   * The ranges as ruled bars on one scale, each named above its bar. The statewide map's likely range is hatched, with a
   * pin at the best estimate. The county method's range (county) is plain, with a gold dot at the central value and a black
   * diamond at the worst case, the same marks as the words above it. wide = the drawing's width in pixels.
   */
  function rangeScale(wide, span, pins, county, countyFirst) {
    const svg = $("rscale"), rows = [];
    const map = span && span.p90 > 0 ? { name: county ? "Statewide map, likely range" : "Likely range", lo: span.p10, hi: span.p90, pins, hatched: true } : null;
    const own = county && county.high > 0 ? { name: countyFirst ? "County values, the central value and its range" : "County values, range", lo: county.low, hi: county.high, pins: [county.central], worst: county.worst, worstSaid: county.worstSaid } : null;
    // The run the big number follows goes first: the county values when they lead (js/site/lead.js), else the statewide map.
    for (const r of countyFirst ? [own, map] : [map, own]) if (r) rows.push(r);
    const off = !rows.length; svg.toggleAttribute("hidden", off); if (off) return;          // an SVG element has no .hidden property, so the attribute is set
    const W = wide || 282, R = 38, axis = rows.length * R + 2, H = axis + 22, x0 = 8, x1 = W - 10;
    const most = Math.max(...rows.flatMap((r) => [r.hi, ...r.pins, r.worst ?? 0])), marks = ticks(most * 1.08, 6), top = marks.at(-1), x = (v) => x0 + Math.min(1, Math.max(0, v) / top) * (x1 - x0), step = marks[1] ?? top;
    const g = [`<defs>${hatch("rs-h", TAKEN, { gap: 3.4, width: 1 })}</defs>`];
    rows.forEach((r, i) => {
      const bar = i * R + 20, mid = bar + 6, left = f1(x(r.lo)), wide = f1(Math.max(1.5, x(r.hi) - x(r.lo)));
      g.push(label(x0, i * R + 13, r.name, "rsl", { halo: false }));
      g.push(r.hatched ? `<rect x="${left}" y="${bar}" width="${wide}" height="12" fill="${TAKEN_FILL}"/><rect x="${left}" y="${bar}" width="${wide}" height="12" fill="url(#rs-h)" stroke="${INK}" stroke-width="1"/>` : `<rect x="${left}" y="${bar}" width="${wide}" height="12" fill="${PAPER_HI}" stroke="${INK}" stroke-width="1"/>`);
      r.pins.forEach((p, k) => g.push(`<path d="M${f1(x(p))} ${bar - 3}V${bar + 15}" stroke="${INK}" stroke-width="2.2"/><circle cx="${f1(x(p))}" cy="${mid}" r="4.2" fill="${k ? PAPER_HI : GOLD}" stroke="${INK}" stroke-width="1.3"/>`));
      if (Number.isFinite(r.worst)) g.push(`<path d="M${f1(x(r.worst))} ${mid - 6}l6 6l-6 6l-6 -6z" fill="${INK}" stroke="${PAPER_HI}" stroke-width="1"/>`);
    });
    for (let v = 0, i = 0; v <= top + 1e-9; v += step / 2, i++) g.push(`<path d="M${f1(x(v))} ${axis}v${i % 2 ? 4 : 7}" stroke="${INK}" stroke-width=".9"/>`);
    g.push(`<path d="M${x0} ${axis}H${x1}" stroke="${INK}" stroke-width="1"/>`);
    // The first tick label starts at the axis and the last one ends there, so neither is cut by the edge of the drawing.
    marks.forEach((v, i) => g.push(label(x(v), axis + 20, i ? `${+v.toFixed(3)}` : "0 ft", "rsl", { anchor: !i ? "start" : i === marks.length - 1 ? "end" : "middle", halo: false })));
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("height", H); put(svg, g.join(""));
    const said = rows.map((r) => `${r.name} ${rangeWords({ p10: r.lo, p90: r.hi })}, ${r.hatched ? "best estimate" : "central value"} ${r.pins.map((p) => feet(p) + " feet").join(" or ")}${Number.isFinite(r.worst) ? `, ${r.worstSaid} ${feet(r.worst)} feet` : ""}.`);
    svg.setAttribute("aria-label", said.join(" "));
  }
  /** The answer on the screen is older than the values in the sentence, and the new one is slow: it fades, and the line under the sentence says why. */
  function paintLate() {
    const { late } = store.get(); el.classList.toggle("is-late", late);
    if (late) { $("under").textContent = LATE; speakSoon(() => LATE); }
  }
  /** Sends one line to screen readers once things are quiet. words() gives the line, and is called then. The same line is not written again: it would be read again, over the words about a well just picked. */
  function speakSoon(words) { clearTimeout(paint.said); paint.said = setTimeout(() => { const said = gone ? "" : words(); if (said && $("speak").textContent !== said) $("speak").textContent = said; }, 800); }
  /** The well is fine but the amount is not: the ground stays, no drop is drawn, and the next amount to try is one click away. */
  function refuse(result, site) {
    const dry = result.capacity.water_in_hole_ft <= 0; $("stuck").hidden = true; el.classList.remove("is-stuck"); el.classList.add("refused"); time.stop(); const drawn = standStill(result, site); curve = curveOf(drawn); lowT = days = null;
    put($("can"), `<b class="big-no">${safe(result.headline.answer)}</b> ${safe(result.headline.range)} ${dry ? "" : safe(result.capacity.sentence.split(". ").slice(1).join(". "))}${result.suggest ? `<button class="solid" type="button" data-try="${result.suggest.rate_gpd}">Try ${whole(result.suggest.rate_gpd)} gallons a day</button> ${safe(whyThat(result.suggest).trim())}` : ""}`);
    el.classList.toggle("comparing", false); more.paint(); paintFoot(result); picture(drawn, site, 0, null, null, measure()); speakSoon(() => $("can").textContent);
  }

  // ---- the drawings ---------------------------------------------------------------------------------------------
  /** The width the box of the largest amount takes at the right of the drawings, with its gap; 0 in a window where it stands above them. */
  function boxAside() { const box = $("limit"); return getComputedStyle(box).position === "absolute" ? box.offsetWidth + 24 : 0; }
  /** Room kept above the rock names at the right, so they stand under that box. */
  function keyTop() { const box = $("limit"); if (!boxAside()) return 0; return box.getBoundingClientRect().bottom - $("figwrap").getBoundingClientRect().top; }
  /**
   * The height the window leaves for the drawing, with the page at its top, so no drawing needs a scroll to be seen whole.
   * What the reader opens above it (Change more) or a notice does not make the drawing smaller. In a narrower window the
   * answer stands above the drawing, which then fits the window once it is scrolled to, under the spine that stays at the
   * top. On a phone it keeps its own height.
   */
  function roomLeft() {
    if (isPhone()) return Infinity;
    const top = $("figwrap").getBoundingClientRect().top + scrollY - openedTall();
    return Math.round(innerHeight - (top < innerHeight / 2 ? top : spineTall() + 8) - 8);
  }
  const openedTall = () => [$("more"), $("notice")].reduce((sum, part) => sum + (part.hidden ? 0 : part.offsetHeight + parseFloat(getComputedStyle(part).marginTop)), 0);
  /** How much of the window the bar that stays at the top takes: its tabs can need a second line, and on a phone it scrolls away. */
  const spineTall = () => { const bar = document.querySelector(".bind"); return bar && getComputedStyle(bar).position === "sticky" ? bar.offsetHeight : 0; };
  /** After a press of a view's button: where the answer stands above the drawing, so that the drawing starts low in the window or under it, the page goes down to it. */
  function reveal() {
    const { top } = el.querySelector(".drawn").getBoundingClientRect();
    if (top - openedTall() > innerHeight / 2) scrollBy({ top: top - spineTall() - 8, behavior: still ? "instant" : "smooth" });
  }
  /** The room every drawing of a step needs to know, read in one go: the figure's width, the box at its right, the window's height and the range scale's width. */
  function measure() {
    $("rscale").removeAttribute("hidden");          // a hidden drawing has no width; rangeScale hides it again when it has nothing to show
    return { W: Math.round($("figwrap").clientWidth), aside: boxAside(), key: keyTop(), room: roomLeft(), scale: Math.round($("rscale").clientWidth) };
  }
  /**
   * Draws the chosen view of the ground for this result, and the words under it.
   * lead: the county run the drawing follows (js/site/lead.js), or null when it follows the statewide map; at: measure().
   */
  function picture(result, site, on, day, lead, at) {
    const v = shown(); paintViews(); sizeFor(result, site, lead); if (v === "sheet" || v === "above") rockList(result, "", at);          // these two have no rock list: one left by another view would lie over them
    if (v === "sheet") { sheet?.fit?.(); paintCaption(result, v, null, lead); return; }
    const { pinned, selected, bearing, checkMile } = store.get(), { W } = at; if (!W) return;
    if (v === "above") { paintAbove(result, site, at, lead); paintCaption(result, v, null, lead); return; }
    const narrow = W < 620, view = narrow ? "front" : v;
    const aquifer = lead ? { T: lead.central.T, S: lead.central.S, leakance: lead.central.leakance ?? 0 } : null;
    if (v === "3d") { paintModel(result, site, { at, narrow, day, aquifer, lead }); return; }
    block.paint({ site, result, curve, day, view, bearing, half, selected, pinned, keyTop: at.key, room: at.room, checkMile, towns: nearby, W, aquifer, worstLine: lowT, dropOf });
    rockList(result, narrow ? "under" : "", at);
    paintCaption(result, view, block.info, lead);
  }
  /** The rock at the well as a list with its colors: under the drawing on a phone, and under the box at the right beside the 3D model. */
  function rockList(result, place, at) {
    const list = $("column"); list.hidden = !place; list.classList.toggle("beside", place === "beside"); if (!place) return;
    list.style.setProperty("--below", `${Math.round(at.key)}px`);
    const deep = place === "beside" ? model?.info?.deep ?? Infinity : Infinity;          // beside the model: only the rock it reaches
    put(list, result.column.filter((l) => l.top_ft < deep).map((l) => `<li><svg class="sw" width="26" height="16" viewBox="0 0 26 16" aria-hidden="true"><rect x=".5" y=".5" width="25" height="15" fill="${rockInk(l.code).fill}" stroke="${INK}"/></svg><span><b>${safe(layerName(l))}</b> <span class="${l.bot_ft > result.well.open_from_ft && l.top_ft < result.scenario.depth_ft ? "open" : ""}">${whole(l.top_ft)} to ${whole(l.bot_ft)} ft</span></span></li>`).join(""));
  }
  /** The 3D model. It is given the numbers the words beside it show: the curve of the big number, and each neighbor's own drop. */
  function paintModel(result, site, { at, narrow, day, aquifer, lead }) {
    const { pinned, selected, bearing, checkMile } = store.get(), { W } = at, list = () => rockList(result, narrow ? "under" : "beside", at); list(); paintCaption(result, "3d", model?.info, lead);
    if (!model) return;
    const wide = W - at.aside; $("figwrap").style.setProperty("--beside", `${wide}px`);
    const under = [".m3-tools", ".keyline"].reduce((sum, q) => sum + ($("figwrap").querySelector(q)?.offsetHeight ?? 0), 0) + 20;
    // In a narrow window of a computer (a page zoomed to 200 percent) the model and its buttons fit the window together. A phone's window changes its height with every scroll, so there only the width counts.
    const low = touch ? Infinity : Math.max(200, innerHeight - spineTall() - under - 8), tall = narrow ? Math.round(Math.min(W * 0.85, low)) : Math.max(260, Math.min(620, at.room - under));
    model.paint({ site, result, curve, said: $("big").textContent, day, on: day ?? result.scenario.days, bearing, half, selected, pinned, checkMile, towns: nearby, aquifer, worstLine: lowT, dropOf, tall, wide });
    list(); paintCaption(result, "3d", model.info, lead);
  }
  /** The drop the screen gives for a neighbor: on the film's day, or when the pump stops. */
  const dropOf = (n) => (!n.drop ? null : days ? days.get(n.id) ?? 0 : n.drop.p50);
  /** The same with its day, for the words about one well; null on the day the pump stops. */
  const filmOf = (n) => (days ? { day: dayShown(store.get()), drop: dropOf(n) } : null);
  /** The line the big number and the rings are read along where the drop differs by direction (a river, a valley wall, a second well); null where it is the same all round. */
  const readAlong = (result) => (result.method.boundaries.length ? "along the valley" : result.scenario.others.length ? bearingWord(result.profile.bearing_deg) : null);
  /** The same in a table or a caption, away from the sentence that names the well: "east of the well". */
  const lineWords = (result) => readAlong(result)?.replace(/^(north|south|east|west)+$/, "$& of the well") ?? null;
  /** From above: the land around the well with the drop at each ring, and a table of the drop by distance. */
  function paintAbove(result, site, at, lead) {
    const box = $("above"), svg = box.querySelector("svg"), size = Math.max(280, Math.min(at.W - (isPhone() ? 0 : 300), 620, at.room)), { selected, bearing } = store.get(), day = dayShown(store.get()), rings = ringsFor(half), line = lineWords(result), dropAt = `Drop ${line ? `${line} ` : ""}at`;
    const drops = Object.fromEntries(rings.map((r) => [r, `${feetShort(readCurve(curve.mi, curve.p50, r))} ft`]));
    svg.setAttribute("viewBox", `0 0 ${size} ${size}`); svg.setAttribute("width", size); svg.setAttribute("height", size);
    put(svg, drawPlan({ result, site, size, reach: half * 1.04, rings, ringDrops: result.still ? null : drops, cutLine: { bearing, half }, selected, towns: nearby, id: "ab", dropOf }));
    svg.setAttribute("aria-label", `The land around the well from above, ${whole(2 * half)} miles across, north up.${result.still ? "" : ` ${dropAt} ${rings.map((r) => `${mileWords(r)}: ${drops[r]}`).join(", ")}.`}`);
    if (lead) {
      // The county run: its central value and worst case at each ring, on the day shown.
      const list = (lead.central.rings ?? []).map((r) => ({ mi: r.mi, p50: readCurve(curve.mi, curve.p50, r.mi), worst: readCurve(curve.mi, curve.p90, r.mi) }));
      put(box.querySelector("table"), result.still ? "" : `<thead><tr><th scope="col">${dropAt}</th><th scope="col" class="tab">${day === null ? "Central value" : `Day ${Math.round(day)}, central`}</th><th scope="col" class="tab">${lowT.replace("low T", "low&nbsp;T")}</th></tr></thead><tbody>${list.map((r) => `<tr><td>${mileWords(r.mi)}</td><td class="tab">${feetShort(r.p50)} ft</td><td class="tab">${feetShort(r.worst)} ft</td></tr>`).join("")}</tbody>`);
      return;
    }
    const list = day === null ? result.rings : dropsOnDay(result, site, day).rings, ranged = day === null && !rangeless(result);
    put(box.querySelector("table"), result.still ? "" : `<thead><tr><th scope="col">${dropAt}</th><th scope="col" class="tab">${day === null ? "Best" : `Day ${Math.round(day)}`}</th>${ranged ? '<th scope="col" class="tab">Likely range</th>' : ""}</tr></thead><tbody>${list.map((r) => `<tr><td>${mileWords(r.mi)}</td><td class="tab">${feetShort(r.p50)} ft</td>${ranged ? `<td class="tab">${noRange(result, r) ? "none given" : rangeWords(r)}</td>` : ""}</tr>`).join("")}</tbody>`);
  }
  /** The key, the scale words and the numbered caption under the drawing. */
  function paintCaption(result, view, info, lead = null) {
    const counts = result.counts?.by_kind ?? {}, blue = result.neighbors.some((n) => n.drop), red = result.neighbors.some((n) => n.drop && dropOf(n) > result.scenario.limit_ft), sheetView = view === "sheet", solid = view === "3d";
    put($("key"), sheetView || (solid && model?.isFlat) ? "" : Object.keys(counts).sort((x, y) => counts[y] - counts[x]).slice(0, 4).map((k) => `<span>${wellKey(k)} ${wellKind(k).short}</span>`).join("") + (blue ? `<span>${wellKey("domestic", HYDRO)} Same aquifer</span>` : "") + (red ? `<span>${wellKey("domestic", RED)} Drops more than ${result.scenario.limit_ft} ft</span>` : "")
      + secondKey(result, view)
      + (solid ? `<span>${tubeKey(HYDRO)} Water in a well</span>${result.still ? "" : `<span>${tubeKey(GOLD)} Water this pumping takes</span>`}<span>${tubeKey(PAPER_HI)} No water level on record</span>` : ""));
    $("meta").hidden = sheetView; $("wide").textContent = `${whole(2 * half)} miles across`; $("smaller").setAttribute("aria-disabled", half === HALVES[0]); $("larger").setAttribute("aria-disabled", half === HALVES.at(-1));
    $("turn").hidden = false; $("meta").classList.toggle("flat-only", solid && Boolean(model?.isFlat)); $("scale").textContent = info && view !== "above" ? `${result.still ? "" : `1 ft of drop is drawn as ${whole(info.exag)} ft of rock. `}Depth is drawn about ${whole(info.ve)} times taller than distance.` : "";
    const place = result.place.county ? `the well in ${safe(countyLabel(result.place.county))}` : "the well", from = bearingWord(store.get().bearing + 180), to = bearingWord(store.get().bearing);
    const by = lead ? ", by the DNR county workbook's central value" : "";
    const high = lead ? `the ${lowT.replace(/^./, (c) => c.toLowerCase())}` : "the high end of the likely range";          // the dotted line, which a day of the film has not
    const water = result.still ? "No drop is drawn: one well cannot make this amount here."
      : info?.field ? `Gold hatching is the water this pumping takes from the level in wells${by}, drawn along the cut; with a river, a valley wall or a second well the drop differs by direction.`
      : `Gold hatching is the water this pumping takes from the level in wells${by}${rangeless(result) ? "" : info?.range ? `; the dotted line is ${high}` : `; ${high} is drawn for the day the pump stops only`}.`;
    // The county runs give no drop at each well, so the wells keep the statewide map's colors inside rings of the county value.
    const line = lineWords(result), colors = leadOf(result) && blue ? " The wells are colored by the statewide map, the second answer." : "";
    const cut = `The ground at ${place}, cut ${from} to ${to} through the well${view === "front" ? ", seen straight on" : ""}. ${water}`;
    const above = `The land around ${place} from above, north up. ${line ? `The numbers on the rings are the drop ${line} at each distance${by}. In other directions the drop differs.` : `The rings mark the drop at each distance${by}.`} The red dashed line is where the cutaway cuts, ${from} to ${to}.`;
    const sheetWords = `The place from above, with a section cut through ${place} below it.${result.still ? "" : lead ? " The drop is by the DNR county workbook's central value." : ""}`;
    put($("cap"), caption(1, (solid ? solidWords(result, place, info, by) : sheetView ? sheetWords : view === "above" ? above : cut) + colors));
  }

  /** The second well in the key, with the mark the drawing gives it; nothing where the drawing does not hold it. */
  function secondKey(result, view) {
    const { site, bearing } = store.get(), from = { point: site.point, bearing: view === "above" ? 90 : bearing };
    const drawn = view !== "front" && result.scenario.others.some((o) => { const [x, y] = toCut(from, o.lat, o.lon); return Math.abs(x) < half && Math.abs(y) < half && (view !== "cut" || y > 0); });
    const mark = view === "3d" ? `<svg class="si" width="14" height="12" viewBox="0 0 14 12" aria-hidden="true"><rect x="1" y="1" width="12" height="10" fill="${GOLD}" stroke="${INK}" stroke-width="1.6"/></svg>` : `<svg class="si" width="16" height="16" viewBox="-8 -8 16 16" aria-hidden="true">${pumpSymbol(0, 0, 0.7)}</svg>`;
    return drawn ? `<span>${mark} Second well</span>` : "";
  }
  /** A well's tube in the key of the 3D model. */
  const tubeKey = (fill) => `<svg class="si" width="8" height="15" viewBox="0 0 8 15" aria-hidden="true"><rect x="1" y="1" width="6" height="13" fill="${fill}" stroke="${INK}" stroke-width="1.2"/></svg>`;
  /** The caption under the 3D model. */
  function solidWords(result, place, info, by) {
    if (model?.isFlat) return `The ground at ${place}, cut west to east, 20 miles across. The solid blue line is the water level with this pumping${by}; the dashed line is the level before.`;
    const from = bearingWord(store.get().bearing), to = bearingWord(store.get().bearing + 90);
    return `The ground at ${place} with the quarter between ${from} and ${to} cut away. ${result.still ? "No drop is drawn: one well cannot make this amount here." : `The blue surface is the water level with this pumping${by}${info?.field ? ", worked out in every direction" : ""}.`} Every well on record that stands in the cut hangs at its true depth, and the drop in it is drawn at the depth scale (at least a thin line), not stretched like the cone. Point at a well for what it is; Turn the cut opens another quarter.`;
  }

  // ---- the map of wells (Figure 3) ------------------------------------------------------------------------------
  const wmap = $("wmap"), mapTip = $("mapfig").querySelector(".hovertip");
  function paintMap(result, site) {
    const size = Math.round(wmap.parentElement.clientWidth); if (!size || !site) return;
    const reach = (result.scenario.radius_mi ?? 5) * 1.16, { selected } = store.get(), radius = result.scenario.radius_mi ?? 5;
    wmap.setAttribute("viewBox", `0 0 ${size} ${size}`); wmap.setAttribute("width", size); wmap.setAttribute("height", size);
    put(wmap, drawPlan({ result, site, size, reach, rings: [1, radius], selected, towns: nearby, id: "wm", dropOf }));
    const c = result.counts ?? { total: 0, reached: 0 }, t = countsByKind(result), over = result.neighbors.filter((n) => n.drop && dropOf(n) > result.scenario.limit_ft).length;
    wmap.setAttribute("aria-label", `Map of the ${plural(c.total, "well")} on record within ${radius} miles of the well. ${c.reached ? `${whole(c.reached)} in the same aquifer.` : ""}`);
    put($("counts"), `<thead><tr><th scope="col">Wells on record</th><th scope="col" class="tab">1 mi</th><th scope="col" class="tab">${t.far} mi</th></tr></thead><tbody>${t.rows.map((r) => `<tr><td>${wellKey(r.kind)} ${safe(r.name)}</td><td class="tab">${whole(r.near)}</td><td class="tab">${whole(r.all)}</td></tr>`).join("")}</tbody>`);
    const blue = !c.reached ? "None of them is in the same aquifer." : c.reached === 1 ? "Blue is the one in the same aquifer." : `Blue are the ${whole(c.reached)} in the same aquifer.`;
    put($("map-cap"), caption(3, `The ${plural(c.total, "well")} on record within ${radius} miles. ${blue}${over ? ` Red ${over === 1 ? "drops" : "drop"} more than ${result.scenario.limit_ft} ft.` : ""} Hover a well for what it is. Clicking never moves the map.${leadOf(result) && c.reached ? " The wells are colored by the statewide map, the second answer." : ""}`));
  }
  /** Hover names a well on either map; a click only picks it. */
  function mapHover(svg, tip) {
    const wellAt = (e) => { const g = e.target.closest?.(".w"); return g && store.get().result?.neighbors.find((n) => n.id === g.dataset.id); };
    svg.addEventListener("pointermove", (e) => { const n = wellAt(e); if (!n) { tip.hidden = true; return; } const b = svg.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top; tip.innerHTML = wellNote(n, store.get().result, filmOf(n)); tip.hidden = false; tip.style.transform = `translate(${f1(Math.min(Math.max(0, x + 14), b.width - tip.offsetWidth))}px, ${f1(Math.max(0, y - tip.offsetHeight - 10))}px)`; });
    svg.addEventListener("pointerleave", () => { tip.hidden = true; });
    svg.addEventListener("click", (e) => { const n = wellAt(e); if (n) store.set({ selected: store.get().selected === n.id ? null : n.id }); });
  }
  mapHover(wmap, mapTip); mapHover($("above").querySelector("svg"), $("above").querySelector(".hovertip"));
  const held = { more: store.asked }, lowTime = painter($("film"), () => time.paint(), held), lowWells = painter($("wells"), () => ledger.paint(days), held);
  const lowMap = painter($("mapfig"), () => { const { result, site } = store.get(); if (result?.ok) paintMap(result, site); }, held);
  /** The band under the cutaway: how the county method ran. A list opened in it stays open while a well is picked or the film plays. */
  const paintBand = () => { const { result } = store.get(); if (result?.mgs_method) put($("method"), tie(bandHtml(result.mgs_method, result))); }, lowBand = painter($("method"), paintBand, held);

  /** The line under the figures: what kind of answer this is, the engine and data, and the method. */
  let told = null;
  function paintFoot(result) {
    if (told !== result.meta?.engine_version + "|" + result.meta?.data_date) { told = result.meta?.engine_version + "|" + result.meta?.data_date; colophon($("colophon"), result); }
    const m = result.meta ?? {}, method = result.method;
    $("foot").textContent = `Screening estimate. Engine ${m.engine_version ?? "not available"}, values ${m.values_version ?? "not available"}, data of ${longDate(m.data_date)}.${method ? ` Method ${method.code}: ${method.equation}.` : ""}`;
  }

  // ---- when there is no answer -------------------------------------------------------------------------------------------
  function stuck({ title, text, buttons = [], column = [] }) {
    const box = $("stuck"); el.classList.add("is-stuck"); el.classList.remove("refused"); speakSoon(() => `${title}. ${text}`); box.hidden = false; time.stop();
    box.innerHTML = `<h2>${safe(title)}</h2><p>${safe(text)}</p><div class="acts"></div>${column.length ? "<h3>The rock here, top to bottom</h3><ol class=\"stack\"></ol>" : ""}`;
    box.querySelector(".acts").append(...buttons.map(([label, run], i) => { const b = document.createElement("button"); b.type = "button"; b.className = i ? "line" : "solid"; b.textContent = label; b.addEventListener("click", run); return b; }));
    box.querySelector(".stack")?.append(...column.map((l) => { const li = document.createElement("li"); li.innerHTML = `<svg class="sw" width="44" height="32" viewBox="0 0 44 32" aria-hidden="true"><rect x=".5" y=".5" width="43" height="31" fill="${rockInk(l.code).fill}" stroke="${INK}"/></svg><b>${safe(l.name)}</b><span>${whole(l.top_ft)} to ${whole(l.bot_ft)} ft</span>`; return li; }));
  }
  /** A place or well the method cannot answer for, with a way forward. */
  function cannot(result) {
    const column = result.column, out = !result.place.in_missouri, water = column.filter((l) => l.role === "aquifer" && l.bot_ft - l.top_ft > 5);
    const deep = water.map((l) => [`Go to ${whole(l.bot_ft)} ft, ${ROCKS[l.code].short}`, () => change({ depth_ft: Math.round(l.bot_ft), casing_ft: null, unit: null })]).slice(0, 4);
    stuck({ title: out ? "This spot is outside Missouri" : !column.length ? "No rock layers are mapped here" : "No answer for this well yet", text: out ? "The rock layers, wells and values stop near the state line. Pick a point inside the state." : result.problems.join(" "),
      buttons: out ? [["Pick on the state map", () => go("home")], ["Go to the nearest spot in Missouri", nearest]] : /casing covers/i.test(result.problems[0]) ? [["Use the estimated casing", () => change({ casing_ft: null })], ...deep] : /not mapped as an aquifer|override|above zero|negative/i.test(result.problems[0]) ? [["Clear the changes", () => change({ T_override: null, S_override: null, leakance_override: null, unit: null, casing_ft: null })], ...deep] : [...deep, ["Pick another place", () => go("home")]], column });
    more.paint();
  }
  /** The closest point just inside the state line. */
  function nearest() { const { site, scenario: s } = store.get(), [lon, lat] = site.place.state_line_at, turn = Math.atan2((lon - s.lon) * Math.cos(s.lat * Math.PI / 180), lat - s.lat) * 180 / Math.PI, q = placeAlong({ lat, lon }, 1, turn); go("site", { lat: q.lat, lon: q.lon }); }
  function nowhere() { el.innerHTML = '<section class="empty"><h1>Pick a place first</h1><p>Search for a town, county or river above, type coordinates like 38.02, -94.29, or point at the state map.</p><button class="solid" type="button">Open the state map</button></section>'; el.querySelector("button").addEventListener("click", () => go("home")); }

  // ---- while a place loads: its ground is laid down, bed by bed, over the old drawing of whichever view shows ----------------
  let layer = 0, laid = 0;
  function lay(on) {
    const box = $("laying"); if (!on) { clearTimeout(layer); layer = 0; if (!box.hidden) { box.hidden = true; el.classList.remove("is-loading"); } return; }
    if (layer) return; $("stuck").hidden = true; el.classList.remove("is-stuck"); layer = setTimeout(() => {
      box.hidden = false; el.classList.add("is-loading"); el.classList.toggle("blank", !store.get().result); laid = performance.now(); const c = box.querySelector("canvas"), g = c.getContext("2d"), W = c.width = 1120, H = c.height = 620, words = box.querySelector("p");
      const beds = [["PCB", 78], ["STF", 70], ["SCU", 46], ["OZL", 120], ["OZM", 92], ["OCU", 34], ["MIS", 84], ["PEN", 62]], text = ["Reading the rock layers", "Finding the wells on record", "Tracing streams and valleys", "Working out the drop"];
      const say = (t, s) => { words.textContent = t - laid > 5000 ? "Still reading the files for this place. A slow connection takes longer." : text[Math.min(3, Math.floor(s / 3))] + "."; };
      // A frame's own time can be a little before the message was laid, so the time since then is never under 0.
      let down = false;                              // true once every bed lies still: from then on only the words change
      const step = (t) => { if (box.hidden || gone) return; const s = still ? 99 : Math.max(0, t - laid) / 170; say(t, s); if (down) { setTimeout(() => step(performance.now()), 400); return; } down = s > beds.length; g.clearRect(0, 0, W, H); let y = H; beds.forEach(([code, h], i) => { const p = Math.min(1, Math.max(0, s - i)), e = 1 - (1 - p) ** 3; if (!p) return; const top = y - h * e, wave = (x) => top + 9 * Math.sin(x / 150 + i * 0.35) * e, low = y; g.globalAlpha = 1; paintBed(g, code, 0, W, wave, i ? (x) => low + 9 * Math.sin(x / 150 + (i - 1) * 0.35) : () => H, 26, 2.2); y = top; }); requestAnimationFrame(step); };
      requestAnimationFrame(step);
    }, 140);
  }

  // ---- keep in step -----------------------------------------------------------------------------------------------------------
  stops.push(store.subscribe((_, keys) => {
    if (keys.some((k) => ["result", "status", "day", "checkMile", "selected", "pinned", "scenario", "site", "bearing", "notice"].includes(k))) paint(keys);
    if (keys.includes("camera") || keys.includes("view")) { paintViews(); if (store.get().result) paint(["result"]); }
    if (keys.includes("late") || store.get().late) paintLate();          // after paint(), which writes the line under the sentence
  }));
  const byKey = (e) => { if (e.key === "Escape" && store.get().selected) store.set({ selected: null }); }; el.addEventListener("keydown", byKey);
  let width = 0; const watch = new ResizeObserver(() => { const w = el.clientWidth; if (w === width) return; width = w; const { result } = store.get(); if (result) paint(["result"]); }); watch.observe(el);
  // A taller or lower window has more or less room for the drawing. (On a phone the height changes with every scroll, and the drawing does not use it.)
  let tall = innerHeight; const onTall = () => { if (innerHeight === tall || isPhone()) return; tall = innerHeight; if (store.get().result) paint(["result"]); }; addEventListener("resize", onTall);
  document.fonts.ready.then(() => { if (!gone && store.get().result) paint(["result"]); }); paintViews(); paint(["result", "site"]);
  const deeper = mountDeeper(el, ctx);
  // The next questions, in words. A click goes down the page to that question.
  el.querySelector("#next ul").innerHTML = askNext().map((q) => `<li><button type="button" data-next="${q.id}">${q.short}${ARROW}</button></li>`).join("");
  $("next").addEventListener("click", (e) => { const b = e.target.closest("[data-next]"); if (b) deeper.show(b.dataset.next); });
  // The review packet and run receipt tools sit under the answer (js/run/receipt-bridge.js, filled in by the packet task).
  let tools = null; try { tools = mountRunTools($("run-tools"), { store, go }); } catch (error) { console.error(error); }
  return { unmount() { gone = true; deeper.unmount(); stops.forEach((f) => f()); watch.disconnect(); removeEventListener("resize", onTall); time.unmount(); [lowTime, lowWells, lowMap, lowBand].forEach((p) => p.stop()); clearTimeout(layer); clearTimeout(pairing); sheet?.unmount?.(); stop3d(); block.end(); tools?.unmount?.(); } };
}
