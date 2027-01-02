"""links: broken file links, links from "/", missing anchors, broken imports and differing plate lists fail."""

import tempfile

from . import helpers


class Links(helpers.CheckCase):

    def test_clean_copy_passes(self):
        self.assertAnswer("links", "PASS", contains=["4 plates in each plate list", "lychee not run"])

    def test_missing_script(self):
        self.replace("site/report.html", '<script src="js/report.js"></script>', '<script src="js/reports.js"></script>')
        self.assertAnswer("links", "FAIL", contains=["site/report.html", "js/reports.js points to site/js/reports.js, which does not exist"])

    def test_link_from_the_top_of_the_web_site(self):
        self.replace("site/report.html", 'href="index.html#/survey"', 'href="/index.html#/survey"')
        self.assertAnswer("links", "FAIL", contains=["starts with /"])

    def test_link_that_leaves_the_site(self):
        self.replace("site/report.html", 'href="index.html#/survey"', 'href="../README.md"')
        self.assertAnswer("links", "FAIL", contains=["leads outside site/"])

    def test_missing_anchor(self):
        self.replace("site/index.html", '<a href="#main">Skip</a>', '<a href="#content">Skip</a>')
        self.assertAnswer("links", "FAIL", contains=['no id="content" in site/index.html'])

    def test_screen_addresses_are_not_anchors(self):
        self.replace("site/report.html", 'href="index.html#/survey"', 'href="index.html#/survey?run=abc"')
        self.assertAnswer("links", "PASS")

    def test_published_only_files_are_allowed(self):
        self.replace("site/report.html", "Back</a>", 'Back</a> <link rel="preload" href="basemap/missouri.pmtiles">')
        self.assertAnswer("links", "PASS")

    def test_broken_module_import(self):
        self.write("site/drawdown/js/report/sheets.js",
                   'import { DRAWDOWN_DRAFT } from "../lib/draft.js";\nimport { ring } from "../site/rings.js";\n'
                   'export const head = () => DRAWDOWN_DRAFT + ring;\n')
        self.assertAnswer("links", "FAIL", contains=["site/drawdown/js/report/sheets.js:2: imports ../site/rings.js"])

    def test_docs_link_to_a_missing_file(self):
        self.replace("README.md", "docs/HOW_TO_RUN.md#start-here", "docs/RUNNING.md")
        self.assertAnswer("links", "FAIL", contains=["README.md:5: docs/RUNNING.md points to docs/RUNNING.md, which does not exist"])

    def test_docs_link_to_a_missing_heading(self):
        self.replace("README.md", "#start-here", "#getting-started")
        self.assertAnswer("links", "FAIL", contains=["has no heading for #getting-started"])

    def test_docs_link_outside_the_repository(self):
        self.write("docs/HOW_TO_RUN.md", "# How to run\n\n## Start here\n\nSee [the notes](../../elsewhere/notes.md).\n")
        self.assertAnswer("links", "FAIL", contains=["points outside the repository"])

    def test_links_inside_code_are_not_checked(self):
        self.write("docs/HOW_TO_RUN.md", "# How to run\n\n## Start here\n\nRun `see [x](nowhere.md)` and:\n\n```\n[y](missing.md)\n```\n")
        self.assertAnswer("links", "PASS")

    def test_plate_named_differently_on_the_spine(self):
        self.replace("site/drawdown/index.html", "Site survey</a>", "Survey</a>")
        self.assertAnswer("links", "FAIL", contains=["the hub index has ('Site survey'", "the Plate 8 spine has ('Survey'"])
        # A number in front of a name is no difference: both lists are compared by name.
        self.replace("site/drawdown/index.html", ">Survey</a>", '><span class="no">7</span> Site survey</a>')
        self.assertAnswer("links", "PASS")

    def test_plate_missing_from_the_spine(self):
        self.replace("site/drawdown/index.html", '<a href="../index.html#/survey">Site survey</a>', "")
        self.assertAnswer("links", "FAIL", contains=["plate 2 of the lists differs"])

    def test_plate_pointing_somewhere_else(self):
        self.replace("site/drawdown/index.html", 'href="../index.html#/about"', 'href="../index.html#/overview"')
        self.assertAnswer("links", "FAIL", contains=["site/index.html#/about"])

    def test_spine_missing(self):
        self.replace("site/drawdown/index.html", '<a href="../index.html#/overview">Overview</a>', '<a href="../index.html">Hub</a>')
        self.assertAnswer("links", "FAIL", contains=["no plate spine"])

    def test_lychee_missing_on_ci(self):
        self.write(".github/scripts/check_links.sh", "exit 0\n")
        with tempfile.TemporaryDirectory() as empty:
            self.assertAnswer("links", "PASS", env=self.env(PATH=empty), contains=["lychee not installed here"])
            self.assertAnswer("links", "FAIL", env=self.env(PATH=empty, CI="true"), contains=["lychee is not installed on this CI runner"])
            self.assertAnswer("links", "PASS", env=self.env(PATH=empty, CI="true", CHECK_LYCHEE="0"), contains=["CHECK_LYCHEE=0"])
