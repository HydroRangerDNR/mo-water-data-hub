"""
Steps 5 to 8 and the site report.

build_report() turns the results of steps 1 to 4 into report sections. Each
section has a short plain-language summary, one or more tables, and the
sources and dates it used. The web page shows the same sections on screen
and in the printed (PDF) report.

Missing values stay None here; the page prints them as "not available".
"""

from analysis.geo import distance_miles, features_containing, median
from analysis.query import (
    LAKE_MATCH_MILES, NEAREST_OBS_WELL_MAX_MILES, NEAREST_OBS_WELLS_SHOWN, NOT_AVAILABLE,
    PRIVATE_WELL_GALLONS_PER_PERSON, RIVER_CORRIDOR_MILES, day_text, features, point_of, show, source_line, table,
)

RADIUS_ONLY = "n/a"  # shown for layers searched by radius only

DROUGHT_NAMES = {
    None: "None (not in drought)",
    0: "D0 Abnormally dry",
    1: "D1 Moderate drought",
    2: "D2 Severe drought",
    3: "D3 Extreme drought",
    4: "D4 Exceptional drought",
}


def percent(part, whole):
    """
    part as a percent of whole (to 3 significant figures). None if either is
    missing. When whole is zero (a dry stream or a 7Q10 of zero), any
    amount is more than all of it, which the report says in words.
    """
    if part is None or whole is None:
        return None
    if whole == 0:
        return "more than all of it (value is 0)" if part > 0 else None
    value = 100.0 * part / whole
    return float(f"{value:.3g}")


# ---- Step 5: surface water ----------------------------------------------------

def step5_surface_water(req, trace, near, data, live):
    """Flow at the nearest gages, low flow, modeled flow at the site, and Corps releases."""
    gage_rows = [r for r in trace.get("rows", []) if r["layer"] == "gage"]
    nearest = []
    for where in ("Upstream", "Downstream"):
        side = [r for r in gage_rows if r["where"] == where]
        if side:
            nearest.append(min(side, key=lambda r: r["river_mi"]))

    latest = (live or {}).get("gage_latest") or {}
    rows = []
    for gage in nearest:
        props = gage["props"]
        reading = latest.get(gage["id"]) or {}
        low_flow = props.get("q7_10_cfs")
        flow = props.get("flow_cfs")
        rows.append({
            "name": gage["name"], "id": gage["id"], "where": gage["where"],
            "river_mi": round(gage["river_mi"], 1),
            "flow_cfs": flow, "flow_kind": props.get("flow_kind"), "flow_date": props.get("flow_date"),
            "latest_cfs": reading.get("flow_cfs"), "latest_time": reading.get("time"),
            "condition": props.get("percentile_class"),
            "percentile": props.get("percentile"),
            "q7_10_cfs": low_flow,
            "request_pct_of_low_flow": percent(req["cfs"], low_flow),
            "request_pct_of_flow": percent(req["cfs"], flow),
        })

    model = (live or {}).get("nwm") or {}
    river_name = (trace.get("river_name") or "").lower()
    on_missouri_mainstem = "missouri river" in river_name
    return {"gages": rows, "model": model, "lakes": lakes_near(req, data, on_missouri_mainstem),
            "on_missouri_mainstem": on_missouri_mainstem}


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
    published with its Lakes tab reading.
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
            "outflow_date": release.get("value_date") if release else (
                props.get("obs_date") if props.get("outflow_cfs") is not None else None),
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

def step6_groundwater(req, near):
    """The nearest observation well, and a summary of well records in the radius."""
    in_radius = near["obs_wells"]
    if in_radius:
        chosen = in_radius
        note = "Observation wells inside the radius."
    else:
        chosen = nearest_active_obs_wells(near["obs_wells_wide"], near["obs_wells_data_date"])
        note = (f"No observation well inside the radius; the nearest {NEAREST_OBS_WELLS_SHOWN} within "
                f"{NEAREST_OBS_WELL_MAX_MILES} miles are shown, recently measured wells first.")
    obs_rows = []
    for miles, feature in chosen:
        props = feature["properties"]
        obs_rows.append({**props, "dist_mi": round(miles, 1)})

    wells = near["wells"]
    by_type = {}
    for well in wells:
        by_type.setdefault(well["type"], []).append(well)
    record_rows = []
    for well_type in sorted(by_type):
        group = by_type[well_type]
        record_rows.append({
            "type": well_type, "count": len(group),
            "median_depth_ft": median([w["depth_ft"] for w in group]),
            "median_level_ft": median([w["water_level_ft"] for w in group]),
            "median_yield_gpm": median([w["yield_gpm"] for w in group]),
        })
    return {"obs_rows": obs_rows, "obs_note": note, "record_rows": record_rows,
            "well_count": len(wells)}


def nearest_active_obs_wells(candidates, data_date):
    """
    Pick the observation wells to show when none is inside the radius.

    "Active" means measured within 30 days of the newest reading in the file.
    Active wells come first (nearest first); hand-measured or older wells
    fill any remaining places.
    """
    def is_active(feature):
        """True when a well's last water level reading is within 30 days of the newest reading in the file."""
        reading = feature["properties"].get("level_date")
        if not reading or not data_date:
            return False
        return _days_between(reading, data_date) <= 30

    active = [pair for pair in candidates if is_active(pair[1])]
    others = [pair for pair in candidates if not is_active(pair[1])]
    return (active + others)[:NEAREST_OBS_WELLS_SHOWN]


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
            "map_date": place.get("drought_map_date"), "county_stats": stats,
            "county_name": county.get("name")}


# ---- The report ------------------------------------------------------------------

def build_report(req, place, trace, near, data, live, border=None):
    """
    Run steps 5 to 8, then the scenario parts (border and county, flow
    context, river profile, wells by distance, drought declarations,
    drawdown screening, evidence board), and arrange everything into report
    sections and the "graphics" data the page draws from.
    """
    from analysis import declarations as declarations_module
    from analysis import drawdown as drawdown_module
    from analysis import evidence as evidence_module
    from analysis import flow as flow_module
    from analysis import wells as wells_module
    from analysis.border import border_graphic, check_points, scenario_section
    from analysis.review import ENGINE_VERSION

    scenario = req["scenario"]
    if border is None:
        border = check_points(scenario["points"], data)
    surface = step5_surface_water(req, trace, near, data, live)
    ground = step6_groundwater(req, near)
    private = step7_private_wells(req, near, data)
    drought = step8_drought(place, data)

    county = place.get("county") or {}
    geoid = county.get("geoid")
    pws = ((data.get("pws_by_county.json") or {}).get("data") or {}).get(geoid) or {}
    public_wells = ((data.get("water_wells_public_by_county.json") or {}).get("data") or {}).get(geoid)

    # The scenario parts.
    context = flow_module.flow_context(req, scenario, surface, trace, data)
    profile = flow_module.river_profile(req, trace, surface, data)
    wells = wells_module.wells_by_band(req, data, place, border["points"][0])
    declared = declarations_module.declaration_status(place, data)
    screening = drawdown_module.screening(req, scenario, place, trace, data)
    plants = plant_rows(trace, near)
    cards = evidence_module.board({
        "border": border, "scenario": scenario, "flow": context, "wells": wells, "plants": plants,
        "private": private, "drawdown": screening, "declarations": declared, "drought": drought,
    })

    sections = [
        scenario_section(scenario, border, data),
        _site_section(req, place, trace, data),
        _surface_section(req, trace, surface, data),
        flow_module.profile_section(req, profile, trace),
        flow_module.flow_section(req, scenario, context, data),
        _groundwater_section(req, place, near, ground, data),
        wells_module.wells_section(wells, data),
    ]
    if screening.get("enabled"):
        sections.append(drawdown_module.drawdown_section(screening, data))
    sections += [
        _drought_section(drought, data),
        declarations_module.declarations_section(declared, drought, data, evidence_module.QUOTES[".12"]),
        _uses_section(req, trace, near, county, pws, public_wells, private, data),
        evidence_module.evidence_section(cards),
        _search_section(req, trace, near),
    ]
    return {
        "ok": True,
        "engine_version": ENGINE_VERSION,
        "request": {k: req[k] for k in ("lat", "lon", "radius_mi", "trace_mi", "gpd", "cfs")},
        "scenario": scenario,
        "border": border,
        "title": _title(place, trace),
        "headline": _headline(req, place, trace, near, surface, drought, private, border),
        "sections": sections,
        "graphics": {
            "border": border_graphic(border),
            "profile": flow_module.profile_graphic(req, profile, trace, surface),
            "flow": flow_module.flow_graphic(req, scenario, context, data),
            "wells_bands": wells_module.wells_graphic(wells, data),
            "drawdown": drawdown_module.drawdown_graphic(screening, data),
            "evidence": cards,
        },
        # The statute's lead-in to the .4(1) to .4(7) cards (§ 640.406.4, quoted
        # exactly), for the page to show above the .4(1) card.
        "evidence_intro": evidence_module.intro(),
        "data_dates": data_dates(data),
        "map": _map_layers(req, trace, near),
        "placeholders": [
            {"name": "Registered major water users", "status": "Not in public data"},
        ],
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
    """Report title: river and county, or the county alone."""
    county = (place.get("county") or {}).get("name")
    river = trace.get("river_name")
    if river and county:
        return f"{river}, {county}"
    return county or "Site in Missouri"


def _headline(req, place, trace, near, surface, drought, private, border=None):
    """Four or five plain sentences that answer "what is here" at a glance."""
    lines = []
    lines += border_sentences(border)
    if req["gpd"] is not None:
        lines.append(f"Amount to compare: {show(req['gpd'])} gallons per day ({show(req['cfs'], 2)} cubic feet per second).")
    if trace.get("available"):
        gage_count = len([r for r in trace["rows"] if r["layer"] == "gage"])
        if trace.get("gages_known"):
            gage_text = f"{gage_count} active streamgage{'' if gage_count == 1 else 's'}"
        else:
            gage_text = "streamgages not available"
        lines.append(f"River traced: {trace.get('river_name') or NOT_AVAILABLE}, with "
                     f"{gage_text} within {show(req['trace_mi'])} river miles.")
    else:
        lines.append("River trace: not available. " + (trace.get("reason") or ""))
    for gage in surface["gages"]:
        lines.append(f"{gage['where']} gage {gage['name']}: {show(gage['flow_cfs'])} cubic feet per second "
                     f"on {day_text(gage['flow_date'])}, {(gage['condition'] or NOT_AVAILABLE).lower()} for the date.")
    lines.append(drought_sentence(drought))
    if private["people"] is not None:
        lines.append(f"About {show(private['people'])} people live within {show(req['radius_mi'], 1)} miles; "
                     f"an estimated {show(private['private'])} rely on private wells.")
    note = state_line_note(near)
    if note:
        lines.append(note)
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


def state_line_note(near):
    """A plain warning when part of the search circle is outside Missouri, else None."""
    share = near.get("missouri_share")
    if share is None or share >= 0.995:
        return None
    return (f"About {round(share * 100)}% of the search radius is in Missouri. People, well records, "
            f"karst features and service areas are counted for the Missouri part only.")


# Each _..._section function below builds one report section: a short
# summary, its tables (columns and rows), notes, and the sources it used.

def _site_section(req, place, trace, data):
    """Site location: county, watersheds, river, aquifer, alluvium, service area."""
    county = place.get("county") or {}
    huc8 = place.get("huc8") or {}
    huc12 = place.get("huc12") or {}
    systems = place.get("service_areas") or []
    rows = [
        {"item": "Coordinates", "value": f"{req['lat']:.5f}, {req['lon']:.5f}"},
        {"item": "County", "value": county.get("name") or NOT_AVAILABLE},
        {"item": "Watershed (8-digit)", "value": f"{huc8.get('name')} ({huc8.get('huc8')})" if huc8 else NOT_AVAILABLE},
        {"item": "Watershed (12-digit)", "value": f"{huc12.get('name')} ({huc12.get('huc12')})" if huc12 else NOT_AVAILABLE},
        {"item": "Stream the site drains to", "value": trace.get("river_name") or NOT_AVAILABLE},
        {"item": "Principal aquifer", "value": place.get("aquifer") or NOT_AVAILABLE},
        {"item": "In river alluvium", "value": "Yes" if place.get("in_alluvium") else "No"},
        {"item": "Public water service area",
         "value": "; ".join(s.get("system_name") or NOT_AVAILABLE for s in systems) if systems else "None mapped at the site"},
    ]
    return {
        "id": "location", "title": "Site location",
        "summary": [f"The site is in {county.get('name') or 'a county that is not available'}, in the "
                    f"{huc8.get('name') or NOT_AVAILABLE} watershed."],
        "tables": [table("location", "Where the site sits", [("item", "Item"), ("value", "Value")], rows, "")],
        "notes": ["Service area boundaries are mostly EPA estimates; check with the water system before relying on them."],
        "sources": [source_line(data, f) for f in ("missouri_counties.geojson", "watersheds_huc12.geojson",
                                                    "aquifers.geojson", "alluvium.geojson", "service_areas.geojson")],
    }


def _surface_section(req, trace, surface, data):
    """Surface water: nearest gages on the river, modeled flow, Corps reservoirs."""
    # The 7Q10 columns are left out when no gage in the table has a 7Q10
    # (USGS has not published one for them): a column of "not available"
    # would only look like a result. The summary says why they are missing.
    no_low_flow = bool(surface["gages"]) and all(g["q7_10_cfs"] is None for g in surface["gages"])
    gage_columns = [("name", "Gage"), ("id", "Site ID"), ("where", "Where"), ("river_mi", "River miles"),
                    ("flow_cfs", "Flow (cfs)"), ("flow_kind", "Flow is a"), ("flow_date", "Date"), ("latest_cfs", "Latest reading (cfs)"),
                    ("condition", "Flow for the date"), ("q7_10_cfs", "7Q10 low flow (cfs)"),
                    ("request_pct_of_low_flow", "Amount as % of 7Q10"),
                    ("request_pct_of_flow", "Amount as % of latest daily mean flow")]
    if no_low_flow:
        gage_columns = [c for c in gage_columns if c[0] not in ("q7_10_cfs", "request_pct_of_low_flow")]
    gage_table = table(
        "gages", "Nearest active streamgages on the same river", gage_columns,
        surface["gages"],
        "No active streamgage on the traced river." if trace.get("gages_known", False)
        else "not available (the river trace or its list of gages did not load).")
    model = surface["model"]
    model_rows = [{"item": "Modeled flow at the site now (National Water Model)",
                   "value": show(model.get("flow_cfs"), 0, "cfs"), "time": model.get("time") or NOT_AVAILABLE},
                  {"item": "Estimated low flow at the site (StreamStats)", "value": NOT_AVAILABLE,
                   "time": "Not yet connected in this pilot"}]
    lake_rows = surface["lakes"]
    # Feet above the top of the conservation pool is a newer field; the
    # column appears once any listed lake publishes it.
    has_pool_height = any(row["ft_above_cons_top"] is not None for row in lake_rows)
    lake_columns = [("name", "Lake or project"), ("pct_full", "Conservation pool full (%)")]
    if has_pool_height:
        lake_columns.append(("ft_above_cons_top", "Above top of conservation pool (ft)"))
    lake_columns += [("reading_date", "Reading date"), ("outflow_cfs", "Release (cfs)"), ("outflow_date", "Release date")]
    within = f"within {show(req['trace_mi'])} miles of the site"
    summary = []
    if not trace.get("gages_known", False):
        summary.append("Streamgages on the river: not available (the river trace or its list of gages did not load).")
    elif surface["gages"]:
        g = surface["gages"][0]
        summary.append(f"Nearest gage: {g['name']}, {show(g['river_mi'], 1)} river miles {g['where'].lower()}, "
                       f"flow {show(g['flow_cfs'])} cfs on {day_text(g['flow_date'])} "
                       f"({(g['condition'] or NOT_AVAILABLE).lower()} for the date).")
    else:
        summary.append("No active streamgage was found on the traced river.")
    if req["cfs"] is not None:
        summary.append(f"The amount to compare is {show(req['cfs'], 2)} cfs.")
    if no_low_flow:
        summary.append("USGS has not published a 7Q10 low flow for these gages, so the table leaves out the "
                       "7Q10 comparison; it appears when USGS publishes one.")
    return {
        "id": "surface", "title": "Surface water",
        "summary": summary,
        "tables": [
            gage_table,
            table("model", "Flow estimates at the site", [("item", "Estimate"), ("value", "Value"), ("time", "Time")],
                  model_rows, ""),
            # The id stays "corps" so saved links and checks keep working.
            table("corps", f"Lakes {within}"
                  + (", and the Missouri River system release" if surface["on_missouri_mainstem"] else ""),
                  lake_columns, lake_rows,
                  f"No lake {within}" + ("." if surface["on_missouri_mainstem"]
                                          else ", and the site's river is not the Missouri River.")),
        ],
        "notes": [n for n in [
            "Flows are provisional USGS data. 'Flow for the date' compares the daily mean with past flows on the same day of the year.",
            "The modeled flow is a NOAA National Water Model estimate, not a measurement.",
            "Lake percent full is the same reading the Lakes tab shows. Releases are Corps of Engineers values with their own date; "
            "the Missouri River system release is the flow from Gavins Point Dam (South Dakota), the lowest main stem dam.",
            "Above top of conservation pool: a positive number means the lake is in its flood pool." if has_pool_height else None,
        ] if n],
        "sources": [source_line(data, "streamgages.geojson"), source_line(data, "lakes.geojson"),
                    source_line(data, "corps_reservoirs.json"),
                    {"name": "National Water Model (NOAA National Water Prediction Service)", "publisher": "NOAA",
                     "data_date": (model.get("time") or "")[:10] or None, "retrieved": "live"},
                    {"name": "River trace (USGS Network-Linked Data Index)", "publisher": "USGS",
                     "data_date": None, "retrieved": "live"}],
    }


def _groundwater_section(req, place, near, ground, data):
    """Groundwater: observation wells, well records summary, karst."""
    obs = table("obs_wells", ground["obs_note"],
                [("name", "Well"), ("id", "Site ID"), ("dist_mi", "Miles away"), ("level_ft", "Depth to water (ft)"),
                 ("level_date", "Date"), ("change_30d_ft", "30-day change (ft)"), ("trend", "Trend"),
                 ("percentile_class", "Level for the date")],
                ground["obs_rows"], f"No observation well within {NEAREST_OBS_WELL_MAX_MILES} miles.")
    records = table("well_records", f"Water well records within {show(req['radius_mi'], 1)} miles",
                    [("type", "Well type"), ("count", "Wells"), ("median_depth_ft", "Typical depth (ft)"),
                     ("median_level_ft", "Typical water level (ft below ground)"),
                     ("median_yield_gpm", "Typical yield (gal/min)")],
                    ground["record_rows"], "No well records in the radius.")
    karst_rows = [
        {"feature": "Springs", "count": len(near["springs"])},
        {"feature": "Sinkholes", "count": len(near["sinkholes"])},
        {"feature": "Losing stream segments", "count": len(near["losing_streams"])},
    ]
    return {
        "id": "groundwater", "title": "Groundwater",
        "summary": [f"{show(ground['well_count'])} water well record(s) within {show(req['radius_mi'], 1)} miles. "
                    f"Aquifer: {place.get('aquifer') or NOT_AVAILABLE}."],
        "tables": [obs, records,
                   table("karst", "Karst features in the radius (springs, sinkholes, losing streams)",
                         [("feature", "Feature"), ("count", "Count")], karst_rows, "")],
        "notes": ["Typical values are medians. Public water supply wells are not mapped; they are counted by county under Existing water uses.",
                  "Depth to water: a larger number means the water is lower."],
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
            plants.append(_plant_row(row["props"], row["where"], row["river_mi"], row["dist_mi"]))
            seen.add(row["id"])
    for miles, feature in near["plants"]:
        if feature["properties"]["plant_id"] not in seen:
            plants.append(_plant_row(feature["properties"], "Radius", None, miles))
    return plants


def _uses_section(req, trace, near, county, pws, public_wells, private, data):
    """Existing uses: power plants, public water systems (counts), people and private wells."""
    plants = plant_rows(trace, near)
    county_rows = [
        {"item": "Public water systems serving the county", "value": show(pws.get("systems"))},
        {"item": "Community water systems", "value": show(pws.get("community_systems"))},
        {"item": "Population served by community systems (system totals)", "value": show(pws.get("population_served"))},
        {"item": "Public water supply well records in the county", "value": show(public_wells)},
    ]
    private_rows = [
        {"item": f"People within {show(req['radius_mi'], 1)} miles (2020 Census)", "value": show(private["people"])},
        {"item": "People inside a mapped public water service area", "value": show(private["on_public"])},
        {"item": "People likely on private wells", "value": show(private["private"])},
        {"item": f"Estimated private well use ({PRIVATE_WELL_GALLONS_PER_PERSON} gal per person per day)",
         "value": show(private["gallons"], 0, "gal/day")},
    ]
    return {
        "id": "uses", "title": "Existing water uses",
        "summary": [f"{len(plants)} power plant(s) in the radius or along the traced river. "
                    f"Estimated private well use within the radius: {show(private['gallons'], 0, 'gallons per day')}."],
        "tables": [
            table("plants", "Power plants and their cooling water use",
                  [("name", "Plant"), ("where", "Where"), ("river_mi", "River miles"), ("dist_mi", "Miles away"),
                   ("primary_fuel", "Fuel"), ("capacity_mw", "Capacity (MW)"),
                   ("cooling_water_source", "Cooling water source"), ("withdrawal_mgd", "Withdrawal (million gal/day)"),
                   ("consumption_mgd", "Consumption (million gal/day)"), ("water_year", "Water data year")],
                  plants, "No power plant in the radius or along the traced river."),
            table("pws", f"Public water systems in {county.get('name') or 'the county'} (counts only)",
                  [("item", "Item"), ("value", "Value")], county_rows, ""),
            table("private", "People and private well use in the radius", [("item", "Item"), ("value", "Value")],
                  private_rows, ""),
            table("pending", "Data this pilot does not include", [("item", "Data"), ("value", "Status")],
                  [{"item": "Registered major water users", "value": "Not in public data"}], ""),
        ],
        "notes": [n for n in [
            state_line_note(near),
            "Public water system locations are not shown. County population figures are system totals, and systems serving several counties are counted in each.",
            "People are counted by Census block interior points inside the radius. A block counts as on public water when its interior point is inside a mapped service area."] if n],
        "sources": [source_line(data, "power_plants.geojson"), source_line(data, "pws_by_county.json"),
                    source_line(data, "water_wells_public_by_county.json"),
                    source_line(data, "population_blocks/index.json"), source_line(data, "service_areas.geojson")],
    }


def _plant_row(props, where, river_mi, dist_mi):
    """One row of the power plant table."""
    return {"name": props.get("name"), "where": where,
            "river_mi": round(river_mi, 1) if river_mi is not None else None,
            "dist_mi": round(dist_mi, 1), "primary_fuel": props.get("primary_fuel"),
            "capacity_mw": props.get("capacity_mw"), "cooling_water_source": props.get("cooling_water_source"),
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
    trace_rows = [{"layer": {"gage": "Streamgage", "dam": "Dam", "plant": "Power plant"}[r["layer"]],
                   "name": r["name"], "id": r["id"], "where": r["where"], "river_mi": round(r["river_mi"], 1),
                   "dist_mi": round(r["dist_mi"], 1)} for r in trace.get("rows", [])]
    radius_dams = [{"name": f["properties"]["name"], "nid": f["properties"]["nid"], "dist_mi": round(m, 1),
                    "hazard": f["properties"].get("hazard"), "height_ft": f["properties"].get("height_ft"),
                    "normal_storage_acft": f["properties"].get("normal_storage_acft"),
                    "purposes": f["properties"].get("purposes")} for m, f in near["dams"]]
    return {
        "id": "search", "title": "Everything found",
        "summary": [f"Radius {show(req['radius_mi'], 1)} miles; river trace {show(req['trace_mi'])} miles up and down"
                    + (f" (traced {show(trace.get('length_mi'), 1)} miles in total)." if trace.get("available") else " (not available).")],
        "tables": [
            table("found", "Records found in each search area (n/a: searched by radius only)",
                  [("layer", "Layer"), ("radius", "Radius"), ("up", "Up"), ("down", "Down")], rows, ""),
            table("trace", "Along the traced river",
                  [("layer", "Type"), ("name", "Name"), ("id", "ID"), ("where", "Where"),
                   ("river_mi", "River miles from site"), ("dist_mi", "Straight-line miles")],
                  trace_rows, "Nothing found along the traced river." if trace.get("available") else "River trace not available."),
            table("radius_gages", "Active streamgages in the radius",
                  [("name", "Gage"), ("id", "Site ID"), ("dist_mi", "Miles away"), ("flow_cfs", "Flow (cfs)"),
                   ("flow_date", "Date"), ("percentile_class", "Flow for the date")],
                  [{"name": f["properties"]["name"], "id": f["properties"]["id"], "dist_mi": round(m, 1),
                    "flow_cfs": f["properties"].get("flow_cfs"), "flow_date": f["properties"].get("flow_date"),
                    "percentile_class": f["properties"].get("percentile_class")} for m, f in active_gages_in_radius],
                  "No active streamgage in the radius."),
            table("radius_dams", "Dams in the radius",
                  [("name", "Dam"), ("nid", "Inventory ID"), ("dist_mi", "Miles away"), ("hazard", "Hazard class"),
                   ("height_ft", "Height (ft)"), ("normal_storage_acft", "Normal storage (acre-ft)"), ("purposes", "Purposes")],
                  radius_dams, "No dams in the radius."),
        ],
        "notes": [f"Dams and power plants count as on the river when within {show(RIVER_CORRIDOR_MILES, 1)} mile of the traced line (a corridor 1 mile wide)."],
        "sources": [],
    }


def _map_layers(req, trace, near):
    """Points and lines for the map. Every one of them also appears in a table."""
    points = []
    for row in trace.get("rows", []):
        points.append({"layer": row["layer"], "name": row["name"], "lat": row["lat"], "lon": row["lon"], "where": row["where"]})
    for miles, feature in near["obs_wells"] or nearest_active_obs_wells(near["obs_wells_wide"], near["obs_wells_data_date"]):
        lat, lon = point_of(feature)
        points.append({"layer": "obs_well", "name": feature["properties"]["name"], "lat": lat, "lon": lon, "where": "Radius"})
    for miles, feature in near["dams"]:
        lat, lon = point_of(feature)
        points.append({"layer": "dam", "name": feature["properties"]["name"], "lat": lat, "lon": lon, "where": "Radius"})
    return {"site": [req["lat"], req["lon"]], "radius_mi": req["radius_mi"],
            "up_line": trace.get("up_line"), "down_line": trace.get("down_line"), "points": points}
