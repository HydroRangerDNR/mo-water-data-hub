"""
Source: the Missouri state line as a line (not an area), at near-full
detail, from the U.S. Census Bureau (TIGERweb).

What it is used for: the site survey measures how far a point is from the
state line (for example, whether a site is within 30 miles of it). That
needs the line itself, drawn finely enough that a distance of a few
hundred feet is right. The statewide map keeps using the lighter
missouri_outline.geojson (simplified to about 100 m).

What is saved: site/data/missouri_line.geojson, one feature whose shape is
a MultiLineString: the state boundary traced as closed lines (one line per
piece of the boundary; Missouri has one). The feature's properties are
  source          where the line comes from (publisher and layer)
  vintage         the date of the Census boundaries, e.g. "January 1, 2026"
  retrieved       when it was downloaded (UTC, YYYY-MM-DDTHH:MM:SSZ)
  offset_degrees  how much the line was simplified: no point of the
                  original line is farther than this from the saved line
                  (0.0001 degree is about 10 m)
The file also has offset_degrees at the top level and the usual metadata
block (source, publisher, address, date, data_date = vintage date).

How it is fetched: one plain web request to the Census Bureau's public map
service ("States" layer, current vintage), simplified by 0.0001 degree.
If that file would be larger than 1.5 MB, the next coarser step is used
and recorded (in December 2026 the 0.0001 step gave about 4,000 points,
about 0.1 MB). No key or account is needed. The state line almost never
changes, so it is downloaded again once a year.
"""

from pipeline.common import now_utc_text, write_geojson
from pipeline.tigerweb import (OFFSET_STEPS, add_top_level_fields, count_points,
                               fetch_missouri_shapes, json_size, layer_vintage, vintage_to_iso)

SOURCE = {
    "name": "States (TIGERweb, current vintage): Missouri state line, detailed",
    "publisher": "U.S. Census Bureau",
    "url": "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/0",
}

OUTPUT_FILE = "missouri_line.geojson"
CHECK_FILE = OUTPUT_FILE

# The state line rarely changes; download it again once a year.
REFRESH_DAYS = 365

# The largest file allowed, so a phone can load it quickly.
MAX_BYTES = 1_500_000


def build():
    """Download the Missouri state line, save it as a line, and return a summary."""
    print("Missouri line: downloading the detailed state line")
    vintage = layer_vintage(SOURCE["url"])
    if vintage is None:
        print("  the service did not state its vintage; saved as not available")

    for offset in OFFSET_STEPS:
        found = fetch_missouri_shapes(SOURCE["url"], "NAME", offset)
        # Exactly one state must come back, with an area shape. Anything
        # else means the service changed: stop rather than save a wrong line.
        if len(found) != 1:
            raise RuntimeError(f"Expected 1 state from TIGERweb, received {len(found)}")
        geometry = found[0].get("geometry") or {}
        lines = boundary_lines(geometry)
        retrieved = now_utc_text()
        feature = {
            "type": "Feature",
            "properties": {
                "source": f"{SOURCE['publisher']}, {SOURCE['name']} ({SOURCE['url']})",
                "vintage": vintage,
                "retrieved": retrieved,
                "offset_degrees": offset,
            },
            "geometry": {"type": "MultiLineString", "coordinates": lines},
        }
        size = json_size({"type": "FeatureCollection", "features": [feature]})
        if size <= MAX_BYTES:
            break
        print(f"  at {offset} degree the file would be {size:,} bytes; trying a coarser step")
    else:
        raise RuntimeError("The state line is too large to save even at the coarsest step")

    path = write_geojson(OUTPUT_FILE, [feature], SOURCE)
    add_top_level_fields(path, {"offset_degrees": offset, "vintage": vintage},
                         data_date=vintage_to_iso(vintage))
    print(f"Missouri line: saved {count_points(feature['geometry']):,} points "
          f"in {len(lines)} line(s), simplified by {offset} degree, to {path.name}")
    return {"file": OUTPUT_FILE, "records": 1, **SOURCE}


def boundary_lines(geometry):
    """
    Turn the state's area shape (Polygon or MultiPolygon) into the lines
    that trace its edges: every ring becomes one closed line. Stops if the
    shape is not an area.
    """
    if geometry.get("type") == "Polygon":
        polygons = [geometry["coordinates"]]
    elif geometry.get("type") == "MultiPolygon":
        polygons = geometry["coordinates"]
    else:
        raise RuntimeError(f"The Missouri shape came back as {geometry.get('type')}, not an area")
    lines = [ring for polygon in polygons for ring in polygon]
    for line in lines:
        # A ring that does not close on itself would leave a gap in the line.
        if len(line) < 4 or line[0] != line[-1]:
            raise RuntimeError("A piece of the state line came back open or too short")
    return lines
