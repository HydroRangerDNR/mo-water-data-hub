// Tests for "Is that a big drop for this place?": node --test engine/tests/normal.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadSite, milesBetween } from "../site.js";
import { unitOfWell } from "../wellunits.js";
import { groupOf, LOOSE_GROUPS } from "../names.js";
import { nearestWells, layDrop, timesWords, againstLowest, usualYear, lowestYear, yearRows, aquiferKey, isNorth, NEAR_MI } from "../normal.js";

const app = new URL("../../", import.meta.url).pathname, get = (path) => JSON.parse(readFileSync(app + path)), index = get("data/normal/index.json");
const median = (list) => { const s = [...list].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }, dayNumber = (iso) => Date.parse(iso) / 864e5;

test("each well's numbers agree with its own yearly and monthly rows", () => {
  for (const w of index.wells) {
    const file = get(`data/normal/${w.id}.json`), rows = yearRows(file), full = rows.filter((r) => r.full), m = file.months;
    assert.equal(full.length, w.full_years, w.id); assert.ok(full.length >= 5, w.id);
    assert.ok(Math.abs(median(full.map((r) => r.low_ft - r.high_ft)) - w.swing) < 0.16, `${w.name}: ${w.swing}`);       // rows are kept to a tenth of a foot
    assert.ok(w.swing_quiet <= w.swing && w.swing <= w.swing_wild, w.name);
    assert.equal(Math.max(...rows.map((r) => r.low_ft)), w.lowest, w.name); assert.equal(Math.min(...rows.map((r) => r.high_ft)), w.highest, w.name);
    assert.ok(w.highest <= w.usual && w.usual <= w.lowest, w.name);
    assert.ok(m.high.length === m.low.length && m.low.length === m.mean.length);
    m.mean.forEach((v, i) => { if (v !== null) assert.ok(m.high[i] <= v && v <= m.low[i], `${w.name} month ${i}: high is a smaller depth than low`); });
    assert.ok(Math.abs(Math.max(...m.low.filter((v) => v !== null)) / 10 - w.lowest) < 0.051, w.name);
    for (const r of rows) assert.ok(dayNumber(r.low_day) >= dayNumber(`${r.water_year - 1}-10-01`) && dayNumber(r.low_day) <= dayNumber(`${r.water_year}-09-30`), `${w.name} ${r.water_year}`);
  }
});

test("each well's aquifer is the one the tool's own rule gives, unless the map has no answer there", async () => {
  let checked = 0;
  for (const w of index.wells.filter((q) => q.matched_by !== "USGS label")) {
    const site = await loadSite(w, { radius_mi: 0.1, get });
    assert.equal(groupOf(unitOfWell(site, { ...w, unit: null, unit_how: null })), w.group, w.name); assert.equal(isNorth(site), w.north, w.name); checked++;
  }
  assert.ok(checked > 140, `${checked} wells`);
});

test("wells offered are in the same aquifer, nearest first, at most 3, and marked far past 30 miles", () => {
  for (const group of ["OZ", "ALV", "DRF", "MIS", "STF", "PEN", "MCN", "WLX", "BVD"]) for (const north of [true, false]) for (let lat = 36; lat < 40.7; lat += 0.4) for (let lon = -95.7; lon < -89.2; lon += 0.4) {
    const { wells, far } = nearestWells(index.wells, { lat, lon }, group, north), all = index.wells.filter((w) => aquiferKey(w.group, w.north) === aquiferKey(group, north));
    assert.ok(wells.length <= 3); if (!all.length) { assert.equal(wells.length, 0); continue; }
    const nearest = Math.min(...all.map((w) => milesBetween({ lat, lon }, w)));
    assert.ok(Math.abs(wells[0].dist_mi - nearest) < 1e-9); assert.equal(far, nearest > NEAR_MI); if (far) assert.equal(wells.length, 1);
    for (const w of wells) { assert.equal(LOOSE_GROUPS.includes(w.group), LOOSE_GROUPS.includes(group)); assert.equal(w.group, group); if (group === "OZ") assert.equal(w.north, north); }
    wells.forEach((w, i) => i && assert.ok(w.dist_mi >= wells[i - 1].dist_mi));
  }
});

test("a drop laid on a record: the sign is right and the years are counted", () => {
  const well = { usual: 100, lowest: 120, swing: 10, swing_up: 4 }, rows = [[2001, 90, 105, 1], [2002, 92, 96, 1], [2003, 95, 120, 1], [2004, 80, 118, 0]].map(([water_year, high_ft, low_ft, full]) => ({ water_year, high_ft, low_ft, full }));
  const lay = layDrop(well, rows, 15);
  assert.deepEqual(lay, { times: 1.5, level_ft: 115, past_low_ft: -5, years_more: 1, years_all: 3 }); assert.equal(againstLowest(lay.past_low_ft), "above");
  assert.equal(againstLowest(layDrop(well, rows, 31).past_low_ft), "below"); assert.equal(againstLowest(layDrop(well, rows, 20.5).past_low_ft), "at");
  assert.deepEqual(usualYear(well), { top: 96, bottom: 106 }); assert.equal(lowestYear(rows), 2003);
});

test("the words for a comparison are never far from the number", () => {
  const said = { "about a tenth of that": 0.1, "about a fifth of that": 0.2, "about a quarter of that": 0.25, "about a third of that": 1 / 3, "about half that": 0.5, "about two thirds of that": 2 / 3, "about three quarters of that": 0.75, "about the same": 1, "about a quarter more than that": 1.25, "about one and a half times that": 1.5, "about twice that": 2 };
  for (let t = 0.012; t < 99; t *= 1.01) {
    const words = timesWords(t), n = said[words] ?? (/percent/.test(words) ? parseFloat(words.slice(6)) / 100 : parseFloat(words.slice(6)));
    assert.ok(n > 0 && Math.abs(n / t - 1) < 0.35, `${t.toFixed(3)}: ${words}`);
  }
});

test("bedrock wells and sand wells near one town are not mixed", () => {
  const cape = { lat: 37.19, lon: -89.75 }, rock = nearestWells(index.wells, cape, "OZ", false), sand = nearestWells(index.wells, cape, "ALV", false);
  assert.ok(rock.wells.length && sand.wells.length); assert.ok(!rock.wells.some((w) => sand.wells.some((q) => q.id === w.id)));
});
