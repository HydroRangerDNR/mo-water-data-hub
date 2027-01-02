"""
Private well records in published files: the part of the privacy check that looks for them.

A Missouri DNR state reference number (MO and eight digits) is the key to a well owner's name and address in DNR's
well service, and four decimals of latitude and longitude point at a house. The hub publishes neither for a private
well (pipeline/sources/water_wells.py: no record ids, 3 decimals). Public water supply wells (DNR's "PW" numbers) and
observation wells are public records with their places (DEC-70) and are left alone.

Four looks, each reported by file and count, never by the id or the place:
1. The well squares of Drawdown (site/drawdown/data/wells/<row>_<col>.json, one list per column, kinds named in
   index.json): every record that is not a public supply or observation well must have an opaque id
   (w<row>_<col>_<n>, written by site/drawdown/tools/make_public_wells.py) and at most 3 decimals.
2. Every text file under site/ and docs/: no state reference number anywhere (data, code, tests, reports, notes).
3. Every other JSON file under site/ and docs/: an object with a latitude and a longitude that is a record of an
   existing well (an id with a well depth, casing, water level or yield, or a private well kind) and is not a public
   record (a public supply well, an EIA plant or an observation well, by id or kind) must give its place to at most
   3 decimals and must not carry a reference number as its id. A proposed well in a run's inputs is not a record.
4. One place per well across the site. The hub's own well layer (site/data/water_wells/, rows of lat, lon, type,
   depth, water level, yield and year) publishes the same Missouri certified home, high-yield and multi-family wells
   as the Drawdown squares. When a Drawdown record matches hub records that all sit at one place (same kind, depth,
   water level, yield and year, within MATCH_DEGREES of its published place on both axes), it must give that same
   place. Two different 3-decimal places for one well pin it to a band about 5 m wide, though each file alone passes
   look 1. (site/drawdown/tools/make_public_wells.py applies the same rule; this look is written separately so it
   checks the generator's output instead of trusting it.)
history_problems runs looks 1, 2 and 4 on file versions in commits not yet pushed (scripts/checks/privacy.py part 6).
"""

import json
import re
from decimal import Decimal

WELLS_DIR = "site/drawdown/data/wells/"
SQUARE = re.compile(r"^site/drawdown/data/wells/-?\d+_-?\d+\.json$")
# MO and eight digits, not inside a longer word or number. (Public water system ids are MO and seven digits, and
# observation well ids are "MO005-..." site numbers; neither matches.)
REFERENCE_NUMBER = re.compile(r"(?<![A-Za-z0-9])MO\d{8}(?!\d)")
OPAQUE_ID = re.compile(r"^w\d+_\d+_\d+$")
# Public records with their places: DNR public water supply wells (PW...), EIA power plants (EIA...) and observation
# wells by their USGS site numbers ("USGS-375907091432201", "MO005-371548093144701", "AR008-...").
PUBLIC_ID = re.compile(r"^(PW|EIA)\S*$|^USGS-\d+$|^[A-Z]{2}\d{3}-\d+$")
MOST_DECIMALS = 3
TEXT_TYPES = (".html", ".htm", ".js", ".mjs", ".css", ".json", ".geojson", ".md", ".txt", ".svg", ".csv", ".py")
LAT_KEYS, LON_KEYS = ("lat", "latitude"), ("lon", "lng", "longitude")
WELL_KEYS = ("depth_ft", "casing_ft", "water_ft", "water_level_ft", "yield_gpm")
PRIVATE_KINDS = ("domestic", "high_yield", "multi_family", "other", "Domestic", "High Yield", "Multi-Family")
SKIP_PARTS = ("vendor", "fonts", "basemap", "node_modules", "__pycache__")
HUB_WELLS = "site/data/water_wells/"
HUB_KINDS = {"Domestic": "domestic", "High Yield": "high_yield", "Multi-Family": "multi_family"}
CERTIFIED_SOURCE = "Missouri DNR certified wells"
# The same well in both layers: equal measurements and places this close on both axes (a well's two 3-decimal places
# are at most 0.001 apart; the rest is a margin for floating point).
MATCH_DEGREES = 0.0011


def decimals(value):
    """How many decimals a JSON number was written with (trailing zeros do not count). None for a non-number."""
    if isinstance(value, bool) or not isinstance(value, (int, Decimal)):
        return None
    if isinstance(value, int):
        return 0
    exponent = value.normalize().as_tuple().exponent
    return max(0, -exponent) if isinstance(exponent, int) else None


def is_public(well_id, kind):
    return bool(PUBLIC_ID.match(str(well_id or ""))) or kind == "observation"


def too_fine(*values):
    return any((decimals(v) or 0) > MOST_DECIMALS for v in values if v is not None)


def scanned(name):
    return name.startswith(("site/", "docs/")) and not any(p in SKIP_PARTS for p in name.split("/"))


def read_json(path):
    """A JSON file with every decimal number kept as written (Decimal), or None when it is not JSON."""
    try:
        return json.loads(path.read_text(encoding="utf-8"), parse_float=Decimal)
    except (OSError, UnicodeDecodeError, ValueError):
        return None


def square_problems(name, data, kinds):
    """What is wrong with one well square: a list of sentences."""
    if not isinstance(data, dict) or not all(isinstance(data.get(k), list) for k in ("id", "lat", "lon", "kind")):
        return [f"{name}: not a well square (no id, lat, lon and kind lists)."]
    keyed = fine = 0
    for i, well_id in enumerate(data["id"]):
        k = data["kind"][i]
        kind = kinds[k] if isinstance(k, int) and 0 <= k < len(kinds) else None
        if is_public(well_id, kind):
            continue
        if not OPAQUE_ID.match(str(well_id)):
            keyed += 1
        if too_fine(data["lat"][i], data["lon"][i]):
            fine += 1
    out = []
    if keyed:
        out.append(f"{name}: {keyed} private well record(s) keep a record id instead of an opaque id "
                   "(run site/drawdown/tools/make_public_wells.py).")
    if fine:
        out.append(f"{name}: {fine} private well record(s) give a place with more than {MOST_DECIMALS} decimals "
                   "(run site/drawdown/tools/make_public_wells.py).")
    return out


def as_number(value):
    """A measurement as a plain number for comparing (Decimal 200.0 and int 200 are equal), or None."""
    return None if value is None or isinstance(value, bool) else float(value)


def same_well_key(kind, depth, water, yield_gpm, year):
    return kind, as_number(depth), as_number(water), as_number(yield_gpm), as_number(year)


def load_hub(root):
    """The hub's well layer as {same_well_key: [(lat, lon), ...]}, or None when the layer is not in this copy."""
    folder = root / HUB_WELLS
    if not (folder / "index.json").is_file():
        return None
    hub = {}
    for path in sorted(folder.glob("*_*.json")):
        data = read_json(path)
        for row in (data or {}).get("rows", []) if isinstance(data, dict) else []:
            if isinstance(row, list) and len(row) == 7 and row[2] in HUB_KINDS:
                lat, lon, kind, depth, water, yield_gpm, year = row
                hub.setdefault(same_well_key(HUB_KINDS[kind], depth, water, yield_gpm, year), []).append(
                    (float(lat), float(lon)))
    return hub


def cross_layer_problems(name, data, kinds, sources, hub):
    """(problems, matched): Drawdown private records that match one place in the hub's layer but give another."""
    if not isinstance(data, dict) or not all(isinstance(data.get(k), list) for k in ("id", "lat", "lon", "kind")):
        return [], 0
    columns = ("depth_ft", "water_ft", "yield_gpm", "year", "source")
    if not all(isinstance(data.get(c), list) for c in columns):
        return [], 0
    differ = matched = 0
    for i, well_id in enumerate(data["id"]):
        k, src = data["kind"][i], data["source"][i]
        kind = kinds[k] if isinstance(k, int) and 0 <= k < len(kinds) else None
        source = sources[src] if isinstance(src, int) and 0 <= src < len(sources) else None
        if is_public(well_id, kind) or source != CERTIFIED_SOURCE or kind not in HUB_KINDS.values():
            continue
        lat, lon = as_number(data["lat"][i]), as_number(data["lon"][i])
        if lat is None or lon is None:
            continue
        key = same_well_key(kind, data["depth_ft"][i], data["water_ft"][i], data["yield_gpm"][i], data["year"][i])
        places = {p for p in hub.get(key, ()) if abs(p[0] - lat) <= MATCH_DEGREES and abs(p[1] - lon) <= MATCH_DEGREES}
        if len(places) != 1:
            continue
        matched += 1
        hub_lat, hub_lon = places.pop()
        if round(hub_lat - lat, 6) or round(hub_lon - lon, 6):
            differ += 1
    if not differ:
        return [], matched
    return [f"{name}: {differ} private well record(s) match one well in the hub's well layer ({HUB_WELLS}) but give a "
            "different place; side by side the two places pin the well closer than either file "
            "(run site/drawdown/tools/make_public_wells.py)."], matched


HISTORY_LINES = 20   # one line per file version, then a count, so a long history does not bury the other checks


def history_problems(versions, kinds, sources=None, hub=None):
    """
    Looks 1, 2 and 4 (4 against the hub's layer as it is now) on (path, text) versions from commits not yet pushed. Pushing a branch publishes every commit on it,
    so a reference number or a fine private place removed in a later commit is still published by the push.
    """
    found = []
    for path, text in versions:
        what = []
        numbers = len(REFERENCE_NUMBER.findall(text))
        if numbers:
            what.append(f"{numbers} Missouri DNR state well reference number(s)")
        if SQUARE.match(path) and kinds is not None:
            try:
                data = json.loads(text, parse_float=Decimal)
            except ValueError:
                data = None
            problems = square_problems(path, data, kinds)
            if hub is not None and isinstance(sources, list):
                problems += cross_layer_problems(path, data, kinds, sources, hub)[0]
            for problem in problems:
                if "not a well square" not in problem:
                    what.append(problem.split(": ", 1)[1].split(" (run ")[0])
        if what:
            found.append(f"{path} (a version in a commit not yet on GitHub): " + "; ".join(what) + ".")
    if not found:
        return []
    more = len(found) - HISTORY_LINES
    lines = found[:HISTORY_LINES] + ([f"... and {more} more file versions like these."] if more > 0 else [])
    return lines + [f"{len(found)} file versions in commits not yet on GitHub hold private well records. Pushing would "
                    "publish them, even though the files now are clean: squash or rewrite those commits first."]


def objects(value, where="$"):
    """Every JSON object in a value, with where it is."""
    if isinstance(value, dict):
        yield where, value
        for key, item in value.items():
            yield from objects(item, f"{where}.{key}")
    elif isinstance(value, list):
        for i, item in enumerate(value):
            yield from objects(item, f"{where}[{i}]")


def first_key(obj, keys):
    return next((obj[k] for k in keys if k in obj), None)


def record_problems(name, data):
    """Private well objects with a fine place or a reference number as id, anywhere in one JSON file."""
    fine, keyed, first = 0, 0, None
    for where, obj in objects(data):
        lat, lon = first_key(obj, LAT_KEYS), first_key(obj, LON_KEYS)
        if decimals(lat) is None or decimals(lon) is None:
            continue
        kind = obj.get("kind") if isinstance(obj.get("kind"), str) else obj.get("type")
        # A record of an existing well: it has an id and a well measurement, or a private kind. A proposed well in a
        # run's inputs (it has a pumping rate) and a published test case without an id are not well records.
        has_id = "id" in obj or "record" in obj
        is_well = (has_id and any(k in obj for k in WELL_KEYS)) or kind in PRIVATE_KINDS
        if not is_well or "rate_gpd" in obj or is_public(obj.get("id", obj.get("record")), kind):
            continue
        if too_fine(lat, lon):
            fine += 1
            first = first or where
        if REFERENCE_NUMBER.search(str(obj.get("id", obj.get("record")) or "")):
            keyed += 1
            first = first or where
    out = []
    if fine:
        out.append(f"{name}: {fine} private well record(s) give a place with more than {MOST_DECIMALS} decimals "
                   f"(first at {first}).")
    if keyed:
        out.append(f"{name}: {keyed} private well record(s) carry a state reference number as their id.")
    return out


def scan(root, names):
    """(problems, counts) for the files named (paths from root). counts: what was looked at, for the summary."""
    problems, squares, texts, jsons, matched = [], 0, 0, 0, 0
    names = [n for n in names if scanned(n)]
    kinds = sources = hub = None
    if any(SQUARE.match(n) for n in names):
        index = read_json(root / WELLS_DIR / "index.json")
        kinds = index.get("kinds") if isinstance(index, dict) else None
        sources = index.get("sources") if isinstance(index, dict) else None
        if not isinstance(kinds, list):
            problems.append(f"{WELLS_DIR}index.json has no list of kinds, so the well squares cannot be checked.")
        hub = load_hub(root)
        if hub is not None and not isinstance(sources, list):
            problems.append(f"{WELLS_DIR}index.json has no list of sources, so the squares cannot be checked against "
                            "the hub's well layer.")
    for name in names:
        if not name.lower().endswith(TEXT_TYPES):
            continue
        path = root / name
        try:
            text = path.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            continue
        texts += 1
        found = len(REFERENCE_NUMBER.findall(text))
        if found:
            problems.append(f"{name}: holds {found} Missouri DNR state well reference number(s) (MO and eight digits); "
                            "a private well's reference number is never published.")
        if SQUARE.match(name):
            squares += 1
            if kinds is not None:
                data = read_json(path)
                problems.extend(square_problems(name, data, kinds))
                if hub is not None and isinstance(sources, list):
                    found, same = cross_layer_problems(name, data, kinds, sources, hub)
                    problems.extend(found)
                    matched += same
        elif name.endswith((".json", ".geojson")) and any(f'"{k}"' in text for k in WELL_KEYS + PRIVATE_KINDS):
            data = read_json(path)
            if data is not None:
                jsons += 1
                problems.extend(record_problems(name, data))
    return problems, {"squares": squares, "texts": texts, "json": jsons, "hub_matched": matched,
                      "hub_layer": hub is not None}
