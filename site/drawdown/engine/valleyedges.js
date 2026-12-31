// Finds what limits a pumping well in a river valley: the river that feeds it and the two valley walls.
// No page access and no network: the caller passes the valley shapes and the stream lines.
// Distances are feet. "Local feet" means feet east and north of the point.

const FT_PER_DEG_LAT = 364200;
const MILE = 5280;
const RAY_LIMIT = 40 * MILE;        // a wall farther than this is treated as not there
const SMALL_ISLAND_SQMI = 0.5;      // bedrock islands smaller than this are ignored

// Turns longitude and latitude into feet east and north of the point, and back.
function localMap(point) {
  const kx = 365220 * Math.cos(point.lat * Math.PI / 180);
  return {
    toFeet: ([lon, lat]) => [(lon - point.lon) * kx, (lat - point.lat) * FT_PER_DEG_LAT],
    toLonLat: ([x, y]) => [+(point.lon + x / kx).toFixed(5), +(point.lat + y / FT_PER_DEG_LAT).toFixed(5)]
  };
}

// True when (x, y) is inside a ring of points.
function insideRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Area of a ring in square miles (ring in local feet).
function ringSqMi(ring) {
  let twice = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) twice += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return Math.abs(twice) / 2 / (MILE * MILE);
}

// The closest spot on a line (list of points in local feet) to the origin.
function closestOnLine(line) {
  let best = { d: Infinity };
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], bx = line[i][0] - ax, by = line[i][1] - ay, len2 = bx * bx + by * by;
    const t = len2 ? Math.max(0, Math.min(1, -(ax * bx + ay * by) / len2)) : 0;
    const x = ax + t * bx, y = ay + t * by, d = Math.hypot(x, y);
    if (d < best.d) best = { d, x, y };
  }
  return best;
}

// How far a ray from (x, y) in direction (ux, uy) travels before it meets a wall; Infinity when it meets none.
function rayToWall(x, y, ux, uy, rings) {
  let best = Infinity;
  for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const ax = ring[j][0] - x, ay = ring[j][1] - y, bx = ring[i][0] - ring[j][0], by = ring[i][1] - ring[j][1];
    const cross = ux * by - uy * bx;
    if (!cross) continue;
    const along = (ax * by - ay * bx) / cross, share = (ax * uy - ay * ux) / cross;
    if (along > 0 && share >= 0 && share <= 1 && along < best) best = along;
  }
  return best <= RAY_LIMIT ? best : Infinity;
}

// Every valley piece near the point, in local feet, so the seam between two touching pieces is not mistaken for a wall.
function valleyPieces(point, valleys, map, reachDeg = 0.3) {
  const pieces = [];
  for (const f of valleys) for (const part of f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates]) {
    let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    for (const [x, y] of part[0]) { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; }
    if (point.lon < w - reachDeg || point.lon > e + reachDeg || point.lat < s - reachDeg || point.lat > n + reachDeg) continue;
    const rings = part.map(r => r.map(map.toFeet)).filter((r, i) => i === 0 || ringSqMi(r) >= SMALL_ISLAND_SQMI), [a, b] = [map.toFeet([w, s]), map.toFeet([e, n])];
    pieces.push({ f, rings, holds: (x, y) => x >= a[0] && x <= b[0] && y >= a[1] && y <= b[1] && insideRing(x, y, rings[0]) && !rings.slice(1).some(r => insideRing(x, y, r)) });
  }
  return pieces;
}

// Distance from (x, y) to the true valley wall: a ray that leaves one valley piece straight into another keeps going.
function toWall(pieces, x, y, ux, uy) {
  let here = pieces.find(p => p.holds(x, y)), gone = 0;
  for (let step = 0; here && step < 8; step++) {
    const d = rayToWall(x, y, ux, uy, here.rings);
    if (d === Infinity) return Infinity;
    let next = null;
    for (const gap of [150, 500]) {
      next = pieces.find(p => p !== here && p.holds(x + ux * (d + gap), y + uy * (d + gap)));
      if (next) { x += ux * (d + gap); y += uy * (d + gap); gone += d + gap; break; }
    }
    if (!next) return gone + d;
    here = next;
  }
  return gone || Infinity;
}

const middle = list => { const s = [...list].sort((a, b) => a - b), n = s.length; return n ? (s[(n - 1) >> 1] + s[n >> 1]) / 2 : NaN; };
const bearing = (x, y) => (Math.round(Math.atan2(x, y) * 180 / Math.PI) + 360) % 360;
const compass = deg => ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'][Math.round(deg / 45) % 8];

// Best straight line through wall hits [along, across]: the middle slope of all pairs, which a few odd bends cannot swing.
function fitLine(hits) {
  const slopes = [];
  for (let i = 0; i < hits.length; i++) for (let j = i + 1; j < hits.length; j++) slopes.push((hits[j][1] - hits[i][1]) / (hits[j][0] - hits[i][0]));
  let slope = slopes.length ? middle(slopes) : 0;
  if (Math.abs(slope) > 0.7) slope = 0;           // steeper than 35 degrees is a side valley or a notch, not the wall: keep the wall parallel to the valley
  const start = middle(hits.map(([a, c]) => c - slope * a));
  return { slope, start, miss: middle(hits.map(([a, c]) => Math.abs(c - slope * a - start))) };
}

// Looks across the valley at 21 stations along it and fits one straight line to the wall on each side.
function fitWalls(pieces, crossAngle, reach) {
  const ux = Math.sin(crossAngle), uy = Math.cos(crossAngle), vx = uy, vy = -ux;   // u points across the valley, v along it
  const hits = [[], []];
  for (let k = -10; k <= 10; k++) {
    const a = k * reach / 10, x = a * vx, y = a * vy;
    if (!pieces.some(p => p.holds(x, y))) continue;
    [1, -1].forEach((side, i) => { const d = toWall(pieces, x, y, side * ux, side * uy); if (d < Infinity) hits[i].push([a, d]); });
  }
  return { ux, uy, vx, vy, hits, lines: hits.map(h => h.length >= 3 ? fitLine(h) : null) };
}

// The two valley walls as straight lines, or null for a side with no wall within reach.
// `spots` are where the valley's direction is judged: the well, the river beside it and halfway between, so a notch in the bluff does not mislead it.
function findWalls(pieces, map, spots) {
  // 1. Which way does the valley run? Across it is the direction with the shortest wall-to-wall distance (averaged over 30 degrees).
  const chords = [];
  for (let deg = 0; deg < 180; deg += 5) {
    const a = deg * Math.PI / 180;
    let sum = 0;
    for (const spot of spots) for (const side of [1, -1]) sum += Math.min(toWall(pieces, ...spot, side * Math.sin(a), side * Math.cos(a)), 2 * RAY_LIMIT);
    chords.push(sum / spots.length);
  }
  let best = 0, least = Infinity;
  for (let i = 0; i < 36; i++) { let sum = 0; for (let k = -3; k <= 3; k++) sum += chords[(i + k + 36) % 36]; if (sum < least) { least = sum; best = i; } }
  let angle = best * 5 * Math.PI / 180, width = Math.min(least / 7, 20 * MILE), fit;
  // 2. Fit both walls, turn to face them squarely, and fit again.
  const reach = Math.max(1500, Math.min(3 * MILE, 0.75 * width));
  for (let pass = 0; pass < 3; pass++) {
    fit = fitWalls(pieces, angle, reach);
    const [p, q] = fit.lines, turn = p && q ? (Math.atan(p.slope) - Math.atan(q.slope)) / 2 : p ? Math.atan(p.slope) : q ? -Math.atan(q.slope) : 0;
    if (pass < 2) angle -= Math.max(-0.5, Math.min(0.5, turn));
  }
  // 3. Describe each wall by its closest point to the well and its direction.
  const walls = fit.lines.map((line, i) => {
    if (!line) return null;
    const side = i ? -1 : 1, run = Math.sqrt(1 + line.slope * line.slope);
    let distance = line.start / run;
    const direct = toWall(pieces, 0, 0, side * fit.ux, side * fit.uy);
    if (distance <= 0 || line.miss > line.start || direct < distance / 2) distance = direct;                                 // the straight line does not suit this spot (a bend or a spur): use the wall it actually faces
    const nx = (side * fit.ux - line.slope * fit.vx) / run, ny = (side * fit.uy - line.slope * fit.vy) / run;   // from the well straight to the wall
    const tx = -ny, ty = nx, foot = [nx * distance, ny * distance], to = bearing(nx, ny);
    const end = s => [foot[0] + s * tx * reach, foot[1] + s * ty * reach];
    return { name: `${compass(to)} valley wall`, side: compass(to), distance_ft: Math.round(distance), direct_ft: Math.round(direct), toward_deg: to, runs_deg: bearing(tx, ty) % 180,
             typical_miss_ft: Math.round(line.miss), fit: line.miss <= 0.25 * distance ? 'good' : 'rough', nearest: map.toLonLat(foot), line: [map.toLonLat(end(-1)), map.toLonLat(end(1))], line_ft: [end(-1), end(1)].map(p => p.map(Math.round)) };
  });
  return { walls, width_ft: walls[0] && walls[1] ? walls[0].distance_ft + walls[1].distance_ft : null, runs_deg: bearing(fit.vx, fit.vy) % 180 };
}

// Streams near the point, nearest first, each as its closest spot. `streams` is the "streams" list from one or more rivers squares.
function nearStreams(streams, map, reachFt) {
  const byId = new Map();
  for (const s of streams) for (const line of s.lines) {
    const c = closestOnLine(line.map(map.toFeet));
    if (c.d <= reachFt && (!byId.has(s.id) || c.d < byId.get(s.id).d)) byId.set(s.id, { ...c, s });
  }
  return [...byId.values()].sort((a, b) => a.d - b.d).map(({ d, x, y, s }) => ({
    id: s.id, name: s.name || 'Unnamed stream', named: !!s.name, order: s.order, mean_cfs: s.mean_cfs, aug_cfs: s.aug_cfs, kind: s.kind, dries_up: s.dries_up, width_ft: s.width_ft,
    distance_ft: Math.round(d), bank_ft: Math.max(0, Math.round(d - (s.width_ft || 0) / 2)), toward_deg: bearing(x, y), nearest: map.toLonLat([x, y]), nearest_ft: [Math.round(x), Math.round(y)]
  }));
}

/**
 * point: {lat, lon}.  valleys: list of GeoJSON features (Polygon or MultiPolygon) from valleys.geojson.  streams: "streams" lists from the rivers squares around the point.
 * Returns {valley, river, streams, walls, width_ft, runs_deg}. valley, river and walls are null when the point is not in a valley.
 * river = the nearest stream in the valley that carries at least a tenth of the flow of the largest stream there, so a creek on the bottoms does not stand in for the Missouri River.
 * typical_miss_ft on a wall says how far the real, winding wall usually sits from the straight line; direct_ft is the plain distance straight across the valley.
 */
export function findBoundaries(point, valleys, streams = [], { streamReachMi = 12 } = {}) {
  const map = localMap(point);
  const pieces = valleyPieces(point, valleys, map);
  const home = pieces.filter(p => p.holds(0, 0)).sort((a, b) => ringSqMi(a.rings[0]) - ringSqMi(b.rings[0]))[0];
  const nearby = nearStreams(streams, map, streamReachMi * MILE);
  if (!home) return { valley: null, river: null, streams: nearby.slice(0, 5), walls: null, width_ft: null, runs_deg: null };
  const contains = (x, y) => pieces.some(p => p.holds(x, y));
  // A river counts only when the ground between it and the well is all valley, so one behind a bluff is not used.
  const open = s => { const d = Math.hypot(...s.nearest_ft); return d < 500 || toWall(pieces, 0, 0, s.nearest_ft[0] / d, s.nearest_ft[1] / d) > d - 500 - (s.width_ft || 0); };
  const inValley = nearby.filter(open).filter(s => contains(...s.nearest_ft) || home.rings.some(r => closestOnLine(r.map(([x, y]) => [x - s.nearest_ft[0], y - s.nearest_ft[1]])).d < 500 + (s.width_ft || 0)));
  const largest = Math.max(0, ...inValley.map(s => s.mean_cfs));
  const river = inValley.find(s => s.mean_cfs >= largest / 10) || null;
  const found = findWalls(pieces, map, [[0, 0], ...(river ? [river.nearest_ft, river.nearest_ft.map(v => v / 2)] : [])].filter(p => contains(...p)));
  return { valley: { ...home.f.properties, area_sq_mi: +ringSqMi(home.rings[0]).toFixed(2) }, river, streams: nearby.slice(0, 5), ...found };
}
