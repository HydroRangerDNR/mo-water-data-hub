// The depth of the cut, set by hand. Two parts of the statewide screen are made here:
//   makeHandle   the gold handle: a slider with a large up-down arrow and the depth in feet. There are two on the screen, one on
//                the map (at the block's southwest corner) and one on the rock column. js/home/home.js gives both the same depth,
//                so moving either moves both, and the slice, in the same redraw.
//   makeRuler    Figure 2: the rock column under one place, from the land surface to the floor of the block, with its handle.
//
//   const handle = makeHandle({ name, feetPerPixel, onDepth, onRest });
//   handle.el                                 the button, for the caller to put on the page
//   handle.show(depth, x, y)                  writes the depth and stands the middle of the handle's right edge at x, y
//   handle.say(words)                         what a screen reader hears for the present depth
//   keyed(depth, key)                         the depth a key leads to; the map's own keys use it too
//   const ruler = makeRuler(el, codes, { onDepth, onRest });
//   ruler.fit(height)                         how tall the column is drawn, in pixels; true when that changed
//   ruler.draw({ depth, column, wide })       column = { list: [{ index, top, bottom }], name } or null; wide = the width it has
import { FLOOR_FT } from "./solid.js";
import { rockStyles, svgPattern } from "./tiles.js";
import { whole, safe } from "../lib/format.js";
import { FONT } from "./names.js";

/** The handle's size in pixels, the same as .pull in css/home.css. It never changes with its number, so nothing beside it moves. */
export const HANDLE = { wide: 104, tall: 48, smallWide: 62 };
const ARROW = '<svg class="grab" width="20" height="36" viewBox="0 0 20 36" aria-hidden="true"><path d="M10 .8L19.4 13H13V23H19.4L10 35.2L.6 23H7V13H.6Z"/></svg>';
/** Feet each key moves the cut. The arrow keys move the handle the way they point; down is deeper. */
const KEYS = { ArrowDown: 10, ArrowRight: 10, ArrowUp: -10, ArrowLeft: -10, PageDown: 100, PageUp: -100 };
const inside = (feet) => Math.max(0, Math.min(FLOOR_FT, feet));
/** The depth a key leads to from this one, or null for a key that does not move the cut. Home is the land surface, End the block's floor. */
export const keyed = (depth, key) => (KEYS[key] ? inside(Math.round(depth / 10) * 10 + KEYS[key]) : { Home: 0, End: FLOOR_FT }[key] ?? null);

/** name = what the slider is called; feetPerPixel() = how many feet one pixel of the handle's travel is worth now. */
export function makeHandle({ name, feetPerPixel, onDepth, onRest = () => {} }) {
  const el = document.createElement("button");
  el.type = "button"; el.className = "pull";
  for (const [k, v] of Object.entries({ role: "slider", "aria-orientation": "vertical", "aria-label": name, "aria-valuemin": 0, "aria-valuemax": FLOOR_FT, "aria-valuenow": 0 })) el.setAttribute(k, v);
  el.innerHTML = `${ARROW}<span class="reads"><small>Cut depth</small><b class="tab"></b></span>`;
  const number = el.querySelector("b");
  let now = 0, grip = null;

  /** Drags land on round depths: on the smallest of these steps that one pixel of travel can reach. */
  const step = () => [10, 20, 50].find((feet) => feet >= feetPerPixel()) ?? 100;
  /** `now` changes at once, not at the next redraw, so keys pressed faster than the screen redraws all count. */
  const move = (feet) => { if (feet === now) return; now = feet; onDepth(feet); };
  // A drag is measured on the screen (clientY), not on the page. On a phone the words above the drawing grow and shrink with the
  // depth and the browser scrolls the page to make up for it; measured on the page, that would count as travel and the cut would jump.
  el.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    grip = { y: e.clientY, from: now }; el.setPointerCapture(e.pointerId); el.classList.add("held");
  });
  el.addEventListener("pointermove", (e) => {
    if (!grip) return;
    const by = e.clientY - grip.y, round = step();
    move(by ? inside(Math.round((grip.from + by * feetPerPixel()) / round) * round) : grip.from);
  });
  const letGo = () => {
    if (!grip) return;
    grip = null; el.classList.remove("held"); onRest();
    if (document.activeElement !== el) el.focus({ preventScroll: true });          // Safari does not focus a pressed button; the arrow keys should work next
  };
  for (const end of ["pointerup", "pointercancel", "lostpointercapture"]) el.addEventListener(end, letGo);
  el.addEventListener("keydown", (e) => {
    const to = keyed(now, e.key); if (to === null) return;
    e.preventDefault(); move(to);
  });
  el.addEventListener("keyup", (e) => { if (keyed(now, e.key) !== null) onRest(); });

  return {
    el,
    show(depth, x, y) {
      now = Math.round(depth); number.textContent = whole(depth) + " ft"; el.setAttribute("aria-valuenow", now);
      el.style.transform = `translate(calc(${x.toFixed(1)}px - 100%), calc(${y.toFixed(1)}px - 50%))`;
    },
    say(words) { el.setAttribute("aria-valuetext", words); },
    get held() { return grip !== null; }
  };
}

// ---- Figure 2 ------------------------------------------------------------------------------------------------------------
/** The drawing's own pixels; text sizes are true sizes. The handle needs half its height above the top and below the floor. */
const TOP = 28, UNDER = HANDLE.tall / 2 + 2, X0 = HANDLE.wide + 7, CW = 34, LINE = 14;
const SHORT = { OZU: "Upper Ozark", OZM: "Middle Ozark", OZL: "Lower Ozark" };
/** Layer tops are known to tens of feet at best, so they are shown that way. */
const ten = (v) => whole(Math.round(v / 10) * 10);
const f = (v) => v.toFixed(1);
const pen = document.createElement("canvas").getContext("2d");
/** Splits a name over two lines when it is wider than the room beside the column. */
function wrap(text, room) { pen.font = `600 13px ${FONT}`; if (pen.measureText(text).width <= room || !text.includes(" ")) return [text]; const w = text.split(" "), k = Math.ceil(w.length / 2); return [w.slice(0, k).join(" "), w.slice(k).join(" ")]; }

/**
 * Gives each name beside the column its height (y, the first line's baseline): level with the top of its bed where there is room,
 * else pushed down by the name above it, or up from the floor. A full column sets its names closer; where even that is not
 * enough, the thinnest beds give up their last line ("from 60 ft"), and the depth scale still shows where they start.
 */
function stackNames(names, top, bottom) {
  const lines = (n) => n.text.length + (n.bare ? 0 : 1), all = () => names.reduce((sum, n) => sum + lines(n) * LINE, 0), room = bottom - top;
  for (const n of [...names].sort((a, b) => a.thick - b.thick)) { if (all() + 2 * names.length <= room) break; n.bare = true; }
  const gap = Math.min(6, (room - all()) / names.length), tall = (n) => lines(n) * LINE + gap;
  let y = top; for (const n of names) { n.y = Math.max(n.at, y + LINE); y = n.y - LINE + tall(n); }
  y = bottom; for (const n of [...names].reverse()) { n.y = Math.min(n.y, y - tall(n) + LINE); y = n.y - LINE; }
}

export function makeRuler(el, codes, { onDepth, onRest = () => {} }) {
  const styles = rockStyles(codes), names = styles.map((s) => SHORT[s.code] ?? s.short);
  el.innerHTML = `<svg class="col" role="img" aria-label="Rock column from the land surface to ${whole(FLOOR_FT)} feet"><defs>${styles.map((s) => svgPattern(s, "hk-col-" + s.code, { alpha: 0.6 })).join("")}</defs><g class="beds"></g><g class="axis"></g></svg>`;
  const svg = el.querySelector("svg.col"), beds = svg.querySelector(".beds"), axis = svg.querySelector(".axis");
  let H = 430, last = "";
  const floor = () => H - UNDER, k = () => (floor() - TOP) / FLOOR_FT, yOf = (ft) => TOP + ft * k();
  const handle = makeHandle({ name: "Cut depth on the rock column, in feet", feetPerPixel: () => 1 / k(), onDepth, onRest });
  el.append(handle.el);

  /** The beds of one place, and their names beside the column with a short leader where a name could not stand level with its bed. */
  function drawBeds(list, room) {
    const out = [], want = [], isSoil = (i) => i === 0 && styles[list[0].index].code === "SOIL", lx = X0 + CW + 12;
    for (const [i, bed] of list.entries()) {
      const y0 = yOf(bed.top), y1 = yOf(Math.min(bed.bottom, FLOOR_FT));
      out.push(`<rect x="${X0}" y="${f(y0)}" width="${CW}" height="${f(y1 - y0)}" fill="url(#hk-col-${styles[bed.index].code})"/>`);
      if (i) out.push(`<path class="contact" d="M${X0} ${f(y0)}h${CW}"/>`);
      if (isSoil(i)) out.push(`<text class="cd" x="${lx - 4}" y="${TOP + 9}">Soil, 0 to ${ten(bed.bottom)} ft</text>`);
      else want.push({ at: y0 + LINE, mid: (y0 + y1) / 2, thick: y1 - y0, text: wrap(names[bed.index], room), from: bed.top });
    }
    stackNames(want, TOP + (list.length && isSoil(0) ? 11 : -LINE), floor() + 4);
    for (const n of want) {
      if (Math.abs(n.y - n.at) > 1) out.push(`<path class="leader" d="M${X0 + CW} ${f(n.y > n.at ? Math.min(n.mid, n.y - 4) : Math.max(n.mid, n.y - 4))}L${lx - 4} ${f(n.y - 4)}"/>`);
      out.push(`<text class="cl" x="${lx}" y="${f(n.y)}">${n.text.map((t, j) => `<tspan x="${lx}" dy="${j ? LINE : 0}">${safe(t)}</tspan>`).join("")}</text>`);
      if (!n.bare) out.push(`<text class="cd" x="${lx}" y="${f(n.y + n.text.length * LINE)}">from ${ten(n.from)} ft</text>`);
    }
    out.push(`<rect class="frame" x="${X0}" y="${TOP}" width="${CW}" height="${f(floor() - TOP)}"/>`);
    beds.innerHTML = out.join("");
  }

  /** The depth scale, and the line from the handle across the column. Numbers the handle would cover are left out. */
  function drawScale(depth) {
    const at = yOf(depth), covered = (y) => Math.abs(y - at) < HANDLE.tall / 2 + 8, out = [];
    if (at - HANDLE.tall / 2 > 18) out.push(`<text class="ax" x="${X0 - 10}" y="12" text-anchor="end">Feet down</text>`);
    for (let ft = 0; ft <= FLOOR_FT; ft += 100) {
      const y = yOf(ft), major = ft % 500 === 0;
      out.push(`<path class="tk" d="M${X0} ${f(y)}h-${major ? 6 : 3}"/>`);
      if (major && !covered(y)) out.push(`<text class="ax" x="${X0 - 10}" y="${f(y + 4)}" text-anchor="end">${whole(ft)}</text>`);
    }
    out.push(`<path class="lead" d="M${X0 - 8} ${f(at)}H${X0}"/><path class="cut" d="M${X0} ${f(at)}H${X0 + CW + 4}"/>`);
    axis.innerHTML = out.join("");
  }

  /** Redraws the column when the place, the depth or the room for it changed. */
  function draw({ depth, column, wide: across }) {
    const wide = Math.max(200, across), place = [wide, H, column?.name, column?.list.map((b) => b.index + ":" + b.top).join()].join("|"), state = place + "|" + Math.round(depth);
    if (state === last) return;
    if (!last.startsWith(place + "|")) {
      svg.setAttribute("width", wide); svg.setAttribute("height", H); svg.setAttribute("viewBox", `0 0 ${wide} ${H}`);
      drawBeds(column?.list ?? [], wide - X0 - CW - 12);
    }
    last = state; drawScale(depth); handle.show(depth, X0 - 7, yOf(depth));
  }

  // A click or a tap on the column or its scale moves the cut there. It waits for the click, not the first touch, so a finger that
  // starts here to scroll the page scrolls it and leaves the cut alone.
  svg.addEventListener("click", (e) => {
    const r = svg.getBoundingClientRect(); if (e.clientX - r.left > X0 + CW + 6) return;
    onDepth(inside(Math.round((e.clientY - r.top - TOP) / k() / 10) * 10)); onRest();
  });
  return { draw, fit(height) { const was = H; H = Math.round(height); return H !== was; }, say: handle.say, get held() { return handle.held; } };
}
