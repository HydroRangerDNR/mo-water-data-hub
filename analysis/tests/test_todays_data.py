"""
The survey runs on the published files, whatever today's numbers are.

Every other test here reads the saved copy (saved_data.py) and checks the
survey word for word. This one reads site/data/, as the page does, and checks
what must hold on any day: the survey finishes, page one answers each of its
questions, and every part and table is there. It does stop a publish, because
a failure means that visitors would get no survey, or only part of one. One
more well, a gage that falls silent or a new drought order must not
(TestOrdinaryNews).
"""

import copy
import functools
import json
import re
import unittest
from pathlib import Path

from analysis import query
from analysis.grid import cell_key
from analysis.tests import saved_data
from analysis.tests.test_clay_county_site import SITE as CLAY_COUNTY
from analysis.tests.test_page_one import FIXTURES, PLACES

# A large river with a gage, a river whose gage is far off, and a stream with none; then a survey with every part turned on.
SITES = {name: {"lat": PLACES[name][0], "lon": PLACES[name][1], "gpd": 1_000_000, "radius_mi": 2, "trace_mi": 30}
         for name in ("jefferson_city", "little_osage", "north_of_rolla")}
SITES["clay_county"] = CLAY_COUNTY


def recording(name):
    """The recorded answers of the live services at a place."""
    return json.loads((FIXTURES / f"{name}_live.json").read_text(encoding="utf-8"))


def files(name, folder):
    """Every file the page downloads for a place, with the daily flows of its gages where the folder has them."""
    data = saved_data.site_files(SITES[name], folder)
    histories = query.history_files_needed(data, recording(name))
    return {**data, **{file: saved_data.load(file, folder) for file in histories if (folder / file).exists()}}


def parts(report):
    """What a report is made of. Not the tables' columns: one for high-yield wells is there only when such a well is near."""
    return {"questions": [row["id"] for row in report["answers"]], "body": list(report["body"]), "drawings": list(report["graphics"]),
            "cards": [card["cite"] for card in report["graphics"]["evidence"]],
            "sections": [section["id"] for section in report["sections"]],
            "tables": [table["id"] for section in report["sections"] for table in section["tables"]]}


@functools.cache
def expected_parts(name):
    """parts() of the survey at a place on the saved copy, which the other tests check word for word."""
    return parts(json.loads(query.run_query(SITES[name], files(name, saved_data.SAVED), recording(name))))


class SurveyRuns(unittest.TestCase):
    """What must hold on any day."""
    maxDiff = None

    def check(self, name, data):
        report = json.loads(query.run_query(SITES[name], data, recording(name)))
        self.assertTrue(report["ok"], report.get("problems"))
        self.assertEqual(parts(report), expected_parts(name))
        for answer in report["answers"]:
            if answer["id"] != "drawdown":  # the page works that one out itself
                self.assertTrue(answer["answer"].endswith("."), answer)
        return report


class TestTodaysFiles(SurveyRuns):

    def test_the_survey_runs_at_each_place(self):
        for name in SITES:
            with self.subTest(place=name):
                self.check(name, files(name, saved_data.PUBLISHED))


class TestOrdinaryNews(SurveyRuns):
    """Changes that any refresh can bring. The checks above still pass, so they cost no source its new data."""

    def test_more_of_everything(self):
        """A new well of each kind near the point, more people on public water, and a drought emergency in the whole state."""
        for name, site in SITES.items():
            data = copy.copy(files(name, saved_data.PUBLISHED))
            square = f"water_wells/{cell_key(site['lat'] + 0.01, site['lon'])}.json"
            data[square] = copy.deepcopy(data[square])
            data[square]["rows"] += [[site["lat"] + 0.01, site["lon"], kind, 300, None, None, 2027]
                                     for kind in ("Domestic", "High Yield", "Multi-Family")]
            data["pws_by_county.json"] = copy.deepcopy(data["pws_by_county.json"])
            for county in data["pws_by_county.json"]["data"].values():
                county["population_served"] += 25
            orders = data["drought_declarations.json"] = copy.deepcopy(data["drought_declarations.json"])
            orders["declarations"].append({**orders["declarations"][-1], "id": "EO 99-01", "signed": orders["as_of"], "expires": None,
                                           "status": "in force", "area": "statewide", "area_geoids": None, "states_emergency_under_44_100": True})
            with self.subTest(place=name):
                report = self.check(name, data)
                self.assertIn("EO 99-01", report["answers"][-1]["answer"])

    def test_less_of_everything(self):
        """The gage at the point falls silent, the others send no flow, and no observation well or power plant is near."""
        for name in SITES:
            data = copy.copy(files(name, saved_data.PUBLISHED))
            gages = data["streamgages.geojson"] = copy.deepcopy(data["streamgages.geojson"])
            gages["features"] = [gage for gage in gages["features"] if gage["properties"]["id"] not in ("USGS-06910450", "USGS-06917060")]
            for gage in gages["features"]:
                for field in gage["properties"]:
                    if re.match("flow|percentile|latest", field):
                        gage["properties"][field] = None
            for file in ("obs_wells.geojson", "power_plants.geojson"):
                data[file] = {**data[file], "features": []}
            with self.subTest(place=name):
                self.check(name, data)


class TestOnlyThisFileReadsTodaysData(unittest.TestCase):

    def test_the_other_tests_read_the_saved_copy(self):
        """Else a test that counts today's wells would stop every publish when one is added."""
        allowed = {Path(__file__).name, "saved_data.py", "record_live_fixture.py"}  # the last is run by hand
        for path in Path(__file__).parent.glob("*.py"):
            if path.name not in allowed:
                self.assertNotRegex(path.read_text(encoding="utf-8"), r'/ *"site"|site/data|PUBLISHED', path.name)


del SurveyRuns  # it has no tests of its own
if __name__ == "__main__":
    unittest.main()
