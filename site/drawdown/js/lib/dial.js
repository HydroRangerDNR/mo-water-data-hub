// A number inside a sentence that can be typed, dragged or stepped. Its underline is the slider.
//
//   const d = dial(spanElement, { label: "Gallons a day", min: 1000, max: 5e6, log: true, snap: v => 1000, step: 1000,
//                                 value: 1e6, format: v => v.toLocaleString("en-US"), onChange: v => ... });
//   d.set(750000);          shows a new value without calling onChange
//
// Typed units are converted, and anything not understood is said beside the number (js/lib/units.js).
// Arrow keys move one step, Page Up and Page Down five. Escape puts the old value back.

import { readNumber, kindFromLabel } from "./units.js";

let speaking = null;                          // only one message shows at a time

export function dial(el, { label, min, max, log = false, snap = () => 1, step = 1, value, format = (v) => Math.round(v).toLocaleString("en-US"), onChange = () => {}, onUse = () => {}, id, kind = kindFromLabel(label) }) {
  let now = value;
  el.classList.add("dial");
  el.innerHTML = '<input class="num" type="text" inputmode="decimal" role="spinbutton" autocomplete="off"><input class="track" type="range" min="0" max="1000" tabindex="-1" aria-hidden="true"><span class="says" role="status" hidden></span><span class="twin" aria-hidden="true"></span>';
  const [num, track, says, twin] = el.children; let quiet = 0;
  if (id) num.id = id;
  num.setAttribute("aria-label", label); num.setAttribute("aria-valuemin", min); num.setAttribute("aria-valuemax", max);
  const clamp = (v) => Math.min(max, Math.max(min, v));
  const toTrack = (v) => 1000 * (log ? Math.log(clamp(v) / min) / Math.log(max / min) : (clamp(v) - min) / (max - min));
  const fromTrack = (t) => { const v = log ? min * (max / min) ** (t / 1000) : min + (max - min) * t / 1000, s = snap(v); return clamp(+(Math.round(v / s) * s).toFixed(6)); };
  /** Shows a value: the text, its width, and how far the underline is filled. */
  function set(v) {
    now = v; const text = format(v);
    if (document.activeElement !== num || num.dataset.typing !== "yes") num.value = text;
    num.setAttribute("aria-valuenow", v); num.setAttribute("aria-valuetext", text);
    const t = toTrack(v); if (document.activeElement !== track) track.value = t; track.style.setProperty("--fill", t / 10 + "%");
    twin.textContent = text; num.style.width = Math.ceil(twin.getBoundingClientRect().width) + 2 + "px";      // twin = the same words, out of sight, to measure
  }
  /** Says what was done with an odd entry, beside the number, for a few seconds. */
  function say(text) { clearTimeout(quiet); if (speaking && speaking !== says) speaking.hidden = true; speaking = says; says.hidden = !text; says.textContent = text ?? ""; if (text) { const over = el.getBoundingClientRect().left + says.offsetWidth - innerWidth + 12; says.style.left = over > 0 ? -over + "px" : "0"; quiet = setTimeout(() => { says.hidden = true; }, 9000); } }
  const change = (v) => { v = clamp(v); onUse(); if (v === now) return set(v); set(v); onChange(v); };
  track.addEventListener("input", () => { say(); change(fromTrack(+track.value)); });
  // In Safari a slider lets go of the hand when words around it are selected, because the browser starts to drag the words instead.
  track.addEventListener("pointerdown", () => getSelection()?.removeAllRanges());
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
  document.fonts?.ready.then(() => set(now));
  return { set, get value() { return now; }, input: num, el };
}
