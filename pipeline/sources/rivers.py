"""
Source: major rivers and streams for the statewide map, from the U.S.
Geological Survey's National Hydrography Dataset (NHD).

What the data is: the center lines of rivers and streams ("flowlines")
from the medium-resolution NHD, mapped at 1:100,000, as served by The
National Map. Each line carries the river's official name (from the
Geographic Names Information System) and its stream order, from the
NHDPlus Version 2 attributes the service includes.

Stream order (Strahler stream order) is a simple size class. A stream with
no tributaries is order 1. Where two streams of the same order meet, the
stream below is one order higher; where a smaller stream joins a larger
one, the larger keeps its order. So order rises only where rivers of equal
size join. In Kansas City the Blue River is order 5 and the Missouri River
order 9. The Mississippi is order 8 along Missouri's northeast border, 9
below the Illinois River and 10 below the mouth of the Missouri River.

What is kept, for a map of the whole state:
  - streams of order 5 and larger, plus every piece of the Missouri and
    Mississippi rivers whatever its order (the two main stems);
  - inside Missouri or within about 30 miles of the state line (measured
    from the nearest point of the state outline saved by
    missouri_outline.py), so rivers do not stop dead at the border;
  - not side channels: NHD marks the lesser path around an island or
    through a braided reach as a "minor" path, and drawing those would
    double the big rivers' lines; and not pipelines (piped water, not a
    river).

How the pieces are joined: NHD cuts every river into short pieces (reaches,
usually a few miles long). Pieces of the same river with the same stream
order are joined end to end into one line, so a map label can follow the
river for many miles. "The same river" means the same name and the same
NHDPlus level path (the ID NHDPlus gives one river's course from source to
mouth), so two different streams that happen to share a name, such as the
many Turkey Creeks, stay separate. Where a river's order steps up, a new
line starts, so the map can draw bigger rivers wider.

Simplified for a statewide map: lines keep their shape to within about
100 m, and coordinates have 4 decimals (about 10 m). The file must stay
under 4 MB.

Saved: site/data/rivers.geojson, LineString or MultiLineString features
with two properties, name (null when NHD gives the stream no name) and
order (the Strahler stream order, a whole number).

Where it comes from: plain web requests to the USGS National Map's public
NHD map service (layer 4, "Flowline - Small Scale"). No key or account is
needed. Rivers move very little, so it is downloaded twice a year.
"""

import json
import time

from pipeline.common import DATA_DIR, fetch_arcgis_layer, fetch_json, write_geojson
from pipeline.hub_tabs import MISSOURI_OUTLINE_FILE, miles_outside_missouri
from pipeline.usgs_water_data import MISSOURI_AREA_BBOX

LAYER_URL = "https://hydro.nationalmap.gov/arcgis/rest/services/nhd/MapServer/4"

SOURCE = {
    "name": "National Hydrography Dataset flowlines (medium resolution, 1:100,000), "
            "stream order 5 and larger",
    "publisher": "U.S. Geological Survey",
    "url": LAYER_URL,
}

OUTPUT_FILE = "rivers.geojson"
CHECK_FILE = OUTPUT_FILE

# Rivers change very little; download them again twice a year.
REFRESH_DAYS = 180

# The smallest stream order kept. Order 5 gives the main rivers and the
# larger creeks of every part of the state without crowding a statewide
# map (about 700 joined lines in December 2026).
MIN_ORDER = 5
# Kept whatever their order, so the two great rivers are never broken up.
MAIN_STEMS = ("Missouri River", "Mississippi River")

# Rivers inside Missouri or within this many miles of the state line are kept.
BAND_MILES = 30

# The pieces are first fetched for this box around Missouri (the same box
# the streamgage and well downloads use), then trimmed to the 30-mile band.
DOWNLOAD_BOX = MISSOURI_AREA_BBOX

# NHDPlus "Divergence" code 2 marks a minor (side) path where a river splits.
MINOR_PATH = 2
# NHD feature types that are not open rivers or streams.
SKIPPED_TYPES = ("Pipeline",)

# Lines keep their shape to within about 100 m (0.001 degree), on the map
# service's side and again after the pieces are joined, the same as the
# other map layers; coordinates keep 4 decimals (about 10 m), plenty for a
# statewide map.
SIMPLIFY_DEGREES = 0.001
DECIMALS = 4

# The distance test is worked out once per small square of the map
# (0.05 degree, about 3.5 miles) rather than for every point of every line,
# which would take minutes. A square counts as near if its center is, so
# the 30-mile edge is accurate to about 2.5 miles.
SQUARE_DEGREES = 0.05

# The file must stay small enough for a phone to load quickly.
MAX_FILE_BYTES = 4_000_000
# Fewer joined lines than this means the download broke.
MIN_FEATURES = 300


def build():
    """Download the rivers, keep the ones near Missouri, join them and save the file."""
    started = time.monotonic()
    outline = load_outline()

    print(f"Rivers: downloading NHD flowlines of stream order {MIN_ORDER} and larger")
    pieces = download_pieces()
    print(f"  {len(pieces):,} river pieces in the box around Missouri")

    near_missouri = make_near_missouri_test(outline)
    kept = [piece for piece in pieces if keep_piece(piece, near_missouri)]
    print(f"  {len(kept):,} pieces inside Missouri or within {BAND_MILES} miles of it "
          f"(side channels and pipelines left out)")

    features = join_pieces(kept)
    names = {f["properties"]["name"] for f in features}
    missing = [river for river in MAIN_STEMS if river not in names]
    if missing:
        raise RuntimeError(f"Rivers: {', '.join(missing)} not found; the download is incomplete")
    if len(features) < MIN_FEATURES:
        raise RuntimeError(f"Rivers: only {len(features)} river lines; expected well over {MIN_FEATURES}")

    # Check the size before saving (the lines make up nearly all of the
    # file). If it is too big for the map, stop: the nightly job turns red,
    # last night's file stays, and someone raises MIN_ORDER or SIMPLIFY_DEGREES.
    size = len(json.dumps(features, separators=(",", ":")))
    if size > MAX_FILE_BYTES:
        raise RuntimeError(f"Rivers: the river lines come to {size / 1e6:.1f} MB, over the "
                           f"{MAX_FILE_BYTES / 1e6:.0f} MB limit; nothing saved")

    path = write_geojson(OUTPUT_FILE, features, SOURCE)
    size = path.stat().st_size

    by_order = {}
    for feature in features:
        order = feature["properties"]["order"]
        by_order[order] = by_order.get(order, 0) + 1
    named = sum(1 for f in features if f["properties"]["name"])
    print(f"Rivers: saved {len(features):,} river lines ({named:,} named) to {path.name}, "
          f"{size / 1e6:.2f} MB; lines by stream order {dict(sorted(by_order.items()))}; "
          f"{time.monotonic() - started:.0f} s")
    return {"file": OUTPUT_FILE, "records": len(features), **SOURCE}


def load_outline():
    """The Missouri state outline saved by missouri_outline.py (it runs first)."""
    path = DATA_DIR / MISSOURI_OUTLINE_FILE
    if not path.exists():
        raise RuntimeError(f"Rivers: {MISSOURI_OUTLINE_FILE} is needed first "
                           f"(python -m pipeline.build_all missouri_outline)")
    with open(path, encoding="utf-8") as f:
        return json.load(f)["features"]


def download_pieces():
    """
    Every river piece of order 5 or larger (or on a main stem) in the box
    around Missouri.

    The map service hands out records a page at a time and can quietly send
    a short page, which would look like the end of the data, so the total
    is checked against the count the service reports (as watersheds.py does).
    """
    main_stems = ", ".join(f"'{name}'" for name in MAIN_STEMS)
    where = f"StreamOrde >= {MIN_ORDER} OR GNIS_NAME IN ({main_stems})"
    west, south, east, north = DOWNLOAD_BOX
    in_the_box = {
        "geometry": f"{west},{south},{east},{north}",
        "geometryType": "esriGeometryEnvelope",
        "inSR": "4326",
        "spatialRel": "esriSpatialRelIntersects",
    }
    expected = fetch_json(LAYER_URL + "/query",
                          {"where": where, **in_the_box, "returnCountOnly": "true", "f": "json"})
    if "count" not in expected:
        raise RuntimeError(f"Rivers: the map service did not report a count: {expected}")
    pieces = fetch_arcgis_layer(
        LAYER_URL,
        where=where,
        # Name, order, feature type, and the NHDPlus fields used to join the
        # pieces: the river's level path, its place along the river
        # (Hydroseq) and whether it is a side channel (Divergence).
        out_fields="GNIS_NAME,StreamOrde,FTYPE,LevelPathI,Hydroseq,Divergence",
        page_size=2000,
        extra_params={
            **in_the_box,
            "maxAllowableOffset": str(SIMPLIFY_DEGREES),  # simplify each piece on the server
            "geometryPrecision": str(DECIMALS),
        },
    )
    if len(pieces) != expected["count"]:
        raise RuntimeError(f"Rivers: expected {expected['count']:,} pieces but received {len(pieces):,}")
    return pieces


def make_near_missouri_test(outline):
    """
    A function near(lon, lat) that is True for a point inside Missouri or
    within BAND_MILES of the state line. Each answer is remembered for its
    0.05-degree square, so a long run of points along a river costs one
    distance calculation per square rather than one per point (a few
    seconds in all, rather than minutes).
    """
    remembered = {}

    def near(lon, lat):
        """
        True when a point is within the band around Missouri; answers are remembered by small map
        square, so each square is worked out once.
        """
        square = (round(lon / SQUARE_DEGREES), round(lat / SQUARE_DEGREES))
        if square not in remembered:
            center_lon, center_lat = square[0] * SQUARE_DEGREES, square[1] * SQUARE_DEGREES
            remembered[square] = miles_outside_missouri(center_lon, center_lat, outline) <= BAND_MILES
        return remembered[square]

    return near


def keep_piece(piece, near_missouri):
    """True for a river piece to keep: a main path (not a side channel), not a
    pipeline, with at least one point inside Missouri or within 30 miles."""
    props = piece.get("properties") or {}
    if props.get("Divergence") == MINOR_PATH or props.get("FTYPE") in SKIPPED_TYPES:
        return False
    return any(near_missouri(lon, lat) for line in lines_of(piece) for lon, lat in line)


def lines_of(piece):
    """The list of lines (each a list of [lon, lat]) in one piece's geometry."""
    geometry = piece.get("geometry") or {}
    if geometry.get("type") == "LineString":
        return [geometry["coordinates"]]
    if geometry.get("type") == "MultiLineString":
        return geometry["coordinates"]
    return []


def river_name(props):
    """The river's name, or None when NHD gives none (it sends a blank)."""
    name = (props.get("GNIS_NAME") or "").strip()
    return name or None


def join_pieces(pieces):
    """
    Join the pieces of each river (same name, same NHDPlus level path, same
    stream order) end to end. Returns the features to save, smallest order
    first, then by name.

    NHDPlus numbers the pieces along a river (Hydroseq) so the number falls
    going downstream, and draws each piece from its upstream end to its
    downstream end. So, taken from the highest number down, each piece
    starts where the one before it ended; when it does not (a piece left
    out, or a gap), a new line starts.
    """
    rivers = {}
    for piece in pieces:
        props = piece["properties"]
        key = (river_name(props), props.get("LevelPathI"), props.get("StreamOrde"))
        rivers.setdefault(key, []).append(piece)

    features = []
    for (name, _level_path, order), river_pieces in rivers.items():
        river_pieces.sort(key=lambda piece: piece["properties"].get("Hydroseq") or 0, reverse=True)
        lines = []
        for piece in river_pieces:
            for line in lines_of(piece):
                if len(line) < 2:
                    continue
                if lines and lines[-1][-1] == line[0]:
                    lines[-1].extend(line[1:])   # carries on from the previous piece
                else:
                    lines.append(list(line))     # starts a new line
        lines = [rounded_line(simplify_line(line, SIMPLIFY_DEGREES)) for line in lines]
        lines = [line for line in lines if len(line) >= 2]
        if not lines:
            continue
        if len(lines) == 1:
            geometry = {"type": "LineString", "coordinates": lines[0]}
        else:
            geometry = {"type": "MultiLineString", "coordinates": lines}
        features.append({
            "type": "Feature",
            "properties": {"name": name, "order": int(order)},
            "geometry": geometry,
        })
    features.sort(key=lambda f: (f["properties"]["order"], f["properties"]["name"] or ""))
    return features


def rounded_line(line):
    """A line's points rounded to DECIMALS places, without repeated points."""
    tidy = []
    for lon, lat in line:
        point = [round(lon, DECIMALS), round(lat, DECIMALS)]
        if not tidy or tidy[-1] != point:
            tidy.append(point)
    return tidy


def simplify_line(line, tolerance):
    """
    Drop points that lie within `tolerance` degrees of the straight line
    between their neighbors (the Douglas-Peucker method), keeping both ends.
    The line keeps its shape to within about that distance. Worked through
    one stretch at a time, without recursion, so very long rivers are fine.
    """
    if len(line) < 3:
        return line
    keep = [False] * len(line)
    keep[0] = keep[-1] = True
    stretches = [(0, len(line) - 1)]
    while stretches:
        first, last = stretches.pop()
        if last - first < 2:
            continue
        farthest, distance = None, tolerance
        for i in range(first + 1, last):
            d = distance_to_segment(line[i], line[first], line[last])
            if d > distance:
                farthest, distance = i, d
        if farthest is not None:
            keep[farthest] = True
            stretches.append((first, farthest))
            stretches.append((farthest, last))
    return [point for point, kept in zip(line, keep) if kept]


def distance_to_segment(p, a, b):
    """Distance, in degrees, from point p to the straight segment from a to b."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    if dx == 0 and dy == 0:
        return ((p[0] - a[0]) ** 2 + (p[1] - a[1]) ** 2) ** 0.5
    t = max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)))
    x, y = a[0] + t * dx, a[1] + t * dy
    return ((p[0] - x) ** 2 + (p[1] - y) ** 2) ** 0.5
