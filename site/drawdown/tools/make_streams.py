"""Packs the streamgage facts behind "How does that amount compare with the streams?" into data/streams/.

Run:  python3 tools/make_streams.py <folder of the public data hub> <folder for downloads> <nhd3.json>
Downloads are kept in the second folder, so a second run asks the USGS for nothing. That folder also holds tohuc.json, the code of the
watershed each watershed drains into (USGS Watershed Boundary Dataset). nhd3.json is the USGS river network that data/rivers was made from.

What it makes
  index.json          every gage used, with its low flows, and a box around each river basin
  basin_<code>.json   the small watersheds of one river basin, each with the gages downstream of it, in order

Where each number comes from
  driest week in ten years (7Q10)  worked out here from the USGS approved daily record, the way USGS SIR 2013-5090 does it
  usual August flow                the middle of every approved August daily flow on record
  dry August flow                  one approved August day in ten is at or below it
"""
import concurrent.futures, gzip, json, pathlib, re, sys, time, urllib.error, urllib.request
import numpy as np
from scipy import stats
from shapely.geometry import shape, LineString, Point
from shapely.strtree import STRtree
from shapely.validation import make_valid

HUB, DOWNLOADS = pathlib.Path(sys.argv[1]) / "site" / "data", pathlib.Path(sys.argv[2])
OUT = pathlib.Path(__file__).resolve().parent.parent / "data" / "streams"
DAILY = "https://waterservices.usgs.gov/nwis/dv/?format=rdb&parameterCd=00060&statCd=00003&startDT=1900-01-01&sites="
MIN_YEARS = 10               # fewest whole years behind a low flow or an August flow

# Gages below a large dam: only the record after the dam was finished counts (years from the National Inventory of Dams).
# Clearwater: the Corps of Engineers gives 1948. Missouri River, and the Mississippi below it: from 1968, after the Corps of Engineers' upstream reservoirs had filled (October 1967).
MAIN_STEM = (1968, "the upstream Missouri River dams")
AFTER_DAM = {
    **{f"USGS-{n}": MAIN_STEM for n in ("06813500", "06818000", "06893000", "06895500", "06906500", "06909000", "06934500", "06935965", "07010000", "07020500", "07022000")},
    **{f"USGS-{n}": (1980, "Harry S. Truman Dam") for n in ("06926000", "06926080", "06926510")},
    **{f"USGS-{n}": (1970, "Stockton Dam") for n in ("06919020", "06919900")},
    **{f"USGS-{n}": (1962, "Pomme de Terre Dam") for n in ("06921350", "06921500")},
    **{f"USGS-{n}": (1984, "Clarence Cannon Dam") for n in ("05507800", "05508000")},
    **{f"USGS-{n}": (1970, "Rathbun Dam") for n in ("06904500", "06905500")},
    **{f"USGS-{n}": (1964, "the White River dams") for n in ("07057370", "07060500", "07074500")},
    **{f"USGS-{n}": (1941, "Pensacola Dam") for n in ("07190500", "07191500")},
    **{f"USGS-{n}": (1980, "Smithville Dam") for n in ("06821150", "06821190")},
    "USGS-06906200": (1979, "Long Branch Dam"), "USGS-07194500": (1965, "Keystone Dam"), "USGS-07039500": (1942, "Wappapello Dam"), "USGS-07062500": (1949, "Clearwater Dam"), "USGS-07063000": (1949, "Clearwater Dam"),
}
ODD_NAMES = {"USGS-07061290": ("East Fork Black River", "below Lower Taum Sauk Reservoir"), "USGS-06893820": ("Little Blue River", "at Lees Summit Road in Independence"),
             "USGS-06930060": ("Big Piney River", "below Fort Leonard Wood"), "USGS-06916600": ("Marais des Cygnes River", "near the Kansas state line"),
             "USGS-06909950": ("Petite Saline Creek", "at Highway U near Boonville"), "USGS-06819500": ("One Hundred and Two River", "at Maryville"), "USGS-06820410": ("One Hundred and Two River", "near Bolckow")}


def ask(url, name, tries=4):
    """Gets one address as text and keeps it. A "not found" answer is kept as an empty file."""
    path = DOWNLOADS / name
    if path.exists():
        return path.read_text(encoding="utf-8")
    path.parent.mkdir(parents=True, exist_ok=True)
    for attempt in range(tries):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": "water-data-reader/1.0", "Accept-Encoding": "gzip"})
            with urllib.request.urlopen(request, timeout=120) as reply:
                body = reply.read()
                if reply.headers.get("Content-Encoding") == "gzip":
                    body = gzip.decompress(body)
            text = body.decode("utf-8", "replace")
            path.write_text(text, encoding="utf-8")
            return text
        except urllib.error.HTTPError as error:
            if error.code in (400, 404):
                path.write_text("", encoding="utf-8")
                return ""
        except Exception:
            pass
        time.sleep(3 * (attempt + 1))
    print("  no answer:", url)
    return None


def many(work, items, workers):
    """Runs one download per item, a few at a time, and returns the answers in order."""
    with concurrent.futures.ThreadPoolExecutor(workers) as pool:
        return list(pool.map(work, items))


def load(name):
    """Reads one file of the public data hub."""
    return json.loads((HUB / name).read_text(encoding="utf-8"))


def missouri_watersheds():
    """The small watersheds (12-digit) that touch Missouri: code, name, river basin code, shape."""
    state = make_valid(shape(load("missouri_outline.geojson")["features"][0]["geometry"]))
    found = []
    for feature in load("watersheds_huc12.geojson")["features"]:
        area = make_valid(shape(feature["geometry"]))
        if area.intersects(state) and area.intersection(state).area > 1e-6:
            found.append({**feature["properties"], "shape": area, "rings": feature["geometry"]["coordinates"]})
    return found


def lines_of(reach):
    """A river reach as a list of lines, whichever way the USGS service gave it."""
    return reach["xy"] if reach["t"] == "MultiLineString" else [reach["xy"]]


class RiverNetwork:
    """The USGS river network, joined end to start, with every gage set on the reach it measures."""

    def __init__(self, reaches, gages):
        self.reaches = [r for r in reaches if r["totdasqkm"]]
        spot = lambda p: (round(p[0], 5), round(p[1], 5))
        self.first = [spot(lines_of(r)[0][0]) for r in self.reaches]
        self.last = [spot(lines_of(r)[-1][-1]) for r in self.reaches]
        leaving = {}
        for i, start in enumerate(self.first):
            leaving.setdefault(start, []).append(i)
        # Where a river splits, the water is followed along the same river first, then along the main branch.
        def below(i):
            choices = leaving.get(self.last[i], [])
            return max(choices, key=lambda j: (self.reaches[j]["levelpathi"] == self.reaches[i]["levelpathi"], self.reaches[j]["divergence"] != 2, self.reaches[j]["totdasqkm"]), default=None)
        self.below = [below(i) for i in range(len(self.reaches))]
        self.starts = STRtree([Point(p) for p in self.first])
        self.gages_on = {}
        shapes = [LineString([p[:2] for line in lines_of(r) for p in line]) for r in self.reaches]
        tree = STRtree(shapes)
        for g in gages:
            place, drains = shape(g["geometry"]), g["properties"]["drainage_sqmi"]
            # A reach fits when it drains about as much land as the gage. Side channels of a wide river count too.
            fits = [i for i in tree.query(place.buffer(0.03)) if drains is None or 0.82 < self.reaches[i]["totdasqkm"] / 2.59 / drains < 1.22]
            fits.sort(key=lambda i: shapes[i].distance(place))
            near = 0.02 if (drains or 0) > 8000 else 0.004
            for n, i in enumerate(fits):
                away = shapes[i].distance(place)
                if away < near or (n == 0 and away < 0.02):
                    self.gages_on.setdefault(i, []).append(g["properties"]["id"])

    def gages_down_from(self, area):
        """Gages on the river from the outlet of one small watershed downward, in order. None when no mapped river leaves it."""
        leaving = [i for i in self.starts.query(area, predicate="contains") if not area.contains(Point(self.last[i]))]
        if not leaving:
            return None
        at, seen, found = max(leaving, key=lambda i: self.reaches[i]["totdasqkm"]), set(), []
        while at is not None and at not in seen:
            seen.add(at)
            found += [g for g in self.gages_on.get(at, []) if g not in found]
            at = self.below[at]
        return found


    def streams_by_basin(self, sheds):
        """The larger streams (order 4 and up) of every river basin, thinned for a small map: line width and points."""
        area, basins = STRtree([s["shape"] for s in sheds]), {s["huc8"]: {} for s in sheds}
        for i, r in enumerate(self.reaches):
            if r["streamorde"] >= 4:
                for n in area.query(Point(self.first[i]), predicate="within")[:1]:
                    basins[sheds[n]["huc8"]].setdefault(r["levelpathi"], []).append(r)
        return {code: [self.thin_line(reaches) for reaches in rivers.values()] for code, rivers in basins.items()}

    @staticmethod
    def thin_line(reaches):
        """One river of a basin as [line width, points], from its reaches put in order from the top down."""
        reaches.sort(key=lambda r: -r["hydroseq"])
        line = LineString([p[:2] for r in reaches for part in lines_of(r) for p in part]).simplify(0.003)
        return [{4: 0.8, 5: 1.2, 6: 1.8}.get(reaches[-1]["streamorde"], 2.4), [[round(x, 3), round(y, 3)] for x, y in line.coords]]


def all_routes(sheds, network):
    """The gages below every small watershed. A watershed with no gage found takes the answer of the one it drains into."""
    routes, into = {s["huc12"]: network.gages_down_from(s["shape"]) for s in sheds}, json.loads((DOWNLOADS / "tohuc.json").read_text())
    for code in [c for c, r in routes.items() if not r]:
        at, steps = code, 0
        while not routes.get(at) and at in into and steps < 40:
            at, steps = into[at][0], steps + 1
        routes[code] = routes.get(at) or []
    return routes


def daily_record(gage):
    """The whole approved daily flow record of one gage: dates and cubic feet a second."""
    text = ask(DAILY + gage.replace("USGS-", ""), f"daily/{gage}.txt")
    days, flows = [], []
    for line in (text or "").splitlines():
        part = line.split("\t")
        if len(part) < 5 or part[0] != "USGS" or not part[4].startswith("A"):
            continue
        try:
            flows.append(float(part[3])); days.append(part[2])
        except ValueError:
            continue                      # ice, equipment trouble: no number that day
    return np.array(days, dtype="datetime64[D]"), np.array(flows)


def yearly_lows(days, flows, first=None, last=None):
    """The lowest 7-day average flow of each whole year, April 1 to March 31. A year with a missing day is left out."""
    if not len(days):
        return [], []
    start, size = days[0], int((days[-1] - days[0]).astype(int)) + 1
    daily = np.full(size, np.nan)
    daily[(days - start).astype(int)] = flows
    week = np.full(size, np.nan)
    week[6:] = np.convolve(daily, np.ones(7) / 7, "valid")
    years, lows = [], []
    for year in range(int(str(days[0])[:4]), int(str(days[-1])[:4])):
        a = int((np.datetime64(f"{year}-04-01") - start).astype(int)); b = int((np.datetime64(f"{year + 1}-04-01") - start).astype(int))
        if a < 0 or b > size or np.isnan(daily[a:b]).any() or (first and year < first) or (last and year + 1 > last):
            continue
        years.append(year); lows.append(float(np.nanmin(week[a:b])))
    return years, lows


def one_year_in_ten(lows):
    """The flow a year's lowest week falls to or below in one year out of ten (log-Pearson Type III, as in USGS SIR 2013-5090).
    Years with no flow are counted first, then the curve is fitted to the rest."""
    lows = np.array(lows)
    wet = np.log10(lows[lows > 0])
    dry_share = 1 - len(wet) / len(lows)
    if dry_share >= 0.1:
        return 0.0
    skew = stats.skew(wet, bias=False)
    return float(10 ** (wet.mean() + stats.pearson3.ppf((0.1 - dry_share) / (1 - dry_share), skew) * wet.std(ddof=1)))


def tidy(value):
    """Three figures are as many as these flows can carry."""
    return 0.0 if value == 0 else float(f"{value:.3g}")


def plain_name(gage, name):
    """Splits "JAMES RIVER NEAR BOAZ, MO." into the stream and the spot."""
    if gage in ODD_NAMES:
        return ODD_NAMES[gage]
    name = re.sub(r",?\s*(MO|IL|IA|AR|KS|TN|KY|NE|OK)\.?$", "", name.strip(), flags=re.I)
    if name.isupper():
        name = name.title()
    for short, full in {r"\bR$": "River", r"\bR (?=near|nr|at|below)": "River ", r"\bCk?\b(?! )": "Creek", r"\bCk? (?=near|nr|at|below)": "Creek ", r"\bTrib\.": "Tributary", r"\bRd\b\.?": "Road", r"\bHwy\b": "Highway", r"\bFt\. ": "Fort ", r"\bLn\b": "Lane"}.items():
        name = re.sub(short, full, name, flags=re.I if len(short) > 6 else 0)
    parts = re.split(r"\s+(near|at|above|below|nr|bl|ab|north of|in)\s+", name, maxsplit=1, flags=re.I)
    if len(parts) < 3:
        return name, ""
    word = {"nr": "near", "bl": "below", "ab": "above"}.get(parts[1].lower(), parts[1].lower())
    rest = re.sub(r"\bnr\b", "near", re.sub(r"\bbl\b", "below", parts[2]))
    return parts[0], f"{word} {rest}"


def gage_facts(properties, spot):
    """Everything the app shows about one gage except today's flow, which it reads from data/conditions.json."""
    gage, dam = properties["id"], AFTER_DAM.get(properties["id"])
    days, flows = daily_record(gage)
    if dam:
        keep = days >= np.datetime64(f"{dam[0]}-01-01"); days, flows = days[keep], flows[keep]
    years, lows = yearly_lows(days, flows)
    august = days.astype("datetime64[M]").astype(int) % 12 == 7
    august_years = np.unique(days[august].astype("datetime64[Y]").astype(int) + 1970)
    river, place = plain_name(gage, properties["name"])
    return {
        "river": river, "spot": place, "lat": round(spot.y, 4), "lon": round(spot.x, 4), "drains_sqmi": properties["drainage_sqmi"], "basin": properties["huc8"], "in_missouri": properties["in_missouri"],
        "low": {"cfs": tidy(one_year_in_ten(lows)), "years": len(lows), "from": years[0], "to": years[-1] + 1, "lowest": tidy(min(lows))} if len(lows) >= MIN_YEARS else None,
        "august": {"middle": tidy(np.median(flows[august])), "dry": tidy(np.percentile(flows[august], 10)), "years": len(august_years), "from": int(august_years[0]), "to": int(august_years[-1])} if len(august_years) >= MIN_YEARS else None,
        "after_dam": {"year": dam[0], "name": dam[1]} if dam else None
    }


def build():
    """Writes index.json and one file for each river basin."""
    sheds, gages = missouri_watersheds(), {}
    network = RiverNetwork(json.loads(pathlib.Path(sys.argv[3]).read_text()), load("streamgages.geojson")["features"])
    routes, streams = all_routes(sheds, network), network.streams_by_basin(sheds)
    on_a_route = {g for r in routes.values() for g in r}
    used = [f for f in load("streamgages.geojson")["features"] if f["properties"]["in_missouri"] or f["properties"]["id"] in on_a_route]
    many(daily_record, [f["properties"]["id"] for f in used], 6)               # fills the download folder, a few gages at a time
    for f in used:
        gages[f["properties"]["id"]] = gage_facts(f["properties"], shape(f["geometry"]))
    basin_names = {f["properties"]["huc8"]: f["properties"]["name"] for f in load("watersheds_huc8.geojson")["features"]}
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob("*.json"):
        old.unlink()
    basins = {}
    for code in sorted({s["huc8"] for s in sheds}):
        rows = []
        for s in (s for s in sheds if s["huc8"] == code):
            own = [g for g, f in gages.items() if s["shape"].contains(Point(f["lon"], f["lat"]))]
            down = [g for g in routes[s["huc12"]] if g in gages and g not in own]
            rows.append({"code": s["huc12"], "name": s["name"], "own": own, "down": down, "rings": [[[round(x, 4), round(y, 4)] for x, y in ring] for ring in s["rings"]]})
        xs = [x for r in rows for ring in r["rings"] for x, _ in ring]; ys = [y for r in rows for ring in r["rings"] for _, y in ring]
        basins[code] = {"name": basin_names.get(code, ""), "box": [min(xs), min(ys), max(xs), max(ys)]}
        (OUT / f"basin_{code}.json").write_text(json.dumps({"code": code, "name": basins[code]["name"], "watersheds": rows, "streams": streams[code]}, separators=(",", ":")), encoding="utf-8")
    index = {
        "made": time.strftime("%Y-%m-%d"),
        "source": "U.S. Geological Survey: approved daily flows (National Water Information System), watershed boundaries (Watershed Boundary Dataset) and river network (NHDPlus Version 2)",
        "low": "Driest week in ten years (7Q10): the lowest 7-day average flow expected in about one year out of ten. Worked out for this tool from every whole year of the USGS approved daily record, with the method of USGS SIR 2013-5090.",
        "august": "Usual August flow: the middle of all approved August daily flows. Dry August flow: one August day in ten is at or below it.",
        "basins": basins, "gages": gages}
    (OUT / "index.json").write_text(json.dumps(index, separators=(",", ":")), encoding="utf-8")
    print(len(sheds), "watersheds,", len(basins), "basins,", len(gages), "gages;", sum(g["low"] is not None for g in gages.values()), "with a low flow,",
          sum(g["august"] is not None for g in gages.values()), "with an August flow;", sum(not s_down for s_down in routes.values()), "watersheds with no gage downstream")


if __name__ == "__main__":
    build()
