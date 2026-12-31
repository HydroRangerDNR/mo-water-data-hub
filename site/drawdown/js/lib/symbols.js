// Marks for wells, rivers and valley walls. Shapes are SVG paths centered on 0,0, about 12 units across.
// Colors are D1's inks (css/tokens.css): river blue, red overprint, gold, plate paper and ink.
const HYDRO = "#1F5F8B", RED = "#A3271B", GOLD = "#C98A12", PAPER_HI = "#FAF7F0", INK = "#1D1A15";

export const WELLS = {
  domestic: { path: "M0-4.5A4.5 4.5 0 1 1 0 4.5A4.5 4.5 0 1 1 0-4.5Z", name: "Home well", short: "Home", many: "home wells" },
  public_supply: { path: "M0-6.2L6 4.8H-6Z", name: "Public supply well", short: "Public", many: "public supply wells" },
  high_yield: { path: "M-4.6-4.6H4.6V4.6H-4.6Z", name: "High-yield well", short: "High-yield", many: "high-yield wells" },
  observation: { path: "M0-6L6 0 0 6-6 0Z", name: "Observation well", short: "Observation", many: "observation wells" },
  multi_family: { path: "M-6 0L-3-5H3L6 0 3 5H-3Z", name: "Shared home well", short: "Shared home", many: "shared home wells" },
  other: { path: "M-5.2 2.6A5.2 5.2 0 0 1 5.2 2.6Z", name: "Other well", short: "Other", many: "other wells" }
};
export const wellKind = (kind) => WELLS[kind] ?? WELLS.other;

/**
 * Wells whose record numbers and exact places are shown and written out: public water supply wells (DEC-70) and the
 * observation wells of USGS and DNR. For every other well (homes, farms, businesses) a state record number is a key to
 * the owner's name and address in DNR's records, so the published data has none: data/wells/ gives those wells an opaque
 * id for one file only ("w<row>_<col>_<n>") and their place to 3 decimals, about 100 m, as the hub's own well lists do
 * (pipeline/sources/water_wells.py; tools/make_public_wells.py writes the files). The screens and the downloads say
 * "not published" for an opaque id. A public supply well with an opaque id is the certified-well copy of one, not
 * DNR's public drinking water record, so it is treated like any other private record.
 */
const PUBLIC_KINDS = new Set(["public_supply", "observation"]);
const OPAQUE_ID = /^w\d+_\d+_\d+$/;
export const recordShown = (n) => (PUBLIC_KINDS.has(n?.kind) && typeof n.id === "string" && !OPAQUE_ID.test(n.id) ? n.id : null);
export const placeShown = (n, v) => (v === null || v === undefined || recordShown(n) ? v : Math.round(v * 1000) / 1000);

/** How a neighbor's mark is filled: blue = same aquifer and reached, red = past the user's limit, paper = other rock or not reached, gold = picked. */
export function wellFill(neighbor, limit_ft, picked) {
  if (picked) return GOLD;
  if (!neighbor.drop) return PAPER_HI;
  return neighbor.drop.p50 > limit_ft ? RED : HYDRO;
}

/** One well mark as SVG text. size 1 = 12 units. */
export function wellMark(kind, { fill = HYDRO, size = 1, stroke = INK } = {}) {
  return `<path d="${wellKind(kind).path}" fill="${fill}" stroke="${stroke}" stroke-width="${1.4 / size}" transform="scale(${size})"/>`;
}
/** A mark in its own small picture, for keys and lines of text. */
export const wellIcon = (kind, fill, px = 14) => `<svg class="mark" width="${px}" height="${px}" viewBox="-7 -7 14 14" aria-hidden="true">${wellMark(kind, { fill })}</svg>`;

/** The pumping well: a gold cap on a dark casing. */
export const PUMP_MARK = `<path d="M-7-8H7V1H-7Z" fill="${GOLD}" stroke="${INK}" stroke-width="1.6"/><path d="M-3 1V9M3 1V9" stroke="${INK}" stroke-width="2.4"/>`;
export const pumpIcon = (px = 18) => `<svg class="mark" width="${px}" height="${px}" viewBox="-10 -10 20 20" aria-hidden="true">${PUMP_MARK}</svg>`;

/** Line styles for the edges of an aquifer: a river is a wavy blue band, a wall is ink with rock ticks. */
export const EDGES = {
  river: { color: HYDRO, width: 4, name: "River", icon: `<svg class="mark" width="26" height="12" viewBox="0 0 26 12" aria-hidden="true"><path d="M1 6q3-5 6 0t6 0 6 0 6 0" fill="none" stroke="${HYDRO}" stroke-width="3"/></svg>` },
  wall: { color: INK, width: 2, name: "Valley wall", icon: `<svg class="mark" width="26" height="12" viewBox="0 0 26 12" aria-hidden="true"><path d="M1 3H25M4 3l-3 6M10 3l-3 6M16 3l-3 6M22 3l-3 6" fill="none" stroke="${INK}" stroke-width="1.8"/></svg>` }
};
/** Ticks along a wall between two points, on its rock side. Gives an SVG path. */
export function wallTicks(x1, y1, x2, y2, side = 1, gap = 9, long = 7) {
  const len = Math.hypot(x2 - x1, y2 - y1) || 1, ux = (x2 - x1) / len, uy = (y2 - y1) / len; let d = `M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}`;
  for (let s = gap / 2; s < len; s += gap) { const x = x1 + ux * s, y = y1 + uy * s; d += `M${x.toFixed(1)} ${y.toFixed(1)}l${((-uy * side - ux * 0.5) * long).toFixed(1)} ${((ux * side - uy * 0.5) * long).toFixed(1)}`; }
  return d;
}
