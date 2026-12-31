"""offline-exclusions: a service worker or an offline package that keeps Plate 8 fails."""

import unittest

from . import helpers

# A worker that saves every answer, Plate 8 included, without listing a drawdown file anywhere.
SAVES_EVERYTHING = helpers.GOOD_SW.replace('  if (path === "drawdown" || path.startsWith("drawdown/")) return;\n', "")
# A builder that packs the whole site, drawdown/ included.
PACKS_EVERYTHING = helpers.GOOD_BUILDER.replace(' and not relative.startswith("drawdown/")', "")


class OfflineExclusions(helpers.CheckCase):

    def setUp(self):
        super().setUp()
        self.write("site/drawdown/data/grid/0_21.json", "{}\n")

    def test_clean_copy_passes(self):
        expected = "copies saved when sw.js was run" if helpers.NODE else "files in the offline package"
        self.assertAnswer("offline-exclusions", "PASS", contains=[expected, "None under drawdown/."])

    def test_drawdown_file_in_the_install_list(self):
        self.replace("site/sw.js", '"js/agreement.js"]', '"js/agreement.js", "drawdown/js/main.js"]')
        self.assertAnswer("offline-exclusions", "FAIL", contains=["APP_FILES lists drawdown/js/main.js"])

    @unittest.skipUnless(helpers.NODE, "Node.js is not installed here")
    def test_worker_that_saves_drawdown_answers(self):
        self.write("site/sw.js", SAVES_EVERYTHING)
        self.assertAnswer("offline-exclusions", "FAIL", contains=["saved drawdown/index.html in its wdh-app-test cache"])

    @unittest.skipUnless(helpers.NODE, "Node.js is not installed here")
    def test_worker_that_breaks(self):
        self.write("site/sw.js", 'self.addEventListener("install", () => { throw new Error("planted"); });\nundefinedFunction();\n')
        self.assertAnswer("offline-exclusions", "FAIL", contains=["could not be run in the stand-in browser"])

    def test_package_with_drawdown(self):
        self.write("offline/build_offline_zip.py", PACKS_EVERYTHING)
        self.assertAnswer("offline-exclusions", "FAIL", contains=["the offline package holds Missouri-Water-Data-Hub/site/drawdown/"])

    def test_package_builder_that_fails(self):
        self.write("offline/build_offline_zip.py", "raise SystemExit('planted: no site here')\n")
        self.assertAnswer("offline-exclusions", "FAIL", contains=["did not build the offline package"])
