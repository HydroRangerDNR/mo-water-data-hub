"""
Checks on the kinds of run (pipeline/build_all.py), on keeping the last good
files of a source that fails (pipeline/last_good.py), and on telling changed
data from a new download time (pipeline/data_changes.py). Made-up sources and
files; nothing is downloaded.
"""

import ast
import contextlib
import importlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from pipeline import build_all, common, data_changes, last_good
from pipeline.source_tools import central_today
from pipeline.sources import (ALL_SOURCES, drought, drought_declarations, gage_low_flow, lakes, navigation_targets,
                              obs_wells, streamgages)
from pipeline.tests import test_data_dates


class TestKindsOfRun(unittest.TestCase):
    """Which sources each kind of run downloads."""

    def chosen(self, run, charts_missing=(), age_days=0.5, newer_map=True, edited=()):
        """sources_for(run), with every file this many days old, these sources' charts missing and these lists edited."""
        with mock.patch.object(build_all, "charts_missing", lambda source: source in charts_missing), \
                mock.patch.object(build_all, "list_edited", lambda source: source in edited), \
                mock.patch.object(build_all, "file_age_days", lambda name: age_days), \
                mock.patch.object(drought, "newer_map_is_out", lambda: newer_map):
            return build_all.sources_for(run)

    def test_full_always_runs_the_daily_sources(self):
        # Half a day old, as after a run by hand the afternoon before.
        daily = [source for source in ALL_SOURCES if source.REFRESH_DAYS == 1]
        self.assertGreaterEqual(len(daily), 6)
        self.assertEqual(self.chosen("full"), daily)

    def test_full_runs_the_slow_sources_when_due(self):
        self.assertEqual(self.chosen("full", age_days=7), [s for s in ALL_SOURCES if s.REFRESH_DAYS <= 7])
        self.assertEqual(self.chosen("full", age_days=None), ALL_SOURCES)

    def test_gages_and_drought_run_one_source(self):
        self.assertEqual(self.chosen("gages"), [streamgages])
        self.assertEqual(self.chosen("drought"), [drought])

    def test_drought_without_a_newer_map_runs_nothing(self):
        self.assertEqual(self.chosen("drought", newer_map=False), [])
        # Nor does it make lost charts again: it would then publish with no new map.
        self.assertEqual(self.chosen("drought", newer_map=False, charts_missing=[lakes]), [])

    def test_missing_charts_are_made_again(self):
        every = [streamgages, obs_wells, lakes]
        self.assertEqual(self.chosen("gages", charts_missing=every), every)
        self.assertEqual(self.chosen("drought", charts_missing=every), [*every, drought])

    def test_every_kind_of_run_publishes_an_edited_list(self):
        # Else the edit would fail the last check of every run until the list is due, for the flow targets a month.
        lists = [drought_declarations, navigation_targets]
        self.assertEqual(self.chosen("gages", edited=lists), [streamgages, *lists])
        self.assertEqual(self.chosen("drought", edited=lists), [drought, *lists])
        self.assertIn(navigation_targets, self.chosen("full", edited=lists))
        self.assertNotIn(navigation_targets, self.chosen("full"))

    def test_nothing_to_do_leaves_the_manifest_alone(self):
        with mock.patch.object(build_all, "sources_for", lambda run: []), mock.patch("builtins.print"), \
                mock.patch.object(build_all, "write_manifest") as write_manifest:
            build_all.main(["--run", "drought"])
        write_manifest.assert_not_called()

    def test_an_unknown_kind_stops(self):
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            build_all.main(["--run", "hourly"])


class TestManifest(unittest.TestCase):
    """The manifest's own time never makes one source look as new as another."""

    def test_refreshed_is_the_oldest_daily_source(self):
        with tempfile.TemporaryDirectory() as folder:
            folder = Path(folder)
            for source in ALL_SOURCES:
                when = {lakes: "2026-12-28T12:00:00Z", streamgages: "2026-12-31T21:00:00Z"}.get(source, "2026-12-30T12:00:00Z")
                if source.REFRESH_DAYS > 1:
                    when = "2026-12-01T12:00:00Z"  # slow sources do not count
                document = {"metadata": {"source": "x", "publisher": "x", "source_url": "x", "record_count": 1,
                                         "retrieved_utc": when}}
                (folder / source.CHECK_FILE).parent.mkdir(parents=True, exist_ok=True)
                (folder / source.CHECK_FILE).write_text(json.dumps(document), encoding="utf-8")
            with mock.patch.object(build_all, "DATA_DIR", folder), mock.patch("builtins.print"):
                build_all.write_manifest({})
            manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest["refreshed_utc"], "2026-12-28T12:00:00Z")
        by_id = {dataset["id"]: dataset for dataset in manifest["datasets"]}
        self.assertEqual(by_id["streamgages"]["retrieved_utc"], "2026-12-31T21:00:00Z")
        self.assertIn("4 hours", by_id["streamgages"]["refresh_note"])
        self.assertIn("Thursday", by_id["drought"]["refresh_note"])
        self.assertIsNone(by_id["lakes"]["refresh_note"])


class TestOneSourceFailing(unittest.TestCase):
    """
    A source that fails keeps its last good files and the others go on
    (pipeline/last_good.py). Made-up sources write one file and one chart each
    in a made-up site/data/; "its tests pass" is played by a flag.
    """

    NAMES = ("streamgages", "lakes", "drought", "karst")

    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.data = Path(scratch.name) / "data"
        self.failing_tests = set()
        self.printed = io.StringIO()
        sources = [self.source(name) for name in self.NAMES]
        for patch in (mock.patch.object(build_all, "DATA_DIR", self.data),
                      mock.patch.object(common, "DATA_DIR", self.data),
                      mock.patch.object(build_all, "ALL_SOURCES", sources),
                      mock.patch.object(build_all, "MAIN_SOURCES", sources[:3]),
                      mock.patch.object(build_all, "sources_for", lambda run: sources),
                      mock.patch.object(last_good, "failed_test", lambda source: "test_level: 4 != 5 : Lake of the Ozarks"
                                        if last_good.short_name(source) in self.failing_tests else None),
                      contextlib.redirect_stdout(self.printed), contextlib.redirect_stderr(io.StringIO())):
            patch.__enter__()
            self.addCleanup(patch.__exit__, None, None, None)
        self.by_name = dict(zip(self.NAMES, sources))
        for name in self.NAMES:
            self.write(name, "old")

    def source(self, name):
        return SimpleNamespace(__name__=f"pipeline.sources.{name}", CHECK_FILE=f"{name}.json", REFRESH_DAYS=1,
                               build=lambda: self.write(name, "new"))

    def write(self, name, value):
        when = {"old": "2026-12-30T12:00:00Z", "new": "2026-12-31T12:00:00Z"}[value]
        (self.data / "history" / name).mkdir(parents=True, exist_ok=True)
        (self.data / "history" / name / "chart.json").write_text(value, encoding="utf-8")
        (self.data / f"{name}.json").write_text(json.dumps({"metadata": {
            "source": name, "publisher": "x", "source_url": "x", "record_count": 1, "retrieved_utc": when}}), encoding="utf-8")

    def half_written(self, name):
        """A build that stops half way: one file is new, one is extra, and one is not written."""
        def build():
            (self.data / "history" / name / "chart.json").write_text("half", encoding="utf-8")
            (self.data / "history" / name / "extra.json").write_text("half", encoding="utf-8")
            raise RuntimeError("HTTP 504 Gateway Time-out")
        return build

    def files(self, name):
        return {path.relative_to(self.data).as_posix(): path.read_text(encoding="utf-8")
                for path in self.data.rglob("*.json") if name in path.as_posix().replace("manifest", "")}

    def kept(self):
        """{source: its "kept" entry} from the manifest, sources with new data left out."""
        manifest = json.loads((self.data / "manifest.json").read_text(encoding="utf-8"))
        return {d["id"]: d["kept"] for d in manifest["datasets"] if d["kept"]}

    def check_only_lakes_kept(self, reason, said):
        before = self.files("lakes")
        build_all.main([])
        self.assertEqual(self.files("lakes"), before)
        for name in ("streamgages", "drought", "karst"):
            self.assertEqual(self.files(name)[f"history/{name}/chart.json"], "new", name)
        self.assertEqual(self.kept(), {"lakes": {"reason": reason, "last_good_utc": "2026-12-30T12:00:00Z"}})
        self.assertEqual(self.printed.getvalue().count("::warning title=Last good data kept for lakes::"), 1)
        self.assertIn(f"::warning title=Last good data kept for lakes::{reason}: {said}. The other sources are not affected.\n",
                      self.printed.getvalue())

    def test_a_source_that_does_not_answer(self):
        self.by_name["lakes"].build = self.half_written("lakes")
        self.check_only_lakes_kept(last_good.NOT_FINISHED, "HTTP 504 Gateway Time-out")

    def test_new_files_that_fail_their_tests(self):
        self.failing_tests = {"lakes"}
        self.check_only_lakes_kept(last_good.NOT_PASSED, "test_level: 4 != 5 : Lake of the Ozarks")

    def hang(self):
        while True:
            try:
                time.sleep(0.05)
            except Exception:  # as the download helpers do: note it and try again
                pass

    def test_a_source_that_hangs(self):
        self.by_name["lakes"].build = self.hang
        with mock.patch.object(last_good, "SOURCE_MINUTES", 0.3 / 60):
            self.check_only_lakes_kept(last_good.NOT_FINISHED, "stopped after 0.005 minutes")

    def test_three_sources_that_hang(self):
        """As when USGS slows down. The run ends in its own time, the source that answers is new, and the manifest says so."""
        for name in ("streamgages", "lakes", "karst"):
            self.by_name[name].build = self.hang
        began = time.monotonic()
        with mock.patch.object(last_good, "SOURCE_MINUTES", 1 / 60), mock.patch.dict(build_all.RUN_MINUTES, full=1.5 / 60):
            build_all.main([])
        self.assertLess(time.monotonic() - began, 3)  # 1.5 seconds, and some for a busy computer
        self.assertEqual(self.files("drought")["history/drought/chart.json"], "new")
        self.assertEqual(list(self.kept()), ["streamgages", "lakes", "karst"])

    def test_no_time_left(self):
        before = self.files("lakes")
        self.assertEqual(last_good.refresh_or_keep(self.by_name["lakes"], minutes_left=0), last_good.NO_TIME_LEFT)
        self.assertEqual(self.files("lakes"), before)
        self.assertIn("kept for lakes::the run's time was used up. The other", self.printed.getvalue())

    def test_a_warning_says_what_is_wrong_with_a_list(self):
        """The problems are on the lines after the first. The warning is one line that ends as a sentence."""
        def build():
            raise RuntimeError("the list has 2 problem(s); nothing was published:\n  - EO 26-09: not a county: ['Adair']\n  - " + "x " * 300)
        self.by_name["lakes"].build = build
        last_good.refresh_or_keep(self.by_name["lakes"])
        warning = next(line for line in self.printed.getvalue().splitlines() if line.startswith("::warning"))
        self.assertIn("nothing was published: - EO 26-09: not a county: ['Adair'] - x x", warning)
        self.assertTrue(warning.endswith("x (the log has the rest). The other sources are not affected."), warning)
        self.assertLess(len(warning), 420)

    def test_a_warning_keeps_the_reason_after_a_long_web_address(self):
        """USGS addresses run to 300 characters, and the reason comes last."""
        address = ("https://api.waterdata.usgs.gov/ogcapi/v1/collections/daily/items?f=json&limit=50000&bbox=-96.3%2C35.5%2C-88.6%2C41.1"
                   "&parameter_code=00060&statistic_id=00003&properties=" + "%2C".join(["monitoring_location_id"] * 10))
        for error, said in ((f"Could not download {address}: HTTP 504 Gateway Time-out", "HTTP 504 Gateway Time-out"),
                            (f"Could not download {address}: <urlopen error timed out>", "<urlopen error timed out>")):
            self.by_name["lakes"].build = mock.Mock(side_effect=RuntimeError(error))
            last_good.refresh_or_keep(self.by_name["lakes"])
            self.assertIn(f"the refresh did not finish: Could not download api.waterdata.usgs.gov: {said}. The other sources", self.printed.getvalue())
        self.assertEqual(last_good.one_line("See https://a.gov/b, (http://c.gov/d?e=1.5,2) and https://e.gov."), "See a.gov, (c.gov) and e.gov")

    def test_kept_stays_until_the_source_is_refreshed(self):
        self.by_name["lakes"].build = self.half_written("lakes")
        build_all.main([])
        build_all.main(["streamgages"])  # a run that does not try lakes
        self.assertEqual(list(self.kept()), ["lakes"])
        self.by_name["lakes"].build = lambda: self.write("lakes", "new")
        build_all.main(["lakes"])
        self.assertEqual(self.kept(), {})

    def test_the_run_fails_only_if_every_main_source_it_tried_failed(self):
        self.failing_tests = {"streamgages", "lakes", "karst"}
        build_all.main([])
        for failing, names in (({"streamgages", "lakes", "drought"}, []), ({"streamgages"}, ["streamgages"]),
                               ({"karst"}, ["karst"])):
            self.failing_tests = failing
            with self.subTest(names=names), self.assertRaisesRegex(SystemExit, "No new data for"):
                build_all.main(names)


class TestTimeForEachSource(unittest.TestCase):
    """The run's time is shared, so that it ends with a manifest before GitHub stops the step."""

    def test_sources_that_hang_leave_time_for_the_others(self):
        # Streamgages, wells and the monthly gage statistics all wait on USGS; the other four take half a minute each.
        left, given = build_all.RUN_MINUTES["full"], []
        for waiting, hangs in zip(range(6, -1, -1), (True, True, False, False, False, False, True)):
            given.append(last_good.minutes_for_next(left, waiting))
            left -= given[-1] if hangs else 0.5
        self.assertEqual(given[:2], [20, 17])
        self.assertGreaterEqual(min(given), 2)
        self.assertEqual(left, 0)
        self.assertEqual(last_good.minutes_for_next(16, 0), 16)  # a gages run: nobody waits
        self.assertEqual(last_good.minutes_for_next(32, 0), 32)
        self.assertEqual(last_good.minutes_for_next(32, 1), last_good.SOURCE_MINUTES)

    def test_every_source_can_finish_in_the_time_it_gives_itself(self):
        """
        A source that stops asking by itself saves what it has; one stopped by last_good.py saves nothing. So its own
        limit must come first, with time for its last request. The others take under 10 minutes on a day when all is well.
        """
        limits = {source: max((value for name, value in vars(source).items() if name.endswith("_SECONDS")), default=0) / 60
                  for source in ALL_SOURCES}
        self.assertEqual(max(limits.values()), gage_low_flow.FIRST_RUN_SECONDS / 60)
        for waiting, source in enumerate(reversed(ALL_SOURCES)):
            given = last_good.minutes_for_next(build_all.RUN_MINUTES["full"] - 10, waiting)
            self.assertLessEqual(limits[source] + 3, given, last_good.short_name(source))

    def test_the_run_ends_before_the_step_is_stopped(self):
        workflow = (common.REPO_ROOT / ".github" / "workflows" / "refresh.yml").read_text(encoding="utf-8")
        limit = re.search(r"timeout-minutes: \$\{\{ env\.KIND == 'full' && (\d+) \|\| (\d+) \}\}", workflow)
        full, other = map(int, limit.groups())
        # Four minutes to test the last source and write the manifest.
        for run, minutes in build_all.RUN_MINUTES.items():
            self.assertLessEqual(minutes + 4, full if run == "full" else other, run)
        self.assertEqual(set(build_all.RUN_MINUTES), set(build_all.RUNS))


class TestEachSourcesOwnTests(unittest.TestCase):
    """last_good.py runs the right test files, and believes them."""

    def test_every_source_has_its_tests(self):
        for source in ALL_SOURCES:
            loader = unittest.TestLoader()
            loader.loadTestsFromNames(last_good.test_files(source))
            self.assertEqual(loader.errors, [])
        self.assertLessEqual(set(last_good.MORE_TESTS), set(map(last_good.short_name, ALL_SOURCES)))

    def test_every_test_of_a_published_file_belongs_to_a_source(self):
        """
        A test that loads a source's file judges that source too, so last_good.py must run it for that source. Else a
        bad file passes there and stops the whole run at the last check. The exception is a test of a source that
        changes daily: it is made again from the new file later in the same run (but not a hand-kept list).
        """
        by_test_file = {f"test_{last_good.short_name(source)}": source for source in ALL_SOURCES}
        writers = {}  # the sources run in this order, so the first to name a file is the one that writes it
        for source in ALL_SOURCES:
            for name, value in vars(source).items():
                if name.endswith("_FILE") and isinstance(value, str):
                    writers.setdefault(value, last_good.short_name(source))
        found = 0
        for path in (common.REPO_ROOT / "pipeline" / "tests").glob("test_*.py"):
            own = by_test_file.get(path.stem)
            for test, file in self.files_loaded(path):
                writer = writers.get(file)
                if writer is None or path.stem == f"test_{writer}":
                    continue
                if own and own.REFRESH_DAYS <= 1 and not hasattr(own, "is_published"):
                    continue
                found += 1
                self.assertTrue(any(f"{test}.".startswith(f"{listed}.") for listed in last_good.MORE_TESTS.get(writer, [])),
                                f"{test} loads {file}. Add it to {writer} in MORE_TESTS (pipeline/last_good.py).")
        self.assertGreaterEqual(found, 10)
        # test_data_dates.py reads these files its own way.
        for test in test_data_dates.DATE_TESTS:
            self.assertIn("test_data_dates", last_good.MORE_TESTS[test.split(".")[2].removeprefix("test_")])

    @staticmethod
    def files_loaded(path):
        """
        (test, file) for each load("x.json") or load(lakes.CHECK_FILE) in a test file, or (class, file) outside a test
        method. A load(name) is not followed: test_lakes.py reads back its own made-up files that way.
        """
        module = importlib.import_module(f"pipeline.tests.{path.stem}")
        for group in ast.parse(path.read_text(encoding="utf-8")).body:
            for method in group.body if isinstance(group, ast.ClassDef) else []:
                name = getattr(method, "name", "")
                test = ".".join([path.stem, group.name] + [name] * name.startswith("test"))
                for call in ast.walk(method):
                    if isinstance(call, ast.Call) and getattr(call.func, "id", "") == "load":
                        file = call.args[0]
                        if isinstance(file, ast.Constant):
                            yield test, file.value
                        elif isinstance(file, ast.Attribute):
                            yield test, getattr(getattr(module, file.value.id), file.attr)

    def test_passing_and_failing(self):
        for passing in (True, False):
            with self.subTest(passing=passing), tempfile.TemporaryDirectory() as folder, \
                    mock.patch.object(common, "REPO_ROOT", Path(folder)), \
                    contextlib.redirect_stdout(io.StringIO()) as printed:
                tests = Path(folder) / "pipeline" / "tests"
                tests.mkdir(parents=True)
                (tests / "test_karst.py").write_text(
                    "import unittest\nclass T(unittest.TestCase):\n    def test_it(self):\n"
                    f"        print('::warning::made up')\n        self.assertEqual(1970, {1970 if passing else 1969}, 'Stockton Dam')\n",
                    encoding="utf-8")
                # A failure is named, so the warning on GitHub says which dam or gage to look at.
                self.assertEqual(last_good.failed_test(SimpleNamespace(__name__="pipeline.sources.karst")),
                                 None if passing else "test_it: 1970 != 1969 : Stockton Dam")
                # GitHub reads a line that starts with "::warning" as a real warning.
                self.assertNotRegex(printed.getvalue(), r"(?m)^\s*::warning")


class TestEditedLists(unittest.TestCase):
    """
    A person edits the two hand-kept lists, and a run follows, in a copy of the project: one list has a mistake and the
    other is right. The mistake is kept off the site, and the last check of all the files must pass, or nothing that
    the run downloaded would be saved. Starts from the published files, which are right whatever the real lists hold.
    """

    LISTS = ("drought_declarations", "navigation_targets")
    LAST_CHECK = ["pipeline.tests.test_drought_declarations", "pipeline.tests.test_navigation_targets",
                  "pipeline.tests.test_data_dates.TestOneAnswerAllDay.test_an_order_on_its_last_day_passes_all_day",
                  "pipeline.tests.test_build_all.TestKindsOfRun",
                  "pipeline.tests.test_streamgages.TestGageOnlyRun.test_it_runs_only_this_source"]
    # The real run, but for the look at the governor's website.
    RUN = ("import sys; from pipeline import build_all; from pipeline.sources import drought_declarations as orders; "
           "orders.orders_not_in_list = lambda document: []; build_all.main(sys.argv[1:])")

    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name)
        for folder in ("pipeline", "analysis"):
            shutil.copytree(common.REPO_ROOT / folder, self.root / folder,
                            ignore=shutil.ignore_patterns("__pycache__", "cache", "fixtures"))
        (self.root / "site" / "data").mkdir(parents=True)
        for file in ("config.json", "data/manifest.json", "data/missouri_counties.geojson", *(f"data/{name}.json" for name in self.LISTS)):
            shutil.copy(common.REPO_ROOT / "site" / file, self.root / "site" / file)
        # The project's own lists may be weeks old, kept since a mistake was made. In the copy a refresh published them
        # an hour ago, with the orders that had ended by then.
        orders, _ = drought_declarations.with_ended_orders_expired(self.published("drought_declarations"), central_today())
        self.publish("drought_declarations", orders)
        self.date_lists(days_ago=1 / 24, kept=False)
        self.before = {name: self.published(name) for name in self.LISTS}

    def published(self, name):
        return json.loads((self.root / "site" / "data" / f"{name}.json").read_text(encoding="utf-8"))

    def date_lists(self, days_ago, kept):
        """Make the copy's two published lists this many days old. kept: by a refresh that failed, as the manifest says."""
        when = (datetime.now(timezone.utc) - timedelta(days=days_ago)).strftime("%Y-%m-%dT%H:%M:%SZ")
        for name in self.LISTS:
            document = self.published(name)
            document["checked"] = document["metadata"]["retrieved_utc"] = when
            self.publish(name, document)
        manifest = self.published("manifest")
        for entry in manifest["datasets"]:
            if entry["id"] in self.LISTS:
                entry.update(retrieved_utc=when, kept={"reason": last_good.NOT_FINISHED, "last_good_utc": when} if kept else None)
        self.publish("manifest", manifest)

    def publish(self, name, document):
        (self.root / "site" / "data" / f"{name}.json").write_text(json.dumps(document), encoding="utf-8")

    def edit(self, name, text):
        (self.root / "pipeline" / "reference" / f"{name}.json").write_text(text, encoding="utf-8")

    def python(self, *arguments):
        return subprocess.run([sys.executable, *arguments], cwd=self.root, capture_output=True, text=True)

    def check_run(self, kept, new):
        """One run, then the last check. Returns what the run printed."""
        run = self.python("-c", self.RUN, *self.LISTS)
        self.assertEqual(run.returncode, 0, run.stdout + run.stderr)
        self.assertEqual(self.published(kept), self.before[kept])
        self.assertNotEqual(self.published(new)["checked"], self.before[new]["checked"])
        manifest = {d["id"]: d["kept"] for d in self.published("manifest")["datasets"]}
        self.assertEqual((bool(manifest[kept]), manifest[new]), (True, None))
        last_check = self.python("-m", "unittest", "-b", *self.LAST_CHECK)
        self.assertEqual(last_check.returncode, 0, last_check.stderr)
        self.assertIn("skipped=1", last_check.stderr)  # the kept file is not compared with the list
        return run.stdout

    def test_a_list_kept_for_weeks(self):
        """The two tests below are in the last check of every run, so they must pass while a mistake waits for a person."""
        names = ("test_a_typo_in_the_orders", "test_a_new_order_and_a_table_that_is_not_json")
        orders = self.published("drought_declarations")
        orders["declarations"][-1].update(status="in force", expires=(central_today() - timedelta(days=3)).isoformat())  # ended since
        self.publish("drought_declarations", orders)
        for days in (5, 40):
            with self.subTest(days=days):
                self.date_lists(days, kept=True)
                tests = self.python("-m", "unittest", "-b", *(f"pipeline.tests.test_build_all.TestEditedLists.{name}" for name in names))
                self.assertEqual(tests.returncode, 0, tests.stderr)

    def test_a_typo_in_the_orders(self):
        orders, targets = map(self.published, self.LISTS)
        orders["declarations"][-1]["area"] = ["Adair"]
        self.edit("drought_declarations", json.dumps(orders))
        self.edit("navigation_targets", json.dumps({**targets, "note": targets["note"] + " Checked again."}))
        printed = self.check_run(kept="drought_declarations", new="navigation_targets")
        self.assertRegex(printed, r"::warning title=Last good data kept for drought_declarations::.*'Adair'.* not affected\.")
        self.assertTrue(self.published("navigation_targets")["note"].endswith(" Checked again."))

    def test_a_new_order_and_a_table_that_is_not_json(self):
        orders, today = self.published("drought_declarations"), central_today()
        orders["declarations"].append({**orders["declarations"][-1], "id": "EO 99-01", "extends": None, "extended_by": [], "status": "in force",
                                       "signed": today.isoformat(), "verified": today.isoformat(),
                                       "expires": (today + timedelta(days=120)).isoformat()})
        self.edit("drought_declarations", json.dumps({**orders, "as_of": today.isoformat()}))
        self.edit("navigation_targets", "{ not JSON")
        self.check_run(kept="navigation_targets", new="drought_declarations")
        self.assertEqual(self.published("drought_declarations")["declarations"][-1]["id"], "EO 99-01")


class TestDataChanges(unittest.TestCase):
    """A new download time alone is not a change (a made-up repository)."""

    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name)
        self.data = self.root / "site" / "data"
        self.data.mkdir(parents=True)
        for name, value in (("REPO_ROOT", self.root), ("DATA_DIR", self.data)):
            patch = mock.patch.object(data_changes, name, value)
            patch.start()
            self.addCleanup(patch.stop)
        # As a hook, tests run with Git's own settings (GIT_DIR and others), which would send the commit below to this repository.
        ours = mock.patch.dict(os.environ)
        ours.start()
        self.addCleanup(ours.stop)
        for name in [n for n in os.environ if n.startswith("GIT_")]:
            del os.environ[name]
        self.write("gages.json", flow=5, when="2026-12-31T12:00:00Z")
        (self.root / ".gitignore").write_text("site/data/history/\n", encoding="utf-8")
        for command in (["init", "-q"], ["add", "."],
                        ["-c", "user.name=t", "-c", "user.email=t@example.test", "commit", "-q", "-m", "one"]):
            subprocess.run(["git", *command], cwd=self.root, check=True)

    def write(self, name, flow, when):
        (self.data / name).write_text(json.dumps({"metadata": {"retrieved_utc": when}, "data": [{"flow": flow}]}),
                                      encoding="utf-8")

    def answer(self):
        """What main() hands to the job's later steps."""
        output = self.root.parent / f"{self.root.name}-output.txt"
        self.addCleanup(lambda: output.unlink(missing_ok=True))
        with mock.patch.dict(os.environ, {"GITHUB_OUTPUT": str(output)}), mock.patch("builtins.print"):
            output.write_text("", encoding="utf-8")
            data_changes.main()
        return output.read_text(encoding="utf-8")

    def test_nothing_rewritten(self):
        self.assertEqual(self.answer(), "changed=false\n")

    def test_only_the_download_time(self):
        self.write("gages.json", flow=5, when="2026-12-31T16:00:00Z")
        self.assertEqual(self.answer(), "changed=false\n")

    def test_a_number(self):
        self.write("gages.json", flow=6, when="2026-12-31T16:00:00Z")
        self.assertEqual(self.answer(), "changed=true\n")

    def test_a_new_or_removed_file(self):
        self.write("more.json", flow=1, when="2026-12-31T16:00:00Z")
        self.assertEqual(self.answer(), "changed=true\n")
        (self.data / "more.json").unlink()
        (self.data / "gages.json").unlink()
        self.assertEqual(self.answer(), "changed=true\n")

    def test_chart_histories_do_not_count(self):
        (self.data / "history").mkdir()
        (self.data / "history" / "a.json").write_text("{}", encoding="utf-8")
        self.assertEqual(self.answer(), "changed=false\n")


if __name__ == "__main__":
    unittest.main()
