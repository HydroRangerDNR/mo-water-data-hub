"""
Basic map math, written out in plain Python so a reviewer can check it.

Everything here works on longitude/latitude (WGS84) coordinates, the same
numbers you see on a GPS. Distances are in miles.

How distances are measured
  The earth is not a perfect ball: it is slightly flattened at the poles.
  GPS coordinates are defined on a model of that flattened shape called
  the WGS84 ellipsoid. distance_miles measures the shortest path between
  two points on that ellipsoid (the "geodesic"), using Vincenty's 1975
  method, the standard way surveyors compute it. It agrees with
  survey-grade software to well under a foot at the distances this tool
  uses. Measuring on a round ball instead, as many web tools do, can be off
  by up to about 0.3% in Missouri: east-west distances read short and
  north-south ones slightly long (the site-to-Wichita test line reads
  184.25 miles on a ball and 184.47 on the ellipsoid).

  For short distances to lines (a river, a valley wall), points are first
  placed on a small flat map around the site (to_local_miles). That map
  uses the ellipsoid's true size at the site's latitude, so its distances
  match distance_miles to well under 0.1% within about 10 miles.
"""

import math
from functools import lru_cache

# The WGS84 ellipsoid: the earth's radius at the equator (meters) and how
# much it is flattened at the poles (the polar radius is shorter by this share).
WGS84_EQUATOR_M = 6378137.0
WGS84_FLATTENING = 1 / 298.257223563
WGS84_POLE_M = WGS84_EQUATOR_M * (1 - WGS84_FLATTENING)
METERS_PER_MILE = 1609.344

# The radius of a ball with the same average size as the earth. Used only as
# a fallback for two points on nearly opposite sides of the earth, where
# Vincenty's method does not settle (never the case in this tool).
EARTH_RADIUS_MILES = 3958.8


def distance_miles(lat1, lon1, lat2, lon2):
    """
    Straight-line ("as the crow flies") distance between two points, in
    miles, measured on the WGS84 ellipsoid (see the top of this file).
    """
    if lat1 == lat2 and lon1 == lon2:
        return 0.0
    meters = _vincenty_meters(lat1, lon1, lat2, lon2)
    if meters is None:
        return _sphere_miles(lat1, lon1, lat2, lon2)
    return meters / METERS_PER_MILE


def _vincenty_meters(lat1, lon1, lat2, lon2):
    """
    Vincenty's inverse method (1975) on the WGS84 ellipsoid: the length of
    the shortest path between two points, in meters. It repeats one step
    until the answer stops changing (usually 3 or 4 times); it returns None
    if it has not settled after 200 steps, which happens only for points on
    nearly opposite sides of the earth.

    Steps, in plain words: each latitude is moved onto a slightly smaller
    "reduced" sphere (u1, u2); the difference in longitude on that sphere
    (lam) is guessed, the arc between the points (sigma) is worked out,
    and the guess is corrected for the flattening until it stops changing.
    The arc is then turned back into a length on the ellipsoid.
    """
    a, b, f = WGS84_EQUATOR_M, WGS84_POLE_M, WGS84_FLATTENING
    to_rad = math.pi / 180
    longitude_gap = (lon2 - lon1) * to_rad
    u1 = math.atan((1 - f) * math.tan(lat1 * to_rad))
    u2 = math.atan((1 - f) * math.tan(lat2 * to_rad))
    sin_u1, cos_u1 = math.sin(u1), math.cos(u1)
    sin_u2, cos_u2 = math.sin(u2), math.cos(u2)
    lam = longitude_gap
    for _ in range(200):
        sin_lam, cos_lam = math.sin(lam), math.cos(lam)
        sin_sigma = math.hypot(cos_u2 * sin_lam, cos_u1 * sin_u2 - sin_u1 * cos_u2 * cos_lam)
        if sin_sigma == 0:
            return 0.0  # the same point
        cos_sigma = sin_u1 * sin_u2 + cos_u1 * cos_u2 * cos_lam
        sigma = math.atan2(sin_sigma, cos_sigma)
        sin_alpha = cos_u1 * cos_u2 * sin_lam / sin_sigma
        cos_sq_alpha = 1 - sin_alpha * sin_alpha
        # On the equator cos_sq_alpha is 0 and this term is not used.
        cos_2sigma_m = cos_sigma - 2 * sin_u1 * sin_u2 / cos_sq_alpha if cos_sq_alpha else 0.0
        c = f / 16 * cos_sq_alpha * (4 + f * (4 - 3 * cos_sq_alpha))
        previous = lam
        lam = longitude_gap + (1 - c) * f * sin_alpha * (
            sigma + c * sin_sigma * (cos_2sigma_m + c * cos_sigma * (-1 + 2 * cos_2sigma_m ** 2)))
        if abs(lam - previous) < 1e-12:
            break
    else:
        return None  # did not settle: nearly opposite sides of the earth
    u_sq = cos_sq_alpha * (a * a - b * b) / (b * b)
    big_a = 1 + u_sq / 16384 * (4096 + u_sq * (-768 + u_sq * (320 - 175 * u_sq)))
    big_b = u_sq / 1024 * (256 + u_sq * (-128 + u_sq * (74 - 47 * u_sq)))
    delta_sigma = big_b * sin_sigma * (cos_2sigma_m + big_b / 4 * (
        cos_sigma * (-1 + 2 * cos_2sigma_m ** 2)
        - big_b / 6 * cos_2sigma_m * (-3 + 4 * sin_sigma ** 2) * (-3 + 4 * cos_2sigma_m ** 2)))
    return b * big_a * (sigma - delta_sigma)


def _sphere_miles(lat1, lon1, lat2, lon2):
    """Great-circle distance on a round earth (the haversine formula); the fallback for distance_miles."""
    to_rad = math.pi / 180
    dlat = (lat2 - lat1) * to_rad
    dlon = (lon2 - lon1) * to_rad
    a = (math.sin(dlat / 2) ** 2
         + math.cos(lat1 * to_rad) * math.cos(lat2 * to_rad) * math.sin(dlon / 2) ** 2)
    return 2 * EARTH_RADIUS_MILES * math.asin(math.sqrt(a))


@lru_cache(maxsize=64)  # remember the last answers: the same site latitude is asked about many times
def _miles_per_degree(origin_lat):
    """
    Miles in one degree of latitude (north-south) and one degree of
    longitude (east-west) at a given latitude, on the WGS84 ellipsoid.
    North-south uses the ellipsoid's curve along a meridian, east-west its
    curve across it; both depend on the latitude because the earth is
    flattened.
    """
    phi = math.radians(origin_lat)
    e_sq = WGS84_FLATTENING * (2 - WGS84_FLATTENING)  # the ellipsoid's "eccentricity squared"
    w = math.sqrt(1 - e_sq * math.sin(phi) ** 2)
    meridian_m = WGS84_EQUATOR_M * (1 - e_sq) / w ** 3      # curve along the meridian
    across_m = WGS84_EQUATOR_M / w                           # curve across it
    per_deg_lat = meridian_m * math.pi / 180 / METERS_PER_MILE
    per_deg_lon = across_m * math.cos(phi) * math.pi / 180 / METERS_PER_MILE
    return per_deg_lat, per_deg_lon


def to_local_miles(lat, lon, origin_lat, origin_lon):
    """
    Turn a longitude/latitude into x/y miles east and north of an origin point.
    Used only to measure short distances to lines.
    """
    miles_per_deg_lat, miles_per_deg_lon = _miles_per_degree(origin_lat)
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
        """Gather every longitude and latitude in a shape, however deeply its lists are nested."""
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
