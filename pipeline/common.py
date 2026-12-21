"""
Shared helpers for the nightly data pipeline.

Every data source script in pipeline/sources/ uses these helpers to:
  1. download data from a public web address (with a few retries, because
     public servers sometimes have short outages), and
  2. save the result into site/data/ so the website can read it.

This file uses only Python's built-in standard library, so there is nothing
extra to install and nothing extra to review for security.
"""

import json
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

# The folder the website is published from, and the data folder inside it.
REPO_ROOT = Path(__file__).resolve().parent.parent
SITE_DIR = REPO_ROOT / "site"
DATA_DIR = SITE_DIR / "data"

# A polite, honest description of who is asking, sent with every request.
USER_AGENT = "MoDNR-WRC-public-data-pilot (GitHub Actions nightly refresh)"


def read_site_config():
    """Read site/config.json, the one place the site's web address is kept."""
    with open(SITE_DIR / "config.json", encoding="utf-8") as f:
        return json.load(f)


def fetch_json(base_url, params=None, tries=3, wait_seconds=10):
    """
    Download a web address and return its JSON content as Python data.

    base_url: the address to download, without the "?..." part.
    params:   a dictionary of query settings, added after the "?".
    tries:    how many times to try before giving up.
    """
    url = base_url
    if params:
        url = base_url + "?" + urllib.parse.urlencode(params)

    last_error = None
    for attempt in range(1, tries + 1):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(request, timeout=120) as response:
                return json.loads(response.read().decode("utf-8"))
        except Exception as error:  # any network or format problem
            last_error = error
            print(f"  try {attempt} of {tries} failed: {error}")
            if attempt < tries:
                time.sleep(wait_seconds)
    # All tries failed: stop the run so the nightly job shows red, not stale data.
    raise RuntimeError(f"Could not download {base_url}: {last_error}")


def now_utc_text():
    """The current date and time in UTC, written like 2026-12-21T20:30:00Z."""
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def write_geojson(filename, features, source):
    """
    Save map features as a GeoJSON file in site/data/.

    The file also records where the data came from and when it was retrieved,
    so the website and the report can always show the source and date.
    """
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    collection = {
        "type": "FeatureCollection",
        "metadata": {
            "source": source["name"],
            "publisher": source["publisher"],
            "source_url": source["url"],
            "retrieved_utc": now_utc_text(),
            "record_count": len(features),
        },
        "features": features,
    }
    path = DATA_DIR / filename
    with open(path, "w", encoding="utf-8") as f:
        # separators=(",", ":") keeps the file small (no extra spaces).
        json.dump(collection, f, separators=(",", ":"))
    return path
