"""
Shared helpers for the two USGS source scripts: streamgages.py (river flow)
and obs_wells.py (groundwater levels).

Both read the USGS Water Data APIs at api.waterdata.usgs.gov, the modern
replacement for the older waterservices.usgs.gov service (which USGS is
retiring). No key is needed. Without a key USGS limits how many requests one
computer may make per hour, so these helpers ask for many sites at once and
make only a handful of requests per night.

Two USGS services are used:
  - the "OGC API" collections (monitoring locations, daily values, latest
    values, field measurements), and
  - the Water Data Statistics API, which publishes "day-of-year normals":
    for each calendar day, the lowest, highest and 5th to 95th percentile
    of all approved past daily values. Comparing today's value with those
    tells us whether a stream or well is low or high for this time of year,
    without downloading decades of history.

The normals change rarely (USGS recomputes them when it approves more data),
so they are saved in pipeline/cache/ and re-downloaded only after 30 days.
The nightly workflow keeps that folder between runs with GitHub's cache
step. If the folder is lost, the next run simply downloads the normals again
(about one to two minutes).
"""

import json
import time
from datetime import date, timedelta

from pipeline.common import REPO_ROOT
from pipeline.source_tools import build_url, fetch_json_polite

# The modern USGS Water Data API ("v1" is the current version).
OGC_BASE = "https://api.waterdata.usgs.gov/ogcapi/v1/collections/"
NORMALS_URL = "https://api.waterdata.usgs.gov/statistics/v0/observationNormals"

# Missouri plus roughly 30 miles past the state line, as
# west, south, east, north (longitude and latitude in degrees).
MISSOURI_AREA_BBOX = (-96.3, 35.5, -88.6, 41.1)

# Folder for downloads worth keeping between nightly runs. It is outside
# site/, so it is never published.
CACHE_DIR = REPO_ROOT / "pipeline" / "cache"

# A short pause between requests, to be polite to the USGS servers.
PAUSE_SECONDS = 1.0

# Percentile points of each day's normals, in the order we store them:
# the record low (0), USGS's seven published percentiles, the record high (100).
PERCENT_POINTS = (0, 5, 10, 25, 50, 75, 90, 95, 100)

# A day needs at least this many years of approved past values before we
# rank today against it; with fewer years the ranking means little.
MIN_YEARS_FOR_PERCENTILE = 10

# Missouri and its neighbors: Census state code to postal abbreviation.
STATE_ABBREVIATIONS = {
    "05": "AR", "17": "IL", "19": "IA", "20": "KS", "21": "KY",
    "29": "MO", "31": "NE", "40": "OK", "47": "TN",
}


# ---------------------------------------------------------------------------
# OGC API collections
# ---------------------------------------------------------------------------

def collection_items(collection, params):
    """
    Download every record from one Water Data API collection that matches
    params, following the "next page" links until none are left.
    """
    query = {"f": "json", "limit": "50000"}
    query.update(params)
    url = build_url(OGC_BASE + collection + "/items", query)
    features = []
    while url:
        page = fetch_json_polite(url)
        if page is None:
            break
        if "features" not in page:
            raise RuntimeError(f"Unexpected reply from {collection}: {str(page)[:300]}")
        features.extend(page["features"])
        url = None
        for link in page.get("links", []):
            if link.get("rel") == "next":
                url = link.get("href")
        if url:
            time.sleep(PAUSE_SECONDS)
    return features


def bbox_text(bbox=MISSOURI_AREA_BBOX):
    """The search box written the way the API expects it."""
    return ",".join(str(edge) for edge in bbox)


def monitoring_locations(ids, properties):
    """
    Look up the name, county, drainage area and so on for a list of sites.
    Asks for 100 sites per request. Returns {site id: feature}.
    """
    found = {}
    ids = sorted(set(ids))
    for start in range(0, len(ids), 100):
        batch = ids[start:start + 100]
        features = collection_items("monitoring-locations", {
            "id": ",".join(batch),
            "properties": ",".join(properties),
        })
        for feature in features:
            found[feature["id"]] = feature
        time.sleep(PAUSE_SECONDS)
    return found


def number_or_none(text):
    """Turn a value such as "34900" into a number; blank or bad values become None."""
    if text is None:
        return None
    try:
        value = float(text)
    except (TypeError, ValueError):
        return None
    if value != value:  # "nan" (not a number) means no value
        return None
    return value


# ---------------------------------------------------------------------------
# Day-of-year normals (USGS Water Data Statistics API), kept in a cache
# ---------------------------------------------------------------------------

def day_of_year_normals(site_ids, parameter_code, cache_name, today, max_age_days=30,
                        batch_size=20, time_budget_seconds=300):
    """
    Return {site id: list of normals series} for the given sites.

    Each series is {"ts": parent time series id, "stat": parent statistic
    code, "days": {"MM-DD": [years, low, p5, p10, p25, p50, p75, p90, p95, high]}}.

    Sites already in the cache and younger than max_age_days are not asked
    for again. If the statistics service fails, the cached copy is used and
    the run carries on (the percentile is then left empty for sites never
    downloaded), because the river flows and well levels matter more than
    the comparison with past years.
    """
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    cache_path = CACHE_DIR / f"{cache_name}.json"
    cache = {"sites": {}}
    if cache_path.exists():
        try:
            with open(cache_path, encoding="utf-8") as f:
                cache = json.load(f)
        except (OSError, ValueError):
            print(f"  cache {cache_path.name} unreadable; starting it again")

    oldest_ok = (today - timedelta(days=max_age_days)).isoformat()
    wanted = sorted(set(site_ids))
    to_fetch = [s for s in wanted
                if cache["sites"].get(s, {}).get("fetched", "") < oldest_ok]
    print(f"  normals: {len(wanted) - len(to_fetch)} sites from cache, "
          f"{len(to_fetch)} to download")

    started = time.monotonic()
    for start in range(0, len(to_fetch), batch_size):
        if time.monotonic() - started > time_budget_seconds:
            print("  normals: time budget used up; the rest will be fetched next run")
            break
        batch = to_fetch[start:start + batch_size]
        try:
            fetched = _download_normals(batch, parameter_code)
        except RuntimeError as error:
            print(f"  normals: statistics service failed ({error}); using cached copy")
            break
        for site in batch:
            cache["sites"][site] = {"fetched": today.isoformat(),
                                    "series": fetched.get(site, [])}
        time.sleep(PAUSE_SECONDS)

    with open(cache_path, "w", encoding="utf-8") as f:
        json.dump(cache, f, separators=(",", ":"))
    return {s: cache["sites"][s]["series"] for s in wanted if s in cache["sites"]}


def _download_normals(site_ids, parameter_code):
    """Ask the statistics service for the day-of-year normals of a few sites."""
    params = [
        ("parameter_code", parameter_code),
        ("normal_type", "DOY"),
        ("computation_type", "percentile"),
        ("computation_type", "minimum"),
        ("computation_type", "maximum"),
        ("page_size", "100"),
    ] + [("monitoring_location_id", s) for s in site_ids]

    result = {}
    next_token = None
    for _ in range(50):  # a safety limit on pages
        page_params = params + ([("next_token", next_token)] if next_token else [])
        page = fetch_json_polite(NORMALS_URL, page_params, timeout=180)
        if page is None:
            break
        for feature in page.get("features", []):
            props = feature.get("properties", {})
            site = props.get("monitoring_location_id")
            for block in props.get("data", []):
                if block.get("parameter_code") != parameter_code:
                    continue
                result.setdefault(site, []).append(_compact_series(block))
        next_token = page.get("next")
        if not next_token:
            break
    return result


def _compact_series(block):
    """Keep only what we need from one series of normals, in a small form."""
    days = {}
    for entry in block.get("values", []):
        if entry.get("time_of_year_type") != "day_of_year":
            continue
        row = days.setdefault(entry["time_of_year"], [0] + [None] * len(PERCENT_POINTS))
        row[0] = max(row[0], entry.get("sample_count") or 0)
        kind = entry.get("computation")
        if kind == "minimum":
            row[1] = number_or_none(entry.get("value"))
        elif kind == "maximum":
            row[len(PERCENT_POINTS)] = number_or_none(entry.get("value"))
        elif kind == "percentile":
            for pct, value in zip(entry.get("percentiles", []), entry.get("values", [])):
                pct = int(float(pct))
                if pct in PERCENT_POINTS:
                    row[1 + PERCENT_POINTS.index(pct)] = number_or_none(value)
    return {"ts": block.get("parent_time_series_id"),
            "stat": block.get("parent_statistic_id"),
            "days": days}


def pick_normals(series_list, time_series_id=None):
    """
    Choose which series of normals to use for a site: the one built from the
    same USGS time series as today's value if we know it, else the daily
    mean series ("00003") with the most years, else the one with most years.
    """
    if not series_list:
        return None
    for series in series_list:
        if time_series_id and series.get("ts") == time_series_id:
            return series

    def years(series):
        return max((row[0] for row in series["days"].values()), default=0)

    means = [s for s in series_list if s.get("stat") == "00003"]
    return max(means or series_list, key=years)


# ---------------------------------------------------------------------------
# Ranking today's value against the normals
# ---------------------------------------------------------------------------

def percentile_for_day(value, on_date, series, higher_is_wetter=True):
    """
    Where a value ranks (0 to 100) among past values for the same calendar
    day, or None if it cannot be worked out.

    For river flow a higher number is wetter. For depth to groundwater a
    higher number is drier (the water is farther down), so obs_wells.py sets
    higher_is_wetter=False and the depths are turned around before ranking.
    USGS already states well percentiles so that a low percentile means low
    water; turning the depths around keeps that meaning.
    """
    if value is None or series is None:
        return None
    if isinstance(on_date, str):
        on_date = date.fromisoformat(on_date)
    row = series["days"].get(on_date.strftime("%m-%d"))
    if row is None or row[0] < MIN_YEARS_FOR_PERCENTILE:
        return None
    sign = 1 if higher_is_wetter else -1
    points = [(pct, sign * threshold)
              for pct, threshold in zip(PERCENT_POINTS, row[1:])
              if threshold is not None]
    points.sort()
    return _rank_between_points(sign * value, points)


def _rank_between_points(value, points):
    """
    Straight-line interpolation between known percentile points, the usual
    USGS approach. A value equal to several points (for example a dry stream
    where many percentiles are 0) gets the middle of those points.
    """
    if len(points) < 3:
        return None
    # Thresholds should rise with the percentile; tiny rounding slips are
    # smoothed out so the interpolation never runs backwards.
    cleaned = []
    for pct, threshold in points:
        if cleaned and threshold < cleaned[-1][1]:
            threshold = cleaned[-1][1]
        cleaned.append((pct, threshold))

    ties = [pct for pct, threshold in cleaned if threshold == value]
    if ties:
        return (min(ties) + max(ties)) / 2
    if value < cleaned[0][1]:
        return float(cleaned[0][0])   # lower than anything on record for this day
    if value > cleaned[-1][1]:
        return float(cleaned[-1][0])  # higher than anything on record for this day
    for (p1, t1), (p2, t2) in zip(cleaned, cleaned[1:]):
        if t1 < value < t2:
            return p1 + (p2 - p1) * (value - t1) / (t2 - t1)
    return None


def percentile_class(percentile):
    """
    The plain-language class for a whole-number percentile, using the
    USGS WaterWatch bands the site's legend shows.
    """
    if percentile is None:
        return None
    if percentile < 10:
        return "Much below normal"
    if percentile < 25:
        return "Below normal"
    if percentile <= 75:
        return "Normal"
    if percentile <= 90:
        return "Above normal"
    return "Much above normal"
