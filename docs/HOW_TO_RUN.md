# How to run it

## Nothing to run day to day
GitHub runs everything on its own computers:
- **Nightly data refresh** (`.github/workflows/refresh.yml`): 2:17 AM Central
  Standard Time. Downloads public data, checks it, saves changes.
- **Publish website** (`.github/workflows/pages.yml`): after each successful
  refresh and after any change to the main branch.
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
observation well search distance (25 miles).

## Run it on your own computer (optional)
Needs Python 3.12 or later. From the top folder of the repository:

```
python -m pipeline.build_all                 (add --all to refresh every source)
python -m unittest discover -s pipeline/tests -t . -v
python -m unittest discover -s analysis/tests -t . -v
mkdir -p site/py/analysis && cp analysis/*.py site/py/analysis/
python -m http.server --directory site 8000
```

Then open http://localhost:8000 in a browser. The background map does not
show with this simple server (it needs "range requests"); everything else works.

## Moving the repository to another GitHub organization
1. Transfer the repository in GitHub settings.
2. Update `public_url` and `repository` in `site/config.json`. Nothing else
   holds the web address; all links inside the site are relative.
3. In the new location, turn on Pages with source **GitHub Actions**, and
   re-create the encrypted Actions secrets.
