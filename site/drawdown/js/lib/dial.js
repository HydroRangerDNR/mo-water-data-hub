// A number inside a sentence that can be typed, dragged or stepped. Its underline is the slider.
//
//   const d = dial(spanElement, { label: "Gallons a day", min: 1000, max: 5e6, log: true, snap: v => 1000, step: 1000,
//                                 value: 1e6, format: v => v.toLocaleString("en-US"), onChange: v => ... });
//   d.set(750000);          shows a new value without calling onChange
//   onShow: v => ...        called before a value is shown: a page that sizes the letters by the value does it here, so they are measured right
//   d.held                  true while the gold dot is dragged; onRest() is called when it is let go
//
// Typed units are converted, and anything not understood is said beside the number (js/lib/units.js).
// Arrow keys move one step, Page Up and Page Down five. Escape puts the old value back.

import { readNumber, kindFromLabel } from "./units.js";
import { withCommas } from "./format.js";

let speaking = null;                          // only one message shows at a time; let go of when it is hidden, as it would keep its whole screen in memory after that closed
let windowSizes = 0;                          // the letters can change size with the window, and then every number is measured again
addEventListener("resize", () => { windowSizes++; });

export function dial(el, { label, min, max, log = false, snap = () => 1, step = 1, value, format = (v) => withCommas(Math.round(v)), onChange = () => {}, onUse = () => {}, onRest = () => {}, onShow = () => {}, id, kind = kindFromLabel(label) }) {
  let now = value;
  el.classList.add("dial");
  el.innerHTML = '<input class="num" type="text" inputmode="decimal" role="spinbutton" autocomplete="off"><input class="track" type="range" min="0" max="1000" tabindex="-1" aria-hidden="true"><span class="says" role="status" hidden></span><span class="twin" aria-hidden="true"></span>';
  const [num, track, says, twin] = el.children; let quiet = 0, measured = "", held = false;
  if (id) num.id = id;
  num.setAttribute("aria-label", label); num.setAttribute("aria-valuemin", min); num.setAttribute("aria-valuemax", max);
  const clamp = (v) => Math.min(max, Math.max(min, v));
  const toTrack = (v) => 1000 * (log ? Math.log(clamp(v) / min) / Math.log(max / min) : (clamp(v) - min) / (max - min));
  const fromTrack = (t) => { const v = log ? min * (max / min) ** (t / 1000) : min + (max - min) * t / 1000, s = snap(v); return clamp(+(Math.round(v / s) * s).toFixed(6)); };
  /** Shows a value: the text, its width, and how far the underline is filled. */
  function set(v) {
    now = v; onShow(v); const text = format(v);
    if (document.activeElement !== num || num.dataset.typing !== "yes") num.value = text;
    num.setAttribute("aria-valuenow", v); num.setAttribute("aria-valuetext", text);
    const t = toTrack(v); if (document.activeElement !== track) track.value = t; track.style.setProperty("--fill", t / 10 + "%");
    twin.textContent = text;          // the same words: out of sight, to measure; in the statewide heading they are what is seen
    // Every digit is as wide as the next (tabular figures), so the width is measured again only when the number gains or loses one.
    const size = `${text.replace(/\d/g, "0")}/${windowSizes}`; if (size === measured) return; measured = size;
    fitWidth();
  }
  function fitWidth() { num.style.width = Math.ceil(twin.getBoundingClientRect().width) + 2 + "px"; }
  new ResizeObserver(fitWidth).observe(twin);   // the letters can also change size alone: a reader's own text spacing
  /** Says what was done with an odd entry, beside the number, for a few seconds. */
  function say(text) { clearTimeout(quiet); if (speaking && speaking !== says) speaking.hidden = true; speaking = text ? says : null; says.hidden = !text; says.textContent = text ?? ""; if (text) { const over = el.getBoundingClientRect().left + says.offsetWidth - innerWidth + 12; says.style.left = over > 0 ? -over + "px" : "0"; quiet = setTimeout(() => { says.hidden = true; if (speaking === says) speaking = null; }, 9000); } }
  const change = (v) => { v = clamp(v); onUse(); if (v === now) return set(v); set(v); onChange(v); };
  track.addEventListener("input", () => { say(); change(fromTrack(+track.value)); });
  // In Safari a slider lets go of the hand when words around it are selected, because the browser starts to drag the words instead.
  track.addEventListener("pointerdown", () => getSelection()?.removeAllRanges());
  // The underline is as wide as the number above it. While it is held its width stays as it was: if it grew or shrank with
  // the number, the same spot under the hand would mean another value, and the number would jump back and forth.
  track.addEventListener("pointerdown", () => {
    track.style.width = track.getBoundingClientRect().width + "px"; held = true;
    const letGo = () => { track.style.width = ""; held = false; onRest(); for (const end of ["pointerup", "pointercancel"]) removeEventListener(end, letGo, true); };
    for (const end of ["pointerup", "pointercancel"]) addEventListener(end, letGo, true);
  });
  // The whole number is selected when the field takes focus, and again on the first click after a value was set by Enter,
  // the arrow keys or Escape (the field keeps focus then, so a click would only place the caret, and typing would add to
  // the old number). Later clicks place the caret, for editing inside the number.
  let armed = false;
  num.addEventListener("focus", () => { num.select(); armed = false; });
  // The press is kept from placing the caret (the field already has the keyboard), and the number is selected again just
  // after the click, as a browser can still place the caret when the click ends.
  let again = false;
  num.addEventListener("mousedown", (e) => { if (armed && document.activeElement === num && num.dataset.typing !== "yes") { e.preventDefault(); num.select(); armed = false; again = true; } });
  num.addEventListener("click", () => { if (!again) return; again = false; setTimeout(() => { if (document.activeElement === num && num.dataset.typing !== "yes") num.select(); }, 0); });
  num.addEventListener("blur", () => { armed = false; });
  num.addEventListener("input", () => { num.dataset.typing = "yes"; armed = false; });
  /** Reads what was typed. A value past the control's own ends is brought back to the end, and the message says so. */
  const read = () => {
    if (num.dataset.typing !== "yes") return; num.dataset.typing = "";
    const got = readNumber(num.value, kind);
    if (got.value === null) { set(now); say(/^Not understood/.test(got.note) ? `${got.note}. Still ${format(now)}.` : got.note); return; }
    const v = clamp(got.value); say(v === got.value ? got.note : `${v === max ? "Up to" : "At least"} ${format(v)} here. Showing ${format(v)}.`); change(v);
  };
  num.addEventListener("change", read);
  num.addEventListener("keydown", (e) => {
    const k = { ArrowUp: 1, ArrowDown: -1, PageUp: 5, PageDown: -5 }[e.key];
    if (k) { e.preventDefault(); num.dataset.typing = ""; say(); const by = typeof step === "function" ? step(now) : step; change(+((Math.round(now / by) + k) * by).toFixed(6)); num.select(); armed = true; }
    else if (e.key === "Enter") { read(); num.select(); armed = true; } else if (e.key === "Escape") { num.dataset.typing = ""; set(now); num.select(); armed = true; }
  });
  set(value);
  document.fonts?.ready.then(() => { measured = ""; set(now); });
  return { set, get value() { return now; }, get held() { return held; }, input: num, el };
}
