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

## The files in this folder

| File | What it does |
|---|---|
| `serve_offline.py` | Local web server, Python standard library only. Listens on 127.0.0.1 (this computer only), answers the "range requests" the background map needs, sets file types itself, refuses other web addresses, never lists folders. Also handy in the repository: `python offline/serve_offline.py --open` serves `site/` with the map. |
| `serve_offline.ps1` | The same server in Windows PowerShell, for computers without Python. Listens on `localhost` (allowed without administrator rights). |
| `Start Water Data Hub.bat` | Windows launcher: uses Python if installed (`py`, then `python`), otherwise PowerShell (run with `-ExecutionPolicy Bypass` for that one process only), then opens the browser. |
| `start.sh` | Mac and Linux launcher (Python 3). |
| `README-OFFLINE.txt` | The plain-text guide inside the zip. `{{DATA_DATE}}` and `{{PACKAGED_DATE}}` are filled in when the zip is built. |
| `build_offline_zip.py` | Builds the zip from a built site folder. Gives the Windows files Windows line endings, marks `start.sh` as runnable, and leaves out `sw.js` (the website's service worker; the offline copy does not need one). |
| `tests/` | Tests: the server's answers (whole files and pieces), the zip's contents, and the installable app's files (manifest, icons, the service worker's lists). |

## Build it by hand

From the top folder of the repository, with a built site (the analysis
code copied in, and ideally the background map and chart histories present):

    mkdir -p site/py/analysis && cp analysis/*.py site/py/analysis/
    python offline/build_offline_zip.py site Missouri-Water-Data-Hub-offline.zip

A missing background map or chart histories gives a warning, and the zip is
still made without them.

## Run the tests

    python -m unittest discover -s offline/tests -t . -v
