"""
Checks on the streamgage flow statistics (gage_statistics.json). If any
check fails, the nightly job turns red and the new data is not saved, so
the website keeps the last good copy.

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
            filled), 6,690 cfs on December 27, 1990
  regulated - every Missouri River main-stem gage in Missouri whose record
            began by 1967 also has statistics since October 1967; the
            method on made-up daily flows; a failed download keeps the
            reference copy's block
  method  - the arithmetic on made-up statistics: monthly medians of the
            daily percentiles, the fewest years, the record low's month and
            date, rounding to 3 significant figures, and gages with too
            little record left out
  fallback - when the USGS statistics service does not answer, gages take
            their entries from the reference copy; with too few gages the
            run stops and publishes nothing
  nightly - the source is in the nightly list, so build_all runs it
"""

import re
import unittest
from datetime import date
from unittest import mock

from pipeline.sources import ALL_SOURCES, gage_statistics as source
from pipeline.tests.helpers import age_days, load

MONTHS = [str(m) for m in range(1, 13)]
PERCENTILES = ("p10", "p25", "p50", "p75", "p90")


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
                "end_year", "statistics_date"}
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
        self.assertEqual(regulated["monthly"]["1"]["p10"], 20200)
        self.assertEqual(regulated["median_cfs"], 50500)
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
    """
    Made-up day-of-year statistics: every calendar day has p10 to p90 of
    10, 20, 30, 40, 50 times the month number, a lowest flow of 5 (or low
    on low_days), and years of record.
    """
    days = {}
    for month in range(1, 13):
        for day in range(1, 30 if month == 2 else 31):
            key = f"{month:02d}-{day:02d}"
            lowest = low if key in low_days else 5.0
            m = float(month)
            days[key] = [years, lowest, 5 * m, 10 * m, 20 * m, 30 * m, 40 * m, 50 * m, 55 * m, 99 * m]
    return [{"ts": "series-1", "stat": "00003", "days": days}]


def made_up_months(low=2.0, months_at_low=((1988, 8),)):
    """Made-up monthly minimums for 1980 to 2020: 5 cfs, or low in months_at_low."""
    months = {(y, m): (low if (y, m) in months_at_low else 5.0)
              for y in range(1980, 2021) for m in range(1, 13)}
    return [{"ts": "series-1", "stat": "00003", "months": months}]


class TestMethod(unittest.TestCase):

    def test_monthly_values_and_years(self):
        entry, reason = source.describe_gage(made_up_series(), made_up_months())
        self.assertIsNone(reason)
        self.assertEqual(entry["monthly"]["3"], {"p10": 30, "p25": 60, "p50": 90, "p75": 120,
                                                 "p90": 150, "years": 30})
        self.assertEqual((entry["begin_year"], entry["end_year"]), (1980, 2020))

    def test_record_low_single_day(self):
        entry, _ = source.describe_gage(made_up_series(), made_up_months())
        self.assertEqual(entry["record_low_cfs"], 2)
        self.assertEqual(entry["record_low_month"], "1988-08")
        self.assertEqual(entry["record_low_date"], "1988-08-15")
        self.assertFalse(entry["record_low_repeated"])

    def test_record_low_on_several_days(self):
        # The low on two days of August: the month is known, the day is not.
        entry, _ = source.describe_gage(made_up_series(low_days=("08-14", "08-15")),
                                        made_up_months(months_at_low=((1955, 8), (1988, 8))))
        self.assertEqual(entry["record_low_month"], "1988-08")
        self.assertIsNone(entry["record_low_date"])
        self.assertTrue(entry["record_low_repeated"])
        # The low on one day in August and one in October; latest month August
        # 2012: the August day is the only candidate, so the date is known.
        entry, _ = source.describe_gage(made_up_series(low_days=("08-15", "10-02")),
                                        made_up_months(months_at_low=((1955, 10), (2012, 8))))
        self.assertEqual(entry["record_low_date"], "2012-08-15")
        self.assertTrue(entry["record_low_repeated"])

    def test_summaries_disagree(self):
        # No month reached the daily minimum: month and date are left out.
        entry, _ = source.describe_gage(made_up_series(), made_up_months(months_at_low=()))
        self.assertIsNone(entry["record_low_month"])
        self.assertIsNone(entry["record_low_date"])

    def test_too_little_record(self):
        entry, reason = source.describe_gage(made_up_series(years=6), made_up_months())
        self.assertIsNone(entry)
        self.assertIn("10 years", reason)
        self.assertEqual(source.describe_gage([], []), (None, "no statistics published"))

    def test_three_figures(self):
        self.assertEqual(source.three_figures(11480), 11500)
        self.assertEqual(source.three_figures(0.4434), 0.443)
        self.assertEqual(source.three_figures(0), 0)
        self.assertEqual(source.three_figures(123456.7), 123000)

    def test_method_text_states_the_approximation(self):
        self.assertTrue(re.search(r"median of those daily percentiles", source.METHOD))


def made_up_days(years=12, low_day="1975-06-01", low=500.0):
    """
    Made-up approved daily flows from October 1, 1967: each day's flow is
    1,000 x the month number plus the years since 1967, and one low day.
    """
    days = []
    current = date(1967, 10, 1)
    while current < date(1967 + years, 10, 1):
        text = current.isoformat()
        days.append((text, low if text == low_day else 1000.0 * current.month + (current.year - 1967)))
        current = date.fromordinal(current.toordinal() + 1)
    return days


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
        block = source.regulated_statistics(made_up_days())
        self.assertEqual(block["period"], "1967-10-01 to 1979-09-30")
        self.assertEqual((block["begin_year"], block["end_year"]), (1967, 1979))
        self.assertEqual(block["record_low_cfs"], 500)
        self.assertEqual(block["record_low_date"], "1975-06-01")
        self.assertFalse(block["record_low_repeated"])
        # March: 12 years of 3,001 to 3,012 cfs; the median (rank 6.5) is 3,006.5, shown as 3,010.
        self.assertEqual(block["monthly"]["3"]["p50"], 3010)
        self.assertEqual(block["monthly"]["3"]["years"], 12)
        self.assertIn("1967", block["note"])

    def test_record_low_date_is_the_latest_day(self):
        days = made_up_days(low_day="1970-06-01")
        days = [(d, 500.0 if d == "1975-06-02" else v) for d, v in days]
        block = source.regulated_statistics(days)
        self.assertEqual(block["record_low_date"], "1975-06-02")
        self.assertTrue(block["record_low_repeated"])

    def test_too_few_years(self):
        self.assertIsNone(source.regulated_statistics(made_up_days(years=6)))
        self.assertIsNone(source.regulated_statistics([]))

    def test_which_gages(self):
        self.assertTrue(source.is_mainstem_before_1967({"name": "Missouri River at Hermann, MO", "begin_year": 1928}))
        self.assertFalse(source.is_mainstem_before_1967({"name": "Missouri River at Napoleon, MO", "begin_year": 2015}))
        self.assertFalse(source.is_mainstem_before_1967({"name": "Little Blue River near Lake City, MO",
                                                         "begin_year": 1948}))

    def test_failed_download_keeps_the_reference_block(self):
        described = {"06934500": {"id": "USGS-06934500", "name": "Missouri River at Hermann, MO", "begin_year": 1928},
                     "06818000": {"id": "USGS-06818000", "name": "Missouri River at St. Joseph, MO", "begin_year": 1928}}
        reference = {"06934500": {"regulated": {"record_low_cfs": 9000, "period": "1967-10-01 to 2025-09-30"}}}
        with mock.patch.object(source, "approved_daily_means", side_effect=RuntimeError("offline")), \
             mock.patch.object(source.time, "sleep"):
            source.add_regulated_periods(described, reference, date(2026, 12, 22))
        self.assertEqual(described["06934500"]["regulated"]["record_low_cfs"], 9000)
        self.assertNotIn("regulated", described["06818000"])  # no reference block: left out, never made up

    def test_download_used_when_it_works(self):
        described = {"06893000": {"id": "USGS-06893000", "name": "Missouri River at Kansas City, MO", "begin_year": 1928}}
        with mock.patch.object(source, "approved_daily_means", return_value=made_up_days()), \
             mock.patch.object(source.time, "sleep"):
            source.add_regulated_periods(described, {}, date(2026, 12, 22))
        self.assertEqual(described["06893000"]["regulated"]["record_low_cfs"], 500)

    def test_only_approved_days_are_kept(self):
        page = [{"properties": {"time": "1990-12-27", "value": "6690", "approval_status": "Approved"}},
                {"properties": {"time": "2026-11-01", "value": "20000", "approval_status": "Provisional"}},
                {"properties": {"time": "1991-01-01", "value": None, "approval_status": "Approved"}}]
        with mock.patch.object(source, "collection_items", return_value=page):
            self.assertEqual(source.approved_daily_means("USGS-06893000", date(2026, 12, 22)), [("1990-12-27", 6690.0)])


class TestFallback(unittest.TestCase):
    """Nights when the USGS statistics service does not answer (no Internet needed)."""

    GAGES = {f"USGS-{n:08d}": {"name": f"Gage {n}", "in_missouri": True} for n in range(200)}

    def run_build(self, reference):
        """Run build() with the service failing; return what it would save (or raise)."""
        ids = set(self.GAGES)
        with mock.patch.object(source, "gages_to_describe", return_value=dict(self.GAGES)), \
             mock.patch.object(source, "day_of_year_normals", return_value={}), \
             mock.patch.object(source, "monthly_lows", return_value=({}, ids)), \
             mock.patch.object(source, "load_reference_copy", return_value=reference), \
             mock.patch.object(source, "save") as save:
            save.return_value = mock.Mock(name="path")
            source.build()
            return save.call_args[0][0]

    def test_reference_copy_used(self):
        reference = {key.split("-")[1]: {"id": key, "in_missouri": True, "statistics_date": "2026-12-22"}
                     for key in self.GAGES}
        saved = self.run_build(reference)
        self.assertEqual(len(saved), 200)
        self.assertEqual(saved["00000007"]["statistics_date"], "2026-12-22")

    def test_too_few_gages_stops_the_run(self):
        with self.assertRaises(RuntimeError):
            self.run_build({})


if __name__ == "__main__":
    unittest.main()
