// Tests for nearby pumping wells from public pumping rates: finding them, the notes when there are none, the data
// file built by tools/make_pumping.py, and the extra drop added by superposition (checked against drawdown.js).
// Run:  node --test tests/nearby-pumping.test.js     (from site/drawdown/engine)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { nearbyPumping, addedDrops, NOTE_NOT_LOADED, noteNoneNear, PUMPING_INDEX } from "../nearby-pumping.js";
import { drawdown, dropAt } from "../drawdown.js";
import { placeAlong, feetFrom } from "../site.js";
import { near, upright } from "./helpers.js";

const APP = new URL("../../", import.meta.url);
const readApp = (path) => JSON.parse(readFileSync(new URL(path, APP)));
const ROLLA = { lat: 37.9514, lon: -91.7713 };                 // a point in Rolla for these made-up lists; the golden case uses the Census center in data/places.json

/** A small made-up pumping list in the same shape as data/pumping, so each path can be tested on purpose. */
function fakeList(records) {
  const files = { [PUMPING_INDEX]: { made: "2026-12-30", squares: {}, sources: [
    { id: 0, title: "Census of Missouri Public Water Systems, 2026 edition", link: "https://dnr.mo.gov/water/what-were-doing/reports/census-public-systems", period: "2026 census" },
    { id: 1, title: "U.S. Energy Information Administration thermoelectric cooling water data", link: "https://www.eia.gov/electricity/data/water/", period: "2024 average" }] } };
  for (const r of records) {
    const name = `${Math.floor((r.lat - 35.75) * 4)}_${Math.floor((r.lon + 96) * 4)}`, path = `data/pumping/${name}.json`;
    (files[path] ??= []).push({ period: "2026 census", source: 0, system: null, wells_sharing: 1, aquifer: null, unit: null, ...r });
    files[PUMPING_INDEX].squares[name] = files[path].length;
  }
  return (path) => {
    if (!(path in files)) throw new Error(`no file ${path}`);
    return structuredClone(files[path]);
  };
}

// ---- not available ------------------------------------------------------------------------------------------------

test("a pumping list that cannot be opened gives available false and says drawdown from other wells is not included", async () => {
  const result = await nearbyPumping({ site: { point: ROLLA }, radius_mi: 5, get: async () => { throw new Error("offline"); } });
  assert.equal(result.available, false);
  assert.equal(result.note, NOTE_NOT_LOADED);
  assert.match(result.note, /drawdown from other pumping wells is not included\.$/);
  assert.deepEqual(result.wells, []);
  assert.equal(result.error, "offline");
});

test("no well with a public rate within the radius gives available false and a plain note naming the distance", async () => {
  const far = placeAlong(ROLLA, 12, 90);
  const get = fakeList([{ id: "PW1", label: "Far PWS, well 1", gpm: 50, ...far }]);
  const result = await nearbyPumping({ site: { point: ROLLA }, radius_mi: 10, get });
  assert.equal(result.available, false);
  assert.deepEqual(result.wells, []);
  assert.equal(result.note, noteNoneNear(10));
  assert.match(result.note, /^No well with a usable public pumping rate is within 10 miles of this site, so drawdown from other pumping wells is not included\./);
  assert.match(result.note, /homes, farms, businesses and industry/);
  assert.ok(!result.note.includes("\u2014"), "no em dash");
});

test("a nearby public water system well whose census average cannot be used is named in the note, never counted as zero", async () => {
  const get = fakeList([{ id: "PW2", label: "Near PWS, well 1", gpm: null, why: "average daily consumption not available in the census", ...placeAlong(ROLLA, 1, 0) }]);
  const result = await nearbyPumping({ site: ROLLA, radius_mi: 5, get });
  assert.equal(result.available, false);
  assert.equal(result.no_rate.length, 1);
  assert.equal(result.no_rate[0].gpm, null);
  assert.equal(result.no_rate[0].rate_gpd, null);
  assert.equal(result.note, noteNoneNear(5, 1));
  assert.match(result.note, /1 community water system well is that close, but the census gives no usable average for its system\./);
});

// ---- available ----------------------------------------------------------------------------------------------------

test("wells inside the radius come back nearest first, with distance, feet from the site and their source", async () => {
  const get = fakeList([
    { id: "PW10", label: "East PWS, well 1", gpm: 40, ...placeAlong(ROLLA, 3, 90) },
    { id: "PW11", label: "North PWS, well 1", gpm: 25, ...placeAlong(ROLLA, 1, 0) },
    { id: "EIA9", label: "Plant, wells (EIA plant 9)", gpm: 900, source: 1, period: "2024 average", ...placeAlong(ROLLA, 4.5, 180) },
    { id: "PW12", label: "Far PWS, well 1", gpm: 60, ...placeAlong(ROLLA, 6, 270) }
  ]);
  const result = await nearbyPumping({ site: { point: ROLLA }, radius_mi: 5, get });
  assert.equal(result.available, true);
  assert.deepEqual(result.wells.map((w) => w.id), ["PW11", "PW10", "EIA9"]);
  const [north, east, south] = result.wells;
  near(north.distance_mi, 1, 0.01, "north well miles"); near(east.distance_mi, 3, 0.01, "east well miles"); near(south.distance_mi, 4.5, 0.01, "south well miles");
  near(north.x, 0, 1, "north well x"); near(north.y, 5280, 5, "north well y");
  near(east.x, 3 * 5280, 15, "east well x"); near(south.y, -4.5 * 5280, 25, "south well y");
  for (const w of result.wells) {
    for (const key of ["id", "label", "gpm", "source", "distance_mi"]) assert.ok(key in w, `${w.id} has ${key}`);
    assert.equal(w.rate_gpd, w.gpm * 1440);
  }
  assert.equal(north.source, "Census of Missouri Public Water Systems, 2026 edition");
  assert.equal(south.link, "https://www.eia.gov/electricity/data/water/");
  assert.match(result.note, /^Drawdown from 3 other pumping wells within 5 miles is added, using public average pumping rates: community water system wells/);
  assert.match(result.note, /U\.S\. Energy Information Administration \(2024 average; placed at the plant\)/);
  assert.match(result.note, /have no public pumping rates, so they are not included\.$/);
});

test("given the new well's aquifer group, wells in another aquifer are set aside and unknown ones are kept and named", async () => {
  const get = fakeList([
    { id: "PW20", label: "Ozark PWS, well 1", gpm: 30, unit: "OZL", ...placeAlong(ROLLA, 1, 45) },
    { id: "PW21", label: "River PWS, well 1", gpm: 30, unit: "ALV", ...placeAlong(ROLLA, 2, 45) },
    { id: "PW22", label: "Unknown PWS, well 1", gpm: 30, unit: null, ...placeAlong(ROLLA, 3, 45) }
  ]);
  const result = await nearbyPumping({ site: ROLLA, radius_mi: 5, get, group: "OZ" });
  assert.deepEqual(result.wells.map((w) => w.id), ["PW20", "PW22"]);
  assert.deepEqual(result.other_aquifer.map((w) => w.id), ["PW21"]);
  assert.equal(result.wells[0].group, "OZ");
  assert.equal(result.wells[1].group, null);
  assert.match(result.note, /1 of them has no recorded aquifer and is counted as open to the same aquifer\./);
  assert.match(result.note, /1 well open to a different aquifer is not added\./);
  await assert.rejects(nearbyPumping({ site: ROLLA, radius_mi: 5, get, group: "XYZ" }), RangeError);
});

test("Rolla: the city's wells carry the 2026 census average, 1.95 million gallons a day spread over 19 active wells", async () => {
  const result = await nearbyPumping({ site: { point: ROLLA }, radius_mi: 3, get: readApp });
  assert.equal(result.available, true);
  const city = result.wells.filter((w) => w.system === "MO3010700");
  assert.ok(city.length >= 10, `Rolla PWS wells within 3 miles: ${city.length}`);
  for (const w of city) {
    assert.equal(w.wells_sharing, 19);
    near(w.gpm, 1.95e6 / 1440 / 19, 0.005, w.id);
    assert.equal(w.source, "Census of Missouri Public Water Systems, 2026 edition");
    assert.equal(w.link, "https://dnr.mo.gov/water/what-were-doing/reports/census-public-systems");
    assert.equal(w.unit, "OZL");
  }
  assert.ok(result.wells.every((w, i) => i === 0 || result.wells[i - 1].distance_mi <= w.distance_mi), "nearest first");
  assert.ok(result.wells.every((w) => w.distance_mi <= 3));
});

// ---- the data file ------------------------------------------------------------------------------------------------

test("the data file: rates are positive or null with a reason, each system's wells share its amount evenly, counts match", () => {
  const index = readApp("data/pumping/index.json");
  const files = readdirSync(new URL("data/pumping/", APP)).filter((f) => /^-?\d+_-?\d+\.json$/.test(f));
  assert.deepEqual(files.map((f) => f.replace(".json", "")).sort(), Object.keys(index.squares).sort());
  const allowed = new Set(["id", "label", "lat", "lon", "gpm", "period", "source", "system", "wells_sharing", "aquifer", "unit", "depth_ft", "casing_ft", "placed", "why", "shares"]);
  const bySystem = new Map(), ids = new Set();
  let systemWells = 0;
  for (const file of files) {
    const records = readApp(`data/pumping/${file}`);
    assert.equal(records.length, index.squares[file.replace(".json", "")], file);
    for (const r of records) {
      for (const key of Object.keys(r)) assert.ok(allowed.has(key), `${r.id} has an unexpected field ${key}`);
      assert.equal(`${Math.floor((r.lat - 35.75) * 4)}_${Math.floor((r.lon + 96) * 4)}.json`, file, `${r.id} is in its own square`);
      assert.ok(!ids.has(r.id), `${r.id} appears once`); ids.add(r.id);
      assert.ok(index.sources.some((s) => s.id === r.source && s.link), `${r.id} has a source with a link`);
      if (r.gpm === null) assert.ok(r.why, `${r.id} has no rate and says why`);
      else assert.ok(r.gpm > 0 && Number.isFinite(r.gpm), `${r.id} rate ${r.gpm}`);
      if (!r.system) continue;
      systemWells++;
      // A well listed under two systems carries each system's part; its rate is the sum of the usable parts.
      const parts = r.shares ?? [{ system: r.system, gpm: r.gpm, wells_sharing: r.wells_sharing }];
      if (r.shares) near(r.gpm, parts.reduce((sum, p) => sum + (p.gpm ?? 0), 0), 0.011, `${r.id} shared rate`);
      for (const part of parts) (bySystem.has(part.system) ? bySystem.get(part.system) : bySystem.set(part.system, []).get(part.system)).push(part);
    }
  }
  for (const [system, parts] of bySystem) {
    assert.equal(new Set(parts.map((p) => p.gpm)).size, 1, `${system}: one rate for all its wells`);
    assert.ok(parts.every((p) => p.wells_sharing === parts.length), `${system}: wells_sharing is ${parts[0].wells_sharing}, wells written ${parts.length}`);
  }
  assert.equal(index.counts["public water system wells used"] + index.counts["public water system wells written with no usable rate (gpm null)"], systemWells);
  assert.equal(systemWells + index.counts["wells listed under two systems (amounts added)"], [...bySystem.values()].flat().length);
  assert.equal(index.counts["systems used"] + index.counts["systems left out"], index.counts["systems with own groundwater"]);
  assert.equal(index.counts["wells written"], ids.size);
});

// ---- the extra drop: superposition --------------------------------------------------------------------------------

const WELLS = [
  { id: "A", label: "A", x: 3000, y: -1200, gpm: 120 },
  { id: "B", label: "B", x: -8000, y: 2500, gpm: 45 },
  { id: "C", label: "C", x: 500, y: 15000, gpm: 300 }
];
const RECEPTORS = [{ x: 0, y: 0 }, { x: 2640, y: 0 }, { x: -1000, y: 6000 }, { x: 12000, y: -4000 }];

test("the added drop is the sum of each well alone, and matches drawdown.js with all wells at once", () => {
  for (const aquifer of [{ T: 1200, S: 0.0002, leakance: 0 }, { T: 400, S: 0.001, leakance: 0.0005 }]) {
    const added = addedDrops({ wells: WELLS, aquifer, receptors: RECEPTORS, day: 180 });
    const together = drawdown({ wells: WELLS, receptors: RECEPTORS, aquifer, day: 180 }).drops;
    RECEPTORS.forEach((point, i) => {
      const direct = dropAt({ wells: WELLS, aquifer, point, day: 180 });
      near(added.drops[i], together[i], 1e-6 * Math.max(1, together[i]), `receptor ${i} against drawdown()`);
      near(added.drops[i], direct, 1e-6 * Math.max(1, direct), `receptor ${i} against dropAt()`);
      const sum = added.by_well.reduce((s, w) => s + w.drops[i], 0);
      near(sum, added.drops[i], 1e-12, `receptor ${i} by_well adds up`);
      assert.ok(added.drops[i] > 0);
    });
    added.by_well.forEach((w, k) => {
      const alone = drawdown({ wells: [WELLS[k]], receptors: RECEPTORS, aquifer, day: 180 }).drops;
      w.drops.forEach((ft, i) => near(ft, alone[i], 1e-12, `well ${w.id} receptor ${i}`));
    });
  }
});

test("with a river, wells on the near side add up the same way, and a point across the river gets nothing", () => {
  const aquifer = { T: 5000, S: 0.1, leakance: 0 }, river = [upright("river", 20000)];
  const receptors = [...RECEPTORS, { x: 25000, y: 0 }];
  const added = addedDrops({ wells: WELLS, aquifer, receptors, day: 120, boundaries: river });
  const together = drawdown({ wells: WELLS, receptors, aquifer, day: 120, boundaries: river });
  receptors.forEach((_, i) => near(added.drops[i], together.drops[i], 1e-6 * Math.max(1, together.drops[i]), `receptor ${i}`));
  assert.equal(added.drops[4], 0);
  assert.ok(added.by_well.every((w) => w.sides[4] === "across_river"));
});

test("a receptor that is itself one of the pumping wells gets the others' drop but not its own", () => {
  const aquifer = { T: 1000, S: 0.0001, leakance: 0 };
  const receptors = [{ id: "A", x: WELLS[0].x, y: WELLS[0].y }, { x: 0, y: 0 }];
  const added = addedDrops({ wells: WELLS, aquifer, receptors, day: 30 });
  const others = drawdown({ wells: WELLS.slice(1), receptors, aquifer, day: 30 }).drops;
  near(added.drops[0], others[0], 1e-6 * Math.max(1, others[0]), "own pumping left out");
  assert.equal(added.by_well[0].drops[0], 0);
  assert.ok(added.notes.some((n) => n.startsWith("A is itself a receptor")));
});

test("no wells, or a well with no rate, adds nothing and says so", () => {
  const aquifer = { T: 1000, S: 0.0001, leakance: 0 };
  const none = addedDrops({ wells: [], aquifer, receptors: RECEPTORS, day: 30 });
  assert.deepEqual(none.drops, [0, 0, 0, 0]);
  assert.deepEqual(none.by_well, []);
  assert.ok(none.notes.includes("No nearby pumping well was added."));
  const noRate = addedDrops({ wells: [{ id: "PW9", label: "Some PWS, well 1", x: 100, y: 100, gpm: null }], aquifer, receptors: RECEPTORS, day: 30 });
  assert.deepEqual(noRate.drops, [0, 0, 0, 0]);
  assert.ok(noRate.notes.includes("Some PWS, well 1 has no usable rate or place and is not added."));
});

test("wells straight from nearbyPumping (Rolla, real data) feed addedDrops, and the sum matches drawdown.js", async () => {
  const site = placeAlong(ROLLA, 2, 0);
  const found = await nearbyPumping({ site, radius_mi: 10, get: readApp, group: "OZ" });
  assert.equal(found.available, true);
  const aquifer = { T: 984, S: 0.0001, leakance: 0 };
  const receptors = [{ x: 0, y: 0 }, feetFrom(site, placeAlong(site, 1, 90)), feetFrom(site, placeAlong(site, 5, 0))];
  const added = addedDrops({ wells: found.wells, aquifer, receptors, day: 180 });
  const together = drawdown({ wells: found.wells.map(({ x, y, gpm }) => ({ x, y, gpm })), receptors, aquifer, day: 180 }).drops;
  receptors.forEach((_, i) => near(added.drops[i], together[i], 1e-6 * Math.max(1, together[i]), `receptor ${i}`));
  assert.equal(added.by_well.length, found.wells.length);
});
