"""
Source: how full Missouri's large lakes are, from the U.S. Army Corps of
Engineers' public CWMS Data API (cwms-data.usace.army.mil), with each lake
tagged by river basin, watershed and county.

What the data is: for 15 large lakes in or touching Missouri (13 Corps of
Engineers lakes, plus Lake of the Ozarks and Lake Taneycomo, which power
companies own and whose levels the Corps also publishes):
  - the latest lake level (feet above sea level) and the day's average
    release through the dam (cubic feet per second),
  - "percent full": how much of the lake's conservation pool holds water.
    The conservation pool is the part of the lake kept for water supply,
    recreation, hydropower and river flows. Water above it is flood storage,
    which is let out again, so it does not count toward "full".
  - the same percent full 1 week, 1 month, 3 months, 6 months and 1 year ago,
  - ft_above_cons_top: how far the latest level is above (or, if negative,
    below) the top of the conservation pool on that reading's date.

Why the site uses it: the Lakes tab shows each lake, and the Lake groups tab
adds the lakes up statewide, by river basin and by Corps district, so a
reader can see at a glance whether Missouri's stored water is up or down.

Inside Missouri: in_missouri is true when the lake's dam point is inside
the Missouri state line (inside the state outline or a Missouri county
outline saved in site/data/). Bull Shoals and Norfork dams are just over
the line in Arkansas, so those two lakes are false, although most of Bull
Shoals Lake lies in Missouri. Two statewide groups follow from this:
  "Corps lakes in and near Missouri" (group statewide): all 15 lakes;
  "Lakes in Missouri" (group missouri_only): only lakes with in_missouri
      true, the figure a "Missouri water today" headline should use.

How percent full is worked out, the same way for every lake:
  conservation capacity = storage at the top of the conservation pool
                          minus storage at its bottom (both published by
                          the Corps; some lakes have a top that changes
                          with the season, which is followed day by day)
  conservation storage  = the lake's storage minus the bottom of the pool,
                          never below 0 and never above the capacity
  percent full          = conservation storage / conservation capacity x 100
A group's percent full is the sum of its lakes' conservation storage divided
by the sum of their capacities (a ratio of sums), so a big lake counts for
more than a small one. Lakes without a percent full are listed in the group
but not counted.

Lake of the Ozarks and Lake Taneycomo: their owners do not publish storage,
so they show the lake level only and their percent full is "not available".

Where it comes from: plain web requests to the Corps' CWMS Data API for the
readings and pool limits, and to the U.S. Geological Survey's Watershed
Boundary Dataset service for river basin (4-digit hydrologic unit) names.
County and 8-digit watershed come from the county and watershed files this
pipeline already saves in site/data/. No key or account is needed.

Lookbacks and the history chart use one daily series: the last reading of
each Missouri calendar day. lb_today, lb_1wk ... lb_1yr count back from the
file's data date (the date most lakes' latest readings are from) and each is
that series' value on its date, or the nearest day within 3 days, so every
lookback is a number the chart shows too.

Headlines write dates the way the site does ("Dec 21, 2026"); the date
fields themselves stay YYYY-MM-DD.

Files written in site/data/:
  lakes.geojson               one point per lake (fields in docs/DATA_CONTRACT.md)
  lake_groups.json            statewide, river basin and Corps district totals
  history/lakes/<lake_id>.json  one value per day for the last 400 days
                              (percent full, or lake level in feet when
                              storage is not published)

If one lake's data does not answer, that lake is kept with empty (null)
values and the status "not available". The run stops, keeping last night's
files, if fewer than 8 lakes have a percent full.
"""

import json
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone

from pipeline.common import DATA_DIR, now_utc_text, write_geojson, write_json
from pipeline.hub_tabs import (LOOKBACKS, is_in_missouri, load_missouri_shapes, reading_near,
                               sentence_date)
from pipeline.source_tools import (add_data_date, build_url, central_today, fetch_json_polite,
                                   to_central_date)
# The reservoir source already reads one Corps release value well; reuse it.
from pipeline.sources.corps_reservoirs import CWMS, JSON_V2, OUTFLOW_RANGE_CFS, latest_value

# The site's own plain-Python "is this point inside this outline?" test.
# (pipeline.common, imported above, makes the analysis/ folder importable.)
from analysis.geo import features_containing  # noqa: E402

SOURCE = {
    "name": "Lake levels, storage and percent full (Corps of Engineers CWMS Data API)",
    "publisher": "U.S. Army Corps of Engineers",
    "url": "https://cwms-data.usace.army.mil/cwms-data/",
}

CHECK_FILE = "lakes.geojson"
GROUPS_FILE = "lake_groups.json"
HISTORY_FOLDER = DATA_DIR / "history" / "lakes"

# Lake levels change daily; download every night.
REFRESH_DAYS = 1
# The chart histories are not kept in the repository (see .gitignore), so this
# source also runs whenever its history folder is missing.
NEEDS_FOLDERS = ["history/lakes"]

# U.S. Geological Survey watershed service, layer 2: 4-digit river basins.
RIVER_BASIN_LAYER = "https://hydro.nationalmap.gov/arcgis/rest/services/wbd/MapServer/2"
COUNTY_FILE = "missouri_counties.geojson"
WATERSHED_FILE = "watersheds_huc8.geojson"

# How many days of daily values the history files keep.
HISTORY_DAYS = 400
# A reading older than this many days is too old to call the lake's "latest".
LATEST_DAYS = 10
# A lake whose newest reading is older than this is marked "Stale".
STALE_HOURS = 48
# Look-back columns (LOOKBACKS, shared with the other tabs): today, 1 week,
# 1 month, 3, 6 and 12 months back, each the daily value on that date or
# the nearest day within 3 days of it; otherwise empty.

# The run fails (and keeps last night's files) below this many lakes with a percent full.
MIN_LAKES_WITH_PERCENT = 8

# Be polite to the Corps' server: at most 3 lakes are read at the same time,
# each one request after another.
LAKES_AT_ONCE = 3
# Stop asking for more readings after this many seconds, so a slow or broken
# server cannot hold up the whole nightly job; lakes not read are "not available".
TIME_BUDGET_SECONDS = 180

DAY_MS = 86_400_000
HOUR_MS = 3_600_000

CORPS = "U.S. Army Corps of Engineers"
DISTRICTS = {
    "NWK": "Kansas City District (NWK)",
    "SWL": "Little Rock District (SWL)",
    "MVS": "St. Louis District (MVS)",
}

# Names the Corps uses for the top and bottom of the conservation pool. They
# differ by district, so each list is tried in order until one is found.
TOP_OF_POOL = ["Top of Conservation", "Top of Multi-Purpose", "Top of Normal"]
BOTTOM_OF_POOL = ["Bottom of Conservation", "Top of Inactive", "Bottom of Normal"]

# Unit conversions, in case the Corps answers in metric units.
TO_ENGLISH_UNITS = {"m3": 1 / 1233.48183754752, "m": 1 / 0.3048}


# ---- The lakes ---------------------------------------------------------------

def kansas_city_lake(lake_id, name, lon, lat):
    """A Kansas City District lake. Its data are kept in the Corps' Missouri
    River basin database (office NWDM), with the same series names for every
    lake: <id>.Elev... for the level, <id>.Stor... for the storage."""
    return {
        "lake_id": lake_id, "lake_name": name, "district": "NWK", "owner": None,
        "office": "NWDM", "pool_limits": lake_id,
        "elevation": f"{lake_id}.Elev.Inst.1Hour.0.Best-NWK",
        "storage": f"{lake_id}.Stor.Inst.1Hour.0.Best-NWK",
        "outflow": f"{lake_id}.Flow-Out.Ave.1Day.1Day.Best-NWK",
        "lon": lon, "lat": lat,
    }


def little_rock_lake(lake_id, name, dam, lon, lat):
    """A Little Rock District lake on the White or Black River. The Corps
    names these by their dam, for example Table_Rock_Dam."""
    return {
        "lake_id": lake_id, "lake_name": name, "district": "SWL", "owner": None,
        "office": "SWL", "pool_limits": dam,
        "elevation": f"{dam}-Headwater.Elev.Inst.1Hour.0.Decodes-rev",
        "storage": f"{dam}-Headwater.Stor-Res.Inst.1Hour.0.CCP-Comp",
        "outflow": f"{dam}.Flow-Res Out.Ave.~1Day.1Day.Regi-Comp",
        "lon": lon, "lat": lat,
    }


def st_louis_lake(lake_id, name, pool, river, lon, lat):
    """A St. Louis District lake, read every 30 minutes. The Corps names the
    readings by pool and river (Mark Twain Lk-Salt) and the pool limits by
    pool alone (Mark Twain Lk)."""
    gauge = f"{pool}-{river}"
    return {
        "lake_id": lake_id, "lake_name": name, "district": "MVS", "owner": None,
        "office": "MVS", "pool_limits": pool,
        "elevation": f"{gauge}.Elev.Inst.30Minutes.0.lrgsShef-rev",
        "storage": f"{gauge}.Stor.Inst.30Minutes.0.RatingCOE",
        "outflow": f"{gauge}.Flow-Out.Ave.~1Day.1Day.lakerep-rev",
        "lon": lon, "lat": lat,
    }


# Positions are the dams, as the Corps' own location records give them.
LAKES = [
    # Kansas City District lakes in Missouri.
    kansas_city_lake("HAST", "Truman Lake", -93.4055, 38.2630),
    kansas_city_lake("STON", "Stockton Lake", -93.7695, 37.6938),
    kansas_city_lake("PODT", "Pomme de Terre Lake", -93.3177, 37.9034),
    kansas_city_lake("SMIE", "Smithville Lake", -94.5567, 39.3994),
    kansas_city_lake("LNGB", "Long Branch Lake", -92.5152, 39.7522),
    kansas_city_lake("BSPM", "Blue Springs Lake", -94.3355, 39.0172),
    kansas_city_lake("LGVM", "Longview Lake", -94.4683, 38.9234),
    # Little Rock District lakes. Bull Shoals and Norfork dams are just over
    # the line in Arkansas; most of Bull Shoals Lake is in Missouri.
    little_rock_lake("TABR", "Table Rock Lake", "Table_Rock_Dam", -93.3110, 36.5950),
    little_rock_lake("BULL", "Bull Shoals Lake", "Bull_Shoals_Dam", -92.5750, 36.3660),
    little_rock_lake("NORF", "Norfork Lake", "Norfork_Dam", -92.2380, 36.2490),
    little_rock_lake("CLWA", "Clearwater Lake", "Clearwater_Dam", -90.7710, 37.1350),
    # St. Louis District lakes.
    st_louis_lake("MKTW", "Mark Twain Lake", "Mark Twain Lk", "Salt", -91.6440, 39.5250),
    st_louis_lake("WAPP", "Wappapello Lake", "Wappapello Lk", "St Francis", -90.2840, 36.9280),
    # Lakes owned by power companies. The Corps publishes their level only,
    # so their percent full is "not available". Bagnell Dam's release is published.
    {"lake_id": "BAGL", "lake_name": "Lake of the Ozarks", "district": None,
     "owner": "Ameren Missouri", "office": "NWDM", "pool_limits": "BAGL",
     "elevation": "BAGL.Elev.Inst.1Hour.0.Best-NWK", "storage": None,
     "outflow": "BAGL.Flow-Out.Ave.1Day.1Day.Best-NWK", "lon": -92.6247, "lat": 38.2040},
    {"lake_id": "TANY", "lake_name": "Lake Taneycomo", "district": None,
     "owner": "Liberty Utilities (Empire District)", "office": "SWL", "pool_limits": "Powersite",
     "elevation": "Powersite-Headwater.Elev.Inst.1Hour.0.Decodes-rev", "storage": None,
     "outflow": None, "lon": -93.1253, "lat": 36.6581},
]


# ---- Main steps ---------------------------------------------------------------

def build():
    """Read every lake, tag it, add up the groups and save the three kinds of file."""
    started = time.monotonic()
    deadline = started + TIME_BUDGET_SECONDS
    print(f"Lakes: reading {len(LAKES)} lakes from the Corps' CWMS Data API")

    with ThreadPoolExecutor(max_workers=LAKES_AT_ONCE) as pool:
        rows = list(pool.map(lambda lake: read_lake_safely(lake, deadline), LAKES))
    rows.sort(key=lambda row: row["lake_name"])

    with_percent = [row for row in rows if row["pct_full"] is not None]
    if len(with_percent) < MIN_LAKES_WITH_PERCENT:
        # Too few lakes to make honest totals. Stop before saving anything, so
        # the website keeps last night's files.
        raise RuntimeError(f"Only {len(with_percent)} lakes have a percent full "
                           f"(at least {MIN_LAKES_WITH_PERCENT} are needed)")

    tag_places(rows)
    # The data date: the day most lakes' latest readings are from. The
    # lookbacks count back from it, like the other tabs' lookbacks.
    data_date = most_common_date([row["pct_date"] or row["obs_date"] for row in rows])
    add_lookbacks(rows, data_date)
    for row in rows:
        row["headline"] = lake_headline(row)
    groups = build_groups(rows)

    features = [lake_feature(row) for row in rows]
    lakes_path = write_geojson(CHECK_FILE, features, SOURCE)
    add_data_date(lakes_path, data_date)

    groups_path = write_json(GROUPS_FILE, groups, SOURCE, record_count=len(groups))
    statewide = groups[0]
    add_data_date(groups_path, statewide["as_of"])

    write_history_files(rows)

    for row in rows:
        print(f"  {row['lake_name']:<22} {row['data_status']:<14} level {row['elev_ft']} ft, "
              f"{row['pct_full']}% full, 1 year ago {row['lb_1yr']}%, outflow {row['outflow_cfs']} cfs")
    for group in groups:
        print(f"  {group['group_type']:<15} {group['group_name']:<34} {group['pct_full']}% "
              f"({group['lakes_counted']} of {group['lakes_total']} counted)")
    print(f"Lakes: saved {len(rows)} lakes ({len(with_percent)} with percent full) and "
          f"{len(groups)} groups; {time.monotonic() - started:.0f} s")
    return {"file": CHECK_FILE, "records": len(rows), **SOURCE}


def read_lake_safely(lake, deadline):
    """Read one lake. Any unexpected problem leaves that lake empty instead
    of stopping the whole run."""
    try:
        return read_lake(lake, deadline)
    except Exception as error:  # one broken lake must not cost the others
        print(f"  {lake['lake_name']}: not read ({error})")
        return empty_row(lake)


def empty_row(lake):
    """A lake with no readings: every value empty, status "not available"."""
    row = {
        "lake": lake, "lake_id": lake["lake_id"], "lake_name": lake["lake_name"],
        "elev_ft": None, "obs_date": None, "top_cons_ft": None, "ft_above_cons_top": None,
        "cons_storage_af": None, "cons_capacity_af": None, "pct_full": None, "pct_date": None,
        "outflow_cfs": None, "data_status": "not available",
        # {date: (conservation storage, capacity)} from the last reading of
        # each day: the one series behind both the lookbacks and the history.
        "daily_parts": {},
        "lookback_parts": {key: None for key, _ in LOOKBACKS}, "history": [],
        # Percent full where storage is published, else lake level in feet.
        "history_unit": "percent" if lake["storage"] else "ft", "history_kind": "none",
    }
    for key, _ in LOOKBACKS:
        row["lb_" + key] = None
    return row


def read_lake(lake, deadline):
    """Download one lake's pool limits, level, storage and release, and work
    out its percent full now and on each of the last 400 days. (The
    lookbacks are picked from those days later, in add_lookbacks, once the
    file's data date is known.)"""
    row = empty_row(lake)
    limits = fetch_pool_limits(lake, deadline)
    # A full 400 days of levels: they become the history for lakes without storage.
    levels = fetch_series(lake["office"], lake["elevation"], deadline)
    storage = fetch_series(lake["office"], lake["storage"], deadline) if lake["storage"] else []
    outflow = None
    if lake["outflow"] and time.monotonic() < deadline:
        outflow = latest_value(lake["office"], lake["outflow"], daily_average=True,
                               allowed=OUTFLOW_RANGE_CFS)

    now = datetime.now(timezone.utc)
    now_ms = now.timestamp() * 1000
    recent_ms = now_ms - LATEST_DAYS * DAY_MS

    def conservation(stamp_ms, storage_af):
        """(conservation storage, conservation capacity) for one storage reading."""
        return conservation_parts(limits, storage_af, ms_to_utc(stamp_ms))

    row["outflow_cfs"] = None if outflow is None else round(outflow["value"])

    # The top of the conservation pool is taken for the time of the latest
    # level reading (some lakes' tops change with the season), so that
    # ft_above_cons_top compares the level with the top for the same date.
    newest_ms = None
    top_moment = now
    if levels and levels[-1][0] >= recent_ms:
        stamp_ms, value = levels[-1]
        row["elev_ft"] = round(value, 2)
        row["obs_date"] = central_date_text(stamp_ms)
        newest_ms = stamp_ms
        top_moment = ms_to_utc(stamp_ms)
    row["top_cons_ft"] = rounded(pick_limit(limits, "Elev", TOP_OF_POOL, top_moment), 2)
    if row["elev_ft"] is not None and row["top_cons_ft"] is not None:
        # From the two published numbers, so anyone can check it from the file.
        # Negative means the lake is below the top of its conservation pool.
        row["ft_above_cons_top"] = round(row["elev_ft"] - row["top_cons_ft"], 2)

    if storage and storage[-1][0] >= recent_ms:
        stamp_ms, value = storage[-1]
        parts = conservation(stamp_ms, value)
        if parts:
            cons, cap = parts
            row["cons_storage_af"] = round(cons)
            row["cons_capacity_af"] = round(cap)
            row["pct_full"] = percent_full(parts)
            row["pct_date"] = central_date_text(stamp_ms)
        newest_ms = max(newest_ms or 0, stamp_ms)

    if newest_ms is None:
        row["data_status"] = "not available"
    elif now_ms - newest_ms > STALE_HOURS * HOUR_MS:
        row["data_status"] = "Stale"
    else:
        row["data_status"] = "Current"

    # One value per day (the day's last reading), for the history chart and
    # the lookbacks alike: percent full where storage is published, else the
    # lake level.
    first_day = central_today() - timedelta(days=HISTORY_DAYS - 1)
    for stamp_ms, value in last_reading_each_day(storage, first_day):
        parts = conservation(stamp_ms, value)
        if parts:
            row["daily_parts"][to_central_date(ms_to_utc(stamp_ms))] = parts
    if row["daily_parts"]:
        percent_days = [[day.isoformat(), percent_full(parts)]
                        for day, parts in sorted(row["daily_parts"].items())]
        row.update(history=percent_days, history_unit="percent", history_kind="percent")
    elif levels:
        row.update(history=[[central_date_text(stamp_ms), round(value, 2)]
                            for stamp_ms, value in last_reading_each_day(levels, first_day)],
                   history_unit="ft", history_kind="level")
    return row


# ---- Talking to the Corps' data service ----------------------------------------

def fetch_series(office, series_name, deadline):
    """
    Every good reading of one Corps data series over the last 401 days, as a
    list of (time in milliseconds, value), oldest first. Empty if the series
    does not answer.

    The Corps marks each value with a quality code; values marked missing or
    rejected are skipped, as are the "no value" placeholders (-9999 and lower).
    The service hands out up to 20,000 readings per page; this follows the
    pages if a series is longer.
    """
    end = datetime.now(timezone.utc)
    begin = end - timedelta(days=HISTORY_DAYS + 1)
    params = {
        "office": office,
        "name": series_name,
        "begin": begin.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "end": end.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "unit": "EN",              # feet and acre-feet
        "page-size": "20000",
    }
    readings = []
    for _page in range(10):
        if time.monotonic() > deadline:
            print(f"  {series_name}: skipped, the run's time budget is used up")
            return []
        try:
            reply = fetch_json_polite(CWMS + "timeseries", params, headers=JSON_V2,
                                      timeout=60, tries=2, wait_seconds=5)
        except RuntimeError as error:
            print(f"  {series_name}: not available ({error})")
            return []
        if not reply:
            print(f"  {series_name}: not found")
            return []
        for stamp_ms, value, *quality in reply.get("values") or []:
            if is_good(value, quality[0] if quality else None):
                readings.append((stamp_ms, float(value)))
        next_page = reply.get("next-page")
        if not next_page:
            break
        params["page"] = next_page
    readings.sort()
    return readings


def is_good(value, quality):
    """True for a real reading: present, not a placeholder, not flagged."""
    if value is None or value != value or value <= -9999:   # value != value catches "not a number"
        return False
    # Quality code bits: 4 = missing, 16 = rejected. No code means not screened, which is kept.
    return quality is None or not (quality & 4 or quality & 16)


def fetch_pool_limits(lake, deadline):
    """
    The lake's published pool limits ("location levels"), such as the top and
    bottom of the conservation pool, for both level (feet) and storage
    (acre-feet). Returns {("Elev" or "Stor", limit name): limit record}.
    When a limit has been revised, only the newest version is kept.
    """
    if time.monotonic() > deadline:
        return {}
    base = lake["pool_limits"]
    try:
        reply = fetch_json_polite(CWMS + "levels", {
            "office": lake["office"],
            "level-id-mask": f"{base}.*",
            "unit": "EN",
            "page-size": "1000",
        }, headers=JSON_V2, timeout=60, tries=2, wait_seconds=5)
    except RuntimeError as error:
        print(f"  {lake['lake_name']}: pool limits not available ({error})")
        return {}
    limits = {}
    for limit in (reply or {}).get("levels") or []:
        limit_id = limit.get("location-level-id") or ""
        if not limit_id.startswith(base + "."):
            continue  # a nearby gauge whose name starts the same way
        # "Stor-Res" and "Elev-Pool" are storage and level too.
        kind = (limit.get("parameter-id") or "").split("-")[0]
        if kind not in ("Elev", "Stor"):
            continue
        key = (kind, limit.get("specified-level-id"))
        if key not in limits or (limit.get("level-date") or "") > (limits[key].get("level-date") or ""):
            limits[key] = limit
    return limits


# ---- Pool limits and percent full ------------------------------------------------

def limit_value(limit, moment):
    """
    The value of one pool limit at a moment. Most limits are a single number.
    Some change with the season (for example a higher summer pool): those are
    published as points through the year, and the value between two points
    is read off the straight line joining them.
    """
    factor = TO_ENGLISH_UNITS.get(limit.get("level-units-id"), 1)
    if limit.get("constant-value") is not None:
        return float(limit["constant-value"]) * factor
    points = limit.get("seasonal-values") or []
    if not points:
        return None
    origin = datetime.fromisoformat(
        (limit.get("interval-origin") or "2000-01-01T06:00:00Z").replace("Z", "+00:00"))
    period_months = int(limit.get("interval-months") or 12)
    # The start of the yearly cycle that contains the moment.
    start = origin.replace(year=moment.year)
    if start > moment:
        start = start.replace(year=moment.year - 1)
    dated = sorted((add_months(start, int(p.get("offset-months") or 0))
                    + timedelta(minutes=int(p.get("offset-minutes") or 0)), float(p["value"]))
                   for p in points)
    # Repeat the last point before the cycle and the first point after it,
    # so moments near the ends of the cycle still sit between two points.
    period = timedelta(days=365.25 * period_months / 12)
    dated = [(dated[-1][0] - period, dated[-1][1])] + dated + [(dated[0][0] + period, dated[0][1])]
    straight_line = limit.get("interpolate-string", "T") != "F"
    for (time_a, value_a), (time_b, value_b) in zip(dated, dated[1:]):
        if time_a <= moment <= time_b:
            if time_b == time_a or not straight_line:
                return value_a * factor
            share = (moment - time_a).total_seconds() / (time_b - time_a).total_seconds()
            return (value_a + (value_b - value_a) * share) * factor
    return dated[-1][1] * factor


def add_months(moment, months):
    """The same day and time a number of months later."""
    year, month_index = divmod(moment.month - 1 + months, 12)
    return moment.replace(year=moment.year + year, month=month_index + 1)


def pick_limit(limits, kind, names, moment):
    """The first of several limit names that this lake publishes, at a moment."""
    for name in names:
        limit = limits.get((kind, name))
        if limit:
            value = limit_value(limit, moment)
            if value is not None:
                return value
    return None


def percent_full(parts):
    """Percent full, 1 decimal, from (conservation storage, conservation capacity)."""
    storage, capacity = parts
    return round(100 * storage / capacity, 1)


def conservation_parts(limits, storage_af, moment):
    """
    (conservation storage, conservation capacity) in acre-feet, or None when
    the lake does not publish the top of its conservation pool in acre-feet.
    A lake with no published bottom is taken to have a bottom of 0.
    """
    top = pick_limit(limits, "Stor", TOP_OF_POOL, moment)
    bottom = pick_limit(limits, "Stor", BOTTOM_OF_POOL, moment) or 0.0
    if top is None or top <= bottom:
        return None
    capacity = top - bottom
    # Water above the top of the pool is flood storage and does not count.
    return max(0.0, min(storage_af - bottom, capacity)), capacity


# ---- Readings over time ---------------------------------------------------------

def add_lookbacks(rows, data_date):
    """
    Percent full at each lookback for every lake, counting back from the
    file's data date (YYYY-MM-DD). Each is taken from the lake's daily
    series, the same values its history chart shows: the day's value, or
    the nearest day's within 3 days (see pipeline/hub_tabs.py). The parts
    (storage and capacity) are kept too, for the group totals.
    """
    today = date.fromisoformat(data_date)
    for row in rows:
        for key, days_back in LOOKBACKS:
            parts = reading_near(row["daily_parts"], today - timedelta(days=days_back))
            row["lookback_parts"][key] = parts
            row["lb_" + key] = None if parts is None else percent_full(parts)


def last_reading_each_day(readings, first_day):
    """The last reading of each Missouri (Central time) calendar day, from first_day on."""
    by_day = {}
    for stamp_ms, value in readings:
        day = to_central_date(ms_to_utc(stamp_ms))
        if day >= first_day:
            by_day[day] = (stamp_ms, value)   # later readings replace earlier ones
    return [by_day[day] for day in sorted(by_day)]


def ms_to_utc(stamp_ms):
    """Turn a time in milliseconds since 1970 (as the Corps' service gives it) into a UTC date and time."""
    return datetime.fromtimestamp(stamp_ms / 1000, tz=timezone.utc)


def central_date_text(stamp_ms):
    """The Missouri calendar date of a reading, written YYYY-MM-DD."""
    return to_central_date(ms_to_utc(stamp_ms)).isoformat()


def rounded(value, places):
    """Round a number to this many decimal places; a missing value stays missing."""
    return None if value is None else round(value, places)


def most_common_date(dates):
    """The date most lakes report (the latest one if tied)."""
    counts = Counter(d for d in dates if d)
    if not counts:
        return None
    return max(counts, key=lambda d: (counts[d], d))


# ---- Where each lake is: county, watershed and river basin --------------------------

def tag_places(rows):
    """
    Add county, 8-digit watershed (huc8), river basin and in_missouri to
    each lake by checking which county and watershed outline its dam point
    falls inside, and whether it is inside the Missouri state line. Dams
    outside Missouri get no county (the county file is Missouri only).
    """
    counties = load_features(COUNTY_FILE)
    watersheds = load_features(WATERSHED_FILE)
    missouri = load_missouri_shapes()
    for row in rows:
        lake = row["lake"]
        county = features_containing(lake["lon"], lake["lat"], counties)
        watershed = features_containing(lake["lon"], lake["lat"], watersheds)
        row["county"] = county[0]["properties"]["name"] if county else None
        row["huc8"] = watershed[0]["properties"]["huc8"] if watershed else None
        row["in_missouri"] = is_in_missouri(lake["lon"], lake["lat"], missouri)

    names = river_basin_names(sorted({row["huc8"][:4] for row in rows if row["huc8"]}))
    for row in rows:
        code = row["huc8"][:4] if row["huc8"] else None
        row["river_basin"] = f"{names[code]} ({code})" if code in names else None


def load_features(filename):
    """The features of a data file built earlier in the same run (site/data/<filename>)."""
    with open(DATA_DIR / filename, encoding="utf-8") as f:
        return json.load(f)["features"]


def river_basin_names(codes):
    """
    {4-digit code: river basin name} from the USGS watershed service. If the
    service does not answer, the names saved in last night's lakes file are
    used instead (basin names almost never change).
    """
    if not codes:
        return {}
    quoted = ",".join(f"'{code}'" for code in codes)
    try:
        reply = fetch_json_polite(RIVER_BASIN_LAYER + "/query", {
            "where": f"huc4 IN ({quoted})",
            "outFields": "huc4,name",
            "returnGeometry": "false",
            "f": "json",
        }, timeout=60, tries=2, wait_seconds=5)
        names = {f["attributes"]["huc4"]: f["attributes"]["name"]
                 for f in (reply or {}).get("features", [])}
    except RuntimeError as error:
        print(f"  river basin names not available from the USGS ({error}); using last night's")
        names = {}
    if not set(codes) <= set(names):
        names = {**saved_river_basin_names(), **names}
    return names


def saved_river_basin_names():
    """River basin names from last night's lakes file, read from "Name (code)"."""
    path = DATA_DIR / CHECK_FILE
    if not path.exists():
        return {}
    with open(path, encoding="utf-8") as f:
        features = json.load(f).get("features", [])
    names = {}
    for feature in features:
        basin = feature["properties"].get("river_basin")
        if basin and basin.endswith(")") and " (" in basin:
            name, code = basin[:-1].rsplit(" (", 1)
            names[code] = name
    return names


# ---- What is saved ------------------------------------------------------------------

def lake_headline(row):
    """One plain sentence about the lake for the site's lists and pop-ups."""
    name = row["lake_name"]
    stale = row["data_status"] == "Stale"
    if row["pct_full"] is not None:
        if stale:
            return (f"{name} was {row['pct_full']:.1f}% full on {sentence_date(row['pct_date'])}, "
                    f"the latest reading available.")
        return f"{name} is {row['pct_full']:.1f}% full as of {sentence_date(row['pct_date'])}."
    if row["elev_ft"] is not None:
        reason = ("because storage is not published for this lake" if not row["lake"]["storage"]
                  else "because no recent storage reading was published")
        return (f"{name} was at {row['elev_ft']:.2f} ft above sea level on "
                f"{sentence_date(row['obs_date'])}; percent full is not available {reason}.")
    return f"{name}: lake data are not available right now."


def lake_feature(row):
    """One lake as a map point with exactly the fields in the data contract."""
    lake = row["lake"]
    district = DISTRICTS.get(lake["district"])
    properties = {
        "lake_id": row["lake_id"],
        "lake_name": row["lake_name"],
        "owner": lake["owner"] or f"{CORPS}, {district.split(' (')[0]}",
        "corps_district": district,
        "river_basin": row["river_basin"],
        "huc8": row["huc8"],
        "county": row["county"],
        # Added for the statewide map: is the dam inside the Missouri state line?
        "in_missouri": row["in_missouri"],
        "elev_ft": row["elev_ft"],
        "obs_date": row["obs_date"],
        "top_cons_ft": row["top_cons_ft"],
        # Added: the latest level minus the top of the conservation pool (ft).
        "ft_above_cons_top": row["ft_above_cons_top"],
        "cons_storage_af": row["cons_storage_af"],
        "cons_capacity_af": row["cons_capacity_af"],
        "pct_full": row["pct_full"],
        "pct_date": row["pct_date"],
    }
    for key, _ in LOOKBACKS:
        properties["lb_" + key] = row["lb_" + key]
    properties.update({
        "outflow_cfs": row["outflow_cfs"],
        "data_status": row["data_status"],
        "headline": row["headline"],
    })
    return {
        "type": "Feature",
        "properties": properties,
        "geometry": {"type": "Point", "coordinates": [round(lake["lon"], 5), round(lake["lat"], 5)]},
    }


def build_groups(rows):
    """
    Group totals: all 15 lakes ("Corps lakes in and near Missouri"), the
    lakes whose dams are inside Missouri ("Lakes in Missouri"), each river
    basin, and each Corps district. The all-lakes group is always first.

    The all-lakes group includes Bull Shoals and Norfork, whose dams are in
    Arkansas (about a third of the counted capacity in December 2026), so
    its name says "in and near Missouri"; most of its lakes are Corps lakes
    (Lake of the Ozarks and Lake Taneycomo are listed but not counted,
    having no published storage). A headline about Missouri alone should
    use the "Lakes in Missouri" group.
    """
    in_missouri = [row for row in rows if row["in_missouri"]]
    groups = [
        make_group("statewide", "Statewide", "Corps lakes in and near Missouri",
                   "Corps lakes in and near Missouri", rows),
        make_group("missouri_only", "Statewide", "Lakes in Missouri",
                   "Lakes in Missouri", in_missouri),
    ]
    basins = sorted({row["river_basin"] for row in rows if row["river_basin"]})
    for basin in basins:
        code = basin.rsplit("(", 1)[-1].rstrip(")")
        members = [row for row in rows if row["river_basin"] == basin]
        groups.append(make_group(f"basin_{code}", "River basin", basin,
                                 f"Lakes in the {basin} river basin", members))
    for code, district in DISTRICTS.items():
        members = [row for row in rows if row["lake"]["district"] == code]
        groups.append(make_group(f"district_{code.lower()}", "Corps district", district,
                                 f"{district} lakes", members))
    return groups


def make_group(group_id, group_type, group_name, subject, members):
    """
    One group's totals. Percent full is a ratio of sums: the members' saved
    conservation storage added up, divided by their saved capacities added
    up, so anyone can check it from lakes.geojson.
    """
    counted = [row for row in members if row["pct_full"] is not None]
    storage = sum(row["cons_storage_af"] for row in counted)
    capacity = sum(row["cons_capacity_af"] for row in counted)
    pct = round(100 * storage / capacity, 1) if counted and capacity else None
    as_of = max((row["pct_date"] for row in counted), default=None)
    group = {
        "group_id": group_id,
        "group_type": group_type,
        "group_name": group_name,
        "pct_full": pct,
        "storage_af": storage if counted else None,
        "capacity_af": capacity if counted else None,
        "lakes_counted": len(counted),
        "lakes_total": len(members),
        "members": [row["lake_id"] for row in members],
        "as_of": as_of,
    }
    # The same ratio of sums at each look-back date, over the lakes with a
    # reading near that date.
    for key, _ in LOOKBACKS[1:]:
        parts = [row["lookback_parts"][key] for row in members if row["lookback_parts"][key]]
        total_capacity = sum(cap for _, cap in parts)
        group["lb_" + key] = (round(100 * sum(cons for cons, _ in parts) / total_capacity, 1)
                              if parts and total_capacity else None)
    if pct is None:
        group["headline"] = f"{subject}: percent full is not available right now."
    else:
        lakes_word = "lake" if len(members) == 1 else "lakes"
        group["headline"] = (f"{subject} are {pct:.1f}% full as of {sentence_date(as_of)} "
                             f"({len(counted)} of {len(members)} {lakes_word} counted).")
    return group


def write_history_files(rows):
    """
    Save site/data/history/lakes/<lake_id>.json for each lake: one value per
    day for the last 400 days. Files for lakes no longer on the list are
    removed so nothing out of date is left behind.
    """
    HISTORY_FOLDER.mkdir(parents=True, exist_ok=True)
    keep = {f"{row['lake_id']}.json" for row in rows}
    for old in HISTORY_FOLDER.glob("*.json"):
        if old.name not in keep:
            old.unlink()

    for row in rows:
        lake = row["lake"]
        name = row["lake_name"]
        if row["history_kind"] == "percent":
            series_name = lake["storage"]
            label = f"{name}: percent of the conservation pool full (last reading of each day)"
        elif row["history_kind"] == "level":
            series_name = lake["elevation"]
            why = ("storage is not published for this lake" if not lake["storage"]
                   else "storage readings were not available on this run")
            label = (f"{name}: lake level in feet above sea level (last reading of each day). "
                     f"Percent full is not available because {why}.")
        else:
            series_name = lake["storage"] or lake["elevation"]
            label = f"{name}: lake data are not available right now"
        document = {
            "metadata": {
                "source": SOURCE["name"],
                "publisher": SOURCE["publisher"],
                "source_url": build_url(CWMS + "timeseries",
                                        {"office": lake["office"], "name": series_name}),
                "retrieved_utc": now_utc_text(),
                "record_count": len(row["history"]),
                "data_date": row["history"][-1][0] if row["history"] else None,
                "unit": row["history_unit"],
                "label": label,
            },
            "series": row["history"],
        }
        with open(HISTORY_FOLDER / f"{row['lake_id']}.json", "w", encoding="utf-8") as f:
            json.dump(document, f, separators=(",", ":"))
