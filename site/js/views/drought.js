/*
  Drought tab (#/drought).

  Shows the U.S. Drought Monitor for each Missouri county this week, and
  Missouri's drought over the past two years. Missouri has 114 counties and
  one independent city, the City of St. Louis; the Drought Monitor lists
  the city with the counties, so counts read "114 counties and the City
  of St. Louis", never "115 counties".
    - Headline (beside the map): counties with any moderate drought or
      worse and the statewide share of area in drought; under the map, the
      full row adds how many counties got worse or better over 4 weeks.
    - Map: each county colored by its main drought category, in the
      official U.S. Drought Monitor colors, with a hatching per category
      that gets denser as drought gets worse, so the map also reads
      without color. Every category has its name in the map key (which
      counts the counties in each), the table and the county's popup.
    - Filters: climate division and main drought category.
    - Table: the same counties, sortable: main drought category, the share
      of area in each category, D1 to D4 percent, the Drought Severity and
      Coverage Index and its 4-week change. By default the worst counties
      come first: most area in D1 to D4, then the worse main category.

  "Main drought category" (dm_class) is the category covering the most
  area among None, D0, D1, D2, D3 and D4; a tie goes to the worse
  category. So a county that is 99.99% None and 0.01% D0 reads None.

  The 4-week change uses the Drought Severity and Coverage Index (dsci,
  0 to 500, higher is worse): the sum of the county's percent of area in
  D0 or worse, D1 or worse, D2 or worse, D3 or worse and D4, the index the
  Drought Monitor publishes. A county moving from D3 to D4 shows as worse
  even when its share in D1 to D4 stays at 100%. trend_4wk says "Worse" or
  "Better" when the index moved more than 5 points, else "No change".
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

  const MAIN_LABEL = "Main drought category";
  const MAIN_NOTE = "The category covering the most area among None and D0 to D4; a tie goes to the worse category.";
  const INDEX_NAME = "Drought Severity and Coverage Index";
  const HELP = "The U.S. Drought Monitor is published each Thursday for conditions as of the Tuesday before; categories run from D0 (abnormally dry) to D4 (exceptional drought). " +
    `The ${INDEX_NAME} adds up a county's percent of area in D0 or worse, D1 or worse, D2 or worse, D3 or worse and D4 (0 to 500, higher is worse); a 4-week change of more than 5 points counts as worse or better.`;

  // The City of St. Louis (FIPS 29510) is counted with the counties.
  const ST_LOUIS_CITY = "29510";
  let hasCity = false;
  let countyTotal = 0;
  const totalText = (n) => ui.countiesText(n, hasCity);

  /* The category's color swatch and its name, e.g. "D2 Severe drought". */
  function categoryHtml(cls) {
    const c = scale.of(cls);
    if (!c) return `<span class="hub-with-symbol">${scale.swatch(null)}<span class="na">${ui.NA}</span></span>`;
    return `<span class="hub-with-symbol">${scale.swatch(cls)}${esc(scale.label(cls))}</span>`;
  }

  /* A change in the share of the county's area in D1 to D4, in
     percentage points: "+12.0" or "−0.1". */
  const pointsText = (value) => (ui.isMissing(value) ? ui.NA : ui.signed(value, 1));

  /* The 4-week change in the Drought Severity and Coverage Index, with the
     published trend word: "−33, better", "+2, no change". */
  function indexChangeText(r) {
    if (ui.isMissing(r.dsci_change_4wk)) return ui.NA;
    return `${ui.signed(r.dsci_change_4wk, 0)}${r.trend_4wk ? `, ${String(r.trend_4wk).toLowerCase()}` : ""}`;
  }

  /* The dates a change runs between: "Nov 17 to Dec 15". */
  function changeSpan(weeks, date) {
    const from = ui.daysBefore(date, weeks * 7);
    return from ? `${ui.shortDate(from, date)} to ${ui.shortDate(date, date)}` : null;
  }

  // The order used by the climate division filter: by its number, "(4)".
  const divisionNumber = (value) => Number((String(value).match(/\((\d+)\)/) || [])[1]) || 99;

  // The map key's classes: None, D0 to D4, then "not available". The
  // hatching patterns they use are drawn once at the top of the tab.
  const KEY_CLASSES = [
    ...scale.categories.map((c) => ({ id: String(c.cls), symbol: scale.swatch(c.cls), name: scale.label(c.cls), range: null })),
    { id: "na", symbol: scale.swatch(null), name: "Not available", range: null },
  ];

  const shareColumns = scale.categories.map((c) => ({
    key: c.key, label: c.cls < 0 ? "None (%)" : `${c.code} (%)`, type: "number", text: (r) => ui.number(r[c.key], 1),
  }));

  /* The table columns. The change headers carry the dates they run
     between, so they are built once the map date is known. */
  function columnsFor(date) {
    const span4 = changeSpan(4, date);
    const span12 = changeSpan(12, date);
    return [
      { key: "name", label: "County", type: "text" },
      { key: "dm_class", label: MAIN_LABEL, type: "text", value: (r) => r.dm_class, text: (r) => scale.label(r.dm_class), html: (r) => categoryHtml(r.dm_class) },
      ...shareColumns,
      // Sorted by the value as shown (one decimal), so 100.01 and 100.0 tie
      // and the worse main category decides, as a reader would expect.
      { key: "d1_d4", label: "D1 to D4 (%)", type: "number", value: (r) => (ui.isMissing(r.d1_d4) ? null : Math.round(r.d1_d4 * 10) / 10), text: (r) => ui.number(r.d1_d4, 1), csv: (r) => r.d1_d4 },
      { key: "dsci", label: `${INDEX_NAME} (0 to 500)`, type: "number", text: (r) => ui.number(r.dsci, 0) },
      {
        key: "dsci_change_4wk", label: `Index change${span4 ? `, ${span4}` : ", 4 weeks"}`, type: "number", text: indexChangeText,
        csv: (r) => r.dsci_change_4wk, csvLabel: `${INDEX_NAME}, change over 4 weeks${span4 ? ` (${span4})` : ""} (index points)`,
      },
      { key: "trend_4wk", label: "4-week trend (index change of more than 5 points)", type: "text", csvOnly: true },
      { key: "dsci_4wk_ago", label: `${INDEX_NAME}, 4 weeks earlier`, type: "number", csvOnly: true },
      {
        key: "change_12wk", label: `D1 to D4 change${span12 ? `, ${span12}` : ", 12 weeks"} (pts)`, type: "number", text: (r) => pointsText(r.change_12wk),
        csvLabel: `Change in area in D1 to D4 over 12 weeks${span12 ? ` (${span12})` : ""} (percentage points)`,
      },
      {
        key: "change_4wk", label: "Change in area in D1 to D4 over 4 weeks (percentage points)", type: "number", csvOnly: true,
      },
      { key: "climate_division", label: "Climate division", type: "text", value: (r) => r.climate_division },
      { key: "map_date", label: "Drought Monitor map date", type: "date", csvOnly: true },
    ];
  }

  /* Fill the chosen county's details: a headline sentence and one bar for each drought category. */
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
    const span4 = changeSpan(4, r.map_date);
    body.innerHTML = `
      ${lead ? `<p class="hub-lead">${esc(lead)}</p>` : ""}
      ${ui.facts([
        [MAIN_LABEL, null, categoryHtml(r.dm_class)],
        ["Moderate drought or worse (D1 to D4)", ui.isMissing(r.d1_d4) ? ui.NA : `${ui.percent(r.d1_d4)} of the county's area`],
        [INDEX_NAME, ui.isMissing(r.dsci) ? ui.NA : `${ui.number(r.dsci, 0)} on a scale of 0 to 500 (higher is worse)`],
        [`Index change over 4 weeks${span4 ? `, ${span4}` : ""}`, ui.isMissing(r.dsci_change_4wk) ? ui.NA
          : `${indexChangeText(r)}${ui.isMissing(r.dsci_4wk_ago) ? "" : ` (from ${ui.number(r.dsci_4wk_ago, 0)} to ${ui.number(r.dsci, 0)})`}`],
        ["Change in D1 to D4 area over 12 weeks", ui.isMissing(r.change_12wk) ? ui.NA : `${pointsText(r.change_12wk)} percentage points`],
        ["Climate division", r.climate_division],
        ["Drought Monitor map date", ui.dateText(r.map_date)],
      ])}
      <h4 class="hub-minor-title">Share of the county's area in each category</h4>
      <ul class="hub-bars">${bars}</ul>
      <p class="hub-help">Each share is the category alone, so the shares add up to 100%.</p>`;
    return r.name;
  }

  /* The headline beside the map (the sentence and Missouri's share in
     drought now, 4 weeks and a year earlier), the full row under it (with
     the counties that got worse or better) and the notes. */
  function summaryParts(countyFile, stateFile) {
    const sum = ui.summaries.drought(countyFile, stateFile);
    return {
      headline: `<p class="hub-lead">${esc(sum.lead)}</p>
        ${ui.statRow(sum.items.slice(0, 3), { label: "Missouri's area in moderate drought or worse" })}`,
      summary: ui.statRow(sum.items, { label: "Drought in Missouri, latest back to a year ago" }),
      notes: `${ui.asOf(sum.counties.mapDate, { what: "Drought Monitor map", source: ui.fileSource(countyFile) })}
        <p class="hub-help">${esc(HELP)}</p>`,
    };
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

  /* Load the county outlines and the drought files, then fill the map, table and key (or say what
     is missing). */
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
    hasCity = Object.prototype.hasOwnProperty.call(countyFile.data, ST_LOUIS_CITY);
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
        dsci: d.dsci ?? null,
        dsci_4wk_ago: d.dsci_4wk_ago ?? null,
        dsci_change_4wk: d.dsci_change_4wk ?? null,
        change_12wk: rec ? rec.change_12wk : null,
        trend_4wk: rec ? rec.trend_4wk : null,
        map_date: rec ? rec.map_date : null,
        headline: rec ? rec.headline : null,
      };
    });
    countyTotal = records.length;
    mapDate = ui.droughtCounties(countyFile).mapDate;
    config.columns = columnsFor(mapDate);
    explorer.setData(records, summaryParts(countyFile, stateFile), { dataDate: mapDate });
    drawStateChart(stateFile);
  }

  const config = {
    id: "drought",
    title: "Drought",
    subtitle: "The main U.S. Drought Monitor category in each Missouri county, and how it changed; map of",
    noun: { one: "county", many: "counties" },
    totalText,
    loadingText: "Loading the Drought Monitor",
    headlineItems: ui.summaryItems.drought().slice(0, 3),
    summaryTitle: "Drought in Missouri, latest back to a year ago",
    summaryItems: ui.summaryItems.drought(),
    help: HELP,
    mapLabel: "Map of Missouri counties colored and hatched by their main U.S. Drought Monitor category. Every county is also in the table below.",
    // The hatching patterns the map, its key, the table and the details use.
    defsHtml: scale.patternDefs(),
    key: {
      title: "Map key: main drought category",
      caption: "Missouri's counties and the City of St. Louis by main drought category",
      classes: KEY_CLASSES,
      classOf: (r) => (scale.of(r.dm_class) ? String(r.dm_class) : "na"),
      split: false,
      countLabel: "Counties",
      // The total includes the City of St. Louis, so the row says so.
      totalLabel: (filtered) => (filtered ? "Shown" : totalText(countyTotal)),
      note: (date) => `Main category: ${MAIN_NOTE.charAt(0).toLowerCase()}${MAIN_NOTE.slice(1)} Drought Monitor map of ${ui.dateText(date)}; source: National Drought Mitigation Center, USDA and NOAA.`,
    },
    caption: "Counties, share of area in each drought category",
    tableTitle: "Counties: drought categories and change",
    emptyDetails: ui.emptyHtml("No county selected.", "Choose a county on the map or in the table to see how much of it is in each drought category and how that changed."),
    filters: [
      { key: "division", label: "Climate division", allLabel: "All of Missouri", value: (r) => r.climate_division, missingLabel: "Division not available", order: divisionNumber },
      {
        // The rule for the main category is in the map key's note, just below.
        key: "category", label: "Drought category", allLabel: "All categories",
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
          // County lines in Field Edge gray; the chosen county in navy, thicker.
          return {
            fillColor: scale.fill(c ? c.cls : null),
            fillOpacity: dimmed ? 0.15 : 0.85,
            color: selected ? ui.token("navy") : ui.token("field", "#6B7787"),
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
          return ui.popupHtml({
            name: r.name || f.properties.name,
            status: `${scale.swatch(r.dm_class)}<span>${esc(scale.label(r.dm_class))}</span>`,
            facts: [
              ["D1 to D4", ui.percent(r.d1_d4)],
              ["Drought index", ui.isMissing(r.dsci) ? ui.NA : `${ui.number(r.dsci, 0)} of 500`],
              ["4-week change", indexChangeText(r)],
            ],
          });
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
