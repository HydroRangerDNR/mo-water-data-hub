/*
  Overview tab (#/overview, the first tab).

  One screen that answers "how is Missouri's water today?":
    - Lakes: statewide percent full, with a week and a year ago.
    - Streamflow: how many streamgages are below, at or above normal.
    - Groundwater: how many observation wells are rising, steady or falling.
    - Drought: how many counties have moderate drought or worse.
  Each topic has a button that opens its tab, and every number shows the
  date it describes. On the side: a button to run a site survey, and a
  short "What is this?" that links to the About tab.

  Each topic loads on its own, so a missing file affects only its own
  topic, which then says "not available".
  The numbers come from HubUI.summaries, the same code the other tabs use.
*/
"use strict";

(function () {
  const ui = window.HubUI;
  const esc = (text) => escapeHtml(text);

  // The four topics, in the order they appear. loading: the topic's row of
  // numbers without values, so its placeholder has the finished shape and
  // the cards below do not move when the numbers arrive.
  const LAKE_KEYS = ["1wk", "1yr"];
  const TOPICS = [
    { id: "lakes", title: "Lakes", tab: "#/lakes", open: "Open Lakes", extra: { href: "#/groups", text: "Compare lake groups" }, loading: ui.summaryItems.lakes(LAKE_KEYS) },
    { id: "streamflow", title: "Streamflow", tab: "#/streamflow", open: "Open Streamflow", loading: ui.summaryItems.streamflow() },
    { id: "groundwater", title: "Groundwater", tab: "#/groundwater", open: "Open Groundwater", loading: ui.summaryItems.groundwater() },
    { id: "drought", title: "Drought", tab: "#/drought", open: "Open Drought", loading: ui.summaryItems.drought() },
  ];

  // Every card's head is the same: its title and one "Open" button. A
  // topic's extra link (Lakes: "Compare lake groups") goes under the card's
  // numbers, so the Lakes card's button sits where the others' do at
  // every screen width.
  function frame(container) {
    const topics = TOPICS.map((t) => `
      <li class="panel hub-condition">
        <div class="hub-condition__head">
          <h3 id="overview-${t.id}-title">${esc(t.title)}</h3>
          <a class="button button--secondary" href="${t.tab}">${esc(t.open)}</a>
        </div>
        <div class="hub-condition__body" id="overview-${t.id}-body">${ui.summaryLoading(`Loading ${t.title.toLowerCase()}`, t.loading)}</div>
        ${t.extra ? `<p class="hub-condition__more"><a href="${t.extra.href}">${esc(t.extra.text)}</a></p>` : ""}
      </li>`).join("");
    container.innerHTML = `
      <div class="hub-view">
        <div class="hub-head">
          <h2 id="overview-title" tabindex="-1">Missouri water today</h2>
          <p class="hub-intro">Lakes, rivers, groundwater and drought across Missouri, from the latest public readings. Each number shows the date it describes.</p>
        </div>
        <div class="hub-overview">
          <ul class="hub-conditions" aria-label="Water conditions by topic">${topics}</ul>
          <div class="hub-side">
            <section class="panel hub-cta" aria-labelledby="overview-survey-title">
              <h3 id="overview-survey-title">Check a site</h3>
              <p>Place a point in Missouri and get a report of the water nearby: streamflow, wells, lakes and drought, existing water uses, and location facts.</p>
              <a class="button button--primary" href="#/survey">Run a site survey</a>
            </section>
            <section class="panel" aria-labelledby="overview-about-title">
              <h3 id="overview-about-title">What is this?</h3>
              <p>The Missouri Water Data Hub puts public data on lakes, rivers, groundwater and drought in one place, refreshed each night. It is a pilot of the Missouri Department of Natural Resources Water Resources Center.</p>
              <p>It describes conditions; it does not rate or approve any water use. Missing values read "not available", never zero.</p>
              <p class="hub-side__link"><a href="#/about">About this site, its sources and methods</a></p>
            </section>
          </div>
        </div>
      </div>`;
  }

  /* Fill one topic: a sentence, a row of numbers, and the date line. */
  function fill(id, html) {
    const body = document.getElementById(`overview-${id}-body`);
    if (body) body.innerHTML = html;
  }

  function topicHtml(sum, statLabel, asOfHtml) {
    return `<p class="hub-lead">${esc(sum.lead)}</p>${ui.statRow(sum.items, { label: statLabel })}${asOfHtml}`;
  }

  function missingHtml(what) {
    return ui.emptyHtml(`${what} not available right now.`, "The data file could not be loaded or is not published yet. Try again after the nightly refresh; the other topics are unaffected.");
  }

  function loadAll() {
    ui.load("lake_groups.json").then((file) => {
      const sum = ui.summaries.lakes(file, LAKE_KEYS);
      fill("lakes", sum
        ? topicHtml(sum, "Statewide lake storage", ui.asOf(sum.group.as_of || ui.fileDate(file), { what: "Lake readings", source: ui.fileSource(file) }))
        : missingHtml("Statewide lake totals are"));
    });
    ui.load("streamgages.geojson").then((file) => {
      const sum = ui.summaries.streamflow(file);
      fill("streamflow", sum
        ? topicHtml(sum, "Active streamgages by flow condition", ui.asOf(ui.fileDate(file), { what: "Flow readings", source: ui.fileSource(file) }))
        : missingHtml("Streamflow readings are"));
    });
    ui.load("obs_wells.geojson").then((file) => {
      const sum = ui.summaries.groundwater(file);
      fill("groundwater", sum
        ? topicHtml(sum, "Observation wells by 30-day trend", ui.asOf(ui.fileDate(file), { what: "Water level readings", source: ui.fileSource(file) }))
        : missingHtml("Groundwater readings are"));
    });
    Promise.all([ui.load("drought_by_county.json"), ui.load("drought_state.json")]).then(([countyFile, stateFile]) => {
      const sum = ui.summaries.drought(countyFile, stateFile);
      fill("drought", sum
        ? topicHtml(sum, "Drought in Missouri", ui.asOf(sum.counties.mapDate, { what: "Drought Monitor map", source: ui.fileSource(countyFile) }))
        : missingHtml("Drought Monitor data are"));
    });
  }

  window.Hub = window.Hub || {};
  window.Hub.views = window.Hub.views || {};
  window.Hub.views.overview = {
    id: "overview",
    label: "Overview",
    mount(container) {
      frame(container);
      loadAll();
    },
    update() {},
    shown() {},
  };
})();
