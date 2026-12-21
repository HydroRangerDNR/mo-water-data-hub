/*
  Getting data for a query.

  Two kinds of data:
    1. Files the nightly job saved on this site (in data/). Downloaded once
       and kept in memory for the rest of the visit.
    2. Live answers from public services, asked at query time:
         - USGS NLDI: the river up and down from the site
         - NOAA National Water Prediction Service: modeled flow at the site
         - USGS Water Data API: the latest reading at the nearest gages
       If a live service does not answer, the report says "not available"
       for that part and everything else still works.
*/
"use strict";

const NLDI = "https://api.water.usgs.gov/nldi/linked-data";
const NWPS = "https://api.water.noaa.gov/nwps/v1";
const WATER_DATA = "https://api.waterdata.usgs.gov/ogcapi/v1";
const LIVE_TIMEOUT_MS = 30000;

const fileCache = new Map();

/* Download one JSON file from this site's data folder (cached). */
function siteFile(name) {
  if (!fileCache.has(name)) {
    fileCache.set(name, fetch(`data/${name}`).then((response) => {
      if (!response.ok) throw new Error(`${name}: ${response.status}`);
      return response.json();
    }).catch((error) => { fileCache.delete(name); throw error; }));
  }
  return fileCache.get(name);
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
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

/*
  The river trace: find the river reach at the site, then follow it upstream
  and downstream for traceKm kilometers, and list the USGS sites along it.
*/
async function liveRiverTrace(lat, lon, traceKm) {
  let comid = null;
  try {
    const position = await liveJson(`${NLDI}/comid/position?coords=POINT(${lon}%20${lat})`);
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
    // Keep the reach id if it was found, so the modeled flow can still be asked for.
    return { comid_only: comid, error: "The national stream network service (USGS NLDI) did not answer." };
  }
}

/* Modeled flow right now at the site's river reach (NOAA National Water Model). */
async function liveModeledFlow(comid) {
  if (!comid) return null;
  try {
    const answer = await liveJson(`${NWPS}/reaches/${comid}/streamflow?series=analysis_assimilation`);
    const points = answer?.analysisAssimilation?.series?.data || [];
    const last = points[points.length - 1];
    return { flow_cfs: last ? last.flow : null, time: last ? last.validTime : null, reach_name: answer?.reach?.name || null };
  } catch (error) {
    return null;
  }
}

/* The latest flow reading at each listed gage (USGS Water Data API). */
async function liveGageReadings(gageIds) {
  const readings = {};
  await Promise.all(gageIds.map(async (id) => {
    try {
      const answer = await liveJson(`${WATER_DATA}/collections/latest-continuous/items?f=json&monitoring_location_id=${encodeURIComponent(id)}&parameter_code=00060`);
      const feature = (answer.features || [])[0];
      // A blank reading must stay blank ("not available"), never become 0.
      const raw = feature ? feature.properties.value : null;
      const value = raw === null || raw === undefined || raw === "" ? null : Number(raw);
      if (feature && Number.isFinite(value)) readings[id] = { flow_cfs: value, time: feature.properties.time };
    } catch (error) { /* left out: shown as "not available" */ }
  }));
  return readings;
}
