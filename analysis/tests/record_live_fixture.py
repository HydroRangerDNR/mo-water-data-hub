"""
Record the live web responses for a sample site, so the tests can run the
query the same way every time without the internet. It asks the same questions
as the page (js/data.js and js/survey.js liveRiverChecks, liveRiverJoins).

Run by hand from the repository's top folder when a fixture needs updating:
    python -m analysis.tests.record_live_fixture              (Sugar Creek)
    python -m analysis.tests.record_live_fixture clay_county  (the second test site)
    python -m analysis.tests.record_live_fixture --joins callaway_creek
                       (add only the places where the stream runs into a bigger
                        river to a fixture that is already there)
"""

import json
import sys
import urllib.request
from pathlib import Path

from analysis.query import trace_request_km
from analysis.trace import chain_of

# The sample sites the tests use, by name: the point.
SITES = {
    "sugar_creek": (39.13274, -94.43694),
    # The second test site: a point beside the Missouri River in Clay County.
    "clay_county": (39.1269, -94.4653),
    "jefferson_city": (38.58711, -92.17864),
    "little_osage": (38.0191, -94.2937),
    "north_of_rolla": (37.975386, -91.7611),
    # A creek that runs into the Missouri River.
    "callaway_creek": (38.625, -92.165),
    # A creek in Platte County that runs into the Missouri River above four of its power plants.
    "platte_creek": (39.185, -94.64),
    # A creek in Franklin County that runs into the Missouri River beside its largest power plant.
    "labadie_creek": (38.53, -90.84),
    # The Mississippi River, at a gage the trace service does not list.
    "new_madrid": (36.5828, -89.5328),
    # The gage on the Castor River at Zalma: the trace service puts it on a side channel of that river.
    "castor_gage": (37.14664, -90.0755),
    # The Mississippi River's gage at New Madrid: behind the levee the land drains to the Little River, miles away.
    "new_madrid_gage": (36.58261, -89.54792),
    # Three gages on springs, which the trace service never lists.
    "bennett_spring": (37.71715, -92.85757),
    "greer_spring": (36.78661, -91.34753),
    "big_spring": (36.95094, -90.99186),
    # Points at a gage: one whose measured land differs from the gage's own number, one with under 10 years of record, one on
    # a river that has run dry for a week, and one that is 8 miles from the town in its name.
    "bonhomme_gage": (38.65844, -90.6185),
    "joachim_gage": (38.12667, -90.55639),
    "north_river_gage": (39.817, -91.54603),
    "huzzah_gage": (37.97478, -91.20403),
    # Points on a river where a big spring joins between the point and a gage, one with two gages that disagree, and one 0.7 mile
    # from the stream it drains to, beside that stream's gage.
    "above_greer_spring": (36.8068, -91.3886),
    "below_bennett_spring": (37.74727, -92.85743),
    "below_big_spring": (36.9324, -90.9472),
    "below_alley_spring": (37.1573, -91.4015),
    "below_tunnel_dam": (37.9793, -92.7765),
    "huzzah_bank": (37.97478, -91.19117),
    # In a lake, where the NOAA model has no flow and its service writes -9999.
    "lake_of_the_ozarks": (38.1215, -92.806),
}
TRACE_KM = trace_request_km(30)  # the 30-mile default trace, with the same margin the web page uses
NLDI = "https://api.water.usgs.gov/nldi/linked-data"
RIVERS_ASKED = 6                 # as js/survey.js


def get(url):
    """Download one web address and read it as JSON."""
    request = urllib.request.Request(url, headers={"User-Agent": "MoDNR-WRC-public-data-pilot (test fixture)"})
    with urllib.request.urlopen(request, timeout=120) as response:
        return json.loads(response.read().decode("utf-8"))


def reaches(answer):
    """The stream reaches in an answer of the trace service, as a set of ids."""
    return {str(f["properties"]["nhdplus_comid"]) for f in answer["features"]}


def add_joins(live):
    """
    Where the site's stream runs into bigger rivers: live["river_joins"], as the
    page works it out, and live["main_stems"], the answers it is worked out from
    ({reach asked about: the traced reaches on that reach's own upstream main
    stem}), which the browser tests give to the page.
    """
    comid = str(live["nldi"]["comid"])
    down = [reach for reach, _ in chain_of(live["nldi"]["dm_flowlines"], comid)]
    stems, joins, last = {}, [], len(down)
    for _ in range(RIVERS_ASKED):
        asked = down[last - 1]
        stem = {comid} if last == 1 else reaches(get(f"{NLDI}/comid/{asked}/navigation/UM/flowlines?distance={TRACE_KM + 5:.2f}"))
        stems[asked] = [reach for reach in down if reach in stem]
        if comid in stem:
            live["river_joins"] = {"at": joins, "all": True}
            break
        last = next(i for i, reach in enumerate(down) if reach in stem)
        joins.insert(0, down[last])
    live["main_stems"] = stems


def record(lat, lon):
    """Every live answer the page would have for a site."""
    comid = get(f"{NLDI}/comid/position?coords=POINT({lon}%20{lat})")["features"][0]["properties"]["comid"]
    nav = f"{NLDI}/comid/{comid}/navigation"
    live = {"nldi": {
        "comid": comid,
        "um_flowlines": get(f"{nav}/UM/flowlines?distance={TRACE_KM:.2f}"),
        "dm_flowlines": get(f"{nav}/DM/flowlines?distance={TRACE_KM:.2f}"),
        "um_sites": get(f"{nav}/UM/nwissite?distance={TRACE_KM:.2f}"),
        "dm_sites": get(f"{nav}/DM/nwissite?distance={TRACE_KM:.2f}"),
    }}
    reach = get(f"https://api.water.noaa.gov/nwps/v1/reaches/{comid}/streamflow?series=analysis_assimilation")
    live["nldi"]["reach_name"] = reach.get("reach", {}).get("name")
    series = reach.get("analysisAssimilation", {}).get("series", {}).get("data", [])
    if series:
        live["nwm"] = {"flow_cfs": series[-1]["flow"], "time": series[-1]["validTime"], "reach_name": live["nldi"]["reach_name"]}
    gages = json.loads((Path(__file__).resolve().parents[2] / "site/data/streamgages.geojson").read_text(encoding="utf-8"))["features"]
    active = {f["properties"]["id"] for f in gages if f["properties"].get("active")}
    below = [f["properties"]["identifier"] for f in live["nldi"]["dm_sites"]["features"] if f["properties"]["identifier"] in active]
    live["same_river"] = {gage: str(comid) in reaches(get(f"{NLDI}/nwissite/{gage}/navigation/UM/flowlines?distance={TRACE_KM + 5:.2f}"))
                          for gage in below[:2]}
    live["gage_latest"] = {}
    add_joins(live)
    return live


def main():
    """Ask the services about one site, and save the answers."""
    names = [a for a in sys.argv[1:] if not a.startswith("--")] or ["sugar_creek"]
    for name in names:
        out = Path(__file__).parent / "fixtures" / f"{name}_live.json"
        if "--joins" in sys.argv:
            live = json.loads(out.read_text(encoding="utf-8"))
            add_joins(live)
        else:
            live = record(*SITES[name])
        out.write_text(json.dumps(live), encoding="utf-8")
        print(f"Saved {out} (reach {live['nldi']['comid']}, {live['nldi'].get('reach_name')}, joins {live.get('river_joins')})")


if __name__ == "__main__":
    main()
