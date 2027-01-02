// Small drawing helpers shared by every figure on the "How this was made" screen.
// A figure is drawn at its real width in pixels, so words keep the same size on a phone and a desk screen.
import { safe } from "../lib/format.js";
import { ROCKS, rockPattern } from "../lib/rocks.js";

// D1's press inks (css/tokens.css): ink, second ink, river blue, the likely range printed light, gold, the soft rule, the
// plate's paper. AREA is river blue at middle strength, for the tighter of two ranges drawn over the light one.
// PAPER is the page, used behind words laid over a drawing.
export const INK = "#1D1A15", INK2 = "#4F483D", WATER = "#1F5F8B", PALE = "#B9D3E3", AREA = "#78A4C2", GOLD = "#C98A12", RULE = "#B5AB98", WHITE = "#FAF7F0", PAPER = "#F2EDE2";

/** Straight scale from numbers to pixels. */
export const linear = (a, b, x, y) => (v) => x + (v - a) / (b - a) * (y - x);
/** Scale where each step is ten times the last. */
export const tens = (a, b, x, y) => { const f = linear(Math.log10(a), Math.log10(b), x, y); return (v) => f(Math.log10(v)); };

/** Words on a drawing. */
export function word(x, y, text, { at = "start", bold = 400, fill = INK, size = 13, turn = 0, halo = false, id = "" } = {}) {
  return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${at}" font-size="${size}" font-weight="${bold}" fill="${fill}"${id ? ` id="${id}"` : ""}${turn ? ` transform="rotate(${turn} ${x.toFixed(1)} ${y.toFixed(1)})"` : ""}${halo ? ` paint-order="stroke" stroke="${PAPER}" stroke-width="4" stroke-linejoin="round"` : ""}>${safe(text)}</text>`;
}
export const rule = (x1, y1, x2, y2, { color = INK, width = 1.5, dash = "" } = {}) => `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${color}" stroke-width="${width}"${dash ? ` stroke-dasharray="${dash}"` : ""}/>`;
export const box = (x, y, w, h, fill, more = "") => `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(0, w).toFixed(1)}" height="${Math.max(0, h).toFixed(1)}" fill="${fill}" ${more}/>`;
export const dot = (x, y, r, fill, more = "") => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="${fill}" ${more}/>`;
/** A line through points [[x, y], ...]. */
export const path = (points, more = "", closed = false) => `<path d="M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}${closed ? "Z" : ""}" ${more}/>`;
/** An arrow. */
export function arrow(x1, y1, x2, y2, color = INK, width = 2) {
  const a = Math.atan2(y2 - y1, x2 - x1), k = 4 + width * 1.6, p = (t) => `${(x2 - k * Math.cos(a + t)).toFixed(1)} ${(y2 - k * Math.sin(a + t)).toFixed(1)}`;
  return `<path d="M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}M${p(0.5)}L${x2.toFixed(1)} ${y2.toFixed(1)}L${p(-0.5)}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
}

let nth = 0;
/** The whole picture. codes = rock patterns it uses; label = what it shows, for people who cannot see it. */
export function picture(w, h, inside, label, codes = []) {
  const mine = `n${++nth}-`, text = inside.replaceAll("url(#rock-", `url(#${mine}`);
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${safe(label)}"><defs>${codes.map((c) => rockPattern(c, 11, mine)).join("")}</defs>${text}</svg>`;
}
export const rock = (code) => `url(#rock-${code})`;

/** A labeled slider under a figure. Calls change(value) as it moves. */
export function slider(holder, { label, min, max, step, value, show, change, log = false }) {
  const to = (v) => (log ? 1000 * Math.log(v / min) / Math.log(max / min) : v), from = (t) => (log ? Math.round(min * (max / min) ** (t / 1000) / step) * step : +t), row = document.createElement("label");
  row.className = "nt-slider"; row.innerHTML = `<span>${safe(label)}</span><input type="range" min="${log ? 0 : min}" max="${log ? 1000 : max}" step="${log ? 1 : step}"><output aria-live="off"></output>`;          // the slider says the same words itself
  const [, input, out] = row.children;
  const paint = (v) => { out.textContent = show(v); input.setAttribute("aria-valuetext", show(v)); input.style.setProperty("--fill", (100 * (to(v) - +input.min) / (+input.max - +input.min)) + "%"); };
  input.value = to(value); paint(value);
  input.addEventListener("input", () => { const v = from(+input.value); paint(v); change(v); });
  holder.append(row); return (v) => { input.value = to(v); paint(v); };
}

/** A row of choices, one picked. */
export function choices(holder, { label, options, value, change }) {
  const row = document.createElement("div"); row.className = "nt-choices"; row.setAttribute("role", "group"); row.setAttribute("aria-label", label);
  row.innerHTML = options.map(([v, name]) => `<button type="button" data-v="${v}" aria-pressed="${v === value}">${safe(name)}</button>`).join("");
  row.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; for (const other of row.children) other.setAttribute("aria-pressed", other === b); change(b.dataset.v); });
  holder.append(row); return row;
}
