"""browser-tests: a planted failing browser test fails the check; so do one that crashes, hangs or checks nothing."""

import os
import re
import subprocess
import sys
import textwrap
import time
import unittest
from pathlib import Path

from . import helpers

# A browser test in the style of tests/ui/: one line per thing checked, exit code 1 when any failed.
STYLE = """\
import sys
from playwright.sync_api import sync_playwright
RESULTS = []
def check(name, ok, detail=""):
    RESULTS.append(ok)
    print(("PASS " if ok else "FAIL ") + name + ("" if ok or not detail else "\\n    " + detail))
with sync_playwright() as p:
    browser = p.chromium.launch()
{steps}
    browser.close()
print(f"{{sum(RESULTS)}} of {{len(RESULTS)}} checks passed.")
sys.exit(0 if all(RESULTS) else 1)
"""
FINE = STYLE.format(steps='    check("the map is on the page", True)\n    check("the title is right", True)')
PLANTED = STYLE.format(steps='    check("the map is on the page", True)\n'
                             '    check("the clicked lake is in the first screen", False, "its details start at y = 1188")')

# A stand-in for Playwright, so these tests need no browser and can say how it behaves. FAKE_BROWSER: "ok"; "none"
# (not installed); "no-chromium"; "never" starts; "once" (does not start the first time a test file asks).
FAKE_PLAYWRIGHT = '''\
import os, sys
from pathlib import Path
MODE = os.environ.get("FAKE_BROWSER", "ok")
if MODE == "none":
    raise ModuleNotFoundError("No module named 'playwright'", name="playwright")
class Error(Exception):
    pass
Error.__module__ = "playwright._impl._errors"
class Chromium:
    def launch(self, **options):
        asked_by_a_test = Path(sys.argv[0]).name.startswith("test_")
        mark = Path(__file__).with_name("tried.txt")
        if MODE == "no-chromium":
            raise Error("BrowserType.launch: Executable doesn't exist at /nowhere/chrome")
        if asked_by_a_test and (MODE == "never" or (MODE == "once" and not mark.exists())):
            with mark.open("a") as out:
                out.write("tried\\n")
            raise Error("BrowserType.launch: Target page, context or browser has been closed")
        if MODE == "dead":
            raise Error("BrowserType.launch: Target page, context or browser has been closed")
        return self
    def close(self):
        pass
class Playwright:
    chromium = Chromium()
class sync_playwright:
    def __enter__(self):
        return Playwright()
    def __exit__(self, *error):
        return False
'''


class BrowserTests(helpers.CheckCase):
    """The real check, with a stand-in for Playwright."""

    def setUp(self):
        super().setUp()
        self.write("fake/playwright/__init__.py", "")
        self.write("fake/playwright/sync_api.py", FAKE_PLAYWRIGHT)
        self.write("tests/ui/test_fine.py", FINE)

    def env(self, **changes):
        return super().env(**{"PYTHONPATH": str(self.root / "fake"), "BROWSER_TESTS_AT_ONCE": None, **changes})

    def times_tried(self):
        mark = self.root / "fake/playwright/tried.txt"
        return len(mark.read_text().split()) if mark.exists() else 0

    def test_every_file_found_and_counted(self):
        self.write("tests/ui/test_v12_new.py", FINE)
        self.write("tests/ui/helper.py", "raise SystemExit('not a test file, so it must not be run')\n")
        output = self.assertAnswer("browser-tests", "PASS", contains=["2 files in tests/ui/", "checked 4 things"])
        for name in ("test_fine.py", "test_v12_new.py"):
            self.assertRegex(output, rf"(?m)^PASS tests/ui/{name}: 2 checks passed \(\d+s\)$")

    def test_planted_failure(self):
        self.write("tests/ui/test_planted.py", PLANTED)
        output = self.assertAnswer("browser-tests", "FAIL", contains=[
            "tests/ui/test_planted.py: the clicked lake is in the first screen: its details start at y = 1188"])
        self.assertRegex(output, r"(?m)^FAIL tests/ui/test_planted\.py: 1 of 2 checks failed")
        self.assertRegex(output, r"(?m)^PASS tests/ui/test_fine\.py: 2 checks passed", "the other files still run")

    def test_a_failed_check_is_never_retried(self):
        self.write("tests/ui/test_planted.py", "open('runs.txt', 'a').write('run ')\n" + PLANTED)
        output = self.assertAnswer("browser-tests", "FAIL")
        self.assertEqual(self.read("runs.txt").split(), ["run"])
        self.assertNotIn("once more", output)

    def test_a_fail_line_counts_even_when_the_file_ends_well(self):
        self.write("tests/ui/test_planted.py", PLANTED.replace("sys.exit(0 if all(RESULTS) else 1)", ""))
        self.assertAnswer("browser-tests", "FAIL", contains=["1 of 2 checks failed"])

    def test_a_crash_after_the_browser_opened(self):
        self.write("tests/ui/test_planted.py", "open('runs.txt', 'a').write('run ')\n" +
                   STYLE.format(steps='    check("the page opens", True)\n    raise ValueError("a planted crash")'))
        self.assertAnswer("browser-tests", "FAIL", contains=["ended with an error (exit code 1): ValueError: a planted crash"])
        self.assertEqual(self.read("runs.txt").split(), ["run"], "a crash is not a browser that would not start")

    def test_a_file_that_checks_nothing(self):
        self.write("tests/ui/test_planted.py", "print('all good')\n")
        self.assertAnswer("browser-tests", "FAIL", contains=["printed no PASS line"])

    def test_a_file_past_its_time_limit_is_stopped(self):
        self.write("tests/ui/test_planted.py", textwrap.dedent("""\
            import subprocess, sys, time
            print("PASS the page opens")
            child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"])
            open("child.txt", "w").write(str(child.pid))
            time.sleep(60)
            """))
        start = time.monotonic()
        self.assertAnswer("browser-tests", "FAIL", "--limit", "3", contains=["stopped at the time limit of 3 seconds, after 1 checks"])
        self.assertLess(time.monotonic() - start, 40)
        if os.name == "posix":
            state = Path(f"/proc/{self.read('child.txt')}/stat")
            self.assertTrue(not state.exists() or " Z " in state.read_text(), "what the file started is stopped too")

    def test_one_retry_when_the_browser_did_not_start(self):
        output = self.assertAnswer("browser-tests", "PASS", env=self.env(FAKE_BROWSER="once"),
                                   contains=["tests/ui/test_fine.py: Chromium did not start the first time"])
        self.assertRegex(output, r"(?m)^PASS tests/ui/test_fine\.py: 2 checks passed")
        self.assertEqual(self.times_tried(), 1)

    def test_only_one_retry(self):
        self.assertAnswer("browser-tests", "FAIL", env=self.env(FAKE_BROWSER="never"), contains=["BrowserType.launch"])
        self.assertEqual(self.times_tried(), 2)

    def test_skips_without_playwright_or_chromium(self):
        for mode, words in (("none", "Playwright for Python is not installed here"), ("no-chromium", "Chromium is not installed")):
            with self.subTest(mode):
                self.assertAnswer("browser-tests", "SKIP", env=self.env(FAKE_BROWSER=mode), contains=[words, "did not run"])
                self.assertAnswer("browser-tests", "FAIL", "--must-run", env=self.env(FAKE_BROWSER=mode), contains=[words])

    def test_an_installed_browser_that_never_starts_fails(self):
        self.assertAnswer("browser-tests", "FAIL", env=self.env(FAKE_BROWSER="dead"), contains=["did not start, twice"])

    def test_on_github_only_the_ui_tests_job_runs_them(self):
        self.write("tests/ui/test_planted.py", PLANTED)
        output = self.assertAnswer("browser-tests", "SKIP", env=self.env(GITHUB_ACTIONS="true"),
                                   contains=["the ui-tests job runs the 2 files"])
        self.assertNotIn("test_planted.py", output)
        self.assertAnswer("browser-tests", "FAIL", "--must-run", env=self.env(GITHUB_ACTIONS="true"),
                          contains=["1 of 2 checks failed", "::group::Everything tests/ui/test_planted.py printed"])

    def test_no_test_files(self):
        (self.root / "tests/ui/test_fine.py").unlink()
        self.assertAnswer("browser-tests", "FAIL", contains=["holds no test files"])

    def test_the_analysis_copy_is_brought_up_to_date_first(self):
        self.write("analysis/flow.py", "WORDS = 'new'\n")
        self.write("site/py/analysis/flow.py", "WORDS = 'old'\n")
        self.assertAnswer("browser-tests", "PASS", contains=["copied 1 files of analysis/"])
        self.assertEqual(self.read("site/py/analysis/flow.py"), "WORDS = 'new'\n")

    def test_files_run_side_by_side(self):
        # Each file writes down when it started and ended, so a slow computer cannot change the answer.
        noted = textwrap.dedent("""\
            import time
            start = time.monotonic()
            time.sleep(3)
            open("times.txt", "a").write(f"{start} {time.monotonic()}\\n")
            """) + FINE
        self.write("tests/ui/test_fine.py", noted)
        self.write("tests/ui/test_slow.py", noted)
        for at_once, together in (("2", True), ("1", False)):
            with self.subTest(at_once):
                self.write("times.txt", "")
                self.assertAnswer("browser-tests", "PASS", env=self.env(BROWSER_TESTS_AT_ONCE=at_once))
                (a_start, a_end), (b_start, b_end) = [map(float, line.split()) for line in self.read("times.txt").splitlines()]
                self.assertEqual(max(a_start, b_start) < min(a_end, b_end), together)


class WithTheRealBrowser(helpers.CheckCase):
    """The same, once, with Chromium itself: a page with a planted problem."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        code = "from playwright.sync_api import sync_playwright as s\nwith s() as p: p.chromium.launch().close()"
        if subprocess.run([sys.executable, "-c", code], capture_output=True, timeout=240).returncode != 0:
            raise unittest.SkipTest("Playwright with Chromium is not installed here")

    PAGE = textwrap.dedent("""\
        import sys
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            page = p.chromium.launch().new_page(viewport={"width": 1280, "height": 800})
            page.set_content('<div style="height:HEIGHTpx"></div><p id="lake">Stockton Lake</p>')
            top = page.locator("#lake").bounding_box()["y"]
            print("PASS" if top < 800 else "FAIL", "the lake is in the first screen\\n    it starts at", round(top))
            sys.exit(0 if top < 800 else 1)
        """)

    def test_planted_failure(self):
        self.write("tests/ui/test_lake.py", self.PAGE.replace("HEIGHT", "100"))
        self.assertAnswer("browser-tests", "PASS", contains=["PASS tests/ui/test_lake.py: 1 checks passed"])
        self.write("tests/ui/test_lake.py", self.PAGE.replace("HEIGHT", "1188"))
        self.assertAnswer("browser-tests", "FAIL", contains=["the lake is in the first screen: it starts at 1"])


class UiTestsJob(unittest.TestCase):
    """The ui-tests job on GitHub finds the browser tests the same way: it runs this check."""

    def test_the_job_runs_this_check(self):
        text = (helpers.REPO / ".github/workflows/checks.yml").read_text(encoding="utf-8")
        job = re.search(r"\n  ui-tests:\n(.*?)\n  [\w-]+:\n", text, re.S).group(1)
        self.assertIn("python scripts/checks/browser_tests.py --must-run", job)


if __name__ == "__main__":
    unittest.main()
