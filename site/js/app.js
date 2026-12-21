/*
  The query page: connects the form, the map, the analysis engine and the report.

  Order of a site survey:
    1. Check the form (the site must be a Missouri latitude and longitude).
    2. Ask Python which data files are needed, and download them.
    3. Ask the live services for the river trace and current readings.
    4. Run query steps 1 to 8 in Python.
    5. Show the findings, the map and the full report, and keep a copy for
       the printable report page (report.html).
*/
"use strict";

const SAMPLE_SITE = { lat: "39.13274", lon: "-94.43694" };
// Must match GRID_LAYERS in analysis/query.py.
const GRID_LAYERS = ["water_wells", "population_blocks", "karst"];
const $ = (id) => document.getElementById(id);

let lastReport = null;
let picking = false;

// ---- Map --------------------------------------------------------------------
const map = makeMap("map");
const siteLayer = L.layerGroup().addTo(map);
const resultLayer = L.layerGroup().addTo(map);

fetch("data/missouri_counties.geojson").then((r) => r.json()).then((counties) => {
  L.geoJSON(counties, { style: { color: "#8A97A8", weight: 1, fill: false }, interactive: false }).addTo(map);
}).catch(() => {});

/* "Place on map": the next map click sets the site. Keyboard users can use
   "Use map center" or type the coordinates instead. */
function setPicking(on) {
  picking = on;
  $("pick").setAttribute("aria-pressed", String(on));
  $("pick").textContent = on ? "Click the map to place the site" : "Place on map";
  $("map").classList.toggle("is-picking", on);
}
$("pick").addEventListener("click", () => setPicking(!picking));
map.on("click", (event) => {
  if (!picking) return;
  fillSite(event.latlng.lat, event.latlng.lng);
  setPicking(false);
  $("run").focus();
});

/* "Use map center": a keyboard way to place the site with the map. */
$("use-center").addEventListener("click", () => {
  const center = map.getCenter();
  fillSite(center.lat, center.lng);
});

function fillSite(lat, lon) {
  $("lat").value = Number(lat).toFixed(5);
  $("lon").value = Number(lon).toFixed(5);
  drawSite(map, siteLayer, Number(lat), Number(lon));
  announce(`Site set to ${$("lat").value}, ${$("lon").value}.`);
}

$("sample").addEventListener("click", () => {
  fillSite(SAMPLE_SITE.lat, SAMPLE_SITE.lon);
  $("gpd").value = "1,000,000"; $("radius").value = "2"; $("trace").value = "30";
  map.setView([Number(SAMPLE_SITE.lat), Number(SAMPLE_SITE.lon)], 10, { animate: false });
});

// Pasting "39.13274, -94.43694" into Latitude fills both boxes.
$("lat").addEventListener("paste", (event) => {
  const parts = (event.clipboardData.getData("text") || "").split(/[\s,;]+/).filter(Boolean);
  if (parts.length === 2 && parts.every((p) => /^[-+]?\d+(\.\d+)?$/.test(p))) {
    event.preventDefault();
    $("lat").value = parts[0]; $("lon").value = parts[1];
  }
});

// ---- Status messages ----------------------------------------------------------
function announce(text) { $("engine-status").textContent = text; }
function showFormError(text, field) {
  $("form-error").textContent = text;
  for (const id of ["lat", "lon", "gpd", "radius", "trace"]) $(id).setAttribute("aria-invalid", String(id === field));
  if (field) $(field).focus();
}

engine.ready
  .then(() => announce("Ready. The analysis runs in your browser."))
  .catch(() => announce("The analysis engine could not start in this browser. Try a current version of Edge, Chrome, Firefox or Safari."));

fetch("data/manifest.json", { cache: "no-store" }).then((r) => r.json()).then((manifest) => {
  $("data-status").textContent = `Data last refreshed ${formatTime(manifest.refreshed_utc)}.`;
}).catch(() => { $("data-status").textContent = "Data refresh date: not available."; });

// ---- Run a survey ----------------------------------------------------------------
function readForm() {
  const number = (id) => Number(String($(id).value).replace(/,/g, "").trim());
  const lat = number("lat"), lon = number("lon");
  if (!$("lat").value.trim() || !(lat >= 35.99 && lat <= 40.62)) return { error: "Enter a Missouri latitude between 35.99 and 40.62.", field: "lat" };
  if (!$("lon").value.trim() || !(lon >= -95.78 && lon <= -89.09)) return { error: "Enter a Missouri longitude between -95.78 and -89.09 (negative means west).", field: "lon" };
  const gpdText = $("gpd").value.trim();
  const gpd = gpdText ? number("gpd") : null;
  if (gpdText && !(gpd >= 0)) return { error: "Enter the requested amount in gallons per day, or leave it blank.", field: "gpd" };
  const radius = number("radius");
  if (!(radius >= 0.5 && radius <= 5)) return { error: "Enter a search radius from 0.5 to 5 miles.", field: "radius" };
  const trace = number("trace");
  if (!(trace >= 5 && trace <= 100)) return { error: "Enter a river trace from 5 to 100 miles.", field: "trace" };
  return { lat, lon, gpd, radius_mi: radius, trace_mi: trace };
}

$("site-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const request = readForm();
  if (request.error) { showFormError(request.error, request.field); return; }
  showFormError("", null);
  drawSite(map, siteLayer, request.lat, request.lon);
  // Clear the previous site's results so they are never shown under a new site.
  resultLayer.clearLayers();
  $("report").hidden = true;
  $("findings-body").innerHTML = '<p class="empty-state">Running the survey...</p>';
  $("run").disabled = true;
  try {
    announce("Starting the analysis engine...");
    await engine.ready;
    announce("Downloading data for this site...");
    const indexes = {};
    for (const layer of GRID_LAYERS) indexes[layer] = await siteFile(`${layer}/index.json`).catch(() => ({}));
    const files = engine.filesNeeded(request.lat, request.lon, request.radius_mi, indexes);
    const data = await siteFiles(files);
    for (const layer of GRID_LAYERS) data[`${layer}/index.json`] = indexes[layer];

    announce("Tracing the river and reading live gages. This usually takes under a minute...");
    const nldi = await liveRiverTrace(request.lat, request.lon, engine.traceKm(request.trace_mi));
    const nwm = await liveModeledFlow(nldi.comid || nldi.comid_only);
    if (nwm) nldi.reach_name = nwm.reach_name;
    // Live readings only for active streamgages (the ones in the nightly gage file).
    const activeGages = new Set((data["streamgages.geojson"]?.features || [])
      .filter((f) => f.properties.active).map((f) => f.properties.id));
    const traceGageIds = [...(nldi.um_sites?.features || []), ...(nldi.dm_sites?.features || [])]
      .map((f) => f.properties.identifier).filter((id) => activeGages.has(id));
    const gageLatest = await liveGageReadings(traceGageIds);

    announce("Running the analysis...");
    const report = engine.runQuery(request, data, { nldi, nwm, gage_latest: gageLatest });
    if (!report.ok) {
      showFormError(report.problems.join(" "), "lat");
      $("findings-body").innerHTML = '<p class="empty-state">No results. Fix the site and run the survey again.</p>';
      announce("Ready.");
      return;
    }
    showReport(report);
    announce(`Survey finished: ${report.title}.`);
  } catch (error) {
    console.error(error);
    announce("Something went wrong running the survey. Please try again.");
  } finally {
    $("run").disabled = false;
  }
});

// ---- Show the results ------------------------------------------------------------------
function showReport(report) {
  lastReport = report;
  try {
    sessionStorage.setItem("wdh-last-report", JSON.stringify(report));  // for the printable report page
  } catch (error) {
    console.warn("Could not keep the report for the printable page:", error);
  }
  siteLayer.clearLayers();
  drawResults(map, resultLayer, report.map);

  const found = report.sections.find((s) => s.id === "search").tables.find((t) => t.id === "found");
  $("findings-body").innerHTML = `
    <p class="findings-title">${escapeHtml(report.title)}</p>
    ${headlineHtml(report)}
    ${tableHtml(found, "findings-table-")}
    <p><a href="#report">Read the full report</a></p>`;
  $("report-body").innerHTML = reportHtml(report, 3);
  $("report").hidden = false;
  $("results").focus();
}

$("download-csv").addEventListener("click", () => {
  if (!lastReport) return;
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([reportCsv(lastReport)], { type: "text/csv" }));
  link.download = "site-report.csv";
  link.click();
  URL.revokeObjectURL(link.href);
});

// Marks the page as loaded, for the automated accessibility scan.
const readyMarker = document.createElement("span");
readyMarker.id = "app-ready";
readyMarker.hidden = true;
document.body.appendChild(readyMarker);
