/*
  The About tab: what the hub is, how it works, every data source with its
  dates, how the numbers are worked out, what is not included yet, and the
  accessibility statement.

  The data source table is built from data/manifest.json, which the nightly
  job writes, so it always lists the sources and dates the site is using.
  The "Report a problem" link and the "Download for offline use" link are
  built from config.json's "repository" (owner/name), so they follow the
  repository if it moves to another GitHub organization.
*/
"use strict";

(function () {
  const NA = "not available";

  // Public services the visitor's browser asks during a site survey (see data.js).
  const LIVE_SERVICES = [
    ["Network-Linked Data Index (NLDI)", "U.S. Geological Survey", "The river upstream and downstream of the site, and the USGS sites along it"],
    ["National Water Prediction Service", "NOAA", "Modeled flow now at the site's river reach (National Water Model)"],
    ["Water Data API", "U.S. Geological Survey", "The latest flow reading at the streamgages on the traced river"],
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
    const cls = [numeric ? "num" : "", date && !missing ? "nowrap" : "", missing ? "na" : ""].filter(Boolean).join(" ");
    const tag = header ? 'th scope="row"' : "td";
    return `<${tag}${cls ? ` class="${cls}"` : ""}>${escapeHtml(missing ? missingText : value)}</${header ? "th" : "td"}>`;
  }

  /* A table that scrolls sideways on narrow screens (and can be scrolled with the keyboard). */
  function tableBlock(caption, headers, rows) {
    const head = headers.map(([label, numeric]) => `<th scope="col"${numeric ? ' class="num"' : ""}>${escapeHtml(label)}</th>`).join("");
    return `<div class="table-wrap" role="region" aria-label="${escapeHtml(caption)}" tabindex="0">
      <table><caption>${escapeHtml(caption)}</caption>
      <thead><tr>${head}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
  }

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
      ${cell(refreshText(d.refresh_days))}
    </tr>`);
    return `
      <p>The last nightly refresh finished ${escapeHtml(refreshed)}. <strong>Date of data</strong> is the date the data
        describe, where the source publishes one; where it does not, the numbers from that source carry the day they
        were <strong>downloaded</strong>, when this site last saved a copy.</p>
      ${rows.length ? tableBlock("Data saved on this site", [["Data"], ["Publisher"], ["Date of data"], ["Downloaded"], ["Records", true], ["Checked for updates"]], rows)
        : '<p class="table-empty">The list of data sources is not available right now.</p>'}`;
  }

  /* The table of public services the site survey asks live, and what each is used for. */
  function liveServicesHtml() {
    const rows = LIVE_SERVICES.map(([name, publisher, use]) => `<tr>${cell(name, { header: true })}${cell(publisher)}${cell(use)}</tr>`);
    return tableBlock("Asked live during a site survey", [["Service"], ["Publisher"], ["Used for"]], rows);
  }

  /* The table of percentile classes and the percentiles each covers. */
  function percentileTableHtml() {
    const rows = PERCENTILE_CLASSES.map(([name, range]) => `<tr>${cell(name, { header: true })}${cell(range)}</tr>`);
    return tableBlock("Percentile classes", [["Class"], ["Percentile"]], rows);
  }

  // ---- The tab's contents -----------------------------------------------------------------

  /* The panel's opening paragraph, kept when the rest of the panel arrives. */
  const LEAD = `<p class="lead">The hub brings public data on Missouri's lakes, streams, groundwater and drought together in
        one place, with a site survey that gathers the public facts bearing on the questions in § 640.406 RSMo (the
        Water Preservation Act, 2025) for a point and a scenario. The survey never decides a permit. The hub is a
        Missouri Department of Natural Resources Water Resources Center public-data pilot.</p>`;

  /* The tab's head (the same as every tab's: title, serif subtitle with
     the date of the data, navy rule), drawn at once. */
  const HEAD = () => `
    ${Hub.ui.headHtml({
      id: "about",
      title: "About the Missouri Water Data Hub",
      subtitle: "Where the numbers on this site come from, how they are worked out, and what is not included; data refreshed",
    })}
    <div class="panel prose" id="about-body">
      ${LEAD}
      <p class="empty-state">Loading the list of data sources...</p>
    </div>`;

  /* The panel's contents, drawn in one step once the list of data sources
     is known (sourcesBlock), so nothing below the list moves down when it
     arrives. */
  const bodyHtml = (sourcesBlock) => `
      ${LEAD}
      <h3>How it works</h3>
      <ul>
        <li>The hub is a static website on GitHub Pages. There is no application server, no database and no sign-in.</li>
        <li>Every night a scheduled job downloads each public data source that is due, checks it (record counts, fields
          and dates) and saves it as files on this site. If a check fails, the site keeps the last good data.</li>
        <li>The tabs read those saved files. Every number shows the date of its data.</li>
        <li>The Site survey runs its analysis as Python inside your browser, using Pyodide. Python is downloaded only
          when you open the Site survey tab. During a survey your browser asks three public services directly for the
          river trace and current flows; only the main withdrawal point's location is sent to them.</li>
        <li>If a source does not answer, that part reads "not available" and everything else still works.</li>
        <li>The hub can also be installed as an app, or downloaded for use with no connection (see below).</li>
      </ul>

      <h3>The Site survey and § 640.406 RSMo</h3>
      <p>The Site survey gathers public facts that bear on the questions in
        <a href="https://revisor.mo.gov/main/OneSection.aspx?section=640.406">§ 640.406 RSMo</a> (the Water
        Preservation Act, 2025) for a scenario someone describes: one to five withdrawal points, an end use, an amount
        to compare, the months of use, and the source and transport as described. It never decides a permit, and it
        does not rate the scenario, any water user or any item of the statute.</p>
      <ul>
        <li>The report is arranged by review question: the scenario and Missouri's state line (with the 30-mile band
          on each side), the river and its flows, groundwater and wells by distance, an optional drawdown screening,
          drought (the weekly Drought Monitor and the governor's drought orders, as separate facts), existing uses,
          and an evidence board that files each fact under the part of § 640.406 it bears on, with the statute's words
          quoted exactly.</li>
        <li>Items that turn on information only an applicant or staff would have say "Not in public data: applicant or
          staff"; items for staff and the commission say "Staff determination".</li>
        <li>The drawdown screening is off unless chosen. It uses assumed aquifer values and is labeled "Screening
          estimate with assumed aquifer values; not a finding".</li>
        <li><strong>Saved surveys.</strong> "Save this survey to a file" downloads a small file with the scenario as
          entered, the date of each data file and the key facts. "Open a saved survey file" puts the scenario back,
          runs it again on today's data and shows "What changed since this survey was saved". Recent surveys are kept
          in this browser. Nothing leaves your device.</li>
      </ul>

      <h3>Use the hub as an app, or offline</h3>
      <p>The hub can be installed as an app on a computer or a phone. The app opens in its own window and also works
        without a connection: it shows the data it last downloaded, and the line at the top right then reads
        "Offline: data as of" and the date.</p>
      <ul>
        <li><strong>Microsoft Edge</strong> on a computer: select the <strong>App available</strong> icon at the right
          of the address bar, or open <strong>Settings and more</strong> (the three dots), then <strong>Apps</strong>,
          then <strong>Install this site as an app</strong>.</li>
        <li><strong>Google Chrome</strong> on a computer: select the install icon at the right of the address bar.</li>
        <li>In either browser, when it offers to install the hub, an <strong>Install app</strong> button also appears
          at the right of the tab bar (in windows wider than 900 pixels).</li>
        <li><strong>iPhone or iPad</strong> (Safari): select <strong>Share</strong>, then <strong>Add to Home
          Screen</strong>.</li>
        <li><strong>Android phone</strong> (Chrome): open the menu (the three dots), then <strong>Add to Home
          screen</strong> or <strong>Install app</strong>.</li>
      </ul>
      <p>Offline, every data tab works with the data from the last time the hub was opened online, and so do the
        charts that were opened then. The background map shows only the areas already viewed; elsewhere the data sit on
        a plain background. The Site survey works offline after it has been used once online (that saves Python, about
        13 MB, on the computer); offline, its river trace and current flows read "not available". Everything is kept
        in the browser on your own computer or phone; nothing is sent anywhere.</p>
      <p id="about-download" hidden></p>

      <h3>Data sources and dates</h3>
      <div id="about-sources">${sourcesBlock}</div>
      ${liveServicesHtml()}
      <p>Background map: streets, places, rivers and lakes from OpenStreetMap contributors, packaged by Protomaps and
        rebuilt monthly when the site is published.</p>

      <h3>Methods and definitions</h3>
      <dl class="definitions">
        <dt>Percent full (one lake)</dt>
        <dd>The lake's conservation storage divided by the capacity of its conservation pool, as a percent.</dd>

        <dt>Percent full (a group of lakes)</dt>
        <dd>A ratio of sums: the conservation storage of the group's lakes with a current reading, added together,
          divided by their conservation capacities added together. Large lakes count in proportion to their size; it
          is not an average of each lake's percent. Each group says how many of its lakes were counted.</dd>

        <dt>Looking back</dt>
        <dd>1 week, 1 month, 3 months, 6 months and 1 year ago mean 7, 30, 91, 182 and 365 days back. Each value is
          the reading nearest that date, within 3 days; otherwise it reads "not available".</dd>

        <dt>In Missouri, and in and near Missouri</dt>
        <dd>Streamgages, observation wells, dams and power plants are downloaded for a rectangle around Missouri, so a
          river traced across the state line still finds them; the rectangle reaches up to about 150 miles past the line
          in places. Every statewide headline counts only the records inside the state line. The maps and tables also show the records in neighboring states, and say how many there are. A lake
          counts as in Missouri when its dam is: Bull Shoals and Norfork, whose dams are in Arkansas, are shown with the
          Corps lakes in and near Missouri but not in the total for lakes in Missouri.</dd>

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

        <dt>Flow and water level percentiles</dt>
        <dd>The latest reading compared with readings on the same calendar day in past years, from USGS statistics.
          For observation wells, a low percentile means the water is deeper than usual; wells with fewer than 10 years
          of daily records have no percentile.
          ${percentileTableHtml()}</dd>

        <dt>7Q10 low flow</dt>
        <dd>The lowest average flow over 7 days in a row that is expected about once every 10 years. Permit writers and
          water planners use it as a stream's dry-year flow. Values come from USGS published statistics (GageStats, part
          of StreamStats) and appear for a gage once USGS publishes one; until then the gage's 7Q10 reads "not
          available". Where a gage on the traced river has a 7Q10, the site survey also shows the amount to compare as
          a percent of it.</dd>

        <dt>Private well use (site survey)</dt>
        <dd>People within the search radius (2020 Census blocks whose Census interior point is inside it), minus the people in
          blocks inside a mapped community water system service area, times 100 gallons per person per day. Service
          area boundaries are mostly EPA estimates, so this is a rough estimate.</dd>

        <dt>Not available</dt>
        <dd>A value the source did not publish, or that could not be retrieved. It is never shown as zero.</dd>
      </dl>

      <h3>Not included yet</h3>
      <ul>
        <li>Registered major water users: not in public data.</li>
        <li>StreamStats low-flow estimates for streams without a gage: not yet connected. The site survey reads "not
          available" for them.</li>
      </ul>
      <p>Never shown: owner names and addresses, business names, site addresses, driller names, and the locations of
        public water supply wells, intakes, treatment plants and tanks. Public supply wells are counted by county only.</p>

      <h3>Accessibility</h3>
      <p>This site is built to meet the Web Content Accessibility Guidelines (WCAG) 2.2 Level AA, plus WCAG 2.1
        criterion 4.1.1.</p>
      <ul>
        <li>Everything works with a keyboard. The tabs are ordinary links, and the browser's Back and Forward buttons
          move between them.</li>
        <li>A map is never the only way to see something: each map has a table with the same records, and every map
          action in the Site survey has a form field or button that does the same thing.</li>
        <li>Map symbols differ by shape as well as color.</li>
        <li>Text and controls are designed to meet WCAG contrast minimums, and motion is turned off when your device asks for reduced
          motion.</li>
        <li>Every change to the site is tested automatically (axe-core) at desktop and phone widths, and a keyboard-only
          test runs a full site survey. Automated tests cannot find every problem, so testing by people continues.</li>
      </ul>
      <p>If something on this site does not work for you, please contact the Missouri Department of Natural Resources
        Water Resources Center.</p>
      <p id="about-issues" hidden></p>`;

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
             copy of the hub, with the background map. Unzip it, then double-click <strong>Start Water Data Hub.bat</strong>
             (Windows) or run <strong>start.sh</strong> (Mac or Linux); the hub opens in your web browser and runs only on
             your computer. Its data are as of the day you download it; download it again for newer data. The file is
             replaced with a new copy every night.`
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
      container.innerHTML = HEAD();
      const body = container.querySelector("#about-body");
      // The shell has usually fetched manifest.json already (for the header),
      // so this is normally immediate.
      return Hub.file("manifest.json")
        .then((manifest) => {
          // The subtitle's date: the last refresh, as a day in Missouri.
          const when = new Date((manifest && manifest.refreshed_utc) || "");
          Hub.ui.fillHeadDate(container, "about", Number.isNaN(when.getTime()) ? null
            : when.toLocaleDateString("en-CA", { timeZone: "America/Chicago" }));
          return sourcesHtml(manifest);
        })
        .catch(() => {
          Hub.ui.fillHeadDate(container, "about", null);
          return '<p class="table-empty">The list of data sources is not available right now.</p>';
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
