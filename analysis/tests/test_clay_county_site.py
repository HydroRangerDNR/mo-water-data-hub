"""
The full survey at the second test site: a point beside the Missouri River
in Clay County (39.1269, -94.4653), 1,000,000 gallons per day, with an end
use near Wichita, Kansas (37.6872, -97.3301), and the drawdown screening
turned on.

It runs the query the way the web page does, with real files (the saved copy,
saved_data.py) and the river trace replayed from fixtures/clay_county_live.json.
Parts that need a data file not in the copy are skipped, with a message naming
the file.

Reference values (worked out separately, see test_scenario_engine.py):
about 6.7 miles from the site to the state line, 148.6 miles from the end
use to the line, 184.5 miles between them (WGS84 ellipsoid, checked with
pyproj.Geod; a round earth reads 184.3); Clay County, about 0.1
mile from the Jackson County line on the simplified county lines (about
0.17 mile on the detailed Census lines, generalized to about 10 m); the
Kansas City gage 8.3 river miles upstream and the Hawthorn plant 0.6 river
mile upstream; 75 well records within 10 miles; the nearest a high-yield
record 0.49 mile away (0.4855 on the WGS84 ellipsoid).
"""

import json
import time
import unittest
from pathlib import Path

from analysis import query
from analysis.tests.saved_data import DATA

FIXTURE = Path(__file__).parent / "fixtures" / "clay_county_live.json"
SITE = {"lat": 39.1269, "lon": -94.4653, "gpd": 1_000_000, "radius_mi": 2, "trace_mi": 30,
        "end_use": {"lat": 37.6872, "lon": -97.3301}, "end_use_description": "Illustrative end use",
        "months": [7, 8, 9], "transport": "not stated", "drawdown": {"enabled": True}}


def have(name):
    """True when a data file is in the saved copy."""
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
        self.assertAlmostEqual(points["End use"]["miles_to_line"], 148.6, delta=0.15)
        self.assertFalse(points["End use"]["inside_missouri"])
        self.assertFalse(points["Withdrawal 1"]["near_threshold"])
        self.assertAlmostEqual(self.graphics["border"]["main_to_end_use_miles"], 184.47, delta=0.02)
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
            self.skipTest("gage_statistics.json is not in the saved copy: monthly percentiles read not available")
        self.assertTrue(flow["monthly"])
        # Kansas City, checked against the full USGS daily record: the whole record's low is
        # from 1937; since the reservoir system filled (October 1967) it is 6,690 cfs in 1990.
        self.assertEqual((flow["record_low_cfs"], flow["record_low_date"]), (1500, "1937-01-10"))
        self.assertTrue(flow["record_low_label"].startswith("Lowest daily flow, whole record (1928-"))
        if not flow["regulated_record_low_cfs"]:
            self.skipTest("gage_statistics.json has no regulated block for Kansas City yet")
        self.assertEqual((flow["regulated_record_low_cfs"], flow["regulated_record_low_date"]), (6690, "1990-12-27"))
        self.assertTrue(flow["regulated_period"].startswith("1967-10-01 to "))
        self.assertTrue(flow["regulated_record_low_label"].startswith(
            "Lowest daily flow since the reservoir system filled (Oct 1967-"))
        self.assertEqual(sorted(flow["regulated_monthly"], key=int), [str(m) for m in range(1, 13)])
        # The report table shows both rows, labeled.
        items = [row["item"] for row in {t["id"]: t for t in self.sections["flow"]["tables"]}["flow_record"]["rows"]
                 if row["gage"] == "Missouri River at Kansas City, MO"]
        self.assertEqual(items[0], flow["record_low_label"])
        self.assertEqual(items[1], flow["regulated_record_low_label"])

    def test_navigation_targets(self):
        if not have("navigation_targets.json"):
            self.skipTest("navigation_targets.json is not in the saved copy: targets read not available")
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
        self.assertAlmostEqual(section["distance_mi"], 0.4855, delta=0.01)
        self.assertLess(section["low_ft"], section["high_ft"])
        self.assertLess(section["high_ft"], 5)  # 180 days, river boundary
        self.assertEqual(drawdown["assumptions"]["days"], 180)

    def test_evidence_intro(self):
        intro = self.report["evidence_intro"]
        self.assertEqual(intro["cite"], ".4")
        self.assertTrue(intro["quote"].startswith("The director shall review each water exportation permit application"))
        self.assertTrue(intro["quote"].endswith("review by the commission:"))
        self.assertEqual(intro["before"], ".4(1)")
        self.assertEqual(len(intro["covers"]), 7)

    def test_evidence_board(self):
        cards = {c["cite"]: c for c in self.graphics["evidence"]}
        self.assertEqual(cards[".4(2)"]["status"], "not in public data")
        self.assertEqual(cards[".4(6)"]["status"], "staff determination")
        self.assertEqual(cards[".4(7)"]["status"], "public facts")
        self.assertEqual(cards[".4(7)"]["status_text"], "Public facts in this report")
        self.assertEqual(cards[".4(1)"]["heading"], "Water availability: volumes and withdrawal rates")
        self.assertEqual(cards[".4(6)"]["heading"], "Conflict between out-of-state and in-state use")
        self.assertIn("Clay County", cards[".4(7)"]["facts"][0]["text"])
        # Each fact names the report section that holds it.
        for card in cards.values():
            for item in card["facts"]:
                self.assertIn(item["section_id"], ("border", "river", "uses", "groundwater", "drawdown", "drought"))
        # The page fills these three in from the drawdown run (js/survey-drawdown.js).
        self.assertEqual([f["from_drawdown"] for c in cards.values() for f in c["facts"] if "from_drawdown" in f],
                         ["capacity", "answer", "neighbors"])
        # A count of wells shows use, not supply: it is not on the water availability card.
        self.assertFalse([f for f in cards[".4(1)"]["facts"] if "on record" in (f["text"] or "")])
        self.assertIn("Projected in-state uses: not in public data.", [f["text"] for f in cards[".4(3)"]["facts"]])
        if not have("drought_declarations.json"):
            self.assertIn("not available", cards[".12"]["facts"][1]["text"])

    def test_every_new_graphic_has_a_table(self):
        for section_id, table_id in (("scenario", "border_points"), ("river", "profile"), ("surface", "gages"),
                                     ("wells", "wells_bands"), ("drawdown", "drawdown_wells"),
                                     ("drawdown", "drawdown_rings"), ("evidence", "evidence")):
            tables = {t["id"] for t in self.sections[section_id]["tables"]}
            self.assertIn(table_id, tables)


if __name__ == "__main__":
    unittest.main()
