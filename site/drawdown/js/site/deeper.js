// The part of the site screen below the first view: longer questions about the same well. Each question is its own file.
// A question's file exports  title (a question), and  mount(el, ctx) -> { unmount() }.  It loads when the reader nears it.
// Its settings live in store.deep (plain names and numbers), so they travel in the address with everything else.
import { turnCss } from "../lib/screen.js";

const QUESTIONS = [
  { id: "normal", ask: "Is that a big drop for this place?", short: "Is that a big drop here?", file: "./deeper-normal.js", css: "css/deeper-normal.css" },
  { id: "years", ask: "What if it pumps for years?", short: "What if it pumps for years?", file: "./deeper-years.js", css: "css/deeper-years.css" },
  { id: "elsewhere", ask: "Would another spot pull less from the neighbors?", short: "Would another spot pull less?", file: "./deeper-elsewhere.js", css: "css/deeper-elsewhere.css" }
];

/** Turns a question's stylesheet on, loading it the first time. */
function style(href) {
  const have = document.querySelector(`link[data-deeper-css][href="${href}"]`);
  if (have) { turnCss(have, true); return Promise.resolve(); }
  return new Promise((done) => { const l = document.createElement("link"); l.rel = "stylesheet"; l.href = href; l.dataset.deeperCss = ""; l.onload = l.onerror = done; document.head.append(l); });
}

/**
 * Numbers the questions' figures after the site screen's own, in reading order: when the screen ends at "Figure 4.", the
 * first question's figure is "Figure 5.". A figure that is not drawn takes no number. It runs again, at most a few times a
 * second, whenever either part of the page changes, because answers and figures arrive at different times.
 */
function numberFigures(after, box) {
  let waiting = 0;
  const shown = (el) => (el.closest("figure") ?? el).getClientRects().length > 0;          // drawn on the page, not hidden by an attribute or a style
  const count = () => {
    waiting = 0;
    const marks = [...after.querySelectorAll("figcaption, .cap")].filter(shown).map((c) => c.textContent.match(/Figure (\d+)\./)).filter(Boolean);
    let next = Math.max(0, ...marks.map((m) => +m[1])) + 1;
    for (const spot of box.querySelectorAll("[data-fig]")) if (shown(spot)) { const words = `Figure ${next++}.`; if (spot.textContent !== words) spot.textContent = words; }
  };
  const soon = () => { if (!waiting) waiting = setTimeout(count, 120); };
  const watch = new MutationObserver(soon), how = { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "class"] };
  watch.observe(after, how); watch.observe(box, how); soon();
  return () => { watch.disconnect(); clearTimeout(waiting); };
}

/**
 * The store as one question sees it. A question sits far down the page, so the changes of the screen above (a dial being
 * dragged, many times a second) reach it only after a pause: 250 ms while its section is near the window, 600 ms while it
 * is out of view (or at once when it comes into view). Its own settings (store.deep) reach it at once.
 * Reading and writing the store are unchanged.
 */
function gated(store, part) {
  const fns = new Set(); let pending = new Set(), seen = false, timer = 0;
  const after = (ms) => { clearTimeout(timer); timer = setTimeout(() => { if (store.asked()) after(ms); else flush(); }, ms); };          // a newer answer is on its way: wait for that one
  const flush = () => {
    timer = 0; if (!pending.size) return;
    const keys = [...pending]; pending = new Set();
    for (const fn of [...fns]) { try { fn(store.get(), keys); } catch (error) { console.error(error); } }
  };
  const stop = store.subscribe((_, keys) => {
    for (const k of keys) pending.add(k);
    if (seen && keys.every((k) => k === "deep")) { clearTimeout(timer); flush(); } else after(seen ? 250 : 600);
  });
  const watch = new IntersectionObserver((list) => { seen = list.at(-1).isIntersecting; if (seen && pending.size) { clearTimeout(timer); flush(); } }, { rootMargin: "300px" });
  watch.observe(part);
  return { store: { ...store, subscribe(fn) { fns.add(fn); return () => fns.delete(fn); } }, stop() { stop(); watch.disconnect(); clearTimeout(timer); } };
}

/**
 * The answers of one question are spoken as they change only while the keyboard is in its section. A dial at the top of the
 * page changes them too, and there the site screen's own line (#speak) is the one that speaks.
 * Returns a function that sets this again, for when the answers are first drawn.
 */
function speakInside(part) {
  const set = () => { const inside = part.contains(document.activeElement); for (const e of part.querySelectorAll("[data-says]")) e.setAttribute("aria-live", inside ? "polite" : "off"); };
  part.addEventListener("focusin", set); part.addEventListener("focusout", () => setTimeout(set, 0));          // once the keyboard has landed
  return set;
}

/** Adds the questions under the site screen. `after` is the site screen's own element. */
export function mountDeeper(after, ctx) {
  const box = document.createElement("div"), open = [], gates = [], begun = new Map(), speakers = new Map(); let gone = false, goingTo = null, goal = 0; box.className = "deeper"; after.after(box); style("css/deeper.css");
  const stopNumbers = numberFigures(after, box);
  const watch = new IntersectionObserver((seen) => { for (const s of seen) if (s.isIntersecting) start(s.target); }, { rootMargin: "500px" });
  for (const q of QUESTIONS) {
    const part = document.createElement("section"); part.className = "deep deep-" + q.id; part.id = "ask-" + q.id; part.dataset.id = q.id; part.tabIndex = -1; part.setAttribute("aria-label", q.ask);
    part.innerHTML = `<header><h2>${q.ask}</h2><button class="plain up">Back to the drawing<svg width="11" height="12" viewBox="0 0 11 12" aria-hidden="true"><path d="M5.5 11V2M1.5 5.5l4-4 4 4" fill="none" stroke="currentColor" stroke-width="1.8"/></svg></button></header><div class="deep-body is-coming"><p class="coming" role="status">Loading this answer.</p></div>`;
    box.append(part); watch.observe(part); speakers.set(part, speakInside(part));
  }
  /** Loads one question, once. A question that fails says so and leaves the others alone. */
  function start(part) {
    if (begun.has(part)) return begun.get(part); watch.unobserve(part);
    const q = QUESTIONS.find((x) => x.id === part.dataset.id), body = part.querySelector(".deep-body"), ready = Promise.all([import(q.file), style(q.css)]).then(([file]) => {
      if (gone) return; body.replaceChildren(); body.classList.remove("is-coming");
      const gate = gated(ctx.store, part); gates.push(gate); open.push(file.mount(body, { ...ctx, store: gate.store })); speakers.get(part)();
    }).catch((error) => { console.error(error); if (!gone) { body.classList.remove("is-coming"); body.innerHTML = "<p>This part did not load. Reload the page to try again.</p>"; } });
    begun.set(part, ready); return ready;
  }
  const smooth = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");
  // How far a question stands from where it should: just under the bar that stays at the top (its scroll-margin-top in deeper.css).
  const offBy = (part) => part.getBoundingClientRect().top - (parseFloat(getComputedStyle(part).scrollMarginTop) || 0);
  // Questions above the chosen one may still grow while they load. Until the reader takes over, the chosen one is kept in place.
  const grown = new ResizeObserver(() => { if (!goingTo || performance.now() < goal) return; const off = offBy(goingTo); if (Math.abs(off) > 2) scrollBy({ top: off, behavior: "instant" }); }); grown.observe(box);
  const letGo = () => { goingTo = null; }; for (const k of ["wheel", "touchstart", "pointerdown", "keydown"]) addEventListener(k, letGo, { passive: true });
  box.addEventListener("click", (e) => { if (!e.target.closest(".up")) return; scrollTo({ top: 0, behavior: smooth() }); after.querySelector("[data-view][aria-pressed=true]")?.focus({ preventScroll: true }); });
  return {
    /** Scrolls to a question and puts the keyboard there. Only ever called by a click on its link. */
    show(id) {
      const part = box.querySelector("#ask-" + id); if (!part) return; for (const p of box.children) { start(p); if (p === part) break; }
      part.scrollIntoView({ behavior: smooth(), block: "start" }); part.focus({ preventScroll: true });
      part.classList.remove("arrived"); setTimeout(() => part.classList.add("arrived"), 350);
      setTimeout(() => { goingTo = part; goal = performance.now() + 600; setTimeout(() => { if (goingTo === part) { const off = offBy(part); if (Math.abs(off) > 2) scrollBy({ top: off, behavior: smooth() }); } }, 900); setTimeout(letGo, 6000); });
    },
    unmount() { gone = true; stopNumbers(); watch.disconnect(); grown.disconnect(); for (const k of ["wheel", "touchstart", "pointerdown", "keydown"]) removeEventListener(k, letGo); for (const o of open) { try { o?.unmount?.(); } catch (error) { console.error(error); } } for (const g of gates) g.stop(); box.remove(); for (const l of document.querySelectorAll("link[data-deeper-css]")) turnCss(l, false); }
  };
}
/** The questions for the "Ask next" links: id, the full question, and a shorter wording for the link. */
export const askNext = () => QUESTIONS.map(({ id, ask, short }) => ({ id, ask, short }));
