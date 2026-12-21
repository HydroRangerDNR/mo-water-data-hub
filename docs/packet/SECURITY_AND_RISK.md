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
  public services only; no plug-ins.
- Correct file types for `.wasm`, `.mjs`, `.json` and `.pmtiles` are served
  by GitHub Pages without extra settings.

## Operations
- Maintainers: the repository owner; a second maintainer is to be named.
- Data refresh: nightly (2:17 AM Central Standard Time); each source on its
  own schedule (daily to yearly; see `docs/DATA_SOURCES.md`).
- Checks: on every change and weekly.
- Moving to a Department GitHub organization: see `docs/HOW_TO_RUN.md`.
