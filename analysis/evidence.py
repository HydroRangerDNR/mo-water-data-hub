"""
The law and the facts, item by item (Appendix A): public facts from the
survey, filed under each item of § 640.406 RSMo (the Water Preservation Act)
they bear on.

Each card holds the statute's exact words, a plain-language heading, the
facts from the survey's sections (each linked to its section), and one of
three statuses:
  - "public facts": the survey found public facts that bear on the item;
  - "not in public data": the item turns on information an applicant or
    staff would supply;
  - "staff determination": the item is a judgment for staff and the
    commission.
The board never rates, scores or decides anything. The facts are the same
facts the report sections show. Two of them come from the drawdown engine and
are filled in on the page: a fact with "from_drawdown" says which sentence
(js/survey-drawdown.js answerOf).

Above the seven .4 cards the page shows the statute's lead-in to them
(§ 640.406.4, quoted exactly), from intro() below; the result carries it
as "evidence_intro".

The quotes below were cut from the statute by a program, and the tests check
each one against the whole text, character for character. Do not retype them.
"""

from analysis import answers
from analysis.declarations import ends_words
from analysis.query import NOT_AVAILABLE, day_text, show
from analysis.words import cfs, count, listed, miles, months_words, near_miles, share, the_stream, with_unit

# § 640.406 RSMo, exact words, by subsection.
QUOTES = {
    '.2(1)': (
        "In order to protect the access, use, and enjoyment of Missouri's water resources, it shall "
        'be unlawful for any person to export water resources outside the state of Missouri unless '
        'such person holds a water exportation permit issued by the department, subject to the '
        'following exemptions: (1) If the withdrawal and end use of water resources are within '
        'thirty miles of the border of the state, any person exempt under the provision of this '
        "section shall report to the director annually the person's water use volumes and withdrawal "
        'rates in a format and timeline determined by the director. Such report shall be made '
        "available to the public by the department on the department's website. Such report shall "
        'also be provided to the commission; and'
    ),
    '.2(2)': (
        'Exportation of bottled water, or water packaged in containers intended for single use.'
    ),
    '.3': (
        'It shall be unlawful for any person to withdraw water from any water resource for '
        'exportation outside the state of Missouri by use of a pipeline facility, unless the '
        'withdrawal and ultimate end use of the water by the pipeline facility is within thirty '
        'miles of the state border. Any person who withdraws water for exportation under this '
        'subsection shall annually report the water use volumes, withdrawal rates, and end use to '
        'the department in a manner and on timelines determined by the department.'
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
        'resources. In making the determination of need and beneficial use, the director shall '
        'consider the availability of all water sources, whether in state or out of state, along '
        'with other relevant factors as the director and the commission deem appropriate;'
    ),
    '.4(3)': (
        'The volume and withdrawal rates requested by the applicant shall not interfere with '
        'existing and projected in-state beneficial uses;'
    ),
    '.4(4)': (
        'The applicant has demonstrated that water in the amounts and rates requested can feasibly '
        'be exported to meet its intended beneficial uses;'
    ),
    '.4(5)': (
        'The applicant has provided relevant information and the director and the commission '
        'confirmed that issuance of a water exportation permit is necessary for the beneficial use '
        "of the applicant or the applicant's customers, and the beneficial use at the end-use "
        'location is not reasonably attainable through a method other than granting a water '
        'exportation permit under this section;'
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
    '.5(1)': (
        'Within one hundred twenty days after the receipt of a complete application, the director '
        'shall determine whether the applicant complied with provisions of subsection 4 * of this '
        'section. The director shall, after making such determination, hold a thirty-day public '
        "comment period regarding the director's determination. Within sixty days after the comment "
        'period, the director shall recommend approval or denial of the permit. Such recommendation, '
        'along with all public comments, shall be submitted to the commission. The commission shall '
        "have a public hearing within thirty days after receipt of the director's recommendation. "
        "This public hearing may be scheduled during one of the commission's regular scheduled "
        'meetings. The commission shall make a final decision to approve or deny the water '
        'exportation permit within thirty days after the public hearing. A three-fourths majority of '
        'the commission members present shall be required to approve the issuance or renewal of a '
        'water exportation permit.'
    ),
    '.7': (
        'The water exportation permit application shall include all water exportation requested by '
        'the applicant. The water exportation permit may be approved in whole or in part by the '
        'director or the commission. This section shall be interpreted to allow one applicant to '
        'include multiple water withdrawals for exportation from various locations within one water '
        'exportation permit application.'
    ),
    '.9': (
        'A major water user, as defined in section 256.400 , may request the department to '
        'reevaluate any existing water exportation permit using the criteria under subsection 4 * of '
        'this section. The department shall create a mechanism for a major water user to submit a '
        "request for reevaluation and shall provide the major water user with the director's "
        'findings within one hundred ** twenty days of the request for reevaluation. After '
        'reevaluating the permit, the director shall impose additional conditions necessary for the '
        'continued exportation of water outside the state if the director determines that the '
        "existing permit is negatively impacting the requesting major water user's beneficial use of "
        "his or her water resources. The director's decision to modify or to decline to modify the "
        'conditions in an existing permit pursuant to this subsection shall be subject to approval '
        'by the commission.'
    ),
    '.12': (
        'Whenever a state of emergency is declared by the governor under section 44.100 for all or '
        'any part of the state, based on drought conditions, the department shall reevaluate any '
        'existing water exportation permit. Any reevaluation completed under this section shall use '
        'the criteria under subsection 3 of this section. After reevaluation of the permit is '
        'complete, the department shall have the authority to impose additional conditions or revoke '
        'the permit if necessary for the continued exportation of water outside the state if the '
        'director determines that the existing permit negatively impacts beneficial use of water '
        "resources. The director's decision to modify, revoke, or make no changes to the permit "
        'shall be subject to the approval or denial of the commission.'
    ),
}
# The Revisor's own notes under subsections 5 and 9, printed with their quotes.
REVISOR_NOTES = {
    '.5(1)': ['*Subsection "3" appears in original rolls.'],
    '.9': [
        '*Subsection "3" appears in original rolls.',
        '**Word "and" appears here in original rolls.',
    ],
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

# The first sentence of subsection 12, for the drought section.
QUOTE_12_SHORT = QUOTES[".12"].split(". ")[0] + "."

# The cards in order: subsection, plain-language heading, status.
CARDS = (
    (".2(1)", "Distance from the state border: withdrawal and end use", PUBLIC_FACTS),
    (".2(2)", "Bottled water and single-use containers", NOT_IN_PUBLIC_DATA),
    (".3", "Distance from the state border: pipeline", PUBLIC_FACTS),
    (".4(1)", "Water availability: volumes and withdrawal rates", PUBLIC_FACTS),
    (".4(2)", "Present need and beneficial use", NOT_IN_PUBLIC_DATA),
    (".4(3)", "Existing and projected in-state uses", PUBLIC_FACTS),
    (".4(4)", "Whether the water can feasibly be moved to its use", NOT_IN_PUBLIC_DATA),
    (".4(5)", "Whether a permit is necessary for the use", NOT_IN_PUBLIC_DATA),
    (".4(6)", "Conflict between out-of-state and in-state use", STAFF_DETERMINATION),
    (".4(7)", "County notice", PUBLIC_FACTS),
    (".5(1)", "Public comment, hearing and decision", STAFF_DETERMINATION),
    (".7", "Several withdrawal points", PUBLIC_FACTS),
    (".9", "A major water user asks for another look at a permit", NOT_IN_PUBLIC_DATA),
    (".12", "Drought emergency declared by the governor", PUBLIC_FACTS),
)


def fact(text, section_id, **extra):
    """One fact on a card: its words and the report section it comes from (a group's id, such as "river")."""
    return {"text": text, "section_id": section_id, **extra}


def _name(point, border):
    """How a card speaks of a point: "This point" when it is the only one, else its label."""
    if point["role"] == "end_use":
        return "Place of use"
    return "This point" if sum(1 for p in border["points"] if p["role"] == "withdrawal") == 1 else point["label"]


def _first_point_only(parts):
    """A first fact saying which point a card's river, well and use facts are about, when several were entered."""
    several = sum(1 for p in parts["border"]["points"] if p["role"] == "withdrawal") > 1
    return [fact("The facts about the river, wells and uses here are for Withdrawal 1 only.", "border")] if several else []


def _border_facts(parts):
    """Facts for .2(1) and .3: each point's side of the line and distance to it."""
    border = parts["border"]
    facts = []
    line = ("the simplified state outline (approximate)" if border["line_approximate"]
            else "the detailed Census state line (generalized to about 10 m)")
    for point in border["points"]:
        side = "inside Missouri" if point["inside_missouri"] else "outside Missouri"
        text = f"{_name(point, border)}: {side}, {miles(point['miles_to_line'])} from the state line"
        if point["near_threshold"]:
            text += "; within 1 mile of 30 miles, so a survey-grade line would be needed to settle the distance"
        facts.append(fact(text + ".", "border"))
    if not any(p["role"] == "end_use" for p in border["points"]):
        facts.append(fact("Place of use: none entered, so its distance is not available.", "border"))
    facts.append(fact(f"Distances are measured to {line}.", "border"))
    return facts


def _availability_facts(parts):
    """
    Facts for .4(1): the amount beside the river's low flow, dry days and
    record low; the nearest observation well; typical yields; and whether one
    well could make the amount. (A count of wells shows use, not supply, so
    it is on the .4(3) card.)
    """
    req, scenario, low = parts["req"], parts["scenario"], parts["low_flow"]
    amount = req["cfs"] or None
    facts = _first_point_only(parts)
    if amount:
        facts.append(fact(f"This amount: {with_unit(show(req['gpd']), 'gallon')} a day ({show(req['cfs'], 2)} cfs), {months_words(scenario['months'])}.",
                          "border"))
    if scenario["peak_gpm"] is not None:
        facts.append(fact(f"Peak rate as entered: {with_unit(show(scenario['peak_gpm']), 'gallon')} a minute ({show(scenario['peak_cfs'], 2)} cfs).",
                          "border"))
    river = parts["river"]
    if river["away_mi"]:
        facts += [fact(sentence, "river") for sentence in [answers.drains_to(river), *answers.gage_off_the_trace(parts)]]
    if low["cfs"] is None:
        facts.append(fact(answers.no_low_flow_here(parts), "river"))
    facts += [fact(sentence, "river") for sentence in answers.low_flow_source(low, river, gage_named=False) + answers.two_periods(parts)]
    beside = "; this amount is {}" if amount else ""
    for gage in parts["flow"]["gages"]:
        dry, month = answers.dry_day(gage)
        if dry is not None:
            facts.append(fact(f"{gage['name']}: a dry day in {month} (1 day in 10 is lower), {cfs(dry)} cfs"
                              f"{beside.format(share(amount, dry))}.", "river"))
        if gage["record_low_cfs"] is not None:
            label = gage["record_low_label"]
            facts.append(fact(f"{gage['name']}: {label[0].lower()}{label[1:]}, {cfs(gage['record_low_cfs'])} cfs"
                              f"{beside.format(share(amount, gage['record_low_cfs']))} ({gage['record_low_when']}).", "river"))
        if gage["regulated_record_low_cfs"] is not None:
            label = gage["regulated_record_low_label"]
            facts.append(fact(f"{gage['name']}: {label[0].lower()}{label[1:]}, {cfs(gage['regulated_record_low_cfs'])} cfs"
                              f"{beside.format(share(amount, gage['regulated_record_low_cfs']))} "
                              f"({gage['regulated_record_low_when']}).", "river"))
        for target in gage["targets"]:
            facts.append(fact(f"{gage['name']}: {target['label']}, {show(target['cfs'])} cfs.", "river"))
    if not parts["flow"]["gages"]:
        facts.append(fact(answers.no_gage(parts, river["the"]), "river"))
    if parts["trace"].get("available"):
        facts.append(fact(answers.modeled_flow(parts["surface"]["model"], amount, river), "river"))
    level, extra = answers.groundwater_row(parts)
    facts.append(fact(f"Groundwater: {level[0].lower()}{level[1:]}", "groundwater"))
    facts += [fact(sentence, "groundwater") for sentence in extra if " a minute" in sentence]
    # Filled in on the page from the drawdown run: can one well make the amount?
    facts.append(fact(None, "drawdown", from_drawdown="capacity"))
    return facts


def _use_facts(parts):
    """Facts for .4(3): wells by distance and kind, public supply, plants, private wells, and the drop at the neighbors."""
    facts = _first_point_only(parts)
    wells = parts["wells"]
    for band in wells["bands"]:
        kinds = [f"{n:,} {answers.TYPE_WORDS[key]}" for key, n in band["counts"].items() if n]
        facts.append(fact(f"Wells on record {band['from_mi']} to {band['to_mi']} miles away: "
                          f"{listed(kinds) if kinds else 'none'}.", "uses"))
    for item in wells["nearest"]:
        facts.append(fact(f"Nearest {answers.TYPE_WORDS[item['key']]} well on record: {near_miles(item['dist_mi'])}.", "uses"))
    if wells["public_supply"]:
        facts.append(fact(f"Public water supply well records in {wells['public_supply']['county']}: "
                          f"{show(wells['public_supply']['count'])}.", "uses"))
    if parts["pws"].get("population_served") is not None:
        facts.append(fact(f"Community water systems that reach {parts['county_name']}: {show(parts['pws'].get('community_systems'))}, "
                          f"serving {show(parts['pws']['population_served'])} people in all, {answers.OUTSIDE_TOO}.", "uses"))
    for plant in answers.water_plants(parts):
        where = f"{miles(plant['dist_mi'])} away" if plant["river_mi"] is None else answers.plant_miles(plant)
        where += f", on {the_stream(plant['river'])}" if plant["river"] else ""
        withdrawal = ("the water it takes is not available" if plant["withdrawal_mgd"] is None else
                      f"took {show(plant['withdrawal_mgd'], 1)} million gallons a day in {plant['water_year'] or 'a year not stated'}")
        facts.append(fact(f"Power plant {plant['name']}, {where}: {withdrawal}.", "uses"))
    facts += [fact(sentence, "uses") for sentence in answers.private_well_sentences(parts)]
    facts.append(fact("Registered major water users: not in public data.", "uses"))
    facts.append(fact("Projected in-state uses: not in public data.", "uses"))
    # Filled in on the page from the drawdown run: the drop, and how many wells it reaches.
    facts += [fact(None, "drawdown", from_drawdown="answer"), fact(None, "drawdown", from_drawdown="neighbors")]
    return facts


def _need_facts(parts):
    """Facts for .4(2): the use as described (the tool records it; it does not judge it), and what bears on other sources."""
    description = parts["scenario"]["end_use_description"]
    return ([fact(f"Use as described: {description}.", "border")] if description else []) + [
        fact("The flows and water levels in sections 2 and 4 describe water in Missouri. Sources outside Missouri: not in this report.",
             "river")]


def _transport_fact(parts):
    """How the water would be moved, as entered."""
    return fact(f"How it would be moved, as entered: {parts['scenario']['transport_text'].lower()}.", "border")


def _feasibility_facts(parts):
    """Facts for .4(4): the straight-line distance to the end use and the transport as described."""
    facts = []
    between = parts["border"]["main_to_end_use_miles"]
    if between is not None:
        facts.append(fact(f"Straight line from the withdrawal to the place of use: {miles(between)}.", "border"))
    facts.append(_transport_fact(parts))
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
            facts.append(fact(f"{_name(point, border)}: county not available.", "border"))
            continue
        text = f"{_name(point, border)}: {point['county']}, {miles(point['county_line_miles'], 2)} from the nearest county line"
        if point["line_is_state_line"]:
            text += " (the state line)"
        elif point["nearest_other_county"]:
            text += f" ({point['nearest_other_county']})"
        if point["near_county_line"]:
            text += "; within 0.25 mile of a county line: check against a survey-grade line"
        facts.append(fact(text + ".", "border"))
    facts.append(fact(f"Counties are from {lines}.", "border"))
    return facts


def _declaration_facts(parts):
    """Facts for .12: any drought emergency in the state, the orders that cover the county, then the Drought Monitor category."""
    status = parts["declarations"]
    facts = [fact("This is about permits that already exist, not a new application.", "drought", fixed=True)]
    unknown = [o for o in status["orders"] if o["under_44_100"] is None]
    if status["available"] and not unknown and not any(o["emergency"] for o in status["orders"]):
        facts.append(fact(f"No order in force on {day_text(status['as_of'])} declares a drought emergency under section 44.100 for any "
                          "part of Missouri.", "drought"))
    if not status["available"]:
        facts.append(fact("Governor's drought declarations: not available.", "drought"))
    else:
        for order in status["orders"]:
            cites = {True: "the order's text declares a state of emergency citing section 44.100",
                     False: "the order's text does not declare a state of emergency citing section 44.100",
                     None: "whether the order's text declares a state of emergency citing section 44.100 is not verified"}[
                         order["under_44_100"]]
            ended = f", ended {day_text(order['ends'])}" if order["ended"] else ""
            facts.append(fact(f"{order['order']} ({order['area']}), signed {day_text(order['signed'])}{ended}: {cites}.",
                              "drought"))
    if status["available"] and not any(o["covers_site"] for o in status["orders"]):
        covers = "names the county or covers the state" if status["check"] else "covers the county or the state"
        facts.append(fact(f"No declaration in force on {day_text(status['as_of'])} {covers}.", "drought"))
        facts += [fact(o["text"], "drought") for o in status["check"]]
        latest = (status.get("history") or [None])[0]
        if latest:
            emergency = {True: "yes", False: "no", None: "not verified in the record"}[latest["under_44_100"]]
            facts.append(fact(f"Most recent order in the file naming the county: {latest['order']}, signed "
                              f"{day_text(latest['signed'])}, ending {ends_words(latest)}; order's text declares "
                              f"a state of emergency citing section 44.100: {emergency}.", "drought"))
    facts.append(fact(f"Separately, U.S. Drought Monitor category at the site: {parts['drought']['site']}; "
                      "that is a weekly map, not a declaration.", "drought"))
    return facts


FACT_BUILDERS = {
    ".2(1)": _border_facts, ".2(2)": lambda parts: [fact("How the water would be packaged: this survey does not ask.", "border")],
    ".3": lambda parts: _border_facts(parts) + [_transport_fact(parts)],
    ".4(1)": _availability_facts, ".4(2)": _need_facts, ".4(3)": _use_facts, ".4(4)": _feasibility_facts,
    ".4(7)": _county_facts, ".12": _declaration_facts,
    ".7": lambda parts: [fact(f"{count(sum(1 for p in parts['border']['points'] if p['role'] == 'withdrawal'), 'withdrawal point')} "
                              "were entered.", "border")],
    ".9": lambda parts: [fact("This is about permits that already exist.", "uses", fixed=True)],
}


def board(parts):
    """
    The evidence board: one card per item, in statute order. parts holds the
    survey's results (analysis/report.py build_report). Subsection 7 is
    there only when more than one withdrawal point was entered.
    """
    several = sum(1 for p in parts["border"]["points"] if p["role"] == "withdrawal") > 1
    cards = []
    for cite, heading, status in CARDS:
        if cite == ".7" and not several:
            continue
        cards.append({"cite": cite, "quote": QUOTES[cite], "quotes": [QUOTES[cite]], "quote_notes": REVISOR_NOTES.get(cite, []),
                      "heading": heading, "facts": FACT_BUILDERS.get(cite, lambda _: [])(parts), "status": status,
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
    """The board as a table, for the spreadsheet of tables (same words, no ratings)."""
    from analysis.query import table
    rows = [{"cite": "§ 640.406" + card["cite"], "heading": card["heading"], "status": card["status_text"],
             "facts": " ".join(f["text"] for f in card["facts"] if f["text"]) or NOT_AVAILABLE, "quote": card["quote"]}
            for card in cards]
    return {
        "id": "evidence", "title": "Evidence by § 640.406 item", "summary": [],
        "tables": [table("evidence", "Facts by § 640.406 item",
                         [("cite", "Item"), ("heading", "About"), ("status", "Status"), ("facts", "Facts"),
                          ("quote", "Statute text")], rows, "")],
        "notes": ["Items marked \"Not in public data\" turn on information an applicant or staff would supply. "
                  "\"Staff determination\" items are for staff and the commission.",
                  f"Statute text: Missouri Revisor of Statutes, {STATUTE_LINK}."],
        "sources": [{"name": "§ 640.406 RSMo", "publisher": "Missouri Revisor of Statutes", "data_date": None,
                     "retrieved": None}],
    }
