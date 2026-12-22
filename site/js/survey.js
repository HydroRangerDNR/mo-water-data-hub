/*
  The Site survey tab: connects the form, the map, the analysis engine and
  the report. (This was app.js when the site was a single page.)

  Order of a site survey:
    1. Check the form (the site must be a Missouri latitude and longitude).
    2. Ask Python which data files are needed, and download them.
    3. Ask the live services for the river trace and current readings.
    4. Run query steps 1 to 8 in Python.
    5. Show the findings, the map and the full report, and keep a copy for
       the printable report page (report.html).

  The Python engine is started the first time this tab is opened, never
  before (see engine.js). One exception: when this browser tab already ran
  a survey (for example the visitor opened the printable report and came
  back), the tab shows that survey again from session storage, with the
  form filled in as it was, and starts Python only when a new survey is run.

  The address can carry a site to fill in, for example
  #/survey?lat=39.13274&lon=-94.43694. The survey still runs only when the
  visitor chooses "Run site survey".
*/
"use strict";

(function () {
  const SAMPLE_SITE = { lat: "39.13274", lon: "-94.43694" };
  // Must match GRID_LAYERS in analysis/query.py.
  const GRID_LAYERS = ["water_wells", "population_blocks", "karst"];
  // Missouri's extent, used to check typed coordinates.
  const MISSOURI = { south: 35.99, north: 40.62, west: -95.78, east: -89.09 };
  // Where the last finished survey is kept for this browser tab. The
  // printable report page (report.html) reads the same key.
  const LAST_REPORT_KEY = "wdh-last-report";

  let root = null;        // this tab's <section>
  let map = null;
  let siteLayer = null;
  let resultLayer = null;
  let lastReport = null;
  let picking = false;
  let ticks = null;       // the degree ticks on the map's frame

  // Every element of this tab is looked up inside its own section.
  const $ = (id) => root.querySelector(`#${id}`);

  // ---- The tab's contents -----------------------------------------------------------
  // The head is the same as every tab's (HubUI.headHtml): the title, a
  // serif subtitle ending with the date of the data the survey reads, and
  // the navy rule. The map's key comes from render.js, which takes its
  // symbols from mapview.js (which also draws them), so the two never differ.
  const TEMPLATE = `
    ${Hub.ui.headHtml({
      id: "survey",
      title: "Site survey",
      subtitle: "A report on the water near any point in Missouri, from data refreshed",
      aside: "The analysis runs in your browser. Only the site's location leaves it, sent to the public USGS and NOAA services that trace the river and read current flows.",
    })}

    <!-- The hero row, as on the data tabs: a column at the left with the
         form (first, so keyboard users reach it before the map), the
         findings and the map key, and the framed map at the right. The
         column scrolls on its own when it is longer than the map. -->
    <div class="hub-hero">
      <div class="hub-side">
        <!-- 1. The site form: every map action can also be done here. -->
        <section class="panel panel--form" aria-labelledby="form-title">
          <h3 id="form-title">Site</h3>
          <form id="site-form" novalidate>
            <div class="field-pair field-pair--coords">
              <div class="field">
                <label for="lat">Latitude</label>
                <input id="lat" name="lat" inputmode="decimal" autocomplete="off" aria-describedby="coord-help" required>
              </div>
              <div class="field">
                <label for="lon">Longitude</label>
                <input id="lon" name="lon" inputmode="decimal" autocomplete="off" aria-describedby="coord-help" required>
              </div>
            </div>
            <p id="coord-help" class="help">Decimal degrees, such as 39.13274 and -94.43694. You can paste both into Latitude.</p>
            <div class="button-row button-row--pair">
              <button type="button" id="pick" class="button button--secondary" aria-pressed="false">Place on map</button>
              <button type="button" id="use-center" class="button button--secondary">Use map center</button>
            </div>
            <p class="help"><button type="button" id="sample" class="link-button">Fill in the sample site (Missouri River near Sugar Creek)</button></p>

            <div class="field">
              <label for="gpd">Requested amount <span class="unit">(gallons per day, optional)</span></label>
              <input id="gpd" name="gpd" inputmode="numeric" autocomplete="off" value="1,000,000">
            </div>
            <div class="field-pair">
              <div class="field">
                <label for="radius">Search radius <span class="unit">(miles)</span></label>
                <input id="radius" name="radius" type="number" min="0.5" max="5" step="0.5" value="2" aria-describedby="radius-help">
                <p id="radius-help" class="help">0.5 to 5</p>
              </div>
              <div class="field">
                <label for="trace">River trace <span class="unit">(miles up and down)</span></label>
                <input id="trace" name="trace" type="number" min="5" max="100" step="5" value="30" aria-describedby="trace-help">
                <p id="trace-help" class="help">5 to 100</p>
              </div>
            </div>
            <button type="submit" id="run" class="button button--primary">Run site survey</button>
            <p id="form-error" class="message message--error" role="alert"></p>
          </form>
          <p id="engine-status" class="engine-status" role="status">Starting the analysis engine...</p>
        </section>

        <!-- 2. Findings at a glance (focus moves here when a survey ends). -->
        <section class="panel panel--findings" aria-labelledby="results" id="findings">
          <h3 id="results" tabindex="-1">Findings</h3>
          <div id="findings-body">
            <p class="empty-state">Place a site and choose <strong>Run site survey</strong>. You will get the river trace, what is within the radius, current flow and drought, and a full report you can save as a PDF.</p>
          </div>
        </section>

        <!-- 3. The map's key: what each symbol is, and how many the map shows. -->
        <section class="panel hub-keybox" aria-labelledby="survey-key-title">
          <h3 class="hub-panel-title" id="survey-key-title">Map key</h3>
          <div id="survey-key">${surveyKeyHtml(null)}</div>
        </section>
      </div>

      <!-- 4. The map, in the plate frame: a picture of the results.
           Everything on it is also in the tables. -->
      <section class="hub-mapbox" aria-labelledby="map-title">
        <h3 id="map-title" class="visually-hidden">Map</h3>
        <div class="hub-mapframe">
          <div id="map" class="map hub-map" role="region" aria-label="Map. Arrow keys pan, plus and minus zoom. Every feature on the map is also listed in the results tables."></div>
          <div class="hub-ticks" aria-hidden="true"></div>
        </div>
      </section>
    </div>

    <!-- 5. The full on-screen report. -->
    <section id="report" class="panel survey-report" aria-labelledby="report-title" hidden>
      <div class="report__head">
        <h3 id="report-title" tabindex="-1">Site report</h3>
        <div class="button-row">
          <a id="open-print" class="button button--primary" href="report.html">Open printable report (PDF)</a>
          <button type="button" id="download-csv" class="button button--secondary">Download tables (CSV)</button>
        </div>
      </div>
      <div id="report-body"></div>
    </section>`;

  // ---- Status messages ------------------------------------------------------------------
  function setStatus(text) { $("engine-status").textContent = text; }

  function showFormError(text, field) {
    $("form-error").textContent = text;
    for (const id of ["lat", "lon", "gpd", "radius", "trace"]) $(id).setAttribute("aria-invalid", String(id === field));
    if (field) $(field).focus();
  }

  function startEngine() {
    setStatus("Starting the analysis engine...");
    engine.load()
      .then(() => setStatus("Ready. The analysis runs in your browser."))
      .catch((error) => {
        console.error(error);
        setStatus("The analysis engine could not start in this browser. Try a current version of Edge, Chrome, Firefox or Safari.");
      });
  }

  // ---- Map -----------------------------------------------------------------------------
  function setUpMap() {
    // Quarter zoom steps and town names drawn above the symbols, as on the
    // other tabs' maps.
    map = Hub.makeMap($("map"), { zoomSnap: 0.25, zoomDelta: 0.5, basemapLabelsAbove: true });
    siteLayer = L.layerGroup().addTo(map);
    resultLayer = L.layerGroup().addTo(map);
    // Faint county lines (Field Edge gray), the state line and the degree
    // ticks on the frame, as on the data tabs.
    Hub.file("missouri_counties.geojson").then((counties) => {
      L.geoJSON(counties, { style: { color: Hub.ui.token("field", "#6B7787"), weight: 0.8, opacity: 0.6, fill: false }, interactive: false }).addTo(map);
    }).catch(() => {});
    Hub.ui.drawStateLine(map);
    ticks = Hub.ui.frameTicks(map, root.querySelector(".hub-ticks"));

    // "Place on map": the next map click sets the site.
    map.on("click", (event) => {
      if (!picking) return;
      fillSite(event.latlng.lat, event.latlng.lng);
      setPicking(false);
      $("run").focus();
    });
  }

  /* "Place on map": the next map click sets the site. Keyboard users can use
     "Use map center" or type the coordinates instead. */
  function setPicking(on) {
    picking = on;
    $("pick").setAttribute("aria-pressed", String(on));
    $("pick").textContent = on ? "Click the map to place the site" : "Place on map";
    $("map").classList.toggle("is-picking", on);
  }

  function fillSite(lat, lon) {
    $("lat").value = Number(lat).toFixed(5);
    $("lon").value = Number(lon).toFixed(5);
    drawSite(map, siteLayer, Number(lat), Number(lon));
    setStatus(`Site set to ${$("lat").value}, ${$("lon").value}.`);
  }

  /* A site passed in the address (#/survey?lat=...&lon=...) is filled in,
     once per address, so coming back to the tab never overwrites what the
     visitor has typed since. */
  let addressSite = "";
  function fillFromAddress(params) {
    const lat = Number(params && params.lat);
    const lon = Number(params && params.lon);
    if (!(lat >= MISSOURI.south && lat <= MISSOURI.north && lon >= MISSOURI.west && lon <= MISSOURI.east)) return;
    if (`${lat},${lon}` === addressSite) return;
    addressSite = `${lat},${lon}`;
    fillSite(lat, lon);
    map.setView([lat, lon], 10, { animate: false });
  }

  // ---- The form's buttons ---------------------------------------------------------------
  function wireForm() {
    $("pick").addEventListener("click", () => setPicking(!picking));

    /* "Use map center": a keyboard way to place the site with the map. */
    $("use-center").addEventListener("click", () => {
      const center = map.getCenter();
      fillSite(center.lat, center.lng);
    });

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

    $("site-form").addEventListener("submit", runSurvey);

    $("download-csv").addEventListener("click", () => {
      if (!lastReport) return;
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([reportCsv(lastReport)], { type: "text/csv" }));
      link.download = "site-report.csv";
      link.click();
      URL.revokeObjectURL(link.href);
    });
  }

  // ---- Run a survey ---------------------------------------------------------------------
  function readForm() {
    const number = (id) => Number(String($(id).value).replace(/,/g, "").trim());
    const lat = number("lat"), lon = number("lon");
    if (!$("lat").value.trim() || !(lat >= MISSOURI.south && lat <= MISSOURI.north)) return { error: "Enter a Missouri latitude between 35.99 and 40.62.", field: "lat" };
    if (!$("lon").value.trim() || !(lon >= MISSOURI.west && lon <= MISSOURI.east)) return { error: "Enter a Missouri longitude between -95.78 and -89.09 (negative means west).", field: "lon" };
    const gpdText = $("gpd").value.trim();
    const gpd = gpdText ? number("gpd") : null;
    if (gpdText && !(gpd >= 0)) return { error: "Enter the requested amount in gallons per day, or leave it blank.", field: "gpd" };
    const radius = number("radius");
    if (!(radius >= 0.5 && radius <= 5)) return { error: "Enter a search radius from 0.5 to 5 miles.", field: "radius" };
    const trace = number("trace");
    if (!(trace >= 5 && trace <= 100)) return { error: "Enter a river trace from 5 to 100 miles.", field: "trace" };
    return { lat, lon, gpd, radius_mi: radius, trace_mi: trace };
  }

  async function runSurvey(event) {
    event.preventDefault();
    const request = readForm();
    if (request.error) { showFormError(request.error, request.field); return; }
    showFormError("", null);
    drawSite(map, siteLayer, request.lat, request.lon);
    // Clear the previous site's results so they are never shown under a new site.
    resultLayer.clearLayers();
    $("report").hidden = true;
    $("survey-key").innerHTML = surveyKeyHtml(null);
    $("findings-body").innerHTML = '<p class="empty-state">Running the survey...</p>';
    $("run").disabled = true;
    try {
      setStatus("Starting the analysis engine...");
      await engine.load();
      setStatus("Downloading data for this site...");
      const indexes = {};
      for (const layer of GRID_LAYERS) indexes[layer] = await siteFile(`${layer}/index.json`).catch(() => ({}));
      const files = engine.filesNeeded(request.lat, request.lon, request.radius_mi, indexes);
      const data = await siteFiles(files);
      for (const layer of GRID_LAYERS) data[`${layer}/index.json`] = indexes[layer];

      setStatus("Tracing the river and reading live gages. This usually takes under a minute...");
      const nldi = await liveRiverTrace(request.lat, request.lon, engine.traceKm(request.trace_mi));
      const nwm = await liveModeledFlow(nldi.comid || nldi.comid_only);
      if (nwm) nldi.reach_name = nwm.reach_name;
      // Live readings only for active streamgages (the ones in the nightly gage file).
      const activeGages = new Set((data["streamgages.geojson"]?.features || [])
        .filter((f) => f.properties.active).map((f) => f.properties.id));
      const traceGageIds = [...(nldi.um_sites?.features || []), ...(nldi.dm_sites?.features || [])]
        .map((f) => f.properties.identifier).filter((id) => activeGages.has(id));
      const gageLatest = await liveGageReadings(traceGageIds);

      setStatus("Running the analysis...");
      const report = engine.runQuery(request, data, { nldi, nwm, gage_latest: gageLatest });
      if (!report.ok) {
        showFormError(report.problems.join(" "), "lat");
        $("findings-body").innerHTML = '<p class="empty-state">No results. Fix the site and run the survey again.</p>';
        setStatus("Ready.");
        return;
      }
      showReport(report);
      setStatus(`Survey finished: ${report.title}.`);
    } catch (error) {
      console.error(error);
      $("findings-body").innerHTML = '<p class="empty-state">No results. Something went wrong running the survey; please try again.</p>';
      setStatus("Something went wrong running the survey. Please try again.");
    } finally {
      $("run").disabled = false;
    }
  }

  // ---- Show the results -------------------------------------------------------------------
  /* Show a finished survey. restored: it is the last survey of this browser
     tab, shown again when the tab is built (it is already in session
     storage, and the shell decides where focus goes). */
  function showReport(report, { restored = false } = {}) {
    lastReport = report;
    if (!restored) {
      try {
        sessionStorage.setItem(LAST_REPORT_KEY, JSON.stringify(report));  // for the printable report page
      } catch (error) {
        console.warn("Could not keep the report for the printable page:", error);
      }
    }
    siteLayer.clearLayers();
    drawResults(map, resultLayer, report.map);

    const found = report.sections.find((s) => s.id === "search").tables.find((t) => t.id === "found");
    $("findings-body").innerHTML = `
      <p class="findings-title">${escapeHtml(report.title)}</p>
      ${headlineHtml(report)}
      ${tableHtml(found, "findings-table-")}
      <p><a href="#report-title">Read the full report</a></p>`;
    // The map key counts what this survey drew (same rows as before, so
    // the panel keeps its height).
    $("survey-key").innerHTML = surveyKeyHtml(report);
    // Report sections sit under the "Site report" heading (h3), so they are h4.
    $("report-body").innerHTML = reportHtml(report, 4);
    $("report").hidden = false;
    // Move focus to the results, unless the visitor has gone to another tab meanwhile.
    if (!restored && !root.hidden) $("results").focus();
  }

  /* The last survey run in this browser tab, or null. Anything that does not
     look like a finished report (an older format, a damaged copy) is ignored. */
  function savedReport() {
    try {
      const report = JSON.parse(sessionStorage.getItem(LAST_REPORT_KEY) || "null");
      const ok = report && report.ok && report.request && Array.isArray(report.sections) && report.map && Array.isArray(report.headline);
      return ok ? report : null;
    } catch (error) {
      return null;
    }
  }

  /* Put a report's settings back in the form, so "Run site survey" repeats it. */
  function fillForm(request) {
    $("lat").value = Number(request.lat).toFixed(5);
    $("lon").value = Number(request.lon).toFixed(5);
    $("gpd").value = request.gpd === null || request.gpd === undefined ? "" : Number(request.gpd).toLocaleString("en-US");
    $("radius").value = String(request.radius_mi);
    $("trace").value = String(request.trace_mi);
  }

  /* Show the last survey of this browser tab again. Returns true if there was one.
     Python is not started: the saved report needs no analysis, and the
     engine starts when the visitor runs a new survey (runSurvey loads it). */
  function restoreLastReport() {
    const report = savedReport();
    if (!report) return false;
    try {
      fillForm(report.request);
      showReport(report, { restored: true });
    } catch (error) {
      console.warn("Could not show the last survey again:", error);
      resultLayer.clearLayers();
      $("report").hidden = true;
      return false;
    }
    setStatus("Showing your last survey from this browser tab. The analysis engine starts when you run a new survey.");
    return true;
  }

  // ---- The view, as the shell expects it (docs/FRONTEND.md) ---------------------------------
  Hub.views.survey = {
    id: "survey",
    label: "Site survey",
    mount(container, params) {
      root = container;
      root.innerHTML = TEMPLATE;
      // The subtitle's date: the day of the last nightly data refresh, in
      // Missouri's time zone (the survey reads the files that refresh saved).
      Hub.file("manifest.json")
        .then((manifest) => {
          const when = new Date((manifest && manifest.refreshed_utc) || "");
          Hub.ui.fillHeadDate(root, "survey", Number.isNaN(when.getTime()) ? null
            : when.toLocaleDateString("en-CA", { timeZone: "America/Chicago" }));
        })
        .catch(() => Hub.ui.fillHeadDate(root, "survey", null));
      setUpMap();
      wireForm();
      if (!restoreLastReport()) startEngine();
      fillFromAddress(params);
    },
    update(params) {
      fillFromAddress(params);
    },
    shown() {
      // The map may have been resized while this tab was hidden.
      if (map) map.invalidateSize({ animate: false });
      if (ticks) ticks.draw();
    },
  };
})();
