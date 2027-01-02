"""
The low flow at the site: how little water the river carries in the driest
week expected in about 1 year in 10 (hydrologists call it the 7Q10).

at_site() is the one place that decides it. Page one (analysis/answers.py
river_row), the flow table in "River and flow" (analysis/body.py), the flow
chart's line, the evidence board, Appendix B2 and saved surveys all print what
it returns. The rules, with their reasons, are in docs/METHODS.md, section 4a:

  1. The nearest gage on the site's own river that has a low flow of its own
     (gage_low_flow.json, from its daily record), with no large dam between it
     and the site, and a basin of about the site's size.
       - A gage at the point is used as it is, and no basin is compared: the
         water it measures is the water at the point.
       - So is a spring's gage upstream: a spring's water comes from
         underground, so the land above it says nothing of its flow. Above its
         spring, such a gage is not used.
       - On a river that large dams control, its value is used as it is.
       - Elsewhere it is scaled by drainage area (the land each one drains).
  2. Between two gages where no dam controls the river, the low flow is worked
     out between their two values instead (_between): USGS's first choice, a
     curve through the gages of one river.
  3. A big spring's water is never scaled by land (analysis/springs.py): it is
     taken out first, and added back below the spring. Above a spring, a gage
     below it can't be carried to the site alone.
  4. When the next gage that could stand for the site gives a value more than
     2 times higher or lower, both are given ("other").
  5. Below a large dam with no such gage: no value. USGS's equations are not
     for rivers that dams change.
  6. On a stream with no such gage: the USGS StreamStats estimate, which the
     page asks for when the survey runs (js/data.js; live["streamstats"]). Not
     when a gage with a low flow stands at the point and could not be placed on
     this stream or off it: the gage is named instead.
  7. Otherwise no value, and the reason.

What at_site() returns (every key always present; None = not available):
  status    how the low flow is known:
              "at_point"   a gage at or near the site, used as it is
              "scaled"     scaled by drainage area from a gage on the same
                           river, or worked out between two of them
              "estimate"   USGS StreamStats, for a stream with no usable gage
              "gage_only"  a gage on the same river has a low flow, but it
                           can't be carried to the site
              "short"      the river's nearest gage has under 10 years of record
              "unknown"    no gage and no estimate
              "no_trace"   the river trace did not run
              "no_file"    the low flows did not load
  cfs       the low flow at the site (at_point, scaled and estimate only)
  gage      the gage used (of two, the nearest): its trace row's {name, id,
            where, river_mi, town, at_point, spring, drainage_sqmi}; its record's
            {q7_10_cfs, p5_cfs, p10_cfs, begin, end, years, zero_flow_years,
            short_record, usgs}; closed (the last year of a gage that no longer
            works, or None); dams (the large dams that control the river, or
            None); dams_from (the day its low flow counts from below those dams,
            or None); ratio (the site's basin over the gage's; None when it is not
            known or the two are not compared); and nearest (False when a closer
            gage on the river has under 10 years of record)
  between   the gage on the other side of the site, when the value was worked
            out between two, in the same shape; else None
  springs   the big springs whose low flow was kept apart from the scaling:
            [{id, name, q7_10_cfs, closed (the last year of its gage, or None),
            added}]; added: True when it joins above the site, so all of its flow
            is in the value, False when it joins below and is left out
  other     the next gage that could stand for the site, when its value is more
            than 2 times higher or lower: a gage as above and cfs, the value it
            gives at the site; else None
  longer    another gage on the river with a longer record, when the one used
            has under 20 years: {town, years, q7_10_cfs}
  error_pct, outside_range   for "estimate": how far off it typically is, and
            whether the basin is outside what the equation was made for
  reason    a finished sentence saying why there is no value at the site
  site_sqmi square miles that drain to the site
  passed_over   the gages on this river that were not used, nearest first:
            [{name, id, why, and said: why, as a sentence for page one}]
  unmatched the gage at the point that could not be placed (rule 6), or None:
            {name, id, q7_10_cfs}
  dam       the sentence that names a large dam upstream, when rule 5 applied
  streamstats   the StreamStats answer as the page got it, or None
  source, date  where the value comes from, in words, and the date of it: the
            last day of the record used, or the day StreamStats was asked
"""

from math import log

from analysis.query import day_text, show, table
from analysis.rivers import AT_POINT_MILES, site_drainage
from analysis.springs import spring_record
from analysis.words import MONTHS, NOT_AVAILABLE, capital, cfs_exact, gallons, listed, miles, number, share

LOW_FLOW_FILE = "gage_low_flow.json"
LARGE_DAM_ACRE_FEET = 10_000     # a dam that can hold this much changes the river's low flow
AT_DAM_MILES = 0.1               # a site this close to a large dam is at it, whichever side the map puts it on
AREA_RATIO = (0.4, 1.5)          # the site's basin over the gage's: the range USGS supports for scaling (SIR 2013-5090)
SAME_AREA = (0.97, 1.03)         # so close to equal that the gage's value is used unscaled
NO_AREA_MILES = 1                # with an area unknown, only a gage this close stands for the site
DIFFER = 2                       # two gages that give values this many times apart are both given
SMALLEST_TOLD = 0.1              # ...unless both are under this many cfs, the smallest flow USGS's equations give
# How far off a value carried from a gage is (docs/METHODS.md, "How far off it is"). The percent is the middle error, so half
# are farther off; the percent beside a StreamStats value is a standard error, which about two in three stay inside.
AREA_ERROR = "43%"
EVEN_REACH = 1.25                # a reach that gains less land than this has a sound estimate of the site's area
NO_FILE = "The low flows at the gages did not load. Run the survey again later."
# Why a gage on the river can't stand for the site; {gage} is "the gage" in Appendix B2, and says which one on page one.
SHORT_RECORD = "{gage} has under 10 years of record"
SPRING_BELOW = "{gage} measures a spring that comes up below this point"
SPRING_BETWEEN = "{gage} also measures the water of %s, which joins the river below this point"
NO_AREA = "how much land drains to this point is not known, so the value at {gage} can't be scaled"
SMALL_SHARE = "{gage} measures too small a share of the basin to scale from"
MUCH_LARGER = "{gage} measures a much larger basin than this point has"
SIDE_CHANNEL = "This point is on a side channel, so how much land drains to the river here is not known"
NO_TRACE = "The USGS river service did not answer. Run the survey again later."
NO_INTERNET = "The USGS river service needs an internet connection, and this survey ran without one. Run it again with a connection."
NOT_FOR_DAMS = "USGS's low-flow equations are not for rivers changed by large dams"


def at_site(req, trace, data, live):
    """The low flow at the site, in the shape above."""
    live = live or {}
    found = {"status": "no_file", "cfs": None, "gage": None, "between": None, "springs": [], "other": None, "longer": None, "error_pct": None, "outside_range": False,
             "reason": NO_FILE, "site_sqmi": site_drainage(live), "passed_over": [], "unmatched": None, "dam": None,
             "streamstats": live.get("streamstats"), "source": None, "date": None}
    if not trace.get("available"):
        found.update(status="no_trace", reason=trace["reason"] if trace.get("no_stream") else NO_INTERNET if trace.get("offline") else NO_TRACE)
        return found
    file = data.get(LOW_FLOW_FILE) or {}
    if not file.get("gages"):
        return found
    side_channel = trace["river"]["side_channel"]
    if side_channel:
        found["site_sqmi"] = None      # what was measured is the channel's own few square miles, not the river's
    springs = _springs(trace, file)
    choices = _gages_on_river(trace, file, found["site_sqmi"], springs)
    found["passed_over"] = [{"name": c["row"]["name"], "id": c["row"]["id"], "why": _said(c["why_not"]), "said": _not_used(c["row"], c["why_not"])}
                            for c in choices if c["why_not"]]
    value = _from_gages(choices, springs, found["site_sqmi"])
    if value:
        used = {value["gage"]["id"], (value["between"] or {}).get("id")}
        return {**found, **value, "passed_over": [gage for gage in found["passed_over"] if gage["id"] not in used]}
    found["dam"] = _dam_upstream(trace, file)
    found["unmatched"] = _unmatched(trace, data)
    estimate = found["streamstats"] or {}
    if found["unmatched"]:
        estimate = {"reason": f"The {found['unmatched']['name']} gage, which is at this point, could not be matched to this stream, so no estimate is given"}
    elif side_channel:
        estimate = {"reason": SIDE_CHANNEL}   # an estimate would be for the channel
    if estimate.get("status") == "ok" and not found["dam"]:
        return {**found, **_from_streamstats(estimate)}
    return {**found, **_no_value(choices, found["dam"], estimate)}


def needs_estimate(request, data, live):
    """
    What the page has to ask StreamStats for (up to 2 minutes), or None:
      "low flow"  no gage on the river can stand for the site
      "land"      one can, if the rough estimate of the land that drains to the
                  site is right, and StreamStats measures that
    The page calls this after the river trace, with the gages, their low flows,
    the dams and the river names (js/survey.js).
    """
    from analysis.query import step1_request, step3_trace
    req = step1_request(request)
    trace = step3_trace(req, data, live)
    if not trace["available"] or trace["river"]["side_channel"]:
        return None
    low = at_site(req, trace, data, {**(live or {}), "streamstats": None})
    if low["unmatched"]:
        return None
    if low["cfs"] is None:
        return "low flow"
    if _at_site(low["gage"]) or low["gage"]["spring"]:   # the land is not compared
        return None
    bottom, top = live.get("reach_drainage_sqmi"), live.get("reach_top_sqmi")
    return "land" if bottom is not None and top is not None and bottom > EVEN_REACH * top else None


# ---- A gage's own low flow ------------------------------------------------------------------

def gage_record(data, gage_id):
    """A gage's entry in gage_low_flow.json, or None (it has under 10 complete years of record)."""
    return ((data.get(LOW_FLOW_FILE) or {}).get("gages") or {}).get(str(gage_id).replace("USGS-", ""))


def period_words(record):
    """ "April 2015 to March 2026", the first and last month of the record used. """
    return " to ".join(f"{MONTHS[int(record[k][5:7]) - 1]} {record[k][:4]}" for k in ("begin", "end"))


def record_words(record, table=False):
    """
    The length and months of the record used: "58 years of record, April 1968 to March 2026", or for a table "April 1968
    to March 2026, 58 years". Only years with a value on every day count, so a record with gaps reads "11 complete years
    between April 1963 and March 2026" in both.
    """
    only = "only " if record["short_record"] and not table else ""
    years, period = record["years"], period_words(record)
    if int(record["end"][:4]) - int(record["begin"][:4]) > years:
        return f"{only}{years} complete years between {period.replace(' to ', ' and ')}"
    return f"{period}, {years} years" if table else f"{only}{years} years of record, {period}"


def large_dams(trace):
    """The trace's dams big enough to change a river's low flow, nearest first."""
    return sorted((r for r in trace["rows"] if r["layer"] == "dam" and (r["props"].get("max_storage_acft") or 0) >= LARGE_DAM_ACRE_FEET),
                  key=lambda r: r["river_mi"])


def _mile(row):
    """Where a row of the trace is, in river miles from the site: below zero upstream."""
    return -row["river_mi"] if row["where"] == "Upstream" else row["river_mi"]


def _springs(trace, file):
    """The big springs that join this river on the traced line, from the top down: {id, name, mile, q7_10_cfs, closed}."""
    found = []
    for spring in trace.get("springs") or []:
        record = spring_record(file, spring["id"])
        if record:
            found.append({**spring, "q7_10_cfs": record["q7_10_cfs"],
                          "closed": None if (file["gages"].get(spring["id"].replace("USGS-", ""))) else int(record["end"][:4])})
    return found


def _gages_on_river(trace, file, site_sqmi, springs):
    """
    Every gage on the site's own river, nearest first, as {row, record, mile,
    sqmi, dams, parted, ratio, why_not}: why_not says why it can't stand for the
    site alone, or is None; parted: a large dam is between the two.
    """
    dams = large_dams(trace)
    rows = [r for r in trace["rows"] if r["layer"] == "gage" and r.get("same_river")] + (trace.get("closed_gages") or [])
    choices = []
    for row in sorted(rows, key=lambda r: r["river_mi"]):
        record = row.get("record") or file["gages"].get(row["id"].replace("USGS-", ""))
        regulated = (file.get("regulated_rivers") or {}).get((record or {}).get("regulated_by"))
        its_sqmi = (record or {}).get("drainage_sqmi") or row["props"].get("drainage_sqmi")
        # At the point, and for a spring, the land is not compared; known by its name alone, the gage's land is not the channel's.
        compared = not (_at_site(row) or row["spring"] or row.get("by_name"))
        ratio = site_sqmi / its_sqmi if site_sqmi and its_sqmi and compared else None
        dam = next((d for d in dams if d["where"] == row["where"] and d["river_mi"] < row["river_mi"]), None)
        spring = None if regulated or _at_site(row) else next((s for s in springs if 0 <= s["mile"] < _mile(row)), None)
        choices.append({"row": row, "record": record, "mile": _mile(row), "sqmi": its_sqmi if compared else None, "dams": regulated["dams"] if regulated else None, "dams_from": (regulated or {}).get("begins"),
                        "parted": dam is not None, "ratio": ratio, "why_not": _why_not(row, record, regulated, ratio, dam, spring)})
    return choices


def _at_site(row):
    """True for a gage at the place on the river nearest to the site, even when the site itself stands back from the river."""
    return row["at_point"] or row["river_mi"] < AT_POINT_MILES


def _why_not(row, record, regulated, ratio, dam, spring):
    """Why a gage's low flow can't stand for the site (one of the sentences above, for _said); None when it can."""
    if not record:
        return SHORT_RECORD
    if dam:
        return f"a large dam, {dam['name']}, is between {{gage}} and this point"
    if _at_site(row):
        return None
    if row["spring"]:
        return None if row["where"] == "Upstream" else SPRING_BELOW
    if spring:
        return SPRING_BETWEEN % spring["name"]
    if ratio is None:
        return None if regulated or row["river_mi"] <= NO_AREA_MILES else NO_AREA
    if ratio > AREA_RATIO[1]:
        return SMALL_SHARE
    if ratio < AREA_RATIO[0]:
        return MUCH_LARGER
    return None


def _said(why, gage="the gage"):
    """A reason with the gage named in it, its first letter a capital and without its period."""
    return capital(why.replace("{gage}", gage))


def _not_used(row, why):
    """The reason as a finished sentence for page one: "The gage here has under 10 years of record, so its low flow is not used."."""
    where = f"{miles(row['river_mi']).replace(' mile', ' river mile')} {row['where'].lower()}"
    said = _said(why, "the gage here" if row["at_point"] else f"the {row['town']} gage, {where},")
    if why == NO_AREA:
        return f"{said}."
    whose = "its" if why.startswith("{gage}") else "that gage's"
    return f"{said}, so {whose} low flow is not used."


def _gage_facts(choice, choices):
    """The gage of a choice, as at_site() returns it."""
    row, record = choice["row"], choice["record"]
    return {**{k: row[k] for k in ("name", "id", "where", "town", "at_point", "spring")}, "river_mi": round(row["river_mi"], 1),
            **{k: record[k] for k in ("q7_10_cfs", "p5_cfs", "p10_cfs", "begin", "end", "years", "zero_flow_years", "short_record")},
            "drainage_sqmi": record.get("drainage_sqmi") or row["props"].get("drainage_sqmi"), "usgs": record.get("usgs") or [],
            "closed": row.get("closed"), "dams": choice["dams"], "dams_from": choice["dams_from"], "ratio": choice["ratio"], "nearest": choice is choices[0]}


# ---- Carrying a gage's low flow to the site ------------------------------------------------------

def _from_gages(choices, springs, site_sqmi):
    """
    The low flow at the site from the gages on its river, or None when none of them can stand for it: as it is at the
    nearest gage, between two gages, or scaled from one.
    """
    nearest = next((c for c in choices if not c["why_not"]), None)
    as_it_is = nearest and _as_it_is(nearest, springs)
    ends = None if as_it_is else _gages_on_both_sides(choices, site_sqmi)
    value = ends and _between(*ends, springs, site_sqmi)
    if value:
        used, second = sorted(ends, key=lambda c: c["row"]["river_mi"])
        return {**_told(used, choices, value), "between": _gage_facts(second, choices), "other": None, "longer": None,
                "source": f"{_record_of(used)}, and {_record_of(second)}, worked out between the two by drainage area{_springs_said(value)}",
                "date": max(used["record"]["end"], second["record"]["end"])}
    if not nearest:
        return None
    value = _carried(nearest, springs)
    told, other = _told(nearest, choices, value), _other(nearest, value["cfs"], choices, springs)
    if other and told["longer"] and told["longer"]["town"] == other["town"]:
        told["longer"] = None      # named already, with the value it gives here
    how = ", scaled by drainage area" if nearest["ratio"] and not as_it_is else ""
    return {**told, "status": "at_point" if as_it_is else "scaled", "between": None, "other": other,
            "source": f"{_record_of(nearest)}{how}{_springs_said(value)}", "date": nearest["record"]["end"]}


def _told(used, choices, value):
    """The parts of the answer that are the same however the gage was used. value: {cfs, springs}."""
    longer = None
    if used["record"]["short_record"]:
        other = next((c for c in choices if c is not used and not c["why_not"] and not c["record"]["short_record"]), None)
        longer = other and {"town": other["row"]["town"], "years": other["record"]["years"], "q7_10_cfs": other["record"]["q7_10_cfs"]}
    return {"status": "scaled", "gage": _gage_facts(used, choices), "longer": longer, "reason": "", **value}


def _record_of(choice):
    """ "USGS daily flows at Niangua River at Windyville, MO (USGS-06923250), April 1992 to March 2026". """
    return f"USGS daily flows at {choice['row']['name']} ({choice['row']['id']}), {period_words(choice['record'])}"


def _springs_said(value):
    """ ", with all of the low flow of Bennett Spring", for the source; or nothing."""
    whole, left_out = ([s["name"] for s in value["springs"] if s["added"] is added] for added in (True, False))
    return (f", with all of the low flow of {listed(whole)}" if whole else "") + (f", without the low flow of {listed(left_out)}" if left_out else "")


def _as_it_is(choice, springs):
    """True when a gage's value needs no scaling: at the site, on a spring or below dams, or with nearly the same land and no big spring between."""
    if _at_site(choice["row"]) or choice["row"]["spring"] or choice["dams"]:
        return True
    return not _joining(springs, choice["mile"], 0) and (choice["ratio"] is None or SAME_AREA[0] <= choice["ratio"] <= SAME_AREA[1])


def _joining(springs, above, below):
    """The springs that join the river between two places on it, given in river miles."""
    return [s for s in springs if above <= s["mile"] < below]


def _flow_of(springs):
    """The low flow of these springs together."""
    return sum(s["q7_10_cfs"] for s in springs)


def _taken_out(springs, above, smallest):
    """
    The springs that join above both the site and the gages compared, whose water is set aside before the rest is scaled. None of
    them when the river there carries no more than they give: then some of their water is gone again, and it can't be told apart.
    """
    first = [s for s in springs if s["mile"] < above]
    return first if _flow_of(first) < smallest else []


def _counted(springs, added):
    """The springs as at_site() returns them."""
    return [{"id": s["id"], "name": s["name"], "q7_10_cfs": s["q7_10_cfs"], "closed": s["closed"], "added": added} for s in springs]


def _carried(choice, springs):
    """
    One gage's low flow carried to the site, as {cfs, springs}: its value without the big springs, times the site's land over the
    gage's, with the springs that join above the site added back.
    """
    flow = choice["record"]["q7_10_cfs"]
    if _as_it_is(choice, springs):
        return {"cfs": flow, "springs": []}
    first = _taken_out(springs, min(choice["mile"], 0), flow)
    new = _joining(springs, choice["mile"], 0)
    return {"cfs": (flow - _flow_of(first)) * (choice["ratio"] or 1) + _flow_of(first) + _flow_of(new), "springs": _counted(first + new, True)}


def _gages_on_both_sides(choices, site_sqmi):
    """
    The nearest gages above and below the site that a value can be worked out between, as (upper, lower), or None: on a river
    no large dam controls, with less land at the upper one and more at the lower, and at least one of about the site's size.
    """
    usable = [c for c in choices if c["record"] and c["sqmi"] and not c["dams"] and not c["parted"] and not c["row"]["spring"]]
    upper, lower = (next((c for c in usable if c["row"]["where"] == where), None) for where in ("Upstream", "Downstream"))
    if not (site_sqmi and upper and lower and upper["sqmi"] < site_sqmi < lower["sqmi"]):
        return None
    alike = any(AREA_RATIO[0] <= c["ratio"] <= AREA_RATIO[1] for c in (upper, lower))
    return (upper, lower) if alike else None


def _between(upper, lower, springs, site_sqmi):
    """
    The low flow at a site between two gages, as {cfs, springs}: on the line between their two values, both on a log scale with
    the land each drains, as USGS's curves are (SIR 2013-5090, "Power Curve Equations"). Big springs are taken out first, and the
    ones above the site added back. None when the river carries less at the lower gage: water leaves it, and nothing says where.
    """
    high, low = upper["record"]["q7_10_cfs"], lower["record"]["q7_10_cfs"]
    joining = _joining(springs, upper["mile"], lower["mile"])
    first = _taken_out(springs, upper["mile"], min(high, low - _flow_of(joining)))
    start, end = high - _flow_of(first), low - _flow_of(first) - _flow_of(joining)
    if end < start or end <= 0:
        return None
    if start > 0:
        flow = start * (end / start) ** (log(site_sqmi / upper["sqmi"]) / log(lower["sqmi"] / upper["sqmi"]))
    else:   # a river that dries up at the upper gage has no place on a log scale
        flow = end * (site_sqmi - upper["sqmi"]) / (lower["sqmi"] - upper["sqmi"])
    above, below = [s for s in joining if s["mile"] < 0], [s for s in joining if s["mile"] >= 0]
    return {"cfs": flow + _flow_of(first) + _flow_of(above), "springs": _counted(first + above, True) + _counted(below, False)}


def _other(used, flow, choices, springs):
    """
    The next gage that could stand for the site, with the value it gives there, when that is more than DIFFER times higher or
    lower; else None. A gage that other dams control than the one used measures another kind of river.
    """
    if _at_site(used["row"]) or used["row"]["spring"]:
        return None
    for choice in choices:
        if choice is used or choice["why_not"] or choice["row"]["spring"] or choice["dams"] != used["dams"]:
            continue
        value = _carried(choice, springs)["cfs"]
        apart = max(value, flow) >= SMALLEST_TOLD and max(value, flow) > DIFFER * min(value, flow)
        return {**_gage_facts(choice, choices), "cfs": value} if apart else None
    return None


# ---- With no such gage ------------------------------------------------------------------------

def _unmatched(trace, data):
    """The gage at the point that could not be placed on its stream or off it (rivers.unmatched_gage), when it has a low flow; else None."""
    gage = trace.get("unmatched_gage")
    record = gage and gage_record(data, gage["id"])
    return {**gage, "q7_10_cfs": record["q7_10_cfs"]} if record else None


def _dam_upstream(trace, file):
    """
    The sentence, without its period, that names a large dam upstream of the
    site: one on the trace, or the dams known to control an upstream gage on
    this river even when they are beyond the trace. None when there is none.
    """
    for dam in large_dams(trace):
        if dam["river_mi"] <= AT_DAM_MILES:
            return f"{dam['name']} is at this point, and {NOT_FOR_DAMS}"
        if dam["where"] == "Upstream":
            return f"{dam['name']} is {miles(dam['river_mi']).replace(' mile', ' river mile')} upstream, and {NOT_FOR_DAMS}"
    for row in sorted((r for r in trace["rows"] if r["layer"] == "gage" and r.get("same_river") and r["where"] == "Upstream"),
                      key=lambda r: r["river_mi"]):
        river = (file["gages"].get(row["id"].replace("USGS-", "")) or {}).get("regulated_by")
        dams = ((file.get("regulated_rivers") or {}).get(river) or {}).get("dams")
        if dams:
            return f"{dams} {'are' if ',' in dams or 'reservoirs' in dams else 'is'} upstream, and {NOT_FOR_DAMS}"
    return None


def _from_streamstats(estimate):
    """The low flow when StreamStats has an estimate for the stream."""
    return {"status": "estimate", "cfs": estimate["q7_10_cfs"], "reason": "",
            # A basin in two regions has two equations: the larger error is given, and Appendix B2 lists both.
            "error_pct": max(r["standard_error_pct"] for r in estimate["regions"]), "outside_range": bool(estimate.get("outside_range")),
            "source": "USGS StreamStats estimate (regional equations, Scientific Investigations Report 2013-5090)"
                      + ("; outside the range the equation was made for, so its error is unknown" if estimate.get("outside_range") else ""),
            "date": str(estimate.get("time") or "")[:10] or None}


def _no_value(choices, dam, estimate):
    """Why there is no low flow at the site, with the nearest gage's own low flow when it has one."""
    with_record = next((c for c in choices if c["record"]), None)
    why = []
    if with_record:
        why.append(_said(with_record["why_not"]))
    elif choices:
        why.append(_said(choices[0]["why_not"]))
    last = dam or _streamstats_reason(estimate)
    reason = ", and ".join([*why, last[0].lower() + last[1:] if why and last.startswith("The ") else last]) + "."
    return {"status": "gage_only" if with_record else "short" if choices else "unknown",
            "gage": _gage_facts(with_record, choices) if with_record else None, "reason": reason}


def _streamstats_reason(estimate):
    """Why StreamStats gave no estimate, in plain words and without the period. The full reason is in Appendix B2."""
    reason = (estimate.get("reason") or "").strip()
    if not reason:
        return "USGS StreamStats, which estimates it, was not asked"
    if reason.startswith("USGS says not to use StreamStats"):
        return "USGS says not to use its StreamStats estimate here"
    return reason.rstrip(".")


# ---- Appendix B2 --------------------------------------------------------------------------------

def low_flow_table(low, req):
    """Everything behind the low flow, one fact a row, so that a reviewer can work it out again."""
    gage, estimate = low["gage"], low["streamstats"] or {}
    rows = []

    def add(item, value):
        """One row, left out when there is nothing to say."""
        if value not in (None, ""):
            rows.append({"item": item, "value": value})

    flow = (f"under 0.1 cfs (the equations stop there; worked out as {cfs_exact(low['cfs'])})" if low["status"] == "estimate" and low["cfs"] < 0.1 else
            f"{cfs_exact(low['cfs'])} cfs ({gallons(low['cfs'], 3)} gallons a day)" if low["cfs"] is not None else f"{NOT_AVAILABLE}. {low['reason']}")
    add("Low flow at this point (7-day, 10-year low flow, or 7Q10)", flow)
    if low["cfs"] is not None and req["cfs"]:
        add("This amount is, of that flow", share_of_tiny(req["cfs"]) if low["status"] == "estimate" and low["cfs"] < 0.1 else share(req["cfs"], low["cfs"]))
    add("How it was worked out", _how(low))
    for spring in low["springs"]:
        add(f"Low flow of {spring['name']}", f"{cfs_exact(spring['q7_10_cfs'])} cfs" + (f", from its gage's record, closed in {spring['closed']}" if spring["closed"] else ", from its own gage's record")
            + ("; it joins above this point, so all of it is counted and none of it is scaled" if spring["added"] else "; it joins below this point, so it is taken off the lower gage's value first"))
    if gage:
        add("Gage", f"{gage['name']} ({gage['id']}), " + ("at this point" if gage["at_point"] else _river_place(gage)) + _closed(gage))
        add("Low flow at that gage", f"{cfs_exact(gage['q7_10_cfs'])} cfs")
        add("Record used", f"{period_words(gage)}, {gage['years']} complete years (April to March)" + ("; a short record" if gage["short_record"] else ""))
        add("Years in which a whole week had no flow", f"{gage['zero_flow_years']} of {gage['years']}")
        add("Flow that 1 day in 20 is below, same years", f"{cfs_exact(gage['p5_cfs'])} cfs")
        add("Flow that 1 day in 10 is below, same years", f"{cfs_exact(gage['p10_cfs'])} cfs")
        add("Large dams upstream", gage["dams"] and f"{gage['dams']}; only the years since they were in use count")
        for item in gage["usgs"]:
            kind = {"gage record": "from the gage's record", "regression estimate": "from a regional equation, not the gage's flows"}.get(item["kind"], "method not stated")
            period = " to ".join(day_text(d) for d in item["period"].split(" to ")) if item.get("period") else "period not stated"
            add("Also published by USGS for that gage", f"{cfs_exact(item['q7_10_cfs'])} cfs, {kind}; {period}. {item['publication']}")
    second = low["between"]
    if second:
        add("Gage on the other side", f"{second['name']} ({second['id']}), {_river_place(second)}{_closed(second)}")
        add("Low flow at that second gage", f"{cfs_exact(second['q7_10_cfs'])} cfs, from {record_words(second, table=True)}")
        add("Land that drains to that second gage", f"{_square_miles(second['drainage_sqmi'])} square miles")
    if low["other"]:
        add(f"By the next gage, {low['other']['name']}", f"{cfs_exact(low['other']['cfs'])} cfs at this point, from {cfs_exact(low['other']['q7_10_cfs'])} cfs at the gage, "
            f"{_river_place(low['other'])}{_closed(low['other'])}, {record_words(low['other'], table=True)}. The two gages do not agree, so the low flow here is not well known")
    if low["longer"]:
        add("A gage on this river with a longer record", f"{low['longer']['town']}, {low['longer']['years']} years: {cfs_exact(low['longer']['q7_10_cfs'])} cfs")
    unused = "" if not gage or low["status"] != "at_point" else "; not used, because the gage is at this point" if gage["at_point"] else (
        "; not used, because a spring's water comes from underground" if gage["spring"] else "")
    add("Land that drains to this point", low["site_sqmi"] and f"{_square_miles(low['site_sqmi'])} square miles{unused}")
    if gage and gage["drainage_sqmi"]:
        add("Land that drains to that gage", f"{_square_miles(gage['drainage_sqmi'])} square miles"
            + (f"; this point has {number(gage['ratio'], 3)} times as much" if gage["ratio"] else ""))
    for other in low["passed_over"]:
        add(f"Not used: {other['name']}", f"{other['why']}.")
    if low["unmatched"]:
        add(f"Not used: {low['unmatched']['name']}", f"The gage is at this point but could not be matched to this stream. Its own low flow is {cfs_exact(low['unmatched']['q7_10_cfs'])} cfs.")
    _streamstats_rows(add, low, estimate)
    return table("low_flow", "The low flow at this point, and how it was worked out", [("item", "Item"), ("value", "Value")], rows, "")


def on_mississippi(gage):
    """
    True for a gage on the Mississippi whose value is used as it is for the Missouri River's dams. They shape its low flow at
    St. Louis, and nothing says they control it below the Ohio, where most of the water is not the Missouri's.
    """
    return bool(gage["dams"]) and gage["name"].startswith("Mississippi River")


def _river_place(gage):
    """ "12.2 river miles upstream": where a gage of at_site() is. """
    return f"{miles(gage['river_mi']).replace(' mile', ' river mile')} {gage['where'].lower()}"


def _closed(gage):
    """ "; closed in 1976", or nothing for a gage that works. """
    return f"; closed in {gage['closed']}" if gage["closed"] else ""


def share_of_tiny(amount):
    """The amount beside an estimate under 0.1 cfs, the smallest flow USGS built its equations with: only a bound is known."""
    if amount is None:
        return NOT_AVAILABLE
    return f"more than {share(amount, 0.1)}" if amount >= 0.1 else "not compared: both are under 0.1 cfs"


def _square_miles(area):
    """An area for a table: whole square miles from 100 up, 3 figures below."""
    return show(area) if area >= 100 else number(area, 3)


def _how(low):
    """The method in a sentence or two."""
    gage = low["gage"]
    if low["status"] == "estimate":
        return "USGS StreamStats: a regional equation filled in with measurements of the land that drains here. No gage on this stream can stand for the point."
    if low["between"]:
        return ("From the daily records of the gages on either side, by drainage area: on the line between their two low flows, with flow and land both on a log scale. "
                f"Tested at 40 Missouri gages, half the values worked out this way were off by more than {AREA_ERROR}.")
    if low["status"] == "scaled" and gage["ratio"]:
        return ("From the gage's daily record, then multiplied by the land that drains here over the land that drains to the gage. "
                f"Tested at 40 Missouri gages, half the values worked out this way were off by more than {AREA_ERROR}.")
    if low["status"] == "scaled":
        return "From the gage's daily record. The gage is within a mile, so only the spring between the two is added."
    if low["status"] == "at_point":
        why = ("large dams control this river's low flow" if gage["dams"] and not on_mississippi(gage) else "the gage is at this point" if gage["at_point"] else
               "low flow on the Mississippi is not scaled by drainage area here" if gage["dams"] and gage["river_mi"] > 1 else
               "the gage measures the spring that this stream runs from, and a spring's water comes from underground, not from the land above it" if gage["spring"] else
               "nearly the same land drains to both" if gage["ratio"] else "the gage is within a mile")
        return f"From the gage's daily record, used as it is: {why}."
    return None


def _written_out(region):
    """
    USGS's equation as people write one, with each input's name in place of its code:
    "2.197*(DRNAREA)^1.244*e#^(STREAM_VARG*(-10.807))" is "2.197 x (Drainage Area)^1.244 x e^(Streamflow Variability Index x (-10.807))".
    """
    text = region["equation"].replace("e#^", "e^").replace("*", " x ")
    for code in sorted((i["code"] for i in region["inputs"]), key=len, reverse=True):
        text = text.replace(code, next(i["name"] for i in region["inputs"] if i["code"] == code))
    return text


def _streamstats_rows(add, low, estimate):
    """What StreamStats answered, when it was asked: the value, each region's equation and its inputs, the point and the reason."""
    if not estimate:
        return
    asked = f"asked {day_text(estimate['time'])}" if estimate.get("time") else "asked when the survey ran"
    if estimate.get("status") != "ok":
        add("USGS StreamStats", f"no estimate, {asked}. {estimate.get('reason') or ''}".strip())
        return
    name = "USGS StreamStats estimate, as if there were no dam upstream" if low["dam"] else "USGS StreamStats estimate"
    add(name, f"{cfs_exact(estimate['q7_10_cfs'])} cfs, {asked}" + ("; outside the range the equation was made for" if estimate.get("outside_range") else ""))
    add("Basin StreamStats drew", estimate.get("drainage_sqmi") and f"{_square_miles(estimate['drainage_sqmi'])} square miles")
    for region in estimate.get("regions") or []:
        inputs = listed(f"{i['name']} {number(i['value'], 3)}{' ' + i['unit'] if i['unit'] and i['unit'] != 'dimensionless' else ''} (made for {i['min']:,g} to {i['max']:,g})"
                        for i in region["inputs"])
        inside = all(i["in_range"] for i in region["inputs"])
        off = f"typically off by about {region['standard_error_pct']:g}%" if inside else "error unknown"
        add(f"Equation for region {region['number']}, {region['name']}",
            f"{number(region['q7_10_cfs'], 3)} cfs, {off}; {show(region['share_pct'])}% of the basin. "
            + (f"7Q10 = {_written_out(region)}. " if region.get("equation") else "") + f"{inputs}.")
        add("USGS's note on that value", region.get("disclaimer"))
    point = estimate.get("point")
    if point:
        add("Point on the stream it was worked out for", f"{point['lat']:.5f}, {point['lon']:.5f}, {show(estimate.get('moved_ft'))} feet from this point".replace("-", "\u2212"))
