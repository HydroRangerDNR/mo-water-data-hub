/*
  Turning a report (from the Python analysis) into HTML.

  Shared by the Site survey tab and the printable report (report.html), so
  both always show the same thing. Every result is a real HTML table with a
  caption and column headers, which screen readers can navigate.

  The report is arranged by the questions a reviewer asks of a scenario
  (REPORT_GROUPS below): scenario and border, river and flow, groundwater
  and wells, drawdown screening (only when it was turned on), drought,
  existing uses, the evidence board, everything found, and the sources and
  data dates. Each group holds the engine's sections for that question,
  with their graphics (drawn by js/graphics.js, each with its own table),
  tables, notes and sources. The words describe; nothing rates the
  scenario or decides anything about a permit.

  The survey map's key (surveyKeyHtml) is drawn in the same ruled form as
  the data tabs' map keys (.hub-keytable in css/views.css): each symbol,
  what it is, and how many of each the map shows. Its symbols come from
  LEGEND_ITEMS and COLORS in mapview.js, which also draws the map, so the
  key and the map can never differ.
*/
"use strict";

// The public text of the statute, which every quotation links to.
const STATUTE_URL = "https://revisor.mo.gov/main/OneSection.aspx?section=640.406";

/*
  The report's groups, in reading order. For each group: its id, title, a
  line saying what it answers, the engine sections it holds (by section
  id, in order), and which graphic goes with which section. Tables listed
  in SCREEN_SKIP are drawn by a graphic with the same rows, so on screen
  and paper they appear once (the CSV keeps every table).
*/
const REPORT_GROUPS = [
  { id: "border", title: "Scenario and border",
    what: "Each point of the scenario, its distance from Missouri's state line and its county",
    sections: ["scenario", "location"] },
  { id: "river", title: "River and flow",
    what: "The traced river by river mile, today's flows and the long-term record",
    sections: ["surface", "river", "flow"] },
  { id: "groundwater", title: "Groundwater and wells",
    what: "Observation wells, well records by distance and the private well estimate",
    sections: ["groundwater", "wells"], borrow: [["uses", "private"]] },
  { id: "drawdown", title: "Drawdown screening",
    what: "Rings of equal estimated drop, a cross-section and every nearby well record, for the main withdrawal point",
    sections: ["drawdown"], optional: true },
  { id: "drought", title: "Drought",
    what: "The weekly Drought Monitor map and the governor's drought orders, as separate facts",
    sections: ["drought", "declarations"] },
  { id: "uses", title: "Existing uses",
    what: "Power plants, public water systems and people near the site",
    sections: ["uses"] },
  { id: "evidence", title: "Evidence board",
    what: "The facts above, filed under the parts of § 640.406 RSMo they bear on; none is rated",
    sections: ["evidence"] },
  { id: "found", title: "Everything found",
    what: "Every record the survey found in the radius and along the river",
    sections: ["search"] },
];
// Graphic(s) drawn at the top of a section, by section id: [HubGraphics function, graphics key].
const SECTION_GRAPHICS = {
  scenario: [["borderRuler", "border"]],
  river: [["riverProfile", "profile"]],
  flow: [["flowContext", "flow"]],
  wells: [["wellsByBand", "wells_bands"]],
  drawdown: [["drawdownPlan", "drawdown"], ["drawdownSection", "drawdown"], ["drawdownTable", "drawdown"]],
  evidence: [["evidenceBoard", "evidence"]],
};
// Tables a graphic already shows in full (with its own table), left out on screen and paper.
const SCREEN_SKIP = new Set(["scenario/border_points", "river/profile", "wells/wells_bands", "wells/wells_public",
  "drawdown/drawdown_wells", "drawdown/drawdown_rings", "evidence/evidence"]);

/* One results table. idPrefix keeps ids unique when a table appears twice on a page. */
function tableHtml(table, idPrefix = "table-") {
  if (!table.rows.length) {
    return `<p class="table-empty"><strong>${escapeHtml(table.caption)}:</strong> ${escapeHtml(table.empty || "none found")}</p>`;
  }
  const numeric = new Set(table.columns.filter((c) => isNumericColumn(table.rows, c.key)).map((c) => c.key));
  const head = table.columns.map((c) => `<th scope="col"${numeric.has(c.key) ? ' class="num"' : ""}>${escapeHtml(c.label)}</th>`).join("");
  const body = table.rows.map((row) => "<tr>" + table.columns.map((c, i) => {
    const text = formatCell(c.key, row[c.key]);
    const cls = [numeric.has(c.key) ? "num" : "", isNoWrapColumn(c.key) ? "nowrap" : "",
      text === NOT_AVAILABLE ? "na" : ""].filter(Boolean).join(" ");
    const tag = i === 0 ? 'th scope="row"' : "td";
    return `<${tag}${cls ? ` class="${cls}"` : ""}>${escapeHtml(text)}</${tag.split(" ")[0]}>`;
  }).join("") + "</tr>").join("");
  // Two-column tables (item and value) sit at a readable width, not the page's.
  const narrow = table.columns.length <= 2 ? " table-wrap--pair" : "";
  return `<div class="table-wrap${narrow}" role="region" aria-label="${escapeHtml(table.caption)}" tabindex="0">
    <table id="${idPrefix}${escapeHtml(table.id)}"><caption>${escapeHtml(table.caption)}</caption>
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

/* A section note that quotes the statute ("§ 640.406.2(1): “...”") is set
   as a quotation with its citation and a link to the public text; other
   notes stay a plain list item. The quoted words are kept exactly as the
   engine gives them (copied from the statute). */
const QUOTE_NOTE = /^(§ 640\.406[^:]*):\s*“([\s\S]+)”$/;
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
  Returns a <div class="survey-groups">.
*/
function surveyReportNode(report, { level = 3, idPrefix = "", compare = null } = {}) {
  const h = (n) => `h${Math.min(6, n)}`;
  const byId = new Map(report.sections.map((s) => [s.id, s]));
  const graphics = report.graphics || {};
  const root = document.createElement("div");
  root.className = "survey-groups";

  // Saved survey run again: what changed comes first.
  if (compare && Array.isArray(compare.rows)) {
    const box = nodeFromHtml(`<section class="report-group report-group--compare" id="${idPrefix}group-compare" aria-labelledby="${idPrefix}group-compare-h">
        <${h(level)} id="${idPrefix}group-compare-h" class="report-group__title">What changed since this survey was saved</${h(level)}>
        <p class="report-group__what">Saved ${escapeHtml(dayText(String(compare.saved || "").slice(0, 10)))}; run again on the data of today. Each data date and key fact, then and now.</p></section>`);
    if (window.HubReviews) box.append(window.HubReviews.renderDiff(compare.rows.map((row) => ({ ...row, item: diffItemText(row.item) }))));
    root.append(box);
  }

  // The groups this report has (drawdown only when it was turned on).
  const groups = REPORT_GROUPS.filter((g) => !g.optional || g.sections.some((id) => byId.has(id)));
  // A short list of the groups, as links, so the reader can jump to one.
  const toc = nodeFromHtml(`<nav class="report-toc" aria-label="Report sections"><ol>${groups.map((g) =>
    `<li><a href="#${idPrefix}group-${g.id}">${escapeHtml(g.title)}</a></li>`).join("")}<li><a href="#${idPrefix}group-sources">Sources and data dates</a></li></ol></nav>`);
  root.append(toc);

  for (const group of groups) {
    const sections = group.sections.map((id) => byId.get(id)).filter(Boolean);
    const date = groupDate(sections);
    const box = nodeFromHtml(`<section class="report-group report-group--${group.id}" id="${idPrefix}group-${group.id}" aria-labelledby="${idPrefix}group-${group.id}-h">
        <div class="report-group__head">
          <${h(level)} id="${idPrefix}group-${group.id}-h" class="report-group__title" tabindex="-1">${escapeHtml(group.title)}</${h(level)}>
          <p class="report-group__what">${escapeHtml(group.what)}${date ? `; data of <time datetime="${date}">${escapeHtml(dayText(date))}</time>` : ""}</p>
        </div></section>`);
    if (group.id === "drawdown") {
      box.append(nodeFromHtml(`<p class="report-screening"><strong>Screening estimate with assumed aquifer values; not a finding.</strong> Turned on in the scenario. The aquifer values are assumed, not measured at the site; an aquifer test would replace them.</p>`));
    }
    for (const section of sections) box.append(sectionNode(section, report, graphics, level + 1, idPrefix, group));
    // Tables borrowed from another section (the private well estimate sits with the wells).
    for (const [sectionId, tableId] of group.borrow || []) {
      const table = (byId.get(sectionId)?.tables || []).find((t) => t.id === tableId);
      if (table) box.append(nodeFromHtml(`<div class="report-borrowed">${tableHtml(table, `${idPrefix}table-`)}</div>`));
    }
    root.append(box);
  }
  root.append(sourcesGroupNode(report, level, idPrefix));
  return root;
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
   sources. */
function sectionNode(section, report, graphics, level, idPrefix, group) {
  const h = `h${Math.min(6, level)}`;
  // A section with the same title as its group (Scenario and border,
  // Drawdown screening) needs no second heading: the group's names it.
  const sameTitle = group && section.title === group.title;
  const labelId = sameTitle ? `${idPrefix}group-${group.id}-h` : `${idPrefix}heading-${escapeHtml(section.id)}`;
  const box = nodeFromHtml(`<section class="report-section${sameTitle ? " report-section--lead" : ""}" id="${idPrefix}section-${escapeHtml(section.id)}" aria-labelledby="${labelId}">
      ${sameTitle ? "" : `<${h} id="${labelId}">${escapeHtml(section.title)}</${h}>`}</section>`);
  for (const line of section.summary || []) {
    if (section.id === "drawdown" && /^Screening estimate/.test(line)) continue; // said once, at the group's head
    box.append(nodeFromHtml(`<p class="section-summary">${escapeHtml(line)}</p>`));
  }
  const G = window.HubGraphics;
  for (const [fn, key] of SECTION_GRAPHICS[section.id] || []) {
    if (!G || typeof G[fn] !== "function") continue;
    let node = null;
    try {
      node = fn === "evidenceBoard" ? G.evidenceBoard(graphics[key], { level: Math.min(6, level + 1) }) : G[fn](graphics[key]);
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
    box.append(node);
  }
  const tables = (section.tables || []).filter((t) => !SCREEN_SKIP.has(`${section.id}/${t.id}`)
    && !(section.id === "uses" && t.id === "private"));
  const rest = tables.map((t) => tableHtml(t, `${idPrefix}table-`)).join("") + notesHtml(section.notes) + sourcesHtml(section.sources);
  const holder = document.createElement("div");
  holder.innerHTML = rest;
  box.append(...holder.childNodes);
  return box;
}

/* Every source of every section once, with its dates, and the date of every
   data file the survey read (the same dates a saved survey keeps). */
function sourcesGroupNode(report, level, idPrefix) {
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
  const dateRows = dates.map(([file, date]) => `<tr><th scope="row"><code>${escapeHtml(file)}</code></th><td class="nowrap">${date ? escapeHtml(dayText(date)) : `<span class="na">${NOT_AVAILABLE}</span>`}</td></tr>`).join("");
  return nodeFromHtml(`<section class="report-group report-group--sources" id="${idPrefix}group-sources" aria-labelledby="${idPrefix}group-sources-h">
      <div class="report-group__head">
        <${h(level)} id="${idPrefix}group-sources-h" class="report-group__title" tabindex="-1">Sources and data dates</${h(level)}>
        <p class="report-group__what">Public data only; each source with the date of its data and the day it was downloaded</p>
      </div>
      <div class="table-wrap" role="region" aria-labelledby="${idPrefix}sources-cap" tabindex="0"><table class="sources-table">
        <caption id="${idPrefix}sources-cap">Sources used in this report</caption>
        <thead><tr><th scope="col">Source</th><th scope="col">Publisher</th><th scope="col">Data of</th><th scope="col">Downloaded</th><th scope="col">Used in</th></tr></thead>
        <tbody>${sourceRows}</tbody></table></div>
      ${dates.length ? `<div class="table-wrap table-wrap--fit" role="region" aria-labelledby="${idPrefix}dates-cap" tabindex="0"><table class="dates-table">
        <caption id="${idPrefix}dates-cap">Data files this survey read, with the date of each (kept in a saved survey)</caption>
        <thead><tr><th scope="col">File</th><th scope="col">Date</th></tr></thead><tbody>${dateRows}</tbody></table></div>` : ""}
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
    quote(`Withdrawal 1 ${report.request.lat}, ${report.request.lon}; radius ${report.request.radius_mi} mi; trace ${report.request.trace_mi} mi`)];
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
