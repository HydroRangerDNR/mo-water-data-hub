"""
Tests for the files that make the hub an installable app that works offline:
the app manifest (site/manifest.webmanifest), its icons, the service worker
(site/sw.js) and the two pages' security policy.

These catch the mistakes that are easy to make and hard to notice:
  - a new script, style or font added to a page but not to the service
    worker's list, so that part would be missing offline (including a
    stylesheet loaded through another one's @import, and the review
    packet's page, styles and modules);
  - a data file used by a data tab but not saved for offline use;
  - the Pyodide version in sw.js left behind after an upgrade;
  - a manifest that is not valid JSON, or an icon of the wrong size.

Run from the top folder of the repository:
    python -m unittest discover -s offline/tests -t . -v
"""

import json
import posixpath
import re
import struct
import unittest
from pathlib import Path

SITE = Path(__file__).resolve().parents[2] / "site"
# The two pages that are the installable app (manifest, security policy).
PAGES = ["index.html", "report.html"]
# Every page of the hub that must open offline: the two above and the
# printable review packet (opened as packet/packet.html#r=...).
HUB_PAGES = [*PAGES, "packet/packet.html"]
# The hub's own folders of styles and of the review packet. Plate 8
# (drawdown/) has its own styles and is never saved for offline use.
HUB_STYLE_FOLDERS = ["css", "packet"]


def service_worker():
    return (SITE / "sw.js").read_text(encoding="utf-8")


def listed(name):
    """The strings in one of sw.js's lists, such as APP_FILES."""
    block = re.search(rf"const {name} = \[(.*?)\];", service_worker(), re.S)
    return re.findall(r'"([^"]+)"', block.group(1))


def in_site(base, address):
    """An address written in the file `base` (a path inside site/, such as
    "packet/packet.html"), as a path inside site/: "../css/agreement.css"
    in packet/packet.html is "css/agreement.css"."""
    address = address.split("#", 1)[0].split("?", 1)[0]
    return posixpath.normpath(posixpath.join(posixpath.dirname(base), address))


def local(address):
    """True for an address of a file on this site (not another website, an
    inline "data:" picture, a page part "#..." or a site-absolute path)."""
    return bool(address) and not address.startswith(("http:", "https:", "data:", "#", "/", "mailto:"))


def without_comments(css):
    """A stylesheet without its /* comments */ (they may mention @import)."""
    return re.sub(r"/\*.*?\*/", "", css, flags=re.S)


def stylesheets_linked(page):
    """The stylesheets a page links with <link rel="stylesheet" href="...">,
    as paths inside site/."""
    html = (SITE / page).read_text(encoding="utf-8")
    found = []
    for tag in re.findall(r"<link\b[^>]*>", html, re.I):
        rel = re.search(r'\brel="([^"]*)"', tag, re.I)
        href = re.search(r'\bhref="([^"]*)"', tag, re.I)
        if rel and href and "stylesheet" in rel.group(1).lower().split() and local(href.group(1)):
            found.append(in_site(page, href.group(1)))
    return found


def css_imports(sheet):
    """The stylesheets one stylesheet loads with @import, as paths inside site/."""
    css = without_comments((SITE / sheet).read_text(encoding="utf-8"))
    addresses = re.findall(r"""@import\s+(?:url\(\s*)?["']?([^"')\s;]+)""", css)
    return [in_site(sheet, address) for address in addresses if local(address)]


def css_urls(sheet):
    """Every file one stylesheet loads with url(...) (fonts, pictures), as
    paths inside site/. Includes the @import url(...) form."""
    css = without_comments((SITE / sheet).read_text(encoding="utf-8"))
    addresses = re.findall(r"""url\(\s*["']?([^"')]+?)["']?\s*\)""", css)
    return [in_site(sheet, address) for address in addresses if local(address)]


def stylesheets_loaded(page):
    """Every stylesheet a page needs: the ones it links, and every one they
    load through @import, and so on."""
    seen, waiting = [], list(stylesheets_linked(page))
    while waiting:
        sheet = waiting.pop(0)
        if sheet in seen:
            continue
        seen.append(sheet)
        if (SITE / sheet).is_file():
            waiting.extend(css_imports(sheet))
    return seen


def hub_stylesheets():
    """Every stylesheet in the hub's own folders (css/ and packet/)."""
    return sorted(path.relative_to(SITE).as_posix()
                  for folder in HUB_STYLE_FOLDERS for path in (SITE / folder).rglob("*.css"))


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

    def test_every_hub_page_is_saved(self):
        app_files = set(listed("APP_FILES"))
        for page in HUB_PAGES:
            self.assertIn(page, app_files, f"add {page} to APP_FILES in sw.js")

    def test_every_file_the_pages_load_is_saved(self):
        app_files = set(listed("APP_FILES"))
        for page in HUB_PAGES:
            html = (SITE / page).read_text(encoding="utf-8")
            for address in re.findall(r'(?:src|href)="([^"#:]+)"', html):
                if not local(address):
                    continue
                file = in_site(page, address)
                # Plate 8, Drawdown, is a separate module that is never saved
                # for offline use (ARCHITECTURE.md); the hub only links to it.
                if file.startswith("drawdown/"):
                    continue
                self.assertIn(file, app_files, f"{page} loads {address}; add {file} to APP_FILES in sw.js")
        # Every script in site/js/.
        for script in (SITE / "js").rglob("*.js"):
            self.assertIn(script.relative_to(SITE).as_posix(), app_files)

    def test_every_stylesheet_the_pages_link_is_saved(self):
        # Each hub page's stylesheets, followed through @import (css/style.css
        # loads css/atlas/tokens.css that way), must be saved, or the page
        # would lose its look offline.
        app_files = set(listed("APP_FILES"))
        for page in HUB_PAGES:
            sheets = stylesheets_loaded(page)
            self.assertTrue(sheets, f"no stylesheets found in {page}")
            for sheet in sheets:
                self.assertTrue((SITE / sheet).is_file(), f"{page} loads {sheet}, which is not in site/")
                self.assertIn(sheet, app_files, f"{page} loads {sheet}; add it to APP_FILES in sw.js")

    def test_every_hub_stylesheet_is_saved(self):
        # Every stylesheet in css/ (with css/atlas/ and css/plates/) and in
        # packet/, linked or not yet, so a new one is never forgotten.
        app_files = set(listed("APP_FILES"))
        sheets = hub_stylesheets()
        self.assertTrue(any(sheet.startswith("css/atlas/") for sheet in sheets))
        self.assertTrue(any(sheet.startswith("css/plates/") for sheet in sheets))
        for sheet in sheets:
            self.assertIn(sheet, app_files, f"add {sheet} to APP_FILES in sw.js")

    def test_every_file_the_stylesheets_load_is_saved(self):
        # Fonts (and any picture) a hub stylesheet loads with url(...),
        # read relative to that stylesheet, as the browser reads them.
        app_files = set(listed("APP_FILES"))
        loaded = {(sheet, file) for sheet in hub_stylesheets() for file in css_urls(sheet)}
        self.assertTrue(any(file.startswith("fonts/") for _, file in loaded), "no fonts found in the styles")
        for sheet, file in sorted(loaded):
            self.assertTrue((SITE / file).is_file(), f"{sheet} loads {file}, which is not in site/")
            self.assertIn(file, app_files, f"{sheet} loads {file}; add it to APP_FILES in sw.js")

    def test_every_packet_file_and_module_is_saved(self):
        # The review packet opens offline: its page, styles and every
        # module it imports (packet.js imports receipt.js and recheck.js).
        app_files = set(listed("APP_FILES"))
        for path in sorted((SITE / "packet").rglob("*")):
            if path.is_file() and path.suffix in {".html", ".css", ".js"}:
                self.assertIn(path.relative_to(SITE).as_posix(), app_files)
        for module in sorted((SITE / "packet").rglob("*.js")):
            name = module.relative_to(SITE).as_posix()
            code = module.read_text(encoding="utf-8")
            for address in re.findall(r"""(?:\bfrom|\bimport)\s*\(?\s*["'](\.{1,2}/[^"']+)["']""", code):
                file = in_site(name, address)
                self.assertIn(file, app_files, f"{name} imports {address}; add {file} to APP_FILES in sw.js")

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
            # The service worker and Python's Worker (js/engine-worker.js) are this site's own files; nothing else may be one.
            self.assertEqual(rules["worker-src"], "'self'", page)
            self.assertEqual(rules["manifest-src"], "'self'", page)
            self.assertEqual(rules["default-src"], "'self'", page)


if __name__ == "__main__":
    unittest.main()
