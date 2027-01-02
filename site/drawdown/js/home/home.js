// The opening screen, laid out as the printed atlas plate (D1): the question with its gold dial and the rock legend on the left;
// Figure 1, Missouri as a block cut at the chosen depth, in the middle; the starting sites, Figure 2 (the rock column) and
// the Explanation on the right; Figure 3, section A-A', under the block. The markup follows the figure numbers (1, 2, 3), so
// they are read in order; the grid in css/home.css puts each part in its place. The cut has two gold handles, one on the map
// and one on the rock column. Both show and set the one depth, S.depth. Figure 1 is sized so all of it is on the screen at once.
// Pointing at the map names the place; clicking drills a well there and opens the site screen. The map never moves or zooms.
import { dial } from "../lib/dial.js";
import { whole, safe } from "../lib/format.js";
import { loadGround, loadLayers, loadLens, sliceCells, columnAt, shares } from "./data.js";
import { makeSolid, FLOOR_FT } from "./solid.js";
import { widest, placeNames, townBoxes, glide } from "./names.js";
import { rockQuestion, wellQuestions, byCounty, percent, SAY, capital } from "./questions.js";
import { makeRuler, makeHandle, keyed, HANDLE } from "./ruler.js";
import { swatch, rockStyles, canvasPatterns } from "./tiles.js";
import { countyTable } from "./table.js";
import { makeFrame, pumpIcon, milesPerDegLon, CORNER, SCALE_GAP } from "./frame.js";
import { makeSection } from "./section.js";
import { riverNames } from "./rivers.js";
import { PATTERNS, INK, GOLD, PAPER_HI } from "./inks.js";
import { STARTS, SECTION_LAT } from "./plan.js";
import { put } from "../lib/put.js";
import { painter } from "../lib/seen.js";

/** Where the pointer rests until the reader moves it: a spot near the middle of the state, on the line of section A-A'. */
const REST = [38.02, -92.75];
const ORDER = ["rock", "drop", "well", "evidence"];
const ASKS = { rock: "What rock is down there?", drop: "How far would a million gallons a day pull water down?", well: "Can one well make that much?", evidence: "How good is the evidence?" };
/** The same questions as links in Ask next: each stands on its own and fits one line. */
const LINKS = { ...ASKS, drop: "How far would a big well pull water down?", well: "Can one well make a million gallons a day?" };
/** Today's water is on the hub's Overview, so Ask next sends that question there, in the words of the hub's own Ask next for it, and names the tab it opens. */
const WATER = { ask: "Which rivers are lowest for the date?", tab: { href: "../index.html#/overview", name: "Overview" } };
const TO = '<svg class="to" width="13" height="11" viewBox="0 0 14 12" aria-hidden="true"><path d="M1 6H11M7.6 1.8L12.6 6L7.6 10.2" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
/** A link to another tab, set as the hub's Ask next sets it (askNext in js/atlas.js): the question, an arrow, then the tab's name,
    small and not underlined. The question's last word, the arrow and the name stay on one line. */
const tabLink = (question, tab) => { const last = question.lastIndexOf(" ") + 1; return `<a href="${tab.href}">${question.slice(0, last)}<span class="end">${question.slice(last)}${TO}<span class="where">&nbsp;${tab.name}</span></span></a>`; };
/** Cut faces: the block's floor is this share of its width below the top, the printed plate's proportion. */
const THICK = 0.143;
/** Room round the block inside Figure 1, in pixels: `side` and `head` hold the degree ticks outside the neat line, the rest is inside it. */
const ROOM = { side: 42, head: 30, above: 16, below: 20, pad: 14 }, ROOM_SMALL = { side: 12, head: 30, above: 12, below: 14, pad: 8 };
/** Figure 1 is not made shorter than this to fit a very short window, and ends this far above the window's lower edge. */
const LEAST_TALL = 420, ABOVE_FOLD = 10;
/** Figure 2's column: its height where it stands under other parts, and its limits where it ends level with Figure 1. */
const COLUMN = { usual: 430, least: 290, most: 560 };
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const ease = (t) => 1 - (1 - t) ** 3;

const PAGE = `
  <div class="ask">
    <h1 tabindex="-1"></h1><span class="dial park" aria-hidden="true"></span>
    <p class="answer">Loading the rock layers.</p><p class="tap">${matchMedia("(pointer: coarse)").matches ? "Tap" : "Click"} anywhere on the map to drill a well there.</p>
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

/** Files stay loaded, so coming back to this screen is quick: the land, the rock layers (the largest), and, once a question needs them, the answer maps. */
const kept = { ground: null, layers: null, lenses: null };
/** The ten answer maps of the three pumping questions, by name. */
async function loadLenses({ index }) { const names = Object.keys(index.lenses), files = await Promise.all(names.map((name) => loadLens(index, name))); return Object.fromEntries(names.map((name, i) => [name, files[i]])); }

export function mount(el, ctx) {
  const from = new URLSearchParams(location.hash.split("?")[1] ?? "");
  // An old link or bookmark of today's water, which this screen showed before version 1.2.
  if (from.get("ask") === "water") { location.replace(WATER.tab.href); return { unmount() {} }; }
  el.classList.add("home"); el.innerHTML = PAGE;
  const $ = (s) => el.querySelector(s);
  const asked = from.has("depth") ? parseFloat(from.get("depth").replace(/,/g, "")) : null;
  /** Keeps a depth inside the block. */
  const fit = (v) => (Number.isFinite(v) ? Math.min(FLOOR_FT, Math.max(0, v)) : 600);
  /** Says so when the depth in a link could not be used as given. */
  const outside = (v) => (v === null || (v >= 0 && v <= FLOOR_FT) ? "" : Number.isFinite(v) ? `The cut goes from 0 to ${whole(FLOOR_FT)} feet, so ${whole(v)} was read as ${whole(fit(v))}.` : "That depth could not be read, so the cut is at 600 feet.");
  const S = { ask: ORDER.includes(from.get("ask")) ? from.get("ask") : "rock", depth: 0, want: asked === null ? 600 : fit(asked), table: from.get("as") === "table", said: outside(asked), focus: null, spot: null, readFor: 0, tip: null, touch: false, resting: false, keys: false };
  let ground, solid, frame, section, layers, ruler, mapHandle, rivers = null, depthDial = null, numberSize = null, qs = {}, groups, cells, gone = false, frame1 = 0, fall = 0, names = [], gliding = 0, rows = new Map(), busy = false, faceKey = "", sayTimer = 0, urlTimer = 0, tableTimer = 0, explained = { step: null, units: null }, drillTiles = null, asking = null, missing = false, sizing = null;
  $("h1").textContent = S.ask === "rock" ? `What rock is ${whole(S.want)} feet down?` : ASKS[S.ask];
  const stand = $(".stand"), base = $(".block"), top = $(".touch"), tip = $(".callout"), t = top.getContext("2d"), column = $(".ruler");
  const [answer, note, also, key] = [".answer", ".note", ".also", ".legend"].map($), figures = [1, 2, 3].map((n) => $("#fig-" + n));
  /** Sizes on the page, read once at the start of a redraw: reading them between two writes would make the browser lay the page out each time. */
  const room = { w: 0, h: 0, column: 0 }, look = () => { room.w = stand.clientWidth; room.h = stand.clientHeight; room.column = column.clientWidth; };
  const small = () => room.w < 520, coarse = () => matchMedia("(pointer: coarse)").matches;
  const q = () => qs[S.ask], cutting = () => S.ask === "rock" && S.depth > 0;
  /** True once everything the present question needs is in. */
  const answered = () => Boolean(q()) && (S.ask !== "rock" || Boolean(layers));
  /** True while there is no room to draw in: the page is still being laid out, or
      the browser has made the window very narrow for a moment, as Chromium does to take a full-page picture. */
  const noRoom = () => room.w < 160;

  // ---- drawing -------------------------------------------------------------------------------------------------
  /** Asks for one redraw on the next frame. However many changes come before it, only the latest is drawn. */
  const redraw = () => { frame1 ||= requestAnimationFrame(() => { frame1 = 0; paint(); }); };
  function paint() {
    if (!solid || gone) return; look();
    const one = q(), sized = solid.box.w > 0;                      // no size yet: the page was opened a moment ago, or as the table
    if (S.ask === "rock" && layers) cells = sliceCells(layers, ground.county, S.depth, cells ?? new Uint8Array(ground.county.length));
    const now = S.ask === "rock" ? layers && cells : one?.cells;
    if (S.spot && S.readFor !== S.depth) read(S.spot);             // the callout says what is under the pointer at this depth
    if (sized) drawMap(one, now);
    words(one && now ? shares(now, ground.grid, one.classes.length) : null);
    if (sized) { captions(); paintTouch(); lowSection.ask(); }
    if (noRoom() && !S.table) redraw();                            // what was drawn without room is drawn again on the next frame
  }
  /** Figure 3 stands under Figure 1. Out of the window it waits until the cut has stopped moving. */
  const lowSection = painter($(".secfig"), () => { if (section && solid.box.w) { section.draw(sectionSize()); captions(); } }, { margin: "0px" });
  /** Figure 1 and both handles. one = the question; now = the class of every cell, once its files are in. */
  function drawMap(one, now) {
    if (one && now) {
      const rock = S.ask === "rock", key = rock ? "" : S.ask + S.focus + solid.box.w; if (key !== faceKey) { solid.setFace(rock ? null : now, one.classes, S.focus); faceKey = key; }
      const spots = cutting() || !rock ? widest(now, ground.grid, one.classes.length, !rock) : [], before = names;
      names = placeNames(spots, one.classes.map((k) => ({ ...k, label: k.tag ?? k.label })), solid, ground.grid, { small: small(), avoid: townBoxes(solid, small()) });
      glide.start(names, before, calm());
    }
    solid.draw({ depth: S.depth, focus: S.ask === "rock" ? S.focus : null, blade: moves() });
    const moving = glide.step(names);
    frame.draw({ sunk: solid.sunk(S.depth), names, starts: STARTS, small: small(), section: SECTION_LAT, rivers });
    drawHandles();
    if (moving) gliding ||= requestAnimationFrame(glideOn);
  }
  /** The frames after a redraw, until every name on the map is at its place: only the names move, so nothing else is drawn again. */
  function glideOn() { gliding = 0; if (gone) return; const moving = glide.step(names); frame.moveNames(names); if (moving) gliding = requestAnimationFrame(glideOn); }
  /** The two gold handles, at the one depth of the cut: on the map's depth scale, and on the rock column (drawn with it). */
  function drawHandles() { mapHandle.show(S.depth, ...frame.grip(solid.sunk(S.depth))); ruler.draw({ depth: S.depth, column: core(), wide: room.column }); }
  /** What a screen reader hears on either handle: the same words, since they are one control in two places. */
  function sayDepth(text) { mapHandle.say(text); ruler.say(text); }
  /** The place whose rock column Figure 2 shows: the pointed place, or where the pointer rests. */
  function corePlace() { return S.spot && !S.spot.out && S.spot.wall === undefined && !S.resting ? { lat: S.spot.lat, lon: S.spot.lon, rests: false } : { lat: REST[0], lon: REST[1], rests: true }; }
  function core() { if (!layers) return null; const p = corePlace(), i = ground.grid.cell(p.lat, p.lon); if (i < 0 || ground.county[i] === 255) return null; return { list: columnAt(layers, i, FLOOR_FT), name: ground.shapes.counties[ground.county[i]][0], rests: p.rests }; }
  /** How many times taller than distance the block's depth is drawn, from the plan's own width in miles. */
  const stretch = () => { const b = solid.box, mid = (ground.shapes.south + ground.shapes.north) / 2, widthFt = (ground.shapes.east - ground.shapes.west) * milesPerDegLon(mid) * 5280; return Math.round((b.thick * b.w / FLOOR_FT) / (b.w / widthFt) / 10) * 10; };

  /** The numbered captions, written from what is on the screen. */
  function captions() {
    const d = Math.round(S.depth), f = whole(FLOOR_FT), point = coarse() ? "Tap a county for its name, then drill a well there." : "Hover a county for its name; click it to drill a well.", sec = "The red line marks section A–A′.";
    const one = S.ask === "rock" ? (d > 0 ? `Missouri as a block cut ${whole(d)} feet below the land. The top is the rock at ${whole(d)} feet; the cut faces show the rock from ${whole(d)} to ${f} feet, drawn about ${stretch()} times taller than distance. The dotted line is where the land stood.`
      : `Missouri as a block, from the land surface down to ${f} feet. The faces show the rock under the land, drawn about ${stretch()} times taller than distance.`)
      : `Missouri, each place shaded by the answer to the question on the left${q()?.by ? `, ${q().by}` : ""}. The faces show the rock from the land down to ${f} feet, drawn about ${stretch()} times taller than distance.`;
    put(figures[0], `<b>Figure 1.</b> ${one} ${point} ${sec}`);
    const c = core(); put(figures[1], c ? `<b>Figure 2.</b> Rock under ${safe(c.name)}, where the pointer ${c.rests ? "rests" : "is"}. Layer tops are known to tens of feet at best.` : `<b>Figure 2.</b> Rock column under the pointer. ${layers ? "Point at a place in Missouri to see its rock." : "Loading the rock layers."}`);
    const st = section?.stretch, rest = restCounty(), along = `${SECTION_LAT.toFixed(2)}° north`;
    put(figures[2], `<b>Figure 3.</b> Section A–A′ along ${along}, through the Vernon County test well${rest ? ` and ${safe(rest)}` : ""}${sectionSize().aligned ? ", at the map's scale across" : ""}. ${d > 0 && S.ask === "rock" ? `The dashed line is ${whole(d)} feet below the land, the level mapped in Figure 1.` : "The heavy line is the land surface; pull either gold handle to draw the cut."}${st ? ` Depth is drawn about ${st} times taller than distance.` : ""}`);
  }
  /** The county where the pointer rests, which section A-A' also crosses. */
  const restCounty = () => { if (!ground) return null; const i = ground.grid.cell(...REST); return i >= 0 && ground.county[i] !== 255 ? ground.shapes.counties[ground.county[i]][0] : null; };
  /** The section shares the block's pixels across when it stands under it; on a narrow screen it scrolls at its own scale. */
  function sectionSize() {
    const sh = ground.shapes;
    if (!small()) return { depth: S.ask === "rock" ? S.depth : 0, x: (lon) => solid.pointOf(SECTION_LAT, lon)[0], width: room.w, aligned: true };
    const width = 680, w = width * 0.96; return { depth: S.ask === "rock" ? S.depth : 0, x: (lon) => width * 0.02 + (lon - sh.west) / (sh.east - sh.west) * w, width, aligned: false };
  }

  /** The question, its answer, the legend and the notes. */
  function words(share) {
    const one = q(); if (!one || !share) return;
    if (depthDial && S.ask === "rock") depthDial.set(Math.round(fall ? S.want : S.depth));
    let depth = Math.round(S.depth);
    if (fall && S.ask === "rock") {                             // the blade is moving by itself: the words are already those of the depth it is going to
      if (S.wordsFor === S.want) return; S.wordsFor = S.want; depth = Math.round(S.want); share = shares(sliceCells(layers, ground.county, depth, new Uint8Array(ground.county.length)), ground.grid, one.classes.length);
    } else S.wordsFor = null;
    put(answer, one.answer(share, depth)); sayDepth(S.ask === "rock" && S.depth ? answer.textContent : "At the land surface");
    note.textContent = S.said || (S.ask === "rock" && (!depth || S.table) ? "" : one.note ?? "");          // the note on the rock is about the handles, which the table has not
    note.hidden = !note.textContent;
    explain(depth);
    const list = one.classes.map((k, i) => ({ k, i, v: share.share[i], pct: share.pct[i] }));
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
    const others = S.ask === "rock" ? list.filter((r) => r.v > 0 && !shown.includes(r)).sort((a, b) => b.v - a.v) : [], sig = others.map((r) => r.i).join() + "|" + left;
    if (also.dataset.is !== sig) { also.dataset.is = sig; also.replaceChildren(); if (others.length && left > 0 && shown.length) { also.insertAdjacentHTML("beforeend", `<span>Also drawn, inside the ${left} percent:</span>`); for (const r of others) { const o = document.createElement("span"); o.className = "o"; o.append(swatch(r.k, 18, 12), r.k.label); also.append(o); } } }
    also.hidden = !others.length || !(left > 0) || !shown.length;
  }

  /** The Explanation lists the patterns of every unit drawn in the block at this cut: on the top, the faces or the column. */
  function explain(depth) {
    if (!layers || moves()) return;                                // while the cut is moving the list waits: it looks at every place in the state
    const step = Math.round(depth / 50) * 50; if (explained.step === step) return; explained.step = step;
    const codes = [...ground.index.layers.codes, "SOIL"], styles = rockStyles(ground.index.layers.codes), seen = new Map(), count = new Array(codes.length).fill(0), { tops } = layers, n = ground.county.length;
    for (let i = 0; i < n; i += 3) {
      if (ground.county[i] === 255) continue; let above = 16, from = 0;
      // A bed counts when any of it lies between the cut and the floor of the block; the rock at the cut itself counts most,
      // so each pattern is shown in the unit the reader sees most of.
      for (let u = 0; u <= tops.length; u++) { const t = u < tops.length ? tops[u][i] : FLOOR_FT; if (u < tops.length && (t === 65535 || t >= FLOOR_FT)) continue; if (t > from && t > step) count[above] += from <= step ? 4 : 1; if (u < tops.length) { above = u; from = t; } }
    }
    for (const [u, n] of count.entries()) { if (!n) continue; const s = styles[u].symbol, best = seen.get(s); if (!best || n > best.n) seen.set(s, { code: codes[u], n }); }
    const units = [...seen.values()].map((s) => s.code).sort().join(); if (explained.units === units) return; explained.units = units;
    const ul = $(".explain ul"); ul.replaceChildren();
    for (const [symbol, look, means] of PATTERNS) { const code = seen.get(symbol)?.code; if (!code) continue; const li = document.createElement("li"); li.append(swatch(styles[codes.indexOf(code)])); li.insertAdjacentHTML("beforeend", `<span>${look}: ${means}</span>`); ul.append(li); }
  }

  /** Sets up the words that change only when the question changes. */
  function ask(id, { quiet = false } = {}) {
    if (id !== S.ask) S.said = "";
    S.ask = id; S.focus = null; tip.hidden = true; names = []; rows = new Map(); key.replaceChildren(); el.dataset.ask = id; el.classList.toggle("is-waiting", !qs[id]);
    const h = $("h1");
    if (id === "rock") { h.innerHTML = 'What rock is <span class="deep"></span> feet down?'; mountDial(h.querySelector(".deep")); }
    else { depthDial = null; $(".park").replaceChildren(); h.textContent = ASKS[id]; h.classList.remove("long"); }
    // The list is built again only for another question: a new button under a resting pointer counts as pointed at, and the keyboard would lose its place.
    const next = $(".next"); if (next.dataset.beside !== id) { next.dataset.beside = id; next.innerHTML = ORDER.filter((k) => k !== id).map((k) => `<li><button type="button" data-ask="${k}">${LINKS[k]}</button></li>`).join("") + `<li>${tabLink(WATER.ask, WATER.tab)}</li>`; }
    $(".by-county").textContent = S.table ? "Back to the map" : "Show as a table by county";
    if (id === "rock") glideTo(S.want); else if (S.depth > 0) glideTo(0);
    if (!quiet) { h.focus({ preventScroll: true }); if (h.getBoundingClientRect().top < document.querySelector(".bind").getBoundingClientRect().bottom) h.scrollIntoView(); if (id !== "rock") getAnswers(); }          // Ask next may have been scrolled to: the new question comes out from under the bar
    if (!qs[id]) { put(answer, id === "rock" ? "Loading the rock layers." : missing ? "The files for this question did not load. Check the connection and reload the page." : "Loading this answer."); note.hidden = id !== "rock"; }
    if (S.table) showTable(); address(); rest(); redraw();
  }
  /** The headline's number is a gold dial: type a depth, drag its underline, or step it with the arrow keys. It says itself what was done with an odd entry, so what was said about the depth in a link goes (onUse). From 1,000 feet the letters are smaller, so the heading keeps to its lines. */
  function mountDial(box) {
    depthDial = dial(box, { label: "Depth of the cut, in feet", kind: "cut", min: 0, max: FLOOR_FT, step: 50, snap: () => 10, value: Math.round(S.want), onUse: () => { S.said = ""; redraw(); }, onChange: (v) => { stopGlide(); setDepth(v); }, onRest: redraw, onShow: (v) => box.closest("h1")?.classList.toggle("long", v >= 1000) });
    // The dial's underline is parked beside the heading so the heading reads as one sentence, then laid under the number.
    const num = depthDial.input, track = box.querySelector(".track"), park = $(".park"); park.replaceChildren(track);
    const lay = () => { if (gone || !num.isConnected) return; const a = num.getBoundingClientRect(), p = $(".ask").getBoundingClientRect(); num.style.marginRight = -a.width + "px"; park.style.transform = `translate(${Math.round(a.left - p.left)}px, ${Math.round(a.top - p.top)}px)`; park.style.width = Math.round(a.width) + "px"; park.style.height = Math.round(a.height) + "px"; };
    // One watch for the number and the heading. The heading stays when the number is made again (each time the rock question is asked), so the old watch has to stop.
    numberSize?.disconnect(); numberSize = new ResizeObserver(lay); numberSize.observe(num); numberSize.observe($(".ask")); document.fonts?.ready.then(lay); lay();
  }

  // ---- depth ---------------------------------------------------------------------------------------------------
  function setDepth(v, keep = true) { S.depth = Math.min(FLOOR_FT, Math.max(0, v)); if (keep) { S.want = S.depth; address(); if (S.table) { clearTimeout(tableTimer); tableTimer = setTimeout(showTable, 200); } } redraw(); }
  const stopGlide = () => { cancelAnimationFrame(fall); fall = 0; };
  /** Sets the cut by hand, from either handle or the map's keys. Doing so while another question is open goes back to the rock question. */
  function cutTo(v) { S.said = ""; stopGlide(); if (S.ask !== "rock") { S.want = v; ask("rock", { quiet: true }); stopGlide(); } setDepth(v); }
  /** Lowers or lifts the cut to a depth. */
  function glideTo(goal, ms = 700) {
    stopGlide(); const a = S.depth, t0 = performance.now(); if (calm() || a === goal || !layers) { S.depth = layers ? goal : 0; redraw(); rest(); return; }
    const step = (now) => { const k = Math.min(1, (now - t0) / ms); setDepth(a + (goal - a) * ease(k), false); if (k < 1) fall = requestAnimationFrame(step); else { fall = 0; S.depth = goal; redraw(); rest(); } }; fall = requestAnimationFrame(step);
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
    S.spot = spot; S.readFor = S.depth; const one = q(); if (!spot) { tip.hidden = true; return; }
    let head, lines;
    if (spot.wall !== undefined) { head = "Edge of Missouri"; lines = [`${capital(SAY[[...ground.index.layers.codes, "SOIL"][spot.wall]])}, ${whole(Math.round(spot.ft / 10) * 10)} ft down`]; }
    else {
      const i = spot.out ? -1 : ground.grid.cell(spot.lat, spot.lon);
      if (i < 0 || ground.county[i] === 255) { S.spot = { ...spot, out: true }; head = "Outside Missouri"; lines = ["This tool covers Missouri only."]; }
      else {
        const r = !one ? null : S.ask === "rock" ? (layers ? one.readAt(i, columnAt(layers, i, FLOOR_FT), S.depth) : null) : one.readAt(i); head = ground.shapes.counties[ground.county[i]][0];
        lines = !r ? [] : S.ask === "rock" ? [`${safe(r.label)} ${Math.round(S.depth) ? `at ${whole(Math.round(S.depth))} ft` : "at the land surface"}.`] : [`<strong>${safe(r.head)}</strong>`, safe(r.text)];
      }
    }
    tip.innerHTML = `<b>${safe(head)}</b>${lines.map((l) => `<span>${l}</span>`).join("")}${S.spot.out || spot.wall !== undefined ? "" : S.touch ? '<button type="button" class="solid" data-drill>Drill here</button>' : `<i>${S.keys ? "Press Enter" : "Click"} to drill a well here.</i>`}`;
    tip.hidden = false; const w = tip.offsetWidth, h = tip.offsetHeight, { w: W, h: H } = room, b = frame.inner ?? { x0: 0, y0: 0, x1: W, y1: H };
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
    S.tip = { x: Math.round(Math.max(4, Math.min(W - w - 4, x))), y: Math.round(Math.max(4, Math.min(H - h - 4, y))), w, h };
    tip.style.transform = `translate(${S.tip.x}px, ${S.tip.y}px)`;
    clearTimeout(sayTimer); if (S.keys) sayTimer = setTimeout(() => { $("[data-say]").textContent = tip.innerText.replace(/\.?\n+/g, ". "); }, 300);
  }
  /** The pointed county drawn heavier, a leader from the point to its callout, and the drill mark. */
  function paintTouch() {
    const dpr = Math.min(2, devicePixelRatio || 1), { w: W, h: H } = room; if (top.width !== Math.round(W * dpr) || top.height !== Math.round(H * dpr)) { top.width = Math.round(W * dpr); top.height = Math.round(H * dpr); }
    t.setTransform(dpr, 0, 0, dpr, 0, 0); t.clearRect(0, 0, W, H); const p = S.spot; if (!p || p.out || p.wall !== undefined) return;
    const i = ground.grid.cell(p.lat, p.lon), lift = solid.drop(S.depth), b = solid.box; if (i < 0 || ground.county[i] === 255) return;
    t.save(); t.translate(b.x, b.y + lift); t.lineWidth = 2; t.strokeStyle = INK; t.stroke(solid.countyPath(ground.county[i])); t.restore();
    if (!tip.hidden) { const { x: tx, y: ty, w, h } = S.tip, ex = tx > p.x ? tx : tx + w, ey = Math.max(ty + 12, Math.min(ty + h - 12, p.y)); t.strokeStyle = INK; t.lineWidth = 1.2; t.beginPath(); t.moveTo(p.x, p.y); t.lineTo(ex + (tx > p.x ? -14 : 14), ey); t.lineTo(ex, ey); t.stroke(); }
    t.lineCap = "round"; if (lift > 3) { t.strokeStyle = INK; t.lineWidth = 3; t.beginPath(); t.moveTo(p.x, p.y - lift); t.lineTo(p.x, p.y); t.stroke(); }
    t.fillStyle = INK; t.beginPath(); t.arc(p.x, p.y, 3.6, 0, 7); t.fill();
  }
  /** True while the cut is moving, by hand or by itself. */
  const moves = () => ruler.held || mapHandle.held || depthDial?.held || fall !== 0;
  /** Figure 2, the captions and the pointer's marks, drawn at once. Before the map is in there is nothing to draw; without room, the next frame does it. */
  const refresh = () => { if (!ruler || !solid.box.w) return; look(); if (noRoom()) { redraw(); return; } drawHandles(); captions(); paintTouch(); };
  function point(e) { S.resting = false; const r = top.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; S.keys = false; S.touch = e.pointerType === "touch"; const p = solid.spotAt(x, y, S.depth); read(p ? { ...p, x, y } : { x, y, out: true }); refresh(); }
  /** Puts the pointer on a latitude and longitude (keyboard, starting sites, and the resting place). */
  function aim(lat, lon, resting = false) { S.resting = resting; const [x, y] = solid.pointOf(lat, lon); S.keys = !resting; S.touch = false; read({ lat, lon, x, y: y + solid.drop(S.depth) }); refresh(); }
  /** Until the reader points somewhere, the pointer rests in the middle of the state and its callout says what a click does. */
  let taken = false;
  function rest() { if (taken || gone || busy || S.table || !solid || !layers || small() || coarse() || S.ask !== "rock" || (S.spot && !S.resting)) return; aim(REST[0], REST[1], true); }
  function leave() { S.spot = null; S.resting = false; tip.hidden = true; refresh(); }

  // ---- the drill going in: a hole drilled down through the block, in place, then the site screen opens -----------------
  function open(lat, lon) {
    if (busy) return; busy = true; tip.hidden = true;
    const i = solid ? ground.grid.cell(lat, lon) : -1;              // the map is not in yet: no block to drill, so the site opens at once
    if (calm() || !layers || i < 0 || ground.county[i] === 255 || S.table) { ctx.go("site", { lat: +lat.toFixed(5), lon: +lon.toFixed(5) }); return; }
    const column = columnAt(layers, i, FLOOR_FT), [x, y0] = solid.pointOf(lat, lon), a = S.depth, t0 = performance.now(), long = solid.drop(FLOOR_FT) + 30, dpr = Math.min(2, devicePixelRatio || 1);
    drillTiles ??= canvasPatterns(t, rockStyles(ground.index.layers.codes), dpr); S.spot = null; el.classList.add("drilling");
    const step = (now) => {
      if (gone) return; const k = Math.min(1, (now - t0) / 820), down = ease(Math.min(1, k * 1.15)), y = y0 + solid.drop(a);
      t.setTransform(dpr, 0, 0, dpr, 0, 0); t.clearRect(0, 0, room.w, room.h); const w = 12, h = long * down; t.save(); t.beginPath(); t.rect(x - w / 2, y, w, h); t.clip();
      for (const b of column) { const yb = y + b.top / FLOOR_FT * long, hb = (b.bottom - b.top) / FLOOR_FT * long; t.fillStyle = drillTiles[b.index]; t.fillRect(x - w / 2, yb, w, hb); t.fillStyle = INK; t.fillRect(x - w / 2, yb, w, 1); } t.restore();
      t.strokeStyle = INK; t.lineWidth = 1.6; t.strokeRect(x - w / 2, y, w, h); t.fillStyle = GOLD; t.beginPath(); t.moveTo(x - w / 2 - 3, y + h); t.lineTo(x + w / 2 + 3, y + h); t.lineTo(x, y + h + 14); t.closePath(); t.fill(); t.stroke(); t.fillStyle = PAPER_HI; t.fillRect(x - w / 2 - 5, y - 10, w + 10, 10); t.strokeRect(x - w / 2 - 5, y - 10, w + 10, 10);
      if (k < 1) requestAnimationFrame(step); else ctx.go("site", { lat: +lat.toFixed(5), lon: +lon.toFixed(5) });
    }; requestAnimationFrame(step);
  }

  // ---- table --------------------------------------------------------------------------------------------------------
  function showTable() { if (!answered()) return; groups ??= byCounty(ground.county, ground.shapes.counties.length); const d = Math.round(S.want), data = S.ask === "rock" ? qs.rock.table(groups, sliceCells(layers, ground.county, d, new Uint8Array(ground.county.length)), d) : q().table(groups); countyTable($(".counties"), data, S.ask === "rock" ? `What rock is ${whole(d)} feet down?` : ASKS[S.ask], `missouri-${S.ask}${S.ask === "rock" ? "-" + d + "ft" : ""}-by-county`); }
  function setTable(on) { S.table = on; $(".counties").hidden = !on; for (const s of [".tap", ".plate", ".secfig", ".side", ".foot"]) $(s).hidden = on; $(".by-county").textContent = on ? "Back to the map" : "Show as a table by county"; el.classList.toggle("as-table", on); if (on) { tip.hidden = true; if (S.ask === "rock" && !S.said) note.hidden = true; showTable(); } else { size(); redraw(); } address(); }

  // ---- layout ---------------------------------------------------------------------------------------------------------
  /**
   * The height Figure 1 may take: what the window has left under the header and the space above the figure, so the whole map is
   * on the screen without scrolling. On a phone the map comes after the question, so there it is kept to one screen's height.
   */
  function roomDown() {
    const stacked = matchMedia("(max-width: 760px)").matches, above = stacked ? 0 : stand.getBoundingClientRect().top + scrollY;
    return Math.max(LEAST_TALL, innerHeight - above - ABOVE_FOLD);
  }
  /** Sizes the plate: the block is as large as the figure's width and the window's height allow, with room west of it for the gold handle. */
  async function size() {
    look(); if (!solid || S.table || noRoom()) return;
    const W = room.w, tiny = W < 520, m = tiny ? ROOM_SMALL : ROOM, across = W - m.side * 2, tall = solid.lean + THICK;
    // The handle stands west of the block's southwest corner, which is itself this share of the block's width in from its west edge.
    const corner = solid.plan.at(...CORNER)[0], handle = (tiny ? HANDLE.smallWide : HANDLE.wide) + SCALE_GAP + 5;
    const byWidth = Math.min(across - m.pad * 2, (across - m.pad - handle) / (1 - corner)), byHeight = (roomDown() - m.head - m.above - m.below - 6) / tall;
    const w = Math.floor(Math.min(byWidth, byHeight)), left = Math.max(m.pad, handle - corner * w, (across - w) / 2);
    const x0 = m.side, y0 = m.head, y = y0 + m.above, y1 = Math.round(y + w * tall + m.below), H = y1 + 6;
    const box = { x: Math.round(x0 + left), y, w, width: W, height: H, thick: THICK, lean: 1 };
    stand.classList.toggle("tiny", tiny); stand.style.height = H + "px"; const column = fitColumn();
    if (sizing && Object.keys(box).every((k) => sizing[k] === box[k])) { if (column) redraw(); return; }
    sizing = box;
    if (!(await solid.resize(box)) || gone) return;                // the window changed again meanwhile: that size is on its way
    faceKey = ""; names = []; frame.layout({ x0, y0, x1: W - m.side, y1 }); redraw(); rest();
  }
  /** Figure 2's column ends level with Figure 1 where the two stand side by side, so the whole of its handle's travel is on the screen too. True when it changed. */
  function fitColumn() {
    const beside = $(".side").getBoundingClientRect().left > stand.getBoundingClientRect().right;
    const room = stand.getBoundingClientRect().bottom - $(".ruler").getBoundingClientRect().top;
    return ruler.fit(beside ? Math.max(COLUMN.least, Math.min(COLUMN.most, room)) : COLUMN.usual);
  }
  // The figure's width, the header's height, the list above Figure 2 and the window's own size all change the room there is.
  const watch = new ResizeObserver(() => size()), onWindow = () => size();
  addEventListener("resize", onWindow);

  // ---- events ----------------------------------------------------------------------------------------------------------
  el.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.ask) ask(b.dataset.ask); else if (b.dataset.start) { const s = STARTS[+b.dataset.start]; taken = true; open(s[2], s[3]); } else if (b.matches(".by-county")) setTable(!S.table);
    else if (b.matches("[data-drill]") && S.spot) open(S.spot.lat, S.spot.lon);
  });
  // Pointing at a starting site shows where it is on the map, without moving the map.
  el.addEventListener("pointerover", (e) => { const b = e.target.closest?.("[data-start]"); if (b && solid?.box.w && !busy) { const s = STARTS[+b.dataset.start]; aim(s[2], s[3]); S.keys = false; tip.querySelector("i")?.remove(); paintTouch(); } });
  el.addEventListener("pointerout", (e) => { if (e.target.closest?.("[data-start]") && !busy) { leave(); rest(); } });
  top.addEventListener("pointermove", (e) => { if (!busy && solid?.box.w && e.pointerType !== "touch") { taken = true; point(e); } });
  top.addEventListener("pointerleave", (e) => { if (!busy && e.pointerType !== "touch" && !S.keys) leave(); });
  top.addEventListener("click", (e) => { if (busy || !solid?.box.w) return; taken = true; const touch = e.pointerType === "touch"; point(e); if (!touch && S.spot && !S.spot.out && S.spot.wall === undefined) open(S.spot.lat, S.spot.lon); });
  top.addEventListener("focus", () => { if (top.matches(":focus-visible") && solid?.box.w && (!S.spot || S.resting)) { taken = true; aim(38.45, -92.5); } });
  top.addEventListener("blur", () => { if (S.keys && !busy) { S.keys = false; leave(); } });
  top.addEventListener("keydown", (e) => {
    if (!solid?.box.w) return;
    const go = { ArrowUp: [1, 0], ArrowDown: [-1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key], p = S.spot && !S.spot.out && S.spot.wall === undefined ? S.spot : { lat: 38.45, lon: -92.5 };
    if (go && !(e.altKey || e.ctrlKey || e.metaKey)) { e.preventDefault(); taken = true; const by = e.shiftKey ? 0.5 : 0.08, lat = p.lat + go[0] * by, lon = p.lon + go[1] * by * 1.25, i = ground.grid.cell(lat, lon); if (i >= 0 && ground.county[i] !== 255) aim(lat, lon); else $("[data-say]").textContent = "The state line. This tool covers Missouri only."; }
    else if ((e.key === "Enter" || e.key === " ") && S.spot) { e.preventDefault(); open(p.lat, p.lon); } else if (e.key === "Escape") leave();
    else if (e.key === "PageDown" || e.key === "PageUp") { e.preventDefault(); cutTo(keyed(S.depth, e.key)); }
  });
  top.setAttribute("aria-label", "Map of Missouri. Arrow keys move the drill, Shift moves faster, Page Down and Page Up lower and raise the cut, Enter drills there.");

  /** Some files came in, or will not: if the question on the screen was waiting for them, it is answered now, or says so. */
  function arrived() { if (!el.classList.contains("is-waiting") || !(answered() || missing)) return; ask(S.ask, { quiet: true }); if (S.table) setTable(true); }
  /**
   * Loads the answer maps of the three pumping questions, once: when the reader points at, focuses or picks one of them.
   * After they failed to load, only picking a question tries again.
   */
  function getAnswers() {
    if (!ground || asking) return; missing = false; kept.lenses ??= loadLenses(ground);
    asking = kept.lenses.then((files) => { if (!gone) for (const one of wellQuestions(ground, files)) qs[one.id] = one; })
      .catch((error) => { console.error(error); kept.lenses = asking = null; missing = true; }).then(() => { if (!gone) arrived(); });
  }
  for (const near of ["pointerover", "focusin"]) $(".next").addEventListener(near, (e) => { if (!missing && e.target.closest("[data-ask]:not([data-ask=rock])")) getAnswers(); });

  // ---- start -------------------------------------------------------------------------------------------------------------
  (async () => {
    try {
      kept.ground ??= loadGround(); ground = await kept.ground; if (gone) return;
      kept.layers ??= loadLayers(ground.index); if (S.ask !== "rock") getAnswers();
      solid = makeSolid(base, ground); frame = makeFrame($(".atlas"), solid, ground);
      const onRest = () => redraw();
      ruler = makeRuler($(".ruler"), ground.index.layers.codes, { onDepth: cutTo, onRest });
      mapHandle = makeHandle({ name: "Cut depth on the map, in feet", feetPerPixel: () => FLOOR_FT / solid.drop(FLOOR_FT), onDepth: cutTo, onRest });
      top.after(mapHandle.el); sayDepth("At the land surface");
      section = makeSection($(".sec"), ground, { lat: SECTION_LAT, tags: [{ kind: "well", name: "Vernon County test well", lon: STARTS[0][3] }, { kind: "county", name: restCounty(), lon: REST[1] }].filter((tg) => tg.name) });
      $(".sec").addEventListener("section-ready", () => redraw());
      ask(S.ask, { quiet: true }); for (const part of [$(".plate"), $(".starts"), document.getElementById("draft")]) if (part) watch.observe(part);
      await size();
      drillNow = (lat, lon) => { if (busy || gone) return busy; if (!S.table) scrollTo(0, 0); tip.hidden = true; open(lat, lon); return true; };
      // The resting callout is placed again once the river names are drawn (redraw waits for the next frame), so it keeps off them.
      riverNames().then((r) => { if (!gone) { rivers = r; redraw(); requestAnimationFrame(() => requestAnimationFrame(() => { if (!gone && S.resting) rest(); })); } }).catch((error) => console.error(error));
      const l = await kept.layers; qs.rock = rockQuestion(ground, l); await solid.addLayers(l); if (gone) return;
      layers = l; section.setLayers(l); arrived(); rest(); $(".wait").remove(); el.dataset.ready = "yes"; redraw();
    } catch (error) { console.error(error); kept.ground = kept.layers = null; if (!gone) { $(".wait")?.remove(); put(answer, "The statewide files did not load. Check the connection and reload the page."); } }
  })();
  // The header's search uses the same drill as a click on the map; when it cannot run, the site opens directly.
  return { drill(lat, lon) { if (!drillTo(lat, lon)) ctx.go("site", { lat, lon }); }, unmount() { gone = true; drillNow = null; watch.disconnect(); numberSize?.disconnect(); removeEventListener("resize", onWindow); section?.stop(); lowSection.stop(); cancelAnimationFrame(frame1); cancelAnimationFrame(gliding); stopGlide(); for (const id of [urlTimer, sayTimer, tableTimer]) clearTimeout(id); } };
}
