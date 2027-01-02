"""
pipeline-tests: the data pipeline's tests.

    python -m unittest discover -s pipeline/tests -t .

Eight of these tests read the daily history files in site/data/history/.
Those files are never committed: the data refresh keeps them in GitHub's
Actions cache and hands them to the publish job (see pages.yml). On a
maintainer's computer the folder is absent, so those eight tests cannot pass
there. When, and only when, the folder is absent, exactly those eight test ids
(the baseline in ARCHITECTURE.md section 1) are reported as SKIP. Every other
failure still fails the check, and with the folder present (as on GitHub,
after the cache is restored) all tests must pass. With CHECK_CHARTS=1, set for
every data refresh (refresh.yml) and the publish that follows (pages.yml), an
absent folder is a FAIL: the site would go out without its charts.
CHECK_DATA_AGE=1 (below) asks for the same.

One part of the folder can be absent after a refresh that began with no
histories (right after a release, or after a hand-made change to site/data):
that of a source whose refresh failed, which the manifest marks "kept"
(pipeline/last_good.py). There is no earlier chart to keep, so the history
tests of that source, and only those, are reported as SKIP. Its charts say
"not available", and the next refresh, of any kind, tries it again. The other
sources must not wait for it.

More tests check how old a source's data is (DATA_AGE_TESTS): that its file
was downloaded lately, and that its newest value was recent on the day of that
download. (Not recent today: streamflow runs all day, and a lake level that
was new enough at 5:47 AM must not fail it that evening.) When a source is
overdue, meaning it was last downloaded longer ago than its own refresh
interval (site/data/manifest.json gives both), a failure of its date tests is
reported as SKIP, with its age and what to do: merge main or run the data
refresh. Otherwise
  - a code change could not be pushed only because the data is a few days old;
  - a streamflow update, every 4 hours, could not be published because lakes
    or wells could not be refreshed for some days.
For a source that is not overdue they must pass like any other test. With
CHECK_DATA_AGE=1 they must pass for overdue sources too, except one the
manifest marks "kept": its last refresh failed, so its last good files are
still in use (pipeline/last_good.py), and the others must not wait for it.
CHECK_DATA_AGE=1 is set at the end of a full refresh (refresh.yml) and for the
publish that follows (pages.yml), when every source was just tried.
"""

import datetime
import json
import os
from pathlib import Path

import checklib

START = "pipeline/tests"
HISTORY = "site/data/history"

# The tests that need site/data/history/. Ids as unittest writes them: the middle part says which source they judge.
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

# Each source's folder in site/data/history/, by its test file.
HISTORY_FOLDERS = {"test_lakes": ("lakes", "lakes"), "test_obs_wells": ("obs_wells", "wells"),
                   "test_streamgages": ("streamgages", "gages")}

# The tests that check how old a file and its newest value are, by the source (its id in the manifest) the file
# comes from. Ids as unittest writes them, after "pipeline.tests.".
DATA_AGE_TESTS = {
    "aquifers": ["test_aquifers.TestAquifers.test_dates"],
    "census_counties": ["test_census_counties.TestCensusCounties.test_date"],
    "corps_reservoirs": ["test_corps_reservoirs.TestCorpsReservoirs.test_dates",
                         "test_corps_reservoirs.TestCorpsReservoirs.test_gavins_point"],
    "counties_detailed": ["test_counties_detailed.TestCountiesDetailed.test_date"],
    "dams": ["test_dams.TestDams.test_date"],
    "drought": ["test_drought.TestDroughtByCounty.test_dates",
                "test_drought.TestDroughtMap.test_same_week_as_table",
                "test_drought.TestDroughtState.test_same_week_as_table"],
    "drought_declarations": ["test_drought_declarations.TestPublishedFile.test_checked_recently",
                             "test_drought_declarations.TestPublishedFile.test_passes_every_check"],
    "gage_low_flow": ["test_gage_low_flow.TestPublishedFile.test_header_and_date"],
    "gage_statistics": ["test_gage_statistics.TestPublishedFile.test_date"],
    "karst": ["test_karst.TestKarst.test_dates"],
    "lakes": ["test_lakes.TestLakeGroups.test_dates",
              "test_lakes.TestLakeHistory.test_series",
              "test_lakes.TestLakes.test_dates"],
    "missouri_line": ["test_missouri_line.TestMissouriLine.test_dates"],
    "missouri_outline": ["test_missouri_outline.TestMissouriOutline.test_date"],
    "navigation_targets": ["test_navigation_targets.TestNavigationTargets.test_checked_recently"],
    "obs_wells": ["test_obs_wells.TestObsWells.test_dates"],
    "population_blocks": ["test_population_blocks.TestPopulationBlocks.test_date"],
    "power_plants": ["test_power_plants.TestPowerPlants.test_date"],
    "pws_by_county": ["test_pws_by_county.TestPwsByCounty.test_date"],
    "rivers": ["test_rivers.TestRivers.test_date"],
    "service_areas": ["test_service_areas.TestServiceAreas.test_date"],
    "streamgages": ["test_streamgages.TestStreamgages.test_dates"],
    "water_wells": ["test_water_wells.TestWaterWells.test_date"],
    "watersheds": ["test_watersheds.TestWatersheds.test_dates"],
}
MANIFEST = "site/data/manifest.json"


def overdue_sources(root, now=None):
    """
    {source id: age in days} for each source last downloaded longer ago than
    its refresh interval. When CHECK_DATA_AGE is 1, only those the manifest
    marks "kept". A source whose age is not known is left out, so its date
    tests must pass.
    """
    only_kept = os.environ.get("CHECK_DATA_AGE") == "1"
    now = now or datetime.datetime.now(datetime.timezone.utc)
    overdue = {}
    try:
        for source in json.loads((Path(root) / MANIFEST).read_text(encoding="utf-8"))["datasets"]:
            downloaded = datetime.datetime.fromisoformat(source["retrieved_utc"].replace("Z", "+00:00"))
            age = (now - downloaded) / datetime.timedelta(days=1)
            if age > source["refresh_days"] and (source.get("kept") or not only_kept):
                overdue[source["id"]] = age
    except (OSError, ValueError, AttributeError, KeyError, TypeError):
        return {}
    return overdue


def history_present(root):
    """True when site/data/history/ holds at least one file."""
    folder = Path(root) / HISTORY
    return folder.is_dir() and any(p.is_file() for p in folder.rglob("*"))


def tests_without_their_charts(root):
    """
    {history test: its source} for each source the manifest marks "kept" that
    has no chart histories, while other sources have theirs (see the top).
    """
    try:
        datasets = json.loads((Path(root) / MANIFEST).read_text(encoding="utf-8"))["datasets"]
        kept = {source["id"] for source in datasets if source.get("kept")}
    except (OSError, ValueError, AttributeError, KeyError, TypeError):
        return {}
    found = {}
    for test in HISTORY_TESTS:
        source, folder = HISTORY_FOLDERS[test.split(".")[2]]
        if source in kept and not any((Path(root) / HISTORY / folder).glob("*.json")):
            found[test] = source
    return found


def charts_required():
    """True after a data refresh, which always hands the chart histories over."""
    return "1" in (os.environ.get("CHECK_CHARTS"), os.environ.get("CHECK_DATA_AGE"))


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
    if not have_history and charts_required():
        report.fail(f"{HISTORY}/ is missing or empty. The site would be published without its charts. "
                    "Run the data refresh again: it makes the histories when there are none.")
    overdue = overdue_sources(args.root)
    no_charts = tests_without_their_charts(args.root) if have_history else {}
    source_of = {"pipeline.tests." + test: source for source, tests in DATA_AGE_TESTS.items() for test in tests}
    skipped_history, skipped_dates = [], []
    for test in broken:
        if not have_history and test["id"] in HISTORY_TESTS:
            skipped_history.append(test["id"])
        elif test["id"] in no_charts:
            report.note(f"SKIP {test['id']}: the refresh of {no_charts[test['id']]} failed, and there are no earlier "
                        "charts to keep. The next refresh tries again.")
        elif source_of.get(test["id"]) in overdue:
            skipped_dates.append(test["id"])
        else:
            report.fail(f"{test['id']}: {checklib.first_line(test['text']) or 'failed'}")
    if result["ran"] == 0:
        report.fail(f"no tests were found in {START}/.")

    for test in result["skipped"]:  # a test that skips itself says why, such as a list whose last good file was kept
        report.note(f"SKIP {test['id']}: {test['text']}")
    for test_id in sorted(skipped_history):
        report.note(f"SKIP {test_id}: needs {HISTORY}/, which is absent here.")
    for test_id in sorted(skipped_dates):
        source = source_of[test_id]
        report.note(f"SKIP {test_id}: checks how old the data is, and {source} was last downloaded "
                    f"{overdue[source]:.1f} days ago.")
    if skipped_dates:
        report.note(f"Merge main, or run the data refresh, to bring the data up to date ({MANIFEST} has each source's "
                    "time). refresh.yml runs these tests on fresh data, and CHECK_DATA_AGE=1 makes them count here too.")
    passed = result["ran"] - len(broken) - len(result["skipped"])
    summary = f"{result['ran']} tests: {passed} passed, {len(result['skipped'])} skipped"
    if skipped_history:
        summary += (f", {len(skipped_history)} history tests reported as SKIP ({HISTORY}/ is absent here; "
                    "it comes from the Actions cache)")
    elif not have_history:
        summary += f" ({HISTORY}/ is absent here, and no history test needed it)"
    if skipped_dates:
        summary += f", {len(skipped_dates)} data-date tests reported as SKIP (their sources are overdue)"
    report.finish(summary + ".")


if __name__ == "__main__":
    main()
