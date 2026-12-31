// Places on the picture. "Plan" units: 0 to 1 across Missouri, west to east; y grows southward in the same units.
const RAD = Math.PI / 180, stretch = (lat) => Math.asinh(Math.tan(lat * RAD));

/** Turns latitude and longitude into plan units and back, for the box the relief picture covers. */
export function makePlan({ west, east, north, tall }) {
  const wide = (east - west) * RAD, top = stretch(north);
  return {
    tall: tall / 10000,
    at: (lat, lon) => [(lon - west) / (east - west), (top - stretch(lat)) / wide],
    place: (x, y) => ({ lat: Math.atan(Math.sinh(top - y * wide)) / RAD, lon: west + x * (east - west) })
  };
}
/** Opens one packed line: each point is a step from the last, in 1/10000 plan units. */
export function unpack(steps) { const out = new Float32Array(steps.length); let x = 0, y = 0; for (let i = 0; i < steps.length; i += 2) { out[i] = (x += steps[i]) / 10000; out[i + 1] = (y += steps[i + 1]) / 10000; } return out; }

/** Adds a packed line to a drawing path. */
export function trace(path, pts, sx, sy, close = false) { for (let i = 0; i < pts.length; i += 2) i ? path.lineTo(pts[i] * sx, pts[i + 1] * sy) : path.moveTo(pts[0] * sx, pts[1] * sy); if (close) path.closePath(); }
