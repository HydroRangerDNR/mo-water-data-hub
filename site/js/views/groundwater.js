/*
  Groundwater tab (#/groundwater).

  Shows the latest water level in each groundwater observation well in
  and near Missouri, and whether it has been rising or falling.
    - Summary line: how many wells are rising, steady or falling over 30 days.
    - Map: one arrow per well: up for rising, down for falling, a flat bar
      for steady, a small gray dot when there is not enough data.
    - Filters: name or ID search, aquifer, county and trend.
    - Table: the same wells, sortable, with depth to water and lookbacks.
    - Details: facts about the chosen well and a chart of its depth to
      water (history/wells/<id>.json).

  Depth to water is measured down from the land surface, so a LARGER depth
  means LOWER water. The chart's scale is flipped so that up on the chart
  means higher water, and the chart says so.
  A link such as #/groundwater?id=<well id> opens the tab with that well chosen.

  Data: obs_wells.geojson (see docs/DATA_CONTRACT.md).
*/
"use strict";

(function () {
  const ui = window.HubUI;
  const esc = (text) => escapeHtml(text);
  let explorer = null;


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

  /* "+1.01 ft (water rose)" */
  function changeText(v) {
    if (ui.isMissing(v)) return ui.NA;
    return `${ui.signed(v, 2, "ft")}${v > 0 ? " (water rose)" : v < 0 ? " (water fell)" : ""}`;
  }


  const legendHtml = ui.legend("Map legend: 30-day trend of the water level", ui.trendScale.trends.map((t) => ({
    symbol: ui.symbol(t.shape, t.color), text: t.name === "Not enough data" ? "Not enough data" : `${t.name} (${t.meaning.replace(" in 30 days", "")})`,
  })));

  const columns = [
    { key: "name", label: "Well", type: "text" },
    { key: "trend", label: "30-day trend", type: "text", value: trendRank, text: (r) => ui.trendScale.of(r.trend).name, html: trendHtml },
    { key: "level_ft", label: "Depth to water (ft)", type: "number", text: (r) => ui.number(r.level_ft, 2) },
    { key: "level_date", label: "Reading date", type: "date" },
    { key: "change_30d_ft", label: "30-day change (ft, + is rising)", type: "number", text: (r) => ui.signed(r.change_30d_ft, 2) },
    { key: "percentile_class", label: "Compared with past years", type: "text" },
    ...ui.LOOKBACKS.map((lb) => ({ key: `lb_${lb.key}`, label: `${lb.short} (ft)`, type: "number", text: (r) => ui.number(r[`lb_${lb.key}`], 2) })),
    { key: "county", label: "County", type: "text" },
    { key: "aquifer", label: "Aquifer", type: "text" },
    { key: "data_status", label: "Status", type: "text", html: (r) => ui.statusHtml(r.data_status) },
    { key: "id", label: "Well ID", type: "text" },
  ];

  function details(r, body, stillWanted) {
    const t = ui.trendScale.of(r.trend);
    const compared = ui.isMissing(r.percentile_class)
      ? ui.NA
      : `${r.percentile_class} (${ui.ordinal(r.percentile)} for this day of the year; low means deeper than usual)`;
    body.innerHTML = `
      <p class="hub-lead">${esc(ui.isMissing(r.level_ft) ? "The latest water level is not available." : `Water was ${depthText(r.level_ft)} on ${ui.dateText(r.level_date)}.`)}</p>
      ${ui.statRow([
        { label: "Today", value: ui.withUnit("lb_today" in r ? r.lb_today : r.level_ft, "ft", 2) },
        ...ui.LOOKBACKS.map((lb) => ({ label: lb.label, value: ui.withUnit(r[`lb_${lb.key}`], "ft", 2) })),
      ], { label: "Depth to water, today back to a year ago" })}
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
        slot.innerHTML = ui.emptyHtml("Water level history not available.", "A year of daily readings for this well is not published yet. Many wells are measured by hand only once or twice a year.");
        return;
      }
      ui.lineChart(slot, {
        title: "Depth to water, past year",
        yLabel: "Depth to water (ft below land surface); scale flipped: up is higher water",
        tableLabel: "Depth to water (ft)",
        series: file.series,
        invert: true,
        valueText: (v) => depthText(v),
        note: `The scale is flipped: a larger depth means lower water, so lower on the chart is lower water. ${ui.fileDate(file) ? `Data as of ${ui.dateText(ui.fileDate(file))}.` : ""}`,
      });
    });
    return r.name;
  }

  function summaryHtml(file) {
    const sum = ui.summaries.groundwater(file);
    return `<p class="hub-lead">${esc(sum.lead)}</p>
      ${ui.statRow(sum.items, { label: "Observation wells by 30-day trend" })}
      ${ui.asOf(ui.fileDate(file), { what: "Water level readings", source: ui.fileSource(file), note: "wells in Missouri and about 30 miles beyond" })}
      <p class="hub-help">Depth to water is measured down from the land surface: a larger number means lower water. A well is rising or falling when its level moved 0.1 ft or more in 30 days.</p>`;
  }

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
    explorer.setData(records, summaryHtml(file));
  }

  const config = {
    id: "groundwater",
    title: "Groundwater",
    intro: "The latest water level in each groundwater observation well in and near Missouri, and whether it is rising or falling.",
    noun: { one: "well", many: "wells" },
    loadingText: "Loading observation well readings",
    mapLabel: "Map of groundwater observation wells. Arrow shape and color show the 30-day trend. Every well on the map is also in the table below.",
    legendHtml,
    caption: "Observation wells, depth to water",
    tableTitle: "Observation wells: today back to a year ago",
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
    columns,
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
      popup: (r) => `<strong>${esc(r.name)}</strong><br>${esc(depthText(r.level_ft))}<br>30-day trend: ${esc(ui.trendScale.of(r.trend).name)}`,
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
