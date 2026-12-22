/*
  The printable report page: reads the last survey from this tab's session
  storage (saved by the Site survey tab, js/survey.js) and lays it out for
  paper, with a map, the summary and every table.

  It is set like the site's tabs: a head with the title, a serif subtitle
  with the date and a navy rule; the map in a navy frame with the same
  counting key as the Site survey (surveyKeyHtml in render.js); ruled
  tables. On paper the masthead turns white with a navy rule, and every
  "Sources and dates" list is opened so it prints.
*/
"use strict";

const saved = sessionStorage.getItem("wdh-last-report");
document.getElementById("print").addEventListener("click", () => window.print());

/* The map's caption, worded from what the map actually shows: a river is
   described only when its trace is drawn. */
function mapCaption(mapData) {
  const drawn = (line) => Array.isArray(line) && line.length > 1;
  const up = drawn(mapData.up_line), down = drawn(mapData.down_line);
  const shown = ["the site (red ring)", `the ${mapData.radius_mi}-mile search radius`];
  if (up && down) shown.push("the traced river (solid blue upstream, dashed navy downstream)");
  else if (up) shown.push("the traced river upstream (solid blue)");
  else if (down) shown.push("the traced river downstream (dashed navy)");
  const parts = [`Map of ${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}.`];
  if (!up && !down) parts.push("No river is drawn because the river trace was not available for this survey.");
  parts.push(mapData.points.length ? "Every feature on the map is also listed in the tables below."
    : "No streamgage, dam, power plant or observation well is drawn.");
  return parts.join(" ");
}

if (saved) {
  const report = JSON.parse(saved);
  const r = report.request;
  const now = new Date();
  const when = now.toLocaleString("en-US", { dateStyle: "long", timeStyle: "short", timeZone: "America/Chicago" });
  const day = now.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/Chicago" });
  const dayIso = now.toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  document.title = `Site report: ${report.title} (MoDNR Water Resources Center public-data pilot)`;
  document.getElementById("report-root").innerHTML = `
    <div class="hub-head">
      <div class="hub-head__titles">
        <h2 class="report-title">${escapeHtml(report.title)}</h2>
        <p class="hub-subtitle">The water near ${r.lat.toFixed(5)}, ${r.lon.toFixed(5).replace("-", "\u2212")}, from public data; report created <time datetime="${dayIso}">${escapeHtml(day)}</time></p>
      </div>
    </div>
    <div class="table-wrap table-wrap--fit"><table class="request-table"><caption>Survey settings</caption><tbody>
      <tr><th scope="row">Site</th><td>${r.lat.toFixed(5)}, ${r.lon.toFixed(5).replace("-", "\u2212")}</td></tr>
      <tr><th scope="row">Requested amount</th><td>${r.gpd === null ? "not entered" : `${r.gpd.toLocaleString("en-US")} gallons per day (${r.cfs.toFixed(2)} cubic feet per second)`}</td></tr>
      <tr><th scope="row">Search radius</th><td>${r.radius_mi} miles</td></tr>
      <tr><th scope="row">River trace</th><td>${r.trace_mi} miles upstream and downstream</td></tr>
      <tr><th scope="row">Report created</th><td>${escapeHtml(when)} Central</td></tr>
    </tbody></table></div>
    <section aria-labelledby="glance"><h2 id="glance">At a glance</h2>${headlineHtml(report)}</section>
    <figure class="report-figure">
      <div class="report-frame"><div id="report-map" class="map map--print"></div></div>
      ${surveyKeyHtml(report)}
      <figcaption>${escapeHtml(mapCaption(report.map))}</figcaption>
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
