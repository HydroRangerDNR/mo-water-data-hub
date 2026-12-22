/*
  The printable report page (report.html): reads the last survey from this
  tab's session storage (saved by the Site survey tab, js/survey.js) and
  lays it out for paper, as a site survey report.

  Its order, like a printed report:
    1. The cover: the title, a line saying where and when, the scenario's
       settings, the map (the site, its radius and river, the other
       withdrawal points, the end use with a dotted line to it, and the
       band 30 miles wide on each side of Missouri's state line), the
       map's counting key, the facts at a glance, and a box saying what the
       report is (it describes public facts and decides nothing).
    2. If the survey was a saved survey run again: what changed since it
       was saved.
    3. The report itself, by review question (surveyReportNode in
       js/render.js, shared with the Site survey tab, here in its paper
       layout): scenario and border, river and flow, groundwater and wells,
       drawdown screening (only when it was turned on), drought, existing
       uses and the evidence board. Each graphic is followed by its table.
    4. The appendix: everything found, the flows for every month, the
       sources and data dates (one table for the whole report) and the
       method notes and limits.
  On paper a new page starts only before the river, the drawdown
  screening, the evidence board and the appendix; each page carries a
  running head and "Page n of N" (css/views.css, @page). The graphics are
  redrawn at the paper's width first (HubGraphics.layoutForPrint).
*/
"use strict";

const saved = sessionStorage.getItem("wdh-last-report");

/* Print (or save as PDF): redraw the graphics at the paper's width first,
   so labels keep their size on paper. (The sources of every section are
   gathered in one table in the appendix, so the per-section lists stay shut
   and are not printed.) */
document.getElementById("print").addEventListener("click", () => {
  if (window.HubGraphics) window.HubGraphics.layoutForPrint();
  window.print();
});

/* The map's caption, worded from what the map actually shows: a river is
   described only when its trace is drawn. */
function mapCaption(report) {
  const mapData = report.map;
  const drawn = (line) => Array.isArray(line) && line.length > 1;
  const up = drawn(mapData.up_line), down = drawn(mapData.down_line);
  const points = (report.scenario && report.scenario.points) || [];
  const others = points.filter((p) => p.role === "withdrawal" && !p.main).length;
  const endUse = points.some((p) => p.role === "end_use");
  const shown = ["the main withdrawal point (red ring)", `the ${mapData.radius_mi}-mile search radius`];
  if (others) shown.push(`${others} other withdrawal point${others === 1 ? "" : "s"} (numbered red squares)`);
  if (endUse) shown.push("the end use as entered (dashed red ring), with a dotted straight line to it");
  shown.push("the area within 30 miles of Missouri's state line, on both sides (pale tint)");
  if (up && down) shown.push("the traced river (solid blue upstream, dashed navy downstream)");
  else if (up) shown.push("the traced river upstream (solid blue)");
  else if (down) shown.push("the traced river downstream (dashed navy)");
  const parts = [`Map of ${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}.`];
  if (!up && !down) parts.push("No river is drawn because the river trace was not available for this survey.");
  parts.push(mapData.points.length ? "Every feature on the map is also listed in the tables of this report."
    : "No streamgage, dam, power plant or observation well is drawn.");
  return parts.join(" ");
}

/* Text with a true minus sign for negative numbers. */
const minus = (text) => String(text).replace(/-/g, "−");

/* The scenario's settings, as two columns of label and value. */
function settingsHtml(report) {
  const r = report.request;
  const sc = report.scenario || {};
  const entered = report.entered || {};
  const points = sc.points || [];
  const others = points.filter((p) => p.role === "withdrawal" && !p.main);
  const endUse = points.find((p) => p.role === "end_use");
  const coords = (p) => minus(`${Number(p.lat).toFixed(5)}, ${Number(p.lon).toFixed(5)}`);
  const amount = r.gpd === null || r.gpd === undefined ? "not entered"
    : `${Number(r.gpd).toLocaleString("en-US")} gallons per day (${Number(r.cfs).toFixed(2)} cfs)`;
  const drawdownOn = Boolean(report.graphics && report.graphics.drawdown && report.graphics.drawdown.enabled);
  const rows = [
    ["Main withdrawal point", `${coords(r)}${report.title ? `; ${report.title}` : ""}`],
    ["Amount to compare", amount],
    ["Other withdrawal points", others.length ? others.map((p) => `${p.label.replace("Withdrawal ", "No. ")}: ${coords(p)}`).join("; ") : "none entered"],
    ["Peak rate", sc.peak_gpm ? `${Number(sc.peak_gpm).toLocaleString("en-US")} gallons per minute` : "not entered"],
    ["End use, as entered", endUse ? `${coords(endUse)}${sc.end_use_description ? `; ${sc.end_use_description}` : ""}` : "not entered"],
    ["Months of use", sc.months_text || "All months"],
    ["Source, as described", sc.source_type_text || "Not stated"],
    ["Transport, as described", sc.transport_text || "Not stated"],
    ["Search radius", `${r.radius_mi} miles; well records to 10 miles`],
    ["River trace", `${r.trace_mi} river miles up and down`],
    ["Drawdown screening", drawdownOn ? "On: screening estimate with assumed aquifer values; not a finding" : "Off"],
  ];
  if (entered && entered.end_use_description && !sc.end_use_description) rows[4][1] += `; ${entered.end_use_description}`;
  return `<section class="cover-settings-box" aria-labelledby="settings-h"><h3 id="settings-h" class="cover-settings__title">The scenario, as entered</h3>
      <dl class="cover-settings">${rows.map(([k, v]) => `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`).join("")}</dl></section>`;
}

/* Method notes and limits: how the numbers are made, and what the report
   cannot say. Plain words; details are in docs/METHODS.md. */
function methodsHtml() {
  const items = [
    ["Distances", "Straight-line miles measured on the earth's ellipsoid (WGS 84). Distances to Missouri's state line and to county lines use the U.S. Census Bureau's lines, which are not legal land descriptions; a point within 1 mile of 30 miles, or within 0.25 mile of a county line, is marked for a check against a survey-grade line."],
    ["River miles", "Measured along the river traced by the U.S. Geological Survey's network service, up and down from the main withdrawal point. A gage, plant or dam counts as on the river when it lies within half a mile of the traced line; a lake counts when its dam lies within 1 mile of it."],
    ["Flows", "Today's flow is provisional; percentiles and the record low use approved data only. Percentiles describe past daily flows for each month at the gage: about 10% of days were lower than the 10th percentile. Where the data give them, the lowest flow and the percentiles are also shown for the years since the reservoir system filled, beside the whole record. The amount to compare is shown as a share of today's flow and of the lowest 10th percentile among the chosen months."],
    ["Well records", "Public fields only, counted by distance band and by type as filed; owner names and addresses are never shown. Public water supply wells are counted by county and never placed. Records cover the Missouri part of any circle that crosses the state line."],
    ["People", "2020 Census block counts inside the search radius; people outside mapped public water service areas are counted as likely on private wells, at 100 gallons per person per day."],
    ["Drought", "The U.S. Drought Monitor is a weekly map; a governor's executive order is a separate legal act. They are listed separately."],
    ["Drawdown screening", "Only when turned on. A Theis drawdown calculation with the river as a fixed water level (an image well), using assumed aquifer values given as ranges. It is a screening estimate with assumed aquifer values, not a finding; an aquifer test at the site would replace the assumed values."],
    ["Evidence board", "Facts from this report filed under the part of § 640.406 RSMo each bears on. Items that turn on information an applicant or staff would supply say \"Not in public data: applicant or staff\"; items for staff and the commission say \"Staff determination\". No item is rated."],
    ["Missing values", "A value that is not available reads \"not available\"; it is never shown as zero."],
  ];
  return `<section class="report-group report-group--methods report-group--sub" id="r-group-methods" aria-labelledby="r-group-methods-h">
      <div class="report-group__head">
        <h3 id="r-group-methods-h" class="report-group__title">Method notes and limits</h3>
        <p class="report-group__what">How the numbers are made and what this report cannot say</p>
      </div>
      <dl class="method-list">${items.map(([k, v]) => `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`).join("")}</dl>
      <div class="report-about">
        <h4>What this report is</h4>
        <p>This report gathers public facts that bear on the questions in § 640.406 RSMo (the Water Preservation Act, 2025), with the source and date of each. It describes; it makes no determination about any permit, application or water use, and it rates no scenario and no water user. Statute text is quoted exactly from the <a href="${STATUTE_URL}">Missouri Revisor of Statutes</a>.</p>
        <p>MoDNR Water Resources Center public-data pilot.</p>
      </div>
    </section>`;
}

if (saved) {
  const report = JSON.parse(saved);
  const r = report.request;
  const now = new Date();
  const when = now.toLocaleString("en-US", { dateStyle: "long", timeStyle: "short", timeZone: "America/Chicago" });
  const day = now.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/Chicago" });
  const dayIso = now.toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  const county = ((report.border && report.border.points) || []).find((p) => p.main)?.county;
  document.title = `Site survey report: ${report.title} (MoDNR Water Resources Center public-data pilot)`;
  const root = document.getElementById("report-root");
  root.innerHTML = `
    <div class="report-cover">
      <div class="hub-head">
        <div class="hub-head__titles">
          <h2 class="report-title">Site survey report</h2>
          <p class="hub-subtitle">Public facts near ${minus(`${r.lat.toFixed(5)}, ${r.lon.toFixed(5)}`)}${county ? ` in ${escapeHtml(county)}` : ""} that bear on § 640.406 RSMo; report created <time datetime="${dayIso}">${escapeHtml(day)}</time></p>
        </div>
        <p class="hub-head__aside">Report created ${escapeHtml(when)} Central. Analysis engine ${escapeHtml(report.engine_version || "not available")}.</p>
      </div>
      ${settingsHtml(report)}
      <figure class="report-figure">
        <div class="report-frame"><div id="report-map" class="map map--print"></div></div>
        ${surveyKeyHtml(report)}
        <figcaption>${escapeHtml(mapCaption(report))}</figcaption>
      </figure>
      <section class="report-glance" aria-labelledby="glance"><h3 id="glance">At a glance</h3>${headlineHtml(report)}</section>
      <p class="report-about report-about--short"><strong>What this report is.</strong> Public facts that bear on the questions in § 640.406 RSMo, each with its source and date. It describes; it decides no permit and rates nothing. MoDNR Water Resources Center public-data pilot.</p>
    </div>`;
  // The report itself, by review question (headings h2, sections h3), laid
  // out for paper: the method notes close its appendix.
  root.append(surveyReportNode(report, { level: 2, idPrefix: "r-", compare: report.compare || null, paper: true }));
  const appendix = root.querySelector(".report-group--appendix") || root;
  appendix.insertAdjacentHTML("beforeend", methodsHtml());
  const map = makeMap("report-map", { zoomControl: false, keyboard: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, touchZoom: false });
  const layer = L.layerGroup().addTo(map);
  drawResults(map, layer, report.map, { points: (report.scenario && report.scenario.points) || [] });
  // The 30-mile band and Missouri's state line itself (the detailed line,
  // or the simpler outline), so the band can be read against the line.
  siteFile("missouri_line.geojson").catch(() => siteFile("missouri_outline.geojson"))
    .then((line) => {
      drawBorderBand(map, layer, line);
      L.geoJSON(line, { pane: "survey-band", interactive: false, style: { color: COLORS.navy, weight: 1.5, opacity: 0.9, fill: false } }).addTo(layer);
    }).catch(() => {});
  if (window.HubGraphics) window.HubGraphics.redrawAll();
}

// Marks the page as drawn, for the automated accessibility checks
// (.github/a11y/scan.mjs waits for it).
{
  const readyMarker = document.createElement("span");
  readyMarker.id = "app-ready";
  readyMarker.hidden = true;
  document.body.appendChild(readyMarker);
}
