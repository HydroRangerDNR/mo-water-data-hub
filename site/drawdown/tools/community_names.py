"""Keeps a public supply well's system name only when DNR lists it as a community water system (a town, district or subdivision).
Stores, taverns, camps and farms with their own public well keep their point on the map but lose the name."""
import glob, json, re, urllib.parse, urllib.request
URL = "https://gis.dnr.mo.gov/host/rest/services/water/PubDrinkingWaterWells_SWA/MapServer/0/query"
def ask(**k):
    return json.load(urllib.request.urlopen(URL, urllib.parse.urlencode({"f": "json", **k}).encode(), timeout=120))
rows, last = [], 0
while True:                                                    # read the layer in pages
    got = [f["attributes"] for f in ask(where=f"OBJECTID>{last}", outFields="OBJECTID,NAME_SYS,D_PWS_FED_TYPE_CD_SYS", orderByFields="OBJECTID", returnGeometry="false").get("features", [])]
    if not got: break
    rows += got; last = got[-1]["OBJECTID"]
key = lambda t: re.sub(r"[^a-z0-9]", "", (t or "").lower())
types = {}
for r in rows: types.setdefault(key(r["NAME_SYS"]), set()).add((r["D_PWS_FED_TYPE_CD_SYS"] or "").strip())
print(len(rows), "wells;", {t: sum(t in v for v in types.values()) for t in set().union(*types.values())})
community = {n for n, t in types.items() if t & {"C", "Community", "COMMUNITY", "Community Water System"}}
kept = dropped = 0
kinds = json.load(open("app/data/wells/index.json"))["kinds"]
for path in glob.glob("app/data/wells/*_*.json"):
    s = json.load(open(path)); names = {}
    for i, n in s["name"].items():
        if kinds[s["kind"][int(i)]] == "public_supply":
            if key(re.split(r", well", n, flags=re.I)[0]) in community: names[i] = n; kept += 1
            else: dropped += 1
        else: names[i] = n
    if names != s["name"]: s["name"] = names; json.dump(s, open(path, "w"), separators=(",", ":"))
print("names kept", kept, "removed", dropped)
