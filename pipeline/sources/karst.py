"""
Source: karst features mapped by the Missouri Geological Survey, part of the
Missouri Department of Natural Resources.

What the data is: much of southern Missouri is karst, limestone and dolomite
country where water dissolves the rock and moves quickly underground.
Three kinds of features are kept:
  - springs, where groundwater flows out at the surface;
  - sinkholes, low spots where surface water drains straight into the ground;
  - losing streams, stream stretches that lose a large share of their flow
    into the ground. Water that enters a sinkhole or losing stream can reach
    wells and springs within hours, with little natural filtering.

What the site uses it for: showing visitors the springs, sinkholes and losing
streams near a location, as signs that groundwater there is easily affected
by what happens on the surface.

How it is saved: springs and sinkholes (about 20,000 points) are split into
small grid-square files in site/data/karst/ so the browser downloads only the
squares it needs. Losing streams are saved as lines in losing_streams.geojson.

Where it comes from: plain web requests to the Missouri Department of Natural
Resources public map server. No key or account is needed.
"""

import json
from datetime import datetime, timezone

from pipeline.common import fetch_arcgis_layer, fetch_json, write_geojson, write_grid_points

MAP_SERVER_URL = "https://gis.dnr.mo.gov/host/rest/services"
SPRINGS_LAYER_URL = MAP_SERVER_URL + "/water/water_springs/MapServer/0"
SINKHOLES_LAYER_URL = MAP_SERVER_URL + "/geology/sinkholes/MapServer/1"
STREAMS_LAYER_URL = MAP_SERVER_URL + "/water/LosingGainingStreams/MapServer/0"

SOURCE = {
    "name": "Springs (water/water_springs) and sinkholes (geology/sinkholes)",
    "publisher": "Missouri Department of Natural Resources, Missouri Geological Survey",
    "url": MAP_SERVER_URL,
}
LOSING_STREAMS_SOURCE = {
    "name": "Losing streams (losing segments of the Losing and Gaining Streams map)",
    "publisher": "Missouri Department of Natural Resources, Missouri Geological Survey",
    "url": STREAMS_LAYER_URL,
}

GRID_FOLDER = "karst"
GRID_FIELDS = ["lat", "lon", "kind", "name"]
LOSING_STREAMS_FILE = "losing_streams.geojson"
CHECK_FILE = "karst/index.json"

# New springs and sinkholes are added a few times a year; refresh every 90 days.
REFRESH_DAYS = 90

# In the losing and gaining streams map, class 2 means "losing" and 1 "gaining"
# (from the publisher's description of the data).
LOSING_CLASS = 2

# A box around Missouri, in degrees (at least about 28 miles past the state
# line everywhere). The source covers Missouri only; the box is a guard
# against misplaced points.
BOX_WEST, BOX_SOUTH, BOX_EAST, BOX_NORTH = -96.3, 35.5, -88.6, 41.1

# Simplify stream lines to about 100 m (0.001 degree) to keep the file small.
STREAM_SIMPLIFY_DEGREES = "0.001"

# Many springs are listed only as "SPRING". That is not a name, so it is saved as null.
UNNAMED_SPRING_LABELS = {"", "SPRING", "UNNAMED SPRING"}


def build():
    """Download springs, sinkholes and losing streams and save them to site/data/."""
    rows = []
    edit_dates = []

    print("Karst: downloading springs")
    springs = download_layer(SPRINGS_LAYER_URL, "1=1", "NAMEPRIM,last_edited_date")
    for feature in springs:
        props = feature.get("properties", {})
        name = (props.get("NAMEPRIM") or "").strip()
        add_point(rows, feature, "spring", None if name.upper() in UNNAMED_SPRING_LABELS else name)
        edit_dates.append(props.get("last_edited_date"))

    print("Karst: downloading sinkholes")
    sinkholes = download_layer(SINKHOLES_LAYER_URL, "1=1", "last_edited_date")
    for feature in sinkholes:
        # Sinkholes have no names in the source.
        add_point(rows, feature, "sinkhole", None)
        edit_dates.append(feature.get("properties", {}).get("last_edited_date"))

    folder = write_grid_points(GRID_FOLDER, GRID_FIELDS, rows, SOURCE)
    add_data_date(folder / "index.json", latest_date(edit_dates))
    skipped = len(springs) + len(sinkholes) - len(rows)
    print(f"Karst: saved {len(rows):,} springs and sinkholes to {GRID_FOLDER}/ "
          f"({skipped} skipped for missing or out-of-area locations)")

    print("Karst: downloading losing streams")
    streams = download_layer(STREAMS_LAYER_URL, f"CLASS_={LOSING_CLASS}", "STR_NAME,EVENTDATE",
                             extra_params={
                                 "maxAllowableOffset": STREAM_SIMPLIFY_DEGREES,
                                 "geometryPrecision": "5",   # 5 decimals, about 1 m
                             })
    lines = []
    for feature in streams:
        props = feature.get("properties", {})
        lines.append({
            "type": "Feature",
            "properties": {"name": (props.get("STR_NAME") or "").strip() or None},
            "geometry": feature.get("geometry"),
        })
    path = write_geojson(LOSING_STREAMS_FILE, lines, LOSING_STREAMS_SOURCE)
    add_data_date(path, latest_date(f["properties"].get("EVENTDATE") for f in streams))
    print(f"Karst: saved {len(lines):,} losing stream segments to {path.name}")

    return {"file": CHECK_FILE, "records": len(rows), **SOURCE}


def download_layer(layer_url, where, fields, extra_params=None):
    """
    Download every matching record from one map layer.

    The map service hands out records a page at a time. A short page would
    look like the end of the data, so the total is checked against the count
    the service reports.
    """
    expected = fetch_json(layer_url + "/query", {
        "where": where, "returnCountOnly": "true", "f": "json",
    })
    if "count" not in expected:
        raise RuntimeError(f"Map service did not report a count: {expected}")
    features = fetch_arcgis_layer(layer_url, where=where, out_fields=fields,
                                  extra_params=extra_params or {})
    if len(features) != expected["count"]:
        raise RuntimeError(
            f"Expected {expected['count']} records from {layer_url} but received {len(features)}"
        )
    return features


def add_point(rows, feature, kind, name):
    """Add one spring or sinkhole as a grid row, if it has a location in the box."""
    geometry = feature.get("geometry") or {}
    coordinates = geometry.get("coordinates") or []
    # A few source records have no location at all; they can't be mapped.
    if geometry.get("type") != "Point" or len(coordinates) < 2:
        return
    lon, lat = coordinates[:2]
    if not (BOX_WEST <= lon <= BOX_EAST and BOX_SOUTH <= lat <= BOX_NORTH):
        return
    rows.append([round(lat, 5), round(lon, 5), kind, name])


def latest_date(milliseconds_values):
    """
    The most recent of a list of dates, as YYYY-MM-DD. The map service gives
    dates as milliseconds since 1 January 1970.
    """
    values = [v for v in milliseconds_values if v]
    if not values:
        return None
    return datetime.fromtimestamp(max(values) / 1000, tz=timezone.utc).strftime("%Y-%m-%d")


def add_data_date(path, data_date):
    """
    Add the date the data describe (here, the most recent edit in the source)
    to a saved file's metadata block, next to the download date.
    """
    with open(path, encoding="utf-8") as f:
        document = json.load(f)
    document["metadata"]["data_date"] = data_date
    with open(path, "w", encoding="utf-8") as f:
        json.dump(document, f, separators=(",", ":"))
