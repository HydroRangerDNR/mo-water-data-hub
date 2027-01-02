/*
  The printable report page (report.html): reads the last survey from this
  tab's session storage (saved by the Site survey, js/survey.js) and lays it
  out for paper. It shows the same content in the same order as the tab, from
  the same code (surveyReportNode in js/render.js):
    page one (the six answers and what is missing), which prints alone on one
    Letter page; what changed, for a saved survey run again; sections 1 to 6;
    appendices A to E, all open so all of them print.
  This file adds what only paper needs:
    - the survey map, drawn into section 1 (Figure 1);
    - the draft notices: the sitewide sentence HubDraft.SITE under the
      masthead (on screen) and in the colophon; and at the top of every
      printed page (the head row of the report's frame, which browsers repeat
      on each page) that sentence and the drawdown one, HubDraft.DRAWDOWN;
    - the print button, which waits for the drawdown answer on page one;
    - the review packet's button in the toolbar (js/survey-packet.js).
  The figures are redrawn at the paper's width before printing
  (HubGraphics.layoutForPrint). Each printed page carries a running head and
  "Page n of N" (css/views.css, @page).
*/
"use strict";

const LAST_REPORT_KEY = "wdh-last-report";   // the same key js/survey.js writes
const ANSWER_MS = 2000;   // how long the survey's own tab has to answer

/* The draft notices, from js/draft.js (never retyped here). */
function writeDraftNotices() {
  const draft = window.HubDraft || {};
  for (const id of ["report-site-draft", "site-draft"]) {
    const line = document.getElementById(id);
    if (line) line.textContent = draft.SITE || "";
  }
  const head = document.getElementById("report-page-head");
  if (head && draft.DRAWDOWN) {
    const notice = drawdownNotice(draft.DRAWDOWN);
    notice.classList.add("rp-draft");
    const site = document.createElement("p");   // on paper only: on screen it stands under the masthead
    site.className = "rp-page-draft";
    site.textContent = draft.SITE || "";
    head.replaceChildren(site, notice);
  }
}

/* The last survey of this browser tab, or null when there is none. */
function savedSurvey() {
  try {
    return JSON.parse(sessionStorage.getItem(LAST_REPORT_KEY) || "null");
  } catch (error) {
    console.warn("The saved survey could not be read:", error);
    return null;
  }
}

/* Opened in a new tab (Ctrl+click), this page has no survey of its own. The link names one (#<when it ran>), and the tab
   that ran it hands it over, when it is still open. A promise of the survey, or null. */
function surveyFromItsTab() {
  const asked = location.hash.slice(1);
  if (!asked || !("BroadcastChannel" in window)) return Promise.resolve(null);
  const channel = new BroadcastChannel(LAST_REPORT_KEY);
  return new Promise((resolve) => {
    channel.onmessage = ({ data }) => { if (data && data.package && reportMade(data) === asked) resolve(data); };
    setTimeout(() => resolve(null), ANSWER_MS);
    channel.postMessage(asked);
  }).then((report) => {
    channel.close();
    try {
      if (report) sessionStorage.setItem(LAST_REPORT_KEY, JSON.stringify(report));   // for a reload, and the way back
    } catch (error) {
      console.warn("The survey could not be kept in this tab:", error);
    }
    return report;
  });
}

/* Why there is no report here, and what to do. An earlier version's results cannot be laid out by this page. */
function sayNoReport(older) {
  const line = document.querySelector("#report-root .empty-state"), link = line.querySelector("a");
  if (older) {
    link.textContent = "Go to the Site survey";
    line.replaceChildren("Your last survey was made by an earlier version of this site, so its report can't be shown here. ", link, ", where its scenario is in the form, and run it again.");
  } else if (location.hash) line.append(" If you have just run one, open the report from that tab.");
}

/* The survey map: the points, the river and what is around them, the 30-mile
   band and Missouri's state line (the detailed line, or the simpler outline). */
function drawMap(report) {
  const map = makeMap("report-map", { zoomControl: false, keyboard: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, touchZoom: false });
  const layer = L.layerGroup().addTo(map);
  drawResults(map, layer, report.map, { points: (report.scenario && report.scenario.points) || [] });
  siteFile("missouri_line.geojson").catch(() => siteFile("missouri_outline.geojson"))
    .then((line) => {
      drawBorderBand(map, layer, line);
      L.geoJSON(line, { pane: "survey-band", interactive: false, style: { color: COLORS.navy, weight: 1.5, opacity: 0.9, fill: false } }).addTo(layer);
    }).catch(() => {});
  // The key counts what this map's picture shows.
  const key = document.getElementById("report-key");
  key.innerHTML = surveyKeyHtml(report, map.getBounds());
  addStateInset(key, report);
}

/* "Save as PDF or print" waits until page one has its drawdown answer. It stays off when there is no report (null). */
function wirePrintButton(ready) {
  const button = document.getElementById("print"), wait = document.getElementById("print-wait");
  button.addEventListener("click", () => {
    if (window.HubGraphics) window.HubGraphics.layoutForPrint();
    window.print();
  });
  button.disabled = true;
  if (!ready) return;
  wait.textContent = "Working out the drawdown...";
  ready.then(() => { button.disabled = false; wait.textContent = ""; });
}

/* The review packet's button, in the toolbar. */
function mountPacket(survey) {
  try {
    window.HubSurveyPacket.mount(document.getElementById("report-packet-tools"), survey);
  } catch (error) {
    console.warn("The review packet button could not be added:", error);
  }
}

/* Lay out the survey; a promise that resolves once page one is complete. */
function showReport(report) {
  document.title = `Site survey report: ${surveyTitle(report)} (MoDNR Water Resources Center public-data pilot)`;
  const root = document.getElementById("report-root");
  root.replaceChildren(surveyReportNode(report, { level: 2, idPrefix: "r-", compare: report.compare || null, paper: true }));
  drawMap(report);
  HubGraphics.redrawAll();
  numberFigures(document);
  const survey = surveyOf(report);
  mountPacket(survey);
  return mountSurveyDrawdown(root, survey, { paper: true });
}

async function start() {
  const kept = savedSurvey(), report = kept || await surveyFromItsTab();
  const whole = Boolean(report && Array.isArray(report.answers) && report.body);
  wirePrintButton(whole ? showReport(report) : null);
  if (!whole) sayNoReport(Boolean(report));
}

writeDraftNotices();
// Marks the page as drawn, for the automated accessibility checks
// (.github/a11y/scan.mjs waits for it).
start().finally(() => {
  const readyMarker = document.createElement("span");
  readyMarker.id = "app-ready";
  readyMarker.hidden = true;
  document.body.appendChild(readyMarker);
});
