// The atlas linework over the block (Figure 1): the neat line, latitude and longitude ticks, the scale bar and north arrow,
// the depth scale on the cut face, the line of section A-A', and the names on the map. All of it is SVG over the canvas, in the
// same pixels as the block, so the linework is sharp and every word is real text.
//
//   const frame = makeFrame(svg, solid, ground);
//   frame.layout(inner)          after the block is sized: inner = the neat line's box { x0, y0, x1, y1 }
//   frame.draw({ sunk, names, starts, small, section, rivers })   on every redraw; sunk = how far the top has moved down
//   frame.moveNames(names)       while the names on the map glide to their places (js/home/names.js): moves them, nothing else
//   frame.grip(sunk)             where the map's gold depth handle stands (js/home/ruler.js): its right edge, level with the cut
import { whole } from "../lib/format.js";
import { put } from "../lib/put.js";
import { unpack } from "./plan.js";
import { FLOOR_FT } from "./solid.js";
import { svgNames, svgTowns } from "./names.js";
import { HANDLE } from "./ruler.js";

/** Miles in one degree of longitude at a latitude (the same figure the engine uses). */
export const milesPerDegLon = (lat) => 69.17 * Math.cos(lat * Math.PI / 180);
/** The southwest corner of Missouri: the depth scale and the gold handle stand beside the cut face there, with the scale bar above them. */
export const CORNER = [36.4995, -94.6179];
/** How far west of that corner the depth scale stands, and with it the handle's right edge, in pixels. */
export const SCALE_GAP = 9;

/** The pump symbol of the printed plate: a red overprint ring with a cross, the way structure symbols are printed. */
export function pumpSymbol(x, y, s = 1) {
  const r = 6.5 * s, f = (v) => v.toFixed(1);
  return `<g class="pump"><circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" class="ring" stroke-width="${f(2 * s)}"/>`
    + `<path d="M${f(x - r * 1.55)} ${f(y)}H${f(x - r * 0.45)}M${f(x + r * 0.45)} ${f(y)}H${f(x + r * 1.55)}M${f(x)} ${f(y - r * 1.55)}V${f(y - r * 0.45)}M${f(x)} ${f(y + r * 0.45)}V${f(y + r * 1.55)}" stroke-width="${f(1.6 * s)}"/>`
    + `<circle cx="${f(x)}" cy="${f(y)}" r="${f(1.9 * s)}" class="dot"/></g>`;
}
/** The same symbol in its own small picture, for lists. */
export const pumpIcon = (px = 20) => `<svg class="pi" width="${px}" height="${px}" viewBox="-11 -11 22 22" aria-hidden="true">${pumpSymbol(0, 0, 1)}</svg>`;

/** Where a horizontal line at plan height y crosses the state's outline: the west and east ends, in plan units. */
function crossing(outline, y) {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0, n = outline.length; i < n; i += 2) {
    const x1 = outline[i], y1 = outline[i + 1], j = (i + 2) % n, x2 = outline[j], y2 = outline[j + 1];
    if ((y1 - y) * (y2 - y) < 0) { const x = x1 + (y - y1) / (y2 - y1) * (x2 - x1); lo = Math.min(lo, x); hi = Math.max(hi, x); }
  }
  return lo < hi ? [lo, hi] : null;
}

export function makeFrame(svg, solid, ground) {
  const { shapes } = ground, outline = unpack(shapes.outline), mid = (shapes.south + shapes.north) / 2;
  let inner = null, boxes = [], fixed = [], parts = null;
  const f = (v) => v.toFixed(1);
  const xOf = (lon) => solid.pointOf(mid, lon)[0];
  /** Plan height (canvas pixels on the land surface) of a latitude. */
  const yOf = (lat) => solid.pointOf(lat, shapes.west)[1];
  /** Pixels in one mile across, at a latitude. */
  const pxPerMile = (lat) => (xOf(-91) - xOf(-92)) / milesPerDegLon(lat);
  /** The state's outline as an SVG path in canvas pixels on the land surface. */
  const statePath = () => { const b = solid.box; let d = ""; for (let i = 0; i < outline.length; i += 2) d += (i ? "L" : "M") + f(b.x + outline[i] * b.w) + " " + f(b.y + outline[i + 1] * b.w * solid.squash); return d + "Z"; };

  /** The parts that change only with the size: neat line, longitude ticks, scale bar, north arrow. */
  function layout(next) {
    inner = next; const { x0, y0, x1, y1 } = inner, [cx, cy] = solid.pointOf(...CORNER), g = [];
    g.push(`<defs><clipPath id="hk-state"><path d="${statePath()}"/></clipPath></defs>`);
    g.push(`<rect class="neat" x="${f(x0)}" y="${f(y0)}" width="${f(x1 - x0)}" height="${f(y1 - y0)}"/><rect class="neat-out" x="${f(x0 - 5)}" y="${f(y0 - 5)}" width="${f(x1 - x0 + 10)}" height="${f(y1 - y0 + 10)}"/>`);
    // Longitude ticks along the top: long ones with their degree at whole degrees, short ones at the half degrees.
    // They run the whole width of the neat line, which can be wider than the state.
    const perDegree = xOf(-91) - xOf(-92), west = -92 + (x0 - xOf(-92)) / perDegree, east = -92 + (x1 - xOf(-92)) / perDegree;
    for (let v = Math.ceil(west * 2) / 2; v <= east; v += 0.5) {
      const x = xOf(v), whole1 = Number.isInteger(v);
      g.push(`<path class="tick" d="M${f(x)} ${f(y0 - 5)}V${f(y0 - 5 - (whole1 ? 10 : 5))}"/>`);
      if (whole1) g.push(`<text class="gr" x="${f(x)}" y="${f(y0 - 21)}" text-anchor="middle">${Math.abs(v)}°</text>`);
    }
    // Scale bar and north arrow in the open corner west of the state line, clear of the depth handle below them even when the cut is at the land surface.
    // On a narrow screen the corner is small: the scale bar keeps its length in words beside it, and the north arrow is left out
    // (north is up, as the degree ticks show).
    const tiny = cx - x0 < 90, room = cx - x0 - 24, per = pxPerMile(CORNER[0]), miles = [50, 25, 10].find((m) => m * per <= room) ?? 10, len = miles * per, bx = x0 + 12, by = cy - HANDLE.tall / 2 - 14;
    g.push(`<g class="scalebar"><rect x="${f(bx)}" y="${f(by)}" width="${f(len / 2)}" height="5" class="fill"/><rect x="${f(bx + len / 2)}" y="${f(by)}" width="${f(len / 2)}" height="5" class="open"/>`
      + (tiny ? `<text class="sb" x="${f(bx)}" y="${f(by - 6)}">${miles} mi</text></g>` : `<text class="sb" x="${f(bx)}" y="${f(by - 6)}">0</text><text class="sb" x="${f(bx + len)}" y="${f(by - 6)}" text-anchor="end">${miles} mi</text></g>`));
    const nx = bx + 9, ny = by - 34; fixed = [[bx - 2, by - 18, bx + len + 2, by + 7]].concat(tiny ? [] : [[nx - 8, ny - 22, nx + 22, ny + 6]]);
    if (!tiny) g.push(`<g class="north" aria-hidden="true"><path d="M${f(nx)} ${f(ny - 20)}L${f(nx + 6)} ${f(ny + 4)}L${f(nx)} ${f(ny - 2)}Z" class="fill"/><path d="M${f(nx)} ${f(ny - 20)}L${f(nx - 6)} ${f(ny + 4)}L${f(nx)} ${f(ny - 2)}Z" class="open"/><text class="sb" x="${f(nx + 11)}" y="${f(ny + 3)}">N</text></g>`);
    svg.innerHTML = g.join("") + '<g class="moving"><g class="scales"></g><g class="top"><g class="ground"></g><g class="names"></g><g class="places"></g></g></g>';
    parts = Object.fromEntries(["scales", "top", "ground", "names", "places"].map((name) => [name, svg.querySelector("." + name)]));
  }

  /** The line of section A-A' across the state at a latitude, on the top face. */
  function sectionLine(lat) {
    const b = solid.box, y = yOf(lat), ends = crossing(outline, (y - b.y) / b.w / solid.squash); if (!ends) return "";
    const xa = b.x + ends[0] * b.w, xb = b.x + ends[1] * b.w;
    return `<g class="secline"><path d="M${f(xa)} ${f(y)}H${f(xb)}" class="dash"/><path d="M${f(xa)} ${f(y - 7)}V${f(y + 7)}M${f(xb)} ${f(y - 7)}V${f(y + 7)}"/>`
      + `<text class="sec" x="${f(xa - 7)}" y="${f(y + 6)}" text-anchor="end">A</text><text class="sec" x="${f(xb + 7)}" y="${f(y + 6)}">A′</text></g>`;
  }

  /** Where the gold handle stands: its right edge on the depth scale, level with the cut. */
  const grip = (sunk) => { const [cx, cy] = solid.pointOf(...CORNER); return [cx - SCALE_GAP, cy + sunk]; };

  /**
   * The depth scale beside the southwest corner, from the land surface to the floor of the block, and the line from the gold
   * handle to the cut. Numbers the handle covers are left out, and so is one that would touch the number above it; the floor
   * keeps its number before the one above it does.
   */
  function faceScale(sunk) {
    const [x, y] = grip(sunk), land = y - sunk, yAt = (ft) => land + solid.drop(ft), out = [`<path d="M${f(x)} ${f(land)}V${f(yAt(FLOOR_FT))}"/>`], shown = [];
    for (let ft = 0; ft <= FLOOR_FT; ft += 500) {
      const at = yAt(ft); out.push(`<path d="M${f(x)} ${f(at)}h-6"/>`);
      if (Math.abs(at - y) < HANDLE.tall / 2 + 8) continue;
      if (shown.length && at - shown.at(-1).at < 13) { if (ft < FLOOR_FT) continue; shown.pop(); }
      shown.push({ ft, at });
    }
    return `<g class="facescale">${out.join("")}<path class="lead" d="M${f(x)} ${f(y)}h${SCALE_GAP}"/>`
      + shown.map((m) => `<text class="fd" x="${f(x - 10)}" y="${f(m.at + 4)}" text-anchor="end">${whole(m.ft)} ft</text>`).join("") + "</g>";
  }

  /** The room the depth scale and its handle take, for the callout to keep off. */
  function scaleBoxes(sunk) {
    const [x, y] = grip(sunk), land = y - sunk;
    return [[x - 56, land - 8, x + SCALE_GAP, land + solid.drop(FLOOR_FT) + 8], [x - HANDLE.wide, y - HANDLE.tall / 2, x, y + HANDLE.tall / 2]];
  }

  /** The printed crosses where whole degrees of latitude and longitude meet. */
  function crosses() {
    const out = []; for (let lat = Math.ceil(shapes.south); lat <= Math.floor(shapes.north); lat++) for (let lon = Math.ceil(shapes.west); lon <= Math.floor(shapes.east); lon++) { const [x, y] = solid.pointOf(lat, lon); out.push(`M${f(x - 4.5)} ${f(y)}H${f(x + 4.5)}M${f(x)} ${f(y - 4.5)}V${f(y + 4.5)}`); }
    return `<path class="cross" clip-path="url(#hk-state)" d="${out.join("")}"/>`;
  }
  /** Latitude ticks on both sides. They belong to the top face, so they move down with it. */
  function latitudes(sunk, small) {
    const { x0, y0, x1, y1 } = inner, g = [];
    for (let v = Math.ceil(shapes.south * 2) / 2; v <= shapes.north; v += 0.5) {
      const y = yOf(v) + sunk, whole1 = Number.isInteger(v); if (y < y0 + 4 || y > y1 - 4) continue;
      const L = whole1 ? 10 : 5; g.push(`<path class="tick" d="M${f(x0 - 5)} ${f(y)}h-${L}M${f(x1 + 5)} ${f(y)}h${L}"/>`);
      if (whole1 && !small) g.push(`<text class="gr lat" x="${f(x0 - 19)}" y="${f(y + 4.5)}" text-anchor="end">${v}°</text><text class="gr lat" x="${f(x1 + 19)}" y="${f(y + 4.5)}">${v}°</text>`);
    }
    return g.join("");
  }

  /** Redraws what moves with the cut. Each part is written again only when something in it changed. */
  function draw({ sunk, names = [], starts = [], small = false, section = null, rivers = null }) {
    if (!inner) return;
    put(parts.scales, latitudes(sunk, small) + faceScale(sunk));
    parts.top.setAttribute("transform", `translate(0 ${f(sunk)})`);          // everything printed on the top face goes down with the cut
    put(parts.ground, crosses() + (section === null ? "" : sectionLine(section)));
    put(parts.names, svgNames(names)); moveNames(names);
    // Towns keep clear of the rock names and the starting sites; river names then keep clear of both.
    const marks = starts.map(([, , lat, lon]) => { const [x, y] = solid.pointOf(lat, lon); return [x - 8, y - 8, x + 8, y + 8]; });
    const towns = svgTowns(names, solid, small, small ? [] : marks);          // on a phone the big towns matter more
    const rv = rivers ? rivers(solid, names, small, towns.boxes.concat(marks)) : { svg: "", boxes: [] };
    put(parts.places, towns.svg + rv.svg + starts.map(([, , lat, lon]) => pumpSymbol(...solid.pointOf(lat, lon), small ? 0.8 : 1)).join(""));
    // Where the words on the top face are now, in canvas pixels, so the callout can keep off them.
    boxes = names.map((n) => [n.x - n.w / 2, n.y - n.h / 2, n.x + n.w / 2, n.y + n.h / 2]).concat(towns.boxes, rv.boxes).map((t) => [t[0], t[1] + sunk, t[2], t[3] + sunk]).concat(fixed, scaleBoxes(sunk));
  }
  /** Draws each name where it is on its way to its place. At its place it stands as written, with nothing set on it. */
  function moveNames(names) {
    names.forEach((n, k) => {
      const el = parts.names.children[k], off = Math.abs(n.dx) + Math.abs(n.dy) > 0;
      if (off) el.setAttribute("transform", `translate(${f(n.dx)} ${f(n.dy)})`); else if (el.hasAttribute("transform")) el.removeAttribute("transform");
      if (n.alpha < 1) el.setAttribute("opacity", n.alpha.toFixed(2)); else if (el.hasAttribute("opacity")) el.removeAttribute("opacity");
    });
  }

  return { layout, draw, moveNames, grip, pxPerMile, xOf, yOf, get inner() { return inner; }, get boxes() { return boxes; } };
}

