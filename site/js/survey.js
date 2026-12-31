/*
  Plate 7, the Site survey: connects the scenario (written as a sentence),
  the map, the analysis engine, the report, section 7.4 (drawdown), the
  review packet and the saved surveys. (This was app.js when the site was
  a single page.)

  What the survey is for: it gathers the public facts that bear on the
  questions in § 640.406 RSMo (the Water Preservation Act, 2025) for a
  scenario someone describes: where water would be withdrawn, where it
  would be used, how much and when. It never decides a permit, and nothing
  in it rates the scenario.

  The plate (V2, "State water atlas"): the plate head, then a column at the
  left with the scenario written as a sentence whose underlined words are
  the form's own fields ("Withdraw 1,000,000 gallons a day at 39.13274,
  -94.43694 in Jackson County, all 12 months, searching 2 miles around it
  and 30 river miles up and down the river."), the section 7.4 line
  ("Include section 7.4, drawdown (draft): a well ... feet deep, pumping
  for ... days."), "Change more" (other withdrawal points, end use, peak
  rate, months, source and transport) and "Open a saved survey"; under it,
  once a survey has run, "The report" (sections 7.1 to 7.9, each with a
  short fact) and the facts at a glance. At the right: the map (Figure
  7.1) with its key, then the report and the saved surveys.

  Order of a site survey:
    1. Check the form: the main withdrawal point must be a Missouri
       latitude and longitude; up to 4 more withdrawal points (also in
       Missouri), an optional end use (anywhere), the amount, months,
       source and transport as described, the search settings, and the
       section 7.4 settings (scenario.drawdown, below).
    2. Ask Python which data files are needed, and download them.
    3. Ask the live services for the river trace and current readings, then
       download the daily flow histories of the gages on the trace.
    4. Run the survey in Python.
    5. Show the findings, the map and the full report (arranged by review
       question and numbered 7.1 to 7.9, js/render.js), hand section 7.4 to
       the drawdown engine (js/survey-drawdown.js) and the report's toolbar
       to the review packet (js/survey-packet.js), and keep a copy for the
       printable report page (report.html) and for "Save this survey".

  Section 7.4 (drawdown) uses the drawdown engine shared with Plate 8, not
  Python: the survey no longer asks Python for its drawdown screening
  (analysis/drawdown.py), whose code and tests stay (DEC-86). The scenario
  keeps the section's settings as
    scenario.drawdown = { enabled, depth_ft, days, days_basis }
  (drawdownSettings in js/render.js): depth_ft null lets the engine choose;
  days is the field's number, else the months of use times 30.4 when fewer
  than all 12 months are chosen, else 180.

  Saved surveys (js/reviews.js, window.HubReviews): "Save this survey"
  downloads a small file (the scenario as entered, the data dates and key
  facts); "Open a saved survey" reads such a file, puts its scenario back
  in the form, runs it again on today's data and shows "What changed since
  this survey was saved". A list of recent surveys is kept in this browser.
  Nothing leaves the device.

  For the review packet and run receipt (js/survey-packet.js), this file
  offers window.HubSurvey:
    run(scenario)          put a scenario in the form and run the survey
                           on today's data; a promise of the finished
                           result (rejected with the reason when it cannot run)
    show(scenario, result) put a scenario in the form and show a finished
                           result without running anything (true), or, when
                           result is not a whole survey result (a receipt
                           keeps key results only), clear the results and
                           return false, so the caller shows its own
    current()              the survey on screen, { scenario, result, address },
                           or null
    runSlot()              the empty box at the top of the plate for a
                           reopened run's saved results and its comparison
  When the plate opens with run= in its address (a run receipt link), it
  calls HubSurveyPacket.reopen(params).

  The Python engine is started the first time this plate is opened, never
  before (see engine.js). One exception: when this browser tab already ran
  a survey (for example the visitor opened the printable report or Plate 8
  and came back), the plate shows that survey again from session storage,
  with the form filled in as it was, and starts Python only when a new
  survey is run.

  The address can carry a site to fill in, for example
  #/survey?lat=39.13274&lon=-94.43694, and a section to open at
  (section=7.4, the return trip from Plate 8). The survey still runs only
  when the visitor chooses "Run site survey".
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
  // The search radius and river trace offered in the sentence (the same
  // ranges the engine accepts: 0.5 to 5 miles, 5 to 100 river miles).
  const RADIUS_CHOICES = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
  const TRACE_CHOICES = Array.from({ length: 20 }, (_, i) => 5 * (i + 1));
  // Section 7.4's limits, the same as Plate 8's (drawdown/js/lib/units.js),
  // so a value handed over is never changed there.
  const DEPTH_FT = { min: 20, max: 3500 };
  const PUMP_DAYS = { min: 1, max: 365 };

  let root = null;        // this plate's <section>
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
  let running = false;    // a survey is running now
  let lastProblem = "";   // why the last survey did not finish, in words
  let reopenedRun = null; // the run= value already handed to HubSurveyPacket.reopen
  let openedSection = ""; // the section= value already opened

  // Every element of this plate is looked up inside its own section.
  const $ = (id) => root.querySelector(`#${id}`);

  // ---- The plate's contents -----------------------------------------------------------
  // The head is the atlas plate head (HubUI.headHtml): "Plate 7.", the
  // title with the date of the data the survey reads, the sentence and a
  // short note at the right. The map's key comes from render.js, which
  // takes its symbols from mapview.js (which also draws them), so the two
  // never differ.
  const monthBoxes = MONTHS.map((name, i) => `
            <div class="month-check"><input type="checkbox" id="month-${i + 1}" name="months" value="${i + 1}" checked><label for="month-${i + 1}"><span aria-hidden="true">${name.slice(0, 3)}</span><span class="visually-hidden">${name}</span></label></div>`).join("");

  const TEMPLATE = `
    ${Hub.ui.headHtml({
      id: "survey",
      title: "Site survey of a point",
      subtitle: "Public facts near a point in Missouri that bear on § 640.406 RSMo, from data refreshed",
      aside: "The survey never decides a permit and rates nothing. It runs in your browser; only the main withdrawal point's location is sent, to the public USGS and NOAA services that trace the river and read current flows.",
    })}

    <!-- The plate's body: the scenario column at the left (first, so
         keyboard users reach the form before the map), the map and the
         report at the right. The page scrolls as one. -->
    <div class="sv-body">
      <div class="sv-scn">
        <!-- The scenario, written as a sentence: each underlined word is a
             field of the form. Every map action can also be done here. -->
        <section class="sv-part sv-form" aria-labelledby="form-title">
          <h3 id="form-title" class="sv-rh" tabindex="-1">The scenario</h3>
          <form id="site-form" novalidate>
            <p class="sv-sentence" id="scenario-sentence">Withdraw
              <input id="gpd" name="gpd" class="sv-blank sv-blank--amount" size="9" inputmode="numeric" autocomplete="off" value="1,000,000" aria-label="Amount to compare, gallons a day (optional)" aria-describedby="gpd-help">
              gallons a day at
              <input id="lat" name="lat" class="sv-blank sv-blank--coord" size="8" inputmode="decimal" autocomplete="off" placeholder="latitude" aria-label="Main withdrawal point, latitude" aria-describedby="coord-help" required>,
              <input id="lon" name="lon" class="sv-blank sv-blank--coord" size="9" inputmode="decimal" autocomplete="off" placeholder="longitude" aria-label="Main withdrawal point, longitude" aria-describedby="coord-help" required>
              <span id="scenario-where">in Missouri</span>,
              <button type="button" id="months-blank" class="sv-blank sv-blank--choice" aria-controls="scenario-more" aria-describedby="months-blank-help">all 12 months</button>,
              searching <span data-blank="radius"></span> around it and <span data-blank="trace"></span> up and down the river.</p>
            <p id="coord-help" class="help">Decimal degrees, such as 39.13274 and -94.43694. You can paste both into the latitude.</p>
            <p id="gpd-help" class="visually-hidden">Compared with river flows, and the pumping rate for section 7.4.</p>
            <p id="months-blank-help" class="visually-hidden">Opens the months of use, under Change more.</p>
            <div class="button-row button-row--pair">
              <button type="button" id="pick" class="button button--secondary" aria-pressed="false">Place on map</button>
              <button type="button" id="use-center" class="button button--secondary">Use map center</button>
            </div>
            <p class="help"><button type="button" id="sample" class="link-button">Fill in the sample site (Missouri River near Sugar Creek)</button></p>

            <!-- Section 7.4: drawdown from the engine shared with Plate 8. -->
            <div class="sv-dd-field">
              <input type="checkbox" id="drawdown" name="drawdown" aria-describedby="drawdown-help">
              <p class="sv-sentence sv-sentence--dd"><label for="drawdown">Include section 7.4, drawdown <span class="sv-check__draft">(draft)</span>:</label>
                a well <input id="dd-depth" name="dd-depth" class="sv-blank sv-blank--short" size="9" inputmode="numeric" autocomplete="off" placeholder="suggested" aria-label="Well depth for section 7.4, feet (blank: the drawdown engine suggests one)" aria-describedby="drawdown-help">
                feet deep, pumping for
                <input id="dd-days" name="dd-days" class="sv-blank sv-blank--short" size="4" inputmode="numeric" autocomplete="off" placeholder="180" aria-label="Days of pumping for section 7.4" aria-describedby="drawdown-help">
                days.</p>
              <p id="drawdown-help" class="help">Off unless chosen. A blank depth lets the drawdown engine suggest the depth a large well there would use. Blank days: the months of use at 30.4 days a month, or 180 days for all 12 months.</p>
            </div>

            <p class="help sv-tip">Change any underlined word. Only the main withdrawal point is needed.</p>
            <div class="sv-acts">
              <button type="button" id="edit-scenario" class="link-button sv-toggle" aria-expanded="false" aria-controls="scenario-more">Change more</button>
              <button type="button" id="open-saved-toggle" class="link-button sv-toggle" aria-expanded="false" aria-controls="open-saved">Open a saved survey</button>
            </div>
            <!-- What the scenario says beyond the sentence, while Change more is shut. -->
            <p id="scenario-more-summary" class="help sv-more-summary" hidden></p>

            <!-- Change more: everything else the scenario can say. -->
            <div id="scenario-more" class="sv-more" hidden>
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
                <legend>Peak rate and months</legend>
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
            </div>
            <!-- Open a saved survey: the file field (js/reviews.js puts it here). -->
            <div id="open-saved" class="open-saved sv-more" hidden></div>

            <button type="submit" id="run" class="button button--primary">Run site survey</button>
            <p id="form-error" class="message message--error" role="alert"></p>
          </form>
          <p id="engine-status" class="engine-status" role="status">Starting the analysis engine...</p>
        </section>

        <!-- The report's sections, 7.1 to 7.9, each with a short fact. -->
        <nav class="sv-part sv-toc" id="survey-toc" aria-labelledby="survey-toc-title" hidden>
          <h3 id="survey-toc-title" class="sv-rh">The report</h3>
          <ol id="survey-toc-list" class="sv-toc__list"></ol>
        </nav>

        <!-- Facts at a glance (focus moves here when a survey ends). -->
        <section class="sv-part panel--findings" aria-labelledby="results" id="findings">
          <h3 id="results" class="sv-rh" tabindex="-1">Facts at a glance</h3>
          <div id="findings-body">
            <p class="empty-state">Describe the scenario and choose <strong>Run site survey</strong>. You will get the border and county facts, the river and its flows, wells by distance, drought, existing uses and the facts filed by item of § 640.406, and a full report you can save as a PDF.</p>
          </div>
        </section>
      </div>

      <div class="sv-main">
        <!-- A reopened run (a run receipt link): its saved results and the
             re-check, drawn by js/survey-packet.js. -->
        <section id="survey-run" class="sv-run" aria-label="Reopened run" hidden></section>

        <!-- Figure 7.1: the map, in the plate frame, with its key. Everything
             on it is also in the tables. -->
        <section class="sv-mapsec" aria-labelledby="map-title">
          <h3 id="map-title" class="visually-hidden">Map of the scenario</h3>
          <figure class="at-figure sv-mapfig" data-plate="7">
            <div class="hub-mapframe">
              <div id="map" class="map hub-map" role="region" aria-label="Map. Arrow keys pan, plus and minus zoom. Every feature on the map is also listed in the results tables."></div>
              <div class="hub-ticks" aria-hidden="true"></div>
            </div>
            <div class="sv-mapkey" role="group" aria-labelledby="survey-key-title">
              <h4 class="sv-mapkey__title" id="survey-key-title">Map key</h4>
              <div id="survey-key">${surveyKeyHtml(null)}</div>
            </div>
            <figcaption class="at-caption"><b class="at-caption__no">Figure 7.1.</b> <span class="at-caption__title">The scenario on the map.</span> <span class="at-caption__text" id="map-caption"></span></figcaption>
          </figure>
        </section>

        <!-- The full report, by review question, numbered 7.1 to 7.9. -->
        <section id="report" class="sv-report" aria-labelledby="report-title" hidden>
          <div class="report__head">
            <h3 id="report-title" class="sv-rh" tabindex="-1">The report, section by section</h3>
            <div class="button-row sv-report__tools">
              <a id="open-print" class="button button--primary" href="report.html">Open printable report (PDF)</a>
              <button type="button" id="download-csv" class="button button--secondary">Download tables (CSV)</button>
              <!-- The review packet's button (js/survey-packet.js). -->
              <span id="survey-packet-tools" class="sv-packet-tools"></span>
            </div>
          </div>
          <p class="report__lede">Public facts that bear on the questions in § 640.406 RSMo, with their sources and dates. The survey describes; it does not decide a permit or rate the scenario.</p>
          <div id="report-body"></div>
        </section>

        <!-- Saved surveys: save, open a saved survey, and the recent list.
             Filled in by HubReviews.panel (js/reviews.js). -->
        <section id="saved-surveys" class="panel survey-saved" aria-label="Saved surveys"></section>
      </div>
    </div>
    <div class="at-foot sv-foot">
      <p>Rivers and flows: U.S. Geological Survey and National Weather Service. Wells: Missouri DNR well records. Drought: U.S. Drought Monitor. County and state lines: U.S. Census Bureau.</p>
      <p>The survey rates nothing and decides no permit.</p>
    </div>`;
  // ---- Status messages ------------------------------------------------------------------
  function setStatus(text) { $("engine-status").textContent = text; }

  // Every input the form can flag as wrong.
  function formFields() {
    return [...root.querySelectorAll("#site-form input, #site-form select")];
  }

  /* Show a problem under the Run button (announced at once: role="alert"),
     mark the field it is about and move focus there (opening "Change more"
     first when the field is in it). */
  function showFormError(text, field) {
    $("form-error").textContent = text;
    lastProblem = text;
    for (const input of formFields()) {
      if (input.type === "checkbox") continue;
      input.setAttribute("aria-invalid", String(input.id === field));
    }
    if (field && $(field)) {
      if ($("scenario-more").contains($(field))) showMore(true);
      $(field).focus();
    }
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
    updateWhere();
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
    // Already in the form (the survey on screen, coming back from Plate 8): leave it.
    if (Number($("lat").value) === lat && Number($("lon").value) === lon) return;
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

  // ---- The sentence's own words ---------------------------------------------------------------
  /* The search radius and river trace, as underlined drop-downs in the
     sentence (HubAtlas.blank: real <select> elements, set as words). */
  function setUpBlanks() {
    const atlas = window.HubAtlas;
    const miles = (v, unit) => `${v} ${unit}${v === 1 ? "" : "s"}`;
    const radius = atlas.blank({ id: "radius", label: "Search radius, miles", value: 2,
      options: RADIUS_CHOICES.map((v) => ({ value: String(v), label: miles(v, "mile") })) });
    const trace = atlas.blank({ id: "trace", label: "River trace, miles up and down the river", value: 30,
      options: TRACE_CHOICES.map((v) => ({ value: String(v), label: `${v} river miles` })) });
    root.querySelector('[data-blank="radius"]').replaceWith(radius);
    root.querySelector('[data-blank="trace"]').replaceWith(trace);
  }

  /* Choose a value in a sentence blank (a <select>), adding it as a choice
     when it is not one already (a saved survey with an uncommon radius). */
  function setChoice(id, value, unitWords) {
    const select = $(id);
    const text = String(Number(value));
    if (![...select.options].some((o) => o.value === text)) {
      const option = document.createElement("option");
      option.value = text;
      option.textContent = `${text} ${unitWords}`;
      select.append(option);
    }
    select.value = text;
    select.dispatchEvent(new Event("change"));
  }

  /* The months of use, in the sentence's words: "all 12 months",
     "3 months, Jul to Sep" or "Jan, Mar and Oct". */
  function monthsWords() {
    const chosen = [...root.querySelectorAll('input[name="months"]:checked')].map((box) => Number(box.value));
    if (chosen.length === 12) return "all 12 months";
    if (!chosen.length) return "no months chosen";
    const short = chosen.map((m) => MONTHS[m - 1].slice(0, 3));
    const inARow = chosen.every((m, i) => i === 0 || m === chosen[i - 1] + 1);
    if (chosen.length > 2 && inARow) return `${chosen.length} months, ${short[0]} to ${short[short.length - 1]}`;
    if (chosen.length === 1) return `${MONTHS[chosen[0] - 1]} only`;
    return `${short.slice(0, -1).join(", ")} and ${short[short.length - 1]}`;
  }

  /* Keep the sentence's months word and the days hint of section 7.4 in
     step with the month boxes. */
  function updateMonths() {
    $("months-blank").textContent = monthsWords();
    $("months-blank").setAttribute("aria-label", `Months of use: ${monthsWords()}. Change them`);
    const chosen = [...root.querySelectorAll('input[name="months"]:checked')].map((box) => Number(box.value));
    const settings = drawdownSettings({ months: chosen.length < 12 ? chosen : undefined, drawdown: { enabled: true, days_basis: "months" } });
    $("dd-days").placeholder = String(settings.days);
  }

  /* "in Jackson County" once the survey on screen is for the point in the
     form; "in Missouri" before that. */
  function updateWhere() {
    const main = lastReport && ((lastReport.border && lastReport.border.points) || []).find((p) => p.main);
    const same = lastReport && lastReport.request
      && Number($("lat").value.replace(/,/g, "")).toFixed(5) === Number(lastReport.request.lat).toFixed(5)
      && Number($("lon").value.replace(/,/g, "")).toFixed(5) === Number(lastReport.request.lon).toFixed(5);
    $("scenario-where").textContent = same && main && main.county ? `in ${main.county}` : "in Missouri";
  }

  /* Open (true) or close "Change more", the rest of the scenario. */
  function showMore(open) {
    $("scenario-more").hidden = !open;
    $("edit-scenario").setAttribute("aria-expanded", String(open));
    updateMoreSummary();
  }

  /* While "Change more" is shut, one line says what the scenario holds
     there besides the usual (so nothing set is out of sight). */
  function updateMoreSummary() {
    const said = [];
    const others = extras.filter((p) => String(p.lat).trim() || String(p.lon).trim()).length;
    if (others) said.push(`${others} other withdrawal point${others === 1 ? "" : "s"}`);
    if ($("end-lat").value.trim() || $("end-lon").value.trim() || $("end-desc").value.trim()) said.push("an end use");
    if ($("peak").value.trim()) said.push(`a peak rate of ${$("peak").value.trim()} gallons a minute`);
    const source = $("source-type"), transport = $("transport");
    if (source.value !== "not stated") said.push(`source: ${source.options[source.selectedIndex].textContent.toLowerCase()}`);
    if (transport.value !== "not stated") said.push(`transport: ${transport.options[transport.selectedIndex].textContent.toLowerCase()}`);
    const line = $("scenario-more-summary");
    line.textContent = said.length ? `Also in this scenario: ${said.join("; ")}.` : "";
    line.hidden = !said.length || !$("scenario-more").hidden;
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
      updateMonths();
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
        updateWhere();
      });
    }
    for (const id of ["lat", "lon", "end-lat", "end-lon"]) $(id).addEventListener("change", drawDraft);

    for (const id of ["lat", "lon"]) $(id).addEventListener("input", updateWhere);

    wireExtras();
    $("site-form").addEventListener("submit", (event) => { event.preventDefault(); runSurvey(); });
    // "Change more" and "Open a saved survey" open and close their parts of the form.
    $("edit-scenario").addEventListener("click", () => showMore($("scenario-more").hidden));
    $("open-saved-toggle").addEventListener("click", () => {
      const open = $("open-saved").hidden;
      $("open-saved").hidden = !open;
      $("open-saved-toggle").setAttribute("aria-expanded", String(open));
      if (open) { const file = $("open-saved").querySelector("input"); if (file) file.focus(); }
    });
    // The months word in the sentence opens the month boxes.
    $("months-blank").addEventListener("click", () => {
      showMore(true);
      $("month-1").focus();
    });
    root.querySelector(".month-grid").addEventListener("change", updateMonths);
    $("scenario-more").addEventListener("change", updateMoreSummary);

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
  /* The scenario as entered, or { error, field }. Numbers may be typed
     with commas. Blank optional boxes are left out. Section 7.4's settings
     are kept as scenario.drawdown (drawdownSettings in js/render.js); they
     are not sent to Python (pythonRequest). */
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

    // Section 7.4: checked only when it is turned on (a value left in a
    // field while it is off is kept when it is usable, and otherwise dropped).
    const on = $("drawdown").checked;
    const depthText = text("dd-depth"), daysText = text("dd-days");
    const depth = number("dd-depth"), days = number("dd-days");
    const depthOk = depth >= DEPTH_FT.min && depth <= DEPTH_FT.max;
    const daysOk = days >= PUMP_DAYS.min && days <= PUMP_DAYS.max;
    if (on && depthText && !depthOk) return { error: `Section 7.4: enter a well depth from ${DEPTH_FT.min} to ${DEPTH_FT.max.toLocaleString("en-US")} feet, or leave it blank so the drawdown engine suggests one.`, field: "dd-depth" };
    if (on && daysText && !daysOk) return { error: `Section 7.4: enter ${PUMP_DAYS.min} to ${PUMP_DAYS.max} days of pumping, or leave it blank to use the months of use.`, field: "dd-days" };
    request.drawdown = drawdownSettings({ months: request.months, drawdown: {
      enabled: on,
      depth_ft: depthText && depthOk ? Math.round(depth) : null,
      days: daysText && daysOk ? Math.round(days) : null,
      days_basis: daysText && daysOk ? "entered" : "months",
    } });
    return request;
  }

  /* What Python is asked: the scenario without section 7.4's settings, so
     it never runs its own drawdown screening (DEC-86). */
  function pythonRequest(scenario) {
    const { drawdown, ...rest } = scenario;
    return rest;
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
    setChoice("radius", Number(s.radius_mi) >= 0.5 && Number(s.radius_mi) <= 5 ? s.radius_mi : 2, "miles");
    setChoice("trace", Number(s.trace_mi) >= 5 && Number(s.trace_mi) <= 100 ? s.trace_mi : 30, "river miles");
    // Section 7.4: the days field shows only days the visitor typed, so
    // days worked out from the months follow the months when they change.
    const dd = drawdownSettings(s);
    $("drawdown").checked = dd.enabled;
    $("dd-depth").value = dd.depth_ft === null ? "" : dd.depth_ft.toLocaleString("en-US");
    $("dd-days").value = dd.days_basis === "entered" ? String(dd.days) : "";
    updateMonths();
    updateMoreSummary();
    drawDraft();
    updateWhere();
  }

  // ---- Run a survey ---------------------------------------------------------------------
  /* Run the survey of the scenario in the form. compareWith: a saved
     survey being run again; its "What changed" table is shown with the
     results. Returns the finished report, or null (lastProblem says why). */
  async function runSurvey({ compareWith = null } = {}) {
    if (running) { lastProblem = "A survey is already running. Wait for it to finish."; return null; }
    const request = readForm();
    if (request.error) { showFormError(request.error, request.field); return null; }
    showFormError("", null);
    lastProblem = "";
    running = true;
    setPicking(null);
    drawDraft();
    // Clear the previous results so they are never shown under a new scenario.
    resultLayer.clearLayers();
    $("report").hidden = true;
    $("survey-toc").hidden = true;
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
      const python = pythonRequest(request);
      const files = engine.filesNeeded(python.lat, python.lon, python.radius_mi, indexes, python);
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
      const report = engine.runQuery(python, data, live);
      if (!report.ok) {
        // The engine's sentences say which point or value to fix.
        const problems = report.problems || [];
        const field = /Withdrawal (\d)/.exec(problems.join(" "));
        showFormError(problems.join(" "), field && field[1] !== "1" ? `extra-${Number(field[1]) - 2}-lat` : /End use/.test(problems.join(" ")) ? "end-lat" : "lat");
        $("findings-body").innerHTML = '<p class="empty-state">No results. Fix the scenario and run the survey again.</p>';
        setStatus("Ready.");
        return null;
      }
      // Kept with the report: the scenario as entered (with section 7.4's
      // settings), and the saved-survey package (built by the engine,
      // analysis/review.py), which keeps the same scenario.
      report.entered = request;
      report.package = engine.buildPackage(request, report, appVersion);
      if (compareWith) report.compare = { saved: compareWith.saved, rows: engine.diff(compareWith, report) };
      showReport(report);
      keepForOffline();  // runs on its own; the survey does not wait for it
      setStatus(compareWith
        ? `Survey run again with today's data: ${report.title}. See "What changed since this survey was saved".`
        : `Survey finished: ${report.title}.`);
      return report;
    } catch (error) {
      console.error(error);
      $("findings-body").innerHTML = '<p class="empty-state">No results. Something went wrong running the survey; please try again.</p>';
      lastProblem = "Something went wrong running the survey. Please try again.";
      setStatus(lastProblem);
      return null;
    } finally {
      running = false;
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
    own files are asked for; nothing is sent anywhere. Plate 8's files
    (drawdown/, which section 7.4 reads) are never kept offline, so they
    are not asked for again.
  */
  const OFFLINE_KEEP = /\/(vendor\/pyodide|py\/analysis|data)\//;
  const NEVER_OFFLINE = /\/drawdown\//;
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
        .filter((name) => { const u = new URL(name); return u.origin === location.origin && OFFLINE_KEEP.test(u.pathname) && !NEVER_OFFLINE.test(u.pathname); }));
      for (const url of urls) {
        if (!(await caches.match(url, { ignoreSearch: false }))) await fetch(url).catch(() => null);
      }
    } catch (error) {
      console.info("Could not keep every survey file for offline use:", error);
    }
  }

  // ---- Show the results -------------------------------------------------------------------
  /* Show a finished survey. restored: it is the last survey of this browser
     tab, shown again when the plate is built (it is already in session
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
    // the key keeps its height), and the caption says what is drawn.
    $("survey-key").innerHTML = surveyKeyHtml(report);
    $("map-caption").textContent = surveyMapCaption(report);
    $("run").textContent = "Run the survey again";
    updateWhere();
    if (reviewsPanel && reviewsPanel.setSaveEnabled) reviewsPanel.setSaveEnabled(true);
    // The report's groups sit under the report's heading (h3), so they are h4.
    // "The report" list in the left column replaces the report's own list.
    const body = $("report-body");
    body.replaceChildren(surveyReportNode(report, { level: 4, compare: report.compare || null, toc: false }));
    drawToc(report);
    $("report").hidden = false;
    if (window.HubGraphics) window.HubGraphics.redrawAll();
    numberFigures(document);
    // Section 7.4 and the review packet's button, from their own scripts.
    const survey = surveyOf(report);
    mountSurveyDrawdown(body, survey);
    mountPacket(survey);
    // Move focus to the results, unless the visitor has gone to another plate meanwhile.
    if (!restored && !root.hidden) $("results").focus();
  }

  /* "The report": sections 7.1 to 7.9 as links, each with a short fact. */
  function drawToc(report) {
    const list = $("survey-toc-list");
    list.replaceChildren(...reportSections(report).map((s) => {
      const item = document.createElement("li");
      item.className = `sv-toc__item${s.draft ? " sv-toc__item--draft" : ""}`;
      item.innerHTML = `<span class="sv-toc__no">${escapeHtml(s.no)}</span><span class="sv-toc__words"><a href="#group-${escapeHtml(s.id)}">${escapeHtml(s.title)}</a>${s.draft ? ' <span class="at-draft">Draft</span>' : ""}${s.line ? `<small>${escapeHtml(s.line)}</small>` : ""}</span>`;
      return item;
    }));
    $("survey-toc").hidden = false;
  }

  /* The review packet's button, in the report's toolbar (js/survey-packet.js).
     The toolbar's packet part is emptied first, so a new report never
     shows two buttons. */
  function mountPacket(survey) {
    const tools = $("survey-packet-tools");
    tools.replaceChildren();
    const packet = window.HubSurveyPacket;
    if (!packet || typeof packet.mount !== "function") return;
    try {
      packet.mount(tools, survey);
    } catch (error) {
      console.warn("The review packet button could not be added:", error);
    }
  }

  /* Take a finished survey off the plate (its map layers, facts, report and
     list of sections), keeping the form as it is. */
  function clearResults() {
    lastReport = null;
    resultLayer.clearLayers();
    $("report").hidden = true;
    $("survey-toc").hidden = true;
    $("survey-key").innerHTML = surveyKeyHtml(null);
    $("map-caption").textContent = draftMapCaption();
    $("findings-body").innerHTML = '<p class="empty-state">No survey on screen. Choose <strong>Run site survey</strong> to run this scenario on today\'s data.</p>';
    $("run").textContent = "Run site survey";
    if (reviewsPanel && reviewsPanel.setSaveEnabled) reviewsPanel.setSaveEnabled(false);
    drawDraft();
    updateWhere();
  }

  /* The map's caption before a survey runs. */
  function draftMapCaption() {
    return "The main withdrawal point (red ring) and any other points as they are placed, over Missouri's counties, with the area within 30 miles of the state line on both sides (pale tint). \"Place on map\" lets the next click set a point; a click never moves the map. County and state lines: U.S. Census Bureau.";
  }

  /* The last survey run in this browser tab, or null. Anything that does not
     look like a finished report (an older format, a damaged copy) is ignored. */
  function savedReport() {
    try {
      const report = JSON.parse(sessionStorage.getItem(LAST_REPORT_KEY) || "null");
      return isWholeReport(report) ? report : null;
    } catch (error) {
      return null;
    }
  }

  /* True for a whole survey result (what the Python analysis returns). */
  function isWholeReport(report) {
    return Boolean(report && report.ok && report.request && Array.isArray(report.sections) && report.map
      && Array.isArray(report.headline) && report.graphics && report.scenario);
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

  /* Put a scenario in the form and center the map on its main point. */
  function putScenario(scenario) {
    fillForm(scenario);
    if (Number.isFinite(Number(scenario.lat)) && Number.isFinite(Number(scenario.lon))) {
      map.setView([Number(scenario.lat), Number(scenario.lon)], 10, { animate: false });
    }
  }

  /* A saved survey was opened (from a file or the recent list): put its
     scenario in the form and run it again on today's data, then show what
     changed since it was saved. */
  function openSaved(pkg) {
    if (!pkg || !pkg.scenario) return;
    putScenario(pkg.scenario);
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

  // ---- For the review packet and run receipt: window.HubSurvey -----------------------------------
  /* The same path as a saved survey (putScenario, then runSurvey), for a
     run reopened from its receipt (js/survey-packet.js). */
  window.HubSurvey = Object.freeze({
    /* Run a scenario on today's data: a promise of the finished result. */
    run(scenario) {
      if (!root) return Promise.reject(new Error("Plate 7, Site survey, is not open."));
      if (!scenario || typeof scenario !== "object") return Promise.reject(new Error("There is no scenario to run."));
      putScenario(scenario);
      setStatus("Running the survey again with today's data...");
      return runSurvey().then((report) => {
        if (!report) throw new Error(lastProblem || "The survey could not run.");
        return report;
      });
    },
    /* Show a scenario and a finished result without running anything:
       true when result is a whole survey result and is now on screen;
       false when it is not (the results are cleared for the caller's own). */
    show(scenario, result) {
      if (!root || !scenario) return false;
      putScenario(scenario);
      if (!isWholeReport(result)) { clearResults(); return false; }
      showReport({ ...result, entered: result.entered || scenario });
      return true;
    },
    /* The survey on screen: { scenario, result, address }, or null. */
    current() {
      return surveyOf(lastReport);
    },
    /* The empty box at the top of the plate for a reopened run. */
    runSlot() {
      return root ? $("survey-run") : null;
    },
  });

  /* What the address asks for, besides a site to fill in: a run to reopen
     (run=, from a run receipt link) and a section to open at (section=7.4,
     the return trip from Plate 8). Each value is acted on once. */
  function followAddress(params) {
    const p = params || {};
    if (p.run && p.run !== reopenedRun) {
      reopenedRun = p.run;
      const packet = window.HubSurveyPacket;
      if (packet && typeof packet.reopen === "function") {
        try {
          packet.reopen(p);
        } catch (error) {
          console.warn("The run could not be reopened:", error);
        }
      }
    }
    if (p.section && p.section !== openedSection) {
      openedSection = p.section;
      openSection(p.section);
    }
  }

  /* Bring a numbered section ("7.4") into view and put focus on its
     heading, when the survey on screen has it. */
  function openSection(no) {
    const id = (reportSections(lastReport || { sections: [] }).find((s) => s.no === no) || {}).id;
    const heading = id && $(`group-${id}-h`);
    if (!heading || $("report").hidden) return;
    requestAnimationFrame(() => {
      heading.scrollIntoView({ block: "start" });
      heading.focus({ preventScroll: true });
    });
  }

  // ---- The view, as the shell expects it (docs/FRONTEND.md) ---------------------------------
  Hub.views.survey = {
    id: "survey",
    label: "Site survey",
    mount(container, params) {
      root = container;
      root.innerHTML = TEMPLATE;
      // The head's date: the day of the last nightly data refresh, in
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
      setUpBlanks();
      setUpMap();
      $("map-caption").textContent = draftMapCaption();
      drawExtras();
      wireForm();
      updateMonths();
      setUpSavedSurveys();
      // A run receipt link opens that run (js/survey-packet.js), not the
      // last survey of this browser tab.
      const reopening = Boolean(params && params.run);
      if (reopening || !restoreLastReport()) startEngine();
      fillFromAddress(params);
      followAddress(params);
    },
    update(params) {
      fillFromAddress(params);
      followAddress(params);
    },
    shown() {
      // The map may have been resized while this plate was hidden.
      if (map) map.invalidateSize({ animate: false });
      if (ticks) ticks.draw();
    },
  };
})();
