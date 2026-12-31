"""
Checks on the 360-row reproduction of the DNR county workbook (build_values.py)
and on the files it writes to site/drawdown/data/values/.

Three groups:

- TestHelpers runs everywhere: the tolerance, and the small readers that pull
  inputs out of the workbook's text (drawdown in a Pump Tests note, river-pooled
  values, map readings, report numbers that are names, not values).
- TestCommittedFiles runs everywhere, including GitHub Actions, where the
  workbook is never present (DEC-89): the committed county_values.json says it
  was made by build_values.py from the workbook whose SHA-256 it names, every
  one of its 360 rows has "reproduced", the reproduction counts add up, every
  differing row has a reason, reproduction.json and reproduction.md agree with
  it, and the privacy scan is clean.
- TestReproduction needs the workbook itself and skips, saying so, unless
  MGS_WORKBOOK names it: the full reproduction runs, every differing row has a
  why, a rerun gives exactly the committed files, the hand-written reasons still
  belong to rows that differ, and the workbook-governs settings show up where
  they should (SPADE well 1 and Eureka well 9 removed, the St. Clair test listed
  and not used, the 635 against 634 Pump Tests count).

    MGS_WORKBOOK=/path/to/workbook.xlsx python -m unittest pipeline.drawdown_values.tests.test_reproduce_workbook -v
"""

import contextlib
import io
import json
import os
import re
import shutil
import tempfile
import unittest
from pathlib import Path

from pipeline.drawdown_values import build_values, ingest, privacy, rules
from pipeline.drawdown_values.read_workbook import read_workbook
from pipeline.drawdown_values.records import Cell, PublicWellTest, PumpTest

WORKBOOK = os.environ.get("MGS_WORKBOOK")
SKIP = ("MGS_WORKBOOK is not set. The DNR county workbook is never committed, so the full reproduction runs only "
        "where it is present: set MGS_WORKBOOK=/path/to/workbook.xlsx. The committed files are still checked.")

VALUES = build_values.OUT_DIR / build_values.VALUES_NAME
REPRODUCTION_JSON = build_values.OUT_DIR / build_values.REPRODUCTION_JSON
REPRODUCTION_MD = build_values.OUT_DIR / build_values.REPRODUCTION_MD
REPRODUCED_KEYS = ["T", "S", "rating", "note", "route", "how", "ours"]   # ARCHITECTURE 5.3 first, then ours


def pump_test(**values):
    base = dict(county="Example", well_group="Example 01", aquifer="Ozark", slot="Bedrock", rate_gpm=300,
                minutes_pumped=None, analysis_method="Yield and drawdown, Theis 1 day, calculated for this workbook",
                T_values=[1000], storage_reported=None, storage_check=None, used_in_workbook=True, notes="",
                source_id="P04", cell=Cell("Pump Tests", 5, "A"))
    base.update(values)
    return PumpTest(**base)


def strings_in(value):
    """Every string (keys and values) in a JSON value."""
    if isinstance(value, dict):
        for key, item in value.items():
            yield key
            yield from strings_in(item)
    elif isinstance(value, list):
        for item in value:
            yield from strings_in(item)
    elif isinstance(value, str):
        yield value


# ---------------------------------------------------------------- helpers, no workbook

class TestHelpers(unittest.TestCase):

    def test_tolerance_allows_rounding_but_not_a_change_of_method(self):
        self.assertTrue(build_values.close(1436.4, 1440))        # three significant figures
        self.assertTrue(build_values.close(268.7, 269))
        self.assertFalse(build_values.close(2460, 2480))         # geometric against arithmetic mean (Greene)
        self.assertFalse(build_values.close(560, 500))
        self.assertTrue(build_values.close(None, None))
        self.assertFalse(build_values.close(None, 1))

    def test_drawdown_from_notes_feeds_rule_A3(self):
        test = pump_test(notes="Drawdown steady at 4.6 ft from about 15 minutes, so T is from yield and drawdown.")
        filled = build_values.drawdown_from_notes(test)
        self.assertEqual(filled.drawdown_ft, 4.6)
        self.assertFalse(rules.a_counts(filled, "Ozark Aquifer").value, "under 5 ft: rule A3 leaves it out")
        ended = build_values.drawdown_from_notes(pump_test(notes="Drawdown 18 ft at the end. No line."))
        self.assertEqual(ended.drawdown_ft, 18)
        curve = pump_test(analysis_method="Cooper-Jacob straight line", notes="Drawdown 3 ft at the end.")
        self.assertIsNone(build_values.drawdown_from_notes(curve).drawdown_ft, "curve tests are judged by A1, A2")

    def test_pooled_rivers_reads_tests_and_specific_capacities(self):
        basis = ("Nodaway River: T 2,500 (test); One Hundred and Two River: specific capacity 6.2, about 1,655; "
                 "Chariton River: T 2,000, S 0.002 (test). From WRI 82-27, table 8, which pools wells by river.")
        rivers = build_values.pooled_rivers(basis)
        self.assertEqual(rivers["Nodaway River"], (2500, "test"))
        self.assertEqual(rivers["Chariton River"], (2000, "test"))
        self.assertAlmostEqual(rivers["One Hundred and Two River"][0], 6.2 * rules.H_T_PER_SPECIFIC_CAPACITY)
        self.assertEqual(rivers["One Hundred and Two River"][1], "specific capacity")

    def test_map_reading(self):
        basis = ("Read from the USGS transmissivity maps (PP 1305, fig. 23, and OFR 84-245, fig. 25): about 605 to "
                 "1,100. Central value = geometric mean of the well and the earlier map value of 960.")
        self.assertEqual(build_values.map_reading(basis), (605, 1100, 960))
        low, high, central = build_values.map_reading(basis.split(" Central")[0])
        self.assertAlmostEqual(central, rules.geometric_mean([605, 1100]))

    def test_report_numbers_are_not_values(self):
        text = "Sy 0.003 (SIR 2010-5227), 0.02 (WRI 89-4079); McBaine: 58,000 (1968 study); WR-46, PDF p. 147."
        self.assertEqual(build_values.value_numbers(text), [0.003, 0.02, 58000])

    def test_record_slot(self):
        def record(aquifer):
            return PublicWellTest(county="Example", water_system="EXAMPLE PWS", well="Well #1", aquifer=aquifer,
                                  depth_ft=None, casing_ft=None, static_level_ft=None, yield_gpm=None,
                                  drawdown_ft=None, specific_capacity=None, T_estimated=None,
                                  used_in_workbook=True, cell=Cell("Public Well Tests", 5, "A"))
        with_sf = {"Bedrock": None, "St. Francois": None}
        self.assertEqual(build_values.record_slot(record("St. Francois Aquifer"), with_sf), "St. Francois")
        self.assertEqual(build_values.record_slot(record("St. Francois Aquifer"), {"Bedrock": None}), "Bedrock")
        self.assertEqual(build_values.record_slot(record("Ozark-St. Francois Aquifers"), with_sf), "Bedrock")
        self.assertEqual(build_values.record_slot(record("McNairy Aquifer"), with_sf), "McNairy")
        self.assertEqual(build_values.record_slot(record("Alluvial Aquifer"), with_sf), "Alluvial")

    def test_streams_of(self):
        self.assertEqual(build_values.streams_of("Tributary stream alluvium (Nodaway, Tarkio)"), ["Nodaway", "Tarkio"])
        self.assertEqual(build_values.streams_of("Missouri River alluvium"), [])


# ---------------------------------------------------------------- the committed files, no workbook

class TestCommittedFiles(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        if not VALUES.exists():
            raise unittest.SkipTest(f"{VALUES} is not there yet")
        cls.values = json.loads(VALUES.read_text(encoding="utf-8"))
        cls.rep = cls.values["reproduction"]

    def test_made_by_build_values_from_a_named_workbook(self):
        self.assertEqual(self.values["made_by"], build_values.MADE_BY)
        self.assertEqual(self.values["values_version"], ingest.VALUES_VERSION)
        self.assertRegex(self.values["source"]["sha256"], r"^[0-9a-f]{64}$")
        self.assertEqual(self.values["rules"], ingest.RULES)
        self.assertEqual(ingest.RULES, rules.RULES_BLOCK, "the values file and rules.py state the same settings")

    def test_every_row_has_reproduced(self):
        rows = self.values["rows"]
        self.assertEqual(len(rows), 360)
        for row in rows:
            reproduced = row["reproduced"]
            self.assertIsInstance(reproduced, dict, row["key"])
            self.assertEqual(list(reproduced), REPRODUCED_KEYS, row["key"])
            self.assertIn(reproduced["T"], (True, False, None), row["key"])
            self.assertIn(reproduced["S"], (True, False, None), row["key"])
            self.assertIsInstance(reproduced["rating"], bool, row["key"])
            self.assertTrue(reproduced["note"], row["key"])
            for name in ("T", "S"):
                self.assertEqual(list(reproduced["how"][name]), list(build_values.PARTS))
                for how in reproduced["how"][name].values():
                    self.assertIn(how, (build_values.FROM_RECORDS, build_values.AS_STATED, build_values.UNTRACED))

    def test_reproduction_counts_add_up(self):
        rep = self.rep
        self.assertEqual(rep["rows"], 360)
        self.assertEqual(rep["rows"], len(self.values["rows"]))
        self.assertEqual(rep["matched"] + len(rep["differ"]) + len(rep["untraced"]), rep["rows"])
        self.assertEqual(rep["tolerance"], build_values.TOLERANCE)
        differ = {d["key"] for d in rep["differ"]}
        untraced = {d["key"] for d in rep["untraced"]}
        self.assertEqual(len(differ), len(rep["differ"]), "one entry per differing row")
        self.assertFalse(differ & untraced)
        for row in self.values["rows"]:
            r = row["reproduced"]
            states = (r["T"], r["S"], r["rating"])
            self.assertEqual(row["key"] in differ, False in states, row["key"])
            self.assertEqual(row["key"] in untraced, False not in states and None in states, row["key"])
        for name in ("T", "S"):
            self.assertEqual(sum(rep["rows_by_part"][name].values()), rep["rows"])
            self.assertEqual(sum(rep["values_checked"][name].values()), 3 * rep["rows"])

    def test_every_differing_row_has_a_why(self):
        keys = {row["key"] for row in self.values["rows"]}
        for entry in self.rep["differ"] + self.rep["untraced"]:
            self.assertEqual(list(entry), ["key", "what", "why"])
            self.assertIn(entry["key"], keys)
            self.assertTrue(entry["what"].strip(), entry["key"])
            self.assertTrue(entry["why"].strip(), entry["key"])

    def test_pump_tests_count_is_recorded(self):
        counts = self.rep["sheet_counts"]
        self.assertTrue(counts)
        for entry in counts:
            self.assertTrue(entry["why"], entry)
            if entry["stated"] != entry["counted"]:
                self.assertNotEqual(entry["why"], "Agrees.")

    def test_reproduction_json_agrees(self):
        data = json.loads(REPRODUCTION_JSON.read_text(encoding="utf-8"))
        self.assertEqual(data["made_by"], build_values.MADE_BY)
        self.assertEqual(data["source"]["sha256"], self.values["source"]["sha256"])
        self.assertEqual(data["reproduction"], self.rep)
        self.assertEqual([r["key"] for r in data["rows"]], [r["key"] for r in self.values["rows"]])
        for mine, row in zip(data["rows"], self.values["rows"]):
            self.assertEqual(mine["workbook"], {"T": row["T"], "S": row["S"], "rating": row["rating"]})

    def test_reproduction_md_lists_every_differing_row(self):
        text = REPRODUCTION_MD.read_text(encoding="utf-8")
        self.assertIn(self.values["source"]["sha256"], text)
        for entry in self.rep["differ"]:
            self.assertIn("| " + entry["key"].replace("|", "\\|") + " |", text)
        self.assertNotIn("\u2014", text, "no em dash")

    def test_privacy_scan_is_clean(self):
        self.assertEqual(privacy.scan_values_file(VALUES), [])
        self.assertEqual(privacy.scan_json(REPRODUCTION_JSON), [])
        self.assertEqual(privacy.problems_in_text(REPRODUCTION_MD.read_text(encoding="utf-8")), [])
        self.assertNotIn("basecamp", VALUES.read_text(encoding="utf-8").casefold())


# ---------------------------------------------------------------- the real workbook

@unittest.skipUnless(WORKBOOK, SKIP)
class TestReproduction(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.wb = read_workbook(WORKBOOK)
        cls.terms = privacy.load_terms(cls.wb)
        cls.values = build_values.build_values(cls.wb, terms=cls.terms)
        cls.rep = cls.values["reproduction"]
        cls.rows = {row["key"]: row for row in cls.values["rows"]}
        cls.ix = build_values.Index(cls.wb)
        cls.folder = tempfile.mkdtemp(prefix="reproduction-")

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.folder, ignore_errors=True)

    def test_all_360_rows_run_and_every_difference_has_a_why(self):
        self.assertEqual(self.rep["rows"], 360)
        self.assertEqual(len(self.values["rows"]), len(self.wb.aquifer_rows))
        self.assertEqual(self.rep["matched"] + len(self.rep["differ"]) + len(self.rep["untraced"]), 360)
        for entry in self.rep["differ"]:
            self.assertTrue(entry["why"].strip(), entry["key"])
            self.assertTrue(entry["what"].strip(), entry["key"])
        print(f"\n  reproduction: {self.rep['matched']} matched, {len(self.rep['differ'])} differ, "
              f"{len(self.rep['untraced'])} untraced; by part {self.rep['rows_by_part']}")

    def test_published_values_stay_the_workbooks(self):
        for row, record in zip(self.values["rows"], self.wb.aquifer_rows):
            self.assertEqual(row["T"], {"low": record.T.low, "central": record.T.central, "high": record.T.high})
            self.assertEqual(row["S"], {"low": record.S.low, "central": record.S.central, "high": record.S.high})
            self.assertEqual(row["rating"], record.rating)

    def test_rerun_gives_no_diff(self):
        again = build_values.build_values(self.wb, terms=self.terms)
        self.assertEqual(ingest.to_json(again), ingest.to_json(self.values))
        self.assertEqual(build_values.reproduction_markdown(again), build_values.reproduction_markdown(self.values))

    def test_committed_files_are_this_build(self):
        if not VALUES.exists():
            self.skipTest("no committed values file yet")
        committed = json.loads(VALUES.read_text(encoding="utf-8"))
        if committed["source"]["sha256"] != self.wb.sha256:
            self.skipTest("the committed values file was made from a different workbook")
        self.assertEqual(VALUES.read_text(encoding="utf-8"), ingest.to_json(self.values),
                         "county_values.json is stale: run python -m pipeline.drawdown_values.build_values")
        self.assertEqual(REPRODUCTION_JSON.read_text(encoding="utf-8"),
                         ingest.to_json(build_values.reproduction_file(self.values)))
        self.assertEqual(REPRODUCTION_MD.read_text(encoding="utf-8"), build_values.reproduction_markdown(self.values))

    def test_written_files_pass_the_privacy_scan(self):
        self.assertEqual(build_values.write_all(self.values, self.folder, self.terms), [])
        for name in (build_values.VALUES_NAME, build_values.REPRODUCTION_JSON, build_values.REPRODUCTION_MD):
            text = Path(self.folder, name).read_text(encoding="utf-8")
            if name.endswith(".json"):
                # Words only: a T value such as 20,100 (the Hermann study) can equal some well's WL
                # number by chance, and a number field is a value, not a name. Text is where a
                # name or a WL number could leak.
                text = "\n".join(strings_in(json.loads(text)))
            for person in self.wb.reviewer_names:
                self.assertNotIn(person.casefold(), text.casefold(), f"a reviewer's name is in {name}")
            for surname in self.terms.owner_surnames:
                self.assertNotRegex(text, rf"\b{re.escape(surname)}\b", f"a private owner's name is in {name}")
            for test in self.wb.pump_tests:
                if test.wl_number and test.wl_number.isdigit():
                    self.assertNotRegex(text, rf"(?<![\d,.]){test.wl_number}(?![\d,])", f"a WL number is in {name}")
                if test.location:
                    self.assertNotIn(test.location, text, f"a source location is in {name}")
        self.assertEqual(privacy.scan_values_file(Path(self.folder, build_values.VALUES_NAME), self.terms), [])

    def test_hand_reasons_still_belong_to_differing_parts(self):
        """A hand-written reason for a part that no longer differs would be stale: it must be removed."""
        if self.wb.sha256 != build_values.HAND_WHY_SHA256:
            self.skipTest("the hand-written reasons were written for another workbook and are not used")
        for key, reasons in build_values.HAND_WHY.items():
            row = next(r for r in self.ix.rows if r.key == key)
            ours = build_values.reproduce_row(row, self.ix)
            parts = build_values.compare_parts(ours, row)
            for part in reasons:
                self.assertEqual(parts[part], "differ", f"{key} {part} no longer differs")

    def test_cli_writes_three_files(self):
        out = os.path.join(self.folder, "cli")
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(build_values.main(["--workbook", WORKBOOK, "--out-dir", out]), 0)
        for name in (build_values.VALUES_NAME, build_values.REPRODUCTION_JSON, build_values.REPRODUCTION_MD):
            self.assertTrue(Path(out, name).is_file(), name)

    # The workbook-governs settings (ARCHITECTURE 5.1), seen in the reproduction.

    def evidence(self, key):
        row = next(r for r in self.ix.rows if r.key == key)
        return row, build_values.evidence(row, self.ix, build_values.RULES_AS_WRITTEN)

    def test_spade_1_and_eureka_9_are_removed(self):
        for key, removed in (("Montgomery|Bedrock", "Montgomery 02"), ("St. Louis|Bedrock", "St. Louis 03")):
            row, ev = self.evidence(key)
            self.assertNotIn(removed, [t.well_group for t in ev.counted_tests], key)
        self.assertIs(self.rows["Montgomery|Bedrock"]["reproduced"]["T"], True,
                      "without SPADE well 1 the rules give the workbook's Montgomery values")

    def test_st_clair_test_is_listed_not_used(self):
        row, ev = self.evidence("St. Clair|Bedrock")
        self.assertTrue(ev.tests, "the St. Clair test is on the Pump Tests sheet")
        self.assertEqual(ev.counted_tests, [], "rules A2 and A3 leave it out")
        reproduced = self.rows["St. Clair|Bedrock"]["reproduced"]
        self.assertIs(reproduced["T"], True)
        self.assertIs(reproduced["rating"], True, "model only: rating 4, as the workbook says")

    def test_pump_tests_count_635_against_634(self):
        counted = len(self.wb.pump_tests)
        start_here = [e for e in self.rep["sheet_counts"] if "Start Here" in e["what"]]
        self.assertEqual(len(start_here), 1)
        entry = start_here[0]
        self.assertEqual(entry["counted"], counted)
        if entry["stated"] != counted:
            self.assertIn("St. Clair", entry["why"])
            self.assertIn("P06", entry["why"])

    def test_rows_the_rules_reproduce_exactly(self):
        """Worked examples from the rules guide and Start Here: the rules give the workbook's own values."""
        for key in ("Barry|Bedrock", "Henry|Bedrock", "Hickory|Bedrock", "Vernon|Bedrock", "Polk|Bedrock",
                    "Livingston|Buried valley", "Nodaway|Alluvial", "Pemiscot|Wilcox"):
            reproduced = self.rows[key]["reproduced"]
            self.assertIs(reproduced["T"], True, key)
            self.assertIs(reproduced["rating"], True, key)

    def test_differences_name_their_cause(self):
        """Rows that differ for a known reason say so in their why."""
        why = {d["key"]: d["why"] for d in self.rep["differ"]}
        self.assertIn("outside the county", why["Wright|Bedrock"])
        self.assertIn("arithmetic mean", why["Jasper|Bedrock"])
        self.assertIn("St. Francois layer", why["Benton|St. Francois"])
        self.assertIn("aquifer is not recorded", why["Cass|Bedrock"])


if __name__ == "__main__":
    unittest.main()
