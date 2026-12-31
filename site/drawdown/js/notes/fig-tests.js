// Figures that show a test: what was predicted beside what was found.
import { word, rule, box, dot, path, picture, rock, linear, tens, choices, INK, INK2, PALE, AREA, RULE, WHITE, WATER } from "./draw.js";
import { whole } from "../lib/format.js";
import { ROCKS, UNIT_ORDER } from "../lib/rocks.js";

const middle = (list) => { const s = [...list].sort((a, b) => a - b); return s[s.length >> 1]; };

/** Rock column: the driller's log beside what the map said, for hidden wells. */
export function column(at, data) {
  at.title("What the log found beside what the map said, for wells the map had never seen");
  const say = (n) => at.note(`${["", "", "", "", "Four", "", "", "Seven", "", "", "Ten"][n]} of the 40 hidden wells with four or more tested layer tops, picked evenly from the closest match to the farthest. Lines join the same layer top. The number is the well's typical miss. "Hidden" means drilled since 2016 and kept out of the map until the test was done.`);
  const sorted = [...data.wells].sort((a, b) => a.miss - b.miss);
  at.draw((w) => {
    const n = w > 760 ? 10 : w > 560 ? 7 : 4; say(n);
    const wells = Array.from({ length: n }, (_, i) => sorted[Math.round(i * (sorted.length - 1) / (n - 1))]), h = 430, left = 44, deep = Math.max(...wells.map((x) => x.depth)), y = linear(0, deep, 34, h - 52), step = (w - left) / n, bar = Math.min(30, step * 0.34), used = new Set();
    let s = [0, 500, 1000, 1500, 2000, 2500].filter((v) => v <= deep).map((v) => rule(left - 6, y(v), w, y(v), { color: RULE, width: 1 }) + word(left - 10, y(v) + 4, whole(v), { at: "end", size: 12, fill: INK2 })).join("");
    wells.forEach((v, i) => {
      const x = left + i * step + step * 0.5 - bar * 1.25, x2 = x + bar * 1.5, moved = Object.fromEntries(v.map.map(([u, real, map]) => [u, { real, map }])), stack = v.stack.filter(([u]) => UNIT_ORDER.includes(u) || u === "OVB");
      const color = (u) => { const c = u === "OVB" ? "SOIL" : u; used.add(c); return rock(c); };
      stack.forEach(([u, a, b], k) => {
        s += box(x, y(a), bar, y(b) - y(a), color(u), `stroke="${INK}" stroke-width=".8"`);
        const near = (code, real) => (code && moved[code] && Math.abs(moved[code].real - real) < 3 ? moved[code].map : real), top = near(u, a), next = stack[k + 1], end = next ? near(next[0], b) : b;
        s += box(x2, y(Math.max(0, top)), bar, y(Math.min(end, v.depth)) - y(Math.max(0, top)), color(u), `stroke="${INK}" stroke-width=".8"`);
        if (moved[u] && Math.abs(moved[u].real - a) < 3) s += rule(x + bar, y(a), x2, y(Math.max(0, moved[u].map)), { width: 1.4 });
      });
      s += word(x + bar / 2, 26, "Log", { at: "middle", size: 12 }) + word(x2 + bar / 2, 26, "Map", { at: "middle", size: 12 }) + word(x + bar * 1.25, y(v.depth) + 18, `${v.miss} ft`, { at: "middle", bold: 700, size: 14 });
    });
    s += word(0, 12, "Feet deep", { size: 12, fill: INK2 });
    at.key([...used].sort((a, b) => UNIT_ORDER.indexOf(a) - UNIT_ORDER.indexOf(b)).map((c) => [c, ROCKS[c].short]));
    return picture(w, h, s, `Rock columns of ${n} hidden wells, log beside map. Typical misses run from ${wells[0].miss} to ${wells[n - 1].miss} feet.`, [...used]);
  });
}

/** Bedrock values: predicted against measured for every hidden well. */
export function values(at, data) {
  const RANGE = [0.3, 300000]; let pick = "all", hold = null;
  const groups = [["all", "All rock"], ["OZL", "Lower Ozark"], ["OZM", "Middle Ozark"], ["OZU", "Upper Ozark"], ["MIS", "Mississippian"], ["PEN", "Pennsylvanian"], ["STF", "St. Francois"]];
  choices(at.controls, { label: "Show wells in", options: groups, value: "all", change: (v) => { pick = v; hold = null; at.redraw(); } });
  at.note("Each dot is one tested well that was hidden along with its whole 20-mile square. On the dark line the map was exactly right. In the pale band it was within the typical miss. Values are square feet a day, for the rock that well is open to. Point at a dot to read it.");
  at.draw((w) => {
    const list = data.wells.filter((x) => pick === "all" || x[3] === pick), miss = 10 ** middle(list.map((x) => Math.abs(x[1] - x[0]))), h = Math.min(560, Math.max(330, w * 0.62)), L = 62, B = h - 50, x = tens(2, 30000, L, w - 8), y = tens(...RANGE, B, 10), marks = [1, 10, 100, 1000, 10000, 100000];
    at.title(`Half of the ${whole(list.length)} hidden ${pick === "all" ? "" : groups.find((g) => g[0] === pick)[1] + " "}wells came within ${miss.toFixed(1)} times of the map`);
    let s = path([[x(2), y(2 / miss)], [x(30000), y(30000 / miss)], [x(30000), y(30000 * miss)], [x(2), y(2 * miss)]], `fill="${PALE}"`, true);
    for (const m of marks) s += (m > 2 && m < 30000 ? rule(x(m), 10, x(m), B, { color: RULE, width: 0.8 }) + word(x(m), B + 18, whole(m), { at: "middle", size: 12, fill: INK2 }) : "") + rule(L, y(m), w - 8, y(m), { color: RULE, width: 0.8 }) + word(L - 8, y(m) + 4, whole(m), { at: "end", size: 12, fill: INK2 });
    s += path([[x(2), y(2)], [x(30000), y(30000)]], `fill="none" stroke="${INK}" stroke-width="2"`);
    s += `<g fill="${INK}" fill-opacity="${pick === "all" ? 0.34 : 0.55}">${list.map((v) => `<circle cx="${x(10 ** v[0]).toFixed(1)}" cy="${y(10 ** v[1]).toFixed(1)}" r="${pick === "all" ? 2.2 : 3}"/>`).join("")}</g>`;
    s += word((L + w) / 2, h - 6, "What the map said", { at: "middle", bold: 600 }) + word(14, B / 2, "What the well measured", { at: "middle", bold: 600, turn: -90 });
    if (hold) s += dot(x(10 ** hold[0]), y(10 ** hold[1]), 6, WHITE, `stroke="${INK}" stroke-width="2"`);
    at.point((px, py) => {
      let best = null, d2 = 400; for (const v of list) { const d = (x(10 ** v[0]) - px) ** 2 + (y(10 ** v[1]) - py) ** 2; if (d < d2) { d2 = d; best = v; } }
      if (best === hold) return; hold = best; at.redraw();
      at.say(best ? `${ROCKS[best[3]].short}: the map said ${whole(+(10 ** best[0]).toPrecision(2))}, the well measured ${whole(+(10 ** best[1]).toPrecision(2))}. Off by ${(10 ** Math.abs(best[1] - best[0])).toFixed(1)} times.` : "");
    });
    return picture(w, h, s, `Scatter of predicted against measured for ${list.length} hidden wells. Typical miss ${miss.toFixed(2)} times.`);
  });
}

/** The range: 100 hidden wells at a time, in or out. */
export function range(at, data, more) {
  let set = 7; const total = data.wells, inside = (v) => Math.abs(v[1] - v[0]) <= v[2], all = Math.round(100 * total.filter(inside).length / total.length), groupsIn = more.groups.filter((g) => Math.abs(g[0]) <= g[1]).length;
  const button = document.createElement("button"); button.type = "button"; button.className = "line"; button.textContent = "Show another set"; button.addEventListener("click", () => { set = (set + 1) % 26; at.redraw(); }); at.controls.append(button);
  at.note(`Each pale bar is the range the map gave a hidden well, low to high. The mark is what the well measured: dark if it fell inside, white if it fell outside. Over all 2,601 wells ${all} percent fall inside. The middle strip does the same for the area range, on ${more.groups.length} hidden groups of Ozark wells, where "equal" means the map was exactly right. It was run on the first version. The bottom strip shows ${more.sites.length} places with a true aquifer test, each left out in turn. The one in Audrain County pumped a single well for 24 hours.`);
  at.draw((w) => {
    const n = w > 620 ? 100 : 50, jump = Math.floor(total.length / n), list = Array.from({ length: n }, (_, i) => total[(i * jump + set * 3) % total.length]).sort((a, b) => a[0] - b[0]), hit = list.filter(inside).length, L = 62, H = 300, y = tens(0.3, 300000, H, 8), step = (w - L) / n;
    at.title(`In this set of ${n} hidden wells, ${hit} fall inside the range the map gave them`);
    let s = [1, 10, 100, 1000, 10000, 100000].map((m) => rule(L, y(m), w, y(m), { color: RULE, width: 0.8 }) + word(L - 8, y(m) + 4, whole(m), { at: "end", size: 12, fill: INK2 })).join("");
    list.forEach((v, i) => { const x = L + (i + 0.5) * step, ok = inside(v); s += box(x - step * 0.36, y(10 ** (v[0] + v[2])), step * 0.72, y(10 ** (v[0] - v[2])) - y(10 ** (v[0] + v[2])), PALE) + dot(x, y(10 ** v[1]), Math.min(3.6, step * 0.42), ok ? INK : WHITE, ok ? "" : `stroke="${INK}" stroke-width="1.6"`); });
    s += word(L, H + 20, w > 620 ? "One-spot range: 1 bar is 1 hidden well, square feet a day" : "One-spot range, 1 bar per hidden well", { size: 13, bold: 600 });
    const top = H + 46, bot = top + 120, g = more.groups, gs = (w - L) / g.length, gy = linear(1.35, -1.05, top, bot);
    s += [["10 × map", 1], ["equal", 0], ["0.1 × map", -1]].map(([t, v]) => rule(L, gy(v), w, gy(v), { color: v ? RULE : INK, width: v ? 0.8 : 1 }) + word(L - 8, gy(v) + 4, t, { at: "end", size: 12, fill: INK2 })).join("");
    g.forEach((v, i) => { const x = L + (i + 0.5) * gs, ok = Math.abs(v[0]) <= v[1]; s += box(x - gs * 0.36, gy(v[1]), gs * 0.72, gy(-v[1]) - gy(v[1]), PALE) + dot(x, gy(v[0]), Math.min(3.6, gs * 0.42), ok ? INK : WHITE, ok ? "" : `stroke="${INK}" stroke-width="1.6"`); });
    s += word(L, bot + 22, `Area range, first version: ${groupsIn} of ${g.length}${w > 620 ? " hidden groups inside" : " groups"}`, { size: 13, bold: 600 });
    const sites = [...more.sites].sort((a, b) => a[1] - b[1]), siteIn = sites.filter((v) => v[4]).length, y0 = bot + 52, rh = 24, wide = w > 620, sx = tens(1, 100000, wide ? 250 : L + 70, w - 8);
    s += word(0, y0, `Area range: ${siteIn} of ${sites.length} true aquifer tests inside${wide ? ", each left out in turn" : ""}`, { size: 13, bold: 600 }) + [1, 10, 100, 1000, 10000, 100000].filter((m) => wide || [1, 100, 10000].includes(m)).map((m) => rule(sx(m), y0 + 26, sx(m), y0 + 34 + sites.length * rh, { color: RULE, width: 0.8 }) + word(sx(m), y0 + 20, whole(m), { at: m === 100000 ? "end" : "middle", size: 12, fill: INK2 })).join("");
    sites.forEach((v, i) => { const yy = y0 + 44 + i * rh; s += word(0, yy + 4, wide ? v[0] : v[0].replace("Springfield city field", "Springfield city").replace(/ Trend mines| \(.*\)|Southeast |, (Oklahoma|Kansas)| County/g, ""), { size: 13 }) + box(sx(Math.max(1, v[2])), yy - 7, sx(v[3]) - sx(Math.max(1, v[2])), 14, PALE) + dot(sx(v[1]), yy, 4.6, v[4] ? INK : WHITE, v[4] ? "" : `stroke="${INK}" stroke-width="1.8"`); });
    return picture(w, y0 + 40 + sites.length * rh, s, `${hit} of ${n} hidden wells inside the one-spot range. ${groupsIn} of ${g.length} hidden groups and ${siteIn} of ${sites.length} true aquifer tests inside the area range.`);
  });
}

/** Buried valleys: 100 hidden holes inside the mapped channel, 100 outside. */
export function drift(at) {
  at.title("Inside a mapped channel, 56 of 100 hidden holes found thick sand. Outside, about 2 did.");
  at.note("Each stick is one hidden drill hole through the glacial clay. Gold-brown at the bottom means the driller found 10 feet or more of sand below 40 feet. Drawn from 164 hidden holes inside the mapped channels and the rest of the 8,033 logs outside, each shown per 100.");
  at.draw((w) => {
    const two = w > 640, bw = two ? (w - 60) / 2 : w, cols = two ? 25 : 20, rows = 100 / cols, step = bw / cols, tall = 52, gap = 14, blockH = rows * (tall + gap), h = two ? blockH + 40 : 2 * (blockH + 48);
    const block = (x0, y0, hits, title) => { let s = word(x0, y0 + 14, title, { bold: 700, size: 15 }); for (let i = 0; i < 100; i++) { const found = Math.floor((i * 37 % 100)) < hits, x = x0 + (i % cols) * step + step * 0.2, y = y0 + 28 + Math.floor(i / cols) * (tall + gap), bar = step * 0.6; s += box(x, y, bar, tall, rock("DRF"), `stroke="${INK}" stroke-width=".9"`) + (found ? box(x, y + tall * 0.55, bar, tall * 0.45, rock("BVD"), `stroke="${INK}" stroke-width=".9"`) : ""); } return s; };
    return picture(w, h, block(0, 0, 56, "Inside a mapped buried valley: 56 of 100") + block(two ? bw + 60 : 0, two ? 0 : blockH + 48, 2, "Outside: about 2 of 100"), "Two sets of 100 drill holes. 56 inside mapped buried valleys found thick sand, about 2 outside.", ["DRF", "BVD"]);
  });
}

/** Five sites in the USGS Ozark model: how far off each formula was. */
export function bench(at, data) {
  let days = 180; choices(at.controls, { label: "Days of pumping", options: [["180", "180 days"], ["365", "365 days"]], value: "180", change: (v) => { days = +v; at.redraw(); } });
  at.title("With leakage counted, the formula stays close to the USGS model. Without it, it always runs high.");
  at.note("Zero is the drop in the USGS model. The solid mark is the leaky formula and the white mark is the formula with no leakage, both given the model's own rock values. The pale bar is how much the model itself varies by direction around the well.");
  at.draw((w) => {
    const rows = data.rows.filter((r) => r.days === days && r.mi <= 2), L = w > 600 ? 170 : 104, x = linear(-25, 100, L, w - 22), rh = 34, top = 56, h = top + rows.length * rh + 24; let s = "";
    for (const v of w > 600 ? [-20, 0, 20, 40, 60, 80, 100] : [-20, 0, 40, 80]) s += rule(x(v), top - 12, x(v), h - 22, { color: v ? RULE : INK, width: v ? 0.8 : 2 }) + word(x(v), top - 20, v ? `${v > 0 ? "+" : ""}${v}%` : "Model", { at: "middle", size: 12, fill: v ? INK2 : INK, bold: v ? 400 : 700 });
    s += word(x(0) - 10, 14, "Too low", { at: "end", size: 12, fill: INK2 }) + word(x(0) + 10, 14, "Too high", { size: 12, fill: INK2 });
    rows.forEach((r, i) => { const y = top + i * rh + 12, off = (v) => 100 * (v / r.model - 1); if (i % 2 === 0) s += word(0, y + 4, r.site + (w > 600 ? " County" : ""), { bold: 700, size: 14 }) + (i ? rule(0, y - rh / 2 - 1, w, y - rh / 2 - 1, { color: RULE, width: 1 }) : "");
      s += word(L - 12, y + 4, `${r.mi} mi`, { at: "end", size: 12, fill: INK2 }) + box(x(off(r.low)), y - 6, x(off(r.high)) - x(off(r.low)), 12, PALE) + rule(x(off(r.leaky)), y, x(off(r.theis)), y, { color: INK, width: 1 }) + dot(x(off(r.theis)), y, 5.5, WHITE, `stroke="${INK}" stroke-width="2"`) + dot(x(off(r.leaky)), y, 6, INK); });
    at.marks([["solid", "Leaky formula (used where shale is mapped)"], ["hollow", "No leakage"], ["band", "Model, by direction"]]);
    return picture(w, h, s, `Percent difference from the USGS model at five sites after ${days} days: ${rows.map((r) => `${r.site} ${r.mi} mile leaky ${Math.round(100 * (r.leaky / r.model - 1))} percent, no leakage ${Math.round(100 * (r.theis / r.model - 1))} percent`).join("; ")}.`);
  });
}

/**
 * The reviewed county values beside the statewide grid's two ranges in each county. cmp comes from values.js
 * compareCounties: one row per county, ordered from the tightest rock to the most open, and the counts worked out there.
 */
export function counties(at, data, cmp) {
  if (!cmp) {
    at.title("The county values beside the statewide grid are not available");
    at.note("This drawing needs the values file, data/values/county_values.json, and it did not open.");
    at.draw(() => "<p>Not available.</p>"); return;
  }
  const rows = cmp.rows, sum = cmp.summary, central = (r) => r.workbook[1], inArea = (r) => r.area[0] <= central(r) && central(r) <= r.area[2]; let hold = null;
  at.title(`The workbook's central value falls inside the statewide grid's one-spot range in ${sum.inside_spot} of ${sum.counties} counties, and inside the tighter area range in ${sum.inside_area}`);
  at.note("One bar per county, at the middle of the statewide grid's values inside the county line. The pale bar is the range for one new well, and the darker bar is the tighter range for the average rock, which sets the drop at a distance. The mark is the workbook's reviewed central value, open where it falls outside the area range. Counties run from the tightest rock to the most open. Point at one to read it.");
  at.draw((w) => {
    const L = 62, H = 340, y = tens(10, 100000, H, 10), step = (w - L) / rows.length, clamp = (v) => Math.max(10, v);
    const bar = ([low, , high], i, wide, fill) => box(L + (i + 0.5) * step - step * wide, y(clamp(high)), step * wide * 2, y(clamp(low)) - y(clamp(high)), fill);
    let s = [10, 100, 1000, 10000, 100000].map((m) => rule(L, y(m), w, y(m), { color: RULE, width: 0.8 }) + word(L - 8, y(m) + 4, whole(m), { at: "end", size: 12, fill: INK2 })).join("");
    rows.forEach((r, i) => {
      const x = L + (i + 0.5) * step, ok = inArea(r); if (hold === i) s += box(x - step / 2, 4, step, H - 4, WHITE);
      s += bar(r.spot, i, 0.36, PALE) + bar(r.area, i, 0.36, AREA) + rule(x - step * 0.36, y(r.area[1]), x + step * 0.36, y(r.area[1]), { color: WATER, width: 2 })
        + dot(x, y(clamp(central(r))), Math.min(4.4, step * 0.4), ok ? INK : WHITE, ok ? "" : `stroke="${INK}" stroke-width="1.6"`);
    });
    s += word(L, H + 22, `${sum.counties} counties, square feet a day`, { bold: 600 });
    at.marks([["solid", "Workbook's central value"], ["water", "Grid's middle value"], ["area", "Area range"], ["band", "One-spot range"]]);
    at.point((px) => { const i = Math.floor((px - L) / step), next = rows[i] ? i : null; if (next === hold) return; hold = next; at.redraw(); const r = rows[next]; at.say(r ? `${r.county} County (${r.method}): the workbook's central value ${whole(central(r))}, the grid's ${whole(r.area[1])}, area range ${whole(r.area[0])} to ${whole(r.area[2])}.` : ""); });
    return picture(w, H + 32, s, `The workbook's central value inside the one-spot range in ${sum.inside_spot} and the area range in ${sum.inside_area} of ${sum.counties} counties.`);
  });
}
