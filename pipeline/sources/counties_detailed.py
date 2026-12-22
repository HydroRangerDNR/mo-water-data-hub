"""
Source: Missouri county outlines at near-full detail, from the U.S. Census
Bureau (TIGERweb).

What it is used for: the site survey decides which county a point is in
and how far the point is from the nearest county line. Near a county line
that needs outlines drawn to within about 10 m. The map keeps using the
lighter missouri_counties.geojson (simplified to about 200 m) for display.

What is saved: site/data/missouri_counties_detailed.geojson, 115 areas
(114 counties and the independent City of St. Louis), each a Polygon or
MultiPolygon with two properties:
  name   the Census name, e.g. "Jackson County", "St. Louis city"
  geoid  the 5-digit county code, e.g. "29095"
These are the same names and codes as missouri_counties.geojson. The file
also has, at the top level, offset_degrees (how much the outlines were
simplified: no point of an original outline is farther than this from the
saved one; 0.0001 degree is about 10 m) and vintage (the date of the Census
boundaries), plus the usual metadata block.

Each county is simplified on its own, so two neighbors' copies of their
shared line can differ by up to offset_degrees (about 10 m). A point that
close to a county line can fall in both outlines or in neither; the site
survey should then name the nearest county and say the point is on or near
the line.

How it is fetched: one plain web request to the Census Bureau's public map
service ("Counties" layer, current vintage), simplified by 0.0001 degree.
If the file would be larger than 4 MB, the next coarser step is used and
recorded (in December 2026 the 0.0001 step gave about 27,500 points, about
0.6 MB). No key or account is needed. Downloaded again every 30 days, the
same as the display layer, so the two always share a vintage.
"""

from pipeline.common import write_geojson
from pipeline.tigerweb import (OFFSET_STEPS, add_top_level_fields, count_points,
                               fetch_missouri_shapes, json_size, layer_vintage, vintage_to_iso)

SOURCE = {
    "name": "Counties (TIGERweb, current vintage), detailed",
    "publisher": "U.S. Census Bureau",
    "url": "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/1",
}

OUTPUT_FILE = "missouri_counties_detailed.geojson"
CHECK_FILE = OUTPUT_FILE

# County lines rarely change; download them again every 30 days, in step
# with the display layer (census_counties.py).
REFRESH_DAYS = 30

# Missouri has 114 counties plus the independent City of St. Louis.
EXPECTED_COUNTIES = 115

# The largest file allowed, so a phone can load it in reasonable time.
MAX_BYTES = 4_000_000


def build():
    """Download detailed Missouri county outlines and save them. Returns a summary."""
    print("Detailed counties: downloading")
    vintage = layer_vintage(SOURCE["url"])
    if vintage is None:
        print("  the service did not state its vintage; saved as not available")

    for offset in OFFSET_STEPS:
        features = county_features(fetch_missouri_shapes(SOURCE["url"], "GEOID,NAME", offset))
        size = json_size({"type": "FeatureCollection", "features": features})
        if size <= MAX_BYTES:
            break
        print(f"  at {offset} degree the file would be {size:,} bytes; trying a coarser step")
    else:
        raise RuntimeError("The county outlines are too large to save even at the coarsest step")

    path = write_geojson(OUTPUT_FILE, features, SOURCE)
    add_top_level_fields(path, {"offset_degrees": offset, "vintage": vintage},
                         data_date=vintage_to_iso(vintage))
    points = sum(count_points(f["geometry"]) for f in features)
    print(f"Detailed counties: saved {len(features)} counties ({points:,} outline points, "
          f"simplified by {offset} degree) to {path.name}")
    return {"file": OUTPUT_FILE, "records": len(features), **SOURCE}


def county_features(raw_features):
    """
    Keep each county's shape and only its name and 5-digit code, sorted by
    name. Stops if the count is wrong, a code is not a Missouri code, or a
    shape is not an area, because a wrong county file would put sites in
    the wrong county.
    """
    features = []
    for feature in raw_features:
        props = feature.get("properties") or {}
        geometry = feature.get("geometry") or {}
        geoid, name = props.get("GEOID"), props.get("NAME")
        if not (geoid and len(geoid) == 5 and geoid.startswith("29") and name):
            raise RuntimeError(f"A county came back without a Missouri code or name: {props}")
        if geometry.get("type") not in ("Polygon", "MultiPolygon"):
            raise RuntimeError(f"{name} came back as {geometry.get('type')}, not an area")
        features.append({"type": "Feature",
                         "properties": {"name": name, "geoid": geoid},
                         "geometry": geometry})
    different_codes = {f["properties"]["geoid"] for f in features}
    if len(features) != EXPECTED_COUNTIES or len(different_codes) != EXPECTED_COUNTIES:
        raise RuntimeError(f"Expected {EXPECTED_COUNTIES} different counties, received {len(features)}")
    features.sort(key=lambda f: f["properties"]["name"])
    return features
