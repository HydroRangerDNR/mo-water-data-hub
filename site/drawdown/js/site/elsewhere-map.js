// The honeycomb of spots on the real map. Each cell has the color of the aquifer the well would pump; the disc in it says how far the hardest-hit neighbor drops.
import { makeMap } from "./sheet-map.js";
import { ROCKS, rockSwatch } from "../lib/rocks.js";
import { feetShort } from "../lib/format.js";
import { feetFrom } from "../../engine/site.js";
import { RINGS, stepOf, passing } from "../../engine/elsewhere.js";
import { place, past, canMake } from "./elsewhere-words.js";

const ROOT3 = Math.sqrt(3), DEPTHS = [1, 5, 20, 50];                       // feet where the gold gets stronger
const STAR = Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 3.6 : 8.4, a = i * Math.PI / 5; return `${(r * Math.sin(a)).toFixed(1)},${(-r * Math.cos(a)).toFixed(1)}`; }).join(" ");
const starIcon = (px) => `<svg class="els-star" width="${px}" height="${px}" viewBox="-10 -10 20 20" aria-hidden="true"><polygon points="${STAR}"/></svg>`;
/** Which of the five golds a drop gets. */
const gold = (ft) => DEPTHS.filter((d) => ft >= d).length;

/** Draws the map in `box`. onPick(id) is called when a spot is clicked or reached with the keyboard. */
export function makeSpots(box, { onPick }) {
  box.innerHTML = `<div class="els-ground"></div><svg class="els-cells" aria-hidden="true"></svg><div class="els-discs" role="group" aria-label="Spots around your well. Use the arrow keys to move between them."></div><p class="els-credit">© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>, USGS, Mapzen, U.S. Census Bureau</p>`;
  const ground = box.children[0], cells = box.children[1], discs = box.children[2]; let map = null, gone = false, view = null, center = null, reach = 5, spots = [], limit = 10, picked = null, lowest = null; const rows = new Map();
  makeMap(ground).then((m) => {
    if (gone) return m.stop(); map = m; if (view) map.place(view);
    m.map?.once("load", () => m.map.setPaintProperty("state-line", "line-width", 1.8));
  });

  /** Sizes the honeycomb to the page: nine cells across. */
  function fit() {
    const w = box.clientWidth; if (!w || !center) return;
    const cell = Math.min(68, (w - 6) / (2 * RINGS + 1.05)), h = Math.round(cell * (RINGS * ROOT3 + 2 / ROOT3) + (w < 500 ? 40 : 44)); box.style.height = h + "px"; box.style.setProperty("--disc", Math.round(cell * (w < 500 ? 0.8 : 0.62)) + "px"); box.classList.toggle("small", w < 500);
    view = { w, h, S: cell / stepOf(reach), lat: center.lat, lon: center.lon, bearing: 90, cell }; map?.place(view); paint();
  }
  /** Where a place falls on the map, in pixels. */
  const spot = (at) => { const { x, y } = feetFrom(center, at); return [view.w / 2 + x / 5280 * view.S, view.h / 2 - y / 5280 * view.S]; };
  /** The middle of a cell. The disc can stand a little off it, where the spot was shifted for a well on record. */
  const middle = (s) => [view.w / 2 + view.cell * (s.q + s.r / 2), view.h / 2 + view.cell * s.r * ROOT3 / 2];

  function paint() {
    if (!view) return; const R = view.cell / ROOT3 - 0.8, hex = ([x, y]) => Array.from({ length: 6 }, (_, i) => { const a = i * Math.PI / 3; return `${(x + R * Math.sin(a)).toFixed(1)},${(y - R * Math.cos(a)).toFixed(1)}`; }).join(" ");
    cells.setAttribute("viewBox", `0 0 ${view.w} ${view.h}`);
    const shape = (s) => { const r = rows.get(s.id); return `<polygon points="${hex(middle(s))}" class="${!r ? "wait" : r.unit ? "" : "off"}"${r?.unit ? ` style="fill:${ROCKS[r.unit].fill}"` : ""}/>`; };
    const at = picked !== null && picked !== 0 && rows.get(picked) ? spot(rows.get(picked)) : null, from = [view.w / 2, view.h / 2];
    cells.innerHTML = spots.map(shape).join("") + (at ? `<line x1="${from[0]}" y1="${from[1]}" x2="${at[0]}" y2="${at[1]}"/>` : "");
    for (const b of discs.children) dress(b);
  }
  /** Puts the numbers of one spot on its button. */
  function dress(b) {
    const id = +b.dataset.id, r = rows.get(id), s = spots.find((q) => q.id === id), [x, y] = r ? spot(r) : middle(s), n = r ? passing(r, limit) : 0; b.style.left = x + "px"; b.style.top = y + "px"; b.disabled = !r; b.dataset.x = x; b.dataset.y = y;
    b.className = ["els-disc", !r ? "wait" : r.drop ? `g${gold(r.drop.p50)}` : "bare", r?.verdict ? "can-" + r.verdict : "", id === picked ? "picked" : "", id === lowest ? "lowest" : "", id === 0 ? "own" : ""].join(" "); b.tabIndex = id === (picked ?? 0) ? 0 : -1; b.setAttribute("aria-pressed", id === picked);
    const text = !r ? "" : r.drop ? feetShort(r.drop.p50) : r.state === "no_neighbor" ? "none" : "×"; b.classList.toggle("long", text.length > 3);
    b.innerHTML = `<span>${text}</span>${n ? `<i>${n > 99 ? "99+" : n}</i>` : ""}${id === 0 ? starIcon(20) : ""}`;
    const said = !r ? "Not tried yet" : `${place(r)}${id === lowest ? ", lowest drop" : ""}: ${r.drop ? `${feetShort(r.drop.p50)} feet lower, ${past(r, limit)}. ${canMake(r)}` : r.state === "no_neighbor" ? "no neighbor on record in that aquifer" : r.why}`;
    b.setAttribute("aria-label", said); b.title = said;                    // the title is what hovering shows
  }
  const name = (e) => e.target.closest(".els-disc");
  discs.addEventListener("click", (e) => { const b = name(e); if (b) onPick(+b.dataset.id); });
  discs.addEventListener("focusin", (e) => { const b = name(e); if (b && +b.dataset.id !== picked) onPick(+b.dataset.id); });
  // Arrow keys go to the nearest spot in that direction.
  discs.addEventListener("keydown", (e) => {
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], b = name(e); if (!way || !b || e.altKey || e.ctrlKey || e.metaKey) return; e.preventDefault(); let best = null, least = Infinity;
    for (const o of discs.children) { if (o === b || o.disabled) continue; const dx = o.dataset.x - b.dataset.x, dy = o.dataset.y - b.dataset.y, along = dx * way[0] + dy * way[1], off = Math.abs(dx * way[1]) + Math.abs(dy * way[0]), far = along + 1.5 * off; if (along > view.cell * 0.3 && off < along * 1.8 && far < least) { least = far; best = o; } }
    best?.focus({ preventScroll: true });
  });
  const watch = new ResizeObserver(() => { if (box.clientWidth && box.clientWidth !== view?.w) fit(); }); watch.observe(box);

  return {
    /** Empties the honeycomb for a new question. */
    start(point, reach_mi, list, limit_ft) { center = point; reach = reach_mi; limit = limit_ft; spots = [{ id: 0, q: 0, r: 0 }, ...list]; rows.clear(); picked = lowest = null; discs.innerHTML = spots.map((s) => `<button type="button" data-id="${s.id}"></button>`).join(""); view = null; fit(); },
    fill(row) { rows.set(row.id, row); paint(); },
    mark({ limit_ft = limit, pick = picked, low = lowest }) { limit = limit_ft; picked = pick; lowest = low; paint(); },
    focus(id) { discs.querySelector(`[data-id="${id}"]`)?.focus({ preventScroll: true }); },
    stop() { gone = true; watch.disconnect(); map?.stop(); }
  };
}

/** The key under the map. Only marks that are on the map are listed. */
export function keyOf(rows, limit_ft) {
  const has = (test) => rows.some(test), units = [...new Map(rows.filter((r) => r.unit).map((r) => [r.unit, r.unit])).values()], item = (mark, text) => `<li>${mark}<span>${text}</span></li>`, disc = (kind, text = "") => `<b class="els-disc ${kind}"><span>${text}</span></b>`;
  const list = document.createElement("ul"); list.className = "els-key";
  const drops = has((r) => r.drop), made = has((r) => r.drop && r.verdict !== "no"), all_no = !has((r) => r.verdict && r.verdict !== "no");
  list.innerHTML = (drops ? item(`<span class="els-golds">${disc("g0 can-yes")}${disc("g1 can-yes")}${disc("g2 can-yes")}${disc("g3 can-yes")}${disc("g4 can-yes")}</span>`, "Feet lower at the hardest-hit neighbor: under 1, 1 to 5, 5 to 20, 20 to 50, over 50") : "")
    + (has((r) => passing(r, limit_ft)) ? item('<b class="els-count">3</b>', `Neighbors that drop more than ${+limit_ft.toFixed(1)} ft`) : "")
    + (all_no ? "" : item(disc("g1 can-yes"), "One well can make the amount")) + (has((r) => r.verdict === "stretch") ? item(disc("g1 can-stretch"), "One well may make it") : "") + (has((r) => r.verdict === "no") ? item(disc("g1 can-no"), drops ? "One well cannot; the drop is from a group of wells" : "One well cannot make the amount") : "")
    + (has((r) => r.state === "no_neighbor") ? item(disc("bare can-yes long", "none"), "No neighbor on record in that aquifer") : "") + (has((r) => ["outside", "no_answer", "crowded"].includes(r.state)) ? item(disc("bare", "×"), "Outside Missouri, or no answer") : "")
    + item(starIcon(18), "Your spot") + (made ? item('<b class="els-disc g1 can-yes lowest"></b>', "Lowest drop where one well can or may make it") : drops ? item('<b class="els-disc g1 can-yes lowest"></b>', "Lowest drop") : "");
  for (const code of units) { const li = document.createElement("li"), words = document.createElement("span"); li.append(rockSwatch(code, 26, 18), words); words.textContent = ROCKS[code].short; list.append(li); }
  return list;
}
