"""
Checks on the governor's drought orders (drought_declarations.json). If any
check fails, the nightly job turns red and the new data is not saved, so
the website keeps the last good copy.

  published - the published file is the hand-kept list, unchanged, with
              its checked time and metadata, and it passes every check
  counts    - each order's county list has the number of counties the
              order itself states (53, 60, 88, 85 plus the City of St.
              Louis, and those plus 21)
  fields    - every record has the contract's fields; ids, dates, status
              words, web addresses and the section 44.100 flag are valid
  checker   - the checks catch each kind of mistake (made-up bad records)
  new-order look - the governor's list is read correctly, and a failed
              look costs nothing but a log line
  nightly   - the source is in the nightly list, so build_all runs it
"""

import copy
import io
import unittest
from datetime import date
from unittest import mock

from pipeline.reference_check import load_reference
from pipeline.source_tools import central_today
from pipeline.sources import ALL_SOURCES, drought_declarations as source
from pipeline.tests.helpers import age_days, load

# A fixed "today" for the made-up mistakes below, so they never depend on the calendar.
TODAY = date(2026, 12, 22)


class TestPublishedFile(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.data = load(source.OUTPUT_FILE)
        cls.reference = load_reference(source.REFERENCE_FILE)
        cls.counties = source.county_codes()
        cls.by_id = {d["id"]: d for d in cls.data["declarations"]}

    def test_same_as_hand_kept_list(self):
        self.assertEqual(self.data["declarations"], self.reference["declarations"])
        self.assertEqual(self.data["as_of"], self.reference["as_of"])
        self.assertEqual(self.data["note"], self.reference["note"])
        self.assertEqual(self.data["metadata"]["record_count"], len(self.data["declarations"]))

    def test_checked_recently(self):
        self.assertLessEqual(age_days(self.data), source.REFRESH_DAYS + 2)
        self.assertEqual(self.data["checked"], self.data["metadata"]["retrieved_utc"])

    def test_passes_every_check(self):
        # Judged against today's date in Missouri, as the nightly build does.
        self.assertEqual(source.validate(self.data, self.counties, central_today()), [])

    def test_contract_fields(self):
        for record in self.data["declarations"]:
            for field in source.REQUIRED_FIELDS:
                self.assertIn(field, record, record["id"])

    def test_orders_2022_to_2026(self):
        # Every drought order signed from 2022 through Dec 22, 2026, as
        # verified on Dec 22, 2026 (a later order may be added above these).
        expected = {"EO 22-04": "2022-07-21", "EO 22-07": "2022-11-28", "EO 23-05": "2023-05-31",
                    "EO 23-10": "2023-11-17", "EO 24-05": "2024-04-26", "EO 24-13": "2024-10-29",
                    "EO 25-29": "2025-09-22", "EO 25-34": "2025-11-26", "EO 26-09": "2026-03-31"}
        for order_id, signed in expected.items():
            self.assertEqual(self.by_id[order_id]["signed"], signed, order_id)
            # None of these declares a state of emergency under section 44.100.
            self.assertIs(self.by_id[order_id]["states_emergency_under_44_100"], False, order_id)

    def test_county_counts_match_the_orders(self):
        stated = {"EO 22-04": 53, "EO 23-05": 60, "EO 24-13": 88,
                  "EO 25-29": 86,          # 85 counties and the City of St. Louis
                  "EO 25-34": 86 + 21}     # those plus 21 added counties
        for order_id, count in stated.items():
            self.assertEqual(len(self.by_id[order_id]["area"]), count, order_id)
        self.assertIn("St. Louis city", self.by_id["EO 25-29"]["area"])

    def test_extension_chain(self):
        self.assertEqual(self.by_id["EO 26-09"]["extends"], "EO 25-34")
        self.assertEqual(self.by_id["EO 25-34"]["extends"], "EO 25-29")
        self.assertEqual(self.by_id["EO 23-05"]["extended_by"], ["EO 23-10", "EO 24-05"])

    def test_in_nightly_list(self):
        self.assertIn(source, ALL_SOURCES)


class TestChecker(unittest.TestCase):
    """The checks catch each kind of mistake a person could make when typing."""

    @classmethod
    def setUpClass(cls):
        cls.good = load_reference(source.REFERENCE_FILE)
        cls.counties = source.county_codes()

    def problems_after(self, change):
        """The problems found after applying change(first record) to a copy of the list."""
        document = copy.deepcopy(self.good)
        change(document["declarations"][0])
        return source.validate(document, self.counties, TODAY)

    def test_good_list_passes(self):
        self.assertEqual(source.validate(self.good, self.counties, TODAY), [])

    def test_bad_date(self):
        self.assertTrue(self.problems_after(lambda r: r.update(signed="07/21/2022")))
        self.assertTrue(self.problems_after(lambda r: r.update(expires="2022-02-30")))

    def test_insecure_address(self):
        self.assertTrue(self.problems_after(lambda r: r.update(url="http://www.sos.mo.gov/")))

    def test_unknown_status_and_county(self):
        self.assertTrue(self.problems_after(lambda r: r.update(status="active")))
        self.assertTrue(self.problems_after(lambda r: r.update(area=["Jackson"])))

    def test_status_must_agree_with_dates(self):
        # Marked in force, but its end date has passed.
        self.assertTrue(self.problems_after(lambda r: r.update(status="in force")))
        # Marked expired, but its end date is still to come.
        self.assertTrue(self.problems_after(lambda r: r.update(expires="2027-03-01")))

    def test_emergency_flag_rules(self):
        self.assertTrue(self.problems_after(lambda r: r.update(states_emergency_under_44_100="no")))
        # Null only with "not verified", and "not verified" only with null.
        self.assertTrue(self.problems_after(lambda r: r.update(states_emergency_under_44_100=None)))
        self.assertTrue(self.problems_after(lambda r: r.update(status="not verified")))
        self.assertEqual(self.problems_after(
            lambda r: r.update(status="not verified", states_emergency_under_44_100=None)), [])

    def test_missing_field_and_duplicate(self):
        self.assertTrue(self.problems_after(lambda r: r.pop("summary")))
        document = copy.deepcopy(self.good)
        document["declarations"].append(copy.deepcopy(document["declarations"][0]))
        self.assertTrue(source.validate(document, self.counties, TODAY))

    def test_build_stops_on_a_bad_list(self):
        bad = copy.deepcopy(self.good)
        bad["declarations"][0]["signed"] = "not a date"
        with mock.patch.object(source, "load_reference", return_value=bad), \
             mock.patch.object(source, "write_checked_copy") as write:
            with self.assertRaises(RuntimeError):
                source.build()
            write.assert_not_called()


class TestNewOrderLook(unittest.TestCase):
    """The nightly look at the governor's list of orders."""

    PAGE = ("<div><strong><time>03/31/2026</time></strong>&nbsp;&ndash;&nbsp;<a>Executive Order 26-09</a>"
            "&nbsp;&mdash;&nbsp;Gov. Mike Kehoe extends Executive Order 25-34 until September 1, 2026.</div>"
            "<div><strong><time>01/15/2027</time></strong>&nbsp;&ndash;&nbsp;<a>Executive Order 27-02</a>"
            "&nbsp;&mdash;&nbsp;Gov. Mike Kehoe declares a drought alert in Missouri.</div>"
            "<div><strong><time>01/20/2027</time></strong>&nbsp;&ndash;&nbsp;<a>Executive Order 27-03</a>"
            "&nbsp;&mdash;&nbsp;Gov. Mike Kehoe extends Executive Order 26-09 until May 1, 2027.</div>")

    def test_finds_new_drought_orders_and_extensions(self):
        document = {"declarations": [{"id": "EO 25-34"}, {"id": "EO 26-09"}]}
        with mock.patch("urllib.request.urlopen", side_effect=lambda *a, **k: _Page(self.PAGE)):
            found = source.orders_not_in_list(document)
        self.assertEqual([item.split(" (")[0] for item in found], ["EO 27-02", "EO 27-03"])

    def test_failed_look_costs_nothing(self):
        with mock.patch("urllib.request.urlopen", side_effect=OSError("no network")):
            self.assertEqual(source.orders_not_in_list({"declarations": []}), [])


class _Page(io.BytesIO):
    """A web page stand-in that works in a "with" block."""

    def __init__(self, text):
        super().__init__(text.encode("utf-8"))

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


if __name__ == "__main__":
    unittest.main()
