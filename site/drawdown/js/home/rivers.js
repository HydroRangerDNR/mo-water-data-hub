// River names on the block, set along calm stretches of the big rivers the way a printed map letters them.
// The stretches come from the background map's lettering file (basemap/overlays/river_names.geojson, USGS National Hydrography
// Dataset); which ones carry a name is decided here, so the names keep clear of the rock names and the towns at every size.
import { safe } from "../lib/format.js";
import { serif } from "./inks.js";

const FILE = new URL("../../basemap/overlays/river_names.geojson", import.meta.url).href;
/** The rivers named on the plate, and how many times each. */
const WANT = [["Missouri River", 2], ["Mississippi River", 1], ["Osage River", 1], ["Grand River", 1], ["Black River", 1]];
const SIZE = 12.5, pen = document.createElement("canvas").getContext("2d");

/** Loads the stretches once. Gives a function that writes the names for the block as it is now laid out: { svg, boxes }. */
export async function riverNames() {
  const r = await fetch(FILE); if (!r.ok) throw new Error("Could not load the river names");
  const wanted = new Map(WANT), lines = (await r.json()).features.filter((f) => wanted.has(f.properties.name) && f.geometry.type === "LineString").map((f) => ({ name: f.properties.name, pts: f.geometry.coordinates }));
  let key = "", made = { svg: "", boxes: [] };
  return (solid, names, small, keepClear = []) => {
    if (small) return { svg: "", boxes: [] };
    const b = solid.box, k = [b.x, b.y, b.w, names.map((n) => `${n.i}:${Math.round(n.x / 8)}:${Math.round(n.y / 8)}`).join(), keepClear.map((t) => t.map(Math.round).join(":")).join()].join("|"); if (k === key) return made; key = k;
    pen.font = `italic 400 ${SIZE}px ${serif()}`;
    const taken = names.map((n) => [n.x - n.w / 2 - 4, n.y - n.h / 2 - 4, n.x + n.w / 2 + 4, n.y + n.h / 2 + 4]).concat(keepClear), out = [], count = new Map();
    // Candidates: stretches long and straight enough on screen to hold the name. The straightest come first, longest first
    // among them; a river with no calm stretch (the Grand and the Mississippi bend a lot at this scale) takes a bendier one.
    const seen = lines.map((l) => {
      const p = l.pts.map(([lon, lat]) => solid.pointOf(lat, lon)), [xa, ya] = p[0], [xb, yb] = p.at(-1), len = Math.hypot(xb - xa, yb - ya), w = pen.measureText(l.name).width;
      const bend = Math.max(...p.map(([x, y]) => Math.abs((xb - xa) * (ya - y) - (xa - x) * (yb - ya)) / (len || 1)));
      return { ...l, p, xa, ya, xb, yb, len, w, bend };
    }).filter((s) => s.len > s.w * 0.4 && s.bend < 14).sort((a, b) => (a.bend >= 8) - (b.bend >= 8) || b.len - a.len);
    for (const s of seen) {
      const n = count.get(s.name) ?? 0; if (n >= wanted.get(s.name)) continue;
      let ang = Math.atan2(s.yb - s.ya, s.xb - s.xa); if (ang > Math.PI / 2) ang -= Math.PI; if (ang < -Math.PI / 2) ang += Math.PI;
      if (Math.abs(ang) > 1.15) continue;                                       // steeper than about 65 degrees is hard to read
      // The name sits beside the stretch, on whichever bank has room; rivers inside the state are named inside it.
      const mx = (s.xa + s.xb) / 2, my = (s.ya + s.yb) / 2, hw = s.w / 2 + 4, hh = SIZE * 0.7, bx = Math.abs(Math.cos(ang)) * hw + Math.abs(Math.sin(ang)) * hh, byy = Math.abs(Math.sin(ang)) * hw + Math.abs(Math.cos(ang)) * hh;
      let cx = 0, cy = 0, box = null;
      for (const side of [1, -1]) {
        const x = mx + Math.sin(ang) * 9 * side, y = my - Math.cos(ang) * 9 * side, k = [x - bx, y - byy, x + bx, y + byy], at = solid.spotAt(x, y, 0);
        if (k[0] < b.x || k[2] > b.x + b.w || taken.some((t) => k[0] < t[2] && k[2] > t[0] && k[1] < t[3] && k[3] > t[1])) continue;
        if (s.name !== "Mississippi River" && !(at && at.wall === undefined)) continue;
        cx = x; cy = y; box = k; break;
      }
      if (!box) continue;
      if (n && out.some((o) => o.name === s.name && Math.hypot(o.x - cx, o.y - cy) < b.w * 0.3)) continue;
      taken.push(box); count.set(s.name, n + 1);
      out.push({ name: s.name, x: cx, y: cy, deg: ang * 180 / Math.PI, box });
    }
    made = { svg: out.map((o) => `<text class="rv" x="${o.x.toFixed(1)}" y="${(o.y + SIZE * 0.35).toFixed(1)}" text-anchor="middle" transform="rotate(${o.deg.toFixed(1)} ${o.x.toFixed(1)} ${o.y.toFixed(1)})">${safe(o.name)}</text>`).join(""), boxes: out.map((o) => o.box) };
    return made;
  };
}
