"""
Water well records by distance band, out to 10 miles.

The public well records (Missouri Geological Survey, public fields only)
are counted in four distance bands from the main withdrawal point, by the
well type as filed: 0 to 1, 1 to 2, 2 to 5 and 5 to 10 miles. For each type
the nearest record is listed with its depth, water level, yield and year.
Each record is also checked against the mapped river alluvium.

Public water supply wells are never placed or listed: they are counted by
county only (water_wells_public_by_county.json).

The records cover Missouri only. When the 10-mile circle reaches past the
state line, the counts cover the Missouri part only, and the report says so.
"""

from analysis.geo import features_containing, geometry_bbox
from analysis.query import grid_rows, show

WELL_BAND_MILES = 10
BANDS = ((0, 1), (1, 2), (2, 5), (5, 10))
# Well types as filed in the public records, and the key used in the results.
TYPE_KEYS = {"Domestic": "domestic", "High Yield": "high_yield", "Multi-Family": "multi_family"}
TYPE_LABELS = {"domestic": "Domestic", "high_yield": "High yield", "multi_family": "Multi-family", "other": "Other"}


def _type_key(well_type):
    """The results key for a well type as filed ("other" for any type not listed above)."""
    return TYPE_KEYS.get(well_type, "other")


def _alluvium_near(data, lat, lon, miles):
    """Only the alluvium shapes whose box comes near the circle (checking all 800+ for every well is slow)."""
    pad_lat = miles / 69.0 + 0.01
    pad_lon = pad_lat * 1.4  # a degree of longitude is about 0.77 of a degree of latitude in Missouri
    near = []
    for feature in (data.get("alluvium.geojson") or {}).get("features", []):
        if not feature.get("geometry"):
            continue
        if "_bbox" not in feature:
            feature["_bbox"] = geometry_bbox(feature["geometry"])
        west, south, east, north = feature["_bbox"]
        if east >= lon - pad_lon and west <= lon + pad_lon and north >= lat - pad_lat and south <= lat + pad_lat:
            near.append(feature)
    return near


def wells_by_band(req, data, place, border_point):
    """
    Count well records by band and type, find the nearest of each type, and
    count those in mapped alluvium. border_point is the main point's border
    result (for the state-line note).
    """
    lat, lon = req["lat"], req["lon"]
    wells = grid_rows(data, "water_wells", lat, lon, WELL_BAND_MILES)
    alluvium = _alluvium_near(data, lat, lon, WELL_BAND_MILES)
    present_types = sorted({_type_key(w["type"]) for w in wells}, key=lambda k: list(TYPE_LABELS).index(k))
    bands = []
    for low, high in BANDS:
        # A record exactly on a band edge counts in the nearer band (0 to 1 includes 1.0).
        in_band = [w for w in wells if (low < w["dist_mi"] <= high) or (low == 0 and w["dist_mi"] == 0)]
        counts = {key: 0 for key in TYPE_LABELS}
        in_alluvium = {key: 0 for key in TYPE_LABELS}
        for well in in_band:
            key = _type_key(well["type"])
            counts[key] += 1
            well["in_alluvium"] = bool(features_containing(well["lon"], well["lat"], alluvium))
            if well["in_alluvium"]:
                in_alluvium[key] += 1
        bands.append({"from_mi": low, "to_mi": high, "counts": counts, "in_alluvium": in_alluvium,
                      "total": len(in_band)})
    nearest = []
    for key in present_types:
        of_type = [w for w in wells if _type_key(w["type"]) == key]
        well = min(of_type, key=lambda w: w["dist_mi"])
        nearest.append({"type": TYPE_LABELS[key], "type_as_filed": well["type"], "dist_mi": round(well["dist_mi"], 2),
                        "depth_ft": well.get("depth_ft"), "water_level_ft": well.get("water_level_ft"),
                        "yield_gpm": well.get("yield_gpm"), "year": well.get("year"),
                        "in_alluvium": well.get("in_alluvium")})
    county = place.get("county") or {}
    public_count = ((data.get("water_wells_public_by_county.json") or {}).get("data") or {}).get(county.get("geoid"))
    crosses_line = (border_point or {}).get("miles_to_line")
    crosses_line = crosses_line is not None and crosses_line < WELL_BAND_MILES
    return {
        "bands": bands,
        "types": present_types,
        "nearest": nearest,
        "total": len(wells),
        "public_supply": {"county": county.get("name"), "count": public_count} if county.get("name") else None,
        "crosses_state_line": crosses_line,
    }


def wells_section(result, data):
    """The "Wells by distance" report section."""
    from analysis.query import source_line, table
    keys = [k for k in TYPE_LABELS if k in result["types"]] or ["domestic"]
    band_rows = []
    for band in result["bands"]:
        row = {"band": f"{band['from_mi']} to {band['to_mi']} mi"}
        for key in keys:
            row[key] = band["counts"][key]
        row["total"] = band["total"]
        row["in_alluvium"] = sum(band["in_alluvium"].values())
        band_rows.append(row)
    columns = [("band", "Distance band")] + [(k, TYPE_LABELS[k]) for k in keys] + [
        ("total", "All types"), ("in_alluvium", "In mapped alluvium")]
    public = result["public_supply"]
    notes = ["Types are shown as filed. Owner names and addresses are never shown.",
             "Public water supply wells are not placed or listed; they are counted by county only."]
    if result["crosses_state_line"]:
        notes.insert(0, "Part of the 10-mile circle lies outside Missouri; well records cover the Missouri part only.")
    summary = [f"{show(result['total'])} water well record(s) within {WELL_BAND_MILES} miles of the main withdrawal point."]
    for item in result["nearest"]:
        summary.append(f"Nearest {item['type'].lower()} record: {show(item['dist_mi'], 2)} miles "
                       f"(depth {show(item['depth_ft'], 0, 'ft')}, water level {show(item['water_level_ft'], 0, 'ft')}, "
                       f"year {item['year'] or 'not available'}).")
    if public:
        summary.append(f"Public water supply well records in {public['county']}: {show(public['count'])} (county count only).")
    return {
        "id": "wells", "title": "Wells by distance",
        "summary": summary,
        "tables": [
            table("wells_bands", f"Water well records by distance band, to {WELL_BAND_MILES} miles", columns,
                  band_rows, "No well records within 10 miles."),
            table("wells_nearest", "Nearest well record of each type",
                  [("type", "Type"), ("dist_mi", "Miles away"), ("depth_ft", "Depth (ft)"),
                   ("water_level_ft", "Water level (ft below ground)"), ("yield_gpm", "Yield (gal/min)"),
                   ("year", "Year"), ("in_alluvium", "In mapped alluvium")],
                  [{**r, "in_alluvium": "Yes" if r["in_alluvium"] else "No"} for r in result["nearest"]],
                  "No well records within 10 miles."),
            table("wells_public", "Public water supply well records (county count only)",
                  [("county", "County"), ("count", "Records")],
                  [public] if public else [], "not available"),
        ],
        "notes": notes,
        "sources": [source_line(data, "water_wells/index.json"), source_line(data, "alluvium.geojson"),
                    source_line(data, "water_wells_public_by_county.json")],
    }


def wells_graphic(result, data):
    """graphics.wells_bands (see the graphics contract)."""
    meta = (data.get("water_wells/index.json") or {}).get("metadata", {})
    note = "Types as filed in the public records: " + ", ".join(TYPE_LABELS[k] for k in result["types"]) + "." \
        if result["types"] else "No well records within 10 miles."
    if result["crosses_state_line"]:
        note += " Part of the 10-mile circle lies outside Missouri; counts cover the Missouri part only."
    return {
        "bands": [{"from_mi": b["from_mi"], "to_mi": b["to_mi"], "counts": b["counts"],
                   "in_alluvium": b["in_alluvium"], "total": b["total"]} for b in result["bands"]],
        "types": [{"key": k, "label": TYPE_LABELS[k]} for k in TYPE_LABELS if k in result["types"]],
        "nearest": result["nearest"],
        "public_supply_by_county": result["public_supply"],
        "note": note,
        "source": meta.get("source") or "Water well records, public fields only",
        "as_of": meta.get("data_date") or (meta.get("retrieved_utc") or "")[:10] or None,
    }
