"""
Reference check: the Sugar Creek sample site must give the same answers as
the reference values recorded for it (data of Dec 14, 2026).

The reference records are: streamgages Missouri River above Parkville
(26.5 river miles upstream), at Kansas City (9.9 up) and at Napoleon
(27.0 down); dams Lorelei Lake #2 Dam (MO11999, 27.4 down) and Wellington
Nap D-21b (MO12001, 27.5 down); nearest observation wells Independence
(3.1 miles) and Atherton (9.8 miles); Jackson County; watershed 10300101.

The data files are the saved copy (saved_data.py). Flow and water-level
numbers change with each copy, so the test checks records, IDs and distances,
which do not. The live river trace is replayed from a
recorded copy (fixtures/sugar_creek_live.json) so the test is repeatable.
"""

import json
import unittest
from pathlib import Path

from analysis import query
from analysis.tests.saved_data import DATA

FIXTURE = Path(__file__).parent / "fixtures" / "sugar_creek_live.json"
SITE = {"lat": 39.13274, "lon": -94.43694, "gpd": 1_000_000, "radius_mi": 2, "trace_mi": 30}


def run(live):
    """Run the query the way the web page does: list files, load them, run."""
    indexes = {layer: json.loads((DATA / layer / "index.json").read_text()) for layer in query.GRID_LAYERS}
    files = query.files_needed(SITE["lat"], SITE["lon"], SITE["radius_mi"], indexes)
    data = {name: json.loads((DATA / name).read_text()) for name in files if (DATA / name).exists()}
    for layer, index in indexes.items():
        data[f"{layer}/index.json"] = index
    return json.loads(query.run_query(SITE, data, live))


def rows_of(report, table_id):
    for section in report["sections"]:
        for table in section["tables"]:
            if table["id"] == table_id:
                return table["rows"]
    raise KeyError(table_id)


class TestSugarCreekMatchesReference(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.report = run(json.loads(FIXTURE.read_text()))
        cls.trace = {row["id"]: row for row in rows_of(cls.report, "trace")}

    def test_request_conversion(self):
        # 1,000,000 gallons per day / 646,317 = 1.547 cubic feet per second.
        self.assertAlmostEqual(self.report["request"]["cfs"], 1.547, places=3)

    def test_location(self):
        values = {row["item"]: row["value"] for row in rows_of(self.report, "location")}
        self.assertEqual(values["County"], "Jackson County")
        self.assertIn("10300101", values["Watershed (8-digit)"])
        self.assertEqual(values["River or stream at the point"], "The Missouri River")

    def test_streamgages_match_reference(self):
        expected = {"USGS-06821250": ("Upstream", 26.5), "USGS-06893000": ("Upstream", 9.9),
                    "USGS-06894650": ("Downstream", 27.0)}
        gages = {i: r for i, r in self.trace.items() if r["layer"] == "Streamgage"}
        self.assertEqual(set(gages), set(expected))
        for gage_id, (where, river_mi) in expected.items():
            self.assertEqual(gages[gage_id]["where"], where)
            self.assertAlmostEqual(gages[gage_id]["river_mi"], river_mi, delta=0.3)

    def test_dams_match_reference(self):
        dams = {i: r for i, r in self.trace.items() if r["layer"] == "Dam"}
        self.assertEqual(set(dams), {"MO11999", "MO12001"})
        self.assertAlmostEqual(dams["MO11999"]["river_mi"], 27.4, delta=0.2)
        self.assertAlmostEqual(dams["MO12001"]["river_mi"], 27.5, delta=0.2)

    def test_observation_wells_match_reference(self):
        wells = {row["id"]: row for row in rows_of(self.report, "obs_wells")}
        self.assertIn("MO005-390945094234001", wells)  # Independence
        self.assertAlmostEqual(wells["MO005-390945094234001"]["dist_mi"], 3.1, delta=0.1)
        self.assertIn("MO005-391236094170201", wells)  # Atherton
        self.assertAlmostEqual(wells["MO005-391236094170201"]["dist_mi"], 9.8, delta=0.1)

    def test_missouri_mainstem_shows_gavins_point(self):
        names = [row["name"] for row in rows_of(self.report, "corps")]
        self.assertTrue(any("Gavins Point" in n for n in names))

    def test_missing_trace_says_not_available_never_zero(self):
        report = run({"nldi": {"error": "The river trace service did not respond."}})
        found = {row["layer"]: row for row in rows_of(report, "found")}
        self.assertIsNone(found["Active streamgages"]["up"])
        self.assertIn("not available", " ".join(report["headline"]).lower())
        model = rows_of(report, "model")[0]
        self.assertEqual(model["value"], "not available")


if __name__ == "__main__":
    unittest.main()


class TestEdgeCases(unittest.TestCase):
    """Cases where data or a live service is missing: never a silent zero."""

    def test_point_outside_missouri_is_rejected(self):
        # Overland Park, Kansas: inside the box around Missouri, but not in a county.
        site = {**SITE, "lat": 38.98, "lon": -94.67}
        indexes = {layer: json.loads((DATA / layer / "index.json").read_text()) for layer in query.GRID_LAYERS}
        files = query.files_needed(site["lat"], site["lon"], site["radius_mi"], indexes)
        data = {name: json.loads((DATA / name).read_text()) for name in files if (DATA / name).exists()}
        data.update({f"{layer}/index.json": index for layer, index in indexes.items()})
        report = json.loads(query.run_query(site, data, {}))
        self.assertFalse(report["ok"])
        self.assertIn("inside Missouri", report["problems"][0])

    def test_missing_data_file_stops_the_query(self):
        indexes = {layer: json.loads((DATA / layer / "index.json").read_text()) for layer in query.GRID_LAYERS}
        files = query.files_needed(SITE["lat"], SITE["lon"], SITE["radius_mi"], indexes)
        data = {name: json.loads((DATA / name).read_text()) for name in files if (DATA / name).exists()}
        data.update({f"{layer}/index.json": index for layer, index in indexes.items()})
        del data["service_areas.geojson"]
        report = json.loads(query.run_query(SITE, data, {}))
        self.assertFalse(report["ok"])
        self.assertIn("service_areas.geojson", report["problems"][0])

    def test_failed_gage_list_is_not_available_not_zero(self):
        live = json.loads(FIXTURE.read_text())
        live["nldi"]["sites_failed"] = True
        live["nldi"]["um_sites"] = {"features": []}
        live["nldi"]["dm_sites"] = {"features": []}
        report = run(live)
        found = {row["layer"]: row for row in rows_of(report, "found")}
        self.assertIsNone(found["Active streamgages"]["up"])
        self.assertIsNone(found["Active streamgages"]["down"])
        self.assertIn("streamgages not available", " ".join(report["headline"]))

    def test_corps_lake_without_location_does_not_break_the_query(self):
        indexes = {layer: json.loads((DATA / layer / "index.json").read_text()) for layer in query.GRID_LAYERS}
        files = query.files_needed(SITE["lat"], SITE["lon"], SITE["radius_mi"], indexes)
        data = {name: json.loads((DATA / name).read_text()) for name in files if (DATA / name).exists()}
        data.update({f"{layer}/index.json": index for layer, index in indexes.items()})
        lakes = data["corps_reservoirs.json"]["data"]
        lakes[-1] = {**lakes[-1], "lat": None, "lon": None}
        report = json.loads(query.run_query(SITE, data, json.loads(FIXTURE.read_text())))
        self.assertTrue(report["ok"])

    def test_state_line_share_is_reported(self):
        # Downtown St. Louis with a 5-mile radius: about half the circle is in Illinois.
        site = {**SITE, "lat": 38.627, "lon": -90.199, "radius_mi": 5}
        indexes = {layer: json.loads((DATA / layer / "index.json").read_text()) for layer in query.GRID_LAYERS}
        files = query.files_needed(site["lat"], site["lon"], site["radius_mi"], indexes)
        data = {name: json.loads((DATA / name).read_text()) for name in files if (DATA / name).exists()}
        data.update({f"{layer}/index.json": index for layer, index in indexes.items()})
        report = json.loads(query.run_query(site, data, {}))
        self.assertTrue(report["ok"])
        said = [b["text"] for b in report["body"]["uses"] if "text" in b]
        self.assertTrue(any("of the search circle is in Missouri" in line for line in said), said)
        self.assertIn("Wells outside Missouri are not counted.", next(a for a in report["answers"] if a["id"] == "uses")["facts"])
