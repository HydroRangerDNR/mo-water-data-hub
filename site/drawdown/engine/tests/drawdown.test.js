import test from "node:test";
import assert from "node:assert/strict";
import { dropAt, drawdown, drawdownOverTime, makeField, fieldDropsForDraws, reachNeeded } from "../drawdown.js";
import { besselK0, theisW, erfc } from "../wellfunctions.js";
import { makeDraws } from "../ensemble.js";
import { near, close, upright } from "./helpers.js";

const aquifer = { T: 7661, S: 0.000517 }, leaky = { ...aquifer, leakance: 1e-6 };
const well = { x: 0, y: 0, gpm: 694.4 }, point = { x: 5280, y: 0 }, day = 180;
const alluvium = { T: 20000, S: 0.15 };

test("matches the saved answers in the DNR county workbook's Drawdown Calculator (Jasper County, central values)", () => {
  // Drawdown Calculator sheet: 500 gpm, 365 days, T 953, S 0.00016, leakance 4.1e-6. Cells C40, C43, C46 and C23.
  const a = { T: 953, S: 0.00016 }, w = { x: 0, y: 0, gpm: 500 };
  const at = (r, aq = a) => dropAt({ wells: [w], aquifer: aq, point: { x: r, y: 0 }, day: 365 });
  close(at(500), 79.40420469295937, 1e-6); close(at(2640), 52.66421894313972, 1e-6); close(at(26400), 16.277142741286422, 1e-6);
  const settled = dropAt({ wells: [w], aquifer: { ...a, leakance: 4.1e-6 }, point: { x: 2640, y: 0 }, day: 1e5 });
  close(settled, 30.396598716910546, 1e-6, "steady leaky (cell C23)");
});

test("superposition: two wells add up, and splitting a rate changes nothing", () => {
  const b = { x: 3000, y: 4000, gpm: 250 };
  for (const aq of [aquifer, leaky]) {
    const together = dropAt({ wells: [well, b], aquifer: aq, point, day });
    close(together, dropAt({ wells: [well], aquifer: aq, point, day }) + dropAt({ wells: [b], aquifer: aq, point, day }), 1e-13);
  }
  close(dropAt({ wells: [{ ...well, gpm: 1000 }], aquifer, point, day }), 10 * dropAt({ wells: [{ ...well, gpm: 100 }], aquifer, point, day }), 1e-13);
});

test("recovery: after the well stops the drop is W(u1) - W(u2), and it fades away", () => {
  const stopped = { ...well, stopDay: 180 }, u = (t) => 5280 ** 2 * aquifer.S / (4 * aquifer.T * t);
  const scale = 694.4 * 192.5 / (4 * Math.PI * aquifer.T);
  close(dropAt({ wells: [stopped], aquifer, point, day: 270 }), scale * (theisW(u(270)) - theisW(u(90))), 1e-13);
  const later = drawdownOverTime({ wells: [stopped], receptors: [point], aquifer, days: [0, 180, 200, 300, 1000, 20000] }).map((d) => d[0]);
  assert.equal(later[0], 0);
  for (let i = 2; i < later.length; i++) assert.ok(later[i] < later[i - 1]);
  assert.ok(later.at(-1) < 0.05);
});

test("seasonal pumping equals the same seasons entered as separate wells", () => {
  const seasons = [0, 1, 2].map((y) => ({ gpm: 800, startDay: 365 * y + 120, stopDay: 365 * y + 210 }));
  const one = dropAt({ wells: [{ x: 0, y: 0, periods: seasons }], aquifer: alluvium, point, day: 1000 });
  const three = dropAt({ wells: seasons.map((s) => ({ x: 0, y: 0, ...s })), aquifer: alluvium, point, day: 1000 });
  close(one, three, 1e-12);
  close(drawdown({ wells: [{ x: 0, y: 0, periods: seasons }], aquifer: alluvium, receptors: [point], day: 1000 }).drops[0], one, 1e-7);
  assert.equal(dropAt({ wells: [{ ...well, startDay: 200 }], aquifer, point, day: 150 }), 0);
});

test("river: zero drop everywhere on the line, less drop on the near side, nothing across", () => {
  const boundaries = [upright("river", 2000)], wells = [well];
  for (const aq of [alluvium, { ...alluvium, leakance: 1e-4 }]) {
    for (const y of [-5000, 0, 300, 9000]) near(dropAt({ wells, aquifer: aq, boundaries, point: { x: 2000, y }, day }), 0, 1e-12);
    const near1 = { x: -1000, y: 500 };
    assert.ok(dropAt({ wells, aquifer: aq, boundaries, point: near1, day }) < dropAt({ wells, aquifer: aq, point: near1, day }));
  }
  const across = drawdown({ wells, aquifer: alluvium, boundaries, receptors: [{ x: 2500, y: 0 }, { x: 0, y: 900 }], day });
  assert.deepEqual(across.sides, ["across_river", "same"]);
  assert.equal(across.drops[0], 0);
  // Long-time answer beside a river: Q/(2 pi T) ln(image distance / distance).
  close(dropAt({ wells, aquifer: alluvium, boundaries, point: { x: -1000, y: 0 }, day: 1e9 }),
    694.4 * 192.5 / (2 * Math.PI * 20000) * Math.log(5000 / 1000), 1e-6);
});

test("wall: no slope in the water level across the line, and exactly double the open-aquifer drop on it", () => {
  const boundaries = [upright("wall", 2000)], wells = [well];
  for (const y of [-3000, 0, 700]) {
    const at = (x) => dropAt({ wells, aquifer: alluvium, boundaries, point: { x, y }, day });
    close(at(2000), 2 * dropAt({ wells, aquifer: alluvium, point: { x: 2000, y }, day }), 1e-12);
    // The slope just inside the wall shrinks in step with the distance to it, so it is zero at the wall.
    const slope = (gap) => (at(2000 - gap) - at(2000)) / gap;
    near(slope(1), 0, 1e-6); close(slope(10) / slope(1), 10, 0.02);
  }
  assert.equal(drawdown({ wells, aquifer: alluvium, boundaries, receptors: [{ x: 2100, y: 0 }], day }).sides[0], "beyond_wall");
});

/**
 * An answer for a strip that uses no image wells: a sum of standing waves across the valley (separation of variables).
 * left and right: "wall" or "river" at x = 0 and x = w. Each wave: Q/(T w) x f(c) f(x) x [integral over time in closed form].
 */
function stripByWaves({ gpm, T, S, w, c, x, y, day: t, left, right }) {
  const D = T / S, root = Math.sqrt(4 * D * t), a = Math.abs(y);
  const inTime = (k) => (k === 0 ? Math.sqrt(D * t / Math.PI) * Math.exp(-y * y / (4 * D * t)) - a / 2 * erfc(a / root)
    : (Math.exp(-k * a) * erfc(a / root - k * root / 2) - Math.exp(k * a) * erfc(a / root + k * root / 2)) / (4 * k));
  const shape = left === "wall" ? Math.cos : Math.sin, half = left === right ? 0 : 0.5;
  let sum = 0;
  for (let n = 0; n < 4000; n++) {
    const k = (n + half) * Math.PI / w;
    if (k === 0 && left === "river") continue;
    if (k * a > 40) break;
    sum += (k === 0 ? 1 : 2) * shape(k * c) * shape(k * x) * inTime(k);
  }
  return gpm * 192.5 / (T * w) * sum;
}

test("strip valleys agree with a separate wave-sum answer, from 1 image to over a thousand", () => {
  const w = 5280, c = 1500, cases = [[0.15, 180], [0.01, 365], [0.0002, 365], [0.0001, 3650]];
  let most = 0;
  for (const [left, right] of [["wall", "wall"], ["river", "wall"], ["wall", "river"], ["river", "river"]]) {
    for (const [S, t] of cases) for (const [x, y] of [[1000, 2640], [5000, 5280], [3000, 600]]) {
      const expected = stripByWaves({ gpm: 500, T: 5000, S, w, c, x, y, day: t, left, right });
      const input = { wells: [{ x: c, y: 0, gpm: 500 }], aquifer: { T: 5000, S }, boundaries: [upright(left, 0), upright(right, w)], day: t };
      near(dropAt({ ...input, point: { x, y } }), expected, 1e-7 + 1e-8 * expected, `${left}-${right} S ${S} day ${t}`);
      const fast = drawdown({ ...input, receptors: [{ x, y }] });
      near(fast.drops[0], expected, 2e-5, "fast"); most = Math.max(most, fast.images); assert.ok(fast.converged);
    }
  }
  assert.ok(most > 1000, `expected a case with over 1,000 images, got ${most}`);
});

test("strip convergence: twice the image distance changes nothing that matters", () => {
  const input = { wells: [well], receptors: [{ x: 1000, y: 5000 }, { x: -2000, y: -300 }], boundaries: [upright("wall", -2640), upright("wall", 2640)] };
  const aq = { T: 5000, S: 0.0005, leakance: 0 }, reach = reachNeeded([aq], 365);
  const once = fieldDropsForDraws(makeField({ ...input, reachFt: reach }), [aq], 365);
  const twice = fieldDropsForDraws(makeField({ ...input, reachFt: 2 * reach }), [aq], 365);
  once.forEach((v, i) => near(v, twice[i], 1e-6));
});

test("a river inside a walled valley cuts it in two: only the well's own side counts", () => {
  const wells = [{ x: 0, y: 0, gpm: 500 }], points = [{ x: -900, y: 700 }, { x: 400, y: 0 }];
  const valley = [upright("wall", -3000), upright("river", 1000), upright("wall", 4000)];
  const all = drawdown({ wells, receptors: points, aquifer: alluvium, boundaries: valley, day });
  const half = drawdown({ wells, receptors: points, aquifer: alluvium, boundaries: valley.slice(0, 2), day });
  assert.deepEqual([...all.drops], [...half.drops]);
  near(dropAt({ wells, aquifer: alluvium, boundaries: valley, point: { x: 1000, y: 400 }, day }), 0, 1e-12);
  // A second well across the river lowers its own side only.
  const both = drawdown({ wells: [...wells, { x: 2000, y: 0, gpm: 500 }], receptors: [points[0], { x: 2500, y: 0 }], aquifer: alluvium, boundaries: valley, day });
  close(both.drops[0], all.drops[0], 1e-12); assert.ok(both.drops[1] > 1); assert.equal(both.sides[1], "across_river");
});

test("a river and a wall meeting at a corner: zero on the river, no slope across the wall", () => {
  const boundaries = [upright("river", 1500), { kind: "wall", x: 0, y: -2000, bearing_deg: 90 }], wells = [well];
  near(dropAt({ wells, aquifer: alluvium, boundaries, point: { x: 1500, y: 100 }, day }), 0, 1e-12);
  const at = (y) => dropAt({ wells, aquifer: alluvium, boundaries, point: { x: -800, y }, day });
  near((at(-1999) - at(-2000)), 0, 1e-6);
});

test("lines may be given either way round, turned to any bearing, and slightly out of line", () => {
  const turnBy = (deg) => (p) => { const a = -deg * Math.PI / 180; return { x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) }; };
  const base = dropAt({ wells: [well], aquifer: alluvium, boundaries: [upright("river", 1500), upright("wall", -3780)], point: { x: -900, y: 400 }, day });
  for (const deg of [30, 90, 215]) {
    const t = turnBy(deg), r = t({ x: 1500, y: 0 }), w = t({ x: -3780, y: 50 });
    const boundaries = [{ kind: "river", ...r, bearing_deg: deg }, { kind: "wall", ...w, bearing_deg: deg + 180 }];
    close(dropAt({ wells: [well], aquifer: alluvium, boundaries, point: t({ x: -900, y: 400 }), day }), base, 1e-10);
  }
  const tilted = drawdown({ wells: [well], aquifer: alluvium, day, receptors: [{ x: -900, y: 400 }],
    boundaries: [{ kind: "river", x: 1500, y: 0, bearing_deg: 0 }, { kind: "wall", x: -3780, y: 0, bearing_deg: 8 }] });
  assert.equal(tilted.notes.length, 1); near(tilted.drops[0], base, 0.1);
  const odd = drawdown({ wells: [well], aquifer: alluvium, day, receptors: [{ x: -900, y: 400 }],
    boundaries: [{ kind: "river", x: 1500, y: 0, bearing_deg: 0 }, { kind: "wall", x: -3780, y: 0, bearing_deg: 45 }] });
  assert.match(odd.notes[0], /left out/);
});

test("fast path stays within its proven bound (1.7e-8 in W per well or image) of the direct sum", () => {
  const draws = makeDraws({ T: { p10: 100, p50: 3000, p90: 60000 }, S: { p10: 1e-5, p50: 1e-3, p90: 0.2 }, leakance: { p10: 1e-9, p50: 1e-6, p90: 1e-3 }, count: 60 });
  const receptors = Array.from({ length: 40 }, (_, i) => ({ x: 2 * 1.28 ** i, y: i }));
  for (const boundaries of [[], [upright("wall", 90000)]]) for (const on of [0, 1]) {
    const set = draws.map((d) => ({ ...d, leakance: d.leakance * on }));
    const field = makeField({ wells: [well], receptors, boundaries, reachFt: reachNeeded(set, day) });
    const fast = fieldDropsForDraws(field, set, day);
    set.forEach((aq, d) => receptors.forEach((p, i) => {
      if (p.x > 90000) return;
      const scale = 694.4 * 192.5 / (4 * Math.PI * aq.T);
      near(fast[i * set.length + d] / scale, dropAt({ wells: [well], aquifer: aq, boundaries, point: p, day }) / scale, 2 * 1.7e-8);
    }));
  }
});

test("long pumping with leakage settles at Q/(2 pi T) K0(r/B)", () => {
  close(dropAt({ wells: [well], aquifer: leaky, point, day: 1e6 }), 694.4 * 192.5 / (2 * Math.PI * 7661) * besselK0(5280 * Math.sqrt(1e-6 / 7661)), 1e-10);
});

test("impossible inputs stop with a message", () => {
  for (const bad of [{ T: 0, S: 0.1 }, { T: 100, S: -1 }, { T: 100, S: 0.1, leakance: -1 }, { T: NaN, S: 0.1 }]) {
    assert.throws(() => dropAt({ wells: [well], aquifer: bad, point, day }), RangeError);
  }
  assert.throws(() => dropAt({ wells: [{ x: 0, y: 0 }], aquifer, point, day }), RangeError);
  assert.throws(() => dropAt({ wells: [well], aquifer, point, day: 0 }), RangeError);
  assert.throws(() => dropAt({ wells: [well], aquifer, point, day, boundaries: [{ kind: "lake", x: 0, y: 0, bearing_deg: 0 }] }), RangeError);
});
