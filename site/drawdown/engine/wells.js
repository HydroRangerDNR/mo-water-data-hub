// Opens the quarter-degree squares of wells and streams around a point and hands back plain records.

// The names of the squares that touch a circle of `radiusMi` miles around the point.
export function squaresAround({ lat, lon }, radiusMi) {
  const dLat = radiusMi / 69, dLon = radiusMi / (69.17 * Math.cos(lat * Math.PI / 180)), names = [];
  for (let r = Math.floor((lat - dLat - 35.75) * 4); r <= Math.floor((lat + dLat - 35.75) * 4); r++)
    for (let c = Math.floor((lon - dLon + 96) * 4); c <= Math.floor((lon + dLon + 96) * 4); c++) names.push(`${r}_${c}`);
  return names;
}

// Wells within `radiusMi` of the point, nearest first. squares = the opened squares, index = wells/index.json.
export function wellsNear(point, radiusMi, squares, index) {
  const kx = 69.17 * Math.cos(point.lat * Math.PI / 180), found = [];
  for (const s of squares) for (let i = 0; i < s.id.length; i++) {
    const dist_mi = Math.hypot((s.lon[i] - point.lon) * kx, (s.lat[i] - point.lat) * 69);
    if (dist_mi > radiusMi) continue;
    found.push({ id: s.id[i], lat: s.lat[i], lon: s.lon[i], kind: index.kinds[s.kind[i]], depth_ft: s.depth_ft[i], water_ft: s.water_ft[i], yield_gpm: s.yield_gpm[i], casing_ft: s.casing_ft[i],
      year: s.year[i], name: s.name[i] || null, unit: s.unit ? index.units[s.unit[i]] || null : null, unit_how: s.unit_how ? s.unit_how[i] : null, source: index.sources[s.source[i]], rough_location: s.loc[i] ? index.locations[s.loc[i]] : null, dist_mi });
  }
  return found.sort((a, b) => a.dist_mi - b.dist_mi);
}
