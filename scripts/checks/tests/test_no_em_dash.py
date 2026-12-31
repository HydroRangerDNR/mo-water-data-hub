"""no-em-dash: an em dash in the site's own text or the docs fails, in any form; public source data are listed."""

from . import helpers

D = helpers.EM_DASH


class NoEmDash(helpers.CheckCase):

    def test_clean_copy_passes_and_lists_source_data(self):
        self.assertAnswer("no-em-dash", "PASS", contains=["site/data/dams.geojson (1)", "listed, not failed"])

    def test_character_in_a_script(self):
        self.write("site/js/views/lakes.js", f'const title = "Lakes {D} today";\n')
        self.assertAnswer("no-em-dash", "FAIL", contains=["site/js/views/lakes.js:1: an em dash"])

    def test_entity_in_a_page(self):
        self.replace("site/report.html", "Back</a>", "Back &mdash; to the survey</a>")
        self.assertAnswer("no-em-dash", "FAIL", contains=["the entity &mdash;"])

    def test_numeric_entity_in_markdown(self):
        self.write("docs/HOW_TO_RUN.md", "# How to run\n\n## Start here\n\nOpen it &#8212; then wait.\n")
        self.assertAnswer("no-em-dash", "FAIL", contains=["docs/HOW_TO_RUN.md:5"])

    def test_escape_in_authored_json(self):
        self.write("site/drawdown/data/notes/notes.json", '{"notes": [{"id": "a", "text": "Rock \\u2014 and water"}]}\n')
        self.assertAnswer("no-em-dash", "FAIL", contains=["site/drawdown/data/notes/notes.json:1"])

    def test_escape_in_a_javascript_string(self):
        self.write("site/drawdown/js/site/words.js", 'export const join = (a, b) => `${a} \\u2014 ${b}`;\n')
        self.assertAnswer("no-em-dash", "FAIL", contains=["a \\u2014 escape in a string"])

    def test_escape_in_css_content(self):
        self.write("site/css/plates/lakes.css", '.lake::before { content: "\\2014"; }\n')
        self.assertAnswer("no-em-dash", "FAIL", contains=["site/css/plates/lakes.css:1"])

    def test_escape_that_only_replaces_is_allowed(self):
        # site/js/format.js in the clean copy already replaces an em dash with a regular expression.
        self.write("site/drawdown/js/lib/names.js",
                   '// Names like "North \\u2014 South" come from public records.\n'
                   'export const plain = (t) => t.split("\\u2014").join(", ");\n')
        self.assertAnswer("no-em-dash", "PASS")

    def test_character_in_the_readme(self):
        self.replace("README.md", "A test copy.", f"A test copy {D} for checks.")
        self.assertAnswer("no-em-dash", "FAIL", contains=["README.md:3"])

    def test_drawdown_source_records_are_listed(self):
        self.write("site/drawdown/data/wells/8_15.json", f'{{"rows": [["Field {D} Well 2", 38.1, -94.2]]}}\n')
        self.assertAnswer("no-em-dash", "PASS", contains=["site/drawdown/data/wells/8_15.json (1)"])

    def test_vendor_tests_and_tools_are_left_out(self):
        self.write("site/vendor/leaflet/leaflet.js", f"// {D}\n")
        self.write("site/drawdown/engine/tests/names.test.js", f'const input = "A {D} B";\n')
        self.write("site/drawdown/tools/sweep_report.md", f"Problems {D} none.\n")
        self.assertAnswer("no-em-dash", "PASS")

    def test_other_public_documents(self):
        self.write("DESIGN.md", f"# Design\n\nPlates {D} numbered.\n")
        self.write("offline/README-OFFLINE.txt", f"Start it {D} then wait.\n")
        self.write("pipeline/tests/fixtures/sample.md", f"A {D} B\n")
        self.assertAnswer("no-em-dash", "FAIL", contains=["DESIGN.md:3", "offline/README-OFFLINE.txt:1"])
        self.assertNotIn("sample.md", self.run_check("no-em-dash")[1])
