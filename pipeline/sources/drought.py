"""
Source: the U.S. Drought Monitor, the weekly national drought map made by
the National Drought Mitigation Center (University of Nebraska-Lincoln) with
USDA and NOAA.

What it is used for: the site report's "Available water" section says
whether a site is in drought, and how much of its county is.

It writes two files:
  - drought.geojson: the current map's drought areas over a box around
    Missouri (CLIP_BOX below: every place within about 28 miles of the
    state, and up to about 155 miles past the state line at the box's
    corners). Each area has "dm", the drought level:
    0 = D0 abnormally dry, 1 = D1 moderate, 2 = D2 severe, 3 = D3 extreme,
    4 = D4 exceptional drought. The areas do not overlap: each one covers
    only the places at exactly that level (the D0 area has holes where D1
    and worse are). So a place's level is the dm of the one area that
    contains it, and a place in no area is not in drought.
  - drought_by_county.json: for each Missouri county (5-digit code), the
    percent of its area in each level, "cumulative" as the Drought Monitor
    publishes it: d1 is the percent in D1 or worse, d0 in D0 or worse, and
    none + d0 = 100.

For the hub's Drought tab, each county in drought_by_county.json also has
  - county_name, and climate_division: the NOAA climate division the
    county belongs to, such as "West Ozarks (4)" (NOAA's county list).
  - cat_none, cat_d0 ... cat_d4: the percent of the county in each level
    ALONE (cat_d1 is D1 only), so the six add up to 100.
  - d1_d4_pct: the percent in moderate drought or worse (D1 to D4).
  - dm_class and dm_label: the county's main drought category, the
    category covering the most of the county among None (no drought or
    abnormal dryness), D0, D1, D2, D3 and D4, with ties going to the worse
    category; -1 is "None", 0 to 4 are D0 to D4. So a county that is
    mostly free of drought reads None: St. Louis County, 99.99% None and
    0.01% D0 on the map of Dec 15, 2026, is None. (Until Dec 22, 2026 the
    share with no drought was left out of this choice, so a sliver of D0
    made a county D0.)
  - dsci, dsci_4wk_ago and dsci_change_4wk: the Drought Severity and
    Coverage Index, a single 0-to-500 number for how much of the county is
    in drought and how bad it is (higher is worse). It is the sum of the
    cumulative percents of area in D0 or worse, D1 or worse, D2 or worse,
    D3 or worse and D4, so a county wholly in D4 scores 500 and a county
    with no drought 0. Rounded to a whole number, as the Drought Monitor
    publishes it. dsci_4wk_ago is the index on the map 4 weeks earlier and
    dsci_change_4wk the change since (negative = better).
  - change_4wk and change_12wk: how many percentage points d1_d4_pct has
    changed since the maps 4 and 12 weeks earlier (positive = more drought),
    rounded to 1 decimal (a change that rounds to zero is 0.0, never -0.0).
    These see only how much area is in drought, not how bad it is: Taney
    County went from 84% to 51% in D4 between Nov 17 and Dec 15, 2026
    while its D1-to-D4 share stayed at 100%, a change of 0.0.
  - trend_4wk: "Worse" or "Better" when the 4-week change in the Drought
    Severity and Coverage Index is more than 5 points, otherwise "No
    change" (Taney County: 484 to 451, down 33, "Better").
  - headline: one plain sentence, for example "Taney County: main drought
    category is D4 Exceptional drought, covering 50.8% of the county;
    100.0% is in moderate drought or worse and 0.0% has no drought or
    abnormal dryness. Drought Severity and Coverage Index (0 to 500,
    higher is worse): 451, down 33 points in 4 weeks (Drought Monitor map
    of Dec 15, 2026)." Dates in sentences are written that way; the date
    fields stay YYYY-MM-DD.
and a third file, drought_state.json, lists Missouri's weekly percent of
area in each level alone, for the last 104 weekly maps (two years).

The map is dated each Tuesday and released on Thursday at 7:30 AM Central
(8:30 AM Eastern). The daily run starts before that, so three more runs on
Thursday look for it; they change nothing when there is no newer map
(newer_map_is_out below). A map is used only once it has been released and
all its parts are there; until then the files stay with the map before it
(newest_whole_map below). The files never go back to an older map: if part
of the saved one goes missing at the source, they are left as they are
(build below). All three files carry that map date as data_date, and all
come from the same week's map.
No key or account is needed.
"""

import json
import time
from datetime import date, datetime, time as time_of_day, timedelta
from decimal import ROUND_HALF_UP, Decimal

from pipeline.common import DATA_DIR, fetch_bytes, write_geojson, write_json
from pipeline.hub_tabs import cached_table, sentence_date
from pipeline.source_tools import add_data_date, central_now, central_today, fetch_json_polite

SOURCE = {
    "name": "U.S. Drought Monitor: county drought statistics and drought map",
    "publisher": "National Drought Mitigation Center (University of Nebraska-Lincoln), USDA and NOAA",
    "url": "https://usdmdataservices.unl.edu/api/CountyStatistics/GetDroughtSeverityStatisticsByAreaPercent",
}

# The weekly map's drought areas for the whole country, one file per map date.
MAP_URL = "https://droughtmonitor.unl.edu/data/json/usdm_{yyyymmdd}.json"
MAP_SOURCE = {
    "name": "U.S. Drought Monitor map (drought areas, clipped to the Missouri area)",
    "publisher": SOURCE["publisher"],
    "url": "https://droughtmonitor.unl.edu/data/json/",
}

# Missouri's weekly statistics, for the two-year chart on the Drought tab.
STATE_URL = "https://usdmdataservices.unl.edu/api/StateStatistics/GetDroughtSeverityStatisticsByAreaPercent"
STATE_SOURCE = {
    "name": "U.S. Drought Monitor: Missouri weekly drought statistics",
    "publisher": SOURCE["publisher"],
    "url": STATE_URL,
}
STATE_WEEKS = 104

# NOAA's list of the climate division each county belongs to (matched by
# the county's center point). It almost never changes; checked yearly.
CLIMATE_DIVISIONS_URL = "https://www.ncei.noaa.gov/pub/data/cirs/climdiv/county-to-climdivs.txt"
CLIMATE_DIVISIONS_MAX_AGE_DAYS = 365
# NOAA's names for Missouri's six climate divisions (NOAA numbers Missouri
# as state 23, so division 4 is "2304"), as NOAA's Climate at a Glance
# lists them.
CLIMATE_DIVISION_NAMES = {
    "2301": "Northwest Prairie", "2302": "Northeast Prairie", "2303": "West Central Plains",
    "2304": "West Ozarks", "2305": "East Ozarks", "2306": "Bootheel",
}

# The Drought tab's map classes.
DM_LABELS = {-1: "None", 0: "D0 Abnormally dry", 1: "D1 Moderate drought",
             2: "D2 Severe drought", 3: "D3 Extreme drought", 4: "D4 Exceptional drought"}
LEVELS = ("none", "d0", "d1", "d2", "d3", "d4")

# A 4-week change in the Drought Severity and Coverage Index (0 to 500) of
# more than this many points counts as "Worse" or "Better"; a smaller one
# as "No change". 5 points is, for example, 5% of a county moving one
# category: enough to be a real change, while small nudges of a category's
# edge on the weekly map do not count.
TREND_INDEX_POINTS = 5
# Changes are published to this many decimals (the Drought Monitor's shares
# have 2, but a tenth of a percentage point is as fine as the map means).
CHANGE_DECIMALS = 1

MAP_FILE = "drought.geojson"
COUNTY_FILE = "drought_by_county.json"
STATE_FILE = "drought_state.json"
COUNTY_NAMES_FILE = "missouri_counties.geojson"
# Written last, so its date shows that all three files were refreshed.
CHECK_FILE = COUNTY_FILE

# The map changes weekly. It is downloaded daily, so the file's own date shows
# it was checked, and looked for three more times on Thursdays.
REFRESH_DAYS = 1
REFRESH_NOTE = "Daily, and 3 more times on Thursday"

# When a map is released: the Thursday after its Tuesday, Central time. Its
# files are on the Drought Monitor's server some hours earlier (4:15 AM on
# December 31, 2026); they are not used before the release.
RELEASED_AFTER_DAYS = 2
RELEASED_AT = time_of_day(7, 30)
# 114 counties and the City of St. Louis: a week with fewer is not all there yet.
COUNTY_COUNT = 115

# The box around Missouri the map is clipped to, as west, south, east,
# north: the same box the gage and well downloads use (every place within
# about 28 miles of Missouri, and up to about 155 miles past the state line
# at the box's northeast corner).
CLIP_BOX = (-96.3, 35.5, -88.6, 41.1)

# Simplify outlines to about 100 m (0.001 degree), as the data contract asks.
SIMPLIFY_DEGREES = 0.001


def build():
    """
    Download the latest Drought Monitor map and statistics; save all three
    files. If the newest whole map is older than the saved one, stop and save
    nothing: the source is missing part of a map this site already shows.
    """
    started = time.monotonic()
    today = central_today()
    print("Drought: downloading the statistics for Missouri and its counties")
    statistics = download_statistics(today)
    map_date, national = newest_whole_map(statistics, central_now())
    if map_date is None:
        raise RuntimeError("The Drought Monitor has no complete map for the last four weeks")
    saved = saved_map_date()
    if map_date < saved:
        raise RuntimeError(f"part of the map of {saved} is missing at the source, "
                           f"and the map of {map_date} is older than the saved one")
    counties = statistics["counties"][map_date]
    add_hub_fields(counties, map_date, statistics["levels"], today)
    weeks = [week for week in statistics["state"] if week["map_date"] <= map_date][-STATE_WEEKS:]
    print(f"  {len(counties)} counties for the map dated {map_date}; "
          f"Missouri statistics for {len(weeks)} weeks, {weeks[0]['map_date']} to {map_date}")

    features = []
    for feature in national["features"]:
        level = feature.get("properties", {}).get("DM")
        polygons = clip_and_simplify(feature.get("geometry"))
        if level is None or not polygons:
            continue  # this drought level does not reach the Missouri area
        features.append({
            "type": "Feature",
            "properties": {"dm": int(level)},
            "geometry": {"type": "MultiPolygon", "coordinates": polygons},
        })
    features.sort(key=lambda f: f["properties"]["dm"])

    map_path = write_geojson(MAP_FILE, features, MAP_SOURCE)
    add_data_date(map_path, map_date)
    state_path = write_json(STATE_FILE, weeks, STATE_SOURCE, record_count=len(weeks))
    add_data_date(state_path, map_date)
    county_path = write_json(COUNTY_FILE, counties, SOURCE, record_count=len(counties))
    add_data_date(county_path, map_date)

    classes = {label: sum(1 for c in counties.values() if c["dm_label"] == label)
               for label in DM_LABELS.values()}
    with_division = sum(1 for c in counties.values() if c["climate_division"])
    print(f"Drought: saved {len(features)} drought levels to {map_path.name}, "
          f"{len(weeks)} weeks to {state_path.name} and "
          f"{len(counties)} counties to {county_path.name} (map date {map_date}); "
          f"counties by main drought category {classes}; {with_division} with a climate division; "
          f"{time.monotonic() - started:.0f} s")
    return {"file": COUNTY_FILE, "records": len(counties), **SOURCE}


def newer_map_is_out():
    """True if a whole, released map newer than the one in site/data/ is out (see newest_whole_map)."""
    saved = saved_map_date()
    newer, _ = newest_whole_map(download_statistics(central_today()), central_now(), after=saved)
    print(f"Drought: the map saved is {saved or 'missing'}; " + (f"the map of {newer} is out" if newer else "no newer map is out"))
    return newer is not None


def saved_map_date():
    """The date of the map in site/data/ (YYYY-MM-DD), or "" if there is no file yet."""
    path = DATA_DIR / CHECK_FILE
    if not path.exists():
        return ""
    with open(path, encoding="utf-8") as f:
        return json.load(f)["metadata"]["data_date"]


def download_statistics(today):
    """The three statistics tables build() uses: counties cumulative, counties level by level, and Missouri."""
    return {"counties": county_statistics(today), "levels": categorical_county_statistics(today),
            "state": state_statistics(today)}


def newest_whole_map(statistics, now, after=""):
    """
    The newest map dated later than `after` that has been released and has
    all its parts: every county in both county tables, Missouri's own row,
    and the national map file. They come from several addresses and may not
    appear at the same minute. Returns (map date, national map), or
    (None, None) if there is no such map.

    now: the time in Missouri.
    """
    state_dates = {week["map_date"] for week in statistics["state"]}
    for map_date in sorted(statistics["counties"], reverse=True):
        if map_date <= after:
            break
        if now.replace(tzinfo=None) < release_time(map_date):
            print(f"  the map of {map_date} is not released until {release_time(map_date)} Central")
            continue
        complete = (len(statistics["counties"][map_date]) == COUNTY_COUNT
                    and len(statistics["levels"].get(map_date, {})) == COUNTY_COUNT
                    and map_date in state_dates)
        national = download_map(map_date) if complete else None
        if national:
            return map_date, national
        print(f"  the map of {map_date} is not all there yet")
    return None, None


def release_time(map_date):
    """When the map of this date is released, Central time: 7:30 AM on its Thursday."""
    return datetime.combine(date.fromisoformat(map_date) + timedelta(days=RELEASED_AFTER_DAYS), RELEASED_AT)


def download_map(map_date):
    """The national map of this date (GeoJSON), or None if it is not there yet or empty."""
    print(f"Drought: downloading the national map for {map_date}")
    national = fetch_json_polite(MAP_URL.format(yyyymmdd=map_date.replace("-", "")), timeout=300)
    return national if national and national.get("features") else None


def county_statistics(today):
    """
    Percent of each Missouri county in each drought level or worse, for the
    maps of the last four weeks: {map date: {county code: {...}}}.
    """
    start = today - timedelta(days=28)
    rows = fetch_json_polite(SOURCE["url"], {
        "aoi": "MO",
        "startdate": f"{start.month}/{start.day}/{start.year}",
        "enddate": f"{today.month}/{today.day}/{today.year}",
        "statisticsType": "1",  # 1 = cumulative percent of area
    }, headers={"Accept": "application/json"})
    if not rows:
        raise RuntimeError("The Drought Monitor county statistics came back empty")

    weeks = {}
    for row in sorted(rows, key=lambda row: row["fips"]):
        map_date = row["mapDate"][:10]
        weeks.setdefault(map_date, {})[row["fips"]] = {**{level: row.get(level) for level in LEVELS},
                                                       "map_date": map_date}
    return weeks


# ---------------------------------------------------------------------------
# The Drought tab: each level alone, main category, changes, climate division
# ---------------------------------------------------------------------------

def add_hub_fields(counties, map_date, weeks, today):
    """
    Add the Drought tab's fields (see the top of this file) to each county
    in counties, which holds the cumulative statistics of the map dated
    map_date. weeks: categorical_county_statistics().
    """
    names = county_names()
    divisions = climate_divisions(today)

    def d1_to_d4(week, fips):
        """D1 to D4 percent of a county on an earlier map, or None if not available."""
        shares = weeks.get(week, {}).get(fips)
        return None if shares is None else sum(shares[level] for level in ("d1", "d2", "d3", "d4"))

    map_day = date.fromisoformat(map_date)
    four_weeks_back = (map_day - timedelta(weeks=4)).isoformat()
    twelve_weeks_back = (map_day - timedelta(weeks=12)).isoformat()

    for fips, row in counties.items():
        shares = weeks[map_date][fips]
        name = names.get(fips) or shares.get("county")
        division = divisions.get(fips)
        level = main_category(shares)
        now = sum(shares[key] for key in ("d1", "d2", "d3", "d4"))
        # Drought Severity and Coverage Index now and on the map 4 weeks earlier.
        index_now = severity_index(shares)
        shares_before = weeks.get(four_weeks_back, {}).get(fips)
        index_before = None if shares_before is None else severity_index(shares_before)
        index_change = None if index_before is None else index_now - index_before
        row.update({
            "county_name": name,
            "climate_division": (f"{CLIMATE_DIVISION_NAMES[division]} ({division[-1]})"
                                 if division in CLIMATE_DIVISION_NAMES else None),
            **{"cat_" + key: shares[key] for key in LEVELS},
            "d1_d4_pct": round(now, 2),
            "dm_class": level,
            "dm_label": DM_LABELS[level],
            "change_4wk": change_since(now, d1_to_d4(four_weeks_back, fips)),
            "change_12wk": change_since(now, d1_to_d4(twelve_weeks_back, fips)),
            "dsci": index_now,
            "dsci_4wk_ago": index_before,
            "dsci_change_4wk": index_change,
            "trend_4wk": trend_word(index_change),
            "headline": county_headline(name, level, shares, now, index_now, index_change,
                                        map_date),
        })


def categorical_county_statistics(today):
    """
    Percent of each Missouri county in each drought level alone, for the
    maps of the last 14 weeks (enough for the 12-week change):
    {map date: {county code: {"county", "none", "d0", ..., "d4"}}}.
    """
    start = today - timedelta(weeks=14)
    rows = fetch_json_polite(SOURCE["url"], {
        "aoi": "MO",
        "startdate": f"{start.month}/{start.day}/{start.year}",
        "enddate": f"{today.month}/{today.day}/{today.year}",
        "statisticsType": "2",  # 2 = percent of area in each level alone
    }, headers={"Accept": "application/json"})
    if not rows:
        raise RuntimeError("The Drought Monitor per-level county statistics came back empty")
    weeks = {}
    for row in rows:
        weeks.setdefault(row["mapDate"][:10], {})[row["fips"]] = {
            "county": row.get("county"), **{key: row.get(key) for key in LEVELS}}
    return weeks


def main_category(shares):
    """
    The county's main drought category: the one covering the most of the
    county among None (no drought or abnormal dryness), D0, D1, D2, D3 and
    D4. Returns -1 for None, 0 to 4 for D0 to D4. On a tie the worse
    category wins (a county half None and half D1 is D1).

    shares: the percent of the county in each category alone ("none", "d0" ... "d4").
    """
    # LEVELS is ("none", "d0", ..., "d4"), so position 0 is None (-1),
    # position 1 is D0 (0), and so on.
    categories = range(-1, 5)
    return max(categories, key=lambda category: (shares[LEVELS[category + 1]], category))


def severity_index(shares):
    """
    The Drought Severity and Coverage Index (0 to 500, higher is worse) of
    a county, rounded to a whole number as the Drought Monitor publishes it.

    It adds up the cumulative percents of area in D0 or worse, D1 or worse,
    D2 or worse, D3 or worse and D4. A county wholly in D4 is in all five,
    so it scores 5 x 100 = 500; a county wholly in D0 scores 100. Unlike
    the D1-to-D4 percent, it rises when drought deepens in place, for
    example from D3 to D4.

    shares: the percent of the county in each category alone ("none", "d0" ... "d4").
    """
    total = 0.0
    for start in range(5):  # D0 or worse, D1 or worse, ... D4
        total += sum(shares[f"d{level}"] for level in range(start, 5))
    return int(round_half_up(total, 0))


def round_half_up(value, places):
    """
    A number rounded the way the website and the Drought Monitor round it,
    with an exact half going up: 70.25 is 70.3, and an index of 104.5 is 105.
    (Python's own rounding gives 70.2 and 104, so a sentence could differ from
    the list beside it.) Returns a Decimal. Adding up shares leaves tiny
    errors, such as 104.49999999999999, which are rounded off first.
    """
    return Decimal(str(round(value, 6))).quantize(Decimal(1).scaleb(-places), ROUND_HALF_UP)


def change_since(now, earlier):
    """
    Percentage points of change from earlier to now, 1 decimal, or None if
    earlier is missing. A change that rounds to zero is written 0.0: Python
    would otherwise keep the sign of a tiny fall and publish -0.0, which a
    reader sees as "fell by nothing".
    """
    if earlier is None:
        return None
    change = round(now - earlier, CHANGE_DECIMALS)
    return 0.0 if change == 0 else change


def trend_word(index_change):
    """
    Worse, Better or No change from the 4-week change in the Drought
    Severity and Coverage Index (more than 5 points either way is a
    change); None if unknown. Given the published change, so the word
    always agrees with the number shown beside it.
    """
    if index_change is None:
        return None
    if index_change > TREND_INDEX_POINTS:
        return "Worse"
    if index_change < -TREND_INDEX_POINTS:
        return "Better"
    return "No change"


def county_headline(name, level, shares, d1_d4, index, index_change, map_date):
    """
    One plain sentence about a county's drought: its main drought category
    and that category's share, how much is in moderate drought or worse and
    how much has none, then the Drought Severity and Coverage Index and its
    4-week change.

    level: the main category (-1 for None, 0 to 4 for D0 to D4).
    shares: the percent of the county in each category alone ("none", "d0" ... "d4").
    d1_d4: the percent in D1 to D4. index, index_change: the Drought
    Severity and Coverage Index and its change over 4 weeks (or None).
    """
    when = f"Drought Monitor map of {sentence_date(map_date)}"
    index_text = f"Drought Severity and Coverage Index (0 to 500, higher is worse): {index}"
    if index_change is None:
        index_text += ", 4-week change not available"
    elif index_change > 0:
        index_text += f", up {index_change} points in 4 weeks"
    elif index_change < 0:
        index_text += f", down {-index_change} points in 4 weeks"
    else:
        index_text += ", unchanged over 4 weeks"

    any_dryness = sum(shares[f"d{n}"] for n in range(5))  # D0 to D4
    if any_dryness <= 0:
        return f"{name}: no drought or abnormal dryness. {index_text} ({when})."

    if level == -1:
        # Mostly free of drought: say so first, then how much is dry.
        first = (f"{name}: main drought category is None (no drought or abnormal dryness), "
                 f"covering {percent_text(shares['none'])} of the county; "
                 f"{percent_text(any_dryness)} is abnormally dry or in drought")
        if d1_d4 > 0:
            first += f", including {percent_text(d1_d4)} in moderate drought or worse"
    else:
        main_share = shares[LEVELS[level + 1]]  # LEVELS starts with "none", then d0 ... d4
        first = (f"{name}: main drought category is {DM_LABELS[level]}, covering "
                 f"{percent_text(main_share)} of the county; ")
        if d1_d4 > 0:
            first += f"{percent_text(d1_d4)} is in moderate drought or worse and "
        first += f"{percent_text(shares['none'])} has no drought or abnormal dryness"
    return f"{first}. {index_text} ({when})."


def percent_text(value):
    """
    A share of a county written for a sentence, to 1 decimal ("8.0%"). A
    sliver that would round to 0.0% or 100.0% is written "less than 0.1%"
    or "more than 99.9%", so a sentence never calls a sliver nothing or all.
    """
    if 0 < value < 0.05:
        return "less than 0.1%"
    if 99.95 <= value < 100:
        return "more than 99.9%"
    return f"{round_half_up(value, 1)}%"


def county_names():
    """{county code: name} from the Census county file, if it has been built."""
    path = DATA_DIR / COUNTY_NAMES_FILE
    if not path.exists():
        return {}
    with open(path, encoding="utf-8") as f:
        return {feature["properties"]["geoid"]: feature["properties"]["name"]
                for feature in json.load(f).get("features", [])}


def climate_divisions(today):
    """
    {county code: NOAA climate division code such as "2304"} for Missouri,
    from NOAA's county list, kept in pipeline/cache/ for a year. Empty (and
    climate_division left null) if NOAA cannot be reached and no copy is kept.
    """
    def download():
        """
        Read NOAA's county-to-climate-division list and keep Missouri's counties: {county code:
        division code}.
        """
        text = fetch_bytes(CLIMATE_DIVISIONS_URL, tries=2, wait_seconds=5).decode("utf-8", "replace")
        divisions = {}
        for line in text.splitlines():
            # Lines read: county code, NOAA's own county code, division code.
            parts = line.split()
            if len(parts) == 3 and parts[0].startswith("29") and parts[2].startswith("23"):
                divisions[parts[0]] = parts[2]
        return divisions
    return cached_table("climate_divisions", today, CLIMATE_DIVISIONS_MAX_AGE_DAYS, download)


def state_statistics(today):
    """
    Missouri's percent of area in each drought level alone, one entry per
    weekly map for a little over two years, oldest first:
    [{"map_date", "none", "d0", ..., "d4"}, ...].
    """
    start = today - timedelta(weeks=STATE_WEEKS + 2)
    rows = fetch_json_polite(STATE_URL, {
        "aoi": "29",  # Missouri's state code (this service does not take "MO")
        "startdate": f"{start.month}/{start.day}/{start.year}",
        "enddate": f"{today.month}/{today.day}/{today.year}",
        "statisticsType": "2",  # 2 = percent of area in each level alone
    }, headers={"Accept": "application/json"})
    if not rows:
        raise RuntimeError("The Drought Monitor statistics for Missouri came back empty")
    weeks = {}
    for row in rows:
        weeks[row["mapDate"][:10]] = {"map_date": row["mapDate"][:10],
                                      **{key: row.get(key) for key in LEVELS}}
    return [weeks[day] for day in sorted(weeks)]


# ---------------------------------------------------------------------------
# Cutting the national map down to the Missouri area
# ---------------------------------------------------------------------------

def clip_and_simplify(geometry):
    """
    Keep only the parts of a Polygon or MultiPolygon inside CLIP_BOX, with
    outlines simplified to about 100 m and coordinates rounded to 5 decimals.
    Returns a list of polygons (each a list of rings), possibly empty.
    """
    if not geometry:
        return []
    if geometry["type"] == "Polygon":
        polygons = [geometry["coordinates"]]
    elif geometry["type"] == "MultiPolygon":
        polygons = geometry["coordinates"]
    else:
        return []

    kept = []
    for polygon in polygons:
        rings = []
        for index, ring in enumerate(polygon):
            ring = clip_ring_to_box(ring, CLIP_BOX)
            ring = simplify_ring(ring, SIMPLIFY_DEGREES)
            if len(ring) < 4:
                if index == 0:
                    break  # the outer edge is gone, so the whole polygon is
                continue   # a hole too small to matter
            rings.append([[round(x, 5), round(y, 5)] for x, y in ring])
        if rings:
            kept.append(rings)
    return kept


def clip_ring_to_box(ring, box):
    """
    Cut one closed outline to a rectangle (the Sutherland-Hodgman method:
    trim the outline against each of the box's four sides in turn). Where a
    shape leaves and re-enters the box, the cut outline runs along the box
    edge; that does not change which places are inside the shape.
    """
    west, south, east, north = box
    xs = [point[0] for point in ring]
    ys = [point[1] for point in ring]
    if max(xs) < west or min(xs) > east or max(ys) < south or min(ys) > north:
        return []  # entirely outside the box
    if min(xs) >= west and max(xs) <= east and min(ys) >= south and max(ys) <= north:
        return [tuple(point[:2]) for point in ring]  # entirely inside

    points = [tuple(point[:2]) for point in ring]
    if points[0] == points[-1]:
        points = points[:-1]
    sides = [
        (lambda p: p[0] >= west, lambda a, b: _cross_x(a, b, west)),
        (lambda p: p[0] <= east, lambda a, b: _cross_x(a, b, east)),
        (lambda p: p[1] >= south, lambda a, b: _cross_y(a, b, south)),
        (lambda p: p[1] <= north, lambda a, b: _cross_y(a, b, north)),
    ]
    for inside, crossing in sides:
        if not points:
            return []
        trimmed = []
        previous = points[-1]
        for current in points:
            if inside(current):
                if not inside(previous):
                    trimmed.append(crossing(previous, current))
                trimmed.append(current)
            elif inside(previous):
                trimmed.append(crossing(previous, current))
            previous = current
        points = trimmed
    if len(points) < 3:
        return []
    return points + [points[0]]


def _cross_x(a, b, x):
    """Where the line from a to b crosses the vertical line at x."""
    t = (x - a[0]) / (b[0] - a[0])
    return (x, a[1] + t * (b[1] - a[1]))


def _cross_y(a, b, y):
    """Where the line from a to b crosses the horizontal line at y."""
    t = (y - a[1]) / (b[1] - a[1])
    return (a[0] + t * (b[0] - a[0]), y)


def simplify_ring(ring, tolerance):
    """
    Drop outline points that are closer than `tolerance` to the straight line
    between their neighbours (the Douglas-Peucker method), keeping the shape
    within about that distance of the original.
    """
    if len(ring) < 5:
        return ring
    keep = [False] * len(ring)
    keep[0] = keep[-1] = True
    # A closed outline starts and ends at the same point, so first split it
    # at the point farthest from the start; each half then has two distinct
    # ends. The halves are worked through one stretch at a time (no
    # recursion, so very long outlines are fine).
    start = ring[0]
    far = max(range(1, len(ring) - 1),
              key=lambda i: (ring[i][0] - start[0]) ** 2 + (ring[i][1] - start[1]) ** 2)
    keep[far] = True
    stretches = [(0, far), (far, len(ring) - 1)]
    while stretches:
        first, last = stretches.pop()
        if last - first < 2:
            continue
        a, b = ring[first], ring[last]
        farthest, distance = None, tolerance
        for i in range(first + 1, last):
            d = _distance_to_line(ring[i], a, b)
            if d > distance:
                farthest, distance = i, d
        if farthest is not None:
            keep[farthest] = True
            stretches.append((first, farthest))
            stretches.append((farthest, last))
    return [point for point, kept in zip(ring, keep) if kept]


def _distance_to_line(p, a, b):
    """Distance from point p to the straight line segment from a to b."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    if dx == 0 and dy == 0:
        return ((p[0] - a[0]) ** 2 + (p[1] - a[1]) ** 2) ** 0.5
    t = max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)))
    x, y = a[0] + t * dx, a[1] + t * dy
    return ((p[0] - x) ** 2 + (p[1] - y) ** 2) ** 0.5
