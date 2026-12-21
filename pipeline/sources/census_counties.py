"""
Source: Missouri county boundaries from the U.S. Census Bureau (TIGERweb).

What it is used for: naming the county a site is in, and drawing county
outlines on the map. Missouri has 114 counties plus the independent City of
St. Louis, so the file should always hold 115 areas.

How it is fetched: a plain web request to the Census Bureau's public map
service. No key or account is needed.
"""

from pipeline.common import fetch_json, write_geojson

SOURCE = {
    "name": "Counties (TIGERweb, current vintage)",
    "publisher": "U.S. Census Bureau",
    "url": "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/1",
}

OUTPUT_FILE = "missouri_counties.geojson"
CHECK_FILE = OUTPUT_FILE

# County lines rarely change; download them again every 30 days.
REFRESH_DAYS = 30

# Missouri's state code in Census data is 29.
MISSOURI_STATE_CODE = "29"


def build():
    """Download Missouri counties and save them to site/data/. Returns a summary."""
    print("Census counties: downloading")
    data = fetch_json(
        SOURCE["url"] + "/query",
        {
            "where": f"STATE='{MISSOURI_STATE_CODE}'",
            # Only the fields the site needs: the 5-digit county code and name.
            "outFields": "GEOID,NAME",
            "returnGeometry": "true",
            "outSR": "4326",                # latitude and longitude
            "maxAllowableOffset": "0.002",  # simplify outlines to about 200 m
            "geometryPrecision": "5",       # 5 decimal places, about 1 m
            "f": "geojson",
        },
    )

    # Keep each county's shape and only the two fields we asked for.
    features = []
    for feature in data.get("features", []):
        props = feature.get("properties", {})
        features.append({
            "type": "Feature",
            "properties": {"geoid": props.get("GEOID"), "name": props.get("NAME")},
            "geometry": feature.get("geometry"),
        })
    features.sort(key=lambda f: f["properties"]["name"] or "")

    path = write_geojson(OUTPUT_FILE, features, SOURCE)
    print(f"Census counties: saved {len(features)} counties to {path.name}")
    return {"file": OUTPUT_FILE, "records": len(features), **SOURCE}
