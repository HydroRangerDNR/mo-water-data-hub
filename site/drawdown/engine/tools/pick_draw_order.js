// Picks the constants ORDER in ensemble.js. Run by hand: node tools/pick_draw_order.js  (a few seconds)
// The 400 draws are a Latin hypercube whose order is set by a rule: in draw i, T uses slice i, S uses slice
// (a x i + c) mod 400 and leakance slice (b x i + d) mod 400. This tries 4,000 choices of a, b, c, d and keeps the one that
// fills the three-way space most evenly, judged by the centered L2 discrepancy (Hickernell, 1998): 0 would be perfectly
// even. No site or well data are used.
const n = 400, gcd = (a, b) => (b ? gcd(b, a % b) : a);
const steps = Array.from({ length: n }, (_, i) => i).filter((g) => g > 2 && gcd(g, n) === 1);

/** Unevenness of a set of n points in the unit cube, given as three lists of slice middles. */
function unevenness(u) {
  const z = u.map((list) => list.map((x) => Math.abs(x - 0.5)));
  let single = 0, pairs = 0;
  for (let i = 0; i < n; i++) {
    let p = 1;
    for (let k = 0; k < 3; k++) p *= 1 + 0.5 * z[k][i] - 0.5 * z[k][i] ** 2;
    single += p;
    for (let j = 0; j <= i; j++) {
      let q = 1;
      for (let k = 0; k < 3; k++) q *= 1 + 0.5 * (z[k][i] + z[k][j] - Math.abs(u[k][i] - u[k][j]));
      pairs += i === j ? q : 2 * q;
    }
  }
  return Math.sqrt((13 / 12) ** 3 - 2 / n * single + pairs / n / n);
}

let state = 1935;
const pick = (count) => { state = (state * 16807) % 2147483647; return state % count; };
let best = { score: Infinity };
for (let k = 0; k < 4000; k++) {
  const a = steps[pick(steps.length)], b = steps[pick(steps.length)], c = pick(n), d = pick(n);
  if (a === b) continue;
  const slice = (m, s) => Array.from({ length: n }, (_, i) => ((i * m + s) % n + 0.5) / n);
  const score = unevenness([slice(1, 0), slice(a, c), slice(b, d)]);
  if (score < best.score) best = { score, a, c, b, d };
}
console.log(best);
