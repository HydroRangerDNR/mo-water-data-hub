/*
  Plate 5, Groundwater (#/groundwater).

  The latest water level in each groundwater observation well in and near
  Missouri, and whether it has been rising or falling, set as a plate of
  the State water atlas (V2): the plate head, Figure 5.1 (the map) with
  the table figure under it, the rail beside them, then the notes and
  the plate's foot.
  components.js (explorer) draws the frame of the plate; this file gives
  it the groundwater parts:
    - Head: "Plate 5. Groundwater at 427 observation wells, December
      29, 2026" (the count and the date come from obs_wells.geojson),
      and the editable sentence "Showing observation
      wells with [any 30-day trend] in [every aquifer] and [every county]."
      Each underlined blank is a real drop-down that sets the rail's field
      of that name, and follows it when the field changes.
    - Map (Figure 5.1): one arrow per well: up for rising, down for
      falling, a flat bar for steady, a small gray dot when there is no
      reading from 30 days earlier. The colors repeat this; the key counts
      the wells in each trend. Hover a well for its name; clicking chooses
      it and never moves or zooms the map.
    - Table figure (Figure 5.2, under the map as V2 sets it; under the
      rail at 1100 px and less): the same wells, sortable, with depth to
      water and the lookbacks (each lookback's date is in its column
      header), with the CSV.
    - Rail: the answer (the 30-day trend at the wells inside Missouri, and
      how their levels compare with past years), the filters, the key,
      the chosen well (a figure with its depth to water at six readings, a
      year ago to the latest; its facts; and a figure of its past year
      when that file is published), and "Ask next".
  Every observation well in the file is shown and listed, including the
  wells whose long records Plate 8 (Drawdown, draft) reads for its
  drought water levels; the notes say so.

  Depth to water is measured down from the land surface, so a LARGER depth
  means LOWER water. The ruler's and the chart's scales are flipped so
  that up means higher water, and each says so. A flowing well has water
  above the land surface (a negative depth); it reads "ft above land
  surface" everywhere, never as a negative number.
  A link such as #/groundwater?id=<well id> opens the plate with that well chosen.

  The look-back ruler, the map's stillness when a record is chosen and the
  table under the map come from window.HubPlateParts, defined in
  streamflow.js (loaded before this file).

  Data: obs_wells.geojson (see docs/DATA_CONTRACT.md). The chart reads
  history/wells/<id>.json, which only the published site has.
  Styles: css/plates/groundwater.css (scoped to .view--groundwater); the
  parts shared with Plate 4 are styled in css/plates/streamflow.css.
*/
"use strict";

(function () {
  const ui = window.HubUI;
  const atlas = window.HubAtlas;
  // The parts Plates 4 and 5 share, defined by streamflow.js, which
  // index.html loads just before this file.
  const parts = window.HubPlateParts;
  const esc = (text) => escapeHtml(text);
  const SOURCE = "U.S. Geological Survey and Missouri Geological Survey";
  let explorer = null;
  let dataDate = null; // the well file's data date: lookback dates count back from it
  let plateNo = 5; // read from the plate index when the plate is mounted

  const HELP = "Depth to water is measured down from the land surface: a larger number means lower water. A well is rising or falling when its level moved 0.1 ft or more in 30 days.";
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

  // The key's classes: rising, steady, falling, then no trend.
  // Short ranges, so every row of the key is one line of name and one of range.
  const KEY_RANGES = { Rising: "up 0.1 ft or more", Steady: "moved less than 0.1 ft", Falling: "down 0.1 ft or more", "Not enough data": "no reading 30 days earlier" };
  const KEY_CLASSES = ui.trendScale.trends.map((t) => ({
    id: t.name, symbol: ui.symbol(t.shape, t.color, { size: 18 }),
    name: t.name === "Not enough data" ? "No 30-day trend" : t.name,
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
      { key: "percentile_class", label: "Compared with past years", type: "text" },
      ...ui.LOOKBACKS.map((lb) => ({
        key: `lb_${lb.key}`, label: ui.lookbackHeader(lb, date, "ft"), type: "number", text: (r) => depthCell(r[`lb_${lb.key}`]),
        csvLabel: `Depth to water, ${lb.label} (${ui.lookbackDate(date, lb) || "date not available"}) (${DEPTH_CSV})`,
      })),
      { key: "county", label: "County", type: "text" },
      { key: "aquifer", label: "Aquifer", type: "text" },
      { key: "data_status", label: "Status", type: "text", html: (r) => ui.statusHtml(r.data_status) },
      { key: "id", label: "Well ID", type: "text" },
    ];
  }

  // ---- The chosen well -------------------------------------------------------------------------

  /* The chosen well's card, as a numbered figure in the rail: its 30-day
     trend and how its level compares with past years, the latest depth to
     water in large figures, and the look-back ruler (scale flipped: up is
     higher water). A well with fewer than two of the six readings gets no
     ruler; the card says so instead. */
  function chosenFigure(r) {
    const t = ui.trendScale.of(r.trend);
    const trendWords = t.name === "Not enough data"
      ? "No 30-day trend: no reading from about 30 days earlier."
      : `${t.name}: ${ui.isMissing(r.change_30d_ft) ? t.meaning : `${ui.signed(r.change_30d_ft, 2, "ft")} in 30 days`}.`;
    const compared = ui.isMissing(r.percentile_class)
      ? `Compared with past years: ${ui.NA}.`
      : `${r.percentile_class} for the date: the ${ui.ordinal(r.percentile)} (low means deeper than usual).`;
    const card = atlas.el("div", { class: "pp-card" });
    const top = card.appendChild(atlas.el("div", { class: "pp-card__top" }));
    const words = top.appendChild(atlas.el("div"));
    const say = words.appendChild(atlas.el("p", { class: "pp-card__words hub-with-symbol" }));
    say.innerHTML = `${ui.symbol(t.shape, t.color, { size: 16 })}<span>${esc(trendWords)}</span>`;
    words.appendChild(atlas.el("p", { class: "pp-card__words" }, compared));
    const big = top.appendChild(atlas.el("p", { class: "pp-card__big" }));
    if (ui.isMissing(r.level_ft)) {
      big.append(atlas.el("span", { class: "at-na" }, ui.NA), atlas.el("small", {}, "latest depth to water"));
    } else {
      const when = parts.stopDate(r.level_date, dataDate);
      big.append(`${ui.number(Math.abs(r.level_ft), 2)} ft`, atlas.el("small", {}, `${r.level_ft < 0 ? "above" : "below"} land surface`), atlas.el("small", {}, when || "date not available"));
    }
    const stops = parts.lookbackStops(r, dataDate, { value: r.level_ft, date: r.level_date });
    const drawn = parts.readingsIn(stops) >= 2;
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
        refDate: dataDate,
      }));
    } else {
      card.appendChild(atlas.el("p", { class: "pp-card__none" },
        `Readings back to a year ago: ${ui.NA} for this well. Many wells are measured by hand only once or twice a year.`));
    }
    return atlas.figure({
      plate: plateNo,
      title: !drawn ? "Depth to water at this well, latest reading."
        : allAbove ? "Water level at this flowing well at six readings, a year ago to the latest, in feet above land surface."
          : "Depth to water at this well at six readings, a year ago to the latest, in feet below land surface.",
      caption: drawn
        ? `The scale is flipped: up is higher water. The stops are evenly spaced, not to a time scale.${dataDate ? "" : " Dates not available."} Source: ${SOURCE}.`
        : `Source: ${SOURCE}.`,
      body: card,
    });
  }

  /* Fill the chosen well's details: the card with its look-back ruler,
     its facts and the chart of its past year. */
  function details(r, body, stillWanted) {
    body.replaceChildren(chosenFigure(r));
    const rest = atlas.el("div", { class: "pp-facts" });
    rest.innerHTML = ui.facts([
      ["Well ID", r.id],
      ["Depth to water", ui.isMissing(r.level_ft) ? ui.NA : `${depthText(r.level_ft)} on ${ui.dateText(r.level_date)}`],
      ["30-day change in water level", changeText(r.change_30d_ft)],
      ["County", r.county],
      ["Aquifer", r.aquifer],
      ["River basin", r.river_basin],
      ["Data status", null, ui.statusHtml(r.data_status)],
    ]);
    body.append(rest, parts.historyFigure({
      plate: plateNo,
      path: `history/wells/${encodeURIComponent(r.id)}.json`,
      title: "Depth to water at this well over the past year.",
      loadingText: "Loading this well's history",
      emptyTitle: "Water level history not available.",
      emptyText: "A year of daily readings for this well is not published yet. Many wells are measured by hand only once or twice a year.",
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

  /* The answer: the 30-day trend at the wells inside Missouri (counting
     only the wells that have one, as the Overview does), then how many of
     them sit below normal for the date. The notes say how many wells the
     map shows and where, and that Plate 8 reads these same wells. */
  function summaryParts(file, records) {
    const sum = ui.summaries.groundwater(file);
    const n = (v) => v.toLocaleString("en-US");
    const where = sum.flagged ? "in Missouri" : "in and near Missouri";
    const counts = sum.counts.counts;
    const rising = counts.get("Rising");
    const answer = sum.withTrend
      ? `<p class="hub-lead">Water rose at <b>${n(rising)} of the ${ui.plural(sum.withTrend, "observation well", "observation wells")}</b> ${where} with a 30-day trend.</p>`
      : `<p class="hub-lead">${esc(sum.lead)}</p>`;
    const noTrend = counts.get("Not enough data");
    const more = [];
    if (sum.withTrend) more.push(`${n(counts.get("Falling"))} fell and ${n(counts.get("Steady"))} held steady.`);
    if (noTrend) more.push(`${ui.plural(noTrend, "more well has", "more wells have")} no reading from 30 days earlier.`);
    // How the latest levels compare with past years, at the wells with a rank.
    const counted = sum.flagged ? records.filter((r) => r.in_missouri === true) : records;
    const withRank = counted.filter((r) => !ui.isMissing(r.percentile_class));
    const low = withRank.filter((r) => /below normal/i.test(r.percentile_class)).length;
    if (withRank.length) {
      more.push(`Of the ${ui.plural(withRank.length, "well", "wells")} with a rank for the date, ${n(low)} ${low === 1 ? "is" : "are"} below normal, which means deeper water than usual.`);
    }
    const inside = records.filter((r) => r.in_missouri === true).length;
    const shows = sum.flagged
      ? `The map shows ${ui.plural(records.length, "observation well", "observation wells")}: ${n(inside)} in Missouri and ${n(records.length - inside)} in neighboring states`
      : `The map shows ${ui.plural(records.length, "observation well", "observation wells")} in and near Missouri`;
    const drawdownNote = "Plate 8, Drawdown (draft), takes its drought water levels from the long records of the same U.S. Geological Survey and Missouri Geological Survey observation wells; most of the wells it reads are on this map.";
    return {
      headline: `${answer}${more.length ? `<p class="pp-answer-more">${esc(more.join(" "))}</p>` : ""}`,
      notes: `${ui.asOf(ui.fileDate(file), { what: "Water level readings", source: ui.fileSource(file), note: shows })}
        <p class="hub-help">${esc(HELP)}</p>
        <p class="hub-help">${esc(drawdownNote)}</p>`,
    };
  }

  /* The plate's foot, once the date is known. */
  function fillFoot(container, file) {
    const cells = container.querySelectorAll(".at-foot > p");
    if (cells.length < 2) return;
    const date = ui.fileDate(file);
    cells[0].textContent = `Water level readings ${date ? `as of ${ui.dateText(date)}` : `date ${ui.NA}`}. Source: ${ui.fileSource(file) || SOURCE}.`;
  }

  // ---- The editable sentence ------------------------------------------------------------------------

  /* The sentence's blanks, one per rail filter, in the sentence's order
     (HubPlateParts.sentenceBlanks, streamflow.js). */
  const TREND_WORDS = { Rising: "rising water", Steady: "steady water", Falling: "falling water", "Not enough data": "no 30-day trend" };
  const BLANKS = [
    { key: "trend", label: "30-day trend", all: "any 30-day trend", none: "no 30-day trend", words: (value) => TREND_WORDS[value] || value.toLowerCase() },
    { key: "aquifer", label: "Aquifer", all: "every aquifer", none: "an unlisted aquifer", words: (value) => value },
    { key: "county", label: "County", all: "every county", none: "an unlisted county", words: (value) => value },
  ];
  let sentence = null; // made at mount, so each mount has its own blanks

  // ---- Loading the data ------------------------------------------------------------------------

  /* Load the observation well file, then fill the map, table and key (or say it is missing). */
  async function loadData(container) {
    const file = await ui.load("obs_wells.geojson");
    if (!file || !Array.isArray(file.features)) {
      explorer.fail(ui.emptyHtml("Groundwater data are not available right now.",
        "The observation well file could not be loaded. Other plates still work; try this one again later."));
      return;
    }
    const records = file.features
      .map((f) => ({ ...f.properties, name: f.properties.name || f.properties.id, coords: f.geometry && f.geometry.coordinates }))
      .filter((r) => !ui.isMissing(r.id));
    dataDate = ui.fileDate(file);
    config.columns = columnsFor(dataDate);
    explorer.setData(records, summaryParts(file, records), { dataDate });
    // The title says how many wells the plate shows.
    explorer.headEl.dataset.atTitle = `Groundwater at ${ui.plural(records.length, "observation well", "observation wells")}`;
    atlas.setDate(explorer.headEl, ui.isMissing(dataDate) ? null : String(dataDate).slice(0, 10));
    fillFoot(container, file);
    sentence.wire(container);
  }

  const config = {
    id: "groundwater",
    title: "Groundwater",
    sentence: null, // made at mount (see BLANKS)
    dateLabel: "Readings of",
    meta: "U.S. Geological Survey and Missouri Geological Survey, the newest reading at each well.",
    noun: { one: "well", many: "wells" },
    loadingText: "Loading observation well readings",
    help: HELP,
    mapLabel: "Map of groundwater observation wells. Arrow shape and color show the 30-day trend. Every well on the map is also in the table below.",
    mapCaption: () => "Each groundwater observation well in and near Missouri, drawn by its 30-day trend: an up arrow where the water rose 0.1 ft or more, " +
      "a flat bar where it moved less, a down arrow where it fell 0.1 ft or more, and a small dot where there is no reading from 30 days earlier. " +
      "The colors repeat the shapes. Hover a well for its name; clicking chooses it and never moves or zooms the map. " +
      `Source: ${SOURCE}. State line: U.S. Census Bureau.`,
    tableCaption: `The same wells as the map, one row each, with depth to water back to a year ago (each column's date is in its header). Choose a row to mark it on the map and see its details; "Download table (CSV)" saves the rows shown. Source: ${SOURCE}.`,
    key: {
      title: "Key: 30-day trend",
      caption: "Observation wells in Missouri by 30-day trend, and wells on the map in other states",
      classes: KEY_CLASSES,
      classOf: (r) => ui.trendScale.of(r.trend).name,
      split: true,
      note: (date) => `Change in the water level over the 30 days to each well's latest reading (the newest are of ${ui.dateText(date)}). Source: ${SOURCE}.`,
    },
    caption: "Observation wells, depth to water latest back to a year ago",
    tableTitle: "Every observation well, latest reading back to a year ago",
    emptyDetails: ui.emptyHtml("No well chosen.", "Search for a well, or choose one on the map or in the table, to see its water level, its trend, its depth to water at six readings and a chart of its past year."),
    filters: [
      { key: "aquifer", label: "Aquifer", allLabel: "All aquifers", value: (r) => r.aquifer, missingLabel: "Aquifer not available" },
      { key: "county", label: "County", allLabel: "All counties", value: (r) => r.county, missingLabel: "County not available" },
      {
        key: "trend", label: "30-day trend", allLabel: "All trends", value: (r) => ui.trendScale.of(r.trend).name,
        order: (value) => ui.trendScale.trends.findIndex((t) => t.name === value),
      },
    ],
    search: { label: "Search by well name or ID", hint: "For example, Cardwell or MO005.", text: (r) => `${r.name} ${r.id}` },
    columns: columnsFor(null),
    sort: { key: "name", dir: "ascending" },
    details,
    askNext: [
      { question: "How are the rivers running for the date?", plate: 4 },
      { question: "Is the drought spreading or easing?", plate: 6 },
      { question: "What rock is 600 feet down?", plate: 8 },
      { question: "What water facts are near one point in Missouri?", plate: 7 },
    ],
    foot: [`Water level readings. Source: ${SOURCE}.`, "Missing values read \u201cnot available\u201d, never zero."],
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
        popup: (r) => {
          const t = ui.trendScale.of(r.trend);
          return ui.popupHtml({
            name: r.name,
            status: `${ui.symbol(t.shape, t.color, { size: 16 })}<span>${esc(t.name === "Not enough data" ? ui.NO_TREND_LABEL : `${t.name} (30-day trend)`)}</span>`,
            facts: [["Depth to water", depthText(r.level_ft)], ["Date", ui.dateText(r.level_date)], ["County", r.county]],
          });
        },
        onSelect,
      });
      // Choosing a well in the table or from a link never moves the map
      // while the well is in sight (HubPlateParts.keepMapStill).
      const byId = new Map(records.map((r) => [String(r.id), r]));
      return parts.keepMapStill(map, layer, (rid) => latlngOfRecord(byId.get(rid)));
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
