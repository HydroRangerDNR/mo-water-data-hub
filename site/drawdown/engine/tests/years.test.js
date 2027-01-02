// Tests for the multi-year answer: node --test engine/tests/years.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadSite, placeAlong } from "../site.js";
import { assess } from "../assess.js";
import { makeDraws, percentile } from "../ensemble.js";
import { dropAt } from "../drawdown.js";
import { yearsAnswer, followYears, wordsFor, seasonDays, tidyPlan, STREAM_FED } from "../years.js";

const app = new URL("../../", import.meta.url).pathname, get = (path) => JSON.parse(readFileSync(app + path)), sites = get("engine/tests/assess_sites.json").sites, loaded = new Map();
const siteOf = (id) => { const s = sites.find((x) => x.id === id); if (!loaded.has(id)) loaded.set(id, loadSite(s, { radius_mi: 5, get })); return loaded.get(id).then((site) => [s, site]); };
const six = (v) => (Math.abs(v) < 1e-6 ? 0 : +v.toPrecision(6)), near = (a, b, share) => Math.abs(a - b) <= share * Math.abs(b);      // the main tool gives six digits

test("one year, all 12 months, is the main tool's number for 365 days at every place and method", async () => {
  const codes = new Set();
  for (const { id } of sites) {
    const [s, site] = await siteOf(id), main = assess({ ...s, days: 365 }, site), a = yearsAnswer(main, site, { years: 1, months: 12 }), mile = main.rings.find((r) => r.mi === 1), five = main.rings.find((r) => r.mi === 5), [one] = a.lows[0], [far] = a.lows[1];
    for (const p of ["p10", "p50", "p90"]) { assert.equal(six(one[p]), mile[p], `${id} ${p} at 1 mile`); assert.equal(six(far[p]), five[p], `${id} ${p} at 5 miles`); }
    assert.equal(a.neighbors.first, main.counts.over_limit_p50, id); assert.equal(a.neighbors.counted, main.counts.reached, id); codes.add(main.method.code);
  }
  assert.equal(codes.size, 11);
});

test("the first season of any plan is the main tool's number for that many days, with a second well too", async () => {
  for (const [id, months, from] of [["vernon", 5, 5], ["st_joseph", 3, 6], ["sikeston", 1, 7], ["buried_valley", 8, 11], ["rolla", 6, 4]]) {
    const [s, site] = await siteOf(id), others = [{ ...placeAlong(s, 2, 45), rate_gpd: 300000 }], days = seasonDays(from, months), main = assess({ ...s, days, others }, site), a = yearsAnswer(main, site, { years: 6, months, from });
    const mile = main.rings.find((r) => r.mi === 1), at_end = a.series[0].p50[a.days.indexOf(days)]; assert.equal(a.plan.season, days); assert.equal(six(at_end), mile.p50, id); assert.equal(a.neighbors.first, main.counts.over_limit_p50, id);
  }
});

test("a two-year season adds up by hand: three steps of the plain formula", async () => {
  const [s, site] = await siteOf("vernon"), main = assess({ ...s, days: 153 }, site), a = yearsAnswer(main, site, { years: 2, months: 5, from: 5 }), long = main.values, gpm = s.rate_gpd / 1440, point = { x: 5280, y: 0 };
  const at365 = assess({ ...s, days: 365 }, site).values, now = makeDraws({ T: long.T, S: long.S, leakance: long.leakance }), old = makeDraws({ T: at365.T, S: at365.S, leakance: at365.leakance }), step = (draw, day) => dropAt({ wells: [{ x: 0, y: 0, gpm }], aquifer: draw, point, day });
  // Second season's end = this season's step (153 days old) + last year's start (518 days old) - last year's stop (365 days old).
  const hand = Float64Array.from(now, (d, i) => step(d, 153) + step(old[i], 518) - step(old[i], 365)).sort(); for (const [p, share] of [["p10", 0.1], ["p50", 0.5], ["p90", 0.9]]) assert.ok(near(a.lows[0][1][p], percentile(hand, share), 2e-4), `${p}: ${a.lows[0][1][p]} against ${percentile(hand, share)}`);
  // Just before the second season = last year's start (365 days old) - last year's stop (212 days old).
  const rest = Float64Array.from(old, (d) => step(d, 365) - step(d, 212)).sort(), before = a.lows[0][0].before_next_ft; assert.ok(Math.abs(before - percentile(rest, 0.5)) < 1e-3 + 2e-3 * before, `before the next season: ${before} against ${percentile(rest, 0.5)}`);
});

test("while the pump runs the water level only falls, and in the months off it only rises near the well", async () => {
  for (const { id } of sites) {
    const [s, site] = await siteOf(id), a = yearsAnswer(assess(s, site), site, { years: 3, months: 6, from: 5 }), list = a.series[0].p50, { season } = a.plan;
    a.days.forEach((day, i) => { const into = day % 365; if (i && into > 0 && into <= season && Math.floor(day / 365) === Math.floor(a.days[i - 1] / 365)) assert.ok(list[i] >= list[i - 1] * 0.98 - 0.002, `${id} day ${day}: ${list[i - 1]} then ${list[i]}`); });
  }
});

test("water comes back in the months off, and never above where it started", async () => {
  for (const id of ["vernon", "springfield", "rolla", "sikeston", "st_joseph", "buried_valley", "farmington"]) {
    const [s, site] = await siteOf(id), main = assess({ ...s, days: 180 }, site), part = yearsAnswer(main, site, { years: 8, months: 4, from: 6 }), all = yearsAnswer(main, site, { years: 8, months: 12 });
    part.lows[0].forEach((l, k) => { assert.ok(l.before_next_ft >= 0 && l.before_next_ft <= l.p50 * 1.0001, `${id} year ${k + 1}`); assert.ok(l.p50 <= all.lows[0][k].p50 * 1.0001, `${id}: part of the year drops no more than all year`); if (k) assert.ok(l.p50 >= part.lows[0][k - 1].p50 * 0.9999, `${id}: no year is shallower than the one before`); });
    for (const list of [part.series[0].p50, part.series[1].p50]) assert.ok(list.every((v) => v >= 0));
  }
});

test("leakage and a river stop the drop; without them it keeps falling, and the words say so", async () => {
  const words = async (id, plan, extra = {}) => { const [s, site] = await siteOf(id), a = yearsAnswer(assess({ ...s, ...extra }, site), site, plan); return [a, wordsFor(a)]; };
  const [leaky, w1] = await words("vernon", { years: 20 }); assert.equal(leaky.holds, "leakage"); assert.match(w1.going, /leveled off/); assert.ok(near(leaky.lows[0][19].p50, leaky.heading[0].end_ft, 0.02)); assert.ok(leaky.sealed.p50 > leaky.lows[0][19].p50);
  const [river, w2] = await words("st_joseph", { years: 10 }); assert.equal(river.holds, "river"); assert.match(w2.going, /Missouri River gives/); assert.ok(river.made_up > 0.95);
  const [open, w3] = await words("sikeston", { years: 10 }); assert.equal(open.holds, null); assert.match(w3.going, /keeps falling.*Nothing in this method stops it/); assert.ok(open.lows[0].every((l, k, all) => !k || l.p50 > all[k - 1].p50));
  const [dry] = await words("st_joseph", { years: 10 }, { river: "off" }); assert.equal(dry.holds, null); assert.ok(dry.lows[0][9].p50 > river.lows[0][9].p50);
  const [seep] = await words("farmington", { years: 10 }); assert.equal(seep.holds, null, "leakage too small to matter is not called a stop");
});

test("where the best estimate reaches the bottom of the aquifer, the words say so and not that it keeps falling", async () => {
  // River sand in Scott County: the low point stands still at 57 feet, the bottom of the sand, from year 8.
  const spot = { lat: 37.1, lon: -89.6, depth_ft: 69, rate_gpd: 1e6, days: 180, limit_ft: 10 }, site = await loadSite(spot, { radius_mi: 5, get }), main = assess(spot, site), words = (plan) => { const a = yearsAnswer(main, site, plan); return [a, wordsFor(a)]; };
  const [deep, w1] = words({ years: 10 }), lows = deep.lows[0].map((l) => l.p50), first = lows.findIndex((v) => v === lows[9]) + 1; assert.ok(first > 1 && first < 10); assert.equal(deep.bottom_year, first);
  assert.equal(w1.going, `By year ${first} the low point is at the bottom of the aquifer, so it falls no further.`); assert.equal(w1.bottom, "", "the high end is not said on top of it");
  const [early, w2] = words({ years: 3 }); assert.equal(early.bottom_year, null); assert.match(w2.going, /keeps falling/); assert.match(w2.bottom, /^At the high end/);
});

test("where Ozark rock is at the surface, streams can only make later years smaller, and year 1 stays the main answer", async () => {
  for (const id of ["rolla", "west_plains"]) for (const plan of [{ years: 10 }, { years: 10, months: 5 }]) {
    const [s, site] = await siteOf(id), a = yearsAnswer(assess(s, site), site, plan); assert.ok(a.streams, id); assert.equal(a.tested.years, 1);
    a.streams.lows[0].forEach((l, k) => { if (k) assert.ok(l.p50 < a.lows[0][k].p50, `${id} year ${k + 1}`); else assert.ok(near(l.p50, a.lows[0][0].p50, 1e-9), id); }); assert.ok(a.neighbors.last_low <= a.neighbors.last);
  }
  assert.ok(STREAM_FED.p10 < STREAM_FED.p50 && STREAM_FED.p50 < STREAM_FED.p90);
});

test("thinning, the bottom of the aquifer, and a well that cannot be worked out", async () => {
  const [s, site] = await siteOf("livingston_drift"), a = yearsAnswer(assess(s, site), site, { years: 30 }), most = assess(s, site).well.most_it_can_fall_ft; assert.ok(a.series[0].p90.every((v) => v <= most + 0.51));
  const none = yearsAnswer(assess({ ...s, depth_ft: 0 }, site), site, { years: 3 }); assert.equal(none.ok, false); assert.ok(none.why.length > 10);
});

test("odd settings are brought inside the limits", () => {
  assert.deepEqual(tidyPlan({}), { years: 10, months: 12, from: 5, season: 365, all_year: true }); assert.equal(tidyPlan({ years: 99 }).years, 30); assert.equal(tidyPlan({ years: 0, months: 0 }).months, 1); assert.equal(tidyPlan({ years: null }).years, 10); assert.equal(seasonDays(5, 5), 153); assert.equal(seasonDays(11, 4), 120);
});

test("moving a control is quick once the well is known, and no piece of work holds the screen", async (t) => {
  const used = () => { const c = process.cpuUsage(); return (c.user + c.system) / 1000; }, chart = [], pieces = [];
  for (const id of ["vernon", "st_joseph", "sikeston", "rolla"]) {
    const [s, site] = await siteOf(id), main = assess({ ...s, days: 365 }, site); yearsAnswer(main, site, { years: 30, months: 6 });
    for (const plan of [{ years: 10, months: 5 }, { years: 11, months: 5 }, { years: 12, months: 6 }, { years: 30, months: 6 }, { years: 10, months: 12 }]) { const work = followYears(main, site, plan), from = used(); let shown = null; for (;;) { const before = used(), { value, done } = work.next(); pieces.push(used() - before); if (value?.answer && shown === null) shown = used() - from; if (done) break; } chart.push(shown); }
  }
  chart.sort((a, b) => a - b); pieces.sort((a, b) => a - b); t.diagnostic(`chart ready after ${chart[chart.length >> 1].toFixed(0)} ms (middle), ${chart.at(-1).toFixed(0)} ms (slowest); longest piece ${pieces.at(-1).toFixed(0)} ms`);
  assert.ok(chart[chart.length >> 1] < 60, `chart ${chart[chart.length >> 1]} ms`); assert.ok(pieces[Math.floor(pieces.length * 0.9)] < 40, `nine in ten pieces of work are short: ${pieces[Math.floor(pieces.length * 0.9)]} ms`);
});
