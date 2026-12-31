"""
Shared parts of the check tests: a small made-up repository that passes the
file checks, and a way to run one check against it.

Each test copies this clean repository into a scratch folder, plants exactly
one problem, runs the real check script with --root pointing at the copy, and
looks at the answer. A test that only shows a clean copy passing would prove
nothing; each check's tests always include a planted problem that must FAIL.
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import textwrap
import unittest
from pathlib import Path

CHECKS = Path(__file__).resolve().parents[1]
REPO = CHECKS.parents[1]
NODE = shutil.which("node")

SITE = "DRAFT. This site is a draft built from public data. It is not to be used for any purpose yet."
DRAWDOWN = ("DRAFT. This drawdown tool is still being built and checked. "
            "Its results are not to be used for any purpose yet.")
EM_DASH = "\u2014"

# A small service worker that saves the hub's files and leaves drawdown/ alone, like the real one.
GOOD_SW = """\
"use strict";
const APP_FILES = ["./", "index.html", "js/draft.js", "js/agreement.js"];
const CACHE = "wdh-app-test";
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(APP_FILES)));
});
self.addEventListener("fetch", (event) => {
  const path = new URL(event.request.url).pathname.slice(new URL("./", self.location).pathname.length);
  if (path === "drawdown" || path.startsWith("drawdown/")) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const saved = await cache.match(event.request.url);
    if (saved) return saved;
    const response = await fetch(event.request);
    event.waitUntil(cache.put(event.request.url, response.clone()));
    return response;
  })());
});
"""

# The offline package builder's command line (SITE OUTPUT.zip), leaving out drawdown/ and sw.js.
GOOD_BUILDER = """\
import sys, zipfile
from pathlib import Path
site, output = Path(sys.argv[1]), sys.argv[2]
with zipfile.ZipFile(output, "w") as archive:
    for path in sorted(site.rglob("*")):
        relative = path.relative_to(site).as_posix()
        if path.is_file() and relative != "sw.js" and not relative.startswith("drawdown/"):
            archive.write(path, "Missouri-Water-Data-Hub/site/" + relative)
print("Made the package.")
"""


def page(title, head, body, scripts):
    return (f'<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>{title}</title>\n{head}\n</head>\n'
            f'<body>\n<noscript><p class="agree-noscript">{SITE}</p></noscript>\n{body}\n{scripts}\n</body>\n</html>\n')


def good_files():
    """Path -> text of the clean made-up repository."""
    hub_nav = ('<nav aria-label="Hub sections"><a href="#/overview"><span class="hidden">Plate </span>1 Overview</a>'
               '<a href="#/survey"><span class="hidden">Plate </span>7 Site survey</a>'
               '<a href="drawdown/index.html"><span class="hidden">Plate </span>8 Drawdown <span>Draft</span></a>'
               '<a href="#/about">About</a></nav>')
    spine = ('<nav class="plates"><a href="../index.html#/overview">1 Overview</a><a href="../index.html#/survey">7 Site survey</a>'
             '<a href="#/" aria-current="page">8 Drawdown <span>Draft</span></a><a href="../index.html#/about">About</a></nav>')
    return {
        "README.md": "# Made-up hub\n\nDRAFT. A test copy.\n\nSee [how to run it](docs/HOW_TO_RUN.md#start-here) and [the top](#made-up-hub).\n",
        "docs/HOW_TO_RUN.md": "# How to run\n\n## Start here\n\nOpen `site/index.html`.\n",
        "docs/METHODS_DRAWDOWN.md": f"# Methods\n\n{DRAWDOWN}\n",
        "site/js/draft.js": textwrap.dedent(f"""\
            window.HubDraft = Object.freeze({{
              SITE: "{SITE}",
              DRAWDOWN: "{DRAWDOWN}",
              AGREEMENT_VERSION: "test.1",
            }});
            """),
        "site/js/agreement.js": 'var KEY = "wdh-agreement";\nvar VERSION = window.HubDraft.AGREEMENT_VERSION;\nvar BUTTON = "I agree";\n',
        "site/css/agreement.css": ".agree-noscript { padding: 8px; }\n",
        "site/js/shell.js": 'document.getElementById("site-draft").textContent = window.HubDraft.SITE;\n',
        "site/js/views/about.js": "const label = window.HubDraft.SITE;\n",
        "site/js/survey-drawdown.js": "const draft = window.HubDraft.DRAWDOWN;\n",
        "site/js/report.js": "const sheetDraft = window.HubDraft.DRAWDOWN;\n",
        "site/js/format.js": 'const plain = (t) => String(t).replace(/\\s*\\u2014\\s*/g, ", ");\n',
        "site/index.html": page(
            "Hub", '<link rel="stylesheet" href="css/agreement.css">',
            f'<a href="#main">Skip</a>\n<header><h1>Hub</h1> <span class="at-draft">Draft</span>\n{hub_nav}\n</header>\n'
            '<main id="main"></main>\n<footer><p id="site-draft"></p></footer>',
            '<script src="js/draft.js"></script>\n<script src="js/format.js"></script>\n<script src="js/shell.js"></script>\n'
            '<script src="js/views/about.js"></script>\n<script src="js/survey-drawdown.js"></script>\n<script src="js/agreement.js"></script>'),
        "site/report.html": page(
            "Report", '<link rel="stylesheet" href="css/agreement.css">', '<a href="index.html#/survey">Back</a>',
            '<script src="js/draft.js"></script>\n<script src="js/report.js"></script>\n<script src="js/agreement.js"></script>'),
        "site/packet/packet.html": page(
            "Packet", '<link rel="stylesheet" href="../css/agreement.css">', f"<p>{DRAWDOWN}</p>",
            '<script src="../js/draft.js"></script>\n<script src="../js/agreement.js"></script>\n<script type="module" src="packet.js"></script>'),
        "site/packet/packet.js": "const sentence = globalThis.HubDraft.DRAWDOWN;\nexport default sentence;\n",
        "site/drawdown/index.html": page(
            "Plate 8", '<link rel="stylesheet" href="../css/agreement.css">', f'{spine}\n<p class="draft" id="draft"></p>',
            '<script src="../js/draft.js"></script>\n<script src="../js/agreement.js"></script>\n<script type="module" src="js/main.js"></script>'),
        "site/drawdown/methods.html": page(
            "Methods", '<link rel="stylesheet" href="../css/agreement.css">', f"<p>{DRAWDOWN}</p>",
            '<script src="../js/draft.js"></script>\n<script src="../js/agreement.js"></script>'),
        "site/drawdown/js/main.js": ('import { DRAWDOWN_DRAFT } from "./lib/draft.js";\nimport { head } from "./report/sheets.js";\n'
                                     'document.getElementById("draft").textContent = DRAWDOWN_DRAFT + head();\n'),
        "site/drawdown/js/lib/draft.js": f'export const DRAWDOWN_DRAFT = "{DRAWDOWN}";\n',
        "site/drawdown/js/report/sheets.js": 'import { DRAWDOWN_DRAFT } from "../lib/draft.js";\nexport const head = () => DRAWDOWN_DRAFT;\n',
        "site/drawdown/data/values/county_values.json": json.dumps({"values_version": "test.1", "rows": [
            {"key": "Adair|Bedrock", "county": "Adair", "slot": "Bedrock", "basis": "Published county values.",
             "sources": [{"id": "R01", "name": "A public report"}]}]}, indent=1) + "\n",
        "site/drawdown/data/notes/notes.json": json.dumps({"notes": [{"id": "plain", "text": "Plain words about rock."}]}) + "\n",
        # Public source data with an em dash in a name (written as a JSON escape): listed, never failed.
        "site/data/dams.geojson": '{"features": [{"properties": {"name": "North Dam \\u2014 East"}}]}\n',
        "site/data/manifest.json": '{"refreshed_utc": "2026-12-30T00:00:00Z"}\n',
        "site/sw.js": GOOD_SW,
        "offline/build_offline_zip.py": GOOD_BUILDER,
        "scripts/make_methods_page.py": "import sys\nprint('The methods page is up to date.')\nsys.exit(0)\n",
        "pipeline/__init__.py": "",
        "pipeline/drawdown_values/__init__.py": "",
    }


class CheckCase(unittest.TestCase):
    """A scratch copy of the clean repository for each test, and helpers to change it and run a check."""

    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name) / "repo"
        self.root.mkdir()
        self.private_terms = Path(scratch.name) / "no-terms-here.txt"   # never created: no private list in tests
        for name, text in good_files().items():
            self.write(name, text)
        privacy = REPO / "pipeline/drawdown_values/privacy.py"
        if privacy.is_file():
            shutil.copy(privacy, self.root / "pipeline/drawdown_values/privacy.py")

    def write(self, name, text):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
        return path

    def read(self, name):
        return (self.root / name).read_text(encoding="utf-8")

    def replace(self, name, old, new):
        text = self.read(name)
        self.assertIn(old, text, f"the test's own setup: {old!r} not in {name}")
        self.write(name, text.replace(old, new, 1))

    def env(self, **changes):
        env = {k: v for k, v in os.environ.items()
               if k not in ("MGS_WORKBOOK", "INTERNAL_TERMS", "INTERNAL_TERMS_FILE", "CI", "GITHUB_ACTIONS", "CHECK_RUN_SWEEP",
                         "CHECK_DATA_AGE")}
        env["INTERNAL_TERMS_FILE"] = str(self.private_terms)
        env.update({k: v for k, v in changes.items() if v is not None})
        for k, v in changes.items():
            if v is None:
                env.pop(k, None)
        return env

    def run_check(self, name, *args, env=None):
        """Run scripts/checks/<name>.py on the scratch repository: (answer, output)."""
        script = CHECKS / f"{name.replace('-', '_')}.py"
        proc = subprocess.run([sys.executable, str(script), "--root", str(self.root), *args],
                              capture_output=True, text=True, env=env or self.env(), timeout=600)
        output = proc.stdout + proc.stderr
        answer = {0: "PASS", 1: "FAIL", 77: "SKIP"}.get(proc.returncode, f"exit {proc.returncode}")
        return answer, output

    def assertAnswer(self, name, expected, *args, env=None, contains=()):
        answer, output = self.run_check(name, *args, env=env)
        self.assertEqual(answer, expected, f"{name} gave {answer}; output:\n{output}")
        for words in contains:
            self.assertIn(words, output)
        return output
