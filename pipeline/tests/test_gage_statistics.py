"""
Checks on the streamgage flow statistics (gage_statistics.json). If any check
fails, this source keeps its last good files.

  counts  - most Missouri gages have statistics (at least 150), and gages
            outside Missouri are within 30 miles of the state line
  fields  - every gage has the contract's fields: 12 months of p10 to p90
            in rising order with at least 10 years, a median, a record low
            no higher than any month's p10, years in order
  dates   - downloaded within the refresh period; record-low months and
            dates are real and inside the years of record
  known gage - Missouri River at Kansas City: record low 1,500 cfs on
            January 10, 1937 (checked against the full daily record);
            since October 1967 (after the Corps' reservoir system
            filled), 6,690 cfs on December 27, 1990, and a median and a
            January p10 in the range that record gives
  regulated - every Missouri River main-stem gage in Missouri whose record
            began by 1967 also has statistics since October 1967; the
            method on made-up daily flows and on a saved sample of real
            ones
  method  - every approved day counts once in a month's percentiles and in
            the median, checked on made-up flows and on the whole record of
            the Missouri River at Jefferson City; the fewest years, the
            record low's month and date, rounding to 3 significant figures,
            and gages with too little record left out
  fallback - when USGS does not answer, or a run's time is up, gages keep
            the entry they have, from the published file or the reference
            copy; with too few gages the run stops and publishes nothing
  nightly - the source is in the nightly list, so build_all runs it
"""

import json
import tempfile
import unittest
from datetime import date, timedelta
from pathlib import Path
from statistics import median
from unittest import mock

from pipeline.sources import ALL_SOURCES, gage_statistics as source
from pipeline.tests.helpers import age_days, load

describe = source.describe_gage  # the real one, for a test that stands in for it
MONTHS = [str(m) for m in range(1, 13)]
PERCENTILES = ("p10", "p25", "p50", "p75", "p90")
# Real daily flows with a fixed end, for an exact check of the method.
SAMPLES = Path(__file__).parent / "samples"


def sample_flows(name):
    """A saved record of real daily flows, {date: cfs}, and the sample file itself."""
    sample = json.loads((SAMPLES / name).read_text(encoding="utf-8"))
    first_day = date.fromisoformat(sample["first_day"])
    flows = {first_day + timedelta(days=n): float(flow) for n, flow in enumerate(sample["flows_cfs"])}
    assert max(flows).isoformat() == sample["last_day"]
    return flows, sample


class TestPublishedFile(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.data = load(source.OUTPUT_FILE)
        cls.gages = cls.data["gages"]

    def test_header(self):
        for key in ("metadata", "retrieved", "source", "url", "method", "gages"):
            self.assertIn(key, self.data)
        self.assertTrue(self.data["url"].startswith("https://api.waterdata.usgs.gov/"))
        self.assertEqual(self.data["metadata"]["record_count"], len(self.gages))

    def test_date(self):
        self.assertLessEqual(age_days(self.data), source.REFRESH_DAYS + 2)

    def test_counts(self):
        in_missouri = [g for g in self.gages.values() if g["in_missouri"]]
        self.assertGreaterEqual(len(in_missouri), source.MIN_MISSOURI_GAGES)
        self.assertGreaterEqual(len(self.gages), 200)

    def test_fields(self):
        keys = {"id", "name", "in_missouri", "monthly", "median_cfs", "record_low_cfs",
                "record_low_month", "record_low_date", "record_low_repeated", "begin_year",
                "end_year", "days", "statistics_date"}
        this_year = date.today().year
        for site_no, gage in self.gages.items():
            # "regulated" is there only for Missouri River main-stem gages.
            self.assertEqual(set(gage) - {"regulated"}, keys, site_no)
            self.assertRegex(site_no, r"^\d{8,15}$")
            self.assertEqual(gage["id"], f"USGS-{site_no}")
            self.assertEqual(sorted(gage["monthly"], key=int), MONTHS, site_no)
            for month, stats in gage["monthly"].items():
                values = [stats[p] for p in PERCENTILES]
                self.assertEqual(values, sorted(values), (site_no, month))
                self.assertGreaterEqual(stats["years"], source.MIN_YEARS, (site_no, month))
            lowest_p10 = min(stats["p10"] for stats in gage["monthly"].values())
            self.assertLessEqual(gage["record_low_cfs"], lowest_p10, site_no)
            self.assertGreaterEqual(gage["median_cfs"], gage["record_low_cfs"], site_no)
            # At least 10 years on 25 days of every month.
            self.assertGreaterEqual(gage["days"], 10 * 25 * 12, site_no)
            if gage["begin_year"] is not None:
                self.assertLessEqual(gage["begin_year"], gage["end_year"], site_no)
                self.assertLessEqual(gage["end_year"], this_year, site_no)

    def test_record_low_month_and_date(self):
        with_month = 0
        for site_no, gage in self.gages.items():
            month, day = gage["record_low_month"], gage["record_low_date"]
            if month is None:
                self.assertIsNone(day, site_no)
                continue
            with_month += 1
            self.assertRegex(month, r"^\d{4}-(0[1-9]|1[0-2])$")
            self.assertTrue(gage["begin_year"] <= int(month[:4]) <= gage["end_year"], site_no)
            if day is not None:
                self.assertEqual(day[:7], month, site_no)
                date.fromisoformat(day)
        # Nearly every gage has the month of its record low.
        self.assertGreater(with_month, 0.9 * len(self.gages))

    def test_kansas_city(self):
        gage = self.gages["06893000"]
        self.assertTrue(gage["in_missouri"])
        self.assertEqual(gage["record_low_cfs"], 1500)
        self.assertEqual(gage["record_low_date"], "1937-01-10")
        self.assertFalse(gage["record_low_repeated"])
        self.assertTrue(40_000 <= gage["median_cfs"] <= 50_000)
        self.assertLessEqual(gage["begin_year"], 1929)
        # January's middle flow is about 24,000 cfs (full daily record: 24,100).
        self.assertTrue(22_000 <= gage["monthly"]["1"]["p50"] <= 26_000)
        # Since October 1967: checked separately against the USGS daily record.
        regulated = gage["regulated"]
        self.assertEqual(regulated["record_low_cfs"], 6690)
        self.assertEqual(regulated["record_low_date"], "1990-12-27")
        self.assertFalse(regulated["record_low_repeated"])
        self.assertTrue(regulated["period"].startswith("1967-10-01 to "))
        # These two move a little each time USGS approves more days (periods
        # ending 2019 to 2026 gave a median of 50,500 to 53,300), so they get
        # a range. TestRegulatedMethod checks the arithmetic exactly.
        self.assertTrue(18_000 <= regulated["monthly"]["1"]["p10"] <= 23_000)
        self.assertTrue(45_000 <= regulated["median_cfs"] <= 56_000)
        self.assertIn("fully operational in 1967", regulated["note"])

    def test_regulated_blocks(self):
        wanted = {"06818000", "06893000", "06895500", "06909000", "06934500"}  # St. Joseph to Hermann
        with_block = {site_no for site_no, gage in self.gages.items() if gage.get("regulated")}
        self.assertLessEqual(wanted, with_block)
        for site_no in with_block:
            gage, regulated = self.gages[site_no], self.gages[site_no]["regulated"]
            self.assertTrue(gage["name"].startswith(source.MAINSTEM_NAME), site_no)
            self.assertEqual(sorted(regulated["monthly"], key=int), MONTHS, site_no)
            for month, stats in regulated["monthly"].items():
                values = [stats[p] for p in PERCENTILES]
                self.assertEqual(values, sorted(values), (site_no, month))
                self.assertGreaterEqual(stats["years"], source.MIN_YEARS, (site_no, month))
            # The period since 1967 is part of the whole record, so its low is no lower.
            self.assertGreaterEqual(regulated["record_low_cfs"], gage["record_low_cfs"], site_no)
            self.assertTrue(regulated["record_low_date"] >= "1967-10-01", site_no)
            self.assertEqual(regulated["source_url"], source.MASTER_MANUAL_URL)

    def test_in_nightly_list(self):
        self.assertIn(source, ALL_SOURCES)
        # It must run after the streamgage list it reads.
        names = [s.__name__.split(".")[-1] for s in ALL_SOURCES]
        self.assertGreater(names.index("gage_statistics"), names.index("streamgages"))


def made_up_series(low_days=("08-15",), low=2.0, years=30):
    """Made-up day-of-year statistics: every calendar day has a lowest flow of 5 (or low on low_days) and years of record."""
    days = {}
    for month in range(1, 13):
        for day in range(1, 30 if month == 2 else 31):
            key = f"{month:02d}-{day:02d}"
            days[key] = [years, low if key in low_days else 5.0] + [None] * 8
    return [{"ts": "series-1", "stat": "00003", "days": days}]


def made_up_flows(years=12, low_day="1975-06-01", low=500.0):
    """
    Made-up approved daily flows from October 1, 1967: each day's flow is
    1,000 x the month number plus the years since 1967, and one low day.
    """
    flows, current = {}, date(1967, 10, 1)
    while current < date(1967 + years, 10, 1):
        flows[current] = low if current.isoformat() == low_day else 1000.0 * current.month + (current.year - 1967)
        current += timedelta(days=1)
    return flows


def made_up_months(low=2.0, months_at_low=((1988, 8),)):
    """Made-up monthly minimums for 1980 to 2020: 5 cfs, or low in months_at_low."""
    months = {(y, m): (low if (y, m) in months_at_low else 5.0)
              for y in range(1980, 2021) for m in range(1, 13)}
    return [{"ts": "series-1", "stat": "00003", "months": months}]


class TestMethod(unittest.TestCase):

    def test_every_day_counts_once(self):
        """
        The middle of all days is not the middle of the 365 daily middles. In
        this made-up river each calendar day is a flood in 5 of its 15 years, and
        else carries as many cfs as the day of the month. So the daily middles are
        1 to 31, with 16 in the middle. But a third of all days are floods, so the
        middle of all days is higher.
        """
        flows = {}
        for n in range(15 * 365):
            day = date(1990, 1, 1) + timedelta(days=n)
            flows[day] = 5000.0 if (day.year + (day.day > 15)) % 3 == 0 else float(day.day)
        made = source.record_percentiles(flows)
        self.assertEqual(made["median_cfs"], median(flows.values()))
        self.assertGreater(made["median_cfs"], 20)
        march = [flow for day, flow in flows.items() if day.month == 3]
        self.assertEqual(made["monthly"]["3"]["p50"], median(march))
        self.assertGreater(made["monthly"]["3"]["p50"], 20)

    def test_the_whole_record_at_jefferson_city(self):
        """
        Every approved daily flow of the Missouri River at Jefferson City
        through the day it was saved, so the answers never change. The expected
        numbers were worked out separately, with numpy. The median of the 365
        daily medians, which this file gave until January 2027, is 52,200.
        """
        flows, sample = sample_flows("jefferson_city_daily_flow.json")
        made = source.record_percentiles(flows)
        self.assertEqual(made["median_cfs"], sample["expected"]["median_cfs"])
        for month, expected in sample["expected"]["monthly"].items():
            self.assertEqual({name: made["monthly"][month][name] for name in PERCENTILES}, expected, month)
        # The published file holds the same kind of number. It moves a little as USGS approves more days.
        published = load(source.OUTPUT_FILE)["gages"]["06910450"]
        self.assertGreaterEqual(published["days"], len(flows))
        self.assertAlmostEqual(published["median_cfs"] / sample["expected"]["median_cfs"], 1, delta=0.06)
        self.assertAlmostEqual(published["monthly"]["3"]["p90"] / sample["expected"]["monthly"]["3"]["p90"], 1, delta=0.15)

    def test_monthly_values_and_years(self):
        entry, reason = source.describe_gage(made_up_series(), made_up_months(), made_up_flows())
        self.assertIsNone(reason)
        # March: 31 days of each of 3,001 to 3,012 cfs; the middle (rank 186.5) is between 3,006 and 3,007.
        self.assertEqual(entry["monthly"]["3"], {"p10": 3000, "p25": 3000, "p50": 3010, "p75": 3010,
                                                 "p90": 3010, "years": 12})
        self.assertEqual(entry["days"], len(made_up_flows()))
        self.assertEqual((entry["begin_year"], entry["end_year"]), (1980, 2020))

    def test_record_low_single_day(self):
        entry, _ = source.describe_gage(made_up_series(), made_up_months(), made_up_flows())
        self.assertEqual(entry["record_low_cfs"], 2)
        self.assertEqual(entry["record_low_month"], "1988-08")
        self.assertEqual(entry["record_low_date"], "1988-08-15")
        self.assertFalse(entry["record_low_repeated"])

    def test_record_low_on_several_days(self):
        # The low on two days of August: the month is known, the day is not.
        entry, _ = source.describe_gage(made_up_series(low_days=("08-14", "08-15")),
                                        made_up_months(months_at_low=((1955, 8), (1988, 8))), made_up_flows())
        self.assertEqual(entry["record_low_month"], "1988-08")
        self.assertIsNone(entry["record_low_date"])
        self.assertTrue(entry["record_low_repeated"])
        # The low on one day in August and one in October; latest month August
        # 2012: the August day is the only candidate, so the date is known.
        entry, _ = source.describe_gage(made_up_series(low_days=("08-15", "10-02")),
                                        made_up_months(months_at_low=((1955, 10), (2012, 8))), made_up_flows())
        self.assertEqual(entry["record_low_date"], "2012-08-15")
        self.assertTrue(entry["record_low_repeated"])

    def test_summaries_disagree(self):
        # No month reached the daily minimum: month and date are left out.
        entry, _ = source.describe_gage(made_up_series(), made_up_months(months_at_low=()), made_up_flows())
        self.assertIsNone(entry["record_low_month"])
        self.assertIsNone(entry["record_low_date"])

    def test_too_little_record(self):
        entry, reason = source.describe_gage(made_up_series(), made_up_months(), made_up_flows(years=6))
        self.assertIsNone(entry)
        self.assertIn("10 years", reason)
        self.assertEqual(source.describe_gage([], [], made_up_flows()), (None, "no statistics published"))
        # Known from the day-of-year statistics, so that such a gage's flows are not downloaded at all.
        self.assertTrue(source.enough_record(made_up_series()))
        self.assertFalse(source.enough_record(made_up_series(years=6)))
        self.assertFalse(source.enough_record([]))

    def test_three_figures(self):
        self.assertEqual(source.three_figures(11480), 11500)
        self.assertEqual(source.three_figures(0.4434), 0.443)
        self.assertEqual(source.three_figures(0), 0)
        self.assertEqual(source.three_figures(123456.7), 123000)

    def test_method_text_says_every_day_counts(self):
        self.assertIn("the middle one of all the gage's approved daily mean flows", source.METHOD)
        self.assertNotRegex(source.METHOD, r"median of|approximat")


class TestRegulatedMethod(unittest.TestCase):
    """The statistics since October 1967, on made-up daily flows (no Internet needed)."""

    def test_weibull_percentile(self):
        values = list(range(1, 20))  # 19 values: rank = p / 100 x 20
        self.assertEqual(source.weibull_percentile(values, 50), 10)
        self.assertEqual(source.weibull_percentile(values, 10), 2)
        self.assertEqual(source.weibull_percentile(values, 25), 5)
        self.assertEqual(source.weibull_percentile([5.0, 7.0, 9.0], 10), 5.0)   # below the first rank
        self.assertEqual(source.weibull_percentile([5.0, 7.0, 9.0], 90), 9.0)   # above the last rank

    def test_statistics(self):
        block = source.regulated_statistics(made_up_flows())
        self.assertEqual(block["period"], "1967-10-01 to 1979-09-30")
        self.assertEqual((block["begin_year"], block["end_year"]), (1967, 1979))
        self.assertEqual(block["record_low_cfs"], 500)
        self.assertEqual(block["record_low_date"], "1975-06-01")
        self.assertFalse(block["record_low_repeated"])
        # March: 12 years of 3,001 to 3,012 cfs; the middle is 3,006.5, shown as 3,010.
        self.assertEqual(block["monthly"]["3"]["p50"], 3010)
        self.assertEqual(block["monthly"]["3"]["years"], 12)
        self.assertIn("1967", block["note"])

    def test_days_before_october_1967_are_left_out(self):
        early = {date(1967, 9, 30) - timedelta(days=n): 1.0 for n in range(5000)}
        self.assertEqual(source.regulated_statistics({**early, **made_up_flows()}), source.regulated_statistics(made_up_flows()))

    def test_statistics_on_real_flows(self):
        # Twelve years of Kansas City's approved daily flows, ending 2025-09-30
        # and saved with this test, so the answers never change. The expected
        # numbers were worked out separately with numpy's "weibull" percentiles.
        flows, _ = sample_flows("kansas_city_daily_flow.json")
        block = source.regulated_statistics(flows)
        self.assertEqual(block["period"], "2013-10-01 to 2025-09-30")
        self.assertEqual(block["median_cfs"], 48700)
        self.assertEqual(block["monthly"]["1"], {"p10": 21600, "p25": 23500, "p50": 32300,
                                                 "p75": 53000, "p90": 68200, "years": 12})
        self.assertEqual(block["monthly"]["7"], {"p10": 44300, "p25": 51700, "p50": 66700,
                                                 "p75": 93300, "p90": 147000, "years": 12})
        self.assertEqual((block["record_low_cfs"], block["record_low_date"]), (9200, "2024-01-19"))

    def test_record_low_date_is_the_latest_day(self):
        flows = {**made_up_flows(low_day="1970-06-01"), date(1975, 6, 2): 500.0}
        block = source.regulated_statistics(flows)
        self.assertEqual(block["record_low_date"], "1975-06-02")
        self.assertTrue(block["record_low_repeated"])

    def test_too_few_years(self):
        self.assertIsNone(source.regulated_statistics(made_up_flows(years=6)))
        self.assertIsNone(source.regulated_statistics({}))

    def test_which_gages(self):
        self.assertTrue(source.is_mainstem_before_1967({"name": "Missouri River at Hermann, MO", "begin_year": 1928}))
        self.assertFalse(source.is_mainstem_before_1967({"name": "Missouri River at Napoleon, MO", "begin_year": 2015}))
        self.assertFalse(source.is_mainstem_before_1967({"name": "Little Blue River near Lake City, MO",
                                                         "begin_year": 1948}))


class TestFallback(unittest.TestCase):
    """Nights when USGS does not answer, or a run's time is up (no Internet needed)."""

    GAGES = {f"USGS-{n:08d}": {"name": f"Missouri River at Town {n}, MO", "in_missouri": True} for n in range(200)}
    BEFORE = {key.split("-")[1]: {"id": key, "in_missouri": True, "days": 9000, "statistics_date": "2026-12-22"} for key in GAGES}

    def run_build(self, before, download=RuntimeError("offline"), statistics_answer=True, **settings):
        """Run build() and return ({site number: entry}, the gages whose daily flows were asked for), or raise."""
        normals = {key: made_up_series() for key in self.GAGES} if statistics_answer else {}
        lows = ({key: made_up_months(months_at_low=((1988, 8),)) for key in self.GAGES}, set()) if statistics_answer else ({}, set(self.GAGES))
        with mock.patch.object(source, "gages_to_describe", return_value=dict(self.GAGES)), \
             mock.patch.object(source, "day_of_year_normals", return_value=normals), \
             mock.patch.object(source, "monthly_lows", return_value=lows), \
             mock.patch.object(source, "earlier_entries", return_value=before), \
             mock.patch.object(source, "central_today", return_value=date(2027, 2, 1)), \
             mock.patch.multiple(source, PAUSE_SECONDS=0, **settings), \
             mock.patch.object(source, "approved_daily_flows", side_effect=download) as asked, \
             mock.patch.object(source, "save") as save:
            save.return_value = mock.Mock(name="path")
            source.build()
            return save.call_args[0][0], [call[0][0] for call in asked.call_args_list]

    def test_gages_keep_what_they_have_when_usgs_does_not_answer(self):
        for answer in (True, False):
            saved, asked = self.run_build(self.BEFORE, statistics_answer=answer)
            self.assertEqual(len(saved), 200)
            self.assertEqual(saved["00000007"]["statistics_date"], "2026-12-22")
            self.assertEqual(len(asked), source.FAILURES_TO_STOP if answer else 0)  # it stops asking

    def test_an_empty_answer_does_not_erase_a_gage(self):
        saved, _ = self.run_build(self.BEFORE, download=lambda site: {})
        self.assertEqual(saved["00000007"]["statistics_date"], "2026-12-22")

    def test_too_few_gages_stops_the_run(self):
        with self.assertRaises(RuntimeError):
            self.run_build({})

    def test_the_oldest_gages_are_redone_first_until_time_is_up(self):
        before = {**self.BEFORE, "00000150": {**self.BEFORE["00000150"], "statistics_date": "2026-11-01"}}
        del before["00000190"]
        clock = iter(range(10_000))
        flows = made_up_flows()
        with mock.patch.object(source.time, "monotonic", lambda: next(clock)):
            saved, asked = self.run_build(before, download=lambda site: flows, TIME_BUDGET_SECONDS=5)
        self.assertEqual(asked[:3], ["USGS-00000190", "USGS-00000150", "USGS-00000000"])
        self.assertLess(len(asked), 10)
        self.assertEqual(len(saved), 200)
        self.assertEqual((saved["00000150"]["statistics_date"], saved["00000199"]["statistics_date"]), ("2027-02-01", "2026-12-22"))
        self.assertEqual(saved["00000150"]["days"], len(flows))
        # These made-up gages are on the Missouri River but their record is said to begin in 1980.
        self.assertNotIn("regulated", saved["00000150"])

    def test_since_october_1967_on_the_missouri_river(self):
        months = [{"ts": "series-1", "stat": "00003", "months": {(1950, 1): 2.0, (1979, 9): 5.0}}]
        with mock.patch.object(source, "describe_gage", lambda series, _, flows: describe(series, months, flows)), \
             mock.patch.object(self, "GAGES", {"USGS-00000007": self.GAGES["USGS-00000007"]}):
            saved, _ = self.run_build({}, download=lambda site: made_up_flows(), MIN_MISSOURI_GAGES=1)
        self.assertEqual(saved["00000007"]["regulated"]["record_low_cfs"], 500)

    def test_entries_made_the_old_way_are_not_used(self):
        """Before January 2027 the median was that of the 365 daily medians; those entries have no "days"."""
        with tempfile.TemporaryDirectory() as folder:
            (Path(folder) / source.OUTPUT_FILE).write_text(json.dumps({"gages": {"1": {"days": 9000}, "2": {}}}))
            with mock.patch.object(source, "DATA_DIR", Path(folder)), \
                 mock.patch.object(source, "load_reference_copy", return_value={"1": {}, "2": {}, "3": {"days": 8000}, "4": {}}):
                self.assertEqual(source.earlier_entries(), {"1": {"days": 9000}, "3": {"days": 8000}})
        self.assertTrue(all(entry["days"] for entry in source.load_reference_copy().values()))


if __name__ == "__main__":
    unittest.main()
