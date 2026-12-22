"""
Source: USGS streamgages measuring river and stream flow in and around
Missouri, from the USGS Water Data APIs.

Which area: the gages inside a box around Missouri (96.3 to 88.6 degrees
west, 35.5 to 41.1 degrees north). Every place within about 28 miles of
the state is inside the box, but the box is a rectangle and reaches much
farther at its corners: in December 2026, 262 of the 493 gages were
outside Missouri, 137 of them more than 30 miles past the state line and
the farthest about 150 miles (Vermilion River at Pontiac, Illinois).
in_missouri (below) says which gages are inside the state line.

What it is used for: the site report's "Available water" section lists the
gages near a site and downstream of it, with
  - the latest flow (cubic feet per second, "cfs") and its date, and
    flow_kind saying which kind of value it is:
      "daily mean"     the mean of the latest complete day (most gages), or
      "latest reading" the gage's newest reading (usually every 15
                       minutes), used when the gage publishes no daily
                       mean or its newest daily mean is two or more days
                       older than its newest reading (15 of 493 gages
                       in December 2026),
  - how that flow compares with past flows on the same calendar day
    (its percentile, and a plain class such as "Below normal"). USGS
    builds those statistics from daily means, so only a daily mean is
    ranked. A latest reading is not ranked: its percentile is empty and
    its percentile_class is "Not ranked". (Ranking the gage's older daily
    mean instead would put a percentile for one day and value next to a
    flow for another, the mismatch this rule avoids.) Gages without
    enough years of statistics are "Not ranked" too.
  - the 7-day, 10-year low flow ("7Q10"): the lowest average flow over 7
    days in a row that is expected about once every 10 years. Permit
    writers and water planners use it as the "dry-year" flow of a stream.

Where it comes from (all public, no key or account needed):
  - USGS Water Data API, api.waterdata.usgs.gov: daily mean flows, latest
    readings, and the name and drainage area of each gage.
  - USGS Water Data Statistics API: the flow percentiles for each day of
    the year, computed by USGS from approved past records. Comparing with
    these needs no history download.
  - USGS GageStats (part of StreamStats): published low-flow statistics,
    including the 7Q10, for each gage.

Which gages are listed: every gage in the area that reported a flow in the
last 30 days. "active" is true when it reported within the last 7 days;
false means the gage is temporarily not reporting (ice, equipment, repairs)
and the flow shown is its last one, with its date.

The hub's Streamflow tab also uses
  - county: the county USGS records for the gage, with its state
    ("Jackson County, MO", "Johnson County, KS").
  - in_missouri: true when the gage is inside the Missouri state line
    (inside the state outline or a Missouri county outline saved in
    site/data/). Statewide headlines count only these gages; the map may
    still show the others. This outline test is the rule even though USGS
    also records a state for each gage; the build log lists any gage where
    the two disagree (two Kansas gages within about 50 m of the line in
    December 2026).
  - river_basin and huc8: the river basin (name and 4-digit code) and the
    8-digit watershed the gage is in.
  - lb_today, lb_1wk, lb_1mo, lb_3mo, lb_6mo, lb_1yr: daily mean flow (cfs)
    "today" and 7, 30, 91, 182 and 365 days earlier. "Today" is the file's
    data date: the latest full day most gages have reported (normally
    yesterday). lb_today is the daily mean of exactly that day, so it is
    the same number the history chart shows for that day, and empty for a
    gage with no daily mean that day. The others are the daily mean nearest
    their date within 3 days, else empty.
  - site/data/history/gages/<id>.json: the daily mean flow for the last
    400 days, for every listed gage that publishes daily means.

The 400 days of daily means are kept in pipeline/cache/ between nightly
runs, so a normal night downloads only the last 30 days (the same request
the latest-flow list has always needed); the full 400 days (about 200,000
values in four requests, under a minute) are downloaded on a first run,
after a lost cache, and every 30 days to pick up USGS corrections.
"""

import json
import time
import urllib.error
import urllib.request
from collections import Counter
from datetime import date, datetime, timedelta, timezone

from pipeline.common import DATA_DIR, USER_AGENT, write_geojson
from pipeline.hub_tabs import (HISTORY_DAYS, empty_lookbacks, is_in_missouri, load_missouri_shapes,
                               load_watersheds, lookback_values, watershed_labels,
                               write_history_files)
from pipeline.source_tools import (RATE_LIMIT_PAUSES, add_data_date, central_today,
                                   fetch_json_polite, to_central_date)
from pipeline.usgs_water_data import (CACHE_DIR, STATE_ABBREVIATIONS, bbox_text, collection_items,
                                      county_label, daily_values_with_history,
                                      day_of_year_normals, monitoring_locations, number_or_none,
                                      percentile_class, percentile_for_day, pick_normals)

SOURCE = {
    "name": "Streamgage flows, flow percentiles and 7Q10 low flows",
    "publisher": "U.S. Geological Survey",
    "url": "https://api.waterdata.usgs.gov/ogcapi/v1/collections/daily",
}

OUTPUT_FILE = "streamgages.geojson"
CHECK_FILE = OUTPUT_FILE

# Flows change every day; download them every night.
REFRESH_DAYS = 1
# The chart histories are not kept in the repository (see .gitignore), so this
# source also runs whenever its history folder is missing.
NEEDS_FOLDERS = ["history/gages"]

# USGS code for stream discharge (flow), and for a daily mean value.
DISCHARGE = "00060"
DAILY_MEAN = "00003"

# What flow_cfs is: a complete day's mean, or the gage's newest reading.
FLOW_DAILY_MEAN = "daily mean"
FLOW_LATEST_READING = "latest reading"
# percentile_class of a gage whose flow is not ranked (see the top of this file).
NOT_RANKED = "Not ranked"

# A gage that reported within this many days is listed.
LISTED_IF_REPORTED_WITHIN_DAYS = 30
# A gage that reported within this many days counts as active.
ACTIVE_IF_REPORTED_WITHIN_DAYS = 7

# USGS GageStats: one gage per request, so the 7Q10 values are kept in
# pipeline/cache/ and each gage is looked up again only every 180 days.
GAGESTATS_STATION_URL = "https://streamstats.usgs.gov/gagestatsservices/stations/"
Q7_10_RECHECK_DAYS = 180
# At most this many gages are looked up in one night (and for at most four
# minutes), so a first run with an empty cache stays well inside the
# 10-minute limit; the rest are filled in on the following nights.
Q7_10_LOOKUPS_PER_RUN = 150
Q7_10_TIME_BUDGET_SECONDS = 240
# GageStats is part of USGS StreamStats, which has had long outages. Before
# any look-up, one quick request checks that it answers at all; if it does
# not within this many seconds, the step is skipped for the night (no
# retries), so an outage costs the run seconds, not minutes.
GAGESTATS_PROBE_TIMEOUT_SECONDS = 10
# Each look-up after a good probe: one try with this timeout. A gage whose
# look-up fails stays due and is tried again on a later night.
GAGESTATS_LOOKUP_TIMEOUT_SECONDS = 15
# Stop looking up for the night after this many failures in a row.
GAGESTATS_FAILURES_TO_STOP = 2

# The two gages the checks always expect to see.
SANITY_GAGES = ("USGS-06893000", "USGS-06894650")


def build():
    """Download the gages and their flows and save site/data/streamgages.geojson."""
    started = time.monotonic()
    today = central_today()
    print(f"Streamgages: downloading flows (today in Missouri is {today})")

    history = daily_flow_history(today)
    daily = latest_daily_flows(history, today)
    print(f"  {len(daily)} gages with a daily mean flow in the last "
          f"{LISTED_IF_REPORTED_WITHIN_DAYS} days")
    readings = latest_continuous_flows(today)
    print(f"  {len(readings)} gages with a reading in the last 7 days")

    # Use the daily mean (the value USGS ranks against past years) unless the
    # gage has no daily mean, or a much newer reading. Each flow remembers
    # which kind it is, for flow_kind and for the ranking below.
    flows = {}
    for site in set(daily) | set(readings):
        day_value = daily.get(site)
        reading = readings.get(site)
        if day_value and (not reading or day_value["date"] >= reading["date"] - timedelta(days=1)):
            flows[site] = {**day_value, "kind": FLOW_DAILY_MEAN}
        else:
            flows[site] = {**reading, "kind": FLOW_LATEST_READING}

    places = monitoring_locations(flows, ["monitoring_location_name", "drainage_area",
                                          "county_name", "state_code", "hydrologic_unit_code"])
    print(f"  names and drainage areas for {len(places)} gages")

    normals = day_of_year_normals(list(flows), DISCHARGE, "streamgage_normals", today)
    low_flows = seven_day_ten_year_low_flows(sorted(flows), today)
    watersheds = load_watersheds(today)
    missouri = load_missouri_shapes()
    # Gages whose USGS state record disagrees with the outline test, for the log.
    state_disagreements = []

    features = []
    for site in sorted(flows):
        place = places.get(site)
        if not place or not place.get("geometry"):
            print(f"  skipped {site}: USGS gave no location")
            continue
        flow = flows[site]
        percentile = flow_percentile(flow, normals.get(site, []))
        lon, lat = place["geometry"]["coordinates"][:2]
        props = place.get("properties", {})
        in_missouri = is_in_missouri(lon, lat, missouri)
        if (STATE_ABBREVIATIONS.get(str(props.get("state_code") or "")) == "MO") != in_missouri:
            state_disagreements.append(f"{site} ({props.get('monitoring_location_name')})")
        features.append({
            "type": "Feature",
            "properties": {
                "id": site,
                "name": props.get("monitoring_location_name"),
                "drainage_sqmi": number_or_none(props.get("drainage_area")),
                "flow_cfs": tidy_number(flow["value"]),
                "flow_date": flow["date"].isoformat(),
                "percentile": percentile,
                "percentile_class": NOT_RANKED if percentile is None else percentile_class(percentile),
                "q7_10_cfs": low_flows.get(site),
                "active": flow["date"] >= today - timedelta(days=ACTIVE_IF_REPORTED_WITHIN_DAYS),
                # Added for the hub's Streamflow tab.
                "county": county_label(props),
                # Added for the statewide map: inside the Missouri state line?
                "in_missouri": in_missouri,
                **watershed_labels(lon, lat, watersheds, props.get("hydrologic_unit_code")),
                **empty_lookbacks(),  # filled in below, once the data date is known
                # Added so a reader can tell a daily mean from a single reading.
                "flow_kind": flow["kind"],
            },
            "geometry": {"type": "Point", "coordinates": [round(lon, 5), round(lat, 5)]},
        })

    # Stop with an error rather than publish a nearly empty map.
    if len(features) < 100:
        raise RuntimeError(f"Only {len(features)} streamgages found; expected about 500")

    # The data date is the day most gages' flows describe.
    dates = Counter(f["properties"]["flow_date"] for f in features)
    data_date = max(dates, key=lambda d: (dates[d], d))

    # Lookbacks count back from the data date, using each gage's daily means:
    # the same values the history files hold, so lb_today is the history's
    # value for the data date (exact_today: no other day stands in for it).
    histories, labels = {}, {}
    for feature in features:
        props = feature["properties"]
        values = history.get(props["id"], {}).get(DAILY_MEAN, {}).get("values", {})
        props.update(lookback_values(values, date.fromisoformat(data_date), tidy_number,
                                     exact_today=True))
        if values:
            histories[props["id"]] = {day: tidy_number(value) for day, value in values.items()}
            labels[props["id"]] = f"{props['name']}: daily mean flow, cubic feet per second"

    path = write_geojson(OUTPUT_FILE, features, SOURCE)
    add_data_date(path, data_date)
    history_count, history_bytes = write_history_files("gages", histories, labels, SOURCE, "cfs", today)

    with_pct = sum(1 for f in features if f["properties"]["percentile"] is not None)
    latest_readings = sum(1 for f in features if f["properties"]["flow_kind"] == FLOW_LATEST_READING)
    with_7q10 = sum(1 for f in features if f["properties"]["q7_10_cfs"] is not None)
    with_county = sum(1 for f in features if f["properties"]["county"])
    with_huc8 = sum(1 for f in features if f["properties"]["huc8"])
    with_today = sum(1 for f in features if f["properties"]["lb_today"] is not None)
    with_year = sum(1 for f in features if f["properties"]["lb_1yr"] is not None)
    in_state = sum(1 for f in features if f["properties"]["in_missouri"])
    print(f"  {in_state} of {len(features)} gages are inside the Missouri state line; "
          f"USGS's state record disagrees for {len(state_disagreements)}: "
          f"{'; '.join(state_disagreements) or 'none'}")
    seconds = time.monotonic() - started
    print(f"Streamgages: saved {len(features)} gages to {path.name} (data date {data_date}); "
          f"{latest_readings} showing a latest reading instead of a daily mean (not ranked); "
          f"{with_pct} with a percentile, {with_7q10} with a 7Q10, {with_county} with a county, "
          f"{with_huc8} with a watershed, {with_today} with a flow today and {with_year} a year ago; "
          f"{history_count} history files ({history_bytes / 1e6:.1f} MB); "
          f"{RATE_LIMIT_PAUSES['count']} slow-down requests from servers; {seconds:.0f} s")
    return {"file": OUTPUT_FILE, "records": len(features), **SOURCE}


def daily_flow_history(today):
    """
    Daily mean flow of every gage in the area for the last 400 days, as
    {gage: {"00003": {"time_series_id": ..., "values": {date: cfs}}}}.
    Kept in pipeline/cache/streamgage_daily_values.json between runs, so a
    normal night downloads only the last 30 days.
    """
    return daily_values_with_history(
        "streamgage_daily_values",
        {"bbox": bbox_text(), "parameter_code": DISCHARGE, "statistic_id": DAILY_MEAN},
        today,
        recent_days=LISTED_IF_REPORTED_WITHIN_DAYS,
        keep_days=HISTORY_DAYS + 5,
    )


def latest_daily_flows(history, today):
    """
    The most recent complete day's mean flow, within the last 30 days, for
    every gage in the area. A day still in progress is never included: its
    mean covers only part of the day.
    """
    first_day = today - timedelta(days=LISTED_IF_REPORTED_WITHIN_DAYS)
    latest = {}
    for site, statistics in history.items():
        series = statistics.get(DAILY_MEAN)
        if not series:
            continue
        recent_days = [day for day in series["values"] if first_day <= day < today]
        if recent_days:
            day = max(recent_days)
            latest[site] = {"value": series["values"][day], "date": day,
                            "time_series_id": series["time_series_id"]}
    return latest


def latest_continuous_flows(today):
    """
    The latest reading (usually every 15 minutes) of every gage in the area.
    Used for the few gages that publish readings but no daily mean.
    """
    since = datetime.now(timezone.utc) - timedelta(days=ACTIVE_IF_REPORTED_WITHIN_DAYS)
    records = collection_items("latest-continuous", {
        "bbox": bbox_text(),
        "parameter_code": DISCHARGE,
        "datetime": since.strftime("%Y-%m-%dT%H:%M:%SZ") + "/..",
        "properties": "monitoring_location_id,time_series_id,time,value",
        "skipGeometry": "true",
    })
    latest = {}
    for record in records:
        props = record["properties"]
        value = number_or_none(props.get("value"))
        if value is None:
            continue
        moment = datetime.fromisoformat(props["time"].replace("Z", "+00:00"))
        site = props["monitoring_location_id"]
        day = to_central_date(moment)
        if site not in latest or day > latest[site]["date"]:
            latest[site] = {"value": value, "date": day,
                            "time_series_id": props.get("time_series_id")}
    return latest


def flow_percentile(flow, normals):
    """
    The whole-number percentile of a gage's flow for its calendar day, or
    None. Only a daily mean is ranked: USGS computes the day-of-year
    statistics from daily means, and a single reading (which can be well
    above or below that day's mean) is not comparable with them.
    """
    if flow["kind"] != FLOW_DAILY_MEAN:
        return None
    series = pick_normals(normals, flow.get("time_series_id"))
    percentile = percentile_for_day(flow["value"], flow["date"], series)
    return None if percentile is None else round(percentile)


def tidy_number(value):
    """Write 34900.0 as 34900, and keep decimals where USGS gave them."""
    if value is None:
        return None
    return int(value) if float(value).is_integer() else value


# ---------------------------------------------------------------------------
# 7Q10 low flows from USGS GageStats
# ---------------------------------------------------------------------------

def seven_day_ten_year_low_flows(site_ids, today):
    """
    Return {site id: 7Q10 in cfs} for the gages GageStats has one for.

    GageStats answers one gage per request, so answers are kept in
    pipeline/cache/gagestats_7q10.json and refreshed every 180 days. If that
    cache is not kept, last night's published values are reused, so the
    file never loses 7Q10 values it already had.

    GageStats (part of USGS StreamStats) has had long outages, during which
    every request simply times out. So before any look-up one quick request
    (one try, GAGESTATS_PROBE_TIMEOUT_SECONDS) checks that it answers. If it
    does not, the step logs one line and stops: no retries, the saved and
    published values are kept, and the run carries on. An outage costs the
    run about 10 seconds, never a failed night.
    """
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    cache_path = CACHE_DIR / "gagestats_7q10.json"
    cache = {"sites": {}}
    if cache_path.exists():
        try:
            with open(cache_path, encoding="utf-8") as f:
                cache = json.load(f)
        except (OSError, ValueError):
            print("  7Q10 cache unreadable; starting it again")

    published_before = previous_published_7q10()

    oldest_ok = (today - timedelta(days=Q7_10_RECHECK_DAYS)).isoformat()
    # Never-checked gages first, then the longest-ago checked.
    due = sorted((s for s in site_ids
                  if cache["sites"].get(s, {}).get("checked", "") < oldest_ok),
                 key=lambda s: (cache["sites"].get(s, {}).get("checked", ""), s))
    from_cache = len(site_ids) - len(due)

    def values_now():
        """The 7Q10 of every gage: the cached answer, else last night's published value."""
        values = {}
        for site in site_ids:
            if site in cache["sites"]:
                values[site] = cache["sites"][site].get("q7_10_cfs")
            else:
                values[site] = published_before.get(site)
        return values

    if not due:
        print(f"  7Q10: all {from_cache} gages from cache; no GageStats look-up needed")
        return values_now()

    problem = gagestats_problem(due[0].split("-", 1)[1])
    if problem:
        # One clear line, and nothing is written: the saved cache stays as it was.
        kept = sum(1 for value in values_now().values() if value is not None)
        print(f"  7Q10: GageStats (USGS StreamStats) is not answering ({problem}); "
              f"skipped this run, keeping {kept} saved 7Q10 values; "
              f"{len(due)} gages wait for a later night")
        return values_now()

    started = time.monotonic()
    looked_up = 0
    failures_in_a_row = 0
    stopped = ""
    for site in due[:Q7_10_LOOKUPS_PER_RUN]:
        if time.monotonic() - started > Q7_10_TIME_BUDGET_SECONDS:
            stopped = "; time budget used up, the rest on later nights"
            break
        station_code = site.split("-", 1)[1]
        try:
            station = fetch_json_polite(GAGESTATS_STATION_URL + station_code,
                                        tries=1, timeout=GAGESTATS_LOOKUP_TIMEOUT_SECONDS)
        except RuntimeError:
            # The gage stays due, so it is tried again on a later night.
            failures_in_a_row += 1
            if failures_in_a_row >= GAGESTATS_FAILURES_TO_STOP:
                stopped = f"; stopped after {failures_in_a_row} failed look-ups in a row"
                break
            continue
        failures_in_a_row = 0
        looked_up += 1
        cache["sites"][site] = {"checked": today.isoformat(),
                                "q7_10_cfs": seven_q_ten_from_station(station)}
        time.sleep(0.5)
    print(f"  7Q10: {from_cache} gages from cache; looked up {looked_up} of {len(due)} due "
          f"in GageStats ({time.monotonic() - started:.0f} s){stopped}")

    with open(cache_path, "w", encoding="utf-8") as f:
        json.dump(cache, f, separators=(",", ":"))
    return values_now()


def gagestats_problem(station_code):
    """
    One quick request to GageStats, for one gage, to see whether the service
    answers at all. Returns None if it does (any reply counts, including
    "not found" for a gage GageStats does not hold), else a short reason
    such as "timed out".

    This is a plain single request rather than fetch_json_polite, which
    retries and pauses: during an outage retries only add minutes.
    """
    request = urllib.request.Request(GAGESTATS_STATION_URL + station_code,
                                     headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(request, timeout=GAGESTATS_PROBE_TIMEOUT_SECONDS):
            return None
    except urllib.error.HTTPError as error:
        # A 4xx reply means the service is up; a 5xx reply means it is not working.
        return None if error.code < 500 else f"HTTP {error.code}"
    except Exception as error:  # timeouts, refused connections, name look-up failures
        reason = getattr(error, "reason", None) or error
        return f"{reason}; waited at most {GAGESTATS_PROBE_TIMEOUT_SECONDS} s"


def previous_published_7q10():
    """The 7Q10 values in the last published streamgages file, if there is one."""
    path = DATA_DIR / OUTPUT_FILE
    if not path.exists():
        return {}
    try:
        with open(path, encoding="utf-8") as f:
            document = json.load(f)
        return {feature["properties"]["id"]: feature["properties"].get("q7_10_cfs")
                for feature in document.get("features", [])}
    except (OSError, ValueError, KeyError):
        return {}


def seven_q_ten_from_station(station):
    """
    Find the 7-day, 10-year low flow among a GageStats station's statistics.
    GageStats may hold several (from different reports); the one it marks
    "preferred" wins, then the one based on the most years of record.
    Returns None if the gage has no 7Q10.
    """
    if not isinstance(station, dict):
        return None
    candidates = []
    for statistic in field(station, "statistics") or []:
        kind = field(statistic, "regressionType") or {}
        code = str(field(kind, "code") or "").upper()
        name = " ".join(str(field(kind, "name") or "").lower()
                        .replace("_", " ").replace("-", " ").split())
        if code != "M7D10Y" and name != "7 day 10 year low flow":
            continue
        unit = field(statistic, "unitType") or {}
        unit_text = str(field(unit, "abbreviation") or field(unit, "unit") or "").lower()
        if "m^3" in unit_text or "m3" in unit_text or unit_text == "cms":
            continue  # a metric value; the site shows cubic feet per second
        value = number_or_none(field(statistic, "value"))
        if value is None or value < 0:
            continue
        preferred = bool(field(statistic, "isPreferred"))
        years = number_or_none(field(statistic, "yearsofRecord")) or 0
        candidates.append((preferred, years, value))
    if not candidates:
        return None
    return tidy_number(round(max(candidates)[2], 3))


def field(record, name):
    """Read a field from a GageStats record whatever its capital letters."""
    if not isinstance(record, dict):
        return None
    if name in record:
        return record[name]
    lowered = name.lower()
    for key, value in record.items():
        if key.lower() == lowered:
            return value
    return None
