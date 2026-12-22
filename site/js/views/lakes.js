/*
  Lakes tab (#/lakes).

  Shows how full each lake in and near Missouri is now and how that
  compares with a week, a month, three months, six months and a year ago.
    - Headline (beside the map) and the full row of numbers (under it):
      the "Lakes in Missouri" total from lake_groups.json
      (lakes whose dam is inside the state; Bull Shoals and Norfork, whose
      dams are in Arkansas, are on the map but not in that total).
    - Map: one circle per lake. Bigger circles hold more water. Each circle
      is filled with water up to the lake's percent full, with the water's
      top edge drawn as a line, so the map reads without color; the color
      repeats it (brown low, blue high). A dashed empty circle has no reading.
      Beside it, the map key counts the lakes in each class, in Missouri
      and in other states.
    - Filters: river basin and Corps of Engineers district.
    - Table: the same lakes, sortable: the latest percent full with its
      date and how far the lake is above (or below) the top of its
      conservation pool, then each lookback, its date in the column header.
      Percent full stops at 100%, so the feet above the top show how far
      into the flood pool a full lake is.
    - Details: facts about the chosen lake and a chart of its past year
      (history/lakes/<lake_id>.json).
  A link such as #/lakes?id=TRUM opens the tab with that lake chosen.

  "Latest" is always the lake's own pct_full on its own pct_date, in the
  map, the table and the details alike, so the three always agree.

  Data: lakes.geojson and lake_groups.json (see docs/DATA_CONTRACT.md).
  If either file is not published yet, the tab says so and keeps working.
*/
"use strict";

(function () {
  const ui = window.HubUI;
  const esc = (text) => escapeHtml(text);
  let explorer = null;
  let dataDate = null; // the lake file's data date: lookback dates count back from it

  const readingDate = (r) => r.pct_date || r.obs_date;

  const HELP = "Percent full is the water in each lake's conservation pool divided by that pool's capacity. Statewide and group totals add storage and capacity first, then divide, so large lakes count more.";

  /* Circle size grows with conservation capacity (by area). */
  function diameterFor(maxCapacity) {
    return (r) => {
      const cap = r.cons_capacity_af;
      return ui.isMissing(cap) || !maxCapacity ? 14 : 2 * (7 + 12 * Math.sqrt(cap / maxCapacity));
    };
  }

  /*
    How far the lake is above or below the top of its conservation pool
    (ft_above_cons_top: positive means water in the flood pool). Returns
    null when the file does not have the field yet, so the line is left
    out rather than shown as "not available" for every lake.
  */
  function floodPoolText(r) {
    if (!("ft_above_cons_top" in r)) return null;
    const ft = r.ft_above_cons_top;
    if (ui.isMissing(ft)) return ui.NA;
    const rounded = Number(ft.toFixed(2));
    if (rounded > 0) return `${ui.withUnit(rounded, "ft", 2)} into the flood pool`;
    if (rounded < 0) return `None (${ui.withUnit(-rounded, "ft", 2)} below the top of the conservation pool)`;
    return "None (at the top of the conservation pool)";
  }

  /* "+0.44" or "−8.01": feet above (+) or below (−) the top of the
     conservation pool, for the table. */
  const aboveTopText = (r) => (ui.isMissing(r.ft_above_cons_top) ? ui.NA : ui.signed(r.ft_above_cons_top, 2));

  // The map key's classes: the percent full bins, then "not available".
  const KEY_CLASSES = [
    ...ui.lakeScale.bins.map((b, i) => ({ id: `b${i}`, symbol: ui.lakeGlyph(b.sample, 16), name: b.label, range: null })),
    { id: "na", symbol: ui.lakeGlyph(null, 16), name: "Percent full not available", range: "lake level only" },
  ];
  const keyClassOf = (r) => {
    const i = ui.lakeScale.bins.indexOf(ui.lakeScale.bin(r.pct_full));
    return i < 0 ? "na" : `b${i}`;
  };

  /* The table columns. Lookback headers carry their dates, so they are
     built once the file's data date is known. */
  function columnsFor(date) {
    return [
      { key: "name", label: "Lake", type: "text" },
      { key: "latest", label: "Latest", csvLabel: "Percent full, latest (%)", type: "number", value: (r) => r.pct_full, text: (r) => ui.percent(r.pct_full) },
      { key: "pct_date", label: "Reading date", type: "date", value: readingDate },
      {
        key: "ft_above_cons_top", label: "Above top of conservation pool (ft)", type: "number", text: aboveTopText,
        csvLabel: "Feet above the top of the conservation pool (negative: below)",
      },
      ...ui.LOOKBACKS.map((lb) => ({
        key: `lb_${lb.key}`, label: ui.lookbackHeader(lb, date), type: "number", text: (r) => ui.percent(r[`lb_${lb.key}`]),
        csvLabel: `Percent full, ${lb.label} (${ui.lookbackDate(date, lb) || "date not available"}) (%)`,
      })),
      { key: "cons_capacity_af", label: "Capacity (acre-ft)", type: "number", text: (r) => ui.number(r.cons_capacity_af, 0) },
      { key: "river_basin", label: "River basin", type: "text" },
      { key: "corps_district", label: "Corps district", type: "text", text: (r) => (ui.isMissing(r.corps_district) ? "Not a Corps lake" : r.corps_district) },
      { key: "data_status", label: "Status", type: "text", html: (r) => ui.statusHtml(r.data_status) },
    ];
  }

  /* The details panel for one lake. Returns the panel's title. */
  function details(r, body, stillWanted) {
    const date = readingDate(r);
    const elevationNote = ui.isMissing(r.elev_ft) ? ui.NA : `${ui.withUnit(r.elev_ft, "ft", 2)} on ${ui.dateText(r.obs_date)}`;
    const floodPool = floodPoolText(r);
    body.innerHTML = `
      ${r.headline ? `<p class="hub-lead">${esc(r.headline)}</p>` : ""}
      <h4 class="hub-minor-title">Percent full, latest back to a year ago</h4>
      ${ui.statRow([
        { label: "Latest", value: ui.percent(r.pct_full), note: ui.dateText(date) },
        ...ui.lookbackStats(dataDate, (lb) => ui.percent(r[`lb_${lb.key}`])),
      ], { label: "Percent full, latest back to a year ago" })}
      ${ui.facts([
        ["Percent full (conservation pool)", ui.isMissing(r.pct_full) ? ui.NA : `${ui.percent(r.pct_full)} on ${ui.dateText(date)}`],
        ["Water stored (conservation pool)", ui.withUnit(r.cons_storage_af, "acre-ft", 0)],
        ["Conservation pool capacity", ui.withUnit(r.cons_capacity_af, "acre-ft", 0)],
        ["Lake level", elevationNote],
        ["Top of conservation pool", ui.withUnit(r.top_cons_ft, "ft", 2)],
        ...(floodPool === null ? [] : [["Flood pool", floodPool]]),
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
        slot.classList.add("is-empty");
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

  // The numbers for "Lakes in Missouri": three beside the map (latest, a
  // week and a year ago), and the full row under it (every lookback, the
  // lakes counted and the water stored).
  const HEADLINE_KEYS = ["1wk", "1yr"];
  const SUMMARY_KEYS = ["1wk", "1mo", "3mo", "6mo", "1yr"];
  const headlineItems = ui.summaryItems.lakes(HEADLINE_KEYS).slice(0, 3);
  const summaryItems = [...ui.summaryItems.lakes(SUMMARY_KEYS), { label: "Water stored", note: true, width: 9 }];

  /* The headline beside the map, the full row under it and the notes, from
     the "Lakes in Missouri" total in lake_groups.json (see the note at the
     top of this file). */
  function summaryParts(lakesFile, groupsFile) {
    const brief = ui.summaries.lakes(groupsFile, HEADLINE_KEYS);
    const sum = ui.summaries.lakes(groupsFile, SUMMARY_KEYS);
    const name = sum ? sum.group.group_name : "Lakes in Missouri";
    const items = sum
      ? [...sum.items, { label: "Water stored", value: ui.withUnit(sum.group.storage_af, "acre-ft", 0), note: `of ${ui.withUnit(sum.group.capacity_af, "acre-ft", 0)}` }]
      : [{ label: "Percent full, lakes in Missouri", value: ui.NA, note: "the lake group totals are not published yet" }];
    return {
      headline: `<p class="hub-lead">${esc(sum ? sum.lead : "The total for lakes in Missouri is not available.")}</p>
        ${brief ? ui.statRow(brief.items.slice(0, 3), { label: `${name}: percent full, latest, a week and a year ago` }) : ""}`,
      summary: ui.statRow(items, { label: `${name}: storage, latest back to a year ago` }),
      notes: `${ui.asOf(ui.fileDate(lakesFile), { what: "Lake readings", source: ui.fileSource(lakesFile) })}
        <p class="hub-help">${esc(HELP)}</p>`,
    };
  }

  /* Load the lake file (and the group totals), then fill the map, table and key (or say it is
     missing). */
  async function loadData() {
    const [lakesFile, groupsFile] = await Promise.all([ui.load("lakes.geojson"), ui.load("lake_groups.json")]);
    if (!lakesFile || !Array.isArray(lakesFile.features)) {
      explorer.fail(ui.emptyHtml("Lake data are not available right now.",
        "The lake file (lakes.geojson) is not published yet or could not be loaded. Other tabs still work; try this one again after the nightly data refresh."));
      return;
    }
    dataDate = ui.fileDate(lakesFile);
    const records = lakesFile.features.map((f) => ({
      ...f.properties,
      id: f.properties.lake_id,
      name: f.properties.lake_name || f.properties.lake_id,
      coords: f.geometry && f.geometry.coordinates,
    })).filter((r) => !ui.isMissing(r.id));
    config.columns = columnsFor(dataDate);
    explorer.setData(records, summaryParts(lakesFile, groupsFile), { dataDate });
  }

  const config = {
    id: "lakes",
    title: "Lakes",
    subtitle: "How full each lake in and near Missouri is, from now back to a year ago; readings of",
    noun: { one: "lake", many: "lakes" },
    loadingText: "Loading lake readings",
    headlineItems,
    summaryTitle: "Lakes in Missouri, latest back to a year ago",
    summaryItems,
    help: HELP,
    mapLabel: "Map of lakes. Circle size shows capacity; each circle is filled up to the lake's percent full, and its color repeats that. Every lake on the map is also in the table below.",
    key: {
      title: "Map key: percent full",
      caption: "Lakes in Missouri by percent full, and lakes on the map in other states",
      classes: KEY_CLASSES,
      classOf: keyClassOf,
      split: true,
      note: (date) => `Each circle is filled to its lake's percent full, and larger circles hold more water. A lake counts as in Missouri when its dam is. Readings of ${ui.dateText(date)}; source: U.S. Army Corps of Engineers.`,
    },
    caption: "Lakes, percent full latest back to a year ago",
    tableTitle: "Lakes: latest reading back to a year ago",
    emptyDetails: ui.emptyHtml("No lake selected.", "Choose a lake on the map or a lake name in the table to see its facts and a chart of its past year."),
    filters: [
      { key: "basin", label: "River basin", allLabel: "All river basins", value: (r) => r.river_basin, missingLabel: "River basin not available" },
      { key: "district", label: "Corps district", allLabel: "All lakes", value: (r) => r.corps_district, missingLabel: "Not a Corps lake" },
    ],
    search: null,
    columns: columnsFor(null),
    sort: { key: "name", dir: "ascending" },
    details,
    buildLayer: (map, records, onSelect) => {
      const maxCapacity = Math.max(0, ...records.map((r) => r.cons_capacity_af || 0));
      const diameter = diameterFor(maxCapacity);
      return ui.pointLayer(map, records, {
        id: (r) => r.id,
        latlng: (r) => (Array.isArray(r.coords) ? [r.coords[1], r.coords[0]] : null),
        icon: (r, selected) => ui.lakeGlyph(r.pct_full, diameter(r), { selected }),
        // Smaller lakes sit on top of bigger ones, so every lake can be clicked.
        zIndex: (r) => Math.round(2000 - diameter(r) * 40),
        title: (r) => r.name,
        label: (r) => `${r.name}: ${ui.isMissing(r.pct_full) ? "not available" : `${ui.percent(r.pct_full)} full`}`,
        popup: (r) => ui.popupHtml({
          name: r.name,
          status: `${ui.lakeGlyph(r.pct_full, 16)}<span>${esc(ui.isMissing(r.pct_full) ? "Percent full not available" : `${ui.percent(r.pct_full)} full`)}</span>`,
          facts: [
            ["Reading date", ui.dateText(readingDate(r))],
            ...(floodPoolText(r) === null ? [] : [["Flood pool", floodPoolText(r)]]),
          ],
        }),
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
