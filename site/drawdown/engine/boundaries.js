// Rivers and walls (bluffs, valley sides, sealing faults) as straight lines, and the mirror-image wells that
// stand in for them.
//
// The idea (Ferris and others, 1962, USGS Water-Supply Paper 1536-E, "Theory of images"):
//   river: an imaginary well the same distance beyond the line, putting water IN at the same rate. The two cancel
//          on the line, so the river's level never moves.
//   wall:  an imaginary well the same distance beyond the line, pumping at the same rate. The two pull equally
//          on the line, so no water crosses it.
// Two lines facing each other (a valley) act like two facing mirrors: images of images, without end. They are
// added outward until the next ones are too far away to matter (see reachNeeded in drawdown.js).
//
// A line is { kind: "river" | "wall", x1, y1, x2, y2 } in local feet (x east, y north),
//        or { kind, x, y, bearing_deg } (a point on it and its compass bearing, 0 = north, 90 = east).

export const PARALLEL_WITHIN_DEG = 15;     // lines this close to parallel are treated as parallel
export const SQUARE_WITHIN_DEG = 15;       // lines this close to a right angle are treated as square
const SIGN = { river: -1, wall: 1 };

/** Turns either way of writing a line into a point (x, y) and a direction angle in degrees, 0 to 180 from east. */
function readLine(line, index) {
  if (!(line.kind in SIGN)) throw new RangeError(`boundary ${index + 1}: kind must be "river" or "wall"`);
  const twoPoints = line.x1 !== undefined;
  const x = twoPoints ? line.x1 : line.x, y = twoPoints ? line.y1 : line.y;
  const dx = twoPoints ? line.x2 - line.x1 : Math.sin(line.bearing_deg * Math.PI / 180);
  const dy = twoPoints ? line.y2 - line.y1 : Math.cos(line.bearing_deg * Math.PI / 180);
  if (![x, y, dx, dy].every(Number.isFinite) || Math.hypot(dx, dy) === 0) {
    throw new RangeError(`boundary ${index + 1}: needs two different points, or a point and a bearing`);
  }
  return { kind: line.kind, name: line.name ?? null, x, y, angle: ((Math.atan2(dy, dx) * 180 / Math.PI) % 180 + 180) % 180 };
}

/** Smallest angle between two undirected lines, 0 to 90 degrees. */
const angleBetween = (a, b) => { const d = Math.abs(a - b) % 180; return Math.min(d, 180 - d); };

/** Signed turn from line angle b to line angle a, -90 to 90 degrees. */
const turn = (a, b) => ((a - b + 90) % 180 + 180) % 180 - 90;

/**
 * Sorts the lines into those running one way ("along") and those square to them ("across").
 * Answers: which mirror-image pattern applies. Any mix works: one river, one wall, river plus wall, a valley with
 * two walls, a river inside a valley, a corner, or a closed box.
 * Rules, each reported in `notes` when it changes anything:
 *   - lines within 15 degrees of parallel (or of square) are turned to exactly parallel (or square), each about its
 *     own nearest point to the main well, so its distance from the well does not change;
 *   - a line at any other angle is left out, because no exact image pattern exists for it. The nearest line to the
 *     well always stays.
 * main = { x, y } of the main pumping well, feet.
 */
export function layOutBoundaries(lines, main) {
  const notes = [], leftOut = [];
  const read = (lines ?? []).map(readLine).map((line) => {
    // Slide the reference point to the spot on the line nearest the main well.
    const a = line.angle * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a);
    const s = (main.x - line.x) * dx + (main.y - line.y) * dy;
    const x = line.x + s * dx, y = line.y + s * dy;
    return { ...line, x, y, distance: Math.hypot(main.x - x, main.y - y) };
  }).sort((p, q) => p.distance - q.distance);
  if (!read.length) return { angle: 0, along: [], across: [], notes, leftOut };

  const first = read[0], along = [], across = [], turns = [];
  for (const line of read) {
    const gap = angleBetween(line.angle, first.angle);
    if (gap <= PARALLEL_WITHIN_DEG) { along.push(line); turns.push(turn(line.angle, first.angle)); }
    else if (gap >= 90 - SQUARE_WITHIN_DEG) { across.push(line); turns.push(turn(line.angle + 90, first.angle)); }
    else {
      leftOut.push(line);
      notes.push(`The ${line.name ?? line.kind} meets the nearer ${first.kind} at ${Math.round(gap)} degrees; it is left out.`);
    }
  }
  const angle = first.angle + turns.reduce((sum, t) => sum + t, 0) / turns.length;
  const worst = Math.max(...turns.map((t) => Math.abs(t - (angle - first.angle))));
  if (worst > 0.5) notes.push(`Boundary lines were turned by up to ${Math.round(worst)} degrees to line up with each other.`);

  // Position of each line measured square to its own direction, as a single number.
  const rad = angle * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad);
  const place = (line, isAlong) => ({ kind: line.kind, name: line.name, distance_ft: line.distance,
    at: isAlong ? -line.x * sin + line.y * cos : line.x * cos + line.y * sin });
  const byPlace = (p, q) => p.at - q.at;
  return { angle, cos, sin, notes, leftOut,
    along: along.map((l) => place(l, true)).sort(byPlace), across: across.map((l) => place(l, false)).sort(byPlace) };
}

/** The nearest lines on each side of a position. A line farther than the nearest one cannot matter: a river holds its
 *  level and a wall passes nothing, so whatever lies beyond is cut off. */
function roomAround(lines, position) {
  let low = null, high = null;
  for (const line of lines) {
    if (line.at <= position) low = line;
    else if (!high) high = line;
  }
  return { low, high };
}

/**
 * The mirror images of a well in one direction: a list of [position, sign].
 * One line gives one image. Two lines a and b (width w = b - a) give, for every whole number n,
 *   position c + 2nw with sign (sa sb)^n     and     position 2a - c + 2nw with sign sa (sa sb)^n
 * where s is -1 for a river and +1 for a wall. n runs out to `reach` feet (rule in drawdown.js).
 */
function imagesInOneDirection(c, { low, high }, reach, maxPairs) {
  if (!low && !high) return { list: [[c, 1]], full: true };
  if (!low || !high) { const l = low ?? high; return { list: [[c, 1], [2 * l.at - c, SIGN[l.kind]]], full: true }; }
  const width = high.at - low.at, wanted = Math.ceil(reach / (2 * width)) + 1, count = Math.min(wanted, maxPairs);
  const sa = SIGN[low.kind], loop = sa * SIGN[high.kind], list = [];
  for (let k = 0; k <= count; k++) {
    for (const n of k ? [-k, k] : [0]) {
      const s = loop < 0 && k % 2 ? -1 : 1;
      list.push([c + 2 * n * width, s], [2 * low.at - c + 2 * n * width, sa * s]);
    }
  }
  return { list, full: count === wanted };
}

/**
 * Every image of one well, in the turned coordinates of the layout, plus the room it sits in.
 * maxPairs guards against a hopelessly narrow valley; `full` is false when the guard cut the list short.
 */
export function imagesOfWell(layout, well, reach, maxPairs = 20000) {
  const [p, q] = turned(layout, well.x, well.y);
  const roomQ = roomAround(layout.along, q), roomP = roomAround(layout.across, p);
  const inQ = imagesInOneDirection(q, roomQ, reach, maxPairs), inP = imagesInOneDirection(p, roomP, reach, maxPairs);
  const list = [];
  for (const [pp, sp] of inP.list) for (const [qq, sq] of inQ.list) list.push([pp, qq, sp * sq]);
  return { list, full: inQ.full && inP.full, roomP, roomQ };
}

/** A map point in the layout's turned coordinates: p runs along the first line, q square to it. */
export function turned(layout, x, y) {
  if (!layout.cos && !layout.sin) return [x, y];
  return [x * layout.cos + y * layout.sin, -x * layout.sin + y * layout.cos];
}

/**
 * Which side of the boundaries a point is on, seen from a well: "same", "across_river" or "beyond_wall".
 * Both of the last two get a drop of exactly zero from that well, because the line is assumed to cut the whole aquifer.
 */
export function sideOf(images, p, q) {
  for (const [room, at] of [[images.roomQ, q], [images.roomP, p]]) {
    const tiny = 1e-6 * (1 + Math.abs(at));
    const crossed = room.low && at < room.low.at - tiny ? room.low : room.high && at > room.high.at + tiny ? room.high : null;
    if (crossed) return crossed.kind === "river" ? "across_river" : "beyond_wall";
  }
  return "same";
}
