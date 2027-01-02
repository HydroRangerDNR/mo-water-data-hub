"""
Checks on the values file the ingest writes (site/drawdown/data/values/county_values.json).

Two groups:

- TestTinyWorkbook runs everywhere, including CI. setUp builds a tiny
  workbook with openpyxl (columns in a shuffled order, a T cell holding three
  numbers, a made-up private owner, WL number, address and reviewer names) and
  runs the reader, the privacy cleaner and the ingest on it.
- TestValuesFile needs the DNR county workbook itself and skips, saying so,
  unless MGS_WORKBOOK names it: schema, provenance for every number, a clean
  privacy scan, a deterministic rerun, and no per-well data.

    MGS_WORKBOOK=/path/to/workbook.xlsx python -m unittest pipeline.drawdown_values.tests.test_ingest -v
"""

import contextlib
import io
import json
import os
import shutil
import tempfile
import types
import unittest
import warnings
from datetime import datetime
from pathlib import Path
from unittest import mock

from pipeline.drawdown_values import ingest, privacy
from pipeline.drawdown_values.read_workbook import (
    AQUIFER_HEADERS, DATA_SOURCE_HEADERS, MODEL_HEADERS, PUBLIC_WELL_HEADERS, PUBLISHED_HEADERS,
    PUMP_TEST_HEADERS, REFERENCE_HEADERS, WorkbookError, first_number, numbers_in, parse_rating,
    read_workbook,
)

WORKBOOK = os.environ.get("MGS_WORKBOOK")
SKIP = ("MGS_WORKBOOK is not set. The DNR county workbook is never committed, so these checks run only "
        "where it is present: set MGS_WORKBOOK=/path/to/workbook.xlsx")

# ARCHITECTURE.md section 5.3, in the order written.
TOP_KEYS = ["values_version", "title", "reviewed", "made", "made_by", "source", "rules", "rows", "reproduction"]
ROW_KEYS = ["key", "county", "slot", "aquifer", "method", "T", "S", "leakance", "rating", "rating_words",
            "disagreement", "disagreement_against", "model", "basis", "sources", "provenance", "reproduced"]
AGAINST_KEYS = ["T", "what", "how", "ratio_stated", "checked", "cell"]
MODEL_KEYS = ["layer", "T", "S_median", "leakance"]
# The fields task 015 (build_values.py) fills or changes when it rewrites the file.
FILLED_LATER = {"made_by", "reproduction", "reproduced"}


def run_ingest(*args):
    """Run the command line quietly; returns its exit code."""
    with contextlib.redirect_stdout(io.StringIO()):
        return ingest.main(list(args))


# ---------------------------------------------------------------- shared checks

def numbers_with_places(row):
    """Every number in a row, as (provenance key, number)."""
    found = []
    for name in ("T", "S", "leakance"):
        if row[name] is not None:
            for part in ("low", "central", "high"):
                if row[name][part] is not None:
                    found.append((f"{name}.{part}", row[name][part]))
    if row["rating"] is not None:
        found.append(("rating", row["rating"]))
    model = row["model"]
    for part in ("p10", "median", "p90"):
        if model["T"][part] is not None:
            found.append((f"model.T.{part}", model["T"][part]))
    if model["S_median"] is not None:
        found.append(("model.S_median", model["S_median"]))
    if model["leakance"] is not None:
        for part in ("p10", "median", "p90"):
            if model["leakance"][part] is not None:
                found.append((f"model.leakance.{part}", model["leakance"][part]))
    return found


class SchemaChecks:
    """Mixed into both test classes: the shape every values file must have."""

    def check_schema(self, values, rows_expected):
        self.assertEqual(list(values), TOP_KEYS)
        self.assertEqual(values["values_version"], "mgs-2026-12-30.2")
        self.assertEqual(values["title"], ingest.TITLE)
        self.assertEqual(values["made_by"], "pipeline/drawdown_values/ingest.py")
        self.assertEqual(list(values["source"]), ["file_name", "sha256", "sheets"])
        self.assertRegex(values["source"]["sha256"], r"^[0-9a-f]{64}$")
        self.assertEqual(values["rules"], {
            "A3_floor": {"drawdown_ft": 5, "rate_gpm": 50,
                         "aquifers": ["Ozark", "Cambrian-Ordovician", "St. Francois", "Wilcox"]},
            "B1_fit_start_min": 15, "D_fallback_T": 984, "G_ratio": 3, "H_T_per_specific_capacity": 267,
            "F_plausible": [0.00001, 0.3], "F_karst": {"low": 0.0002, "high_max": 0.02},
            "large_withdrawal": None,
        })
        self.assertIsNone(values["reproduction"], "task 015 fills it")
        self.assertEqual(len(values["rows"]), rows_expected)
        for row in values["rows"]:
            self.assertEqual(list(row), ROW_KEYS, row["key"])
            self.assertEqual(row["key"], f"{row['county']}|{row['slot']}")
            for name in ("T", "S"):
                self.assertEqual(list(row[name]), ["low", "central", "high"])
            self.assertTrue(row["leakance"] is None or list(row["leakance"]) == ["low", "central", "high"])
            self.assertIn(row["rating"], (1, 2, 3, 4, 5, None))
            self.assertIsInstance(row["disagreement"], bool)
            if row["disagreement"]:
                self.assertEqual(list(row["disagreement_against"]), AGAINST_KEYS, row["key"])
            else:
                self.assertIsNone(row["disagreement_against"], row["key"])
            self.assertEqual(list(row["model"]), MODEL_KEYS)
            self.assertEqual(list(row["model"]["T"]), ["p10", "median", "p90"])
            for source in row["sources"]:
                self.assertEqual(list(source), ["id", "name"])
                self.assertTrue(source["name"], f"{row['key']} {source['id']} has a report name")
            self.assertIsNone(row["reproduced"], "task 015 fills it")

    def check_provenance(self, values, book):
        """Every number has a cell, and that cell holds the number."""
        for row in values["rows"]:
            for place, number in numbers_with_places(row):
                self.assertIn(place, row["provenance"], f"{row['key']} {place}")
                sheet, coordinate = row["provenance"][place].split("!")
                held = book[sheet][coordinate].value
                if place == "rating":
                    self.assertEqual(parse_rating(held, None), number, f"{row['key']} {place}")
                else:
                    self.assertEqual(held, number, f"{row['key']} {place} at {row['provenance'][place]}")
            for source in row["sources"]:
                self.assertIn(f"sources.{source['id']}", row["provenance"])


def open_values(path):
    import openpyxl
    with warnings.catch_warnings():
        warnings.filterwarnings("ignore", message="Data Validation extension is not supported")
        return openpyxl.load_workbook(path, data_only=True)


# ---------------------------------------------------------------- the tiny workbook

# Made-up people and places: none is a real person, well or address.
TINY_REVIEWERS = ("Pat Example", "Lee Specimen")
TINY_OWNER_SURNAME = "Samplewood"
TINY_WL = "54321"
TINY_BASECAMP_FILE = "1234567"

RULE_SENTENCES = [
    'MGS decided on December 30, 2026 to leave a "large" withdrawal undefined, so there is no size that '
    'requires a site test.',
    "Where local tests and the USGS model or map differ by more than 3 times, the Aquifer Values sheet says "
    "DISAGREEMENT. Run both.",
    "No local well: geometric mean of the model median and 984 ft²/day, the USGS median for 421 lower Ozark wells.",
    "Yield and drawdown records with less than 5 ft of drawdown or less than 50 gpm are not used for Ozark, "
    "Cambrian-Ordovician, St. Francois or Wilcox values; per the MGS review these floors do not apply to "
    "glacial drift or alluvial aquifers. Straight-line (Cooper-Jacob) fits calculated for this workbook start "
    "at 15 minutes.",
]


def write_table(sheet, headers, rows, order=None):
    """Headers in row 4 and data from row 5, with the columns in the given order."""
    names = order or list(headers)
    sheet["A2"] = f"Note for {sheet.title}."
    for column, name in enumerate(names, start=1):
        sheet.cell(row=4, column=column, value=headers[name])
        for offset, row in enumerate(rows):
            sheet.cell(row=5 + offset, column=column, value=row.get(name))


def make_tiny_workbook(path, drop_header=None):
    """A workbook with every sheet the reader needs and a few rows each. Returns the path."""
    import openpyxl
    book = openpyxl.Workbook()
    start = book.active
    start.title = "Start Here"
    start["A1"] = "Tiny test workbook"
    start["A2"] = (f"Reviewed by MGS ({TINY_REVIEWERS[0]} and {TINY_REVIEWERS[1]}) December 30, 2026. "
                   "Screening values only.")
    for row, sentence in enumerate(RULE_SENTENCES, start=4):
        start.cell(row=row, column=1, value=sentence)
    start["A20"], start["B20"] = "Pump Tests", "3 pump-test analyses, with source and whether each was used"

    aquifer = dict(AQUIFER_HEADERS)
    if drop_header:
        aquifer[drop_header] = "Something else"
    rows = [
        {"key": "Testa|Bedrock", "county": "Testa", "slot": "Bedrock", "aquifer": "Ozark Aquifer (confined, leaky)",
         "method": "B1", "T_low": 984, "T_central": 2620, "T_high": 14100, "S_low": 0.0001, "S_central": 0.00016,
         "S_high": 0.0046, "L_low": 3.1e-06, "L_central": 5.6e-06, "L_high": 1.5e-05,
         "rating": "4 Calibrated model only",
         "basis": (f"USGS model median 3,290. DISAGREEMENT: the local test is 4 times the model; run both. "
                   f"The {TINY_OWNER_SURNAME} well pump test gave 1,000 (WL {TINY_WL}; Basecamp file "
                   f"{TINY_BASECAMP_FILE}). Checked by {TINY_REVIEWERS[0]}."),
         "source_ids": "R01, D02, P04"},
        {"key": "Testa|Alluvial", "county": "Testa", "slot": "Alluvial",
         "aquifer": "Stream-valley alluvium (narrow, thin)", "method": "A3", "T_low": 500, "T_central": 2000,
         "T_high": 3600, "S_low": 0.002, "S_central": 0.15, "S_high": 0.2, "rating": "5 Regional or analog value",
         "basis": "NO PUBLISHED VALUE FOUND. Specific capacity converted at 267 ft²/day per gpm/ft.",
         "source_ids": "R01"},
    ]
    # Columns written backwards, so only finding them by header can read them right.
    write_table(book.create_sheet("Aquifer Values"), aquifer, rows, order=list(reversed(list(AQUIFER_HEADERS))))

    write_table(book.create_sheet("Pump Tests"), PUMP_TEST_HEADERS, [
        {"county": "Testa", "well": f"Jo {TINY_OWNER_SURNAME} irrigation well 1", "well_group": "Testa 01",
         "wl_number": TINY_WL, "test_date": "2003", "rate": "360-310", "minutes": "600 or more",
         "analysis_method": "Cooper-Jacob straight line", "T": "328, 2,451, 513", "storage": "4*10^-5",
         "storage_check": "Unrealistic", "aquifer": "Ozark", "well_depth": 1200, "slot": "Bedrock", "used": "No",
         "notes": "Three lines.", "source_id": "P04", "location": f"Basecamp file {TINY_BASECAMP_FILE}"},
        {"county": "Testa", "well": "City of Testa, well 2", "well_group": "Testa 02", "water_system_id": "1234567",
         "test_date": datetime(1991, 12, 13), "rate": 250, "minutes": 720,
         "analysis_method": "Cooper-Jacob straight line", "T": 512.9, "aquifer": "Ozark", "well_depth": 1475,
         "slot": "Bedrock", "used": "Yes", "source_id": "P05"},
        {"county": "Testa", "well": "City of Testa, well 3", "well_group": "Testa 03", "water_system_id": "1234567",
         "rate": 101.5, "T": 471.4, "slot": "Bedrock", "used": "Yes", "source_id": "P05"},
    ])
    write_table(book.create_sheet("Public Well Tests"), PUBLIC_WELL_HEADERS, [
        {"county": "Testa", "water_system": "TESTA PWS", "well": "Well #1, 600 E. County Rd.",
         "aquifer": "Ozark Aquifer", "depth": 1487, "casing": 460, "diameter": 12, "static": 519, "yield": 375,
         "drawdown": 130, "specific_capacity": 2.8846153846153846, "T": 799, "used": "No: pump test used instead"},
    ])
    write_table(book.create_sheet("Published Values"), PUBLISHED_HEADERS, [
        {"aquifer": "Ozark Aquifer", "area": "Testa", "basis": "Two short-term tests", "T": "2,146 to 2,821",
         "S": "0.0001 to 0.002", "K": "2.11", "kind": "Aquifer test", "source_id": "R01", "location": "Table 2"},
    ])
    write_table(book.create_sheet("Ozark Model by County"), MODEL_HEADERS, [
        {"county": "Testa", "ozark_share": 1, "T_p10": 728, "T_median": 3290, "T_p90": 7020, "thickness": 1430,
         "S_median": 0.0017, "confined_share": 0.74, "L_p10": 7.1e-06, "L_median": 3.4e-05, "L_p90": 0.00013,
         "springfield_T": 240, "st_francois_T": 3200, "st_francois_S": 0.00012, "st_francois_L": 1.8e-06},
    ])
    write_table(book.create_sheet("References"), REFERENCE_HEADERS, [
        {"id": "R01", "short_name": "PP 1854 and model v1.1", "full_reference": "USGS PP 1854", "read": "Yes",
         "link": "https://pubs.usgs.gov/publication/pp1854"},
        {"id": "P04", "short_name": "MoDNR Basecamp pump tests", "full_reference": "Internal files", "read": "Yes"},
        {"id": "P05", "short_name": "MGS pump tests", "full_reference": "Internal files", "read": "Yes"},
    ])
    write_table(book.create_sheet("Data Sources"), DATA_SOURCE_HEADERS, [
        {"id": "D02", "source": "Public drinking water wells", "holder": "MoDNR GIS"},
    ])
    book.save(path)
    return path


class TestDisagreementAgainst(unittest.TestCase):
    """ingest.disagreement_against on made-up rows (no workbook needed): every wording the workbook uses."""

    def row(self, basis, flagged=True):
        cell = types.SimpleNamespace(ref=lambda: "Aquifer Values!P9")
        return types.SimpleNamespace(disagreement=flagged, basis=basis, cells={"basis": cell})

    def against(self, basis, median=None):
        model = {"T": {"p10": None, "median": median, "p90": None}}
        return ingest.disagreement_against(self.row(basis), model, {"model.T.median": "Ozark Model by County!D9"} if median else {})[0]

    def test_each_wording(self):
        cases = [
            ("Pump tests: 3 wells, median 500. DISAGREEMENT: the local tests are 0.25 times the model median; run both.", 2000,
             (2000, "the model median", "Ozark Model by County!D9", True)),
            ("Yield estimate: 1 well, T 5,160. DISAGREEMENT: the local test is 5.4 times the map value of 960; run both.", None,
             (960, "the map value", "Aquifer Values!P9", True)),
            ("Test: T 2,871. Central = geometric mean of that test and the Bootheel average of 40,000. DISAGREEMENT: the test "
             "is 0.072 times the Bootheel average; run both.", None, (40000, "the Bootheel average", "Aquifer Values!P9", True)),
            ("Pump tests: 7 wells, median 2,783. Read from the USGS transmissivity maps (PP 1305, fig. 23): about 600 to 1,000. "
             "DISAGREEMENT: the local tests are 3.6 times the regional value; run both.", None,
             (774.6, "the regional value", "Aquifer Values!P9", True)),
        ]
        for basis, median, (T, what, cell, checked) in cases:
            with self.subTest(what):
                got = self.against(basis, median)
                self.assertEqual((got["T"], got["what"], got["cell"], got["checked"]), (T, what, cell, checked))

    def test_a_found_value_that_does_not_fit_the_ratio_is_not_checked(self):
        got = self.against("Pump tests: 1 well, T 15. Read from the USGS transmissivity maps (PP 1305, fig. 23): about 600 to "
                           "1,000. DISAGREEMENT: the local tests are 0.5 times the regional value; run both.")
        self.assertEqual(got["T"], 774.6)
        self.assertFalse(got["checked"], "0.5 x 774.6 is no number the basis states")

    def test_no_value_and_no_flag(self):
        none = self.against("DISAGREEMENT: the local tests are 3.6 times the regional value; run both.")
        self.assertIsNone(none["T"])
        self.assertIn("names no value", none["how"])
        self.assertEqual(ingest.disagreement_against(self.row("Plain basis.", flagged=False), {"T": {"median": None}}, {}),
                         (None, {}))


class TestTinyWorkbook(SchemaChecks, unittest.TestCase):
    """Runs without the real workbook, so CI exercises the reader, the cleaner and the ingest."""

    def setUp(self):
        self.folder = tempfile.mkdtemp(prefix="tiny-workbook-")
        # These tests state exactly which private words are known, so this computer's own internal-terms list (from
        # INTERNAL_TERMS_FILE or its usual place) must not join in: the setting names a file that does not exist.
        no_list = mock.patch.dict(os.environ, {"INTERNAL_TERMS_FILE": os.path.join(self.folder, "no-list.txt")})
        no_list.start()
        self.addCleanup(no_list.stop)
        self.path = make_tiny_workbook(os.path.join(self.folder, "tiny.xlsx"))
        self.wb = read_workbook(self.path)
        self.terms = privacy.load_terms(self.wb)

    def tearDown(self):
        shutil.rmtree(self.folder, ignore_errors=True)

    def test_reader_finds_columns_by_header(self):
        rows = {r.key: r for r in self.wb.aquifer_rows}
        bedrock = rows["Testa|Bedrock"]
        self.assertEqual((bedrock.T.low, bedrock.T.central, bedrock.T.high), (984, 2620, 14100))
        self.assertEqual((bedrock.S.low, bedrock.S.central, bedrock.S.high), (0.0001, 0.00016, 0.0046))
        self.assertEqual(bedrock.leakance.central, 5.6e-06)
        self.assertEqual(bedrock.source_ids, ["R01", "D02", "P04"])
        self.assertIsNone(rows["Testa|Alluvial"].leakance)
        # The columns were written backwards: "Lookup key" is the last column (Q), "Source IDs" the first (A).
        self.assertEqual(bedrock.cells["key"].column, "Q")
        self.assertEqual(bedrock.cells["source_ids"].column, "A")
        self.assertEqual(bedrock.T.cells["low"].ref(), "Aquifer Values!L5")

    def test_missing_header_stops_with_a_clear_error(self):
        path = make_tiny_workbook(os.path.join(self.folder, "missing.xlsx"), drop_header="T_central")
        with self.assertRaises(WorkbookError) as raised:
            read_workbook(path)
        self.assertIn("Sheet 'Aquifer Values' has no column headed 'T central' in row 4", str(raised.exception))

    def test_several_T_numbers_in_the_order_written(self):
        first = self.wb.pump_tests[0]
        self.assertEqual(first.T_values, [328, 2451, 513])
        self.assertEqual(first.rate_gpm, 360)
        self.assertEqual(first.rate_text, "360-310")
        self.assertEqual(first.minutes_pumped, 600)
        self.assertEqual(first.storage_reported, 4e-05)
        self.assertIs(first.used_in_workbook, False)
        self.assertEqual(self.wb.pump_tests[1].T_values, [512.9])
        self.assertEqual(self.wb.pump_tests[1].test_date, "1991-12-13")
        self.assertEqual(numbers_in("54,400; 58,000; 63,300"), [54400, 58000, 63300])
        self.assertEqual(numbers_in("1.5e-15 and 6*10^-6"), [1.5e-15, 6e-06])
        self.assertEqual(first_number("101.5 (99 to 110)"), 101.5)

    def test_rating_disagreement_and_other_sheets(self):
        rows = {r.key: r for r in self.wb.aquifer_rows}
        self.assertEqual(rows["Testa|Alluvial"].rating, 5)
        self.assertTrue(rows["Testa|Bedrock"].disagreement)
        self.assertFalse(rows["Testa|Alluvial"].disagreement)
        self.assertEqual(self.wb.reviewed, "2026-12-30")
        self.assertEqual(self.wb.reviewer_names, list(TINY_REVIEWERS))
        self.assertEqual(self.wb.public_well_tests[0].used_in_workbook, False)
        self.assertEqual(self.wb.public_well_tests[0].used_text, "No: pump test used instead")
        self.assertEqual(self.wb.published_values[0].T_values, [2146, 2821])
        self.assertEqual(self.wb.published_values[0].S_values, [0.0001, 0.002])
        self.assertEqual(self.wb.model_counties[0].T.central, 3290)
        self.assertEqual(self.wb.data_sources["D02"].short_name, "Public drinking water wells")
        self.assertEqual(self.wb.stated_counts["Start Here: Pump Tests"][0], 3)

    def test_clean_text_removes_private_words(self):
        basis = {r.key: r for r in self.wb.aquifer_rows}["Testa|Bedrock"].basis
        cleaned = privacy.clean_text(basis, self.terms)
        for word in (*TINY_REVIEWERS, "Example", "Specimen", TINY_OWNER_SURNAME, TINY_WL, TINY_BASECAMP_FILE,
                     "Basecamp"):
            self.assertNotIn(word.casefold(), cleaned.casefold())
        self.assertIn("The private well pump test gave 1,000", cleaned)
        self.assertIn("Checked by MGS staff.", cleaned)
        self.assertIn("DISAGREEMENT", cleaned)
        self.assertEqual(privacy.clean_text("Near 600 E. County Rd. in Testa", self.terms), "Near in Testa")
        self.assertEqual(privacy.clean_text("The Smith test (site 2) failed.", self.terms), "The site 2 test failed.")
        clean = "Pump tests: 3 wells, median 513 (range 471 to 521)."
        self.assertIs(privacy.clean_text(clean, self.terms), clean, "clean text comes back unchanged")
        self.assertEqual(privacy.problems_in_text(basis, self.terms)[:3],
                         ["a staff name", "the word Basecamp", "an MGS WL number"])

    def test_private_internal_terms_list_is_used(self):
        listed = os.path.join(self.folder, "internal-terms.txt")
        Path(listed).write_text("\nZebrafish Project\n\n", encoding="utf-8")
        terms = self.terms.merged(privacy.read_internal_terms(listed))
        self.assertEqual(terms.internal, ["Zebrafish Project"])
        self.assertEqual(privacy.clean_text("From the zebrafish project files, T 500.", terms),
                         "From the files, T 500.")
        self.assertEqual(privacy.problems_in_text("Zebrafish Project", terms), ["an internal term"])
        missing = privacy.read_internal_terms(os.path.join(self.folder, "none.txt"))
        self.assertEqual(missing.internal, [])

    def test_ingest_writes_the_schema_with_provenance_clean_and_deterministic(self):
        out = os.path.join(self.folder, "values", "county_values.json")
        self.assertEqual(run_ingest("--workbook", self.path, "--out", out), 0)
        first = Path(out).read_bytes()
        self.assertEqual(run_ingest("--workbook", self.path, "--out", out), 0)
        self.assertEqual(Path(out).read_bytes(), first, "a rerun changes nothing")

        values = json.loads(first)
        self.check_schema(values, rows_expected=2)
        book = open_values(self.path)
        try:
            self.check_provenance(values, book)
        finally:
            book.close()
        self.assertEqual(values["made"], "2026-12-30", "made defaults to the review date")
        self.assertEqual(values["reviewed"], "2026-12-30")

        bedrock = values["rows"][0]
        self.assertEqual(bedrock["model"]["layer"], "Ozark Aquifer")
        self.assertEqual(bedrock["model"]["T"], {"p10": 728, "median": 3290, "p90": 7020})
        self.assertEqual(bedrock["provenance"]["model.T.median"], "Ozark Model by County!D5")
        self.assertEqual(bedrock["sources"], [{"id": "R01", "name": "PP 1854 and model v1.1"},
                                              {"id": "D02", "name": "Public drinking water wells"},
                                              {"id": "P04", "name": "MoDNR pump tests"}])
        self.assertIsNone(values["rows"][1]["model"]["layer"], "alluvium is outside the Ozark model")

        text = first.decode("utf-8")
        self.assertEqual(privacy.scan_values_file(out, self.terms), [])
        for word in (*TINY_REVIEWERS, TINY_OWNER_SURNAME, TINY_WL, TINY_BASECAMP_FILE, "Basecamp", "County Rd",
                     "Testa 01", "Unrealistic", "360-310"):
            self.assertNotIn(word, text)

        made = run_ingest("--workbook", self.path, "--out", out, "--made", "2026-12-31T04:00:00Z")
        self.assertEqual(made, 0)
        self.assertEqual(json.loads(Path(out).read_text())["made"], "2026-12-31T04:00:00Z")

    def test_privacy_scan_catches_planted_problems(self):
        out = os.path.join(self.folder, "planted.json")
        values = ingest.build_values(self.wb, terms=self.terms)
        values["rows"][0]["basis"] = f"From Basecamp. Owner {TINY_OWNER_SURNAME}. WL {TINY_WL}. {TINY_REVIEWERS[1]}."
        values["rows"][1]["wells"] = [{"well": "City of Testa, well 2"}]
        Path(out).write_text(ingest.to_json(values), encoding="utf-8")
        problems = privacy.scan_values_file(out, self.terms)
        joined = " ".join(problems)
        for kind in ("a staff name", "the word Basecamp", "an MGS WL number", "a private owner name",
                     "per-well key 'wells'"):
            self.assertIn(kind, joined)
        for word in (TINY_OWNER_SURNAME, TINY_WL, *TINY_REVIEWERS):
            self.assertNotIn(word, joined, "problems never repeat the private words")
        # And the ingest refuses to write such a file: write_values scans first.
        refused = ingest.write_values(values, os.path.join(self.folder, "refused.json"), self.terms)
        self.assertTrue(refused)
        self.assertFalse(os.path.exists(os.path.join(self.folder, "refused.json")))


# ---------------------------------------------------------------- the real workbook

@unittest.skipUnless(WORKBOOK, SKIP)
class TestValuesFile(SchemaChecks, unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.wb = read_workbook(WORKBOOK)
        cls.terms = privacy.load_terms(cls.wb)
        cls.values = ingest.build_values(cls.wb, terms=cls.terms)
        cls.text = ingest.to_json(cls.values)
        cls.folder = tempfile.mkdtemp(prefix="county-values-")

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.folder, ignore_errors=True)

    def test_schema(self):
        self.check_schema(self.values, rows_expected=360)
        self.assertEqual(self.values["reviewed"], "2026-12-30")
        self.assertEqual(self.values["made"], "2026-12-30")
        self.assertEqual(self.values["source"]["sha256"], self.wb.sha256)
        self.assertEqual(self.values["source"]["file_name"], Path(WORKBOOK).name)

    def test_values_are_the_workbooks_own(self):
        for row, record in zip(self.values["rows"], self.wb.aquifer_rows):
            self.assertEqual(row["key"], record.key)
            self.assertEqual(row["T"], {"low": record.T.low, "central": record.T.central, "high": record.T.high})
            self.assertEqual(row["S"], {"low": record.S.low, "central": record.S.central, "high": record.S.high})
            self.assertEqual(row["rating"], record.rating)
            self.assertEqual(row["disagreement"], record.disagreement)
            self.assertEqual([s["id"] for s in row["sources"]], record.source_ids)
        self.assertEqual(sum(1 for r in self.values["rows"] if r["disagreement"]),
                         sum(1 for r in self.wb.aquifer_rows if "DISAGREEMENT" in r.basis))
        wright = {r["key"]: r for r in self.values["rows"]}["Wright|Bedrock"]
        self.assertEqual(wright["model"]["T"], {"p10": 1500, "median": 2340, "p90": 4290})

    def test_every_disagreement_names_the_value_it_was_compared_with(self):
        # workbook-rules verify round 1: six flagged rows have no model median; their basis names the value instead.
        rows = {r["key"]: r for r in self.values["rows"]}
        flagged = [r for r in rows.values() if r["disagreement"]]
        self.assertEqual(len(flagged), 40)
        for row in flagged:
            against = row["disagreement_against"]
            self.assertGreater(against["T"], 0, row["key"])
            self.assertTrue(against["checked"], f"{row['key']}: {against}")
            self.assertEqual(row["provenance"]["disagreement_against.T"], against["cell"])
            if against["what"] == "the model median":
                self.assertEqual(against["T"], row["model"]["T"]["median"], row["key"])
        expected = {"Montgomery|Bedrock": (960, "the map value"), "Madison|Bedrock": (524, "the regional value"),
                    "Pike|Bedrock": (690, "the regional value"), "Scott|Alluvial": (40000, "the Bootheel average"),
                    "Ste. Genevieve|Alluvial": (36100, "the regional value"),
                    "Callaway|Bedrock": (774.6, "the regional value")}      # geometric mean of the map reading 600 to 1,000
        for key, (T, what) in expected.items():
            self.assertEqual((rows[key]["disagreement_against"]["T"], rows[key]["disagreement_against"]["what"]), (T, what), key)

    def test_provenance_for_every_number(self):
        book = open_values(WORKBOOK)
        try:
            self.check_provenance(self.values, book)
        finally:
            book.close()

    def test_privacy_scan_is_clean(self):
        out = os.path.join(self.folder, "scan.json")
        Path(out).write_text(self.text, encoding="utf-8")
        self.assertEqual(privacy.scan_values_file(out, self.terms), [])
        lowered = self.text.casefold()
        self.assertNotIn("basecamp", lowered)
        for name in self.wb.reviewer_names:
            self.assertNotIn(name.casefold(), lowered, "a reviewer's name is in the values file")
        for surname in self.terms.owner_surnames:
            self.assertNotRegex(self.text, rf"\b{surname}\b", "a private owner's name is in the values file")

    def test_output_is_deterministic(self):
        first, second = os.path.join(self.folder, "a.json"), os.path.join(self.folder, "b.json")
        self.assertEqual(run_ingest("--workbook", WORKBOOK, "--out", first), 0)
        self.assertEqual(run_ingest("--workbook", WORKBOOK, "--out", second), 0)
        self.assertEqual(Path(first).read_bytes(), Path(second).read_bytes())
        self.assertEqual(Path(first).read_text(encoding="utf-8"), self.text)

    def test_committed_file_matches_this_workbook(self):
        """The committed values file is what the ingest makes, apart from the fields task 015 fills."""
        if not ingest.DEFAULT_OUT.exists():
            self.skipTest(f"{ingest.DEFAULT_OUT} is not there yet")
        committed = json.loads(ingest.DEFAULT_OUT.read_text(encoding="utf-8"))
        if committed["source"]["sha256"] != self.wb.sha256:
            self.skipTest("the committed values file was made from a different workbook")

        def ingest_part(values):
            top = {k: v for k, v in values.items() if k in TOP_KEYS and k not in FILLED_LATER and k != "rows"}
            rows = [{k: v for k, v in row.items() if k in ROW_KEYS and k not in FILLED_LATER}
                    for row in values["rows"]]
            return top, rows

        self.assertEqual(ingest_part(committed), ingest_part(self.values))

    def test_no_per_well_data(self):
        rows = self.values["rows"]
        self.assertEqual(len({r["key"] for r in rows}), len(rows), "one row per county and slot")
        for row in rows:
            self.assertEqual(list(row), ROW_KEYS)
        text = self.text
        for test in self.wb.pump_tests:
            # WL numbers, internal file locations and per-well test numbers stay out.
            if test.wl_number and test.wl_number.isdigit():
                self.assertNotRegex(text, rf"(?<![\d,.]){test.wl_number}(?![\d,])", "a WL number is written")
            if test.location:
                self.assertNotIn(test.location, text, "a source location is written")
            if test.rate_text and not test.rate_text.replace(".", "").isdigit():
                self.assertNotIn(test.rate_text, text, "a pump-test rate is written")
        for key in ("pump_tests", "public_well_tests", "wells", "wl_number", "owner", "address"):
            self.assertNotIn(f'"{key}"', text)


if __name__ == "__main__":
    unittest.main()
