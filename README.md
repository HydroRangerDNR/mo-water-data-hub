# Missouri Water Data Hub

> DRAFT. This site is a draft built from public data. It is not to be used for any purpose yet.

**MoDNR Water Resources Center public-data pilot. Status: DRAFT.**

Live site: see `public_url` in [`site/config.json`](site/config.json).

## What it is
The hub is a State water atlas: a set of tabs about Missouri's water,
built from public data and refreshed every day by 7:00 AM Central.
Streamflow is refreshed about every 4 hours, and a new U.S. Drought Monitor
map appears the Thursday it comes out.

| Tab | What it shows |
|---|---|
| Overview | Statewide water conditions on one map, with the latest from each tab |
| Lakes | How full each large lake's conservation pool is, back to a year ago |
| Lake groups | Lakes added up statewide, by river basin and by Corps district, and the Upper Missouri River reservoirs |
| Streamflow | Flow at each streamgage compared with the same day in past years |
| Groundwater | Water levels in observation wells and their 30-day trends |
| Drought | The U.S. Drought Monitor category in each county, and two years of statewide drought |
| Site survey | A report on the public water facts near any point, arranged by the questions in § 640.406 RSMo |
| Drawdown (draft) | How far one pumping well could lower the water in wells nearby; its own page (below) |
| About | The data, methods, accessibility and the draft notice |

Every tab but Drawdown is a view of one page, `site/index.html`.

**Drawdown** is the drawdown tool: how far one pumping well could
lower the water in wells nearby. It lives on its own page,
`site/drawdown/index.html`, with its own look and its own data, which load
only when it is opened. It is not part of the offline download or the
installed app. Every drawdown screen, the Site survey's drawdown section
(section 5) and every printed drawdown or survey report page carries this sentence:

> DRAFT. This drawdown tool is still being built and checked. Its results are not to be used for any purpose yet.

The county aquifer values the tool uses come from the DNR county workbook,
reviewed by Missouri Geological Survey staff. The math, the rules for the
values and two worked cases are in
[docs/METHODS_DRAWDOWN.md](docs/METHODS_DRAWDOWN.md), for technical
reviewers; Drawdown links to a printable copy of it ("Methods and math").

### The Site survey
A visitor describes a scenario in Missouri (a withdrawal point placed on the
map or typed as a latitude and longitude, up to 4 more withdrawal points, an
optional end use, an amount to compare and the months of use), sets a search
radius and a downstream distance, and gets a site survey report on screen and
as a PDF. The survey gathers the public facts that bear on the questions in
§ 640.406 RSMo (the Water Preservation Act, 2025): a one-page summary first,
then sections 1 to 6 and the appendices; it never decides a permit. Section 5
(drawdown) is optional and uses the same engine as the Drawdown tab, with an
"Open in Drawdown" link to it and a link back. A survey can
be saved to a file on the visitor's device, opened again, rerun and compared.

### Review packet and run receipt
On the Site survey report and on a Drawdown site result, the **Review packet
and run receipt** button builds a printable review packet (inputs, results,
data dates, engine and values versions, sources and the DRAFT notice) and a
run receipt: a link that holds the run itself. Opening the link reopens the
same run, and **Re-check with today's data** runs it again and shows what
changed, side by side. All of it happens in the visitor's browser; there is
no server.

### First-visit agreement
On a first visit, a short notice says the site is a draft built from public
data and is not to be used for any purpose yet. The visitor clicks
**I agree** to continue. The answer is kept only in that browser
(`localStorage`), nothing is tracked, and the notice shows again only when
its wording changes.

The survey's analysis runs as Python inside the visitor's own web browser
(using Pyodide); Drawdown's engine is plain JavaScript in the browser. There
is no application server and no database. The site uses public data only.

## Use it as an app, or offline
- **Install it as an app.** In Microsoft Edge on a computer, open the site and
  select the **App available** icon in the address bar (or **Settings and
  more** (...) > **Apps** > **Install this site as an app**); in Google Chrome,
  the install icon in the address bar; on a phone, **Add to Home Screen**. The
  app opens in its own window and also works with no connection, showing the
  data it last downloaded ("Offline: data as of" and the date, at the top right).
- **Download for offline use.**
  [Missouri-Water-Data-Hub-offline.zip](https://github.com/HydroRangerDNR/mo-water-data-hub/releases/download/offline-latest/Missouri-Water-Data-Hub-offline.zip)
  (about 200 MB, mostly the background map): the hub for a computer
  with no internet connection. Unzip it, then double-click
  **Start Water Data Hub.bat** (Windows; uses Python if installed, otherwise
  Windows PowerShell) or run `start.sh` (Mac or Linux). Its data are as of the
  day it is downloaded. A new copy replaces it each time the site is published
  (after every data refresh), on the repository's **offline-latest** release. The About
  tab links to it too. See [offline/README.md](offline/README.md).
- **Drawdown needs an internet connection.** Neither the installed app nor the
  offline download holds Drawdown or its data. Offline, Drawdown and the
  survey's drawdown section say "Drawdown needs an internet connection; not available offline."

## How it works
| Part | Where | What it does |
|---|---|---|
| `site/` | Published to GitHub Pages | The atlas pages, maps, styles and data files, and the app manifest and service worker for installing and offline use |
| `site/drawdown/` | Published to GitHub Pages | The drawdown tool, its engine (`engine/`) and its data; never in the offline copy |
| `site/packet/` | Published to GitHub Pages | The review packet and run receipt, shared by the Site survey and Drawdown |
| `pipeline/` | GitHub Actions, several times a day | One script per public data source; writes to `site/data/` |
| `pipeline/drawdown_values/` | A maintainer's computer (its tests also run on GitHub Actions) | Reads the DNR county workbook and writes Drawdown's county values file, with the workbook cell of every number |
| `analysis/` | Browser and data refresh | The Site survey's query steps, in plain Python |
| `offline/` | Publish job and your computer | The offline download package: its small local web servers, launchers and the script that builds the zip |
| `scripts/` | Your computer and GitHub Actions | `check_all.sh` and its checks, and the browser check `ui_check.py` |
| `.githooks/` | Your computer | The commit and pre-push hooks |
| `.github/workflows/` | GitHub Actions | `refresh.yml` (data refresh), `pages.yml` (publish, and the offline download package), `checks.yml` (every check) |
| `docs/` | This repository | Data sources, how to run it, methods and the review packet |

## Checks
Every check of the project runs from one script, from the top folder of the
repository:

```
bash scripts/check_all.sh                         run all 16 checks, in order
bash scripts/check_all.sh --list                  name each check and what it looks at
bash scripts/check_all.sh --only links,disclaimers   run only the named checks
```

Each check prints PASS, FAIL or SKIP with a short reason. The script runs
all of them, then stops with an error if any failed. The checks are: the
pipeline tests, the analysis and offline tests, the drawdown engine tests
(`node --test`, with the golden math cases), the review packet and run
receipt tests, the drawdown rules tests, the golden cases (Vernon County and
Rolla, the 115-county sweep and the published pumping measurements, which
are run again and must give back their recorded numbers), the DRAFT
notices, the agreement box, no em dash in site text or public docs, no file
over 95 MB, the offline exclusions, privacy (also in commits not yet
pushed), links, the methods page, the browser tests, and the list of what
guards each version 1.2 change
([scripts/checks/V12_COVERAGE.md](scripts/checks/V12_COVERAGE.md)). A full
run took 6 minutes on a two-processor computer with five browser test files;
each further file adds about half a minute.

**The browser tests.** The `browser-tests` check runs every
`tests/ui/test_*.py` in Chromium, two at a time, and prints one line for each
file. A new file joins by its name; there is no list to update. They need
Playwright for Python on the computer; without it the check says SKIP and
why:

```
python -m pip install playwright
python -m playwright install chromium
```

A file is run a second time only when Chromium itself did not start, never
because a check failed. Run one file by hand with, for example,
`python3 tests/ui/test_router.py`.

**Old data on a branch.** Some pipeline tests check how old a source's data
is. When that source is overdue for a refresh (a daily one downloaded more
than a day ago), the checks report them as SKIP with its age, so a code change
is not stopped by old data. Merge `main` (or let the data refresh run) to
bring the data up to date. The full daily refresh, and the publish after it,
count all of them, except for a source that could not be refreshed and kept its
last good files.

**The DNR county workbook.** The rules tests reproduce the workbook's low,
central and high values and ratings on all 360 Aquifer Values rows only
when the workbook is on the computer:

```
MGS_WORKBOOK=/path/to/the/workbook.xlsx bash scripts/check_all.sh
```

The workbook is never committed (`*.xlsx` is in `.gitignore`, and the
file-size check fails on any `.xlsx`). Without it, the workbook tests skip
and say so, and the other tests check the committed record of the last
reproduction instead.

**Before every push.** Turn on the project's Git hooks once on each
computer:

```
git config core.hooksPath .githooks
```

Then `.githooks/pre-push` runs `bash scripts/check_all.sh` before each
push, and stops the push if any check fails. It checks exactly what is
being pushed: when you push a commit other than the one checked out, or
have changes that are not committed, it checks the pushed commit in a
temporary copy (a `git worktree`, removed afterwards), not your files. Run `bash .githooks/setup.sh`
once as well: it makes the same setting and downloads the secret scanner
that the commit hook (`.githooks/pre-commit`) needs; without the scanner
the commit hook stops every commit and says to run it.

**On GitHub.** The Checks workflow (`.github/workflows/checks.yml`) runs the
same `scripts/check_all.sh` on every push and pull request, and weekly, and
there it also reruns the whole 115-county sweep. Other jobs run the tests of
the checks and of the workflow files, and the browser tests: the `ui-tests`
job runs the same `browser-tests` check, which the main run skips there. The
publish workflow (`.github/workflows/pages.yml`) runs it again on the exact
commit it is about to publish, and publishes to GitHub Pages only after
every check passes. If a check fails, nothing is published and the live site
keeps the last version that passed.

More in [docs/HOW_TO_RUN.md](docs/HOW_TO_RUN.md).

## Documents
- [docs/HOW_TO_RUN.md](docs/HOW_TO_RUN.md): running it locally, the tests and the browser checks
- [docs/METHODS_DRAWDOWN.md](docs/METHODS_DRAWDOWN.md): the drawdown math, rules A to I and worked cases
- [docs/METHODS.md](docs/METHODS.md): how the Site survey measures and computes its parts
- [docs/FRONTEND.md](docs/FRONTEND.md): how the pages are put together
- [docs/SURVEY_CONTRACT.md](docs/SURVEY_CONTRACT.md): what goes into the Site survey and its drawdown section, and what comes out
- [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md) and [docs/DATA_CONTRACT.md](docs/DATA_CONTRACT.md): every data source and file
- [docs/packet/README.md](docs/packet/README.md): the review packet for the sponsor
- [DESIGN.md](DESIGN.md): the atlas design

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
