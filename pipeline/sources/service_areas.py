"""
Source: drinking water service areas for Missouri's community water systems,
from the U.S. Environmental Protection Agency (EPA) "Community Water System
Service Area Boundaries" map.

What the data is: the area each community water system serves. That
includes city water departments, public water supply districts, private
water companies and small systems such as subdivisions and mobile home
parks. Each area carries the system's name, its public water system ID (for
example MO1010415 for Kansas City), which links it to state and federal
drinking water records, and the number of people it serves as reported to
the state and EPA.

Important: many of these boundaries are EPA estimates, not maps supplied by
the water systems. In Missouri, about three in four (959 of 1,272 in
December 2026) were drawn by EPA from indirect clues such as building
locations and the number of customer connections. The rest come from the
state, the water systems themselves or counties. An estimated boundary can miss
streets the system serves or include streets it does not.

Some areas overlap. Every area is kept; the site treats a location as
"on public water" if it falls inside any of them.

What the site uses it for: telling a visitor which public water system
likely serves a location, or that none is mapped there.

Where it comes from: a plain web request to EPA's public map service.
No key or account is needed.
"""

import json
import re
from datetime import datetime, timezone

from pipeline.common import fetch_arcgis_layer, fetch_json, write_geojson

LAYER_URL = ("https://services.arcgis.com/cJ9YHowT8TU7DUyn/arcgis/rest/services/"
             "Water_System_Boundaries/FeatureServer/0")

SOURCE = {
    "name": "Community Water System Service Area Boundaries (Missouri systems)",
    "publisher": "U.S. Environmental Protection Agency",
    "url": LAYER_URL,
}

OUTPUT_FILE = "service_areas.geojson"
CHECK_FILE = OUTPUT_FILE

# EPA revises this map from time to time; refresh every 90 days.
REFRESH_DAYS = 90

# Missouri public water system IDs start with "MO", followed by 7 digits.
MISSOURI_SYSTEMS = "PWSID LIKE 'MO%'"
PWS_ID_PATTERN = re.compile(r"^MO\d{7}$")

# Simplify outlines to about 100 m (0.001 degree) to keep the file small.
SIMPLIFY_DEGREES = "0.001"


def build():
    """Download Missouri water system service areas and save them to site/data/."""
    print("Service areas: downloading EPA community water system boundaries")
    expected = fetch_json(LAYER_URL + "/query", {
        "where": MISSOURI_SYSTEMS, "returnCountOnly": "true", "f": "json",
    })
    if "count" not in expected:
        raise RuntimeError(f"Map service did not report a count: {expected}")
    received = fetch_arcgis_layer(
        LAYER_URL,
        where=MISSOURI_SYSTEMS,
        out_fields="PWSID,PWS_Name,Population_Served_Count",
        page_size=500,
        extra_params={
            "maxAllowableOffset": SIMPLIFY_DEGREES,   # simplify outlines
            "geometryPrecision": "5",                 # 5 decimals, about 1 m
        },
    )
    # A short page from the server would look like the end of the data,
    # so check that every system arrived.
    if len(received) != expected["count"]:
        raise RuntimeError(f"Expected {expected['count']} systems but received {len(received)}")

    features = []
    for feature in received:
        props = feature.get("properties", {})
        pws_id = (props.get("PWSID") or "").strip().upper()
        population = props.get("Population_Served_Count")
        features.append({
            "type": "Feature",
            "properties": {
                "system_name": (props.get("PWS_Name") or "").strip() or None,
                "pws_id": pws_id if PWS_ID_PATTERN.match(pws_id) else None,
                # Missing values are saved as null, never 0.
                "population_served": population if isinstance(population, int) else None,
            },
            "geometry": feature.get("geometry"),
        })
    features.sort(key=lambda f: (f["properties"]["system_name"] or "", f["properties"]["pws_id"] or ""))

    path = write_geojson(OUTPUT_FILE, features, SOURCE)
    add_data_date(path, layer_update_date())
    print(f"Service areas: saved {len(features)} water systems to {path.name}")
    return {"file": OUTPUT_FILE, "records": len(features), **SOURCE}


def layer_update_date():
    """
    The date EPA last updated the map's data, as YYYY-MM-DD, read from the
    map service's description of the layer. Returns None if it is not given.
    """
    layer = fetch_json(LAYER_URL, {"f": "json"})
    milliseconds = (layer.get("editingInfo") or {}).get("dataLastEditDate")
    if not milliseconds:
        return None
    # The service gives dates as milliseconds since 1 January 1970.
    return datetime.fromtimestamp(milliseconds / 1000, tz=timezone.utc).strftime("%Y-%m-%d")


def add_data_date(path, data_date):
    """
    Add the date the data describe (here, EPA's latest update to the map) to
    the saved file's metadata block, next to the download date.
    """
    with open(path, encoding="utf-8") as f:
        document = json.load(f)
    document["metadata"]["data_date"] = data_date
    with open(path, "w", encoding="utf-8") as f:
        json.dump(document, f, separators=(",", ":"))
