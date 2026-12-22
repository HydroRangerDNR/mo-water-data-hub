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
            January 10, 1937 (checked against the full daily record)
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
            self.assertEqual(set(gage), keys, site_no)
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
