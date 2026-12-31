# How the web pages are put together

The hub is set as a State water atlas: numbered plates, each a page of the
atlas. The whole project is a DRAFT (see "Draft notices" below). The look
is described in `DESIGN.md` ("State water atlas"); the parts and their
contracts are below.

## The pages

| Page | What it is |
|---|---|
| `site/index.html` | The hub: the binding (masthead and plate index), then Plates 1 to 7 and About as views of this one page |
| `site/report.html` | The Site survey's printable report |
| `site/packet/packet.html` | The printable review packet of one run, opened as `packet/packet.html#r=<receipt>` |
| `site/drawdown/index.html` | Plate 8, Drawdown: the drawdown tool, its own page and module |
| `site/drawdown/methods.html` | The printable methods page ("Methods and math"), made from `docs/METHODS_DRAWDOWN.md` |

Each page sets its own Content-Security-Policy in a `<meta>` tag. Every full page of the site carries the first-visit agreement
box (see "The agreement box" below).

## The plates

The address after `#` picks the plate and its settings, so every plate can
be bookmarked and the browser Back button works, for example
`#/lakes?id=HAST`. Each plate's title states what it shows and the date of
its data; only the drawdown tool keeps question headlines ("What rock is
600 feet down?").

| Plate | Address | Code | Styles | Title (numbers and date from the data) |
|---|---|---|---|---|
| 1 Overview | `#/overview` (the default) | `js/views/overview.js` | `css/overview.css` | Plate 1. Statewide water conditions, December 29, 2026 |
| 2 Lakes | `#/lakes` | `js/views/lakes.js` | `css/plates/lakes.css` | Plate 2. Lakes in and near Missouri, (data date) |
| 3 Lake groups | `#/groups` | `js/views/groups.js` | `css/plates/groups.css` | Plate 3. Lake groups in and near Missouri, (data date) |
| 4 Streamflow | `#/streamflow` | `js/views/streamflow.js` | `css/plates/streamflow.css` | Plate 4. Streamflow at 487 streamgages, (data date) |
| 5 Groundwater | `#/groundwater` | `js/views/groundwater.js` | `css/plates/groundwater.css` | Plate 5. Groundwater at 427 observation wells, (data date) |
| 6 Drought | `#/drought` | `js/views/drought.js` | `css/plates/drought.css` | Plate 6. Drought in Missouri's counties, (map date) |
| 7 Site survey | `#/survey` | `js/survey.js`, `render.js`, `graphics.js`, `reviews.js`, `survey-drawdown.js`, `survey-packet.js` | `css/survey.css`, `css/report-graphics.css` | Plate 7. Site survey of a point |
| About | `#/about` | `js/views/about.js` | `css/plates/about.css` | About the Missouri Water Data Hub |
| 8 Drawdown | `drawdown/index.html` | `site/drawdown/` (see "Plate 8" below) | `site/drawdown/css/` | The drawdown tool's own screens |

The plate list is written once, as the links of the plate index in
`index.html` (`<nav aria-label="Hub sections">`). The shell reads the views
from the links whose address starts with `#/`; Plate 8's link
(`drawdown/index.html`) is an ordinary link to its own page, never a view,
so it is never marked open on the hub. Plate 8's page shows the same plate
list as a spine linking back to `../index.html#/...`, and the links check
(`scripts/checks/links.py`) fails if the two lists differ in plates, names,
places or order. To add a plate: add its link to the plate index (and to
Plate 8's spine), its script and stylesheet to `index.html`, its view file,
and its files to `APP_FILES` in `sw.js`.

## Files and script order (site/index.html)

    js/draft.js                                 window.HubDraft: the draft sentences (first)
    vendor/leaflet, vendor/protomaps-leaflet   map libraries
    js/basemap.js, js/format.js, js/mapview.js shared helpers
    js/atlas.js                                 window.HubAtlas: the atlas's parts
    js/shell.js                                 window.Hub and the router
    js/components.js                            window.HubUI (Hub.ui)
    js/views/overview.js ... drought.js         Plates 1 to 6
    js/data.js, js/engine.js                    Site survey: data and the Python engine
    js/graphics.js, js/reviews.js               report graphics, saved surveys (need format.js)
    js/render.js                                the report by review question, sections 7.1 to 7.9
    js/survey.js                                Hub.views.survey (Plate 7)
    js/survey-drawdown.js                       section 7.4: window.HubSurveyDrawdown
    js/survey-packet.js                         the survey's review packet: window.HubSurveyPacket
    js/views/about.js                           Hub.views.about
    js/installable.js                           offline use and the Install app button
    js/agreement.js                             the first-visit agreement box (last)

Styles: `css/style.css` (imports `css/atlas/tokens.css` first; header and
forms, tables, Site survey, About and the printable report),
`css/views.css` (the data plates' map frame, map names, keys and ruled
tables), `css/overview.css`, `css/atlas/binding.css`, `css/atlas/plate.css`,
one file per plate in `css/plates/`, `css/report-graphics.css` (classes
`hg-`), `css/survey.css` (Plate 7 and section 7.4) and `css/agreement.css`
(classes `agree-`).

Also in the site's top folder: `manifest.webmanifest` (installing the hub
as an app), `sw.js` (the service worker: offline use) and `icons/` (the
app icons). See "Installing and offline use" below.

## The atlas design system

Every hub plate (1 to 7 and About) is set the same way, from one set of
parts. `report.html` uses the same parts. Plate 8 has its own look (D1's
warm paper) and uses none of them.

- **Tokens** (`css/atlas/tokens.css`): every color, space, type size and
  rule weight of the hub, as CSS custom properties: the endpaper #EEF1F4,
  WDH navy #1E3A62 and gold #F2A900, the red Draft stamp, one spacing scale
  (4, 8, 12, 16, 24, 32 and 48 px) and the four rule weights. No other
  stylesheet adds a color or a size of its own; code that needs a color as
  a value reads the token (`HubUI.token("navy")`).
- **The binding** (`css/atlas/binding.css`, markup in `index.html`, behavior
  in `js/shell.js`): the navy masthead with the Missouri mark, the name with
  its **Draft** stamp and the data refresh line; the plate index (thumb tabs
  1 to 8 and About, then the Install app button when the browser offers
  one); and the colophon at the foot, whose first line is `HubDraft.SITE`.
- **The plate frame** (`css/atlas/plate.css`, `js/atlas.js`): every class
  starts with `at-`. `window.HubAtlas` (documented at the top of
  `js/atlas.js`) draws the parts:
  - `plateHead({ no, title, sentence, dataDate, meta })`: the plate number
    block, the title ("Plate 1. Statewide water conditions, December 29,
    2026"), the editable sentence line and the data date on the right;
    `setDate` fills the date when it arrives.
  - `blank({ id, label, value, options, onChange })`: one underlined choice
    in the sentence, a real drop-down.
  - `figure({ plate, title, caption, body })`: a numbered figure, "Figure
    N.M.", numbered in reading order on each plate (`renumber`, `caption`,
    `figureLabel`).
  - `ruledKey(items, { title, countLabel, total, note, bars })`: a key that
    counts (symbol, words, count), never color alone.
  - `askNext(items)`: the "Ask next" list; each item `{ question, plate,
    href }`.
  - `neatLine(svg, box)` and `graticule(svg, projection, step)`: the neat
    line, degree ticks and engraved crosses of an SVG map.
  - `plateNo`, `dataDate`, `longDate`, `draftTag`, `el`, `svg`: small helpers.
- **Shared building blocks** (`js/components.js`, `window.HubUI`): the
  scales shared by every map, legend and table; `headHtml` and
  `fillHeadDate` (the data plates' atlas head); `mapKey` (the counting map
  key); `frameTicks` (the same neat line and degrees on a Leaflet map);
  `mapLabel` (names set on a map); `table` (sortable, with a CSV download);
  `lineChart` and `bandChart`; `pointLayer`, `areaLayer`; and `explorer`,
  which puts them together for a "map + rail + table" plate.

Rules for every plate: a map is never the only way to see something (each
map has a table with the same records); clicking a symbol chooses it and
never moves or zooms the map; hovering shows its name; missing values read
"not available"; every number shows its source date. Where a source
publishes no date for its data, the date shown is the day it was
downloaded, and the words say so ("source publishes no data date;
downloaded Dec 21, 2026"). Statewide headlines count only records inside
Missouri (`in_missouri` true; `HubUI.inMissouri`); maps and tables still
show records in neighboring states, and the words say "in and near
Missouri" for them. Counts of counties include the City of St. Louis and
say so ("114 counties and the City of St. Louis", `HubUI.countiesText`).
Dates in tables read "Dec 15, 2026" and negative numbers use a true minus
sign; the CSV keeps YYYY-MM-DD dates and a plain minus. Every page is
measured by `scripts/ui_check.py` at 1440x900 and 1280x800: no text under
11 px on screen (9 px on report sheets), nothing clipped, no sideways
scroll.

## The shared `Hub` object (site/js/shell.js)

    window.Hub = {
      views: {},                 // each view file adds itself: Hub.views.lakes = { ... }
      file(name),                // Promise of a site/data file as JSON (cached for the visit)
      go(route, params),         // open a plate, e.g. Hub.go("lakes", { id: "HAST" })
      makeMap(element, options), // a Leaflet map with the basemap (makeMap in site/js/mapview.js)
      ui,                        // shared building blocks (window.HubUI, site/js/components.js)
      announce(text),            // a polite screen-reader message
    };

`Hub.go` adds a step to the browser history. To change only the address
of the open plate (no history step, no update call), use
`history.replaceState`. A failed `Hub.file` download is not kept, so the
next call tries again. `data/manifest.json` is fetched fresh (no browser
cache) on each page load for the "Data refreshed" line in the masthead.

## A view (site/js/views/<name>.js)

    Hub.views.lakes = {
      id: "lakes",
      label: "Lakes",                 // the plate's name in the index
      mount(container, params) {},    // first visit: build the plate inside container
      update(params) {},              // later visits or a new #/lakes?... address
      shown() {},                     // the plate became visible (resize maps here)
    };

What the shell does:
- Creates one `<section id="view-<id>" class="view">` inside `<main>` the
  first time a plate opens, shows it, then calls `mount(section, params)`.
  The section is visible during `mount`, so maps get their real size.
  `mount` may return a promise; `shown()` is called after it settles.
- Hides the other plates' sections (their contents stay).
- On later visits, and when the address changes while the plate is open,
  calls `update(params)`. `shown()` is called whenever the plate becomes
  visible again.
- Marks the open plate's link with `aria-current="page"` and sets the
  browser title to "Plate N, <label>: Missouri Water Data Hub (MoDNR Water
  Resources Center public-data pilot)" (About has no number).
- When the plate changes (not on the first page load), scrolls to the top
  and moves focus to the plate's first heading, adding `tabindex="-1"` if
  it is missing. The plate title (from `HubAtlas.plateHead`) is that
  heading, an `<h2>`; the masthead holds the page's `<h1>`.
- If the view file is missing, or `mount` throws or rejects, the plate shows
  "This section could not load" and the other plates keep working. Errors
  from `update` and `shown` are logged and do not stop the shell.
- Unknown addresses open the Overview. In-page links such as `href="#main"`
  move focus to their target and do not change the plate or the address.
- Writes `HubDraft.SITE` into the colophon.
- Adds `<span id="app-ready">` once the first plate has been drawn (the
  accessibility checks wait for it).

## Plate 7, the Site survey

The Site survey plate starts the Python engine (Pyodide, about 13 MB) with
`engine.load()` the first time it opens; no other plate downloads it. Its
address can carry a site to fill in: `#/survey?lat=39.13274&lon=-94.43694`
(the survey still runs only when the visitor chooses "Run site survey");
`section=7.4` reopens it at section 7.4 (the trip back from Plate 8), and
`run=<receipt>` reopens a saved run (see "Review packet and run receipt").
`engine.js` loads every module in `analysis/` (`PYTHON_FILES`; an offline
test checks none is missing) and offers `filesNeeded`, `historyFilesNeeded`,
`runQuery`, `buildPackage`, `readPackage` and `diff`
(docs/SURVEY_CONTRACT.md).

The Site survey says what it is for: it gathers public facts that bear on
the questions in § 640.406 RSMo (the Water Preservation Act, 2025) and never
decides a permit (the plate's head, the report's lead line, the printed
report's cover and its "What this report is" box).

**The scenario** is written as a sentence whose underlined words are the
form's fields: the amount to compare, the main withdrawal point (typed,
"Place on map" or "Use map center"), the months of use, the search radius
and the river trace. The section 7.4 line, "Include section 7.4, drawdown
(draft)", holds the well depth (blank lets the drawdown engine suggest one)
and the days of pumping. **Change more** holds "Add another withdrawal
point" (up to 4; each row has its latitude, longitude, "Place on map" and
"Remove"; focus moves to the new row's latitude, and after Remove to the
next row or the Add button), the end use (typed or placed; may be outside
Missouri) and its description, an optional peak rate, the months as 12
checkboxes, and source and transport "as described". Every map action has a
typed way. A problem is written under "Run site survey" (`role="alert"`),
the field is marked `aria-invalid` and focused. Before a survey runs, the
points typed or placed are drawn on the map (Figure 7.1), with the other
withdrawal points (numbered red squares), the end use (dashed red ring),
and the band 30 miles wide on each side of the state line (`drawBorderBand`
in `mapview.js`). The key lists each of these.

**The report, by review question** (`surveyReportNode` in `render.js`,
shared by the plate and `report.html`), numbered as sections of Plate 7:
7.1 Scenario and border, 7.2 River and flow, 7.3 Groundwater and wells,
7.4 Drawdown (draft; drawn by section 7.4's own code, below), 7.5 Drought,
7.6 Existing uses, 7.7 Evidence board, 7.8 Everything found and 7.9 Sources
and data dates. Figures are numbered Figure 7.N. Each graphic carries its
own table, so the engine's table with the same rows is left out on screen
and paper (`SCREEN_SKIP`); the CSV keeps every table. A statute quote in a
section's notes is set as a quotation with a link to the Revisor's page.

**Section 7.4** (`js/survey-drawdown.js`, `window.HubSurveyDrawdown`) uses
the drawdown engine shared with Plate 8, loaded on demand from
`drawdown/engine/`. It shows the drawdown DRAFT sentence, the worst case
(low transmissivity) and the central value with its range, the evidence
rating, the site-test flag, both runs when the two value sources disagree,
a ring map and a drop profile, and "Open in Drawdown". Python is no longer
asked for its drawdown screening (DEC-86). The contract is in
docs/SURVEY_CONTRACT.md.

**Saved surveys** (`HubReviews.panel`): "Save this survey to a file" (the
engine's package, stamped with the time saved and the app version read from
`sw.js`), "Open a saved survey" and "Recent surveys on this device" (Open,
Delete). Opening one puts its scenario in the form, runs it again on today's
data and shows "What changed since this survey was saved"
(`HubReviews.renderDiff`) at the top of the report, on screen and in the
printable report. Nothing leaves the device.

Each finished survey is kept in session storage (`wdh-last-report`, this
browser tab only) for the printable report, with the scenario as entered,
the saved-survey package and any comparison. When the plate is built and
that copy exists (for example after "Back to the site survey" on
`report.html`, after Plate 8's "Return to Plate 7", or a reload), the plate
shows it again with the form filled in. Python is then not started until
the visitor runs a new survey.

Site survey map symbols (`SHAPES` and `LEGEND_ITEMS` in `js/mapview.js`,
which draw both the map and its legend): streamgage = square with a wave,
dam = a dam's cross-section (trapezoid), power plant = hexagon with a
lightning bolt, observation well = ring with a center dot, site = red ring.
The data plates use circles, triangles, a diamond, arrows and a rounded bar
for readings (`SHAPES` in `js/components.js`), so no shape means two things
on the hub. Keep the two lists apart when adding a symbol.

Site survey lake values (`analysis/report.py`, `lakes_near`): a lake's name,
percent full, reading date and feet above the top of the conservation pool
come from `lakes.geojson`, Plate 2's file, so the two always agree.
Releases come from `corps_reservoirs.json`, matched to a lake by location
(within `LAKE_MATCH_MILES`).

## Report graphics and saved surveys (js/graphics.js, js/reviews.js)

`js/graphics.js` (`window.HubGraphics`) draws the Site survey's report
graphics by hand as SVG (no library) from the `graphics` object of a survey
result (one block per graphic, each with `source`, `as_of` and `note`):

    borderRuler(result.graphics.border)        distances to Missouri's line, 30-mile band
    riverProfile(result.graphics.profile)      the river strip by river mile
    flowContext(result.graphics.flow)          daily flow over each month's usual range
    wellsByBand(result.graphics.wells_bands)   well records by distance band and type
    evidenceBoard(result.graphics.evidence, { level: 3 })   § 640.406 items, quoted, with facts
    redrawAll(), layoutForPrint()              redraw on screen, or at 680 px before printing

The Python drawdown pictures are gone from this file; section 7.4 draws
its own figures from the shared engine.

- Each graphic is a `div.hg-block` holding a `<figure>` (its `<figcaption>`
  says what is shown, the source and the date; the SVG has `role="img"`,
  is labeled by the caption and described by a summary sentence; a key
  follows) and, after the figure, real tables with every number drawn.
- A missing or empty block gives the graphic's title with "not available"
  and the block's note instead.
- Labels are measured from the fonts before they are placed and take the
  first clear spot. Halos are separate text copies in the ground's color.
- Colors come from the tokens; styles are in `css/report-graphics.css`
  (classes start with `hg-`). Nothing animates.
- Public supply wells are never drawn as points; the wells chart shows the
  county count.

`js/reviews.js` (`window.HubReviews`) keeps saved surveys, all in the
browser: `saveToFile(pkg)`, `openFromFile(input)` (rejects anything that is
not a version 1 `mo-water-data-hub-survey` package with a plain message),
`recent.list/add/get/remove/clear` (up to 20 packages, IndexedDB or local
storage), `panel({ getPackage, onOpen, level })` and `renderDiff(rows)`.

## Review packet and run receipt (site/packet/)

Shared by Plate 7 and Plate 8. ES modules, loaded only when needed:

| File | What it does |
|---|---|
| `packet/receipt.js` | `makeReceipt(run)` and `readReceipt(address)`: a run in a link, with a check number |
| `packet/packet.js` | `openPacket(run)`, `renderPacket(container, run)`: the printable packet |
| `packet/recheck.js` | `compareRuns(saved, fresh)`, `renderComparison(container, rows)`: "Re-check with today's data", side by side |
| `packet/packet.html`, `packet.css` | The packet page, with its own Content-Security-Policy, the DRAFT sentence on every printed page and the agreement box |

A run is `{ kind: "survey" | "drawdown", inputs, results, data_dates,
engine_version, values_version, sources, made }`. The receipt is the run as
JSON, compressed in the browser where it can be (CompressionStream), then
base64url, with a 16-digit check number from its SHA-256, so a link cut
short in copying is reported plainly instead of opening a wrong run. A
survey run reopens at `index.html#/survey?run=<receipt>`, a drawdown run at
`drawdown/index.html#/site?run=<receipt>`; `recheck=1` opens straight to
the comparison. A receipt can come from anyone, so nothing in it is ever
put on a page as HTML.

The hooks: `js/survey-packet.js` (`window.HubSurveyPacket.mount(toolbar,
survey)`, `.reopen(params)`, `.runOf(survey)`) on Plate 7 and
`report.html`; `drawdown/js/run/receipt-bridge.js` (`mountRunTools(container,
{ store, go })`) and `run-of.js` on Plate 8's site screen, styled by
`drawdown/css/run.css`. The button reads **Review packet and run receipt**
on both.

## Plate 8, Drawdown (site/drawdown/)

Plate 8 is its own page and module, not a view of `index.html`. That keeps
its warm paper, fonts and styles apart from the hub's, loads its code and
data only when the plate opens, and keeps it out of the service worker and
the offline download by its path alone.

    drawdown/index.html     the page: the atlas spine (Plates 1 to 7 and About linking back
                            to ../index.html#/..., 8 Drawdown marked current), "Return to Plate 7",
                            the plate's masthead and screen names, the DRAFT band, the
                            carried-values strip, the agreement box, its own CSP
    drawdown/methods.html   the printable methods page ("Methods and math")
    js/early.js             the first script (no inline script is allowed by the page's CSP)
    js/main.js              the router: #/ (Statewide), #/site?... (This site), #/report?...
                            (Report), #/notes/... (How this was made); paints the DRAFT band
    js/store.js             the one store; the address's short names (rate, days, depth) and
                            the names it carries along (from, back, run, recheck)
    js/lib/                 shared helpers; lib/draft.js holds DRAWDOWN_DRAFT, which must equal
                            HubDraft.DRAWDOWN
    js/home/                Statewide: the 3D block slice of Missouri's rock with the cut-depth
                            handle and rock shares, "Ask next", starting sites
    js/site/                This site: the editable sentence and dials, the engraved cutaway with
                            the cone, the rings map, neighbor wells, the time player, the method
                            results (county.js); deeper*.js and elsewhere-*.js are the four
                            deeper questions
    js/report/              the printed reports: the one-page brief, the short and full reports,
                            citations, the method results (results.js)
    js/notes/               How this was made, including the DNR county workbook page
                            (#/notes/workbook) and the link to Methods and math
    js/run/                 the review packet and run receipt tools (receipt-bridge.js, run-of.js)
    css/                    tokens, shell, home, site, block, sheet, deeper*, report, notes; run.css
                            (packet tools) and methods.css (the methods page)
    engine/                 the drawdown engine, shared with section 7.4 (engine/ENGINE.md);
                            version.js holds ENGINE_VERSION; tests/ runs with node --test
    data/                   the tool's data (grid, rock layers, wells, rivers, values/, drought/,
                            pumping/, notes/ and more), read only when a screen needs it
    basemap/, fonts/, vendor/   the tool's own map base (MapLibre GL JS), fonts and three.js,
                            with their licenses
    tools/                  maintainers' tools (sweep, real cases, hindcast, Rolla case, data
                            generators); the publish step leaves tools/ and engine/tests/ out

Each screen loads its own module and stylesheet when first opened, and the
other screens' styles are turned off while it shows. A site opens by its
address: `#/site?lat=38.0191&lon=-94.2937&depth=1050&rate=1000000&days=180`
(leave `depth` out to let the tool choose). From the Site survey, the
address also carries `from=survey&back=<the survey's address>`; Plate 8 then
shows the strip of values carried over (and says which fell back to its own
defaults) and points "Return to Plate 7" at `../index.html` plus that
address (default `#/survey`).

Every result names the values it used (the county workbook row or the
statewide grid), `ENGINE_VERSION` and `values_version`, and the site screen
and every report show the worst case (low transmissivity), the central
value with its range, the evidence rating and the site-test flag. The
method is in `docs/METHODS_DRAWDOWN.md`.

Plate 8's accessibility: a skip link ("Skip to the page"); the sliders
(the cut depth, the well depth, the section line) are labeled
`role="slider"` controls that work with the arrow keys; the drawn figures
are SVG with `role="img"` and a name, and the rings map and the neighbor
wells come with tables of their counts and numbers; motion follows the
visitor's reduced-motion setting. The accessibility scan
(`.github/a11y/scan.mjs`) tests the statewide screen, a site result and its
report at 1440x900 (see docs/packet/ACCESSIBILITY_CONFORMANCE_REPORT.md).

## The agreement box

`js/agreement.js` with `css/agreement.css` (every class starts with
`agree-`), loaded last (after `js/draft.js`) on every full page of the
site: `index.html`, `report.html`, `drawdown/index.html`,
`packet/packet.html` and the printable methods page. The `agreement` check
fails on a page without it.

- On a first visit a modal dialog says the site is a draft built from public
  data and is not to be used for any purpose yet, including its maps,
  numbers, site surveys and drawdown results. The visitor clicks **I agree**
  to continue.
- The answer is kept only in this browser: `localStorage["wdh-agreement"]`
  holds `HubDraft.AGREEMENT_VERSION`. The box shows again only when that
  version changes. Where the browser blocks localStorage, the box shows on
  each visit. The file makes no network request; nothing is tracked.
- The browser's own `<dialog>` opened with `showModal`, labeled by its
  heading: the page behind is inert, focus moves to "I agree" and stays
  inside the box (Tab and Shift+Tab cycle inside it), Escape and outside
  clicks do not close it, and focus returns to where it was after "I agree".
  Browsers without `showModal` get a hand-made inert fallback.
- Each of those pages has a `<noscript>` notice (class `agree-noscript`)
  in the words of `HubDraft.SITE`.
- `window.HubAgreement.show()` opens the box again on request. Its wording
  goes with `AGREEMENT_VERSION`: change both together.
- Tested by `tests/ui/test_agreement.py`; the `agreement` check of
  `scripts/check_all.sh` looks for the script, the stylesheet, the version
  key and the notice on every page.

## Draft notices

The draft sentences are written once, in `js/draft.js`:

    window.HubDraft = { SITE, DRAWDOWN, AGREEMENT_VERSION }

- `HubDraft.SITE`, the sitewide label, word for word:

  > DRAFT. This site is a draft built from public data. It is not to be used for any purpose yet.

  It is the colophon's first line on the hub and on `report.html`, the
  About plate's notice, and the `<noscript>` notice on each page with the
  agreement box.
  The masthead also carries a **Draft** stamp beside the name, and Plate 8
  has its own Draft stamp in the plate index.
- `HubDraft.DRAWDOWN`, the drawdown sentence, set word for word by the
  project brief. `drawdown/js/lib/draft.js` holds the same sentence as
  `DRAWDOWN_DRAFT`. It shows in Plate 8's DRAFT band on every screen, in
  section 7.4 (in a ruled red `.at-notice` box on the hub), on every printed
  sheet of the Plate 8 report and the survey report, in the review packet
  and on the printable methods page:

  > DRAFT. This drawdown tool is still being built and checked. Its results are not to be used for any purpose yet.

- Scripts read these values and never retype the sentences. Markup that
  must show a sentence without JavaScript (the `<noscript>` notices, the
  packet page and the methods page) carries it word for word. The
  `disclaimers` check fails if the drawdown sentence is missing from any of
  those places, or if the site or the docs write a changed or partial copy
  of it; `tests/ui/test_agreement.py` checks that each `<noscript>` notice
  matches `HubDraft.SITE`.

## Installing and offline use

The hub is a progressive web app: Edge, Chrome and phones can install it,
and it opens without a connection.

- `manifest.webmanifest`: the app's name ("Missouri Water Data Hub", short
  name "Water Data Hub"), start address and scope (`./`, relative, so it
  follows the site if it moves), `standalone` window, navy theme, and the
  icons in `icons/`.
- `sw.js`: the service worker, registered by `js/installable.js` after the
  page loads. App files (the `APP_FILES` list, including `packet/`) are
  saved at install and answered from the saved copy; data files are asked
  from the internet first and saved (`DATA_FILES` at install); Python
  (`vendor/pyodide/`) is saved the first time the Site survey starts it;
  the background map is saved only as the pieces already viewed; requests
  to other websites are left alone. An answer from a saved copy carries the
  header `X-Hub-Offline-Copy`, and the shell then writes "Offline: data as
  of" in the masthead line. Each publish stamps the commit id into
  `APP_VERSION`, which makes browsers replace the saved app files.
- **Plate 8 is never saved.** `sw.js` never lists, saves or answers anything
  under `drawdown/`. With no connection, opening a drawdown page gets a
  notice the service worker makes on the spot (503): "Drawdown needs an
  internet connection; not available offline." and the drawdown DRAFT
  sentence, with a link back to the hub. Section 7.4 says the first sentence
  when it cannot load the engine. The `offline-exclusions` check runs
  `sw.js` in Node with a stand-in browser and builds the offline zip to
  prove it.
- **When adding a hub page, script, style or font, add it to `APP_FILES` in
  `sw.js`; when a data plate loads a new data file, add it to
  `DATA_FILES`.** `offline/tests/test_app_files.py` fails if one is missing.
  New hub code goes in existing files under `site/js/` and `site/css/`, or
  in `site/packet/` or `site/drawdown/` (ARCHITECTURE.md, DEC-90).
- The **Install app** button sits at the right of the plate index. It is
  hidden unless the browser offers installation (`beforeinstallprompt`), in
  windows wider than 900 px, and never on the computer's own address (the
  offline download package).
- The **offline download package** (`offline/`) runs the hub from a small
  server on the visitor's own computer, without `sw.js` and without
  `site/drawdown/`; its servers answer `/drawdown/` addresses with the same
  notice.

## Automated checks

- `scripts/ui_check.py`: the measured browser check every page change is
  run through (see docs/HOW_TO_RUN.md).
- `tests/ui/`: scenario tests for the agreement box, section 7.4 and the
  handoff, the review packet, Plate 8's deeper questions, and Plate 8's
  router when a new address arrives while a screen is still opening.
- `.github/a11y/scan.mjs`: axe-core (WCAG 2.2 AA plus 4.1.1) on every plate
  in the plate index and every other page, at 1280 px and 390 px, with the
  Install app button shown; the Site survey after the sample survey and the
  printable report; a fuller scenario (a second withdrawal point, an end use
  outside Missouri and section 7.4) with its results and report, and a saved
  survey opened and run again with "What changed"; the graphics test page;
  then at 1440x900 Plate 8's statewide screen, a site result and its report
  (Vernon County), the review packet of a drawdown run and the methods
  page; and the agreement box itself on a first visit. Every other page is
  tested as a visitor sees it after agreeing.
- `.github/a11y/keyboard.mjs`: with the keyboard only, agrees to the box
  with Enter, tabs through the plate index (Plate 8's link included), opens
  the Site survey with Enter, checks the order of the scenario form, fills
  in a whole scenario (with section 7.4 turned on) and runs it, then reaches
  and opens the printable report link.
- `.github/a11y/fixtures/graphics-check.mjs`: the report graphics at 1280 px,
  390 px and on paper, and the saved-surveys panel.
