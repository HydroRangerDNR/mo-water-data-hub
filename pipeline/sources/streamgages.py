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
                       mean, or has none for the newest full day and its
                       last one is two or more days older than its newest
                       reading (15 of 493 gages in December 2026),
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

The newest full day is the newest finished day USGS has posted for nearly
every gage (newest_full_day below). It is normally yesterday, but USGS posts
yesterday's daily means between about 2:05 and 2:50 AM Central, so a run
before then works from the day before. Daily means of a later day, posted for
only some gages, wait for the next run, so all gages show the same day. Flow
can be negative: USGS publishes a negative daily mean for a day when water
ran backward past a gage.

Which gages are listed: every gage in the area that reported a flow in the
last 30 days. "active" is true when it reported within the last 7 days;
false means the gage is temporarily not reporting (ice, equipment, repairs)
and the flow shown is its last one, with its date.

The latest reading. Beside the daily mean, each gage has its newest reading
(most gages send one every 15 minutes, some every hour):
  - latest_cfs: flow, cubic feet per second,
  - latest_stage_ft: stage (gage height), feet above the gage's own zero,
    which can be below zero,
  - latest_time: when it was measured, in UTC ("2026-12-31T18:45:00Z").
The rules (latest_reading below):
  - A reading more than 24 hours old is left out.
  - A gage affected by ice, backwater or equipment trouble has no number:
    null, never 0 and never an older reading.
  - One time covers both numbers. It is the flow's time, and the stage is
    given only if measured within 15 minutes of it. With no flow, it is the
    stage's time.
  - A gage with two stage sensors (above and below a dam) gets the one at
    the same place as its flow. If that sensor is silent, or USGS does not
    say which it is, the stage is null, never the other sensor's.
A reading is never ranked against past years, and it does not change
flow_cfs, flow_date, percentile or the look-backs.

This source also runs by itself, every 4 hours between the daily runs:
    python -m pipeline.build_all --run gages
It writes this file, the gage histories and the manifest, nothing else. If
USGS does not answer, or answers with far fewer gages, flows or readings
than the last file has, the run stops with an error before it writes, so the
last good file stays in place.

The hub's Streamflow tab also uses
  - county: the county USGS records for the gage, with its state
    ("Jackson County, MO", "Johnson County, KS"). A gage in Missouri that
    stands over 0.1 mile outside that county gets the county it is in, by the
    outlines in missouri_counties_detailed.geojson: three River Des Peres
    gages in the City of St. Louis, which USGS files under St. Louis County.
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
    data date: the newest full day (see above). lb_today is the daily mean
    of exactly that day, so it is the same number the history chart shows
    for that day, and empty for a gage with no daily mean that day. The
    others are the daily mean nearest their date within 3 days, else empty.
  - site/data/history/gages/<id>.json: the daily mean flow for the last
    400 days, for every listed gage that publishes daily means.

The 400 days of daily means and the gages' names and places are kept in
pipeline/cache/ between runs, so a normal run downloads only the last 30
days (the same request the latest-flow list has always needed). The full 400
days (about 200,000 values in four requests, under a minute) are downloaded
on a first run, after a lost cache, and every 30 days to pick up USGS
corrections.
"""

import json
import math
import time
import urllib.error
import urllib.request
from collections import Counter
from datetime import date, datetime, timedelta, timezone

from pipeline.common import DATA_DIR, USER_AGENT, write_geojson
from pipeline.hub_tabs import (HISTORY_DAYS, county_where_it_stands, empty_lookbacks, is_in_missouri,
                               load_county_outlines, load_missouri_shapes, load_watersheds,
                               lookback_values, watershed_labels, write_history_files)
from pipeline.source_tools import (RATE_LIMIT_PAUSES, add_data_date, central_today,
                                   fetch_json_polite, to_central_date)
from pipeline.usgs_water_data import (CACHE_DIR, STATE_ABBREVIATIONS, bbox_text, county_label,
                                      daily_values_with_history, day_of_year_normals,
                                      latest_readings, number_or_none, percentile_class,
                                      percentile_for_day, pick_normals,
                                      saved_monitoring_locations, sensor_places, whole_percentile)

SOURCE = {
    "name": "Streamgage flows, flow percentiles and 7Q10 low flows",
    "publisher": "U.S. Geological Survey",
    "url": "https://api.waterdata.usgs.gov/ogcapi/v1/collections/daily",
}

OUTPUT_FILE = "streamgages.geojson"
CHECK_FILE = OUTPUT_FILE

# Daily means change every day, and the latest readings all day long.
REFRESH_DAYS = 1
REFRESH_NOTE = "About every 4 hours"
# The chart histories are not kept in the repository (see .gitignore), so this
# source also runs whenever its history folder is missing.
NEEDS_FOLDERS = ["history/gages"]

# USGS codes for stream discharge (flow), stage, and a daily mean value.
DISCHARGE = "00060"
STAGE = "00065"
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

# USGS has posted a finished day for nearly every gage once it has at least
# this share of the records of the best day of the last 30. In December 2026
# a finished day had 480 to 488 records, and the evening before USGS posted it, 55.
FULL_DAY_SHARE = 0.9

# A latest reading older than this is left out.
LATEST_READING_MAX_AGE = timedelta(hours=24)
# A sensor silent for longer than this is taken to have been removed. Until
# then it still counts as one of the gage's sensors, so a gage with sensors
# above and below a dam is never mistaken for a gage with one.
SENSOR_REMOVED_AFTER = timedelta(days=365)
# Flow and stage share one time, so they must be measured this close together.
SAME_READING_WITHIN = timedelta(minutes=15)
# Values outside these limits are instrument errors and are left out (the flow
# limits cover daily means too). Flow can be negative where water backs up;
# the Mississippi's record flows are about 1,000,000 cfs. At a few lakes the
# "stage" is feet above sea level.
PLAUSIBLE_FLOW_CFS = (-100_000, 2_000_000)
PLAUSIBLE_STAGE_FT = (-100, 2_000)

# Checks made before anything is written, so a bad answer from USGS leaves
# the last good file in place. At least this many gages:
MIN_GAGES = 100
# At least this share of what the last file has: its gages, its gages with a
# daily mean, and its gages with a reading. USGS must also send, on an
# average day, records for this share of the gages with a daily mean.
MIN_SHARE_OF_LAST_FILE = 0.8
# For the latest flow and the latest stage the share is lower, because ice can
# take many of them away in a day or two.
MIN_SHARE_OF_LAST_NUMBERS = 0.5
# No more than this share of the gages that had water may now read exactly 0.
MOST_GAGES_GONE_DRY = 0.1
# And at least this share of the gages listed, whatever the last file had. On
# December 31, 2026, 492 of 493 had a reading, 484 a flow and 491 a stage. On
# the coldest days of February 2021 and January 2026, about 45% of the gages
# had a flow that ice or an estimate did not touch.
MIN_SHARE_WITH = {"latest_time": 0.5, "latest_cfs": 0.3, "latest_stage_ft": 0.3}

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

# Two long-running Missouri River gages (Kansas City and Napoleon). The run
# warns when one is silent, and the tests check what the file says of them.
SANITY_GAGES = ("USGS-06893000", "USGS-06894650")


def build():
    """Download the gages and their flows and save site/data/streamgages.geojson."""
    started = time.monotonic()
    today = central_today()
    print(f"Streamgages: downloading flows (today in Missouri is {today})")

    last_file = last_file_gages()
    history, full_day = daily_flow_history(
        today, min_per_day=daily_mean_count(last_file.values()) * MIN_SHARE_OF_LAST_FILE)
    daily = latest_daily_flows(history, today)
    print(f"  {len(daily)} gages with a daily mean flow in the last "
          f"{LISTED_IF_REPORTED_WITHIN_DAYS} days; the newest full day is {full_day}")
    area_readings = recent_readings()
    readings = latest_continuous_flows(area_readings)
    print(f"  {len(readings)} gages with a reading in the last 7 days")

    # Use the daily mean (the value USGS ranks against past years) if it is
    # the newest full day's. An older one is used only if the gage has no much
    # newer reading. Each flow remembers which kind it is, for flow_kind and
    # for the ranking below.
    flows = {}
    for site in set(daily) | set(readings):
        day_value = daily.get(site)
        reading = readings.get(site)
        if day_value and (not reading or day_value["date"] == full_day
                          or day_value["date"] >= reading["date"] - timedelta(days=1)):
            flows[site] = {**day_value, "kind": FLOW_DAILY_MEAN}
        else:
            flows[site] = {**reading, "kind": FLOW_LATEST_READING}

    places = saved_monitoring_locations(
        flows, ["monitoring_location_name", "drainage_area", "county_name", "state_code",
                "hydrologic_unit_code"], "streamgage_locations", today)
    print(f"  names and drainage areas for {len(places)} gages")

    normals = day_of_year_normals(list(flows), DISCHARGE, "streamgage_normals", today)
    low_flows = seven_day_ten_year_low_flows(sorted(flows), today)
    watersheds = load_watersheds(today)
    missouri = load_missouri_shapes()
    counties = load_county_outlines()
    places_of_sensors = places_of_paired_sensors(area_readings)
    now = datetime.now(timezone.utc)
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
                "county": county_where_it_stands(lon, lat, county_label(props), counties if in_missouri else []),
                # Added for the statewide map: inside the Missouri state line?
                "in_missouri": in_missouri,
                **watershed_labels(lon, lat, watersheds, props.get("hydrologic_unit_code")),
                **empty_lookbacks(),  # filled in below, once the data date is known
                # Added so a reader can tell a daily mean from a single reading.
                "flow_kind": flow["kind"],
                # Added for the hub's Streamflow tab: the newest reading and its time.
                **latest_reading(area_readings.get(site, {}), now, places_of_sensors),
            },
            "geometry": {"type": "Point", "coordinates": [round(lon, 5), round(lat, 5)]},
        })

    # Stop with an error, before anything is written, rather than publish a
    # nearly empty map or one without fresh readings.
    check_enough_gages([f["properties"] for f in features], last_file.values())
    check_not_all_dry({f["properties"]["id"]: f["properties"] for f in features}, last_file)
    for gage in SANITY_GAGES:
        if not any(f["properties"]["id"] == gage and f["properties"]["active"] for f in features):
            print(f"::warning title=A Missouri River gage is silent::{gage} has sent no flow for over "
                  f"{ACTIVE_IF_REPORTED_WITHIN_DAYS} days. The other gages are not affected.")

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
    showing_latest = sum(1 for f in features if f["properties"]["flow_kind"] == FLOW_LATEST_READING)
    gages = [f["properties"] for f in features]
    with_latest = {name: count_with(gages, name) for name in ("latest_cfs", "latest_stage_ft", "latest_time")}
    print(f"  readings in the last 24 hours: {with_latest['latest_time']} gages, "
          f"{with_latest['latest_cfs']} with a flow and {with_latest['latest_stage_ft']} with a stage")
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
          f"{showing_latest} showing a latest reading instead of a daily mean (not ranked); "
          f"{with_pct} with a percentile, {with_7q10} with a 7Q10, {with_county} with a county, "
          f"{with_huc8} with a watershed, {with_today} with a flow today and {with_year} a year ago; "
          f"{history_count} history files ({history_bytes / 1e6:.1f} MB); "
          f"{RATE_LIMIT_PAUSES['count']} slow-down requests from servers; {seconds:.0f} s")
    return {"file": OUTPUT_FILE, "records": len(features), **SOURCE}


def last_file_gages():
    """The gages in the last saved file, as {gage: its fields}; empty if there is none."""
    path = DATA_DIR / OUTPUT_FILE
    try:
        with open(path, encoding="utf-8") as f:
            return {feature["properties"]["id"]: feature["properties"]
                    for feature in json.load(f)["features"]}
    except (OSError, ValueError, KeyError):
        return {}


def daily_mean_count(gages):
    """How many of these gages (their fields) show a daily mean in flow_cfs."""
    return sum(1 for gage in gages if gage.get("flow_kind") == FLOW_DAILY_MEAN)


def count_with(gages, name):
    """How many of these gages (their fields) have a value in one field."""
    return sum(1 for gage in gages if gage.get(name) is not None)


def check_enough_gages(gages, last_gages):
    """
    Stop the run if USGS sent far fewer gages, daily means or latest readings
    than the last file has, or too few latest readings for the gages listed.
    Both arguments are lists of gages' fields.
    """
    for what, count, last_count, share in (
            ("streamgages", len(gages), len(last_gages), MIN_SHARE_OF_LAST_FILE),
            ("streamgages with a daily mean", daily_mean_count(gages), daily_mean_count(last_gages),
             MIN_SHARE_OF_LAST_FILE),
            ("streamgages with a reading in the last 24 hours", count_with(gages, "latest_time"),
             count_with(last_gages, "latest_time"), MIN_SHARE_OF_LAST_FILE),
            ("streamgages with a latest flow", count_with(gages, "latest_cfs"),
             count_with(last_gages, "latest_cfs"), MIN_SHARE_OF_LAST_NUMBERS),
            ("streamgages with a latest stage", count_with(gages, "latest_stage_ft"),
             count_with(last_gages, "latest_stage_ft"), MIN_SHARE_OF_LAST_NUMBERS)):
        needed = math.ceil(last_count * share)
        if count < needed:
            raise RuntimeError(
                f"Only {count} {what}; expected at least {needed} (the last file has {last_count}). "
                f"Nothing was saved. If the drop is real, delete site/data/{OUTPUT_FILE} and run again.")
    if len(gages) < MIN_GAGES:
        raise RuntimeError(f"Only {len(gages)} streamgages; expected at least {MIN_GAGES}. Nothing was saved.")
    for name, share in MIN_SHARE_WITH.items():
        count = count_with(gages, name)
        if count < len(gages) * share:
            raise RuntimeError(f"Only {count} of {len(gages)} streamgages have a {name} from the last 24 hours; "
                               f"expected at least {share:.0%}. Nothing was saved.")


def check_not_all_dry(gages, last_gages):
    """
    Stop the run if over 10 percent of the gages that had water in the last
    file now read exactly 0: that many streams do not dry up between two runs,
    so USGS has sent zeros in place of flows. Both arguments are {gage: its
    fields}.
    """
    for name in ("flow_cfs", "latest_cfs"):
        had_water = [gage for gage, last in last_gages.items() if (last.get(name) or 0) > 0]
        now_zero = sum(gages[gage][name] == 0 for gage in had_water if gage in gages)
        if now_zero > len(had_water) * MOST_GAGES_GONE_DRY:
            raise RuntimeError(f"{now_zero} of the {len(had_water)} streamgages that had a {name} above 0 in the last "
                               f"file now read exactly 0; expected at most {MOST_GAGES_GONE_DRY:.0%}. Nothing was "
                               f"saved. If that is real, delete site/data/{OUTPUT_FILE} and run again.")


def daily_flow_history(today, min_per_day=0):
    """
    Daily mean flow of every gage in the area for the last 400 days, up to
    the newest full day, and that day:
        ({gage: {"00003": {"time_series_id": ..., "values": {date: cfs}}}}, full_day)
    Kept in pipeline/cache/streamgage_daily_values.json between runs, so a
    normal night downloads only the last 30 days. Stops with an error if
    USGS sends fewer than min_per_day records for an average day.
    """
    posted = Counter()
    history = daily_values_with_history(
        "streamgage_daily_values",
        {"bbox": bbox_text(), "parameter_code": DISCHARGE, "statistic_id": DAILY_MEAN},
        today,
        recent_days=LISTED_IF_REPORTED_WITHIN_DAYS,
        keep_days=HISTORY_DAYS + 5,
        min_per_day=min_per_day,
        posted=posted,
    )
    full_day = newest_full_day(posted, today)
    if full_day is None:
        raise RuntimeError("USGS sent no daily mean flows. Nothing was saved.")
    for statistics in history.values():
        for series in statistics.values():
            series["values"] = {day: cfs for day, cfs in series["values"].items()
                                if day <= full_day and within(cfs, PLAUSIBLE_FLOW_CFS) is not None}
    return history, full_day


def newest_full_day(posted, today):
    """
    The newest day USGS has posted for nearly every gage (FULL_DAY_SHARE),
    from {date: records posted}. Blank records with a remark are among those
    counted, so a hard freeze does not look like a day still being posted.
    None if nothing is posted.
    """
    first_day = today - timedelta(days=LISTED_IF_REPORTED_WITHIN_DAYS)
    recent = {day: count for day, count in posted.items() if day >= first_day}
    enough = FULL_DAY_SHARE * max(recent.values(), default=0)
    return max((day for day, count in recent.items() if count >= enough), default=None)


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


def recent_readings():
    """
    The newest reading of every flow and stage sensor in the area that has
    reported in the last year, in one request (see
    usgs_water_data.latest_readings). Nearly all are minutes old. The old
    ones are never published; they show which gages have a second sensor.
    """
    since = datetime.now(timezone.utc) - SENSOR_REMOVED_AFTER
    return latest_readings({"bbox": bbox_text(), "parameter_code": f"{DISCHARGE},{STAGE}"}, since)


def latest_continuous_flows(readings):
    """
    The newest flow reading of each gage that sent one in the last 7 days,
    with its Missouri calendar date. Used as flow_cfs for the few gages that
    publish readings but no daily mean.
    """
    since = datetime.now(timezone.utc) - timedelta(days=ACTIVE_IF_REPORTED_WITHIN_DAYS)
    latest = {}
    for site, by_parameter in readings.items():
        flows = [r for r in by_parameter.get(DISCHARGE, [])
                 if r["time"] >= since and within(r["value"], PLAUSIBLE_FLOW_CFS) is not None]
        if flows:
            newest = max(flows, key=lambda r: r["time"])
            latest[site] = {"value": newest["value"], "date": to_central_date(newest["time"]),
                            "time_series_id": newest["time_series_id"]}
    return latest


def places_of_paired_sensors(readings):
    """
    For gages with more than one flow or stage sensor (two in December 2026,
    both at dams): where each sensor sits. If USGS does not answer this one
    small question, those gages simply get no stage.
    """
    paired = [site for site, by_parameter in readings.items()
              if any(len(sensors) > 1 for sensors in by_parameter.values())]
    try:
        return sensor_places(paired, [DISCHARGE, STAGE])
    except RuntimeError as error:
        print(f"  no sensor places for {', '.join(paired)}: {error}")
        return {}


def latest_reading(by_parameter, now, places_of_sensors):
    """
    A gage's latest_cfs, latest_stage_ft and latest_time (the rules are at
    the top of this file). by_parameter is the gage's entry in
    recent_readings(); now is the current moment.
    """
    flow_sensors = by_parameter.get(DISCHARGE, [])
    flow = only_fresh(flow_sensors, now)
    # Choose the stage sensor before looking at how old its reading is, so a
    # silent sensor is never replaced by the one on the other side of the dam.
    stage = only_fresh(stages_where_flow_is_measured(
        by_parameter.get(STAGE, []), flow_sensors, places_of_sensors), now)

    cfs = within(flow and flow["value"], PLAUSIBLE_FLOW_CFS)
    feet = within(stage and stage["value"], PLAUSIBLE_STAGE_FT)
    moment = None
    if cfs is not None:
        moment = flow["time"]
        if feet is not None and abs(stage["time"] - moment) > SAME_READING_WITHIN:
            feet = None
    elif feet is not None:
        moment = stage["time"]
    return {"latest_cfs": tidy_number(cfs), "latest_stage_ft": tidy_number(feet),
            "latest_time": moment and moment.strftime("%Y-%m-%dT%H:%M:%SZ")}


def only_fresh(sensors, now):
    """
    The one sensor that reported in the last 24 hours, or None if none or
    more than one did. A time in the future is an error and does not count.
    """
    fresh = [r for r in sensors if now - LATEST_READING_MAX_AGE <= r["time"] <= now]
    return fresh[0] if len(fresh) == 1 else None


def stages_where_flow_is_measured(stages, flows, places_of_sensors):
    """
    A gage's stage sensors, without those at another place than its flow
    sensor. None are left if USGS does not say where the flow is measured.
    A gage with one stage sensor keeps it: there is nothing to choose.
    """
    if len(stages) < 2:
        return stages
    flow_places = {places_of_sensors.get(r["time_series_id"]) for r in flows}
    if len(flow_places) != 1 or None in flow_places:
        return []
    return [s for s in stages if places_of_sensors.get(s["time_series_id"]) in flow_places]


def within(value, limits):
    """The value if it lies between the limits, else None."""
    return value if value is not None and limits[0] <= value <= limits[1] else None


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
    return whole_percentile(percentile_for_day(flow["value"], flow["date"], series))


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
    cache is not kept, the last published values are reused, so the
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
        """The 7Q10 of every gage: the cached answer, else the last published value."""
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
    return {gage: fields.get("q7_10_cfs") for gage, fields in last_file_gages().items()}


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
