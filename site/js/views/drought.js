/*
  Drought tab (#/drought).

  Shows the U.S. Drought Monitor for each Missouri county this week, and
  Missouri's drought over the past two years.
    - Summary line: counties with any moderate drought or worse, the
      statewide share of area in drought, and the 4-week change.
    - Map: each county colored by its largest drought category, in the
      official U.S. Drought Monitor colors. Every color has its name in
      the legend, the table and the county's popup.
    - Filters: climate division and largest category.
    - Table: the same counties, sortable: largest category, the share of
      area in each category, D1 to D4 percent, and the 4- and 12-week change.
    - Details: one county's shares as bars with their numbers written out.
    - Chart: Missouri's area in each category, week by week, for the last
      two years (drought_state.json), with the numbers as a table.
  A link such as #/drought?id=29001 opens the tab with that county chosen.

  Data: missouri_counties.geojson, drought_by_county.json and
  drought_state.json (see docs/DATA_CONTRACT.md).
*/
"use strict";

(function () {
  const ui = window.HubUI;
  const esc = (text) => escapeHtml(text);
  const scale = ui.droughtScale;
  let explorer = null;

  /* The category's color swatch and its name, e.g. "D2 Severe drought". */
  function categoryHtml(cls) {
    const c = scale.of(cls);
    if (!c) return `<span class="hub-with-symbol">${ui.swatch("#B8BEC6")}<span class="na">${ui.NA}</span></span>`;
    return `<span class="hub-with-symbol">${ui.swatch(c.color)}${esc(scale.label(cls))}</span>`;
  }

  /* "+12.0, worse" (percentage points of the county's area in D1 to D4). */
  function changeText(value, word) {
    if (ui.isMissing(value)) return ui.NA;
    return `${ui.signed(value, 1)}${word ? `, ${String(word).toLowerCase()}` : ""}`;
  }

  // The order used by the climate division filter: by its number, "(4)".
  const divisionNumber = (value) => Number((String(value).match(/\((\d+)\)/) || [])[1]) || 99;

  const legendHtml = ui.legend("Map legend: largest drought category in each county (U.S. Drought Monitor)", [
    ...scale.categories.map((c) => ({ symbol: ui.swatch(c.color), text: scale.label(c.cls) })),
    { symbol: ui.swatch("#B8BEC6"), text: "Not available" },
  ]);

  const shareColumns = scale.categories.map((c) => ({
    key: c.key, label: c.cls < 0 ? "None (%)" : `${c.code} (%)`, type: "number", text: (r) => ui.number(r[c.key], 1),
  }));

  const columns = [
    { key: "name", label: "County", type: "text" },
    { key: "dm_class", label: "Largest category", type: "text", value: (r) => r.dm_class, text: (r) => scale.label(r.dm_class), html: (r) => categoryHtml(r.dm_class) },
    ...shareColumns,
    { key: "d1_d4", label: "D1 to D4 (%)", type: "number", text: (r) => ui.number(r.d1_d4, 1) },
    { key: "change_4wk", label: "4-week change (pts)", type: "number", text: (r) => changeText(r.change_4wk, r.trend_4wk) },
    { key: "change_12wk", label: "12-week change (pts)", type: "number", text: (r) => changeText(r.change_12wk) },
    { key: "climate_division", label: "Climate division", type: "text", value: (r) => r.climate_division },
  ];

  function details(r, body) {
    const lead = r.headline || (ui.isMissing(r.d1_d4) ? null : `${ui.percent(r.d1_d4)} of ${r.name} is in moderate drought or worse (D1 to D4).`);
    const bars = scale.categories.map((c) => {
      const v = r[c.key];
      const width = ui.isMissing(v) ? 0 : Math.max(0, Math.min(100, v));
      return `<li class="hub-bar-row">
          <span class="hub-bar-row__label">${ui.swatch(c.color)}${esc(scale.label(c.cls))}</span>
          <span class="hub-bar-track" aria-hidden="true"><span class="hub-bar-fill hub-bar-fill--outlined" style="width:${width}%;background:${c.color}"></span></span>
          <span class="hub-bar-row__value">${ui.textHtml(ui.percent(v))}</span>
        </li>`;
    }).join("");
    body.innerHTML = `
      ${lead ? `<p class="hub-lead">${esc(lead)}</p>` : ""}
      ${ui.facts([
        ["Largest category", null, categoryHtml(r.dm_class)],
        ["Moderate drought or worse (D1 to D4)", ui.isMissing(r.d1_d4) ? ui.NA : `${ui.percent(r.d1_d4)} of the county's area`],
        ["Change over 4 weeks", ui.isMissing(r.change_4wk) ? ui.NA : `${changeText(r.change_4wk, r.trend_4wk)} (percentage points of area in D1 to D4)`],
        ["Change over 12 weeks", ui.isMissing(r.change_12wk) ? ui.NA : `${changeText(r.change_12wk)} (percentage points)`],
        ["Climate division", r.climate_division],
        ["Drought Monitor map date", ui.dateText(r.map_date)],
      ])}
      <h4 class="hub-subtitle">Share of the county's area in each category</h4>
      <ul class="hub-bars">${bars}</ul>
      <p class="hub-help">Each share is the category alone, so the shares add up to 100%.</p>`;
    return r.name;
  }

  function summaryHtml(countyFile, stateFile) {
    const sum = ui.summaries.drought(countyFile, stateFile);
    return `<p class="hub-lead">${esc(sum.lead)}</p>
      ${ui.statRow(sum.items, { label: "Drought in Missouri" })}
      ${ui.asOf(sum.counties.mapDate, { what: "Drought Monitor map", source: ui.fileSource(countyFile) })}
      <p class="hub-help">The U.S. Drought Monitor is published each Thursday for conditions as of the Tuesday before. Categories run from D0 (abnormally dry) to D4 (exceptional drought).</p>`;
  }

  /* The statewide chart under the table: two years of weekly shares. */
  function drawStateChart(stateFile) {
    const box = document.createElement("section");
    box.className = "panel hub-trendbox";
    box.setAttribute("aria-labelledby", "drought-trend-title");
    box.innerHTML = `<h3 class="hub-panel-title" id="drought-trend-title">Missouri's area in drought, past two years</h3>
      ${ui.legend("Chart legend: drought categories", scale.categories.filter((c) => c.cls >= 0).map((c) => ({ symbol: ui.swatch(c.color), text: scale.label(c.cls) })))}
      <div class="hub-chart-slot"></div>`;
    explorer.extraEl.appendChild(box);
    const slot = box.querySelector(".hub-chart-slot");
    const state = ui.droughtStatewide(stateFile);
    if (!state.weeks.length) {
      slot.innerHTML = ui.emptyHtml("The statewide drought history is not available yet.",
        "This chart needs the weekly statewide file (drought_state.json), which is not published yet. The county map and table above are current.");
      return;
    }
    ui.bandChart(slot, {
      title: "Percent of Missouri's area in each drought category, weekly",
      yLabel: "Percent of Missouri's area",
      rows: state.weeks.map((w) => ({ date: w.map_date, values: w })),
      bands: scale.categories.filter((c) => c.cls >= 0).map((c) => ({ key: c.key, label: c.code, color: c.color })),
      totalFrom: 1,
      totalLabel: "D1 to D4",
      step: "week",
      note: `Each band is drawn on top of the worse ones, so the top edge of the yellow band is the share of Missouri in D0 or worse. ${ui.fileDate(stateFile) ? `Data as of ${ui.dateText(ui.fileDate(stateFile))}.` : ""}`,
    });
  }

  async function loadData() {
    const [shapes, countyFile, stateFile] = await Promise.all([
      ui.load("missouri_counties.geojson"), ui.load("drought_by_county.json"), ui.load("drought_state.json"),
    ]);
    if (!shapes || !Array.isArray(shapes.features) || !countyFile || !countyFile.data) {
      explorer.fail(ui.emptyHtml("County drought data are not available right now.",
        "The county outlines or the county drought file could not be loaded. Other tabs still work; try this one again later."));
      drawStateChart(stateFile);
      return;
    }
    config.shapes = shapes;
    const records = shapes.features.map((f) => {
      const geoid = f.properties.geoid;
      const rec = countyFile.data[geoid] || null;
      const d = ui.countyDrought(rec) || {};
      return {
        id: geoid,
        name: (rec && rec.county_name) || f.properties.name || geoid,
        ...d,
        climate_division: rec ? rec.climate_division : null,
        change_4wk: rec ? rec.change_4wk : null,
        change_12wk: rec ? rec.change_12wk : null,
        trend_4wk: rec ? rec.trend_4wk : null,
        map_date: rec ? rec.map_date : null,
        headline: rec ? rec.headline : null,
      };
    });
    explorer.setData(records, summaryHtml(countyFile, stateFile));
    drawStateChart(stateFile);
  }

  const config = {
    id: "drought",
    title: "Drought",
    intro: "This week's U.S. Drought Monitor for each Missouri county, and Missouri's drought over the past two years.",
    noun: { one: "county", many: "counties" },
    loadingText: "Loading the Drought Monitor",
    mapLabel: "Map of Missouri counties colored by their largest U.S. Drought Monitor category. Every county is also in the table below.",
    legendHtml,
    caption: "Counties, share of area in each drought category",
    tableTitle: "Counties: drought categories and change",
    emptyDetails: ui.emptyHtml("No county selected.", "Choose a county on the map or in the table to see how much of it is in each drought category and how that changed."),
    filters: [
      { key: "division", label: "Climate division", allLabel: "All of Missouri", value: (r) => r.climate_division, missingLabel: "Division not available", order: divisionNumber },
      {
        key: "category", label: "Largest category", allLabel: "All categories",
        value: (r) => (ui.isMissing(r.dm_class) ? null : String(r.dm_class)),
        optionLabel: (value) => scale.label(Number(value)), order: (value) => Number(value),
      },
    ],
    search: null,
    columns,
    sort: { key: "d1_d4", dir: "descending" },
    details,
    buildLayer: (map, records, onSelect) => {
      const byId = new Map(records.map((r) => [String(r.id), r]));
      return ui.areaLayer(map, config.shapes, {
        id: (f) => f.properties.geoid,
        style: (f, selected, dimmed) => {
          const r = byId.get(String(f.properties.geoid)) || {};
          const c = scale.of(r.dm_class);
          return {
            fillColor: c ? c.color : "#B8BEC6",
            fillOpacity: dimmed ? 0.15 : 0.85,
            color: selected ? "#1E3A62" : "#6B7787",
            weight: selected ? 3.5 : 0.8,
            opacity: dimmed && !selected ? 0.4 : 1,
          };
        },
        popup: (f) => {
          const r = byId.get(String(f.properties.geoid)) || {};
          return `<strong>${esc(r.name || f.properties.name)}</strong><br>${esc(scale.label(r.dm_class))}<br>D1 to D4: ${esc(ui.percent(r.d1_d4))}`;
        },
        onSelect,
      });
    },
  };

  window.Hub = window.Hub || {};
  window.Hub.views = window.Hub.views || {};
  window.Hub.views.drought = {
    id: "drought",
    label: "Drought",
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
