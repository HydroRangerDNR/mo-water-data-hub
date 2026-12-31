# Offline download package

The files in this folder turn the published website into one zip file,
`Missouri-Water-Data-Hub-offline.zip`, that runs the whole hub on a
computer with no internet connection. The publish workflow
(`.github/workflows/pages.yml`, job `offline-package`) builds it after each
publish and puts it on the repository's **offline-latest** release:

https://github.com/HydroRangerDNR/mo-water-data-hub/releases/download/offline-latest/Missouri-Water-Data-Hub-offline.zip

The About tab links to the same file, using `repository` in
`site/config.json`, so its link follows the repository if it moves.

## What is in the zip

    Missouri-Water-Data-Hub/
        Start Water Data Hub.bat   starts it on Windows (double-click)
        start.sh                   starts it on a Mac or Linux (sh start.sh)
        README-OFFLINE.txt         for the person using it: what it is, how to start and stop it
        server/serve_offline.py    the small local web server (Python)
        server/serve_offline.ps1   the same, for Windows computers without Python
        site/                      the published website, with its data, chart
                                   histories and background map

About 200 MB, mostly the background map. The data are as of the day the zip
was made (README-OFFLINE.txt gives the date, and the hub's header says
"Offline: data as of" and the date).

## What is not in the zip: Plate 8, Drawdown

Plate 8 (Drawdown) and section 7.4 of the Site survey need an internet
connection. The drawdown tool lives in `site/drawdown/` (about 170 MB with its
data and map), loads its data only when the plate opens, and is never part of
the offline copy or the installed app's saved files:

- `build_offline_zip.py` leaves out `site/drawdown/` whole. It stops with an
  error if any `drawdown/` file would still enter the zip: it checks the list
  of files before writing and reads the finished zip back (and deletes a zip
  that fails).
- In the zip, both local servers answer any address under `/drawdown/` with a
  short page instead of a bare 404 (status 404, so scripts and data requests
  fail plainly): "Drawdown needs an internet connection; not available
  offline." and the drawdown draft sentence, "DRAFT. This drawdown tool is
  still being built and checked. Its results are not to be used for any
  purpose yet.", with a link back to the hub. In the repository, where
  `site/drawdown/` is present, `serve_offline.py` hands out its files as usual.
- The website's service worker (`site/sw.js`) never lists, saves or answers
  drawdown files; the browser fetches them itself. Opening a drawdown page
  with no connection gets the same two sentences on a page the service worker
  makes on the spot (status 503) and never saves.
- Section 7.4 of the survey says "Drawdown needs an internet connection; not
  available offline." when the engine cannot be loaded.

## The files in this folder

| File | What it does |
|---|---|
| `serve_offline.py` | Local web server, Python standard library only. Listens on 127.0.0.1 (this computer only), answers the "range requests" the background map needs, sets file types itself, refuses other web addresses, never lists folders, and answers missing `/drawdown/` files with the Plate 8 notice. Also handy in the repository: `python offline/serve_offline.py --open` serves `site/` with the map. |
| `serve_offline.ps1` | The same server in Windows PowerShell, for computers without Python, with the same Plate 8 notice word for word. Listens on `localhost` (allowed without administrator rights). |
| `Start Water Data Hub.bat` | Windows launcher: uses Python if installed (`py`, then `python`), otherwise PowerShell (run with `-ExecutionPolicy Bypass` for that one process only), then opens the browser. |
| `start.sh` | Mac and Linux launcher (Python 3). |
| `README-OFFLINE.txt` | The plain-text guide inside the zip. `{{DATA_DATE}}` and `{{PACKAGED_DATE}}` are filled in when the zip is built. |
| `build_offline_zip.py` | Builds the zip from a built site folder. Gives the Windows files Windows line endings, marks `start.sh` as runnable, and leaves out `sw.js` (the website's service worker; the offline copy does not need one) and Plate 8's `drawdown/` folder (it fails loudly if a drawdown file would enter the zip). |
| `tests/` | Tests: the server's answers (whole files and pieces), the zip's contents, the installable app's files (manifest, icons, the service worker's lists, every page, script, stylesheet and font the hub's pages load), and `test_drawdown_excluded.py`: drawdown stays out of the service worker's lists and saved copies, out of a zip built from `site/`, and both servers give the Plate 8 notice. `scripts/check_all.sh` runs them in its offline-exclusions check. |

## Build it by hand

From the top folder of the repository, with a built site (the analysis
code copied in, and ideally the background map and chart histories present):

    mkdir -p site/py/analysis && cp analysis/*.py site/py/analysis/
    python offline/build_offline_zip.py site Missouri-Water-Data-Hub-offline.zip

A missing background map or chart histories gives a warning, and the zip is
still made without them.

## Run the tests

    python -m unittest discover -s offline/tests -t . -v
