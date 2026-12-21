"""
Basic map math, written out in plain Python so a reviewer can check it.

Everything here works on longitude/latitude (WGS84) coordinates, the same
numbers you see on a GPS. Distances are in miles.

Over the short distances this tool uses (a few miles to about 100 miles),
a flat-map approximation around the site is accurate to well under 1%,
which is far finer than the data themselves.
"""

import math

EARTH_RADIUS_MILES = 3958.8


def distance_miles(lat1, lon1, lat2, lon2):
    """Straight-line ("as the crow flies") distance between two points, in miles."""
    to_rad = math.pi / 180
    dlat = (lat2 - lat1) * to_rad
    dlon = (lon2 - lon1) * to_rad
    a = (math.sin(dlat / 2) ** 2
         + math.cos(lat1 * to_rad) * math.cos(lat2 * to_rad) * math.sin(dlon / 2) ** 2)
    return 2 * EARTH_RADIUS_MILES * math.asin(math.sqrt(a))


def to_local_miles(lat, lon, origin_lat, origin_lon):
    """
    Turn a longitude/latitude into x/y miles east and north of an origin point.
    Used only to measure short distances to lines.
    """
    miles_per_deg_lat = EARTH_RADIUS_MILES * math.pi / 180
    miles_per_deg_lon = miles_per_deg_lat * math.cos(math.radians(origin_lat))
    return ((lon - origin_lon) * miles_per_deg_lon, (lat - origin_lat) * miles_per_deg_lat)


# ---- Is a point inside a polygon? ------------------------------------------

def _inside_ring(x, y, ring):
    """
    Ray-casting test: draw a line from the point to the east and count how
    many times it crosses the ring's edges. An odd count means inside.
    ring is a list of [lon, lat] pairs.
    """
    inside = False
    count = len(ring)
    j = count - 1
    for i in range(count):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        crosses = (yi > y) != (yj > y)
        if crosses and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def _inside_polygon_rings(x, y, rings):
    """A polygon is its outer ring minus any holes (the rings after the first)."""
    if not rings or not _inside_ring(x, y, rings[0]):
        return False
    return not any(_inside_ring(x, y, hole) for hole in rings[1:])


def point_in_geometry(lon, lat, geometry):
    """True if the point is inside a GeoJSON Polygon or MultiPolygon."""
    if not geometry:
        return False
    if geometry["type"] == "Polygon":
        return _inside_polygon_rings(lon, lat, geometry["coordinates"])
    if geometry["type"] == "MultiPolygon":
        return any(_inside_polygon_rings(lon, lat, poly) for poly in geometry["coordinates"])
    return False


def geometry_bbox(geometry):
    """The smallest box around a shape: (west, south, east, north)."""
    xs, ys = [], []

    def collect(coords):
        if isinstance(coords[0], (int, float)):
            xs.append(coords[0])
            ys.append(coords[1])
        else:
            for part in coords:
                collect(part)

    collect(geometry["coordinates"])
    return (min(xs), min(ys), max(xs), max(ys))


def features_containing(lon, lat, features):
    """
    Every polygon feature that contains the point. A quick box check skips
    shapes that are nowhere near before the slower exact test.
    """
    found = []
    for feature in features:
        geometry = feature.get("geometry")
        if not geometry:
            continue
        box = feature.get("_bbox")
        if box is None:
            box = geometry_bbox(geometry)
            feature["_bbox"] = box  # remember it for the next point
        west, south, east, north = box
        if west <= lon <= east and south <= lat <= north and point_in_geometry(lon, lat, geometry):
            found.append(feature)
    return found


# ---- Lines: lengths and distances along them --------------------------------

def line_length_miles(coords):
    """Length of a line given as a list of [lon, lat] pairs."""
    return sum(
        distance_miles(a[1], a[0], b[1], b[0]) for a, b in zip(coords, coords[1:])
    )


def locate_on_line(lat, lon, coords):
    """
    Find where a point sits along a line.

    Returns (miles_along, miles_away): how far along the line (from its first
    vertex) the closest spot is, and how far the point is from that spot.
    """
    best_away = None
    best_along = 0.0
    walked = 0.0
    px, py = 0.0, 0.0  # the point itself is the origin of the local grid
    for a, b in zip(coords, coords[1:]):
        ax, ay = to_local_miles(a[1], a[0], lat, lon)
        bx, by = to_local_miles(b[1], b[0], lat, lon)
        seg_x, seg_y = bx - ax, by - ay
        seg_len_sq = seg_x * seg_x + seg_y * seg_y
        if seg_len_sq == 0:
            share = 0.0
        else:
            # How far along this segment the closest spot is (0 = start, 1 = end).
            share = max(0.0, min(1.0, ((px - ax) * seg_x + (py - ay) * seg_y) / seg_len_sq))
        near_x, near_y = ax + share * seg_x, ay + share * seg_y
        away = math.hypot(near_x - px, near_y - py)
        seg_len = math.sqrt(seg_len_sq)
        if best_away is None or away < best_away:
            best_away = away
            best_along = walked + share * seg_len
        walked += seg_len
    return best_along, (best_away if best_away is not None else float("inf"))


def median(values):
    """The middle value of a list of numbers, ignoring missing ones. None if empty."""
    clean = sorted(v for v in values if v is not None)
    if not clean:
        return None
    middle = len(clean) // 2
    if len(clean) % 2:
        return clean[middle]
    return (clean[middle - 1] + clean[middle]) / 2
