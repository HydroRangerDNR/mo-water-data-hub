"""Small shared checks used by every source's test file."""

import json
import subprocess
import unittest
from datetime import datetime, timezone
from pathlib import Path

from pipeline.common import DATA_DIR, REPO_ROOT
from pipeline.source_tools import to_central_date


def load(filename):
    """Open a data file from site/data/."""
    with open(DATA_DIR / filename, encoding="utf-8") as f:
        return json.load(f)


def download_time(document):
    """When the file was downloaded, from its own metadata."""
    downloaded = datetime.strptime(document["metadata"]["retrieved_utc"], "%Y-%m-%dT%H:%M:%SZ")
    return downloaded.replace(tzinfo=timezone.utc)


def download_day(document):
    """
    The day the file was downloaded, in Missouri. A test of how old a file's
    newest value is counts from this day, not from today: a streamflow run
    leaves the other files as they were, so a value that was new enough for
    the 5:47 AM run must not fail the evening runs because the date changed.
    Whether the file itself was refreshed lately is age_days's question.
    """
    return to_central_date(download_time(document))


def age_days(document):
    """Days since the file was downloaded."""
    return (datetime.now(timezone.utc) - download_time(document)).total_seconds() / 86400


def sample(filename):
    """Open a small saved input from pipeline/tests/samples/."""
    with open(Path(__file__).parent / "samples" / filename, encoding="utf-8") as f:
        return json.load(f)


def skip_if_kept(test, document):
    """
    Skip this test, saying so, if the last refresh of this file's source failed
    and the file was kept (pipeline/last_good.py). A hand-kept list with a
    mistake in it is then not what the site has, and the other sources must
    still be saved. New files from a run that is still going are never skipped.
    """
    downloaded = document["metadata"]["retrieved_utc"]
    for source in load("manifest.json")["datasets"]:
        if source["name"] == document["metadata"]["source"] and source.get("kept") and source["retrieved_utc"] == downloaded:
            test.skipTest(f"the last good file was kept ({source['kept']['reason']}). Correct the list in pipeline/reference/, "
                          f"then run: python -m pipeline.build_all {source['id']}")


def file_problems(*test_classes):
    """
    The tests in these classes that do not pass, as a list of lines. For tests
    that build a night's files in a folder of their own (see TestWholeRun in
    test_lakes.py) and then ask whether the nightly job would accept them.
    """
    suite = unittest.TestSuite(map(unittest.defaultTestLoader.loadTestsFromTestCase, test_classes))
    result = unittest.TestResult()
    suite.run(result)
    # Of each traceback, the line that names the error.
    return [f"{test}: " + next(line for line in error.splitlines() if "Error" in line)
            for test, error in result.failures + result.errors]


# ---- Has a whole column gone blank? ----------------------------------------------

# A column may lose this many percentage points of its filled records since the
# last committed file, and no more than half of them.
MOST_POINTS_LOST = 0.20
MOST_SHARE_LOST = 0.5


def check_no_column_went_blank(test, filename, own_minimum=None):
    """
    Fail the test if a column of a data file is much emptier than in the last
    committed copy: one part of a source (say, every dam's hazard class) can
    fail while all its records still arrive. Skips, saying so, when there is
    no earlier copy. In a code change the file is the committed one, so this
    has an effect only right after a refresh.

    own_minimum: {column: share of records} for columns that empty and fill
    by themselves, such as flows lost to ice. They need this share instead.
    """
    earlier = last_committed(filename)
    if earlier is None:
        test.skipTest(f"no earlier {filename} in git to compare with")
    problems = emptier_columns(records_of(load(filename)), records_of(earlier), own_minimum or {})
    test.assertEqual(problems, [], filename)


def last_committed(filename):
    """The last committed copy of a file in site/data/, or None if there is none (or no git)."""
    path = (DATA_DIR / filename).relative_to(REPO_ROOT).as_posix()
    try:
        answer = subprocess.run(["git", "show", f"HEAD:{path}"], cwd=REPO_ROOT, capture_output=True, check=True)
        return json.loads(answer.stdout)
    except (OSError, subprocess.CalledProcessError, ValueError):
        return None


def records_of(document):
    """The records of a data file as a list of dictionaries, whichever of our layouts it has."""
    if "features" in document:
        return [feature["properties"] for feature in document["features"]]
    records = document["data"] if "data" in document else document["gages"]
    return list(records.values()) if isinstance(records, dict) else records


def emptier_columns(records, earlier, own_minimum):
    """
    One line for each column that lost too much. Columns in only one of the
    two files are left to the tests of the contract's fields.
    """
    def filled(rows, column):
        """The share of rows with something in this column. 0 and false count as filled."""
        return sum(row.get(column) not in (None, "", []) for row in rows) / len(rows) if rows else 0.0

    problems = []
    for column in sorted(set().union(*records) & set().union(*earlier)):
        now, before = filled(records, column), filled(earlier, column)
        needed = own_minimum.get(column, max(before - MOST_POINTS_LOST, before * MOST_SHARE_LOST))
        # A hair of slack, so a loss of exactly 20 points passes.
        if now < needed - 1e-9:
            problems.append(f"{column}: {now:.0%} of records filled, {before:.0%} in the last committed file")
    return problems


# Words that must never appear as a field name in published well or
# facility data (owner names, addresses, contacts).
FORBIDDEN_FIELD_WORDS = ("owner", "addr", "street", "zip", "phone", "email", "contact",
                         "driller", "business", "first", "last", "fn", "ln")
