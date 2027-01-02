// The "3D" view of the site screen: a block of the real ground with a quarter cut away at the well, to turn and look into.
// The pumping well and every well on record that stands in the cut are drawn at their real depths, with the cone of drawdown
// between them. block.js draws the model, block-labels.js writes on it, and block-flat.js stands in where there is no WebGL.
//
//   const view = mount3d(host, { onWell, onRead, onReady, still });   onReady: the model, or the flat drawing, can now be painted
//   view.paint(state);       state: the same numbers the words beside the model show (see paint)
//   view.info                { exag, ve, deep }: feet of rock one foot of drop is drawn as; how many times taller depth is than distance; feet down to the block's base
//   view.end();              gives the graphics memory and the browser's graphics context back
//
// One source for every number: the cone is drawn from the curve the big number is read from, and the drop in each neighbor
// well is the number the screen prints for that well (state.dropOf). Nothing is worked out again here. Pointing at a dot on
// the cone says what its label says, and pointing anywhere else says what a click there would read.
// Hands: drag to turn, turn the wheel to go closer once the pointer has rested on the model (js/mapview.js has the same
// rule for the hub's maps), the buttons under the model, or the keys they name. A button moves the front of the block the
// way its name says, as a drag that way does. A click never moves the model.
import { loadThree, makeBlock, readCurve, LOOKS } from "./block.js";
import { makeLabels } from "./block-labels.js";
import { drawFlat } from "./block-flat.js";
import { graphics } from "./sheet-map.js";
import { pinnedDrop } from "./sheet-math.js";
import { rangeless } from "./findings.js";
import { whole, feet, feetShort, miles, bearingWord } from "../lib/format.js";
import { wellNote } from "./plan.js";

const WAKE_MS = 500;                     // the wheel is the page's until the pointer has been on the model this long with the wheel still
const TURN = 15, TILT = 8, CLOSER = 1.3;  // one press of a button or a key: degrees round, degrees up or down, times closer
const CLICK_PX = 5;                      // a press that moves less than this is a click, not a turn
const NEAR_PX = 11;                      // how close to a well the pointer names it
const DOT_PX = 8;                        // how close to a gold dot the pointer reads that dot
const FAR_MI = 10;                       // the farthest the tool works out a drop
const CLICK = "Click to read the drop here.";
const NO_3D = "This browser cannot draw in 3D, so the same ground is shown flat.";

/** The middle of the pumping well on the stage: the buttons and keys go closer to it, as the wheel goes to the pointer. */
const middle = (b) => b.spot(0, -b.now.depth * b.g.ft / 2, 0);
// turnBy moves the eye, so the block seems to go the other way: the front goes right when the eye goes left.
const ACTS = [
  { act: "left", text: "Turn left", keys: "ArrowLeft", run: (b) => b.turnBy(TURN, 0) },
  { act: "right", text: "Turn right", keys: "ArrowRight", run: (b) => b.turnBy(-TURN, 0) },
  { act: "up", text: "Tilt up", keys: "ArrowUp", run: (b) => b.turnBy(0, -TILT) },
  { act: "down", text: "Tilt down", keys: "ArrowDown", run: (b) => b.turnBy(0, TILT) },
  { act: "in", text: "Zoom in", keys: "+", run: (b) => b.closer(CLOSER, ...middle(b)) },
  { act: "out", text: "Zoom out", keys: "-", run: (b) => b.closer(1 / CLOSER, ...middle(b)) },
  { act: "reset", text: "Reset view", keys: "0", run: (b) => b.reset() }
];
const KEYS = { "=": "+", "_": "-", Home: "0" };          // other keys for the same acts
const PAGE = `<div class="m3-stage">
  <div class="m3-view" tabindex="0" role="img"></div>
  <p class="hovertip" role="status" hidden></p>
  <p class="m3-wait" role="status">Building the 3D model.</p>
</div>
<div class="m3-tools" role="group" aria-label="Move the 3D model">${ACTS.map((a) => `<button type="button" data-act="${a.act}" aria-keyshortcuts="${a.keys === "+" ? "Plus" : a.keys === "-" ? "Minus" : a.keys}">${a.text}</button>`).join("")}<button type="button" data-act="next" aria-keyshortcuts="N">Next well</button></div>`;

/** The distance a click at a spot reads the drop at, as the screen shows distances: hundredths of a mile under 1 mile, tenths above. */
const readAt = (mi) => Math.min(FAR_MI, Math.max(0.1, +mi.toFixed(mi < 1 ? 2 : 1)));

export function mount3d(host, { onWell = () => {}, onRead = () => {}, onReady = () => {}, still = false } = {}) {
  host.innerHTML = PAGE; const stops = [];
  const stage = host.querySelector(".m3-stage"), view = host.querySelector(".m3-view"), tip = host.querySelector(".hovertip"), wait = host.querySelector(".m3-wait"), tools = host.querySelector(".m3-tools");
  let block = null, labels = null, flat = null, last = null, built = "", hovered = null, probe = null, mouse = null, ended = false, sized = "", builtFor = 0, builds = 0;

  // ---- starting, and doing without 3D ------------------------------------------------------------------------------
  /** The same answer as a flat drawing, with one sentence that says why. */
  function goFlat(why) {
    if (ended || flat) return; console.warn("No 3D here:", why);
    labels?.end(); block?.end(); block = labels = null; tools.hidden = true; tip.hidden = true; host.classList.add("is-flat");
    flat = document.createElement("canvas"); flat.className = "flat"; view.replaceChildren(flat); wait.textContent = NO_3D; wait.hidden = false; wait.classList.add("said");
    if (last) paint(last);
  }
  // three.js is fetched only now, when the view is opened, and not at all where the browser has no WebGL.
  if (graphics() === "none") goFlat("no WebGL");
  else loadThree().then((THREE) => {
    if (ended) return;
    block = makeBlock(THREE, view, { still, look: LOOKS.atlas, whole: true, onDraw: relabel, onLost: () => goFlat("the graphics stopped") });
    labels = makeLabels(view); wait.hidden = true; hands(); onReady();
  }).catch((error) => goFlat(error.message));

  // ---- drawing -----------------------------------------------------------------------------------------------------
  /**
   * state: { site, result, curve, said, day, on, bearing, half, selected, pinned, checkMile, towns, aquifer, worstLine, dropOf, tall, wide }.
   *   curve      the drop by distance the big number is read from, and said, that number as it is printed;     aquifer   its values, where the drop differs by direction
   *   dropOf(n)  the drop the screen gives for neighbor n, in feet, or null
   *   day        the day of the film, or null;     on   the same as a number;     tall, wide   the size of the stage in pixels
   */
  function paint(state) {
    last = state; const { site, result, curve, tall, wide } = state;
    stage.style.height = tall + "px"; stage.style.width = wide + "px"; describe();
    if (flat) { drawFlat(flat, result, curve); return; }
    if (!block) return;
    ground(site, result, state); fit(tall, wide);
    const now = new Map(result.neighbors.map((n) => [n.id, n]));
    for (const w of block.g.wells) { const n = now.get(w.n.id); if (n) w.n = n; w.over = (state.dropOf(w.n) ?? 0) > result.scenario.limit_ft; }
    const near = state.pinned && Math.hypot(state.pinned.scenario.lat - site.point.lat, state.pinned.scenario.lon - site.point.lon) < 0.05 && state.pinned.result.ok ? { well: state.pinned.result.well, at: pinnedDrop(state.pinned) } : null;
    block.water(result, { curve, day: state.on, range: state.day === null && !result.still && !rangeless(result), ghost: near, aquifer: state.aquifer, neighborDrop: (n) => state.dropOf(n) ?? 0 }); block.light(state.selected);
    if (!mouse) { if (state.selected) nameWell(state.selected); else tip.hidden = true; }          // what the mouse rests on is read again once this is drawn (relabel)
  }
  /** Builds the ground again when the place, its size, the way it is cut or the depth it needs has changed. */
  function ground(site, result, { half, bearing }) {
    const need = Math.max(result.scenario.depth_ft, result.well.aquifer_bot_ft), fits = block.g && need * 1.04 < block.g.deep && need > builtFor * 0.6;          // while the well deepens a little, the same ground serves
    const key = [site.point.lat, site.point.lon, half, bearing, result.scenario.bedrock_ft, result.well.group, result.scenario.depth_ft > result.well.aquifer_bot_ft, result.scenario.river, result.scenario.walls, result.scenario.radius_mi].join();
    if (key === built && fits) return;
    built = key; builtFor = need; builds++; hovered = probe = null; block.build({ site, result, half, facing: bearing }); sized = "";
  }
  /** Sets the model in the stage, with room round it for the well's name above and the distances below. */
  function fit(tall, wide) {
    const now = [tall, wide].join(); if (now === sized) return;
    sized = now; const side = wide < 560 ? 10 : 30; block.resize(wide, tall, { x: side, y: 40, w: wide - 2 * side, h: tall - 62 });
  }
  /** Sets the words and marks over the model. */
  function write() { labels.place(block, { ...last, hovered, probe, narrow: last.wide < 560 }); if (!tip.hidden && tip.dataset.well) putTip(); }
  /** After every drawn frame: the words again, and what the mouse rests on, as the numbers or the view may have changed under it. */
  function relabel() { if (!last || !labels || !block?.g) return; write(); if (mouse) look(...mouse); }
  /** What the picture shows, for a screen reader. */
  function describe() {
    const { result, half, curve, checkMile } = last, drop = readCurve(curve.mi, curve.p50, checkMile);
    view.setAttribute("aria-label", `3D model of the ground around the well, ${miles(2 * half)} miles across, with a quarter cut away. The well is ${whole(result.scenario.depth_ft)} feet deep.${result.still ? "" : ` ${miles(checkMile)} ${checkMile <= 1 ? "mile" : "miles"} away the water drops ${feet(drop)} feet.`}${flat ? "" : " Arrow keys turn it, plus and minus zoom, 0 resets the view, N names the next well."}`);
  }

  // ---- what the pointer is on --------------------------------------------------------------------------------------
  let written = "";                      // the slip's words now: the same words are not written again at every frame, so a screen reader is not told them again
  /** Shows a slip of paper at a spot of the stage, kept inside it. */
  function slip(html, x, y) {
    if (html !== written) tip.innerHTML = written = html; tip.hidden = false; const w = tip.offsetWidth, h = tip.offsetHeight, left = Math.min(Math.max(4, x + 14), last.wide - w - 4), over = y - h - 12;
    tip.style.transform = `translate(${left.toFixed(1)}px, ${(over > 2 ? over : Math.min(last.tall - h - 2, Math.max(2, y + 16))).toFixed(1)}px)`;
  }
  const wellOn = (id) => block?.g?.wells.find((w) => w.n.id === id) ?? null;
  /** Names a well beside its mark. */
  function nameWell(id) {
    const w = wellOn(id); if (!w) { tip.hidden = true; return; }
    // The same words as in the other views (plan.js). A well that is picked says which one of the block's wells it is, so each press of Next well says something new.
    const list = id === last.selected ? inOrder() : null, place = list ? `Well ${whole(list.indexOf(w) + 1)} of ${whole(list.length)}. ` : "";
    tip.dataset.well = id; tip.dataset.html = `${place}${wellNote(w.n, last.result, last.day === null ? null : { day: last.day, drop: last.dropOf(w.n) })}${w.cut ? " It is deeper than the model shows." : ""}`; putTip();
  }
  /** Sets the slip beside the well's mark, or beside the part of its tube that shows when the reader has gone closer; none for a well out of sight. */
  function putTip() {
    const w = wellOn(tip.dataset.well); if (!w) { tip.hidden = true; return; }
    const inside = ([x, y]) => x > -4 && x < last.wide + 4 && y > -4 && y < last.tall + 4, marks = [block.spot(w.x, w.y + 0.4, w.z), ...(w.glass ? [0.25, 0.5, 0.75, 1].map((t) => [w.x, w.y + (w.low - w.y) * t, w.z]).filter((q) => !block.hidden(...q)).map((q) => block.spot(...q)) : [])], at = marks.find(inside);
    if (at) slip(tip.dataset.html, ...at); else tip.style.transform = "translate(-9999px, 0)";
  }
  /** The well under the pointer, by its pin or anywhere down the part of its tube that shows: { well, off }, off = how far it is from the pointer in pixels. */
  function wellUnder(x, y) {
    let best = null, near = NEAR_PX;
    for (const w of block.g.wells) {
      let d = w.head ? Math.hypot(w.head[0] - x, w.head[1] - y) : 99;
      if (w.glass) {
        const top = block.spot(w.x, w.y, w.z), low = block.spot(w.x, w.low, w.z), t = Math.min(1, Math.max(0, (y - top[1]) / ((low[1] - top[1]) || 1))), off = Math.hypot(top[0] + (low[0] - top[0]) * t - x, top[1] + (low[1] - top[1]) * t - y) + 1;
        if (off < d && off <= near && !block.hidden(w.x, w.y + (w.low - w.y) * t, w.z)) d = off;
      }
      if (d < near || (d === near && w.n.drop && !best?.n.drop)) { near = d; best = w; }
    }
    return { well: best, off: near };
  }
  /** The gold dot under the pointer, when no well is nearer to it: a dot is drawn over the tubes behind it. */
  function dotUnder(x, y, near) {
    let best = null; near = Math.min(near, DOT_PX);
    for (const d of labels.drops) { const off = Math.hypot(d.at[0] - x, d.at[1] - y); if (off <= near) { near = off; best = d; } }
    return best;
  }
  /**
   * The drop where the pointer is: { at, words, reads }, reads = the distance a click would set, or null. A dot gives its own
   * label. Elsewhere it is the drop at the distance a click there reads, so the slip and the big number agree.
   */
  function dropUnder(x, y, dot) {
    if (dot) return { at: [dot.x, block.waterY(block.dropNear(dot.x, dot.z)), dot.z], reads: dot.key ? null : dot.mi, words: `<b>${dot.text}</b>. ${dot.key ? "This is the drop you are reading now." : CLICK}` };
    const { result, curve } = last, spot = result.still ? null : block.under(x, y), field = block.g.field; if (!spot) return null;
    // Where the drop differs by direction it can only be read inside the cut, where the model works it out.
    if (field && spot.on === "land") return null;
    if (spot.mi > FAR_MI + 0.05) return { at: spot.at, reads: null, words: `More than ${FAR_MI} miles away. The drop is worked out up to ${FAR_MI} miles.` };
    const mi = readAt(spot.mi); if (!field) return { at: spot.at, reads: mi, words: `<b>${mi} mi: ${feetShort(readCurve(curve.mi, curve.p50, mi))} ft</b>. ${CLICK}` };
    // There the big number is read along one line, so a click changes its distance and not its direction.
    const way = bearingWord(block.g.facing + Math.atan2(spot.z, spot.x) * 180 / Math.PI), line = result.method.boundaries.length ? "along the valley" : bearingWord(result.profile.bearing_deg);
    return { at: spot.at, reads: mi, words: `<b>${mi} mi ${way}: ${feetShort(block.dropNear(spot.x, spot.z))} ft</b>. Click to read the drop ${mi} mi ${line}.` };
  }
  /** Reads what is under the pointer: a well by name, or the drop at that distance. */
  function look(x, y) {
    const was = [hovered, probe], { well, off } = wellUnder(x, y), dot = dotUnder(x, y, off); hovered = !dot && well ? well.n.id : null; probe = hovered ? null : dropUnder(x, y, dot);
    if (hovered) nameWell(hovered); else if (probe) { delete tip.dataset.well; slip(probe.words, x, y); } else if (last.selected) nameWell(last.selected); else { delete tip.dataset.well; tip.hidden = true; }
    view.style.cursor = hovered ? "pointer" : ""; if (was[0] !== hovered || was[1] || probe) write();
  }
  function lookAway() { hovered = probe = mouse = null; delete tip.dataset.well; if (last?.selected) nameWell(last.selected); else tip.hidden = true; relabel(); }

  // ---- hands, wheel and keys ---------------------------------------------------------------------------------------
  const spotOf = (e) => { const b = view.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  /** The wells in the order Next well names them: those hanging in the cut first, each group from the nearest out. */
  const inOrder = () => [...block.g.wells].sort((a, b) => Boolean(b.glass) - Boolean(a.glass) || a.n.dist_mi - b.n.dist_mi);
  /** Picks the next well out from the last one picked, so the keyboard and a finger reach every name. */
  function nextWell() {
    const list = inOrder(); if (!list.length) { slip("No wells are on record on this block.", last.wide / 2 - 80, 60); return; }
    const at = list.findIndex((w) => w.n.id === last.selected); hovered = probe = mouse = null; onWell(list[(at + 1) % list.length].n.id, true);
  }
  function act(name) { if (!block?.g) return; if (name === "next") return nextWell(); probe = null; ACTS.find((a) => a.act === name)?.run(block); }
  function hands() {
    let held = null, awake = false, timer = 0, taken = -WAKE_MS;          // taken = when the model last took a turn of the wheel
    const sleep = () => { clearTimeout(timer); awake = false; }, doze = () => { clearTimeout(timer); timer = setTimeout(() => { awake = true; }, WAKE_MS); };
    const scrolled = () => { if (!awake && view.matches(":hover")) doze(); }; addEventListener("scroll", scrolled, { passive: true }); stops.push(() => { clearTimeout(timer); removeEventListener("scroll", scrolled); });
    view.addEventListener("pointerenter", () => { if (!awake) doze(); }); view.addEventListener("pointerleave", () => { sleep(); if (!held) lookAway(); });
    view.addEventListener("pointerdown", (e) => { if (e.button) return; awake = true; held = { x: e.clientX, y: e.clientY, moved: 0 }; view.setPointerCapture(e.pointerId); });
    view.addEventListener("pointermove", (e) => {
      if (!block.g) return; if (!held) { if (e.pointerType !== "touch") { mouse = spotOf(e); look(...mouse); } return; }
      const dx = e.clientX - held.x, dy = e.clientY - held.y; held.moved += Math.abs(dx) + Math.abs(dy); held.x = e.clientX; held.y = e.clientY; if (held.moved <= CLICK_PX) return;
      hovered = probe = mouse = null; if (!last.selected) tip.hidden = true; view.classList.add("turning");
      block.turnBy(-dx * 0.3, e.pointerType === "touch" ? 0 : dy * 0.25);          // a finger moving up or down scrolls the page
    });
    const letGo = (e) => {
      const was = held; held = null; view.classList.remove("turning"); if (!was || was.moved > CLICK_PX || e.type === "pointercancel" || !block.g) return;
      look(...spotOf(e)); if (hovered) onWell(hovered, false); else if (probe?.reads) onRead(probe.reads);
    };
    view.addEventListener("pointerup", letGo); view.addEventListener("pointercancel", letGo);
    view.addEventListener("wheel", (e) => {
      // The wheel is the page's while the page is being scrolled past the model, and again when it is turned down with the
      // whole model in view: there is no further out to go. A turn the model has taken stays the model's until the wheel
      // rests, so the end of a long turn outward does not move the page.
      const done = block.g && block.closeness === 1 && e.deltaY > 0 && e.timeStamp - taken > WAKE_MS;
      if (!e.ctrlKey && (!awake || done)) { awake = false; doze(); return; }
      e.preventDefault(); taken = e.timeStamp; if (!block.g) return;
      const step = e.deltaY * (e.deltaMode === 1 ? 30 : 1); block.closer(Math.exp(-Math.min(200, Math.max(-200, step)) * 0.0022), ...spotOf(e));
    }, { passive: false });
    view.addEventListener("keydown", (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return; const key = KEYS[e.key] ?? e.key, name = key.toLowerCase() === "n" ? "next" : ACTS.find((a) => a.keys === key)?.act;
      if (name) { e.preventDefault(); act(name); }
    });
    tools.addEventListener("click", (e) => { const b = e.target.closest("[data-act]"); if (b) act(b.dataset.act); });
  }

  /** What the model is drawn with, measured from its own shapes: for the browser check (tests/ui/test_v12_site3d.py). */
  function measured() {
    if (!block?.g) return null; const { g } = block, feetOf = (mesh) => mesh.scale.y / g.ft, { mi, p50 } = last.curve;
    return { drops: labels.drops.map((d) => ({ ...d, drawn_ft: block.dropNear(d.x, d.z), seen_on: block.under(...d.at)?.on ?? null })), well_at: block.spot(0, 0, 0), builds, closeness: block.closeness, turned: block.eye.az, tilt: block.eye.el, pull: block.pull, bore_ft: block.now.depth, bearing: bearingWord(g.facing),
      cone: [0.25, 0.5, last.checkMile].filter((d) => d < g.half).map((d) => ({ mi: d, drawn_ft: g.field ? null : block.dropNear(d * g.mi * Math.cos(0.6), d * g.mi * Math.sin(0.6)), said_ft: readCurve(mi, p50, d) })),
      wells: g.wells.map((w) => ({ id: w.n.id, in_cut: w.inCut, tube: Boolean(w.glass), depth_ft: w.n.depth_ft, tube_ft: w.glass ? feetOf(w.glass) - 0.05 / g.ft : null, below: Boolean(w.cut), drop_ft: w.lost ? w.drawn : null, lost_ft: w.lost?.visible ? feetOf(w.lost) : 0, least_ft: block.leastDrawn / g.ft, at: w.head ?? null })) };
  }
  host.measured = measured;
  return { paint, get info() { return block?.g ? { exag: block.pull, ve: block.g.ft * 5280 / block.g.mi, deep: block.g.deep, field: Boolean(block.g.field) } : null; }, get isFlat() { return Boolean(flat); }, end() { ended = true; stops.forEach((f) => f()); labels?.end(); block?.end(); block = labels = last = null; delete host.measured; host.replaceChildren(); host.classList.remove("is-flat"); } };
}
