// Tests for drought water levels and the pump comparison: node --test tests/drought.test.js (from engine/)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadSite, milesBetween } from "../site.js";
import { aquiferKey } from "../normal.js";
import { groupOf } from "../names.js";
import { percentileInc, observationLevels, nearestObservation, droughtLevel, pumpDepth, pumpComparison, wellBase, judgeWell, methodNotes, LEVELS_PATH, OBS_NEAR_MI, STATUS } from "../drought.js";
import { pumpRuleFrom, droughtWells } from "../../tools/make_drought_levels.mjs";
import { near } from "./helpers.js";

const app = new URL("../../", import.meta.url).pathname, get = (path) => JSON.parse(readFileSync(app + path, "utf8"));
const levels = get(LEVELS_PATH), normalIndex = get("data/normal/index.json");

// ---- hand-made pieces ----------------------------------------------------------------------------------------------

/** A data/normal-shaped file: monthly averages in tenths of a foot from a start month. */
const monthFile = (from, feet) => ({ months: { from, mean: feet.map((ft) => (ft === null ? null : Math.round(ft * 10))) } });

/** A small levels file: two Ozark observation wells south of the river, one north of it, and a simple pump rule. */
const handLevels = {
  drought: { percentile: 90, near_mi: 30, link: "https://waterdata.usgs.gov/monitoring-location/{id}/" },
  pump_rule: { records_used: 300, bins: [{ from_ft: 0, to_ft: 200, wells: 100, share: 0.6 }, { from_ft: 200, to_ft: null, wells: 200, share: 0.5 }] },
  wells: [
    { id: "OBS-A", name: "Alpha", lat: 37.0, lon: -93.0, group: "OZ", north: false, percentile: 90, drought_ft: 130, median_ft: 110, shift_ft: 20, months: 180, from: "2012-01", to: "2026-12" },
    { id: "OBS-B", name: "Bravo", lat: 37.3, lon: -93.0, group: "OZ", north: false, percentile: 90, drought_ft: 60, median_ft: 55, shift_ft: 5, months: 120, from: "2016-01", to: "2026-12" },
    { id: "OBS-N", name: "North", lat: 39.5, lon: -92.0, group: "OZ", north: true, percentile: 90, drought_ft: 300, median_ft: 290, shift_ft: 10, months: 150, from: "2013-07", to: "2026-12" }
  ]
};
const south = { county: "Greene", point: { lat: 37.01, lon: -93.0 } };
const well = (over) => ({ id: "W1", kind: "domestic", name: null, lat: 37.01, lon: -93.0, depth_ft: 400, water_ft: 100, casing_ft: 150, unit: "OZM", dist_mi: 0.7, bearing: "NE", ...over });

test("percentiles follow Excel PERCENTILE.INC", () => {
  assert.equal(percentileInc([4, 1, 3, 2], 90), 3.7);
  assert.equal(percentileInc([4, 1, 3, 2], 50), 2.5);
  assert.equal(percentileInc([7], 90), 7);
  assert.equal(percentileInc([10, 20, 30, 40, 50], 100), 50);
  assert.equal(percentileInc([], 90), null, "no values: not available, not zero");
});

test("an observation well's levels come from the last 15 years of monthly averages", () => {
  // 20 years of months. The first 5 years are far deeper, so they would pull the percentile if they were used.
  const feet = Array.from({ length: 240 }, (_, i) => (i < 60 ? 500 : 100 + (i % 10)));
  feet[239] = null;                                                          // the newest month has no reading: the span ends a month earlier
  const got = observationLevels(monthFile("2006-01", feet));
  assert.equal(got.from, "2010-12"); assert.equal(got.to, "2025-11"); assert.equal(got.months, 180);
  const span = feet.slice(59, 239);
  assert.equal(got.median_ft, Math.round(percentileInc(span, 50) * 10) / 10);
  assert.equal(got.drought_ft, Math.round(percentileInc(span, 90) * 10) / 10);
  near(got.shift_ft, got.drought_ft - got.median_ft, 0.051, "shift");
  assert.equal(got.percentile, 90);
});

test("an observation well with under 60 months in the span is not used", () => {
  const got = observationLevels(monthFile("2020-01", Array.from({ length: 59 }, () => 40)));
  assert.equal(got.drought_ft, undefined); assert.match(got.why, /fewer than 60 months/);
  assert.match(observationLevels(monthFile("2020-01", [null, null])).why, /no monthly levels/);
});

test("hand-made wells: drought level, estimated pump, water above it, and the affected flag", () => {
  const out = pumpComparison({ neighbors: [well({ id: "hit" }), well({ id: "miss" })], highCaseDrops: { hit: 140, miss: 10 }, site: south, levels: handLevels });
  const [hit, miss] = out.wells;
  // Nearest southern Ozark well is Alpha (0.7 mi): drought level 100 + 20 = 120. Water column 300 ft, share 0.5: pump at 250.
  assert.equal(hit.drought_level_ft, 120); assert.equal(hit.level_source.id, "OBS-A"); assert.equal(hit.level_source.percentile, 90);
  assert.equal(hit.level_source.from, "2012-01"); assert.equal(hit.level_source.to, "2026-12");
  assert.equal(hit.pump_depth_ft, 250); assert.equal(hit.pump_depth_estimated, true);
  assert.equal(hit.water_above_pump_ft, 130); assert.equal(hit.high_case_drop_ft, 140); assert.equal(hit.affected, true);
  assert.equal(miss.affected, false); assert.equal(miss.high_case_drop_ft, 10);
  assert.equal(hit.label, "Home well, 0.7 mi NE", "the same kind name the site screen's well symbols use");
  assert.deepEqual(Object.keys(hit), ["id", "label", "drought_level_ft", "level_source", "pump_depth_ft", "pump_depth_estimated", "water_above_pump_ft", "high_case_drop_ft", "existing_pumping_drop_ft", "affected", "status", "note"]);
  assert.equal(hit.status, STATUS.reaches); assert.equal(miss.status, STATUS.clear); assert.equal(hit.existing_pumping_drop_ft, null, "no nearby pumping was given");
  assert.equal(out.available, true); assert.match(out.note, /2 of 2 neighboring wells compared/); assert.match(out.note, /In 1 this withdrawal's high case reaches/);
});

test("rule I is about the proposed withdrawal: a well the nearby pumping alone takes to its pump is listed, not affected", () => {
  // Water above the pump is 130 ft for every well here (see above). existingDrops is the nearby public pumping alone.
  const wells = [well({ id: "new-tips-it" }), well({ id: "existing-alone" }), well({ id: "both-short" }), well({ id: "no-pumping-data" })];
  const out = pumpComparison({ neighbors: wells, highCaseDrops: { "new-tips-it": 131, "existing-alone": 200, "both-short": 129, "no-pumping-data": 140 },
    existingDrops: { "new-tips-it": 100, "existing-alone": 150, "both-short": 120 }, site: south, levels: handLevels });
  const [tips, alone, short, none] = out.wells;
  assert.deepEqual([tips.affected, tips.status, tips.existing_pumping_drop_ft], [true, STATUS.reaches, 100]);
  assert.match(tips.note, /The nearby public pumping alone gives 100 ft, which does not reach it/);
  assert.deepEqual([alone.affected, alone.status], [false, STATUS.shortExisting]);
  assert.match(alone.note, /nearby public pumping alone \(150 ft in the high case\) already reaches the estimated pump/);
  assert.match(alone.note, /Listed, not counted for the site test/);
  assert.deepEqual([short.affected, short.status], [false, STATUS.clear]);
  assert.deepEqual([none.affected, none.status, none.existing_pumping_drop_ft], [true, STATUS.reaches, null], "a well with no nearby pumping given is judged on the drop alone");
  assert.match(out.note, /In 2 this withdrawal's high case reaches the estimated pumps/);
  assert.match(out.note, /Listed apart, not counted for the site test: in 1 the nearby public pumping alone already reaches it/);
});

test("the two parts give the same row as the whole step", () => {
  const base = wellBase(well(), { levels: handLevels, north: false });
  assert.deepEqual(Object.keys(base), ["id", "label", "drought_level_ft", "level_source", "pump_depth_ft", "water_above_pump_ft", "below_well_bottom", "note"]);
  const whole = pumpComparison({ neighbors: [well()], highCaseDrops: { W1: 140 }, existingDrops: { W1: 20 }, site: south, levels: handLevels }).wells[0];
  assert.deepEqual(judgeWell(base, { drop: 140, existing: 20 }), whole);
  // A zero drop never affects a well; nor does a drop with no water above the pump to compare with.
  assert.equal(judgeWell(base, { drop: 0 }).affected, false);
  assert.equal(judgeWell({ ...base, water_above_pump_ft: null }, { drop: 500 }).affected, null);
});

test("a drop exactly equal to the water above the pump counts as affected", () => {
  const out = pumpComparison({ neighbors: [well()], highCaseDrops: new Map([["W1", 130]]), site: south, levels: handLevels });
  assert.equal(out.wells[0].affected, true);
});

test("the shallower water column takes its own share, and the nearest observation well wins", () => {
  const w = well({ lat: 37.29, depth_ft: 150, water_ft: 50 });            // nearer Bravo; column 100 ft, share 0.6: pump at 110
  const out = pumpComparison({ neighbors: [w], highCaseDrops: { W1: 1 }, site: south, levels: handLevels }).wells[0];
  assert.equal(out.level_source.id, "OBS-B"); assert.equal(out.drought_level_ft, 55); assert.equal(out.pump_depth_ft, 110); assert.equal(out.water_above_pump_ft, 55);
});

test("north of the Missouri River the deep rock is another aquifer, so a southern Ozark well is never borrowed", () => {
  const north = { county: "Boone", point: { lat: 37.01, lon: -93.0 } };     // a county north of the river, placed near Alpha on purpose
  const out = pumpComparison({ neighbors: [well()], highCaseDrops: { W1: 1 }, site: north, levels: handLevels }).wells[0];
  assert.equal(out.drought_level_ft, null); assert.match(out.note, /no observation well in the same aquifer within 30 miles/);
});

test("'not available' paths: each missing input gives null and says why, never zero", () => {
  const cases = [
    [well({ id: "no-level", water_ft: null }), /Drought water level not available: no water level is on record/],
    [well({ id: "no-unit", unit: null }), /aquifer is not known/],
    [well({ id: "far", lat: 38.0 }), /no observation well in the same aquifer within 30 miles/],
    [well({ id: "other-aquifer", unit: "ALV" }), /no observation well in the same aquifer/],
    [well({ id: "no-depth", depth_ft: null }), /Pump depth not available: the well depth is not on record/],
    [well({ id: "dry-hole", depth_ft: 90 }), /water level is at or below the bottom of the well/],
    [well({ id: "no-drop" }), /High-case drop not available/]
  ];
  const drops = Object.fromEntries(cases.map(([w]) => [w.id, 3]));
  delete drops["no-drop"];
  const out = pumpComparison({ neighbors: cases.map(([w]) => w), highCaseDrops: drops, site: south, levels: handLevels });
  out.wells.forEach((w, i) => {
    assert.match(w.note, cases[i][1], w.id);
    assert.equal(w.affected, null, `${w.id}: unknown, not false`);
    for (const k of ["drought_level_ft", "pump_depth_ft", "water_above_pump_ft", "high_case_drop_ft"]) assert.notEqual(w[k], 0, `${w.id} ${k}`);
  });
  assert.equal(out.wells[0].pump_depth_ft, null, "the pump estimate starts from the water level, so it is not available either");
  assert.equal(out.wells[6].water_above_pump_ft, 130, "the comparison can still show the water above the pump");
  assert.equal(out.available, false); assert.match(out.note, /not available for any of the 7/); assert.match(out.note, /1 with no water level on record/);
});

test("'not available' for the whole step: no levels file, no neighbors, no rule", () => {
  const noFile = pumpComparison({ neighbors: [well()], highCaseDrops: { W1: 5 }, site: south, levels: null });
  assert.equal(noFile.available, false); assert.match(noFile.note, /drought levels file is not loaded/);
  assert.equal(noFile.wells[0].drought_level_ft, null); assert.equal(noFile.wells[0].pump_depth_ft, null); assert.equal(noFile.wells[0].pump_depth_estimated, true);
  const none = pumpComparison({ neighbors: [], highCaseDrops: {}, site: south, levels: handLevels });
  assert.equal(none.available, false); assert.match(none.note, /no neighboring wells on record/); assert.deepEqual(none.wells, []);
  assert.equal(pumpComparison().available, false);
  const noRule = pumpDepth(well(), null);
  assert.equal(noRule.pump_depth_ft, null); assert.equal(noRule.pump_depth_estimated, true); assert.match(noRule.note, /rule is not loaded/);
});

test("drought below the estimated pump: listed apart, not affected (no withdrawal causes it), and said in words", () => {
  // Rule I asks whether the high case of the proposed withdrawal affects a well. A well already at or below its pump at
  // drought levels before any pumping is not affected by it, even by a 0 ft drop (the Sugar Creek case).
  const deep = { ...handLevels, wells: [{ ...handLevels.wells[0], shift_ft: 200 }] };
  for (const drop of [0, 0.1, 500]) {
    const out = pumpComparison({ neighbors: [well()], highCaseDrops: { W1: drop }, site: south, levels: deep }).wells[0];
    assert.equal(out.drought_level_ft, 300); assert.equal(out.water_above_pump_ft, -50);
    assert.equal(out.affected, false, `drop ${drop}`); assert.equal(out.status, STATUS.shortBefore);
    assert.match(out.note, /already be at or below the estimated pump, before any new pumping/); assert.match(out.note, /Listed, not counted for the site test/);
  }
  // The drought level below the bottom of the well is said too.
  const dry = pumpComparison({ neighbors: [well({ depth_ft: 290 })], highCaseDrops: { W1: 0 }, site: south, levels: deep }).wells[0];
  assert.match(dry.note, /the drought level is below the bottom of the well/);
  const counts = pumpComparison({ neighbors: [well()], highCaseDrops: { W1: 0 }, site: south, levels: deep });
  assert.match(counts.note, /In none does this withdrawal's high case reach the estimated pump\. Listed apart, not counted for the site test: 1 is already at or below the estimated pump/);
});

test("pump depth is always labeled an estimate, and the note says so", () => {
  const out = pumpComparison({ neighbors: [well(), well({ id: "x", depth_ft: null }), well({ id: "y", water_ft: null })], highCaseDrops: {}, site: south, levels: handLevels });
  for (const w of out.wells) assert.equal(w.pump_depth_estimated, true, w.id);
  assert.match(out.wells[0].note, /Pump depth is estimated, not recorded: 50 percent of the way from the recorded water level \(100 ft\) to the bottom of the well \(400 ft\)/);
  const one = pumpDepth({ depth_ft: 400, water_ft: 100 }, handLevels.pump_rule);
  assert.deepEqual(Object.keys(one), ["pump_depth_ft", "pump_depth_estimated", "note"]); assert.equal(one.pump_depth_estimated, true);
});

test("labels: a public well keeps its name, shown without an em dash", () => {
  const out = pumpComparison({ neighbors: [well({ kind: "public_supply", name: "Town \u2014 well 2" }), well({ id: "Z9", kind: "high_yield", dist_mi: undefined })], highCaseDrops: {}, site: south, levels: handLevels });
  assert.equal(out.wells[0].label, "Town, well 2");
  assert.equal(out.wells[1].label, "High-yield well Z9");
  assert.equal(pumpComparison({ neighbors: [well({ dist_mi: 0.03, bearing: null })], levels: handLevels }).wells[0].label, "Home well, under 0.1 mi");
  for (const w of out.wells) assert.ok(!w.note.includes("\u2014"));
});

// ---- the committed data --------------------------------------------------------------------------------------------

test("one real observation-well file gives the numbers in levels.json", () => {
  const id = "AR008-362155094254801", file = get(`data/normal/${id}.json`), got = observationLevels(file), row = levels.wells.find((w) => w.id === id);
  // Worked out here a second way: the last 180 months from the newest month with a reading, sorted, PERCENTILE.INC by hand.
  const all = file.months.mean, last = all.map((v, i) => (v === null ? -1 : i)).reduce((a, b) => Math.max(a, b)), span = all.slice(Math.max(0, last - 179), last + 1).filter((v) => v !== null).map((v) => v / 10).sort((a, b) => a - b);
  const at = (p) => { const place = p * (span.length - 1), lo = Math.floor(place); return span[lo] + (place - lo) * ((span[lo + 1] ?? span[lo]) - span[lo]); };
  near(got.drought_ft, at(0.9), 0.051, "90th percentile"); near(got.median_ft, at(0.5), 0.051, "median");
  assert.equal(got.months, span.length); assert.equal(got.from, file.months.from, "this record is under 15 years long, so it starts at its first month");
  for (const k of ["drought_ft", "median_ft", "shift_ft", "months", "from", "to", "percentile"]) assert.equal(row[k], got[k], k);
  assert.ok(got.drought_ft >= got.median_ft, "the drought level is deeper than the median");
});

test("levels.json matches what the generator makes from data/normal today", () => {
  const { wells, left_out } = droughtWells(normalIndex, (id) => get(`data/normal/${id}.json`));
  assert.equal(wells.length + left_out.length, normalIndex.wells.length);
  assert.deepEqual(levels.wells, wells, "rerun: node tools/make_drought_levels.mjs pack <download folder>");
  assert.equal(levels.drought.wells_used, wells.length); assert.equal(levels.drought.percentile, 90); assert.equal(levels.drought.near_mi, OBS_NEAR_MI);
  for (const w of levels.wells) { assert.ok(w.drought_ft >= w.median_ft, w.id); assert.ok(w.months >= 60, w.id); assert.ok(w.from <= w.to, w.id); }
});

test("the committed pump rule is whole and traceable", () => {
  const rule = levels.pump_rule;
  assert.match(rule.link, /^https:\/\/gis\.dnr\.mo\.gov\/host\/rest\/services\/water\/PubDrinkingWaterWells_SWA\/MapServer\/0$/);
  assert.match(rule.read_on, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(rule.bins[0].from_ft, 0); assert.equal(rule.bins.at(-1).to_ft, null);
  rule.bins.forEach((b, i) => { if (i) assert.equal(b.from_ft, rule.bins[i - 1].to_ft); assert.ok(b.share > 0 && b.share < 1, `${b.from_ft}`); assert.ok(b.wells >= 20); assert.ok(b.share_p25 <= b.share && b.share <= b.share_p75); });
  assert.equal(rule.bins.reduce((n, b) => n + b.wells, 0), rule.records_used);
  assert.equal(rule.records_used + Object.values(rule.left_out).reduce((n, k) => n + k, 0), rule.records_read);
  assert.ok(rule.checked.water_column_rule.median_miss_pct < rule.checked.casing_rule.median_miss_pct, "the rule used misses by less than the casing rule");
  // A 360 ft well with water at 140 ft: 220 ft of water stands in it.
  const bin = rule.bins.find((b) => b.from_ft <= 220 && (b.to_ft === null || 220 < b.to_ft)), got = pumpDepth({ depth_ft: 360, water_ft: 140 }, rule);
  assert.equal(got.pump_depth_ft, Math.round(140 + bin.share * 220)); assert.equal(got.pump_depth_estimated, true);
});

test("the pump rule from hand-made public well records: blanks left out with the reason, medians by water column", () => {
  const rows = [];
  // 20 wells with 50 ft of water, pump 20 ft down it (share 0.4); 20 with 300 ft of water, pump 150 ft down (share 0.5); 20 with 1,000 ft, share 0.2.
  for (let i = 0; i < 20; i++) rows.push([i, 150, 120, 100, 120, "Unconsolidated"], [100 + i, 400, 200, 100, 250, "Consolidated"], [200 + i, 1100, 500, 100, 300, "Consolidated"]);
  rows.push([1, 400, 200, -9999, 250, "Consolidated"], [2, 400, 200, 100, -9999, "Consolidated"], [3, -9999, 200, 100, 250, "Consolidated"], [4, 400, 200, 100, 250, "Mine Shaft"],
    [5, 400, 200, 100, 250, " "], [6, 400, 200, 100, 450, "Consolidated"], [7, 400, 200, 100, 90, "Consolidated"], [8, 400, 200, 400, 250, "Consolidated"]);
  for (let i = 0; i < 20; i++) rows.push([300 + i, 220, 150, 100, 160, "Consolidated"], [400 + i, 800, 300, 100, 380, "Consolidated"]);      // fill the 100-200 and 400-800 rows (shares 0.5 and 0.4)
  const rule = pumpRuleFrom(rows);
  assert.equal(rule.records_read, rows.length); assert.equal(rule.records_used, 100);
  assert.deepEqual(rule.left_out, { static_level_blank_zero_or_negative: 1, no_pump_depth: 1, no_well_depth: 1, mine_shaft: 1, material_not_given: 1, pump_below_the_bottom: 1, pump_at_or_above_the_static_level: 1, static_level_at_or_below_the_bottom: 1 });
  assert.deepEqual(rule.bins.map((b) => [b.from_ft, b.to_ft, b.wells, b.share]), [[0, 100, 20, 0.4], [100, 200, 20, 0.5], [200, 400, 20, 0.5], [400, 800, 20, 0.4], [800, null, 20, 0.2]]);
  assert.equal(rule.checked.water_column_rule.median_miss_pct, 0, "every hand-made well sits exactly at its row's median");
  assert.throws(() => pumpRuleFrom(rows.slice(0, 10)), /under 20 wells/);
});

test("a real place (Vernon County point): every neighbor gets a row, each drought level borrowed from a near well in its own aquifer", async () => {
  const site = await loadSite({ lat: 38.0191, lon: -94.2937 }, { radius_mi: 5, get });
  assert.ok(site.wells.length > 0);
  const drops = Object.fromEntries(site.wells.map((w) => [w.id, 5]));                    // a made-up 5 ft high case, only to exercise the step
  const out = pumpComparison({ neighbors: site.wells, highCaseDrops: drops, site, levels });
  assert.equal(out.wells.length, site.wells.length);
  const byId = new Map(levels.wells.map((w) => [w.id, w]));
  let compared = 0;
  out.wells.forEach((row, i) => {
    const w = site.wells[i];
    assert.equal(row.id, w.id); assert.equal(row.pump_depth_estimated, true);
    if (row.level_source) {
      const obs = byId.get(row.level_source.id);
      assert.equal(aquiferKey(obs.group, obs.north), aquiferKey(groupOf(w.unit), false), row.id);
      assert.ok(milesBetween(w, obs) <= OBS_NEAR_MI + 1e-9, row.id);
      near(row.drought_level_ft, w.water_ft + obs.shift_ft, 0.051, row.id);
    } else assert.equal(row.drought_level_ft, null);
    if (row.affected !== null) { compared++; assert.equal(row.affected, row.water_above_pump_ft > 0 && 5 >= row.water_above_pump_ft); }
  });
  assert.equal(out.available, compared > 0); assert.match(out.note, compared ? /neighboring wells compared at drought water levels/ : /not available/);
});

test("nearestObservation keeps to the stated distance", () => {
  assert.equal(nearestObservation(handLevels, { lat: 37.0, lon: -93.0 }, "OZ", false).id, "OBS-A");
  assert.equal(nearestObservation(handLevels, { lat: 38.0, lon: -93.0 }, "OZ", false), null, "about 48 miles from Bravo");
  assert.equal(droughtLevel(well(), { levels: handLevels, north: false }).level_source.link, "https://waterdata.usgs.gov/monitoring-location/OBS-A/");
});

test("method notes are plain sentences with the loaded numbers", () => {
  const notes = methodNotes(levels);
  assert.ok(notes.length >= 4);
  for (const n of notes) { assert.ok(!n.includes("\u2014")); assert.match(n, /\.$/); }
  assert.match(notes.join(" "), /estimate/); assert.match(notes.join(" "), /90th percentile/); assert.match(notes.join(" "), /never set to zero/);
  assert.match(methodNotes(null).join(" "), /Pump depth not available/);
});
