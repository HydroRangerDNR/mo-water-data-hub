"""
Source: watershed boundaries from the U.S. Geological Survey (USGS)
Watershed Boundary Dataset.

What the data is: outlines of the land areas that drain to a common stream.
Two sizes are kept:
  - 8-digit subbasins (HUC8), a few hundred to a few thousand square miles each.
  - 12-digit subwatersheds (HUC12), usually 15 to 60 square miles each.
"HUC" means hydrologic unit code. The first 8 digits of a 12-digit code are
the subbasin it sits in, so the two files fit together.

What the site uses it for: naming the watershed a location is in, and drawing
watershed outlines on the map.

Where it comes from: a plain web request to the USGS National Map public map
service. Every unit the USGS lists as touching Missouri is kept, including
units that cross into a neighboring state. No key or account is needed.
"""

import json
from datetime import datetime, timezone

from pipeline.common import fetch_arcgis_layer, fetch_json, write_geojson

SERVICE_URL = "https://hydro.nationalmap.gov/arcgis/rest/services/wbd/MapServer"
HUC8_LAYER_URL = SERVICE_URL + "/4"    # layer 4: 8-digit subbasins
HUC12_LAYER_URL = SERVICE_URL + "/6"   # layer 6: 12-digit subwatersheds

SOURCE = {
    "name": "Watershed Boundary Dataset (8-digit and 12-digit units)",
    "publisher": "U.S. Geological Survey",
    "url": SERVICE_URL,
}

HUC8_FILE = "watersheds_huc8.geojson"
HUC12_FILE = "watersheds_huc12.geojson"
CHECK_FILE = HUC12_FILE

# Watershed lines change rarely (a few corrections a year); refresh every 90 days.
REFRESH_DAYS = 90

# The USGS lists the states each unit touches in a "states" field, such as
# "IA,MO". Keep every unit whose list includes Missouri.
TOUCHES_MISSOURI = "states LIKE '%MO%'"

# Simplify outlines so the files stay small enough for a web browser.
# 0.001 degree is about 100 m and 0.0015 degree about 150 m in Missouri.
# The smaller units use the coarser setting because there are 30 times more.
HUC8_SIMPLIFY_DEGREES = "0.001"
HUC12_SIMPLIFY_DEGREES = "0.0015"

SQUARE_MILES_PER_SQUARE_KILOMETER = 0.386102


def build():
    """Download Missouri watersheds and save both files to site/data/."""
    print("Watersheds: downloading 8-digit subbasins")
    huc8_features = download_units(HUC8_LAYER_URL, "huc8,name,areasqkm,loaddate",
                                   HUC8_SIMPLIFY_DEGREES)
    subbasins = []
    for feature in huc8_features:
        props = feature.get("properties", {})
        area_sqkm = props.get("areasqkm")
        subbasins.append({
            "type": "Feature",
            "properties": {
                "huc8": props.get("huc8"),
                "name": props.get("name"),
                # The USGS gives area in square kilometers; the site uses square miles.
                "area_sqmi": (round(area_sqkm * SQUARE_MILES_PER_SQUARE_KILOMETER, 1)
                              if area_sqkm is not None else None),
            },
            "geometry": feature.get("geometry"),
        })
    subbasins.sort(key=lambda f: f["properties"]["huc8"] or "")
    huc8_source = {**SOURCE, "name": "Watershed Boundary Dataset, 8-digit subbasins (HUC8)",
                   "url": HUC8_LAYER_URL}
    path = write_geojson(HUC8_FILE, subbasins, huc8_source)
    add_data_date(path, latest_load_date(huc8_features))
    print(f"Watersheds: saved {len(subbasins)} subbasins to {path.name}")

    print("Watersheds: downloading 12-digit subwatersheds")
    huc12_features = download_units(HUC12_LAYER_URL, "huc12,name,loaddate",
                                    HUC12_SIMPLIFY_DEGREES)
    subwatersheds = []
    for feature in huc12_features:
        props = feature.get("properties", {})
        huc12 = props.get("huc12")
        subwatersheds.append({
            "type": "Feature",
            "properties": {
                "huc12": huc12,
                "name": props.get("name"),
                # The first 8 digits name the subbasin this unit sits in.
                "huc8": huc12[:8] if huc12 else None,
            },
            "geometry": feature.get("geometry"),
        })
    subwatersheds.sort(key=lambda f: f["properties"]["huc12"] or "")
    huc12_source = {**SOURCE, "name": "Watershed Boundary Dataset, 12-digit subwatersheds (HUC12)",
                    "url": HUC12_LAYER_URL}
    path = write_geojson(HUC12_FILE, subwatersheds, huc12_source)
    add_data_date(path, latest_load_date(huc12_features))
    print(f"Watersheds: saved {len(subwatersheds)} subwatersheds to {path.name}")

    return {"file": CHECK_FILE, "records": len(subwatersheds), **SOURCE}


def download_units(layer_url, fields, simplify_degrees):
    """
    Download every unit touching Missouri from one map layer.

    The map service hands out records a page at a time. It can quietly send a
    short page when the shapes are large, which would look like the end of the
    data, so the total is checked against the count the service reports.
    """
    expected = fetch_json(layer_url + "/query", {
        "where": TOUCHES_MISSOURI, "returnCountOnly": "true", "f": "json",
    })
    if "count" not in expected:
        raise RuntimeError(f"Map service did not report a count: {expected}")
    features = fetch_arcgis_layer(
        layer_url,
        where=TOUCHES_MISSOURI,
        out_fields=fields,
        page_size=500,
        extra_params={
            "maxAllowableOffset": simplify_degrees,  # simplify outlines
            "geometryPrecision": "5",                # 5 decimal places, about 1 m
        },
    )
    if len(features) != expected["count"]:
        raise RuntimeError(
            f"Expected {expected['count']} units from {layer_url} but received {len(features)}"
        )
    return features


def latest_load_date(features):
    """
    The most recent date the USGS loaded any of these units, as YYYY-MM-DD.
    The service gives dates as milliseconds since 1 January 1970.
    """
    dates = [f["properties"].get("loaddate") for f in features]
    dates = [d for d in dates if d]
    if not dates:
        return None
    return datetime.fromtimestamp(max(dates) / 1000, tz=timezone.utc).strftime("%Y-%m-%d")


def add_data_date(path, data_date):
    """
    Add the date the data describe to a saved file's metadata block.
    (The shared writer records when the data was downloaded; this adds the
    source's own date next to it.)
    """
    with open(path, encoding="utf-8") as f:
        document = json.load(f)
    document["metadata"]["data_date"] = data_date
    with open(path, "w", encoding="utf-8") as f:
        json.dump(document, f, separators=(",", ":"))
