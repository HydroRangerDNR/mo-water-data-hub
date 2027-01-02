// Tests of the survey's drawdown words (site/js/survey-drawdown.js): page one's fifth row, section 5, Appendix B5 and the
// card for subsection 4(3). Each sentence is read back into numbers and compared with the engine's own, worked out again
// here, at the places people will try and at towns across the state. Run from the top of the repository:
//   node --test tests/packet/
// Owner: survey-packet.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

import { surveyWords } from "./survey-words.mjs";

const TOOL = new URL("../../site/drawdown/", import.meta.url);
const fileOf = (path) => JSON.parse(readFileSync(new URL(path, TOOL), "utf8"));
const { loadSite, assess } = await import(new URL("engine/index.js", TOOL).href);

/** The wells section 3 counts within 5 miles of a place: every row of the hub's own well file (Missouri's records) in the circle. */
function section3(lat, lon) {
  const rad = Math.PI / 180, miles = (a, b) => 2 * 3958.7613 * Math.asin(Math.sqrt(Math.sin((a - lat) * rad / 2) ** 2 + Math.cos(a * rad) * Math.cos(lat * rad) * Math.sin((b - lon) * rad / 2) ** 2));
  let count = 0;
  for (let r = Math.floor((lat - 0.1) * 4); r <= Math.floor((lat + 0.1) * 4); r += 1) for (let c = Math.floor((lon - 0.12) * 4); c <= Math.floor((lon + 0.12) * 4); c += 1) {
    const file = new URL(`../../site/data/water_wells/${r}_${c}.json`, import.meta.url);
    if (existsSync(file)) count += JSON.parse(readFileSync(file, "utf8")).rows.filter((row) => miles(row[0], row[1]) <= 5).length;
  }
  return count;
}

const PLACES = {
  "Jefferson City": [38.58711, -92.17864], "the Callaway County creek": [38.625, -92.165], Rolla: [37.97539, -91.7611], "Vernon County": [38.0191, -94.2937],
  Troy: [38.97, -90.9675], Columbia: [38.95, -92.33], Doniphan: [36.622, -90.824], "Ste. Genevieve": [37.9731, -90.0528], "Daviess County": [39.96, -93.98], "Stoddard County": [36.9, -89.95], Elmo: [40.5187, -95.117],
};
// Every 30th town of the tool's own list, so the words meet wells, rocks and rivers nobody picked.
const TOWNS = fileOf("data/places.json").rows.filter((r) => r[1] === "town").filter((_, i) => i % 30 === 7).map(([name, , lat, lon]) => [name, [lat, lon]]);

const seen = new Map();
/** The survey's words at a place and the engine's answer there (kept, as several tests read the same place). */
function at(name, [lat, lon]) {
  if (!seen.has(name)) {
    seen.set(name, (async () => {
      const said = await surveyWords(lat, lon), { inputs } = said.run;
      const engine = assess({ lat, lon, rate_gpd: inputs.rate_gpd, days: inputs.days, depth_ft: inputs.depth_ft, radius_mi: 5 }, await loadSite({ lat, lon }, { radius_mi: 5, get: async (path) => fileOf(path) }));
      return { ...said, engine };
    })());
  }
  return seen.get(name);
}
const number = (text) => Number(text.replace(/,/g, ""));

/** What the sentences say of the wells' pumps: { checked, before, nearby, reached, clear } (null: nothing said). */
function pumpsSaid(text, compared) {
  const none = /(?:Even at the high end|highest run \([^)]+\)), the drop does not reach (?:the estimated pumps? of the ([\d,]+) checked|its estimated pump)\./.exec(text);
  if (none) return { checked: none[1] ? number(none[1]) : 1, before: 0, nearby: 0, reached: 0, clear: none[1] ? number(none[1]) : 1 };
  const before = /At drought water levels, (.+?) (?:is|are) already/.exec(text);
  const nearby = /nearby public pumping alone would reach the estimated pumps? of (.+?);/.exec(text);
  const reached = /(?:adds to it and|(?:At the high end|highest run \([^)]+\)), the drop) reaches (.+?)[.;]/.exec(text);
  if (!before && !nearby && !reached) return null;
  let left = compared;
  const count = (words) => {
    const n = /^(the one checked|the other one)$/.test(words) ? left : number(/[\d,]+/.exec(words)[0]);
    if (/^(all|the other)/.test(words)) assert.equal(n, left, `"${words}" is not all that are left`);
    left -= n;
    return n;
  };
  const said = { checked: compared, before: before ? count(before[1]) : 0, nearby: nearby ? count(nearby[1]) : 0, reached: 0, clear: 0 };
  said.reached = reached ? count(reached[1].replace(/^the estimated pumps? of /, "")) : 0;
  const clear = /; ((?:the other )?(?:one|[\d,]+)) (?:is|are) not reached\./.exec(text) || /(?:At the high end|highest run \([^)]+\)), the drop does not reach the estimated pumps? of (the other .+?)\./.exec(text);
  // "3 of the 225 checked", with nothing listed apart, leaves the rest unsaid: they are clear.
  said.clear = clear ? count(clear[1]) : before || nearby ? 0 : count(String(left));
  assert.equal(left, 0, "the parts make the number checked");
  return said;
}

test("page one, section 5, Appendix B5 and the 4(3) card give one split of the wells, and it adds up", async () => {
  let apart = 0, cutOff = 0;
  for (const [name, place] of [...Object.entries(PLACES), ...TOWNS]) {
    const { run, facts, line, b5, engine } = await at(name, place);
    if (run.state !== "ready" || !engine.counts.total) continue;
    const { counts: c, neighbors } = engine, d = engine.mgs_method.drought, five = line("which"), where = `${name}: ${facts}\n${five}`;
    assert.ok(facts.includes(run.neighbors), `${name}: the 4(3) card's sentences are page one's`);

    // Every well: those with a drop and those without make the total.
    const none = c.total - c.reached, cut = c.same_aquifer - c.reached, homes = neighbors.filter((n) => n.kind === "domestic"), left = homes.filter((n) => !n.drop);
    const all = /No drop is worked out for (it|any of them|([\d,]+) of the ([\d,]+))[,.]/.exec(facts);
    if (none) assert.ok(all && (all[2] ? number(all[2]) === none && number(all[3]) === c.total : none === c.total), where);
    else assert.ok(!all, where);
    if (cut > 0) {
      cutOff += 1;
      const words = cut === c.same_aquifer ? (cut === 1 ? "it" : "all of them") : cut.toLocaleString("en-US");
      assert.ok(facts.includes(`cuts off ${words}`) && five.includes(`cuts off ${words}`), where);
      assert.ok(five.includes(`no drop is worked out for ${none === c.total ? "any" : none.toLocaleString("en-US")} of the ${c.total.toLocaleString("en-US")}.`), where);
    }
    const home = /(all home wells|both home wells|a home well)|(?:among them|including) (?:(the one home well)|all ([\d,]+) home wells|([\d,]+) of the ([\d,]+) home wells)/.exec(facts);
    if (!left.length) assert.ok(!home, where);
    else if (home[1]) assert.equal(left.length, none, where);
    else if (home[4]) assert.deepEqual([number(home[4]), number(home[5])], [left.length, homes.length], where);
    else assert.equal(left.length, homes.length, where);

    // The wells checked against their pumps: four parts that make the number checked, the engine's own, in all three places.
    const wanted = { checked: d.compared, before: d.short_before_pumping, nearby: d.short_from_existing_pumping, reached: d.reaches_pump };
    wanted.clear = wanted.checked - wanted.before - wanted.nearby - wanted.reached;
    if (!d.compared) { assert.equal(pumpsSaid(five, 0), null, where); continue; }
    assert.deepEqual(pumpsSaid(five, d.compared), wanted, where);
    const first = pumpsSaid(facts, d.compared);
    if (first) assert.deepEqual(first, wanted, where);
    else assert.ok(run.range_ft.high < 0.01 && wanted.clear === wanted.checked, where);
    assert.ok(b5.textContent.includes(d.note), `${name}: Appendix B5 has the engine's own split`);
    // Page one is what people are handed: where nearby pumping alone reaches pumps, the sentence itself says these are not today's levels.
    const nearbySaid = /(?:At the high end|highest run \([^)]+\)), not today's levels, nearby public pumping alone would reach /;
    if (wanted.nearby) { apart += 1; assert.ok(nearbySaid.test(facts) && nearbySaid.test(five) && !/not today's water level/.test(five), where); }
    else if (wanted.reached) assert.ok(/The (?:high end is a worst-case run|run checked is a worst case), not today's water level\./.test(five), where);
    assert.ok(!/undefined|NaN|null|\bother 0\b|\u2014/.test(facts + five), where);
  }
  assert.ok(apart >= 6 && cutOff >= 3, `places with wells listed apart: ${apart}; with wells cut off: ${cutOff}`);
});

test("where one well can't make the amount, the pump sentences name the run that was checked when it is not the range's high end", async () => {
  const feet = (v) => (v < 1 ? v.toFixed(2) : v < 10 ? v.toFixed(1) : Math.round(v).toLocaleString("en-US"));
  let above = 0, below = 0;
  // Near Fredericktown the county's runs stop at 36 feet and the range printed beside them at 200; at the last one it is the other way.
  for (const [name, place] of [["Fredericktown", [37.6847, -90.2492]], ["west of Ironton", [37.419, -90.332]], ["Lake Ozark", [38.2191, -92.5452]], ["Daviess County", PLACES["Daviess County"]]]) {
    const { run, facts, line, engine } = await at(name, place), m = engine.mgs_method, where = `${name}: ${facts}`;
    assert.ok(run.hypothetical && m.values_used.source === "county_workbook" && m.drought.compared, where);
    const checked = feet(Math.max(m.highest.drop_ft_at_check, m.karst?.low_S.drop_ft_at_check ?? 0)), shown = feet(engine.headline.p90), named = `In the DNR county workbook's highest run (${checked} feet at 1 mile), `;
    const notChecked = `The likely range's high end, ${shown} feet, was not checked against pumps.`, over = engine.headline.p90 > m.highest.drop_ft_at_check && checked !== shown;
    for (const said of [facts, line("which"), run.neighbors]) {
      assert.equal(said.includes(named), checked !== shown, where);
      assert.equal(/(?:At|at) the high end, (?:the drop|not today's levels, nearby)/.test(said), checked === shown, where);
      assert.equal(said.includes(notChecked), over, where);
    }
    if (checked !== shown) over ? above += 1 : below += 1;
  }
  assert.deepEqual([above, below], [2, 1]);
  assert.ok((await at("Fredericktown", [37.6847, -90.2492])).facts.includes("In the DNR county workbook's highest run (36 feet at 1 mile), the drop does not reach the estimated pumps of the 136 checked. The likely range's high end, 200 feet, was not checked against pumps."));
});

test("where one well can't make the amount, the grade is the one of the values the answer comes from", async () => {
  const grades = [null, "strongest", "second strongest", "middle", "second weakest", "weakest"];
  let differ = 0;
  for (const [name, place] of [["Linn County", [40.4634, -93.7379]], ["Dent County", [37.2026, -91.4851]], ["Hickory County", [38.215, -93.117]], ["Daviess County", PLACES["Daviess County"]], ["Troy", PLACES.Troy]]) {
    const { run, facts, line, b5, engine } = await at(name, place), county = engine.mgs_method.rating.value, map = engine.values.evidence.rating;
    assert.equal(run.hypothetical, name !== "Troy", name);
    const own = run.hypothetical ? map : county;
    assert.ok(facts.includes(`The tool grades its own evidence here the ${grades[own]} of five grades`), `${name}: ${facts}`);
    assert.ok(line("sure").startsWith(`The ${grades[own]} of five grades: `), line("sure"));
    // The site test rests on the county's grade, and Appendix B5 gives that one: where it is another grade, both say whose it is.
    assert.equal(line("sure").includes(`For the county workbook's values, graded the ${grades[county]}, the tool's rules`), own !== county, line("sure"));
    assert.equal(b5.textContent.includes(`section 5's answer is from the statewide map, whose values are graded ${map} of 5 here.`), own !== county, name);
    if (own !== county) differ += 1;
  }
  assert.ok(differ >= 3, `places where the two grades differ: ${differ}`);
});

test("section 5 says why its count of wells is higher than section 3's, and nothing that isn't there", async () => {
  const said = /This count also has (.+?), so it is higher than section 3's\./;
  const words = async (name, [lat, lon]) => {
    const w = await surveyWords(lat, lon, { bands: [{ from_mi: 0, to_mi: 5, total: section3(lat, lon) }] });
    return (said.exec(w.line("which")) || [])[1];
  };
  assert.equal(await words("Kennett", [36.2325, -90.0561]), "public supply wells and 15 wells in neighboring states");
  assert.match((await at("Kennett", [36.2325, -90.0561])).facts, /wells on record within 5 miles, counting 15 in neighboring states, /);   // page one's row 3 counts Missouri's only
  assert.ok(!(await at("Troy", PLACES.Troy)).facts.includes("in neighboring states"));
  assert.equal(await words("Troy", PLACES.Troy), "public supply and observation wells");
  assert.equal(await words("Vernon County", PLACES["Vernon County"]), "observation wells");
  for (const [name, place] of TOWNS) {
    const { engine } = await at(name, place), got = await words(name, place);
    if (!got) continue;
    const other = engine.neighbors.filter((n) => !/^(Missouri DNR|USGS observation)/.test(n.source)).length, ours = (kind) => engine.neighbors.some((n) => n.kind === kind && /^(Missouri DNR|USGS observation)/.test(n.source));
    assert.equal(/public supply/.test(got), ours("public_supply"), `${name}: ${got}`);
    assert.equal(/observation/.test(got), ours("observation"), `${name}: ${got}`);
    assert.equal(Number((/([\d,]+) wells? in neighboring/.exec(got) || [0, "0"])[1].replace(/,/g, "")), other, `${name}: ${got}`);
  }
});

test("when every well left out is a home well, page one says so", async () => {
  const { facts } = await at("Rolla", PLACES.Rolla);
  assert.match(facts, /No drop is worked out for 37 of the 813, all home wells\./);
});

test("a drop at the end of its own range is never given as if it were the middle", async () => {
  const ends = { low: 0, high: 0 };
  for (const [name, place] of [...Object.entries(PLACES), ...TOWNS]) {
    const { run, answer } = await at(name, place);
    if (run.state !== "ready" || run.hypothetical || run.range_ft.high < 0.01) continue;
    const { low, high } = run.range_ft, drop = run.central_ft, wide = high > 2 * low, end = wide && drop <= 1.05 * low ? "low" : wide && drop >= 0.95 * high ? "high" : null;
    if (end) { ends[end] += 1; assert.match(answer, new RegExp(`The drop at 1 mile is the ${end} end of its range; it could be ${end === "low" ? "as much as" : low < 0.01 ? "less than" : "as little as"} `), name); }
    else assert.match(answer, /At 1 mile the range is /, name);
  }
  assert.ok(ends.low, "a place where the drop is the low end");
  const { answer, line } = await at("Doniphan", PLACES.Doniphan);
  assert.ok(answer.endsWith("about 2.7 feet 1 mile away. The drop at 1 mile is the low end of its range; it could be as much as 369 feet."), answer);
  assert.match(line("sure"), /storage alone changes the drop from 1\.3 to 93 feet at 1 mile\./);
});

test("no caution gives another answer as this report's", async () => {
  for (const [name, place] of [...Object.entries(PLACES), ...TOWNS]) {
    const { run, b5, line, engine } = await at(name, place);
    if (run.state !== "ready") continue;
    const leads = engine.mgs_method.values_used.source === "county_workbook" && !engine.hypothetical;
    for (const { id, text } of run.cautions) {
      assert.ok(b5.textContent.includes(text), `${name}: ${text}`);
      if (leads) assert.ok(!/this answer/.test(text), `${name}: ${text}`);
      if (leads && id === "fault") assert.match(text, /On the statewide map's values, if it holds water back, the drop 1 mile along it/, name);
      if (id === "riverbed") assert.ok(line("make").includes(text), name);
    }
  }
  const { b5 } = await at("Doniphan", PLACES.Doniphan);
  assert.ok(!b5.textContent.includes("this answer gives"));
});

test("\"Do other sources agree?\" opens with an answer that fits the numbers after it", async () => {
  const words = async (name) => (await at(name, PLACES[name])).line("agree");
  assert.match(await words("Columbia"), /^Yes, within the range above\. The statewide map \(the Drawdown tool's own map of rock and sand values\) gives 23 feet/);
  assert.match(await words("Troy"), /^Roughly\. /);                // 39 feet against 98: outside the range, under 3 times
  // Flagged as disagreeing: never "Roughly" and then the flag, and the flag says who disagrees with whom, and on what.
  assert.match(await words("Vernon County"), /^Only in part\. .*The county workbook flags its local tests and the USGS model as disagreeing on how easily water moves\./);
  for (const [name, place] of [...Object.entries(PLACES), ...TOWNS]) {
    const { run, line } = await at(name, place), text = run.state === "ready" ? line("agree") : "";
    if (!text || run.hypothetical) continue;
    const blocks = [run.disagreement_block, run.disagreement_block && run.disagreement_block.also].filter(Boolean);
    assert.equal(/ flags /.test(text), blocks.length > 0, `${name}: ${text}`);
    assert.equal(/The tool flags the county workbook's and the statewide map's values/.test(text), blocks.some((b) => b.by === "rule_g"), `${name}: ${text}`);
    assert.equal(/The county workbook flags its local tests/.test(text), blocks.some((b) => b.by === "workbook_row"), `${name}: ${text}`);
    if (blocks.length) assert.match(text, /^(Only in part|Not closely)\. /, name);
  }
  assert.match(await words("Daviess County"), /^Not closely\. .*gives 111 feet\./);   // 22 feet against 111
  assert.match(await words("Jefferson City"), /^Roughly\. .*likely between less than 0\.01 and 0\.15 foot; a quarter mile away, as much as 1\.2 feet\./);
  assert.match(await words("Stoddard County"), /^There is no second source here: /);
});

test("an amount over the tool's limit is never answered as \"this amount\"", async () => {
  const [lat, lon] = PLACES["Jefferson City"];
  for (const gpd of [50000000, 20000000]) {
    const { run, answer, b5 } = await surveyWords(lat, lon, { gpd });
    assert.equal(run.inputs.rate_gpd, 20000000);
    assert.equal(run.inputs.rate_gpd_limited, gpd === 50000000);   // the review packet then lists the amount used
    assert.equal(answer.startsWith("Worked out for 20,000,000 gallons a day, the most the Drawdown tool takes, not the 50,000,000 entered. "), gpd === 50000000, answer);
    assert.match(b5.textContent, /Pumping 20,000,000 gallons a day/);
  }
});

test("the well's depth reads as it is said, and a drop too small to measure reads plainly", async () => {
  const [lat, lon] = PLACES.Rolla;
  for (const [depth_ft, said] of [[800, "an 800-foot well"], [861, "an 861-foot well"], [1100, "a 1,100-foot well"]]) {
    assert.ok((await surveyWords(lat, lon, { depth_ft })).facts.startsWith(`This assumes ${said} at this point`), said);
  }
  const { b5, line } = await at("Jefferson City", PLACES["Jefferson City"]);
  assert.match(b5.find("class", "sd-lede").textContent, /from a 90-foot well here \(the depth the tool suggests\) lowers water in wells 1 mile away by less than 0\.01 ft, the central value\. Its whole range is less than 0\.01 ft\.$/);
  assert.match(line("sure"), /regional or analog value \(a value borrowed from the region or from similar ground\)/);
});

test("the map labels the quarter mile the answer gives, and the keys name shapes, not colors", async () => {
  const { five, b5 } = await at("Jefferson City", PLACES["Jefferson City"]);
  const labels = [...five.all()].filter((box) => String(box.attrs.class).startsWith("sd-map__labeltext")).map((box) => box.textContent);
  assert.deepEqual(labels, ["10 mi: under 0.01 ft", "5 mi: under 0.01 ft", "2 mi: under 0.01 ft", "1 mi: under 0.01 ft", "1/4 mi: 0.11 ft"]);
  assert.ok(!/\b(red|gold)\b/.test(five.textContent + b5.textContent));
  const daviess = await at("Daviess County", PLACES["Daviess County"]);   // a group of wells: the answer gives no quarter mile
  assert.ok(!daviess.five.textContent.includes("1/4 mi"));
});

test("a data file that never arrives ends in a sentence, not a wait without end", async () => {
  const { fetch } = globalThis, { timeout } = AbortSignal, { warn } = console;
  let asked = 0;
  globalThis.fetch = (_, { signal } = {}) => new Promise((_done, fail) => { asked += 1; if (signal) signal.addEventListener("abort", () => fail(signal.reason)); });
  AbortSignal.timeout = (ms) => { assert.equal(ms, 30000); return timeout.call(AbortSignal, 20); };
  console.warn = () => {};
  const held = setInterval(() => {}, 50);   // Node.js ends a test whose only hope is a signal's timer
  try {
    const late = new Promise((done) => { setTimeout(() => done("still waiting"), 3000); });
    const got = await Promise.race([surveyWords(39.1, -93.2), late]);
    assert.equal(got.answer, "Not worked out: the drawdown tool did not load.");
    assert.ok(asked > 0);
  } finally {
    clearInterval(held);
    Object.assign(globalThis, { fetch });
    Object.assign(AbortSignal, { timeout });
    console.warn = warn;
  }
});
