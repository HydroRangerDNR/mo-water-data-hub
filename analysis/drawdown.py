"""
Drawdown screening: how far the water level in nearby wells could drop if
one well at the site pumped the amount to compare. Off unless the visitor
turns it on.

Every number here is a screening estimate with assumed aquifer values; it
is not a finding. It is shown as a range (low to high) at every well, with
every input printed, so a reviewer can see what drives it.

Method (docs/METHODS.md has the full description and sources)
  - Theis (1935): the drop at distance r from a well pumping at a constant
    rate Q for t days is
        s = Q / (4 pi T) x W(u),   u = r^2 S / (4 T t)
    where T is transmissivity, S is storativity and W(u) is the "well
    function", computed below from its standard series.
  - When the site is in mapped river alluvium within 1 mile of a large
    river, the river is treated as a line held at a fixed water level (it
    keeps refilling the aquifer). That is modeled with an "image well": an
    imaginary well across the river, the same distance beyond it, that
    injects the same amount. The drop is the real well's drop minus the
    image well's.
  - Assumed values: transmissivity and storativity from the table below for
    the aquifer (labeled "assumed"), or the values the visitor entered; the
    river's distance is the measured distance to the river's center line
    (low end) and that distance plus 1,800 ft (high end, standing in for a
    river bed that passes water slowly; assumed).
  - The low end of each range uses the high transmissivity, high storativity
    and near river; the high end the opposite. All eight combinations are
    tried and the smallest and largest are kept.

Rings of equal drop (4, 2, 1 and 0.5 ft) are drawn for the high end of the
range. Each ring is traced along 120 rays from the site and stops where a
ray reaches the river or leaves the mapped alluvium (the valley wall). They
are a screening estimate, not an impact zone.

Other river channels: when the straight line from the site to a well
crosses any other channel in the hub's rivers file (stream order 5 and
larger, including old channels such as the "Old Channel Missouri River"
that the Clay-Jackson county line follows), the well keeps its estimate and
its row carries a note for staff, because the method does not account for
that channel.
"""

import math

from analysis.geo import (_inside_polygon_rings, distance_miles, features_containing, geometry_bbox,
                          to_local_miles)
from analysis.query import grid_rows, show

LABEL = "Screening estimate with assumed aquifer values; not a finding"
GALLONS_PER_CUBIC_FOOT = 7.48052
FEET_PER_MILE = 5280.0
EULER_GAMMA = 0.5772156649015329
RING_FEET = (4, 2, 1, 0.5)
RAY_COUNT = 120
MAX_RING_MILES = 10.0            # rings are never traced farther than this
RIVER_BOUNDARY_MAX_MILES = 1.0   # a river this close to a site in alluvium is used as the fixed-level boundary
SLOW_RIVER_BED_EXTRA_FT = 1800   # assumed: high-end river distance = measured distance + this
MIN_RADIUS_FT = 1.0              # distances closer than this to the pumping well are not computed
NO_RIVER_LONG_TERM_DAYS = 180    # without a river, drawdown keeps growing, so "long term" has no meaning
# The note on a well's row when another river channel lies between it and the site.
CHANNEL_NOTE = "A river channel lies between the site and this well; the estimate does not account for it; staff check"
METHOD_TEXT = ("Theis (1935) drawdown, constant pumping rate"
               + "; river as a fixed water level with an image well" + " (when used)")

# Assumed aquifer values, by aquifer. None of these values were measured at
# a site; each is labeled "assumed" wherever it is shown.
AQUIFER_VALUES = {
    "Missouri River alluvium": {
        "transmissivity_ft2_day": (5000.0, 30000.0),
        "storativity": (0.15, 0.15),   # specific yield of an unconfined sand and gravel aquifer
        "basis": "assumed",
    },
}
COMPASS = ("E", "NE", "N", "NW", "W", "SW", "S", "SE")
TYPE_WORDS = {"Domestic": "Domestic well", "High Yield": "High-yield well", "Multi-Family": "Multi-family well"}
# The same types as short keys, for the drawing's symbols (site/js/graphics.js).
# Anything else filed (or nothing) is "other".
TYPE_KEYS = {"Domestic": "domestic", "High Yield": "high_yield", "Multi-Family": "multi_family"}


# ---- The well function -------------------------------------------------------------

def well_function(u):
    """
    W(u), the Theis well function (the exponential integral E1).

    For u up to 1 the standard series is used:
        W(u) = -0.5772 - ln(u) + u - u^2/(2 x 2!) + u^3/(3 x 3!) - ...
    For larger u that series loses accuracy (its terms grow before they
    shrink), so a continued fraction is used instead, which gives the same
    function. Both agree with published W(u) tables to 4 digits or better.
    """
    if u <= 0:
        raise ValueError("u must be positive")
    if u > 700:
        return 0.0
    if u <= 1.0:
        total = -EULER_GAMMA - math.log(u)
        power_over_factorial = 1.0  # u^n / n!
        for n in range(1, 200):
            power_over_factorial *= u / n
            term = power_over_factorial / n
            total += term if n % 2 else -term
            if term < 1e-17:
                break
        return total
    # Continued fraction (modified Lentz method).
    tiny = 1e-300
    b = u + 1.0
    c = 1.0 / tiny
    d = 1.0 / b
    h = d
    for i in range(1, 200):
        a = -float(i * i)
        b += 2.0
        d = 1.0 / (a * d + b)
        c = b + a / c
        step = c * d
        h *= step
        if abs(step - 1.0) < 1e-15:
            break
    return h * math.exp(-u)


def drop_ft(r_ft, image_ft, q_ft3_day, t_ft2_day, storativity, days):
    """
    Drop in feet at a point r_ft from the pumping well (and image_ft from
    the image well, or None when there is no river boundary).
    days may be "long term": then the steady image-well form is used,
    s = Q / (2 pi T) x ln(image distance / distance).
    """
    r_ft = max(r_ft, MIN_RADIUS_FT)
    if days == "long term":
        return q_ft3_day / (2 * math.pi * t_ft2_day) * math.log(image_ft / r_ft)
    scale = q_ft3_day / (4 * math.pi * t_ft2_day)
    four_tt = 4 * t_ft2_day * days
    drop = scale * well_function(r_ft * r_ft * storativity / four_tt)
    if image_ft is not None:
        drop -= scale * well_function(image_ft * image_ft * storativity / four_tt)
    return max(drop, 0.0)


# ---- Plane geometry in local miles (site at 0, 0; x east, y north) ----------------------

def _ray_hit(direction, p, q):
    """Distance along a ray from (0, 0) in direction (dx, dy) to segment p-q, or None if it misses."""
    dx, dy = direction
    ex, ey = q[0] - p[0], q[1] - p[1]
    denominator = dx * ey - dy * ex
    if abs(denominator) < 1e-12:
        return None
    t = (p[0] * ey - p[1] * ex) / denominator
    u = (p[0] * dy - p[1] * dx) / denominator
    if t >= 0 and 0 <= u <= 1:
        return t
    return None


def _segments_cross(a, b, p, q):
    """True when segment a-b crosses segment p-q."""
    def side(o, x, y):
        """Which side of the line o-x the point y is on (positive one side, negative the other)."""
        return (x[0] - o[0]) * (y[1] - o[1]) - (x[1] - o[1]) * (y[0] - o[0])
    d1, d2 = side(p, q, a), side(p, q, b)
    d3, d4 = side(a, b, p), side(a, b, q)
    return (d1 > 0) != (d2 > 0) and (d3 > 0) != (d4 > 0)


def _local_chains(chains, lat, lon, reach):
    """
    Lines in lon/lat turned into local miles, keeping only the parts within
    reach miles of the site (a square box). Every straight piece that
    touches the box is kept whole, even one whose two ends both lie outside
    it (a long piece can pass through the box), so no crossing is lost; a
    line that leaves the box and comes back becomes two chains.
    """
    def touches_box(a, b):
        """True when the box around the piece a-b overlaps the square (a quick, generous test)."""
        return (min(a[0], b[0]) <= reach and max(a[0], b[0]) >= -reach
                and min(a[1], b[1]) <= reach and max(a[1], b[1]) >= -reach)

    out = []
    for chain in chains:
        local = [to_local_miles(point[1], point[0], lat, lon) for point in chain]
        current = []
        for a, b in zip(local, local[1:]):
            if touches_box(a, b):
                if not current:
                    current.append(a)
                current.append(b)
            elif current:
                out.append(current)
                current = []
        if current:
            out.append(current)
    return [c for c in out if len(c) >= 2]


def _clip_polygon_to_box(ring, half_w, half_h):
    """
    Sutherland-Hodgman clipping: the part of a polygon ring inside the
    rectangle -half_w..half_w by -half_h..half_h.
    """
    def clip(points, inside, cross):
        """Keep the part of the ring on the inside of one edge of the rectangle, adding the crossing points."""
        result = []
        for i, current in enumerate(points):
            previous = points[i - 1]
            if inside(current):
                if not inside(previous):
                    result.append(cross(previous, current))
                result.append(current)
            elif inside(previous):
                result.append(cross(previous, current))
        return result

    def cross_x(limit):
        """Where a piece crosses the upright line x = limit."""
        return lambda a, b: (limit, a[1] + (b[1] - a[1]) * (limit - a[0]) / (b[0] - a[0]))

    def cross_y(limit):
        """Where a piece crosses the level line y = limit."""
        return lambda a, b: (a[0] + (b[0] - a[0]) * (limit - a[1]) / (b[1] - a[1]), limit)

    points = list(ring)
    for inside, cross in ((lambda p: p[0] >= -half_w, cross_x(-half_w)), (lambda p: p[0] <= half_w, cross_x(half_w)),
                          (lambda p: p[1] >= -half_h, cross_y(-half_h)), (lambda p: p[1] <= half_h, cross_y(half_h))):
        if not points:
            break
        points = clip(points, inside, cross)
    return points


def _clip_line_to_box(chain, half_w, half_h):
    """The parts of a line inside the rectangle (Liang-Barsky clipping on each piece), joined where they touch."""
    pieces = []
    for a, b in zip(chain, chain[1:]):
        t0, t1 = 0.0, 1.0
        dx, dy = b[0] - a[0], b[1] - a[1]
        keep = True
        for p, q in ((-dx, a[0] + half_w), (dx, half_w - a[0]), (-dy, a[1] + half_h), (dy, half_h - a[1])):
            if p == 0:
                if q < 0:
                    keep = False
                    break
            else:
                t = q / p
                if p < 0:
                    t0 = max(t0, t)
                else:
                    t1 = min(t1, t)
        if keep and t0 <= t1:
            start = (a[0] + t0 * dx, a[1] + t0 * dy)
            end = (a[0] + t1 * dx, a[1] + t1 * dy)
            if pieces and pieces[-1][-1] == start:
                pieces[-1].append(end)
            else:
                pieces.append([start, end])
    return pieces


def _rounded(points):
    """Points as [[x, y], ...] in miles, 3 decimals (about 5 ft)."""
    return [[round(x, 3), round(y, 3)] for x, y in points]


# ---- Setting up the case ---------------------------------------------------------------

def _river_near(req, trace, data):
    """
    The large river nearest the site, from the hub's rivers file (stream
    order 5 and larger), preferring the traced river's name. Falls back to
    the traced line. Returns (name, chains in lon/lat, distance in miles,
    source) or (None, [], None, None).
    """
    lat, lon = req["lat"], req["lon"]
    wanted = (trace.get("river_name") or "").lower()
    candidates = []
    for feature in (data.get("rivers.geojson") or {}).get("features", []):
        geometry = feature.get("geometry") or {}
        chains = geometry.get("coordinates") or []
        if geometry.get("type") == "LineString":
            chains = [chains]
        best = None
        for chain in chains:
            if len(chain) < 2 or min(distance_miles(lat, lon, p[1], p[0]) for p in chain[::5] + [chain[-1]]) > 6:
                continue
            local = [to_local_miles(p[1], p[0], lat, lon) for p in chain]
            for a, b in zip(local, local[1:]):
                miles = _point_segment_miles(a, b)
                best = miles if best is None or miles < best else best
        if best is not None and best <= RIVER_BOUNDARY_MAX_MILES:
            name = feature["properties"].get("name") or "Unnamed river"
            candidates.append((name.lower() != wanted, best, name, feature))
    if candidates:
        candidates.sort(key=lambda c: (c[0], c[1]))
        _, miles, name, _ = candidates[0]
        chains = []
        for feature in (data.get("rivers.geojson") or {}).get("features", []):
            if (feature["properties"].get("name") or "Unnamed river") == name:
                geometry = feature["geometry"]
                chains += [geometry["coordinates"]] if geometry["type"] == "LineString" else geometry["coordinates"]
        return name, chains, miles, "Hub rivers file (USGS National Hydrography Dataset, medium resolution)"
    line = (trace.get("up_line") or []) + (trace.get("down_line") or [])[1:]
    if len(line) >= 2:
        local = [to_local_miles(p[1], p[0], lat, lon) for p in line]
        miles = min(_point_segment_miles(a, b) for a, b in zip(local, local[1:]))
        if miles <= RIVER_BOUNDARY_MAX_MILES:
            return trace.get("river_name") or "Traced river", [line], miles, "River trace (USGS NLDI)"
    return None, [], None, None


def _channels_near(lat, lon, data, reach):
    """
    Every river channel in the hub's rivers file (stream order 5 and larger,
    old channels included) that comes within reach miles of the site, as
    (name, chains in local miles). Used to note wells that have a channel
    between them and the site.
    """
    # A quick box check in degrees first, so far-away rivers are skipped.
    lat_pad = reach / 69.0
    lon_pad = reach / (69.0 * max(math.cos(math.radians(lat)), 0.1))
    found = []
    for feature in (data.get("rivers.geojson") or {}).get("features", []):
        geometry = feature.get("geometry") or {}
        if geometry.get("type") not in ("LineString", "MultiLineString") or not geometry.get("coordinates"):
            continue
        box = feature.get("_bbox")
        if box is None:
            box = geometry_bbox(geometry)
            feature["_bbox"] = box  # remember it for the next survey
        west, south, east, north = box
        if east < lon - lon_pad or west > lon + lon_pad or north < lat - lat_pad or south > lat + lat_pad:
            continue
        chains = [geometry["coordinates"]] if geometry["type"] == "LineString" else geometry["coordinates"]
        local = _local_chains(chains, lat, lon, reach)
        if local:
            found.append((feature["properties"].get("name") or "Unnamed river channel", local))
    return found


def _crossed_channels(x, y, channels):
    """Names of the channels that the straight line from the site (0, 0) to the point (x, y) crosses."""
    names = []
    for name, chains in channels:
        if name not in names and any(_segments_cross((0, 0), (x, y), a, b)
                                     for chain in chains for a, b in zip(chain, chain[1:])):
            names.append(name)
    return names


def _point_segment_miles(a, b):
    """Distance from (0, 0) to the segment a-b, in the same units."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    length_sq = dx * dx + dy * dy
    share = 0.0 if length_sq == 0 else max(0.0, min(1.0, -(a[0] * dx + a[1] * dy) / length_sq))
    return math.hypot(a[0] + share * dx, a[1] + share * dy)


def _nearest_direction(chains_local):
    """Unit vector from the site toward the nearest point of the river, and that distance (miles)."""
    best, toward = None, (0.0, 1.0)
    for chain in chains_local:
        for a, b in zip(chain, chain[1:]):
            dx, dy = b[0] - a[0], b[1] - a[1]
            length_sq = dx * dx + dy * dy
            share = 0.0 if length_sq == 0 else max(0.0, min(1.0, -(a[0] * dx + a[1] * dy) / length_sq))
            px, py = a[0] + share * dx, a[1] + share * dy
            miles = math.hypot(px, py)
            if best is None or miles < best:
                best = miles
                toward = (px / miles, py / miles) if miles > 0 else (0.0, 1.0)
    return toward, best


def _site_alluvium_rings(req, data):
    """The rings (outer edge and holes) of the mapped alluvium piece that holds the site, or None."""
    lat, lon = req["lat"], req["lon"]
    hits = features_containing(lon, lat, (data.get("alluvium.geojson") or {}).get("features", []))
    if not hits:
        return None
    geometry = hits[0]["geometry"]
    polygons = geometry["coordinates"] if geometry["type"] == "MultiPolygon" else [geometry["coordinates"]]
    for rings in polygons:
        if _inside_polygon_rings(lon, lat, rings):
            return rings
    return None


def _values(settings, aquifer):
    """
    Transmissivity (ft2/day) and storativity ranges, and where they came
    from: "entered" (the visitor typed them) or "assumed" (the table above).
    Returns None for either when neither is available.
    """
    table_values = AQUIFER_VALUES.get(aquifer or "")
    if settings.get("transmissivity_gpd_ft"):
        t_range = tuple(v / GALLONS_PER_CUBIC_FOOT for v in settings["transmissivity_gpd_ft"])
        t_basis = "entered"
    elif table_values:
        t_range, t_basis = table_values["transmissivity_ft2_day"], table_values["basis"]
    else:
        t_range, t_basis = None, None
    if settings.get("storativity"):
        s_range, s_basis = tuple(settings["storativity"]), "entered"
    elif table_values:
        s_range, s_basis = table_values["storativity"], table_values["basis"]
    else:
        s_range, s_basis = None, None
    return t_range, t_basis, s_range, s_basis


# ---- The screening ------------------------------------------------------------------------

def screening(req, scenario, place, trace, data):
    """
    Run the drawdown screening. Returns a dictionary with everything the
    report section and graphics.drawdown need, or {"enabled": False} when
    it is off, or {"enabled": True, "available": False, "note": reason}.
    """
    settings = scenario["drawdown"]
    if not settings["enabled"]:
        return {"enabled": False}
    if req.get("gpd") in (None, 0):
        return {"enabled": True, "available": False,
                "note": "Not available: enter an amount to compare (gallons per day) to run the screening."}
    lat, lon = req["lat"], req["lon"]
    notes = []

    # 1. The aquifer and the river boundary.
    river_name, river_chains, river_miles, river_source = _river_near(req, trace, data)
    in_alluvium = bool(place.get("in_alluvium"))
    if in_alluvium and river_name:
        aquifer = f"{river_name.replace('Old Channel ', '')} alluvium"
    elif in_alluvium:
        aquifer = "River alluvium"
    else:
        aquifer = place.get("aquifer") or "Aquifer not available"
    river_boundary = in_alluvium and river_name is not None
    t_range, t_basis, s_range, s_basis = _values(settings, aquifer)
    if t_range is None or s_range is None:
        return {"enabled": True, "available": False, "aquifer": aquifer,
                "note": (f"Not available: no assumed aquifer values are on file for the aquifer at this site ({aquifer}). "
                         "Enter a transmissivity and a storativity range to run the screening.")}

    days = settings["days"]
    if days == "long term" and not river_boundary:
        notes.append("Long term needs a river boundary (without one the drop keeps growing), so "
                     f"{NO_RIVER_LONG_TERM_DAYS} days is used.")
        days = NO_RIVER_LONG_TERM_DAYS
    q = req["gpd"] / GALLONS_PER_CUBIC_FOOT  # cubic feet per day
    reach = MAX_RING_MILES + 1
    river_local = _local_chains(river_chains, lat, lon, reach) if river_boundary else []
    toward_river, measured_miles = _nearest_direction(river_local) if river_local else ((0.0, 1.0), None)
    if river_boundary and measured_miles is None:
        river_boundary = False
    if river_boundary:
        measured_ft = measured_miles * FEET_PER_MILE
        if settings.get("river_distance_ft"):
            a_range, a_basis = tuple(settings["river_distance_ft"]), "entered"
        else:
            a_range, a_basis = (measured_ft, measured_ft + SLOW_RIVER_BED_EXTRA_FT), "measured and assumed"
    else:
        a_range, a_basis, measured_ft = None, None, None
        notes.append("No river boundary: the site is not in mapped alluvium within "
                     f"{show(RIVER_BOUNDARY_MAX_MILES, 0)} mile of a large river, so the drop is the Theis drop alone.")

    def drop_at(x_mi, y_mi, t, s, a_ft):
        """Drop (ft) at a point in local miles for one set of values."""
        r_ft = math.hypot(x_mi, y_mi) * FEET_PER_MILE
        image_ft = None
        if a_ft is not None:
            # The image well sits straight across the river from the site, as
            # far beyond the river as the site is in front of it: the river is
            # a_ft away, so the image well is 2 x a_ft from the site. At every
            # point on the river the two wells are then the same distance
            # away, so the real well's drop and the image well's rise cancel
            # and the river's level stays fixed, which is what a river that
            # keeps refilling the aquifer does.
            ix, iy = toward_river[0] * 2 * a_ft, toward_river[1] * 2 * a_ft
            image_ft = math.hypot(x_mi * FEET_PER_MILE - ix, y_mi * FEET_PER_MILE - iy)
        return drop_ft(r_ft, image_ft, q, t, s, days)

    # Every combination of the low and high values ("corners"); each well's
    # range is the smallest and largest drop over them.
    corners = [(t, s, a) for t in t_range for s in s_range for a in (a_range or (None,))]
    # The high end, used for the rings: a low transmissivity lets less water
    # through, so the cone is deeper near the well; a low storativity means
    # each foot of drop releases less water, so the cone spreads farther and
    # deeper; and a far river holds the water level up less. Near the site
    # each of the three gives a larger drop. Far out, a low transmissivity
    # can give a smaller drop (the cone spreads more slowly), which is why
    # each well's range above tries all eight combinations; the rings use
    # this one case so a single set of rings can be drawn.
    high_case = (t_range[0], s_range[0], a_range[1] if a_range else None)

    # 2. Nearby wells (types as filed, distances only; no owner names).
    radius = settings.get("radius_mi") or req["radius_mi"]
    # Every large river channel near enough to lie between the site and a well.
    channels = _channels_near(lat, lon, data, radius + 1)
    wells = []
    for record in sorted(grid_rows(data, "water_wells", lat, lon, radius), key=lambda w: w["dist_mi"]):
        x, y = to_local_miles(record["lat"], record["lon"], lat, lon)
        # Across the river used as the fixed water level: the method cannot
        # reach past it, so there is no estimate.
        across = river_boundary and any(_segments_cross((0, 0), (x, y), a, b)
                                        for chain in river_local for a, b in zip(chain, chain[1:]))
        # Any other channel in between: keep the estimate, but say so on the row.
        crossed = [] if across else _crossed_channels(x, y, channels)
        values = [] if across else [drop_at(x, y, *corner) for corner in corners]
        depth, level = record.get("depth_ft"), record.get("water_level_ft")
        column = depth - level if depth is not None and level is not None and depth > level else None
        heading = COMPASS[int(((math.degrees(math.atan2(y, x)) + 360 + 22.5) % 360) // 45)]
        wells.append({
            "label": f"{TYPE_WORDS.get(record['type'], 'Well')}, {record['dist_mi']:.1f} mi {heading}",
            "type": record["type"], "x": round(x, 3), "y": round(y, 3),
            "distance_mi": round(record["dist_mi"], 2),
            "low_ft": round(min(values), 2) if values else None,
            "high_ft": round(max(values), 2) if values else None,
            "across_river": across,
            # Other river channels between the site and the well (names), and the note for staff.
            "channels_between": crossed,
            "note": CHANNEL_NOTE if crossed else None,
            "water_column_ft": column, "depth_ft": depth, "water_level_ft": level, "year": record.get("year"),
        })

    # 3. Rings of equal drop for the high end, traced along rays and stopped at the river or the valley wall.
    wall_rings = _site_alluvium_rings(req, data) if in_alluvium else None
    wall_local = _local_chains(wall_rings or [], lat, lon, reach)
    rays = []
    for k in range(RAY_COUNT):
        angle = 2 * math.pi * k / RAY_COUNT
        direction = (math.cos(angle), math.sin(angle))
        cut, stopped = MAX_RING_MILES, None
        for kind, chains in (("river", river_local), ("valley wall", wall_local)):
            for chain in chains:
                for a, b in zip(chain, chain[1:]):
                    hit = _ray_hit(direction, a, b)
                    if hit is not None and hit < cut:
                        cut, stopped = hit, kind
        rays.append((direction, cut, stopped))
    per_ray = []
    for direction, cut, stopped in rays:
        reaches = _ring_reaches(lambda m: drop_at(direction[0] * m, direction[1] * m, *high_case), RING_FEET, cut)
        per_ray.append((direction, cut, stopped, reaches))
    rings = []
    for index, feet in enumerate(RING_FEET):
        points, clipped, farthest = [], False, 0.0
        for direction, cut, stopped, reaches in per_ray:
            reach_mi = reaches[index]
            if reach_mi >= cut - 1e-9:
                clipped = clipped or stopped is not None
                reach_mi = cut
            farthest = max(farthest, reach_mi)
            points.append((direction[0] * reach_mi, direction[1] * reach_mi))
        rings.append({"feet": feet, "polygon": _rounded(points), "farthest_mi": round(farthest, 2),
                      "stopped_at_river_or_wall": clipped})

    # 4. The drawing frame (site at the center) and the lines inside it.
    extent_x = max([abs(p[0]) for r in rings for p in r["polygon"]] + [abs(w["x"]) for w in wells] + [0.5])
    extent_y = max([abs(p[1]) for r in rings for p in r["polygon"]] + [abs(w["y"]) for w in wells] + [0.5])
    half_w, half_h = min(extent_x * 1.1, MAX_RING_MILES), min(extent_y * 1.1, MAX_RING_MILES)
    river_parts = [part for chain in river_local for part in _clip_line_to_box(chain, half_w, half_h)]
    wall_parts = [part for chain in wall_local for part in _clip_line_to_box(chain, half_w, half_h)]
    valley_floor = None
    if wall_rings:
        outer = [to_local_miles(p[1], p[0], lat, lon) for p in wall_rings[0]]
        valley_floor = _clip_polygon_to_box(outer, half_w, half_h) or None

    # 5. The cross-section: the nearest well that has an estimate.
    usable = [w for w in wells if w["high_ft"] is not None]
    nearest = usable[0] if usable else None
    section = None
    if nearest:
        to_well = (nearest["x"] / max(nearest["distance_mi"], 1e-6), nearest["y"] / max(nearest["distance_mi"], 1e-6))
        span = max(nearest["distance_mi"] * 1.3, 0.25)
        toward_well = [[round(m, 3), round(drop_at(to_well[0] * m, to_well[1] * m, *high_case), 2)]
                       for m in _steps(span)]
        toward_river_profile = ([[round(m, 3), round(drop_at(toward_river[0] * m, toward_river[1] * m, *high_case), 2)]
                                 for m in _steps(measured_miles)] if measured_miles else [])
        section = {
            "nearest_label": nearest["label"], "distance_mi": nearest["distance_mi"],
            "low_ft": nearest["low_ft"], "high_ft": nearest["high_ft"],
            "water_column_ft": nearest["water_column_ft"], "depth_ft": nearest["depth_ft"],
            "water_level_ft": nearest["water_level_ft"], "year": nearest["year"],
            # Another river channel between the site and this well (names), and the note for staff.
            "channels_between": nearest["channels_between"], "note": nearest["note"],
            "river_distance_mi": round(measured_miles, 3) if measured_miles is not None else None,
            "aquifer_thickness_ft": None,  # not in public data
            "profile_high": {"toward_well": toward_well, "toward_river": toward_river_profile},
        }

    return {
        "enabled": True, "available": True, "notes": notes,
        "aquifer": aquifer, "river_name": river_name if river_boundary else None,
        "river_source": river_source if river_boundary else None,
        "river_boundary": river_boundary,
        "rate_gpd": req["gpd"], "days": days,
        "transmissivity_ft2_day": list(t_range), "transmissivity_basis": t_basis,
        "storativity": list(s_range), "storativity_basis": s_basis,
        "river_distance_ft": [round(v) for v in a_range] if a_range else None, "river_distance_basis": a_basis,
        "measured_river_ft": round(measured_ft) if measured_ft is not None else None,
        "radius_mi": radius,
        "wells": wells, "rings": rings, "section": section,
        "frame": {"width_mi": round(2 * half_w, 2), "height_mi": round(2 * half_h, 2)},
        "river_parts": [_rounded(p) for p in river_parts],
        "wall_parts": [_rounded(p) for p in wall_parts],
        "valley_floor": _rounded(valley_floor) if valley_floor else None,
    }


def _steps(span_mi, count=40):
    """Distances from near the well out to span_mi, closer together near the well (where the drop changes fast)."""
    if not span_mi or span_mi <= 0:
        return []
    start = min(0.01, span_mi / 10)
    ratio = (span_mi / start) ** (1 / (count - 1))
    return [start * ratio ** i for i in range(count)]


def _ring_reaches(drop_along, levels, cut_mi):
    """
    How far along one ray the drop falls to each level in `levels` (miles),
    searching no farther than cut_mi (where the ray reaches the river or
    the valley wall). The drop is computed once at distances that grow by
    25% each step; then, for each level, the gap where it falls below that
    level is halved 30 times (bisection). A level still reached at cut_mi
    returns cut_mi; a level never reached returns 0.
    """
    inner = MIN_RADIUS_FT / FEET_PER_MILE
    steps = [(inner, drop_along(inner))]
    distance = inner
    while distance < cut_mi and steps[-1][1] >= min(levels):
        distance = min(distance * 1.25, cut_mi)
        steps.append((distance, drop_along(distance)))
    reaches = []
    for level in levels:
        if steps[0][1] < level:
            reaches.append(0.0)
            continue
        bracket = next(((steps[i - 1][0], steps[i][0]) for i in range(1, len(steps)) if steps[i][1] < level), None)
        if bracket is None:
            reaches.append(cut_mi)
            continue
        low, high = bracket
        for _ in range(30):
            middle = (low + high) / 2
            if drop_along(middle) >= level:
                low = middle
            else:
                high = middle
        reaches.append((low + high) / 2)
    return reaches


# ---- Report section and graphic ---------------------------------------------------------

def _range_text(low, high, decimals=1, unit=""):
    """ "1.2 to 3.4 ft", or one number when both ends match."""
    if low is None or high is None:
        return "not available"
    if round(low, decimals) == round(high, decimals):
        return show(low, decimals, unit)
    return f"{show(low, decimals)} to {show(high, decimals, unit)}"


def _days_text(days):
    """ "180 days" or "long term (steady)"."""
    return "long term (steady)" if days == "long term" else f"{show(days)} days"


def drawdown_section(result, data):
    """The "Drawdown screening" report section (only when the screening is on)."""
    from analysis.query import source_line, table
    if not result.get("available"):
        return {"id": "drawdown", "title": "Drawdown screening", "summary": [LABEL + ".", result["note"]],
                "tables": [], "notes": [], "sources": []}
    t_gpd = [v * GALLONS_PER_CUBIC_FOOT for v in result["transmissivity_ft2_day"]]
    inputs = [
        {"item": "Pumping rate (the amount to compare, constant)", "value": show(result["rate_gpd"], 0, "gal/day"),
         "basis": "entered"},
        {"item": "Pumping time", "value": _days_text(result["days"]), "basis": "entered or default"},
        {"item": "Aquifer", "value": result["aquifer"], "basis": "mapped alluvium and nearest large river"},
        {"item": "Transmissivity", "value": f"{_range_text(*t_gpd, 0)} gal/day/ft "
                                            f"({_range_text(*result['transmissivity_ft2_day'], 0)} ft²/day)",
         "basis": result["transmissivity_basis"]},
        {"item": "Storativity", "value": _range_text(*result["storativity"], 2), "basis": result["storativity_basis"]},
        {"item": "River as a fixed water level", "value": "Yes, " + (result["river_name"] or "") if result["river_boundary"]
         else "No", "basis": result["river_source"] or "not used"},
        {"item": "Distance to the river", "value": _range_text(*result["river_distance_ft"], 0, "ft")
         if result["river_distance_ft"] else "not used", "basis": result["river_distance_basis"] or "not used"},
    ]
    well_rows = [{"label": w["label"], "distance_mi": w["distance_mi"],
                  "drop": "across the river: no estimate" if w["across_river"] else _range_text(w["low_ft"], w["high_ft"], 1, "ft"),
                  "water_column_ft": w["water_column_ft"], "depth_ft": w["depth_ft"],
                  "water_level_ft": w["water_level_ft"], "year": w["year"],
                  "note": (f"{w['note']} ({', '.join(w['channels_between'])})." if w.get("note") else "")}
                 for w in result["wells"]]
    ring_rows = [{"feet": r["feet"], "farthest_mi": r["farthest_mi"],
                  "stopped": "Yes" if r["stopped_at_river_or_wall"] else "No"} for r in result["rings"]]
    summary = [LABEL + "."]
    section = result["section"]
    if section:
        summary.append(f"Nearest well record with an estimate: {section['nearest_label']}; estimated drop "
                       f"{_range_text(section['low_ft'], section['high_ft'], 1, 'ft')} after {_days_text(result['days'])}"
                       + (f", with about {show(section['water_column_ft'])} ft of water above its bottom when drilled."
                          if section["water_column_ft"] is not None else "."))
    else:
        summary.append(f"No well record within {show(result['radius_mi'], 1)} miles has an estimate.")
    return {
        "id": "drawdown", "title": "Drawdown screening",
        "summary": summary,
        "tables": [
            table("drawdown_inputs", "Inputs to the screening (every value printed)",
                  [("item", "Input"), ("value", "Value"), ("basis", "Basis")], inputs, ""),
            table("drawdown_wells", f"Estimated drop at each well record within {show(result['radius_mi'], 1)} miles "
                                    "(screening estimate)",
                  [("label", "Well, type as filed"), ("distance_mi", "Miles away"), ("drop", "Estimated drop"),
                   ("water_column_ft", "Water above the bottom when drilled (ft)"), ("depth_ft", "Depth (ft)"),
                   ("water_level_ft", "Water level when drilled (ft)"), ("year", "Year"), ("note", "Note")],
                  well_rows, f"No well records within {show(result['radius_mi'], 1)} miles."),
            table("drawdown_rings", "Rings of equal estimated drop, high end of the range",
                  [("feet", "Drop (ft)"), ("farthest_mi", "Farthest reach (mi)"),
                   ("stopped", "Stopped at the river or the valley wall")], ring_rows, ""),
        ],
        "notes": result["notes"] + [
            "Each range runs from the high transmissivity, high storativity and near river (low end) to the opposite (high end).",
            "The rings are a screening estimate, not an impact zone. They stop where the mapped alluvium ends or at the river.",
            "A well whose straight line from the site crosses another river channel keeps its estimate, with a note: "
            "the method does not account for that channel.",
            "Water above the bottom is the well's depth less its water level, both from the drilling record; it is not today's level.",
            "The river is assumed to keep refilling the aquifer. If the river bed let little water through, the drop would keep growing.",
            "An aquifer test at the site would replace these assumed values.",
        ],
        "sources": [source_line(data, "water_wells/index.json"), source_line(data, "alluvium.geojson")]
                   + ([source_line(data, "rivers.geojson")] if data.get("rivers.geojson") else []),
    }


def drawdown_graphic(result, data):
    """graphics.drawdown (see the graphics contract)."""
    if not result.get("enabled"):
        return {"enabled": False, "label": LABEL,
                "note": "Off: turn on the drawdown screening in the scenario to see it."}
    if not result.get("available"):
        return {"enabled": True, "label": LABEL, "note": result["note"], "assumptions": None, "frame": None,
                "river_line": None, "valley_wall": None, "rings": [], "wells": [], "section": None,
                "source": None, "as_of": None}
    t_gpd = [round(v * GALLONS_PER_CUBIC_FOOT) for v in result["transmissivity_ft2_day"]]
    meta = (data.get("water_wells/index.json") or {}).get("metadata", {})
    river_parts = result["river_parts"]
    return {
        "enabled": True,
        "label": LABEL,
        "assumptions": {
            "transmissivity_gpd_ft": t_gpd,
            "transmissivity_ft2_day": result["transmissivity_ft2_day"],
            "storativity": result["storativity"],
            "days": result["days"],
            "rate_gpd": result["rate_gpd"],
            "aquifer": result["aquifer"],
            "river_boundary": result["river_boundary"],
            "river_distance_ft": result["river_distance_ft"],
            "basis": {"transmissivity": result["transmissivity_basis"], "storativity": result["storativity_basis"],
                      "river_distance": result["river_distance_basis"]},
            "ring_case": "high end: low transmissivity, low storativity, far river",
            "method": METHOD_TEXT,
        },
        # The drawing area; its center (0, 0) is the site.
        "frame": dict(result["frame"], center=[0, 0]),
        # The river's name for the drawing's labels (null when no river is used).
        "river_name": result["river_name"],
        # The river's width is not in the public data; the drawing then uses its own default.
        "river_width_mi": None,
        "river_line": max(river_parts, key=len) if river_parts else None,
        "river_lines": river_parts,
        "valley_wall": result["valley_floor"],
        "valley_wall_lines": result["wall_parts"],
        "rings": [{"feet": r["feet"], "polygon": r["polygon"]} for r in result["rings"]],
        # Each well with its type as a short key ("domestic", "high_yield",
        # "multi_family" or "other"), which picks its symbol in the drawing.
        "wells": [dict({k: w[k] for k in ("label", "x", "y", "distance_mi", "low_ft", "high_ft", "water_column_ft",
                                          "depth_ft", "water_level_ft", "across_river", "channels_between",
                                          "note")},
                       type=TYPE_KEYS.get(w["type"], "other")) for w in result["wells"]],
        "section": result["section"],
        "note": " ".join(result["notes"]) or None,
        "source": "Well records: Missouri Geological Survey (public fields); alluvium: Missouri Geological Survey; "
                  "river: " + (result["river_source"] or "not used"),
        "as_of": meta.get("data_date") or (meta.get("retrieved_utc") or "")[:10] or None,
    }
