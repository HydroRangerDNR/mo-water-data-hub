/*
  Getting data for a query.

  Two kinds of data:
    1. Files the data refresh saved on this site (in data/). Downloaded once
       and kept in memory for the rest of the visit.
    2. Live answers from public services, asked at query time:
         - USGS NLDI: the river up and down from the site
         - NOAA National Water Prediction Service: modeled flow at the site
         - USGS Water Data API: the latest reading at the nearest gages
         - USGS StreamStats: estimated low flow on a stream without a gage
       If a live service does not answer, the report says "not available"
       for that part and everything else still works.
*/
"use strict";

const NLDI = "https://api.water.usgs.gov/nldi/linked-data";
const NWPS = "https://api.water.noaa.gov/nwps/v1";
const WATER_DATA = "https://api.waterdata.usgs.gov/ogcapi/v1";
const LIVE_TIMEOUT_MS = 30000;

const fileCache = new Map();

/* Download one JSON file from this site's data folder, and keep it. "no-cache": the browser asks the server whether
   its own short-term copy is still the newest. */
function siteFile(name) {
  if (!fileCache.has(name)) {
    fileCache.set(name, fetch(`data/${name}`, { cache: "no-cache" }).then((response) => {
      if (!response.ok) throw new Error(`${name}: ${response.status}`);
      return response.json();
    }).catch((error) => { fileCache.delete(name); throw error; }));
  }
  return fileCache.get(name);
}

/* When the kept files were published: the short manifest from Hub.dataTimes() (js/shell.js), or null when it is not known.
   A finished report keeps it (report.made_with), so the hub can tell when newer data are out than the report was made with. */
let filesFrom = null;
function siteFilesFrom() { return filesFrom; }

/* Called as a survey starts (js/survey.js), and only then, so a report never mixes two days' data: forget the files of which
   newer ones have been published, so this survey downloads them again. */
function useNewestFiles() {
  const now = window.Hub.dataTimes();
  const changed = filesFrom ? window.HubFresh.whatChanged(filesFrom, now) : () => true;
  if (changed) for (const name of [...fileCache.keys()]) if (changed(name)) fileCache.delete(name);
  filesFrom = now || filesFrom;
}

/* Download many site files. Missing ones are skipped; the report then says "not available". */
async function siteFiles(names) {
  const data = {};
  await Promise.all(names.map(async (name) => {
    try { data[name] = await siteFile(name); } catch (error) { console.warn("Data file missing:", name); }
  }));
  return data;
}

/* Ask a public service for JSON, giving up after LIVE_TIMEOUT_MS. */
async function liveJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LIVE_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      // A service may say why in "detail"; liveRiverTrace reads it.
      const reply = await response.json().catch(() => null);
      throw new Error(`HTTP ${response.status} ${reply?.detail || ""}`.trim());
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

/*
  The river trace: find the river reach at the site, then follow it upstream
  and downstream for traceKm kilometers, and list the USGS sites along it.
  Never throws. When it can't be drawn the answer has an error, a sentence to
  print, and no_stream is true only if NLDI itself says no stream drains the
  point; a service that is down or busy says nothing about the stream.
  offline is true when it was never asked, because this computer has no
  internet connection.
*/
async function liveRiverTrace(lat, lon, traceKm) {
  let comid = null;
  try {
    const position = await liveJson(`${NLDI}/comid/position?coords=POINT(${lon}%20${lat})`);
    if (position.features.length === 0) throw new Error("No catchment found");
    comid = position.features[0].properties.comid;
    const nav = `${NLDI}/comid/${comid}/navigation`;
    // The site lists can fail on their own; remember that, so the report
    // says the gage count is "not available" instead of zero.
    let sitesFailed = false;
    const siteList = (url) => liveJson(url).catch(() => { sitesFailed = true; return { features: [] }; });
    const [umFlowlines, dmFlowlines, umSites, dmSites] = await Promise.all([
      liveJson(`${nav}/UM/flowlines?distance=${traceKm}`),
      liveJson(`${nav}/DM/flowlines?distance=${traceKm}`),
      siteList(`${nav}/UM/nwissite?distance=${traceKm}`),
      siteList(`${nav}/DM/nwissite?distance=${traceKm}`),
    ]);
    return { comid, um_flowlines: umFlowlines, dm_flowlines: dmFlowlines, um_sites: umSites, dm_sites: dmSites, sites_failed: sitesFailed };
  } catch (error) {
    // NLDI's words (with a 404) for a point outside every stream's land, such as in a Great Lake.
    if (/No catchment found/.test(error.message)) return { comid_only: null, no_stream: true, error: "No stream was found at this point." };
    // Keep the reach id if it was found, so the modeled flow can still be asked for.
    if (globalThis.navigator?.onLine === false) return { comid_only: comid, offline: true, error: "The national stream network service (USGS NLDI) needs an internet connection, and this survey ran without one." };
    return { comid_only: comid, error: "The national stream network service (USGS NLDI) did not answer." };
  }
}

/*
  Modeled flow right now at the site's river reach (NOAA National Water Model).
  Where the model has no flow, as on the big lakes, the service writes -9999;
  a flow below zero is never a real one here, so it is passed on as null ("not
  available").
*/
async function liveModeledFlow(comid) {
  if (!comid) return null;
  try {
    const answer = await liveJson(`${NWPS}/reaches/${comid}/streamflow?series=analysis_assimilation`);
    const points = answer?.analysisAssimilation?.series?.data || [];
    const last = points[points.length - 1];
    return { flow_cfs: last && last.flow >= 0 ? last.flow : null, time: last ? last.validTime : null, reach_name: answer?.reach?.name || null };
  } catch (error) {
    return null;
  }
}

/* The latest flow reading at each listed gage (USGS Water Data API), and how many of the requests failed: { readings, failed }. */
async function liveGageReadings(gageIds) {
  const readings = {};
  let failed = 0;
  await Promise.all(gageIds.map(async (id) => {
    try {
      const answer = await liveJson(`${WATER_DATA}/collections/latest-continuous/items?f=json&monitoring_location_id=${encodeURIComponent(id)}&parameter_code=00060`);
      const feature = (answer.features || [])[0];
      // A blank reading must stay blank ("not available"), never become 0.
      const raw = feature ? feature.properties.value : null;
      const value = raw === null || raw === undefined || raw === "" ? null : Number(raw);
      if (feature && Number.isFinite(value)) readings[id] = { flow_cfs: value, time: feature.properties.time };
    } catch (error) { failed += 1; /* left out: shown as "not available" */ }
  }));
  return { readings, failed };
}

// ---- Low flow on a stream without a gage (USGS StreamStats) -------------------------------
/*
  StreamStats draws the drainage basin above a point on a stream, measures
  it, and puts the measurements into the low-flow equations USGS published
  for Missouri (Scientific Investigations Report 2013-5090). This follows the
  same steps as the StreamStats website, on the same public services:

    1. Move the point onto StreamStats' own stream (it needs to be within
       about 20 meters of it).
    2. Check for areas where USGS says not to use StreamStats: the Missouri
       River and parts of the Osage, Chariton and Nodaway Rivers, whose basins
       reach outside its Missouri data, and places outside Missouri.
    3. Draw the basin, and check its size against the national stream network
       (NLDI), which knows how much land drains to each end of the site's
       reach. A point near a river can land on a small side stream, whose low
       flow is a tiny part of the river's; such a basin is thrown out and the
       next nearest point is tried.
    4. Find which of the three low-flow regions the basin is in, and measure
       the basin values the equations need.
    5. Have USGS work out the 7-day, 10-year low flow.

  Steps 3 and 4 are jobs: the service takes the request, and the page asks
  for the answer until it is ready. All five take about 10 to 40 seconds,
  and over a minute for the largest basins.

  The equations are for streams that dams, diversions and wastewater barely
  change. The service does not check for dams, so the report uses the gage's
  low flow (data/gage_low_flow.json) where there is one, and below a large dam
  does not give this estimate as the low flow (docs/METHODS.md, section 4a).
*/
const STREAMSTATS = "https://api.water.usgs.gov/streamstats";
const STREAMSTATS_LIMIT_MS = 120000;  // give up on the whole estimate after this long
const LOW_FLOW_GROUP = 4;            // "Low-Flow Statistics" in the USGS equation service
const SEVEN_DAY_TEN_YEAR = "M7D10Y";
const BASIN_VALUES = ["DRNAREA", "LFPLENGTH", "STREAM_VARG"];
const METERS_PER_DEGREE = 111195;
const EARTH_RADIUS_MI = 3958.76;
const SQ_METERS_PER_SQ_MI = 2589988;
const POINTS_TO_TRY = 4;
const ON_THE_LINE_M = 60;       // the two stream maps can differ by about this much
const SAME_POINT_M = 5;
const LARGE_RIVER_SQMI = 1000;  // above this, what one reach gains is too little to matter

// The three low-flow regions: the area each covers, and how far off its
// 7-day, 10-year equation typically is (standard error of estimate, percent;
// report 2013-5090, table 16).
const LOW_FLOW_REGIONS = {
  GC1605: { number: 1, name: "Central Lowlands (northern and western Missouri)", standard_error_pct: 81 },
  GC1606: { number: 2, name: "Ozark Plateaus (southern Missouri)", standard_error_pct: 51 },
  GC1607: { number: 3, name: "Mississippi Alluvial Plain (the Bootheel)", standard_error_pct: 74 },
};

/*
  The 7-day, 10-year low flow StreamStats estimates for the stream at a
  point. trace is liveRiverTrace's answer: its reach moves the point onto the
  stream and gives the size the basin should have. Never throws. Returns an
  object whose status is:
    "ok"              the estimate, with everything needed to explain it
    "not_applicable"  USGS says not to use StreamStats here, or it has no
                      sound answer for this basin; reason says why
    "no_answer"       a service, the river trace included, failed or took
                      too long
  docs/DATA_CONTRACT.md lists the fields. The two drainage areas are there
  whenever they are known, whatever the status.
*/
async function liveStreamStatsLowFlow(lat, lon, trace) {
  const deadline = Date.now() + STREAMSTATS_LIMIT_MS;
  let land = { top: null, bottom: null, site: null };
  const result = (fields) => ({ ...fields, site_drainage_sqmi: land.site, reach_drainage_sqmi: land.bottom, time: new Date().toISOString() });
  const notApplicable = (reason) => result({ status: "not_applicable", reason });
  try {
    if (trace?.no_stream) return notApplicable("No stream was found at this point.");
    // Without the traced line no basin could be checked, so StreamStats is not asked.
    if (!trace?.comid) return result({ status: "no_answer", reason: "The USGS river service did not answer. Run the survey again later." });
    const line = reachLine(trace), onLine = nearestOnLine(lat, lon, line) || { lat, lon };
    let stop, points;
    [land, stop, points] = await Promise.all([liveSiteDrainageArea(lat, lon, trace), streamStatsExclusion(onLine), streamStatsPoints(onLine, line)]);
    if (stop) return notApplicable(`USGS says not to use StreamStats at this point. ${stop}`);
    if (land.site === null) return result({ status: "no_answer", reason: "The size of the stream's drainage basin could not be checked. Run the survey again later." });

    const found = await matchingBasin(points, land, deadline);
    if (!found) return notApplicable("USGS StreamStats could not be matched to the stream at this point.");
    land.site = found.sqmi;  // measured at the point, so better than the estimate along the reach
    const { point, drawn, basin } = found;

    drawn.bcrequest.bcLabels = BASIN_VALUES.join(";");
    const [regions, measured] = await Promise.all([
      postJson(`${STREAMSTATS}/nssservices/regressionregions/bylocation`, basin),
      streamStatsJob("ss-hydro", "v2/basin-characteristics/calculate", drawn, deadline),
    ]);
    const lowFlowRegions = regions.filter((region) => LOW_FLOW_REGIONS[region.code]);
    if (!lowFlowRegions.length) return notApplicable("USGS has no low-flow equation for this basin.");

    const answer = await streamStatsEquation(lowFlowRegions, measured);
    const moved = Math.round(metersBetween(lat, lon, point.lat, point.lon) * 3.28084);
    return result({ ...describeEstimate(answer, lowFlowRegions, measured), point: { lat: point.lat, lon: point.lon }, moved_ft: moved });
  } catch (error) {
    // Down, slow or busy: a browser cannot tell which, because the service's
    // "too many requests" reply is not readable from another website.
    return result({
      status: "no_answer", reason: "USGS StreamStats did not answer. It may be busy; run the survey again later.",
      detail: String(error.message || error),
    });
  }
}

/*
  How much land drains to the site, in square miles. The national stream
  network cuts streams into reaches, each from one meeting of streams to the
  next, and gives the land that drains to a reach's lower end. A reach can
  gain a lot on the way: the one on Brush Creek in Kansas City starts with 12
  square miles and ends with 24. So both ends are looked up:
    bottom  at the lower end of the site's reach
    top     at its upper end: the reaches that meet there, added up; 0 where
            the stream begins
    site    in between, by how far along the reach the site is. An estimate:
            the land does not join evenly along the way
  All are null if the network did not answer or the trace has no line for the
  reach; bottom may be known when the others are not.
*/
async function liveSiteDrainageArea(lat, lon, trace) {
  const line = reachLine(trace), onLine = nearestOnLine(lat, lon, line);
  if (!onLine) return { top: null, bottom: null, site: null };
  const [bottom, upstream] = await Promise.all([liveReachDrainageArea(trace.comid), reachesUpstream(trace.comid, line)]);
  if (bottom > LARGE_RIVER_SQMI) return { top: bottom, bottom, site: bottom };
  if (bottom === null || upstream === null) return { top: null, bottom, site: null };
  const areas = await Promise.all(upstream.map(liveReachDrainageArea));
  if (areas.includes(null)) return { top: null, bottom, site: null };
  // Two channels around an island share their land, so their sum can be too
  // big; then the larger one counts. (5% is for how the outlines are drawn.)
  const sum = areas.reduce((total, area) => total + area, 0);
  const top = Math.min(bottom, sum <= 1.05 * bottom ? sum : Math.max(...areas));
  return { top, bottom, site: top + onLine.share * (bottom - top) };
}

/* Ids of the reaches that end where this one begins, none if the stream begins here; null if NLDI did not answer. */
async function reachesUpstream(comid, line) {
  try {
    // NLDI lists a reach's neighbors only when asked for more than the reach's own length.
    const km = Math.ceil(lineMeters(line) / 1000) + 1;
    const answer = await liveJson(`${NLDI}/comid/${comid}/navigation/UT/flowlines?distance=${km}`);
    const [lon, lat] = line[0];  // a reach's line runs downstream
    return answer.features.filter((f) => String(f.properties.nhdplus_comid) !== String(comid)).filter((f) => {
      const end = f.geometry.coordinates[f.geometry.coordinates.length - 1];
      return metersBetween(lat, lon, end[1], end[0]) < 1;
    }).map((f) => f.properties.nhdplus_comid);
  } catch (error) {
    return null;
  }
}

/*
  Square miles that drain to the lower end of a stream reach, from the
  outline the national stream network (NLDI) draws; null if it did not answer.
*/
async function liveReachDrainageArea(comid) {
  try {
    const answer = await liveJson(`${NLDI}/comid/${comid}/basin?simplified=true&splitCatchment=false`);
    const { type, coordinates } = answer.features[0].geometry;
    const polygons = type === "MultiPolygon" ? coordinates : [coordinates];
    // The first ring of a polygon is its outline; any others are holes.
    const area = polygons.reduce((sum, rings) => sum + rings.reduce((net, ring, i) => net + (i ? -1 : 1) * ringSquareMiles(ring), 0), 0);
    return area > 0 ? area : null;
  } catch (error) {
    return null;
  }
}

/* Square miles inside a closed ring of [longitude, latitude] points, on a sphere. */
function ringSquareMiles(ring) {
  const radians = Math.PI / 180;
  let sum = 0;
  for (let i = 1; i < ring.length; i++) {
    sum += (ring[i][0] - ring[i - 1][0]) * radians * (2 + Math.sin(ring[i - 1][1] * radians) + Math.sin(ring[i][1] * radians));
  }
  return Math.abs(sum) / 2 * EARTH_RADIUS_MI ** 2;
}

/*
  Draw the basin above each point in turn until one fits the site's reach
  (land is liveSiteDrainageArea's answer). It must be:
    - no smaller than the land at the top of the reach and no larger than the
      land at its lower end, give or take 20 and 25 percent; and
    - at least half the estimate for the site, so that a gully beside a stream's
      first reach, which has no land at its top, is not taken for the stream.
*/
async function matchingBasin(points, land, deadline) {
  const smallest = Math.max(0.8 * land.top, 0.5 * land.site), largest = 1.25 * land.bottom;
  for (const point of points.slice(0, POINTS_TO_TRY)) {
    const drawn = await streamStatsJob("ss-delineate", "v2/delineate/sshydro/MO", { lat: point.lat, lon: point.lon }, deadline);
    const shape = wholeBasin(drawn);
    const sqmi = shape ? shape.properties.Shape_Area / SQ_METERS_PER_SQ_MI : 0;
    if (sqmi > 0 && sqmi >= smallest && sqmi <= largest) return { point, drawn, basin: shape.geometry, sqmi };
  }
  return null;
}

/* The line of the site's own reach, [longitude, latitude] points running downstream; empty if the trace has none. */
function reachLine(trace) {
  const reach = (trace?.um_flowlines?.features || [])
    .find((f) => String(f.properties?.nhdplus_comid) === String(trace.comid));
  return reach?.geometry?.type === "LineString" ? reach.geometry.coordinates : [];
}

/* The place on a line nearest a point: {lat, lon, away (meters), share (0 at the line's start, 1 at its end)}; null if there is no line. */
function nearestOnLine(lat, lon, line) {
  const eastScale = Math.cos(lat * Math.PI / 180);  // a degree of longitude is shorter than one of latitude
  let best = null, passed = 0;
  for (let i = 1; i < line.length; i++) {
    const [x1, y1] = line[i - 1];
    const dx = (line[i][0] - x1) * eastScale, dy = line[i][1] - y1;
    const along = ((lon - x1) * eastScale * dx + (lat - y1) * dy) / (dx * dx + dy * dy || 1);
    const share = Math.max(0, Math.min(1, along));
    const place = { lat: y1 + share * dy, lon: x1 + share * (line[i][0] - x1) };
    place.away = metersBetween(lat, lon, place.lat, place.lon);
    place.meters = passed + metersBetween(y1, x1, place.lat, place.lon);
    if (!best || place.away < best.away) best = place;
    passed += metersBetween(y1, x1, line[i][1], line[i][0]);
  }
  return best && { lat: best.lat, lon: best.lon, away: best.away, share: passed ? best.meters / passed : 0 };
}

/* Length of a line in meters. */
function lineMeters(line) {
  return line.slice(1).reduce((sum, point, i) => sum + metersBetween(line[i][1], line[i][0], point[1], point[0]), 0);
}

/* Meters between two nearby points. */
function metersBetween(lat1, lon1, lat2, lon2) {
  const east = (lon2 - lon1) * Math.cos((lat1 + lat2) / 2 * Math.PI / 180);
  return Math.hypot(east, lat2 - lat1) * METERS_PER_DEGREE;
}

/* USGS's own warning if the point is where StreamStats should not be used, else null. */
async function streamStatsExclusion({ lat, lon }) {
  const answer = await liveJson(`${STREAMSTATS}/pourpoint/v1/ExcludePolygon?region=MO&lat=${lat}&lon=${lon}`);
  const hit = (answer.response || []).find((item) => item.inExclude);
  return hit ? (hit.message?.text || "USGS marks this area as one where its Missouri equations do not apply.") : null;
}

/*
  Points on StreamStats' stream grid near this one, in the order to try them.
  They come from the service's own snap, which looks 20 meters around the
  point, and from every grid stream that crosses two 400-meter lines through
  the point (east-west and north-south), for places where the national stream
  map and the grid differ. Points on the reach's line come before points off
  it, which are more likely side streams; within each group, nearest first.
*/
async function streamStatsPoints({ lat, lon }, line) {
  const north = 200 / METERS_PER_DEGREE, east = north / Math.cos(lat * Math.PI / 180);
  const [snapped, crossings] = await Promise.all([
    liveJson(`${STREAMSTATS}/pourpoint/v2/snap/streamgrid/MO?pt=${encodeURIComponent(`POINT(${lon} ${lat})`)}`),
    postJson(`${STREAMSTATS}/pourpoint/v1/ssPolyLineIntersection_Filtered/`,
      { region: "MO", lineString: [[lat, lon - east], [lat, lon + east], [lat + north, lon], [lat - north, lon]] }),
  ]);
  const answers = (crossings.response || []).map((p) => ({ lat: p.lat, lon: p.lon }));
  if (snapped.scope === "stream") answers.push({ lat: snapped.output.coordinates[1], lon: snapped.output.coordinates[0] });
  const points = [];
  for (const point of answers) {
    // The two lines cross at the point itself, so one stream is often listed twice there.
    if (points.some((kept) => metersBetween(kept.lat, kept.lon, point.lat, point.lon) < SAME_POINT_M)) continue;
    points.push({
      ...point, away: metersBetween(lat, lon, point.lat, point.lon),
      offLine: (nearestOnLine(point.lat, point.lon, line)?.away ?? 0) > ON_THE_LINE_M,
    });
  }
  return points.sort((a, b) => a.offLine - b.offLine || a.away - b.away);
}

/* Send JSON to a public service and read its JSON answer, giving up after LIVE_TIMEOUT_MS. */
async function postJson(url, body) {
  const response = await fetch(url, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body), signal: AbortSignal.timeout(LIVE_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

/*
  Run one StreamStats job and return its result. While a job waits or runs,
  its address answers with {jobId, status}; when it is done, the same address
  leads to the result itself.
*/
async function streamStatsJob(service, path, body, deadline) {
  const job = await postJson(`${STREAMSTATS}/${service}/${path}`, body);
  // Few, spaced requests: USGS allows 1,000 an hour from one network, and an
  // estimate takes about 25.
  for (let wait = 1500; Date.now() < deadline; wait = Math.min(wait * 1.5, 5000)) {
    await new Promise((resolve) => setTimeout(resolve, wait));
    const answer = await liveJson(`${STREAMSTATS}/${service}/v2/jobs/${job.jobId}`);
    if (!answer.jobId) return answer;
    if (answer.status !== "queued" && answer.status !== "running") {
      throw new Error(`${service} job ${answer.status}: ${answer.error?.detail || ""}`);
    }
  }
  throw new Error(`${service} took too long`);
}

/* The whole basin above the point, from the basin-drawing answer (a GeoJSON feature); null if there is none. */
function wholeBasin(drawn) {
  const parts = drawn.bcrequest?.wsresp?.featurecollection?.[0] || [];
  const shapes = parts.find((part) => part.name === "globalwatershed")?.feature?.features || [];
  return (shapes.find((shape) => shape.properties?.GlobalWshd === 1) || shapes[0]) || null;
}

/* Ask USGS for the equations of these regions, fill in the basin's values, and have USGS work them out. */
async function streamStatsEquation(regions, measured) {
  const codes = regions.map((r) => r.code).join(",");
  const scenarios = await liveJson(`${STREAMSTATS}/nssservices/scenarios?regions=MO&statisticgroups=${LOW_FLOW_GROUP}&regressionregions=${codes}`);
  for (const region of scenarios.flatMap((s) => s.regressionRegions)) {
    region.percentWeight = regions.find((r) => r.code === region.code)?.percentWeight;
    for (const input of region.parameters) input.value = measured.find((m) => m.code === input.code)?.value;
  }
  return postJson(`${STREAMSTATS}/nssservices/scenarios/estimate?regions=MO&regressiontypes=${SEVEN_DAY_TEN_YEAR}`, scenarios);
}

/*
  Turn USGS's answer into the fields the report uses. A basin in two regions
  gets one result per region, combined by the share of the basin in each,
  as StreamStats does.
*/
function describeEstimate(answer, regions, measured) {
  const results = answer.flatMap((s) => s.regressionRegions).filter((r) => LOW_FLOW_REGIONS[r.code]).map((region) => {
    const result = (region.results || []).find((r) => r.code === SEVEN_DAY_TEN_YEAR);
    return {
      ...LOW_FLOW_REGIONS[region.code],
      share_pct: regions.find((r) => r.code === region.code)?.percentWeight ?? 100,
      q7_10_cfs: result && result.value >= 0 ? result.value : null,  // USGS writes -99999 for "could not compute"
      equation: result?.equation || null,
      disclaimer: (region.disclaimer || "").trim() || null,       // what USGS says when the basin is outside the equation's range
      inputs: region.parameters.map((p) => ({
        code: p.code, name: p.name, value: p.value, unit: p.unitType?.unit || "", min: p.limits?.min, max: p.limits?.max,
        in_range: p.value >= p.limits?.min && p.value <= p.limits?.max,
      })),
    };
  });
  const area = measured.find((m) => m.code === "DRNAREA")?.value;
  const drainage = area > 0 ? area : null;  // USGS writes -999 for "could not measure"
  if (!results.length || results.some((r) => r.q7_10_cfs === null)) {
    return { status: "not_applicable", drainage_sqmi: drainage, reason: "USGS StreamStats could not measure this basin well enough to estimate a low flow." };
  }
  const totalShare = results.reduce((sum, r) => sum + r.share_pct, 0);
  return {
    status: "ok",
    q7_10_cfs: results.reduce((sum, r) => sum + r.q7_10_cfs * r.share_pct, 0) / totalShare,
    drainage_sqmi: drainage,
    outside_range: results.some((r) => r.inputs.some((input) => !input.in_range)),
    regions: results,
  };
}
