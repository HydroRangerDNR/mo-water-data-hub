"""
Checks on read_workbook() against the DNR county workbook itself.

The workbook is never committed (its Pump Tests sheet holds per-well internal
MGS test analyses), so these tests skip, saying so, unless MGS_WORKBOOK names
it. The reader is also exercised without the workbook, on a tiny workbook
built in test_ingest.py, so CI always runs it.

    MGS_WORKBOOK=/path/to/workbook.xlsx python -m unittest pipeline.drawdown_values.tests.test_read_workbook -v
"""

import os
import unittest
import warnings

from pipeline.drawdown_values.read_workbook import (
    AQUIFER_HEADERS, AQUIFER_VALUES, WorkbookError, _column_letter, find_columns, first_number, numbers_in,
    parse_rating, pump_test_count_check, read_workbook,
)

WORKBOOK = os.environ.get("MGS_WORKBOOK")
SKIP = ("MGS_WORKBOOK is not set. The DNR county workbook is never committed, so these checks run only "
        "where it is present: set MGS_WORKBOOK=/path/to/workbook.xlsx")

# The workbook reviewed by Missouri Geological Survey staff on 2026-12-30.
# The exact counts below are for this file; a newer workbook skips them, saying so.
REVIEWED_SHA256 = "f1755cc1a970aaeef37d47e021550824229400bc78a45b7dfb02454172c1f721"
REVIEWED_COUNTS = {
    "aquifer_rows": 360,
    "pump_tests": 635,
    "pump_tests_used": 527,
    "pump_tests_not_used": 108,
    "pump_test_wells_used": 436,
    "public_well_tests": 116,
    "published_values": 111,
    "model_counties": 64,
    "references": 87,
    "data_sources": 18,
    "disagreement_rows": 40,
}


def open_values(path):
    """The workbook as openpyxl sees it, to check that a Cell really holds its number."""
    import openpyxl
    with warnings.catch_warnings():
        warnings.filterwarnings("ignore", message="Data Validation extension is not supported")
        return openpyxl.load_workbook(path, data_only=True)


@unittest.skipUnless(WORKBOOK, SKIP)
class TestReadWorkbook(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.wb = read_workbook(WORKBOOK)
        cls.book = open_values(WORKBOOK)

    @classmethod
    def tearDownClass(cls):
        cls.book.close()

    def is_reviewed_file(self):
        return self.wb.sha256 == REVIEWED_SHA256

    def value_at(self, cell):
        return self.book[cell.sheet][f"{cell.column}{cell.row}"].value

    # ---------------------------------------------------------- counts

    def test_360_aquifer_rows(self):
        rows = self.wb.aquifer_rows
        self.assertEqual(len(rows), 360)
        self.assertEqual(len({r.key for r in rows}), 360, "every county and slot once")
        for r in rows:
            self.assertEqual(r.key, f"{r.county}|{r.slot}")
        # Start Here says the same.
        self.assertEqual(self.wb.stated_counts["Start Here: Aquifer Values"][0], 360)

    def test_counts_on_each_sheet(self):
        if not self.is_reviewed_file():
            self.skipTest("a different workbook from the one reviewed on 2026-12-30; exact counts not checked")
        wb = self.wb
        check = pump_test_count_check(wb)
        got = {
            "aquifer_rows": len(wb.aquifer_rows),
            "pump_tests": check["counted"],
            "pump_tests_used": check["used"],
            "pump_tests_not_used": check["not_used"],
            "pump_test_wells_used": check["wells_used"],
            "public_well_tests": len(wb.public_well_tests),
            "published_values": len(wb.published_values),
            "model_counties": len(wb.model_counties),
            "references": len(wb.references),
            "data_sources": len(wb.data_sources),
            "disagreement_rows": sum(1 for r in wb.aquifer_rows if r.disagreement),
        }
        self.assertEqual(got, REVIEWED_COUNTS)
        # Both statements of the public-well count agree with the sheet.
        self.assertEqual(wb.stated_counts["Start Here: Public Well Tests"][0], len(wb.public_well_tests))
        self.assertEqual(wb.stated_counts["Public Well Tests note"][0], len(wb.public_well_tests))

    def test_pump_test_count_is_635_and_start_here_is_one_short(self):
        """
        Start Here says 634 pump-test analyses; the Pump Tests note says 635.
        Counting the rows gives 635 (527 used and 108 listed but not used, the
        note's own split). The one row Start Here misses is the St. Clair County
        Brush Creek test (source P06), added last on December 30, 2026.
        """
        if not self.is_reviewed_file():
            self.skipTest("a different workbook from the one reviewed on 2026-12-30")
        check = pump_test_count_check(self.wb)
        note = self.wb.stated_counts["Pump Tests note"][0]
        start_here = self.wb.stated_counts["Start Here: Pump Tests"][0]
        self.assertEqual(check["counted"], note)
        self.assertEqual(note, 635)
        self.assertEqual(start_here, 634)
        p06 = [t for t in self.wb.pump_tests if t.source_id == "P06"]
        self.assertEqual(len(p06), 1)
        self.assertEqual(check["counted"] - len(p06), start_here)
        self.assertIs(self.wb.pump_tests[-1], p06[0], "the P06 test is the last row")

    # ---------------------------------------------------------- cells

    def test_every_number_has_a_cell(self):
        for r in self.wb.aquifer_rows:
            for name in ("T", "S", "leakance"):
                values = getattr(r, name)
                if values is None:
                    continue
                for part in ("low", "central", "high"):
                    number = getattr(values, part)
                    if number is None:
                        continue
                    cell = values.cells[part]
                    self.assertEqual((cell.sheet, cell.row), (AQUIFER_VALUES, r.cell.row))
                    self.assertEqual(self.value_at(cell), number, f"{r.key} {name}.{part}")
            if r.rating is not None:
                self.assertEqual(parse_rating(self.value_at(r.cells["rating"]), r.cells["rating"]), r.rating)

        for t in self.wb.pump_tests:
            for name in ("rate_gpm", "minutes_pumped", "storage_reported", "well_depth_ft"):
                if getattr(t, name) is not None:
                    self.assertEqual(first_number(self.value_at(t.cells[name])), getattr(t, name),
                                     f"{t.cell.ref()} {name}")
            if t.T_values:
                self.assertEqual(numbers_in(self.value_at(t.cells["T_values"])), t.T_values)

        for t in self.wb.public_well_tests:
            for name in ("depth_ft", "casing_ft", "diameter_in", "static_level_ft", "yield_gpm", "drawdown_ft",
                         "specific_capacity", "T_estimated"):
                if getattr(t, name) is not None:
                    self.assertEqual(self.value_at(t.cells[name]), getattr(t, name), f"{t.cell.ref()} {name}")

        for p in self.wb.published_values:
            for values, text_field in ((p.T_values, "T_text"), (p.S_values, "S_text"), (p.K_values, "K_text")):
                if values:
                    self.assertEqual(numbers_in(self.value_at(p.cells[text_field])), values)

        for m in self.wb.model_counties:
            for values in (m.T, m.leakance):
                for part in ("low", "central", "high"):
                    if getattr(values, part) is not None:
                        self.assertEqual(self.value_at(values.cells[part]), getattr(values, part))
            for name in ("ozark_share", "thickness_median_ft", "S_median", "confined_share", "springfield_T_median",
                         "st_francois_T_median", "st_francois_S_median", "st_francois_leakance_median"):
                if getattr(m, name) is not None:
                    self.assertEqual(self.value_at(m.cells[name]), getattr(m, name), f"{m.county} {name}")

        for reference in list(self.wb.references.values()) + list(self.wb.data_sources.values()):
            self.assertEqual(str(self.value_at(reference.cell)).strip(), reference.short_name)

    # ---------------------------------------------------------- header lookup

    def test_header_lookup(self):
        header_row = [c.value for c in self.book[AQUIFER_VALUES][4]]
        columns = find_columns(header_row, AQUIFER_HEADERS, AQUIFER_VALUES)
        letters = {name: _column_letter(number) for name, number in columns.items()}
        self.assertEqual(letters["key"], "A")
        self.assertEqual((letters["T_low"], letters["T_central"], letters["T_high"]), ("F", "G", "H"))
        self.assertEqual(letters["rating"], "O")
        self.assertEqual(letters["source_ids"], "Q")
        with self.assertRaises(WorkbookError) as raised:
            find_columns([h for h in header_row if h != "T central"], AQUIFER_HEADERS, AQUIFER_VALUES)
        self.assertIn("'T central'", str(raised.exception))
        self.assertIn(AQUIFER_VALUES, str(raised.exception))

    # ---------------------------------------------------------- what the rows say

    def test_ratings_and_disagreement(self):
        for r in self.wb.aquifer_rows:
            self.assertIn(r.rating, (1, 2, 3, 4, 5), r.key)
            self.assertTrue(r.rating_text.startswith(str(r.rating)))
            self.assertEqual(r.disagreement, "DISAGREEMENT" in r.basis)
        rows = {r.key: r for r in self.wb.aquifer_rows}
        self.assertEqual(rows["Adair|Bedrock"].rating, 5)
        self.assertEqual(rows["Adair|Bedrock"].rating_text, "5 Regional or analog value")
        self.assertTrue(rows["Wright|Bedrock"].disagreement)

    def test_review_date_and_reviewer_line(self):
        self.assertEqual(self.wb.reviewed, "2026-12-30")
        # The names are read at run time only to strip them; nothing here repeats them.
        self.assertEqual(len(self.wb.reviewer_names), 2)

    def test_removed_and_listed_tests(self):
        """
        SPADE well 1 and Eureka well 9 are still rows on Pump Tests, marked not used
        ("removed from the county value at MoDNR's direction, December 30, 2026"),
        and the Aquifer Values rows for Montgomery and St. Louis say so. The St. Clair
        County Brush Creek test (P06) is listed and not used; St. Clair stays rating 4.
        """
        if not self.is_reviewed_file():
            self.skipTest("a different workbook from the one reviewed on 2026-12-30")
        tests = self.wb.pump_tests

        def one(county, *words):
            found = [t for t in tests if t.county == county and all(w in t.well for w in words)]
            self.assertEqual(len(found), 1, f"{county} {words}")
            return found[0]

        removed_note = "removed from the county value at MoDNR's direction, December 30, 2026"
        spade_1 = one("Montgomery", "SPADE", "well 1")
        spade_2 = one("Montgomery", "SPADE", "well 2")
        eureka_9 = one("St. Louis", "Eureka", "well 9")
        brush_creek = one("St. Clair", "Brush Creek")
        self.assertIs(spade_1.used_in_workbook, False)
        self.assertIn(removed_note, spade_1.notes)
        self.assertIs(spade_2.used_in_workbook, True)
        self.assertIs(eureka_9.used_in_workbook, False)
        self.assertIn(removed_note, eureka_9.notes)
        self.assertIs(brush_creek.used_in_workbook, False)
        self.assertEqual(brush_creek.source_id, "P06")
        self.assertTrue(brush_creek.notes.startswith("Not used"))

        rows = {r.key: r for r in self.wb.aquifer_rows}
        self.assertIn("Listed but not used: SPADE well 1", rows["Montgomery|Bedrock"].basis)
        self.assertIn("Eureka well 9", rows["St. Louis|Bedrock"].basis)
        self.assertIn("listed but not used", rows["St. Louis|Bedrock"].basis)
        self.assertEqual(rows["St. Clair|Bedrock"].rating, 4)
        self.assertIn("source P06) is listed on Pump Tests but not used", rows["St. Clair|Bedrock"].basis)

    def test_several_lines_on_one_test(self):
        """
        In this workbook every Pump Tests T cell holds one number. The 1991 Norwood
        test's three lines are in its notes: 328 and 2,451 there, and the late line,
        513, in the T cell (512.9). The reader keeps every number a T cell holds, in
        order, so a cell written "328, 2,451, 513" gives three (test_ingest checks it).
        """
        if not self.is_reviewed_file():
            self.skipTest("a different workbook from the one reviewed on 2026-12-30")
        self.assertTrue(all(len(t.T_values) == 1 for t in self.wb.pump_tests if t.T_values))
        norwood = [t for t in self.wb.pump_tests if t.county == "Wright" and "1991" in t.well]
        self.assertEqual(len(norwood), 1)
        self.assertEqual(norwood[0].T_values, [512.9])
        self.assertIn("(328 ft²/day)", norwood[0].notes)
        self.assertIn("(2,451)", norwood[0].notes)


if __name__ == "__main__":
    unittest.main()
