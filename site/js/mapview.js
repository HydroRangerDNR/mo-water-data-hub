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

/* Make a map in the element with this id, fitted to Missouri. */
function makeMap(elementId, options = {}) {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const map = L.map(elementId, {
    keyboard: true, zoomAnimation: !reduceMotion, fadeAnimation: !reduceMotion,
    markerZoomAnimation: !reduceMotion, ...options,
  }).fitBounds([[35.99, -95.78], [40.62, -89.09]]);
  map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
  L.control.scale({ imperial: true, metric: false }).addTo(map);
  addBasemap(map);
  return map;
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
