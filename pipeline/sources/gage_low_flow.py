"""
Source: low flows worked out from each streamgage's own daily record, from
the USGS Water Data API's approved daily mean flows.

What it is used for: the site survey's "low flow at the site" on rivers
that have a gage, above all rivers that dams regulate, where the USGS
equations for ungaged streams do not apply. (On streams without a gage the
survey asks USGS StreamStats at query time; see site/js/data.js.)

What is saved: site/data/gage_low_flow.json. docs/DATA_CONTRACT.md lists
every field. In short, for each gage with enough record:
  q7_10_cfs          the 7-day, 10-year low flow: the lowest 7-day average
                     flow of a year, at the level a year has a 1 in 10
                     chance of falling below
  p5_cfs, p10_cfs    the daily flow that 5% (10%) of days were below
  begin, end, years  the period used, and how many climatic years are in it
  regulated_by       the dams that set the period, where it is not the
                     whole record
  usgs               low flows USGS itself has published for the gage, each
                     with what it is, so the page can say which is which

How the 7-day, 10-year low flow is computed (the USGS method, as in its
SWToolbox and SWSTAT programs and in the Missouri low-flow report, USGS
Scientific Investigations Report 2013-5090, page 10):
  1. Split the record into climatic years, April 1 to March 31, so one dry
     summer and fall is never cut in two. Use a year only if every day of
     it has an approved value.
  2. In each year find the lowest average of 7 days in a row.
  3. Take the base-10 logarithm of the years' lows that are above zero and
     find their mean, standard deviation and skew.
  4. Read the wanted value off the log-Pearson type III curve with that
     mean, standard deviation and skew.
  5. If some years' lows are zero, the curve describes only the other
     years, so the chance looked up is adjusted: with a share p0 of zero
     years, look up (0.1 - p0) / (1 - p0). If p0 is 0.1 or more, the 7-day,
     10-year low flow is zero.

Which period: the whole record, except on rivers whose low flows changed
when large dams were built upstream (REGULATED_RIVERS below). There, only
years after the dams were in use count. A low flow from before the dams
says nothing about what the river does now.

How many years: at least MIN_YEARS complete climatic years, the same
minimum the USGS Missouri report used. Gages with fewer are left out, not
filled in. short_record marks those with under SHORT_RECORD_YEARS, where
one drought more or less changes the answer noticeably.

Refresh: this runs every 30 days, as part of the daily run that must have
new data on the site by 7:00 AM Central, so it is kept short. It makes one
request per gage, about 2 seconds each.
  - A gage's answer changes only when USGS approves another climatic year or
    corrects an old one. A year ends on March 31 but is approved over the
    months after, so the new one is not looked for before NEW_YEAR_READY. Of
    the 438 hub gages whose March 31, 2026 flow was approved by that December,
    380 had it by the end of August.
  - A gage whose entry reaches the newest year looked for is asked about
    again only after RECHECK_DAYS.
  - It stops asking after TIME_BUDGET_SECONDS, about 150 gages. The others
    keep their published entry and wait for the next run, where the gages
    computed longest ago go first. So a new year reaches the file over about
    three months. Only a run with no published file to build on asks about
    every gage at once (about 490, some 20 minutes).
  - A gage also keeps its entry if USGS does not answer, or answers with no
    flows at all. "computed" in each entry gives its date.
After a change to the method, delete the file so every gage is computed again.
"""

import json
import math
import time
from datetime import date, timedelta
from statistics import NormalDist, mean, stdev

from pipeline.common import DATA_DIR, now_utc_text
from pipeline.hub_tabs import REFERENCE_DIR
from pipeline.source_tools import central_today
from pipeline.sources.gage_statistics import (DAILY_URL, MASTER_MANUAL_URL, REGULATED_START, approved_daily_flows,
                                              three_figures, weibull_percentile)

SOURCE = {
    "name": "Low flows computed from USGS daily streamgage records (7-day, 10-year low flow)",
    "publisher": "U.S. Geological Survey (daily flows); computed for this site",
    "url": DAILY_URL,
}

OUTPUT_FILE = "gage_low_flow.json"
CHECK_FILE = OUTPUT_FILE
GAGES_FILE = "streamgages.geojson"  # built earlier in the same run

# Low flows USGS has published for these gages; see its "note" field and
# pipeline/make_low_flow_reference.py, which made it.
PUBLISHED_FILE = REFERENCE_DIR / "usgs_published_low_flow.json"

REFRESH_DAYS = 30
RECHECK_DAYS = 180
NEW_YEAR_READY = (9, 1)  # September 1: look for the climatic year that ended in March
TIME_BUDGET_SECONDS = 6 * 60
# With no published file there is nothing to fall back on, so a first run asks about every gage. That takes longer than
# last_good.py gives a source while others wait behind it, so this source must stay the last in ALL_SOURCES.
FIRST_RUN_SECONDS = 25 * 60
PAUSE_SECONDS = 0.3
# Stop asking after this many failed downloads in a row: USGS is down.
FAILURES_TO_STOP = 2
# Stop rather than publish if fewer Missouri gages than this have a value.
MIN_MISSOURI_GAGES = 120

MIN_YEARS = 10
SHORT_RECORD_YEARS = 20

DAYS_AVERAGED = 7
CHANCE = 0.1  # 1 year in 10

# ---------------------------------------------------------------------------
# Rivers whose low flows changed when large dams were built upstream
# ---------------------------------------------------------------------------
# Each dam is (name, National Inventory of Dams id, year completed). The
# years are the inventory's, as in dams.geojson; an exception is explained
# in the entry's note. The period used starts on the April 1 that follows
# the year after the last dam was completed, which leaves the year of
# completion and a year of filling out. The Missouri River and the
# Mississippi below it start instead on the first April 1 after October
# 1967 (see REGULATED_START in gage_statistics.py).
#
# Only gages downstream of the dams are listed: on December 31, 2026 each dam
# was followed downstream on the national stream network (USGS NLDI) to the
# gages listed for it. Do the same after a change here. Small lakes, town
# reservoirs and the navigation locks on the Mississippi and Illinois Rivers
# hold back too little water to change low flows for long; they are not
# listed.
#
# A Missouri River gage that is not listed (a new one, or an old one that
# reports again) is treated as if it were: the whole Missouri River in the
# hub's area is below Gavins Point Dam. A warning asks a person to add it.

MAINSTEM = "Missouri River main-stem reservoirs (Fort Peck to Gavins Point)"

REGULATED_RIVERS = [
    {"river": "Missouri River", "dams": MAINSTEM, "from": REGULATED_START,
     "note": ("The U.S. Army Corps of Engineers' Missouri River Mainstem Reservoir System Master Water "
              "Control Manual (November 2018, section 1-04, page I-3) says the reservoir system \"was "
              "originally filled and became fully operational in 1967.\""),
     "source_url": MASTER_MANUAL_URL,
     "gages": ["06807000", "06810070", "06813500", "06818000", "06821250", "06893000", "06894650",
               "06895500", "06906500", "06909000", "06910450", "06934500", "06935450", "06935550",
               "06935965"]},
    {"river": "Mississippi River below the Missouri River", "dams": MAINSTEM, "from": REGULATED_START,
     "note": ("In a dry fall or winter much of the Mississippi's flow at St. Louis is Missouri River "
              "water, so the same start is used as on the Missouri River."),
     "source_url": MASTER_MANUAL_URL,
     "gages": ["07010000", "07020500", "07022000", "07024175"]},
    {"river": "Osage River below Bagnell Dam",
     "dams": [("Bagnell Dam", "MO30014", 1931), ("Pomme de Terre Dam", "MO30201", 1961),
              ("Stockton Dam", "MO30200", 1969), ("Harry S. Truman Dam", "MO20725", 1979)],
     "gages": ["06926000", "06926080", "06926510"]},
    {"river": "Osage River and Marais des Cygnes River above Truman Lake",
     "dams": [("Pomona Dam", "KS00010", 1963), ("Melvern Dam", "KS00007", 1972),
              ("Hillsdale Dam", "KS82201", 1981)],
     "gages": ["06915800", "06916600", "06918250"]},
    {"river": "Marais des Cygnes River above Hillsdale Lake's outlet",
     "dams": [("Pomona Dam", "KS00010", 1963), ("Melvern Dam", "KS00007", 1972)],
     "gages": ["06913000", "06913500"]},
    {"river": "Marais des Cygnes River at Melvern Lake's outlet", "dams": [("Melvern Dam", "KS00007", 1972)],
     "gages": ["06911000"]},
    {"river": "Hundred and Ten Mile Creek below Pomona Lake", "dams": [("Pomona Dam", "KS00010", 1963)],
     "gages": ["06912500"]},
    {"river": "Big Bull Creek", "dams": [("Hillsdale Dam", "KS82201", 1981)], "gages": ["06915000"]},
    {"river": "Sac River below Stockton Dam", "dams": [("Stockton Dam", "MO30200", 1969)],
     "gages": ["06919020", "06919900"]},
    {"river": "Pomme de Terre River below Pomme de Terre Dam",
     "dams": [("Pomme de Terre Dam", "MO30201", 1961)], "gages": ["06921350", "06921500"]},
    {"river": "Salt River below Mark Twain Lake", "dams": [("Clarence Cannon Dam", "MO82201", 1983)],
     "gages": ["05507800", "05508000"]},
    {"river": "Chariton River below Rathbun Lake", "dams": [("Rathbun Dam", "IA00016", 1969)],
     "gages": ["06903900", "06904010", "06904500", "06905500"]},
    {"river": "East Fork Little Chariton River below Long Branch Lake",
     "dams": [("Long Branch Dam", "MO11176", 1978)], "gages": ["06906200"]},
    {"river": "Little Platte River and Platte River below Smithville Lake",
     "dams": [("Smithville Dam", "MO12084", 1979)], "gages": ["06821150", "06821190"]},
    {"river": "Little Blue River below Longview Lake", "dams": [("Longview Dam", "MO82202", 1985)],
     "gages": ["06893820"]},
    {"river": "Little Blue River below Longview and Blue Springs Lakes",
     "dams": [("Longview Dam", "MO82202", 1985), ("Blue Springs Dam", "MO12099", 1988)],
     "gages": ["06894000"]},
    {"river": "Black River below Clearwater Dam", "dams": [("Clearwater Dam", "MO30203", 1948)],
     "note": ("The National Inventory of Dams lists 1942. The Corps of Engineers' Little Rock District "
              "says work stopped during World War II, the dam was completed in 1948 and the lake "
              "first filled by 1949, so 1948 is used."),
     "source_url": ("https://www.swl.usace.army.mil/Portals/50/docs/clearwatermajorrehab/"
                    "MAJOR%20REHAB%20REPORT.pdf"),
     "gages": ["07062500", "07063000", "07064026", "07069000", "07072500"]},
    {"river": "St. Francis River below Wappapello Dam", "dams": [("Wappapello Dam", "MO30204", 1941)],
     "gages": ["07039500"]},
    {"river": "White River below Bull Shoals Dam",
     "dams": [("Bull Shoals Dam", "AR00160", 1951), ("Table Rock Dam", "MO30202", 1959),
              ("Beaver Dam", "AR00174", 1963)],
     "gages": ["07057370"]},
    {"river": "White River below Bull Shoals and Norfork Dams",
     "dams": [("Norfork Dam", "AR00159", 1944), ("Bull Shoals Dam", "AR00160", 1951),
              ("Table Rock Dam", "MO30202", 1959), ("Beaver Dam", "AR00174", 1963)],
     "gages": ["07060500", "07074500"]},
    {"river": "Des Moines River below Red Rock Lake",
     "dams": [("Red Rock Dam", "IA00013", 1969), ("Saylorville Dam", "IA00017", 1975)],
     "gages": ["05489500", "05490500", "05490600"]},
    {"river": "Kansas River below Milford and Tuttle Creek Lakes",
     "dams": [("Tuttle Creek Dam", "KS00012", 1960), ("Milford Dam", "KS00008", 1966)],
     "gages": ["06888350", "06888990", "06889000"]},
    {"river": "Kansas River below the Delaware River",
     "dams": [("Tuttle Creek Dam", "KS00012", 1960), ("Milford Dam", "KS00008", 1966),
              ("Perry Dam", "KS00009", 1966)],
     "gages": ["06891000", "06891080"]},
    {"river": "Kansas River below the Wakarusa River",
     "dams": [("Tuttle Creek Dam", "KS00012", 1960), ("Milford Dam", "KS00008", 1966),
              ("Perry Dam", "KS00009", 1966), ("Clinton Dam", "KS00026", 1977)],
     "gages": ["06892350", "06892518"]},
    {"river": "Wakarusa River below Clinton Lake", "dams": [("Clinton Dam", "KS00026", 1977)],
     "gages": ["06891500"]},
    {"river": "Kaskaskia River below Lake Shelbyville", "dams": [("Shelbyville Dam", "IL00118", 1970)],
     "gages": ["05592000", "05592100", "05592500"]},
    {"river": "Kaskaskia River below Carlyle Lake",
     "dams": [("Carlyle Dam", "IL00113", 1966), ("Shelbyville Dam", "IL00118", 1970)],
     "gages": ["05593000", "05594100", "05595000"]},
    {"river": "Big Muddy River below Rend Lake", "dams": [("Rend Dam", "IL00117", 1971)],
     "gages": ["05595952", "05597000", "05599490"]},
    {"river": "Salt Creek (Illinois) below Clinton Lake", "dams": [("Clinton Lake Dam", "IL01073", 1977)],
     "gages": ["05578500", "05582000"]},
    {"river": "Neosho River below John Redmond Reservoir",
     "dams": [("Council Grove Dam", "KS00001", 1964), ("John Redmond Dam", "KS00004", 1964),
              ("Marion Dam", "KS00006", 1968)],
     "gages": ["07182510", "07183000", "07183500", "07185000"]},
    {"river": "Neosho River at Neosho Rapids, above John Redmond Reservoir",
     "dams": [("Council Grove Dam", "KS00001", 1964), ("Marion Dam", "KS00006", 1968)],
     "gages": ["07182390"]},
    {"river": "Neosho River at Grand Lake's outlet",
     "dams": [("Pensacola Dam", "OK00135", 1940), ("Council Grove Dam", "KS00001", 1964),
              ("John Redmond Dam", "KS00004", 1964), ("Marion Dam", "KS00006", 1968)],
     "gages": ["07190500"]},
    {"river": "Neosho River below Grand Lake",
     "dams": [("Pensacola Dam", "OK00135", 1940), ("Council Grove Dam", "KS00001", 1964),
              ("John Redmond Dam", "KS00004", 1964), ("Robert S. Kerr Dam", "OK00134", 1964),
              ("Marion Dam", "KS00006", 1968)],
     "gages": ["07191500"]},
    {"river": "Spavinaw Creek below Lake Eucha", "dams": [("Eucha Dam", "OK11026", 1952)],
     "gages": ["07191288"]},
    {"river": "Neosho River below Council Grove Lake", "dams": [("Council Grove Dam", "KS00001", 1964)],
     "gages": ["07179730", "07179750"]},
    {"river": "Elk River below Elk City Lake", "dams": [("Elk City Dam", "KS00002", 1966)],
     "gages": ["07170060"]},
    {"river": "Fall River below Fall River Lake", "dams": [("Fall River Dam", "KS00003", 1948)],
     "gages": ["07169500"]},
    {"river": "Verdigris River below Toronto Lake", "dams": [("Toronto Dam", "KS00011", 1960)],
     "gages": ["07166500"]},
    {"river": "Verdigris River below the Fall and Elk Rivers",
     "dams": [("Fall River Dam", "KS00003", 1948), ("Toronto Dam", "KS00011", 1960),
              ("Elk City Dam", "KS00002", 1966)],
     "gages": ["07170500", "07170990", "07171000"]},
    {"river": "Verdigris River below Oologah Lake",
     "dams": [("Fall River Dam", "KS00003", 1948), ("Toronto Dam", "KS00011", 1960),
              ("Oologah Dam", "OK10310", 1963), ("Elk City Dam", "KS00002", 1966)],
     "gages": ["07176000"]},
    {"river": "Caney River below Hulah and Copan Lakes",
     "dams": [("Hulah Dam", "OK10312", 1951), ("Copan Dam", "OK21489", 1983)],
     "gages": ["07174400", "07175500"]},
    {"river": "Bird Creek below Skiatook Lake",
     "dams": [("Birch Dam", "OK20508", 1977), ("Skiatook Dam", "OK22200", 1984)],
     "gages": ["07177500", "07178000", "07178200"]},
    {"river": "Illinois River below Tenkiller Lake", "dams": [("Tenkiller Ferry Dam", "OK10311", 1952)],
     "gages": ["07198000"]},
    {"river": "Arkansas River below Keystone Lake", "dams": [("Keystone Dam", "OK10309", 1964)],
     "gages": ["07164480", "07165570"]},
    {"river": "Arkansas River near Muskogee",
     "dams": [("Fort Gibson Dam", "OK10314", 1949), ("Oologah Dam", "OK10310", 1963),
              ("Keystone Dam", "OK10309", 1964), ("Robert S. Kerr Dam", "OK00134", 1964)],
     "gages": ["07194500"]},
]

METHOD = (
    "q7_10_cfs: the 7-day, 10-year low flow. For each climatic year (April 1 to March 31) with an approved "
    "daily mean flow on every day, the lowest average of 7 days in a row; then the value with a 1 in 10 "
    "chance of not being exceeded in a year, from a log-Pearson type III distribution fitted to the "
    "base-10 logarithms of those yearly lows (mean, standard deviation and station skew, by moments). Years "
    "whose low is zero are handled by conditional probability: with a share p0 of zero years, the "
    "chance looked up is (0.1 - p0) / (1 - p0), and the result is zero when p0 is 0.1 or more. This is "
    "the method of the USGS programs SWSTAT and SWToolbox and of USGS Scientific Investigations Report "
    "2013-5090. p5_cfs and p10_cfs: the daily mean flow that 5% and 10% of the days in the same climatic "
    "years were below (Weibull plotting position, rank = p x (n + 1)). Values are rounded to 3 significant "
    f"figures. A gage needs at least {MIN_YEARS} complete climatic years; short_record is true under "
    f"{SHORT_RECORD_YEARS}. On rivers with large dams upstream only climatic years after the dams were in "
    "use count (regulated_by names the entry in \"regulated_rivers\"). usgs lists low flows USGS has "
    "published for the gage: kind \"gage record\" was computed by USGS from the gage's flows; kind "
    "\"regression estimate\" is what a USGS regional equation gives for the gage's drainage basin and "
    "does not use the gage's flows."
)


def build():
    """Compute each gage's low flows and save the file. Returns a summary."""
    started = time.monotonic()
    today = central_today()
    gages = hub_gages()
    names = {site_no: gage["facts"]["name"] for site_no, gage in gages.items()}
    before = previous_entries()
    # Entries still up to date are kept. The rest are computed: never-computed
    # gages first, then the ones computed longest ago.
    entries = {site_no: entry for site_no, entry in before.items()
               if site_no in gages and is_current(entry, today) and entry["begin"] >= period_start(site_no, names[site_no])}
    order = sorted((site_no for site_no in gages if site_no not in entries),
                   key=lambda site_no: (before.get(site_no, {}).get("computed", ""), site_no))
    print(f"Gage low flows: {len(gages)} gages, {len(order)} to compute")

    budget = TIME_BUDGET_SECONDS if before else FIRST_RUN_SECONDS
    too_short, no_flows, not_reached, no_answer, failures = 0, 0, 0, 0, 0
    for site_no in order:
        out_of_time = time.monotonic() - started > budget
        days = None
        if not out_of_time and failures < FAILURES_TO_STOP:
            try:
                days = approved_daily_flows(f"USGS-{site_no}")
                failures = 0
            except RuntimeError as error:
                failures += 1
                print(f"  {site_no}: {error}")
            time.sleep(PAUSE_SECONDS)
        if days is None:
            not_reached += 1
            no_answer += not out_of_time
            if site_no in before:
                entries[site_no] = before[site_no]
            continue
        if not days and site_no in before:
            # A gage with a published record does not lose all of it: this is
            # a fault at USGS, not a short record, so the entry stays.
            no_flows += 1
            entries[site_no] = before[site_no]
            continue
        numbers = low_flows(days, period_start(site_no, names[site_no]))
        if numbers is None:
            too_short += 1
            continue
        entries[site_no] = {**numbers, "computed": today.isoformat()}

    published = published_low_flows()
    for site_no, entry in entries.items():
        # Names, drainage areas, river names and USGS's own numbers are always the current ones.
        entry.update(gages[site_no]["facts"])
        entry["regulated_by"] = regulated_key(site_no, names[site_no])
        entry["usgs"] = usgs_values(site_no, gages[site_no]["gagestats_q7_10"], published)
    entries = {site_no: ordered(entry) for site_no, entry in sorted(entries.items())}

    in_missouri = sum(1 for entry in entries.values() if entry["in_missouri"])
    if in_missouri < MIN_MISSOURI_GAGES:
        raise RuntimeError(f"Only {in_missouri} Missouri gages have a low flow (at least "
                           f"{MIN_MISSOURI_GAGES} expected); nothing was published")
    for site_no, name in names.items():
        if regulated_river(site_no, name) and not regulated_river(site_no):
            print(f"::warning title=Gage low flows::{name} ({site_no}) is not in REGULATED_RIVERS in "
                  f"pipeline/sources/gage_low_flow.py. It is treated as a gage below the dams; please add it")
    # Gages left for the next run because time was up are normal, so only an outage is a warning.
    if no_answer:
        print(f"::warning title=Gage low flows::USGS did not answer for {no_answer} gages; "
              f"those published before keep their last entry")
    if no_flows:
        print(f"::warning title=Gage low flows::USGS sent no daily flows for {no_flows} gages that have "
              f"a published low flow; they keep their last entry")
    path = save(entries)
    print(f"Gage low flows: saved {len(entries)} gages ({in_missouri} in Missouri) to {path.name}; "
          f"{too_short} have under {MIN_YEARS} complete years; {no_flows} came back empty; "
          f"{not_reached} left for the next run; "
          f"{time.monotonic() - started:.0f} s")
    return {"file": OUTPUT_FILE, "records": len(entries), **SOURCE}


# ---------------------------------------------------------------------------
# Which gages, which period
# ---------------------------------------------------------------------------

def hub_gages():
    """
    Every gage in streamgages.geojson, {site number: {"facts": the fields
    copied into the entry, "gagestats_q7_10": the value USGS GageStats
    gives, or None}}.
    """
    path = DATA_DIR / GAGES_FILE
    if not path.exists():
        raise RuntimeError(f"{GAGES_FILE} is needed to choose the gages and has not been built")
    with open(path, encoding="utf-8") as f:
        features = json.load(f)["features"]
    gages = {}
    for feature in features:
        props = feature["properties"]
        gages[props["id"].split("-", 1)[1]] = {
            "facts": {"id": props["id"], "name": props.get("name"),
                      "in_missouri": bool(props.get("in_missouri")),
                      "drainage_sqmi": props.get("drainage_sqmi")},
            "gagestats_q7_10": props.get("q7_10_cfs"),
        }
    return gages


def is_current(entry, today):
    """
    True if a published entry needs no new download: it already reaches the
    newest March 31 worth asking about (this year's from NEW_YEAR_READY on,
    last year's before) and was computed within RECHECK_DAYS.
    """
    newest = today.year if today >= date(today.year, *NEW_YEAR_READY) else today.year - 1
    return (entry["end"] >= f"{newest}-03-31"
            and entry["computed"] > (today - timedelta(days=RECHECK_DAYS)).isoformat())


def regulated_river(site_no, name=None):
    """The REGULATED_RIVERS entry that lists this gage, or the Missouri River's for any gage named for it, or None."""
    on_missouri = (name or "").lower().startswith("missouri river ")
    return next((river for river in REGULATED_RIVERS
                 if site_no in river["gages"] or (on_missouri and river["river"] == "Missouri River")), None)


def regulated_key(site_no, name=None):
    """The river name used as the key of "regulated_rivers" in the file, or None."""
    river = regulated_river(site_no, name)
    return river["river"] if river else None


def river_start(river):
    """
    The first day used on a regulated river: its "from" date, or April 1
    after a full year following the last dam's completion (a dam completed
    in 1979 gives April 1, 1981).
    """
    if "from" in river:
        return river["from"]
    return f"{max(year for _, _, year in river['dams']) + 2}-04-01"


def period_start(site_no, name=None):
    """The first day of record to use for a gage; "" means the whole record."""
    river = regulated_river(site_no, name)
    return river_start(river) if river else ""


# ---------------------------------------------------------------------------
# The arithmetic
# ---------------------------------------------------------------------------

def low_flows(flows, start=""):
    """
    A gage's low flows from {date: cfs}, using complete climatic years from
    the day start on. None if there are fewer than MIN_YEARS of them.
    """
    years = complete_climatic_years(flows, start)
    if len(years) < MIN_YEARS:
        return None
    lows = [lowest_average(values) for values in years.values()]
    all_days = sorted(value for values in years.values() for value in values)
    first, last = min(years), max(years)
    return {
        "q7_10_cfs": three_figures(low_flow_quantile(lows, CHANCE)),
        "p5_cfs": three_figures(weibull_percentile(all_days, 5)),
        "p10_cfs": three_figures(weibull_percentile(all_days, 10)),
        "begin": f"{first}-04-01",
        "end": f"{last + 1}-03-31",
        "years": len(years),
        "zero_flow_years": sum(1 for low in lows if low <= 0),
        "short_record": len(years) < SHORT_RECORD_YEARS,
    }


def complete_climatic_years(flows, start=""):
    """
    {year: [365 or 366 daily flows, oldest first]} for every climatic year
    (April 1 of that year to March 31 of the next) that begins on or after
    start and has a flow on every day.
    """
    if not flows:
        return {}
    years = {}
    for year in range(min(flows).year, max(flows).year + 1):
        first = date(year, 4, 1)
        if first.isoformat() < start:
            continue
        length = (date(year + 1, 4, 1) - first).days
        values = [flows.get(first + timedelta(days=n)) for n in range(length)]
        if None not in values:
            years[year] = values
    return years


def lowest_average(values, days=DAYS_AVERAGED):
    """The lowest average of this many days in a row (7 unless said otherwise)."""
    return min(math.fsum(values[i:i + days]) for i in range(len(values) - days + 1)) / days


def low_flow_quantile(lows, chance):
    """
    The low flow a year has this chance of falling to or below, from the
    yearly lows: log-Pearson type III by moments, with zero years handled by
    conditional probability (steps 3 to 5 at the top of this file).
    """
    above_zero = [math.log10(low) for low in lows if low > 0]
    zero_share = (len(lows) - len(above_zero)) / len(lows)
    # The small allowance is for rounding: 3 zero years in 30 is exactly 1 in 10.
    if zero_share >= chance - 1e-9:
        return 0
    chance = (chance - zero_share) / (1 - zero_share)
    center, spread = mean(above_zero), stdev(above_zero)
    if spread == 0:
        return 10 ** center
    n = len(above_zero)
    skew = n / ((n - 1) * (n - 2)) * math.fsum(((x - center) / spread) ** 3 for x in above_zero)
    return 10 ** (center + spread * pearson3_factor(skew, chance))


def pearson3_factor(skew, chance):
    """
    The frequency factor K: how many standard deviations from the mean the
    Pearson type III curve with this skew puts a value that has this chance
    of not being exceeded. (USGS Bulletin 17B prints K as a table; this is
    the exact value.)
    """
    if abs(skew) < 0.01:
        return NormalDist().inv_cdf(chance)  # with no skew the curve is the normal curve
    shape = 4 / skew ** 2
    # With negative skew the curve is the gamma curve turned around.
    gamma_chance = chance if skew > 0 else 1 - chance
    return skew / 2 * (gamma_quantile(shape, gamma_chance) - shape)


def gamma_quantile(shape, chance):
    """The value a gamma(shape) variable has this chance of falling below, by halving an interval."""
    low, high = 0.0, shape + 10 * math.sqrt(shape) + 20
    for _ in range(100):
        middle = (low + high) / 2
        if gamma_chance_below(shape, middle) < chance:
            low = middle
        else:
            high = middle
    return (low + high) / 2


def gamma_chance_below(shape, x):
    """
    The chance that a gamma(shape) variable is below x (the regularized
    lower incomplete gamma function), from its power series.
    """
    if x <= 0:
        return 0.0
    term = total = 1 / shape
    n = shape
    while term > total * 1e-14:
        n += 1
        term *= x / n
        total += term
    return total * math.exp(shape * math.log(x) - x - math.lgamma(shape))


# ---------------------------------------------------------------------------
# What USGS has published for the gage
# ---------------------------------------------------------------------------

def published_low_flows():
    """The reference file of low flows USGS has published, {site number: entry}."""
    with open(PUBLISHED_FILE, encoding="utf-8") as f:
        return json.load(f)["gages"]


def usgs_values(site_no, gagestats_value, published):
    """
    The 7-day, 10-year low flows USGS has published for a gage, as a list of
    {"q7_10_cfs", "kind", "period", "publication"}: from its GageStats
    database (the value in streamgages.geojson) and from the tables of its
    2013 Missouri report. The reference file says what each GageStats value
    is; one that has changed since is given with kind null, "not checked".
    """
    known = published.get(site_no, {})
    values = []
    if gagestats_value is not None:
        entry = known.get("gagestats")
        same = entry is not None and abs(entry["q7_10_cfs"] - gagestats_value) <= 0.001 * max(gagestats_value, 1)
        values.append({"q7_10_cfs": gagestats_value,
                       "kind": entry["kind"] if same else None,
                       "period": entry["period"] if same else None,
                       "publication": entry["publication"] if same else "USGS GageStats"})
    values.extend(known.get("report_2013", []))
    return values


# ---------------------------------------------------------------------------
# Saving
# ---------------------------------------------------------------------------

FIELD_ORDER = ("id", "name", "in_missouri", "drainage_sqmi", "q7_10_cfs", "p5_cfs", "p10_cfs", "begin", "end",
               "years", "zero_flow_years", "short_record", "regulated_by", "usgs", "computed")


def ordered(entry):
    """Put a gage's fields in a fixed, readable order."""
    return {key: entry[key] for key in FIELD_ORDER}


def regulated_rivers_table():
    """The regulated rivers as the file lists them: {river: {dams, begins, note, source_url}}."""
    table = {}
    for river in REGULATED_RIVERS:
        dams = river["dams"]
        if not isinstance(dams, str):
            dams = ", ".join(f"{name} ({year})" for name, _, year in dams)
        table[river["river"]] = {
            "dams": dams,
            "begins": river_start(river),
            "note": river.get("note", "Years completed are from the National Inventory of Dams."),
            "source_url": river.get("source_url", "https://nid.sec.usace.army.mil/"),
        }
    return table


def save(entries):
    """Write site/data/gage_low_flow.json."""
    document = {
        "metadata": {
            "source": SOURCE["name"],
            "publisher": SOURCE["publisher"],
            "source_url": SOURCE["url"],
            "retrieved_utc": now_utc_text(),
            "record_count": len(entries),
            "data_date": max(entry["end"] for entry in entries.values()),
        },
        "method": METHOD,
        "regulated_rivers": regulated_rivers_table(),
        "gages": entries,
    }
    path = DATA_DIR / OUTPUT_FILE
    with open(path, "w", encoding="utf-8") as f:
        json.dump(document, f, separators=(",", ":"))
    return path


def previous_entries():
    """The gages in the file as last published, {site number: entry}; empty if there is none."""
    path = DATA_DIR / OUTPUT_FILE
    if not path.exists():
        return {}
    with open(path, encoding="utf-8") as f:
        return json.load(f).get("gages", {})
