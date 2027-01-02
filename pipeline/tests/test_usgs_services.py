"""
Checks that the project reads USGS water data only from the present service,
the Water Data APIs at api.waterdata.usgs.gov.

  addresses - no file of the project holds the address of a USGS service that
              is closed or closing (WaterServices closes February 22, 2027).
              The name "WaterServices" may stay where a document says which
              data once came from it.
  asking    - the tool that downloads the observation wells' full records,
              site/drawdown/tools/make_normal.py, asks again when USGS drops
              the connection or cuts a reply short, waits when USGS says "too
              many requests", and follows the service's next-page links
  in step   - the drought levels were made from the observation-well files
              that are published beside them
"""

import contextlib
import email.message
import http.client
import importlib.util
import io
import json
import ssl
import subprocess
import sys
import unittest
import urllib.error
from unittest import mock

from pipeline.common import REPO_ROOT
from pipeline.tests.helpers import load

TOOL = REPO_ROOT / "site" / "drawdown" / "tools" / "make_normal.py"

# Written in two parts, so that this file does not find itself.
CLOSING_ADDRESSES = ("water" + "services.usgs.gov", "nwis.water" + "data.usgs.gov", "water" + "data.usgs.gov/nwis")
# Files leaving the project soon, which may still name one: none.
LEAVING = ()


class TestAddresses(unittest.TestCase):

    def test_no_address_of_a_closing_usgs_service(self):
        if not (REPO_ROOT / ".git").exists():
            self.skipTest("this copy of the project is not a Git repository, so its files cannot be listed")
        words = [part for address in CLOSING_ADDRESSES for part in ("-e", address)]
        search = subprocess.run(
            ["git", "-C", str(REPO_ROOT), "grep", "--untracked", "-n", "-I", "-i", "-F", *words,
             "--", ".", *(f":(exclude){path}" for path in LEAVING)],
            capture_output=True, text=True)
        self.assertIn(search.returncode, (0, 1), search.stderr)  # 0 found some, 1 found none, more is a fault
        found = [line[:200] for line in search.stdout.splitlines()]
        self.assertEqual(found, [], "These lines point to a USGS service that is closed or closing")


def open_tool():
    """
    make_normal.py as a module. Its download step uses only Python's standard
    library; the packages its second step needs are not installed everywhere
    the tests run, so empty stand-ins take their place here.
    """
    stand_ins = {name: mock.MagicMock() for name in ("numpy", "scipy", "scipy.stats")}
    spec = importlib.util.spec_from_file_location("make_normal_under_test", TOOL)
    module = importlib.util.module_from_spec(spec)
    with mock.patch.dict(sys.modules, stand_ins), mock.patch.object(sys, "dont_write_bytecode", True):
        spec.loader.exec_module(module)
    return module


class CutShort(io.BytesIO):
    """A reply that stops before its end, the way Python reports it."""

    def read(self, *_):
        raise http.client.IncompleteRead(b'{"features": [')


def record(well, day, value, marks=None):
    return {"properties": {"monitoring_location_id": well, "time": day, "value": value, "statistic_id": "00003",
                           "time_series_id": "s1", "approval_status": "Approved", "qualifier": marks}}


class TestAsking(unittest.TestCase):

    def setUp(self):
        self.tool = open_tool()

    def http_error(self, code, retry_after=None):
        headers = email.message.Message()
        if retry_after:
            headers["Retry-After"] = retry_after
        error = urllib.error.HTTPError("https://x.test/u", code, "planted", headers, None)
        self.addCleanup(error.close)
        return error

    def run_with(self, replies, question):
        """Answers the tool's requests from a list; gives (result, addresses asked, seconds waited)."""
        replies, asked, waits = list(replies), [], []

        def answer(request, timeout):
            asked.append(request.full_url)
            reply = replies.pop(0)
            if isinstance(reply, Exception):
                raise reply
            return reply if isinstance(reply, io.BytesIO) else io.BytesIO(json.dumps(reply).encode())

        with mock.patch("urllib.request.urlopen", answer), mock.patch("time.sleep", waits.append), \
                contextlib.redirect_stdout(io.StringIO()):
            return question(self.tool), asked, waits

    def test_asks_again_after_a_broken_reply(self):
        broken = {
            "connection closed without a reply": http.client.RemoteDisconnected("closed"),
            "connection reset": ConnectionResetError("reset"),
            "secure connection cut": ssl.SSLEOFError("cut"),
            "reply cut short": CutShort(),
            "half a JSON text": io.BytesIO(b'{"features": ['),
            "text cut inside a letter": io.BytesIO('{"name": "\u00e9'.encode()[:-1]),
            "no connection": urllib.error.URLError("unreachable"),
            "too slow": TimeoutError("slow"),
            "USGS fault 503": self.http_error(503),
        }
        for name, fault in broken.items():
            with self.subTest(name):
                result, asked, waits = self.run_with([fault, {"good": 1}], lambda tool: tool.ask("https://x.test/u"))
                self.assertEqual(result, {"good": 1})
                self.assertEqual(len(asked), 2)
                self.assertEqual(waits, [20])

    def test_stops_after_four_broken_replies(self):
        with self.assertRaisesRegex(RuntimeError, "USGS did not answer"):
            self.run_with([ConnectionResetError("reset")] * 4, lambda tool: tool.ask("https://x.test/u"))

    def test_a_wrong_address_is_not_asked_twice(self):
        for code in (400, 404):
            with self.subTest(code), self.assertRaises(urllib.error.HTTPError):
                self.run_with([self.http_error(code)], lambda tool: tool.ask("https://x.test/u"))

    def test_waits_as_long_as_usgs_asks(self):
        busy = self.http_error(429, retry_after="399")
        result, asked, waits = self.run_with([busy, {"good": 1}], lambda tool: tool.ask("https://x.test/u"))
        self.assertEqual((result, len(asked), waits), ({"good": 1}, 2, [404]))

    def test_a_late_page_that_breaks_does_not_lose_the_wells(self):
        first = {"features": [record("A-1", "2020-01-01", "1.5")],
                 "links": [{"rel": "next", "href": "https://x.test/page2"}]}
        last = {"features": [record("A-2", "2020-01-02", None, ["EQUIP"])], "links": []}
        rows, asked, _ = self.run_with([first, CutShort(), last], lambda tool: tool.daily_records(["A-1", "A-2", "A-3"]))
        self.assertEqual(rows, {"A-1": [["2020-01-01", "1.5", "00003", "s1", "Approved", None]],
                                "A-2": [["2020-01-02", None, "00003", "s1", "Approved", ["EQUIP"]]],
                                "A-3": []})
        self.assertTrue(asked[0].startswith("https://api.waterdata.usgs.gov/ogcapi/v1/collections/daily/items?"))
        self.assertEqual(asked[1:], ["https://x.test/page2"] * 2)


class TestInStep(unittest.TestCase):

    def test_drought_levels_come_from_the_published_well_files(self):
        """make_drought_levels.mjs reads make_normal.py's files, so the two are rebuilt together."""
        wells = load("../drawdown/data/normal/index.json")
        drought = load("../drawdown/data/drought/levels.json")["drought"]
        self.assertEqual(
            (drought["normal_made"], drought["newest_reading"], drought["wells_read"]),
            (wells["made"], wells["newest_reading"], len(wells["wells"])),
            "Run site/drawdown/tools/make_drought_levels.mjs after make_normal.py")


if __name__ == "__main__":
    unittest.main()
