"""
Which river the site is on, and which streamgages measure it.

The river trace follows the water downstream, so from a small creek it soon
runs down a big river, and the gages it lists there measure that river, not
the creek. A gage counts as on the site's river only when
  a. it is in the site's own upstream list (its water passes the site), or
  b. it is downstream, and the site's stream reach is on the gage's own
     upstream main stem (asked of the trace service when the survey runs,
     js/survey.js; the answers arrive as live["same_river"]).
Every comparison with the amount uses only gages that passed. The others are
listed in Appendix B with the reason they are not used.

The same goes for the power plants and dams the trace passes: they are on the
site's river only above the place where it runs into a bigger one (joins_below;
the page asks the trace service for those places, live["river_joins"]).

The trace service leaves a few active gages out of its lists (the Mississippi
River at New Madrid is one), and some days a list does not load at all. So
gages in the hub's own file that stand beside the traced line and carry the
site's river's name are used as well (unlisted_gages, same_name).

It leaves out every gage on a spring, because its lists hold surface water sites
only: Bennett Spring, Greer Spring and Big Spring, each a river's worth of water
where the land alone would give almost none. Such a gage is on the stream that
runs from the spring: one with the spring's name, or one with no name whose
traced line passes the gage (near_enough). An active gage at the point that none
of these rules can place is named, and no estimate is given in its stead
(unmatched_gage).

The trace service can put a point on a side channel of its river: the river's own
main stem does not pass the point then, but the river that the channel runs into
is the one the NOAA model names at the point, so it is the same river
(without_side_channel). A gage at the point that carries that name is used even
when no question about it got an answer (gage_at_point). A slough with no name,
or its own, stays a separate stream: little of the river's water may be in it.

And the trace service can put a point on a stream miles away, where the land it
stands on drains to. Then the report says how far that stream is (far_from) and
names the gages near the point that measure another river (gages_off_the_trace).
"""

import re

from analysis.geo import distance_miles, line_length_miles, locate_on_line, median
from analysis.query import GAGE_NEAR_RIVER_MILES, features, point_of
from analysis.trace import chain_of, river_miles_from_site
from analysis.words import the_stream

AT_POINT_MILES = 0.1        # a gage this close along the river is at the point
NAMED_RIVER_MILES = 0.25    # a named river line this close to the point is the point's river
NAMED_RIVER_SQMI = 20       # ...unless less land than this drains to the point: the file holds larger rivers only
# The trace and the named river lines are drawn from the same USGS maps: on the same river they run within about
# 0.03 mile of each other, so a traced reach is that river when the middle of its points' distances is under this.
ON_LINE_MILES = 0.05
POINTS_CHECKED = 6          # how many points of a reach are measured for that
JOIN_NAME_MILES = 2         # a river met downstream is named by its first miles: farther down it can change its name
# A point farther than this from its stream's line is not beside it, and the report says how far it is. The lines of
# the two biggest rivers run down the middle of up to a mile of water, so a point on their bank can be farther.
BESIDE_RIVER_MILES = 0.5
WIDE_RIVERS, BESIDE_WIDE_RIVER_MILES = ("Mississippi River", "Missouri River"), 1.0
UNNAMED = "unnamed stream"
# Words that end a stream's name in the NOAA model; other reach names are nearby places.
STREAM_WORDS = ("river", "creek", "branch", "fork", "run", "slough", "ditch", "bayou")
# USGS gage names: where the river's name stops, and short forms.
PLACE_WORDS = {"at", "near", "nr", "above", "ab", "below", "bl", "blw", "abv"}
SHORT_FORMS = {"R": "River", "R.": "River", "C": "Creek", "CR": "Creek", "CK": "Creek", "FK": "Fork"}
SHORT_PLACE_WORDS = {"nr": "near", "ab": "above", "abv": "above", "bl": "below", "blw": "below"}
SPRING_RUN_WORDS = ("branch", "creek", "run", "river")   # "Bennett Spring Branch" is the stream that runs from Bennett Spring


def river_of_gage(name):
    """The river in a gage's name: "Missouri River at Kansas City, MO" gives "Missouri River"."""
    words = []
    for word in str(name).replace(",", " ,").split():
        if word.lower() in PLACE_WORDS or word == ",":
            break
        # Older names are all in capitals ("BIG R NR DE SOTO").
        words.append(SHORT_FORMS.get(word.upper(), word.title() if str(name).isupper() else word))
    return " ".join(words) or str(name)


def place_of_gage(name):
    """
    How a gage's name places it, as (word, place): "Little Osage River at Horton, MO" gives ("at", "Horton"), and "Huzzah
    Creek near Steelville, MO" ("near", "Steelville"). The word is None when the name has none.
    """
    words = [SHORT_PLACE_WORDS.get(word.lower(), word) for word in str(name).split(",")[0].split()]
    for i, word in enumerate(words):
        if word.lower() in PLACE_WORDS and i + 1 < len(words):
            return word.lower(), " ".join(words[i + 1:])
    return None, str(name)


def town_of_gage(name):
    """The place in a gage's name: "Little Osage River at Horton, MO" gives "Horton"."""
    return place_of_gage(name)[1]


def spring_of_gage(name):
    """The spring that a gage measures ("Greer Spring at Greer, MO" gives "Greer Spring"), or None for a gage on a river."""
    river = river_of_gage(name)
    return river if river.split()[-1].casefold() in ("spring", "springs") else None


# ---- Where the site's river runs into a bigger one ---------------------------------------

def joins_below(river, nldi, live, lines, lat, lon):
    """
    The places where the water from the site runs into a bigger river, nearest
    first, as [{"river_mi", "river": its name or None}], and whether all of them
    are known. live["river_joins"] holds the first reach of each bigger river.
    lines: the named river lines near the trace (named_lines).
    """
    answer = (live or {}).get("river_joins") or {}
    chain = chain_of(nldi.get("dm_flowlines"), nldi.get("comid"))
    at = {str(comid) for comid in answer.get("at") or []}
    starts = [i for i, (reach, _) in enumerate(chain) if reach in at]
    joins = []
    for start, end in zip(starts, starts[1:] + [len(chain)]):
        lon0, lat0 = chain[start][1][0][:2]
        miles, _ = river_miles_from_site(river, lat, lon, lat0, lon0)
        stretch = [points for _, points in chain[start:end]]
        joins.append({"river_mi": max(0.0, miles),
                      "river": _river_of_stretch(_first_miles(stretch, JOIN_NAME_MILES), lines) or _river_of_stretch(stretch, lines)})
    return joins, bool(answer.get("all"))


def _first_miles(reaches, miles):
    """The first of these reaches, down to the one that completes so many miles."""
    length, first = 0.0, []
    for points in reaches:
        first.append(points)
        length += line_length_miles(points)
        if length >= miles:
            break
    return first


def _river_of_stretch(reaches, lines):
    """The named river at least half the length of these reaches lies on, or None (a creek's last reach can touch the next river)."""
    lengths = {}
    for points in reaches:
        name = river_under(points, lines)
        lengths[name] = lengths.get(name, 0) + line_length_miles(points)
    name = max((n for n in lengths if n), key=lengths.get, default=None)
    return name if name and lengths[name] >= sum(lengths.values()) / 2 else None


def rivers_on_trace(name, joins, gages):
    """The names of the rivers the trace follows: the site's own (name), the ones it runs into and its gages', in that order."""
    return [n for n in dict.fromkeys([name, *(j["river"] for j in joins), *(g["river"] for g in gages)]) if n]


def joins_shown(trace):
    """The places the report names where this river runs into a bigger one: the named ones, else the first."""
    joins = trace.get("joins") or []
    named = [j for i, j in enumerate(joins) if j["river"] and j["river"] not in {k["river"] for k in joins[:i]}]
    return named or joins[:1]


def _past(joins, row):
    """The joins a row of the trace lies past (none for a row upstream)."""
    return [] if row["where"] == "Upstream" else [j for j in joins if j["river_mi"] <= row["river_mi"]]


def _whole_river(name):
    """A river's name without the word for a part of it: "Upper Castor River" is the "castor river"."""
    return re.sub(r"^(upper|lower)\s+", "", str(name or "").strip().casefold())


def gage_at_point(rows, nldi):
    """
    The gage row at the point whose name gives the river the NOAA model names there, or None. It measures the site's
    river whatever its own main stem passes: beside the point, that only means the trace took a side channel.
    """
    here = _whole_river(nldi.get("reach_name"))
    return next((r for r in rows if r["layer"] == "gage" and r["river_mi"] < AT_POINT_MILES and r["dist_mi"] < BESIDE_RIVER_MILES
                 and here and _whole_river(river_of_gage(r["name"])) == here), None)


def without_side_channel(joins, *names):
    """
    The places where the point's stream runs into another river, and whether the point is on a side channel. names: what
    the point's own reach is called. Two channels round an island are one river: running back into it is no join.
    """
    own = {_whole_river(name) for name in names if name}
    real = [j for j in joins if j["river"] is None or _whole_river(j["river"]) not in own]
    return real, len(real) < len(joins)


def mark_gages(rows, nldi, live, joins=(), all_joins=False, side_channel=False):
    """
    Complete each gage row of the trace: "river" and "town" (from its name),
    "at_point", and "same_river": True, False, or None when it could not be
    checked (a gage that could not be checked is not used). side_channel: the
    point is on one, so a gage whose main stem misses it is still on its river,
    down to the next join.
    """
    upstream = {f.get("properties", {}).get("identifier") for f in (nldi.get("um_sites") or {}).get("features", [])}
    answers = (live or {}).get("same_river") or {}
    beside = gage_at_point(rows, nldi)
    another_river = False
    for row in sorted((r for r in rows if r["layer"] == "gage"), key=lambda r: r["river_mi"]):
        name_gage(row)
        if row["id"] in upstream or row is beside:
            row["same_river"] = True
            # Known by its name alone: the trace service put the point on a side channel, so the land it measured there is the channel's.
            row["by_name"] = row["id"] not in upstream and answers.get(row["id"]) is not True
            continue
        answer = answers.get(row["id"])
        if answer is False and side_channel and not _past(joins, row):
            answer = True
        if answer is None and (all_joins or _past(joins, row)):
            answer = not _past(joins, row)
        # Past the first gage on another river, every gage farther down is on another river too.
        row["same_river"] = False if another_river else answer
        another_river = another_river or row["same_river"] is False


def name_gage(row):
    """
    Add to a gage row its river and town (from its name), whether it measures a spring, and whether it is at the point.
    River miles are counted from the place on the line nearest to the point, so a gage can be at mile 0 and still miles
    from the point.
    """
    river = river_of_gage(row["name"])
    row.update(river=river, town=town_of_gage(row["name"]), spring=spring_of_gage(row["name"]) is not None,
               at_point=row["river_mi"] < AT_POINT_MILES and not far_from(river, row["dist_mi"]))


def closed_gage_row(req, site_id, gage, mile):
    """A closed gage (analysis/springs.py) as a gage row of the trace; "closed" is its last year, and "record" its low flow."""
    lat, lon = gage["at"]
    row = {"layer": "gage", "name": gage["name"], "id": site_id, "where": "Upstream" if mile < 0 else "Downstream", "river_mi": abs(mile),
           "dist_mi": distance_miles(req["lat"], req["lon"], lat, lon), "same_river": True, "closed": gage["closed"], "record": gage["record"], "props": {}}
    name_gage(row)
    return row


def water_source(plant, names):
    """Which of these rivers a power plant's record names as its water source ("Missouri River; Well"), or None."""
    said = {part.strip().casefold() for part in re.split(r"[;,/]", plant.get("cooling_water_source") or "")}
    return next((name for name in names if name.casefold() in said), None)


def mark_features(rows, joins, all_joins, name=None):
    """
    Complete each dam and power plant row of the trace: "on_river", True when
    it is on the site's own river, False when it is past the place where that
    river runs into a bigger one, None when that is not known; and "river", the
    bigger river's name (None when it is not known, or not needed). A plant
    whose record names its river is on that one, wherever the line passes it: near
    the place where two rivers meet, the line can pass a plant too early.
    name: the site's own river, when it has a name.
    """
    gages = sorted((r for r in rows if r["layer"] == "gage"), key=lambda r: r["river_mi"])
    own_to = max((g["river_mi"] for g in gages if g["same_river"] and g["where"] == "Downstream"), default=0)
    others = [g for g in gages if g["same_river"] is False]
    for row in rows:
        if row["layer"] == "gage":
            continue
        past = _past(joins, row)
        beyond = [g for g in others if row["where"] == "Downstream" and g["river_mi"] <= row["river_mi"]]
        row.update(on_river=None, river=None)
        source = water_source(row["props"], rivers_on_trace(name, joins, gages)) if row["layer"] == "plant" else None
        if source:
            row.update(on_river=source == name, river=None if source == name else source)
        elif row["where"] == "Upstream" or row["river_mi"] <= own_to:
            row["on_river"] = True
        elif past or beyond:
            names = [p["river"] for p in (past, beyond) for p in p[-1:] if p["river"]]
            row.update(on_river=False, river=names[0] if names else None)
        elif all_joins:
            row["on_river"] = True


# ---- Gages the trace service does not list ------------------------------------------------

def unlisted_gages(river, nldi, data):
    """
    The active gages (features) within a mile of the traced line that the trace
    service's lists do not name. Most are on other streams nearby: same_name
    picks the ones on the site's own river.
    """
    listed = {site.get("properties", {}).get("identifier")
              for key in ("um_sites", "dm_sites") for site in (nldi.get(key) or {}).get("features", [])}
    found, box = [], box_of(river["coords"])
    for gage in features(data, "streamgages.geojson"):
        if not gage["properties"].get("active") or gage["properties"]["id"] in listed:
            continue
        lat, lon = point_of(gage)
        # A quick skip (0.02 degree is more than a mile), then the distance itself.
        if in_box(lat, lon, box, 0.02) and locate_on_line(lat, lon, river["coords"])[1] <= GAGE_NEAR_RIVER_MILES:
            found.append(gage)
    return found


def same_name(gage_name, river_name):
    """
    True when a gage's name gives this river ("Mississippi River at New Madrid, MO" and "Mississippi River"), or the
    spring that it runs from ("Bennett Spring at Bennett Springs, MO" and "Bennett Spring Branch").
    """
    if not river_name:
        return False
    gage, river = (name.casefold().replace("springs", "spring") for name in (river_of_gage(gage_name), river_name))
    return gage == river or bool(spring_of_gage(gage_name)) and river in {f"{gage} {word}" for word in SPRING_RUN_WORDS}


def near_enough(gage_name, river_name):
    """
    How close to the traced line (miles) a gage that the trace service does not list must stand to be on the site's river,
    or None when its name says it is not. river_name: the site's river, or None. A stream with no name that runs past a
    spring's gage is that spring's.
    """
    if same_name(gage_name, river_name):
        return GAGE_NEAR_RIVER_MILES
    return ON_LINE_MILES if not river_name and spring_of_gage(gage_name) else None


def spring_it_runs_from(rows, joins):
    """
    For a stream with no name: which of these unlisted spring gages are on it (not past the place where it runs into
    another river), and the name of the spring at or above the point, which is then the stream's; or None.
    """
    own = [row for row in rows if not _past(joins, row)]
    return own, next((row["river"] for row in own if row["at_point"] or row["where"] == "Upstream"), None)


def unmatched_gage(req, rows, data, away_mi, name):
    """
    The active gage that stands at the point but could not be placed on the point's stream or off it, as {"name", "id"},
    or None. None too when that stream is far from the point (name, away_mi: far_from): the gage is then on another one.
    """
    placed = {row["id"] for row in rows if row["layer"] == "gage" and row["same_river"] is not None}
    if far_from(name, away_mi):
        return None
    near = [(distance_miles(req["lat"], req["lon"], *point_of(gage)), gage["properties"]) for gage in features(data, "streamgages.geojson")
            if gage["properties"].get("active") and gage["properties"]["id"] not in placed]
    away, props = min(near, key=lambda pair: pair[0], default=(None, None))
    return {"name": props["name"].split(",")[0], "id": props["id"]} if props and away < AT_POINT_MILES else None


def gages_off_the_trace(near, trace):
    """
    The active gages in the search circle that the traced line does not pass, nearest first, as
    [{"name", "dist_mi", "other_river"}]. other_river: True when the point's river has a name (a gage that carries the
    same one is left out), False when it has none, so nothing says which stream the gage is on.
    """
    on_line = {r["id"] for r in trace.get("rows", []) if r["layer"] == "gage"}
    name = trace.get("river_name")
    found = []
    for away, gage in near["gages"]:
        props = gage["properties"]
        if props.get("active") and props["id"] not in on_line and not same_name(props["name"], name):
            found.append({"name": props["name"].split(",")[0].replace(" nr ", " near "), "dist_mi": away, "other_river": bool(name)})
    return found


# ---- How far the point is from its stream --------------------------------------------------

def far_from(name, away_mi):
    """True when the point stands well away from the line of the stream the trace gave it (name: that stream's, or None)."""
    return away_mi > (BESIDE_WIDE_RIVER_MILES if name in WIDE_RIVERS else BESIDE_RIVER_MILES)


# ---- The river's name ------------------------------------------------------------------------

def box_of(points):
    """The box around some [lon, lat] points: (west, south, east, north)."""
    lons, lats = [p[0] for p in points], [p[1] for p in points]
    return min(lons), min(lats), max(lons), max(lats)


def in_box(lat, lon, box, room=0.01):
    """True when the point is in a box, or within room degrees of it (0.01 is about half a mile): a quick skip."""
    west, south, east, north = box
    return west - room <= lon <= east + room and south - room <= lat <= north + room


def named_lines(data, near):
    """The named river lines of rivers.geojson whose box touches the box around the points near, as [(name, line, box)]."""
    west, south, east, north = box_of(near)
    found = []
    for feature in features(data, "rivers.geojson"):
        name = (feature.get("properties") or {}).get("name")
        geometry = feature.get("geometry") or {}
        parts = geometry.get("coordinates") or []
        for line in (parts if geometry.get("type") == "MultiLineString" else [parts]):
            if not name or len(line) < 2:
                continue
            box = box_of(line)
            if box[0] - 0.01 <= east and west <= box[2] + 0.01 and box[1] - 0.01 <= north and south <= box[3] + 0.01:
                found.append((name, line, box))
    return found


def nearest_river_lines(req, lines):
    """The names of the river lines within NAMED_RIVER_MILES of the point, nearest first."""
    lat, lon = req["lat"], req["lon"]
    found = [(locate_on_line(lat, lon, line)[1], name) for name, line, box in lines if in_box(lat, lon, box)]
    return [name for away, name in sorted(found) if away <= NAMED_RIVER_MILES]


def river_under(points, lines):
    """The named river these points of a traced reach lie on (ON_LINE_MILES), or None."""
    checked = points[::max(1, len(points) // POINTS_CHECKED)]
    away = {}
    for name, line, box in lines:
        if any(in_box(p[1], p[0], box) for p in checked):
            measured = [locate_on_line(p[1], p[0], line)[1] for p in checked]
            # A river comes in several lines: each point's nearest one counts.
            away[name] = [min(pair) for pair in zip(away.get(name, measured), measured)]
    middle, name = min(((median(found), name) for name, found in away.items()), default=(None, None))
    return name if name and middle <= ON_LINE_MILES else None


def name_river(req, lines, rows, reach_name, area=None, own=None, joined=(), away_mi=0.0):
    """
    The name of the stream at the site, or None when no source names it: the
    named river its traced reach lies on (own, from river_under), else a named
    river line within a quarter mile, else the river of the nearest gage that
    passed the same-river test, else the NOAA model's name for the reach. Of
    several lines, the one a passing gage confirms comes first (an old channel
    can lie closer than the river). lines: the named river lines near the
    trace (named_lines). area: square miles that drain to the point,
    when known. joined: the bigger rivers it runs into, which it is not.
    away_mi: how far the point is from its stream; a river line beside a point
    that is far from its own stream is another river.
    """
    gages = sorted((r for r in rows if r["layer"] == "gage"), key=lambda r: r["river_mi"])
    others = {r["river"] for r in gages if r["same_river"] is False} | set(joined)
    confirmed = [r["river"] for r in gages if r["same_river"]]
    nearby = [name for name in nearest_river_lines(req, lines) if name not in others and not far_from(name, away_mi)]
    if area is not None and area < NAMED_RIVER_SQMI:
        nearby = []
    for name in ([own] if own and own not in others else []) + [n for n in nearby if n in confirmed] + nearby + confirmed:
        return name
    if reach_name and str(reach_name).split()[-1].lower() in STREAM_WORDS:
        return str(reach_name)
    return None


def describe_river(name, rows, joins=(), away_mi=0.0, side_channel=False):
    """
    How the report speaks of the stream at the site:
      label     its name, or "unnamed stream" (for the title and tables)
      phrase    in a sentence: "the Missouri River", or "an unnamed stream
                that flows to the Missouri River"
      word      "river" when its name ends in River, else "stream"
      flows_to  the bigger river it runs into: the first one that has a name,
                else the river of the nearest gage that is not on this one, or None
      away_mi   how far the point is from it, when that is far (far_from); else None
      the, this "the river" and "this river"; for a stream that is not called a
                river, or is not beside the point, its name for both, and with
                no name "the stream" and "this stream"
      side_channel  True when the point is on a side channel and the trace above
                it stops where that begins, so only the river below was followed
    """
    others = sorted((r for r in rows if r["layer"] == "gage" and r.get("same_river") is False), key=lambda r: r["river_mi"])
    flows_to = next((r["river"] for r in [*joins, *others] if r["river"]), None)
    word = "river" if name and name.endswith("River") else "stream"
    far = far_from(name, away_mi)
    named = the_stream(name) if name else "the stream"
    by_name = far or name and word != "river"
    said = {"word": word, "flows_to": flows_to, "away_mi": away_mi if far else None, "side_channel": side_channel,
            "the": named if by_name else f"the {word}", "this": named if by_name else f"this {word}"}
    if name:
        return {"label": name, "phrase": named, **said}
    return {"label": UNNAMED, "phrase": f"an {UNNAMED}" + (f" that flows to {the_stream(flows_to)}" if flows_to else ""), **said}


def site_drainage(live):
    """
    Square miles that drain to the site itself, or None: the basin StreamStats
    drew there, else the estimate from how far along its reach the site is
    (js/data.js liveSiteDrainageArea). The only area a low flow may be scaled by.
    """
    live = live or {}
    return (live.get("streamstats") or {}).get("site_drainage_sqmi") or live.get("site_drainage_sqmi")


def site_area(live):
    """Square miles that drain to the site, or, when that is not known, to the lower end of its stream reach; else None."""
    return site_drainage(live) or (live or {}).get("reach_drainage_sqmi")


def joining_gage(gage, trace, data, live):
    """
    The gage on the biggest river that joins between an upstream gage and the
    site, as {"river", "name", "id", "drainage_sqmi", "flow_cfs", "flow_date"}
    and, when it has one, its low flow ("q7_10_cfs", "low_flow_period"), or
    None. The candidates are the gages on every stream above the site
    (live["tributary_gages"]). One that drains more land than the main stem
    gage can't sit above it, so its river must join below that gage.
    """
    from analysis import low_flow
    area = gage.get("drainage_sqmi")
    if not area or gage.get("where") != "Upstream" or gage.get("spring"):
        return None
    main_stem = {r["id"] for r in trace.get("rows", []) if r["layer"] == "gage"}
    candidates = set((live or {}).get("tributary_gages") or []) - main_stem
    limit = site_area(live)
    best = None
    for feature in features(data, "streamgages.geojson"):
        props = feature["properties"]
        its_area = props.get("drainage_sqmi")
        if props["id"] not in candidates or not its_area or its_area <= area:
            continue
        # The two basins can't add up to more than the site's own (5% allowed for how each was drawn).
        if limit and its_area + area > 1.05 * limit:
            continue
        if best is None or its_area > best["drainage_sqmi"]:
            best = {"river": river_of_gage(props["name"]), **{k: props.get(k) for k in (
                "name", "id", "drainage_sqmi", "flow_cfs", "flow_date")}}
    record = low_flow.gage_record(data, best["id"]) if best else None
    if record:
        best.update(q7_10_cfs=record["q7_10_cfs"], low_flow_period=low_flow.record_words(record, table=True))
    return best
