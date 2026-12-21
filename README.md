# Missouri Water Data Hub

**MoDNR Water Resources Center public-data pilot**

Live site: see `public_url` in [`site/config.json`](site/config.json).

## What it will do
A visitor places a site in Missouri (on the map, or by typing a latitude and
longitude), sets a search radius and a downstream distance, and gets a site
report on screen and as a PDF. The report covers:

- **Available water**: streamflow, groundwater levels, reservoirs and drought.
- **Existing uses**: dams, power plants and their water use, wells, people and
  public water service.
- **Site location**: county, watershed, aquifer and alluvium, and karst.

The analysis runs as Python inside the visitor's own web browser
(using Pyodide). There is no application server and no database. The site
uses public data only.

## How it works
| Part | Where | What it does |
|---|---|---|
| `site/` | Published to GitHub Pages | The web page, map, styles and data files |
| `pipeline/` | GitHub Actions, nightly | One script per public data source; writes to `site/data/` |
| `analysis/` | Browser and nightly job | The query steps, in plain Python |
| `.github/workflows/` | GitHub Actions | `refresh.yml` (nightly data), `pages.yml` (publish), `checks.yml` (safety checks) |
| `docs/` | This repository | Data sources, how to run it, and the review packet |

## Status
Phase 1 of 7: the site is live as a placeholder map, and the nightly data
refresh runs. See [docs/HOW_TO_RUN.md](docs/HOW_TO_RUN.md) and
[docs/DATA_SOURCES.md](docs/DATA_SOURCES.md).

## Rules this project follows
- Public data only. No private well owner names or addresses.
- No passwords, keys or tokens in the repository. If a data source ever
  needs a key, it is stored as an encrypted GitHub Actions secret.
- All code is commented so a reviewer without a coding background can follow it.
- Accessibility: WCAG 2.2 Level AA. Every map action has a non-map way to do it,
  and every result appears in a table.
- All links inside the site are relative, so the repository can move to
  another GitHub organization without breaking the site.
