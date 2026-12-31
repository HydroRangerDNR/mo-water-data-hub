"""
no-em-dash: no em dash (U+2014) in the site's own text or the public docs.

Looked at: every published file under site/ (.html, .js, .mjs, .css, .json,
.geojson, .md, .txt, .svg, .webmanifest; vendor code, fonts, map pieces, tests
and the drawdown developer tools left out), every Markdown document outside
site/ (README.md, docs/, DESIGN.md and the others, all public on GitHub; test
folders left out) and offline/README-OFFLINE.txt.

An em dash counts in every form that shows one: the character itself, the
HTML entities (&mdash; &#8212; &#x2014;), a \\u2014 escape in JSON, a \\2014
escape in CSS, and a \\u2014 escape in a JavaScript string. In JavaScript a
\\u2014 escape is allowed where code looks for an em dash to replace it (a
regular expression, or replace, split, includes, indexOf, test) or in a
comment.

Public source data are not edited (ARCHITECTURE section 7.4): the nightly data
in site/data/ and the drawdown tool's public records in site/drawdown/data/
(all but notes/, values/, value_sources.json and county_workbook.json, which
this project writes). A source file with an em dash is listed, not failed; the
code that shows a name writes the dash as a comma and a space.
"""

import re

import checklib

TEXT_TYPES = (".html", ".htm", ".js", ".mjs", ".css", ".json", ".geojson", ".md", ".txt", ".svg", ".webmanifest")
# Files the drawdown tool writes itself, inside its otherwise public-record data folder.
DRAWDOWN_AUTHORED = ("site/drawdown/data/notes/", "site/drawdown/data/values/",
                     "site/drawdown/data/value_sources.json", "site/drawdown/data/county_workbook.json")

# Public text outside site/ that is not Markdown: the read-me inside the offline package.
PUBLIC_TEXT = ("offline/README-OFFLINE.txt",)

CHARACTER = re.compile("\u2014")
ENTITY = re.compile(r"&mdash;|&#0*8212;|&#x0*2014;", re.I)
JSON_ESCAPE = re.compile(r"\\u2014", re.I)
CSS_ESCAPE = re.compile(r"\\0*2014(?![0-9a-f])", re.I)
JS_ESCAPE = re.compile(r"\\u2014|\\u\{0*2014\}", re.I)
# A JavaScript line that only looks for an em dash (to replace or find it).
JS_FINDS = re.compile(r"/(?:\\.|[^/\n])*(?:\\u2014|\\u\{0*2014\})(?:\\.|[^/\n])*/[dgimsuyv]*|"
                      r"\.(?:replace|replaceAll|split|includes|indexOf|lastIndexOf|test|match|matchAll|startsWith|endsWith)\s*\(",
                      re.I)


def in_scope(name):
    if not name.lower().endswith(TEXT_TYPES):
        return False
    if name.startswith("site/"):
        return checklib.is_published_site_file(name)
    # Outside site/: every Markdown document (README.md, docs/, DESIGN.md, ...; all public on GitHub)
    # and the offline package's read-me, but not test files.
    tests = any(p in checklib.NOT_PUBLISHED_PARTS for p in checklib.parts(name))
    return checklib.is_ours(name) and not tests and (name.endswith(".md") or name in PUBLIC_TEXT)


def is_source_data(name):
    """Public records the project does not write (listed, not failed). Markdown is always the project's own."""
    if name.endswith(".md"):
        return False
    if name.startswith("site/data/"):
        return True
    return name.startswith("site/drawdown/data/") and not name.startswith(DRAWDOWN_AUTHORED)


def js_comment(line, index):
    """True when position index of a JavaScript line is inside a comment."""
    stripped = line.lstrip()
    if stripped.startswith(("//", "/*", "*")):
        return True
    before = line[:index]
    return "//" in before and before.count('"') % 2 == 0 and before.count("'") % 2 == 0 and before.count("`") % 2 == 0


def em_dashes(name, text):
    """(line number, what) for every em dash that would show."""
    found = [(m.start(), "an em dash") for m in CHARACTER.finditer(text)]
    found += [(m.start(), f"the entity {m.group(0)}") for m in ENTITY.finditer(text)]
    lower = name.lower()
    if lower.endswith((".json", ".geojson", ".webmanifest")):
        found += [(m.start(), "a \\u2014 escape (an em dash once read)") for m in JSON_ESCAPE.finditer(text)]
    elif lower.endswith(".css"):
        found += [(m.start(), "a \\2014 escape (an em dash in CSS content)") for m in CSS_ESCAPE.finditer(text)]
    elif lower.endswith((".js", ".mjs")):
        for m in JS_ESCAPE.finditer(text):
            start = text.rfind("\n", 0, m.start()) + 1
            end = text.find("\n", m.end())
            line = text[start: end if end != -1 else len(text)]
            if js_comment(line, m.start() - start) or JS_FINDS.search(line):
                continue
            found.append((m.start(), "a \\u2014 escape in a string (shows as an em dash)"))
    return sorted((checklib.line_of(text, i), what) for i, what in found)


def main():
    args = checklib.options(__doc__.strip().splitlines()[0])
    report = checklib.Report("no-em-dash")
    names = [n for n in checklib.repo_files(args.root) if in_scope(n)]
    sources = []
    for name in names:
        text = checklib.read_text(args.root / name)
        if text is None:
            continue
        hits = em_dashes(name, text)
        if not hits:
            continue
        if is_source_data(name):
            sources.append(f"{name} ({len(hits)})")
            continue
        for line, what in hits[:5]:
            report.fail(f"{name}:{line}: {what}.")
        if len(hits) > 5:
            report.fail(f"{name}: and {len(hits) - 5} more.")
    if sources:
        report.note("public source data with an em dash (listed, not failed; shown as a comma and a space): " + ", ".join(sources))
    report.finish(f"{len(names)} files of site text and public docs looked at"
                  + (f"; {len(sources)} source data files listed." if sources else "."), ok="No em dash.")


if __name__ == "__main__":
    main()
