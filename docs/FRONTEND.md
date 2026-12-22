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
    js/data.js, js/engine.js, js/render.js      Site survey helpers
    js/survey.js                                Hub.views.survey
    js/views/about.js                           Hub.views.about

Styles: `css/style.css` (tokens, header and tab bar, forms, tables, Site
survey, About, printable report), `css/overview.css` (the Overview's plate)
and `css/views.css` (the data tabs, and the parts of the Site survey, About
and printable report drawn the same way: the tab head, the map frame, the
map key, ruled tables and source lists). `report.html` is the printable
site report; it loads style.css and views.css, and its "Back" link opens
`index.html#/survey`.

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
  (the year only when it is not this year) and keeps a fixed size, and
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

Each finished survey is kept in session storage (`wdh-last-report`, this
browser tab only) for the printable report. When the Site survey tab is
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

## Automated checks (.github/a11y/)

- `scan.mjs`: axe-core (WCAG 2.2 AA plus 4.1.1) on every tab in the tab
  bar and every other page, at 1280 px and 390 px; then the Site survey
  after the sample survey, and the printable report. A tab other than Site
  survey that downloads Pyodide or the Python files fails the scan.
- `keyboard.mjs`: with the keyboard only, tabs through the tab bar, opens
  Site survey with Enter, runs the sample survey, reaches and opens the
  printable report link.
