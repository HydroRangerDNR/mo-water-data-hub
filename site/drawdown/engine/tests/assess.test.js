// Tests for the site engine: node --test engine/tests/assess.test.js
// Numbers in assess_check.json were worked out separately in Python (assess_check.py). The USGS model numbers come from model-bench.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { loadSite, placeAlong } from "../site.js";
import { assess, dropsOnDay, sectionAt } from "../assess.js";
import { fieldPlan } from "../capacity.js";
import { columnAt } from "../column.js";
import { unitForDepth } from "../pumpedwell.js";
import { suggestWell } from "../likely.js";
import { RIVERBED } from "../riverbed.js";

const app = new URL("../../", import.meta.url).pathname, get = (path) => JSON.parse(readFileSync(app + path)), near = (a, b, share, floor = 0) => Math.abs(a - b) <= share * Math.max(Math.abs(b), floor);
const sites = get("engine/tests/assess_sites.json").sites, loaded = new Map();
const siteOf = (id) => { const s = sites.find((x) => x.id === id); if (!loaded.has(id)) loaded.set(id, loadSite(s, { radius_mi: 5, get })); return loaded.get(id).then((site) => [s, site]); };

test("21 places agree with the separate Python calculation", async () => {
  const check = get("engine/tests/assess_check.json").rows;
  assert.equal(check.length, sites.length);
  for (const row of check) {
    const [s, site] = await siteOf(row.id), r = assess({ ...s, rate_gpd: row.rate_gpd }, site);
    assert.equal(r.method.code, row.method, row.id);
    assert.ok(near(r.values.T.p50, row.T_from_grids, 0.005), `${row.id}: T ${r.values.T.p50} against ${row.T_from_grids} from the grids`);
    assert.ok(row.one_input_worst_pct < 0.02, `${row.id}: one input at a time ${row.one_input_worst_pct}%`);
    r.rings.forEach((q, i) => ["p10", "p50", "p90"].forEach((p, k) => assert.ok(Math.abs(q[p] - row.python[i][k]) <= Math.max(0.1, (p === "p50" ? 0.06 : 0.16) * row.python[i][k]), `${row.id} ring ${q.mi} ${p}: ${q[p]} against ${row.python[i][k]}`)));
  }
});

test("every method is used in those places", () => {
  const used = new Set(get("engine/tests/assess_check.json").rows.map((r) => r.method));
  for (const code of ["A1", "A2", "A3", "B1", "B2", "B3", "B4", "B5", "B6", "D1", "D2"]) assert.ok(used.has(code), code);
});

test("with the USGS model's own rock values, drops at 1 and 2 miles come within 25 percent of the model", async (t) => {
  const file = (process.env.WATER_LAB ?? "") + "/model-bench/bench_results.json"; if (!process.env.WATER_LAB || !existsSync(file)) return t.skip("set WATER_LAB to the folder that holds model-bench");
  const spots = { "A Vernon": [38.0191, -94.2937], "B Greene": [37.21, -93.29], "C Howell": [36.73, -91.85], "D Jasper": [37.17, -94.31], "E Phelps": [37.95, -91.77] }, misses = [];
  for (const row of JSON.parse(readFileSync(file)).filter((r) => r.ring_mi <= 2)) {
    const [lat, lon] = spots[row.site], site = await loadSite({ lat, lon }, { radius_mi: 5, get }), column = columnAt(site, lat, lon).column, deep = column.find((l) => l.code === "OZL");
    const r = assess({ lat, lon, depth_ft: deep.bot_ft - 5, rate_gpd: row.rate, days: row.days, T_override: row.T_within_2mi, S_override: row.S, leakance_override: row.leakance }, site), ours = r.rings.find((q) => q.mi === row.ring_mi).p50;
    assert.ok(near(ours, row.leaky_T_within_2mi, 0.001), `${row.site}: same formula, ${ours} against ${row.leaky_T_within_2mi}`);
    misses.push(ours / row.model_mean - 1);
    assert.ok(Math.abs(ours / row.model_mean - 1) < 0.25, `${row.site} ${row.days} days ${row.ring_mi} mi: ${ours} against the model's ${row.model_mean}`);
  }
  const average = misses.reduce((a, b) => a + Math.abs(b), 0) / misses.length; t.diagnostic(`average miss ${(100 * average).toFixed(1)} percent over ${misses.length} comparisons, worst ${(100 * Math.max(...misses.map(Math.abs))).toFixed(1)}`);
  assert.ok(average < 0.1);
});

test("the largest rate gives back the limit, with thinning, walls and other wells", async () => {
  for (const id of ["vernon", "springfield", "sikeston", "neosho", "buried_valley", "st_joseph"]) {
    const [s, site] = await siteOf(id);
    for (const others of [[], [{ ...placeAlong(s, 2, 45), rate_gpd: 300000 }]]) {
      const r = assess({ ...s, others }, site); if (!r.solve.max_rate_gpd) continue;
      const again = assess({ ...s, others, rate_gpd: r.solve.max_rate_gpd }, site), at = again.neighbors.find((n) => n.id === r.solve.controlling_id);
      assert.ok(r.solve.at_well_limit ? at.drop.p50 <= 10.1 : near(at.drop.p50, 10, 0.005), `${id}: ${at.drop.p50}`);
      for (const n of again.neighbors) if (n.drop && !again.solve.left_out.includes(n.id)) assert.ok(n.drop.p50 <= 10.1, `${id} ${n.id}`);
    }
  }
});

test("a second well adds its own drop", async () => {
  const [s, site] = await siteOf("vernon"), there = placeAlong(s, 1, 90), fixed = { T_override: 3000, S_override: 0.0002, leakance_override: 0 };
  const alone = assess({ ...s, ...fixed }, site), both = assess({ ...s, ...fixed, others: [{ ...there, rate_gpd: 1000000 }] }, site), atOwn = assess({ ...s, ...fixed, rate_gpd: 1000000 }, site);
  assert.ok(both.rings[4].p50 > 1.9 * alone.rings[4].p50 && both.rings[4].p50 < 2.6 * atOwn.rings[4].p50);
});

test("a depth to bedrock from the user moves the top of rock and leaves deeper contacts in place", async () => {
  const [s, site] = await siteOf("kirksville"), before = columnAt(site, s.lat, s.lon).column, after = columnAt(site, s.lat, s.lon, 200).column, top = (c, code) => c.find((l) => l.code === code).top_ft;
  assert.equal(top(after, "PEN"), 200); assert.equal(after[0].bot_ft, 200); assert.equal(top(after, "MIS"), top(before, "MIS"));
  const shallow = columnAt(site, s.lat, s.lon, 20).column; assert.equal(top(shallow, "PEN"), 20); assert.equal(shallow[0].bot_ft, 20);
});

test("river sand only inside a valley, and the Bootheel order holds", async () => {
  const [s, site] = await siteOf("sikeston"), order = ["SEL", "WLX", "PCC", "MCN"], codes = columnAt(site, s.lat, s.lon).column.map((l) => l.code);
  assert.deepEqual(codes.filter((c) => order.includes(c)), order);
  const [k, upland] = await siteOf("kirksville"); assert.ok(!columnAt(upland, k.lat, k.lon).column.some((l) => l.code === "ALV"));
});

test("depth picks the aquifer, and a hole that ends in shale is turned down with the next aquifer named", async () => {
  const [s, site] = await siteOf("vernon"), column = columnAt(site, s.lat, s.lon).column;
  assert.equal(unitForDepth(column, 1050), "OZL"); assert.equal(unitForDepth(column, 300), "MIS");
  const pen = column.find((l) => l.code === "PEN"); assert.equal(unitForDepth(column, pen.bot_ft - 5), "PEN");
  const r = assess({ ...s, depth_ft: 0 }, site); assert.equal(r.ok, false); assert.ok(r.problems.length && r.column.length);
});

test("leakage only where shale is mapped, and it never raises the drop", async () => {
  for (const { id } of sites) {
    const [s, site] = await siteOf(id), r = assess(s, site), cap = r.well.group === "OZ" ? "OCU" : r.well.group === "STF" ? "SCU" : null;
    if (r.values.leakance) { assert.ok(cap && r.column.some((l) => l.code === cap), id); assert.ok(r.compare.find((c) => c.id === "no_leakage").p50 >= r.compare[0].p50); }
  }
});

test("two walls make a buried valley's drop larger than one or none", async () => {
  const [s, site] = await siteOf("buried_valley"), r = assess(s, site); assert.equal(r.method.boundaries.filter((b) => b.kind === "wall").length, 2);
  assert.ok(r.compare.find((c) => c.id === "no_walls").p50 < r.rings[2].p50); assert.ok(r.compare.find((c) => c.id === "narrow_channel").p50 > r.rings[2].p50);
});

test("neighbors across the river or in another rock get no drop and a reason", async () => {
  for (const id of ["sugarcreek", "vernon", "st_joseph"]) {
    const [s, site] = await siteOf(id), r = assess(s, site);
    for (const n of r.neighbors) { assert.equal(n.drop === null, n.why_not !== null, n.id); if (n.side) assert.equal(n.drop, null); if (!n.same_aquifer) assert.equal(n.drop, null); }
    assert.equal(r.counts.total, r.neighbors.length); assert.equal(Object.values(r.counts.by_kind).reduce((a, b) => a + b, 0), r.counts.total);
  }
});

test("wells with a rough location in the first quarter mile never control the largest rate", async () => {
  const [s, site] = await siteOf("springfield"), base = assess({ ...s, rate_gpd: 100000 }, site), first = site.wells.find((w) => w.id === base.solve.controlling_id), spot = placeAlong(s, 0.1, 30);
  const changed = { ...site, wells: [{ ...first, id: "ROUGH", ...spot, dist_mi: 0.1, rough_location: "center of a quarter section" }, ...site.wells] }, r = assess({ ...s, rate_gpd: 100000 }, changed);
  assert.ok(r.solve.left_out.includes("ROUGH")); assert.equal(r.solve.controlling_id, base.solve.controlling_id); assert.match(r.solve.sentence, /not counted/);
});

test("an amount one well cannot make is said first; past 25 wells no drop is given, and the suggested amount works", async () => {
  const [s, site] = await siteOf("kirksville"), some = assess(s, site), far = assess({ ...s, rate_gpd: 1000000 }, site);
  assert.equal(some.ok, true); assert.equal(some.capacity.verdict, "no"); assert.equal(some.hypothetical, true); assert.ok(some.capacity.wells_needed > 1 && some.capacity.wells_needed <= 25); assert.match(some.headline.answer, /^One well cannot make this amount here\. With the \d+ wells it would take/); assert.equal(far.closest, null); assert.equal(far.peak, null);
  for (const q of some.rings) assert.ok(q.p90 <= some.well.most_it_can_fall_ft + 1e-6);
  assert.equal(far.ok, false); assert.equal(far.rings.length, 0); assert.match(far.problems[0], /more than 25 wells/); assert.match(far.problems[0], /under 25 gallons a minute/); assert.equal(far.headline.answer, "One well cannot make this amount here."); assert.ok(far.well && far.method && far.values && far.capacity && far.column.length);
  for (const r of [some, far]) { assert.ok(r.suggest.rate_gpd > 0 && r.suggest.text.length); const next = assess({ ...s, rate_gpd: r.suggest.rate_gpd }, site); assert.ok(next.ok && next.capacity.verdict !== "no", next.capacity.sentence); assert.equal(next.suggest, null); }
});

test("beside a river the range covers the state of the riverbed", async () => {
  for (const id of ["sugarcreek", "st_joseph", "hermann_bottoms", "hannibal", "locust_creek"]) {
    const [s, site] = await siteOf(id), r = assess(s, site), states = r.method.river_states, free = assess({ ...s, river: "off" }, site); assert.equal(states.length, RIVERBED.length); assert.ok(near(states.reduce((a, b) => a + b.weight, 0), 1, 1e-9));
    for (const i of [0, 1, 2]) { const [open, partly, silted] = states.map((q) => q.drops[i].p50); assert.ok(open <= partly && partly <= silted, `${id} ring ${i}`); assert.ok(r.rings[i].p50 >= open - 1e-9 && r.rings[i].p50 <= silted + 1e-9, id); if (id !== "locust_creek" && i === 2) assert.ok(silted <= free.rings[i].p50 * 1.02, id); }
    const bed = r.sensitivity.find((q) => q.input === "riverbed"); assert.ok(bed && bed.high_ft >= bed.low_ft); assert.ok(r.stream.share_low_pct <= r.stream.share_pct && r.stream.share_pct <= r.stream.share_high_pct); assert.equal(free.method.river_states, null); assert.ok(!free.sensitivity.some((q) => q.input === "riverbed"));
  }
  const [s, site] = await siteOf("sugarcreek"), r = assess(s, site); assert.ok(r.rings[0].p90 > 0.5 && r.rings[0].p10 < 0.02, "the Sugar Creek range is wide on purpose");
});

test("a drawing made from draw_lines and the middle values stays close to the answer", async () => {
  const { drawdown } = await import("../drawdown.js");
  for (const id of ["sugarcreek", "st_joseph", "hermann_bottoms", "hannibal", "locust_creek"]) {
    const [s, site] = await siteOf(id), r = assess(s, site), a = r.profile.bearing_deg * Math.PI / 180, mi = [1, 0.5, 0.25].find((m) => r.rings.find((q) => q.mi === m).p50 >= 0.05) ?? 0.25, full = drawdown({ wells: [{ x: 0, y: 0, gpm: s.rate_gpd / 1440 }], receptors: [{ x: mi * 5280 * Math.sin(a), y: mi * 5280 * Math.cos(a) }], aquifer: { T: r.values.T.p50, S: r.values.S.p50, leakance: 0 }, day: s.days, boundaries: r.method.draw_lines }).drops[0], ratio = r.rings.find((q) => q.mi === mi).p50 / full;
    assert.ok(ratio > 0.6 && ratio < 1.6, `${id}: ${ratio.toFixed(2)}`);
  }
});

test("the headline reads at 1 mile unless the reader picks a distance, and half the pumping never reads higher", async () => {
  for (const { id } of sites) {
    const [s, site] = await siteOf(id), r = assess(s, site); if (!r.ok) continue; assert.equal(r.headline.at_mi, 1); assert.equal(r.default_check_mi, 1);
    const half = assess({ ...s, rate_gpd: s.rate_gpd / 2 }, site); if (half.ok && r.capacity.wells_needed) assert.ok(half.rings[2].p50 <= r.rings[2].p50 + 1e-9, id);
    const own = assess({ ...s, check_mi: 3 }, site); assert.equal(own.headline.at_mi, 3); assert.match(own.headline.answer, /3 miles away/);
  }
});

test("the hardest-hit neighbor is the one with the largest drop among those counted", async () => {
  for (const { id } of sites) {
    const [s, site] = await siteOf(id), r = assess(s, site), counted = r.neighbors.filter((n) => n.drop && !r.solve.left_out.includes(n.id));
    if (!counted.length) { assert.equal(r.closest, null); continue; }
    assert.equal(r.closest.drop.p50, Math.max(...counted.map((n) => n.drop.p50))); assert.equal(r.closest.over, r.counts.over_limit_p50); assert.equal(r.closest.reached, r.counts.reached); assert.match(r.closest.text, /^Hardest-hit well on record: /);
  }
});

test("the largest drop through time is found, also after the pump stops", async () => {
  const [s, site] = await siteOf("west_plains"), r = assess({ ...s, days: 180, check_mi: 2 }, site); assert.equal(r.peak.after_shutoff, true); assert.ok(r.peak.day > 180 && r.peak.day <= 360 && r.peak.p50 > 1.05 * r.rings[3].p50); assert.match(r.peak.text, /keeps falling after the pump stops/);
  const near = assess({ ...s, days: 180, check_mi: 0.25 }, site); assert.equal(near.peak.after_shutoff, false); assert.equal(near.peak.text, null);
  for (let day = 5; day <= 360; day += 5) assert.ok(dropsOnDay(r, site, day).rings[3].p50 <= r.peak.p50 * 1.03, `day ${day}`);
});

test("values no rock can have are refused with the normal ones", async () => {
  const [s, site] = await siteOf("rolla");
  for (const [bad, words] of [[{ S_override: 2 }, /Storage of 2 is not possible.*Normal values.*run from 0\.0\d+ to 0\.\d+/], [{ S_override: 1e-9 }, /cannot be/], [{ T_override: 2e6 }, /cannot be 2,000,000/], [{ T_override: 1e-5 }, /cannot be/], [{ leakance_override: 5 }, /Leakage cannot be 5/], [{ leakance_override: 1e-12 }, /cannot be/]]) { const r = assess({ ...s, ...bad }, site); assert.equal(r.ok, false); assert.match(r.problems[0], words); }
});

test("typed values: a small range when only some are typed, none when all are, and the evidence says what is not measured", async () => {
  const [s, site] = await siteOf("rolla"), one = assess({ ...s, T_override: 5000 }, site), all = assess({ ...s, T_override: 5000, S_override: 0.005 }, site);
  assert.ok(one.values.T.p10 < 5000 && one.values.T.p50 === 5000 && one.values.T.p90 > 5000); assert.match(one.values.range_note, /small range/); assert.equal(one.values.evidence.rated, false); assert.match(one.values.evidence.why, /Storage still comes from the map and was not measured/);
  assert.equal(all.values.range_note, "No range: every value is yours."); assert.equal(all.values.T.p10, all.values.T.p90); assert.match(all.headline.range, /No range/); assert.ok(Math.abs(all.rings[2].p10 - all.rings[2].p90) < 1e-6);
  const [v, deep] = await siteOf("vernon"), some = assess({ ...v, T_override: 3000, S_override: 0.0002 }, deep), three = assess({ ...v, T_override: 3000, S_override: 0.0002, leakance_override: 1e-6 }, deep); assert.match(some.values.range_note, /small ranges/); assert.equal(three.values.range_note, "No range: every value is yours.");
  const map = assess(s, site); assert.equal(map.values.range_note, null); assert.ok(["Strong", "Good", "Fair", "Thin", "Weak"].includes(map.values.evidence.word));
});

test("the words on tested wells never put the nearest one both outside and inside the same limit", async () => {
  // Jefferson City, river sand: no well with a yield test within 25 miles, and a published aquifer test 24 miles away.
  const why = async (at) => { const s = { rate_gpd: 1e6, days: 180, limit_ft: 10, ...at }; return assess(s, await loadSite(s, { radius_mi: 5, get })); };
  const r = await why({ lat: 38.58711, lon: -92.17864, depth_ft: 90 }), e = r.values.evidence; assert.equal(e.why, "The nearest tested well in this aquifer is 24 miles away."); assert.equal(r.cautions.find((c) => c.id === "few_tests").text, `Few tests: ${e.why}`);
  assert.ok(!/^Evidence: \w+\. No tested well/.test(e.text) && !/no well was tested/.test(e.measured), `${e.text} ${e.measured}`);
  for (const s of sites) { const said = (await siteOf(s.id).then(([q, site]) => assess(q, site))).values?.evidence.why ?? "", m = said.match(/^No tested well .* within (\d+) miles; the nearest is (\d+)/); if (m) assert.ok(+m[2] > +m[1], `${s.id}: ${said}`); }
});

test("the best answer is always inside its own bar", async () => {
  for (const { id } of sites) { const [s, site] = await siteOf(id), r = assess(s, site); for (const b of r.sensitivity) { assert.ok(b.low_ft <= b.best_ft && b.best_ft <= b.high_ft, `${id} ${b.input}`); assert.ok(near(b.best_ft, r.rings[2].p50, 0.02, 0.01), `${id} ${b.input}: ${b.best_ft} against ${r.rings[2].p50}`); } }
});

test("the capacity sentence agrees with its numbers", async () => {
  for (const { id } of sites) for (const times of [0.1, 0.5, 1, 2, 4]) {
    const [s, site] = await siteOf(id), r = assess({ ...s, rate_gpd: s.rate_gpd * times }, site), c = r.capacity; if (!c || c.water_in_hole_ft <= 0) continue;
    const word = { yes: "can", stretch: "may", no: "cannot" }[c.verdict], listed = c.listed_nearby?.gpm ?? 0; assert.match(c.sentence, new RegExp(`^One well (this deep )?${word} make `), id);
    if (c.verdict === "yes") { assert.equal(c.limited_by, null); assert.ok(listed >= c.needed_gpm - 0.1 || (c.needed_gpm <= c.usual_max_gpm + 0.1 && c.needed_gpm <= c.best_nearby_gpm + 0.1), id); }
    if (c.verdict === "no") { assert.equal(c.limited_by, "water in the hole"); assert.ok(c.needed_gpm >= c.formula_max_gpm - 0.1, id); assert.ok(listed < c.needed_gpm, `${id}: says cannot, but a like well within 5 miles lists ${listed}`); }
    if (c.limited_by === "no well on record has made that much") assert.ok(c.best_nearby_gpm === null || c.needed_gpm > c.best_nearby_gpm, id);
    assert.ok(["water in the hole", "no well on record has made that much", null].includes(c.limited_by));
  }
});

test("places where wells already make the amount are never told one well cannot", async () => {
  for (const [name, lat, lon, depth_ft, gpm, days] of [["Columbia, McBaine Bottoms", 38.88, -92.459, 100, 2000, 180], ["Weldon Spring", 38.655, -90.745, 105, 2650, 2], ["Fulbright, Springfield", 37.27, -93.32, 1500, 2382, 64]]) {
    const site = await loadSite({ lat, lon }, { radius_mi: 5, get }), r = assess({ lat, lon, depth_ft, rate_gpd: gpm * 1440, days }, site); assert.ok(r.ok && r.capacity.verdict !== "no", `${name}: ${r.capacity?.sentence}`);
  }
  const spot = { lat: 38.88, lon: -92.459 }, site = await loadSite(spot, { radius_mi: 5, get }), field = assess({ ...spot, depth_ft: 100, rate_gpd: 14280000, days: 365 }, site);
  assert.ok(field.ok, "Columbia's whole field gets an answer"); assert.ok(field.capacity.wells_needed > 1 && field.capacity.field.wells === field.capacity.wells_needed && field.capacity.field.positions_ft.length === field.capacity.wells_needed); assert.ok(field.rings[2].p50 > 0.5);
});

test("a river well stays in the river sand unless its casing passes the sand or it goes far below", async () => {
  const [s, site] = await siteOf("st_joseph"), column = columnAt(site, s.lat, s.lon).column, base = column.find((l) => l.code === "ALV").bot_ft;
  assert.equal(unitForDepth(column, base + 40), "ALV"); assert.notEqual(unitForDepth(column, base + 60), "ALV"); assert.notEqual(unitForDepth(column, base + 40, base + 10), "ALV");
  const r = assess({ ...s, depth_ft: base + 30 }, site); assert.equal(r.well.unit, "ALV"); assert.match(r.well.map_note, /below the mapped bottom/); assert.equal(r.well.aquifer_bot_ft, base + 30);
});

test("DNR's own aquifer name decides for public wells", async () => {
  const index = get("data/wells/index.json"); let named = 0;
  for (const square of ["13_14", "14_20", "2_24", "6_10"]) { const w = get(`data/wells/${square}.json`); w.unit_how.forEach((h, i) => { if (h === 3) { named++; assert.ok(w.id[i].startsWith("PW")); } }); }
  assert.ok(named > 5); assert.match(index.unit_rule, /DNR's own aquifer name/);
});

test("no far neighbor is drawn close: a drop never exceeds what the same distance could give along the valley by much", async () => {
  const spots = [{ lat: 39.7675, lon: -94.8467, depth_ft: 75 }, { lat: 36.757, lon: -90.3929, depth_ft: 82 }, ...sites];
  for (const s of spots) {
    const site = s.id ? (await siteOf(s.id))[1] : await loadSite(s, { radius_mi: 5, get }), r = assess({ rate_gpd: 1000000, days: 180, ...s }, site); if (!r.ok) continue;
    for (const n of r.neighbors) if (n.drop && n.dist_mi > 0.5) { const k = r.rings.findLast((q) => q.mi <= n.dist_mi * 0.8) ?? r.rings[0]; assert.ok(n.drop.p50 <= 2 * k.p50 + 0.1, `${s.id ?? s.lat}: ${n.id} at ${n.dist_mi} miles drops ${n.drop.p50}, the ring at ${k.mi} miles ${k.p50}`); }
  }
});

test("neighbors in another aquifer say not estimated, and shallow Ozark neighbors of a deep well are marked", async () => {
  for (const { id } of sites) { const [s, site] = await siteOf(id), r = assess(s, site); for (const n of r.neighbors) { if (!n.drop) assert.match(n.why_not, /^Not estimated: /); assert.equal(typeof n.likely_less, "boolean"); if (n.likely_less) assert.ok(n.drop); } }
  const [s, site] = await siteOf("rolla"); assert.ok(assess(s, site).neighbors.some((n) => n.likely_less));
});

test("a mapped fault within 5 miles gives a second look, never the main answer", async () => {
  const [s, site] = await siteOf("rolla"), r = assess(s, site); assert.ok(r.fault && r.fault.dist_mi <= 5); assert.ok(r.compare.find((c) => c.id === "fault_wall").p50 >= r.compare[0].p50 * 0.98); assert.ok(r.cautions.some((c) => c.id === "fault")); assert.equal(r.method.boundaries.length, 0);
  const [q, sand] = await siteOf("st_joseph"); assert.equal(assess(q, sand).fault, null);
});

test("storage grows with pumping time, and a second answer shows where two sources disagree", async () => {
  const [s, site] = await siteOf("vernon"), at = (days) => assess({ ...s, days }, site).values.S.p50; if (site.grid.has("S50d_OZ")) assert.ok(at(1) < at(10) && at(10) < at(60) && at(60) < at(180) && at(180) === at(365));
  let seen = 0; for (const { id } of sites) { const [t, place] = await siteOf(id), r = assess(t, place); if (!r.ok || !r.second_answer) continue; seen++; assert.match(r.headline.second, /^Two sources disagree here\. Well tests give /); assert.equal(r.compare.find((c) => c.id === "second").p50, r.second_answer.drop_1mi); assert.ok(r.headline.p10 <= Math.min(r.rings[2].p10, r.second_answer.rings[2].p10) + 1e-9 && r.headline.p90 >= Math.max(r.rings[2].p90, r.second_answer.rings[2].p90) - 1e-9); }
  if (site.grid.has("two_OZ")) assert.ok(seen > 0);
});

test("17 published measurements: most fall inside the range", async () => {
  const { runCase } = await import("../../tools/hindcast.mjs"), rows = []; for (const c of get("tools/hindcast_cases.json").cases) rows.push(await runCase(c, get));
  assert.equal(rows.length, 17); const inside = rows.filter((r) => r?.inside).length; assert.ok(inside >= 12, `${inside} of 17 inside: outside are ${rows.filter((r) => !r?.inside).map((r) => r?.place).join(", ")}`);
});

test("every changed number is reported", async () => {
  const [s, site] = await siteOf("rolla"), r = assess({ ...s, days: 3650, bedrock_ft: -4, check_mi: 50, casing_ft: "abc" }, site), of = (f) => r.adjusted.find((a) => a.field === f);
  assert.deepEqual([of("days").asked, of("days").used], [3650, 365]); assert.match(of("days").why, /Up to 365 days/); assert.equal(of("check_mi").used, 10); assert.equal(of("bedrock_ft").used, null); assert.equal(of("casing_ft").asked, "abc"); assert.equal(r.scenario.days, 365); assert.deepEqual(assess(s, site).adjusted, []);
  assert.equal(assess({ ...s, rate_gpd: -5 }, site).ok, false); assert.equal(assess({ ...s, lat: "abc" }, site).ok, false);
});

test("thin layers are marked, not dropped", async () => {
  for (const { id } of sites) { const [s, site] = await siteOf(id); for (const l of columnAt(site, s.lat, s.lon).column) assert.equal(l.thin, l.bot_ft - l.top_ft < 5); }
});

test("a drop too small to measure is said in words, and every note id exists", async () => {
  const [s, site] = await siteOf("sikeston"), r = assess({ ...s, check_mi: 5 }, site); assert.match(r.headline.answer, /too small to measure \(under 0\.01 foot\)/);
  const known = new Set(get("data/notes/notes.json").notes.map((n) => n.id));
  for (const { id } of sites) { const [t, place] = await siteOf(id), q = assess(t, place); for (const note of q.notes) assert.ok(known.has(note), note); if (q.ok) assert.ok(q.notes.includes("formulas")); assert.doesNotMatch(Object.values(q.headline).filter((v) => typeof v === "string").join(" "), /[^\d.]0\.00/); }
});

test("the film ends on the answer", async () => {
  for (const { id } of sites) {
    const [s, site] = await siteOf(id), r = assess(s, site), film = dropsOnDay(r, site, s.days);
    film.rings.forEach((q, i) => assert.ok(near(q.p50, r.rings[i].p50, 0.001, 0.01), `${id} ${q.mi}`));
    film.neighbors.forEach((q) => assert.ok(near(q.p50, r.neighbors.find((n) => n.id === q.id).drop.p50, 0.001, 0.01), `${id} ${q.id}`));
    assert.equal(dropsOnDay(r, site, 0).rings[0].p50, 0); assert.ok(dropsOnDay(r, site, 2 * s.days).rings[0].p50 < Math.max(r.rings[0].p50, 1e-6) + 1e-9);
  }
});

test("the film works on a result that came through JSON", async () => {
  const [s, site] = await siteOf("vernon"), r = assess(s, site), copy = JSON.parse(JSON.stringify(r)); assert.deepEqual(dropsOnDay(copy, site, 40), dropsOnDay(r, site, 40));
});

test("section and column agree at the well, and every section layer sits in order", async () => {
  for (const { id } of sites) {
    const [s, site] = await siteOf(id), section = sectionAt(site, 37), at = section.stations_mi.indexOf(0), column = columnAt(site, s.lat, s.lon);
    for (const [code, u] of Object.entries(section.units)) { assert.equal(u.top_ft.length, section.stations_mi.length); const l = column.column.find((x) => x.code === code); if (l) assert.ok(Math.abs(section.ground_ft[at] - u.top_ft[at] - l.top_ft) <= 1.01, `${id} ${code}`); }
  }
});

test("outside Missouri is turned down in words", async () => {
  const spot = { lat: 38.9, lon: -95.0 }, site = await loadSite(spot, { radius_mi: 5, get }), r = assess({ ...spot, depth_ft: 500 }, site); assert.equal(r.ok, false); assert.match(r.problems[0], /outside Missouri/);
});

test("a suggested well can be assessed", async () => {
  for (const { id } of sites) { const [s, site] = await siteOf(id), w = suggestWell(site), first = assess({ lat: s.lat, lon: s.lon, depth_ft: w.depth_ft }, site), r = first.ok ? first : assess({ lat: s.lat, lon: s.lon, depth_ft: w.depth_ft, rate_gpd: first.suggest.rate_gpd }, site); assert.ok(r.ok, id); assert.equal(r.well.group, w.group, id); }
});

// Speed. The goal is 60 ms of processor time for the middle place on an ordinary machine. A slower or busier machine
// slows everything, so the same run also times a fixed loop that uses no engine code (math, small objects and a sort,
// like a result's own work), interleaved with the results. On a slow machine the limit grows to QUICK_RATIO times that
// loop. On 2026-12-30 the middle place took 9.8 to 10.3 times the loop on the shared build machine at every load tried
// (load average 1 to 11 on 2 processors), so a result that needs more than 12 loops is the engine slowing down, not the
// machine. A scratch copy of the engine made 30 percent slower failed this test; 10 percent slower, it passed.
// DRAWDOWN_QUICK_MS replaces the 60 ms for one run (DRAWDOWN_QUICK_MS=80 node --test); the test prints it.
const QUICK_MS = 60, QUICK_RATIO = 12;

/** A fixed amount of work with no engine code in it, so its time measures the machine, not the engine. */
function referenceLoop() {
  let total = 0;
  for (let round = 0; round < 20; round++) {
    const rows = [];
    for (let i = 1; i <= 2000; i++) {
      const u = ((i * 0.37 + round) % 50) + 1e-3;
      rows.push({ u, w: Math.exp(-u) * Math.log1p(1 / u) + Math.sqrt(u) });
    }
    rows.sort((a, b) => a.w - b.w);
    total += rows[1000].w;
  }
  return total;
}

/** Processor time of one call, in milliseconds. Other programs do not count toward it, but they can still slow it. */
function cpuMs(run) {
  const start = process.cpuUsage();
  run();
  const used = process.cpuUsage(start);
  return (used.user + used.system) / 1000;
}

test("a result is quick to work out (fastest of five tries at each place, against a fixed loop timed alongside)", async (t) => {
  const fromEnv = process.env.DRAWDOWN_QUICK_MS;
  const floorMs = fromEnv ? Number(fromEnv) : QUICK_MS;
  assert.ok(floorMs > 0, `DRAWDOWN_QUICK_MS must be a number of milliseconds above zero, not "${fromEnv}"`);
  let sink = referenceLoop(); // once before timing, so compiling the loop is not counted
  const results = [], loops = [];
  for (const { id } of sites) {
    const [s, site] = await siteOf(id);
    const resultTries = [], loopTries = [];
    for (let i = 0; i < 5; i++) {
      loopTries.push(cpuMs(() => { sink += referenceLoop(); }));
      resultTries.push(cpuMs(() => assess({ ...s, days: 100 + i }, site)));
    }
    results.push(Math.min(...resultTries));
    loops.push(Math.min(...loopTries));
  }
  assert.ok(Number.isFinite(sink)); // uses the loop's answer, so it cannot be skipped
  const middleOf = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
  const middle = middleOf(results), slowest = Math.max(...results), loop = middleOf(loops);
  const allowed = Math.max(floorMs, QUICK_RATIO * loop), ratio = middle / loop;
  t.diagnostic(`middle place ${middle.toFixed(1)} ms, slowest ${slowest.toFixed(1)} ms; reference loop ${loop.toFixed(2)} ms; middle place = ${ratio.toFixed(1)} loops`);
  t.diagnostic(`allowed ${allowed.toFixed(1)} ms: the larger of ${floorMs} ms${fromEnv ? " (from DRAWDOWN_QUICK_MS)" : ""} and ${QUICK_RATIO} loops`);
  assert.ok(middle < allowed, `the middle place took ${middle.toFixed(1)} ms (${ratio.toFixed(1)} loops), over the ${allowed.toFixed(1)} ms allowed`);
});

test("wells of a field stay on the reader's side of rivers, bluffs and faults", async () => {
  const line = (kind, distance_ft, toward_deg, runs_deg) => ({ kind, name: kind, distance_ft, toward_deg, runs_deg, bearing_deg: runs_deg, x: distance_ft * Math.sin(toward_deg * Math.PI / 180), y: distance_ft * Math.cos(toward_deg * Math.PI / 180) });
  for (const sand of [true, false]) for (const lines of [[], [line("river", 300, 0, 90)], [line("river", 513, 282, 12), line("wall", 1528, 192, 102)], [line("river", 40, 90, 0), line("wall", 900, 270, 4)], [line("river", 200, 0, 90), line("wall", 700, 180, 90), line("wall", 900, 90, 0)]]) {
    const plan = fieldPlan(sand, lines); assert.equal(plan.spots.length, 25); assert.ok(Math.hypot(plan.spots[0].x, plan.spots[0].y) < 1e-6, "the first well stands at the reader's point");
    plan.spots.forEach((w, i) => { for (const l of lines) assert.ok((w.x * l.x + w.y * l.y) / l.distance_ft < l.distance_ft + (lines.length > 1 ? 0.12 * Math.hypot(w.x, w.y) : 0), `${l.kind} ${l.distance_ft}: ${w.x}, ${w.y}`); plan.spots.slice(0, i).forEach((o) => assert.ok(Math.hypot(w.x - o.x, w.y - o.y) >= plan.spacing_ft * 0.999)); });
  }
  const spot = { lat: 39.2229, lon: -93.4860 }, site = await loadSite(spot, { radius_mi: 5, get }), big = assess({ ...spot, depth_ft: 60, rate_gpd: 36572799, days: 365 }, site), river = big.method.boundaries.find((b) => b.kind === "river");
  assert.ok(big.capacity.field.wells > 5 && river); for (const [x, y] of big.capacity.field.positions_ft) assert.ok(x * Math.sin(river.toward_deg * Math.PI / 180) + y * Math.cos(river.toward_deg * Math.PI / 180) < river.distance_ft);
});
