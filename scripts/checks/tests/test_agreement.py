"""agreement: every full page under site/ needs the box, its stylesheet, the version key and the noscript notice."""

from . import helpers


class Agreement(helpers.CheckCase):

    def test_clean_copy_passes(self):
        self.assertAnswer("agreement", "PASS", contains=["5 of 5 pages"])

    def test_page_without_the_box_script(self):
        self.replace("site/report.html", '<script src="js/agreement.js"></script>', "")
        self.assertAnswer("agreement", "FAIL", contains=["site/report.html: missing the agreement.js script"])

    def test_page_without_the_stylesheet(self):
        self.replace("site/packet/packet.html", '<link rel="stylesheet" href="../css/agreement.css">', "")
        self.assertAnswer("agreement", "FAIL", contains=["site/packet/packet.html: missing the agreement.css stylesheet"])

    def test_page_without_the_version_key(self):
        self.replace("site/drawdown/methods.html", '<script src="../js/draft.js"></script>', "")
        self.assertAnswer("agreement", "FAIL", contains=["missing the draft.js script (it holds the version key)"])

    def test_version_key_loaded_too_late(self):
        self.replace("site/drawdown/index.html", '<script src="../js/draft.js"></script>\n<script src="../js/agreement.js"></script>',
                     '<script src="../js/agreement.js"></script>\n<script src="../js/draft.js"></script>')
        self.assertAnswer("agreement", "FAIL", contains=["draft.js before agreement.js"])

    def test_page_without_the_noscript_notice(self):
        self.replace("site/index.html", f'<noscript><p class="agree-noscript">{helpers.SITE}</p></noscript>', "")
        self.assertAnswer("agreement", "FAIL", contains=['site/index.html: missing the <noscript> notice'])

    def test_noscript_notice_in_other_words(self):
        self.replace("site/index.html", f'<p class="agree-noscript">{helpers.SITE}</p>', '<p class="agree-noscript">Draft site.</p>')
        self.assertAnswer("agreement", "FAIL", contains=["in the words of HubDraft.SITE"])

    def test_a_new_page_is_found_and_checked(self):
        self.write("site/drawdown/print.html", "<!doctype html>\n<html><head><title>Print</title></head><body><p>Sheet</p></body></html>\n")
        self.assertAnswer("agreement", "FAIL", contains=["site/drawdown/print.html: missing the agreement.js script"])

    def test_vendor_fixture_and_fragment_pages_are_left_out(self):
        bare = "<!doctype html>\n<html><body>Not ours</body></html>\n"
        self.write("site/vendor/leaflet/demo.html", bare)
        self.write("site/drawdown/engine/tests/fixtures/page.html", bare)
        self.write("site/drawdown/tools/preview.html", bare)
        self.write("site/drawdown/parts/legend.html", "<div class='legend'>A piece of a page</div>\n")
        self.assertAnswer("agreement", "PASS", contains=["5 of 5 pages"])

    def test_box_without_its_storage_key(self):
        self.write("site/js/agreement.js", 'var VERSION = window.HubDraft.AGREEMENT_VERSION;\nvar BUTTON = "I agree";\n')
        self.assertAnswer("agreement", "FAIL", contains=['"wdh-agreement" key'])

    def test_empty_version(self):
        self.replace("site/js/draft.js", 'AGREEMENT_VERSION: "test.1"', 'AGREEMENT_VERSION: ""')
        self.assertAnswer("agreement", "FAIL", contains=["AGREEMENT_VERSION (the agreement's version key) is missing or empty"])
