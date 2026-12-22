"""
The full survey at the second test site: a point beside the Missouri River
in Clay County (39.1269, -94.4653), 1,000,000 gallons per day, with an end
use near Wichita, Kansas (37.6872, -97.3301), and the drawdown screening
turned on.

It runs the query the way the web page does, with the real files in
site/data and the river trace replayed from fixtures/clay_county_live.json.
Parts that need a data file not yet published in site/data are skipped,
with a message naming the file.

Reference values (worked out separately, see test_scenario_engine.py):
about 6.7 miles from the site to the state line, about 148 miles from the
end use to the line, about 184 miles between them; Clay County, about 0.1
mile from the Jackson County line on the simplified county lines (about
0.17 mile on the full-resolution lines); the Kansas City gage 8.3 river
miles upstream and the Hawthorn plant 0.6 river mile upstream; 75 well
records within 10 miles; the nearest a high-yield record 0.48 mile away.
"""

import json
import time
import unittest
from pathlib import Path

from analysis import query

DATA = Path(__file__).resolve().parents[2] / "site" / "data"
FIXTURE = Path(__file__).parent / "fixtures" / "clay_county_live.json"
SITE = {"lat": 39.1269, "lon": -94.4653, "gpd": 1_000_000, "radius_mi": 2, "trace_mi": 30,
        "end_use": {"lat": 37.6872, "lon": -97.3301}, "end_use_description": "Illustrative end use",
        "months": [7, 8, 9], "transport": "not stated", "drawdown": {"enabled": True}}


def have(name):
    """True when a data file is in site/data."""
    return (DATA / name).exists()


class TestClayCountySite(unittest.TestCase):
    """One full survey run, checked part by part."""

    @classmethod
    def setUpClass(cls):
        indexes = {layer: json.loads((DATA / layer / "index.json").read_text()) for layer in query.GRID_LAYERS}
        files = query.files_needed(SITE["lat"], SITE["lon"], SITE["radius_mi"], indexes, SITE)
        data = {name: json.loads((DATA / name).read_text()) for name in files if have(name)}
        data.update({f"{layer}/index.json": index for layer, index in indexes.items()})
        live = json.loads(FIXTURE.read_text())
        for name in query.history_files_needed(data, live):
            if have(name):
                data[name] = json.loads((DATA / name).read_text())
        started = time.perf_counter()
        cls.report = json.loads(query.run_query(SITE, data, live))
        cls.seconds = time.perf_counter() - started
        cls.graphics = cls.report.get("graphics", {})
        cls.sections = {s["id"]: s for s in cls.report.get("sections", [])}

    def test_runs_in_a_few_seconds(self):
        self.assertTrue(self.report["ok"], self.report.get("problems"))
        self.assertLess(self.seconds, 10)

    def test_border_distances(self):
        points = {p["label"]: p for p in self.graphics["border"]["points"]}
        self.assertAlmostEqual(points["Withdrawal 1"]["miles_to_line"], 6.74, delta=0.1)
        self.assertTrue(points["Withdrawal 1"]["inside_missouri"])
        self.assertAlmostEqual(points["End use"]["miles_to_line"], 148.3, delta=0.8)
        self.assertFalse(points["End use"]["inside_missouri"])
        self.assertFalse(points["Withdrawal 1"]["near_threshold"])
        self.assertAlmostEqual(self.graphics["border"]["main_to_end_use_miles"], 184.3, delta=0.5)
        self.assertEqual(self.graphics["border"]["band_miles"], 30)

    def test_line_label_matches_the_file_used(self):
        approximate = self.graphics["border"]["line_approximate"]
        self.assertEqual(approximate, not have("missouri_line.geojson"))
        if approximate:
            self.assertIn("approximate, simplified line", self.graphics["border"]["note"].lower())

    def test_county_and_county_line(self):
        point = self.graphics["border"]["points"][0]
        self.assertEqual(point["county"], "Clay County")
        self.assertTrue(point["near_county_line"])
        # The county across that line, for the ruler's table.
        self.assertEqual(point["nearest_other_county"], "Jackson County")
        expected = 0.17 if have("missouri_counties_detailed.geojson") else 0.10
        self.assertAlmostEqual(point["county_line_miles"], expected, delta=0.03)

    def test_river_profile(self):
        items = {i["label"]: i for i in self.graphics["profile"]["items"]}
        self.assertEqual(self.graphics["profile"]["river_name"], "Missouri River")
        self.assertAlmostEqual(items["Missouri River at Kansas City, MO"]["river_mi"], -8.3, delta=0.3)
        self.assertAlmostEqual(items["Missouri River at Napoleon, MO"]["river_mi"], 28.6, delta=0.3)
        self.assertAlmostEqual(items["Hawthorn"]["river_mi"], -0.6, delta=0.2)
        self.assertEqual(items["Site"]["river_mi"], 0)
        miles = [i["river_mi"] for i in self.graphics["profile"]["items"]]
        self.assertEqual(miles, sorted(miles))

    def test_flow_context(self):
        flow = self.graphics["flow"]
        self.assertEqual(flow["gage_id"], "USGS-06893000")
        self.assertEqual(flow["months"], [7, 8, 9])
        self.assertAlmostEqual(flow["amount_cfs"], 1.547, places=3)
        if not have("gage_statistics.json"):
            self.assertEqual(flow["monthly"], {})
            self.skipTest("gage_statistics.json is not in site/data yet: monthly percentiles read not available")
        self.assertTrue(flow["monthly"])
        self.assertIsNotNone(flow["record_low_cfs"])

    def test_navigation_targets(self):
        if not have("navigation_targets.json"):
            self.skipTest("navigation_targets.json is not in site/data yet: targets read not available")
        self.assertIn(41000, [t["cfs"] for t in self.graphics["flow"]["targets"]])

    def test_wells_by_band(self):
        bands = self.graphics["wells_bands"]["bands"]
        self.assertEqual([b["total"] for b in bands], [1, 0, 13, 61])
        self.assertEqual(self.graphics["wells_bands"]["public_supply_by_county"]["county"], "Clay County")

    def test_drawdown_at_the_nearest_well(self):
        drawdown = self.graphics["drawdown"]
        self.assertTrue(drawdown["enabled"])
        self.assertEqual(drawdown["label"], "Screening estimate with assumed aquifer values; not a finding")
        section = drawdown["section"]
        self.assertAlmostEqual(section["distance_mi"], 0.48, delta=0.01)
        self.assertLess(section["low_ft"], section["high_ft"])
        self.assertLess(section["high_ft"], 5)  # 180 days, river boundary
        self.assertEqual(drawdown["assumptions"]["days"], 180)

    def test_evidence_board(self):
        cards = {c["cite"]: c for c in self.graphics["evidence"]}
        self.assertEqual(cards[".4(2)"]["status"], "not in public data")
        self.assertEqual(cards[".4(6)"]["status"], "staff determination")
        self.assertEqual(cards[".4(7)"]["status"], "public facts")
        self.assertIn("Clay County", cards[".4(7)"]["facts"][0]["text"])
        for card in cards.values():
            for item in card["facts"]:
                self.assertIn(item["section_id"], self.sections)
        if not have("drought_declarations.json"):
            self.assertIn("not available", cards[".12"]["facts"][0]["text"])

    def test_every_new_graphic_has_a_table(self):
        for section_id, table_id in (("scenario", "border_points"), ("river", "profile"), ("flow", "flow_context"),
                                     ("wells", "wells_bands"), ("drawdown", "drawdown_wells"),
                                     ("drawdown", "drawdown_rings"), ("evidence", "evidence")):
            tables = {t["id"] for t in self.sections[section_id]["tables"]}
            self.assertIn(table_id, tables)


if __name__ == "__main__":
    unittest.main()
