/*
  Drought tab (#/drought).

  Shows the U.S. Drought Monitor for each Missouri county this week, and
  Missouri's drought over the past two years.
    - Summary line: counties with any moderate drought or worse, the
      statewide share of area in drought, and the 4-week change.
    - Map: each county colored by its main drought category, in the
      official U.S. Drought Monitor colors, with a hatching per category
      that gets denser as drought gets worse, so the map also reads
      without color. Every category has its name in the legend, the table
      and the county's popup.
    - Filters: climate division and main drought category.
    - Table: the same counties, sortable: main drought category, the share
      of area in each category, D1 to D4 percent, and the 4- and 12-week
      change. By default the worst counties come first: most area in D1 to
      D4, then the worse main category.

  "Main drought category (D0 to D4)" is the drought category covering the
  most area in the county (dm_class), or None when the county has no area
  in D0 to D4. It is not the largest share overall: a county that is
  99.8% None and 0.2% D0 has D0 as its main drought category.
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
  let mapDate = null; // the Drought Monitor map date: the change columns count back from it

  const MAIN_LABEL = "Main drought category (D0 to D4)";
  const MAIN_NOTE = "The drought category covering the most area; None when there is no drought area.";
  const HELP = `The U.S. Drought Monitor is published each Thursday for conditions as of the Tuesday before. Categories run from D0 (abnormally dry) to D4 (exceptional drought). ${MAIN_LABEL}: ${MAIN_NOTE.charAt(0).toLowerCase()}${MAIN_NOTE.slice(1)} A 4-week change of half a percentage point or less counts as no change.`;

  /* The category's color swatch and its name, e.g. "D2 Severe drought". */
  function categoryHtml(cls) {
    const c = scale.of(cls);
    if (!c) return `<span class="hub-with-symbol">${scale.swatch(null)}<span class="na">${ui.NA}</span></span>`;
    return `<span class="hub-with-symbol">${scale.swatch(cls)}${esc(scale.label(cls))}</span>`;
  }

  /* "+12.0, worse" (percentage points of the county's area in D1 to D4).
     When the published trend is "No change" (a change of half a point or
     less), that comes first, so a small change such as −0.1 does not read
     as a change: "No change (−0.1)". */
  function changeText(value, word) {
    if (ui.isMissing(value)) return ui.NA;
    if (word === "No change") return `No change (${ui.signed(value, 1)})`;
    return `${ui.signed(value, 1)}${word ? `, ${String(word).toLowerCase()}` : ""}`;
  }

  /* A change column header with the date it counts from:
     "4-week change since Nov 17 (pts)". */
  function changeHeader(weeks, date) {
    const from = ui.daysBefore(date, weeks * 7);
    return `${weeks}-week change${from ? ` since ${ui.shortDate(from, date)}` : ""} (pts)`;
  }

  // The order used by the climate division filter: by its number, "(4)".
  const divisionNumber = (value) => Number((String(value).match(/\((\d+)\)/) || [])[1]) || 99;

  // The hatching patterns go in front of the legend; the map, the legend,
  // the table and the details all use them.
  const legendHtml = scale.patternDefs() + ui.legend(`Map legend: ${MAIN_LABEL} in each county (U.S. Drought Monitor)`, [
    ...scale.categories.map((c) => ({ symbol: scale.swatch(c.cls), text: scale.label(c.cls) })),
    { symbol: scale.swatch(null), text: "Not available" },
  ]);

  const shareColumns = scale.categories.map((c) => ({
    key: c.key, label: c.cls < 0 ? "None (%)" : `${c.code} (%)`, type: "number", text: (r) => ui.number(r[c.key], 1),
  }));

  /* The table columns. The change headers carry the date they count
     from, so they are built once the map date is known. */
  function columnsFor(date) {
    return [
      { key: "name", label: "County", type: "text" },
      { key: "dm_class", label: MAIN_LABEL, type: "text", value: (r) => r.dm_class, text: (r) => scale.label(r.dm_class), html: (r) => categoryHtml(r.dm_class) },
      ...shareColumns,
      // Sorted by the value as shown (one decimal), so 100.01 and 100.0 tie
      // and the worse main category decides, as a reader would expect.
      { key: "d1_d4", label: "D1 to D4 (%)", type: "number", value: (r) => (ui.isMissing(r.d1_d4) ? null : Math.round(r.d1_d4 * 10) / 10), text: (r) => ui.number(r.d1_d4, 1), csv: (r) => r.d1_d4 },
      { key: "change_4wk", label: changeHeader(4, date), type: "number", text: (r) => changeText(r.change_4wk, r.trend_4wk) },
      { key: "trend_4wk", label: "4-week trend", type: "text", csvOnly: true },
      { key: "change_12wk", label: changeHeader(12, date), type: "number", text: (r) => changeText(r.change_12wk) },
      { key: "climate_division", label: "Climate division", type: "text", value: (r) => r.climate_division },
      { key: "map_date", label: "Drought Monitor map date", type: "date", csvOnly: true },
    ];
  }

  function details(r, body) {
    const lead = r.headline || (ui.isMissing(r.d1_d4) ? null : `${ui.percent(r.d1_d4)} of ${r.name} is in moderate drought or worse (D1 to D4).`);
    const bars = scale.categories.map((c) => {
      const v = r[c.key];
      const width = ui.isMissing(v) ? 0 : Math.max(0, Math.min(100, v));
      return `<li class="hub-bar-row">
          <span class="hub-bar-row__label">${scale.swatch(c.cls)}${esc(scale.label(c.cls))}</span>
          <span class="hub-bar-track" aria-hidden="true"><span class="hub-bar-fill hub-bar-fill--outlined" style="width:${width}%;background:${c.color}"></span></span>
          <span class="hub-bar-row__value">${ui.textHtml(ui.percent(v))}</span>
        </li>`;
    }).join("");
    body.innerHTML = `
      ${lead ? `<p class="hub-lead">${esc(lead)}</p>` : ""}
      ${ui.facts([
        [MAIN_LABEL, null, categoryHtml(r.dm_class)],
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
      <p class="hub-help">${esc(HELP)}</p>`;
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
    mapDate = ui.droughtCounties(countyFile).mapDate;
    config.columns = columnsFor(mapDate);
    explorer.setData(records, summaryHtml(countyFile, stateFile), { dataDate: mapDate });
    drawStateChart(stateFile);
  }

  const config = {
    id: "drought",
    title: "Drought",
    intro: "This week's U.S. Drought Monitor for each Missouri county, and Missouri's drought over the past two years.",
    noun: { one: "county", many: "counties" },
    loadingText: "Loading the Drought Monitor",
    summaryItems: ui.summaryItems.drought(),
    help: HELP,
    mapLabel: "Map of Missouri counties colored and hatched by their main U.S. Drought Monitor category. Every county is also in the table below.",
    legendHtml,
    caption: "Counties, share of area in each drought category",
    tableTitle: "Counties: drought categories and change",
    emptyDetails: ui.emptyHtml("No county selected.", "Choose a county on the map or in the table to see how much of it is in each drought category and how that changed."),
    filters: [
      { key: "division", label: "Climate division", allLabel: "All of Missouri", value: (r) => r.climate_division, missingLabel: "Division not available", order: divisionNumber },
      {
        key: "category", label: MAIN_LABEL, allLabel: "All categories", hint: MAIN_NOTE,
        value: (r) => (ui.isMissing(r.dm_class) ? null : String(r.dm_class)),
        optionLabel: (value) => scale.label(Number(value)), order: (value) => Number(value),
      },
    ],
    search: null,
    columns: columnsFor(null),
    // Worst first: most area in D1 to D4, then the worse main category,
    // then the most area in D0 (so abnormally dry counties come before
    // counties with none).
    sort: { key: "d1_d4", dir: "descending", then: [{ key: "dm_class", dir: "descending" }, { key: "d0", dir: "descending" }] },
    details,
    buildLayer: (map, records, onSelect) => {
      const byId = new Map(records.map((r) => [String(r.id), r]));
      return ui.areaLayer(map, config.shapes, {
        id: (f) => f.properties.geoid,
        style: (f, selected, dimmed) => {
          const r = byId.get(String(f.properties.geoid)) || {};
          const c = scale.of(r.dm_class);
          return {
            fillColor: scale.fill(c ? c.cls : null),
            fillOpacity: dimmed ? 0.15 : 0.85,
            color: selected ? "#1E3A62" : "#6B7787",
            weight: selected ? 3.5 : 0.8,
            opacity: dimmed && !selected ? 0.4 : 1,
          };
        },
        label: (f) => {
          const r = byId.get(String(f.properties.geoid)) || {};
          return `${r.name || f.properties.name}: ${scale.label(r.dm_class)}`;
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
