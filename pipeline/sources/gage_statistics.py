"""
Source: long-term flow statistics for the streamgages in and near Missouri,
from the USGS Water Data Statistics API.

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
                 approved daily flows), statistics_date (the day these
                 statistics were downloaded),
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
These come from USGS approved daily mean flows (one download of about
22,000 days per gage, a few seconds each), with the same method as the
whole record: for each calendar day, the percentile of that day's flows
over the years (Weibull plotting position, as USGS uses), then the median
over the days of the month.

How the numbers are made (also written into the file as "method"):
  - USGS publishes, for each calendar day (January 1, January 2, ...), the
    percentiles of the gage's approved daily mean flows on that day in all
    past years ("day-of-year normals"). The pipeline already keeps these
    for the Streamflow tab (pipeline/cache/streamgage_normals.json), so
    this source shares that saved copy.
  - USGS's month-of-year statistics are percentiles of one monthly median
    per year, not of daily flows, so they are not used. Instead, a month's
    p10 is the median of that month's daily p10 values (and so on for p25
    to p90), leaving out February 29. Checked against the full daily
    record in December 2026, this came within about 5% of the true
    percentile of all daily flows in the month for the Missouri River at
    Kansas City, and within about 11% at the 90th percentile for a small
    creek (Bear Creek at Hannibal).
  - years: the fewest years of record behind any day used for that month.
    A day needs at least 10 years, and each month at least 25 such days,
    or the gage is left out.
  - median_cfs: the median of the daily medians over the year.
  - record_low_cfs: the lowest of USGS's daily minimums (the lowest
    approved daily mean on record). USGS's monthly minimums give the most
    recent month in which the flow fell that low (record_low_month); the
    daily minimums give the calendar days on which it has, so the date is
    known when only one of those days falls in that month. When several
    do (often a stream that stopped flowing for days in a row, with a
    record low of 0), the date is null and the month is given. Dating
    those to the day would take one request per gage, which the USGS limit
    on requests (1,000 an hour per computer without a key) does not allow
    every month.
  - Percentiles and medians are rounded to 3 significant figures; the
    record low is kept as USGS publishes it.

Nightly budget: the statistics change only when USGS approves more data,
so this source runs every 30 days. A run makes about 20 requests for the
day-of-year statistics (none if the Streamflow tab's saved copy is fresh),
about 8 for the monthly minimums (50 gages per request, with a pause
between) and one per Missouri River main-stem gage for the regulated
period (7 gages in December 2026, about 3.5 MB each): a few minutes at
most.

If the statistics service does not answer: each gage it could not be
asked about takes its entry from the reference copy in
pipeline/reference/gage_statistics.json (made with
"python -m pipeline.save_reference_copies"); that
entry's statistics_date shows how old it is. The run stops, publishing
nothing, if fewer than 150 gages in Missouri end up with statistics. If
the daily values for a main-stem gage cannot be downloaded, its regulated
block is taken from the reference copy (or left out, never filled in).
"""

import json
import math
import time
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
    "url": NORMALS_URL,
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
DAILY_URL = OGC_BASE + "daily/items"
MASTER_MANUAL_URL = ("https://www.nwd-mr.usace.army.mil/rcc/reports/mmanual/"
                     "MissouriMainstemMasterManual2018text.pdf")
REGULATED_NOTE = (
    "The U.S. Army Corps of Engineers' Missouri River Mainstem Reservoir System Master Water Control "
    "Manual (November 2018, section 1-04, page I-3) says the main-stem reservoir system \"was originally "
    "filled and became fully operational in 1967.\" These statistics use USGS daily mean flows from "
    "October 1, 1967 on (final, reviewed values only); the whole-record statistics include the years before."
)

# Where each statistic sits in a day's row of the saved day-of-year normals:
# [years, lowest, p5, p10, p25, p50, p75, p90, p95, highest].
ROW_YEARS, ROW_LOW = 0, 1
PERCENTILE_POSITIONS = {"p10": 3, "p25": 4, "p50": 5, "p75": 6, "p90": 7}

METHOD = (
    "monthly p10 to p90: for each calendar day, USGS's percentile of the gage's approved daily mean "
    "flows on that day across all years of record; the value given for a month is the median of those "
    "daily percentiles over the days of the month (February 29 left out). This approximates the "
    "percentile of all daily flows in the month: in a December 2026 check against the full daily "
    "record it came within about 5% for the Missouri River at Kansas City and within about 11% at the "
    "90th percentile for Bear Creek at Hannibal. USGS's own month-of-year percentiles are of monthly "
    "medians (one per year), so they are not used. years: the fewest years of record behind any day "
    "used for the month; a day needs at least 10 years and a month at least 25 such days. "
    "median_cfs: the median of the 365 daily medians. record_low_cfs: the lowest approved daily mean "
    "flow on record (the lowest of USGS's daily minimums); record_low_month: the most recent month in "
    "which the flow fell to it (from USGS's monthly minimums); record_low_date: the day, when only one "
    "calendar day in that month has reached it, otherwise null; record_low_repeated: true when it "
    "occurred on more than one day of the record. begin_year and end_year: first and last calendar "
    "year with approved daily flows. Only approved data are used, so the most recent months, which are "
    "still provisional, are not included. Percentiles and medians are rounded to 3 significant "
    "figures; the record low is as USGS publishes it. regulated (Missouri River main-stem gages whose "
    "record began before October 1967): the same statistics from USGS approved daily mean flows since "
    "October 1, 1967, when the Corps of Engineers' main-stem reservoir system had filled; each calendar "
    "day's percentiles use the Weibull plotting position (rank = p x (n + 1)), and the record low's date "
    "is the most recent day it occurred."
)


def build():
    """Download the statistics, work out each gage's numbers and save the file. Returns a summary."""
    started = time.monotonic()
    today = central_today()
    gages = gages_to_describe()
    print(f"Gage statistics: {len(gages)} gages in Missouri or within {NEAR_MILES} miles of it")

    normals = day_of_year_normals(list(gages), DISCHARGE, "streamgage_normals", today)
    lows_by_month, failed = monthly_lows(sorted(gages))
    reference = load_reference_copy()

    described, omitted, from_reference = {}, {}, 0
    for site_id in sorted(gages):
        site_no = site_id.split("-", 1)[1]
        if site_id not in normals or site_id in failed:
            # USGS could not be asked about this gage tonight: use the reference copy.
            if site_no in reference:
                described[site_no] = reference[site_no]
                from_reference += 1
            else:
                omitted[site_id] = "statistics service did not answer and no reference copy"
            continue
        entry, reason = describe_gage(normals[site_id], lows_by_month.get(site_id, []))
        if entry is None:
            omitted[site_id] = reason
            continue
        entry.update({"id": site_id, **gages[site_id], "statistics_date": today.isoformat()})
        described[site_no] = order_fields(entry)

    add_regulated_periods(described, reference, today)

    in_missouri = sum(1 for g in described.values() if g["in_missouri"])
    if in_missouri < MIN_MISSOURI_GAGES:
        raise RuntimeError(f"Only {in_missouri} Missouri gages have flow statistics "
                           f"(at least {MIN_MISSOURI_GAGES} expected); nothing was published")
    if from_reference:
        print(f"::warning title=Gage statistics::{from_reference} gages use the reference copy "
              f"because the USGS statistics service did not answer")

    path = save(described, today)
    reasons = {}
    for reason in omitted.values():
        reasons[reason] = reasons.get(reason, 0) + 1
    print(f"Gage statistics: saved {len(described)} gages ({in_missouri} in Missouri, "
          f"{from_reference} from the reference copy) to {path.name}; left out {len(omitted)}: "
          f"{reasons}; {time.monotonic() - started:.0f} s")
    return {"file": OUTPUT_FILE, "records": len(described), **SOURCE}


# ---------------------------------------------------------------------------
# Which gages
# ---------------------------------------------------------------------------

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
            # run is not held up; these gages use the reference copy.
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

def describe_gage(series_list, month_blocks):
    """
    The statistics for one gage, or (None, reason) if it has too little
    record. series_list: the gage's saved day-of-year normals;
    month_blocks: its monthly minimums.
    """
    series = pick_normals(series_list)
    if series is None:
        return None, "no statistics published"
    days = series["days"]

    monthly = {}
    for month in range(1, 13):
        rows = [row for key, row in days.items()
                if int(key[:2]) == month and key != "02-29" and row[ROW_YEARS] >= MIN_YEARS
                and all(row[i] is not None for i in PERCENTILE_POSITIONS.values())]
        if len(rows) < MIN_DAYS_PER_MONTH:
            return None, f"fewer than {MIN_YEARS} years of record in some month"
        values = {name: three_figures(median(row[i] for row in rows))
                  for name, i in PERCENTILE_POSITIONS.items()}
        if list(values.values()) != sorted(values.values()):
            return None, "percentiles out of order"
        monthly[str(month)] = {**values, "years": min(row[ROW_YEARS] for row in rows)}

    daily_medians = [row[PERCENTILE_POSITIONS["p50"]] for key, row in days.items()
                     if key != "02-29" and row[ROW_YEARS] >= MIN_YEARS
                     and row[PERCENTILE_POSITIONS["p50"]] is not None]
    lows = [(row[ROW_LOW], key) for key, row in days.items() if row[ROW_LOW] is not None]
    if not lows:
        return None, "no daily minimums published"
    record_low = min(value for value, _ in lows)
    low_days = sorted(key for value, key in lows if value == record_low)

    block = matching_block(month_blocks, series.get("ts"))
    years = sorted({year for year, _ in block["months"]}) if block else []
    low_date, low_month, repeated = record_low_when(record_low, low_days, block)
    return {
        "monthly": monthly,
        "median_cfs": three_figures(median(daily_medians)),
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
            "begin_year", "end_year", "statistics_date")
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


def add_regulated_periods(described, reference, today):
    """
    Add the "regulated" block (statistics since October 1, 1967) to every
    Missouri River main-stem gage whose record began before then. One
    download per gage; a gage whose download fails keeps the block from
    the reference copy, or goes without one (never made up).
    """
    for site_no, entry in sorted(described.items()):
        if not is_mainstem_before_1967(entry):
            continue
        block = None
        try:
            block = regulated_statistics(approved_daily_means(entry["id"], today))
        except RuntimeError as error:
            print(f"  regulated period for {entry['id']}: download failed ({error})")
        if block is None:
            block = (reference.get(site_no) or {}).get("regulated")
            if block:
                print(f"::warning title=Gage statistics::{entry['id']} regulated period taken from the reference copy")
        if block:
            entry["regulated"] = block
        else:
            entry.pop("regulated", None)
        time.sleep(PAUSE_SECONDS)


def approved_daily_means(site_id, today):
    """
    One gage's approved daily mean flows since October 1, 1967, as
    [(date text YYYY-MM-DD, cfs)], oldest first. Provisional days (the most
    recent months) and blanks are left out.
    """
    records = collection_items("daily", {
        "monitoring_location_id": site_id,
        "parameter_code": DISCHARGE,
        "statistic_id": "00003",
        "datetime": f"{REGULATED_START}/{today.isoformat()}",
        "properties": "time,value,approval_status",
        "skipGeometry": "true",
    })
    values = {}
    for record in records:
        props = record.get("properties", {})
        value = number_or_none(props.get("value"))
        day = str(props.get("time") or "")[:10]
        if value is not None and props.get("approval_status") == "Approved" and day >= REGULATED_START:
            values[day] = value
    return sorted(values.items())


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


def regulated_statistics(days):
    """
    Statistics for the regulated period from approved daily means
    [(YYYY-MM-DD, cfs)]: the same fields and the same method as the whole
    record (monthly medians of daily percentiles, at least 10 years per
    day and 25 days per month), plus the record low's exact date. None if
    there are too few days.
    """
    if not days:
        return None
    by_day = {}
    for day, value in days:
        if day[5:] != "02-29":
            by_day.setdefault(day[5:], []).append(value)
    monthly = {}
    for month in range(1, 13):
        rows = [sorted(values) for key, values in by_day.items()
                if int(key[:2]) == month and len(values) >= MIN_YEARS]
        if len(rows) < MIN_DAYS_PER_MONTH:
            return None
        values = {name: three_figures(median(weibull_percentile(row, int(name[1:])) for row in rows))
                  for name in PERCENTILE_POSITIONS}
        monthly[str(month)] = {**values, "years": min(len(row) for row in rows)}
    daily_medians = [median(values) for values in by_day.values() if len(values) >= MIN_YEARS]
    record_low = min(value for _, value in days)
    low_days = [day for day, value in days if value == record_low]
    return {
        "period": f"{days[0][0]} to {days[-1][0]}",
        "begin_year": int(days[0][0][:4]),
        "end_year": int(days[-1][0][:4]),
        "monthly": monthly,
        "median_cfs": three_figures(median(daily_medians)),
        "record_low_cfs": whole_if_possible(record_low),
        "record_low_date": low_days[-1],
        "record_low_repeated": len(low_days) > 1,
        "note": REGULATED_NOTE,
        "source_url": MASTER_MANUAL_URL,
    }


# ---------------------------------------------------------------------------
# Saving, and the reference copy
# ---------------------------------------------------------------------------

def save(described, today):
    """Write site/data/gage_statistics.json with its metadata and descriptions."""
    retrieved = now_utc_text()
    document = {
        "metadata": {
            "source": SOURCE["name"],
            "publisher": SOURCE["publisher"],
            "source_url": SOURCE["url"],
            "retrieved_utc": retrieved,
            "record_count": len(described),
            "data_date": today.isoformat(),
        },
        "retrieved": retrieved,
        "source": ("USGS Water Data Statistics API: day-of-year statistics and monthly minimums "
                   "of approved daily mean flows"),
        "url": NORMALS_URL,
        "urls": {"day_of_year_statistics": NORMALS_URL,
                 "monthly_minimums": INTERVALS_URL,
                 "daily_values_regulated_period": DAILY_URL,
                 "reservoir_system_master_manual": MASTER_MANUAL_URL},
        "method": METHOD,
        "gages": dict(sorted(described.items())),
    }
    path = DATA_DIR / OUTPUT_FILE
    with open(path, "w", encoding="utf-8") as f:
        json.dump(document, f, separators=(",", ":"))
    return path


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
        "note": ("Copy of site/data/gage_statistics.json, used only for gages the USGS statistics "
                 "service could not be asked about on a given night. Each entry's statistics_date "
                 "says when it was downloaded."),
        "method": published["method"],
        "gages": published["gages"],
    }
    with open(REFERENCE_FILE, "w", encoding="utf-8") as f:
        json.dump(copy, f, separators=(",", ":"))
    print(f"Saved {len(copy['gages'])} gages to {REFERENCE_FILE}")


