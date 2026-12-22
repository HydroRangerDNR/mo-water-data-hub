# How the web app is put together

One page (`site/index.html`) with tabs. Each tab is a "view". The address
after `#` picks the view and its settings, so every view can be bookmarked
and the browser Back button works, for example `#/lakes?id=HAST`.

Tabs, in order: Overview (`#/overview`, the default), Lakes (`#/lakes`),
Lake groups (`#/groups`), Streamflow (`#/streamflow`), Groundwater
(`#/groundwater`), Drought (`#/drought`), Site survey (`#/survey`, the
geoprocessing tool), About (`#/about`).

The tab list is written once, as the links in the tab bar of `index.html`
(`<nav aria-label="Hub sections">`). The shell and the automated checks
read it from there. To add a tab: add its link there and its script tag
below, and write its view file.

## Files and script order (site/index.html)

    vendor/leaflet, vendor/protomaps-leaflet   map libraries
    js/basemap.js, js/format.js, js/mapview.js shared helpers
    js/shell.js                                 window.Hub and the router
    js/components.js                            window.HubUI (Hub.ui)
    js/views/overview.js ... drought.js         the data tabs
    js/data.js, js/engine.js                    Site survey: data and the Python engine
    js/graphics.js, js/reviews.js               report graphics, saved surveys (need format.js)
    js/render.js                                the report by review question (HTML)
    js/survey.js                                Hub.views.survey
    js/views/about.js                           Hub.views.about
    js/installable.js                           offline use and the Install app button

Also in the site's top folder: `manifest.webmanifest` (installing the hub
as an app), `sw.js` (the service worker: offline use) and `icons/` (the
app icons). See "Installing and offline use" below.

Styles: `css/style.css` (tokens, header and tab bar, forms, tables, Site
survey, About, printable report), `css/report-graphics.css` (the report
graphics and saved surveys, classes `hg-`), `css/overview.css` (the Overview's plate)
and `css/views.css` (the data tabs, and the parts of the Site survey, About
and printable report drawn the same way: the tab head, the map frame, the
map key, ruled tables and source lists). `report.html` is the printable
site survey report (a cover with the scenario, the map and the facts at a
glance; then the report by review question, one group per page on paper;
then method notes and limits). It loads style.css, views.css and
report-graphics.css, calls `HubGraphics.layoutForPrint()` before printing,
and its "Back" link opens `index.html#/survey`.

Shared look across tabs (DESIGN.md, "The State Water Atlas"):
- Every tab opens with the same head (`HubUI.headHtml`): the title (`<h2>`,
  1.5rem), a serif italic subtitle saying what the tab shows and ending
  with the date of its data in navy (`HubUI.fillHeadDate`, "December 22,
  2026"), and a 2 px navy rule. The Overview's plate head is the model.
  Panel titles are `<h3>` (1rem, `.hub-panel-title`) on every tab.
- Every map sits in the plate frame (`.hub-mapframe`: two navy lines with
  the degrees of latitude and longitude between them, drawn by
  `HubUI.frameTicks`; no band on phones), with Missouri's state line and
  the neighboring states faded (`HubUI.drawStateLine`), and beside it the
  map key that counts (`HubUI.mapKey`, the Overview's "Explanation" key:
  symbol, class and range, count in bold navy, total under a navy rule,
  dated note). On the data tabs the key's classes count records in
  Missouri; its last row counts the records the map shows in other states.
  The counts follow the filters. The Site survey and the printable report
  use the same key form (`surveyKeyHtml` in `js/render.js`).
- A chosen record is gold: a gold disc behind its map symbol
  (`.hub-symbol--chosen`) and a Gold Wash row in the table. Gold is used for
  nothing else on these tabs.
- The data tabs are map first, like the Overview (`HubUI.explorer`). Under
  the head, the hero row: the framed map takes about 70% of the width and
  fills the window below the head (all of Missouri is in the first screen
  at 1280 by 800 and up; the height is `--hub-hero-height` in views.css).
  Beside it, a column holds, in order, the headline (sentence and a few
  numbers), compact filters, the map key and the chosen record's details;
  the column scrolls on its own when it is longer than the map, and
  choosing a record scrolls the column (not the page) to its details.
  Under the hero row: the full row of numbers (latest back to a year ago),
  the table, any extra panel (the drought chart), then notes and sources.
  At 900 px and below the hero row stacks (map, then the column); on
  phones the filters fold behind a "Show filters" button. The Site survey
  uses the same hero row with its column at the left (form, findings, map
  key), so the form comes before the map for keyboard users; on narrow
  screens the order is form, map, findings, key.
- Data-tab maps draw town and lake names above the data symbols
  (`basemapLabelsAbove: true`, passed to `Hub.makeMap`), as the Overview does.
- Colors come only from the tokens in style.css. Where code needs a color
  as a value (Leaflet shapes), it reads the token with `HubUI.token("navy")`.
- Survey, About and printable report tables sit in a `.table-wrap` and are
  drawn like the data tabs' `.hub-table` (style.css copies the look; it does
  not change views.css). Dates in tables read "Dec 15, 2026", IDs and dates
  stay on one line, and negative numbers use a true minus sign (−). The CSV
  download keeps YYYY-MM-DD dates and a plain minus so spreadsheets read
  them back as dates and numbers (`formatCell(key, value, true)`).
- The header's refresh line reads "Data refreshed Dec 21, 5:56 PM Central"
  (the year only when it is not this year), or "Offline: data as of Dec 21,
  5:56 PM Central" when the data came from a saved copy or the connection is
  lost (see "Installing and offline use"). It keeps a fixed size, and
  `<main>` is at least the window's height below the header, so the footer
  starts below the fold. Neither moves while a tab draws (no layout shift).

## The shared `Hub` object (site/js/shell.js)

    window.Hub = {
      views: {},                 // each view file adds itself: Hub.views.lakes = { ... }
      file(name),                // Promise of a site/data file as JSON (cached for the visit)
      go(route, params),         // open a view, e.g. Hub.go("lakes", { id: "HAST" })
      makeMap(element, options), // a Leaflet map with the basemap (makeMap in site/js/mapview.js)
      ui,                        // shared building blocks (window.HubUI, site/js/components.js)
      announce(text),            // a polite screen-reader message
    };

`Hub.go` adds a step to the browser history. To change only the address
of the open tab (no history step, no update call), use
`history.replaceState`. A failed `Hub.file` download is not kept, so the
next call tries again. `data/manifest.json` is fetched fresh (no browser
cache) on each page load for the "Data refreshed" line in the header.

## A view (site/js/views/<name>.js)

    Hub.views.lakes = {
      id: "lakes",
      label: "Lakes",                 // tab text
      mount(container, params) {},    // first visit: build the view inside container
      update(params) {},              // later visits or a new #/lakes?... address
      shown() {},                     // the tab became visible (resize maps here)
    };

What the shell does:
- Creates one `<section id="view-<id>" class="view">` inside `<main>` the
  first time a tab opens, shows it, then calls `mount(section, params)`.
  The section is visible during `mount`, so maps get their real size.
  `mount` may return a promise; `shown()` is called after it settles.
- Hides the other tabs' sections (their contents stay).
- On later visits, and when the address changes while the tab is open,
  calls `update(params)`. `shown()` is called whenever the tab becomes
  visible again.
- Marks the open tab link with `aria-current="page"` and sets the browser
  title to "<label>: Missouri Water Data Hub (...)".
- When the tab changes (not on the first page load), scrolls to the top and
  moves focus to the view's first heading, adding `tabindex="-1"` if it is
  missing. The section is labelled by that heading. So each view should
  start with one `<h2>`, with `<h3>` and below inside it.
- If the view file is missing, or `mount` throws or rejects, the tab shows
  "This section could not load" and the other tabs keep working. Errors
  from `update` and `shown` are logged and do not stop the shell.
- Unknown addresses open the Overview. In-page links such as `href="#main"`
  move focus to their target and do not change the tab or the address.
- Adds `<span id="app-ready">` once the first tab has been drawn (the
  accessibility checks wait for it).

The Site survey tab starts the Python engine (Pyodide, about 13 MB) with
`engine.load()` the first time it opens; no other tab downloads it. Its
address can carry a site to fill in: `#/survey?lat=39.13274&lon=-94.43694`
(the survey still runs only when the visitor chooses "Run site survey").
`engine.js` loads every module in `analysis/` (`PYTHON_FILES`; an offline
test checks none is missing) and offers `filesNeeded` (the scenario is the
5th argument), `historyFilesNeeded` (after the river trace; those files are
downloaded before `runQuery`), `runQuery`, `buildPackage`, `readPackage`
and `diff` (docs/SURVEY_CONTRACT.md).

The Site survey says what it is for: it gathers public facts that bear on
the questions in § 640.406 RSMo (the Water Preservation Act, 2025) and never
decides a permit (the tab's head, the report's lead line, the printed
report's cover and its "What this report is" box).

**Describe the scenario** (the form, in fieldsets): the main withdrawal
point (typed, "Place on map" or "Use map center"; the sample site link
fills the Sugar Creek defaults), "Add another withdrawal point" (up to 4;
each row has its latitude, longitude, "Place on map" and "Remove"; focus
moves to the new row's latitude, and after Remove to the next row or the Add
button), the end use (typed or placed; may be outside Missouri; "Clear end
use") and its description, "Amount to compare" (gallons per day) and an
optional peak rate (gallons per minute), months of use (12 checkboxes, all
by default), source and transport "as described", the search radius and
river trace, and the opt-in "Include screening estimate of well drawdown
(assumed aquifer values)". Every map action has a typed way. A problem is
written under "Run site survey" (`role="alert"`), the field is marked
`aria-invalid` and focused; the engine's own problems ("Withdrawal 2 must
be inside Missouri.") are shown the same way. Before a survey runs, the
points typed or placed are drawn on the map.

The map also draws the other withdrawal points (numbered red squares), the
end use (dashed red ring) with a dotted red line from the main point, and
the band 30 miles wide on each side of the state line (`drawBorderBand` in
`mapview.js`: circles of 30 miles along the detailed state line joined into
one pale navy shape). It zooms to fit every point, so an end use outside
Missouri is in view. The key lists each of these.

**The report, by review question** (`surveyReportNode` in `render.js`,
shared by the tab and `report.html`): Scenario and border (border ruler,
scenario, county facts, .2(1) and .3 quoted), River and flow (river profile,
flow context, gages, model, lakes), Groundwater and wells (observation
wells, wells by band, nearest of each type, private well estimate),
Drawdown screening (only when turned on, labeled; plan, cross-section,
per-well table), Drought (Drought Monitor and the governor's orders as
separate facts, .12 quoted), Existing uses, Evidence board (all cards; each
fact links to its section), Everything found, and Sources and data dates
(every source once, and every data file's date). Each graphic carries its
own table, so the engine's table with the same rows is left out on screen
and paper (`SCREEN_SKIP`); the CSV keeps every table. A statute quote in a
section's notes is set as a quotation with a link to the Revisor's page.

**Saved surveys** (`HubReviews.panel`, under the hero row): "Save this
survey to a file" (the engine's package, stamped with the time saved and the
app version read from `sw.js`), "Open a saved survey file" and "Recent
surveys on this device" (Open, Delete). Opening one puts its scenario in
the form, runs it again on today's data and shows "What changed since this
survey was saved" (`HubReviews.renderDiff`, with the fact ids in plain words)
at the top of the report, on screen and in the printable report. Nothing
leaves the device.

Each finished survey is kept in session storage (`wdh-last-report`, this
browser tab only) for the printable report, with the scenario as entered
(`entered`), the saved-survey package (`package`) and any comparison
(`compare`). When the Site survey tab is
built and that copy exists (for example after "Back to the site survey" on
`report.html`, or a reload), the tab shows it again: map, findings and
full report, with the form filled in with its settings. Python is then not
started until the visitor runs a new survey.

Site survey map symbols (`SHAPES` and `LEGEND_ITEMS` in `js/mapview.js`,
which draw both the map and its legend): streamgage = square with a wave,
dam = a dam's cross-section (trapezoid), power plant = hexagon with a
lightning bolt, observation well = ring with a center dot, site = red ring.
The data tabs use circles, triangles, a diamond, arrows and a rounded bar
for readings (`SHAPES` in `js/components.js`), so no shape means two things
on the site. Keep the two lists apart when adding a symbol.

Site survey lake values (`analysis/report.py`, `lakes_near`): a lake's name,
percent full, reading date and feet above the top of the conservation pool
come from `lakes.geojson`, the Lakes tab's file, so the two always agree.
Releases come from `corps_reservoirs.json`, matched to a lake by location
(within `LAKE_MATCH_MILES`), which also supplies Corps lakes in neighboring
states and the Missouri River system release at Gavins Point Dam. The
7Q10 columns of the gage table are left out, with a one-line reason, when
no gage in it has a 7Q10.

The About tab's "Report a problem or an accessibility barrier" link goes to
the GitHub Issues page of `repository` in `site/config.json`, so it follows
the repository if it moves to another organization.

Rules for every view: a map is never the only way to see something (each
map has a table with the same records), missing values read "not
available", and every number shows its source date. Where a source
publishes no date for its data, the date shown is the day it was
downloaded, and the words say so ("source publishes no data date;
downloaded Dec 21, 2026").

Statewide headlines count only records inside Missouri (`in_missouri`
true; `HubUI.inMissouri`), on every tab: the Lakes headline uses the
`missouri_only` group ("Lakes in Missouri"), Streamflow and Groundwater
count gages and wells inside the state line. The maps and tables still
show the records in neighboring states (the data are downloaded for a
rectangle around Missouri), and the words say "in and near Missouri"
for them. Counts of counties include the City of St. Louis and say so
("114 counties and the City of St. Louis", `HubUI.countiesText`).

## Report graphics and saved surveys (js/graphics.js, js/reviews.js)

`js/graphics.js` (`window.HubGraphics`) draws the Site survey's report
graphics by hand as SVG (no library) from the `graphics` object of a survey
result (the engine's contract: one block per graphic, each with `source`,
`as_of` and `note`). Each function returns a DOM node to place on the page:

    borderRuler(result.graphics.border)        distances to Missouri's line, 30-mile band
    riverProfile(result.graphics.profile)      the river strip by river mile
    flowContext(result.graphics.flow)          daily flow over each month's usual range
    wellsByBand(result.graphics.wells_bands)   well records by distance band and type
    drawdownPlan(result.graphics.drawdown)     rings of equal estimated drop (concept B)
    drawdownSection(result.graphics.drawdown)  cross-section (concept C)
    drawdownTable(result.graphics.drawdown)    every nearby well's estimated drop
    evidenceBoard(result.graphics.evidence, { level: 3 })   § 640.406 items, quoted, with facts

- Each graphic is a `div.hg-block` holding a `<figure>` (its `<figcaption>`
  says what is shown, the source and the date; the SVG has `role="img"`,
  is labelled by the caption and described by a summary sentence; a key
  follows) and, after the figure, real tables with every number drawn.
- A missing or empty block gives the graphic's title with "not available"
  and the block's note instead (the drawdown functions do the same when
  `enabled` is false).
- Labels are measured from the fonts before they are placed and take the
  first clear spot (river strip: four label orders are tried and the best
  kept; a label that cannot fit shows its number from the table). Halos are
  separate text copies in the ground's color.
- Drawings redraw to their box's width (phone layouts below 560 px) and at
  680 px before printing (`HubGraphics.layoutForPrint()`; `redrawAll()`
  redraws on screen). The figure stays whole on paper; tables may run on.
- Colors come from the tokens in style.css; styles are in
  `css/report-graphics.css` (classes start with `hg-`). Nothing animates.
- Public supply wells are never drawn as points: drawings drop any well whose
  type or label says public supply; the wells chart shows the county count.
- Drawdown blocks may also carry `river_name`, `river_width_mi` and
  `frame.center` (optional; the river is otherwise "River", 0.1 mi wide,
  and the map centered on the site). Well types come from a well's `type`
  or the words of its `label` (domestic, irrigation, industrial, high yield,
  other).

`js/reviews.js` (`window.HubReviews`) keeps saved surveys, all in the
browser (nothing is sent anywhere):
`saveToFile(pkg)` downloads `water-data-hub-survey-<date>.json`;
`openFromFile(input)` reads a chosen file and rejects anything that is not a
version 1 `mo-water-data-hub-survey` package with a plain message;
`recent.list/add/get/remove/clear` keep up to 20 packages on this device
(IndexedDB, or local storage where IndexedDB is not offered);
`panel({ getPackage, onOpen, level })` is a ready-made panel (save, open a
file, the recent list with Open and Delete, delete all); and
`renderDiff(rows)` draws the table "What changed since this survey was
saved" from the engine's diff rows.

Load order: `js/format.js` before both. When a page loads them, add them
(and `css/report-graphics.css`) to `APP_FILES` in `sw.js`.

## Installing and offline use

The hub is a progressive web app: Edge, Chrome and phones can install it,
and it opens without a connection.

- `manifest.webmanifest`: the app's name ("Missouri Water Data Hub", short
  name "Water Data Hub"), start address and scope (`./`, relative, so it
  follows the site if it moves), `standalone` window, navy theme, and the
  icons in `icons/` (SVG, PNG 192 and 512, and a "maskable" 512 icon whose
  mark sits inside the middle safe zone). Linked from both pages, with an
  `apple-touch-icon` for iPhones and iPads. Icons are drawn by
  `.github/scripts/make_icons.py` from the masthead's Missouri mark.
- `sw.js`: the service worker, registered by `js/installable.js` after the
  page loads. App files (the `APP_FILES` list) are saved at install and
  answered from the saved copy; data files are asked from the internet
  first and saved (the data tabs' files, `DATA_FILES`, at install); Python
  (`vendor/pyodide/`) is saved the first time the Site survey starts it;
  the background map is saved only as the pieces already viewed (never the
  whole file); requests to other websites are left alone. An answer from a
  saved copy because the internet could not be reached carries the header
  `X-Hub-Offline-Copy`, and the shell then writes "Offline: data as of" in
  the header line (also when the browser reports it is offline; screen
  reader users hear the change). Each publish stamps the commit id into
  `APP_VERSION` (`.github/scripts/stamp_service_worker.sh`), which makes
  browsers replace the saved app files. An unpublished copy (`"dev"`) asks
  the server first for its app files too, so local edits show at once.
- The Site survey's newer statewide files (detailed line and counties, flow
  statistics, navigation targets, drought orders) are in `SURVEY_DATA_FILES`
  and are saved at install too. After each survey, `keepForOffline` in
  `survey.js` asks again, through the service worker, for any Python or
  data file the survey used that it has not saved yet (on a first visit the
  service worker starts after the page has loaded), so a survey runs
  offline after one online visit.
- **When adding a page, script, style or font, add it to `APP_FILES` in
  `sw.js`; when a data tab loads a new data file, add it to `DATA_FILES`.**
  `offline/tests/test_app_files.py` fails if one is missing.
- The **Install app** button sits at the right of the tab bar (after the tab
  links, so the keyboard order is skip link, tabs, button). It is hidden
  unless the browser offers installation (`beforeinstallprompt`), in
  windows wider than 900 px (narrower, it would not fit beside the tabs, and
  the browser's own install offer is used), and never on the computer's own
  address (the offline download package). Choosing it opens the browser's
  install question and the button goes away (focus moves to the open tab's
  link). The accessibility scan shows it on purpose so it is tested.
- The **offline download package** (`offline/`) runs the same site from a
  small server on the visitor's own computer. It leaves out `sw.js`; its
  servers mark every answer with `X-Hub-Offline-Copy`, so the header line
  says "Offline: data as of".

## Automated checks (.github/a11y/)

- `scan.mjs`: axe-core (WCAG 2.2 AA plus 4.1.1) on every tab in the tab
  bar and every other page, at 1280 px and 390 px, with the Install app
  button shown; then the Site survey after the sample survey and the
  printable report; the scenario form filled in; the results and the
  printable report with the drawdown screening; and a saved survey opened
  and run again with "What changed". A tab other than Site survey that downloads Pyodide or
  the Python files fails the scan.
- `keyboard.mjs`: with the keyboard only, tabs through the tab bar, opens
  Site survey with Enter, checks the order of the scenario form, fills in a
  whole scenario (main point, an added withdrawal point, an end use, a month
  cleared, the drawdown screening on) and runs it, then reaches and opens
  the printable report link.
- `fixtures/graphics-check.mjs`: the graphics test page
  (`fixtures/graphics-fixture.html` with `graphics-fixture.json`, the memo
  site's numbers) at 1280 px, 390 px and on paper (PDF): axe, no label
  overlapping another label or a symbol or running off its drawing, every
  control reached with Tab, and the saved-surveys panel (save, reopen,
  refuse a wrong file, delete). `scan.mjs` also scans that page.
