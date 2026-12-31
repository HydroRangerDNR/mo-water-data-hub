#!/usr/bin/env python3
"""
Makes data/pumping/: wells near a site whose average pumping rate is public, so the tool can add the drop their
pumping causes (the DNR county workbook, Start Here, step 3: "Add results for every nearby pumping well").

Run it from anywhere:
    python3 tools/make_pumping.py <download folder>

The download folder keeps what was fetched, so a second run asks no one for anything. Delete a file there to fetch it
again. Needs Python 3.9 or newer (standard library only) and the `pdftotext` program (poppler-utils) to read the census.

What counts as a pumping rate here: water actually pumped on an average day, as reported by the water user to a public
agency. A driller's tested yield, a pump's capacity or a system's supply capacity is what a well or system CAN do, not
what it does, so none of them is ever used as a rate. (Supply capacity is used once, only to catch entry errors: see
rate_from_census below.)

Two public sources give such rates for wells at known places (data/pumping/README.md lists every source checked):

  1. Census of Missouri Public Water Systems, 2026 edition (Missouri DNR, Public Drinking Water Branch). For each
     community water system: average daily consumption (million gallons a day) and the share of its water that is its
     own groundwater. The system's own-groundwater amount is spread evenly over its active wells, whose places come from
     DNR's public drinking water wells map (the same wells data/wells already shows). Emergency wells are left out.
  2. U.S. Energy Information Administration (EIA) thermoelectric cooling water data, through the hub's own nightly copy
     (site/data/power_plants.geojson). A plant counts only when its reported cooling water source names wells or an
     aquifer and nothing else, so the whole withdrawal is groundwater. EIA gives the plant's place, not its wells', so the
     withdrawal is placed at the plant.

Output (the same quarter-degree squares as data/wells: row = floor((lat - 35.75) * 4), col = floor((lon + 96) * 4)):
  data/pumping/index.json      sources, rules, counts, the squares that hold wells, and every system or plant left out
                               with the reason
  data/pumping/<row>_<col>.json  a list of wells, each { id, label, lat, lon, gpm, period, source, system,
                               wells_sharing, aquifer, unit, depth_ft, casing_ft, placed, why, shares }; gpm is
                               null (and why says the reason) for the wells of a system whose census average cannot be
                               used; shares lists each system's part when one well is listed under two systems
  A well outside the app's squares (south of 35.75 degrees north or west of 96 degrees west) is left out and listed.
No owner names, addresses or local names are saved: labels are the public water system's name and well number (as
data/wells shows them) or the plant's public EIA name.
"""
import json
import math
import re
import subprocess
import sys
import urllib.request
from datetime import date
from pathlib import Path

APP = Path(__file__).resolve().parent.parent                 # site/drawdown
HUB_PLANTS = APP.parent / "data" / "power_plants.geojson"     # the hub's nightly EIA copy
OUT = APP / "data" / "pumping"

CENSUS_EDITION = 2026
CENSUS_URL = "https://dnr.mo.gov/sites/dnr/files/vfc/2026/03/main/2026%20CENSUS.pdf"
CENSUS_PAGE = "https://dnr.mo.gov/water/what-were-doing/reports/census-public-systems"
WELLS_LAYER = "https://gis.dnr.mo.gov/host/rest/services/water/PubDrinkingWaterWells_SWA/MapServer/0"
PAGE_SIZE = 2000                                               # the most records the wells map gives in one reply
GALLONS_PER_MGD = 1_000_000
MINUTES_PER_DAY = 1440
NO_VALUE = -9999                                               # the wells map's mark for "not recorded"

SOURCES = [
    {"id": 0, "title": f"Census of Missouri Public Water Systems, {CENSUS_EDITION} edition",
     "publisher": "Missouri Department of Natural Resources, Public Drinking Water Branch",
     "link": CENSUS_PAGE, "file": CENSUS_URL,
     "period": f"average daily consumption as listed in the {CENSUS_EDITION} census (the census does not say which months it covers)",
     "what": "average daily consumption and source water shares for each community water system; spread evenly over the "
             "system's active wells from the Missouri DNR public drinking water wells map",
     "wells_map": WELLS_LAYER},
    {"id": 1, "title": "U.S. Energy Information Administration thermoelectric cooling water data",
     "via": "the hub's nightly copy, site/data/power_plants.geojson (eia.gov itself is not asked by this tool)",
     "publisher": "U.S. Energy Information Administration",
     "link": "https://www.eia.gov/electricity/data/water/",
     "period": None,                                           # filled in from the hub file's water_year
     "what": "average daily cooling water withdrawal for plants whose only reported source is wells or an aquifer; "
             "placed at the plant, because EIA does not give the wells' places"},
]


# ---- fetching ---------------------------------------------------------------------------------------------------

def fetch(url, path):
    """Downloads url into path once. A file already there is used as it is."""
    if path.exists() and path.stat().st_size > 0:
        return path
    request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (water data hub pumping file builder)"})
    with urllib.request.urlopen(request, timeout=300) as reply:
        path.write_bytes(reply.read())
    print("  fetched", url, flush=True)
    return path


def census_text(folder):
    """The census as plain text, laid out in columns the way the printed tables are."""
    pdf = fetch(CENSUS_URL, folder / f"census_{CENSUS_EDITION}.pdf")
    text = folder / f"census_{CENSUS_EDITION}.txt"
    if not text.exists():
        try:
            subprocess.run(["pdftotext", "-layout", str(pdf), str(text)], check=True, capture_output=True)
        except FileNotFoundError:
            sys.exit("pdftotext is not installed. Install poppler-utils (for example: apt-get install poppler-utils).")
    return text.read_text(encoding="utf-8", errors="replace")


def public_wells(folder):
    """Every record on DNR's public drinking water wells map, as plain dictionaries with lat and lon."""
    count_url = WELLS_LAYER + "/query?where=1%3D1&returnCountOnly=true&f=json"
    total = json.loads(fetch(count_url, folder / "wells_count.json").read_text())["count"]
    rows = []
    for offset in range(0, total, PAGE_SIZE):
        url = (WELLS_LAYER + "/query?where=1%3D1&outFields=*&f=json&outSR=4326&orderByFields=OBJECTID"
               f"&resultOffset={offset}&resultRecordCount={PAGE_SIZE}")
        page = json.loads(fetch(url, folder / f"wells_{offset}.json").read_text())
        for feature in page["features"]:
            if feature.get("geometry"):
                rows.append({**feature["attributes"], "lon": feature["geometry"]["x"], "lat": feature["geometry"]["y"]})
    if len(rows) != total:
        print(f"  note: the wells map says {total} records; {len(rows)} came back with a place", flush=True)
    return rows


# ---- reading the census ------------------------------------------------------------------------------------------

# Heading words of the community system tables, left to right. The three "Pct Pur" columns are purchased surface
# water, purchased groundwater and purchased groundwater under the influence of surface water.
SHARE_COLUMNS = ["pct_surface", "pct_ground", "pct_ground_under_influence", "pct_bought_surface", "pct_bought_ground",
                 "pct_bought_under_influence"]
FIRST_COLUMNS = ["Year", "Operator", "Owner", "Population", "Service"]
LAST_COLUMNS = {"Supply": "supply_mgd", "Avg Daily": "avg_daily_mgd", "Finished": "storage_mg"}
SYSTEM_LINE = re.compile(r"^\s*(MO\d{7})\s+([A-Z][A-Z .'-]*?)\s{2,}(\S.*)$")
PAGE_FURNITURE = re.compile(r"^(-\s*\d+\s*-|City Water Systems|Water District Systems|"
                            r"Subdivision, Mobile Home Park.*|System ID Number.*)$")


def column_centers(heading):
    """Where each column sits on a heading line (the middle of its heading words). None if the line is not a heading."""
    centers = []
    for word in FIRST_COLUMNS:
        at = heading.find(word)
        if at < 0:
            return None
        centers.append((word, at + len(word) / 2))
    shares = list(re.finditer(r"(?:PcP)?P[cC]t \w+", heading))   # one page prints "PcPCt Pur" for "Pct Pur"
    if len(shares) != len(SHARE_COLUMNS):
        return None
    centers += [(name, (m.start() + m.end()) / 2) for name, m in zip(SHARE_COLUMNS, shares)]
    for word in LAST_COLUMNS:
        at = heading.find(word)
        if at < 0:
            return None
        centers.append((word, at + len(word) / 2))
    return centers


def number(text):
    return None if text is None else float(text.replace(",", ""))


def read_census(text):
    """
    The community water systems in the census, one dictionary each.
    The tables are read by position: each value goes to the column whose heading sits nearest above it, because a blank
    cell (often the supply capacity) would shift a plain split by spaces.
    """
    systems, centers, name_lines, skip = [], None, [], 0
    for line in text.splitlines():
        if "Systems that Sell Water to Other" in line:        # the community tables end here
            break
        if "Community Water System Name" in line:
            centers = column_centers(line)
            if centers is None:
                raise ValueError("A census heading line could not be read: " + line.strip())
            skip, name_lines = 2, []                           # the two heading lines under it
            continue
        if skip:
            skip -= 1
            continue
        found = SYSTEM_LINE.match(line)
        if not found:
            words = line.strip()
            if words and not PAGE_FURNITURE.match(words):
                name_lines.append(words)                       # a long name runs over two lines
            continue
        pws_id, county, rest = found.groups()
        values = {}
        for token in re.finditer(r"\S+", rest):
            middle = found.start(3) + (token.start() + token.end()) / 2
            column = min(centers, key=lambda c: abs(c[1] - middle))[0]
            if column in values:
                raise ValueError(f"Two values fell in one column for {pws_id}: {line.strip()}")
            values[column] = token.group(0)
        system = {"pws_id": pws_id, "name": " ".join(name_lines), "county": county.strip(),
                  "population": number(values.get("Population"))}
        for column in SHARE_COLUMNS:
            system[column] = number(values.get(column)) or 0.0
        for heading, key in LAST_COLUMNS.items():
            system[key] = number(values.get(heading))
        systems.append(system)
        name_lines = []
    return systems


def rate_from_census(system):
    """
    The system's own groundwater pumping in gallons a day, or (None, reason) when it cannot be used.
    Own groundwater = the groundwater share plus the share of groundwater under the influence of surface water (both are
    pumped from the system's own wells). Bought water is left out: the seller pumps it, at the seller's wells.
    A reported average above the system's own supply capacity, or exactly equal to it, is left out as a likely entry
    error (an average cannot exceed what the system can supply, and an exact match suggests the capacity was copied).
    """
    share = (system["pct_ground"] + system["pct_ground_under_influence"]) / 100
    if share <= 0:
        return None, "no own groundwater"
    average = system["avg_daily_mgd"]
    if average is None or average <= 0:
        return None, "average daily consumption not available in the census"
    own = average * share
    capacity = system["supply_mgd"]
    if capacity and capacity > 0 and own > capacity:
        return None, f"own groundwater use ({own:.4f} mgd) is more than the supply capacity ({capacity:.4f} mgd); likely an entry error"
    if capacity and capacity > 0 and abs(average - capacity) < 1e-9:
        return None, "average daily consumption equals the supply capacity; it may be the capacity copied"
    return own * GALLONS_PER_MGD, None


# ---- reading the EIA plants --------------------------------------------------------------------------------------

WELL_WORDS = re.compile(r"\b(wells?|aquifer|sands?)\b", re.I)
OTHER_WATER = re.compile(r"river|lake|creek|reservoir|pond|municipal|city|wastewater|treatment|NWTP|effluent|"
                         r"[;,]", re.I)
AQUIFER_UNITS = {"McNainy Aquifer": ("McNairy Aquifer (EIA writes McNainy)", "MCN")}   # EIA's spelling, as published


def groundwater_plants(plants_file):
    """
    EIA plants whose whole cooling water withdrawal is groundwater, and the plants left out with the reason.
    A source naming wells together with anything else (a river, a city supply, treated wastewater) is left out: EIA does
    not say how much comes from the wells. A city supply is counted, if at all, at that system's own wells.
    """
    data = json.loads(plants_file.read_text())
    used, left_out, years = [], [], set()
    for feature in data["features"]:
        p = feature["properties"]
        source, mgd = p.get("cooling_water_source"), p.get("withdrawal_mgd")
        if not source or not mgd or mgd <= 0 or not WELL_WORDS.search(source):
            continue
        if OTHER_WATER.search(source):
            left_out.append({"id": f"EIA{p['plant_id']}", "source_named": source,
                             "reason": "the source names wells and other water; EIA does not give the share from wells"})
            continue
        lon, lat = feature["geometry"]["coordinates"]
        aquifer, unit = AQUIFER_UNITS.get(source, (source if "aquifer" in source.lower() else None, None))
        used.append({"id": f"EIA{p['plant_id']}", "label": f"{p['name']}, wells (EIA plant {p['plant_id']})",
                     "lat": round(lat, 5), "lon": round(lon, 5), "gpm": round(mgd * GALLONS_PER_MGD / MINUTES_PER_DAY, 2),
                     "period": f"{p['water_year']} average", "source": 1, "system": None, "wells_sharing": None,
                     "aquifer": aquifer, "unit": unit, "depth_ft": None, "casing_ft": None,
                     "placed": "at the plant; EIA does not give the wells' places", "state": p.get("state")})
        years.add(p["water_year"])
    return used, left_out, sorted(years), data.get("metadata", {})


# ---- names and aquifer units already worked out in data/wells -----------------------------------------------------

def wells_already_known():
    """{id: (name, unit code)} for the public supply wells in data/wells, so labels and units match what the map shows."""
    folder = APP / "data" / "wells"
    index = json.loads((folder / "index.json").read_text())
    known = {}
    for square in index["squares"]:
        data = json.loads((folder / f"{square}.json").read_text())
        names, units = data.get("name", {}), data.get("unit")
        for i, well_id in enumerate(data["id"]):
            if well_id.startswith("PW"):
                unit = index["units"][units[i]] if units and units[i] is not None else None
                known[well_id] = (names.get(str(i)), unit)
    return known


SMALL_WORDS = {"PWS", "PWSD", "MHP", "HOA", "RV", "MO", "CWC", "LLC", "USA", "II", "III", "IV"}


def title_name(name):
    """A system name from all capitals to the way data/wells writes them ("WARSAW PWS" -> "Warsaw PWS")."""
    return " ".join(w if w in SMALL_WORDS or any(ch.isdigit() for ch in w) else w.capitalize() for w in name.split())


def system_name(system):
    """The system's name as data/wells writes names; one census row prints no name, so its ID stands in."""
    return title_name(system["name"]) or f"Public water system {system['pws_id']} (no name in the census)"


def blank(value):
    return value is None or value == NO_VALUE or (isinstance(value, str) and not value.strip())


# ---- putting it together -----------------------------------------------------------------------------------------

def square_of(lat, lon):
    return f"{math.floor((lat - 35.75) * 4)}_{math.floor((lon + 96) * 4)}"


def unique_systems(systems):
    """The census lists a few systems twice (for example under two headings). Keep the first; stop if two copies differ."""
    seen = {}
    for system in systems:
        first = seen.setdefault(system["pws_id"], system)
        if first is not system and first != system:
            raise ValueError(f"The census lists {system['pws_id']} twice with different values; check by hand.")
    return list(seen.values())


def well_record(w, system, known, gpm, reason, sharing):
    """One public water system well as written to data/pumping."""
    well_id = f"PW{w['WELLID']}"
    name, unit = known.get(well_id, (None, None))
    return {
        "id": well_id, "label": name or f"{system_name(system)}, well {w.get('WELLNUM')}",
        "lat": round(w["lat"], 5), "lon": round(w["lon"], 5), "gpm": gpm,
        "period": f"{CENSUS_EDITION} census", "source": 0, "system": system["pws_id"], "wells_sharing": sharing,
        "aquifer": None if blank(w.get("AQUIFER")) else w["AQUIFER"].strip(), "unit": unit,
        "depth_ft": None if blank(w.get("TOTDEPTH")) else w["TOTDEPTH"],
        "casing_ft": None if blank(w.get("CASEDEPTH")) else w["CASEDEPTH"],
        "placed": "at the well (DNR public drinking water wells map)", **({"why": reason} if reason else {})}


def merge_shared(records):
    """
    A well listed under two systems is one well pumping both amounts: keep one record with the usable amounts added,
    and list every system's part in shares, so each part can still be traced to its own system.
    """
    by_id = {}
    for record in records:
        part = {"system": record["system"], "gpm": record["gpm"], "wells_sharing": record["wells_sharing"]}
        first = by_id.setdefault(record["id"], record)
        if first is record:
            first["_parts"] = [part]
            continue
        first["_parts"].append(part)
        if record["gpm"] is not None:
            first["gpm"] = round((first["gpm"] or 0) + record["gpm"], 2)
            first.pop("why", None)
    for record in by_id.values():
        parts = record.pop("_parts")
        if len(parts) > 1:
            record["shares"] = parts
    return list(by_id.values())


def build(folder):
    folder.mkdir(parents=True, exist_ok=True)
    systems = unique_systems(read_census(census_text(folder)))
    wells = public_wells(folder)
    known = wells_already_known()
    plants, plants_left_out, water_years, plants_meta = groundwater_plants(HUB_PLANTS)

    active = {}
    for w in wells:
        if (w.get("STATUS") or "").strip() == "Active":
            active.setdefault(w["IPWS"], []).append(w)

    records, left_out, used, no_groundwater = [], [], set(), 0
    for system in systems:
        gallons_a_day, reason = rate_from_census(system)
        if reason == "no own groundwater":
            no_groundwater += 1
            continue
        mine = sorted(active.get(system["pws_id"], []), key=lambda w: (w.get("WELLNUM") or 0, w["WELLID"]))
        if reason is None and not mine:
            reason = "no active well for this system on the DNR public drinking water wells map"
        if reason:
            left_out.append({"id": system["pws_id"], "name": system_name(system), "reason": reason})
        else:
            used.add(system["pws_id"])
        # A left-out system's wells are still written, with gpm null and the reason, so a site near them can say that
        # pumping wells are there but have no usable public rate (never a rate of zero).
        gpm_each = None if reason else round(gallons_a_day / MINUTES_PER_DAY / len(mine), 2)
        records += [well_record(w, system, known, gpm_each, reason, len(mine)) for w in mine]
    listed = len(records)
    records = merge_shared(records)
    counts = {
        "census community systems read": len(systems),
        "systems with no own groundwater (surface or bought water only)": no_groundwater,
        "systems with own groundwater": len(used) + len(left_out),
        "systems used": len(used),
        "systems left out": len(left_out),
        "public water system wells used": sum(1 for r in records if r["gpm"] is not None),
        "public water system wells written with no usable rate (gpm null)": sum(1 for r in records if r["gpm"] is None),
        "wells listed under two systems (amounts added)": listed - len(records),
        "public drinking water wells map records": len(wells),
        "EIA plants with all cooling water from wells": len(plants),
        "EIA plants left out (wells and other water)": len(plants_left_out),
    }
    records += [{k: v for k, v in p.items() if k != "state"} for p in plants]
    return records, left_out, plants_left_out, counts, water_years, plants_meta


def inside_squares(records, plants_left_out, counts):
    """
    Keeps wells inside the app's squares (north of 35.75 degrees and east of 96 degrees west, where row and col are 0 or
    more), the same area data/wells covers. A well outside would need a file name starting with a minus sign, and no
    Missouri site looks that far. Any well left out this way is listed with the reason.
    """
    kept = []
    for record in records:
        if math.floor((record["lat"] - 35.75) * 4) >= 0 and math.floor((record["lon"] + 96) * 4) >= 0:
            kept.append(record)
        else:
            plants_left_out.append({"id": record["id"], "label": record["label"],
                                    "reason": "outside the app's squares (south of 35.75 degrees north or west of 96 degrees west)"})
    counts["wells outside the app's squares (left out)"] = len(records) - len(kept)
    counts["EIA plants written"] = sum(1 for r in kept if r["source"] == 1)
    counts["wells written"] = len(kept)
    return kept


def write(records, left_out, plants_left_out, counts, water_years, plants_meta):
    OUT.mkdir(parents=True, exist_ok=True)
    records = inside_squares(records, plants_left_out, counts)
    for old in OUT.glob("*_*.json"):                          # squares from an earlier run (any minus-sign names too)
        old.unlink()
    squares = {}
    for record in sorted(records, key=lambda r: (r["lat"], r["lon"], r["id"])):
        squares.setdefault(square_of(record["lat"], record["lon"]), []).append(record)
    for name, items in squares.items():
        (OUT / f"{name}.json").write_text(json.dumps(items, separators=(",", ":")) + "\n")
    sources = [dict(s) for s in SOURCES]
    sources[1]["period"] = f"{', '.join(map(str, water_years))} average" if water_years else "not available"
    sources[1]["hub_copy"] = {k: plants_meta.get(k) for k in ("retrieved_utc", "data_date")}
    index = {
        "made": date.today().isoformat(),
        "square": "row = floor((lat - 35.75) * 4), col = floor((lon + 96) * 4), the same squares as data/wells",
        "columns": "id, label, lat, lon, gpm (average gallons per minute), period, source (number into sources), "
                   "system (public water system ID), wells_sharing (active wells the system's amount is spread over), "
                   "aquifer (DNR's or EIA's name), unit (aquifer code from data/wells), depth_ft, casing_ft, placed, "
                   "why (only when gpm is null: the reason the system's census average is not used), "
                   "shares (only for a well listed under two systems: each system's part; gpm is their sum)",
        "rules": [
            "A rate is water actually pumped on an average day, as reported to a public agency. Tested yield, pump "
            "capacity and supply capacity are never used as rates.",
            "Public water systems: own groundwater = average daily consumption x (percent groundwater + percent "
            "groundwater under the influence of surface water) / 100; bought water is counted at the seller.",
            "That amount is spread evenly over the system's active wells; emergency wells are left out.",
            "A system is left out when its average is not available, is above its own supply capacity, or equals it. "
            "Its active wells are still listed, with gpm null and the reason in why.",
            "EIA plants count only when the reported cooling water source names wells or an aquifer and nothing else.",
        ],
        "sources": sources,
        "counts": counts,
        "squares": {name: len(items) for name, items in sorted(squares.items())},
        "left_out": {"public_water_systems": left_out, "eia_plants": plants_left_out},
    }
    (OUT / "index.json").write_text(json.dumps(index, indent=1) + "\n")
    print(f"  wrote {len(records)} wells in {len(squares)} squares to {OUT}")
    for key, value in counts.items():
        print(f"    {key}: {value}")


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    write(*build(Path(sys.argv[1]).resolve()))


if __name__ == "__main__":
    main()
