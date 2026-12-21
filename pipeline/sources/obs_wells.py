"""
Source: groundwater observation wells in Missouri and about 30 miles past
the state line, with their latest water levels, from the USGS Water Data APIs.

The wells are the Missouri Geological Survey's observation well network
(which USGS publishes under agency code MO005) and wells measured by USGS
itself. They are monitoring wells: nobody draws water from them for use.

What it is used for: the site report's "Available water" section lists the
observation wells near a site with
  - level_ft: the depth from the land surface down to the water, in feet.
    A bigger number means the water is lower (deeper).
  - level_date: the date of that reading.
  - change_30d_ft: how far the water level moved over the previous 30
    days. Positive means the water ROSE (it is now closer to the surface);
    negative means it fell.
  - trend: "Rising" or "Falling", "Steady" when it moved less than 0.1 ft
    in 30 days, or "Not enough data" when there is no reading from about
    30 days earlier.
  - percentile and percentile_class: how today's level compares with past
    levels on the same calendar day. A low percentile means LOW water
    (deeper than usual), matching how USGS states well percentiles. Empty
    when the well has fewer than 10 years of daily records.

Which wells are listed: wells with a continuous recorder that reported in
the last 30 days, and wells measured by hand (often once or twice a year)
with a reading in the last 13 months, so a well measured each spring stays
listed until its next measurement.

Where it comes from: USGS Water Data API (api.waterdata.usgs.gov) and the
USGS Water Data Statistics API. Public, no key or account needed.
"""

import time
from collections import Counter
from datetime import date, timedelta

from pipeline.common import write_geojson
from pipeline.source_tools import RATE_LIMIT_PAUSES, add_data_date, central_today
from pipeline.usgs_water_data import (STATE_ABBREVIATIONS, bbox_text, collection_items,
                                      day_of_year_normals, monitoring_locations,
                                      number_or_none, percentile_class,
                                      percentile_for_day, pick_normals)

SOURCE = {
    "name": "Groundwater observation wells: latest water levels",
    "publisher": "U.S. Geological Survey and Missouri Geological Survey",
    "url": "https://api.waterdata.usgs.gov/ogcapi/v1/collections/daily",
}

OUTPUT_FILE = "obs_wells.geojson"
CHECK_FILE = OUTPUT_FILE

# Recorder wells report every day; download every night.
REFRESH_DAYS = 1

# USGS code for "depth to water level, feet below land surface".
DEPTH_TO_WATER = "72019"
DAILY_MEAN = "00003"

# Networks included: Missouri Geological Survey (MO005) and USGS.
AGENCIES = ("MO005", "USGS")

# Recorder wells are listed if they reported within this many days...
RECORDER_WITHIN_DAYS = 30
# ...and hand-measured wells if measured within this many days (13 months).
HAND_MEASURED_WITHIN_DAYS = 400

# The change is measured over 30 days; a reading up to 3 days (recorder) or
# 7 days (hand measurement) either side of that is close enough.
CHANGE_DAYS = 30
RECORDER_SLACK_DAYS = 3
HAND_SLACK_DAYS = 7
# Movement smaller than this over 30 days counts as steady.
STEADY_FEET = 0.1

# The well the checks always expect to see (Independence, Jackson County).
SANITY_WELL = "MO005-390945094234001"


def build():
    """Download the wells and their levels and save site/data/obs_wells.geojson."""
    started = time.monotonic()
    today = central_today()
    print(f"Observation wells: downloading water levels (today in Missouri is {today})")

    recorder = recorder_levels(today)
    print(f"  {len(recorder)} recorder wells with daily levels")
    hand = hand_measured_levels(today)
    print(f"  {len(hand)} wells with a hand measurement in the last 13 months")

    # For each well, use whichever reading is newer; on a near tie, the
    # recorder (it has a daily history for the 30-day change).
    readings = {}
    for well in set(recorder) | set(hand):
        daily, measured = recorder.get(well), hand.get(well)
        if daily and (not measured or daily["date"] >= measured["date"] - timedelta(days=1)):
            readings[well] = daily
        else:
            readings[well] = measured

    places = monitoring_locations(readings, ["monitoring_location_name", "state_code",
                                             "county_name", "site_type_code"])
    print(f"  names and counties for {len(places)} wells")

    normals = day_of_year_normals(list(readings), DEPTH_TO_WATER, "well_normals", today)

    features = []
    for well in sorted(readings):
        place = places.get(well)
        if not place or not place.get("geometry"):
            print(f"  skipped {well}: USGS gave no location")
            continue
        props = place.get("properties", {})
        if not str(props.get("site_type_code") or "").startswith("GW"):
            continue  # not a well
        reading = readings[well]
        change = reading["change"]
        series = pick_normals(normals.get(well, []), reading.get("time_series_id"))
        percentile = percentile_for_day(reading["value"], reading["date"], series,
                                        higher_is_wetter=False)
        if percentile is not None:
            percentile = round(percentile)
        lon, lat = place["geometry"]["coordinates"][:2]
        features.append({
            "type": "Feature",
            "properties": {
                "id": well,
                "name": props.get("monitoring_location_name"),
                "county": county_label(props),
                "level_ft": round(reading["value"], 2),
                "level_date": reading["date"].isoformat(),
                "change_30d_ft": None if change is None else round(change, 2),
                "trend": trend_word(change),
                "percentile": percentile,
                "percentile_class": percentile_class(percentile),
            },
            "geometry": {"type": "Point", "coordinates": [round(lon, 5), round(lat, 5)]},
        })

    if len(features) < 50:
        raise RuntimeError(f"Only {len(features)} observation wells found; expected about 300")

    path = write_geojson(OUTPUT_FILE, features, SOURCE)
    # The data date is the latest day the recorder wells describe.
    recorder_dates = Counter(f["properties"]["level_date"] for f in features
                             if f["properties"]["id"] in recorder)
    data_date = max(recorder_dates, key=lambda d: (recorder_dates[d], d))
    add_data_date(path, data_date)

    with_pct = sum(1 for f in features if f["properties"]["percentile"] is not None)
    with_trend = sum(1 for f in features if f["properties"]["change_30d_ft"] is not None)
    seconds = time.monotonic() - started
    print(f"Observation wells: saved {len(features)} wells to {path.name} (data date {data_date}); "
          f"{with_trend} with a 30-day change, {with_pct} with a percentile; "
          f"{RATE_LIMIT_PAUSES['count']} slow-down requests from servers; {seconds:.0f} s")
    return {"file": OUTPUT_FILE, "records": len(features), **SOURCE}


def recorder_levels(today):
    """
    Latest complete day's depth to water for every recorder well in the area,
    and its change from about 30 days earlier.
    """
    first_day = today - timedelta(days=RECORDER_WITHIN_DAYS + CHANGE_DAYS + RECORDER_SLACK_DAYS)
    records = collection_items("daily", {
        "bbox": bbox_text(),
        "parameter_code": DEPTH_TO_WATER,
        "datetime": f"{first_day.isoformat()}/{today.isoformat()}",
        "properties": "monitoring_location_id,time_series_id,statistic_id,time,value",
        "skipGeometry": "true",
    })
    # Group each well's values by statistic (daily mean, minimum or maximum).
    by_well = {}
    for record in records:
        props = record["properties"]
        well = props["monitoring_location_id"]
        if not well.startswith(AGENCIES):
            continue
        value = number_or_none(props.get("value"))
        day = date.fromisoformat(props["time"][:10])
        if value is None or day >= today:
            continue  # skip blanks, and today's still-unfinished day
        series = by_well.setdefault(well, {}).setdefault(props.get("statistic_id"), {
            "time_series_id": props.get("time_series_id"), "values": {}})
        series["values"][day] = value

    oldest_listed = today - timedelta(days=RECORDER_WITHIN_DAYS)
    latest = {}
    for well, statistics in by_well.items():
        # Prefer the daily mean; some wells publish only a daily minimum or maximum.
        chosen = statistics.get(DAILY_MEAN) or next(iter(statistics.values()))
        values = chosen["values"]
        last_day = max(values)
        if last_day < oldest_listed:
            continue
        earlier = value_near(values, last_day - timedelta(days=CHANGE_DAYS), RECORDER_SLACK_DAYS)
        latest[well] = {
            "value": values[last_day],
            "date": last_day,
            "time_series_id": chosen["time_series_id"],
            "change": None if earlier is None else earlier - values[last_day],
        }
    return latest


def hand_measured_levels(today):
    """
    Latest hand measurement of depth to water for every well in the area,
    and its change from a measurement about 30 days earlier, if there is one.
    """
    since = today - timedelta(days=HAND_MEASURED_WITHIN_DAYS)
    latest_records = collection_items("latest-field-measurements", {
        "bbox": bbox_text(),
        "parameter_code": DEPTH_TO_WATER,
        "datetime": f"{since.isoformat()}T00:00:00Z/..",
        "properties": "monitoring_location_id,time,value",
        "skipGeometry": "true",
    })
    latest = {}
    for record in latest_records:
        props = record["properties"]
        well = props["monitoring_location_id"]
        value = number_or_none(props.get("value"))
        if not well.startswith(AGENCIES) or value is None:
            continue
        day = date.fromisoformat(props["time"][:10])
        if well not in latest or day > latest[well]["date"]:
            latest[well] = {"value": value, "date": day, "time_series_id": None, "change": None}

    # Earlier hand measurements, for wells measured about monthly.
    window_start = today - timedelta(days=RECORDER_WITHIN_DAYS + CHANGE_DAYS + HAND_SLACK_DAYS)
    recent_wells = {w for w, r in latest.items() if r["date"] >= window_start + timedelta(days=CHANGE_DAYS)}
    if recent_wells:
        history = {}
        for record in collection_items("field-measurements", {
            "bbox": bbox_text(),
            "parameter_code": DEPTH_TO_WATER,
            "datetime": f"{window_start.isoformat()}T00:00:00Z/..",
            "properties": "monitoring_location_id,time,value",
            "skipGeometry": "true",
        }):
            props = record["properties"]
            value = number_or_none(props.get("value"))
            if props["monitoring_location_id"] in recent_wells and value is not None:
                history.setdefault(props["monitoring_location_id"], {})[
                    date.fromisoformat(props["time"][:10])] = value
        for well in recent_wells:
            earlier = value_near(history.get(well, {}),
                                 latest[well]["date"] - timedelta(days=CHANGE_DAYS), HAND_SLACK_DAYS)
            if earlier is not None:
                latest[well]["change"] = earlier - latest[well]["value"]
    return latest


def value_near(values, target_day, slack_days):
    """The value on target_day, or on the closest day within slack_days of it."""
    best = None
    for day, value in values.items():
        gap = abs((day - target_day).days)
        if gap <= slack_days and (best is None or gap < best[0]):
            best = (gap, value)
    return None if best is None else best[1]


def trend_word(change):
    """Rising, Falling, Steady, or Not enough data, from the 30-day change."""
    if change is None:
        return "Not enough data"
    if abs(change) < STEADY_FEET:
        return "Steady"
    return "Rising" if change > 0 else "Falling"


def county_label(props):
    """'Jackson County' for Missouri wells; 'Johnson County, KS' for wells next door."""
    county = props.get("county_name")
    if not county:
        return None
    state = STATE_ABBREVIATIONS.get(str(props.get("state_code") or ""))
    if state == "MO":
        return county
    return f"{county}, {state}" if state else county
