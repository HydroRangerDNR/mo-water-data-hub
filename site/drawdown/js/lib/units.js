// One rule for reading numbers people type or put in an address: units are converted, odd values are never swapped in silence.
//
//   readNumber("1400 gpm", "rate")   -> { value: 2016000, note: "1,400 gallons a minute is 2,016,000 gallons a day." }
//   readNumber("3650", "days")       -> { value: 365, note: "Up to 365 days. Showing 365." }
//   readNumber("abc", "days")        -> { value: null, note: "Not understood: abc" }

/** What each kind of number may be, and how it is named in a message. */
export const LIMITS = {
  rate: { min: 100, max: 20000000, unit: "gallons a day", name: "The amount" }, days: { min: 1, max: 365, unit: "days", name: "Pumping time" },
  depth: { min: 20, max: 3500, unit: "ft", name: "Well depth" }, miles: { min: 0.1, max: 10, unit: "miles", name: "The distance" }, drop: { min: 0.1, max: 200, unit: "ft", name: "Your number" },
  casing: { min: 0, max: 3500, unit: "ft", name: "Casing depth", zero: true }, cut: { min: 0, max: 2000, unit: "ft", name: "The cut", zero: true }, bedrock: { min: 0, max: 2500, unit: "ft", name: "Depth to bedrock", zero: true },
  T: { min: 0.01, max: 2000000, unit: "ft² a day", name: "This value" }, S: { min: 0.0000001, max: 0.4, unit: "", name: "Storage" }, leak: { min: 0, max: 1, unit: "a day", name: "Leakage", zero: true }
};
/** Which kind a scenario value is. */
export const KIND_OF = { rate_gpd: "rate", days: "days", depth_ft: "depth", limit_ft: "drop", casing_ft: "casing", bedrock_ft: "bedrock", T_override: "T", S_override: "S", leakance_override: "leak", radius_mi: "miles", checkMile: "miles" };

const LONG = [[/^(ft|feet|foot|')$/, 1], [/^(in|inch|inches|")$/, 1 / 12], [/^(yd|yards?)$/, 3], [/^(m|meters?|metres?)$/, 3.28084], [/^(mi|miles?)$/, 5280]];
const UNITS = {
  rate: [[/^(gpd|gal(lons?)?|gal(lons?)?( ?\/ ?| per | a )(d|day)|g\/d)$/, 1], [/^(gpm|gal(lons?)?( ?\/ ?| per | a )(m|min|minute))$/, 1440, "gallons a minute"], [/^mgd$/, 1e6, "million gallons a day"], [/^(gph|gal(lons?)?( ?\/ ?| per | an | a )(h|hr|hour))$/, 24, "gallons an hour"], [/^(cfs|cubic feet (per|a) second)$/, 646316.88, "cubic feet a second"]],
  days: [[/^(d|days?)$/, 1], [/^(w|wks?|weeks?)$/, 7, "weeks"], [/^(mo|mos|months?)$/, 30.4167, "months"], [/^(y|yrs?|years?)$/, 365, "years"]],
  miles: [[/^(mi|miles?)$/, 1], [/^(ft|feet|foot|')$/, 1 / 5280, "feet"], [/^(km|kilometers?)$/, 0.621371, "kilometers"]],
  T: [[/^(ft2\/d|ft²\/d|ft2\/day|ft²\/day|ft² a day|square feet a day)$/, 1], [/^(gpd\/ft|gal\/d\/ft)$/, 0.133681, "gallons a day per foot"], [/^(m2\/d|m²\/d|m2\/day)$/, 10.7639, "square meters a day"]],
  S: [], leak: [[/^(1\/d|1\/day|a day|per day)$/, 1]]
};
const BIG = { k: 1e3, thousand: 1e3, m: 1e6, mil: 1e6, million: 1e6, b: 1e9, billion: 1e9 };
const nice = (v) => (Math.abs(v) >= 100 ? Math.round(v).toLocaleString("en-US") : String(+v.toPrecision(3)).includes("e") ? (+v.toPrecision(2)).toFixed(9).replace(/0+$/, "") : String(+v.toPrecision(3)));
const amount = (v, unit) => `${nice(v)}${unit ? " " + (unit === "days" && v === 1 ? "day" : unit === "miles" && v === 1 ? "mile" : v === 1 ? unit.replace(/^(gallon|week|month|year|kilometer)s/, "$1") : unit) : ""}`;

/** Reads what was typed. value is null when it could not be used; note says what was done, in one short sentence, or is empty. */
export function readNumber(text, kind) {
  const limit = LIMITS[kind], raw = String(text ?? "").trim(), odd = { value: null, note: `Not understood: ${raw.slice(0, 24) || "empty"}` };
  const m = raw.toLowerCase().replace(/(\d),(?=\d{3}\b)/g, "$1").match(/^([-+−]?\d*\.?\d+(?:e[-+]?\d+)?)\s*(.*)$/); if (!m) return odd;
  let v = parseFloat(m[1].replace("−", "-")), words = m[2].replace(/\.$/, "").replace(/\s+/g, " ").trim(), said = "";
  if (!Number.isFinite(v)) return odd;
  const list = UNITS[kind] ?? LONG, fits = (w) => list.find(([test]) => test.test(w));
  if (words && !fits(words)) { const [first, ...rest] = words.split(" "); if (kind === "rate" && BIG[first]) { v *= BIG[first]; words = rest.join(" "); } else if (kind === "T" && first === "k") { v *= 1000; words = rest.join(" "); } }
  if (words) { const unit = fits(words); if (!unit) return odd; if (unit[2] || unit[1] !== 1) said = `${amount(v, unit[2] ?? words)} is ${amount(kind === "days" ? Math.round(v * unit[1]) : v * unit[1], limit.unit)}.`; v *= unit[1]; }
  if (["days", "rate", "depth", "casing", "bedrock", "cut"].includes(kind)) v = Math.round(v);
  if (v < 0 || (v === 0 && !limit.zero)) return { value: null, note: `${limit.name} ${limit.zero ? "cannot be less than" : "must be above"} zero. Nothing was changed.` };
  if (kind === "S" && v > limit.max) return { value: null, note: "Storage above 0.4 is more water than sand or rock can hold. Nothing was changed.", tooBig: true };
  if (v > limit.max) return { value: limit.max, note: `Up to ${amount(limit.max, limit.unit)}. Showing ${nice(limit.max)}.` };
  if (v < limit.min) return { value: limit.min, note: `At least ${amount(limit.min, limit.unit)}. Showing ${nice(limit.min)}.` };
  return { value: kind === "drop" ? +v.toFixed(2) : +v.toPrecision(12), note: said };          // a limit is printed as it is kept, so it is kept to 0.01 ft
}

/** Guesses the kind of number from a control's label, for screens that do not name it. */
export const kindFromLabel = (label) => (/gallon/i.test(label) ? "rate" : /day/i.test(label) ? "days" : /mile/i.test(label) ? "miles" : /drop|limit|number/i.test(label) ? "drop" : "depth");
