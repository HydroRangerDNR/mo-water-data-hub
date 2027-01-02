"""
Source: groundwater observation wells in and around Missouri, with their
latest water levels, from the USGS Water Data APIs.

Which area: the wells inside a box around Missouri (96.3 to 88.6 degrees
west, 35.5 to 41.1 degrees north). Every place within about 28 miles of
the state is inside the box, but the box is a rectangle and reaches much
farther at its corners: in December 2026, 144 of the 427 wells were
outside Missouri, 58 of them more than 30 miles past the state line and
the farthest about 80 miles (in Oklahoma). in_missouri (below) says which
wells are inside the state line.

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

The hub's Groundwater tab also uses
  - county: the county USGS records for the well, with its state
    ("Jackson County, MO", "Jackson County, KS").
  - in_missouri: true when the well is inside the Missouri state line
    (inside the state outline or a Missouri county outline saved in
    site/data/). Statewide headlines count only these wells; the map may
    still show the others. This outline test is the rule even though USGS
    also records a state for each well; the build log lists any well where
    the two disagree (none in December 2026).
  - aquifer: the national aquifer USGS records for the well (for example
    "Ozark Plateaus aquifer system"); empty when USGS records none.
  - lb_today, lb_1wk, lb_1mo, lb_3mo, lb_6mo, lb_1yr: depth to water (ft)
    "today" and 7, 30, 91, 182 and 365 days earlier. "Today" is the file's
    data date: the latest full day most recorder wells have reported
    (normally yesterday, as a day's mean is complete only after midnight).
    Each is the reading nearest its date within 3 days, else empty.
  - data_status: "Current" when the latest reading is at most 14 days old,
    otherwise "Stale". Wells measured by hand once or twice a year are
    therefore usually "Stale" between visits.
  - river_basin and huc8: the river basin (name and 4-digit code) and the
    8-digit watershed the well is in.
  - site/data/history/wells/<id>.json: the daily depth to water for the
    last 400 days, for every listed well with a recorder.

Which wells are listed: wells with a continuous recorder that reported in
the last 30 days, and wells measured by hand (often once or twice a year)
with a reading in the last 13 months, so a well measured each spring stays
listed until its next measurement.

Which reading is shown: the newest, whether the recorder or a person took it.
If a recorder stopped after the last hand measurement, its last value is
shown, with its date.

Nothing is saved if USGS sends far fewer wells than the last file has
(check_enough_wells). The last good file then stays in place.

Where it comes from: USGS Water Data API (api.waterdata.usgs.gov) and the
USGS Water Data Statistics API; river basin names from the USGS Watershed
Boundary Dataset. Public, no key or account needed.
"""

import json
import math
import time
from collections import Counter
from datetime import date, timedelta

from pipeline.common import DATA_DIR, write_geojson
from pipeline.hub_tabs import (HISTORY_DAYS, cached_table, empty_lookbacks, is_in_missouri,
                               load_missouri_shapes, load_watersheds, lookback_values,
                               watershed_labels, write_history_files)
from pipeline.source_tools import RATE_LIMIT_PAUSES, add_data_date, central_today
from pipeline.usgs_water_data import (STATE_ABBREVIATIONS, bbox_text, collection_items, county_label,
                                      daily_values_with_history, day_of_year_normals,
                                      monitoring_locations, number_or_none, percentile_class,
                                      percentile_for_day, pick_normals, whole_percentile)

SOURCE = {
    "name": "Groundwater observation wells: latest water levels",
    "publisher": "U.S. Geological Survey and Missouri Geological Survey",
    "url": "https://api.waterdata.usgs.gov/ogcapi/v1/collections/daily",
}

OUTPUT_FILE = "obs_wells.geojson"
CHECK_FILE = OUTPUT_FILE

# Recorder wells report every day; download every day.
REFRESH_DAYS = 1
# The chart histories are not kept in the repository (see .gitignore), so this
# source also runs whenever its history folder is missing.
NEEDS_FOLDERS = ["history/wells"]

# USGS code for "depth to water level, feet below land surface".
DEPTH_TO_WATER = "72019"
DAILY_MEAN = "00003"

# What each USGS daily statistic code means, for the history file labels.
STATISTIC_NAMES = {"00001": "daily maximum", "00002": "daily minimum", "00003": "daily mean"}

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

# Depths outside these limits are errors and are left out. A few artesian
# wells stand slightly above ground (below zero).
PLAUSIBLE_DEPTH_FT = (-50, 2_000)

# Checks made before anything is written, so a bad answer from USGS leaves
# the last good file in place. At least this many wells:
MIN_WELLS = 50
# At least this share of the last file's wells must still be there.
MIN_SHARE_OF_LAST_FILE = 0.8
# USGS has a name and place for every site it sends readings for, so nearly
# all must come back. (They are asked for 100 at a time.)
MIN_SHARE_WITH_PLACES = 0.95

# A well whose latest reading is older than this is "Stale" on the
# Groundwater tab (gray on its map).
CURRENT_WITHIN_DAYS = 14

# National aquifer names change rarely; look them up again twice a year.
AQUIFER_NAMES_MAX_AGE_DAYS = 180

# A long-running recorder well (Independence, Jackson County). The run warns
# when it is missing, and the tests check what the file says of it.
SANITY_WELL = "MO005-390945094234001"


def build():
    """Download the wells and their levels and save site/data/obs_wells.geojson."""
    started = time.monotonic()
    today = central_today()
    print(f"Observation wells: downloading water levels (today in Missouri is {today})")

    daily = daily_depths(today)
    recorder = recorder_levels(daily, today)
    print(f"  {len(recorder)} recorder wells with daily levels")
    hand, measurements = hand_measured_levels(today)
    print(f"  {len(hand)} wells with a hand measurement in the last 13 months")

    readings = newest_readings(recorder, recorder_levels(daily, today, HAND_MEASURED_WITHIN_DAYS), hand)

    places = monitoring_locations(readings, ["monitoring_location_name", "state_code",
                                             "county_name", "site_type_code",
                                             "national_aquifer_code", "hydrologic_unit_code"])
    print(f"  names and counties for {len(places)} of {len(readings)} wells")
    if len(places) < len(readings) * MIN_SHARE_WITH_PLACES:
        raise RuntimeError(f"USGS sent the name and place of only {len(places)} of {len(readings)} wells. "
                           "Nothing was saved.")

    normals = day_of_year_normals(list(readings), DEPTH_TO_WATER, "well_normals", today)
    aquifer_names = national_aquifer_names(today)
    watersheds = load_watersheds(today)
    missouri = load_missouri_shapes()
    # Wells whose USGS state record disagrees with the outline test, for the log.
    state_disagreements = []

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
        # Round the 30-day change first and take the trend word from that
        # rounded number, so the word always agrees with the number shown
        # beside it (a drop of 0.0999... ft is shown as 0.10 ft, "Falling").
        change = None if reading["change"] is None else round(reading["change"], 2)
        series = pick_normals(normals.get(well, []), reading.get("time_series_id"))
        percentile = whole_percentile(percentile_for_day(reading["value"], reading["date"], series,
                                                         higher_is_wetter=False))
        lon, lat = place["geometry"]["coordinates"][:2]
        current = reading["date"] >= today - timedelta(days=CURRENT_WITHIN_DAYS)
        in_missouri = is_in_missouri(lon, lat, missouri)
        if (STATE_ABBREVIATIONS.get(str(props.get("state_code") or "")) == "MO") != in_missouri:
            state_disagreements.append(f"{well} ({props.get('monitoring_location_name')})")
        features.append({
            "type": "Feature",
            "properties": {
                "id": well,
                "name": props.get("monitoring_location_name"),
                "county": county_label(props),
                # Added for the statewide map: inside the Missouri state line?
                "in_missouri": in_missouri,
                "level_ft": round(reading["value"], 2),
                "level_date": reading["date"].isoformat(),
                "change_30d_ft": change,
                "trend": trend_word(change),
                "percentile": percentile,
                "percentile_class": percentile_class(percentile),
                # Added for the hub's Groundwater tab.
                "aquifer": aquifer_names.get(props.get("national_aquifer_code")),
                **empty_lookbacks(),  # filled in below, once the data date is known
                "data_status": "Current" if current else "Stale",
                **watershed_labels(lon, lat, watersheds, props.get("hydrologic_unit_code")),
            },
            "geometry": {"type": "Point", "coordinates": [round(lon, 5), round(lat, 5)]},
        })

    if len(features) < MIN_WELLS:
        raise RuntimeError(f"Only {len(features)} observation wells; expected at least {MIN_WELLS}. "
                           "Nothing was saved.")
    check_enough_wells({f["properties"]["id"] for f in features}, last_file_wells())
    if SANITY_WELL not in recorder:
        print(f"::warning title=An observation well is silent::The recorder at {SANITY_WELL} has sent no level for "
              f"over {RECORDER_WITHIN_DAYS} days. The other wells are not affected.")

    # The data date is the latest day the recorder wells describe.
    recorder_dates = Counter(f["properties"]["level_date"] for f in features
                             if f["properties"]["id"] in recorder)
    data_date = max(recorder_dates, key=lambda d: (recorder_dates[d], d))

    # Lookbacks count back from the data date. A well's readings are its
    # daily values plus, on days without one, its hand measurements.
    histories, labels = {}, {}
    for feature in features:
        props = feature["properties"]
        well = props["id"]
        by_day = dict(measurements.get(well, {}))
        statistic, values = history_series(daily.get(well), today)
        if values:
            by_day.update(values)
            histories[well] = {day: round(value, 2) for day, value in values.items()}
            labels[well] = (f"{props['name']}: depth to water below land surface, feet "
                            f"({STATISTIC_NAMES.get(statistic, 'daily value')})")
        props.update(lookback_values(by_day, date.fromisoformat(data_date), lambda v: round(v, 2)))

    path = write_geojson(OUTPUT_FILE, features, SOURCE)
    add_data_date(path, data_date)
    history_count, history_bytes = write_history_files("wells", histories, labels, SOURCE, "ft", today)

    with_pct = sum(1 for f in features if f["properties"]["percentile"] is not None)
    with_trend = sum(1 for f in features if f["properties"]["change_30d_ft"] is not None)
    with_aquifer = sum(1 for f in features if f["properties"]["aquifer"])
    with_today = sum(1 for f in features if f["properties"]["lb_today"] is not None)
    with_year = sum(1 for f in features if f["properties"]["lb_1yr"] is not None)
    with_huc8 = sum(1 for f in features if f["properties"]["huc8"])
    in_state = sum(1 for f in features if f["properties"]["in_missouri"])
    print(f"  {in_state} of {len(features)} wells are inside the Missouri state line; "
          f"USGS's state record disagrees for {len(state_disagreements)}: "
          f"{'; '.join(state_disagreements) or 'none'}")
    seconds = time.monotonic() - started
    print(f"Observation wells: saved {len(features)} wells to {path.name} (data date {data_date}); "
          f"{with_trend} with a 30-day change, {with_pct} with a percentile, "
          f"{with_aquifer} with an aquifer, {with_huc8} with a watershed, "
          f"{with_today} with a value today and {with_year} a year ago; "
          f"{history_count} history files ({history_bytes / 1e6:.1f} MB); "
          f"{RATE_LIMIT_PAUSES['count']} slow-down requests from servers; {seconds:.0f} s")
    return {"file": OUTPUT_FILE, "records": len(features), **SOURCE}


def last_file_wells():
    """The fields of each well in the last saved file; an empty list if there is none."""
    try:
        with open(DATA_DIR / OUTPUT_FILE, encoding="utf-8") as f:
            return [feature["properties"] for feature in json.load(f)["features"]]
    except (OSError, ValueError, KeyError):
        return []


def check_enough_wells(listed, last_wells):
    """
    Stop the run if too many of the last file's wells are gone. Their levels
    come from different requests, so the wells with a level for that file's
    data date (nearly all have a recorder) and those without one (measured by
    hand once or twice a year) are counted apart.
    listed: the ids of the wells found now. last_wells: each well's fields.
    """
    for what, has_level in (("with", True), ("without", False)):
        ids = [well["id"] for well in last_wells if (well.get("lb_today") is not None) == has_level]
        still = sum(well in listed for well in ids)
        needed = math.ceil(len(ids) * MIN_SHARE_OF_LAST_FILE)
        if still < needed:
            raise RuntimeError(
                f"Only {still} of the last file's {len(ids)} wells {what} a level for its data date are still "
                f"there; expected at least {needed}. Nothing was saved. If the drop is real, delete "
                f"site/data/{OUTPUT_FILE} and run again.")


def depth_or_none(value):
    """A USGS depth to water as a number, or None if it is blank or impossible (PLAUSIBLE_DEPTH_FT)."""
    depth = number_or_none(value)
    lowest, highest = PLAUSIBLE_DEPTH_FT
    return depth if depth is not None and lowest < depth < highest else None


def daily_depths(today):
    """
    Daily depth to water of every recorder well in the area for the last
    400 days, as {well: {statistic: {"time_series_id", "values": {date: ft}}}}.
    Kept in pipeline/cache/well_daily_values.json between runs, so a normal
    night downloads only the period recorder_levels needs.
    """
    history = daily_values_with_history(
        "well_daily_values",
        {"bbox": bbox_text(), "parameter_code": DEPTH_TO_WATER},
        today,
        recent_days=RECORDER_WITHIN_DAYS + CHANGE_DAYS + RECORDER_SLACK_DAYS,
        keep_days=HISTORY_DAYS + 5,
    )
    wells = {well: statistics for well, statistics in history.items() if well.startswith(AGENCIES)}
    for statistics in wells.values():
        for series in statistics.values():
            series["values"] = {day: depth for day, depth in series["values"].items()
                                if depth_or_none(depth) is not None}
    return wells


def choose_daily_series(statistics, oldest_day):
    """
    Which of a well's daily series to use: the daily mean if it has a value
    on or after oldest_day; otherwise whichever other series (some wells
    publish only a daily minimum or maximum) has the newest value.
    Returns (statistic code, series) or (None, None) if none is recent enough.
    """
    recent = {code: series for code, series in (statistics or {}).items()
              if series["values"] and max(series["values"]) >= oldest_day}
    if not recent:
        return None, None
    if DAILY_MEAN in recent:
        return DAILY_MEAN, recent[DAILY_MEAN]
    code = max(recent, key=lambda c: (max(recent[c]["values"]), c))
    return code, recent[code]


def history_series(statistics, today):
    """
    (statistic code, {date: depth}) to chart and to use for the lookbacks:
    the series recorder_levels uses for the latest level or, for a well
    whose recorder stopped more than 30 days ago, its newest series of the
    last 400 days. (None, None) if the well has no daily values.
    """
    for days_back in (RECORDER_WITHIN_DAYS, HISTORY_DAYS):
        code, series = choose_daily_series(statistics, today - timedelta(days=days_back))
        if series:
            return code, series["values"]
    return None, None


def newest_readings(recorder, all_recorders, hand):
    """
    The reading to show for each well, {well: reading}: whichever is newer.
    recorder: recorders that reported in the last 30 days. On a near tie they
    win, because their daily record gives the 30-day change. all_recorders:
    also those that have stopped since (recorder_levels over 400 days). A
    stopped one is shown only if it is newer than the well's last hand
    measurement; with no hand measurement the well is not listed.
    """
    readings = {}
    for well in set(recorder) | set(hand):
        recorded, measured = recorder.get(well), hand.get(well)
        if recorded and (not measured or recorded["date"] >= measured["date"] - timedelta(days=1)):
            readings[well] = recorded
        elif not recorded and well in all_recorders and all_recorders[well]["date"] > measured["date"]:
            readings[well] = all_recorders[well]
        else:
            readings[well] = measured
    return readings


def recorder_levels(daily, today, within_days=RECORDER_WITHIN_DAYS):
    """
    Latest complete day's depth to water for every recorder well in the area
    that reported in the last within_days days (30), and its change from
    about 30 days earlier.
    """
    oldest_listed = today - timedelta(days=within_days)
    latest = {}
    for well, statistics in daily.items():
        _, chosen = choose_daily_series(statistics, oldest_listed)
        if chosen is None:
            continue
        values = chosen["values"]
        last_day = max(values)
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

    Returns (latest, measurements): measurements holds every hand
    measurement of the last 400 days, {well: {date: depth}}, which also
    feed the lookbacks.
    """
    since = today - timedelta(days=HAND_MEASURED_WITHIN_DAYS)
    latest_records = collection_items("latest-field-measurements", {
        "bbox": bbox_text(),
        "parameter_code": DEPTH_TO_WATER,
        "datetime": f"{since.isoformat()}T00:00:00Z/..",
        "properties": "monitoring_location_id,time,value",
        "skipGeometry": "true",
    })
    latest, impossible = {}, set()
    for record in latest_records:
        props = record["properties"]
        well = props["monitoring_location_id"]
        number = number_or_none(props.get("value"))
        value = depth_or_none(number)
        if value != number:
            impossible.add(well)
        if not well.startswith(AGENCIES) or value is None:
            continue
        day = date.fromisoformat(props["time"][:10])
        if well not in latest or day > latest[well]["date"]:
            latest[well] = {"value": value, "date": day, "time_series_id": None, "change": None}

    # Every hand measurement of the last 400 days, in one request (about a
    # thousand values).
    first_day = today - timedelta(days=HISTORY_DAYS + 5)
    measurements = {}
    for record in collection_items("field-measurements", {
        "bbox": bbox_text(),
        "parameter_code": DEPTH_TO_WATER,
        "datetime": f"{first_day.isoformat()}T00:00:00Z/..",
        "properties": "monitoring_location_id,time,value",
        "skipGeometry": "true",
    }):
        props = record["properties"]
        value = depth_or_none(props.get("value"))
        well = props["monitoring_location_id"]
        if well.startswith(AGENCIES) and value is not None:
            measurements.setdefault(well, {})[date.fromisoformat(props["time"][:10])] = value

    # Every newest measurement is one of these too, unless the answer was cut short.
    if len(latest.keys() & measurements.keys()) < len(latest) * MIN_SHARE_OF_LAST_FILE:
        raise RuntimeError(f"USGS sent hand measurements for only {len(measurements)} of the {len(latest)} wells "
                           "that have one. Nothing was saved.")

    # A well whose newest measurement is an impossible number shows the one before it.
    for well in impossible & set(measurements):
        day = max(measurements[well])
        if day >= since:
            latest[well] = {"value": measurements[well][day], "date": day, "time_series_id": None, "change": None}

    # The 30-day change, for wells measured about monthly.
    window_start = today - timedelta(days=RECORDER_WITHIN_DAYS + CHANGE_DAYS + HAND_SLACK_DAYS)
    recent_wells = {w for w, r in latest.items() if r["date"] >= window_start + timedelta(days=CHANGE_DAYS)}
    for well in recent_wells:
        earlier = value_near(measurements.get(well, {}),
                             latest[well]["date"] - timedelta(days=CHANGE_DAYS), HAND_SLACK_DAYS)
        if earlier is not None:
            latest[well]["change"] = earlier - latest[well]["value"]
    return latest, measurements


def national_aquifer_names(today):
    """
    {national aquifer code: name} from the USGS national-aquifer-codes list
    (about 70 entries, one request), kept in pipeline/cache/ for 180 days.
    """
    def download():
        """Ask USGS once for its national aquifer names: {aquifer code: name}."""
        return {record["id"]: record["properties"].get("national_aquifer_name")
                for record in collection_items("national-aquifer-codes", {"skipGeometry": "true"})
                if record.get("id")}
    return cached_table("national_aquifer_names", today, AQUIFER_NAMES_MAX_AGE_DAYS, download)


def value_near(values, target_day, slack_days):
    """The value on target_day, or on the closest day within slack_days of it."""
    best = None
    for day, value in values.items():
        gap = abs((day - target_day).days)
        if gap <= slack_days and (best is None or gap < best[0]):
            best = (gap, value)
    return None if best is None else best[1]


def trend_word(change):
    """
    Rising, Falling, Steady, or Not enough data, from the 30-day change.
    Given the published (rounded) change, so the word always agrees with
    the number shown beside it.
    """
    if change is None:
        return "Not enough data"
    if abs(change) < STEADY_FEET:
        return "Steady"
    return "Rising" if change > 0 else "Falling"
