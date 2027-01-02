// The ways the engine saves work (version 1.2) must not change one digit of an answer.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadSite } from "../site.js";
import { assess, dropsOnDay, toCopy, fromCopy } from "../assess.js";
import { makeField, fieldDropsForDraws, reachNeeded } from "../drawdown.js";
import { makeDraws, sortRows } from "../ensemble.js";

const app = new URL("../../", import.meta.url), get = (path) => JSON.parse(readFileSync(new URL(path, app), "utf8"));
const PLACES = [["Vernon County", 38.0191, -94.2937, 1050], ["Rolla", 37.975386, -91.7611, 1121], ["Jefferson City", 38.5767, -92.1735, 1000], ["the Missouri River", 39.2229, -93.486, 60]];

test("rows are put in the same order as an ordinary sort, whatever order they come in", () => {
  let seed = 7; const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647, count = 30, n = 400;
  const rows = Float64Array.from({ length: count * n }, (_, i) => (i % 7 ? next() : Math.round(next() * 5)));          // with ties
  const want = rows.slice(); for (let i = 0; i < count; i++) want.subarray(i * n, (i + 1) * n).sort();
  sortRows(rows, count, n); assert.deepEqual(rows, want);
});

test("a table kept from other points gives the same drops as one made fresh", () => {
  const ranges = { T: { p10: 300, p50: 900, p90: 2500 }, S: { p10: 1e-4, p50: 3e-4, p90: 1e-3 }, leakance: { p10: 1e-7, p50: 1e-6, p90: 1e-5 } }, wells = [{ x: 0, y: 0, gpm: 500, stopDay: 90 }, { x: 900, y: 200, gpm: 80 }];
  const draws = makeDraws(ranges), drop = (set, receptors, day) => fieldDropsForDraws(makeField({ wells, receptors, reachFt: reachNeeded(set, day) }), set, day), near = [{ x: 400, y: 0 }], far = [{ x: 60000, y: 0 }], both = [{ x: 50, y: 9 }, ...near, ...far, { x: 9000, y: 9000 }];
  for (const day of [60, 200]) { drop(draws, near, day); drop(draws, far, day); assert.deepEqual(drop(draws, both, day), drop(makeDraws(ranges), both, day)); }          // near, then far, then all: the table grows at both ends
});

test("steps of a dial give the same answer as the place opened afresh, in any order", async () => {
  for (const [name, lat, lon, depth_ft] of PLACES) {
    const warm = await loadSite({ lat, lon }, { radius_mi: 5, get }), ask = (change) => ({ lat, lon, rate_gpd: 1e6, days: 180, depth_ft, ...change });
    for (const change of [{}, { rate_gpd: 7e5 }, { days: 120 }, { days: 120, rate_gpd: 3e5 }, { depth_ft: depth_ft + 20 }, {}]) {
      const fresh = await loadSite({ lat, lon }, { radius_mi: 5, get });
      assert.equal(JSON.stringify(assess(ask(change), warm)), JSON.stringify(assess(ask(change), fresh)), `${name} ${JSON.stringify(change)}`);
    }
  }
});

test("a part read late belongs to its own answer, not to a newer one", async () => {
  const [, lat, lon, depth_ft] = PLACES[3], site = await loadSite({ lat, lon }, { radius_mi: 5, get }), other = await loadSite({ lat, lon }, { radius_mi: 5, get }), others = [{ lat: lat + 0.02, lon, rate_gpd: 3e5 }];
  for (const more of [{}, { others }]) {
    const first = assess({ lat, lon, rate_gpd: 1e6, days: 180, depth_ft, ...more }, site); assess({ lat, lon, rate_gpd: 4e5, days: 180, depth_ft, ...more }, site); assess({ lat, lon, rate_gpd: 4e5, days: 30, depth_ft, ...more }, site);
    assert.equal(JSON.stringify(first), JSON.stringify(assess({ lat, lon, rate_gpd: 1e6, days: 180, depth_ft, ...more }, other)));
  }
});

test("an answer copied from a worker reads the same as the engine's own, the film included", async () => {
  for (const [name, lat, lon, depth_ft] of [...PLACES, ["a well one cannot answer for", 38.0191, -94.2937, 150]]) {
    const site = await loadSite({ lat, lon }, { radius_mi: 5, get }), own = assess({ lat, lon, rate_gpd: 9e5, days: 180, depth_ft }, site), copy = fromCopy(structuredClone(toCopy(own)), site);
    assert.equal(JSON.stringify(copy), JSON.stringify(own), name);
    for (const day of [70, 250]) assert.deepEqual(dropsOnDay(copy, site, day), dropsOnDay(own, site, day), `${name}, day ${day}`);
    // The day on the screen can come with the copy: it is read from there, and any other day is still worked out.
    const film = { day: 70, drops: structuredClone(dropsOnDay(own, site, 70)) }, filmed = fromCopy(structuredClone(toCopy(own)), site, film);
    for (const day of [70, 250]) assert.deepEqual(dropsOnDay(filmed, site, day), dropsOnDay(own, site, day), `${name}, day ${day}, with the film's day sent along`);
    if (own.ok) assert.equal(dropsOnDay(filmed, site, 70), film.drops, `${name}: the day that came along is not worked out again`);
  }
});
