/*
  Streamflow tab (#/streamflow).

  Shows today's flow at each active USGS streamgage in and near Missouri,
  and how it compares with the same day in past years.
    - Summary line: how many gages are in each flow condition.
    - Map: one symbol per gage. Down triangles are below normal, a circle
      is normal, up triangles are above normal (doubled for "much"), a
      gray diamond is not ranked. The colors repeat this; the words are in
      the legend and the table.
    - Filters: flow condition, river basin, county, and a name or ID search.
    - Table: the same gages, sortable, with flow, date, condition,
      percentile, the 7Q10 low flow where published, and lookbacks (each
      lookback's date is in its column header).
    - Details: facts about the chosen gage, a chart of its daily flow
      (history/gages/<id>.json, with an optional log scale) and a link to
      the gage's page on the USGS website.
  A link such as #/streamflow?id=USGS-06893000 opens the tab with that gage chosen.

  flow_cfs is usually the daily mean for flow_date. For some gages it is
  the latest single reading instead, and flow_kind says so ("daily mean" or "latest reading"); the tab then says
  "latest reading" next to the value. Older files without flow_kind are
  shown as plain "flow".

  Data: streamgages.geojson (see docs/DATA_CONTRACT.md).
*/
"use strict";

(function () {
  const ui = window.HubUI;
  const esc = (text) => escapeHtml(text);
  let explorer = null;
  let dataDate = null; // the gage file's data date: lookback dates count back from it

  const HELP = "Condition compares today's daily mean flow with flows on the same day in past years: normal is the 25th to 75th percentile. 7Q10 is the lowest 7-day average flow expected once in 10 years.";

  const isLatestReading = (r) => r.flow_kind === "latest reading";
  /* What flow_cfs is, as a label: "Latest reading", "Daily mean" or "Flow". */
  function flowLabel(r) {
    if (isLatestReading(r)) return "Latest reading";
    if (r.flow_kind === "daily mean") return "Daily mean";
    return "Flow";
  }
  /* "1,230 cfs on Dec 20, 2026", with "(latest reading)" when it is one. */
  function flowText(r) {
    if (ui.isMissing(r.flow_cfs)) return ui.NA;
    return `${ui.withUnit(r.flow_cfs, "cfs")} on ${ui.dateText(r.flow_date)}${isLatestReading(r) ? " (latest reading, not a daily mean)" : ""}`;
  }


  /* The class name and its symbol, as one table cell or legend entry. */
  function conditionHtml(r) {
    const c = ui.flowScale.of(r.percentile_class);
    return `<span class="hub-with-symbol">${ui.symbol(c.shape, c.color, { size: 16 })}${esc(c.name)}</span>`;
  }
  // Sort conditions from the driest to the wettest; not ranked sorts last.
  const conditionRank = (r) => {
    const i = ui.flowScale.classes.findIndex((c) => c.name === r.percentile_class);
    return i < 0 ? null : i;
  };

  /* The USGS web page for one gage: the address uses the number without "USGS-". */
  const usgsPage = (id) => `https://waterdata.usgs.gov/monitoring-location/${encodeURIComponent(String(id).replace(/^USGS-/, ""))}/`;

  const legendHtml = ui.legend("Map legend: flow compared with the same day in past years", [
    ...ui.flowScale.classes.map((c) => ({ symbol: ui.symbol(c.shape, c.color), text: c.name })),
    { symbol: ui.symbol(ui.flowScale.unranked.shape, ui.flowScale.unranked.color), text: "Not ranked" },
  ]);

  function columnsFor(records, date) {
    // The 7Q10 low flow is published for only some gages; the column
    // appears when at least one gage has it.
    const any7q10 = records.some((r) => !ui.isMissing(r.q7_10_cfs));
    const anyKind = records.some((r) => !ui.isMissing(r.flow_kind));
    return [
      { key: "name", label: "Streamgage", type: "text" },
      { key: "flow_cfs", label: "Flow (cfs)", type: "number" },
      // The date says when the flow is a single latest reading rather than a daily mean.
      { key: "flow_date", label: "Reading date", type: "date", text: (r) => `${ui.dateText(r.flow_date)}${isLatestReading(r) && !ui.isMissing(r.flow_date) ? ", latest reading" : ""}` },
      ...(anyKind ? [{ key: "flow_kind", label: "Flow is", type: "text", csvOnly: true }] : []),
      { key: "condition", label: "Condition", type: "text", value: conditionRank, text: (r) => ui.flowScale.of(r.percentile_class).name, html: conditionHtml },
      { key: "percentile", label: "Percentile", type: "number", text: (r) => ui.number(r.percentile, 0) },
      ...(any7q10 ? [{ key: "q7_10_cfs", label: "7Q10 low flow (cfs)", type: "number" }] : []),
      ...ui.LOOKBACKS.map((lb) => ({
        key: `lb_${lb.key}`, label: ui.lookbackHeader(lb, date, "cfs"), type: "number",
        csvLabel: `Daily mean flow, ${lb.label} (${ui.lookbackDate(date, lb) || "date not available"}) (cfs)`,
      })),
      { key: "county", label: "County", type: "text" },
      { key: "river_basin", label: "River basin", type: "text" },
      { key: "drainage_sqmi", label: "Drainage area (sq mi)", type: "number" },
      { key: "id", label: "USGS ID", type: "text" },
    ];
  }

  function details(r, body, stillWanted) {
    const c = ui.flowScale.of(r.percentile_class);
    // "Not ranked" is now a class name in the data, so test the number itself.
    const conditionText = ui.isMissing(r.percentile)
      ? (r.flow_kind === "latest reading"
        ? "Not ranked (ranks use daily means; this is a latest reading)"
        : "Not ranked (no percentile for this day of the year)")
      : `${c.name} (${ui.ordinal(r.percentile)} for this day of the year)`;
    body.innerHTML = `
      <p class="hub-lead">${esc(ui.isMissing(r.flow_cfs) ? "The latest flow is not available."
        : isLatestReading(r) ? `The latest reading was ${ui.withUnit(r.flow_cfs, "cfs")} on ${ui.dateText(r.flow_date)} (a single reading, not a daily mean).`
        : `${r.flow_kind === "daily mean" ? "Daily mean flow" : "Flow"} was ${ui.withUnit(r.flow_cfs, "cfs")} on ${ui.dateText(r.flow_date)}.`)}</p>
      ${ui.statRow([
        { label: flowLabel(r), value: ui.withUnit(r.flow_cfs, "cfs"), note: ui.dateText(r.flow_date) },
        ...ui.lookbackStats(dataDate, (lb) => ui.withUnit(r[`lb_${lb.key}`], "cfs")),
      ], { label: "Flow, latest back to a year ago (lookbacks are daily means)" })}
      ${ui.facts([
        ["USGS ID", r.id],
        [r.flow_kind === "daily mean" ? "Daily mean flow" : "Flow", flowText(r)],
        ["Condition", null, `<span class="hub-with-symbol">${ui.symbol(c.shape, c.color, { size: 16 })}${esc(conditionText)}</span>`],
        ["7Q10 low flow", ui.withUnit(r.q7_10_cfs, "cfs")],
        ["Drainage area", ui.withUnit(r.drainage_sqmi, "sq mi")],
        ["County", r.county],
        ["River basin", r.river_basin],
        ["Watershed (HUC8)", r.huc8],
      ])}
      <ul class="hub-links"><li><a href="${esc(usgsPage(r.id))}">USGS monitoring location page for ${esc(r.id)}</a></li></ul>
      <div class="hub-chart-slot">${ui.loadingHtml("Loading this gage's flow history", 2)}</div>`;
    const slot = body.querySelector(".hub-chart-slot");
    ui.load(`history/gages/${encodeURIComponent(r.id)}.json`).then((file) => {
      if (!stillWanted()) return;
      if (!file || !Array.isArray(file.series)) {
        slot.classList.add("is-empty");
        slot.innerHTML = ui.emptyHtml("Flow history not available.", "A year of daily flows for this gage is not published yet. The USGS page linked above has its full record.");
        return;
      }
      ui.lineChart(slot, {
        title: "Daily mean flow, past year",
        yLabel: "Flow (cubic feet per second)",
        tableLabel: "Flow (cfs)",
        series: file.series,
        unit: "cfs",
        allowLog: true,
        note: `A log scale spreads out low flows so they are easier to compare. ${ui.fileDate(file) ? `Data as of ${ui.dateText(ui.fileDate(file))}.` : ""}`,
      });
    });
    return r.name;
  }

  function summaryHtml(file, records) {
    const sum = ui.summaries.streamflow(file);
    return `<p class="hub-lead">${esc(sum.lead)}</p>
      ${ui.statRow(sum.items, { label: "Active streamgages by flow condition" })}
      ${ui.asOf(ui.fileDate(file), { what: "Flow readings", source: ui.fileSource(file), note: `${ui.plural(records.length, "active gage", "active gages")}, in Missouri and about 30 miles beyond` })}
      <p class="hub-help">${esc(HELP)}</p>`;
  }

  async function loadData() {
    const file = await ui.load("streamgages.geojson");
    if (!file || !Array.isArray(file.features)) {
      explorer.fail(ui.emptyHtml("Streamflow data are not available right now.",
        "The streamgage file could not be loaded. Other tabs still work; try this one again later."));
      return;
    }
    const records = file.features
      .filter((f) => f.properties && f.properties.active !== false)
      .map((f) => ({ ...f.properties, name: f.properties.name || f.properties.id, coords: f.geometry && f.geometry.coordinates }))
      .filter((r) => !ui.isMissing(r.id));
    dataDate = ui.fileDate(file);
    config.columns = columnsFor(records, dataDate);
    explorer.setData(records, summaryHtml(file, records), { dataDate });
  }

  const config = {
    id: "streamflow",
    title: "Streamflow",
    intro: "Today's flow at each active USGS streamgage in and near Missouri, compared with the same day in past years.",
    noun: { one: "streamgage", many: "streamgages" },
    loadingText: "Loading streamgage readings",
    summaryItems: ui.summaryItems.streamflow(),
    help: HELP,
    mapLabel: "Map of active streamgages. Symbol shape and color show the flow condition. Every gage on the map is also in the table below.",
    legendHtml,
    caption: "Active streamgages: flow, condition and lookbacks",
    tableTitle: "Streamgages: latest flow back to a year ago",
    emptyDetails: ui.emptyHtml("No streamgage selected.", "Choose a gage on the map or a gage name in the table to see its flow, how it compares with normal, and a chart of its past year."),
    filters: [
      {
        key: "condition", label: "Flow condition", allLabel: "All conditions", value: (r) => r.percentile_class, missingLabel: "Not ranked",
        order: (value) => ui.flowScale.classes.findIndex((c) => c.name === value),
      },
      { key: "basin", label: "River basin", allLabel: "All river basins", value: (r) => r.river_basin, missingLabel: "River basin not available" },
      { key: "county", label: "County", allLabel: "All counties", value: (r) => r.county, missingLabel: "County not available" },
    ],
    search: { label: "Search by gage name or ID", hint: "For example, Gasconade or 06934000.", text: (r) => `${r.name} ${r.id}` },
    columns: columnsFor([], null),
    sort: { key: "name", dir: "ascending" },
    details,
    buildLayer: (map, records, onSelect) => ui.pointLayer(map, records, {
      id: (r) => r.id,
      latlng: (r) => (Array.isArray(r.coords) ? [r.coords[1], r.coords[0]] : null),
      icon: (r, selected) => {
        const c = ui.flowScale.of(r.percentile_class);
        return ui.symbol(c.shape, c.color, { size: 16, selected });
      },
      title: (r) => r.name,
      popup: (r) => `<strong>${esc(r.name)}</strong><br>${esc(flowText(r))}<br>${esc(ui.flowScale.of(r.percentile_class).name)}`,
      onSelect,
    }),
  };

  window.Hub = window.Hub || {};
  window.Hub.views = window.Hub.views || {};
  window.Hub.views.streamflow = {
    id: "streamflow",
    label: "Streamflow",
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
