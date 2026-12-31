/*
  Turning a report (from the Python analysis) into HTML.

  Shared by Plate 7, the Site survey (js/survey.js), and its printable
  report (report.html, js/report.js), so both always show the same thing.
  Every result is a real HTML table with a caption and column headers,
  which screen readers can navigate.

  The report is arranged by the questions a reviewer asks of a scenario
  (REPORT_GROUPS below), numbered as sections of the plate: 7.1 scenario
  and border, 7.2 river and flow, 7.3 groundwater and wells, 7.4 drawdown
  (the drawdown engine shared with Plate 8), 7.5 drought, 7.6 existing
  uses, 7.7 the evidence board, 7.8 everything found and 7.9 the sources
  and data dates. Each group holds the engine's sections for that
  question, with their graphics (drawn by js/graphics.js, each with its
  own table), tables, notes and sources. The words describe; nothing rates
  the scenario or decides anything about a permit.

  Section 7.4 is not drawn from the Python result. The Python drawdown
  screening (analysis/drawdown.py) is no longer asked for (DEC-86); this
  file draws the section's head (its number, title, Draft stamp and the
  drawdown draft sentence, HubDraft.DRAWDOWN) and leaves an empty box,
  which js/survey-drawdown.js (window.HubSurveyDrawdown) fills with the
  shared engine's results: mountSurveyDrawdown below hands it over.

  The survey map's key (surveyKeyHtml) is drawn in the same ruled form as
  the data tabs' map keys (.hub-keytable in css/views.css): each symbol,
  what it is, and how many of each the map shows. Its symbols come from
  LEGEND_ITEMS and COLORS in mapview.js, which also draws the map, so the
  key and the map can never differ.

  Shared helpers for the survey and its parts (used by js/survey.js,
  js/report.js and the section 7.4 and review packet scripts):
    drawdownSettings(scenario)  the scenario's section 7.4 settings,
                                { enabled, depth_ft, days, days_basis }
    surveyOf(report)            { scenario, result, address }, the survey
                                handed to section 7.4 and the review packet
    reportSections(report)      the numbered sections, with a short line
                                for each, for "The report" list on Plate 7
    mountSurveyDrawdown(root, survey, { paper })
                                hands section 7.4's box to HubSurveyDrawdown
    numberFigures(root)         "Figure 7.N." on every figure, in reading order
*/
"use strict";

// The public text of the statute, which every quotation links to.
const STATUTE_URL = "https://revisor.mo.gov/main/OneSection.aspx?section=640.406";

// The plate these sections belong to: section 7.4 is "Plate 7, section 7.4".
const SURVEY_PLATE = 7;

/*
  The report's groups, in reading order. For each group: its section
  number on Plate 7, id, title, a line saying what it answers, the engine
  sections it holds (by section id, in order), and which graphic goes with
  which section. Tables listed in SCREEN_SKIP are drawn by a graphic with
  the same rows, so on screen and paper they appear once (the CSV keeps
  every table). The drawdown group (7.4) holds no Python section: it is
  drawn by the shared drawdown engine (drawdownGroupNode).
*/
const REPORT_GROUPS = [
  { no: "7.1", id: "border", title: "Scenario and border",
    what: "Each point of the scenario, its distance from Missouri's state line and its county",
    sections: ["scenario", "location"] },
  { no: "7.2", id: "river", title: "River and flow",
    what: "The traced river by river mile, today's flows and the long-term record",
    sections: ["surface", "river", "flow"] },
  { no: "7.3", id: "groundwater", title: "Groundwater and wells",
    what: "Observation wells, well records by distance and the private well estimate",
    sections: ["groundwater", "wells"], borrow: [["uses", "private"]] },
  { no: "7.4", id: "drawdown", title: "Drawdown screening", draft: true,
    what: "How far water could drop in wells around the main withdrawal point, from the same drawdown engine as Plate 8",
    sections: [] },
  { no: "7.5", id: "drought", title: "Drought",
    what: "The weekly Drought Monitor map and the governor's drought orders, as separate facts",
    sections: ["drought", "declarations"] },
  { no: "7.6", id: "uses", title: "Existing uses",
    what: "Power plants, public water systems and people near the site",
    sections: ["uses"] },
  { no: "7.7", id: "evidence", title: "Evidence board",
    what: "The facts above, filed under the parts of § 640.406 RSMo they bear on; none is rated",
    sections: ["evidence"] },
  { no: "7.8", id: "found", title: "Everything found",
    what: "Every record the survey found in the radius and along the river",
    sections: ["search"] },
];
// The last section, written by sourcesGroupNode.
const SOURCES_GROUP = { no: "7.9", id: "sources", title: "Sources and data dates" };
// Graphic(s) drawn at the top of a section, by section id: [HubGraphics function, graphics key].
const SECTION_GRAPHICS = {
  scenario: [["borderRuler", "border"]],
  river: [["riverProfile", "profile"]],
  flow: [["flowContext", "flow"]],
  wells: [["wellsByBand", "wells_bands"]],
  evidence: [["evidenceBoard", "evidence"]],
};
// Tables a graphic already shows in full (with its own table), left out on screen and paper.
const SCREEN_SKIP = new Set(["scenario/border_points", "river/profile", "wells/wells_bands", "wells/wells_public",
  "evidence/evidence"]);

/* A table wider than this many columns, with no more than TURN_MAX_ROWS
   rows, is printed turned on its side (see turnedTableHtml), so it fits
   the paper's width. */
const TURN_MIN_COLUMNS = 9;
const TURN_MAX_ROWS = 5;

/* True when a table is wide and short enough to print turned on its side. */
function printsTurned(columnCount, rowCount) {
  return columnCount >= TURN_MIN_COLUMNS && rowCount > 0 && rowCount <= TURN_MAX_ROWS;
}

/* Survey columns that hold short codes and dates ("EO 25-34", "2025-11-26")
   besides the ones format.js isNoWrapColumn knows. Kept on one line, so
   they never break at the hyphen; the long words beside them take the rest
   of the width. */
const SURVEY_NOWRAP_COLUMNS = new Set(["order", "signed", "ends"]);
const keepsOneLine = (key) => isNoWrapColumn(key) || SURVEY_NOWRAP_COLUMNS.has(key);

/* One results table. idPrefix keeps ids unique when a table appears twice on a page. */
function tableHtml(table, idPrefix = "table-") {
  if (!table.rows.length) {
    return `<p class="table-empty"><strong>${escapeHtml(table.caption)}:</strong> ${escapeHtml(table.empty || "none found")}</p>`;
  }
  const numeric = new Set(table.columns.filter((c) => isNumericColumn(table.rows, c.key)).map((c) => c.key));
  // Each cell's words and its classes (right-aligned number, kept on one line, "not available").
  const cellOf = (c, row) => {
    const text = formatCell(c.key, row[c.key]);
    const cls = [numeric.has(c.key) ? "num" : "", keepsOneLine(c.key) ? "nowrap" : "",
      text === NOT_AVAILABLE ? "na" : ""].filter(Boolean).join(" ");
    return { text, cls };
  };
  const head = table.columns.map((c) => `<th scope="col"${numeric.has(c.key) ? ' class="num"' : ""}>${escapeHtml(c.label)}</th>`).join("");
  const body = table.rows.map((row) => "<tr>" + table.columns.map((c, i) => {
    const { text, cls } = cellOf(c, row);
    const tag = i === 0 ? 'th scope="row"' : "td";
    return `<${tag}${cls ? ` class="${cls}"` : ""}>${escapeHtml(text)}</${tag.split(" ")[0]}>`;
  }).join("") + "</tr>").join("");
  // Two-column tables (item and value) sit at a readable width, not the page's.
  const narrow = table.columns.length <= 2 ? " table-wrap--pair" : "";
  const turned = printsTurned(table.columns.length, table.rows.length);
  const wide = `<div class="table-wrap${narrow}${turned ? " table-wrap--wide" : ""}" role="region" aria-label="${escapeHtml(table.caption)}" tabindex="0">
    <table id="${idPrefix}${escapeHtml(table.id)}"><caption>${escapeHtml(table.caption)}</caption>
    <thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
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

/* The date words for one source: the date of its data, "live", or the day
   it was downloaded when the source publishes no date. */
function sourceDateText(s) {
  return s.data_date ? `data of ${dayText(s.data_date)}`
    : s.retrieved === "live" ? "live at query time"
    : s.retrieved ? `source publishes no data date; downloaded ${dayText(s.retrieved)}`
    : `date ${NOT_AVAILABLE}`;
}

/* Sources and dates for one section. Some sources publish no date for
   their data (county lines, aquifers, well records, public water systems);
   for those the list says so and gives the day this site downloaded them,
   rather than "not available", so every number still has a date. */
function sourcesHtml(sources) {
  if (!sources || !sources.length) return "";
  const seen = new Set();
  const items = sources.filter((s) => s && !seen.has(`${s.name}|${s.publisher}`) && seen.add(`${s.name}|${s.publisher}`))
    .map((s) => `<li>${escapeHtml(s.name)}${s.publisher ? `, ${escapeHtml(s.publisher)}` : ""}: ${escapeHtml(sourceDateText(s))}</li>`).join("");
  return `<details class="sources"><summary>Sources and dates</summary><ul>${items}</ul></details>`;
}

/*
  The survey map's key: two ruled tables side by side. The first names
  what is drawn for the survey itself (the main withdrawal point, the other
  withdrawal points, the end use and the line to it, the 30-mile band, the
  search radius and the river trace, with their settings); the second
  counts the features the map shows. report: a finished survey, or null
  before one runs (then the key lists the symbols, and the counts are left
  empty). A feature type the map shows none of reads "none drawn".
*/
function surveyKeyHtml(report) {
  const mapData = report ? report.map : null;
  const request = report ? report.request : null;
  const points = (report && report.scenario && report.scenario.points) || [];
  const others = points.filter((p) => p.role === "withdrawal" && !p.main);
  const endUse = points.find((p) => p.role === "end_use");
  const item = (key) => LEGEND_ITEMS.find((i) => i.key === key) || { svg: "", text: key };
  const drawn = (line) => Array.isArray(line) && line.length > 1;
  const radiusSvg = `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="7.5" fill="${COLORS.navy}" fill-opacity="0.08" stroke="${COLORS.navy}" stroke-width="2"/></svg>`;
  const traceText = (line) => (!mapData ? "traced from the site" : drawn(line) ? `traced up to ${request.trace_mi} miles` : `trace ${NOT_AVAILABLE}`);
  const coords = (p) => `${Number(p.lat).toFixed(5)}, ${Number(p.lon).toFixed(5)}`.replace(/-/g, "−");
  const survey = [
    { svg: item("site").svg, name: "Withdrawal 1 (the site)", range: request ? coords(request) : "the point you place" },
    { svg: item("withdrawal").svg, name: "Other withdrawal points", range: !report ? "up to 4, numbered" : others.length ? others.map((p) => p.label.replace("Withdrawal ", "")).join(", ") : "none entered" },
    { svg: item("end_use").svg, name: item("end_use").text, range: !report ? "optional" : endUse ? coords(endUse) : "none entered" },
    { svg: item("end_use_line").svg, name: item("end_use_line").text, range: !report ? "from the site" : endUse && report.border && report.border.main_to_end_use_miles != null ? `${Number(report.border.main_to_end_use_miles).toFixed(1)} miles` : "none drawn" },
    { svg: item("band").svg, name: item("band").text, range: "both sides of the line" },
    { svg: radiusSvg, name: "Search radius", range: request ? `${request.radius_mi} miles` : "set in the form" },
    { svg: item("up_line").svg, name: item("up_line").text, range: traceText(mapData && mapData.up_line) },
    { svg: item("down_line").svg, name: item("down_line").text, range: traceText(mapData && mapData.down_line) },
  ];
  const counted = ["gage", "dam", "plant", "obs_well"].map((layer) => {
    const n = mapData ? mapData.points.filter((p) => p.layer === layer).length : null;
    return { svg: item(layer).svg, name: item(layer).text, count: n === null ? "" : n ? n.toLocaleString("en-US") : "none drawn" };
  });
  const row = (r, countCell) => `<tr><td class="hub-keytable__symbol">${r.svg}</td>
      <th scope="row"><span class="hub-keytable__name">${escapeHtml(r.name)}</span>${r.range ? `<span class="hub-keytable__range">${escapeHtml(r.range)}</span>` : ""}</th>${countCell}</tr>`;
  return `<div class="hub-keypair">
      <table class="hub-keytable"><caption class="visually-hidden">Map key: the scenario's points, the 30-mile band and the river trace</caption>
        <thead><tr><td></td><th scope="col">Drawn for this survey</th></tr></thead>
        <tbody>${survey.map((r) => row(r, "")).join("")}</tbody></table>
      <table class="hub-keytable"><caption class="visually-hidden">Map key: features on the map, with how many of each</caption>
        <thead><tr><td></td><th scope="col">Feature</th><th scope="col" class="num">On the map</th></tr></thead>
        <tbody>${counted.map((r) => row(r, `<td class="num${r.count === "none drawn" ? " hub-keytable__none" : ""}">${escapeHtml(r.count)}</td>`)).join("")}</tbody></table>
    </div>`;
}

/* The survey map's caption (Figure 7.1 on the plate and on the printed
   report), worded from what the map actually shows: a river is described
   only when its trace is drawn. */
function surveyMapCaption(report) {
  const mapData = report.map;
  const drawn = (line) => Array.isArray(line) && line.length > 1;
  const up = drawn(mapData.up_line), down = drawn(mapData.down_line);
  const points = (report.scenario && report.scenario.points) || [];
  const others = points.filter((p) => p.role === "withdrawal" && !p.main).length;
  const endUse = points.some((p) => p.role === "end_use");
  const shown = ["the main withdrawal point (red ring)", `the ${mapData.radius_mi}-mile search radius`];
  if (others) shown.push(`${others} other withdrawal point${others === 1 ? "" : "s"} (numbered red squares)`);
  if (endUse) shown.push("the end use as entered (dashed red ring), with a dotted straight line to it");
  shown.push("the area within 30 miles of Missouri's state line, on both sides (pale tint)");
  if (up && down) shown.push("the traced river (solid blue upstream, dashed navy downstream)");
  else if (up) shown.push("the traced river upstream (solid blue)");
  else if (down) shown.push("the traced river downstream (dashed navy)");
  const parts = [`Map of ${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}.`];
  if (!up && !down) parts.push("No river is drawn because the river trace was not available for this survey.");
  parts.push(mapData.points.length ? "Every feature on the map is also listed in the tables of this report."
    : "No streamgage, dam, power plant or observation well is drawn.");
  parts.push("River trace: U.S. Geological Survey. County and state lines: U.S. Census Bureau.");
  return parts.join(" ");
}

/* A section note that quotes the statute ("§ 640.406.2(1): “...”") is set
   as a quotation with its citation and a link to the public text; other
   notes stay a plain list item. The quoted words are kept exactly as the
   engine gives them (copied from the statute). */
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

/* Make an HTML element from markup text (one top-level element). */
function nodeFromHtml(markup) {
  const box = document.createElement("div");
  box.innerHTML = markup.trim();
  return box.firstElementChild;
}

/*
  The whole report, arranged by REPORT_GROUPS, as a DOM element (the
  graphics are DOM elements). Options:
    level     heading level of each group's title (sections are one below)
    idPrefix  added to every id, so a page can hold two reports
    compare   { saved, rows } when the survey is a saved survey run again:
              the table "What changed since this survey was saved" comes first
    paper     true for the printable report (report.html): the report is
              laid out for paper (see PAPER below), with an appendix at the
              end holding everything found, the flows for every month and
              the sources and data dates
    toc       true (default) to open with a short list of the sections, as
              links; Plate 7 lists them in its own column instead (false)
  Section 7.4 is drawn with an empty box for the drawdown engine; call
  mountSurveyDrawdown once the report is on the page.
  Returns a <div class="survey-groups">.
*/
function surveyReportNode(report, { level = 3, idPrefix = "", compare = null, paper = false, toc = true } = {}) {
  const h = (n) => `h${Math.min(6, n)}`;
  const byId = new Map(report.sections.map((s) => [s.id, s]));
  const graphics = report.graphics || {};
  const root = document.createElement("div");
  root.className = "survey-groups";
  // On paper, tables that belong in the appendix are gathered here as the
  // groups are built (see sectionNode), then set in the appendix.
  const ctx = { paper, allMonths: scenarioHasAllMonths(report), appendix: [] };

  // Saved survey run again: what changed comes first.
  if (compare && Array.isArray(compare.rows)) {
    const box = nodeFromHtml(`<section class="report-group report-group--compare" id="${idPrefix}group-compare" aria-labelledby="${idPrefix}group-compare-h">
        <${h(level)} id="${idPrefix}group-compare-h" class="report-group__title">What changed since this survey was saved</${h(level)}>
        <p class="report-group__what">Saved ${escapeHtml(dayText(String(compare.saved || "").slice(0, 10)))}; run again on the data of today. Each data date and key fact, then and now.</p></section>`);
    if (window.HubReviews) box.append(window.HubReviews.renderDiff(compare.rows.map((row) => ({ ...row, item: diffItemText(row.item) }))));
    root.append(box);
  }

  // The groups this report has: every group with a section in the result,
  // and 7.4 always (so the numbers never shift). On paper, "Everything
  // found" goes in the appendix instead.
  const groups = REPORT_GROUPS.filter((g) => (g.id === "drawdown" || g.sections.some((id) => byId.has(id))) && !(paper && g.id === "found"));
  // A short list of the groups, as links, so the reader can jump to one.
  if (toc) {
    const tail = paper ? [["appendix", "", "Appendix: everything found, every month, sources"]] : [["sources", SOURCES_GROUP.no, SOURCES_GROUP.title]];
    root.append(nodeFromHtml(`<nav class="report-toc" aria-label="Report sections"><ol>${groups.map((g) =>
      `<li><a href="#${idPrefix}group-${g.id}"><span class="report-no">${g.no}</span> ${escapeHtml(g.title)}</a></li>`).join("")}${tail.map(([id, no, title]) =>
      `<li><a href="#${idPrefix}group-${id}">${no ? `<span class="report-no">${no}</span> ` : ""}${escapeHtml(title)}</a></li>`).join("")}</ol></nav>`));
  }

  for (const group of groups) {
    root.append(group.id === "drawdown" ? drawdownGroupNode(group, report, level, idPrefix) : groupNode(group, report, graphics, level, idPrefix, ctx));
  }
  if (!paper) {
    root.append(sourcesGroupNode(report, level, idPrefix));
    markFigures(root);
    return root;
  }

  // The appendix (paper only): everything found, the flows for every month,
  // then the sources and data dates, each one heading level below "Appendix".
  // report.js adds the method notes at its end.
  const appendix = nodeFromHtml(`<section class="report-group report-group--appendix" id="${idPrefix}group-appendix" aria-labelledby="${idPrefix}group-appendix-h">
      <div class="report-group__head">
        <${h(level)} id="${idPrefix}group-appendix-h" class="report-group__title" tabindex="-1">Appendix</${h(level)}>
        <p class="report-group__what">Every record found, the flows for every month, the sources and data dates, and the method notes</p>
      </div></section>`);
  const found = REPORT_GROUPS.find((g) => g.id === "found");
  if (found.sections.some((id) => byId.has(id))) appendix.append(groupNode(found, report, graphics, level + 1, idPrefix, ctx, true));
  if (ctx.appendix.length) {
    const months = nodeFromHtml(`<section class="report-group report-group--sub report-group--months" id="${idPrefix}group-months" aria-labelledby="${idPrefix}group-months-h">
        <div class="report-group__head">
          <${h(level + 1)} id="${idPrefix}group-months-h" class="report-group__title">Flow for every month</${h(level + 1)}>
          <p class="report-group__what">Daily flow percentiles by month at the gages on the traced river</p>
        </div></section>`);
    for (const item of ctx.appendix) months.append(typeof item === "string" ? nodeFromHtml(item) : item);
    appendix.append(months);
  }
  appendix.append(sourcesGroupNode(report, level + 1, idPrefix, true));
  root.append(appendix);
  markFigures(root);
  return root;
}

/* A group's heading: its section number ("7.4"), its title and, for a
   draft section, the red Draft stamp. */
function groupTitleHtml(group) {
  const stamp = group.draft ? ' <span class="at-draft">Draft</span>' : "";
  return `<span class="report-no">${escapeHtml(group.no)}</span> ${escapeHtml(group.title)}${stamp}`;
}

/*
  Section 7.4, drawdown: the head (number, title, Draft stamp, what it
  shows), the drawdown draft sentence in its red notice, and an empty box
  for the shared drawdown engine (class report-drawdown, filled by
  HubSurveyDrawdown through mountSurveyDrawdown). Until the engine draws,
  the box says what it is waiting for, or that the visitor left the
  section out of this survey.
*/
function drawdownGroupNode(group, report, level, idPrefix) {
  const h = `h${Math.min(6, level)}`;
  const dd = drawdownSettings(report.entered || report.request);
  const box = nodeFromHtml(`<section class="report-group report-group--drawdown" id="${idPrefix}group-drawdown" aria-labelledby="${idPrefix}group-drawdown-h">
      <div class="report-group__head">
        <${h} id="${idPrefix}group-drawdown-h" class="report-group__title" tabindex="-1">${groupTitleHtml(group)}</${h}>
        <p class="report-group__what">${escapeHtml(group.what)}${dd.enabled ? `, after ${escapeHtml(dd.days.toLocaleString("en-US"))} days of pumping` : ""}.</p>
      </div></section>`);
  box.append(drawdownNotice());
  const holder = nodeFromHtml(`<div class="report-drawdown" data-survey-drawdown></div>`);
  holder.append(nodeFromHtml(dd.enabled
    ? `<p class="report-drawdown__wait" data-placeholder>Working out the drawdown at the main withdrawal point with the drawdown engine.</p>`
    : `<p class="report-drawdown__off" data-placeholder>Not included in this survey. To include it, tick "Include section 7.4, drawdown" in the scenario and run the survey again.</p>`));
  box.append(holder);
  return box;
}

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
  Hand section 7.4's box to the drawdown engine's part of the survey
  (js/survey-drawdown.js): HubSurveyDrawdown.mount(box, survey) on Plate 7,
  HubSurveyDrawdown.print(box, survey) on the printable report (paper).
  survey: { scenario, result, address } (surveyOf). It is called whether
  or not the visitor included section 7.4 (survey.scenario.drawdown.enabled);
  the box already holds a line saying which (marked data-placeholder), and
  the drawdown part replaces the box's contents when it draws. If it draws
  nothing (an older copy of that file), the waiting line says the results
  are not available, so the section never claims to be working forever.
*/
function mountSurveyDrawdown(root, survey, { paper = false } = {}) {
  const box = root && root.querySelector("[data-survey-drawdown]");
  if (!box) return null;
  const part = window.HubSurveyDrawdown;
  const call = part && typeof part[paper ? "print" : "mount"] === "function" ? part[paper ? "print" : "mount"] : null;
  const stillWaiting = () => box.querySelector(".report-drawdown__wait[data-placeholder]");
  const giveUp = (why) => {
    const line = stillWaiting();
    if (line) line.textContent = why || "The drawdown results are not available on this page.";
  };
  if (!call) { giveUp(); return null; }
  let out = null;
  try {
    out = call.call(part, box, survey);
  } catch (error) {
    console.warn("Section 7.4 could not be drawn:", error);
    giveUp("The drawdown could not be worked out here. Open the point in Plate 8, Drawdown, instead.");
    return null;
  }
  if (out && typeof out.then === "function") {
    out.then(() => giveUp(), (error) => {
      console.warn("Section 7.4 could not be drawn:", error);
      giveUp("The drawdown could not be worked out here. Open the point in Plate 8, Drawdown, instead.");
    });
  } else {
    giveUp();
  }
  return out;
}

/*
  The scenario's section 7.4 settings, the same however the scenario was
  saved (true or false in older saved surveys; an object now):
    enabled     the visitor included section 7.4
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

/* Section 7.4's settings in words: "a well 1,050 ft deep (as entered),
   pumping 180 days (the usual screening time)". */
function drawdownSettingsText(dd) {
  const depth = dd.depth_ft === null ? "a well at the depth the drawdown engine suggests"
    : `a well ${dd.depth_ft.toLocaleString("en-US")} ft deep`;
  const why = { entered: "as entered", months: `the months of use at ${DAYS_PER_MONTH} days a month`, default: "the usual time when all 12 months are chosen" }[dd.days_basis] || "as entered";
  return `${depth}, pumping ${dd.days.toLocaleString("en-US")} days (${why})`;
}

/*
  The survey as the other parts of Plate 7 take it (section 7.4,
  js/survey-drawdown.js, and the review packet, js/survey-packet.js):
    scenario  the scenario as entered, with drawdown set to
              drawdownSettings(...) (lat, lon, gpd is the amount to compare
              in gallons a day, months, radius_mi, trace_mi and the rest)
    result    the finished survey (the Python analysis's report, with its
              saved-survey package in result.package)
    address   the survey's own address ("#/survey?lat=..&lon=..&section=7.4"),
              for the trip back from Plate 8: it reopens Plate 7 at section 7.4
*/
function surveyOf(report) {
  if (!report) return null;
  const entered = report.entered || report.request || {};
  const scenario = { ...entered, drawdown: drawdownSettings(entered) };
  return { scenario, result: report, address: surveyAddress(scenario) };
}

/* Plate 7's address for a scenario's main point, opened at section 7.4. */
function surveyAddress(scenario) {
  const q = new URLSearchParams();
  const lat = Number(scenario && scenario.lat), lon = Number(scenario && scenario.lon);
  if (Number.isFinite(lat) && Number.isFinite(lon)) { q.set("lat", lat.toFixed(5)); q.set("lon", lon.toFixed(5)); }
  q.set("section", "7.4");
  return `#/survey?${q.toString()}`;
}

/*
  The numbered sections of a finished report, for "The report" list on
  Plate 7: [{ no, id, title, line, draft }], line a short fact for the
  section where one can be said in a few words (null otherwise).
*/
function reportSections(report) {
  const byId = new Set(report.sections.map((s) => s.id));
  const groups = REPORT_GROUPS.filter((g) => g.id === "drawdown" || g.sections.some((id) => byId.has(id)));
  const lines = shortLines(report);
  return [...groups, SOURCES_GROUP].map((g) => ({ no: g.no, id: g.id, title: g.title, draft: Boolean(g.draft), line: lines[g.id] || null }));
}

/* A few words for some sections, from the report's own numbers. */
function shortLines(report) {
  const g = report.graphics || {};
  const lines = {};
  const main = ((report.border && report.border.points) || []).find((p) => p.main);
  if (main && main.county && Number.isFinite(Number(main.miles_to_line))) {
    lines.border = `${main.county}, ${Number(main.miles_to_line).toFixed(1)} miles from the state line`;
  }
  const flow = g.flow || {};
  if (flow.gage_label && flow.today_cfs !== null && flow.today_cfs !== undefined) {
    lines.river = `${flow.gage_label}: ${Number(flow.today_cfs).toLocaleString("en-US")} cfs on ${dayText(flow.today_date)}`;
  } else if (g.profile && g.profile.river_name) {
    lines.river = g.profile.river_name;
  }
  const bands = (g.wells_bands && g.wells_bands.bands) || [];
  if (bands.length) {
    const total = bands.reduce((sum, b) => sum + (Number(b.total) || 0), 0);
    const reach = Math.max(...bands.map((b) => Number(b.to_mi) || 0));
    lines.groundwater = `${total.toLocaleString("en-US")} well record${total === 1 ? "" : "s"} within ${reach} miles`;
  }
  lines.drawdown = drawdownSettings(report.entered || report.request).enabled ? "From the drawdown engine shared with Plate 8" : "Not included in this survey";
  const drought = (report.headline || []).map((line) => /^Drought category at the site on the U\.S\. Drought Monitor map of (.+?): (.+?)\.?$/.exec(line)).find(Boolean);
  if (drought) lines.drought = `${drought[2]}, map of ${drought[1]}`;
  return lines;
}

/* Mark the report's graphics as the plate's numbered figures (the atlas's
   "Figure 7.N.", js/atlas.js), so they share one count with Plate 7's map
   and the figures of section 7.4. */
function markFigures(root) {
  for (const fig of root.querySelectorAll(".hg-figure")) {
    fig.classList.add("at-figure");
    fig.dataset.plate = String(SURVEY_PLATE);
  }
}

/* Write "Figure 7.N." on every numbered figure of the page, in reading
   order (HubAtlas.renumber when the atlas helpers are on the page). */
function numberFigures(root = document) {
  if (window.HubAtlas && typeof window.HubAtlas.renumber === "function") window.HubAtlas.renumber(root);
}

/* True when the scenario covers every month (or names none, which means all). */
function scenarioHasAllMonths(report) {
  const months = (report.graphics && report.graphics.flow && report.graphics.flow.months)
    || (report.scenario && report.scenario.months) || [];
  return !Array.isArray(months) || months.length === 0 || months.length >= 12;
}

/*
  One group of the report (one review question): its head (title, what it
  answers, the date of its data), then its sections. sub: the group sits
  inside the appendix, so it is set as a part of it (class report-group--sub).
*/
function groupNode(group, report, graphics, level, idPrefix, ctx, sub = false) {
  const h = (n) => `h${Math.min(6, n)}`;
  const byId = new Map(report.sections.map((s) => [s.id, s]));
  const sections = group.sections.map((id) => byId.get(id)).filter(Boolean);
  const date = groupDate(sections);
  const box = nodeFromHtml(`<section class="report-group report-group--${group.id}${sub ? " report-group--sub" : ""}" id="${idPrefix}group-${group.id}" aria-labelledby="${idPrefix}group-${group.id}-h">
      <div class="report-group__head">
        <${h(level)} id="${idPrefix}group-${group.id}-h" class="report-group__title" tabindex="-1">${groupTitleHtml(group)}</${h(level)}>
        <p class="report-group__what">${escapeHtml(group.what)}${date ? `; data of <time datetime="${date}">${escapeHtml(dayText(date))}</time>` : ""}</p>
      </div></section>`);
  for (const section of sections) box.append(sectionNode(section, report, graphics, level + 1, idPrefix, group, ctx));
  // Tables borrowed from another section (the private well estimate sits with the wells).
  for (const [sectionId, tableId] of group.borrow || []) {
    const table = (byId.get(sectionId)?.tables || []).find((t) => t.id === tableId);
    if (table) box.append(nodeFromHtml(`<div class="report-borrowed">${tableHtml(table, `${idPrefix}table-`)}</div>`));
  }
  return box;
}

/*
  PAPER: how the printable report differs from the Site survey tab, so it
  fits about a dozen pages without losing a result:
  - The scenario's own table is left out (the cover lists the scenario as entered).
  - The flow percentiles for the scenario's months stay with the flow; when
    the scenario covers every month they are an all-month table and go in
    the appendix instead. The flow chart's own month-by-month table (every
    month at the nearest gage) goes in the appendix, or is left out when
    the engine's table there already holds the same numbers.
  Statute quotations, the per-section source lists and the extra screening
  labels are hidden on paper by the print styles (css/views.css), not here.
*/
const PAPER_SKIP = new Set(["scenario/scenario"]);

/*
  The engine's table of flow percentiles by month (one row per gage and
  month) set for paper with one row per month and each gage's percentiles
  side by side, so the gages' months line up and the table takes half the
  rows. Every value is kept. With one gage (or rows not by gage and month)
  the table is returned as it is.
*/
function monthsSideBySide(table) {
  const gages = [...new Set(table.rows.map((r) => r.gage))];
  const months = [...new Set(table.rows.map((r) => r.month))];
  if (gages.length < 2 || gages.length > 2 || !months.length) return table;
  const values = table.columns.filter((c) => c.key !== "gage" && c.key !== "month");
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
  return { ...table, caption: `${table.caption}: ${gages.join(" and ")}`, columns, rows };
}
/* True when this engine table goes in the printed report's appendix: the flow percentiles by
   month, when the scenario covers every month. */
function paperGoesToAppendix(sectionId, tableId, ctx) {
  return ctx.paper && ctx.allMonths && `${sectionId}/${tableId}` === "flow/flow_months";
}

/* A key fact's id from a saved survey ("withdrawal_1.miles_to_state_line")
   in plain words ("Withdrawal 1: miles to the state line"). Data file
   names are kept as they are. */
const FACT_WORDS = {
  amount_cfs: "Amount to compare (cfs)", miles_to_state_line: "miles to the state line",
  inside_missouri: "inside Missouri", near_30_miles: "within 1 mile of 30 miles", county: "county",
  miles_to_county_line: "miles to the nearest county line", "flow.gage": "Flow: gage used",
  "flow.today_cfs": "Flow: latest daily mean (cfs)", "flow.today_date": "Flow: date of the latest daily mean",
  "river.name": "River traced", "river.records_on_trace": "River: records on the trace",
  "wells.public_supply_in_county": "Wells: public supply records in the county (count only)",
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
    const name = point[1] === "end_use" ? "End use" : `Withdrawal ${point[1].split("_")[1]}`;
    return `${name}: ${FACT_WORDS[point[2]] || point[2].replace(/_/g, " ")}`;
  }
  return text.replace(/_/g, " ");
}

/* One engine section: heading, summary sentences, its graphics, its tables
   (less those a graphic shows), notes (statute quotes as quotations) and
   sources. ctx (from surveyReportNode): { paper, allMonths, appendix }; on
   paper some tables move to the appendix (see PAPER above). */
function sectionNode(section, report, graphics, level, idPrefix, group, ctx = { paper: false, appendix: [] }) {
  const h = `h${Math.min(6, level)}`;
  // A section with the same title as its group (Scenario and border)
  // needs no second heading: the group's names it.
  const sameTitle = group && section.title === group.title;
  const labelId = sameTitle ? `${idPrefix}group-${group.id}-h` : `${idPrefix}heading-${escapeHtml(section.id)}`;
  const box = nodeFromHtml(`<section class="report-section${sameTitle ? " report-section--lead" : ""}" id="${idPrefix}section-${escapeHtml(section.id)}" aria-labelledby="${labelId}">
      ${sameTitle ? "" : `<${h} id="${labelId}">${escapeHtml(section.title)}</${h}>`}</section>`);
  for (const line of section.summary || []) {
    box.append(nodeFromHtml(`<p class="section-summary">${escapeHtml(line)}</p>`));
  }
  const G = window.HubGraphics;
  for (const [fn, key] of SECTION_GRAPHICS[section.id] || []) {
    if (!G || typeof G[fn] !== "function") continue;
    let node = null;
    try {
      node = fn === "evidenceBoard"
        ? G.evidenceBoard(graphics[key], {
          level: Math.min(6, level + 1),
          // Section titles for each entry's "See:" link, and the statute's
          // lead-in to the items of subsection 4 when the engine gives it.
          sections: Object.fromEntries(report.sections.map((s) => [s.id, s.title])),
          intro: graphics.evidence_intro || report.evidence_intro || null,
        })
        : G[fn](graphics[key]);
    } catch (error) {
      console.warn(`Graphic ${fn} could not be drawn:`, error);
    }
    if (!node) continue;
    // The evidence board links each fact to its section: point the links at
    // this page's section ids.
    for (const link of node.querySelectorAll('a[href^="#"]')) {
      const target = link.getAttribute("href").slice(1);
      if (report.sections.some((s) => s.id === target)) link.setAttribute("href", `#${idPrefix}section-${target}`);
    }
    // On paper, the flow chart's table of every month goes in the appendix,
    // or is left out when the engine's table there holds the same numbers.
    const everyMonth = ctx.paper ? node.querySelector(".hg-table--months") : null;
    if (everyMonth) {
      const engineMonths = (section.tables || []).find((t) => t.id === "flow_months");
      if (ctx.allMonths && engineMonths && engineMonths.rows.length) everyMonth.remove();
      else ctx.appendix.push(everyMonth);
    }
    // The months since the reservoir system filled (when given) go in the appendix too.
    const sinceFilled = ctx.paper ? node.querySelector(".hg-table--months-since") : null;
    if (sinceFilled) ctx.appendix.push(sinceFilled);
    box.append(node);
  }
  const tables = (section.tables || []).filter((t) => !SCREEN_SKIP.has(`${section.id}/${t.id}`)
    && !(section.id === "uses" && t.id === "private")
    && !(ctx.paper && PAPER_SKIP.has(`${section.id}/${t.id}`)));
  const html = (t) => tableHtml(t, `${idPrefix}table-`);
  for (const t of tables) if (paperGoesToAppendix(section.id, t.id, ctx)) ctx.appendix.push(tableHtml(monthsSideBySide(t), `${idPrefix}table-`));
  const rest = tables.filter((t) => !paperGoesToAppendix(section.id, t.id, ctx)).map(html).join("") + notesHtml(section.notes) + sourcesHtml(section.sources);
  const holder = document.createElement("div");
  holder.innerHTML = rest;
  box.append(...holder.childNodes);
  return box;
}

/* Every source of every section once, with its dates, and the date of every
   data file the survey read (the same dates a saved survey keeps). sub: it
   sits inside the printable report's appendix (class report-group--sub). */
function sourcesGroupNode(report, level, idPrefix, sub = false) {
  const h = (n) => `h${Math.min(6, n)}`;
  const seen = new Map();
  for (const section of report.sections) {
    for (const s of section.sources || []) {
      const key = `${s.name}|${s.publisher || ""}`;
      if (!seen.has(key)) seen.set(key, { ...s, used: [section.title] });
      else if (!seen.get(key).used.includes(section.title)) seen.get(key).used.push(section.title);
    }
  }
  const sourceRows = [...seen.values()].map((s) => `<tr><th scope="row">${escapeHtml(s.name)}</th><td>${escapeHtml(s.publisher || NOT_AVAILABLE)}</td>
      <td class="nowrap">${s.data_date ? escapeHtml(dayText(s.data_date)) : '<span class="na">none published</span>'}</td>
      <td class="nowrap">${s.retrieved === "live" ? "live" : s.retrieved ? escapeHtml(dayText(s.retrieved)) : `<span class="na">${NOT_AVAILABLE}</span>`}</td>
      <td>${escapeHtml(s.used.join("; "))}</td></tr>`).join("");
  const dates = Object.entries(report.data_dates || {}).sort(([a], [b]) => a.localeCompare(b));
  // One file and its date, as a row header and a cell.
  const datePair = ([file, date]) => `<th scope="row"><code>${escapeHtml(file)}</code></th><td class="nowrap">${date ? escapeHtml(dayText(date)) : `<span class="na">${NOT_AVAILABLE}</span>`}</td>`;
  // In the printed appendix (sub) the list runs in two halves side by side,
  // so its 25 or so files take half the paper; on screen it is one list.
  const half = sub ? Math.ceil(dates.length / 2) : dates.length;
  const dateRows = dates.slice(0, half).map((d, i) => `<tr>${datePair(d)}${sub ? (dates[half + i] ? datePair(dates[half + i]) : "<td></td><td></td>") : ""}</tr>`).join("");
  const dateHead = `<th scope="col">File</th><th scope="col">Date</th>`.repeat(sub ? 2 : 1);
  return nodeFromHtml(`<section class="report-group report-group--sources${sub ? " report-group--sub" : ""}" id="${idPrefix}group-sources" aria-labelledby="${idPrefix}group-sources-h">
      <div class="report-group__head">
        <${h(level)} id="${idPrefix}group-sources-h" class="report-group__title" tabindex="-1">${groupTitleHtml(SOURCES_GROUP)}</${h(level)}>
        <p class="report-group__what">Public data only; each source with the date of its data and the day it was downloaded</p>
      </div>
      <div class="table-wrap" role="region" aria-labelledby="${idPrefix}sources-cap" tabindex="0"><table class="sources-table">
        <caption id="${idPrefix}sources-cap">Sources used in this report</caption>
        <thead><tr><th scope="col">Source</th><th scope="col">Publisher</th><th scope="col">Data of</th><th scope="col">Downloaded</th><th scope="col">Used in</th></tr></thead>
        <tbody>${sourceRows}</tbody></table></div>
      ${dates.length ? `<div class="table-wrap table-wrap--fit" role="region" aria-labelledby="${idPrefix}dates-cap" tabindex="0"><table class="dates-table">
        <caption id="${idPrefix}dates-cap">Data files this survey read, with the date of each (kept in a saved survey)</caption>
        <thead><tr>${dateHead}</tr></thead><tbody>${dateRows}</tbody></table></div>` : ""}
      <p class="report-engine">Analysis engine ${escapeHtml(report.engine_version || NOT_AVAILABLE)}. Live river trace and flows: U.S. Geological Survey and National Weather Service services, read when the survey ran. Statute: § 640.406 RSMo, <a href="${STATUTE_URL}">Missouri Revisor of Statutes</a>.</p>
    </section>`);
}

/* The short "at a glance" list. */
function headlineHtml(report) {
  return `<ul class="headline">${report.headline.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>`;
}

/* All tables as one CSV file (spreadsheet), with section and table names. */
function reportCsv(report) {
  // Text starting with = + - or @ could be read as a formula by a
  // spreadsheet; a leading apostrophe keeps it as plain text. Numbers are left alone.
  const quote = (v) => {
    let text = String(v);
    if (/^[=+\-@]/.test(text) && Number.isNaN(Number(text.replace(/,/g, "")))) text = "'" + text;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const lines = [quote("MoDNR Water Resources Center public-data pilot: site survey"),
    quote((window.HubDraft && window.HubDraft.SITE) || "DRAFT."),
    quote(`Withdrawal 1 ${report.request.lat}, ${report.request.lon}; radius ${report.request.radius_mi} mi; trace ${report.request.trace_mi} mi`)];
  // Section 7.4's settings. Its results come from the drawdown engine on
  // the page (js/survey-drawdown.js), not from these tables.
  const dd = drawdownSettings(report.entered || report.request);
  lines.push(quote(`Section 7.4, drawdown: ${dd.enabled ? drawdownSettingsText(dd) : "not included"}`));
  if (dd.enabled && window.HubDraft) lines.push(quote(window.HubDraft.DRAWDOWN));
  for (const section of report.sections) {
    for (const table of section.tables) {
      lines.push("", quote(`${section.title}: ${table.caption}`));
      lines.push(table.columns.map((c) => quote(c.label)).join(","));
      if (!table.rows.length) lines.push(quote(table.empty || "none found"));
      // Spreadsheet values: YYYY-MM-DD dates and a plain minus, so they read back as dates and numbers.
      for (const row of table.rows) lines.push(table.columns.map((c) => quote(formatCell(c.key, row[c.key], true))).join(","));
    }
  }
  // The data files' dates, last.
  const dates = Object.entries(report.data_dates || {});
  if (dates.length) {
    lines.push("", quote("Data files and their dates"), [quote("File"), quote("Date")].join(","));
    for (const [file, date] of dates.sort()) lines.push([quote(file), quote(date || NOT_AVAILABLE)].join(","));
  }
  return lines.join("\r\n");
}
