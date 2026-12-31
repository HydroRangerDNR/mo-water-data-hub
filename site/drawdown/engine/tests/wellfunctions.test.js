import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { theisW, leakyW, leakyByIntegration, besselK0, besselK1, erfc, erfcx } from "../wellfunctions.js";
import { THEIS, THEIS_POWERS, LEAKY, LEAKY_BETA } from "./published_tables.js";
import { near, close } from "./helpers.js";

const scipy = JSON.parse(readFileSync(new URL("./scipy_reference.json", import.meta.url)));

test("W(u) matches 54 published values (Ferris and others 1962; Lohman 1972) to the last printed digit", () => {
  for (const [n, ...row] of THEIS) row.forEach((w, i) => {
    const lastDigit = w < 0.01 ? 1e-6 : w < 0.1 ? 1e-5 : 1e-4;
    near(theisW(n * THEIS_POWERS[i]), w, 1.01 * lastDigit, `W(${n} x ${THEIS_POWERS[i]})`);
  });
});

test("leaky W(u, r/B) matches 84 published values (Hantush 1961, in Reed 1980): 82 within one unit of the last printed digit, 2 table slips", () => {
  let checked = 0;
  const offByMore = [];
  for (const [u, ...row] of LEAKY) row.forEach((w, i) => {
    if (w === null) return;
    const ours = leakyW(u, LEAKY_BETA[i]);
    near(ours, w, 2.3e-4, `W(${u}, ${LEAKY_BETA[i]})`);
    if (Math.abs(ours - w) > 1.01e-4) offByMore.push([u, LEAKY_BETA[i]]);
    checked++;
  });
  assert.equal(checked, 84);
  // The table prints 11.8153 and 2.9523 for these two. The series, direct integration and SciPy all give 11.81542 and 2.95252.
  assert.deepEqual(offByMore, [[1e-6, 0.003], [3e-2, 0.03]]);
  close(leakyByIntegration(1e-6, 0.003), 11.815418129, 1e-9); close(leakyByIntegration(0.03, 0.03), 2.952519437, 1e-9);
});

test("every special function agrees with SciPy", () => {
  for (const [u, b, w] of scipy.leaky_u_beta_W) close(leakyW(u, b), w, 1e-10, `leaky ${u} ${b}`);
  for (const [u, w] of scipy.theis_u_W) close(theisW(u), w, 1e-13, `Theis ${u}`);
  for (const [x, k0, k1] of scipy.bessel_x_K0_K1) { close(besselK0(x), k0, 1e-13, `K0 ${x}`); close(besselK1(x), k1, 1e-13, `K1 ${x}`); }
  for (const [x, v] of scipy.erfc_x) close(erfc(x), v, 1e-12, `erfc ${x}`);
});

test("leaky W is good to 1e-9 over the whole promised range, against direct integration", () => {
  for (let logU = -12; logU <= Math.log10(50); logU += 0.05) {
    for (const b of [1e-8, 1e-5, 1e-3, 0.01, 0.04, 0.1, 0.25, 0.6, 1, 1.7, 2.5, 4, 5.5, 7, 8.5, 10]) {
      const u = 10 ** logU;
      close(leakyW(u, b), leakyByIntegration(u, b), 1e-9, `u ${u}, r/B ${b}`);
    }
  }
});

test("limits: leaky tends to Theis as leakance goes to zero, and to 2 K0(r/B) after a long time", () => {
  for (const u of [1e-6, 1e-3, 0.1, 1, 5]) close(leakyW(u, 1e-9), theisW(u), 1e-11);
  assert.equal(leakyW(0.01, 0), theisW(0.01));
  for (const b of [0.001, 0.1, 1, 5]) close(leakyW(b * b / 400, b), 2 * besselK0(b), 1e-12);
});

test("leakage always lowers the drop, and more leakage lowers it more", () => {
  for (const u of [1e-5, 1e-2, 1]) {
    let last = theisW(u);
    for (const b of [0.001, 0.01, 0.1, 0.5, 1, 2, 5]) { const w = leakyW(u, b); assert.ok(w <= last); last = w; }
  }
});

test("no jumps where one formula hands over to the next", () => {
  close(theisW(1 - 1e-12), theisW(1 + 1e-12), 1e-11);
  for (const x of [1, 12, 25]) close(besselK0(x - 1e-12), besselK0(x + 1e-12), 1e-11);
  for (const b of [0.5, 3, 9]) close(leakyW(b / 2 * (1 - 1e-12), b), leakyW(b / 2 * (1 + 1e-12), b), 1e-10);
  close(leakyW(1, 15 - 1e-9), leakyW(1, 15 + 1e-9), 1e-7);
  close(erfc(2 - 1e-12), erfc(2 + 1e-12), 1e-10);
  close(erfcx(30), 1 / (30 * Math.sqrt(Math.PI)), 1e-3);
});

test("impossible inputs stop with a message", () => {
  assert.throws(() => theisW(0)); assert.throws(() => leakyW(-1, 1)); assert.throws(() => leakyW(1, -1)); assert.throws(() => besselK0(0));
});
