// The special functions behind every drawdown number. Plain math: no units, no page access.
//
// Notation used in the groundwater books:
//   u   = r^2 S / (4 T t)     small u = close by or long pumping; large u = far away or early
//   r/B = r x sqrt(leakance / T)     how strongly leakage through the confining layer matters at distance r

const EULER_GAMMA = 0.5772156649015329;
const HALF_PI = Math.PI / 2;

/**
 * Theis well function W(u).
 * Answers: how big the drop is, in units of Q/(4 pi T), when no water leaks in.
 * Equation: W(u) = integral from u to infinity of exp(-y)/y dy (the exponential integral E1).
 * Source: Theis (1935); series as printed in Ferris and others (1962), USGS Water-Supply Paper 1536-E.
 * How: the standard series for u up to 1; a continued fraction above 1. About 14 correct digits.
 * Do not use for: u of zero or less (time zero, or zero distance).
 */
export function theisW(u) {
  if (!(u > 0)) throw new RangeError(`u must be above zero (got ${u})`);
  if (u > 700) return 0;                                  // smaller than any computer number we care about
  return u <= 1 ? e1Series(u) : Math.exp(-u) * enFraction(1, u);
}

/** The series for W(u): -0.5772 - ln(u) + u - u^2/(2 x 2!) + u^3/(3 x 3!) - ... Good for u up to 1. */
function e1Series(u) {
  let total = -EULER_GAMMA - Math.log(u);
  let power = 1;                                          // u^n / n!, with alternating sign
  for (let n = 1; n < 40; n++) {
    power *= -u / n;
    const term = power / n;
    total -= term;
    if (Math.abs(term) < 1e-17) break;
  }
  return total;
}

/**
 * exp(u) x E_n(u), where E_n is the generalized exponential integral, by continued fraction (Lentz's method).
 * Needs u of 1 or more to settle quickly. A standard handbook formula, checked against SciPy in the tests.
 */
function enFraction(n, u) {
  let b = u + n, c = 1e300, d = 1 / b, h = d;
  for (let i = 1; i < 300; i++) {
    const a = -i * (n - 1 + i);
    b += 2;
    d = 1 / (a * d + b);
    c = b + a / c;
    const step = c * d;
    h *= step;
    if (Math.abs(step - 1) < 1e-15) break;
  }
  return h;
}

// Work space for E_1, E_2, ... E_MAX, reused on every call so nothing is created while a slider moves.
const E_MAX = 60;
const E = new Float64Array(E_MAX + 2);

/**
 * Fills E[1..count] with the exponential integrals E_n(u).
 * The step rule E_(n+1) = (exp(-u) - u E_n)/n is safe going up when n is above u and safe going down when n is
 * below u, so it starts at n near u and works both ways.
 */
function fillE(u, count) {
  const ex = Math.exp(-u);
  if (u <= 1) {
    E[1] = e1Series(u);
    for (let n = 1; n < count; n++) E[n + 1] = (ex - u * E[n]) / n;
    return;
  }
  const start = Math.min(count, Math.max(1, Math.ceil(u)));
  E[start] = ex * enFraction(start, u);
  for (let n = start; n < count; n++) E[n + 1] = (ex - u * E[n]) / n;
  for (let n = start - 1; n >= 1; n--) E[n] = (ex - n * E[n + 1]) / u;
}

/** How many series terms are needed until q^n / n! is below 1e-17. */
function termsNeeded(q) {
  let size = 1, n = 0;
  while (size > 1e-17 && n < E_MAX - 3) { n++; size *= q / n; }
  return n;
}

// Result slots for leakyParts, reused for speed.
const parts = { W: 0, D: 0 };

/**
 * The leaky well function and the piece needed for its slope, together:
 *   W = integral from u of exp(-y - b^2/(4y))/y dy         D = integral from u of exp(-y - b^2/(4y)) dy
 * with b = r/B. W is what users see; -2D is how fast W changes with ln(r).
 * How: a convergent series in q = b^2/(4u) and the exponential integrals (Hantush and Jacob, 1955). When u is below
 * b/2 the mirror rule W(u, b) = 2 K0(b) - W(b^2/(4u), b) is used first, so q is never more than b/2.
 * Good to about 11 digits for r/B up to 10; past 15 it hands over to direct integration.
 */
function leakyParts(u, b) {
  if (b > 15) {
    parts.W = leakyByIntegration(u, b, false);
    parts.D = leakyByIntegration(u, b, true);
    return parts;
  }
  const mirror = b * b / (4 * u);
  if (u >= mirror) {                                      // still being drawn down: series directly
    const n = termsNeeded(mirror);
    fillE(u, n + 1);
    let size = 1, w = E[1], d = Math.exp(-u);
    for (let k = 1; k <= n; k++) {
      size *= -mirror / k;
      w += size * E[k + 1];
      d += size * u * E[k];
    }
    parts.W = w; parts.D = d;
    return parts;
  }
  besselK(b);                                             // close to settled: start from the steady answer
  const steadyW = 2 * bessel.K0, steadyD = b * bessel.K1;
  if (mirror > b + 45) { parts.W = steadyW; parts.D = steadyD; return parts; }
  const n = termsNeeded(u);
  fillE(mirror, n + 2);
  let size = 1, w = E[1], d = E[2];
  for (let k = 1; k <= n; k++) {
    size *= -u / k;
    w += size * E[k + 1];
    d += size * E[k + 2];
  }
  parts.W = steadyW - w; parts.D = steadyD - u * d;
  return parts;
}

/**
 * Hantush-Jacob leaky well function W(u, r/B), for any time (not only the settled state).
 * Answers: how big the drop is, in units of Q/(4 pi T), when water leaks in through the confining layer.
 * Equation: W(u, r/B) = integral from u to infinity of exp(-y - (r/B)^2/(4y))/y dy, with B = sqrt(T / leakance).
 * Source: Hantush and Jacob (1955); table 4.1 of Reed (1980), USGS TWRI 3-B3.
 * Accuracy: better than 1e-9 relative for u from 1e-12 to 50 and r/B from 0 to 10 (tests/wellfunctions.test.js).
 * Do not use when: the layer above also drops (its level is assumed to hold steady; if it falls, the real drop is larger),
 * or the confining layer itself gives up much stored water (the real early drop is then smaller).
 */
export function leakyW(u, rOverB) {
  if (!(u > 0)) throw new RangeError(`u must be above zero (got ${u})`);
  if (!(rOverB >= 0)) throw new RangeError(`r/B must be zero or more (got ${rOverB})`);
  if (rOverB === 0) return theisW(u);
  if (u > 700 || rOverB > 700) return 0;
  return leakyParts(u, rOverB).W;
}

// 16-point Gauss-Legendre points and weights on -1..1 (positive half; the rule is symmetric).
const GL_X = [0.0950125098376374402, 0.281603550779258913, 0.458016777657227386, 0.617876244402643748,
  0.755404408355003034, 0.865631202387831744, 0.944575023073232576, 0.989400934991649933];
const GL_W = [0.189450610455068496, 0.182603415044923589, 0.169156519395002538, 0.149595988816576732,
  0.124628971255533872, 0.0951585116824927848, 0.0622535239386478929, 0.0271524594117540949];

/**
 * The same leaky integral by brute-force numerical integration, sharing no step with the series above.
 * Used for r/B above 15 and in the tests as a second opinion. Slow; do not use in a loop.
 * With y = (b/2) exp(x) the integral becomes exp(-b cosh x) over x (times (b/2) exp(x) when slope is true).
 */
export function leakyByIntegration(u, b, slope = false) {
  const from = Math.log(2 * u / b);
  const nearest = Math.max(from, 0);
  const reach = Math.acosh(Math.cosh(nearest) + 45 / b);  // beyond this the rest is under exp(-45) of the peak
  const low = Math.max(from, -reach), width = Math.min(0.5, 2 / Math.sqrt(b));
  if (low >= reach) return 0;
  const panels = Math.ceil((reach - low) / width), half = (reach - low) / panels / 2;
  let total = 0;
  for (let p = 0; p < panels; p++) {
    const mid = low + (2 * p + 1) * half;
    for (let i = 0; i < 8; i++) {
      for (const x of [mid - half * GL_X[i], mid + half * GL_X[i]]) {
        total += GL_W[i] * Math.exp(-b * Math.cosh(x)) * (slope ? b / 2 * Math.exp(x) : 1);
      }
    }
  }
  return total * half;
}

// Result slots for besselK, reused for speed. scale = exp(x), so K0 x scale never underflows.
const bessel = { K0: 0, K1: 0, scaledK0: 0, scaledK1: 0 };

/**
 * Fills `bessel` with the modified Bessel functions K0(x) and K1(x), plain and multiplied by exp(x).
 * How: power series up to 1; the integral of exp(-x cosh t) by equal steps from 1 to 25 (equal steps are
 * extremely accurate for this shape); the large-x series above 25. About 14 correct digits.
 * All three are standard handbook formulas, checked against SciPy in the tests.
 */
function besselK(x) {
  if (x <= 1) {
    const q = x * x / 4, lnHalf = Math.log(x / 2) + EULER_GAMMA;
    let term = 1, harmonic = 0, i0 = 1, k0 = 0, i1 = 1, k1 = 0.5;
    for (let k = 1; k < 20; k++) {
      term *= q / (k * k);                                // q^k / (k!)^2
      harmonic += 1 / k;
      i0 += term; k0 += term * harmonic;
      i1 += term / (k + 1); k1 += term / (k + 1) * (harmonic + 0.5 / (k + 1));
      if (term < 1e-18) break;
    }
    const ex = Math.exp(x);
    bessel.K0 = k0 - lnHalf * i0;
    bessel.K1 = 1 / x + x / 2 * (lnHalf * i1 - k1);
    bessel.scaledK0 = bessel.K0 * ex; bessel.scaledK1 = bessel.K1 * ex;
    return bessel;
  }
  let s0, s1;
  if (x <= 25) {
    const step = x <= 12 ? 0.2 : 0.1;
    s0 = 0.5; s1 = 0.5;
    for (let t = step; ; t += step) {
      const c = Math.cosh(t), e = Math.exp(-x * (c - 1));
      s0 += e; s1 += e * c;
      if (e * c < 1e-17) break;
    }
    s0 *= step; s1 *= step;
  } else {
    let a = 1, b = 1; s0 = 1; s1 = 1;
    for (let k = 1; k < 30; k++) {
      const odd = (2 * k - 1) ** 2;
      a *= -odd / (8 * k * x); b *= (4 - odd) / (8 * k * x);
      s0 += a; s1 += b;
      if (Math.abs(a) < 1e-17) break;
    }
    const front = Math.sqrt(HALF_PI / x);
    s0 *= front; s1 *= front;
  }
  const down = Math.exp(-x);
  bessel.scaledK0 = s0; bessel.scaledK1 = s1; bessel.K0 = s0 * down; bessel.K1 = s1 * down;
  return bessel;
}

/**
 * Bessel function K0(x). The settled (long-time) leaky drop is Q/(2 pi T) x K0(r/B).
 * Source: Ferris and others (1962), who print it as table 4. x must be above zero.
 */
export function besselK0(x) { if (!(x > 0)) throw new RangeError("x must be above zero"); return besselK(x).K0; }

/** Bessel function K1(x): the slope partner of K0. x must be above zero. */
export function besselK1(x) { if (!(x > 0)) throw new RangeError("x must be above zero"); return besselK(x).K1; }

/** K0(x) and K1(x) both multiplied by exp(x), for formulas that would otherwise underflow. Returns a reused object. */
export function scaledBesselK(x) { return besselK(x); }

/**
 * Complementary error function erfc(x) = 1 - erf(x).
 * Answers: the share of pumping that comes from a stream (see stream.js).
 * A standard series below 2 and continued fraction above, checked against SciPy. About 13 correct digits.
 */
export function erfc(x) {
  if (x < 0) return 2 - erfc(-x);
  return x < 2 ? 1 - erfSeries(x) : (x > 27 ? 0 : Math.exp(-x * x) * erfcxFraction(x));
}

/** exp(x^2) x erfc(x) for x of zero or more. Stays a normal number where erfc alone would vanish. */
export function erfcx(x) {
  return x < 2 ? Math.exp(x * x) * (1 - erfSeries(x)) : erfcxFraction(x);
}

/** erf(x) by its all-positive series, 2/sqrt(pi) x exp(-x^2) x sum of 2^n x^(2n+1) / (1 x 3 x ... (2n+1)). */
function erfSeries(x) {
  let term = x, total = x;
  for (let n = 1; n < 100; n++) {
    term *= 2 * x * x / (2 * n + 1);
    total += term;
    if (term < 1e-17 * total) break;
  }
  return 2 / Math.sqrt(Math.PI) * Math.exp(-x * x) * total;
}

/** exp(x^2) erfc(x) by continued fraction, worked from the inside out; for x of 2 or more. */
function erfcxFraction(x) {
  let f = x;
  for (let k = 120; k >= 1; k--) f = x + (k / 2) / f;
  return 1 / (Math.sqrt(Math.PI) * f);
}

/**
 * Value, slope and curvature of the well function along ln(distance), added into three running totals.
 * This is what the fast path in drawdown.js stores at its table points.
 *   value     = W(u, r/B)
 *   slope     = dW/d(ln r)    = -2 x integral from u of exp(-y - (r/B)^2/(4y)) dy      (-2 exp(-u) with no leakage)
 *   curvature = d2W/d(ln r)^2 = 4u exp(-u - (r/B)^2/(4u)) + (r/B)^2 W
 * The curvature line is the groundwater flow equation itself, so it costs nothing extra.
 * out is a Float64Array; the three numbers are added at out[at], out[at+1], out[at+2] after multiplying by `times`.
 */
export function addWithSlopes(u, rOverB, times, out, at) {
  if (u > 40 || rOverB > 20) return;                      // under 1e-19 (u) or 1.2e-9 (r/B) in W: nothing to add
  if (rOverB === 0) {
    const e = Math.exp(-u);
    out[at] += times * (u <= 1 ? e1Series(u) : e * enFraction(1, u));
    out[at + 1] -= times * 2 * e;
    out[at + 2] += times * 4 * u * e;
    return;
  }
  const p = leakyParts(u, rOverB), b2 = rOverB * rOverB;
  out[at] += times * p.W;
  out[at + 1] -= times * 2 * p.D;
  out[at + 2] += times * (4 * u * Math.exp(-u - b2 / (4 * u)) + b2 * p.W);
}
