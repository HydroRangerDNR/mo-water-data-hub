#!/usr/bin/env python3
"""
Makes the printable methods page from its Markdown source.

    python3 scripts/make_methods_page.py           write site/drawdown/methods.html
    python3 scripts/make_methods_page.py --check   change nothing; fail when the page is
                                                    missing, stale or edited by hand

docs/METHODS_DRAWDOWN.md is the math of the drawdown tool for technical
reviewers. This script turns it into site/drawdown/methods.html, the page that
Drawdown's "How this was made" screens and the report's "Methods and math" line
link to. The page is never edited by hand: change the Markdown, then run this.

What the page carries besides the text:
  - the same kind of security policy as drawdown/index.html (only the site's
    own files, no inline scripts);
  - the first-visit agreement box: ../css/agreement.css, ../js/draft.js before
    ../js/agreement.js, and the <noscript> notice in HubDraft.SITE's words;
  - the exact drawdown DRAFT sentence (HubDraft.DRAWDOWN) in the head row of
    one frame table, because browsers repeat a table's head row at the top of
    every printed page (the review packet does the same);
  - css/methods.css, with the print stylesheet.

Both sentences are read from site/js/draft.js, the one place they are
written, so they are never retyped here.

The worked cases in the Markdown are tied to one engine version and one values
version, named in its line "Worked with engine version `...` and values
version `...`". Those must be the versions recorded in
site/drawdown/engine/tests/golden/cases.json, where the worked numbers come
from. When the engine is rerecorded with a new version, this script fails
until the worked cases are checked against the new record and the line is
updated, so the page can never quietly show numbers from an older engine.

The Markdown is the plain subset the document uses: # headings, paragraphs,
"- " and "1. " lists (one level of nesting), | tables |, fenced blocks
(```equation for equations, shown as readable text; ``` for code), and inline
`code`, **bold**, *italic* and [links](address). Anything else is written as
plain text, never dropped. Plain Python, standard library only.

Owner: infra-docs. Run by scripts/check_all.sh (check "methods-page").
"""

import argparse
import html
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = "docs/METHODS_DRAWDOWN.md"
PAGE = "site/drawdown/methods.html"
DRAFT_JS = "site/js/draft.js"
CASES = "site/drawdown/engine/tests/golden/cases.json"

# Words the page must carry, so a careless edit of the Markdown cannot drop them.
PUB3025_WORDS = "only locally accurate, and cannot be applied to other locations"
VERSIONS_LINE = re.compile(r"Worked with engine version `([^`]+)` and values version `([^`]+)`")
EM_DASH = "\u2014"

# The same policy as drawdown/index.html, cut to what this page uses: its own
# files only, no inline scripts, no workers, nothing sent anywhere.
CSP = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
       "font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'")


class Stop(Exception):
    """A problem with the source that must be fixed before the page can be made."""


# ---------------------------------------------------------------- reading the inputs

def read(name):
    path = ROOT / name
    if not path.is_file():
        raise Stop(f"{name} is missing.")
    return path.read_text(encoding="utf-8")


def js_string(text, name):
    """The string written right after `name:` in draft.js, or None."""
    match = re.search(r"\b" + name + r"\s*:\s*([\"'`])((?:\\.|(?!\1).)*)\1", text, re.S)
    return match.group(2) if match else None


def draft_sentences():
    """HubDraft.SITE and HubDraft.DRAWDOWN from site/js/draft.js."""
    text = read(DRAFT_JS)
    site, drawdown = js_string(text, "SITE"), js_string(text, "DRAWDOWN")
    if not site or not drawdown:
        raise Stop(f"{DRAFT_JS}: HubDraft.SITE or HubDraft.DRAWDOWN could not be read.")
    return site, drawdown


def recorded_versions():
    """The engine and values versions the golden site cases were recorded with."""
    cases = json.loads(read(CASES))
    return cases.get("engine_version"), cases.get("values_version")


def check_source(markdown, drawdown):
    """Stops with a plain sentence when the Markdown lacks what the page must carry."""
    if EM_DASH in markdown:
        line = markdown[:markdown.index(EM_DASH)].count("\n") + 1
        raise Stop(f"{SOURCE}:{line}: an em dash (U+2014); use a comma, a colon or two sentences.")
    if drawdown not in markdown:
        raise Stop(f"{SOURCE}: the exact drawdown sentence (HubDraft.DRAWDOWN in {DRAFT_JS}) is missing.")
    if PUB3025_WORDS not in markdown:
        raise Stop(f'{SOURCE}: the PUB3025 quotation ("{PUB3025_WORDS}") is missing.')
    found = VERSIONS_LINE.search(markdown)
    if not found:
        raise Stop(f'{SOURCE}: no line "Worked with engine version `...` and values version `...`".')
    engine, values = recorded_versions()
    if found.groups() != (engine, values):
        raise Stop(f"{SOURCE} works its cases with engine version {found.group(1)} and values version "
                   f"{found.group(2)}, but {CASES} now records engine version {engine} and values version "
                   f"{values}. Check the worked numbers in sections 15 and 16 against the new record, then "
                   "update that line and make the page again.")
    return found.groups()


# ---------------------------------------------------------------- inline Markdown

CODE_SPAN = re.compile(r"`([^`]+)`")
LINK = re.compile(r"\[([^\]]+)\]\(([^)\s]+)\)")
BOLD = re.compile(r"\*\*(.+?)\*\*")
ITALIC = re.compile(r"(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])")


def slug(text):
    """A heading's anchor as GitHub makes it (the same rule as scripts/checks/links.py), so
    the Markdown's own #links work on GitHub and on the page alike."""
    text = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"<[^>]+>", "", text).replace("`", "").replace("*", "")
    text = re.sub(r"[^\w\- ]", "", text.strip().lower())
    return text.replace(" ", "-")


def inline(text):
    """Inline Markdown to HTML. Code spans are cut out first, so nothing inside them is changed."""
    codes = []

    def keep_code(match):
        codes.append(match.group(1))
        return f"\x00{len(codes) - 1}\x00"

    text = CODE_SPAN.sub(keep_code, text.replace("\\|", "|"))
    text = html.escape(text, quote=False)
    text = LINK.sub(lambda m: f'<a href="{html.escape(html.unescape(m.group(2)), quote=True)}">{m.group(1)}</a>', text)
    text = BOLD.sub(r"<strong>\1</strong>", text)
    text = ITALIC.sub(r"<em>\1</em>", text)
    return re.sub("\x00(\\d+)\x00", lambda m: f"<code>{html.escape(codes[int(m.group(1))], quote=False)}</code>", text)


# ---------------------------------------------------------------- block Markdown

HEADING = re.compile(r"^(#{1,6})\s+(.*?)\s*#*\s*$")
FENCE = re.compile(r"^```\s*([\w-]*)\s*$")
BULLET = re.compile(r"^(\s*)(?:[-*]|(\d+)\.)\s+(.*)$")
TABLE_RULE = re.compile(r"^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$")


def split_row(line):
    """The cells of one table row. A pipe written as \\| belongs to the cell (GitHub's rule)."""
    line = line.strip()
    if line.startswith("|"):
        line = line[1:]
    if line.endswith("|") and not line.endswith("\\|"):
        line = line[:-1]
    return [cell.strip() for cell in re.split(r"(?<!\\)\|", line)]


def table_html(lines):
    head, rule, body = split_row(lines[0]), split_row(lines[1]), [split_row(line) for line in lines[2:]]
    align = ["right" if c.endswith(":") and not c.startswith(":") else "center" if c.startswith(":") and c.endswith(":")
             else None for c in rule]

    def cell(tag, text, i, scope=""):
        style = f' class="mt-{align[i]}"' if i < len(align) and align[i] else ""
        return f"<{tag}{scope}{style}>{inline(text)}</{tag}>"

    # The wrapper scrolls sideways on narrow screens, so it takes keyboard focus
    # and a name (axe rule scrollable-region-focusable, WCAG 2.1.1). Where the
    # whole table fits, js/scroll-boxes.js takes the Tab stop off.
    label = html.escape(re.sub(r"[`*_\\]", "", head[0]) or "Table", quote=True)
    out = [f'<div class="mt-table" tabindex="0" role="region" aria-label="Table: {label}"><table>', "<thead><tr>"
           + "".join(cell("th", text, i, ' scope="col"') for i, text in enumerate(head)) + "</tr></thead>", "<tbody>"]
    for row in body:
        row = (row + [""] * len(head))[:len(head)]
        out.append("<tr>" + "".join(cell("td", text, i) for i, text in enumerate(row)) + "</tr>")
    out.append("</tbody></table></div>")
    return "\n".join(out)


def list_html(lines):
    """A list, with one level of nesting for items indented two or more spaces."""
    items = []                        # [ordered, text, children]
    for line in lines:
        match = BULLET.match(line)
        if match and len(match.group(1)) >= 2 and items:
            items[-1][2].append(line.strip())
        elif match:
            items.append([match.group(2) is not None, match.group(3), []])
        elif items and items[-1][2]:
            items[-1][2][-1] += " " + line.strip()      # a wrapped line of a nested item
        elif items:
            items[-1][1] += " " + line.strip()          # a wrapped line of an item
    ordered = items[0][0]
    tag = "ol" if ordered else "ul"
    out = [f"<{tag}>"]
    for _, text, children in items:
        nested = list_html(children) if children else ""
        out.append(f"<li>{inline(text)}{nested}</li>")
    out.append(f"</{tag}>")
    return "".join(out)


def blocks(markdown):
    """Splits the Markdown into (kind, lines) blocks, in order."""
    lines = markdown.splitlines()
    i, out = 0, []
    while i < len(lines):
        line = lines[i]
        if not line.strip():
            i += 1
            continue
        fence = FENCE.match(line)
        if fence:
            end = i + 1
            while end < len(lines) and not lines[end].startswith("```"):
                end += 1
            if end == len(lines):
                raise Stop(f"{SOURCE}:{i + 1}: a ``` block is never closed.")
            out.append(("fence:" + (fence.group(1) or "text"), lines[i + 1:end]))
            i = end + 1
            continue
        if HEADING.match(line):
            out.append(("heading", [line]))
            i += 1
            continue
        if line.lstrip().startswith("|") and i + 1 < len(lines) and TABLE_RULE.match(lines[i + 1]):
            end = i + 2
            while end < len(lines) and lines[end].lstrip().startswith("|"):
                end += 1
            out.append(("table", lines[i:end]))
            i = end
            continue
        if BULLET.match(line) and not BULLET.match(line).group(1):
            end = i + 1
            while end < len(lines) and lines[end].strip() and not HEADING.match(lines[end]) \
                    and not FENCE.match(lines[end]) and not lines[end].lstrip().startswith("|"):
                end += 1
            out.append(("list", lines[i:end]))
            i = end
            continue
        if line.startswith(">"):
            end = i
            while end < len(lines) and lines[end].startswith(">"):
                end += 1
            out.append(("quote", [l[1:].strip() for l in lines[i:end]]))
            i = end
            continue
        end = i + 1
        while end < len(lines) and lines[end].strip() and not HEADING.match(lines[end]) \
                and not FENCE.match(lines[end]) and not BULLET.match(lines[end]) \
                and not lines[end].lstrip().startswith(("|", ">")):
            end += 1
        out.append(("paragraph", lines[i:end]))
        i = end
    return out


def body_html(markdown, drawdown):
    """The document as HTML: (title, the HTML of everything after the title)."""
    title, parts, seen = None, [], {}
    for kind, lines in blocks(markdown):
        if kind == "heading":
            level, text = HEADING.match(lines[0]).groups()
            level = len(level)
            if level == 1 and title is None:
                title = text
                continue
            base = slug(text)
            number = seen.get(base, 0)
            seen[base] = number + 1
            anchor = base if number == 0 else f"{base}-{number}"
            parts.append(f'<h{level} id="{anchor}">{inline(text)}</h{level}>')
        elif kind == "paragraph":
            text = " ".join(line.strip() for line in lines)
            if text == drawdown:
                continue          # the frame's head row carries the sentence, on screen and on every printed page
            parts.append(f"<p>{inline(text)}</p>")
        elif kind == "list":
            parts.append(list_html(lines))
        elif kind == "table":
            parts.append(table_html(lines))
        elif kind == "quote":
            parts.append(f"<blockquote><p>{inline(' '.join(lines))}</p></blockquote>")
        elif kind == "fence:equation":
            parts.append('<pre class="mt-eq">' + html.escape("\n".join(lines), quote=False) + "</pre>")
        else:
            parts.append('<pre class="mt-code"><code>' + html.escape("\n".join(lines), quote=False) + "</code></pre>")
    if not title:
        raise Stop(f"{SOURCE}: the first heading (# title) is missing.")
    return title, "\n".join(parts)


# ---------------------------------------------------------------- the page

def make_page():
    """The whole page as text. The same inputs always give the same bytes."""
    site, drawdown = draft_sentences()
    markdown = read(SOURCE)
    engine, values = check_source(markdown, drawdown)
    title, body = body_html(markdown, drawdown)
    e = lambda text: html.escape(text, quote=True)
    foot = (f"{title}. Missouri Water Data Hub, Drawdown (draft). Worked with engine version {engine} and "
            f"values version {values}. Made from {SOURCE}.")
    return f"""<!doctype html>
<!--
  {e(title)}: the printable methods page for technical reviewers of Drawdown.
  MADE FROM {SOURCE} BY scripts/make_methods_page.py. Do not edit this file:
  change the Markdown and run python3 scripts/make_methods_page.py. The check
  "methods-page" in scripts/check_all.sh fails when this page is stale.
  Linked from Drawdown's "How this was made" screens (Methods and math) and the
  report's Methods and math line; the opening screen does not link it.
  The DRAFT sentence sits in the head row of one frame table, so the browser
  repeats it at the top of every printed page. It is its own labeled region,
  and the foot line is the page footer, so screen readers find both by
  landmark. Owner: infra-docs.
-->
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta http-equiv="Content-Security-Policy" content="{CSP}">
<title>{e(title)} (draft) | Missouri Water Data Hub</title>
<meta name="description" content="The equations, rules and worked cases behind Drawdown, a tool of the Missouri Water Data Hub, for technical reviewers. A draft.">
<meta name="theme-color" content="#1E3A62">
<link rel="stylesheet" href="../css/agreement.css">
<link rel="stylesheet" href="css/methods.css">
</head>
<body class="mt-page">
<noscript><p class="agree-noscript">{e(site)}</p></noscript>
<a class="mt-skip" href="#main">Skip to the methods</a>
<table class="mt-frame" role="presentation">
<thead><tr><td class="mt-frame-head"><div role="region" aria-label="Draft notice"><p class="mt-draft" role="note">{e(drawdown)}</p></div></td></tr></thead>
<tfoot><tr><td class="mt-frame-foot"><footer><p class="mt-foot">{e(foot)}</p></footer></td></tr></tfoot>
<tbody><tr><td class="mt-frame-body">
<header class="mt-mast">
<p class="mt-hub">Missouri Water Data Hub, Drawdown <span class="mt-tag">Draft</span></p>
<nav class="mt-back" aria-label="Back to Drawdown"><a href="index.html#/notes">How this was made</a><a href="index.html#/">Drawdown</a></nav>
</header>
<main id="main" class="mt-main" tabindex="-1">
<h1>{inline(title)}</h1>
{body}
</main>
</td></tr></tbody>
</table>
<script src="../js/draft.js"></script>
<script src="../js/agreement.js"></script>
<script src="../js/scroll-boxes.js" data-watch></script>
</body>
</html>
"""


def main(argv=None):
    parser = argparse.ArgumentParser(description=f"Make {PAGE} from {SOURCE}.")
    parser.add_argument("--check", action="store_true", help=f"change nothing; fail when {PAGE} is missing or stale")
    args = parser.parse_args(argv)
    try:
        page = make_page()
    except Stop as problem:
        print(f"make_methods_page: {problem}", file=sys.stderr)
        return 1
    target = ROOT / PAGE
    if args.check:
        if not target.is_file():
            print(f"{PAGE} is missing. Run: python3 scripts/make_methods_page.py", file=sys.stderr)
            return 1
        if target.read_text(encoding="utf-8") != page:
            print(f"{PAGE} is older than {SOURCE}, or was edited by hand. Run: python3 scripts/make_methods_page.py",
                  file=sys.stderr)
            return 1
        print(f"The methods page is up to date ({PAGE} matches {SOURCE}).")
        return 0
    target.write_text(page, encoding="utf-8")
    print(f"Wrote {PAGE} from {SOURCE}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
