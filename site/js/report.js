/*
  The printable report page: reads the last survey from this tab's session
  storage (saved by the Site survey tab, js/survey.js) and lays it out for
  paper, with a map, the summary and every table.
*/
"use strict";

const saved = sessionStorage.getItem("wdh-last-report");
document.getElementById("print").addEventListener("click", () => window.print());

if (saved) {
  const report = JSON.parse(saved);
  const r = report.request;
  const when = new Date().toLocaleString("en-US", { dateStyle: "long", timeStyle: "short", timeZone: "America/Chicago" });
  document.title = `Site report: ${report.title} (MoDNR Water Resources Center public-data pilot)`;
  document.getElementById("report-root").innerHTML = `
    <h2 class="report-title">${escapeHtml(report.title)}</h2>
    <table class="request-table"><caption>Survey settings</caption><tbody>
      <tr><th scope="row">Site</th><td>${r.lat.toFixed(5)}, ${r.lon.toFixed(5)}</td></tr>
      <tr><th scope="row">Requested amount</th><td>${r.gpd === null ? "not entered" : `${r.gpd.toLocaleString("en-US")} gallons per day (${r.cfs.toFixed(2)} cubic feet per second)`}</td></tr>
      <tr><th scope="row">Search radius</th><td>${r.radius_mi} miles</td></tr>
      <tr><th scope="row">River trace</th><td>${r.trace_mi} miles upstream and downstream</td></tr>
      <tr><th scope="row">Report created</th><td>${escapeHtml(when)} Central</td></tr>
    </tbody></table>
    <section aria-labelledby="glance"><h2 id="glance">At a glance</h2>${headlineHtml(report)}</section>
    <figure class="report-figure">
      <div id="report-map" class="map map--print"></div>
      <figcaption>Map of the site (red ring), the ${r.radius_mi}-mile search radius and the traced river (solid upstream, dashed downstream). Every feature on the map is listed in the tables below.</figcaption>
    </figure>
    ${reportHtml(report, 2)}`;
  // Open every "Sources and dates" list so it prints.
  document.querySelectorAll("details.sources").forEach((d) => { d.open = true; });
  const map = makeMap("report-map", { zoomControl: false, keyboard: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, touchZoom: false });
  drawResults(map, L.layerGroup().addTo(map), report.map);
}

// Marks the page as drawn, for the automated accessibility checks
// (.github/a11y/scan.mjs waits for it).
{
  const readyMarker = document.createElement("span");
  readyMarker.id = "app-ready";
  readyMarker.hidden = true;
  document.body.appendChild(readyMarker);
}
