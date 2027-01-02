"""check_all.sh, the pre-push hook and setup.sh: the right checks run, a FAIL stops everything, a SKIP does not."""

import os
import re
import shutil
import subprocess
import tempfile
import textwrap
import unittest
from pathlib import Path
from unittest import mock

from . import helpers

# The 13 checks of ARCHITECTURE.md section 10, in its order, packet-tests beside the other Node.js tests, and the two
# added in version 1.2: 16.
NAMES = ["pipeline-tests", "analysis-offline-tests", "engine-tests", "packet-tests", "rules-tests", "golden-cases",
         "disclaimers", "agreement", "no-em-dash", "file-size", "offline-exclusions", "privacy", "links", "methods-page",
         "browser-tests", "v12-coverage"]
BASH = shutil.which("bash")
GIT = shutil.which("git")


def stand_in(answer, words="made-up check"):
    """A check script that prints a detail line and a summary, then exits with the given answer."""
    code = {"PASS": 0, "FAIL": 1, "SKIP": 77}[answer]
    return textwrap.dedent(f"""\
        import sys
        open(__file__ + ".ran", "w").close()
        print("- a detail line")
        print("{answer}: {words}")
        sys.exit({code})
        """)


@unittest.skipUnless(BASH, "bash is not installed here")
class CheckAll(unittest.TestCase):
    """The real check_all.sh, in a scratch repository whose checks are stand-ins with known answers."""

    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name)
        (self.root / "scripts/checks").mkdir(parents=True)
        shutil.copy(helpers.REPO / "scripts/check_all.sh", self.root / "scripts/check_all.sh")
        for name in NAMES:
            self.check(name, "PASS")

    def check(self, name, answer):
        (self.root / "scripts/checks" / f"{name.replace('-', '_')}.py").write_text(stand_in(answer), encoding="utf-8")

    def ran(self, name):
        return (self.root / "scripts/checks" / f"{name.replace('-', '_')}.py.ran").exists()

    def run_all(self, *args, cwd=None):
        proc = subprocess.run(["bash", str(self.root / "scripts/check_all.sh"), *args], cwd=cwd or self.root,
                              capture_output=True, text=True, timeout=120)
        return proc.returncode, proc.stdout + proc.stderr

    def test_list_names_the_16_checks_in_order(self):
        code, output = self.run_all("--list")
        self.assertEqual(code, 0)
        self.assertEqual([line.split()[0] for line in output.splitlines() if line.strip()], NAMES)

    def test_every_listed_check_has_its_script_here(self):
        for name in NAMES:
            self.assertTrue((helpers.CHECKS / f"{name.replace('-', '_')}.py").is_file(), name)

    def test_all_pass(self):
        code, output = self.run_all()
        self.assertEqual(code, 0, output)
        self.assertEqual(len(re.findall(r"^PASS  ", output, re.M)), 16)
        self.assertIn("16 checks: 16 PASS, 0 FAIL, 0 SKIP.", output)
        self.assertIn("        - a detail line", output)

    def test_one_fail_stops_the_push_but_all_still_run(self):
        self.check("links", "FAIL")
        code, output = self.run_all()
        self.assertEqual(code, 1, output)
        self.assertRegex(output, r"(?m)^FAIL  links\s+made-up check")
        self.assertIn("Failed: links", output)
        self.assertTrue(all(self.ran(n) for n in NAMES), "every check runs, even after a failure")

    def test_skip_is_shown_with_its_reason_and_does_not_fail(self):
        self.check("engine-tests", "SKIP")
        code, output = self.run_all()
        self.assertEqual(code, 0, output)
        self.assertRegex(output, r"(?m)^SKIP  engine-tests\s+made-up check")
        self.assertIn("Skipped (see the reasons above): engine-tests", output)

    def test_crashing_check_fails(self):
        (self.root / "scripts/checks/privacy.py").write_text("raise RuntimeError('planted crash')\n", encoding="utf-8")
        code, output = self.run_all()
        self.assertEqual(code, 1, output)
        self.assertRegex(output, r"(?m)^FAIL  privacy\s+RuntimeError: planted crash")

    def test_missing_check_script_fails(self):
        (self.root / "scripts/checks/methods_page.py").unlink()
        code, output = self.run_all()
        self.assertEqual(code, 1, output)
        self.assertIn("scripts/checks/methods_page.py is missing", output)

    def test_only_runs_the_named_checks_in_the_standard_order(self):
        self.check("agreement", "FAIL")
        code, output = self.run_all("--only", "no-em-dash,links,disclaimers")
        self.assertEqual(code, 0, output)
        self.assertEqual(re.findall(r"(?m)^PASS  (\S+)", output), ["disclaimers", "no-em-dash", "links"])
        self.assertFalse(self.ran("agreement"))
        self.assertIn("3 checks: 3 PASS", output)

    def test_only_with_an_unknown_name(self):
        code, output = self.run_all("--only", "links,linkz")
        self.assertEqual(code, 2)
        self.assertIn("Unknown check: linkz", output)
        self.assertFalse(self.ran("links"))

    def test_unknown_option(self):
        code, output = self.run_all("--fast")
        self.assertEqual(code, 2)
        self.assertIn("Unknown option: --fast", output)

    def test_the_hooks_own_git_settings_do_not_reach_the_checks(self):
        # Git sets these for a hook. With them, the practice repositories of some tests would write to this repository.
        (self.root / "scripts/checks/links.py").write_text(
            "import os\nleft = [n for n in ('GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE', 'GIT_PREFIX') if n in os.environ]\n"
            "print('FAIL: left ' + ' '.join(left) if left else 'PASS: none left')\nraise SystemExit(1 if left else 0)\n", encoding="utf-8")
        hook = {"GIT_DIR": str(self.root / ".git"), "GIT_INDEX_FILE": str(self.root / ".git/index"), "GIT_WORK_TREE": str(self.root), "GIT_PREFIX": ""}
        with mock.patch.dict(os.environ, hook):
            code, output = self.run_all("--only", "links")
        self.assertEqual(code, 0, output)
        self.assertIn("none left", output)

    def test_runs_from_a_sub_folder(self):
        (self.root / "site").mkdir()
        code, output = self.run_all("--only", "links", cwd=self.root / "site")
        self.assertEqual(code, 0, output)
        self.assertIn("PASS  links", output)


@unittest.skipUnless(BASH and GIT, "bash and git are needed")
class PrePushHook(unittest.TestCase):
    """The real .githooks/pre-push, in a scratch Git repository whose check_all.sh is a stand-in."""

    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name)
        env = {**os.environ, "GIT_AUTHOR_NAME": "Test", "GIT_AUTHOR_EMAIL": "t@example.test",
               "GIT_COMMITTER_NAME": "Test", "GIT_COMMITTER_EMAIL": "t@example.test"}
        self.env = env
        (self.root / ".githooks").mkdir()
        (self.root / "scripts").mkdir()
        shutil.copy(helpers.REPO / ".githooks/pre-push", self.root / ".githooks/pre-push")
        self.answer(0)
        for args in (["init", "-q"], ["add", "-A"], ["commit", "-q", "-m", "start"]):
            subprocess.run(["git", *args], cwd=self.root, check=True, capture_output=True, env=env)
        self.head = subprocess.run(["git", "rev-parse", "HEAD"], cwd=self.root, capture_output=True, text=True).stdout.strip()

    def answer(self, code):
        (self.root / "scripts/check_all.sh").write_text(f'echo "stand-in checks ran"\ntouch "$(dirname "$0")/ran"\nexit {code}\n')

    def push(self, lines):
        proc = subprocess.run(["bash", ".githooks/pre-push", "origin", "https://example.test/repo.git"], cwd=self.root,
                              input=lines, capture_output=True, text=True, env=self.env, timeout=60)
        return proc.returncode, proc.stdout + proc.stderr

    def test_passing_checks_let_the_push_go(self):
        code, output = self.push(f"refs/heads/main {self.head} refs/heads/main {'0' * 40}\n")
        self.assertEqual(code, 0, output)
        self.assertIn("stand-in checks ran", output)

    def test_failing_checks_stop_the_push(self):
        failing = self.commit_answer(1, "checks that fail")
        code, output = self.push(f"refs/heads/main {failing} refs/heads/main {'0' * 40}\n")
        self.assertEqual(code, 1, output)
        self.assertIn("Push stopped", output)
        self.assertNotIn("checking commit", output, "a clean HEAD is checked in place")

    def test_deleting_a_branch_needs_no_checks(self):
        self.answer(1)
        code, output = self.push(f"(delete) {'0' * 40} refs/heads/old {self.head}\n")
        self.assertEqual(code, 0, output)
        self.assertFalse((self.root / "scripts/ran").exists())

    def git(self, *args):
        return subprocess.run(["git", *args], cwd=self.root, check=True, capture_output=True, text=True,
                              env=self.env).stdout.strip()

    def commit_answer(self, code, message):
        self.answer(code)
        self.git("add", "-A")
        self.git("commit", "-q", "-m", message)
        return self.git("rev-parse", "HEAD")

    def worktrees(self):
        return [line for line in self.git("worktree", "list", "--porcelain").splitlines() if line.startswith("worktree ")]

    def test_another_commit_is_checked_as_that_commit(self):
        # HEAD passes; the pushed commit on another branch holds checks that fail. The push must stop.
        self.git("checkout", "-q", "-b", "other")
        failing = self.commit_answer(1, "checks that fail")
        self.git("checkout", "-q", "-")
        code, output = self.push(f"refs/heads/other {failing} refs/heads/other {'0' * 40}\n")
        self.assertEqual(code, 1, output)
        self.assertIn(f"checking commit {failing}", output)
        self.assertIn("Push stopped", output)
        self.assertEqual(len(self.worktrees()), 1, "the temporary worktree must be removed")

    def test_uncommitted_fix_does_not_let_a_failing_commit_through(self):
        # The pushed commit fails; the same file, fixed but not committed, would pass in place.
        failing = self.commit_answer(1, "checks that fail")
        self.answer(0)
        code, output = self.push(f"refs/heads/main {failing} refs/heads/main {'0' * 40}\n")
        self.assertEqual(code, 1, output)
        self.assertIn("changes that are not committed", output)
        self.assertIn(f"checking commit {failing}", output)
        self.assertEqual(len(self.worktrees()), 1)
        self.assertIn("exit 0", (self.root / "scripts/check_all.sh").read_text(), "your files are not touched")

    def test_uncommitted_change_with_a_passing_commit(self):
        self.answer(1)   # the working copy would fail, but the commit being pushed passes
        code, output = self.push(f"refs/heads/main {self.head} refs/heads/main {'0' * 40}\n")
        self.assertEqual(code, 0, output)
        self.assertIn(f"checking commit {self.head}", output)

    def test_untracked_files_alone_keep_the_check_in_place(self):
        (self.root / "notes.txt").write_text("not pushed\n")
        code, output = self.push(f"refs/heads/main {self.head} refs/heads/main {'0' * 40}\n")
        self.assertEqual(code, 0, output)
        self.assertNotIn("checking commit", output)
        self.assertTrue((self.root / "scripts/ran").exists())

    def test_a_commit_that_cannot_be_found_stops_the_push(self):
        code, output = self.push(f"refs/heads/other {'1' * 40} refs/heads/other {'0' * 40}\n")
        self.assertEqual(code, 1, output)
        self.assertIn("Push stopped", output)

    def test_setup_makes_the_hook_runnable(self):
        setup = (helpers.REPO / ".githooks/setup.sh").read_text(encoding="utf-8")
        self.assertRegex(setup, r'chmod \+x[^\n]*\.githooks/pre-push')
        self.assertIn("core.hooksPath .githooks", setup)
        self.assertTrue(os.access(helpers.REPO / ".githooks/pre-push", os.X_OK), "pre-push must be runnable in the repository")
