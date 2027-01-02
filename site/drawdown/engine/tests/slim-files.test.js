// The small files cut from large ones (tools/make_slim_files.mjs) must say exactly what the large ones say.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { slimProblems } from "../../tools/make_slim_files.mjs";
import { VALUES_PATH, countyFile, countyValuesFor } from "../values.js";

const app = new URL("../../", import.meta.url), json = (path) => JSON.parse(readFileSync(new URL(path, app), "utf8"));

test("every small file matches the file it is cut from", () => {
  assert.deepEqual(slimProblems(), [], "run: node site/drawdown/tools/make_slim_files.mjs");
});

test("a county's small file gives the engine the same rows, version and rules as the whole file", () => {
  const whole = json(VALUES_PATH), counties = [...new Set(whole.rows.map((r) => r.county))];
  assert.equal(counties.length, 115);
  for (const county of counties) assert.deepEqual(countyValuesFor(json(countyFile(county)), county), countyValuesFor(whole, county), county);
  assert.deepEqual(countyValuesFor(json(countyFile(null)), null), countyValuesFor(whole, null), "outside Missouri");
});
