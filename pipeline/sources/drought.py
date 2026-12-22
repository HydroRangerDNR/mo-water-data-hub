"""
Source: the U.S. Drought Monitor, the weekly national drought map made by
the National Drought Mitigation Center (University of Nebraska-Lincoln) with
USDA and NOAA.

What it is used for: the site report's "Available water" section says
whether a site is in drought, and how much of its county is.

It writes two files:
  - drought.geojson: the current map's drought areas over Missouri and about
    30 miles past the state line. Each area has "dm", the drought level:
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
  - dm_class and dm_label: the county's main drought category, the level
    with the largest share of the county among D0 to D4, with ties going
    to the worse level; -1 ("None") when no part of the county is D0 or
    worse. The share with no drought is left out of this choice, so a
    county 92% clear and 8% D0 has D0 as its main category.
  - change_4wk and change_12wk: how many percentage points d1_d4_pct has
    changed since the maps 4 and 12 weeks earlier (positive = more drought),
    rounded to 1 decimal (a change that rounds to zero is 0.0, never -0.0),
    and trend_4wk: "Worse" or "Better" when the 4-week change is more than
    half a point, otherwise "No change".
  - headline: one plain sentence, for example "Cass County: main drought
    category (D0 to D4) is D0 Abnormally dry, covering 8.0% of the county;
    92.0% has no drought or abnormal dryness (Drought Monitor map of Dec
    15, 2026)." Dates in sentences are written that way; the date fields
    stay YYYY-MM-DD.
and a third file, drought_state.json, lists Missouri's weekly percent of
area in each level alone, for the last 104 weekly maps (two years).

The map is dated each Tuesday and released on Thursday. All three files
carry that map date as data_date, and all come from the same week's map.
No key or account is needed.
"""

import json
import time
from datetime import date, timedelta

from pipeline.common import DATA_DIR, fetch_bytes, write_geojson, write_json
from pipeline.hub_tabs import cached_table, sentence_date
from pipeline.source_tools import add_data_date, central_today, fetch_json_polite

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

# A 4-week change in d1_d4_pct of more than this many percentage points
# counts as "Worse" or "Better"; a smaller one as "No change".
TREND_POINTS = 0.5
# Changes are published to this many decimals (the Drought Monitor's shares
# have 2, but a tenth of a percentage point is as fine as the map means).
CHANGE_DECIMALS = 1

MAP_FILE = "drought.geojson"
COUNTY_FILE = "drought_by_county.json"
STATE_FILE = "drought_state.json"
COUNTY_NAMES_FILE = "missouri_counties.geojson"
# Written last, so its date shows that all three files were refreshed.
CHECK_FILE = COUNTY_FILE

# The map changes weekly, but is checked every night so a new week's map
# appears the night after it is released.
REFRESH_DAYS = 1

# Missouri plus about 30 miles past the state line, as west, south, east, north.
CLIP_BOX = (-96.3, 35.5, -88.6, 41.1)

# Simplify outlines to about 100 m (0.001 degree), as the data contract asks.
SIMPLIFY_DEGREES = 0.001


def build():
    """Download the latest Drought Monitor map and county statistics; save both files."""
    started = time.monotonic()
    today = central_today()
    print("Drought: downloading county statistics for Missouri")
    counties, map_date = county_statistics(today)
    print(f"  {len(counties)} counties for the map dated {map_date}")
    add_hub_fields(counties, map_date, today)
    weeks = state_statistics(today)
    if weeks[-1]["map_date"] != map_date:
        raise RuntimeError(f"Missouri's statistics end on {weeks[-1]['map_date']}, "
                           f"but the county statistics on {map_date}")
    print(f"  Missouri statistics for {len(weeks)} weeks, {weeks[0]['map_date']} to {map_date}")

    print(f"Drought: downloading the national map for {map_date}")
    national = fetch_json_polite(MAP_URL.format(yyyymmdd=map_date.replace("-", "")),
                                 timeout=300)
    if not national or not national.get("features"):
        raise RuntimeError(f"The Drought Monitor map for {map_date} is not available yet")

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


def county_statistics(today):
    """
    Percent of each Missouri county in each drought level, from the latest
    map. Returns ({county code: {...}}, map date as YYYY-MM-DD).
    """
    start = today - timedelta(days=28)  # about four weekly maps, to be safe
    rows = fetch_json_polite(SOURCE["url"], {
        "aoi": "MO",
        "startdate": f"{start.month}/{start.day}/{start.year}",
        "enddate": f"{today.month}/{today.day}/{today.year}",
        "statisticsType": "1",  # 1 = cumulative percent of area
    }, headers={"Accept": "application/json"})
    if not rows:
        raise RuntimeError("The Drought Monitor county statistics came back empty")

    latest = max(row["mapDate"] for row in rows)
    map_date = latest[:10]
    counties = {}
    for row in rows:
        if row["mapDate"] != latest:
            continue
        counties[row["fips"]] = {
            "none": row.get("none"),
            "d0": row.get("d0"),
            "d1": row.get("d1"),
            "d2": row.get("d2"),
            "d3": row.get("d3"),
            "d4": row.get("d4"),
            "map_date": map_date,
        }
    return dict(sorted(counties.items())), map_date


# ---------------------------------------------------------------------------
# The Drought tab: each level alone, main category, changes, climate division
# ---------------------------------------------------------------------------

def add_hub_fields(counties, map_date, today):
    """
    Add the Drought tab's fields (see the top of this file) to each county
    in counties, which holds the cumulative statistics of the map dated
    map_date.
    """
    weeks = categorical_county_statistics(today)
    if map_date not in weeks or len(weeks[map_date]) < len(counties):
        raise RuntimeError(f"The per-level county statistics for {map_date} are missing or incomplete")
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
        level = largest_level(shares)
        now = sum(shares[key] for key in ("d1", "d2", "d3", "d4"))
        change_4wk = change_since(now, d1_to_d4(four_weeks_back, fips))
        row.update({
            "county_name": name,
            "climate_division": (f"{CLIMATE_DIVISION_NAMES[division]} ({division[-1]})"
                                 if division in CLIMATE_DIVISION_NAMES else None),
            **{"cat_" + key: shares[key] for key in LEVELS},
            "d1_d4_pct": round(now, 2),
            "dm_class": level,
            "dm_label": DM_LABELS[level],
            "change_4wk": change_4wk,
            "change_12wk": change_since(now, d1_to_d4(twelve_weeks_back, fips)),
            "trend_4wk": trend_word(change_4wk),
            "headline": county_headline(name, level, shares, now, map_date),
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


def largest_level(shares):
    """
    The drought level (0 to 4 for D0 to D4) with the largest share of the
    county; on a tie the worse level wins. -1 when no part of the county is
    D0 or worse.
    """
    levels = [shares["d0"], shares["d1"], shares["d2"], shares["d3"], shares["d4"]]
    if max(levels) <= 0:
        return -1
    return max(range(5), key=lambda level: (levels[level], level))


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


def trend_word(change):
    """
    Worse, Better or No change from the 4-week change; None if unknown.
    Given the published (rounded) change, so the word always agrees with
    the number shown beside it.
    """
    if change is None:
        return None
    if change > TREND_POINTS:
        return "Worse"
    if change < -TREND_POINTS:
        return "Better"
    return "No change"


def county_headline(name, level, shares, d1_d4, map_date):
    """
    One plain sentence about a county's drought: its main drought category
    (D0 to D4) and that category's share, then how much is in moderate
    drought or worse (when any is) and how much has no drought at all.

    It says "main drought category (D0 to D4)" rather than "largest
    category" because the share with no drought is often larger: a county
    92% clear and 8% abnormally dry has D0 as its main category.

    shares: the percent of the county in each level alone ("none", "d0" ... "d4").
    """
    when = f"Drought Monitor map of {sentence_date(map_date)}"
    if level == -1:
        return f"{name}: no drought or abnormal dryness on the {when}."
    main_share = shares[LEVELS[level + 1]]  # LEVELS starts with "none", then d0 ... d4
    others = []
    if d1_d4 > 0:
        others.append(f"{d1_d4:.1f}% is in moderate drought or worse")
    others.append(f"{shares['none']:.1f}% has no drought or abnormal dryness")
    return (f"{name}: main drought category (D0 to D4) is {DM_LABELS[level]}, covering "
            f"{main_share:.1f}% of the county; {' and '.join(others)} ({when}).")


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
    weekly map for the last 104 maps, oldest first:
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
    return [weeks[day] for day in sorted(weeks)][-STATE_WEEKS:]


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
