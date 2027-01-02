/*
  Groundwater (#/groundwater).

  The latest water level in each groundwater observation well in and near
  Missouri, and whether it has been rising or falling, set as a plate of
  the State water atlas (V2): the plate head, Figure 1 (the map) with
  the table figure under it, the rail beside them, then the notes and
  the plate's foot.
  components.js (explorer) draws the frame of the plate; this file gives
  it the groundwater parts:
    - Head: "Groundwater at 427 observation wells, December
      29, 2026" (the count and the date come from obs_wells.geojson),
      and the editable sentence "Showing observation
      wells with [any 30-day trend] in [every aquifer] and [every county]."
      Each underlined blank is a real drop-down, and its choices say how
      many wells each has.
    - Map (Figure 1): one arrow per well: up for rising, down for
      falling, a flat bar for steady, a small gray dot when its readings
      are too few or too old to tell (last read more than a week before the
      newest). The colors repeat this; the key counts
      the wells in each trend. Hover a well for its name; clicking chooses
      it and never moves or zooms the map.
    - Over the map: the search box, the count and "Clear filters", in one
      row under the sentence.
    - Rail, beside the map: the chosen well first (a figure with its depth
      to water at six readings, a year ago to the latest; its facts; and a
      figure of its past year when that file is published), then the answer
      (the 30-day trend at the wells inside Missouri, and how their levels
      compare with past years), the key and "Ask next".
    - Table figure (under the map as V2 sets it; under the rail at 1100 px
      and less): the same wells, sortable, with depth to water and the
      lookbacks (each lookback's date is in its column header), with the CSV.
  Every observation well in the file is shown and listed, including the
  wells whose long records Drawdown, a draft, reads for its
  drought water levels; the notes say so.

  Depth to water is measured down from the land surface, so a LARGER depth
  means LOWER water. The ruler's and the chart's scales are flipped so
  that up means higher water, and each says so. A flowing well has water
  above the land surface (a negative depth); it reads "ft above land
  surface" everywhere, never as a negative number.
  A link such as #/groundwater?id=<well id> opens the plate with that well chosen.

  The look-back ruler, the sentence's blanks and the table under the map
  come from window.HubPlateParts, defined in streamflow.js (loaded before
  this file).

  Data: obs_wells.geojson (see docs/DATA_CONTRACT.md). The chart reads
  history/wells/<id>.json, which only the published site has.
  Styles: css/plates/groundwater.css (scoped to .view--groundwater); the
  parts shared with Streamflow are styled in css/plates/streamflow.css.
*/
"use strict";

(function () {
  const ui = window.HubUI;
  const atlas = window.HubAtlas;
  // The parts Streamflow and Groundwater share, defined by streamflow.js, which
  // index.html loads just before this file.
  const parts = window.HubPlateParts;
  const esc = (text) => escapeHtml(text);
  const SOURCE = "U.S. Geological Survey and Missouri Geological Survey";
  let explorer = null;
  let dataDate = null; // the well file's data date: lookback dates count back from it
  let plateNo = 5; // read from the plate index when the plate is mounted

  const HELP = "Depth to water is measured down from the land surface: a larger number means lower water. A well is rising or falling when its level moved 0.1 ft or more in 30 days.";
  const NEWEST = "Newest water level readings";
  const DEPTH_CSV = "ft below land surface; negative means above";

  /* [lat, lon] of a record with GeoJSON [lon, lat] coordinates, or null. */
  const latlngOfRecord = (r) => (r && Array.isArray(r.coords) ? [r.coords[1], r.coords[0]] : null);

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

  /* A depth under a title that already says "below land surface": "11.77",
     or "18.19 above" for a flowing well. */
  function depthShort(v) {
    if (ui.isMissing(v)) return ui.NA;
    return v < 0 ? `${ui.number(Math.abs(v), 2)} above` : ui.number(v, 2);
  }

  /* A depth in a table, whose header already says "ft below land surface":
     the plain number, or the same words as depthText for a flowing well. */
  function depthCell(v) {
    if (ui.isMissing(v)) return ui.NA;
    return v < 0 ? depthText(v) : ui.number(v, 2);
  }

  /* A figure on the ruler's depth scale: "12 ft", or "5 ft above" above the ground. */
  function depthTick(v) {
    const abs = Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 2 });
    return v < 0 ? `${abs} ft above` : `${abs} ft`;
  }

  /* "+1.01 ft (water rose)"; a change that rounds to zero has no sign or word.
     A positive change_30d_ft means the water rose (see the column header). */
  function changeText(v) {
    if (ui.isMissing(v)) return ui.NA;
    const rounded = Number(v.toFixed(2));
    return `${ui.signed(v, 2, "ft")}${rounded > 0 ? " (water rose)" : rounded < 0 ? " (water fell)" : ""}`;
  }

  /* The card's words for the 30-day trend: "Rising: +1.01 ft in 30 days.", and for a well with an old reading the change
     up to its day, "Fell 0.97 ft in the 30 days to Jul 10, 2026." */
  function trendWords(r) {
    const old = r.old_change_ft;
    if (!ui.isMissing(old)) {
      const moved = Math.abs(old) < 0.1 ? "Moved less than 0.1 ft" : `${old > 0 ? "Rose" : "Fell"} ${ui.number(Math.abs(old), 2)} ft`;
      return `${moved} in the 30 days to ${ui.dateText(r.level_date)}.`;
    }
    const t = ui.trendScale.of(r.trend);
    if (t.name === ui.NO_TREND_LABEL) return "No 30-day trend: no reading from about 30 days earlier.";
    return `${t.name}: ${ui.isMissing(r.change_30d_ft) ? t.meaning : `${ui.signed(r.change_30d_ft, 2, "ft")} in 30 days`}.`;
  }

  /* How high the water is: 0 for much below normal to 4 for much above, or null with no rank. */
  const levelRank = (r) => {
    const i = ui.flowScale.classes.findIndex((c) => c.name === r.percentile_class);
    return i < 0 ? null : i;
  };

  // The key's classes: rising, steady, falling, then no trend.
  // Short ranges, so every row of the key is one line of name and one of range.
  const KEY_RANGES = { Rising: "up 0.1 ft or more", Steady: "moved less than 0.1 ft", Falling: "down 0.1 ft or more", [ui.NO_TREND_LABEL]: "too few recent readings" };
  const KEY_CLASSES = ui.trendScale.trends.map((t) => ({
    id: t.name, symbol: ui.symbol(t.shape, t.color, { size: 18 }),
    name: t.name,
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
      { key: "percentile_class", label: "Compared with past years", type: "text", value: levelRank, text: (r) => (ui.isMissing(r.percentile_class) ? ui.NA : r.percentile_class) },
      { key: "percentile", label: "Percentile (low means deeper)", type: "number", csvOnly: true },
      ...ui.LOOKBACKS.map((lb) => ({
        key: `lb_${lb.key}`, label: ui.lookbackHeader(lb, date, "ft"), type: "number", text: (r) => depthCell(r[`lb_${lb.key}`]),
        csvLabel: `Depth to water, ${lb.label} (${ui.lookbackDate(date, lb) || "date not available"}) (${DEPTH_CSV})`,
      })),
      { key: "county", label: "County", type: "text" },
      { key: "aquifer", label: "Aquifer", type: "text", className: "gw-aquifer" },
      { key: "data_status", label: "Status", type: "text", html: (r) => ui.statusHtml(r.data_status) },
      { key: "id", label: "Well ID", type: "text" },
    ];
  }

  // ---- The chosen well -------------------------------------------------------------------------

  /* The chosen well's card, as a numbered figure in the rail: its 30-day
     trend and how its level compares with past years, the latest depth to
     water in large figures, and the look-back ruler (scale flipped: up is
     higher water). A well with fewer than two of the six readings, or last
     read more than a week before the newest readings, gets no ruler; the card
     says so instead. Returns { figure, note }, as
     streamflow.js's does: the caption is short, and the note, set after the
     facts, says the rest. */
  function chosenFigure(r) {
    const t = ui.trendScale.of(r.trend);
    const compared = ui.isMissing(r.percentile_class)
      ? `Compared with past years: ${ui.NA}. A rank needs 10 years of daily readings.`
      : `Compared with past years: ${r.percentile_class}, ${ui.rankWords(r.percentile)} (low means deeper).`;
    const card = atlas.el("div", { class: "pp-card" });
    const top = card.appendChild(atlas.el("div", { class: "pp-card__top" }));
    const say = top.appendChild(atlas.el("p", { class: "pp-card__words hub-with-symbol" }));
    say.innerHTML = `${ui.symbol(t.shape, t.color, { size: 16 })}<span>${esc(trendWords(r))}</span>`;
    const big = top.appendChild(atlas.el("p", { class: "pp-card__big" }));
    if (ui.isMissing(r.level_ft)) {
      big.append(atlas.el("span", { class: "at-na" }, ui.NA), atlas.el("small", {}, "latest depth to water"));
    } else {
      big.append(`${ui.number(Math.abs(r.level_ft), 2)} ft`, atlas.el("small", {}, `${r.level_ft < 0 ? "above" : "below"} land surface`), atlas.el("small", {}, parts.readingDay(r.level_date, dataDate)));
    }
    // Across the card, under both: beside the large figures it took twice the lines.
    card.appendChild(atlas.el("p", { class: "pp-card__words gw-compared" }, compared));
    const stops = parts.lookbackStops(r, dataDate, { value: r.level_ft, date: r.level_date });
    // The figure puts the latest reading last, so it is drawn only when that is the newest of the six.
    const current = ui.readLately(r.level_date, dataDate);
    const drawn = current && parts.readingsIn(stops) >= 2;
    // At a flowing well every reading is above the land surface: the ruler
    // then reads in feet above it, so its figures need no "above" each.
    const allAbove = drawn && stops.every((stop) => stop.value === null || stop.value < 0);
    const height = (v) => Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 2 });
    if (drawn) {
      card.appendChild(parts.lookbackRuler(stops, {
        label: "Depth to water at this well",
        valueText: allAbove ? (v) => ui.number(Math.abs(v), 2) : depthShort,
        spokenText: depthText,
        tickText: allAbove ? (v) => `${height(v)} ft` : depthTick,
        invert: true,
      }));
    } else {
      // A look-back can be the latest reading itself: then the table has nothing more to show.
      const earlier = stops.slice(0, -1).map((stop) => stop.value).filter((v) => v !== null);
      const words = earlier.some((v) => v !== r.level_ft)
        ? "Its look-back readings are in the table."
        : `${earlier.length ? "The table has no other level for this well back to a year ago." : `Readings back to a year ago: ${ui.NA} for this well.`} Many wells are measured by hand only once or twice a year.`;
      card.appendChild(atlas.el("p", { class: "pp-card__none" }, `${current || ui.isMissing(r.level_date) ? "" : `Last read ${ui.dateText(r.level_date)}. `}${words}`));
    }
    return {
      figure: atlas.figure({
        plate: plateNo,
        title: !drawn ? "Depth to water, latest reading."
          : allAbove ? "Height (ft); up is higher water."
            : "Depth (ft); up is higher water.",
        body: card,
      }),
      note: parts.figureNote([
        allAbove && "This is a flowing well: its water stands above the land surface. The figure shows how high, in feet.",
        drawn && !allAbove && "The figure shows depth to water in feet below land surface. Its scale is flipped, because a larger depth is lower water.",
        drawn && "The six readings run from a year ago to the latest, evenly spaced, not to a time scale.",
        drawn && !dataDate && "Dates not available.",
        `Source: ${SOURCE}.`,
      ]),
    };
  }

  /* "11.77 ft below land surface on Dec 31, 2026", or "not available". */
  const depthOn = (r) => (ui.isMissing(r.level_ft) ? ui.NA : `${depthText(r.level_ft)} on ${ui.dateText(r.level_date)}`);

  /* Fill the chosen well's details: the card with its look-back ruler, its
     facts (what the card does not say first, what it does say last), the
     card's note and the chart of its past year. */
  function details(r, body, stillWanted) {
    const card = chosenFigure(r);
    body.replaceChildren(card.figure);
    const rest = atlas.el("div", { class: "pp-facts" });
    rest.innerHTML = ui.facts([
      ["Well ID", r.id],
      ["County", r.county],
      ["Aquifer", r.aquifer],
      ["River basin", r.river_basin],
      ["Data status", null, ui.statusHtml(r.data_status)],
      ["Depth to water", depthOn(r)],
      ["30-day change in water level", ui.isMissing(r.old_change_ft) ? changeText(r.change_30d_ft) : `${changeText(r.old_change_ft)}, to ${ui.dateText(r.level_date)}`],
    ]);
    body.append(rest, card.note, parts.historyFigure({
      plate: plateNo,
      path: `history/wells/${encodeURIComponent(r.id)}.json`,
      title: "Depth to water at this well over the past year.",
      loadingText: "Loading this well's history",
      none: { title: "No chart for this well.", text: "USGS publishes no daily water levels for it in the past year. Most wells like this are measured by hand." },
      source: SOURCE,
      chart: {
        title: "Depth to water, past year",
        yLabel: "Depth to water (ft below land surface); scale flipped: up is higher water",
        tableLabel: "Depth to water (ft below land surface)",
        invert: true,
        valueText: (v) => depthText(v),
        tableText: (v) => depthCell(v),
        note: "The scale is flipped: a larger depth means lower water, so lower on the chart is lower water.",
      },
      stillWanted,
    }));
    return r.name;
  }

  // ---- The rail's answer, the notes and the plate's foot -----------------------------------------

  /* The answer: how many of the ranked wells inside Missouri sit below
     normal for the date (a well not read lately is not counted), then the
     30-day trend (counting only the wells that have one), both as on the
     Overview. The notes say how many wells the
     map shows and where, and that Drawdown reads these same wells. */
  function summaryParts(file, records, days) {
    const sum = ui.summaries.groundwater(file);
    const n = (v) => v.toLocaleString("en-US");
    const where = sum.flagged ? "in Missouri" : "in and near Missouri";
    const counts = sum.counts.counts;
    const rising = counts.get("Rising");
    // First, how the latest levels compare with past years, at the wells with
    // a rank (a well can be rising and still far below normal) ...
    const counted = sum.flagged ? records.filter((r) => r.in_missouri === true) : records;
    const withRank = counted.filter((r) => !ui.isMissing(r.percentile_class) && ui.readLately(r.level_date, dataDate));
    const low = withRank.filter((r) => /below normal/i.test(r.percentile_class)).length;
    const answer = withRank.length
      ? `<p class="hub-lead"><b>${n(low)} of the ${ui.plural(withRank.length, "ranked observation well", "ranked observation wells")}</b> ${where} ${low === 1 ? "is" : "are"} below normal for the date, which means deeper water than usual.</p>`
      : `<p class="hub-lead">${esc(sum.lead)}</p>`;
    // ... then the 30-day trend.
    const noTrend = counts.get(ui.NO_TREND_LABEL);
    const more = [];
    if (sum.withTrend) more.push(`Water rose at ${n(rising)} of the ${ui.plural(sum.withTrend, "well", "wells")} with a 30-day trend; ${n(counts.get("Falling"))} fell and ${n(counts.get("Steady"))} held steady.`);
    if (noTrend) more.push(`${ui.plural(noTrend, "more well has", "more wells have")} no 30-day trend.`);
    const inside = records.filter((r) => r.in_missouri === true).length;
    const shows = sum.flagged
      ? `The map shows ${ui.plural(records.length, "observation well", "observation wells")}: ${n(inside)} in Missouri and ${n(records.length - inside)} in neighboring states`
      : `The map shows ${ui.plural(records.length, "observation well", "observation wells")} in and near Missouri`;
    const drawdownNote = "Drawdown (draft) takes its drought water levels from the long records of the same U.S. Geological Survey and Missouri Geological Survey observation wells; most of the wells it reads are on this map.";
    return {
      headline: `${answer}${more.length ? `<p class="pp-answer-more">${esc(more.join(" "))}</p>` : ""}`,
      notes: `${ui.asOf(ui.fileDate(file), { what: NEWEST, source: ui.fileSource(file), note: `${days} ${shows}` })}
        <p class="hub-help">${esc(HELP)}</p>
        <p class="hub-help">${esc(drawdownNote)}</p>`,
    };
  }

  /* How many wells the newest day's readings cover, and how old the rest are: "164 wells were read that day; 263 were last
     read earlier, the oldest on Dec 30, 2025." "" when the file gives no date. */
  function readingDays(records) {
    const days = records.map((r) => r.level_date).filter((day) => !ui.isMissing(day)).map((day) => String(day).slice(0, 10)).sort();
    const earlier = days.filter((day) => day < dataDate).length;
    if (ui.isMissing(dataDate) || !days.length) return "";
    const were = (n) => `${n.toLocaleString("en-US")} ${n === 1 ? "was" : "were"}`;
    return `${ui.plural(days.length - earlier, "well was", "wells were")} read that day${earlier ? `; ${were(earlier)} last read earlier, the oldest on ${ui.dateText(days[0])}` : ""}.`;
  }

  /* The plate's foot, once the date is known. */
  function fillFoot(container, file, days) {
    const cells = container.querySelectorAll(".at-foot > p");
    if (cells.length < 2) return;
    const date = ui.fileDate(file);
    cells[0].textContent = `${NEWEST} ${date ? `as of ${ui.dateText(date)}. ${days}` : `date ${ui.NA}.`} Source: ${ui.fileSource(file) || SOURCE}.`;
  }

  // ---- The editable sentence ------------------------------------------------------------------------

  /* The sentence's blanks, one per filter, in the sentence's order
     (HubPlateParts.sentenceBlanks, streamflow.js). */
  const TREND_WORDS = { Rising: "rising water", Steady: "steady water", Falling: "falling water", [ui.NO_TREND_LABEL]: "no 30-day trend" };
  const BLANKS = [
    { key: "trend", label: "30-day trend", all: "any 30-day trend", none: "no 30-day trend", words: (value) => TREND_WORDS[value] || value.toLowerCase() },
    { key: "aquifer", label: "Aquifer", all: "every aquifer", none: "an unlisted aquifer", words: (value) => value },
    { key: "county", label: "County", all: "every county", none: "an unlisted county", words: (value) => value },
  ];
  let sentence = null; // made at mount, so each mount has its own blanks

  // ---- Loading the data ------------------------------------------------------------------------

  /* Load the observation well file, then fill the map, table and key (or say it is missing). */
  async function loadData(container) {
    const wells = await ui.load("obs_wells.geojson");
    if (!wells || !Array.isArray(wells.features)) {
      explorer.fail(ui.emptyHtml("Groundwater data are not available right now.",
        "The observation well file could not be loaded. Other tabs still work.", { again: true }));
      return;
    }
    const file = ui.withTrendsOfNow(wells);
    const records = file.features
      .map((f) => ({ ...f.properties, name: f.properties.name || f.properties.id, coords: f.geometry && f.geometry.coordinates,
        data_status: ui.statusNow(f.properties.data_status, f.properties.level_date, ui.CURRENT_DAYS.well) }))
      .filter((r) => !ui.isMissing(r.id));
    dataDate = ui.fileDate(file);
    config.columns = columnsFor(dataDate);
    const days = readingDays(records);
    explorer.setData(records, summaryParts(file, records, days), { dataDate });
    explorer.headEl.querySelector(".gw-days").textContent = days;
    // The title says how many wells the plate shows.
    explorer.headEl.dataset.atTitle = `Groundwater at ${ui.plural(records.length, "observation well", "observation wells")}`;
    atlas.setDate(explorer.headEl, ui.isMissing(dataDate) ? null : String(dataDate).slice(0, 10));
    fillFoot(container, file, days);
    sentence.wire(container);
  }

  const config = {
    id: "groundwater",
    title: "Groundwater",
    sentence: null, // made at mount (see BLANKS)
    dateLabel: "Newest readings of",
    meta: null, // made at mount: how many wells were read on the newest day (readingDays)
    noun: { one: "well", many: "wells" },
    loadingText: "Loading observation well readings",
    help: HELP,
    mapLabel: "Map of groundwater observation wells. Arrow shape and color show the 30-day trend. Every well on the map is also in the table below.",
    mapCaption: () => "Each groundwater observation well in and near Missouri, drawn by its 30-day trend: an up arrow where the water rose 0.1 ft or more, " +
      "a flat bar where it moved less, a down arrow where it fell 0.1 ft or more, and a small dot where the readings are too few or too old to tell. " +
      "The colors repeat the shapes. Hover a well for its name; clicking chooses it and never moves or zooms the map. " +
      `Source: ${SOURCE}. State line: U.S. Census Bureau.`,
    tableCaption: `The same wells as the map, one row each, with depth to water back to a year ago (each column's date is in its header). Choose a row to mark it on the map and see its details; "Download table (CSV)" saves the rows shown. Source: ${SOURCE}.`,
    key: {
      title: "Key: 30-day trend",
      caption: "Observation wells in Missouri by 30-day trend, and wells on the map in other states",
      classes: KEY_CLASSES,
      classOf: (r) => ui.trendScale.of(r.trend).name,
      split: true,
      note: (date) => `Arrows show the change in 30 days, not how high the water is. Each well's 30 days end at its latest reading (the newest are of ${ui.dateText(date)}); a well last read more than a week before that has no arrow. Source: ${SOURCE}.`,
    },
    caption: "Observation wells, depth to water latest back to a year ago",
    tableTitle: "Every observation well, latest reading back to a year ago",
    detailsFirst: true,
    longTable: true,
    hint: "Click a well on the map or in the table to see it here.",
    filters: [
      { key: "aquifer", label: "Aquifer", allLabel: "All aquifers", value: (r) => r.aquifer, missingLabel: "Aquifer not available" },
      { key: "county", label: "County", allLabel: "All counties", value: (r) => r.county, missingLabel: "County not available" },
      {
        key: "trend", label: "30-day trend", allLabel: "All trends", value: (r) => ui.trendScale.of(r.trend).name,
        order: (value) => ui.trendScale.trends.findIndex((t) => t.name === value),
      },
    ],
    search: { label: "Search by well name, county or ID", hint: "For example, Cardwell or MO005.", text: (r) => `${r.name} ${r.county || ""} ${r.id}` },
    columns: columnsFor(null),
    sort: { key: "name", dir: "ascending" },
    details,
    reading: (r) => `Depth to water: ${depthOn(r)}. ${trendWords(r)}`,
    askNext: [
      { question: "How are the rivers running for the date?", plate: 4, href: "#/streamflow?condition=any" }, // every gage, whatever was filtered there before
      { question: "Is the drought spreading or easing?", plate: 6 },
      { question: "What rock is 600 feet down?", plate: 8 },
      { question: "What water facts are near one point in Missouri?", plate: 7 },
    ],
    foot: [`${NEWEST}. Source: ${SOURCE}.`, "Missing values read \"not available\", never zero."],
    buildLayer: (map, records, onSelect) => {
      const layer = ui.pointLayer(map, records, {
        id: (r) => r.id,
        latlng: latlngOfRecord,
        icon: (r, selected) => {
          const t = ui.trendScale.of(r.trend);
          return ui.symbol(t.shape, t.color, { size: 16, selected });
        },
        title: (r) => r.name,
        // The chosen well is also named on the map, so it can be found without its color.
        label: (r) => r.name,
        // The same order as the Overview: a well with a trend is never under one without.
        zIndex: (r) => ({ Rising: 200, Falling: 200, Steady: 100 }[ui.trendScale.of(r.trend).name] || 0),
        popup: (r) => {
          const t = ui.trendScale.of(r.trend);
          return ui.popupHtml({
            name: r.name,
            status: `${ui.symbol(t.shape, t.color, { size: 16 })}<span>${esc(t.name === ui.NO_TREND_LABEL ? t.name : `${t.name} (30-day trend)`)}</span>`,
            facts: [["Compared with past years", ui.isMissing(r.percentile_class) ? ui.NA : r.percentile_class], ["Depth to water", depthText(r.level_ft)], ["Date", ui.dateText(r.level_date)], ["County", r.county]],
          });
        },
        onSelect,
      });
      return layer;
    },
  };

  window.Hub = window.Hub || {};
  window.Hub.views = window.Hub.views || {};
  window.Hub.views.groundwater = {
    id: "groundwater",
    label: "Groundwater",
    mount(container, params) {
      plateNo = atlas.plateNo("groundwater") || 5;
      sentence = parts.sentenceBlanks("groundwater", BLANKS);
      config.sentence = ["Showing observation wells with ", sentence.blank("trend"), " in ", sentence.blank("aquifer"),
        " and ", sentence.blank("county"), sentence.search, "."];
      config.meta = atlas.el("span", { class: "gw-days" }, `${SOURCE}.`); // until readingDays is known, in as many lines
      config.reload = () => loadData(container);
      explorer = ui.explorer(container, config);
      // The table figure goes under the map, as V2 sets it.
      parts.tableUnderMap(container, explorer);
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
