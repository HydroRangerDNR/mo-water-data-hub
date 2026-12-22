"""
Source: the Missouri state line from the U.S. Census Bureau (TIGERweb).

What it is used for:
  - drawing the state outline on the statewide map;
  - deciding which streamgages, observation wells and lakes are inside
    Missouri (the in_missouri field), so that statewide headlines count
    Missouri records only while the maps can still show sites just over
    the line;
  - deciding which rivers are close enough to Missouri to draw (rivers.py).

What is saved: site/data/missouri_outline.geojson, one feature (the state,
a Polygon or MultiPolygon) with one property, name ("Missouri").

How it is fetched: one plain web request to the Census Bureau's public map
service (the "States" layer, current vintage), simplified to about 100 m.
No key or account is needed. The state line almost never changes, so it is
downloaded again once a year.
"""

from pipeline.common import fetch_json, write_geojson

SOURCE = {
    "name": "States (TIGERweb, current vintage): Missouri state line",
    "publisher": "U.S. Census Bureau",
    "url": "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/0",
}

OUTPUT_FILE = "missouri_outline.geojson"
CHECK_FILE = OUTPUT_FILE

# The state line rarely changes; download it again once a year.
REFRESH_DAYS = 365

# Missouri's state code in Census data is 29.
MISSOURI_STATE_CODE = "29"

# Simplify the outline to about 100 m (0.001 degree), the finer end of the
# data contract's 100 to 200 m. The finer line matters along the Mississippi
# and Missouri rivers, where gages on the Missouri bank sit a few hundred
# meters from the state line.
SIMPLIFY_DEGREES = "0.001"


def build():
    """Download the Missouri state line and save it to site/data/. Returns a summary."""
    print("Missouri outline: downloading the state line")
    data = fetch_json(
        SOURCE["url"] + "/query",
        {
            "where": f"STATE='{MISSOURI_STATE_CODE}'",
            "outFields": "NAME",
            "returnGeometry": "true",
            "outSR": "4326",                         # latitude and longitude
            "maxAllowableOffset": SIMPLIFY_DEGREES,  # simplify to about 100 m
            "geometryPrecision": "5",                # 5 decimal places, about 1 m
            "f": "geojson",
        },
    )

    found = data.get("features") or []
    # Exactly one state must come back, with an area shape. Anything else
    # means the service changed, so stop rather than save a wrong outline.
    if len(found) != 1:
        raise RuntimeError(f"Expected 1 state from TIGERweb, received {len(found)}")
    geometry = found[0].get("geometry") or {}
    if geometry.get("type") not in ("Polygon", "MultiPolygon"):
        raise RuntimeError(f"The Missouri outline came back as {geometry.get('type')}, not a polygon")

    feature = {"type": "Feature", "properties": {"name": "Missouri"}, "geometry": geometry}
    path = write_geojson(OUTPUT_FILE, [feature], SOURCE)
    points = count_points(geometry)
    print(f"Missouri outline: saved the state line ({points:,} outline points) to {path.name}")
    return {"file": OUTPUT_FILE, "records": 1, **SOURCE}


def count_points(geometry):
    """How many outline points a Polygon or MultiPolygon has (for the log)."""
    polygons = [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]
    return sum(len(ring) for polygon in polygons for ring in polygon)
