// Which aquifer each neighbor draws from, and where it sits relative to the real river and valley edge.
import { layersAt, SAND_LAYERS } from "./column.js";
import { feetFrom, valleyAt, placeAlong } from "./site.js";

const CONFINING = new Set(["PCC", "OCU", "SCU", "PCB", "SOIL"]);

/**
 * The unit a well draws from. Same rule as the wells files, read from the rock column at the well's own spot (so a well on the hill beside a valley is not called river sand):
 *   1. DNR's own aquifer name, where a public well has one (unit_how 3), is kept.
 *   2. Where river, lowlands or buried-valley sand is mapped, the well is in that sand unless its open hole starts below the sand or it goes well below it (see miss in column.js).
 *   3. Otherwise the unit holding most of the hole below the casing. Casing not recorded: the bottom third, at least 20 feet. Clay and shale count only when no aquifer is in that stretch.
 */
export function unitOfWell(site, well) {
  if (well.unit_how === 3 && well.unit) return well.unit;
  if (!(well.depth_ft > 0)) return null;
  const found = layersAt(site, well.lat, well.lon);
  if (!found) return null;
  const depth = well.depth_ft, cased = well.casing_ft !== null && well.casing_ft < depth - 5, from = Math.max(0, cased ? well.casing_ft : depth - Math.max(depth / 3, 20));
  for (let i = found.layers.length - 1; i >= 0; i--) {
    const { code, top, bot, miss } = found.layers[i];
    if (SAND_LAYERS.includes(code) && bot - top >= 5 && depth >= top + 3 && depth <= bot + miss && !(cased && well.casing_ft > bot)) return code;
  }
  let best = null, most = 0;
  for (const { code, top, bot } of found.layers) {
    const end = code === "PCB" ? 1e5 : bot, feet = Math.max(0, Math.min(end, depth) - Math.max(top, from)), weight = CONFINING.has(code) ? Math.min(feet, 1) * 1e-3 : feet;
    if (weight > most) { most = weight; best = code; }
  }
  return best;
}

/** Shortest distance from a spot to a stream drawn as many short lines, feet, and whether the straight path from the well (0, 0) to it crosses the stream. */
function againstRiver(x, y, runs) {
  let nearest = Infinity, crossings = 0;
  for (const run of runs) for (let i = 2; i < run.length; i += 2) {
    const ax = run[i - 2], ay = run[i - 1], bx = run[i] - ax, by = run[i + 1] - ay, len2 = bx * bx + by * by;
    const t = len2 ? Math.max(0, Math.min(1, ((x - ax) * bx + (y - ay) * by) / len2)) : 0, dx = x - ax - t * bx, dy = y - ay - t * by, d2 = dx * dx + dy * dy;
    if (d2 < nearest) nearest = d2;
    const turn = x * by - y * bx;
    if (turn) { const along = (ax * by - ay * bx) / turn, share = (ax * y - ay * x) / turn; if (along > 0 && along <= 1 && share >= 0 && share < 1) crossings++; }
  }
  return { distance: Math.sqrt(nearest), crossed: crossings % 2 === 1 };
}

/**
 * Where each neighbor goes in the straight-line picture of the valley, and which are cut off from the well.
 * Rivers wind and walls bend, so the straight lines alone would put some neighbors on the wrong side. Instead:
 *   - a neighbor is across the river only when the straight path to it crosses the real river line an odd number of times;
 *   - a neighbor on the well's side keeps its true distance from the well and its true distance from the near bank;
 *   - a neighbor is beyond the edge only when it is off the mapped sand, or the path to it is mostly off it.
 * Returns one { x, y, side } per neighbor; side is "same", "across_river" or "beyond_wall".
 */
export function placeNeighbors(site, group, lines, wells) {
  const { point } = site, river = lines.find((l) => l.kind === "river"), walls = lines.filter((l) => l.kind === "wall"), spots = wells.map((w) => feetFrom(point, w));
  if (!lines.length) return spots.map((s) => ({ ...s, side: "same" }));
  const isFault = group === "OZ", onSand = (lat, lon) => {
    if (group === "ALV") return valleyAt(site.valleys, lat, lon) !== null;
    const { row, col } = site.grid.cellOf(lat, lon); return site.grid.at("top_" + group, row, col) !== null;
  };
  const runs = river ? site.streams.filter((s) => s.id === site.edges.river.id).flatMap((s) => s.lines).map((line) => line.flatMap(([lon, lat]) => { const p = feetFrom(point, { lat, lon }); return [p.x, p.y]; })) : [];
  const halfWidth = (site.edges?.river?.width_ft ?? 0) / 2, base = river ?? walls[0], nx = base.x / base.distance_ft, ny = base.y / base.distance_ft;
  return spots.map((spot, i) => {
    const r = Math.hypot(spot.x, spot.y);
    let p = spot.x * nx + spot.y * ny, q = -spot.x * ny + spot.y * nx, side = "same";
    if (river) {
      const real = againstRiver(spot.x, spot.y, runs);
      if (real.crossed !== river.other_bank) return { ...spot, side: "across_river" };
      p = Math.max(-r, Math.min(r, river.distance_ft - Math.max(1, real.distance - halfWidth))); q = Math.sign(q || 1) * Math.sqrt(Math.max(0, r * r - p * p));
    }
    for (const wall of walls) {
      const wx = wall.x / wall.distance_ft, wy = wall.y / wall.distance_ft, alongP = wx * nx + wy * ny, alongQ = -wx * ny + wy * nx, past = p * alongP + q * alongQ - wall.distance_ft;
      if (past < 0) continue;
      if (isFault) { side = "beyond_wall"; break; }
      let on = 0; const mi = r / 5280, deg = Math.atan2(spot.x, spot.y) * 180 / Math.PI;
      for (let k = 1; k <= 20; k++) { const at = placeAlong(point, mi * k / 20, deg); if (onSand(at.lat, at.lon)) on++; }
      if (on < 17) { side = "beyond_wall"; break; }
// On the sand all the way: the wall bends out here. The neighbor is kept just inside the straight line, still at its true distance from the well, farther along the valley.
      const n = wall.distance_ft - 1, alongWall = -p * alongQ + q * alongP, t = Math.sign(alongWall || 1) * Math.sqrt(Math.max(0, r * r - n * n));
      p = n * alongP - t * alongQ; q = n * alongQ + t * alongP;
    }
    if (river && p > river.distance_ft - 1) side = "beyond_wall";      // no straight-line picture holds both the wall and the river here, so this neighbor is not estimated
    return { x: p * nx - q * ny, y: p * ny + q * nx, side };
  });
}

