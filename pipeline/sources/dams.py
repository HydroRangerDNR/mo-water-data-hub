"""
Source: National Inventory of Dams, from the U.S. Army Corps of Engineers.

What it is used for: the site report lists the dams near a site and along
the stream below it: what each dam is for, how tall it is, how much water
its lake can hold, and its hazard class (what could happen downstream if it
failed: Low, Significant or High).

What is saved: dams in a box around Missouri (every place within about 28
miles of the state is inside it; at its corners it reaches up to about 155
miles past the state line), so a trace downstream that crosses the border
still finds them. For each dam,
the owner TYPE is kept (for example Private or Local Government), never the
owner's name.

How it is fetched: plain web requests to the Corps of Engineers' public map
service for the National Inventory of Dams, 2,000 dams at a time, asking
only for the dams inside a box around Missouri and only for the fields
listed below. No key or account is needed.
"""

import json
from datetime import datetime, timezone

from pipeline.common import fetch_arcgis_layer, fetch_json, write_geojson

SOURCE = {
    "name": "National Inventory of Dams",
    "publisher": "U.S. Army Corps of Engineers",
    "url": "https://geospatial.sec.usace.army.mil/dls/rest/services/NID/National_Inventory_of_Dams_Public_Service/FeatureServer/0",
}

OUTPUT_FILE = "dams.geojson"
CHECK_FILE = OUTPUT_FILE

# The inventory is updated through the year; download again every 30 days.
REFRESH_DAYS = 30

# The box around Missouri, as west, south, east, north (longitude and
# latitude in degrees): at least about 28 miles past the state line
# everywhere, and up to about 155 miles at its northeast corner.
AREA_BOX = (-96.3, 35.5, -88.6, 41.1)

# The only fields asked for. Owner names are not requested.
REQUESTED_FIELDS = [
    "NIDID", "NAME", "RIVER_OR_STREAM", "PURPOSES", "HAZARD_POTENTIAL",
    "NID_HEIGHT", "DAM_HEIGHT", "NORMAL_STORAGE", "MAX_STORAGE",
    "PRIMARY_OWNER_TYPE", "YEAR_COMPLETED", "DATA_UPDATED",
    "IS_ASSOCIATED_STRUCTURE", "OTHER_STRUCTURE_ID", "LATITUDE", "LONGITUDE",
]

# 5 decimal places is about 1 meter.
COORDINATE_DECIMALS = 5


def text_or_none(value):
    """Clean up a text value; blank text becomes None."""
    if value is None:
        return None
    value = str(value).strip()
    return value or None


def number_or_none(value, zero_is_real=False):
    """
    Return a number, or None when it is missing.

    A dam cannot be 0 feet tall or hold 0 acre-feet at its highest, so a 0
    in those fields means "not reported" and becomes None. Normal storage
    is different: a "dry" flood-control dam really does hold 0 acre-feet
    most of the time, so for that field a reported 0 is kept.
    """
    if value is None:
        return None
    number = float(value)
    if number < 0 or (number == 0 and not zero_is_real):
        return None
    number = round(number, 1)
    return int(number) if number == int(number) else number


# The owner categories the inventory uses. Anything else is dropped, so an
# owner's name can never slip into this field by mistake. ("Not Listed",
# the inventory's word for unknown, becomes null.)
OWNER_TYPES = ("Federal", "State", "Local Government", "Public Utility", "Private", "Tribal Government")


def owner_type_or_none(value):
    """The kind of owner (Private, Local Government, State, ...). Never a name."""
    value = text_or_none(value)
    return value if value in OWNER_TYPES else None


def build():
    """Download dams near Missouri and save them to site/data/. Returns a summary."""
    west, south, east, north = AREA_BOX
    # Select the dams inside the box by their latitude and longitude fields.
    # (A map-shape filter was tried first, but this service then returns
    # short pages, which would make the download stop early.)
    where = (f"LATITUDE >= {south} AND LATITUDE <= {north} "
             f"AND LONGITUDE >= {west} AND LONGITUDE <= {east}")

    print("Dams: counting dams in and around Missouri")
    expected = fetch_json(SOURCE["url"] + "/query", {
        "where": where, "returnCountOnly": "true", "f": "json",
    })["count"]
    print(f"Dams: downloading {expected:,} dams")
    # Each dam's location comes from its own latitude and longitude fields
    # (the same ones used to pick dams inside the box), so the map shape
    # itself is not needed.
    records = fetch_arcgis_layer(SOURCE["url"], where=where, out_fields=",".join(REQUESTED_FIELDS),
                                 as_geojson=False)
    if len(records) != expected:
        raise RuntimeError(f"Downloaded {len(records):,} dams but the service reports {expected:,}.")

    features = []
    latest_update_ms = None
    for props in records:
        lat, lon = props.get("LATITUDE"), props.get("LONGITUDE")
        if lat is None or lon is None or not props.get("NIDID"):
            continue

        # The height the inventory itself uses ("NID height"); if missing,
        # fall back to the dam height.
        height = number_or_none(props.get("NID_HEIGHT"))
        if height is None:
            height = number_or_none(props.get("DAM_HEIGHT"))

        # Some large dams have extra structures, such as saddle dikes, that
        # share the main dam's ID. The inventory names each one by adding its
        # structure number (for example AR00173S001), so the same is done
        # here and every structure keeps its own unique ID.
        nid = props["NIDID"]
        structure = text_or_none(props.get("OTHER_STRUCTURE_ID"))
        if text_or_none(props.get("IS_ASSOCIATED_STRUCTURE")) == "Yes" and structure:
            nid = nid + structure

        year = props.get("YEAR_COMPLETED")
        features.append({
            "type": "Feature",
            "properties": {
                "nid": nid,
                "name": text_or_none(props.get("NAME")),
                "river": text_or_none(props.get("RIVER_OR_STREAM")),
                "purposes": text_or_none(props.get("PURPOSES")),
                "hazard": text_or_none(props.get("HAZARD_POTENTIAL")),
                "height_ft": height,
                "normal_storage_acft": number_or_none(props.get("NORMAL_STORAGE"), zero_is_real=True),
                "max_storage_acft": number_or_none(props.get("MAX_STORAGE")),
                "owner_type": owner_type_or_none(props.get("PRIMARY_OWNER_TYPE")),
                "year": int(year) if year and int(year) > 0 else None,
            },
            "geometry": {
                "type": "Point",
                "coordinates": [round(lon, COORDINATE_DECIMALS), round(lat, COORDINATE_DECIMALS)],
            },
        })

        updated = props.get("DATA_UPDATED")
        if updated and (latest_update_ms is None or updated > latest_update_ms):
            latest_update_ms = updated

    features.sort(key=lambda f: f["properties"]["nid"])
    path = write_geojson(OUTPUT_FILE, features, SOURCE)

    # The date of the most recent update to any of these dams' records.
    if latest_update_ms:
        data_date = datetime.fromtimestamp(latest_update_ms / 1000, tz=timezone.utc).strftime("%Y-%m-%d")
        add_data_date(path, data_date)

    print(f"Dams: saved {len(features):,} dams to {path.name}")
    return {"file": OUTPUT_FILE, "records": len(features), **SOURCE}


def add_data_date(path, data_date):
    """Add the date the data describe to a saved file's metadata block."""
    with open(path, encoding="utf-8") as f:
        document = json.load(f)
    document["metadata"]["data_date"] = data_date
    with open(path, "w", encoding="utf-8") as f:
        json.dump(document, f, separators=(",", ":"))
