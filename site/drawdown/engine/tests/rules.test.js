// Tests for the runtime rules F (karst storage runs), G (disagreement) and I (site test needed):
//   node --test tests/rules.test.js   (from site/drawdown/engine)
// The first test runs every case in fixtures/rules_shared.json, which the Python rules must answer the same way
// (pipeline/drawdown_values/tests/test_rules_agree.py). The rest are unit tests of the JavaScript details.
//
// How a shared case reads (inputs are named as in ARCHITECTURE section 5.2):
//   F_karst  input { method, setting, S: { low, central, high } }  expected null, or { low_S, high_S } (the two storages)
//   G        input { local_T, model_T }                             expected { flagged, ratio } (ratio null when missing;
//                                                                   compared within a share of 1e-9)
//   I        input { rating, high_case_affects_a_well }             expected { needed, by_rating, by_high_case }
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  karstStorageRuns, disagreement, siteTestNeeded, storagePlausible, rulesMismatch,
  KARST_METHOD, KARST_LOW_S, KARST_HIGH_S_MAX, PLAUSIBLE_S, DISAGREEMENT_RATIO, SITE_TEST_RATINGS
} from "../rules.js";

const here = (path) => new URL(path, import.meta.url);
const shared = JSON.parse(readFileSync(here("fixtures/rules_shared.json"), "utf8"));
const EM_DASH = "\u2014";
const KARST_WORDS = "Ozark Aquifer (unconfined to semiconfined, karst)";
const PHELPS_S = { low: 0.0002, central: 0.0046, high: 0.02 };      // Aquifer Values, Phelps|Bedrock (method B2)

// ---------------------------------------------------------------------------------------------------------------
// Shared cases
// ---------------------------------------------------------------------------------------------------------------

/** Runs one shared case through the JavaScript rule and returns the answer in the fixture's shape. */
function answerOf({ rule, input }) {
  if (rule === "F_karst") {
    const runs = karstStorageRuns({ method: input.method, setting: input.setting, S: input.S });
    return runs && { low_S: runs.low_S.S, high_S: runs.high_S.S };
  }
  if (rule === "G") {
    const { flagged, ratio } = disagreement({ localT: input.local_T, modelT: input.model_T });
    return { flagged, ratio };
  }
  if (rule === "I") {
    const { needed, reasons } = siteTestNeeded({ rating: input.rating, affectedWells: input.high_case_affects_a_well });
    return { needed, by_rating: reasons.includes("rating 4 or 5"), by_high_case: reasons.some((r) => r.startsWith("the high case affects ")) };
  }
  throw new Error(`unknown rule ${rule}`);
}

test("every shared case gives the expected answer", () => {
  assert.ok(shared.length >= 30, `only ${shared.length} shared cases`);
  for (const c of shared) {
    const got = answerOf(c), label = `${c.rule}: ${c.name}`;
    if (c.rule === "G" && c.expected.ratio !== null) {
      assert.equal(got.flagged, c.expected.flagged, label);
      assert.ok(Math.abs(got.ratio - c.expected.ratio) <= 1e-9 * c.expected.ratio, `${label}: ratio ${got.ratio}, expected ${c.expected.ratio}`);
    } else {
      assert.deepEqual(got, c.expected, label);
    }
  }
});

test("the shared cases cover the edges the rules turn on", () => {
  const of = (rule) => shared.filter((c) => c.rule === rule);
  const g = of("G"), i = of("I"), f = of("F_karst");
  assert.ok(g.some((c) => c.expected.ratio === 3 && !c.expected.flagged), "a ratio of exactly 3, not flagged");
  assert.ok(g.some((c) => c.expected.ratio > 3 && c.expected.ratio < 3.01 + 1e-12 && c.expected.flagged), "a ratio just over 3, flagged");
  assert.ok(g.some((c) => c.expected.ratio === null), "a missing value");
  assert.ok(i.some((c) => c.input.rating === 3 && c.input.high_case_affects_a_well && c.expected.needed), "rating 3 with an affected well");
  for (const rating of [4, 5]) assert.ok(i.some((c) => c.input.rating === rating && !c.input.high_case_affects_a_well && c.expected.needed), `rating ${rating} with none affected`);
  assert.ok(f.some((c) => c.input.method === "B2" && c.expected), "a karst method");
  assert.ok(f.filter((c) => c.input.method !== "B2" && c.expected === null).length >= 4, "non-karst methods");
  for (const c of shared) assert.deepEqual(Object.keys(c).sort(), ["expected", "input", "name", "rule"], `case keys: ${c.name}`);
});

test("the shared file holds plain JSON numbers and strings, and no em dash", () => {
  const text = readFileSync(here("fixtures/rules_shared.json"), "utf8");
  assert.ok(!text.includes(EM_DASH));
  assert.ok(!/NaN|Infinity|undefined/.test(text));
});

// ---------------------------------------------------------------------------------------------------------------
// Rule F, karst storage runs
// ---------------------------------------------------------------------------------------------------------------

test("rule F numbers are the Methods sheet's row B2", () => {
  assert.equal(KARST_METHOD, "B2");
  assert.equal(KARST_LOW_S, 0.0002);
  assert.equal(KARST_HIGH_S_MAX, 0.02);
  assert.deepEqual(PLAUSIBLE_S, [0.00001, 0.3]);
});

test("a karst row runs low 0.0002 and its own high storage, labeled as the engine labels the two runs", () => {
  const runs = karstStorageRuns({ method: "B2", setting: KARST_WORDS, S: PHELPS_S });
  assert.deepEqual(runs.low_S, { S: 0.0002, label: "Low storage: the quick, deep response" });
  assert.deepEqual(runs.high_S, { S: 0.02, label: "High storage: long-term draining", from: "row" });
  assert.match(runs.note, /method B2/);
  assert.match(runs.note, /S 0\.0002 for the quick, deep response and S 0\.02 for long-term draining/);
});

test("the high run says where its storage came from: the row, the 0.02 cap, or the Methods sheet", () => {
  const from = (S) => karstStorageRuns({ method: "B2", S }).high_S;
  assert.deepEqual(from({ high: 0.01 }), { S: 0.01, label: "High storage: long-term draining", from: "row" });
  assert.deepEqual(from({ high: 0.05 }), { S: 0.02, label: "High storage: long-term draining", from: "capped" });
  for (const S of [null, undefined, {}, { high: null }, { high: 0.5 }, { high: 0.0001 }, { high: -0.02 }, { high: Number.NaN }, { high: "0.02" }, 0.02]) {
    assert.deepEqual(from(S), { S: 0.02, label: "High storage: long-term draining", from: "methods" }, `S = ${JSON.stringify(S)}`);
  }
  assert.match(karstStorageRuns({ method: "B2", S: { high: 0.05 } }).note, /high storage of 0\.05, above the 0\.02 the Methods sheet allows/);
  assert.match(karstStorageRuns({ method: "B2", S: null }).note, /no usable high storage, so the Methods sheet's 0\.02 is used/);
});

test("the low run is always 0.0002, whatever low storage the row gives", () => {
  assert.equal(karstStorageRuns({ method: "B2", S: { low: 0.0001, central: 0.004, high: 0.02 } }).low_S.S, 0.0002);
  assert.equal(karstStorageRuns({ method: "B2", S: { low: 0.001, central: 0.004, high: 0.02 } }).low_S.S, 0.0002);
});

test("the statewide grid's storage shape (p10, p50, p90) is read by its 90th percentile", () => {
  assert.equal(karstStorageRuns({ method: "B2", S: { p10: 0.0001, p50: 0.003, p90: 0.015 } }).high_S.S, 0.015);
  assert.equal(karstStorageRuns({ method: "B2", S: { p10: 0.0001, p50: 0.003, p90: 0.04 } }).high_S.from, "capped");
});

test("the method code decides; the aquifer words are read only when there is no code", () => {
  assert.ok(karstStorageRuns({ method: " b2 ", S: PHELPS_S }), "the code is read without case or spaces");
  assert.equal(karstStorageRuns({ method: "B1", setting: KARST_WORDS, S: PHELPS_S }), null, "a non-karst code wins over karst words");
  assert.ok(karstStorageRuns({ method: null, setting: KARST_WORDS, S: PHELPS_S }), "karst Ozark words with no code");
  assert.ok(karstStorageRuns({ setting: "Ozark aquifer at the surface, karst", S: PHELPS_S }), "the engine's own B2 name");
  assert.equal(karstStorageRuns({ setting: "Ozark Aquifer (confined, leaky)", S: PHELPS_S }), null);
  assert.equal(karstStorageRuns({ setting: "Springfield Plateau aquifer, karst", S: PHELPS_S }), null, "karst outside the Ozark aquifer");
  assert.equal(karstStorageRuns({ S: PHELPS_S }), null);
  assert.equal(karstStorageRuns(), null);
});

test("every method code other than B2 gets no karst runs", () => {
  for (const method of ["B1", "B3", "B4", "B5", "B6", "A1", "A2", "A3", "D1", "D2", "G1", ""]) {
    assert.equal(karstStorageRuns({ method, setting: method ? undefined : "Missouri River alluvium", S: PHELPS_S }), null, method);
  }
});

test("storage is plausible from 0.00001 to 0.3, ends included", () => {
  for (const S of [0.00001, 0.0002, 0.02, 0.3]) assert.ok(storagePlausible(S), String(S));
  for (const S of [0.000009, 0.31, 0, -0.1, null, undefined, Number.NaN, Infinity, "0.02"]) assert.ok(!storagePlausible(S), String(S));
});

// ---------------------------------------------------------------------------------------------------------------
// Rule G, disagreement
// ---------------------------------------------------------------------------------------------------------------

test("rule G flags only more than 3 times apart", () => {
  assert.equal(DISAGREEMENT_RATIO, 3);
  assert.equal(disagreement({ localT: 100, modelT: 300 }).flagged, false);
  assert.equal(disagreement({ localT: 0.7, modelT: 2.1 }).flagged, false, "2.1 / 0.7 is 3 up to rounding");
  assert.equal(disagreement({ localT: 100, modelT: 300.0001 }).flagged, true);
  assert.equal(disagreement({ localT: 99.9, modelT: 300 }).flagged, true);
});

test("the order of the two values does not change the answer", () => {
  for (const [a, b] of [[196, 5799], [100, 300], [820, 1000], [1265, 358]]) {
    const one = disagreement({ localT: a, modelT: b }), two = disagreement({ localT: b, modelT: a });
    assert.equal(one.ratio, two.ratio); assert.equal(one.flagged, two.flagged);
    assert.ok(one.ratio >= 1);
  }
});

test("the text names both values plainly", () => {
  assert.equal(disagreement({ localT: 196, modelT: 5799 }).text,
    "DISAGREEMENT: The local value is T 196 ft²/day and the model value is T 5,799 ft²/day, 30 times apart. That is more than 3 times, so both are run.");
  assert.equal(disagreement({ localT: 100, modelT: 300 }).text,
    "The local value is T 100 ft²/day and the model value is T 300 ft²/day, 3 times apart. That is not more than 3 times, so they are not flagged as a disagreement.");
  assert.match(disagreement({ localT: 1265, modelT: 358 }).text, /T 1,265 ft²\/day and the model value is T 358 ft²\/day, 3\.53 times apart\. That is more than 3 times/);
  assert.match(disagreement({ localT: 10.6, modelT: 0.7 }).text, /T 10\.6 ft²\/day and the model value is T 0\.7 ft²\/day, 15 times apart/);
});

test("a flagged ratio that rounds to 3 reads as just over 3", () => {
  const { flagged, text } = disagreement({ localT: 1000, modelT: 3001 });
  assert.ok(flagged);
  assert.match(text, /just over 3 times apart\. That is more than 3 times/);
});

test("the engine can name the two value sources in the text", () => {
  const { text } = disagreement({ localT: 196, modelT: 5799, localLabel: "the DNR county workbook value", modelLabel: "the statewide map value" });
  assert.ok(text.startsWith("DISAGREEMENT: The DNR county workbook value is T 196 ft²/day and the statewide map value is T 5,799 ft²/day"), text);
});

test("a missing, zero or below-zero value is not available, never a ratio", () => {
  for (const [localT, modelT] of [[820, null], [null, 820], [undefined, 820], [0, 820], [-5, 820], [Number.NaN, 820], ["820", 820]]) {
    const answer = disagreement({ localT, modelT });
    assert.equal(answer.flagged, false); assert.equal(answer.ratio, null);
    assert.match(answer.text, /cannot be compared: the (local|model) value is not available\.$/, `${localT}, ${modelT}`);
  }
  assert.equal(disagreement({ localT: 820 }).text, "The local value and the model value cannot be compared: the model value is not available.");
  assert.equal(disagreement().text, "The local value and the model value cannot be compared: the local value and the model value are not available.");
});

// ---------------------------------------------------------------------------------------------------------------
// Rule I, site test needed
// ---------------------------------------------------------------------------------------------------------------

test("rule I: ratings 4 and 5 need a site test on their own; 1 to 3 do not", () => {
  assert.deepEqual(SITE_TEST_RATINGS, [4, 5]);
  for (const rating of [1, 2, 3]) assert.deepEqual(siteTestNeeded({ rating, affectedWells: [] }).reasons, [], String(rating));
  for (const rating of [4, 5]) assert.deepEqual(siteTestNeeded({ rating, affectedWells: [] }).reasons, ["rating 4 or 5"], String(rating));
});

test("each well the high case affects is a reason, by its label", () => {
  const wells = [{ id: "w1", label: "Well 1", affected: true }, { id: "w2", label: "Well 2", affected: false }, "Rolla well 7", { id: "obs-12" }, null];
  const answer = siteTestNeeded({ rating: 3, affectedWells: wells });
  assert.equal(answer.needed, true);
  assert.deepEqual(answer.reasons, ["the high case affects Well 1", "the high case affects Rolla well 7", "the high case affects obs-12"]);
  assert.match(answer.note, /the evidence rating is 3, and the high case affects Well 1, Rolla well 7 and obs-12\./);
  assert.deepEqual(siteTestNeeded({ rating: 5, affectedWells: ["Well 1"] }).reasons, ["rating 4 or 5", "the high case affects Well 1"]);
  assert.deepEqual(siteTestNeeded({ rating: 3, affectedWells: true }).reasons, ["the high case affects a well"]);
  assert.deepEqual(siteTestNeeded({ rating: 3, affectedWells: [{ label: "Well 2", affected: false }] }).reasons, []);
});

test("the note always says no size alone requires a site test", () => {
  const sentence = 'No withdrawal size alone requires a site test: the Missouri Geological Survey review left a "large" withdrawal undefined, so the pumping rate is not part of this check.';
  for (const input of [{ rating: 5 }, { rating: 3 }, { rating: 3, affectedWells: true }, {}, undefined]) {
    assert.ok(siteTestNeeded(input).note.endsWith(sentence), JSON.stringify(input));
  }
  assert.equal(siteTestNeeded({ rating: 4, affectedWells: [] }).note, `A site aquifer test (method G2) is needed before a finding: the evidence rating is 4, and the high case affects no well that was checked. ${sentence}`);
  assert.equal(siteTestNeeded({ rating: 2, affectedWells: [] }).note, `These rules do not call for a site aquifer test: the evidence rating is 2, and the high case affects no well that was checked. ${sentence}`);
});

test("the pumping rate is never an input: a very large withdrawal alone does not need a site test", () => {
  const plain = siteTestNeeded({ rating: 3, affectedWells: [] });
  const huge = siteTestNeeded({ rating: 3, affectedWells: [], rate_gpd: 50_000_000, gpm: 35_000, large: true });
  assert.deepEqual(huge, plain);
  assert.equal(huge.needed, false);
});

test("the rating may come as the workbook writes it; anything else is not available", () => {
  assert.deepEqual(siteTestNeeded({ rating: "5 Regional or analog value" }).reasons, ["rating 4 or 5"]);
  assert.deepEqual(siteTestNeeded({ rating: "4 Calibrated model only" }).reasons, ["rating 4 or 5"]);
  assert.deepEqual(siteTestNeeded({ rating: "2 Well tests (3 or more)" }).reasons, []);
  assert.deepEqual(siteTestNeeded({ rating: "4" }).reasons, ["rating 4 or 5"]);
  for (const rating of [null, undefined, 0, 6, 4.5, "4.5", "45", "", "five", true, Number.NaN]) {
    const answer = siteTestNeeded({ rating });
    assert.equal(answer.needed, false, String(rating));
    assert.match(answer.note, /the evidence rating is not available/, String(rating));
  }
  assert.equal(siteTestNeeded({ rating: null, affectedWells: ["Well 1"] }).needed, true);
});

// ---------------------------------------------------------------------------------------------------------------
// The values file's rules block, purity and wording
// ---------------------------------------------------------------------------------------------------------------

test("the values file's rules block (ARCHITECTURE section 5.3) matches the engine's numbers", () => {
  const block = {
    A3_floor: { drawdown_ft: 5, rate_gpm: 50, aquifers: ["Ozark", "Cambrian-Ordovician", "St. Francois", "Wilcox"] },
    B1_fit_start_min: 15, D_fallback_T: 984, G_ratio: 3, H_T_per_specific_capacity: 267,
    F_plausible: [0.00001, 0.3], F_karst: { low: 0.0002, high_max: 0.02 }, large_withdrawal: null
  };
  assert.deepEqual(rulesMismatch(block), []);
  assert.deepEqual(rulesMismatch({ ...block, G_ratio: 2 }), ["G_ratio is 2 in the values file; the engine uses 3."]);
  assert.deepEqual(rulesMismatch({ ...block, F_karst: { low: 0.0002 } }), ["F_karst.high_max is missing in the values file; the engine uses 0.02."]);
  assert.deepEqual(rulesMismatch({ ...block, large_withdrawal: 1000000 }), ["large_withdrawal is 1000000 in the values file; it must be null (left undefined)."]);
  assert.deepEqual(rulesMismatch(null), ["The values file has no rules block."]);
});

test("the rules are pure: inputs are not changed and the same input gives the same answer", () => {
  const deepFreeze = (o) => { if (o && typeof o === "object") { Object.values(o).forEach(deepFreeze); Object.freeze(o); } return o; };
  const f = deepFreeze({ method: "B2", setting: KARST_WORDS, S: { ...PHELPS_S } });
  const g = deepFreeze({ localT: 196, modelT: 5799 });
  const i = deepFreeze({ rating: 4, affectedWells: [{ label: "Well 1", affected: true }] });
  assert.deepEqual(karstStorageRuns(f), karstStorageRuns(f));
  assert.deepEqual(disagreement(g), disagreement(g));
  assert.deepEqual(siteTestNeeded(i), siteTestNeeded(i));
});

test("no em dash in the rules or anything they write", () => {
  assert.ok(!readFileSync(here("../rules.js"), "utf8").includes(EM_DASH), "rules.js");
  const texts = [
    ...[PHELPS_S, { high: 0.05 }, null].map((S) => karstStorageRuns({ method: "B2", S }).note),
    ...[[196, 5799], [100, 300], [1000, 3001], [null, 5]].map(([localT, modelT]) => disagreement({ localT, modelT }).text),
    ...[{ rating: 5, affectedWells: ["Well 1"] }, { rating: 1 }, {}].flatMap((input) => [siteTestNeeded(input).note, ...siteTestNeeded(input).reasons])
  ];
  for (const text of texts) assert.ok(!text.includes(EM_DASH), text);
});
