// Tests of the live StreamStats low-flow estimate (liveStreamStatsLowFlow in
// site/js/data.js), against saved answers of the real USGS services, so no
// request leaves this computer. Run from the top of the repository:
//   node --test tests/packet/
// They sit in this folder because the packet-tests check runs it.
// They cover: a full estimate, a basin that belongs to a side stream (thrown
// out, the next stream tried), reaches that gain a lot of land on the way,
// a point USGS excludes, a basin in two regions, a service that is down or
// busy (the river trace included, which is not the same as a point without a
// stream), and a failed job.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const read = (path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");
const FIXTURE = JSON.parse(read("./streamstats-fixture.json"));
const SITE = { lat: 37.8296, lon: -91.4381 };
const TRACE = {
  comid: "5059289",
  um_flowlines: { features: [{
    properties: { nhdplus_comid: "5059289" },
    geometry: { type: "LineString", coordinates: [[-91.44, 37.831], [-91.437, 37.8285]] },
  }] },
};
const NEAR = { lat: 37.8297, lon: -91.4384 };
const copy = (value) => JSON.parse(JSON.stringify(value));

/* A stream network answer whose basin has this many square miles: a box from latitude 38 to 39. */
function networkBasin(sqmi) {
  const radians = Math.PI / 180;
  const wide = sqmi / 3958.76 ** 2 / (Math.sin(39 * radians) - Math.sin(38 * radians)) / radians;
  return { features: [{ geometry: { type: "Polygon", coordinates: [[[-92, 38], [-92 + wide, 38], [-92 + wide, 39], [-92, 39], [-92, 38]]] } }] };
}

/* StreamStats' drawing of a basin with this many square miles. */
function drawing(sqmi) {
  const drawn = copy(FIXTURE.delineation);
  drawn.bcrequest.wsresp.featurecollection[0].find((p) => p.name === "globalwatershed")
    .feature.features[0].properties.Shape_Area = sqmi * 2589988;
  return drawn;
}

/* The network's list of reaches above a reach: itself, and the given ones, each ending where it begins. */
function upstreamList(trace, ids) {
  const own = trace.um_flowlines.features[0], start = own.geometry.coordinates[0];
  return { features: [own, ...ids.map((id) => ({
    properties: { nhdplus_comid: id },
    geometry: { type: "LineString", coordinates: [[start[0] - 0.01, start[1] + 0.01], start] },
  }))] };
}

/*
  Load data.js with a stand-in for fetch that answers each service from the
  saved answers. changes replaces single answers; calls records each request.
*/
function client(changes = {}) {
  const calls = [];
  const jobs = {};
  const answers = {
    position: () => ({ features: [{ properties: { comid: TRACE.comid } }] }),
    along: () => ({ features: [] }),
    basin: () => FIXTURE.network_basin,
    upstream: () => upstreamList(TRACE, ["5056909"]),
    exclusion: () => ({ response: [{ inExclude: false, message: null }] }),
    snap: () => ({ scope: "stream", output: { coordinates: [NEAR.lon, NEAR.lat] } }),
    crossings: () => ({ response: [] }),
    draw: () => FIXTURE.delineation,
    regions: () => FIXTURE.regions,
    measure: () => FIXTURE.basin_values,
    scenarios: () => FIXTURE.scenarios,
    estimate: () => FIXTURE.estimate,
    ...changes,
  };
  const serviceOf = [
    [/comid\/position/, "position"], [/navigation\/[UD]M\//, "along"],
    [/nldi\/.*\/basin/, "basin"], [/navigation\/UT\/flowlines/, "upstream"], [/ExcludePolygon/, "exclusion"], [/snap\/streamgrid/, "snap"],
    [/PolyLineIntersection/, "crossings"], [/v2\/delineate/, "draw"], [/regressionregions\/bylocation/, "regions"],
    [/basin-characteristics/, "measure"], [/scenarios\/estimate/, "estimate"], [/nssservices\/scenarios/, "scenarios"],
  ];
  const fetch = async (url, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : null;
    const jobId = /v2\/jobs\/(.+)$/.exec(url)?.[1];
    let answer;
    if (jobId) {
      // The first look at a job finds it still running, the next its result.
      const job = jobs[jobId];
      answer = job.looks++ === 0 ? { jobId, status: "running" } : job.result;
    } else {
      const name = serviceOf.find(([pattern]) => pattern.test(url))[1];
      calls.push({ name, url, body });
      answer = answers[name](body, calls.filter((c) => c.name === name).length, url);
      if (name === "draw" || name === "measure") {
        const id = `job-${calls.length}`;
        jobs[id] = { looks: 0, result: answer };
        answer = answer?.httpStatus ? answer : { jobId: id, status: "queued" };
      }
    }
    const status = answer?.httpStatus || 200;
    return { ok: status < 400, status, json: async () => copy(answer) };
  };
  const context = vm.createContext({
    fetch, console, AbortController, AbortSignal, clearTimeout,
    setTimeout: (run, ms) => setTimeout(run, ms > 20000 ? ms : 0),  // no waiting between looks at a job
  });
  vm.runInContext(read("../../site/js/data.js"), context);
  return {
    ask: (trace = TRACE, site = SITE) => context.liveStreamStatsLowFlow(site.lat, site.lon, trace),
    land: (trace = TRACE, site = SITE) => context.liveSiteDrainageArea(site.lat, site.lon, trace),
    trace: (site = SITE) => context.liveRiverTrace(site.lat, site.lon, 48),
    calls,
  };
}

/*
  A place as USGS answered for it on December 31, 2026: the land at the lower
  end of its reach and in each reach that meets at its upper end, how far
  along the reach the site is (share), and the grid points near it, each with
  the basin StreamStats draws there. A straight line stands in for the reach.
  All areas are square miles.
*/
function place({ site, comid, bottom, upstream, share, points }, changes = {}) {
  const line = [[site.lon - 0.05 * share, site.lat], [site.lon + 0.05 * (1 - share), site.lat]];
  const trace = { comid, um_flowlines: { features: [{ properties: { nhdplus_comid: comid }, geometry: { type: "LineString", coordinates: line } }] } };
  const areas = { [comid]: bottom, ...upstream };
  const page = client({
    basin: (body, time, url) => networkBasin(areas[/comid\/(\d+)\//.exec(url)[1]]),
    upstream: () => upstreamList(trace, Object.keys(upstream)),
    snap: () => ({ scope: "stream", output: { coordinates: [points[0].lon, points[0].lat] } }),
    crossings: () => ({ response: points }),
    draw: (body) => drawing(points.find((p) => p.lat === body.lat && p.lon === body.lon).sqmi),
    ...changes,
  });
  return { ask: () => page.ask(trace, site), land: () => page.land(trace, site), calls: page.calls,
    drawn: () => page.calls.filter((c) => c.name === "draw").length };
}
// Brush Creek in Kansas City: the reach begins where two branches meet and ends with twice the land.
const BRUSH_CREEK = {
  site: { lat: 39.0404, lon: -94.588 }, comid: "4390865", bottom: 23.66, upstream: { 940300096: 4.62, 4390971: 7.54 }, share: 0.447,
  points: [{ lat: 39.04042, lon: -94.58801, sqmi: 14.824 }, { lat: 39.04158, lon: -94.58798, sqmi: 0.8 }],
};
// The upper end of an unnamed creek's first reach, in Jasper County.
const HEADWATER = {
  site: { lat: 37.2012, lon: -94.20958 }, comid: "7590903", bottom: 7.259, upstream: {}, share: 0,
  points: [{ lat: 37.20125, lon: -94.20958, sqmi: 0.299 }, { lat: 37.20286, lon: -94.20954, sqmi: 0.348 }],
};
// Halfway down an unnamed creek's first reach, in Sullivan County; the grid point nearest the line is in a gully beside it.
const GULLY = {
  site: { lat: 40.04979, lon: -93.108 }, comid: "5966336", bottom: 1.445, upstream: {}, share: 0.536,
  points: [{ lat: 40.04982, lon: -93.10801, sqmi: 0.038 }, { lat: 40.04982, lon: -93.10813, sqmi: 0.628 }],
};
const near = (value, wanted) => assert.ok(Math.abs(value - wanted) < 0.01 * wanted, `${value}, not ${wanted}`);

test("a site partway down a reach that gains a lot of land keeps its own basin", async () => {
  const brush = place(BRUSH_CREEK);
  const answer = await brush.ask();
  assert.equal(answer.status, "ok");
  near(answer.site_drainage_sqmi, 14.824);
  near(answer.reach_drainage_sqmi, 23.66);
  assert.equal(brush.drawn(), 1);

  const headwater = await place(HEADWATER).ask();
  assert.equal(headwater.status, "ok");
  near(headwater.site_drainage_sqmi, 0.299);
});

test("a gully or a branch beside the stream is not taken for it", async () => {
  const gully = place(GULLY);
  const answer = await gully.ask();
  assert.equal(answer.status, "ok");
  near(answer.site_drainage_sqmi, 0.628);
  assert.equal(gully.drawn(), 2);  // the nearest point came back from USGS twice, and was drawn once

  // Just below the meeting of the two branches, with only one branch on the grid.
  const branch = await place({ ...BRUSH_CREEK, share: 0.01, points: [{ ...BRUSH_CREEK.points[0], sqmi: 7.54 }] }).ask();
  assert.equal(branch.status, "not_applicable");
  near(branch.site_drainage_sqmi, 12.16 + 0.01 * 11.5);
});

test("grid points on the traced line are tried before nearer ones off it", async () => {
  const [on, off] = [{ lat: 39.0404, lon: -94.5868, sqmi: 14.9 }, { lat: 39.0412, lon: -94.588, sqmi: 13 }];  // 104 and 89 meters away
  const crossed = place({ ...BRUSH_CREEK, points: [off, on] });
  assert.deepEqual(copy((await crossed.ask()).point), { lat: on.lat, lon: on.lon });
  assert.equal(crossed.drawn(), 1);
});

test("the land that drains to the site is worked out between the ends of its reach", async () => {
  const land = await place(BRUSH_CREEK).land();
  near(land.top, 12.16);
  near(land.bottom, 23.66);
  near(land.site, 12.16 + 0.447 * 11.5);
  assert.equal((await place(HEADWATER).land()).top, 0);

  // Two channels around an island drain the same land: it counts once.
  near((await place({ ...BRUSH_CREEK, upstream: { 1: 20, 2: 19.5 } }).land()).top, 20);
  // On a large river one reach gains too little to matter, so nothing more is asked.
  const large = place({ ...BRUSH_CREEK, bottom: 472446 });
  near((await large.land()).site, 472446);
  assert.equal(large.calls.filter((c) => c.name === "basin").length, 1);

  // No answer about the upper end: no guess, and no estimate that could not be checked.
  const silent = place(BRUSH_CREEK, { upstream: () => ({ httpStatus: 503 }) });
  assert.deepEqual([(await silent.land()).top, (await silent.land()).site], [null, null]);
  const answer = await silent.ask();
  assert.equal(answer.status, "no_answer");
  assert.match(answer.reason, /could not be checked/);
  near(answer.reach_drainage_sqmi, 23.66);
});

test("a full estimate, worked out by USGS from the measured basin", async () => {
  const { ask, calls } = client();
  const answer = await ask();
  assert.equal(answer.status, "ok");
  assert.equal(answer.drainage_sqmi, 199);
  assert.ok(Math.abs(answer.reach_drainage_sqmi - 199) < 4, `reach area ${answer.reach_drainage_sqmi}`);
  // The published equation, worked by hand, gives what USGS answered.
  assert.ok(Math.abs(answer.q7_10_cfs - 2.197 * 199 ** 1.244 * Math.exp(-10.807 * 0.38)) < 0.1);
  assert.equal(answer.outside_range, false);
  assert.equal(answer.regions[0].number, 2);
  assert.equal(answer.regions[0].standard_error_pct, 51);
  assert.deepEqual(copy(answer.point), NEAR);
  assert.ok(answer.moved_ft > 0 && answer.moved_ft < 200);
  // The measured values went into the request for the estimate, and only the low-flow region was asked about.
  const sent = calls.find((c) => c.name === "estimate").body[0].regressionRegions[0];
  assert.deepEqual(sent.parameters.map((p) => p.value), [199, 0.38]);
  assert.match(calls.find((c) => c.name === "scenarios").url, /regressionregions=GC1606$/);
});

test("a basin of the wrong size is thrown out and the next stream is tried", async () => {
  const side = drawing(0.5);
  const { ask, calls } = client({
    crossings: () => ({ response: [{ lat: 37.8310, lon: -91.4390 }] }),
    draw: (body, time) => (time === 1 ? side : FIXTURE.delineation),
  });
  const answer = await ask();
  assert.equal(answer.status, "ok");
  assert.equal(calls.filter((c) => c.name === "draw").length, 2);
  assert.deepEqual(copy(answer.point), { lat: 37.8310, lon: -91.4390 });

  const only = client({ draw: () => side });
  const refused = await only.ask();
  assert.equal(refused.status, "not_applicable");
  assert.equal(refused.q7_10_cfs, undefined);
  assert.ok(refused.reach_drainage_sqmi > 190);
});

test("a point USGS excludes gets USGS's reason and no estimate", async () => {
  const text = "Warning! The upper extent of this basin contains areas for which geospatial data is not included.";
  const { ask, calls } = client({ exclusion: () => ({ response: [{ inExclude: true, message: { text } }] }) });
  const answer = await ask();
  assert.equal(answer.status, "not_applicable");
  assert.ok(answer.reason.includes(text));
  assert.equal(calls.filter((c) => c.name === "draw").length, 0);
});

test("a basin in two regions is combined by each region's share", async () => {
  const two = copy(FIXTURE.estimate);
  const second = copy(two[0].regressionRegions[0]);
  second.code = "GC1607";
  second.results[0].value = 10;
  two[0].regressionRegions[0].results[0].value = 20;
  two[0].regressionRegions.push(second);
  const { ask } = client({
    regions: () => [{ code: "GC1606", percentWeight: 25 }, { code: "GC1607", percentWeight: 75 }],
    estimate: () => two,
  });
  const answer = await ask();
  assert.equal(answer.q7_10_cfs, 12.5);
  assert.deepEqual(copy(answer.regions.map((r) => r.share_pct)), [25, 75]);
});

test("values outside the equation's range are marked, and failed ones are never shown as a flow", async () => {
  const wide = copy(FIXTURE.estimate);
  wide[0].regressionRegions[0].parameters[1].value = 1.2;
  assert.equal((await client({ estimate: () => wide }).ask()).outside_range, true);

  const failed = copy(FIXTURE.estimate);
  failed[0].regressionRegions[0].results[0].value = -99999;
  const answer = await client({ estimate: () => failed }).ask();
  assert.equal(answer.status, "not_applicable");
  assert.equal(answer.q7_10_cfs, undefined);
});

test("a service that is down, busy or fails a job gives no answer, never an error", async () => {
  for (const [change, words] of [
    [{ snap: () => ({ httpStatus: 503 }) }, /did not answer/],
    [{ draw: () => ({ httpStatus: 429 }) }, /run the survey again later/],
    [{ draw: () => ({ jobId: "x", status: "failed", error: { detail: "Bad Gateway" } }) }, /did not answer/],
    [{ basin: () => ({ httpStatus: 500 }) }, /could not be checked/],
  ]) {
    const answer = await client(change).ask();
    assert.equal(answer.status, "no_answer");
    assert.match(answer.reason, words);
    assert.equal(answer.q7_10_cfs, undefined);
  }
});

test("a river service that is down or busy is never read as a point without a stream", async () => {
  for (const position of [
    () => ({ httpStatus: 429 }),
    () => ({ httpStatus: 503 }),
    () => ({ httpStatus: 404, detail: "Not Found" }),  // the service itself has moved
    () => { throw new TypeError("Failed to fetch"); },  // how a browser sees a 429 it may not read
  ]) {
    const page = client({ position });
    const trace = await page.trace();
    assert.match(trace.error, /did not answer/);
    assert.equal(trace.no_stream, undefined);
    const answer = await page.ask(trace);
    assert.equal(answer.status, "no_answer");
    assert.equal(answer.reason, "The USGS river service did not answer. Run the survey again later.");
  }
  // The reach was found, but the river above and below it was not sent: one busy reply out of five is enough.
  const page = client({ along: () => ({ httpStatus: 429 }) });
  const trace = await page.trace();
  assert.equal(trace.comid_only, TRACE.comid);
  page.calls.length = 0;
  const answer = await page.ask(trace);
  assert.deepEqual([answer.status, page.calls.length], ["no_answer", 0]);
  assert.match(answer.reason, /river service did not answer/);
  for (const nothing of [null, {}, { comid_only: null }]) assert.equal((await client().ask(nothing)).status, "no_answer");
});

test("a point the river service says has no stream is not asked about", async () => {
  // NLDI's own reply for a point in Lake Michigan, January 1, 2027; and an empty list.
  for (const position of [
    () => ({ httpStatus: 404, title: "Not Found", status: 404, detail: "No catchment found at coords POINT(-87.0 43.0)" }),
    () => ({ features: [] }),
  ]) {
    const page = client({ position });
    const trace = await page.trace();
    assert.equal(trace.no_stream, true);
    assert.equal(trace.error, "No stream was found at this point.");
    const answer = await page.ask(trace);
    assert.equal(answer.status, "not_applicable");
    assert.equal(answer.reason, "No stream was found at this point.");
    assert.deepEqual(page.calls.map((c) => c.name), ["position"]);
  }
  assert.equal((await client().trace()).comid, TRACE.comid);
});
