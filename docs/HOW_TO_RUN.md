# How to run it

The whole project is a DRAFT. The sitewide notice reads:

> DRAFT. This site is a draft built from public data. It is not to be used for any purpose yet.

## Nothing to run day to day
GitHub runs everything on its own computers:
- **Data refresh** (`.github/workflows/refresh.yml`): downloads public data,
  checks it, saves changes. Three kinds, each on its own times (see "When the
  data is refreshed" below).
- **Checks** (`.github/workflows/checks.yml`): on every push and pull request,
  and weekly. Its `check-all` job runs `bash scripts/check_all.sh`, the same
  16 checks as the pre-push hook (see "Every check, in one run" below), and
  reruns the whole drawdown sweep. Its other jobs run the tests of the
  checks and of the workflow files (with actionlint), run the browser tests
  in `tests/ui/`, scan the whole history for secrets and internal terms,
  scan accessibility, check web links, list the outside software (SBOM),
  look for known security problems in it, and run the analysis and offline
  tests.
- **Publish website** (`.github/workflows/pages.yml`): after each successful
  refresh, after any change to the main branch, and by hand. It first runs
  `scripts/check_all.sh` on the exact commit it is about to publish, and
  publishes only if every check passes; otherwise nothing is published and
  the live site keeps the last version that passed. Its `offline-package`
  job then makes the offline download package and puts it on the **offline-latest** release
  (see "Offline download package" below).

To see how runs went, open the repository's **Actions** tab. Green means it
worked; red means a step failed and the site kept the last good data. One red
job is different: "Sources that stay behind" runs after the site is published
and names a source that has not been refreshed for days (below).

## When the data is refreshed
Times are Central, standard and daylight time alike.

| Kind | Starts | On the site | What it does |
|---|---|---|---|
| `full` | 5:47 AM daily | by about 7:00 AM | Every source that changes daily, and each slower one that is due (`REFRESH_DAYS` in its file in `pipeline/sources/`) |
| `gages` | 1:53 AM, 9:53 AM, 1:53 PM, 5:53 PM and 9:53 PM daily | about 3 AM, 11 AM, 3 PM, 7 PM and 11 PM | Streamflow only. With the full run that is about every 4 hours |
| `drought` | Thursdays 7:47 AM, 9:47 AM and 12:47 PM | 45 to 70 minutes after the start | Looks for a newer U.S. Drought Monitor map (released Thursdays at 7:30 AM). If there is none, it changes nothing |

- GitHub starts scheduled runs late: 35 to 56 minutes in December 2026. The
  refresh then takes 1 to 5 minutes and the publish about 10. The start times
  allow for that.
- A run that finds no new data saves nothing, and nothing is published.
- Runs wait for each other, and none is cancelled while it waits.
- Each source is refreshed and tested on its own (`pipeline/last_good.py`). If
  one does not answer, takes more than 20 minutes, or sends data that fails its
  tests, its last good files are put back exactly as they were, chart histories
  included, and the other sources still publish. The run ends green. Its
  summary page shows a warning that names the source and what was wrong, and that
  source's entry in `site/data/manifest.json` has `kept` (why, and when its files
  were downloaded) until a later run refreshes it. The same source kept day
  after day needs a person: once a daily source is over 2 days old, or a
  slower one over 7 days late, the **Publish website** run that follows a full
  refresh is red, in the job "Sources that stay behind", which names the
  source. The site has been published by then.
- If the warning is about `water_wells` and the Drawdown squares, a well's place
  in the state's records no longer matches the one in `site/drawdown/data/wells/`.
  Until it does, the last good well file stays. In this order, run
  `python -c "from pipeline.sources import water_wells; water_wells.build()"`,
  `python3 site/drawdown/tools/make_public_wells.py` and
  `python -m pipeline.build_all water_wells`, and push the changed files.
- A whole run has a time limit too: 42 minutes for `full`, 16 for the others. If
  USGS is slow for several sources, the ones it did not get to keep their last
  good files in the same way, and the next run tries them again.
- An edit to a hand-kept list in `pipeline/reference/` is published by the next
  run of any kind that changes data. If the list has a mistake, the site keeps
  the last good one and the warning says what to correct. When you add a drought
  order, also move the list's `as_of` to the day you checked the whole list: the
  survey shows the orders in force on that day.
- A run shows red, and saves nothing, when streamflow, lakes and drought all
  failed (or the ones of them it tried), or when the last check of all the files
  together fails.
- If part of the Drought Monitor map on the site goes missing at the source,
  the saved drought files are kept in the same way, never replaced with an older map.
- A governor's drought order still marked "in force" in
  `pipeline/reference/drought_declarations.json` after its end date is published as
  expired, with a warning to look for an extension.
- If someone changes `site/data/` or `pipeline/` on the branch while a run is
  working, the run saves nothing and shows red. Start it again.
- To change a time, edit `refresh.yml` in three places (the `schedule`,
  `run-name` and `KIND`) and `SCHEDULE` in
  `.github/scripts/test_workflows.py`, which checks they agree.

## Run a refresh by hand
Actions tab, then **Data refresh**, then **Run workflow**. Choose the kind:
`full`, `gages` or `drought`. With `full`, tick "download every source now" to
refresh sources that are not yet due. A run on another branch saves its data
to that branch and never publishes it. On your own computer:
`python -m pipeline.build_all --run gages`.

### After a change to refresh.yml
The tests read the workflow files, but only GitHub shows that it starts the
runs as meant. Before the change goes to `main`:

1. Push it to a branch and start each kind there, one after the other:
   `gh workflow run refresh.yml --ref BRANCH -f kind=gages`, then `drought`,
   then `full`. Each must end green, save data only to that branch, and start
   no **Publish website** run. A drought run saves nothing unless a newer map
   is out.
2. Right after the merge, start a `full` run on `main`. GitHub does not let
   `main` use the chart histories a branch made, so `main` makes its own.
3. Look at the first scheduled run of each kind. Its title in the Actions tab
   ends with its kind, such as "Data refresh: gages".

## Settings a reviewer may want to change
- **Site survey** (`analysis/query.py`, near the top): default radius (2
  miles) and river trace (30 miles), their limits, the river corridor (half
  a mile each side), the private well use rate (100 gallons per person per
  day) and the observation well search distance (25 miles). The 30-mile
  band and the "near" flags are in `analysis/border.py`.
- **Drawdown** (its own page and the survey's section 5): the county aquifer values
  are in `site/drawdown/data/values/county_values.json`, which a program
  makes from the DNR county workbook (see "The drawdown values file" below);
  never edit it by hand. The engine's settings are in
  `site/drawdown/engine/` (`site/drawdown/engine/ENGINE.md` names each
  file). Any change that can change a number also changes `ENGINE_VERSION`
  in `site/drawdown/engine/version.js`.
- The older Python drawdown screening (`analysis/drawdown.py`, with its
  assumed values in `AQUIFER_VALUES`) is kept with its tests, but the survey
  no longer asks for it: its section 5 uses Drawdown's engine.

## Using the Site survey
The Site survey gathers public facts that bear on the questions in
§ 640.406 RSMo (the Water Preservation Act, 2025). It never decides a permit.

The scenario is written as a sentence whose underlined words are the form's
fields: the amount to compare (gallons a day), the main withdrawal point
(type it, or **Place on map**, or **Use map center**), the months of use,
the search radius and the river trace. **Change more** holds up to 4 more
withdrawal points (**Add another withdrawal point**), an optional end use
(may be outside Missouri) and its description, an optional peak rate, and
the source and transport as described. The line **Include
drawdown (draft)** turns on section 5: a well depth (blank lets the
drawdown engine suggest one) and the days of pumping (blank: the months of
use at 30.4 days a month, or 180 days for all 12 months). Then **Run site
survey**.

The report starts with a one-page summary, then sections 1 to 6 and the
appendices. Section 5, Drawdown, shows the worst case (low transmissivity), the central value with its
range, the evidence rating and whether a site test is needed, with a ring
map and a drop profile, and **Open in Drawdown**, which opens Drawdown at the
same place with the same amount, days and depth. Drawdown's **Return**
link comes back to the survey at section 5.

**Open printable report (PDF)** lays the report out for paper.
**Review packet and run receipt** opens the printable review packet in a new
tab and offers the run receipt link (see "Review packet and run receipt"
below). **Save this survey to a file** keeps the scenario, the data dates
and key facts in a small file; **Open a saved survey** runs it again on
today's data and shows "What changed since this survey was saved". Recent
surveys are kept in the browser. Nothing leaves the device.

## Using Drawdown
Drawdown is its own page, `drawdown/index.html`, linked from the plate index
("8 Drawdown", with its Draft stamp). Its screens, named across the top:
**Statewide** (the 3D block of Missouri's rock, with the cut depth, the rock
shares, "Ask next" and starting sites), **This site** (the editable
sentence and dials, the cutaway with the cone, the same ground as a 3D
model to turn and look into, the rings map, neighbor wells, the time player
and the deeper questions), **Report** (the one-page brief and the longer
printed reports) and **How this was made** (with
**Methods and math**, the printable methods page `drawdown/methods.html`).
Every screen shows the drawdown DRAFT sentence:

> DRAFT. This drawdown tool is still being built and checked. Its results are not to be used for any purpose yet.

A site can be opened by its address, for example
`drawdown/index.html#/site?lat=38.0191&lon=-94.2937&depth=1050&rate=1000000&days=180`
(rate in gallons a day, depth in feet; leave `depth` out to let the tool
choose).

## Review packet and run receipt
On the Site survey report and on a Drawdown site result, **Review packet and
run receipt** opens `packet/packet.html#r=<receipt>`: a printable record of
the run (inputs, results, data dates, engine and values versions, sources,
the DRAFT notice and the receipt link). The receipt link reopens the run:
`index.html#/survey?run=<receipt>` for a survey,
`drawdown/index.html#/site?run=<receipt>` for a drawdown result. On the
reopened run, **Re-check with today's data** runs the same inputs on
today's data and engine and sets the two runs side by side; adding
`&recheck=1` to the address does that on opening. The receipt is made and
read in the browser (`site/packet/receipt.js`); nothing is sent anywhere.

## Run it on your own computer (optional)
Needs Python 3.12 or later, and Node.js 22 or later for the drawdown engine
tests (GitHub uses Node.js 24). From the top folder of the repository:

```
python -m pipeline.build_all                 (add --all to refresh every source)
mkdir -p site/py/analysis && cp analysis/*.py site/py/analysis/
python -m http.server --directory site 8000
```

Then open http://localhost:8000 in a browser. Drawdown is at
http://localhost:8000/drawdown/index.html.

**Copy the analysis files after each change to `analysis/`.** The Site
survey loads its Python from `site/py/analysis/`, which is not committed
(the publish step copies `analysis/*.py` there). Without the copy, the
Site survey cannot run; the other tabs and Drawdown still work.

The hub's background map does not show with this simple server (it needs
"range requests"); everything else works. Drawdown's own map base
(`site/drawdown/basemap/`) is in the repository and shows either way. To
see the hub's background map too (once `site/basemap/missouri.pmtiles` has
been built with `bash .github/scripts/build_basemap.sh`), use the offline
copy's server instead, which answers range requests:

```
python offline/serve_offline.py --open
```

Files a local copy never has, so a 404 for them is normal:
`basemap/missouri.pmtiles` (built while publishing), `py/analysis/*.py`
(until you copy them) and `data/history/` (see the next section).

A copy that was not published (its `site/sw.js` says `APP_VERSION = "dev"`)
asks the server for its app files first, so changes to the code show on the
next reload. If an old version seems stuck, close the tab and open it again,
or clear the site's data in the browser (F12 > Application > Storage > Clear
site data). Clearing the site's data also clears the first-visit agreement,
so the box shows again.

## Every check, in one run
```
bash scripts/check_all.sh                     all 16 checks, in order
bash scripts/check_all.sh --list              each check's name and what it looks at
bash scripts/check_all.sh --only links,disclaimers,no-em-dash
                                              only the named checks
```

It runs from anywhere in the repository. Each check prints PASS, FAIL or
SKIP, its name and a short summary, then any detail lines. SKIP always says
why. The script runs every check, then exits with 1 if any failed (2 for a
wrong option). The checks are small scripts in `scripts/checks/`, one per
check; `python3 -m unittest discover -s scripts/checks/tests -t .` proves
that each one catches a planted problem.

Settings the checks read:
- `MGS_WORKBOOK`: the path of the DNR county workbook. With it, the rules
  tests reproduce the workbook's low, central and high values and ratings
  on all 360 Aquifer Values rows. The workbook is never committed (its Pump
  Tests sheet holds per-well internal test analyses; `*.xlsx` is in
  `.gitignore` and the file-size check fails on any `.xlsx`). Without it,
  those tests skip and say so, and other tests check the committed
  reproduction record and the workbook SHA-256 it names.
- `CHECK_RUN_SWEEP=1`: the golden-cases check also reruns the 115-county
  sweep (about 10 minutes; it rewrites `site/drawdown/tools/sweep_report.md`).
  GitHub's check-all job sets it.
- `CHECK_DATA_AGE=1`: the pipeline-tests check counts every data-date
  test, even for a source that is overdue for a refresh (see below).
  The publish after a full refresh sets it.
- `CHECK_CHARTS=1`: the pipeline-tests check fails when the chart histories
  (`site/data/history/`) are missing, so the site is never published without
  them after a refresh. Every refresh and the publish after it set it, and
  `CHECK_DATA_AGE=1` includes it.
- `CHECK_LYCHEE=0`: the links check leaves the web-address part (lychee) to
  a job of its own, as GitHub does.
- `INTERNAL_TERMS_FILE` or `INTERNAL_TERMS`: the private internal-terms list
  for the privacy check (default
  `~/.config/mo-water-data-hub/internal-terms.txt`).
- `PYTHON`: the Python to use (default `python3`, else `python`).

On GitHub (`CI` or `GITHUB_ACTIONS` set), a missing Node.js or lychee is a
FAIL rather than a SKIP, so the checks there always run in full.

## The tests one by one
From the top folder of the repository:

```
python -m unittest discover -s pipeline/tests -t . -v
python -m unittest discover -s analysis/tests -t . -v
python -m unittest discover -s offline/tests -t . -v
python -m unittest discover -s pipeline/drawdown_values/tests -t . -v
cd site/drawdown/engine && node --test
node --test tests/packet/
```

- **Pipeline tests, the known local history failures.** Eight pipeline tests
  read the daily history files in `site/data/history/`. Those files are
  never committed: the data refresh keeps them in GitHub's Actions cache and
  hands them to the publish job. On your own computer the folder is absent,
  so plain `unittest` reports those eight as 6 failures and 2 errors
  (`test_lakes.TestLakeHistory`, three tests; the history tests of
  `test_obs_wells` and `test_streamgages`, five tests). `check_all.sh`
  reports exactly those eight as SKIP when, and only when, the folder is
  absent; any other failure still fails. On GitHub the cache is restored
  first, and all of them must pass. After a data refresh an absent folder is
  a FAIL (`CHECK_CHARTS=1`).
- **Pipeline tests, the data-date tests.** Some pipeline tests check that a
  source was downloaded lately and that its newest value was recent on the day
  of that download (`DATA_AGE_TESTS` in `scripts/checks/pipeline_tests.py`
  lists them by source). When `site/data/manifest.json` says a
  source is overdue (last downloaded longer ago than its refresh interval),
  `check_all.sh` reports that source's date tests as SKIP when they fail, says
  how old the source is, and says to merge `main` or run the data refresh. For
  a source that is not overdue, or with `CHECK_DATA_AGE=1`, they must pass
  (except, even then, for an overdue source the manifest marks `kept`).
  So a source that could not be refreshed for some days never holds back a
  code change or a streamflow update, and a full refresh, and the publish
  after it, still count every test.
- **Analysis tests, the saved copy of the data.** These tests check the survey
  word for word, so they read a saved copy of the data files at their places
  (`analysis/tests/fixtures/site/`), not `site/data/`. One more well on a
  refresh then fails nothing. `analysis/tests/test_todays_data.py` is the one
  that reads `site/data/`: it checks that the survey runs and is complete on
  today's files. When a test needs a new place, make the copy again with
  `python -m analysis.tests.saved_data`, run the tests, and correct the numbers
  that have changed since the last copy.
- **Drawdown engine** (`cd site/drawdown/engine && node --test`): the
  engine's tests, the golden math cases (`tests/golden.test.js`,
  `tests/golden/golden.json`) and the Vernon County and Rolla cases
  (`tests/cases.test.js`, `tests/golden/cases.json`). One test is skipped
  unless `WATER_LAB` names a folder with the model bench results. The timing
  test "a result is quick to work out" scales its 60 ms limit by a reference
  loop timed beside it; `DRAWDOWN_QUICK_MS=80 node --test` sets another
  limit on a slow computer. In `check_all.sh`, when the only failures are
  the engine's three processor-time tests (or the Site survey's wall-clock
  test in the analysis tests), they are run once more on their own; the
  check passes only if they pass then, and names each one it retried.
- **Review packet and run receipt** (`node --test tests/packet/`): the
  receipt link's checksum, reading a link back, refusing a changed or
  oversized one, and the side-by-side re-check (`site/packet/receipt.js`,
  `recheck.js`). The `packet-tests` check runs them.
- **Golden cases by hand** (from `site/drawdown/`): `node tools/rolla.mjs`
  reruns both cases and prints every number; `node tools/rolla.mjs --record`
  writes `engine/tests/golden/cases.json` and refuses to change a recorded
  number under the same `ENGINE_VERSION` and `values_version`.
  `node tools/sweep.mjs` reruns the 115-county sweep and rewrites
  `tools/sweep_report.md`. `node tools/hindcast.mjs` reruns the 17
  published pumping measurements and rewrites `data/notes/hindcast.json`;
  the golden-cases check reruns them without writing
  (`scripts/checks/hindcast_rerun.mjs`) and fails when the record names
  another engine or values version, or its numbers no longer match.
- **Drawdown values pipeline** (`pipeline/drawdown_values/tests/`): the
  workbook reader, rules A to I (one test class per rule), a second,
  separately written implementation of the rules and a test that both
  agree with each other and with the browser's `engine/rules.js`, and the
  360-row reproduction (with `MGS_WORKBOOK`).
- **Packet** (`node --test tests/packet/`): the run receipt and the re-check
  comparison.

### The drawdown values file
```
pip install -r pipeline/requirements.txt
MGS_WORKBOOK=/path/to/the/workbook.xlsx python -m pipeline.drawdown_values.build_values
```

writes `site/drawdown/data/values/county_values.json`, `reproduction.json`
and `reproduction.md`. Running it again on the same workbook changes
nothing. `site/drawdown/data/values/README.md` says what each row holds.
Then cut it into the small files the screens open, one for each county:

```
node site/drawdown/tools/make_slim_files.mjs
```

The engine tests fail, and name this command, when a small file no longer
matches the file it is cut from.

## Browser checks
These need Python Playwright with Chromium. Copy the analysis files first
(see above) for any check that runs a Site survey;
`tests/ui/test_survey_handoff.py` copies them itself.

- **`scripts/ui_check.py`**, the shared measured check. It serves `site/`
  itself, accepts the agreement box, opens each address at 1440x900 and
  1280x800 and checks: the texts asked for with `--text` (with `--each
  SELECTOR`, on every matching element), no sideways scroll, no clipped
  text, no text under `--min-px` (11 by default; 9 for report sheets), no em
  dash, no browser errors and no request to another website. `--shots DIR`
  saves screenshots (`--full-page` for the whole page). For example:

  ```
  python3 scripts/ui_check.py "index.html#/overview" "drawdown/index.html" --text "Drawdown" --shots /tmp/shots
  python3 scripts/ui_check.py "drawdown/index.html#/report?lat=38.0191&lon=-94.2937&depth=1050&rate=1000000&days=180" \
      --each ".sheet" --text "DRAFT. This drawdown tool is still being built and checked. Its results are not to be used for any purpose yet." --min-px 9
  ```

- **`tests/ui/`**, one scenario test per part (each `test_v12_*.py` guards part
  of version 1.2: see `scripts/checks/V12_COVERAGE.md`), each run as
  `python3 tests/ui/<file> [--shots DIR]`:
  `test_agreement.py` (the first-visit agreement box on the four pages that
  carry it), `test_survey_handoff.py` (the survey's drawdown section and the
  trip to Drawdown and back), `test_packet.py` (the review packet, reopening a run receipt
  and re-checking it, for both kinds of run), `test_deeper.py` (Drawdown's
  three deeper questions), `test_router.py` (Drawdown addresses that arrive
  while a screen is still opening: a run receipt or a site address just after
  the statewide screen, and Back just after Statewide),
  `test_v12_hub.py` (every hub tab: no plate numbers, figures from 1, and on the
  Overview no layer moves the map when a scrollbar shows),
  `test_v12_overview.py` (the Overview's words, dates, map view, list and order,
  each count compared with the data files) and
  `test_v12_cards.py` (the card each map opens for a clicked record, the
  printable report's map too; choosing by keyboard and by double click on
  Drought and Lake groups; the tabs on paper, and the survey tab with a
  finished survey on it) and `test_v12_unused.py` (no building block, and no
  class in the hub's styles, that nothing uses; it opens no browser).
- **Accessibility scan** (`.github/a11y/scan.mjs`, axe-core): with the site
  served on http://127.0.0.1:8000, `cd .github/a11y`, `npm ci
  --ignore-scripts`, `npx playwright install chromium`, `node scan.mjs`.
  `SCAN_PARTS=plate8` scans only Drawdown, the packet and the methods page.
  `node keyboard.mjs`, run the same way, is the keyboard-only test.

## Install it as an app
The hub is a "progressive web app": a browser can install it like a program
and open it with no connection.

- **Microsoft Edge (Windows):** open the site, then select the **App
  available** icon at the right of the address bar, or **Settings and more**
  (...) > **Apps** > **Install this site as an app**. It then has its own
  window, Start menu entry and taskbar icon. To remove it: **Settings and
  more** > **Apps** > **View apps**, then the app's **...** > **Uninstall**.
- **Google Chrome:** the install icon at the right of the address bar.
- **Edge or Chrome, windows wider than 900 pixels:** an **Install app** button
  also appears at the right of the plate index when the browser offers it.
- **iPhone or iPad (Safari):** **Share** > **Add to Home Screen**.
- **Android (Chrome):** menu (three dots) > **Add to Home screen** or
  **Install app**.

How it works (details in `site/sw.js`, which is commented line by line):
- The **service worker** (`site/sw.js`) saves the app's pages, styles,
  scripts, fonts and icons (including the review packet, `packet/`), and the
  data plates' data files, when the hub is first opened. With no connection
  the app answers from those saved copies, and the line at the top right
  reads "Offline: data as of" and the date.
- **Drawdown is never saved.** The service worker never lists, saves or
  answers anything under `drawdown/`. Opening Drawdown with no connection
  shows a short notice it makes on the spot: "Drawdown needs an internet
  connection; not available offline." and the drawdown DRAFT sentence, with
  a link back to the hub. The survey's drawdown section says the same first
  sentence.
- **Data** are always asked from the internet first, so online users see the
  newest data; the saved copy is used only when there is no connection, or
  one that does not answer within 8 seconds.
- **Updates:** each publish stamps a fingerprint of the app's own files into
  `sw.js` (`.github/scripts/stamp_service_worker.sh`). When an app file
  changed, the browser notices on the next visit, saves the new app files and
  deletes the old ones. A publish of new data alone changes nothing in
  `sw.js`, so no app file is downloaded again. A saved survey records this
  version (`app_version`); to find its code, run the script on a copy of the
  site folder of a commit: the same files give the same version.
- **A window left open** looks for newer data when it gets the focus and
  every 30 minutes (`js/shell.js`, "Newer data"). It shows them by itself, or
  offers "Newer data is available. Show it" while the visitor is typing. A
  finished survey stays as it is, with its own data time and the button
  "Newer data is available. Run this survey again: Vernon County", which
  names the report's own site. When only the hub's code is newer, the button
  reads "A newer version of the hub is available. Open it". The Site survey
  does not wait for it: a page older than the files on the site opens again
  by itself before the analysis starts, and keeps what was typed
  (`openNewer`). A page from before version 1.2 is opened again by the
  service worker (`openOldPage` in `sw.js`).
- **Python** for the Site survey (about 13 MB) is saved the first time the
  Site survey is used online, never before. After each survey, any file the
  survey used that the service worker had not saved yet (on a first visit it
  starts after the page loads) is asked for again through it, so offline a
  survey runs for the places already surveyed online. Another place needs
  other map squares, and the survey then says they are not saved. The
  analysis's own files belong to one version of the hub: after an update the
  survey has to run online once more. The survey's newer statewide
  files (`SURVEY_DATA_FILES` in `sw.js`) are saved at install.
- **Background map:** never saved whole (about 180 MB); only the pieces for
  areas already viewed. Elsewhere, offline, the data show on a plain background.
- **Live services** (USGS river trace, NOAA modeled flow, USGS current flows)
  read "not available" offline.
- The app's name, icons and colors are in `site/manifest.webmanifest`. The
  icons are drawn by `python .github/scripts/make_icons.py` (needs Pillow).

## Offline download package
For a computer with no internet connection: one zip file with the hub, its
data, chart histories and background map, plus launchers.

- **Where:** the repository's **offline-latest** release, file
  `Missouri-Water-Data-Hub-offline.zip` (about 200 MB). Link:
  `https://github.com/<owner>/<repository>/releases/download/offline-latest/Missouri-Water-Data-Hub-offline.zip`
  (also on the About plate and in README.md).
- **Not in it: Drawdown.** `offline/build_offline_zip.py` leaves out
  `site/drawdown/` whole, and stops with an error if a drawdown file would
  still get in. In the zip, both local servers answer any `/drawdown/`
  address with the same notice the service worker gives. See
  `offline/README.md`.
- **Made by:** the `offline-package` job in `pages.yml`, after each publish.
  It downloads the site package that was just published, zips it with
  `offline/build_offline_zip.py`, and replaces the file on the release with
  `.github/scripts/publish_offline_release.sh` (the old file stays
  downloadable until the new one is in place). That job alone may write to
  the repository's releases (`contents: write`); it also reads this run's site
  package (`actions: read`). The first run makes the release and its tag.
- **Using it:** unzip it, then double-click **Start Water Data Hub.bat**
  (Windows) or run `sh start.sh` (Mac or Linux). On Windows it uses Python if
  installed (`py` or `python`), otherwise Windows PowerShell (part of
  Windows). Either way a small web server starts that only this computer can
  reach (127.0.0.1 or localhost), and the browser opens the hub. Closing the
  window stops it. `README-OFFLINE.txt` in the zip says the same for the
  person using it.
- **Data date:** the data are as of the day the zip was made. They refresh
  only when a new zip is downloaded.
- **Make one by hand** (from a built site folder, for example after the
  steps above and a basemap build):
  `python offline/build_offline_zip.py site Missouri-Water-Data-Hub-offline.zip`
- **Tests:** `python -m unittest discover -s offline/tests -t . -v` (the local
  server's answers, including the pieces the map asks for and the Drawdown
  notice; the zip's contents, with no drawdown file; the manifest, icons and
  service worker lists).

## Git hooks: before each commit and each push
Turn the hooks on once on each computer:

```
git config core.hooksPath .githooks
```

or run `bash .githooks/setup.sh`, which makes the same setting, makes the
hooks runnable and downloads the secret scanner (gitleaks) into
`.githooks/bin/` (never committed). Run `setup.sh` at least once: the
commit hook stops every commit while the scanner is missing.

**Before each commit** (`.githooks/pre-commit` and `commit-msg`), three
checks look at the changes being committed and stop the commit if they find
a problem, so it never reaches the public repository:

1. **Secrets**: passwords, keys or tokens (gitleaks).
2. **Internal terms**: words that must never be published, in files and in
   the commit message.
3. **Notebooks**: Jupyter notebooks must be saved with outputs cleared.

Save the internal-terms list (the same list as the `INTERNAL_TERMS` secret,
one term per line) to `~/.config/mo-water-data-hub/internal-terms.txt`. The
list is never kept in this repository.

**Before each push** (`.githooks/pre-push`): every check,
`bash scripts/check_all.sh`. If any check fails, the push is stopped and
nothing is sent. The checks look at exactly what is being pushed. When the
pushed commit is the one checked out and you have no changes to tracked
files, they run on your files. Otherwise (changes not committed, or a push
of another commit) each pushed commit is checked out in a temporary folder
(`git worktree`, removed afterwards) and checked there; your files are not
touched. Deleting a branch or tag needs no checks. The privacy check also
reads every file version and commit message not yet on GitHub, because a
push publishes every commit on the branch: a staff name removed in a later
commit still stops the push until those commits are squashed or reworded.
The same holds for private well records (a Missouri DNR state well reference
number, or a Drawdown well square with a record id, a place finer than 3
decimals or a place other than the hub well layer's for the same well): that
part needs no private list, so it always runs, and an earlier commit that
holds them stops the push until it is squashed away.

The same secret, internal-terms and project checks run again on GitHub
(`checks.yml`), and GitHub push protection blocks known secret formats.

## Moving the repository to another GitHub organization
1. Transfer the repository in GitHub settings.
2. Update `public_url` and `repository` in `site/config.json`. Nothing else
   in the site holds the web address; all links inside the site are
   relative, and the About plate builds its download and "Report a problem"
   links from `repository`. Also update the "Download for offline use" link
   in `README.md`.
3. In the new location, turn on Pages with source **GitHub Actions**, and
   re-create the encrypted Actions secrets. The first publish there makes a
   new **offline-latest** release. If the organization limits what workflows
   may do (Settings > Actions > General > Workflow permissions), the
   `offline-package` job still works: it asks for its own permissions.
   Installed copies of the app keep the old address; people reinstall from
   the new one.
