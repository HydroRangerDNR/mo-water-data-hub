"""
The big springs whose low flow USGS measured, and the closed gages needed
beside them.

A big spring adds a step to its river: Greer Spring more than doubles the
Eleven Point River in one place. Its water comes from underground, so the land
that drains to a point says nothing of it, and a gage's low flow can't be
scaled by land past the place where a spring's water joins. low_flow.py takes
these springs' flows out before it scales, and adds them back below the spring.

SPRINGS holds every Missouri spring with a 7-day, 10-year low flow in USGS's
low-flow report (Southard, 2013, SIR 2013-5090, table 11). Three still have a
gage: their low flow is the one in gage_low_flow.json, rebuilt every month. The
gages on the other three closed years ago, so their low flows stand here. They
were worked out on Jan 1, 2027 from USGS's daily flows by the same code
(pipeline/sources/gage_low_flow.py) and equal the report's own.

"joins" is where the spring's branch meets the river: the start of the first
stream reach below the spring that lies on the river's main stem, from the USGS
stream network service (NLDI), asked on Jan 1, 2027.
"""

from analysis.query import GAGE_NEAR_RIVER_MILES
from analysis.trace import river_miles_from_site

JOIN_MILES = 0.1       # a traced river passes this close to the place where a spring's water joins it

SPRINGS = {
    "USGS-06923500": {"name": "Bennett Spring", "river": "Niangua River", "joins": (37.73424, -92.86103)},
    "USGS-07071000": {"name": "Greer Spring", "river": "Eleven Point River", "joins": (36.79836, -91.33865)},
    "USGS-07067500": {"name": "Big Spring", "river": "Current River", "joins": (36.94797, -90.98898)},
    "USGS-07010500": {"name": "Maramec Spring", "river": "Meramec River", "joins": (37.96182, -91.53380),
                      "closed": {"q7_10_cfs": 60.6, "begin": "1922-04-01", "end": "1986-03-31", "years": 27, "short_record": False}},
    "USGS-07065500": {"name": "Alley Spring", "river": "Jacks Fork", "joins": (37.15024, -91.43705),
                      "closed": {"q7_10_cfs": 58.7, "begin": "1929-04-01", "end": "1979-03-31", "years": 23, "short_record": False}},
    "USGS-07065000": {"name": "Round Spring", "river": "Current River", "joins": (37.28039, -91.40442),
                      "closed": {"q7_10_cfs": 12.6, "begin": "1929-04-01", "end": "1979-03-31", "years": 23, "short_record": False}},
}

# A closed gage is used only where the river has no working gage above one of these springs. Without this one, nothing
# but the river below the spring could stand for the Eleven Point River above Greer Spring: scaled by land, the gage at
# Bardley gives more than 20 times what was measured here (USGS's report, table 13: 91 cfs against 4.28).
CLOSED_GAGES = {
    "USGS-07070500": {
        "name": "Eleven Point River near Thomasville, MO", "at": (36.78478, -91.49208), "closed": 1976,
        "record": {"drainage_sqmi": 361.0, "q7_10_cfs": 4.28, "p5_cfs": 6.3, "p10_cfs": 7.5, "begin": "1951-04-01", "end": "1976-03-31",
                   "years": 25, "zero_flow_years": 0, "short_record": False, "regulated_by": None,
                   "usgs": [{"q7_10_cfs": 4.28, "kind": "gage record", "period": None,
                             "publication": "USGS Scientific Investigations Report 2013-5090, table 11"}]},
    },
}


def springs_joining(river, req, past):
    """
    The springs of SPRINGS whose water joins the site's own river on the traced line, from the top down, as
    [{"id", "name", "mile"}]: mile is river miles from the site, below zero upstream. past(mile): True where the traced
    line has run into a bigger river.
    """
    found = []
    for site_id, spring in SPRINGS.items():
        mile, away = river_miles_from_site(river, req["lat"], req["lon"], *spring["joins"])
        if away <= JOIN_MILES and not past(mile):
            found.append({"id": site_id, "name": spring["name"], "mile": mile})
    return sorted(found, key=lambda spring: spring["mile"])


def closed_gages_on(river, req, past):
    """The gages of CLOSED_GAGES on the site's own river within the trace distance, as [(id, gage, mile)]."""
    found = []
    for site_id, gage in CLOSED_GAGES.items():
        mile, away = river_miles_from_site(river, req["lat"], req["lon"], *gage["at"])
        if away <= GAGE_NEAR_RIVER_MILES and abs(mile) <= req["trace_mi"] and not past(mile):
            found.append((site_id, gage, mile))
    return found


def spring_record(file, site_id):
    """A spring's low flow with its years: from gage_low_flow.json (file) when its gage still works, else the one kept here; or None."""
    return ((file or {}).get("gages") or {}).get(site_id.replace("USGS-", "")) or SPRINGS[site_id].get("closed")
