// "Map and section": the plan from above and the cut through the ground below it, on one distance scale.
// The land turns under a fixed cut line, so every well drops straight down into the section.
// This file sets the page up and handles the controls. The drawing is in sheet-plan.js, sheet-cut.js and sheet-ink.js.
// The answer written on the drawing is not read aloud at each change: #speak (site.js) says the answer, in every view.
import { makeMap, graphics } from "./sheet-map.js";
import { paintZones, paintPlan, shows } from "./sheet-plan.js";
import { readyRock, paintRock, paintWater } from "./sheet-cut.js";
import { writeInk, answerWords, tipWords } from "./sheet-ink.js";
import { keyHtml } from "./sheet-key.js";
import { RAD, SPANS, firstSpan, depthToShow, corridor, milesFrom, spotAt, cutAlong, smoothCut, highestGround, dropField, zoneSteps, stepUnder, linesOf, readCurve } from "./sheet-math.js";
import { dayShown } from "./lead.js";
import { rangeless, hardestFirst } from "./findings.js";
import { layersAt } from "../../engine/column.js";
import { bearingWord, whole } from "../lib/format.js";
import { readNumber } from "../lib/units.js";
import { getFile } from "../store.js";
import { turnCss } from "../lib/screen.js";

const HOME = `<form class="sheet-key" aria-label="Choose what the map shows"></form>
<div class="sheet-draw">
  <div class="sheet-map" aria-hidden="true"></div>
  <canvas class="sheet-zones" aria-hidden="true"></canvas><canvas class="sheet-rock" aria-hidden="true"></canvas><canvas class="sheet-marks" aria-hidden="true"></canvas>
  <svg class="sheet-ink" aria-hidden="true"></svg>
  <div class="sheet-turn" role="slider" tabindex="0" aria-label="Direction of the section line" aria-valuemin="0" aria-valuemax="359"></div>
  <div class="sheet-rank" role="slider" tabindex="0" aria-label="Wells on the section, left to right" aria-valuemin="0"></div>
  <button type="button" class="sheet-star" aria-label="Pumping well. Drag to move it, or use the arrow keys."></button>
  <button type="button" class="sheet-bit" role="slider" aria-label="Bottom of the well. Pull down to drill." aria-valuemin="20" aria-valuemax="3500"></button>
  <button type="button" class="sheet-probe" role="slider" aria-label="Distance to read the drop at, in miles" aria-valuemin="0.1" aria-valuemax="10"></button>
  <div class="sheet-answer" tabindex="-1"><div class="sheet-said"></div><p class="sheet-back" hidden><button type="button" class="plain" data-back-day></button></p></div><div class="sheet-tip" hidden></div>
  <p class="sheet-credit">© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>, USGS, Mapzen, U.S. Census Bureau</p>
</div>
<p class="sheet-scale"></p>`;

const LEAST_TALL = 440;          // beside the box at the right the drawing is never less tall than this, in pixels
// The answer box stands at the top of the map, above the gold handle that sets the reading distance and the letters at the ends
// of the cut, all of them on the middle line of the map. Where the map is too low for the box at its full height (130 pixels,
// with the button back in it), the box starts higher and is set smaller (css/sheet.css, data-low). On a phone it always is.
const BOX_TOP = 12, LOW_TOP = 2, BOX_TALL = 130, HANDLE = 10;          // HANDLE: half the handle's width, as it is drawn

/** Distance rings that fit a span. */
const ringsFor = (half) => (half < 2 ? [0.5, 1, 1.5] : half < 4 ? [1, 2, 3] : [1, 5, 10]);

/** Adds this view's stylesheet once, and turns it back on when the view is opened again. */
function addCss() {
  const href = new URL("../../css/sheet.css", import.meta.url).href, have = document.querySelector("link[data-sheet-css]");
  if (have) { turnCss(have, true); return; }
  const l = document.createElement("link"); l.rel = "stylesheet"; l.href = href; l.dataset.sheetCss = ""; document.head.append(l);
  return new Promise((done) => { l.onload = l.onerror = done; });
}
/** Turns this view's styles off when it closes. The printed report also has parts named "sheet". */
function dropCss() { const l = document.querySelector("link[data-sheet-css]"); if (l) turnCss(l, false); }

/**
 * space: gives the room the screen has for this view, each time it is laid out: { tall, aside, below }.
 *   tall   the height the window leaves for the drawing;
 *   aside  the width of the screen's own box at the top right (Largest amount) with its gap, or 0 when that box is not beside;
 *   below  where that box ends. The choices that are not about wells go under it, so the drawing starts at the top.
 */
export function mount(el, { store, go }, space = () => ({})) {
  const root = document.createElement("div"); root.className = "sheet"; root.innerHTML = HOME; el.append(root);
  const $ = (name) => root.querySelector(".sheet-" + name), draw = $("draw"), svg = $("ink");
  const g = { off: 1, half: 5.4, rings: [1, 5, 10], thin: [] }, off = new Set(), look = { hover: null, ghost: null, placing: false, frozen: null, spanFor: "" };
  let map = null, wells = [], places = [], ends = null, field = null, steps = [], lines = [], stateLine = null, todo = new Set(), queued = 0, gone = false, ready = false, cut = [], land = null, rest = 0, others = [], shown = {};
  const drawnBy = new URLSearchParams(location.search).get("map") ?? graphics();          // ?map=none shows the view as a browser without WebGL draws it
  /** The pen for one drawing layer. */
  const ctx = (name) => $(name).getContext("2d");
  const spent = { frames: 0, total: 0, worst: 0 };
  /** What the drawing shows: the store with the values its answer was worked out for. The controls read the store itself, where the hand can be a step ahead. */
  const drawn = () => { const s = store.get(); return { ...s, scenario: s.answered ?? s.scenario }; };

  // ---- working out sizes and scales -------------------------------------------------------------------------
  /** Where everything sits for this window size. */
  function layout() {
    const full = root.clientWidth; if (!full) return; const have = space(), aside = have.aside ?? 0, W = full - aside; g.size = W >= 900 ? "l" : W >= 560 ? "m" : "s"; root.dataset.size = g.size;
    root.style.display = "none"; const given = el.clientHeight; root.style.display = "";                       // the height the page gives this view, if any
    const room = given < 300 ? 0 : given - (g.size === "l" ? 0 : $("key").offsetHeight) - $("scale").offsetHeight - 8;
    // With the box beside it the drawing is as tall as the window allows, so the map and the section show whole; else as before.
    const H = Math.round(aside ? Math.min(980, Math.max(LEAST_TALL, have.tall ?? 0)) : Math.min(980, Math.max(g.size === "l" ? 590 : 640, room)));
    root.dataset.aside = aside ? "yes" : "no"; root.style.setProperty("--below", `${have.below ?? 0}px`); shown.space = JSON.stringify(have); g.full = full;
    draw.style.width = aside ? W + "px" : ""; draw.style.height = H + "px"; g.W = W; g.H = H; g.dpr = drawnBy === "hardware" ? Math.min(2, devicePixelRatio || 1) : 1;
    g.xA = g.size === "l" ? 230 : 0; g.xB = W - (g.size === "l" ? 62 : g.size === "m" ? 48 : 0); g.cx = Math.round((g.xA + g.xB) / 2);
    g.planH = Math.round(g.size === "l" ? Math.min(H * 0.56, Math.max(H * 0.5, (aside ? $("key").firstElementChild?.offsetHeight ?? 0 : $("key").offsetHeight) + 4)) : H * 0.47); g.cy = Math.round(g.planH / 2); g.low = g.size !== "s" && BOX_TOP + BOX_TALL > g.cy - HANDLE; root.dataset.low = g.low ? "yes" : "no"; g.topY = g.planH + (g.size === "s" ? 20 : 24);
    for (const [name, h] of [["zones", g.planH], ["rock", H], ["marks", H]]) { const c = $(name); c.width = Math.round(W * g.dpr); c.height = Math.round(h * g.dpr); c.style.width = W + "px"; c.style.height = h + "px"; ctx(name).setTransform(g.dpr, 0, 0, g.dpr, 0, 0); }
    shown.rockScale = "";                       // a canvas that is given a size is empty
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`); const m = $("map").style; m.left = g.xA + "px"; m.width = g.xB - g.xA + "px"; m.height = g.planH + "px";
    const t = $("turn").style; t.left = g.xA + "px"; t.width = g.xB - g.xA + "px"; t.height = g.planH + "px"; const w = $("credit").style; w.top = g.planH + "px"; w.right = W - g.xB + "px"; const r = $("rank").style; r.left = g.xA + "px"; r.width = g.xB - g.xA + "px"; r.top = g.planH + "px"; r.bottom = 0;
    scale(); placeMap();
  }
  /** Distance scale, depth scale and how much taller the drop is drawn. */
  function scale() {
    const { site, result, scenario } = drawn(); g.S = (g.xB - g.xA) / 2 / g.half; if (!site || !result) return;
    const here = layersAt(site, site.point.lat, site.point.lon, scenario.bedrock_ft); g.ground = here?.ground_ft ?? null; if (g.ground === null) return;
    g.off = corridor(places, g.half); if (shown.highOf !== site || shown.highHalf !== g.half) { shown.highOf = site; shown.highHalf = g.half; shown.high = highestGround(site, g.half); }
    const high = Math.min(shown.high, g.ground + (look.deep ?? 1e9)), deep = look.frozen ?? depthToShow(scenario, result, wells); look.deep = deep;
    g.topE = Math.max(g.ground, Math.min(Math.max(high, g.ground), g.ground + deep * 0.6)); g.deep = Math.max(deep, scenario.depth_ft * 1.04); g.V = (g.H - g.topY - 4) / (g.topE - g.ground + g.deep); g.y = (e) => g.topY + (g.topE - e) * g.V;
    const w = result.ok ? result.well : null; g.rest = w ? w.static_ft : null; g.yRest = w ? g.y(g.ground - w.static_ft) : 0; g.cap = w?.most_it_can_fall_ft ?? Infinity; g.yBit = g.y(g.ground - scenario.depth_ft);
    // The cone may be as tall as the room between the water and the bit, and never less than a sixth of the picture.
    const biggest = ends ? Math.min(g.cap, ends.at(ends.axis, 0.004)) : 0, most = Math.max(g.deep * 0.16, Math.min((g.deep - (g.rest ?? 0)) * 0.5, scenario.depth_ft - (g.rest ?? 0) - 8 / g.V)); g.EX = biggest > 0 ? Math.min(200, Math.max(1, stepUnder(most / biggest))) : 1; g.floor = Math.max(g.yBit - 8, g.yRest + most * g.V);
  }
  const placeMap = () => { const p = store.get().site?.point; if (map && p && g.S) map.place({ w: g.xB - g.xA, h: g.planH, S: g.S, lat: p.lat, lon: p.lon, bearing: store.get().bearing }); };

  // ---- reading the answer -------------------------------------------------------------------------------------
  /** New place: wells, state line and the span to show. */
  function readPlace() {
    const { site, result, scenario } = drawn(); if (!site || !result) return;
    if (shown.landFor !== site) { shown.landFor = site; shown.land = new Map(result.neighbors.map((n) => [n.id, layersAt(site, n.lat, n.lon)?.ground_ft ?? 0])); }
    wells = result.neighbors.map((n) => ({ ...n, ...milesFrom(site.point, n), ground: shown.land.get(n.id) ?? 0, now: n.drop?.p50 ?? null })); places = wells.filter((n) => n.same_aquifer).length > 5 ? wells.filter((n) => n.same_aquifer) : wells;
    lines = linesOf(result); others = scenario.others.map((o) => ({ ...o, ...milesFrom(site.point, o) }));
    ends = result.ok ? dropField(result, site, scenario.days) : null; if (ends) ends.axis = result.profile.bearing_deg ?? 90;
    const spot = `${site.point.lat},${site.point.lon},${result.well?.group}`; if (look.spanFor !== spot && result.ok) { look.spanFor = spot; g.half = Math.max(firstSpan(result, g.size === "l", ends), SPANS.find((q) => q.half > store.get().checkMile * 1.04)?.half ?? 10.6); }
    g.thin = (result.column ?? []).filter((l) => l.thin).map((l) => l.code);
    steps = ends ? zoneSteps(ends, g.half) : []; g.rings = ringsFor(g.half);
    if (stateLine === null && (site.place.state_line_mi ?? 99) < 17) { stateLine = []; getFile("data/state_line.json").then((f) => { stateLine = f.states; readLine(); mark("marks", "ink"); }).catch(() => {}); } else readLine();
  }
  /** The state line near this place, in miles from the well, with the neighbor's name. */
  function readLine() {
    const { site } = store.get(); g.line = null; if (!stateLine || Array.isArray(stateLine) || !site) return; g.line = []; g.states = [];
    for (const [name, parts] of Object.entries(stateLine)) { let best = null; for (const part of parts) { let run = []; for (const [lon, lat] of part) { const p = milesFrom(site.point, { lat, lon }), d = Math.hypot(p.e, p.n); if (d < 40) run.push([p.e, p.n]); else { if (run.length > 1) g.line.push(run); run = []; } } if (run.length > 1) { for (let i = 1; i < run.length; i++) { const [ax, ay] = run[i - 1], [bx, by] = run[i], dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1))), x = ax + t * dx, y = ay + t * dy, d = Math.hypot(x, y); if (!best || d < best.d) best = { d, x, y, name }; } g.line.push(run); } } if (best && best.d < 14) g.states.push(best); }
  }
  /** The drop on the day the clock shows. */
  function readDay() {
    const { site, result, scenario } = drawn(); look.closest = null; if (!result?.ok || !site) { field = null; return; }
    const d = dayShown(store.get()) ?? scenario.days; g.day = d; field = d === scenario.days ? ends : dropField(result, site, d); g.insideFt = field.inside;
    for (const n of wells) n.now = n.drop ? (field.neighbors ? field.neighbors.get(n.id) ?? 0 : n.drop.p50) : null;
    // The hardest-hit well on that day, as the answer names it. It can be another than on the day the pump stops.
    const now = new Map(wells.map((n) => [n.id, n])), first = hardestFirst(result, (n) => now.get(n.id).now)[0]; look.closest = first ? now.get(first.id) : null;
  }
  /** Puts every well where it belongs for this direction. */
  function turnWells() {
    const b = store.get().bearing; g.b = b; g.sn = Math.sin(b * RAD); g.cs = Math.cos(b * RAD);
    for (const n of [...wells, ...others]) { const u = n.e * g.sn + n.n * g.cs, v = -n.e * g.cs + n.n * g.sn; n.u = u; n.x = g.cx + u * g.S; n.y = g.cy - v * g.S; n.cut = Math.abs(u) <= g.half && Math.abs(v) <= g.off; }
  }
  /**
   * Low and high at a distance. Where well tests and the USGS model disagree, the range covers both; `second` is the model's own middle.
   * Where the county run leads, the high line is its worst case (low T), as on the cutaway.
   */
  g.spanAt = (mi) => {
    const c = field.curve, own = (key, at) => readCurve(c.mi, c[key], at), q = field.lead ? null : store.get().result.second_answer; const alone = { p10: own("p10", mi), p90: own("p90", mi) }; if (!q) return { ...alone, alone, second: null };
    const rows = [...q.rings.filter((r) => Math.abs(r.mi - (q.at_mi ?? 1)) > 0.001), { mi: q.at_mi ?? 1, ...q.here }].sort((a, b) => a.mi - b.mi), first = rows[0].mi, m = Math.max(mi, first);
    const other = (key) => readCurve(rows.map((r) => r.mi), rows.map((r) => r[key]), m) * (mi < first ? own(key, mi) / Math.max(1e-9, own(key, m)) : 1);      // closer in than its first ring, it keeps the shape of the curve
    return { p10: Math.min(alone.p10, other("p10")), p90: Math.max(alone.p90, other("p90")), alone, second: other("p50") };
  };
  const curve = (side, mi, key) => { const { bearing } = store.get(), b = bearing + (side < 0 ? 180 : 0); if (mi > field.edge(b).mi) return null; return key === "p50" ? field.at(b, mi) : g.spanAt(mi)[key]; };

  // ---- drawing, only what changed -------------------------------------------------------------------------------
  /** Asks for parts to be redrawn on the next frame: map, zones, rock, marks, ink. */
  function mark(...parts) { parts.forEach((p) => todo.add(p)); if (!queued && !gone) queued = requestAnimationFrame(paint); }
  function paint() {
    queued = 0; const s = drawn(), { site, result, scenario } = s; if (gone || !ready || !site || !result || !g.S || !g.V) return; if (!root.clientWidth) { todo = new Set(ALL); return; }                     // out of sight: wait until it is shown again
    const sound = (name, h) => Math.abs($(name).height - h * g.dpr) < 1.5; if (root.clientWidth !== g.full || !sound("zones", g.planH) || !sound("rock", g.H)) { layout(); ["zones", "rock", "marks", "ink"].forEach((q) => todo.add(q)); }      // the page changed size since the last drawing
    const t0 = performance.now(), now = todo; todo = new Set();
    turnWells(); const seen = wells.filter((n) => shows(n, off));
    g.showRange = Boolean(field && g.day === scenario.days && !rangeless(result) && (field.round || Math.abs(Math.sin((s.bearing - ends.axis) * RAD)) < 0.26));
    if (now.has("map")) map?.turn(s.bearing); else map?.hold?.();
    if (now.has("rock")) drawRock(site, s.bearing, scenario.bedrock_ft);
    const groundAt = (u) => { const x = (u + g.half) / (2 * g.half) * (cut.length - 1), i = Math.max(0, Math.min(cut.length - 2, Math.floor(x))), t = x - i; return (land?.tops.GROUND[i] ?? g.ground) * (1 - t) + (land?.tops.GROUND[i + 1] ?? g.ground) * t; };
    for (const n of wells) if (n.cut) n.land = groundAt(n.u);
    /** Height of the water before pumping: level, but never above the land. */
    g.restAt = (u) => Math.max(g.yRest, g.y(groundAt(u)) + 3);
    const marks = off.has("edges") ? [] : lines.flatMap((l) => { const c = Math.cos((s.bearing - l.toward_deg) * RAD), u = l.distance_ft / 5280 / c; return Math.abs(u) < g.half ? [{ ...l, u, side: Math.sign(u), x: g.cx + u * g.S, ground: groundAt(u) }] : []; });
    if (now.has("zones")) paintZones(ctx("zones"), g, field, steps, off);
    if (now.has("marks")) { const c = ctx("marks"); c.clearRect(0, 0, g.W, g.H); paintPlan(c, g, { wells: seen, off, limit: scenario.limit_ft, selected: s.selected, hover: look.hover, others, line: g.line, lines, closest: look.closest && shows(look.closest, off) ? look.closest : null });
      paintWater(c, g, { curve, showRange: g.showRange, wells: seen, selected: s.selected, hover: look.hover, limit: scenario.limit_ft, well: result.ok && field ? result.well : null, scenario, marks }); }
    // Where the reading line stands, worked out first, so the words on the map can keep off it (sheet-ink.js).
    g.px = s.checkMile > g.half * 0.985 ? g.xB - 1 : g.cx + s.checkMile * g.S;
    if (now.has("ink")) { notes(seen); writeInk(svg, g, { s, wells: seen, field, steps, off, cut, marks, look, others }); }
    const ms = performance.now() - t0; spent.frames++; spent.total += ms; spent.worst = Math.max(spent.worst, ms);
  }
  /** The rock of the section. A new amount or number of days leaves the ground as it was, so it is read again only for another place, line or span, and painted again only when its scale has changed too. */
  function drawRock(site, bearing, bedrock_ft) {
    const where = [bearing, g.half, bedrock_ft, g.thin].join(), scaled = [g.topY, g.topE, g.V].join();
    if (shown.rockOf !== site || shown.rockWhere !== where) { cut = cutAlong(site, bearing, g.half, 80, bedrock_ft); land = smoothCut(cut, g.thin); shown.rockOf = site; shown.rockWhere = where; shown.rockScale = ""; }
    if (shown.rockScale !== scaled) { paintRock(ctx("rock"), g, land); shown.rockScale = scaled; }
  }
  /** Words and handles that sit on the drawing. */
  function notes(seen) {
    const s = drawn(), { result, scenario } = s, at = (name, x, y, on = true) => { const e = $(name); e.hidden = !on; e.style.left = x + "px"; e.style.top = y + "px"; };
    at("star", g.cx, g.cy); at("bit", g.cx, g.y(g.ground - scenario.depth_ft)); const mile = s.checkMile, past = mile > g.half * 0.985, px = past ? g.xB - 1 : g.cx + mile * g.S; g.px = px; at("probe", px, g.cy, Boolean(field) && !past); root.classList.toggle("close", px - g.cx < 46);
    const a = $("answer"); $("said").innerHTML = answerWords(s, field, g, past); $("back").hidden = !field || dayShown(s) === null; $("back").firstChild.textContent = `Back to day ${whole(scenario.days)}`; a.classList.toggle("quiet", !field); const wrap = (px) => { a.style.maxWidth = px ? px + "px" : ""; a.classList.toggle("wrapped", Boolean(px)); return a.offsetWidth; }; let w = wrap(0); const left = field ? px - 1 : g.cx + 24, ay = g.size === "s" ? 3 : g.low ? LOW_TOP : BOX_TOP, room = g.xB - left;
    // The box stays on the map. Where the map has less room than its longest line, that line wraps, if the box then still ends above the handle and the letter at the end of the cut (12.5 px round); else the box moves left.
    if (w > room && room >= 260) { w = wrap(room); if (ay + a.offsetHeight > g.cy - 13) w = wrap(0); }
    const ax = Math.max(g.xA, Math.min(g.xB - w, left)); a.style.left = ax + "px"; a.style.top = ay + "px"; look.answerBox = [ax, ay, ax + w, ay + a.offsetHeight];
    const n = wells.find((q) => q.id === (look.hover ?? s.selected)), tip = $("tip"); tip.hidden = !n || look.dragging; if (n && !tip.hidden) { tip.innerHTML = tipWords(n, s, g); const tw = tip.offsetWidth, th = tip.offsetHeight, low = look.overCut || n.y < 0 || n.y > g.planH, x = n.x + 16 + tw > g.W ? n.x - tw - 16 : n.x + 16; tip.style.left = Math.max(2, x) + "px"; tip.style.top = Math.max(2, Math.min(g.H - th - 4, low ? g.topY + 30 : n.y > g.planH - th - 8 ? n.y - th - 12 : n.y + 14)) + "px"; }
    const v = (name, now, text) => { $(name).setAttribute("aria-valuenow", now); $(name).setAttribute("aria-valuetext", text); };
    v("turn", Math.round(s.bearing), `${bearingWord(s.bearing + 180)} to ${bearingWord(s.bearing)}, ${Math.round(s.bearing)} degrees`); v("bit", scenario.depth_ft, `${whole(scenario.depth_ft)} feet`); v("probe", mile, `${mile} miles`); $("rank").setAttribute("aria-valuemax", seen.filter((q) => q.cut).length);
    // A slider needs a value before its first key press (axe: aria-required-attr); 0 means no well picked yet.
    if (!$("rank").hasAttribute("aria-valuenow")) v("rank", 0, "No well picked yet. Use the arrow keys to step through the wells.");
    $("scale").innerHTML = `Depth is drawn ${whole(g.V * 5280 / g.S)} times taller than distance.${field ? ` Drops are drawn ${g.EX === 1 ? "at the same scale as depth" : whole(g.EX) + " times taller again"}; the feet beside the well are true.` : ""} The section shows wells within ${g.off < 1 ? { 0.5: "half a mile", 0.25: "a quarter mile", 0.1: "a tenth of a mile" }[g.off] : g.off === 1 ? "1 mile" : g.off + " miles"} of the line${g.off * g.S < g.planH / 2 ? ", between the white dots on the map" : ""}. In each well, blue is its water and gold is the part this pumping takes, or red where the drop is more than ${scenario.limit_ft} ft${field?.lead ? ", by the statewide map" : ""}. An empty well has no water level on record.${g.showRange && result.second_answer && !field.lead ? " The cone follows the well tests; the open dot is the USGS model's answer, and the striped range covers both." : ""}${g.size !== "l" && g.thin.length ? ` Too thin to draw, and shown as part of the layer below: ${(result.column ?? []).filter((l) => l.thin).map((l) => `${l.name} (${whole(l.bot_ft - l.top_ft)} ft)`).join(", ")}.` : ""}`;
  }
  /** Rewrites the key when its counts or choices change. The kinds of wells come first; the other choices are kept together, as they can stand apart from them. */
  function key() {
    const html = keyHtml(store.get(), wells, off, g, look, lines); if (html === shown.key) return;
    const old = document.activeElement?.dataset?.key, box = $("key"), rest = document.createElement("div"); shown.key = html; box.innerHTML = html;
    rest.className = "sheet-key-rest"; rest.append(...[...box.children].slice(1)); box.append(rest);
    if (old) root.querySelector(`[data-key="${old}"]`)?.focus();
  }

  // ---- what to do when something changes ---------------------------------------------------------------------------
  const ALL = ["map", "zones", "rock", "marks", "ink"];
  /** In a valley the printed answer is read along it, so the first cut at a place runs that way too. */
  function face(s) {
    const here = `${s.site?.point.lat},${s.site?.point.lon},${s.result?.well?.group}`, first = shown.faced !== here; shown.faced = here;
    if (ends && lines.length && first && s.bearing === 90) { turn(ends.axis); shown.auto = store.get().bearing; }
  }
  function react(s, keys) {
    if (!ready) return;                                        // the first drawing waits for the colors, the letters and the sizes
    if (keys.includes("result") || keys.includes("site") || keys.includes("start")) { if (!s.result || !s.site) { key(); $("back").hidden = true; $("said").textContent = s.status === "loading" ? "Loading this place." : s.message || "Pick a place to start."; return; } const from = `${g.S},${s.site.point.lat},${s.site.point.lon}`; readPlace(); readDay(); key(); layoutIfNeeded(); scale(); if (from !== `${g.S},${s.site.point.lat},${s.site.point.lon}` || shown.point !== s.site.point) { shown.point = s.site.point; placeMap(); }
      if (s.view === "sheet") face(s);
      return mark("zones", "rock", "marks", "ink"); }
    // The other views share the direction: a turn this view made by itself goes when it is left, and one by hand stays.
    if (keys.includes("view")) { if (s.view === "sheet") face(s); else if (shown.auto === s.bearing) { shown.auto = shown.faced = null; turn(90); } }
    if (keys.includes("bearing")) { g.fast = true; clearTimeout(rest); rest = setTimeout(() => { g.fast = false; mark("marks", "ink"); }, 160); }       // plain dots while the land turns
    if (keys.includes("bearing")) return mark(...(field?.round === false ? ALL : ["map", "rock", "marks", "ink"]));     // round drop zones look the same from every side
    if (keys.includes("day")) { readDay(); return mark("zones", "marks", "ink"); }
    if (keys.includes("checkMile") && s.checkMile > g.half && !look.keepSpan) return span(SPANS.find((q) => q.half > s.checkMile * 1.04)?.half ?? 10.6);
    if (keys.includes("selected") || keys.includes("checkMile")) mark("marks", "ink");
  }
  /** Lays the view out again when the screen has more or less room for it than at the last drawing. */
  function fit() { if (!ready || !root.clientWidth || JSON.stringify(space()) === shown.space) return; layout(); mark("zones", "rock", "marks", "ink"); }
  const layoutIfNeeded = () => { if (shown.width !== root.clientWidth || shown.keyH !== $("key").offsetHeight) { shown.width = root.clientWidth; layout(); shown.keyH = $("key").offsetHeight; } };
  function span(half) { g.half = half; g.rings = ringsFor(half); steps = ends ? zoneSteps(ends, half) : []; scale(); placeMap(); key(); mark("zones", "rock", "marks", "ink"); }

  // ---- hands and keys ------------------------------------------------------------------------------------------------
  const stops = [], on = (target, name, fn, options) => { target.addEventListener(name, fn, options); stops.push(() => target.removeEventListener(name, fn, options)); };
  const spotOf = (e) => { const r = draw.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  /** One drag: move(x, y, start) while held, done(moved) when let go. Under 5 pixels it counts as a click. */
  function drag(target, { start, move, done }) {
    let held = null; on(target, "pointerdown", (e) => { if (e.button) return; const [x, y] = spotOf(e); held = { x, y, moved: false }; start?.(held, x, y); });
    on(window, "pointermove", (e) => { if (!held) return; const [x, y] = spotOf(e); if (!held.moved && Math.hypot(x - held.x, y - held.y) < 5) return; held.moved = look.dragging = true; e.preventDefault(); move(x, y, held); }, { passive: false });
    const end = (e) => { if (!held) return; const h = held; held = null; look.dragging = false; done?.(h, e.type === "pointercancel"); }; on(window, "pointerup", end); on(window, "pointercancel", end);
  }
  const set = (patch) => store.set(patch), turn = (b) => set({ bearing: Math.round((((b % 360) + 360) % 360) * 10) / 10 });
  /** The well under a point on the map or on the section, if any. */
  function wellAt(x, y) {
    let best = null, near = 13; for (const n of wells) { if (!shows(n, off)) continue; const d = y < g.planH ? Math.hypot(n.x - x, n.y - y) : n.cut && y > g.y(n.land ?? n.ground) - 10 && y < g.y(n.ground - (n.depth_ft ?? 0)) + 6 ? Math.abs(n.x - x) + (n.same_aquifer ? 0 : 3) : 99; if (d < near) { near = d; best = n; } } return best;
  }
  const where = (x, y) => { const u = (x - g.cx) / g.S, v = (g.cy - y) / g.S; return { e: u * g.sn - v * g.cs, n: u * g.cs + v * g.sn }; };
  /** A click picks a well, or places the second pumping well. It never moves the map. */
  function click(x, y) {
    const s = store.get(); if (look.placing && y < g.planH) { const p = where(x, y), at = spotAt(s.site.point, p.e, p.n); look.placing = false; store.change({ others: [{ lat: +at.lat.toFixed(5), lon: +at.lon.toFixed(5), rate_gpd: s.scenario.rate_gpd, depth_ft: s.scenario.depth_ft, label: "Second well" }] }); key(); return; }
    const n = wellAt(x, y); set({ selected: n && n.id !== s.selected ? n.id : null }); look.hover = null; mark("marks", "ink");
  }
  drag($("turn"), {
    start: (h, x, y) => { h.other = others.findIndex((o) => Math.hypot(o.x - x, o.y - y) < 16); h.a = Math.atan2(y - g.cy, x - g.cx) / RAD; h.b = store.get().bearing; },
    move: (x, y, h) => { if (h.other >= 0) { others[h.other].x = x; others[h.other].y = y; look.ghost = { x, y, other: h.other }; mark("ink"); return; } shown.turned = true; turn(h.b - (Math.atan2(y - g.cy, x - g.cx) / RAD - h.a)); },
    done: (h, lost) => { shown.turned = false; if (h.other >= 0 && look.ghost) { const p = where(look.ghost.x, look.ghost.y), at = spotAt(store.get().site.point, p.e, p.n), list = store.get().scenario.others.map((o, i) => (i === h.other ? { ...o, lat: +at.lat.toFixed(5), lon: +at.lon.toFixed(5) } : o)); look.ghost = null; store.change({ others: list }); return; } if (!h.moved && !lost) click(h.x, h.y); }
  });
  drag($("rank"), { move: () => {}, done: (h, lost) => { if (!h.moved && !lost) click(h.x, h.y); } });
  /** Moving the pumping well: a second star follows the hand, and the place is read again when it is let go. */
  const moveWell = (x, y) => { const p = where(x, y), at = spotAt(store.get().site.point, p.e, p.n); look.ghost = null; go("site", { lat: at.lat, lon: at.lon }); };          // one step in the browser's history, so Back returns to the first place
  drag($("star"), { move: (x, y) => { look.ghost = { x: Math.max(g.xA, Math.min(g.xB, x)), y: Math.max(6, Math.min(g.planH - 6, y)) }; mark("ink"); }, done: (h, lost) => { const q = look.ghost; look.ghost = null; if (q && !lost) moveWell(q.x, q.y); else mark("ink"); } });
  /** With Alt, Ctrl or Cmd held a key is the browser's: Alt and the left arrow is Back, which undoes a moved well. */
  const browsers = (e) => e.altKey || e.ctrlKey || e.metaKey;
  let nudge = 0; on($("star"), "keydown", (e) => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d || browsers(e)) return; e.preventDefault(); const q = look.ghost ?? { x: g.cx, y: g.cy }, k = Math.max(4, g.S * 0.1); look.ghost = { x: q.x + d[0] * k, y: q.y + d[1] * k }; mark("ink"); clearTimeout(nudge); nudge = setTimeout(() => look.ghost && moveWell(look.ghost.x, look.ghost.y), 800); });
  const deeper = (ft) => store.change({ depth_ft: Math.max(20, Math.min(3500, Math.round(ft))) });
  drag($("bit"), { start: () => { look.frozen = g.deep; }, move: (x, y) => { const ft = g.ground - (g.topE - (y - g.topY) / g.V), step = g.deep > 700 ? 5 : 1; if (ft > g.deep * 0.985) look.frozen = Math.min(3600, look.frozen * 1.02); deeper(Math.round(ft / step) * step); }, done: () => { look.frozen = null; look.deep = undefined; scale(); mark("rock", "marks", "ink"); } });
  const readAt = (mi) => { look.keepSpan = true; set({ checkMile: Math.max(0.1, Math.min(10, +mi.toFixed(mi < 2 ? 2 : 1))), checkChosen: true }); look.keepSpan = false; };
  drag($("probe"), { move: (x) => { const mi = Math.abs(x - g.cx) / g.S, q = mi < 1 ? 0.05 : mi < 3 ? 0.1 : 0.25; readAt(Math.min(g.half * 0.98, Math.round(mi / q) * q)); } });
  const arrows = (name, fn) => on($(name), "keydown", (e) => { const d = { ArrowRight: 1, ArrowUp: name === "bit" ? -1 : 1, ArrowLeft: -1, ArrowDown: name === "bit" ? 1 : -1, PageUp: name === "bit" ? -5 : 5, PageDown: name === "bit" ? 5 : -5 }[e.key]; if (d && !browsers(e)) { e.preventDefault(); fn(d); } });
  arrows("turn", (d) => turn(store.get().bearing + d * 5)); arrows("bit", (d) => deeper(store.get().scenario.depth_ft + d * (g.deep > 700 ? 10 : 2))); arrows("probe", (d) => readAt(Math.min(g.half * 0.98, store.get().checkMile + d * (g.half < 3 ? 0.05 : 0.25))));
  arrows("rank", (d) => { const list = wells.filter((n) => n.cut && shows(n, off)).sort((a, b) => a.x - b.x); if (!list.length) return; const i = list.findIndex((n) => n.id === store.get().selected), n = list[i < 0 ? (d > 0 ? 0 : list.length - 1) : (i + Math.sign(d) + list.length) % list.length]; look.overCut = true; set({ selected: n.id }); $("rank").setAttribute("aria-valuenow", list.indexOf(n) + 1); $("rank").setAttribute("aria-valuetext", new DOMParser().parseFromString(tipWords(n, drawn(), g).replace(/<br>/g, ". "), "text/html").body.textContent); });
  on(draw, "pointermove", (e) => { if (e.buttons || e.pointerType === "touch" || !g.S) return; const [x, y] = spotOf(e), n = e.target.closest(".sheet-turn, .sheet-rank") ? wellAt(x, y) : null, id = n?.id ?? null; look.overCut = y > g.planH; const over = !n && y > g.topY && x > g.xA && x < g.xB ? x : null; if (id !== look.hover) { look.hover = id; mark("marks", "ink"); } if (over !== look.over) { look.over = over; look.overY = y; mark("ink"); } $("turn").style.cursor = look.placing ? "crosshair" : n ? "pointer" : ""; });
  on(draw, "pointerleave", () => { if (look.hover || look.over) { look.hover = look.over = null; mark("marks", "ink"); } });
  // The second well's amount is read by the rule of Change more. The key is written again once the keyboard has moved on.
  on($("key"), "change", (e) => { const t = e.target; if (t.name === "span") return span(+t.value); if (t.name === "rate2") { const s = store.get().scenario, got = readNumber(t.value, "rate"); look.rateSaid = got.note; shown.key = ""; if (got.value !== null) store.change({ others: s.others.map((o, i) => (i ? o : { ...o, rate_gpd: got.value })) }); setTimeout(key, 60); return; } if (t.type === "checkbox") { t.checked ? off.delete(t.name) : off.add(t.name); key(); mark("zones", "marks", "ink"); } });
  on($("key"), "click", (e) => { const b = e.target.closest("button")?.dataset.key; if (b === "add") { look.placing = !look.placing; key(); } if (b === "drop") { look.rateSaid = ""; store.change({ others: [] }); } if (b === "along" && ends) turn(ends.axis); if (b === "across" && ends) turn(ends.axis + 90); });
  on($("key"), "submit", (e) => e.preventDefault()); on(root, "keydown", (e) => { if (e.key === "Escape" && (look.placing || look.ghost)) { look.placing = false; look.ghost = null; key(); mark("ink"); } });

  // ---- starting and stopping --------------------------------------------------------------------------------------------
  const stop = store.subscribe(react), watch = new ResizeObserver(() => { if (!ready) return; if (shown.width !== root.clientWidth || shown.height !== el.clientHeight) { shown.width = root.clientWidth; shown.height = el.clientHeight; layout(); mark("zones", "rock", "marks", "ink"); } }); watch.observe(el);
  Promise.all([addCss(), readyRock(), document.fonts.load("600 14px Commissioner")]).then(() => { if (gone) return; ready = true; const s = store.get(); if (s.result && s.site) { readPlace(); readDay(); } key(); layout(); shown.width = root.clientWidth; shown.height = el.clientHeight; shown.keyH = $("key").offsetHeight; react(s, ["start"]); makeMap($("map"), { force: drawnBy }).then((m) => { if (gone) return m.stop(); map = m; root.dataset.map = m.kind; placeMap(); }); });
  return { unmount() { gone = true; stop(); watch.disconnect(); stops.forEach((f) => f()); clearTimeout(nudge); clearTimeout(rest); map?.stop(); root.remove(); dropCss(); }, fit, spent, g, mark, land: () => map };
}
