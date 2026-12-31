// Says which Missouri county a point is in, how far the state line is, and which state is across it. No page access and no network.

const MILE_PER_DEG = 69;

// True when the point is inside a ring of [longitude, latitude] corners.
function insideRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Miles from the point to a line, and the closest spot on it.
function milesToLine(lon, lat, line) {
  const kx = 69.17 * Math.cos(lat * Math.PI / 180);
  let best = { mi: Infinity };
  for (let i = 1; i < line.length; i++) {
    const ax = (line[i - 1][0] - lon) * kx, ay = (line[i - 1][1] - lat) * MILE_PER_DEG, bx = (line[i][0] - lon) * kx - ax, by = (line[i][1] - lat) * MILE_PER_DEG - ay;
    const len2 = bx * bx + by * by, t = len2 ? Math.max(0, Math.min(1, -(ax * bx + ay * by) / len2)) : 0;
    const x = ax + t * bx, y = ay + t * by, mi = Math.hypot(x, y);
    if (mi < best.mi) best = { mi, nearest: [+(lon + x / kx).toFixed(5), +(lat + y / MILE_PER_DEG).toFixed(5)] };
  }
  return best;
}

// counties = counties.geojson, stateLine = state_line.json. in_missouri is false outside the state; county is then null.
export function locate({ lat, lon }, counties, stateLine) {
  const home = counties.features.find(f => f.geometry.coordinates.some(part => insideRing(lon, lat, part[0]) && !part.slice(1).some(hole => insideRing(lon, lat, hole))));
  let line = { mi: Infinity };
  for (const [state, runs] of Object.entries(stateLine.states)) for (const run of runs) {
    const d = milesToLine(lon, lat, run);
    if (d.mi < line.mi) line = { ...d, state };
  }
  return { in_missouri: !!home, county: home ? home.properties.name : null, geoid: home ? home.properties.geoid : null,
           state_line_mi: +line.mi.toFixed(2), nearest_state: line.state, state_line_at: line.nearest };
}
