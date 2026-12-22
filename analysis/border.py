"""
Border and county check: how far each point of the scenario is from the
Missouri state line, which side of the line it is on, which county it is
in, and how far it is from that county's line.

These are measurements only. The tool quotes the statute and gives the
distances; it does not say which part of the law applies.

Lines used
  - State line: site/data/missouri_line.geojson (the detailed Census
    line, generalized to about 10 m).
    If that file is not available, the simplified state outline
    (missouri_outline.geojson) is used and every distance is labeled
    "approximate, simplified line".
  - Counties: site/data/missouri_counties_detailed.geojson (the detailed
    Census county lines, generalized to about 10 m). If not available, the
    simplified county file is used, and labeled the same way.

How a distance is measured
  The state line is a long chain of short straight pieces. The distance
  from a point to the line is the shortest distance to any piece. To keep
  this fast, the pieces are grouped into small bundles with a box around
  each; bundles whose box is farther away than the best distance found so
  far are skipped. Distances are straight-line ("as the crow flies") miles
  on the WGS84 ellipsoid (analysis/geo.py), the same as the rest of the
  survey.
"""

import math

from analysis.geo import distance_miles, features_containing, geometry_bbox, point_in_geometry

BAND_MILES = 30                  # § 640.406.2(1) and .3: thirty miles of the border of the state
NEAR_THRESHOLD_MILES = 1.0       # a point this close to the 30-mile distance gets a "check" flag
NEAR_COUNTY_LINE_MILES = 0.25    # a point this close to a county line gets a "check" flag
BUNDLE_SIZE = 32                 # how many line pieces share one box (a speed setting only)
LINE_FILE = "missouri_line.geojson"
OUTLINE_FILE = "missouri_outline.geojson"
COUNTIES_DETAILED_FILE = "missouri_counties_detailed.geojson"
COUNTIES_FILE = "missouri_counties.geojson"
APPROXIMATE = "approximate, simplified line"


# ---- Lines and boxes --------------------------------------------------------------

def _lines_of(geometry):
    """Every chain of points in a GeoJSON line or polygon (a polygon's rings count as lines)."""
    if not geometry:
        return []
    kind, coords = geometry.get("type"), geometry.get("coordinates") or []
    if kind == "LineString":
        return [coords]
    if kind in ("MultiLineString", "Polygon"):
        return list(coords)
    if kind == "MultiPolygon":
        return [ring for polygon in coords for ring in polygon]
    return []


def build_index(chains):
    """
    Group the line's pieces into bundles with a box around each, so far-away
    bundles can be skipped. Each bundle shares its first point with the
    previous bundle's last point, so no piece is lost between bundles.
    """
    bundles = []
    for chain in chains:
        for start in range(0, max(1, len(chain) - 1), BUNDLE_SIZE):
            part = chain[start:start + BUNDLE_SIZE + 1]
            if len(part) < 2:
                continue
            lons = [p[0] for p in part]
            lats = [p[1] for p in part]
            bundles.append((min(lons), min(lats), max(lons), max(lats), part))
    return bundles


def _box_lower_bound(lat, lon, box):
    """A distance no larger than the distance from the point to anything inside the box (miles)."""
    west, south, east, north = box[:4]
    near_lon = min(max(lon, west), east)
    near_lat = min(max(lat, south), north)
    # 2% less, so the curvature of the earth can never make the box look farther than it is.
    return 0.98 * distance_miles(lat, lon, near_lat, near_lon)


def _closest_on_piece(lat, lon, a, b):
    """
    The closest spot to the point on one straight piece from a to b
    (each [lon, lat]): returns (miles, [lon, lat] of the spot).
    The spot is found on a flat map around the point, then measured as a
    true distance on the WGS84 ellipsoid.
    """
    kx = math.cos(math.radians(lat))  # a degree of longitude is shorter away from the equator
    ax, ay = (a[0] - lon) * kx, a[1] - lat
    bx, by = (b[0] - lon) * kx, b[1] - lat
    dx, dy = bx - ax, by - ay
    length_sq = dx * dx + dy * dy
    share = 0.0 if length_sq == 0 else max(0.0, min(1.0, -(ax * dx + ay * dy) / length_sq))
    spot = [a[0] + share * (b[0] - a[0]), a[1] + share * (b[1] - a[1])]
    return distance_miles(lat, lon, spot[1], spot[0]), spot, share


def _refine(lat, lon, a, b, share):
    """
    Far from the line (tens of miles or more), the flat map can place the
    closest spot slightly off. Search along the piece for the truly closest
    spot (a "golden section" search, which narrows the range step by step).
    """
    def miles_at(t):
        """Miles from the point to the spot a share t (0 to 1) of the way along the piece."""
        return distance_miles(lat, lon, a[1] + t * (b[1] - a[1]), a[0] + t * (b[0] - a[0]))

    low, high = max(0.0, share - 0.5), min(1.0, share + 0.5)
    ratio = (math.sqrt(5) - 1) / 2
    for _ in range(40):
        left = high - ratio * (high - low)
        right = low + ratio * (high - low)
        if miles_at(left) < miles_at(right):
            high = right
        else:
            low = left
    t = (low + high) / 2
    return miles_at(t), [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]


def distance_to_index(lat, lon, bundles):
    """
    Shortest distance (miles) from a point to the line held in bundles, and
    the [lon, lat] of the closest spot on the line. (None, None) if there is
    no line.
    """
    if not bundles:
        return None, None
    order = sorted(bundles, key=lambda bundle: _box_lower_bound(lat, lon, bundle))
    best, best_spot, best_piece = None, None, None
    for bundle in order:
        if best is not None and _box_lower_bound(lat, lon, bundle) > best:
            break  # every remaining bundle is farther away than the best found
        part = bundle[4]
        for a, b in zip(part, part[1:]):
            miles, spot, share = _closest_on_piece(lat, lon, a, b)
            if best is None or miles < best:
                best, best_spot, best_piece = miles, spot, (a, b, share)
    if best is not None and best > 5:
        a, b, share = best_piece
        refined, spot = _refine(lat, lon, a, b, share)
        if refined < best:
            best, best_spot = refined, spot
    return best, best_spot


# ---- The state line ---------------------------------------------------------------

def state_line(data):
    """
    The Missouri state line to measure to: its bundles, the shapes used for
    the inside/outside test, which file it came from, and whether it is the
    simplified (approximate) outline.
    """
    line_file = data.get(LINE_FILE)
    outline_file = data.get(OUTLINE_FILE)
    chosen, name = (line_file, LINE_FILE) if line_file and line_file.get("features") else (outline_file, OUTLINE_FILE)
    if not chosen or not chosen.get("features"):
        return None
    chains = [chain for f in chosen["features"] for chain in _lines_of(f.get("geometry"))]
    polygons = [f["geometry"] for f in chosen["features"]
                if (f.get("geometry") or {}).get("type") in ("Polygon", "MultiPolygon")]
    # A detailed line file may hold only lines. A closed line (first
    # point equals last point) still works for the inside/outside test.
    closed_rings = [chain for chain in chains if len(chain) > 3 and chain[0] == chain[-1]]
    if not polygons and closed_rings:
        polygons = [{"type": "Polygon", "coordinates": [ring]} for ring in closed_rings]
    if not polygons and outline_file and outline_file.get("features"):
        polygons = [f["geometry"] for f in outline_file["features"] if f.get("geometry")]
    metadata = chosen.get("metadata", {})
    return {
        "bundles": build_index(chains),
        "polygons": polygons,
        "file": name,
        "approximate": name != LINE_FILE,
        "source": metadata.get("source") or "Missouri state line",
        "as_of": metadata.get("data_date") or (metadata.get("retrieved_utc") or "")[:10] or None,
    }


def counties_in_use(data):
    """The county file to use (the detailed one if available), its name, and whether it is the simplified one."""
    detailed = data.get(COUNTIES_DETAILED_FILE)
    if detailed and detailed.get("features"):
        return detailed["features"], COUNTIES_DETAILED_FILE, False
    return (data.get(COUNTIES_FILE) or {}).get("features", []), COUNTIES_FILE, True


def inside_missouri(lat, lon, line, data):
    """
    True when the point is inside Missouri: inside the state line's shape,
    or inside a Missouri county (the two are drawn a little differently, so
    a point inside either counts; the data files use the same rule).
    """
    if line and any(point_in_geometry(lon, lat, polygon) for polygon in line["polygons"]):
        return True
    counties, _, _ = counties_in_use(data)
    return bool(features_containing(lon, lat, counties))


# ---- Counties ------------------------------------------------------------------------

def county_of(lat, lon, data):
    """
    The county a point is in, from the detailed Census counties when
    available. A point exactly on a simplified line may fall in no county,
    so the simplified file also looks about 100 m around the point (as the
    site location step does). Returns (county feature or None, file name,
    is_simplified).
    """
    counties, name, simplified = counties_in_use(data)
    hits = features_containing(lon, lat, counties)
    if hits:
        return hits[0], name, simplified
    if simplified:
        for dlat, dlon in ((0.001, 0), (-0.001, 0), (0, 0.001), (0, -0.001)):
            hits = features_containing(lon + dlon, lat + dlat, counties)
            if hits:
                return hits[0], name, simplified
    return None, name, simplified


def _county_index(feature):
    """The county's lines in bundles (kept on the feature, so each county is prepared once)."""
    if "_line_index" not in feature:
        feature["_line_index"] = build_index(_lines_of(feature.get("geometry")))
    return feature["_line_index"]


def county_lines(lat, lon, data):
    """
    County facts for one point: the county, the distance to its nearest
    county line, the nearest other Missouri county and its distance, and
    whether the nearest line is also the state line.
    """
    county, file_name, simplified = county_of(lat, lon, data)
    if county is None:
        return {"county": None, "geoid": None, "county_line_miles": None, "near_county_line": False,
                "nearest_other_county": None, "nearest_other_miles": None, "line_is_state_line": None,
                "file": file_name, "approximate": simplified}
    line_miles, _ = distance_to_index(lat, lon, _county_index(county))
    counties, _, _ = counties_in_use(data)
    other_best, other_name = None, None
    for other in counties:
        if other is county or not other.get("geometry"):
            continue
        bundles = _county_index(other)
        if not bundles:
            continue
        # Skip counties whose box is clearly farther than what has been found.
        reach = (other_best if other_best is not None else (line_miles or 0) + 5)
        if "_bbox" not in other:
            other["_bbox"] = geometry_bbox(other["geometry"])
        if _box_lower_bound(lat, lon, other["_bbox"]) > reach:
            continue
        miles, _ = distance_to_index(lat, lon, bundles)
        if miles is not None and (other_best is None or miles < other_best):
            other_best, other_name = miles, other["properties"].get("name")
    # If the nearest other county is clearly farther than the nearest county
    # line, that line is the state line (a river or a survey line with another state).
    on_state_line = other_best is None or (line_miles is not None and other_best > line_miles + 0.05)
    return {
        "county": county["properties"].get("name"),
        "geoid": county["properties"].get("geoid"),
        "county_line_miles": line_miles,
        "near_county_line": line_miles is not None and line_miles <= NEAR_COUNTY_LINE_MILES,
        "nearest_other_county": other_name,
        "nearest_other_miles": other_best,
        "line_is_state_line": on_state_line,
        "file": file_name,
        "approximate": simplified,
    }


# ---- All points of the scenario ---------------------------------------------------------

def check_points(points, data):
    """
    Measure every scenario point. Returns a dictionary with one entry per
    point (in the order given), the line used, and notes. Points other than
    the end use that fall outside Missouri are listed in "outside" so the
    survey can stop with a plain message.
    """
    line = state_line(data)
    results, outside = [], []
    for point in points:
        lat, lon = point["lat"], point["lon"]
        miles, spot = distance_to_index(lat, lon, line["bundles"]) if line else (None, None)
        inside = inside_missouri(lat, lon, line, data)
        county = county_lines(lat, lon, data) if inside else {
            "county": None, "geoid": None, "county_line_miles": None, "near_county_line": False,
            "nearest_other_county": None, "nearest_other_miles": None, "line_is_state_line": None,
            "file": None, "approximate": None}
        results.append({
            **point,
            "miles_to_line": miles,
            "line_point": spot,
            "inside_missouri": inside,
            "near_threshold": miles is not None and abs(miles - BAND_MILES) <= NEAR_THRESHOLD_MILES,
            **county,
        })
        if point["role"] == "withdrawal" and not inside:
            outside.append(point["label"])
    end_use = next((r for r in results if r["role"] == "end_use"), None)
    main = results[0] if results else None
    between = (distance_miles(main["lat"], main["lon"], end_use["lat"], end_use["lon"])
               if main and end_use else None)
    _, county_file, county_simplified = counties_in_use(data)
    return {
        "points": results,
        "outside": outside,
        "line_file": line["file"] if line else None,
        "line_approximate": line["approximate"] if line else None,
        "line_source": line["source"] if line else None,
        "line_as_of": line["as_of"] if line else None,
        "county_file": county_file,
        "county_approximate": county_simplified,
        "main_to_end_use_miles": between,
    }


# ---- Report section and graphic -------------------------------------------------------------

def _yes_no(value):
    """Yes / No for a table, or "not available"."""
    return "not available" if value is None else ("Yes" if value else "No")


def scenario_section(scenario, result, data):
    """
    The "Scenario and border" section: the scenario as described, then every
    point's distance to the state line and its county. Distances only; the
    statute is quoted, and nothing says which part of it applies.
    """
    from analysis.evidence import QUOTES
    from analysis.query import show, source_line, table
    amount = scenario["amount_gpd"]
    inputs = [
        {"item": "Amount to compare", "value": (f"{show(amount)} gallons per day ({show(scenario['amount_cfs'], 2)} cfs)"
                                               if amount is not None else "not entered")},
        {"item": "Peak rate", "value": (f"{show(scenario['peak_gpm'])} gallons per minute ({show(scenario['peak_cfs'], 2)} cfs)"
                                       if scenario["peak_gpm"] is not None else "not entered")},
        {"item": "Months of use", "value": scenario["months_text"]},
        {"item": "Source, as described", "value": scenario["source_type_text"]},
        {"item": "Transport, as described", "value": scenario["transport_text"]},
        {"item": "End use, as described", "value": scenario["end_use_description"] or "not entered"},
        {"item": "Withdrawal points", "value": str(sum(1 for p in scenario["points"] if p["role"] == "withdrawal"))},
    ]
    if result["main_to_end_use_miles"] is not None:
        inputs.append({"item": "Straight line, Withdrawal 1 to the end use",
                       "value": show(result["main_to_end_use_miles"], 1, "miles")})
    rows = []
    for point in result["points"]:
        other = ("the state line" if point.get("line_is_state_line") else point.get("nearest_other_county"))
        rows.append({
            "label": point["label"], "lat": round(point["lat"], 5), "lon": round(point["lon"], 5),
            "inside": _yes_no(point["inside_missouri"]),
            "miles_to_line": round(point["miles_to_line"], 2) if point["miles_to_line"] is not None else None,
            "near_threshold": "Yes: check with a survey-grade line" if point["near_threshold"] else "No",
            "county": point.get("county") or ("outside Missouri" if not point["inside_missouri"] else "not available"),
            "county_line_miles": (round(point["county_line_miles"], 2)
                                  if point.get("county_line_miles") is not None else None),
            "nearest_other": other or ("outside Missouri" if not point["inside_missouri"] else "not available"),
            "near_county_line": "Yes: check against a survey-grade line" if point.get("near_county_line") else "No",
        })
    line_name = "Missouri state line" + (f" ({APPROXIMATE})" if result["line_approximate"] else "")
    county_name = "Counties" + (f" ({APPROXIMATE})" if result["county_approximate"]
                                else ", detailed Census lines generalized to about 10 m")
    summary = []
    for point in result["points"]:
        side = "inside Missouri" if point["inside_missouri"] else "outside Missouri"
        summary.append(f"{point['label']}: {side}, {show(point['miles_to_line'], 1)} miles from the state line"
                       + (f", in {point['county']}" if point.get("county") else "") + ".")
    if result["line_approximate"]:
        summary.append("Distances use the simplified state outline: approximate, simplified line.")
    notes = [
        f"§ 640.406.2(1): “{QUOTES['.2(1)']}”",
        f"§ 640.406.3: “{QUOTES['.3']}”",
        f"The band is {BAND_MILES} miles on each side of the state line. A point within {show(NEAR_THRESHOLD_MILES, 0)} mile "
        f"of {BAND_MILES} miles, or within {NEAR_COUNTY_LINE_MILES} mile of a county line, is flagged for a check with a "
        "survey-grade line; Census lines are not legal land descriptions.",
        "Distances are straight-line miles on the WGS84 ellipsoid to the nearest point of the line.",
    ]
    if sum(1 for p in scenario["points"] if p["role"] == "withdrawal") > 1:
        notes.append(f"§ 640.406.7: “{QUOTES['.7']}”")
    notes += scenario["notes"]
    sources = [source_line(data, result["line_file"])] if result["line_file"] else []
    sources.append(source_line(data, result["county_file"]))
    return {
        "id": "scenario", "title": "Scenario and border",
        "summary": summary,
        "tables": [
            table("scenario", "The scenario, as described", [("item", "Item"), ("value", "Value")], inputs, ""),
            table("border_points", f"Distance to the {line_name}, and county ({county_name.lower()})",
                  [("label", "Point"), ("lat", "Latitude"), ("lon", "Longitude"), ("inside", "Inside Missouri"),
                   ("miles_to_line", "Miles to the state line"), ("near_threshold", f"Within 1 mile of {BAND_MILES} miles"),
                   ("county", "County"), ("county_line_miles", "Miles to the nearest county line"),
                   ("nearest_other", "Nearest line is with"), ("near_county_line", "Within 0.25 mile of a county line")],
                  rows, ""),
        ],
        "notes": notes,
        "sources": sources,
    }


def border_graphic(result):
    """graphics.border (see the graphics contract)."""
    # nearest_other_county: the county on the other side of the nearest
    # county line (or null), so the ruler's table can name it.
    keep = ("label", "role", "lat", "lon", "miles_to_line", "inside_missouri", "near_threshold",
            "county", "county_line_miles", "near_county_line", "nearest_other_county", "line_is_state_line",
            "line_point")
    points = []
    for point in result["points"]:
        item = {key: point.get(key) for key in keep}
        item["county_line_miles"] = point.get("county_line_miles")
        item["near_county_line"] = bool(point.get("near_county_line"))
        points.append(item)
    note = APPROXIMATE[0].upper() + APPROXIMATE[1:] + ": the detailed Census state line (generalized to about 10 m) was not available." \
        if result["line_approximate"] else None
    return {
        "band_miles": BAND_MILES,
        "points": points,
        "main_to_end_use_miles": result["main_to_end_use_miles"],
        "line_approximate": result["line_approximate"],
        "note": note,
        "source": (result["line_source"] or "Missouri state line") + "; counties: U.S. Census Bureau",
        "as_of": result["line_as_of"],
    }
