// A small map for the streams question: the well, its own watershed, the big rivers and the numbered gages. North is up.
// Hovering a gage, the well or the watershed shows its name. Nothing on it moves or zooms the map.
import { getFile } from "../store.js";
import { safe } from "../lib/format.js";

const W = 420, H = 330, PAD = 34;

/** Draws the map once for a place. It never moves by itself. */
export async function drawPlace(el, { shed, gages, streams, point }) {
  if (!shed || !gages.length) { el.innerHTML = ""; return; }
  const [rivers, state] = await Promise.all([getFile("basemap/overlays/rivers.geojson"), getFile("basemap/overlays/state.geojson")]);
  // The window: the well, its watershed and every gage, with room around them.
  const spots = [[point.lon, point.lat], ...gages.map((g) => [g.lon, g.lat]), ...shed.rings[0]], xs = spots.map((p) => p[0]), ys = spots.map((p) => p[1]);
  const middle = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2], squeeze = Math.cos(middle[1] * Math.PI / 180);
  const scale = Math.min((W - 2 * PAD) / Math.max(0.05, (Math.max(...xs) - Math.min(...xs)) * squeeze), (H - 2 * PAD) / Math.max(0.05, Math.max(...ys) - Math.min(...ys)));
  const at = ([lon, lat]) => [W / 2 + (lon - middle[0]) * squeeze * scale, H / 2 - (lat - middle[1]) * scale];
  const linesOf = (g) => (g.type === "LineString" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates.flat() : g.coordinates);
  const near = (p) => p[0] > -W && p[0] < 2 * W && p[1] > -H && p[1] < 2 * H;
  const path = (line, close = "") => line.map((p, i) => { const [x, y] = at(p); return `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`; }).join("") + close;
  const water = rivers.features.map((f) => `<path d="${linesOf(f.geometry).filter((line) => line.some((p) => near(at(p)))).map((line) => path(line)).join("")}" stroke-width="${Math.max(1, f.properties.width * 0.7).toFixed(1)}"/>`).filter((t) => !t.includes('d=""')).join("");
  const small = streams.map(([width, line]) => `<path d="${path(line)}" stroke-width="${width}"/>`).join("");
  const long = [5, 10, 20, 50, 100].filter((m) => m / 69 * scale < W * 0.4).at(-1) ?? 5, bar = long / 69 * scale, [px, py] = at([point.lon, point.lat]);
  const marks = gages.map((g, i) => { const [x, y] = at([g.lon, g.lat]); return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><title>${i + 1}. ${safe(`${g.river} ${g.spot}`)}</title><circle r="10.5"/><text y="4.6">${i + 1}</text></g>`; }).join("");
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Map of the well, its watershed ${safe(shed.name)}, and the gages ${safe(gages.map((g, i) => `${i + 1}, ${g.river} ${g.spot}`).join("; "))}">
    <path class="st-state" d="${linesOf(state.features[0].geometry).map((r) => path(r, "Z")).join("")}"/><path class="st-shed" d="${shed.rings.map((r) => path(r, "Z")).join("")}"><title>Watershed: ${safe(shed.name)}</title></path><g class="st-rivers">${small}${water}</g><g class="st-gages">${marks}</g>
    <path class="st-well" d="M${px.toFixed(1)} ${(py - 8).toFixed(1)}l8 8-8 8-8-8Z"><title>Your well</title></path><g class="st-bar"><path d="M14 ${H - 14}v-6m0 3h${bar.toFixed(1)}m0-3v6"/><text x="${(20 + bar).toFixed(1)}" y="${H - 12}">${long} miles</text></g></svg>
    <p><span><i class="st-gem"></i>Your well</span> <span><i class="st-white"></i>Its watershed, ${safe(shed.name)}</span> <span><i class="st-no">1</i>Gage in the list</span></p>`;
}
