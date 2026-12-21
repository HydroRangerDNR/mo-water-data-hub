"""
Phase 3 check: the Sugar Creek sample site gives the same answers as the
design mockup (Water Data Hub point query mockup, data of Dec 14, 2026).

The mockup's real records were: streamgages Missouri River above Parkville
(26.5 river miles upstream), at Kansas City (9.9 up) and at Napoleon
(27.0 down); dams Lorelei Lake #2 Dam (MO11999, 27.4 down) and Wellington
Nap D-21b (MO12001, 27.5 down); nearest observation wells Independence
(3.1 miles) and Atherton (9.8 miles); Jackson County; watershed 10300101.

Flow and water-level numbers change daily, so the test checks records, IDs
and distances, which do not. The live river trace is replayed from a
recorded copy (fixtures/sugar_creek_live.json) so the test is repeatable.
"""

import json
import unittest
from pathlib import Path

from analysis import query

DATA = Path(__file__).resolve().parents[2] / "site" / "data"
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


class TestSugarCreekMatchesMockup(unittest.TestCase):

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
        self.assertEqual(values["Stream the site drains to"], "Missouri River")

    def test_streamgages_match_mockup(self):
        expected = {"USGS-06821250": ("Upstream", 26.5), "USGS-06893000": ("Upstream", 9.9),
                    "USGS-06894650": ("Downstream", 27.0)}
        gages = {i: r for i, r in self.trace.items() if r["layer"] == "Streamgage"}
        self.assertEqual(set(gages), set(expected))
        for gage_id, (where, river_mi) in expected.items():
            self.assertEqual(gages[gage_id]["where"], where)
            self.assertAlmostEqual(gages[gage_id]["river_mi"], river_mi, delta=0.3)

    def test_dams_match_mockup(self):
        dams = {i: r for i, r in self.trace.items() if r["layer"] == "Dam"}
        self.assertEqual(set(dams), {"MO11999", "MO12001"})
        self.assertAlmostEqual(dams["MO11999"]["river_mi"], 27.4, delta=0.2)
        self.assertAlmostEqual(dams["MO12001"]["river_mi"], 27.5, delta=0.2)

    def test_observation_wells_match_mockup(self):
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
