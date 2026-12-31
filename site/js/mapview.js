/*
  Drawing results on the map (Leaflet).

  The map is a picture of the results. Every feature drawn here is also
  listed in the report tables, so nobody needs the map to get an answer.
  Feature types differ by shape as well as color. Names open in a popup on
  click (not on hover), so they stay until closed (Escape or the close button).

  Symbols: the data tabs already use circles, triangles, a diamond, arrows
  and a rounded bar for readings (see SHAPES in components.js). So that no
  shape means two things anywhere on the site, the survey's feature types
  use shapes the data tabs do not: a square with a wave (streamgage), a
  dam's cross-section (dam), a hexagon with a lightning bolt (power plant)
  and a ring with a center dot (observation well).
*/
"use strict";

const COLORS = { navy: "#1E3A62", blue: "#005A92", gold: "#F2A900", red: "#A91E23" };

// One small drawing per feature type, on a 20 by 20 grid: gold with a navy
// outline, and a navy mark inside where it helps tell them apart at 20 px.
const SHAPES = {
  gage: '<rect x="2.5" y="2.5" width="15" height="15" rx="2"/>' +
    '<path d="M5 11 C6.7 8 8.3 8 10 11 S13.3 14 15 11" fill="none" stroke-width="1.8" stroke-linecap="round"/>',
  dam: '<polygon points="7,4 13,4 18.5,16.5 1.5,16.5"/>',
  plant: '<polygon points="18.5,10 14.25,17.4 5.75,17.4 1.5,10 5.75,2.6 14.25,2.6"/>' +
    `<path d="M11 4.5 L6.5 11 H9.5 L8.7 15.5 L13.5 9 H10.5 Z" fill="${COLORS.navy}" stroke="none"/>`,
  obs_well: '<circle cx="10" cy="10" r="7"/>' +
    `<circle cx="10" cy="10" r="2.6" fill="${COLORS.navy}" stroke="none"/>`,
};
const LAYER_NAMES = { gage: "Streamgage", dam: "Dam", plant: "Power plant", obs_well: "Observation well" };

/* The drawing for one feature type, as SVG text (used on the map and in the legend). */
function symbolSvg(layer, size = 20) {
  return `<svg viewBox="0 0 20 20" width="${size}" height="${size}" aria-hidden="true" focusable="false" ` +
    `fill="${COLORS.gold}" stroke="${COLORS.navy}" stroke-width="1.5" stroke-linejoin="round">${SHAPES[layer] || SHAPES.obs_well}</svg>`;
}

/* A map marker drawn as this layer's symbol (the same SVG the key shows). */
function shapeIcon(layer) {
  return L.divIcon({ html: symbolSvg(layer), className: "map-symbol", iconSize: [20, 20], iconAnchor: [10, 10] });
}

// The map legend: the site, the two directions of the river trace, then
// each feature type. Order matches what a reader looks for first.
const LEGEND_ITEMS = [
  { key: "site", text: "Site",
    svg: `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="6" fill="#fff" stroke="${COLORS.red}" stroke-width="3"/></svg>` },
  { key: "up_line", text: "River upstream",
    svg: `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><line x1="2" y1="10" x2="18" y2="10" stroke="${COLORS.blue}" stroke-width="4"/></svg>` },
  { key: "down_line", text: "River downstream",
    svg: `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><line x1="2" y1="10" x2="18" y2="10" stroke="${COLORS.navy}" stroke-width="4" stroke-dasharray="5 3"/></svg>` },
  ...Object.keys(SHAPES).map((layer) => ({ key: layer, text: LAYER_NAMES[layer], svg: symbolSvg(layer) })),
  // The scenario's other points (js/survey.js draws them with drawScenario below).
  { key: "withdrawal", text: "Other withdrawal point",
    svg: `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><rect x="3.5" y="3.5" width="13" height="13" fill="#fff" stroke="${COLORS.red}" stroke-width="2.5"/></svg>` },
  { key: "end_use", text: "End use, as entered",
    svg: `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="6" fill="#fff" stroke="${COLORS.red}" stroke-width="2.5" stroke-dasharray="3.2 2.2"/></svg>` },
  { key: "end_use_line", text: "Straight line to the end use",
    svg: `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><line x1="2" y1="10" x2="18" y2="10" stroke="${COLORS.red}" stroke-width="2.5" stroke-dasharray="1 4.5" stroke-linecap="round"/></svg>` },
  { key: "band", text: "Within 30 miles of the state line",
    svg: `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><rect x="2" y="4" width="16" height="12" fill="${COLORS.navy}" fill-opacity="0.16" stroke="${COLORS.navy}" stroke-width="1" stroke-dasharray="2 2"/></svg>` },
];

/* The legend as a list. keys: which items to list (all when left out), so
   the printable report can list only what its map shows. */
function mapLegendHtml(keys) {
  const items = keys ? LEGEND_ITEMS.filter((item) => keys.includes(item.key)) : LEGEND_ITEMS;
  return `<ul class="legend" aria-label="Map legend">${items.map((item) => `<li>${item.svg}${escapeHtml(item.text)}</li>`).join("")}</ul>`;
}

/* Make a map in the element (or the element with this id), fitted to Missouri.
   Pass { scrollWheelZoom: false } to turn mouse-wheel zoom off completely
   (the printable report does). Otherwise the mouse wheel zooms the map only
   after the visitor clicks the map; see zoomWithWheelOnlyAfterClick.
   Pass { basemapLabelsAbove: true } to draw the background map's town and
   lake names above the data symbols (the Overview does; see basemap.js). */
function makeMap(elementId, options = {}) {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const { basemapLabelsAbove = false, ...leafletOptions } = options;
  const wheelZoomWanted = leafletOptions.scrollWheelZoom !== false;
  const map = L.map(elementId, {
    keyboard: true, zoomAnimation: !reduceMotion, fadeAnimation: !reduceMotion,
    markerZoomAnimation: !reduceMotion, ...leafletOptions,
    // Always start with mouse-wheel zoom off, so scrolling the page past the
    // map scrolls the page. A click on the map turns it on (see below).
    scrollWheelZoom: false,
  }).fitBounds([[35.99, -95.78], [40.62, -89.09]]);
  map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
  // The atlas's scale bar and north arrow, inside the neat line (V2).
  addAtlasScale(map);
  addNorthArrow(map);
  if (wheelZoomWanted) zoomWithWheelOnlyAfterClick(map);
  addBasemap(map, { labelsAbove: basemapLabelsAbove });
  return map;
}

/*
  The mouse wheel zooms the map only after the visitor clicks the map, and
  stops again when the pointer leaves the map or the visitor moves on to
  another part of the page.

  Why: the map fills most of the screen in the middle of a long page. When
  the mouse wheel always zoomed the map, a visitor scrolling the page with
  the pointer over the map zoomed the map instead: the page stopped moving,
  and every wheel step threw away the background map and drew it again at
  a new zoom level. Seen on screen, that is the whole middle of the screen
  flashing while scrolling.

  Nothing else changes: the + and - buttons, the + and - keys, the arrow
  keys (when the map has keyboard focus), double-click, dragging and
  two-finger pinch on touch screens all work as before. Keyboard focus
  alone does not turn the wheel on, because keyboard users zoom with
  + and -, and the resting mouse pointer may happen to be over the map.
*/
const WHEEL_HINT_OFF = "Click the map to zoom with the mouse wheel, or use + and −";
const WHEEL_HINT_ON = "Mouse wheel zooms the map until the pointer leaves it";

/* The mouse wheel zooms the map only after the map is clicked, and stops when the pointer leaves
   it, so the wheel scrolls the page as usual. */
function zoomWithWheelOnlyAfterClick(map) {
  const container = map.getContainer();
  const hint = addWheelHint(map);

  /* Let the wheel zoom the map, and say so in the hint line. */
  function turnOn() {
    if (map.scrollWheelZoom.enabled()) return;
    map.scrollWheelZoom.enable();
    if (hint) hint.textContent = WHEEL_HINT_ON;
  }
  /* Give the wheel back to the page, and say so in the hint line. */
  function turnOff() {
    if (!map.scrollWheelZoom.enabled()) return;
    map.scrollWheelZoom.disable();
    if (hint) hint.textContent = WHEEL_HINT_OFF;
  }

  // A press of the mouse button (or pen, or finger) anywhere on the map.
  container.addEventListener("pointerdown", turnOn);
  // The pointer moved off the map: the wheel scrolls the page again.
  container.addEventListener("pointerleave", turnOff);
  // Keyboard focus moved to something outside the map (for example the form).
  container.addEventListener("focusout", (event) => {
    if (!container.contains(event.relatedTarget)) turnOff();
  });
}

/*
  The atlas's scale bar, as the approved plates draw it (V2): "0", a bar of
  alternating navy and white quarters, the round length at its end and the
  unit ("miles", or "feet" on a map zoomed in to less than a mile). The
  length comes the way Leaflet's own scale finds it: the ground distance
  across 120 pixels at the map's middle height, rounded down to 1, 2, 3 or 5
  times a power of ten. Web maps stretch north to south, so the bar is
  measured again whenever the map moves. Decoration for sighted readers
  (the map's text and tables carry every distance), so hidden from screen
  readers. Looks: .at-scalebar in css/style.css.
*/
const SCALE_MAX_PX = 120;

/* 1, 2, 3 or 5 times a power of ten, at most n (as Leaflet's scale rounds). */
function roundScaleLength(n) {
  const pow10 = 10 ** (String(Math.floor(n)).length - 1);
  const d = n / pow10;
  return pow10 * (d >= 10 ? 10 : d >= 5 ? 5 : d >= 3 ? 3 : d >= 2 ? 2 : 1);
}

function addAtlasScale(map) {
  const Scale = L.Control.extend({
    options: { position: "bottomleft" },
    onAdd() {
      this._box = L.DomUtil.create("div", "at-scalebar");
      this._box.setAttribute("aria-hidden", "true");
      map.on("move zoom resize", this._update, this);
      map.whenReady(this._update, this);
      return this._box;
    },
    onRemove() { map.off("move zoom resize", this._update, this); },
    _update() {
      const y = map.getSize().y / 2;
      if (!map.getSize().x) return;
      const meters = map.distance(map.containerPointToLatLng([0, y]), map.containerPointToLatLng([SCALE_MAX_PX, y]));
      const miles = meters / 1609.344;
      const inMiles = miles >= 1;
      const most = inMiles ? miles : meters * 3.2808399;
      const length = roundScaleLength(most);
      const width = Math.round((SCALE_MAX_PX * length) / most);
      const unit = inMiles ? (length === 1 ? "mile" : "miles") : "feet";
      const q = width / 4;
      const parts = [0, 1, 2, 3].map((i) => `<rect x="${(8 + i * q).toFixed(1)}" y="15.5" width="${q.toFixed(1)}" height="4" class="${i % 2 ? "at-scalebar__light" : "at-scalebar__dark"}"/>`).join("");
      const end = 8 + width;
      this._box.innerHTML = `<svg width="${end + 52}" height="24" viewBox="0 0 ${end + 52} 24" focusable="false">` +
        `${parts}<rect x="8" y="15.5" width="${width}" height="4" class="at-scalebar__edge"/>` +
        `<text x="8" y="12" text-anchor="middle">0</text>` +
        `<text x="${end}" y="12" text-anchor="middle">${length.toLocaleString("en-US")}</text>` +
        `<text x="${end + 8}" y="21">${unit}</text></svg>`;
    },
  });
  return new Scale().addTo(map);
}

/*
  The north arrow in the bottom right corner, above the credit, as the
  approved plates set it: a slim arrow with "N" under it. On these web
  maps north is straight up everywhere, so it never turns. Decoration,
  hidden from screen readers. Looks: .at-north in css/style.css.
*/
function addNorthArrow(map) {
  const North = L.Control.extend({
    options: { position: "bottomright" },
    onAdd() {
      const box = L.DomUtil.create("div", "at-north");
      box.setAttribute("aria-hidden", "true");
      box.innerHTML = '<svg width="16" height="34" viewBox="0 0 16 34" focusable="false">' +
        '<path d="M8 1 L12.5 17 L8 14 L3.5 17 Z" class="at-north__head"/><path d="M8 14 V19"/>' +
        '<text x="8" y="31" text-anchor="middle">N</text></svg>';
      return box;
    },
  });
  return new North().addTo(map);
}

/* A short line of small text in the bottom left corner of the map, above
   the scale bar, that says how to zoom. It shows only while the pointer is
   over the map or the map has keyboard focus, so it never competes with the
   map itself. It changes wording when the wheel is turned on or off; it
   does not move. It is only added on devices with a mouse or touchpad,
   since phones and tablets have no mouse wheel. Returns the text, or null. */
function addWheelHint(map) {
  if (!window.matchMedia("(any-pointer: fine)").matches) return null;
  const Hint = L.Control.extend({
    options: { position: "bottomleft" },
    onAdd() {
      // "no-print" hides it on paper (see the print styles in css/style.css).
      // Its look (dark text with a pale halo, no box; well above the 4.5 to
      // 1 contrast needed for text) is .map-wheel-hint in css/style.css.
      const box = L.DomUtil.create("div", "map-wheel-hint no-print");
      box.textContent = WHEEL_HINT_OFF;
      // A click on the hint is not a click on the map (so it never places a site).
      L.DomEvent.disableClickPropagation(box);
      return box;
    },
  });
  return new Hint().addTo(map).getContainer();
}

/* Draw (or redraw) the site marker on its own. */
function drawSite(map, layerGroup, lat, lon) {
  layerGroup.clearLayers();
  L.circleMarker([lat, lon], { radius: 8, color: COLORS.red, weight: 3, fillColor: "#fff", fillOpacity: 1 })
    .bindPopup("Site").addTo(layerGroup);
}

/* Draw a finished report's map layers and zoom to them.
   extra (optional): { points: the scenario's points (other withdrawal
   points and the end use, drawn by drawScenario), line: the state line
   file, for the 30-mile band (drawBorderBand) }. The map zooms to fit the
   search radius, the river trace and every scenario point, so an end use
   outside Missouri is in view too. */
function drawResults(map, layerGroup, mapData, extra = {}) {
  layerGroup.clearLayers();
  const [lat, lon] = mapData.site;
  const extent = L.latLngBounds([[lat, lon], [lat, lon]]);
  if (extra.line) drawBorderBand(map, layerGroup, extra.line);
  if (extra.points) {
    const more = drawScenario(layerGroup, extra.points);
    if (more.isValid()) extent.extend(more);
  }
  const toLatLng = (coords) => coords.map((p) => [p[1], p[0]]);

  L.circle([lat, lon], {
    radius: mapData.radius_mi * 1609.344, color: COLORS.navy, weight: 2, fillColor: COLORS.navy,
    fillOpacity: 0.06, interactive: false,
  }).addTo(layerGroup);
  if (mapData.up_line && mapData.up_line.length > 1) {
    const line = L.polyline(toLatLng(mapData.up_line), { color: COLORS.blue, weight: 4, interactive: false }).addTo(layerGroup);
    extent.extend(line.getBounds());
  }
  if (mapData.down_line && mapData.down_line.length > 1) {
    const line = L.polyline(toLatLng(mapData.down_line), { color: COLORS.navy, weight: 4, dashArray: "8 6", interactive: false }).addTo(layerGroup);
    extent.extend(line.getBounds());
  }
  for (const point of mapData.points) {
    L.marker([point.lat, point.lon], { icon: shapeIcon(point.layer), keyboard: false, title: point.name || "" })
      .bindPopup(`${escapeHtml(point.name || "Unnamed")} (${LAYER_NAMES[point.layer] || point.layer}, ${escapeHtml(point.where)})`)
      .addTo(layerGroup);
  }
  L.circleMarker([lat, lon], { radius: 8, color: COLORS.red, weight: 3, fillColor: "#fff", fillOpacity: 1 })
    .bindPopup("Site").addTo(layerGroup);
  // Make sure the whole radius circle is in view too.
  extent.extend(L.latLng(lat, lon).toBounds(mapData.radius_mi * 2 * 1609.344));
  map.fitBounds(extent.pad(0.08), { animate: false });
}

/*
  The scenario's other points: withdrawal points 2 to 5 (a red square with
  the point's number) and the end use (a dashed red ring), with a dotted
  red line from the main withdrawal point (the site) to the end use. The
  end use may be outside Missouri. Every point is also listed, with its
  distances, in the report's "Scenario and border" tables.
  points: the survey's scenario points ({ label, role, lat, lon, main }).
  Returns the area they cover, so the map can zoom to fit them.
*/
function drawScenario(layerGroup, points) {
  const extent = L.latLngBounds([]);
  const main = (points || []).find((p) => p.main) || null;
  for (const point of points || []) {
    if (point.main || !Number.isFinite(point.lat) || !Number.isFinite(point.lon)) continue;
    extent.extend([point.lat, point.lon]);
    if (point.role === "end_use") {
      if (main) {
        L.polyline([[main.lat, main.lon], [point.lat, point.lon]], {
          color: COLORS.red, weight: 2.5, dashArray: "1 7", lineCap: "round", interactive: false,
        }).addTo(layerGroup);
      }
      L.marker([point.lat, point.lon], { icon: L.divIcon({ html: LEGEND_ITEMS.find((i) => i.key === "end_use").svg, className: "map-symbol", iconSize: [20, 20], iconAnchor: [10, 10] }), keyboard: false, title: "End use, as entered" })
        .bindPopup("End use, as entered").addTo(layerGroup);
    } else {
      // The point's number ("2" for "Withdrawal 2") inside its square.
      const number = String(point.label || "").replace(/\D+/g, "") || "";
      const svg = `<svg viewBox="0 0 22 22" width="22" height="22" aria-hidden="true" focusable="false"><rect x="2" y="2" width="18" height="18" fill="#fff" stroke="${COLORS.red}" stroke-width="2.5"/><text x="11" y="15.5" text-anchor="middle" font-size="12" font-weight="700" fill="${COLORS.navy}" font-family="Archivo, Arial, sans-serif">${escapeHtml(number)}</text></svg>`;
      L.marker([point.lat, point.lon], { icon: L.divIcon({ html: svg, className: "map-symbol", iconSize: [22, 22], iconAnchor: [11, 11] }), keyboard: false, title: point.label || "Withdrawal point" })
        .bindPopup(escapeHtml(point.label || "Withdrawal point")).addTo(layerGroup);
    }
  }
  return extent;
}

/*
  The band 30 miles wide on each side of Missouri's state line, as a pale
  navy tint (drawn under the survey's symbols). It is the area within 30
  miles of the line: circles of 30 miles drawn along the whole line, every
  2 miles or less, joined into one shape (where circles overlap, the fill
  is not darker, because the shape's "nonzero" fill joins them). Circles
  are measured on the ground, so the band's edge is within about a tenth
  of a mile of 30 miles. The exact distance of every point is in the
  report's tables; the band is a picture of the rule's 30 miles.
  line: the state line file (missouri_line.geojson, or the simpler
  missouri_outline.geojson). Returns the layer, or null.
*/
const BAND_MILES = 30;
/* Shade the area within `miles` of Missouri's state line, on both sides, from the line's pieces
   (line: the state line as GeoJSON). */
function drawBorderBand(map, layerGroup, line, miles = BAND_MILES) {
  const chains = [];
  for (const feature of (line && line.features) || []) {
    const g = feature.geometry || {};
    if (g.type === "LineString") chains.push(g.coordinates);
    else if (g.type === "MultiLineString") chains.push(...g.coordinates);
    else if (g.type === "Polygon") chains.push(g.coordinates[0]);
    else if (g.type === "MultiPolygon") for (const poly of g.coordinates) chains.push(poly[0]);
  }
  if (!chains.length) return null;
  const MILES_PER_DEGREE_LAT = 69.05;
  const STEP_MILES = 2;
  const rings = [];
  // One circle of `miles` around a point, as a ring of 36 corners, all drawn
  // in the same direction (so the nonzero fill joins them).
  const circle = (lat, lon) => {
    const ring = [];
    const dLat = miles / MILES_PER_DEGREE_LAT;
    const dLon = miles / (MILES_PER_DEGREE_LAT * Math.cos(lat * Math.PI / 180));
    for (let i = 0; i < 36; i += 1) {
      const a = (i / 36) * 2 * Math.PI;
      ring.push([lat + dLat * Math.sin(a), lon + dLon * Math.cos(a)]);
    }
    return ring;
  };
  for (const chain of chains) {
    let carried = STEP_MILES; // miles walked since the last circle
    for (let i = 0; i < chain.length; i += 1) {
      const [lon, lat] = chain[i];
      if (i === 0) { rings.push(circle(lat, lon)); carried = 0; continue; }
      const [lon0, lat0] = chain[i - 1];
      const dx = (lon - lon0) * MILES_PER_DEGREE_LAT * Math.cos(lat * Math.PI / 180);
      const dy = (lat - lat0) * MILES_PER_DEGREE_LAT;
      const length = Math.hypot(dx, dy);
      // Circles along this piece of line, every STEP_MILES.
      let at = STEP_MILES - carried;
      while (at <= length) {
        const share = at / length;
        rings.push(circle(lat0 + (lat - lat0) * share, lon0 + (lon - lon0) * share));
        at += STEP_MILES;
      }
      carried = length - (at - STEP_MILES);
    }
  }
  // Its own layer of the map, above the faded neighboring states and
  // below the river, the radius and every symbol.
  if (!map.getPane("survey-band")) {
    const pane = map.createPane("survey-band");
    pane.style.zIndex = "397";
    pane.style.pointerEvents = "none";
  }
  return L.polygon(rings, {
    pane: "survey-band", stroke: false, fillColor: COLORS.navy, fillOpacity: 0.08, fillRule: "nonzero",
    interactive: false, smoothFactor: 1.5,
  }).addTo(layerGroup);
}
