/*
  Overview (#/overview, the first plate): statewide water
  conditions, set as the opening plate of the State water atlas (the
  approved V2 design, B/ref/mockups/V2).

  What the visitor sees, from the top:
    - The plate head (HubAtlas.plateHead): the title
      "Statewide water conditions, <data date>", the
      editable sentence "Showing [streamflow] at each
      streamgage against the same day in past years, on <date>." and, at
      the right, the gold "Run a site survey" button. The blank in the
      sentence is a real drop-down that switches the map's layer. The date
      in the title is the shown layer's data date from data/manifest.json.
    - At the left, Figure 1: a large map of Missouri in the atlas's
      frame (neat line, degree ticks and figures, engraved crosses), with
      the major rivers (thicker for bigger rivers, the largest named along
      the line) and one of four layers of the newest readings:
        Streamflow   each Missouri streamgage, by how today's flow compares
                     with normal for the date (the default layer), with
                     three big-river gages called out with their readings;
        Lakes        each Missouri lake, by how full its conservation pool is;
        Groundwater  each observation well, by its 30-day water level trend;
        Drought      each county, by its main U.S. Drought Monitor category.
    - At the right, the rail: the answer (the shown layer's finding in a
      sentence or two), the ruled key for the layer shown (a symbol, words,
      a share bar and a count per class), "In this atlas" (the other seven
      tabs, each with its headline and date, "Show on map" for the plates
      whose readings the map can show, and "Open Streamflow"), and "Ask
      next".
    - Under the map, "Which rivers are lowest for the date?": Figure 2, the
      streamgages at the 0th percentile, counted from the data. It follows
      the rail in the page's order, so a narrow window reads map, answer,
      key and then this long table.
    - Under the plate's body, Figure 3: the map's records as a sortable
      list. Choosing a record in the list (mouse or keyboard) marks it on
      the map and opens its details there, with a link to its own plate
      (for example #/streamflow?id=USGS-06934500) and "Back to the list".
      A mouse choice brings the map into the window at once; a keyboard
      choice keeps its place in the list and offers a link to the map.
      Clicking a record on the map marks its row in the list.
    - The plate's foot.

  Rules this plate follows (see PRODUCT.md and ARCHITECTURE.md section 1):
    - Statewide counts use only records inside Missouri (in_missouri true
      in the data files). Until a file has that field, its records are all
      used and the words say "in and near Missouri" instead.
    - Every number comes from site/data and shows the date it describes;
      a missing value reads "not available", never 0.
    - Clicking never moves or zooms the map: popups open in place. Hover
      shows a record's name. The mouse wheel zooms the map once the
      pointer has rested on it (mapview.js). Only a choice made in the
      list may bring a record into view, and only when it is outside the
      map's view.
    - Each layer loads on its own, so one missing file affects only its
      own layer, which then says "not available".
    - The address remembers the layer shown (#/overview?layer=drought), so
      it can be bookmarked; Back is not filled with layer changes.
    - Neutral about every water use: the plate describes water.

  Data: streamgages.geojson, drought_by_county.json, missouri_counties.geojson,
  lakes.geojson, lake_groups.json, obs_wells.geojson, rivers.geojson,
  missouri_outline.geojson and manifest.json (docs/DATA_CONTRACT.md). The
  colors and shapes of each class come from components.js (HubUI), the
  same ones the other plates use, so a symbol means the same thing
  everywhere. The atlas parts (plate head, figures, ruled key, Ask next,
  map frame and labels) come from js/atlas.js and components.js. This
  plate's own styles are css/overview.css (classes start with "ov-").
*/
"use strict";

(function () {
  const ui = window.HubUI;
  const atlas = window.HubAtlas;
  const NA = ui.NA;
  const esc = (text) => escapeHtml(text);
  const PLATE = 1;
  const DEFAULT_LAYER = "streamflow";
  // Missouri's box, [[south, west], [north, east]] (the same as HubUI.MISSOURI).
  const MISSOURI = ui.MISSOURI;
  const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  /*
    Map symbol size in pixels: 12 at the statewide view, so crowded places
    (Kansas City, St. Louis) stay readable; 15 once the visitor zooms in
    (zoom 7.75 or more); 11 on a phone's small map, where the whole state
    is about 330 pixels wide. The shapes stay distinct at every size.
    The map's width is kept in state (set when the map is made and on each
    of its resize events), not read from the page: this is asked once per
    symbol while hundreds are added, and reading the page's layout between
    additions made the browser lay the page out again every time.
  */
  function symbolSize() {
    if (!state.map) return 12;
    if (state.mapWidth < 560) return 11;
    return state.map.getZoom() < 7.75 ? 12 : 15;
  }

  // ---- Small helpers ---------------------------------------------------------------

  /* "December 21, 2026" for sentences; "Dec 21, 2026" elsewhere. */
  const longDate = (iso) => ui.dateText(iso, { month: "long", day: "numeric", year: "numeric" });
  const shortDate = (iso) => ui.dateText(iso);
  const dateHtml = (iso, text) => (ui.isMissing(iso) ? `<span class="na">date ${NA}</span>` : `<time datetime="${esc(String(iso).slice(0, 10))}">${esc(text || shortDate(iso))}</time>`);
  const count = (n) => n.toLocaleString("en-US");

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
  const totalWords = (flagged) => (flagged ? "Total in Missouri" : "Total in and near Missouri");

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

  /* A place name without the state ("Taney County, MO" -> "Taney County"). */
  const withoutState = (text) => String(text || "").replace(/,\s*(MO|Mo\.|Missouri)$/, "").trim();

  // ---- The plates of the atlas, from the plate index -----------------------------------
  /*
    The plate index in the binding (index.html) is the one list of plates.
    These read a plate's internal number and address from it, so the links
    here always agree with the index. The numbers after "||" are
    only used if the index is missing (a page without the binding).
  */
  const FALLBACK_NO = { overview: 1, lakes: 2, groups: 3, streamflow: 4, groundwater: 5, drought: 6, survey: 7 };
  const FALLBACK_HREF = { 1: "#/overview", 2: "#/lakes", 3: "#/groups", 4: "#/streamflow", 5: "#/groundwater", 6: "#/drought", 7: "#/survey", 8: "drawdown/index.html" };
  const plateOf = (viewId) => atlas.plateNo(viewId) || FALLBACK_NO[viewId] || null;
  function plateHref(no) {
    const link = document.querySelector(`nav[aria-label="Hub sections"] a[data-plate="${no}"]`);
    return (link && link.getAttribute("href")) || FALLBACK_HREF[no] || "#/overview";
  }

  /* A link to a record on its own plate: "Open in Streamflow". */
  function openLink(tab, tabName, id, name) {
    return `<a class="ov-open-link" href="#/${tab}?id=${encodeURIComponent(id)}">Open in ${esc(tabName)}<span class="visually-hidden">: ${esc(name)}</span></a>`;
  }

  // The drought hatching patterns. components.js draws them with ids
  // "hub-dm-0" to "hub-dm-4" for the Drought plate. This plate keeps its
  // own copy with its own ids ("ov-dm-..."): a pattern inside a hidden
  // plate cannot be drawn, so two plates must not share one.
  const droughtPatterns = () => ui.droughtScale.patternDefs().replace(/hub-dm-/g, "ov-dm-");
  const droughtFill = (cls) => ui.droughtScale.fill(cls).replace("hub-dm-", "ov-dm-");
  const droughtSwatch = (cls) => ui.droughtScale.swatch(cls).replace("hub-dm-", "ov-dm-");

  /* A small right arrow drawn in one stroke (decoration), for the gold button. */
  const ARROW = '<svg viewBox="0 0 14 12" width="14" height="12" aria-hidden="true" focusable="false"><path d="M1 6H11" stroke="currentColor" stroke-width="1.6" fill="none"/><path d="M7.6 1.8L12.6 6L7.6 10.2" stroke="currentColor" stroke-width="1.6" fill="none"/></svg>';

  // ---- The four layers ---------------------------------------------------------------
  /*
    Each layer says how to load its data, its words in the plate's
    sentence, its answer for the rail, the headline for its line in
    "In this atlas", its ruled key (classes with counts), the map
    figure's caption, how to draw it on the map, the details shown when a
    record is chosen, and the list's columns. dataset is its file in
    data/manifest.json (the plate title's date comes from there).
  */

  // A record's place among its classes, for sorting a list. The last name of an order is for records without a class:
  // null, so they come last both ways.
  const rankIn = (order, name) => (order.indexOf(name) < order.length - 1 ? order.indexOf(name) : null);

  const FLOW_ORDER = ["Much below normal", "Below normal", "Normal", "Above normal", "Much above normal", "Not ranked"];
  const flowClass = (r) => ui.flowScale.of(r.percentile_class);
  // The three big-river gages whose readings are set on the map (and in
  // the rail's answer): the Missouri River at Kansas City and at Hermann,
  // and the Mississippi River at St. Louis. A gage missing from the data
  // file is simply left out.
  const BIG_RIVER_GAGES = ["USGS-06893000", "USGS-06934500", "USGS-07010000"];

  const streamflow = {
    id: "streamflow", name: "Streamflow", tab: "streamflow", dataset: "streamgages.geojson",
    noun: { one: "streamgage", many: "streamgages" },
    blankWords: "streamflow",
    keyTitle: "Key: streamflow compared with normal",
    keyCount: "Streamgages",
    mapTitle: "streamflow compared with normal",
    sentence: () => " at each streamgage against the same day in past years, on ",
    async load() {
      const file = await ui.load("streamgages.geojson");
      if (!file || !Array.isArray(file.features)) return null;
      const { features, flagged } = inMissouri(file.features);
      // Only active gages, as on the Streamflow plate (flowCounts does the same).
      const active = features.filter((f) => f.properties && f.properties.active !== false);
      const counts = ui.flowCounts(active);
      return { flagged, date: ui.fileDate(file), source: ui.fileSource(file), counts, records: active.map(pointRecord) };
    },
    below: (s) => s.counts.counts.get("Much below normal") + s.counts.counts.get("Below normal"),
    headline(s) {
      const c = s.counts;
      if (!c.ranked) return `No ${where(s.flagged)} gage has a ranked reading`;
      return `${count(this.below(s))} of ${ui.plural(c.ranked, "ranked gage", "ranked gages")} below normal`;
    },
    answer(s) {
      const c = s.counts;
      const lead = c.ranked
        ? `<b>${count(this.below(s))} of ${count(c.ranked)}</b> ranked streamgages ${this.below(s) === 1 ? "is" : "are"} below normal for the date.`
        : `No ${esc(where(s.flagged))} streamgage has a ranked reading for the date.`;
      return { lead, more: esc(riverSentence(bigRiverReadings(s.records))) };
    },
    keyItems(s) {
      const by = countBy(s.records, (r) => flowClass(r).name);
      // "Not ranked" gets a short detail line here, so every row of the key
      // stays one line of detail; the Streamflow plate gives the reasons.
      return [...ui.flowScale.classes, ui.flowScale.unranked].map((c) => ({
        symbol: ui.symbol(c.shape, c.color, { size: 18 }), words: c.name,
        detail: c === ui.flowScale.unranked ? "no percentile for this reading" : c.range, count: by.get(c.name) || 0,
      }));
    },
    keyNote: (s) => `Daily mean flow for ${shortDate(s.date)}, compared with flows on the same day in past years. Active ${where(s.flagged)} gages only. Source: ${s.source || "U.S. Geological Survey"}.`,
    mapCaption: (s, date) => `Each active streamgage ${s && !s.flagged ? "in and near Missouri" : "in Missouri"}, drawn by how its daily mean flow${s ? ` for ${longDate(date)}` : ""} compares with flows on the same day in past years. ${s ? ui.otherDays(s.records, date, "list") : ""}Down triangles are below normal and up triangles above; a doubled triangle is much below or much above, and a diamond has no percentile. Three big-river gages carry their readings.`,
    hoverWord: "gage",
    id_: (r) => r.id,
    nameOf: (r) => r.name || r.id,
    point: {
      icon: (r, on) => { const c = flowClass(r); return ui.symbol(c.shape, c.color, { size: symbolSize(), selected: on }); },
      // The rarer, more extreme readings sit on top where gages crowd together,
      // and the big rivers' gages on all of them, each in the middle of its ring.
      zIndex: (r) => (BIG_RIVER_GAGES.includes(r.id) ? 1000 : [300, 200, 0, 200, 300, -100][FLOW_ORDER.indexOf(flowClass(r).name)] || 0),
    },
    details(r) {
      const c = flowClass(r);
      return {
        status: `${ui.symbol(c.shape, c.color, { size: 16 })}<span>${esc(c.name)}${ui.isMissing(r.percentile) ? "" : ` (${esc(ui.rankWords(r.percentile))})`}</span>`,
        facts: [
          ["Flow", ui.isMissing(r.flow_cfs) ? NA : `${ui.withUnit(r.flow_cfs, "cfs")}${r.flow_kind ? `, ${r.flow_kind}` : ""}`, r.flow_date],
          ["County", r.county || NA],
        ],
      };
    },
    columns: () => [
      { key: "name", label: "Streamgage", type: "text", value: (r) => r.name || r.id },
      { key: "condition", label: "Compared with normal", type: "text", value: (r) => rankIn(FLOW_ORDER, flowClass(r).name), html: (r) => { const c = flowClass(r); return `<span class="hub-with-symbol">${ui.symbol(c.shape, c.color, { size: 16 })}${esc(c.name)}</span>`; } },
      { key: "flow_cfs", label: "Flow (cfs)", type: "number" },
      { key: "percentile", label: "Percentile", type: "number", text: (r) => (ui.isMissing(r.percentile) ? NA : String(Math.round(r.percentile))) },
      { key: "flow_date", label: "Flow date", type: "date" },
      { key: "county", label: "County", type: "text" },
      { key: "open", label: "On its tab", type: "text", value: (r) => r.name, html: (r) => openLink("streamflow", "Streamflow", r.id, r.name || r.id) },
    ],
    sort: { key: "condition", dir: "ascending" },
  };

  /* The big-river gages found in the records, each with its river and place:
     "Missouri River at Kansas City, MO" -> river "Missouri River", place "Kansas City". */
  function bigRiverReadings(records) {
    const out = [];
    for (const id of BIG_RIVER_GAGES) {
      const r = records.find((x) => x.id === id);
      if (!r || !Number.isFinite(r.lat) || !Number.isFinite(r.lon)) continue;
      const name = withoutState(r.name || r.id);
      const at = name.indexOf(" at ");
      out.push({ record: r, name, river: at > 0 ? name.slice(0, at) : name, place: at > 0 ? name.slice(at + 4) : null });
    }
    return out;
  }

  /* How a reading's class reads after a river's name ("runs normal"). */
  function flowVerb(className) {
    return className === "Not ranked" ? "has no ranked reading" : `runs ${className.toLowerCase()}`;
  }

  /* "a", "a and b", "a, b and c". */
  function listWords(items) {
    if (items.length < 2) return items.join("");
    return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
  }

  /*
    The big rivers in one or two sentences, from the data: "The Missouri
    River runs normal at Kansas City and Hermann. The Mississippi River
    runs above normal at St. Louis." Gages on one river with the same
    class share a clause.
  */
  function riverSentence(readings) {
    const rivers = new Map();
    for (const g of readings) {
      if (!rivers.has(g.river)) rivers.set(g.river, new Map());
      const byClass = rivers.get(g.river);
      const cls = flowClass(g.record).name;
      if (!byClass.has(cls)) byClass.set(cls, []);
      byClass.get(cls).push(g.place);
    }
    const sentences = [];
    for (const [river, byClass] of rivers) {
      const parts = [...byClass].map(([cls, places]) => {
        const named = places.filter(Boolean);
        return named.length ? `${flowVerb(cls)} at ${listWords(named)}` : flowVerb(cls);
      });
      sentences.push(`The ${river} ${listWords(parts)}.`);
    }
    return sentences.join(" ");
  }

  const drought = {
    id: "drought", name: "Drought", tab: "drought", dataset: "drought_by_county.json",
    noun: { one: "county", many: "counties" },
    blankWords: "drought",
    keyTitle: "Key: main drought category",
    keyCount: "Counties",
    mapTitle: "main drought category by county",
    sentence: () => " by each county's main U.S. Drought Monitor category, on the map of ",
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
      ? `${ui.plural(s.counties.withDrought, "county", "counties")} with some area in moderate drought or worse`
      : "No county with any area in moderate drought or worse"),
    answer(s) {
      const c = s.counties;
      const all = ui.countiesText(c.total, c.hasCity);
      const lead = c.withDrought
        ? `<b>${count(c.withDrought)}</b> of Missouri's ${esc(all)} ${c.withDrought === 1 ? "has" : "have"} some area in moderate drought or worse.`
        : `None of Missouri's ${esc(all)} has any area in moderate drought or worse.`;
      // The map shades each county by the category covering the most of its
      // area (often less than half of it), so the second sentence says how
      // many of them that puts in D1 to D4.
      const shaded = s.records.filter((r) => !ui.isMissing(r.dm_class) && r.dm_class >= 1).length;
      const parts = [`By main category, ${ui.plural(shaded, "county is", "counties are")} shaded D1 or worse.`];
      // How bad it gets: the counties with any severe drought or worse (D2
      // to D4), then those with any of the worst category above that.
      const withAny = (cats) => s.records.filter((r) => cats.some((k) => r[k] > 0)).length;
      const have = (n) => `${count(n)} ${n === 1 ? "has" : "have"}`;
      const severe = withAny(["d2", "d3", "d4"]);
      const [worst, worstCount] = [["exceptional", withAny(["d4"])], ["extreme", withAny(["d3"])]].find(([, n]) => n) || [null, 0];
      if (severe) parts.push(`${have(severe)} some severe drought or worse${worst ? `; ${have(worstCount)} some ${worst} drought` : ""}.`);
      return { lead, more: esc(parts.join(" ")) };
    },
    keyItems(s) {
      const by = countBy(s.records, (r) => (ui.isMissing(r.dm_class) ? "na" : String(r.dm_class)));
      return [
        ...ui.droughtScale.categories.map((c) => ({ symbol: droughtSwatch(c.cls), words: ui.droughtScale.label(c.cls), detail: null, count: by.get(String(c.cls)) || 0 })),
        { symbol: droughtSwatch(null), words: "Not available", detail: null, count: by.get("na") || 0 },
      ];
    },
    keyNote: (s) => `Each county takes the category covering the most of its area (None when the part with no drought is the largest). The hatching gets denser as drought gets worse. Source: ${s.source || "U.S. Drought Monitor"}, map of ${shortDate(s.date)}.`,
    mapCaption: (s, date) => `Each county in Missouri, shaded by the U.S. Drought Monitor category covering the most of its area on the map of ${longDate(date)}. The hatching gets denser as drought gets worse.`,
    hoverWord: "county",
    id_: (r) => r.id,
    nameOf: (r) => r.name,
    totalText: (s) => ui.countiesText(s.counties.total, s.counties.hasCity),
    details(r) {
      return {
        status: `${droughtSwatch(r.dm_class)}<span>${esc(ui.droughtScale.label(r.dm_class))}</span>`,
        facts: [
          ["Area in D1 to D4", ui.percent(r.d1_d4)],
          // The 4-week change uses the Drought Severity and Coverage Index
          // (0 to 500), so a county moving between drought levels shows up
          // even when its share of area in D1 to D4 stays the same.
          ["Drought Severity and Coverage Index", ui.isMissing(r.dsci) ? NA : `${ui.number(r.dsci, 0)} of 500`],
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
    id: "lakes", name: "Lakes", tab: "lakes", dataset: "lakes.geojson",
    noun: { one: "lake", many: "lakes" },
    blankWords: "lakes",
    keyTitle: "Key: percent full",
    keyCount: "Lakes",
    mapTitle: "how full the lakes are",
    sentence: () => " by how full each lake's conservation pool is, on ",
    async load() {
      const [file, groups] = await Promise.all([ui.load("lakes.geojson"), ui.load("lake_groups.json")]);
      if (!file || !Array.isArray(file.features)) return null;
      const { features, flagged } = inMissouri(file.features);
      const all = (groups && groups.data) || [];
      // "Lakes in Missouri" when the data have it; otherwise the statewide
      // group, under its own name (which says it includes nearby lakes).
      const group = all.find((g) => g && g.group_id === "missouri_only") || all.find((g) => g && g.group_type === "Statewide") || null;
      // The statewide group of all Corps lakes in and near Missouri, for
      // the Lake groups line of "In this atlas".
      const statewide = all.find((g) => g && g.group_id === "statewide") || null;
      const upper = all.find((g) => g && g.group_id === "upper_missouri") || null;
      return {
        partial: !groups, // the group totals did not come: ask again (loadAgain)
        flagged, group, statewide, upper, date: (group && group.as_of) || ui.fileDate(file), source: ui.fileSource(file),
        records: features.map(pointRecord).map((r) => ({ ...r, id: r.lake_id, name: r.lake_name })),
      };
    },
    headline(s) {
      if (!s.group || ui.isMissing(s.group.pct_full)) return `Percent full ${NA}`;
      return `${s.group.group_name || "Lakes"}: ${ui.percent(s.group.pct_full)} full`;
    },
    answer(s) {
      const g = s.group;
      const lead = g && !ui.isMissing(g.pct_full)
        ? `${esc(g.group_name || "Lakes in Missouri")} are <b>${esc(ui.percent(g.pct_full))} full</b>.`
        : `How full the lakes are is ${NA} right now.`;
      const parts = [];
      if (g && !ui.isMissing(g.lakes_counted) && !ui.isMissing(g.lakes_total)) {
        parts.push(`Storage summed over ${count(g.lakes_counted)} of ${ui.plural(g.lakes_total, "lake", "lakes")}.`);
      }
      // The lake with the lowest percent full (lakes without a reading are left out).
      const known = s.records.filter((r) => !ui.isMissing(r.pct_full)).sort((a, b) => a.pct_full - b.pct_full);
      if (known.length) parts.push(`The lowest is ${known[0].name}, ${ui.percent(known[0].pct_full)} full.`);
      return { lead, more: esc(parts.join(" ")) };
    },
    keyItems(s) {
      const by = countBy(s.records, (r) => ui.lakeScale.label(r.pct_full));
      return [...ui.lakeScale.bins.map((b) => ({ value: b.sample, label: b.label })), { value: null, label: ui.lakeScale.missing.label }].map((b) => ({
        symbol: ui.lakeGlyph(b.value, 16), words: b.label, detail: null, count: by.get(b.label) || 0,
      }));
    },
    keyNote: (s) => `Each circle is filled to the lake's percent full. ${s.group && !ui.isMissing(s.group.lakes_counted) ? `The headline counts ${s.group.lakes_counted} of ${s.group.lakes_total} lakes, storage summed. ` : ""}Source: ${s.source || "U.S. Army Corps of Engineers"}, readings of ${shortDate(s.date)}.`,
    mapCaption: (s, date) => `Each lake ${s && !s.flagged ? "in and near Missouri" : "in Missouri"}, drawn as a circle filled with water to its percent full on ${longDate(date)}. A dashed circle has no percent full.`,
    hoverWord: "lake",
    id_: (r) => r.id,
    nameOf: (r) => r.name || r.id,
    point: {
      icon: (r, on) => ui.lakeGlyph(r.pct_full, symbolSize() + 5, { selected: on }),
      zIndex: () => 400,
    },
    details(r) {
      const above = r.ft_above_cons_top;
      return {
        status: `${ui.lakeGlyph(r.pct_full, 16)}<span>${ui.isMissing(r.pct_full) ? `Percent full ${NA}` : `${esc(ui.percent(r.pct_full))} full`}</span>`,
        facts: [
          // A lake with no conservation pool in the data has its level in feet.
          ["Level", ui.isMissing(above) ? ui.withUnit(r.elev_ft, "ft above sea level", 2) : `${ui.number(Math.abs(above), 2)} ft ${above < 0 ? "below" : "above"} the top of the conservation pool`],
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
      { key: "county", label: "County", type: "text" },
      { key: "owner", label: "Operated by", type: "text" },
      { key: "open", label: "On its tab", type: "text", value: (r) => r.name, html: (r) => openLink("lakes", "Lakes", r.id, r.name || r.id) },
    ],
    sort: { key: "pct_full", dir: "ascending" },
  };

  const TREND_ORDER = ["Falling", "Steady", "Rising", ui.NO_TREND_LABEL];
  const trendOf = (r) => ui.trendScale.of(r.trend);
  const groundwater = {
    id: "groundwater", name: "Groundwater", tab: "groundwater", dataset: "obs_wells.geojson",
    noun: { one: "well", many: "wells" },
    blankWords: "groundwater",
    keyTitle: "Key: 30-day water level trend",
    keyCount: "Wells",
    mapTitle: "groundwater level, 30-day trend",
    sentence: () => " by each observation well's 30-day water level trend, to ",
    async load() {
      const wells = await ui.load("obs_wells.geojson");
      if (!wells || !Array.isArray(wells.features)) return null;
      const file = ui.withTrendsOfNow(wells);
      const { features, flagged } = inMissouri(file.features);
      const counts = ui.trendCounts(features);
      const withTrend = ["Rising", "Steady", "Falling"].reduce((sum, name) => sum + counts.counts.get(name), 0);
      // How high the water is: the wells ranked against past years, and those below normal. An old reading is not counted.
      const ranked = features.filter((f) => !ui.isMissing(f.properties.percentile_class) && ui.readLately(f.properties.level_date, ui.fileDate(file)));
      const below = ranked.filter((f) => /below normal/i.test(f.properties.percentile_class)).length;
      return { flagged, date: ui.fileDate(file), source: ui.fileSource(file), counts, withTrend, ranked: ranked.length, below, records: features.map(pointRecord) };
    },
    // How low the water is comes first, then the trend: a well can be rising
    // and still far below normal.
    headline(s) {
      const level = s.ranked ? `${count(s.below)} of ${ui.plural(s.ranked, "ranked well", "ranked wells")} below normal` : "No well is ranked against past years";
      const trend = s.withTrend ? `${count(s.counts.counts.get("Rising"))} of ${count(s.withTrend)} rising over 30 days` : "no well has a 30-day trend";
      return `${level}; ${trend}`;
    },
    answer(s) {
      const c = s.counts.counts;
      const lead = s.ranked
        ? `<b>${count(s.below)} of ${count(s.ranked)}</b> ranked observation wells ${s.below === 1 ? "is" : "are"} below normal for the date.`
        : `No observation well ${esc(where(s.flagged) === "Missouri" ? "in Missouri" : "in and near Missouri")} is ranked against past years.`;
      if (!s.withTrend) return { lead, more: "No well has a 30-day trend." };
      const rising = c.get("Rising");
      const none = c.get(ui.NO_TREND_LABEL);
      const parts = [`${count(rising)} of ${ui.plural(s.withTrend, "well", "wells")} with a 30-day trend ${rising === 1 ? "is" : "are"} rising, ${count(c.get("Falling"))} falling and ${count(c.get("Steady"))} steady.`];
      if (none) parts.push(`Another ${ui.plural(none, "well has", "wells have")} no 30-day trend.`);
      return { lead, more: esc(parts.join(" ")) };
    },
    keyItems(s) {
      return ui.trendScale.trends.map((t) => ({
        symbol: ui.symbol(t.shape, t.color, { size: 18 }), words: t.name,
        detail: t.name === ui.NO_TREND_LABEL ? null : t.meaning, count: s.counts.counts.get(t.name) || 0,
      }));
    },
    keyNote: (s) => `Arrows show the change in 30 days, not how high the water is. Observation wells ${where(s.flagged) === "Missouri" ? "in Missouri" : "in and near Missouri"}. Source: ${s.source || "U.S. Geological Survey"}, newest readings of ${shortDate(s.date)}.`,
    mapCaption: (s, date) => `Each observation well ${s && !s.flagged ? "in and near Missouri" : "in Missouri"}, drawn by how its water level changed over the 30 days to its latest reading; the newest readings are of ${longDate(date)}. Up arrows are rising, down arrows falling, a bar is steady, and a dot has no 30-day trend.`,
    hoverWord: "well",
    id_: (r) => r.id,
    nameOf: (r) => r.name || r.id,
    point: {
      icon: (r, on) => { const t = trendOf(r); return ui.symbol(t.shape, t.color, { size: symbolSize(), selected: on }); },
      zIndex: (r) => [200, 100, 200, 0][TREND_ORDER.indexOf(trendOf(r).name)] || 0,
    },
    cardWidth: 304, // "Compared with past years" and "Much below normal" on one line
    details(r) {
      const t = trendOf(r);
      return {
        status: `${ui.symbol(t.shape, t.color, { size: 16 })}<span>${esc(t.name)}</span>`,
        facts: [
          ["Compared with past years", ui.isMissing(r.percentile_class) ? NA : r.percentile_class],
          ["30-day change", ui.isMissing(r.change_30d_ft) ? NA : ui.signed(r.change_30d_ft, 2, "ft")],
          ["Depth to water", ui.withUnit(r.level_ft, "ft", 2)],
          ["County", r.county || NA],
        ],
        date: r.level_date,
      };
    },
    columns: () => [
      { key: "name", label: "Observation well", type: "text", value: (r) => r.name || r.id },
      { key: "trend", label: "30-day trend", type: "text", value: (r) => rankIn(TREND_ORDER, trendOf(r).name), html: (r) => { const t = trendOf(r); return `<span class="hub-with-symbol">${ui.symbol(t.shape, t.color, { size: 16 })}${esc(t.name)}</span>`; } },
      { key: "change_30d_ft", label: "30-day change (ft)", type: "number", text: (r) => (ui.isMissing(r.change_30d_ft) ? NA : ui.signed(r.change_30d_ft, 2)) },
      { key: "level_ft", label: "Depth to water (ft)", type: "number", text: (r) => ui.number(r.level_ft, 2) },
      { key: "level_date", label: "Reading date", type: "date" },
      { key: "county", label: "County", type: "text" },
      { key: "open", label: "On its tab", type: "text", value: (r) => r.name, html: (r) => openLink("groundwater", "Groundwater", r.id, r.name || r.id) },
    ],
    sort: { key: "trend", dir: "ascending" },
  };

  // In plate order, as the sentence's choice lists them.
  const LAYERS = [lakes, streamflow, groundwater, drought];
  const layerById = new Map(LAYERS.map((l) => [l.id, l]));
  /* "all 229 streamgages" in words (drought names the City of St. Louis apart). */
  const allText = (layer, data) => (layer.totalText ? layer.totalText(data) : ui.plural(data.records.length, layer.noun.one, layer.noun.many));

  // County shapes are used twice (faint county lines on every layer, and
  // the drought fill), so they are asked for once.
  let countyShapes = null;
  /* The county outlines, loaded once and shared by the layers that use them. */
  function shapeFile() {
    if (!countyShapes) countyShapes = ui.load("missouri_counties.geojson");
    return countyShapes;
  }

  /*
    "In this atlas": the other seven tabs, in the rail. layer: the map
    layer that shows this plate's readings here ("Show on map"); line(data)
    the plate's headline from its layer's data. Lake groups reads
    the statewide group from the lakes layer's data. The Site survey and Drawdown have
    fixed lines (they are tools, not readings), and Drawdown carries the
    Draft stamp instead of a date.
  */
  /* "Upper Missouri River reservoirs: 79.8% of 56.1 million acre-feet, Dec 31": what the percent is of, and its day when
     that is not the line's own. "" when the file has no such group. */
  function upperWords({ upper, statewide, date }) {
    if (!upper) return "";
    if (ui.isMissing(upper.pct_full)) return `${upper.group_name}: percent ${NA}`;
    const day = upper.as_of && upper.as_of !== ((statewide && statewide.as_of) || date) ? `, ${ui.dateText(upper.as_of, { month: "short", day: "numeric" })}` : "";
    return `${upper.group_name}: ${ui.percent(upper.pct_full)} of ${(upper.capacity_af / 1e6).toFixed(1)} million acre-feet${day}`;
  }
  const CONTENTS = [
    { view: "lakes", name: "Lakes", layer: "lakes" },
    { view: "groups", name: "Lake groups", from: "lakes",
      line: (d) => [d.statewide && !ui.isMissing(d.statewide.pct_full) ? `${d.statewide.group_name}: ${ui.percent(d.statewide.pct_full)} full` : `Percent full ${NA}`, upperWords(d)].filter(Boolean).join(". "),
      date: (d) => (d.statewide && d.statewide.as_of) || d.date },
    { view: "streamflow", name: "Streamflow", layer: "streamflow" },
    { view: "groundwater", name: "Groundwater", layer: "groundwater" },
    { view: "drought", name: "Drought", layer: "drought" },
    { view: "survey", name: "Site survey", text: "A report on the water near any point in Missouri" },
    { no: 8, name: "Drawdown", draft: true, text: "How far one pumping well could lower the water in wells nearby" },
  ];

  // ---- What is on the page -----------------------------------------------------------
  const state = {
    container: null,
    map: null,
    view: null,             // fits Missouri and keeps the visitor's view (HubUI.keepView)
    mapWidth: 0,            // the map's width in pixels (symbolSize; kept on resize)
    ticks: null,            // the map frame's linework (HubUI.frameTicks)
    head: null,             // the plate head (HubAtlas.plateHead)
    blank: null,            // the sentence's layer choice
    mapFigure: null,
    shown: null,            // id of the layer on the map
    data: new Map(),        // layer id -> loaded data (or null when not available)
    dates: new Map(),       // layer id -> its data date (manifest.json first)
    loading: new Map(),     // layer id -> promise
    drawn: new Map(),       // layer id -> { group, select(id), open(id), has(id), arrange() }
    tables: new Map(),      // layer id -> HubUI table
    selected: null,         // { layer, id }
    fromList: null,         // the record last chosen in the list: { layer, id, top } (see backToList)
    byKeyboard: false,      // whether that choice was made without a pointer
    pressed: null,          // the "Show on map" button being acted on (see showFromList)
    countyLines: null,
    outlineRings: [],       // Missouri's outline, [[lat, lon], ...] rings (for river names)
    outlineReady: null,     // promise: the state line is drawn (or not available)
    credit: "",             // who publishes the map's base layers, for Figure 1's caption
    callouts: [],           // the big-river readings set on the map (Leaflet markers)
  };
  const $ = (id) => document.getElementById(id);

  // ---- The plate's frame ----------------------------------------------------------------

  /* The rail's "In this atlas" list, with gray bars where the
     headlines and dates will be (so nothing moves when they arrive). */
  function contentsHtml() {
    return CONTENTS.map((item) => {
      const no = item.no || plateOf(item.view);
      const href = plateHref(no);
      const id = item.view || `plate-${no}`;
      const date = item.draft ? atlas.draftTag().outerHTML
        : item.text ? ""
          : `<span class="ov-plate__date" id="ov-date-${id}"><span class="at-skeleton" style="width:5.5em"></span></span>`;
      const line = item.text ? esc(item.text) : '<span class="at-skeleton" style="width:12em"></span>';
      const show = item.layer
        ? `<button type="button" class="link-button ov-show" id="ov-show-${item.layer}" data-layer="${item.layer}" aria-pressed="false"><span class="ov-show__words">Show on map</span><span class="visually-hidden">: ${esc(item.name)}</span></button>`
        : "";
      return `<li class="ov-plate" data-plate="${no}"${item.layer ? ` data-layer="${item.layer}"` : ""}>
          <div class="ov-plate__words"><span class="ov-plate__name">${esc(item.name)}</span> ${date}
            <span class="ov-plate__line" id="ov-line-${id}">${line}</span></div>
          <span class="ov-plate__go">${show}<a href="${esc(href)}">Open ${esc(item.name)}</a></span>
        </li>`;
    }).join("");
  }

  /* Write the plate: its head, the map figure, the lowest-rivers figure,
     the rail and the list, waiting for their data. */
  function frame(container, first) {
    const plates = { survey: plateOf("survey") };
    container.innerHTML = `
      ${droughtPatterns()}
      <div class="ov at-plate">
        <div data-ov-slot="head"></div>
        <div class="at-body ov-body">
          <div class="ov-main">
            <div data-ov-slot="map"></div>
          </div>
          <div class="at-rail ov-rail">
            <section class="ov-answer" aria-labelledby="ov-answer-title">
              <h3 class="visually-hidden" id="ov-answer-title">In short</h3>
              <div id="ov-answer-body">
                <p class="at-answer"><span class="at-skeleton" style="width:90%"></span><br><span class="at-skeleton" style="width:60%"></span></p>
                <p><span class="at-skeleton" style="width:95%"></span><br><span class="at-skeleton" style="width:70%"></span></p>
              </div>
            </section>
            <section class="ov-key" aria-labelledby="ov-key-title">
              <h3 class="at-rh" id="ov-key-title">${esc(first.keyTitle)}</h3>
              <div class="ov-key__body" id="ov-key-body"></div>
            </section>
            <section class="ov-contents" aria-labelledby="ov-plates-title">
              <h3 class="at-rh" id="ov-plates-title">In this atlas</h3>
              <ol class="ov-plates" aria-labelledby="ov-plates-title">${contentsHtml()}</ol>
            </section>
            <section class="ov-next" aria-labelledby="ov-next-title">
              <h3 class="at-rh" id="ov-next-title">Ask next</h3>
              <div data-ov-slot="next"></div>
            </section>
          </div>
          <section class="at-section ov-lowest" aria-labelledby="ov-lowest-title">
            <h3 class="at-section__title" id="ov-lowest-title">Which rivers are lowest for the date?</h3>
            <div data-ov-slot="lowest"></div>
            <p class="ov-more"><a href="#ov-list" id="ov-more-link">Show the map's records as a list</a></p>
          </section>
        </div>

        <section class="at-section ov-records" id="ov-list" aria-labelledby="ov-list-title" tabindex="-1">
          <h3 class="at-section__title" id="ov-list-title">The map's records, as a list</h3>
          <p class="ov-records__intro">Every record on the map, with its numbers, its date and a link to its own tab.</p>
          <div data-ov-slot="list"></div>
        </section>

        <div class="at-foot">
          <p>Public data only. Each value names its source and date. Missing values read "not available", never zero.</p>
          <p>The hub describes water; it does not rate or approve any water use.</p>
        </div>
      </div>`;
    const slot = (name) => container.querySelector(`[data-ov-slot="${name}"]`);

    // The plate head: the title says what is shown, with the shown layer's
    // data date; the sentence's blank chooses the layer.
    state.blank = atlas.blank({
      id: "ov-layer", label: "Layer shown on the map",
      value: first.id,
      options: LAYERS.map((l) => ({ value: l.id, label: l.blankWords })),
      onChange: (value) => showLayer(value, { fromVisitor: true }),
    });
    const rest = atlas.el("span", { id: "ov-sentence-rest" }, first.sentence(), atlas.el("span", { class: "at-skeleton", style: "width:9.5em" }), ".");
    // The note is as short as the button above it, so the sentence keeps its one
    // line at 1280 px (overview.css); "In this atlas" says what the survey is.
    const meta = atlas.el("div", { class: "ov-survey" });
    meta.innerHTML = `<a class="button button--action ov-survey__go" href="${esc(plateHref(plates.survey))}">Run a site survey ${ARROW}</a>
      <p class="ov-survey__note">For any point in Missouri.</p>`;
    state.head = atlas.plateHead({
      no: PLATE, title: "Statewide water conditions", id: "overview",
      sentence: ["Showing ", state.blank, rest], dataDate: undefined, dateLabel: false, meta,
    });
    slot("head").replaceWith(state.head);

    // Figure 1: the map in the atlas's frame (the same frame the data
    // plates use: views.css section 3).
    const mapTitle = atlas.el("h3", { class: "visually-hidden", id: "ov-map-title" }, "Map of Missouri");
    const mapFrame = atlas.el("div", { class: "hub-mapframe ov-mapframe" });
    mapFrame.innerHTML = '<div class="hub-map ov-map" id="ov-map"></div><div class="hub-ticks" id="ov-ticks" aria-hidden="true"></div>';
    state.mapFigure = atlas.figure({ plate: PLATE, caption: "Loading the map.", body: [mapTitle, mapFrame], id: "ov-map-figure" });
    state.mapFigure.classList.add("ov-mapfig");
    state.mapFigure.setAttribute("aria-labelledby", "ov-map-title");
    slot("map").replaceWith(state.mapFigure);

    // Figure 2: the streamgages at the 0th percentile (filled once the
    // streamflow file arrives).
    const lowestBody = atlas.el("div", { class: "ov-lowest__body", id: "ov-lowest-body" });
    lowestBody.innerHTML = ui.loadingHtml("Loading the lowest streamgages", 4, "hub-loading--table");
    slot("lowest").replaceWith(atlas.figure({ plate: PLATE, caption: "The Missouri streamgages at the 0th percentile for the date.", body: lowestBody, id: "ov-lowest-figure" }));

    // Figure 3: the map's records as a list, one table per layer.
    const tables = atlas.el("div", { class: "ov-records__tables" });
    tables.innerHTML = LAYERS.map((l) => `<div class="ov-records__table" id="ov-table-${l.id}" data-layer="${l.id}" hidden>${ui.loadingHtml(`Loading the ${l.noun.many}`, 4, "hub-loading--table")}</div>`).join("");
    slot("list").replaceWith(atlas.figure({ plate: PLATE, caption: "The same records as the map, one row each.", body: tables, id: "ov-list-figure" }));

    // Ask next. Drawdown's address comes from the plate index (drawdown/index.html).
    slot("next").replaceWith(atlas.askNext([
      // The lowest rivers are on this tab, under the map; the full list of the gages in the lowest class is not.
      { question: "Which streamgages are much below normal?", plate: plateOf("streamflow"), href: "#/streamflow?condition=Much+below+normal" },
      { question: "Is the drought spreading or easing?", plate: plateOf("drought") },
      { question: "How full are the lakes?", plate: plateOf("lakes") },
      { question: "How far could one pumping well lower the water nearby?", plate: 8 },
    ]));

    for (const button of container.querySelectorAll(".ov-show")) {
      button.addEventListener("click", (event) => showFromList(button, event));
    }
    // The key keeps the shape of its first layer while the counts load.
    fillKey(first, undefined);
  }

  // ---- The map ---------------------------------------------------------------------------

  // Map "panes" decide what is drawn over what, from the bottom: county
  // fills, rivers, the pale veil over the neighboring states, Missouri's
  // line, the readings' symbols (Leaflet's own marker pane, 600), the town
  // names (basemap.js, 620, so symbols never hide a city's name), the
  // river names, and the big-river readings on top, as on a printed map.
  // Tooltips (650) and popups (700) stay above all. The town names sit
  // above the veil on purpose: St. Louis and Kansas City are written
  // partly over the neighboring states.
  const PANES = { "ov-areas": 380, "ov-rivers": 390, "ov-mask": 395, "ov-outline": 398, "ov-river-names": 640, "at-labels": 645 };

  /* Make the plate's map: its panes, its view of the whole state, its frame and its controls. */
  function buildMap() {
    const el = $("ov-map");
    // Quarter zoom steps, so the state can fill the frame at any screen size.
    // Town names are drawn above the symbols (basemap.js), so a crowd of
    // gages never hides "Kansas City" or "St. Louis".
    const map = Hub.makeMap(el, { zoomSnap: 0.25, zoomDelta: 0.5, minZoom: 5.5, maxZoom: 14, basemapLabelsAbove: true });
    state.map = map;
    state.mapWidth = map.getSize().x;
    map.on("resize", (event) => { state.mapWidth = event.newSize.x; });
    for (const [name, z] of Object.entries(PANES)) {
      // mapLabel (components.js) uses the "at-labels" pane when it exists;
      // made here, it sits above the river names.
      const pane = map.getPane(name) || map.createPane(name);
      pane.style.zIndex = String(z);
      if (name !== "ov-areas") pane.style.pointerEvents = "none";
    }
    el.setAttribute("role", "region");
    el.setAttribute("aria-roledescription", "map");
    // Fit the whole state, and after that keep the visitor's own view when
    // the tab is hidden or the window resized (HubUI.keepView).
    state.view = ui.keepView(map, { padding: [12, 12], onResize: () => { state.ticks.draw(); placeCallouts(); } });
    // The atlas's linework round the map: neat line, degree ticks and
    // figures, and engraved crosses under the data (HubUI.frameTicks).
    state.ticks = ui.frameTicks(map, $("ov-ticks"));

    map.on("zoomend", restyleRivers);
    // Symbols change size with the zoom and are spread apart where they crowd.
    map.on("zoomend", () => { const d = state.drawn.get(state.shown); if (d && d.arrange) d.arrange(); });
    // River names are measured after the map has redrawn their paths for
    // the new zoom (on the next frame), not before.
    map.on("zoomend moveend resize", () => window.requestAnimationFrame(placeRiverNames));
    // The callouts keep their distance from their gages at every zoom, and
    // come and go with their gages when the map moves.
    map.on("moveend", placeCallouts);

    drawStateLine();
    drawRivers();
    fillCredit();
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

  /* Who publishes the rivers and the state and county lines (from each
     file's metadata), and the background map, for Figure 1's caption. */
  async function fillCredit() {
    const [rivers, outline, counties] = await Promise.all([ui.load("rivers.geojson"), ui.load("missouri_outline.geojson"), shapeFile()]);
    const parts = [];
    if (rivers) parts.push(`Rivers: ${ui.fileSource(rivers) || NA}`);
    const lines = ui.fileSource(outline) || ui.fileSource(counties);
    if (lines) parts.push(`${outline ? "State and county" : "County"} lines: ${lines}`);
    parts.push("Background map: © OpenStreetMap contributors");
    state.credit = `${parts.join(". ")}.`;
    fillMapCaption();
  }
  /* Draw the county lines and Missouri's outline on the map. */
  async function drawStateLineNow() {
    const [outline, shapes] = await Promise.all([ui.load("missouri_outline.geojson"), shapeFile()]);
    const map = state.map;
    if (shapes && Array.isArray(shapes.features)) {
      state.countyLines = L.geoJSON(shapes, {
        pane: "ov-areas", interactive: false,
        style: { color: "#AEB6AE", weight: 0.6, opacity: 0.9, fill: false },
      });
      // The drought fill draws its own county lines.
      if (state.shown !== "drought") state.countyLines.addTo(map);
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
    L.polygon([world, ...rings], { pane: "ov-mask", stroke: false, fillColor: ui.token("land-outside", "#E4E8EC"), fillOpacity: 0.66, interactive: false }).addTo(map);
    // The line itself: navy, on a white edge so it reads over any color.
    L.geoJSON(outline, { pane: "ov-outline", interactive: false, style: { color: "#FFFFFF", weight: 5, opacity: 0.9, fill: false } }).addTo(map);
    L.geoJSON(outline, { pane: "ov-outline", interactive: false, style: { color: ui.token("navy"), weight: 1.75, opacity: 1, fill: false } }).addTo(map);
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
        style: { color: ui.token("water", "#2F7FC1"), weight: riverWeight(order, zoom), opacity: order >= 7 ? 1 : 0.9, lineCap: "round", lineJoin: "round" },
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
    The plate's one moving moment: the first time the map is drawn, the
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
    screen to hold them, or when they would overlap a bigger river's name
    or a big-river reading.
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

  /* The big-river readings' boxes on screen, so river names keep clear of them. */
  function calloutBoxes() {
    const boxes = [];
    for (const marker of state.callouts) {
      const label = marker.getElement() && marker.getElement().querySelector(".at-maplabel");
      if (label) boxes.push(label.getBoundingClientRect());
    }
    return boxes;
  }

  /* Show each name that fits its river and does not overlap a bigger river's
     name or a big-river reading. */
  function placeRiverNames() {
    if (!state.map) return;
    const placed = [];
    const overlaps = (a, b) => a.x < b.x + b.width + 6 && b.x < a.x + a.width + 6 && a.y < b.y + b.height + 2 && b.y < a.y + a.height + 2;
    const boxes = calloutBoxes();
    for (const item of riverNames) {
      item.text.style.display = "";
      const room = item.path.getTotalLength ? item.path.getTotalLength() : 0;
      const need = item.text.getComputedTextLength ? item.text.getComputedTextLength() : Infinity;
      // Below zoom 6.5 (a phone's statewide map) the names would crowd the symbols.
      let show = state.map.getZoom() >= 6.5 && room > need * 1.15;
      if (show) {
        const box = item.text.getBBox();
        show = !placed.some((other) => overlaps(box, other));
        // The readings' boxes are measured on screen, so this name is too.
        if (show && boxes.length) {
          const onScreen = item.text.getBoundingClientRect();
          show = !boxes.some((b) => onScreen.left < b.right + 4 && b.left < onScreen.right + 4 && onScreen.top < b.bottom + 2 && b.top < onScreen.bottom + 2);
        }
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

  // ---- The big-river readings on the map -----------------------------------------------------
  /*
    On the streamflow layer, three big-river gages carry their readings in
    ruled boxes, each with a hairline leader to a ring round its gage
    (HubUI.mapLabel, kind "callout"). Where each box sits follows the
    approved plate: Kansas City's above and to the left (over Kansas),
    Hermann's above and to the right, St. Louis's below and to the right
    (both over Illinois, where the map draws no Missouri gages). The
    distances are the plate's, scaled to the map's size on screen (from
    how far apart Kansas City and St. Louis are drawn), and each box is
    kept inside the map and clear of its corner controls. They are set
    again after a move, a zoom or a resize; a gage outside the part of the
    map shown has none. Phones (a map under 560 pixels wide)
    get none: the boxes would cover the state.
  */
  const CALLOUT_PLACE = {
    // Box corner from the gage, in pixels on the approved plate: x is the
    // box's left edge (or, with fromRight, its right edge), y its top.
    "USGS-06893000": { x: -66, y: -66, fromRight: true },
    "USGS-06934500": { x: 165, y: -126 },
    "USGS-07010000": { x: 62, y: 52 },
  };
  // Kansas City to St. Louis, in pixels across, on the approved plate.
  const PLATE_SPAN = 358;
  const CALLOUT_RING = 10;

  /* Remove the readings from the map. */
  function clearCallouts() {
    for (const marker of state.callouts) marker.remove();
    state.callouts = [];
  }

  /* A reading's two lines: "Missouri River at Kansas City" and "33,900 cfs, normal". */
  function calloutText(g) {
    const r = g.record;
    const flow = ui.isMissing(r.flow_cfs) ? `flow ${NA}` : `${ui.number(r.flow_cfs)} cfs`;
    const cls = flowClass(r).name;
    return { text: g.name, sub: `${flow}, ${cls === "Not ranked" ? "not ranked" : cls.toLowerCase()}` };
  }

  /* The size a callout box will have on screen, measured from a hidden copy. */
  function measureCallout(lines) {
    const probe = document.createElement("span");
    probe.className = "at-maplabel at-maplabel--callout";
    probe.style.cssText = "left:0;top:0;visibility:hidden";
    probe.innerHTML = `<span class="at-maplabel__name">${esc(lines.text)}</span><span class="at-maplabel__sub">${esc(lines.sub)}</span>`;
    state.map.getContainer().appendChild(probe);
    const box = probe.getBoundingClientRect();
    probe.remove();
    return { w: box.width, h: box.height };
  }

  let calloutToken = 0;
  /* Set (or set again) the readings for the map's size and zoom. */
  async function placeCallouts() {
    const token = ++calloutToken;
    clearCallouts();
    const map = state.map;
    const data = state.data.get("streamflow");
    if (!map || state.shown !== "streamflow" || !data) return;
    const el = map.getContainer();
    const W = el.clientWidth;
    const H = el.clientHeight;
    if (W < 560 || !H) return;
    // The boxes are measured in the plate's own font.
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    if (token !== calloutToken || state.shown !== "streamflow") return;
    const readings = bigRiverReadings(data.records);
    const at = (r) => map.latLngToContainerPoint([r.lat, r.lon]);
    const kc = readings.find((g) => g.record.id === BIG_RIVER_GAGES[0]);
    const stl = readings.find((g) => g.record.id === BIG_RIVER_GAGES[2]);
    const scale = kc && stl ? Math.max(0.6, Math.min(1.6, Math.abs(at(stl.record).x - at(kc.record).x) / PLATE_SPAN)) : 1;
    const margin = 12;
    // Room kept clear: the zoom buttons at the top left (about 50 by 90
    // pixels) and the scale and credit along the bottom.
    const topLeft = { w: 56, h: 92 };
    const bottom = 64;
    // Every gage on the map, on screen, so that no box hides one, and the
    // boxes already set, so that no two boxes touch.
    const gages = data.records.filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lon)).map(at);
    const half = symbolSize() / 2 + 3;
    const placed = [];
    const covers = (b) => gages.some((s) => s.x > b.x - half && s.x < b.x + b.w + half && s.y > b.y - half && s.y < b.y + b.h + half) ||
      placed.some((o) => b.x < o.x + o.w + 8 && o.x < b.x + b.w + 8 && b.y < o.y + o.h + 8 && o.y < b.y + b.h + 8);
    /* A box with its corner near (x, y), kept inside the map and off the controls. */
    const fit = (x, y, size) => {
      let bx = Math.max(margin, Math.min(W - margin - size.w, x));
      let by = Math.max(margin, Math.min(H - bottom - size.h, y));
      if (bx < topLeft.w && by < topLeft.h) by = topLeft.h;
      return { x: bx, y: by, w: size.w, h: size.h };
    };
    for (const g of readings) {
      const place = CALLOUT_PLACE[g.record.id];
      const lines = calloutText(g);
      const size = measureCallout(lines);
      const p = at(g.record);
      // No box for a gage outside the part of the map shown: pinned to the
      // map's edge, its reading would seem to belong to another place.
      if (p.x < 0 || p.y < 0 || p.x > W || p.y > H) continue;
      const x0 = p.x + place.x * scale - (place.fromRight ? size.w : 0);
      const y0 = p.y + place.y * scale;
      // The plate's place first; if that box would hide a gage or touch
      // another box, the nearest free place a few steps (12 pixels each)
      // farther from Missouri or up or down, the way a printed map nudges
      // a callout clear of its neighbors.
      const away = place.fromRight ? -1 : 1;
      const tries = [];
      for (let i = 0; i <= 4; i += 1) for (let j = -8; j <= 8; j += 1) tries.push([away * 12 * i, 12 * j]);
      tries.sort((a, b) => Math.abs(a[0]) + Math.abs(a[1]) - (Math.abs(b[0]) + Math.abs(b[1])));
      const box = tries.map(([dx, dy]) => fit(x0 + dx, y0 + dy, size)).find((b) => !covers(b)) || fit(x0, y0, size);
      placed.push(box);
      const { x, y } = box;
      // mapLabel sets a box "right" of its point by 8 pixels plus dx,
      // centered on dy; this turns the box's corner into those.
      const marker = ui.mapLabel(map, [g.record.lat, g.record.lon], {
        text: lines.text, sub: lines.sub, kind: "callout", side: "right",
        dx: Math.round(x - p.x - 8), dy: Math.round(y - p.y + size.h / 2), ring: CALLOUT_RING,
        onSelect: () => openGage(g.record.id),
      });
      state.callouts.push(marker);
    }
    window.requestAnimationFrame(placeRiverNames);
  }

  /* A click on a river's box opens its own gage's card, as a click on the gage's symbol does. */
  function openGage(id) {
    selectRecord("streamflow", id, "map");
    state.drawn.get("streamflow").open(id);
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

  /* The card as an element; for the record chosen in the list it also has "Back to the list". */
  function popupCard(layer, r) {
    const card = atlas.el("div");
    card.innerHTML = popupHtml(layer, r);
    const from = state.fromList;
    if (from && from.layer === layer.id && from.id === String(layer.id_(r))) {
      const back = atlas.el("button", { type: "button", class: "link-button ov-pop__back" }, "Back to the list");
      back.addEventListener("click", backToList);
      card.querySelector(".ov-pop__link").append(back);
    }
    return card;
  }

  // The map never pans to show a card (a click never moves the map): the card
  // finds its own place inside the frame (keepCardInside, js/mapview.js). Wide enough
  // for both links to share a line, or for the layer's longest fact (cardWidth).
  const popupOptions = (layer) => ({ autoPan: false, maxWidth: 304, minWidth: layer.cardWidth || 256 });
  // The name shown while the pointer is over a record.
  const HOVER = { direction: "top", className: "ov-hover", opacity: 1 };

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
        iconSize: [px, px], iconAnchor: [px / 2 - dx, px / 2 - dy], popupAnchor: [dx, dy - px / 2], tooltipAnchor: [dx, dy - px / 2],
      });
    };
    const startSize = symbolSize();
    for (const r of data.records) {
      if (!Number.isFinite(r.lat) || !Number.isFinite(r.lon)) continue;
      const id = String(layer.id_(r));
      const entry = { record: r, offset: [0, 0], size: startSize };
      entry.marker = L.marker([r.lat, r.lon], { icon: icon(entry, false), keyboard: false, riseOnHover: true });
      entry.marker.setZIndexOffset(layer.point.zIndex(r));
      entry.marker.bindTooltip(esc(layer.nameOf(r)), HOVER);
      entry.marker.bindPopup(() => popupCard(layer, r), popupOptions(layer));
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
      latlng: (id) => { const m = markers.get(String(id)); return m ? m.marker.getLatLng() : null; },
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
      // Closed first, so a card already open is written and placed anew.
      open(id) { const m = markers.get(String(id)); if (m) m.marker.closePopup().openPopup(); },
    };
  }

  /* Counties (drought): each county filled with its category's color and hatching. */
  function drawCounties(layer, data) {
    const byId = new Map(data.records.map((r) => [String(r.id), r]));
    const shapes = new Map();
    const style = (r, on) => ({
      fillColor: droughtFill(r ? r.dm_class : null), fillOpacity: 0.9,
      color: on ? ui.token("navy") : "#7C8794", weight: on ? 3.5 : 0.7, opacity: 1,
    });
    const group = L.geoJSON((data.shapes && data.shapes.features) ? data.shapes : { type: "FeatureCollection", features: [] }, {
      pane: "ov-areas",
      style: (f) => style(byId.get(String(f.properties.geoid)), false),
      onEachFeature: (f, shape) => {
        const id = String(f.properties.geoid);
        const r = byId.get(id) || { id, name: f.properties.name, dm_class: null };
        shapes.set(id, { shape, record: r });
        // The county's name follows the pointer while it is over the county.
        shape.bindTooltip(esc(r.name || id), { ...HOVER, sticky: true, offset: [0, -10] });
        shape.bindPopup(() => popupCard(layer, r), popupOptions(layer));
        shape.on("click", () => selectRecord(layer.id, id, "map"));
      },
    });
    let current = null;
    return {
      group,
      has: (id) => shapes.has(String(id)),
      latlng: (id) => { const s = shapes.get(String(id)); return s ? s.shape.getBounds().getCenter() : null; },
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
        if (s) s.shape.closePopup().openPopup(s.shape.getBounds().getCenter());
      },
    };
  }

  // ---- Loading, showing and switching layers ------------------------------------------------

  /* Load one layer's data once (later calls share the same answer), find
     its data date (manifest.json first, else the file's own), and fill its
     line of "In this atlas". */
  function loadLayer(layer) {
    if (!state.loading.has(layer.id)) {
      const promise = layer.load().catch((error) => { console.info(`Overview: ${layer.id} not available (${error.message})`); return null; })
        .then(async (data) => {
          const fromManifest = await atlas.dataDate(layer.dataset);
          state.dates.set(layer.id, fromManifest || (data && data.date) || null);
          state.data.set(layer.id, data);
          if (!data || data.partial) state.loading.delete(layer.id); // so the next ask gets it again
          steadily(() => fillContents(layer, data));
          if (layer.id === "streamflow") fillLowest(data);
          return data;
        });
      state.loading.set(layer.id, promise);
    }
    return state.loading.get(layer.id);
  }

  /* The visitor is back on the tab: ask once more for the layers that did not load the last time. */
  function loadAgain() {
    for (const layer of LAYERS) {
      if (state.loading.has(layer.id)) continue; // here, or on its way
      loadLayer(layer).then((data) => { if (data && state.shown === layer.id) fillLayer(layer, data); });
    }
  }

  /* One tab's line in "In this atlas": its date and headline (or "not available"). */
  function fillLine(id, date, text) {
    const line = $(`ov-line-${id}`);
    const when = $(`ov-date-${id}`);
    if (line) line.textContent = text;
    if (when) when.innerHTML = ui.isMissing(date) ? `<span class="na">date ${NA}</span>` : dateHtml(date);
  }

  /* The lines of the plates that read this layer's data. */
  function fillContents(layer, data) {
    const date = state.dates.get(layer.id);
    for (const item of CONTENTS) {
      if (item.layer === layer.id) fillLine(item.view, date, data ? layer.headline(data) : `${layer.name} readings ${NA} right now`);
      if (item.from === layer.id) fillLine(item.view, data ? item.date(data) : null, data ? item.line(data) : `Lake group readings ${NA} right now`);
    }
  }

  /* Mark the shown layer in the sentence's blank and in "In this atlas". */
  function markShown(layer) {
    if (state.blank && state.blank.value !== layer.id) {
      state.blank.value = layer.id;
      // The blank sizes itself to its words when it changes; its own
      // handler then finds the layer already shown and does nothing more.
      state.blank.dispatchEvent(new Event("change"));
    }
    for (const item of state.container.querySelectorAll(".ov-plate[data-layer]")) {
      const on = item.dataset.layer === layer.id;
      item.classList.toggle("is-on", on);
      const button = item.querySelector(".ov-show");
      button.setAttribute("aria-pressed", String(on));
      button.querySelector(".ov-show__words").textContent = on ? "On the map" : "Show on map";
    }
  }

  /*
    "Show on map" in the rail's list: shows the layer, and the map itself when
    less than two thirds of it is in the window. A second click in the same
    place must never open a tab, so either the button stays under the pointer
    (steadily, below) or, when the page goes to the map, no link is put there.
    A keyboard press leaves the page where it is, so the focus stays in sight.
  */
  async function showFromList(button, event) {
    const pressed = { button, top: button.getBoundingClientRect().top, held: true };
    state.pressed = pressed;
    const pointer = event.detail > 0 ? { x: event.clientX, y: event.clientY } : null;
    const mapIntoWindow = () => {
      if (!pointer) return;
      if (mapShareInWindow() < 2 / 3) {
        pressed.held = false;
        showMapFigure();
        // In a narrow window the map is now under the pointer: the second half of a double click must not zoom it.
        state.map.doubleClickZoom.disable();
        window.setTimeout(() => state.map.doubleClickZoom.enable(), 600);
      }
      if (!pressed.held) clearUnder(pointer);
    };
    // The key's title and the list change now; the answer and the key when the layer's file is in.
    const done = showLayer(button.dataset.layer, { fromVisitor: true });
    mapIntoWindow();
    const scrolledTo = window.scrollY;
    await done;
    if (state.pressed !== pressed) return; // another one was pressed meanwhile
    // Once more, unless the visitor scrolled while the file was loading: then the page is theirs.
    if (pressed.held ? isInPlace(pressed) : window.scrollY === scrolledTo) mapIntoWindow();
    state.pressed = null;
  }

  /* Whether the "Show on map" button just pressed is still where it was pressed. */
  const isInPlace = ({ button, top }) => Math.abs(button.getBoundingClientRect().top - top) < 2;

  /*
    Redraw a part of the page above the button just pressed, and scroll by as
    much as that moved it, so it stays under the pointer. Where the page is at
    its top and cannot scroll, the key keeps the room instead (until the next
    change of layer).
  */
  function steadily(redraw) {
    const pressed = state.pressed;
    const hold = pressed && pressed.held && isInPlace(pressed);
    redraw();
    if (!hold) return;
    const shift = () => pressed.button.getBoundingClientRect().top - pressed.top;
    window.scrollBy({ top: shift(), behavior: "instant" });
    const short = -shift();
    const key = state.container.querySelector(".ov-key");
    if (short >= 1) key.style.minHeight = `${key.offsetHeight + short}px`;
  }

  /* How much of the map is in the window: 0 to 1. */
  function mapShareInWindow() {
    const map = state.map.getContainer().getBoundingClientRect();
    return Math.max(0, Math.min(map.bottom, window.innerHeight) - Math.max(map.top, 0)) / map.height;
  }

  /* Scroll back a little (at most two lines of the list) if a link or button is now under the pointer. */
  function clearUnder({ x, y }) {
    for (let px = 0; px < 64; px += 8) {
      const under = document.elementFromPoint(x, y);
      if (!under || !under.closest("a, button, select")) return;
      window.scrollBy({ top: -8, behavior: "instant" });
    }
  }

  /* Switch the map (and the head, answer, key and list) to one layer. */
  async function showLayer(id, { fromVisitor = false } = {}) {
    const layer = layerById.get(id) || layerById.get(DEFAULT_LAYER);
    // Already shown (or on its way): nothing to do.
    if (state.shown === layer.id) return;
    const previous = state.shown;
    state.shown = layer.id;
    steadily(() => {
      markShown(layer);
      $("ov-key-title").textContent = layer.keyTitle;
      state.container.querySelector(".ov-key").style.minHeight = "";
    });
    for (const l of LAYERS) {
      const table = $(`ov-table-${l.id}`);
      if (table) table.hidden = l.id !== layer.id;
    }
    // Remember the layer in the address (no new Back-button step).
    if (fromVisitor) ui.setAddress("overview", layer.id === DEFAULT_LAYER ? {} : { layer: layer.id });

    if (previous && state.drawn.has(previous)) {
      state.map.closePopup();
      state.map.removeLayer(state.drawn.get(previous).group);
    }
    clearCallouts();
    if (state.countyLines) {
      // The drought fill draws its own county lines.
      if (layer.id === "drought") state.map.removeLayer(state.countyLines);
      else if (!state.map.hasLayer(state.countyLines)) state.countyLines.addTo(state.map);
    }
    state.selected = null;
    state.fromList = null;
    // Gray bars stand in for the date and numbers until this layer's data arrive.
    if (!state.loading.has(layer.id)) atlas.setDate(state.head, undefined);

    const data = await loadLayer(layer);
    if (state.shown !== layer.id) return; // the visitor already moved on
    fillLayer(layer, data);
    if (fromVisitor) Hub.announce(`The map shows ${layer.mapTitle}${data ? `: ${layer.headline(data)}, ${shortDate(state.dates.get(layer.id))}` : `, ${NA} right now`}.`);
  }

  /* The shown layer's data are in (null: not available): the words, the key, the map and the list. */
  function fillLayer(layer, data) {
    const date = state.dates.get(layer.id);
    steadily(() => {
      atlas.setDate(state.head, date || null);
      fillSentence(layer, date);
      fillAnswer(layer, data);
      fillKey(layer, data);
      fillMapCaption();
    });
    $("ov-list-title").textContent = data
      ? `${layer.name}: the map's ${allText(layer, data)}, as a list`
      : `${layer.name}: list ${NA}`;
    $("ov-more-link").textContent = data ? `Show all ${allText(layer, data)} as a list` : "Show the map's records as a list";
    state.map.getContainer().setAttribute("aria-label",
      `Map of Missouri: ${layer.mapTitle}. The same ${layer.noun.many} are in the key beside the map and in the list below it.`);

    if (data && !state.drawn.has(layer.id)) {
      state.drawn.set(layer.id, layer.point ? drawPoints(layer, data) : drawCounties(layer, data));
    }
    const drawn = data ? state.drawn.get(layer.id) : null;
    if (drawn && !state.map.hasLayer(drawn.group)) drawn.group.addTo(state.map);
    if (drawn && drawn.arrange) drawn.arrange();
    placeCallouts();
    fillTable(layer, data);
  }

  /* The sentence after the blank: what each symbol is and the date. */
  function fillSentence(layer, date) {
    const rest = $("ov-sentence-rest");
    if (!rest) return;
    const when = ui.isMissing(date)
      ? atlas.el("span", { class: "at-na" }, `a date ${NA}`)
      : atlas.el("time", { datetime: String(date).slice(0, 10) }, longDate(date));
    rest.replaceChildren(layer.sentence(), when, ".");
  }

  /* The rail's answer: the shown layer's finding, in a sentence or two. */
  function fillAnswer(layer, data) {
    const body = $("ov-answer-body");
    if (!data) {
      body.innerHTML = `<p class="at-answer">${esc(layer.name)} readings are ${NA} right now.</p><p>The data file could not be loaded or is not published yet. The other layers still work.</p>`;
      return;
    }
    const { lead, more } = layer.answer(data);
    body.innerHTML = `<p class="at-answer">${lead}</p>${more ? `<p>${more}</p>` : ""}`;
  }

  /* Figure 1's caption: what the shown layer draws, its date, how the map
     behaves, and who publishes the base layers. */
  function fillMapCaption() {
    if (!state.mapFigure || !state.shown) return;
    const layer = layerById.get(state.shown);
    const data = state.data.get(layer.id);
    const date = state.dates.get(layer.id);
    const what = data === undefined ? "Loading the map." : data === null ? `${layer.name} readings are ${NA} right now.` : layer.mapCaption(data, date);
    atlas.caption(state.mapFigure, `${what} Hover a ${layer.hoverWord} for its name; clicking opens its details and never moves the map. ${state.credit}`.trim());
  }

  /*
    The ruled key for the layer shown (HubAtlas.ruledKey): one row per
    class with its symbol, words, a share bar and its count; a total
    under a navy rule; the source and date under it. data undefined draws
    gray bars where the counts will be. Each bar is the class's share of
    all the records, doubled when no class holds more than half (so the
    bars are easier to compare); the caption says which.
  */
  function fillKey(layer, data) {
    const body = $("ov-key-body");
    if (data === null) {
      body.innerHTML = ui.emptyHtml(`${layer.name} readings are ${NA} right now.`, "The data file could not be loaded or is not published yet. Try again after the next data refresh; the other layers are unaffected.");
      return;
    }
    if (data === undefined) {
      const rows = (layer === drought ? 7 : 6);
      body.replaceChildren(atlas.ruledKey(Array.from({ length: rows }, (_, i) => ({ id: i, symbol: "", words: atlas.el("span", { class: "at-skeleton", style: "width:8em" }), count: undefined })),
        { title: "Loading the key", countLabel: layer.keyCount, total: { words: "Total", count: undefined }, bars: true }));
      return;
    }
    const items = layer.keyItems(data);
    const total = data.records.length;
    const most = Math.max(0, ...items.map((i) => i.count)) / Math.max(total, 1);
    const scale = most <= 0.5 ? 2 : 1;
    const many = layer.noun.many.replace(/^./, (c) => c.toUpperCase());
    const date = state.dates.get(layer.id) || data.date;
    const title = `${many} in each class, ${longDate(date)}. Each bar is the share of all ${count(total)}; ${scale === 2 ? "a full bar would be half" : "a full bar would be all of them"}.`;
    body.replaceChildren(atlas.ruledKey(items.map((item) => ({ ...item, share: total ? item.count / total : 0 })), {
      title, countLabel: layer.keyCount, total: { words: totalWords(data.flagged), count: total }, note: layer.keyNote(data), bars: { scale },
    }));
  }

  /*
    Figure 2: the Missouri streamgages at the 0th percentile for the
    date (the lowest rank), listed by name, counted from the data. It
    stays on streamflow whichever layer the map shows (its heading asks
    about rivers).
  */
  function fillLowest(data) {
    const body = $("ov-lowest-body");
    const fig = $("ov-lowest-figure");
    if (!body || !fig) return;
    const date = state.dates.get("streamflow");
    if (!data) {
      body.innerHTML = `<p class="ov-lowest__none">Streamflow readings are ${NA} right now.</p>`;
      atlas.caption(fig, `The Missouri streamgages at the 0th percentile for the date: ${NA} right now.`);
      return;
    }
    const lowest = data.records.filter((r) => r.percentile === 0).sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const gages = `${data.flagged ? "Missouri " : ""}${lowest.length === 1 ? "streamgage" : "streamgages"}`;
    const inWords = data.flagged ? "" : " in and near Missouri";
    const source = data.source || "U.S. Geological Survey";
    if (!lowest.length) {
      body.innerHTML = `<p class="ov-lowest__none">No ${data.flagged ? "Missouri " : ""}streamgage${inWords} is at the 0th percentile for ${esc(longDate(date))}.</p>`;
      atlas.caption(fig, `Streamgages${inWords} at the 0th percentile for the date, the lowest rank: none. Daily mean flow for ${longDate(date)}. Source: ${source}.`);
      return;
    }
    const ofOtherDay = (r) => !ui.isMissing(r.flow_date) && r.flow_date !== date;
    const rows = lowest.map((r) => {
      const c = flowClass(r);
      // A reading from another day than the caption's says so beside the name.
      const ownDay = !ofOtherDay(r) ? "" : ` <span class="ov-lowest__date">(${dateHtml(r.flow_date, ui.dateText(r.flow_date, { month: "short", day: "numeric" }))})</span>`;
      return `<tr>
        <th scope="row">${esc(r.name || r.id)}${ownDay}</th>
        <td><span class="hub-with-symbol">${ui.symbol(c.shape, c.color, { size: 16 })}${esc(c.name)}</span></td>
        <td class="num">${esc(ui.number(r.flow_cfs))}</td>
        <td>${esc(withoutState(r.county) || NA)}</td>
      </tr>`;
    }).join("");
    body.innerHTML = `<table class="at-table ov-lowest__table">
        <caption class="visually-hidden">${esc(`${count(lowest.length)} ${gages}${inWords} at the 0th percentile for ${shortDate(date)}`)}</caption>
        <thead><tr><th scope="col">Streamgage</th><th scope="col">Compared with normal</th><th scope="col" class="num">Flow, cfs</th><th scope="col">County</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>`;
    const the = lowest.length === 1 ? `The one ${gages}${inWords}` : `The ${count(lowest.length)} ${gages}${inWords}`;
    atlas.caption(fig, `${the} at the 0th percentile for the date, the lowest rank, listed by name. Daily mean flow for ${longDate(date)}${lowest.some(ofOtherDay) ? ", or for the day given beside the name" : ""}. Source: ${source}.`);
  }

  /* The list under the plate (built once per layer, the first time it is shown). */
  function fillTable(layer, data) {
    const box = $(`ov-table-${layer.id}`);
    const fig = $("ov-list-figure");
    if (fig) {
      atlas.caption(fig, data
        ? `Every ${layer.noun.one} on the map above, one row each, with its numbers, its date and a link to its own tab. Choose a row to mark it on the map and open its details.`
        : `The ${layer.noun.many} on the map: ${NA} right now.`);
    }
    if (!box || state.tables.has(layer.id)) return;
    if (!data) {
      box.innerHTML = ui.emptyHtml(`No ${layer.noun.many} to list.`, "The data file could not be loaded or is not published yet. The other layers still work.");
      return;
    }
    // A click no pointer made (Enter, Space, a screen reader) has detail 0.
    // Noted on the way down, before the table acts on the click.
    box.addEventListener("click", (event) => { state.byKeyboard = event.detail === 0; }, true);
    const table = ui.table(box, {
      id: `ov-list-${layer.id}`,
      caption: `${layer.name}: ${where(data.flagged)} ${layer.noun.many}`,
      noun: layer.noun,
      columns: layer.columns(),
      rowId: (r) => layer.id_(r),
      sort: layer.sort,
      onSelect: (id) => selectRecord(layer.id, id, "list"),
      selectText: "to find it on the map with its details",
      totalText: layer.totalText ? () => allText(layer, data) : undefined,
    });
    table.setRows(data.records);
    state.tables.set(layer.id, table);
  }

  /*
    Choose a record, from the map ("map") or the list ("list"). Both mark
    it in both places; from the list, the map also opens its details and
    a screen reader hears its summary. A mouse choice then brings the map
    into the window; a keyboard choice keeps the page and the focus in the
    list, and puts a link to the map right after the name. A click on the map
    never moves it.
  */
  function selectRecord(layerId, id, from) {
    const layer = layerById.get(layerId);
    const drawn = state.drawn.get(layerId);
    if (!layer || !drawn) return;
    state.selected = { layer: layerId, id: String(id) };
    drawn.select(id);
    const table = state.tables.get(layerId);
    if (table) table.select(id, { scroll: from === "map" });
    for (const link of state.container.querySelectorAll(".ov-see-map")) link.remove();
    if (from === "list") {
      const row = rowButton(layerId, id);
      state.fromList = { layer: layerId, id: String(id), top: row ? row.getBoundingClientRect().top : 0 };
      showCard(layerId, id);
      const data = state.data.get(layerId);
      const r = data && data.records.find((x) => String(layer.id_(x)) === String(id));
      if (r) Hub.announce(`${layer.nameOf(r)} shown on the map. ${spokenDetails(layer.details(r))}${state.byKeyboard ? " The next link goes to the map." : ""}`);
      if (state.byKeyboard && row) row.after(mapLink());
      else showMapFigure();
    }
  }

  /*
    Open a record's card for a choice made in the list. Only when the visitor
    has zoomed in or moved the map, and the record is outside the part shown,
    does the map move to it (without animation).
  */
  function showCard(layerId, id) {
    const drawn = state.drawn.get(layerId);
    const ll = drawn.latlng(id);
    if (ll && !state.map.getBounds().contains(ll)) state.map.panTo(ll, { animate: false });
    drawn.open(id);
  }

  /* A record's status, facts and dates as one line of words, for screen readers. */
  function spokenDetails(details) {
    const status = details.status.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    const facts = details.facts.map(([label, text, date]) => `${label}: ${text}${date ? `, ${shortDate(date)}` : ""}`);
    return `${[status, ...facts, ...(details.date ? [`Date: ${shortDate(details.date)}`] : [])].join(". ")}.`;
  }

  /* A record's name button in its layer's list, or null. */
  const rowButton = (layerId, id) => $(`ov-table-${layerId}`).querySelector(`.hub-row-button[data-id="${CSS.escape(String(id))}"]`);

  /* Bring the map's figure to the top of the window, at once. The page moves; the map keeps its view. */
  function showMapFigure() {
    state.mapFigure.scrollIntoView({ block: "start", behavior: "instant" });
  }

  /* "See it on the map": goes to the chosen record's card, whose "Back to the list" returns. */
  function mapLink() {
    const from = state.fromList;
    const link = atlas.el("a", { class: "ov-see-map", href: "#ov-map-figure" }, "See it on the map");
    link.addEventListener("click", (event) => {
      event.preventDefault();
      showMapFigure();
      // Opened again: the card may have been closed since the choice, or the map moved.
      state.fromList = from;
      showCard(from.layer, from.id);
      const back = state.mapFigure.querySelector(".ov-pop__back");
      if (back) back.focus({ preventScroll: true });
    });
    return link;
  }

  /* Return to the row chosen in the list, at the height in the window where it was chosen. */
  function backToList() {
    const from = state.fromList;
    const row = from && rowButton(from.layer, from.id);
    if (!row) return;
    row.scrollIntoView({ block: "nearest", behavior: "instant" }); // the list's own scroll box, if it has moved
    window.scrollBy({ top: row.getBoundingClientRect().top - from.top, behavior: "instant" });
    row.focus({ preventScroll: true });
  }

  // ---- The view ------------------------------------------------------------------------------

  /* The layer named in the address (#/overview?layer=...), or the default one. */
  function layerFromParams(params) {
    const id = ui.param(params, "layer");
    return layerById.has(id) ? id : DEFAULT_LAYER;
  }

  /* Write the layer shown in the address, and mark this step of the browser's history as one that says it. */
  function markAddress() {
    ui.setAddress("overview", state.shown === DEFAULT_LAYER ? {} : { layer: state.shown });
    window.history.replaceState({ ...window.history.state, overview: true }, "");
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
      // Every layer loads now (they are small files), so every line of
      // "In this atlas" fills in; only the shown layer is drawn.
      for (const layer of LAYERS) loadLayer(layer);
      const drawn = showLayer(layerFromParams(params));
      markAddress();
      return drawn;
    },
    update(params) {
      // The tab's own link names no layer: the one last shown stays. Back and Forward come to an address marked below,
      // where no name means the default layer.
      const named = layerById.has(ui.param(params, "layer")), marked = Boolean(window.history.state && window.history.state.overview);
      showLayer(named || marked ? layerFromParams(params) : state.shown);
      markAddress();
      loadAgain();
    },
    shown() {
      loadAgain();
      if (state.view) state.view.restore();
      if (state.ticks) state.ticks.draw();
      placeCallouts();
    },
  };
})();
