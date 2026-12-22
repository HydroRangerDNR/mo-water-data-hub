# Missouri Water Data Hub

**MoDNR Water Resources Center public-data pilot**

Live site: see `public_url` in [`site/config.json`](site/config.json).

## What it will do
A visitor describes a scenario in Missouri (a withdrawal point placed on the
map or typed as a latitude and longitude, up to 4 more withdrawal points, an
optional end use, an amount to compare and the months of use), sets a search
radius and a downstream distance, and gets a site survey report on screen and
as a PDF. The survey gathers the public facts that bear on the questions in
§ 640.406 RSMo (the Water Preservation Act, 2025), arranged by review
question; it never decides a permit. A survey can be saved to a file on the
visitor's device, opened again, rerun and compared. The report covers:

- **Available water**: streamflow, groundwater levels, reservoirs and drought.
- **Existing uses**: dams, power plants and their water use, wells, people and
  public water service.
- **Site location**: county, watershed, aquifer and alluvium, and karst.

The analysis runs as Python inside the visitor's own web browser
(using Pyodide). There is no application server and no database. The site
uses public data only.

## Use it as an app, or offline
- **Install it as an app.** In Microsoft Edge on a computer, open the site and
  select the **App available** icon in the address bar (or **Settings and
  more** (...) > **Apps** > **Install this site as an app**); in Google Chrome,
  the install icon in the address bar; on a phone, **Add to Home Screen**. The
  app opens in its own window and also works with no connection, showing the
  data it last downloaded ("Offline: data as of" and the date, at the top right).
- **Download for offline use.**
  [Missouri-Water-Data-Hub-offline.zip](https://github.com/HydroRangerDNR/mo-water-data-hub/releases/download/offline-latest/Missouri-Water-Data-Hub-offline.zip)
  (about 200 MB, mostly the background map): the whole site for a computer
  with no internet connection. Unzip it, then double-click
  **Start Water Data Hub.bat** (Windows; uses Python if installed, otherwise
  Windows PowerShell) or run `start.sh` (Mac or Linux). Its data are as of the
  day it is downloaded. A new copy replaces it each time the site is published
  (every night), on the repository's **offline-latest** release. The About tab
  links to it too. See [offline/README.md](offline/README.md).

## How it works
| Part | Where | What it does |
|---|---|---|
| `site/` | Published to GitHub Pages | The web page, map, styles and data files, and the app manifest and service worker for installing and offline use |
| `pipeline/` | GitHub Actions, nightly | One script per public data source; writes to `site/data/` |
| `analysis/` | Browser and nightly job | The query steps, in plain Python |
| `offline/` | Publish job and your computer | The offline download package: its small local web servers, launchers and the script that builds the zip |
| `.github/workflows/` | GitHub Actions | `refresh.yml` (nightly data), `pages.yml` (publish, and the offline download package), `checks.yml` (safety checks) |
| `docs/` | This repository | Data sources, how to run it, and the review packet |

## Status
Working pilot. A visitor can run a site survey and get the on-screen report,
a printable PDF report and a CSV of every table. See
[docs/HOW_TO_RUN.md](docs/HOW_TO_RUN.md),
[docs/DATA_SOURCES.md](docs/DATA_SOURCES.md) and
[docs/DATA_CONTRACT.md](docs/DATA_CONTRACT.md).

## Sample site
The Missouri River near Sugar Creek (39.13274, -94.43694), 1,000,000 gallons
per day, 2-mile radius, 30 river miles. The automated test
`analysis/tests/test_sugar_creek.py` checks that the query finds the reference
streamgages, dams and observation wells, at the reference distances.

## Rules this project follows
- Public data only. No private well owner names or addresses.
- No passwords, keys or tokens in the repository. If a data source ever
  needs a key, it is stored as an encrypted GitHub Actions secret.
- All code is commented so a reviewer without a coding background can follow it.
- Accessibility: WCAG 2.2 Level AA. Every map action has a non-map way to do it,
  and every result appears in a table.
- All links inside the site are relative, so the repository can move to
  another GitHub organization without breaking the site. (The download link
  above is the one absolute link to update after a move; see
  [docs/HOW_TO_RUN.md](docs/HOW_TO_RUN.md).)
