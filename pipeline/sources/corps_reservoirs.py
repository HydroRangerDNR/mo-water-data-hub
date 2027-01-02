"""
Source: U.S. Army Corps of Engineers reservoirs that matter to Missouri's
rivers, from the Corps' public CWMS Data API (cwms-data.usace.army.mil).

What it is used for: the site report's "Available water" section shows,
for the Corps lakes on the rivers that flow through or into Missouri,
  - outflow_cfs: the lake's average release yesterday (cubic feet per second),
  - pool_elev_ft: the latest lake level (feet above sea level),
  - storage_pct: how full the lake's conservation pool is (the water kept
    for water supply, recreation, power and river flows), as a percent.
    100 means full or above (flood storage in use). The Corps' Little Rock
    District publishes this percent itself; for Kansas City District lakes
    we work it out the same way from the Corps' published storage and its
    published conservation pool limits. Empty where the Corps publishes
    neither (Gavins Point, Mark Twain and Wappapello).
  - value_date: the day the outflow describes (or of the lake level, if the
    outflow is missing).
  - mainstem: true only for Gavins Point Dam, the last dam on the Missouri
    River. Its releases set much of the Missouri River's flow across the
    state, so the site shows it first.

The lakes and the Corps' names for their data series are listed below in
LAKES. Gavins Point is required. Any other lake that does not answer keeps its
last values, with their date, for up to 10 days, and its place on the map
(keep_last_values). A single value that is missing is left empty (null). If
fewer than 70 percent of the lakes answer, nothing is saved.

Two guards keep one bad night at the Corps from stopping the whole refresh:
  - A value outside the range a lake can really have (an outflow below zero
    or of a million cfs or more, a lake level outside 200 to 2,000 feet,
    storage or a percent full of 0 or less) is skipped, the same way as a
    value the Corps itself marks "rejected", and the latest good value in
    the last 10 days is used instead. (In the
    2026-12-23 run the Corps sent a Norfork Lake outflow of about -1e39 cfs.)
  - The downloads stop after TIME_BUDGET_SECONDS. Lakes not read by then
    did not answer. (In the 2026-12-29 run the Corps' service timed out over and
    over and the data refresh ran into GitHub's one-hour limit.)

No key or account is needed.
"""

import json
import time
import urllib.parse
from collections import Counter
from datetime import datetime, timedelta, timezone

from pipeline.common import DATA_DIR, write_json
from pipeline.source_tools import add_data_date, central_today, fetch_json_polite, to_central_date

SOURCE = {
    "name": "Corps of Engineers reservoir releases, lake levels and storage (CWMS Data API)",
    "publisher": "U.S. Army Corps of Engineers",
    "url": "https://cwms-data.usace.army.mil/cwms-data/",
}

OUTPUT_FILE = "corps_reservoirs.json"
CHECK_FILE = OUTPUT_FILE

# Releases change daily; download every day.
REFRESH_DAYS = 1

CWMS = "https://cwms-data.usace.army.mil/cwms-data/"
# The API's current reply format.
JSON_V2 = {"Accept": "application/json;version=2"}

# Look this many days back for the latest value of each series.
LOOK_BACK_DAYS = 10

# Acre-feet in a cubic meter, for storage limits published in metric units.
ACRE_FEET_PER_CUBIC_METER = 1 / 1233.48183754752

# Values a lake can really have; anything outside is skipped as impossible.
# They match the data checks in pipeline/tests/test_corps_reservoirs.py.
# (lowest allowed, highest allowed), the highest not included.
OUTFLOW_RANGE_CFS = (0, 1_000_000)
POOL_RANGE_FT = (200, 2000)
# These lakes are never empty: storage of 0 is a failed sensor, and so is a
# percent of 0 or less, which is what storage of 0 works out to. The upper
# limits are far above anything these lakes can hold, floods included.
STORAGE_RANGE_AF = (1, 100_000_000)
PERCENT_RANGE = (0.01, 100_000)

# Stop asking the Corps for more values after this many seconds, so a slow
# or broken service cannot hold up the whole data refresh. A normal run
# takes 30 to 65 seconds. Lakes not read in time keep their last values.
TIME_BUDGET_SECONDS = 300

# The run stops, and the last good file stays in place, if fewer than this
# share of the lakes answer with a release.
MIN_SHARE_REPORTING = 0.7


def nwk_lake(name, code):
    """A Kansas City District lake. Its data are kept in the Corps' Missouri
    River basin (NWDM) database, with the same series names for every lake."""
    return {
        "name": name, "office": "NWDM", "location": code,
        "outflow": f"{code}.Flow-Out.Ave.1Day.1Day.Best-NWK",
        "pool": f"{code}.Elev.Inst.1Hour.0.Best-NWK",
        "storage": f"{code}.Stor.Inst.1Hour.0.Best-NWK",
        "percent": None, "mainstem": False,
    }


def swl_lake(name, code):
    """A Little Rock District lake on the White River system."""
    return {
        "name": name, "office": "SWL", "location": code,
        "outflow": f"{code}.Flow-Res Out.Ave.~1Day.1Day.Regi-Comp",
        "pool": f"{code}-Headwater.Elev.Inst.1Hour.0.Decodes-rev",
        "storage": None,
        "percent": f"{code}-Headwater.%-Conservation Pool.Inst.1Hour.0.CCP-Comp",
        "mainstem": False,
    }


def mvs_lake(name, code):
    """A St. Louis District lake."""
    return {
        "name": name, "office": "MVS", "location": code,
        "outflow": f"{code}.Flow-Out.Ave.~1Day.1Day.lakerep-rev",
        "pool": f"{code}.Elev.Inst.30Minutes.0.lrgsShef-rev",
        "storage": None, "percent": None, "mainstem": False,
    }


LAKES = [
    # Missouri River mainstem: the last dam upstream of Missouri (on the
    # South Dakota and Nebraska line).
    {"name": "Gavins Point Dam (Missouri River)", "office": "NWDM", "location": "GAPT",
     "outflow": "GAPT.Flow-Out.Ave.~1Day.1Day.Best-MRBWM",
     "pool": "GAPT.Elev.Inst.1Hour.0.Best-MRBWM",
     "storage": None, "percent": None, "mainstem": True},
    # Kansas City District lakes in Missouri.
    nwk_lake("Harry S. Truman Lake", "HAST"),
    nwk_lake("Stockton Lake", "STON"),
    nwk_lake("Pomme de Terre Lake", "PODT"),
    nwk_lake("Smithville Lake", "SMIE"),
    nwk_lake("Long Branch Lake", "LNGB"),
    nwk_lake("Blue Springs Lake", "BSPM"),
    nwk_lake("Longview Lake", "LGVM"),
    # Kansas City District lakes next door whose releases flow into Missouri:
    # Rathbun (Chariton River), the Osage basin lakes above Truman, and the
    # Kansas River lakes that join the Missouri River at Kansas City.
    nwk_lake("Rathbun Lake, IA", "RATN"),
    nwk_lake("Hillsdale Lake, KS", "HILS"),
    nwk_lake("Melvern Lake, KS", "MELN"),
    nwk_lake("Pomona Lake, KS", "POMA"),
    nwk_lake("Clinton Lake, KS", "CLIN"),
    nwk_lake("Perry Lake, KS", "PERY"),
    nwk_lake("Tuttle Creek Lake, KS", "TUCR"),
    nwk_lake("Milford Lake, KS", "MILD"),
    # St. Louis District lakes in Missouri.
    mvs_lake("Mark Twain Lake", "Mark Twain Lk-Salt"),
    mvs_lake("Lake Wappapello", "Wappapello Lk-St Francis"),
    # Little Rock District lakes on the White and Black Rivers.
    swl_lake("Table Rock Lake", "Table_Rock_Dam"),
    swl_lake("Bull Shoals Lake", "Bull_Shoals_Dam"),
    swl_lake("Norfork Lake", "Norfork_Dam"),
    swl_lake("Clearwater Lake", "Clearwater_Dam"),
    swl_lake("Beaver Lake, AR", "Beaver_Dam"),
]


def build():
    """Download each lake's latest values and save site/data/corps_reservoirs.json."""
    started = time.monotonic()
    deadline = started + TIME_BUDGET_SECONDS
    print(f"Corps reservoirs: downloading {len(LAKES)} lakes")
    items = []
    for lake in LAKES:
        items.append(read_lake(lake, deadline))
        time.sleep(0.2)  # a short pause between lakes, to be polite
    if time.monotonic() >= deadline:
        print(f"::warning title=Corps reservoirs::The Corps' data service was slow; downloads stopped "
              f"after {TIME_BUDGET_SECONDS} seconds and lakes not read by then keep their last values")

    gavins = next(item for item in items if item["mainstem"])
    if gavins["outflow_cfs"] is None:
        # Gavins Point's release is the one value the report must have.
        raise RuntimeError("No recent Gavins Point outflow from the Corps' data service")
    # Counted before anything is kept from the last file: these lakes answered.
    reporting = sum(item["outflow_cfs"] is not None for item in items)
    if reporting < len(items) * MIN_SHARE_REPORTING:
        raise RuntimeError(f"Only {reporting} of {len(items)} lakes sent a release. Nothing was saved.")
    last_items = last_file_items()
    for item in items:
        keep_last_values(item, last_items.get(item["name"]), central_today())

    path = write_json(OUTPUT_FILE, items, SOURCE, record_count=len(items))
    dates = Counter(item["value_date"] for item in items if item["value_date"])
    data_date = max(dates, key=lambda d: (dates[d], d))
    add_data_date(path, data_date)

    for item in items:
        print(f"  {item['name']}: outflow {item['outflow_cfs']} cfs, pool {item['pool_elev_ft']} ft, "
              f"storage {item['storage_pct']}%, {item['value_date']}")
    print(f"Corps reservoirs: saved {len(items)} lakes to {path.name} (data date {data_date}); "
          f"{time.monotonic() - started:.0f} s")
    return {"file": OUTPUT_FILE, "records": len(items), **SOURCE}


def last_file_items():
    """{lake name: its record} from the last saved file; empty if there is none."""
    try:
        with open(DATA_DIR / OUTPUT_FILE, encoding="utf-8") as f:
            return {item["name"]: item for item in json.load(f)["data"]}
    except (OSError, ValueError, KeyError):
        return {}


def keep_last_values(item, last, today):
    """
    Fill a lake that sent neither a release nor a level from the last saved
    file (last is its record there, or None): its values, with the day they
    describe, unless that is over LOOK_BACK_DAYS ago. A lake that sent one of
    them keeps nothing, because one date covers all its values. A dam does not
    move, so a missing place is always filled.
    """
    if last is None:
        return
    if item["lat"] is None:
        item.update(lat=last["lat"], lon=last["lon"])
    oldest = (today - timedelta(days=LOOK_BACK_DAYS)).isoformat()
    if item["value_date"] is None and (last["value_date"] or "") >= oldest:
        item.update({field: last[field] for field in ("outflow_cfs", "pool_elev_ft", "storage_pct", "value_date")})
        print(f"  {item['name']}: did not answer; its values of {last['value_date']} are kept")


def read_lake(lake, deadline):
    """
    Collect one lake's location, outflow, level and storage percent. Once
    the deadline has passed no more requests are made, and whatever was not
    read stays empty.
    """
    def in_time():
        return time.monotonic() < deadline

    lat, lon = lake_position(lake) if in_time() else (None, None)
    outflow = (latest_value(lake["office"], lake["outflow"], daily_average=True,
                            allowed=OUTFLOW_RANGE_CFS) if in_time() else None)
    pool = latest_value(lake["office"], lake["pool"], allowed=POOL_RANGE_FT) if in_time() else None

    storage_pct = None
    if lake["percent"] and in_time():
        published = latest_value(lake["office"], lake["percent"], allowed=PERCENT_RANGE)
        if published:
            storage_pct = published["value"]
    elif lake["storage"] and in_time():
        storage = latest_value(lake["office"], lake["storage"], allowed=STORAGE_RANGE_AF)
        if storage and in_time():
            storage_pct = conservation_percent(lake, storage["value"])
    if storage_pct is not None:
        storage_pct = round(min(max(storage_pct, 0.0), 100.0), 1)

    value_date = (outflow or pool or {}).get("date")
    return {
        "name": lake["name"],
        "lat": lat,
        "lon": lon,
        "outflow_cfs": None if outflow is None else round(outflow["value"]),
        "pool_elev_ft": None if pool is None else round(pool["value"], 2),
        "storage_pct": storage_pct,
        "value_date": None if value_date is None else value_date.isoformat(),
        "mainstem": lake["mainstem"],
    }


def lake_position(lake):
    """The dam's latitude and longitude, from the Corps' location record."""
    try:
        record = fetch_json_polite(CWMS + "locations/" + urllib.parse.quote(lake["location"]),
                                   {"office": lake["office"]}, headers=JSON_V2, timeout=60)
    except RuntimeError as error:
        print(f"  {lake['name']}: no location ({error})")
        return None, None
    if not record or record.get("latitude") is None:
        return None, None
    return round(record["latitude"], 5), round(record["longitude"], 5)


def latest_value(office, series_name, daily_average=False, allowed=None):
    """
    The latest good value of one Corps data series in the last 10 days, as
    {"value": number, "date": the day it describes}, or None.

    The Corps marks each value with a quality code; values marked missing or
    rejected are skipped. allowed, if given, is the (lowest, highest) range
    the value can really have, the highest not included; values outside it
    are skipped too, and counted in the log. A daily average is stamped at the END of the 24
    hours it covers (midnight, or 6 a.m. for some lakes), so it is dated by
    the middle of those 24 hours: the day before the stamp.
    """
    end = datetime.now(timezone.utc)
    begin = end - timedelta(days=LOOK_BACK_DAYS)
    try:
        reply = fetch_json_polite(CWMS + "timeseries", {
            "office": office,
            "name": series_name,
            "begin": begin.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "end": end.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "unit": "EN",              # cfs, feet, acre-feet, percent
            "page-size": "5000",
        }, headers=JSON_V2, timeout=60)
    except RuntimeError as error:
        print(f"  {series_name}: not available ({error})")
        return None
    if not reply:
        print(f"  {series_name}: not found")
        return None
    impossible = 0
    for stamp_ms, value, quality in reversed(reply.get("values") or []):
        if value is None or quality is None or (quality & 4) or (quality & 16):
            continue  # 4 = missing, 16 = rejected
        if allowed and not allowed[0] <= value < allowed[1]:
            impossible += 1
            continue  # a value the lake cannot really have
        if impossible:
            print(f"  {series_name}: skipped {impossible} impossible newer value(s)")
        moment = datetime.fromtimestamp(stamp_ms / 1000, tz=timezone.utc)
        if daily_average:
            moment -= timedelta(hours=12)
        return {"value": float(value), "date": to_central_date(moment)}
    extra = f" ({impossible} impossible value(s) skipped)" if impossible else ""
    print(f"  {series_name}: no good value in the last {LOOK_BACK_DAYS} days{extra}")
    return None


def conservation_percent(lake, storage_acre_feet):
    """
    Percent of the conservation pool that is full, from the Corps' published
    "Bottom of Conservation" and "Top of Conservation" storage levels:
    (storage - bottom) / (top - bottom) x 100. None if either is not published.
    """
    try:
        reply = fetch_json_polite(CWMS + "levels", {
            "office": lake["office"],
            "level-id-mask": f"{lake['location']}.Stor.Inst.0.*",
            "unit": "EN",
            "page-size": "100",
        }, headers=JSON_V2, timeout=60)
    except RuntimeError as error:
        print(f"  {lake['name']}: pool limits not available ({error})")
        return None
    limits = {}
    for level in (reply or {}).get("levels", []):
        value = level.get("constant-value")
        if value is None:
            continue  # a seasonal limit, which this simple percent does not use
        if level.get("level-units-id") == "m3":
            value *= ACRE_FEET_PER_CUBIC_METER
        limits[level.get("specified-level-id")] = value
    bottom = limits.get("Bottom of Conservation")
    top = limits.get("Top of Conservation")
    if bottom is None or top is None or top <= bottom:
        return None
    return (storage_acre_feet - bottom) / (top - bottom) * 100
