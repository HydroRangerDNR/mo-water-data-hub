import test from "node:test";
import assert from "node:assert/strict";
import { makeDraws, runEnsemble, summarize, sensitivity, percentile, evenScores, normalPoint } from "../ensemble.js";
import { largestRate, radiusWhereDropIs, radiusAlong } from "../solve.js";
import { dropAt } from "../drawdown.js";
import { thinnedDrop } from "../thinning.js";
import { near, close, upright, processorMs } from "./helpers.js";

const T = { p10: 2000, p50: 7661, p90: 15000 }, S = { p10: 1e-4, p50: 5e-4, p90: 3e-3 }, leakance = { p10: 1e-7, p50: 1e-6, p90: 5e-6 };
const well = { x: 0, y: 0, gpm: 694.4 }, day = 180;
const receptors = Array.from({ length: 400 }, (_, i) => ({ x: Math.cos(i) * (300 + 60 * i), y: Math.sin(i) * (300 + 60 * i) }));

test("draws: the 400 values give back the percentiles they were made from, and do not move together", () => {
  const draws = makeDraws({ T, S, leakance });
  for (const [key, range] of Object.entries({ T, S, leakance })) {
    const sorted = draws.map((d) => d[key]).sort((a, b) => a - b);
    for (const [share, want] of [[0.1, range.p10], [0.5, range.p50], [0.9, range.p90]]) close(percentile(sorted, share), want, 2e-3, `${key} ${share}`);
  }
  const [a, b, c] = evenScores(), dot = (p, q) => Math.abs(p.reduce((s, z, i) => s + z * q[i], 0) / 400);
  for (const pair of [[a, b], [a, c], [b, c]]) assert.ok(dot(...pair) < 0.1);
});

test("draws: the same every run; switching leakage on does not change T or S; a site value stays fixed", () => {
  assert.deepEqual(makeDraws({ T, S, leakance }), makeDraws({ T, S, leakance }));
  makeDraws({ T, S, leakance }).forEach((d, i) => { const e = makeDraws({ T, S })[i]; assert.equal(d.T, e.T); assert.equal(d.S, e.S); assert.equal(e.leakance, 0); });
  assert.ok(makeDraws({ T: { p10: 5000, p50: 5000, p90: 5000 }, S }).every((d) => d.T === 5000));
  assert.throws(() => makeDraws({ T: { p10: 5, p50: 4, p90: 6 }, S }));
  near(normalPoint(0.975), 1.959963984540054, 1e-12); near(normalPoint(0.001), -3.090232306167813, 1e-11);
});

test("ensemble percentiles match running every draw one by one", () => {
  const draws = makeDraws({ T, S, leakance }), boundaries = [upright("river", 9000)], point = { x: -4000, y: 2000 };
  const run = runEnsemble({ wells: [well], receptors: [point], boundaries, draws, day, limit_ft: 5 });
  const direct = draws.map((aquifer) => dropAt({ wells: [well], aquifer, boundaries, point, day })).sort((a, b) => a - b);
  close(run.p10[0], percentile(direct, 0.1), 1e-6); close(run.p50[0], percentile(direct, 0.5), 1e-6); close(run.p90[0], percentile(direct, 0.9), 1e-6);
  assert.equal(run.chanceOver[0], direct.filter((d) => d > 5).length / 400);
});

test("400 draws are enough: percentiles hold within 4 percent of 20,000 draws", () => {
  const some = receptors.filter((_, i) => i % 40 === 0), few = runEnsemble({ wells: [well], receptors: some, draws: makeDraws({ T, S, leakance }), day });
  const many = runEnsemble({ wells: [well], receptors: some, draws: makeDraws({ T, S, leakance, count: 20000, seed: 7 }), day });
  some.forEach((_, i) => { for (const p of ["p10", "p50", "p90"]) close(few[p][i], many[p][i], 0.04, `${p} at receptor ${i}`); });
});

test("rate slider: scaling the saved result equals running again, with and without thinning", () => {
  const draws = makeDraws({ T, S: { p10: 0.05, p50: 0.12, p90: 0.2 } }), some = receptors.slice(0, 20);
  for (const thickness_ft of [null, 60]) {
    const base = runEnsemble({ wells: [well], receptors: some, draws, day, limit_ft: 8, thickness_ft });
    const again = runEnsemble({ wells: [{ ...well, gpm: 2.5 * well.gpm }], receptors: some, draws, day, limit_ft: 8, thickness_ft });
    const scaled = summarize({ sorted: base.sorted, nDraws: 400, factor: 2.5, limit_ft: 8, thickness_ft });
    some.forEach((_, i) => { for (const k of ["p10", "p50", "p90"]) close(scaled[k][i], again[k][i], 1e-12); near(scaled.chanceOver[i], again.chanceOver[i], 1e-12); });
  }
});

test("draws that run the aquifer dry are counted, not dropped", () => {
  const run = runEnsemble({ wells: [{ ...well, gpm: 3000 }], receptors: [{ x: 20, y: 0 }], draws: makeDraws({ T, S: { p10: 0.05, p50: 0.12, p90: 0.2 } }), day, limit_ft: 10, thickness_ft: 50 });
  assert.ok(run.chanceDry[0] > 0.5); assert.equal(run.p90[0], 50); assert.ok(run.chanceOver[0] >= run.chanceDry[0]);
});

test("sensitivity: one input at a time, largest swing first", () => {
  const wells = [well], point = { x: 5280, y: 0 }, list = sensitivity({ wells, point, day, T, S, leakance });
  assert.equal(list.length, 3); assert.ok(list[0].high_ft - list[0].low_ft >= list[2].high_ft - list[2].low_ft);
  const t = list.find((x) => x.input === "T");
  close(t.at_p10_ft, dropAt({ wells, point, day, aquifer: { T: 2000, S: 5e-4, leakance: 1e-6 } }), 1e-13);
});

test("largest rate: pumping exactly that much puts the first neighbor exactly at the limit", () => {
  const some = [{ x: 3000, y: 0 }, { x: -1500, y: 1500 }, { x: 0, y: 8000 }], other = { x: -5000, y: 0, gpm: 200 };
  for (const [aquifer, thickness_ft] of [[{ T: 7661, S: 5e-4, leakance: 1e-6 }, null], [{ T: 6000, S: 0.12 }, 50]]) {
    const ask = { wells: [well, other], receptors: some, aquifer, day, limit_ft: 10, thickness_ft }, r = largestRate(ask);
    const drops = some.map((point) => { const s = dropAt({ wells: [{ ...well, gpm: r.gpm }, other], aquifer, point, day }); return thickness_ft ? thinnedDrop(s, thickness_ft).drop_ft : s; });
    near(drops[r.controlling], 10, 1e-5); assert.equal(Math.max(...drops), drops[r.controlling]);
  }
  const over = largestRate({ wells: [well, { ...other, gpm: 90000 }], receptors: some, aquifer: { T: 7661, S: 5e-4 }, day, limit_ft: 10 });
  assert.equal(over.gpm, 0); assert.ok(over.alreadyOver.length > 0);
  assert.equal(largestRate({ wells: [well], receptors: [{ x: 9000, y: 0 }], boundaries: [upright("river", 5000)], aquifer: { T: 7661, S: 0.1 }, day, limit_ft: 1 }).gpm, null);
});

test("radius: the drop at the answer is the drop asked for; rings stop at a river", () => {
  const aquifer = { T: 7661, S: 5e-4, leakance: 1e-6 };
  const r = radiusWhereDropIs({ well, aquifer, day, drop_ft: 5 });
  close(dropAt({ wells: [well], aquifer, point: { x: r, y: 0 }, day }), 5, 1e-10);
  assert.equal(radiusWhereDropIs({ well: { gpm: 0.001 }, aquifer, day, drop_ft: 5 }), 0);
  for (const p of radiusAlong({ wells: [well], aquifer, day, bearings_deg: [0, 77, 200], drop_ft: 5 })) { close(p.distance_ft, r, 1e-5); assert.equal(p.stoppedBy, null); }
  const sides = radiusAlong({ wells: [well], aquifer: { T: 20000, S: 0.15 }, day, boundaries: [upright("wall", 700)], bearings_deg: [90, 270], drop_ft: 1 });
  assert.equal(sides[0].stoppedBy, "wall"); near(sides[0].distance_ft, 700, 0.01); assert.equal(sides[1].stoppedBy, null);
});

test("speed: 400 draws x 400 wells in under 150 ms of processor time", (t) => {
  const plain = makeDraws({ T, S }), leaky = makeDraws({ T, S, leakance }), valley = [upright("wall", -30000), upright("river", 26000)];
  const jobs = { "open aquifer": [plain, []], "with leakage": [leaky, []], "river and wall": [plain, valley] };
  for (const [name, [draws, boundaries]] of Object.entries(jobs)) {
    const ms = processorMs(() => runEnsemble({ wells: [well], receptors, draws, boundaries, day, limit_ft: 10 }));
    t.diagnostic(`${name}: ${ms.toFixed(1)} ms`);
    assert.ok(ms < 150, `${name} took ${ms} ms`);
  }
  const base = runEnsemble({ wells: [well], receptors, draws: plain, day });
  const ms = processorMs(() => summarize({ sorted: base.sorted, nDraws: 400, factor: 1.7, limit_ft: 10 }));
  t.diagnostic(`rate slider alone: ${ms.toFixed(2)} ms`); assert.ok(ms < 10);
});
