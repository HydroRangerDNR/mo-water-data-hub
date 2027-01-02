// One table of names for every rock layer and aquifer. The engine, the screens and the report should all take their words from here.
// name = the full name; short = for tight places; say = inside a sentence; role = what the layer does.
export const UNITS = {
  SOIL: { name: "Soil and loose material, not separated", short: "Soil", say: "soil and loose material", role: "cover" },
  ALV: { name: "River sand and gravel", short: "River sand and gravel", say: "river sand and gravel", role: "aquifer" },
  SEL: { name: "Southeast Lowlands sand and gravel", short: "Lowlands sand", say: "Southeast Lowlands sand and gravel", role: "aquifer" },
  DRF: { name: "Glacial drift", short: "Glacial drift", say: "glacial drift", role: "aquifer" },
  BVD: { name: "Buried-valley sand and gravel", short: "Buried-valley sand", say: "buried-valley sand and gravel", role: "aquifer" },
  WLX: { name: "Wilcox sand", short: "Wilcox sand", say: "Wilcox sand", role: "aquifer" },
  PCC: { name: "Porters Creek clay", short: "Porters Creek clay", say: "Porters Creek clay", role: "confining" },
  MCN: { name: "McNairy sand", short: "McNairy sand", say: "McNairy sand", role: "aquifer" },
  PEN: { name: "Pennsylvanian shale and limestone", short: "Pennsylvanian shale", say: "Pennsylvanian shale and limestone", role: "confining" },
  MIS: { name: "Mississippian limestone", short: "Mississippian limestone", say: "Mississippian limestone", role: "aquifer" },
  OCU: { name: "Shale and tight limestone", short: "Shale and tight limestone", say: "shale and tight limestone", role: "confining" },
  OZU: { name: "Upper Ozark (St. Peter to Powell)", short: "Upper Ozark", say: "upper Ozark rock", role: "aquifer" },
  OZM: { name: "Middle Ozark (Cotter and Jefferson City dolomites)", short: "Middle Ozark", say: "middle Ozark dolomite", role: "aquifer" },
  OZL: { name: "Lower Ozark (Roubidoux, Gasconade, Eminence, Potosi)", short: "Lower Ozark", say: "lower Ozark dolomite and sandstone", role: "aquifer" },
  SCU: { name: "St. Francois shale (confining unit)", short: "St. Francois shale", say: "St. Francois shale", role: "confining" },
  STF: { name: "St. Francois aquifer (Bonneterre, Lamotte)", short: "St. Francois aquifer", say: "the St. Francois aquifer", role: "aquifer" },
  PCB: { name: "Precambrian basement rock", short: "Basement rock", say: "Precambrian basement rock", role: "base" }
};

/** Layers that act as one aquifer. Pumping any of them draws on all of them. */
export const GROUPS = {
  OZ: { name: "Ozark aquifer", units: ["OZU", "OZM", "OZL"] },
  ALV: { name: "River and lowlands sand and gravel", units: ["ALV", "SEL"] },
  DRF: { name: UNITS.DRF.name, units: ["DRF"] }, BVD: { name: UNITS.BVD.name, units: ["BVD"] },
  WLX: { name: UNITS.WLX.name, units: ["WLX"] }, MCN: { name: UNITS.MCN.name, units: ["MCN"] },
  PEN: { name: "Pennsylvanian rock", units: ["PEN"] }, MIS: { name: UNITS.MIS.name, units: ["MIS"] },
  STF: { name: "St. Francois aquifer", units: ["STF"] }
};

/** Groups made of loose sand, gravel or clay rather than rock. */
export const LOOSE_GROUPS = ["ALV", "DRF", "BVD", "WLX", "MCN"];

/** "Vernon County" from "Vernon". The City of St. Louis is in no county and keeps its own name ("St. Louis city"). */
export const countyName = (name) => (/\bcity$/i.test(name) ? name : `${name} County`);

/** The aquifer group a rock unit belongs to, or null for layers that give no water. */
export const groupOf = (unit) => Object.keys(GROUPS).find((g) => GROUPS[g].units.includes(unit)) ?? null;

/** Evidence in words first, then the DNR county workbook's number (1 is strongest). */
export const EVIDENCE = {
  1: { word: "Strong", label: "Aquifer test in the county or within 10 miles" },
  2: { word: "Good", label: "Three or more well tests" },
  3: { word: "Fair", label: "One or two well tests, plus a model" },
  4: { word: "Thin", label: "A model or drillers' logs only" },
  5: { word: "Weak", label: "Regional value, or one from similar ground" }
};

/** How the county workbook is named the first time a screen mentions it, and after that. */
// Public text names no staff (MASTER_BRIEF wording rule), so the workbook is named by its owner, the DNR, and its review.
// The values come from data/values/county_values.json, made from the reviewed workbook of December 30, 2026.
export const WORKBOOK_FIRST = "The DNR county workbook, reviewed by Missouri Geological Survey staff", WORKBOOK_SHORT = "the DNR county workbook's value";

/**
 * A river's name as it reads inside a sentence: "the Osage River", "the Jacks Fork", but "Wears Creek" (a creek, branch or
 * slough takes no "the"). Names that already start with "The" ("The Sny") keep it. The engine and the screens share this
 * so one sentence never says "the Wears Creek".
 */
export const riverName = (name) => {
  const text = String(name ?? "").trim();
  if (/^the /i.test(text)) return "the" + text.slice(3);
  return /(river|fork|meramec|bourbeuse)$/i.test(text) ? `the ${text}` : text;
};

/** The same with a capital letter, for the start of a sentence. */
export const RiverName = (name) => { const words = riverName(name); return words ? words[0].toUpperCase() + words.slice(1) : words; };

const NUMBER = new Intl.NumberFormat("en-US");
/**
 * A number with commas ("12,500"), at most three decimals. One kept formatter: toLocaleString makes a new one on every call
 * (about 16 microseconds in Chrome, against under 1), and a step of a dial writes a few hundred numbers.
 */
export const withCommas = (v) => NUMBER.format(v);

/** Feet as a reader expects them: more digits only when the number is small. null or not a number reads "not available". */
export function feetText(v) {
  if (v === null || v === undefined || !Number.isFinite(v)) return "not available";
  if (v < 0.01) return "under 0.01";
  return v < 1 ? v.toFixed(2) : v < 10 ? v.toFixed(1) : withCommas(Math.round(v));
}

/** Transmissivity as the workbook writes it: whole numbers with commas from 100 up, 3 significant digits below. */
export const tText = (T) => (T >= 100 ? withCommas(Math.round(T)) : String(Number(T.toPrecision(3))));

/** Storage (or leakance) as the workbook writes it: plain decimals, never an exponent ("0.00016", "0.0000025"). */
export const sText = (S) => Number(S.toPrecision(3)).toFixed(12).replace(/0+$/, "").replace(/\.$/, "");
