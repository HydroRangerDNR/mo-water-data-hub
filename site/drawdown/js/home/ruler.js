// Figure 8.2: the rock column under one place, from the land surface to the floor of the block, with the gold handle that sets
// the depth of the cut. The handle is a real slider: drag it, click the column, or use the arrow keys, Page Up and Page Down.
//
//   const ruler = makeRuler(el, codes, { onDepth, onRest });
//   ruler.draw({ depth, column, active })    column = { list: [{ index, top, bottom }], name } or null
//   ruler.say(words)                          what a screen reader hears for the present depth
import { FLOOR_FT } from "./solid.js";
import { rockStyles, svgPattern } from "./tiles.js";
import { whole, safe } from "../lib/format.js";
import { FONT } from "./names.js";

const H = 430, TOP = 26, BOTTOM = H - 14, X0 = 84, CW = 40;            // the drawing's own pixels; text sizes are true sizes
const SHORT = { OZU: "Upper Ozark", OZM: "Middle Ozark", OZL: "Lower Ozark" };
/** Layer tops are known to tens of feet at best, so they are shown that way. */
const ten = (v) => whole(Math.round(v / 10) * 10);
const pen = document.createElement("canvas").getContext("2d");
/** Splits a name over two lines when it is wider than the room beside the column. */
function wrap(text, room) { pen.font = `600 13px ${FONT}`; if (pen.measureText(text).width <= room || !text.includes(" ")) return [text]; const w = text.split(" "), k = Math.ceil(w.length / 2); return [w.slice(0, k).join(" "), w.slice(k).join(" ")]; }

export function makeRuler(el, codes, { onDepth, onRest = () => {} }) {
  const styles = rockStyles(codes), names = styles.map((s) => SHORT[s.code] ?? s.short);
  el.innerHTML = `<svg class="col" height="${H}" role="img" aria-label="Rock column from the land surface to ${whole(FLOOR_FT)} feet"><defs>${styles.map((s) => svgPattern(s, "hk-col-" + s.code, { alpha: 0.6 })).join("")}</defs><g class="beds"></g><g class="axis"></g></svg>`
    + `<span class="cutword" aria-hidden="true">Cut depth</span><button type="button" class="pull" role="slider" aria-orientation="vertical" aria-label="Depth of the cut, in feet" aria-valuemin="0" aria-valuemax="${FLOOR_FT}">`
    + `<svg width="12" height="16" viewBox="0 0 12 16" aria-hidden="true"><path d="M2 6L6 2 10 6M2 10L6 14 10 10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg><b class="tab"></b></button>`;
  const svg = el.querySelector("svg.col"), beds = svg.querySelector(".beds"), axis = svg.querySelector(".axis"), pull = el.querySelector(".pull"), label = pull.querySelector("b"), word = el.querySelector(".cutword");
  const k = (BOTTOM - TOP) / FLOOR_FT, yOf = (ft) => TOP + ft * k;
  let now = 0, last = "";

  /** The column's beds, the names beside them, and the depth scale. Redrawn only when the place or the depth changes. */
  function draw({ depth, column }) {
    now = depth; const state = [Math.round(depth), el.clientWidth, column?.name, column?.list.map((b) => b.index + ":" + b.top).join()].join("|");
    if (state !== last) {
      last = state; const W = Math.max(200, el.clientWidth), room = W - X0 - CW - 16, b = [], a = [];
      svg.setAttribute("width", W); svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
      const list = column?.list ?? [], want = [];
      for (const [i, bed] of list.entries()) {
        const y0 = yOf(bed.top), y1 = yOf(Math.min(bed.bottom, FLOOR_FT)), code = styles[bed.index].code;
        b.push(`<rect x="${X0}" y="${y0.toFixed(1)}" width="${CW}" height="${(y1 - y0).toFixed(1)}" fill="url(#hk-col-${code})"/>`);
        if (i) b.push(`<path class="contact" d="M${X0} ${y0.toFixed(1)}h${CW}"/>`);
        if (code === "SOIL" && !i) b.push(`<text class="cd" x="${X0 + CW + 8}" y="${(Math.max(y1, TOP + 10) - 2).toFixed(1)}">Soil, 0 to ${ten(bed.bottom)} ft</text>`);
        else want.push({ at: y0 + 15, mid: (y0 + y1) / 2, text: wrap(names[bed.index], room), from: bed.top });
      }
      // Names stand beside the column, pushed down where two would touch; a short leader then points to the bed.
      let below = TOP + (list[0] && styles[list[0].index].code === "SOIL" ? 26 : 0);
      for (const n of want) { n.y = Math.max(n.at, below); below = n.y + n.text.length * 15 + 21; }
      for (const n of want) {
        const lx = X0 + CW + 14; if (n.y - n.at > 1) b.push(`<path class="leader" d="M${X0 + CW} ${Math.min(n.mid, n.y - 4).toFixed(1)}L${lx - 4} ${(n.y - 4).toFixed(1)}"/>`);
        b.push(`<text class="cl" x="${lx}" y="${n.y.toFixed(1)}">${n.text.map((t, j) => `<tspan x="${lx}" dy="${j ? 15 : 0}">${safe(t)}</tspan>`).join("")}</text><text class="cd" x="${lx}" y="${(n.y + n.text.length * 15).toFixed(1)}">from ${ten(n.from)} ft</text>`);
      }
      b.push(`<rect class="frame" x="${X0}" y="${TOP}" width="${CW}" height="${BOTTOM - TOP}"/>`);
      beds.innerHTML = b.join("");
      // The depth scale. Numbers that the handle or its word would cover are left out.
      const yc = yOf(depth), wordAbove = yc - TOP > 40, hidden = (y) => (wordAbove ? y > yc - 38 && y < yc + 18 : y > yc - 18 && y < yc + 38);
      if (!wordAbove || yc > 48) a.push(`<text class="ax" x="${X0 - 10}" y="12" text-anchor="end">Feet down</text>`);
      for (let ft = 0; ft <= FLOOR_FT; ft += 100) {
        const y = yOf(ft), major = ft % 500 === 0; a.push(`<path class="tk" d="M${X0} ${y.toFixed(1)}h-${major ? 6 : 3}"/>`);
        if (major && !hidden(y)) a.push(`<text class="ax" x="${X0 - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end">${whole(ft)}</text>`);
      }
      a.push(`<path class="cut" d="M${X0 - 6} ${yc.toFixed(1)}H${X0 + CW + 4}"/>`);
      axis.innerHTML = a.join("");
      // The handle grows with its number and keeps its right edge on the scale; its word stands centered above or below it.
      label.textContent = whole(depth) + " ft"; const wide = Math.max(68, pull.offsetWidth), left = Math.max(0, X0 - 8 - wide);
      pull.style.transform = `translate(${left}px, ${Math.round(yc - 12)}px)`; word.style.width = wide + "px";
      word.style.transform = `translate(${left}px, ${Math.round(wordAbove ? yc - 30 : yc + 15)}px)`;
      pull.setAttribute("aria-valuenow", Math.round(depth));
    }
  }

  let grip = null; const snap = (v) => Math.max(0, Math.min(FLOOR_FT, Math.round(v / 10) * 10));
  pull.addEventListener("pointerdown", (e) => { grip = { y: e.clientY, from: now }; pull.setPointerCapture(e.pointerId); el.classList.add("pulling"); });
  pull.addEventListener("pointermove", (e) => { if (grip) onDepth(snap(grip.from + (e.clientY - grip.y) / k)); });
  const drop = () => { grip = null; el.classList.remove("pulling"); onRest(); }; pull.addEventListener("pointerup", drop); pull.addEventListener("pointercancel", drop);
  // A click on the column or its scale moves the cut there.
  svg.addEventListener("pointerdown", (e) => { const r = svg.getBoundingClientRect(); if (e.clientX - r.left > X0 + CW + 6) return; onDepth(snap((e.clientY - r.top - TOP) / k)); onRest(); });
  pull.addEventListener("keydown", (e) => { const by = { ArrowDown: 10, ArrowRight: 10, ArrowUp: -10, ArrowLeft: -10, PageDown: 100, PageUp: -100 }[e.key]; if (by) { e.preventDefault(); onDepth(snap(Math.round(now / 10) * 10 + by)); } else if (e.key === "Home" || e.key === "End") { e.preventDefault(); onDepth(e.key === "Home" ? 0 : FLOOR_FT); } });
  pull.addEventListener("keyup", (e) => { if (/Arrow|Page|Home|End/.test(e.key)) onRest(); });
  /** What a screen reader says at this depth. */
  const say = (words) => pull.setAttribute("aria-valuetext", words);
  return { draw, say, get held() { return !!grip; } };
}
