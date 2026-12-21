"""
Source: public water systems in Missouri, from the U.S. Environmental
Protection Agency's Safe Drinking Water Information System (SDWIS), through
EPA's public Envirofacts data service.

What it is used for: the site report says how many public water systems
serve the county a site is in, how many of them are community systems
(the ones that serve people where they live), and how many people those
community systems serve.

What is saved: COUNTS AND POPULATION ONLY, per county. No location of any
well, intake, treatment plant or storage tank is downloaded or published,
and no contact details. (EPA's system table also lists each system's
contact name, address, phone and e-mail; this script reads only the
system ID, type and population from it, and saves none of the rest.)

How it is fetched: plain web requests to EPA's public Envirofacts service,
for active systems whose primary regulator is Missouri. No key or account
is needed.

How to read the numbers:
  systems            - all active public water systems serving the county:
                       community systems, plus systems at places such as
                       schools, factories, campgrounds and restaurants.
  community_systems  - systems that serve at least 25 people year-round
                       where they live (towns, water districts, subdivisions).
  population_served  - people served by the community systems listed for the
                       county, as each system reports it. Visitors counted by
                       campground or restaurant systems are left out, so the
                       figure stays close to the number of residents.

A system that serves several counties is counted in EACH of those counties,
and its WHOLE population is added to each county, because EPA records which
counties a system serves but not how many people it serves in each one.
Adding county figures together can therefore count some people twice.
"""

import json
import re

from pipeline.common import DATA_DIR, fetch_json, write_json

SOURCE = {
    "name": "Public water systems by county (SDWIS, via Envirofacts)",
    "publisher": "U.S. Environmental Protection Agency",
    "url": "https://data.epa.gov/efservice/WATER_SYSTEM/PRIMACY_AGENCY_CODE/MO/PWS_ACTIVITY_CODE/A/JSON",
}

OUTPUT_FILE = "pws_by_county.json"
CHECK_FILE = OUTPUT_FILE

# EPA updates this information every three months; check every 30 days.
REFRESH_DAYS = 30

ENVIROFACTS = "https://data.epa.gov/efservice"

# Active systems ("A") whose primary regulator is Missouri ("MO").
SYSTEM_FILTER = "PRIMACY_AGENCY_CODE/MO/PWS_ACTIVITY_CODE/A"

# Envirofacts hands out at most 10,000 rows per request.
PAGE_SIZE = 10000

# "CWS" is EPA's code for a community water system.
COMMUNITY_SYSTEM_CODE = "CWS"


def fetch_table(table):
    """Download every row of one Envirofacts table for active Missouri systems."""
    rows = []
    start = 0
    while True:
        end = start + PAGE_SIZE - 1
        page = fetch_json(f"{ENVIROFACTS}/{table}/{SYSTEM_FILTER}/ROWS/{start}:{end}/JSON")
        if not isinstance(page, list):
            raise RuntimeError(f"Unexpected answer from Envirofacts for {table}: {str(page)[:200]}")
        rows.extend(page)
        print(f"  {table}: {len(rows):,} rows so far")
        if len(page) < PAGE_SIZE:
            return rows
        start += PAGE_SIZE


def simple_name(text):
    """Lower-case a county name and drop periods and the word 'county'."""
    text = text.lower().replace(".", " ")
    text = re.sub(r"\bcounty\b", " ", text)
    return " ".join(text.split())


def county_lookup():
    """
    Map simplified county names to 5-digit county codes, using the county
    file saved by the census_counties source.

    "St. Louis County" becomes "st louis"; the separate City of St. Louis
    keeps the word city ("st louis city"), so the two never mix.
    """
    path = DATA_DIR / "missouri_counties.geojson"
    if not path.exists():
        raise RuntimeError("missouri_counties.geojson is missing; run the census_counties source first.")
    with open(path, encoding="utf-8") as f:
        counties = json.load(f)["features"]
    return {simple_name(c["properties"]["name"]): c["properties"]["geoid"] for c in counties}


def build():
    """Download Missouri's active public water systems and count them by county."""
    print("Public water systems: downloading system list and counties served")
    systems = fetch_table("WATER_SYSTEM")
    areas = fetch_table("GEOGRAPHIC_AREA")

    # Keep only the three facts needed from each system; drop everything else.
    system_facts = {}
    for row in systems:
        system_facts[row["pwsid"]] = {
            "is_community": row.get("pws_type_code") == COMMUNITY_SYSTEM_CODE,
            "population": row.get("population_served_count"),
        }

    lookup = county_lookup()
    counts = {}
    not_matched = {}
    systems_placed = set()

    for row in areas:
        facts = system_facts.get(row["pwsid"])
        if facts is None or not row.get("county_served"):
            continue
        # One system can list several counties, separated by commas.
        geoids = set()
        for name in row["county_served"].split(","):
            geoid = lookup.get(simple_name(name))
            if geoid:
                geoids.add(geoid)
            elif name.strip():
                not_matched[name.strip()] = not_matched.get(name.strip(), 0) + 1

        for geoid in geoids:
            entry = counts.setdefault(geoid, {"systems": 0, "community_systems": 0, "population_served": None})
            entry["systems"] += 1
            if facts["is_community"]:
                entry["community_systems"] += 1
                if facts["population"] is not None:
                    # The system's whole population (see the note at the top).
                    entry["population_served"] = (entry["population_served"] or 0) + facts["population"]
            systems_placed.add(row["pwsid"])

    # If many systems could not be matched to a county, the county names in
    # the source have changed: stop instead of publishing low counts.
    unplaced = len(system_facts) - len(systems_placed)
    if not_matched:
        print(f"Public water systems: county names not recognized: {not_matched}")
    if unplaced > len(system_facts) * 0.01:
        raise RuntimeError(f"{unplaced} of {len(system_facts)} systems could not be placed in a county.")

    data = dict(sorted(counts.items()))
    # The record count is the number of water systems counted.
    path = write_json(OUTPUT_FILE, data, SOURCE, len(systems_placed))
    print(f"Public water systems: {len(systems_placed):,} active systems placed in "
          f"{len(data)} counties; saved to {path.name}")
    return {"file": OUTPUT_FILE, "records": len(systems_placed), **SOURCE}
