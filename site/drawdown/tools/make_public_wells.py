"""Makes the well squares in data/wells/ safe to publish. Run it after anything that rewrites those files.

    python3 site/drawdown/tools/make_public_wells.py           rewrite data/wells/ in place
    python3 site/drawdown/tools/make_public_wells.py --check   change nothing; exit 1 if a file would change

Why: the Missouri DNR state reference number of a certified well is the key to its owner's name and address in DNR's
well service, and four decimals of latitude and longitude (about 11 m) point at a house. The hub's own rule
(pipeline/sources/water_wells.py, COORDINATE_DECIMALS = 3, no record ids) holds for Plate 8 too. DEC-70 allows the
locations and names of public water supply wells, which DNR already publishes.

What it does to each square file (data/wells/<row>_<col>.json, one list per column):
  - Public water supply wells (id "PW...") and observation wells (kind "observation") keep their public id, their
    place and their name, as DNR and USGS publish them.
  - Every other record (home, high-yield, multi-family and other wells, the certified-well copies of public supply
    wells, and other states' records) loses its record id: it gets an opaque id "w<row>_<col>_<n>", where n counts
    that file's unkeyed records from 1 in file order. Its latitude and longitude are rounded to 3 decimals (about
    100 m). When rounding would carry a point across the square's edge, it is set 0.001 back inside, so every well stays
    in the square the engine opens for it. Names are kept only for the public wells.
  - One place per well across the site. The hub's own well layer (site/data/water_wells/, written nightly by
    pipeline/sources/water_wells.py) publishes the same Missouri certified home, high-yield and multi-family wells, with
    the same kind, depth, water level, yield and year, rounded once from DNR's full place. These squares were cut from
    a copy already rounded to 4 decimals, so rounding again can land 0.001 away from the hub's place. Anyone can match
    the two records by their measurements, and two different 3-decimal places for one well pin it to a band about 5 m
    wide, finer than either file. So when such a record matches hub records that all sit at one place (same kind,
    depth, water level, yield and year, within MATCH_DEGREES on both axes), it takes the hub's place as it is, with
    no edge nudge. The match is looked for at the record's place and again at its rounded place, because the privacy
    check (scripts/checks/private_wells.py, cross-layer look) matches from the published place.
  - Records are put in order by what is published (rounded place, then the measurements), so the order of a file says
    nothing about the hidden ids or the dropped decimals. The "name" lists are renumbered to match.
  - Only the columns the engine reads are kept (COLUMNS below); any other column (an owner, address or record field
    from a future copy) is dropped, and the tool says so.
data/wells/index.json gets the rule in its "privacy" entry. Running it again on its own output changes nothing.
"""
import glob
import json
import math
import os
import sys

APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WELLS = os.path.join(APP, "data", "wells")
DECIMALS = 3          # the hub's rule: pipeline/sources/water_wells.py COORDINATE_DECIMALS
STEP = 10 ** -DECIMALS
# The hub's live well layer (rows of lat, lon, type, depth_ft, water_level_ft, yield_gpm, year) and how its types are
# named in these squares. Only Missouri DNR certified wells of these three kinds are in both layers.
HUB_WELLS = os.path.join(os.path.dirname(APP), "data", "water_wells")
HUB_KINDS = {"Domestic": "domestic", "High Yield": "high_yield", "Multi-Family": "multi_family"}
CERTIFIED_SOURCE = "Missouri DNR certified wells"
# Two records are the same well when their measurements are equal and their places are this close on both axes. A
# well's two 3-decimal places differ by 0.001 at most; the 0.0001 margin covers floating point.
MATCH_DEGREES = 0.0011
# The columns the engine and the screens read (engine/wells.js wellsNear). Nothing else is published.
COLUMNS = ("id", "lat", "lon", "kind", "depth_ft", "water_ft", "yield_gpm", "casing_ft", "year", "source", "loc",
           "name", "unit", "unit_how")
PER_RECORD = tuple(c for c in COLUMNS if c != "name")
PRIVACY_NOTE = (
    "Public water supply wells (id PW...) and observation wells keep their public id, place and name. Every other "
    "record has no record id: its id is an opaque number for this file only (w<row>_<col>_<n>), and its latitude and "
    "longitude are rounded to 3 decimals (about 100 m), moved 0.001 back inside the square where rounding would cross "
    "its edge. A Missouri certified home, high-yield or multi-family well that the hub's well layer (data/water_wells) "
    "also publishes has the hub's place, so each well has one place across the site. No owner name, address or state reference number is published. Written by "
    "tools/make_public_wells.py; see data/wells/README.md.")
COLUMNS_NOTE = (
    "id (PW number for public water supply wells, the public site id for observation wells, else an opaque id for "
    "this file only), lat, lon (3 decimals for every well that is not a public supply or observation well), kind "
    "(number into kinds), depth_ft, water_ft (depth to water), yield_gpm, casing_ft (depth cased, or top of screen in "
    "Kansas), year, source (number into sources), loc (number into locations), name (only public supply and "
    "observation wells: position in the square -> name); unit is added by assign_units.py")


def square_of(lat, lon):
    """The square a point belongs to, by the rule in index.json."""
    return math.floor((lat - 35.75) * 4), math.floor((lon + 96) * 4)


def is_public(record, kinds):
    """Public supply wells by their PW number, and observation wells, are published as DNR and USGS publish them."""
    return str(record["id"]).startswith("PW") or kinds[record["kind"]] == "observation"


def rounded(value, inside):
    """value to 3 decimals; if that leaves the square (inside(value) is False), the nearest 3-decimal value that does not."""
    if value is None:
        return None
    near = round(value, DECIMALS)
    if inside(near) or not inside(value):
        return near
    for other in (round(near - STEP, DECIMALS), round(near + STEP, DECIMALS)):
        if inside(other):
            return other
    return near


def rounded_place(record, row, col):
    """The record's latitude and longitude at 3 decimals, kept in square (row, col)."""
    lat = rounded(record["lat"], lambda v: math.floor((v - 35.75) * 4) == row)
    lon = rounded(record["lon"], lambda v: math.floor((v + 96) * 4) == col)
    return lat, lon


def number(value):
    """A measurement as a comparable number (200 and 200.0 are equal), or None when it is missing."""
    return None if value is None else float(value)


def hub_key(kind, depth, water, yield_gpm, year):
    """What a well record in both layers has in common, apart from its place."""
    return kind, number(depth), number(water), number(yield_gpm), number(year)


def load_hub():
    """The hub's well layer as {hub_key: [(lat, lon), ...]}. Stops with a message if it is missing."""
    if not os.path.isfile(os.path.join(HUB_WELLS, "index.json")):
        sys.exit(f"The hub's well layer is missing ({HUB_WELLS}). It is needed so that each private well has one place "
                 "across the site; run the nightly pipeline first.")
    hub = {}
    for path in sorted(glob.glob(os.path.join(HUB_WELLS, "*_*.json"))):
        for lat, lon, kind, depth, water, yield_gpm, year in json.load(open(path, encoding="utf-8"))["rows"]:
            if kind in HUB_KINDS:
                hub.setdefault(hub_key(HUB_KINDS[kind], depth, water, yield_gpm, year), []).append((lat, lon))
    return hub


def in_both_layers(record, kinds, sources):
    """True for the records the hub's well layer also publishes: Missouri certified home, high-yield, multi-family."""
    return sources[record["source"]] == CERTIFIED_SOURCE and kinds[record["kind"]] in HUB_KINDS.values()


def hub_place(hub, record, kinds, lat, lon):
    """The hub's place for this well, when every hub record that matches it near (lat, lon) sits at one place; else None."""
    key = hub_key(kinds[record["kind"]], record["depth_ft"], record["water_ft"], record["yield_gpm"], record["year"])
    places = {(a, b) for a, b in hub.get(key, ()) if abs(a - lat) <= MATCH_DEGREES and abs(b - lon) <= MATCH_DEGREES}
    return places.pop() if len(places) == 1 else None


def public_place(record, row, col, hub, kinds, sources):
    """A private record's published place: the hub's place when the two layers hold the same well, else rounded."""
    if not in_both_layers(record, kinds, sources):
        return rounded_place(record, row, col)
    same = hub_place(hub, record, kinds, record["lat"], record["lon"])
    if same:
        return same
    place = rounded_place(record, row, col)
    return hub_place(hub, record, kinds, *place) or place


def order_key(record):
    """Sort by what is published only. Missing values first. Public ids break ties; unkeyed records tie as equals."""
    def part(value):
        return (0, 0) if value is None else (1, value)
    public_id = record["id"] if record["public"] else ""
    return tuple(part(record[c]) for c in PER_RECORD if c != "id") + (public_id,)


def read_records(data):
    """The column lists of one square as a list of records, each with its name (or None)."""
    count = len(data["id"])
    names = data.get("name") or {}
    return [dict({c: data[c][i] for c in PER_RECORD if c in data}, name=names.get(str(i))) for i in range(count)]


def public_square(data, square, kinds, sources, hub):
    """One square file, made public. Returns (new data, columns dropped, records given the hub's place)."""
    row, col = (int(x) for x in square.split("_"))
    dropped = sorted(k for k in data if k not in COLUMNS)
    records = read_records(data)
    from_hub = 0
    for r in records:
        r["public"] = is_public(r, kinds)
        if not r["public"]:
            r["lat"], r["lon"] = public_place(r, row, col, hub, kinds, sources)
            from_hub += in_both_layers(r, kinds, sources) and hub_place(hub, r, kinds, r["lat"], r["lon"]) is not None
            r["name"] = None
    records.sort(key=order_key)
    out = {c: [] for c in COLUMNS if c in data or c == "name"}
    out["name"] = {}
    unkeyed = 0
    for i, r in enumerate(records):
        if not r["public"]:
            unkeyed += 1
            r["id"] = f"w{square}_{unkeyed}"
        for c in PER_RECORD:
            if c in out:
                out[c].append(r[c])
        if r["name"] is not None:
            out["name"][str(i)] = r["name"]
    # Keep the file's own column order.
    return {c: out[c] for c in data if c in out}, dropped, from_hub


def public_index(index):
    """index.json with the privacy rule written in."""
    out = dict(index)
    out["columns"] = COLUMNS_NOTE
    out["privacy"] = PRIVACY_NOTE
    return out


def square_names():
    return sorted(os.path.basename(p)[:-5] for p in glob.glob(os.path.join(WELLS, "*_*.json")))


def main(argv):
    check = "--check" in argv
    index_path = os.path.join(WELLS, "index.json")
    index_text = open(index_path, encoding="utf-8").read()
    index = json.loads(index_text)
    kinds, sources = index["kinds"], index["sources"]
    hub = load_hub()
    changed, dropped_any, unkeyed, kept, from_hub = [], set(), 0, 0, 0
    for square in square_names():
        path = os.path.join(WELLS, f"{square}.json")
        text = open(path, encoding="utf-8").read()
        data, dropped, same = public_square(json.loads(text), square, kinds, sources, hub)
        dropped_any.update(dropped)
        from_hub += same
        unkeyed += sum(1 for i in data["id"] if i.startswith("w"))
        kept += sum(1 for i in data["id"] if not i.startswith("w"))
        new = json.dumps(data, separators=(",", ":"))
        if new != text:
            changed.append(square)
            if not check:
                open(path, "w", encoding="utf-8").write(new)
    new_index = json.dumps(public_index(index), indent=1)
    if new_index != index_text:
        changed.append("index")
        if not check:
            open(index_path, "w", encoding="utf-8").write(new_index)
    if dropped_any:
        print("Columns dropped (not published):", ", ".join(sorted(dropped_any)))
    print(f"{len(square_names())} squares: {kept:,} public supply and observation wells kept as published, "
          f"{unkeyed:,} other wells unkeyed and rounded to {DECIMALS} decimals, {from_hub:,} of them at the place the "
          "hub's well layer gives the same well.")
    if check:
        print(f"{len(changed)} files would change." if changed else "Every file is already public.")
        return 1 if changed else 0
    print(f"{len(changed)} files rewritten." if changed else "Nothing to change.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
