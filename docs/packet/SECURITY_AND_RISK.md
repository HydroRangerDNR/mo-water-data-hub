# Security, risk and hosting

The project's status is DRAFT:

> DRAFT. This site is a draft built from public data. It is not to be used for any purpose yet.

## Architecture and data flow
1. **GitHub Actions (several times a day):** downloads public data from public web
   services, checks it, and saves static files in `site/data/`.
2. **GitHub Pages:** serves the static site (HTML, CSS, JavaScript, data
   files, the Pyodide Python runtime, the background map file, and Drawdown's
   page, engine and data in `site/drawdown/`). It publishes only after every
   project check passes on the exact commit being published.
3. **Visitor's browser:** runs the Site survey's analysis in Python
   (Pyodide) and asks up to four public services for live data: USGS NLDI
   (river trace), NOAA National Water Prediction Service (modeled flow), the
   USGS Water Data API (latest gage readings) and, on a stream without a
   gage, USGS StreamStats (low flow). Drawdown and the survey's section 5 run
   the drawdown engine in JavaScript, in the browser, on files from the
   site itself; they ask no outside service. The review packet page asks
   none either.

Nothing is sent back to the site or the Department. There is no login, no
form submission to a server, no cookies and no analytics. What the browser
keeps, and where:

| What | Where | Why |
|---|---|---|
| The finished survey report | Session storage, this browser tab only (`wdh-last-report`) | So the printable report page can show it |
| The choices on the open tab and what is typed in the survey form | Session storage, this browser tab only (`wdh-carried`), only while the page opens again with newer files: after the button that offers them, or before the Site survey starts | So a page that opens again with the hub's newer files keeps them |
| Saved surveys, if the visitor saves one | IndexedDB (or local storage) on this device, up to 20; and a file the visitor downloads | "Recent surveys on this device" and reopening a survey |
| The first-visit agreement | Local storage, `wdh-agreement`, holding only the agreement's version | So the notice shows again only when its wording changes |
| A first-use hint on Drawdown | Local storage, `mwdh-used` = "yes" | So the hint about changing a number stops showing once used |
| Saved app files and data | The service worker's cache (see below) | Installed app and offline use |

None of these holds personal data, and none is sent anywhere.

## The first-visit agreement
On a first visit, a modal notice says the site is a draft built from public
data and is not to be used for any purpose yet, and the visitor clicks "I
agree" to continue (`site/js/agreement.js`). The answer is the agreement's
version, kept only in that browser's local storage. The script makes no
network request: nothing about who agreed, or when, leaves the browser, and
nothing is tracked. It shows again only when the version changes, or on
each visit where the browser blocks local storage. Pages also carry a
`<noscript>` notice for visitors without JavaScript.

## Review packet and run receipt
On the Site survey report and a Drawdown site result, "Review packet and run
receipt" builds a printable packet and a run receipt link
(`site/packet/`).

- **Client-side only.** The receipt is made and read in the browser. The
  run (inputs, key results, data dates, engine and values versions, sources)
  is compressed and encoded into the part of the link after `#`, which
  browsers do not send to the web server, so the published site never
  receives it. There is no server, database or upload.
- **Encoded, not encrypted.** Anyone who has a receipt link can read the run
  in it: the scenario's location and amount and its results. It holds only
  what the visitor entered and public-data results. Share it as you would
  the packet itself.
- **Damage is caught, not authorship.** The receipt carries a check number
  (the first 16 hex digits of the run's SHA-256), so a link cut short or
  changed in copying is reported in plain words instead of opening a wrong
  run. It is not a signature: it does not prove who made a run. "Re-check
  with today's data" reruns the same inputs with today's data and engine,
  which is how a reviewer confirms the results.
- **A receipt can come from anyone.** Every value from a receipt is set on
  the page as text, never as HTML; the comparison table escapes every value;
  only `http` and `https` addresses become links. Damaged, cut-short,
  wrong-kind and HTML-carrying receipts are tested
  (`tests/ui/test_packet.py`, `tests/packet/`).

## Drawdown
- Its own page (`site/drawdown/index.html`) with its own
  Content-Security-Policy: scripts, fonts and data from the site only
  (`connect-src 'self'`), no inline script; images also from the page
  itself (`data:` and `blob:`).
- Its libraries are served from the site: three.js and MapLibre GL JS, with
  their licenses. Its map base is plain files in `site/drawdown/basemap/`.
- Its county aquifer values come from the DNR county workbook, reviewed by
  Missouri Geological Survey staff. The workbook is never committed (`*.xlsx`
  is in `.gitignore` and the file-size check fails on any workbook file),
  because its Pump Tests sheet holds per-well internal test analyses. Only
  county-level values, ratings, sources by report name and cell references
  are published, and a privacy scan of the values file runs in the checks.
- The publish step leaves out the tool's developer tools and engine tests
  (`site/drawdown/tools/`, `site/drawdown/engine/tests/`) and the two data
  files only they read (`site/drawdown/data/valleys.geojson` and
  `site/drawdown/data/counties.geojson`), and fails if any private folder or
  workbook file would be published.
- Every drawdown view and report page carries the sentence: "DRAFT. This drawdown tool is still being built and checked. Its results are not to be used for any purpose yet."

## Installed app and offline use
The hub can be installed as an app (a "progressive web app") and opened
without a connection. Two files do this: `site/manifest.webmanifest` (the
app's name, icons and colors) and `site/sw.js` (the service worker).

- **What is saved, and where:** copies of the site's own public files, in
  the browser's storage on the visitor's computer or phone: the app files
  (pages, styles, scripts, fonts, icons, and the review packet's files), the
  data plates' data files, other data files and chart histories once
  viewed, Python for the Site survey once it has been used (about 13 MB),
  and pieces of the background map for areas already viewed (at most 1,500
  pieces). No personal data, no survey inputs or results (those stay in
  session storage, as before), no cookies.
- **Drawdown is never saved.** The service worker never lists, saves or
  answers anything under `drawdown/`; offline, a drawdown page gets a short
  notice made on the spot ("Drawdown needs an internet connection; not
  available offline."). The `offline-exclusions` check proves it.
- **Nothing leaves the computer.** The service worker only answers the site's
  own requests from those copies. It does not touch requests to other
  websites (the live public services work as before online and read
  "not available" offline), and it sends nothing anywhere.
- **Fresh data:** data files are always requested from the site first; the
  saved copy is used only when there is no connection, or one that does not
  answer within 8 seconds, and the page then says
  "Offline: data as of" and the date.
- **Updates and removal:** a publish that changes the app's own files
  stamps a new version into `sw.js`; browsers then replace the saved app
  files. A publish of new data alone does not. Uninstalling the app, or
  clearing the site's data in the browser, deletes every saved copy.
- **Security policy:** the hub's pages allow a service worker, Python's
  worker (`js/engine-worker.js`) and a manifest only from the site itself
  (`worker-src 'self'`, `manifest-src 'self'`). The policy covers the pages,
  not the code inside a worker; see "Hosting configuration".

## Offline download package
A zip file of the published hub (with data, chart histories and the
background map) plus launchers, for computers with no internet connection
(`offline/`, about 200 MB). It is rebuilt after each publish and kept as the
one file on the repository's **offline-latest** GitHub release. It leaves
out Drawdown (`site/drawdown/`) whole; the build stops with an error if a
drawdown file would get in.

- **Local web server, this computer only:** the launcher starts a small web
  server, `serve_offline.py` (Python standard library only) or, on Windows
  without Python, `serve_offline.ps1` (Windows PowerShell). The Python server
  listens on 127.0.0.1; the PowerShell server on `localhost` (the form
  Windows allows without administrator rights). Neither can be reached from
  another computer. Both also refuse requests made under any other web
  address (a guard against websites that try to reach local servers).
- **Read-only:** the servers hand out the site's files only (no folder
  listings, nothing outside the site folder, no uploads or changes).
- **No data leaves the computer.** The only outside requests are the Site
  survey's live public services, made by the browser when a
  connection exists, exactly as on the website.
- **Windows execution policy:** the launcher runs the PowerShell server with
  `-ExecutionPolicy Bypass` for that one process only; no computer setting
  is changed. Windows may show "Windows protected your PC" for a downloaded
  file; the README inside the zip explains it. All launchers and servers are
  plain text and commented, so they can be read before running.
- **No service worker** is included in the package (`sw.js` is left out), so
  nothing stays behind in the browser on the computer's own address.
- **Publishing permission:** only the `offline-package` job in `pages.yml`
  may write to the repository's releases (`contents: write`); every other
  job reads only.

## Security categorization
Low impact (public information, no personal data, no server-side code).

## Threats and mitigations
| Threat | Mitigation |
|---|---|
| Injected content from a data source (cross-site scripting) | Every value is escaped before it is placed in the page (`escapeHtml` in `site/js/format.js`; Drawdown's `safe()`); Content-Security-Policy allows scripts only from the site itself |
| Injected content from a run receipt link | Receipt values are set as text only; only `http` and `https` links; tested with HTML-carrying receipts |
| A damaged or altered receipt opening a wrong run | A 16-digit SHA-256 check number; a failed check is reported in plain words. "Re-check with today's data" reruns the inputs from scratch |
| Draft results used as if final | The DRAFT notices on the masthead, colophon and About, the exact drawdown sentence on every drawdown view and report page, and the first-visit agreement; the `disclaimers` and `agreement` checks fail if any is missing |
| Internal workbook data or staff names published | The workbook is never committed and `.xlsx` files fail the file-size check; only county values are published; the `privacy` check scans the values file and the drawdown notes, and the internal-terms scan runs on every change |
| Broken or unchecked code published | `scripts/check_all.sh` runs before each push (pre-push hook) and again on GitHub; the publish runs only after every check passes on the exact commit published |
| Compromised outside code (supply chain) | No code is loaded from outside websites at run time; self-hosted libraries are pinned and their SHA-256 fingerprints recorded (`site/vendor/README.md`, SBOM) |
| Compromised build tools | Every GitHub Action is pinned to a full commit; every downloaded tool is checksum-verified before use |
| Known-vulnerable dependencies | osv-scanner runs on every change and weekly |
| Secrets or internal details published | gitleaks and an internal-terms scan check the full history on every change; the terms list is an encrypted Actions secret |
| Protected locations or personal data published | Pipeline requests only allowed fields; tests fail on owner, address or contact fields and on public supply well records (`pipeline/tests/`). Drawdown, and the Site survey's drawdown section, map and list the well records near a site: public drinking water wells by system name and well number, as the Department already publishes them (DEC-70), and about 218,000 other well records (home, high-yield, shared home and other wells, and other states' records) by kind, depth, water level, yield, year and place, with no source record identifier (an opaque id for one file only) and places rounded to 3 decimals (about 100 m), as the hub's own well layer; no owner names or addresses. The 362 observation wells keep their public site numbers and places. The privacy check fails on a private well record with a state reference number or more than 3 decimals. Outside those two, public supply wells are counted by county only |
| Stale or wrong data shown as current | Each value shows its source and date; data tests check counts, fields and dates; a source whose refresh fails keeps its last good data, and the run shows a warning that names it; every drawdown result names its engine and values versions |
| Scheduled job paused by GitHub after 60 days without activity | Keep-alive step re-enables the schedule on every run |
| Old app files kept by installed copies after a fix is published | The version in the service worker is a fingerprint of the app's files, so a publish that changes any of them stamps a new one; browsers then replace the saved files on the next visit |
| Offline copy reached by other computers or websites | Local server listens on this computer's own address only and refuses other web addresses; read-only; no folder listings |
| Offline copy showing old data as current | The page says "Offline: data as of" and the date; README-OFFLINE.txt gives the data date |

## Alternative architectures considered
A server-side application or GIS server was not used: it would add an
attack surface, accounts and running costs. Running the analysis and the
drawdown engine in the browser keeps the hosting to static files, and lets
the run receipt work without a server.

## Hosting configuration
- GitHub Pages, HTTPS enforced (TLS 1.2 or later), HTTP range requests
  supported (used by the background map file).
- Content-Security-Policy (set in each page's `<meta>` tag):
  - the hub (`index.html`): `default-src 'self'`; scripts
    from the site only, plus WebAssembly
    (`'wasm-unsafe-eval'`, needed by Python in the browser when it runs in
    the page itself); network requests to the site and the three
    addresses of the public services only (NLDI and StreamStats share one); service worker, Python's
    worker and app manifest from the site only; no plug-ins;
  - the printable survey report (`report.html`): the same without
    WebAssembly, and network requests to the site only;
  - Drawdown (`drawdown/index.html`): `default-src 'self'`; scripts from the
    site only, no inline script; workers from the site only (the map's and
    the engine's, `worker-src 'self'`); network requests to the site only;
    no plug-ins;
  - the packet page (`packet/packet.html`) and the printable methods page
    (`drawdown/methods.html`): `default-src 'self'`; scripts from the site
    only; network requests to the site only; no plug-ins.
- The policy covers the pages. It does not reach the code inside a worker,
  because GitHub Pages cannot send a policy with a file. The three workers
  that run analysis (`js/engine-worker.js`, and Drawdown's
  `js/answer-worker.js` and `js/site/elsewhere-worker.js`) keep to the site
  by their own code: each first loads `js/worker-guard.js`, which refuses a
  request to any other website (`fetch`, XMLHttpRequest, WebSocket,
  EventSource, WebTransport). It cannot cover `import()`; the workers' code
  imports only the site's own files. Drawdown's map library has a worker of its
  own (MapLibre's file, unchanged), which loads the map files the page names,
  all on the site. The live public services are asked by the page, never by a
  worker.
- Correct file types for `.wasm`, `.mjs`, `.json`, `.webmanifest` and
  `.pmtiles` are served by GitHub Pages without extra settings. The offline
  package's servers set the same types themselves.

## Operations
- Maintainers: the repository owner; a second maintainer is to be named.
- Data refresh: every day by about 7:00 AM Central, each source on its own
  schedule (daily to yearly; see `docs/DATA_SOURCES.md`); streamflow about
  every 4 hours; the Drought Monitor map the Thursday it comes out.
- Checks: before each push on a maintainer's computer (after `git config
  core.hooksPath .githooks`), on every push and pull request on GitHub,
  weekly, and before each publish.
- The DNR county workbook stays on maintainers' computers; with
  `MGS_WORKBOOK` set, the checks there also reproduce its 360 rows.
- Moving to a Department GitHub organization: see `docs/HOW_TO_RUN.md`.
