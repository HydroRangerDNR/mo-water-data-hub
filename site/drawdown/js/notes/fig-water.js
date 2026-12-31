// Figures that run the engine live: what leakage, rivers, walls, thinning and streams do to the drop.
// Lines come from the engine as you move a slider. White marks are a MODFLOW 6 grid model run separately.
import { word, rule, box, dot, path, arrow, picture, rock, linear, tens, slider, choices, INK, INK2, PALE, RULE, WHITE, WATER, GOLD, PAPER } from "./draw.js";
import { whole, feet, miles } from "../lib/format.js";
import { drawdown } from "../../engine/drawdown.js";
import { RIVERBED, linesWithBed } from "../../engine/riverbed.js";
import { thinnedDrop } from "../../engine/thinning.js";
import { streamShare } from "../../engine/stream.js";

const MI = 5280, well = (gpm, x = 0) => ({ x, y: 0, gpm });
/** Drops along a line of points, feet. */
const drops = (wells, aquifer, day, xs, boundaries = []) => drawdown({ wells, aquifer, day, boundaries, receptors: xs.map((x) => ({ x, y: 0 })) }).drops;
const gridMark = (x, y) => dot(x, y, 5, WHITE, `stroke="${INK}" stroke-width="2"`);
const pump = (x, y, down) => rule(x, y, x, down, { width: 6 }) + box(x - 9, y - 12, 18, 13, GOLD, `stroke="${INK}" stroke-width="1.6"`);

/** The formulas against the grid model, drop by distance. */
export function formulas(at, data) {
  const kinds = { theis: { name: "Sealed (Theis)", leakance: null }, "leaky, leakance 1e-6": { name: "Slow leak", leakance: 1e-6 }, "leaky, leakance 1e-5": { name: "Faster leak", leakance: 1e-5 } }; let kind = "theis";
  choices(at.controls, { label: "Aquifer", options: Object.entries(kinds).map(([k, v]) => [k, v.name]), value: kind, change: (v) => { kind = v; at.redraw(); } });
  at.note("A well pumps 694 gallons a minute, which is 1 million gallons a day. Lines are the tool's formula, worked out as you look. White marks are the USGS grid model MODFLOW 6, solving the same problem cell by cell in a separate program.");
  at.draw((w) => {
    const c = data.cases[kind], L = 52, B = 330, x = tens(0.22, 11, L, w - 74), y = linear(0, 13, 26, B), aq = { T: 7661, S: 0.000517, leakance: kinds[kind].leakance }, xs = Array.from({ length: 60 }, (_, i) => 0.25 * MI * 40 ** (i / 59));
    at.title(`Two separate programs, the same drop: within ${c.worst_pct.toFixed(1)} percent everywhere`);
    let s = [0, 2, 4, 6, 8, 10, 12].map((v) => rule(L, y(v), w - 70, y(v), { color: v ? RULE : INK, width: v ? 0.8 : 2 }) + word(L - 8, y(v) + 4, v ? `${v} ft` : "0", { at: "end", size: 12, fill: INK2 })).join("") + [0.25, 0.5, 1, 2, 5, 10].map((m) => word(x(m), 14, `${m} mi`, { at: "middle", size: 12, fill: INK2 })).join("");
    for (const day of [1, 30, 180, 365]) { const d = drops([well(694.4)], aq, day, xs), k = c.days.indexOf(day); s += path(xs.map((v, i) => [x(v / MI), y(d[i])]), `fill="none" stroke="${WATER}" stroke-width="${day === 180 ? 3.4 : 2}"`) + word(w - 64, y(d[59]) + 4 + (day === 1 ? -2 : day === 30 ? 9 : 0), `Day ${day}`, { size: 12, bold: day === 180 ? 700 : 400, fill: WATER }) + c.points.map((p, i) => (c.grid[k][i] === null ? "" : gridMark(x(p[0] / MI), y(c.grid[k][i])))).join(""); }
    at.marks([["line", "Formula"], ["hollow", "MODFLOW 6 grid model"]]);
    return picture(w, B + 14, s, `Drop by distance at days 1, 30, 180 and 365. Formula lines pass through the grid model marks, largest gap ${c.worst_pct} percent.`);
  });
}

/** Leakage: two cones, with and without water coming down through the shale. */
export function leaky(at, data) {
  let day = 180, leak = 1e-6; const T = 7661, S = 0.000517, speeds = [[1e-7, "Very slow leak"], [1e-6, "Slow leak"], [1e-5, "Faster leak"]];
  choices(at.controls, { label: "How fast the shale leaks", options: speeds.map(([v, n]) => [String(v), n]), value: String(leak), change: (v) => { leak = +v; at.redraw(); } });
  slider(at.controls, { label: "Days of pumping", min: 1, max: 365, step: 1, value: day, show: (v) => `day ${v}`, change: (v) => { day = v; at.redraw(); } });
  at.note("The lines show how high water stands in wells open to the Ozark rock, 10 miles each way from a well pumping 1 million gallons a day. It stands above the shale because that aquifer is under pressure. The dashed line is the level if the shale were sealed, and the arrows are the water seeping down. The rock is a sketch. The two lines are worked out as you move the slider.");
  at.draw((w) => {
    const h = 400, mid = w / 2, x = linear(-10, 10, 0, w), rest = 74, y = linear(0, 14, rest, 262), xs = Array.from({ length: 121 }, (_, i) => (i - 60) / 6 * MI).map((v) => (Math.abs(v) < 600 ? 600 : v)), sealed = drops([well(694.4)], { T, S, leakance: null }, day, xs), real = drops([well(694.4)], { T, S, leakance: leak }, day, xs), five = [sealed[90], real[90]];
    at.title(`Day ${day}, five miles away: ${feet(five[1])} feet of drop with the leak, ${feet(five[0])} without it`);
    let s = box(0, 34, w, 236, rock("MIS")) + box(0, 270, w, 44, rock("OCU")) + box(0, 314, w, h - 314, rock("OZL")) + [34, 270, 314].map((v) => rule(0, v, w, v)).join("");
    const curve = (d) => xs.map((v, i) => [x((i - 60) / 6), y(d[i])]); s += path([[0, rest], ...curve(real), [w, rest]], `fill="${PALE}" fill-opacity=".75"`, true) + rule(0, rest, w, rest, { color: WATER, width: 1.5, dash: "2 5" }) + path(curve(sealed), `fill="none" stroke="${INK}" stroke-width="2.4" stroke-dasharray="8 6"`) + path(curve(real), `fill="none" stroke="${WATER}" stroke-width="3.6"`);
    for (let m = -9; m <= 9; m += w > 600 ? 1.5 : 3) { if (Math.abs(m) < 0.6) continue; const drop = real[Math.round(60 + m * 6)], pull = Math.min(1, drop * leak * 1e6 / 8); if (pull > 0.02) s += arrow(x(m), 274, x(m), 274 + 14 + 32 * Math.sqrt(pull), WATER, 1.4 + 2.6 * Math.sqrt(pull)); }
    s += pump(mid, 34, h - 18);
    const plate = (px, py, t, more = {}) => { const wide = t.length * 6.9 + 14; return box(px, py - 15, wide, 21, WHITE) + word(px + 7, py, t, { size: 13, bold: 600, ...more }); };
    s += plate(8, 254, "Limestone") + plate(8, 297, "Shale") + plate(8, h - 34, "Ozark aquifer") + word(w - 8, rest - 8, "Level before pumping", { at: "end", size: 12, bold: 600, fill: WATER, halo: true }) + [-5, 5].map((m) => rule(x(m), 26, x(m), 34, { width: 1.5 }) + word(x(m), 20, "5 miles", { at: "middle", size: 12 })).join("") + word(mid, 14, "Well", { at: "middle", size: 12, bold: 700 });
    const c = data.cases[leak === 1e-6 ? "leaky, leakance 1e-6" : "leaky, leakance 1e-5"], k = c?.days.indexOf(day); if (leak >= 1e-6 && k >= 0) s += c.points.slice(0, 5).map((p, i) => gridMark(x(p[0] / MI), y(c.grid[k][i]))).join("");
    at.marks([["line", "Water level with the leak"], ["dash", "If the shale were sealed"], ["hollow", "MODFLOW 6, shown at days 1, 10, 30, 90, 180 and 365"]]);
    return picture(w, h, s, `Cross section. After ${day} days the drop five miles away is ${feet(five[1])} feet with leakage and ${feet(five[0])} feet without.`, ["MIS", "OCU", "OZL"]);
  });
}

/** The mirror-image well that stands in for a river or a bluff. */
export function edge(at) {
  let kind = "river", d = 1500; const aquifer = { T: 34000, S: 0.2, leakance: null }, day = 180, gpm = 1000;
  choices(at.controls, { label: "Edge of the valley", options: [["river", "River"], ["wall", "Bluff"]], value: kind, change: (v) => { kind = v; at.redraw(); } });
  slider(at.controls, { label: "Distance from the well to the edge", min: 500, max: 4000, step: 50, value: d, show: (v) => `${whole(v)} ft`, change: (v) => { d = v; at.redraw(); } });
  at.note("The real well is on the left and pumps 1,000 gallons a minute for 180 days. The faint well on the right is imaginary. For a river it puts water in, so the two cancel at the river line and the level there never moves. For a bluff it pumps, so the level falls farther at the rock. The heavy line is the answer.");
  at.draw((w) => {
    const h = 380, span = 9000, x = linear(-3000, span - 3000 + 3000, 0, w), top = 120, y = linear(-6, 12, top - 60, h - 20), ground = 56, xs = Array.from({ length: 181 }, (_, i) => -3000 + i * 12000 / 180), X = linear(-3000, 9000, 0, w), fix = (v, c) => (Math.abs(v - c) < 60 ? c + 60 : v), river = kind === "river";
    const one = drops([well(gpm)], aquifer, day, xs.map((v) => fix(v, 0))), two = drops([well(gpm)], aquifer, day, xs.map((v) => fix(v, 2 * d) - 2 * d)).map((v) => (river ? -v : v)), sum = one.map((v, i) => v + two[i]), bound = [{ kind, x1: d, y1: -1000, x2: d, y2: 1000 }], near = drops([well(gpm)], aquifer, day, [-1000], bound)[0], alone = drops([well(gpm)], aquifer, day, [1000])[0];
    at.title(river ? `The river holds the level up: ${feet(near)} feet of drop 1,000 feet behind the well, against ${feet(alone)} with no river` : `The bluff makes it fall farther: ${feet(near)} feet of drop 1,000 feet behind the well, against ${feet(alone)} with no bluff`);
    const edgeX = X(d), hw = Math.min(26, w * 0.035); let s = box(0, ground, w, h - ground, rock("ALV")) + rule(0, ground, w, ground);
    s += river ? path([[edgeX - hw, ground], [edgeX - hw * 0.55, ground + 26], [edgeX + hw * 0.55, ground + 26], [edgeX + hw, ground]], `fill="${WATER}"`, true) : box(edgeX, 14, w - edgeX, h - 14, rock("MIS")) + rule(edgeX, 14, edgeX, h, { width: 2 });
    s += box(edgeX, 0, w - edgeX, h, PAPER, 'fill-opacity=".62"') + rule(0, y(0), w, y(0), { color: WATER, width: 1.5, dash: "2 5" });
    s += path(xs.map((v, i) => [X(v), y(one[i])]), `fill="none" stroke="${INK}" stroke-width="2" stroke-dasharray="7 5"`) + path(xs.map((v, i) => [X(v), y(two[i])]), `fill="none" stroke="${INK}" stroke-width="2" stroke-dasharray="2 4"`);
    const own = xs.map((v, i) => [v, sum[i]]).filter(([v]) => v <= d); s += path([[0, y(0)], ...own.map(([v, q]) => [X(v), y(q)]), [edgeX, y(0)]], `fill="${WATER}" fill-opacity=".18"`, true) + path(own.map(([v, q]) => [X(v), y(q)]), `fill="none" stroke="${WATER}" stroke-width="3.8"`);
    s += pump(X(0), ground, y(one[Math.round((0 + 3000) / 12000 * 180)]) - 4) + (X(2 * d) < w - 12 ? `<g opacity=".5">${pump(X(2 * d), ground, h - 60)}</g>` : "");
    const tight = X(2 * d) - X(0) < 150; s += word(X(0) + (tight ? 10 : 0), ground - 20, "Your well", { at: tight ? "end" : "middle", bold: 700, halo: true }) + (X(2 * d) < w - 40 ? word(X(2 * d) - (tight ? 10 : 0), ground - 20, tight ? "Mirror well" : river ? "Mirror well, puts water in" : "Mirror well, pumps too", { at: tight ? "start" : X(2 * d) > w - 100 ? "end" : "middle", halo: true }) : "") + word(edgeX + (river ? 0 : 8), 12, river ? "River" : "Bluff", { at: river ? "middle" : "start", bold: 700 });
    at.marks([["line", "Water level, both together"], ["dash", "The well alone"], ["dots", "The mirror well alone"]]);
    return picture(w, h, s, `Cross section of a valley with a ${kind} ${d} feet from the well. Drop 1,000 feet behind the well is ${feet(near)} feet, against ${feet(alone)} without the ${kind}.`, ["ALV", "MIS"]);
  });
}

/** The same well beside three riverbeds: open, partly silted and silted, as the engine draws them. */
export function riverbeds(at) {
  let d = 1500; const aquifer = { T: 34000, S: 0.2, leakance: null }, xs = Array.from({ length: 121 }, (_, i) => -3000 + i * 25 * 2);
  slider(at.controls, { label: "Distance from the well to the river", min: 600, max: 2800, step: 50, value: d, show: (v) => `${whole(v)} ft`, change: (v) => { d = v; at.redraw(); } });
  at.note(`Three slices through the same river sand after 180 days at 1,000 gallons a minute. The dark band on the riverbed is silt, drawn thicker than it is. Water levels are drawn to one scale in all three. The number is the drop 1,000 feet behind the well. ${RIVERBED.map((b) => `${b.label}: ${b.extra_ft ? `counted as ${whole(b.extra_ft)} feet farther away` : "counted where it is"}, in ${Math.round(b.weight * 100)} of every 100 draws`).join(". ")}.`);
  at.draw((w) => {
    const side = w > 560, n = RIVERBED.length, gap = 14, pw = side ? (w - gap * (n - 1)) / n : w, ph = side ? 220 : 178, ground = 62, rest = 88, used = RIVERBED.map((bed) => {
      const line = linesWithBed([{ kind: "river", distance_ft: d, toward_deg: 90, x: d, y: 0, bearing_deg: 0 }], bed.extra_ft)[0].distance_ft, bound = [{ kind: "river", x1: line, y1: -1000, x2: line, y2: 1000 }];
      return { bed, curve: drops([well(1000)], aquifer, 180, xs.map((v) => (Math.abs(v) < 60 ? 60 : v)), bound), behind: drops([well(1000)], aquifer, 180, [-1000], bound)[0] };
    });
    at.title(`The same well, ${whole(d)} feet from three riverbeds: ${used.map((u) => feet(u.behind)).join(", ").replace(/, ([^,]*)$/, " and $1")} feet of drop`);
    const s = used.map(({ bed, curve, behind }, i) => {
      const X0 = side ? i * (pw + gap) : 0, Y0 = side ? 0 : i * (ph + 22), x = linear(-3000, 3000, X0, X0 + pw), y = linear(0, 6, Y0 + rest, Y0 + ph - 12), top = Y0 + ground, rx = x(d), own = xs.map((v, k) => [v, curve[k]]).filter(([v]) => v <= d), silt = i / (n - 1), hw = Math.min(20, pw * 0.06), shape = (grow) => [[rx - hw - grow, top], [rx - hw * 0.55 - grow * 0.7, top + 15 + grow], [rx + hw * 0.55 + grow * 0.7, top + 15 + grow], [rx + hw + grow, top]];
      return word(X0, Y0 + 14, bed.label, { bold: 700, size: 15 }) + word(X0, Y0 + 34, `${feet(behind)} ft of drop`, { size: 14, bold: 600, fill: WATER }) + box(X0, top, pw, ph - ground, rock("ALV")) + rule(X0, top, X0 + pw, top) + (silt ? path(shape(3 + 6 * silt), `fill="${INK}"`, true) : "") + path(shape(0), `fill="${WATER}" stroke="${INK}" stroke-width="${silt ? 0 : 1}"`, true)
        + rule(X0, Y0 + rest, rx, Y0 + rest, { color: WATER, width: 1.4, dash: "2 5" }) + path([[X0, Y0 + rest], ...own.map(([v, q]) => [x(v), y(q)]), [rx, Y0 + rest]], `fill="${WATER}" fill-opacity=".18"`, true) + path(own.map(([v, q]) => [x(v), y(q)]), `fill="none" stroke="${WATER}" stroke-width="3.4"`)
        + pump(x(0), top, y(own.reduce((m, p) => Math.max(m, p[1]), 0)) - 2) + rule(x(-1000), top - 6, x(-1000), top + 1) + word(x(-1000), top - 10, side ? "1,000 ft" : "1,000 ft behind", { at: "middle", size: 11, fill: INK2 });
    }).join("");
    return picture(w, side ? ph : n * (ph + 22) - 22, s, used.map((u) => `${u.bed.label}: ${feet(u.behind)} feet of drop 1,000 feet behind the well`).join(". "), ["ALV"]);
  });
}

/** Thinning sand: the plain formula, the corrected one, and the grid model. */
export function thinning(at, data) {
  const c = data.thin; let gpm = c.Q; slider(at.controls, { label: "Pumping", min: 20, max: 400, step: 5, value: gpm, show: (v) => `${v} gallons a minute`, change: (v) => { gpm = v; at.redraw(); } });
  at.note("Forty feet of sand after 180 days, true height. The dashed line assumes the sand stays full. The solid line allows for the wet sand getting thinner. White marks are a MODFLOW 6 model whose sand really drains, run at 200 gallons a minute.");
  at.draw((w) => {
    const h = 330, L = 52, x = tens(50, 5600, L, w - 10), y = linear(0, 40, 44, h - 30), xs = Array.from({ length: 90 }, (_, i) => 50 * (5280 / 50) ** (i / 89)), full = drops([well(gpm)], { T: c.T, S: c.S, leakance: null }, 180, xs), raw = Array.from(full, (v) => thinnedDrop(v, c.b).drop_ft), dry = raw[0] === null, thin = raw.map((v) => v ?? c.b);
    at.title(dry ? `At ${gpm} gallons a minute the sand 50 feet away would run dry, so the drop is held at its full ${c.b} feet` : `At ${gpm} gallons a minute, 50 feet away: ${feet(thin[0])} feet of drop, against ${feet(full[0])} if the sand stayed full`);
    let s = box(L, y(0), w - L - 10, y(40) - y(0), rock("ALV")); const wet = xs.map((v, i) => [v, thin[i]]).filter((p) => p[1] !== null);
    s += path([[x(wet[0][0]), y(40)], ...wet.map(([v, q]) => [x(v), y(q)]), [w - 10, y(wet.at(-1)[1])], [w - 10, y(40)]], `fill="${PALE}" fill-opacity=".86"`, true);
    s += path(xs.map((v, i) => [x(v), y(Math.min(40, full[i]))]), `fill="none" stroke="${INK}" stroke-width="2.4" stroke-dasharray="8 6"`) + path(wet.map(([v, q]) => [x(v), y(q)]), `fill="none" stroke="${WATER}" stroke-width="3.6"`);
    if (gpm === c.Q) s += c.radii.map((r, i) => gridMark(x(r), y(c.grid[4][i]))).join("");
    s += box(L, y(40), w - L - 10, h - y(40), rock("SCU")) + rule(L, y(40), w - 10, y(40)) + rule(L, y(0), w - 10, y(0)) + [0, 10, 20, 30, 40].map((v) => word(L - 8, y(v) + 4, `${v} ft`, { at: "end", size: 12, fill: INK2 })).join("") + [50, 200, 1000, 5000].map((v) => word(x(v), 34, `${whole(v)} ft`, { at: v === 50 ? "start" : v === 5000 ? "end" : "middle", size: 12, fill: INK2 })).join("") + word(L, 14, "Distance from the well", { size: 12, bold: 600 });
    at.marks([["line", "Water level, corrected"], ["dash", "Plain formula"], ["hollow", "MODFLOW 6, at 200 gallons a minute"]]);
    return picture(w, h, s, `Water level in 40 feet of sand after 180 days at ${gpm} gallons a minute.`, ["ALV", "SCU"]);
  });
}

/** Where each gallon comes from as days pass. */
export function stream(at, data) {
  let d = 1000; const c = data.share["D stream 1,000 ft away: T 13,000, 65 ft, 1,000 gpm"], share = (days) => streamShare({ T: c.T, S: c.S, distance_ft: d, days });
  slider(at.controls, { label: "Distance from the well to the stream", min: 100, max: 10000, step: 50, value: d, log: true, show: (v) => `${whole(v)} ft`, change: (v) => { d = v; at.redraw(); } });
  at.note("Read up from any day. Blue is the part of the pumping that comes out of the stream that day. Yellow is the part that drains from the sand. River sand 65 feet thick (transmissivity 13,000 square feet a day). White marks are the MODFLOW 6 model, run with the stream 1,000 feet away.");
  at.draw((w) => {
    const L = 52, R = w - 10, h = 320, x = linear(0, 365, L, R), y = linear(0, 1, h - 30, 12), days = Array.from({ length: 100 }, (_, i) => 0.5 + 364.5 * (i / 99) ** 1.6), at180 = share(180);
    at.title(`On day 180, ${Math.round(100 * at180)} of every 100 gallons come from a stream ${whole(d)} feet away`);
    let s = box(L, 12, R - L, h - 42, rock("ALV")) + path([[L, y(0)], ...days.map((t) => [x(t), y(share(t))]), [R, y(0)]], `fill="${WATER}"`, true) + path(days.map((t) => [x(t), y(share(t))]), `fill="none" stroke="${INK}" stroke-width="2"`);
    s += [0, 0.25, 0.5, 0.75, 1].map((v) => word(L - 8, y(v) + 4, `${v * 100}%`, { at: "end", size: 12, fill: INK2 })).join("") + [30, 90, 180, 365].map((v) => rule(x(v), y(0), x(v), y(0) + 5) + word(x(v), h - 10, `Day ${v}`, { at: v === 365 ? "end" : "middle", size: 12, fill: INK2 })).join("");
    if (d === 1000) s += c.days.map((t, i) => gridMark(x(t), y(c.share[i]))).join("");
    if (at180 > 0.25) s += word(x(200), y(at180 * 0.45), "From the stream", { fill: WHITE, bold: 700, size: 15, at: "middle" }); if (at180 < 0.9) s += box(x(200) - 62, y(at180 + (1 - at180) / 2) - 16, 124, 23, WHITE) + word(x(200), y(at180 + (1 - at180) / 2), "From the sand", { bold: 700, size: 15, at: "middle" });
    return picture(w, h, s, `Share of pumping taken from a stream ${d} feet away over a year. On day 180 it is ${Math.round(100 * at180)} percent.`, ["ALV"]);
  });
}
