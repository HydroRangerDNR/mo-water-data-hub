"""
The evidence board: public facts from the survey, filed under each item of
§ 640.406 RSMo (the Water Preservation Act) they bear on.

Each card holds the statute's exact words, a plain-language heading, the
facts from the survey's sections (each linked to its section), and one of
three statuses:
  - "public facts": the survey found public facts that bear on the item;
  - "not in public data": the item turns on information an applicant or
    staff would supply;
  - "staff determination": the item is a judgment for staff and the
    commission.
The board never rates, scores or decides anything. The facts are the same
facts the report sections show.

Above the seven .4 cards the page shows the statute's lead-in to them
(§ 640.406.4, quoted exactly), from intro() below; the result carries it
as "evidence_intro".

The quotes below are copied exactly from the statute (the tests check them
against a saved copy, character for character). Do not retype them.
"""

from analysis.query import NOT_AVAILABLE, day_text, percent_text, show

# § 640.406 RSMo, exact words, by subsection.
QUOTES = {
    '.2(1)': (
        'If the withdrawal and end use of water resources are within thirty miles of the border of '
        'the state'
    ),
    '.3': (
        'It shall be unlawful for any person to withdraw water from any water resource for '
        'exportation outside the state of Missouri by use of a pipeline facility, unless the '
        'withdrawal and ultimate end use of the water by the pipeline facility is within thirty miles '
        'of the state border.'
    ),
    '.4': (
        'The director shall review each water exportation permit application and all supporting '
        'materials to ensure all the following conditions have been met prior to accepting a water '
        'exportation permit application for public comment and review by the commission:'
    ),
    '.4(1)': (
        'There are water resources available in the volumes and withdrawal rates requested by the '
        'applicant for export;'
    ),
    '.4(2)': (
        'The applicant has demonstrated both a present need and beneficial use for the water '
        'resources.'
    ),
    '.4(3)': (
        'The volume and withdrawal rates requested by the applicant shall not interfere with existing '
        'and projected in-state beneficial uses;'
    ),
    '.4(4)': (
        'The applicant has demonstrated that water in the amounts and rates requested can feasibly be '
        'exported to meet its intended beneficial uses;'
    ),
    '.4(5)': (
        'The applicant has provided relevant information and the director and the commission '
        'confirmed that issuance of a water exportation permit is necessary for the beneficial use of '
        "the applicant or the applicant's customers, and the beneficial use at the end-use location "
        'is not reasonably attainable through a method other than granting a water exportation permit '
        'under this section;'
    ),
    '.4(6)': (
        'In the event of a conflict between the beneficial use outside the state and the beneficial '
        'use needs in the state, the director and the commission shall prioritize the beneficial use '
        'needs of the state and its citizens over the applicant or other state;'
    ),
    '.4(7)': (
        'Whenever a person applies for a water exportation permit or water exportation permit '
        'renewal, the department shall send a written notice within thirty business days after '
        'receiving the permit application to the county commission of the county where the water for '
        'exportation is located.'
    ),
    '.7': (
        'This section shall be interpreted to allow one applicant to include multiple water '
        'withdrawals for exportation from various locations within one water exportation permit '
        'application.'
    ),
    '.12': (
        'Whenever a state of emergency is declared by the governor under section 44.100 for all or '
        'any part of the state, based on drought conditions, the department shall reevaluate any '
        'existing water exportation permit.'
    ),
}


PUBLIC_FACTS = "public facts"
NOT_IN_PUBLIC_DATA = "not in public data"
STAFF_DETERMINATION = "staff determination"
STATUS_TEXT = {
    PUBLIC_FACTS: "Public facts in this report",
    NOT_IN_PUBLIC_DATA: "Not in public data: applicant or staff",
    STAFF_DETERMINATION: "Staff determination",
}
STATUTE_LINK = "https://revisor.mo.gov/main/OneSection.aspx?section=640.406"

# The cards in order: subsection, plain-language heading, status.
CARDS = (
    (".2(1)", "Distance from the state border: withdrawal and end use", PUBLIC_FACTS),
    (".3", "Distance from the state border: pipeline", PUBLIC_FACTS),
    (".4(1)", "Water availability: volumes and withdrawal rates", PUBLIC_FACTS),
    (".4(2)", "Present need and beneficial use", NOT_IN_PUBLIC_DATA),
    (".4(3)", "Existing and projected in-state uses", PUBLIC_FACTS),
    (".4(4)", "Whether the water can feasibly be moved to its use", NOT_IN_PUBLIC_DATA),
    (".4(5)", "Whether a permit is necessary for the use", NOT_IN_PUBLIC_DATA),
    (".4(6)", "Conflict between out-of-state and in-state use", STAFF_DETERMINATION),
    (".4(7)", "County notice", PUBLIC_FACTS),
    (".12", "Drought emergency declared by the governor", PUBLIC_FACTS),
)


def fact(text, section_id):
    """One fact on a card: its words and the report section it comes from."""
    return {"text": text, "section_id": section_id}


def _border_facts(parts):
    """Facts for .2(1) and .3: each point's side of the line and distance to it."""
    border = parts["border"]
    facts = []
    line = ("the simplified state outline (approximate)" if border["line_approximate"]
            else "the detailed Census state line (generalized to about 10 m)")
    for point in border["points"]:
        side = "inside Missouri" if point["inside_missouri"] else "outside Missouri"
        text = f"{point['label']}: {side}, {show(point['miles_to_line'], 1)} miles from the state line"
        if point["near_threshold"]:
            text += "; within 1 mile of 30 miles, so a survey-grade line would be needed to settle the distance"
        facts.append(fact(text + ".", "scenario"))
    if not any(p["role"] == "end_use" for p in border["points"]):
        facts.append(fact("End use: no point entered, so its distance is not available.", "scenario"))
    facts.append(fact(f"Distances are measured to {line}.", "scenario"))
    return facts


def _availability_facts(parts):
    """Facts for .4(1): flow at the nearest gages and groundwater records."""
    facts = []
    scenario = parts["scenario"]
    if scenario["amount_gpd"] is not None:
        facts.append(fact(f"Amount to compare: {show(scenario['amount_gpd'])} gallons per day "
                          f"({show(scenario['amount_cfs'], 2)} cfs); months: {scenario['months_text']}.", "scenario"))
    if scenario["peak_gpm"] is not None:
        facts.append(fact(f"Peak rate as described: {show(scenario['peak_gpm'])} gallons per minute "
                          f"({show(scenario['peak_cfs'], 2)} cfs).", "scenario"))
    for gage in parts["flow"]["gages"]:
        facts.append(fact(f"{gage['name']}: {show(gage['today_cfs'])} cfs on {day_text(gage['today_date'])}; the amount is "
                          f"{percent_text(gage['amount_pct_today'])}% of it.", "flow"))
        if gage["low_p10_cfs"] is not None:
            month = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")[gage["low_p10_month"] - 1]
            facts.append(fact(f"{gage['name']}: lowest 10th-percentile flow of the chosen months {show(gage['low_p10_cfs'])} "
                              f"cfs ({month}); the amount is {percent_text(gage['amount_pct_low_p10'])}% of it.", "flow"))
        if gage["record_low_cfs"] is not None:
            facts.append(fact(f"{gage['name']}: {gage['record_low_label'][0].lower()}{gage['record_low_label'][1:]} "
                              f"{show(gage['record_low_cfs'])} cfs ({day_text(gage['record_low_date'])}).", "flow"))
        if gage.get("regulated_record_low_cfs") is not None:
            label = gage["regulated_record_low_label"]
            facts.append(fact(f"{gage['name']}: {label[0].lower()}{label[1:]} {show(gage['regulated_record_low_cfs'])} "
                              f"cfs ({day_text(gage['regulated_record_low_date'])}); the amount is "
                              f"{percent_text(gage['amount_pct_regulated_record_low'])}% of it.", "flow"))
        for target in gage["targets"]:
            facts.append(fact(f"{gage['name']}: {target['label']} {show(target['cfs'])} cfs.", "flow"))
    if not parts["flow"]["gages"]:
        facts.append(fact("No active streamgage on the traced river, so flow at a gage is not available.", "surface"))
    if not parts["flow"]["has_stats"]:
        facts.append(fact("Flow percentiles by month and the record low: not available.", "flow"))
    wells = parts["wells"]
    facts.append(fact(f"{show(wells['total'])} water well record(s) within 10 miles.", "wells"))
    return facts


def _use_facts(parts):
    """Facts for .4(3): wells by distance, public supply count, plants, private wells, drawdown screening."""
    facts = []
    wells = parts["wells"]
    for band in wells["bands"]:
        facts.append(fact(f"Well records {band['from_mi']} to {band['to_mi']} miles: {show(band['total'])}.", "wells"))
    for item in wells["nearest"]:
        facts.append(fact(f"Nearest {item['type'].lower()} record: {show(item['dist_mi'], 2)} miles.", "wells"))
    if wells["public_supply"]:
        facts.append(fact(f"Public water supply well records in {wells['public_supply']['county']}: "
                          f"{show(wells['public_supply']['count'])} (county count only).", "wells"))
    for plant in parts["plants"]:
        where = ("in the radius" if plant["where"] == "Radius"
                 else f"{plant['where'].lower()} {show(plant['river_mi'], 1)} river miles")
        withdrawal = ("withdrawal not available" if plant["withdrawal_mgd"] is None else
                      f"withdrawal {show(plant['withdrawal_mgd'], 1)} million gal/day in {plant['water_year'] or 'a year not stated'}")
        facts.append(fact(f"Power plant {plant['name']}, {where}: {withdrawal}.", "uses"))
    private = parts["private"]
    facts.append(fact(f"Estimated private well use in the radius: {show(private['gallons'], 0, 'gallons per day')}.", "uses"))
    facts.append(fact("Registered major water users: not in public data.", "uses"))
    screening = parts["drawdown"]
    if screening.get("enabled") and screening.get("available") and screening.get("section"):
        section = screening["section"]
        facts.append(fact(f"Drawdown screening (screening estimate with assumed aquifer values; not a finding): "
                          f"{section['nearest_label']}, {show(section['low_ft'], 1)} to {show(section['high_ft'], 1, 'ft')}.",
                          "drawdown"))
    return facts


def _need_facts(parts):
    """Facts for .4(2): the end use as described (the tool records it; it does not judge it)."""
    description = parts["scenario"]["end_use_description"]
    return [fact(f"End use as described: {description}.", "scenario")] if description else []


def _feasibility_facts(parts):
    """Facts for .4(4): the straight-line distance to the end use and the transport as described."""
    facts = []
    between = parts["border"]["main_to_end_use_miles"]
    if between is not None:
        facts.append(fact(f"Straight-line distance from Withdrawal 1 to the end use: {show(between, 1)} miles.", "scenario"))
    facts.append(fact(f"Transport as described: {parts['scenario']['transport_text']}.", "scenario"))
    return facts


def _county_facts(parts):
    """Facts for .4(7): the county of each withdrawal point and how close it is to a county line."""
    facts = []
    border = parts["border"]
    lines = ("simplified county lines (approximate)" if border["county_approximate"]
             else "detailed Census county lines (generalized to about 10 m)")
    for point in border["points"]:
        if point["role"] != "withdrawal":
            continue
        if not point["county"]:
            facts.append(fact(f"{point['label']}: county not available.", "scenario"))
            continue
        text = f"{point['label']}: {point['county']}, {show(point['county_line_miles'], 2)} miles from the nearest county line"
        if point["line_is_state_line"]:
            text += " (the state line)"
        elif point["nearest_other_county"]:
            text += f" ({point['nearest_other_county']})"
        if point["near_county_line"]:
            text += "; within 0.25 mile of a county line: check against a survey-grade line"
        facts.append(fact(text + ".", "scenario"))
    facts.append(fact(f"Counties are from {lines}.", "scenario"))
    return facts


def _declaration_facts(parts):
    """Facts for .12: declarations in force, then (separately) the Drought Monitor category."""
    status = parts["declarations"]
    facts = []
    if not status["available"]:
        facts.append(fact("Governor's drought declarations: not available.", "declarations"))
    elif status["orders"]:
        for order in status["orders"]:
            cites = {True: "the order's text declares a state of emergency citing section 44.100",
                     False: "the order's text does not declare a state of emergency citing section 44.100",
                     None: "whether the order's text cites section 44.100 is not verified in the record"}[
                         order["under_44_100"]]
            facts.append(fact(f"{order['order']} ({order['area']}), signed {day_text(order['signed'])}: {cites}.",
                              "declarations"))
    else:
        facts.append(fact(f"No declaration in force on {day_text(status['as_of'])} covers the county or the state.",
                          "declarations"))
        latest = (status.get("history") or [None])[0]
        if latest:
            emergency = {True: "yes", False: "no", None: "not verified in the record"}[latest["under_44_100"]]
            facts.append(fact(f"Most recent order in the file naming the county: {latest['order']}, signed "
                              f"{day_text(latest['signed'])}, ending {day_text(latest['ends'])}; order's text declares "
                              f"a state of emergency citing section 44.100: {emergency}.", "declarations"))
    facts.append(fact(f"Separately, U.S. Drought Monitor category at the site: {parts['drought']['site']}; "
                      "that is a weekly map, not a declaration.", "drought"))
    return facts


FACT_BUILDERS = {
    ".2(1)": _border_facts, ".3": lambda parts: _border_facts(parts) + [
        fact(f"Transport as described: {parts['scenario']['transport_text']}.", "scenario")],
    ".4(1)": _availability_facts, ".4(2)": _need_facts, ".4(3)": _use_facts, ".4(4)": _feasibility_facts,
    ".4(5)": lambda parts: [], ".4(6)": lambda parts: [], ".4(7)": _county_facts, ".12": _declaration_facts,
}


def board(parts):
    """
    The evidence board: one card per item, in statute order. parts holds the
    survey's results (border, scenario, flow, wells, plants, private,
    drawdown, declarations, drought).
    """
    cards = []
    for cite, heading, status in CARDS:
        cards.append({"cite": cite, "quote": QUOTES[cite], "heading": heading,
                      "facts": FACT_BUILDERS[cite](parts), "status": status,
                      "status_text": STATUS_TEXT[status]})
    return cards


def intro():
    """
    The lead-in to the seven .4 cards: § 640.406.4's opening words, quoted
    exactly, and which cards it introduces. The page shows it above the
    .4(1) card; it is context, not a card, so it has no status.
    """
    covers = [cite for cite, _, _ in CARDS if cite.startswith(".4(")]
    return {
        "cite": ".4",
        "label": "§ 640.406.4",
        "quote": QUOTES[".4"],
        "before": covers[0],
        "covers": covers,
        "source": STATUTE_LINK,
    }


def evidence_section(cards):
    """The "Evidence by § 640.406 item" section: the board as a table (same words, no ratings)."""
    from analysis.query import table
    rows = [{"cite": "§ 640.406" + card["cite"], "heading": card["heading"], "status": card["status_text"],
             "facts": " ".join(f["text"] for f in card["facts"]) or NOT_AVAILABLE, "quote": card["quote"]}
            for card in cards]
    return {
        "id": "evidence", "title": "Evidence by § 640.406 item",
        "summary": ["Public facts from this survey, filed under the part of § 640.406 RSMo each bears on. "
                    "The survey describes; it does not decide."],
        "tables": [table("evidence", "Facts by § 640.406 item",
                         [("cite", "Item"), ("heading", "About"), ("status", "Status"), ("facts", "Facts"),
                          ("quote", "Statute text")], rows, "")],
        "notes": [f"§ 640.406.4, before items .4(1) to .4(7): “{QUOTES['.4']}”",
                  "Items marked \"Not in public data\" turn on information an applicant or staff would supply. "
                  "\"Staff determination\" items are for staff and the commission.",
                  f"Statute text: Missouri Revisor of Statutes, {STATUTE_LINK}."],
        "sources": [{"name": "§ 640.406 RSMo", "publisher": "Missouri Revisor of Statutes", "data_date": None,
                     "retrieved": None}],
    }
