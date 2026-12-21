/*
  Formatting helpers shared by the query page and the printable report.

  The one rule that matters most: a missing value is shown as
  "not available", never as zero.
*/
"use strict";

const NOT_AVAILABLE = "not available";

// Columns that hold names or codes, not quantities, so they get no commas.
const CODE_COLUMNS = new Set(["id", "nid", "year", "water_year", "flow_date", "level_date", "value_date", "time", "latest_time"]);

/* Turn one table cell into text. key is the column's name. */
function formatCell(key, value) {
  if (value === null || value === undefined || value === "") return NOT_AVAILABLE;
  if (typeof value === "number") {
    if (CODE_COLUMNS.has(key)) return String(value);
    const abs = Math.abs(value);
    // Small numbers keep a few decimals; large ones are rounded.
    const digits = abs === 0 ? 0 : abs < 0.01 ? 4 : abs < 1 ? 3 : abs < 100 ? 2 : abs < 1000 ? 1 : 0;
    return value.toLocaleString("en-US", { maximumFractionDigits: digits });
  }
  if (key === "latest_time" || key === "time") return formatTime(value);
  return String(value);
}

/* A date-time from a data service, shown in Missouri's time zone. */
function formatTime(text) {
  const when = new Date(text);
  if (Number.isNaN(when.getTime())) return String(text);
  return when.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Chicago" }) + " Central";
}

/* True for columns that should line up as numbers (right aligned). */
function isNumericColumn(rows, key) {
  return !CODE_COLUMNS.has(key) && rows.some((row) => typeof row[key] === "number");
}

/* Make text safe to put inside HTML. */
function escapeHtml(text) {
  return String(text ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
