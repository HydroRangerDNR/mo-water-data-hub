"""
The point query: steps 1 to 8, turning a site and its search settings into
a site report.

How it is used
  1. files_needed() lists which data files the web page should download.
  2. The web page downloads them, plus the live river trace and readings,
     and passes everything to run_query().
  3. run_query() returns the report as plain data (sections, summaries,
     tables, sources), which the page shows on screen and prints to PDF.

Rule used throughout: a value that is missing stays None and is shown as
"not available". It is never turned into zero.
"""

import json
import math
from datetime import date

from analysis.geo import distance_miles, features_containing, locate_on_line
from analysis.grid import cells_near
from analysis.trace import build_river_line, chain_of, river_miles_from_site, split_line_at_site, trim_line
from analysis.words import GALLONS_PER_DAY_PER_CFS

# ---- Settings (in one place so a reviewer can find them) ------------------

PRIVATE_WELL_GALLONS_PER_PERSON = 100  # household use per person per day (query step 7)
RIVER_CORRIDOR_MILES = 0.5             # a 1-mile-wide corridor: half a mile each side of the traced river
GAGE_NEAR_RIVER_MILES = 1.0            # a gage must sit this close to the line, and a plant that names the river as its source
AT_JOIN_MILES = 0.05                   # a place this close above the spot where two rivers meet is at it
TRACE_REQUEST_MARGIN = 1.3             # ask the trace service for 30% extra river, then cut it at the exact distance
NEAREST_OBS_WELLS_SHOWN = 3            # how many nearby observation wells to list when none is in the radius
NEAREST_OBS_WELL_MAX_MILES = 25        # how far to look for an observation well if none is in the radius
LAKE_MATCH_MILES = 2.0                 # a Corps release record and a lake on the Lakes tab are the same project when this close
DEFAULT_RADIUS_MILES = 2
DEFAULT_TRACE_MILES = 30
RADIUS_LIMITS = (0.5, 5)
TRACE_LIMITS = (5, 100)
TOWNS_FILE = "../drawdown/data/places.json"
TOWN_MILES = 15                        # the town nearest the point is named when it is this close
TOWN_PEOPLE = 200                      # and has at least this many people, so that a reader may know it
MISSOURI_BOX = {"south": 35.99, "north": 40.62, "west": -95.78, "east": -89.09}

# Statewide files every query reads.
STATEWIDE_FILES = [
    "manifest.json",
    "missouri_counties.geojson", "watersheds_huc8.geojson", "watersheds_huc12.geojson",
    "aquifers.geojson", "alluvium.geojson", "service_areas.geojson",
    "drought.geojson", "drought_by_county.json",
    "streamgages.geojson", "obs_wells.geojson", "dams.geojson", "corps_reservoirs.json",
    # Lake percent full, read from the same file as the Lakes tab so the two always agree.
    "lakes.geojson",
    "power_plants.geojson", "pws_by_county.json", "water_wells_public_by_county.json",
    "losing_streams.geojson",
    # The state line, for every point's distance to it (analysis/border.py). When the
    # detailed Census line (missouri_line.geojson, generalized to about 10 m; optional) is
    # published, that is used instead.
    "missouri_outline.geojson",
]
# Large point layers split into grid squares (see analysis/grid.py).
GRID_LAYERS = ["water_wells", "population_blocks", "karst"]
# Well records are counted by distance band out to this many miles (analysis/wells.py),
# so their grid squares are downloaded for this distance even when the radius is smaller.
WELL_BAND_MILES = 10
# Files the survey uses when they are published, and reads "not available" without.
# A missing optional file never stops the query.
OPTIONAL_FILES = [
    "missouri_line.geojson",               # detailed Census state line, generalized to about 10 m
                                           # (else the simplified outline, labeled)
    "missouri_counties_detailed.geojson",  # detailed Census county lines, generalized to about 10 m
                                           # (else the simplified counties, labeled)
    "gage_statistics.json",                # monthly flow percentiles and record lows by gage
    "gage_low_flow.json",                  # 7-day, 10-year low flows from the gages' daily records
    "navigation_targets.json",             # Missouri River navigation flow targets
    "drought_declarations.json",           # governor's drought declarations (section 640.406.12)
    "rivers.geojson",                      # named river lines, for the name of the river at the point
    TOWNS_FILE,                            # towns (Census Bureau), for the town nearest the point (the
                                           # Drawdown tool's file; not in the offline copy)
]

NOT_AVAILABLE = "not available"


# ---- Small formatting helpers ---------------------------------------------

MINUS = "\u2212"  # a true minus sign, as the data tabs use; screen readers say "minus"
MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def percent_text(value):
    """
    A percent (already rounded to 3 significant figures) as plain digits,
    never in scientific notation: 0.00447 stays "0.00447". Missing reads
    "not available".
    """
    if value is None:
        return NOT_AVAILABLE
    if isinstance(value, str):
        return value
    from decimal import Decimal
    return format(Decimal(repr(float(value))).normalize(), "f")


def show(value, decimals=0, unit=""):
    """A number as text with commas, or "not available" when it is missing."""
    if value is None:
        return NOT_AVAILABLE
    if value != 0 and round(value, decimals) == 0:
        # A small real value (such as 0.29) must not print as "0".
        text = f"{value:.2g}"
    else:
        text = f"{value:,.{decimals}f}"
    if text.startswith("-"):
        text = MINUS + text[1:]
    return f"{text} {unit}".strip()


def day_text(iso):
    """
    A date for sentences, such as "Dec 15, 2026": the same style the data
    tabs use, so a date reads the same everywhere on the site. Accepts
    YYYY-MM-DD or a longer ISO time (only the date part is used). Missing
    gives "not available"; text that is not a date is returned as it is.
    """
    if not iso:
        return NOT_AVAILABLE
    try:
        day = date.fromisoformat(str(iso)[:10])
    except ValueError:
        return str(iso)
    return f"{MONTHS[day.month - 1]} {day.day}, {day.year}"


def table(table_id, caption, columns, rows, empty_text):
    """
    One results table. columns is a list of (key, label) pairs; each row is a
    dictionary keyed the same way. empty_text is shown when there are no rows.
    """
    return {
        "id": table_id,
        "caption": caption,
        "columns": [{"key": key, "label": label} for key, label in columns],
        "rows": rows,
        "empty": empty_text,
    }


def source_line(data, filename):
    """Name, publisher and date of a data file, for the sources list."""
    metadata = (data.get(filename) or {}).get("metadata", {})
    return {
        "name": metadata.get("source", filename),
        "publisher": metadata.get("publisher"),
        "data_date": metadata.get("data_date"),
        "retrieved": (metadata.get("retrieved_utc") or "")[:10] or None,
    }


def features(data, filename):
    """The list of map features in a GeoJSON data file (empty if the file is missing)."""
    return (data.get(filename) or {}).get("features", [])


def point_of(feature):
    """(lat, lon) of a point feature."""
    lon, lat = feature["geometry"]["coordinates"][:2]
    return lat, lon


# ---- Step 0: which files to download ----------------------------------------

def trace_request_km(trace_mi):
    """
    How far (in kilometers) the web page should ask the river trace service to
    follow the river. The site sits partway along its own river reach, so a
    little extra is requested and the result is cut at exactly trace_mi river
    miles in step 3.
    """
    return round(float(trace_mi) * 1.609344 * TRACE_REQUEST_MARGIN, 2)


def _grid_miles(layer, radius_mi):
    """How far around the site a grid layer is read: the radius, or 10 miles for well records."""
    return max(radius_mi, WELL_BAND_MILES) if layer == "water_wells" else radius_mi


def required_files(lat, lon, radius_mi, grid_indexes):
    """The files the query cannot run without: the statewide files and the grid squares."""
    wanted = list(STATEWIDE_FILES)
    for layer in GRID_LAYERS:
        index = grid_indexes.get(layer) or {}
        existing = index.get("cells", {})
        for key in cells_near(lat, lon, _grid_miles(layer, radius_mi)):
            if key in existing:
                wanted.append(f"{layer}/{key}.json")
    return wanted


def files_needed(lat, lon, radius_mi, grid_indexes, scenario=None):
    """
    The data files the web page must download for this query.

    grid_indexes: {layer name: that layer's index.json}. Only grid squares
    that exist in a layer's index are requested (squares with no records
    are never written). Well records are requested out to 10 miles for the
    distance bands.

    The list ends with the optional files (OPTIONAL_FILES). The page
    downloads what it can; a missing optional file reads "not available".
    """
    return required_files(lat, lon, radius_mi, grid_indexes) + list(OPTIONAL_FILES)


def history_files_needed(data, live):
    """
    The daily flow history files (history/gages/<id>.json, the Streamflow
    tab's chart files) for the active streamgages the river trace found.
    The web page downloads these after the trace and before run_query; each
    is optional (the flow chart then has no line).
    """
    from analysis import rivers
    nldi = (live or {}).get("nldi") or {}
    active = {f["properties"]["id"] for f in features(data, "streamgages.geojson") if f["properties"].get("active")}
    found = []
    for key in ("um_sites", "dm_sites"):
        for site in (nldi.get(key) or {}).get("features", []):
            site_id = site.get("properties", {}).get("identifier")
            if site_id in active and site_id not in found:
                found.append(site_id)
    # The gages beside the river that the service's lists leave out: the query may use one.
    river = build_river_line(nldi.get("um_flowlines"), nldi.get("dm_flowlines"), nldi.get("comid"))
    found += [gage["properties"]["id"] for gage in rivers.unlisted_gages(river, nldi, data)] if river else []
    return [f"history/gages/{site_id}.json" for site_id in sorted(found)]


def missing_files(req, data):
    """
    The data files this query needs that are not in data. The web page
    passes in what it downloaded; anything listed here failed to load.
    Optional files are not checked (they read "not available" instead).
    """
    indexes = {layer: data.get(f"{layer}/index.json") for layer in GRID_LAYERS}
    missing = [layer + "/index.json" for layer, index in indexes.items() if not index]
    wanted = required_files(req["lat"], req["lon"], req["radius_mi"], {k: v for k, v in indexes.items() if v})
    missing += [name for name in wanted if name not in data]
    return missing


def grid_rows(data, layer, lat, lon, radius_mi):
    """Every row of a grid layer within radius_mi of the site, as dictionaries."""
    index = data.get(f"{layer}/index.json") or {}
    fields = index.get("fields", [])
    found = []
    for key in cells_near(lat, lon, radius_mi):
        square = data.get(f"{layer}/{key}.json")
        if not square:
            continue
        for row in square["rows"]:
            record = dict(zip(fields, row))
            miles = distance_miles(lat, lon, record["lat"], record["lon"])
            if miles <= radius_mi:
                record["dist_mi"] = miles
                found.append(record)
    return found


# ---- Step 1: the scenario ---------------------------------------------------

def step1_request(request):
    """
    Check the inputs and convert gallons per day to cubic feet per second.
    The rest of the scenario (more withdrawal points, end use, peak rate,
    months, source and transport as described, drawdown settings) is read
    by analysis/scenario.py and kept in req["scenario"].
    """
    from analysis.scenario import read_scenario
    lat, lon = float(request["lat"]), float(request["lon"])
    problems = []
    if not (MISSOURI_BOX["south"] <= lat <= MISSOURI_BOX["north"]
            and MISSOURI_BOX["west"] <= lon <= MISSOURI_BOX["east"]):
        problems.append("The site must be inside Missouri.")
    radius = float(request.get("radius_mi") or DEFAULT_RADIUS_MILES)
    trace = float(request.get("trace_mi") or DEFAULT_TRACE_MILES)
    radius = min(max(radius, RADIUS_LIMITS[0]), RADIUS_LIMITS[1])
    trace = min(max(trace, TRACE_LIMITS[0]), TRACE_LIMITS[1])
    gpd = request.get("gpd")
    gpd = float(gpd) if gpd not in (None, "") else None
    cfs = gpd / GALLONS_PER_DAY_PER_CFS if gpd is not None else None
    scenario, scenario_problems = read_scenario(request, lat, lon, gpd)
    problems += scenario_problems
    return {"lat": lat, "lon": lon, "radius_mi": radius, "trace_mi": trace,
            "gpd": gpd, "cfs": cfs, "problems": problems, "scenario": scenario}


# ---- Step 2: what the point sits in -------------------------------------

def step2_locate(req, data):
    """Point-in-polygon look-ups: county, watershed, aquifer, alluvium, public water, drought."""
    lat, lon = req["lat"], req["lon"]

    def first(filename):
        """The properties of the first shape in this file that holds the site, or None."""
        hits = features_containing(lon, lat, features(data, filename))
        return hits[0]["properties"] if hits else None

    # The county comes from the detailed Census county lines when they are
    # published (the border check uses the same file), else the simplified ones.
    detailed = features_containing(lon, lat, features(data, "missouri_counties_detailed.geojson"))
    county = detailed[0]["properties"] if detailed else first("missouri_counties.geojson")
    if county is None:
        # Simplified county lines can miss a point that sits right on the
        # state line or a river boundary. Look about 100 m around it.
        for dlat, dlon in ((0.001, 0), (-0.001, 0), (0, 0.001), (0, -0.001)):
            hits = features_containing(lon + dlon, lat + dlat, features(data, "missouri_counties.geojson"))
            if hits:
                county = hits[0]["properties"]
                break
    huc8 = first("watersheds_huc8.geojson")
    huc12 = first("watersheds_huc12.geojson")
    aquifer = first("aquifers.geojson")
    in_alluvium = bool(features_containing(lon, lat, features(data, "alluvium.geojson")))
    systems = [f["properties"] for f in features_containing(lon, lat, features(data, "service_areas.geojson"))]
    drought_hit = first("drought.geojson")

    aquifer_name = aquifer.get("aquifer") if aquifer else None
    if aquifer_name and aquifer_name.lower().startswith("other rocks"):
        aquifer_name = "No principal aquifer mapped at the surface"

    return {
        "county": county,
        "huc8": huc8,
        "huc12": huc12,
        "aquifer": aquifer_name,
        "rock_type": aquifer.get("rock_type") if aquifer else None,
        "in_alluvium": in_alluvium,
        "service_areas": systems,
        "town": nearest_town(lat, lon, data),
        # Drought categories D0 to D4. No polygon means no drought.
        "drought_dm": drought_hit.get("dm") if drought_hit else None,
        "drought_map_date": (data.get("drought.geojson") or {}).get("metadata", {}).get("data_date"),
    }


def nearest_town(lat, lon, data):
    """The nearest town a reader may know, as {"name", "miles" to its center point}, or None."""
    towns = [(distance_miles(lat, lon, row[2], row[3]), row[0]) for row in _towns(data) if (row[5] or 0) >= TOWN_PEOPLE]
    away, name = min(towns, default=(None, None))
    return {"name": name, "miles": away} if name and away <= TOWN_MILES else None


def miles_to_town(name, lat, lon, data):
    """How far the center of the town with this name is (the town in a gage's name), or None when the towns file has none near."""
    away = min((distance_miles(lat, lon, row[2], row[3]) for row in _towns(data) if row[0].casefold() == name.casefold()), default=None)
    return away if away is not None and away <= TOWN_MILES else None


def _towns(data):
    """The towns of the towns file, as its rows: name, kind, lat, lon, county, people."""
    return [row for row in (data.get(TOWNS_FILE) or {}).get("rows", []) if row[1] == "town"]


# ---- Step 3: trace the river --------------------------------------------

def step3_trace(req, data, live):
    """
    Join the live river trace, then list active streamgages, dams and power
    plants along it, with river miles from the site. Each one says whether it
    is on the site's own river (analysis/rivers.py).
    """
    from analysis import rivers, springs
    nldi = (live or {}).get("nldi") or {}
    if not nldi.get("comid") or nldi.get("error"):
        # no_stream: the service answered, and no stream drains the point. offline: it was never asked, with no internet.
        return {"available": False, "no_stream": bool(nldi.get("no_stream")), "offline": bool(nldi.get("offline")), "reason": nldi.get("error") or "The river trace did not run.",
                "rows": [], "river_name": None}

    river = build_river_line(nldi.get("um_flowlines"), nldi.get("dm_flowlines"), nldi["comid"])
    if river is None:
        return {"available": False, "reason": "The river pieces could not be joined.",
                "rows": [], "river_name": None}

    lat, lon = req["lat"], req["lon"]
    up_line, down_line = split_line_at_site(river, lat, lon)
    rows = []

    def add(layer, name, ident, flat, flon, extra, near_miles=RIVER_CORRIDOR_MILES):
        """
        Add one feature to the trace list if it sits on the traced river:
        within near_miles of the river line (straight line), and within the
        trace distance along the river. Records its river miles from the site.
        """
        miles, away = river_miles_from_site(river, lat, lon, flat, flon)
        if away > near_miles:
            return
        if abs(miles) > req["trace_mi"]:
            return
        rows.append({
            "layer": layer, "name": name, "id": ident, "lat": flat, "lon": flon,
            "where": "Upstream" if miles < 0 else "Downstream",
            "river_mi": abs(miles),
            "dist_mi": distance_miles(lat, lon, flat, flon),
            **extra,
        })

    # Streamgages: the trace service lists every USGS site on the river; keep
    # only active gages that measure flow (the ones in the gage file).
    # If the list of USGS sites along the river did not arrive, the number
    # of gages is unknown (not zero).
    gages_known = not nldi.get("sites_failed")
    gages = {f["properties"]["id"]: f for f in features(data, "streamgages.geojson")}
    trace_site_ids = set()
    for key in ("um_sites", "dm_sites"):
        for site in (nldi.get(key) or {}).get("features", []):
            trace_site_ids.add(site.get("properties", {}).get("identifier"))
    for site_id in sorted(trace_site_ids):
        gage = gages.get(site_id)
        if gage and gage["properties"].get("active"):
            glat, glon = point_of(gage)
            add("gage", gage["properties"]["name"], site_id, glat, glon,
                {"props": gage["properties"]}, near_miles=GAGE_NEAR_RIVER_MILES)

    for dam in features(data, "dams.geojson"):
        dlat, dlon = point_of(dam)
        if distance_miles(lat, lon, dlat, dlon) <= req["trace_mi"] + RIVER_CORRIDOR_MILES:
            add("dam", dam["properties"]["name"], dam["properties"]["nid"], dlat, dlon,
                {"props": dam["properties"]})

    lines = rivers.named_lines(data, [*river["coords"], [lon, lat]])
    own = rivers.river_under(chain_of(nldi["dm_flowlines"], nldi["comid"])[0][1], lines)
    joins, all_joins = rivers.joins_below(river, nldi, live, lines, lat, lon)
    joins, side_channel = rivers.without_side_channel(joins, own, nldi.get("reach_name"))
    rivers.mark_gages(rows, nldi, live, joins, all_joins, side_channel)
    away_mi = locate_on_line(lat, lon, river["coords"])[1]
    name = rivers.name_river(req, lines, rows, nldi.get("reach_name"), (live or {}).get("reach_drainage_sqmi"), own,
                             {j["river"] for j in joins if j["river"]}, away_mi)
    # Gages on this river that the service's lists leave out (its lists may not have loaded at all).
    listed = len(rows)
    for gage in rivers.unlisted_gages(river, nldi, data):
        near_miles = rivers.near_enough(gage["properties"]["name"], name)
        if near_miles is not None:
            add("gage", gage["properties"]["name"], gage["properties"]["id"], *point_of(gage),
                {"props": gage["properties"], "same_river": True}, near_miles=near_miles)
    for row in rows[listed:]:
        rivers.name_gage(row)
    if not name:
        rows[listed:], name = rivers.spring_it_runs_from(rows[listed:], joins)

    def past(mile):
        """True where the traced line, this many river miles from the site, has run into a bigger river."""
        return any(join["river_mi"] <= mile + AT_JOIN_MILES for join in joins)
    # The closed gages and the big springs that the low flow at the site is worked out with (analysis/low_flow.py).
    closed = [rivers.closed_gage_row(req, *found) for found in springs.closed_gages_on(river, req, past) if found[2] < 0 or all_joins]

    # A plant that names one of these rivers as its water source may stand a little farther from the line: the
    # Mississippi is a mile wide, and the line runs down its middle.
    on_trace = rivers.rivers_on_trace(name, joins, [r for r in rows if r["layer"] == "gage"])
    for plant in features(data, "power_plants.geojson"):
        plat, plon = point_of(plant)
        if distance_miles(lat, lon, plat, plon) <= req["trace_mi"] + GAGE_NEAR_RIVER_MILES:
            add("plant", plant["properties"]["name"], plant["properties"]["plant_id"], plat, plon, {"props": plant["properties"]},
                near_miles=GAGE_NEAR_RIVER_MILES if rivers.water_source(plant["properties"], on_trace) else RIVER_CORRIDOR_MILES)
    rivers.mark_features(rows, joins, all_joins, name)
    rows.sort(key=lambda r: (r["layer"], r["where"] != "Upstream", r["river_mi"]))
    up_line = trim_line(list(reversed(up_line)), req["trace_mi"])[::-1]
    down_line = trim_line(down_line, req["trace_mi"])
    return {
        "available": True,
        "gages_known": gages_known,
        "comid": nldi["comid"],
        "river_name": name,
        "river": rivers.describe_river(name, rows, joins, away_mi, side_channel),
        # Where this river runs into a bigger one: {"river_mi", "river": name or None}, nearest first.
        "joins": [j for j in joins if j["river_mi"] <= req["trace_mi"]],
        # A gage at the point that could not be placed on this river or off it: {"name", "id"}, or None.
        "unmatched_gage": rivers.unmatched_gage(req, rows, data, away_mi, name),
        "up_line": up_line,
        "down_line": down_line,
        "rows": rows,
        "closed_gages": closed,
        "springs": springs.springs_joining(river, req, past),
    }


# ---- Step 4: search the radius ----------------------------------------------

def step4_radius(req, data, line_miles=None):
    """
    Everything inside the radius, with straight-line distances. line_miles is
    the point's distance to the state line, when it is known.
    """
    lat, lon, radius = req["lat"], req["lon"], req["radius_mi"]

    def points_within(filename, max_miles=radius):
        """Every point in this file within max_miles of the site, as (miles, feature), nearest first."""
        found = []
        for feature in features(data, filename):
            flat, flon = point_of(feature)
            miles = distance_miles(lat, lon, flat, flon)
            if miles <= max_miles:
                found.append((miles, feature))
        return sorted(found, key=lambda pair: pair[0])

    karst = grid_rows(data, "karst", lat, lon, radius)
    return {
        "missouri_share": share_of_radius_in_missouri(data, lat, lon, radius, line_miles),
        "blocks": grid_rows(data, "population_blocks", lat, lon, radius),
        "wells": grid_rows(data, "water_wells", lat, lon, radius),
        "springs": [k for k in karst if k["kind"] == "spring"],
        "sinkholes": [k for k in karst if k["kind"] == "sinkhole"],
        "losing_streams": [f for f in features(data, "losing_streams.geojson")
                           if _line_within(f, lat, lon, radius)],
        "gages": points_within("streamgages.geojson"),
        "obs_wells": points_within("obs_wells.geojson"),
        "obs_wells_wide": points_within("obs_wells.geojson", NEAREST_OBS_WELL_MAX_MILES),
        "obs_wells_data_date": (data.get("obs_wells.geojson") or {}).get("metadata", {}).get("data_date"),
        "dams": points_within("dams.geojson"),
        "plants": points_within("power_plants.geojson"),
    }


def share_of_radius_in_missouri(data, lat, lon, radius, line_miles=None):
    """
    About what share (0 to 1) of the search circle lies in Missouri. People,
    well records, karst and service areas come from Missouri-only sources,
    so near the state line their counts cover the Missouri part only.

    A state line farther away than the radius means the whole circle is in
    Missouri. Otherwise a grid of about 300 test points spread evenly over the
    circle is checked, against the detailed county lines when they are there
    (the simplified ones leave gaps along rivers).
    """
    if line_miles is not None and line_miles >= radius:
        return 1.0
    counties = features(data, "missouri_counties_detailed.geojson") or features(data, "missouri_counties.geojson")
    steps = 20
    inside = total = 0
    lat_step = radius / 69.0 / (steps / 2)
    lon_step = lat_step / max(0.2, math.cos(math.radians(lat)))
    for i in range(-steps // 2, steps // 2 + 1):
        for j in range(-steps // 2, steps // 2 + 1):
            plat, plon = lat + i * lat_step, lon + j * lon_step
            if distance_miles(lat, lon, plat, plon) > radius:
                continue
            total += 1
            if features_containing(plon, plat, counties):
                inside += 1
    return inside / total if total else None


def _line_within(feature, lat, lon, radius):
    """True if any part of a line comes within the radius of the site."""
    geometry = feature.get("geometry") or {}
    parts = geometry.get("coordinates") or []
    if geometry.get("type") != "MultiLineString":
        parts = [parts]
    for coords in parts:
        if len(coords) < 2:
            continue
        # Quick skip: a line whose nearest point is far beyond the radius.
        if min(distance_miles(lat, lon, p[1], p[0]) for p in coords) > radius + 5:
            continue
        _, away = locate_on_line(lat, lon, coords)
        if away <= radius:
            return True
    return False


# ---- Steps 5 to 8 and the report ---------------------------------------------

def run_query(request_json, data_json, live_json):
    """
    Run steps 1 to 8 and build the report, with the scenario, border and
    county check, flow context, river profile, wells by distance, drought
    declarations, drawdown screening (when turned on) and evidence board.

    Takes and returns JSON text, so the browser can hand data in and out of
    Python simply. Tests can call it with ordinary Python data too.
    """
    request = json.loads(request_json) if isinstance(request_json, str) else request_json
    data = json.loads(data_json) if isinstance(data_json, str) else data_json
    live = json.loads(live_json) if isinstance(live_json, str) else (live_json or {})

    req = step1_request(request)
    if req["problems"]:
        return json.dumps({"ok": False, "problems": req["problems"]})

    # Every data file the query needs must have arrived. A missing file
    # would otherwise look like "nothing found" (zero), which is wrong.
    missing = missing_files(req, data)
    if missing:
        return json.dumps({"ok": False, "problems": [
            "Some data could not be loaded (" + ", ".join(missing[:5]) + "). Please try again."]})

    place = step2_locate(req, data)
    if place["county"] is None:
        return json.dumps({"ok": False, "problems": ["The site must be inside Missouri."]})

    # Every point's distance to the state line and its county. Withdrawal
    # points must be inside Missouri; the end use may be anywhere.
    from analysis.border import check_points
    border = check_points(req["scenario"]["points"], data)
    outside = [label for label in border["outside"] if label != "Withdrawal 1"]
    if outside:
        return json.dumps({"ok": False, "problems": [f"{label} must be inside Missouri." for label in outside]})

    trace = step3_trace(req, data, live)
    near = step4_radius(req, data, border["points"][0]["miles_to_line"])

    from analysis.report import build_report  # kept in its own file for readability
    report = build_report(req, place, trace, near, data, live, border)
    return json.dumps(report)
