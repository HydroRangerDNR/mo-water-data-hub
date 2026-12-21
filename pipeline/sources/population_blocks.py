"""
Source: 2020 Census block population for Missouri, from the U.S. Census
Bureau (TIGERweb).

What it is used for: the site report estimates how many people live within
the search radius of a site, by adding up the census blocks whose interior
point falls inside the circle. A census block is the smallest area the
Census counts, often a single city block or a piece of countryside.

What is saved: one point per block that has people living in it, at the
block's "interior point" (a point the Census Bureau places inside the
block), with the block's 2020 population. Blocks with nobody living in them
are left out, since they add nothing to the totals.

How it is fetched: plain web requests to the Census Bureau's public map
service, 10,000 blocks at a time. Only the block's interior point and
population are requested, not its outline. No key or account is needed.
"""

import json

from pipeline.common import DATA_DIR, fetch_arcgis_layer, fetch_json, write_grid_points

SOURCE = {
    "name": "2020 Census blocks, population (TIGERweb)",
    "publisher": "U.S. Census Bureau",
    "url": "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Tracts_Blocks/MapServer/2",
}

GRID_FOLDER = "population_blocks"
CHECK_FILE = "population_blocks/index.json"

# The 2020 Census counts do not change; check once a year in case the
# Census Bureau moves or corrects the service.
REFRESH_DAYS = 365

# The date the 2020 Census counts describe (Census Day).
DATA_DATE = "2020-04-01"

# Missouri's state code in Census data is 29.
MISSOURI_STATE_CODE = "29"

# Only blocks where people live (POP100 is the total population count).
WHERE = f"STATE='{MISSOURI_STATE_CODE}' AND POP100 > 0"

# The service allows large pages; 10,000 blocks is about 1 MB per request.
PAGE_SIZE = 10000

# Columns in each grid square file (lat and lon must come first).
FIELDS = ["lat", "lon", "pop"]

# 5 decimal places is about 1 meter, the contract's standard precision.
COORDINATE_DECIMALS = 5


def build():
    """Download Missouri census blocks with people and save them as grid squares."""
    print("Population blocks: counting Missouri blocks with people")
    expected = fetch_json(SOURCE["url"] + "/query", {
        "where": WHERE, "returnCountOnly": "true", "f": "json",
    })["count"]
    print(f"Population blocks: {expected:,} blocks to download")

    records = fetch_arcgis_layer(
        SOURCE["url"],
        where=WHERE,
        out_fields="OBJECTID,INTPTLAT,INTPTLON,POP100",
        page_size=PAGE_SIZE,
        as_geojson=False,  # the interior point is in the fields; no outline needed
    )
    if len(records) != expected:
        raise RuntimeError(f"Downloaded {len(records):,} blocks but the service reports {expected:,}.")

    rows = []
    for record in records:
        # The interior point is stored as text such as "+38.9573176".
        lat = round(float(record["INTPTLAT"]), COORDINATE_DECIMALS)
        lon = round(float(record["INTPTLON"]), COORDINATE_DECIMALS)
        rows.append([lat, lon, int(record["POP100"])])

    folder = write_grid_points(GRID_FOLDER, FIELDS, rows, SOURCE)
    add_data_date(DATA_DIR / CHECK_FILE, DATA_DATE)

    total = sum(row[2] for row in rows)
    print(f"Population blocks: saved {len(rows):,} blocks, {total:,} people, in {folder.name}/")
    return {"file": CHECK_FILE, "records": len(rows), **SOURCE}


def add_data_date(path, data_date):
    """Add the date the data describe to a saved file's metadata block."""
    with open(path, encoding="utf-8") as f:
        document = json.load(f)
    document["metadata"]["data_date"] = data_date
    with open(path, "w", encoding="utf-8") as f:
        json.dump(document, f, separators=(",", ":"))
