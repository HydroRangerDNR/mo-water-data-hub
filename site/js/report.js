/*
  The printable report page (report.html): reads the last survey from this
  tab's session storage (saved by Plate 7, Site survey, js/survey.js) and
  lays it out for paper, as a site survey report in the atlas's look.

  Its order, like a printed report:
    1. The cover: the plate head ("Plate 7. Site survey report" with the
       day it was made), the scenario as entered (with section 7.4's
       settings), the map (Figure 7.1: the site, its radius and river, the
       other withdrawal points, the end use with a dotted line to it, and
       the band 30 miles wide on each side of Missouri's state line), the
       map's counting key, the facts at a glance, and a box saying what the
       report is (it describes public facts and decides nothing).
    2. If the survey was a saved survey run again: what changed since it
       was saved.
    3. The report itself, by review question, numbered as on the plate
       (surveyReportNode in js/render.js, shared with Plate 7, here in its
       paper layout): 7.1 scenario and border, 7.2 river and flow, 7.3
       groundwater and wells, 7.4 drawdown (drawn for paper by the drawdown
       engine shared with Plate 8, HubSurveyDrawdown.print), 7.5 drought,
       7.6 existing uses and 7.7 the evidence board. Each graphic is
       followed by its table.
    4. The appendix: 7.8 everything found, the flows for every month, 7.9
       the sources and data dates (one table for the whole report) and the
       method notes and limits.
  On paper a new page starts only before the river, the drawdown section,
  the evidence board and the appendix; each page carries a running head
  and "Page n of N" (css/views.css, @page) and, at its top, the drawdown
  draft sentence HubDraft.DRAWDOWN (the head row of the report's frame,
  which browsers repeat on every printed page). The sitewide draft
  sentence HubDraft.SITE sits under the masthead and in the colophon. The
  graphics are redrawn at the paper's width first (HubGraphics.layoutForPrint).

  The review packet's button goes in the page's toolbar
  (HubSurveyPacket.mount, js/survey-packet.js).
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

/* The draft notices, from js/draft.js (never retyped here): the sitewide
   sentence under the masthead and in the colophon, and the drawdown
   sentence in the head row of the report's frame, so it tops every
   printed page. */
function writeDraftNotices() {
  const draft = window.HubDraft || {};
  for (const id of ["report-site-draft", "site-draft"]) {
    const line = document.getElementById(id);
    if (line) line.textContent = draft.SITE || "";
  }
  const head = document.getElementById("report-page-head");
  if (head && draft.DRAWDOWN) {
    const notice = drawdownNotice(window.HubDraft.DRAWDOWN);
    notice.classList.add("rp-draft");
    head.replaceChildren(notice);
  }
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
  const dd = drawdownSettings(report.entered || report.request);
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
    ["Section 7.4, drawdown (draft)", dd.enabled ? `Included: ${drawdownSettingsText(dd)}` : "Not included"],
  ];
  if (entered && entered.end_use_description && !sc.end_use_description) rows[4][1] += `; ${entered.end_use_description}`;
  return `<section class="cover-settings-box" aria-labelledby="settings-h"><h3 id="settings-h" class="cover-settings__title">The scenario, as entered</h3>
      <dl class="cover-settings">${rows.map(([k, v]) => `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`).join("")}</dl></section>`;
}

/* Method notes and limits: how the numbers are made, and what the report
   cannot say. Plain words; details are in docs/METHODS.md, and for
   section 7.4 in Plate 8's "Methods and math" (drawdown/methods.html). */
function methodsHtml() {
  const items = [
    ["Distances", "Straight-line miles measured on the earth's ellipsoid (WGS 84). Distances to Missouri's state line and to county lines use the U.S. Census Bureau's lines, which are not legal land descriptions; a point within 1 mile of 30 miles, or within 0.25 mile of a county line, is marked for a check against a survey-grade line."],
    ["River miles", "Measured along the river traced by the U.S. Geological Survey's network service, up and down from the main withdrawal point. A gage, plant or dam counts as on the river when it lies within half a mile of the traced line; a lake counts when its dam lies within 1 mile of it."],
    ["Flows", "Today's flow is provisional; percentiles and the record low use approved data only. Percentiles describe past daily flows for each month at the gage: about 10% of days were lower than the 10th percentile. Where the data give them, the lowest flow and the percentiles are also shown for the years since the reservoir system filled, beside the whole record. The amount to compare is shown as a share of today's flow and of the lowest 10th percentile among the chosen months."],
    ["Well records", "Public fields only, counted by distance band and by type as filed; owner names and addresses are never shown. Public water supply wells are counted by county and never placed. Records cover the Missouri part of any circle that crosses the state line."],
    ["People", "2020 Census block counts inside the search radius; people outside mapped public water service areas are counted as likely on private wells, at 100 gallons per person per day."],
    ["Drought", "The U.S. Drought Monitor is a weekly map; a governor's executive order is a separate legal act. They are listed separately."],
    ["Section 7.4, drawdown (draft)", "Only when included in the scenario. Worked out in the browser by the drawdown engine shared with Plate 8, Drawdown, for the main withdrawal point, at the amount to compare as the pumping rate. The equations, rules and sources are in Plate 8's Methods and math page (drawdown/methods.html). " + ((window.HubDraft && window.HubDraft.DRAWDOWN) || "")],
    ["Evidence board", "Facts from this report filed under the part of § 640.406 RSMo each bears on. Items that turn on information an applicant or staff would supply say \"Not in public data: applicant or staff\"; items for staff and the commission say \"Staff determination\". No item is rated."],
    ["Missing values", "A value that is not available reads \"not available\"; it is never shown as zero."],
  ];
  return `<section class="report-group report-group--methods report-group--sub" id="r-group-methods" aria-labelledby="r-group-methods-h">
      <div class="report-group__head">
        <h3 id="r-group-methods-h" class="report-group__title">Method notes and limits</h3>
        <p class="report-group__what">How the numbers are made and what this report cannot say</p>
      </div>
      <dl class="method-list">${items.map(([k, v]) => `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`).join("")}</dl>
      <p class="report-methods-link">Section 7.4's method, for technical reviewers: <a href="drawdown/methods.html">Methods and math</a>.</p>
      <div class="report-about">
        <h4>What this report is</h4>
        <p>This report gathers public facts that bear on the questions in § 640.406 RSMo (the Water Preservation Act, 2025), with the source and date of each. It describes; it makes no determination about any permit, application or water use, and it rates no scenario and no water user. Statute text is quoted exactly from the <a href="${STATUTE_URL}">Missouri Revisor of Statutes</a>.</p>
        <p>MoDNR Water Resources Center public-data pilot.</p>
      </div>
    </section>`;
}

/* The cover's plate head: "Plate 7. Site survey report, <day made>", the
   sentence saying where, and at the right the day and time it was made
   and the engine that made it. */
function coverHead(report, { day, time }) {
  const r = report.request;
  const county = ((report.border && report.border.points) || []).find((p) => p.main)?.county;
  const sentence = `Public facts near ${minus(`${r.lat.toFixed(5)}, ${r.lon.toFixed(5)}`)}${county ? ` in ${county}` : ""} that bear on § 640.406 RSMo.`;
  const meta = `At ${time} Central. Analysis engine ${report.engine_version || "not available"}.`;
  const head = HubAtlas.plateHead({ no: 7, title: "Site survey report", sentence, dataDate: day, dateLabel: "Report made", meta, id: "report" });
  head.classList.add("rp-head");
  return head;
}

writeDraftNotices();

if (saved) {
  const report = JSON.parse(saved);
  const now = new Date();
  const time = now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" });
  const dayIso = now.toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  document.title = `Site survey report: ${report.title} (MoDNR Water Resources Center public-data pilot)`;
  const root = document.getElementById("report-root");
  root.innerHTML = `
    <div class="report-cover">
      <div id="report-head-slot"></div>
      ${settingsHtml(report)}
      <figure class="report-figure at-figure" data-plate="7">
        <div class="report-frame"><div id="report-map" class="map map--print"></div></div>
        ${surveyKeyHtml(report)}
        <figcaption class="at-caption"><b class="at-caption__no">Figure 7.1.</b> <span class="at-caption__title">The scenario on the map.</span> <span class="at-caption__text">${escapeHtml(surveyMapCaption(report))}</span></figcaption>
      </figure>
      <section class="report-glance" aria-labelledby="glance"><h3 id="glance">At a glance</h3>${headlineHtml(report)}</section>
      <p class="report-about report-about--short"><strong>What this report is.</strong> Public facts that bear on the questions in § 640.406 RSMo, each with its source and date. It describes; it decides no permit and rates nothing. MoDNR Water Resources Center public-data pilot.</p>
    </div>`;
  document.getElementById("report-head-slot").replaceWith(coverHead(report, { day: dayIso, time }));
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
  numberFigures(document);
  // Section 7.4 for paper, and the review packet's button in the toolbar.
  const survey = surveyOf(report);
  mountSurveyDrawdown(root, survey, { paper: true });
  const packet = window.HubSurveyPacket;
  if (packet && typeof packet.mount === "function") {
    try {
      packet.mount(document.getElementById("report-packet-tools"), survey);
    } catch (error) {
      console.warn("The review packet button could not be added:", error);
    }
  }
}

// Marks the page as drawn, for the automated accessibility checks
// (.github/a11y/scan.mjs waits for it).
{
  const readyMarker = document.createElement("span");
  readyMarker.id = "app-ready";
  readyMarker.hidden = true;
  document.body.appendChild(readyMarker);
}
