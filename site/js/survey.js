/*
  The Site survey tab: connects what someone enters (written as a sentence),
  the map, the analysis engine, the report, its drawdown section, the review
  packet and the saved surveys. (This was app.js when the site was a single
  page.)

  What the survey is for: it gathers the public facts that bear on the
  questions in § 640.406 RSMo (the Water Preservation Act, 2025) for a
  what-if someone describes: where water would be taken, where it would be
  used, how much and when. It never decides a permit, and nothing in it
  rates the place or the amount.

  The tab: its head, then a column at the left with the scenario written as a
  sentence whose underlined words are the form's own fields ("Withdraw
  1,000,000 gallons a day at 39.13274, -94.43694 in Jackson County, all 12
  months, searching 2 miles around it and 30 river miles up and down the
  river."), the drawdown line ("Include drawdown (draft): a well ... feet
  deep, pumping for ... days."), "Change more" (other withdrawal points,
  place of use, peak rate, months, source, how it would be moved) and "Open a saved
  survey"; under it, once a survey has run, "Facts at a glance" (page one's six
  bold answers) and "The report" (its sections and appendices). At the right:
  the map (Figure 1) with its key, then the report and the saved surveys.

  Order of a site survey:
    1. Check the form: the main withdrawal point must be a Missouri
       latitude and longitude; up to 4 more withdrawal points (also in
       Missouri), an optional place of use (anywhere), the amount, months,
       source and way of moving it as described, the search settings, and the
       drawdown settings (scenario.drawdown, below).
    2. Ask Python which data files are needed, and download them.
    3. Ask the live services for the river trace, which of its gages are on
       the same river, where the water runs into a bigger river, the land that
       drains to the point, the gages on streams that join above it, and
       current readings; and download the daily flow histories of the gages
       on the trace.
    4. Run the survey in Python.
    5. Show the answers, the map and the full report (js/render.js), hand the
       drawdown places to the drawdown engine (js/survey-drawdown.js) and
       the report's toolbar to the review packet (js/survey-packet.js), and
       keep a copy for the printable report page (report.html) and for "Save
       this survey".

  Drawdown uses the Drawdown tool's engine, not Python: the survey no longer
  asks Python for its drawdown screening (analysis/drawdown.py), whose code
  and tests stay (DEC-86). The scenario keeps the settings as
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
    runAgain()             run the survey on screen again with newer data,
                           leaving the form as the visitor has it
    formNow(), putForm(form)   the form as it is, and the same put back
                           after a reload (both for js/shell.js)
    current()              the survey on screen, { scenario, result, address },
                           or null
    runSlot()              the empty box at the top of the tab for a
                           reopened run's saved results and its comparison
  When the tab opens with run= in its address (a run receipt link), it
  calls HubSurveyPacket.reopen(params).

  The Python engine is started the first time this tab is opened, never
  before (see engine.js). One exception: when this browser tab already ran
  a survey (for example the visitor opened the printable report or Drawdown
  and came back), the survey shows again from session storage, with the form
  filled in as it was, and Python starts only when a new survey is run.

  The address can carry a site to fill in, for example
  #/survey?lat=39.13274&lon=-94.43694, the rest of the scenario (written
  there when a survey finishes; see "The address" below) and a part of the report to open at
  (section=drawdown, the return trip from Drawdown; older links say
  section=7.4 and still work). The survey runs only when the visitor
  chooses "Run site survey".
*/
"use strict";

(function () {
  const SAMPLE_SITE = { lat: "39.13274", lon: "-94.43694" };
  // Must match GRID_LAYERS in analysis/query.py.
  const GRID_LAYERS = ["water_wells", "population_blocks", "karst"];
  // Missouri's extent, the first check of typed coordinates (wellOutside and
  // then the engine check each withdrawal point against the state line).
  const MISSOURI = { south: 35.99, north: 40.62, west: -95.78, east: -89.09 };
  // How many withdrawal points may be added after the main one.
  const MAX_EXTRA_POINTS = 4;
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  // Where the last finished survey is kept for this browser tab. The
  // printable report page (report.html) reads the same key.
  const LAST_REPORT_KEY = "wdh-last-report";
  // What is said offline (Hub.offline) when this computer lacks Python, or the data files around the point.
  const NO_ANALYSIS = "The Site survey's analysis is not saved on this computer yet, and there is no internet connection to download it. Connect to the internet, then run the survey.";
  const NO_PLACE_DATA = "Some of the data for this place are not saved on this computer, and there is no internet connection. Your scenario is fine. Connect to the internet and run the survey again.";
  // Where the form is kept when the visitor leaves the page with changes that have not run (keepTyped).
  const TYPED_KEY = "wdh-survey-form";
  // The printable report, opened in a new tab, has no copy of its own: it asks the survey's tab for the one its link names.
  const ASK_REPORT = "BroadcastChannel" in window ? new BroadcastChannel(LAST_REPORT_KEY) : null;
  // The search radius and river trace offered in the sentence (the same
  // ranges the engine accepts: 0.5 to 5 miles, 5 to 100 river miles).
  const RADIUS_CHOICES = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
  const TRACE_CHOICES = Array.from({ length: 20 }, (_, i) => 5 * (i + 1));
  // The drawdown settings' limits, the same as the Drawdown tool's (drawdown/js/lib/units.js),
  // so a value handed over is never changed there.
  const DEPTH_FT = { min: 20, max: 3500 };
  const PUMP_DAYS = { min: 1, max: 365 };
  const PUMP_GPD = { min: 100, max: 20000000 };   // the amounts Drawdown works out (drawdown/js/lib/units.js)

  let root = null;        // this tab's <section>
  let map = null;
  let bandLayer = null;   // the 30-mile band on each side of the state line
  let siteLayer = null;   // the points being placed, before a survey runs
  let resultLayer = null; // a finished survey's map layers
  let stateRings = [];    // the state outline, for wellOutside; empty until it has loaded
  let outlineRead = null; // settles when the outline has loaded, or cannot be
  let lastReport = null;
  let shownFor = null;    // what the form said when the results on screen were asked for (formText)
  let picking = null;     // which point the next map click places: "main", "end" or "extra-<n>"
  let ticks = null;       // the degree ticks on the map's frame
  let extras = [];        // the other withdrawal points, as typed: [{ lat, lon }]
  const pixelSizes = new Map();   // pixelSize() when a point was set from the map, by "lat,lon" as in its boxes (showPixelNotes)
  let reviewsPanel = null;
  let appVersion = "not available";
  let opened = null;      // the saved survey opened last, which the results may be compared with
  let running = false;    // a survey is running now
  let drawing = 0;        // the number of the report being drawn; it goes up when something else takes the report's place (drawReport)
  let drawn = Promise.resolve();   // settles when the report asked for last is all on the page
  let lastProblem = "";   // why the last survey did not finish, in words
  let reopenedRun = null; // the run= value already handed to HubSurveyPacket.reopen
  let openedSection = ""; // the section= value already opened

  // Every element of this tab is looked up inside its own section.
  const $ = (id) => root.querySelector(`#${id}`);

  // ---- The plate's contents -----------------------------------------------------------
  // The head is the atlas plate head (HubUI.headHtml): the title with the date of the data the survey reads, the sentence and a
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
      aside: "The survey never decides a permit and rates nothing. It runs in your browser; only the main withdrawal point's location is sent, to the public USGS and NOAA services that trace the river, read current flows and estimate the low flow.",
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
              <span class="sv-with-comma"><input id="lat" name="lat" class="sv-blank sv-blank--coord" size="8" inputmode="decimal" autocomplete="off" placeholder="latitude" aria-label="Main withdrawal point, latitude" aria-describedby="coord-help" required>,</span>
              <input id="lon" name="lon" class="sv-blank sv-blank--coord" size="9" inputmode="decimal" autocomplete="off" placeholder="longitude" aria-label="Main withdrawal point, longitude" aria-describedby="coord-help" required>
              <span id="scenario-where">in Missouri</span>,
              <span class="sv-with-comma"><button type="button" id="months-blank" class="sv-blank sv-blank--choice" aria-controls="scenario-more" aria-describedby="months-blank-help">all 12 months</button>,</span>
              searching <span data-blank="radius"></span> around it and <span data-blank="trace"></span> up and down the river.</p>
            <p id="coord-help" class="help">Decimal degrees, such as 39.13274 and -94.43694. You can paste both into the latitude.</p>
            <p id="gpd-help" class="visually-hidden">Compared with river flows, and the pumping rate for drawdown.</p>
            <p id="months-blank-help" class="visually-hidden">Opens the months of use, under Change more.</p>
            <div class="button-row button-row--pair">
              <button type="button" id="pick" class="button button--secondary" aria-pressed="false">Place on map</button>
              <button type="button" id="use-center" class="button button--secondary">Use map center</button>
            </div>
            <!-- How exact the point set from the map is (showPixelNotes). The status says it too, but sits below the window here. -->
            <p id="pixel-note" class="help sv-pixel-note"></p>
            <p class="help"><button type="button" id="sample" class="link-button">Fill in the sample site (Missouri River near Sugar Creek)</button></p>

            <!-- Drawdown, from the Drawdown tool's engine. -->
            <div class="sv-dd-field">
              <input type="checkbox" id="drawdown" name="drawdown" aria-describedby="drawdown-help">
              <p class="sv-sentence sv-sentence--dd"><label for="drawdown">Include drawdown <span class="sv-check__draft">(draft)</span>:</label>
                a well <input id="dd-depth" name="dd-depth" class="sv-blank sv-blank--short" size="9" inputmode="numeric" autocomplete="off" placeholder="suggested" aria-label="Well depth for drawdown, feet (blank: the tool suggests one)" aria-describedby="drawdown-help">
                feet deep, pumping for
                <input id="dd-days" name="dd-days" class="sv-blank sv-blank--short" size="4" inputmode="numeric" autocomplete="off" placeholder="180" aria-label="Days of pumping for drawdown" aria-describedby="drawdown-help">
                days.</p>
              <p id="drawdown-help" class="help">Off unless chosen. A blank depth lets the Drawdown tool suggest the depth a large well there would use. Blank days: the months of use at 30.4 days a month, or 180 days for all 12 months.</p>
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
                <p class="help" id="more-help">Each must be in Missouri. The amount is for all the points together, and the comparisons put all of it at the first point. The survey checks each one's distance from the state line and its county.</p>
                <ol id="extra-list" class="point-list"></ol>
                <button type="button" id="add-point" class="button button--secondary button--wide">Add another withdrawal point</button>
              </fieldset>

              <fieldset class="form-group" id="end-use">
                <legend>Place of use <span class="unit">(optional; may be outside Missouri)</span></legend>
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
                  <button type="button" id="end-clear" class="button button--secondary">Clear place of use</button>
                </div>
                <p id="end-pixel-note" class="help sv-pixel-note"></p>
                <div class="field">
                  <label for="end-desc">Use, as described <span class="unit">(optional)</span></label>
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
                <legend>Source and how it would be moved, as described</legend>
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
                    <label for="transport">How it would be moved</label>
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
          <!-- Says so when the results on screen are for another scenario than the form's (checkMatch). -->
          <p class="sv-stale" data-stale role="status"></p>
        </section>

        <!-- The report's sections and appendices, each with a short fact. -->
        <nav class="sv-part sv-toc" id="survey-toc" aria-labelledby="survey-toc-title" hidden>
          <h3 id="survey-toc-title" class="sv-rh">The report</h3>
          <ol id="survey-toc-list" class="sv-toc__list"></ol>
        </nav>

        <!-- Facts at a glance (focus moves here when a survey ends). -->
        <section class="sv-part panel--findings" aria-labelledby="results" id="findings">
          <h3 id="results" class="sv-rh" tabindex="-1">Facts at a glance</h3>
          <p class="sv-stale" data-stale></p>
          <div id="findings-body">
            <p class="empty-state">Describe the scenario and choose <strong>Run site survey</strong>. You will get six answers on one page: where the point is, how the amount compares with the river, who else uses water here, how the groundwater stands, what a well would do, and whether there is a drought. The full report follows, and you can save it as a PDF.</p>
          </div>
        </section>
      </div>

      <div class="sv-main">
        <!-- A reopened run (a run receipt link): its saved results and the
             re-check, drawn by js/survey-packet.js. -->
        <section id="survey-run" class="sv-run" aria-label="Reopened run" hidden></section>

        <!-- Figure 1: the map, in the plate frame, with its key. Everything
             on it is also in the tables. -->
        <section class="sv-mapsec" aria-labelledby="map-title">
          <h3 id="map-title" class="visually-hidden">Map of the point and what is around it</h3>
          <figure class="at-figure sv-mapfig">
            <div class="hub-mapframe">
              <div id="map" class="map hub-map" role="region" aria-label="Map. Arrow keys pan, plus and minus zoom. Every feature on the map is also listed in the results tables."></div>
              <div class="hub-ticks" aria-hidden="true"></div>
            </div>
            <div class="sv-mapkey" role="group" aria-labelledby="survey-key-title">
              <h4 class="sv-mapkey__title" id="survey-key-title">Map key</h4>
              <div id="survey-key">${surveyKeyHtml(null)}</div>
            </div>
            <figcaption class="at-caption"><b class="at-caption__no">Figure 1.</b> <span class="at-caption__title">${SURVEY_MAP_TITLE}</span> <span class="at-caption__text" id="map-caption"></span></figcaption>
          </figure>
        </section>

        <!-- The full report: page one, sections 1 to 6 and appendices A to E. -->
        <section id="report" class="sv-report" aria-labelledby="report-title" hidden>
          <p class="sv-stale" data-stale></p>
          <div class="report__head">
            <h3 id="report-title" class="sv-rh" tabindex="-1">The report</h3>
            <div class="button-row sv-report__tools">
              <a id="open-print" class="button button--primary" href="report.html">Open printable report (PDF)</a>
              <button type="button" id="download-csv" class="button button--secondary">Download tables (CSV)</button>
              <!-- The review packet's button (js/survey-packet.js). -->
              <span id="survey-packet-tools" class="sv-packet-tools"></span>
            </div>
          </div>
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

  /* Runs on every change of the form, typed or filled in, and at the end of a run. */
  function formChanged() {
    settleFormError();
    checkMatch();
    showPixelNotes();
  }

  /* What the form says now as text, whether or not a survey could run on it, to tell whether two scenarios are the same.
     Numbers count by their value ("1,000,000" is "1000000"), and the drawdown settings only when drawdown is on. */
  function formText() {
    const plain = (typed) => { const text = String(typed).trim(), value = Number(text.replace(/,/g, "")); return text && Number.isFinite(value) ? value : text; };
    const boxes = (...ids) => ids.map((id) => plain($(id).value));
    return JSON.stringify([
      boxes("lat", "lon", "gpd", "radius", "trace", "end-lat", "end-lon", "end-desc", "peak", "source-type", "transport"),
      extras.map((p) => [plain(p.lat), plain(p.lon)]).filter(([lat, lon]) => lat !== "" || lon !== ""),
      [...root.querySelectorAll('input[name="months"]:checked')].map((box) => box.value),
      $("drawdown").checked && boxes("dd-depth", "dd-days"),
    ]);
  }

  /* When the form no longer describes the results on screen, say so beside the status, above the facts and above the report; say
     nothing once it does again. */
  function checkMatch() {
    const shown = lastReport && lastReport.request;
    let text = "";
    if (shown && !running && !$("report").hidden && formText() !== shownFor) {
      const amount = shown.gpd === null || shown.gpd === undefined ? "no amount entered" : `${Number(shown.gpd).toLocaleString("en-US")} gallons a day`;
      text = `These results are for the earlier scenario (${Number(shown.lat).toFixed(5)}, ${Number(shown.lon).toFixed(5)}; ${amount}). Run the survey again to update them.`;
    }
    for (const line of root.querySelectorAll("[data-stale]")) if (line.textContent !== text) line.textContent = text;
  }

  // The message under a field now: { field, text, typed (typedIn), help (its aria-describedby before), found (by readForm),
  // address (showAddressProblem) }
  let problem = null;

  /* What is typed in the box that could mend a problem, or in the two: a point the engine refuses may have either number wrong. */
  function typedIn({ field, found }) {
    const boxes = !found && /lat$/.test(field) ? [field, field.replace(/lat$/, "lon")] : [field];
    return boxes.map((id) => $(id).value).join();
  }

  /*
    Say why the survey cannot run (announced at once: role="alert"). With a
    field, the message goes right under that field's own sentence or group, the
    field is marked, tied to the message and gets the focus ("Change more"
    opens first when the field is in it). With none (a file that did not
    download), nothing is marked and the message goes under the Run button.
  */
  function showFormError(text, field, found = false) {
    clearFormError();
    lastProblem = text;
    const box = $("form-error"), input = field && $(field);
    if (input) {
      if ($("scenario-more").contains(input)) showMore(true);
      putUnder(input, { field, text, found });
      input.setAttribute("aria-invalid", "true");
    }
    box.textContent = text;
    if (input) input.focus();
    box.scrollIntoView({ block: "nearest" });
  }

  /* Move the message's box under a field's own sentence or group, and tie it to the field. */
  function putUnder(input, about) {
    const help = input.getAttribute("aria-describedby");
    (input.closest(".field-pair") || input.closest(".field, .month-grid, .sv-sentence")).after($("form-error"));
    problem = { ...about, typed: typedIn(about), help };
    input.setAttribute("aria-describedby", help ? `form-error ${help}` : "form-error");
  }

  /* The point in the address can't be used. The status says so, and aloud, but sits below the first screen: the same words
     go under the point. Nothing in the form is wrong, so no field is marked, and the keyboard and the page stay. */
  function showAddressProblem(text) {
    clearFormError();
    putUnder($("lat"), { field: "lat", text, address: true });
    $("form-error").removeAttribute("role");   // not said aloud twice
    $("form-error").textContent = text;
  }
  function clearAddressProblem() {
    if (problem && problem.address) clearFormError();
  }

  /* Take the message away, and the mark from its field. Its own place is under the Run button. */
  function clearFormError() {
    $("form-error").textContent = "";
    $("form-error").setAttribute("role", "alert");
    $("run").after($("form-error"));
    const input = problem && $(problem.field);
    if (input) {
      input.removeAttribute("aria-invalid");
      if (problem.help) input.setAttribute("aria-describedby", problem.help);
      else input.removeAttribute("aria-describedby");
    }
    problem = null;
  }

  /* The message goes once its field is changed, or once readForm() no longer finds that problem. */
  function settleFormError() {
    if (problem && (typedIn(problem) !== problem.typed || (problem.found && readForm().error !== problem.text))) clearFormError();
  }

  /* The field the engine's sentence is about, or null (a file that did not download is no field's fault). */
  function fieldOfProblem(text) {
    const point = /Withdrawal (\d)/.exec(text);
    if (point && point[1] !== "1") return `extra-${Number(point[1]) - 2}-lat`;
    if (/Place of use/.test(text)) return "end-lat";
    if (/peak rate/.test(text)) return "peak";
    return /The site|Withdrawal 1/.test(text) ? "lat" : null;
  }

  /* Start the Python engine in the background and say in the status line when it is ready (or that
     it could not start). "Ready" never replaces what the status has said since, such as why a saved survey did not run. */
  function startEngine() {
    const starting = "Starting the analysis engine...";
    setStatus(starting);
    engine.load()
      .then(() => { if ($("engine-status").textContent === starting) setStatus("Ready. The analysis runs in your browser."); })
      .catch((error) => {
        console.error(error);
        setStatus(Hub.offline() ? NO_ANALYSIS : "The analysis engine could not start in this browser. Try a current version of Edge, Chrome, Firefox or Safari.");
      });
  }

  /* The published version of the app (the fingerprint of its files stamped
     into sw.js), kept in saved surveys. "dev" on a copy that was not published; "not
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
    outlineRead = Hub.file("missouri_outline.geojson").then((outline) => { stateRings = ringsOf(outline); }).catch(() => {});
    // The band 30 miles wide on each side of the state line (§ 640.406.2(1)
    // and .3), from the detailed state line, or the simpler outline.
    siteFile("missouri_line.geojson").catch(() => siteFile("missouri_outline.geojson"))
      .then((line) => drawBorderBand(map, bandLayer, line))
      .catch(() => {});
    ticks = Hub.ui.frameTicks(map, root.querySelector(".hub-ticks"));

    // "Place on map": the next map click sets the chosen point. Before there is a main point (and with no report on the
    // map), a click sets that one without the button.
    map.on("click", (event) => {
      const first = !$("lat").value.trim() && !$("lon").value.trim() && $("report").hidden && !running;
      if (!picking && !first) return;
      const target = picking || "main";
      placePoint(target, event.latlng.lat, event.latlng.lng, pixelSize());
      setPicking(null);
      // Back to the form, on the point's latitude, so the value can be checked.
      const field = target === "main" ? "lat" : target === "end" ? "end-lat" : `${target}-lat`;
      if ($(field)) $(field).focus();
    });
  }

  /* How much ground one pixel of the map covers now, such as "0.8 mile"; "" when it is a tenth of a mile or less. */
  function pixelSize() {
    const middle = map.getSize().divideBy(2);
    const miles = map.distance(map.containerPointToLatLng(middle), map.containerPointToLatLng(middle.add([1, 0]))) / 1609.344;
    return miles > 0.1 ? `${miles.toFixed(1)} mile${miles < 1.05 ? "" : "s"}` : "";
  }

  /* Under each point's buttons, how exact it is, for as long as its boxes hold what the map gave. */
  function showPixelNotes() {
    for (const line of root.querySelectorAll(".sv-pixel-note")) {
      const point = line.id.replace("pixel-note", "");   // "", "end-" or "extra-0-", as its boxes' ids begin
      const size = pixelSizes.get(`${$(`${point}lat`).value},${$(`${point}lon`).value}`);
      line.textContent = size ? `One pixel was about ${size} when this point was placed. Zoom in, press Place on map and click again for a closer point.` : "";
    }
  }

  /* The "Place on map" button of a point. */
  function pickButton(target) {
    return target === "main" ? $("pick") : target === "end" ? $("end-pick") : $(`${target}-pick`);
  }

  /* "Place on map": the next map click sets the chosen point (target), or
     null to stop. Meanwhile clicks pass through the symbols on the map
     (.is-picking in survey.css), and Escape or the same button cancels
     (cancelPicking). Keyboard users type the coordinates instead (or use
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
      map.closePopup();   // an open one would be in the way
      root.querySelector(".sv-mapfig .hub-mapframe").scrollIntoView({ block: "nearest" });   // stays put when the map is in view
      setStatus("Click the map to place the point, or press Escape to cancel.");
    }
    $("map").classList.toggle("is-picking", Boolean(target));
  }

  /* Stop placing and leave the point as it was; the keyboard goes back to its button. */
  function cancelPicking() {
    const button = pickButton(picking);
    setPicking(null);
    setStatus("Placing canceled. The point was not changed.");
    if (button) button.focus();
  }

  /* A point's "Place on map" button was pressed: place that point, or cancel when it is the one being placed. */
  function pressPick(target) {
    if (picking === target) cancelPicking();
    else setPicking(target);
  }

  /* Put a point's coordinates in the form (five decimals) and redraw the
     points on the map. size: pixelSize() when the map gave them. */
  function placePoint(target, lat, lon, size = "") {
    const latText = Number(lat).toFixed(5), lonText = Number(lon).toFixed(5);
    const note = size ? ` At this zoom one pixel is about ${size}. Zoom in, press Place on map and click again for a closer point.` : "";
    pixelSizes.set(`${latText},${lonText}`, size);
    if (target === "main") {
      $("lat").value = latText; $("lon").value = lonText;
      setStatus(`Main withdrawal point set to ${latText}, ${lonText}.${note}`);
    } else if (target === "end") {
      $("end-lat").value = latText; $("end-lon").value = lonText;
      setStatus(`Place of use set to ${latText}, ${lonText}.${note}`);
    } else {
      const index = Number(target.split("-")[1]);
      extras[index] = { lat: latText, lon: lonText };
      $(`${target}-lat`).value = latText; $(`${target}-lon`).value = lonText;
      setStatus(`Withdrawal ${index + 2} set to ${latText}, ${lonText}.${note}`);
    }
    drawDraft();
    updateWhere();
  }

  /* Draw the points typed or placed so far (before a survey runs): the main
     point as the red ring, the others as on the results map. */
  function drawDraft() {
    formChanged();   // points filled in from the map, an address or a saved survey come through here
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

  // ---- The address ----------------------------------------------------------------------
  /*
    A finished survey's scenario is in the address, so a copied link fills in
    the same form for someone else; it never runs by itself. Left out: the
    description of the use, which is the visitor's own words.
      #/survey?lat=..&lon=..&gpd=..&radius=..&trace=..&months=6,7,8
               &drawdown=yes&depth=..&days=..
               &more=lat,lon lat,lon&use=lat,lon&peak=..&source=..&transport=..
    A link with only lat and lon (an older one, or from Drawdown) fills in
    the main point and leaves the rest of the form as it is.
  */
  const ADDRESS_KEYS = ["lat", "lon", "gpd", "radius", "trace", "months", "drawdown", "depth", "days", "more", "use", "peak", "source", "transport"];

  /* The number a text is, or null. Commas count only where people put them in a large number, as in 1,000,000. */
  function numberIn(text) {
    const typed = text.trim(), value = Number(/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(typed) ? typed.replace(/,/g, "") : typed);
    return typed && Number.isFinite(value) ? value : null;
  }

  /* The scenario an address asks for. An address can come from anyone, so each setting is taken only as the form could hold
     it, and leftOut names the others in words. What the form itself explains (a point outside Missouri) is for readForm(). */
  function scenarioOf(p) {
    const leftOut = [];
    // What a setting that can hold several values gives, each value read by its own rule (null: can't be used).
    const list = (key, name, between, read, most = Infinity) => {
      const asked = String(p[key] ?? "").split(between).filter(Boolean), taken = asked.map(read).filter((v) => v !== null).slice(0, most);
      if (taken.length < asked.length) leftOut.push(name);
      return taken;
    };
    const one = (key, name, read) => list(key, name, undefined, read)[0] ?? null;
    const number = (least, most = Infinity) => (v) => { const n = numberIn(v); return n !== null && n >= least && n <= most ? n : null; };
    const choice = (id) => (v) => ([...$(id).options].some((option) => option.value === v) ? v : null);
    const month = (v) => (Number.isInteger(Number(v)) && number(1, 12)(v)) || null;
    const point = (v) => { const pair = v.split(",").map(numberIn); return pair.length === 2 && !pair.includes(null) ? { lat: pair[0], lon: pair[1] } : null; };
    return {
      lat: p.lat, lon: p.lon, gpd: one("gpd", "amount", number(0)),
      radius_mi: one("radius", "search radius", number(RADIUS_CHOICES[0], RADIUS_CHOICES.at(-1))),
      trace_mi: one("trace", "river trace", number(TRACE_CHOICES[0], TRACE_CHOICES.at(-1))),
      months: list("months", "months of use", ",", month),
      drawdown: {
        enabled: one("drawdown", "drawdown", (v) => (["yes", "no"].includes(v) ? v : null)) === "yes",
        depth_ft: one("depth", "well depth", number(DEPTH_FT.min, DEPTH_FT.max)),
        days: one("days", "days of pumping", number(PUMP_DAYS.min, PUMP_DAYS.max)), days_basis: p.days ? "entered" : "months",
      },
      withdrawals: list("more", "other withdrawal points", " ", point, MAX_EXTRA_POINTS), end_use: one("use", "place of use", point),
      peak_gpm: one("peak", "peak rate", number(0)), source_type: one("source", "source", choice("source-type")),
      transport: one("transport", "how it would be moved", choice("transport")), leftOut,
    };
  }

  /* The address's settings as one text, to tell whether two addresses ask for the same. */
  const settingsText = (p) => JSON.stringify(ADDRESS_KEYS.map((key) => String((p && p[key]) ?? "")));

  let addressDone = "";   // the last address filled in or written here (settingsText)
  let addressSaid = "";   // what the status last said about an address

  /* Write a finished survey's scenario in the address. A reopened run's own link (run=) stays while that run is on the tab. */
  function writeAddress(scenario, section = null) {
    const now = new URLSearchParams($("survey-run").hidden ? "" : location.hash.split("?")[1] || ""), settings = settingsOf(scenario);
    clearAddressProblem();
    addressDone = settingsText(settings);
    Hub.ui.setAddress("survey", { ...settings, section, run: now.get("run"), recheck: now.get("recheck") });
  }

  /*
    A survey can finish while the visitor is on another tab, and then its address can't be written: the step of the browser's
    history it was started from still names the scenario before. So that step keeps the scenario that was run (when it
    starts), and Back to it is known from a link to the one before (fillFromAddress). It also outlasts a reload.
  */
  function markStep(scenario) {
    if (!root.hidden) history.replaceState({ ...history.state, surveyRun: settingsText(settingsOf(scenario)) }, "");
  }

  function sayOfAddress(text) {
    addressSaid = text;
    setStatus(text);
  }
  /* The address's point can't be used: why, and what to do. */
  function sayUnusable(p) {
    const said = [p.lat, p.lon].filter(Boolean).join(", ").slice(0, 60);
    sayOfAddress(`${said ? `The point in this address (${said}) can't be used` : "This address has no withdrawal point"}. It needs a Missouri latitude and longitude. Enter the point in the form.`);
    showAddressProblem(addressSaid);
  }
  /* The address is in the form: what ("point" or "scenario"), and whether it has run. */
  function sayFilled(what) {
    const ran = lastReport && formText() === shownFor;
    sayOfAddress(`The ${what} in this address is in the form.${ran ? "" : ` It has not run yet. Choose "${$("run").textContent}".`}`);
  }
  /* The same for a scenario just filled in (scenarioOf), which the form may not hold whole, or may not be able to run. */
  function sayFilledWith({ leftOut }) {
    const { error } = readForm();
    if (leftOut.length) sayOfAddress(`Part of this address can't be used: ${leftOut.join(", ")}. The rest is in the form. Check the form before you run it.`);
    else if (error) sayOfAddress(`The scenario in this address is in the form, but it can't run as it is. ${error}`);
    else sayFilled("scenario");
  }

  /* Fill in the form from the address, once per address, so coming back to the tab never overwrites what the visitor has
     typed since. An address without settings (the tab's own link) is given those of the survey on screen, and so is the one
     that survey was started from (markStep). */
  function fillFromAddress(params) {
    const shown = lastReport && (lastReport.entered || lastReport.request), ran = shown && settingsText(settingsOf(shown)), done = addressDone;
    let p = params || {};
    if (ran && history.state && history.state.surveyRun === ran && settingsText(p) !== ran) {
      writeAddress(shown);
      p = settingsOf(shown);
    }
    if (!ADDRESS_KEYS.some((key) => p[key])) {
      // What was said of an earlier address is out of date. A bad one is said again if the visitor goes back to it.
      if (addressSaid && $("engine-status").textContent === addressSaid) setStatus("Ready.");
      if (problem && problem.address) addressDone = "";
      clearAddressProblem();
      // While another survey runs, the one before is not what this tab shows; the new one is written when it has finished.
      if (shown && !running && !p.run && !p.section) writeAddress(shown);
      return;
    }
    if (settingsText(p) === done) return;
    clearAddressProblem();
    addressDone = settingsText(p);
    const lat = Number(p.lat), lon = Number(p.lon);
    if (!p.lat || !p.lon || !(lat >= MISSOURI.south && lat <= MISSOURI.north && lon >= MISSOURI.west && lon <= MISSOURI.east) || wellOutside(lat, lon)) {
      sayUnusable(p);
      return;
    }
    const pointOnly = ADDRESS_KEYS.slice(2).every((key) => !p[key]);
    const isPoint = (a, b) => Number(a).toFixed(5) === lat.toFixed(5) && Number(b).toFixed(5) === lon.toFixed(5);
    // Already in the form (the survey on screen, coming back from Drawdown or after a reload): leave it.
    const form = readForm();
    if (pointOnly ? isPoint($("lat").value, $("lon").value) : !form.error && settingsText(settingsOf(form)) === addressDone) {
      // Drawdown's link back names only the point. The address then says the rest of the survey on screen too.
      if (pointOnly && shown && !p.run && isPoint(shown.lat, shown.lon)) writeAddress(shown, p.section);
      // What the status said of an earlier address is out of date.
      if (addressSaid && $("engine-status").textContent === addressSaid) sayFilled(pointOnly ? "point" : "scenario");
      return;
    }
    const view = [map.getCenter(), map.getZoom()], asked = scenarioOf(p);
    if (pointOnly) fillSite(lat, lon);
    else {
      fillForm(asked);
      sayFilledWith(asked);
    }
    map.setView([lat, lon], 10, { animate: false });
    // On opening, the state outline has not loaded yet. A point it then shows to be outside Missouri leaves the form again,
    // unless the visitor has changed the form since. Another point there is only said: the form keeps it, to be moved.
    const filled = formText(), early = !stateRings.length;
    outlineRead.then(() => {
      if (running) return;
      const asFilled = formText() === filled;
      if (!wellOutside(lat, lon) || !isPoint($("lat").value, $("lon").value)) {
        if (early && asFilled && !pointOnly && $("engine-status").textContent === addressSaid) sayFilledWith(asked);
        return;
      }
      if (asFilled) {
        fillForm(shown || { gpd: 1_000_000 });
        if (shown) siteLayer.clearLayers();   // its points are on the map already
        map.setView(...view, { animate: false });
      }
      sayUnusable(p);
    });
  }

  // ---- The other withdrawal points ------------------------------------------------------
  /* Draw the list of other withdrawal points from `extras`. Each has its
     own latitude, longitude, "Place on map" and "Remove". */
  function drawExtras() {
    const list = $("extra-list");
    if (list.contains($("form-error"))) clearFormError();   // the rows are drawn again, so the message leaves them first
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
            <p id="${key}-pixel-note" class="help sv-pixel-note"></p>
          </fieldset>
        </li>`;
    }).join("");
    list.hidden = extras.length === 0;
    const full = extras.length >= MAX_EXTRA_POINTS;
    $("add-point").disabled = full;
    $("more-help").textContent = full
      ? `All ${MAX_EXTRA_POINTS} more points are in use. Remove one to add another.`
      : "Each must be in Missouri. The amount is for all the points together, and the comparisons put all of it at the first point. The survey checks each one's distance from the state line and its county.";
    showPixelNotes();
  }

  /* When a survey starts, rows left blank go: the survey skips them and numbers the other points without them, and the form,
     the report and a message about a point must use the same numbers. The keyboard keeps its box. */
  function dropBlankRows() {
    const kept = extras.filter((p) => String(p.lat).trim() || String(p.lon).trim());
    if (kept.length === extras.length) return;
    const { extra, part } = document.activeElement.dataset, point = extras[extra];
    extras = kept;
    drawExtras();
    if (point) ($(`extra-${kept.indexOf(point)}-${part}`) || $("add-point")).focus();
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
      if (pick) { pressPick(pick.dataset.pick); return; }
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

  /* Keep the sentence's months word and the days hint of drawdown in
     step with the month boxes. */
  function updateMonths() {
    $("months-blank").textContent = monthsWords();
    $("months-blank").setAttribute("aria-label", `Months of use: ${monthsWords()}. Change them`);
    const chosen = [...root.querySelectorAll('input[name="months"]:checked')].map((box) => Number(box.value));
    const settings = drawdownSettings({ months: chosen.length < 12 ? chosen : undefined, drawdown: { enabled: true, days_basis: "months" } });
    $("dd-days").placeholder = String(settings.days);
    formChanged();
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
    if ($("end-lat").value.trim() || $("end-lon").value.trim() || $("end-desc").value.trim()) said.push("a place of use");
    if ($("peak").value.trim()) said.push(`a peak rate of ${$("peak").value.trim()} gallons a minute`);
    const source = $("source-type"), transport = $("transport");
    if (source.value !== "not stated") said.push(`source: ${source.options[source.selectedIndex].textContent.toLowerCase()}`);
    if (transport.value !== "not stated") said.push(`moved by: ${transport.options[transport.selectedIndex].textContent.toLowerCase()}`);
    const line = $("scenario-more-summary");
    line.textContent = said.length ? `Also in this scenario: ${said.join("; ")}.` : "";
    line.hidden = !said.length || !$("scenario-more").hidden;
  }

  // ---- The form's buttons ---------------------------------------------------------------
  function wireForm() {
    $("pick").addEventListener("click", () => pressPick("main"));
    $("end-pick").addEventListener("click", () => pressPick("end"));
    // Escape cancels "Place on map", from the button or from the map.
    document.addEventListener("keydown", (event) => { if (event.key === "Escape" && picking && !root.hidden) cancelPicking(); });
    $("end-clear").addEventListener("click", () => {
      $("end-lat").value = ""; $("end-lon").value = ""; $("end-desc").value = "";
      if (picking === "end") setPicking(null);
      drawDraft();
      setStatus("Place of use cleared.");
    });

    /* "Use map center": a keyboard way to place the main point with the map. */
    $("use-center").addEventListener("click", () => {
      const center = map.getCenter();
      placePoint("main", center.lat, center.lng, pixelSize());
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
    $("site-form").addEventListener("input", formChanged);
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
      link.href = URL.createObjectURL(new Blob([reportCsv(lastReport, $("report-body"))], { type: "text/csv" }));
      link.download = "site-report.csv";
      link.click();
      URL.revokeObjectURL(link.href);
    });
  }

  // ---- Inside Missouri ---------------------------------------------------------------------
  /* The closed lines of the state outline, as [longitude, latitude] points. */
  function ringsOf(outline) {
    return ((outline && outline.features) || []).flatMap(({ geometry: g }) => (g.type === "MultiPolygon" ? g.coordinates.flat() : g.coordinates));
  }

  /*
    True when a point is outside Missouri and more than 0.1 mile from its
    line. The map's outline is simplified by up to 0.07 mile, so nearer than
    that the engine decides, with the detailed line. False until the outline
    has loaded.
  */
  const NEAR_LINE_MILES = 0.1;
  function wellOutside(lat, lon) {
    const north = 69.05, east = north * Math.cos(lat * Math.PI / 180);   // miles to a degree
    let inside = false, nearest = Infinity;
    for (const ring of stateRings) {
      for (let i = 1; i < ring.length; i += 1) {
        // This piece of the line, in miles east and north of the point.
        const x = (ring[i - 1][0] - lon) * east, y = (ring[i - 1][1] - lat) * north;
        const dx = (ring[i][0] - ring[i - 1][0]) * east, dy = (ring[i][1] - ring[i - 1][1]) * north;
        // A line drawn due east from the point crosses the state line an odd number of times when the point is inside.
        if ((y > 0) !== (y + dy > 0) && x - (y * dx) / dy > 0) inside = !inside;
        const along = Math.min(1, Math.max(0, -(x * dx + y * dy) / (dx * dx + dy * dy || 1)));
        nearest = Math.min(nearest, Math.hypot(x + along * dx, y + along * dy));
      }
    }
    return stateRings.length > 0 && !inside && nearest > NEAR_LINE_MILES;
  }

  // ---- Read the form ---------------------------------------------------------------------
  /* The scenario as entered, or { error, field }. Numbers may be typed
     with commas. Blank optional boxes are left out. The drawdown settings
     are kept as scenario.drawdown (drawdownSettings in js/render.js); they
     are not sent to Python (pythonRequest). */
  function readForm() {
    const text = (id) => String($(id).value).trim();
    const number = (id) => Number(text(id).replace(/,/g, ""));
    const inMissouri = (lat, lon) => lat >= MISSOURI.south && lat <= MISSOURI.north && lon >= MISSOURI.west && lon <= MISSOURI.east;
    const lat = number("lat"), lon = number("lon");
    if (!text("lat") || !(lat >= MISSOURI.south && lat <= MISSOURI.north)) return { error: "Main withdrawal point: enter a Missouri latitude between 35.99 and 40.62.", field: "lat" };
    if (!text("lon") || !(lon >= MISSOURI.west && lon <= MISSOURI.east)) return { error: "Main withdrawal point: enter a Missouri longitude between -95.78 and -89.09 (negative means west).", field: "lon" };
    if (wellOutside(lat, lon)) return { error: "This point is outside Missouri. Move it inside the state line.", field: "lat" };

    // The other withdrawal points: both boxes, in Missouri. A row left wholly blank is skipped.
    const withdrawals = [];
    for (let i = 0; i < extras.length; i += 1) {
      const a = String(extras[i].lat).trim(), b = String(extras[i].lon).trim();
      if (!a && !b) continue;
      const pLat = Number(a.replace(/,/g, "")), pLon = Number(b.replace(/,/g, ""));
      if (!a || !Number.isFinite(pLat)) return { error: `Withdrawal ${i + 2}: enter its latitude, or remove the point.`, field: `extra-${i}-lat` };
      if (!b || !Number.isFinite(pLon)) return { error: `Withdrawal ${i + 2}: enter its longitude, or remove the point.`, field: `extra-${i}-lon` };
      if (!inMissouri(pLat, pLon)) return { error: `Withdrawal ${i + 2} must be in Missouri (latitude 35.99 to 40.62, longitude -95.78 to -89.09).`, field: `extra-${i}-lat` };
      if (wellOutside(pLat, pLon)) return { error: `Withdrawal ${i + 2} is outside Missouri. Move it inside the state line.`, field: `extra-${i}-lat` };
      withdrawals.push({ lat: pLat, lon: pLon });
    }

    // The place of use: both boxes or neither; anywhere on Earth.
    let endUse = null;
    if (text("end-lat") || text("end-lon")) {
      const eLat = number("end-lat"), eLon = number("end-lon");
      if (!text("end-lat") || !(eLat >= -90 && eLat <= 90)) return { error: "Place of use: enter a latitude from -90 to 90, or clear the place of use.", field: "end-lat" };
      if (!text("end-lon") || !(eLon >= -180 && eLon <= 180)) return { error: "Place of use: enter a longitude from -180 to 180, or clear the place of use.", field: "end-lon" };
      endUse = { lat: eLat, lon: eLon };
    }

    const gpd = text("gpd") ? number("gpd") : null;
    if (text("gpd") && !(gpd >= 0 && Number.isFinite(gpd))) return { error: `Enter the amount in gallons a day as a number, such as 1,000,000${$("drawdown").checked ? "" : ", or leave it blank"}.`, field: "gpd" };
    if ($("drawdown").checked && !gpd) return { error: "Drawdown needs an amount. Enter gallons a day above zero, or leave drawdown out.", field: "gpd" };
    if (gpd === 0) return { error: "Enter an amount above zero, or leave it blank.", field: "gpd" };
    const peak = text("peak") ? number("peak") : null;
    if (text("peak") && !(peak >= 0)) return { error: "Enter the peak rate in gallons a minute as a number, such as 1,200, or leave it blank.", field: "peak" };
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

    // Drawdown: checked only when it is turned on (a value left in a
    // field while it is off is kept when it is usable, and otherwise dropped).
    const on = $("drawdown").checked;
    const depthText = text("dd-depth"), daysText = text("dd-days");
    const depth = number("dd-depth"), days = number("dd-days");
    const depthOk = depth >= DEPTH_FT.min && depth <= DEPTH_FT.max;
    const daysOk = days >= PUMP_DAYS.min && days <= PUMP_DAYS.max;
    if (on && !(gpd >= PUMP_GPD.min && gpd <= PUMP_GPD.max)) return { error: `Drawdown works out ${PUMP_GPD.min} to ${PUMP_GPD.max.toLocaleString("en-US")} gallons a day. Enter an amount in that range, or leave drawdown out.`, field: "gpd" };
    if (on && depthText && !depthOk) return { error: `Drawdown: enter a well depth from ${DEPTH_FT.min} to ${DEPTH_FT.max.toLocaleString("en-US")} feet, or leave it blank so the tool suggests one.`, field: "dd-depth" };
    if (on && daysText && !daysOk) return { error: `Drawdown: enter ${PUMP_DAYS.min} to ${PUMP_DAYS.max} days of pumping, or leave it blank to use the months of use.`, field: "dd-days" };
    request.drawdown = drawdownSettings({ months: request.months, drawdown: {
      enabled: on,
      depth_ft: depthText && depthOk ? Math.round(depth) : null,
      days: daysText && daysOk ? Math.round(days) : null,
      days_basis: daysText && daysOk ? "entered" : "months",
    } });
    return request;
  }

  /* What Python is asked: the scenario without the drawdown settings, so
     it never runs its own drawdown screening (DEC-86). Days of pumping typed
     for drawdown go along, to be compared with the months of use. */
  function pythonRequest(scenario) {
    const { drawdown, ...rest } = scenario;
    if (drawdown.enabled && drawdown.days_basis === "entered") rest.pumping_days = drawdown.days;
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
    // Drawdown: the days field shows only days the visitor typed, so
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
  /* Run the survey of the scenario in the form (a second press while one runs does nothing). compareWith: a saved
     survey being run again; its "What changed" table is shown with the
     results. opening: for a saved scenario just put in the form, what the status says once the run starts (not before:
     the form may refuse it). Returns the finished report, or null (lastProblem says why). */
  async function runSurvey({ compareWith = null, opening = "" } = {}) {
    if (running) {
      lastProblem = "A survey is already running. Wait for it to finish.";
      if (opening) setStatus(`${lastProblem} The saved survey is in the form.`);
      return null;
    }
    const request = readForm();
    if (request.error) {
      showFormError(request.error, request.field, true);
      if (opening) setStatus(`The saved survey is in the form but did not run. Fix the entry marked above, then choose "${$("run").textContent}".`);
      return null;
    }
    clearFormError();
    lastProblem = "";
    running = true;
    markStep(request);
    useNewestFiles();
    setPicking(null);
    dropBlankRows();
    const startedFrom = document.activeElement, asked = formText();
    drawDraft();
    // Clear the previous results so they are never shown under a new scenario.
    takeReportOff();
    // The map may still show the last survey's place.
    if (!map.getBounds().contains([request.lat, request.lon])) map.setView([request.lat, request.lon], 10, { animate: false });
    $("findings-body").innerHTML = '<p class="empty-state">Running the survey...</p>';
    $("run").setAttribute("aria-disabled", "true");   // not "disabled", which would drop the keyboard's place
    // Nothing to save until this survey has finished.
    if (reviewsPanel && reviewsPanel.setSaveEnabled) reviewsPanel.setSaveEnabled(false);
    try {
      setStatus(opening || "Starting the analysis engine...");
      await engine.load().catch((error) => { throw Object.assign(error, { starting: true }); });
      setStatus("Downloading data for this site...");
      const indexes = {};
      for (const layer of GRID_LAYERS) indexes[layer] = await siteFile(`${layer}/index.json`).catch(() => ({}));
      const python = pythonRequest(request);
      const files = await engine.filesNeeded(python.lat, python.lon, python.radius_mi, indexes, python);
      const data = await siteFiles(files);
      for (const layer of GRID_LAYERS) data[`${layer}/index.json`] = indexes[layer];

      setStatus("Tracing the river and reading live gages. This usually takes under a minute...");
      const km = await engine.traceKm(request.trace_mi);
      const nldi = await liveRiverTrace(request.lat, request.lon, km);
      const nwm = await liveModeledFlow(nldi.comid || nldi.comid_only);
      if (nwm) nldi.reach_name = nwm.reach_name;
      // The daily flow histories of the active gages along the trace (each optional), and
      // the latest reading at the same gages. Only the gage file is handed over: Python
      // needs nothing else here.
      const histories = await engine.historyFilesNeeded({ "streamgages.geojson": data["streamgages.geojson"] }, { nldi });
      const gageIds = histories.map((name) => name.split("/").pop().replace(".json", ""));
      const [latest, rivers, joins, history] = await Promise.all([
        liveGageReadings(gageIds), liveRiverChecks(nldi, request, data, km), liveRiverJoins(nldi, km), siteFiles(histories)]);
      const live = { nldi, nwm, gage_latest: latest.readings, ...rivers.checks, river_joins: joins.joins };
      Object.assign(data, history);
      const estimate = await liveLowFlow(python, request, data, live);
      if (estimate) live.streamstats = estimate;

      setStatus("Running the analysis...");
      const report = await engine.runQuery(python, data, live);
      if (!report.ok) {
        // The engine's sentences say which point or value to fix, or which files did not arrive.
        const said = (report.problems || []).join(" ");
        const download = /could not be loaded/.test(said);
        if (download) console.warn(said);
        const offline = download && Hub.offline();
        const missing = offline ? NO_PLACE_DATA : "A data file did not download. Your scenario is fine. Run the survey again.";
        showFormError(download ? missing : said, download ? null : fieldOfProblem(said));
        $("findings-body").innerHTML = `<p class="empty-state">No results. ${offline ? "Connect to the internet and run" : download ? "Run" : "Fix the scenario and run"} the survey again.</p>`;
        setStatus("Ready.");
        return null;
      }
      // Kept with the report: the scenario as entered (with the drawdown
      // settings), and the saved-survey package (built by the engine,
      // analysis/review.py), which keeps the same scenario.
      report.entered = request;
      report.package = await engine.buildPackage(request, report, appVersion);
      if (compareWith) report.compare = { saved: compareWith.saved, rows: await engine.diff(compareWith, report) };
      // Kept with the report, so a comparison with an earlier run can say it too (js/render.js unansweredText).
      const missing = whatDidNotAnswer(live, latest.failed, gageIds.length, rivers.failed || joins.failed);
      report.unanswered = missing;
      report.run_again = nldi.offline ? "with a connection" : "to retry";
      // Focus goes to the results only when it is still where the survey was started, and never out of a field being typed in.
      const waited = document.activeElement === startedFrom && !startedFrom.matches('input:not([type="file"]), select');
      if (!(await showReport(report, { form: asked, focus: waited }))) {
        setStatus("Ready.");   // a run receipt was opened in the meantime, and its results are on the tab
        return null;
      }
      writeAddress(request);
      keepForOffline();  // runs on its own; the survey does not wait for it
      const ending = missing ? `, but ${missing}. Run it again ${report.run_again}.` : `: ${surveyTitle(report)}.`;
      setStatus(compareWith
        ? `Survey run again with today's data${ending} See "What changed since this survey was saved".`
        : `Survey finished${ending}`);
      return report;
    } catch (error) {
      console.error(error);
      takeReportOff();
      const noAnalysis = error.starting && Hub.offline();
      $("findings-body").innerHTML = `<p class="empty-state">No results. ${noAnalysis ? "Connect to the internet and run the survey again." : "Something went wrong running the survey; please try again."}</p>`;
      lastProblem = noAnalysis ? NO_ANALYSIS : "Something went wrong running the survey. Please try again.";
      setStatus(lastProblem);
      return null;
    } finally {
      running = false;
      $("run").removeAttribute("aria-disabled");
      checkMatch();   // the form may have been changed while the survey ran
    }
  }

  /* The live services that did not answer, and what the report lacks without each, in words; "" when all did. riversFailed: a
     question of liveRiverChecks or liveRiverJoins got no answer. */
  function whatDidNotAnswer(live, readingsFailed, readingsAsked, riversFailed) {
    const { nldi, nwm, streamstats } = live, said = [];
    const riverDown = Boolean(nldi.error && !nldi.no_stream);   // no stream at the point is an answer
    if (riverDown) said.push(`the USGS river service ${nldi.offline ? "needs an internet connection" : "did not answer"}, so the river and flow parts are not available`);
    if (nldi.sites_failed) said.push("the list of streamgages along the river did not load, so some gages may be missing");
    if (riversFailed) said.push("some questions to the USGS river service did not get an answer, so where other rivers join could not be fully checked");
    if ((nldi.comid || nldi.comid_only) && !nwm) said.push("the NOAA river model did not answer, so the modeled flow is not available");
    if (readingsFailed) said.push(`the latest reading at ${readingsFailed} of ${readingsAsked} gage${readingsAsked === 1 ? "" : "s"} did not load`);
    if (!riverDown && streamstats && streamstats.status === "no_answer") said.push("USGS StreamStats did not answer, so its low-flow estimate is not available");
    return said.join("; ");
  }

  // ---- Which gages measure this river -------------------------------------------------------
  /*
    More questions for the trace service (USGS NLDI), asked together after the
    trace. What each answers, and how it is used: analysis/rivers.py.
      same_river            for the 2 nearest gages downstream: is the point's
                            reach on the gage's own upstream main stem? A gage
                            whose question gets no answer is left out.
      site_drainage_sqmi    the land that drains to the point, an estimate; and
      reach_drainage_sqmi,  to the lower end and the upper end of its reach
      reach_top_sqmi        (js/data.js liveSiteDrainageArea; null when the
                            service does not say)
      tributary_gages       every gage on the streams above the point, asked
                            only when the nearest gage upstream measures much
                            less land than that (or the land is not known);
                            left out when the service does not answer
    None of them can stop a survey: with no answer the report says less, and
    the status says so. Returns { checks, failed }; failed is true when a
    question got no answer (the land that drains to the point does not count).
  */
  const DOWNSTREAM_GAGES_ASKED = 2;
  const MUCH_LESS_LAND = 1.5;   // the point's basin over the gage's
  async function liveRiverChecks(nldi, request, data, km) {
    if (!nldi.comid) return { checks: {}, failed: false };
    let failed = false;
    const noAnswer = () => { failed = true; return null; };
    const gages = new Map((data["streamgages.geojson"]?.features || []).filter((f) => f.properties.active).map((f) => [f.properties.id, f]));
    const onTrace = (sites) => (sites?.features || []).map((f) => gages.get(f.properties.identifier)).filter(Boolean);
    const away = (f) => Math.hypot(f.geometry.coordinates[1] - request.lat, (f.geometry.coordinates[0] - request.lon) * Math.cos(request.lat * Math.PI / 180));
    const upstream = onTrace(nldi.um_sites), upstreamIds = new Set(upstream.map((f) => f.properties.id));
    const downstream = onTrace(nldi.dm_sites).filter((f) => !upstreamIds.has(f.properties.id)).sort((a, b) => away(a) - away(b)).slice(0, DOWNSTREAM_GAGES_ASKED);

    const passesPoint = async (id) => {
      const stem = await liveJson(`${NLDI}/nwissite/${id}/navigation/UM/flowlines?distance=${km + 5}`);
      return stem.features.some((f) => String(f.properties.nhdplus_comid) === String(nldi.comid));
    };
    const [answers, land] = await Promise.all([
      Promise.all(downstream.map((f) => passesPoint(f.properties.id).then((yes) => [f.properties.id, yes], noAnswer))),
      liveSiteDrainageArea(request.lat, request.lon, nldi),
    ]);
    const checks = { same_river: Object.fromEntries(answers.filter(Boolean)), site_drainage_sqmi: land.site, reach_drainage_sqmi: land.bottom, reach_top_sqmi: land.top };
    const area = land.site ?? land.bottom;

    // The gage nearest the point on the main stem is the one that measures the most land.
    const measured = Math.max(0, ...upstream.map((f) => f.properties.drainage_sqmi || 0));
    if (measured && (area === null || area / measured > MUCH_LESS_LAND)) {
      const sites = await liveJson(`${NLDI}/comid/${nldi.comid}/navigation/UT/nwissite?distance=${km}`).catch(noAnswer);
      if (sites) checks.tributary_gages = sites.features.map((f) => f.properties.identifier).filter((id) => gages.has(id));
    }
    return { checks, failed };
  }

  /*
    The USGS StreamStats low flow for a stream with no gage that can stand for
    the point, or null when one can (analysis/low_flow.py decides, so most
    surveys on gaged rivers do not wait for it). Now and then a gage can stand
    for the point and only the land that drains here is wanted, to scale the
    gage's value: StreamStats measures that too. It is the slowest answer the
    survey waits for, so the status line says what is going on, and the wait
    ends after STREAMSTATS_LIMIT_MS (js/data.js) whatever the service does:
    the report then says there is no estimate, and everything else is there.
  */
  async function liveLowFlow(python, request, data, live) {
    if (!live.nldi.comid) return null;
    const files = Object.fromEntries(["streamgages.geojson", "gage_low_flow.json", "dams.geojson", "rivers.geojson"].map((name) => [name, data[name]]).filter(([, file]) => file));
    const wanted = files["gage_low_flow.json"] && await engine.needsEstimate(python, files, live);
    if (!wanted) return null;
    setStatus((wanted === "land"
      ? "USGS StreamStats is measuring the land that drains to this point, to scale the nearest gage's low flow."
      : "No gage can stand for this point, so USGS StreamStats is working out the low flow.")
      + " This usually takes 10 to 40 seconds and stops after 2 minutes...");
    let timer = null;
    const late = new Promise((resolve) => {
      timer = setTimeout(() => resolve({ status: "no_answer", reason: "USGS StreamStats did not answer within 2 minutes. Run the survey again later.",
        site_drainage_sqmi: live.site_drainage_sqmi, reach_drainage_sqmi: live.reach_drainage_sqmi, time: new Date().toISOString() }), STREAMSTATS_LIMIT_MS);
    });
    try {
      return await Promise.race([liveStreamStatsLowFlow(request.lat, request.lon, live.nldi), late]);
    } finally {
      clearTimeout(timer);
    }
  }

  /*
    Where the water from the point runs into a bigger river: { joins, failed }.
    joins is { at: [the first reach of each bigger river, nearest first], all:
    true when every one of them is known }; failed is true when a question got
    no answer. Plants and dams past those places are not on the point's own
    stream (analysis/rivers.py).

    How it is found: a river's own upstream main stem, asked from its lowest
    reach on the trace, passes the point only when the point is on that river.
    When it does not, the first traced reach on it is where the point's water
    comes in, and the reach just above that is asked next. A big river takes
    one question, a creek two to four; the limit keeps a survey from waiting.
  */
  const RIVERS_ASKED = 6;
  async function liveRiverJoins(nldi, km) {
    if (!nldi.comid) return { joins: null, failed: false };
    const site = String(nldi.comid), down = reachesInOrder(nldi.dm_flowlines, site);
    const at = [];
    let last = down.length, failed = false;
    try {
      for (let asked = 0; asked < RIVERS_ASKED && last > 0; asked += 1) {
        if (last === 1) return { joins: { at, all: true }, failed };   // only the point's own reach is left
        const stem = await liveJson(`${NLDI}/comid/${down[last - 1]}/navigation/UM/flowlines?distance=${km + 5}`);
        const reaches = new Set(stem.features.map((f) => String(f.properties.nhdplus_comid)));
        if (reaches.has(site)) return { joins: { at, all: true }, failed };
        last = down.findIndex((reach) => reaches.has(reach));
        if (last > 0) at.unshift(down[last]);
      }
    } catch (error) { failed = true; /* what is known so far is kept, and the report says less */ }
    return { joins: { at, all: false }, failed };
  }

  /* The reaches from the point down, in order (the service lists them in any order): each begins where the last one ends. */
  function reachesInOrder(flowlines, site) {
    const key = ([lon, lat]) => `${lon.toFixed(5)},${lat.toFixed(5)}`;
    const reaches = (flowlines?.features || []).map((f) => ({ id: String(f.properties.nhdplus_comid), line: f.geometry.type === "MultiLineString" ? f.geometry.coordinates.flat() : f.geometry.coordinates }));
    const byStart = new Map(reaches.map((reach) => [key(reach.line[0]), reach]));
    const order = [];
    for (let reach = reaches.find((r) => r.id === site); reach && !order.includes(reach.id); reach = byStart.get(key(reach.line[reach.line.length - 1]))) order.push(reach.id);
    return order;
  }

  // ---- Newer data, or newer code, while a survey is on screen (js/shell.js) -----------------------
  /* The form as the visitor has it now, finished or not, with the saved survey opened last. drawn: its points are on the map
     (once a survey has run they are only when a point was changed since). */
  function formNow() {
    const boxes = [...root.querySelectorAll("#site-form input:not([type=file]), #site-form select")].filter((box) => box.id);
    return {
      boxes: boxes.map((box) => [box.id, box.type === "checkbox" ? box.checked : box.value]),
      points: extras.map((p) => ({ ...p })),
      opened,
      drawn: siteLayer.getLayers().length > 0,
    };
  }

  /* Put back a form that formNow() read, letter for letter. */
  function putForm(form) {
    extras = form.points.map((p) => ({ ...p }));
    opened = form.opened;
    drawExtras();
    for (const [id, value] of form.boxes) {
      if (id === "radius" || id === "trace") setChoice(id, value, id === "radius" ? "miles" : "river miles");
      else if ($(id)) $(id)[$(id).type === "checkbox" ? "checked" : "value"] = value;
    }
    updateMonths();
    updateMoreSummary();
    drawDraft();
    updateWhere();
  }

  /*
    Run the survey on screen again with the newest data. It is the report's
    own scenario that runs, not the form's: the visitor may have begun to
    type the next site, and keeps that. runSurvey has read the form by the
    time it first waits, so the form holds the report's scenario only within
    this one step, and never on screen. When the survey cannot run, the
    report from before comes back. Returns the new report, or null.
    saved: the scenario to run when no report is on screen (a run receipt,
    after the page has opened again by itself).
  */
  async function runAgain(saved = null) {
    const before = lastReport;
    if (running || !(before || saved)) return null;
    const scenario = before ? before.entered || before.request : saved;
    const form = formNow(), keyboardAt = document.activeElement.id, view = [map.getCenter(), map.getZoom()];
    const comparing = opened && before && before.compare && before.compare.saved === opened.saved;
    fillForm(scenario);
    const run = runSurvey({ compareWith: comparing ? opened : null });
    putForm(form);
    map.setView(...view, { animate: false });
    if (keyboardAt && document.activeElement === document.body && $(keyboardAt)) $(keyboardAt).focus({ preventScroll: true });
    const report = await run;
    if (!report && before && lastReport === before && $("report").hidden) {
      const now = formNow();
      fillForm(scenario);
      showReport(before, { restored: true });
      putForm(now);
      setStatus("The survey could not be run again, so the results from before are still shown. Please try again.");
    }
    siteLayer.clearLayers();
    if (form.drawn) drawDraft();
    map.setView(...view, { animate: false });
    return report;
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
    own files are asked for; nothing is sent anywhere. The Drawdown tool's
    files (drawdown/, which the drawdown section reads) are never kept offline, so they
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
      // engine.downloads: Python's files, which its Worker downloaded, not this page.
      const urls = new Set([...performance.getEntriesByType("resource").map((entry) => entry.name), ...engine.downloads]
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
     tab, shown again when the tab is built (it is already in session
     storage, and the shell decides where focus goes). form: what the form
     said when it was asked for (formText); left out, its scenario has just been
     put in the form. focus: move the keyboard to the results. Returns a
     promise: true once all of it is on the page, false when something else
     took its place first. */
  function showReport(report, options) {
    drawn = drawReport(report, options);
    return drawn;
  }

  /*
    The work of showReport, in steps with a pause after each, because in one
    go it would stop the page for a quarter of a second: the map, then each
    part of the report (made out of sight), then all of it on the page at once.
  */
  async function drawReport(report, { restored = false, form = formText(), focus = !restored } = {}) {
    takeReportOff();
    const mine = drawing, keyboardAt = document.activeElement;
    const pause = async () => { await nextTurn(); return mine === drawing; };   // false when this report is no longer wanted
    lastReport = report;
    shownFor = form;
    if (!restored) {
      if (report.made_with === undefined) report.made_with = siteFilesFrom();   // so js/shell.js can tell when newer data are out
      try {
        sessionStorage.setItem(LAST_REPORT_KEY, JSON.stringify(report));  // for the printable report page
      } catch (error) {
        console.warn("Could not keep the report for the printable page:", error);
      }
    }
    siteLayer.clearLayers();
    drawResults(map, resultLayer, report.map, { points: (report.scenario && report.scenario.points) || [] });
    // The map key lists and counts what this survey drew; the caption says what it found.
    $("open-print").href = `report.html#${reportMade(report)}`;
    $("survey-key").innerHTML = surveyKeyHtml(report, map.getSize().x ? map.getBounds() : null);
    addStateInset($("survey-key"), report);
    $("map-caption").textContent = surveyMapCaption(report);
    $("run").textContent = "Run the survey again";
    updateWhere();
    if (reviewsPanel && reviewsPanel.setSaveEnabled) reviewsPanel.setSaveEnabled(true);

    // The report's parts sit under its heading (h3), so they are h4.
    const parts = surveyReportRoot();
    for (const make of surveyReportParts(report, { level: 4, compare: report.compare || null })) {
      if (!(await pause())) return false;
      parts.append(make());
    }
    if (!(await pause())) return false;

    // On the page, each figure redraws to fit its box (js/graphics.js).
    $("report-body").replaceChildren(parts);
    $("findings-body").innerHTML = `
      <p class="findings-title">${escapeHtml(surveyTitle(report))}</p>
      ${glanceHtml(report)}
      <p><a href="#report-title">Read the full report</a></p>`;
    drawToc(report);
    $("report").hidden = false;
    checkMatch();
    numberFigures(document);
    // Move focus to the results, unless the visitor has gone elsewhere on the page or to another tab meanwhile.
    if (focus && document.activeElement === keyboardAt && !root.hidden) showResults();
    if (!(await pause())) return false;

    // The drawdown places (in the report and in Facts at a glance) and the review packet's button, from their own scripts.
    const survey = surveyOf(report);
    mountSurveyDrawdown(root, survey);
    mountPacket(survey);
    return true;
  }

  /* Move the keyboard to "Facts at a glance" with the top of the report beside it at the top of the window. In one column
     (a phone) the two are far apart, and the facts come first. */
  function showResults() {
    const facts = $("results");
    facts.focus({ preventScroll: true });
    $("report").scrollIntoView({ block: "start" });
    const at = facts.getBoundingClientRect();
    if (at.top < 0 || at.bottom > window.innerHeight) facts.scrollIntoView({ block: "start" });
  }

  /* Take the report off the page, with its map layers, its key and caption, the list of its sections and the packet's button
     (which are for that report only). One that is being drawn stops. */
  function takeReportOff() {
    drawing += 1;
    resultLayer.clearLayers();
    $("report").hidden = true;
    $("report-body").replaceChildren();
    if (window.HubGraphics) window.HubGraphics.redrawAll();   // it lets go of figures that have left the page
    $("survey-packet-tools").replaceChildren();
    $("survey-toc").hidden = true;
    $("survey-key").innerHTML = surveyKeyHtml(null);
    $("map-caption").textContent = draftMapCaption();
  }

  /* "The report": its sections and appendices as links, each with a short fact. */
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

  /* Take a finished survey off the tab (its map layers, facts, report and
     list of sections), keeping the form as it is. */
  function clearResults() {
    lastReport = null;
    takeReportOff();
    $("findings-body").innerHTML = '<p class="empty-state">No survey on screen. Choose <strong>Run site survey</strong> to run this scenario on today\'s data.</p>';
    $("run").textContent = "Run site survey";
    if (reviewsPanel && reviewsPanel.setSaveEnabled) reviewsPanel.setSaveEnabled(false);
    drawDraft();
    updateWhere();
  }

  /* The map's caption before a survey runs. */
  function draftMapCaption() {
    return "The main withdrawal point (red ring) and any other points as they are placed, over Missouri's counties, with the area within 30 miles of the state line on both sides (pale tint). Until there is a main point, a click on the map sets it. After that, press \"Place on map\" first. A click never moves the map. County and state lines: U.S. Census Bureau.";
  }

  /* The last survey run in this browser tab, or null. It may be from an earlier version of the site, or damaged
     (isWholeReport). */
  function savedReport() {
    try {
      return JSON.parse(sessionStorage.getItem(LAST_REPORT_KEY) || "null");
    } catch (error) {
      return null;
    }
  }

  /* True for a whole survey result (what the Python analysis returns). */
  function isWholeReport(report) {
    return Boolean(report && report.ok && report.request && Array.isArray(report.sections) && report.map
      && Array.isArray(report.answers) && report.body && report.graphics && report.scenario);
  }

  /* Show the last survey of this browser tab again: a promise that settles
     when it is all on the page. Python is not started: the saved report
     needs no analysis, and the engine starts when the visitor runs a new
     survey (runSurvey loads it). */
  async function showAgain(report, params) {
    // A browser brings a reloaded page back to where it was scrolled as soon as it has loaded, before the report is made:
    // the tab is tall enough for that from the start.
    root.style.minHeight = "100000px";
    try {
      fillForm(report.entered || report.request);
      setStatus("Showing your last survey from this browser tab. The analysis engine starts when you run a new survey.");
      const shown = showReport(report, { restored: true }), typed = typedBefore(params || {});
      if (typed) {
        window.HubSurvey.putForm(typed.form);
        addressDone = typed.address;   // so the address does not take the changes away again (fillFromAddress)
      }
      await shown;
    } catch (error) {
      console.warn("Could not show the last survey again:", error);
      clearResults();
      startEngine();
    } finally {
      root.style.minHeight = "";
    }
  }

  /* Leaving the page (to Drawdown, for example): keep the form when it says something else than the results on screen. */
  function keepTyped() {
    try {
      if (lastReport && formText() !== shownFor) sessionStorage.setItem(TYPED_KEY, JSON.stringify({ address: addressDone, form: formNow() }));
      else sessionStorage.removeItem(TYPED_KEY);
    } catch (error) {
      console.warn("The form could not be kept:", error);
    }
  }

  /* What keepTyped() kept in this browser tab, { address, form }, when the page is opened at the address it was left at (as
     by the link back from Drawdown) or at the tab's own link; else null, because another link is for its own scenario. */
  function typedBefore(params) {
    try {
      const typed = JSON.parse(sessionStorage.getItem(TYPED_KEY) || "null");
      return typed && (!ADDRESS_KEYS.some((key) => params[key]) || settingsText(params) === typed.address) ? typed : null;
    } catch (error) {
      return null;
    }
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
    opened = pkg;
    putScenario(pkg.scenario);
    runSurvey({ compareWith: pkg, opening: `Opened the survey saved ${dayText(String(pkg.saved || "").slice(0, 10))}. Running it again with today's data...` });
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
    /* Run a scenario on today's data: a promise of the finished result. When it cannot run, the error's entry is true if an
       entry of the scenario is the reason (marked in the form). */
    run(scenario) {
      if (!root) return Promise.reject(new Error("The Site survey is not open."));
      if (!scenario || typeof scenario !== "object") return Promise.reject(new Error("There is no scenario to run."));
      putScenario(scenario);
      return runSurvey({ opening: "Running the survey again with today's data..." }).then((report) => {
        if (!report) throw Object.assign(new Error(lastProblem || "The survey could not run."), { entry: Boolean(problem) });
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
      showReport({ ...result, entered: result.entered || scenario, made_with: result.made_with || null });
      return true;
    },
    /* Run the survey on screen again with the newest data, leaving the form as it is (runAgain). */
    runAgain,
    /* The form as it is now, and the same put back after the page has been opened again. */
    formNow,
    putForm(form) {
      putForm(form);
      if (!form.drawn) siteLayer.clearLayers();
    },
    /* The survey on screen: { scenario, result, address }, or null. */
    current() {
      return surveyOf(lastReport);
    },
    /* The empty box at the top of the tab for a reopened run. */
    runSlot() {
      return root ? $("survey-run") : null;
    },
  });

  /* What the address asks for, besides a site to fill in: a run to reopen
     (run=, from a run receipt link) and a part of the report to open at
     (section=drawdown, the return trip from Drawdown). Each value is acted on once. */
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

  /* Bring a part of the report ("drawdown", or "7.4" in an older link) into
     view and put focus on its heading, when a survey is on screen and all of
     it has been drawn. */
  function openSection(name) {
    drawn.then(() => {
      const heading = $(`group-${partIdOf(name)}-h`);
      if (heading) unfold(heading);
      if (!heading || $("report").hidden) return;
      requestAnimationFrame(() => {
        heading.scrollIntoView({ block: "start" });
        heading.focus({ preventScroll: true });
      });
    }, () => {});   // it could not be drawn, and the page says so
  }

  // ---- The view, as the shell expects it (docs/FRONTEND.md) ---------------------------------
  Hub.views.survey = {
    id: "survey",
    label: "Site survey",
    mount(container, params) {
      root = container;
      root.innerHTML = TEMPLATE;
      window.HubScrollBoxes.watch(root);
      // The head's date: the day of the last data refresh, in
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
      numberFigures(document);
      drawExtras();
      wireForm();
      updateMonths();
      setUpSavedSurveys();
      // A run receipt link opens that run (js/survey-packet.js), not the
      // last survey of this browser tab.
      window.addEventListener("pagehide", keepTyped);
      if (ASK_REPORT) ASK_REPORT.onmessage = ({ data }) => { if (lastReport && data === reportMade(lastReport)) ASK_REPORT.postMessage(lastReport); };
      const last = params && params.run ? null : savedReport();
      const whole = isWholeReport(last), shown = whole ? showAgain(last, params) : startEngine();
      if (last && last.entered && !whole) {
        putScenario(last.entered);
        setStatus("Your last survey was made by an earlier version of this site, so its report can't be shown. Its scenario is in the form. Run it again.");
      }
      fillFromAddress(params);
      followAddress(params);
      return shown;   // the tab is ready once its last survey is on the page
    },
    update(params) {
      fillFromAddress(params);
      followAddress(params);
    },
    shown() {
      // The map may have been resized while this tab was hidden.
      if (map) map.invalidateSize({ animate: false });
      if (ticks) ticks.draw();
    },
  };
})();
