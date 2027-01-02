// The time player (Figure 2): the drop at the reading distance through pumping and recovery, day by day.
// The curve hangs down from the top, because water goes down. Play runs the days; the Day slider steps through them;
// both say in words which day it is and what the drop is. The block, the big number and the wells follow the day.
// The words beside the slider are an <output>, which a screen reader reads at every change unless it is turned off. It is:
// the slider says the same words, and #speak (site.js) says the answer.
import { whole, feet, mileWords } from "../lib/format.js";
import { dropsOnDay } from "../../engine/assess.js";
import { filmFor } from "../answers.js";
import { readCurve, curveOf } from "./block.js";
import { INK, PAPER_HI, GOLD, TAKEN, TAKEN_FILL, hatch, smooth, label, ticks, caption, textWidth, touches, SANS } from "./engrave.js";
import { leadOf, leadOnDay, leadFilms } from "./lead.js";
import { noRange } from "./findings.js";

const FILM_MS = 11000, f1 = (v) => v.toFixed(1);

export function mountTime(el, { store }) {
  el.innerHTML = `<div class="ph"><button class="play" type="button"><svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true"><circle cx="17" cy="17" r="16" fill="${INK}"/><path class="tri" d="M13.5 10.5L24 17L13.5 23.5Z" fill="${PAPER_HI}"/></svg><span>Play</span></button><div><h2 class="pt"></h2><p class="ps"></p><p class="pb" hidden><button class="plain" type="button"></button></p></div></div>
    <svg class="tchart" role="img"></svg>
    <label class="scrub"><span>Day</span><input type="range" min="0" step="1"><output class="tab" aria-live="off"></output></label>
    <figcaption></figcaption>`;
  const [button, title, note, svg, slider, out, cap, back] = [".play", ".pt", ".ps", ".tchart", ".scrub input", ".scrub output", "figcaption", ".pb"].map((q) => el.querySelector(q)), word = button.querySelector("span"), tri = button.querySelector(".tri");
  let playing = 0, fine = null, timer = 0, curves = 0;
  const PLAY = "M13.5 10.5L24 17L13.5 23.5Z", PAUSE = "M11.5 10.5h4v13h-4zM18.5 10.5h4v13h-4z";
  function stop() { if (playing) cancelAnimationFrame(playing); playing = 0; word.textContent = "Play"; tri.setAttribute("d", PLAY); button.setAttribute("aria-label", `Play the ${whole(2 * (store.get().result?.scenario.days ?? 180))} days`); }
  button.addEventListener("click", () => {
    // Paused on the last day of pumping, the screen goes back to that day's whole answer, so the way back to it shows on every other day and only then.
    if (playing) { stop(); const { result, day } = store.get(); if (Math.abs(day - result.scenario.days) < 0.5) store.set({ day: null }); return; }
    const { result, day } = store.get(); if (!result?.ok) return;
    const days = result.scenario.days, d0 = day === null || day >= 2 * days ? 0 : day, t0 = performance.now(); word.textContent = "Pause"; tri.setAttribute("d", PAUSE); button.setAttribute("aria-label", "Pause");
    const run = (t) => { const d = Math.min(2 * days, d0 + (t - t0) / FILM_MS * 2 * days); store.set({ day: d }); if (d < 2 * days && playing) playing = requestAnimationFrame(run); else stop(); };
    playing = requestAnimationFrame(run);
  });
  slider.addEventListener("input", () => { stop(); const { result } = store.get(), d = +slider.value; store.set({ day: d === result.scenario.days ? null : d }); });

  back.firstChild.addEventListener("click", () => { stop(); store.set({ day: null }); button.focus({ preventScroll: true }); });

  /** A quick curve from the engine's three distances, bent to end on the exact answer. The exact curve replaces it when things are quiet. */
  function rough(result, mile) {
    const { time, scenario } = result, all = curveOf(result), end = readCurve(all.mi, all.p50, mile), read = (block, i) => readCurve(time.series.map((s) => s.mi), block.map((s) => s.p50[i]), mile), last = read(time.series, time.days.length - 1) || 1, f = end / last;
    return [[0, 0], ...time.days.map((d, i) => [d, read(time.series, i) * f]), ...time.recovery.days.filter((d) => d <= scenario.days).map((d) => [scenario.days + d, read(time.recovery.series, time.recovery.days.indexOf(d)) * f])];
  }
  function refine(result, site, mile) {
    clearTimeout(timer);
    const D = result.scenario.days, part = [0.01, 0.03, 0.07, 0.13, 0.2, 0.3, 0.42, 0.56, 0.7, 0.85, 1].map((f) => f * D), days = [...part, ...part.map((x) => D + x)], list = [[0, 0]];
    const mine = ++curves, over = () => mine !== curves || playing || store.get().result !== result || store.get().checkMile !== mile;
    /** One day at a time, with a breath between, so a slow computer still answers the hand. Stops when the numbers have moved on. */
    const next = async () => {
      if (over()) return;
      const c = curveOf(await filmFor(result, site, days[list.length - 1])); if (over()) return; list.push([days[list.length - 1], readCurve(c.mi, c.p50, mile)]);
      if (list.length <= days.length) timer = setTimeout(next, 0); else { fine = { result, mile, list }; paint(); }
    };
    timer = setTimeout(next, 500);
  }
  /** The drop at the reading distance on one day. */
  const dropOn = (result, site, d, mile) => { const c = curveOf(dropsOnDay(result, site, d)); return readCurve(c.mi, c.p50, mile); };
  /** The county run's film (js/site/lead.js): every day worked out at once, it is quick. */
  const leadList = (result, site, lead) => {
    const D = result.scenario.days, steps = 60, list = [];
    for (let i = 0; i <= steps; i++) { const d = 2 * D * i / steps; list.push([d, i ? leadOnDay(result, site, lead, d) : 0]); }
    return list.sort((a, b) => a[0] - b[0]);
  };

  /**
   * Where the moving label goes: beside the gold dot, inside the chart, and clear of the curve, the bar of the range, its
   * words and the "Pump on" strip. Tried in turn: the full label beside the dot; the number alone beside the dot; the full
   * label just to one side of the bar. Failing all, the spot that covers least. Returns { x, y, anchor, text }.
   */
  function labelSpot(full, short, dot, { pts, keep, x0, x1, y0, y1, bar }) {
    const font = `700 14.5px ${SANS}`, h = 15;
    // The curve as close-set points (each step cut in eight), so a steep stretch between two points still counts.
    const near = [];
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
      for (let k = 0; k <= 8; k++) near.push([ax + (bx - ax) * k / 8, ay + (by - ay) * k / 8]);
    }
    const beside = [], byBar = [];
    for (const dy of [-10, 20, -26, 36, 52, 68]) for (const dx of [12, -12, 44, -44]) beside.push([dx, dy, dx > 0 ? "start" : "end"]);
    for (const dy of [-10, 20, 36, 52]) byBar.push([bar + 12 - dot[0], dy, "start"], [bar - 12 - dot[0], dy, "end"]);
    let least = null;
    for (const [text, tries] of [[full, beside], [short, beside], [full, byBar]]) {
      const w = textWidth(text, font);
      for (const [dx, dy, anchor] of tries) {
        const x = dot[0] + dx, y = dot[1] + dy, b = { x: anchor === "end" ? x - w : x, y: y - 12, w, h };
        const outside = b.x < x0 || b.x + b.w > x1 || b.y < y0 - 2 || b.y + b.h > y1 + 2;
        const covered = keep.filter((k) => touches(k, b, 2)).length;
        const crossed = near.some(([px, py]) => px >= b.x - 3 && px <= b.x + b.w + 3 && py >= b.y - 3 && py <= b.y + b.h + 3);
        const score = (outside ? 100 : 0) + covered * 10 + (crossed ? 1 : 0);
        if (!score) return { x, y, anchor, text };
        if (!least || score < least.score) least = { x, y, anchor, text, score };
      }
    }
    return least;
  }

  function paint() {
    const { result, site, day, checkMile } = store.get(); if (!result?.ok || !(result.profile.mi.length > 1)) return;
    const D = result.scenario.days, W = Math.round(svg.clientWidth); if (!W) return;
    // The film follows the county central value when it leads and can be worked out for every day; else the statewide map's.
    const lead = leadOf(result), byLead = Boolean(lead) && Math.abs(lead.at_mi - checkMile) < 1e-9 && leadFilms(result, site, lead);
    const exact = byLead || (fine?.result === result && fine.mile === checkMile);
    const list = byLead ? leadList(result, site, lead) : exact ? fine.list : rough(result, checkMile); if (!exact) refine(result, site, checkMile);
    const all = curveOf(result);
    const low = byLead ? lead.low : readCurve(all.mi, all.p10, checkMile), best = byLead ? lead.best : readCurve(all.mi, all.p50, checkMile), high = byLead ? lead.high : readCurve(all.mi, all.p90, checkMile);
    // The scale is set by the curve. A range that reaches far below it (the county values' worst case can be several times
    // the central value) runs off the bottom of the chart, with an arrow, and its high end is written beside it.
    const most = Math.max(...list.map(([, v]) => v), best, low, 0.02), cut = high > most * 2.2, reach = cut ? most * 1.5 : Math.max(high, most);
    const marks = ticks(reach * 1.04, 3), top = marks.at(-1), H = 182, x1 = W - 12, y0 = 34, y1 = 146;
    const x0 = Math.max(40, Math.ceil(textWidth(`${+top.toFixed(3)} ft`, `500 14px ${SANS}`)) + 12);
    const x = (d) => x0 + d / (2 * D) * (x1 - x0), y = (v) => y0 + Math.min(1.02, v / top) * (y1 - y0), d = day ?? D, far = mileWords(checkMile);
    const now = day === null ? best : byLead ? leadOnDay(result, site, lead, d) : d > 0 ? dropOn(result, site, d, checkMile) : 0;
    const none = !byLead && noRange(result, { p10: low, p90: high });          // every rock value is the reader's: no bar
    const g = [`<defs>${hatch("tc-rng", TAKEN, { gap: 3.4, width: 1 })}</defs>`];
    g.push(`<rect x="${f1(x(0))}" y="${y0 - 14}" width="${f1(x(D) - x(0))}" height="8" fill="${GOLD}" stroke="${INK}" stroke-width=".8"/>${label(x(0), y0 - 19, "Pump on", "tc", { halo: false })}`);
    for (const v of marks) g.push(`<path d="M${x0} ${f1(y(v))}H${f1(x1)}" stroke="${INK}" stroke-width="${v ? 0.4 : 0.9}" stroke-opacity="${v ? 0.45 : 1}"/>${label(x0 - 6, y(v) + 4, `${+v.toFixed(3)}${v === top ? " ft" : ""}`, "tc", { anchor: "end", halo: false })}`);
    const pts = list.map(([dd, v]) => [x(dd), y(v)]), curve = smooth(pts);
    g.push(`<path d="${curve}L${f1(x(2 * D))} ${f1(y(0))}L${f1(x(0))} ${f1(y(0))}Z" fill="${TAKEN_FILL}" fill-opacity=".7"/><path d="${curve}" fill="none" stroke="${INK}" stroke-width="1.8"/>`);
    // The likely range on the day the pump stops.
    const barEnd = cut ? y1 : y(high);
    if (!none) g.push(`<rect x="${f1(x(D) - 5)}" y="${f1(y(low))}" width="10" height="${f1(Math.max(1, barEnd - y(low)))}" fill="${PAPER_HI}" stroke="${INK}" stroke-width="1"/><rect x="${f1(x(D) - 5)}" y="${f1(y(low))}" width="10" height="${f1(Math.max(1, barEnd - y(low)))}" fill="url(#tc-rng)"/>`);
    if (cut) g.push(`<path d="M${f1(x(D) - 6)} ${f1(y1 - 1)}L${f1(x(D))} ${f1(y1 + 6)}L${f1(x(D) + 6)} ${f1(y1 - 1)}Z" fill="${INK}"/>`);
    g.push(`<path d="M${f1(x(D))} ${y0 - 6}V${y1 + 6}" stroke="${INK}" stroke-width="1" stroke-dasharray="3 2"/>`);
    // The bar's own words, then the moving label set clear of them, of the bar, of the "Pump on" strip and of the curve.
    const keep = [{ x: x(D) - 6, y: y(low) - 1, w: 12, h: Math.max(2, barEnd - y(low)) + 2 }, { x: x(0), y: y0 - 14, w: x(D) - x(0), h: 8 }];
    const small = `500 14px ${SANS}`, highText = `${feet(high)}, high end`, lowText = feet(low);
    const highAt = [x(D) + 12, cut ? y1 - 2 : Math.min(y1 + 1, y(high) + 4)], lowAt = [x(D) - 10, y(low) + 12];
    const highBox = { x: highAt[0], y: highAt[1] - 12, w: textWidth(highText, small), h: 15 }, lowBox = { x: lowAt[0] - textWidth(lowText, small), y: lowAt[1] - 12, w: textWidth(lowText, small), h: 15 };
    const spot = labelSpot(`${feet(now)} ft, ${far} away`, `${feet(now)} ft`, [x(d), y(now)], { pts, keep: [...keep, highBox, lowBox], x0, x1, y0, y1, bar: x(D) });
    const nowText = spot.text, nowWide = textWidth(nowText, `700 14.5px ${SANS}`), nowBox = { x: spot.anchor === "end" ? spot.x - nowWide : spot.x, y: spot.y - 12, w: nowWide, h: 15 };
    if (!none && (cut || y(high) - y(now) > 18 || d !== D) && !touches(highBox, nowBox)) g.push(label(...highAt, highText, "tc"));
    if (!none && (y(now) - y(low) > 16 || d !== D) && !touches(lowBox, nowBox)) g.push(label(...lowAt, lowText, "tc", { anchor: "end" }));
    g.push(`<circle cx="${f1(x(d))}" cy="${f1(y(now))}" r="5" fill="${GOLD}" stroke="${INK}" stroke-width="1.4"/>${label(spot.x, spot.y, nowText, "tc b", { anchor: spot.anchor })}`);
    for (const [dd, t, a] of [[0, "Day 0", "start"], [D, `Day ${whole(D)}, pump off`, "middle"], [2 * D, `Day ${whole(2 * D)}`, "end"]]) g.push(`<path d="M${f1(x(dd))} ${y1}v5" stroke="${INK}"/>${label(x(dd), y1 + 20, t, "tc", { anchor: a, halo: false })}`);
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("height", H); svg.innerHTML = g.join("");
    const whose = byLead ? "the DNR county workbook's central value" : result.values.evidence.typed.length ? "the rock values you typed" : "the statewide map";
    svg.setAttribute("aria-label", `Drop ${far} away through ${whole(2 * D)} days, by ${whose}: ${feet(best)} feet on day ${whole(D)}, when the pump stops${none ? "" : `, ${byLead ? "range" : "likely"} ${feet(low)} to ${feet(high)}`}. It grows while the pump runs and eases after it stops.`);
    slider.max = 2 * D; slider.value = d; slider.setAttribute("aria-label", "Day"); slider.setAttribute("aria-valuetext", `Day ${Math.round(d)}, ${feet(now)} feet lower, ${far} away`);
    out.textContent = `Day ${Math.round(d)}: ${feet(now)} ft at ${far}${lead && !byLead ? ", by the statewide map" : ""}`;
    out.parentElement.classList.toggle("named", Boolean(lead) && !byLead);
    back.hidden = day === null; back.firstChild.textContent = `Back to day ${whole(D)}`;
    title.textContent = day === null || Math.abs(d - D) < 0.5 ? `Day ${whole(D)}, the pump stops` : d < 0.5 ? "Day 0, the pump starts" : d < D ? `Day ${Math.round(d)}, the pump runs` : `Day ${Math.round(d)}, ${whole(Math.round(d - D))} days after it stops`;
    note.textContent = none ? "No range is given, because the rock values are yours." : byLead ? "The bar is the range of the county values on the day the pump stops." : "The bar is the likely range on the day the pump stops.";
    const by = byLead ? ", by the DNR county workbook's central value" : lead ? ", by the statewide map: the county runs are worked out for the day the pump stops only" : "";
    cap.innerHTML = caption(2, `The drop ${far} away, day by day${by}. It grows while the pump runs and eases after it stops.`);
    if (!playing) button.setAttribute("aria-label", `Play the ${whole(2 * D)} days`);
  }
  const watch = new ResizeObserver(paint); watch.observe(svg);
  return { paint, stop, unmount() { stop(); clearTimeout(timer); curves++; watch.disconnect(); } };
}
