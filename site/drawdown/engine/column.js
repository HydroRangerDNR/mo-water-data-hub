// Rock and sand layers at any point, top to bottom, with no gaps and no overlaps, and along a line through the well.
// Depths are feet below ground; section elevations are feet above sea level.
import { placeAlong, valleyAt, SECTION_MI } from "./site.js";
import { UNITS } from "./names.js";

export { UNITS };
export const ROCK = ["PEN", "MIS", "OCU", "OZU", "OZM", "OZL", "SCU", "STF", "PCB"];
export const LOOSE = ["SOIL", "ALV", "SEL", "DRF", "BVD", "WLX", "PCC", "MCN"];
const BASEMENT_SHOWN_FT = 200;              // basement has no known bottom; this much of it is drawn
const THIN_FT = 1, FOLD_FT = 5;             // a layer under 1 foot is not listed; one under 5 feet is marked thin, so a screen can fold it into the next
export const MAP_MISS_FT = 50, SAND_LAYERS = ["ALV", "SEL", "BVD"];      // mapped boundaries can be off by this much: hidden logs missed by 26 to 49 feet in rock, and one river well in ten goes over 31 feet below the mapped sand
const HOW_SET = { 1: "Set by well logs within 5 miles.", 2: "Set by well logs 5 to 15 miles away.", 3: "From the USGS regional model.", 4: "Extrapolated: no logs nearby." };

/** The four grid cells around a point and how much each counts (closer counts more). */
function cellsAround(lat, lon) {
  const y = (lat - 35.75) * 64 - 0.5, x = (lon + 96) * 64 - 0.5, r = Math.floor(y), c = Math.floor(x), fy = y - r, fx = x - c;
  return [[r, c, (1 - fy) * (1 - fx)], [r, c + 1, (1 - fy) * fx], [r + 1, c, fy * (1 - fx)], [r + 1, c + 1, fy * fx]];
}

/** Smooth reading of one grid field between cell centers. share = how much of the weight had a value. */
function smooth(grid, field, cells) {
  let sum = 0, weight = 0;
  for (const [r, c, w] of cells) { const v = grid.at(field, r, c); if (v !== null) { sum += w * v; weight += w; } }
  return weight > 0 ? { value: sum / weight, share: weight } : { value: null, share: 0 };
}

/** Top and bottom of a loose layer, or null where it is not mapped. Alluvium only needs one mapped cell nearby, because its edge comes from the valley shape. */
function looseLayer(grid, code, cells, leastShare) {
  const top = smooth(grid, "top_" + code, cells), bot = smooth(grid, "bot_" + code, cells);
  return top.share >= leastShare && top.share > 0 && bot.value > top.value ? { top: top.value, bot: bot.value } : null;
}

/** The value in the nearest mapped cell within about 3 miles, for alluvium at the very edge of the mapped cells. */
function nearestLoose(grid, code, lat, lon) {
  const { row, col } = grid.cellOf(lat, lon);
  for (let ring = 0; ring <= 3; ring++) for (let r = row - ring; r <= row + ring; r++) for (let c = col - ring; c <= col + ring; c++) {
    if (Math.max(Math.abs(r - row), Math.abs(c - col)) !== ring) continue;
    const top = grid.at("top_" + code, r, c), bot = grid.at("bot_" + code, r, c);
    if (top !== null && bot > top) return { top, bot };
  }
  return null;
}

/**
 * The layers at a point: [{ code, name, role, top_ft, bot_ft, geoq, note }] from the ground down, plus ground and bedrock depth.
 * Rules: river alluvium only inside a mapped valley; in the Bootheel the order is lowlands alluvium, Wilcox, clay, McNairy, then rock;
 * drift only where mapped, with buried-valley sand inside it; hard rock starts below whatever loose material is there.
 * bedrockKnown: depth to rock from the user; the loose layers are cut or stretched to end there and deeper rock contacts stay put.
 */
export function layersAt(site, lat, lon, bedrockKnown = null) {
  const { grid } = site, cells = cellsAround(lat, lon), ground = smooth(grid, "ground_ft", cells).value;
  if (ground === null) return null;
  const valley = valleyAt(site.valleys, lat, lon), pile = [];
  const lowlands = looseLayer(grid, "SEL", cells, 0.5) ;
  const inLowlands = lowlands && (!valley || valley.kind === "lowlands" || valley.big_river);
  const put = (code, layer) => { if (layer) pile.push({ code, ...layer }); };
  if (inLowlands && (valley || smooth(grid, "top_SEL", cells).share > 0.99)) put("SEL", lowlands);
  else if (valley) put("ALV", looseLayer(grid, "ALV", cells, 0.01) ?? nearestLoose(grid, "ALV", lat, lon) ?? nearestLoose(grid, "SEL", lat, lon));
  for (const code of ["WLX", "PCC", "MCN"]) put(code, looseLayer(grid, code, cells, 0.5));
  const drift = looseLayer(grid, "DRF", cells, 0.5), sand = looseLayer(grid, "BVD", cells, 0.5);
  if (drift) {
    if (sand) { put("DRF", { top: drift.top, bot: sand.top }); put("BVD", sand); put("DRF", { top: sand.bot, bot: Math.max(drift.bot, sand.bot) }); }
    else put("DRF", drift);
  }
  // Stack them: each layer starts where the one above ends; a hole between two layers goes to the drift or stays unnamed.
  const mapped = smooth(grid, "bedrock_ft", cells).value ?? 0, stack = [];
  let depth = 0;
  for (const { code, top, bot } of pile) {
    if (bot <= depth + THIN_FT) continue;
    if (top > depth + THIN_FT) stack.push({ code: "SOIL", top: depth, bot: top });
    stack.push({ code, top: Math.max(depth, Math.min(top, bot)) < depth + THIN_FT ? depth : top, bot }); depth = bot;
  }
  let rockTop = Math.max(depth, drift || !pile.length || !valley || inLowlands ? mapped : 0);
  if (rockTop > depth + THIN_FT) {
    const last = stack[stack.length - 1];
    if (last && last.code === "DRF") last.bot = rockTop;
    else stack.push({ code: drift ? "DRF" : "SOIL", top: depth, bot: rockTop });
  } else rockTop = depth;
  if (bedrockKnown !== null && bedrockKnown >= 0) {
    while (stack.length && stack[stack.length - 1].top >= bedrockKnown - THIN_FT) stack.pop();
    if (stack.length) stack[stack.length - 1].bot = bedrockKnown;
    else if (bedrockKnown > THIN_FT) stack.push({ code: "SOIL", top: 0, bot: bedrockKnown });
    rockTop = bedrockKnown;
  }
  // Rock layers touch: the bottom of one is the top of the next, and everything is cut off at the top of hard rock.
  const tops = ROCK.map((code) => smooth(grid, "top_" + code, cells).value), rock = [];
  if (tops.every((t) => t !== null)) {
    const cut = tops.map((t) => Math.max(t, rockTop));
    for (let i = 1; i < cut.length; i++) cut[i] = Math.max(cut[i], cut[i - 1]);
    let start = rockTop;
    ROCK.forEach((code, i) => {
      const bot = i + 1 < cut.length ? cut[i + 1] : Math.max(start, cut[i]) + BASEMENT_SHOWN_FT;
      if (bot > start + THIN_FT) { rock.push({ code, top: start, bot }); start = bot; }
    });
  }
  // How far below the mapped bottom of the sand a well may go and still be in it: 50 feet beside a big river and in the lowlands, and no more than the sand's own thickness in small valleys.
  for (const l of stack) if (SAND_LAYERS.includes(l.code)) l.miss = l.code === "SEL" || (l.code === "ALV" && valley?.big_river) ? MAP_MISS_FT : Math.min(MAP_MISS_FT, l.bot - l.top);
  return { ground_ft: ground, rock_top_ft: rockTop, mapped_bedrock_ft: mapped, layers: [...stack, ...rock], valley };
}

/** The column as the screens show it, with names, roles, how each depth was set, and whole feet that still touch. */
export function columnAt(site, lat, lon, bedrockKnown = null) {
  const found = layersAt(site, lat, lon, bedrockKnown);
  if (!found) return null;
  const { row, col } = site.grid.cellOf(lat, lon);
  const column = found.layers.map(({ code, top, bot, miss }) => {
    const geoq = site.grid.at("geoq_" + code, row, col) ?? site.grid.at("geoq_bedrock", row, col);
    const notes = [HOW_SET[geoq] ?? "How the depth was set is not available."];
    if (code === "PCB") notes.unshift("No known bottom; only the top part is drawn.");
    if (code === "PEN") notes.unshift("Mostly seals off the rock below. Wells in it give little water.");
    if (code === "SOIL") notes.unshift("Not an aquifer in this tool.");
    if (bedrockKnown !== null && LOOSE.includes(code)) notes.push("Ends at the bedrock depth you entered.");
    return { code, name: UNITS[code].name, role: UNITS[code].role, top_ft: Math.round(top), bot_ft: Math.round(bot), geoq: geoq ?? null, note: notes.join(" "), thin: Math.round(bot) - Math.round(top) < FOLD_FT, ...(miss ? { miss_ft: Math.round(miss) } : {}) };
  }).filter((l) => l.bot_ft > l.top_ft);
  return { ...found, column };
}

/** Rock layers along a line through the well, 10 miles each way, as elevations. A layer that is missing at a station is null there. */
export function sectionAt(site, bearing_deg = 90, { step_mi = 0.5, bedrock_ft = null } = {}) {
  const stations_mi = [], ground_ft = [], units = {}, half = Math.round(SECTION_MI / step_mi);
  for (let i = -half; i <= half; i++) {
    const mi = i * step_mi, spot = placeAlong(site.point, mi, bearing_deg), found = layersAt(site, spot.lat, spot.lon, i === 0 ? bedrock_ft : null);
    const at = stations_mi.push(+mi.toFixed(3)) - 1;
    ground_ft.push(found ? Math.round(found.ground_ft) : null);
    for (const { code, top, bot } of found?.layers ?? []) {
      // Drift above and below buried-valley sand is drawn as one band behind the sand.
      const u = (units[code] ??= { top_ft: [], bot_ft: [] });
      while (u.top_ft.length < at) { u.top_ft.push(null); u.bot_ft.push(null); }
      if (u.top_ft.length === at) { u.top_ft.push(Math.round(found.ground_ft - top)); u.bot_ft.push(Math.round(found.ground_ft - bot)); }
      else u.bot_ft[at] = Math.round(found.ground_ft - bot);
    }
  }
  for (const u of Object.values(units)) while (u.top_ft.length < stations_mi.length) { u.top_ft.push(null); u.bot_ft.push(null); }
  return { bearing_deg, stations_mi, ground_ft, units };
}

