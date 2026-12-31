// Tests for the pumping amount beside the streams: units, watersheds, the choice of gages, and the words.
// Run:  node --test engine/tests/streams-near.test.js
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gpdToCfs, insideRings, basinsAround, watershedAt, chooseGages, mainGage, inWords, flowText, answerSentence, daysOld, streamName } from "../streams-near.js";

const read = (name) => JSON.parse(readFileSync(new URL("../../data/streams/" + name, import.meta.url)));
const index = read("index.json");
const shedAt = (point) => watershedAt(basinsAround(index, point).map((code) => read(`basin_${code}.json`)), point);

test("1,000,000 gallons a day is 1.547 cubic feet a second", () => {
  assert.equal(gpdToCfs(1e6).toFixed(3), "1.547");
  assert.equal(gpdToCfs(2e6).toFixed(1), "3.1");
  assert.ok(Math.abs(gpdToCfs(1440 * 448.831) - 1) < 1e-5);                        // 448.831 gallons a minute is 1 cubic foot a second
});

test("a point inside a hole is outside the shape", () => {
  const box = (a, b) => [[a, a], [b, a], [b, b], [a, b], [a, a]];
  assert.equal(insideRings([box(0, 10)], 5, 5), true); assert.equal(insideRings([box(0, 10), box(4, 6)], 5, 5), false); assert.equal(insideRings([box(0, 10)], 11, 5), false);
});

test("a well near Springfield is on the James River's side, and its gages run downstream", () => {
  const point = { lat: 37.13, lon: -93.2 }, shed = shedAt(point), gages = chooseGages(shed, index, point), down = gages.filter((g) => g.where === "down");
  assert.equal(shed.basin, "11010002");
  assert.ok(down.every((g) => g.river === "James River"), down.map((g) => g.river).join());
  for (let i = 1; i < down.length; i++) assert.ok(down[i].drains_sqmi > down[i - 1].drains_sqmi);
});

test("a well in the Missouri River valley is compared with the Missouri River", () => {
  const point = { lat: 38.6, lon: -91.55 }, gages = chooseGages(shedAt(point), index, point);
  assert.ok(gages.some((g) => g.river === "Missouri River" && g.where !== "near"), gages.map((g) => g.river).join());
});

test("every place in Missouri tried has a watershed, and every gage shown has a flow to compare with", () => {
  const outline = JSON.parse(readFileSync(new URL("../../data/state_line.json", import.meta.url)));
  assert.ok(outline);
  let tried = 0, missing = 0, none = 0;
  for (let lat = 36.6; lat < 40.5; lat += 0.35) for (let lon = -94.4; lon < -91.6; lon += 0.35) {
    const shed = shedAt({ lat, lon }); tried++;
    if (!shed) { missing++; continue; }
    const gages = chooseGages(shed, index, { lat, lon }); if (!gages.length) none++;
    for (const g of gages) assert.ok(g.low !== null || g.august !== null);
  }
  assert.ok(missing <= tried * 0.02, `${missing} of ${tried} without a watershed`); assert.ok(none <= tried * 0.05, `${none} of ${tried} without a gage`);
});

test("every low flow is at least zero, no larger than a usual August day would allow, and backed by ten years", () => {
  for (const [id, g] of Object.entries(index.gages)) {
    if (g.low) { assert.ok(g.low.cfs >= 0 && g.low.years >= 10, id); if (g.august) assert.ok(g.low.cfs <= g.august.middle, `${id} ${g.low.cfs} ${g.august.middle}`); }
    if (g.august) assert.ok(g.august.dry <= g.august.middle, id);
  }
});

test("amounts in plain words", () => {
  assert.equal(inWords(3.1, 19), "about a sixth of"); assert.equal(inWords(1, 2), "about half of"); assert.equal(inWords(1, 1.05), "about the same as");
  assert.equal(inWords(2, 1), "about twice"); assert.equal(inWords(30, 2), "about 15 times"); assert.equal(inWords(1, 14), "about 7 percent of"); assert.equal(inWords(1, 5000), "less than a thousandth of");
  assert.equal(flowText(0), "0"); assert.equal(flowText(3.094), "3.1"); assert.equal(flowText(51.1), "51"); assert.equal(flowText(21044), "21,000"); assert.equal(flowText(0.004), "less than 0.01");
});

test("the answer sentence, with water, without water, and without a gage", () => {
  const james = { river: "James River", spot: "near Boaz", low: { cfs: 19 }, august: { middle: 110 } };
  assert.equal(answerSentence(2e6, james), "2,000,000 gallons a day is 3.1 cubic feet a second, about a sixth of what the James River near Boaz carries in its driest week in ten years.");
  assert.match(answerSentence(2e6, { ...james, low: { cfs: 0 } }), /the James River near Boaz stops flowing\. The amount is about 3 percent of what it carries on a usual August day\.$/);
  assert.match(answerSentence(2e6, null), /No gaged stream was found/);
  assert.equal(streamName({ river: "Big Creek", spot: "near Blairstown" }), "Big Creek near Blairstown");
  assert.equal(mainGage([{ id: 1, low: null }, { id: 2, low: { cfs: 1 } }]).id, 2); assert.equal(mainGage([]), null);
});

test("the age of a flow counts whole days", () => { assert.equal(daysOld("2026-12-27", "2026-12-29"), 2); assert.equal(daysOld("2026-12-29", "2026-12-29"), 0); });
