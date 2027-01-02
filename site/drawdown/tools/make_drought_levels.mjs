#!/usr/bin/env node
// Makes data/drought/levels.json, the small file engine/drought.js reads when Drawdown runs:
//   wells      drought and median depth to water for each observation well in data/normal/ (from its monthly averages)
//   pump_rule  how deep the pump sits in Missouri's public drinking water wells, as a share of the water column
//
// Two steps, run from the app folder (site/drawdown):
//   node tools/make_drought_levels.mjs get  <download folder>   asks MoDNR for the public drinking water well records (kept; asked once)
//   node tools/make_drought_levels.mjs pack <download folder>   writes data/drought/levels.json from data/normal/ and the kept download
//
// Sources:
//   data/normal/ (tools/make_normal.py): USGS Water Data for the Nation, daily depth to water (parameter 72019), wells of
//     USGS and the Missouri Geological Survey.
//   MoDNR GIS, "Active & Emergency Wells Within Active Public Drinking Water Systems (PWS)",
//     https://gis.dnr.mo.gov/host/rest/services/water/PubDrinkingWaterWells_SWA/MapServer/0 (the DNR county workbook's
//     data source D02). Only five numbers per well are asked for (depth, casing, static level, pump depth, material); no
//     names, systems or places.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { observationLevels, percentileInc, DROUGHT_PERCENTILE, LEVEL_YEARS, LEAST_MONTHS, OBS_NEAR_MI } from "../engine/drought.js";

const APP = new URL("../", import.meta.url).pathname;
const PWS_LAYER = "https://gis.dnr.mo.gov/host/rest/services/water/PubDrinkingWaterWells_SWA/MapServer/0";
const PWS_FIELDS = ["OBJECTID", "TOTDEPTH", "CASEDEPTH", "STATICLEVE", "PUMPDEPTH", "MATERIAL"];
const DOWNLOAD = "pws_pump_records.json";
const PAGE = 1000;                                   // records per request; the service pages past its own limit
const COLUMN_EDGES = [0, 100, 200, 400, 800, null];  // feet of water standing in the well (depth minus static level); null = no top
const MATERIALS = ["Consolidated", "Unconsolidated"]; // drilled wells in rock, and screened wells in sand and gravel. Mine shafts and blanks are left out
const USGS_CLASSES = "https://www.usgs.gov/apps/ngwmn/provider/statistics-methods/";

// ---- step 1: get ------------------------------------------------------------------------------------------------

/** Every public drinking water well record, five numbers each, following the service's pages. */
async function getPws(folder) {
  mkdirSync(folder, { recursive: true });
  const file = `${folder}/${DOWNLOAD}`;
  if (existsSync(file)) { console.log("kept download already there:", file); return; }
  const records = [];
  for (let offset = 0; ; offset += PAGE) {
    const query = new URLSearchParams({ where: "1=1", outFields: PWS_FIELDS.join(","), returnGeometry: "false", orderByFields: "OBJECTID", resultOffset: offset, resultRecordCount: PAGE, f: "json" });
    const reply = await fetch(`${PWS_LAYER}/query?${query}`, { headers: { "User-Agent": "water-level-reader" } });
    if (!reply.ok) throw new Error(`MoDNR answered ${reply.status} for records from ${offset}`);
    const page = await reply.json();
    if (page.error) throw new Error(`MoDNR said: ${JSON.stringify(page.error)}`);
    const rows = (page.features ?? []).map((f) => PWS_FIELDS.map((k) => f.attributes[k]));
    records.push(...rows); console.log(offset, rows.length);
    if (!rows.length) break;
  }
  writeFileSync(file, JSON.stringify({ read_on: new Date().toISOString().slice(0, 10), layer: PWS_LAYER, fields: PWS_FIELDS, records }));
  console.log(records.length, "records kept in", file);
}

// ---- step 2: pack -----------------------------------------------------------------------------------------------

/**
 * The pump-depth rule from public drinking water well records ([objectid, depth, casing, static, pump, material] rows).
 * share = (pump depth - static level) / (well depth - static level), the share of the water column above the pump.
 * The median share is kept for each size of water column. -9999 is the layer's blank; zero or negative depths are blanks too.
 * checked: how far each rule misses the real water above the pump, as a median share of it, on wells that also have a casing depth.
 */
export function pumpRuleFrom(records) {
  const left_out = {}, used = [], leave = (why) => { left_out[why] = (left_out[why] ?? 0) + 1; };
  for (const [, depth, casing, stat, pump, material] of records) {
    if (!MATERIALS.includes(material)) { leave(material === "Mine Shaft" ? "mine_shaft" : "material_not_given"); continue; }
    if (!(depth > 0)) { leave("no_well_depth"); continue; }
    if (!(pump > 0)) { leave("no_pump_depth"); continue; }
    if (!(stat > 0)) { leave("static_level_blank_zero_or_negative"); continue; }
    if (stat >= depth) { leave("static_level_at_or_below_the_bottom"); continue; }
    if (pump > depth) { leave("pump_below_the_bottom"); continue; }
    if (pump <= stat) { leave("pump_at_or_above_the_static_level"); continue; }
    used.push({ depth, casing: casing > 0 && casing < depth ? casing : null, stat, pump, material, col: depth - stat, share: (pump - stat) / (depth - stat) });
  }
  const inBin = (w, from, to) => w.col >= from && (to === null || w.col < to), round = (x, n = 2) => Math.round(x * 10 ** n) / 10 ** n;
  const bins = COLUMN_EDGES.slice(0, -1).map((from_ft, i) => {
    const to_ft = COLUMN_EDGES[i + 1], shares = used.filter((w) => inBin(w, from_ft, to_ft)).map((w) => w.share);
    return { from_ft, to_ft, wells: shares.length, share: round(percentileInc(shares, 50)), share_p25: round(percentileInc(shares, 25)), share_p75: round(percentileInc(shares, 75)) };
  });
  if (bins.some((b) => b.wells < 20)) throw new Error(`a water-column row has under 20 wells: ${JSON.stringify(bins)}`);
  // The check. The casing rule gets its own median share for rock and for sand, since casing means different things in each.
  const cased = used.filter((w) => w.casing !== null), shareFor = (w) => bins.find((b) => inBin(w, b.from_ft, b.to_ft)).share;
  const casingShare = Object.fromEntries(MATERIALS.map((m) => [m, percentileInc(cased.filter((w) => w.material === m).map((w) => (w.pump - w.casing) / (w.depth - w.casing)), 50)]));
  const miss = (estimate) => Math.round(100 * percentileInc(cased.map((w) => Math.abs(estimate(w) - w.pump) / (w.pump - w.stat)), 50));
  return {
    source: "Missouri Department of Natural Resources GIS, Active & Emergency Wells Within Active Public Drinking Water Systems (PWS): total well depth (TOTDEPTH), static water level depth (STATICLEVE) and pump depth (PUMPDEPTH)",
    link: PWS_LAYER, records_read: records.length, records_used: used.length, left_out,
    measure: "share of the water column above the pump: (pump depth - static level) / (well depth - static level); the median for each size of water column (well depth - static level, feet)",
    bins,
    checked: { wells: cased.length, measure: "median miss in the water above the pump, as a percent of the real water above the pump, on wells with a casing depth too",
      water_column_rule: { median_miss_pct: miss((w) => w.stat + shareFor(w) * w.col) },
      casing_rule: { median_miss_pct: miss((w) => w.casing + casingShare[w.material] * (w.depth - w.casing)), share_by_material: Object.fromEntries(Object.entries(casingShare).map(([k, v]) => [k, round(v)])),
        rule: "pump depth = casing depth + share x (well depth - casing depth), the median share for rock (Consolidated) and for sand (Unconsolidated)" } }
  };
}

/** Drought and median levels for every observation well in data/normal/, and the wells left out with the reason. */
export function droughtWells(index, readWell) {
  const wells = [], left_out = [];
  for (const w of index.wells) {
    const got = observationLevels(readWell(w.id));
    if (got.why) { left_out.push({ id: w.id, name: w.name, why: got.why }); continue; }
    wells.push({ id: w.id, name: w.name, state: w.state, county: w.county, lat: w.lat, lon: w.lon, group: w.group, north: w.north,
      percentile: got.percentile, drought_ft: got.drought_ft, median_ft: got.median_ft, shift_ft: got.shift_ft, months: got.months, from: got.from, to: got.to,
      trend_ft_a_year: w.trend ? w.trend.ft_a_year : null });
  }
  return { wells, left_out };
}

/** JSON with one observation well per line, so a reviewer can read and diff it. */
function writeLevels(path, levels) {
  const { wells, ...rest } = levels, head = JSON.stringify(rest, null, 1);
  writeFileSync(path, `${head.slice(0, -2)},\n "wells": [\n${wells.map((w) => `  ${JSON.stringify(w)}`).join(",\n")}\n ]\n}\n`);
  JSON.parse(readFileSync(path, "utf8"));                       // fails here, not in the browser, if the hand-joined text is not JSON
}

function pack(folder) {
  const download = JSON.parse(readFileSync(`${folder}/${DOWNLOAD}`, "utf8"));
  const index = JSON.parse(readFileSync(`${APP}data/normal/index.json`, "utf8"));
  const { wells, left_out } = droughtWells(index, (id) => JSON.parse(readFileSync(`${APP}data/normal/${id}.json`, "utf8")));
  const levels = {
    made: new Date().toISOString().slice(0, 10), made_by: "tools/make_drought_levels.mjs",
    about: "Drought water levels for the drawdown tool's comparison with the water above the pump in each neighboring well (engine/drought.js). Depths are feet from the ground down to the water; a bigger number is lower water.",
    drought: { percentile: DROUGHT_PERCENTILE, years: LEVEL_YEARS, least_months: LEAST_MONTHS, near_mi: OBS_NEAR_MI,
      values: `monthly average depth to water, the last ${LEVEL_YEARS} years of each record counted back from its newest month`,
      rule: `drought_ft = ${DROUGHT_PERCENTILE}th percentile, median_ft = 50th percentile (Excel PERCENTILE.INC), shift_ft = drought_ft - median_ft`,
      classes: "USGS calls a water level below its 10th percentile (here, a depth to water beyond its 90th percentile) much below normal", classes_link: USGS_CLASSES,
      source: index.source, link: index.link, normal_made: index.made, newest_reading: index.newest_reading, wells_read: index.wells.length, wells_used: wells.length, left_out },
    pump_rule: { read_on: download.read_on, ...pumpRuleFrom(download.records) },
    wells
  };
  mkdirSync(`${APP}data/drought`, { recursive: true });
  writeLevels(`${APP}data/drought/levels.json`, levels);
  console.log(JSON.stringify({ wells: wells.length, left_out: left_out.length, pump_rule: { records_used: levels.pump_rule.records_used, bins: levels.pump_rule.bins, checked: levels.pump_rule.checked } }, null, 1));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [step, folder] = process.argv.slice(2);
  if (!["get", "pack"].includes(step) || !folder) { console.error("usage: node tools/make_drought_levels.mjs get|pack <download folder>"); process.exit(2); }
  if (step === "get") await getPws(folder); else pack(folder);
}
