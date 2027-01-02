"""
Tests for the version stamped into the installed app's service worker
(.github/scripts/stamp_service_worker.sh): a change to an app file changes
it, and new data alone do not, so an installed app downloads its code again
only when the code is new.

Run from the top folder of the repository:
    python -m unittest offline.tests.test_app_version -v
"""

import re
import subprocess
import tempfile
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
SCRIPT = REPO / ".github" / "scripts" / "stamp_service_worker.sh"
FILES = {
    "sw.js": '"use strict";\nconst APP_VERSION = "dev";\n',
    "index.html": "<p>Hub</p>",
    "js/shell.js": "// shell",
    "py/analysis/engine.py": "x = 1",
    "data/manifest.json": '{"refreshed_utc": "2026-12-30T00:00:00Z"}',
    "data/history/lakes/A.json": "[]",
    "drawdown/js/main.js": "// drawdown",
    "basemap/missouri.pmtiles": "map",
}


def version(changes=None):
    """The version stamped into a small site made of FILES with these changes."""
    with tempfile.TemporaryDirectory() as folder:
        for name, text in {**FILES, **(changes or {})}.items():
            path = Path(folder) / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8")
        done = subprocess.run(["bash", str(SCRIPT), folder], capture_output=True, text=True, timeout=60)
        if done.returncode:
            raise AssertionError(done.stdout + done.stderr)
        return re.search(r'^const APP_VERSION = "(.+)";$', (Path(folder) / "sw.js").read_text(encoding="utf-8"), re.M).group(1)


class AppVersionTests(unittest.TestCase):

    def test_same_files_same_version(self):
        self.assertRegex(version(), r"^[0-9a-f]{12}$")
        self.assertEqual(version(), version())

    def test_what_the_app_does_not_keep_as_code_leaves_it_alone(self):
        for name in ("data/manifest.json", "data/history/lakes/A.json", "data/new.json", "drawdown/js/main.js", "basemap/missouri.pmtiles"):
            with self.subTest(name):
                self.assertEqual(version({name: "changed"}), version())

    def test_an_app_file_changes_it(self):
        for name in ("index.html", "js/shell.js", "js/new.js", "py/analysis/engine.py"):
            with self.subTest(name):
                self.assertNotEqual(version({name: "changed"}), version())
        self.assertNotEqual(version({"sw.js": FILES["sw.js"] + "// changed\n"}), version())

    def test_the_publish_workflow_lets_the_files_decide(self):
        # A commit id as the version would be new on every publish.
        workflow = (REPO / ".github" / "workflows" / "pages.yml").read_text(encoding="utf-8")
        self.assertRegex(workflow, r"run: bash \.github/scripts/stamp_service_worker\.sh site\n")


if __name__ == "__main__":
    unittest.main()
