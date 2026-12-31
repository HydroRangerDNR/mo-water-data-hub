// The figure that matters most: what published reports measured beside what the tool gives.
import { word, rule, box, dot, path, picture, linear, tens, INK, INK2, PALE, RULE, WHITE, WATER } from "./draw.js";
import { feet, whole } from "../lib/format.js";

const short = (v) => (v >= 100 ? whole(v) : v >= 10 ? v.toFixed(0) : v.toFixed(v < 0.995 ? 2 : 1));
/** The mark for a measured drop: a diamond when the case played no part in the tool's values, white when it missed. */
function mark(x, y, c) {
  const look = c.inside ? `fill="${INK}"` : `fill="${WHITE}" stroke="${INK}" stroke-width="3"`, r = c.tied ? 6 : 8;
  return c.tied ? dot(x, y, c.inside ? r : r + 1, c.inside ? INK : WHITE, c.inside ? "" : `stroke="${INK}" stroke-width="3"`) : path([[x, y - r], [x + r, y], [x, y + r], [x - r, y]], look, true);
}

/** Seventeen published cases, measured drop against the tool's low-to-high bar. */
export function measured(at, data) {
  const inside = data.cases.filter((c) => c.inside).length, free = data.cases.filter((c) => !c.tied), tied = data.cases.filter((c) => c.tied);
  at.title(`The measured drop fell inside the tool's range in ${inside} of ${data.cases.length} published cases`);
  at.note("Feet of drop, on a scale where each step is ten times the last. The bar runs from the tool's low to its high, and the blue line is its best estimate. The mark is what the report says was measured. A white mark missed the bar. Diamonds are the cases that played no part in any of the tool's values, so they are the fairest test. Bars that reach the left edge go to zero.");
  at.draw((w) => {
    const wide = w > 660, tight = wide && w < 760, L = wide ? (tight ? 262 : 286) : 0, R = wide ? w - (tight ? 206 : 214) : w - 8, x = tens(0.1, 1000, L + (wide ? 8 : 4), R), rh = tight ? 25 : wide ? 30 : 54, clip = (v) => Math.max(0.1, v); let y = 18, s = "", rows = 0;
    const ticks = [0.1, 1, 10, 100, 1000], group = (title, list) => {
      s += word(0, y + 14, title, { bold: 700, size: 15 }); y += 28; const from = y;
      s += ticks.map((v) => word(x(v), y + 6, v === 0.1 ? "0.1 ft" : `${whole(v)}`, { at: v === 1000 ? "end" : v === 0.1 && !wide ? "start" : "middle", size: 12, fill: INK2 })).join(""); y += 14;
      let body = "";
      for (const c of list) {
        const mid = wide ? y + rh / 2 : y + 36, label = `${c.place}, ${c.year}`, numbers = `${c.text} ft measured, ${short(c.best)} given`;
        body += (wide ? word(0, mid + 4, label, { size: 13, bold: c.inside ? 400 : 700 }) + word(w, mid + 4, numbers, { at: "end", size: 13, bold: c.inside ? 400 : 700 }) : word(0, y + 16, label, { size: 13, bold: 600 }) + (w > 480 ? word(w, y + 16, numbers, { at: "end", size: 12 }) : ""));
        body += box(x(clip(c.low)), mid - 8, x(c.high) - x(clip(c.low)), 16, PALE) + rule(x(c.best), mid - 10, x(c.best), mid + 10, { color: WATER, width: 3 }) + mark(x(c.measured), mid, c); y += rh; rows++;
      }
      s += ticks.map((v) => rule(x(v), from + 12, x(v), y, { color: RULE, width: 0.8 })).join("") + body; y += 20;
    };
    group("Played no part in the tool's values", free); group("Tied to the tool's values", tied);
    at.marks([["diamond", "Measured, no part in the values"], ["solid", "Measured, tied to the values"], ["hollow", "Measured, outside the range"], ["water", "Best estimate"], ["band", "Low to high"]]);
    return picture(w, y, s, data.cases.map((c) => `${c.place}, ${c.year}: ${c.text} feet measured, ${short(c.best)} given, range ${feet(c.low)} to ${feet(c.high)}, ${c.inside ? "inside" : "outside"}`).join(". "));
  });
}
