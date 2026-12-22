"""
Source: aquifer maps for Missouri. Two files are made.

1. aquifers.geojson: principal aquifers from the U.S. Geological Survey
   (USGS) map "Principal Aquifers of the 48 Conterminous United States,
   Hawaii, Puerto Rico, and the U.S. Virgin Islands" (2003), drawn from the
   Ground Water Atlas of the United States at 1:2,500,000 scale. A principal
   aquifer is a large, regionally important water-bearing rock layer, such as
   the Ozark Plateaus aquifer system. Each area shows the shallowest principal
   aquifer. Where no principal aquifer lies near the surface, the USGS labels
   the area "Other rocks", and this file keeps that label.

2. alluvium.geojson: alluvium (sand, gravel and silt laid down by rivers in
   their floodplains) as mapped by the Missouri Geological Survey, part of the
   Missouri Department of Natural Resources. Alluvium often holds shallow
   groundwater closely tied to the nearby stream.

What the site uses them for: telling a visitor which aquifer lies under a
location, and whether the location sits on river alluvium.

Where they come from: plain web requests to two public map services, the
USGS National Ground-Water Monitoring Network map server and the Missouri
Department of Natural Resources public map server. No key or account is needed.
"""

import json
import re

from pipeline.common import fetch_arcgis_layer, fetch_bytes, fetch_json, write_geojson

# --- Principal aquifers (USGS) ---------------------------------------------
# A public web feature service (WFS): a standard way to ask a map server for
# map features, here returned as GeoJSON.
AQUIFER_SERVICE_URL = "https://www.usgs.gov/apps/ngwmn/geoserver/wfs"
AQUIFER_LAYER_NAME = "ngwmn:aquifrp025"
AQUIFER_SOURCE = {
    "name": "Principal Aquifers of the United States (2003), Missouri area",
    "publisher": "U.S. Geological Survey",
    "url": AQUIFER_SERVICE_URL + "?service=WFS&request=GetFeature&typeName=" + AQUIFER_LAYER_NAME,
}

# --- Alluvium (Missouri Geological Survey) ----------------------------------
ALLUVIUM_LAYER_URL = "https://gis.dnr.mo.gov/host/rest/services/geology/alluvium/MapServer/0"
# The publisher's description of the alluvium data, which holds its publication date.
ALLUVIUM_METADATA_URL = "https://info.mo.gov/dnr/DNR_GIS/metadata/GEOLOGY.ALLUVIUM.xml"
ALLUVIUM_SOURCE = {
    "name": "Alluvium",
    "publisher": "Missouri Department of Natural Resources, Missouri Geological Survey",
    "url": ALLUVIUM_LAYER_URL,
}

# The source listed in the site's data manifest for this script.
SOURCE = AQUIFER_SOURCE

AQUIFER_FILE = "aquifers.geojson"
ALLUVIUM_FILE = "alluvium.geojson"
CHECK_FILE = AQUIFER_FILE

# Both maps are years old and seldom revised; refresh every 180 days.
REFRESH_DAYS = 180

# A box around Missouri, in degrees of longitude and latitude: at least
# about 28 miles past the state line everywhere, and up to about 155 miles
# at its northeast corner. Aquifer areas reaching into this box are kept and trimmed to it,
# so a location near the border still finds the aquifer under it.
BOX_WEST, BOX_SOUTH, BOX_EAST, BOX_NORTH = -96.3, 35.5, -88.6, 41.1

# Alluvium outlines are detailed; simplify them to about 200 m (0.002 degree)
# so the statewide file stays under 5 MB. The aquifer map needs no simplifying:
# it was drawn at national scale, with points about 1 km apart.
ALLUVIUM_SIMPLIFY_DEGREES = "0.002"


def build():
    """Download both aquifer maps and save them to site/data/."""
    build_aquifers()
    build_alluvium()
    return {"file": CHECK_FILE, **SOURCE}


def build_aquifers():
    """
    Download the USGS principal aquifers that reach into the box around
    Missouri, check them and save aquifers.geojson.
    """
    print("Aquifers: downloading USGS principal aquifers")
    data = fetch_json(AQUIFER_SERVICE_URL, {
        "service": "WFS",
        "version": "1.0.0",
        "request": "GetFeature",
        "typeName": AQUIFER_LAYER_NAME,
        # Only the fields the site needs, plus the record number (see below).
        "propertyName": "OBJECTID,AQ_NAME,ROCK_NAME,GEOM",
        "outputFormat": "application/json",
        "srsName": "EPSG:4326",                    # longitude and latitude
        # Only aquifer areas that reach into the box around Missouri.
        "bbox": f"{BOX_WEST},{BOX_SOUTH},{BOX_EAST},{BOX_NORTH}",
    })
    received = data.get("features", [])
    print(f"  {len(received)} records received")
    # The server reports how many records matched; if it sent fewer (a server
    # limit), stop rather than save a map with pieces missing.
    matched = data.get("totalFeatures")
    if isinstance(matched, int) and matched != len(received):
        raise RuntimeError(f"Aquifer server matched {matched} records but sent {len(received)}")

    features = []
    seen_record_numbers = set()
    for feature in received:
        props = feature.get("properties", {})
        # This server lists every aquifer area twice (December 2026), so keep
        # only the first copy of each record number.
        record_number = props.get("OBJECTID")
        if record_number in seen_record_numbers:
            continue
        seen_record_numbers.add(record_number)
        shape = trim_shape_to_box(feature.get("geometry"))
        if shape is None:
            continue   # only its corner of the search box touched; nothing left inside
        features.append({
            "type": "Feature",
            "properties": {
                "aquifer": props.get("AQ_NAME"),
                # The USGS rock group, for example "Carbonate-rock aquifers".
                # Empty for "Other rocks", so it is saved as null.
                "rock_type": props.get("ROCK_NAME") or None,
            },
            "geometry": shape,
        })
    features.sort(key=lambda f: f["properties"]["aquifer"] or "")

    path = write_geojson(AQUIFER_FILE, features, AQUIFER_SOURCE)
    # The USGS gives only a month (October 2003) for this map, not a full date,
    # so no data date is recorded; the map's year is in its name instead.
    add_data_date(path, None)
    print(f"Aquifers: saved {len(features)} aquifer areas to {path.name}")


def build_alluvium():
    """
    Download the Missouri Geological Survey's mapped alluvium, check the count and save
    alluvium.geojson.
    """
    print("Alluvium: downloading Missouri Geological Survey alluvium")
    expected = fetch_json(ALLUVIUM_LAYER_URL + "/query", {
        "where": "1=1", "returnCountOnly": "true", "f": "json",
    })
    if "count" not in expected:
        raise RuntimeError(f"Map service did not report a count: {expected}")
    received = fetch_arcgis_layer(
        ALLUVIUM_LAYER_URL,
        out_fields="OBJECTID",
        page_size=500,
        extra_params={
            "maxAllowableOffset": ALLUVIUM_SIMPLIFY_DEGREES,  # simplify outlines
            "geometryPrecision": "5",                         # 5 decimals, about 1 m
        },
    )
    # A short page from the server would look like the end of the data,
    # so check that every area arrived.
    if len(received) != expected["count"]:
        raise RuntimeError(
            f"Expected {expected['count']} alluvium areas but received {len(received)}"
        )

    features = []
    for feature in received:
        features.append({
            "type": "Feature",
            # The source names no deposits (every area is simply "Alluvium"),
            # so the name is null.
            "properties": {"name": None},
            "geometry": feature.get("geometry"),
        })

    path = write_geojson(ALLUVIUM_FILE, features, ALLUVIUM_SOURCE)
    add_data_date(path, alluvium_publication_date())
    print(f"Alluvium: saved {len(features)} alluvium areas to {path.name}")


def alluvium_publication_date():
    """
    The publication date from the publisher's description of the alluvium
    data, as YYYY-MM-DD. Returns None if the description can't be read,
    since a missing date should not stop the refresh.
    """
    try:
        text = fetch_bytes(ALLUVIUM_METADATA_URL).decode("utf-8", errors="replace")
    except RuntimeError as error:
        print(f"  could not read the alluvium publication date: {error}")
        return None
    found = re.search(r"<pubdate>\s*(\d{4})(\d{2})(\d{2})\s*</pubdate>", text)
    if not found:
        return None
    year, month, day = found.groups()
    return f"{year}-{month}-{day}"


# --- Trimming aquifer shapes to the Missouri box ----------------------------

def trim_shape_to_box(geometry):
    """
    Trim a Polygon or MultiPolygon to the part inside the Missouri box.
    Returns None if nothing is left inside.
    """
    if not geometry:
        return None
    if geometry["type"] == "Polygon":
        polygons = [geometry["coordinates"]]
    elif geometry["type"] == "MultiPolygon":
        polygons = geometry["coordinates"]
    else:
        return None

    kept = []
    for rings in polygons:
        # The first outline is the outer edge; any others are holes in it.
        outer = trim_outline(rings[0])
        if outer is None:
            continue
        holes = [hole for hole in (trim_outline(r) for r in rings[1:]) if hole]
        kept.append([outer] + holes)

    if not kept:
        return None
    if len(kept) == 1:
        return {"type": "Polygon", "coordinates": kept[0]}
    return {"type": "MultiPolygon", "coordinates": kept}


def trim_outline(outline):
    """
    Trim one closed outline (a list of [longitude, latitude] points) to the box.

    This is the standard Sutherland-Hodgman method: trim the outline against
    the box's west side, then its east, south and north sides in turn. Where
    an edge crosses a side, a new point is added on that side.
    """
    points = outline[:-1]   # GeoJSON repeats the first point at the end; set it aside
    for side, limit in (("west", BOX_WEST), ("east", BOX_EAST),
                        ("south", BOX_SOUTH), ("north", BOX_NORTH)):
        points = trim_against_side(points, side, limit)
        if not points:
            return None

    points = [[round(lon, 5), round(lat, 5)] for lon, lat in points]
    points.append(points[0])   # close the outline again
    # Drop slivers: fewer than 3 corners, or no area (a line along the box edge).
    if len(points) < 4 or abs(outline_area(points)) < 1e-9:
        return None
    return points


def trim_against_side(points, side, limit):
    """Keep the part of an outline on the inside of one side of the box."""
    kept = []
    for i, current in enumerate(points):
        previous = points[i - 1]   # for the first point, this is the last point
        if is_inside(current, side, limit):
            if not is_inside(previous, side, limit):
                kept.append(crossing_point(previous, current, side, limit))
            kept.append(current)
        elif is_inside(previous, side, limit):
            kept.append(crossing_point(previous, current, side, limit))
    return kept


def is_inside(point, side, limit):
    """True if a point is on the box's side of one edge of the box."""
    lon, lat = point
    if side == "west":
        return lon >= limit
    if side == "east":
        return lon <= limit
    if side == "south":
        return lat >= limit
    return lat <= limit   # north


def crossing_point(start, end, side, limit):
    """The point where the straight edge from start to end crosses one box edge."""
    (lon1, lat1), (lon2, lat2) = start, end
    if side in ("west", "east"):
        share = (limit - lon1) / (lon2 - lon1)
        return [limit, lat1 + share * (lat2 - lat1)]
    share = (limit - lat1) / (lat2 - lat1)
    return [lon1 + share * (lon2 - lon1), limit]


def outline_area(points):
    """Area inside a closed outline, in square degrees (the shoelace formula)."""
    total = 0.0
    for (lon1, lat1), (lon2, lat2) in zip(points, points[1:]):
        total += lon1 * lat2 - lon2 * lat1
    return total / 2


def add_data_date(path, data_date):
    """
    Add the date the data describe to a saved file's metadata block.
    (The shared writer records when the data was downloaded; this adds the
    source's own date next to it, or null when the source gives none.)
    """
    with open(path, encoding="utf-8") as f:
        document = json.load(f)
    document["metadata"]["data_date"] = data_date
    with open(path, "w", encoding="utf-8") as f:
        json.dump(document, f, separators=(",", ":"))
