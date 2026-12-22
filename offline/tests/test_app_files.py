"""
Tests for the files that make the hub an installable app that works offline:
the app manifest (site/manifest.webmanifest), its icons, the service worker
(site/sw.js) and the two pages' security policy.

These catch the mistakes that are easy to make and hard to notice:
  - a new script, style or font added to a page but not to the service
    worker's list, so that part would be missing offline;
  - a data file used by a data tab but not saved for offline use;
  - the Pyodide version in sw.js left behind after an upgrade;
  - a manifest that is not valid JSON, or an icon of the wrong size.

Run from the top folder of the repository:
    python -m unittest discover -s offline/tests -t . -v
"""

import json
import re
import struct
import unittest
from pathlib import Path

SITE = Path(__file__).resolve().parents[2] / "site"
PAGES = ["index.html", "report.html"]


def service_worker():
    return (SITE / "sw.js").read_text(encoding="utf-8")


def listed(name):
    """The strings in one of sw.js's lists, such as APP_FILES."""
    block = re.search(rf"const {name} = \[(.*?)\];", service_worker(), re.S)
    return re.findall(r'"([^"]+)"', block.group(1))


def png_size(path):
    """Width and height of a PNG picture, read from its header."""
    data = path.read_bytes()[:24]
    assert data[:8] == b"\x89PNG\r\n\x1a\n", f"{path.name} is not a PNG file"
    return struct.unpack(">II", data[16:24])


class ManifestTests(unittest.TestCase):

    def setUp(self):
        self.manifest = json.loads((SITE / "manifest.webmanifest").read_text(encoding="utf-8"))

    def test_names_and_display(self):
        self.assertEqual(self.manifest["name"], "Missouri Water Data Hub")
        self.assertEqual(self.manifest["short_name"], "Water Data Hub")
        self.assertEqual(self.manifest["display"], "standalone")
        self.assertEqual(self.manifest["theme_color"], "#1E3A62")

    def test_addresses_are_relative(self):
        # Relative, so the app keeps working if the repository moves.
        for key in ("start_url", "scope"):
            self.assertFalse(re.match(r"^(/|[a-z]+:)", self.manifest[key]), key)
        for icon in self.manifest["icons"]:
            self.assertFalse(re.match(r"^(/|[a-z]+:)", icon["src"]), icon["src"])

    def test_icons_exist_with_the_stated_sizes(self):
        purposes = set()
        for icon in self.manifest["icons"]:
            path = SITE / icon["src"]
            self.assertTrue(path.is_file(), icon["src"])
            purposes.add(icon.get("purpose", "any"))
            if icon["type"] == "image/png":
                width, height = (int(n) for n in icon["sizes"].split("x"))
                self.assertEqual(png_size(path), (width, height), icon["src"])
        sizes = {icon["sizes"] for icon in self.manifest["icons"]}
        self.assertTrue({"192x192", "512x512"} <= sizes)
        self.assertIn("maskable", purposes)

    def test_pages_link_the_manifest(self):
        for page in PAGES:
            html = (SITE / page).read_text(encoding="utf-8")
            self.assertIn('<link rel="manifest" href="manifest.webmanifest">', html, page)


class ServiceWorkerTests(unittest.TestCase):

    def test_version_line_can_be_stamped(self):
        # .github/scripts/stamp_service_worker.sh looks for exactly this line.
        self.assertIn('\nconst APP_VERSION = "dev";\n', service_worker())

    def test_pyodide_version_matches_the_vendored_copy(self):
        heading = (SITE / "vendor" / "pyodide" / "README.md").read_text(encoding="utf-8").splitlines()[0]
        vendored = re.search(r"Pyodide (\S+)", heading).group(1)
        used = re.search(r'const PYODIDE_VERSION = "([^"]+)";', service_worker()).group(1)
        self.assertEqual(used, vendored, "Update PYODIDE_VERSION in site/sw.js")

    def test_every_app_file_exists(self):
        for name in listed("APP_FILES"):
            if name != "./":
                self.assertTrue((SITE / name).is_file(), f"sw.js lists {name}, which is not in site/")

    def test_every_file_the_pages_load_is_saved(self):
        app_files = set(listed("APP_FILES"))
        for page in PAGES:
            html = (SITE / page).read_text(encoding="utf-8")
            for address in re.findall(r'(?:src|href)="([^"#:]+)"', html):
                if address.startswith(("http", "data:", "/")):
                    continue
                self.assertIn(address, app_files, f"{page} loads {address}; add it to APP_FILES in sw.js")
        # Every script in site/js/ and every font the styles use.
        for script in (SITE / "js").rglob("*.js"):
            self.assertIn(script.relative_to(SITE).as_posix(), app_files)
        styles = "".join(path.read_text(encoding="utf-8") for path in (SITE / "css").glob("*.css"))
        for font in re.findall(r'url\("\.\./(fonts/[^"]+)"\)', styles):
            self.assertIn(font, app_files)

    def test_every_data_tab_file_is_saved(self):
        data_files = set(listed("DATA_FILES"))
        code = "".join(path.read_text(encoding="utf-8")
                       for path in [*(SITE / "js" / "views").glob("*.js"), SITE / "js" / "components.js", SITE / "js" / "shell.js"])
        used = set(re.findall(r'(?:ui\.load|Hub\.file|\bload|\bfile)\("([^"]+\.(?:json|geojson))"', code))
        self.assertTrue(used, "no data files found in the tab code")
        self.assertEqual(sorted(used - data_files), [], "add these to DATA_FILES in sw.js")
        for name in data_files:
            self.assertTrue((SITE / "data" / name).is_file(), f"sw.js lists data/{name}, which is not in site/data/")

    def test_survey_data_files_exist_and_are_used(self):
        # The Site survey's newer statewide files are saved at install: each
        # must exist in site/data and be one the survey engine reads.
        survey_files = listed("SURVEY_DATA_FILES")
        self.assertTrue(survey_files)
        engine = (SITE.parent / "analysis" / "query.py").read_text(encoding="utf-8")
        for name in survey_files:
            self.assertTrue((SITE / "data" / name).is_file(), f"sw.js lists data/{name}, which is not in site/data/")
            self.assertIn(f'"{name}"', engine, f"{name} is not read by analysis/query.py")

    def test_every_python_module_is_loaded_by_the_page(self):
        # engine.js must copy every analysis module into Python, or the
        # survey fails on an import (and the offline copy would lack it).
        engine_js = (SITE / "js" / "engine.js").read_text(encoding="utf-8")
        block = re.search(r"const PYTHON_FILES = \[(.*?)\];", engine_js, re.S).group(1)
        loaded = set(re.findall(r'"([^"]+\.py)"', block))
        modules = {path.name for path in (SITE.parent / "analysis").glob("*.py")}
        self.assertEqual(sorted(modules - loaded), [], "add these to PYTHON_FILES in site/js/engine.js")

    def test_python_is_never_saved_in_advance(self):
        # Only the Site survey may download Python (see .github/a11y/scan.mjs).
        for name in listed("APP_FILES") + listed("DATA_FILES") + listed("SURVEY_DATA_FILES"):
            self.assertFalse(name.startswith(("vendor/pyodide/", "py/")), name)


class SecurityPolicyTests(unittest.TestCase):

    def test_pages_allow_the_service_worker_and_manifest_from_this_site_only(self):
        for page in PAGES:
            html = (SITE / page).read_text(encoding="utf-8")
            policy = re.search(r'http-equiv="Content-Security-Policy" content="([^"]+)"', html).group(1)
            rules = dict(rule.strip().split(" ", 1) for rule in policy.split(";") if rule.strip())
            self.assertIn("'self'", rules["worker-src"].split(), page)
            self.assertEqual(rules["manifest-src"], "'self'", page)
            self.assertEqual(rules["default-src"], "'self'", page)


if __name__ == "__main__":
    unittest.main()
