"""
pipeline-tests: the nightly data pipeline's tests.

    python -m unittest discover -s pipeline/tests -t .

Eight of these tests read the daily history files in site/data/history/.
Those files are never committed: the nightly job keeps them in GitHub's
Actions cache and hands them to the publish job (see pages.yml). On a
maintainer's computer the folder is absent, so those eight tests cannot pass
there. When, and only when, the folder is absent, exactly those eight test ids
(the baseline in ARCHITECTURE.md section 1) are reported as SKIP. Every other
failure still fails the check, and with the folder present (as on GitHub,
after the cache is restored) all tests must pass.

Ten more tests compare the committed data's dates with today's date: they
were written for the nightly run, right after the download, and refresh.yml
runs them there on fresh data. On a branch whose site/data is older than a
day (DATA_AGE_HOURS), exactly those ten ids are reported as SKIP, with the
data's age (site/data/manifest.json, refreshed_utc) and what to do: merge
main or run the nightly refresh. Otherwise a code change could not be pushed
or published only because the data is a few days old. With fresh data, or
with CHECK_DATA_AGE=1, they must pass like any other test. CHECK_DATA_AGE=1
is set for the publish that follows a nightly refresh (pages.yml), where the
data has just been downloaded.
"""

import datetime
import json
import os
from pathlib import Path

import checklib

START = "pipeline/tests"
HISTORY = "site/data/history"

# The tests that need site/data/history/. Ids as unittest writes them.
HISTORY_TESTS = {
    "pipeline.tests.test_lakes.TestLakeHistory.test_lookbacks_match_the_chart",
    "pipeline.tests.test_lakes.TestLakeHistory.test_series",
    "pipeline.tests.test_lakes.TestLakeHistory.test_one_file_per_lake",
    "pipeline.tests.test_obs_wells.TestObsWellsGroundwaterTab.test_history_files",
    "pipeline.tests.test_obs_wells.TestObsWellsGroundwaterTab.test_known_well_history",
    "pipeline.tests.test_streamgages.TestStreamgagesStreamflowTab.test_history_files",
    "pipeline.tests.test_streamgages.TestStreamgagesStreamflowTab.test_known_gages_history",
    "pipeline.tests.test_streamgages.TestStreamgagesStreamflowTab.test_today_is_the_history_value_for_the_data_date",
}


# The tests that compare the data's dates with today's date. Ids as unittest writes them.
DATA_AGE_TESTS = {
    "pipeline.tests.test_corps_reservoirs.TestCorpsReservoirs.test_dates",
    "pipeline.tests.test_corps_reservoirs.TestCorpsReservoirs.test_gavins_point",
    "pipeline.tests.test_drought.TestDroughtByCounty.test_dates",
    "pipeline.tests.test_drought.TestDroughtMap.test_same_week_as_table",
    "pipeline.tests.test_drought.TestDroughtState.test_same_week_as_table",
    "pipeline.tests.test_drought_declarations.TestPublishedFile.test_checked_recently",
    "pipeline.tests.test_lakes.TestLakeGroups.test_dates",
    "pipeline.tests.test_lakes.TestLakes.test_dates",
    "pipeline.tests.test_obs_wells.TestObsWells.test_dates",
    "pipeline.tests.test_streamgages.TestStreamgages.test_dates",
}
MANIFEST = "site/data/manifest.json"
# Data refreshed within this many hours counts as fresh: the nightly refresh runs every day, so on fresh data a
# date test that fails points to a real problem.
DATA_AGE_HOURS = 24


def data_age_hours(root, now=None):
    """Hours since the committed data was refreshed (site/data/manifest.json refreshed_utc), or None if unknown."""
    try:
        stamp = json.loads((Path(root) / MANIFEST).read_text(encoding="utf-8")).get("refreshed_utc")
        refreshed = datetime.datetime.fromisoformat(str(stamp).replace("Z", "+00:00"))
    except (OSError, ValueError, AttributeError, TypeError):
        return None
    if refreshed.tzinfo is None:
        refreshed = refreshed.replace(tzinfo=datetime.timezone.utc)
    now = now or datetime.datetime.now(datetime.timezone.utc)
    return (now - refreshed).total_seconds() / 3600


def stale_data(root):
    """(True, age in hours) when the date tests may be reported as SKIP: the data is old and CHECK_DATA_AGE is not 1."""
    if os.environ.get("CHECK_DATA_AGE") == "1":
        return False, None
    age = data_age_hours(root)
    return (age is not None and age > DATA_AGE_HOURS), age


def history_present(root):
    """True when site/data/history/ holds at least one file."""
    folder = Path(root) / HISTORY
    return folder.is_dir() and any(p.is_file() for p in folder.rglob("*"))


def main():
    args = checklib.options(__doc__.strip().splitlines()[0])
    report = checklib.Report("pipeline-tests")
    if not (args.root / START).is_dir():
        report.fail(f"{START}/ is missing.")
        report.finish("")
    try:
        result = checklib.run_unittest(args.root, START)
    except Exception as error:  # the tests could not even start: that is a failure
        report.fail(str(error))
        report.finish("")

    broken = result["failures"] + result["errors"] + result["unexpected_successes"]
    have_history = history_present(args.root)
    old_data, age = stale_data(args.root)
    skipped_history, skipped_dates = [], []
    for test in broken:
        if not have_history and test["id"] in HISTORY_TESTS:
            skipped_history.append(test["id"])
        elif old_data and test["id"] in DATA_AGE_TESTS:
            skipped_dates.append(test["id"])
        else:
            report.fail(f"{test['id']}: {checklib.first_line(test['text']) or 'failed'}")
    if result["ran"] == 0:
        report.fail(f"no tests were found in {START}/.")

    for test_id in sorted(skipped_history):
        report.note(f"SKIP {test_id}: needs {HISTORY}/, which is absent here.")
    days = f"{age / 24:.1f} days" if age is not None else "an unknown time"
    for test_id in sorted(skipped_dates):
        report.note(f"SKIP {test_id}: compares the data's dates with today, and the committed data is {days} old.")
    if skipped_dates:
        report.note(f"The data in site/data was refreshed {days} ago ({MANIFEST}). Merge main, or run the nightly "
                    "refresh, to bring it up to date; refresh.yml runs these tests on fresh data, and "
                    "CHECK_DATA_AGE=1 makes them count here too.")
    passed = result["ran"] - len(broken) - len(result["skipped"])
    summary = f"{result['ran']} tests: {passed} passed, {len(result['skipped'])} skipped"
    if skipped_history:
        summary += (f", {len(skipped_history)} history tests reported as SKIP ({HISTORY}/ is absent here; "
                    "it comes from the Actions cache)")
    elif not have_history:
        summary += f" ({HISTORY}/ is absent here, and no history test needed it)"
    if skipped_dates:
        summary += f", {len(skipped_dates)} data-date tests reported as SKIP (the committed data is {days} old)"
    report.finish(summary + ".")


if __name__ == "__main__":
    main()
