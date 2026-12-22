/*
  The Site survey tab: connects the scenario form, the map, the analysis
  engine, the report and the saved surveys. (This was app.js when the site
  was a single page.)

  What the survey is for: it gathers the public facts that bear on the
  questions in § 640.406 RSMo (the Water Preservation Act, 2025) for a
  scenario someone describes: where water would be withdrawn, where it
  would be used, how much and when. It never decides a permit, and nothing
  in it rates the scenario.

  Order of a site survey:
    1. Check the form ("Describe the scenario"): the main withdrawal point
       must be a Missouri latitude and longitude; up to 4 more withdrawal
       points (also in Missouri), an optional end use (anywhere), the
       amount, months, source and transport as described, the search
       settings, and the opt-in drawdown screening.
    2. Ask Python which data files are needed, and download them.
    3. Ask the live services for the river trace and current readings, then
       download the daily flow histories of the gages on the trace.
    4. Run the survey in Python.
    5. Show the findings, the map and the full report (arranged by review
       question, js/render.js), and keep a copy for the printable report
       page (report.html) and for "Save this survey".

  Saved surveys (js/reviews.js, window.HubReviews): "Save this survey"
  downloads a small file (the scenario as entered, the data dates and key
  facts); "Open a saved survey" reads such a file, puts its scenario back
  in the form, runs it again on today's data and shows "What changed since
  this survey was saved". A list of recent surveys is kept in this browser.
  Nothing leaves the device.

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
  // Missouri's extent, used to check typed coordinates (the engine then
  // checks each withdrawal point against the state line itself).
  const MISSOURI = { south: 35.99, north: 40.62, west: -95.78, east: -89.09 };
  // How many withdrawal points may be added after the main one.
  const MAX_EXTRA_POINTS = 4;
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  // Where the last finished survey is kept for this browser tab. The
  // printable report page (report.html) reads the same key.
  const LAST_REPORT_KEY = "wdh-last-report";

  let root = null;        // this tab's <section>
  let map = null;
  let bandLayer = null;   // the 30-mile band on each side of the state line
  let siteLayer = null;   // the points being placed, before a survey runs
  let resultLayer = null; // a finished survey's map layers
  let lastReport = null;
  let picking = null;     // which point the next map click places: "main", "end" or "extra-<n>"
  let ticks = null;       // the degree ticks on the map's frame
  let extras = [];        // the other withdrawal points, as typed: [{ lat, lon }]
  let reviewsPanel = null;
  let appVersion = "not available";

  // Every element of this tab is looked up inside its own section.
  const $ = (id) => root.querySelector(`#${id}`);

  // ---- The tab's contents -----------------------------------------------------------
  // The head is the same as every tab's (HubUI.headHtml): the title, a
  // serif subtitle ending with the date of the data the survey reads, and
  // the navy rule. The map's key comes from render.js, which takes its
  // symbols from mapview.js (which also draws them), so the two never differ.
  const monthBoxes = MONTHS.map((name, i) => `
            <div class="month-check"><input type="checkbox" id="month-${i + 1}" name="months" value="${i + 1}" checked><label for="month-${i + 1}"><span aria-hidden="true">${name.slice(0, 3)}</span><span class="visually-hidden">${name}</span></label></div>`).join("");

  const TEMPLATE = `
    ${Hub.ui.headHtml({
      id: "survey",
      title: "Site survey",
      subtitle: "Public facts near a point in Missouri that bear on § 640.406 RSMo, from data refreshed",
      aside: "The survey gathers public facts that bear on the questions in § 640.406 RSMo (the Water Preservation Act, 2025). It never decides a permit and rates nothing. The analysis runs in your browser; only the main withdrawal point's location leaves it, sent to the public USGS and NOAA services that trace the river and read current flows.",
    })}

    <!-- The hero row, as on the data tabs: a column at the left with the
         form (first, so keyboard users reach it before the map), the facts
         at a glance and the map key, and the framed map at the right. The
         page scrolls as one (the column has no scroll box of its own); on
         wide screens the map stays in view beside the column. -->
    <div class="hub-hero">
      <div class="hub-side">
        <!-- 1. Describe the scenario: every map action can also be done here.
             After a survey runs, the form folds into a short "Scenario, as
             entered" summary with an Edit button, so the results lead the column. -->
        <section class="panel panel--form" aria-labelledby="form-title">
          <h3 id="form-title" tabindex="-1">Describe the scenario</h3>
          <!-- Open a saved survey: the file field (js/reviews.js puts it here). -->
          <div id="open-saved" class="open-saved"></div>
          <div id="scenario-summary" class="scenario-summary" hidden>
            <dl id="scenario-summary-list" class="scenario-summary__list"></dl>
            <button type="button" id="edit-scenario" class="button button--secondary">Edit the scenario</button>
          </div>
          <div id="scenario-edit">
          <p class="help form-intro">Enter the scenario as it is described. Only the main withdrawal point is needed; everything else is optional.</p>
          <form id="site-form" novalidate>
            <fieldset class="form-group" id="main-point">
              <legend>Main withdrawal point</legend>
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
            </fieldset>

            <fieldset class="form-group" id="more-points">
              <legend>Other withdrawal points <span class="unit">(optional, up to ${MAX_EXTRA_POINTS})</span></legend>
              <p class="help" id="more-help">Each must be in Missouri. The survey checks each one's distance from the state line and its county.</p>
              <ol id="extra-list" class="point-list"></ol>
              <button type="button" id="add-point" class="button button--secondary button--wide">Add another withdrawal point</button>
            </fieldset>

            <fieldset class="form-group" id="end-use">
              <legend>End use <span class="unit">(optional; may be outside Missouri)</span></legend>
              <div class="field-pair field-pair--coords">
                <div class="field">
                  <label for="end-lat">Latitude</label>
                  <input id="end-lat" name="end-lat" inputmode="decimal" autocomplete="off" aria-describedby="end-help">
                </div>
                <div class="field">
                  <label for="end-lon">Longitude</label>
                  <input id="end-lon" name="end-lon" inputmode="decimal" autocomplete="off" aria-describedby="end-help">
                </div>
              </div>
              <p id="end-help" class="help">Where the water would be used, as described. Enter both or leave both blank.</p>
              <div class="button-row button-row--pair">
                <button type="button" id="end-pick" class="button button--secondary" aria-pressed="false">Place on map</button>
                <button type="button" id="end-clear" class="button button--secondary">Clear end use</button>
              </div>
              <div class="field">
                <label for="end-desc">End use, as described <span class="unit">(optional)</span></label>
                <input id="end-desc" name="end-desc" maxlength="300" autocomplete="off" aria-describedby="end-desc-help">
                <p id="end-desc-help" class="help">A few words, up to 300 characters. Shown as entered.</p>
              </div>
            </fieldset>

            <fieldset class="form-group">
              <legend>Amount and timing</legend>
              <div class="field">
                <label for="gpd">Amount to compare <span class="unit">(gallons per day, optional)</span></label>
                <input id="gpd" name="gpd" inputmode="numeric" autocomplete="off" value="1,000,000" aria-describedby="gpd-help">
                <p id="gpd-help" class="help">Compared with river flows and used for the drawdown screening.</p>
              </div>
              <div class="field">
                <label for="peak">Peak rate <span class="unit">(gallons per minute, optional)</span></label>
                <input id="peak" name="peak" inputmode="numeric" autocomplete="off">
              </div>
              <fieldset class="months" aria-describedby="months-help">
                <legend>Months of use</legend>
                <div class="month-grid">${monthBoxes}
                </div>
                <p id="months-help" class="help">All months unless you clear some. <button type="button" id="months-all" class="link-button">Choose all months</button></p>
              </fieldset>
            </fieldset>

            <fieldset class="form-group">
              <legend>Source and transport, as described</legend>
              <div class="field-pair">
                <div class="field">
                  <label for="source-type">Source</label>
                  <select id="source-type" name="source-type">
                    <option value="not stated">Not stated</option>
                    <option value="surface">Surface water</option>
                    <option value="groundwater">Groundwater</option>
                    <option value="both">Both</option>
                  </select>
                </div>
                <div class="field">
                  <label for="transport">Transport</label>
                  <select id="transport" name="transport">
                    <option value="not stated">Not stated</option>
                    <option value="pipeline">Pipeline</option>
                    <option value="other">Other</option>
                  </select>
                </div>
              </div>
              <p class="help">Reported as entered; the survey does not check them.</p>
            </fieldset>

            <fieldset class="form-group">
              <legend>Search area</legend>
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
            </fieldset>

            <div class="opt-in">
              <input type="checkbox" id="drawdown" name="drawdown" aria-describedby="drawdown-help">
              <label for="drawdown">Include screening estimate of well drawdown (assumed aquifer values)</label>
              <p id="drawdown-help" class="help">Off unless chosen. A screening estimate with assumed aquifer values, not a finding; available where the main point is in mapped Missouri River alluvium.</p>
            </div>

            <button type="submit" id="run" class="button button--primary">Run site survey</button>
            <p id="form-error" class="message message--error" role="alert"></p>
          </form>
          </div>
          <p id="engine-status" class="engine-status" role="status">Starting the analysis engine...</p>
        </section>

        <!-- 2. Facts at a glance (focus moves here when a survey ends). -->
        <section class="panel panel--findings" aria-labelledby="results" id="findings">
          <h3 id="results" tabindex="-1">Facts at a glance</h3>
          <div id="findings-body">
            <p class="empty-state">Describe the scenario and choose <strong>Run site survey</strong>. You will get the border and county facts, the river and its flows, wells by distance, drought, existing uses and the facts filed by item of § 640.406, and a full report you can save as a PDF.</p>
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

    <!-- 5. Saved surveys: save, open a saved survey, and the recent list.
         Filled in by HubReviews.panel (js/reviews.js). -->
    <section id="saved-surveys" class="panel survey-saved" aria-label="Saved surveys"></section>

    <!-- 6. The full on-screen report, by review question. -->
    <section id="report" class="panel survey-report" aria-labelledby="report-title" hidden>
      <div class="report__head">
        <h3 id="report-title" tabindex="-1">Site report</h3>
        <div class="button-row">
          <a id="open-print" class="button button--primary" href="report.html">Open printable report (PDF)</a>
          <button type="button" id="download-csv" class="button button--secondary">Download tables (CSV)</button>
        </div>
      </div>
      <p class="report__lede">Public facts that bear on the questions in § 640.406 RSMo, with their sources and dates. The survey describes; it does not decide a permit or rate the scenario.</p>
      <div id="report-body"></div>
    </section>`;

  // ---- Status messages ------------------------------------------------------------------
  function setStatus(text) { $("engine-status").textContent = text; }

  // Every input the form can flag as wrong.
  function formFields() {
    return [...root.querySelectorAll("#site-form input, #site-form select")];
  }

  /* Show a problem under the Run button (announced at once: role="alert"),
     mark the field it is about and move focus there. */
  function showFormError(text, field) {
    $("form-error").textContent = text;
    for (const input of formFields()) {
      if (input.type === "checkbox") continue;
      input.setAttribute("aria-invalid", String(input.id === field));
    }
    if (field && $(field)) $(field).focus();
  }

  /* Start the Python engine in the background and say in the status line when it is ready (or that
     it could not start). */
  function startEngine() {
    setStatus("Starting the analysis engine...");
    engine.load()
      .then(() => setStatus("Ready. The analysis runs in your browser."))
      .catch((error) => {
        console.error(error);
        setStatus("The analysis engine could not start in this browser. Try a current version of Edge, Chrome, Firefox or Safari.");
      });
  }

  /* The published version of the app (the commit id stamped into sw.js),
     kept in saved surveys. "dev" on a copy that was not published; "not
     available" when it cannot be read (for example offline). */
  async function readAppVersion() {
    try {
      const text = await (await fetch("sw.js", { cache: "no-store" })).text();
      const m = /const APP_VERSION = "([^"]+)";/.exec(text);
      if (m) appVersion = m[1];
    } catch (error) { /* stays "not available" */ }
  }

  // ---- Map -----------------------------------------------------------------------------
  function setUpMap() {
    // Quarter zoom steps and town names drawn above the symbols, as on the
    // other tabs' maps.
    map = Hub.makeMap($("map"), { zoomSnap: 0.25, zoomDelta: 0.5, basemapLabelsAbove: true });
    bandLayer = L.layerGroup().addTo(map);
    siteLayer = L.layerGroup().addTo(map);
    resultLayer = L.layerGroup().addTo(map);
    // Faint county lines (Field Edge gray), the state line and the degree
    // ticks on the frame, as on the data tabs.
    Hub.file("missouri_counties.geojson").then((counties) => {
      L.geoJSON(counties, { style: { color: Hub.ui.token("field", "#6B7787"), weight: 0.8, opacity: 0.6, fill: false }, interactive: false }).addTo(map);
    }).catch(() => {});
    Hub.ui.drawStateLine(map);
    // The band 30 miles wide on each side of the state line (§ 640.406.2(1)
    // and .3), from the detailed state line, or the simpler outline.
    siteFile("missouri_line.geojson").catch(() => siteFile("missouri_outline.geojson"))
      .then((line) => drawBorderBand(map, bandLayer, line))
      .catch(() => {});
    ticks = Hub.ui.frameTicks(map, root.querySelector(".hub-ticks"));

    // "Place on map": the next map click sets the chosen point.
    map.on("click", (event) => {
      if (!picking) return;
      const target = picking;
      placePoint(target, event.latlng.lat, event.latlng.lng);
      setPicking(null);
      // Back to the form, on the point's latitude, so the value can be checked.
      const field = target === "main" ? "lat" : target === "end" ? "end-lat" : `${target}-lat`;
      if ($(field)) $(field).focus();
    });
  }

  /* The "Place on map" button of a point. */
  function pickButton(target) {
    return target === "main" ? $("pick") : target === "end" ? $("end-pick") : $(`${target}-pick`);
  }

  /* "Place on map": the next map click sets the chosen point (target), or
     null to stop. Keyboard users type the coordinates instead (or use
     "Use map center" for the main point). */
  function setPicking(target) {
    if (picking && pickButton(picking)) {
      pickButton(picking).setAttribute("aria-pressed", "false");
      pickButton(picking).textContent = "Place on map";
    }
    picking = target;
    if (target && pickButton(target)) {
      pickButton(target).setAttribute("aria-pressed", "true");
      pickButton(target).textContent = "Click the map to place it";
    }
    $("map").classList.toggle("is-picking", Boolean(target));
  }

  /* Put a point's coordinates in the form (five decimals) and redraw the
     points on the map. */
  function placePoint(target, lat, lon) {
    const latText = Number(lat).toFixed(5), lonText = Number(lon).toFixed(5);
    if (target === "main") {
      $("lat").value = latText; $("lon").value = lonText;
      setStatus(`Main withdrawal point set to ${latText}, ${lonText}.`);
    } else if (target === "end") {
      $("end-lat").value = latText; $("end-lon").value = lonText;
      setStatus(`End use set to ${latText}, ${lonText}.`);
    } else {
      const index = Number(target.split("-")[1]);
      extras[index] = { lat: latText, lon: lonText };
      $(`${target}-lat`).value = latText; $(`${target}-lon`).value = lonText;
      setStatus(`Withdrawal ${index + 2} set to ${latText}, ${lonText}.`);
    }
    drawDraft();
  }

  /* Draw the points typed or placed so far (before a survey runs): the main
     point as the red ring, the others as on the results map. */
  function drawDraft() {
    siteLayer.clearLayers();
    const num = (id) => Number(String($(id).value).replace(/,/g, "").trim());
    const lat = num("lat"), lon = num("lon");
    if (!$("lat").value.trim() || !$("lon").value.trim() || !Number.isFinite(lat) || !Number.isFinite(lon)) return;
    const points = [{ label: "Withdrawal 1", role: "withdrawal", lat, lon, main: true }];
    extras.forEach((p, i) => {
      const a = Number(p.lat), b = Number(p.lon);
      if (String(p.lat).trim() && String(p.lon).trim() && Number.isFinite(a) && Number.isFinite(b)) points.push({ label: `Withdrawal ${i + 2}`, role: "withdrawal", lat: a, lon: b, main: false });
    });
    const eLat = num("end-lat"), eLon = num("end-lon");
    if ($("end-lat").value.trim() && $("end-lon").value.trim() && Number.isFinite(eLat) && Number.isFinite(eLon)) points.push({ label: "End use", role: "end_use", lat: eLat, lon: eLon, main: false });
    // Only draw over a finished survey's map when the form no longer matches it.
    drawScenario(siteLayer, points);
    L.circleMarker([lat, lon], { radius: 8, color: COLORS.red, weight: 3, fillColor: "#fff", fillOpacity: 1 })
      .bindPopup("Withdrawal 1 (the site)").addTo(siteLayer);
  }

  /* Put a latitude and longitude in the main withdrawal point's boxes and mark it on the map. */
  function fillSite(lat, lon) {
    placePoint("main", lat, lon);
  }

  /* A site passed in the address (#/survey?lat=...&lon=...) is filled in,
     once per address, so coming back to the tab never overwrites what the
     visitor has typed since. */
  let addressSite = "";
  // Fill in the site named in the address, unless it was filled in already.
  function fillFromAddress(params) {
    const lat = Number(params && params.lat);
    const lon = Number(params && params.lon);
    if (!(lat >= MISSOURI.south && lat <= MISSOURI.north && lon >= MISSOURI.west && lon <= MISSOURI.east)) return;
    if (`${lat},${lon}` === addressSite) return;
    addressSite = `${lat},${lon}`;
    fillSite(lat, lon);
    map.setView([lat, lon], 10, { animate: false });
  }

  // ---- The other withdrawal points ------------------------------------------------------
  /* Draw the list of other withdrawal points from `extras`. Each has its
     own latitude, longitude, "Place on map" and "Remove". */
  function drawExtras() {
    const list = $("extra-list");
    list.innerHTML = extras.map((p, i) => {
      const key = `extra-${i}`, label = `Withdrawal ${i + 2}`;
      return `<li class="point-row">
          <fieldset class="point-row__set">
            <legend>${label}</legend>
            <div class="field-pair field-pair--coords">
              <div class="field"><label for="${key}-lat">Latitude</label>
                <input id="${key}-lat" data-extra="${i}" data-part="lat" inputmode="decimal" autocomplete="off" value="${escapeHtml(p.lat)}"></div>
              <div class="field"><label for="${key}-lon">Longitude</label>
                <input id="${key}-lon" data-extra="${i}" data-part="lon" inputmode="decimal" autocomplete="off" value="${escapeHtml(p.lon)}"></div>
            </div>
            <div class="button-row button-row--pair">
              <button type="button" id="${key}-pick" class="button button--secondary" data-pick="${key}" aria-pressed="false">Place on map</button>
              <button type="button" id="${key}-remove" class="button button--secondary" data-remove="${i}" aria-label="Remove ${label}">Remove</button>
            </div>
          </fieldset>
        </li>`;
    }).join("");
    list.hidden = extras.length === 0;
    const full = extras.length >= MAX_EXTRA_POINTS;
    $("add-point").disabled = full;
    $("more-help").textContent = full
      ? `All ${MAX_EXTRA_POINTS} more points are in use. Remove one to add another.`
      : "Each must be in Missouri. The survey checks each one's distance from the state line and its county.";
  }

  /*
    The other withdrawal points' buttons and boxes: "Add another withdrawal
    point" adds an empty row (up to 4) and puts the cursor in it; typing
    keeps the list of points up to date; pasting "39.1, -94.4" into a
    latitude box fills both boxes; "Place on map" and "Remove" work on their
    own row, and after a removal the cursor stays near where it was.
  */
  function wireExtras() {
    $("add-point").addEventListener("click", () => {
      if (extras.length >= MAX_EXTRA_POINTS) return;
      setPicking(null);
      extras.push({ lat: "", lon: "" });
      drawExtras();
      $(`extra-${extras.length - 1}-lat`).focus();
      setStatus(`Withdrawal ${extras.length + 1} added. Type its latitude and longitude, or place it on the map.`);
    });
    const list = $("extra-list");
    // Typing keeps `extras` up to date.
    list.addEventListener("input", (event) => {
      const input = event.target.closest("[data-extra]");
      if (!input) return;
      extras[Number(input.dataset.extra)][input.dataset.part] = input.value;
    });
    list.addEventListener("change", () => drawDraft());
    // Pasting "39.1, -94.4" into a latitude fills both.
    list.addEventListener("paste", (event) => {
      const input = event.target.closest('[data-part="lat"]');
      if (!input) return;
      const pair = splitPair(event.clipboardData.getData("text"));
      if (!pair) return;
      event.preventDefault();
      const i = Number(input.dataset.extra);
      extras[i] = { lat: pair[0], lon: pair[1] };
      $(`extra-${i}-lat`).value = pair[0]; $(`extra-${i}-lon`).value = pair[1];
      drawDraft();
    });
    list.addEventListener("click", (event) => {
      const pick = event.target.closest("[data-pick]");
      if (pick) { setPicking(picking === pick.dataset.pick ? null : pick.dataset.pick); return; }
      const remove = event.target.closest("[data-remove]");
      if (!remove) return;
      const i = Number(remove.dataset.remove);
      setPicking(null);
      extras.splice(i, 1);
      drawExtras();
      drawDraft();
      setStatus(`Withdrawal ${i + 2} removed${extras.length > i ? "; the points after it are numbered again" : ""}.`);
      // Keep the keyboard in place: the next point's latitude, the one before, or the Add button.
      const next = $(`extra-${Math.min(i, extras.length - 1)}-lat`);
      (next || $("add-point")).focus();
    });
  }

  /* "39.13274, -94.43694" (or with a space or semicolon) as two numbers' text, or null. */
  function splitPair(text) {
    const parts = String(text || "").split(/[\s,;]+/).filter(Boolean);
    return parts.length === 2 && parts.every((p) => /^[-+]?\d+(\.\d+)?$/.test(p)) ? parts : null;
  }

  // ---- The form's buttons ---------------------------------------------------------------
  function wireForm() {
    $("pick").addEventListener("click", () => setPicking(picking === "main" ? null : "main"));
    $("end-pick").addEventListener("click", () => setPicking(picking === "end" ? null : "end"));
    $("end-clear").addEventListener("click", () => {
      $("end-lat").value = ""; $("end-lon").value = ""; $("end-desc").value = "";
      if (picking === "end") setPicking(null);
      drawDraft();
      setStatus("End use cleared.");
    });

    /* "Use map center": a keyboard way to place the main point with the map. */
    $("use-center").addEventListener("click", () => {
      const center = map.getCenter();
      fillSite(center.lat, center.lng);
    });

    $("sample").addEventListener("click", () => {
      fillForm({ lat: Number(SAMPLE_SITE.lat), lon: Number(SAMPLE_SITE.lon), gpd: 1_000_000, radius_mi: 2, trace_mi: 30 });
      map.setView([Number(SAMPLE_SITE.lat), Number(SAMPLE_SITE.lon)], 10, { animate: false });
      setStatus("Filled in the sample site: the Missouri River near Sugar Creek, 1,000,000 gallons per day.");
    });

    $("months-all").addEventListener("click", () => {
      root.querySelectorAll('input[name="months"]').forEach((box) => { box.checked = true; });
      setStatus("All twelve months chosen.");
    });

    // Pasting "39.13274, -94.43694" into a Latitude box fills both boxes.
    for (const [latId, lonId] of [["lat", "lon"], ["end-lat", "end-lon"]]) {
      $(latId).addEventListener("paste", (event) => {
        const pair = splitPair(event.clipboardData.getData("text"));
        if (!pair) return;
        event.preventDefault();
        $(latId).value = pair[0]; $(lonId).value = pair[1];
        drawDraft();
      });
    }
    for (const id of ["lat", "lon", "end-lat", "end-lon"]) $(id).addEventListener("change", drawDraft);

    wireExtras();
    $("site-form").addEventListener("submit", (event) => { event.preventDefault(); runSurvey(); });
    // "Edit the scenario": open the folded form again, its heading in focus.
    $("edit-scenario").addEventListener("click", () => {
      foldForm(false);
      $("form-title").focus();
      setStatus("The scenario form is open. Change it and choose Run site survey.");
    });

    $("download-csv").addEventListener("click", () => {
      if (!lastReport) return;
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([reportCsv(lastReport)], { type: "text/csv" }));
      link.download = "site-report.csv";
      link.click();
      URL.revokeObjectURL(link.href);
    });
  }

  // ---- Read the form ---------------------------------------------------------------------
  /* The scenario as entered, ready for the engine, or { error, field }.
     Numbers may be typed with commas. Blank optional boxes are left out. */
  function readForm() {
    const text = (id) => String($(id).value).trim();
    const number = (id) => Number(text(id).replace(/,/g, ""));
    const inMissouri = (lat, lon) => lat >= MISSOURI.south && lat <= MISSOURI.north && lon >= MISSOURI.west && lon <= MISSOURI.east;
    const lat = number("lat"), lon = number("lon");
    if (!text("lat") || !(lat >= MISSOURI.south && lat <= MISSOURI.north)) return { error: "Main withdrawal point: enter a Missouri latitude between 35.99 and 40.62.", field: "lat" };
    if (!text("lon") || !(lon >= MISSOURI.west && lon <= MISSOURI.east)) return { error: "Main withdrawal point: enter a Missouri longitude between -95.78 and -89.09 (negative means west).", field: "lon" };

    // The other withdrawal points: both boxes, in Missouri. A row left wholly blank is skipped.
    const withdrawals = [];
    for (let i = 0; i < extras.length; i += 1) {
      const a = String(extras[i].lat).trim(), b = String(extras[i].lon).trim();
      if (!a && !b) continue;
      const pLat = Number(a.replace(/,/g, "")), pLon = Number(b.replace(/,/g, ""));
      if (!a || !Number.isFinite(pLat)) return { error: `Withdrawal ${i + 2}: enter its latitude, or remove the point.`, field: `extra-${i}-lat` };
      if (!b || !Number.isFinite(pLon)) return { error: `Withdrawal ${i + 2}: enter its longitude, or remove the point.`, field: `extra-${i}-lon` };
      if (!inMissouri(pLat, pLon)) return { error: `Withdrawal ${i + 2} must be in Missouri (latitude 35.99 to 40.62, longitude -95.78 to -89.09).`, field: `extra-${i}-lat` };
      withdrawals.push({ lat: pLat, lon: pLon });
    }

    // The end use: both boxes or neither; anywhere on Earth.
    let endUse = null;
    if (text("end-lat") || text("end-lon")) {
      const eLat = number("end-lat"), eLon = number("end-lon");
      if (!text("end-lat") || !(eLat >= -90 && eLat <= 90)) return { error: "End use: enter a latitude from -90 to 90, or clear the end use.", field: "end-lat" };
      if (!text("end-lon") || !(eLon >= -180 && eLon <= 180)) return { error: "End use: enter a longitude from -180 to 180, or clear the end use.", field: "end-lon" };
      endUse = { lat: eLat, lon: eLon };
    }

    const gpd = text("gpd") ? number("gpd") : null;
    if (text("gpd") && !(gpd >= 0)) return { error: "Enter the amount to compare in gallons per day, or leave it blank.", field: "gpd" };
    const peak = text("peak") ? number("peak") : null;
    if (text("peak") && !(peak >= 0)) return { error: "Enter the peak rate in gallons per minute, or leave it blank.", field: "peak" };
    const months = [...root.querySelectorAll('input[name="months"]:checked')].map((box) => Number(box.value));
    if (!months.length) return { error: "Choose at least one month of use (or choose all months).", field: "month-1" };
    const radius = number("radius");
    if (!(radius >= 0.5 && radius <= 5)) return { error: "Enter a search radius from 0.5 to 5 miles.", field: "radius" };
    const trace = number("trace");
    if (!(trace >= 5 && trace <= 100)) return { error: "Enter a river trace from 5 to 100 miles.", field: "trace" };

    const request = { lat, lon, gpd, radius_mi: radius, trace_mi: trace };
    if (withdrawals.length) request.withdrawals = withdrawals;
    if (endUse) request.end_use = endUse;
    if (text("end-desc")) request.end_use_description = text("end-desc").slice(0, 300);
    if (peak !== null) request.peak_gpm = peak;
    if (months.length < 12) request.months = months;
    request.source_type = $("source-type").value;
    request.transport = $("transport").value;
    request.drawdown = $("drawdown").checked;
    return request;
  }

  /* Put a scenario back in the form (a saved survey, the last survey of
     this browser tab, or the sample site). Missing items get their usual
     values. */
  function fillForm(scenario) {
    const s = scenario || {};
    const coord = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? "" : Number(v).toFixed(5));
    const pair = (p) => (Array.isArray(p) ? { lat: p[0], lon: p[1] } : p || {});
    setPicking(null);
    $("lat").value = coord(s.lat);
    $("lon").value = coord(s.lon);
    extras = (Array.isArray(s.withdrawals) ? s.withdrawals : []).slice(0, MAX_EXTRA_POINTS)
      .map((p) => ({ lat: coord(pair(p).lat), lon: coord(pair(p).lon) }));
    drawExtras();
    const end = pair(s.end_use);
    $("end-lat").value = coord(end.lat);
    $("end-lon").value = coord(end.lon);
    $("end-desc").value = typeof s.end_use_description === "string" ? s.end_use_description : "";
    $("gpd").value = s.gpd === null || s.gpd === undefined || s.gpd === "" ? "" : Number(s.gpd).toLocaleString("en-US");
    $("peak").value = s.peak_gpm === null || s.peak_gpm === undefined || s.peak_gpm === "" ? "" : Number(s.peak_gpm).toLocaleString("en-US");
    const months = Array.isArray(s.months) && s.months.length ? s.months.map(Number) : null;
    root.querySelectorAll('input[name="months"]').forEach((box) => { box.checked = !months || months.includes(Number(box.value)); });
    $("source-type").value = ["surface", "groundwater", "both"].includes(s.source_type) ? s.source_type : "not stated";
    $("transport").value = ["pipeline", "other"].includes(s.transport) ? s.transport : "not stated";
    $("radius").value = String(s.radius_mi ?? 2);
    $("trace").value = String(s.trace_mi ?? 30);
    const dd = s.drawdown;
    $("drawdown").checked = dd === true || Boolean(dd && typeof dd === "object" && dd.enabled);
    drawDraft();
  }

  // ---- Run a survey ---------------------------------------------------------------------
  /* Run the survey of the scenario in the form. compareWith: a saved
     survey being run again; its "What changed" table is shown with the
     results. */
  async function runSurvey({ compareWith = null } = {}) {
    const request = readForm();
    if (request.error) { foldForm(false); showFormError(request.error, request.field); return; }
    showFormError("", null);
    setPicking(null);
    drawDraft();
    // Clear the previous results so they are never shown under a new scenario.
    resultLayer.clearLayers();
    $("report").hidden = true;
    $("survey-key").innerHTML = surveyKeyHtml(null);
    $("findings-body").innerHTML = '<p class="empty-state">Running the survey...</p>';
    $("run").disabled = true;
    // Nothing to save until this survey has finished.
    if (reviewsPanel && reviewsPanel.setSaveEnabled) reviewsPanel.setSaveEnabled(false);
    try {
      setStatus("Starting the analysis engine...");
      await engine.load();
      setStatus("Downloading data for this site...");
      const indexes = {};
      for (const layer of GRID_LAYERS) indexes[layer] = await siteFile(`${layer}/index.json`).catch(() => ({}));
      const files = engine.filesNeeded(request.lat, request.lon, request.radius_mi, indexes, request);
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
      const live = { nldi, nwm, gage_latest: gageLatest };
      // The daily flow histories of the gages on the trace (each optional).
      // Only the gage file is handed over: Python needs nothing else here.
      const histories = engine.historyFilesNeeded({ "streamgages.geojson": data["streamgages.geojson"] }, live);
      Object.assign(data, await siteFiles(histories));

      setStatus("Running the analysis...");
      const report = engine.runQuery(request, data, live);
      if (!report.ok) {
        // The engine's sentences say which point or value to fix.
        const problems = report.problems || [];
        const field = /Withdrawal (\d)/.exec(problems.join(" "));
        foldForm(false);   // the form opens again, so the field to fix is in view
        showFormError(problems.join(" "), field && field[1] !== "1" ? `extra-${Number(field[1]) - 2}-lat` : /End use/.test(problems.join(" ")) ? "end-lat" : "lat");
        $("findings-body").innerHTML = '<p class="empty-state">No results. Fix the scenario and run the survey again.</p>';
        setStatus("Ready.");
        return;
      }
      // Kept with the report: the scenario as entered, and the saved-survey
      // package (built by the engine, analysis/review.py).
      report.entered = request;
      report.package = engine.buildPackage(request, report, appVersion);
      if (compareWith) report.compare = { saved: compareWith.saved, rows: engine.diff(compareWith, report) };
      showReport(report);
      keepForOffline();  // runs on its own; the survey does not wait for it
      setStatus(compareWith
        ? `Survey run again with today's data: ${report.title}. See "What changed since this survey was saved".`
        : `Survey finished: ${report.title}.`);
    } catch (error) {
      console.error(error);
      $("findings-body").innerHTML = '<p class="empty-state">No results. Something went wrong running the survey; please try again.</p>';
      foldForm(false);
      setStatus("Something went wrong running the survey. Please try again.");
    } finally {
      $("run").disabled = false;
    }
  }

  // ---- Keep what the survey used for offline use -------------------------------------------
  /*
    The service worker (sw.js) keeps a copy of each file the hub downloads
    while it is in charge of the page. On the very first visit it starts
    only after the page has loaded, so Python and the survey's data may
    have been downloaded before it was in charge, and would be missing
    offline. After each survey, once the service worker is in charge, any
    of those files it has not kept yet are asked for again through it (the
    browser usually still has them, so this is quick). Only this site's
    own files are asked for; nothing is sent anywhere.
  */
  const OFFLINE_KEEP = /\/(vendor\/pyodide|py\/analysis|data)\//;
  /* Keep a copy of every file this survey downloaded for offline use (see the note above). */
  async function keepForOffline() {
    try {
      if (!("serviceWorker" in navigator) || !window.caches || !window.isSecureContext) return;
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        // Wait (up to a minute) for the service worker to take charge of this page.
        await new Promise((resolve) => {
          navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true });
          setTimeout(resolve, 60000);
        });
      }
      if (!navigator.serviceWorker.controller) return;
      const urls = new Set(performance.getEntriesByType("resource").map((entry) => entry.name)
        .filter((name) => { const u = new URL(name); return u.origin === location.origin && OFFLINE_KEEP.test(u.pathname); }));
      for (const url of urls) {
        if (!(await caches.match(url, { ignoreSearch: false }))) await fetch(url).catch(() => null);
      }
    } catch (error) {
      console.info("Could not keep every survey file for offline use:", error);
    }
  }

  // ---- The form, folded after a survey ------------------------------------------------------
  /*
    After a survey runs, the form folds into a short summary, "Scenario, as
    entered", with an "Edit the scenario" button, so the facts at a glance
    lead the column. folded: true to fold (report: the finished survey, for
    the summary), false to open the form again. The form stays in the page
    while folded (hidden), so its values are kept and can be run again.
  */
  function foldForm(folded, report = lastReport) {
    if (folded && report) $("scenario-summary-list").innerHTML = scenarioSummaryHtml(report);
    const fold = Boolean(folded && report);
    $("scenario-summary").hidden = !fold;
    $("scenario-edit").hidden = fold;
    // "Open a saved survey" belongs to the open form (Edit brings it back).
    $("open-saved").hidden = fold;
    $("form-title").textContent = fold ? "Scenario, as entered" : "Describe the scenario";
  }

  /* The summary's rows (label and value), from the scenario as entered. */
  function scenarioSummaryHtml(report) {
    const r = report.entered || report.request || {};
    const sc = report.scenario || {};
    const coords = (lat, lon) => `${Number(lat).toFixed(5)}, ${Number(lon).toFixed(5)}`.replace(/-/g, "\u2212");
    const others = Array.isArray(r.withdrawals) ? r.withdrawals : [];
    const end = r.end_use && Number.isFinite(Number(r.end_use.lat)) ? r.end_use : null;
    const months = Array.isArray(r.months) && r.months.length && r.months.length < 12
      ? r.months.map((m) => MONTHS[m - 1].slice(0, 3)).join(", ") : "All months";
    const rows = [
      ["Main withdrawal point", coords(r.lat, r.lon)],
      // Other withdrawal points only when there are some, to keep the summary short.
      ...(others.length ? [["Other withdrawal points", others.map((p) => coords(p.lat, p.lon)).join("; ")]] : []),
      ["End use", end ? `${coords(end.lat, end.lon)}${r.end_use_description ? `; ${r.end_use_description}` : ""}` : "none entered"],
      ["Amount to compare", r.gpd === null || r.gpd === undefined ? "not entered" : `${Number(r.gpd).toLocaleString("en-US")} gallons per day`],
      ["Months of use", sc.months_text || months],
      ["Search", `${r.radius_mi} mile radius; ${r.trace_mi} river miles up and down`],
      ["Drawdown screening", r.drawdown ? "On" : "Off"],
    ];
    return rows.map(([k, v]) => `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`).join("");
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
    drawResults(map, resultLayer, report.map, { points: (report.scenario && report.scenario.points) || [] });

    const found = report.sections.find((s) => s.id === "search").tables.find((t) => t.id === "found");
    $("findings-body").innerHTML = `
      <p class="findings-title">${escapeHtml(report.title)}</p>
      ${headlineHtml(report)}
      ${tableHtml(found, "findings-table-")}
      <p><a href="#report-title">Read the full report</a></p>`;
    // The map key counts what this survey drew (same rows as before, so
    // the panel keeps its height).
    $("survey-key").innerHTML = surveyKeyHtml(report);
    // The form folds into its summary, so the facts lead the column; and the
    // survey can now be saved.
    foldForm(true, report);
    if (reviewsPanel && reviewsPanel.setSaveEnabled) reviewsPanel.setSaveEnabled(true);
    // The report's groups sit under the "Site report" heading (h3), so they are h4.
    const body = $("report-body");
    body.replaceChildren(surveyReportNode(report, { level: 4, compare: report.compare || null }));
    $("report").hidden = false;
    if (window.HubGraphics) window.HubGraphics.redrawAll();
    // Move focus to the results, unless the visitor has gone to another tab meanwhile.
    if (!restored && !root.hidden) $("results").focus();
  }

  /* The last survey run in this browser tab, or null. Anything that does not
     look like a finished report (an older format, a damaged copy) is ignored. */
  function savedReport() {
    try {
      const report = JSON.parse(sessionStorage.getItem(LAST_REPORT_KEY) || "null");
      const ok = report && report.ok && report.request && Array.isArray(report.sections) && report.map
        && Array.isArray(report.headline) && report.graphics && report.scenario;
      return ok ? report : null;
    } catch (error) {
      return null;
    }
  }

  /* Show the last survey of this browser tab again. Returns true if there was one.
     Python is not started: the saved report needs no analysis, and the
     engine starts when the visitor runs a new survey (runSurvey loads it). */
  function restoreLastReport() {
    const report = savedReport();
    if (!report) return false;
    try {
      fillForm(report.entered || report.request);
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

  // ---- Saved surveys -----------------------------------------------------------------------
  /* The package to save for the survey on screen, stamped with the moment
     it is saved; null when no survey has run. */
  function packageToSave() {
    if (!lastReport || !lastReport.package) return null;
    return { ...lastReport.package, saved: new Date().toISOString().replace(/\.\d+Z$/, "Z") };
  }

  /* A saved survey was opened (from a file or the recent list): put its
     scenario in the form and run it again on today's data, then show what
     changed since it was saved. */
  function openSaved(pkg) {
    if (!pkg || !pkg.scenario) return;
    fillForm(pkg.scenario);
    if (Number.isFinite(Number(pkg.scenario.lat)) && Number.isFinite(Number(pkg.scenario.lon))) {
      map.setView([Number(pkg.scenario.lat), Number(pkg.scenario.lon)], 10, { animate: false });
    }
    setStatus(`Opened the survey saved ${dayText(String(pkg.saved || "").slice(0, 10))}. Running it again with today's data...`);
    runSurvey({ compareWith: pkg });
  }

  /*
    Saved surveys (js/reviews.js): the panel under the map saves the survey
    on screen to a file (only once a survey has run) and lists the recent
    surveys; its "Open a saved survey" file field is set at the top of the
    scenario form instead, where a visitor starts.
  */
  function setUpSavedSurveys() {
    if (!window.HubReviews) return;
    reviewsPanel = window.HubReviews.panel({ level: 3, getPackage: packageToSave, onOpen: openSaved, openTarget: $("open-saved") });
    // The panel is a <section> with its own heading; it replaces the placeholder.
    const slot = $("saved-surveys");
    reviewsPanel.id = "saved-surveys";
    reviewsPanel.classList.add("panel", "survey-saved");
    slot.replaceWith(reviewsPanel);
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
      readAppVersion();
      // Room to remember every file a survey downloads (keepForOffline reads the list).
      if (performance.setResourceTimingBufferSize) performance.setResourceTimingBufferSize(3000);
      setUpMap();
      drawExtras();
      wireForm();
      setUpSavedSurveys();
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
