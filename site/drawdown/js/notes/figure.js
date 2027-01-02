// Puts one figure on a note page: its title, the drawing, its controls, a key and how to read it, with its number
// ("Figure 1.") at the start of the caption, as on every figure of Drawdown.
import { INK, WHITE, WATER, PALE, AREA } from "./draw.js";
import { safe } from "../lib/format.js";
import { rockSwatch } from "../lib/rocks.js";
import * as tests from "./fig-tests.js";
import * as water from "./fig-water.js";
import * as ground from "./fig-ground.js";
import { measured } from "./fig-real.js";
import { open } from "./kit.js";
import { countyComparison } from "./values.js";

export { open };

const here = (file) => new URL(`../../data/notes/fig/${file}.json`, import.meta.url);
const outline = () => open(new URL("../../data/state_line.json", import.meta.url)).then(rings).catch(() => []);
/** Every ring of points inside a shapes file, whatever its wrapping. */
function rings(o) { if (Array.isArray(o)) return Array.isArray(o[0]) && typeof o[0][0] === "number" ? [o] : o.flatMap(rings); return o && typeof o === "object" ? Object.values(o).filter((v) => v && typeof v === "object").flatMap(rings) : []; }

// Which drawing goes with which note, and the files it needs.
const FIGURES = {
  wells: [ground.wells, "wells", outline], "bedrock-column": [tests.column, "column"], "river-sand": [ground.river, "river"], drift: [tests.drift], bootheel: [ground.bootheel, "bootheel"],
  "bedrock-values": [tests.values, "values"], range: [tests.range, "values", () => open(here("groups"))], storage: [ground.storage],
  formulas: [water.formulas, "grid"], leaky: [water.leaky, "grid"], "river-edge": [water.edge], riverbed: [water.riverbeds], thinning: [water.thinning, "grid"], "stream-share": [water.stream, "grid"],
  "usgs-model-test": [tests.bench, "bench"], measured: [measured, "measured"],
  // The reviewed county values (data/values/county_values.json) beside the statewide grid's ranges in each county.
  workbook: [tests.counties, null, countyComparison]
};
const MARKS = {
  diamond: `<path d="M13 0L20 7 13 14 6 7Z" fill="${INK}"/>`, solid: `<circle cx="13" cy="7" r="5" fill="${INK}"/>`, hollow: `<circle cx="13" cy="7" r="5" fill="${WHITE}" stroke="${INK}" stroke-width="2"/>`, band: `<rect x="1" y="2" width="24" height="10" fill="${PALE}"/>`, area: `<rect x="1" y="2" width="24" height="10" fill="${AREA}"/>`,
  line: `<path d="M1 7H25" stroke="${WATER}" stroke-width="3.6"/>`, water: `<path d="M1 7H25" stroke="${WATER}" stroke-width="2.4"/>`, dash: `<path d="M1 7H25" stroke="${INK}" stroke-width="2.4" stroke-dasharray="7 4"/>`, dots: `<path d="M1 7H25" stroke="${INK}" stroke-width="2" stroke-dasharray="2 4"/>`
};

/** Draws the figure of one note into an element, numbered no on its page. Returns stop(). */
export async function showFigure(el, id, no = 1) {
  const [make, file, extra] = FIGURES[id] ?? []; if (!make) return () => {};
  el.innerHTML = `<figure class="nt-figure"><h2 class="nt-figtitle"></h2><div class="nt-controls"></div><div class="nt-canvas"></div><div class="nt-key"></div><p class="nt-say" aria-live="polite"></p><figcaption></figcaption></figure>`;
  const q = (c) => el.querySelector(c), holder = q(".nt-canvas"), key = q(".nt-key"); let plan = null, last = 0, waiting = 0;
  const at = {
    controls: q(".nt-controls"), title: (t) => { q(".nt-figtitle").textContent = t; }, note: (t) => { q("figcaption").innerHTML = `<b>Figure ${no}.</b> ${safe(t)}`; }, say: (t) => { q(".nt-say").textContent = t || "\u00A0"; },
    draw: (fn) => { plan = fn; at.redraw(true); },
    /** A canvas drawing with words laid over it. */
    paint: (fn, label, height) => at.draw((w) => { const k = Math.min(2, window.devicePixelRatio || 1) >= 1.5 ? 2 : 1.5, c = document.createElement("canvas"); c.width = w * k; c.height = height(w) * k; c.style.width = w + "px"; c.style.height = height(w) + "px"; c.setAttribute("role", "img"); c.setAttribute("aria-label", label);
      const { plates, ticks } = fn(c.getContext("2d"), w, k); holder.replaceChildren(c); holder.insertAdjacentHTML("beforeend", ticks.map(([t, y]) => `<span class="nt-tick" style="top:${y}px">${safe(t)}</span>`).join("") + plates.map(([t, more, x, y, how = ""]) => `<span class="nt-plate ${how}" style="left:${x}px;top:${y}px"><b>${safe(t)}</b>${more ? `<br>${safe(more)}` : ""}</span>`).join("")); return null; }),
    key: (list) => { key.replaceChildren(...list.map(([code, name]) => { const s = document.createElement("span"); s.append(rockSwatch(code, 26, 16), name); return s; })); },
    marks: (list) => { key.innerHTML = list.map(([kind, name]) => `<span><svg width="26" height="14" aria-hidden="true">${MARKS[kind]}</svg>${safe(name)}</span>`).join(""); },
    point: (fn) => { holder.onpointermove = (e) => { const b = holder.getBoundingClientRect(); fn(e.clientX - b.left, e.clientY - b.top); }; },
    redraw: (now, wide) => { const go = () => { waiting = 0; const w = wide || Math.floor(holder.clientWidth); if (!plan || w < 40) return; last = w; const s = plan(w); if (s) holder.innerHTML = s; }; if (now) go(); else waiting ||= requestAnimationFrame(go); }
  };
  try { const [data, more] = await Promise.all([file ? open(here(file)) : null, extra ? extra() : null]); make(at, data, more); }
  catch (e) { console.error(e); holder.innerHTML = `<p>This figure is not available right now. The words below stand on their own.</p>`; }
  const watch = new ResizeObserver(() => { if (Math.abs(holder.clientWidth - last) > 1) at.redraw(); }); watch.observe(holder);
  // On paper the figure is drawn again at the width of the page, so its words stay readable.
  const toPaper = () => at.redraw(true, 690), toScreen = () => at.redraw(true); addEventListener("beforeprint", toPaper); addEventListener("afterprint", toScreen);
  return () => { watch.disconnect(); removeEventListener("beforeprint", toPaper); removeEventListener("afterprint", toScreen); };
}
