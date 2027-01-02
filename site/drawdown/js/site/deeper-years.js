// "What if it pumps for years?" The same well, months a year and years set by the reader, drawn as one long line of water level.
// The numbers and sentences come from engine/years.js. The work is done in short pieces between drawn frames, so the controls never stick.
// Settings kept in store.deep: years (1 to 30), months (1 to 12), start_month (1 = January).
import { followYears, tidyPlan, wordsFor, YEAR, MOST_YEARS } from "../../engine/years.js";
import { dial } from "../lib/dial.js";
import { LIMITS } from "../lib/units.js";
import { whole, feet, feetShort, range, mileWords, plural, safe } from "../lib/format.js";
import { caption, notAvailable, colorsOf } from "./deeper-common.js";
import { readCurve, curveOf } from "./block.js";
import { leadOf } from "./lead.js";
import { noRange } from "./findings.js";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"], PIECE_MS = 9;
LIMITS.months ??= { min: 1, max: 12, unit: "months", name: "Months a year" }; LIMITS.years ??= { min: 1, max: MOST_YEARS, unit: "years", name: "The number of years" };

const PAGE = `<div class="yrs">
  <p class="yrs-ask">Pump <span class="yrs-months slim"></span> months a year<span class="yrs-from">, from <select aria-label="First month of pumping">${MONTHS.map((m, i) => `<option value="${i + 1}">${m}</option>`).join("")}</select></span>, for <span class="yrs-years slim"></span> years.</p>
  <p class="yrs-under"></p>
  <div class="yrs-missing"></div>
  <div class="yrs-two">
    <div class="yrs-words"><p class="yrs-say" data-says aria-live="off"></p><div class="yrs-more"></div></div>
    <figure class="yrs-chart"><p class="yrs-read"></p><div class="yrs-draw"><svg role="img" aria-label="Drop over the years, being worked out"></svg><input type="range" min="1" step="1" aria-label="Year"></div><p class="yrs-key"></p><figcaption class="yrs-cap"></figcaption></figure>
  </div>
  <p class="yrs-tested"></p>
  <details class="yrs-table"><summary>Every year in a table</summary><div></div></details>
</div>`;

export function mount(el, { store }) {
  el.innerHTML = PAGE; const $ = (q) => el.querySelector(q), svg = $("svg"), slider = $(".yrs-draw input"); let answer = null, work = null, frame = 0, wait = 0, asked = "", picked = null;
  const planNow = () => { const d = store.get().deep; return tidyPlan({ years: d.years, months: d.months, from: d.start_month }); }, keep = (patch) => store.set({ deep: { ...store.get().deep, ...patch } }), start = planNow();
  const months = dial($(".yrs-months"), { id: "yrs-months", label: "Months of pumping each year", kind: "months", min: 1, max: 12, value: start.months, onChange: (v) => keep({ months: Math.round(v) }) });
  const years = dial($(".yrs-years"), { id: "yrs-years", label: "Number of years", kind: "years", min: 1, max: MOST_YEARS, value: start.years, onChange: (v) => keep({ years: Math.round(v) }) }), month = $("select");
  month.addEventListener("change", () => keep({ start_month: +month.value }));
  slider.addEventListener("input", () => { picked = +slider.value; draw(); });
  $("details").addEventListener("toggle", table);

  // ---- working it out ------------------------------------------------------------------------------------------
  /** Starts again when the well, the plan or the reading distance has changed. Moves of the main controls wait a moment, so they stay quick. */
  function begin(now) {
    const { result, site, status, checkMile } = store.get(), plan = planNow(); if (status !== "ready" || !result || !site) return;
    for (const [d, v] of [[months, plan.months], [years, plan.years]]) if (d.value !== v) d.set(v); month.value = plan.from; $(".yrs-from").hidden = plan.all_year;
    clearTimeout(wait); wait = setTimeout(() => {
      const mine = JSON.stringify(plan) + checkMile; if (asked === mine && begin.result === result) return; asked = mine; begin.result = result; cancelAnimationFrame(frame);
      if (!result.ok) return cannot(result); work = followYears(result, site, plan, checkMile); el.classList.add("yrs-busy"); frame = requestAnimationFrame(piece);
    }, now ? 0 : 160);
  }
  /** One piece of work per drawn frame. The chart comes first, the count of neighbors last. */
  function piece() {
    if (store.get().result !== begin.result) return;          // the numbers have moved on (a dial is being dragged): the new answer starts it again
    const until = performance.now() + PIECE_MS; let show = false;
    try {
      do { const { value, done } = work.next(); if (done) { work = null; if (!value.ok) return cannot({ problems: [value.why] }); answer = value; el.classList.remove("yrs-busy"); return paint(); } if (value?.answer) { answer = value.answer; show = true; } } while (performance.now() < until && !show);
    } catch (error) { console.error(error); work = null; return cannot({ problems: ["This part of the calculation stopped. Change a value and try again."] }); }
    if (show) paint(); frame = requestAnimationFrame(piece);
  }
  /** No drop to follow: says so in one line. */
  function cannot(result) { answer = null; el.classList.remove("yrs-busy"); $(".yrs").classList.add("yrs-none"); $(".yrs-say").textContent = ""; $(".yrs-missing").innerHTML = notAvailable(`There is no drop to follow over the years. ${safe(result.problems?.[0] ?? "")}`); }

  // ---- words ---------------------------------------------------------------------------------------------------
  /**
   * What the first year stands beside: the big number itself, where it is for as many days as the pump runs in a year; the same pumping
   * for more or fewer days than the big number; or, where the county value leads, the statewide map's drop for the same days.
   */
  function besideAnswer(result, { plan, at_mi }) {
    const asked = result.scenario.days, days = plural(asked, "day"), map = curveOf(result), drop = readCurve(map.mi, map.p50, at_mi), first = `The first ${plan.all_year ? "year" : "season"} is`;
    if (!leadOf(result)) return asked === plan.season ? `${first} the main answer above, for ${days}.` : `${first} the same pumping for ${plural(plan.season, "day")}, not the ${days} of the main answer above (${feet(drop)} ft${result.second_answer ? " by well tests" : ""}).`;
    return `These years follow the statewide map, the second answer, not the big number above. After ${days} that map gives ${feet(drop)} ft ${mileWords(at_mi)} away.`;
  }
  /** False where every rock value is the reader's own: the low points then have no range to give. */
  const ranged = () => !answer.lows[0].every((low) => noRange(store.get().result, low));
  function paint() {
    const { result } = store.get(); if (!answer || !result) return; const { scenario } = result, words = wordsFor(answer), n = answer.neighbors, mark = (text) => safe(text).replace(/((?:\d[\d.,]* to )?(?:\d[\d.,]*|under 0\.01))(?= ft (?:down|in year 1))/g, "<b>$1</b>");
    $(".yrs").classList.remove("yrs-none"); $(".yrs-missing").replaceChildren(); $(".yrs-under").textContent = `${whole(scenario.rate_gpd)} gallons a day while it pumps${answer.wells > 1 ? `, from ${answer.wells} wells` : ""}.${scenario.others.length ? " The other pumping wells keep the same months." : ""} ${besideAnswer(result, answer)}`;
    $(".yrs-say").innerHTML = `${mark(words.low)} ${safe(words.going)}`.replace(/ ft\b/g, "&nbsp;ft").replace(/year (\d)/g, "year&nbsp;$1");
    const wells = !n ? "Counting the neighbors." : safe(words.wells).replace(/(^|, and )([1-9][\d,]*(?: to [\d,]+)?)(?= neighbor| in year)/g, "$1<em>$2</em>");
    $(".yrs-more").innerHTML = [answer.streams || ranged() ? words.range : "", words.back, wells, words.second, words.sealed, words.bottom].filter(Boolean).map((t) => `<p>${(t === wells ? t : safe(t)).replace(/ ft\b/g, "&nbsp;ft")}</p>`).join("");
    const past = answer.tested.years < answer.plan.years; $(".yrs-tested").innerHTML = `<b>How far to trust it.</b> ${safe(words.tested)}${past ? ` Past year ${answer.tested.years} the lines are ${answer.plan.all_year ? "dashed" : "pale"}.` : ""}`;
    slider.max = answer.plan.years; if (picked !== null && picked > answer.plan.years) picked = null; draw(); table();
  }

  // ---- the chart -----------------------------------------------------------------------------------------------
  /** Round steps for the feet scale: 4 or 5 lines at most. */
  function stepsFor(most) { const rough = most / 5, ten = 10 ** Math.floor(Math.log10(rough)), step = [1, 2, 5, 10].map((k) => k * ten).find((s) => s >= rough); return Array.from({ length: Math.floor(most / step) + 1 }, (_, i) => i * step); }
  function draw() {
    const W = svg.clientWidth, H = svg.clientHeight; if (!answer || !W) return; const c = colorsOf(el);
    const { plan, days, lows, series, streams, tested, at_mi, far_mi } = answer, two = at_mi !== far_mi, phone = W < 520, box = { left: 40, right: phone ? 82 : 100, top: 26, bottom: 24 }, end = plan.years * YEAR, peak = Math.max(...series[0].p50, ...(two ? series[1].p50 : [])), high = Math.max(...series[0].p90), most = Math.max(0.02, Math.min(high * 1.04, peak * 3.4)), off = high > most;
    const x = (d) => box.left + d / end * (W - box.left - box.right), y = (v) => box.top + Math.min(1.02, v / most) * (H - box.top - box.bottom), at = (d, v) => `${x(d).toFixed(1)} ${y(v).toFixed(1)}`, edge = Math.min(end, tested.years * YEAR), cut = days.filter((d) => d <= edge + 0.01).length, all = days.length;
    const points = (list, from, to) => days.slice(from, to).map((d, i) => at(d, list[from + i])), top = streams ? streams.series[0].p10.map((v, i) => Math.min(v, series[0].p10[i])) : series[0].p10, band = (from, to) => (to - from > 1 ? `M${[...points(top, from, to), ...points(series[0].p90, from, to).reverse()].join("L")}Z` : "");
    /** One water level through the years: full as far as it was checked, then dashed (all-year pumping) or pale (seasons, where dashes would tangle). */
    const line = (list, width, faint) => [[0, cut, "", 1], [cut - 1, all, plan.all_year ? ' stroke-dasharray="6 4"' : "", plan.all_year ? 1 : 0.55]].filter(([from, to]) => to - from > 1).map(([from, to, dash, ink]) => `<path d="M${points(list, from, to).join("L")}" fill="none" stroke="${c.water}" stroke-width="${width}" stroke-linejoin="round"${dash} opacity="${ink * (faint ? 0.6 : 1)}"/>`).join("");
    const every = plan.years <= 12 ? (phone && plan.years > 6 ? 2 : 1) : phone ? 10 : 5, marks = Array.from({ length: plan.years }, (_, i) => i + 1).filter((k) => k === 1 || k === plan.years || (k % every === 0 && plan.years - k >= every * 0.6)), year = picked ?? plan.years, low = lows[0][year - 1], far = lows[1][year - 1], thick = plan.years > 15 && !plan.all_year ? 1.8 : 2.5, outline = plan.years <= 15 ? ` stroke="${c.ink}"` : "";
    const pumps = (plan.all_year ? [[0, end]] : lows[0].map((_, k) => [k * YEAR, k * YEAR + plan.season])).map(([a, b]) => `<rect x="${x(a).toFixed(1)}" y="8" width="${Math.max(1.5, x(b) - x(a)).toFixed(1)}" height="8" fill="${c.gold}"${outline}/>`).join("");
    const near = at_mi === 0.25 ? "¼ mile" : at_mi === 0.5 ? "½ mile" : `${+at_mi.toFixed(2)} mile${at_mi > 1 ? "s" : ""}`, last = plan.years - 1, tags = [{ v: lows[0][last].p50, name: streams ? "no streams" : near, strong: true }, ...(streams ? [{ v: streams.lows[0][last].p50, name: "with streams", strong: true }] : []), ...(two ? [{ v: lows[1][last].p50, name: `${far_mi} miles` }] : [])].map((t) => ({ ...t, y: y(t.v) })).sort((a, b) => a.y - b.y);
    for (let i = 1; i < tags.length; i++) tags[i].y = Math.max(tags[i].y, tags[i - 1].y + 33); const over = tags[tags.length - 1].y + 14 - (H - box.bottom); if (over > 0) for (let i = tags.length - 1, floor = Infinity; i >= 0; i--) { tags[i].y = Math.min(tags[i].y - (i === tags.length - 1 ? over : 0), floor); floor = tags[i].y - 33; }
    svg.innerHTML = `${stepsFor(most).filter((v) => v > 0).map((v) => `<path d="M${box.left} ${y(v).toFixed(1)}H${W - box.right}" class="grid"/><text x="${box.left - 7}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${+v.toPrecision(3)}</text>`).join("")}<text x="${box.left - 7}" y="${box.top + 4}" text-anchor="end">0</text>
      <path d="${band(0, cut)}" fill="${c.pale}"/><path d="${band(cut - 1, all)}" fill="${c.pale}" opacity=".5"/>${pumps}<path d="M${box.left} ${box.top}H${W - box.right}" stroke="${c.ink}" stroke-width="1.5"/>
      ${two ? line(series[1].p50, 1.6, true) : ""}${streams ? line(streams.series[0].p50, thick) : ""}${line(series[0].p50, thick)}
      ${edge < end ? `<path d="M${x(edge).toFixed(1)} ${box.top}V${H - box.bottom}" stroke="${c.ink}" stroke-dasharray="3 3"/><text x="${(x(edge) + 6).toFixed(1)}" y="${H - box.bottom - 8}" class="halo">Good to here, year ${tested.years}</text>` : ""}
      ${lows[0].map((l) => `<circle cx="${x(l.day).toFixed(1)}" cy="${y(l.p50).toFixed(1)}" r="${l.year === year ? 6 : plan.years > 15 ? 2 : 3}" fill="${l.year === year ? c.paper : c.water}" stroke="${l.year === year ? c.ink : "none"}" stroke-width="2"/>`).join("")}
      ${marks.map((k) => `<text x="${x((k - 0.5) * YEAR).toFixed(1)}" y="${H - 6}" text-anchor="middle"${k === year ? ' class="strong ink"' : ""}>${k}</text>`).join("")}<text x="0" y="${H - 6}">Year</text>
      ${tags.map((t) => `<text x="${W - box.right + 9}" y="${(t.y - 1).toFixed(1)}" class="${t.strong ? "strong" : ""}">${feetShort(t.v)} ft</text><text x="${W - box.right + 9}" y="${(t.y + 13).toFixed(1)}">${t.name}</text>`).join("")}`;
    const say = `Year ${year}: low point ${feet(low.p50)} ft down${ranged() ? ` (${range(low)})` : ""}${streams && year > 1 ? `, or ${feet(streams.lows[0][year - 1].p50)} ft with streams` : ""}.${low.back_ft === null ? "" : ` ${feet(Math.max(0, low.back_ft))} ft comes back before the next season.`}${two ? ` At ${mileWords(far_mi)}: ${feet(far.p50)} ft.` : ""}`;
    $(".yrs-read").textContent = say; slider.value = year; slider.setAttribute("aria-valuetext", say); slider.style.left = box.left - 8 + "px"; slider.style.width = W - box.left - box.right + 16 + "px"; svg.setAttribute("aria-label", `Feet of drop through ${plan.years} years. ${$(".yrs-say").textContent}`);
    $(".yrs-key").innerHTML = `<span><i class="k-pump"></i>Pump on</span><span><i class="k-line"></i>${mileWords(at_mi)} away, best estimate</span>${streams || ranged() ? '<span><i class="k-band"></i>Likely range there</span>' : ""}${two ? `<span><i class="k-line k-thin"></i>${mileWords(far_mi)} away</span>` : ""}<span><i class="k-dot"></i>Low point of each year</span>${off ? `<span class="k-note">The high end runs off the chart, to ${feet(high)} ft.</span>` : ""}`;
    const pumping = plan.all_year ? "all year" : `${plan.months} months a year from ${MONTHS[plan.from - 1]}`;
    $(".yrs-cap").innerHTML = caption(`The drop ${mileWords(at_mi)} from the well, pumping ${pumping} for ${plan.years === 1 ? "1 year" : `${plan.years} years`}. Gold marks the pump on. The blue line is the best estimate${streams || ranged() ? " and the pale band the likely range there" : ""}${streams ? "; the second blue line lets streams and springs feed the rock after year 1" : ""}${two ? `; the thin line is ${mileWords(far_mi)} away` : ""}. Point at the chart, or use the arrow keys on it, to read one year.`);
  }
  /** Every year as rows, for reading and copying. */
  function table() {
    if (!answer || !$("details").open) return; const { lows, plan, at_mi, far_mi, streams } = answer, two = at_mi !== far_mi;
    $("details div").innerHTML = `<table><thead><tr><th scope="col">Year</th><th scope="col">Low point ${mileWords(at_mi)} away, ft</th>${ranged() ? '<th scope="col">Likely range, ft</th>' : ""}${streams ? `<th scope="col">The same with water from streams, ft</th>` : ""}${plan.all_year ? "" : '<th scope="col">Comes back, ft</th>'}${two ? `<th scope="col">Low point ${mileWords(far_mi)} away, ft</th>` : ""}</tr></thead><tbody>${lows[0].map((l, i) => `<tr><th scope="row">${l.year}</th><td><b>${feetShort(l.p50)}</b></td>${ranged() ? `<td>${feetShort(l.p10)} to ${feetShort(l.p90)}</td>` : ""}${streams ? `<td>${feetShort(streams.lows[0][i].p50)}</td>` : ""}${plan.all_year ? "" : `<td>${feetShort(Math.max(0, l.back_ft))}</td>`}${two ? `<td>${feetShort(lows[1][i].p50)}</td>` : ""}</tr>`).join("")}</tbody></table>`;
  }

  const stop = store.subscribe((_, keys) => { if (keys.includes("deep")) begin(true); else if (keys.some((k) => ["result", "status", "checkMile", "site"].includes(k))) begin(false); }), watch = new ResizeObserver(draw); watch.observe(svg); begin(true);
  return { unmount() { stop(); watch.disconnect(); clearTimeout(wait); cancelAnimationFrame(frame); work = null; } };
}
