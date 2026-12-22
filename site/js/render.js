/*
  Turning a report (from the Python analysis) into HTML.

  Shared by the query page and the printable report, so both always show
  the same thing. Every result is a real HTML table with a caption and
  column headers, which screen readers can navigate.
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

/* Sources and dates for one section. */
function sourcesHtml(sources) {
  if (!sources || !sources.length) return "";
  const items = sources.map((s) => {
    // Dates read "Dec 15, 2026", the same as everywhere else on the site.
    const date = s.data_date ? `data of ${escapeHtml(dayText(s.data_date))}`
      : (s.retrieved === "live" ? "live at query time" : `retrieved ${escapeHtml(s.retrieved ? dayText(s.retrieved) : NOT_AVAILABLE)}`);
    return `<li>${escapeHtml(s.name)}${s.publisher ? `, ${escapeHtml(s.publisher)}` : ""}: ${date}</li>`;
  }).join("");
  return `<details class="sources"><summary>Sources and dates</summary><ul>${items}</ul></details>`;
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
