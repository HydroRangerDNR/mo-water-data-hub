// The cutaway block, drawn off screen with the Site screen's own drawing and turned into a picture for paper. The words on it are lines and letters, so they stay sharp.
import { loadThree, makeBlock, fitHalf, fitFacing, curveOf } from "../site/block.js";
import { layersAt } from "../../engine/column.js";
import { ROCKS } from "../lib/rocks.js";
import { text, line, svg, dropAtMile, mileShort } from "./figures.js";
import { feetShort, whole } from "../lib/format.js";

const SHARP = 2.4, NAMES = 150;               // picture units per page unit; room at the right for the rock names

/** Draws the block for one result. Gives { src, marks } or null when this machine cannot draw it. */
export async function photographBlock(r, site, W, H, fs = 11.5) {
  let block = null; const host = document.createElement("div"); host.style.cssText = "position:fixed;left:-9999px;top:0;width:10px;height:10px;overflow:hidden"; document.body.append(host);
  try {
    const THREE = await loadThree(); let drawn = 0, settled = null; const twice = new Promise((done) => { settled = done; });
    block = makeBlock(THREE, host, { still: true, fine: true, onDraw: () => { if (++drawn >= 2) settled(); } });
    block.build({ site, result: r, half: fitHalf(r), facing: fitFacing(r, 90) }); block.g.wells.forEach((w) => { w.over = w.n.drop?.p50 > r.scenario.limit_ft; });
    const w = (W - NAMES) * SHARP; block.resize(W * SHARP, H * SHARP, { x: 4 * SHARP, y: 20 * SHARP, w: w - 8 * SHARP, h: (H - 26) * SHARP });
    block.water(r, { curve: curveOf(r), day: r.scenario.days, range: false, jump: true });
    await Promise.race([twice, new Promise((done) => setTimeout(done, 7000))]);           // the second drawing is the one with the real hill shading
    const src = block.picture(), img = new Image(); img.src = src; await img.decode(); return { src, marks: marks(block, r, site, W, H, fs), pull: block.pull, half: block.g.half };
  } catch (error) { console.warn("The cutaway could not be drawn for paper:", error.message); return null; } finally { block?.end(); host.remove(); }
}

/** The words on the block: the pumping well, the drop at two distances, and the rock names down the right edge. */
function marks(block, r, site, W, H, fs) {
  const g = block.g, at = (p) => p.map((v) => v / SHARP), plate = (x, y, t, { a = "middle", bg = "#fff", ink = "#1D1A15" } = {}) => { const w = t.length * fs * 0.55 + 9, left = a === "middle" ? x - w / 2 : a === "end" ? x - w : x; return `<rect x="${left.toFixed(1)}" y="${(y - fs).toFixed(1)}" width="${w.toFixed(1)}" height="${(fs * 1.4).toFixed(1)}" fill="${bg}" rx="1.5"/>` + text(left + w / 2, y, t, { a: "middle", b: 1, fill: ink }); };
  let s = ""; const [px, py] = at(block.spot(0, 1, 0)); s += plate(px, py - 8, "Pumping well");
  let low = 0; const half = g.half; for (const mi of ({ 2.5: [0.5, 2], 5: [1, 5], 10: [1, 5] })[half] ?? [0.5, 1]) { if (mi >= half * 1.05) continue; const [x, y] = at(block.onSheet(Math.min(mi, half * 0.97), mi < half * 0.3 ? 1.15 : 0.5)), yy = low && Math.abs(y - low) < fs * 1.7 ? low + fs * 1.7 : y; low = yy; s += plate(x, yy + fs * 0.4, `${mileShort(mi)}: ${feetShort(dropAtMile(r, mi))} ft`, { bg: "#0B3FB8", ink: "#fff" }); }
  const spot = g.site && block.placeOf(10, -10), found = spot && layersAt(site, spot.lat, spot.lon); let last = -99;
  for (const l of found?.layers ?? []) {
    const top = block.land(10, -10) - l.top * g.ft, low = Math.max(g.base, block.land(10, -10) - l.bot * g.ft); if (top <= g.base || l.bot - l.top < g.deep * 0.012) continue;
    const [x, y] = at(block.spot(10, (top + low) / 2, -10)), yy = Math.max(y, last + fs * 1.3, fs); if (yy > H - 2) continue; last = yy; s += line(x + 2, y, W - NAMES + 12, yy, "#1F1B33", 0.9) + text(W - NAMES + 15, yy + fs * 0.35, ROCKS[l.code]?.short ?? l.code, { b: l.code === r.well.unit ? 1 : 0 });
  }
  return svg(W, H, s, `Cutaway of the ground, ${half} miles from the well to each edge. The well is ${whole(r.scenario.depth_ft)} feet deep.`, fs).replace("<svg ", '<svg class="over" ');
}
