// Tests for "Would another spot pull less from the neighbors?": node --test engine/tests/elsewhere.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spotsAround, stepOf, isClear, clearGround, trySpot, tryHere, sumUp, passing, askOf, CLEAR_FT, CLEAR_ROUGH_MI } from "../elsewhere.js";
import { loadSite, milesBetween, placeAlong } from "../site.js";
import { assess } from "../assess.js";
import { suggestWell } from "../likely.js";

const app = new URL("../../", import.meta.url).pathname, get = (path) => JSON.parse(readFileSync(app + path));
const WEST_PLAINS = { lat: 36.7374, lon: -91.868 }, SUGAR_CREEK = { lat: 39.1428, lon: -94.4058 }, KANSAS_LINE = { lat: 37.08, lon: -94.6 };
const ask = askOf({ rate_gpd: 1e6, days: 180, limit_ft: 10, radius_mi: 5, river: "auto", walls: "auto", T_override: 9999 });

test("60 spots, all within reach, evenly spaced, with the same five decimals as an address", () => {
  for (const reach of [2, 5, 10]) {
    const spots = spotsAround(WEST_PLAINS, reach), far = spots.map((s) => milesBetween(WEST_PLAINS, s)); assert.equal(spots.length, 60);
    assert.ok(Math.max(...far) <= reach * 1.001); assert.ok(Math.abs(Math.max(...far) - reach) < 0.01); assert.equal(new Set(spots.map((s) => s.lat + "," + s.lon)).size, 60);
    for (const s of spots) { assert.equal(s.lat, +s.lat.toFixed(5)); const near = Math.min(...[WEST_PLAINS, ...spots.filter((q) => q !== s)].map((q) => milesBetween(s, q))); assert.ok(Math.abs(near - stepOf(reach)) < 0.01, `${near}`); }
  }
});

test("typed rock values are never carried to another spot", () => assert.ok(!("T_override" in ask) && !("others" in ask)));

test("a spot on top of a well moves to clear ground, and says so when there is none", () => {
  const well = { ...WEST_PLAINS, rough_location: null }, rough = { ...well, rough_location: "center of a one-mile survey section" };
  assert.ok(!isClear(WEST_PLAINS, [well])); const a = clearGround(WEST_PLAINS, [well], 0.5), b = clearGround(WEST_PLAINS, [rough], 0.5);
  assert.ok(milesBetween(a, well) >= CLEAR_FT / 5280); assert.ok(milesBetween(b, rough) >= CLEAR_ROUGH_MI); assert.deepEqual(clearGround(placeAlong(WEST_PLAINS, 1, 0), [well], 0.5), placeAlong(WEST_PLAINS, 1, 0));
  const wall = []; for (let i = -12; i <= 12; i++) for (let j = -12; j <= 12; j++) wall.push(placeAlong(placeAlong(WEST_PLAINS, i * 0.08, 0), j * 0.08, 90)); assert.equal(clearGround(WEST_PLAINS, wall, 0.5), null);
});

test("each spot gives the same numbers as the main tool opened there", async () => {
  for (const from of [WEST_PLAINS, SUGAR_CREEK]) for (const k of [0, 17]) {
    const row = await trySpot(spotsAround(from, 5)[k], from, ask, { get }), site = await loadSite(row, { radius_mi: 5, get }), depth = suggestWell(site, { rate_gpd: 1e6, days: 180 }).depth_ft, main = assess({ ...ask, lat: row.lat, lon: row.lon, depth_ft: depth, others: [] }, site);
    assert.equal(row.depth_ft, depth); assert.deepEqual(row.drop, main.closest?.drop ?? null); assert.equal(passing(row, 10), main.counts.over_limit_p50); assert.equal(row.verdict, main.capacity.verdict); assert.equal(row.reached, main.counts.reached);
    if (row.shifted_mi) assert.ok(isClear(row, site.wells)); if (row.drop) assert.equal(row.drops[0], row.drop.p50, "no counted well is left out at a clear spot");
  }
});

test("other aquifers at the same spot: each row pumps the aquifer it names", async () => {
  const rows = await tryHere({ ...SUGAR_CREEK, depth_ft: 712 }, ask, { get }); assert.equal(rows[0].group, "PEN"); assert.ok(rows.length >= 4); assert.equal(new Set(rows.map((r) => r.group)).size, rows.length);
  const site = await loadSite(SUGAR_CREEK, { radius_mi: 5, get }); for (const r of rows.slice(1)) assert.equal(assess({ ...ask, ...SUGAR_CREEK, depth_ft: r.depth_ft, unit: r.set_unit }, site).well.group, r.group);
});

test("a spot outside Missouri is shown as outside, with no number", async () => {
  const west = spotsAround(KANSAS_LINE, 5).find((s) => s.r === 0 && s.q === -4), row = await trySpot(west, KANSAS_LINE, ask, { get }); assert.equal(row.state, "outside"); assert.equal(row.drop, null);
});

test("every spot is in exactly one count, and groups of wells do not set the lowest drop while one well can", () => {
  const row = (state, p50, verdict, mi = 1) => ({ state, mi, shifted_mi: 0, verdict, drop: p50 === null ? null : { p50 }, drops: p50 === null ? [] : [p50] });
  const rows = [row("ok", 3, "yes"), row("ok", 9, "stretch"), row("ok", 1, "no"), row("no_neighbor", null, "yes"), row("outside", null), row("crowded", null), row("no_answer", null)], s = sumUp(rows);
  assert.equal(s.ranked + s.cannot + s.none + s.outside + s.crowded + s.no_answer, s.tried); assert.equal(s.low.drop.p50, 3); assert.equal(s.high.drop.p50, 9); assert.ok(!s.by_groups);
  const g = sumUp([row("ok", 5, "no"), row("ok", 2, "no")]); assert.ok(g.by_groups && g.never_one); assert.equal(g.low.drop.p50, 2);
  const tiny = sumUp([row("ok", 0.0001, "yes", 4), row("ok", 0.004, "yes", 2)]); assert.equal(tiny.low.mi, 2, "under a hundredth of a foot counts as equal, so the nearer spot is named"); assert.equal(tiny.small, 2);
});

test("an aquifer deeper than the page goes has no number, and one it reaches part way is tried at the deepest well", async () => {
  const rows = await tryHere({ lat: 36.8837, lon: -89.5872, depth_ft: 211 }, ask, { get }), of = (g) => rows.find((r) => r.group === g);
  assert.equal(of("STF").drop, null); assert.match(of("STF").why, /deeper than this page goes/); assert.equal(of("OZ").depth_ft, 3500);
});
