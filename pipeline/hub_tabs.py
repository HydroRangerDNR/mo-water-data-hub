"""
Shared pieces for the hub's data tabs (Streamflow, Groundwater, Drought and
the others), used by streamgages.py, obs_wells.py and drought.py:

  1. Lookbacks. Each tab shows a value for "today" and for 1 week, 1 month,
     3 months, 6 months and 1 year earlier (7, 30, 91, 182 and 365 days
     back), as docs/DATA_CONTRACT.md sets out. A lookback is the reading
     nearest the target date if there is one within 3 days of it; otherwise
     it is left empty (null) rather than guessed. (Streamgages ask for
     lb_today on the day itself only; see lookback_values.)
  2. History files. site/data/history/<kind>/<id>.json holds one value per
     day for the last 400 days, for the charts on the tabs.
  3. River basin and watershed labels for a point: the 8-digit watershed
     (huc8) and the river basin it belongs to, written as name and 4-digit
     code, for example "Gasconade-Osage (1029)".
  4. Small look-up tables (names for codes) kept in pipeline/cache/ so they
     are downloaded only every few months.
  5. Dates in sentences: headlines write a date as "Dec 21, 2026", the way
     the site shows dates, never as 2026-12-21.
  6. Inside Missouri: whether a point is inside the Missouri state line
     (in_missouri on gages, wells and lakes), and how far outside it is.

Python's built-in standard library only; nothing extra to install.
"""

import json
from pathlib import Path
from datetime import date, timedelta

from pipeline.common import DATA_DIR, now_utc_text
from pipeline.source_tools import fetch_json_polite
from pipeline.usgs_water_data import CACHE_DIR

# Reference copies of the look-up tables, kept in the repository (see its README).
REFERENCE_DIR = Path(__file__).resolve().parent / "reference"

# The shared plain-Python point-in-shape test from the site's analysis code
# (pipeline.common, imported above, makes the analysis folder importable).
from analysis.geo import features_containing, locate_on_line  # noqa: E402

# ---------------------------------------------------------------------------
# 1. Lookbacks
# ---------------------------------------------------------------------------

# (name used in the field "lb_<name>", days back from "today")
LOOKBACKS = (("today", 0), ("1wk", 7), ("1mo", 30), ("3mo", 91), ("6mo", 182), ("1yr", 365))

# A reading this many days either side of a lookback date still counts.
LOOKBACK_SLACK_DAYS = 3

LOOKBACK_FIELDS = tuple("lb_" + name for name, _ in LOOKBACKS)


def reading_near(values, target_day, slack_days=LOOKBACK_SLACK_DAYS):
    """
    The value on target_day or, if there is none, on the nearest day within
    slack_days of it. When two days are equally near, the later one is used
    (it is closer to the present). None if no reading is close enough.

    values: {date: value}
    """
    for gap in range(slack_days + 1):
        for day in (target_day + timedelta(days=gap), target_day - timedelta(days=gap)):
            if day in values:
                return values[day]
    return None


def lookback_values(values, today, tidy, exact_today=False):
    """
    {"lb_today": ..., "lb_1wk": ..., ..., "lb_1yr": ...} from a {date: value}
    record. today is the day the lookbacks count back from; tidy rounds a
    value for publishing (for example to 2 decimals).

    exact_today=True makes lb_today the value on today itself or nothing,
    without the 3 days of slack. Streamgages use it: their lb_today must be
    the daily mean of the file's data date, the same value the history chart
    shows for that day, never an older day's mean standing in for it.
    """
    found = {}
    for name, days_back in LOOKBACKS:
        slack = 0 if (exact_today and days_back == 0) else LOOKBACK_SLACK_DAYS
        value = reading_near(values, today - timedelta(days=days_back), slack)
        found["lb_" + name] = None if value is None else tidy(value)
    return found


def empty_lookbacks():
    """All six lookback fields, empty. Filled in once the data date is known."""
    return {field: None for field in LOOKBACK_FIELDS}


# ---------------------------------------------------------------------------
# 2. History files
# ---------------------------------------------------------------------------

HISTORY_DAYS = 400
HISTORY_DIR = DATA_DIR / "history"


def write_history_files(kind, series_by_id, labels, source, unit, today):
    """
    Save site/data/history/<kind>/<id>.json for each id in series_by_id,
    holding its daily values for the last 400 days before today, oldest
    first, as [YYYY-MM-DD, value] pairs. Files for ids no longer listed are
    removed, so nothing out of date is left behind.

    series_by_id: {id: {date: value}}, values already rounded for publishing
    labels:       {id: one line saying what the values are}
    source:       the source's name, publisher and web address
    unit:         "ft", "cfs" and so on
    Returns (number of files written, their total size in bytes).
    """
    folder = HISTORY_DIR / kind
    folder.mkdir(parents=True, exist_ok=True)
    first_day = today - timedelta(days=HISTORY_DAYS)
    retrieved = now_utc_text()

    written = set()
    total_bytes = 0
    for item_id in sorted(series_by_id):
        series = [[day.isoformat(), value]
                  for day, value in sorted(series_by_id[item_id].items())
                  if first_day <= day < today and value is not None]
        if not series:
            continue
        document = {
            "metadata": {
                "source": source["name"],
                "publisher": source["publisher"],
                "source_url": source["url"],
                "retrieved_utc": retrieved,
                "record_count": len(series),
                "data_date": series[-1][0],
                "unit": unit,
                "label": labels.get(item_id),
            },
            "series": series,
        }
        path = folder / f"{item_id}.json"
        with open(path, "w", encoding="utf-8") as f:
            json.dump(document, f, separators=(",", ":"))
        written.add(path.name)
        total_bytes += path.stat().st_size

    for old in folder.glob("*.json"):
        if old.name not in written:
            old.unlink()
    return len(written), total_bytes


# ---------------------------------------------------------------------------
# 3. River basin and watershed of a point
# ---------------------------------------------------------------------------

# USGS Watershed Boundary Dataset, layer 2: the 4-digit "subregions", which
# the hub calls river basins (for example 1029, Gasconade-Osage).
RIVER_BASIN_LAYER = "https://hydro.nationalmap.gov/arcgis/rest/services/wbd/MapServer/2"
WATERSHED_FILE = "watersheds_huc8.geojson"

# River basin names almost never change; look them up again twice a year.
RIVER_BASIN_NAMES_MAX_AGE_DAYS = 180


def load_watersheds(today):
    """
    What watershed_labels needs: the 8-digit watershed outlines saved by
    watersheds.py (site/data/watersheds_huc8.geojson, the watersheds that
    touch Missouri) and the river basin names.
    """
    path = DATA_DIR / WATERSHED_FILE
    outlines = []
    if path.exists():
        with open(path, encoding="utf-8") as f:
            outlines = json.load(f).get("features", [])
    else:
        print(f"  {WATERSHED_FILE} not built yet; watersheds come from USGS site records only")
    basin_names = cached_table("river_basin_names", today, RIVER_BASIN_NAMES_MAX_AGE_DAYS,
                               download_river_basin_names)
    return {"outlines": outlines, "basin_names": basin_names}


def download_river_basin_names():
    """{4-digit code: name} for every river basin in the country (about 245; one request)."""
    reply = fetch_json_polite(RIVER_BASIN_LAYER + "/query", {
        "where": "1=1",
        "outFields": "huc4,name",
        "returnGeometry": "false",
        "f": "json",
    }, timeout=60, tries=2, wait_seconds=5)
    return {f["attributes"]["huc4"]: f["attributes"]["name"]
            for f in (reply or {}).get("features", [])
            if f.get("attributes", {}).get("huc4")}


def watershed_labels(lon, lat, watersheds, site_huc=None):
    """
    {"river_basin": "Gasconade-Osage (1029)", "huc8": "10290109"} for a point.

    The 8-digit watershed is the outline in watersheds_huc8.geojson that
    contains the point. That file holds only the watersheds touching
    Missouri, so for a point farther out the watershed code USGS records for
    the site (site_huc, 8 or 12 digits) is used instead; where both exist
    they agree for about 98% of sites. The river basin is named from the
    first 4 digits of the watershed code. Either value is None if unknown.
    """
    huc8 = None
    found = features_containing(lon, lat, watersheds["outlines"])
    if found:
        huc8 = found[0]["properties"].get("huc8")
    elif site_huc and len(str(site_huc)) >= 8 and str(site_huc)[:8].isdigit():
        huc8 = str(site_huc)[:8]
    basin = None
    if huc8:
        name = watersheds["basin_names"].get(huc8[:4])
        basin = f"{name} ({huc8[:4]})" if name else None
    return {"river_basin": basin, "huc8": huc8}


# ---------------------------------------------------------------------------
# 4. Small look-up tables kept between runs
# ---------------------------------------------------------------------------

def cached_table(name, today, max_age_days, download):
    """
    A small look-up table (such as names for codes), kept in
    pipeline/cache/<name>.json and downloaded again after max_age_days.

    download: a function that returns the table as a dictionary.
    If the download fails, the saved copy is used however old it is; if
    there is none, an empty table is returned, so the fields it would fill
    are left empty (null) rather than stopping the night's run.
    """
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    path = CACHE_DIR / f"{name}.json"
    saved = None
    if path.exists():
        try:
            with open(path, encoding="utf-8") as f:
                saved = json.load(f)
        except (OSError, ValueError):
            saved = None
    if saved and saved.get("fetched", "") >= (today - timedelta(days=max_age_days)).isoformat():
        return saved.get("table", {})

    try:
        table = download()
        if not table:
            raise RuntimeError("the reply was empty")
    except (RuntimeError, ValueError, KeyError, TypeError) as error:
        if saved:
            print(f"  {name}: download failed ({error}); using the saved copy")
            return saved.get("table", {})
        # No saved copy on this computer yet: use the reference copy kept in
        # the repository (pipeline/reference/), if there is one.
        reference = REFERENCE_DIR / f"{name}.json"
        if reference.exists():
            with open(reference, encoding="utf-8") as f:
                kept = json.load(f)
            print(f"  {name}: download failed ({error}); using the reference copy of {kept.get('fetched')}")
            return kept.get("table", {})
        print(f"  {name}: download failed ({error}); left empty this run")
        return {}

    with open(path, "w", encoding="utf-8") as f:
        json.dump({"fetched": today.isoformat(), "table": table}, f, separators=(",", ":"))
    return table


# ---------------------------------------------------------------------------
# 5. Dates in sentences
# ---------------------------------------------------------------------------

# Written out rather than taken from the computer's language settings, so
# the text is the same on every computer that runs the pipeline.
MONTH_ABBREVIATIONS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun",
                       "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def sentence_date(day):
    """
    A date written the way the site shows dates, "Dec 21, 2026", for use
    inside a headline or other sentence. day is a date or a YYYY-MM-DD text.
    The data fields themselves stay YYYY-MM-DD; only sentences use this.
    """
    if isinstance(day, str):
        day = date.fromisoformat(day[:10])
    return f"{MONTH_ABBREVIATIONS[day.month - 1]} {day.day}, {day.year}"


# ---------------------------------------------------------------------------
# 6. Inside Missouri
# ---------------------------------------------------------------------------

# The state outline (saved by missouri_outline.py) and the county outlines
# (saved by census_counties.py).
MISSOURI_OUTLINE_FILE = "missouri_outline.geojson"
MISSOURI_COUNTIES_FILE = "missouri_counties.geojson"


def load_missouri_shapes():
    """
    The shapes that decide whether a place is in Missouri, for
    is_in_missouri: the state outline and the 115 county outlines (114
    counties and the independent City of St. Louis).

    Both are simplified for the web (about 100 m for the state outline,
    about 200 m for the counties), so right on the state line they can
    disagree by a few hundred feet. A point inside either one counts as in
    Missouri, which keeps sites on the Missouri bank of a border river from
    falling out through a gap in one of the two outlines.

    Stops the run if neither file has been built: guessing would put wrong
    "in Missouri" answers on the map.
    """
    shapes = []
    for filename in (MISSOURI_OUTLINE_FILE, MISSOURI_COUNTIES_FILE):
        path = DATA_DIR / filename
        if path.exists():
            with open(path, encoding="utf-8") as f:
                shapes.extend(json.load(f).get("features", []))
        else:
            print(f"  {filename} not built yet; Missouri is judged from the other outline")
    if not shapes:
        raise RuntimeError(f"Neither {MISSOURI_OUTLINE_FILE} nor {MISSOURI_COUNTIES_FILE} "
                           f"has been built, so in_missouri cannot be worked out")
    return shapes


def is_in_missouri(lon, lat, shapes):
    """
    True if the point is inside the Missouri state line: inside the state
    outline or inside one of the county outlines (shapes, from
    load_missouri_shapes).

    This test is the rule for in_missouri, even where USGS records a state
    for a site. In December 2026 the two agreed for every gage and well
    except two Kansas gages that sit within about 50 m of the state line,
    closer than the simplified outlines can tell apart.
    """
    return bool(features_containing(lon, lat, shapes))


# The county outlines kept for deciding which county a place is in (about 10 m).
DETAILED_COUNTIES_FILE = "missouri_counties_detailed.geojson"
# A place this close to the county USGS records for it stays there: many
# gages stand on a river that is the county line.
COUNTY_LINE_MILES = 0.1


def load_county_outlines():
    """The detailed county outlines; an empty list if they have not been built yet."""
    try:
        with open(DATA_DIR / DETAILED_COUNTIES_FILE, encoding="utf-8") as f:
            return json.load(f)["features"]
    except (OSError, ValueError, KeyError):
        return []


def county_where_it_stands(lon, lat, county, outlines):
    """
    The county of a place in Missouri: the one USGS records ("St. Louis
    County, MO", from county_label), unless the place is over COUNTY_LINE_MILES
    outside it and inside another. USGS files three River Des Peres gages in
    the City of St. Louis under St. Louis County. outlines: load_county_outlines().
    """
    def label(outline):
        """An outline's name as USGS writes it: "St. Louis city" is "St. Louis City, MO"."""
        return outline["properties"]["name"].replace(" city", " City") + ", MO"

    recorded = [outline for outline in outlines if label(outline) == county]
    found = features_containing(lon, lat, outlines)
    if not found or not recorded or miles_outside_missouri(lon, lat, recorded) <= COUNTY_LINE_MILES:
        return county
    return label(found[0])


def outline_rings(outline_features):
    """Every ring (closed line) of the state outline, for miles_outside_missouri."""
    rings = []
    for feature in outline_features:
        geometry = feature.get("geometry") or {}
        if geometry.get("type") == "Polygon":
            rings.extend(geometry["coordinates"])
        elif geometry.get("type") == "MultiPolygon":
            for polygon in geometry["coordinates"]:
                rings.extend(polygon)
    return rings


def miles_outside_missouri(lon, lat, outline_features):
    """
    How far a point is outside the Missouri state line, in miles, measured
    to the nearest point of the state outline; 0 for a point inside.
    outline_features: the features of missouri_outline.geojson. (With the
    outline of one county instead: how far outside that county.)
    """
    if features_containing(lon, lat, outline_features):
        return 0.0
    return min(locate_on_line(lat, lon, ring)[1] for ring in outline_rings(outline_features))
