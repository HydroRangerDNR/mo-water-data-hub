/*
  Lakes tab (#/lakes).

  Shows how full each Missouri-area lake is today and how that compares
  with a week, a month, three months, six months and a year ago.
    - Summary line: the statewide total from lake_groups.json.
    - Map: one circle per lake. Bigger circles hold more water; the color
      says how full the lake is (brown low, blue high, gray not available).
    - Filters: river basin and Corps of Engineers district.
    - Table: the same lakes, sortable, today back to a year ago.
    - Details: facts about the chosen lake and a chart of its past year
      (history/lakes/<lake_id>.json).
  A link such as #/lakes?id=TRUM opens the tab with that lake chosen.

  Data: lakes.geojson and lake_groups.json (see docs/DATA_CONTRACT.md).
  If either file is not published yet, the tab says so and keeps working.
*/
"use strict";

(function () {
  const ui = window.HubUI;
  const esc = (text) => escapeHtml(text);
  let explorer = null;

  // "Today" is the lookback reading for today when the file has it (null
  // when there is no reading within 3 days), else the latest percent full.
  const today = (r) => ("lb_today" in r ? r.lb_today : r.pct_full);

  /* The circle for one lake: area grows with capacity, color with percent full. */
  function circleStyle(maxCapacity) {
    return (r, selected) => {
      const cap = r.cons_capacity_af;
      const radius = ui.isMissing(cap) || !maxCapacity ? 6 : 5 + 13 * Math.sqrt(cap / maxCapacity);
      const missing = ui.isMissing(r.pct_full);
      return {
        radius,
        fillColor: ui.lakeScale.color(r.pct_full),
        fillOpacity: 0.95,
        color: selected ? "#1E3A62" : "#1F2F45",
        weight: selected ? 4 : 1.3,
        dashArray: missing && !selected ? "3 2" : null,
      };
    };
  }

  const legendHtml = ui.legend("Map legend: percent of the conservation pool that is full", [
    ...ui.lakeScale.bins.map((b) => ({ symbol: ui.symbol("circle", b.color), text: b.label })),
    { symbol: ui.symbol("circle", ui.lakeScale.missing.color, { dashed: true }), text: "Not available" },
    { symbol: '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><circle cx="6" cy="14" r="3.5" fill="#fff" stroke="#1F2F45"/><circle cx="13" cy="10" r="6.5" fill="#fff" stroke="#1F2F45"/></svg>', text: "Larger circles hold more water" },
  ]);

  const columns = [
    { key: "name", label: "Lake", type: "text" },
    { key: "today", label: "Today", type: "number", value: today, text: (r) => ui.percent(today(r)) },
    ...ui.LOOKBACKS.map((lb) => ({ key: `lb_${lb.key}`, label: lb.short, type: "number", text: (r) => ui.percent(r[`lb_${lb.key}`]) })),
    { key: "cons_capacity_af", label: "Capacity (acre-ft)", type: "number", text: (r) => ui.number(r.cons_capacity_af, 0) },
    { key: "river_basin", label: "River basin", type: "text" },
    { key: "corps_district", label: "Corps district", type: "text", text: (r) => (ui.isMissing(r.corps_district) ? "Not a Corps lake" : r.corps_district) },
    { key: "data_status", label: "Status", type: "text", html: (r) => ui.statusHtml(r.data_status) },
    { key: "pct_date", label: "Reading date", type: "date", value: (r) => r.pct_date || r.obs_date },
  ];


  /* The details panel for one lake. Returns the panel's title. */
  function details(r, body, stillWanted) {
    const date = r.pct_date || r.obs_date;
    const elevationNote = ui.isMissing(r.elev_ft) ? ui.NA : `${ui.withUnit(r.elev_ft, "ft", 2)} on ${ui.dateText(r.obs_date)}`;
    body.innerHTML = `
      ${r.headline ? `<p class="hub-lead">${esc(r.headline)}</p>` : ""}
      ${ui.statRow([
        { label: "Today", value: ui.percent(today(r)) },
        ...ui.LOOKBACKS.map((lb) => ({ label: lb.label, value: ui.percent(r[`lb_${lb.key}`]) })),
      ], { label: "Percent full, today back to a year ago" })}
      ${ui.facts([
        ["Percent full (conservation pool)", ui.isMissing(r.pct_full) ? ui.NA : `${ui.percent(r.pct_full)} on ${ui.dateText(date)}`],
        ["Water stored (conservation pool)", ui.withUnit(r.cons_storage_af, "acre-ft", 0)],
        ["Conservation pool capacity", ui.withUnit(r.cons_capacity_af, "acre-ft", 0)],
        ["Lake level", elevationNote],
        ["Top of conservation pool", ui.withUnit(r.top_cons_ft, "ft", 2)],
        ["Outflow", ui.withUnit(r.outflow_cfs, "cfs")],
        ["Operated by", r.owner],
        ["Corps district", ui.isMissing(r.corps_district) ? "Not a Corps lake" : r.corps_district],
        ["River basin", r.river_basin],
        ["County", r.county],
        ["Data status", null, ui.statusHtml(r.data_status)],
      ])}
      <div class="hub-chart-slot">${ui.loadingHtml("Loading this lake's history", 2)}</div>`;
    const slot = body.querySelector(".hub-chart-slot");
    ui.load(`history/lakes/${encodeURIComponent(r.id)}.json`).then((file) => {
      if (!stillWanted()) return;
      if (!file || !Array.isArray(file.series)) {
        slot.innerHTML = ui.emptyHtml("History not available.", "A year of daily readings for this lake is not published yet. The table shows its lookback values.");
        return;
      }
      const meta = file.metadata || {};
      // Lakes without published storage give elevation in feet instead.
      const isPercent = !/^ft|feet/i.test(String(meta.unit || ""));
      ui.lineChart(slot, {
        title: isPercent ? "Percent full, past year" : "Lake level, past year",
        yLabel: isPercent ? "Percent of the conservation pool full" : "Lake level (ft above sea level)",
        tableLabel: isPercent ? "Percent full (%)" : "Lake level (ft)",
        series: file.series,
        valueText: isPercent ? (v) => (ui.isMissing(v) ? ui.NA : `${ui.percent(v)} full`) : (v) => ui.withUnit(v, "ft", 2),
        // The file's own label says what each value is (and, for lakes
        // shown in feet, why percent full is not available).
        note: `${meta.label ? `${meta.label}. ` : "Daily readings. "}${ui.fileDate(file) ? `Data as of ${ui.dateText(ui.fileDate(file))}.` : ""}`,
      });
    });
    return r.name;
  }

  /* The statewide line above the map, from lake_groups.json. */
  function summaryHtml(lakesFile, groupsFile) {
    const sum = ui.summaries.lakes(groupsFile, ["1wk", "1mo", "3mo", "6mo", "1yr"]);
    const items = sum
      ? [...sum.items, { label: "Water stored", value: ui.withUnit(sum.group.storage_af, "acre-ft", 0), note: `of ${ui.withUnit(sum.group.capacity_af, "acre-ft", 0)}` }]
      : [{ label: "Statewide percent full", value: ui.NA, note: "the lake group totals are not published yet" }];
    return `${sum ? `<p class="hub-lead">${esc(sum.lead)}</p>` : ""}
      ${ui.statRow(items, { label: "Statewide lake storage, today back to a year ago" })}
      ${ui.asOf(ui.fileDate(lakesFile), { what: "Lake readings", source: ui.fileSource(lakesFile) })}
      <p class="hub-help">Percent full is the water in each lake's conservation pool divided by that pool's capacity. Statewide and group totals add storage and capacity first, then divide, so large lakes count more.</p>`;
  }

  async function loadData() {
    const [lakesFile, groupsFile] = await Promise.all([ui.load("lakes.geojson"), ui.load("lake_groups.json")]);
    if (!lakesFile || !Array.isArray(lakesFile.features)) {
      explorer.fail(ui.emptyHtml("Lake data are not available right now.",
        "The lake file (lakes.geojson) is not published yet or could not be loaded. Other tabs still work; try this one again after the nightly data refresh."));
      return;
    }
    const records = lakesFile.features.map((f) => ({
      ...f.properties,
      id: f.properties.lake_id,
      name: f.properties.lake_name || f.properties.lake_id,
      coords: f.geometry && f.geometry.coordinates,
    })).filter((r) => !ui.isMissing(r.id));
    explorer.setData(records, summaryHtml(lakesFile, groupsFile));
  }

  const config = {
    id: "lakes",
    title: "Lakes",
    intro: "How full each Missouri-area reservoir is today, compared with a week, a month and a year ago.",
    noun: { one: "lake", many: "lakes" },
    loadingText: "Loading lake readings",
    mapLabel: "Map of lakes. Circle size shows capacity and color shows percent full. Every lake on the map is also in the table below.",
    legendHtml,
    caption: "Lakes, percent full today back to a year ago",
    tableTitle: "Lakes: today back to a year ago",
    emptyDetails: ui.emptyHtml("No lake selected.", "Choose a lake on the map or a lake name in the table to see its facts and a chart of its past year."),
    filters: [
      { key: "basin", label: "River basin", allLabel: "All river basins", value: (r) => r.river_basin, missingLabel: "River basin not available" },
      { key: "district", label: "Corps of Engineers district", allLabel: "All districts and other lakes", value: (r) => r.corps_district, missingLabel: "Not a Corps lake" },
    ],
    search: null,
    columns,
    sort: { key: "name", dir: "ascending" },
    details,
    buildLayer: (map, records, onSelect) => {
      const maxCapacity = Math.max(0, ...records.map((r) => r.cons_capacity_af || 0));
      // Draw the biggest lakes first so small ones stay on top and clickable.
      const ordered = records.slice().sort((a, b) => (b.cons_capacity_af || 0) - (a.cons_capacity_af || 0));
      return ui.pointLayer(map, ordered, {
        id: (r) => r.id,
        latlng: (r) => (Array.isArray(r.coords) ? [r.coords[1], r.coords[0]] : null),
        circle: circleStyle(maxCapacity),
        popup: (r) => `<strong>${esc(r.name)}</strong><br>${esc(ui.isMissing(r.pct_full) ? "Percent full not available" : `${ui.percent(r.pct_full)} full on ${ui.dateText(r.pct_date || r.obs_date)}`)}`,
        onSelect,
      });
    },
  };

  window.Hub = window.Hub || {};
  window.Hub.views = window.Hub.views || {};
  window.Hub.views.lakes = {
    id: "lakes",
    label: "Lakes",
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
