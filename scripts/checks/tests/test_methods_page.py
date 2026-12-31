"""methods-page: a stale methods page, or no page maker, fails."""

from . import helpers


class MethodsPage(helpers.CheckCase):

    def test_up_to_date(self):
        self.assertAnswer("methods-page", "PASS", contains=["The page is up to date."])

    def test_stale_page(self):
        self.write("scripts/make_methods_page.py",
                   "import sys\nprint('site/drawdown/methods.html is older than docs/METHODS_DRAWDOWN.md')\nsys.exit(1)\n")
        self.assertAnswer("methods-page", "FAIL", contains=["--check failed (exit 1)", "is older than"])

    def test_check_option_is_passed(self):
        self.write("scripts/make_methods_page.py", "import sys\nsys.exit(0 if sys.argv[1:] == ['--check'] else 3)\n")
        self.assertAnswer("methods-page", "PASS")

    def test_page_maker_missing(self):
        (self.root / "scripts/make_methods_page.py").unlink()
        self.assertAnswer("methods-page", "FAIL", contains=["scripts/make_methods_page.py is missing"])

    def test_source_missing(self):
        (self.root / "docs/METHODS_DRAWDOWN.md").unlink()
        self.assertAnswer("methods-page", "FAIL", contains=["docs/METHODS_DRAWDOWN.md is missing"])
