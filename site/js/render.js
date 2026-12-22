/*
  Turning a report (from the Python analysis) into HTML.

  Shared by the Site survey tab and the printable report (report.html), so
  both always show the same thing. Every result is a real HTML table with a
  caption and column headers, which screen readers can navigate.

  The survey map's key (surveyKeyHtml) is drawn in the same ruled form as
  the data tabs' map keys (.hub-keytable in css/views.css): each symbol,
  what it is, and how many of each the map shows. Its symbols come from
  LEGEND_ITEMS and COLORS in mapview.js, which also draws the map, so the
  key and the map can never differ.
*/
"use strict";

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
  return `<div class="table-wrap" role="region" aria-label="${escapeHtml(table.caption)}" tabindex="0">
    <table id="${idPrefix}${escapeHtml(table.id)}"><caption>${escapeHtml(table.caption)}</caption>
    <thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

/* Sources and dates for one section. Some sources publish no date for
   their data (county lines, aquifers, well records, public water systems);
   for those the list says so and gives the day this site downloaded them,
   rather than "not available", so every number still has a date. */
function sourcesHtml(sources) {
  if (!sources || !sources.length) return "";
  const items = sources.map((s) => {
    // Dates read "Dec 15, 2026", the same as everywhere else on the site.
    const date = s.data_date ? `data of ${escapeHtml(dayText(s.data_date))}`
      : s.retrieved === "live" ? "live at query time"
      : s.retrieved ? `source publishes no data date; downloaded ${escapeHtml(dayText(s.retrieved))}`
      : `date ${NOT_AVAILABLE}`;
    return `<li>${escapeHtml(s.name)}${s.publisher ? `, ${escapeHtml(s.publisher)}` : ""}: ${date}</li>`;
  }).join("");
  return `<details class="sources"><summary>Sources and dates</summary><ul>${items}</ul></details>`;
}

/*
  The survey map's key: two ruled tables side by side. The first names
  what is drawn for the survey itself (the site, the search radius and the
  river trace, with their settings); the second counts the features the
  map shows. report: a finished survey, or null before one runs (then the
  key lists the symbols, and the counts are left empty).
  A feature type the map shows none of reads "none drawn".
*/
function surveyKeyHtml(report) {
  const mapData = report ? report.map : null;
  const request = report ? report.request : null;
  const item = (key) => LEGEND_ITEMS.find((i) => i.key === key) || { svg: "", text: key };
  const drawn = (line) => Array.isArray(line) && line.length > 1;
  const radiusSvg = `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="7.5" fill="${COLORS.navy}" fill-opacity="0.08" stroke="${COLORS.navy}" stroke-width="2"/></svg>`;
  const traceText = (line) => (!mapData ? "traced from the site" : drawn(line) ? `traced up to ${request.trace_mi} miles` : `trace ${NOT_AVAILABLE}`);
  const survey = [
    { svg: item("site").svg, name: "Site", range: request ? `${Number(request.lat).toFixed(5)}, ${Number(request.lon).toFixed(5)}` : "the point you place" },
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
      <table class="hub-keytable"><caption class="visually-hidden">Map key: the site and its river trace</caption>
        <thead><tr><td></td><th scope="col">Drawn for this survey</th></tr></thead>
        <tbody>${survey.map((r) => row(r, "")).join("")}</tbody></table>
      <table class="hub-keytable"><caption class="visually-hidden">Map key: features on the map, with how many of each</caption>
        <thead><tr><td></td><th scope="col">Feature</th><th scope="col" class="num">On the map</th></tr></thead>
        <tbody>${counted.map((r) => row(r, `<td class="num${r.count === "none drawn" ? " hub-keytable__none" : ""}">${escapeHtml(r.count)}</td>`)).join("")}</tbody></table>
    </div>`;
}

/* The whole report: one block per section. headingLevel is 2 or 3. */
function reportHtml(report, headingLevel = 3) {
  const h = `h${headingLevel}`;
  return report.sections.map((section) => `
    <section class="report-section" id="section-${escapeHtml(section.id)}" aria-labelledby="heading-${escapeHtml(section.id)}">
      <${h} id="heading-${escapeHtml(section.id)}">${escapeHtml(section.title)}</${h}>
      ${section.summary.map((line) => `<p class="section-summary">${escapeHtml(line)}</p>`).join("")}
      ${section.tables.map((table) => tableHtml(table)).join("")}
      ${(section.notes || []).length ? `<ul class="notes">${section.notes.map((n) => `<li>${escapeHtml(n)}</li>`).join("")}</ul>` : ""}
      ${sourcesHtml(section.sources)}
    </section>`).join("");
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
  const lines = [quote("MoDNR Water Resources Center public-data pilot: site report"),
    quote(`Site ${report.request.lat}, ${report.request.lon}; radius ${report.request.radius_mi} mi; trace ${report.request.trace_mi} mi`)];
  for (const section of report.sections) {
    for (const table of section.tables) {
      lines.push("", quote(`${section.title}: ${table.caption}`));
      lines.push(table.columns.map((c) => quote(c.label)).join(","));
      if (!table.rows.length) lines.push(quote(table.empty || "none found"));
      // Spreadsheet values: YYYY-MM-DD dates and a plain minus, so they read back as dates and numbers.
      for (const row of table.rows) lines.push(table.columns.map((c) => quote(formatCell(c.key, row[c.key], true))).join(","));
    }
  }
  return lines.join("\r\n");
}
