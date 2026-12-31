"""
Shared parts of the checks in scripts/checks/ (run by scripts/check_all.sh).

Every check is a small script that looks at one thing and ends with one of
three answers:

    PASS  everything it looked at is right        (exit code 0)
    FAIL  something is wrong; the lines say what  (exit code 1)
    SKIP  it could not run here; the line says why (exit code 77)

A check prints its detail lines first and its one-line summary last, as
"PASS: ...", "FAIL: ..." or "SKIP: ...". check_all.sh reads the exit code for
the answer and the last line for the summary. A check that crashes exits 1,
so a broken check counts as a failure, never as a pass.

Every check takes --root DIR, the top folder of the repository to check
(default: this repository). The tests in scripts/checks/tests/ point --root at
small made-up repositories with one planted problem each.
"""

import argparse
import html
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from html.parser import HTMLParser
from pathlib import Path, PurePosixPath

HERE = Path(__file__).resolve().parent
REPO_TOP = HERE.parents[1]

EXIT_CODES = {"PASS": 0, "FAIL": 1, "SKIP": 77}

# Folders that hold other people's code, fonts or map pieces, or files that
# are not published: never scanned as the site's own text or pages.
NOT_OURS = ("vendor", "fonts", "basemap", "node_modules", "__pycache__", ".git")
# Test folders and the drawdown tool's developer tools. The publish step
# drops site/drawdown/tools/ and site/drawdown/engine/tests/ from the site.
NOT_PUBLISHED_PARTS = ("tests", "test", "fixtures")
NOT_PUBLISHED_PREFIXES = ("site/drawdown/tools/", "site/py/")


# ---------------------------------------------------------------- the report

class Report:
    """Collects what one check found and prints it in the shared format."""

    def __init__(self, name):
        self.name = name
        self.problems = []   # each one makes the check FAIL
        self.notes = []      # shown, but never change the answer

    def fail(self, text):
        self.problems.append(text)

    def note(self, text):
        self.notes.append(text)

    def finish(self, checked, ok="", skip=None):
        """
        Print everything and exit. checked: what was looked at (always shown);
        ok: words added only when the check passes; skip: a reason, when the
        check could not run.
        """
        for text in self.problems:
            print(f"- {text}")
        for text in self.notes:
            print(f"note: {text}")
        if self.problems:
            count = len(self.problems)
            status, summary = "FAIL", f"{count} problem{'s' if count != 1 else ''}. {checked}"
        elif skip:
            status, summary = "SKIP", skip
        else:
            status, summary = "PASS", f"{checked} {ok}"
        print(f"{status}: {' '.join(summary.split())}")
        sys.stdout.flush()
        sys.exit(EXIT_CODES[status])


def options(description, extra=None):
    """The command-line options every check takes, plus any extra ones."""
    parser = argparse.ArgumentParser(description=description)
    parser.add_argument("--root", default=str(REPO_TOP), help="top folder of the repository (default: this one)")
    if extra:
        extra(parser)
    args = parser.parse_args()
    args.root = Path(args.root).resolve()
    return args


def on_ci():
    """True on GitHub Actions (or another CI), where every tool must be present."""
    return bool(os.environ.get("CI") or os.environ.get("GITHUB_ACTIONS"))


def need_tool(report, tool, why):
    """
    The path of a program, or None. Missing on a maintainer's computer: the
    caller skips that part, saying so. Missing on CI: a failure, because the
    checks there must run in full.
    """
    path = shutil.which(tool)
    if path is None and on_ci():
        report.fail(f"{tool} is not installed on this CI runner; it is needed for {why}.")
    return path


# ---------------------------------------------------------------- files

def is_git_top(root):
    """True when root is the top folder of a Git repository."""
    try:
        top = subprocess.run(["git", "-C", str(root), "rev-parse", "--show-toplevel"],
                             capture_output=True, text=True, check=True).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        return False
    return Path(top).resolve() == Path(root).resolve()


def repo_files(root):
    """
    The files that are or could be committed, as POSIX paths from root:
    in a Git repository, the tracked files plus new files Git does not ignore
    (so a file about to be added is checked too); elsewhere (the tests' made-up
    repositories), every file. Deleted files are left out.
    """
    root = Path(root)
    if is_git_top(root):
        out = subprocess.run(["git", "-C", str(root), "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
                             capture_output=True, check=True).stdout.decode("utf-8", "surrogateescape")
        names = sorted({n for n in out.split("\0") if n})
        return [n for n in names if (root / n).is_file()]
    names = []
    for folder, dirs, files in os.walk(root):
        dirs[:] = [d for d in dirs if d not in (".git", "node_modules", "__pycache__")]
        for name in files:
            names.append((Path(folder) / name).relative_to(root).as_posix())
    return sorted(names)


def parts(path):
    return PurePosixPath(path).parts


def is_ours(path):
    """False for vendor code, fonts, map pieces and installed packages."""
    return not any(p in NOT_OURS for p in parts(path))


def is_published_site_file(path):
    """A file under site/ that the published website serves and that this project wrote or ships."""
    if not path.startswith("site/") or not is_ours(path):
        return False
    if path.startswith(NOT_PUBLISHED_PREFIXES):
        return False
    return not any(p in NOT_PUBLISHED_PARTS for p in parts(path)[:-1])


def read_text(path):
    """A file's text, or None when it is not UTF-8 text."""
    try:
        return Path(path).read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        return None


def line_of(text, index):
    return text.count("\n", 0, index) + 1


# ---------------------------------------------------------------- running tests

def run_unittest(root, start, timeout=1800, ids=()):
    """
    Run "python -m unittest discover -s START -t ." in root, in a separate
    Python, and return what happened as a dict (see unittest_json.py), or
    raise RuntimeError with the reason it could not run. ids: run only these
    test ids instead.
    """
    root = Path(root)
    with tempfile.TemporaryDirectory() as scratch:
        out = Path(scratch) / "result.json"
        proc = subprocess.run([sys.executable, str(HERE / "unittest_json.py"), start, str(root), str(out), *ids],
                              cwd=root, capture_output=True, text=True, timeout=timeout)
        if not out.is_file():
            tail = (proc.stdout + proc.stderr).strip().splitlines()[-5:]
            raise RuntimeError(f"the tests in {start} could not be run: " + " | ".join(tail))
        return json.loads(out.read_text(encoding="utf-8"))


def first_line(text, limit=200):
    """The last meaningful line of a traceback (the error itself), shortened."""
    lines = [l.strip() for l in (text or "").strip().splitlines() if l.strip()]
    if not lines:
        return ""
    line = lines[-1]
    return line if len(line) <= limit else line[: limit - 3] + "..."


def run_node_tests(report, folder, files=(), timeout=1800, name_pattern=None):
    """
    Run "node --test [files]" in folder with the TAP reporter and return
    (exit code, counts, failed test names with their errors). The caller
    has already checked that node is installed. name_pattern: run only the
    tests whose names match this JavaScript regular expression.
    """
    pattern = [f"--test-name-pattern={name_pattern}"] if name_pattern else []
    command = ["node", "--test", "--test-reporter=tap", *pattern, *files]
    proc = subprocess.run(command, cwd=folder, capture_output=True, text=True, timeout=timeout)
    counts, failed = parse_tap(proc.stdout)
    if proc.returncode != 0 and not failed:
        tail = (proc.stdout + proc.stderr).strip().splitlines()[-5:]
        failed.append(("node --test stopped", " | ".join(tail)))
    return proc.returncode, counts, failed


def js_pattern_for(names):
    """A JavaScript regular expression that matches exactly these test names."""
    escape = lambda text: re.sub(r"([.*+?^${}()|\[\]\\/])", r"\\\1", text)
    return "^(?:" + "|".join(escape(n) for n in names) + ")$"


def retry_timing_tests(report, folder, failed, timing_tests):
    """
    Tests that time a piece of work can fail once on a busy computer and pass
    on the next run, with no change to the code. When every failed test is one
    of timing_tests (name -> its test file), run just those again, once.
    Returns the failures that still stand: [] when the rerun passed (a note
    names each retried test), else the failures of the rerun. Any other
    failure is never retried, and a timing test that fails twice still fails.
    """
    if not failed or not all(name in timing_tests for name, _ in failed):
        return failed
    names = sorted({name for name, _ in failed})
    files = sorted({timing_tests[name] for name in names})
    code, counts, again = run_node_tests(report, folder, files, name_pattern=js_pattern_for(names))
    if code == 0 and not again and counts.get("pass", 0) >= len(names):
        for name in names:
            report.note(f"timing test passed on its one retry (it failed once, likely a busy computer): {name}")
        return []
    return again or failed


TAP_COUNT = re.compile(r"^# (tests|suites|pass|fail|cancelled|skipped|todo) (\d+)\s*$", re.M)
TAP_NOT_OK = re.compile(r"^(\s*)not ok \d+ - (.*?)\s*(#\s*(SKIP|TODO).*)?$")
TAP_ERROR = re.compile(r"^\s*error: ?(.*)$")


def parse_tap(text):
    """Counts from the summary at the end, and every failed test with its error line."""
    counts = {}
    for key, value in TAP_COUNT.findall(text):
        counts[key] = int(value)   # the last summary wins (the overall one comes last)
    failed = []
    lines = text.splitlines()
    for index, line in enumerate(lines):
        match = TAP_NOT_OK.match(line)
        if not match or match.group(4):
            continue
        error = ""
        for follow in lines[index + 1: index + 25]:
            if TAP_NOT_OK.match(follow) or re.match(r"^\s*ok \d+ - ", follow):
                break
            found = TAP_ERROR.match(follow)
            if found:
                error = found.group(1).strip().strip("'\"|>-").strip()
                break
        failed.append((match.group(2), error))
    return counts, failed


def node_summary(counts):
    keys = [("tests", "tests"), ("pass", "pass"), ("fail", "fail"), ("skipped", "skipped"), ("todo", "todo"), ("cancelled", "cancelled")]
    words = [f"{counts[k]} {w}" for k, w in keys if counts.get(k)]
    return ", ".join(words) if words else "no test counts were printed"


# ---------------------------------------------------------------- HTML pages

class PageParser(HTMLParser):
    """The parts of an HTML page the checks need: tags with attributes, ids, and the text and ids inside <header> and <footer>."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tags = []      # (tag, attrs dict, line)
        self.ids = set()
        self.sections = {"header": {"text": [], "ids": set()}, "footer": {"text": [], "ids": set()}}
        self._open = {"header": 0, "footer": 0}
        self.full = False

    def handle_starttag(self, tag, attrs):
        attrs = {k: (v if v is not None else "") for k, v in attrs}
        self.tags.append((tag, attrs, self.getpos()[0]))
        if tag == "html":
            self.full = True
        if tag in self._open:
            self._open[tag] += 1
        for key in ("id", "name"):
            if attrs.get(key) and (key == "id" or tag == "a"):
                self.ids.add(attrs[key])
                for kind, depth in self._open.items():
                    if depth:
                        self.sections[kind]["ids"].add(attrs[key])

    def handle_endtag(self, tag):
        if tag in self._open and self._open[tag]:
            self._open[tag] -= 1

    def handle_data(self, data):
        for kind, depth in self._open.items():
            if depth:
                self.sections[kind]["text"].append(data)

    def section_text(self, kind):
        return " ".join(" ".join(self.sections[kind]["text"]).split())


NOSCRIPT = re.compile(r"<noscript\b[^>]*>(.*?)</noscript\s*>", re.I | re.S)


def noscript_notices(text, css_class):
    """The text of every element with css_class inside a <noscript> of the page text."""
    found = []
    for block in NOSCRIPT.findall(text):
        for match in re.finditer(r"<(\w+)\b[^>]*\bclass\s*=\s*[\"'][^\"']*\b" + re.escape(css_class) +
                                 r"\b[^\"']*[\"'][^>]*>(.*?)</\1\s*>", block, re.I | re.S):
            words = re.sub(r"<[^>]+>", "", match.group(2))
            found.append(" ".join(html.unescape(words).split()))
    return found


def parse_page(path):
    """A PageParser fed with the page at path (None if it cannot be read)."""
    text = read_text(path)
    if text is None:
        return None
    parser = PageParser()
    parser.feed(text)
    parser.close()
    if re.match(r"\s*(<!--.*?-->\s*)*<!doctype html", text, re.I | re.S):
        parser.full = True
    return parser


def site_pages(root, files=None):
    """
    Every full HTML page the site publishes (has <!doctype html> or <html>),
    as POSIX paths from root: vendor code, fonts, map pieces, tests, test
    fixtures and the drawdown developer tools left out.
    """
    files = files if files is not None else repo_files(root)
    pages = []
    for name in files:
        if not name.endswith((".html", ".htm")) or not is_published_site_file(name):
            continue
        page = parse_page(Path(root) / name)
        if page is not None and page.full:
            pages.append(name)
    return pages


def resolve_link(page, target):
    """
    A link on page (a POSIX path from the repository top) as a POSIX path from
    the repository top, with its #part: ("site/css/x.css", ""). None for
    links to other websites, e-mail, data: and javascript: addresses.
    """
    target = html.unescape(target.strip())
    if not target or re.match(r"^[a-z][a-z0-9+.-]*:", target, re.I) or target.startswith("//"):
        return None
    path, _, fragment = target.partition("#")
    path = path.split("?", 1)[0]
    if not path:
        return page, fragment
    joined = os.path.normpath(os.path.join(os.path.dirname(page), path)).replace(os.sep, "/")
    return joined, fragment
