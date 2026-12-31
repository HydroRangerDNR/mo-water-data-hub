"""file-size: a file over 95 MB, anything in private/, or a workbook fails, also when only in an unpushed commit."""

import shutil
import subprocess
import unittest

from . import helpers

GIT = shutil.which("git")
OVER_LIMIT = 95 * 1000 * 1000 + 1


class FileSize(helpers.CheckCase):

    def big_file(self, name):
        # A sparse file: 95 MB plus one byte, without writing 95 MB to the disk.
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(path, "wb") as handle:
            handle.truncate(OVER_LIMIT)
        return path

    def test_clean_copy_passes(self):
        self.assertAnswer("file-size", "PASS", contains=["None over 95 MB"])

    def test_file_over_95_mb(self):
        self.big_file("site/drawdown/data/huge.json")
        self.assertAnswer("file-size", "FAIL", contains=["site/drawdown/data/huge.json is 95.0 MB, over the 95 MB limit"])

    def test_file_from_private(self):
        self.write("site/drawdown/private/science_review.md", "Internal notes.\n")
        self.assertAnswer("file-size", "FAIL", contains=["site/drawdown/private/science_review.md is in a private/ folder"])

    def test_workbook(self):
        self.write("ref/county_workbook.xlsx", "not really a workbook")
        self.assertAnswer("file-size", "FAIL", contains=["ref/county_workbook.xlsx is a spreadsheet workbook"])

    def test_names_that_only_contain_private_pass(self):
        self.write("site/drawdown/js/privateish.js", "export const x = 1;\n")
        self.write("docs/private-wells.md", "# Private wells\n\nPublic notes about private wells.\n")
        self.assertAnswer("file-size", "PASS")


@unittest.skipUnless(GIT, "git is not installed here")
class FileSizeHistory(FileSize):
    """The same rules for files in commits that are not on GitHub yet."""

    def git(self, *args):
        subprocess.run(["git", "-C", str(self.root), *args], check=True, capture_output=True,
                       env=self.env(GIT_AUTHOR_NAME="Test", GIT_AUTHOR_EMAIL="test@example.test",
                                    GIT_COMMITTER_NAME="Test", GIT_COMMITTER_EMAIL="test@example.test"))

    def setUp(self):
        super().setUp()
        self.git("init", "-q")
        self.git("add", "-A")
        self.git("commit", "-q", "-m", "clean copy")

    def test_workbook_committed_then_deleted(self):
        self.write("county_workbook.xlsx", "not really a workbook")
        self.git("add", "-f", "county_workbook.xlsx")
        self.git("commit", "-q", "-m", "add")
        self.git("rm", "-q", "county_workbook.xlsx")
        self.git("commit", "-q", "-m", "remove")
        self.assertAnswer("file-size", "FAIL", contains=["county_workbook.xlsx (in a commit not yet on GitHub) is a spreadsheet workbook"])

    def test_big_file_committed_then_deleted(self):
        self.big_file("big.bin")
        self.git("add", "big.bin")
        self.git("commit", "-q", "-m", "add")
        self.git("rm", "-q", "big.bin")
        self.git("commit", "-q", "-m", "remove")
        self.assertAnswer("file-size", "FAIL", contains=["big.bin (in a commit not yet on GitHub) is 95.0 MB"])

    def test_ignored_files_are_not_counted(self):
        self.write(".gitignore", "*.xlsx\n")
        self.write("county_workbook.xlsx", "kept on this computer only")
        self.assertAnswer("file-size", "PASS")
