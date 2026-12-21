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
Actions tab, then **Nightly data refresh**, then **Run workflow**.

## Run it on your own computer (optional)
Needs Python 3.12 or later. From the top folder of the repository:

```
python -m pipeline.build_all
python -m unittest discover -s pipeline/tests -t . -v
python -m http.server --directory site 8000
```

Then open http://localhost:8000 in a browser.

## Moving the repository to another GitHub organization
1. Transfer the repository in GitHub settings.
2. Update `public_url` and `repository` in `site/config.json`. Nothing else
   holds the web address; all links inside the site are relative.
3. In the new location, turn on Pages with source **GitHub Actions**, and
   re-create the encrypted Actions secrets.
