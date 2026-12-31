"""golden-cases: missing or changed Vernon County and Rolla cases, a sweep with problems, or a missing real case fail."""

import json
import tempfile
import unittest

from . import helpers

CASES = {"cases": [
    {"name": "Vernon County", "lat": 38.0191, "lon": -94.2937, "depth_ft": 1050, "rate_gpd": 1000000, "days": 180, "drop_ft_at_5_mi": 1.8},
    {"name": "Rolla, 2 miles north", "rate_gpd": 1000000, "days": 180, "drop_ft_at_5_mi": 3.0},
]}
CASES_TEST = ('import test from "node:test";\nimport assert from "node:assert/strict";\nimport { readFileSync } from "node:fs";\n'
              'const cases = JSON.parse(readFileSync(new URL("./golden/cases.json", import.meta.url))).cases;\n'
              'for (const c of cases) test(`${c.name} matches its recorded drop`, () => assert.ok(c.drop_ft_at_5_mi > 0));\n')
SWEEP = ("# Sweep: the whole tool at 415 spots\n\n**Run:** 4,150 cases: the middle of all 115 counties and 300 random spots.\n"
         "**Problems found: 0.** Engine version: test.1\n")
HINDCAST_CASES = {"cases": [{"case": 1, "place": "Somewhere"}, {"case": 2, "place": "Elsewhere"}]}
HINDCAST = {"engine_version": "test.1", "values_version": "values-test.1", "cases_run": 2, "inside": 2, "cases": [
    {"case": 1, "measured": 15.5, "low": 5.5, "best": 18.3, "high": 76.9, "inside": True},
    {"case": 2, "measured": 2.0, "low": 1.0, "best": 2.2, "high": 4.0, "inside": True,
     "county": {"row_key": "Somewhere|Bedrock", "worst": 9.1, "central": 2.4, "low": 0.5, "high": 9.1, "highest": 9.1}}]}
# A stand-in for tools/hindcast.mjs: runCase gives back what the engine "gives now" for each case.
# Planted problems change the record, so the rerun no longer matches it.
HINDCAST_TOOL = ("const NOW = " + json.dumps({str(r["case"]): r for r in HINDCAST["cases"]}) + ";\n"
                 "export async function runCase(c) { return NOW[String(c.case)] ?? null; }\n"
                 "if (process.argv[1] === new URL(import.meta.url).pathname) throw new Error('main must not run on import');\n")


class GoldenCases(helpers.CheckCase):

    def setUp(self):
        super().setUp()
        self.write("site/drawdown/engine/package.json", '{ "type": "module" }\n')
        self.write("site/drawdown/engine/version.js", 'export const ENGINE_VERSION = "test.1";\n')
        self.write("site/drawdown/engine/tests/golden/cases.json", json.dumps(CASES))
        self.write("site/drawdown/engine/tests/cases.test.js", CASES_TEST)
        self.write("site/drawdown/tools/sweep_report.md", SWEEP)
        self.write("site/drawdown/tools/hindcast_cases.json", json.dumps(HINDCAST_CASES))
        self.write("site/drawdown/data/notes/hindcast.json", json.dumps(HINDCAST))
        self.write("site/drawdown/tools/hindcast.mjs", HINDCAST_TOOL)
        self.write("site/drawdown/data/values/county_values.json", json.dumps({"values_version": "values-test.1", "rows": []}))

    @unittest.skipUnless(helpers.NODE, "Node.js is not installed here")
    def test_recorded_cases_pass(self):
        self.assertAnswer("golden-cases", "PASS", contains=["rerun and matched", "2 real pumping measurements rerun and matched"])

    def test_cases_file_missing(self):
        (self.root / "site/drawdown/engine/tests/golden/cases.json").unlink()
        self.assertAnswer("golden-cases", "FAIL", contains=["cases.json is missing"])

    def test_rolla_case_missing(self):
        self.write("site/drawdown/engine/tests/golden/cases.json", json.dumps({"cases": CASES["cases"][:1]}))
        self.assertAnswer("golden-cases", "FAIL", contains=["has no Rolla case"])

    @unittest.skipUnless(helpers.NODE, "Node.js is not installed here")
    def test_case_that_no_longer_matches(self):
        changed = json.loads(json.dumps(CASES))
        changed["cases"][1]["drop_ft_at_5_mi"] = -1
        self.write("site/drawdown/engine/tests/golden/cases.json", json.dumps(changed))
        self.assertAnswer("golden-cases", "FAIL", contains=["Rolla, 2 miles north matches its recorded drop"])

    @unittest.skipUnless(helpers.NODE, "Node.js is not installed here")
    def test_cases_test_missing(self):
        (self.root / "site/drawdown/engine/tests/cases.test.js").unlink()
        self.assertAnswer("golden-cases", "FAIL", contains=["cases.test.js is missing"])

    def test_sweep_with_problems(self):
        self.replace("site/drawdown/tools/sweep_report.md", "Problems found: 0.", "Problems found: 3.")
        self.assertAnswer("golden-cases", "FAIL", contains=["found 3 problems"])

    def test_sweep_short_of_counties(self):
        self.replace("site/drawdown/tools/sweep_report.md", "all 115 counties", "all 114 counties")
        self.assertAnswer("golden-cases", "FAIL", contains=["all 115 counties"])

    def test_stale_sweep_report(self):
        self.write("site/drawdown/engine/version.js", 'export const ENGINE_VERSION = "test.2";\n')
        self.assertAnswer("golden-cases", "FAIL", contains=["made with engine test.1"])

    def test_real_cases_from_an_older_engine(self):
        stale = dict(HINDCAST, engine_version="test.0")
        self.write("site/drawdown/data/notes/hindcast.json", json.dumps(stale))
        self.assertAnswer("golden-cases", "FAIL", contains=["hindcast.json was made with engine version test.0",
                                                            "rerun node tools/hindcast.mjs"])

    def test_real_cases_from_older_values(self):
        stale = dict(HINDCAST, values_version="values-test.0")
        self.write("site/drawdown/data/notes/hindcast.json", json.dumps(stale))
        self.assertAnswer("golden-cases", "FAIL", contains=["made with values version values-test.0"])

    def test_real_cases_without_a_version(self):
        unnamed = {k: v for k, v in HINDCAST.items() if k != "engine_version"}
        self.write("site/drawdown/data/notes/hindcast.json", json.dumps(unnamed))
        self.assertAnswer("golden-cases", "FAIL", contains=["does not name the engine version"])

    @unittest.skipUnless(helpers.NODE, "Node.js is not installed here")
    def test_real_case_the_engine_no_longer_gives(self):
        # The engine now gives 2.2 ft for case 2; the record still holds an older 2.6 ft.
        old = json.loads(json.dumps(HINDCAST))
        old["cases"][1]["best"] = 2.6
        self.write("site/drawdown/data/notes/hindcast.json", json.dumps(old))
        self.assertAnswer("golden-cases", "FAIL", contains=["case 2 no longer matches the engine", "best 2.6 recorded, 2.2 now"])

    @unittest.skipUnless(helpers.NODE, "Node.js is not installed here")
    def test_real_case_county_number_the_engine_no_longer_gives(self):
        old = json.loads(json.dumps(HINDCAST))
        old["cases"][1]["county"]["central"] = 3.1
        self.write("site/drawdown/data/notes/hindcast.json", json.dumps(old))
        self.assertAnswer("golden-cases", "FAIL", contains=["case 2 no longer matches", "county central 3.1 recorded, 2.4 now"])

    @unittest.skipUnless(helpers.NODE, "Node.js is not installed here")
    def test_one_unit_in_the_last_printed_place_is_not_a_change(self):
        edge = json.loads(json.dumps(HINDCAST))
        edge["cases"][1]["best"] = 2.21
        self.write("site/drawdown/data/notes/hindcast.json", json.dumps(edge))
        self.assertAnswer("golden-cases", "PASS")

    @unittest.skipUnless(helpers.NODE, "Node.js is not installed here")
    def test_hindcast_tool_missing(self):
        (self.root / "site/drawdown/tools/hindcast.mjs").unlink()
        self.assertAnswer("golden-cases", "FAIL", contains=["tools/hindcast.mjs is missing"])

    def test_real_case_not_recorded(self):
        short = dict(HINDCAST, cases=HINDCAST["cases"][:1], cases_run=1)
        self.write("site/drawdown/data/notes/hindcast.json", json.dumps(short))
        self.assertAnswer("golden-cases", "FAIL", contains=["case 2 of", "has no recorded result"])

    def test_real_case_without_numbers(self):
        broken = json.loads(json.dumps(HINDCAST))
        broken["cases"][1]["best"] = None
        self.write("site/drawdown/data/notes/hindcast.json", json.dumps(broken))
        self.assertAnswer("golden-cases", "FAIL", contains=["case 2 has no low, best and high"])

    def test_without_node_recorded_files_still_checked(self):
        with tempfile.TemporaryDirectory() as empty:
            self.assertAnswer("golden-cases", "SKIP", env=self.env(PATH=empty), contains=["not installed"])
            self.replace("site/drawdown/tools/sweep_report.md", "Problems found: 0.", "Problems found: 1.")
            self.assertAnswer("golden-cases", "FAIL", env=self.env(PATH=empty), contains=["found 1 problems"])
