"""
Page one of the survey report: six questions, each with a bold answer and the
facts behind it, then what is missing and who has it.

One function writes each answer. Page one and the section it points to both
print that answer, so they can't disagree. The drawdown row (question 5) is
written in the browser instead, from the same run that draws section 5
(js/survey-drawdown.js answerOf); here it holds its question only.

Rules for every sentence:
  - It puts the amount beside a measurement and stops. It never says whether
    there is enough water, and never judges.
  - A gage's flow is called the flow "here" only when the gage is at the
    point, or its low flow may be carried to the point.
  - Only gages on the site's own river are compared (analysis/rivers.py).
"""

from analysis.low_flow import AREA_ERROR, on_mississippi, record_words
from analysis.query import NEAREST_OBS_WELL_MAX_MILES, PRIVATE_WELL_GALLONS_PER_PERSON, day_text, show
from analysis.rivers import AT_POINT_MILES, UNNAMED, joins_shown
from analysis.wells import TYPE_WORDS, type_key
from analysis.words import (
    DRY_PLANTS, MONTHS, capital, central, cfs, chosen_miles, count, gallons, listed, miles, month_runs, months_words, near_miles, number,
    the_stream, times, with_unit,
)

# Subsections 2 and 3 in plain words: who needs no permit, and what the law bars. It says nothing of this point.
RULE_30 = ("Water both taken and used within 30 miles of the border needs no export permit, nor does bottled water or water in single-use "
           "containers. Export by pipeline is unlawful unless the water is both taken and used that close.")
YEARLY_REPORT = "Anyone exempt under the 30-mile rule, or exporting by pipeline, must report the water used each year."   # section 1 has room for it
DRY_SPELL = "In a dry spell that comes about 1 year in 10, "
LOW_FLOW_MEANS = "Low flow (the driest week expected in about 1 year in 10) is"
NO_DAMS_ASSUMED = "The estimate assumes no large dam, diversion or wastewater discharge upstream."
# What the report is about: first when the place of use entered is in Missouri, else (or with none entered) second.
LAW_ON_EXPORT = "Missouri law (section 640.406 RSMo) requires a permit to send water out of the state, with exceptions, and limits pipelines."
ABOUT_EXPORT = ("It looks at taking water here to send out of Missouri. Section 640.406 RSMo requires a permit for that, with exceptions, and "
                "limits pipelines.")
NOTICE = {
    "lead": "This is a what-if.",
    "text": ("The place and amount were typed into a public tool; that alone does not mean anyone has applied. This report gathers "
             "public facts for what the law says must be checked first. It does not decide, rate or recommend anything. The state "
             "soil and water districts commission decides real applications, after public comment and a public hearing."),
}
TOO_CLOSE = "too close to the edge of the 30-mile band to call without a land survey"
INDEPENDENT_CITY = "St. Louis city"
FAR_FROM_STREAM_FEET = 500   # an estimate for a stream this far from the point says how far
EVERY_MONTH = "In every month"
HIGH_YIELD_GPM = 70          # the state's own line between a high-yield well and a home well (10 CSR 23-1.010)
OUTSIDE_TOO = "counting any outside it"   # a water system's people are its whole total, in every county it reaches
TITLE_TOWN_MILES = 5   # the title names a town only when it is this close
# Two kinds of wells by the state's own classes (10 CSR 23-1.010), for a reader who meets the words first on page one.
KIND_MEANS = {"high-yield": " (filed as able to pump 70 gallons a minute or more)", "shared": " (one well for more than three homes or buildings)"}
APPLICANT = ("For an applicant to show:", "a present need, a beneficial use, that the water can feasibly be moved, and "
             "why a permit is necessary.")
DECIDERS = ("For the director and the commission:", "whether water is available for export, whether that would "
            "interfere with Missouri uses, and putting Missouri's needs first.")
# What was entered about the source and the move, for the question at the top of page one: the law treats a pipeline differently.
SOURCE_WORDS = {"surface": "surface water", "groundwater": "groundwater", "both": "surface water and groundwater"}
MOVED_WORDS = {"pipeline": " and moved by pipeline", "other": " and moved without a pipeline"}
# Each question, the section that answers it, and the parts of the law it bears on.
QUESTIONS = {
    "border": ("Where is it?", "1", "law 2, 3, 4(7)"),
    "river": ("How much water is in the river?", "2", "law 4(1)"),
    "uses": ("Who else uses water here?", "3", "law 4(3)"),
    "groundwater": ("How does the groundwater stand?", "4", "law 4(1)"),
    "drawdown": ("What would a well here do? (draft)", "5", "law 4(1), 4(3)"),
    "drought": ("Is there a drought?", "6", "law 12"),
}
# USGS's names for the aquifers of the observation wells that don't read well after "in the".
AQUIFER_WORDS = {"Alluvial aquifers": "river sand and gravel", "Sand and gravel aquifers (glaciated regions)": "glacial sand and gravel"}
OTHER_STATES = {"AR": "Arkansas", "IA": "Iowa", "IL": "Illinois", "KS": "Kansas", "KY": "Kentucky", "NE": "Nebraska", "OK": "Oklahoma", "TN": "Tennessee"}
CATEGORY_WORDS = {1: "moderate", 2: "severe", 3: "extreme", 4: "exceptional"}


def answers(parts):
    """The six rows of page one, in section order."""
    writers = {"border": where_row, "river": river_row, "uses": uses_row, "groundwater": groundwater_row,
               "drawdown": lambda _: (None, []), "drought": drought_row}
    rows = []
    for row_id, (question, section, law) in QUESTIONS.items():
        answer, facts = writers[row_id](parts)
        if row_id == "river" and parts["river"]["word"] == "stream":
            question = question.replace("river", "stream")
        rows.append({"id": row_id, "question": question, "answer": answer, "facts": facts,
                     "section": section, "law": law})
    return rows


# ---- The top of the page ------------------------------------------------------------------

def front(parts):
    """The question the report answers, the what-if notice and the amount in everyday terms."""
    req, scenario = parts["req"], parts["scenario"]
    withdrawals = [p for p in scenario["points"] if p["role"] == "withdrawal"]
    several = len(withdrawals) > 1
    point = f"{'Withdrawal 1' if several else 'Point'}: {req['lat']:.5f}, {req['lon']:.5f}.".replace("-", "\u2212")
    if not req["gpd"]:
        question = "What does the public record show at this place?"
        amount = f"No amount was entered, so nothing is compared with one. {point}"
    else:
        water, moved = SOURCE_WORDS.get(scenario["source_type"], "water"), MOVED_WORDS.get(scenario["transport"], "")
        taken = f"in all, at {len(withdrawals)} points{',' if moved else ''}" if several else "here"
        question = (f"What if {with_unit(show(req['gpd']), 'gallon')} of {water} a day were taken {taken}{moved}, "
                    f"{months_words(scenario['months'])}?")
        people = number(req["gpd"] / PRIVATE_WELL_GALLONS_PER_PERSON, 2)
        amount = (f"That is {with_unit(gpm(req), 'gallon')} a minute, {show(req['cfs'], 2)} cubic "
                  f"feet per second (cfs), or home use for about {with_unit(people, 'person', 'people')}. {point}")
        if scenario["peak_gpm"]:
            amount += f" The peak rate entered is {with_unit(show(scenario['peak_gpm']), 'gallon')} a minute."
    if several:
        amount += (" Answers and sections 2 to 6 put the whole amount at Withdrawal 1 only." if req["gpd"] else
                   " Sections 2 to 6, and their answers below, are about Withdrawal 1 only.")
    end_use = next((p for p in parts["border"]["points"] if p["role"] == "end_use"), None)
    about = LAW_ON_EXPORT if end_use and end_use["inside_missouri"] else ABOUT_EXPORT
    return {"title": title(parts, several), "question": question, "amount": amount,
            "notice": {**NOTICE, "text": f"{about} {NOTICE['text']}"}}


def title(parts, several=False):
    """
    Page one's title: the river, the town and the county ("Missouri River at Jefferson City, Cole County"). With
    several points, or no town near, the river and the county; away from its stream, a point near the town or in the county.
    """
    river, county, near = parts["river"], parts["county_name"], _town(parts)
    if several or not near or not near["word"] and near["miles"] > TITLE_TOWN_MILES:
        return f"a point in {county}" if river["away_mi"] else f"{river['label']}, {county}" if river["label"] else county
    if not river["label"] or river["away_mi"]:
        return f"a point near {near['name']}, {county}"
    return f"{river['label']} {near['word'] or 'near'} {near['name']}, {county}"


def _town(parts):
    """
    The town to name for the point, as {"name", "miles" to its center or None, "word"}: the one in the name of a gage
    that stands at the point, with that name's own word ("at" or "near"), else the nearest town (word None); or None. In St. Louis
    city the county's name has said it already.
    """
    gage = parts["surface"]["gages"][0] if parts["surface"]["gages"] else None
    town = parts["place"].get("town")
    near = {**town, "word": None} if town else None
    if gage and gage["at_point"]:
        near = {"name": gage["town"], "miles": gage["town_miles"], "word": "at" if gage["town_word"] == "at" else "near"}
    return None if near and parts["county_name"] == f"{near['name']} city" else near


def _by_town(near):
    """
    Where the point is from that town, for a sentence: "at Jefferson City" when a gage here is named so (a city's center
    can be miles from its riverbank), else the distance to its center, "about 8 miles from the center of Steelville" (the towns
    file has no city limits, so the point can be inside them); "near Hazelgreen" when the towns file does not have the town.
    """
    if near["word"] == "at" or near["miles"] is None:
        return f"{near['word']} {near['name']}"
    return f"{_about_miles(near['miles'])} from the center of {near['name']}"


def gpm(req):
    """The amount in gallons a minute, for a sentence: a whole number, or 2 figures under 10 ("0.69", never "1", for 1,000 a day)."""
    rate = req["gpd"] / 1440
    return number(rate, 2) if rate < 10 else show(rate)


# ---- 1. Where is it? ------------------------------------------------------------------------

def where_row(parts):
    """Distance to the state line, the county, and what was entered about the place of use."""
    points = [p for p in parts["border"]["points"] if p["role"] == "withdrawal"]
    end_use = next((p for p in parts["border"]["points"] if p["role"] == "end_use"), None)
    main = points[0]
    band, band_fact = parts["border_band"], band_sentence(parts)
    unsettled = [p for p in points if p["near_threshold"]]     # too close to the band's edge to call
    inside_band = [p for p in points if p["miles_to_line"] is not None and p["miles_to_line"] <= band and p not in unsettled]
    if main["miles_to_line"] is None:
        answer = f"In {main['county']}. The distance to the state line is not available."
    elif len(points) > 1:
        distances = sorted(p["miles_to_line"] for p in points)
        place = withdrawal_counties(parts["border"])
        side = (_band_counts(len(inside_band), len(points) - len(inside_band) - len(unsettled), unsettled) if unsettled else
                "inside the 30-mile band" if len(inside_band) == len(points) else
                "outside the 30-mile band" if not inside_band else f"{len(inside_band)} of them inside the 30-mile band")
        joint = ", " if unsettled or inside_band and len(inside_band) < len(points) else " and "
        answer = (f"At {len(points)} points in {place}, {distances[0]:.1f} to {distances[-1]:.1f} miles inside Missouri's "
                  f"state line{joint}{side}.")
    elif main["near_threshold"]:
        answer = f"In {main['county']}, about 30 miles inside Missouri's line with {main['state_across']}, {TOO_CLOSE}."
    else:
        near = _town(parts)
        town = f"{_by_town(near)}, " if near else ""
        answer = f"In {main['county']}, {town}{miles(main['miles_to_line'])} inside Missouri's line with {main['state_across']}."
    facts = ([band_fact] if band_fact else []) + [RULE_30]
    if end_use:
        away = miles(end_use["miles_to_line"])
        facts.append("The place of use entered is " + (f"inside Missouri, {away} from the state line" if end_use["inside_missouri"] else f"{away} outside Missouri")
                     + f"{', ' + TOO_CLOSE if end_use['near_threshold'] else ''}.")
    elif inside_band or unsettled:
        facts.append("No place of use was entered: this report knows where the water would be taken, not where it would be used.")
    for i, point in enumerate(points, start=1):
        facts += county_line_facts(point, "" if len(points) == 1 else f"Withdrawal {i}")
    facts += county_notice(parts["border"])
    if parts["border"]["line_approximate"]:
        facts.append("The distance is measured to a simplified state line, so it is approximate.")
    return answer, facts


def _band_counts(inside, outside, unsettled):
    """Several points and the 30-mile band, when some are too close to its edge: "1 inside the 30-mile band and 1 (Withdrawal 2) too close to ..."."""
    said = ([f"{inside} inside the 30-mile band"] if inside else []) + ([f"{outside} outside it" if inside else f"{outside} outside the 30-mile band"] if outside else [])
    which = f"{len(unsettled)} ({listed(p['label'] for p in unsettled)})" if said else "all of them"
    return listed([*said, f"{which} {'too close to its edge to call without a land survey' if said else TOO_CLOSE}"])


def band_sentence(parts):
    """ "That is outside the 30-mile band along the border."; None with several points, or a point too close to the band's edge to call."""
    points = [p for p in parts["border"]["points"] if p["role"] == "withdrawal"]
    away = points[0]["miles_to_line"]
    if len(points) > 1 or away is None or points[0]["near_threshold"]:
        return None
    return f"That is {'inside' if away <= parts['border_band'] else 'outside'} the 30-mile band along the border."


def _about_miles(away):
    """A distance to the middle of a town, which is a rough one: "about 7 miles", "less than a mile"."""
    return "less than a mile" if away < 0.95 else f"about {count(round(away), 'mile')}"


def withdrawal_counties(border, city=True):
    """The county of every withdrawal point: "Vernon County", or "Vernon and Dunklin Counties". city=False leaves out St. Louis city, which is in no county."""
    names = [name for name in dict.fromkeys(p["county"] for p in border["points"] if p["role"] == "withdrawal" and p["county"]) if city or name != INDEPENDENT_CITY]
    if len(names) < 2 or INDEPENDENT_CITY in names:
        return listed(names)
    return listed(name.replace(" County", "") for name in names) + " Counties"


def county_notice(border, whole=False):
    """Who the law has the department notify (subsection 4(7)), as sentences. whole: in section 1, "of the county where the water is, here Vernon County"."""
    counties = withdrawal_counties(border, city=False)
    many = "Counties" in counties
    to = (f"commission of {'each' if many else 'the'} county where the water is{', here ' + counties if counties else ''}" if whole or not counties else
          f"commission{'s' if many else ''} of {counties}")
    said = [f"An application would mean written notice to the county {to}."]
    if any(p["county"] == INDEPENDENT_CITY for p in border["points"] if p["role"] == "withdrawal"):
        said.append(f"{INDEPENDENT_CITY} is not in a county, so who would get {'its' if counties else 'the'} notice is for staff to say.")
    return said


def county_line_facts(point, which=""):
    """A point close to a county line, in a list of one sentence (empty when it is not close). which: the point, when there are several."""
    if not point.get("near_county_line") or point.get("county_line_miles") is None:
        return []
    away = miles(point["county_line_miles"], 2)
    other = point.get("nearest_other_county")
    if which:
        line = "the nearest county line, which is also the state line." if point.get("line_is_state_line") else f"the {other or 'county'} line; a land survey would settle its county."
        return [f"{which} is only {away} from {line}"]
    if point.get("line_is_state_line"):
        return [f"The nearest county line is also the state line, {away} away."]
    return [f"The {other or 'county'} line is only {away} away; a land survey would settle which county the point is in."]


# ---- 2. How much water is in the river? ------------------------------------------------------

def river_row(parts):
    """
    The low flow beside the amount, then the facts behind it. When the point's stream is not beside it, the facts
    begin with how far it is, and end with the gage near the point that is not on it.
    """
    answer, facts = _low_flow_answer(parts)
    if parts["river"]["away_mi"]:
        facts = [drains_to(parts["river"]), *facts, *gage_off_the_trace(parts)]
    return answer, facts


def _low_flow_answer(parts):
    """The first rule that fits, and its facts."""
    req, low = parts["req"], parts["low_flow"]
    amount = req["cfs"] or None
    river = parts["river"]
    if low["status"] == "no_trace":
        if parts["trace"].get("no_stream"):
            return low["reason"], [*gage_near_by(parts)]
        offline = parts["trace"].get("offline")
        return ("Not known: the USGS river service needs an internet connection, and this survey ran without one." if offline
                else "Not known today: the USGS river service did not answer."), [
            "So this report can't say which stream is here, whether a gage measures it or how low it gets.", *gage_near_by(parts),
            "Run the survey again with a connection." if offline else "Run the survey again later."]
    if low["cfs"] is not None:
        answer = _model_first(parts, amount) if _model_leads(parts) else _known_low_flow(low, amount, river)
        return answer, _river_facts(parts, amount, at_site=True)
    if low["status"] == "gage_only":
        return _nearest_gage_only(low["gage"], amount, river), _river_facts(parts, amount)
    if low["status"] == "short":
        return (f"How low {river['the']} gets{at_site_words(river)} is not known. The nearest gage has under 10 years of record.",
                _river_facts(parts, amount))
    if low["status"] == "no_file" and parts["surface"]["gages"]:
        return _dry_day_answer(parts, amount)
    return f"How low {river['this']} gets is not known.", _river_facts(parts, amount)


def _model_leads(parts):
    """True where the only low flow has an unknown error and no gage is on the river, but the NOAA model has a flow: the bold answer begins with it."""
    return parts["low_flow"]["outside_range"] and not parts["surface"]["gages"] and parts["surface"]["model"].get("flow_cfs") is not None


def _model_first(parts, amount):
    """
    That answer, so that nobody reads that nothing is known here: "A NOAA model puts the flow of this stream at zero on Jan 1, 2027,
    less than this amount. How low it gets here in a dry spell is not known."
    """
    model, river = parts["surface"]["model"], parts["river"]
    flow, when = model["flow_cfs"], central(model.get("time"))
    at = f"{with_unit(gallons(flow), 'gallon')} a day" if flow else "zero"
    return (f"A NOAA model puts the flow of {river['this']} at {at}{' on ' + day_text(when[1]) if when else ''}{_less(flow, amount)}. "
            f"How low it gets{at_site_words(river)} in a dry spell is not known.")


def _less(flow, amount):
    """ ", less than this amount" after a modeled flow that is, else nothing."""
    return ", less than this amount" if amount and flow < amount else ""


def at_site_words(river):
    """ " here", or nothing when the stream is not beside the point."""
    return "" if river["away_mi"] else " here"


def at_site(river):
    """How a table or a line of text names the place on the stream: "At this point", or "On the Little River" when that is miles away."""
    return f"On {river['the']}" if river["away_mi"] else "At this point"


def away_words(river):
    """ ", 5.2 miles away" after the stream's name in a table, or nothing when it is beside the point."""
    return f", {miles(river['away_mi'])} away" if river["away_mi"] else ""


def no_low_flow_here(parts):
    """The sentence that stands where the low flow would: "Low flow at this point: not available." and why."""
    place = at_site(parts["river"])
    return f"Low flow {place[0].lower()}{place[1:]}: not available. {parts['low_flow']['reason']}"


def _known_low_flow(low, amount, river):
    """The bold answer when there is a low flow at the site, in gallons a day first: the unit the amount was entered in."""
    the, this = river["the"], river["this"]
    flow = low["cfs"]
    if low["other"]:
        return _two_low_flows(sorted((flow, low["other"]["cfs"])), amount, the)
    if low["outside_range"]:          # an equation used outside its range has an error USGS calls unknown: no answer rests on it
        return f"How low {this} gets{at_site_words(river)} is not known: the only estimate has an unknown error."
    source = ", by a USGS estimate" if low["status"] == "estimate" else ""
    if source and flow < 0.1:                # USGS built the equations with 0.1 cfs as the floor
        less = ", less than this amount" if amount is not None and amount >= 0.1 else ""
        return f"{DRY_SPELL}{this} carries under {gallons(0.1)} gallons a day{less}{source}."
    if flow == 0:
        return f"In at least 1 year in 10, {this} stops flowing for a week or more{source}."
    carried = f"about {with_unit(gallons(flow), 'gallon')} a day"
    if amount is None or amount <= flow < 2 * amount:
        part = "" if amount is None else f" This amount is {number(100 * amount / flow, 2)}% of that."
        return f"{DRY_SPELL}{the} still carries {carried}{source}.{part}"
    if flow > amount:
        return f"{DRY_SPELL}{the} still carries {carried}, {number(flow / amount, 2)} times this amount{source}."
    return f"{DRY_SPELL}{the} carries {carried}, less than this amount{source}."


def _two_low_flows(flows, amount, the):
    """The bold answer when two gages on the river disagree about the low flow at the site (low_flow.py, "other"): both values, lowest first."""
    least, most = flows
    still = "" if amount is not None and least < amount else "still "
    carried = f"{DRY_SPELL}{the} {still}carries about {gallons(least) if least else 'zero'} to {gallons(most)} gallons a day; two gages disagree"
    if amount is None:
        return f"{carried}."
    if most < amount:
        return f"{carried}. Both are less than this amount."
    if least < amount:
        return f"{carried}. This amount is between the two."
    if least < 2 * amount:
        return f"{carried}. This amount is at most {number(100 * amount / least, 2)}% of that."
    return f"{carried}. That is at least {number(least / amount, 2)} times this amount."


def _nearest_gage_only(gage, amount, river):
    """The bold answer when the only low flow is at a gage that can't stand for the site."""
    far = river["away_mi"]      # then the gage nearest on that river need not be the nearest gage
    which = "nearest gage" if gage.get("nearest", True) else "nearest gage with 10 years of record"
    at_gage = f"At the {which}{' on ' + river['the'] if far else ''}, {river_miles(gage)}, "
    it = "it" if far else river["the"]
    if amount is None:
        return f"{at_gage}low flow is {with_unit(gallons(gage['q7_10_cfs']), 'gallon')} a day ({cfs(gage['q7_10_cfs'])} cfs)."
    if gage["p10_cfs"] < amount:
        return f"{at_gage}{it} falls below this amount on more than 1 day in 10."
    if gage["p5_cfs"] < amount:
        return f"{at_gage}{it} falls below this amount on more than 1 day in 20."
    return f"{at_gage}{it} carries more than this amount at least 19 days in 20."


def _dry_day_answer(parts, amount):
    """
    The bold answer when the low flows did not load: the driest month's dry
    day (1 day in 10 is lower) at the nearest gage, else the latest day's flow.
    """
    gage, context, river = parts["surface"]["gages"][0], parts["flow"]["gages"][0], parts["river"]
    where = "" if gage["at_point"] else f" at {'its' if river['away_mi'] else 'the'} nearest gage, {river_miles(gage)},"
    dry, month = dry_day(context)
    if dry is None:
        when, verb, flow = f"On {day_text(gage['flow_date'])}", "carried", gage["flow_cfs"]
        if flow is None:
            return f"How low {river['this']} gets is not known.", _river_facts(parts, amount)
        facts = _river_facts(parts, amount)
    else:
        when, verb, flow = f"On a dry day in {month}", "carries", dry
        facts = [dry_month(dry, month)] + _river_facts(parts, amount)
    if amount is None or amount <= flow < 2 * amount:
        carried = f"{cfs(flow)} cfs" + (f". This amount is {number(100 * amount / flow, 2)}% of that" if amount else "")
    else:
        carried = f"{times(flow, amount)} this amount" if flow > amount else "less than this amount"
    return f"{when}, {river['the']}{where} {verb} {carried}.", facts


def dry_month(dry, month):
    """What a dry day is, as a commissioner would say it: "In January, the driest of the months entered, it carries more than ... on 9 days in 10."."""
    return (f"In {month}, the driest of the months entered, it carries more than {with_unit(gallons(dry), 'gallon')} a day ({cfs(dry)} cfs) "
            "on 9 days in 10.")


def dry_day(context):
    """(flow, month) of the driest chosen month's 10th percentile at a gage; since 1967 where the dams set the flow."""
    flow, month = context["low_p10_cfs"], context["low_p10_month"]
    if context["regulated_low_p10_cfs"] is not None:
        flow, month = context["regulated_low_p10_cfs"], context["regulated_low_p10_month"]
    return flow, MONTHS[month - 1] if month else None


def along_river(row):
    """ "12.2 river miles". """
    return miles(row["river_mi"]).replace(" mile", " river mile")


def river_miles(row):
    """ "12.2 river miles upstream": where a gage or plant of the trace is. """
    return f"{along_river(row)} {row['where'].lower()}"


def plant_miles(plant):
    """
    Where a plant of the trace is: "4.6 river miles downstream". Within a tenth of a river mile of the point there is no
    upstream or downstream to speak of, so it is "at this point", or its distance from the point: "0.4 mile away".
    """
    if plant["river_mi"] >= AT_POINT_MILES:
        return river_miles(plant)
    return "at this point" if plant["dist_mi"] < AT_POINT_MILES else f"{miles(plant['dist_mi'])} away"


def along_the_river(parts):
    """
    The sentences under the river strip: the nearest gage on this river, where
    it runs into a bigger one, and the power plants and dams the strip passes.
    """
    trace, surface, river = parts["trace"], parts["surface"], parts["river"]
    if not trace.get("available"):
        return ""
    gage = surface["gages"][0] if surface["gages"] else None
    the = capital(river["the"])
    said = ([drains_to(river), "River miles are counted from the place on it nearest to this point."] if river["away_mi"] else []) + [
        no_gage(parts, river["this"]) if not gage else "The gage is at this point." if gage["at_point"] else
        f"The nearest gage on {river['this']} is {river_miles(gage)}."]
    if river["side_channel"]:
        said.append("This point is on a side channel, so the strip follows the river below it only.")
    other = next((g for g in surface["other_gages"] if g["checked"]), None)
    joins = joins_shown(trace)
    if joins:
        named = [the_stream(join["river"]) if join["river"] else "a bigger stream" for join in joins]
        said.append(f"{the} runs into {named[0]} {along_river(joins[0])} downstream"
                    + "".join(f", and that runs into {name} at {along_river(join)}" for name, join in zip(named[1:], joins[1:]))
                    + f"; the strip follows {'them' if len(joins) > 1 else 'that river' if joins[0]['river'] else 'that stream'} from there.")
    if other and not trace["joins"]:
        said.append(f"{the} runs into {the_stream(other['river'])} above the gage {river_miles(other)}; the strip follows that river from there.")
    said += plants_on_trace(parts)
    dams = [row["where"] for row in trace["rows"] if row["layer"] == "dam"]
    up, down = dams.count("Upstream"), dams.count("Downstream")
    if dams:
        said.append(f"{count(up or down, 'dam')} {'is' if (up or down) == 1 else 'are'} {'upstream' if up else 'downstream'}"
                    + (f" and {down} downstream." if up and down else "."))
    return " ".join(said)


def no_gage(parts, river="it"):
    """Why no streamgage is compared, in one sentence; empty when one is. river: how the sentence names the river."""
    trace, surface = parts["trace"], parts["surface"]
    if surface["gages"]:
        return ""
    if parts["low_flow"]["unmatched"]:
        return unmatched_gage(parts)
    if trace.get("no_stream"):
        return "No stream was found at this point, so no streamgage is compared."
    if trace.get("offline"):
        return "This survey ran without an internet connection, so no streamgage could be looked up."
    if not trace.get("available"):
        return "The USGS river service did not answer, so no streamgage could be looked up."
    unchecked = next((g for g in surface["other_gages"] if not g["checked"]), None)
    if unchecked:
        return (f"The {unchecked['river']} gage {river_miles(unchecked)} could not be checked against "
                f"{parts['river']['this']}, so it is not used.")
    if not trace["gages_known"]:
        return f"The list of streamgages along {river} did not load, so none is compared."
    return f"No streamgage is on {river} within {show(parts['req']['trace_mi'])} river miles{followed(parts)}."


def unmatched_gage(parts):
    """The sentence that names a gage at the point that could not be placed on the point's stream or off it."""
    return f"The {parts['low_flow']['unmatched']['name']} gage is at this point but could not be matched to {parts['river']['this']}, so it is not used."


def followed(parts):
    """ " downstream" after a distance along the river, when only the river below the point was followed; else nothing."""
    return " downstream" if parts["river"]["side_channel"] else ""


def drains_to(river):
    """ "Water here drains to the Little River, 5.2 miles away.": said when the point's stream is not beside it. """
    if river["label"] == UNNAMED:
        return f"Water here drains to an {UNNAMED} {miles(river['away_mi'])} away."
    return f"Water here drains to {river['phrase']}, {miles(river['away_mi'])} away."


def gage_off_the_trace(parts):
    """
    When the point's stream is not beside it: the nearest gage in the search circle that is not on that stream, in a
    list of one sentence (empty when there is none). A reader at the Mississippi expects the Mississippi's gage.
    """
    river = parts["river"]
    if not river["away_mi"] or not parts["surface"]["off_trace"]:
        return []
    gage = parts["surface"]["off_trace"][0]
    where = "at this point" if gage["dist_mi"] < AT_POINT_MILES else f"{miles(gage['dist_mi'])} away"
    why = "measures a different river" if gage["other_river"] else "is not on that stream"
    return [f"The {gage['name']} gage is {where} and {why}, so it is not used; Appendix B6 has its flow."]


def gage_near_by(parts):
    """With no river trace: the nearest gage in the search circle and its latest day's flow, as sentences (none when there is no gage)."""
    near = [(away, f["properties"]) for away, f in parts["near"]["gages"] if f["properties"].get("active")]
    if not near:
        return []
    away, gage = near[0]
    name = gage["name"].split(",")[0]
    amount, flow = parts["req"]["cfs"] or None, gage.get("flow_cfs")
    near_it = beside(flow, amount) if flow is not None else ""
    return [f"The nearest gage, {name}, is {'at this point' if away < AT_POINT_MILES else miles(away) + ' away'}; whether it is on the stream "
            "here could not be checked."] + ([
                f"On {day_text(gage['flow_date'])} it carried {with_unit(gallons(flow), 'gallon')} a day ({cfs(flow)} cfs){', ' + near_it if near_it else ''}."]
                if flow is not None and gage.get("flow_date") else [])


def beside(flow, amount):
    """ "about 33,000 times this amount" or "less than this amount" for a flow; empty when the two are close or no amount was entered."""
    if amount is None or amount <= flow < 2 * amount:
        return ""
    return f"{times(flow, amount)} this amount" if flow > amount else "less than this amount"


def lowest_day(parts, amount):
    """
    The lowest day on record at the nearest gage and when its daily record begins, in a list of one sentence (empty when
    not known); and a second one when the low flow on page one is lower still, which a careful reader takes for a mistake.
    """
    context, used = parts["flow"]["gages"][0], parts["low_flow"]
    since = context["regulated_record_low_cfs"] is not None
    low = context["regulated_record_low_cfs" if since else "record_low_cfs"]
    when = context["regulated_record_low_when" if since else "record_low_when"]
    if low is None or not when:
        return []
    span = (" since October 1967, when the reservoirs upstream had filled," if since else
            f" since daily records began at the gage in {context['begin_year']}" if context["begin_year"] else " on record there")
    if when.startswith("more than one day"):
        lowest, came = "The lowest day's flow", f"came {when.replace('more than one day', 'more than once')}"
    else:
        lowest, came = "The lowest day", f"was {when}"
    flow = f"{with_unit(gallons(low), 'gallon')} a day ({cfs(low)} cfs)" if low else "no flow"
    said = [f"{lowest}{span} {came}: " + ", ".join(part for part in (flow, low and beside(low, amount)) if part) + "."]
    if used["status"] == "at_point" and used["gage"]["id"] == context["id"] and 0 < used["cfs"] < low:
        said.append(f"The low flow is worked out from {used['gage']['years']} yearly lows, so it can fall a little below the lowest day on record.")
    return said


def spring_between(parts, gage):
    """ "below Greer Spring" when the water of a big spring joins the river between that gage and the point; else nothing. """
    upstream = gage["where"] == "Upstream"
    there = -gage["river_mi"] if upstream else gage["river_mi"]
    names = [s["name"] for s in parts["trace"].get("springs") or [] if min(there, 0) <= s["mile"] < max(there, 0)]
    return f"{'above' if upstream else 'below'} {listed(names)}" if names else ""


def _river_facts(parts, amount, at_site=False):
    """The facts under the river answer, in order, each only when it applies."""
    low, surface, river = parts["low_flow"], parts["surface"], parts["river"]
    gage = surface["gages"][0] if surface["gages"] else None
    facts = low_flow_source(low, river)
    spring = spring_between(parts, gage) if gage else ""
    # An estimate's own cautions take the room of these two; section 2's table has the gage's lowest day and dry day.
    estimate = low["status"] == "estimate"
    if gage and gage["flow_cfs"] is not None:
        # The gage is "that gage" only when a sentence before this one has named it.
        told = gage["id"] in {g["id"] for g in (low["gage"], low["between"], low["other"]) if g}    # where it is has been said
        named = not low["between"] and not low["other"] and (low["gage"] and low["gage"]["id"] == gage["id"] or low["status"] in ("no_file", "short")
                                        or estimate and low["passed_over"])
        carried = (river["the"] if gage["at_point"] else "it" if low["status"] == "gage_only" and named else
                   f"{river['the']} at that gage{f', {spring},' if spring else ''}" if named else
                   f"{river['the']} at the {gage['town']} gage" if told and not spring else f"{river['the']} at the {gage['town']} gage, {spring or river_miles(gage)},")
        beside_it = " and ".join(part for part in (for_the_date(gage)[2:], beside(gage["flow_cfs"], amount)) if part)
        facts.append(f"On {day_text(gage['flow_date'])}, {carried} carried {with_unit(gallons(gage['flow_cfs']), 'gallon')} a day "
                     f"({cfs(gage['flow_cfs'])} cfs){', ' + beside_it if beside_it else ''}.")
        dry_weeks_told = low["status"] == "gage_only" and low["gage"]["zero_flow_years"]
        # Past a big spring, or beside the values of two gages, the lowest day at one gage would mislead; section 2's table has it.
        if not dry_weeks_told and not spring and not low["between"] and not low["other"] and not (estimate and not gage["at_point"]):
            facts += lowest_day(parts, amount)
        facts += dry_months(parts, amount)
    if gage and not gage["at_point"] and not at_site and not river["away_mi"]:
        facts += basin_facts(surface, gage)
    if not gage:
        facts.append(_about_the_model(surface["model"]) if _model_leads(parts) else modeled_flow(surface["model"], amount, river))
    other = next((g for g in surface["other_gages"] if g["checked"]), None)
    if not gage and other:
        facts.append(f"The {other['river']} gage {river_miles(other)} measures a different river and is not used.")
    unchecked = any(not g["checked"] for g in surface["other_gages"])
    if low["unmatched"]:
        facts = [unmatched_gage(parts), f"Its own low flow is {_low_gallons(low['unmatched']['q7_10_cfs'])}.", *facts]
    elif not gage and (unchecked or low["status"] in ("unknown", "no_file") or estimate and not other):
        why = no_gage(parts)
        if why.startswith("No streamgage") and low["status"] == "unknown" and "could not be matched" in (low["reason"] or ""):
            why = why[:-1] + ", and USGS StreamStats could not be matched to it."
        facts.insert(0, why)
    if gage and len(parts["scenario"]["months"]) < 12 and low["status"] != "no_file" and not estimate and not dry_months(parts, amount):
        dry, month = dry_day(parts["flow"]["gages"][0])
        if dry is not None:
            facts.append(dry_month(dry, month))
    used = low["gage"]
    if estimate or at_site and used["river_mi"] > 1 and not (used["spring"] or used["dams"]):
        facts += karst_caution(parts["near"])
    return facts + ([NO_DAMS_ASSUMED] if estimate else [])


def months_below(parts, amount):
    """
    The chosen months in which a dry day (1 day in 10 is lower) at the nearest gage is below the amount, to begin a sentence:
    "From July through December"; or None.
    """
    context = parts["flow"]["gages"][0]
    monthly = context["regulated_monthly"] or context["monthly"]
    dry = {month: (monthly.get(str(month)) or {}).get("p10") for month in parts["scenario"]["months"]}
    below = [month for month, flow in dry.items() if flow is not None and amount and flow < amount]
    return months_named(below) if below else None


def dry_months(parts, amount):
    """
    Those months on page one, in a list of one sentence: "From July through December, it carries less than this amount there on
    more than 1 day in 10."; empty when there are none. When the bold answer has said that of the whole year, only which months:
    "Days below this amount are most common from July through December."
    """
    below, low = months_below(parts, amount), parts["low_flow"]
    if below and low["status"] == "gage_only" and low["gage"]["p10_cfs"] < amount:
        if below == EVERY_MONTH:
            return ["In every month, more than 1 day in 10 is below this amount."]
        days = "Days" if len(parts["scenario"]["months"]) == 12 else "Of the months entered, days"
        return [f"{days} below this amount are most common {below[0].lower()}{below[1:]}."]
    there = "" if parts["surface"]["gages"][0]["at_point"] else " there"
    return [f"{below}, it carries less than this amount{there} on more than 1 day in 10."] if below else []


def months_named(months):
    """ "From July through December", "In June, August and October", or "In every month", to begin a sentence. """
    if len(months) == 12:
        return EVERY_MONTH
    runs = month_runs(months)
    if len(runs) == 1 and len(months) > 2:
        return f"From {MONTHS[runs[0][0] - 1]} through {MONTHS[runs[0][-1] - 1]}"
    return "In " + listed(MONTHS[m - 1] for run in runs for m in run)


def karst_caution(near):
    """Which way an estimate can be wrong where streams lose water underground or gain it from springs, in a list of one sentence."""
    if near["losing_streams"] and near["springs"]:
        return ["This area has losing streams and springs; the real low flow may be much lower or much higher."]
    if near["losing_streams"]:
        return ["This area has losing streams; the real low flow may be much lower."]
    return ["This area has springs; the real low flow may be higher."] if near["springs"] else []


def low_flow_source(low, river, gage_named=True):
    """
    What low flow means, its value, how and from what it was worked out, and the years in which the river ran dry for a week.
    gage_named: page one's answer has just named the gage that can't stand for the point, so "there" is that gage. Appendix A's
    card has not, and there "there" would read as this point.
    """
    here = "there" if river["away_mi"] else "here"
    if low["status"] == "estimate":
        flow = "under 0.1" if low["cfs"] < 0.1 else cfs(low["cfs"])
        moved = (low.get("streamstats") or {}).get("moved_ft") or 0
        return [gage["said"] for gage in low["passed_over"][:1]] + (
            [f"A USGS StreamStats estimate puts low flow (the driest week expected in about 1 year in 10) at {flow} cfs {here}.", f"{made_for(low)}, so its error is unknown."]
            if low["outside_range"] else
            [f"{LOW_FLOW_MEANS} {flow} cfs {here}, a USGS StreamStats estimate, typically off by about {show(low['error_pct'])}%."]) + (
            [f"It is for the stream {show(moved)} feet from this point."] if moved >= FAR_FROM_STREAM_FEET and not river["away_mi"] else [])
    gage = low["gage"]
    if low["status"] == "gage_only":
        place = f"the {gage['town']} gage, {river_miles(gage)},"
        if gage["zero_flow_years"]:
            stopped = f"stopped flowing {'there ' if gage_named else ''}for a week or more in {gage['zero_flow_years']} of {gage['years']} years."
            return [f"It {stopped}" if gage_named else f"At {place} {river['the']} {stopped}"]
        return [f"{LOW_FLOW_MEANS} {cfs(gage['q7_10_cfs'])} cfs {'there,' if gage_named else f'at {place}'} worked out from {gage['years']} years of the gage's USGS daily flows."]
    if low["status"] not in ("at_point", "scaled"):
        return []
    record = record_words(gage)
    at_gage = f"the {gage['town']} gage, {river_miles(gage)}"
    if low["between"]:
        ends = sorted((gage, low["between"]), key=lambda g: g["where"] != "Upstream")
        text = (f"about {cfs(low['cfs'])} cfs {here}, worked out by drainage area between {', and '.join(map(_end, ends))}. Half of such values are off by over {AREA_ERROR}. "
                f"Each gage's value is from its USGS daily flows, with {ends[0]['years']} and {ends[1]['years']} years of record.")
    elif low["status"] == "scaled":
        scaled = f", scaled by drainage area. Half of such values are off by over {AREA_ERROR}." if gage["ratio"] else "."
        text = f"about {cfs(low['cfs'])} cfs {here}: the value at {at_gage}{scaled} The gage's value is worked out from its USGS daily flows, with {record}."
    elif gage["at_point"]:
        text = f"{cfs(low['cfs'])} cfs {here}, worked out from the daily flows at the USGS gage at this point, with {record}."
    else:
        text = f"{cfs(low['cfs'])} cfs at {at_gage}, worked out from its USGS daily flows, with {record}."
    longer, other = low["longer"], low["other"]
    return ([f"{LOW_FLOW_MEANS} {text}"] + _why_as_it_is(low) + _springs_counted(low)
            + ([f"{longer['town']}, with {longer['years']} years, gives {cfs(longer['q7_10_cfs'])} cfs."] if longer else [])
            + _dry_weeks(low, river)
            + ([f"The next gage on it, the {other['town']} gage, {river_miles(other)}, gives {cfs(other['cfs'])} cfs {here} instead."] if other else []))


def made_for(low):
    """What the StreamStats equation was made for and what this basin is, without the period, when the basin is outside that range."""
    area = next((i for r in (low.get("streamstats") or {}).get("regions") or [] for i in r["inputs"] if i["code"] == "DRNAREA" and not i["in_range"]), None)
    if not area:
        return "This basin is outside the range USGS made that equation for"
    return f"USGS made that equation for basins of {area['min']:,g} to {area['max']:,g} square miles; this one is {number(area['value'], 2)}"


def two_periods(parts):
    """
    Why a dry day can be lower than the low flow in the same table, in a list of one sentence: below large dams the low flow counts
    the years since they were in use, and the gage's other values its whole record. Empty where no year on record is from before
    the dams, and on the Missouri River's long records, whose other values start with the dams too (the "regulated" block).
    """
    used, context = parts["low_flow"]["gage"], (parts["flow"]["gages"] or [None])[0]
    if not used or not used.get("dams_from") or not context or used["id"] != context["id"] or context["regulated_median_cfs"] is not None:
        return []
    if not context["begin_year"] or context["begin_year"] >= int(used["dams_from"][:4]):
        return []
    return ["The low flow counts only the years since the large dams upstream were in use. The other values from this gage's record count "
            "every year, those before the dams too, so a dry day can be lower than the low flow."]


def _dry_weeks(low, river):
    """The years in which the river ran dry for a week at the gage or gages used, in a list of one sentence (empty when it never did)."""
    years = {gage["where"]: f"{gage['zero_flow_years']} of {gage['years']} years" for gage in (low["gage"], low["between"]) if gage and gage["zero_flow_years"]}
    if not years:
        return []
    if low["between"]:
        where = {"Upstream": "upper", "Downstream": "lower"}
        return [f"{capital(river['the'])} stopped flowing for a week or more in " + listed(f"{years[way]} at the {where[way]} gage" for way in where if way in years) + "."]
    return [f"{capital(river['the'])} stopped flowing{'' if low['gage']['at_point'] else ' at that gage'} for a week or more in {years[low['gage']['where']]}."]


def _end(gage):
    """A gage that the low flow is worked out between: "the Thomasville gage, 8.8 river miles upstream (4.3 cfs, closed in 1976)". """
    closed = f", closed in {gage['closed']}" if gage["closed"] else ""
    return f"the {gage['town']} gage, {river_miles(gage)} ({cfs(gage['q7_10_cfs'])} cfs{closed})"


def _springs_counted(low):
    """The big springs kept apart from the scaling, and why, as sentences."""
    said = []
    for added, where, so in ((True, "above", "counted whole"), (False, "below", "left out")):
        springs = [s for s in low["springs"] if s["added"] is added]
        if springs:
            flows = listed(f"{cfs(s['q7_10_cfs'])} cfs" for s in springs)
            said.append(f"{listed(s['name'] for s in springs)} {'joins' if len(springs) == 1 else 'join'} {where} this point, so "
                        f"{'its' if len(springs) == 1 else 'their'} {flows} {'is' if len(springs) == 1 else 'are'} {so}.")
    return said


def _why_as_it_is(low):
    """Why a gage's low flow stands for the point with no scaling, in a list of one sentence (empty when that needs no saying)."""
    gage = low["gage"]
    if low["status"] == "scaled":
        return []
    if gage["dams"] and not on_mississippi(gage):
        return ["Dams upstream control this river's low flow, so it is used as it is."]
    if gage["at_point"]:
        return []
    if gage["dams"] and gage["river_mi"] > 1:
        return ["Low flow on the Mississippi is not scaled by drainage area here, so it is used as it is."]
    return ["The gage measures the spring this stream runs from, so it is used as it is." if gage["spring"] else
            "Nearly the same land drains to both, so it is used as it is." if gage["ratio"] else
            "The gage is within a mile, so it is used as it is."]


def for_the_date(gage):
    """ ", normal for the date", or nothing when the gage has no ranking."""
    return f", {gage['condition'].lower()} for the date" if gage["condition"] else ""


def basin_facts(surface, gage):
    """How much of the site's basin the nearest gage measures, and the biggest river that joins below it."""
    joining, area = surface["joining"], surface["site_sqmi"]
    if gage.get("spring"):   # its water comes from underground, not from the land around it
        return []
    if gage["where"] == "Downstream":
        there, here = (f"{v:,.0f}" if v else None for v in (gage["drainage_sqmi"], area))
        return [f"{there} square miles drain to that gage and {here} to this point."] if there and here and there != here else []
    whole = f" of the {area:,.0f} square miles that drain here" if area else ""
    if joining:
        low = f"; its low flow is {_low_gallons(joining['q7_10_cfs'])}" if joining.get("q7_10_cfs") is not None else ""
        both = joining["drainage_sqmi"] + gage["drainage_sqmi"]
        return [f"{capital(the_stream(joining['river']))} joins below that gage and above this point{low}.",
                f"Together the two gages measure {both:,.0f}{whole}." if area else
                "The nearest gage does not measure that river's water."]
    if area and gage["drainage_sqmi"]:
        return [f"The gage measures {gage['drainage_sqmi']:,.0f}{whole}."]
    return [] if surface["joining_checked"] else ["Whether a bigger river joins below that gage could not be checked."]


def _low_gallons(flow):
    """A small flow in gallons and cfs: "550,000 gallons a day (0.85 cfs)", or "zero"."""
    return f"{with_unit(gallons(flow), 'gallon')} a day ({cfs(flow)} cfs)" if flow else "zero"


def modeled_flow(model, amount, river):
    """The NOAA model's flow at the point, for a place with no gage on its river; or that it is not available."""
    if model.get("flow_cfs") is None:
        return f"The NOAA model's flow {'of ' + river['the'] if river['away_mi'] else 'here'} is not available."
    when = central(model.get("time"))
    at = f" at {when[0]} on {day_text(when[1])}" if when else ""
    return (f"A NOAA model, not a measurement, puts the flow{' of ' + river['the'] if river['away_mi'] else ''} at "
            f"{_low_gallons(model['flow_cfs'])}{at}{_less(model['flow_cfs'], amount)}.")


def _about_the_model(model):
    """The rest of what is known of the model's flow when the bold answer has given it: "The model's flow, 0.35 cfs at 2 PM, is not a measurement."."""
    when = central(model.get("time"))
    return f"The model's flow, {cfs(model['flow_cfs'])} cfs{' at ' + when[0] if when else ''}, is not a measurement."


# ---- 3. Who else uses water here? ---------------------------------------------------------------

def well_kinds(parts):
    """The well records within the radius as [(kind in words, count)], most everyday kind first."""
    totals = {}
    for row in parts["ground"]["record_rows"]:
        key = type_key(row["type"])
        totals[key] = totals.get(key, 0) + row["count"]
    return [(TYPE_WORDS[key], totals[key]) for key in TYPE_WORDS if key in totals]


def within(req):
    """ "within 2 miles": the search radius."""
    return f"within {chosen_miles(req['radius_mi'])}"


def uses_row(parts):
    """Wells within the radius by kind, community water systems and power plants."""
    req, wells = parts["req"], parts["wells"]
    kinds = well_kinds(parts)
    total = sum(n for _, n in kinds)
    if not total:
        answer = f"No wells are on record {within(req)}."
    elif len(kinds) > 1:
        answer = f"{count(total, 'well')} are on record {within(req)}: {listed(f"{n:,} {kind}{KIND_MEANS.get(kind, '')}" for kind, n in kinds)}."
    elif total == 1:
        kind = kinds[0][0]
        answer = f"1 well is on record {within(req)}, {'an' if kind[0] in 'aeio' else 'a'} {kind} well{KIND_MEANS.get(kind, '')}."
    else:
        answer = f"{count(total, 'well')} are on record {within(req)}, {'both' if total == 2 else 'all'} {kinds[0][0]} wells{KIND_MEANS.get(kinds[0][0], '')}."
    facts = []
    nearest_home = next((n for n in wells["nearest"] if n["key"] == "domestic"), None)
    nearest_any = min(wells["nearest"], key=lambda n: n["dist_mi"], default=None)
    if total and [kind for kind, _ in kinds] == ["home"]:
        facts.append(f"{'It' if total == 1 else 'The nearest'} is {near_miles(nearest_home['dist_mi'])} away.")
    elif nearest_home and nearest_home["dist_mi"] <= req["radius_mi"]:
        facts.append(f"The nearest home well is {near_miles(nearest_home['dist_mi'])} away.")
    elif nearest_any:
        facts.append(f"The nearest well on record is a {TYPE_WORDS[nearest_any['key']]} well, "
                     f"{near_miles(nearest_any['dist_mi'])} away.")
    if parts["pws"].get("population_served") is not None:
        facts.append(f"The community water systems that reach {parts['county_name']} serve {show(parts['pws']['population_served'])} people in all, "
                     f"{OUTSIDE_TOO}; where their water comes from is not in this report.")
    facts += plant_facts(parts)
    facts += plants_without_source(water_plants(parts)) + dry_plants_left_out(parts)
    if crosses_line(parts):
        facts.append("Wells outside Missouri are not counted.")
    return answer, facts


def crosses_line(parts):
    """True when part of the search circle lies outside Missouri."""
    away = parts["border"]["points"][0]["miles_to_line"]
    return away is not None and away < parts["req"]["radius_mi"]


def plants_on_trace(parts):
    """
    The power plants the river trace passes, as sentences: the ones on this
    river, the ones past the place where it runs into a bigger river (which the
    sentence names when it can), then the ones that could not be told apart.
    """
    the, this = parts["river"]["the"], parts["river"]["this"]
    traced = f"within {chosen_miles(parts['req']['trace_mi'])}"
    groups = {True: [], False: [], None: []}
    for plant in sorted((p for p in parts["plants"] if p["river_mi"] is not None), key=lambda p: p["river_mi"]):
        groups[plant["on_river"]].append(plant)
    own, past, unsure = groups.values()
    facts = []
    if own:
        facts.append(f"One power plant is {plant_miles(own[0])}." if len(own) == 1 else
                     f"{len(own)} power plants are on {the} {traced}; the nearest is {plant_miles(own[0])}.")
    if past:
        names = list(dict.fromkeys(p["river"] for p in past))
        named = None if None in names else "on " + listed(the_stream(name) for name in names)
        beyond = f"past where {this} runs into a bigger one"
        facts.append(f"One power plant is {plant_miles(past[0])}, {named or beyond}." if len(past) == 1 else
                     f"{len(past)} power plants are {f'{named}, not on {this}' if named else beyond}; the nearest is "
                     f"{plant_miles(past[0])}.")
    if unsure:
        facts.append(f"One power plant is {plant_miles(unsure[0])}; which river it is on could not be checked." if len(unsure) == 1 else
                     f"{len(unsure)} power plants are downstream {traced}, the nearest {along_river(unsure[0])} away; which river they "
                     "are on could not be checked.")
    return facts


def water_plants(parts):
    """The power plants that can take water to cool: solar, wind and battery plants are no water users, and stay in Appendices B3 and B6 only."""
    return [p for p in parts["plants"] if p.get("primary_fuel") not in DRY_PLANTS]


def dry_plants_left_out(parts):
    """ "1 solar plant is not counted: it takes no cooling water.", in a list of one sentence; empty when none was left out."""
    fuels = [p.get("primary_fuel") for p in parts["plants"] if p.get("primary_fuel") in DRY_PLANTS]
    if not fuels:
        return []
    kinds = listed(f"{fuels.count(fuel)} {word}" for fuel, word in DRY_PLANTS.items() if fuel in fuels)
    return [f"{kinds} plant is not counted: it takes no cooling water." if len(fuels) == 1 else f"{kinds} plants are not counted: they take no cooling water."]


def plant_facts(parts):
    """Power plants along the traced river, then any others in the circle; not the ones that take no cooling water (dry_plants_left_out)."""
    req, parts = parts["req"], {**parts, "plants": water_plants(parts)}
    nearby = [p for p in parts["plants"] if p["river_mi"] is None]
    facts = plants_on_trace(parts)
    more = "more " if facts else ""
    if not facts and parts["trace"].get("available"):
        facts.append(f"No power plant is on {parts['river']['the']} within {chosen_miles(req['trace_mi'])}{followed(parts)}.")
    elif not facts and not nearby:
        return [f"No power plant is {within(req)}."]
    if nearby:
        away = miles(min(p["dist_mi"] for p in nearby))
        facts.append(f"One {more}power plant is {away} away." if len(nearby) == 1 else
                     f"{len(nearby)} {more}power plants are {within(req)}; the nearest is {away} away.")
    return facts


def plants_without_source(plants):
    """Plants whose own record does not say what water they use, in a list of one sentence: on page one they stand under "who uses water here"."""
    unnamed = sum(1 for p in plants if not p.get("cooling_water_source") and p.get("withdrawal_mgd") is None)
    if not unnamed:
        return []
    who = ("Its record does" if len(plants) == 1 else "Their records do" if unnamed == len(plants) else
           f"The record of {unnamed} of them does" if unnamed == 1 else f"The records of {unnamed} of them do")
    return [f"{who} not say what water it uses." if len(plants) == 1 or unnamed == 1 else f"{who} not say what water they use."]


def private_well_sentences(parts):
    """
    People on private wells, said in one place (section 3). Everyone inside a
    mapped water service area is assumed to be on public water, so a count of
    zero people is no sign that no home well is in use: the home wells on
    record are always named beside it.
    """
    private, req = parts["private"], parts["req"]
    if private["people"] is None:
        return ["People and private well use: not available (the Census block file did not load)."]
    home = dict(well_kinds(parts)).get("home", 0)
    if not private["people"]:
        first = f"No one lived {within(req)} at the 2020 Census."
    elif not private["private"]:
        first = (f"All {show(private['people'])} people {within(req)} live inside a mapped public water area, so private "
                 "well use is not estimated.")
    else:
        first = (f"About {count(private['private'], 'person lives', 'people live')} outside a mapped public water area. At "
                 f"{PRIVATE_WELL_GALLONS_PER_PERSON} gallons each a day, that is about {show(private['gallons'])} gallons a day.")
    return [f"{first} {count(home, 'home well is', 'home wells are') if home else 'No home well is'} on record there."
            if not private["private"] else
            f"{first} {count(home, 'home well is', 'home wells are') if home else 'No home well is'} on record {within(req)}.",
            "Most of the mapped areas are EPA estimates."]


# ---- 4. How does the groundwater stand? ----------------------------------------------------------

def groundwater_row(parts):
    """The nearest observation well's level for the date, then typical yields and mapped karst."""
    req, ground, near = parts["req"], parts["ground"], parts["near"]
    well = ground["obs_rows"][0] if ground["obs_rows"] else None
    nearest = nearest_well(ground)
    if not well:
        answer = f"No observation well is within {NEAREST_OBS_WELL_MAX_MILES} miles."
    elif well.get("percentile_class"):
        answer = f"{capital(well['percentile_class'].lower())} for the date at {nearest}, {well_place(well)}."
    elif well.get("level_ft") is not None:
        answer = (f"Water stands {ground_level(well['level_ft'], 1)} in {nearest}, "
                  f"{well_place(well)}. It has no ranking for the date.")
    else:
        answer = f"{capital(nearest)}, {well_place(well)}, has no reading."
    second = ground["surface_well"]
    if second:
        answer += (f" In {in_aquifer(second)}, which is at the surface here, the nearest one is {second['percentile_class'].lower()}, "
                   f"{well_place(second, aquifer=False)}.")
    facts = []
    if well and well["stale"]:
        facts.append(f"Its last reading is {day_text(well['level_date'])}.")
    if well:
        facts += level_rank(well, "the first well" if second else "it")
    # The kind with the highest middle yield, of those with several yields on record: one well's yield is not typical of anything.
    best = max((r for r in ground["record_rows"] if r["yields"]), key=lambda r: (r["yields"] > 1, r["median_yield_gpm"]), default=None)
    if best:
        kind = TYPE_WORDS[type_key(best["type"])]
        listing = (f"{capital(kind)} wells {within(req)} typically list" if best["yields"] > 1 else
                   f"The one {kind} well {within(req)}{' with a yield on record' if best['count'] > 1 else ''} lists")
        rate = best["median_yield_gpm"]
        than = ""
        if req["gpd"]:
            than = "the same as" if show(rate) == gpm(req) else "more than" if rate > req["gpd"] / 1440 else "less than"
            than = f", {than} this amount's {gpm(req)}"
        facts.append(f"{listing} {with_unit(show(rate), 'gallon')} a minute{than}.")
        if kind == TYPE_WORDS["high_yield"] and rate < HIGH_YIELD_GPM:
            facts.append("They are filed as high-yield, but their records list less." if best["yields"] > 1 else "It is filed as high-yield, but its record lists less.")
    karst = karst_counts(near)
    if karst:
        one = sum(n for n, _ in karst) == 1
        facts.append(f"{capital(within(req))}, {listed(text for _, text in karst)} {'is' if one else 'are'} mapped.")
    return answer, facts


def in_aquifer(well):
    """The ground an observation well is in, to follow "in": "the Ozark Plateaus aquifer system", "river sand and gravel"; empty when the record doesn't say."""
    name = well.get("aquifer")
    return "" if not name or name == "Other aquifers" else AQUIFER_WORDS.get(name, f"the {name}")


def well_place(well, aquifer=True):
    """ "12.1 miles away in Tennessee, in the Mississippi River Valley alluvial aquifer": where an observation well is. The state only when it is not Missouri."""
    state = OTHER_STATES.get(str(well.get("county") or "")[-2:]) if well.get("in_missouri") is False else None
    ground = in_aquifer(well) if aquifer else ""
    return miles(well["dist_mi"]) + " away" + (f" in {state}" if state else "") + (f", in {ground}" if ground else "")


def level_rank(well, name="it"):
    """How far from normal the level is, in a list of one sentence: "On this date it stood higher in about 8 of 10 past years."."""
    rank = well.get("percentile")
    if rank is None or well.get("percentile_class") in (None, "Normal"):
        return []
    low = rank < 50
    tenths = round((100 - rank if low else rank) / 10)
    years = "nearly every past year" if tenths >= 10 else f"about {tenths} of 10 past years"
    return [f"On this date {name} stood {'higher' if low else 'lower'} in {years}."]


def nearest_well(ground):
    """
    How the report names the observation well it uses: "the nearest observation well", or, when a closer one has not been
    measured lately and was passed over, "the nearest recently measured observation well".
    """
    return f"the nearest {'recently measured ' if ground['closer_old_well'] else ''}observation well"


def ground_level(level_ft, decimals):
    """ "22.67 feet below ground"; in a flowing well (a level under zero) "3.06 feet above ground". """
    return f"{show(abs(level_ft), decimals)} feet {'above' if level_ft < 0 else 'below'} ground"


def karst_counts(near):
    """Springs, sinkholes and losing streams within the radius as [(count, words)], only the kinds found."""
    found = [(len(near["sinkholes"]), "sinkhole"), (len(near["springs"]), "spring"),
             (len(near["losing_streams"]), "losing stream")]
    return [(n, count(n, word)) for n, word in found if n]


# ---- 6. Is there a drought? -------------------------------------------------------------------------

def drought_row(parts):
    """The Drought Monitor category at the point, and any governor's order; a drought emergency anywhere comes first."""
    drought, declared = parts["drought"], parts["declarations"]
    county = parts["county_name"]
    level, map_date = drought["category"], drought["map_date"]
    on_map = f"on the map of {day_text(map_date)}"
    if not map_date:
        category = "The drought map is not available."
    elif level is None:
        category = f"Not at this point, {on_map}."
    elif level == 0:
        category = f"Not at this point. It is abnormally dry (D0), one step below drought, {on_map}."
    else:
        category = f"Yes, at this point: {CATEGORY_WORDS[level]} drought (D{level}), {on_map}."
    if not declared["available"]:
        return category, ["The governor's drought orders are not available."]
    as_of = f"As of {day_text(declared['as_of'])}"
    emergencies = [o for o in declared["orders"] if o["emergency"]]
    covering = [o for o in declared["orders"] if not o["emergency"] and o["covers_site"]]
    unknown = [o for o in declared["orders"] if o["under_44_100"] is None]
    check = [o["text"] for o in declared["check"]]
    if emergencies:
        order = emergencies[0]
        in_force, ended = "is in force", ""
        if order["ended"]:  # after the day the list was last checked
            in_force, ended = f"was in force on {day_text(declared['as_of'])}", f", ended {day_text(order['ends'])}"
        answer = (f"A drought emergency under section 44.100 {in_force} for {order['counties']} ({order['order']}, signed "
                  f"{day_text(order['signed'])}{ended}).")
        named = "names" if order["covers_site"] else "does not name"
        state = (f"This point is in {CATEGORY_WORDS[level]} drought (D{level}) {on_map}." if level else
                 f"This point is abnormally dry (D0) {on_map}." if level == 0 else f"This point is not in drought {on_map}.")
        return answer, ["In an emergency, the law has the department reevaluate existing export permits.",
                        f"The order {named} {county}.", state if map_date else category] + check + [not_verified(o) for o in unknown]
    if not covering and not unknown and not check:
        return category, [f"{as_of}, no governor's drought order in force covers {county}, and none declares a drought "
                          "emergency anywhere in Missouri."]
    facts = [f"{as_of}, drought order {o['order']} covers {county}"
             + (f" until {day_text(o['ends'])}." if o["ends"] else ".") for o in covering]
    if not covering:
        facts.append(f"{as_of}, no governor's drought order in force {'names' if check else 'covers'} {county}.")
    facts += check
    facts += [not_verified(o) for o in unknown]
    if not unknown:
        facts.append("No order in force declares a drought emergency anywhere in Missouri.")
    return category, facts


def not_verified(order):
    """One sentence for an order in force whose own text has not been checked for a drought emergency."""
    where = "" if order["covers_site"] else f", in force for {order['counties']},"
    return f"Whether {order['order']}{where} declares an emergency is not verified."


# ---- What is missing, and who has it --------------------------------------------------------------------

def missing(parts):
    """The list that closes page one, as [{"lead", "text"}]; a line with nothing in it is left out."""
    lines = [("Not available for this point:", _no_low_flow(parts)),
             ("Not entered for this survey:", _not_entered(parts)),
             ("Not in public data:", _not_public(parts)), APPLICANT, DECIDERS]
    return [{"lead": lead, "text": text} for lead, text in lines if text]


def _comma_list(items):
    """ "a, b, and c." with a comma before the last, because the items are phrases."""
    return (", ".join(items[:-1]) + ", and " + items[-1] if len(items) > 1 else "".join(items)) + "." if items else ""


def _no_low_flow(parts):
    """Why there is no low flow at the point, in plain words; empty when there is one."""
    low, river = parts["low_flow"], parts["river"]
    if low["outside_range"]:
        return f"how low {river['the']} gets{at_site_words(river)}. The only estimate has an unknown error."
    if low["cfs"] is not None:
        return ""
    return f"how low {river['the']} gets{at_site_words(river)}. {low['reason']}"


def _not_entered(parts):
    """What the visitor left blank that the law asks about."""
    scenario = parts["scenario"]
    blanks = [("where the water would be used", any(p["role"] == "end_use" for p in scenario["points"])),
              (f"whether it is {parts['river']['word']} or well water", scenario["source_type"] != "not stated"),
              ("how it would be moved", scenario["transport"] != "not stated"),
              ("the peak rate", scenario["peak_gpm"] is not None)]
    return _comma_list([words for words, entered in blanks if not entered])


def _not_public(parts):
    """What no public source holds."""
    items = ["what registered major water users take", "projected in-state uses"]
    unmeasured = [p for p in water_plants(parts) if p["withdrawal_mgd"] is None]
    if unmeasured:
        items.append(f"how much water the power plant{'s take' if len(unmeasured) > 1 else ' takes'}")
    return _comma_list(items)
