"""
Small map-shape checks shared by the watershed, aquifer and service area tests.

These answer one question: does a point (longitude, latitude) fall inside a
polygon from one of the GeoJSON files? The tests use them to confirm that a
well-known location lands in the area it should.
"""

import os

from pipeline.common import DATA_DIR

# Largest size allowed for any one data file, so a visitor's browser can load it.
MAX_FILE_BYTES = 5_000_000


def file_bytes(filename):
    """Size of a file in site/data/, in bytes."""
    return os.path.getsize(DATA_DIR / filename)


def point_in_ring(lon, lat, ring):
    """
    True if the point is inside one closed outline (a list of [lon, lat]).

    Draws an imaginary line from the point due east and counts how many edges
    of the outline it crosses: an odd count means the point is inside.
    """
    inside = False
    for (lon1, lat1), (lon2, lat2) in zip(ring, ring[1:]):
        if (lat1 > lat) != (lat2 > lat):
            crossing_lon = lon1 + (lat - lat1) * (lon2 - lon1) / (lat2 - lat1)
            if lon < crossing_lon:
                inside = not inside
    return inside


def point_in_geometry(lon, lat, geometry):
    """True if the point is inside a GeoJSON Polygon or MultiPolygon (holes excluded)."""
    if geometry is None:
        return False
    if geometry["type"] == "Polygon":
        polygons = [geometry["coordinates"]]
    elif geometry["type"] == "MultiPolygon":
        polygons = geometry["coordinates"]
    else:
        return False
    for rings in polygons:
        outer, holes = rings[0], rings[1:]
        if point_in_ring(lon, lat, outer) and not any(point_in_ring(lon, lat, h) for h in holes):
            return True
    return False


def features_containing(lon, lat, features):
    """Every feature whose shape contains the point."""
    return [f for f in features if point_in_geometry(lon, lat, f["geometry"])]
