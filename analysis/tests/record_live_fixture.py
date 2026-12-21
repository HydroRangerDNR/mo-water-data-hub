"""
Record the live web responses for the Sugar Creek sample site, so the tests
can run the query the same way every time without the internet.

Run by hand from the repository's top folder when the fixture needs updating:
    python -m analysis.tests.record_live_fixture
"""

import json
import sys
import urllib.request
from pathlib import Path

SITE = {"lat": 39.13274, "lon": -94.43694}
from analysis.query import trace_request_km

TRACE_KM = trace_request_km(30)  # the 30-mile default trace, with the same margin the web page uses
NLDI = "https://api.water.usgs.gov/nldi/linked-data"
OUT = Path(__file__).parent / "fixtures" / "sugar_creek_live.json"


def get(url):
    request = urllib.request.Request(url, headers={"User-Agent": "MoDNR-WRC-public-data-pilot (test fixture)"})
    with urllib.request.urlopen(request, timeout=120) as response:
        return json.loads(response.read().decode("utf-8"))


def main():
    point = f"POINT({SITE['lon']}%20{SITE['lat']})"
    comid = get(f"{NLDI}/comid/position?coords={point}")["features"][0]["properties"]["comid"]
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
        live["nwm"] = {"flow_cfs": series[-1]["flow"], "time": series[-1]["validTime"]}
    OUT.write_text(json.dumps(live), encoding="utf-8")
    print(f"Saved {OUT} (reach {comid}, {live['nldi']['reach_name']})")


if __name__ == "__main__":
    main()
