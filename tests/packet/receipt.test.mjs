// Tests of the run receipt (site/packet/receipt.js) and the packet page's
// HTML (site/packet/packet.js). Run from the top of the repository:
//   node --test tests/packet/
// They cover: a round trip for both kinds of run, damaged and missing links,
// the plain fallback encoding, the check number, and the link length of a
// realistic run of each kind.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { deflateRawSync, constants as zlib } from "node:zlib";

import {
  makeReceipt, readReceipt, receiptChecksum, receiptFrom, encodeRun, decodeRun, normalizeRun,
  runAddress, packetAddress, siteUrl, linksFor, receiptLinks, canonicalJson, plainSha256,
  toBase64url, fromBase64url, ReceiptError, LINK_TARGET_CHARS, RECEIPT_FORMAT, MAX_RECEIPT_CHARS, MAX_RUN_BYTES,
} from "../../site/packet/receipt.js";
import { packetHtml, problemHtml, draftSentence } from "../../site/packet/packet.js";
import { CHECK_NUMBER_NOTE } from "../../site/packet/receipt.js";
import { disagreementItems } from "../../site/packet/recheck.js";

const SITE = new URL("../../site/", import.meta.url).href;
// The published site's address, for link lengths as people will see them.
const PAGES = "https://hydrorangerdnr.github.io/mo-water-data-hub/";

// The hub's DRAFT sentences, read from js/draft.js the way the pages read them.
globalThis.window = globalThis;
vm.runInThisContext(readFileSync(fileURLToPath(new URL("../../site/js/draft.js", import.meta.url)), "utf8"));
const DRAWDOWN_DRAFT = "DRAFT. This drawdown tool is still being built and checked. Its results are not to be used for any purpose yet.";

// ---- Realistic runs ---------------------------------------------------------------------
// Runs of a realistic size and shape for the link-length and round-trip tests.
// The survey's facts and the source list are made up for the tests (they are
// not findings about any place); the drawdown numbers are the engine's own
// answer for the Vernon County case on 2026-12-30.

/** A Site survey run shaped like js/survey.js would build it: the form's request, the saved-survey key facts, every data date. */
function surveyRun() {
  const dataDates = {};
  for (const name of ["alluvium.geojson", "aquifers.geojson", "corps_reservoirs.json", "dams.geojson", "drought.geojson",
    "drought_by_county.json", "drought_declarations.json", "drought_state.json", "gage_statistics.json", "karst/",
    "lake_groups.json", "lakes.geojson", "losing_streams.geojson", "missouri_counties.geojson", "missouri_line.geojson",
    "navigation_targets.json", "obs_wells.geojson", "population_blocks/", "power_plants.geojson", "pws_by_county.json",
    "rivers.geojson", "service_areas.geojson", "streamgages.geojson", "water_wells/", "water_wells_public_by_county.json",
    "watersheds_huc12.geojson", "watersheds_huc8.geojson"]) dataDates[name] = "2026-12-29";
  dataDates["drought.geojson"] = "2026-12-24";
  return {
    kind: "survey",
    title: "Marmaton River, Vernon County",
    made: "2026-12-30T22:15:07Z",
    engine_version: "2.0.0 (2026-12-22)",
    values_version: "2026-12-30.1",
    inputs: {
      lat: 37.86412, lon: -94.36655, gpd: 1000000, radius_mi: 2, trace_mi: 30,
      withdrawals: [{ lat: 37.87102, lon: -94.35011 }, { lat: 37.85977, lon: -94.38123 }],
      end_use: { lat: 38.8951, lon: -94.5531 },
      end_use_description: "Water moved by pipeline to a treatment plant for public supply in the end-use area, with a peak in the summer months.",
      peak_gpm: 1200, months: [5, 6, 7, 8, 9], source_type: "groundwater", transport: "pipeline",
      drawdown: { enabled: true, depth_ft: null, days: 152 },
    },
    results: {
      amount_cfs: 1.547,
      "withdrawal_1.miles_to_state_line": 11.42, "withdrawal_1.inside_missouri": true, "withdrawal_1.near_30_miles": true,
      "withdrawal_1.county": "Vernon County", "withdrawal_1.miles_to_county_line": 3.18,
      "withdrawal_2.miles_to_state_line": 10.61, "withdrawal_2.inside_missouri": true, "withdrawal_2.near_30_miles": true,
      "withdrawal_2.county": "Vernon County", "withdrawal_2.miles_to_county_line": 2.47,
      "end_use.miles_to_state_line": 2.1, "end_use.inside_missouri": true, "end_use.near_30_miles": true,
      "flow.gage": "06918460", "flow.today_cfs": 312, "flow.today_date": "2026-12-30",
      "river.name": "Marmaton River", "river.records_on_trace": 14,
      "wells.0_to_1_mi": 9, "wells.1_to_2_mi": 23, "wells.2_to_5_mi": 71, "wells.public_supply_in_county": 12,
      "drawdown.worst_ft": 5.13, "drawdown.central_ft": 1.8, "drawdown.low_ft": 0.252, "drawdown.high_ft": 5.13,
      "drawdown.rating": 2, "drawdown.site_test_needed": false, "drawdown.at_mi": 5,
      "declarations.facts": "Drought emergency declared by executive order for 53 counties, including Vernon County, in effect since 2026-08-14. Water conservation advisory issued by the Department of Natural Resources.",
      "drought.site": "Drought category at the site: D1 (moderate drought), U.S. Drought Monitor map of 2026-12-24.",
    },
    data_dates: dataDates,
    sources: [
      { name: "U.S. Drought Monitor, weekly map", url: "https://droughtmonitor.unl.edu/", date: "2026-12-24" },
      { name: "USGS Water Data for the Nation, daily values", url: "https://waterdata.usgs.gov/", date: "2026-12-30" },
      { name: "USGS Network-Linked Data Index (river trace)", url: "https://api.water.usgs.gov/nldi/" },
      { name: "NOAA National Water Model, modeled flow", url: "https://water.noaa.gov/" },
      { name: "Missouri DNR certified wells (WIMS)", url: "https://dnr.mo.gov/water/business-industry-other-entities/technical-assistance-guidance/wells-drilling" },
      { name: "Missouri DNR public water systems by county", url: "https://dnr.mo.gov/water/what-were-doing/public-drinking-water" },
      { name: "Missouri Drought Plan and drought declarations", url: "https://dnr.mo.gov/water/what-were-doing/water-planning/drought" },
      { name: "U.S. Census Bureau, 2020 census blocks", url: "https://www.census.gov/" },
      { name: "U.S. Army Corps of Engineers reservoirs", url: "https://www.nwd-mr.usace.army.mil/" },
      { name: "National Inventory of Dams", url: "https://nid.sec.usace.army.mil/" },
      { name: "USGS Watershed Boundary Dataset (HUC 8 and HUC 12)", url: "https://www.usgs.gov/national-hydrography/watershed-boundary-dataset" },
      { name: "U.S. EIA power plants", url: "https://www.eia.gov/" },
      { name: "MoDNR PUB3025, transmissivity values", url: "https://dnr.mo.gov/document-search/pub3025" },
    ],
  };
}

/** A drawdown site result: the Vernon County case, numbers from the engine's current answer there. */
function drawdownRun() {
  const ring = (mi, p10, p50, p90) => ({ mi, p10, p50, p90 });
  return {
    kind: "drawdown",
    title: "Vernon County, 38.0191, -94.2937",
    made: "2026-12-30T22:20:41Z",
    engine_version: "2026.12.30-scaffold",
    values_version: "2026-12-30.1",
    inputs: {
      lat: 38.0191, lon: -94.2937, rate_gpd: 1000000, days: 180, depth_ft: 1050, casing_ft: null, bedrock_ft: null,
      unit: null, T_override: null, S_override: null, leakance_override: null, river: "auto", walls: "auto",
      others: [], limit_ft: 10, radius_mi: 5, check_mi: 5,
    },
    results: {
      answer: "Water levels drop 1.8 feet 5 miles away after 180 days.",
      range: "The likely range is 0.25 to 5.1 feet.",
      at_mi: 5, drop: { p10: 0.252254, p50: 1.804, p90: 5.12723 },
      well: { unit: "OZL", aquifer: "Ozark aquifer", open_from_ft: 449, open_to_ft: 1050, static_ft: 123 },
      T: { p10: 1999.29, p50: 5198.33, p90: 13486.4 }, S: { p10: 0.000103, p50: 0.000277, p90: 0.0022 },
      method: "B1", rating: 2,
      rings: [ring(0.25, 5.21447, 12.8081, 29.7909), ring(0.5, 4.17114, 9.76591, 23.3459), ring(1, 2.89488, 6.93421, 16.3915),
        ring(2, 1.52861, 4.48263, 10.8475), ring(5, 0.252254, 1.804, 5.12723), ring(10, 0.0067847, 0.50184, 2.15974)],
      mgs: {
        values_used: "county_workbook", row_key: "Vernon|Ozark",
        worst: { T: 1999.29, drop_ft_at_check: 5.12723 },
        central: { T: 5198.33, drop_ft_at_check: 1.804, low_ft: 0.252254, high_ft: 5.12723 },
        disagreement: null, site_test: { needed: false, reasons: [] },
      },
      counts: { total: 28, same_aquifer: 1, over_limit_p50: 0, over_limit_p90: 0 },
      wells: [
        { id: "w9_6_1", dist_mi: 4.102, unit: "OZM", depth_ft: 630, drop: { p10: 0.431576, p50: 2.25681, p90: 6.16219 }, water_above_pump_ft: null },
        { id: "w9_6_2", dist_mi: 1.765, unit: "MIS", depth_ft: 305, drop: null, water_above_pump_ft: null },
        { id: "w9_6_3", dist_mi: 2.454, unit: "MIS", depth_ft: 625, drop: null, water_above_pump_ft: null },
        { id: "w9_6_4", dist_mi: 2.627, unit: "MIS", depth_ft: 250, drop: null, water_above_pump_ft: null },
        { id: "w9_6_5", dist_mi: 3.092, unit: "MIS", depth_ft: 445, drop: null, water_above_pump_ft: null },
        { id: "w9_6_6", dist_mi: 3.186, unit: "MIS", depth_ft: 510, drop: null, water_above_pump_ft: null },
        { id: "w9_6_7", dist_mi: 3.29, unit: "MIS", depth_ft: 450, drop: null, water_above_pump_ft: null },
        { id: "w9_6_8", dist_mi: 3.707, unit: "MIS", depth_ft: 465, drop: null, water_above_pump_ft: null },
        { id: "w9_6_9", dist_mi: 3.839, unit: "MIS", depth_ft: 485, drop: null, water_above_pump_ft: null },
        { id: "w9_6_10", dist_mi: 4.222, unit: "MIS", depth_ft: 414, drop: null, water_above_pump_ft: null },
        { id: "w9_6_11", dist_mi: 4.258, unit: "MIS", depth_ft: 285, drop: null, water_above_pump_ft: null },
        { id: "w9_6_12", dist_mi: 4.313, unit: "MIS", depth_ft: 470, drop: null, water_above_pump_ft: null },
      ],
      nearby_pumping: "No public pumping rates near this site.",
    },
    data_dates: {
      "rock grid": "2026-11-02", "certified wells": "2026-12-29", "county values": "2026-12-30", "statewide values": "2026-11-02",
      "observation wells": "2026-12-29", "streams": "2026-10-15", "river stages": "2026-12-29", "drought levels": "2026-12-29",
    },
    sources: [
      { name: "DNR county workbook, reviewed by Missouri Geological Survey staff", date: "2026-12-30" },
      { name: "MoDNR PUB3025, transmissivity values", url: "https://dnr.mo.gov/document-search/pub3025" },
      { name: "Missouri DNR certified wells (WIMS)", url: "https://dnr.mo.gov/water/business-industry-other-entities/technical-assistance-guidance/wells-drilling" },
      { name: "USGS Ozark Plateaus aquifer system groundwater model", url: "https://www.usgs.gov/" },
      { name: "USGS observation wells, daily values", url: "https://waterdata.usgs.gov/" },
      { name: "USGS National Hydrography Dataset", url: "https://www.usgs.gov/national-hydrography" },
      { name: "Theis (1935), the relation between the lowering of the piezometric surface and the rate and duration of discharge", url: "https://doi.org/10.1029/TR016i002p00519" },
      { name: "Hantush and Jacob (1955), non-steady radial flow in an infinite leaky aquifer", url: "https://doi.org/10.1029/TR036i001p00095" },
    ],
  };
}

/** The receipt part of a link. */
const receiptOf = (link) => receiptFrom(link);

/** Runs fn with a global removed (CompressionStream, DecompressionStream or crypto), then puts it back. */
async function without(name, fn) {
  const saved = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value: undefined, configurable: true, writable: true });
  try { return await fn(); } finally { Object.defineProperty(globalThis, name, saved); }
}

/** Expects fn to fail with a ReceiptError of this reason and a plain message. */
async function rejectsWith(fn, reason) {
  await assert.rejects(fn, (error) => {
    assert.ok(error instanceof ReceiptError, `expected a ReceiptError, got ${error && error.name}: ${error && error.message}`);
    assert.equal(error.reason, reason);
    assert.match(error.message, /^This /, "the message is a plain sentence");
    assert.doesNotMatch(error.message, /undefined|null|NaN|Error|stack|\u2014/);
    return true;
  });
}

// ---- Round trips --------------------------------------------------------------------------

test("a survey run makes a link that reopens at index.html#/survey and reads back the same run", async () => {
  const run = surveyRun();
  const link = await makeReceipt(run);
  assert.ok(link.startsWith(`${SITE}index.html#/survey?run=z.`), link.slice(0, 120));
  assert.deepEqual(await readReceipt(link), normalizeRun(run));
});

test("a drawdown run makes a link that reopens at drawdown/index.html#/site and reads back the same run", async () => {
  const run = drawdownRun();
  const link = await makeReceipt(run);
  assert.ok(link.startsWith(`${SITE}drawdown/index.html#/site?run=z.`), link.slice(0, 120));
  const back = await readReceipt(link);
  assert.deepEqual(back, normalizeRun(run));
  // Numbers come back digit for digit, and "nothing" stays null (shown as "not available"), never zero.
  assert.equal(back.results.drop.p90, 5.12723);
  assert.equal(back.inputs.casing_ft, null);
  assert.deepEqual(back.inputs.others, []);
});

test("every address that carries the receipt reads back the same run", async () => {
  const run = drawdownRun();
  const r = await encodeRun(run);
  const links = linksFor(run.kind, r, { base: PAGES });
  const expected = normalizeRun(run);
  for (const address of [links.receipt, links.open, links.recheck, links.packet, r, `../${packetAddress(r)}`,
    new URL(links.packet), `drawdown/index.html#/site?run=${encodeURIComponent(r)}&recheck=1`]) {
    assert.deepEqual(await readReceipt(address), expected, String(address).slice(0, 80));
  }
});

test("the addresses follow the contract, relative to the site's top folder", async () => {
  assert.equal(runAddress("survey", "z.abc"), "index.html#/survey?run=z.abc");
  assert.equal(runAddress("drawdown", "z.abc"), "drawdown/index.html#/site?run=z.abc");
  assert.equal(runAddress("survey", "z.abc", { recheck: true }), "index.html#/survey?run=z.abc&recheck=1");
  assert.equal(runAddress("drawdown", "z.abc", { recheck: true }), "drawdown/index.html#/site?run=z.abc&recheck=1");
  assert.equal(packetAddress("z.abc"), "packet/packet.html#r=z.abc");
  assert.equal(siteUrl("packet/packet.html#r=z.abc", PAGES), `${PAGES}packet/packet.html#r=z.abc`);
  assert.throws(() => runAddress("lake", "z.abc"), /survey" or "drawdown/);
  const links = await receiptLinks(surveyRun(), { base: PAGES });
  assert.equal(links.receipt, `${PAGES}index.html#/survey?run=${links.r}`);
  assert.equal(links.recheck, `${links.receipt}&recheck=1`);
  assert.equal(links.packet, `${PAGES}packet/packet.html#r=${links.r}`);
  assert.equal(links.sum, await receiptChecksum(normalizeRun(surveyRun())));
});

test("the same run always gives the same link", async () => {
  assert.equal(await makeReceipt(surveyRun()), await makeReceipt(surveyRun()));
});

test("a run is carried as JSON: missing parts become empty, numbers that are not finite become null", async () => {
  const run = { kind: "survey", inputs: { lat: 38.5, gpd: Number.NaN, skip: undefined }, results: { flow: Infinity } };
  const back = await readReceipt(await makeReceipt(run));
  assert.deepEqual(back, {
    kind: "survey", title: null, made: null, engine_version: null, values_version: null,
    inputs: { lat: 38.5, gpd: null }, results: { flow: null }, data_dates: {}, sources: [],
  });
  assert.throws(() => normalizeRun({ kind: "lake", inputs: {}, results: {} }), TypeError);
  assert.throws(() => normalizeRun({ kind: "survey", results: {} }), /inputs/);
  assert.throws(() => normalizeRun({ kind: "survey", inputs: {}, results: [] }), /results/);
  await assert.rejects(() => makeReceipt({ kind: "survey", inputs: {} }), /results/);
});

// ---- The check number ----------------------------------------------------------------------

test("the check number is 16 hex digits of SHA-256, the same in any key order, different for any change", async () => {
  const run = normalizeRun(drawdownRun());
  const sum = await receiptChecksum(run);
  assert.match(sum, /^[0-9a-f]{16}$/);
  const reverseKeys = (v) => (Array.isArray(v) ? v.map(reverseKeys)
    : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, reverseKeys(x)])) : v);
  const reordered = reverseKeys(run);
  assert.notEqual(JSON.stringify(reordered), JSON.stringify(run), "the keys really are in another order");
  assert.equal(await receiptChecksum(reordered), sum);
  const changed = structuredClone(run);
  changed.results.drop.p50 = 1.805;
  assert.notEqual(await receiptChecksum(changed), sum);
  assert.equal(canonicalJson({ b: 1, a: { d: 2, c: 3 } }), '{"a":{"c":3,"d":2},"b":1}');
});

test("the plain SHA-256 (for pages without crypto.subtle) matches crypto.subtle", async () => {
  const known = plainSha256(new TextEncoder().encode("abc"));
  assert.equal(Buffer.from(known).toString("hex"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  const texts = ["", "a", "x".repeat(55), "x".repeat(56), "x".repeat(63), "x".repeat(64), "x".repeat(65), "x".repeat(119),
    "Gasconade, Eminence, Potosi \u00a7 640.406 \u00b2", canonicalJson(surveyRun()), "y".repeat(100000)];
  for (const text of texts) {
    const bytes = new TextEncoder().encode(text);
    const subtle = Buffer.from(await crypto.subtle.digest("SHA-256", bytes)).toString("hex");
    assert.equal(Buffer.from(plainSha256(bytes)).toString("hex"), subtle, `length ${bytes.length}`);
  }
  const run = normalizeRun(surveyRun());
  const withSubtle = await receiptChecksum(run);
  assert.equal(await without("crypto", () => receiptChecksum(run)), withSubtle);
  // A receipt made where crypto.subtle is missing opens where it is present.
  const r = await without("crypto", () => encodeRun(run));
  assert.deepEqual(await readReceipt(r), run);
});

// ---- The plain fallback --------------------------------------------------------------------

test("without CompressionStream the receipt is plain JSON, marked j, and still reads back", async () => {
  const run = surveyRun();
  const link = await without("CompressionStream", () => makeReceipt(run));
  const r = receiptOf(link);
  assert.ok(r.startsWith("j."), r.slice(0, 10));
  const envelope = JSON.parse(new TextDecoder().decode(fromBase64url(r.slice(2))));
  assert.equal(envelope.v, RECEIPT_FORMAT);
  assert.equal(envelope.sum, await receiptChecksum(normalizeRun(run)));
  assert.deepEqual(envelope.run, normalizeRun(run));
  assert.deepEqual(await readReceipt(link), normalizeRun(run));
  // A plain receipt needs no unpacking, so it opens even where DecompressionStream is missing.
  assert.deepEqual(await without("DecompressionStream", () => readReceipt(link)), normalizeRun(run));
  // compress: false asks for the plain form on purpose.
  assert.ok((await encodeRun(run, { compress: false })).startsWith("j."));
});

test("a compressed receipt in a browser that cannot unpack it says so plainly", async () => {
  const link = await makeReceipt(drawdownRun());
  await rejectsWith(() => without("DecompressionStream", () => readReceipt(link)), "unsupported");
});

test("a browser whose CompressionStream does not know deflate-raw falls back to plain", async () => {
  const saved = globalThis.CompressionStream;
  globalThis.CompressionStream = class { constructor(kind) { if (kind !== "gzip") throw new TypeError("unsupported"); } };
  try {
    assert.ok((await encodeRun(surveyRun())).startsWith("j."));
  } finally {
    globalThis.CompressionStream = saved;
  }
});

// ---- Damaged and missing links ------------------------------------------------------------

test("a link cut short is reported as damaged, in plain words", async () => {
  const link = await makeReceipt(drawdownRun());
  for (const cut of [1, 7, 40, Math.floor(receiptOf(link).length / 2)]) {
    await rejectsWith(() => readReceipt(link.slice(0, link.length - cut)), "damaged");
  }
  const plain = await makeReceipt(drawdownRun(), { compress: false });
  await rejectsWith(() => readReceipt(plain.slice(0, plain.length - 30)), "damaged");
});

test("a link with a changed character is reported as damaged", async () => {
  for (const compress of [true, false]) {
    const link = await makeReceipt(surveyRun(), { compress });
    const r = receiptOf(link);
    for (const at of [3, 50, Math.floor(r.length / 2), r.length - 5]) {
      const swapped = r[at] === "A" ? "B" : "A";
      const bad = `${r.slice(0, at)}${swapped}${r.slice(at + 1)}`;
      await rejectsWith(() => readReceipt(`${SITE}index.html#/survey?run=${bad}`), "damaged");
    }
  }
});

test("a receipt whose run was edited without its check number is reported as damaged", async () => {
  const run = normalizeRun(surveyRun());
  const sum = await receiptChecksum(run);
  const edited = structuredClone(run);
  edited.results["drawdown.central_ft"] = 0.1;
  const forged = `j.${toBase64url(new TextEncoder().encode(JSON.stringify({ v: 1, sum, run: edited })))}`;
  await rejectsWith(() => readReceipt(`index.html#/survey?run=${forged}`), "damaged");
  // The honest one opens.
  const honest = `j.${toBase64url(new TextEncoder().encode(JSON.stringify({ v: 1, sum, run })))}`;
  assert.deepEqual(await readReceipt(honest), run);
});

test("other bad receipts are reported plainly: none, not a receipt, a newer format, not a run", async () => {
  await rejectsWith(() => readReceipt(`${SITE}packet/packet.html`), "missing");
  await rejectsWith(() => readReceipt(`${SITE}packet/packet.html#r=`), "missing");
  await rejectsWith(() => readReceipt(""), "missing");
  await rejectsWith(() => readReceipt(null), "missing");
  await rejectsWith(() => readReceipt("index.html#/survey?run=hello"), "damaged");
  await rejectsWith(() => readReceipt("index.html#/survey?run=q.abcd"), "damaged");
  await rejectsWith(() => readReceipt("index.html#/survey?run=j.%%%"), "damaged");
  const encode = (value) => `j.${toBase64url(new TextEncoder().encode(JSON.stringify(value)))}`;
  await rejectsWith(() => decodeRun(encode({ v: 2, sum: "0", run: {} })), "version");
  await rejectsWith(() => decodeRun(encode({ v: 0, sum: "0", run: {} })), "damaged");
  await rejectsWith(() => decodeRun(encode({ v: 1, sum: "0", run: { kind: "lake", inputs: {}, results: {} } })), "damaged");
  await rejectsWith(() => decodeRun(encode([1, 2, 3])), "damaged");
  await rejectsWith(() => decodeRun(`j.${toBase64url(new Uint8Array([0xff, 0xfe, 0x00]))}`), "damaged");
  // A newer format names itself, so the reader knows to open it on the current site.
  await assert.rejects(() => decodeRun(encode({ v: 2, sum: "0", run: {} })), /receipt format 2/);
});

test("a link broken across lines in an email, or with a period after it, still opens", async () => {
  const run = drawdownRun();
  const link = await makeReceipt(run);
  const r = receiptOf(link);
  const wrapped = `${PAGES}drawdown/index.html#/site?run=${r.slice(0, 2)}${r.slice(2).replace(/(.{60})/g, "$1\n   ")}.`;
  assert.deepEqual(await readReceipt(wrapped), normalizeRun(run));
  assert.deepEqual(await readReceipt(`<${link}>`), normalizeRun(run));
});

// ---- Oversized receipts -------------------------------------------------------------------
// A receipt can come from anyone. A short compressed text can unpack to
// gigabytes, so the reader refuses a link longer than MAX_RECEIPT_CHARS before
// decoding, and stops unpacking once the output passes MAX_RUN_BYTES.

/**
 * A deflate-raw payload that unpacks to `megabytes` MB of the letter "a",
 * built without ever holding that much: one megabyte of "a" is packed once,
 * ending on a byte boundary (a sync flush), and that block is repeated; each
 * copy only looks back inside itself, so the copies chain into one stream.
 */
function bomb(megabytes) {
  const block = deflateRawSync(Buffer.alloc(1 << 20, 97), { level: 9, finishFlush: zlib.Z_SYNC_FLUSH });
  const end = deflateRawSync(Buffer.alloc(0));           // a last, empty block
  return `z.${toBase64url(new Uint8Array(Buffer.concat([...Array(megabytes).fill(block), end])))}`;
}

test("the payload builder makes a real stream: a small one unpacks to exactly what it says", async () => {
  const r = bomb(2);
  const out = await new Response(new Blob([fromBase64url(r.slice(2))]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer();
  assert.equal(out.byteLength, 2 << 20);
  assert.ok(new Uint8Array(out).every((b) => b === 97));
});

test("a receipt longer than MAX_RECEIPT_CHARS is called damaged at once, before decoding (300 MB unpacked)", async () => {
  assert.equal(MAX_RECEIPT_CHARS, 10 * LINK_TARGET_CHARS);
  const r = bomb(300);
  assert.ok(r.length > MAX_RECEIPT_CHARS, `the 300 MB payload is ${r.length} characters`);
  const started = performance.now();
  for (const address of [r, `${SITE}packet/packet.html#r=${r}`, `${SITE}index.html#/survey?run=${r}`, `${SITE}drawdown/index.html#/site?run=${r}`]) {
    await rejectsWith(() => readReceipt(address), "damaged");
  }
  const took = performance.now() - started;
  assert.ok(took < 1000, `took ${Math.round(took)} ms`);
  await assert.rejects(() => readReceipt(r), /longer than any run this site makes/);
});

test("a short receipt that unpacks past MAX_RUN_BYTES is called damaged within a second", async () => {
  const r = bomb(40);                                   // 40 MB unpacked, from a link under the length limit
  assert.ok(r.length < MAX_RECEIPT_CHARS, `the 40 MB payload is ${r.length} characters`);
  const started = performance.now();
  await rejectsWith(() => readReceipt(`${SITE}packet/packet.html#r=${r}`), "damaged");
  const took = performance.now() - started;
  assert.ok(took < 1000, `took ${Math.round(took)} ms`);
});

test("a plain receipt over the limits is called damaged too", async () => {
  const big = `j.${toBase64url(new TextEncoder().encode(JSON.stringify({ v: 1, sum: "0", run: { kind: "survey", inputs: { x: "a".repeat(MAX_RECEIPT_CHARS) }, results: {} } })))}`;
  await rejectsWith(() => decodeRun(big), "damaged");
});

test("a run too big for a receipt is never made into a link the reader would refuse", async () => {
  const huge = { kind: "survey", inputs: { note: "a".repeat(MAX_RUN_BYTES) }, results: {} };
  await rejectsWith(() => makeReceipt(huge), "too-large");
  // Text that does not compress: under the byte limit, but its link would be too long.
  let seed = 1;
  const noise = Array.from({ length: 120000 }, () => String.fromCharCode(33 + ((seed = (seed * 48271) % 2147483647) % 90))).join("");
  await rejectsWith(() => makeReceipt({ kind: "survey", inputs: { note: noise }, results: {} }), "too-large");
  await rejectsWith(() => makeReceipt({ kind: "survey", inputs: { note: noise }, results: {} }, { compress: false }), "too-large");
});

// ---- Link length --------------------------------------------------------------------------

test("a realistic run of each kind gives a link under about 6,000 characters", async (t) => {
  for (const run of [surveyRun(), drawdownRun()]) {
    const link = await makeReceipt(run, { base: PAGES });
    const plain = await makeReceipt(run, { base: PAGES, compress: false });
    const json = JSON.stringify(normalizeRun(run)).length;
    t.diagnostic(`${run.kind}: run JSON ${json} characters; link ${link.length} characters (compressed), ${plain.length} (plain fallback)`);
    assert.ok(link.length < LINK_TARGET_CHARS, `${run.kind} link is ${link.length} characters`);
    assert.ok(link.length < plain.length, "compression makes the link shorter");
  }
});

// ---- The packet page's HTML ---------------------------------------------------------------

test("the packet shows the DRAFT sentence, inputs, results, data dates, versions, sources and the receipt links", async () => {
  assert.equal(globalThis.HubDraft.DRAWDOWN, DRAWDOWN_DRAFT, "js/draft.js holds the brief's sentence");
  assert.equal(draftSentence(), DRAWDOWN_DRAFT);
  const run = normalizeRun(drawdownRun());
  const links = await receiptLinks(run, { base: PAGES });
  const html = packetHtml(run, links);
  assert.ok(html.includes(`<thead><tr><td class="packet-frame__head"><p class="packet-draft" data-draft-sentence>${DRAWDOWN_DRAFT}</p>`),
    "the DRAFT sentence is the frame's head row, which repeats on every printed page");
  assert.ok(html.indexOf(DRAWDOWN_DRAFT) < html.indexOf("Review packet</h1>"), "the DRAFT sentence comes first");
  for (const words of ["Drawdown site result: Vernon County, 38.0191, -94.2937", "1. Inputs", "2. Results", "3. Data dates",
    "4. Engine and values versions", "5. Sources", "6. Run receipt", "Pumping rate (gallons a day)", "1,000,000", "Well depth (feet)",
    "Drop, central (median)", "1.8", "2026-12-30.1", "2026.12.30-scaffold", "December 30, 2026, 22:20 UTC", "rock grid", "2026-11-02",
    "Casing depth (feet)</th><td>not available", links.sum, "data-copy>Copy</button>", "Open this run", "Re-check with today's data",
    "Save as PDF or print"]) {
    assert.ok(html.includes(words), `packet lacks: ${words}`);
  }
  assert.ok(html.includes(`<a class="packet-button packet-button--primary" href="${links.open.replace(/&/g, "&amp;")}">Open this run</a>`));
  assert.ok(html.includes(`href="${links.recheck.replace(/&/g, "&amp;")}"`), "re-check is the app address plus &recheck=1");
  assert.ok(links.recheck.endsWith("&recheck=1"));
  assert.ok(html.includes('<a href="https://dnr.mo.gov/document-search/pub3025" rel="noopener">MoDNR PUB3025, transmissivity values</a>'));
  assert.ok(html.includes("DNR county workbook, reviewed by Missouri Geological Survey staff, 2026-12-30"), "a source without an address is named, not linked");
  assert.doesNotMatch(html, /\u2014/);
});

test("the packet escapes everything a receipt carries and links only web addresses", async () => {
  const run = normalizeRun({
    kind: "survey", title: "<img src=x onerror=alert(1)>", made: "2026-12-30T10:00:00Z",
    inputs: { end_use_description: "<script>alert(1)</script> \u2014 \"quoted\"" }, results: {},
    sources: [{ name: "Bad link", url: "javascript:alert(1)" }, { name: "<b>bold</b>", url: "https://example.org/a?b=1&c=2" }],
  });
  const html = packetHtml(run, await receiptLinks(run, { base: PAGES }));
  assert.doesNotMatch(html, /<script>|<img|<b>|javascript:/);
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;, &quot;quoted&quot;"), "em dash shown as a comma");
  assert.ok(html.includes("<li>Bad link</li>"));
  assert.ok(html.includes('href="https://example.org/a?b=1&amp;c=2"'));
  assert.doesNotMatch(html, /\u2014/);
});

test("the packet's problem page gives the DRAFT sentence and the plain reason", async () => {
  let message = "";
  try { await readReceipt("packet/packet.html#r=z.broken"); } catch (error) { message = error.message; }
  const html = problemHtml(message);
  assert.ok(html.includes(DRAWDOWN_DRAFT));
  assert.ok(html.includes("This packet cannot be shown."));
  assert.ok(html.includes("This run receipt link is damaged or incomplete"));
  assert.ok(html.includes('role="alert"'));
});

test("the packet says plainly what leaves the browser: nothing for a drawdown run, the usual public services for a survey", async () => {
  const drawdown = normalizeRun(drawdownRun()), survey = normalizeRun(surveyRun());
  const dHtml = packetHtml(drawdown, await receiptLinks(drawdown, { base: PAGES }));
  const sHtml = packetHtml(survey, await receiptLinks(survey, { base: PAGES }));
  assert.ok(dHtml.includes("Everything is worked out in your browser; nothing is sent anywhere."));
  assert.ok(sHtml.includes("The packet and its receipt are made in your browser, and the receipt is kept in the link, not on a server. " +
    "Re-checking a Site survey asks the same public USGS and NOAA services for the point&#39;s river and flows."));
  assert.doesNotMatch(sHtml, /nothing is sent anywhere/i, "a survey packet never says nothing is sent");
});

test("the packet says beside the check number what it does and does not show, and prints it", async () => {
  const run = normalizeRun(drawdownRun());
  const links = await receiptLinks(run, { base: PAGES });
  const html = packetHtml(run, links);
  const at = html.indexOf(`<tr><th scope="row">Check number</th><td>${links.sum}</td></tr>`);
  assert.ok(at > 0);
  const note = `<p class="packet-note packet-check-note">${escapeForTest(CHECK_NUMBER_NOTE)}</p>`;
  assert.ok(html.indexOf(note) > at, "the note follows the check number, in section 4");
  assert.doesNotMatch(html.slice(html.indexOf(note) - 300, html.indexOf(note)), /packet-no-print/, "the note prints");
  assert.match(CHECK_NUMBER_NOTE, /does not show who made the run/);
});

test("a source named in a full sentence does not get a second period before its note or date", async () => {
  const run = normalizeRun({ kind: "drawdown", inputs: {}, results: {}, sources: [
    { name: "Storage set higher where the rock has started to drain.", note: "Statewide map" },
    { name: "Leakage, by 10 elsewhere, our judgment..", note: "Statewide map" },
    { name: "A plain report name", note: "Statewide map" },
    { name: "Dated report.", date: "2026-12-29" },
    { name: "Ends in a period and nothing follows." },
  ] });
  const html = packetHtml(run, await receiptLinks(run, { base: PAGES }));
  assert.doesNotMatch(html, /\.\./);
  assert.ok(html.includes("<li>Storage set higher where the rock has started to drain. Statewide map</li>"));
  assert.ok(html.includes("<li>Leakage, by 10 elsewhere, our judgment. Statewide map</li>"));
  assert.ok(html.includes("<li>A plain report name. Statewide map</li>"));
  assert.ok(html.includes("<li>Dated report, 2026-12-29</li>"));
  assert.ok(html.includes("<li>Ends in a period and nothing follows.</li>"));
});

test("a DISAGREEMENT is recorded by what flagged it, with the second value named", () => {
  const local = { T: 3620, drop_ft_at_check: 12.3282, source: "county_workbook", label: "the DNR county workbook's central value" };
  // The Vernon County case: the workbook's own flag on the row, against the USGS Ozark model's county median.
  const row = { ratio: 3.729, by: "workbook_row", local, model: { T: 13500, drop_ft_at_check: 4.3271, source: "usgs_model_county_median", label: "the USGS Ozark model's county median (Ozark Aquifer)" }, also: null };
  const items = Object.fromEntries(disagreementItems(row).map((i) => [i.key, i]));
  assert.match(items.disagreement_by.value, /^The DNR county workbook flags this row as a DISAGREEMENT/);
  assert.doesNotMatch(items.disagreement_by.value, /statewide map|rule G/i);
  assert.equal(items.disagreement_ratio.label, "How many times apart the DNR county workbook's central value and the USGS Ozark model's county median (Ozark Aquifer) are");
  assert.equal(items.disagreement_ratio.value, 3.729);
  assert.equal(items.second_source.value, "The USGS Ozark model's county median (Ozark Aquifer)");
  assert.deepEqual([items.second_T.value, items.second_ft.value], [13500, 4.3271]);
  assert.equal(items.disagreement_by_code.value, "workbook_row");
  assert.equal(items.second_source_code.value, "usgs_model_county_median");
  assert.ok(!("also_disagreement_by" in items));
  // Rule G against the statewide map, with the workbook flag as well ("also").
  const grid = { T: 1000, drop_ft_at_check: 20.5, source: "statewide_grid", label: "the statewide map value here" };
  const both = { ratio: 3.62, by: "rule_g", local, model: grid, also: { ...row } };
  const two = Object.fromEntries(disagreementItems(both).map((i) => [i.key, i]));
  assert.equal(two.disagreement_by.value, "Rule G: the DNR county workbook's central value and the statewide map value here are more than 3 times apart");
  assert.match(two.also_disagreement_by.value, /^The DNR county workbook flags this row/);
  assert.equal(two.also_disagreement_ratio.value, 3.729);
  assert.equal(two.also_second_source.value, "The USGS Ozark model's county median (Ozark Aquifer)");
  assert.deepEqual([two.disagreement_by_code.value, two.second_source_code.value, two.also_disagreement_by_code.value], ["rule_g", "statewide_grid", "workbook_row"]);
  // A basis value the workbook compares with is recorded by its own code; anything else is not echoed.
  const basis = Object.fromEntries(disagreementItems({ ...row, model: { ...row.model, source: "county_workbook_basis" } }).map((i) => [i.key, i]));
  assert.equal(basis.second_source_code.value, "county_workbook_basis");
  assert.equal(Object.fromEntries(disagreementItems({ ...row, by: "<b>x</b>" }).map((i) => [i.key, i])).disagreement_by_code.value, null);
  // No block, no items.
  assert.deepEqual(disagreementItems(null), []);
});

/** The packet's own escaping, for comparing with its HTML. */
function escapeForTest(text) {
  return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
