"""
links: the links in the site's pages and in the docs work, and the two tab lists match.

1. Every HTML page under site/ (vendor code, fonts, map pieces and tests left
   out): each link, stylesheet, script and image that points to a file of the
   site must exist. Links that start with "/" fail (the site is published in a
   sub-folder, so links must be relative), and so do links that leave site/.
   A "#name" link must find id="name" in its page; "#/..." addresses are the
   pages' own screens (read by their scripts), so only the page is checked.
   Files only the published site has (the background map, py/analysis/,
   data/history/) are allowed.
2. The ES modules of Drawdown and the packet (site/drawdown/, site/packet/):
   every relative import must name a file that exists.
3. README.md and docs/**/*.md: every relative link must point to a file in
   the repository, and a "#section" must be a heading of that file.
4. The hub's plate index (site/index.html) and Drawdown's spine
   (site/drawdown/index.html) list the same plates, names and places, in the
   same order.
5. When the lychee link checker is installed, .github/scripts/check_links.sh
   also runs (it checks web addresses too). Without lychee, parts 1 to 4 still
   run and the summary says lychee did not; on CI a missing lychee fails,
   unless CHECK_LYCHEE=0 says lychee runs in a job of its own.
"""

import os
import re
import subprocess
from html.parser import HTMLParser

import checklib

LINK_ATTRS = {"a": "href", "link": "href", "script": "src", "img": "src", "iframe": "src",
              "source": "src", "audio": "src", "video": "src", "track": "src", "form": "action"}
PUBLISH_ONLY = ("site/basemap/missouri.pmtiles", "site/py/analysis/", "site/data/history/")
HUB = "site/index.html"
SPINE = "site/drawdown/index.html"
LYCHEE_SCRIPT = ".github/scripts/check_links.sh"


# ---------------------------------------------------------------- 1. site pages

def exists(root, path):
    return (root / path).exists() or path.startswith(PUBLISH_ONLY) or (path + "/").startswith(PUBLISH_ONLY)


def ids_of(root, page_path, cache):
    if page_path not in cache:
        page = checklib.parse_page(root / page_path)
        cache[page_path] = page.ids if page else set()
    return cache[page_path]


def check_target(report, root, where, page, raw, ids_cache):
    """One link on a site page. Returns True when it was a link to a file of the site."""
    value = raw.strip()
    if value.startswith("/") and not value.startswith("//"):
        report.fail(f"{where}: {value} starts with /; the site is published in a sub-folder, so links must be relative.")
        return True
    resolved = checklib.resolve_link(page, value)
    if resolved is None:
        return False
    path, fragment = resolved
    if not path.startswith("site/"):
        report.fail(f"{where}: {value} leads outside site/, which is all that is published.")
        return True
    if not exists(root, path):
        report.fail(f"{where}: {value} points to {path}, which does not exist.")
        return True
    if fragment and not fragment.startswith("/") and path.endswith((".html", ".htm")):
        if fragment not in ids_of(root, path, ids_cache):
            report.fail(f"{where}: {value}: no id=\"{fragment}\" in {path}.")
    return True


def check_pages(report, root, files):
    pages = [n for n in files if n.endswith((".html", ".htm")) and checklib.is_published_site_file(n)]
    count, ids_cache = 0, {}
    for name in pages:
        page = checklib.parse_page(root / name)
        if page is None:
            continue
        ids_cache[name] = page.ids
        for tag, attrs, line in page.tags:
            key = LINK_ATTRS.get(tag)
            if key and attrs.get(key):
                count += check_target(report, root, f"{name}:{line}", name, attrs[key], ids_cache)
    return len(pages), count


# ---------------------------------------------------------------- 2. ES module imports

IMPORT = re.compile(r"""^\s*(?:import|export)\b[^"'`;]*?(?:\bfrom\s*)?["'](\.{1,2}/[^"']+)["']|\bimport\(\s*["'](\.{1,2}/[^"']+)["']\s*\)""", re.M)


def check_imports(report, root, files):
    modules = [n for n in files if n.endswith((".js", ".mjs")) and checklib.is_published_site_file(n)
               and n.startswith(("site/drawdown/", "site/packet/"))]
    count = 0
    for name in modules:
        text = checklib.read_text(root / name) or ""
        for match in IMPORT.finditer(text):
            target = match.group(1) or match.group(2)
            path = checklib.resolve_link(name, target)[0]
            count += 1
            if not (root / path).is_file():
                report.fail(f"{name}:{checklib.line_of(text, match.start())}: imports {target}, which does not exist.")
    return count


# ---------------------------------------------------------------- 3. README and docs

FENCE = re.compile(r"^(```|~~~).*?^\1\s*$", re.M | re.S)
INLINE_CODE = re.compile(r"`[^`\n]*`")
MD_LINK = re.compile(r"!?\[(?:[^\[\]]|\[[^\]]*\])*\]\(\s*<?([^)\s>]+)>?(?:\s+[\"'(][^)]*[\"')])?\s*\)")
MD_REF = re.compile(r"^\s{0,3}\[[^\]]+\]:\s*<?(\S+?)>?(?:\s|$)", re.M)
MD_HTML = re.compile(r"""<(?:a|img)\b[^>]*?\b(?:href|src)\s*=\s*["']([^"']+)["']""", re.I)
HEADING = re.compile(r"^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$", re.M)


def slug(text):
    """A heading's anchor as GitHub makes it: the shown words, lowercased, punctuation dropped, spaces as hyphens."""
    text = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"<[^>]+>", "", text).replace("`", "").replace("*", "")
    text = re.sub(r"[^\w\- ]", "", text.strip().lower())
    return text.replace(" ", "-")


def anchors_of(text):
    seen, out = {}, set()
    for heading in HEADING.findall(FENCE.sub("", text)):
        base = slug(heading)
        number = seen.get(base, 0)
        out.add(base if number == 0 else f"{base}-{number}")
        seen[base] = number + 1
    out |= set(re.findall(r"""<a\b[^>]*\b(?:name|id)\s*=\s*["']([^"']+)["']""", text, re.I))
    return out


def check_docs(report, root, files):
    docs = [n for n in files if n == "README.md" or (n.startswith("docs/") and n.endswith(".md"))]
    count = 0
    for name in docs:
        text = checklib.read_text(root / name) or ""
        prose = INLINE_CODE.sub("", FENCE.sub(lambda m: "\n" * m.group(0).count("\n"), text))
        targets = [(m.start(), m.group(1)) for pattern in (MD_LINK, MD_REF, MD_HTML) for m in pattern.finditer(prose)]
        for index, target in sorted(targets):
            where = f"{name}:{checklib.line_of(prose, index)}"
            if target.startswith("/") and not target.startswith("//"):
                report.fail(f"{where}: {target} starts with /; links in the docs must be relative.")
                continue
            resolved = checklib.resolve_link(name, target)
            if resolved is None:
                continue
            count += 1
            path, fragment = resolved
            if path == ".." or path.startswith("../"):
                report.fail(f"{where}: {target} points outside the repository.")
            elif not (root / path).exists():
                report.fail(f"{where}: {target} points to {path}, which does not exist.")
            elif fragment and path.endswith(".md") and fragment not in anchors_of(checklib.read_text(root / path) or ""):
                report.fail(f"{where}: {target}: {path} has no heading for #{fragment}.")
    return len(docs), count


# ---------------------------------------------------------------- 4. the plate lists

class NavLinks(HTMLParser):
    """Every <nav> of a page, as a list of (href, words) for its links."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.navs, self._nav, self._link = [], None, None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "nav":
            self._nav = []
            self.navs.append(self._nav)
        elif tag == "a" and self._nav is not None:
            self._link = [attrs.get("href") or "", []]

    def handle_endtag(self, tag):
        if tag == "a" and self._link is not None and self._nav is not None:
            self._nav.append((self._link[0], " ".join(" ".join(self._link[1]).split())))
            self._link = None
        elif tag == "nav":
            self._nav = None

    def handle_data(self, data):
        if self._link is not None:
            self._link[1].append(data)


def plate_list(root, page):
    """The page's plate list as (words, place): the nav that links to both the hub's Overview and Drawdown."""
    text = checklib.read_text(root / page)
    if text is None:
        return None
    parser = NavLinks()
    parser.feed(text)
    for nav in parser.navs:
        rows = []
        for href, words in nav:
            resolved = checklib.resolve_link(page, href)
            if resolved is None:
                continue
            path, fragment = resolved
            fragment = "" if fragment in ("", "/") else fragment
            # A tab is compared by its name. A leading number ("Plate 4", "4") is not part of the name; that no
            # number shows is checked in the browser (tests/ui/test_v12_hub.py and test_v12_drawdown.py).
            words = re.sub(r"^(?:Plate\s+)?\d+\.?\s+", "", words)
            words = re.sub(r"\s+Draft$", "", words, flags=re.I)
            rows.append((words, f"{path}#{fragment}" if fragment else path))
        places = {place for _, place in rows}
        if "site/drawdown/index.html" in places and "site/index.html#/overview" in places:
            return rows
    return []


def check_plate_lists(report, root):
    hub, spine = plate_list(root, HUB), plate_list(root, SPINE)
    if hub is None or spine is None:
        report.fail(f"{HUB if hub is None else SPINE} is missing, so the plate lists cannot be compared.")
        return 0
    if not hub:
        report.fail(f"{HUB}: no plate index (a <nav> linking to Plate 1 and to drawdown/index.html).")
    if not spine:
        report.fail(f"{SPINE}: no plate spine (a <nav> linking to ../index.html#/overview and to Plate 8).")
    if hub and spine and hub != spine:
        for index in range(max(len(hub), len(spine))):
            a = hub[index] if index < len(hub) else None
            b = spine[index] if index < len(spine) else None
            if a != b:
                report.fail(f"plate {index + 1} of the lists differs: the hub index has {a}, the Plate 8 spine has {b}.")
    return len(hub or [])


# ---------------------------------------------------------------- 5. lychee

def run_lychee(report, root):
    proc = subprocess.run(["bash", LYCHEE_SCRIPT], cwd=root, capture_output=True, text=True, timeout=1800)
    if proc.returncode != 0:
        lines = [l for l in (proc.stdout + proc.stderr).splitlines() if l.strip()]
        report.fail(f"{LYCHEE_SCRIPT} found broken links: " + " | ".join(lines[-8:]))
    return proc.returncode == 0


def main():
    def extra(parser):
        parser.add_argument("--no-lychee", action="store_true", help="do not run lychee even when it is installed")
    args = checklib.options(__doc__.strip().splitlines()[0], extra)
    report = checklib.Report("links")
    root = args.root
    files = checklib.repo_files(root)
    pages, page_links = check_pages(report, root, files)
    imports = check_imports(report, root, files)
    docs, doc_links = check_docs(report, root, files)
    plates = check_plate_lists(report, root)
    lychee = "not run"
    if os.environ.get("CHECK_LYCHEE") == "0":
        # For a CI job that runs lychee in a job of its own (the link-check job of checks.yml).
        lychee = "not run (CHECK_LYCHEE=0)"
    elif not args.no_lychee and (root / LYCHEE_SCRIPT).is_file():
        if checklib.need_tool(report, "lychee", "the web link check"):
            lychee = "passed" if run_lychee(report, root) else "failed"
        else:
            lychee = "not installed here, so web addresses were not checked"
    report.finish(f"{page_links} file links on {pages} site pages, {imports} module imports, {doc_links} links in "
                  f"{docs} docs, {plates} plates in each plate list; lychee {lychee}.", ok="All work.")


if __name__ == "__main__":
    main()
