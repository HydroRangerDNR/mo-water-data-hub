"""
Drought orders that also cover counties entering drought after they are signed.

EO 25-29 (September 22, 2025) does not name Macon County, which entered
moderate drought while the order was in force. With the date set to November 18,
2025 the survey must say to check that order, with its link, and never that no
order covers the county. Everywhere else it must read as it did before.
"""

import re
import unittest
from unittest import mock

from analysis.tests import test_page_one as page_one
from analysis.tests.test_page_one import every_text, row, survey

PLACES = {"macon": (39.74, -92.47), "cole": (38.57, -92.25)}  # EO 25-29 names Cole County, not Macon County
ORDER_URL = "https://www.sos.mo.gov/"
CHECK = "EO 25-29 also covers counties that later enter moderate drought or worse. It does not name Macon County; check the order."
CHECK_ENDED = ("EO 25-29, which ended Dec 1, 2025, also covered counties that later entered moderate drought or worse. It does not name "
               "Macon County; check the order.")


def orders(as_of=None, in_force=(), **changes):
    """The orders file, as if last checked on a day when these orders were in force. changes: to those orders."""
    document = page_one.orders_to_2026()
    if as_of:
        document["as_of"] = document["metadata"]["data_date"] = as_of
    for order in document["declarations"]:
        if order["id"] in in_force:
            order.update(status="in force", **changes)
    return document


@mock.patch.dict(page_one.PLACES, PLACES)
class TestLaterCounties(unittest.TestCase):

    def parts(self, place, document):
        """(page one's drought facts, the orders section, the evidence card's facts) at a place."""
        report = survey(place, data={"drought_declarations.json": document})
        self.report = report
        return (row(report, "drought")[1], next(s for s in report["sections"] if s["id"] == "declarations"),
                [f["text"] for f in next(c for c in report["graphics"]["evidence"] if c["cite"] == ".12")["facts"]])

    def test_an_order_that_may_cover_the_county_is_named_with_its_link(self):
        facts, section, card = self.parts("macon", orders("2025-11-18", ["EO 25-29"]))
        self.assertEqual(facts, "As of Nov 18, 2025, no governor's drought order in force names Macon County. " + CHECK + " No order in force declares a drought emergency anywhere in Missouri.")
        self.assertEqual(section["summary"][:2], ["No drought declaration in force on Nov 18, 2025 names Macon County or covers the "
                                                  "whole state.", CHECK])
        self.assertEqual([(link["after"], link["text"]) for link in section["links"]], [(CHECK, "Read EO 25-29")])
        self.assertTrue(section["links"][0]["url"].startswith(ORDER_URL))
        self.assertEqual(section["tables"][0]["rows"], [])
        self.assertIn(CHECK, card)
        # Nowhere does the survey say that no order covers the county, or that this one does.
        for text in every_text(self.report):
            self.assertNotRegex(text, r"(?i)in force (on [^.]+ )?covers (the county|Macon)|EO 25-29 covers")

    def test_severe_drought_has_its_own_words(self):
        facts, _, _ = self.parts("macon", orders("2025-11-18", ["EO 25-29"], later_counties_from=2))
        self.assertIn("EO 25-29 also covers counties that later enter severe drought or worse.", facts)

    def test_a_county_the_order_names_reads_as_before(self):
        facts, section, card = self.parts("cole", orders("2025-11-18", ["EO 25-29"]))
        self.assertEqual(facts, "As of Nov 18, 2025, drought order EO 25-29 covers Cole County until Dec 1, 2025. "
                                "No order in force declares a drought emergency anywhere in Missouri.")
        self.assertEqual(section["summary"][0], "1 declaration in force on Nov 18, 2025 covers Cole County or the whole state.")
        self.assertEqual(section["links"], [])
        self.assertFalse([text for text in card if "check the order" in text])

    def test_an_order_that_has_ended_since_says_so(self):
        """The list was checked on Nov 18 and the order ended on Dec 1: page one, section 6 and the evidence card all give that date."""
        ended = orders("2025-11-18")
        next(o for o in ended["declarations"] if o["id"] == "EO 25-29")["status"] = "expired"  # as the refresh publishes it
        facts, section, card = self.parts("macon", ended)
        self.assertIn(CHECK_ENDED, facts)
        self.assertEqual(section["summary"][1], CHECK_ENDED)
        self.assertEqual([(link["after"], link["text"]) for link in section["links"]], [(CHECK_ENDED, "Read EO 25-29")])
        self.assertIn(CHECK_ENDED, card)
        facts, section, card = self.parts("cole", ended)
        self.assertIn("drought order EO 25-29 covers Cole County until Dec 1, 2025.", facts)
        self.assertEqual(section["summary"][0], "1 declaration in force on Nov 18, 2025 covers Cole County or the whole state. "
                                                "EO 25-29 ended Dec 1, 2025.")
        self.assertIn("EO 25-29 (Cole County), signed Sep 22, 2025, ended Dec 1, 2025: the order's text does not declare a state of "
                      "emergency citing section 44.100.", card)

    def test_an_emergency_that_has_ended_since_says_so(self):
        ended = orders("2025-11-18")
        next(o for o in ended["declarations"] if o["id"] == "EO 25-29").update(status="expired", states_emergency_under_44_100=True)
        for place, county in (("macon", "86 counties, among them Audrain County, Barry County and Bates County"), ("cole", "86 counties, among them Cole County")):
            _, section, card = self.parts(place, ended)
            self.assertIn(", signed Sep 22, 2025, ended Dec 1, 2025).", row(self.report, "drought")[0])
            self.assertEqual(section["summary"][0], "EO 25-29, signed Sep 22, 2025 and ended Dec 1, 2025, declared a drought emergency under "
                             f"section 44.100 for {county}. Subsection 12 covers an emergency in any part of the state.")
            self.assertEqual(sum("ended Dec 1, 2025: the order's text declares a state of emergency" in text for text in card), 1, card)
            self.assertEqual(" ".join(section["summary"]).count("EO 25-29 ended"), 0)  # said once

    def test_a_county_another_order_names_needs_no_check(self):
        # EO 25-34 added Macon County on November 26, 2025, when EO 25-29 was still in force.
        facts, section, _ = self.parts("macon", orders("2025-11-28", ["EO 25-29", "EO 25-34"]))
        self.assertIn("drought order EO 25-34 covers Macon County until Apr 1, 2026.", facts)
        self.assertNotIn("check the order", facts)
        self.assertEqual(section["links"], [])

    def test_an_order_that_a_later_one_extended_gives_both_dates(self):
        """EO 26-09 extended EO 25-34 as a whole, to September 1, 2026, and does not name Cole County."""
        said = "Apr 1, 2026; extended to Sep 1, 2026 by EO 26-09"
        in_table = "2026-04-01; extended to 2026-09-01 by EO 26-09"   # the tables write every date one way
        # While it was in force past its own end date, and after it ended.
        facts, section, card = self.parts("cole", orders("2026-06-01"))
        self.assertIn("As of Jun 1, 2026, drought order EO 25-34 covers Cole County until Sep 1, 2026.", facts)
        self.assertEqual([(r["order"], r["ends"]) for r in section["tables"][0]["rows"]], [("EO 25-34", in_table)])
        document = orders("2026-12-22")
        for order in document["declarations"]:
            order["status"] = "expired"
        facts, section, card = self.parts("cole", document)
        self.assertIn("no governor's drought order in force covers Cole County", facts)
        self.assertEqual({r["order"]: r["ends"] for r in section["tables"][1]["rows"]}["EO 25-34"], in_table)
        for column in ("signed", "ends"):
            self.assertFalse([r[column] for r in section["tables"][1]["rows"] if not re.match(r"\d{4}-\d\d-\d\d(;|$)", r[column])])
        self.assertTrue([text for text in card if text.startswith(f"Most recent order in the file naming the county: EO 25-34, signed Nov 26, 2025, ending {said}; ")], card)
        # Before the later order was signed, the first one had its own end date.
        _, section, _ = self.parts("cole", orders("2026-03-30"))
        self.assertEqual({r["order"]: r["ends"] for r in section["tables"][0]["rows"]}["EO 25-34"], "2026-04-01")

    def test_an_emergency_elsewhere_hides_no_order_to_check(self):
        document = orders("2025-11-18", ["EO 25-29"])
        document["declarations"].append({"id": "EO 99-01", "title": "Made-up order for this test", "signed": "2025-11-01",
                                         "expires": None, "status": "in force", "area": ["Butler County"], "area_geoids": ["29023"],
                                         "states_emergency_under_44_100": True})
        for said in self.parts("macon", document)[0], " ".join(self.parts("macon", document)[1]["summary"]):
            self.assertIn(CHECK, said)

    def test_an_order_without_the_clause_reads_as_before(self):
        facts, section, _ = self.parts("macon", orders("2025-11-18", ["EO 25-29"], later_counties_from=None))
        self.assertEqual(facts, "As of Nov 18, 2025, no governor's drought order in force covers Macon County, and none declares a "
                                "drought emergency anywhere in Missouri.")
        self.assertEqual(section["summary"][0], "No drought declaration in force on Nov 18, 2025 covers Macon County or the whole state.")
        self.assertEqual(section["tables"][0]["empty"], "No declaration in force covers the county or the state.")

    def test_with_no_order_in_force_the_field_changes_nothing(self):
        # As on Dec 22, 2026, when the list was last checked: every order on file has ended.
        document = orders("2026-12-22")
        for order in document["declarations"]:
            order["status"] = "expired"
        with_field = self.parts("macon", document)
        for order in document["declarations"]:
            del order["later_counties_from"]
        self.assertEqual(self.parts("macon", document), with_field)
        self.assertIn("No drought declaration in force on Dec 22, 2026 covers Macon County or the whole state.", with_field[1]["summary"])


if __name__ == "__main__":
    unittest.main()
