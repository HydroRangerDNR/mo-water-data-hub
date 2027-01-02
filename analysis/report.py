"""
Steps 5 to 8 and the site report.

build_report() turns the results of steps 1 to 4 into:
  - page one: "front" (the question, the notice, the amount), "answers" (six
    rows) and "missing" (analysis/answers.py);
  - "body": what sections 1 to 4 show under their answers (analysis/body.py);
  - "sections": every table with the sources and dates it used, which fill the
    drought section and the appendices, and the spreadsheet of tables;
  - "graphics": what the page draws the figures and the evidence board from.
The web page shows the same content on screen and in the printed (PDF)
report. docs/SURVEY_CONTRACT.md lists every field.

Missing values stay None here; the page prints them as "not available".
"""

from analysis import rivers
from analysis.geo import distance_miles, features_containing, median
from analysis.query import (
    LAKE_MATCH_MILES, NEAREST_OBS_WELL_MAX_MILES, NEAREST_OBS_WELLS_SHOWN, NOT_AVAILABLE,
    PRIVATE_WELL_GALLONS_PER_PERSON, TOWNS_FILE, day_text, features, miles_to_town, point_of, show, source_line, table,
)
from analysis.words import DRY_PLANTS, capital, cfs, miles, share, the_stream

MONTH_NAMES = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
RADIUS_ONLY = "n/a"  # shown for layers searched by radius only

DROUGHT_NAMES = {
    None: "None (not in drought)",
    0: "D0 Abnormally dry",
    1: "D1 Moderate drought",
    2: "D2 Severe drought",
    3: "D3 Extreme drought",
    4: "D4 Exceptional drought",
}


# ---- Step 5: surface water ----------------------------------------------------

def step5_surface_water(req, trace, near, data, live):
    """
    The streamgages on the traced line, modeled flow at the site, and Corps
    releases. "gages" holds the ones on the site's own river (the nearest
    upstream and the nearest downstream), nearest first: every comparison with
    the amount uses these. "other_gages" holds the ones that measure another
    river, or could not be checked (analysis/rivers.py).
    """
    gage_rows = sorted((r for r in trace.get("rows", []) if r["layer"] == "gage"), key=lambda r: r["river_mi"])
    latest = (live or {}).get("gage_latest") or {}
    gages, others = [], []
    for gage in gage_rows:
        if not gage.get("same_river"):
            others.append(_gage_row(gage, latest, req, data))
        elif gage["where"] not in {g["where"] for g in gages}:
            gages.append(_gage_row(gage, latest, req, data))
    on_missouri_mainstem = trace.get("river_name") == "Missouri River"
    joining = rivers.joining_gage(gages[0], trace, data, live) if gages else None
    return {"gages": gages, "other_gages": others, "joining": joining, "model": modeled(live),
            "lakes": lakes_near(req, data, on_missouri_mainstem), "on_missouri_mainstem": on_missouri_mainstem,
            # Gages in the search circle that the traced line does not pass.
            "off_trace": rivers.gages_off_the_trace(near, trace),
            # On a side channel the service measures the channel's own land, not the river's.
            "site_sqmi": None if (trace.get("river") or {}).get("side_channel") else rivers.site_area(live),
            # With neither the land that drains here nor the gages above it known, a bigger river could join unseen.
            "joining_checked": rivers.site_area(live) is not None or (live or {}).get("tributary_gages") is not None}


def modeled(live):
    """
    The NOAA model's answer for the site's reach ({"flow_cfs", "time", "reach_name"}, or {}). A flow below zero is not a
    flow: the service writes -9999 where the model has none, as on the big lakes, and js/data.js passed it on once.
    """
    model = dict((live or {}).get("nwm") or {})
    if model.get("flow_cfs") is not None and model["flow_cfs"] < 0:
        model["flow_cfs"] = None
    return model


def _gage_row(gage, latest, req, data):
    """
    One streamgage of the trace, with its flow of the latest day, its latest reading and the amount beside it. town_word is
    the word its name has for the town ("at", "near"), and town_miles how far the point is from that town's center.
    """
    props = gage["props"]
    reading = _newest_reading(props, latest.get(gage["id"]) or {})
    return {
        "name": gage["name"], "id": gage["id"], "where": gage["where"], "river_mi": round(gage["river_mi"], 1),
        "river": gage["river"], "town": gage["town"], "at_point": gage["at_point"], "spring": gage["spring"],
        "town_word": rivers.place_of_gage(gage["name"])[0], "town_miles": miles_to_town(gage["town"], req["lat"], req["lon"], data),
        "drainage_sqmi": props.get("drainage_sqmi"),
        "flow_cfs": props.get("flow_cfs"), "flow_kind": props.get("flow_kind"), "flow_date": props.get("flow_date"),
        "latest_cfs": reading.get("cfs"), "latest_time": reading.get("time"),
        "condition": props.get("percentile_class"), "percentile": props.get("percentile"),
        "share": share(req["cfs"], props.get("flow_cfs")),
        "checked": gage.get("same_river") is not None,
        "same_river": {True: "Yes", False: "No: measures a different river"}.get(
            gage.get("same_river"), "Could not be checked"),
    }


def _newest_reading(props, live_reading):
    """
    The newest single reading at a gage: the one read when the survey ran, or
    the one the hub keeps (latest_cfs in streamgages.geojson), whichever is later.
    """
    readings = [{"cfs": live_reading.get("flow_cfs"), "time": live_reading.get("time")},
                {"cfs": props.get("latest_cfs"), "time": props.get("latest_time")}]
    readings = [r for r in readings if r["cfs"] is not None and r["time"]]
    return max(readings, key=lambda r: str(r["time"])[:19], default={})


def lakes_near(req, data, on_missouri_mainstem):
    """
    Lakes within the trace distance of the site (straight line), and the
    Missouri River system release when the site's river is the Missouri.

    Two files are combined, each for what it is the source of:
      - lakes.geojson (the Lakes tab's file): the lake's name, percent full,
        the date of that reading, and feet above the top of the conservation
        pool. Reading these from the same file as the Lakes tab means the
        survey and the tab can never disagree about a lake.
      - corps_reservoirs.json: the release (outflow) from each Corps dam,
        matched to a lake by location, because the two files name the same
        lake differently ("Harry S. Truman Lake" and "Truman Lake"). It also
        covers what the Lakes tab does not: Corps lakes in neighboring states
        and Gavins Point Dam, which sets the Missouri River system release.
    A lake that is not a Corps project (no release record) keeps the outflow
    published on the Lakes tab and the day it is the average of (outflow_date),
    usually a day or two before the lake level's. A file without that day gives
    no date.
    """
    reservoirs = (data.get("corps_reservoirs.json") or {}).get("data", [])
    lakes = [f for f in features(data, "lakes.geojson") if (f.get("geometry") or {}).get("coordinates")]

    def located(record):
        """True when a record has both a latitude and a longitude."""
        return record.get("lat") is not None and record.get("lon") is not None

    def in_range(lat, lon):
        """True when a place is within the river trace distance of the site (straight line)."""
        return distance_miles(req["lat"], req["lon"], lat, lon) <= req["trace_mi"]

    def release_for(lat, lon):
        """The Corps release record within LAKE_MATCH_MILES of a lake (the nearest), or None."""
        near = [(distance_miles(lat, lon, r["lat"], r["lon"]), r) for r in reservoirs if located(r)]
        near = [pair for pair in near if pair[0] <= LAKE_MATCH_MILES]
        return min(near, key=lambda pair: pair[0])[1] if near else None

    def is_lakes_tab_lake(record):
        """True when a Corps release record sits at a lake already shown from the Lakes tab file."""
        return any(distance_miles(record["lat"], record["lon"], *point_of(f)) <= LAKE_MATCH_MILES for f in lakes)

    rows = []
    # The Missouri River system release first: it sets the flow on the whole
    # main stem through Missouri.
    if on_missouri_mainstem:
        for record in reservoirs:
            if record.get("mainstem"):
                rows.append(_corps_lake_row(record, None))
    found = []
    for feature in lakes:
        lat, lon = point_of(feature)
        if not in_range(lat, lon):
            continue
        props = feature["properties"]
        release = release_for(lat, lon)
        found.append((distance_miles(req["lat"], req["lon"], lat, lon), {
            "name": props.get("lake_name") or props.get("lake_id"),
            "pct_full": props.get("pct_full"),
            "ft_above_cons_top": props.get("ft_above_cons_top"),
            "reading_date": props.get("pct_date") or props.get("obs_date"),
            "outflow_cfs": release.get("outflow_cfs") if release else props.get("outflow_cfs"),
            "outflow_date": release.get("value_date") if release else props.get("outflow_date"),
        }))
    # Corps lakes the Lakes tab does not list (in neighboring states).
    for record in reservoirs:
        if record.get("mainstem") or not located(record) or is_lakes_tab_lake(record):
            continue  # a lake whose location is not published this time cannot be placed
        if in_range(record["lat"], record["lon"]):
            found.append((distance_miles(req["lat"], req["lon"], record["lat"], record["lon"]),
                          _corps_lake_row(record, record.get("storage_pct"))))
    rows += [row for _, row in sorted(found, key=lambda pair: pair[0])]
    return rows


def _corps_lake_row(record, pct_full):
    """A lake row built from corps_reservoirs.json alone (a lake not on the Lakes tab)."""
    return {"name": record.get("name"), "pct_full": pct_full, "ft_above_cons_top": None,
            "reading_date": record.get("value_date"), "outflow_cfs": record.get("outflow_cfs"),
            "outflow_date": record.get("value_date")}


# ---- Step 6: groundwater ------------------------------------------------------

def step6_groundwater(req, near, place):
    """
    The nearest observation wells, and a summary of well records in the radius. "surface_well": the nearest recently measured
    well in the aquifer at the surface here, when the nearest one of all is in other ground; else None.
    """
    chosen = near["obs_wells"] or nearest_active_obs_wells(near["obs_wells_wide"], near["obs_wells_data_date"])
    if near["obs_wells"]:
        note = f"Observation wells within {show(req['radius_mi'], 1)} miles, nearest first"
    else:
        note = (("The nearest observation well" if len(chosen) == 1 else f"The nearest {len(chosen)} observation wells")
                + f" within {NEAREST_OBS_WELL_MAX_MILES} miles" + (", recently measured wells first" if len(chosen) > 1 else ""))
    obs_rows = []
    for distance, feature in chosen:
        props = feature["properties"]
        obs_rows.append({**props, "dist_mi": round(distance, 1),
                         "stale": bool(props.get("level_date")) and not _recent(props["level_date"], near["obs_wells_data_date"])})

    second = _well_in_surface_aquifer(chosen, near, place)
    if second and second["id"] not in {row["id"] for row in obs_rows}:
        obs_rows.append({**second, "stale": False})
        note += "; then the nearest in the aquifer at the surface"

    wells = near["wells"]
    by_type = {}
    for well in wells:
        by_type.setdefault(well["type"], []).append(well)
    record_rows = []
    for well_type in sorted(by_type):
        group = by_type[well_type]
        record_rows.append({
            "type": well_type, "count": len(group),
            "yields": sum(1 for w in group if w["yield_gpm"] is not None),   # many records list no yield
            "median_depth_ft": median([w["depth_ft"] for w in group]),
            "median_level_ft": median([w["water_level_ft"] for w in group]),
            "median_yield_gpm": median([w["yield_gpm"] for w in group]),
        })
    return {"obs_rows": obs_rows, "obs_note": note, "surface_well": second, "record_rows": record_rows, "well_count": len(wells),
            # A well nearer than the first one listed, passed over because it has not been measured lately.
            "closer_old_well": bool(chosen) and not near["obs_wells"] and near["obs_wells_wide"][0][0] < chosen[0][0]}


def _well_in_surface_aquifer(chosen, near, place):
    """The well step6_groundwater() calls "surface_well". A well in river sand and gravel stands for a point that is on it."""
    surface = place.get("aquifer") or ""

    def here(feature):
        """True when a well is in the ground at the surface of the point."""
        aquifer = feature["properties"].get("aquifer") or ""
        return aquifer == surface or bool(place.get("in_alluvium")) and "alluvial" in aquifer.lower()

    if not chosen or not chosen[0][1]["properties"].get("aquifer") or here(chosen[0][1]):
        return None
    for distance, feature in near["obs_wells_wide"]:
        props = feature["properties"]
        if here(feature) and props.get("percentile_class") and _recent(props.get("level_date"), near["obs_wells_data_date"]):
            return {**props, "dist_mi": round(distance, 1)}
    return None


def nearest_active_obs_wells(candidates, data_date):
    """
    Pick the observation wells to show when none is inside the radius.

    "Active" means measured within 30 days of the newest reading in the file.
    Active wells come first (nearest first); hand-measured or older wells
    fill any remaining places.
    """
    def is_active(feature):
        """True when a well's last water level reading is within 30 days of the newest reading in the file."""
        return _recent(feature["properties"].get("level_date"), data_date)

    active = [pair for pair in candidates if is_active(pair[1])]
    others = [pair for pair in candidates if not is_active(pair[1])]
    return (active + others)[:NEAREST_OBS_WELLS_SHOWN]


def _recent(reading, data_date):
    """True when a reading is within 30 days of the newest one in the file."""
    return bool(reading and data_date) and _days_between(reading, data_date) <= 30


def _days_between(first, second):
    """Days between two YYYY-MM-DD dates (always zero or more)."""
    from datetime import date
    a = date.fromisoformat(first[:10])
    b = date.fromisoformat(second[:10])
    return abs((b - a).days)


# ---- Step 7: private well use --------------------------------------------------

def step7_private_wells(req, near, data):
    """
    (People in the radius - people on public water) x 100 gallons per person per day.

    People are counted from 2020 Census blocks whose interior point lies in
    the radius. A block counts as "on public water" when its interior point
    falls inside a mapped community water system service area.
    """
    service_areas = features(data, "service_areas.geojson")
    people = 0
    on_public = 0
    for block in near["blocks"]:
        people += block["pop"]
        if features_containing(block["lon"], block["lat"], service_areas):
            on_public += block["pop"]
    if not data.get("population_blocks/index.json"):
        return {"people": None, "on_public": None, "private": None, "gallons": None}
    private = people - on_public
    return {"people": people, "on_public": on_public, "private": private,
            "gallons": private * PRIVATE_WELL_GALLONS_PER_PERSON}


# ---- Step 8: drought ------------------------------------------------------------

def step8_drought(place, data):
    """Drought category at the site and the county's shares by category."""
    county = place.get("county") or {}
    stats = ((data.get("drought_by_county.json") or {}).get("data") or {}).get(county.get("geoid"))
    return {"site": DROUGHT_NAMES.get(place.get("drought_dm"), NOT_AVAILABLE),
            "category": place.get("drought_dm"), "map_date": place.get("drought_map_date"), "county_stats": stats,
            "county_name": county.get("name")}


# ---- The report ------------------------------------------------------------------

def build_report(req, place, trace, near, data, live, border=None):
    """
    Run steps 5 to 8, then the scenario parts (border and county, flow
    context, river profile, wells by distance, drought declarations,
    drawdown screening, evidence board), and arrange everything as the
    module's note says.
    """
    from analysis import answers, body
    from analysis import declarations as declarations_module
    from analysis import drawdown as drawdown_module
    from analysis import evidence as evidence_module
    from analysis import flow as flow_module
    from analysis import low_flow as low_flow_module
    from analysis import wells as wells_module
    from analysis.border import BAND_MILES, border_graphic, check_points, scenario_section
    from analysis.review import ENGINE_VERSION

    scenario = req["scenario"]
    if border is None:
        border = check_points(scenario["points"], data)
    surface = step5_surface_water(req, trace, near, data, live)
    context = flow_module.flow_context(req, scenario, surface, trace, data)
    profile = flow_module.river_profile(req, trace, surface, data)
    wells = wells_module.wells_by_band(req, data, place, border["points"][0])
    screening = drawdown_module.screening(req, scenario, place, trace, data)
    county = place.get("county") or {}

    def by_county(filename):
        """The site's county in a file keyed by county code, or None."""
        return ((data.get(filename) or {}).get("data") or {}).get(county.get("geoid"))

    # Everything the answers, the body and the board are written from.
    parts = {
        "req": req, "scenario": scenario, "place": place, "trace": trace, "near": near,
        "border": border, "border_band": BAND_MILES,
        "county_name": county.get("name") or NOT_AVAILABLE,
        "river": trace.get("river") or {"label": None, "phrase": "the river", "word": "river", "flows_to": None, "away_mi": None,
                                        "side_channel": False, "the": "the river", "this": "this river"},
        "surface": surface, "flow": context, "low_flow": low_flow_module.at_site(req, trace, data, live),
        "wells": wells, "ground": step6_groundwater(req, near, place), "private": step7_private_wells(req, near, data),
        "plants": plant_rows(trace, near), "pws": by_county("pws_by_county.json") or {},
        "public_wells": by_county("water_wells_public_by_county.json"),
        "drought": step8_drought(place, data), "declarations": declarations_module.declaration_status(place, data),
        "drawdown": screening,
    }
    cards = evidence_module.board(parts)
    sections = [
        scenario_section(req, scenario, border, data),
        _site_section(req, place, trace, data),
        _surface_section(parts, data),
        flow_module.profile_section(profile),
        flow_module.flow_section(req, scenario, context, data),
        _groundwater_section(req, near, parts["ground"], data),
        wells_module.wells_section(wells, data),
    ]
    if screening.get("enabled"):
        sections.append(drawdown_module.drawdown_section(screening, data))
    sections += [
        _drought_section(parts["drought"], data),
        declarations_module.declarations_section(parts["declarations"], parts["drought"], data, evidence_module.QUOTE_12_SHORT),
        _uses_section(parts, data),
        evidence_module.evidence_section(cards),
        _search_section(req, trace, near),
    ]
    low = parts["low_flow"]
    # The chart shows the nearest working gage: its low flow is drawn when it is one of the gages the low flow here comes from.
    charted = surface["gages"][0]["id"] if surface["gages"] else None
    low_at_chart = next((g["q7_10_cfs"] for g in (low["gage"], low["between"]) if g and g["id"] == charted), None)
    return {
        "ok": True,
        "engine_version": ENGINE_VERSION,
        "request": {k: req[k] for k in ("lat", "lon", "radius_mi", "trace_mi", "gpd", "cfs")},
        "scenario": scenario,
        "border": border,
        "title": _title(place, trace),
        "front": answers.front(parts),
        "answers": answers.answers(parts),
        "missing": answers.missing(parts),
        "body": body.body(parts),
        "headline": _headline(parts),
        "sections": sections,
        "graphics": {
            "border": border_graphic(border),
            "profile": {**flow_module.profile_graphic(req, profile, trace, surface), "lead": answers.along_the_river(parts)},
            "flow": flow_module.flow_graphic(req, scenario, context, data, low_at_chart,
                                             answers.no_gage(parts)),
            "wells_bands": {**wells_module.wells_graphic(wells, data), "radius_mi": req["radius_mi"],
                            "within_radius": parts["ground"]["well_count"]},
            "drawdown": drawdown_module.drawdown_graphic(screening, data),
            "evidence": cards,
        },
        # The statute's lead-in to the .4(1) to .4(7) cards (§ 640.406.4, quoted
        # exactly), for the page to show above the .4(1) card.
        "evidence_intro": evidence_module.intro(),
        # The low flow at the site with its source and date, for saved surveys and receipts (analysis/review.py).
        "low_flow": low,
        "data_dates": data_dates(data),
        "map": _map_layers(req, trace, near, parts["ground"]),
    }


def data_dates(data):
    """
    The date of every data file the survey read, {file name: date}: the date
    the data describe when the file gives one, else the day it was
    retrieved. Grid squares and chart histories are dated by their layer's
    index or are left out. Used by the saved review package.
    """
    dates = {}
    for name, content in data.items():
        if not isinstance(content, dict) or "metadata" not in content:
            continue
        if name.startswith("history/"):
            continue
        layer = name.split("/")[0]
        if "/" in name and not name.endswith("index.json"):
            continue  # a grid square: its layer's index.json carries the date
        metadata = content.get("metadata") or {}
        key = layer + "/" if name.endswith("/index.json") else name
        dates[key] = metadata.get("data_date") or (metadata.get("retrieved_utc") or "")[:10] or None
    return dict(sorted(dates.items()))


def _title(place, trace):
    """Report title: the river (or "unnamed stream") and the county, or the county alone when the trace did not run."""
    county = (place.get("county") or {}).get("name")
    river = (trace.get("river") or {}).get("label")
    if river and county:
        return f"{river}, {county}"
    return county or "Site in Missouri"


def _headline(parts):
    """
    Plain sentences kept with the result for saved surveys and receipts,
    which compare them from run to run (analysis/review.py). They are not
    printed: page one is answers.answers().
    """
    req, trace = parts["req"], parts["trace"]
    lines = border_sentences(parts["border"])
    if trace.get("available"):
        gages = len([r for r in trace["rows"] if r["layer"] == "gage"])
        found = f"{gages} active streamgage{'' if gages == 1 else 's'}" if trace.get("gages_known") else "streamgages not available"
        lines.append(f"River traced: {parts['river']['phrase']}, with {found} within {show(req['trace_mi'])} river miles.")
    else:
        lines.append("River trace: not available. " + (trace.get("reason") or ""))
    lines.append(drought_sentence(parts["drought"]))
    return lines


def border_sentences(border):
    """
    The main withdrawal point's (and end use's) distance to the state line,
    and a county-line flag: distances only, no ruling.
    """
    if not border or not border.get("points"):
        return []
    lines = []
    main = border["points"][0]
    how = ", measured on the approximate, simplified line" if border.get("line_approximate") else ""
    where = (f"{show(main['miles_to_line'], 1)} miles from the Missouri state line{how}" if main["miles_to_line"] is not None
             else "distance to the Missouri state line not available")
    lines.append(f"Withdrawal 1: {where}" + (f", in {main['county']}." if main.get("county") else "."))
    if main.get("near_county_line") and main.get("county_line_miles") is not None:
        if main.get("line_is_state_line"):
            line = "a county line that is also the state line"
        else:
            line = f"the line with {main.get('nearest_other_county') or 'another county'}"
        lines.append(f"Withdrawal 1 is {show(main['county_line_miles'], 2)} mile from {line}; "
                     "check against a survey-grade line.")
    end_use = next((p for p in border["points"] if p["role"] == "end_use"), None)
    if end_use:
        side = "inside Missouri" if end_use["inside_missouri"] else "outside Missouri"
        lines.append(f"End use: {side}, {show(end_use['miles_to_line'], 1)} miles from the state line; "
                     f"{show(border.get('main_to_end_use_miles'), 1)} miles from Withdrawal 1.")
    return lines


def drought_sentence(drought):
    """
    One sentence for the drought category at the site, such as "Drought
    category at the site on the U.S. Drought Monitor map of Dec 15, 2026:
    None (not in drought)." The category name may carry its own words in
    parentheses, so the date goes before it, never in a second pair.
    """
    map_date = drought["map_date"]
    when = f"map of {day_text(map_date)}" if map_date else "map (date not available)"
    return f"Drought category at the site on the U.S. Drought Monitor {when}: {drought['site']}."


# Each _..._section function below gathers one part's tables (columns and
# rows) and the sources it used. Only the drought sections also have summary
# sentences; the other parts' words are page one's and the body's.

def _site_section(req, place, trace, data):
    """Site location: county, watersheds, river, aquifer, alluvium, service area."""
    from analysis import answers
    county = place.get("county") or {}
    huc8 = place.get("huc8") or {}
    huc12 = place.get("huc12") or {}
    systems = place.get("service_areas") or []
    river = trace.get("river")
    rows = [
        {"item": "Coordinates", "value": f"{req['lat']:.5f}, {req['lon']:.5f}"},
        {"item": "County", "value": county.get("name") or NOT_AVAILABLE},
        {"item": "Watershed (8-digit)", "value": f"{huc8.get('name')} ({huc8.get('huc8')})" if huc8 else NOT_AVAILABLE},
        {"item": "Watershed (12-digit)", "value": f"{huc12.get('name')} ({huc12.get('huc12')})" if huc12 else NOT_AVAILABLE},
        {"item": "River or stream at the point",
         "value": capital(river["label" if river["away_mi"] else "phrase"]) + answers.away_words(river) if river else NOT_AVAILABLE},
        {"item": "Main aquifer at the surface", "value": place.get("aquifer") or NOT_AVAILABLE},
        {"item": "On river sand and gravel", "value": "Yes" if place.get("in_alluvium") else "No"},
        {"item": "Public water service area",
         "value": "; ".join(s.get("system_name") or NOT_AVAILABLE for s in systems) if systems else "None mapped at the site"},
    ]
    return {
        "id": "location", "title": "Site location",
        "summary": [],
        "tables": [table("location", "Where the site sits", [("item", "Item"), ("value", "Value")], rows, "")],
        "notes": [],
        "sources": [source_line(data, f) for f in ("missouri_counties.geojson", "watersheds_huc12.geojson",
                                                    "aquifers.geojson", "alluvium.geojson", "service_areas.geojson")]
                   + ([{"name": "Towns, by their center points", "publisher": "U.S. Census Bureau", "data_date": None, "retrieved": None}]
                      if data.get(TOWNS_FILE) else []),
    }


def _surface_section(parts, data):
    """Surface water: every gage on the traced line, the low flow, modeled flow, and lakes with their releases."""
    from analysis import low_flow as low_flow_module
    req, trace, surface, context = parts["req"], parts["trace"], parts["surface"], parts["flow"]
    not_loaded = "not available (the river trace or its list of gages did not load)."
    by_id = {g["id"]: g for g in context["gages"]}
    gages = []
    for gage in surface["gages"]:
        its = by_id[gage["id"]]
        gages.append({**gage, "where": "At this point" if gage["at_point"] else gage["where"], "low_p10_cfs": its["low_p10_cfs"],
                      "low_p10_month": MONTH_NAMES[its["low_p10_month"] - 1] if its["low_p10_month"] else None,
                      "share_p10": share(req["cfs"], its["low_p10_cfs"])})
    shared = [("name", "Gage"), ("id", "Site ID"), ("where", "Where"), ("river_mi", "River miles"),
              ("drainage_sqmi", "Drainage area (sq mi)"), ("flow_cfs", "Flow (cfs)"), ("flow_kind", "Flow is a"),
              ("flow_date", "Date")]
    gage_columns = shared + [
        ("latest_cfs", "Latest reading (cfs)"), ("latest_time", "Reading time"), ("condition", "Flow for the date"),
        ("percentile", "Percentile for the date"), ("share", "This amount is, of that flow"),
        ("low_p10_cfs", "Lowest 10th percentile of the months entered, whole record (cfs)"), ("low_p10_month", "In month"),
        ("share_p10", "This amount is, of that 10th percentile")]
    if not req["cfs"]:   # nothing to compare when no amount was entered
        gage_columns = [c for c in gage_columns if not c[0].startswith("share")]
    model = surface["model"]
    lake_rows = surface["lakes"]
    # Feet above the top of the conservation pool is a newer field; the
    # column appears once any listed lake publishes it.
    has_pool_height = any(row["ft_above_cons_top"] is not None for row in lake_rows)
    lake_columns = [("name", "Lake or project"), ("pct_full", "Conservation pool full (%)")]
    if has_pool_height:
        lake_columns.append(("ft_above_cons_top", "Above top of conservation pool (ft)"))
    lake_columns += [("reading_date", "Reading date"), ("outflow_cfs", "Release (cfs)"), ("outflow_date", "Release date")]
    within = f"within {show(req['trace_mi'])} miles of the site"
    return {
        "id": "surface", "title": "Surface water", "summary": [],
        "tables": [
            table("gages", "Streamgages on this river, nearest up and nearest down", gage_columns, gages,
                  "none on this river." if trace.get("gages_known", False) else not_loaded),
            table("other_gages", "Other streamgages on the traced line", shared + [("same_river", "On this river?")],
                  surface["other_gages"], "none." if trace.get("gages_known", False) else not_loaded),
            low_flow_module.low_flow_table(parts["low_flow"], req),
            table("model", "Modeled flow at the site", [("item", "Estimate"), ("value", "Value"), ("time", "Time")],
                  [{"item": "National Water Model (NOAA), not a measurement",
                    "value": f"{cfs(model['flow_cfs'])} cfs" if model.get("flow_cfs") is not None else NOT_AVAILABLE,
                    "time": model.get("time") or NOT_AVAILABLE}], ""),
            # The id stays "corps" so saved links and checks keep working.
            table("corps", f"Lakes {within}"
                  + (", and the Missouri River system release" if surface["on_missouri_mainstem"] else ""),
                  lake_columns, lake_rows,
                  f"none {within}" + ("." if surface["on_missouri_mainstem"] else ", and the site's river is not the Missouri River.")),
        ],
        "notes": [],
        "sources": [source_line(data, "streamgages.geojson"), source_line(data, "lakes.geojson"),
                    source_line(data, "corps_reservoirs.json"),
                    *([source_line(data, low_flow_module.LOW_FLOW_FILE)] if data.get(low_flow_module.LOW_FLOW_FILE) else []),
                    *([{"name": "StreamStats (low-flow equations, Scientific Investigations Report 2013-5090)", "publisher": "U.S. Geological Survey",
                        "data_date": str(parts["low_flow"]["streamstats"].get("time") or "")[:10] or None, "retrieved": "live"}]
                      if parts["low_flow"]["streamstats"] else []),
                    {"name": "National Water Model (NOAA National Water Prediction Service)", "publisher": "NOAA",
                     "data_date": (model.get("time") or "")[:10] or None, "retrieved": "live"},
                    {"name": "River trace (USGS Network-Linked Data Index)", "publisher": "USGS",
                     "data_date": None, "retrieved": "live"}]
                   + ([source_line(data, "rivers.geojson")] if data.get("rivers.geojson") else []),
    }


def _groundwater_section(req, near, ground, data):
    """Groundwater: observation wells, well records summary, karst."""
    obs = table("obs_wells", ground["obs_note"],
                [("name", "Well"), ("id", "Site ID"), ("county", "County"), ("aquifer", "Aquifer"), ("dist_mi", "Miles away"), ("level_ft", "Depth to water (ft)"),
                 ("level_date", "Date"), ("change_30d_ft", "30-day change (ft)"), ("trend", "Trend"),
                 ("percentile_class", "Level for the date")],
                ground["obs_rows"], "none.")
    records = table("well_records", f"Water well records within {show(req['radius_mi'], 1)} miles, by the records' own types",
                    [("type", "Well type"), ("count", "Wells"), ("median_depth_ft", "Typical depth (ft)"),
                     ("median_level_ft", "Typical water level (ft below ground)"),
                     ("median_yield_gpm", "Typical yield (gal/min)")],
                    ground["record_rows"], "none.")
    karst_rows = [
        {"feature": "Springs", "count": len(near["springs"])},
        {"feature": "Sinkholes", "count": len(near["sinkholes"])},
        {"feature": "Losing stream segments", "count": len(near["losing_streams"])},
    ]
    return {
        "id": "groundwater", "title": "Groundwater", "summary": [], "notes": [],
        "tables": [obs, records,
                   table("karst", "Springs, sinkholes and losing streams within the radius",
                         [("feature", "Feature"), ("count", "Count")], karst_rows, "")],
        "sources": [source_line(data, "obs_wells.geojson"), source_line(data, "water_wells/index.json"),
                    source_line(data, "karst/index.json"), source_line(data, "losing_streams.geojson")],
    }


def _drought_section(drought, data):
    """Drought: category at the site and the county's shares."""
    stats = drought["county_stats"] or {}
    labels = [("none", "No drought"), ("d0", "D0 to D4 (abnormally dry or worse)"),
              ("d1", "D1 to D4 (moderate drought or worse)"), ("d2", "D2 to D4 (severe or worse)"),
              ("d3", "D3 to D4 (extreme or worse)"), ("d4", "D4 (exceptional)")]
    rows = [{"category": label, "pct": stats.get(key)} for key, label in labels] if stats else []
    return {
        "id": "drought", "title": "Drought",
        "summary": [drought_sentence(drought)],
        "tables": [table("drought", f"Share of {drought['county_name'] or 'the county'} by drought category",
                         [("category", "Category"), ("pct", "Percent of county area")], rows,
                         "County drought statistics not available.")],
        "notes": ["The Drought Monitor is a weekly map. A governor's drought order is a separate act, listed under Drought declarations."],
        "sources": [source_line(data, "drought.geojson"), source_line(data, "drought_by_county.json")],
    }


def plant_rows(trace, near):
    """Power plants on the traced river, then any others in the radius, as table rows."""
    plants = []
    seen = set()
    for row in trace.get("rows", []):
        if row["layer"] == "plant":
            plants.append(_plant_row(row["props"], row["where"], row["river_mi"], row["dist_mi"], row["on_river"], row["river"]))
            seen.add(row["id"])
    for miles, feature in near["plants"]:
        if feature["properties"]["plant_id"] not in seen:
            plants.append(_plant_row(feature["properties"], "Radius", None, miles))
    return plants


def _uses_section(parts, data):
    """Existing uses: power plants, public water systems (counts), people and private wells."""
    req, private, pws = parts["req"], parts["private"], parts["pws"]
    county_rows = [
        {"item": "Public water systems serving the county", "value": show(pws.get("systems"))},
        {"item": "Community water systems", "value": show(pws.get("community_systems"))},
        {"item": "Population served by community systems (system totals, other counties included)", "value": show(pws.get("population_served"))},
        {"item": "Public water supply well records in the county", "value": show(parts["public_wells"])},
    ]
    # Home wells on record beside a count of nobody: the use is unknown, not zero.
    home_wells = any(row["type"] == "Domestic" for row in parts["ground"]["record_rows"])
    not_estimated = private["private"] == 0 and home_wells
    private_rows = [
        {"item": f"People within {show(req['radius_mi'], 1)} miles (2020 Census)", "value": show(private["people"])},
        {"item": "People inside a mapped public water service area", "value": show(private["on_public"])},
        {"item": "People outside a mapped area", "value": show(private["private"])},
        {"item": f"Estimated private well use ({PRIVATE_WELL_GALLONS_PER_PERSON} gal per person per day)",
         "value": "not estimated: home wells are on record inside the mapped areas" if not_estimated
                  else show(private["gallons"], 0, "gal/day")},
    ]
    return {
        "id": "uses", "title": "Existing water uses", "summary": [], "notes": [],
        "tables": [
            table("plants", "Power plants and their cooling water use",
                  [("name", "Plant"), ("side", "Where"), ("river_mi", "River miles"), ("dist_mi", "Miles away"),
                   ("primary_fuel", "Fuel"), ("capacity_mw", "Capacity (MW)"),
                   ("cooling_water_source", "Cooling water source"), ("withdrawal_mgd", "Withdrawal (million gal/day)"),
                   ("consumption_mgd", "Consumption (million gal/day)"), ("water_year", "Water data year")],
                  parts["plants"], "none in the radius or along the traced river."),
            table("pws", f"Public water systems in {parts['county_name']} (counts only)",
                  [("item", "Item"), ("value", "Value")], county_rows, ""),
            table("private", "People and private wells in the radius", [("item", "Item"), ("value", "Value")],
                  private_rows, ""),
        ],
        "sources": [source_line(data, "power_plants.geojson"), source_line(data, "pws_by_county.json"),
                    source_line(data, "water_wells_public_by_county.json"),
                    source_line(data, "population_blocks/index.json"), source_line(data, "service_areas.geojson")],
    }


def _plant_row(props, where, river_mi, dist_mi, on_river=None, river=None):
    """
    One row of the power plant table. on_river: whether the plant is on the
    site's own river (None: not on the trace, or not known); river: the bigger
    river it is on when it is not (analysis/rivers.py mark_features).
    """
    dry = props.get("primary_fuel") in DRY_PLANTS
    return {"name": props.get("name"), "where": where, "on_river": on_river, "river": river,
            "side": f"{where}, on {the_stream(river)}" if river else f"{where}, past where the stream runs into a bigger one"
                    if on_river is False else where,
            "river_mi": round(river_mi, 1) if river_mi is not None else None,
            "dist_mi": round(dist_mi, 1), "primary_fuel": props.get("primary_fuel"),
            "capacity_mw": props.get("capacity_mw"), "cooling_water_source": "no cooling water" if dry else props.get("cooling_water_source"),
            "withdrawal_mgd": props.get("withdrawal_mgd"), "consumption_mgd": props.get("consumption_mgd"),
            "water_year": props.get("water_year")}


def _search_section(req, trace, near):
    """Every record found, by layer and search area: counts first, then each record by name."""
    active_gages_in_radius = [(m, f) for m, f in near["gages"] if f["properties"].get("active")]
    def count(layer, where):
        """
        How many records of this layer were found in this search area; None when the area was not
        searched.
        """
        # No trace (or no gage list) means the count is unknown, not zero.
        if not trace.get("available"):
            return None
        if layer == "gage" and not trace.get("gages_known"):
            return None
        return len([r for r in trace.get("rows", []) if r["layer"] == layer and r["where"] == where])

    rows = [
        {"layer": "Active streamgages", "radius": len(active_gages_in_radius), "up": count("gage", "Upstream"), "down": count("gage", "Downstream")},
        {"layer": "Dams", "radius": len(near["dams"]), "up": count("dam", "Upstream"), "down": count("dam", "Downstream")},
        {"layer": "Power plants", "radius": len(near["plants"]), "up": count("plant", "Upstream"), "down": count("plant", "Downstream")},
        # These layers are searched by radius only, so up and down do not apply.
        {"layer": "Observation wells", "radius": len(near["obs_wells"]), "up": RADIUS_ONLY, "down": RADIUS_ONLY},
        {"layer": "Water well records", "radius": len(near["wells"]), "up": RADIUS_ONLY, "down": RADIUS_ONLY},
        {"layer": "Springs", "radius": len(near["springs"]), "up": RADIUS_ONLY, "down": RADIUS_ONLY},
        {"layer": "Sinkholes", "radius": len(near["sinkholes"]), "up": RADIUS_ONLY, "down": RADIUS_ONLY},
    ]
    trace_rows = [{"layer": {"gage": "Streamgage", "dam": "Dam", "plant": "Power plant"}[r["layer"]]
                            + (" (no cooling water)" if r["layer"] == "plant" and r["props"].get("primary_fuel") in DRY_PLANTS else ""),
                   "name": r["name"], "id": r["id"], "where": r["where"], "river_mi": round(r["river_mi"], 1),
                   "dist_mi": round(r["dist_mi"], 1)} for r in trace.get("rows", [])]
    radius_dams = [{"name": f["properties"]["name"], "nid": f["properties"]["nid"], "dist_mi": round(m, 1),
                    "hazard": f["properties"].get("hazard"), "height_ft": f["properties"].get("height_ft"),
                    "normal_storage_acft": f["properties"].get("normal_storage_acft"),
                    "purposes": f["properties"].get("purposes")} for m, f in near["dams"]]
    return {
        "id": "search", "title": "Everything found",
        "summary": [],
        "tables": [
            table("found", "Records found in each search area (n/a: searched by radius only)",
                  [("layer", "Layer"), ("radius", "Radius"), ("up", "Up"), ("down", "Down")], rows, ""),
            table("trace", "Along the traced river",
                  [("layer", "Type"), ("name", "Name"), ("id", "ID"), ("where", "Where"),
                   ("river_mi", "River miles from site"), ("dist_mi", "Straight-line miles")],
                  trace_rows, "nothing found." if trace.get("available") else "river trace not available."),
            table("radius_gages", "Active streamgages in the radius",
                  [("name", "Gage"), ("id", "Site ID"), ("dist_mi", "Miles away"), ("flow_cfs", "Flow (cfs)"),
                   ("flow_date", "Date"), ("percentile_class", "Flow for the date")],
                  [{"name": f["properties"]["name"], "id": f["properties"]["id"], "dist_mi": round(m, 1),
                    "flow_cfs": f["properties"].get("flow_cfs"), "flow_date": f["properties"].get("flow_date"),
                    "percentile_class": f["properties"].get("percentile_class")} for m, f in active_gages_in_radius],
                  "none."),
            table("radius_dams", "Dams in the radius",
                  [("name", "Dam"), ("nid", "Inventory ID"), ("dist_mi", "Miles away"), ("hazard", "Hazard class"),
                   ("height_ft", "Height (ft)"), ("normal_storage_acft", "Normal storage (acre-ft)"), ("purposes", "Purposes")],
                  radius_dams, "none."),
        ],
        "notes": [f"River traced {show(req['trace_mi'])} miles {'down' if trace['river']['side_channel'] else 'each way'}."
                  if trace.get("available") else "River trace: not available."],
        "sources": [],
    }


def _map_layers(req, trace, near, ground):
    """
    Points and lines for the map, each record once. Every one of them also appears in a table. "where" is Upstream,
    Downstream or Radius (in the search circle); an observation well listed from outside the circle says how far it is,
    and "wells_note" is the caption's sentence about it. "down_only": True when only the river below was followed.
    "offline": True when the river was not traced because the survey ran without an internet connection.
    """
    from analysis.answers import nearest_well
    points = []
    seen = set()

    def add(layer, name, record_id, lat, lon, where):
        """One symbol, unless the record is on the map already (a dam can be on the river and in the circle)."""
        if (layer, record_id) not in seen:
            seen.add((layer, record_id))
            points.append({"layer": layer, "name": name, "lat": lat, "lon": lon, "where": where})

    for row in trace.get("rows", []):
        add(row["layer"], row["name"], row["id"], row["lat"], row["lon"], row["where"])
    wells = near["obs_wells"] or nearest_active_obs_wells(near["obs_wells_wide"], near["obs_wells_data_date"])
    gages = [(away, gage) for away, gage in near["gages"] if gage["properties"].get("active")]
    for layer, id_key, found in (("gage", "id", gages), ("obs_well", "id", wells), ("dam", "nid", near["dams"]),
                                 ("plant", "plant_id", near["plants"])):
        for away, feature in found:
            lat, lon = point_of(feature)
            add(layer, feature["properties"]["name"], feature["properties"][id_key], lat, lon,
                "Radius" if away <= req["radius_mi"] else f"{miles(away)} away")
    first = ground["obs_rows"][0] if ground["obs_rows"] and not near["obs_wells"] else None
    return {"site": [req["lat"], req["lon"]], "radius_mi": req["radius_mi"],
            "up_line": trace.get("up_line"), "down_line": trace.get("down_line"), "points": points,
            "down_only": bool((trace.get("river") or {}).get("side_channel")),
            "offline": bool(trace.get("offline")),
            "wells_note": f"{capital(nearest_well(ground))} is {miles(first['dist_mi'])} away." if first else ""}
