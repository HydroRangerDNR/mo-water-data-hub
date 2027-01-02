"""
Checks on the low flows computed from the gages' daily records
(gage_low_flow.json). If any check fails, this source keeps its last good
files.

  file     - the contract's fields, at least 120 Missouri gages, periods that
             start April 1 and end March 31 with enough years, and flows in a
             sensible order
  periods  - no regulated river uses years from before its dams; the dams'
             years agree with the National Inventory of Dams file; every
             Missouri River gage in the hub is on the regulated list
  against USGS - our 7-day, 10-year low flows beside the ones USGS computed
             from the same gages' records (Scientific Investigations Report
             2013-5090, table 11)
  method   - the arithmetic on made-up flows, and the frequency factor
             against exact values
  budget   - gages already up to date are not downloaded again, and a new
             year is not looked for before USGS has approved most of it; the
             time limit spreads the gages over several runs, oldest first;
             during a USGS outage the published entries are kept
  large dams - every dam on the regulated list is large enough, by its
             storage in dams.geojson, for the survey to see it (docs/METHODS.md,
             section 4a: 10,000 acre-feet)
  springs  - the survey's list of big springs (analysis/springs.py) has every
             spring with a gage here, and the gages it calls closed are not here
"""

import contextlib
import io
import json
import re
import tempfile
import unittest
from datetime import date, timedelta
from pathlib import Path
from statistics import median
from types import SimpleNamespace
from unittest import mock

from analysis import rivers, springs
from pipeline.sources import ALL_SOURCES, gage_low_flow as source, gage_statistics
from pipeline.tests.helpers import age_days, check_no_column_went_blank, load


class TestPublishedFile(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.data = load(source.OUTPUT_FILE)
        cls.gages = cls.data["gages"]

    def test_header_and_date(self):
        for key in ("metadata", "method", "regulated_rivers", "gages"):
            self.assertIn(key, self.data)
        self.assertEqual(self.data["metadata"]["record_count"], len(self.gages))
        self.assertLessEqual(age_days(self.data), source.REFRESH_DAYS + 2)

    def test_every_gaged_spring_is_in_the_surveys_list(self):
        # A spring that gains a gage must be added to analysis/springs.py with the place where it joins its river.
        named = {f"USGS-{number}" for number, gage in self.gages.items() if gage["in_missouri"] and rivers.spring_of_gage(gage["name"])}
        self.assertLessEqual(named, set(springs.SPRINGS))
        for site_id, spring in springs.SPRINGS.items():
            self.assertEqual(site_id not in named, "closed" in spring, site_id)
        self.assertFalse({n.replace("USGS-", "") for n in springs.CLOSED_GAGES} & set(self.gages))

    def test_counts(self):
        in_missouri = [g for g in self.gages.values() if g["in_missouri"]]
        self.assertGreaterEqual(len(in_missouri), source.MIN_MISSOURI_GAGES)

    def test_fields(self):
        for site_no, gage in self.gages.items():
            self.assertEqual(tuple(gage), source.FIELD_ORDER, site_no)
            self.assertEqual(gage["id"], f"USGS-{site_no}")
            for key in ("q7_10_cfs", "p5_cfs", "p10_cfs"):
                self.assertIsInstance(gage[key], (int, float), site_no)
            self.assertLessEqual(gage["p5_cfs"], gage["p10_cfs"], site_no)
            self.assertGreaterEqual(gage["q7_10_cfs"], 0, site_no)
            self.assertRegex(gage["begin"], r"^\d{4}-04-01$")
            self.assertRegex(gage["end"], r"^\d{4}-03-31$")
            span = int(gage["end"][:4]) - int(gage["begin"][:4])
            self.assertTrue(source.MIN_YEARS <= gage["years"] <= span, site_no)
            self.assertEqual(gage["short_record"], gage["years"] < source.SHORT_RECORD_YEARS, site_no)
            if gage["zero_flow_years"] >= 0.1 * gage["years"]:
                self.assertEqual(gage["q7_10_cfs"], 0, site_no)
            for value in gage["usgs"]:
                self.assertEqual(set(value), {"q7_10_cfs", "kind", "period", "publication"}, site_no)
                self.assertIn(value["kind"], ("gage record", "regression estimate", None), site_no)

    def test_no_column_went_blank(self):
        check_no_column_went_blank(self, source.OUTPUT_FILE)

    def test_regulated_periods(self):
        rivers = self.data["regulated_rivers"]
        for site_no, gage in self.gages.items():
            if gage["regulated_by"] is not None:
                self.assertGreaterEqual(gage["begin"], rivers[gage["regulated_by"]]["begins"], site_no)
            if gage["name"].lower().startswith("missouri river"):
                self.assertEqual(gage["regulated_by"], "Missouri River", site_no)
                self.assertGreaterEqual(gage["begin"], "1968-04-01", site_no)

    def test_close_to_usgs_records(self):
        """
        USGS's report ends in March 2010 and ours goes on, so the two should
        be near each other, not equal. (With the same years they agree to
        within 1%; see docs/METHODS.md.)
        """
        ratios = []
        for gage in self.gages.values():
            records = [v for v in gage["usgs"] if "table 11" in v["publication"] and v["q7_10_cfs"] >= 1]
            if records and gage["years"] >= 40:
                # The report's last value is for its later period, the nearest to ours on a regulated river.
                value = records[-1] if gage["regulated_by"] else records[0]
                ratios.append(gage["q7_10_cfs"] / value["q7_10_cfs"])
        self.assertGreaterEqual(len(ratios), 8)
        self.assertTrue(0.9 <= median(ratios) <= 1.25, median(ratios))

    def test_missouri_gagestats_values_are_labeled_estimates(self):
        """GageStats' Missouri values come from the regional equations; none may be labeled as a record."""
        labeled = 0
        for site_no, gage in self.gages.items():
            for value in gage["usgs"]:
                if value["publication"].startswith("USGS GageStats") and "2013-5090" in value["publication"]:
                    self.assertEqual(value["kind"], "regression estimate", site_no)
                    labeled += 1
        self.assertGreaterEqual(labeled, 50)


class TestRegulatedRivers(unittest.TestCase):

    def test_every_gage_listed_once(self):
        listed = [site_no for river in source.REGULATED_RIVERS for site_no in river["gages"]]
        self.assertEqual(len(listed), len(set(listed)))
        self.assertEqual(len(source.REGULATED_RIVERS), len({r["river"] for r in source.REGULATED_RIVERS}))

    def test_every_missouri_river_gage_counts_as_regulated(self):
        """Listed or not: USGS can add a gage, or an old one can report again (test_an_unlisted_missouri_river_gage)."""
        for feature in load(source.GAGES_FILE)["features"]:
            props = feature["properties"]
            if re.match(r"missouri river ", props["name"], re.I):
                self.assertEqual(source.regulated_key(props["id"][5:], props["name"]), "Missouri River", props["name"])

    def test_dam_years_match_the_inventory(self):
        """Each dam in dams.geojson has the year written here, except where a note explains why not."""
        inventory = {f["properties"]["nid"]: f["properties"]["year"] for f in load("dams.geojson")["features"]}
        checked = 0
        for river in source.REGULATED_RIVERS:
            if isinstance(river["dams"], str) or "Inventory" in river.get("note", ""):
                continue
            for name, nid, year in river["dams"]:
                if nid in inventory:
                    self.assertEqual(inventory[nid], year, name)
                    checked += 1
        self.assertGreater(checked, 20)

    def test_no_dam_downstream_of_its_gage(self):
        """
        Gages just above a dam that others on the same river are below. (The
        whole list was checked on the national stream network; this keeps the
        ones that were once wrong right.)
        """
        for site_no, downstream in (("07182390", "KS00004"),   # Neosho Rapids, above John Redmond Dam
                                    ("07057370", "AR00159"),   # White River above the North Fork and Norfork Dam
                                    ("07190500", "OK00134")):  # Langley, above Robert S. Kerr Dam
            dams = [nid for _, nid, _ in source.regulated_river(site_no)["dams"]]
            self.assertNotIn(downstream, dams, site_no)
            self.assertTrue(dams, site_no)

    def test_dams_are_large_enough_for_the_survey_to_see(self):
        """
        The survey gives no StreamStats estimate below a dam that stores
        10,000 acre-feet or more. A blank or wrong storage in the file would
        bring the estimate back, far off: 247 cfs at Branson, below Table Rock Dam.
        """
        storage = {f["properties"]["nid"]: f["properties"]["max_storage_acft"] for f in load("dams.geojson")["features"]}
        listed = [(name, nid) for river in source.REGULATED_RIVERS if not isinstance(river["dams"], str)
                  for name, nid, _ in river["dams"] if nid in storage]
        self.assertGreater(len(listed), 20)
        # Thomas Hill is not on the list, because no gage is below it on its own river.
        for name, nid in [*listed, ("Table Rock Dam", "MO30202"), ("Thomas Hill Reservoir Dam", "MO10134")]:
            self.assertGreaterEqual(storage[nid] or 0, 10000, name)

    def test_start(self):
        self.assertEqual(source.period_start("06926510"), "1981-04-01")  # Truman Dam, 1979
        self.assertEqual(source.period_start("06934500"), "1967-10-01")
        self.assertEqual(source.period_start("07019000"), "")            # Meramec River: no large dam


def steady(first_year, years, flow=100.0):
    """Made-up daily flows, the same every day, for whole climatic years."""
    day, end = date(first_year, 4, 1), date(first_year + years, 4, 1)
    flows = {}
    while day < end:
        flows[day] = flow
        day += timedelta(days=1)
    return flows


class TestMethod(unittest.TestCase):

    def test_frequency_factor(self):
        """Against exact Pearson type III values (scipy.stats.pearson3.ppf, SciPy 1.18)."""
        for skew, chance, exact in ((-1.5, 0.1, -1.333301), (1.2, 0.1, -1.086081),
                                    (-3.0, 0.02, -3.151928), (0.3, 0.07, -1.412505)):
            self.assertAlmostEqual(source.pearson3_factor(skew, chance), exact, places=5)
        self.assertAlmostEqual(source.pearson3_factor(0, 0.1), -1.281552, places=5)

    def test_quantile_with_zero_years(self):
        lows = [10.0, 12.0, 14.0, 18.0, 20.0, 25.0, 30.0, 33.0, 40.0, 55.0, 60.0, 70.0]
        without = source.low_flow_quantile(lows, 0.1)
        one_zero = source.low_flow_quantile(lows + [0.0], 0.1)
        self.assertTrue(0 < one_zero < without)
        # Two zero years in 14 is more than 1 in 10: the 10-year low flow is zero.
        self.assertEqual(source.low_flow_quantile(lows + [0.0, 0.0], 0.1), 0)
        # So is exactly 1 in 10.
        self.assertEqual(source.low_flow_quantile([5.0 + n for n in range(27)] + [0.0] * 3, 0.1), 0)

    def test_equal_years(self):
        numbers = source.low_flows(steady(1990, 12))
        self.assertEqual((numbers["q7_10_cfs"], numbers["p5_cfs"], numbers["p10_cfs"]), (100, 100, 100))
        self.assertEqual((numbers["begin"], numbers["end"], numbers["years"]), ("1990-04-01", "2002-03-31", 12))
        self.assertTrue(numbers["short_record"])

    def test_seven_days_in_a_row(self):
        values = [50.0] * 100 + [1.0] * 6 + [50.0] * 100
        self.assertAlmostEqual(source.lowest_average(values), (6 + 50) / 7)

    def test_incomplete_years_and_years_before_the_dams_are_left_out(self):
        flows = steady(1980, 14)
        del flows[date(1985, 8, 9)]
        years = source.complete_climatic_years(flows)
        self.assertEqual(len(years), 13)
        self.assertNotIn(1985, years)
        self.assertEqual(min(source.complete_climatic_years(flows, "1981-10-01")), 1982)
        self.assertIsNone(source.low_flows(flows, "1986-04-01"))  # 8 years left

    def test_approved_flows_of_the_longest_series(self):
        def record(day, value, status="Approved", series="main"):
            return {"properties": {"time": day, "value": value, "approval_status": status, "time_series_id": series}}
        records = [record("2020-01-01", "5"), record("2020-01-02", "6"), record("2020-01-03", None),
                   record("2020-01-04", "7", "Provisional"), record("2020-01-01", "900", series="other")]
        with mock.patch.object(gage_statistics, "collection_items", return_value=records):
            flows = source.approved_daily_flows("USGS-1")
        self.assertEqual(flows, {date(2020, 1, 1): 5, date(2020, 1, 2): 6})

    def test_usgs_value_that_changed_is_not_labeled(self):
        known = {"1": {"gagestats": {"q7_10_cfs": 5.0, "kind": "regression estimate", "period": None,
                                     "publication": "X"}}}
        self.assertEqual(source.usgs_values("1", 5.0, known)[0]["kind"], "regression estimate")
        self.assertIsNone(source.usgs_values("1", 7.0, known)[0]["kind"])
        self.assertEqual(source.usgs_values("2", None, known), [])


class TestBudget(unittest.TestCase):
    """build() on two made-up gages, with a stand-in for the USGS download."""

    def run_build(self, before, download, today=date(2026, 12, 31), name="River"):
        with tempfile.TemporaryDirectory() as folder:
            folder = Path(folder)
            gage = {"geometry": None, "properties": {"name": name, "in_missouri": True, "drainage_sqmi": 10.0,
                                                     "q7_10_cfs": None}}
            features = [{**gage, "properties": {**gage["properties"], "id": f"USGS-0000000{n}"}} for n in (1, 2)]
            (folder / source.GAGES_FILE).write_text(json.dumps({"features": features}))
            if before:
                (folder / source.OUTPUT_FILE).write_text(json.dumps({"gages": before}))
            with mock.patch.object(source, "DATA_DIR", folder), \
                    mock.patch.object(source, "MIN_MISSOURI_GAGES", 1), \
                    mock.patch.object(source, "PAUSE_SECONDS", 0), \
                    mock.patch.object(source, "central_today", return_value=today), \
                    mock.patch.object(source, "approved_daily_flows", side_effect=download) as asked:
                source.build()
            return json.loads((folder / source.OUTPUT_FILE).read_text())["gages"], asked

    def test_up_to_date_gages_are_not_asked_about(self):
        first, _ = self.run_build(None, lambda site: steady(2000, 26))
        self.assertEqual(first["00000001"]["end"], "2026-03-31")
        again, asked = self.run_build(first, lambda site: self.fail("downloaded an up-to-date gage"))
        self.assertEqual(asked.call_count, 0)
        self.assertEqual(again, first)
        first["00000002"]["computed"] = "2026-01-15"  # over 180 days ago
        _, asked = self.run_build(first, lambda site: steady(2000, 26))
        asked.assert_called_once_with("USGS-00000002")

    def test_a_new_year_is_not_looked_for_before_september(self):
        """
        A climatic year ends March 31, but USGS approves it over the months
        after. Looking from April on would ask about every gage every month.
        """
        entry = {"end": "2026-03-31", "computed": "2027-03-31"}
        for day in (date(2027, 4, 1), date(2027, 4, 30), date(2027, 8, 31)):
            self.assertTrue(source.is_current(entry, day), day)
        self.assertFalse(source.is_current(entry, date(2027, 9, 1)))
        self.assertTrue(source.is_current({**entry, "end": "2027-03-31", "computed": "2027-09-01"}, date(2027, 9, 27)))
        # A gage that is behind is still asked about every month.
        self.assertFalse(source.is_current({**entry, "end": "2025-03-31"}, date(2027, 4, 30)))

        first, _ = self.run_build(None, lambda site: steady(2000, 26))
        _, asked = self.run_build(first, lambda site: self.fail("looked too early"), today=date(2027, 4, 30))
        self.assertEqual(asked.call_count, 0)
        for entry in first.values():
            entry["computed"] = "2027-06-29"
        after, _ = self.run_build(first, lambda site: steady(2000, 27), today=date(2027, 9, 27))
        self.assertEqual({entry["end"] for entry in after.values()}, {"2027-03-31"})

    def test_time_limit_spreads_the_gages_over_runs(self):
        """
        The run belongs to the morning run, so it is short. Gages it has no
        time for keep their entry, and go first the next time.
        """
        self.assertLessEqual(source.TIME_BUDGET_SECONDS, 6 * 60)
        first, _ = self.run_build(None, lambda site: steady(2000, 25))
        first["00000001"]["computed"] = "2026-12-01"  # both are due; 1 was computed last
        first["00000002"]["computed"] = "2026-11-01"
        clock = [0]

        def slow_download(site):
            clock[0] += source.TIME_BUDGET_SECONDS + 1
            return steady(2000, 26)

        printed = io.StringIO()
        with mock.patch.object(source, "time", SimpleNamespace(monotonic=lambda: clock[0], sleep=lambda seconds: None)), \
                contextlib.redirect_stdout(printed):
            second, asked = self.run_build(first, slow_download)
            asked.assert_called_once_with("USGS-00000002")
            self.assertEqual(second["00000001"], first["00000001"])
            self.assertIn("1 left for the next run", printed.getvalue())
            self.assertNotIn("::warning", printed.getvalue())  # nothing is wrong
            third, asked = self.run_build(second, slow_download)
            asked.assert_called_once_with("USGS-00000001")
            self.assertEqual({entry["end"] for entry in third.values()}, {"2026-03-31"})
            # With nothing published there is nothing to keep, so every gage is asked about.
            _, asked = self.run_build(None, slow_download)
            self.assertEqual(asked.call_count, 2)

    def test_outage_keeps_published_entries(self):
        first, _ = self.run_build(None, lambda site: steady(2000, 25))  # ends March 2025, so both are due
        printed = io.StringIO()
        with contextlib.redirect_stdout(printed):
            after, asked = self.run_build(first, RuntimeError("no answer"))
        self.assertIn("::warning title=Gage low flows::USGS did not answer for 2 gages", printed.getvalue())
        self.assertEqual(asked.call_count, source.FAILURES_TO_STOP)
        self.assertEqual(after, first)

    def test_empty_reply_keeps_the_published_entry(self):
        """
        USGS answering with no flows is not the same as a short record: the
        survey tells the reader a missing gage has under 10 years.
        """
        first, _ = self.run_build(None, lambda site: steady(2000, 25))
        printed = io.StringIO()
        with contextlib.redirect_stdout(printed):
            after, asked = self.run_build(first, lambda site: {} if site.endswith("1") else steady(2000, 26))
        self.assertEqual(asked.call_count, 2)
        self.assertEqual(after["00000001"], first["00000001"])
        self.assertEqual(after["00000002"]["end"], "2026-03-31")
        self.assertIn("0 have under 10 complete years; 1 came back empty", printed.getvalue())

    def test_short_records_are_left_out(self):
        for before, reply in ((None, {}),                                    # never published, nothing there
                              (self.run_build(None, lambda site: steady(2000, 25))[0], steady(2020, 6))):
            after, _ = self.run_build(before, lambda site: reply if site.endswith("1") else steady(2000, 26))
            self.assertEqual(list(after), ["00000002"])

    def test_kept_entries_follow_the_list_of_dams(self):
        first, _ = self.run_build(None, lambda site: steady(1990, 36))
        river = {"river": "Made-up River", "dams": [("Dam", "X", 1998)], "gages": ["00000001"]}
        with mock.patch.object(source, "REGULATED_RIVERS", [river]):
            after, asked = self.run_build(first, lambda site: steady(1990, 36))
        asked.assert_called_once_with("USGS-00000001")  # its period began before the dam
        self.assertEqual((after["00000001"]["begin"], after["00000001"]["regulated_by"]), ("2000-04-01", "Made-up River"))
        with mock.patch.object(source, "REGULATED_RIVERS", [{**river, "river": "New name"}]):
            renamed, asked = self.run_build(after, lambda site: self.fail("downloaded an up-to-date gage"))
        self.assertEqual(renamed["00000001"]["regulated_by"], "New name")

    def test_an_unlisted_missouri_river_gage(self):
        """No year from before the dams is used, and a warning names the gage for a person to add."""
        printed = io.StringIO()
        with contextlib.redirect_stdout(printed):
            after, _ = self.run_build(None, lambda site: steady(1950, 76), name="Missouri River at Plattsmouth, NE")
        for entry in after.values():
            self.assertEqual((entry["regulated_by"], entry["begin"]), ("Missouri River", "1968-04-01"))
        self.assertIn("::warning title=Gage low flows::Missouri River at Plattsmouth, NE (00000001) is not in", printed.getvalue())
        # Kept entries are judged by the same rule, so the gage is not downloaded again every month.
        _, asked = self.run_build(after, lambda site: self.fail("downloaded an up-to-date gage"), name="Missouri River at Plattsmouth, NE")
        self.assertEqual(asked.call_count, 0)

    def test_too_few_gages_publishes_nothing(self):
        with self.assertRaises(RuntimeError):
            self.run_build(None, RuntimeError("no answer"))


class TestNightly(unittest.TestCase):

    def test_runs_after_the_streamgages(self):
        names = [s.__name__.split(".")[-1] for s in ALL_SOURCES]
        self.assertLess(names.index("streamgages"), names.index("gage_low_flow"))


if __name__ == "__main__":
    unittest.main()
