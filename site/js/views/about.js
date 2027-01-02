/*
  About (#/about), set as a page of the State water atlas: what the hub is,
  that it is a draft, the plates of the atlas, how it works, Drawdown and
  its draft notice, every data source with its dates, how the numbers are
  worked out, what is not included yet, and the accessibility statement.

  The page, from the top:
    - the head (HubAtlas.plateHead): the title, a
      sentence saying what the page holds, and the last data refresh at the
      right;
    - the sitewide draft notice, read from window.HubDraft.SITE (js/draft.js),
      never retyped here;
    - the body: the text in sections at the left, and at the right the rail
      with "In this atlas", every tab but About by name, read from the plate
      index (the one list of plates), each with a line saying what it shows.

  The section on Drawdown quotes window.HubDraft.DRAWDOWN word for
  word and credits the county values to "the DNR county workbook, reviewed
  by Missouri Geological Survey staff".

  The data source table is built from data/manifest.json, which each data
  refresh writes, so it always lists the sources and dates the site is using.
  The "Report a problem" link and the "Download for offline use" link are
  built from config.json's "repository" (owner/name), so they follow the
  repository if it moves to another GitHub organization.

  Styles: css/plates/about.css (this page only), with the atlas's shared
  css/atlas/plate.css (at-head, at-notice, at-section, at-rail, at-table).
*/
"use strict";

(function () {
  const NA = "not available";
  const atlas = window.HubAtlas;

  // Public services the visitor's browser asks during a site survey (see data.js).
  const LIVE_SERVICES = [
    ["Network-Linked Data Index (NLDI)", "U.S. Geological Survey", "The river upstream and downstream of the site, and the USGS sites along it"],
    ["National Water Prediction Service", "NOAA", "Modeled flow now at the site's river reach (National Water Model)"],
    ["Water Data API", "U.S. Geological Survey", "The latest flow reading at the streamgages on the traced river"],
    ["StreamStats", "U.S. Geological Survey", "An estimate of the low flow on a stream where no gage can stand for the site"],
  ];

  // The offline download package: the file name on the repository's
  // "offline-latest" release (made by .github/workflows/pages.yml on each
  // publish) and its approximate size (mostly the background map).
  const OFFLINE_ZIP = "Missouri-Water-Data-Hub-offline.zip";
  const OFFLINE_ZIP_SIZE = "about 200 MB";

  // Flow and water level classes (the USGS WaterWatch bands; see pipeline/usgs_water_data.py).
  const PERCENTILE_CLASSES = [
    ["Much below normal", "Below the 10th"],
    ["Below normal", "10th to 24th"],
    ["Normal", "25th to 75th"],
    ["Above normal", "76th to 90th"],
    ["Much above normal", "Above the 90th"],
  ];

  // What each plate shows, in one line, by plate number. The names and
  // addresses come from the plate index (index.html); these names and
  // addresses are used only if the index cannot be read.
  const PLATES = [
    { no: "1", name: "Overview", href: "#/overview", what: "Statewide water conditions on one map, with the latest from each tab." },
    { no: "2", name: "Lakes", href: "#/lakes", what: "How full each large lake's conservation pool is, back to a year ago." },
    { no: "3", name: "Lake groups", href: "#/groups", what: "Lakes added up statewide, by river basin and by Corps district, and the Upper Missouri River reservoirs." },
    { no: "4", name: "Streamflow", href: "#/streamflow", what: "Flow at each streamgage compared with the same day in past years." },
    { no: "5", name: "Groundwater", href: "#/groundwater", what: "Water levels in observation wells and their 30-day trends." },
    { no: "6", name: "Drought", href: "#/drought", what: "The U.S. Drought Monitor category in each county, and two years of statewide drought." },
    { no: "7", name: "Site survey", href: "#/survey", what: "A report on the public water facts near any point, arranged by the questions in § 640.406 RSMo." },
    { no: "8", name: "Drawdown", href: "drawdown/index.html", what: "How far one pumping well could lower the water in wells nearby. A draft tool on its own page." },
  ];

  // ---- Small formatting helpers ---------------------------------------------------------
  // dayText ("2026-12-15" -> "Dec 15, 2026") is shared, from format.js.

  /* A UTC time -> its date in Missouri, such as "Dec 21, 2026". */
  function centralDay(utc) {
    const when = new Date(utc || "");
    if (Number.isNaN(when.getTime())) return null;
    return when.toLocaleDateString("en-US", { dateStyle: "medium", timeZone: "America/Chicago" });
  }

  /* How often a source is refreshed, in words ("Daily", "Every 7 days"), or null when not known. */
  function refreshText(days) {
    if (!(days > 0)) return null;
    return days === 1 ? "Daily" : `Every ${days} days`;
  }

  /* One table cell; a missing value reads "not available", or the words
     given in missingText. */
  function cell(value, { header = false, numeric = false, date = false, missingText = NA } = {}) {
    const missing = value === null || value === undefined || value === "";
    const cls = [numeric ? "num" : "", date && !missing ? "nowrap" : "", missing ? "at-na" : ""].filter(Boolean).join(" ");
    const tag = header ? 'th scope="row"' : "td";
    return `<${tag}${cls ? ` class="${cls}"` : ""}>${escapeHtml(missing ? missingText : value)}</${header ? "th" : "td"}>`;
  }

  /* A ruled atlas table (at-table) that scrolls sideways on narrow screens
     (and can be scrolled with the keyboard). The caption is under it, as
     the atlas sets its captions. */
  function tableBlock(caption, headers, rows) {
    const head = headers.map(([label, numeric]) => `<th scope="col"${numeric ? ' class="num"' : ""}>${escapeHtml(label)}</th>`).join("");
    return `<div class="about-table" role="region" aria-label="${escapeHtml(caption)}" tabindex="0">
      <table class="at-table"><caption>${escapeHtml(caption)}</caption>
      <thead><tr>${head}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
  }

  /* A sentence from window.HubDraft in the atlas's ruled notice box, its
     own first word ("DRAFT.") set as the red stamp, as section 7.4 and the
     Drawdown report set it. So the words read once, "DRAFT. This site is a
     draft...", on screen, when copied and to a screen reader (a separate
     stamp in front would read "Draft DRAFT."). The sentence is read, never
     retyped; if draft.js did not load, the stamp alone is shown. */
  function draftNotice(sentence, id) {
    const at = sentence ? sentence.indexOf(" ") : -1;
    const stamp = at > 0 ? sentence.slice(0, at) : "Draft";
    const rest = at > 0 ? sentence.slice(at + 1) : sentence;
    return `<p class="at-notice about-notice"${id ? ` id="${id}"` : ""}><span class="at-draft">${escapeHtml(stamp)}</span> ${rest ? escapeHtml(rest) : ""}</p>`;
  }
  const draftText = (name) => (window.HubDraft && typeof window.HubDraft[name] === "string" ? window.HubDraft[name] : "");

  // ---- The data source tables -------------------------------------------------------------

  /* The table of data sources: each file's name, publisher, data date, the day it was downloaded
     and how often it is refreshed. */
  function sourcesHtml(manifest) {
    const datasets = (manifest && manifest.datasets) || [];
    const refreshed = manifest && manifest.refreshed_utc ? formatTime(manifest.refreshed_utc) : NA;
    // Some sources publish no date for their data; the cell says so, and
    // the Downloaded column beside it gives the day this site saved a copy.
    const rows = datasets.map((d) => `<tr>
      ${cell(d.name, { header: true })}
      ${cell(d.publisher)}
      ${cell(d.data_date ? dayText(d.data_date) : null, { date: true, missingText: d.retrieved_utc ? "source publishes no data date" : NA })}
      ${cell(centralDay(d.retrieved_utc), { date: true })}
      ${cell(Number.isFinite(d.records) ? d.records.toLocaleString("en-US") : null, { numeric: true })}
      ${cell(d.refresh_note || refreshText(d.refresh_days))}
    </tr>`);
    return `
      <p>The sources that change daily were last downloaded ${escapeHtml(refreshed)} or later. A daily run puts new data
        on this site by about 7:00 AM Central. Two sources are updated more often:</p>
      <ul>
        <li><strong>Streamflow</strong> is downloaded again about every 4 hours. Most flows shown are the average for
          the last full day, normally yesterday, because that is what is compared with past years. A flow marked
          "latest reading" can be up to about 6 hours old, and older at a gage that has stopped sending. Each flow is
          shown with its date.</li>
        <li><strong>Drought.</strong> The U.S. Drought Monitor puts out a new map each Thursday at 7:30 AM Central. It
          describes conditions on the Tuesday before. This site looks for it on Thursday morning and midday and shows it
          that day, so the map shown describes conditions 2 to 9 days ago.</li>
      </ul>
      <p><strong>Date of data</strong> is the date the data
        describe, where the source publishes one; where it does not, the numbers from that source carry the day they
        were <strong>downloaded</strong>, when this site last saved a copy.</p>
      ${rows.length ? tableBlock("Data saved on this site, one row per source.", [["Data"], ["Publisher"], ["Date of data"], ["Downloaded"], ["Records", true], ["Checked for updates"]], rows)
        : '<p class="about-empty">The list of data sources is not available right now.</p>'}`;
  }

  /* The table of public services the site survey asks live, and what each is used for. */
  function liveServicesHtml() {
    const rows = LIVE_SERVICES.map(([name, publisher, use]) => `<tr>${cell(name, { header: true })}${cell(publisher)}${cell(use)}</tr>`);
    return tableBlock("Public services asked live during a site survey.", [["Service"], ["Publisher"], ["Used for"]], rows);
  }

  /* The table of percentile classes and the percentiles each covers. */
  function percentileTableHtml() {
    const rows = PERCENTILE_CLASSES.map(([name, range]) => `<tr>${cell(name, { header: true })}${cell(range)}</tr>`);
    return tableBlock("Percentile classes.", [["Class"], ["Percentile"]], rows);
  }

  // ---- The plates of the atlas --------------------------------------------------------------

  /* The plates from the plate index (number, name, address), with the
     line saying what each shows. Falls back to PLATES if the index is
     not on the page. */
  function platesFromIndex() {
    const links = [...document.querySelectorAll('nav[aria-label="Hub sections"] a[data-plate]')];
    if (!links.length) return PLATES;
    return links.map((a) => {
      const no = a.dataset.plate;
      const known = PLATES.find((p) => p.no === no) || {};
      const nameEl = a.querySelector(".at-index__name");
      return {
        no,
        name: (nameEl ? nameEl.textContent : known.name || "").trim(),
        href: a.getAttribute("href") || known.href,
        what: known.what || "",
        draft: !!a.querySelector(".at-draft"),
      };
    });
  }

  /* "In this atlas": every tab but About, each a link with its line. */
  function platesHtml() {
    const items = platesFromIndex().map((p) => `<li class="about-plate">
        <a class="about-plate__link" href="${escapeHtml(p.href)}">${escapeHtml(p.name)}</a>${p.draft || p.no === "8" ? ' <span class="at-draft">Draft</span>' : ""}
        ${p.what ? `<span class="about-plate__what">${escapeHtml(p.what)}</span>` : ""}
      </li>`).join("");
    return `<section class="about-plates" aria-labelledby="about-plates-title">
        <h3 class="at-rh" id="about-plates-title">In this atlas</h3>
        <ol class="about-plates__list">${items}</ol>
      </section>`;
  }

  // ---- The page's contents -----------------------------------------------------------------

  /* The opening paragraph, kept when the rest of the page arrives. */
  const LEAD = `<p class="about-lead">The hub brings public data on Missouri's lakes, streams, groundwater and drought together in
        one place, with a site survey that gathers the public facts bearing on the questions in § 640.406 RSMo (the
        Water Preservation Act, 2025) for a point and a scenario. The survey never decides a permit. The hub is a
        Missouri Department of Natural Resources Water Resources Center public-data pilot.</p>`;

  /* One section of the text, under a navy rule. */
  const section = (id, title, html) => `<section class="about-sec" aria-labelledby="about-${id}-title">
      <h3 class="at-section__title" id="about-${id}-title">${escapeHtml(title)}</h3>
      ${html}
    </section>`;

  /* The text at the left, drawn in one step once the list of data
     sources is known (sourcesBlock), so nothing moves when it arrives. */
  const bodyHtml = (sourcesBlock) => [
    section("what", "What the hub is", `
      ${LEAD}
      <p>It is set as an atlas: each tab is a map or a report with keys that count and the source and date of every
        number. A tab's title says what it shows and the date of its data, and its figures are numbered from
        Figure 1. The hub describes water and rock; it does not rate or approve any water use. The draft notice above
        covers every tab.</p>`),

    section("how", "How it works", `
      <ul>
        <li>The hub is a static website on GitHub Pages. There is no application server, no database and no sign-in.</li>
        <li>Every morning a scheduled job downloads each public data source that is due, checks it (record counts, fields
          and dates) and saves it as files on this site. It downloads streamflow again about every 4 hours. If a check
          fails, the site keeps that source's last good data.</li>
        <li>The tabs read those saved files. Every number shows the date of its data.</li>
        <li>The Site survey runs its analysis as Python inside your browser, using Pyodide. Python is downloaded only
          when you open the Site survey tab. During a survey your browser asks up to four public services directly for the
          river trace, current flows and a low flow estimate; only the main withdrawal point's location is sent to them.</li>
        <li>If a source does not answer, that part reads "not available" and everything else still works.</li>
        <li>The hub can also be installed as an app, or downloaded for use with no connection (see below).</li>
      </ul>`),

    section("survey", "The Site survey and § 640.406 RSMo", `
      <p>The Site survey gathers public facts that bear on the questions in
        <a href="https://revisor.mo.gov/main/OneSection.aspx?section=640.406">§ 640.406 RSMo</a> (the Water
        Preservation Act, 2025) for a scenario someone describes: one to five withdrawal points, a place of use, an
        amount to compare, the months of use, and the source and how the water would be moved, as described. It never
        decides a permit, and it does not rate the scenario, any water user or any item of the statute.</p>
      <ul>
        <li>Page one is a summary: six questions, each with its answer and the facts behind it.</li>
        <li>Six sections follow: 1, Where it is; 2, River and flow; 3, Existing uses; 4, Groundwater and wells;
          5, Drawdown; and 6, Drought (the weekly Drought Monitor map and the governor's drought orders, as separate
          facts).</li>
        <li>Five appendices hold the rest: A, The law and the facts, item by item, which quotes each part of § 640.406
          exactly and gives the public facts that bear on it; B, Every table; C, Flow by month and by day; D, Sources
          and every file used; and E, Methods and limits.</li>
        <li>In Appendix A, items that turn on information only an applicant or staff would have say "Not in public
          data: applicant or staff"; items for staff and the commission say "Staff determination".</li>
        <li>The drawdown section is filled in only when it is chosen. It uses the same engine as the Drawdown tab,
          carries the same draft notice, and can open the same point in Drawdown and come back.</li>
        <li><strong>Saved surveys.</strong> "Save this survey to a file" downloads a small file with the scenario as
          entered, the date of each data file and the key facts. "Open a saved survey" puts the scenario back,
          runs it again on today's data and shows "What changed since this survey was saved". Recent surveys are kept
          in this browser. Saved files and the recent list stay on this device. Running a survey again asks the same
          public services as any survey.</li>
        <li><strong>Review packet and run receipt.</strong> On the survey report and on a Drawdown result, one button
          builds a printable review packet (the inputs, results, data dates, engine and values versions, sources and the
          draft notice) and a run receipt: a link that reopens the same run. "Re-check with today's data" runs it again
          and shows what changed, side by side. The packet and receipt are made in your browser; there is no server.</li>
      </ul>`),

    section("drawdown", "Drawdown: a draft tool", `
      <p>Drawdown works out how far one pumping well could lower the water in the rock and in wells nearby.
        It is a draft tool on its own page, set on its own paper, and it loads its data only when it is opened.
        Every view of it, the survey's drawdown section and every printed page carry this notice:</p>
      ${draftNotice(draftText("DRAWDOWN"), "about-drawdown-draft")}
      <ul>
        <li>Its county aquifer values come from the DNR county workbook, reviewed by Missouri Geological Survey staff.
          Each result gives a worst case and a central value with its range, an evidence rating, whether a site test is
          needed, and which source each value came from.</li>
        <li>"How this was made", in Drawdown, explains the method and how it was checked, with a printable "Methods and
          math" page for technical reviewers.</li>
        <li>Drawdown needs an internet connection. It is not part of the installed app's saved copy or of the offline
          download.</li>
      </ul>
      <p class="about-links"><a href="drawdown/index.html">Open Drawdown</a>
        <a href="drawdown/index.html#/notes">How this was made</a></p>`),

    section("offline", "Use the hub as an app, or offline", `
      <p>The hub can be installed as an app on a computer or a phone. The app opens in its own window and also works
        without a connection: it shows the data it last downloaded, and the line at the top right then reads
        "Offline: data as of" and the date.</p>
      <ul>
        <li><strong>Microsoft Edge</strong> on a computer: select the <strong>App available</strong> icon at the right
          of the address bar, or open <strong>Settings and more</strong> (the three dots), then <strong>Apps</strong>,
          then <strong>Install this site as an app</strong>.</li>
        <li><strong>Google Chrome</strong> on a computer: select the install icon at the right of the address bar.</li>
        <li>In either browser, when it offers to install the hub, an <strong>Install app</strong> button also appears
          at the right of the tabs (in windows wider than 900 pixels).</li>
        <li><strong>iPhone or iPad</strong> (Safari): select <strong>Share</strong>, then <strong>Add to Home
          Screen</strong>.</li>
        <li><strong>Android phone</strong> (Chrome): open the menu (the three dots), then <strong>Add to Home
          screen</strong> or <strong>Install app</strong>.</li>
      </ul>
      <p>With no connection, these tabs work with the data from the last time the hub was opened online: Overview,
        Lakes, Lake groups, Streamflow, Groundwater and Drought. So do the charts that were opened then. The
        background map shows only the areas already viewed; elsewhere the data sit on a plain background. The Site
        survey works offline for places already surveyed online on that computer (the first survey also saves Python,
        about 13 MB); after an update of the hub it has to run online once more. Offline, its river trace and current flows read "not available", and its drawdown section says it needs an
        internet connection. Drawdown is not saved for offline use. The saved copy is kept in the browser on your own
        computer or phone, not on a server.</p>
      <p id="about-download" hidden></p>`),

    section("sources", "Data sources and dates", `
      <div id="about-sources">${sourcesBlock}</div>
      ${liveServicesHtml()}
      <p>Background map: streets, places, rivers and lakes from OpenStreetMap contributors, packaged by Protomaps and
        rebuilt monthly when the site is published.</p>
      <p>Drawdown keeps its own data: county aquifer values from the DNR county workbook, reviewed by Missouri
        Geological Survey staff, and the other public sources it names by report in its printed report and in "How this
        was made".</p>`),

    section("methods", "Methods and definitions", `
      <dl class="definitions">
        <dt>Percent full (one lake)</dt>
        <dd>The lake's conservation storage divided by the capacity of its conservation pool, as a percent.</dd>

        <dt>Percent full (a group of lakes)</dt>
        <dd>A ratio of sums: the conservation storage of the group's lakes with a current reading, added together,
          divided by their conservation capacities added together. Large lakes count in proportion to their size; it
          is not an average of each lake's percent. Each group says how many of its lakes were counted.</dd>

        <dt>Conservation pool, flood pool and acre-foot</dt>
        <dd>${escapeHtml(window.HubLakes.POOL_NOTE)}</dd>

        <dt>Looking back</dt>
        <dd>1 week, 1 month, 3 months, 6 months and 1 year ago mean 7, 30, 91, 182 and 365 days back. Each value is
          the reading nearest that date, within 3 days; otherwise it reads "not available".</dd>

        <dt>In Missouri, and in and near Missouri</dt>
        <dd>Streamgages, observation wells, dams and power plants are downloaded for a rectangle around Missouri, so a
          river traced across the state line still finds them; the rectangle reaches up to about 150 miles past the line
          in places. Every statewide headline counts only the records inside the state line. The maps and tables also
          show the records in neighboring states, and say how many there are. A lake counts as in Missouri when its dam
          is: Bull Shoals and Norfork, whose dams are in Arkansas, are shown with the lakes in and near Missouri
          but not in the total for lakes in Missouri.</dd>

        <dt>Counties</dt>
        <dd>Missouri has 114 counties and one independent city, the City of St. Louis. The county files and the U.S.
          Drought Monitor list the city with the counties, so counts of counties say "114 counties and the City of
          St. Louis".</dd>

        <dt>Main drought category (a county)</dt>
        <dd>From the U.S. Drought Monitor's weekly county statistics. A county is shown in the category that covers
          the most of its area, among None (no drought or abnormal dryness), D0 (abnormally dry), D1 (moderate
          drought), D2 (severe drought), D3 (extreme drought) and D4 (exceptional drought); a tie goes to the more
          severe category. So a county that is mostly free of drought shows None, even when a sliver of it is
          abnormally dry. "In drought" means D1 or worse.</dd>

        <dt>Drought Severity and Coverage Index (a county)</dt>
        <dd>One number for how much of a county is in drought and how severe it is, from 0 (no drought or abnormal
          dryness) to 500 (all of the county in D4): the percent of the county's area in D0 or worse, plus the percent
          in D1 or worse, D2 or worse, D3 or worse and D4. It is the index the U.S. Drought Monitor publishes for each
          county. The Drought tab compares it with the map 4 weeks earlier: a county is "worse" or "better" when the
          index moved more than 5 points, so a county moving from D3 to D4 shows as worse even when all of it was
          already in drought.</dd>

        <dt>Cubic feet per second (cfs)</dt>
        <dd>The unit of every flow on this site: how many cubic feet of water pass a point each second. 1 cfs is about
          449 gallons a minute, or 646,000 gallons a day.</dd>

        <dt>Flow and water level percentiles</dt>
        <dd>A gage's newest daily mean flow, or a well's latest water level, compared with the same calendar day in past
          years, from USGS statistics. A single latest reading of flow is never ranked, because the statistics are made
          from daily means. For observation wells, a low percentile means the water is deeper than usual; wells with fewer than 10 years
          of daily records have no percentile.
          ${percentileTableHtml()}</dd>

        <dt>7Q10 low flow</dt>
        <dd>The lowest average flow over 7 days in a row that is expected about once every 10 years. Permit writers and
          water planners use it as a stream's dry-year flow. This site works it out from each gage's own daily flows, as
          approved by USGS, and gives the years of record behind it; Streamflow and the Site survey use the same number.
          On a river controlled by large dams, only the years since the dams were in use count. A gage with fewer than 10
          complete years of record has no such value: it shows the one USGS publishes in GageStats, named as such, or
          reads "not available". For Missouri gages the GageStats number is a regional estimate, worked out from the land
          that drains to the gage and not from its flows, and it can be several times the value from the record. Where no gage
          can stand for a survey's site, the survey asks USGS StreamStats for an estimate.</dd>

        <dt>Private well use (site survey)</dt>
        <dd>People within the search radius (2020 Census blocks whose Census interior point is inside it), minus the people in
          blocks inside a mapped community water system service area, times 100 gallons per person per day. Service
          area boundaries are mostly EPA estimates, so this is a rough estimate.</dd>

        <dt>Not available</dt>
        <dd>A value the source did not publish, or that could not be retrieved. It is never shown as zero.</dd>
      </dl>`),

    section("missing", "Not included yet", `
      <ul>
        <li>Registered major water users: not in public data.</li>
      </ul>
      <p>Never shown: owner names and addresses, business names, site addresses, driller names, and the locations of
        intakes, treatment plants and tanks. Outside the drawdown tool, public water supply wells are counted by county
        only; the drawdown tool (and the survey's drawdown section, which uses it) draws public water supply
        wells only where the Missouri Department of Natural Resources already publishes their locations.</p>`),

    section("access", "Accessibility", `
      <p>This site is built to meet the Web Content Accessibility Guidelines (WCAG) 2.2 Level AA, plus WCAG 2.1
        criterion 4.1.1.</p>
      <ul>
        <li>Everything works with a keyboard. The tabs are ordinary links, and the browser's Back and Forward buttons
          move between them.</li>
        <li>A map is never the only way to see something: each map has a table with the same records, and every map
          action in the Site survey has a form field or button that does the same thing.</li>
        <li>Map symbols differ by shape or hatching as well as color.</li>
        <li>Text and controls are designed to meet WCAG contrast minimums, and motion is turned off when your device asks for reduced
          motion.</li>
        <li>Every change to the site is tested automatically (axe-core) at desktop and phone widths, and a keyboard-only
          test runs a full site survey. Automated tests cannot find every problem, so testing by people continues.</li>
      </ul>
      <p>If something on this site does not work for you, please contact the Missouri Department of Natural Resources
        Water Resources Center.</p>
      <p id="about-issues" hidden></p>`),
  ].join("");

  /* The page's frame, drawn at once: the head, the draft notice, the body
     with the opening paragraph (the rest arrives with the list of data
     sources) and the rail with the plates. */
  function frame(container) {
    container.innerHTML = `
      <div class="at-plate about">
        <div data-about-slot="head"></div>
        ${draftNotice(draftText("SITE"), "about-draft")}
        <div class="at-body about-body">
          <div class="about-main" id="about-body">
            ${section("what", "What the hub is", LEAD)}
            <p class="about-loading">Loading the list of data sources...</p>
          </div>
          <div class="at-rail about-rail">${platesHtml()}</div>
        </div>
      </div>`;
    // The refresh line at the right of the head: a gray bar until manifest.json answers.
    const refresh = atlas.el("p", { class: "about-refresh" }, "Daily data refreshed ", atlas.el("span", { class: "at-skeleton", style: "width:9.5em" }), ".");
    const head = atlas.plateHead({
      no: null, id: "about", title: "About the Missouri Water Data Hub", dataDate: false, dateLabel: false,
      sentence: "What this atlas shows, where its numbers come from, how they are worked out, and what is not included yet.",
      meta: refresh,
    });
    container.querySelector('[data-about-slot="head"]').replaceWith(head);
    return refresh;
  }

  /* The last refresh as a day in Missouri ("December 30, 2026"), or "not available". */
  function fillRefresh(line, manifest) {
    const when = new Date((manifest && manifest.refreshed_utc) || "");
    if (Number.isNaN(when.getTime())) { line.replaceChildren(`Data refresh date ${NA}.`); return; }
    const iso = when.toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
    line.replaceChildren("Daily data refreshed ", atlas.el("time", { datetime: iso }, atlas.longDate(iso) || iso), ".");
  }

  /* The repository's GitHub Issues page, from config.json's "repository"
     ("owner/name"), or null if it is missing or not in that form. */
  function issuesUrl(config) {
    const repository = config && typeof config.repository === "string" ? config.repository.trim() : "";
    return /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(repository) ? `https://github.com/${repository}/issues` : null;
  }

  /* The offline download package on the repository's "offline-latest"
     release, or null without a usable "repository" in config.json. */
  function downloadUrl(config) {
    const issues = issuesUrl(config);
    return issues ? issues.replace(/\/issues$/, `/releases/download/offline-latest/${OFFLINE_ZIP}`) : null;
  }

  /* Fill in the two links built from config.json: "Download for offline
     use" and "Report a problem". Posting an issue needs a free GitHub
     account, which the line says, so nobody is surprised by a sign-in page. */
  function showConfigLinks(body) {
    fetch("config.json")
      .then((response) => (response.ok ? response.json() : null))
      .catch(() => null)
      .then((config) => {
        const download = body.querySelector("#about-download");
        const zipUrl = downloadUrl(config);
        download.innerHTML = zipUrl
          ? `<strong>For a computer with no internet connection:</strong>
             <a href="${escapeHtml(zipUrl)}">Download for offline use</a> (a zip file, ${OFFLINE_ZIP_SIZE}): a complete
             copy of every tab except Drawdown, with the background map. Unzip it, then double-click <strong>Start Water Data
             Hub.bat</strong> (Windows) or run <strong>start.sh</strong> (Mac or Linux); the hub opens in your web browser
             and runs only on your computer. Its data are as of the day you download it; download it again for newer data.
             The file is replaced with a new copy each time the data on this site are updated. Drawdown
             is left out because it needs an internet connection.`
          : "";
        download.hidden = !zipUrl;

        const issues = body.querySelector("#about-issues");
        const url = issuesUrl(config);
        issues.innerHTML = url
          ? `<a href="${escapeHtml(url)}">Report a problem or an accessibility barrier</a> on the site's GitHub Issues page
             (posting needs a free GitHub account; please do not include personal information).`
          : "";
        issues.hidden = !url;
      });
  }

  Hub.views.about = {
    id: "about",
    label: "About",
    mount(container) {
      const refresh = frame(container);
      const body = container.querySelector("#about-body");
      window.HubScrollBoxes.watch(container);
      // The shell has usually fetched manifest.json already (for the header),
      // so this is normally immediate.
      return Hub.file("manifest.json")
        .then((manifest) => {
          fillRefresh(refresh, manifest);
          return sourcesHtml(manifest);
        })
        .catch(() => {
          fillRefresh(refresh, null);
          return '<p class="about-empty">The list of data sources is not available right now.</p>';
        })
        .then((sourcesBlock) => {
          body.innerHTML = bodyHtml(sourcesBlock);
          showConfigLinks(body);
        });
    },
    update() {},
    shown() {},
  };
})();
