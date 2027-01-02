"""
Source: the six U.S. Army Corps of Engineers reservoirs on the main stem of
the Missouri River upstream of Missouri, Fort Peck (Montana) down to Gavins
Point (South Dakota and Nebraska), from the Corps' public CWMS Data API
(cwms-data.usace.army.mil, office NWDM). No key or account is needed.

Why the site uses it: these lakes are outside Missouri, but the water they
hold and release sets much of the Missouri River's flow in Missouri. They are
one group on the Lake groups tab (group_id "upper_missouri"). They are not in
lakes.geojson, so they are not on the Lakes map and not in any other group's
total.

This file is not a source of its own in pipeline/sources/__init__.py. It
makes one group, and lakes.py adds that group to site/data/lake_groups.json.

For each reservoir, all for one day and for the same day a year ago:
  storage_af   water stored at midnight, the start of the day (acre-feet).
               The Corps counts all the water behind the dam.
  elev_ft      lake level at the first reading of the day, normally the same
               midnight (feet above sea level)
  outflow_cfs  the average release over the day that had just ended
               (cubic feet per second)

For the group:
  storage_af   the six storages added up, all for the same day (as_of)
  capacity_af  the storage at the base of the annual flood control and
               multiple use zone, 56,128,227 acre-feet: the 56.1 million
               acre-feet the Corps plans to hold on March 1. It is a planning
               level, not the most the lakes can hold.
  pct_full     storage_af as a percent of capacity_af. The Corps' daily
               Reservoir Bulletin works out its "System Totals" percent the
               same way. It can pass 100 when flood storage is in use.
  lb_...       the same percent at each look-back, from the day itself or the
               nearest day within 3 days, like the other groups
The group's day (as_of) is usually the day before the other groups'. The
Corps posts the six midnight storages between about 6 and 9 in the morning,
Central time, after the daily run has read them (docs/DATA_SOURCES.md). So a
page gives this group its own date and never calls it "today".

Only a day with all six reservoirs has a total to compare. If one reservoir
is missing, or none answers, the group keeps its last complete total for up to
10 days, with that total's own date and "kept": true, as the other groups do
(keep_last_total). With no such total, storage_af is the sum of the reservoirs
that reported, lakes_counted says how many did, and pct_full, capacity_af and
the year-ago total are empty (null). A look-back (lb_...) is there when all six
have a reading for its day. A missing reading is never written as zero.
"""

import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

from pipeline.hub_tabs import LOOKBACK_SLACK_DAYS, LOOKBACKS, sentence_date
from pipeline.source_tools import central_today, to_central_date
from pipeline.sources.corps_reservoirs import OUTFLOW_RANGE_CFS
from pipeline.sources.lakes import (LAKES_AT_ONCE, LATEST_DAYS, STALE_HOURS, fetch_series,
                                    ms_to_utc)

OFFICE = "NWDM"
GROUP_ID = "upper_missouri"
GROUP_TYPE = "Upper Missouri River"
GROUP_NAME = "Upper Missouri River reservoirs"

# Stop asking for more readings after this many seconds (see lakes.py).
TIME_BUDGET_SECONDS = 120

# Values these lakes can really have, (lowest, highest), the highest not
# included. The largest, Lake Sakakawea, holds about 23.5 million acre-feet
# when full; the dams stand between about 1,160 and 2,280 feet.
STORAGE_RANGE_AF = (1, 30_000_000)
LEVEL_RANGE_FT = (1100, 2300)


def reservoir(code, lake_name, dam_name, place, base_af):
    """One reservoir. base_af is its storage at the base of the annual flood
    control and multiple use zone (see BASE_AF)."""
    return {
        "lake_id": code, "lake_name": lake_name, "dam_name": dam_name, "place": place,
        "base_af": base_af,
        "storage": f"{code}.Stor.Inst.~1Day.0.Best-MRBWM",
        "elevation": f"{code}.Elev.Inst.1Hour.0.Best-MRBWM",
        "outflow": f"{code}.Flow-Out.Ave.~1Day.1Day.Best-MRBWM",
    }


# In river order, upstream to downstream. The base storages are the Corps'
# own: the "Cumulative Storage, MP" column of its Mainstem and Tributary
# Reservoir Bulletin, the same as "Top of Conservation" in the CWMS Data API
# (both read 2026-12-31; see docs/DATA_SOURCES.md).
RESERVOIRS = [
    reservoir("FTPK", "Fort Peck Lake", "Fort Peck Dam", "Montana", 14_788_340),
    reservoir("GARR", "Lake Sakakawea", "Garrison Dam", "North Dakota", 17_744_640),
    reservoir("OAHE", "Lake Oahe", "Oahe Dam", "South Dakota", 18_667_635),
    reservoir("BEND", "Lake Sharpe", "Big Bend Dam", "South Dakota", 1_631_474),
    reservoir("FTRA", "Lake Francis Case", "Fort Randall Dam", "South Dakota", 3_000_732),
    reservoir("GAPT", "Lewis and Clark Lake", "Gavins Point Dam", "South Dakota and Nebraska", 295_406),
]

# The whole system's base: 56,128,227 acre-feet, the 56.1 million acre-feet of
# the Corps' 2025-2026 Annual Operating Plan.
BASE_AF = sum(r["base_af"] for r in RESERVOIRS)


# ---- Main steps ---------------------------------------------------------------

def read_group(last=None):
    """
    Read the six reservoirs and return their group, ready to be added to
    lake_groups.json. last is the group in the last saved file, or None.
    """
    deadline = time.monotonic() + TIME_BUDGET_SECONDS
    print(f"Upper Missouri River: reading {len(RESERVOIRS)} reservoirs from the Corps' CWMS Data API")
    with ThreadPoolExecutor(max_workers=LAKES_AT_ONCE) as pool:
        readings = list(pool.map(lambda r: read_reservoir_safely(r, deadline), RESERVOIRS))
    today = central_today()
    group = keep_last_total(make_group(readings, today), last, today)
    print(f"  {group['headline']}")
    return group


def keep_last_total(group, last, today):
    """
    The last saved group in place of tonight's, marked "kept", if tonight's has
    no total for all six reservoirs or an older one. Else, or if the last one
    has no total or is over LATEST_DAYS old, tonight's.
    """
    oldest = (today - timedelta(days=LATEST_DAYS)).isoformat()
    if not last or last["pct_full"] is None or last["as_of"] < oldest:
        return group
    if group["pct_full"] is not None and group["as_of"] >= last["as_of"]:
        return group
    print(f"  {GROUP_NAME}: no newer total for all {len(RESERVOIRS)}; the total of {last['as_of']} is kept")
    status = status_on(date.fromisoformat(last["as_of"]), today)
    return {**last, "reservoirs": [{**r, "data_status": status} for r in last["reservoirs"]], "kept": True}


def status_on(day, today):
    """ "Current" or "Stale", for readings of this day."""
    return "Stale" if (today - day).days * 24 > STALE_HOURS else "Current"


def read_reservoir_safely(item, deadline):
    """Read one reservoir. Any unexpected problem leaves it empty instead of
    stopping the run."""
    try:
        return read_reservoir(item, deadline)
    except Exception as error:  # one broken reservoir must not cost the others
        print(f"  {item['lake_name']}: not read ({error})")
        return {"storage": {}, "elevation": {}, "outflow": {}}


def read_reservoir(item, deadline):
    """
    One reservoir's last 400 days, as {"storage": {date: value}, "elevation":
    {date: value}, "outflow": {date: value}}. A daily release is stamped at
    the END of its 24 hours, at the same midnight as the storage, so all
    three are filed under the day that midnight begins.
    """
    return {
        "storage": first_reading_each_day(
            fetch_series(OFFICE, item["storage"], deadline), STORAGE_RANGE_AF),
        "elevation": first_reading_each_day(
            fetch_series(OFFICE, item["elevation"], deadline), LEVEL_RANGE_FT),
        "outflow": first_reading_each_day(
            fetch_series(OFFICE, item["outflow"], deadline), OUTFLOW_RANGE_CFS),
    }


def first_reading_each_day(series, allowed):
    """{date: value} from (time in milliseconds, value) pairs, oldest first:
    the first reading of each Central time day, skipping impossible values."""
    by_day = {}
    for stamp_ms, value in series:
        if allowed[0] <= value < allowed[1]:
            by_day.setdefault(to_central_date(ms_to_utc(stamp_ms)), value)
    return by_day


# ---- Choosing the day, and adding up ---------------------------------------------

def latest_day(storages, today):
    """
    The day the group describes: of the newest day with any storage reading
    and the 3 days before it, the one most reservoirs report (the newest, if
    tied). So one reservoir that is a day late moves the total back a day
    instead of leaving it incomplete. None if every reading is over 10 days old.
    """
    oldest = today - timedelta(days=LATEST_DAYS)
    days = [day for by_day in storages for day in by_day if oldest <= day <= today]
    if not days:
        return None
    newest = max(days)
    near = [newest - timedelta(days=back) for back in range(LOOKBACK_SLACK_DAYS + 1)]
    return max(near, key=lambda day: (sum(day in by_day for by_day in storages), day))


def complete_day_near(storages, target_day):
    """The day nearest target_day, within 3 days, that all six reservoirs
    report (the later one if tied, as in hub_tabs.reading_near), or None."""
    for gap in range(LOOKBACK_SLACK_DAYS + 1):
        for day in (target_day + timedelta(days=gap), target_day - timedelta(days=gap)):
            if all(day in by_day for by_day in storages):
                return day
    return None


def percent_of_base(storage_af):
    """Storage as a percent of the base of the annual flood control and
    multiple use zone, 1 decimal."""
    return round(100 * storage_af / BASE_AF, 1)


def make_group(readings, today):
    """The group's record for lake_groups.json (fields in docs/DATA_CONTRACT.md),
    from one read_reservoir() answer per reservoir, in the order of RESERVOIRS."""
    storages = [r["storage"] for r in readings]
    day = latest_day(storages, today)
    counted = sum(day in by_day for by_day in storages) if day else 0
    complete = counted == len(RESERVOIRS)

    totals = {}      # {look-back: (day, system storage)}, only where all six report
    for key, days_back in LOOKBACKS[1:]:
        then = complete_day_near(storages, day - timedelta(days=days_back)) if day else None
        if then:
            totals[key] = (then, sum(by_day[then] for by_day in storages))
    # The reservoirs' own year-ago readings: the total's day, or the plain
    # date a year back when there is no year-ago total.
    year_ago = totals["1yr"][0] if "1yr" in totals else (day - timedelta(days=365) if day else None)

    storage = round(sum(by_day.get(day, 0) for by_day in storages)) if counted else None
    group = {
        "group_id": GROUP_ID,
        "group_type": GROUP_TYPE,
        "group_name": GROUP_NAME,
        "pct_full": percent_of_base(storage) if complete else None,
        "storage_af": storage,
        "capacity_af": BASE_AF if complete else None,
        "lakes_counted": counted,
        "lakes_total": len(RESERVOIRS),
        "members": [r["lake_id"] for r in RESERVOIRS],
        "as_of": day.isoformat() if day else None,
    }
    for key, _ in LOOKBACKS[1:]:
        group["lb_" + key] = percent_of_base(totals[key][1]) if key in totals else None
    # A part of the system is not compared with the whole system a year ago.
    group["storage_1yr_af"] = round(totals["1yr"][1]) if complete and "1yr" in totals else None
    group["date_1yr"] = year_ago.isoformat() if year_ago else None
    group["reservoirs"] = [reservoir_record(item, values, day, year_ago, today)
                           for item, values in zip(RESERVOIRS, readings)]
    group["headline"] = group_headline(group)
    return group


def reservoir_record(item, values, day, year_ago, today):
    """One reservoir's line in the group: its readings on the group's day and a year before."""
    def on(kind, when, places=None):
        value = values[kind].get(when)
        return None if value is None else round(value, places)

    record = {
        "lake_id": item["lake_id"],
        "lake_name": item["lake_name"],
        "dam_name": item["dam_name"],
        "place": item["place"],
        "base_af": item["base_af"],
        "storage_af": on("storage", day),
        "storage_1yr_af": on("storage", year_ago),
        "elev_ft": on("elevation", day, 2),
        "elev_1yr_ft": on("elevation", year_ago, 2),
        "outflow_cfs": on("outflow", day),
        "outflow_1yr_cfs": on("outflow", year_ago),
    }
    record["data_status"] = "not available" if record["storage_af"] is None else status_on(day, today)
    return record


def million(acre_feet):
    """44,803,000 as "44.8 million"."""
    return f"{acre_feet / 1_000_000:.1f} million"


def group_headline(group):
    """One or two plain sentences about the group."""
    counted, total = group["lakes_counted"], group["lakes_total"]
    if not counted:
        return f"{GROUP_NAME}: storage is not available right now."
    when = sentence_date(group["as_of"])
    if counted < total:
        return (f"{GROUP_NAME}: {counted} of {total} reservoirs reporting. Those reporting held "
                f"{million(group['storage_af'])} acre-feet on {when}. A total for all {total} is not available.")
    text = (f"{GROUP_NAME} held {million(group['storage_af'])} acre-feet on {when}, "
            f"{group['pct_full']:.1f}% of {million(group['capacity_af'])} acre-feet, the base of the "
            f"annual flood control and multiple use zone.")
    if group["storage_1yr_af"] is not None:
        text += f" A year earlier they held {million(group['storage_1yr_af'])} acre-feet."
    return text
