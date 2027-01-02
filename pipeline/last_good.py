"""
Refresh one source, or keep its last good files.

One source that does not answer, or one bad record, must not cost the other
sources their new data. build_all.py hands the sources here one at a time, and
this
  1. copies site/data/ aside,
  2. runs the source's build(), for SOURCE_MINUTES at most while others wait
     behind it (less when little of the run's own time is left), and
  3. runs every test of what it wrote.
If either step fails, site/data/ is put back exactly as it was, so the source
keeps its last good files (chart histories too), and a file that failed its
tests is never published. The run goes on with the next source.

A source is tested before the next one starts, because later sources read the
files of earlier ones.
"""

import contextlib
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import textwrap
import traceback
from pathlib import Path

from pipeline import common

# The longest a source may take while others wait behind it. The whole run has a limit too (RUN_MINUTES in build_all.py).
SOURCE_MINUTES = 20

# Why a source's old files were kept. site/data/manifest.json gives these words.
NOT_FINISHED = "the refresh did not finish"
NOT_PASSED = "the new files did not pass their tests"
NO_TIME_LEFT = "the run's time was used up"

# A source is tested by pipeline/tests/test_<its name>.py, and by these tests of other files, because they read what it
# writes. Without them a bad file would pass here and then fail the last check of all the files, and nothing would be
# saved. Single tests, where the rest of that file judges another source. Tests of a source that changes daily are left
# out: it is made again from the new file later in the same run. test_build_all.py checks that the list is complete.
MORE_TESTS = {
    "census_counties": ["test_counties_detailed.TestCountiesDetailed.test_fields_match_display_layer",
                        "test_counties_detailed.TestCountiesDetailed.test_size_and_detail",
                        "test_drought_declarations.TestChecker",
                        "test_drought_declarations.TestEndedOrder",
                        "test_drought_declarations.TestPublishedFile.test_passes_every_check",
                        "test_lakes.TestWholeRun",
                        "test_missouri_outline.TestInMissouriRule"],
    "missouri_outline": ["test_lakes.TestWholeRun",
                         "test_missouri_line.TestMissouriLine.test_agrees_with_display_outline",
                         "test_missouri_line.TestMissouriLine.test_size_and_detail",
                         "test_rivers.TestRivers.test_inside_the_area"],
    "missouri_line": ["test_counties_detailed.TestCountiesDetailed.test_outer_edges_follow_state_line"],
    "watersheds": ["test_lakes.TestWholeRun"],
    "dams": ["test_gage_low_flow.TestRegulatedRivers.test_dam_years_match_the_inventory",
             "test_gage_low_flow.TestRegulatedRivers.test_dams_are_large_enough_for_the_survey_to_see"],
    "streamgages": ["test_data_dates",
                    "test_gage_low_flow.TestRegulatedRivers.test_every_missouri_river_gage_counts_as_regulated"],
    "obs_wells": ["test_data_dates"],
    "corps_reservoirs": ["test_data_dates"],
    "lakes": ["test_data_dates", "test_upper_missouri"],
    "drought": ["test_data_dates"],
}


class TookTooLong(BaseException):
    """Not an Exception, so a source's own "try again" code does not catch it."""


@contextlib.contextmanager
def time_limit(minutes):
    """Stop what runs inside after this many minutes. (Windows has no such alarm, so there is no limit there.)"""
    if not hasattr(signal, "SIGALRM"):
        yield
        return

    def stop(*_):
        raise TookTooLong(f"stopped after {minutes:.3g} minutes")

    earlier = signal.signal(signal.SIGALRM, stop)
    signal.setitimer(signal.ITIMER_REAL, minutes * 60)
    try:
        yield
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
        signal.signal(signal.SIGALRM, earlier)


def minutes_for_next(minutes_left, waiting):
    """
    How long the next source may take, when this many others wait behind it:
    all the time left but a minute for each of those, or half of it if that is
    more. So two sources that hang cannot use up the time of the quick ones
    after them. The last one may use all that is left: the low flows run last,
    and with no published file they need more than SOURCE_MINUTES.
    """
    if not waiting:
        return minutes_left
    return min(SOURCE_MINUTES, max(minutes_left / 2, minutes_left - waiting))


def short_name(source):
    """The source's file name without ".py", such as "streamgages"."""
    return source.__name__.split(".")[-1]


def test_files(source):
    """The tests that judge this source's files, as unittest names them."""
    name = short_name(source)
    return [f"pipeline.tests.{test}" for test in [f"test_{name}", *MORE_TESTS.get(name, [])]]


def failed_test(source):
    """
    Run the source's tests in a Python of their own. Returns None if they
    pass. Else it prints all they said and returns the first failure.
    """
    tests = subprocess.run([sys.executable, "-m", "unittest", "-b", *test_files(source)], cwd=common.REPO_ROOT,
                           capture_output=True, text=True, encoding="utf-8", errors="replace")
    if tests.returncode == 0:
        return None
    output = tests.stdout + tests.stderr
    # The bar keeps GitHub from reading a made-up "::warning" in a test's output as a real one.
    print("\n".join(f"  | {line}" for line in output.splitlines()))
    return first_failure(output)


def first_failure(output):
    """The first failed test in unittest's output and its error, such as "test_dam_years: 1970 != 1969 : Stockton Dam"."""
    test = re.search(r"^(?:FAIL|ERROR): (\w+)", output, re.M)
    error = test and re.search(r"^[\w.]*(?:Error|Exception)\b.*", output[test.end():], re.M)
    return f"{test[1]}: {error[0].removeprefix('AssertionError: ')}" if error else "the log says why"


def one_line(text):
    """
    An error as one line, short enough for a warning. A web address is cut to
    its host, because some are 300 characters long and the reason comes after
    them. The last mark is dropped, because a sentence follows it.
    """
    text = re.sub(r"https?://([^/\s:?]+)\S*?(?=[.,:;)]*(\s|$))", r"\1", text)
    return textwrap.shorten(text, 300, placeholder=" (the log has the rest)").rstrip(" .:;")


def refresh_or_keep(source, minutes_left=SOURCE_MINUTES, waiting=0):
    """
    Refresh one source. Returns None, or why its last good files were kept
    instead. minutes_left: of the whole run. waiting: how many sources come after it.
    """
    if minutes_left <= 0:
        return keep(source, NO_TIME_LEFT)
    data = common.DATA_DIR
    with tempfile.TemporaryDirectory() as scratch:
        before = Path(scratch) / "data"
        shutil.copytree(data, before)
        reason = None
        try:
            with time_limit(minutes_for_next(minutes_left, waiting)):
                source.build()
            problem = failed_test(source)
            if problem:
                reason = NOT_PASSED
        except (Exception, TookTooLong) as error:
            traceback.print_exc(file=sys.stdout)
            reason, problem = NOT_FINISHED, str(error)
        if reason:
            shutil.rmtree(data)
            shutil.copytree(before, data)
            return keep(source, reason, problem)
        return None


def keep(source, reason, problem=""):
    """Say in a warning that this source's last good files stay in use, and why. Returns the reason."""
    print(f"::warning title=Last good data kept for {short_name(source)}::{one_line(f'{reason}: {problem}')}. "
          "The other sources are not affected.")
    return reason
