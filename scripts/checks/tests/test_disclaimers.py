"""disclaimers: every place the brief names must carry its DRAFT notice, word for word."""

from . import helpers

S = helpers.DRAWDOWN


class Disclaimers(helpers.CheckCase):

    def test_clean_copy_passes(self):
        self.assertAnswer("disclaimers", "PASS")

    def test_hub_sentence_changed(self):
        self.replace("site/js/draft.js", "Its results are not to be used for any purpose yet.", "Its results are not to be used for any purpose.")
        self.assertAnswer("disclaimers", "FAIL", contains=["HubDraft.DRAWDOWN is not the exact drawdown sentence"])

    def test_tool_sentence_changed(self):
        self.replace("site/drawdown/js/lib/draft.js", "built and checked", "built and tested")
        self.assertAnswer("disclaimers", "FAIL", contains=["DRAWDOWN_DRAFT is not the exact drawdown sentence"])

    def test_plate_8_band_missing(self):
        self.replace("site/drawdown/index.html", '<p class="draft" id="draft"></p>', "")
        self.assertAnswer("disclaimers", "FAIL", contains=["no DRAFT band"])

    def test_plate_8_shell_does_not_write_the_band(self):
        self.write("site/drawdown/js/main.js", 'import { head } from "./report/sheets.js";\n')
        self.assertAnswer("disclaimers", "FAIL", contains=["does not write DRAWDOWN_DRAFT"])

    def test_section_7_4_without_the_sentence(self):
        self.write("site/js/survey-drawdown.js", "const draft = window.HubDraft.SITE;\n")
        self.assertAnswer("disclaimers", "FAIL", contains=["section 7.4 does not show HubDraft.DRAWDOWN"])

    def test_tool_report_without_the_sentence(self):
        self.write("site/drawdown/js/report/sheets.js", "export const head = () => '';\n")
        self.assertAnswer("disclaimers", "FAIL", contains=["no report script imports DRAWDOWN_DRAFT"])

    def test_survey_report_without_the_sentence(self):
        self.write("site/js/report.js", "const sheetDraft = '';\n")
        self.assertAnswer("disclaimers", "FAIL", contains=["the survey report"])

    def test_packet_without_the_sentence(self):
        self.replace("site/packet/packet.html", f"<p>{S}</p>", "<p>Review packet.</p>")
        self.assertAnswer("disclaimers", "FAIL", contains=["review packet page does not carry"])

    def test_methods_page_without_the_sentence(self):
        self.replace("site/drawdown/methods.html", f"<p>{S}</p>", "<p>Methods.</p>")
        self.assertAnswer("disclaimers", "FAIL", contains=["the methods page does not carry"])

    def test_sentence_split_by_tags_still_counts(self):
        self.replace("site/drawdown/methods.html", f"<p>{S}</p>", "<p><b>DRAFT.</b> " + S[len("DRAFT. "):] + "</p>")
        self.assertAnswer("disclaimers", "PASS")

    def test_near_copy_elsewhere(self):
        self.write("site/drawdown/js/notes/notes.js",
                   'export const band = "DRAFT. This drawdown tool is still being built and checked. Do not use it.";\n')
        self.assertAnswer("disclaimers", "FAIL", contains=["site/drawdown/js/notes/notes.js:1: a changed or partial copy"])

    def test_near_copy_in_the_docs(self):
        self.write("docs/METHODS_DRAWDOWN.md", "# Methods\n\nDRAFT. This drawdown tool is still being built and checked.\n")
        self.assertAnswer("disclaimers", "FAIL", contains=["docs/METHODS_DRAWDOWN.md:3"])

    def test_readme_without_draft(self):
        self.replace("README.md", "DRAFT. A test copy.", "A test copy.")
        self.assertAnswer("disclaimers", "FAIL", contains=["README.md: no DRAFT label"])

    def test_binding_without_draft(self):
        self.replace("site/index.html", '<span class="at-draft">Draft</span>', "")
        # The plate index in the header still has "8 Drawdown Draft"; take that tag away too.
        self.replace("site/index.html", "8 Drawdown <span>Draft</span>", "8 Drawdown")
        self.assertAnswer("disclaimers", "FAIL", contains=["the binding (<header>) has no Draft label"])

    def test_footer_without_draft(self):
        self.write("site/js/shell.js", "// The colophon is left empty.\n")
        self.assertAnswer("disclaimers", "FAIL", contains=["the footer has no DRAFT line"])

    def test_footer_with_written_draft(self):
        self.write("site/js/shell.js", "// The colophon is written in the page.\n")
        self.replace("site/index.html", '<p id="site-draft"></p>', f"<p>{helpers.SITE}</p>")
        self.assertAnswer("disclaimers", "PASS")

    def test_about_without_draft(self):
        self.write("site/js/views/about.js", "const label = 'About the data';\n")
        self.assertAnswer("disclaimers", "FAIL", contains=["the About plate has no DRAFT label"])
