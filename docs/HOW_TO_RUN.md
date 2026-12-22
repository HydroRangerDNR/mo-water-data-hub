# How to run it

## Nothing to run day to day
GitHub runs everything on its own computers:
- **Nightly data refresh** (`.github/workflows/refresh.yml`): 2:17 AM Central
  Standard Time. Downloads public data, checks it, saves changes.
- **Publish website** (`.github/workflows/pages.yml`): after each successful
  refresh and after any change to the main branch. Its second job then makes
  the offline download package and puts it on the **offline-latest** release
  (see "Offline download package" below).
- **Checks** (`.github/workflows/checks.yml`): on every change and weekly.

To see how runs went, open the repository's **Actions** tab. Green means it
worked; red means a step failed and the site kept the last good data.

## Run a refresh by hand
Actions tab, then **Nightly data refresh**, then **Run workflow**. Tick
"Download every source now" to refresh sources that are not yet due.

## Settings a reviewer may want to change
All in `analysis/query.py`, near the top: default radius (2 miles) and river
trace (30 miles), their limits, the river corridor (half a mile each side),
the private well use rate (100 gallons per person per day) and the
observation well search distance (25 miles). The 30-mile band and the
"near" flags are in `analysis/border.py`; the drawdown screening's assumed
aquifer values are in `analysis/drawdown.py` (`AQUIFER_VALUES`).

## Using the Site survey
The Site survey gathers public facts that bear on the questions in
§ 640.406 RSMo (the Water Preservation Act, 2025). It never decides a permit.
Under **Describe the scenario**: the main withdrawal point (type it, or
**Place on map**, or **Use map center**), up to 4 more withdrawal points
(**Add another withdrawal point**), an optional end use (may be outside
Missouri) and its description, the amount to compare (gallons per day) and
an optional peak rate, the months of use, the source and transport as
described, the search radius and river trace, and the opt-in **Include
screening estimate of well drawdown (assumed aquifer values)**. The report
is arranged by review question; **Open printable report (PDF)** lays it out
for paper. **Save this survey to a file** keeps the scenario, the data dates
and key facts in a small file; **Open a saved survey file** runs it again on
today's data and shows "What changed since this survey was saved". Recent
surveys are kept in the browser. Nothing leaves the device.

## Run it on your own computer (optional)
Needs Python 3.12 or later. From the top folder of the repository:

```
python -m pipeline.build_all                 (add --all to refresh every source)
python -m unittest discover -s pipeline/tests -t . -v
python -m unittest discover -s analysis/tests -t . -v
python -m unittest discover -s offline/tests -t . -v
mkdir -p site/py/analysis && cp analysis/*.py site/py/analysis/
python -m http.server --directory site 8000
```

Then open http://localhost:8000 in a browser. The background map does not
show with this simple server (it needs "range requests"); everything else works.
To see the background map too (once `site/basemap/missouri.pmtiles` has been
built with `bash .github/scripts/build_basemap.sh`), use the offline copy's
server instead, which answers range requests:

```
python offline/serve_offline.py --open
```

A copy that was not published (its `site/sw.js` says `APP_VERSION = "dev"`)
asks the server for its app files first, so changes to the code show on the
next reload. If an old version seems stuck, close the tab and open it again,
or clear the site's data in the browser (F12 > Application > Storage > Clear
site data).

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
  also appears at the right of the tab bar when the browser offers it.
- **iPhone or iPad (Safari):** **Share** > **Add to Home Screen**.
- **Android (Chrome):** menu (three dots) > **Add to Home screen** or
  **Install app**.

How it works (details in `site/sw.js`, which is commented line by line):
- The **service worker** (`site/sw.js`) saves the app's pages, styles,
  scripts, fonts and icons, and the data tabs' data files, when the hub is
  first opened. With no connection the app answers from those saved copies,
  and the line at the top right reads "Offline: data as of" and the date.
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
For a computer with no internet connection: one zip file with the whole site,
its data, chart histories and background map, plus launchers.

- **Where:** the repository's **offline-latest** release, file
  `Missouri-Water-Data-Hub-offline.zip` (about 200 MB). Link:
  `https://github.com/<owner>/<repository>/releases/download/offline-latest/Missouri-Water-Data-Hub-offline.zip`
  (also on the About tab and in README.md).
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
  server's answers, including the pieces the map asks for; the zip's
  contents; the manifest, icons and service worker lists).

## Safety checks before each commit (git hooks)
Three checks run on your own computer every time you commit, and stop the
commit if they find a problem, so it never reaches the public repository:

1. **Secrets**: passwords, keys or tokens (gitleaks).
2. **Internal terms**: words that must never be published, in files and in
   the commit message.
3. **Notebooks**: Jupyter notebooks must be saved with outputs cleared.

Set up once on each computer: `bash .githooks/setup.sh`. Then save the
internal-terms list (the same list as the `INTERNAL_TERMS` secret, one term
per line) to `~/.config/mo-water-data-hub/internal-terms.txt`. The list is
never kept in this repository. The same secret and internal-terms checks run
again on GitHub (`checks.yml`), and GitHub push protection blocks known
secret formats.

## Moving the repository to another GitHub organization
1. Transfer the repository in GitHub settings.
2. Update `public_url` and `repository` in `site/config.json`. Nothing else
   in the site holds the web address; all links inside the site are
   relative, and the About tab builds its download and "Report a problem"
   links from `repository`. Also update the "Download for offline use" link
   in `README.md`.
3. In the new location, turn on Pages with source **GitHub Actions**, and
   re-create the encrypted Actions secrets. The first publish there makes a
   new **offline-latest** release. If the organization limits what workflows
   may do (Settings > Actions > General > Workflow permissions), the
   `offline-package` job still works: it asks for its own permissions.
   Installed copies of the app keep the old address; people reinstall from
   the new one.
