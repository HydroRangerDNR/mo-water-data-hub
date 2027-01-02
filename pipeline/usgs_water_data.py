"""
Shared helpers for the two USGS source scripts: streamgages.py (river flow)
and obs_wells.py (groundwater levels).

Both read the USGS Water Data APIs at api.waterdata.usgs.gov, the modern
replacement for the older USGS WaterServices (which USGS is retiring). No key
is needed. Without a key USGS limits how many requests one computer may make
per hour, so these helpers ask for many sites at once and make only a handful
of requests per night.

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
The refresh workflow keeps that folder between runs with GitHub's cache
step. If the folder is lost, the next run simply downloads the normals again
(about one to two minutes).

The last 400 days of daily values (for the history charts and lookbacks on
the hub's Streamflow and Groundwater tabs) are kept in the same folder, so
each day downloads only the most recent days; see
daily_values_with_history below.
"""

import json
import time
from collections import Counter
from datetime import date, datetime, timedelta, timezone

from pipeline.common import REPO_ROOT
from pipeline.source_tools import build_url, fetch_json_polite

# The modern USGS Water Data API ("v1" is the current version).
OGC_BASE = "https://api.waterdata.usgs.gov/ogcapi/v1/collections/"
NORMALS_URL = "https://api.waterdata.usgs.gov/statistics/v0/observationNormals"

# The box the gage and well downloads ask for, as west, south, east, north
# (longitude and latitude in degrees). Every place within about 28 miles of
# Missouri is inside it, but it is a rectangle, so it reaches much farther
# in places: up to about 155 miles past the state line at its northeast
# corner, in central Illinois. Records keep in_missouri to say which ones
# are inside the state line.
MISSOURI_AREA_BBOX = (-96.3, 35.5, -88.6, 41.1)

# Folder for downloads worth keeping between runs. It is outside
# site/, so it is never published.
CACHE_DIR = REPO_ROOT / "pipeline" / "cache"

# A short pause between requests, to be polite to the USGS servers.
PAUSE_SECONDS = 1.0

# Percentile points of each day's normals, in the order we store them:
# the record low (0), USGS's seven published percentiles, the record high (100).
PERCENT_POINTS = (0, 5, 10, 25, 50, 75, 90, 95, 100)
# Where the median is in a stored day, which starts with its years of record.
MEDIAN_COLUMN = 1 + PERCENT_POINTS.index(50)

# A day needs at least this many years of approved past values before we
# rank today against it; with fewer years the ranking means little.
MIN_YEARS_FOR_PERCENTILE = 10

# Missouri and its neighbors: Census state code to postal abbreviation.
STATE_ABBREVIATIONS = {
    "05": "AR", "17": "IL", "19": "IA", "20": "KS", "21": "KY",
    "29": "MO", "31": "NE", "40": "OK", "47": "TN",
}

# The number older USGS systems write in place of a missing value.
MISSING_VALUE_NUMBER = -999999

# Remarks USGS puts on a reading when the gage cannot give a sound number:
# ice, backwater, equipment trouble, a rating that no longer fits, or a gage
# that is shut for the season or for good. USGS normally leaves the value
# empty beside them; if it ever sends a number too, we still do not use it.
# Both the present words and the older short codes are listed.
# DEBRIS is left out on purpose: USGS keeps publishing the number beside it,
# and its older service shows that number with no such remark (Crackerneck
# Creek in Independence, USGS-06893940, December 2026).
NO_READING_REMARKS = {
    "ICE", "BACKWATER", "BKW", "EQUIP", "EQP", "RATINGDEV", "RAT",
    "SEASONAL", "SSN", "DISCONTINUED", "DIS", "MAINT", "MNT", "DRY",
    "UNAVAIL", "UNAVAILABLE", "***",
}


# ---------------------------------------------------------------------------
# OGC API collections
# ---------------------------------------------------------------------------

def collection_items(collection, params):
    """
    Download every record from one Water Data API collection that matches
    params, following the "next page" links until none are left.

    Stops with an error if a page is "not found" (404) or empty. When nothing
    matches, USGS still sends a list with no records in it, so no page at all
    is a fault, and the records it held must not be taken for gone.
    """
    query = {"f": "json", "limit": "50000"}
    query.update(params)
    url = build_url(OGC_BASE + collection + "/items", query)
    features = []
    while url:
        page = fetch_json_polite(url)
        if page is None:
            raise RuntimeError(f"USGS sent no answer for {collection} (not found, or an empty reply)")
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


def saved_monitoring_locations(ids, properties, cache_name, today, max_age_days=30):
    """
    monitoring_locations(), with the answers kept in
    pipeline/cache/<cache_name>.json for max_age_days. Names, counties and
    drainage areas rarely change, and USGS limits how many requests one
    computer may make per hour, so a source that runs several times a day
    asks only for sites that are new or whose saved copy is old.
    """
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    path = CACHE_DIR / f"{cache_name}.json"
    saved = {}
    if path.exists():
        try:
            with open(path, encoding="utf-8") as f:
                cache = json.load(f)
            if cache["properties"] == properties:
                saved = cache["sites"]
        except (OSError, ValueError, KeyError):
            print(f"  cache {path.name} unreadable; starting it again")

    oldest_ok = (today - timedelta(days=max_age_days)).isoformat()
    due = [site for site in ids if saved.get(site, {}).get("fetched", "") < oldest_ok]
    if due:
        for site, feature in monitoring_locations(due, properties).items():
            saved[site] = {"fetched": today.isoformat(), "feature": feature}
        with open(path, "w", encoding="utf-8") as f:
            json.dump({"properties": properties, "sites": saved}, f, separators=(",", ":"))
    return {site: saved[site]["feature"] for site in ids if site in saved}


def latest_readings(params, since):
    """
    The newest reading of every sensor matching params that has reported
    since a given moment (a time with its zone), in one request, as
        {site id: {parameter code: [{"value", "time", "time_series_id"}, ...]}}
    "time" is in UTC. "value" is None when the newest reading has no sound
    number (see NO_READING_REMARKS). It stays in the list, so an older good
    number is never passed off as the newest. A site has more than one entry
    for a parameter when it has more than one sensor, for example above and
    below a dam.
    """
    records = collection_items("latest-continuous", {
        **params,
        "datetime": since.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ") + "/..",
        "properties": "monitoring_location_id,time_series_id,parameter_code,time,value,qualifier",
        "skipGeometry": "true",
    })
    readings = {}
    for record in records:
        props = record["properties"]
        moment = utc_moment(props.get("time"))
        if moment is None:
            continue
        by_parameter = readings.setdefault(props["monitoring_location_id"], {})
        by_parameter.setdefault(props["parameter_code"], []).append({
            "value": reading_value(props),
            "time": moment,
            "time_series_id": props.get("time_series_id"),
        })
    return readings


def reading_value(props):
    """The number in a USGS reading, or None if it is blank or carries a no-reading remark."""
    remarks = props.get("qualifier") or []
    if isinstance(remarks, str):
        remarks = [remarks]
    if any(str(remark).strip().upper() in NO_READING_REMARKS for remark in remarks):
        return None
    return number_or_none(props.get("value"))


def utc_moment(text):
    """
    A USGS time such as "2026-12-31T15:45:00-06:00" as a moment in UTC.
    None if it is blank, unreadable, or does not say its offset from UTC:
    guessing the zone could put a reading hours off.
    """
    try:
        moment = datetime.fromisoformat(str(text).replace("Z", "+00:00"))
    except ValueError:
        return None
    return None if moment.tzinfo is None else moment.astimezone(timezone.utc)


def sensor_places(ids, parameter_codes):
    """
    Where at the site each sensor sits, for a few sites with several, as
    {time series id: "[Downstream of Bowersock Dam]" or None}.
    """
    if not ids:
        return {}
    records = collection_items("time-series-metadata", {
        "monitoring_location_id": ",".join(sorted(ids)),
        "parameter_code": ",".join(parameter_codes),
        "properties": "sublocation_identifier",
        "skipGeometry": "true",
    })
    return {record["id"]: record["properties"].get("sublocation_identifier") for record in records}


def county_label(props):
    """
    The county of a USGS site, with its state, from its monitoring-location
    record: 'Jackson County, MO' in Missouri, 'Johnson County, KS' next
    door. Every county carries its state, so a list of counties never mixes
    "Adair County" (Missouri) with "Adair County, OK". None if USGS records
    no county.
    """
    county = " ".join(str(props.get("county_name") or "").split())  # USGS has a "Gentry  County", with two spaces
    if not county:
        return None
    state = STATE_ABBREVIATIONS.get(str(props.get("state_code") or ""))
    return f"{county}, {state}" if state else county


# ---------------------------------------------------------------------------
# Daily values for the last 400 days, kept in a cache
# ---------------------------------------------------------------------------

# Every this many days the whole period is downloaded again, so that USGS
# corrections to older values (provisional data being reviewed and
# approved) reach the history charts too.
FULL_RELOAD_DAYS = 30

# A saved answer is replaced only by one at least this complete: at least 90
# percent of the saved sites and of the saved values. One bad reply (empty,
# or only its first page) would otherwise be used as good for a month.
MIN_SHARE_OF_SAVED = 0.9


def daily_values_with_history(cache_name, params, today, recent_days, keep_days,
                              min_per_day=0, posted=None):
    """
    Daily values (the "daily" collection) for every site matching params,
    for the last keep_days days, as
        {site id: {statistic id: {"time_series_id": ..., "values": {date: value}}}}
    Statistic ids: 00003 daily mean, 00001 daily maximum, 00002 daily minimum.
    Today's day is left out: its value covers only part of the day.

    Why a cache: the history charts need 400 days, but only a few days are
    new each day. The values are kept in pipeline/cache/<cache_name>.json,
    so a normal night downloads only the last recent_days days (the period
    the latest-value list needs anyway). Those days are downloaded fresh and
    replace the saved copy, because USGS fills in late readings and corrects
    recent provisional values. The whole period is downloaded instead when
    there is no usable saved copy (first run, lost cache, a gap of more than
    recent_days since the last run, or a different query) and every
    FULL_RELOAD_DAYS days.

    A full reload that fails or comes back short (see why_too_short) is not
    used: the saved copy stays, tonight's recent days are added to it as on
    any other night, and the reload is tried again on the next run.

    If the download holds no values, or fewer than min_per_day records for an
    average day, it stops with an error before the saved copy is changed: a
    partial answer from USGS must not replace good values. A record that is
    blank but carries a remark (such as ICE) counts: USGS did answer for that
    site and day, and in a hard winter hundreds of days are blank for ice.

    posted: pass an empty Counter to have it filled with those same counts,
    {date: records}, for the days downloaded.
    """
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    path = CACHE_DIR / f"{cache_name}.json"
    saved = saved_daily_values(path, params)
    posted = Counter() if posted is None else posted
    oldest_day = today - timedelta(days=keep_days)

    # The whole period is due if there is no saved copy, its last full reload
    # is too old, or it was last updated so long ago that the recent days
    # would not overlap it (3 days of margin).
    reload_due = (saved is None
                  or saved["full_download"] < (today - timedelta(days=FULL_RELOAD_DAYS)).isoformat()
                  or saved["updated"] < (today - timedelta(days=recent_days - 3)).isoformat())
    sites = None
    if reload_due:
        try:
            fresh = download_daily_values(params, oldest_day, today, min_per_day, posted)
            problem = why_too_short(fresh, saved["sites"], oldest_day) if saved else None
        except RuntimeError as error:
            if saved is None:
                raise
            problem = str(error)
        if problem:
            print(f"  daily values: full reload not used ({problem}); the saved copy stays and the "
                  f"reload is tried again on the next run")
        else:
            first_day, full_download = oldest_day, today.isoformat()
            # A series missing from the reload keeps its saved values.
            sites = {**(saved["sites"] if saved else {}), **fresh}
            for site in fresh:
                sites[site] = {**(saved["sites"].get(site, {}) if saved else {}), **fresh[site]}

    if sites is None:
        # An ordinary night: only the recent days (from just before the last
        # update, if that was longer ago).
        last_update = date.fromisoformat(saved["updated"])
        first_day = max(oldest_day, min(today - timedelta(days=recent_days), last_update - timedelta(days=3)))
        full_download = saved["full_download"]
        posted.clear()
        fresh = download_daily_values(params, first_day, today, min_per_day, posted)
        problem = why_too_short(fresh, saved["sites"], first_day)
        if problem:
            print(f"  daily values: a short answer ({problem}); it is added to the saved values "
                  f"without replacing any that are missing from it")
        sites = with_fresh_days(saved["sites"], fresh, first_day, keep_missing=bool(problem))

    # Drop blanks and values older than the period kept, then sites left with none.
    oldest_text = oldest_day.isoformat()
    for site in list(sites):
        for statistic in list(sites[site]):
            series = sites[site][statistic]
            series["values"] = {day: value for day, value in series["values"].items()
                                if value is not None and day >= oldest_text}
            if not series["values"]:
                del sites[site][statistic]
        if not sites[site]:
            del sites[site]

    with open(path, "w", encoding="utf-8") as f:
        json.dump({"query": params, "full_download": full_download, "updated": today.isoformat(),
                   "sites": sites}, f, separators=(",", ":"))
    print(f"  daily values: downloaded the last {(today - first_day).days} days "
          f"({sum(posted.values()):,} records); {len(sites)} sites kept in {path.name}")

    return {site: {statistic: {"time_series_id": series["time_series_id"],
                               "values": {date.fromisoformat(day): value
                                          for day, value in series["values"].items()}}
                   for statistic, series in statistics.items()}
            for site, statistics in sites.items()}


def saved_daily_values(path, params):
    """The saved copy of daily values that answers this query, or None."""
    if not path.exists():
        return None
    try:
        with open(path, encoding="utf-8") as f:
            saved = json.load(f)
    except (OSError, ValueError):
        print(f"  cache {path.name} unreadable; downloading the whole period again")
        return None
    whole = {"query", "sites", "full_download", "updated"} <= set(saved)
    return saved if whole and saved["query"] == params else None


def download_daily_values(params, first_day, today, min_per_day, posted):
    """
    Ask USGS for the daily values from first_day to yesterday, as
    {site: {statistic: {"time_series_id", "values": {"YYYY-MM-DD": value}}}},
    and count its records in posted. A blank with a remark (such as ICE) has
    the value None here, so it can take the place of a saved number. Stops with an error if there are none,
    or fewer than min_per_day records for an average day.
    """
    records = collection_items("daily", {
        **params,
        "datetime": f"{first_day.isoformat()}/{today.isoformat()}",
        "properties": "monitoring_location_id,time_series_id,statistic_id,time,value,qualifier",
        "skipGeometry": "true",
    })
    sites, newest_seen = {}, {}
    for record in records:
        props = record["properties"]
        value = number_or_none(props.get("value"))
        day = props["time"][:10]
        if day >= today.isoformat():
            continue  # skip today's still-unfinished day
        if value is None and not props.get("qualifier"):
            continue
        posted[date.fromisoformat(day)] += 1
        site, statistic = props["monitoring_location_id"], props.get("statistic_id")
        series = sites.setdefault(site, {}).setdefault(statistic, {"time_series_id": None, "values": {}})
        series["values"][day] = value
        # Remember which USGS time series the newest value came from.
        if value is not None and day >= newest_seen.get((site, statistic), ""):
            newest_seen[(site, statistic)] = day
            series["time_series_id"] = props.get("time_series_id")

    per_day = sum(posted.values()) / (today - first_day).days
    if not sites or per_day < min_per_day:
        raise RuntimeError(f"USGS sent only {per_day:.0f} daily records for an average day; expected "
                           f"at least {max(1, min_per_day):.0f}. Nothing was saved.")
    return sites


def why_too_short(fresh, saved, first_day):
    """
    Why a download should not replace the saved values from first_day on: it
    has under 90 percent of the sites, or of the values, saved for the same
    days. None if it may replace them.
    """
    first_text = first_day.isoformat()
    last_text = max((day for statistics in saved.values() for series in statistics.values()
                     for day in series["values"]), default="")

    def count(sites):
        """(sites, values) between first_day and the last saved day."""
        per_site = [sum(first_text <= day <= last_text for series in statistics.values()
                        for day in series["values"]) for statistics in sites.values()]
        return sum(1 for values in per_site if values), sum(per_site)

    for what, now, before in zip(("sites", "values"), count(fresh), count(saved)):
        if now < MIN_SHARE_OF_SAVED * before:
            return f"{now:,} {what} where {before:,} are saved"
    return None


def with_fresh_days(saved, fresh, first_day, keep_missing):
    """
    The saved values with the downloaded ones in their place from first_day
    on. keep_missing leaves a saved value alone when the download has none.
    """
    first_text = first_day.isoformat()
    merged = {}
    for site in {**saved, **fresh}:
        merged[site] = {}
        for statistic in {**saved.get(site, {}), **fresh.get(site, {})}:
            old = saved.get(site, {}).get(statistic, {"time_series_id": None, "values": {}})
            new = fresh.get(site, {}).get(statistic, {"time_series_id": None, "values": {}})
            kept = {day: value for day, value in old["values"].items() if keep_missing or day < first_text}
            merged[site][statistic] = {"time_series_id": new["time_series_id"] or old["time_series_id"],
                                       "values": {**kept, **new["values"]}}
    return merged


def number_or_none(text):
    """
    Turn a value such as "34900" into a number. Blank or bad values, and the
    number USGS uses for "missing" (-999999), become None.
    """
    if text is None:
        return None
    try:
        value = float(text)
    except (TypeError, ValueError):
        return None
    if value != value or value == MISSING_VALUE_NUMBER:  # "nan" (not a number) means no value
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

    A reply with under 90 percent of the calendar days saved for a site, or
    of the days with a median, is not used: the saved copy stays, with its
    old date, so the site is asked for again on the next run. A site that
    never had statistics may stay empty, but not when all the sites asked for
    in the same request came back without a single median: that is a bad
    reply, and none of it is saved.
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

    def size(series_list):
        """(calendar days, days with a median) in a site's statistics, over all its series."""
        rows = [row for series in series_list for row in series["days"].values()]
        return len(rows), sum(row[MEDIAN_COLUMN] is not None for row in rows)

    started = time.monotonic()
    answers, too_short = {}, []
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
        batch_answers = {site: fetched.get(site, []) for site in batch}
        bad_batch = not any(size(series_list)[1] for series_list in batch_answers.values())
        for site, series_list in batch_answers.items():
            saved = size(cache["sites"].get(site, {}).get("series", []))
            if bad_batch or any(now < MIN_SHARE_OF_SAVED * before for now, before in zip(size(series_list), saved)):
                too_short.append(site)
        answers.update(batch_answers)
        time.sleep(PAUSE_SECONDS)

    if too_short:
        print(f"  normals: {len(too_short)} of {len(answers)} sites came back empty or short; their saved "
              f"copy stays and they are asked for again on the next run")
    for site in set(answers) - set(too_short):
        cache["sites"][site] = {"fetched": today.isoformat(), "series": answers[site]}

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
        """The most years of record behind any calendar day in a set of statistics."""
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
    USGS approach. A value equal to several points gets the one nearest the
    median: it is no lower than any of them. So a dry stream, on a date when a
    quarter of the past years were dry too, is at the 25th percentile and not
    below it.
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
        return float(max(min(ties), min(max(ties), 50)))
    if value < cleaned[0][1]:
        return float(cleaned[0][0])   # lower than anything on record for this day
    if value > cleaned[-1][1]:
        return float(cleaned[-1][0])  # higher than anything on record for this day
    for (p1, t1), (p2, t2) in zip(cleaned, cleaned[1:]):
        if t1 < value < t2:
            return p1 + (p2 - p1) * (value - t1) / (t2 - t1)
    return None


def whole_percentile(percentile):
    """
    A percentile as the whole number the site shows: the nearest one in the
    same class. A flow just under USGS's 10th percentile (9.88) is "Much below
    normal", so it is the 9th, never the 10th; 75.4 is the 76th.
    """
    if percentile is None:
        return None
    nearest = round(percentile)
    if percentile_class(nearest) != percentile_class(percentile):
        nearest += 1 if percentile > nearest else -1
    return nearest


def percentile_class(percentile):
    """
    The plain-language class for a percentile, using the USGS WaterWatch
    bands the site's legend shows.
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
