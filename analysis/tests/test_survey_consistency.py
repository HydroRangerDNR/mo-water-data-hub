"""
The site survey must agree with the data tabs.

  - A lake's name, percent full and reading date in the survey are the ones
    the Lakes tab shows (both read lakes.geojson); releases come from the
    Corps reservoir file.
  - The 7Q10 that streamgages.geojson carries is never shown: it comes from
    a regional equation, not from the gage's flows (analysis/low_flow.py).
  - Dates in sentences read like the data tabs ("Dec 15, 2026").

The lake values change with each saved copy of the data (saved_data.py), so
each test reads the expected value from it instead of writing a number down.
"""

import copy
import json
import re
import unittest
from pathlib import Path

from analysis import query
from analysis.tests.saved_data import DATA

FIXTURE = Path(__file__).parent / "fixtures" / "sugar_creek_live.json"
SUGAR_CREEK = {"lat": 39.13274, "lon": -94.43694, "gpd": 1_000_000, "radius_mi": 2, "trace_mi": 30}
# Warsaw, Benton County: Truman Dam is about 2 miles away and Pomme de Terre
# Lake about 24, so both are within the 30-mile trace distance.
NEAR_TRUMAN = {"lat": 38.2431, "lon": -93.3819, "gpd": 1_000_000, "radius_mi": 2, "trace_mi": 30}
# Bagnell Dam, Miller County: Lake of the Ozarks, which a power company owns.
NEAR_BAGNELL = {"lat": 38.2, "lon": -92.63, "gpd": 1_000_000, "radius_mi": 2, "trace_mi": 30}


def load(site):
    """The data files the web page would download for this site."""
    indexes = {layer: json.loads((DATA / layer / "index.json").read_text()) for layer in query.GRID_LAYERS}
    files = query.files_needed(site["lat"], site["lon"], site["radius_mi"], indexes)
    data = {name: json.loads((DATA / name).read_text()) for name in files if (DATA / name).exists()}
    data.update({f"{layer}/index.json": index for layer, index in indexes.items()})
    return data


def survey(site, data, live=None):
    report = json.loads(query.run_query(site, data, live or {}))
    assert report["ok"], report
    return report


def table_of(report, table_id):
    for section in report["sections"]:
        for found in section["tables"]:
            if found["id"] == table_id:
                return found
    raise KeyError(table_id)


def lakes_tab(data):
    """The Lakes tab's records by lake name."""
    return {f["properties"]["lake_name"]: f["properties"] for f in data["lakes.geojson"]["features"]}


class TestTheDocuments(unittest.TestCase):

    def test_sections_are_named_by_their_numbers_on_the_page(self):
        """The survey's sections run 1 to N since version 1.2. "Section 7.4" and the plate numbers are gone, in the documents too."""
        docs = Path(__file__).parents[2] / "docs"
        for name in ("METHODS.md", "DATA_CONTRACT.md", "SURVEY_CONTRACT.md"):
            old = re.findall(r"[Ss]ection 7\.\d|\bPlate \d", (docs / name).read_text(encoding="utf-8"))
            self.assertEqual(old, [], name)


class TestLakesAgreeWithLakesTab(unittest.TestCase):

    def test_lakes_file_is_downloaded(self):
        self.assertIn("lakes.geojson", query.STATEWIDE_FILES)

    def test_truman_percent_full_equals_lakes_tab(self):
        data = load(NEAR_TRUMAN)
        tab = lakes_tab(data)
        rows = {row["name"]: row for row in table_of(survey(NEAR_TRUMAN, data), "corps")["rows"]}
        truman = next(p for p in tab.values() if p["lake_id"] == "HAST")
        # The survey uses the Lakes tab's name ("Truman Lake"), not the Corps file's.
        self.assertIn(truman["lake_name"], rows)
        self.assertEqual(rows[truman["lake_name"]]["pct_full"], truman["pct_full"])
        self.assertEqual(rows[truman["lake_name"]]["reading_date"], truman["pct_date"] or truman["obs_date"])
        self.assertIn("Pomme de Terre Lake", rows)

    def test_every_listed_lake_matches_lakes_tab(self):
        data = load(SUGAR_CREEK)
        tab = lakes_tab(data)
        rows = table_of(survey(SUGAR_CREEK, data, json.loads(FIXTURE.read_text())), "corps")["rows"]
        on_tab = [row for row in rows if row["name"] in tab]
        self.assertGreaterEqual(len(on_tab), 3)  # Blue Springs, Longview and Smithville lakes
        for row in on_tab:
            lake = tab[row["name"]]
            self.assertEqual(row["pct_full"], lake["pct_full"], row["name"])
            self.assertEqual(row["reading_date"], lake["pct_date"] or lake["obs_date"], row["name"])

    def test_percent_comes_from_lakes_file_and_release_from_corps_file(self):
        # Change every value in the Corps file: the survey's percent full must
        # not move, and its releases must follow the Corps file.
        data = load(NEAR_TRUMAN)
        tab = lakes_tab(data)
        corps = copy.deepcopy(data["corps_reservoirs.json"])
        for record in corps["data"]:
            record["storage_pct"] = 1.0
            record["outflow_cfs"] = 4321
            record["name"] = "Corps name " + record["name"]
        data["corps_reservoirs.json"] = corps
        rows = {row["name"]: row for row in table_of(survey(NEAR_TRUMAN, data), "corps")["rows"]}
        for name in ("Truman Lake", "Pomme de Terre Lake"):
            self.assertEqual(rows[name]["pct_full"], tab[name]["pct_full"])
            self.assertEqual(rows[name]["outflow_cfs"], 4321)
        self.assertFalse(any(name.startswith("Corps name") for name in rows))

    def test_a_lake_that_is_not_the_corps_keeps_its_own_release_day(self):
        # Lake of the Ozarks has a release on the Lakes tab and no record in the
        # Corps file. Its day is not the lake level's.
        data = load(NEAR_BAGNELL)
        data["lakes.geojson"] = copy.deepcopy(data["lakes.geojson"])
        lake = lakes_tab(data)["Lake of the Ozarks"]
        lake.update(obs_date="2026-12-31", outflow_cfs=968, outflow_date="2026-12-30")
        for published, expected in (("2026-12-30", "2026-12-30"), (None, None)):
            if published is None:
                del lake["outflow_date"]   # a file from before the day was published
            rows = {row["name"]: row for row in table_of(survey(NEAR_BAGNELL, data), "corps")["rows"]}
            row = rows["Lake of the Ozarks"]
            self.assertEqual((row["outflow_cfs"], row["outflow_date"]), (968, expected))

    def test_gavins_point_still_listed_on_the_missouri(self):
        data = load(SUGAR_CREEK)
        rows = table_of(survey(SUGAR_CREEK, data, json.loads(FIXTURE.read_text())), "corps")["rows"]
        self.assertTrue(rows and "Gavins Point" in rows[0]["name"])
        self.assertEqual(rows[0]["outflow_cfs"],
                         next(r for r in data["corps_reservoirs.json"]["data"] if r.get("mainstem"))["outflow_cfs"])

    def test_pool_height_column_only_when_published(self):
        data = load(NEAR_TRUMAN)
        keys = [c["key"] for c in table_of(survey(NEAR_TRUMAN, data), "corps")["columns"]]
        has_field = any(f["properties"].get("ft_above_cons_top") is not None for f in data["lakes.geojson"]["features"])
        if not has_field:
            self.assertNotIn("ft_above_cons_top", keys)
        lakes = copy.deepcopy(data["lakes.geojson"])
        for feature in lakes["features"]:
            if feature["properties"]["lake_id"] == "HAST":
                feature["properties"]["ft_above_cons_top"] = 3.25
        data["lakes.geojson"] = lakes
        table = table_of(survey(NEAR_TRUMAN, data), "corps")
        self.assertIn("ft_above_cons_top", [c["key"] for c in table["columns"]])
        truman = next(r for r in table["rows"] if r["name"] == "Truman Lake")
        self.assertEqual(truman["ft_above_cons_top"], 3.25)


class TestLowFlowSource(unittest.TestCase):

    def test_the_equation_value_is_never_shown_as_the_gages_low_flow(self):
        data = load(SUGAR_CREEK)
        gages = copy.deepcopy(data["streamgages.geojson"])
        for feature in gages["features"]:
            feature["properties"]["q7_10_cfs"] = 1234.5
        data["streamgages.geojson"] = gages
        text = json.dumps(survey(SUGAR_CREEK, data, json.loads(FIXTURE.read_text())))
        self.assertNotIn("1234.5", text)
        self.assertNotIn("1,230", text)


class TestSentenceDates(unittest.TestCase):

    def test_headline_and_summaries_use_written_dates(self):
        report = survey(SUGAR_CREEK, load(SUGAR_CREEK), json.loads(FIXTURE.read_text()))
        sentences = report["headline"] + [line for s in report["sections"] for line in s["summary"]]
        sentences += [text for row in report["answers"] for text in [row["answer"] or "", *row["facts"]]]
        sentences += [block["text"] for blocks in report["body"].values() for block in blocks if "text" in block]
        for line in sentences:
            self.assertIsNone(re.search(r"\d{4}-\d{2}-\d{2}", line), line)
            self.assertNotIn(") (", line)
            self.assertNotIn("))", line)
        drought = next(line for line in report["headline"] if line.startswith("Drought"))
        self.assertRegex(drought, r"map of [A-Z][a-z]{2} \d{1,2}, \d{4}: ")

    def test_day_text(self):
        self.assertEqual(query.day_text("2026-12-05"), "Dec 5, 2026")
        self.assertEqual(query.day_text("2026-09-15T20:00:00Z"), "Sep 15, 2026")
        self.assertEqual(query.day_text(None), "not available")


if __name__ == "__main__":
    unittest.main()
