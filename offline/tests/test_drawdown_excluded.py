"""
Tests that Plate 8, Drawdown (site/drawdown/, about 170 MB with its data),
stays out of everything that works offline, while the hub keeps working:

  - the service worker (site/sw.js) never lists, saves or answers drawdown
    files, and opening a drawdown page with no connection gets a short
    notice it makes on the spot (run here in a stand-in for the browser,
    with Node, both as an unpublished copy and as a published one);
  - a zip built from site/ has no drawdown/ entry, and the build stops
    with an error if one would get in;
  - both local servers of the offline copy answer /drawdown/ addresses with
    the notice (the DRAFT sentence included) instead of a bare 404;
  - the offline READMEs say Plate 8 and section 7.4 need an internet
    connection.

scripts/check_all.sh runs these in its offline-exclusions check.

Run from the top folder of the repository:
    python -m unittest discover -s offline/tests -t . -v
"""

import contextlib
import http.client
import io
import json
import re
import shutil
import subprocess
import tempfile
import threading
import unittest
import zipfile
from pathlib import Path
from unittest import mock

from offline import build_offline_zip, serve_offline

REPO = Path(__file__).resolve().parents[2]
SITE = REPO / "site"
OFFLINE = REPO / "offline"
STAMP_SCRIPT = REPO / ".github" / "scripts" / "stamp_service_worker.sh"

# The sentence section 7.4 and the notices show offline (ARCHITECTURE.md 7.1).
OFFLINE_SENTENCE = "Drawdown needs an internet connection; not available offline."


def hub_drawdown_sentence():
    """HubDraft.DRAWDOWN, read from site/js/draft.js: the drawdown tool's
    draft sentence, the one place the hub writes it."""
    text = (SITE / "js" / "draft.js").read_text(encoding="utf-8")
    return re.search(r'\bDRAWDOWN:\s*"([^"]+)"', text).group(1)


def service_worker():
    return (SITE / "sw.js").read_text(encoding="utf-8")


def sw_list(name, code=None):
    """The strings in one of sw.js's lists, such as APP_FILES."""
    block = re.search(rf"const {name} = \[(.*?)\];", code or service_worker(), re.S)
    return re.findall(r'"([^"]+)"', block.group(1))


def sw_constant(name):
    """The text of one `const NAME = "...";` line in sw.js."""
    return re.search(rf'\nconst {name} = "([^"]+)";', service_worker()).group(1)


def without_js_comments(code):
    """JavaScript without its /* */ and // comments (good enough for sw.js,
    whose strings hold no comment marks)."""
    code = re.sub(r"/\*.*?\*/", "", code, flags=re.S)
    return re.sub(r"(?m)^\s*//.*$|\s//\s.*$", "", code)


def in_drawdown(path):
    """True for a path inside site/ in Plate 8's folder."""
    return build_offline_zip.in_drawdown(path)


def plain(text):
    """Text with every run of spaces and line breaks made one space, so a
    sentence wrapped over two lines still matches."""
    return " ".join(text.split())


# ---- 1. The service worker's lists and sentences --------------------------------------------

class ServiceWorkerListsTests(unittest.TestCase):

    def test_no_list_names_a_drawdown_file(self):
        for name in ("APP_FILES", "DATA_FILES", "SURVEY_DATA_FILES"):
            files = sw_list(name)
            self.assertTrue(files, name)
            for file in files:
                # DATA_FILES and SURVEY_DATA_FILES are inside data/.
                where = file if name == "APP_FILES" else f"data/{file}"
                self.assertFalse(in_drawdown(where), f"sw.js {name} lists {file}; Plate 8 must stay out")
                self.assertNotIn("drawdown/", file, f"sw.js {name} lists {file}")

    def test_no_drawdown_address_written_in_the_code(self):
        # The only way sw.js refers to Plate 8 is the folder name in
        # DRAWDOWN_FOLDER: no string in its code starts with "drawdown/".
        code = without_js_comments(service_worker())
        self.assertEqual(re.findall(r"""["'`]\.?/?drawdown/[^"'`]*""", code), [])
        self.assertEqual(sw_constant("DRAWDOWN_FOLDER"), "drawdown")

    def test_notice_sentences(self):
        self.assertEqual(sw_constant("DRAWDOWN_DRAFT"), hub_drawdown_sentence())
        self.assertEqual(sw_constant("DRAWDOWN_OFFLINE"), OFFLINE_SENTENCE)

    def test_hub_files_still_listed(self):
        # Keeping drawdown out must not drop what the hub needs offline.
        app_files = set(sw_list("APP_FILES"))
        for file in ("./", "index.html", "report.html", "packet/packet.html", "packet/packet.js",
                     "packet/receipt.js", "packet/recheck.js", "packet/packet.css", "js/survey-drawdown.js",
                     "js/survey-packet.js", "js/draft.js", "js/agreement.js", "css/agreement.css",
                     "css/atlas/tokens.css", "css/atlas/binding.css", "css/atlas/plate.css"):
            self.assertIn(file, app_files)
        for sheet in (SITE / "css" / "plates").glob("*.css"):
            self.assertIn(sheet.relative_to(SITE).as_posix(), app_files)


# ---- 2. The service worker at work, in a stand-in for the browser ---------------------------

# A small Node program that runs site/sw.js with stand-ins for what a
# browser gives a service worker (self, caches, fetch, Request), installs
# it, asks it for a list of addresses online and offline, and prints what
# it answered and what it saved, as JSON. The "internet" answers every
# address with "network copy of <address>", or fails when offline.
SW_HARNESS = r"""
"use strict";
const fs = require("fs");
const vm = require("vm");

const SCOPE = "https://example.org/hub/";
let online = true;
const network = [];
const stores = new Map();
const everSaved = [];

const absolute = (input) => (typeof input === "string" ? new URL(input, SCOPE).href : input.url);

class StandInRequest {
  constructor(input, init = {}) {
    this.url = absolute(input);
    this.method = init.method || input.method || "GET";
    this.mode = init.mode || input.mode || "cors";
    this.headers = new Headers(init.headers || input.headers || {});
    this.destination = init.destination || "";
  }
}

async function standInFetch(input) {
  const url = absolute(input);
  network.push(url);
  if (!online) throw new TypeError("Failed to fetch");
  return new Response(`network copy of ${url}`, { status: 200, headers: { "Content-Type": "text/plain" } });
}

function openCache(name) {
  if (!stores.has(name)) stores.set(name, new Map());
  const store = stores.get(name);
  const key = (request, options) => {
    const url = new URL(absolute(request));
    if (options && options.ignoreSearch) url.search = "";
    return url.href;
  };
  const cache = {
    async put(request, response) { everSaved.push(absolute(request)); store.set(absolute(request), response); },
    async addAll(requests) {
      for (const request of requests) {
        const response = await standInFetch(request);
        if (!response.ok) throw new Error(`addAll: ${absolute(request)}`);
        await cache.put(request, response);
      }
    },
    async match(request, options) {
      for (const [url, response] of store) if (key(url, options) === key(request, options)) return response.clone();
      return undefined;
    },
    async keys() { return [...store.keys()].map((url) => new StandInRequest(url)); },
    async delete(request) { return store.delete(absolute(request)); },
  };
  return cache;
}

const listeners = {};
const context = {
  location: new URL("sw.js", SCOPE),
  addEventListener: (type, listener) => { listeners[type] = listener; },
  skipWaiting: async () => {},
  clients: { claim: async () => {}, get: async (page) => ({ url: new URL(page, SCOPE).href }) }, // a page's id here is its address
  caches: {
    open: async (name) => openCache(name),
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
  },
  fetch: standInFetch,
  Request: StandInRequest, Response, Headers, URL, console,
};
context.self = context;
vm.createContext(context);
vm.runInContext(fs.readFileSync(process.argv[2], "utf8"), context, { filename: "sw.js" });

async function lifecycle(type) {
  const waits = [];
  listeners[type]({ waitUntil: (promise) => waits.push(promise) });
  await Promise.all(waits);
}

async function ask(path, { mode = "cors", headers = {}, connected = true, destination = "", page = "" } = {}) {
  online = connected;
  const savedBefore = everSaved.length;
  const networkBefore = network.length;
  const waits = [];
  let answer = null;
  const request = new StandInRequest(new URL(path, SCOPE).href, { mode, headers, destination });
  listeners.fetch({ request, clientId: page, respondWith: (promise) => { answer = Promise.resolve(promise); }, waitUntil: (promise) => waits.push(promise) });
  const result = { responded: answer !== null };
  if (answer) {
    try {
      const response = await answer;
      result.status = response.status;
      result.headers = Object.fromEntries(response.headers);
      result.body = await response.text();
    } catch (error) {
      result.error = String(error);
    }
  }
  await Promise.allSettled(waits);
  result.savedDuring = everSaved.slice(savedBefore);
  result.askedInternet = network.length > networkBefore;
  online = true;
  return result;
}

(async () => {
  await lifecycle("install");
  await lifecycle("activate");
  const installSaved = everSaved.slice();
  const cases = JSON.parse(process.argv[3]);
  const results = {};
  for (const [name, path, options] of cases) results[name] = await ask(path, options);
  const savedNow = [];
  for (const store of stores.values()) savedNow.push(...store.keys());
  process.stdout.write(JSON.stringify({ scope: SCOPE, installSaved, results, everSaved, savedNow, network }));
})().catch((error) => { console.error(error); process.exit(1); });
"""

NAVIGATE = {"mode": "navigate"}
OFFLINE_NAVIGATE = {"mode": "navigate", "connected": False}
SW_CASES = [
    ["drawdown page, online", "drawdown/index.html", NAVIGATE],
    ["drawdown page, offline", "drawdown/index.html", OFFLINE_NAVIGATE],
    ["drawdown page with a query, offline", "drawdown/index.html?from=survey", OFFLINE_NAVIGATE],
    ["drawdown folder, offline", "drawdown/", OFFLINE_NAVIGATE],
    ["drawdown without slash, offline", "drawdown", OFFLINE_NAVIGATE],
    ["drawdown methods page, offline", "drawdown/methods.html", OFFLINE_NAVIGATE],
    ["drawdown engine, online", "drawdown/engine/index.js", {}],
    ["drawdown engine, offline", "drawdown/engine/index.js", {"connected": False}],
    ["drawdown values, online", "drawdown/data/values/county_values.json", {}],
    ["drawdown values, offline", "drawdown/data/values/county_values.json", {"connected": False}],
    ["drawdown style, online", "drawdown/css/tokens.css", {}],
    ["drawdown map piece, online", "drawdown/basemap/missouri.pmtiles", {"headers": {"range": "bytes=0-99"}}],
    ["drawdown map piece, offline", "drawdown/basemap/missouri.pmtiles",
     {"headers": {"range": "bytes=0-99"}, "connected": False}],
    ["hub top, offline", "", OFFLINE_NAVIGATE],
    ["hub page, offline", "index.html", OFFLINE_NAVIGATE],
    ["survey report, offline", "report.html", OFFLINE_NAVIGATE],
    ["review packet, offline", "packet/packet.html", OFFLINE_NAVIGATE],
    ["section 7.4 script, offline", "js/survey-drawdown.js", {"connected": False}],
    ["atlas tokens, offline", "css/atlas/tokens.css", {"connected": False}],
    ["plate style, offline", "css/plates/drought.css", {"connected": False}],
    ["packet module, offline", "packet/receipt.js", {"connected": False}],
    ["hub data, offline", "data/lakes.geojson", {"connected": False}],
    ["packet module for Drawdown, online", "packet/recheck.js", {"destination": "script", "page": "drawdown/index.html#/site"}],
    ["packet module for Drawdown, offline", "packet/recheck.js", {"destination": "script", "page": "drawdown/index.html", "connected": False}],
    ["guard for Drawdown's Worker, online", "js/worker-guard.js", {"destination": "script", "page": "drawdown/js/answer-worker.js"}],
    ["packet module for the hub, online", "packet/recheck.js", {"destination": "script", "page": "index.html#/survey"}],
]
# Hub requests answered from the saved copy when offline.
HUB_OFFLINE_CASES = ["hub top, offline", "hub page, offline", "survey report, offline", "review packet, offline",
                     "section 7.4 script, offline", "atlas tokens, offline", "plate style, offline",
                     "packet module, offline", "hub data, offline"]
NOTICE_CASES = ["drawdown page, offline", "drawdown page with a query, offline", "drawdown folder, offline",
                "drawdown without slash, offline", "drawdown methods page, offline"]
UNTOUCHED_CASES = ["drawdown engine, online", "drawdown engine, offline", "drawdown values, online",
                   "drawdown values, offline", "drawdown style, online", "drawdown map piece, online",
                   "drawdown map piece, offline"]


@unittest.skipUnless(shutil.which("node"), "Node.js is needed to run the service worker in a stand-in browser")
class ServiceWorkerBehaviourTests(unittest.TestCase):
    """sw.js run for real: as kept in the repository ("dev") and as stamped
    by the publish workflow (.github/scripts/stamp_service_worker.sh)."""

    @classmethod
    def setUpClass(cls):
        cls.folder = Path(tempfile.mkdtemp())
        harness = cls.folder / "sw_harness.cjs"
        harness.write_text(SW_HARNESS, encoding="utf-8")
        published = cls.folder / "published"
        published.mkdir()
        shutil.copy(SITE / "sw.js", published / "sw.js")
        cls.stamp = subprocess.run(["bash", str(STAMP_SCRIPT), str(published), "test1234"],
                                   capture_output=True, text=True)
        cls.runs = {}
        for label, sw in (("dev", SITE / "sw.js"), ("published", published / "sw.js")):
            done = subprocess.run(["node", str(harness), str(sw), json.dumps(SW_CASES)],
                                  capture_output=True, text=True, timeout=60)
            if done.returncode != 0:
                raise AssertionError(f"the service worker stand-in failed ({label}):\n{done.stderr}")
            cls.runs[label] = json.loads(done.stdout)

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.folder, ignore_errors=True)

    def each_run(self):
        for label, run in self.runs.items():
            with self.subTest(copy=label):
                yield run

    def test_version_stamping_still_works(self):
        self.assertEqual(self.stamp.returncode, 0, self.stamp.stdout + self.stamp.stderr)
        stamped = (self.folder / "published" / "sw.js").read_text(encoding="utf-8")
        self.assertIn('\nconst APP_VERSION = "test1234";\n', stamped)

    def test_nothing_from_drawdown_is_ever_saved(self):
        for run in self.each_run():
            drawdown = run["scope"] + "drawdown"
            for url in run["everSaved"] + run["savedNow"]:
                self.assertFalse(url.startswith(drawdown), f"the service worker saved {url}")

    def test_install_saves_the_hub(self):
        for run in self.each_run():
            saved = {url[len(run["scope"]):] for url in run["installSaved"]}
            for file in sw_list("APP_FILES"):
                self.assertIn("" if file == "./" else file, saved)
            self.assertIn("data/lakes.geojson", saved)

    def test_drawdown_files_are_left_to_the_browser(self):
        # No respondWith: the browser fetches them itself, online or not.
        for run in self.each_run():
            for name in UNTOUCHED_CASES:
                self.assertFalse(run["results"][name]["responded"], name)
                self.assertEqual(run["results"][name]["savedDuring"], [], name)

    def test_drawdown_page_online_is_the_internet_copy(self):
        for run in self.each_run():
            result = run["results"]["drawdown page, online"]
            self.assertEqual(result["status"], 200)
            self.assertEqual(result["body"], f"network copy of {run['scope']}drawdown/index.html")
            self.assertEqual(result["savedDuring"], [])

    def test_drawdown_page_offline_is_the_notice(self):
        for run in self.each_run():
            for name in NOTICE_CASES:
                result = run["results"][name]
                self.assertEqual(result.get("status"), 503, name)
                self.assertTrue(result["headers"]["content-type"].startswith("text/html"), name)
                self.assertEqual(result["headers"]["cache-control"], "no-store", name)
                self.assertIn("default-src 'none'", result["headers"]["content-security-policy"], name)
                self.assertIn(OFFLINE_SENTENCE, result["body"], name)
                self.assertIn(hub_drawdown_sentence(), result["body"], name)
                self.assertIn("<h1>Drawdown (draft)</h1>", result["body"], name)
                self.assertIn('href="/hub/index.html"', result["body"], name)
                self.assertNotIn("\u2014", result["body"], name)
                self.assertEqual(result["savedDuring"], [], name)

    def test_hub_still_works_offline(self):
        for run in self.each_run():
            for name in HUB_OFFLINE_CASES:
                result = run["results"][name]
                self.assertTrue(result["responded"], name)
                self.assertEqual(result.get("status"), 200, f"{name}: {result}")
                self.assertTrue(result["body"].startswith("network copy of "), name)
                self.assertNotIn("/drawdown", result["body"], name)

    def test_drawdown_gets_the_newest_hub_scripts(self):
        # Just after a publish Drawdown's own scripts are the new ones while the saved copy is still the old one.
        run = self.runs["published"]
        for name in ("packet module for Drawdown, online", "guard for Drawdown's Worker, online"):
            self.assertTrue(run["results"][name]["askedInternet"], name)
            self.assertEqual(run["results"][name]["savedDuring"], [], f"{name}: the saved copy must stay all one version")
        self.assertEqual(run["results"]["packet module for Drawdown, offline"].get("status"), 200)
        self.assertFalse(run["results"]["packet module for the hub, online"]["askedInternet"])


# ---- 3. The offline zip -------------------------------------------------------------------------

def small_site(folder):
    """A small built site with a drawdown/ folder, and hub files whose
    names mention drawdown but are not in its folder (those stay in)."""
    site = folder / "site"
    files = {
        "index.html": "<!doctype html><title>Hub</title>",
        "data/manifest.json": '{"refreshed_utc": "2026-12-30T12:00:00Z"}',
        "data/drawdown_wells.json": "{}",
        "js/survey-drawdown.js": "// section 7.4",
        "drawdown.txt": "a file next to the folder",
        "drawdown/index.html": "<!doctype html><title>Plate 8</title>",
        "drawdown/engine/index.js": "export {};",
        "drawdown/data/values/county_values.json": "{}",
        "drawdown/basemap/missouri.pmtiles": "x" * 1000,
    }
    for name, text in files.items():
        (site / name).parent.mkdir(parents=True, exist_ok=True)
        (site / name).write_text(text, encoding="utf-8")
    return site


def build_quietly(site, output):
    """build_offline_zip.build(), without its printed warnings (a test site
    has no map or histories) and summary."""
    with contextlib.redirect_stdout(io.StringIO()):
        return build_offline_zip.build(site, output)


def site_entries(zip_path):
    """The paths inside site/ of every file in a package."""
    prefix = f"{build_offline_zip.TOP}/site/"
    with zipfile.ZipFile(zip_path) as archive:
        return [name[len(prefix):] for name in archive.namelist() if name.startswith(prefix)]


class OfflineZipTests(unittest.TestCase):

    def setUp(self):
        self.folder = Path(tempfile.mkdtemp())

    def tearDown(self):
        shutil.rmtree(self.folder, ignore_errors=True)

    def test_zip_of_a_small_site_leaves_drawdown_out(self):
        site = small_site(self.folder)
        output = build_quietly(site, self.folder / "package.zip")
        entries = site_entries(output)
        self.assertEqual([entry for entry in entries if in_drawdown(entry)], [])
        # The rule is the folder, not the word: these stay in.
        for kept in ("index.html", "data/drawdown_wells.json", "js/survey-drawdown.js", "drawdown.txt"):
            self.assertIn(kept, entries)
        with zipfile.ZipFile(output) as archive:
            self.assertFalse([name for name in archive.namelist() if "/site/drawdown/" in name.lower()])

    def test_zip_built_from_site_has_no_drawdown_entry(self):
        # The real site/ folder, which holds Plate 8 (site/drawdown/).
        self.assertTrue((SITE / "drawdown").is_dir(), "site/drawdown/ is expected in the repository")
        output = build_quietly(SITE, self.folder / "site.zip")
        entries = site_entries(output)
        self.assertEqual([entry for entry in entries if in_drawdown(entry)], [])
        # ...and everything the installed app saves is in the offline copy too
        # (sw.js itself is left out on purpose).
        for file in sw_list("APP_FILES"):
            if file not in ("./", "sw.js"):
                self.assertIn(file, entries)
        self.assertNotIn("sw.js", entries)

    def test_build_stops_if_a_drawdown_file_would_get_in(self):
        site = small_site(self.folder)
        output = self.folder / "package.zip"
        leaky = [(site / "index.html", "index.html"),
                 (site / "drawdown" / "index.html", "drawdown/index.html")]
        with mock.patch.object(build_offline_zip, "site_files", return_value=leaky):
            with self.assertRaises(SystemExit) as stopped:
                build_quietly(site, output)
        self.assertIn("drawdown/index.html", str(stopped.exception))
        self.assertFalse(output.exists(), "no zip may be written")

    def test_finished_zip_is_read_back(self):
        # Even past the first check (here switched off), a zip holding a
        # drawdown file is caught when read back, and deleted.
        site = small_site(self.folder)
        output = self.folder / "package.zip"
        leaky = [(site / "index.html", "index.html"),
                 (site / "drawdown" / "engine" / "index.js", "Drawdown/engine/index.js")]
        with mock.patch.object(build_offline_zip, "site_files", return_value=leaky), \
                mock.patch.object(build_offline_zip, "refuse_drawdown"):
            with self.assertRaises(SystemExit) as stopped:
                build_quietly(site, output)
        self.assertIn("Drawdown/engine/index.js", str(stopped.exception))
        self.assertFalse(output.exists(), "the faulty zip must be deleted")

    def test_drawdown_paths(self):
        for path in ("drawdown", "drawdown/index.html", "Drawdown/x.js", "drawdown\\data\\a.json"):
            self.assertTrue(build_offline_zip.in_drawdown(path), path)
        for path in ("index.html", "drawdown.txt", "js/survey-drawdown.js", "data/drawdown/a.json", ""):
            self.assertFalse(build_offline_zip.in_drawdown(path), path)


# ---- 4. The local servers' notice ---------------------------------------------------------------

class ServerNoticeTests(unittest.TestCase):
    """serve_offline.py on a site folder without drawdown/ (as in the zip)."""

    @classmethod
    def setUpClass(cls):
        cls.folder = Path(tempfile.mkdtemp())
        (cls.folder / "index.html").write_text("<!doctype html><title>Hub</title>", encoding="utf-8")
        cls.server = serve_offline.make_server(cls.folder, 0, offline_copy=True)
        cls.port = cls.server.server_address[1]
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        shutil.rmtree(cls.folder, ignore_errors=True)

    def ask(self, path, method="GET", headers=None, port=None):
        connection = http.client.HTTPConnection("127.0.0.1", port or self.port, timeout=10)
        try:
            connection.request(method, path, headers=headers or {})
            response = connection.getresponse()
            return response.status, {k.lower(): v for k, v in response.getheaders()}, response.read()
        finally:
            connection.close()

    def assert_notice(self, path):
        status, headers, body = self.ask(path)
        self.assertEqual(status, 404, path)
        self.assertTrue(headers["content-type"].startswith("text/html"), path)
        self.assertEqual(headers["content-security-policy"], serve_offline.DRAWDOWN_NOTICE_POLICY, path)
        self.assertEqual(body.decode("utf-8"), serve_offline.DRAWDOWN_NOTICE, path)

    def test_notice_text(self):
        notice = serve_offline.DRAWDOWN_NOTICE
        self.assertEqual(serve_offline.DRAWDOWN_DRAFT, hub_drawdown_sentence())
        self.assertEqual(serve_offline.DRAWDOWN_OFFLINE, OFFLINE_SENTENCE)
        self.assertIn(f'<p class="draft">{hub_drawdown_sentence()}</p>', notice)
        self.assertIn(f'<p class="lead">{OFFLINE_SENTENCE}</p>', notice)
        self.assertIn("<h1>Drawdown (draft)</h1>", notice)
        self.assertIn('<a href="/index.html">', notice)
        self.assertTrue(notice.isascii())

    def test_drawdown_addresses_get_the_notice(self):
        for path in ("/drawdown/index.html", "/drawdown/", "/drawdown", "/drawdown/index.html?from=survey",
                     "/drawdown/engine/index.js", "/drawdown/data/values/county_values.json",
                     "/Drawdown/index.html", "/%64rawdown/index.html", "/x/../drawdown/methods.html"):
            self.assert_notice(path)

    def test_notice_headers_only(self):
        status, headers, body = self.ask("/drawdown/index.html", method="HEAD")
        self.assertEqual(status, 404)
        self.assertEqual(headers["content-length"], str(len(serve_offline.DRAWDOWN_NOTICE.encode("utf-8"))))
        self.assertEqual(body, b"")

    def test_other_missing_files_stay_a_plain_404(self):
        for path in ("/nothing.js", "/drawdown.html", "/data/drawdown/x.json"):
            status, _, body = self.ask(path)
            self.assertEqual(status, 404, path)
            self.assertNotIn(b"Drawdown (draft)", body, path)

    def test_hub_still_served(self):
        status, _, body = self.ask("/index.html")
        self.assertEqual(status, 200)
        self.assertIn(b"<title>Hub</title>", body)

    def test_repository_copy_serves_drawdown_files(self):
        # In the repository, site/drawdown/ is present: its files are handed
        # out as usual, so the server still helps try Plate 8 on a laptop.
        site = small_site(self.folder / "with-drawdown")
        server = serve_offline.make_server(site, 0)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            status, _, body = self.ask("/drawdown/index.html", port=server.server_address[1])
            self.assertEqual(status, 200)
            self.assertIn(b"<title>Plate 8</title>", body)
            status, _, body = self.ask("/drawdown/missing.js", port=server.server_address[1])
            self.assertEqual(status, 404)
        finally:
            server.shutdown()
            server.server_close()

    def test_unpacked_zip_gives_the_notice(self):
        # End to end: build the package from a site with drawdown/, unpack
        # it, and start its own copy of the server.
        work = self.folder / "zip-end-to-end"
        output = build_quietly(small_site(work), work / "package.zip")
        with zipfile.ZipFile(output) as archive:
            archive.extractall(work / "unpacked")
        top = work / "unpacked" / build_offline_zip.TOP
        self.assertFalse((top / "site" / "drawdown").exists())
        server = serve_offline.make_server(top / "site", 0)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            status, _, body = self.ask("/drawdown/index.html", port=server.server_address[1])
            self.assertEqual(status, 404)
            self.assertIn(hub_drawdown_sentence().encode("utf-8"), body)
            self.assertIn(OFFLINE_SENTENCE.encode("utf-8"), body)
        finally:
            server.shutdown()
            server.server_close()
        # The package's own copy of the server holds the same notice.
        packaged = (top / "server" / "serve_offline.py").read_text(encoding="utf-8")
        self.assertIn("def send_drawdown_notice", packaged)


class PowerShellNoticeTests(unittest.TestCase):
    """serve_offline.ps1, read as text (PowerShell is not needed to run these)."""

    def setUp(self):
        self.script = (OFFLINE / "serve_offline.ps1").read_text(encoding="utf-8")

    def test_same_notice_as_the_python_server(self):
        match = re.search(r"\$drawdownNotice = @'\r?\n(.*?)\r?\n'@", self.script, re.S)
        self.assertIsNotNone(match, "serve_offline.ps1 has no $drawdownNotice here-string")
        self.assertEqual(match.group(1).replace("\r\n", "\n") + "\n", serve_offline.DRAWDOWN_NOTICE)
        policy = re.search(r'\$drawdownPolicy = "([^"]+)"', self.script).group(1)
        self.assertEqual(policy, serve_offline.DRAWDOWN_NOTICE_POLICY)

    def test_notice_is_sent_for_missing_drawdown_files_before_the_plain_404(self):
        answer = self.script[self.script.index("function Send-Answer"):]
        notice_branch = answer.index("Send-DrawdownNotice $request $response")
        plain_404 = answer.index("$response.StatusCode = 404")
        self.assertLess(notice_branch, plain_404)
        self.assertRegex(answer, r"\(Test-Drawdown \$path\) -and -not \[System\.IO\.File\]::Exists\(\$full\)")
        sender = self.script[self.script.index("function Send-DrawdownNotice"):self.script.index("function Send-Answer")]
        self.assertIn("$response.StatusCode = 404", sender)
        self.assertIn("'text/html; charset=utf-8'", sender)
        self.assertIn("Content-Security-Policy", sender)
        tester = self.script[self.script.index("function Test-Drawdown"):]
        self.assertIn("-ieq '/drawdown'", tester.splitlines()[1])
        self.assertIn("StartsWith('/drawdown/'", tester.splitlines()[1])

    def test_plain_ascii(self):
        self.assertTrue(self.script.isascii(), "serve_offline.ps1 must be plain ASCII for Windows tools")


# ---- 5. What the READMEs say --------------------------------------------------------------------

class ReadmeTests(unittest.TestCase):

    def test_offline_readme_for_the_person_using_the_copy(self):
        text = plain((OFFLINE / "README-OFFLINE.txt").read_text(encoding="utf-8"))
        self.assertIn("Drawdown and the drawdown section of the Site survey need an internet connection", text)
        self.assertIn(OFFLINE_SENTENCE, text)
        self.assertIn(hub_drawdown_sentence(), text)

    def test_maintainer_readme(self):
        text = plain((OFFLINE / "README.md").read_text(encoding="utf-8"))
        self.assertIn("Drawdown and the drawdown section of the Site survey need an internet connection", text)
        self.assertIn("leaves out `site/drawdown/` whole", text)
        self.assertIn(OFFLINE_SENTENCE, text)
        self.assertIn(hub_drawdown_sentence(), text)

    def test_no_em_dash(self):
        for name in ("README.md", "README-OFFLINE.txt", "serve_offline.py", "serve_offline.ps1", "build_offline_zip.py"):
            self.assertNotIn("\u2014", (OFFLINE / name).read_text(encoding="utf-8"), name)
        self.assertNotIn("\u2014", service_worker())


if __name__ == "__main__":
    unittest.main()
