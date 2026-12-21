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
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

# Let the pipeline use the shared analysis/ code (for example the grid).
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from analysis.grid import CELL_DEGREES, cell_key  # noqa: E402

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


def fetch_bytes(base_url, params=None, tries=3, wait_seconds=10):
    """Download a web address and return the raw bytes (for zip or Excel files)."""
    url = base_url
    if params:
        url = base_url + "?" + urllib.parse.urlencode(params)
    last_error = None
    for attempt in range(1, tries + 1):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(request, timeout=300) as response:
                return response.read()
        except Exception as error:
            last_error = error
            print(f"  try {attempt} of {tries} failed: {error}")
            if attempt < tries:
                time.sleep(wait_seconds)
    raise RuntimeError(f"Could not download {base_url}: {last_error}")


def fetch_arcgis_layer(layer_url, where="1=1", out_fields="*", page_size=2000,
                       extra_params=None, as_geojson=True):
    """
    Download every record from a public map service layer, page by page.

    Public map services hand out a limited number of records per request
    (often 2,000), so this asks for one page at a time until none are left.
    Returns a list of GeoJSON features (or plain attribute records when
    as_geojson is False).
    """
    features = []
    offset = 0
    while True:
        params = {
            "where": where,
            "outFields": out_fields,
            "returnGeometry": "true" if as_geojson else "false",
            "outSR": "4326",
            "resultOffset": str(offset),
            "resultRecordCount": str(page_size),
            "orderByFields": "OBJECTID",
            "f": "geojson" if as_geojson else "json",
        }
        params.update(extra_params or {})
        page = fetch_json(layer_url.rstrip("/") + "/query", params)
        if "error" in page:
            raise RuntimeError(f"Map service error from {layer_url}: {page['error']}")
        batch = page.get("features", [])
        if not as_geojson:
            batch = [f.get("attributes", {}) for f in batch]
        features.extend(batch)
        print(f"  {len(features):,} records so far")
        if len(batch) < page_size:
            return features
        offset += page_size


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


def write_json(filename, payload, source, record_count):
    """Save any JSON data (a table, a list) in site/data/ with its source and date."""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    document = {
        "metadata": {
            "source": source["name"],
            "publisher": source["publisher"],
            "source_url": source["url"],
            "retrieved_utc": now_utc_text(),
            "record_count": record_count,
        },
        "data": payload,
    }
    path = DATA_DIR / filename
    with open(path, "w", encoding="utf-8") as f:
        json.dump(document, f, separators=(",", ":"))
    return path


def write_grid_points(folder_name, fields, rows, source):
    """
    Save a large point layer as small grid-square files.

    folder_name: folder inside site/data/, for example "water_wells".
    fields:      the column names, which must start with "lat" and "lon".
    rows:        a list of lists, one per point, in the same order as fields.

    Writes site/data/<folder_name>/<square>.json for each grid square, and
    site/data/<folder_name>/index.json listing the squares, the columns,
    the source and the date.
    """
    assert fields[0] == "lat" and fields[1] == "lon", "lat and lon must come first"
    folder = DATA_DIR / folder_name
    folder.mkdir(parents=True, exist_ok=True)
    # Remove last night's squares first, so no out-of-date square is left behind.
    for old in folder.glob("*.json"):
        old.unlink()

    squares = {}
    for row in rows:
        squares.setdefault(cell_key(row[0], row[1]), []).append(row)

    for key, square_rows in squares.items():
        with open(folder / f"{key}.json", "w", encoding="utf-8") as f:
            json.dump({"rows": square_rows}, f, separators=(",", ":"))

    index = {
        "metadata": {
            "source": source["name"],
            "publisher": source["publisher"],
            "source_url": source["url"],
            "retrieved_utc": now_utc_text(),
            "record_count": len(rows),
        },
        "cell_degrees": CELL_DEGREES,
        "fields": fields,
        "cells": {key: len(v) for key, v in sorted(squares.items())},
    }
    with open(folder / "index.json", "w", encoding="utf-8") as f:
        json.dump(index, f, separators=(",", ":"))
    return folder


def file_age_days(filename):
    """
    How many days ago a data file in site/data/ was last retrieved, read from
    its own metadata. Returns None if the file does not exist yet.
    """
    path = DATA_DIR / filename
    if not path.exists():
        return None
    with open(path, encoding="utf-8") as f:
        metadata = json.load(f).get("metadata", {})
    retrieved = datetime.strptime(metadata["retrieved_utc"], "%Y-%m-%dT%H:%M:%SZ")
    retrieved = retrieved.replace(tzinfo=timezone.utc)
    return (datetime.now(timezone.utc) - retrieved).total_seconds() / 86400
