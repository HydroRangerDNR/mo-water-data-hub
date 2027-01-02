"""
Source: long-term flow statistics for the streamgages in and near Missouri,
worked out from each gage's approved daily mean flows (USGS Water Data API),
with the record low from the USGS Water Data Statistics API.

What it is used for: the site survey's flow context shows, for a gage near
a site, how today's flow compares with the gage's whole record: typical
flows in each calendar month (the 10th, 25th, 50th, 75th and 90th
percentiles), the overall median flow, and the lowest daily flow on record
with its date. These are facts about the record, with years and sources;
they do not judge any use of water.

Which gages: every gage in site/data/streamgages.geojson that is in
Missouri (in_missouri true), plus every other gage there within 30 miles
of the state line. Gages without enough statistics are left out (see
below), never filled with zeros.

What is saved: site/data/gage_statistics.json with
  retrieved   when the statistics were downloaded (UTC)
  source, url, urls   where they come from
  method      plain-language description of how each number is made
  gages       {site number such as "06893000": {
                 id ("USGS-06893000", as in streamgages.geojson), name,
                 in_missouri,
                 monthly: {"1" (January) ... "12": {p10, p25, p50, p75, p90
                           (cubic feet per second), years}},
                 median_cfs, record_low_cfs,
                 record_low_month (YYYY-MM: the most recent month in which
                 the flow fell to the record low),
                 record_low_date (YYYY-MM-DD: the day, when the published
                 statistics can tell it; otherwise null),
                 record_low_repeated (true if the record low occurred on
                 more than one day of the record),
                 begin_year, end_year (first and last calendar year with
                 approved daily flows), days (how many approved daily
                 flows the percentiles and the median are made from),
                 statistics_date (the day these statistics were
                 downloaded),
                 regulated (Missouri River main-stem gages only; see
                 below)}}
plus the usual metadata block.

The "regulated" block (Missouri River main-stem gages whose record began
before October 1967): the U.S. Army Corps of Engineers' Master Manual
(November 2018, section 1-04, page I-3) says the main-stem reservoir
system upstream "was originally filled and became fully operational in
1967". A whole record at, say, Kansas City (from 1928) mixes the years
before the reservoirs with the years after, and its record low (1,500 cfs
on January 10, 1937) is from before. So for these gages the file also
gives the same statistics for approved daily flows since October 1, 1967:
  regulated: {period ("1967-10-01 to 2026-08-16": first and last approved
              day used), begin_year, end_year, monthly (as above), median_cfs,
              record_low_cfs, record_low_date (the most recent day it
              occurred), record_low_repeated, note (the Master Manual
              statement and its source), source_url}
They come from the same download as the whole record, with the same method.

How the numbers are made (also written into the file as "method"):
  - Each gage's whole record of daily mean flows is downloaded and the
    approved values are kept, all of them.
  - A month's p10 is the flow that 10% of all those daily flows in that
    month were below, all years together (rank = 0.1 x (n + 1), the Weibull
    plotting position USGS uses for daily statistics), and so on for p25 to
    p90. median_cfs is the middle one of all the daily flows.
  - Until January 2027 a month's p10 was the median of USGS's 28 to 31
    percentiles for its calendar days, and median_cfs the median of the 365
    daily medians. Those are other numbers: at 134 of the 325 gages with a
    median above zero, that one was more than 10% off. Do not go back to it to save downloads.
  - USGS's month-of-year statistics are percentiles of one monthly median
    per year, not of daily flows, so they are not used.
  - years: the fewest years of record behind any calendar day counted for
    that month (February 29 left out). A day counts with at least 10 years,
    and each month needs at least 25 such days, or the gage is left out.
  - record_low_cfs: the lowest of USGS's daily minimums (the lowest
    approved daily mean on record). USGS's monthly minimums give the most
    recent month in which the flow fell that low (record_low_month); the
    daily minimums give the calendar days on which it has, so the date is
    known when only one of those days falls in that month. When several
    do (often a stream that stopped flowing for days in a row, with a
    record low of 0), the date is null and the month is given.
  - Percentiles and medians are rounded to 3 significant figures; the
    record low is kept as USGS publishes it.

Request budget: the statistics change only when USGS approves more data,
so this source runs every 30 days, as part of the daily run that must have
new data on the site by 7:00 AM Central. One download per gage takes 2 to 3
seconds, so a run does not redo all of them: it starts with the gages whose
statistics are oldest and stops asking after TIME_BUDGET_SECONDS, about 130
gages. The others keep their published entry and come first in the next run,
so every gage is redone about every three months. Besides that a run makes
about 20 requests for the day-of-year statistics (none if the Streamflow
tab's saved copy is fresh) and about 8 for the monthly minimums (50 gages per
request, with a pause between). To redo every gage at once, by hand:
    python -c "from pipeline.sources import gage_statistics as g; g.TIME_BUDGET_SECONDS = 3600; g.build()"

If USGS does not answer for a gage, or sends no flows for it, the gage keeps
its entry from the file as last published, or else from the reference copy in
pipeline/reference/gage_statistics.json (made with
"python -m pipeline.save_reference_copies"); that
entry's statistics_date shows how old it is. An entry without "days" was made
the old way (see above) and is not used. The run stops, publishing
nothing, if fewer than 150 gages in Missouri end up with statistics.
"""

import json
import math
import time
from collections import Counter
from datetime import date
from statistics import median

from pipeline.common import DATA_DIR, now_utc_text
from pipeline.hub_tabs import REFERENCE_DIR, miles_outside_missouri
from pipeline.source_tools import central_today, fetch_json_polite
from pipeline.usgs_water_data import (NORMALS_URL, OGC_BASE, PAUSE_SECONDS, collection_items,
                                      day_of_year_normals, number_or_none, pick_normals)

SOURCE = {
    "name": "Streamgage flow statistics: monthly percentiles, median and record low",
    "publisher": "U.S. Geological Survey",
    "url": OGC_BASE + "daily/items",
}

# The monthly minimums (to find when the record low occurred).
INTERVALS_URL = "https://api.waterdata.usgs.gov/statistics/v0/observationIntervals"

OUTPUT_FILE = "gage_statistics.json"
CHECK_FILE = OUTPUT_FILE
REFERENCE_FILE = REFERENCE_DIR / "gage_statistics.json"

# The statistics change only when USGS approves more data.
REFRESH_DAYS = 30

# Files this source reads (built earlier in the same run).
GAGES_FILE = "streamgages.geojson"
OUTLINE_FILE = "missouri_outline.geojson"

# Gages outside Missouri are included up to this far from the state line.
NEAR_MILES = 30

# A run stops asking for daily records after this long; the gages not reached keep their entry (see the top).
TIME_BUDGET_SECONDS = 6 * 60
# Stop asking after this many failed downloads in a row: USGS is down.
FAILURES_TO_STOP = 2

# USGS code for stream discharge (flow).
DISCHARGE = "00060"

# A day's statistics count only with at least this many years of record,
# and a month only with at least this many such days.
MIN_YEARS = 10
MIN_DAYS_PER_MONTH = 25

# Gages asked about in one request. Fifty gages' monthly minimums are a
# few megabytes; asking for many at once keeps the number of requests low
# (USGS limits how many requests one computer may make in an hour).
BATCH_SIZE = 50

# Stop rather than publish if fewer Missouri gages than this have statistics
# (231 gages in Missouri reported flows in December 2026).
MIN_MISSOURI_GAGES = 150

# The regulated period on the Missouri River main stem: from the start of
# water year 1968, after the Corps' reservoir system filled (see the top).
REGULATED_START = "1967-10-01"
# Gages whose USGS name starts with this are on the Missouri River main stem
# ("Missouri River at Kansas City, MO"); tributaries are named for themselves.
MAINSTEM_NAME = "Missouri River "
DAILY_URL = SOURCE["url"]
MASTER_MANUAL_URL = ("https://www.nwd-mr.usace.army.mil/rcc/reports/mmanual/"
                     "MissouriMainstemMasterManual2018text.pdf")
REGULATED_NOTE = (
    "The U.S. Army Corps of Engineers' Missouri River Mainstem Reservoir System Master Water Control "
    "Manual (November 2018, section 1-04, page I-3) says the main-stem reservoir system \"was originally "
    "filled and became fully operational in 1967.\" These statistics use USGS daily mean flows from "
    "October 1, 1967 on (final, reviewed values only); the whole-record statistics include the years before."
)

# Where the two numbers used here sit in a day's row of the saved day-of-year normals:
# [years, lowest, p5, p10, p25, p50, p75, p90, p95, highest].
ROW_YEARS, ROW_LOW = 0, 1
PERCENTILES = {"p10": 10, "p25": 25, "p50": 50, "p75": 75, "p90": 90}

METHOD = (
    "monthly p10 to p90: the flow that 10% (25%, 50%, 75%, 90%) of the gage's approved daily mean flows in "
    "that month were below, all years of record together (Weibull plotting position, rank = p x (n + 1)). "
    "USGS's own month-of-year percentiles are of monthly "
    "medians (one per year), so they are not used. years: the fewest years of record behind any calendar day "
    "counted for the month (February 29 left out); a day needs at least 10 years and a month at least 25 such days. "
    "median_cfs: the middle one of all the gage's approved daily mean flows. days: how many daily flows the "
    "percentiles and the median are made from. record_low_cfs: the lowest approved daily mean "
    "flow on record (the lowest of USGS's daily minimums); record_low_month: the most recent month in "
    "which the flow fell to it (from USGS's monthly minimums); record_low_date: the day, when only one "
    "calendar day in that month has reached it, otherwise null; record_low_repeated: true when it "
    "occurred on more than one day of the record. begin_year and end_year: first and last calendar "
    "year with approved daily flows. Only approved data are used, so the most recent months, which are "
    "still provisional, are not included. Percentiles and medians are rounded to 3 significant "
    "figures; the record low is as USGS publishes it. regulated (Missouri River main-stem gages whose "
    "record began before October 1967): the same statistics from the daily mean flows since "
    "October 1, 1967, when the Corps of Engineers' main-stem reservoir system had filled; the record low's date "
    "is the most recent day it occurred."
)


def build():
    """Download the statistics, work out each gage's numbers and save the file. Returns a summary."""
    started = time.monotonic()
    today = central_today()
    gages = gages_to_describe()
    print(f"Gage statistics: {len(gages)} gages in Missouri or within {NEAR_MILES} miles of it")

    earlier = earlier_entries()
    # Gages without an entry come first, then the ones whose statistics are oldest.
    order = sorted(gages, key=lambda site_id: (earlier.get(site_number(site_id), {}).get("statistics_date", ""), site_id))
    normals = day_of_year_normals(list(gages), DISCHARGE, "streamgage_normals", today)
    lows_by_month, failed = monthly_lows(sorted(gages))

    described, omitted, kept, no_answer, failures = {}, {}, 0, 0, 0
    for site_id in order:
        site_no = site_number(site_id)
        if site_id in normals and not enough_record(normals[site_id]):
            omitted[site_id] = f"fewer than {MIN_YEARS} years of record in some month"
            continue
        out_of_time = time.monotonic() - started > TIME_BUDGET_SECONDS
        flows = None
        if site_id in normals and site_id not in failed and not out_of_time and failures < FAILURES_TO_STOP:
            try:
                flows = approved_daily_flows(site_id)
                failures = 0
            except RuntimeError as error:
                failures += 1
                print(f"  {site_id}: {error}")
            time.sleep(PAUSE_SECONDS)
        if flows is None or (not flows and site_no in earlier):
            # Not asked about, no answer, or an empty answer for a gage that has a record: keep what it has.
            no_answer += not out_of_time
            if site_no in earlier:
                described[site_no] = {**earlier[site_no], **gages[site_id]}
                kept += 1
            else:
                omitted[site_id] = "not downloaded, and no earlier entry"
            continue
        entry, reason = describe_gage(normals[site_id], lows_by_month.get(site_id, []), flows)
        if entry is None:
            omitted[site_id] = reason
            continue
        entry.update({"id": site_id, **gages[site_id], "statistics_date": today.isoformat()})
        if is_mainstem_before_1967(entry):
            entry["regulated"] = regulated_statistics(flows)
        described[site_no] = order_fields(entry)

    in_missouri = sum(1 for g in described.values() if g["in_missouri"])
    if in_missouri < MIN_MISSOURI_GAGES:
        raise RuntimeError(f"Only {in_missouri} Missouri gages have flow statistics "
                           f"(at least {MIN_MISSOURI_GAGES} expected); nothing was published")
    # Gages left for the next run because time was up are normal, so only an outage is a warning.
    if no_answer:
        print(f"::warning title=Gage statistics::USGS did not answer for {no_answer} gages; "
              f"those that have statistics from before keep them")

    path = save(described)
    reasons = {}
    for reason in omitted.values():
        reasons[reason] = reasons.get(reason, 0) + 1
    print(f"Gage statistics: saved {len(described)} gages ({in_missouri} in Missouri, "
          f"{kept} as they were) to {path.name}; left out {len(omitted)}: "
          f"{reasons}; {time.monotonic() - started:.0f} s")
    return {"file": OUTPUT_FILE, "records": len(described), **SOURCE}


# ---------------------------------------------------------------------------
# Which gages
# ---------------------------------------------------------------------------

def site_number(site_id):
    """ "06893000" from "USGS-06893000": the key of a gage in the file. """
    return site_id.split("-", 1)[1]


def gages_to_describe():
    """
    {gage id: {"name", "in_missouri"}} for every gage in streamgages.geojson
    that is in Missouri or within NEAR_MILES of the state line. Stops if
    either file it needs has not been built.
    """
    for filename in (GAGES_FILE, OUTLINE_FILE):
        if not (DATA_DIR / filename).exists():
            raise RuntimeError(f"{filename} is needed to choose the gages and has not been built")
    with open(DATA_DIR / GAGES_FILE, encoding="utf-8") as f:
        features = json.load(f)["features"]
    with open(DATA_DIR / OUTLINE_FILE, encoding="utf-8") as f:
        outline = json.load(f)["features"]

    chosen = {}
    for feature in features:
        props = feature["properties"]
        lon, lat = feature["geometry"]["coordinates"][:2]
        inside = bool(props.get("in_missouri"))
        if inside or miles_outside_missouri(lon, lat, outline) <= NEAR_MILES:
            chosen[props["id"]] = {"name": props.get("name"), "in_missouri": inside}
    return chosen


# ---------------------------------------------------------------------------
# Monthly minimums (for the month of the record low, and the years of record)
# ---------------------------------------------------------------------------

def monthly_lows(site_ids):
    """
    Each gage's lowest daily mean flow in each month of its record, from
    the USGS statistics service, 50 gages per request.

    Returns ({gage id: [{"ts": time series id, "stat": statistic code,
    "months": {(year, month): lowest flow}}]}, set of gage ids the service
    could not be asked about).
    """
    found, failed = {}, set()
    for start in range(0, len(site_ids), BATCH_SIZE):
        batch = site_ids[start:start + BATCH_SIZE]
        if failed:
            # The service failed on an earlier batch (an outage, or our
            # hourly request limit used up): stop asking for tonight, so the
            # run is not held up; these gages keep the entry they have.
            failed.update(batch)
            continue
        try:
            for feature in interval_pages(batch):
                props = feature.get("properties", {})
                for block in props.get("data", []):
                    if block.get("parameter_code") != DISCHARGE:
                        continue
                    months = {}
                    for entry in block.get("values", []):
                        value = number_or_none(entry.get("value"))
                        start_date = entry.get("start_date") or ""
                        if value is not None and len(start_date) >= 7:
                            months[(int(start_date[:4]), int(start_date[5:7]))] = value
                    found.setdefault(props.get("monitoring_location_id"), []).append({
                        "ts": block.get("parent_time_series_id"),
                        "stat": block.get("parent_statistic_id"),
                        "months": months})
        except RuntimeError as error:
            print(f"  monthly minimums failed for {len(batch)} gages ({error})")
            failed.update(batch)
        time.sleep(PAUSE_SECONDS)
    print(f"  monthly minimums for {len(found)} gages")
    return found, failed


def interval_pages(site_ids):
    """Every feature the statistics service returns for these gages' monthly minimums."""
    params = [("parameter_code", DISCHARGE), ("interval_type", "M"),
              ("computation_type", "minimum"), ("page_size", "100")]
    params += [("monitoring_location_id", s) for s in site_ids]
    features, next_token = [], None
    for _ in range(50):  # a safety limit on pages
        page = fetch_json_polite(INTERVALS_URL, params + ([("next_token", next_token)] if next_token else []),
                                 timeout=180)
        if page is None:
            break
        features.extend(page.get("features", []))
        next_token = page.get("next")
        if not next_token:
            break
    return features


# ---------------------------------------------------------------------------
# One gage's numbers
# ---------------------------------------------------------------------------

def enough_record(series_list):
    """
    True if a gage's saved day-of-year normals show enough years for this
    file (MIN_YEARS years on MIN_DAYS_PER_MONTH days of every month), so that
    its daily flows are worth downloading.
    """
    series = pick_normals(series_list)
    if series is None:
        return False
    days = Counter(int(key[:2]) for key, row in series["days"].items() if key != "02-29" and row[ROW_YEARS] >= MIN_YEARS)
    return all(days[month] >= MIN_DAYS_PER_MONTH for month in range(1, 13))


def approved_daily_flows(site_id):
    """
    One gage's approved daily mean flows, {date: cfs}. Provisional days (the
    most recent months) and blanks are left out. A few gages have two flow
    series, from two instruments or places; the one with the most approved
    days is used, never a mix of both. (Chariton River near Rathbun, Iowa, has
    one series for the river and one that adds a fish hatchery's outflow.)
    gage_low_flow.py uses this too, so both files describe the same record.
    """
    records = collection_items("daily", {
        "monitoring_location_id": site_id,
        "parameter_code": DISCHARGE,
        "statistic_id": "00003",
        "properties": "time,value,approval_status,time_series_id",
        "skipGeometry": "true",
    })
    series = {}
    for record in records:
        props = record.get("properties", {})
        value = number_or_none(props.get("value"))
        if value is not None and props.get("approval_status") == "Approved":
            flows = series.setdefault(props.get("time_series_id"), {})
            flows[date.fromisoformat(props["time"][:10])] = value
    return max(series.values(), key=len) if series else {}


def record_percentiles(flows):
    """
    The percentiles of each calendar month and the median of all days, from
    every daily flow in {date: cfs}: {"monthly", "median_cfs"}. None if a month
    has too little record (MIN_YEARS years on MIN_DAYS_PER_MONTH of its days).
    """
    years_of_day = Counter((day.month, day.day) for day in flows)
    monthly = {}
    for month in range(1, 13):
        years = [count for (in_month, day), count in years_of_day.items()
                 if in_month == month and (month, day) != (2, 29) and count >= MIN_YEARS]
        if len(years) < MIN_DAYS_PER_MONTH:
            return None
        values = sorted(flow for day, flow in flows.items() if day.month == month)
        monthly[str(month)] = {**{name: three_figures(weibull_percentile(values, percent))
                                  for name, percent in PERCENTILES.items()}, "years": min(years)}
    return {"monthly": monthly, "median_cfs": three_figures(median(flows.values()))}


def describe_gage(series_list, month_blocks, flows):
    """
    The statistics for one gage, or (None, reason) if it has too little
    record. series_list: the gage's saved day-of-year normals and
    month_blocks: its monthly minimums, for the record low; flows: every
    approved daily mean flow, {date: cfs}, for the percentiles and the median.
    """
    series = pick_normals(series_list)
    if series is None:
        return None, "no statistics published"
    days = series["days"]
    percentiles = record_percentiles(flows)
    if percentiles is None:
        return None, f"fewer than {MIN_YEARS} years of record in some month"
    lows = [(row[ROW_LOW], key) for key, row in days.items() if row[ROW_LOW] is not None]
    if not lows:
        return None, "no daily minimums published"
    record_low = min(value for value, _ in lows)
    low_days = sorted(key for value, key in lows if value == record_low)

    block = matching_block(month_blocks, series.get("ts"))
    years = sorted({year for year, _ in block["months"]}) if block else []
    low_date, low_month, repeated = record_low_when(record_low, low_days, block)
    return {
        **percentiles,
        "days": len(flows),
        "record_low_cfs": whole_if_possible(record_low),
        "record_low_month": low_month,
        "record_low_date": low_date,
        "record_low_repeated": repeated,
        "begin_year": years[0] if years else None,
        "end_year": years[-1] if years else None,
    }, None


def matching_block(month_blocks, time_series_id):
    """
    The monthly minimums built from the same USGS time series as the
    day-of-year statistics; else the daily-mean series ("00003") with the
    most months; None if there is none.
    """
    for block in month_blocks:
        if time_series_id and block["ts"] == time_series_id:
            return block
    means = [b for b in month_blocks if b["stat"] == "00003" and b["months"]]
    return max(means, key=lambda b: len(b["months"])) if means else None


def record_low_when(record_low, low_days, block):
    """
    When the record low occurred: (date YYYY-MM-DD or None, month YYYY-MM
    or None, repeated True/False or None).

    The monthly minimums say in which months the flow fell to the record
    low; the most recent such month is "month". The daily minimums
    (low_days, as MM-DD) say on which calendar days the low has occurred
    in any year. If only one of those days falls in that month, the low
    occurred on that day of that month, which gives the date; otherwise
    the published statistics cannot tell which day it was, and the date is
    left out (the month is still given). repeated is true when the low
    occurred on more than one day of the record.
    """
    if block is None:
        return None, None, None
    months = sorted(when for when, value in block["months"].items() if value == record_low)
    if not months:
        return None, None, None  # the two USGS summaries disagree; leave it out
    year, month = months[-1]
    repeated = len(months) > 1 or len(low_days) > 1
    candidates = [day for day in low_days if int(day[:2]) == month]
    low_date = None
    if len(candidates) == 1:
        try:
            low_date = date.fromisoformat(f"{year}-{candidates[0]}").isoformat()
        except ValueError:
            low_date = None  # February 29 in a year that has none: inconsistent, leave out
    return low_date, f"{year}-{month:02d}", repeated


def three_figures(value):
    """Round a flow to 3 significant figures (11,480 becomes 11,500; 0.4434 becomes 0.443)."""
    if value is None or value == 0:
        return value
    digits = 2 - int(math.floor(math.log10(abs(value))))
    return whole_if_possible(round(value, digits))


def whole_if_possible(value):
    """Write 1500.0 as 1500, so the file shows flows the way people write them."""
    return int(value) if float(value).is_integer() else value


def order_fields(entry):
    """Put a gage's fields in a fixed, readable order."""
    keys = ("id", "name", "in_missouri", "monthly", "median_cfs", "record_low_cfs",
            "record_low_month", "record_low_date", "record_low_repeated",
            "begin_year", "end_year", "days", "statistics_date")
    ordered = {key: entry.get(key) for key in keys}
    if entry.get("regulated"):
        ordered["regulated"] = entry["regulated"]  # only Missouri River main-stem gages have it
    return ordered


# ---------------------------------------------------------------------------
# The regulated period on the Missouri River main stem (since October 1967)
# ---------------------------------------------------------------------------

def is_mainstem_before_1967(entry):
    """
    True for a Missouri River main-stem gage whose record began before
    October 1967, so its whole record mixes years before and after the
    reservoir system filled.
    """
    begin = entry.get("begin_year")
    return (str(entry.get("name") or "").startswith(MAINSTEM_NAME)
            and isinstance(begin, int) and begin <= 1967)


def weibull_percentile(sorted_values, percent):
    """
    The percent-th percentile of a sorted list, by the Weibull plotting
    position USGS uses for daily statistics: rank = percent / 100 x (n + 1),
    reading between the two neighbouring values; below the first rank it is
    the smallest value, above the last the largest.
    """
    n = len(sorted_values)
    rank = percent / 100 * (n + 1)
    low = int(rank)
    if low < 1:
        return sorted_values[0]
    if low >= n:
        return sorted_values[-1]
    return sorted_values[low - 1] + (rank - low) * (sorted_values[low] - sorted_values[low - 1])


def regulated_statistics(flows):
    """
    Statistics for the regulated period from a gage's approved daily means
    {date: cfs}: the days since October 1, 1967, with the same fields and the
    same method as the whole record, plus the record low's exact date. None if
    there are too few days.
    """
    flows = {day: flow for day, flow in flows.items() if day.isoformat() >= REGULATED_START}
    percentiles = record_percentiles(flows)
    if percentiles is None:
        return None
    record_low = min(flows.values())
    low_days = [day for day, flow in flows.items() if flow == record_low]
    return {
        "period": f"{min(flows)} to {max(flows)}",
        "begin_year": min(flows).year,
        "end_year": max(flows).year,
        **percentiles,
        "record_low_cfs": whole_if_possible(record_low),
        "record_low_date": max(low_days).isoformat(),
        "record_low_repeated": len(low_days) > 1,
        "note": REGULATED_NOTE,
        "source_url": MASTER_MANUAL_URL,
    }


# ---------------------------------------------------------------------------
# Saving, and the reference copy
# ---------------------------------------------------------------------------

def save(described):
    """Write site/data/gage_statistics.json with its metadata and descriptions."""
    retrieved = now_utc_text()
    document = {
        "metadata": {
            "source": SOURCE["name"],
            "publisher": SOURCE["publisher"],
            "source_url": SOURCE["url"],
            "retrieved_utc": retrieved,
            "record_count": len(described),
            "data_date": max(entry["statistics_date"] for entry in described.values()),
        },
        "retrieved": retrieved,
        "source": ("USGS Water Data API: approved daily mean flows; Water Data Statistics API: daily and "
                   "monthly minimums, for the record low"),
        "url": DAILY_URL,
        "urls": {"daily_values": DAILY_URL,
                 "day_of_year_statistics": NORMALS_URL,
                 "monthly_minimums": INTERVALS_URL,
                 "reservoir_system_master_manual": MASTER_MANUAL_URL},
        "method": METHOD,
        "gages": dict(sorted(described.items())),
    }
    path = DATA_DIR / OUTPUT_FILE
    with open(path, "w", encoding="utf-8") as f:
        json.dump(document, f, separators=(",", ":"))
    return path


def earlier_entries():
    """
    The entry each gage has now, {site number: entry}: from the file as last
    published, else from the reference copy. Entries from before January 2027
    have no "days": their percentiles and median were made another way (see
    the top), so they are not used.
    """
    path = DATA_DIR / OUTPUT_FILE
    published = json.loads(path.read_text(encoding="utf-8")).get("gages", {}) if path.exists() else {}
    return {site_no: entry for site_no, entry in {**load_reference_copy(), **published}.items() if entry.get("days")}


def load_reference_copy():
    """The gages in the reference copy, {site number: entry}; empty if there is none."""
    if not REFERENCE_FILE.exists():
        return {}
    with open(REFERENCE_FILE, encoding="utf-8") as f:
        return json.load(f).get("gages", {})


def save_reference_copy():
    """
    Copy the published statistics into pipeline/reference/ as the fallback
    for nights when USGS does not answer. Run by hand after a good build:
        python -m pipeline.save_reference_copies
    """
    with open(DATA_DIR / OUTPUT_FILE, encoding="utf-8") as f:
        published = json.load(f)
    copy = {
        "saved": published["retrieved"][:10],
        "note": ("Copy of site/data/gage_statistics.json, used only for gages that USGS does not answer for "
                 "and that have no entry in the published file. Each entry's statistics_date "
                 "says when it was downloaded."),
        "method": published["method"],
        "gages": published["gages"],
    }
    with open(REFERENCE_FILE, "w", encoding="utf-8") as f:
        json.dump(copy, f, separators=(",", ":"))
    print(f"Saved {len(copy['gages'])} gages to {REFERENCE_FILE}")


