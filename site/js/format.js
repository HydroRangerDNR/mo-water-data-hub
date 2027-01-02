/*
  Formatting helpers shared by the query page and the printable report.

  The one rule that matters most: a missing value is shown as
  "not available", never as zero.
*/
"use strict";

const NOT_AVAILABLE = "not available";

// Columns that hold names or codes, not quantities, so they get no commas.
const CODE_COLUMNS = new Set(["id", "nid", "year", "water_year", "flow_date", "level_date", "value_date", "time", "latest_time"]);

// Columns shown with a fixed number of decimals, the same as the data tabs
// show them (percent full to one decimal, lake levels to the hundredth).
const COLUMN_DIGITS = { pct_full: 1, storage_pct: 1, elev_ft: 2, pool_elev_ft: 2, ft_above_cons_top: 2 };

// A column named "date" or ending in "_date" holds YYYY-MM-DD calendar dates.
const DATE_COLUMN = /(^|_)date$/;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

// Formatters already made, by kind and options. Making one takes far longer than
// using it, and toLocaleString makes a new one at each call.
const FORMATTERS = new Map();
function keptFormatter(Kind, options) {
  const key = Kind.name + JSON.stringify(options);
  if (!FORMATTERS.has(key)) FORMATTERS.set(key, new Kind("en-US", options));
  return FORMATTERS.get(key);
}
/* A number with its commas and from least to most decimals: 1234.5 with (1, 2) is "1,234.5". */
const withDecimals = (value, least, most) => keptFormatter(Intl.NumberFormat, { minimumFractionDigits: least, maximumFractionDigits: most }).format(value);
/* A Date as text, such as calendarText(day, { month: "short" }); always with a timeZone in options. */
const calendarText = (when, options) => keptFormatter(Intl.DateTimeFormat, options).format(when);

/* Turn one table cell into text. key is the column's name.
   On screen, dates read "Dec 15, 2026" and negative numbers use a true
   minus sign, as on the data tabs. forSpreadsheet keeps what a spreadsheet
   can read back: YYYY-MM-DD dates and the ordinary hyphen-minus. */
function formatCell(key, value, forSpreadsheet = false) {
  if (value === null || value === undefined || value === "") return NOT_AVAILABLE;
  if (typeof value === "number") {
    if (CODE_COLUMNS.has(key)) return String(value);
    const abs = Math.abs(value);
    // Small numbers keep a few decimals; large ones are rounded.
    const digits = abs === 0 ? 0 : abs < 0.01 ? 4 : abs < 1 ? 3 : abs < 100 ? 2 : abs < 1000 ? 1 : 0;
    const fixed = COLUMN_DIGITS[key];
    const text = fixed === undefined ? withDecimals(value, 0, digits) : withDecimals(value, fixed, fixed);
    return forSpreadsheet ? text : text.replace(/^-/, "\u2212");
  }
  if (key === "latest_time" || key === "time") return formatTime(value);
  if (!forSpreadsheet && DATE_COLUMN.test(key) && ISO_DAY.test(value)) return dayText(value);
  return String(value);
}

/* A YYYY-MM-DD date as "Dec 15, 2026". Read as a calendar date, so the day
   never shifts with the visitor's time zone. Other text is returned as it is. */
function dayText(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd || ""));
  if (!m) return String(ymd ?? "");
  return calendarText(new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))), { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/* A date-time from a data service, shown in Missouri's time zone. */
function formatTime(text) {
  const when = new Date(text);
  if (Number.isNaN(when.getTime())) return String(text);
  return calendarText(when, { dateStyle: "medium", timeStyle: "short", timeZone: "America/Chicago" }) + " Central";
}

/* True for columns whose values should stay on one line (IDs, dates and
   times), as on the data tabs, so "USGS-06893000" or "Dec 20, 2026" never
   breaks in two. */
function isNoWrapColumn(key) {
  return CODE_COLUMNS.has(key) || DATE_COLUMN.test(key);
}

/* True for columns that should line up as numbers (right aligned). */
function isNumericColumn(rows, key) {
  return !CODE_COLUMNS.has(key) && rows.some((row) => typeof row[key] === "number");
}

/* Make text safe to put inside HTML. */
function escapeHtml(text) {
  return String(text ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
