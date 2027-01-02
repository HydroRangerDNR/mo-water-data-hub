"""
Tests for the GitHub Actions setup: the checks run on every push and pull
request, and the website is published only after they pass.

    python3 .github/scripts/test_workflows.py        (from anywhere in the repository)

What it checks:

  checks.yml   has a check-all job that runs scripts/check_all.sh, the same
               run as the pre-push hook, on push and pull request, with
               Python and the pipeline's packages (openpyxl), Node.js and no
               browser (no check opens one), reruns the drawdown sweep
               (CHECK_RUN_SWEEP=1), and restores the chart histories before
               the pipeline tests. The DNR county workbook is never on GitHub
               (MGS_WORKBOOK is never set), so the rules tests check the
               committed reproduction record. pages.yml can call it
               (workflow_call) with the exact commit it is about to publish,
               and with check_data_age after a full refresh. A check-tests
               job runs the tests of the checks and of these workflows (with
               PyYAML and actionlint), and a ui-tests job the browser tests in
               tests/ui/; neither holds back a publish.
  pages.yml    for all three ways it starts (a push to main, a data
               refresh on main that saved new data, by hand) it chooses one
               commit, always from main, runs check-all on it
               and publishes that same commit only if the checks passed;
               when they did not, it says so plainly and publishes nothing.
               Once the site is out, a job names any source that has not
               been refreshed for days (late_sources.py).
               The published site leaves out site/drawdown/tools/,
               site/drawdown/engine/tests/ and the two data files only they
               read, which no page asks for, and never holds a private/
               folder or a workbook.
  refresh.yml  starts a full, a gages and a drought run at their own times,
               knows which is which and tells the pipeline; no waiting run is
               ever cancelled; each starts from the newest commit with that
               commit's chart histories; the data is checked before it is
               saved; a run that changes no data saves nothing; and the
               histories are handed over under the name the checks and the
               publish look for. save_data.sh is run against made-up
               repositories.
  scan.mjs     tests Drawdown (statewide, site and report), the review packet
               and the methods page at 1440 by 900 and at phone width, with
               the agreement accepted.
  keyboard.mjs has its four parts, and GitHub runs them all.
  lychee.toml, check_links.sh
               check every published page and skip the large files only the
               published site has (the background map, py/analysis/,
               data/history/).
  scan_internal_terms.sh
               finds a term in a long commit message too, and no script pipes
               into "grep -q", which can miss a match.
  the words    no document or page calls the refresh nightly, and About says a
               reading is shown with its time only if Streamflow shows it.
  Every GitHub Action stays pinned to the same full commit fingerprint (SHA).

The workflow files are read with PyYAML when it is installed. Without it,
the YAML tests are skipped (saying so) and the plain-text tests, which cover
the same points more loosely, still run. Some tests run the small shell
scripts of the workflows (the commit checks, the step that leaves files out
of the site, the "not published" message) in a scratch folder, to show they
do what they say. Tools that are not installed (git, node, lychee,
actionlint) skip only the tests that need them.

Exit code 0 when every test passes or skips, 1 otherwise.
"""

import datetime
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import textwrap
import unittest
from pathlib import Path

try:
    import yaml  # PyYAML
except ImportError:  # the plain-text tests still run
    yaml = None

try:
    import tomllib  # Python 3.11 and later
except ImportError:
    tomllib = None

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
WORKFLOWS = REPO / ".github" / "workflows"
CHECKS = WORKFLOWS / "checks.yml"
PAGES = WORKFLOWS / "pages.yml"
REFRESH = WORKFLOWS / "refresh.yml"
SAVE_DATA = REPO / ".github" / "scripts" / "save_data.sh"
SCAN = REPO / ".github" / "a11y" / "scan.mjs"
KEYBOARD = REPO / ".github" / "a11y" / "keyboard.mjs"
LYCHEE = REPO / ".github" / "lychee.toml"
CHECK_LINKS = REPO / ".github" / "scripts" / "check_links.sh"
SCAN_TERMS = REPO / ".github" / "scripts" / "scan_internal_terms.sh"
DRAFT_JS = REPO / "site" / "js" / "draft.js"

# Every GitHub Action the workflows use, and the one commit fingerprint (SHA)
# each is pinned to. Changing a pin is a reviewed edit to this list too.
PINNED = {
    "actions/checkout": "3d3c42e5aac5ba805825da76410c181273ba90b1",               # v7.0.1
    "actions/setup-python": "6d4fd22b20465ccc0f7354476588e8df7c9ca0e0",           # v7.1.0
    "actions/setup-node": "8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce",             # v7.2.0
    "actions/upload-artifact": "cf430e030ddbb5b0abf93d22962f4752f3646cd9",        # v7.0.2
    "actions/cache/restore": "55cc8345863c7cc4c66a329aec7e433d2d1c52a9",          # v6.1.0
    "actions/cache/save": "55cc8345863c7cc4c66a329aec7e433d2d1c52a9",             # v6.1.0
    "actions/configure-pages": "45bfe0192ca1faeb007ade9deae92b16b8254a0d",        # v6.0.0
    "actions/upload-pages-artifact": "184611a949513b20f61dfa428290541c8711cfdf",  # v5.0.1
    "actions/deploy-pages": "368f82528645a54fb793d4d04e342629a3f51346",           # v5.0.1
}

# The fingerprint of a commit's data files: the chart histories are saved
# (refresh.yml) and found again (checks.yml, pages.yml) under this name.
HISTORY_HASH = "hashFiles('site/data/**', '!site/data/history/**')"
HISTORY_KEY = "chart-history-data-${{ " + HISTORY_HASH + " }}"

# The refresh's scheduled times (Central time) and the kind of run each starts.
# A time changed in refresh.yml must also change here, and in the two places in
# refresh.yml that tell the kinds apart.
SCHEDULE = {"47 5 * * *": "full", "53 1,9,13,17,21 * * *": "gages", "47 7,9,12 * * 4": "drought"}
KIND = "${{ inputs.kind || " + " || ".join(
    f"(github.event.schedule == '{cron}' && '{kind}')" for cron, kind in SCHEDULE.items() if kind != "full") + " || 'full' }}"
# One at a time, and every waiting run keeps its place.
IN_LINE = {"cancel-in-progress": False, "queue": "max"}

# The jobs checks.yml had before check-all; they must all still be there.
EARLIER_JOBS = ["secret-scan", "internal-terms-scan", "accessibility", "link-check", "sbom",
                "dependency-scan", "analysis-tests"]

# The pages the accessibility scan must test at 1440 by 900 and at phone width, and the pages the
# link check must read.
PLATE8_ADDRESSES = ["drawdown/index.html", "drawdown/index.html#/site?", "drawdown/index.html#/report?",
                    "packet/packet.html", "drawdown/methods.html"]
PUBLISHED_PAGES = ["site/index.html", "site/report.html", "site/drawdown/index.html",
                   "site/drawdown/methods.html", "site/packet/packet.html"]

COMMIT_ID = re.compile(r"^[0-9a-f]{40}$")
NO_YAML = "PyYAML is not installed, so the YAML tests are skipped; the plain-text tests still run."


# ---------------------------------------------------------------- reading the files

def read(path):
    return path.read_text(encoding="utf-8")


def asks_for_left_out_data(text):
    """
    True when a page's file names valleys.geojson or counties.geojson anywhere but in a comment that has its line to
    itself: in quotes, after ${HERE}, in a stylesheet's url(). missouri_counties.geojson is another file, and published.
    """
    name = re.compile(r"(?<![\w-])(?:valleys|counties)\.geojson")
    return any(name.search(line) and not line.lstrip().startswith(("//", "/*", "*")) for line in text.splitlines())


def load_workflow(path):
    """The workflow as Python data. PyYAML reads the key "on" as True (YAML 1.1), so it is put back as "on"."""
    data = yaml.safe_load(read(path))
    if True in data:
        data["on"] = data.pop(True)
    return data


def steps_of(job):
    return job.get("steps") or []


def step_named(job, start):
    """The first step whose name starts with these words."""
    for step in steps_of(job):
        if str(step.get("name", "")).startswith(start):
            return step
    raise AssertionError(f"no step named '{start}...'")


def index_of(job, predicate):
    for number, step in enumerate(steps_of(job)):
        if predicate(step):
            return number
    return -1


def uses_of(step):
    return str(step.get("uses", ""))


def run_block(text, step_name):
    """
    The run: | script of a named step, read as plain text (no YAML reader
    needed): the lines under "run: |" that are indented more than "run:".
    """
    lines = text.splitlines()
    start = next((n for n, line in enumerate(lines) if re.match(rf"^\s*- name: {re.escape(step_name)}", line)), None)
    if start is None:
        raise AssertionError(f"no step named '{step_name}'")
    step_indent = len(lines[start]) - len(lines[start].lstrip())
    for n in range(start + 1, len(lines)):
        line = lines[n]
        indent = len(line) - len(line.lstrip())
        if line.strip() and indent <= step_indent:
            break  # the next step or job
        match = re.match(r"^(\s*)run: \|\s*$", line)
        if match:
            key_indent = len(match.group(1))
            body = []
            for later in lines[n + 1:]:
                later_indent = len(later) - len(later.lstrip())
                if later.strip() and later_indent <= key_indent:
                    break
                body.append(later)
            return textwrap.dedent("\n".join(body)).strip("\n") + "\n"
    raise AssertionError(f"the step '{step_name}' has no 'run: |' script")


def run_script(script, env=None, cwd=None):
    """Runs a workflow script as GitHub does on Linux (bash -e), with scratch files for the GITHUB_* outputs."""
    scratch = tempfile.mkdtemp()
    try:
        output, summary = Path(scratch) / "output.txt", Path(scratch) / "summary.md"
        output.touch()
        summary.touch()
        full_env = dict(os.environ)
        full_env.update({"GITHUB_OUTPUT": str(output), "GITHUB_STEP_SUMMARY": str(summary), "RUNNER_TEMP": scratch})
        full_env.update(env or {})
        file = Path(scratch) / "step.sh"
        file.write_text(script, encoding="utf-8")
        proc = subprocess.run(["bash", "-e", str(file)], cwd=cwd or scratch, env=full_env,
                              capture_output=True, text=True, timeout=60)
        return proc.returncode, proc.stdout + proc.stderr, read(output), read(summary)
    finally:
        shutil.rmtree(scratch, ignore_errors=True)


def all_uses(text):
    """(action, ref, line) for every 'uses:' line of a workflow, local reusable workflows left out."""
    out = []
    for line in text.splitlines():
        match = re.match(r"^\s*(?:-\s+)?uses:\s*([^\s#]+)", line)
        if match and not match.group(1).startswith("./"):
            action, _, ref = match.group(1).partition("@")
            out.append((action, ref, line.strip()))
    return out


# ---------------------------------------------------------------- plain text (always run)

class TestPlainText(unittest.TestCase):
    """The main points, read from the files as text. These run with or without PyYAML."""

    @classmethod
    def setUpClass(cls):
        cls.checks, cls.pages, cls.refresh = read(CHECKS), read(PAGES), read(REFRESH)

    def test_files_exist(self):
        for path in (CHECKS, PAGES, REFRESH, SCAN, LYCHEE, CHECK_LINKS):
            self.assertTrue(path.is_file(), path)

    def test_every_action_is_pinned_to_its_known_commit(self):
        for path in (CHECKS, PAGES, REFRESH):
            used = all_uses(read(path))
            self.assertTrue(used, path.name)
            for action, ref, line in used:
                self.assertIn(action, PINNED, f"{path.name}: {action} is not in the reviewed list of actions: {line}")
                self.assertRegex(ref, COMMIT_ID, f"{path.name}: {action} is not pinned to a full commit id: {line}")
                self.assertEqual(ref, PINNED[action], f"{path.name}: {action} changed its pinned commit: {line}")
                self.assertRegex(line, r"#\s*v\d", f"{path.name}: say which release the pin is: {line}")

    def test_checks_runs_on_push_pull_request_and_when_called(self):
        for trigger in ("  push:", "  pull_request:", "  workflow_call:"):
            self.assertIn(f"\n{trigger}\n", self.checks, trigger)
        self.assertIn("\n  check-all:\n", self.checks)
        self.assertIn("bash scripts/check_all.sh", self.checks)

    def test_check_all_installs_python_and_node_but_no_browser(self):
        self.assertIn("pip install --disable-pip-version-check -r pipeline/requirements.txt", self.checks)
        self.assertIn("openpyxl", read(REPO / "pipeline" / "requirements.txt"))
        check_all = self.checks[self.checks.index("\n  check-all:\n"):self.checks.index("\n  check-tests:\n")]
        self.assertIn("actions/setup-node@", check_all)
        self.assertNotIn("playwright install", check_all, "no check opens a browser; a failed download must not block a publish")
        self.assertNotIn("npm ci", check_all)

    def test_the_sweep_and_the_data_age_setting(self):
        self.assertIn('CHECK_RUN_SWEEP: "1"', self.checks)
        self.assertIn("CHECK_DATA_AGE: ${{ inputs.check_data_age && '1' || '0' }}", self.checks)
        self.assertIn("check_data_age: ${{ needs.choose.outputs.refresh == 'full' }}", self.pages)

    def test_a_refresh_is_never_published_without_its_charts(self):
        # A refresh of any kind, also one of streamflow only. A push or a run by hand may go without.
        self.assertIn("check_charts: ${{ needs.choose.outputs.refresh != '' }}", self.pages)
        self.assertIn("CHECK_CHARTS: ${{ inputs.check_charts && '1' || '0' }}", self.checks)
        self.assertIn('CHECK_CHARTS: "1"', self.refresh)

    def test_the_check_tests_and_browser_tests_run_somewhere(self):
        self.assertIn("python -m unittest discover -s scripts/checks/tests -t . -v", self.checks)
        self.assertIn("python .github/scripts/test_workflows.py", self.checks)
        self.assertIn("bash .github/scripts/install_actionlint.sh", self.checks)
        for test in ("test_agreement.py", "test_survey_handoff.py", "test_packet.py", "test_deeper.py", "test_router.py"):
            self.assertIn(f"tests/ui/{test}", self.checks)

    def test_refresh_adds_no_empty_argument(self):
        self.assertNotIn("build_all $REFRESH_ALL", self.refresh)
        self.assertIn("python -m pipeline.build_all --all", self.refresh)

    def test_history_restored_before_the_checks(self):
        restore = self.checks.index("- name: Get the chart histories made with this commit's data")
        run = self.checks.index("- name: Run every check (scripts/check_all.sh)")
        self.assertLess(restore, run)
        self.assertIn(HISTORY_HASH, self.checks)

    def test_the_workbook_is_never_set_on_github(self):
        for path in (CHECKS, PAGES, REFRESH):
            text = read(path)
            self.assertNotRegex(text, r"(?m)^\s*MGS_WORKBOOK\s*:", f"{path.name} sets MGS_WORKBOOK")
            self.assertNotRegex(text, r"MGS_WORKBOOK=\S", f"{path.name} sets MGS_WORKBOOK")
            self.assertNotIn(".xlsx", re.sub(r"(?m)^\s*#.*$", "", text).replace("'*.xlsx'", ""),
                             f"{path.name} names a workbook file")
        self.assertIn("unset MGS_WORKBOOK", self.checks)

    def test_pages_calls_the_checks_on_the_chosen_commit(self):
        self.assertIn("uses: ./.github/workflows/checks.yml", self.pages)
        self.assertIn("ref: ${{ needs.choose.outputs.commit }}", self.pages)
        self.assertIn("only_check_all: true", self.pages)
        self.assertIn("needs: [choose, checks]", self.pages)
        self.assertIn("CHECKED: ${{ needs.checks.outputs.commit }}", self.pages)

    def test_pages_three_triggers(self):
        self.assertIn("  push:\n    branches: [main]\n", self.pages)
        self.assertIn('workflows: ["Data refresh"]', self.pages)
        self.assertIn("  workflow_dispatch:\n", self.pages)
        self.assertIn("\nname: Data refresh\n", self.refresh)

    def test_pages_leaves_out_tools_tests_and_private_files(self):
        left_out = re.search(r"left_out=\(([^)]+)\)", self.pages)
        self.assertIsNotNone(left_out, "the step lists what it leaves out")
        self.assertEqual(set(left_out[1].split()), {"site/drawdown/tools", "site/drawdown/engine/tests",
                                                    "site/drawdown/data/valleys.geojson", "site/drawdown/data/counties.geojson"})
        prune = self.pages.index("- name: Leave out the developer tools, the tests and anything private")
        upload = self.pages.index("uses: actions/upload-pages-artifact@")
        self.assertLess(prune, upload)

    def test_no_page_asks_for_the_data_files_left_out(self):
        """A script, page or style that asked for one of them would get "not found" on the published site."""
        drawdown = REPO / "site/drawdown"
        for name in ("valleys.geojson", "counties.geojson"):
            self.assertTrue((drawdown / "data" / name).is_file(), f"{name} stays in the repository, for the tools")
        found = [str(path.relative_to(REPO)) for path in sorted((REPO / "site").rglob("*"))
                 if path.suffix in (".js", ".mjs", ".html", ".css") and not path.is_relative_to(drawdown / "tools")
                 and not path.is_relative_to(drawdown / "engine/tests") and asks_for_left_out_data(read(path))]
        self.assertEqual(found, [])

    def test_every_way_of_asking_for_the_data_files_left_out_is_found(self):
        for line in ('open("data/valleys.geojson")', "fetch(`${HERE}valleys.geojson`)", 'fetch(HERE + "counties.geojson")', "a { background: url(../data/counties.geojson); }",
                     '<a href=data/valleys.geojson>', 'fetch("https://example.org/data/valleys.geojson") // the valleys', "  fetch(`${HERE}counties.geojson?v=2`)"):
            self.assertTrue(asks_for_left_out_data("const a = 1;\n" + line), line)
        for line in ('open("data/missouri_counties.geojson")', 'open("data/river-valleys.geojson")', "// counties = counties.geojson, read by the tools", " * valleys: the features of valleys.geojson", "/* made from counties.geojson */"):
            self.assertFalse(asks_for_left_out_data("const a = 1;\n" + line), line)

    def test_the_same_history_name_in_all_three_workflows(self):
        self.assertIn("key=" + HISTORY_KEY, self.checks)
        self.assertIn("key=" + HISTORY_KEY, self.pages)
        self.assertIn("key: " + HISTORY_KEY, self.refresh)

    def test_refresh_still_refreshes_and_saves(self):
        for words in ("python -m pipeline.build_all", "python scripts/checks/pipeline_tests.py",
                      "bash .github/scripts/save_data.sh", "contents: write"):
            self.assertIn(words, self.refresh)
        for words in ("git add site/data", "git pull --quiet --rebase", "git push"):
            self.assertIn(words, read(SAVE_DATA))

    def test_scan_covers_plate8_at_1440_by_900_with_the_agreement(self):
        text = read(SCAN)
        for address in PLATE8_ADDRESSES:
            self.assertIn(address, text)
        self.assertIn("width: 1440, height: 900", text)
        self.assertIn('"wdh-agreement"', text)
        self.assertIn("addInitScript", text)

    def test_links_cover_every_published_page(self):
        text = read(CHECK_LINKS)
        self.assertIn("pages=('site/**/*.html')", text)
        for page in PUBLISHED_PAGES:
            self.assertIn(page, text)
        settings = read(LYCHEE)
        for words in ("site/basemap/missouri", "site/py/analysis/", "site/data/history/",
                      "site/drawdown/tools/", "site/drawdown/engine/tests/"):
            self.assertIn(words, settings)


# ---------------------------------------------------------------- the YAML (with PyYAML)

@unittest.skipIf(yaml is None, NO_YAML)
class TestChecksWorkflow(unittest.TestCase):
    """checks.yml: the check-all job, callable by pages.yml."""

    @classmethod
    def setUpClass(cls):
        cls.wf = load_workflow(CHECKS)
        cls.jobs = cls.wf["jobs"]
        cls.job = cls.jobs["check-all"]

    def test_triggers(self):
        on = self.wf["on"]
        for trigger in ("push", "pull_request", "workflow_call"):
            self.assertIn(trigger, on)
        call = on["workflow_call"]
        self.assertEqual(call["inputs"]["ref"]["type"], "string")
        self.assertEqual(call["inputs"]["ref"]["default"], "")
        self.assertEqual(call["inputs"]["only_check_all"]["type"], "boolean")
        self.assertIs(call["inputs"]["only_check_all"]["default"], False)
        self.assertEqual(call["inputs"]["check_data_age"]["type"], "boolean")
        self.assertIs(call["inputs"]["check_data_age"]["default"], False)
        self.assertFalse(call["secrets"]["INTERNAL_TERMS"]["required"])
        self.assertEqual(call["outputs"]["commit"]["value"], "${{ jobs.check-all.outputs.commit }}")

    def test_check_all_runs_on_every_trigger(self):
        self.assertNotIn("if", self.job, "check-all must run on push, pull request and when called")
        self.assertEqual(self.job["outputs"]["commit"], "${{ steps.commit.outputs.id }}")
        self.assertEqual(self.wf["permissions"], {"contents": "read"})

    def test_the_other_jobs_are_kept_and_skip_when_called_by_pages(self):
        for name in EARLIER_JOBS:
            self.assertIn(name, self.jobs)
        for name, job in self.jobs.items():
            if name != "check-all":
                self.assertEqual(job.get("if"), "${{ !inputs.only_check_all }}", name)

    def test_checkout_takes_the_commit_given(self):
        first = steps_of(self.job)[0]
        self.assertTrue(uses_of(first).startswith("actions/checkout@"))
        self.assertEqual(first["with"]["ref"], "${{ inputs.ref }}")
        commit = steps_of(self.job)[1]
        self.assertEqual(commit["id"], "commit")
        self.assertEqual(commit["env"]["WANTED"], "${{ inputs.ref }}")

    def test_steps_in_order(self):
        job = self.job
        order = [
            index_of(job, lambda s: uses_of(s).startswith("actions/checkout@")),
            index_of(job, lambda s: s.get("id") == "commit"),
            index_of(job, lambda s: uses_of(s).startswith("actions/setup-python@")),
            index_of(job, lambda s: "-r pipeline/requirements.txt" in str(s.get("run", ""))),
            index_of(job, lambda s: uses_of(s).startswith("actions/setup-node@")),
            index_of(job, lambda s: s.get("id") == "history-name"),
            index_of(job, lambda s: uses_of(s).startswith("actions/cache/restore@")),
            index_of(job, lambda s: "bash scripts/check_all.sh" in str(s.get("run", ""))),
        ]
        self.assertNotIn(-1, order, order)
        self.assertEqual(order, sorted(order), "the steps of check-all are out of order")
        for step in steps_of(job):
            self.assertNotIn("playwright", str(step.get("run", "")), "check-all needs no browser")
        self.assertEqual(step_named(job, "Set up Python")["with"]["python-version"], "3.12")

    def test_history_restored_by_exact_name_only(self):
        name = step_named(self.job, "Name the chart histories")
        self.assertEqual(name["run"].strip(), 'echo "key=' + HISTORY_KEY + '" >> "$GITHUB_OUTPUT"')
        restore = next(s for s in steps_of(self.job) if uses_of(s).startswith("actions/cache/restore@"))
        self.assertEqual(restore["id"], "history")
        self.assertEqual(restore["with"]["path"], "site/data/history")
        self.assertEqual(restore["with"]["key"], "${{ steps.history-name.outputs.key }}")
        # Histories made with other data could fail the history tests for no real reason.
        self.assertNotIn("restore-keys", restore["with"])
        warn = step_named(self.job, "Warn if there are no matching chart histories")
        self.assertEqual(warn["if"], "steps.history.outputs.cache-hit != 'true'")
        self.assertIn("::warning", warn["run"])

    def test_the_check_run(self):
        step = step_named(self.job, "Run every check")
        script = step["run"]
        self.assertIn("bash scripts/check_all.sh", script)
        self.assertNotIn("--only", script, "check-all must run every check, as the pre-push hook does")
        self.assertIn("set -o pipefail", script)
        self.assertIn("unset MGS_WORKBOOK", script)
        self.assertEqual(step["env"]["CHECK_LYCHEE"], "0")
        self.assertEqual(step["env"]["CHECK_RUN_SWEEP"], "1")
        self.assertEqual(step["env"]["CHECK_DATA_AGE"], "${{ inputs.check_data_age && '1' || '0' }}")
        self.assertEqual(step["env"]["INTERNAL_TERMS"], "${{ secrets.INTERNAL_TERMS }}")
        summary = step_named(self.job, "Show the results on the Summary page")
        self.assertEqual(summary["if"], "always()")

    def test_no_job_sets_the_workbook_or_limits_the_scan(self):
        for name, job in self.jobs.items():
            for step in steps_of(job):
                env = step.get("env") or {}
                self.assertNotIn("MGS_WORKBOOK", env, name)
                self.assertNotIn("SCAN_PARTS", env, f"{name}: GitHub runs every part of the accessibility scan")
                self.assertNotIn("KEYBOARD_PARTS", env, f"{name}: GitHub runs every part of the keyboard test")
            self.assertNotIn("MGS_WORKBOOK", job.get("env") or {}, name)
        self.assertNotIn("MGS_WORKBOOK", self.wf.get("env") or {})

    def test_check_tests_job(self):
        job = self.jobs["check-tests"]
        runs = [str(s.get("run", "")) for s in steps_of(job)]
        self.assertIn("python -m unittest discover -s scripts/checks/tests -t . -v", runs)
        self.assertIn("python .github/scripts/test_workflows.py", runs)
        install = step_named(job, "Install PyYAML and actionlint")
        self.assertRegex(install["env"]["PYYAML_VERSION"], r"^\d+\.\d+\.\d+$", "PyYAML is fixed to one version")
        self.assertIn('"pyyaml==$PYYAML_VERSION"', install["run"])
        self.assertIn("bash .github/scripts/install_actionlint.sh", install["run"])
        self.assertLess(index_of(job, lambda s: s is install),
                        index_of(job, lambda s: "test_workflows.py" in str(s.get("run", ""))))
        self.assertTrue(any(uses_of(s).startswith("actions/setup-node@") for s in steps_of(job)))

    def test_ui_tests_job(self):
        job = self.jobs["ui-tests"]
        install = step_named(job, "Install Playwright for Python")
        self.assertRegex(install["env"]["PLAYWRIGHT_VERSION"], r"^\d+\.\d+\.\d+$", "Playwright is fixed to one version")
        self.assertIn('"playwright==$PLAYWRIGHT_VERSION"', install["run"])
        self.assertIn("playwright install --with-deps --only-shell chromium", install["run"])
        run = step_named(job, "Run the browser tests")["run"]
        for test in ("test_agreement.py", "test_survey_handoff.py", "test_packet.py", "test_deeper.py", "test_router.py"):
            self.assertIn(f"tests/ui/{test}", run)
        self.assertIn("exit 1", run)

    def test_accessibility_and_link_jobs_still_run_their_scripts(self):
        runs = " ".join(str(s.get("run", "")) for s in steps_of(self.jobs["accessibility"]))
        self.assertIn("node scan.mjs", runs)
        self.assertIn("node keyboard.mjs", runs)
        runs = " ".join(str(s.get("run", "")) for s in steps_of(self.jobs["link-check"]))
        self.assertIn("bash .github/scripts/install_lychee.sh", runs)
        self.assertIn("bash .github/scripts/check_links.sh", runs)


@unittest.skipIf(yaml is None, NO_YAML)
class TestPagesWorkflow(unittest.TestCase):
    """pages.yml: one chosen commit, checked, then published only if the checks passed."""

    @classmethod
    def setUpClass(cls):
        cls.wf = load_workflow(PAGES)
        cls.jobs = cls.wf["jobs"]
        cls.refresh = load_workflow(REFRESH)

    def test_three_triggers(self):
        on = self.wf["on"]
        self.assertEqual(on["push"]["branches"], ["main"])
        self.assertEqual(on["workflow_run"]["workflows"], [self.refresh["name"]])
        self.assertEqual(self.refresh["name"], "Data refresh")
        self.assertEqual(on["workflow_run"]["types"], ["completed"])
        # A refresh run by hand on another branch starts no publish.
        self.assertEqual(on["workflow_run"]["branches"], ["main"])
        self.assertIn("workflow_dispatch", on)

    def test_jobs(self):
        self.assertEqual(set(self.jobs), {"choose", "checks", "deploy", "offline-package", "late-sources",
                                          "not-published"})

    def test_choose_reads_main_once(self):
        job = self.jobs["choose"]
        self.assertIn("github.event.workflow_run.conclusion == 'success'", job["if"])
        self.assertIn("github.event.workflow_run.head_branch == 'main'", job["if"])
        self.assertIn("github.event_name != 'workflow_run'", job["if"])
        self.assertEqual(steps_of(job)[0]["with"]["ref"], "main")
        self.assertEqual(job["outputs"], {"commit": "${{ steps.commit.outputs.id }}",
                                          "publish": "${{ steps.commit.outputs.publish }}",
                                          "refresh": "${{ steps.commit.outputs.refresh }}"})
        note = step_named(job, "Note which commit")
        self.assertEqual(note["env"], {"REFRESH_RUN": "${{ github.event.workflow_run.id }}"})
        self.assertIn("git rev-parse HEAD", note["run"])

    def test_checks_called_on_the_chosen_commit(self):
        job = self.jobs["checks"]
        self.assertEqual(job["uses"], "./.github/workflows/checks.yml")
        self.assertEqual(job["needs"], "choose")
        self.assertEqual(job["with"]["ref"], "${{ needs.choose.outputs.commit }}")
        self.assertIs(job["with"]["only_check_all"], True)
        # Every data-date test counts only after a full refresh, when every source was just checked.
        self.assertEqual(job["with"]["check_data_age"], "${{ needs.choose.outputs.refresh == 'full' }}")
        self.assertEqual(job["secrets"], {"INTERNAL_TERMS": "${{ secrets.INTERNAL_TERMS }}"})
        self.assertEqual(job["permissions"], {"contents": "read"})
        # Skipped only when a refresh changed no data; deploy is then skipped too.
        self.assertEqual(job["if"], "needs.choose.outputs.publish == 'true'")

    def test_deploy_needs_the_checks_and_publishes_the_same_commit(self):
        job = self.jobs["deploy"]
        self.assertEqual(sorted(job["needs"]), ["checks", "choose"])
        # No "if": GitHub then runs deploy only when choose and checks succeeded.
        self.assertNotIn("if", job)
        first = steps_of(job)[0]
        self.assertEqual(first["env"], {"CHOSEN": "${{ needs.choose.outputs.commit }}",
                                        "CHECKED": "${{ needs.checks.outputs.commit }}"})
        checkouts = [s for s in steps_of(job) if uses_of(s).startswith("actions/checkout@")]
        self.assertEqual(len(checkouts), 1)
        self.assertEqual(checkouts[0]["with"]["ref"], "${{ needs.choose.outputs.commit }}")
        commit = step_named(job, "Note which commit is being published")
        self.assertEqual(commit["id"], "commit")
        self.assertEqual(job["outputs"]["commit"], "${{ steps.commit.outputs.id }}")
        self.assertLess(index_of(job, lambda s: s is first), index_of(job, lambda s: s is checkouts[0]))

    def test_deploy_keeps_its_build_steps_in_order(self):
        job = self.jobs["deploy"]
        order = [
            index_of(job, lambda s: s.get("id") == "commit"),
            index_of(job, lambda s: uses_of(s).startswith("actions/configure-pages@")),
            index_of(job, lambda s: s.get("id") == "basemap-cache"),
            index_of(job, lambda s: s.get("id") == "history-name"),
            index_of(job, lambda s: uses_of(s).startswith("actions/cache/restore@") and s["with"]["path"] == "site/data/history"),
            index_of(job, lambda s: "cp analysis/*.py site/py/analysis/" in str(s.get("run", ""))),
            index_of(job, lambda s: "stamp_service_worker.sh" in str(s.get("run", ""))),
            index_of(job, lambda s: str(s.get("name", "")).startswith("Leave out the developer tools")),
            index_of(job, lambda s: uses_of(s).startswith("actions/upload-pages-artifact@")),
            index_of(job, lambda s: s.get("id") == "deployment"),
            index_of(job, lambda s: s.get("id") == "deployment-retry"),
        ]
        self.assertNotIn(-1, order, order)
        self.assertEqual(order, sorted(order), "the deploy steps are out of order")
        upload = next(s for s in steps_of(job) if uses_of(s).startswith("actions/upload-pages-artifact@"))
        self.assertEqual(upload["with"]["path"], "site")

    def test_deploy_history_matches_the_data_else_the_newest(self):
        job = self.jobs["deploy"]
        name = next(s for s in steps_of(job) if s.get("id") == "history-name")
        self.assertEqual(name["run"].strip(), 'echo "key=' + HISTORY_KEY + '" >> "$GITHUB_OUTPUT"')
        restore = next(s for s in steps_of(job)
                       if uses_of(s).startswith("actions/cache/restore@") and s["with"]["path"] == "site/data/history")
        self.assertEqual(restore["with"]["key"], "${{ steps.history-name.outputs.key }}")
        self.assertEqual(restore["with"]["restore-keys"], "chart-history-")

    def test_not_published_says_so(self):
        job = self.jobs["not-published"]
        self.assertEqual(sorted(job["needs"]), ["checks", "choose"])
        self.assertIn("always()", job["if"])
        # Empty when choose did not finish, "false" when there was nothing to publish.
        self.assertIn("needs.choose.outputs.publish == 'true'", job["if"])
        self.assertIn("needs.checks.result != 'success'", job["if"])
        script = steps_of(job)[0]["run"]
        self.assertIn("::error", script)
        self.assertIn("not published", script)
        self.assertIn("exit 1", script)

    def test_offline_package_follows_the_publish(self):
        job = self.jobs["offline-package"]
        self.assertEqual(job["needs"], "deploy")
        self.assertEqual(steps_of(job)[0]["with"]["ref"], "${{ needs.deploy.outputs.commit }}")

    def test_late_sources_are_named_once_the_site_is_out(self):
        job = self.jobs["late-sources"]
        self.assertEqual(sorted(job["needs"]), ["choose", "deploy"])
        # No always(): it runs only after a publish that worked. And once a day, not after every streamflow run.
        self.assertEqual(job["if"], "needs.choose.outputs.refresh == 'full'")
        self.assertEqual(steps_of(job)[0]["with"]["ref"], "${{ needs.deploy.outputs.commit }}")
        self.assertEqual(steps_of(job)[1]["run"], "python3 .github/scripts/late_sources.py site/data/manifest.json")
        for name, other in self.jobs.items():
            self.assertNotIn("late-sources", other.get("needs", []), name)

    def test_permissions(self):
        self.assertEqual(self.wf["permissions"], {"contents": "read"})
        self.assertEqual(self.jobs["deploy"]["permissions"], {"contents": "read", "pages": "write", "id-token": "write"})
        self.assertEqual(self.wf["concurrency"], {"group": "pages", **IN_LINE})


@unittest.skipIf(yaml is None, NO_YAML)
class TestRefreshWorkflow(unittest.TestCase):
    """refresh.yml keeps working and hands the histories over under the shared name."""

    @classmethod
    def setUpClass(cls):
        cls.wf = load_workflow(REFRESH)
        cls.job = cls.wf["jobs"]["refresh"]

    def test_triggers_and_permissions(self):
        self.assertIn("schedule", self.wf["on"])
        self.assertIn("workflow_dispatch", self.wf["on"])
        self.assertEqual(self.job["permissions"], {"contents": "write", "actions": "write"})

    def test_each_time_starts_its_kind_of_run(self):
        schedule = self.wf["on"]["schedule"]
        self.assertEqual([entry["cron"] for entry in schedule], list(SCHEDULE))
        for entry in schedule:
            self.assertEqual(entry["timezone"], "America/Chicago")
        self.assertEqual(self.job["env"]["KIND"], KIND)
        self.assertEqual(self.wf["run-name"], "Data refresh: " + KIND)

    def test_no_run_in_the_hour_daylight_time_skips(self):
        for cron in SCHEDULE:
            self.assertNotIn("2", cron.split()[1].split(","), cron)

    def test_any_kind_can_be_started_by_hand(self):
        kind = self.wf["on"]["workflow_dispatch"]["inputs"]["kind"]
        self.assertEqual((kind["type"], kind["default"]), ("choice", "full"))
        self.assertEqual(sorted(kind["options"]), sorted(SCHEDULE.values()))

    def test_a_waiting_run_is_never_cancelled(self):
        self.assertEqual(self.wf["concurrency"], {"group": "data-refresh", **IN_LINE})

    def test_starts_from_the_newest_commit_with_its_histories(self):
        job = self.job
        checkout = steps_of(job)[0]
        self.assertTrue(uses_of(checkout).startswith("actions/checkout@"))
        # Without ref, a run that waited would start from the commit of the time it was scheduled.
        self.assertEqual(checkout["with"]["ref"], "${{ github.ref }}")
        restore = index_of(job, lambda s: uses_of(s).startswith("actions/cache/restore@") and s["with"]["path"] == "site/data/history")
        build = index_of(job, lambda s: "python -m pipeline.build_all" in str(s.get("run", "")))
        self.assertTrue(0 < restore < build)
        # Histories made with other data would not match the lakes and wells this run leaves alone.
        self.assertEqual(steps_of(job)[restore]["with"], {"path": "site/data/history", "key": HISTORY_KEY})
        self.assertNotIn("if", steps_of(job)[restore])

    def test_histories_saved_after_the_data_checks_and_before_the_commit(self):
        job = self.job
        build = index_of(job, lambda s: "python -m pipeline.build_all" in str(s.get("run", "")))
        changes = index_of(job, lambda s: s.get("id") == "data")
        tests = index_of(job, lambda s: "scripts/checks/pipeline_tests.py" in str(s.get("run", "")))
        save = index_of(job, lambda s: uses_of(s).startswith("actions/cache/save@") and s["with"]["path"] == "site/data/history")
        commit = index_of(job, lambda s: "save_data.sh" in str(s.get("run", "")))
        order = [build, changes, tests, save, commit]
        self.assertNotIn(-1, order)
        self.assertEqual(order, sorted(order))
        self.assertEqual(steps_of(job)[save]["with"]["key"], HISTORY_KEY)
        # Only when data changed, and (no always()) only after every step before passed: a failed
        # run must not hand over histories or save data.
        for step in (tests, save, commit):
            self.assertEqual(steps_of(job)[step]["if"], "steps.data.outputs.changed == 'true'")
        self.assertEqual(steps_of(job)[changes]["run"], "python -m pipeline.data_changes")

    def test_every_date_test_counts_after_a_full_run(self):
        # As in the publish that follows it (pages.yml, check_data_age).
        step = step_named(self.job, "Check the data")
        self.assertEqual(step["run"], "python scripts/checks/pipeline_tests.py")
        self.assertEqual(step["env"], {"CHECK_DATA_AGE": "${{ env.KIND == 'full' && '1' || '0' }}", "CHECK_CHARTS": "1"})

    def test_the_keep_alive_step_cannot_stop_a_publish(self):
        self.assertIs(step_named(self.job, "Keep the schedule switched on")["continue-on-error"], True)


# ---------------------------------------------------------------- the workflow scripts, run

class TestWorkflowScripts(unittest.TestCase):
    """Runs the small shell scripts of the workflows in a scratch folder (read as plain text, no PyYAML needed)."""

    @classmethod
    def setUpClass(cls):
        cls.checks, cls.pages, cls.refresh = read(CHECKS), read(PAGES), read(REFRESH)
        if not shutil.which("bash"):
            raise unittest.SkipTest("bash is not installed here.")

    def fake_site(self, root):
        site = Path(root) / "site"
        for name in ("index.html", "drawdown/index.html", "drawdown/engine/index.js", "drawdown/tools/sweep.mjs",
                     "drawdown/engine/tests/cases.test.js", "drawdown/data/values/county_values.json",
                     "drawdown/data/valleys.geojson", "drawdown/data/counties.geojson", "data/missouri_counties.geojson",
                     "packet/packet.html"):
            path = site / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text("x", encoding="utf-8")
        return site

    def test_prune_leaves_out_tools_and_tests_and_keeps_the_rest(self):
        script = run_block(self.pages, "Leave out the developer tools, the tests and anything private")
        with tempfile.TemporaryDirectory() as root:
            site = self.fake_site(root)
            code, out, _, _ = run_script(script, cwd=root)
            self.assertEqual(code, 0, out)
            self.assertFalse((site / "drawdown/tools").exists())
            self.assertFalse((site / "drawdown/engine/tests").exists())
            self.assertFalse((site / "drawdown/data/valleys.geojson").exists())
            self.assertFalse((site / "drawdown/data/counties.geojson").exists())
            for kept in ("index.html", "drawdown/index.html", "drawdown/engine/index.js",
                         "drawdown/data/values/county_values.json", "data/missouri_counties.geojson", "packet/packet.html"):
                self.assertTrue((site / kept).is_file(), kept)

    def test_prune_stops_the_publish_on_a_private_folder_or_a_workbook(self):
        script = run_block(self.pages, "Leave out the developer tools, the tests and anything private")
        for planted in ("drawdown/private/notes.md", "drawdown/data/County_Workbook.XLSX", "data/old.xls"):
            with self.subTest(planted=planted), tempfile.TemporaryDirectory() as root:
                site = self.fake_site(root)
                (site / planted).parent.mkdir(parents=True, exist_ok=True)
                (site / planted).write_text("x", encoding="utf-8")
                code, out, _, _ = run_script(script, cwd=root)
                self.assertEqual(code, 1, out)
                self.assertIn("::error title=Not published::", out)

    def test_deploy_publishes_only_the_commit_that_passed(self):
        script = run_block(self.pages, "Make sure the checks passed on the commit to publish")
        same = "a" * 40
        self.assertEqual(run_script(script, {"CHOSEN": same, "CHECKED": same})[0], 0)
        for chosen, checked in ((same, "b" * 40), (same, ""), ("", "")):
            code, out, _, _ = run_script(script, {"CHOSEN": chosen, "CHECKED": checked})
            self.assertEqual(code, 1, (chosen, checked))
            self.assertIn("::error title=Not published::", out)

    def test_late_sources_script(self):
        script = f'python3 "{REPO}/.github/scripts/late_sources.py" manifest.json'
        now = datetime.datetime.now(datetime.timezone.utc)

        def run(**days):
            """The script on a manifest of these sources: days since each was refreshed. "slow" is due every 7 days."""
            sources = [{"id": name, "refresh_days": 7 if name == "slow" else 1,
                        "retrieved_utc": (now - datetime.timedelta(days=age)).strftime("%Y-%m-%dT%H:%M:%SZ"),
                        "kept": {"reason": "the refresh did not finish"} if age > 1 else None}
                       for name, age in days.items()]
            with tempfile.TemporaryDirectory() as folder:
                Path(folder, "manifest.json").write_text(json.dumps({"datasets": sources}), encoding="utf-8")
                return run_script(script, cwd=folder)
        code, out, _, summary = run(lakes=0.1, drought=1.9, slow=13.9)
        self.assertEqual((code, summary), (0, ""), out)
        code, out, _, summary = run(lakes=2.1, drought=0.1, slow=14.1)
        self.assertEqual(code, 1, out)
        for text in (out, summary):
            self.assertIn("lakes was last refreshed 2.1 days ago, and is due daily. Its last refresh failed: "
                          "the refresh did not finish.", text)
            self.assertIn("slow was last refreshed 14.1 days ago, and is due every 7 days.", text)
            self.assertNotIn("drought", text)
        self.assertEqual(out.count("::error"), 2)

    def test_not_published_message(self):
        script = run_block(self.pages, "Say why nothing was published")
        code, out, _, summary = run_script(script, {"COMMIT": "c" * 40, "RESULT": "failure", "RUN_URL": "https://example.test/run"})
        self.assertEqual(code, 1)
        self.assertIn("::error title=Site not published::The site was not published.", out)
        self.assertIn("c" * 40, out)
        self.assertIn("## Site not published", summary)

    @unittest.skipUnless(shutil.which("git"), "git is not installed here.")
    def test_choose_publishes_only_what_the_refresh_saved(self):
        script = run_block(self.pages, "Note which commit will be checked and published")
        with tempfile.TemporaryDirectory() as root:
            git = ["git", "-C", root, "-c", "user.name=t", "-c", "user.email=t@example.test"]
            subprocess.run(git + ["init", "-q"], check=True)
            for message in ("data: full refresh\n\nRefresh-Kind: full\nRefresh-Run: 11",
                            "data: gages refresh\n\nRefresh-Kind: gages\nRefresh-Run: 222",
                            "A later change, by a person"):
                subprocess.run(git + ["commit", "-q", "--allow-empty", "-m", message], check=True)
            head = subprocess.run(git + ["rev-parse", "HEAD"], check=True, capture_output=True, text=True).stdout.strip()
            # Run 2 and run 1111 saved nothing; their numbers only look like parts of the others.
            for run, publish, refresh in (("", "true", ""), ("11", "true", "full"), ("222", "true", "gages"),
                                          ("2", "false", ""), ("1111", "false", "")):
                with self.subTest(run=run):
                    code, out, output, _ = run_script(script, {"REFRESH_RUN": run}, cwd=root)
                    self.assertEqual(code, 0, out)
                    self.assertEqual(output, f"id={head}\npublish={publish}\nrefresh={refresh}\n")
                    self.assertEqual("Nothing to publish" in out, publish == "false")

    def python_commands(self, step, **env):
        """What a refresh.yml step asks Python to do, with a stand-in for python that only writes that down."""
        with tempfile.TemporaryDirectory() as folder:
            stand_in, asked = Path(folder) / "python", Path(folder) / "asked.txt"
            stand_in.write_text(f'#!/bin/sh\necho "$*" >> "{asked}"\n', encoding="utf-8")
            stand_in.chmod(0o755)
            code, out, _, _ = run_script(run_block(self.refresh, step),
                                         {"PATH": f"{folder}{os.pathsep}{os.environ['PATH']}", **env})
            self.assertEqual(code, 0, out)
            return read(asked).splitlines()

    def test_each_kind_of_run_asks_for_its_own_downloads(self):
        # Without --run "$KIND", every streamflow and drought run would quietly be a full run.
        for kind, every_source, downloads in (
                ("full", "", "--run full"), ("full", "--all", "--all"),
                ("gages", "", "--run gages"), ("drought", "", "--run drought"),
                # "Every source now" belongs to a full run, and other kinds leave it aside.
                ("gages", "--all", "--run gages")):
            with self.subTest(kind=kind, every_source=every_source):
                env = {"KIND": kind, "REFRESH_ALL": every_source}
                self.assertEqual(self.python_commands("Download and build the data files", **env),
                                 [f"-m pipeline.build_all {downloads}"])

    def summary_of(self, check_all_output):
        """Runs the Summary step on a made-up check_all.sh output."""
        script = run_block(self.checks, "Show the results on the Summary page")
        scratch = tempfile.mkdtemp()
        try:
            (Path(scratch) / "check-all.txt").write_text(check_all_output, encoding="utf-8")
            return run_script(script, {"COMMIT": "d" * 40, "RUNNER_TEMP": scratch})
        finally:
            shutil.rmtree(scratch, ignore_errors=True)

    def test_summary_names_the_failed_checks(self):
        code, out, _, summary = self.summary_of(
            "PASS  links  ok\nFAIL  disclaimers  2 problems\n\n14 checks: 13 PASS, 1 FAIL, 0 SKIP.\nFailed: disclaimers\n")
        self.assertEqual(code, 0, out)
        self.assertIn("::error title=Checks failed::These checks failed: disclaimers.", out)
        self.assertIn("FAIL  disclaimers", summary)
        self.assertIn("d" * 40, summary)

    def test_summary_of_a_clean_run_has_no_error(self):
        code, out, _, summary = self.summary_of("PASS  links  ok\n\n14 checks: 14 PASS, 0 FAIL, 0 SKIP.\n")
        self.assertEqual(code, 0, out)
        self.assertNotIn("::error", out)
        self.assertIn("14 checks: 14 PASS", summary)

    @unittest.skipUnless(shutil.which("git"), "git is not installed here.")
    def test_check_all_checks_exactly_the_commit_it_was_given(self):
        script = run_block(self.checks, "Note which commit is being checked")
        with tempfile.TemporaryDirectory() as root:
            git = ["git", "-C", root, "-c", "user.name=t", "-c", "user.email=t@example.test"]
            subprocess.run(git + ["init", "-q"], check=True)
            subprocess.run(git + ["commit", "-q", "--allow-empty", "-m", "one"], check=True)
            head = subprocess.run(git + ["rev-parse", "HEAD"], check=True, capture_output=True, text=True).stdout.strip()
            code, out, output, _ = run_script(script, {"WANTED": head}, cwd=root)
            self.assertEqual(code, 0, out)
            self.assertIn(f"id={head}", output)
            code, out, output, _ = run_script(script, {"WANTED": ""}, cwd=root)
            self.assertEqual(code, 0, out)
            self.assertIn(f"id={head}", output)
            for wrong in ("f" * 40, "main", head[:12]):
                code, out, output, _ = run_script(script, {"WANTED": wrong}, cwd=root)
                self.assertEqual(code, 1, wrong)
                self.assertNotIn("id=", output)


@unittest.skipUnless(shutil.which("git") and shutil.which("bash"), "git or bash is not installed here.")
class TestSaveData(unittest.TestCase):
    """save_data.sh, run in a clone of a made-up repository while "a person" pushes to it."""

    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        root = Path(scratch.name)
        self.github, self.runner, self.person = root / "github.git", root / "runner", root / "person"
        subprocess.run(["git", "init", "-q", "--bare", "-b", "main", str(self.github)], check=True)
        self.clone(self.person)
        self.write(self.person, "site/data/gages.json", "old gages")
        self.write(self.person, "site/data/lakes.json", "old lakes")
        self.write(self.person, "pipeline/code.py", "old code")
        self.write(self.person, "README.md", "old words")
        self.push("Start")
        # As actions/checkout does: only the newest commit.
        self.clone(self.runner, "--depth=1")
        self.write(self.runner, "site/data/gages.json", "new gages")

    def git(self, folder, *arguments):
        return subprocess.run(["git", "-C", str(folder), "-c", "user.name=t", "-c", "user.email=t@example.test", *arguments],
                              check=True, capture_output=True, text=True).stdout.strip()

    def clone(self, folder, *options):
        subprocess.run(["git", "clone", "-q", *options, f"file://{self.github}", str(folder)], check=True, capture_output=True)

    def write(self, folder, name, text):
        (folder / name).parent.mkdir(parents=True, exist_ok=True)
        (folder / name).write_text(text, encoding="utf-8")

    def push(self, message):
        """The person's commit, pushed to main."""
        self.git(self.person, "add", ".")
        self.git(self.person, "commit", "-q", "-m", message)
        self.git(self.person, "push", "-q", "origin", "HEAD:main")

    def save(self):
        proc = subprocess.run(["bash", str(SAVE_DATA), "gages", "52935336148", "main"], cwd=self.runner,
                              env={**os.environ, "RETRY_SECONDS": "0"}, capture_output=True, text=True, timeout=60)
        return proc.returncode, proc.stdout + proc.stderr

    def on_main(self, name):
        return self.git(self.github, "show", f"main:{name}")

    def test_one_commit_that_names_its_run(self):
        code, out = self.save()
        self.assertEqual(code, 0, out)
        self.assertEqual(self.on_main("site/data/gages.json"), "new gages")
        message = self.git(self.github, "log", "-1", "--format=%B", "main")
        self.assertRegex(message, r"^data: gages refresh \d{4}-\d\d-\d\d \d+:\d\d [AP]M Central\n")
        self.assertTrue(message.endswith("Refresh-Kind: gages\nRefresh-Run: 52935336148"), message)

    def test_goes_on_top_of_a_change_pushed_meanwhile(self):
        self.write(self.person, "README.md", "new words")
        self.push("New words")
        code, out = self.save()
        self.assertEqual(code, 0, out)
        self.assertEqual((self.on_main("README.md"), self.on_main("site/data/gages.json")), ("new words", "new gages"))
        self.assertEqual(self.git(self.github, "rev-list", "--count", "main"), "3")
        self.assertEqual(self.git(self.github, "rev-list", "--count", "--merges", "main"), "0")

    def test_stops_when_data_or_pipeline_changed_meanwhile(self):
        for name in ("site/data/lakes.json", "pipeline/code.py"):
            with self.subTest(name=name):
                self.setUp()
                self.write(self.person, name, "changed by a person")
                self.push("A release")
                code, out = self.save()
                self.assertEqual(code, 1, out)
                self.assertIn("::error title=Data not saved::", out)
                self.assertEqual(self.on_main("site/data/gages.json"), "old gages")

    def test_tries_again_when_a_push_is_refused(self):
        # The first push is refused, as when a person pushes in the same second.
        hook = self.github / "hooks" / "pre-receive"
        hook.write_text('#!/bin/sh\n[ -e refused-once ] && exit 0\ntouch refused-once\nexit 1\n', encoding="utf-8")
        hook.chmod(0o755)
        code, out = self.save()
        self.assertEqual(code, 0, out)
        self.assertIn("try 1 of 3", out)
        self.assertEqual(self.on_main("site/data/gages.json"), "new gages")
        self.assertEqual(self.git(self.github, "rev-list", "--count", "main"), "2")


# ---------------------------------------------------------------- scan, links and pins

class TestScanAndLinkSettings(unittest.TestCase):
    """The accessibility scan and the link check cover the new pages."""

    def test_scan_reads_the_agreement_version_the_site_uses(self):
        scan, draft = read(SCAN), read(DRAFT_JS)
        pattern = re.search(r"text\.match\(/(.+?)/\);", scan)
        self.assertIsNotNone(pattern, "scan.mjs no longer reads AGREEMENT_VERSION from draft.js")
        self.assertIn('join(SITE_DIR, "js", "draft.js")', scan)
        found = re.search(pattern.group(1), draft)
        self.assertIsNotNone(found, "the pattern in scan.mjs does not find AGREEMENT_VERSION in site/js/draft.js")
        self.assertTrue(found.group(1))

    def test_scan_tests_drawdown_pages_at_1440_by_900_and_on_a_phone(self):
        scan = read(SCAN)
        block = scan[scan.index("const PLATE8_PAGES = ["):]
        block = block[:block.index("\n];\n")]
        for address in PLATE8_ADDRESSES:
            self.assertIn(address, block)
        self.assertIn('const VERNON_CASE = "lat=38.0191&lon=-94.2937&depth=1050&rate=1000000&days=180";', scan)
        self.assertIn("for (const size of PLATE8_SIZES) results.push(await scanPage(browser, entry.page, size, entry));", scan)
        self.assertRegex(scan, r'const PLATE8_SIZES = \[WIDE_SCREEN, SCREEN_SIZES\.find\([^\]]*"phone"\)\]')
        self.assertRegex(scan, r"const WIDE_SCREEN = \{[^}]*viewport: \{ width: 1440, height: 900 \}")
        self.assertIn("receiptRun: SAMPLE_RUN", block)
        self.assertIn("scanAgreementBox(browser)", scan)

    def test_keyboard_test_has_its_parts(self):
        text = read(KEYBOARD)
        block = text[text.index("const PARTS = {"):]
        block = block[:block.index("\n};\n")]
        self.assertEqual(re.findall(r"^  (\w+):", block, re.M), ["survey", "details", "drawdown", "cards"])

    def test_scan_skips_the_pages_that_are_not_published(self):
        scan = read(SCAN)
        line = next(l for l in scan.splitlines() if l.startswith("const NOT_PUBLISHED = "))
        for folder in ('"vendor"', '"drawdown/tools"', '"drawdown/engine/tests"'):
            self.assertIn(folder, line)

    @unittest.skipUnless(shutil.which("node"), "Node.js is not installed here.")
    def test_scan_and_keyboard_test_are_valid_javascript(self):
        for script in (SCAN, KEYBOARD):
            proc = subprocess.run(["node", "--check", str(script)], capture_output=True, text=True, timeout=60)
            self.assertEqual(proc.returncode, 0, proc.stderr)

    @unittest.skipIf(tomllib is None, "tomllib needs Python 3.11 or later.")
    def test_lychee_skips_local_only_files_and_nothing_else(self):
        settings = tomllib.loads(read(LYCHEE))
        patterns = [re.compile(p) for p in settings["exclude"]]
        base = "file:///home/runner/work/mo-water-data-hub/mo-water-data-hub/site/"
        skipped = ["basemap/missouri.pmtiles", "py/analysis/point_query.py", "data/history/lakes/x.json",
                   "index.html#/lakes", "drawdown/index.html#/site?lat=38.0191"]
        checked = ["data/manifest.json", "drawdown/index.html", "drawdown/methods.html", "packet/packet.html",
                   "drawdown/basemap/basemap.js", "index.html#main", "drawdown/data/values/county_values.json"]
        for path in skipped:
            self.assertTrue(any(p.search(base + path) for p in patterns), f"{path} should be skipped")
        for path in checked:
            self.assertFalse(any(p.search(base + path) for p in patterns), f"{path} should be checked")
        self.assertIn("429", settings["accept"])
        self.assertIs(settings["exclude_all_private"], True)

    @unittest.skipIf(tomllib is None, "tomllib needs Python 3.11 or later.")
    def test_lychee_reads_every_published_page(self):
        settings = tomllib.loads(read(LYCHEE))
        patterns = [re.compile(p) for p in settings["exclude_path"]]
        for page in PUBLISHED_PAGES:
            self.assertFalse(any(p.search(page) for p in patterns), f"{page} must be checked")
        for page in ("site/vendor/leaflet/a.html", "site/drawdown/tools/report.html",
                     "site/drawdown/engine/tests/page.html", "site/drawdown/vendor/three/x.html"):
            self.assertTrue(any(p.search(page) for p in patterns), f"{page} is not published")

    def test_check_links_script_is_valid_bash(self):
        if not shutil.which("bash"):
            self.skipTest("bash is not installed here.")
        proc = subprocess.run(["bash", "-n", str(CHECK_LINKS)], capture_output=True, text=True)
        self.assertEqual(proc.returncode, 0, proc.stderr)

    @unittest.skipUnless(shutil.which("lychee"), "lychee is not installed here.")
    def test_lychee_lists_the_published_pages(self):
        proc = subprocess.run(["lychee", "--config", str(LYCHEE), "--dump-inputs", "site/**/*.html"],
                              cwd=REPO, capture_output=True, text=True, timeout=120)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        listed = {line.strip().replace(str(REPO) + "/", "") for line in proc.stdout.splitlines() if line.strip()}
        for page in PUBLISHED_PAGES:
            self.assertIn(page, listed)
        self.assertFalse([p for p in listed if "/tools/" in p or "/tests/" in p or "/vendor/" in p], listed)


class TestScriptsThatSearch(unittest.TestCase):
    """
    "grep -q" stops reading at its first match. If a command is still writing
    to it through a pipe, that command fails, and under "set -o pipefail" the
    match then counts as no match (shellcheck 0.12 and later: SC2337).
    """

    def test_no_script_pipes_into_grep_q(self):
        piped = re.compile(r"\|\s*grep\s+(?:-\S+\s+)*-\w*q")
        for path in (*WORKFLOWS.glob("*.yml"), *(REPO / ".github" / "scripts").glob("*.sh"), *(REPO / "scripts").glob("*.sh")):
            for number, line in enumerate(read(path).splitlines(), start=1):
                self.assertNotRegex(line, piped, f"{path.name} line {number}: give grep the text with <<< instead")

    @unittest.skipUnless(shutil.which("git") and shutil.which("bash"), "git or bash is not installed here.")
    def test_a_term_in_a_long_commit_message_is_found(self):
        with tempfile.TemporaryDirectory() as root:
            git = ["git", "-C", root, "-c", "user.name=t", "-c", "user.email=t@example.test"]
            subprocess.run(git + ["init", "-q"], check=True)
            subprocess.run(git + ["commit", "-q", "--allow-empty", "-F", "-"], check=True, text=True,
                           input="A zebrafish line\n\n" + "An ordinary line.\n" * 200_000)
            for term, code, words in (("zebrafish", 1, "Found in the message of commit"), ("walrus", 0, "Clean")):
                proc = subprocess.run(["bash", str(SCAN_TERMS)], cwd=root, env={**os.environ, "INTERNAL_TERMS": term},
                                      capture_output=True, text=True, timeout=60)
                self.assertEqual(proc.returncode, code, term + "\n" + proc.stdout + proc.stderr)
                self.assertIn(words, proc.stdout)


# ---------------------------------------------------------------- what the documents and pages say

class TestWordsAboutTheRefresh(unittest.TestCase):
    """The refresh runs every morning and about every 4 hours, so nothing a reader sees may call it nightly."""

    DOCUMENTS = ("*.md", "docs/**/*.md", "analysis/*.md", "pipeline/**/*.md", "offline/*.md", "offline/*.txt",
                 "site/*.html", "site/data/**/*.md", "site/drawdown/**/*.md")
    NIGHTLY = re.compile(r"\bnightly\b|\b(?:each|every) night\b", re.IGNORECASE)

    @staticmethod
    def without_comments(script):
        """A page script without its comments, which no visitor sees."""
        return re.sub(r"/\*.*?\*/|^\s*//[^\n]*", "", script, flags=re.DOTALL | re.MULTILINE)

    def test_nothing_calls_the_refresh_nightly(self):
        texts = {path: read(path) for pattern in self.DOCUMENTS for path in REPO.glob(pattern)}
        self.assertIn(REPO / "DESIGN.md", texts)
        texts.update({path: self.without_comments(read(path)) for path in (REPO / "site" / "js").rglob("*.js")})
        for path, text in texts.items():
            found = self.NIGHTLY.search(text)
            self.assertIsNone(found, f"{path.relative_to(REPO)} says \"{found and text[max(found.start() - 60, 0):found.end() + 20]}\"")

    def test_about_promises_a_time_only_if_streamflow_shows_one(self):
        views = REPO / "site" / "js" / "views"
        about = " ".join(read(views / "about.js").split())
        self.assertIn("<strong>Streamflow</strong> is downloaded again about every 4 hours.", about)
        if "latest_time" not in read(views / "streamflow.js"):
            self.assertNotRegex(about, r"shown with (?:its|the) time", "Streamflow shows no reading's time (latest_time)")


class TestToolsAndPins(unittest.TestCase):
    """The pins are the ones in the last commit, check_all lists its checks, and actionlint agrees (when installed)."""

    @unittest.skipUnless(shutil.which("git"), "git is not installed here.")
    def test_pins_are_the_ones_already_committed(self):
        for path in (CHECKS, PAGES, REFRESH):
            relative = path.relative_to(REPO).as_posix()
            proc = subprocess.run(["git", "-C", str(REPO), "show", f"HEAD:{relative}"], capture_output=True, text=True)
            if proc.returncode != 0:
                continue  # not committed yet: the PINNED list still applies
            before = {action: ref for action, ref, _ in all_uses(proc.stdout)}
            for action, ref, line in all_uses(read(path)):
                if action in before:
                    self.assertEqual(ref, before[action], f"{relative}: {action} changed its pin: {line}")

    @unittest.skipUnless(shutil.which("bash"), "bash is not installed here.")
    def test_check_all_lists_its_checks(self):
        proc = subprocess.run(["bash", "scripts/check_all.sh", "--list"], cwd=REPO, capture_output=True, text=True, timeout=60)
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        names = [line.split()[0] for line in proc.stdout.splitlines() if line.strip()]
        self.assertGreaterEqual(len(names), 14, names)
        for name in ("pipeline-tests", "engine-tests", "packet-tests", "rules-tests", "golden-cases", "disclaimers", "agreement",
                     "no-em-dash", "file-size", "offline-exclusions", "links"):
            self.assertIn(name, names)

    @unittest.skipUnless(shutil.which("actionlint"), "actionlint is not installed here.")
    def test_actionlint(self):
        proc = subprocess.run(["actionlint", str(CHECKS), str(PAGES), str(REFRESH)],
                              cwd=REPO, capture_output=True, text=True, timeout=120)
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)


def main():
    print(f"Workflow tests in {REPO}", flush=True)
    print("Reading the YAML with PyYAML." if yaml else NO_YAML, flush=True)
    suite = unittest.defaultTestLoader.loadTestsFromModule(sys.modules[__name__])
    result = unittest.TextTestRunner(verbosity=2).run(suite)
    sys.exit(0 if result.wasSuccessful() else 1)


if __name__ == "__main__":
    main()
