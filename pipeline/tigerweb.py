"""
Shared helpers for the two detailed boundary sources, missouri_line.py
(the state line) and counties_detailed.py (county outlines).

Both download Missouri shapes from the U.S. Census Bureau's public TIGERweb
map service with very little simplification (about 10 m), so that the site
survey can measure how far a point is from the state line or a county line
and decide which county a point is in, right up to the line. The website's
display layers (missouri_outline.geojson, missouri_counties.geojson) stay
simplified to 100 to 200 m so maps load quickly.

Fetching public data from the Census Bureau over plain web requests needs
no key, account or special software.

Python's built-in standard library only; nothing extra to install.
"""

import json
import re
from datetime import datetime

from pipeline.common import fetch_json

# Missouri's state code in Census data is 29.
MISSOURI_STATE_CODE = "29"

# Simplification steps to try, finest first, in degrees of latitude and
# longitude (0.0001 degree is about 10 m on the ground). The first one whose
# file fits under the size limit is used, and the file records which one.
OFFSET_STEPS = (0.0001, 0.0002, 0.0005, 0.001)

# Coordinates are kept to 6 decimal places (about 0.1 m), finer than the
# 10 m simplification, so rounding adds no visible error.
COORDINATE_DECIMALS = 6


def layer_vintage(layer_url):
    """
    The date of the Census boundaries the layer holds, read from the
    layer's own description, for example "January 1, 2026" from
    "States (or statistically equivalent entities); January 1, 2026 vintage".
    Returns None if the description does not say.
    """
    info = fetch_json(layer_url, {"f": "json"})
    description = info.get("description") or ""
    found = re.search(r"([A-Z][a-z]+ \d{1,2}, \d{4}) vintage", description)
    return found.group(1) if found else None


def fetch_missouri_shapes(layer_url, out_fields, offset_degrees):
    """
    Download every Missouri shape in one TIGERweb layer (layer 0 is states,
    layer 1 is counties), simplified so no point moves more than
    offset_degrees. Returns the list of GeoJSON features as the service
    sends them.
    """
    data = fetch_json(
        layer_url.rstrip("/") + "/query",
        {
            "where": f"STATE='{MISSOURI_STATE_CODE}'",
            "outFields": out_fields,
            "returnGeometry": "true",
            "outSR": "4326",                           # latitude and longitude
            "maxAllowableOffset": str(offset_degrees), # simplify to about 10 m
            "geometryPrecision": str(COORDINATE_DECIMALS),
            "f": "geojson",
        },
    )
    if "error" in data:
        raise RuntimeError(f"Map service error from {layer_url}: {data['error']}")
    if data.get("exceededTransferLimit"):
        # The service stopped part way: saving a partial file would be wrong.
        raise RuntimeError(f"{layer_url} sent only part of the Missouri shapes")
    return data.get("features") or []


def json_size(document):
    """How many bytes a document takes when saved the compact way the pipeline saves it."""
    return len(json.dumps(document, separators=(",", ":")).encode("utf-8"))


def count_points(geometry):
    """How many corner points a Polygon, MultiPolygon, LineString or MultiLineString has."""
    kind, coords = geometry["type"], geometry["coordinates"]
    if kind == "LineString":
        return len(coords)
    if kind in ("Polygon", "MultiLineString"):
        return sum(len(line) for line in coords)
    if kind == "MultiPolygon":
        return sum(len(ring) for polygon in coords for ring in polygon)
    raise ValueError(f"Unexpected shape type {kind}")


def vintage_to_iso(vintage):
    """Turn "January 1, 2026" into "2026-01-01" (None stays None)."""
    if not vintage:
        return None
    return datetime.strptime(vintage, "%B %d, %Y").date().isoformat()


def add_top_level_fields(path, fields, data_date=None):
    """
    Add extra top-level fields (for example offset_degrees) to a GeoJSON
    file that common.write_geojson has just saved, and the date the data
    describe (data_date) to its metadata block. Everything else stays as
    it was, except that a feature's "retrieved" property is set to the
    metadata's retrieval time.
    """
    with open(path, encoding="utf-8") as f:
        document = json.load(f)
    document.update(fields)
    if data_date:
        document["metadata"]["data_date"] = data_date
    # A feature that carries its own "retrieved" time gets exactly the
    # time in the metadata block, so the two never differ by a second.
    for feature in document.get("features", []):
        if "retrieved" in feature.get("properties", {}):
            feature["properties"]["retrieved"] = document["metadata"]["retrieved_utc"]
    with open(path, "w", encoding="utf-8") as f:
        json.dump(document, f, separators=(",", ":"))
