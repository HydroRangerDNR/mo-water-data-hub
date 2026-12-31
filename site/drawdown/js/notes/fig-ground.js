// Figures about the ground itself: reading a sand log, the Bootheel's layers, where the wells are, and what storage means.
import { word, rule, box, dot, path, picture, rock, linear, tens, arrow, INK, INK2, PALE, RULE, WHITE, WATER, GOLD } from "./draw.js";

// The two shaded faces of the cube of water in the storage drawing: river blue, darker on the side, lighter on top.
const WATER_SIDE = "#164563", WATER_TOP = "#4F86AD";
import { whole, value } from "../lib/format.js";
import { ROCKS, paintBed } from "../lib/rocks.js";

/** One driller's log, turned step by step into a value. */
export function river(at, data) {
  const code = { "fine sand": "WLX", "medium sand": "SEL", "sand and gravel": "ALV", gravel: "BVD" };
  at.title(`From a driller's words to a value: ${data.feet} feet of wet sand becomes ${value(data.map[1])} square feet a day`);
  at.note(`A real well log from the Missouri River bottoms near Kansas City, ${data.depth} feet deep with water at ${data.water} feet. Each bar is feet of wet sand times how fast water moves through that material. Sand above the water does not count.`);
  at.draw((w) => {
    const wide = w > 640, top = 30, H = 330, y = linear(0, data.depth, top, top + H), bw = wide ? 62 : 40, x0 = 36, words = x0 + bw + 14, bars = wide ? words + 210 : words + 148, biggest = Math.max(...data.rows.filter((r) => r.K).map((r) => r.wet_ft * r.K)), bx = linear(0, biggest, bars, w - (wide ? 74 : 50)), used = ["OCU", "SOIL", ...Object.values(code)];
    let s = word(0, 14, "Feet", { size: 12, fill: INK2 }) + word(words, 14, "What the driller wrote", { size: 12, bold: 600 }) + (wide ? word(bars, 14, "Feet of wet sand × feet a day it lets through", { size: 12, bold: 600 }) : word(bars, 14, "Feet × speed", { size: 12, bold: 600 }));
    for (const r of data.rows) { const a = y(r.from), b = y(r.to), c = r.material ? code[r.material] : r.from ? "OCU" : "SOIL", mid = (a + b) / 2; s += box(x0, a, bw, b - a, rock(c), `stroke="${INK}" stroke-width="1"`) + word(x0 - 6, a + 4, r.from, { at: "end", size: 11, fill: INK2 }) + word(words, mid + 4, r.words, { size: 13 });
      if (r.K) s += box(bars, mid - 9, bx(r.wet_ft * r.K) - bars, 18, rock(c), `stroke="${INK}" stroke-width="1"`) + word(bx(r.wet_ft * r.K) + 6, mid + 4, wide ? `${r.wet_ft} × ${Math.round(r.K)}` : value(r.wet_ft * r.K), { size: 12 }); }
    s += rule(x0 - 8, y(data.water), x0 + bw + 6, y(data.water), { color: WATER, width: 3 });
    const steps = [["Add the bars", data.plain], ["Thick sand carries less per foot", data.one], [`Raise to match real aquifer tests (${data.times} times)`, data.raised], ["Average with the logs and tested wells nearby", data.map[1]]], y0 = top + H + 40;
    steps.forEach(([t, v], i) => { const yy = y0 + i * 30; s += word(wide ? words : 0, yy, t, { size: 14 }) + word(w - 4, yy, value(v), { at: "end", bold: i === 3 ? 700 : 500, size: i === 3 ? 18 : 14, fill: i === 3 ? WATER : INK }) + rule(wide ? words : 0, yy + 9, w, yy + 9, { color: RULE, width: 1 }); });
    s += word(w - 4, y0 + 4 * 30, `Range on the map: ${value(data.map[0])} to ${value(data.map[2])}`, { at: "end", size: 13 });
    return picture(w, y0 + 134, s, `Log with ${data.rows.length} layers. Bars add to ${data.plain}, then ${data.one} after the thickness step, ${data.raised} after matching real tests, ${data.map[1]} on the map.`, used);
  });
}

/** The Bootheel in cross section, painted from the map's own layers. */
export function bootheel(at, data) {
  // Where a layer is missing it has no thickness, so the next one down comes up to meet the one above.
  const order = ["SEL", "WLX", "PCC", "MCN"], layers = Object.fromEntries(order.map((u) => [u, { top: [], bot: [] }]));
  data.lon.forEach((_, k) => { let deep = 0; for (const u of order) { const L = data.layers[u], there = L.top[k] !== null; layers[u].top[k] = deep; deep = there ? Math.max(deep, L.bot[k]) : deep; layers[u].bot[k] = deep; } });
  at.title("Three sands, one above the other, with clay between the two deep ones");
  at.note("A real slice of the map from the Ozark edge (left) to the Mississippi River (right) along latitude 36.6 north. Depth is drawn many times taller than distance. The numbers are each sand's low, middle and high value, in square feet a day, near the middle of the slice. Where the shallow sand is missing, an older sand is at the surface.");
  at.paint((c, w, k) => {
    const from = data.lon.findIndex((v) => v > -90.22), lon = data.lon.slice(from), h = w > 640 ? 400 : 330, L = 44 * k, W = w * k, x = linear(lon[0], lon.at(-1), L, W), y = linear(0, 1900, 26 * k, h * k), i = (px) => Math.min(lon.length - 1, Math.max(0, (px - L) / (W - L) * (lon.length - 1)));
    const get = (list) => (px) => { const t = i(px), a = Math.floor(t), b = Math.min(lon.length - 1, a + 1), p = list[a + from], q = list[b + from]; return y(p === null ? q ?? 0 : q === null ? p : p + (q - p) * (t - a)); };
    paintBed(c, "OZM", L, W, get(layers.MCN.bot), () => h * k, 15 * k, 1.1 * k);
    for (const u of ["MCN", "PCC", "WLX", "SEL"]) paintBed(c, u, L, W, get(layers[u].top), get(layers[u].bot), 13 * k, 1.1 * k);
    const say = (lonAt, u, extra = 0) => [x(lonAt) / k, (get(layers[u].top)(x(lonAt)) + get(layers[u].bot)(x(lonAt))) / 2 / k + extra], v = data.values, two = (n) => whole(+n.toPrecision(2)), roomy = w > 640, full = (u) => `${two(v[u][0])} to ${two(v[u][2])}, middle ${two(v[u][1])}`, line = (u) => (roomy ? full(u) : ""), at2 = w > 640 ? -89.86 : -89.98;
    const casing = (lonAt, to) => { const px = x(lonAt), yy = y(to); c.strokeStyle = INK; c.lineWidth = 6 * k; c.beginPath(); c.moveTo(px, 20 * k); c.lineTo(px, yy); c.stroke(); c.fillStyle = GOLD; c.fillRect(px - 8 * k, 10 * k, 16 * k, 13 * k); c.lineWidth = 1.5 * k; c.strokeRect(px - 8 * k, 10 * k, 16 * k, 13 * k); };
    casing(-89.56, 130); casing(-89.47, 1420);
    if (!roomy) at.say(`Shallow sand ${full("SEL")}. Wilcox ${full("WLX")}. McNairy ${full("MCN")}.`);
    return { height: h, plates: [["Shallow sand and gravel", line("SEL"), ...say(at2, "SEL", 6)], ["Wilcox sand", line("WLX"), ...say(at2 + 0.1, "WLX")], ["Porters Creek clay", roomy ? "Seals the two deep sands apart" : "", ...say(at2 + 0.02, "PCC")], ["McNairy sand", line("MCN"), ...say(at2 + 0.06, "MCN")], ["Ozark rock", roomy ? "Under all the sands" : "", ...say(at2 - 0.16, "MCN", 118)], [roomy ? "Farm well" : "Farm", "", x(-89.56) / k - 4, 0, "above"], [roomy ? "City well" : "City", "", x(-89.47) / k + 4, 0, "above right"]], ticks: [0, 500, 1000, 1500].map((d) => [`${whole(d)} ft`, y(d) / k]) };
  }, "Cross section of the Bootheel with shallow sand, Wilcox sand, Porters Creek clay and McNairy sand dipping east.", (w) => (w > 640 ? 400 : 330));
}

/** Where the wells are, and what "center of a section" means. */
export function wells(at, data, more) {
  at.title(`${whole(data.total)} wells, and how close a rough dot is`);
  at.note(`On the map, darker means more wells in that block of about 4 by 3 miles. The square is one survey section, a mile on each side. About 29,000 wells are drawn at its center because the record gives nothing closer. Of 98 we could check, half were inside the small circle and nine in ten inside the large one.`);
  at.draw((w) => {
    const wide = w > 640, mw = wide ? w * 0.6 : w, sx = mw / data.cols * 0.985, rows = 82, h1 = sx * 1.275 * rows, y = (r) => h1 - r * sx * 1.275, top = Math.max(...data.count); let s = "";
    for (let r = 0; r < rows; r++) for (let c = 0; c < data.cols; c++) { const n = data.count[r * data.cols + c]; if (n) s += `<rect x="${(c * sx).toFixed(1)}" y="${y(r + 1).toFixed(1)}" width="${(sx + 0.3).toFixed(1)}" height="${(sx * 1.275 + 0.3).toFixed(1)}" fill="${INK}" fill-opacity="${(0.08 + 0.92 * Math.sqrt(Math.min(1, n / 220))).toFixed(2)}"/>`; }
    if (more?.length) for (const ring of more) s += path(ring.map(([lon, lat]) => [(lon + 96) * 16 * sx, y((lat - 35.75) * 16)]), `fill="none" stroke="${INK}" stroke-width="1.6"`);
    const side = wide ? Math.min(w * 0.33, h1 * 0.9) : Math.min(w * 0.8, 300), X = wide ? w - side - 2 : (w - side) / 2, Y = wide ? (h1 - side) / 2 : h1 + 40, k = side / 5280, cx = X + side / 2, cy = Y + side / 2, q = data.section_check;
    s += box(X, Y, side, side, WHITE, `stroke="${INK}" stroke-width="2"`) + [1, 2, 3].map((i) => rule(X + side * i / 4, Y, X + side * i / 4, Y + side, { color: RULE, width: 0.8 }) + rule(X, Y + side * i / 4, X + side, Y + side * i / 4, { color: RULE, width: 0.8 })).join("");
    s += `<clipPath id="sec"><rect x="${X}" y="${Y}" width="${side}" height="${side}"/></clipPath>` + dot(cx, cy, q.nine_in_ten_within_ft * k, PALE, 'fill-opacity=".55" clip-path="url(#sec)"') + dot(cx, cy, q.nine_in_ten_within_ft * k, "none", `stroke="${INK}" stroke-width="1.4" clip-path="url(#sec)"`) + dot(cx, cy, q.half_within_ft * k, "none", `stroke="${INK}" stroke-width="1.4" stroke-dasharray="6 5"`) + dot(cx, cy, 6, INK);
    s += word(cx, cy + 24, "Drawn here", { at: "middle", bold: 700 }) + word(cx, cy - q.half_within_ft * k + 34, "Half within 2,000 ft", { at: "middle", size: 12 }) + word(cx, Y + 16, "9 in 10 within 3,200 ft", { at: "middle", size: 12 }) + word(cx, Y + side + 20, "One mile", { at: "middle", size: 12, fill: INK2 }) + rule(X, Y + side + 15, cx - 34, Y + side + 15) + rule(cx + 34, Y + side + 15, X + side, Y + side + 15);
    return picture(w, wide ? Math.max(h1, Y + side + 28) : Y + side + 30, s, `Map of well density across Missouri, and a one-mile section showing that half of the checked rough wells were within 2,000 feet of their true place.`);
  });
}

/** Storage, drawn to scale: a cubic foot of ground, and the water it gives up. */
export function storage(at) {
  at.title("After months of pumping, a cubic foot of river sand gives up a gallon and a half. Ozark rock under shale gives a teaspoon and a half.");
  at.note("The cubes are drawn to the same scale. The patterned cube is one cubic foot of ground, and the blue cube is the water it gives up when the level falls one foot. Below, each setting has two bars from the low to the high value the tool uses. The thin one is for the first day of pumping and the thick one is for months. The dark mark is the middle value, which varies from place to place where Ozark rock is at the surface.");
  at.draw((w) => {
    const wide = w > 640, u = Math.min(150, w * (wide ? 0.17 : 0.3)), top = 20; // u = one foot in pixels
    const cube = (x, y, a, front, side, lid) => { const d = a * 0.36; return path([[x, y], [x + a, y], [x + a, y + a], [x, y + a]], `fill="${front}" stroke="${INK}" stroke-width="1.6"`, true) + path([[x, y], [x + d, y - d], [x + a + d, y - d], [x + a, y]], `fill="${lid}" stroke="${INK}" stroke-width="1.6"`, true) + path([[x + a, y], [x + a + d, y - d], [x + a + d, y + a - d], [x + a, y + a]], `fill="${side}" stroke="${INK}" stroke-width="1.6"`, true); };
    const base = top + u * 1.36, pair = (x, code, S, name, amount) => { const a = u * Math.cbrt(S), wx = x + u * 1.36 + 26; return cube(x, base - u, u, rock(code), rock(code), ROCKS[code].fill) + cube(wx, base - a, a, WATER, WATER_SIDE, WATER_TOP) + word(x, base + 24, name, { bold: 700, size: 15 }) + word(x, base + 43, amount, { size: 13 }); };
    let s = pair(0, "ALV", 0.2, "River sand, draining", "0.2 of its volume, 1.5 gallons") + (wide ? pair(w * 0.52, "OZL", 0.00025, "Ozark rock under shale", "0.00025 of its volume, 1.5 teaspoons") : ""), y0 = base + 84;
    if (!wide) { s += `<g transform="translate(0 ${base + 60})">${pair(0, "OZL", 0.00025, "Ozark rock under shale", "0.00025 of its volume, 1.5 teaspoons")}</g>`; y0 += base + 60; }
    const rows = [["Big-river sand", "ALV", [0.001, 0.01, 0.17], [0.1, 0.2, 0.25]], ["Small-valley sand", "ALV", [0.001, 0.01, 0.17], [0.05, 0.15, 0.2]], ["Lowlands sand", "SEL", [0.0001, 0.001, 0.002], [0.1, 0.2, 0.3]], ["Ozark rock at the surface", "OZM", [0.0001, 0.001, 0.01], [0.0002, [0.003, 0.01], 0.02]], ["Ozark rock under shale", "OZL", [0.00004, 0.0001, 0.0003], [0.0001, 0.00025, 0.002]]], L = wide ? 190 : 0, x = tens(0.00003, 0.5, L + 8, w - 12), rh = wide ? 46 : 62, middle = (mid, y, h) => (Array.isArray(mid) ? box(x(mid[0]), y - h, x(mid[1]) - x(mid[0]), h * 2, INK) : rule(x(mid), y - h, x(mid), y + h, { width: 4 }));
    s += [0.0001, 0.001, 0.01, 0.1].map((v) => rule(x(v), y0 + 12, x(v), y0 + 20 + rows.length * rh, { color: RULE, width: 0.8 }) + word(x(v), y0 + 4, String(v), { at: "middle", size: 12, fill: INK2 })).join("");
    rows.forEach(([name, code, first, long], i) => { const y = y0 + 40 + i * rh + (wide ? 0 : 14); s += word(0, wide ? y + 4 : y - 20, name, { size: 14 }) + box(x(first[0]), y - 13, x(first[2]) - x(first[0]), 6, rock(code), `stroke="${INK}" stroke-width="1"`) + middle(first[1], y - 10, 5) + box(x(long[0]), y - 3, x(long[2]) - x(long[0]), 16, rock(code), `stroke="${INK}" stroke-width="1"`) + middle(long[1], y + 5, 11); });
    return picture(w, y0 + 26 + rows.length * rh, s, "Two cubes of ground with the water each gives up, drawn to scale, and the storage range used in five settings.", ["ALV", "SEL", "OZM", "OZL"]);
  });
}
