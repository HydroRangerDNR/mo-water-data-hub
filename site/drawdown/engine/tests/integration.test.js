// Tests for the county method on each result (result.mgs_method; method.js prepareCounty and countyMethod):
// node --test tests/integration.test.js
// These check the shape and the rules, not golden numbers: the Vernon County and Rolla numbers are recorded by
// tests/cases.test.js and golden/cases.json (task 027). Every expected value below is read from the data files or from
// another engine function, never typed in.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { loadSite } from "../site.js";
import { assess, RING_MI, ENGINE_VERSION as FROM_ASSESS } from "../assess.js";
import { ENGINE_VERSION } from "../version.js";
import * as engine from "../index.js";
import { workbookRow } from "../method.js";
import { mgsCases, plainNote, countyValuesFor, VALUES_PATH } from "../values.js";
import { pumpComparison, STATUS } from "../drought.js";
import { addedDrops } from "../nearby-pumping.js";
import { KARST_LOW_S, KARST_HIGH_S_MAX } from "../rules.js";

const app = new URL("../../", import.meta.url).pathname, get = (path) => JSON.parse(readFileSync(app + path));
const valuesFile = get(VALUES_PATH), rowOf = (key) => valuesFile.rows.find((r) => r.key === key);
const loaded = new Map(), siteAt = (spot) => { const id = `${spot.lat},${spot.lon}`; if (!loaded.has(id)) loaded.set(id, loadSite(spot, { radius_mi: 5, get })); return loaded.get(id); };
const sites = get("engine/tests/assess_sites.json").sites, place = (id) => sites.find((s) => s.id === id);
const near = (a, b, share, floor = 1e-9) => Math.abs(a - b) <= share * Math.max(Math.abs(b), floor);

// The brief's Vernon County case (Marmaton River): 38.0191, -94.2937; 1,050 ft; 1,000,000 gallons a day; 180 days.
const VERNON = { lat: 38.0191, lon: -94.2937, depth_ft: 1050, rate_gpd: 1000000, days: 180 };
// A deep Ozark well in Jackson County, where the county's Bedrock row is the shallow low-yield rock (method B5): no row fits.
const NO_ROW = { lat: 39.1428, lon: -94.4058, depth_ft: 1500, rate_gpd: 1000000, days: 180 };

const KEYS = ["values_used", "rating", "worst", "central", "highest", "disagreement", "karst", "site_test", "drought", "nearby_pumping", "notes"];
const DROUGHT_KEYS = ["id", "label", "drought_level_ft", "level_source", "pump_depth_ft", "pump_depth_estimated", "water_above_pump_ft", "high_case_drop_ft", "existing_pumping_drop_ft", "affected", "status", "note"];

test("Vernon County: result.mgs_method has the ARCHITECTURE section 6 shape, from the county row", async () => {
  const site = await siteAt(VERNON), r = assess(VERNON, site), m = r.mgs_method, row = rowOf("Vernon|Bedrock");
  assert.equal(r.ok, true);
  assert.deepEqual(Object.keys(m), KEYS);
  // Which values, and the versions every result, report and receipt carries.
  assert.equal(m.values_used.source, "county_workbook"); assert.equal(m.values_used.row_key, "Vernon|Bedrock");
  assert.equal(m.values_used.values_version, valuesFile.values_version); assert.equal(r.meta.values_version, valuesFile.values_version);
  assert.equal(m.values_used.engine_version, ENGINE_VERSION); assert.equal(r.meta.engine_version, ENGINE_VERSION);
  assert.equal(m.values_used.cells["T.low"], row.provenance["T.low"]);
  assert.deepEqual(m.values_used.sources, row.sources);
  // The rating is the row's, on the 1 to 5 scale, with its words.
  assert.deepEqual([m.rating.value, m.rating.words, m.rating.source], [row.rating, row.rating_words, "county_workbook"]);
  // Worst case = low T, low S; central = central T and S; leakage from the row because shale is mapped here.
  assert.equal(m.worst.label, "Worst case (low T)");
  assert.deepEqual([m.worst.T, m.worst.S, m.worst.leakance], [row.T.low, row.S.low, r.values.leakance ? row.leakance.low : null]);
  assert.deepEqual([m.central.T, m.central.S], [row.T.central, row.S.central]);
  assert.deepEqual(m.worst.rings.map((q) => q.mi), RING_MI); assert.deepEqual(m.central.rings.map((q) => q.mi), RING_MI);
  assert.equal(m.worst.at_mi, r.headline.at_mi); assert.equal(m.central.at_mi, r.headline.at_mi);
  assert.equal(m.worst.drop_ft_at_check, m.worst.rings.find((q) => q.mi === m.worst.at_mi).drop_ft);
  // The range holds the central value, and its high end is never below the worst case at the reading distance.
  assert.ok(m.central.range.low_ft <= m.central.drop_ft_at_check && m.central.drop_ft_at_check <= m.central.range.high_ft);
  assert.ok(m.central.range.high_ft >= m.worst.drop_ft_at_check);
  assert.ok(m.highest.drop_ft_at_check >= m.worst.drop_ft_at_check && m.highest.drop_ft_at_check >= m.central.drop_ft_at_check);
  for (const block of [m.worst, m.central]) for (const q of block.rings) assert.ok(Number.isFinite(q.drop_ft) && q.drop_ft >= 0);
  // Not karst (B1), site test and drought blocks present, notes are plain sentences.
  assert.equal(m.karst, null);
  assert.equal(typeof m.site_test.needed, "boolean"); assert.ok(Array.isArray(m.site_test.reasons)); assert.match(m.site_test.note, /No withdrawal size alone requires a site test/);
  assert.equal(m.site_test.needed, m.site_test.reasons.length > 0);
  for (const w of m.drought.wells) assert.deepEqual(Object.keys(w), DROUGHT_KEYS);
  assert.ok(m.notes.length > 5 && m.notes.every((n) => typeof n === "string" && n.length > 10));
  assert.ok(m.notes.some((n) => n.includes("reviewed by Missouri Geological Survey staff")));
  assert.ok(m.notes.some((n) => n.includes('"are only locally accurate, and cannot be applied to other locations."')));
  // It survives a trip through JSON, as a run receipt does.
  assert.deepEqual(JSON.parse(JSON.stringify(m)), m);
});

test("the statewide map stays available: the main answer is unchanged in shape and still the statewide one", async () => {
  const site = await siteAt(VERNON), r = assess(VERNON, site);
  for (const k of ["rings", "profile", "neighbors", "counts", "headline", "values", "method", "workbook", "compare", "cautions", "notes", "sensitivity"]) assert.ok(k in r, k);
  assert.equal(r.rings.length, RING_MI.length); assert.ok(r.rings.every((q) => q.p10 <= q.p50 && q.p50 <= q.p90));
  // result.workbook now reads the same county row as result.mgs_method.
  assert.equal(r.workbook.key, r.mgs_method.values_used.row_key); assert.deepEqual(r.workbook.T, rowOf("Vernon|Bedrock").T);
  assert.match(r.workbook.label, /^The DNR county workbook, reviewed by Missouri Geological Survey staff$/);
});

test("a disagreement the workbook flags on the row is run both ways (Vernon County)", async () => {
  const site = await siteAt(VERNON), m = assess(VERNON, site).mgs_method, row = rowOf("Vernon|Bedrock");
  assert.equal(row.disagreement, true);
  const d = m.disagreement, runs = [d, d.also].filter(Boolean), flagged = runs.find((x) => x.by === "workbook_row");
  assert.ok(flagged, "the row's own DISAGREEMENT is run");
  assert.equal(flagged.model.T, row.model.T.median); assert.equal(flagged.model.source, "usgs_model_county_median");
  assert.equal(flagged.local.T, row.T.central); assert.equal(flagged.local.drop_ft_at_check, m.central.drop_ft_at_check);
  assert.ok(flagged.model.drop_ft_at_check > 0 && flagged.model.drop_ft_at_check !== flagged.local.drop_ft_at_check);
  assert.ok(near(flagged.ratio, Math.max(row.T.central, row.model.T.median) / Math.min(row.T.central, row.model.T.median), 1e-3));
  assert.match(flagged.text, /DISAGREEMENT/); assert.match(flagged.text, /Both are run/);
  assert.ok(m.notes.includes(flagged.text));
});

test("rule G against the statewide map: more than 3 times apart is a DISAGREEMENT, with both runs", async () => {
  let seen = 0;
  for (const id of ["neosho", "west_plains"]) {
    const s = place(id), site = await siteAt(s), r = assess(s, site), m = r.mgs_method, row = rowOf(m.values_used.row_key);
    const ratio = Math.max(row.T.central, r.values.T.p50) / Math.min(row.T.central, r.values.T.p50);
    if (!(ratio > 3)) continue;
    seen++;
    const d = [m.disagreement, m.disagreement?.also].find((x) => x?.by === "rule_g");
    assert.ok(d, `${id}: ratio ${ratio.toFixed(2)} is flagged`);
    assert.equal(d.model.source, "statewide_grid"); assert.ok(near(d.model.T, r.values.T.p50, 1e-5));
    // The statewide run is the main answer itself, at the reading distance.
    const ring = r.rings.find((q) => q.mi === r.headline.at_mi);
    assert.deepEqual([d.model.drop_ft_at_check, d.model.range.low_ft, d.model.range.high_ft], [ring.p50, ring.p10, ring.p90]);
    assert.equal(d.local.drop_ft_at_check, m.central.drop_ft_at_check);
    assert.ok(near(d.ratio, ratio, 1e-3)); assert.match(d.text, /^DISAGREEMENT: /); assert.match(d.text, /Both are run/);
  }
  assert.ok(seen > 0, "at least one place where the county and the map are more than 3 times apart");
});

test("karst Ozark rock (a B2 row) is run with the low and the high karst storage (Rolla)", async () => {
  const s = place("rolla"), site = await siteAt(s), r = assess(s, site), m = r.mgs_method, row = rowOf(m.values_used.row_key);
  assert.equal(row.method, "B2"); assert.equal(m.values_used.method, "B2");
  assert.ok(m.karst, "karst runs are given");
  assert.equal(m.karst.low_S.S, KARST_LOW_S); assert.ok(m.karst.high_S.S > KARST_LOW_S && m.karst.high_S.S <= KARST_HIGH_S_MAX);
  assert.equal(m.karst.T, row.T.central);
  assert.ok(m.karst.low_S.drop_ft_at_check > 0 && m.karst.high_S.drop_ft_at_check > 0);
  // Less storage always means more drop for one T, so the quick, deep response is the larger one.
  assert.ok(m.karst.low_S.drop_ft_at_check >= m.karst.high_S.drop_ft_at_check);
  assert.ok(m.notes.some((n) => n.startsWith("Karst Ozark rock (method B2)")));
});

test("no county row: the statewide map is used and the result says so", async () => {
  const site = await siteAt(NO_ROW), r = assess(NO_ROW, site), m = r.mgs_method;
  assert.equal(r.ok, true); assert.equal(r.well.group, "OZ");
  assert.equal(workbookRow(site, r.well.group, r.method.code), null, "the county's Bedrock row is not an Ozark method");
  assert.equal(m.values_used.source, "statewide_grid"); assert.equal(m.values_used.row_key, null);
  assert.equal(m.values_used.values_version, valuesFile.values_version, "the values file was still read");
  assert.equal(m.rating.source, "statewide_grid"); assert.equal(m.rating.value, r.values.evidence.rating);
  assert.ok(near(m.worst.T, r.values.normal.T.p10, 1e-5)); assert.ok(near(m.central.T, r.values.normal.T.p50, 1e-5));
  assert.equal(m.disagreement, null);
  assert.ok(m.notes.some((n) => /^Values used: the statewide map\. .*have no row for Jackson County/.test(n)));
  assert.ok(m.notes.some((n) => /Rule G .* is not run/.test(n)));
});

test("a county with its rows taken away, and a values file that cannot be opened, both fall back to the map", async () => {
  const site = await siteAt(VERNON), bare = assess(VERNON, { ...site, workbook: { ...site.workbook, rows: [] } });
  assert.equal(bare.mgs_method.values_used.source, "statewide_grid"); assert.equal(bare.mgs_method.rating.source, "statewide_grid");
  // loadSite reads a file that cannot be opened as null, which countyValuesFor turns into this.
  const lost = { ...site, workbook: countyValuesFor(null, site.county) }, r = assess(VERNON, lost);
  assert.equal(r.ok, true); assert.equal(lost.workbook.available, false); assert.equal(r.meta.values_version, null); assert.equal(r.workbook, null);
  assert.equal(r.mgs_method.values_used.source, "statewide_grid"); assert.ok(r.mgs_method.notes.some((n) => n.includes("could not be opened")));
});

test("drought rows: every pump depth is marked estimated, and the kept rows agree with drought.js on its own", async () => {
  for (const id of ["springfield", "rolla", "joplin"]) {
    const s = place(id), site = await siteAt(s), r = assess(s, site), dr = r.mgs_method.drought;
    assert.ok(dr.wells.length > 0, id);
    for (const w of dr.wells) {
      assert.deepEqual(Object.keys(w), DROUGHT_KEYS, `${id} ${w.id}`);
      assert.equal(w.pump_depth_estimated, true, `${id} ${w.id}`);
      if (w.pump_depth_ft !== null) assert.match(w.note, /Pump depth is estimated, not recorded/);
      assert.equal(w.affected === null, w.water_above_pump_ft === null, `${id} ${w.id}: compared exactly when the water above the pump is known`);
      if (w.affected !== null) assert.ok(w.high_case_drop_ft >= 0);
    }
    assert.equal(dr.compared, dr.wells.filter((w) => w.affected !== null).length);
    // drought.js run directly on the same wells with the same high-case drops gives the same rows.
    const counted = r.neighbors.filter((n) => n.drop), drops = new Map(dr.wells.filter((w) => w.high_case_drop_ft !== null).map((w) => [w.id, w.high_case_drop_ft]));
    const existing = new Map(dr.wells.filter((w) => w.existing_pumping_drop_ft !== null).map((w) => [w.id, w.existing_pumping_drop_ft]));
    const direct = new Map(pumpComparison({ neighbors: counted, highCaseDrops: drops, existingDrops: existing.size ? existing : null, site, levels: get("data/drought/levels.json") }).wells.map((w) => [w.id, w]));
    for (const w of dr.wells) {
      const d = direct.get(w.id);
      assert.deepEqual([w.drought_level_ft, w.pump_depth_ft, w.water_above_pump_ft], [d.drought_level_ft, d.pump_depth_ft, d.water_above_pump_ft], `${id} ${w.id}`);
      // Here the drop comes rounded to the hundredth, so the drop written in an affected well's note may differ in its last digit.
      const words = (note) => note.replace(/The high-case drop \([\d.,]+ ft\)/, "The high-case drop").replace(/alone \([\d.,]+ ft in the high case\)/, "alone").replace(/alone gives [\d.,]+ ft/, "alone gives");
      if (w.affected !== null) { assert.equal(w.affected, d.affected, `${id} ${w.id}`); assert.equal(words(w.note), words(d.note), `${id} ${w.id}`); }
    }
    // Rule I: every affected well is a reason (named, or counted past five), and the site test follows.
    const hit = dr.wells.filter((w) => w.affected === true).length, st = r.mgs_method.site_test;
    assert.equal(st.wells_affected, hit);
    if (hit) { assert.equal(st.needed, true); assert.ok(st.reasons.some((x) => x.startsWith("the high case affects "))); }
  }
});

test("rule I asks about the proposed withdrawal: at 100 gallons a day no well is affected, and existing pumping is listed apart", async () => {
  // engine-math verify round 1: existing public pumping alone used to set the site test at any new rate (Rolla 215
  // wells at 100 gal/day). A well counts only when the new well's high case, with the nearby pumping added, reaches
  // its estimated pump and the nearby pumping alone does not.
  for (const id of ["rolla", "sikeston", "sugarcreek", "springfield"]) {
    const s = place(id), site = await siteAt(s);
    for (const rate_gpd of [100, s.rate_gpd]) {
      const m = assess({ ...s, rate_gpd }, site).mgs_method, st = m.site_test, rows = m.drought.wells;
      for (const w of rows.filter((x) => x.affected === true)) {
        assert.equal(w.status, STATUS.reaches, `${id} ${w.id}`);
        assert.ok(w.water_above_pump_ft > 0 && w.high_case_drop_ft >= w.water_above_pump_ft - 0.01, `${id} ${w.id}: reaches the pump`);
        assert.ok(w.existing_pumping_drop_ft === null || w.existing_pumping_drop_ft < w.water_above_pump_ft + 0.01, `${id} ${w.id}: not by the nearby pumping alone`);
      }
      for (const w of rows.filter((x) => x.status === STATUS.shortExisting)) assert.ok(w.existing_pumping_drop_ft >= w.water_above_pump_ft - 0.01, `${id} ${w.id}`);
      for (const w of rows.filter((x) => x.status === STATUS.shortBefore)) assert.ok(w.water_above_pump_ft <= 0, `${id} ${w.id}`);
      assert.equal(st.wells_affected, rows.filter((x) => x.affected === true).length);
      assert.equal(st.wells_short_before_pumping, rows.filter((x) => x.status === STATUS.shortBefore).length);
      assert.equal(st.wells_short_from_existing_pumping, rows.filter((x) => x.status === STATUS.shortExisting).length);
      if (st.wells_short_before_pumping + st.wells_short_from_existing_pumping) assert.match(st.listed_apart, /^Not counted for the site test, because this withdrawal does not cause it: /);
      else assert.equal(st.listed_apart, null);
      if (rate_gpd === 100) {
        assert.equal(st.wells_affected, 0, `${id}: 100 gallons a day reaches no pump`);
        assert.ok(!st.reasons.some((x) => x.startsWith("the high case affects")), `${id}: ${st.reasons.join("; ")}`);
        assert.equal(st.needed, [4, 5].includes(m.rating.value), `${id}: only the rating can call for a site test at 100 gallons a day`);
      }
    }
  }
});

test("Sugar Creek: wells already below the estimated pump at drought levels do not set the site test", async () => {
  // functionality verify round 1: four Independence wells with 0 ft of high-case drop were called affected.
  const s = place("sugarcreek"), m = assess(s, await siteAt(s)).mgs_method;
  const short = m.drought.wells.filter((w) => w.status === STATUS.shortBefore);
  assert.ok(short.length > 0, "the wells already at or below their pumps are listed");
  for (const w of short) { assert.equal(w.affected, false); assert.ok(w.water_above_pump_ft <= 0); assert.match(w.note, /before any new pumping/); }
  assert.equal(m.site_test.wells_affected, 0);
  if (![4, 5].includes(m.rating.value)) assert.equal(m.site_test.needed, false);
  assert.ok(m.notes.some((n) => /^Not counted for the site test/.test(n)));
});

test("a DISAGREEMENT row is run against the value the workbook compared it with (the six rows with no model median)", async () => {
  // workbook-rules verify round 1: these six rows name a map, regional or Bootheel value in their basis, not a model median.
  const spots = { "Montgomery|Bedrock": [38.98, -91.47, 900], "Madison|Bedrock": [37.48, -90.34, 600], "Callaway|Bedrock": [38.83, -91.92, 900], "Pike|Bedrock": [39.34, -91.17, 900], "Scott|Alluvial": [37.05, -89.57, 60] };
  for (const [key, [lat, lon, depth_ft]] of Object.entries(spots)) {
    const s = { lat, lon, depth_ft, rate_gpd: 1000000, days: 180 }, r = assess(s, await siteAt(s)), m = r.mgs_method, row = rowOf(key);
    assert.equal(m.values_used.row_key, key);
    assert.equal(row.model.T.median, null, `${key} has no model median`);
    assert.ok(row.disagreement_against.T > 0 && row.disagreement_against.checked, `${key}: the comparison value is in the values file`);
    const flagged = [m.disagreement, m.disagreement?.also].find((x) => x?.by === "workbook_row");
    assert.ok(flagged, `${key}: the workbook's own flag is kept, also when rule G flags too`);
    assert.equal(flagged.model.T, row.disagreement_against.T); assert.equal(flagged.model.source, "county_workbook_basis");
    assert.match(flagged.text, new RegExp(`between its local tests and ${row.disagreement_against.what}`));
    assert.match(flagged.text, /\("Disagreement: [^"]+\."\)/, `${key}: the workbook's sentence is quoted`);
    assert.doesNotMatch(flagged.text, /does not list|names no comparison value/);
  }
  const montgomery = rowOf("Montgomery|Bedrock").disagreement_against;
  assert.deepEqual([montgomery.T, montgomery.what], [960, "the map value"], "Montgomery's basis says to run the 960 case");
  assert.equal(rowOf("Madison|Bedrock").disagreement_against.T, 524);
});

test("plainNote reads every wording of the workbook's DISAGREEMENT sentence", () => {
  const cases = [
    ["DISAGREEMENT: the local test is 5.4 times the map value of 960; run both.", "Disagreement: the local test is about 5 times above the map value of 960."],
    ["DISAGREEMENT: the local tests are 3.6 times the regional value; run both.", "Disagreement: the local tests are about 4 times above the regional value."],
    ["DISAGREEMENT: the test is 0.072 times the Bootheel average; run both.", "Disagreement: the test is far below the Bootheel average."],
    ["DISAGREEMENT: local tests are 0.3 times the model median; run both.", "Disagreement: the local tests are about 3 times below the USGS model here."]
  ];
  for (const [loud, plain] of cases) assert.equal(plainNote(loud), plain);
  for (const row of valuesFile.rows) assert.doesNotMatch(plainNote(row.basis ?? "") ?? "", /DISAGREEMENT/, row.key);
});

test("the worst case and the central value carry distance and day curves that end on their rings", async () => {
  const site = await siteAt(VERNON), r = assess(VERNON, site), m = r.mgs_method;
  for (const block of [m.worst, m.central]) {
    assert.deepEqual(block.profile.mi, r.profile.mi); assert.equal(block.profile.drop_ft.length, r.profile.mi.length);
    assert.ok(block.profile.drop_ft.every((v, i, all) => v >= 0 && (i === 0 || v <= all[i - 1] + 1e-9)), "the drop falls with distance");
    assert.deepEqual(block.time.days, r.time.days); assert.deepEqual(block.time.recovery.days, r.time.recovery.days);
    for (const q of block.time.series) {
      const ring = block.rings.find((x) => x.mi === q.mi);
      assert.ok(near(q.drop_ft.at(-1), ring.drop_ft, 1e-6), `${block.label} ${q.mi} mi: the day curve ends on the ring`);
      assert.ok(q.drop_ft.every((v, i, all) => i === 0 || v >= all[i - 1] - 1e-9), "the drop grows while pumping");
    }
  }
  // A new rate rescales the curves (Vernon is confined, so there is no thinning).
  const twice = assess({ ...VERNON, rate_gpd: 2000000 }, site).mgs_method;
  assert.ok(near(twice.central.time.series[1].drop_ft[3], 2 * m.central.time.series[1].drop_ft[3], 1e-4));
});

test("nearby pumping wells: each well's added drop, and their sum, agree with addedDrops in nearby-pumping.js", async () => {
  let seen = 0;
  for (const id of ["springfield", "joplin", "sugarcreek"]) {
    const s = place(id), site = await siteAt(s), r = assess(s, site), m = r.mgs_method, np = m.nearby_pumping, list = site.pumping[r.well.group];
    if (!np.available) { assert.match(np.note, /not included/); continue; }
    seen++;
    assert.equal(np.wells.length, list.wells.length); assert.ok(np.wells.every((w) => w.gpm > 0 && typeof w.source === "string"));
    const sum = np.wells.reduce((a, w) => a + w.drop_added_ft, 0);
    assert.ok(near(sum, np.total_added_ft, 1e-4, 1e-6));
    // The same wells through addedDrops, at the reading point, with the central values and the river at its middle state.
    const b = r.profile.bearing_deg * Math.PI / 180, at = r.headline.at_mi * 5280, point = { x: at * Math.sin(b), y: at * Math.cos(b) };
    const check = addedDrops({ wells: list.wells, aquifer: { T: m.central.T, S: m.central.S, leakance: m.central.leakance }, receptors: [point], day: s.days, boundaries: r.method.draw_lines });
    assert.ok(near(check.drops[0], np.total_added_ft, 1e-3, 1e-4), `${id}: ${check.drops[0]} against ${np.total_added_ft}`);
    // Added on top of the central value at the reading point.
    assert.ok(m.central.with_nearby_pumping_ft >= m.central.drop_ft_at_check - 1e-9);
    assert.ok(m.worst.with_nearby_pumping_ft >= m.worst.drop_ft_at_check - 1e-9);
  }
  assert.ok(seen > 0);
});

test("kept work changes nothing: a warm site gives the same block as a fresh one, after other rates and days", async () => {
  const warm = await siteAt(VERNON);
  for (const ask of [{ rate_gpd: 400000 }, { days: 60 }, { check_mi: 2 }]) assess({ ...VERNON, ...ask }, warm);
  const cold = await loadSite(VERNON, { radius_mi: 5, get }), twice = { ...VERNON, rate_gpd: 2000000 };
  assert.deepEqual(assess(twice, warm).mgs_method, assess(twice, cold).mgs_method);
  // A rate alone scales the new well's drop (thinning aside, Vernon is confined).
  const one = assess(VERNON, warm).mgs_method, two = assess(twice, warm).mgs_method;
  assert.ok(near(two.worst.drop_ft_at_check, 2 * one.worst.drop_ft_at_check, 1e-4));
});

test("the cases follow the workbook's calculator, and river sand pumped for months drops the low storage", () => {
  const row = rowOf("Jackson|Alluvial"), cases = mgsCases(row, { leaky: false }), byId = new Map(cases.map((c) => [c.id, c]));
  assert.deepEqual(cases.slice(0, 3).map((c) => c.id), ["worst", "central", "high_T"]);
  assert.equal(cases.filter((c) => c.id.startsWith("T_")).length, 9);
  assert.deepEqual([byId.get("worst").T, byId.get("worst").S], [row.T.low, row.S.low]);
  const long = new Map(mgsCases(row, { leaky: false, longSand: true }).map((c) => [c.id, c]));
  assert.equal(long.get("worst").S, row.S.central); assert.equal(long.get("T_high_S_low").S, row.S.central); assert.equal(long.get("high_T").S, row.S.high);
  assert.equal(plainNote("DISAGREEMENT: the local tests are 0.27 times the model median; run both."), "Disagreement: the local tests are about 4 times below the USGS model here.");
  assert.equal(plainNote("NO PUBLISHED VALUE FOUND. Placeholder."), "No published value found. Placeholder.");
});

test("one engine version, set in version.js, passed on by assess.js and index.js", () => {
  assert.equal(FROM_ASSESS, ENGINE_VERSION); assert.equal(engine.ENGINE_VERSION, ENGINE_VERSION);
  const setting = readdirSync(new URL("..", import.meta.url)).filter((f) => f.endsWith(".js")).filter((f) => /export const ENGINE_VERSION\s*=/.test(readFileSync(new URL(`../${f}`, import.meta.url), "utf8")));
  assert.deepEqual(setting, ["version.js"]);
  assert.equal(typeof engine.assess, "function"); assert.equal(typeof engine.loadSite, "function"); assert.equal(typeof engine.pumpComparison, "function");
});

// ---------------------------------------------------------------------------------------------------------------
// No staff names. They are never typed into this repository, so this test reads them from the private internal-terms
// list when it is on this computer (the same list .githooks/check_internal_terms.sh reads), and always checks the
// patterns that a name would make: a person's possessive in front of the workbook's words, and a reviewer line.
// ---------------------------------------------------------------------------------------------------------------
const PERSON_BEFORE_WORKBOOK = /\b(?:[A-Z][a-z]+ )?[A-Z][a-z]+'s (?:county workbook|county values?|workbook|evidence scale|method codes|Methods sheet)/;
const REVIEWER_LINE = /Reviewed by MGS \(/i;

function privateTerms() {
  const file = process.env.INTERNAL_TERMS_FILE || `${homedir()}/.config/mo-water-data-hub/internal-terms.txt`;
  if (!existsSync(file)) return null;
  return readFileSync(file, "utf8").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
}

test("no staff name in any result text, engine file or file this task writes", async (t) => {
  const texts = [], results = [];
  for (const spot of [VERNON, NO_ROW, place("rolla"), place("neosho"), place("sugarcreek")]) {
    const site = await siteAt(spot), r = assess(spot, site);
    results.push([`result at ${spot.lat}, ${spot.lon}`, JSON.stringify(r)]);
    // The method notes are written by the engine, so they must also be free of em dashes (some public well names hold one).
    assert.ok(!r.mgs_method.notes.join(" ").includes("\u2014"), "no em dash in the method notes");
  }
  const engineDir = new URL("..", import.meta.url), testsDir = new URL("./", import.meta.url);
  for (const f of readdirSync(engineDir).filter((f) => /\.(js|md)$/.test(f))) texts.push([`engine/${f}`, readFileSync(new URL(f, engineDir), "utf8")]);
  for (const f of readdirSync(testsDir).filter((f) => f.endsWith(".js"))) if (f !== "integration.test.js") texts.push([`engine/tests/${f}`, readFileSync(new URL(f, testsDir), "utf8")]);
  for (const f of ["data/value_sources.json", "tools/make_site_files.py"]) texts.push([f, readFileSync(app + f, "utf8")]);
  for (const [where, text] of [...texts, ...results]) { assert.doesNotMatch(text, PERSON_BEFORE_WORKBOOK, where); assert.doesNotMatch(text, REVIEWER_LINE, where); }
  for (const [where, text] of texts) assert.ok(!text.includes("\u2014"), `${where}: no em dash`);
  const terms = privateTerms();
  if (!terms) { t.diagnostic("the private internal-terms list is not on this computer, so only the name patterns were checked"); return; }
  for (const [where, text] of [...texts, ...results]) for (const term of terms) assert.ok(!text.toLowerCase().includes(term.toLowerCase()), `${where} holds a private term (line ${terms.indexOf(term) + 1} of the list)`);
});
