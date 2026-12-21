/*
  Phase 1 placeholder page script.

  What it does, in order:
    1. Draws a map of Missouri with county outlines (from site/data/).
    2. Lets a visitor type a latitude and longitude to place a point,
       as a non-map way to do the same thing as clicking the map.
    3. Reads site/data/manifest.json to show when the data was last
       refreshed and lists each data file in a table.

  All data paths are relative ("data/..."), so the page works at any web
  address, including after a move to another GitHub organization.
*/
"use strict";

// Missouri's rough outer edges, used to check typed coordinates.
const MISSOURI_BOUNDS = { south: 35.99, north: 40.62, west: -95.78, east: -89.09 };

// Visitors who ask for less motion get no animated zooming.
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---- 1. The map -----------------------------------------------------------
const map = L.map("map", {
  keyboard: true,
  zoomAnimation: !reduceMotion,
  fadeAnimation: !reduceMotion,
  markerZoomAnimation: !reduceMotion,
}).fitBounds([[MISSOURI_BOUNDS.south, MISSOURI_BOUNDS.west], [MISSOURI_BOUNDS.north, MISSOURI_BOUNDS.east]]);
map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
L.control.scale({ imperial: true, metric: false }).addTo(map);

let siteMarker = null;

// Place (or move) the site marker and tell screen reader users what happened.
function placePoint(lat, lon, how) {
  if (siteMarker) siteMarker.remove();
  siteMarker = L.circleMarker([lat, lon], {
    radius: 8, color: "#A91E23", weight: 3, fillColor: "#ffffff", fillOpacity: 1,
  }).bindTooltip("Site").addTo(map);
  setMessage(`Point placed ${how} at ${lat.toFixed(5)}, ${lon.toFixed(5)}.`, false);
}

// Clicking the map places a point too.
map.on("click", (event) => {
  placePoint(event.latlng.lat, event.latlng.lng, "from the map");
  document.getElementById("lat").value = event.latlng.lat.toFixed(5);
  document.getElementById("lon").value = event.latlng.lng.toFixed(5);
});

// Load the county outlines that the nightly job saves.
fetch("data/missouri_counties.geojson")
  .then((response) => response.json())
  .then((counties) => {
    L.geoJSON(counties, {
      style: { color: "#1E3A62", weight: 1, fillColor: "#E3EAF2", fillOpacity: 0.35 },
      onEachFeature: (feature, layer) => layer.bindTooltip(feature.properties.name),
    }).addTo(map);
    // The same counties as a plain list, for anyone not using the map.
    const list = document.getElementById("county-list");
    counties.features.forEach((f) => {
      const item = document.createElement("li");
      item.textContent = f.properties.name;
      list.appendChild(item);
    });
  })
  .catch(() => setMessage("County outlines are not available right now.", true));

// ---- 2. The typed-coordinates form ----------------------------------------
function setMessage(text, isError) {
  const box = document.getElementById("go-message");
  box.textContent = text;
  box.classList.toggle("error", isError);
}

document.getElementById("go-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const latBox = document.getElementById("lat");
  const lonBox = document.getElementById("lon");
  const lat = Number(latBox.value.trim());
  const lon = Number(lonBox.value.trim());

  // Check each box and point the visitor to the one that needs fixing.
  const latOk = latBox.value.trim() !== "" && lat >= MISSOURI_BOUNDS.south && lat <= MISSOURI_BOUNDS.north;
  const lonOk = lonBox.value.trim() !== "" && lon >= MISSOURI_BOUNDS.west && lon <= MISSOURI_BOUNDS.east;
  latBox.setAttribute("aria-invalid", String(!latOk));
  lonBox.setAttribute("aria-invalid", String(!lonOk));
  if (!latOk) { setMessage("Enter a Missouri latitude between 35.99 and 40.62, such as 39.13274.", true); latBox.focus(); return; }
  if (!lonOk) { setMessage("Enter a Missouri longitude between -95.78 and -89.09, such as -94.43694.", true); lonBox.focus(); return; }

  placePoint(lat, lon, "from typed coordinates");
  map.setView([lat, lon], 10, { animate: !reduceMotion });
});

// ---- 3. Data refresh status and the data table ----------------------------
fetch("data/manifest.json", { cache: "no-store" })
  .then((response) => response.json())
  .then((manifest) => {
    const when = new Date(manifest.refreshed_utc);
    document.getElementById("refresh-status").textContent =
      // Always shown in Missouri's own time zone, whatever the visitor's clock says.
      `Data last refreshed ${when.toLocaleString("en-US", { dateStyle: "long", timeStyle: "short", timeZone: "America/Chicago" })} Central time.`;

    const body = document.querySelector("#data-table tbody");
    body.innerHTML = "";
    manifest.datasets.forEach((d) => {
      const row = body.insertRow();
      row.insertCell().textContent = d.name;
      row.insertCell().textContent = d.publisher;
      row.insertCell().textContent = d.records.toLocaleString("en-US");
    });
  })
  .catch(() => {
    document.getElementById("refresh-status").textContent = "The data refresh date is not available right now.";
  });
