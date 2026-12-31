// Chooses the method: the DNR county workbook's code (Methods sheet), the equation, why it fits, its limits, and the rivers
// and walls that shape the answer. The second half of this file runs the workbook's own method on the well with the county
// values (the DNR county workbook, reviewed by Missouri Geological Survey staff) and writes result.mgs_method.
import { feetFrom, placeAlong, valleyAt } from "./site.js";
import { UNITS, GROUPS, LOOSE_GROUPS, EVIDENCE, WORKBOOK_FIRST, groupOf, riverName, feetText, tText, sText } from "./names.js";
import { linesWithBed, MIDDLE_BED } from "./riverbed.js";
import { karstStorageRuns, disagreement as ruleG, siteTestNeeded, storagePlausible, PLAUSIBLE_S } from "./rules.js";
import { wellBases, judgeWell, comparisonWords, STATUS, methodNotes as droughtNotes } from "./drought.js";
import { NOTE_NOT_LOADED } from "./nearby-pumping.js";
import { dropAt, makeField, fieldDropsForDraws, reachNeeded } from "./drawdown.js";
import { VALUES_PATH, gridThree, mgsCases, rowUsable } from "./values.js";

export { GROUPS, LOOSE_GROUPS, groupOf };
const NORTH = new Set(("Adair Andrew Atchison Audrain Boone Buchanan Caldwell Callaway Carroll Chariton Clark Clay Clinton Daviess DeKalb Gentry Grundy Harrison Holt Howard "
  + "Knox Lewis Lincoln Linn Livingston Macon Marion Mercer Monroe Montgomery Nodaway Pike Platte Putnam Ralls Randolph Ray Schuyler Scotland Shelby Sullivan Warren Worth").split(" ").concat("St. Charles"));
const WALL_FARTHEST_FT = 25 * 5280;        // a wall farther than this cannot matter within a year

/** True for counties north of the Missouri River, where the deep rock is the Cambrian-Ordovician aquifer (method B4). */
export const northOfRiver = (county) => NORTH.has(county);

/** Name of the group at this place, in the words a reader there would use. */
export function groupName(group, site, column) {
  if (group === "OZ" && northOfRiver(site.county)) return "Cambrian-Ordovician aquifer";
  if (group === "ALV") return UNITS[column.some((l) => l.code === "SEL") ? "SEL" : "ALV"].name;
  if (group === "MIS" && !northOfRiver(site.county) && site.point.lon < -92.5 && site.point.lat < 38.4) return "Springfield Plateau aquifer (Mississippian limestone)";
  return GROUPS[group].name;
}

/** The county workbook's code for this group and place. */
function codeOf(group, site, column) {
  const has = (code) => column.some((l) => l.code === code), { row, col } = site.grid.cellOf(site.point.lat, site.point.lon);
  if (group === "ALV") return has("SEL") ? "A2" : site.valley?.big_river ? "A1" : "A3";
  if (group === "OZ") return northOfRiver(site.county) ? "B4" : has("OCU") || site.grid.at("confined_OZ", row, col) === 1 ? "B1" : "B2";
  return { DRF: "D2", BVD: "D1", WLX: "B6", MCN: "B6", STF: "B3", PEN: "B5", MIS: "B5" }[group];
}

const TEXT = {
  A1: { name: "Big-river sand and gravel", why: "This well is in the sand and gravel of a big river. The river feeds the aquifer and the bluff blocks it, so both are added as mirror-image wells.",
    limits: ["How open the riverbed is has not been measured here. The range covers an open, a partly silted and a silted bed.", "In a drought the river stage lowers all levels together."] },
  A2: { name: "Bootheel sand and gravel", why: "The Bootheel's shallow sand is wide, thick and open to the surface. Pumping drains the sand itself, and drops from every pumping well add together.",
    limits: ["Irrigation wells nearby are not included unless you add them.", "Ditches can supply water, which this method leaves out."] },
  A3: { name: "Stream-valley sand and gravel", why: "This well is in the narrow band of sand and gravel along a stream. Rock walls on both sides hold the drop in the valley, and the stream feeds it.",
    limits: ["The sand may be under 25 feet thick. A test hole shows how much there is.", "Much of the water pumped comes from the stream, so its low flow matters as much as the drop.", "How open the streambed is has not been measured here. The range covers an open, a partly silted and a silted bed."] },
  B1: { name: "Ozark aquifer, confined and leaky", why: "Shale and tight limestone sit above the Ozark rock here. The aquifer is under pressure, so a drop spreads far, and a little water leaks in from above.",
    limits: ["This answer does not cover shallow wells above the shale."] },
  B2: { name: "Ozark aquifer at the surface, karst", why: "No shale covers the Ozark rock here. It drains slowly from its own cracks and openings, so the range covers both a quick, deep response and long-term draining.",
    limits: ["Sinkholes, springs and caves can carry a drop far in one direction. Between such features and a neighbor, only a test with observation wells tells."] },
  B3: { name: "St. Francois aquifer", why: "This is the deep sandstone and dolomite around the St. Francois Mountains.",
    limits: ["The drop follows fractures, so it can be much larger in one direction.", "Mine dewatering nearby is left out unless you add it as a second pumping well."] },
  B4: { name: "Cambrian-Ordovician aquifer, confined and leaky", why: "North of the Missouri River the same deep rock is called the Cambrian-Ordovician aquifer, and it is under shale. The aquifer is under pressure, so a drop spreads far, and a little water leaks in from above.",
    limits: ["Heavy pumping can draw salty water toward the well."] },
  B5: { name: "Shallow, low-yield bedrock", why: "This rock gives water slowly and its cracks change from well to well. The formula gives only a rough drop here. A test at the neighbor's own well would measure it.",
    limits: ["A well that makes 1 to 5 gallons a minute has little water to spare.", "Values from one well rarely fit the next."] },
  B6: { name: "Deep Bootheel sand", why: "This sand lies under clay and is under pressure, so a drop spreads far. Drops from city wells in the same sand add together.",
    limits: ["A well in one sand may not affect a well in another. The well logs show which sand each one uses."] },
  D1: { name: "Buried valley", why: "Sand and gravel fill an old river channel under the glacial clay. Clay on both sides holds the drop in the channel, so both edges are added as walls.",
    limits: ["The edges are where thick sand stops being likely, mapped at about a mile of detail. The channel itself is often narrower, which makes the drop larger.", "Channels bend and end; this method keeps them straight."] },
  D2: { name: "Glacial drift, wide wells", why: "Glacial clay passes very little water. A wide well mostly gives back what it stores, so the drop is deep at the well and fades within a short distance.",
    limits: ["Dry-season water levels usually matter more here than a neighbor's pumping.", "A well that meets a sand lens does far better than the best estimate."] }
};

/** The equation in plain names. */
function equationName(code, leaky, boundaries) {
  const base = leaky ? "Hantush-Jacob (leaky, changing with time)" : code === "B2" ? "Theis, over low and high storage" : code === "D2" ? "Papadopulos-Cooper in the well, Theis at a distance" : "Theis";
  const kinds = [...new Set(boundaries.map((b) => (b.kind === "river" ? "river" : "walls")))];
  return kinds.length ? `${base} with mirror-image wells for the ${kinds.join(" and ")}` : base;
}

/** The method block of the result. */
export function chooseMethod({ group, site, column, leaky, boundaries, drained = false }) {
  const code = codeOf(group, site, column), text = TEXT[code], shale = column.some((l) => l.code === "PEN" || l.code === "OCU");
  const limits = [...text.limits];
  if ((code === "B1" || code === "B4") && !leaky) limits.push("With no leakage the drop leans to the high side.");
  let why = text.why;
  if (code === "B4" && !column.some((l) => l.code === "OCU")) why = "North of the Missouri River the same deep rock is called the Cambrian-Ordovician aquifer. No thick shale is mapped above it at this spot, so no leakage is added.";
  if (code === "B1" && !column.some((l) => l.code === "OCU")) why = "Thick Mississippian limestone covers the Ozark rock here and keeps it under pressure, so a drop spreads far. No confining shale is mapped at this spot, so no leakage is added.";
  if ((code === "B1" || code === "B4") && !leaky && column.some((l) => l.code === "OCU")) why = why.replace(" and a little water leaks in from above.", " and no leakage from above is added, because no leakage value is mapped here.").replace(", and a little water leaks in from above.", ".");
  if (drained && code === "B1") why = "Shale and tight limestone sit above the Ozark rock here, but the usual water level is already below the top of the aquifer. It drains like an open aquifer, so a drop spreads less far than under full pressure.";
  if (code === "B3") why += shale || column.some((l) => l.code === "SCU") ? " Tight rock covers it here, so it is under pressure." : " It is at the surface here, so it drains slowly.";
  return { code, name: text.name, equation: equationName(code, leaky, boundaries), why, boundaries, limits };
}

const turnBetween = (a, b) => { const d = Math.abs(a - b) % 180; return Math.min(d, 180 - d); };

/**
 * Which way the river lies from the well. A point drawn in the channel, or within the 200 feet the river line can be off, may sit on either bank.
 * Where the county line follows the river, the well's own county settles it. otherBank = true when the mapped line alone would have picked the wrong one.
 */
function towardRiver(site, river) {
  const beside = river.distance_ft < (river.width_ft ?? 0) / 2 + 200, inCounty = (deg, miles) => { const p = placeAlong(site.point, miles, deg); return valleyAt([site.home_county], p.lat, p.lon) !== null; }, back = river.toward_deg + 180;
  const wrong = beside && site.home_county && [0.5, 1].every((mi) => inCounty(river.toward_deg, mi) && !inCounty(back, mi));
  return { toward: wrong ? back % 360 : river.toward_deg, otherBank: Boolean(wrong) };
}

/** Turns a river or wall into the straight line the engine needs: a point on it and the way it runs. */
const lineAt = (kind, name, distance_ft, toward_deg, runs_deg, extra = {}) => ({ kind, name, distance_ft: Math.round(distance_ft), toward_deg, runs_deg,
  x: distance_ft * Math.sin(toward_deg * Math.PI / 180), y: distance_ft * Math.cos(toward_deg * Math.PI / 180), bearing_deg: runs_deg, ...extra });

/** Which way is straight toward a line that runs along `runs`, on the same side as `toward`. */
function squareTo(runs, toward) {
  const one = (runs + 90) % 360, gap = Math.abs(((one - toward + 540) % 360) - 180);
  return gap <= 90 ? one : (one + 180) % 360;
}

/**
 * Rivers and valley walls for sand and gravel in a mapped valley.
 * The river line is turned to run with the valley, or square across it, whichever fits, always at its real distance. That is the only way
 * river and walls can be used together.
 */
function valleyLines(site, column, needed_gpm) {
  const { edges } = site, lines = [], notes = [], lowlands = column.some((l) => l.code === "SEL");
  if (!edges?.valley) return { lines, notes };
  const farthest = lowlands ? 5 * 5280 : WALL_FARTHEST_FT;
  for (const wall of edges.walls ?? []) if (wall && Number.isFinite(wall.distance_ft) && wall.distance_ft <= farthest) {
    lines.push(lineAt("wall", wall.name[0].toUpperCase() + wall.name.slice(1), Math.max(wall.distance_ft, 50), squareTo(edges.runs_deg, wall.toward_deg), edges.runs_deg, { typical_miss_ft: wall.typical_miss_ft }));
  }
  const river = edges.river, neededCfs = needed_gpm * 0.002228;
  if (river && lowlands && river.mean_cfs < 1000) notes.push({ id: "ditch", ok: true, text: `${river.name} is the nearest flowing water, but ditches and small streams are left out of the Bootheel method.` });
  else if (river && river.bank_ft <= farthest) {
    if (river.dries_up || !(river.aug_cfs >= neededCfs)) notes.push({ id: "river_small", ok: true, text: `${river.name} is not used as a water source: its August flow (${river.aug_cfs ?? "not available"} cubic feet a second) is less than the pumping.` });
    else {
      // The river runs with the valley when it lies between the well and the wall on that side. A river farther off than that wall must cut across, up or down the valley.
      // Distances are to the near bank: half the river's width is taken off the distance to its middle line.
      const { toward, otherBank } = towardRiver(site, river), inChannel = river.bank_ft < 100, distance = Math.max(river.bank_ft, 100), along = edges.runs_deg, side = squareTo(along, toward), wall = lines.find((l) => Math.abs(((l.toward_deg - side + 540) % 360) - 180) < 1);
      const across = turnBetween(toward + 90, along) > 60 || (wall && distance > 1.15 * wall.distance_ft), runs = across ? (along + 90) % 180 : along;
      if (!across && wall && wall.distance_ft <= distance) Object.assign(wall, lineAt("wall", wall.name, distance + 50, wall.toward_deg, wall.runs_deg, { typical_miss_ft: wall.typical_miss_ft }));
      lines.push(lineAt("river", river.name, distance, squareTo(runs, toward), runs, { aug_cfs: river.aug_cfs, mean_cfs: river.mean_cfs, width_ft: river.width_ft ?? null, other_bank: otherBank }));
      if (inChannel) notes.push({ id: "river_close", ok: false, text: `The point falls in or beside ${riverName(river.name)}. The mapped river line is good to about 200 feet, so the river is placed 100 feet away.` });
    }
  }
  return { lines, notes };
}

/** Distance from the point to the edge of the mapped buried-valley cells along a direction, feet. */
function toChannelEdge(site, x0, y0, deg) {
  const step = 1320, a = deg * Math.PI / 180;
  for (let d = 0; d <= WALL_FARTHEST_FT; d += step) {
    const x = (x0 + d * Math.sin(a)) / 5280, y = (y0 + d * Math.cos(a)) / 5280;
    const spot = placeAlong(placeAlong(site.point, y, 0), x, 90), { row, col } = site.grid.cellOf(spot.lat, spot.lon);
    if (site.grid.at("top_BVD", row, col) === null) return d - step / 2;
    if (Math.hypot(x, y) > 9.5) return Infinity;
  }
  return Infinity;
}

/** The two edges of a buried valley, from the cells where it is mapped. The channel runs along the direction with the shortest crossing. */
function channelLines(site) {
  const chord = (deg) => Math.min(toChannelEdge(site, 0, 0, deg), 60000) + Math.min(toChannelEdge(site, 0, 0, deg + 180), 60000);
  const widths = Array.from({ length: 18 }, (_, i) => chord(i * 10));
  let best = 0, least = Infinity;
  for (let i = 0; i < 18; i++) { let sum = 0; for (let k = -2; k <= 2; k++) sum += widths[(i + k + 18) % 18]; if (sum < least) { least = sum; best = i; } }
  const across = best * 10, along = (across + 90) % 180, a = along * Math.PI / 180, middle = (list) => { const s = [...list].sort((p, q) => p - q); return s[s.length >> 1]; };
  return [across, across + 180].map((deg) => {
    const hits = [];
    for (let k = -4; k <= 4; k++) { const x = k * 2640 * Math.sin(a), y = k * 2640 * Math.cos(a), d = toChannelEdge(site, x, y, deg); if (d >= 0 && Number.isFinite(d)) hits.push(d); }
    return hits.length ? lineAt("wall", "Edge of the buried valley", Math.max(middle(hits), 1320), deg % 360, along, { typical_miss_ft: 2640 }) : null;
  }).filter(Boolean);
}

/** The Cap au Gres fault as a wall for the deep aquifer near Lincoln County (method B4, from PP 1305). */
function faultLine(site) {
  let best = null;
  for (const line of site.sources.cap_au_gres ?? []) for (let i = 1; i < line.length; i++) {
    const a = feetFrom(site.point, { lon: line[i - 1][0], lat: line[i - 1][1] }), b = feetFrom(site.point, { lon: line[i][0], lat: line[i][1] });
    const bx = b.x - a.x, by = b.y - a.y, len2 = bx * bx + by * by, t = len2 ? Math.max(0, Math.min(1, -(a.x * bx + a.y * by) / len2)) : 0, x = a.x + t * bx, y = a.y + t * by, d = Math.hypot(x, y);
    if (!best || d < best.d) best = { d, x, y };
  }
  if (!best || best.d > 10 * 5280) return [];
  const toward = (Math.atan2(best.x, best.y) * 180 / Math.PI + 360) % 360;
  return [lineAt("wall", "Cap au Gres fault", Math.max(best.d, 100), toward, (toward + 90) % 180)];
}

const FAULT_WITHIN_FT = 5 * 5280;

/** The nearest mapped fault within 5 miles, as a wall, for wells in rock. Used only for a second look, never in the main answer. */
export function nearFault(site, group) {
  if (LOOSE_GROUPS.includes(group)) return null;
  let best = null;
  for (const { name, line } of site.faults ?? []) for (let i = 1; i < line.length; i++) {
    const a = feetFrom(site.point, { lon: line[i - 1][0], lat: line[i - 1][1] }), b = feetFrom(site.point, { lon: line[i][0], lat: line[i][1] }), bx = b.x - a.x, by = b.y - a.y, len2 = bx * bx + by * by;
    const t = len2 ? Math.max(0, Math.min(1, -(a.x * bx + a.y * by) / len2)) : 0, x = a.x + t * bx, y = a.y + t * by, d = Math.hypot(x, y);
    if (d <= FAULT_WITHIN_FT && (!best || d < best.d)) best = { d, x, y, name };
  }
  if (!best) return null;
  const toward = (Math.atan2(best.x, best.y) * 180 / Math.PI + 360) % 360, line = lineAt("wall", best.name ?? "Unnamed fault", Math.max(best.d, 100), toward, (toward + 90) % 180);
  return { name: best.name ?? "an unnamed fault", dist_mi: +(best.d / 5280).toFixed(1), line };
}

/** All rivers and walls for this well. river and walls: "auto" or "off". */
export function boundariesFor({ group, site, column, needed_gpm, river, walls }) {
  let found = { lines: [], notes: [] };
  if (group === "ALV") found = valleyLines(site, column, needed_gpm);
  else if (group === "BVD") found.lines = channelLines(site);
  else if (group === "OZ" && northOfRiver(site.county)) found.lines = faultLine(site);
  return { lines: found.lines.filter((l) => (l.kind === "river" ? river !== "off" : walls !== "off")), notes: found.notes };
}

/**
 * The county values row for this county and the aquifer the well uses, or null. site.workbook.rows holds this county's
 * rows of data/values/county_values.json (loadSite). Ozark rock takes the Bedrock row only when that row is an Ozark
 * method (B1, B2, B4): in some northern counties the Bedrock row is the shallow limestone. River sand takes the row of
 * the same method (A1 big river, A2 Bootheel, A3 stream valley), so a small valley is never given a big river's values.
 */
export function workbookRow(site, group, code) {
  const rows = site.workbook?.rows ?? [], slot = (...names) => names.map((n) => rows.find((r) => r.slot === n)).find(Boolean) ?? null;
  const method = (row, ...codes) => (row && codes.includes(row.method) ? row : null);
  if (group === "OZ") return method(slot("Bedrock"), "B1", "B2", "B4");
  if (group === "STF") return slot("St. Francois") ?? method(slot("Bedrock"), "B3");
  if (group === "MIS") return slot("Springfield Plateau", "Shallow Mississippian") ?? method(slot("Bedrock"), "B5");
  if (group === "PEN") return method(slot("Bedrock"), "B5");
  if (group === "ALV") return rows.find((r) => r.method === code) ?? null;
  return slot({ DRF: "Upland drift", BVD: "Buried valley", WLX: "Wilcox", MCN: "McNairy" }[group]);
}

/** One line that places the well: valley, lowlands, or which rock lies at the surface. */
export function settingOf(site, column) {
  if (column.some((l) => l.code === "SEL")) return "Southeast Lowlands (Bootheel): deep sand and clay over buried rock";
  if (column.some((l) => l.code === "ALV")) return site.valley?.big_river ? `${site.valley.name} floodplain` : (site.valley?.name ?? "").startsWith("Stream valley") || !site.valley ? site.valley?.name ?? "Small stream valley" : `Valley floor of the ${site.valley.name}`;
  const first = column.find((l) => !["SOIL", "DRF", "BVD"].includes(l.code)), has = (code) => column.some((l) => l.code === code), over = has("DRF") ? "Glacial drift over " : "";
  const rock = first ? { PEN: "Pennsylvanian shale", MIS: "Mississippian limestone", OCU: "shale and tight limestone", OZU: "Ozark rock", OZM: "Ozark rock", OZL: "Ozark rock", SCU: "St. Francois shale", STF: "St. Francois rock", PCB: "granite and other basement rock" }[first.code] ?? UNITS[first.code].name : "rock";
  const text = `${over}${rock}${["OZU", "OZM", "OZL"].includes(first?.code) ? " at or near the surface" : first && ["PEN", "MIS"].includes(first.code) ? ", with deep Ozark rock below" : ""}`;
  return text[0].toUpperCase() + text.slice(1);
}

// ---------------------------------------------------------------------------------------------------------------
// The DNR county workbook's method, run on this well: result.mgs_method (ARCHITECTURE section 6)
// ---------------------------------------------------------------------------------------------------------------
// The workbook's Start Here sheet, steps 3 to 5:
//   3. "Run low, central and high cases, and report both results at the bottom: the worst case (low T) and the data
//      distribution (central T with its range). Add results for every nearby pumping well."
//   4. "Compare drawdown with the water above the pump in each well, at drought water levels."
//   5. "If the evidence rating is 4 or 5, or the high case would affect a well, require a site test (method G2)."
// Each case is one fixed set of aquifer values (no 400 draws), run with the same rivers, walls, leakage setting, other
// wells, well layout and thinning as the main answer, so only the values differ. A river's bed is set to its middle state.
// The work is split in two so that moving the pumping rate alone is quick: prepareCounty() does everything that does not
// depend on the rate (it is kept by assess.js), countyMethod() scales it to the rate and writes the block.
//
// The high case at a well. For any one T, less storage always means more drop, at every distance, with or without
// leakage, rivers and walls (each term of the well function grows as storage falls), and the least leakage likewise.
// So the largest drop over the nine T and S pairings is always one of the three low-storage pairings (low leakance),
// or the karst run with its own low storage. Only those "high" cases are needed for the nearby pumping wells, which is
// what keeps adding every nearby well at every neighbor quick.

const REASONS_NAMED = 5;          // a site test names up to this many affected wells; the rest are counted
const LONGEST_DAYS = 365;         // the longest pumping the tool covers; fields made for it hold for any shorter time
const KEEP_FIELDS = 24;           // fields kept per site, oldest dropped first (a field for each well that is also a neighbor is kept with its group)
const tidy = (v) => (Math.abs(v) < 1e-6 ? 0 : +v.toPrecision(6));      // under a millionth of a foot is round-off, not a drop
const six = (v) => (v === null || v === undefined ? null : +v.toPrecision(6));      // T, S and leakance, where tiny numbers are real
const milesWords = (mi) => ({ 0.25: "a quarter mile", 0.5: "half a mile", 1: "1 mile" }[mi] ?? `${mi} miles`);
const lower = (text) => text.charAt(0).toLowerCase() + text.slice(1);
const valuesWords = ({ T, S, leakance }) => `T ${tText(T)} ft²/day and S ${sText(S)}${leakance > 0 ? ` with leakance ${sText(leakance)} a day` : ""}`;

// What is kept for each site between results: fields (they depend only on where the wells and points are, so a new
// number of days or a new rate only refills their tables) and the drought rows that do not depend on any drop.
const bySite = new WeakMap();
const memoOf = (site) => { let m = bySite.get(site); if (!m) bySite.set(site, (m = { fields: new Map(), levels: new Map() })); return m; };

/**
 * A fast-path field (drawdown.js makeField) for these wells and points, kept per site. Rivers sit at their middle bed
 * state. It is made to reach far enough for the cases over the longest pumping time, so it holds for any shorter time and
 * its numbers do not depend on which time was asked first.
 */
function fieldFor(site, key, { wells, points, lines, cases, minRadiusFt }) {
  const { fields } = memoOf(site);
  if (!fields.has(key)) {
    if (fields.size >= KEEP_FIELDS) fields.delete(fields.keys().next().value);
    fields.set(key, makeField({ wells, receptors: points, boundaries: linesWithBed(lines, MIDDLE_BED.extra_ft), reachFt: reachNeeded(cases, LONGEST_DAYS), minRadiusFt }));
  }
  return fields.get(key);
}
const casesKey = (cases) => cases.map((c) => [c.T, c.S, c.leakance ?? 0]);

/**
 * Drops from the nearby pumping wells at every point for the cases given, feet, laid out [point * cases + case]. All
 * wells are worked out together (the first well of the list stands at the site, pumping nothing, so rivers and walls are
 * laid out from the site as for the main answer; each well still gets its own side of a river or wall). A neighbor that
 * IS one of the pumping wells gets nothing from its own pumping: that is its operating drop, not an added one (the same
 * rule as addedDrops in nearby-pumping.js), so its own part is taken back out.
 */
function nearbyCaseDrops(site, key, { wells, points, ids, lines, cases, days }) {
  const list = [{ x: 0, y: 0, gpm: 0 }, ...wells], byId = new Map(wells.map((w) => [w.id, w])), n = cases.length;
  const field = fieldFor(site, `nearby|${key}|${JSON.stringify(casesKey(cases))}`, { wells: list, points, lines, cases });
  const drops = fieldDropsForDraws(field, cases, days);
  field.selves ??= new Map();      // one small field per neighbor that is itself a pumping well, kept with the big one
  ids.forEach((id, i) => {
    const own = id === null ? null : byId.get(id);
    if (!own) return;
    if (!field.selves.has(id)) field.selves.set(id, makeField({ wells: [list[0], own], receptors: [points[i]], boundaries: linesWithBed(lines, MIDDLE_BED.extra_ft), reachFt: reachNeeded(cases, LONGEST_DAYS) }));
    const self = fieldDropsForDraws(field.selves.get(id), cases, days);
    for (let d = 0; d < n; d++) drops[i * n + d] -= self[d];
  });
  return drops;
}

/**
 * The drop-free part of the neighbors' drought rows (engine/drought.js wellBase): label, drought level, estimated pump
 * depth and the water above the pump. None of it depends on the pumping, so it is worked out once per site and kept;
 * each result then only judges every well against its high-case drops (droughtBlock).
 */
function levelled(site, wells) {
  const { levels } = memoOf(site), missing = wells.filter((w) => !levels.has(w.id));
  if (missing.length) for (const base of wellBases({ neighbors: missing, site, levels: site.drought })) levels.set(base.id, base);
  return wells.map((w) => levels.get(w.id));
}

/**
 * Part 1: what does not depend on the pumping rate.
 * site, group, code (the method code), values (valuesFor), leaky (leakage in the main answer), lines (rivers and walls),
 * wells (the new well or its field at 1 gpm in all), minRadiusFt, others (other pumping wells the reader added), days,
 * rings (the ring points), check (the reading point), neighbors (the result's neighbors that got a drop, each with
 * `point`, where it stands in the main answer), key (a name for where the wells and points are: the same key means the
 * same places).
 * The points read are the rings, the reading point, then the neighbors that can be compared at drought levels (the
 * others have no drought level or pump depth, so no high case is needed there).
 */
export function prepareCounty({ site, group, code, values, leaky, lines, wells, minRadiusFt, others, days, rings, check, neighbors, key, curves = null }) {
  const row = workbookRow(site, group, code), usable = rowUsable(row), typed = values.evidence.typed.length > 0;
  const three = usable ? { T: row.T, S: row.S, leakance: row.leakance } : gridThree(values.normal);
  const karst = karstStorageRuns({ method: usable ? row.method : code, setting: usable ? row.aquifer : null, S: three.S });
  const modelT = usable && row.disagreement ? comparisonOf(row)?.T ?? null : null;
  const longSand = group === "ALV" && days >= 30, cases = mgsCases(three, { leaky, karst, modelT, longSand });
  // With typed values the main answer is not the statewide map's, so the map's own middle values are run as well.
  if (usable && typed) cases.push({ id: "grid", T: values.normal.T.p50, S: values.normal.S.p50, leakance: leaky && values.normal.leakance ? values.normal.leakance.p50 : null });

  const base = levelled(site, neighbors), comparable = neighbors.filter((_, i) => base[i].water_above_pump_ft !== null);
  const points = [...rings, check, ...comparable.map((w) => w.point)], ids = [...rings.map(() => null), null, ...comparable.map((w) => w.id)], check_at = rings.length;
  const where = `${key}|${comparable.length}`, all = JSON.stringify(casesKey(cases));
  const own = fieldDropsForDraws(fieldFor(site, `own|${where}|${JSON.stringify(wells)}|${minRadiusFt}|${all}`, { wells, points, lines, cases, minRadiusFt }), cases, days);
  const rest = others.length ? fieldDropsForDraws(fieldFor(site, `rest|${where}|${JSON.stringify(others)}|${all}`, { wells: [{ x: 0, y: 0, gpm: 0 }, ...others], points, lines, cases }), cases, days) : null;

  const pumping = site.pumping?.[group] ?? { available: false, note: NOTE_NOT_LOADED, wells: [], other_aquifer: [], no_rate: [], radius_mi: null };
  const high = cases.filter((c) => HIGH_CASES.includes(c.id)), near = pumping.wells.length ? nearbyCaseDrops(site, `${group}|${where}`, { wells: pumping.wells, points, ids, lines, cases: high, days }) : null;
  // Each nearby well's own drop at the reading point with the central values, one well at a time with its own rivers and
  // walls (the sum is what addedDrops in nearby-pumping.js gives; dropAt adds the terms directly, which is quicker here).
  const bed = linesWithBed(lines, MIDDLE_BED.extra_ft), central = cases[1];
  const added = pumping.wells.map((w) => dropAt({ wells: [{ x: w.x, y: w.y, gpm: w.gpm }], aquifer: central, point: check, day: days, boundaries: bed }));
  return { row: usable ? row : null, missing_row: row && !usable ? row : null, three, karst, cases, longSand, index: new Map(cases.map((c, d) => [c.id, d])), own, rest,
    near, high: high.map((c) => cases.indexOf(c)), pumping, added, typed, leaky, days, check_at, base, comparable,
    curves: curves && curveDrops({ curves, cases, wells, others, lines, minRadiusFt, days }) };
}

/** The two runs drawn as curves: the worst case and the central value. */
const CURVE_CASES = ["worst", "central"];

/**
 * The worst case and the central value along the profile and through time, before the rate and thinning are applied
 * (countyMethod scales them). curves: { profile_mi, profile, time_mi, time, during, after } from assess.js, the same
 * points and days as the main answer's profile and time chart. After the pump stops, the drop is the pumping drop on
 * that day less the drop of the same pumping started when it stopped (superposition; the methods page, section 6).
 * Returns { profile_mi, time_mi, during, after, n_profile, own, rest }: own and rest (null with no other wells) map a
 * day to drops laid out [point * 2 + case], the profile points first, then the time points.
 */
function curveDrops({ curves, cases, wells, others, lines, minRadiusFt, days }) {
  const two = CURVE_CASES.map((id) => cases.find((c) => c.id === id)), points = [...curves.profile, ...curves.time];
  const reach = reachNeeded(two, 2 * LONGEST_DAYS), bed = linesWithBed(lines, MIDDLE_BED.extra_ft);
  const own = makeField({ wells, receptors: points, boundaries: bed, reachFt: reach, minRadiusFt });
  const rest = others.length ? makeField({ wells: [{ x: 0, y: 0, gpm: 0 }, ...others], receptors: points, boundaries: bed, reachFt: reach }) : null;
  const read = (field, day) => (day > 0 ? fieldDropsForDraws(field, two, day) : new Float64Array(points.length * 2));
  const days_needed = [...new Set([days, ...curves.during, ...curves.after.flatMap((d) => [days + d, d])])];
  const byDay = (field) => field && new Map(days_needed.map((day) => [day, read(field, day)]));
  return { profile_mi: curves.profile_mi, time_mi: curves.time_mi, during: curves.during, after: curves.after, n_profile: curves.profile.length, own: byDay(own), rest: byDay(rest) };
}

/** The cases that can give the high case at a well (see the top of this part). */
const HIGH_CASES = ["T_low_S_low", "T_central_S_low", "T_high_S_low", "karst_low"];

/**
 * Part 2: result.mgs_method for one pumping rate.
 * gpm: the new pumping; real: the thinning and bottom-of-aquifer correction of the main answer; rings_mi: the ring miles;
 * read_mi: the reading distance; check: the main answer's { p10, p50, p90 } at the reading point; site; values;
 * engine_version.
 */
export function countyMethod(prep, { gpm, real, rings_mi, read_mi, check, site, values, engine_version }) {
  const n = prep.cases.length, h = prep.high.length, at = prep.check_at, d = (id) => prep.index.get(id);
  const raw = (i, k) => prep.own[i * n + k] * gpm + (prep.rest ? prep.rest[i * n + k] : 0);
  const drop = (i, id) => tidy(real(raw(i, d(id))));
  // A high case k (index into prep.high) at point i, with the nearby pumping wells added.
  const highAt = (i, k) => real(raw(i, prep.high[k]) + (prep.near ? prep.near[i * h + k] : 0));
  // The same high case k at point i from the nearby pumping wells alone, with no new withdrawal (rule I's baseline).
  const nearAt = prep.near ? (i, k) => real(prep.near[i * h + k]) : null;
  const rings = (id) => rings_mi.map((mi, i) => ({ mi, drop_ft: drop(i, id) }));
  // The distance and day curves of a run (worst or central), scaled to this rate, with the main answer's thinning.
  const curveOf = (id) => {
    const c = prep.curves;
    if (!c) return { profile: null, time: null };
    const k = CURVE_CASES.indexOf(id), at = (day, i) => c.own.get(day)[i * 2 + k] * gpm + (c.rest ? c.rest.get(day)[i * 2 + k] : 0);
    const pumping = (day, i) => tidy(real(at(day, i))), after = (d, i) => tidy(real(Math.max(0, at(prep.days + d, i) - at(d, i))));
    const timeAt = (j) => c.n_profile + j;
    return { profile: { mi: c.profile_mi, drop_ft: c.profile_mi.map((_, i) => pumping(prep.days, i)) },
      time: { days: c.during, series: c.time_mi.map((mi, j) => ({ mi, drop_ft: c.during.map((day) => pumping(day, timeAt(j))) })),
        recovery: { days: c.after, series: c.time_mi.map((mi, j) => ({ mi, drop_ft: c.after.map((d) => after(d, timeAt(j))) })) } } };
  };
  const valuesOf = (id) => { const c = prep.cases[d(id)]; return { T: six(c.T), S: six(c.S), leakance: six(c.leakance) }; };

  // Worst case and central value with the nearby pumping wells added: the worst case has the values of the low T, low S
  // high case; the central value adds each nearby well's own drop at the reading point.
  const addedTotal = prep.added.reduce((a, b) => a + b, 0);
  const lowLow = prep.high.indexOf(d("T_low_S_low"));
  const worst = { label: "Worst case (low T)", ...valuesOf("worst"), drop_ft_at_check: drop(at, "worst"), with_nearby_pumping_ft: prep.near ? tidy(highAt(at, lowLow)) : null, rings: rings("worst"), ...curveOf("worst"), at_mi: read_mi };
  const ends = ["worst", "central", "high_T"].map((id) => drop(at, id));
  const central = { label: "Central value", ...valuesOf("central"), drop_ft_at_check: ends[1], range: { low_ft: Math.min(...ends), high_ft: Math.max(...ends) },
    with_nearby_pumping_ft: prep.near ? tidy(real(raw(at, d("central")) + addedTotal)) : null, rings: rings("central"), ...curveOf("central"), at_mi: read_mi };
  // The workbook's "highest drawdown, any T and S pairing": low T is not always the worst case at a distance.
  const pairings = prep.cases.filter((c) => c.id.startsWith("T_")).map((c) => ({ ...c, drop_ft_at_check: drop(at, c.id) }));
  const top = pairings.reduce((a, b) => (b.drop_ft_at_check > a.drop_ft_at_check ? b : a));
  const highest = { label: "Highest drop over the nine T and S pairings", T: six(top.T), S: six(top.S), leakance: six(top.leakance), drop_ft_at_check: top.drop_ft_at_check, at_mi: read_mi };

  const karst = prep.karst && { T: six(prep.cases[d("karst_low")].T), low_S: { ...prep.karst.low_S, drop_ft_at_check: drop(at, "karst_low") }, high_S: { ...prep.karst.high_S, drop_ft_at_check: drop(at, "karst_high") }, note: prep.karst.note };
  const split = disagreementOf(prep, { drop, at, check, values, read_mi, site });
  const drought = droughtBlock(prep, { highAt, nearAt, h, site });
  const rating = prep.row ? { value: prep.row.rating ?? null, words: prep.row.rating_words ?? null, source: "county_workbook" }
    : { value: values.evidence.rating ?? null, words: EVIDENCE[values.evidence.rating]?.label ?? null, source: "statewide_grid" };
  // Labels such as "Rolla PWS, well 2" hold a comma, which would blur a list of them, so the comma goes in the reasons.
  const hit = drought.wells.filter((w) => w.affected === true).map((w) => w.label.replace(/, /g, " "));
  const named = reasonWells(hit);
  const test = siteTestNeeded({ rating: rating.value, affectedWells: named });
  const site_test = { needed: test.needed, reasons: test.reasons, note: test.note, wells_affected: hit.length,
    wells_short_before_pumping: drought.short_before_pumping, wells_short_from_existing_pumping: drought.short_from_existing_pumping, listed_apart: listedApart(drought) };

  const pumping = prep.pumping;
  const nearby_pumping = { available: pumping.available, note: pumping.note, radius_mi: pumping.radius_mi, at_mi: read_mi, total_added_ft: pumping.available ? tidy(addedTotal) : null,
    wells: pumping.wells.map((w, k) => ({ id: w.id, label: w.label, gpm: w.gpm, source: w.source, period: w.period, link: w.link, distance_mi: w.distance_mi, drop_added_ft: tidy(prep.added[k]) })),
    other_aquifer: pumping.other_aquifer.length, no_rate: pumping.no_rate.length };

  const values_used = { source: prep.row ? "county_workbook" : "statewide_grid", values_version: site.workbook?.values_version ?? null, row_key: prep.row?.key ?? null, engine_version,
    label: prep.row ? WORKBOOK_FIRST : "The statewide map", file: prep.row ? VALUES_PATH : "data/grid", county: site.county, slot: prep.row?.slot ?? null, aquifer: prep.row?.aquifer ?? null,
    method: prep.row?.method ?? null, sources: prep.row?.sources ?? null, cells: prep.row?.provenance ?? null, grid_built: site.data_date ?? null };

  const notes = countyNotes({ prep, site, values, read_mi, worst, central, highest, split, karst, drought, nearby_pumping, site_test, pumping });
  return { values_used, rating, worst, central, highest, disagreement: split.block, karst, site_test, drought, nearby_pumping, notes };
}

/**
 * The wells a site test lists but does not count (rule I asks about the proposed withdrawal), in one sentence, or null.
 */
function listedApart(drought) {
  const parts = [], wells = (n) => `${n.toLocaleString("en-US")} ${n === 1 ? "well" : "wells"}`;
  if (drought.short_before_pumping) parts.push(`${wells(drought.short_before_pumping)} already at or below the estimated pump at drought water levels before any new pumping`);
  if (drought.short_from_existing_pumping) parts.push(`${wells(drought.short_from_existing_pumping)} that the nearby public pumping alone takes to the estimated pump`);
  return parts.length ? `Not counted for the site test, because this withdrawal does not cause it: ${parts.join("; ")}.` : null;
}

/**
 * The affected wells a site test names. Labels give kind, distance and direction rounded to a tenth of a mile, so two
 * wells can share one label; a shared label is named once with its count ("Domestic well 0.6 mi W (2 wells)") rather
 * than repeated. Up to REASONS_NAMED labels are named, in the order given; the wells left over are counted.
 */
function reasonWells(labels) {
  const counts = new Map();
  for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1);
  const shown = [...counts].slice(0, REASONS_NAMED);
  const left = labels.length - shown.reduce((sum, [, n]) => sum + n, 0);
  return [...shown.map(([label, n]) => (n > 1 ? `${label} (${n.toLocaleString("en-US")} wells)` : label)),
    ...(left > 0 ? [`${left.toLocaleString("en-US")} other ${left === 1 ? "well" : "wells"}`] : [])];
}

/**
 * Step 4, drought: the high case at each neighbor against the water above its pump at drought water levels
 * (engine/drought.js judgeWell). The high case at a well is the largest of the high cases there, with the nearby
 * pumping wells added. Rule I asks about the proposed withdrawal, so each well is also given the nearby pumping's own
 * high case (the largest of the same cases with no new well): a well counts as affected only when the high case with
 * the new well reaches the water above its pump and the nearby pumping alone does not. Wells already at or below the
 * pump at drought levels, or taken there by the nearby pumping alone, are listed apart. (The nearby wells have pumped
 * for years, so much of their drop is already in the recorded levels; restarting them on day 0 with the new well, as
 * the workbook's calculator adds wells, would otherwise let them set the site test with no new pumping at all.)
 * Neighbors with no drought level or pump depth keep their rows without a drop (their notes say which number is not
 * available).
 */
function droughtBlock(prep, { highAt, nearAt, h, site }) {
  const first = prep.check_at + 1, total = new Map(), alone = new Map();
  prep.comparable.forEach((w, j) => {
    let most = 0, existing = 0;
    for (let k = 0; k < h; k++) { most = Math.max(most, highAt(first + j, k)); if (nearAt) existing = Math.max(existing, nearAt(first + j, k)); }
    total.set(w.id, most); if (nearAt) alone.set(w.id, existing);
  });
  const wells = prep.base.map((b) => judgeWell(b, { drop: total.has(b.id) ? total.get(b.id) : null, existing: alone.has(b.id) ? alone.get(b.id) : null }));
  const count = (n) => n.toLocaleString("en-US"), all = wells.length, done = prep.comparable.length, by = (status) => wells.filter((w) => w.status === status).length;
  const note = !site.drought ? "Drought comparison not available: the drought levels file is not loaded."
    : !all ? "Drought comparison not available: no well on record in the same aquifer is reached by this method within the search radius."
    : !done ? `Drought comparison not available for any of the ${count(all)} neighboring wells in the same aquifer: none has both a drought water level and an estimated pump depth (each well's note says which is missing).`
    : `${all === 1 ? "1 of 1 neighboring well in the same aquifer was compared at drought water levels, with an estimated pump depth." : `${count(done)} of ${count(all)} neighboring wells in the same aquifer compared at drought water levels, with estimated pump depths.`} ${comparisonWords(wells)}${done < all ? ` The other ${count(all - done)} have no drought water level or no estimated pump depth (each well's note says which).` : ""}`;
  return { available: Boolean(site.drought) && done > 0, note, compared: done, reaches_pump: by(STATUS.reaches), short_before_pumping: by(STATUS.shortBefore), short_from_existing_pumping: by(STATUS.shortExisting), wells };
}

/**
 * The value a DISAGREEMENT row compares its local tests with: { T, what, how, cell } or null. The values file writes it
 * for every flagged row (disagreement_against: the USGS model's county median, or the map, regional or Bootheel value
 * the row's basis names); a file made before that field falls back to the model median.
 */
export function comparisonOf(row) {
  const against = row.disagreement_against;
  if (against?.T > 0) return { T: against.T, what: against.what ?? "the comparison value", how: against.how ?? null, cell: against.cell ?? null, model: against.what === "the model median" };
  if (row.model?.T?.median > 0) return { T: row.model.T.median, what: "the model median", how: null, cell: row.provenance?.["model.T.median"] ?? null, model: true };
  return null;
}

/**
 * Rule G, both ways the workbook asks for it.
 *  1. The county's central T against the statewide map at this point (DEC-85): more than 3 times apart is a DISAGREEMENT.
 *  2. The workbook's own flag on the row (its local tests against the USGS Ozark model's county median, or against the
 *     map, regional or Bootheel value the basis names; written DISAGREEMENT in the row's basis). The workbook governs,
 *     so a flagged row is always run both ways, with the value the workbook compared against.
 * Returns { block, note }: block is null when neither applies; otherwise the first that applies, with the other in `also`.
 */
function disagreementOf(prep, { drop, at, check, values, read_mi, site }) {
  if (!prep.row) return { block: null, note: "Rule G (local and model values more than 3 times apart) is not run: with no county row, the statewide map is the only source here." };
  const row = prep.row, where = `${milesWords(read_mi)} away`;
  const local = { T: row.T.central, drop_ft_at_check: drop(at, "central"), source: "county_workbook", label: "the DNR county workbook's central value" };
  const gridT = prep.typed ? values.normal.T.p50 : values.area.p50;
  const gridModel = { T: six(gridT), drop_ft_at_check: prep.typed ? drop(at, "grid") : tidy(check.p50), range: prep.typed ? null : { low_ft: tidy(check.p10), high_ft: tidy(check.p90) }, source: "statewide_grid", label: "the statewide map value here" };
  const g = ruleG({ localT: local.T, modelT: gridT, localLabel: local.label, modelLabel: gridModel.label });
  const both = (model) => `Both are run: the county's central T ${tText(local.T)} ft²/day gives ${feetText(local.drop_ft_at_check)} ft ${where}; ${model.label}, T ${tText(model.T)} ft²/day, gives ${feetText(model.drop_ft_at_check)} ft.`;
  const runs = [];
  if (g.flagged) runs.push({ ratio: +g.ratio.toFixed(3), by: "rule_g", local, model: gridModel, text: `${g.text} ${both(gridModel)}` });
  if (row.disagreement) {
    // The workbook's own sentence, in plain case (values.js plainNote), up to its first full stop (a decimal point is not one).
    const said = (row.basis ?? "").match(/Disagreement:(?:[^.]|\.(?=\d))*\./i)?.[0] ?? null, against = comparisonOf(row);
    const flag = `The DNR county workbook flags the ${site.county} County ${row.slot} row as a DISAGREEMENT between its local tests and ${against ? against.what : "the model or map value"}${said ? ` ("${said}")` : ""}.`;
    if (against) {
      const label = against.model ? `the USGS Ozark model's county median (${row.model?.layer ?? "its aquifer layer"})` : `${against.what} the workbook compares with`;
      const model = { T: six(against.T), drop_ft_at_check: drop(at, "model"), source: against.model ? "usgs_model_county_median" : "county_workbook_basis", label, how: against.how, cell: against.cell };
      runs.push({ ratio: +(Math.max(against.T, local.T) / Math.min(against.T, local.T)).toFixed(3), by: "workbook_row", local, model, text: `${flag} ${both(model)}` });
    } else if (g.flagged) {
      runs.push({ ratio: null, by: "workbook_row", local, model: gridModel, text: `${flag} The row names no comparison value this tool can read, so the statewide map run above stands in for it.` });
    } else {
      runs.push({ ratio: g.ratio === null ? null : +g.ratio.toFixed(3), by: "workbook_row", local, model: gridModel, text: `${flag} The row names no comparison value this tool can read, so the statewide map value here is the second run. ${both(gridModel)}` });
    }
  }
  if (!runs.length) return { block: null, note: g.text };
  const [first, ...rest] = runs;
  return { block: { ...first, also: rest[0] ?? null }, note: null };
}

/** The method notes: plain sentences saying which values each number used, how the two sources relate, and every rule run. */
function countyNotes({ prep, site, values, read_mi, worst, central, highest, split, karst, drought, nearby_pumping, site_test, pumping }) {
  const notes = [], add = (text) => { if (text) notes.push(text); }, where = `${milesWords(read_mi)} away after ${prep.days.toLocaleString("en-US")} day${prep.days === 1 ? "" : "s"}`;
  const book = site.workbook ?? {}, row = prep.row;
  if (!book.available) add(book.note);
  if (row) {
    add(`Values used: the ${site.county} County ${row.slot} row of ${lower(WORKBOOK_FIRST)} (values ${book.values_version}): ${row.aquifer}, method ${row.method}, evidence rating ${row.rating} of 5, where 1 is strongest: ${lower(row.rating_words ?? "not available")}. These county values set the worst case, the central value and its range, the evidence rating and the site-test check.`);
    add("The statewide map (the rock and sand values built from tested wells, driller logs and published USGS models) is run at this point as the second answer, with its 400-draw range.");
  } else if (book.available) {
    add(`Values used: the statewide map. The county values (${lower(WORKBOOK_FIRST)}, values ${book.values_version}) have no ${prep.missing_row ? "complete " : ""}row for ${site.county ? `${site.county} County` : "this place"} and the aquifer this well uses, so the statewide map's 10th percentile, median and 90th percentile here stand in for the low, central and high values, and its evidence rating is used.`);
  }
  add(`How the two sources relate: the county values are screening values for a whole county and aquifer, set by the workbook's rules from published tests, pump tests and models. The statewide map changes from place to place. Neither replaces a site aquifer test: MoDNR's pump-test guidance (PUB3025) says transmissivity values "are only locally accurate, and cannot be applied to other locations."`);
  if (prep.typed) add("The main answer uses the values you typed. The county runs keep the county values, so the two can be set side by side.");
  if (prep.longSand && prep.three.S.low < prep.three.S.central) add(`For long pumping in river sand the workbook's calculator says to rely on its central and high columns: the low storage (S ${sText(prep.three.S.low)}) holds only while clay keeps the sand under pressure, in the first days. Pumping here lasts ${prep.days.toLocaleString("en-US")} days, so the central storage (S ${sText(prep.three.S.central)}) takes its place in the worst case and the pairings.`);
  add(`Worst case (low T): ${valuesWords(worst)} give ${feetText(worst.drop_ft_at_check)} ft ${where}.`);
  const high = prep.cases[2];
  add(`Central value: ${valuesWords(central)} give ${feetText(central.drop_ft_at_check)} ft, with a range of ${feetText(central.range.low_ft)} to ${feetText(central.range.high_ft)} ft between the high-T case (${valuesWords(high)}) and the low-T case.`);
  add(`Low T is not always the worst case at a distance, so all nine pairings of the low, central and high T and S were run. The highest gives ${feetText(highest.drop_ft_at_check)} ft ${milesWords(read_mi)} away (${valuesWords(highest)}). The high case at each neighboring well is the highest of these at that well.`);
  add("These runs use the same rivers, walls, leakage setting, other wells, well layout and thinning as the main answer. Only the aquifer values change, and a river's bed is set to its middle state (partly silted).");
  const outside = ["low", "central", "high"].flatMap((k) => (storagePlausible(prep.three.S[k]) ? [] : [sText(prep.three.S[k])]));
  if (outside.length) add(`Storage ${outside.join(" and ")} is outside the plausible ${sText(PLAUSIBLE_S[0])} to ${PLAUSIBLE_S[1]} (rule F). It is used as written; read these numbers with care.`);
  add(split.block ? split.block.text : split.note);
  if (split.block?.also) add(split.block.also.text);
  if (karst) add(`${karst.note} At ${milesWords(read_mi)}: ${feetText(karst.low_S.drop_ft_at_check)} ft with the low storage, ${feetText(karst.high_S.drop_ft_at_check)} ft with the high storage, both with the central T ${tText(karst.T)} ft²/day.`);
  add(pumping.note);
  if (nearby_pumping.available) add(`Each nearby well is taken as pumping its average rate for the same ${prep.days.toLocaleString("en-US")} days as the new well, as the workbook's calculator adds wells. With the central values they add ${feetText(nearby_pumping.total_added_ft)} ft ${milesWords(read_mi)} away. The worst case and the central value above are for the new well alone, and each is also given with the nearby pumping added; the high case at each neighboring well includes it. For the site test a well counts only when the new well's high case, with this pumping added, reaches its estimated pump and this pumping alone does not.`);
  add(drought.note);
  for (const line of site.drought ? droughtNotes(site.drought) : []) add(line);
  add(site_test.note);
  add(site_test.listed_apart);
  for (const line of book.rules_mismatch ?? []) add(`The values file's rules differ from the engine's: ${line}`);
  return notes;
}
