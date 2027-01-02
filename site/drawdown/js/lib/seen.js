// Paints a part of the page without holding up the part the reader is working.
//
// A part below the fold (the time player, the map of wells, the deeper questions) does not need to be drawn again on
// every step of a dial the reader is dragging at the top of the page. While it is on screen it is drawn at once, or, for
// changes that come many times a second (a dial being dragged), once the changes stop for `wait` milliseconds and no
// newer change is on its way. While it
// is off screen it is drawn once the changes have stopped for `quiet` milliseconds, or at once when it comes near the
// window, so it is always ready when the reader scrolls to it or prints the page. (Where a step of a dial itself brings it
// back, as at a depth one well can pump from after one it cannot, it waits for the pause like the others.)

/**
 * el: the part's element; paint: draws it from the store as it is when called; more(): true while a newer change is on its way.
 * Returns { ask(soon), stop() }: ask() draws now (or soon, when off screen); ask(true) waits for a pause of `wait` ms first.
 */
export function painter(el, paint, { wait = 250, quiet = 300, margin = "200px", more = () => false } = {}) {
  let seen = false, stale = false, timer = 0, gone = false, pause = 0;          // pause = when the pause after the last quick change is over
  const run = () => {
    timer = 0;
    if (gone || !stale) return;
    stale = false;
    try { paint(); } catch (error) { console.error(error); }
  };
  const after = (ms) => { clearTimeout(timer); timer = setTimeout(() => { if (more()) after(ms); else run(); }, ms); };
  const watch = new IntersectionObserver((list) => {
    seen = list.at(-1).isIntersecting;
    if (!seen || !stale) return;
    if (performance.now() < pause) after(wait); else { clearTimeout(timer); run(); }
  }, { rootMargin: margin });
  watch.observe(el);
  addEventListener("beforeprint", run);
  return {
    ask(soon = false) {
      if (gone) return;
      stale = true; pause = soon ? performance.now() + wait : 0;
      if (!seen) after(quiet); else if (soon) after(wait); else { clearTimeout(timer); run(); }
    },
    stop() { gone = true; clearTimeout(timer); watch.disconnect(); removeEventListener("beforeprint", run); }
  };
}
