/*
  Overview tab (#/overview, the first tab): Missouri's water today, as a map.

  What the visitor sees, from the top:
    - The title "Missouri water today", with a dated subtitle that names
      what the map shows, and the "Run a site survey" button.
    - A large map of Missouri (the "plate"): the state line, the major
      rivers (thicker for bigger rivers, the largest named along the line),
      and one of four layers of today's readings:
        Streamflow   each Missouri streamgage, by how today's flow compares
                     with normal for the date (the default layer);
        Drought      each county, by its main U.S. Drought Monitor category;
        Lakes        each Missouri lake, by how full its conservation pool is;
        Groundwater  each observation well, by its 30-day water level trend.
    - Beside the map (below it on a phone), the map key: four buttons that
      switch the layer, each with that topic's headline number and date and
      a link to its tab; then the key for the layer shown, with how many
      records fall in each class, the source and the date.
    - Under the map, a credit line (who publishes each map layer) and a
      short "What is this?".
    - Below the map's sheet, the same records as a sortable list. Choosing a record
      in the list (mouse or keyboard) finds it on the map and opens its
      details there, with a link to its tab (for example
      #/streamflow?id=USGS-06934500). Clicking it on the map does the same
      and marks its row in the list.

  Rules this tab follows (see PRODUCT.md):
    - Statewide counts use only records inside Missouri (in_missouri true
      in the data files). Until a file has that field, its records are all
      used and the words say "in and near Missouri" instead.
    - Every number shows the date it describes; a missing value reads
      "not available", never 0.
    - The map never takes over the page's scrolling: the mouse wheel zooms
      it only after a click on it (mapview.js).
    - Each layer loads on its own, so one missing file affects only its
      own layer, which then says "not available".
    - The address remembers the layer shown (#/overview?layer=drought), so
      it can be bookmarked; Back is not filled with layer changes.

  Data: streamgages.geojson, drought_by_county.json, missouri_counties.geojson,
  lakes.geojson, lake_groups.json, obs_wells.geojson, rivers.geojson and
  missouri_outline.geojson (docs/DATA_CONTRACT.md). The colors and shapes
  of each class come from components.js (HubUI), the same ones the other
  tabs use, so a symbol means the same thing everywhere.
*/
"use strict";

(function () {
  const ui = window.HubUI;
  const NA = ui.NA;
  const esc = (text) => escapeHtml(text);
  const DEFAULT_LAYER = "streamflow";
  // Missouri's box, [[south, west], [north, east]] (the same as HubUI.MISSOURI).
  const MISSOURI = ui.MISSOURI;
  const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  /*
    Map symbol size in pixels: 12 at the statewide view, so crowded places
    (Kansas City, St. Louis) stay readable; 15 once the visitor zooms in
    (zoom 7.75 or more); 11 on a phone's small map, where the whole state
    is about 330 pixels wide. The shapes stay distinct at every size.
  */
  function symbolSize() {
    if (!state.map) return 12;
    if (state.map.getContainer().clientWidth < 560) return 11;
    return state.map.getZoom() < 7.75 ? 12 : 15;
  }

  // ---- Small helpers ---------------------------------------------------------------

  /* "December 21, 2026" for subtitles; "Dec 21, 2026" elsewhere. */
  const longDate = (iso) => ui.dateText(iso, { month: "long", day: "numeric", year: "numeric" });
  const shortDate = (iso) => ui.dateText(iso);
  const dateHtml = (iso, text) => (ui.isMissing(iso) ? `<span class="na">date ${NA}</span>` : `<time datetime="${esc(String(iso).slice(0, 10))}">${esc(text || shortDate(iso))}</time>`);

  /*
    Keep only the records inside Missouri. The data files mark each record
    with in_missouri; a file published before that field existed has none,
    and then every record is kept and "flagged" is false, so the words can
    say "in and near Missouri" instead of claiming the state alone.
  */
  function inMissouri(features) {
    const flagged = features.some((f) => f && f.properties && Object.prototype.hasOwnProperty.call(f.properties, "in_missouri"));
    return { features: flagged ? features.filter((f) => f.properties.in_missouri === true) : features, flagged };
  }
  const where = (flagged) => (flagged ? "Missouri" : "in and near Missouri");

  /* A point feature as a plain record with lat and lon. */
  function pointRecord(f) {
    const [lon, lat] = (f.geometry && f.geometry.coordinates) || [];
    return { ...f.properties, lat, lon };
  }

  /* How many records fall in each class: Map of key -> count. */
  function countBy(records, keyOf) {
    const counts = new Map();
    for (const r of records) counts.set(keyOf(r), (counts.get(keyOf(r)) || 0) + 1);
    return counts;
  }

  // The drought hatching patterns. components.js draws them with ids
  // "hub-dm-0" to "hub-dm-4" for the Drought tab. This tab keeps its own
  // copy with its own ids ("ov-dm-..."): a pattern inside a hidden tab
  // cannot be drawn, so two tabs must not share one.
  const droughtPatterns = () => ui.droughtScale.patternDefs().replace(/hub-dm-/g, "ov-dm-");
  const droughtFill = (cls) => ui.droughtScale.fill(cls).replace("hub-dm-", "ov-dm-");
  const droughtSwatch = (cls) => ui.droughtScale.swatch(cls).replace("hub-dm-", "ov-dm-");

  /* A link to a record on its own tab: "Open in Streamflow". */
  function openLink(tab, tabName, id, name) {
    return `<a class="ov-open-link" href="#/${tab}?id=${encodeURIComponent(id)}">Open in ${esc(tabName)}<span class="visually-hidden">: ${esc(name)}</span></a>`;
  }

  // Small drawn icons for the four layer buttons (one stroke weight; they
  // are not data symbols, so they never use a shape the map uses).
  const ICONS = {
    streamflow: '<path d="M2 7.5c2.7-2.4 5.3-2.4 8 0s5.3 2.4 8 0M2 12.5c2.7-2.4 5.3-2.4 8 0s5.3 2.4 8 0"/>',
    drought: '<circle cx="10" cy="10" r="3.6"/><path d="M10 1.8v2.4M10 15.8v2.4M1.8 10h2.4M15.8 10h2.4M4.2 4.2l1.7 1.7M14.1 14.1l1.7 1.7M15.8 4.2l-1.7 1.7M5.9 14.1l-1.7 1.7"/>',
    lakes: '<path d="M2.5 8.5h15M4 8.5c.4 4.6 2.9 7.5 6 7.5s5.6-2.9 6-7.5M7 12h6"/><path d="M5 5.5l2-2 2 2 2-2 2 2 2-2"/>',
    groundwater: '<path d="M1.8 5h16.4M7.5 5v12M12.5 5v12M5 10.5h2.5M12.5 10.5H15M7.5 14c.8-.8 1.7-.8 2.5 0s1.7.8 2.5 0"/>',
  };
  const iconSvg = (id) => `<svg class="ov-icon" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICONS[id]}</svg>`;

  // ---- The four layers ---------------------------------------------------------------
  /*
    Each layer says how to load its data, the one-line headline on its
    button, its map key (classes with counts), how to draw it on the map,
    the details shown when a record is chosen, and the list's columns.
  */

  const FLOW_ORDER = ["Much below normal", "Below normal", "Normal", "Above normal", "Much above normal", "Not ranked"];
  const flowClass = (r) => ui.flowScale.of(r.percentile_class);

  const streamflow = {
    id: "streamflow", name: "Streamflow", tab: "streamflow", noun: { one: "streamgage", many: "streamgages" },
    title: "Streamflow compared with normal",
    subtitle: "Flow at each streamgage compared with the same day in past years,",
    async load() {
      const file = await ui.load("streamgages.geojson");
      if (!file || !Array.isArray(file.features)) return null;
      const { features, flagged } = inMissouri(file.features);
      // Only active gages, as on the Streamflow tab (flowCounts does the same).
      const active = features.filter((f) => f.properties && f.properties.active !== false);
      const counts = ui.flowCounts(active);
      return { flagged, date: ui.fileDate(file), source: ui.fileSource(file), counts, records: active.map(pointRecord) };
    },
    headline(s) {
      const c = s.counts;
      if (!c.ranked) return `No ${where(s.flagged)} gage has a ranked reading`;
      const below = c.counts.get("Much below normal") + c.counts.get("Below normal");
      return `${below.toLocaleString("en-US")} of ${ui.plural(c.ranked, "ranked gage", "ranked gages")} below normal`;
    },
    keyRows(s) {
      const by = countBy(s.records, (r) => flowClass(r).name);
      // "Not ranked" gets a short range line here, so every row of the key
      // stays one line of range text; the Streamflow tab gives the reasons.
      return [...ui.flowScale.classes, ui.flowScale.unranked].map((c) => ({
        symbol: ui.symbol(c.shape, c.color, { size: 18 }), name: c.name,
        range: c === ui.flowScale.unranked ? "no percentile for today's reading" : c.range, count: by.get(c.name) || 0,
      }));
    },
    keyNote: (s) => `Daily mean flow for ${shortDate(s.date)} compared with flows on the same day in past years. Active ${where(s.flagged)} gages only. Source: ${s.source || "U.S. Geological Survey"}.`,
    id_: (r) => r.id,
    nameOf: (r) => r.name || r.id,
    point: {
      icon: (r, on) => { const c = flowClass(r); return ui.symbol(c.shape, c.color, { size: symbolSize(), selected: on }); },
      // The rarer, more extreme readings sit on top where gages crowd together.
      zIndex: (r) => [300, 200, 0, 200, 300, -100][FLOW_ORDER.indexOf(flowClass(r).name)] || 0,
    },
    details(r) {
      const c = flowClass(r);
      return {
        status: `${ui.symbol(c.shape, c.color, { size: 16 })}<span>${esc(c.name)}${ui.isMissing(r.percentile) ? "" : ` (${esc(ui.ordinal(r.percentile))})`}</span>`,
        facts: [
          ["Flow", ui.isMissing(r.flow_cfs) ? NA : `${ui.withUnit(r.flow_cfs, "cfs")}${r.flow_kind ? `, ${r.flow_kind}` : ""}`, r.flow_date],
          ["County", r.county || NA],
        ],
      };
    },
    columns: () => [
      { key: "name", label: "Streamgage", type: "text", value: (r) => r.name || r.id },
      { key: "condition", label: "Compared with normal", type: "text", value: (r) => FLOW_ORDER.indexOf(flowClass(r).name), html: (r) => { const c = flowClass(r); return `<span class="hub-with-symbol">${ui.symbol(c.shape, c.color, { size: 16 })}${esc(c.name)}</span>`; } },
      { key: "flow_cfs", label: "Flow (cfs)", type: "number" },
      { key: "percentile", label: "Percentile", type: "number", text: (r) => (ui.isMissing(r.percentile) ? NA : String(Math.round(r.percentile))) },
      { key: "flow_date", label: "Flow date", type: "date" },
      { key: "county", label: "County", type: "text" },
      { key: "open", label: "On its tab", type: "text", value: (r) => r.name, html: (r) => openLink("streamflow", "Streamflow", r.id, r.name || r.id) },
    ],
    sort: { key: "condition", dir: "ascending" },
  };

  const drought = {
    id: "drought", name: "Drought", tab: "drought", noun: { one: "county", many: "counties" },
    title: "Main drought category by county",
    subtitle: "Main U.S. Drought Monitor category in each county, map of",
    async load() {
      const [countyFile, shapes] = await Promise.all([ui.load("drought_by_county.json"), shapeFile()]);
      if (!countyFile || !countyFile.data) return null;
      const counties = ui.droughtCounties(countyFile);
      const nameOf = new Map(((shapes && shapes.features) || []).map((f) => [String(f.properties.geoid), f.properties.name]));
      const records = Object.entries(countyFile.data).map(([geoid, rec]) => ({
        ...rec, ...ui.countyDrought(rec), id: geoid, name: rec.county_name || nameOf.get(geoid) || geoid,
      }));
      return { flagged: true, date: counties.mapDate, source: ui.fileSource(countyFile), counties, records, shapes };
    },
    headline: (s) => (s.counties.withDrought
      ? `${s.counties.withDrought} counties in moderate drought or worse`
      : "No county in moderate drought or worse"),
    keyRows(s) {
      const by = countBy(s.records, (r) => (ui.isMissing(r.dm_class) ? "na" : String(r.dm_class)));
      return [
        ...ui.droughtScale.categories.map((c) => ({ symbol: droughtSwatch(c.cls), name: ui.droughtScale.label(c.cls), range: null, count: by.get(String(c.cls)) || 0 })),
        { symbol: droughtSwatch(null), name: "Not available", range: null, count: by.get("na") || 0 },
      ];
    },
    keyNote: (s) => `Each county takes the category covering the most of its area (None when most of it has no drought). The hatching gets denser as drought gets worse. Source: ${s.source || "U.S. Drought Monitor"}, map of ${shortDate(s.date)}.`,
    id_: (r) => r.id,
    nameOf: (r) => r.name,
    details(r) {
      return {
        status: `${droughtSwatch(r.dm_class)}<span>${esc(ui.droughtScale.label(r.dm_class))}</span>`,
        facts: [
          ["Area in D1 to D4", ui.percent(r.d1_d4)],
          // The 4-week change uses the Drought Severity and Coverage Index
          // (0 to 500), so a county moving between drought levels shows up
          // even when its share of area in D1 to D4 stays the same.
          ["Drought Severity and Coverage Index", ui.isMissing(r.dsci) ? NA : ui.number(r.dsci, 0)],
          ["4-week change in the index", ui.isMissing(r.dsci_change_4wk) ? NA : `${ui.signed(r.dsci_change_4wk, 0)}${r.trend_4wk ? `, ${String(r.trend_4wk).toLowerCase()}` : ""}`],
        ],
        date: r.map_date,
      };
    },
    columns: () => [
      { key: "name", label: "County", type: "text" },
      { key: "dm_class", label: "Main drought category", type: "number", html: (r) => `<span class="hub-with-symbol">${droughtSwatch(r.dm_class)}${esc(ui.droughtScale.label(r.dm_class))}</span>`, text: (r) => ui.droughtScale.label(r.dm_class) },
      { key: "d1_d4", label: "Area in D1 to D4 (%)", type: "number", text: (r) => ui.number(r.d1_d4, 1) },
      { key: "dsci_change_4wk", label: "4-week change in the Drought Severity and Coverage Index", type: "number", text: (r) => (ui.isMissing(r.dsci_change_4wk) ? NA : ui.signed(r.dsci_change_4wk, 0)) },
      { key: "map_date", label: "Map date", type: "date" },
      { key: "open", label: "On its tab", type: "text", value: (r) => r.name, html: (r) => openLink("drought", "Drought", r.id, r.name) },
    ],
    sort: { key: "d1_d4", dir: "descending", then: [{ key: "dm_class", dir: "descending" }] },
  };

  const lakes = {
    id: "lakes", name: "Lakes", tab: "lakes", noun: { one: "lake", many: "lakes" },
    title: "How full the lakes are",
    subtitle: "Percent of each lake's conservation pool that is full,",
    async load() {
      const [file, groups] = await Promise.all([ui.load("lakes.geojson"), ui.load("lake_groups.json")]);
      if (!file || !Array.isArray(file.features)) return null;
      const { features, flagged } = inMissouri(file.features);
      const all = (groups && groups.data) || [];
      // "Lakes in Missouri" when the data have it; otherwise the statewide
      // group, under its own name (which says it includes nearby lakes).
      const group = all.find((g) => g && g.group_id === "missouri_only") || all.find((g) => g && g.group_type === "Statewide") || null;
      return {
        flagged, group, date: (group && group.as_of) || ui.fileDate(file), source: ui.fileSource(file),
        records: features.map(pointRecord).map((r) => ({ ...r, id: r.lake_id, name: r.lake_name })),
      };
    },
    headline(s) {
      if (!s.group || ui.isMissing(s.group.pct_full)) return `Percent full ${NA}`;
      return `${s.group.group_name || "Lakes"}: ${ui.percent(s.group.pct_full)} full`;
    },
    keyRows(s) {
      const by = countBy(s.records, (r) => ui.lakeScale.label(r.pct_full));
      return [...ui.lakeScale.bins.map((b) => ({ value: b.sample, label: b.label })), { value: null, label: ui.lakeScale.missing.label }].map((b) => ({
        symbol: ui.lakeGlyph(b.value, 16), name: b.label, range: null, count: by.get(b.label) || 0,
      }));
    },
    keyNote: (s) => `Each circle is filled to the lake's percent full. ${s.group && !ui.isMissing(s.group.lakes_counted) ? `The headline counts ${s.group.lakes_counted} of ${s.group.lakes_total} lakes, storage summed. ` : ""}Source: ${s.source || "U.S. Army Corps of Engineers"}, readings of ${shortDate(s.date)}.`,
    id_: (r) => r.id,
    nameOf: (r) => r.name || r.id,
    point: {
      icon: (r, on) => ui.lakeGlyph(r.pct_full, symbolSize() + 5, { selected: on }),
      zIndex: () => 400,
    },
    details(r) {
      const above = r.ft_above_cons_top;
      return {
        status: `${ui.lakeGlyph(r.pct_full, 16)}<span>${esc(ui.percent(r.pct_full))} full</span>`,
        facts: [
          ["Level", ui.isMissing(above) ? NA : `${ui.number(Math.abs(above), 2)} ft ${above < 0 ? "below" : "above"} the top of the conservation pool`],
          ["Operated by", r.owner || NA],
        ],
        date: r.pct_date || r.obs_date,
      };
    },
    columns: () => [
      { key: "name", label: "Lake", type: "text" },
      { key: "pct_full", label: "Percent full", type: "number", html: (r) => `<span class="hub-with-symbol">${ui.lakeGlyph(r.pct_full, 16)}${esc(ui.percent(r.pct_full))}</span>`, text: (r) => ui.percent(r.pct_full) },
      { key: "ft_above_cons_top", label: "Feet above conservation pool top", type: "number", text: (r) => (ui.isMissing(r.ft_above_cons_top) ? NA : ui.signed(r.ft_above_cons_top, 2)) },
      { key: "pct_date", label: "Reading date", type: "date", value: (r) => r.pct_date || r.obs_date },
      { key: "owner", label: "Operated by", type: "text" },
      { key: "open", label: "On its tab", type: "text", value: (r) => r.name, html: (r) => openLink("lakes", "Lakes", r.id, r.name || r.id) },
    ],
    sort: { key: "pct_full", dir: "ascending" },
  };

  const TREND_ORDER = ["Falling", "Steady", "Rising", "Not enough data"];
  const trendOf = (r) => ui.trendScale.of(r.trend);
  const groundwater = {
    id: "groundwater", name: "Groundwater", tab: "groundwater", noun: { one: "well", many: "wells" },
    title: "Groundwater level, 30-day trend",
    subtitle: "Water level in each observation well, change over the 30 days to",
    async load() {
      const file = await ui.load("obs_wells.geojson");
      if (!file || !Array.isArray(file.features)) return null;
      const { features, flagged } = inMissouri(file.features);
      const counts = ui.trendCounts(features);
      const withTrend = ["Rising", "Steady", "Falling"].reduce((sum, name) => sum + counts.counts.get(name), 0);
      return { flagged, date: ui.fileDate(file), source: ui.fileSource(file), counts, withTrend, records: features.map(pointRecord) };
    },
    headline(s) {
      if (!s.withTrend) return "No well has a 30-day trend yet";
      return `${s.counts.counts.get("Rising").toLocaleString("en-US")} of ${ui.plural(s.withTrend, "well", "wells")} rising (30-day trend)`;
    },
    keyRows(s) {
      return ui.trendScale.trends.map((t) => ({
        symbol: ui.symbol(t.shape, t.color, { size: 18 }), name: t.name === "Not enough data" ? ui.NO_TREND_LABEL : t.name,
        range: t.name === "Not enough data" ? null : t.meaning, count: s.counts.counts.get(t.name) || 0,
      }));
    },
    keyNote: (s) => `Observation wells ${where(s.flagged) === "Missouri" ? "in Missouri" : "in and near Missouri"}. Source: ${s.source || "U.S. Geological Survey"}, readings to ${shortDate(s.date)}.`,
    id_: (r) => r.id,
    nameOf: (r) => r.name || r.id,
    point: {
      icon: (r, on) => { const t = trendOf(r); return ui.symbol(t.shape, t.color, { size: symbolSize(), selected: on }); },
      zIndex: (r) => [200, 100, 200, 0][TREND_ORDER.indexOf(trendOf(r).name)] || 0,
    },
    details(r) {
      const t = trendOf(r);
      return {
        status: `${ui.symbol(t.shape, t.color, { size: 16 })}<span>${esc(t.name === "Not enough data" ? ui.NO_TREND_LABEL : t.name)}</span>`,
        facts: [
          ["30-day change", ui.isMissing(r.change_30d_ft) ? NA : `${ui.signed(r.change_30d_ft, 2, "ft")} (up is higher water)`],
          ["Depth to water", ui.withUnit(r.level_ft, "ft", 2)],
          ["County", r.county || NA],
        ],
        date: r.level_date,
      };
    },
    columns: () => [
      { key: "name", label: "Observation well", type: "text", value: (r) => r.name || r.id },
      { key: "trend", label: "30-day trend", type: "text", value: (r) => TREND_ORDER.indexOf(trendOf(r).name), html: (r) => { const t = trendOf(r); return `<span class="hub-with-symbol">${ui.symbol(t.shape, t.color, { size: 16 })}${esc(t.name)}</span>`; } },
      { key: "change_30d_ft", label: "30-day change (ft)", type: "number", text: (r) => (ui.isMissing(r.change_30d_ft) ? NA : ui.signed(r.change_30d_ft, 2)) },
      { key: "level_ft", label: "Depth to water (ft)", type: "number", text: (r) => ui.number(r.level_ft, 2) },
      { key: "level_date", label: "Reading date", type: "date" },
      { key: "county", label: "County", type: "text" },
      { key: "open", label: "On its tab", type: "text", value: (r) => r.name, html: (r) => openLink("groundwater", "Groundwater", r.id, r.name || r.id) },
    ],
    sort: { key: "trend", dir: "ascending" },
  };

  const LAYERS = [streamflow, drought, lakes, groundwater];
  const layerById = new Map(LAYERS.map((l) => [l.id, l]));

  // County shapes are used twice (faint county lines on every layer, and
  // the drought fill), so they are asked for once.
  let countyShapes = null;
  /* The county outlines, loaded once and shared by the layers that use them. */
  function shapeFile() {
    if (!countyShapes) countyShapes = ui.load("missouri_counties.geojson");
    return countyShapes;
  }

  // ---- What is on the page -----------------------------------------------------------
  const state = {
    container: null,
    map: null,
    shown: null,            // id of the layer on the map
    data: new Map(),        // layer id -> loaded data (or null when not available)
    loading: new Map(),     // layer id -> promise
    drawn: new Map(),       // layer id -> { group, select(id), open(id), has(id) }
    tables: new Map(),      // layer id -> HubUI table
    selected: null,         // { layer, id }
    countyLines: null,
    outlineRings: [],       // Missouri's outline, [[lat, lon], ...] rings (for river names)
    outlineReady: null,     // promise: the state line is drawn (or not available)
  };
  const $ = (id) => document.getElementById(id);

  // ---- The page's frame ----------------------------------------------------------------

  /* Write the Overview's frame: the layer buttons, the map plate and its key, waiting for their
     data. */
  function frame(container, first) {
    const toggles = LAYERS.map((l) => `
      <li class="ov-layer">
        <button type="button" class="ov-layer__toggle" id="ov-toggle-${l.id}" data-layer="${l.id}" aria-pressed="false">
          <span class="ov-layer__icon">${iconSvg(l.id)}</span>
          <span class="ov-layer__name">${esc(l.name)}</span>
          <span class="ov-layer__date" id="ov-date-${l.id}"><span class="hub-skeleton hub-skeleton--inline" style="width:5.5rem"></span></span>
          <span class="ov-layer__line" id="ov-line-${l.id}"><span class="hub-skeleton hub-skeleton--inline" style="width:14rem"></span></span>
        </button>
        <a class="ov-layer__open" href="#/${l.tab}">Open<span class="visually-hidden"> the ${esc(l.name)} tab</span>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></a>
      </li>`).join("");

    container.innerHTML = `
      ${droughtPatterns()}
      <div class="ov">
        <div class="ov-cloth">
          <div class="ov-plate">
            <div class="ov-plate__head">
              <div class="ov-titles">
                <h2 id="overview-title" tabindex="-1">Missouri water today</h2>
                <p class="ov-subtitle" id="ov-subtitle">${esc(first.subtitle)} <span class="hub-skeleton hub-skeleton--inline" style="width:9rem"></span></p>
              </div>
              <div class="ov-cta">
                <p>Get a report on the water near any point in Missouri: streamflow, wells, lakes, drought and existing uses.</p>
                <a class="button button--action" href="#/survey">Run a site survey
                  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="M3 8h9M8.5 4 12.5 8 8.5 12" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg></a>
              </div>
            </div>
            <div class="ov-plate__body">
              <div class="ov-mapside">
                <div class="ov-mapframe">
                  <div class="ov-map" id="ov-map"></div>
                  <div class="ov-ticks" id="ov-ticks" aria-hidden="true"></div>
                </div>
                <p class="ov-credit" id="ov-credit">Background map © OpenStreetMap contributors.</p>
              </div>
              <div class="ov-key">
                <div class="ov-layers" role="group" aria-labelledby="ov-layers-title">
                  <h3 class="ov-key__heading" id="ov-layers-title">Show on the map</h3>
                  <ul class="ov-layer-list">${toggles}</ul>
                </div>
                <section class="ov-legend" id="ov-legend" aria-labelledby="ov-legend-title">
                  <h3 class="ov-key__heading" id="ov-legend-title">Map key</h3>
                  <div id="ov-legend-body">${ui.loadingHtml("Loading the map key", 5)}</div>
                </section>
              </div>
              <section class="ov-about" aria-labelledby="ov-about-title">
                <h3 class="ov-key__heading" id="ov-about-title">What is this?</h3>
                <p>The Missouri Water Data Hub puts public data on lakes, rivers, groundwater and drought in one place, refreshed each night. It is a pilot of the Missouri Department of Natural Resources Water Resources Center.</p>
                <p>It describes conditions; it does not rate or approve any water use. Missing values read "not available", never zero. <a href="#/about">About this site, its sources and methods</a>.</p>
              </section>
            </div>
          </div>
        </div>

        <section class="ov-records" id="ov-list" aria-labelledby="ov-list-title" tabindex="-1">
          <div class="ov-records__head">
            <h3 id="ov-list-title">The map's records, as a list</h3>
            <p class="ov-records__intro">Every record on the map, with its numbers, its date and a link to its own tab.</p>
          </div>
          ${LAYERS.map((l) => `<div class="ov-records__table" id="ov-table-${l.id}" data-layer="${l.id}" hidden>${ui.loadingHtml(`Loading the ${l.noun.many}`, 4, "hub-loading--table")}</div>`).join("")}
        </section>

      </div>`;

    for (const button of container.querySelectorAll(".ov-layer__toggle")) {
      button.addEventListener("click", () => showLayer(button.dataset.layer, { fromVisitor: true }));
    }
  }

  // ---- The map ---------------------------------------------------------------------------

  // Map "panes" decide what is drawn over what, from the bottom: county
  // fills, rivers, the pale veil over the neighboring states, Missouri's
  // line, the readings' symbols (Leaflet's own marker pane, 600), the town
  // names (basemap.js, 620, so symbols never hide a city's name), and the
  // river names on top, as on a printed map. Popups (700) stay above all.
  // The town names sit above the veil on purpose: St. Louis and Kansas City
  // are written partly over the neighboring states.
  const PANES = { "ov-areas": 380, "ov-rivers": 390, "ov-mask": 395, "ov-outline": 398, "ov-river-names": 640 };

  /* Make the Overview map: its panes, its view of the whole state and its controls. */
  function buildMap() {
    const el = $("ov-map");
    // Quarter zoom steps, so the state can fill the frame at any screen size.
    // Town names are drawn above the symbols (basemap.js), so a crowd of
    // gages never hides "Kansas City" or "St. Louis".
    const map = Hub.makeMap(el, { zoomSnap: 0.25, zoomDelta: 0.5, minZoom: 5.5, maxZoom: 14, basemapLabelsAbove: true });
    state.map = map;
    for (const [name, z] of Object.entries(PANES)) {
      const pane = map.createPane(name);
      pane.style.zIndex = String(z);
      if (name !== "ov-areas") pane.style.pointerEvents = "none";
    }
    el.setAttribute("role", "region");
    el.setAttribute("aria-roledescription", "map");
    fitMissouri();

    // Keep the map the size of its frame when the page layout changes.
    if (typeof ResizeObserver === "function") {
      let last = "";
      new ResizeObserver(() => {
        const size = `${el.clientWidth}x${el.clientHeight}`;
        if (size === last) return;
        const first = last === "";
        last = size;
        map.invalidateSize({ animate: false });
        if (!first && !state.selected) fitMissouri();
      }).observe(el);
    }
    map.on("move zoom resize", drawTicks);
    map.on("zoomend", restyleRivers);
    // Symbols change size with the zoom and are spread apart where they crowd.
    map.on("zoomend", () => { const d = state.drawn.get(state.shown); if (d && d.arrange) d.arrange(); });
    // River names are measured after the map has redrawn their paths for
    // the new zoom (on the next frame), not before.
    map.on("zoomend moveend resize", () => window.requestAnimationFrame(placeRiverNames));
    map.whenReady(drawTicks);

    drawStateLine();
    drawRivers();
    fillCredit();
  }

  /* Fit the whole state in the frame. */
  function fitMissouri() {
    if (!state.map) return;
    state.map.fitBounds(MISSOURI, { padding: [12, 12], animate: false });
  }

  /*
    The state line, and the fade over the neighboring states, from
    missouri_outline.geojson. Until that file is published, the county
    lines (drawn on every layer) show the state's shape instead.
  */
  function drawStateLine() {
    state.outlineReady = drawStateLineNow();
    return state.outlineReady;
  }

  /* The credit line under the map: who publishes the rivers and the state
     and county lines (from each file's metadata), and the background map. */
  async function fillCredit() {
    const [rivers, outline, counties] = await Promise.all([ui.load("rivers.geojson"), ui.load("missouri_outline.geojson"), shapeFile()]);
    const parts = [];
    if (rivers) parts.push(`Rivers: ${ui.fileSource(rivers) || NA}`);
    const lines = ui.fileSource(outline) || ui.fileSource(counties);
    if (lines) parts.push(`${outline ? "State and county" : "County"} lines: ${lines}`);
    parts.push("Background map: © OpenStreetMap contributors");
    $("ov-credit").textContent = `${parts.join(". ")}.`;
  }
  /* Draw the county lines and Missouri's outline on the map. */
  async function drawStateLineNow() {
    const [outline, shapes] = await Promise.all([ui.load("missouri_outline.geojson"), shapeFile()]);
    const map = state.map;
    if (shapes && Array.isArray(shapes.features)) {
      state.countyLines = L.geoJSON(shapes, {
        pane: "ov-areas", interactive: false,
        style: { color: "#AEB6AE", weight: 0.6, opacity: 0.9, fill: false },
      }).addTo(map);
    }
    if (!outline || !Array.isArray(outline.features) || !outline.features.length) return;
    // The fade: one shape covering the world, with Missouri cut out of it.
    const rings = [];
    for (const f of outline.features) {
      const g = f.geometry || {};
      const polys = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
      for (const p of polys) if (p[0]) rings.push(p[0].map(([lon, lat]) => [lat, lon]));
    }
    if (!rings.length) return;
    state.outlineRings = rings;
    const world = [[-85, -180], [85, -180], [85, 180], [-85, 180]];
    L.polygon([world, ...rings], { pane: "ov-mask", stroke: false, fillColor: "#E1E6EB", fillOpacity: 0.66, interactive: false }).addTo(map);
    // The line itself: navy, on a white edge so it reads over any color.
    L.geoJSON(outline, { pane: "ov-outline", interactive: false, style: { color: "#FFFFFF", weight: 5, opacity: 0.9, fill: false } }).addTo(map);
    L.geoJSON(outline, { pane: "ov-outline", interactive: false, style: { color: "#1E3A62", weight: 1.75, opacity: 1, fill: false } }).addTo(map);
  }

  // ---- Rivers ----------------------------------------------------------------------------
  /*
    Rivers from rivers.geojson, drawn thicker for bigger rivers. "order" is
    the stream order: where two streams of the same order meet, the river
    below is one order bigger. The file starts at order 5 (rivers, not
    brooks); the Missouri and Mississippi are 9 and 10. The largest named
    rivers get their names set along the line.
  */
  const riverLayers = [];      // { layer, order }
  const riverNames = [];       // { path, text, rank }
  // Pieces of water that share a river's name but are not the river itself.
  const NOT_A_RIVER_NAME = /chute|canal|slough|ditch|diversion|old channel|bay\b|number \d/i;

  /* Line width in pixels for a stream order, growing as the map zooms in. */
  function riverWeight(order, zoom) {
    const base = { 5: 0.8, 6: 1.15, 7: 1.6, 8: 2.2, 9: 3 }[order] || (order > 9 ? 3.6 : 0.6);
    const scale = Math.max(0.8, 1 + 0.4 * (zoom - 7.25));
    return Math.min(base * scale, 8);
  }

  /* Draw the rivers, one layer per stream size, so bigger rivers draw wider. */
  async function drawRivers() {
    const file = await ui.load("rivers.geojson");
    if (!file || !Array.isArray(file.features)) return;
    const map = state.map;
    const zoom = map.getZoom();
    // One layer per stream order, so a zoom change restyles a few layers,
    // not hundreds of lines.
    const byOrder = new Map();
    for (const f of file.features) {
      const order = Number(f.properties && f.properties.order) || 0;
      if (!order || !f.geometry) continue;
      if (!byOrder.has(order)) byOrder.set(order, []);
      byOrder.get(order).push(f);
    }
    for (const order of [...byOrder.keys()].sort((a, b) => a - b)) {
      const layer = L.geoJSON({ type: "FeatureCollection", features: byOrder.get(order) }, {
        pane: "ov-rivers", interactive: false, smoothFactor: 1.2,
        style: { color: "#2F7FC1", weight: riverWeight(order, zoom), opacity: order >= 7 ? 1 : 0.9, lineCap: "round", lineJoin: "round" },
      }).addTo(map);
      riverLayers.push({ layer, order });
    }
    drawRiversIn();
    await state.outlineReady;
    addRiverNames(file.features);
  }

  /* Set each river layer's width for the map's zoom. */
  function restyleRivers() {
    const zoom = state.map.getZoom();
    for (const { layer, order } of riverLayers) layer.setStyle({ weight: riverWeight(order, zoom) });
  }

  /*
    The page's one moving moment: the first time the map is drawn, the
    rivers draw themselves in, from their sources downstream, over about
    1.4 seconds, and then hold still. Skipped for visitors who ask their
    device for reduced motion.
  */
  function drawRiversIn() {
    if (reduceMotion()) return;
    const pane = state.map.getPane("ov-rivers");
    const paths = [...pane.querySelectorAll("path")];
    if (!paths.length || paths.length > 6000) return;
    for (const p of paths) p.setAttribute("pathLength", "1");
    pane.classList.add("is-drawing");
    window.setTimeout(() => {
      pane.classList.remove("is-drawing");
      for (const p of paths) p.removeAttribute("pathLength");
    }, 1800);
  }

  /*
    River names along the line, like a printed map. The file splits each
    river into pieces between the places where other rivers join it, so
    the pieces with the same name are first joined end to end into one
    line. Rivers of order 7 and up are named, and the longest order-6
    rivers; a name is placed only if the middle of its river is inside
    Missouri. The name sits on an invisible, smoothed copy of the line
    (SVG textPath), running west to east (or north to south) so it never
    reads upside down. Names are hidden when their river is too short on
    screen to hold them, or when they would overlap a bigger river's name.
  */
  function addRiverNames(features) {
    const byName = new Map();
    for (const f of features) {
      const p = f.properties || {};
      const order = Number(p.order) || 0;
      if (!p.name || order < 6 || NOT_A_RIVER_NAME.test(p.name) || !f.geometry) continue;
      const lines = f.geometry.type === "LineString" ? [f.geometry.coordinates] : f.geometry.type === "MultiLineString" ? f.geometry.coordinates : [];
      if (!byName.has(p.name)) byName.set(p.name, { order: 0, pieces: [] });
      const entry = byName.get(p.name);
      entry.order = Math.max(entry.order, order);
      for (const line of lines) if (line.length > 1) entry.pieces.push(line);
    }
    const candidates = [];
    for (const [name, { order, pieces }] of byName) {
      const chain = longestChain(pieces);
      const length = lineLength(chain);
      const middle = chain[Math.floor(chain.length / 2)];
      if (!insideMissouri(middle)) continue;
      // Order-6 rivers are named only when long (about 60 miles or more).
      if (order < 7 && length < 0.9) continue;
      candidates.push({ name, order, length, chain });
    }
    // Bigger rivers first: they win when two names would overlap.
    candidates.sort((a, b) => b.order - a.order || b.length - a.length);
    const svgNS = "http://www.w3.org/2000/svg";
    // About how long a name is, in the same units as lineLength, at the
    // zoom the map opens at (about 7.5 pixels per letter, plus room).
    const pxPerUnit = (256 * 2 ** state.map.getZoom()) / 360 / 0.79;
    candidates.forEach((c, rank) => {
      const want = (c.name.length * 7.5 * 1.35) / pxPerUnit;
      // The name follows the river's general course on that stretch (its
      // two ends and its middle, rounded into a gentle curve), not every
      // bend, so the letters stay evenly spaced.
      const stretch = calmestStretch(c.chain, want).map(([lon, lat]) => [lat, lon]);
      let pts = smooth([stretch[0], stretch[Math.floor(stretch.length / 2)], stretch[stretch.length - 1]], 3);
      if (pts.length < 2) return;
      const [first, last] = [pts[0], pts[pts.length - 1]];
      const dx = (last[1] - first[1]) * 0.79;
      const dy = first[0] - last[0];
      // Read west to east; a mostly north-south river reads top to bottom.
      if ((Math.abs(dx) >= Math.abs(dy) && dx < 0) || (Math.abs(dx) < Math.abs(dy) && dy < 0)) pts = pts.reverse();
      const guide = L.polyline(pts, { pane: "ov-river-names", interactive: false, opacity: 0, weight: 1, smoothFactor: 2 }).addTo(state.map);
      const path = guide.getElement();
      if (!path) return;
      path.id = `ov-river-path-${rank}`;
      const text = document.createElementNS(svgNS, "text");
      text.setAttribute("class", "ov-river-name");
      text.setAttribute("dy", "-4");
      const onPath = document.createElementNS(svgNS, "textPath");
      onPath.setAttribute("href", `#${path.id}`);
      onPath.setAttribute("startOffset", "50%");
      onPath.setAttribute("text-anchor", "middle");
      onPath.textContent = c.name;
      text.appendChild(onPath);
      path.parentNode.appendChild(text);
      riverNames.push({ path, text, rank });
    });
    placeRiverNames();
    // Measure again once the serif font has arrived (it changes the names' length).
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(placeRiverNames);
  }

  /* Show each name that fits its river and does not overlap a bigger river's name. */
  function placeRiverNames() {
    const placed = [];
    const overlaps = (a, b) => a.x < b.x + b.width + 6 && b.x < a.x + a.width + 6 && a.y < b.y + b.height + 2 && b.y < a.y + a.height + 2;
    for (const item of riverNames) {
      item.text.style.display = "";
      const room = item.path.getTotalLength ? item.path.getTotalLength() : 0;
      const need = item.text.getComputedTextLength ? item.text.getComputedTextLength() : Infinity;
      // Below zoom 6.5 (a phone's statewide map) the names would crowd the symbols.
      let show = state.map.getZoom() >= 6.5 && room > need * 1.15;
      if (show) {
        const box = item.text.getBBox();
        show = !placed.some((other) => overlaps(box, other));
        if (show) placed.push(box);
      }
      item.text.style.display = show ? "" : "none";
    }
  }

  /* Length of a line in degrees (east-west shortened for Missouri's latitude). */
  function lineLength(line) {
    let sum = 0;
    for (let i = 1; i < line.length; i++) sum += Math.hypot((line[i][0] - line[i - 1][0]) * 0.79, line[i][1] - line[i - 1][1]);
    return sum;
  }

  /* Join pieces of one river that meet end to end; return the longest joined line. */
  function longestChain(pieces) {
    const key = (p) => `${p[0].toFixed(4)},${p[1].toFixed(4)}`;
    const left = pieces.map((line) => line.slice());
    let best = [];
    while (left.length) {
      let chain = left.pop();
      let grew = true;
      while (grew) {
        grew = false;
        for (let i = 0; i < left.length; i++) {
          const line = left[i];
          const [cs, ce, ls, le] = [key(chain[0]), key(chain[chain.length - 1]), key(line[0]), key(line[line.length - 1])];
          if (ce === ls) chain = chain.concat(line.slice(1));
          else if (ce === le) chain = chain.concat(line.slice(0, -1).reverse());
          else if (cs === le) chain = line.concat(chain.slice(1));
          else if (cs === ls) chain = line.slice().reverse().concat(chain.slice(1));
          else continue;
          left.splice(i, 1);
          grew = true;
          break;
        }
      }
      if (lineLength(chain) > lineLength(best)) best = chain;
    }
    return best;
  }

  /* Is a [lon, lat] point inside Missouri? (The state line when it is
     published; until then, Missouri's box.) */
  function insideMissouri([lon, lat]) {
    if (!state.outlineRings.length) {
      return lat >= MISSOURI[0][0] && lat <= MISSOURI[1][0] && lon >= MISSOURI[0][1] && lon <= MISSOURI[1][1];
    }
    // Ray casting: count how many edges a line due east from the point crosses.
    let inside = false;
    for (const ring of state.outlineRings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [yi, xi] = ring[i];
        const [yj, xj] = ring[j];
        if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
      }
    }
    return inside;
  }

  /* Keep about one point per "step" degrees, so the name's path is calm. */
  function thin(line, step) {
    const out = [line[0]];
    for (const p of line) {
      const q = out[out.length - 1];
      if (Math.hypot(p[0] - q[0], (p[1] - q[1]) * 0.79) >= step) out.push(p);
    }
    if (out[out.length - 1] !== line[line.length - 1]) out.push(line[line.length - 1]);
    return out;
  }
  /*
    The stretch of a river where its name reads best: of all the stretches
    whose ends are "want" apart, the straightest one (its ends far apart
    for its length), preferring stretches near the middle of its course
    through Missouri.
  */
  function calmestStretch(chain, want) {
    const cum = [0];
    const gap = (a, b) => Math.hypot((b[0] - a[0]) * 0.79, b[1] - a[1]);
    for (let i = 1; i < chain.length; i++) cum.push(cum[i - 1] + gap(chain[i - 1], chain[i]));
    // "Middle" means the middle of the part inside Missouri (a river such
    // as the Missouri flows a long way before it reaches the state).
    let first = chain.findIndex((p) => insideMissouri(p));
    let last = chain.length - 1 - [...chain].reverse().findIndex((p) => insideMissouri(p));
    if (first < 0) { first = 0; last = chain.length - 1; }
    const middle = (cum[first] + cum[last]) / 2;
    const total = Math.max(cum[last] - cum[first], 1e-9);
    let best = null;
    let bestScore = -Infinity;
    for (let i = 0; i < chain.length - 1; i++) {
      // The shortest stretch from point i whose ends are "want" apart
      // (the name runs on the straight-ish line between them).
      let j = i + 1;
      while (j < chain.length - 1 && gap(chain[i], chain[j]) < want) j++;
      const chord = gap(chain[i], chain[j]);
      if (chord < want) break;
      const offCenter = Math.abs((cum[i] + cum[j]) / 2 - middle) / total;
      const score = chord / (cum[j] - cum[i]) - 3 * offCenter;
      if (score > bestScore) { bestScore = score; best = [i, j]; }
    }
    return best ? chain.slice(best[0], best[1] + 1) : chain;
  }

  /* Round off corners (Chaikin's corner cutting, "passes" times). */
  function smooth(points, passes = 2) {
    let pts = points;
    for (let pass = 0; pass < passes && pts.length > 2; pass++) {
      const next = [pts[0]];
      for (let i = 0; i < pts.length - 1; i++) {
        const [a, b] = [pts[i], pts[i + 1]];
        next.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
      }
      next.push(pts[pts.length - 1]);
      pts = next;
    }
    return pts;
  }

  // ---- Latitude and longitude ticks on the frame ------------------------------------------
  /*
    Like a printed map's frame: a short tick and the degree at each whole
    degree of latitude (left and right edges) and longitude (top and
    bottom). They follow the map when it moves. Decoration only (hidden
    from screen readers).
  */
  function drawTicks() {
    const map = state.map;
    const box = $("ov-ticks");
    if (!map || !box) return;
    const el = map.getContainer();
    const w = el.clientWidth;
    const h = el.clientHeight;
    const left = el.offsetLeft;
    const top = el.offsetTop;
    const b = map.getBounds();
    const parts = [];
    for (let lat = Math.ceil(b.getSouth()); lat <= Math.floor(b.getNorth()); lat++) {
      const y = map.latLngToContainerPoint([lat, b.getWest()]).y;
      if (y < 8 || y > h - 8) continue;
      parts.push(`<span class="ov-tick ov-tick--lat" style="top:${(top + y).toFixed(1)}px;left:${left}px">${lat}°</span>`);
      parts.push(`<span class="ov-tick ov-tick--lat ov-tick--end" style="top:${(top + y).toFixed(1)}px;left:${left + w}px">${lat}°</span>`);
    }
    for (let lon = Math.ceil(b.getWest()); lon <= Math.floor(b.getEast()); lon++) {
      const x = map.latLngToContainerPoint([b.getNorth(), lon]).x;
      if (x < 16 || x > w - 16) continue;
      parts.push(`<span class="ov-tick ov-tick--lon" style="left:${(left + x).toFixed(1)}px;top:${top}px">${Math.abs(lon)}°</span>`);
      parts.push(`<span class="ov-tick ov-tick--lon ov-tick--end" style="left:${(left + x).toFixed(1)}px;top:${top + h}px">${Math.abs(lon)}°</span>`);
    }
    box.innerHTML = parts.join("");
  }

  // ---- Drawing one layer's records ---------------------------------------------------------

  /* The details card for a record, shown in the map's popup. */
  function popupHtml(layer, r) {
    const d = layer.details(r);
    const facts = d.facts.map(([label, text, date]) => `<div><dt>${esc(label)}</dt><dd>${text === NA ? `<span class="na">${NA}</span>` : esc(text)}${date ? `, ${dateHtml(date)}` : ""}</dd></div>`).join("");
    return `<div class="ov-pop">
      <p class="ov-pop__name">${esc(layer.nameOf(r))}</p>
      <p class="ov-pop__status hub-with-symbol">${d.status}</p>
      <dl class="ov-pop__facts">${facts}${d.date ? `<div><dt>Date</dt><dd>${dateHtml(d.date)}</dd></div>` : ""}</dl>
      <p class="ov-pop__link">${openLink(layer.tab, layer.name, layer.id_(r), layer.nameOf(r))}</p>
    </div>`;
  }

  /*
    Points (gages, lakes, wells): one marker each, in the layer's shape.

    Where symbols crowd (St. Louis, Kansas City) they would pile into one
    blob, so each zoom level they are spread apart a little, the way
    printed maps nudge crowded symbols: the rarer, more extreme readings
    keep their exact place first, and each other symbol moves at most about
    three symbol widths, to the nearest free spot. Zoomed in far enough, no
    symbol needs to move. Every record is also in the list under the map.
  */
  function drawPoints(layer, data) {
    const group = L.layerGroup();
    const markers = new Map();   // id -> { marker, record, offset: [dx, dy], size }
    let current = null;
    const icon = (entry, on) => {
      const svg = layer.point.icon(entry.record, on);
      const px = Number((svg.match(/width="(\d+)"/) || [0, 20])[1]);
      const [dx, dy] = entry.offset;
      return L.divIcon({
        html: svg, className: `map-symbol hub-symbol ov-symbol${on ? " is-selected" : ""}`,
        iconSize: [px, px], iconAnchor: [px / 2 - dx, px / 2 - dy], popupAnchor: [dx, dy - px / 2],
      });
    };
    for (const r of data.records) {
      if (!Number.isFinite(r.lat) || !Number.isFinite(r.lon)) continue;
      const id = String(layer.id_(r));
      const entry = { record: r, offset: [0, 0], size: symbolSize() };
      entry.marker = L.marker([r.lat, r.lon], { icon: icon(entry, false), keyboard: false, title: layer.nameOf(r), riseOnHover: true });
      entry.marker.setZIndexOffset(layer.point.zIndex(r));
      entry.marker.bindPopup(() => popupHtml(layer, r), { autoPan: true, autoPanPadding: [24, 24], maxWidth: 300, minWidth: 220 });
      entry.marker.on("click", () => selectRecord(layer.id, id, "map"));
      entry.marker.addTo(group);
      markers.set(id, entry);
    }

    /* Size every symbol for this zoom and spread apart the ones that overlap. */
    function arrange() {
      const map = state.map;
      if (!map || !map.hasLayer(group)) return;
      const size = symbolSize();
      const gap = size * 0.85;            // closer than this, two symbols overlap
      const ring = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)]);
      // Spots to try, nearest first: the symbol's own place, then three
      // rings around it (about 1, 2 and 2.7 symbol widths away).
      const tries = [[0, 0], ...[0.9, 1.8, 2.7].flatMap((d) => ring.map(([x, y]) => [x * size * d, y * size * d]))];
      const order = [...markers.values()].sort((a, b) => layer.point.zIndex(b.record) - layer.point.zIndex(a.record));
      const placed = [];
      for (const entry of order) {
        const p = map.latLngToLayerPoint(entry.marker.getLatLng());
        let chosen = [0, 0];
        for (const [dx, dy] of tries) {
          const x = p.x + dx;
          const y = p.y + dy;
          if (placed.every((q) => Math.abs(q.x - x) >= gap || Math.abs(q.y - y) >= gap)) { chosen = [dx, dy]; break; }
        }
        placed.push({ x: p.x + chosen[0], y: p.y + chosen[1] });
        const moved = chosen[0] !== entry.offset[0] || chosen[1] !== entry.offset[1];
        if (moved || size !== entry.size) {
          entry.offset = chosen.map((v) => Math.round(v));
          entry.size = size;
          entry.marker.setIcon(icon(entry, entry === markers.get(current)));
        }
      }
    }

    return {
      group,
      arrange,
      has: (id) => markers.has(String(id)),
      select(id) {
        if (current && markers.has(current)) {
          const m = markers.get(current);
          m.marker.setIcon(icon(m, false));
          m.marker.setZIndexOffset(layer.point.zIndex(m.record));
        }
        current = id === null ? null : String(id);
        if (current && markers.has(current)) {
          const m = markers.get(current);
          m.marker.setIcon(icon(m, true));
          m.marker.setZIndexOffset(layer.point.zIndex(m.record) + 5000);
        }
      },
      open(id) { const m = markers.get(String(id)); if (m) m.marker.openPopup(); },
    };
  }

  /* Counties (drought): each county filled with its category's color and hatching. */
  function drawCounties(layer, data) {
    const byId = new Map(data.records.map((r) => [String(r.id), r]));
    const shapes = new Map();
    const style = (r, on) => ({
      fillColor: droughtFill(r ? r.dm_class : null), fillOpacity: 0.9,
      color: on ? "#1E3A62" : "#7C8794", weight: on ? 3.5 : 0.7, opacity: 1,
    });
    const group = L.geoJSON((data.shapes && data.shapes.features) ? data.shapes : { type: "FeatureCollection", features: [] }, {
      pane: "ov-areas",
      style: (f) => style(byId.get(String(f.properties.geoid)), false),
      onEachFeature: (f, shape) => {
        const id = String(f.properties.geoid);
        const r = byId.get(id) || { id, name: f.properties.name, dm_class: null };
        shapes.set(id, { shape, record: r });
        shape.bindPopup(() => popupHtml(layer, r), { autoPan: true, autoPanPadding: [24, 24], maxWidth: 300, minWidth: 220 });
        shape.on("click", () => selectRecord(layer.id, id, "map"));
      },
    });
    let current = null;
    return {
      group,
      has: (id) => shapes.has(String(id)),
      select(id) {
        if (current && shapes.has(current)) shapes.get(current).shape.setStyle(style(shapes.get(current).record, false));
        current = id === null ? null : String(id);
        if (current && shapes.has(current)) {
          const s = shapes.get(current);
          s.shape.setStyle(style(s.record, true));
          s.shape.bringToFront();
        }
      },
      open(id) {
        const s = shapes.get(String(id));
        if (s) s.shape.openPopup(s.shape.getBounds().getCenter());
      },
    };
  }

  // ---- Loading, showing and switching layers ------------------------------------------------

  /* Load one layer's data once (later calls share the same answer) and fill its button's date. */
  function loadLayer(layer) {
    if (!state.loading.has(layer.id)) {
      const promise = layer.load().catch((error) => { console.info(`Overview: ${layer.id} not available (${error.message})`); return null; })
        .then((data) => { state.data.set(layer.id, data); fillToggle(layer, data); return data; });
      state.loading.set(layer.id, promise);
    }
    return state.loading.get(layer.id);
  }

  /* The layer's button: its headline and date (or "not available"). */
  function fillToggle(layer, data) {
    const line = $(`ov-line-${layer.id}`);
    const date = $(`ov-date-${layer.id}`);
    if (!line || !date) return;
    if (!data) {
      line.textContent = `${layer.name} readings not available right now`;
      date.innerHTML = "";
      return;
    }
    line.textContent = layer.headline(data);
    date.innerHTML = dateHtml(data.date);
  }

  /* Switch the map (and the key, subtitle and list) to one layer. */
  async function showLayer(id, { fromVisitor = false } = {}) {
    const layer = layerById.get(id) || layerById.get(DEFAULT_LAYER);
    // Already shown (or on its way): nothing to do.
    if (state.shown === layer.id) return;
    const previous = state.shown;
    state.shown = layer.id;

    for (const l of LAYERS) {
      const button = $(`ov-toggle-${l.id}`);
      if (button) button.setAttribute("aria-pressed", String(l.id === layer.id));
      const table = $(`ov-table-${l.id}`);
      if (table) table.hidden = l.id !== layer.id;
    }
    // Remember the layer in the address (no new Back-button step).
    if (fromVisitor) ui.setAddress("overview", layer.id === DEFAULT_LAYER ? {} : { layer: layer.id });

    if (previous && state.drawn.has(previous)) {
      state.map.closePopup();
      state.map.removeLayer(state.drawn.get(previous).group);
    }
    if (state.countyLines) {
      // The drought fill draws its own county lines.
      if (layer.id === "drought") state.map.removeLayer(state.countyLines);
      else if (!state.map.hasLayer(state.countyLines)) state.countyLines.addTo(state.map);
    }
    state.selected = null;

    const data = await loadLayer(layer);
    if (state.shown !== layer.id) return; // the visitor already moved on

    fillKey(layer, data);
    $("ov-subtitle").innerHTML = data
      ? `${esc(layer.subtitle)} ${dateHtml(data.date, longDate(data.date))}`
      : `${esc(layer.title)}: not available right now`;
    $("ov-list-title").textContent = data
      ? `${layer.name}: the map's ${ui.plural(data.records.length, layer.noun.one, layer.noun.many)}, as a list`
      : `${layer.name}: list not available`;
    state.map.getContainer().setAttribute("aria-label",
      `Map of Missouri: ${layer.title.toLowerCase()}. The same ${layer.noun.many} are in the map key and in the list below the map.`);

    if (data && !state.drawn.has(layer.id)) {
      state.drawn.set(layer.id, layer.point ? drawPoints(layer, data) : drawCounties(layer, data));
    }
    const drawn = data ? state.drawn.get(layer.id) : null;
    if (drawn && !state.map.hasLayer(drawn.group)) drawn.group.addTo(state.map);
    if (drawn && drawn.arrange) drawn.arrange();
    fillTable(layer, data);
    if (fromVisitor) Hub.announce(`The map shows ${layer.title.toLowerCase()}${data ? `: ${layer.headline(data)}, ${shortDate(data.date)}` : ", not available right now"}.`);
  }

  /* The map key for the layer shown: one ruled row per class, with its count. */
  function fillKey(layer, data) {
    const body = $("ov-legend-body");
    $("ov-legend-title").textContent = `Map key: ${layer.title}`;
    if (!data) {
      body.innerHTML = ui.emptyHtml(`${layer.name} readings are not available right now.`, "The data file could not be loaded or is not published yet. Try again after the nightly refresh; the other layers are unaffected.");
      return;
    }
    const total = data.records.length;
    const rows = layer.keyRows(data).map((row) => `
      <tr>
        <td class="ov-keytable__symbol">${row.symbol}</td>
        <th scope="row"><span class="ov-keytable__name">${esc(row.name)}</span>${row.range ? `<span class="ov-keytable__range">${esc(row.range)}</span>` : ""}</th>
        <td class="num">${row.count.toLocaleString("en-US")}</td>
      </tr>`).join("");
    body.innerHTML = `
      <table class="ov-keytable">
        <caption class="visually-hidden">${esc(layer.title)}: ${esc(layer.noun.many)} in each class, ${esc(shortDate(data.date))}</caption>
        <thead><tr><td></td><th scope="col">Class</th><th scope="col" class="num">${esc(layer.noun.many[0].toUpperCase() + layer.noun.many.slice(1))}</th></tr></thead>
        <tbody>${rows}</tbody>
        <tfoot><tr><td></td><th scope="row">Total ${data.flagged ? "in Missouri" : "in and near Missouri"}</th><td class="num">${total.toLocaleString("en-US")}</td></tr></tfoot>
      </table>
      <p class="ov-legend__note">${esc(layer.keyNote(data))}</p>
      <p class="ov-legend__actions">
        <a class="button button--secondary" href="#/${layer.tab}">Open ${esc(layer.name)}</a>
        ${layer.id === "lakes" ? '<a href="#/groups">Compare lake groups</a>' : ""}
        <a href="#ov-list">Show as a list</a>
      </p>`;
  }

  /* The list under the map (built once per layer, the first time it is shown). */
  function fillTable(layer, data) {
    const box = $(`ov-table-${layer.id}`);
    if (!box || state.tables.has(layer.id)) return;
    if (!data) {
      box.innerHTML = ui.emptyHtml(`No ${layer.noun.many} to list.`, "The data file could not be loaded or is not published yet. The other layers still work.");
      state.tables.set(layer.id, null);
      return;
    }
    const table = ui.table(box, {
      id: `ov-list-${layer.id}`,
      caption: `${layer.name}: ${where(data.flagged)} ${layer.noun.many}`,
      noun: layer.noun,
      columns: layer.columns(),
      rowId: (r) => layer.id_(r),
      sort: layer.sort,
      onSelect: (id) => selectRecord(layer.id, id, "list"),
      selectText: "to find it on the map with its details",
    });
    table.setRows(data.records);
    state.tables.set(layer.id, table);
  }

  /*
    Choose a record, from the map ("map") or the list ("list"). Both mark
    it in both places; from the list, the map also opens its details and
    a screen reader hears its summary, while keyboard focus stays in the list.
  */
  function selectRecord(layerId, id, from) {
    const layer = layerById.get(layerId);
    const drawn = state.drawn.get(layerId);
    if (!layer || !drawn) return;
    state.selected = { layer: layerId, id: String(id) };
    drawn.select(id);
    const table = state.tables.get(layerId);
    if (table) table.select(id, { scroll: from === "map" });
    if (from === "list") {
      drawn.open(id);
      const data = state.data.get(layerId);
      const r = data && data.records.find((x) => String(layer.id_(x)) === String(id));
      if (r) Hub.announce(`${layer.nameOf(r)} shown on the map. ${layer.details(r).status.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()}.`);
    }
  }

  // ---- The view ------------------------------------------------------------------------------

  /* The layer named in the address (#/overview?layer=...), or the default one. */
  function layerFromParams(params) {
    const id = ui.param(params, "layer");
    return layerById.has(id) ? id : DEFAULT_LAYER;
  }

  window.Hub = window.Hub || {};
  window.Hub.views = window.Hub.views || {};
  window.Hub.views.overview = {
    id: "overview",
    label: "Overview",
    mount(container, params) {
      state.container = container;
      frame(container, layerById.get(layerFromParams(params)));
      buildMap();
      // Every layer's headline loads now (they are small files), so all
      // four buttons fill in; only the shown layer is drawn.
      for (const layer of LAYERS) loadLayer(layer);
      return showLayer(layerFromParams(params));
    },
    update(params) {
      showLayer(layerFromParams(params));
    },
    shown() {
      if (state.map) state.map.invalidateSize({ animate: false });
      drawTicks();
    },
  };
})();
