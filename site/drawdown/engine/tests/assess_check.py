"""An independent check of assess.js, written apart from the engine: SciPy, its own image wells, its own random draws, and the original grids.
Run, with WATER_LAB set to the science folder: node engine/tests/assess_dump.mjs > dump.json && python3 engine/tests/assess_check.py dump.json
Writes engine/tests/assess_check.json, which assess.test.js reads.
  1. T within 2 miles, worked out again from the .npz grids, against the result's T.
  2. Lowest and highest drop at 1 mile while one input goes through its whole range (the "what matters most" table), the riverbed included: the same numbers must come back.
  3. Low, middle and high of the rings and neighbors from 100,000 new random draws (20,000 where there are many image wells), each with its own random riverbed (open 0.4, 270 feet 0.4, 1,800 feet 0.2), against the 400 fixed draws."""
import json, math, sys, os
import numpy as np
from scipy.special import exp1, k0
from scipy.integrate import quad
LAB = os.environ["WATER_LAB"]                 # the folder that holds out/rock_values.npz and out/sand.npz
Z90 = 1.2815515655446004
OZ, LOOSE = {"OZU", "OZM", "OZL"}, {"ALV", "SEL", "DRF", "BVD", "WLX", "MCN"}

def leaky_w(u, b):
    """Hantush-Jacob well function by direct integration, W = integral from u to infinity of exp(-y - b^2/4y)/y dy (y = exp(x))."""
    if b < 1e-9: return exp1(u)
    lo, hi = math.log(u), math.log(max(60.0, 60 * u))
    peak = math.log(max(b / 2, 1e-300)); points = [p for p in (peak, peak - 3, peak + 3, 0.0) if lo < p < hi]
    return quad(lambda x: math.exp(-math.exp(x) - b * b / 4 * math.exp(-x)), lo, hi, points=points or None, limit=400, epsabs=1e-13, epsrel=1e-10)[0]

def images(lines, reach):
    """Image wells of a well at the origin. Lines come as unit direction toward the line and distance. Parallel lines make repeated images, one by one mirror."""
    axes = []
    for l in lines:
        a = math.radians(l["toward_deg"]); n = np.array([math.sin(a), math.cos(a)])
        for ax in axes:
            c = float(n @ ax["n"])
            if abs(c) > 0.99: ax["lines"].append((l["distance_ft"] * (1 if c > 0 else -1), -1 if l["kind"] == "river" else 1)); break
        else: axes.append({"n": n, "lines": [(l["distance_ft"], -1 if l["kind"] == "river" else 1)]})
    sets = []
    for ax in axes:
        up = min((p for p in ax["lines"] if p[0] > 0), default=None); down = max((p for p in ax["lines"] if p[0] <= 0), default=None)
        spots = {0.0: 1.0}; edge = [(0.0, 1.0, None)]
        while edge:                                                # mirror the newest images in each line, never twice in the same one
            new = []
            for at, sign, last in edge:
                for name, line in (("up", up), ("down", down)):
                    if line is None or name == last: continue
                    there = 2 * line[0] - at
                    if abs(there) > 2 * reach: continue
                    new.append((there, sign * line[1], name)); spots[round(there, 6)] = spots.get(round(there, 6), 0) + sign * line[1]
            edge = new
        sets.append((ax["n"], spots))
    out = [(np.zeros(2), 1.0)]
    for n, spots in sets: out = [(p + n * at, s * sign) for p, s in out for at, sign in spots.items()]
    return out

def moved(lines, extra):
    """The river moved out by the extra distance of a silted bed. A wall behind the river does nothing, so it is left out."""
    river = next((l for l in lines if l["kind"] == "river"), None)
    if river is None: return lines
    behind = lambda l: l["kind"] == "wall" and math.cos(math.radians(l["toward_deg"] - river["toward_deg"])) > 0.99
    return [{**l, "distance_ft": l["distance_ft"] + (extra if l is river else 0)} for l in lines if not behind(l)]

def drop(points, gpm, T, S, L, days, imgs):
    """Full-thickness drop at points for one set of values."""
    B = math.sqrt(L / T) if L else 0; out = []
    for x in points:
        w = 0
        for p, sign in imgs:
            r = max(1.0, float(np.hypot(*(np.array(x) - p)))); u = r * r * S / (4 * T * days)
            if u < 100: w += sign * (leaky_w(u, r * B) if B else exp1(u))
        out.append(gpm * 192.5 / (4 * math.pi * T) * w)
    return np.array(out)

def drop_draws(r, sign, gpm, T, S, L, days, table):
    """Drops for many draws at once: Theis exactly; leaky from a fine table of the integral made here."""
    u = r * r * S / (4 * T * days); w = exp1(np.minimum(u, 700))
    if L is not None: w = np.where(u < 40, table(np.log(np.maximum(u, 1e-13)), np.log(np.maximum(r * np.sqrt(L / T), 1e-6))), 0)
    return sign * gpm * 192.5 / (4 * math.pi * T) * w

def leaky_table():
    from scipy.interpolate import RectBivariateSpline
    lu, lb = np.linspace(math.log(1e-13), math.log(41), 260), np.linspace(math.log(1e-6), math.log(60), 160)
    y = np.linspace(0, 1, 1201)
    W = np.zeros((len(lu), len(lb)))
    for i, a in enumerate(lu):
        x = a + (math.log(90) - a) * y if a < math.log(90) else a + y; e = np.exp(x)
        W[i] = np.trapezoid(np.exp(-e[None] - np.exp(2 * lb)[:, None] / 4 / e[None]), x, axis=1)
    s = RectBivariateSpline(lu, lb, W, kx=3, ky=3); return lambda u, b: np.maximum(0, s.ev(u, np.minimum(b, math.log(60))))

def lognormal(v, z): return v["p50"] * np.exp(z / Z90 * np.where(z < 0, math.log(v["p50"] / v["p10"]), math.log(v["p90"] / v["p50"])))
def finish(s, thick, cap): return np.minimum(s, cap) if thick is None else np.where(2 * s >= thick, thick, thick * (1 - np.sqrt(np.maximum(0, 1 - 2 * s / thick))))

def main(path):
    rock, sand = np.load(LAB + "/out/rock_values.npz"), np.load(LAB + "/out/sand.npz"); table = leaky_table(); rng = np.random.default_rng(7); rows = []
    for c in json.load(open(path)):
        w, v, lines = c["well"], c["values"], c["boundaries"]; key = c["key"]; z = sand if key in LOOSE else rock; kind = "A" if f"A50_{key}" in z.files else "T"
        # 1. T from the grids
        lat, lon = c["lat"], c["lon"]; la, lo = 35.75 + (np.arange(320) + .5) / 64, -96 + (np.arange(448) + .5) / 64
        d = np.hypot((lo[None] - lon) * 69.17 * math.cos(math.radians(lat)), (la[:, None] - lat) * 69); grid = z[f"{kind}50_{key}"]; near = np.isfinite(grid) & (d <= 2); T = math.exp(np.mean(np.log(grid[near])))
        # 2. each input alone
        reach = math.sqrt(4 * v["T"]["p90"] * c["days"] * 20 / v["S"]["p10"]); has_river = any(l["kind"] == "river" for l in lines); imgs = images(moved(lines, 270 if has_river else 0), reach); mid = {k: (v[k]["p50"] if v[k] else 0) for k in ("T", "S", "leakance")}; swing = 0
        full = lambda v, wet: v if wet is None else v - v * v / (2 * wet)      # undo the thinning correction, to tie the bars to the best answer as the tool does
        one = lambda k, val, im: float(drop([c["mile"]], c["gpm"], *(({**mid, k: val} if k else mid)[q] for q in ("T", "S", "leakance")), c["days"], im)[0]); base = one(None, None, imgs)
        for s in c["sensitivity"]:
            tie = full(s["best_ft"], w["wet"]) / base if base > 0 and s["best_ft"] > 0 else 1; r = v.get(s["input"])
            if s["input"] == "riverbed": raw = [one(None, None, images(moved(lines, e), reach)) for e in np.linspace(0, 1800, 13)]
            else: raw = [one(s["input"], r["p10"] * (r["p90"] / r["p10"]) ** (i / 12), imgs) for i in range(13)]
            got = [float(finish(max(0.0, x * tie), w["wet"], w["cap"])) for x in [base, *raw]]
            if s["best_ft"] >= 0.01: swing = max(swing, abs(min(got) - s["low_ft"]) / max(1e-3, min(got)), abs(max(got) - s["high_ft"]) / max(1e-3, max(got)))
        # 3. new draws
        n = 100000 if len(imgs) < 3 else 20000; zt, zs, zl = rng.standard_normal((3, n)); Td, Sd, Ld = lognormal(v["T"], zt), lognormal(v["S"], zs), lognormal(v["leakance"], zl) if v["leakance"] else None; worst = gap = 0; shown = []
        beds = [(0, 0.4), (270, 0.4), (1800, 0.2)] if has_river else [(0, 1.0)]; bed = rng.choice(len(beds), n, p=[b[1] for b in beds]); sets = [images(moved(lines, b[0]), reach) for b in beds]
        for q in c["points"]:
            total = np.zeros(n)
            for k, group in enumerate(sets):
                m = bed == k
                for p, sign in group: total[m] += drop_draws(max(1.0, float(np.hypot(q["x"] - p[0], q["y"] - p[1]))), sign, c["gpm"], Td[m], Sd[m], None if Ld is None else Ld[m], c["days"], table)
            got = np.percentile(finish(np.maximum(total, 0), w["wet"], w["cap"]), [10, 50, 90]); shown.append([round(float(g), 4) for g in got])
            for g, k in zip(got, ("p10", "p50", "p90")): worst = max(worst, abs(g - q[k]) / max(0.2, g)); gap = max(gap, abs(g - q[k]) if g < 1 else 0)
        rows.append({"id": c["id"], "rate_gpd": c["rate_gpd"], "method": c["method"], "images": len(imgs), "T_from_grids": round(T, 1), "T_in_result": v["T"]["p50"], "one_input_worst_pct": round(100 * swing, 4), "draws_worst_pct": round(100 * worst, 2), "worst_ft_where_under_1_ft": round(gap, 3), "python": shown, "assess": [[q["p10"], q["p50"], q["p90"]] for q in c["points"]]})
        r = rows[-1]; print(f"{r['id']:16s}{r['method']} images {r['images']:4d}  T {r['T_from_grids']:9.1f} / {r['T_in_result']:9.1f}  one input at a time {r['one_input_worst_pct']:.4f}%  new draws {r['draws_worst_pct']:.2f}%")
    json.dump({"made": "2026-12-29", "how": __doc__, "rows": rows}, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "assess_check.json"), "w"), indent=1)

if __name__ == "__main__": main(sys.argv[1])
