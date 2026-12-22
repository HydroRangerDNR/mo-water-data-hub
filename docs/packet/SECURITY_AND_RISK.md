# Security, risk and hosting

## Architecture and data flow
1. **GitHub Actions (nightly):** downloads public data from public web
   services, checks it, and saves static files in `site/data/`.
2. **GitHub Pages:** serves the static site (HTML, CSS, JavaScript, data
   files, the Pyodide Python runtime and the background map file).
3. **Visitor's browser:** runs the analysis in Python (Pyodide) and asks
   three public services for live data: USGS NLDI (river trace), NOAA
   National Water Prediction Service (modeled flow) and the USGS Water Data
   API (latest gage readings).

Nothing is sent back to the site or the Department. There is no login, no
form submission to a server, no cookies and no analytics. The report is kept
only in the visitor's browser tab (session storage) so the printable page
can show it.

## Installed app and offline use
The site can be installed as an app (a "progressive web app") and opened
without a connection. Two files do this: `site/manifest.webmanifest` (the
app's name, icons and colors) and `site/sw.js` (the service worker).

- **What is saved, and where:** copies of the site's own public files, in
  the browser's storage on the visitor's computer or phone: the app files
  (pages, styles, scripts, fonts, icons; about 2 MB), the data tabs' data
  files (about 1.5 MB), other data files and chart histories once viewed,
  Python for the Site survey once it has been used (about 13 MB), and pieces
  of the background map for areas already viewed (at most 1,500 pieces). No
  personal data, no survey inputs or results (those stay in session storage,
  as before), no cookies.
- **Nothing leaves the computer.** The service worker only answers the site's
  own requests from those copies. It does not touch requests to other
  websites (the three live public services work as before online and read
  "not available" offline), and it sends nothing anywhere.
- **Fresh data:** data files are always requested from the site first; the
  saved copy is used only when there is no connection, and the page then says
  "Offline: data as of" and the date.
- **Updates and removal:** each publish stamps a new version into `sw.js`;
  browsers then replace the saved app files. Uninstalling the app, or
  clearing the site's data in the browser, deletes every saved copy.
- **Security policy:** the pages allow a service worker and a manifest only
  from the site itself (`worker-src 'self'`, `manifest-src 'self'`).

## Offline download package
A zip file of the whole published site (with data, chart histories and the
background map) plus launchers, for computers with no internet connection
(`offline/`, about 200 MB). It is rebuilt after each publish and kept as the
one file on the repository's **offline-latest** GitHub release.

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
  survey's three live public services, made by the browser when a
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
| Injected content from a data source (cross-site scripting) | Every value is escaped before it is placed in the page (`escapeHtml` in `site/js/format.js`); Content-Security-Policy allows scripts only from the site itself |
| Compromised outside code (supply chain) | No code is loaded from outside websites at run time; self-hosted libraries are pinned and their SHA-256 fingerprints recorded (`site/vendor/README.md`, SBOM) |
| Compromised build tools | Every GitHub Action is pinned to a full commit; every downloaded tool is checksum-verified before use |
| Known-vulnerable dependencies | osv-scanner runs on every change and weekly |
| Secrets or internal details published | gitleaks and an internal-terms scan check the full history on every change; the terms list is an encrypted Actions secret |
| Protected locations or personal data published | Pipeline requests only allowed fields; tests fail on owner, address or contact fields and on public supply well records (`pipeline/tests/`) |
| Stale or wrong data shown as current | Each value shows its source and date; data tests check counts, fields and dates; a failed refresh keeps the last good data and shows red on the Actions tab |
| Scheduled job paused by GitHub after 60 days without activity | Keep-alive step re-enables the schedule on every run |
| Old app files kept by installed copies after a fix is published | Each publish stamps a new version into the service worker; browsers replace the saved files on the next visit |
| Offline copy reached by other computers or websites | Local server listens on this computer's own address only and refuses other web addresses; read-only; no folder listings |
| Offline copy showing old data as current | The page says "Offline: data as of" and the date; README-OFFLINE.txt gives the data date |

## Alternative architectures considered
A server-side application or GIS server was not used: it would add an
attack surface, accounts and running costs. Running the analysis in the
browser keeps the hosting to static files.

## Hosting configuration
- GitHub Pages, HTTPS enforced (TLS 1.2 or later), HTTP range requests
  supported (used by the background map file).
- Content-Security-Policy (set in each page): `default-src 'self'`;
  scripts from the site only plus WebAssembly (`'wasm-unsafe-eval'`, needed
  by Python in the browser); network requests to the site and the three
  public services only; service worker and app manifest from the site only;
  no plug-ins.
- Correct file types for `.wasm`, `.mjs`, `.json`, `.webmanifest` and
  `.pmtiles` are served by GitHub Pages without extra settings. The offline
  package's servers set the same types themselves.

## Operations
- Maintainers: the repository owner; a second maintainer is to be named.
- Data refresh: nightly (2:17 AM Central Standard Time); each source on its
  own schedule (daily to yearly; see `docs/DATA_SOURCES.md`).
- Checks: on every change and weekly.
- Moving to a Department GitHub organization: see `docs/HOW_TO_RUN.md`.
