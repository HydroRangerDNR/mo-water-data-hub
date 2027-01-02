// Tests of "Re-check with today's data" (site/packet/recheck.js): the
// comparison rules and the side-by-side table. Run from the top of the
// repository:  node --test tests/packet/
//
// The rules under test (recheck.js, ROUNDING_RULE):
//   results are compared at 3 significant figures; whole numbers exactly;
//   inputs exactly, ignoring differences under one part in a billion;
//   words, dates and versions exactly; a value missing on one side is a
//   change and shows "not available", never zero.

import { test } from "node:test";
import assert from "node:assert/strict";

import { packetHtml } from "../../site/packet/packet.js";
import {
  compareRuns, renderComparison, comparisonHtml, summarizeComparison, formatValue, formatResult, labelFor, flatten,
  roundSignificant, formatMade, escapeHtml, ROUNDING_RULE, NOT_AVAILABLE, GROUPS,
} from "../../site/packet/recheck.js";

/** A saved drawdown run (the Vernon County case) to change one thing at a time. */
function savedRun() {
  return {
    kind: "drawdown",
    title: "Vernon County",
    made: "2026-12-30T22:20:41Z",
    engine_version: "2026.12.30-scaffold",
    values_version: "2026-12-30.1",
    inputs: { lat: 38.0191, lon: -94.2937, rate_gpd: 1000000, days: 180, depth_ft: 1050, casing_ft: null, river: "auto", others: [] },
    results: {
      answer: "Water levels drop 1.8 feet 5 miles away after 180 days.",
      drop: { p10: 0.252254, p50: 1.804, p90: 5.12723 },
      rating: 2,
      site_test_needed: false,
      wells_in_same_aquifer: 1,
      wells: [{ id: "w9_6_1", dist_mi: 4.102, drop_ft: 2.25681 }],
    },
    data_dates: { "certified wells": "2026-12-29", "county values": "2026-12-30", "rock grid": "2026-11-02" },
    sources: [{ name: "MoDNR PUB3025" }],
  };
}

const copy = (run) => structuredClone(run);
const rowFor = (rows, group, key) => {
  const found = rows.find((r) => r.group === group && r.key === key);
  assert.ok(found, `no row for ${group} ${key}`);
  return found;
};

// ---- The walk -------------------------------------------------------------------------------

test("two identical runs: one row for every input, result, version and data date, none changed", () => {
  const saved = savedRun();
  const rows = compareRuns(saved, copy(saved));
  const expected = flatten(saved.inputs).length + flatten(saved.results).length + 2 + Object.keys(saved.data_dates).length;
  assert.equal(rows.length, expected);
  assert.ok(rows.every((r) => r.changed === false), JSON.stringify(rows.filter((r) => r.changed)));
  assert.ok(rows.every((r) => r.note === ""));
  assert.deepEqual([...new Set(rows.map((r) => r.group))], ["inputs", "results", "versions", "data_dates"]);
  for (const r of rows) for (const field of ["what", "saved", "fresh", "changed", "note"]) assert.ok(field in r, `${r.key} lacks ${field}`);
  assert.deepEqual(summarizeComparison(rows).changed, 0);
});

test("each row says what it is in words", () => {
  const rows = compareRuns(savedRun(), savedRun());
  assert.equal(rowFor(rows, "inputs", "rate_gpd").what, "Pumping rate (gallons a day)");
  assert.equal(rowFor(rows, "inputs", "depth_ft").what, "Well depth (feet)");
  assert.equal(rowFor(rows, "results", "drop.p50").what, "Drop, central (median)");
  assert.equal(rowFor(rows, "results", "wells.0.dist_mi").what, "Wells 1, distance (miles)");
  assert.equal(rowFor(rows, "results", "wells_in_same_aquifer").what, "Wells in same aquifer");
  assert.equal(rowFor(rows, "versions", "engine_version").what, "Engine version");
  assert.equal(rowFor(rows, "data_dates", "rock grid").what, "rock grid");
  // A run can carry its own words for an item.
  const labelled = { ...savedRun(), labels: { "results.rating": "Evidence rating (1 strongest, 5 weakest)" } };
  assert.equal(rowFor(compareRuns(labelled, labelled), "results", "rating").what, "Evidence rating (1 strongest, 5 weakest)");
  assert.equal(labelFor("inputs", ["withdrawals", 1, "lat"]), "Other withdrawal point 2, latitude");
  assert.equal(labelFor("results", ["withdrawal_1.miles_to_state_line"]), "Withdrawal 1, miles to state line");
  assert.equal(labelFor("results", ["flow.today_cfs"]), "Flow, today (cubic feet a second)");
  // A word that means one thing in one part of a run is not used for another.
  assert.equal(labelFor("inputs", ["river"]), "River setting");
  assert.equal(labelFor("results", ["river.name"]), "River, name");
  assert.equal(labelFor("results", ["withdrawal_1.inside_missouri"]), "Withdrawal 1, inside Missouri");
  assert.equal(labelFor("results", ["wells", "0_to_1_mi"]), "Wells, 0 to 1 (miles)");
});

// ---- The rounding rule ------------------------------------------------------------------------

test("results: floating-point noise is not a change", () => {
  const saved = savedRun(), fresh = copy(saved);
  fresh.results.drop.p50 = 1.804 * (1 + 1e-14);
  fresh.results.drop.p10 = 0.1 + 0.2;
  saved.results.drop.p10 = 0.3;
  const rows = compareRuns(saved, fresh);
  for (const key of ["drop.p50", "drop.p10"]) {
    const r = rowFor(rows, "results", key);
    assert.equal(r.changed, false, key);
    assert.equal(r.saved, r.fresh, "both shown the same");
    assert.equal(r.note, "Differs only past 3 significant figures.");
  }
});

test("results: compared at 3 significant figures, the precision shown", () => {
  const cases = [
    // saved, fresh, changed?
    [1.804, 1.8049, false],   // 1.80 and 1.80
    [1.804, 1.84, true],      // 1.80 and 1.84
    [1.804, 1.806, true],     // 1.80 and 1.81
    [0.252254, 0.25231, false],
    [0.252254, 0.2531, true],
    [5198.33, 5201.7, false], // 5,200 and 5,200
    [5198.33, 5251.2, true],  // 5,200 and 5,250
    [0.000277, 0.0002774, false],
    [0.000277, 0.000281, true],
  ];
  for (const [a, b, changed] of cases) {
    const saved = savedRun(), fresh = copy(saved);
    saved.results.drop.p90 = a;
    fresh.results.drop.p90 = b;
    const r = rowFor(compareRuns(saved, fresh), "results", "drop.p90");
    assert.equal(r.changed, changed, `${a} and ${b}`);
    assert.equal(r.saved === r.fresh, !changed, `${a} and ${b} are shown as ${r.saved} and ${r.fresh}`);
  }
  assert.equal(roundSignificant(1.8049), 1.8);
  assert.equal(roundSignificant(5198.33), 5200);
  assert.equal(roundSignificant(0), 0);
});

test("whole numbers (counts, ratings, gallons) are compared exactly", () => {
  const saved = savedRun(), fresh = copy(saved);
  fresh.results.wells_in_same_aquifer = 2;
  fresh.results.rating = 3;
  const rows = compareRuns(saved, fresh);
  assert.equal(rowFor(rows, "results", "wells_in_same_aquifer").changed, true);
  assert.equal(rowFor(rows, "results", "rating").changed, true);
  const big = savedRun(), bigger = copy(big);
  big.results.gallons = 1000000;
  bigger.results.gallons = 1000001;
  const r = rowFor(compareRuns(big, bigger), "results", "gallons");
  assert.equal(r.changed, true);
  assert.equal(r.saved, "1,000,000");
  assert.equal(r.fresh, "1,000,001");
});

test("inputs: any real difference is a change, computer rounding is not", () => {
  const saved = savedRun(), fresh = copy(saved);
  fresh.inputs.lat = 38.0192;
  let r = rowFor(compareRuns(saved, fresh), "inputs", "lat");
  assert.equal(r.changed, true);
  assert.equal(r.saved, "38.0191");
  assert.equal(r.fresh, "38.0192");
  assert.equal(r.note, "The inputs differ, so this is not the same run.");
  fresh.inputs.lat = 38.0191 * (1 + 1e-12);
  r = rowFor(compareRuns(saved, fresh), "inputs", "lat");
  assert.equal(r.changed, false);
  assert.equal(r.note, "Differs only by computer rounding.");
  // A whole-number input differs at all: a change, even at 3 significant figures it would round the same.
  fresh.inputs.lat = 38.0191;
  fresh.inputs.rate_gpd = 1000400;
  assert.equal(rowFor(compareRuns(saved, fresh), "inputs", "rate_gpd").changed, true);
  fresh.inputs.rate_gpd = 1000000;
  fresh.inputs.days = 180.4;
  assert.equal(rowFor(compareRuns(saved, fresh), "inputs", "days").changed, true);
});

test("words, true or false, and lists are compared exactly", () => {
  const saved = savedRun(), fresh = copy(saved);
  fresh.results.answer = "Water levels drop 1.9 feet 5 miles away after 180 days.";
  fresh.results.site_test_needed = true;
  fresh.inputs.others = [{ lat: 38.02, lon: -94.3, rate_gpd: 50000 }];
  saved.inputs.months = [5, 6, 7];
  fresh.inputs.months = [5, 6, 7, 8];
  fresh.inputs.river = "auto";
  const rows = compareRuns(saved, fresh);
  assert.equal(rowFor(rows, "results", "answer").changed, true);
  const flag = rowFor(rows, "results", "site_test_needed");
  assert.deepEqual([flag.saved, flag.fresh, flag.changed], ["no", "yes", true]);
  const months = rowFor(rows, "inputs", "months");
  assert.deepEqual([months.saved, months.fresh, months.changed], ["5, 6, 7", "5, 6, 7, 8", true]);
  assert.equal(rowFor(rows, "inputs", "river").changed, false);
  // A list of objects is opened item by item; items only in today's run are new rows.
  const other = rowFor(rows, "inputs", "others.0.rate_gpd");
  assert.deepEqual([other.what, other.saved, other.fresh, other.changed, other.note],
    ["Other pumping well 1, pumping rate (gallons a day)", NOT_AVAILABLE, "50,000", true, "Not in the saved run."]);
  // The empty list on the saved side is a row of its own, shown as "none".
  const empty = rowFor(rows, "inputs", "others");
  assert.deepEqual([empty.saved, empty.fresh, empty.changed], ["none", NOT_AVAILABLE, true]);
});

test("a value missing from one run is a change and shows not available, never zero", () => {
  const saved = savedRun(), fresh = copy(saved);
  delete fresh.results.rating;
  fresh.results.water_above_pump_ft = 212.4;
  saved.results.flow_cfs = null;
  fresh.results.flow_cfs = null;
  const rows = compareRuns(saved, fresh);
  const gone = rowFor(rows, "results", "rating");
  assert.deepEqual([gone.saved, gone.fresh, gone.changed, gone.note], ["2", NOT_AVAILABLE, true, "Not in today's run."]);
  const added = rowFor(rows, "results", "water_above_pump_ft");
  assert.deepEqual([added.what, added.saved, added.fresh, added.changed, added.note],
    ["Water above the pump (feet)", NOT_AVAILABLE, "212", true, "Not in the saved run."]);
  const neither = rowFor(rows, "results", "flow_cfs");
  assert.deepEqual([neither.saved, neither.fresh, neither.changed], [NOT_AVAILABLE, NOT_AVAILABLE, false]);
  assert.equal(rowFor(rows, "inputs", "casing_ft").saved, NOT_AVAILABLE);
  // A missing value next to a real 0 is still a change.
  const z = savedRun(), y = copy(z);
  z.results.over_limit = 0;
  y.results.over_limit = null;
  const zero = rowFor(compareRuns(z, y), "results", "over_limit");
  assert.deepEqual([zero.saved, zero.fresh, zero.changed], ["0", NOT_AVAILABLE, true]);
});

test("versions and data dates: compared exactly, with a note saying what a change means", () => {
  const saved = savedRun(), fresh = copy(saved);
  fresh.engine_version = "2027.01.05";
  fresh.values_version = "2026-12-30.1";
  fresh.data_dates["certified wells"] = "2027-01-04";
  fresh.data_dates["rock grid"] = "2026-10-01";
  delete fresh.data_dates["county values"];
  fresh.data_dates["drought levels"] = "2027-01-04";
  const rows = compareRuns(saved, fresh);
  const engine = rowFor(rows, "versions", "engine_version");
  assert.deepEqual([engine.saved, engine.fresh, engine.changed], ["2026.12.30-scaffold", "2027.01.05", true]);
  assert.match(engine.note, /engine changed/);
  assert.equal(rowFor(rows, "versions", "values_version").changed, false);
  assert.equal(rowFor(rows, "data_dates", "certified wells").note, "Newer data in today's run.");
  assert.equal(rowFor(rows, "data_dates", "rock grid").note, "Today's run used older data than the saved run.");
  assert.equal(rowFor(rows, "data_dates", "county values").note, "Not in today's run.");
  assert.equal(rowFor(rows, "data_dates", "drought levels").note, "Not in the saved run.");
  // A run with no values version (a survey without the drawdown section) shows not available on both sides.
  const survey = { kind: "survey", inputs: { lat: 38 }, results: {}, engine_version: "2.0.0", values_version: null };
  const none = rowFor(compareRuns(survey, { ...survey }), "versions", "values_version");
  assert.deepEqual([none.saved, none.fresh, none.changed], [NOT_AVAILABLE, NOT_AVAILABLE, false]);
});

test("runs of different kinds are flagged, and compareRuns needs two runs", () => {
  const rows = compareRuns(savedRun(), { ...savedRun(), kind: "survey" });
  const kind = rowFor(rows, "versions", "kind");
  assert.equal(kind.changed, true);
  assert.match(kind.note, /different kinds of run/);
  assert.throws(() => compareRuns(savedRun(), null), TypeError);
});

// ---- Showing values ---------------------------------------------------------------------------

test("values are shown plainly", () => {
  assert.equal(formatValue(null), NOT_AVAILABLE);
  assert.equal(formatValue(undefined), NOT_AVAILABLE);
  assert.equal(formatValue(""), NOT_AVAILABLE);
  assert.equal(formatValue(Number.NaN), NOT_AVAILABLE);
  assert.equal(formatValue(0), "0");
  assert.equal(formatValue(true), "yes");
  assert.equal(formatValue(false), "no");
  assert.equal(formatValue(1000000), "1,000,000");
  assert.equal(formatValue(2014, { key: "wells.0.year" }), "2014");
  assert.equal(formatValue(-94.2937), "-94.2937");
  assert.equal(formatValue(1.804, { mode: "rounded" }), "1.8");
  assert.equal(formatValue(0.000277, { mode: "rounded" }), "0.000277");
  assert.equal(formatValue(13486.4, { mode: "rounded" }), "13,500");
  assert.equal(formatValue([5, 6, 7]), "5, 6, 7");
  assert.equal(formatValue([]), "none");
  assert.equal(formatValue("Lake \u2014 North"), "Lake, North");
  assert.equal(formatMade("2026-12-30T22:20:41Z"), "December 30, 2026, 22:20 UTC");
  assert.equal(formatMade(null), NOT_AVAILABLE);
  assert.equal(escapeHtml(`<a href="x">'&'</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
});

// ---- The side-by-side table -------------------------------------------------------------------

test("the table draws every row, says Changed or Same in words, and states the rounding rule", () => {
  const saved = savedRun(), fresh = copy(saved);
  fresh.made = "2027-01-05T15:02:00Z";
  fresh.engine_version = "2027.01.05";
  fresh.results.drop.p50 = 2.31;
  fresh.data_dates["certified wells"] = "2027-01-04";
  const rows = compareRuns(saved, fresh);
  const container = { innerHTML: "" };
  assert.equal(renderComparison(container, rows, { saved, fresh }), container);
  const html = container.innerHTML;
  // Every row, once.
  assert.equal((html.match(/<tr class="rc__row/g) || []).length, rows.length);
  for (const r of rows) assert.ok(html.includes(`<th scope="row">${escapeHtml(r.what)}</th>`), `missing row: ${r.what}`);
  // A change is said in words, never by color alone.
  const changed = rows.filter((r) => r.changed).length;
  assert.equal(changed, 3);
  assert.equal((html.match(/<td class="rc__flag"><strong class="rc__changed">.*?Changed<\/strong><\/td>/g) || []).length, changed);
  assert.equal((html.match(/<td class="rc__flag">Same<\/td>/g) || []).length, rows.length - changed);
  assert.ok(html.includes(`${changed} of ${rows.length} items changed.`));
  assert.ok(html.includes(escapeHtml(ROUNDING_RULE)));
  // Old and new side by side, each with when it was made and its versions.
  assert.ok(html.includes("Saved run<span class=\"rc__run\">Made December 30, 2026, 22:20 UTC</span><span class=\"rc__run\">Engine 2026.12.30-scaffold; values 2026-12-30.1</span>"));
  assert.ok(html.includes("Today&#39;s run<span class=\"rc__run\">Made January 5, 2027, 15:02 UTC</span><span class=\"rc__run\">Engine 2027.01.05; values 2026-12-30.1</span>"));
  // The groups in order, each with its own count.
  let at = -1;
  for (const { title } of GROUPS) {
    const next = html.indexOf(`colspan="5">${escapeHtml(title)}<span class="rc__count">`);
    assert.ok(next > at, `group ${title} in order`);
    at = next;
  }
  assert.ok(html.includes('Results<span class="rc__count">1 of 10 changed</span>'));
  // A table a screen reader can follow.
  assert.ok(html.includes('<th scope="col">Item</th>'));
  assert.ok(html.includes("<caption"));
  assert.doesNotMatch(html, /\u2014/);
});

test("the table escapes whatever a receipt carries, and draws rows of groups it does not know", () => {
  const rows = [
    { group: "results", key: "x", what: "<img src=x onerror=alert(1)>", saved: "<script>1</script>", fresh: "a \u2014 b", changed: true, note: "\"n\"" },
    { group: "something new", key: "y", what: "Extra item", saved: "1", fresh: "1", changed: false, note: "" },
  ];
  const html = comparisonHtml(rows, { heading: "What changed", level: 3 });
  assert.doesNotMatch(html, /<img|<script>|\u2014/);
  assert.ok(html.includes("&lt;script&gt;1&lt;/script&gt;"));
  assert.ok(html.includes("a, b"));
  assert.ok(html.includes("Other items"));
  assert.ok(html.includes('<th scope="row">Extra item</th>'));
  assert.ok(html.includes('<h3 class="rc__title"'));
  assert.equal((html.match(/<tr class="rc__row/g) || []).length, rows.length);
});

test("a changed number is marked by which way it moved, and the note says so in words; anything else gets a plain dot", () => {
  const saved = savedRun(), fresh = copy(saved);
  fresh.results.drop.p50 = 2.31;      // up
  fresh.results.rating = 1;           // down (a stronger rating is a smaller number)
  fresh.results.site_test_needed = true;
  fresh.results.answer = "Water levels drop 2.3 feet 5 miles away after 180 days.";
  const rows = compareRuns(saved, fresh);
  const up = rowFor(rows, "results", "drop.p50"), down = rowFor(rows, "results", "rating");
  assert.deepEqual([up.direction, up.note], ["up", "Higher in today's run."]);
  assert.deepEqual([down.direction, down.note], ["down", "Lower in today's run."]);
  assert.equal(rowFor(rows, "results", "site_test_needed").direction, null);
  assert.equal(rowFor(rows, "results", "answer").direction, null);
  // An unchanged number has no direction, and an input keeps its own note.
  assert.equal(rowFor(rows, "results", "drop.p10").direction, null);
  const moved = copy(saved);
  moved.inputs.days = 200;
  const days = rowFor(compareRuns(saved, moved), "inputs", "days");
  assert.deepEqual([days.direction, days.note], ["up", "The inputs differ, so this is not the same run."]);
  const html = comparisonHtml(rows);
  const flag = (r) => html.slice(html.indexOf(`<th scope="row">${escapeHtml(r.what)}</th>`)).match(/<td class="rc__flag">(.*?)<\/td>/)[1];
  assert.equal(flag(up), '<strong class="rc__changed"><span aria-hidden="true">&#9650; </span>Changed</strong>');
  assert.equal(flag(down), '<strong class="rc__changed"><span aria-hidden="true">&#9660; </span>Changed</strong>');
  assert.equal(flag(rowFor(rows, "results", "site_test_needed")), '<strong class="rc__changed"><span aria-hidden="true">&#9679; </span>Changed</strong>');
  assert.equal(flag(rowFor(rows, "results", "drop.p10")), "Same");
});

test("names from a receipt never read an object's built-in parts", () => {
  for (const name of ["x_constructor", "y_toString", "z_valueOf", "w___proto__", "hasOwnProperty", "constructor"]) {
    const words = labelFor("results", [name]);
    assert.doesNotMatch(words, /native code|function|\[object/, `${name} reads "${words}"`);
  }
  assert.equal(labelFor("results", ["x_constructor"]), "X constructor");
  assert.equal(labelFor("inputs", ["constructor"]), "Constructor");
  // Labels the run carries are read only from its own names too.
  assert.equal(labelFor("results", ["toString"], {}), "ToString");
  // The known words and units still apply.
  assert.equal(labelFor("results", ["miles_to_state_line"]), "Miles to state line");
  assert.equal(labelFor("results", ["depth_ft"]), "Well depth (feet)");
  assert.equal(labelFor("results", ["reach_mi"]), "Reach (miles)");
  assert.equal(labelFor("inputs", ["river"]), "River setting");
});

// ---- A Site survey's drawdown part --------------------------------------------------------------

/** A survey run with its drawdown part, in the words of version 1.1. */
function surveyRun() {
  return {
    kind: "survey", title: "Missouri River, Jackson County", made: "2026-12-30T22:15:00Z", engine_version: "2.0.0", values_version: null,
    inputs: { lat: 39.13274, lon: -94.43694, gpd: 1000000, drawdown: { enabled: true, depth_ft: null, days: 180, days_basis: "default" } },
    results: { section_7_4: { worst_ft: 0.00337, central_ft: 0.000519, central_low_ft: 0, central_high_ft: 0.15 } },
    labels: { "results.section_7_4": "Section 7.4, drawdown", "inputs.drawdown.enabled": "Section 7.4, drawdown, included",
      "inputs.drawdown.depth_ft": "Section 7.4: well depth entered (feet)", "results.section_7_4.worst_ft": "Section 7.4: worst case (low T), drop at the reading distance (feet)" },
    data_dates: {}, sources: [{ name: "The DNR county workbook", note: "Section 7.4" }],
  };
}
const LINKS = { r: "x", sum: "1", receipt: "https://example.org/#r=x", recheck: "https://example.org/#r=x&recheck=1" };

test("a survey's drops too small to measure say so, as a drawdown run's do", () => {
  for (const key of ["worst_ft", "section_7_4.worst_ft", "section_7_4.central_low_ft", "section_7_4.also_second_ft"]) assert.equal(formatResult(0.00337, { mode: "rounded", key }), "less than 0.01", key);
  assert.equal(formatResult(0.15, { mode: "rounded", key: "section_7_4.central_high_ft" }), "0.15");
  assert.equal(formatResult(0.00337, { mode: "rounded", key: "amount_cfs" }), "0.00337");   // not a drop
  const html = packetHtml(surveyRun(), LINKS, { draft: "DRAFT." });
  assert.equal(html.split("<td>less than 0.01</td>").length - 1, 3);
  assert.doesNotMatch(html, /0\.00337|0\.000519/);
});

test("the packet of a receipt from version 1.1 uses today's words for the drawdown part", () => {
  const html = packetHtml(surveyRun(), LINKS, { draft: "DRAFT." });
  assert.doesNotMatch(html, /7\.4/);
  for (const words of ["Drawdown included", "Drawdown: well depth entered (feet)", "The DNR county workbook. Drawdown"]) assert.ok(html.includes(words), words);
});

test("a note, such as which service did not answer, is read before the count of changes", () => {
  const rows = compareRuns(savedRun(), savedRun());
  const html = comparisonHtml(rows, { note: "The <b>river</b> service did not answer." });
  assert.ok(html.indexOf("The &lt;b&gt;river&lt;/b&gt; service") > 0 && html.indexOf("The &lt;b&gt;river") < html.indexOf("items changed"));
  assert.doesNotMatch(comparisonHtml(rows), /rc__said/);   // none given, none drawn
});
