// Every rock and sand unit: its name, color and map symbol, and how to draw it.
// Hue families were picked by eye from the age ranges in section 33, and symbols from section 37, of the federal
// standard for geologic maps (FGDC-STD-013-2006); they are not exact standard swatches. The colors are the press inks of
// the approved D1 "Survey atlas" plate (ref/mockups/D1_build/geo.py): the same hues, deepened the way a printed geologic
// map is, so they read on D1's warm paper. Shale and tight limestone (OCU) is brick with dashes, as in D1.
//
//   ROCKS.OZL.fill, .line, .name, .short     colors and names
//   paintBed(ctx, code, x0, x1, top, bottom, unit, lineWidth)   one bed on a canvas; top(x), bottom(x) give y
//   rockPattern(code, unit)                  an SVG <pattern> as text, id "rock-CODE"
//   rockSwatch(code, w, h)                   a small canvas for keys and lists

export const ROCKS = {
  SOIL: { fill: "#E4DCC0", line: "#6F6440", symbol: "soil", short: "Soil", name: "Soil and loose material", say: "loose material" },
  ALV: { fill: "#F3E39A", line: "#7A6500", symbol: "gravel", short: "River sand and gravel", name: "River sand and gravel", say: "river sand and gravel" },
  SEL: { fill: "#EDD47E", line: "#7A5C00", symbol: "gravel", short: "Lowlands sand and gravel", name: "Southeast Lowlands sand and gravel", say: "Southeast Lowlands sand and gravel" },
  DRF: { fill: "#E6DDB0", line: "#6E6328", symbol: "drift", short: "Glacial drift", name: "Glacial drift", say: "glacial drift" },
  BVD: { fill: "#E9BE57", line: "#6A4E00", symbol: "gravel", short: "Buried-valley sand", name: "Buried-valley sand and gravel", say: "buried-valley sand and gravel" },
  WLX: { fill: "#EFAE62", line: "#85490A", symbol: "sand", short: "Wilcox sand", name: "Wilcox sand", say: "Wilcox sand" },
  PCC: { fill: "#CFA774", line: "#5A3F12", symbol: "shale", short: "Porters Creek clay", name: "Porters Creek clay", say: "Porters Creek clay" },
  MCN: { fill: "#B7D08A", line: "#3B6514", symbol: "sand", short: "McNairy sand", name: "McNairy sand", say: "McNairy sand" },
  PEN: { fill: "#9DC3D8", line: "#1F5577", symbol: "shale", short: "Pennsylvanian shale", name: "Pennsylvanian shale and limestone", say: "Pennsylvanian shale and limestone" },
  MIS: { fill: "#A7ACD3", line: "#353D80", symbol: "limestone", short: "Mississippian limestone", name: "Mississippian limestone", say: "Mississippian limestone" },
  OCU: { fill: "#8B79B8", line: "#2A1D5E", symbol: "shalelime", short: "Shale and tight limestone", name: "Shale and tight limestone", say: "shale and tight limestone" },
  OZU: { fill: "#F2C9CF", line: "#9E4560", symbol: "sandydolomite", short: "Upper Ozark", name: "Upper Ozark (St. Peter to Powell)", say: "upper Ozark rock" },
  OZM: { fill: "#E99BB2", line: "#94325A", symbol: "dolomite", short: "Middle Ozark", name: "Middle Ozark (Cotter and Jefferson City dolomites)", say: "middle Ozark rock" },
  OZL: { fill: "#DC6F95", line: "#7A1843", symbol: "sandydolomite", short: "Lower Ozark", name: "Lower Ozark (Roubidoux, Gasconade, Eminence, Potosi)", say: "lower Ozark rock" },
  SCU: { fill: "#CF8C77", line: "#73301D", symbol: "shale", short: "St. Francois shale", name: "St. Francois shale (confining unit)", say: "St. Francois shale" },
  STF: { fill: "#EDBBA1", line: "#974E34", symbol: "dolomitesand", short: "St. Francois aquifer", name: "St. Francois aquifer (Bonneterre, Lamotte)", say: "the St. Francois aquifer" },
  PCB: { fill: "#9A8A68", line: "#3A3119", symbol: "granite", short: "Basement rock", name: "Precambrian basement rock", say: "basement rock" }
};
/** Short name of a layer in a column. Loose material that lies deep is not soil. */
export const layerName = (l) => (l.code === "SOIL" && l.top_ft > 1 ? "Not separated" : (ROCKS[l.code] ?? ROCKS.SOIL).short);
export const INK = "#1D1A15";             // D1 ink
/** Top to bottom, the order beds are drawn in. */
export const UNIT_ORDER = ["SOIL", "ALV", "SEL", "DRF", "BVD", "WLX", "PCC", "MCN", "PEN", "MIS", "OCU", "OZU", "OZM", "OZL", "SCU", "STF", "PCB"];

/** Repeatable random numbers, so the stipple never flickers. */
function dice(seed) { let s = seed % 2147483647 || 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

/** Draws one bed. top(x) and bottom(x) give canvas y (bottom may equal top where the bed is missing); unit = brick height in pixels. */
export function paintBed(c, code, x0, x1, top, bottom, unit, lineWidth = 1, { outline = true } = {}) {
  const r = ROCKS[code] ?? ROCKS.SOIL, u = unit, step = Math.max(3, (x1 - x0) / 160), rnd = dice(code.charCodeAt(0) * 991 + code.charCodeAt(1) * 7 + code.charCodeAt(2));
  const edge = new Path2D(), line = new Path2D(); let first = true, deep = 0, drawn = false;                // line = the top contact, only where the bed is there
  for (let x = x0; x <= x1 + 0.1; x += step) {
    const t = top(x), thick = bottom(x) - t; deep = Math.max(deep, thick); first ? edge.moveTo(x, t) : edge.lineTo(x, t); first = false;
    if (thick > 0.4) drawn ? line.lineTo(x, t) : line.moveTo(x, t); drawn = thick > 0.4;
  }
  if (deep < 0.2) return;
  const shape = new Path2D(edge); shape.lineTo(x1, top(x1)); shape.lineTo(x1, bottom(x1));
  for (let x = x1; x >= x0 - 0.1; x -= step) shape.lineTo(x, bottom(x));
  shape.lineTo(x0, bottom(x0)); shape.closePath();
  c.save(); c.fillStyle = r.fill; c.fill(shape); c.clip(shape);
  c.strokeStyle = r.line; c.fillStyle = r.line; c.lineWidth = lineWidth; c.globalAlpha = 0.6;
  // Layering follows the bottom of a bed, because its top may have been worn away by rivers.
  const bedded = ["limestone", "shalelime", "dolomite", "shale", "sandydolomite", "dolomitesand"].includes(r.symbol); if (bedded) top = (x) => bottom(x) - deep;
  const row = (d) => { c.beginPath(); for (let x = x0; x <= x1 + step; x += step) c.lineTo(x, top(x) + d); c.stroke(); };
  const bricks = (h, w, lean, from, to) => {
    for (let d = from, k = 0; d < to; d += h, k++) {
      if (d > 0) row(d);
      c.beginPath();
      for (let x = x0 - w + (k % 2) * w / 2; x < x1 + w; x += w) { const y = top(x) + d; c.moveTo(x + lean, y); c.lineTo(x - lean, y + h); }
      c.stroke();
    }
  };
  const dashes = (h, w) => {
    c.beginPath();
    for (let d = h * 0.6, k = 0; d < deep; d += h, k++) for (let x = x0 - (k % 3) * w * 0.45; x < x1; x += w * 1.55) { c.moveTo(x, top(x) + d); c.lineTo(x + w, top(x + w) + d); }
    c.stroke();
  };
  const dots = (from, to, size, thin = 0.085) => {
    const n = Math.min(5000, (x1 - x0) * (to - from) / (u * u * thin)); c.beginPath();
    for (let i = 0; i < n; i++) { const x = x0 + rnd() * (x1 - x0), y = top(x) + from + rnd() * (to - from), s = size * (0.7 + rnd() * 0.6); c.moveTo(x + s, y); c.arc(x, y, s, 0, 7); }
    c.fill();
  };
  const pebbles = (share) => {
    const n = Math.min(900, (x1 - x0) * deep / (u * u * share)); c.beginPath();
    for (let i = 0; i < n; i++) { const x = x0 + rnd() * (x1 - x0), y = top(x) + rnd() * deep, a = u * (0.1 + rnd() * 0.1), t = rnd() * 3; c.moveTo(x + a * Math.cos(t), y + a * Math.sin(t)); c.ellipse(x, y, a, a * 0.68, t, 0, 7); }
    c.stroke();
  };
  const ticks = (share, long) => {
    const n = Math.min(2500, (x1 - x0) * deep / (u * u * share)); c.beginPath();
    for (let i = 0; i < n; i++) { const x = x0 + rnd() * (x1 - x0), y = top(x) + rnd() * deep, a = rnd() * 3, l = u * long; c.moveTo(x - l * Math.cos(a), y - l * Math.sin(a)); c.lineTo(x + l * Math.cos(a), y + l * Math.sin(a)); }
    c.stroke();
  };
  const s = r.symbol, dot = lineWidth * 0.62;
  if (s === "limestone") bricks(u, u * 2.5, 0, 0, deep);
  else if (s === "shalelime") { bricks(u, u * 2.5, 0, 0, deep); dashes(u, u * 0.8); }
  else if (s === "dolomite") bricks(u, u * 2.5, u * 0.2, 0, deep);
  else if (s === "shale") dashes(u * 0.5, u * 0.8);
  else if (s === "sand") dots(0, deep, dot);
  else if (s === "sandydolomite") { dots(0, deep * 0.3, dot); bricks(u, u * 2.5, u * 0.2, deep * 0.3, deep); }
  else if (s === "dolomitesand") { bricks(u, u * 2.5, u * 0.2, 0, deep * 0.55); dots(deep * 0.55, deep, dot); }
  else if (s === "gravel") { dots(0, deep, dot * 0.85, 0.12); pebbles(0.8); }
  else if (s === "drift") { dots(0, deep, dot * 0.7, 0.35); pebbles(2.6); ticks(1.6, 0.13); }
  else if (s === "granite") ticks(0.55, 0.17);
  else dots(0, deep, dot * 0.8, 0.5);
  c.restore();
  if (outline) { c.strokeStyle = INK; c.lineWidth = lineWidth * 1.35; c.stroke(line); }
}

/** The same symbols as an SVG pattern, for drawings made of SVG. Put it in <defs> and fill with url(#rock-CODE). */
export function rockPattern(code, u = 12, prefix = "rock-") {
  const r = ROCKS[code] ?? ROCKS.SOIL, w = u * 2.5, h = u * 2, s = r.symbol, l = u * 0.2, line = (d) => `<path d="${d}" fill="none" stroke="${r.line}" stroke-width="${(u / 13).toFixed(2)}" stroke-opacity=".62"/>`, rnd = dice(code.charCodeAt(0) * 991 + code.charCodeAt(1) * 7 + code.charCodeAt(2));
  const dots = (n, size) => Array.from({ length: n }, () => `<circle cx="${(rnd() * w).toFixed(1)}" cy="${(rnd() * h).toFixed(1)}" r="${(size * (0.7 + rnd() * 0.6)).toFixed(2)}" fill="${r.line}" fill-opacity=".62"/>`).join("");
  const bricks = (lean) => line(`M0 0H${w}M0 ${u}H${w}M${w / 4 + lean} 0L${w / 4 - lean} ${u}M${w * 0.75 + lean} ${u}L${w * 0.75 - lean} ${h}`);
  const inside = s === "limestone" ? bricks(0) : s === "shalelime" ? bricks(0) + line(`M${u * 0.3} ${u * 0.5}H${u * 0.95}M${u * 1.55} ${u * 1.5}H${u * 2.2}`) : s.includes("dolomite") ? bricks(l) + (s === "dolomite" ? "" : dots(7, u / 20))
    : s === "shale" ? line(`M0 ${u * 0.3}H${u * 0.8}M${u * 1.25} ${u * 0.3}H${u * 2.05}M${u * 0.6} ${u * 0.8}H${u * 1.4}M${u * 1.85} ${u * 0.8}H${w}M0 ${u * 1.3}H${u * 0.8}M${u * 1.25} ${u * 1.3}H${u * 2.05}M${u * 0.6} ${u * 1.8}H${u * 1.4}M${u * 1.85} ${u * 1.8}H${w}`)
    : s === "granite" ? line(Array.from({ length: 9 }, () => { const x = rnd() * w, y = rnd() * h, a = rnd() * 3, k = u * 0.17; return `M${(x - k * Math.cos(a)).toFixed(1)} ${(y - k * Math.sin(a)).toFixed(1)}L${(x + k * Math.cos(a)).toFixed(1)} ${(y + k * Math.sin(a)).toFixed(1)}`; }).join(""))
    : s === "gravel" || s === "drift" ? dots(s === "gravel" ? 26 : 9, u / 24) + Array.from({ length: s === "gravel" ? 5 : 2 }, () => `<ellipse cx="${(u * 0.3 + rnd() * (w - u * 0.6)).toFixed(1)}" cy="${(u * 0.3 + rnd() * (h - u * 0.6)).toFixed(1)}" rx="${(u * 0.17).toFixed(1)}" ry="${(u * 0.11).toFixed(1)}" fill="none" stroke="${r.line}" stroke-opacity=".62" stroke-width="${(u / 14).toFixed(2)}"/>`).join("")
    : dots(s === "sand" ? 40 : 10, u / 20);
  return `<pattern id="${prefix}${code}" width="${w}" height="${h}" patternUnits="userSpaceOnUse"><rect width="${w}" height="${h}" fill="${r.fill}"/>${inside}</pattern>`;
}

/** A small square of one rock, for keys and lists. */
export function rockSwatch(code, w = 44, h = 32) {
  const k = 2, el = document.createElement("canvas");
  el.width = w * k; el.height = h * k; el.style.width = w + "px"; el.style.height = h + "px"; el.setAttribute("aria-hidden", "true"); el.className = "swatch";
  paintBed(el.getContext("2d"), code, 0, w * k, () => 0, () => h * k, 9 * k, k, { outline: false });
  return el;
}
