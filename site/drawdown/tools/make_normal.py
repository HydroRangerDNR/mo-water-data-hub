#!/usr/bin/env python3
"""
Makes data/normal/: what the water level does in a usual year in Missouri's public observation wells.

Two steps, run from the app folder:
    python3 tools/make_normal.py get  <download folder>     asks USGS for the daily records (kept, never asked for twice)
    python3 tools/make_normal.py pack <download folder>     drops bad data by the rules below and writes the small files

All depths are feet from the ground DOWN to the water, so a bigger number means LOWER water.
Source: USGS Water Data APIs, https://api.waterdata.usgs.gov (daily values, parameter 72019, depth to water below land surface).
"""
import json, math, re, subprocess, sys, time, urllib.error, urllib.parse, urllib.request
from datetime import date, datetime
from zoneinfo import ZoneInfo
from pathlib import Path

import numpy as np
from scipy.stats import norm, rankdata

APP = Path(__file__).resolve().parent.parent
API = "https://api.waterdata.usgs.gov/ogcapi/v1/collections/"
OLDER = "https://waterservices.usgs.gov/nwis/dv/"   # the older USGS service: the same records, many wells in one request
DEPTH = "72019"                                # USGS number for "depth to water, feet below land surface"
BOX = "-96.3,35.5,-88.6,41.1"                  # the same box the Hub asks for
NEAR_LINE_MI = 35                              # wells farther than this from Missouri are not used
# Kinds of daily value, best first. One kind is used for a whole well, never a mix.
KINDS = {"00003": "daily average", "00001": "deepest of the day", "31200": "one reading a day"}


# ---- step 1: get --------------------------------------------------------------------------------------------

class Busy(Exception):
    """USGS said: too many requests this hour."""


def ask(url, tries=4, plain=False):
    """One request to USGS. A failed one is tried again after a wait. "Too many requests" is respected: this service is not asked again."""
    for n in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "water-level-reader"}), timeout=180) as reply:
                return reply.read().decode() if plain else json.load(reply)
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, json.JSONDecodeError) as error:
            if isinstance(error, urllib.error.HTTPError) and error.code == 429: raise Busy(url)
            if isinstance(error, urllib.error.HTTPError) and error.code in (400, 404): raise
            wait = 20 * (n + 1); print("   waiting", wait, "s:", error, flush=True); time.sleep(wait)
    raise RuntimeError("USGS did not answer: " + url)


def ask_all(collection, **what):
    """Every record of a collection that fits, following the service's own next-page links."""
    url, found = API + collection + "/items?" + urllib.parse.urlencode({"f": "json", "limit": 50000, "skipGeometry": "true", **what}), []
    while url:
        page = ask(url); found += page["features"]
        url = next((link["href"] for link in page.get("links", []) if link.get("rel") == "next"), None); time.sleep(1)
    return found


def days_from_newer(well):
    """A well's full daily record from the newer service: rows of [day, depth, kind, series, approval, marks]."""
    rows = ask_all("daily", monitoring_location_id=well, parameter_code=DEPTH, properties="time,value,statistic_id,time_series_id,approval_status,qualifier")
    return [[p["time"][:10], p["value"], p["statistic_id"], p["time_series_id"], p["approval_status"], p["qualifier"]] for p in (r["properties"] for r in rows)]


def days_from_older(wells):
    """The same rows from the older service, for up to ten wells in one request: {well: rows}."""
    text = ask(OLDER + "?" + urllib.parse.urlencode({"format": "rdb", "sites": ",".join(w.replace("-", ":", 1) for w in wells), "startDT": "1900-01-01", "parameterCd": DEPTH, "siteStatus": "all"}), plain=True)
    found, head = {w: [] for w in wells}, []
    for line in text.splitlines():
        cells = line.split("\t")
        if line.startswith("#") or len(cells) < 5: continue
        if cells[0] == "agency_cd": head = cells; continue
        if cells[0].endswith("s") and cells[1].endswith("s"): continue            # the line of column widths
        for n in range(3, len(cells) - 1, 2):                                      # pairs of columns: value, marks
            series, _, kind = head[n].split("_")
            if cells[n] == "": continue
            marks = cells[n + 1].split(":"); number = cells[n].replace(".", "", 1).replace("-", "", 1).isdigit()
            said = [{">": "GREATERTHAN", "<": "LESSTHAN", "e": "ESTIMATED"}.get(m, m) for m in marks[1:]]
            found[f"{cells[0]}-{cells[1]}"].append([cells[2], cells[n] if number else None, kind, series, "Approved" if marks[0] == "A" else "Provisional", said or None])
    return found


def miles_outside():
    """A function that gives how many miles outside Missouri a point is (0 inside)."""
    from shapely.geometry import Point, shape
    from shapely.ops import transform, unary_union
    flat = lambda x, y, z=None: (x * 69.17 * 0.7826, y * 69.0)            # miles, true at 38.5 degrees north
    state = transform(flat, unary_union([shape(f["geometry"]).buffer(0) for f in json.loads((APP / "data/counties.geojson").read_text())["features"]]))
    return lambda lat, lon: state.distance(Point(flat(lon, lat)))


def get(folder):
    """Downloads the list of wells, their descriptions, and each well's full daily record."""
    folder.mkdir(parents=True, exist_ok=True)
    keep = lambda name, make: json.loads((folder / name).read_text()) if (folder / name).exists() else (folder / name).write_text(json.dumps(make())) and json.loads((folder / name).read_text())
    series = keep("series.json", lambda: [f["properties"] for f in ask_all("time-series-metadata", parameter_code=DEPTH, bbox=BOX) if f["properties"]["computation_period_identifier"] == "Daily"])
    ids = sorted({s["monitoring_location_id"] for s in series})

    def describe():
        """Name, place, depth and aquifer label of every well with a daily record."""
        out = {}
        for i in range(0, len(ids), 50):
            page = ask(API + "monitoring-locations/items?" + urllib.parse.urlencode({"f": "json", "limit": 500, "id": ",".join(ids[i:i + 50])})); time.sleep(1)
            for f in page["features"]: out[f["id"]] = {**f["properties"], "lon": f["geometry"]["coordinates"][0], "lat": f["geometry"]["coordinates"][1]}
        return out
    places, outside = keep("places.json", describe), miles_outside()
    near = [i for i in ids if i in places and outside(places[i]["lat"], places[i]["lon"]) <= NEAR_LINE_MI]
    print(len(ids), "wells with daily records in the box;", len(near), "in Missouri or within", NEAR_LINE_MI, "miles")
    save = lambda well, rows: (folder / f"day_{well}.json").write_text(json.dumps(rows))
    left = [w for w in near if not (folder / f"day_{w}.json").exists()]
    try:
        while left: save(left[0], days_from_newer(left[0])); print(len(left), left.pop(0), flush=True)
    except Busy:
        print("The newer service is at its hourly limit. The older one gives the same records, ten wells at a time.", flush=True)
        for i in range(0, len(left), 10):
            for well, rows in days_from_older(left[i:i + 10]).items(): save(well, rows); print(well, len(rows), flush=True)
            time.sleep(3)


# ---- step 2: pack -------------------------------------------------------------------------------------------
# The rules. Each one is counted in data/normal/index.json, so a reader can see what was left out.
SENSOR_FAULT, PAST_SENSOR = {"EQUIP", "Eqp"}, {"GREATERTHAN", "LESSTHAN"}   # USGS marks: a broken sensor; water beyond the sensor's reach. A water year with any day past the sensor is not used
STUCK_DAYS, STUCK_LEAVES_FT = 30, 0.2          # the very same reading 30 days running, with a jump at either end: a stuck sensor or a dry hole. That water year is not used. A calm well that creeps by 0.01 foot is kept
SPIKE_FT, SPIKE_TIMES = 5, 10                  # one day over 5 feet and 10 times the usual day-to-day change away from both the day before and the day after
STEP_FT, STEP_TIMES = 5, 25                    # a shift that stays: over 5 feet and 25 times the well's usual day-to-day change. The water year it is in is not used
NEW_WELL_DAYS = 730                            # readings in the two years after a well is drilled: the water is still settling, so they are not used
FULL_DAYS, MONTH_DAYS = 300, 10                # a full water year: 300 days with a reading, and at least 10 in every month
LEAST_YEARS = 5                                # full water years a well needs
OLDEST_END = "2006-10-01"                      # a record that stopped before this is over 20 years old and is not used as "usual"
TREND_YEARS = 10                               # full water years needed before a long trend is tested

# USGS code for the rock or sand a well is open to -> the tool's aquifer group. "OZ STF" = Cambrian rock, not told apart.
LABELS = {"110ALVM": "ALV", "111ALVM": "ALV", "112SDGVD": "ALV", "112DRFT": "DRF", "112PLSC": "DRF", "124WLCXG": "WLX", "211": "MCN", "325": "PEN", "330": "MIS", "331": "MIS", "338": "MIS",
          "360": "OZ", "364": "OZ", "365": "OZ", "367": "OZ", "368": "OZ", "370CMBR": "OZ STF", "371CMBRU": "OZ STF", "371EM": "OZ", "371POTS": "OZ", "371": "STF", "124": "other", "340": "other"}


def label_group(place):
    """The tool's group for a USGS aquifer label. None where USGS names no rock layer."""
    code, wide = place["aquifer_code"] or "", place["national_aquifer_code"]
    if code == "110QRNR": return {"N100GLCIAL": "DRF", "N100ALLUVL": "ALV", "N100MSRVVL": "ALV"}.get(wide)       # "Quaternary": the wider name says which
    return next((LABELS[code[:n]] for n in range(len(code), 2, -1) if code[:n] in LABELS), None)


def casing_near(place, listed):
    """Casing depth from the app's own well list: the observation well within 0.3 mile whose depth matches."""
    deep, best = place["well_constructed_depth"], (9, None)
    for o in listed:
        mi = math.hypot((o["lat"] - place["lat"]) * 69, (o["lon"] - place["lon"]) * 54.1)
        if deep and o["depth_ft"] and mi < min(0.3, best[0]) and abs(o["depth_ft"] - deep) <= max(5, 0.03 * deep): best = (mi, o["casing_ft"])
    return best[1]


def listed_wells():
    """Every observation well in the app's well files, with depth and casing."""
    index, out = json.loads((APP / "data/wells/index.json").read_text()), []
    kind = index["kinds"].index("observation")
    for square in index["squares"]:
        d = json.loads((APP / f"data/wells/{square}.json").read_text())
        out += [{k: d[k][i] for k in ("lat", "lon", "depth_ft", "casing_ft")} for i in range(len(d["id"])) if d["kind"][i] == kind]
    return out


def drilled_on(place):
    """The day a well was drilled, as a day number, or None. USGS writes 1979, 197909 or 19790926."""
    text = re.sub(r"\D", "", place["construction_date"] or "")
    return date(int(text[:4]), max(1, int(text[4:6] or 1)), 1).toordinal() if len(text) >= 4 else None


def clean(rows, deep, drilled=None):
    """
    One kind of daily reading, day by day, without the bad ones.
    Gives days (as numbers), depths, how many were dropped by each rule, the levels on days when water was past the sensor, and the days that spoil a water year.
    """
    lost, seen, spoiled, past = {"new_well": 0, "no_number_or_sensor_fault": 0, "past_the_sensor": 0, "impossible": 0, "stuck": 0, "spike": 0}, {}, [], []
    for day, value, _, _, _, marks in rows:
        when = date.fromisoformat(day).toordinal()
        if drilled and drilled <= when < drilled + NEW_WELL_DAYS: lost["new_well"] += 1; continue
        if PAST_SENSOR & set(marks or []): lost["past_the_sensor"] += 1; spoiled.append(when); past.append(float(value or 0)); continue
        if value is None or SENSOR_FAULT & set(marks or []): lost["no_number_or_sensor_fault"] += 1; continue
        if (deep and float(value) > deep + 5) or float(value) < -100: lost["impossible"] += 1; continue
        seen[when] = float(value)
    days = np.array(sorted(seen)); v = np.array([seen[d] for d in days])
    if len(v) < 60: return days, v, lost, past, spoiled
    keep, start = np.ones(len(v), bool), 0
    for i in range(1, len(v) + 1):
        if i == len(v) or v[i] != v[start]:
            leaves = max(abs(v[i] - v[start]) if i < len(v) else 0, abs(v[start] - v[start - 1]) if start else 0)
            if i - start >= STUCK_DAYS and leaves > STUCK_LEAVES_FT: keep[start + 1:i] = False; spoiled += list(days[start:i])
            start = i
    lost["stuck"] = int((~keep).sum()); days, v = days[keep], v[keep]; usual = np.median(np.abs(np.diff(v))) + 0.01
    # A spike: one day that leaps away and is back the next, with the days before and after in agreement. Water does not do that; sensors do.
    into, back, across, close = v[1:-1] - v[:-2], v[1:-1] - v[2:], np.abs(v[2:] - v[:-2]), (days[2:] - days[:-2]) == 2
    leap = np.minimum(np.abs(into), np.abs(back)); keep = np.ones(len(v), bool)
    keep[1:-1] = ~(close & (into * back > 0) & (leap > SPIKE_FT) & (leap > SPIKE_TIMES * usual) & (across < 0.1 * leap))
    lost["spike"] = int((~keep).sum()); days, v = days[keep], v[keep]
    # A step: the level shifts between one day and the next and stays, with quiet days on both sides.
    step, next_day = np.abs(np.diff(v)), np.diff(days) <= 2
    for i in np.where(next_day & (step > STEP_FT) & (step > STEP_TIMES * usual))[0]:
        before, after = v[max(0, i - 29):i + 1], v[i + 1:i + 31]
        if abs(np.median(after) - np.median(before)) > 0.7 * step[i] and np.ptp(after[:7]) < 0.3 * step[i] and np.ptp(before[-7:]) < 0.3 * step[i]: spoiled.append(int(days[i + 1])); lost["steps"] = lost.get("steps", 0) + 1
    return days, v, lost, past, spoiled


def years_of(days, v, spoiled):
    """One row for each water year (October to September): highest and lowest level with their days, how far it moved, and whether the year is full."""
    when = [date.fromordinal(int(d)) for d in days]; wy = np.array([w.year + (w.month > 9) for w in when]); month = np.array([w.month for w in when]); rows = []
    broken = {date.fromordinal(s).year + (date.fromordinal(s).month > 9) for s in spoiled}
    for y in np.unique(wy):
        on = wy == y; x, d, m = v[on], days[on], month[on]; hi, lo = int(x.argmin()), int(x.argmax())
        full = len(x) >= FULL_DAYS and min((m == k).sum() for k in range(1, 13)) >= MONTH_DAYS and y not in broken
        rows.append({"year": int(y), "high": x[hi], "high_day": int(d[hi]), "low": x[lo], "low_day": int(d[lo]), "middle": float(np.median(x)), "days": len(x), "full": bool(full), "months": [x[m == k].mean() if (m == k).any() else None for k in range(1, 13)]})
    return rows


def trend(full):
    """
    Long trend over the full years: the middle of all year-to-year slopes (Theil-Sen), in feet a year, down is plus.
    The test is Mann-Kendall, made stricter where one year is like the last (Hamed and Rao, 1998), because levels carry over from year to year.
    """
    if len(full) < TREND_YEARS: return None
    t = np.array([y["year"] for y in full], float); x = np.array([np.mean(y["months"]) for y in full]); n = len(x)
    i, j = np.triu_indices(n, 1); slope = float(np.median((x[j] - x[i]) / (t[j] - t[i]))); s = np.sign(x[j] - x[i]).sum()
    spread, rest = n * (n - 1) * (2 * n + 5) / 18, rankdata(x - slope * t); rest = rest - rest.mean(); extra = 0
    for k in range(1, n - 2):
        r = (rest[k:] * rest[:-k]).sum() / (rest * rest).sum()
        if abs(r) > 1.96 / math.sqrt(n): extra += (n - k) * (n - k - 1) * (n - k - 2) * r
    spread *= max(1, 1 + 2 * extra / (n * (n - 1) * (n - 2))); z = (s - np.sign(s)) / math.sqrt(spread); chance = float(2 * norm.sf(abs(z)))
    return {"ft_a_year": round(slope, 3), "chance": round(chance, 4), "clear": chance < 0.05}


def season(full):
    """The three months in a row that are usually lowest and usually highest, how far apart, and in how many years that held."""
    m = np.array([np.array(y["months"]) - np.mean(y["months"]) for y in full]); usual = np.median(m, axis=0); three = [np.mean([usual[(k + i) % 12] for i in range(3)]) for k in range(12)]
    low, high = int(np.argmax(three)), int(np.argmin(three)); part = lambda k: m[:, [(k + i) % 12 for i in range(3)]].mean(axis=1); held = int((part(low) > part(high)).sum())
    return {"low_from": low + 1, "high_from": high + 1, "ft": round(float(three[low] - three[high]), 2), "held": held, "of": len(full), "regular": held >= 0.8 * len(full)}


def tenth(x):
    """To a tenth of a foot, after clearing the tiny error computers make in averages."""
    return round(round(float(x), 3), 1)


def months_of(days, v):
    """Monthly highest, lowest and average level, in tenths of a foot, from the first month to the last."""
    at = np.array([(lambda w: w.year * 12 + w.month - 1)(date.fromordinal(int(d))) for d in days]); first = int(at[0]); out = [[], [], []]
    for k in range(first, int(at[-1]) + 1):
        x = v[at == k]
        for part, value in zip(out, (x.min(), x.max(), x.mean()) if len(x) else (None, None, None)): part.append(None if value is None else round(tenth(value) * 10))
    return {"from": f"{first // 12}-{first % 12 + 1:02d}", "high": out[0], "low": out[1], "mean": out[2]}


def plain_name(place):
    """The well's own name, tidied. A bare section number such as "T30N R02W 02CBA" gets its county in front."""
    name = " ".join((place["monitoring_location_name"] or place["id"]).replace("&#39;", "'").split()); name = re.sub(r"\s*(MODNR|MoDNR)?\s+Well$", "", name)
    return f"{place['county_name']} {re.sub(r' *[(].*$', '', name)}" if re.match(r"^(T?\d+[NS]|\d)", name) else name


def pack(folder):
    """Reads the kept downloads, applies the rules, and writes data/normal/index.json and one small file for each well used."""
    places, series, outside, listed = json.loads((folder / "places.json").read_text()), json.loads((folder / "series.json").read_text()), miles_outside(), listed_wells()
    near = [p for i, p in sorted(places.items()) if (folder / f"day_{i}.json").exists() and outside(p["lat"], p["lon"]) <= NEAR_LINE_MI]
    ask_rule = [{"id": p["id"], "lat": p["lat"], "lon": p["lon"], "depth_ft": p["well_constructed_depth"], "casing_ft": casing_near(p, listed)} for p in near]
    told = {r["id"]: r for r in json.loads(subprocess.run(["node", str(APP / "tools/normal_units.mjs")], input=json.dumps(ask_rule), capture_output=True, text=True, check=True).stdout)}
    iso = lambda n: date.fromordinal(int(n)).isoformat()
    wells, left_out, lost_days, how_many, newest = [], [], {}, {"readings": 0}, ""
    target = APP / "data/normal"; target.mkdir(exist_ok=True)
    for old in target.glob("*.json"): old.unlink()
    for p, rule in zip(near, ask_rule):
        name, here = plain_name(p), told[p["id"]]
        def leave(why, more=""): left_out.append({"id": p["id"], "name": name, "state": p["state_name"], "why": why, "more": more})
        # Which aquifer: the tool's rule and the USGS label must not disagree.
        label, group = label_group(p), here["group"]
        if label == "other": leave("aquifer_not_in_tool", p["aquifer_code"]); continue
        if group and label and group not in label.split(): leave("labels_disagree", f"tool {here['unit']}, USGS {p['aquifer_code']}"); continue
        if not group and label and " " not in label: group, how = label, "USGS label"
        elif group: how = "both" if label else "tool rule"
        else: leave("aquifer_not_known"); continue
        # Which kind of daily reading: the average, unless another kind has 3 or more full years beyond it.
        rows, best = json.loads((folder / f"day_{p['id']}.json").read_text()), None
        for kind in KINDS:
            some = [r for r in rows if r[2] == kind]
            if not some: continue
            days, v, lost, past, spoiled = clean(some, p["well_constructed_depth"], drilled_on(p)); years = years_of(days, v, spoiled) if len(v) else []; full = [y for y in years if y["full"]]
            if best is None or len(full) >= len(best["full"]) + 3: best = {"kind": kind, "n": len(some), "days": days, "v": v, "lost": lost, "past": past, "years": years, "full": full}
        if not best or not len(best["v"]):       # nothing came back: the list of series still says when the record stopped
            stopped = max([s["end"] or "" for s in series if s["monitoring_location_id"] == p["id"]])[:10]
            leave("record_too_old" if "" < stopped < OLDEST_END else "no_readings", stopped); continue
        end = iso(best["days"][-1]); newest = max(newest, end)
        if end < OLDEST_END: leave("record_too_old", end); continue
        if len(best["full"]) < LEAST_YEARS: leave("record_too_short", f"{len(best['full'])} full years"); continue
        days, v, full = best["days"], best["v"], best["full"]; hi, lo = int(v.argmin()), int(v.argmax()); moved = [y["low"] - y["high"] for y in full]; how_many["readings"] += best["n"]
        for k, n in best["lost"].items(): lost_days[k] = lost_days.get(k, 0) + n
        well = {"id": p["id"], "name": name, "lat": round(p["lat"], 4), "lon": round(p["lon"], 4), "state": p["state_name"], "county": (p["county_name"] or "").replace(" County", ""), "depth_ft": p["well_constructed_depth"], "casing_ft": rule["casing_ft"],
                "group": group, "unit": here["unit"] if how != "USGS label" else None, "matched_by": how, "usgs_code": p["aquifer_code"], "north": here["north"], "valley": here["valley"] if group == "ALV" else None, "under_shale": here["under_shale"] if group == "OZ" else None,
                "kind": KINDS[best["kind"]], "first": iso(days[0]), "last": end, "full_years": len(full), "swing": tenth(np.median(moved)), "swing_quiet": tenth(np.percentile(moved, 10)), "swing_wild": tenth(np.percentile(moved, 90)),
                "swing_up": tenth(np.median([(y["middle"] - y["high"]) / max(0.01, m) for y, m in zip(full, moved)]) * np.median(moved)),
                "usual": tenth(np.median(v[days > days[-1] - 1826])), "highest": tenth(v[hi]), "highest_day": iso(days[hi]), "lowest": tenth(v[lo]), "lowest_day": iso(days[lo]), "days_past_sensor": int(sum(x > v[lo] for x in best["past"])), "past_sensor_ft": tenth(max(best["past"])) if best["past"] and max(best["past"]) > v[lo] else None, "trend": trend(full), "season": season(full)}
        wells.append(well)
        years = [[y["year"], tenth(y["high"]), iso(y["high_day"]), tenth(y["low"]), iso(y["low_day"]), y["days"], int(y["full"])] for y in best["years"]]
        (target / f"{p['id']}.json").write_text(json.dumps({"id": p["id"], "year_columns": ["water_year", "high_ft", "high_day", "low_ft", "low_day", "days", "full"], "years": years, "months": months_of(days, v)}, separators=(",", ":")))
    why = {}
    for w in left_out: why[w["why"]] = why.get(w["why"], 0) + 1
    index = {"made": datetime.now(ZoneInfo("America/Chicago")).date().isoformat(), "newest_reading": newest, "source": "U.S. Geological Survey, Water Data for the Nation: daily depth to water below land surface (parameter 72019), wells of USGS and the Missouri Geological Survey", "link": "https://waterdata.usgs.gov/monitoring-location/{id}/",
             "units": "feet from the ground down to the water; a bigger number is lower water; monthly values in tenths of a foot", "wells_read": len(near), "wells_used": len(wells), "left_out": why, "readings": how_many["readings"], "readings_dropped": lost_days, "left_out_wells": left_out, "wells": wells}
    (target / "index.json").write_text(json.dumps(index, separators=(",", ":")))
    print(json.dumps({k: v for k, v in index.items() if k not in ("wells", "left_out_wells")}, indent=1))


if __name__ == "__main__":
    step, folder = sys.argv[1], Path(sys.argv[2])
    get(folder) if step == "get" else pack(folder)
