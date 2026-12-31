"""Cuts the statewide files into quarter-degree squares so a site loads only what it needs. Run again when an input changes.

  data/place/<row>_<col>.json   counties, valley shapes, springs, sinkholes, losing streams and mapped faults that touch the square
  data/place/big_<n>.json       a long valley (Missouri River, Osage River ...) kept whole, named in every square it touches
  data/value_sources.json       the source lists behind the grid values
row = floor((lat - 35.75) * 4), col = floor((lon + 96) * 4), the same squares as data/grid, data/wells and data/rivers.

The county values (the DNR county workbook, reviewed by Missouri Geological Survey staff) are no longer written here.
They are in data/values/county_values.json, made from the workbook by pipeline/drawdown_values (build_values.py), with
the cell each number came from; engine/site.js reads that file. The older data/county_workbook.json, which this tool
used to write from a draft of the workbook, is retired."""
import glob, json, math, os
import shapely
from shapely.geometry import shape, box
APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LAB = os.environ["WATER_LAB"]; HUB = os.environ["WATER_HUB"] + "/site/data"      # the science folder and a copy of the public hub
PLACE = APP + "/data/place"; WHOLE_OVER = 12000          # a valley shape longer than this many characters gets its own file
SMALL = (",", ":")

def squares_of(geometry):
    """Names of the quarter-degree squares a shape touches."""
    w, s, e, n = geometry.bounds; shapely.prepare(geometry)
    for r in range(math.floor((s - 35.75) * 4), math.floor((n - 35.75) * 4) + 1):
        for c in range(math.floor((w + 96) * 4), math.floor((e + 96) * 4) + 1):
            if geometry.intersects(box(c / 4 - 96, r / 4 + 35.75, c / 4 - 95.75, r / 4 + 36)): yield f"{r}_{c}"

def parts(feature):
    """The separate polygons of one feature."""
    g = feature["geometry"]
    return g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]

def rounded(rings, digits):
    return [[[round(x, digits), round(y, digits)] for x, y in ring] for ring in rings]

def main():
    os.makedirs(PLACE, exist_ok=True)
    out, whole = {}, {}
    at = lambda name: out.setdefault(name, {"counties": [], "valleys": [], "big": [], "karst": [], "losing": [], "faults": []})
    for f in json.load(open(APP + "/data/counties.geojson"))["features"]:
        for name in squares_of(shapely.make_valid(shape(f["geometry"]))):
            at(name)["counties"].append(f)
    big = 0; valley_id = 0
    for f in json.load(open(APP + "/data/valleys.geojson"))["features"]:
        for rings in parts(f):
            valley_id += 1
            piece = {"type": "Feature", "id": valley_id, "properties": f["properties"], "geometry": {"type": "Polygon", "coordinates": rounded(rings, 5)}}
            text = json.dumps(piece, separators=SMALL); names = list(squares_of(shapely.make_valid(shape(piece["geometry"]))))
            if len(text) > WHOLE_OVER and len(names) > 2:
                big += 1; whole[big] = text
                for name in names: at(name)["big"].append(big)
            else:
                for name in names: at(name)["valleys"].append(piece)
    for path in glob.glob(HUB + "/karst/*_*.json"):
        for lat, lon, kind, label in json.load(open(path))["rows"]:
            at(f"{math.floor((lat - 35.75) * 4)}_{math.floor((lon + 96) * 4)}")["karst"].append([round(lat, 5), round(lon, 5), kind, label])
    for f in json.load(open(HUB + "/losing_streams.geojson"))["features"]:
        g = f["geometry"]; lines = g["coordinates"] if g["type"] == "MultiLineString" else [g["coordinates"]]
        for line in lines:
            row = {"name": f["properties"]["name"], "line": rounded([line], 5)[0]}
            for name in squares_of(shape({"type": "LineString", "coordinates": line})): at(name)["losing"].append(row)
    for f in json.load(open(LAB + "/out/fault_lines.geojson"))["features"]:
        g = f["geometry"]; lines = g["coordinates"] if g["type"] == "MultiLineString" else [g["coordinates"]]
        for line in lines:
            if len(line) < 2: continue
            row = {"name": f["properties"]["name"], "line": rounded([line], 4)[0]}
            for name in squares_of(shape({"type": "LineString", "coordinates": line})): at(name)["faults"].append(row)
    keep = {f"{name}.json" for name in out} | {f"big_{n}.json" for n in whole} | {"index.json"}
    for f in os.listdir(PLACE):
        if f not in keep: os.remove(f"{PLACE}/{f}")
    for n, text in whole.items(): open(f"{PLACE}/big_{n}.json", "w").write(text)
    for name, body in out.items(): open(f"{PLACE}/{name}.json", "w").write(json.dumps(body, separators=SMALL))
    karst_meta, losing_meta = json.load(open(HUB + "/karst/index.json"))["metadata"], json.load(open(HUB + "/losing_streams.geojson"))["metadata"]
    json.dump({"squares": sorted(out), "big": big, "karst": karst_meta, "losing_streams": losing_meta}, open(PLACE + "/index.json", "w"), separators=SMALL)
    size = [os.path.getsize(f) for f in glob.glob(PLACE + "/*")]
    print("place files", len(size), "total MB", round(sum(size) / 1e6, 1), "largest KB", max(size) // 1000, "| long valleys", big)
    sources()

def sources():
    """The numbered source lists that the grid's src_ fields point into, and the bedrock depth sources."""
    logs, drillers, model = "https://gis.dnr.mo.gov/host/rest/services/geology/well_logs/MapServer/0", "https://gis.dnr.mo.gov/host/rest/services/geology/water_wells/MapServer/1", "https://doi.org/10.5066/P9H0PQ93"
    public = {"dnr_well_logs": logs, "mo_wells": drillers, "usgs_ozark_model": model}                 # a working file is named by the public source it came from
    def pick(name):
        body = json.load(open(f"{LAB}/out/{name}.json")); old = json.load(open(APP + "/data/value_sources.json")) if os.path.exists(APP + "/data/value_sources.json") else {}
        rows = body.get("sources") or old[{"rock_values": "rock", "sand": "sand", "rock_column": "column"}[name]]
        for r in rows:
            if not r["link"].startswith("http"): r["link"] = next(link for key, link in public.items() if key in r["link"])
        return rows
    faults = [f["geometry"]["coordinates"] for f in json.load(open(LAB + "/out/fault_lines.geojson"))["features"] if f["properties"]["name"] == "Cap au Gres fault"]
    json.dump({"rock": pick("rock_values"), "sand": pick("sand"), "column": pick("rock_column"), "cap_au_gres": rounded(faults, 4), "sand_well_rule": {k: v for k, v in json.load(open(LAB + "/out/sand_well_rule.json")).items() if k in ("made", "for", "settings", "storage_by_pumping_time")}}, open(APP + "/data/value_sources.json", "w"), separators=SMALL)

if __name__ == "__main__": main()
