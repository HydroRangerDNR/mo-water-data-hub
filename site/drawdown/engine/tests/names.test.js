// Tests for the shared rules for the names of rivers and counties: node --test tests/names.test.js
// A creek takes no "the" ("Wears Creek gives"), a river does ("the Osage River"). The engine's sentences and the
// screens share engine/names.js riverName, so this is checked once here and once through a real engine sentence.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { riverName, RiverName, countyName } from "../names.js";
import { wordsFor } from "../years.js";

test("a river takes 'the', a creek, branch or slough does not", () => {
  assert.equal(riverName("Osage River"), "the Osage River");
  assert.equal(riverName("Jacks Fork"), "the Jacks Fork");
  assert.equal(riverName("Meramec"), "the Meramec");
  assert.equal(riverName("Wears Creek"), "Wears Creek");
  assert.equal(riverName("Mill Branch"), "Mill Branch");
  assert.equal(riverName("The Sny"), "the Sny");
  assert.equal(RiverName("Wears Creek"), "Wears Creek");
  assert.equal(RiverName("Missouri River"), "The Missouri River");
});

test("the City of St. Louis is in no county, and a county's name has the word", () => {
  assert.equal(countyName("St. Louis city"), "St. Louis city");
  assert.equal(countyName("St. Louis"), "St. Louis County");
  assert.equal(countyName("Vernon"), "Vernon County");
  // Written by hand, the word would also follow "St. Louis city".
  for (const file of ["../method.js", "../../js/run/run-of.js", "../../js/site/block-engraved.js", "../../js/site/site.js", "../../../js/survey-drawdown.js"]) assert.doesNotMatch(readFileSync(new URL(file, import.meta.url), "utf8"), /\} County\b/, file);
});

// The smallest one-year answer wordsFor reads, with the river holding the drop up.
const oneYear = (river) => ({
  plan: { years: 1, all_year: true, season: 365 }, at_mi: 1, holds: "river", river, made_up: 0.6,
  lows: [[{ p10: 1, p50: 2, p90: 3, back_ft: 0, day: 365 }]], heading: [{ word: "level", last_year_ft: 0, end_ft: 2 }],
  streams: null, neighbors: null, limit_ft: 5, tested: { text: "" }, second: null, sealed: null, at_bottom: false
});

test("the engine's sentence says 'Wears Creek gives', never 'The Wears Creek gives'", () => {
  const creek = wordsFor(oneYear("Wears Creek")).going;
  assert.match(creek, /Wears Creek gives/);
  assert.doesNotMatch(creek, /The Wears Creek/);
  assert.match(wordsFor(oneYear("Missouri River")).going, /The Missouri River gives/);
});
