// The same story without 3D: the rock along a line through the well, the bore, and the water level. The "3D" view shows
// this, with one plain sentence, in a browser that cannot draw in 3D (no WebGL) or whose graphics stopped.
import { paintBed, INK } from "../lib/rocks.js";
import { HYDRO, GOLD, RED, PAPER_HI } from "./engrave.js";
import { readCurve } from "./block.js";

const REACH = 10;               // result.section runs 10 miles each way from the well

/** Reads a list kept at even steps across the picture, at pixel px of W. A gap (null) takes the value next to it. */
const reader = (list, W) => (px) => {
  const n = list.length, at = Math.min(n - 1.001, Math.max(0, px / W * (n - 1))), i = Math.floor(at), a = list[i] ?? null, b = list[i + 1] ?? null;
  if (a === null) return b;
  return b === null ? a : a + (b - a) * (at - i);
};

/** Draws the section on a canvas at its own size on the page. curve = { mi, p50 }: the drop the screen shows. */
export function drawFlat(canvas, result, curve) {
  const W = canvas.clientWidth, H = canvas.clientHeight, sharp = Math.min(2, devicePixelRatio || 1), c = canvas.getContext("2d"), section = result.section, well = result.well;
  if (!W || !H || !section) return;
  canvas.width = W * sharp; canvas.height = H * sharp; c.scale(sharp, sharp);
  const ground = result.place.ground_ft, depth = result.scenario.depth_ft, deep = Math.max(depth, well.aquifer_bot_ft) * 1.25 + 40;
  const high = Math.max(...section.ground_ft.filter(Number.isFinite)), low = ground - deep;
  const y = (elevation) => 30 + (high - elevation) / (high - low) * (H - 44), x = (mi) => (mi + REACH) / (2 * REACH) * W;
  c.save(); c.beginPath(); c.rect(0, 0, W, H - 14); c.clip();
  paintRock(c, section, W, y);
  paintWater(c, { W, x, y, level: ground - well.static_ft, drop: (mi) => Math.min(well.most_it_can_fall_ft, readCurve(curve.mi, curve.p50, Math.max(0.05, Math.abs(mi)))) });
  c.restore();
  paintBore(c, x(0), y(ground), y(ground - Math.min(well.open_from_ft, depth)), y(ground - depth));
}

/** The beds, each from its top to its bottom; where a bed is missing it has no thickness. */
function paintRock(c, section, W, y) {
  const land = reader(section.ground_ft, W);
  for (const [code, unit] of Object.entries(section.units)) {
    const top = reader(unit.top_ft, W), bottom = reader(unit.bot_ft, W);
    paintBed(c, code, 0, W, (px) => y(top(px) ?? land(px)), (px) => (top(px) === null ? y(land(px)) : Math.max(y(top(px)), y(bottom(px)))), 15, 1);
  }
}

/** The level before pumping, dashed, and the level now. */
function paintWater(c, { W, x, y, level, drop }) {
  c.beginPath(); for (let mi = -REACH; mi <= REACH; mi += 0.05) c.lineTo(x(mi), y(level - drop(mi)));
  c.strokeStyle = HYDRO; c.lineWidth = 3; c.stroke();
  c.setLineDash([6, 4]); c.strokeStyle = INK; c.lineWidth = 1.4; c.beginPath(); c.moveTo(0, y(level)); c.lineTo(W, y(level)); c.stroke(); c.setLineDash([]);
}

/** The well: solid casing, then the open part outlined in red, with the pump on top. */
function paintBore(c, x, top, open, bottom) {
  c.fillStyle = INK; c.fillRect(x - 4, top - 12, 8, open - top + 12);
  c.fillStyle = PAPER_HI; c.fillRect(x - 4, open, 8, bottom - open);
  c.strokeStyle = RED; c.lineWidth = 1.6; c.setLineDash([4, 2.4]); c.strokeRect(x - 4, open, 8, bottom - open); c.setLineDash([]);
  c.fillStyle = GOLD; c.strokeStyle = INK; c.lineWidth = 1.5; c.fillRect(x - 8, top - 22, 16, 10); c.strokeRect(x - 8, top - 22, 16, 10);
}
