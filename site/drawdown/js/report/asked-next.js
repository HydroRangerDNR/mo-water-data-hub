// The four longer questions, each with one paragraph and one small drawing for the report. The numbers come from the same engine files the site screen uses.
// A question whose files are missing, or that has no answer here, is left out without a word. Nothing here is worked out twice.
import { getFile } from "../store.js";
import { riverName } from "../../engine/names.js";
import { feet, feetShort, whole, miles, mileWords, directionWord, safe, plural } from "../lib/format.js";
import { text, line, svg, INK, WATER, PALE, PUMP } from "./figures.js";
import { ringAt } from "./words.js";

const num = (v) => v.toFixed(1), rect = (x, y, w, h, fill, more = "") => `<rect x="${num(x)}" y="${num(y)}" width="${num(Math.max(0, w))}" height="${num(Math.max(0, h))}" fill="${fill}" ${more}/>`, edge = `stroke="${INK}" stroke-width="1.1"`;
const ft = (v) => (v < 0.01 ? "under 0.01 ft" : `${feet(v)} ft`), rest = () => new Promise((next) => setTimeout(next, 12));

// ---- Is that a big drop for this place? ---------------------------------------------------------------------------
/** The drop beside what the nearest measured well in the same aquifer does in a usual year. */
async function normal({ r, site, checkMile, deep }) {
  const [engine, index] = await Promise.all([import("../../engine/normal.js"), getFile("data/normal/index.json")]);
  const found = engine.nearestWells(index.wells, site.point, r.well.group, engine.isNorth(site)); if (!found.wells.length) return null;
  const well = found.wells.find((w) => +w.id.split("-")[1] === deep.normal_well) ?? found.wells[0], rows = engine.yearRows(await getFile(`data/normal/${well.id}.json`)), drop = ringAt(r, checkMile).p50, other = r.second_answer?.here?.p50 ?? null;
  const lay = engine.layDrop(well, rows, drop), where = engine.againstLowest(lay.past_low_ft), away = `${miles(well.dist_mi)} miles ${directionWord(well.direction)}`, low = Math.max(0, well.lowest - well.usual);
  const html = `At the ${safe(well.name)} well, ${away}, water in the same aquifer moves about <b>${ft(well.swing)}</b> in a usual year. This pumping would add <b>${ft(drop)}</b> at ${mileWords(checkMile)}${other !== null ? " by well tests" : ""}, ${engine.timesWords(lay.times)}${other !== null ? `, or ${ft(other)} by the USGS model's rock values` : ""}. A drop that size would leave the water there ${where === "at" ? "about as low as the lowest on record" : `${ft(Math.abs(lay.past_low_ft))} ${where} the lowest on record`}. The record covers ${whole(lay.years_all)} full years.`;
  const bars = [["Usual year", well.swing, WATER], ["This drop", drop, PUMP], ["Record low", low, PALE]];
  return { html, note: found.far ? `That well is far away. None in this aquifer is within ${engine.NEAR_MI} miles, so water here may behave differently.` : "", figure: ({ W, fs }) => {
    const top = fs * 3.4, H = fs * 13, most = Math.max(...bars.map((b) => b[1])) || 1, each = W / 3, wide = each * 0.5;
    return svg(W, H, bars.map(([name, v, fill], i) => text(i * each, fs * 1.1, name) + text(i * each, fs * 2.6, ft(v), { b: 1, size: fs * 1.1 }) + rect(i * each + 1, top, wide, Math.max(2, v / most * (H - top - 4)), fill, edge)).join("") + line(0, top, W, top, INK, 1.8), "Three lengths below the usual water level: a usual year, this drop, and the lowest on record.", fs);
  } };
}

// ---- How does that amount compare with the streams? ---------------------------------------------------------------
/** The pumping beside the flow of the stream gage that matters most here. */
async function streams({ r, site }) {
  const engine = await import("../../engine/streams-near.js"), index = await getFile("data/streams/index.json");
  const basins = await Promise.all(engine.basinsAround(index, site.point).map((code) => getFile(`data/streams/basin_${code}.json`))), shed = engine.watershedAt(basins, site.point), gage = shed ? engine.mainGage(engine.chooseGages(shed, index, site.point)) : null; if (!gage) return null;
  const amount = engine.gpdToCfs(r.scenario.rate_gpd), bars = [["This pumping", amount, PUMP], gage.low && ["Driest week in ten years", gage.low.cfs, WATER], gage.august && ["Usual August day", gage.august.middle, WATER]].filter(Boolean);
  const html = `${safe(engine.answerSentence(r.scenario.rate_gpd, gage))} ${r.stream ? `About ${whole(r.stream.share_pct)} percent of the pumping would come from ${safe(riverName(r.stream.name))} by day ${whole(r.stream.days)}.` : "This compares amounts. It does not say the stream loses that much."}`;
  return { html, figure: ({ W, fs }) => {
    const most = Math.max(...bars.map((b) => b[1])), tall = fs * 3.3;
    return svg(W, bars.length * tall + fs * 1.3, bars.map(([name, v, fill], i) => text(0, i * tall + fs * 1.05, `${name}: <tspan style="font-weight:680">${engine.flowText(v)}</tspan>`) + (v < 0.005 ? line(1, i * tall + fs * 1.45, 1, i * tall + fs * 2.5, INK, 1.4) + text(6, i * tall + fs * 2.3, "dry") : rect(1, i * tall + fs * 1.45, Math.max(2, v / most * (W - 3)), fs * 1.05, fill, edge))).join("") + text(0, bars.length * tall + fs * 0.9, "Cubic feet a second, one scale", { size: fs * 0.94 }), "The pumping and the stream's flows as bars on one scale.", fs);
  } };
}

// ---- What if it pumps for years? ----------------------------------------------------------------------------------
/** The low point of every year, for the plan the reader set on the site screen, or ten years all year round. */
async function years({ r, site, checkMile, deep, alive }) {
  const engine = await import("../../engine/years.js"), plan = engine.tidyPlan({ years: deep.years, months: deep.months, from: deep.start_month }), work = engine.followYears(r, site, plan, checkMile); let a = null;
  for (let began = performance.now(); ;) { const { value, done } = work.next(); if (done) { a = value; break; } if (performance.now() - began > 14) { await rest(); if (!alive()) return null; began = performance.now(); } }
  if (!a?.ok) return null; const said = engine.wordsFor(a), lows = a.lows[0], fed = a.streams?.lows?.[0] ?? null;
  const html = safe([`Pumping ${a.plan.all_year ? "all year" : `${plural(a.plan.months, "month")} of each year`} for ${plural(a.plan.years, "year")}:`, said.low[0].toLowerCase() + said.low.slice(1), said.going, said.back, said.wells, said.range].filter(Boolean).join(" "));
  return { html, note: said.tested, figure: ({ W, fs }) => {
    const top = fs * 1.9, H = fs * 13, foot = fs * 1.6, right = fs * (fed ? 7.2 : 4.6), most = Math.max(0.02, Math.min(Math.max(...lows.map((q) => q.p90)), Math.max(...lows.map((q) => q.p50)) * 3)) * 1.04, k = (H - top - foot) / most, each = (W - right) / lows.length, wide = Math.max(2, each * 0.66), every = lows.length > 12 ? 5 : lows.length > 6 ? 3 : 1;
    let s = text(0, fs, `Low point each year, ${mileWords(checkMile)} away`);
    lows.forEach((q, i) => { const x = i * each + (each - wide) / 2; s += rect(x, top, wide, Math.min(most, q.p90) * k, PALE) + (fed ? rect(x, top, wide, q.p50 * k, "#fff", edge) : "") + rect(x, top, wide, Math.max(1.2, (fed ? fed[i].p50 : q.p50) * k), PUMP, edge); if (i === 0 || i === lows.length - 1 || ((i + 1) % every === 0 && lows.length - 1 - i >= every * 0.7)) s += text(x + wide / 2, H - 3, i ? i + 1 : "Year 1", { a: i ? "middle" : "start" }); });
    const last = lows.at(-1), x = W - right + 6, yLow = Math.min(H - foot - (fed ? fs * 1.2 : 0), top + last.p50 * k + fs * 0.35), yFed = fed && Math.min(yLow - fs * 2.7, top + fed.at(-1).p50 * k + fs * 0.35);
    const ends = text(x, yLow, `${feetShort(last.p50)} ft`, { b: 1 }) + (fed ? text(x, yLow + fs * 1.15, "without") + text(x, yFed, `${feetShort(fed.at(-1).p50)} ft`, { b: 1 }) + text(x, yFed + fs * 1.15, "with streams") : "");
    return svg(W, H, s + line(0, top, W - right, top, INK, 1.8) + ends, "The low point of each year as bars hanging from the level before pumping. Pale: the high end of the range. White: without water from streams.", fs);
  } };
}

// ---- Would another spot pull less from the neighbors? -------------------------------------------------------------
/** Runs the comparison away from the page, so scrolling stays smooth. Fails where the browser has no workers; the page then does it itself. */
function inWorker(question, hear, alive) {
  return new Promise((done, fail) => {
    const worker = new Worker(new URL("../site/elsewhere-worker.js", import.meta.url), { type: "module" }), watch = setInterval(() => { if (!alive()) end(done); }, 300), end = (how) => { clearInterval(watch); worker.terminate(); how(); };
    worker.onmessage = ({ data }) => { if (data.ready) worker.postMessage(question); else if (data.done) end(done); else if (data.failed) end(fail); else hear(data); };
    worker.onerror = (event) => { event.preventDefault?.(); end(fail); };
  });
}
/** The same well tried at sixty spots around this one. It takes a while, so it only runs when it is wanted. */
async function elsewhere({ r, deep, alive }) {
  const [engine, words] = await Promise.all([import("../../engine/elsewhere.js"), import("../site/elsewhere-words.js")]), s = r.scenario, reach = engine.REACHES.includes(deep.reach) ? deep.reach : 5, rows = []; let here = null;
  const question = { well: { lat: s.lat, lon: s.lon, depth_ft: s.depth_ft, casing_ft: s.casing_ft, bedrock_ft: s.bedrock_ft, unit: s.unit }, ask: engine.askOf(s), reach_mi: reach }, hear = (part) => { if (part.here) here = part.here[0]; else if (part.row) rows.push(part.row); };
  await inWorker(question, hear, alive).catch(() => { rows.length = 0; return engine.tryAll(question, { get: getFile, tell: hear, pause: async () => { await rest(); return alive(); } }); });
  if (!alive() || !rows.length) return null;
  const sum = engine.sumUp(rows), shown = rows.filter((q) => q.drop && (sum.by_groups || q.verdict !== "no")), figure = shown.length < 3 ? null : ({ W, fs }) => {
    const all = [...shown.map((q) => ({ v: q.drop.p50 })), ...(here?.drop ? [{ v: here.drop.p50, own: true }] : [])].sort((a, b) => a.v - b.v), most = Math.max(...all.map((q) => q.v), 0.02), rad = fs * 0.36, k = (W - rad * 2 - 4) / most, placed = [];
    for (const q of all) { const x = rad + 2 + q.v * k; let y = 0; while (placed.some((p) => Math.hypot(p.x - x, p.y - y) < rad * 2)) y -= rad * 0.5; placed.push({ x, y, own: q.own }); }
    const tall = Math.min(fs * 9, -Math.min(...placed.map((p) => p.y))), base = tall + rad + fs * 1.8, squeeze = tall / (-Math.min(...placed.map((p) => p.y)) || 1), own = placed.find((p) => p.own);
    let g = text(0, fs, `Each dot is a spot tried${own ? "; gold is this one" : ""}`); for (const p of placed) g += `<circle cx="${num(p.x)}" cy="${num(base + p.y * squeeze)}" r="${num(rad)}" fill="${p.own ? PUMP : WATER}" stroke="${p.own ? INK : "#fff"}" stroke-width="${p.own ? 1.6 : 0.7}"/>`;
    g += line(0, base + rad + 2, W, base + rad + 2, INK, 1.5) + text(0, base + rad + fs * 1.4, "0 ft") + text(W, base + rad + fs * 1.4, ft(most), { a: "end" }); if (own) g += `<circle cx="${num(own.x)}" cy="${num(base + own.y * squeeze)}" r="${num(rad + 2)}" fill="${PUMP}" stroke="${INK}" stroke-width="1.8"/>` ;
    return svg(W, base + rad + fs * 1.9, g, "Drops at the hardest-hit neighbor for every spot tried.", fs);
  };
  return { html: words.answer(sum, here, reach, s.limit_ft), note: "Each spot has its own rock, well depth and neighbors. The spots compare numbers only; roads, land and permission are not looked at.", figure };
}

const QUESTIONS = [{ id: "normal", ask: "Is that a big drop for this place?", work: normal }, { id: "streams", ask: "How does that amount compare with the streams?", work: streams }, { id: "years", ask: "What if it pumps for years?", work: years }, { id: "elsewhere", ask: "Would another spot pull less from the neighbors?", work: elsewhere, slow: true }];
/**
 * Works through the questions one after the other and gives back those that have an answer.
 * have = answers already in hand; tell(list) hears about each new one; slow = also run the one that takes a while; alive() turns false when the well has changed.
 */
export async function askNext(given, { have = [], slow = false, tell = () => {} } = {}) {
  const out = [...have], place = (z) => QUESTIONS.findIndex((q) => q.id === z.id), inOrder = () => [...out].sort((a, b) => place(a) - place(b));
  for (const q of QUESTIONS) {
    if (out.some((z) => z.id === q.id) || (q.slow && !slow)) continue; if (!given.alive()) return null;
    try { const got = await q.work(given); out.push({ id: q.id, ask: q.ask, none: !got, ...got }); } catch (error) { console.info(`The report leaves out "${q.ask}"`, error.message); out.push({ id: q.id, none: true }); }
    if (given.alive()) tell(inOrder());
  }
  return given.alive() ? inOrder() : null;
}
