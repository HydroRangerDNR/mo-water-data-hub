// The words and marks on the 3D model (block-3d.js): the pumping well, a pin for every well on record, the drop at each
// ring, the level before pumping, the towns, and which way is which. Wells, rivers and leaders are drawn on a canvas over
// the model; words are HTML. Both are placed again after every drawn frame, from where the model puts each spot.
//
//   const labels = makeLabels(stage);          adds the canvas and the words to the stage
//   labels.place(block, state);                 block = makeBlock's model; state = what block-3d.js knows (see place)
//   labels.end();
//
// A word that finds no clear room is left out, the least important first (RANK), so words never cover each other. A word whose
// own spot stands behind rock is left out too; each is judged by itself, so a small turn takes away only what it hides.
import { WELLS, wellFill } from "../lib/symbols.js";
import { whole, feetShort, miles, bearingWord, safe, countyLabel } from "../lib/format.js";
import { LOOSE } from "../../engine/column.js";
import { INK, RED, GOLD, HYDRO, PAPER_HI } from "./engrave.js";
import { ringsFor, readCurve } from "./block.js";
import { pinnedDrop } from "./sheet-math.js";

/** Lower numbers are placed first. */
const RANK = { probe: 0, well: 0, picked: 1, key: 1, open: 2, second: 2, ring: 3, before: 5, pinned: 5, high: 6, wall: 6, way: 7, land: 8, town: 9 };
// How far a word may move up or down from its spot, in its own heights. NEAR: for words on the land, which belong to one spot. STAY: for a word beside its own dot.
const SHIFTS = [0, 0.6, -0.6, 1.2, -1.2, 1.9, -1.9], NEAR = [0, 0.6, -0.6], STAY = [0];
const DOT = 5;                           // the room a dot takes on each side of its middle, in pixels
const shapes = Object.fromEntries(Object.entries(WELLS).map(([kind, w]) => [kind, new Path2D(w.path)]));
const meets = (a, b, gapX, gapY) => a[0] < b[2] + gapX && a[2] > b[0] - gapX && a[1] < b[3] + gapY && a[3] > b[1] - gapY;

export function makeLabels(stage) {
  const marks = document.createElement("canvas"), tags = document.createElement("div");
  marks.className = "marks"; tags.className = "tags"; marks.setAttribute("aria-hidden", "true"); tags.setAttribute("aria-hidden", "true"); stage.append(marks, tags);
  const pen = marks.getContext("2d"), kept = new Map(); let asked = [], pins = [], keepOff = [], drops = [];

  // ---- placing words -----------------------------------------------------------------------------------------------
  /**
   * Asks for a word. spots = [[x, y, ax, ay], ...] in order of preference; ax and ay shift it by a share of its own size in
   * percent (-50, -50 centers it). A spot off the stage is not used. dot = the mark the word belongs to: covered, the word goes too.
   * moves = how far it may shift from its spots.
   */
  function ask(id, rank, spots, html, { cls = "", dot = null, moves = RANK[rank] >= RANK.land ? NEAR : SHIFTS } = {}) { asked.push({ id, rank: RANK[rank], spots, html, cls, dot, moves }); }
  const boxOf = ([x, y]) => [x - DOT, y - DOT, x + DOT, y + DOT];
  /** The word's own element, measured once per wording. */
  function tagFor({ id, html, cls }) {
    let t = kept.get(id);
    if (!t) { t = document.createElement("div"); tags.append(t); kept.set(id, t); }
    t.hidden = false;
    if (t.dataset.as !== cls + html) { t.dataset.as = cls + html; t.className = `tag ${cls}`; t.innerHTML = html; t.dataset.w = t.offsetWidth; t.dataset.h = t.offsetHeight; }
    return t;
  }
  /** Places every word asked for, the most important first. The place used last time is tried first, so words do not flicker while the model turns. */
  function settle(w, h) {
    const taken = [...keepOff], shown = new Set(); asked.sort((a, b) => a.rank - b.rank);
    for (const [i, q] of asked.entries()) {
      const spots = q.spots.filter(([x, y]) => x > -6 && x < w + 6 && y > -6 && y < h + 6), must = q.rank <= 1; if (!spots.length || (!must && q.dot && taken.some((o) => meets([...q.dot, ...q.dot], o, 3, 3)))) continue;
      const t = tagFor(q), W = +t.dataset.w, H = +t.dataset.h, tries = [];
      for (const move of must ? STAY : q.moves) for (const [x, y, ax, ay] of spots) { const left = Math.min(w - W - 3, Math.max(3, x + W * ax / 100)), top = Math.min(h - H - 2, Math.max(2, y + H * (ay / 100 + move))); tries.push([left, top, left + W, top + H]); }
      // Better places first: clear of other words, of the dots of the drops (its own, and those still to be named) and of the wells' pins.
      const dots = q.rank > RANK.ring ? [] : asked.slice(i).filter((o) => o.dot && o.rank <= RANK.ring).map((o) => boxOf(o.dot));
      const last = Math.min(tries.length - 1, +t.dataset.at || 0), order = [last, ...tries.keys()], clear = (k) => !taken.some((o) => meets(tries[k], o, 6, 3)), offDots = (k) => clear(k) && !dots.some((o) => meets(tries[k], o, 0, 0)), offPins = (k) => offDots(k) && !pins.some((o) => meets(tries[k], o, 2, 1));
      const k = order.find(offPins) ?? (q.rank < RANK.way ? order.find(offDots) : undefined) ?? (q.rank < RANK.ring ? order.find(clear) : undefined) ?? (must ? 0 : undefined);
      if (k === undefined) { t.dataset.at = 0; continue; }
      t.dataset.at = k; shown.add(q.id); taken.push(tries[k]); if (q.dot && q.rank <= RANK.ring) taken.push(boxOf(q.dot)); t.style.transform = `translate(${tries[k][0].toFixed(1)}px,${tries[k][1].toFixed(1)}px)`;
    }
    for (const [id, t] of kept) if (!shown.has(id)) t.hidden = true;
    asked = []; pins = []; keepOff = []; return shown;
  }

  // ---- marks on the canvas -----------------------------------------------------------------------------------------
  const stroke = (points) => { pen.beginPath(); points.forEach((p, i) => (i ? pen.lineTo(...p) : pen.moveTo(...p))); pen.stroke(); };
  /** The rivers and valley walls the method uses, along the land. */
  function drawEdges(block) {
    for (const e of block.g.edges ?? []) {
      if (e.whole.length < 4) continue;
      const river = e.kind === "river", onLand = (x, z) => !(x > 0 && z > 0); let run = [];
      pen.lineWidth = river ? 3.5 : 2; pen.strokeStyle = river ? HYDRO : INK; pen.setLineDash(river ? [] : [9, 5]);
      e.whole.forEach(([x, z], i) => { if (i % 3 && i < e.whole.length - 1) return; if (onLand(x, z)) run.push(block.spot(x, block.land(x, z) + 0.03, z)); else { if (run.length > 1) stroke(run); run = []; } });
      if (run.length > 1) stroke(run); pen.setLineDash([]);
      // Its name stands on the land, by the line, so it does not cover the cone; in the cut only where the land has no room.
      // One that does not reach the cut matters less, and is named only where no well is in the way.
      const land = e.whole.filter(([x, z], i) => i % 8 === 4 && onLand(x, z) && Math.hypot(x, z) > 2.5).map(([x, z]) => block.spot(x, block.land(x, z) + 0.03, z));
      const spots = [...land.map(([x, y]) => [x, y - 4, -50, -100]), ...land.map(([x, y]) => [x, y + 4, -50, 0]), ...(e.cutMid && !block.hidden(e.cutMid[0], 0.02, e.cutMid[1]) ? [[...block.spot(e.cutMid[0], 0.02, e.cutMid[1]), -50, -115]] : [])];
      if (spots.length) ask("edge" + e.name, e.cutMid ? "wall" : "land", spots, `${safe(e.name)}, ${miles(e.distance_ft / 5280)} mi`, { moves: NEAR });
    }
  }
  /** A pin for each well: wells in other rock first and small, then those in the pumped aquifer, then the one picked or pointed at. */
  function drawPins(block, state) {
    const { g, sidesSeen } = block, tubes = sidesSeen.a || sidesSeen.b, limit = state.result.scenario.limit_ft, size = g.wells.length > 260 ? 0.72 : g.wells.length > 120 ? 0.85 : 1;
    const rankOf = (s) => (s.n.id === state.selected || s.n.id === state.hovered ? 2 : s.n.drop ? 1 : 0);
    for (const pass of [0, 1, 2]) for (const s of g.wells) {
      if (rankOf(s) !== pass) continue;
      const foot = block.spot(s.x, s.y, s.z), head = block.spot(s.x, s.y + [0.12, 0.4, 0.7][pass], s.z), k = size * [0.6, 1, 1.35][pass], drop = state.dropOf(s.n);
      pen.strokeStyle = INK; pen.lineWidth = 1; stroke([foot, head]);
      // A well that stands in rock the model keeps: its depth, drawn through the rock while it is picked or pointed at.
      if (pass === 2 && s.n.depth_ft && !s.glass) { const low = block.spot(s.x, Math.max(g.base, s.y - s.n.depth_ft * g.ft), s.z); pen.lineWidth = 2; pen.strokeStyle = PAPER_HI; stroke([foot, low]); pen.strokeStyle = INK; pen.setLineDash([4, 3]); stroke([foot, low]); pen.setLineDash([]); stroke([[low[0] - 5, low[1]], [low[0] + 5, low[1]]]); }
      pen.save(); pen.translate(...head); pen.scale(k, k); pen.lineWidth = 1.2 / k; pen.strokeStyle = INK; pen.fillStyle = wellFill(drop === null ? s.n : { drop: { p50: drop } }, limit, s.n.id === state.selected);
      const shape = shapes[s.n.kind] ?? shapes.other; pen.fill(shape); pen.stroke(shape); pen.restore();
      s.head = head; pins.push([head[0] - 5 * k, head[1] - 5 * k, head[0] + 5 * k, Math.max(head[1] + 5 * k, foot[1])]);
      if (s.glass) { const top = block.spot(s.x, s.y, s.z), low = block.spot(s.x, s.low, s.z); if (tubes) pins.push([top[0] - 4, top[1], top[0] + 4, low[1]]); }
    }
  }
  /** The pumping well's mark: the red ring and cross of the plate's other drawings. */
  function drawPump(block) {
    const [x, y] = block.spot(0, block.land(0, 0) + 1.25, 0), r = 6.5;
    pen.beginPath(); pen.arc(x, y, r, 0, 7); pen.fillStyle = PAPER_HI; pen.fill(); pen.strokeStyle = RED; pen.lineWidth = 2; pen.stroke(); pen.lineWidth = 1.6;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) stroke([[x + dx * r * 0.45, y + dy * r * 0.45], [x + dx * r * 1.55, y + dy * r * 1.55]]);
    pen.beginPath(); pen.arc(x, y, 1.9, 0, 7); pen.fillStyle = RED; pen.fill();
    return [x, y];
  }

  /** A second pumping well: a gold box on the land, as the key shows it, and its name beside it. */
  function drawSecond(block, well, i) {
    const [x, z] = block.blockOf(well); if (Math.abs(x) >= 10 || Math.abs(z) >= 10) return;
    const p = block.spot(x, block.land(x, z) + 0.3, z), box = [p[0] - 6, p[1] - 5, 12, 10]; pen.fillStyle = GOLD; pen.strokeStyle = INK; pen.lineWidth = 1.6; pen.fillRect(...box); pen.strokeRect(...box); keepOff.push([p[0] - 7, p[1] - 6, p[0] + 7, p[1] + 6]);
    ask("second" + i, "second", [[p[0], p[1] - 10, -50, -100], [p[0] + 14, p[1], 0, -50], [p[0] - 14, p[1], -100, -50], [p[0], p[1] + 10, -50, 0]], "Second well");
  }

  // ---- what the words say ------------------------------------------------------------------------------------------
  /**
   * The line out from the well that the drops are read along, as an angle round the cut in radians (0 = its first side).
   * Where the drop is the same in every direction: one line by the side of the cut that faces the reader, so the distances read
   * outward in order. Where it differs by direction: the direction the screen's own number is read in, which along a valley is the
   * same both ways; null when that way is not in the cut.
   */
  function lineOut(block, result) {
    const { g, eye } = block; if (!g.field) return ((eye.az - 45 + 540) % 360) - 180 <= 0 ? 0.36 : Math.PI / 2 - 0.36;          // by the first side for half of a full turn, by the second for the other half
    const way = result.profile.bearing_deg - g.facing, both = result.method.boundaries.length > 0 && !result.scenario.others.length;
    const inCut = (both ? [way, way + 180] : [way]).map((deg) => ((deg % 360) + 360) % 360).find((deg) => deg <= 90);
    return inCut === undefined ? null : inCut * Math.PI / 180;
  }
  /**
   * The drop at each ring and at the reader's own distance: a dot on the cone at the spot, and the words beside it. The
   * reader's own is the big number beside the model, in the same figures (said). Where the drop differs by direction only
   * that one is written, as the rings have no one number there. A dot behind rock is left out.
   */
  function askDrops(block, { result, curve, checkMile, said }) {
    const { g } = block, angle = lineOut(block, result); if (angle === null) return;
    const place = (mi) => [mi * g.mi * Math.cos(angle), mi * g.mi * Math.sin(angle)], seen = (mi) => { const [x, z] = place(mi); return !block.hidden(x, block.waterY(block.dropNear(x, z)), z); };
    const list = [...new Set([...(g.field ? [] : ringsFor(g.half)), checkMile])].filter((mi) => mi < g.half * 0.99 && seen(mi)).sort((a, b) => a - b);
    drops = list.map((mi) => {
      const key = mi === checkMile, id = key ? "key" : "ring" + mi, text = `${+mi.toFixed(2)} mi: ${key ? safe(said) : feetShort(readCurve(curve.mi, curve.p50, mi))} ft`, at = block.onSheet(mi, angle), [x, y] = at;
      const beside = [[x + 9, y, 0, -50], [x + 5, y + 6, 0, 0], [x, y + 8, -50, 0], [x + 5, y - 6, 0, -100], [x, y - 8, -50, -100], [x - 5, y + 6, -100, 0], [x - 9, y, -100, -50], [x - 5, y - 6, -100, -100]];
      ask(id, key ? "key" : "ring", beside, text, { cls: key ? "key" : "", dot: at, moves: STAY });
      const [X, Z] = place(mi); return { id, key, mi, text, at, x: X, z: Z };
    });
  }
  /** The dots of the drops whose words found room, the reader's own distance larger. Gold, as a white dot would read as a home well. */
  function drawDrops() {
    pen.fillStyle = GOLD; pen.strokeStyle = INK;
    for (const { key, at } of drops) { pen.beginPath(); pen.arc(...at, key ? 4 : 3, 0, 7); pen.fill(); pen.lineWidth = key ? 1.5 : 1.2; pen.stroke(); }
  }
  /** What stands on the sides of the cut: the level before pumping, the far end of the range, a pinned answer, and how far each side reaches. */
  function askCut(block, { result, curve, day, worstLine, pinned }) {
    const { g, sidesSeen } = block, level = -block.now.still * g.ft, open = (list, ax, ay) => list.filter((at) => !block.hidden(...at)).map((at) => [...block.spot(...at), ax, ay]);
    // Written on the first side of the cut, or on the second once the first is turned away.
    const side = (list, height, ax, ay) => { const on = sidesSeen.a ? (t) => [t, 0] : sidesSeen.b ? (t) => [0, t] : null; return !on ? [] : open(list.map((t) => { const [x, z] = on(t); return [x, Math.min(height(t), block.land(x, z) - 0.05), z]; }), ax, ay); };
    const y = (c, key) => (t) => block.waterY(readCurve(c.mi, c[key], t / g.mi));
    ask("before", "before", side([8.4, 7, 5.6, 9.6], () => level, -50, -118), result.still ? "Water level" : "Water before pumping");
    if (block.shown.range && day === null) ask("high", "high", side([8.4, 7, 5.6, 4.4, 3.2], y(curve, "p90"), -50, 25), worstLine || "High end of the range");
    if (pinned && block.shown.ghost) ask("pinned", "pinned", side([5.4, 7, 4], (t) => block.waterY(pinnedDrop(pinned)(g.facing + (sidesSeen.a ? 0 : 90), t / g.mi)), -50, 20), "Pinned");
    const east = open([-1, -4, 2].map((z) => [10, block.land(10, z), z]), 6, 30), south = open([-1.5, -4, 1].map((x) => [x, block.land(x, 10), 10]), -50, 40);
    ask("wayA", "way", east, `${miles(g.half)} mi ${bearingWord(g.facing)}`, { cls: "way" }); ask("wayB", "way", south, `${miles(g.half)} mi ${bearingWord(g.facing + 90)}`, { cls: "way" });
  }
  /** The pumping well: its name above it, and where it is open to the rock beside its bottom. */
  function askWell(block, { result, narrow }, [px, py]) {
    const s = result.scenario, w = result.well, county = countyLabel(result.place.county), from = Math.min(w.open_from_ft, s.depth_ft);
    ask("well", "well", [[px, py - 11, -50, -100]], `Your well${county && !narrow ? `, ${safe(county)}` : ""}`);
    const bottom = block.spot(0, -block.now.depth * block.g.ft, 0), top = block.spot(0, 0.8, 0); keepOff.push([px - 11, py - 11, px + 11, py + 11], [top[0] - 9, top[1], bottom[0] + 9, bottom[1] + 6]);
    // With the cut turned away the bore still shows through the rock (block.js); from nearly overhead it is only a stub, with nothing to write beside.
    if (block.cutSeen || block.eye.el < 45) ask("open", "open", [[bottom[0], bottom[1], narrow ? -50 : -112, narrow ? 25 : -60], [bottom[0], bottom[1], 12, -40]], `${LOOSE.includes(w.unit) ? "Screened in the sand" : "Open to the rock"}<br><span>${whole(from)} to ${whole(s.depth_ft)} ft deep</span>`);
  }
  /** Ring distances and the nearest towns, on the land. */
  function askLand(block, { towns, narrow }) {
    const { g } = block, onLand = (x, z) => !(x > 0 && z > 0), ground = (x, z) => block.spot(x, block.land(x, z), z);
    for (const mi of ringsFor(g.half)) { if (mi >= g.half * 0.99) continue; const r = mi * g.mi; ask("land" + mi, "land", [200, 240, 170, 280].map((deg) => { const a = deg * Math.PI / 180; return [...ground(r * Math.cos(a), r * Math.sin(a)), -50, -50]; }), `${miles(mi)} mi`, { cls: "land" }); }
    if (narrow) return [];
    const list = (towns ?? []).map((t) => { const [x, z] = block.blockOf(t); return { ...t, x, z }; }).filter((t) => Math.abs(t.x) < 9 && Math.abs(t.z) < 9 && onLand(t.x, t.z) && Math.hypot(t.x, t.z) > 1.6).sort((a, b) => b.size - a.size).slice(0, 4);
    return list.map((t, i) => { const [x, y] = ground(t.x, t.z); ask("town" + i, "town", [[x + 7, y, 0, -50], [x - 7, y, -100, -50], [x, y - 5, -50, -100]], safe(t.name), { cls: "town", dot: [x, y] }); return ["town" + i, x, y]; });
  }

  /**
   * Runs after every drawn frame.
   * state: result, curve (the drop by distance the screen shows), said (the big number as it is printed), day, worstLine, pinned, selected, hovered, probe { at, mi,
   * drop } or null, checkMile, towns, dropOf(neighbor) -> feet or null, narrow.
   */
  function place(block, state) {
    const { w, h } = block.size, sharp = Math.min(2, devicePixelRatio || 1); if (!block.g || !state.result) return;
    if (marks.width !== Math.round(w * sharp) || marks.height !== Math.round(h * sharp)) { marks.width = Math.round(w * sharp); marks.height = Math.round(h * sharp); }
    pen.setTransform(sharp, 0, 0, sharp, 0, 0); pen.clearRect(0, 0, w, h); pen.lineJoin = "round";
    drawEdges(block); drawPins(block, state); const pump = drawPump(block); askWell(block, state, pump);
    state.result.scenario.others.forEach((o, i) => drawSecond(block, o, i));
    drops = []; if (!state.result.still) askDrops(block, state); askCut(block, state);
    const dots = askLand(block, state);
    if (state.probe) { const p = block.spot(...state.probe.at); pen.beginPath(); pen.arc(...p, 4, 0, 7); pen.fillStyle = "#F1D38A"; pen.fill(); pen.strokeStyle = INK; pen.lineWidth = 1.3; pen.stroke(); }
    const shown = settle(w, h); drops = drops.filter((d) => shown.has(d.id)); drawDrops();
    for (const [id, x, y] of dots) if (shown.has(id)) { pen.beginPath(); pen.arc(x, y, 2.6, 0, 7); pen.fillStyle = PAPER_HI; pen.fill(); pen.strokeStyle = INK; pen.lineWidth = 1.1; pen.stroke(); }
  }
  return { place, /** The drops written on the cone now: { mi, text, at: its dot on the stage, x, z: the same on the block }. */ get drops() { return drops; }, end() { marks.width = marks.height = 0; marks.remove(); tags.remove(); kept.clear(); } };
}
