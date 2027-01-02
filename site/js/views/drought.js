/*
  Drought (#/drought), in the State water atlas's form.

  Shows the U.S. Drought Monitor for each Missouri county this week, and
  Missouri's drought over the past two years. Missouri has 114 counties and
  one independent city, the City of St. Louis; the Drought Monitor lists
  the city with the counties, so counts read "114 counties and the City
  of St. Louis", never "115 counties".

  The plate is drawn by HubUI.explorer (js/components.js), which sets the
  atlas plate: the plate head, Figure 1 (the map in its frame), the rail,
  the counting map key, the table figure with its CSV download, and the
  notes. This file gives it the drought's parts:
    - Head: "Drought in Missouri's counties, <map date>". The
      sentence under it has two blanks (HubAtlas.blank), the climate
      division and the drought category; each is the same choice as the
      matching filter in the rail, and the two are kept in step both ways.
      On the right: the Drought Monitor map date and its source.
    - Rail: the answer (counties with any moderate drought or worse) and
      Missouri's share of area in drought now, 4 weeks and a year earlier;
      the filters; the key that counts the counties in each category; the
      chosen county's details; "Ask next".
    - Figure 1, the map: each county colored by its main drought
      category, in the official U.S. Drought Monitor colors, with a
      hatching per category that gets denser as drought gets worse, so the
      map also reads without color. Hovering a county shows its name and
      category; clicking chooses it and never moves or zooms the map.
    - Figure 2, under the map: Missouri's area in each category, week by
      week for the last two years (drought_state.json), with the numbers
      as a table.
    - Under the body: the full row of numbers (latest back to a year ago,
      with the counties that got worse or better over 4 weeks), Figure
      3, the table of counties, and the notes and sources.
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
  A link such as #/drought?id=29001 opens the plate with that county chosen.

  Every number comes from the data files; a missing value reads "not
  available", never zero.

  Data: missouri_counties.geojson, drought_by_county.json and
  drought_state.json (see docs/DATA_CONTRACT.md).
  Styles: css/plates/drought.css (this plate only) and the atlas's shared
  css/atlas/ and views.css.
*/
"use strict";

(function () {
  const ui = window.HubUI;
  const atlas = window.HubAtlas;
  const esc = (text) => escapeHtml(text);
  const scale = ui.droughtScale;
  let explorer = null;
  let mapDate = null; // the Drought Monitor map date: the change columns count back from it

  const PLATE_TITLE = "Drought in Missouri's counties";
  const PUBLISHER = "National Drought Mitigation Center, USDA and NOAA";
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

  /* A county's main facts, [label, text] each: for its map card and for the words spoken when it is chosen. */
  const mainFacts = (r) => [
    ["D1 to D4", ui.percent(r.d1_d4)],
    ["Drought index", ui.isMissing(r.dsci) ? ui.NA : `${ui.number(r.dsci, 0)} of 500`],
    ["4-week change", indexChangeText(r)],
  ];

  /* The dates a change runs between: "Nov 17 to Dec 15". */
  function changeSpan(weeks, date) {
    const from = ui.daysBefore(date, weeks * 7);
    return from ? `${ui.shortDate(from, date)} to ${ui.shortDate(date, date)}` : null;
  }

  // The order used by the climate division filter: by its number, "(4)".
  const divisionNumber = (value) => Number((String(value).match(/\((\d+)\)/) || [])[1]) || 99;

  // The map key's classes: None, D0 to D4, then "not available". The
  // hatching patterns they use are drawn once at the top of the plate.
  const KEY_CLASSES = [
    ...scale.categories.map((c) => ({ id: String(c.cls), symbol: scale.swatch(c.cls), name: scale.label(c.cls), range: null })),
    { id: "na", symbol: scale.swatch(null), name: "Not available", range: null },
  ];

  const shareColumns = scale.categories.map((c) => ({
    key: c.key, label: c.cls < 0 ? "None (%)" : `${c.code} (%)`, type: "number", text: (r) => ui.number(r[c.key], 1),
  }));

  /* The table columns. The change headers carry the dates they run
     between, so they are built once the map date is known. The index's
     header uses the short name the popup uses ("Drought index"); the
     table's caption and the CSV give its full name. */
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
      { key: "dsci", label: "Drought index (0 to 500)", csvLabel: `${INDEX_NAME} (0 to 500)`, type: "number", text: (r) => ui.number(r.dsci, 0) },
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

  /* The answer at the top of the rail (the count of counties with any
     moderate drought or worse, in bold, as the atlas's answers are set),
     Missouri's share in drought now, 4 weeks and a year earlier, the full
     row under the body (with the counties that got worse or better), and
     the notes. */
  function summaryParts(countyFile, stateFile) {
    const sum = ui.summaries.drought(countyFile, stateFile);
    const n = sum.counties.withDrought;
    const answer = `<b>${esc(n.toLocaleString("en-US"))}</b> of Missouri's ${esc(ui.countiesText(sum.counties.total, sum.counties.hasCity))} ` +
      `${n === 1 ? "has" : "have"} some area in moderate drought or worse (D1 to D4).`;
    return {
      headline: `<p class="hub-lead">${answer}</p>
        ${ui.statRow(sum.items.slice(0, 3), { label: "Missouri's area in moderate drought or worse" })}`,
      summary: ui.statRow(sum.items, { label: "Drought in Missouri, latest back to a year ago" }),
      notes: `${ui.asOf(sum.counties.mapDate, { what: "Drought Monitor map", source: ui.fileSource(countyFile) })}
        <p class="hub-help">${esc(HELP)}</p>`,
    };
  }

  // ---- The editable sentence ------------------------------------------------------------
  /*
    The sentence under the title: "Showing [every drought category] in
    [all of Missouri], county by county." Each blank is the same choice as
    one of the rail's filters (the explorer's drop-downs,
    #drought-filter-<key>). Choosing in either one sets the other, so the
    sentence always says what the map shows. The words are kept short so
    the sentence stays on one line at 1440 and 1280 pixels.
  */
  const BLANKS = [
    { key: "category", label: "Drought category shown", allLabel: "every drought category", words: categoryWords },
    { key: "division", label: "Climate division shown", allLabel: "all of Missouri", words: divisionWords },
  ];
  const blanks = new Map(); // filter key -> the blank's <select>
  let syncing = false; // true while a blank is set from its filter, so it does not set the filter back

  /* A category filter value as words in the sentence: "D2 Severe drought". */
  function categoryWords(value) {
    if (value === "__none__") return "no category";
    const cls = Number(value);
    return cls < 0 ? "no drought (None)" : scale.label(cls);
  }

  /* A climate division filter value as words: the division's own name, "West Ozarks (4)". */
  function divisionWords(value) {
    return value === "__none__" ? "no climate division" : String(value);
  }

  /* The sentence, with its two blanks (disabled until the data arrive). */
  function makeSentence() {
    const parts = {};
    for (const b of BLANKS) {
      const blank = atlas.blank({
        id: `drought-blank-${b.key}`, label: b.label, value: "",
        options: [{ value: "", label: b.allLabel }],
        onChange: (value) => setFilter(b.key, value),
      });
      blank.disabled = true;
      blanks.set(b.key, blank);
      parts[b.key] = blank;
    }
    return ["Showing ", parts.category, " in ", parts.division, ", county by county."];
  }

  /* A blank was changed: set the matching filter, which redraws the map,
     table and key (the explorer listens for its change). */
  function setFilter(key, value) {
    if (syncing) return;
    const filter = document.getElementById(`drought-filter-${key}`);
    if (!filter || filter.value === value) return;
    filter.value = value;
    filter.dispatchEvent(new Event("change", { bubbles: true }));
  }

  /* Set a blank to its filter's value (after the filter or "Clear
     filters" changed it). The change event lets the blank fit its width. */
  function syncBlank(key) {
    const blank = blanks.get(key);
    const filter = document.getElementById(`drought-filter-${key}`);
    if (!blank || !filter || blank.value === filter.value) return;
    syncing = true;
    blank.value = filter.value;
    blank.dispatchEvent(new Event("change"));
    syncing = false;
  }

  /* Once the filters have their choices, give each blank the same
     choices in words, and keep the two in step. */
  function fillBlanks(container) {
    for (const b of BLANKS) {
      const blank = blanks.get(b.key);
      const filter = document.getElementById(`drought-filter-${b.key}`);
      if (!blank || !filter) continue;
      blank.replaceChildren(...[...filter.options].map((o) => {
        const option = document.createElement("option");
        option.value = o.value;
        option.textContent = o.value === "" ? b.allLabel : b.words(o.value);
        return option;
      }));
      blank.disabled = filter.disabled;
      syncing = true;
      blank.value = filter.value;
      blank.dispatchEvent(new Event("change"));
      syncing = false;
    }
    if (container.dataset.droughtSync) return;
    container.dataset.droughtSync = "on";
    // A filter changed (by the visitor, or by a blank): the blank follows.
    container.addEventListener("change", (event) => {
      const m = event.target && event.target.id ? event.target.id.match(/^drought-filter-(\w+)$/) : null;
      if (m) syncBlank(m[1]);
    });
    // "Clear filters" resets the drop-downs without a change event, so the
    // blanks are set again after its own click handler has run.
    container.addEventListener("click", (event) => {
      if (event.target && event.target.closest && event.target.closest(".hub-clear")) for (const b of BLANKS) syncBlank(b.key);
    });
  }

  // ---- Captions and the foot ------------------------------------------------------------

  /* Figure 1's caption, with the map date once it is known. */
  function mapCaption(date) {
    const who = countyTotal ? `Each of Missouri's ${totalText(countyTotal)}` : "Each Missouri county";
    const when = ui.isMissing(date) ? "" : ` on the map of ${atlas.longDate(date)}`;
    return `${who}, shaded by its main U.S. Drought Monitor category${when}. The hatching gets denser as drought gets worse, ` +
      "so the map also reads without color. Hover a county for its name; clicking chooses it and never moves the map. " +
      `Drought: U.S. Drought Monitor (${PUBLISHER}). County lines: U.S. Census Bureau.`;
  }

  const TABLE_CAPTION = "The same counties as the map, one row each, worst first: most area in D1 to D4, then the worse main " +
    `category. The drought index is the ${INDEX_NAME} (0 to 500, higher is worse). Choose a row to mark it on the map and ` +
    "see its details; \"Download table (CSV)\" saves the rows shown.";

  /* The plate's foot: its sources and date at the left, when the map is made at the right. */
  function fillFoot(container, date) {
    const parts = container.querySelectorAll(".at-foot > p");
    if (parts.length < 2) return;
    const when = ui.isMissing(date) ? `Drought Monitor map date ${ui.NA}.` : `Drought Monitor map of ${ui.dateText(date)}.`;
    parts[0].textContent = `${when} Source: U.S. Drought Monitor; county lines, U.S. Census Bureau.`;
    parts[1].textContent = "Published each Thursday for conditions as of the Tuesday before.";
  }

  // ---- Figure 2: two years of statewide drought ---------------------------------------

  /* The statewide chart, under the map: Missouri's area in each
     category, week by week, for the last two years. Without its file it
     says why (loadOrWhy). */
  function drawStateChart({ file: stateFile, why }) {
    const state = ui.droughtStatewide(stateFile);
    const weeks = state.weeks;
    const section = document.createElement("section");
    section.className = "at-section drought-trend";
    section.setAttribute("aria-labelledby", "drought-trend-title");
    section.innerHTML = `<h3 class="at-section__title" id="drought-trend-title">Missouri's area in drought, week by week</h3>`;
    const bands = scale.categories.filter((c) => c.cls >= 0);
    const body = document.createElement("div");
    // The legend is drawn only with the chart it explains.
    const legend = weeks.length ? ui.legend("Chart legend: drought categories", bands.map((c) => ({ symbol: ui.swatch(c.color), text: scale.label(c.cls) }))) : "";
    body.innerHTML = `${legend}<div class="hub-chart-slot"></div>`;
    const first = weeks.length ? weeks[0].map_date : null;
    const last = weeks.length ? weeks[weeks.length - 1].map_date : null;
    const caption = weeks.length
      ? `Each week's U.S. Drought Monitor map from ${ui.dateText(first)} to ${ui.dateText(last)}, ${weeks.length.toLocaleString("en-US")} weeks. ` +
        "Each band is drawn on top of the worse ones, so the top edge of the yellow band is the share of Missouri in D0 or worse. " +
        `Source: U.S. Drought Monitor statewide statistics (${PUBLISHER}).`
      : `Weekly statewide shares: ${ui.NA}.`;
    const fig = atlas.figure({ plate: atlas.plateNo("drought") || 6, title: "Percent of Missouri's area in each drought category.", caption, body });
    section.appendChild(fig);
    explorer.belowMapEl.replaceChildren(section); // in place of the one from a load that failed
    const slot = body.querySelector(".hub-chart-slot");
    if (!weeks.length) {
      slot.classList.add("is-empty");
      slot.innerHTML = ui.emptyHtml("The statewide drought history is not available right now.",
        `${ui.whyWords(why, "the weekly statewide file")} The county map and table do not need it.`, { again: true });
      return;
    }
    ui.bandChart(slot, {
      title: "Percent of Missouri's area in each drought category, weekly",
      yLabel: "Percent of Missouri's area",
      rows: weeks.map((w) => ({ date: w.map_date, values: w })),
      bands: bands.map((c) => ({ key: c.key, label: c.code, color: c.color })),
      totalFrom: 1,
      totalLabel: "D1 to D4",
      step: "week",
    });
  }

  // ---- Hover names on the map -----------------------------------------------------------
  /*
    The county layer (HubUI.areaLayer) labels only the chosen county, so
    the plate adds its own hover name: one tooltip that follows the
    pointer over a county ("Taney County: D4 Exceptional drought") and
    closes when it leaves. It is separate from the chosen county's label,
    never takes a click, and never moves the map.
  */
  function addHoverNames(map, records) {
    const byId = new Map(records.map((r) => [String(r.id), r]));
    const tip = L.tooltip({ direction: "top", offset: [0, -12], className: "hub-map-label drought-hover", opacity: 1, interactive: false });
    map.eachLayer((shape) => {
      const f = shape.feature;
      if (!f || !f.properties || !f.properties.geoid || typeof shape.getLatLngs !== "function") return;
      const r = byId.get(String(f.properties.geoid)) || {};
      const text = `${r.name || f.properties.name || f.properties.geoid}: ${scale.label(r.dm_class)}`;
      shape.on("mouseover mousemove", (event) => {
        if (explorer.selected() === String(f.properties.geoid)) return; // its own label or card names it
        tip.setContent(esc(text));
        tip.setLatLng(event.latlng);
        if (!map.hasLayer(tip)) map.openTooltip(tip);
      });
      shape.on("mouseout click", () => map.closeTooltip(tip));
    });
  }

  // ---- Loading ------------------------------------------------------------------------------

  let countyFile = null;
  let statewide = null; // drought_state.json, as { file, why }

  /* The statewide file did not load with the counties: ask for it again, and draw the chart and the statewide numbers. */
  async function refill() {
    if (statewide.file) return;
    statewide = await ui.loadOrWhy("drought_state.json");
    drawStateChart(statewide);
    if (statewide.file) explorer.showParts(summaryParts(countyFile, statewide.file));
  }

  /* Load the county outlines and the drought files, then fill the map, table and key (or say what
     is missing). */
  async function loadData(container) {
    let shapes;
    [shapes, countyFile, statewide] = await Promise.all([
      ui.load("missouri_counties.geojson"), ui.load("drought_by_county.json"), ui.loadOrWhy("drought_state.json"),
    ]);
    if (!shapes || !Array.isArray(shapes.features) || !countyFile || !countyFile.data) {
      explorer.fail(ui.emptyHtml("County drought data are not available right now.",
        "The county outlines or the county drought file could not be loaded. Other tabs still work.", { again: true }));
      fillFoot(container, null);
      drawStateChart(statewide);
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
    // The chart goes under the map first, so it is Figure 2 and the
    // table (made by the explorer) Figure 3, in reading order.
    drawStateChart(statewide);
    explorer.setData(records, summaryParts(countyFile, statewide.file), { dataDate: mapDate });
    fillBlanks(container);
    fillFoot(container, mapDate);
  }

  const config = {
    id: "drought",
    refill,
    title: PLATE_TITLE,
    sentence: null, // made in mount(): the blanks are elements
    dateLabel: "Map of",
    meta: "Source: U.S. Drought Monitor.",
    noun: { one: "county", many: "counties" },
    totalText,
    loadingText: "Loading the Drought Monitor",
    headlineItems: ui.summaryItems.drought().slice(0, 3),
    summaryTitle: "Drought in Missouri, latest back to a year ago",
    summaryItems: ui.summaryItems.drought(),
    help: HELP,
    mapLabel: "Map of Missouri counties colored and hatched by their main U.S. Drought Monitor category. Every county is also in the table below.",
    mapCaption,
    tableCaption: TABLE_CAPTION,
    askNext: [
      { question: "Which rivers are lowest for the date?", plate: 1 }, // the heading under the Overview's map
      { question: "Are groundwater levels rising or falling?", plate: 5 },
      { question: "How full are the lakes?", plate: 2 },
      { question: "How dry is the county around one site?", plate: 7 },
    ],
    foot: ["", ""],
    // The hatching patterns the map, its key, the table and the details use.
    defsHtml: scale.patternDefs(),
    key: {
      title: "Key: main drought category",
      caption: "Missouri's counties and the City of St. Louis by main drought category",
      classes: KEY_CLASSES,
      classOf: (r) => (scale.of(r.dm_class) ? String(r.dm_class) : "na"),
      split: false,
      countLabel: "Counties",
      // The total includes the City of St. Louis, so the row says so.
      totalLabel: (filtered) => (filtered ? "Shown" : totalText(countyTotal)),
      note: (date) => `Main category: ${MAIN_NOTE.charAt(0).toLowerCase()}${MAIN_NOTE.slice(1)} Drought Monitor map of ${ui.dateText(date)}; source: ${PUBLISHER}.`,
    },
    caption: "Counties, share of area in each drought category",
    tableTitle: "Every county: drought categories and change",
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
    reading: (r) => `${[`${MAIN_LABEL}: ${scale.label(r.dm_class)}`, ...mainFacts(r).map(([label, text]) => `${label}: ${text}`)].join(". ")}.`,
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
            facts: mainFacts(r),
          });
        },
        onSelect,
      });
    },
    afterLayer: (map, layer, records) => addHoverNames(map, records),
  };

  window.Hub = window.Hub || {};
  window.Hub.views = window.Hub.views || {};
  window.Hub.views.drought = {
    id: "drought",
    label: "Drought",
    mount(container, params) {
      config.sentence = makeSentence();
      config.reload = () => loadData(container);
      explorer = ui.explorer(container, config);
      explorer.params(params);
      loadData(container);
    },
    update(params) {
      if (explorer) explorer.params(params);
    },
    shown() {
      if (explorer) explorer.shown();
    },
  };
})();
