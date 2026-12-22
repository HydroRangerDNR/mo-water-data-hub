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
  L.control.scale({ imperial: true, metric: false }).addTo(map);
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

function zoomWithWheelOnlyAfterClick(map) {
  const container = map.getContainer();
  const hint = addWheelHint(map);

  function turnOn() {
    if (map.scrollWheelZoom.enabled()) return;
    map.scrollWheelZoom.enable();
    if (hint) hint.textContent = WHEEL_HINT_ON;
  }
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

/* Draw a finished report's map layers and zoom to them. */
function drawResults(map, layerGroup, mapData) {
  layerGroup.clearLayers();
  const [lat, lon] = mapData.site;
  const extent = L.latLngBounds([[lat, lon], [lat, lon]]);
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
