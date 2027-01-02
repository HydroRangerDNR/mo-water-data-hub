// The picture on top of the block: real hill shading, valley sand, streams, the state line and the distance rings.
import { getFile } from "../store.js";
import { ringsFor } from "./block.js";

const RELIEF = new URL("../../basemap/relief/", import.meta.url).href, Z = 10, TILE = 512, SIZE = 1200;
const pictures = new Map();
/** One hill-shading tile, or null where there is none. */
function tile(x, y) {
  const key = `${Z}/${x}/${y}`;
  if (!pictures.has(key)) pictures.set(key, new Promise((done) => { const i = new Image(); i.onload = () => done(i); i.onerror = () => done(null); i.src = RELIEF + key + ".webp"; }));
  return pictures.get(key);
}

/** Returns a canvas at once and fills in the hill shading when its files arrive; `ready` is called then. inks = LOOKS.*.land of block.js. */
export function landPicture(g, placeOf, blockOf, ready, inks) {
  const c = document.createElement("canvas"), p = c.getContext("2d"), k = SIZE / 20; c.width = c.height = SIZE;
  const at = ([lon, lat]) => { const [x, z] = blockOf({ lat, lon }); return [(x + 10) * k, (z + 10) * k]; };
  const trace = (line) => { p.beginPath(); line.forEach((q, i) => { const [x, y] = at(q); i ? p.lineTo(x, y) : p.moveTo(x, y); }); };
  function paint(tiles, state) {
    p.setTransform(1, 0, 0, 1, 0, 0); p.globalAlpha = 1; p.globalCompositeOperation = "source-over"; p.fillStyle = inks.ground; p.fillRect(0, 0, SIZE, SIZE);
    // Valley floors carry the yellow of river sand and gravel.
    p.fillStyle = inks.valley;
    for (const v of g.site.valleys) { p.beginPath(); for (const ring of v.geometry.coordinates) { ring.forEach((q, i) => { const [x, y] = at(q); i ? p.lineTo(x, y) : p.moveTo(x, y); }); p.closePath(); } p.fill("evenodd"); }
    // Hill shading: gray 128 changes nothing, darker shades, lighter lights.
    const s = Math.sin(g.facing * Math.PI / 180), q = Math.cos(g.facing * Math.PI / 180), world = TILE * 2 ** Z, perMile = world / (360 * g.kx), mx = (g.point.lon + 180) / 360 * world, sin = Math.sin(g.point.lat * Math.PI / 180), my = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * world, f = g.mi * k / perMile;
    p.globalCompositeOperation = "hard-light"; p.globalAlpha = inks.relief;
    for (const { x, y, img } of tiles) if (img) { p.setTransform(s * f, q * f, -q * f, s * f, SIZE / 2, SIZE / 2); p.drawImage(img, x * TILE - mx, y * TILE - my, TILE + 0.6, TILE + 0.6); }
    p.setTransform(1, 0, 0, 1, 0, 0); p.globalCompositeOperation = "source-over"; p.globalAlpha = 1; p.lineJoin = p.lineCap = "round";
    for (const st of [...g.site.streams].sort((a, b) => a.order - b.order)) {
      const real = (st.width_ft ?? 0) / 5280 * g.mi * k; p.strokeStyle = inks.stream; p.lineWidth = Math.max(real, [0, 1.5, 1.8, 2.2, 3, 4, 5, 6.5, 8, 9, 10][st.order] ?? 2.2); if (g.half === 10 && st.order < 4) p.lineWidth *= 0.8;
      for (const line of st.lines) { trace(line); p.stroke(); }
    }
    if (state) { p.setLineDash([16, 7, 3, 7]); p.lineWidth = 4; p.strokeStyle = inks.ink; for (const runs of Object.values(state.states)) for (const run of runs) { trace(run); p.stroke(); } p.setLineDash([]); }
    p.strokeStyle = inks.ink; p.lineWidth = 3.4; for (const mi of ringsFor(g.half)) { const r = mi * g.mi * k; p.beginPath(); p.arc(SIZE / 2, SIZE / 2, r >= SIZE / 2 - 1 ? r - 3 : r, 0, 7); p.stroke(); }
  }
  paint([], null);
  // Which tiles the block touches.
  const lonX = (lon) => (lon + 180) / 360 * 2 ** Z, latY = (lat) => { const s = Math.sin(lat * Math.PI / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** Z; }, far = [[-10, -10], [10, -10], [-10, 10], [10, 10]].map(([x, z]) => placeOf(x, z)), xs = far.map((q) => lonX(q.lon)), ys = far.map((q) => latY(q.lat)), want = [];
  for (let x = Math.floor(Math.min(...xs)); x <= Math.floor(Math.max(...xs)); x++) for (let y = Math.floor(Math.min(...ys)); y <= Math.floor(Math.max(...ys)); y++) want.push(tile(x, y).then((img) => ({ x, y, img })));
  Promise.all([Promise.all(want), getFile("data/state_line.json").catch(() => null)]).then(([tiles, state]) => { paint(tiles, state); ready(); });
  return c;
}
