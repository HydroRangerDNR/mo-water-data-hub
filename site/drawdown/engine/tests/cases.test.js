// The golden site cases of the drawdown method (MASTER_BRIEF item 5): Vernon County and Rolla, rerun and compared with
// the numbers recorded in golden/cases.json.  node --test tests/cases.test.js
//
// tools/rolla.mjs runs the cases (the same functions that recorded them). This file also works out the Rolla point and
// well depth on its own, from data/places.json and the rock grid, so the inputs are checked as well as the answers.
// When a number moves by more than the tolerance, the test says which and how to rerecord; a moved number is never
// typed into the file by hand.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadSite, placeAlong, milesBetween } from "../site.js";
import { columnAt } from "../column.js";
import { assess } from "../assess.js";
import { GROUPS, feetText } from "../names.js";
import { ENGINE_VERSION } from "../version.js";
import { VALUES_PATH } from "../values.js";
import { runCase, differences, sameNumber, TOLERANCE, RERECORD, OLD_VERNON, READ_MI } from "../../tools/rolla.mjs";

const app = new URL("../../", import.meta.url).pathname, get = (path) => JSON.parse(readFileSync(app + path, "utf8"));
const file = JSON.parse(readFileSync(new URL("./golden/cases.json", import.meta.url), "utf8"));
const recorded = (id) => file.cases.find((c) => c.id === id);
const fresh = new Map(), now = (id) => { if (!fresh.has(id)) fresh.set(id, runCase(id, get)); return fresh.get(id); };
const tolerance = `${TOLERANCE.share * 100} percent of the number, or ${TOLERANCE.floor} when that is larger`;

test("golden/cases.json holds both cases, made by this engine from this values file, with the stated tolerance", () => {
  assert.deepEqual(file.cases.map((c) => c.id), ["vernon", "rolla"]);
  const values_version = get(VALUES_PATH).values_version;
  for (const c of file.cases) {
    assert.equal(c.engine_version, ENGINE_VERSION, `${c.name} was recorded with engine ${c.engine_version}, but engine/version.js says ${ENGINE_VERSION}. Rerecord: node tools/rolla.mjs --record (in site/drawdown).`);
    assert.equal(c.values_version, values_version, `${c.name} was recorded with values ${c.values_version}, but ${VALUES_PATH} is ${values_version}. ${RERECORD}`);
    assert.equal(c.inputs.read_mi, READ_MI);
  }
  assert.deepEqual({ share: file.tolerance.share, floor: file.tolerance.floor }, TOLERANCE);
});

test("Vernon County: the inputs are the brief's (38.0191, -94.2937; 1,050 ft; 1,000,000 gallons a day; 180 days)", () => {
  const { lat, lon, depth_ft, rate_gpd, days } = recorded("vernon").inputs;
  assert.deepEqual({ lat, lon, depth_ft, rate_gpd, days }, { lat: 38.0191, lon: -94.2937, depth_ft: 1050, rate_gpd: 1000000, days: 180 });
});

test("Rolla: the point is 2 miles due north of Rolla's center, the U.S. Census Bureau town point in data/places.json", () => {
  const row = get("data/places.json").rows.find(([name, kind]) => name === "Rolla" && kind === "town");
  assert.ok(row, "data/places.json has a town row named Rolla");
  const center = { lat: row[2], lon: row[3] };
  assert.deepEqual(center, { lat: 37.9464, lon: -91.7611 });
  const point = placeAlong(center, 2, 0), c = recorded("rolla");
  assert.equal(point.lon, center.lon);                                   // due north: the longitude does not change
  assert.ok(point.lat > center.lat && Math.abs(milesBetween(center, point) - 2) < 1e-9);
  assert.equal(c.inputs.lat, point.lat); assert.equal(c.inputs.lon, point.lon);
  assert.deepEqual([c.how_derived.center.lat, c.how_derived.center.lon], [center.lat, center.lon]);
  assert.deepEqual([c.inputs.rate_gpd, c.inputs.days], [1000000, 180]);
});

test("Rolla: the well reaches the bottom of the deepest Ozark aquifer layer in the rock grid there, and the engine uses the Ozark group", async () => {
  const c = recorded("rolla"), { lat, lon, depth_ft, rate_gpd, days } = c.inputs, site = await loadSite({ lat, lon }, { radius_mi: 5, get });
  const column = columnAt(site, lat, lon).column, ozark = column.filter((l) => GROUPS.OZ.units.includes(l.code)), deepest = ozark[ozark.length - 1];
  assert.ok(deepest, "an Ozark aquifer layer is mapped 2 miles north of Rolla");
  assert.equal(depth_ft, Math.round(deepest.bot_ft));
  assert.deepEqual(c.how_derived.column, column.map((l) => ({ code: l.code, top_ft: l.top_ft, bot_ft: l.bot_ft })));
  const r = assess({ lat, lon, depth_ft, rate_gpd, days }, site);
  assert.equal(r.ok, true);
  assert.equal(r.well.group, "OZ"); assert.ok(GROUPS.OZ.units.includes(r.well.unit)); assert.equal(r.well.unit, deepest.code);
  assert.equal(r.mgs_method.values_used.source, "county_workbook");
  assert.equal(r.mgs_method.values_used.row_key, `${site.county}|Bedrock`);
});

for (const id of ["vernon", "rolla"]) {
  test(`${recorded(id).name}: every recorded number comes out again, within ${tolerance}`, async () => {
    const was = recorded(id), is = await now(id), moved = differences(was, is).map((d) => d.text);
    assert.ok(moved.length === 0, `${was.name}: ${moved.length} recorded values changed beyond the tolerance (${tolerance}):\n  ${moved.slice(0, 25).join("\n  ")}${moved.length > 25 ? `\n  and ${moved.length - 25} more` : ""}\n${RERECORD}`);
  });

  test(`${recorded(id).name}: the county runs at ${READ_MI} miles equal the textbook formula worked by hand`, async () => {
    const hand = (await now(id)).by_hand;
    assert.equal(hand.available, true, hand.why);
    const checked = hand.runs.filter((x) => x.engine_ft !== null);
    assert.ok(checked.length >= 2);
    for (const x of checked) assert.ok(sameNumber(x.drop_ft, x.engine_ft), `${x.id}: by hand ${x.drop_ft} ft, engine ${x.engine_ft} ft`);
    assert.ok(sameNumber(hand.range.low_ft, hand.range.engine.low_ft) && sameNumber(hand.range.high_ft, hand.range.engine.high_ft), `range by hand ${JSON.stringify(hand.range)}`);
  });
}

test("Vernon County: the old tool's numbers are kept, with sentences saying why the new ones differ", async () => {
  const c = recorded("vernon"), m = c.mgs_method;
  assert.deepEqual([c.old_tool.drop_ft_at_5_mi, c.old_tool.range_ft.low, c.old_tool.range_ft.high], [1.8, 0.25, 5.1]);
  assert.deepEqual(c.old_tool, OLD_VERNON);
  assert.ok(Array.isArray(c.why_changed) && c.why_changed.length >= 4);
  const text = c.why_changed.join(" ");
  for (const v of [m.worst.drop_ft_at_check, m.central.drop_ft_at_check, m.central.range.low_ft, m.central.range.high_ft]) assert.ok(text.includes(feetText(v)), `why_changed names ${feetText(v)} ft`);
  // The sentences are made from the numbers each time, so the recorded ones must be the ones made now.
  assert.deepEqual(c.why_changed, (await now("vernon")).why_changed);
});

test("the recorded file says how to rerecord, and has no em dash", () => {
  assert.match(file.rerecord, /bump ENGINE_VERSION/);
  assert.doesNotMatch(readFileSync(new URL("./golden/cases.json", import.meta.url), "utf8"), /\u2014/);
});
