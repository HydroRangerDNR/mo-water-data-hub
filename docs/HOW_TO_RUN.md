# How to run it

The whole project is a DRAFT. The sitewide notice reads:

> DRAFT. This site is a draft built from public data. It is not to be used for any purpose yet.

## Nothing to run day to day
GitHub runs everything on its own computers:
- **Nightly data refresh** (`.github/workflows/refresh.yml`): 2:17 AM Central
  Standard Time. Downloads public data, checks it, saves changes.
- **Checks** (`.github/workflows/checks.yml`): on every push and pull request,
  and weekly. Its `check-all` job runs `bash scripts/check_all.sh`, the same
  14 checks as the pre-push hook (see "Every check, in one run" below), and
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
worked; red means a step failed and the site kept the last good data.

## Run a refresh by hand
Actions tab, then **Nightly data refresh**, then **Run workflow**. Tick
"Download every source now" to refresh sources that are not yet due.

## Settings a reviewer may want to change
- **Site survey** (`analysis/query.py`, near the top): default radius (2
  miles) and river trace (30 miles), their limits, the river corridor (half
  a mile each side), the private well use rate (100 gallons per person per
  day) and the observation well search distance (25 miles). The 30-mile
  band and the "near" flags are in `analysis/border.py`.
- **Drawdown** (Plate 8 and survey section 7.4): the county aquifer values
  are in `site/drawdown/data/values/county_values.json`, which a program
  makes from the DNR county workbook (see "The drawdown values file" below);
  never edit it by hand. The engine's settings are in
  `site/drawdown/engine/` (`site/drawdown/engine/ENGINE.md` names each
  file). Any change that can change a number also changes `ENGINE_VERSION`
  in `site/drawdown/engine/version.js`.
- The older Python drawdown screening (`analysis/drawdown.py`, with its
  assumed values in `AQUIFER_VALUES`) is kept with its tests, but the survey
  no longer asks for it: section 7.4 uses Plate 8's engine.

## Using the Site survey (Plate 7)
The Site survey gathers public facts that bear on the questions in
§ 640.406 RSMo (the Water Preservation Act, 2025). It never decides a permit.

The scenario is written as a sentence whose underlined words are the form's
fields: the amount to compare (gallons a day), the main withdrawal point
(type it, or **Place on map**, or **Use map center**), the months of use,
the search radius and the river trace. **Change more** holds up to 4 more
withdrawal points (**Add another withdrawal point**), an optional end use
(may be outside Missouri) and its description, an optional peak rate, and
the source and transport as described. The line **Include section 7.4,
drawdown (draft)** turns on section 7.4: a well depth (blank lets the
drawdown engine suggest one) and the days of pumping (blank: the months of
use at 30.4 days a month, or 180 days for all 12 months). Then **Run site
survey**.

The report is arranged by review question, in sections 7.1 to 7.9. Section
7.4 shows the worst case (low transmissivity), the central value with its
range, the evidence rating and whether a site test is needed, with a ring
map and a drop profile, and **Open in Drawdown**, which opens Plate 8 at the
same place with the same amount, days and depth. Plate 8's **Return to
Plate 7** comes back to the survey at section 7.4.

**Open printable report (PDF)** lays the report out for paper.
**Review packet and run receipt** opens the printable review packet in a new
tab and offers the run receipt link (see "Review packet and run receipt"
below). **Save this survey to a file** keeps the scenario, the data dates
and key facts in a small file; **Open a saved survey** runs it again on
today's data and shows "What changed since this survey was saved". Recent
surveys are kept in the browser. Nothing leaves the device.

## Using Plate 8, Drawdown
Plate 8 is its own page, `drawdown/index.html`, linked from the plate index
("8 Drawdown", with its Draft stamp). Its screens, named across the top:
**Statewide** (the 3D block of Missouri's rock, with the cut depth, the rock
shares, "Ask next" and starting sites), **This site** (the editable
sentence and dials, the cutaway with the cone, the rings map, neighbor
wells, the time player and the deeper questions), **Report** (the one-page
brief and the longer printed reports) and **How this was made** (with
**Methods and math**, the printable methods page `drawdown/methods.html`).
Every screen shows the drawdown DRAFT sentence:

> DRAFT. This drawdown tool is still being built and checked. Its results are not to be used for any purpose yet.

A site can be opened by its address, for example
`drawdown/index.html#/site?lat=38.0191&lon=-94.2937&depth=1050&rate=1000000&days=180`
(rate in gallons a day, depth in feet; leave `depth` out to let the tool
choose).

## Review packet and run receipt
On the Site survey report and on a Plate 8 site result, **Review packet and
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

Then open http://localhost:8000 in a browser. Plate 8 is at
http://localhost:8000/drawdown/index.html.

**Copy the analysis files after each change to `analysis/`.** The Site
survey loads its Python from `site/py/analysis/`, which is not committed
(the publish step copies `analysis/*.py` there). Without the copy, Plate 7
cannot run a survey; the other plates and Plate 8 still work.

The hub's background map does not show with this simple server (it needs
"range requests"); everything else works. Plate 8's own map base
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
bash scripts/check_all.sh                     all 14 checks, in order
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
- `CHECK_DATA_AGE=1`: the pipeline-tests check counts the ten data-date
  tests even when the committed data is more than a day old (see below).
  The publish after a nightly refresh sets it.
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
  never committed: the nightly job keeps them in GitHub's Actions cache and
  hands them to the publish job. On your own computer the folder is absent,
  so plain `unittest` reports those eight as 6 failures and 2 errors
  (`test_lakes.TestLakeHistory`, three tests; the history tests of
  `test_obs_wells` and `test_streamgages`, five tests). `check_all.sh`
  reports exactly those eight as SKIP when, and only when, the folder is
  absent; any other failure still fails. On GitHub the cache is restored
  first, and all of them must pass.
- **Pipeline tests, the data-date tests.** Ten pipeline tests compare the
  committed data's dates with today (the `test_dates` tests of corps
  reservoirs, drought by county, lakes, lake groups, observation wells and
  streamgages; Gavins Point; the drought map and state weeks; the drought
  declarations check date). They were written for the nightly run, right
  after the download. When `site/data/manifest.json` says the data was
  refreshed more than a day ago, `check_all.sh` reports exactly those ten as
  SKIP, says how old the data is, and says to merge `main` or run the
  nightly refresh. With fresh data, or `CHECK_DATA_AGE=1`, they must pass.
  `refresh.yml` runs them on every fresh download, and `pages.yml` sets
  `CHECK_DATA_AGE=1` for the publish that follows a nightly refresh.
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
  python3 scripts/ui_check.py "index.html#/overview" "drawdown/index.html" --text "Plate 1" --shots /tmp/shots
  python3 scripts/ui_check.py "drawdown/index.html#/report?lat=38.0191&lon=-94.2937&depth=1050&rate=1000000&days=180" \
      --each ".sheet" --text "DRAFT. This drawdown tool is still being built and checked. Its results are not to be used for any purpose yet." --min-px 9
  ```

- **`tests/ui/`**, one scenario test per part, each run as
  `python3 tests/ui/<file> [--shots DIR]`:
  `test_agreement.py` (the first-visit agreement box on the four pages that
  carry it), `test_survey_handoff.py` (section 7.4 and the trip to Plate 8
  and back), `test_packet.py` (the review packet, reopening a run receipt
  and re-checking it, for both kinds of run), `test_deeper.py` (Plate 8's
  four deeper questions) and `test_router.py` (Plate 8 addresses that arrive
  while a screen is still opening: a run receipt or a site address just after
  the statewide screen, and Back just after Statewide).
- **Accessibility scan** (`.github/a11y/scan.mjs`, axe-core): with the site
  served on http://127.0.0.1:8000, `cd .github/a11y`, `npm ci
  --ignore-scripts`, `npx playwright install chromium`, `node scan.mjs`.
  `SCAN_PARTS=plate8` scans only Plate 8, the packet and the methods page.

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
- **Plate 8 is never saved.** The service worker never lists, saves or
  answers anything under `drawdown/`. Opening Plate 8 with no connection
  shows a short notice it makes on the spot: "Drawdown needs an internet
  connection; not available offline." and the drawdown DRAFT sentence, with
  a link back to the hub. Section 7.4 says the same first sentence.
- **Data** are always asked from the internet first, so online users see the
  newest data; the saved copy is used only when there is no connection.
- **Updates:** each publish stamps the commit id into `sw.js`
  (`.github/scripts/stamp_service_worker.sh`). The browser notices the change
  on the next visit, saves the new app files and deletes the old ones.
- **Python** for the Site survey (about 13 MB) is saved the first time the
  Site survey is used online, never before. After each survey, any file the
  survey used that the service worker had not saved yet (on a first visit it
  starts after the page loads) is asked for again through it, so a survey
  also runs offline after one online visit. The survey's newer statewide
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
- **Not in it: Plate 8.** `offline/build_offline_zip.py` leaves out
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
  server's answers, including the pieces the map asks for and the Plate 8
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
number, or a Plate 8 well square with a record id, a place finer than 3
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
