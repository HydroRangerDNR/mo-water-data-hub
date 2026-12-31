// The opening screen, laid out as the printed atlas plate (D1): the question with its gold dial and the rock legend on the left;
// Figure 8.1, Missouri as a block cut at the chosen depth, in the middle; the starting sites, Figure 8.2 (the rock column with
// the gold depth handle) and the Explanation on the right; Figure 8.3, section A-A', under the block. The markup follows the
// figure numbers (8.1, 8.2, 8.3), so they are read in order; the grid in css/home.css puts each part in its place.
// Pointing at the map names the place; clicking drills a well there and opens the site screen. The map never moves or zooms.
import { dial } from "../lib/dial.js";
import { whole, safe } from "../lib/format.js";
import { loadGround, loadLayers, loadLens, loadConditions, sliceCells, columnAt, shares } from "./data.js";
import { makeSolid, FLOOR_FT } from "./solid.js";
import { widest, placeNames, townBoxes } from "./names.js";
import { rockQuestion, wellQuestions, byCounty, percent, SAY, capital } from "./questions.js";
import { readWater, layMarks, drawMarks, markNear, markBoxes, alsoHere, icon, DROUGHT } from "./water.js";
import { makeRuler } from "./ruler.js";
import { swatch, rockStyles, canvasPatterns } from "./tiles.js";
import { countyTable } from "./table.js";
import { makeFrame, pumpIcon, milesPerDegLon } from "./frame.js";
import { makeSection } from "./section.js";
import { riverNames } from "./rivers.js";
import { PATTERNS, INK, GOLD, PAPER_HI } from "./inks.js";

const STARTS = [["Vernon County", "a deep well under shale", 38.0191, -94.2937], ["Sugar Creek", "Missouri River sand", 39.13274, -94.43694], ["Sikeston", "the Bootheel's thick sand", 36.88, -89.59]];
/** Section A-A' runs along the latitude of the first starting site, the Vernon County test well. */
const SECTION_LAT = STARTS[0][2];
/** Where the pointer rests until the reader moves it: a spot near the middle of the state, on the line of section A-A'. */
const REST = [38.02, -92.75];
const ORDER = ["rock", "drop", "well", "evidence", "water"];
const ASKS = { rock: "What rock is down there?", drop: "How far would a million gallons a day pull water down?", well: "Can one well make that much?", evidence: "How good is the evidence?", water: "Where are streams and wells below normal?" };
/** The same questions as links in Ask next: each stands on its own and fits one line. The water question goes to Plate 1,
    in the words of the hub's own Ask next for that plate. */
const LINKS = { ...ASKS, drop: "How far would a big well pull water down?", well: "Can one well make a million gallons a day?", water: "Which rivers are lowest for the date?" };
/** Today's water is Plate 1 of the atlas, so Ask next sends that question there. */
const WATER_PLATE = { href: "../index.html#/overview", plate: "Plate 1" };
/** Cut faces: the block's floor is this share of its width below the top, the printed plate's proportion. */
const THICK = 0.143;
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const ease = (t) => 1 - (1 - t) ** 3;

const PAGE = `
  <div class="ask">
    <h1 tabindex="-1"></h1><span class="dial park" aria-hidden="true"></span>
    <p class="answer">Loading the rock layers.</p><p class="tap">Tap anywhere on the map to drill a well there.</p>
    <ul class="legend"></ul><p class="hide" id="share-how">Point at a row, or move the keyboard to it, to light that rock on the block.</p><p class="also" hidden></p><p class="note"></p><p class="to-table"><button type="button" class="plain by-county"></button></p>
    <nav class="others" aria-label="Questions about Missouri"><h2 class="h-ask">Ask next</h2><ul class="next"></ul></nav>
  </div>
  <figure class="plate" aria-labelledby="fig-1">
    <div class="stand"><canvas class="block"></canvas><svg class="atlas" aria-hidden="true"></svg><canvas class="touch" tabindex="0" role="application"></canvas>
      <div class="callout" hidden></div><p class="wait" role="status">Loading the rock layers</p></div>
    <figcaption id="fig-1"></figcaption>
  </figure>
  <aside class="side">
    <h2 class="h-side">Or start at one of these</h2>
    <ul class="starts">${STARTS.map(([a, b], i) => `<li>${pumpIcon()}<span><button type="button" data-start="${i}">${a}</button><small>${b}</small></span></li>`).join("")}</ul>
    <figure class="colfig" aria-labelledby="fig-2"><div class="ruler"></div><figcaption id="fig-2"></figcaption></figure>
    <section class="explain" aria-label="Explanation of patterns"><h2 class="h-side">Explanation</h2><p>Each rock unit has its own color and its own pattern, so no unit is told by color alone.</p><ul></ul></section>
  </aside>
  <figure class="secfig" aria-labelledby="fig-3"><div class="scroller"><div class="sec"></div></div><figcaption id="fig-3"></figcaption></figure>
  <section class="counties" hidden></section>
  <p class="foot">Depth is measured down from the land surface. Screening estimate. Missouri only.</p><p class="hide" aria-live="polite" data-say></p>`;

let drillNow = null;
/**
 * For the place search in the header: drills at a place with the same move as a click on the map, then opens the site screen.
 * Gives true when it has taken over, false when this screen is not open or not ready; the caller then opens the site screen itself.
 */
export function drillTo(lat, lon) { return drillNow ? drillNow(lat, lon) : false; }

/** Files stay loaded, so coming back to this screen is quick. Three parts, each shown as soon as it is here: the land, the answer maps, the rock layers (the largest). */
const kept = { ground: null, lenses: null, layers: null };
/** A file the rock question can do without: when it is missing, only the questions that need it say so. */
const spare = (file) => file.catch((error) => { console.error(error); return null; });
const tryTo = (work) => { try { work(); } catch (error) { console.error(error); } };
async function loadLenses(ground) { const all = Object.keys(ground.index.lenses), [conditions, ...lens] = await Promise.all([spare(loadConditions()), ...all.map((k) => spare(loadLens(ground.index, k)))]); return { conditions, files: Object.fromEntries(all.map((k, i) => [k, lens[i]])) }; }

export function mount(el, ctx) {
  el.classList.add("home"); el.innerHTML = PAGE;
  const $ = (s) => el.querySelector(s), from = new URLSearchParams(location.hash.split("?")[1] ?? "");
  const asked = from.has("depth") ? parseFloat(from.get("depth").replace(/,/g, "")) : null;
  /** Keeps a depth inside the block. */
  const fit = (v) => (Number.isFinite(v) ? Math.min(FLOOR_FT, Math.max(0, v)) : 600);
  /** Says so when a typed depth or one in a link could not be used as given. */
  const outside = (v) => (v === null || (v >= 0 && v <= FLOOR_FT) ? "" : Number.isFinite(v) ? `The cut goes from 0 to ${whole(FLOOR_FT)} feet, so ${whole(v)} was read as ${whole(fit(v))}.` : "That depth could not be read, so the cut is at 600 feet.");
  const S = { ask: ORDER.includes(from.get("ask")) ? from.get("ask") : "rock", depth: 0, want: asked === null ? 600 : fit(asked), table: from.get("as") === "table", show: "all", said: outside(asked), focus: null, spot: null, mark: null, touch: false, resting: false, keys: false };
  let ground, solid, frame, section, layers, ruler, water, rivers = null, depthDial = null, qs = {}, groups, cells, gone = false, frame1 = 0, glide = 0, names = new Map(), rows = new Map(), busy = false, faceKey = "", sayTimer = 0, urlTimer = 0, tableTimer = 0, drawnSet = "", drillTiles = null;
  $("h1").textContent = S.ask === "rock" ? `What rock is ${whole(S.want)} feet down?` : ASKS[S.ask];
  const stand = $(".stand"), base = $(".block"), top = $(".touch"), tip = $(".callout"), t = top.getContext("2d");
  const small = () => stand.clientWidth < 520, coarse = () => matchMedia("(pointer: coarse)").matches;
  const q = () => qs[S.ask], cutting = () => S.ask === "rock" && S.depth > 0;

  // ---- drawing -------------------------------------------------------------------------------------------------
  /** Asks for one redraw on the next frame. */
  const redraw = () => { frame1 ||= requestAnimationFrame(() => { frame1 = 0; paint(); }); };
  function paint() {
    if (!solid || gone) return;
    const start = performance.now(), one = q(); let share = null, moving = false, list = [];
    if (S.ask === "rock" && layers) { cells = sliceCells(layers, ground.county, S.depth, cells ?? new Uint8Array(ground.county.length)); }
    const now = S.ask === "rock" ? layers && cells : one?.cells;
    if (one && now) {
      if (S.ask === "water" ? S.show === "all" || S.show === "drought" : S.ask !== "rock") { const key = S.ask + S.focus + S.show + solid.box.w; if (key !== faceKey) { solid.setFace(now, one.classes, S.focus); faceKey = key; } } else if (faceKey) { solid.setFace(null); faceKey = ""; }
      share = shares(now, ground.grid, one.classes.length);
      const spots = cutting() || (S.ask !== "rock" && S.ask !== "water") || S.show === "drought" ? widest(now, ground.grid, one.classes.length, S.ask !== "rock") : [];
      list = placeNames(spots, one.classes.map((k) => ({ ...k, label: k.tag ?? k.label })), solid, ground.grid, { small: small(), avoid: townBoxes(solid, small()) }); const fresh = new Map();
      // Names glide to their new places as the cut moves, and fade in where they are new.
      for (const n of list) { const old = names.get(S.ask + n.i), far = !old || Math.hypot(old.x - n.x, old.y - n.y) > 90; if (old && !far && !calm()) { const dx = n.x - old.x, dy = n.y - old.y; if (Math.hypot(dx, dy) > 0.6) { n.x = old.x + dx * 0.3; n.y = old.y + dy * 0.3; moving = true; } n.alpha = Math.min(1, old.alpha + 0.2); } else n.alpha = calm() ? 1 : 0.35; if (n.alpha < 1) moving = true; fresh.set(S.ask + n.i, n); }
      names = fresh;
    }
    const marks = S.ask === "water" && water ? spread() : null; if (marks) thinned(marks);
    const took = solid.draw({ depth: S.depth, focus: S.ask === "rock" ? S.focus : null, blade: moves(), over: (c) => { if (marks && S.depth < 1) drawMarks(c, marks, solid, S.show, S.mark, small()); } });
    frame.draw({ depth: S.depth, sunk: solid.sunk(S.depth), names: [...names.values()], keepClear: marks ? markBoxes(marks) : [], starts: S.ask === "water" ? [] : STARTS, small: small(), section: SECTION_LAT, rivers });
    ruler.draw({ depth: S.depth, column: core(), active: S.ask === "rock" }); words(share); captions(); paintTouch();
    section?.draw(sectionSize());
    window.__home = { slice: took, frame: performance.now() - start };
    if (moving) redraw();
  }
  /** Where the water marks go for what is being shown. */
  const spread = () => layMarks(water, solid, S.show === "drought" ? "none" : S.show, small(), townBoxes(solid, small()));
  /** Says how many marks had room. */
  function thinned({ placed, total }) { const p = $(".thin"), text = placed.length < total ? `${placed.length} of ${total} marks have room; the rest are left out by chance, wet or dry. ${S.show === "all" ? "Pick streams or wells to see more of them." : ""}` : ""; if (p && p.textContent !== text) p.textContent = text; }
  /** The place whose rock column Figure 8.2 shows: the pointed place, or where the pointer rests. */
  function corePlace() { return S.spot && !S.spot.out && S.spot.wall === undefined && !S.resting ? { lat: S.spot.lat, lon: S.spot.lon, rests: false } : { lat: REST[0], lon: REST[1], rests: true }; }
  function core() { if (!layers) return null; const p = corePlace(), i = ground.grid.cell(p.lat, p.lon); if (i < 0 || ground.county[i] === 255) return null; return { list: columnAt(layers, i, FLOOR_FT), name: ground.shapes.counties[ground.county[i]][0], rests: p.rests }; }
  /** How many times taller than distance the block's depth is drawn, from the plan's own width in miles. */
  const stretch = () => { const b = solid.box, mid = (ground.shapes.south + ground.shapes.north) / 2, widthFt = (ground.shapes.east - ground.shapes.west) * milesPerDegLon(mid) * 5280; return Math.round((b.thick * b.w / FLOOR_FT) / (b.w / widthFt) / 10) * 10; };

  /** The numbered captions, written from what is on the screen. */
  function captions() {
    const d = Math.round(S.depth), f = whole(FLOOR_FT), point = coarse() ? "Tap a county for its name, then drill a well there." : "Hover a county for its name; click it to drill a well.", sec = "The red line marks section A–A′.";
    const one = S.ask === "rock" ? (d > 0 ? `Missouri as a block cut ${whole(d)} feet below the land. The top is the rock at ${whole(d)} feet; the cut faces show the rock from ${whole(d)} to ${f} feet, drawn about ${stretch()} times taller than distance. The dotted line is where the land stood.`
      : `Missouri as a block, from the land surface down to ${f} feet. The faces show the rock under the land, drawn about ${stretch()} times taller than distance.`)
      : `Missouri, each place shaded by the answer to the question on the left. The faces show the rock from the land down to ${f} feet, drawn about ${stretch()} times taller than distance.`;
    set($("#fig-1"), `<b>Figure 8.1.</b> ${one} ${point} ${sec}`);
    const c = core(); set($("#fig-2"), c ? `<b>Figure 8.2.</b> Rock under ${safe(c.name)}, where the pointer ${c.rests ? "rests" : "is"}. Layer tops are known to tens of feet at best.` : `<b>Figure 8.2.</b> Rock column under the pointer. ${layers ? "Point at a place in Missouri to see its rock." : "Loading the rock layers."}`);
    const st = section?.stretch, rest = restCounty(), along = `${SECTION_LAT.toFixed(2)}° north`;
    set($("#fig-3"), `<b>Figure 8.3.</b> Section A–A′ along ${along}, through the Vernon County test well${rest ? ` and ${safe(rest)}` : ""}${sectionSize().aligned ? ", at the map's scale across" : ""}. ${d > 0 && S.ask === "rock" ? `The dashed line is ${whole(d)} feet below the land, the level mapped in Figure 8.1.` : "The heavy line is the land surface; pull the gold handle to draw the cut."}${st ? ` Depth is drawn about ${st} times taller than distance.` : ""}`);
  }
  const set = (node, html) => { if (node.dataset.is !== html) { node.dataset.is = html; node.innerHTML = html; } };
  /** The county where the pointer rests, which section A-A' also crosses. */
  const restCounty = () => { if (!ground) return null; const i = ground.grid.cell(...REST); return i >= 0 && ground.county[i] !== 255 ? ground.shapes.counties[ground.county[i]][0] : null; };
  /** The section shares the block's pixels across when it stands under it; on a narrow screen it scrolls at its own scale. */
  function sectionSize() {
    const wide = stand.clientWidth >= 520, sh = ground.shapes;
    if (wide) return { depth: S.ask === "rock" ? S.depth : 0, x: (lon) => solid.pointOf(SECTION_LAT, lon)[0], width: stand.clientWidth, aligned: true };
    const width = 680, w = width * 0.96; return { depth: S.ask === "rock" ? S.depth : 0, x: (lon) => width * 0.02 + (lon - sh.west) / (sh.east - sh.west) * w, width, aligned: false };
  }

  /** The question, its answer, the legend and the notes. */
  function words(share) {
    const one = q(); if (!one || !share) return;
    if (depthDial && S.ask === "rock") { const v = Math.round(glide ? S.want : S.depth); depthDial.set(v); $("h1").classList.toggle("long", v >= 1000); }
    let depth = Math.round(S.depth);
    if (glide && S.ask === "rock") {                             // the blade is moving by itself: the words are already those of the depth it is going to
      if (S.wordsFor === S.want) return; S.wordsFor = S.want; depth = Math.round(S.want); share = shares(sliceCells(layers, ground.county, depth, new Uint8Array(ground.county.length)), ground.grid, one.classes.length);
    } else S.wordsFor = null;
    set($(".answer"), one.answer(share, depth)); ruler.say(S.ask === "rock" && S.depth ? $(".answer").textContent : "At the land surface");
    const note = S.said || (S.ask === "rock" && !depth ? "" : one.note ?? ""); if ($(".note").textContent !== note) $(".note").textContent = note; $(".note").hidden = !note;
    explain(depth);
    if (S.ask === "water") { $(".also").hidden = true; return; }
    const key = $(".legend"), list = one.classes.map((k, i) => ({ k, i, v: share.share[i], pct: share.pct[i] }));
    const shown = S.ask === "rock" ? list.filter((r) => depth > 0 && r.pct > 0).sort((a, b) => b.v - a.v).slice(0, 8) : list;
    key.setAttribute("aria-label", S.ask === "rock" ? `Rock at ${whole(depth)} feet, share of Missouri` : "What the shades mean, share of Missouri");
    for (const r of shown) {
      let row = rows.get(r.i);
      if (!row) { row = document.createElement("li"); const b = document.createElement("button"); b.type = "button"; b.setAttribute("aria-describedby", "share-how"); b.append(swatch(r.k)); b.insertAdjacentHTML("beforeend", `<span class="n">${safe(r.k.label)}${r.k.more ? `<small>${safe(r.k.more)}</small>` : ""}</span><b class="p tab"></b>`); b.onpointerenter = b.onfocus = () => { S.focus = r.i; redraw(); }; b.onpointerleave = b.onblur = () => { S.focus = null; redraw(); }; row.append(b); rows.set(r.i, row); }
      const text = percent(r.pct, r.v) + "%", cell = row.querySelector(".p"); if (cell.textContent !== text) cell.textContent = text;
    }
    // What is left over, so the list always adds to 100, and the units drawn inside that rest.
    const left = 100 - shown.reduce((a, r) => a + r.pct, 0), want = shown.map((r) => rows.get(r.i));
    if (left > 0 && shown.length) { const text = S.ask === "rock" ? "Other rock and soil" : "Not available"; let rest = rows.get("rest"); if (!rest) { rest = document.createElement("li"); rest.className = "rest"; rows.set("rest", rest); } if (rest.dataset.is !== text + left) { rest.dataset.is = text + left; rest.innerHTML = `<span class="k"></span><span class="n">${text}</span><b class="p tab">${left}%</b>`; } want.push(rest); }
    if (want.length !== key.children.length || want.some((w, i) => key.children[i] !== w)) key.replaceChildren(...want);
    const others = S.ask === "rock" ? list.filter((r) => r.v > 0 && !shown.includes(r)).sort((a, b) => b.v - a.v) : [], also = $(".also"), sig = others.map((r) => r.i).join() + "|" + left;
    if (also.dataset.is !== sig) { also.dataset.is = sig; also.replaceChildren(); if (others.length && left > 0 && shown.length) { also.insertAdjacentHTML("beforeend", `<span>Also drawn, inside the ${left} percent:</span>`); for (const r of others) { const o = document.createElement("span"); o.className = "o"; o.append(swatch(r.k, 18, 12), r.k.label); also.append(o); } } }
    also.hidden = !others.length || !(left > 0) || !shown.length;
  }

  /** The Explanation lists the patterns of every unit drawn in the block at this cut: on the top, the faces or the column. */
  function explain(depth) {
    if (!layers) return; const step = Math.round(depth / 50) * 50; if (drawnSet.startsWith(step + ":")) return;
    const codes = [...ground.index.layers.codes, "SOIL"], styles = rockStyles(ground.index.layers.codes), seen = new Map(), count = new Array(codes.length).fill(0), { tops } = layers, n = ground.county.length;
    for (let i = 0; i < n; i += 3) {
      if (ground.county[i] === 255) continue; let above = 16, from = 0;
      // A bed counts when any of it lies between the cut and the floor of the block; the rock at the cut itself counts most,
      // so each pattern is shown in the unit the reader sees most of.
      for (let u = 0; u <= tops.length; u++) { const t = u < tops.length ? tops[u][i] : FLOOR_FT; if (u < tops.length && (t === 65535 || t >= FLOOR_FT)) continue; if (t > from && t > step) count[above] += from <= step ? 4 : 1; if (u < tops.length) { above = u; from = t; } }
    }
    for (const [u, n] of count.entries()) { if (!n) continue; const s = styles[u].symbol, best = seen.get(s); if (!best || n > best.n) seen.set(s, { code: codes[u], n }); }
    drawnSet = step + ":" + [...seen.keys()].join();
    const ul = $(".explain ul"); ul.replaceChildren();
    for (const [symbol, look, means] of PATTERNS) { const code = seen.get(symbol)?.code; if (!code) continue; const li = document.createElement("li"); li.append(swatch(styles[codes.indexOf(code)])); li.insertAdjacentHTML("beforeend", `<span>${look}: ${means}</span>`); ul.append(li); }
  }

  /** Sets up the words that change only when the question changes. */
  function ask(id, { quiet = false } = {}) {
    if (id !== S.ask) S.said = "";
    S.ask = id; S.focus = null; S.show = "all"; S.mark = null; tip.hidden = true; names = new Map(); rows = new Map(); $(".legend").replaceChildren(); el.dataset.ask = id; el.classList.toggle("is-waiting", !qs[id]);
    const h = $("h1");
    if (id === "rock") { h.innerHTML = 'What rock is <span class="deep"></span> feet down?'; mountDial(h.querySelector(".deep")); }
    else { depthDial = null; $(".park").replaceChildren(); h.textContent = ASKS[id]; h.classList.remove("long"); }
    $(".next").innerHTML = ORDER.filter((k) => k !== id && k !== "water").map((k) => `<li><button type="button" data-ask="${k}">${LINKS[k]}</button></li>`).join("")
      + (id === "water" ? "" : `<li><a href="${WATER_PLATE.href}">${LINKS.water} ${WATER_PLATE.plate}</a></li>`);
    $(".by-county").textContent = S.table ? "Back to the map" : "Show as a table by county";
    if (id === "water" && water) waterKey();
    if (id === "rock") glideTo(S.want); else if (S.depth > 0) glideTo(0);
    if (!quiet) h.focus({ preventScroll: true });
    if (!qs[id]) { $(".answer").textContent = el.dataset.ready ? "The files for this question did not load. Check the connection and reload the page." : id === "rock" ? "Loading the rock layers." : "Loading this answer."; $(".answer").dataset.is = ""; $(".note").hidden = id !== "rock"; }
    if (S.table && qs[id]) showTable(); address(); rest(); redraw();
  }
  /** The headline's number is a gold dial: type a depth, drag its underline, or step it with the arrow keys. */
  function mountDial(box) {
    depthDial = dial(box, { label: "Depth of the cut, in feet", min: 0, max: FLOOR_FT, step: 50, snap: () => 10, value: Math.round(S.want), onChange: (v) => { stopGlide(); setDepth(v); } });
    // The dial's underline is parked beside the heading so the heading reads as one sentence, then laid under the number.
    const num = depthDial.input, track = box.querySelector(".track"), park = $(".park"); park.replaceChildren(track);
    const lay = () => { if (gone || !num.isConnected) return; const a = num.getBoundingClientRect(), p = $(".ask").getBoundingClientRect(); num.style.marginRight = -a.width + "px"; park.style.transform = `translate(${Math.round(a.left - p.left)}px, ${Math.round(a.top - p.top)}px)`; park.style.width = Math.round(a.width) + "px"; park.style.height = Math.round(a.height) + "px"; };
    new ResizeObserver(lay).observe(num); new ResizeObserver(lay).observe($(".ask")); document.fonts?.ready.then(lay); lay();
    const typed = () => { const n = parseFloat(depthDial.input.value.replace(/,/g, "")); if (n === Math.round(S.want)) return; S.said = Number.isFinite(n) && /^[\d.,\s-]+(ft|feet)?\s*$/i.test(depthDial.input.value) ? outside(n) : ""; redraw(); };
    box.addEventListener("change", typed, true); box.addEventListener("keydown", (e) => { if (e.key === "Enter") typed(); }, true); track.addEventListener("input", () => { S.said = ""; });
  }
  function waterKey() {
    $(".answer").innerHTML = water.answer; $(".answer").dataset.is = water.answer;
    $(".legend").innerHTML = water.readings.map((r) => `<li><button type="button" class="reading" data-show="${r.kind}" aria-pressed="${S.show === r.kind}">${r.icon}<span class="n"><b>${r.name}:</b> ${safe(r.text)}<small>${safe(r.more)}</small></span></button></li>`).join("")
      + `<li class="fill">${[["much below normal", 0], ["normal", 0.52], ["much above", 1]].map(([w, v]) => `<span>${icon("stream", v, 15)}${w}</span>`).join("")}</li><li class="fill classes"></li><li class="fill thin"></li>`;
    for (const [i, k] of DROUGHT.entries()) { if (!i) continue; const s = document.createElement("span"); s.append(swatch(k, 26, 14), "D" + (i - 1)); s.title = k.label; $(".classes").append(s); }
  }

  // ---- depth ---------------------------------------------------------------------------------------------------
  function setDepth(v, keep = true) { S.depth = Math.min(FLOOR_FT, Math.max(0, v)); if (keep) { S.want = S.depth; address(); if (S.table) { clearTimeout(tableTimer); tableTimer = setTimeout(showTable, 200); } } if (S.spot) read(S.spot); redraw(); }
  const stopGlide = () => { cancelAnimationFrame(glide); glide = 0; };
  /** Lowers or lifts the cut to a depth. */
  function glideTo(goal, ms = 700) {
    stopGlide(); const a = S.depth, t0 = performance.now(); if (calm() || a === goal || !layers) { S.depth = layers ? goal : 0; redraw(); rest(); return; }
    const step = (now) => { const k = Math.min(1, (now - t0) / ms); setDepth(a + (goal - a) * ease(k), false); if (k < 1) glide = requestAnimationFrame(step); else { glide = 0; S.depth = goal; redraw(); rest(); } }; glide = requestAnimationFrame(step);
  }
  // The question, depth and table view go into the address 300 ms after the last change, without a Back step. By then
  // the reader may have left: Back, a link or a starting site can change the address before this screen is unmounted
  // (it goes only when the next screen has loaded). Writing then would put the statewide address over the new one, and
  // the router, reading it on the hashchange that follows, would go back to the statewide screen. So the timer writes
  // only while the route is still home and the address is still a statewide address.
  const isHomeAddress = (hash) => /^(#\/?)?(\?.*)?$/.test(hash);
  const address = () => {
    clearTimeout(urlTimer);
    if (gone || ctx.store.get().route !== "home") return;
    urlTimer = setTimeout(() => {
      if (gone || ctx.store.get().route !== "home" || !isHomeAddress(location.hash)) return;
      const p = new URLSearchParams({ ask: S.ask }); if (S.ask === "rock") p.set("depth", Math.round(S.want)); if (S.table) p.set("as", "table");
      history.replaceState(history.state, "", "#/?" + p);
    }, 300);
  };

  // ---- pointing at a place --------------------------------------------------------------------------------------
  /** Works out what is under a point and writes the callout. */
  function read(spot) {
    S.spot = spot; S.mark = null; const one = q(); if (!spot) { tip.hidden = true; return; }
    let head, lines;
    if (spot.wall !== undefined) { head = "Edge of Missouri"; lines = [`${capital(SAY[[...ground.index.layers.codes, "SOIL"][spot.wall]])}, ${whole(Math.round(spot.ft / 10) * 10)} ft down`]; }
    else {
      const i = spot.out ? -1 : ground.grid.cell(spot.lat, spot.lon);
      if (i < 0 || ground.county[i] === 255) { S.spot = { ...spot, out: true }; head = "Outside Missouri"; lines = ["This tool covers Missouri only."]; }
      else {
        const county = ground.shapes.counties[ground.county[i]][0], near = S.ask === "water" && S.show !== "drought" ? markNear(spread(), spot.x, spot.y - solid.drop(S.depth), S.touch ? 20 : 13) : null; S.mark = near?.m ?? null;
        const r = S.mark ?? (!one ? null : S.ask === "rock" ? (layers ? one.readAt(i, columnAt(layers, i, FLOOR_FT), S.depth) : null) : one.readAt(i)); head = S.mark ? r.head : county;
        lines = S.mark ? [r.text, alsoHere(near.also), county].filter(Boolean).map(safe) : !r ? [] : S.ask === "rock" ? [`${safe(r.label)} ${Math.round(S.depth) ? `at ${whole(Math.round(S.depth))} ft` : "at the land surface"}.`] : [`<strong>${safe(r.head)}</strong>`, safe(r.text)];
      }
    }
    tip.innerHTML = `<b>${safe(head)}</b>${lines.map((l) => `<span>${l}</span>`).join("")}${S.spot.out || spot.wall !== undefined ? "" : S.touch ? '<button type="button" class="solid" data-drill>Drill here</button>' : `<i>${S.keys ? "Press Enter" : "Click"} to drill a well here.</i>`}`;
    tip.hidden = false; const w = tip.offsetWidth, h = tip.offsetHeight, W = stand.clientWidth, H = stand.clientHeight, b = frame.inner ?? { x0: 0, y0: 0, x1: W, y1: H };
    // The callout stands to the lower left of the point, as on the printed plate. Where that leaves the neat line, it takes the
    // corner that covers the fewest names on the map.
    // At rest (no pointer yet) the callout may also stand farther off, with its leader, so it can find ground with no name on
    // it, as V2 does: spots farther down and to the left come first. The spot that covers no name wins; else the one covering least.
    const near = [[spot.x - w - 30, spot.y + 26], [spot.x + 30, spot.y + 26], [spot.x - w - 30, spot.y - h - 26], [spot.x + 30, spot.y - h - 26]];
    const far = S.resting ? [40, 80, 130].flatMap((d) => [[spot.x - w - 30 - d, spot.y + 26], [spot.x - w - 30, spot.y + 26 + d * 0.5], [spot.x + 30 + d, spot.y + 26], [spot.x - w - 30 - d, spot.y - h - 26], [spot.x + 30 + d, spot.y - h - 26]]) : [];
    const places = [...near, ...far];
    const cover = ([x, y]) => frame.boxes.reduce((a, t) => a + Math.max(0, Math.min(x + w, t[2]) - Math.max(x, t[0])) * Math.max(0, Math.min(y + h, t[3]) - Math.max(y, t[1])), 0);
    const fits = places.filter(([x, y]) => x >= b.x0 + 6 && x + w <= b.x1 - 6 && y >= b.y0 + 6 && y + h <= b.y1 - 6);
    const clear = fits.find((p) => cover(p) < 20), [x, y] = clear ?? (fits.length ? fits.reduce((best, p) => (cover(p) < cover(best) - 1 ? p : best)) : places[0]);
    // At rest, a callout with no clear ground waits for the pointer instead of covering a name (the county is still drawn heavier).
    if (S.resting && !clear) { tip.hidden = true; return; }
    tip.style.transform = `translate(${Math.round(Math.max(4, Math.min(W - w - 4, x)))}px, ${Math.round(Math.max(4, Math.min(H - h - 4, y)))}px)`;
    clearTimeout(sayTimer); if (S.keys) sayTimer = setTimeout(() => { $("[data-say]").textContent = tip.innerText.replace(/\.?\n+/g, ". "); }, 300);
  }
  /** The pointed county drawn heavier, a leader from the point to its callout, and the drill mark. */
  function paintTouch() {
    const dpr = Math.min(2, devicePixelRatio || 1), W = stand.clientWidth, H = stand.clientHeight; if (top.width !== Math.round(W * dpr) || top.height !== Math.round(H * dpr)) { top.width = Math.round(W * dpr); top.height = Math.round(H * dpr); }
    t.setTransform(dpr, 0, 0, dpr, 0, 0); t.clearRect(0, 0, W, H); const p = S.spot; if (!p || p.out || p.wall !== undefined) return;
    const i = ground.grid.cell(p.lat, p.lon), lift = solid.drop(S.depth), b = solid.box; if (i < 0 || ground.county[i] === 255) return;
    t.save(); t.translate(b.x, b.y + lift); t.lineWidth = 2; t.strokeStyle = INK; t.stroke(solid.countyPath(ground.county[i])); t.restore();
    if (!tip.hidden) { const m = new DOMMatrix(getComputedStyle(tip).transform), tx = m.e, ty = m.f, w = tip.offsetWidth, h = tip.offsetHeight, ex = tx > p.x ? tx : tx + w, ey = Math.max(ty + 12, Math.min(ty + h - 12, p.y)); t.strokeStyle = INK; t.lineWidth = 1.2; t.beginPath(); t.moveTo(p.x, p.y); t.lineTo(ex + (tx > p.x ? -14 : 14), ey); t.lineTo(ex, ey); t.stroke(); }
    if (S.mark) return;
    t.lineCap = "round"; if (lift > 3) { t.strokeStyle = INK; t.lineWidth = 3; t.beginPath(); t.moveTo(p.x, p.y - lift); t.lineTo(p.x, p.y); t.stroke(); }
    t.fillStyle = INK; t.beginPath(); t.arc(p.x, p.y, 3.6, 0, 7); t.fill();
  }
  /** True while the cut is moving, by hand or by itself. */
  const moves = () => ruler.held || glide !== 0;
  const refresh = () => { ruler.draw({ depth: S.depth, column: core(), active: S.ask === "rock" }); captions(); paintTouch(); };
  function point(e) { S.resting = false; const r = top.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, was = S.mark; S.keys = false; S.touch = e.pointerType === "touch"; const p = solid.spotAt(x, y, S.depth); read(p ? { ...p, x, y } : { x, y, out: true }); refresh(); if (was !== S.mark && S.ask === "water") redraw(); }
  /** Puts the pointer on a latitude and longitude (keyboard, starting sites, and the resting place). */
  function aim(lat, lon, resting = false) { S.resting = resting; const [x, y] = solid.pointOf(lat, lon); S.keys = !resting; S.touch = false; read({ lat, lon, x, y: y + solid.drop(S.depth) }); refresh(); if (S.ask === "water") redraw(); }
  /** Until the reader points somewhere, the pointer rests in the middle of the state and its callout says what a click does. */
  let taken = false;
  function rest() { if (taken || gone || busy || S.table || !solid || !layers || small() || coarse() || S.ask !== "rock" || (S.spot && !S.resting)) return; aim(REST[0], REST[1], true); }
  function leave() { S.spot = null; S.resting = false; tip.hidden = true; const m = S.mark; S.mark = null; refresh(); if (m) redraw(); }

  // ---- the drill going in: a hole drilled down through the block, in place, then the site screen opens -----------------
  function open(lat, lon) {
    if (busy) return; busy = true; tip.hidden = true;
    const i = ground.grid.cell(lat, lon); if (calm() || !layers || i < 0 || ground.county[i] === 255 || S.table) { ctx.go("site", { lat: +lat.toFixed(5), lon: +lon.toFixed(5) }); return; }
    const column = columnAt(layers, i, FLOOR_FT), [x, y0] = solid.pointOf(lat, lon), a = S.depth, t0 = performance.now(), long = solid.drop(FLOOR_FT) + 30, dpr = Math.min(2, devicePixelRatio || 1);
    drillTiles ??= canvasPatterns(t, rockStyles(ground.index.layers.codes), dpr); S.spot = null; el.classList.add("drilling");
    const step = (now) => {
      if (gone) return; const k = Math.min(1, (now - t0) / 820), down = ease(Math.min(1, k * 1.15)), y = y0 + solid.drop(a);
      t.setTransform(dpr, 0, 0, dpr, 0, 0); t.clearRect(0, 0, stand.clientWidth, stand.clientHeight); const w = 12, h = long * down; t.save(); t.beginPath(); t.rect(x - w / 2, y, w, h); t.clip();
      for (const b of column) { const yb = y + b.top / FLOOR_FT * long, hb = (b.bottom - b.top) / FLOOR_FT * long; t.fillStyle = drillTiles[b.index]; t.fillRect(x - w / 2, yb, w, hb); t.fillStyle = INK; t.fillRect(x - w / 2, yb, w, 1); } t.restore();
      t.strokeStyle = INK; t.lineWidth = 1.6; t.strokeRect(x - w / 2, y, w, h); t.fillStyle = GOLD; t.beginPath(); t.moveTo(x - w / 2 - 3, y + h); t.lineTo(x + w / 2 + 3, y + h); t.lineTo(x, y + h + 14); t.closePath(); t.fill(); t.stroke(); t.fillStyle = PAPER_HI; t.fillRect(x - w / 2 - 5, y - 10, w + 10, 10); t.strokeRect(x - w / 2 - 5, y - 10, w + 10, 10);
      if (k < 1) requestAnimationFrame(step); else ctx.go("site", { lat: +lat.toFixed(5), lon: +lon.toFixed(5) });
    }; requestAnimationFrame(step);
  }

  // ---- table --------------------------------------------------------------------------------------------------------
  function showTable() { groups ??= byCounty(ground.county, ground.shapes.counties.length); const d = Math.round(S.want), data = S.ask === "rock" ? qs.rock.table(groups, sliceCells(layers, ground.county, d, new Uint8Array(ground.county.length)), d) : q().table(groups); countyTable($(".counties"), data, S.ask === "rock" ? `What rock is ${whole(d)} feet down?` : ASKS[S.ask], `missouri-${S.ask}${S.ask === "rock" ? "-" + d + "ft" : ""}-by-county`); }
  function setTable(on) { S.table = on; $(".counties").hidden = !on; for (const s of [".plate", ".secfig", ".side", ".foot"]) $(s).hidden = on; $(".by-county").textContent = on ? "Back to the map" : "Show as a table by county"; el.classList.toggle("as-table", on); if (on) { tip.hidden = true; showTable(); } else { size(); redraw(); } address(); }

  // ---- layout ---------------------------------------------------------------------------------------------------------
  /** Sizes the plate: the block fills the figure's width inside the neat line, with room outside it for the degree ticks. */
  async function size() {
    if (!solid || S.table) return;
    const W = stand.clientWidth, tiny = W < 520, side = tiny ? 12 : 42, head = 30, pad = tiny ? 8 : 14, x0 = side, x1 = W - side, y0 = head;
    const w = Math.round(x1 - x0 - pad * 2); if (w < 120) return;                     // no room yet: the window is still being laid out
    const by = y0 + (tiny ? 14 : 22), y1 = Math.round(by + w * (solid.lean + THICK) + (tiny ? 18 : 26)), H = y1 + 6;
    const box = { x: Math.round(x0 + pad), y: Math.round(by), w, width: W, height: H, thick: THICK, lean: 1 }, old = solid.box;
    if (["x", "y", "w", "width", "height", "thick"].every((k) => old[k] === box[k])) return;
    stand.style.height = H + "px"; faceKey = ""; names = new Map(); const done = solid.resize(box);
    frame.layout({ x0, y0, x1, y1 }); redraw(); await done; redraw(); rest();
  }
  const watch = new ResizeObserver(() => size());

  // ---- events ----------------------------------------------------------------------------------------------------------
  el.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.ask) ask(b.dataset.ask); else if (b.dataset.start) { const s = STARTS[+b.dataset.start]; taken = true; open(s[2], s[3]); } else if (b.matches(".by-county")) setTable(!S.table);
    else if (b.dataset.show) { S.show = S.show === b.dataset.show ? "all" : b.dataset.show; for (const r of el.querySelectorAll("[data-show]")) r.setAttribute("aria-pressed", r.dataset.show === S.show); faceKey = ""; names = new Map(); redraw(); } else if (b.matches("[data-drill]") && S.spot) open(S.spot.lat, S.spot.lon);
  });
  // Pointing at a starting site shows where it is on the map, without moving the map.
  el.addEventListener("pointerover", (e) => { const b = e.target.closest?.("[data-start]"); if (b && solid && !busy) { const s = STARTS[+b.dataset.start]; aim(s[2], s[3]); S.keys = false; tip.querySelector("i")?.remove(); paintTouch(); } });
  el.addEventListener("pointerout", (e) => { if (e.target.closest?.("[data-start]") && !busy) { leave(); rest(); } });
  top.addEventListener("pointermove", (e) => { if (!busy && solid && e.pointerType !== "touch") { taken = true; point(e); } });
  top.addEventListener("pointerleave", (e) => { if (!busy && e.pointerType !== "touch" && !S.keys) leave(); });
  top.addEventListener("click", (e) => { if (busy || !solid) return; taken = true; const touch = e.pointerType === "touch"; point(e); if (!touch && S.spot && !S.spot.out && S.spot.wall === undefined) open(S.spot.lat, S.spot.lon); });
  top.addEventListener("focus", () => { if (top.matches(":focus-visible") && solid && (!S.spot || S.resting)) { taken = true; aim(38.45, -92.5); } });
  top.addEventListener("blur", () => { if (S.keys && !busy) { S.keys = false; leave(); } });
  top.addEventListener("keydown", (e) => {
    const go = { ArrowUp: [1, 0], ArrowDown: [-1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key], p = S.spot && !S.spot.out && S.spot.wall === undefined ? S.spot : { lat: 38.45, lon: -92.5 };
    if (go) { e.preventDefault(); taken = true; const by = e.shiftKey ? 0.5 : 0.08, lat = p.lat + go[0] * by, lon = p.lon + go[1] * by * 1.25, i = ground.grid.cell(lat, lon); if (i >= 0 && ground.county[i] !== 255) aim(lat, lon); else $("[data-say]").textContent = "The state line. This tool covers Missouri only."; }
    else if ((e.key === "Enter" || e.key === " ") && S.spot) { e.preventDefault(); open(p.lat, p.lon); } else if (e.key === "Escape") leave();
    else if (e.key === "PageDown" || e.key === "PageUp") { e.preventDefault(); if (S.ask !== "rock") ask("rock", { quiet: true }); stopGlide(); setDepth(Math.round(S.depth / 50) * 50 + (e.key === "PageDown" ? 50 : -50)); }
  });
  top.setAttribute("aria-label", "Map of Missouri. Arrow keys move the drill, Shift moves faster, Page Down and Page Up lower and raise the cut, Enter drills there.");

  /** Some files came in: if the question on the screen was waiting for them, it is answered now. */
  function arrived() { if (!el.classList.contains("is-waiting") || !qs[S.ask] || (S.ask === "rock" && !layers)) return; ask(S.ask, { quiet: true }); if (S.table) setTable(true); }
  // ---- start -------------------------------------------------------------------------------------------------------------
  (async () => {
    try {
      kept.ground ??= loadGround(); ground = await kept.ground; if (gone) return;
      solid = makeSolid(base, ground); frame = makeFrame($(".atlas"), solid, ground);
      ruler = makeRuler($(".ruler"), ground.index.layers.codes, { onDepth: (v) => { S.said = ""; stopGlide(); if (S.ask !== "rock") { S.want = v; ask("rock", { quiet: true }); stopGlide(); } setDepth(v); }, onRest: () => redraw() });
      section = makeSection($(".sec"), ground, { lat: SECTION_LAT, tags: [{ kind: "well", name: "Vernon County test well", lon: STARTS[0][3] }, { kind: "county", name: restCounty(), lon: REST[1] }].filter((tg) => tg.name) });
      $(".sec").addEventListener("section-ready", () => redraw());
      ask(S.ask, { quiet: true }); watch.observe($(".plate")); await size();
      drillNow = (lat, lon) => { if (busy || gone) return busy; if (!S.table) scrollTo(0, 0); tip.hidden = true; open(lat, lon); return true; };
      // The resting callout is placed again once the river names are drawn (redraw waits for the next frame), so it keeps off them.
      riverNames().then((r) => { if (!gone) { rivers = r; redraw(); requestAnimationFrame(() => requestAnimationFrame(() => { if (!gone && S.resting) rest(); })); } }).catch((error) => console.error(error));
      kept.lenses ??= loadLenses(ground); kept.layers ??= loadLayers(ground.index);
      const lenses = kept.lenses.then(({ files, conditions }) => {
        if (gone) return; tryTo(() => { for (const one of wellQuestions(ground, files)) qs[one.id] = one; });
        tryTo(() => { water = readWater(conditions, ground); qs.water = { ...water, answer: () => water.answer, note: "Each reading is compared with past readings for the same time of year." }; }); arrived();
      });
      const rock = kept.layers.then(async (l) => { qs.rock = rockQuestion(ground, l); await solid.addLayers(l); if (gone) return; layers = l; section.setLayers(l); arrived(); rest(); });
      await Promise.all([lenses, rock]); if (gone) return; $(".wait").remove(); el.dataset.ready = "yes"; if (!qs[S.ask]) ask(S.ask, { quiet: true }); redraw();
    } catch (error) { console.error(error); kept.ground = kept.lenses = kept.layers = null; if (!gone) { $(".wait")?.remove(); $(".answer").textContent = "The statewide files did not load. Check the connection and reload the page."; } }
  })();
  // The header's search uses the same drill as a click on the map; when it cannot run, the site opens directly.
  return { drill(lat, lon) { if (!drillTo(lat, lon)) ctx.go("site", { lat, lon }); }, unmount() { gone = true; drillNow = null; watch.disconnect(); section?.stop(); cancelAnimationFrame(frame1); stopGlide(); for (const id of [urlTimer, sayTimer, tableTimer]) clearTimeout(id); } };
}
