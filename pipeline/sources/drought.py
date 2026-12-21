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

The map is dated each Tuesday and released on Thursday. Both files carry
that map date as data_date, and both come from the same week's map.
No key or account is needed.
"""

import time
from datetime import timedelta

from pipeline.common import write_geojson, write_json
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

MAP_FILE = "drought.geojson"
COUNTY_FILE = "drought_by_county.json"
# Written last, so its date shows that both files were refreshed.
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
    county_path = write_json(COUNTY_FILE, counties, SOURCE, record_count=len(counties))
    add_data_date(county_path, map_date)

    print(f"Drought: saved {len(features)} drought levels to {map_path.name} and "
          f"{len(counties)} counties to {county_path.name} (map date {map_date}); "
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
