"""
Record the live web responses for a sample site, so the tests can run the
query the same way every time without the internet.

Run by hand from the repository's top folder when a fixture needs updating:
    python -m analysis.tests.record_live_fixture              (Sugar Creek)
    python -m analysis.tests.record_live_fixture clay_county  (the second test site)
"""

import json
import sys
import urllib.request
from pathlib import Path

from analysis.query import trace_request_km

# The sample sites the tests use, by name: the point and the file it is saved to.
SITES = {
    "sugar_creek": {"lat": 39.13274, "lon": -94.43694, "file": "sugar_creek_live.json"},
    # The second test site: a point beside the Missouri River in Clay County.
    "clay_county": {"lat": 39.1269, "lon": -94.4653, "file": "clay_county_live.json"},
}
TRACE_KM = trace_request_km(30)  # the 30-mile default trace, with the same margin the web page uses
NLDI = "https://api.water.usgs.gov/nldi/linked-data"


def get(url):
    """Download one web address and read it as JSON."""
    request = urllib.request.Request(url, headers={"User-Agent": "MoDNR-WRC-public-data-pilot (test fixture)"})
    with urllib.request.urlopen(request, timeout=120) as response:
        return json.loads(response.read().decode("utf-8"))


def main():
    """Ask the river trace and the National Water Model about one site, and save the answers."""
    name = sys.argv[1] if len(sys.argv) > 1 else "sugar_creek"
    site = SITES[name]
    out = Path(__file__).parent / "fixtures" / site["file"]
    point = f"POINT({site['lon']}%20{site['lat']})"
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
    out.write_text(json.dumps(live), encoding="utf-8")
    print(f"Saved {out} (reach {comid}, {live['nldi']['reach_name']})")


if __name__ == "__main__":
    main()
