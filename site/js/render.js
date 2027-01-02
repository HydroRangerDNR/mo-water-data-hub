/*
  Turning a finished survey (from the Python analysis) into the report.

  Shared by the Site survey tab (js/survey.js) and its printable report
  (report.html, js/report.js), so both always show the same content in the
  same order. Every result is a real HTML table with a caption and column
  headers, which screen readers can navigate.

  The report, in order:
    Page one     six questions, each with a bold answer, its facts and the
                 section that holds more; then what is missing and who has it
                 (pageOneNode). On paper it is one Letter page.
    Sections     1 Where it is, 2 River and flow, 3 Existing uses,
                 4 Groundwater and wells, 5 Drawdown (draft), 6 Drought
                 (REPORT_GROUPS). Each opens with page one's question and the
                 same bold answer, then its figures, one table and the
                 sentences that apply here.
    Appendices   A the law and the facts, B every table (B1 to B6, numbered
                 like the sections), C flow by month and by day, D sources
                 and files, E methods (APPENDICES). On screen each is folded
                 until opened; on paper all are printed.
  Figures are numbered 1 up through the whole report (numberFigures).

  Where the words come from. Python writes every sentence of page one and of
  sections 1 to 4 (analysis/answers.py, body.py). The drawdown engine writes
  section 5, page one's fifth row and three facts of Appendix A
  (js/survey-drawdown.js): this file leaves marked places for them, and
  fillDrawdown puts them in when that run is done. The words describe;
  nothing rates the place or decides anything about a permit.

  Shared helpers (used by js/survey.js, js/report.js and the drawdown and
  review packet scripts):
    drawdownSettings(scenario)  the drawdown settings of a scenario,
                                { enabled, depth_ft, days, days_basis }
    surveyOf(report)            { scenario, result, address }, the survey
                                handed to the drawdown part and the packet
    reportSections(report)      the sections and appendices, with a short
                                line for each, for "The report" list
    mountSurveyDrawdown(root, survey, { paper })
                                hands the drawdown places to HubSurveyDrawdown
    numberFigures(root)         "Figure N." on every figure, in reading order
*/
"use strict";

// The public text of the statute, which every quotation links to.
const STATUTE_URL = "https://revisor.mo.gov/main/OneSection.aspx?section=640.406";

/* The report's sections, in reading order. The ids name the parts in links
   and in the code; only the numbers and titles are shown. */
const REPORT_GROUPS = [
  { no: "1", id: "border", title: "Where it is" },
  { no: "2", id: "river", title: "River and flow" },
  { no: "3", id: "uses", title: "Existing uses" },
  { no: "4", id: "groundwater", title: "Groundwater and wells" },
  { no: "5", id: "drawdown", title: "Drawdown", draft: true },
  { no: "6", id: "drought", title: "Drought", sections: ["drought", "declarations"],
    what: "The weekly Drought Monitor map and the governor's drought orders, as separate facts" },
];
// The appendices, in order. "short" is the name in page one's last line, on paper.
const APPENDICES = [
  { no: "A", id: "evidence", title: "The law and the facts, item by item", short: "the law",
    what: "The parts of section 640.406 that bear on this report are quoted, with the public facts found for each. The rest, such as the three-year term, renewals and the right to sue, is in the full law, linked at the end. No item is rated." },
  { no: "B", id: "tables", title: "Every table", short: "every table",
    what: "Numbered like the sections: B2 holds the tables behind section 2." },
  { no: "C", id: "months", title: "Flow by month and by day", short: "flows by month",
    what: "Each month's usual flows at the gage." },
  { no: "D", id: "sources", title: "Sources and every file used", short: "sources and files",
    what: "Every source, the date of its data, and every file this survey read." },
  { no: "E", id: "methods", title: "Methods and limits", short: "methods",
    what: "How the numbers are made, and what this report cannot say." },
];
/* Appendix B's parts and the engine tables each holds ("section/table" in the
   result). Tables a figure carries itself are added when the figure is drawn. */
const TABLE_PARTS = [
  { no: "B1", id: "tables-b1", title: "Where it is", tables: ["scenario/scenario", "location/location"] },
  { no: "B2", id: "tables-b2", title: "River and flow",
    tables: ["surface/gages", "surface/other_gages", "surface/low_flow", "flow/flow_record", "surface/model", "surface/corps", "flow/nav_targets"], notes: "flow" },
  { no: "B3", id: "tables-b3", title: "Existing uses", tables: ["uses/plants", "uses/pws", "uses/private"], notes: "wells" },
  { no: "B4", id: "tables-b4", title: "Groundwater and wells",
    tables: ["groundwater/obs_wells", "groundwater/well_records", "wells/wells_nearest", "groundwater/karst"] },
  { no: "B5", id: "tables-b5", title: "Drawdown", draft: true, tables: [] },
  { no: "B6", id: "found", title: "Everything found", notes: "search",
    tables: ["search/found", "search/trace", "search/radius_gages", "search/radius_dams"] },
];
/* The section each engine section belongs to, for "Used in" in Appendix D. */
const SECTION_OF = {
  scenario: "1. Where it is", location: "1. Where it is", surface: "2. River and flow", river: "2. River and flow",
  flow: "2. River and flow", groundwater: "4. Groundwater and wells", wells: "3. Existing uses", drawdown: "5. Drawdown",
  drought: "6. Drought", declarations: "6. Drought", uses: "3. Existing uses", evidence: "Appendix A", search: "Appendix B6",
};
// The section numbers of version 1.1 in saved links and receipts ("section=7.4"), and where each is now.
const OLD_SECTION_NUMBERS = { 7.1: "border", 7.2: "river", 7.3: "groundwater", 7.4: "drawdown", 7.5: "drought", 7.6: "uses", 7.7: "evidence", 7.8: "found", 7.9: "sources" };

// ---- Tables ------------------------------------------------------------------------------------

/* A table wider than this many columns, with no more than TURN_MAX_ROWS
   rows, is printed turned on its side (see turnedTableHtml), so it fits
   the paper's width. */
const TURN_MIN_COLUMNS = 9;
const TURN_MAX_ROWS = 5;

/* True when a table is wide and short enough to print turned on its side. */
function printsTurned(columnCount, rowCount) {
  return columnCount >= TURN_MIN_COLUMNS && rowCount > 0 && rowCount <= TURN_MAX_ROWS;
}

/* Survey columns that hold short codes, dates and shares ("EO 25-34",
   "2025-11-26", "1 part in 33,000") besides the ones format.js isNoWrapColumn knows. Kept on one line, so
   they never break at the hyphen; the long words beside them take the rest
   of the width. */
const SURVEY_NOWRAP_COLUMNS = new Set(["order", "signed", "gallons", "share", "share_p10"]);
/* An order's end date can carry the date a later order moved it to
   (analysis/declarations.py ends_words): "2026-04-01; extended to 2026-09-01
   by EO 26-09". Each part goes on a line of its own (.lines), so the column
   stays as narrow as a date and takes no width from the words beside it. */
const endsInLines = (text) => text.replace("; extended to ", ";\nextended to\n").replace(" by ", "\nby ");
const keepsOneLine = (key) => isNoWrapColumn(key) || SURVEY_NOWRAP_COLUMNS.has(key);

/* One results table. idPrefix keeps ids unique when a table appears twice on
   a page. A table marked "blanks" leaves a cell empty where its row has no
   value for the column (elsewhere that reads "not available"). One marked
   "stacks" turns each row into a block on a phone (survey.css, section 9), so
   its cells carry their column's name, and the roles that a changed display
   would take from them. */
function tableHtml(table, idPrefix = "table-") {
  if (!table.rows.length) {
    return `<p class="table-empty"><strong>${escapeHtml(table.caption)}:</strong> ${escapeHtml(table.empty || "none found")}</p>`;
  }
  const numeric = new Set(table.columns.filter((c) => isNumericColumn(table.rows, c.key)).map((c) => c.key));
  // Each cell's words and its classes (right-aligned number, kept on one line, "not available").
  const cellOf = (c, row) => {
    const plain = table.blanks && !(c.key in row) ? "" : formatCell(c.key, row[c.key]);
    const text = c.key === "ends" ? endsInLines(plain) : plain;
    const cls = [numeric.has(c.key) ? "num" : "", keepsOneLine(c.key) ? "nowrap" : "", c.key === "ends" ? "lines" : "",
      text === NOT_AVAILABLE ? "na" : ""].filter(Boolean).join(" ");
    return { text, cls };
  };
  const role = (name) => (table.stacks ? ` role="${name}"` : "");
  const head = table.columns.map((c) => `<th scope="col"${role("columnheader")}${numeric.has(c.key) ? ' class="num"' : ""}>${escapeHtml(c.label)}</th>`).join("");
  const body = table.rows.map((row) => `<tr${role("row")}${row.row_id ? ` data-row="${escapeHtml(row.row_id)}"` : ""}>` + table.columns.map((c, i) => {
    const { text, cls } = cellOf(c, row);
    const tag = i === 0 ? 'th scope="row"' : "td";
    const stacked = table.stacks ? `${role(i === 0 ? "rowheader" : "cell")}${i === 0 ? "" : ` data-label="${escapeHtml(c.label)}"`}` : "";
    return `<${tag}${stacked}${cls ? ` class="${cls}"` : ""}>${escapeHtml(text)}</${tag.split(" ")[0]}>`;
  }).join("") + "</tr>").join("");
  // Two-column tables (item and value) sit at a readable width, not the page's.
  const narrow = table.columns.length <= 2 ? " table-wrap--pair" : "";
  const turned = printsTurned(table.columns.length, table.rows.length);
  const wide = `<div class="table-wrap${narrow}${turned ? " table-wrap--wide" : ""}${table.stacks ? " table-wrap--stacks" : ""}" role="region" aria-label="${escapeHtml(table.caption)}" tabindex="0">
    <table id="${idPrefix}${escapeHtml(table.id)}"${role("table")}><caption>${escapeHtml(table.caption)}</caption>
    <thead${role("rowgroup")}><tr${role("row")}>${head}</tr></thead><tbody${role("rowgroup")}>${body}</tbody></table></div>`;
  if (!turned) return wide;
  // The same table turned on its side, for paper only.
  const rowNames = table.rows.map((row) => cellOf(table.columns[0], row).text);
  const lines = table.columns.slice(1).map((c) => [c.label, table.rows.map((row) => cellOf(c, row))]);
  return wide + turnedTableHtml(table.caption, table.columns[0].label, rowNames, lines, `${idPrefix}${table.id}-turned`);
}

/*
  A print-only copy of a wide, short table, turned on its side: each of
  the table's columns becomes a row (its name at the left) and each of its
  rows becomes a column (named by the row's first cell). On screen this
  copy is not shown at all (display: none, so screen readers skip it too);
  on paper the wide table is hidden instead, so each table prints once.
    caption    the table's caption
    corner     the name of the first column (it heads the row names)
    rowNames   the first cell of each original row
    lines      [column name, [{ text, cls } for each original row]]
    id         the copy's own id
*/
function turnedTableHtml(caption, corner, rowNames, lines, id) {
  const head = `<th scope="col">${escapeHtml(corner)}</th>` + rowNames.map((n) => `<th scope="col">${escapeHtml(n)}</th>`).join("");
  // Each record's values now run down a column, so numbers are set left like the words beside them.
  const cell = (c) => {
    const cls = String(c.cls || "").replace(/\bnum\b/, "").trim();
    return `<td${cls ? ` class="${cls}"` : ""}>${escapeHtml(c.text)}</td>`;
  };
  const body = lines.map(([name, cells]) => `<tr><th scope="row">${escapeHtml(name)}</th>${cells.map(cell).join("")}</tr>`).join("");
  return `<div class="table-wrap table-wrap--turned">
    <table id="${escapeHtml(id)}"><caption>${escapeHtml(caption)}</caption>
    <thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

/*
  The engine's table of flow percentiles by month (one row per gage and
  month) set with one row per month and each gage's percentiles side by
  side, so the gages' months line up and the table takes half the rows.
  Every value is kept. What would be the same in every row (the one gage, a
  gage's one period) is said once, in the caption. With more than two gages,
  or two gages and more than one period, the table is returned as it is.
*/
function monthsSideBySide(table) {
  const gages = [...new Set(table.rows.map((r) => r.gage))];
  const months = [...new Set(table.rows.map((r) => r.month))];
  const periods = gages.map((g) => [...new Set(table.rows.filter((r) => r.gage === g).map((r) => r.period))]);
  const onePeriod = periods.every((p) => p.length === 1 && p[0]);
  const caption = `${table.caption}: ${gages.map((g, i) => (onePeriod ? `${g}, ${periods[i][0].replace(/^./, (c) => c.toLowerCase())}` : g)).join(onePeriod ? "; and " : " and ")}`;
  const values = table.columns.filter((c) => c.key !== "gage" && c.key !== "month" && !(onePeriod && c.key === "period"));
  if (gages.length === 1) return { ...table, caption, columns: [table.columns.find((c) => c.key === "month"), ...values] };
  if (gages.length !== 2 || table.rows.length !== gages.length * months.length) return table;
  // A short name for each gage ("Kansas City" from "Missouri River at Kansas City, MO").
  const short = (g) => String(g || "").replace(/^.* (at|near|above|below) /, "").replace(/, [A-Z]{2}$/, "");
  const columns = [{ key: "month", label: "Month" }];
  gages.forEach((g, i) => values.forEach((c) => columns.push({ key: `g${i}_${c.key}`, label: `${short(g)}: ${c.label}` })));
  const rows = months.map((m) => {
    const row = { month: m };
    gages.forEach((g, i) => {
      const found = table.rows.find((r) => r.gage === g && r.month === m) || {};
      values.forEach((c) => { row[`g${i}_${c.key}`] = found[c.key]; });
    });
    return row;
  });
  return { ...table, caption, columns, rows };
}

// ---- Sources and notes ----------------------------------------------------------------------------

/* The date words for one source: the date of its data, "live", or the day
   it was downloaded when the source publishes no date. */
function sourceDateText(s) {
  return s.data_date ? `data of ${dayText(s.data_date)}`
    : s.retrieved === "live" ? "live at query time"
    : s.retrieved ? `source publishes no data date; downloaded ${dayText(s.retrieved)}`
    : `date ${NOT_AVAILABLE}`;
}

/* Sources and dates under one part of the drought section. Some sources
   publish no date for their data; for those the list says so and gives the day
   this site downloaded them, so every number still has a date. */
function sourcesHtml(sources) {
  if (!sources || !sources.length) return "";
  const seen = new Set();
  const items = sources.filter((s) => s && !seen.has(`${s.name}|${s.publisher}`) && seen.add(`${s.name}|${s.publisher}`))
    .map((s) => `<li>${escapeHtml(s.name)}${s.publisher ? `, ${escapeHtml(s.publisher)}` : ""}: ${escapeHtml(sourceDateText(s))}</li>`).join("");
  return `<details class="sources"><summary>Sources and dates</summary><ul>${items}</ul></details>`;
}

/* A note that quotes the statute ("§ 640.406.12: “...”") is set as a
   quotation with its citation and a link to the public text; other notes stay
   a plain list item. The quoted words are kept exactly as the engine gives
   them (copied from the statute). */
const QUOTE_NOTE = /^(§ 640\.406[^:]*):\s*“([\s\S]+)”$/;
/* A section's notes as HTML: statute quotations as quotations with their citation, the rest as a
   list. */
function notesHtml(notes) {
  const quotes = [], plain = [];
  for (const note of notes || []) {
    const m = QUOTE_NOTE.exec(note);
    if (m) quotes.push(`<blockquote class="statute-quote" cite="${STATUTE_URL}"><p>“${escapeHtml(m[2])}”</p>
        <p class="statute-quote__cite">${escapeHtml(m[1])} RSMo (<a href="${STATUTE_URL}">Missouri Revisor of Statutes</a>)</p></blockquote>`);
    else plain.push(`<li>${escapeHtml(note)}</li>`);
  }
  return quotes.join("") + (plain.length ? `<ul class="notes">${plain.join("")}</ul>` : "");
}

/* The date a group's data describe, for its subtitle: the newest data date
   of its sections' sources (or null). */
function groupDate(sections) {
  const dates = sections.flatMap((s) => (s.sources || []).map((x) => x.data_date || (x.retrieved !== "live" ? x.retrieved : null)))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ""))).sort();
  return dates.length ? dates[dates.length - 1] : null;
}

// ---- The survey map's key and caption ------------------------------------------------------------------

/*
  The survey map's key: two ruled tables. The first names what is drawn for
  the survey itself (the point, other points, the place of use and the line
  to it, the 30-mile band, the search radius and the river); the second
  counts the features the map shows. report: a finished survey, or null
  before one runs (then the key lists every symbol, without counts). After a
  survey, only what this map draws is listed; the zero counts are in Appendix
  B6. view: the finished map's bounds (Leaflet); a feature outside the picture,
  such as an observation well miles away, is not counted as on the map. The symbols come from LEGEND_ITEMS and COLORS in mapview.js, which also
  draws the map, so the key and the map can never differ.
*/
function surveyKeyHtml(report, view = null) {
  const mapData = report ? report.map : null;
  const request = report ? report.request : null;
  const points = (report && report.scenario && report.scenario.points) || [];
  const others = points.filter((p) => p.role === "withdrawal" && !p.main);
  const numbers = others.map((p) => p.label.replace("Withdrawal ", ""));
  const othersName = numbers.length < 2 ? `Withdrawal ${numbers[0]}` : `Withdrawals ${numbers.slice(0, -1).join(", ")} and ${numbers[numbers.length - 1]}`;
  const endUse = points.find((p) => p.role === "end_use");
  const item = (key) => LEGEND_ITEMS.find((i) => i.key === key) || { svg: "", text: key };
  const drawn = (line) => Array.isArray(line) && line.length > 1;
  const radiusSvg = `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="7.5" fill="${COLORS.navy}" fill-opacity="0.08" stroke="${COLORS.navy}" stroke-width="2"/></svg>`;
  const coords = (p) => `${Number(p.lat).toFixed(5)}, ${Number(p.lon).toFixed(5)}`.replace(/-/g, "−");
  const between = report && report.border && report.border.main_to_end_use_miles;
  // [symbol, name, setting, whether this map draws it]
  const survey = [
    [item("site").svg, others.length ? "Withdrawal 1" : "This point", request ? coords(request) : "the point you place", true],
    [item("withdrawal").svg, others.length ? othersName : "Other withdrawal points", report ? "" : "up to 4, numbered", !report || others.length > 0],
    [item("end_use").svg, "Place of use", report ? (endUse ? coords(endUse) : "") : "optional", !report || Boolean(endUse)],
    [item("end_use_line").svg, "Straight line to the place of use", report ? `${Number(between || 0).toFixed(1)} miles` : "from the point", !report || (Boolean(endUse) && between != null)],
    [item("band").svg, item("band").text, "both sides of the line", true],
    [radiusSvg, "Search radius", request ? `${request.radius_mi} miles` : "set in the form", true],
    [item("up_line").svg, item("up_line").text, request ? `traced up to ${request.trace_mi} miles` : "traced from the point", !report || drawn(mapData.up_line)],
    [item("down_line").svg, item("down_line").text, request ? `traced up to ${request.trace_mi} miles` : "traced from the point", !report || drawn(mapData.down_line)],
  ].filter(([, , , shown]) => shown);
  const counted = ["gage", "dam", "plant", "obs_well"]
    .map((layer) => ({ svg: item(layer).svg, name: item(layer).text, n: mapData ? mapData.points.filter((p) => p.layer === layer && (!view || view.contains([p.lat, p.lon]))).length : null }))
    .filter((r) => r.n !== 0);
  const row = (svg, name, range, countCell) => `<tr><td class="hub-keytable__symbol">${svg}</td>
      <th scope="row"><span class="hub-keytable__name">${escapeHtml(name)}</span>${range ? `<span class="hub-keytable__range">${escapeHtml(range)}</span>` : ""}</th>${countCell}</tr>`;
  const features = counted.length ? `<table class="hub-keytable"><caption class="visually-hidden">Map key: features on the map, with how many of each</caption>
        <thead><tr><td></td><th scope="col">Feature</th><th scope="col" class="num">On the map</th></tr></thead>
        <tbody>${counted.map((r) => row(r.svg, r.name, "", `<td class="num">${r.n === null ? "" : r.n.toLocaleString("en-US")}</td>`)).join("")}</tbody></table>` : "";
  return `<div class="hub-keypair">
      <table class="hub-keytable"><caption class="visually-hidden">Map key: the points, the 30-mile band and the river</caption>
        <thead><tr><td></td><th scope="col">Drawn for this survey</th></tr></thead>
        <tbody>${survey.map(([svg, name, range]) => row(svg, name, range, "")).join("")}</tbody></table>
      ${features}
    </div>`;
}

/* The survey map's title and caption: what the survey searched, and what it
   found (each record once, as the map draws it). */
const SURVEY_MAP_TITLE = "The point and what is around it.";
function surveyMapCaption(report) {
  const mapData = report.map;
  const drawn = (line) => Array.isArray(line) && line.length > 1;
  const river = drawn(mapData.up_line) || drawn(mapData.down_line);
  const names = { gage: "streamgage", dam: "dam", plant: "power plant", obs_well: "observation well" };
  // An observation well listed from outside the circle was not found by the search; wells_note says how far it is.
  const wellsInside = !mapData.wells_note;
  const found = Object.entries(names)
    .map(([layer, name]) => [layer === "obs_well" && !wellsInside ? 0 : mapData.points.filter((p) => p.layer === layer).length, name])
    .filter(([n]) => n).map(([n, name]) => HubGraphics.words.count(n, name));
  const list = found.length < 2 ? found.join("") : `${found.slice(0, -1).join(", ")} and ${found[found.length - 1]}`;
  const miles = (v) => `${v} mile${v <= 1 ? "" : "s"}`;
  const main = ((report.border && report.border.points) || [])[0] || {};
  return [
    `The survey searched ${miles(mapData.radius_mi)} around the point${river ? ` and ${report.request.trace_mi} river miles ${mapData.down_only ? "down" : "each way"}` : ""}.`,
    found.length ? `It found ${list}.` : `It found no streamgage, dam${wellsInside ? ", power plant or observation well" : " or power plant"}.`,
    mapData.wells_note,
    river ? "" : `The river is not drawn: the USGS river service ${mapData.offline ? "needs an internet connection" : "did not answer"}.`,
    "The small map shows the 30-mile band.",
    // The main map reaches the band only when the band is near the point.
    main.miles_to_line != null && main.miles_to_line <= 40 ? "It is also the pale tint on the main map." : "",
    "River trace: U.S. Geological Survey. County and state lines: U.S. Census Bureau.",
  ].filter(Boolean).join(" ");
}

/* Put the small map of Missouri (the band and the points) above the map's
   key. host: the key's container. A missing outline file leaves it out. */
function addStateInset(host, report) {
  if (!host || !report) return;
  const points = ((report.scenario && report.scenario.points) || []).filter((p) => p.role === "withdrawal");
  siteFile("missouri_outline.geojson").then((outline) => {
    const inset = window.HubGraphics && HubGraphics.stateInset(outline, points);
    for (const old of host.querySelectorAll(".hg-inset")) old.remove();
    if (inset) host.prepend(inset);
  }).catch(() => {});
}

// ---- Making elements ------------------------------------------------------------------------------------

/* Make an HTML element from markup text (one top-level element). */
function nodeFromHtml(markup) {
  const box = document.createElement("div");
  box.innerHTML = markup.trim();
  return box.firstElementChild;
}

/* Every element of some markup, as a list. */
function nodesFromHtml(markup) {
  const box = document.createElement("div");
  box.innerHTML = markup;
  return [...box.children];
}

/* "Section 2" or "Appendix B2" as a link to that part of this report. */
function partLink(no, idPrefix) {
  const part = [...REPORT_GROUPS, ...APPENDICES, ...TABLE_PARTS].find((p) => p.no === no);
  return `<a href="#${idPrefix}group-${part.id}">${/^\d/.test(no) ? "Section" : "Appendix"} ${no}</a>`;
}

/* A part's heading: its number ("2.", "Appendix B.", "B2."), its title and, for a draft part, the red Draft stamp. */
function partTitleHtml(part) {
  const stamp = part.draft ? ' <span class="at-draft">Draft</span>' : "";
  return `<span class="report-no">${APPENDICES.includes(part) ? "Appendix " : ""}${escapeHtml(part.no)}.</span> ${escapeHtml(part.title)}${stamp}`;
}

// ---- The whole report --------------------------------------------------------------------------------------

/*
  The whole report as a DOM element (the figures are DOM elements). Options:
    level     heading level of page one and of each section's title
    idPrefix  added to every id, so a page can hold two reports
    compare   { saved, rows } when the survey is a saved survey run again:
              "What changed since this survey was saved" follows page one
    paper     true for the printable report (report.html): the survey map is
              Figure 1 in section 1 (the tab shows it above the report), and
              the appendices start open
  The drawdown places stay marked until mountSurveyDrawdown is called, once
  the report is on the page. Returns a <div class="survey-groups">.
*/
function surveyReportNode(report, options = {}) {
  const root = surveyReportRoot();
  for (const make of surveyReportParts(report, options)) root.append(make());
  return root;
}
function surveyReportRoot() {
  const root = document.createElement("div");
  root.className = "survey-groups";
  return root;
}

/* The same report as a list of functions, one for each part from the top down; each makes its part when called. The tab calls
   them one at a time and lets the page answer in between (js/survey.js). They are called in order: the sections hand on tables
   to the appendices. */
function surveyReportParts(report, { level = 3, idPrefix = "", compare = null, paper = false } = {}) {
  // What the sections hand on to the appendices: each figure's own tables and notes.
  const ctx = { report, level, idPrefix, paper, tables: { "tables-b1": [], "tables-b2": [], "tables-b3": [], months: [] },
    engine: new Map(report.sections.map((s) => [s.id, s])) };
  const fill = { evidence: evidenceParts, tables: tablesParts, months: monthsParts, sources: sourcesParts, methods: methodsParts };
  const makers = [
    () => pageOneNode(ctx),
    () => contentsNode(ctx),
    ...(compare && Array.isArray(compare.rows) ? [() => compareNode(compare, ctx)] : []),
    ...REPORT_GROUPS.map((group) => () => sectionNode(group, ctx)),
    ...APPENDICES.map((appendix) => () => appendixNode(appendix, fill[appendix.id](ctx), ctx)),
  ];
  return makers.map((make) => () => { const part = make(); markFigures(part); return part; });
}

/* Let the page answer clicks and draw before going on. Not setTimeout, which browsers slow down in a tab left in the background. */
function nextTurn() {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => { channel.port1.close(); resolve(); };
    channel.port2.postMessage(null);
  });
}

const heading = (level) => `h${Math.min(6, level)}`;

/* What a survey is called wherever it is named: the river, the town near the point and the county. */
function surveyTitle(report) {
  return (report.front && report.front.title) || report.title;
}

/*
  Page one: the question, the what-if notice, the amount, six answers and
  what is missing. The drawdown row waits for the drawdown run (fillDrawdown);
  the section carries data-ready="true" once every row has its answer.
*/
function pageOneNode(ctx) {
  const { report, level, idPrefix } = ctx;
  const h = heading(level), h3 = heading(level + 1);
  const front = report.front;
  // Each part's role is written out, because on a phone the rows are set as blocks (css/survey.css), which would drop it.
  const row = (r) => `<tr role="row"><th scope="row" role="rowheader">${escapeHtml(r.question)}</th>
      <td role="cell" data-answer="${r.id}">${answerHtml(r)}</td>
      <td role="cell">${partLink(r.section, idPrefix)}<small>${r.id === "border" && ctx.paper ? "has the map. " : ""}${escapeHtml(lawWords(r.law))}</small></td></tr>`;
  const box = nodeFromHtml(`<section class="rp-one" id="${idPrefix}page-one" aria-labelledby="${idPrefix}page-one-h">
      <${h} id="${idPrefix}page-one-h" class="rp-one__title" tabindex="-1">Site survey: ${escapeHtml(surveyTitle(report))}</${h}>
      <p class="rp-one__ask">${escapeHtml(front.question)}</p>
      <p class="rp-one__amount">${escapeHtml(front.amount)}</p>
      <p class="rp-one__about"><strong>${escapeHtml(front.notice.lead)}</strong> ${escapeHtml(front.notice.text)}</p>
      <${h3} id="${idPrefix}page-one-answers">What the public record shows</${h3}>
      <table class="rp-answers" role="table" aria-labelledby="${idPrefix}page-one-answers">
        <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Question</th><th scope="col" role="columnheader">Answer</th><th scope="col" role="columnheader">Read more</th></tr></thead>
        <tbody role="rowgroup">${report.answers.map(row).join("")}</tbody></table>
      <${h3}>What is missing, and who has it</${h3}>
      <ul class="rp-one__missing">${report.missing.map((m) => `<li><strong>${escapeHtml(m.lead)}</strong> ${escapeHtml(m.text)}</li>`).join("")}</ul>
      <p class="rp-one__foot">${reportMadeText(report)}<span class="rp-one__next"> Next: sections ${numberLink("1", idPrefix)} to ${numberLink("6", idPrefix)}. Appendices: ${APPENDICES.map((a) => `${numberLink(a.no, idPrefix)} ${a.short}`).join(", ")}.</span></p>
    </section>`);
  // The drawdown draft sentence heads every printed page; on the tab it stands here, above the drawdown answer.
  if (!ctx.paper && drawdownSettings(report.entered || report.request).enabled) box.querySelector(".rp-answers").before(drawdownNotice());
  return box;
}

/* "law 4(1)" for a reader who has not met it: "Law: part 4(1)". */
function lawWords(law) {
  const parts = law.replace(/^law /, "");
  return `Law: part${parts.includes(",") ? "s" : ""} ${parts}`;
}

/* A part's number alone, as a link. */
function numberLink(no, idPrefix) {
  return partLink(no, idPrefix).replace(/>(Section|Appendix) /, ">");
}

/* An answer cell: the bold answer, then its facts. */
function answerHtml({ answer, facts }) {
  return `<strong class="rp-answer">${escapeHtml(answer || "Being worked out.")}</strong>${facts && facts.length ? ` <span class="rp-facts">${escapeHtml(facts.join(" "))}</span>` : ""}`;
}

/* When a survey ran, which also tells one from another: "2026-12-31T22:19:00Z" ("" for a survey with no package). */
const reportMade = (report) => (report.package && report.package.saved) || "";

/* "Report made December 31, 2026, 4:19 PM Central.": when the survey ran. */
function reportMadeText(report) {
  const when = new Date(reportMade(report) || Date.now());
  const zone = { timeZone: "America/Chicago" };
  const day = when.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", ...zone });
  return `Report made ${day}, ${when.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", ...zone })} Central.`;
}

/* One line of links to every section and appendix, on screen. On paper page one's last line lists them (.rp-one__next, css/survey.css). */
function contentsNode({ idPrefix }) {
  const link = (p) => `<li><a href="#${idPrefix}group-${p.id}"><span class="report-no">${p.no}</span> ${escapeHtml(p.title)}</a></li>`;
  return nodeFromHtml(`<nav class="report-toc" aria-label="Report sections"><ol>${[...REPORT_GROUPS, ...APPENDICES].map(link).join("")}</ol></nav>`);
}

/* For a comparison with an earlier run: which services did not answer this time, and how many items went from a value to
   "not available" (n), which is no change in the water or the records; "" when every service answered. */
function unansweredText(report, n) {
  if (!report.unanswered) return "";
  const items = n ? ` ${n === 1 ? "1 item that had a value reads" : `${n} items that had a value read`} "not available" now and could not be compared.` : "";
  return `When this survey ran again, ${report.unanswered}.${items} Run it again ${report.run_again || "to retry"}.`;
}

/* "What changed since this survey was saved", when a saved survey was run again. */
function compareNode(compare, { report, level, idPrefix }) {
  const h = heading(level);
  const box = nodeFromHtml(`<section class="report-group report-group--compare" id="${idPrefix}group-compare" aria-labelledby="${idPrefix}group-compare-h">
      <${h} id="${idPrefix}group-compare-h" class="report-group__title">What changed since this survey was saved</${h}>
      <p class="report-group__what">Saved ${escapeHtml(dayText(String(compare.saved || "").slice(0, 10)))}; run again on the data of today. Each data date and key fact, then and now.</p></section>`);
  const none = (value) => value === null || value === NOT_AVAILABLE;
  const unanswered = unansweredText(report, compare.rows.filter((row) => none(row.after) && !none(row.before)).length);
  if (unanswered) box.append(nodeFromHtml(`<p class="report-says"><strong>${escapeHtml(unanswered)}</strong></p>`));
  if (window.HubReviews) box.append(window.HubReviews.renderDiff(compare.rows.map((row) => ({ ...row, item: diffItemText(row.item) }))));
  return box;
}

// ---- Sections 1 to 6 -----------------------------------------------------------------------------------------

/* One section: its number and title, page one's question (section 1's is its
   title), the same bold answer, then what the section holds. */
function sectionNode(group, ctx) {
  const { report, level, idPrefix } = ctx;
  const h = heading(level);
  const row = report.answers.find((r) => r.id === group.id);
  const engine = (group.sections || []).map((id) => ctx.engine.get(id)).filter(Boolean);
  const date = groupDate(engine);
  // With several withdrawal points, the sections after the first one look at the first point only.
  const first = ["river", "uses", "groundwater"].includes(group.id) && withdrawalCount(report) > 1 ? " Withdrawal 1 only." : "";
  const what = group.what ? `${escapeHtml(group.what)}${date ? `; data of <time datetime="${date}">${escapeHtml(dayText(date))}</time>` : ""}` : escapeHtml(row.question) + first;
  const box = nodeFromHtml(`<section class="report-group report-group--${group.id}" id="${idPrefix}group-${group.id}" aria-labelledby="${idPrefix}group-${group.id}-h">
      <div class="report-group__head">
        <${h} id="${idPrefix}group-${group.id}-h" class="report-group__title" tabindex="-1">${partTitleHtml(group)}</${h}>
        ${group.id === "border" ? "" : `<p class="report-group__what">${what}</p>`}
      </div></section>`);
  if (group.id === "drought") {
    box.append(...engine.map((section) => engineSectionNode(section, ctx)));
    return box;
  }
  if (group.id === "drawdown") box.append(...drawdownParts(ctx));
  else {
    box.append(nodeFromHtml(`<p class="report-answer">${escapeHtml(row.answer)}</p>`));
    if (group.id === "river" && row.facts.length) box.append(nodeFromHtml(`<p class="report-facts">${escapeHtml(row.facts.join(" "))}</p>`));
    box.append(...bodyNodes(group.id, report.body[group.id] || [], ctx));
  }
  box.append(nodeFromHtml(`<p class="report-more">Every table: ${partLink(`B${group.no}`, idPrefix)}. Sources and dates: ${partLink("D", idPrefix)}.</p>`));
  return box;
}

/* How many withdrawal points were entered. */
function withdrawalCount(report) {
  return ((report.border && report.border.points) || []).filter((p) => p.role === "withdrawal").length;
}

/* The blocks of a section as elements: sentences in a row run on as one paragraph. */
function bodyNodes(sectionId, blocks, ctx) {
  const nodes = [];
  let paragraph = null;
  for (const block of blocks) {
    if (block.text !== undefined) {
      if (!paragraph) { paragraph = document.createElement("p"); paragraph.className = "report-says"; nodes.push(paragraph); }
      paragraph.append(nodeFromHtml(`<span${block.id ? ` data-block="${escapeHtml(block.id)}"` : ""}>${escapeHtml(block.text)}${block.law ? ` <small class="report-law">(${escapeHtml(block.law)})</small>` : ""}</span>`), " ");
      continue;
    }
    paragraph = null;
    if (block.table) nodes.push(...nodesFromHtml(tableHtml(block.table, `${ctx.idPrefix}table-`)));
    else nodes.push(...figureNodes(block.figure, ctx));
  }
  return nodes;
}

/* What draws each figure of a section, and where its own tables go. */
const BODY_FIGURES = {
  ruler: { draw: "borderRuler", data: "border", tables: "tables-b1" },
  profile: { draw: "riverProfile", data: "profile", tables: "tables-b2" },
  flow: { draw: "flowContext", data: "flow", tables: "tables-b2" },
  wells: { draw: "wellsByBand", data: "wells_bands", tables: "tables-b3" },
};
/* A figure of a section. Its tables and notes go to Appendix B (the flow chart's months and days to C). */
function figureNodes(name, ctx) {
  if (name === "map") return [ctx.paper ? surveyMapFigure(ctx.report) : nodeFromHtml('<p class="report-says">The map is at the top of this page.</p>')];
  const { draw, data, tables } = BODY_FIGURES[name];
  let node = null;
  try {
    node = HubGraphics[draw](ctx.report.graphics[data]);
  } catch (error) {
    console.warn(`Figure "${name}" could not be drawn:`, error);
    return [];
  }
  for (const part of [...node.querySelectorAll(":scope > .hg-table, :scope > .table-wrap, :scope > .hg-details, :scope > .hg-note")]) {
    const monthly = part.matches(".hg-table--months, .hg-table--months-since, .hg-details");
    part.remove();
    ctx.tables[monthly ? "months" : tables].push(part);
  }
  return [node];
}

/* The printable report's survey map (js/report.js draws the map into it), its key and the small map of Missouri. */
function surveyMapFigure(report) {
  return nodeFromHtml(`<figure class="report-figure at-figure">
      <div class="report-frame"><div id="report-map" class="map map--print"></div></div>
      <div class="report-key" id="report-key">${surveyKeyHtml(report)}</div>
      <figcaption class="at-caption"><b class="at-caption__no">Figure.</b> <span class="at-caption__title">${SURVEY_MAP_TITLE}</span> <span class="at-caption__text">${escapeHtml(surveyMapCaption(report))}</span></figcaption>
    </figure>`);
}

/* Section 5: the draft sentence and an empty box for the drawdown engine. */
function drawdownParts({ report }) {
  const dd = drawdownSettings(report.entered || report.request);
  const holder = nodeFromHtml(`<div class="report-drawdown" data-survey-drawdown></div>`);
  if (dd.enabled) holder.append(nodeFromHtml(`<p class="report-drawdown__wait" data-placeholder>Being worked out.</p>`));
  return [drawdownNotice(), holder];
}

/* One of the two drought parts, as the engine wrote it: heading, sentences, tables, notes and sources. */
function engineSectionNode(section, ctx) {
  const h = heading(ctx.level + 1), id = `${ctx.idPrefix}section-${escapeHtml(section.id)}`;
  // The first part has the section's own title, so it needs no second heading (and no second region of that name).
  const same = section.title === "Drought";
  const labelId = `${ctx.idPrefix}heading-${escapeHtml(section.id)}`;
  const box = nodeFromHtml(`<section class="report-section${same ? " report-section--lead" : ""}" id="${id}"${same ? "" : ` aria-labelledby="${labelId}"`}>
      ${same ? "" : `<${h} id="${labelId}">${escapeHtml(section.title)}</${h}>`}</section>`);
  // A sentence that asks the reader to check an order ends with a link to the order (analysis/declarations.py).
  const linkAfter = (line) => (section.links || []).filter((l) => l.after === line)
    .map((l) => ` <a href="${escapeHtml(l.url)}">${escapeHtml(l.text)}</a>.`).join("");
  box.append(...(section.summary || []).map((line) => nodeFromHtml(`<p class="section-summary">${escapeHtml(line)}${linkAfter(line)}</p>`)));
  box.append(...nodesFromHtml(section.tables.map((t) => tableHtml(t, `${ctx.idPrefix}table-`)).join("") + notesHtml(section.notes) + sourcesHtml(section.sources)));
  return box;
}

// ---- The appendices ---------------------------------------------------------------------------------------------

/* One appendix: a folding part with its heading as the summary. Folded on
   the tab until opened; open on the printable report, so all of it prints. */
function appendixNode(appendix, parts, { level, idPrefix, paper }) {
  const h = heading(level);
  const box = nodeFromHtml(`<details class="report-group report-appendix report-group--${appendix.id}" id="${idPrefix}group-${appendix.id}"${paper ? " open" : ""}>
      <summary class="report-group__head"><${h} id="${idPrefix}group-${appendix.id}-h" class="report-group__title" tabindex="-1">${partTitleHtml(appendix)}</${h}></summary>
      <p class="report-group__what">${escapeHtml(appendix.what)}</p></details>`);
  box.append(...parts.filter(Boolean));
  return box;
}

/* Appendix A: the evidence board. */
function evidenceParts({ report, level, idPrefix }) {
  const sections = Object.fromEntries(REPORT_GROUPS.map((g) => [g.id, `${g.no}. ${g.title}`]));
  const board = HubGraphics.evidenceBoard(report.graphics.evidence, { level: level + 1, sections, intro: report.evidence_intro });
  for (const link of board.querySelectorAll('.hg-entry__see a[href^="#"]')) link.setAttribute("href", `#${idPrefix}group-${link.getAttribute("href").slice(1)}`);
  return [board, ...nodesFromHtml(notesHtml((report.sections.find((s) => s.id === "evidence") || {}).notes))];
}

/* Appendix B: every table, in six parts numbered like the sections. */
function tablesParts(ctx) {
  const { report, level, idPrefix } = ctx;
  const h = heading(level + 1);
  // The ruler and its table, when section 1 does not show it.
  const ruler = (report.body.border || []).some((b) => b.figure === "ruler") ? [] : figureNodes("ruler", ctx);
  return TABLE_PARTS.map((part) => {
    const box = nodeFromHtml(`<section class="report-part" id="${idPrefix}group-${part.id}" aria-labelledby="${idPrefix}group-${part.id}-h">
        <${h} id="${idPrefix}group-${part.id}-h" class="report-part__title" tabindex="-1">${partTitleHtml(part)}</${h}></section>`);
    if (part.id === "tables-b1") box.append(...ruler);
    for (const name of part.tables) {
      const table = engineTable(ctx, name);
      if (table) box.append(...nodesFromHtml(tableHtml(name === "scenario/scenario" ? withDrawdownRow(table, report) : table, `${idPrefix}table-`)));
    }
    box.append(...(ctx.tables[part.id] || []));
    if (part.notes) box.append(...nodesFromHtml(notesHtml((ctx.engine.get(part.notes) || {}).notes)));
    if (part.id === "tables-b5") box.append(drawdownNotice(), nodeFromHtml(`<div class="report-drawdown report-drawdown--full" data-survey-drawdown-full><p class="report-drawdown__wait" data-placeholder>Being worked out.</p></div>`));
    return box;
  });
}

/* A table of the engine's result by "section/table", or null. */
function engineTable(ctx, name) {
  const [sectionId, tableId] = name.split("/");
  return ((ctx.engine.get(sectionId) || {}).tables || []).find((t) => t.id === tableId) || null;
}

/* "What was entered", with the drawdown settings, which Python never sees. */
function withDrawdownRow(table, report) {
  const dd = drawdownSettings(report.entered || report.request);
  return { ...table, rows: [...table.rows, { item: "Drawdown (draft)", value: dd.enabled ? `Included: ${drawdownSettingsText(dd)}` : "Not included" }] };
}

/* Appendix C: the usual flows by month, then every daily value (folded, and not printed). */
function monthsParts(ctx) {
  const table = engineTable(ctx, "flow/flow_months");
  const months = (ctx.report.scenario && ctx.report.scenario.months) || [];
  // With all 12 months entered, the engine's table already holds the chart's own months.
  const repeats = table && table.rows.length && months.length >= 12;
  const kept = ctx.tables.months.filter((part) => !(repeats && part.matches(".hg-table--months, .hg-table--months-since")));
  return [...(table ? nodesFromHtml(tableHtml(monthsSideBySide(table), `${ctx.idPrefix}table-`)) : []), ...kept,
    kept.some((part) => part.matches(".hg-details")) && ctx.paper ? nodeFromHtml('<p class="report-says">The daily values behind the flow chart are on the survey page.</p>') : null];
}

/* Appendix D: every source once, with its dates and where it is used; the
   date of every data file the survey read (the same dates a saved survey
   keeps); then the live services, the versions and when it ran. */
function sourcesParts({ report, idPrefix, paper }) {
  const seen = new Map();
  for (const section of report.sections) {
    for (const s of section.sources || []) {
      const key = `${s.name}|${s.publisher || ""}`, used = SECTION_OF[section.id] || section.title;
      if (!seen.has(key)) seen.set(key, { ...s, used: [used] });
      else if (!seen.get(key).used.includes(used)) seen.get(key).used.push(used);
    }
  }
  const sourceRows = [...seen.values()].map((s) => `<tr><th scope="row">${escapeHtml(s.name)}</th><td>${escapeHtml(s.publisher || NOT_AVAILABLE)}</td>
      <td class="nowrap">${s.data_date ? escapeHtml(dayText(s.data_date)) : '<span class="na">none published</span>'}</td>
      <td class="nowrap">${s.retrieved === "live" ? "live" : s.retrieved ? escapeHtml(dayText(s.retrieved)) : `<span class="na">${NOT_AVAILABLE}</span>`}</td>
      <td>${escapeHtml(s.used.sort().join("; "))}</td></tr>`).join("");
  const dates = Object.entries(report.data_dates || {}).sort(([a], [b]) => a.localeCompare(b));
  // One file and its date, as a row header and a cell.
  const datePair = ([file, date]) => `<th scope="row"><code>${escapeHtml(file)}</code></th><td class="nowrap">${date ? escapeHtml(dayText(date)) : `<span class="na">${NOT_AVAILABLE}</span>`}</td>`;
  // On the printable report the list runs in two halves side by side, so its
  // 25 or so files take half the paper; on the tab it is one list.
  const half = paper ? Math.ceil(dates.length / 2) : dates.length;
  const dateRows = dates.slice(0, half).map((d, i) => `<tr>${datePair(d)}${paper ? (dates[half + i] ? datePair(dates[half + i]) : "<td></td><td></td>") : ""}</tr>`).join("");
  const dateHead = `<th scope="col">File</th><th scope="col">Date</th>`.repeat(paper ? 2 : 1);
  return nodesFromHtml(`<div class="table-wrap" role="region" aria-labelledby="${idPrefix}sources-cap" tabindex="0"><table class="sources-table">
        <caption id="${idPrefix}sources-cap">Sources used in this report</caption>
        <thead><tr><th scope="col">Source</th><th scope="col">Publisher</th><th scope="col">Data of</th><th scope="col">Downloaded</th><th scope="col">Used in</th></tr></thead>
        <tbody>${sourceRows}</tbody></table></div>
      ${dates.length ? `<div class="table-wrap table-wrap--fit" role="region" aria-labelledby="${idPrefix}dates-cap" tabindex="0"><table class="dates-table">
        <caption id="${idPrefix}dates-cap">Data files this survey read, with the date of each (kept in a saved survey)</caption>
        <thead><tr>${dateHead}</tr></thead><tbody>${dateRows}</tbody></table></div>` : ""}
      <p class="report-engine">${reportMadeText(report)} Analysis engine ${escapeHtml(report.engine_version || NOT_AVAILABLE)}. Live river trace and flows: U.S. Geological Survey and National Weather Service services, read when the survey ran. Statute: § 640.406 RSMo, <a href="${STATUTE_URL}">Missouri Revisor of Statutes</a>.</p>`);
}

/* Appendix E: how the numbers are made, and what the report cannot say. Plain
   words; details are in docs/METHODS.md, and for drawdown in the Drawdown
   tool's "Methods and math" (drawdown/methods.html). */
const METHOD_NOTES = [
  ["Distances", "Straight-line miles measured on the earth's ellipsoid (WGS 84). Distances to Missouri's state line and to county lines use the U.S. Census Bureau's lines, which are not legal land descriptions; a point within 1 mile of 30 miles, or within 0.25 mile of a county line, is marked for a check against a survey-grade line."],
  ["River miles", "Measured along the river traced by the U.S. Geological Survey's network service, up and down from the point. A gage counts as on the traced line when it lies within 1 mile of it, a plant or dam within half a mile (a plant that names the river as its water source, within 1 mile); a lake counts when its dam lies within 1 mile. The trace starts at the stream that the land at the point drains to. When that stream is more than half a mile away (1 mile for the Missouri and Mississippi, whose lines run down the middle), the report says how far it is, and river miles count from the place on it nearest to the point."],
  ["Which gages are compared", "Only gages on the river at the point: one upstream on the same main stem, or one downstream whose own main stem, traced back up, passes the point. On a side channel of a river, the gages are that river's. A small stream soon runs into a big river; a gage there measures the big river, so it is listed in Appendix B2 and not used. A power plant past the place where the stream runs into a bigger river, or whose own record names that river as its water source, is listed on that river. A gage the trace service leaves out is used when it stands within 1 mile of the line and carries the river's name, or measures the spring that the stream runs from. When the gage measures much less land than drains to the point, the gage on the biggest river that joins between them is named too."],
  ["Low flow", "The driest week expected in about 1 year in 10 (hydrologists call it the 7Q10). First choice: a gage at the point, or else the nearest one on the river, when no large dam stands between them and the land that drains to each is about the same size. Its low flow is worked out from its own daily record. At the point, and below a gaged spring, the value is used as it is. Where large dams control the river, only the years since they were in use count and the value is used as it is; elsewhere it is scaled by the land that drains to each. With no such gage, the report uses the estimate USGS StreamStats gives when the survey runs: an equation made from streams like this one, which assumes no large dam, diversion or wastewater discharge upstream. Below a large dam with no gage there is no value, because the equation does not fit. Appendix B2 has the gage and the years used, or the equation with its inputs, so the value can be worked out again. Where there is no value, the report says why."],
  ["Low flow from a gage's record, step by step", "1. Take the gage's reviewed daily mean flows from USGS (parameter 00060, statistic 00003) for the years given in Appendix B2. 2. Split them into years that run from April 1 to March 31, and leave out any year with a day missing. 3. In each year find the lowest average of 7 days in a row. 4. Take the base-10 logarithms of the yearly lows that are above zero, and find their mean M, their standard deviation S (dividing by n - 1) and their skew G: n / ((n - 1)(n - 2)) times the sum of ((x - M) / S) cubed. 5. The low flow is 10 to the power M + K x S, where K is the Pearson type III frequency factor for the skew G and a chance of 0.1; USGS Bulletin 17B has tables of it. 6. If a share p of the years has a low of zero, use the chance (0.1 - p) / (1 - p) in step 5 instead of 0.1; if p is 0.1 or more, the low flow is zero. This is the method of USGS Scientific Investigations Report 2013-5090."],
  ["Flows", "Flows are provisional until USGS has checked them; percentiles and the lowest flow use reviewed data only. A dry day is one that 1 day in 10 is lower than, counting every reviewed day of that month at the gage in the years shown; the middle flow is the middle one of all the reviewed days in those years. On the Missouri River the report also gives the years since the reservoir system filled in October 1967. The flow at the point is a NOAA National Water Model estimate, not a measurement."],
  ["This amount beside a flow", "\"1 part in 33,000\" means the river carries 33,000 times the amount. Home use for a number of people counts 100 gallons a person a day."],
  ["Lakes", "Percent full is the same reading the Lakes tab shows. Releases are Corps of Engineers values with their own date; the Missouri River system release is the flow from Gavins Point Dam (South Dakota), the last of the Corps' six dams on that river going downstream. A lake level above the top of the conservation pool means the lake is in its flood pool."],
  ["Well records", "Public fields only, counted by distance and by type as filed; owner names and addresses are never shown. A typical value is the middle one. By the state's well rules, a high-yield well's pump can make 70 gallons a minute or more, and a home well's cannot; a shared home well serves more than three connections. A larger depth to water means the water is lower. Public supply wells are counted by county in section 3; when the survey includes drawdown, section 5 maps the ones the department already publishes. Section 3's counts cover only the Missouri part of a circle that crosses the state line; section 5 also counts wells in neighboring states. When no observation well is in the search circle, the nearest within 25 miles are listed, the ones measured in the last 30 days first."],
  ["People and public water", "2020 Census block counts inside the search radius, by each block's interior point. People outside mapped public water service areas are counted as on private wells, at 100 gallons a person a day; most of the mapped areas are EPA estimates, and a home inside one can still use its own well. A water system's population is its whole total, and a system serving several counties counts in each. Water system locations are not shown."],
  ["Drought", "The U.S. Drought Monitor is a weekly map; a governor's executive order is a separate legal act. They are listed separately."],
];
function methodsParts() {
  const draft = (window.HubDraft && window.HubDraft.DRAWDOWN) || "";
  const items = [...METHOD_NOTES,
    ["Drawdown (draft)", `Only when included. Worked out in the browser by the Drawdown tool's own engine for this point, with this amount as the pumping rate. The equations, rules and sources are in its Methods and math page. ${draft}`],
    ["The law and the facts", "Facts from this report filed under the part of § 640.406 RSMo each bears on. Items that turn on information an applicant or staff would supply say \"Not in public data: applicant or staff\"; items for staff and the commission say \"Staff determination\". No item is rated."],
    ["Missing values", "A value that is not available says so, with the reason where one is known; it is never shown as zero."]];
  return nodesFromHtml(`<dl class="method-list">${items.map(([k, v]) => `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`).join("")}</dl>
      <p class="report-methods-link">The drawdown method, for technical reviewers: <a href="drawdown/methods.html">Methods and math</a>.</p>
      <div class="report-about">
        <p><strong>What this report is.</strong> This report gathers public facts that bear on the questions in § 640.406 RSMo (the Water Preservation Act, 2025), with the source and date of each. It describes; it makes no determination about any permit, application or water use, and it rates no scenario and no water user. Statute text is quoted exactly from the <a href="${STATUTE_URL}">Missouri Revisor of Statutes</a>.</p>
        <p>MoDNR Water Resources Center public-data pilot.</p>
      </div>`);
}

// ---- Drawdown: settings, and filling in what the engine says ----------------------------------------------------------

/* The drawdown draft sentence (HubDraft.DRAWDOWN, never retyped) in the
   atlas's red notice, its first word set as the stamp. The words read as
   the whole sentence, word for word. */
function drawdownNotice(sentence = (window.HubDraft && window.HubDraft.DRAWDOWN) || "") {
  const cut = sentence.indexOf(" ");
  const notice = document.createElement("p");
  notice.className = "at-notice report-drawdown__draft";
  notice.setAttribute("role", "note");
  const stamp = document.createElement("span");
  stamp.className = "at-draft";
  stamp.textContent = cut > 0 ? sentence.slice(0, cut) : sentence;
  notice.append(stamp, cut > 0 ? sentence.slice(cut) : "");
  return notice;
}

/*
  Hand the drawdown places to the drawdown engine's part of the survey
  (js/survey-drawdown.js) and, when it is done, put its answer on page one,
  in "Facts at a glance", in Appendix A and where sections 1, 3 and 4 name
  the well (fillDrawdown). root: the element holding the report (and, on the
  tab, the list of answers). Called whether or not the visitor included
  drawdown. Returns a promise that resolves when page one is complete; it never
  rejects, and if the engine's part does nothing the places say so, so the
  report never claims to be working forever.
*/
async function mountSurveyDrawdown(root, survey, { paper = false } = {}) {
  const box = root && root.querySelector("[data-survey-drawdown]");
  if (!box) return;
  const part = window.HubSurveyDrawdown;
  let got = { page_answer: "Not worked out: the drawdown tool did not load.", page_facts: [] };
  try {
    await part[paper ? "print" : "mount"](box, survey, root.querySelector("[data-survey-drawdown-full]"));
    got = await part.run(survey);
  } catch (error) {
    console.warn("The drawdown section could not be drawn:", error);
  }
  if (!box.isConnected) return;   // another survey has replaced this report
  for (const line of root.querySelectorAll(".report-drawdown__wait")) line.textContent = got.page_answer;
  fillDrawdown(root, survey.result, got);
}

/* Put the drawdown run's words in the places that wait for them. */
function fillDrawdown(root, report, got) {
  const row = { answer: got.page_answer, facts: got.page_facts };
  report.answers = report.answers.map((r) => (r.id === "drawdown" ? { ...r, ...row } : r));
  for (const cell of root.querySelectorAll('[data-answer="drawdown"]')) cell.innerHTML = cell.dataset.short === undefined ? answerHtml(row) : escapeHtml(row.answer);
  // Appendix A: whether one well could make the amount, the drop, and how many wells it reaches.
  const facts = { capacity: got.capacity_sentence, answer: got.state === "ready" ? got.page_answer : null, neighbors: got.neighbors };
  for (const line of root.querySelectorAll("[data-from-drawdown]")) {
    const text = facts[line.dataset.fromDrawdown];
    line.textContent = text ? `Drawdown (draft): ${text}` : "";
    line.hidden = !text;
  }
  if (got.state === "ready") {
    const add = (selector, text) => { for (const place of root.querySelectorAll(selector)) if (text) place.append(` ${text}`); };
    // Section 1: the aquifer the well would reach, where none is mapped at the surface.
    for (const cell of root.querySelectorAll('[data-row="aquifer"] td')) if (got.below && cell.textContent.trim() === "None mapped at the surface") cell.textContent = `None mapped at the surface. ${got.below}`;
    add('[data-block="supply-wells"]', "The map in section 5 shows the ones the department already publishes.");
    // Section 4: the observation well is in the same ground as the well in section 5.
    const block = ((report.body && report.body.groundwater) || []).find((b) => b.id === "obs-well");
    const aquifer = String((block && block.aquifer) || "");
    const rock = got.well_group === "OZ", sand = got.well_group === "ALV";
    if (sand && /alluvial/i.test(aquifer)) add('[data-block="obs-well"]', "That observation well is in the same river sand and gravel the well in section 5 would draw from.");
    else if (rock && /ozark/i.test(aquifer)) add('[data-block="obs-well"]', "That observation well is in the same rock the well in section 5 would draw from.");
    else if (sand && /ozark|embayment|mississippian|ordovician/i.test(aquifer) || rock && /alluvial|sand and gravel|embayment/i.test(aquifer)) {
      add('[data-block="obs-well"]', `That observation well is in other ground than the ${rock ? "rock" : "river sand and gravel"} the well in section 5 would draw from.`);
    }
  }
  for (const page of root.querySelectorAll(".rp-one")) page.dataset.ready = "true";
}

/*
  The scenario's drawdown settings, the same however the scenario was
  saved (true or false in older saved surveys; an object now):
    enabled     the visitor included drawdown
    depth_ft    the well depth they gave, or null to let the drawdown
                engine choose the depth a large well there would use
    days        days of pumping: the number they gave; else the months of
                use at 30.4 days a month (when fewer than all 12 are
                chosen); else 180 days
    days_basis  "entered", "months" or "default": where days came from
                (the form leaves the field blank unless it was entered)
*/
const DRAWDOWN_DEFAULT_DAYS = 180;
const DAYS_PER_MONTH = 30.4;
function drawdownSettings(scenario) {
  const s = scenario || {};
  const raw = s.drawdown;
  const given = raw && typeof raw === "object" ? raw : { enabled: raw === true };
  const positive = (v) => (v === null || v === undefined || v === "" || !(Number(v) > 0) ? null : Number(v));
  const depth = positive(given.depth_ft);
  const months = Array.isArray(s.months) ? s.months.filter((m) => Number(m) >= 1 && Number(m) <= 12) : [];
  // Days the visitor typed (a scenario from elsewhere that gives days
  // without saying where they came from counts as typed).
  const typed = given.days_basis === undefined || given.days_basis === "entered";
  let days = typed ? positive(given.days) : null;
  if (days !== null) days = Math.round(days);
  let basis = "entered";
  if (days === null && months.length && months.length < 12) { days = Math.round(months.length * DAYS_PER_MONTH); basis = "months"; }
  if (days === null) { days = DRAWDOWN_DEFAULT_DAYS; basis = "default"; }
  return { enabled: Boolean(given.enabled), depth_ft: depth, days, days_basis: basis };
}

/* The drawdown settings in words: "a well 1,050 ft deep, pumping 180 days (as entered)". */
function drawdownSettingsText(dd) {
  const depth = dd.depth_ft === null ? "a well at the depth the tool suggests"
    : `a well ${dd.depth_ft.toLocaleString("en-US")} ft deep`;
  const why = { entered: "as entered", months: `the months of use at ${DAYS_PER_MONTH} days a month`, default: "the usual time when all 12 months are chosen" }[dd.days_basis] || "as entered";
  return `${depth}, pumping ${dd.days.toLocaleString("en-US")} days (${why})`;
}

// ---- The survey, for the other scripts -----------------------------------------------------------------------------

/*
  The survey as the drawdown part (js/survey-drawdown.js) and the review
  packet (js/survey-packet.js) take it:
    scenario  the scenario as entered, with drawdown set to
              drawdownSettings(...) (lat, lon, gpd, months, radius_mi,
              trace_mi and the rest)
    result    the finished survey (the Python analysis's report, with its
              saved-survey package in result.package)
    address   the survey's own address
              ("#/survey?lat=..&lon=..&gpd=..&section=drawdown"), for the trip back
              from Drawdown: it reopens the tab at section 5
*/
function surveyOf(report) {
  if (!report) return null;
  const entered = report.entered || report.request || {};
  const scenario = { ...entered, drawdown: drawdownSettings(entered) };
  return { scenario, result: report, address: surveyAddress(scenario) };
}

/* A scenario as the settings of the tab's address (js/survey.js, "The address"); what is left at its usual value is not written. */
function settingsOf(s) {
  const point = (p) => `${Number(p.lat).toFixed(5)},${Number(p.lon).toFixed(5)}`;
  const dd = drawdownSettings(s), stated = (v) => (v === "not stated" ? null : v);
  return {
    lat: Number(s.lat).toFixed(5), lon: Number(s.lon).toFixed(5), gpd: s.gpd, radius: s.radius_mi, trace: s.trace_mi,
    months: s.months ? s.months.join(",") : null,
    drawdown: dd.enabled ? "yes" : null, depth: dd.enabled ? dd.depth_ft : null, days: dd.enabled && dd.days_basis === "entered" ? dd.days : null,
    more: (s.withdrawals || []).map(point).join(" "), use: s.end_use ? point(s.end_use) : null, peak: s.peak_gpm,
    source: stated(s.source_type), transport: stated(s.transport),
  };
}

/* The tab's address for a whole scenario, opened at the drawdown section: a new tab has no other way to know it. */
function surveyAddress(scenario) {
  const q = new URLSearchParams();
  if (Number.isFinite(Number(scenario.lat)) && Number.isFinite(Number(scenario.lon))) {
    for (const [key, value] of Object.entries(settingsOf(scenario))) if (value !== null && value !== undefined && value !== "") q.set(key, value);
  }
  q.set("section", "drawdown");
  return `#/survey?${q.toString()}`;
}

/* The id of a part named in an address: an id ("drawdown"), a number of
   today's report ("5", "B2") or an old one ("7.4"). Null when there is none. */
function partIdOf(name) {
  const text = String(name || "");
  const part = [...REPORT_GROUPS, ...APPENDICES, ...TABLE_PARTS].find((p) => p.id === text || p.no === text);
  return part ? part.id : OLD_SECTION_NUMBERS[text] || null;
}

/* The sections and appendices of a finished report, for "The report" list
   beside it: [{ no, id, title, line, draft }], line a short fact for the
   section where one can be said in a few words (null otherwise). */
function reportSections(report) {
  const lines = shortLines(report);
  return [...REPORT_GROUPS, ...APPENDICES].map((g) => ({ no: g.no, id: g.id, title: g.title, draft: Boolean(g.draft), line: lines[g.id] || null }));
}

/* A few words for some sections, from the report's own numbers. */
function shortLines(report) {
  const g = report.graphics || {}, lines = {};
  const main = ((report.border && report.border.points) || []).find((p) => p.main);
  if (main && main.county && Number.isFinite(Number(main.miles_to_line))) lines.border = `${main.county}, ${Number(main.miles_to_line).toFixed(1)} miles from the state line`;
  const flow = g.flow || {};
  if (flow.gage_label && flow.today_cfs !== null && flow.today_cfs !== undefined) lines.river = `${flow.gage_label}: ${HubGraphics.words.cfs(flow.today_cfs)} cfs on ${dayText(flow.today_date)}`;
  else if (g.profile && g.profile.river_name) lines.river = g.profile.river_name;
  const bands = (g.wells_bands && g.wells_bands.bands) || [];
  if (bands.length) lines.uses = `${HubGraphics.words.count(bands.reduce((sum, b) => sum + (Number(b.total) || 0), 0), "well")} on record within ${Math.max(...bands.map((b) => Number(b.to_mi) || 0))} miles`;
  lines.drawdown = drawdownSettings(report.entered || report.request).enabled ? "Worked out by the Drawdown tool's engine" : "Not included in this survey";
  const drought = (report.headline || []).map((line) => /^Drought category at the site on the U\.S\. Drought Monitor map of (.+?): (.+?)\.?$/.exec(line)).find(Boolean);
  if (drought) lines.drought = `${drought[2]}, map of ${drought[1]}`;
  return lines;
}

/* Page one's answers as a short list, each linked to its section: "Facts at a glance" on the tab. */
function glanceHtml(report, idPrefix = "") {
  // With several withdrawal points, every answer after the first is about the first point only.
  const about = (r) => (r.id !== "border" && withdrawalCount(report) > 1 ? " (Withdrawal 1)" : "");
  return `<ol class="glance">${report.answers.map((r) => `<li><a href="#${idPrefix}group-${r.id}">${escapeHtml(r.question + about(r))}</a>
      <span data-answer="${r.id}" data-short>${escapeHtml(r.answer || "Being worked out.")}</span></li>`).join("")}</ol>`;
}

// ---- Figures --------------------------------------------------------------------------------------------------------

/* Mark the report's graphics as numbered figures, beside the survey map and the drawdown figures. */
function markFigures(root) {
  for (const fig of root.querySelectorAll(".hg-figure")) fig.classList.add("at-figure");
}

/*
  Write "Figure N." on every figure of the survey, 1 up in reading order: the
  map, then each section's, then the appendices'. The figures carry no
  data-plate, so the atlas's own numbering (js/atlas.js, one count for each
  tab) leaves them alone. A figure inside a folded appendix counts too, so its
  number is the same on screen and on paper.
*/
function numberFigures(root = document) {
  const figures = [...root.querySelectorAll(".view--survey .at-figure, .print-page .at-figure")];
  figures.forEach((fig, i) => {
    delete fig.dataset.plate;
    fig.dataset.figure = String(i + 1);
    const no = fig.querySelector(":scope > .at-caption .at-caption__no");
    if (no) no.textContent = `Figure ${i + 1}.`;
  });
}

/*
  A link to something inside a folded appendix opens it first (and opens the appendix itself). It listens on the way
  down (true), so the part is open before the shell's own click handler (js/shell.js) scrolls to the place: a place
  inside a closed fold has no position yet.
*/
document.addEventListener("click", (event) => {
  const link = event.target.closest && event.target.closest('a[href^="#"]');
  if (link) unfold(document.getElementById(link.getAttribute("href").slice(1)));
}, true);
/* Open every folded part around an element, and the element when it folds. */
function unfold(target) {
  for (let node = target; node; node = node.parentElement) if (node.tagName === "DETAILS") node.open = true;
}
// Everything prints: folded parts of the printable report open before printing.
window.addEventListener("beforeprint", () => {
  for (const part of document.querySelectorAll(".print-page details.report-appendix")) part.open = true;
});

// ---- Saved surveys: words for key facts ------------------------------------------------------------------------------

/* A key fact's id from a saved survey ("withdrawal_1.miles_to_state_line")
   in plain words ("Withdrawal 1: miles to the state line"). Data file
   names are kept as they are. */
const FACT_WORDS = {
  amount_cfs: "Amount (cfs)", miles_to_state_line: "miles to the state line",
  inside_missouri: "inside Missouri", near_30_miles: "within 1 mile of 30 miles", county: "county",
  miles_to_county_line: "miles to the nearest county line", "flow.gage": "Flow: gage used",
  "low_flow.cfs": "Low flow at the point (cfs)", "low_flow.source": "Low flow: where it comes from", "low_flow.date": "Low flow: date",
  "flow.today_cfs": "Flow: latest day's average (cfs)", "flow.today_date": "Flow: date of the latest day",
  "river.name": "River at the point", "river.records_on_trace": "River: records on the trace",
  "wells.public_supply_in_county": "Wells: public supply records in the county",
  "drawdown.nearest_low_ft": "Drawdown screening: nearest well, low end (ft)",
  "drawdown.nearest_high_ft": "Drawdown screening: nearest well, high end (ft)",
  "declarations.facts": "Drought declarations", "drought.site": "Drought Monitor at the site",
};
/* A saved survey's key fact id in plain words, for the "What changed" table ("wells.0_to_1_mi"
   reads "Well records, 0 to 1 miles"). */
function diffItemText(item) {
  const text = String(item || "");
  if (/^data date: /.test(text)) return `Data date: ${text.slice(11)}`;
  if (text === "engine version") return "Analysis engine version";
  if (FACT_WORDS[text]) return FACT_WORDS[text];
  const band = /^wells\.(\d+)_to_(\d+)_mi$/.exec(text);
  if (band) return `Well records, ${band[1]} to ${band[2]} miles`;
  const point = /^(withdrawal_\d+|end_use)\.(.+)$/.exec(text);
  if (point) {
    const name = point[1] === "end_use" ? "Place of use" : `Withdrawal ${point[1].split("_")[1]}`;
    return `${name}: ${FACT_WORDS[point[2]] || point[2].replace(/_/g, " ")}`;
  }
  return text.replace(/_/g, " ");
}

// ---- The spreadsheet of tables -------------------------------------------------------------------------------------------

/* The part of the report that holds an engine table ("flow", "flow_months"), as it is headed there. */
function partHolding(sectionId, tableId) {
  const part = TABLE_PARTS.find((p) => p.tables.includes(`${sectionId}/${tableId}`));
  if (part) return `Appendix ${part.no}. ${part.title}`;
  if (tableId === "flow_months") return "Appendix C. Flow by month and by day";
  const place = SECTION_OF[sectionId] || "";
  return /^\d/.test(place) ? `Section ${place}` : place || "Other tables";
}

/* Page one and all tables as one CSV file (spreadsheet), each table named by the part of the report that holds it. page: the
   element with the report, for the one table the drawdown engine draws (Appendix B5). */
function reportCsv(report, page) {
  // Text starting with = + - or @ could be read as a formula by a
  // spreadsheet; a leading apostrophe keeps it as plain text. Numbers are left alone.
  const quote = (v) => {
    let text = String(v);
    if (/^[=+\-@]/.test(text) && Number.isNaN(Number(text.replace(/,/g, "")))) text = "'" + text;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const line = (...cells) => cells.map(quote).join(",");
  const dd = drawdownSettings(report.entered || report.request);
  const lines = [quote("MoDNR Water Resources Center public-data pilot: site survey"),
    quote((window.HubDraft && window.HubDraft.SITE) || "DRAFT."),
    quote(`Point ${report.request.lat}, ${report.request.lon}; radius ${report.request.radius_mi} mi; trace ${report.request.trace_mi} mi`),
    quote(`Drawdown: ${dd.enabled ? drawdownSettingsText(dd) : "not included"}`)];
  if (dd.enabled && window.HubDraft) lines.push(quote(window.HubDraft.DRAWDOWN));
  lines.push("", quote(`Page one. ${report.front.question}`), quote(`${report.front.notice.lead} ${report.front.notice.text}`), quote(report.front.amount), line("Question", "Answer", "Facts", "Section"),
    ...report.answers.map((r) => line(r.question, r.answer || "Being worked out.", r.facts.join(" "), r.section)),
    ...report.missing.map((m) => line(m.lead, m.text)));
  const addTable = (name, table) => {
    lines.push("", quote(`${name}: ${table.caption}`), line(...table.columns.map((c) => c.label)));
    if (!table.rows.length) lines.push(quote(table.empty || "none found"));
    // Spreadsheet values: YYYY-MM-DD dates and a plain minus, so they read back as dates and numbers.
    for (const row of table.rows) lines.push(line(...table.columns.map((c) => (table.blanks && !(c.key in row) ? "" : formatCell(c.key, row[c.key], true)))));
  };
  for (const group of REPORT_GROUPS) for (const block of report.body[group.id] || []) if (block.table) addTable(`Section ${group.no}. ${group.title}`, block.table);
  for (const section of report.sections) for (const table of section.tables) addTable(partHolding(section.id, table.id), table);
  if (dd.enabled) {
    const drops = page.querySelector("[data-survey-drawdown-full] .sd-table");
    lines.push("", quote(`Appendix B5. Drawdown (draft): ${drops ? drops.caption.textContent : "the drop at each distance is not in this file, because it had not been worked out"}`));
    for (const row of drops ? drops.rows : []) lines.push(line(...[...row.cells].map((cell) => cell.textContent)));
  }
  // The data files' dates, last.
  const dates = Object.entries(report.data_dates || {});
  if (dates.length) lines.push("", quote("Data files and their dates"), line("File", "Date"), ...dates.sort().map(([file, date]) => line(file, date || NOT_AVAILABLE)));
  return lines.join("\r\n");
}
