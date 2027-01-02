"""
Step 3 helpers: follow the river up and down from the site.

The live national stream network service (USGS NLDI) returns the river as
many short pieces ("flowlines"), not in order. This file puts the pieces in
order, joins them into one line from the top of the upstream trace to the
bottom of the downstream trace, and measures river miles along it.

Each flowline is drawn in the direction the water flows, so the last point
of one piece is the first point of the next piece downstream.
"""

from analysis.geo import distance_miles, line_length_miles, locate_on_line


def pieces_of(flowline_collection):
    """Turn the service's GeoJSON into a list of (reach id, list of points)."""
    pieces = []
    for feature in (flowline_collection or {}).get("features", []):
        geometry = feature.get("geometry") or {}
        coords = geometry.get("coordinates") or []
        if geometry.get("type") == "MultiLineString":
            coords = [point for part in coords for point in part]
        if len(coords) >= 2:
            reach = feature.get("properties", {}).get("nhdplus_comid")
            pieces.append((str(reach), coords))
    return pieces


def _key(point):
    """Round a point so the joins between pieces match exactly."""
    return (round(point[0], 5), round(point[1], 5))


def chain_of(flowline_collection, start_reach):
    """The pieces from the site's reach down, in order, as [(reach id, points)]: each begins where the last one ends."""
    pieces = pieces_of(flowline_collection)
    by_start = {_key(coords[0]): (reach, coords) for reach, coords in pieces}
    following = next((piece for piece in pieces if piece[0] == str(start_reach)), None)
    chain = []
    while following is not None and following not in chain:
        chain.append(following)
        following = by_start.get(_key(following[1][-1]))
    return chain


def _chain_downstream(flowline_collection, start_reach):
    """The same pieces joined into one line."""
    line = []
    for _, coords in chain_of(flowline_collection, start_reach):
        line.extend(coords[1:] if line else coords)
    return line


def _chain_upstream(pieces, start_reach):
    """Start at the site's reach and keep adding the piece that ends where the line begins."""
    by_end = {_key(coords[-1]): coords for reach, coords in pieces}
    start = next((coords for reach, coords in pieces if reach == start_reach), None)
    if start is None:
        return []
    line = list(start)
    used = {id(start)}
    while True:
        before = by_end.get(_key(line[0]))
        if before is None or id(before) in used:
            return line
        used.add(id(before))
        line = list(before[:-1]) + line


def build_river_line(upstream_flowlines, downstream_flowlines, start_reach):
    """
    One ordered line (in the direction of flow) covering the whole trace.

    Returns a dictionary with the line's points and the length, or None when
    the pieces could not be joined.
    """
    start_reach = str(start_reach)
    upstream = _chain_upstream(pieces_of(upstream_flowlines), start_reach)
    downstream = _chain_downstream(downstream_flowlines, start_reach)
    if not upstream or not downstream:
        return None
    # Both chains contain the site's own reach. Join them on it.
    start_reach_points = next(
        coords for reach, coords in pieces_of(downstream_flowlines) if reach == start_reach
    )
    upstream_only = upstream[: len(upstream) - len(start_reach_points)]
    full_line = upstream_only + downstream
    return {"coords": full_line, "length_mi": line_length_miles(full_line)}


def river_miles_from_site(river_line, site_lat, site_lon, lat, lon):
    """
    River miles from the site to a feature along the traced river.

    Negative means upstream, positive means downstream. Also returns how far
    (straight line) the feature sits from the river, so features far from the
    river can be left out.
    """
    site_along, _ = locate_on_line(site_lat, site_lon, river_line["coords"])
    feature_along, away = locate_on_line(lat, lon, river_line["coords"])
    return feature_along - site_along, away


def split_line_at_site(river_line, site_lat, site_lon):
    """The traced line cut in two at the site: (upstream part, downstream part), for the map."""
    coords = river_line["coords"]
    best_index, best_distance = 0, None
    for index, point in enumerate(coords):
        away = distance_miles(site_lat, site_lon, point[1], point[0])
        if best_distance is None or away < best_distance:
            best_index, best_distance = index, away
    return coords[: best_index + 1], coords[best_index:]


def trim_line(coords, max_miles):
    """
    The first max_miles of a line (measured from its first point), for the
    map, so the drawn river matches the trace distance in the report.
    """
    if not coords:
        return coords
    kept = [coords[0]]
    walked = 0.0
    for a, b in zip(coords, coords[1:]):
        step = distance_miles(a[1], a[0], b[1], b[0])
        if walked + step >= max_miles:
            share = (max_miles - walked) / step if step else 0
            kept.append([a[0] + share * (b[0] - a[0]), a[1] + share * (b[1] - a[1])])
            return kept
        kept.append(b)
        walked += step
    return kept
