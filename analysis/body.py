"""
Sections 1 to 4 of the survey report: what each one shows under its answer.

Each function returns the section's blocks in reading order. A block is one of
  {"text": sentence, "law": "law 4(7)" or absent}
  {"figure": "map", "ruler", "profile", "flow" or "wells"}
  {"table": table}      one table (a row's missing key prints as a blank cell)
The page draws the blocks as they come (js/render.js). Section 5 (drawdown) is
drawn by the drawdown engine, and section 6 (drought) is the drought and
declarations sections of the result. Long tables are in Appendix B, numbered
like the sections.
"""

from analysis import answers
from analysis.low_flow import record_words, share_of_tiny
from analysis.query import NOT_AVAILABLE, day_text, show, table
from analysis.words import (
    MONTHS, capital, central, cfs_exact, chosen_miles, count, gallons, listed, miles, near_miles, share,
    the_stream, with_unit,
)

RULER_MILES = 40   # the ruler is shown here when a point is this close to the state line; else in Appendix B1
NOT_PUBLIC = "not in public data"
SHORT_RECORD_YEARS = 20   # a gage record shorter than this is called short


def body(parts):
    """The blocks of sections 1 to 4, by section id."""
    return {"border": where_blocks(parts), "river": river_blocks(parts), "uses": uses_blocks(parts),
            "groundwater": groundwater_blocks(parts)}


def _text(sentence, law=None):
    """A sentence block."""
    return {"text": sentence, **({"law": law} if law else {})}


# ---- 1. Where it is -----------------------------------------------------------------------

def shows_ruler(border):
    """True when any point is close enough to the state line for the ruler to help."""
    return any(p["miles_to_line"] is not None and p["miles_to_line"] <= RULER_MILES for p in border["points"])


def where_blocks(parts):
    """The map, the ruler when the line is near, what the point sits in, and what was entered."""
    border, req = parts["border"], parts["req"]
    main = border["points"][0]
    band = answers.band_sentence(parts)
    rules = f"{answers.RULE_30} {answers.YEARLY_REPORT}"
    blocks = [_text(f"{band} {rules}" if band else rules, "law 2, 3"), {"figure": "map"}] + ([{"figure": "ruler"}] if shows_ruler(border) else [])
    blocks.append({"table": _place_table(parts)})
    blocks.append(_text("Entered: " + "; ".join(_entered(parts)) + "."))
    blocks += [_text(note) for note in parts["scenario"]["notes"]]
    blocks.append(_text(" ".join(answers.county_notice(border, whole=True)), "law 4(7)"))
    if main.get("near_county_line"):
        blocks.append(_text("The lines used are Census Bureau lines, not legal boundaries."))
    if len(border["points"]) > 1:
        for point in border["points"]:
            blocks.append(_text(_point_sentence(point, border)))
    if req["radius_mi"] and answers.crosses_line(parts):
        blocks.append(_text("Part of the search circle is outside Missouri."))
    return blocks


def _place_table(parts):
    """What the point sits in, in six rows. The page adds the aquifer below when the drawdown run names one."""
    place = parts["place"]
    aquifer = place.get("aquifer") or NOT_AVAILABLE
    if aquifer.startswith("No principal aquifer"):
        aquifer = "None mapped at the surface"
    huc8 = place.get("huc8") or {}
    systems = [s.get("system_name") or NOT_AVAILABLE for s in place.get("service_areas") or []]
    rows = [
        {"item": "County", "value": parts["county_name"]},
        {"item": "River or stream", "value": capital(parts["river"]["label"]) + answers.away_words(parts["river"])
         if parts["river"]["label"] else NOT_AVAILABLE},
        {"item": "Watershed", "value": huc8.get("name") or NOT_AVAILABLE},
        {"row_id": "aquifer", "item": "Main aquifer at the surface", "value": aquifer},
        {"item": "On river sand and gravel", "value": "Yes" if place.get("in_alluvium") else "No"},
        {"item": "Public water service area at the point", "value": "; ".join(systems) if systems else "None mapped"},
    ]
    return table("place", "The place", [("item", "What"), ("value", "At this point")], rows, "")


def _entered(parts):
    """What was typed in, as short phrases."""
    req, scenario = parts["req"], parts["scenario"]
    said = [f"{with_unit(show(req['gpd']), 'gallon')} a day" if req["gpd"] else "no amount",
            "all 12 months" if len(scenario["months"]) == 12 else scenario["months_text"],
            f"a {req['radius_mi']:g}-mile search", "wells counted to 10 miles",
            f"the river traced {chosen_miles(req['trace_mi'])} each way"]
    if scenario["source_type"] != "not stated":
        said.append(f"source: {scenario['source_type_text'].lower()}")
    if scenario["transport"] != "not stated":
        said.append(f"moved by: {scenario['transport_text'].lower()}")
    if scenario["peak_gpm"] is not None:
        said.append(f"peak rate {with_unit(show(scenario['peak_gpm']), 'gallon')} a minute")
    if scenario["end_use_description"]:
        said.append(f"use, as described: {scenario['end_use_description'].rstrip('.')}")
    others = sum(1 for p in scenario["points"] if p["role"] == "withdrawal") - 1
    if others:
        said.append(count(others, "more withdrawal point"))
    return said


def _point_sentence(point, border):
    """ "Withdrawal 2: Bates County, 12.1 miles inside the state line." """
    side = "inside" if point["inside_missouri"] else "outside"
    county = f"{point['county']}, " if point.get("county") else ""
    label = "Place of use" if point["role"] == "end_use" else point["label"]
    text = f"{label}: {county}{miles(point['miles_to_line'])} {side} the state line{', ' + answers.TOO_CLOSE if point['near_threshold'] else ''}."
    if point["role"] == "end_use" and border["main_to_end_use_miles"] is not None:
        text += f" It is {miles(border['main_to_end_use_miles'])} in a straight line from Withdrawal 1."
    return text


# ---- 2. River and flow ---------------------------------------------------------------------------

def river_blocks(parts):
    """The river strip, the flow chart, one table of flows beside the amount, and the sentences that apply."""
    trace, surface = parts["trace"], parts["surface"]
    gage = surface["gages"][0] if surface["gages"] else None
    blocks = []
    if trace.get("available"):
        blocks.append({"figure": "profile"})
    if gage:
        blocks.append({"figure": "flow"})
    rows = flow_rows(parts, gage)
    if rows:
        at_gage = "" if not gage or gage["at_point"] else f", at the {gage['town']} gage, {answers.river_miles(gage)}"
        columns = [("flow", "Flow"), ("when", "When"), ("cfs", "Cubic feet per second (cfs)"), ("gallons", "Gallons a day")]
        if parts["req"]["cfs"]:
            columns.append(("share", "This amount is"))
        caption = f"{capital(parts['river']['the'])}'s flow{' beside this amount' if parts['req']['cfs'] else ''}{at_gage}"
        # "blanks": the row for a low flow that is not available leaves its other cells empty. "stacks": on a phone each row is a
        # block of its own, so that no column falls off the screen.
        blocks.append({"table": {**table("river_flows", caption, columns, rows, ""), "blanks": True, "stacks": True}})
    if parts["low_flow"]["cfs"] is None and trace.get("available"):
        blocks.append(_text(answers.no_low_flow_here(parts)))
    return blocks + [_text(sentence) for sentence in _river_sentences(parts, gage)]


def _flow_row(name, when, flow, amount, note="", **extra):
    """One flow: its name, when, cfs, gallons a day and the amount beside it."""
    return {"flow": name, "when": when, "cfs": cfs_exact(flow) + note, "gallons": gallons(flow, 3), "share": share(amount, flow), "flow_cfs": flow, **extra}


def flow_rows(parts, gage):
    """The rows of the section's one table, each only when there is a value for it."""
    amount, low = parts["req"]["cfs"] or None, parts["low_flow"]
    site = answers.at_site(parts["river"])
    rows = []
    if gage:
        rows += _gage_rows(parts, gage, amount)
    rows += low_flow_rows(low, gage, amount, site)
    if gage:
        context = parts["flow"]["gages"][0]
        since = context["regulated_record_low_cfs"] is not None
        lowest = context["regulated_record_low_cfs"] if since else context["record_low_cfs"]
        if lowest is not None:
            when = context["regulated_record_low_when" if since else "record_low_when"]
            rows.append(_flow_row("Lowest day on record" + (", since October 1967" if since else ""), when, lowest, amount))
        joining = parts["surface"]["joining"]
        if joining:
            known = joining.get("q7_10_cfs") is not None
            rows.append(_flow_row(f"{joining['name'].split(',')[0]}, which joins below that gage and above this point: {'low flow' if known else 'latest day'}",
                                  joining.get("low_flow_period") if known else day_text(joining["flow_date"]),
                                  joining["q7_10_cfs"] if known else joining["flow_cfs"], amount))
    if low["cfs"] is None and parts["trace"].get("available"):
        rows.append({"row_id": "low-flow-at-site", "flow": f"{site}: low flow", "cfs": "not available"})
    model, name = parts["surface"]["model"], f"{site}: NOAA model, not a measurement"
    if model.get("flow_cfs") is not None:
        when = central(model.get("time"))
        rows.append(_flow_row(name, f"{when[0]}, {day_text(when[1])}" if when else "time not given", model["flow_cfs"], amount))
    elif parts["trace"].get("available"):
        rows.append({"flow": name, "cfs": NOT_AVAILABLE})
    # One way of saying a small share in the whole column, so the eye can compare down it: with a percent in it, "0.77%" and not "1 part in 130".
    if any(row.get("share", "").endswith("%") for row in rows):
        for row in rows:
            if row.get("share", "").startswith("1 part in"):
                row["share"] = share(amount, row["flow_cfs"], percent=True)
    return rows


def _gage_rows(parts, gage, amount):
    """The nearest gage's latest day, latest reading, middle flow and driest month's dry day."""
    context = parts["flow"]["gages"][0]
    rows = []
    if gage["flow_cfs"] is not None:
        rows.append(_flow_row("Latest day (the day's average)", day_text(gage["flow_date"]), gage["flow_cfs"], amount,
                              answers.for_the_date(gage)))
    reading = central(gage["latest_time"]) if gage["latest_time"] else None
    if gage["latest_cfs"] is not None and reading:
        rows.append(_flow_row("Latest reading", f"{reading[0]}, {day_text(reading[1])}", gage["latest_cfs"], amount))
    since = context["regulated_median_cfs"] is not None
    middle = context["regulated_median_cfs"] if since else context["median_cfs"]
    years = f"{'October 1967' if since else context['begin_year']} to {context['regulated_end_year' if since else 'end_year']}"
    if middle is not None:
        rows.append(_flow_row("Middle of all days on record", years, middle, amount))
    dry, month = answers.dry_day(context)
    if dry is not None:
        rows.append(_flow_row("A dry day in the driest month entered (1 day in 10 is lower)", f"{month} days, {years}", dry, amount))
    return rows


def low_flow_rows(low, gage, amount, site="At this point"):
    """
    The low flow row or rows (analysis/low_flow.py):
    the low flow at the gage or gages used and, when it was scaled or estimated, at this point
    (site: how the rows name the place, answers.at_site).
    """
    rows = []
    for used, row_id in ((low["gage"], "low-flow"), (low["between"], "low-flow-second")):
        if used:
            where = "" if gage and used["id"] == gage["id"] else f" at the {used['town']} gage"
            rows.append(_flow_row(f"Low flow{where} (driest week, about 1 year in 10)", record_words(used, table=True), used["q7_10_cfs"], amount, row_id=row_id))
    if low["status"] == "scaled":
        how = ("worked out between the two gages" if low["between"] else
               "scaled by drainage area" if low["gage"]["ratio"] else f"with {listed(s['name'] for s in low['springs'])} added")
        rows.append(_flow_row(f"{site}: low flow, {how}", "both records" if low["between"] else "same years", low["cfs"], amount, row_id="low-flow-at-site"))
    if low["other"]:
        rows.append(_flow_row(f"{site}: low flow, from the {low['other']['town']} gage instead", record_words(low["other"], table=True), low["other"]["cfs"], amount,
                              row_id="low-flow-other"))
    if low["status"] == "estimate":
        row = _flow_row(f"{site}: low flow, a USGS StreamStats estimate{', error unknown' if low['outside_range'] else ''}", f"asked {day_text(low['date'])}" if low.get("date") else "not dated", low["cfs"], amount, row_id="low-flow-at-site")
        rows.append({**row, "cfs": "under 0.1", "gallons": "under " + gallons(0.1, 2), "share": share_of_tiny(amount)} if low["cfs"] < 0.1 else row)
    return rows


def _river_sentences(parts, gage):
    """The section's closing sentences, each only when it is true here."""
    amount, surface = parts["req"]["cfs"] or None, parts["surface"]
    said = []
    if gage:
        said += answers.two_periods(parts)
        said.append("The gage measures what is left after everyone upstream has taken water. It does not show who.")
        context = parts["flow"]["gages"][0]
        if context["begin_year"] and context["end_year"] and context["end_year"] - context["begin_year"] < SHORT_RECORD_YEARS:
            said.append(f"Its record is short: {context['begin_year']} to {context['end_year']}.")
        below = answers.months_below(parts, amount)
        if below:
            said.append(f"{below}, a dry day at the gage is below this amount.")
    if surface["on_missouri_mainstem"]:
        release = next((r for r in surface["lakes"] if "Gavins Point" in (r["name"] or "")), None)
        if release and release["outflow_cfs"] is not None:
            said.append(f"Gavins Point Dam, the last of the Corps' six dams on the Missouri River going downstream, released {show(release['outflow_cfs'])} cfs on "
                        f"{day_text(release['outflow_date'])}.")
        targets = [t for t in parts["flow"]["gages"][0]["targets"] if t["cfs"] is not None] if gage else []
        if targets:
            said.append("The Corps of Engineers' navigation flow targets at this gage are "
                        + listed(f"{show(t['cfs'])} cfs ({t['label'].split('-')[0].lower()} service)" for t in targets) + ".")
        elif gage and parts["flow"]["has_targets"]:
            said.append("The Corps of Engineers sets no navigation flow target at this gage.")
    return said


# ---- 3. Existing uses ----------------------------------------------------------------------------------

def uses_blocks(parts):
    """Wells by distance, one table of who uses water, and the sentences that apply."""
    blocks = [{"figure": "wells"}, {"table": _users_table(parts)}, _text("A record does not prove a well is still in use.")]
    blocks += [_text(sentence) for sentence in answers.private_well_sentences(parts)]
    # The page adds, once the drawdown run is ready, where the supply wells are shown.
    blocks.append({**_text("Public supply wells are counted by county here."), "id": "supply-wells"})
    share_in = parts["near"]["missouri_share"]
    if answers.crosses_line(parts) and share_in is not None:
        blocks.append(_text(f"About {round(share_in * 100)}% of the search circle is in Missouri. People and wells are counted "
                            "for that part only."))
    return blocks


def _users_table(parts):
    """Every kind of water user, what is on record, and what it takes."""
    req, wells, pws = parts["req"], parts["wells"], parts["pws"]
    counts = dict(answers.well_kinds(parts))
    rows = []
    names = {"domestic": f"Home wells {answers.within(req)}", "high_yield": f"High-yield wells {answers.within(req)}",
             "multi_family": f"Shared home wells {answers.within(req)}"}
    for key, name in names.items():
        nearest = next((n for n in wells["nearest"] if n["key"] == key), None)
        n = counts.get(answers.TYPE_WORDS[key], 0)
        rows.append({"user": name, "record": (f"{n:,}" if n else "none") + f", nearest {near_miles(nearest['dist_mi'])}" if nearest
                     else "none within 10 miles", "water": "not measured" if key == "domestic" else NOT_AVAILABLE})
    county = parts["county_name"]
    rows += [
        {"user": f"Public supply wells in {county}", "record": show(parts["public_wells"]), "water": NOT_AVAILABLE},
        {"user": f"Community water systems that reach {county}",
         "record": f"{show(pws.get('community_systems'))}, serving {show(pws.get('population_served'))} people in all, {answers.OUTSIDE_TOO}", "water": NOT_AVAILABLE},
        *_plant_rows(parts),
        {"user": f"People {answers.within(req)} (2020 Census)", "record": show(parts["private"]["people"]), "water": "see below"},
        {"user": "Registered major water users", "record": NOT_PUBLIC, "water": NOT_PUBLIC},
        {"user": "Projected in-state uses", "record": NOT_PUBLIC, "water": NOT_PUBLIC},
    ]
    return table("users", "Who uses water", [("user", "User"), ("record", "On record"), ("water", "Water used")], rows, "")


def _plant_rows(parts):
    """Power plants on the river and in the circle, one row each; one row saying none when there are none."""
    trace = parts["trace"].get("available")
    where = f"on {parts['river']['the']} within {chosen_miles(parts['req']['trace_mi'])}{answers.followed(parts)}" if trace else answers.within(parts["req"])
    plants = answers.water_plants(parts)
    if not plants:
        return [{"user": f"Power plants {where}", "record": "none that take cooling water" if parts["plants"] else "none", "water": "none"}]
    rows = []
    for plant in plants:
        away = answers.plant_miles(plant) if plant["river_mi"] is not None else f"{miles(plant['dist_mi'])} away"
        used = NOT_AVAILABLE if plant["withdrawal_mgd"] is None else (
            f"{show(plant['withdrawal_mgd'], 1)} million gallons a day taken ({plant['water_year'] or 'year not stated'})")
        place = ("nearby" if plant["river_mi"] is None else f"on {parts['river']['the']}" if plant["on_river"] else
                 f"on {the_stream(plant['river'])}" if plant["river"] else "on a bigger river downstream" if plant["on_river"] is False else
                 "downstream")
        rows.append({"user": f"Power plant {place}", "record": f"{plant['name']}, {away}", "water": used})
    return rows


# ---- 4. Groundwater and wells ------------------------------------------------------------------------------

def groundwater_blocks(parts):
    """The nearest observation well's level, typical wells within the radius, and mapped karst."""
    req, ground = parts["req"], parts["ground"]
    blocks = []
    well = ground["obs_rows"][0] if ground["obs_rows"] else None
    if well and well.get("level_ft") is not None:
        blocks.append({**_text(_level_sentence(well, bool(ground["surface_well"]))), "id": "obs-well", "aquifer": well.get("aquifer")})
    rows = [{"kind": capital(answers.TYPE_WORDS[answers.type_key(r["type"])]), "wells": f"{r['count']:,}",
             "depth": show(r["median_depth_ft"]), "level": show(r["median_level_ft"]), "yield": show(r["median_yield_gpm"])}
            for r in ground["record_rows"]]
    blocks.append({"table": table(
        "typical_wells", f"Wells on record {answers.within(req)}",
        [("kind", "Kind"), ("wells", "Wells"), ("depth", "Typical depth (ft)"), ("level", "Typical water level (ft down)"),
         ("yield", "Typical yield (gallons a minute)")], rows, "none.")})
    if rows:
        blocks.append(_text("Typical is the middle value."
                            + (f" This amount is {with_unit(answers.gpm(req), 'gallon')} a minute." if req["gpd"] else "")
                            + (" Kinds and yields are as filed; some records do not fit the state's definitions." if any(map(_unlike_its_kind, ground["record_rows"])) else "")))
    karst = answers.karst_counts(parts["near"])
    blocks.append(_text(f"{listed(text for _, text in karst)} {'is' if sum(n for n, _ in karst) == 1 else 'are'} mapped "
                        f"{answers.within(req)}." if karst else
                        f"No springs, sinkholes or losing streams are mapped {answers.within(req)}."))
    return blocks


def _unlike_its_kind(row):
    """True when a kind's typical yield is on the wrong side of the state's 70 gallons a minute: a home well's pump cannot make it, a high-yield well's can."""
    kind, rate = answers.type_key(row["type"]), row["median_yield_gpm"]
    return rate is not None and (kind == "domestic" and rate >= answers.HIGH_YIELD_GPM or kind == "high_yield" and rate < answers.HIGH_YIELD_GPM)


def _level_sentence(well, first=False):
    """
    first: the bold answer has named two wells, so the sentence says which.
    "Water stands 22.67 feet below ground on Dec 30, 2026, 0.39 foot lower than 30 days before." Without a
    ranking for the date the bold answer gives the level already, so the sentence gives its date and change.
    """
    text = (f"Water stands {answers.ground_level(well['level_ft'], 2)} on {day_text(well['level_date'])}" if well.get("percentile_class")
            else f"That level is from {day_text(well['level_date'])}")
    text = f"At the first well, {text[0].lower()}{text[1:]}" if first else text
    change = well.get("change_30d_ft")
    if change is not None:
        size = abs(round(change, 2))
        text += (", the same as 30 days before" if not size else
                 f", {size:.2f} {'foot' if size <= 1 else 'feet'} {'lower' if change < 0 else 'higher'} than 30 days before")
    rank = well.get("percentile")
    extreme = "lowest" if rank is not None and rank <= 1 else "highest" if rank is not None and rank >= 99 else None
    return text + "." + (f" Its level is among the {extreme} on record for this date." if extreme else "")
