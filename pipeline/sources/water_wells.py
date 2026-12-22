"""
Source: Missouri water well records from the Missouri Geological Survey
(Missouri Department of Natural Resources), public map service.

What it is used for: the site report lists the private and high-yield wells
near a site (how deep they are, how far down the water stands, how much
water they produce, and when they were drilled), so a visitor can see how
groundwater is already used around a place.

How it is fetched: plain web requests to the state's public map service,
2,000 records at a time (the most the service hands out per request). No
key or account is needed.

PRIVACY COMES FIRST. The public service also holds owner names, owner and
site addresses, business names and driller names. This script never asks
for those fields: it names the six fields it needs, one by one, and checks
that nothing else came back. It also handles public water supply wells
differently: their locations are never published. They are only counted
per county, in water_wells_public_by_county.json.

Locations are rounded to 3 decimal places (about 100 meters). Many records
are only located to the center of a survey section anyway, so more
precision would suggest an accuracy the records do not have.
"""

import json
from datetime import datetime, timedelta, timezone

from pipeline.common import DATA_DIR, fetch_arcgis_layer, fetch_json, write_grid_points, write_json

SOURCE = {
    "name": "Water well records (Missouri Geological Survey), public fields only",
    "publisher": "Missouri Department of Natural Resources, Missouri Geological Survey",
    "url": "https://gis.dnr.mo.gov/host/rest/services/geology/water_wells/MapServer/1",
}

GRID_FOLDER = "water_wells"
PUBLIC_COUNTS_FILE = "water_wells_public_by_county.json"
CHECK_FILE = "water_wells/index.json"

# New well records are added every week or so; download again every 7 days.
REFRESH_DAYS = 7

# The ONLY fields ever requested from the service. Never use "*" here:
# that would download owner names and addresses along with everything else.
REQUESTED_FIELDS = ["OBJECTID", "WELL_TYPE", "TOTAL_DPTH", "SWL", "WELL_YIELD", "DATE_COMPL"]

# Well types whose locations may be shown on the public map.
PUBLISHED_TYPES = ("Domestic", "High Yield", "Multi-Family")

# Wells of this type supply a public water system. Their locations are
# protected, so they are only counted per county.
PUBLIC_SUPPLY_TYPE = "Public"

# Columns in each grid square file, in order (lat and lon must come first).
FIELDS = ["lat", "lon", "type", "depth_ft", "water_level_ft", "yield_gpm", "year"]

# Number of decimal places kept in published coordinates (about 100 m).
COORDINATE_DECIMALS = 3

# The service hands out at most 2,000 records per request.
PAGE_SIZE = 2000

# Completion years outside this range are typing errors in the records.
EARLIEST_SENSIBLE_YEAR = 1850

# The area the site covers: a box around Missouri (at least about 28 miles
# past the state line everywhere), as west, south, east, north (longitude
# and latitude in degrees).
# A handful of records are placed far outside it, in another state; those
# are left off the map.
AREA_BOX = (-96.3, 35.5, -88.6, 41.1)


def positive_or_none(value, decimals=1):
    """
    Return a measurement, or None when it is missing.

    The records use 0 (and sometimes a negative number) when a depth, water
    level or yield was not reported, so those become None ("unknown")
    rather than a misleading 0.
    """
    if value is None:
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if number <= 0:
        return None
    number = round(number, decimals)
    # Whole numbers are written without ".0" to keep the files small.
    return int(number) if number == int(number) else number


def completion_year(epoch_milliseconds):
    """
    Turn the completion date into a year.

    The service gives dates as milliseconds since 1 January 1970 (negative
    for earlier dates). Returns None when the date is missing or impossible.
    """
    if epoch_milliseconds is None:
        return None
    try:
        when = datetime(1970, 1, 1, tzinfo=timezone.utc) + timedelta(milliseconds=epoch_milliseconds)
    except (TypeError, OverflowError):
        return None
    this_year = datetime.now(timezone.utc).year
    if when.year < EARLIEST_SENSIBLE_YEAR or when.year > this_year:
        return None
    return when.year


# ---------------------------------------------------------------------------
# Counting public supply wells by county (point in polygon, plain Python)
# ---------------------------------------------------------------------------

def load_counties():
    """
    Read the county outlines already saved by the census_counties source.

    Returns a list of (geoid, bounding box, list of polygons), where each
    polygon is a list of rings and each ring is a list of [lon, lat] points.
    """
    path = DATA_DIR / "missouri_counties.geojson"
    if not path.exists():
        raise RuntimeError("missouri_counties.geojson is missing; run the census_counties source first.")
    with open(path, encoding="utf-8") as f:
        collection = json.load(f)

    counties = []
    for feature in collection["features"]:
        geometry = feature["geometry"]
        if geometry["type"] == "Polygon":
            polygons = [geometry["coordinates"]]
        else:  # MultiPolygon
            polygons = geometry["coordinates"]
        lons = [point[0] for polygon in polygons for ring in polygon for point in ring]
        lats = [point[1] for polygon in polygons for ring in polygon for point in ring]
        box = (min(lons), min(lats), max(lons), max(lats))
        counties.append((feature["properties"]["geoid"], box, polygons))
    return counties


def point_in_ring(lon, lat, ring):
    """
    True if the point is inside the ring (the "ray casting" test).

    Imagine a line running east from the point: it crosses the edge of a
    shape an odd number of times only if the point is inside.
    """
    inside = False
    count = len(ring)
    j = count - 1
    for i in range(count):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if (yi > lat) != (yj > lat):
            crossing_lon = xi + (lat - yi) * (xj - xi) / (yj - yi)
            if lon < crossing_lon:
                inside = not inside
        j = i
    return inside


def point_in_polygons(lon, lat, polygons):
    """True if the point is inside any polygon (outer ring, and not in a hole)."""
    for polygon in polygons:
        if point_in_ring(lon, lat, polygon[0]):
            in_hole = any(point_in_ring(lon, lat, hole) for hole in polygon[1:])
            if not in_hole:
                return True
    return False


def nearest_county(lon, lat, counties, max_distance_degrees=0.05):
    """
    For a point just outside every outline (county outlines are simplified,
    so a well on a river bank at the state line can fall a few meters
    outside), find the county with the closest outline corner. Points
    farther than about 3 miles from any county are left uncounted.
    """
    best_geoid = None
    best_distance = max_distance_degrees ** 2
    for geoid, box, polygons in counties:
        # Skip counties whose box is clearly too far away.
        if (lon < box[0] - max_distance_degrees or lon > box[2] + max_distance_degrees
                or lat < box[1] - max_distance_degrees or lat > box[3] + max_distance_degrees):
            continue
        for polygon in polygons:
            for ring in polygon:
                for point in ring:
                    distance = (point[0] - lon) ** 2 + (point[1] - lat) ** 2
                    if distance < best_distance:
                        best_distance = distance
                        best_geoid = geoid
    return best_geoid


def county_for_point(lon, lat, counties):
    """The 5-digit county code holding a point, or None if none does."""
    for geoid, box, polygons in counties:
        # Quick check first: is the point inside the county's bounding box?
        if box[0] <= lon <= box[2] and box[1] <= lat <= box[3]:
            if point_in_polygons(lon, lat, polygons):
                return geoid
    return nearest_county(lon, lat, counties)


# ---------------------------------------------------------------------------
# Main build
# ---------------------------------------------------------------------------

def build():
    """Download well records and save the grid squares and county counts. Returns a summary."""
    print("Water wells: counting records on the service")
    expected = fetch_json(SOURCE["url"] + "/query", {
        "where": "1=1", "returnCountOnly": "true", "f": "json",
    })["count"]
    print(f"Water wells: the service holds {expected:,} records; downloading")

    features = fetch_arcgis_layer(
        SOURCE["url"],
        out_fields=",".join(REQUESTED_FIELDS),
        page_size=PAGE_SIZE,
        # 5 decimals from the server; rounded to 3 below before saving.
        extra_params={"geometryPrecision": "5"},
    )

    # Stop if paging went wrong and records are missing (allowing for a few
    # records added or removed on the service while the download ran).
    if len(features) < expected * 0.99:
        raise RuntimeError(f"Only {len(features):,} of {expected:,} well records downloaded.")

    counties = load_counties()
    # The requested fields, plus SHAPE: the service sometimes repeats the
    # location's own column name, which holds no personal information and
    # is never written out.
    allowed = set(REQUESTED_FIELDS) | {"SHAPE"}
    rows = []
    # Start every county at 0, so a county with no public supply well
    # records shows a true count of 0 rather than being missing.
    public_by_county = {geoid: 0 for geoid, _box, _polygons in counties}
    public_unplaced = 0
    no_location = 0
    outside_area = 0
    other_types = {}
    west, south, east, north = AREA_BOX

    for feature in features:
        props = feature.get("properties") or {}

        # Safety check: if the service ever sends fields we did not ask for,
        # stop rather than risk publishing them.
        extra = set(props) - allowed
        if extra:
            raise RuntimeError(f"The service returned fields that were not requested: {sorted(extra)}")

        geometry = feature.get("geometry") or {}
        coordinates = geometry.get("coordinates")
        if not coordinates:
            no_location += 1
            continue
        lon, lat = coordinates[0], coordinates[1]
        well_type = (props.get("WELL_TYPE") or "").strip()

        if well_type == PUBLIC_SUPPLY_TYPE:
            # Count only; the location is never written anywhere.
            geoid = county_for_point(lon, lat, counties)
            if geoid is None:
                public_unplaced += 1
            else:
                public_by_county[geoid] = public_by_county.get(geoid, 0) + 1
            continue

        if not (west <= lon <= east and south <= lat <= north):
            outside_area += 1
            continue

        if well_type not in PUBLISHED_TYPES:
            # An unexpected or blank type might be a public supply well, so
            # it is left off the map to be safe, and reported in the log.
            other_types[well_type or "(blank)"] = other_types.get(well_type or "(blank)", 0) + 1
            continue

        rows.append([
            round(lat, COORDINATE_DECIMALS),
            round(lon, COORDINATE_DECIMALS),
            well_type,
            positive_or_none(props.get("TOTAL_DPTH")),
            positive_or_none(props.get("SWL")),
            # A yield of 0 means "not reported" in these records.
            positive_or_none(props.get("WELL_YIELD"), decimals=0),
            completion_year(props.get("DATE_COMPL")),
        ])

    folder = write_grid_points(GRID_FOLDER, FIELDS, rows, SOURCE)
    public_total = sum(public_by_county.values())
    write_json(PUBLIC_COUNTS_FILE, dict(sorted(public_by_county.items())), SOURCE, public_total)

    print(f"Water wells: saved {len(rows):,} wells (Domestic, High Yield, Multi-Family) in {folder.name}/")
    counties_with_any = sum(1 for count in public_by_county.values() if count)
    print(f"Water wells: counted {public_total:,} public supply wells in "
          f"{counties_with_any} counties ({public_unplaced} could not be placed in a county)")
    if no_location:
        print(f"Water wells: {no_location:,} records had no location and were skipped")
    if outside_area:
        print(f"Water wells: {outside_area:,} records placed outside the area the site covers were skipped")
    if other_types:
        print(f"Water wells: left off the map because of an unexpected well type: {other_types}")
    return {"file": CHECK_FILE, "records": len(rows), **SOURCE}
