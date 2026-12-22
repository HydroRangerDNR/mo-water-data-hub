/*
  Groundwater tab (#/groundwater).

  Shows the latest water level in each groundwater observation well in
  and near Missouri, and whether it has been rising or falling.
    - Headline (beside the map): how many wells in Missouri rose over 30 days (only
      wells inside the state line are counted; the map also shows wells
      in neighboring states).
    - Map: one arrow per well: up for rising, down for falling, a flat bar
      for steady, a small gray dot when there is not enough data. Beside
      it, the map key counts the wells in each trend.
    - Filters: name or ID search, aquifer, county and trend.
    - Table: the same wells, sortable, with depth to water and lookbacks
      (each lookback's date is in its column header).
    - Details: facts about the chosen well and a chart of its depth to
      water (history/wells/<id>.json).

  Depth to water is measured down from the land surface, so a LARGER depth
  means LOWER water. The chart's scale is flipped so that up on the chart
  means higher water, and the chart says so. A flowing well has water
  above the land surface (a negative depth); it reads "ft above land
  surface" everywhere, never as a negative number.
  A link such as #/groundwater?id=<well id> opens the tab with that well chosen.

  Data: obs_wells.geojson (see docs/DATA_CONTRACT.md).
*/
"use strict";

(function () {
  const ui = window.HubUI;
  const esc = (text) => escapeHtml(text);
  let explorer = null;
  let dataDate = null; // the well file's data date: lookback dates count back from it

  const HELP = "Depth to water is measured down from the land surface: a larger number means lower water. A well is rising or falling when its level moved 0.1 ft or more in 30 days.";
  const DEPTH_CSV = "ft below land surface; negative means above";


  /* The trend word with its arrow. */
  function trendHtml(r) {
    const t = ui.trendScale.of(r.trend);
    return `<span class="hub-with-symbol">${ui.symbol(t.shape, t.color, { size: 16 })}${esc(t.name)}</span>`;
  }
  const trendRank = (r) => {
    const i = ui.trendScale.trends.findIndex((t) => t.name === r.trend);
    return i < 0 || i === 3 ? null : i;
  };

  /* "11.77 ft below land surface", or "18.19 ft above land surface" for a
     flowing well (a negative depth means the water stands above the ground). */
  function depthText(v) {
    if (ui.isMissing(v)) return ui.NA;
    return v < 0 ? `${ui.number(Math.abs(v), 2)} ft above land surface` : `${ui.number(v, 2)} ft below land surface`;
  }

  /* A depth under a title that already says "below land surface": "11.77 ft",
     or "18.19 ft above" for a flowing well. */
  function depthShort(v) {
    if (ui.isMissing(v)) return ui.NA;
    return v < 0 ? `${ui.number(Math.abs(v), 2)} ft above` : `${ui.number(v, 2)} ft`;
  }

  /* A depth in a table, whose header already says "ft below land surface":
     the plain number, or the same words as depthText for a flowing well. */
  function depthCell(v) {
    if (ui.isMissing(v)) return ui.NA;
    return v < 0 ? depthText(v) : ui.number(v, 2);
  }

  /* "+1.01 ft (water rose)"; a change that rounds to zero has no sign or word.
     A positive change_30d_ft means the water rose (see the column header). */
  function changeText(v) {
    if (ui.isMissing(v)) return ui.NA;
    const rounded = Number(v.toFixed(2));
    return `${ui.signed(v, 2, "ft")}${rounded > 0 ? " (water rose)" : rounded < 0 ? " (water fell)" : ""}`;
  }


  // The map key's classes: rising, steady, falling, then no trend.
  // Short ranges, so every row of the key is one line of name and one of range.
  const KEY_RANGES = { Rising: "up 0.1 ft or more", Steady: "moved less than 0.1 ft", Falling: "down 0.1 ft or more", "Not enough data": "no reading 30 days earlier" };
  const KEY_CLASSES = ui.trendScale.trends.map((t) => ({
    id: t.name, symbol: ui.symbol(t.shape, t.color, { size: 18 }),
    name: t.name === "Not enough data" ? "No 30-day trend" : t.name,
    range: KEY_RANGES[t.name],
  }));

  /* The table columns. Lookback headers carry their dates, so they are
     built once the file's data date is known. */
  function columnsFor(date) {
    return [
      { key: "name", label: "Well", type: "text" },
      { key: "trend", label: "30-day trend", type: "text", value: trendRank, text: (r) => ui.trendScale.of(r.trend).name, html: trendHtml },
      { key: "level_ft", label: "Depth to water (ft below land surface)", csvLabel: `Depth to water, latest (${DEPTH_CSV})`, type: "number", text: (r) => depthCell(r.level_ft) },
      { key: "level_date", label: "Reading date", type: "date" },
      { key: "change_30d_ft", label: "30-day change (ft, + is rising)", type: "number", text: (r) => ui.signed(r.change_30d_ft, 2) },
      { key: "percentile_class", label: "Compared with past years", type: "text" },
      ...ui.LOOKBACKS.map((lb) => ({
        key: `lb_${lb.key}`, label: ui.lookbackHeader(lb, date, "ft"), type: "number", text: (r) => depthCell(r[`lb_${lb.key}`]),
        csvLabel: `Depth to water, ${lb.label} (${ui.lookbackDate(date, lb) || "date not available"}) (${DEPTH_CSV})`,
      })),
      { key: "county", label: "County", type: "text" },
      { key: "aquifer", label: "Aquifer", type: "text" },
      { key: "data_status", label: "Status", type: "text", html: (r) => ui.statusHtml(r.data_status) },
      { key: "id", label: "Well ID", type: "text" },
    ];
  }

  /* Fill the chosen well's details: its latest water level, how it compares with past levels, its
     trend and its chart. */
  function details(r, body, stillWanted) {
    const t = ui.trendScale.of(r.trend);
    const compared = ui.isMissing(r.percentile_class)
      ? ui.NA
      : `${r.percentile_class} (${ui.ordinal(r.percentile)} for this day of the year; low means deeper than usual)`;
    body.innerHTML = `
      <p class="hub-lead">${esc(ui.isMissing(r.level_ft) ? "The latest water level is not available." : `Water was ${depthText(r.level_ft)} on ${ui.dateText(r.level_date)}.`)}</p>
      <h4 class="hub-minor-title">Depth to water below land surface, latest back to a year ago</h4>
      ${ui.statRow([
        { label: "Latest", value: depthShort(r.level_ft), note: ui.dateText(r.level_date) },
        ...ui.lookbackStats(dataDate, (lb) => depthShort(r[`lb_${lb.key}`])),
      ], { label: "Depth to water below land surface, latest back to a year ago" })}
      ${ui.facts([
        ["Well ID", r.id],
        ["Depth to water", ui.isMissing(r.level_ft) ? ui.NA : `${depthText(r.level_ft)} on ${ui.dateText(r.level_date)}`],
        ["30-day change in water level", changeText(r.change_30d_ft)],
        ["30-day trend", null, `<span class="hub-with-symbol">${ui.symbol(t.shape, t.color, { size: 16 })}${esc(t.name)}: ${esc(t.meaning)}</span>`],
        ["Compared with past years", compared],
        ["County", r.county],
        ["Aquifer", r.aquifer],
        ["River basin", r.river_basin],
        ["Data status", null, ui.statusHtml(r.data_status)],
      ])}
      <div class="hub-chart-slot">${ui.loadingHtml("Loading this well's history", 2)}</div>`;
    const slot = body.querySelector(".hub-chart-slot");
    ui.load(`history/wells/${encodeURIComponent(r.id)}.json`).then((file) => {
      if (!stillWanted()) return;
      if (!file || !Array.isArray(file.series)) {
        slot.classList.add("is-empty");
        slot.innerHTML = ui.emptyHtml("Water level history not available.", "A year of daily readings for this well is not published yet. Many wells are measured by hand only once or twice a year.");
        return;
      }
      ui.lineChart(slot, {
        title: "Depth to water, past year",
        yLabel: "Depth to water (ft below land surface); scale flipped: up is higher water",
        tableLabel: "Depth to water (ft below land surface)",
        series: file.series,
        invert: true,
        valueText: (v) => depthText(v),
        tableText: (v) => depthCell(v),
        note: `The scale is flipped: a larger depth means lower water, so lower on the chart is lower water. ${ui.fileDate(file) ? `Data as of ${ui.dateText(ui.fileDate(file))}.` : ""}`,
      });
    });
    return r.name;
  }

  /* The summary: the 30-day trend at the wells inside Missouri. The date
     line says how many wells the map shows and where they are. */
  function summaryParts(file, records) {
    const sum = ui.summaries.groundwater(file);
    const inside = records.filter((r) => r.in_missouri === true).length;
    const where = sum.flagged
      ? `The map shows ${ui.plural(records.length, "observation well", "observation wells")}: ${inside.toLocaleString("en-US")} in Missouri and ${(records.length - inside).toLocaleString("en-US")} in neighboring states`
      : `The map shows ${ui.plural(records.length, "observation well", "observation wells")} in and near Missouri`;
    return {
      headline: `<p class="hub-lead">${esc(sum.lead)}</p>`,
      notes: `${ui.asOf(ui.fileDate(file), { what: "Water level readings", source: ui.fileSource(file), note: where })}
        <p class="hub-help">${esc(HELP)}</p>`,
    };
  }

  /* Load the observation well file, then fill the map, table and key (or say it is missing). */
  async function loadData() {
    const file = await ui.load("obs_wells.geojson");
    if (!file || !Array.isArray(file.features)) {
      explorer.fail(ui.emptyHtml("Groundwater data are not available right now.",
        "The observation well file could not be loaded. Other tabs still work; try this one again later."));
      return;
    }
    const records = file.features
      .map((f) => ({ ...f.properties, name: f.properties.name || f.properties.id, coords: f.geometry && f.geometry.coordinates }))
      .filter((r) => !ui.isMissing(r.id));
    dataDate = ui.fileDate(file);
    config.columns = columnsFor(dataDate);
    explorer.setData(records, summaryParts(file, records), { dataDate });
  }

  const config = {
    id: "groundwater",
    title: "Groundwater",
    subtitle: "The latest water level in each observation well in and near Missouri, and its 30-day trend; readings of",
    noun: { one: "well", many: "wells" },
    loadingText: "Loading observation well readings",
    help: HELP,
    mapLabel: "Map of groundwater observation wells. Arrow shape and color show the 30-day trend. Every well on the map is also in the table below.",
    key: {
      title: "Map key: 30-day trend",
      caption: "Observation wells in Missouri by 30-day trend, and wells on the map in other states",
      classes: KEY_CLASSES,
      classOf: (r) => ui.trendScale.of(r.trend).name,
      split: true,
      note: (date) => `Change in the water level over the 30 days to each well's latest reading (readings of ${ui.dateText(date)}). Source: U.S. Geological Survey and Missouri Geological Survey.`,
    },
    caption: "Observation wells, depth to water latest back to a year ago",
    tableTitle: "Observation wells: latest reading back to a year ago",
    emptyDetails: ui.emptyHtml("No well selected.", "Search for a well, or choose one on the map or in the table, to see its water level, its trend and a chart of its past year."),
    filters: [
      { key: "aquifer", label: "Aquifer", allLabel: "All aquifers", value: (r) => r.aquifer, missingLabel: "Aquifer not available" },
      { key: "county", label: "County", allLabel: "All counties", value: (r) => r.county, missingLabel: "County not available" },
      {
        key: "trend", label: "30-day trend", allLabel: "All trends", value: (r) => ui.trendScale.of(r.trend).name,
        order: (value) => ui.trendScale.trends.findIndex((t) => t.name === value),
      },
    ],
    search: { label: "Search by well name or ID", hint: "For example, Cardwell or MO005.", text: (r) => `${r.name} ${r.id}` },
    columns: columnsFor(null),
    sort: { key: "name", dir: "ascending" },
    details,
    buildLayer: (map, records, onSelect) => ui.pointLayer(map, records, {
      id: (r) => r.id,
      latlng: (r) => (Array.isArray(r.coords) ? [r.coords[1], r.coords[0]] : null),
      icon: (r, selected) => {
        const t = ui.trendScale.of(r.trend);
        return ui.symbol(t.shape, t.color, { size: 16, selected });
      },
      title: (r) => r.name,
      popup: (r) => {
        const t = ui.trendScale.of(r.trend);
        return ui.popupHtml({
          name: r.name,
          status: `${ui.symbol(t.shape, t.color, { size: 16 })}<span>${esc(t.name === "Not enough data" ? ui.NO_TREND_LABEL : `${t.name} (30-day trend)`)}</span>`,
          facts: [["Depth to water", depthText(r.level_ft)], ["Date", ui.dateText(r.level_date)], ["County", r.county]],
        });
      },
      onSelect,
    }),
  };

  window.Hub = window.Hub || {};
  window.Hub.views = window.Hub.views || {};
  window.Hub.views.groundwater = {
    id: "groundwater",
    label: "Groundwater",
    mount(container, params) {
      explorer = ui.explorer(container, config);
      explorer.params(params);
      loadData();
    },
    update(params) {
      if (explorer) explorer.params(params);
    },
    shown() {
      if (explorer) explorer.shown();
    },
  };
})();
