/*
  Drawing results on the map (Leaflet).

  The map is a picture of the results. Every feature drawn here is also
  listed in the report tables, so nobody needs the map to get an answer.
  Feature types differ by shape as well as color. Names open in a popup on
  click (not on hover), so they stay until closed (Escape or the close button).
*/
"use strict";

const COLORS = { navy: "#1E3A62", blue: "#005A92", gold: "#F2A900", red: "#A91E23" };

// One small drawing per feature type.
const SHAPES = {
  gage: '<polygon points="10,3 17,16 3,16"/>',
  dam: '<rect x="4" y="4" width="12" height="12"/>',
  plant: '<polygon points="10,2 18,10 10,18 2,10"/>',
  obs_well: '<circle cx="10" cy="10" r="6"/>',
};
const LAYER_NAMES = { gage: "Streamgage", dam: "Dam", plant: "Power plant", obs_well: "Observation well" };

function shapeIcon(layer) {
  const svg = `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" fill="${COLORS.gold}" stroke="${COLORS.navy}" stroke-width="1.5">${SHAPES[layer] || SHAPES.obs_well}</svg>`;
  return L.divIcon({ html: svg, className: "map-symbol", iconSize: [20, 20], iconAnchor: [10, 10] });
}

/* Make a map in the element (or the element with this id), fitted to Missouri.
   Pass { scrollWheelZoom: false } to turn mouse-wheel zoom off completely
   (the printable report does). Otherwise the mouse wheel zooms the map only
   after the visitor clicks the map; see zoomWithWheelOnlyAfterClick. */
function makeMap(elementId, options = {}) {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const wheelZoomWanted = options.scrollWheelZoom !== false;
  const map = L.map(elementId, {
    keyboard: true, zoomAnimation: !reduceMotion, fadeAnimation: !reduceMotion,
    markerZoomAnimation: !reduceMotion, ...options,
    // Always start with mouse-wheel zoom off, so scrolling the page past the
    // map scrolls the page. A click on the map turns it on (see below).
    scrollWheelZoom: false,
  }).fitBounds([[35.99, -95.78], [40.62, -89.09]]);
  map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
  L.control.scale({ imperial: true, metric: false }).addTo(map);
  if (wheelZoomWanted) zoomWithWheelOnlyAfterClick(map);
  addBasemap(map);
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

/* A short line of text in the top right corner of the map that says how to
   zoom. It changes wording when the wheel is turned on or off; it does not
   move or fade. It is only shown on devices with a mouse or touchpad, since
   phones and tablets have no mouse wheel. Returns the text box, or null. */
function addWheelHint(map) {
  if (!window.matchMedia("(any-pointer: fine)").matches) return null;
  const Hint = L.Control.extend({
    options: { position: "topright" },
    onAdd() {
      // "no-print" hides it on paper (see the print styles in css/style.css).
      const box = L.DomUtil.create("div", "leaflet-bar map-wheel-hint no-print");
      // Dark text on white: well above the 4.5 to 1 contrast needed for text.
      Object.assign(box.style, {
        background: "#FFFFFF", color: "#1F2F45", fontSize: "0.875rem", lineHeight: "1.35",
        padding: "0.25rem 0.5rem", maxWidth: "16rem",
      });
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
