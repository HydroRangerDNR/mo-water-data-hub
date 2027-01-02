"""
disclaimers: the DRAFT notices are where the brief puts them, word for word.

The drawdown sentence, exactly:
    "DRAFT. This drawdown tool is still being built and checked. Its results
    are not to be used for any purpose yet."
must be
  - HubDraft.DRAWDOWN in site/js/draft.js and DRAWDOWN_DRAFT in
    site/drawdown/js/lib/draft.js (the two must match);
  - on every Drawdown screen: the shell's DRAFT band (id="draft" in
    site/drawdown/index.html, filled by js/main.js from lib/draft.js);
  - in section 7.4 (site/js/survey-drawdown.js uses HubDraft.DRAWDOWN);
  - on the report sheets: the Drawdown report (site/drawdown/js/report/) uses
    DRAWDOWN_DRAFT, and the survey report (site/report.html or
    site/js/report.js) uses HubDraft.DRAWDOWN;
  - in the review packet (site/packet/packet.html and packet.js) and on the
    printable methods page (site/drawdown/methods.html).
Anywhere else the site or the docs start the sentence, they must write it in
full and unchanged (a near copy is a failure).

The sitewide DRAFT label must be in README.md, the hub's binding (header) and
footer (site/index.html, the footer line filled from HubDraft.SITE by
js/shell.js), and the About plate (site/js/views/about.js).

This is a check of the files. The browser check (scripts/ui_check.py --text)
looks at the drawn pages.
"""

import html
import re

import checklib

SENTENCE = ("DRAFT. This drawdown tool is still being built and checked. "
            "Its results are not to be used for any purpose yet.")
# Pieces of the sentence. Where one of these is written, the whole sentence must be.
ANCHORS = ("drawdown tool is still being built", "Its results are not to be used for any purpose")

HUB_DRAFT = "site/js/draft.js"
TOOL_DRAFT = "site/drawdown/js/lib/draft.js"
TOOL_PAGE = "site/drawdown/index.html"
TOOL_MAIN = "site/drawdown/js/main.js"
SECTION_74 = "site/js/survey-drawdown.js"
TOOL_REPORT = "site/drawdown/js/report/"
SURVEY_REPORT = ["site/report.html", "site/js/report.js"]
PACKET_PAGE = "site/packet/packet.html"
PACKET_SCRIPT = "site/packet/packet.js"
METHODS_PAGE = "site/drawdown/methods.html"
README = "README.md"
HUB_PAGE = "site/index.html"
HUB_SHELL = "site/js/shell.js"
ABOUT = "site/js/views/about.js"

USES_HUB_DRAWDOWN = re.compile(r"\bHubDraft\s*\??\.\s*DRAWDOWN\b")
USES_HUB_SITE = re.compile(r"\bHubDraft\s*\??\.\s*SITE\b")
IMPORTS_TOOL_DRAFT = re.compile(r"import\s*\{[^}]*\bDRAWDOWN_DRAFT\b[^}]*\}\s*from\s*[\"'][./]*(?:lib/)?draft\.js[\"']")


def js_string(text, pattern):
    """The value of a string written right after pattern (for example 'DRAWDOWN:'), or None."""
    match = re.search(pattern + r"\s*([\"'`])((?:\\.|(?!\1).)*)\1", text or "", re.S)
    return match.group(2) if match else None


def files_text(root, names):
    return {name: checklib.read_text(root / name) for name in names}


def check_constants(report, root):
    hub = checklib.read_text(root / HUB_DRAFT)
    tool = checklib.read_text(root / TOOL_DRAFT)
    hub_value = js_string(hub, r"\bDRAWDOWN\s*:") if hub else None
    tool_value = js_string(tool, r"\bDRAWDOWN_DRAFT\s*=") if tool else None
    if hub is None:
        report.fail(f"{HUB_DRAFT} is missing.")
    elif hub_value != SENTENCE:
        report.fail(f"{HUB_DRAFT}: HubDraft.DRAWDOWN is not the exact drawdown sentence.")
    if tool is None:
        report.fail(f"{TOOL_DRAFT} is missing.")
    elif tool_value != SENTENCE:
        report.fail(f"{TOOL_DRAFT}: DRAWDOWN_DRAFT is not the exact drawdown sentence.")
    if hub_value and tool_value and hub_value != tool_value:
        report.fail(f"HubDraft.DRAWDOWN ({HUB_DRAFT}) and DRAWDOWN_DRAFT ({TOOL_DRAFT}) differ.")
    site_value = js_string(hub, r"\bSITE\s*:") if hub else None
    if hub is not None and (not site_value or not site_value.startswith("DRAFT")):
        report.fail(f"{HUB_DRAFT}: HubDraft.SITE must be the sitewide sentence starting with DRAFT.")
    return site_value


def check_drawdown_places(report, root):
    page = checklib.read_text(root / TOOL_PAGE)
    main = checklib.read_text(root / TOOL_MAIN)
    if page is None or not re.search(r"\bid\s*=\s*[\"']draft[\"']", page):
        report.fail(f"{TOOL_PAGE}: no DRAFT band (an element with id=\"draft\") for every Plate 8 screen.")
    if main is None or not IMPORTS_TOOL_DRAFT.search(main) or not re.search(r"getElementById\(\s*[\"']draft[\"']\s*\)", main):
        report.fail(f"{TOOL_MAIN}: does not write DRAWDOWN_DRAFT (from ./lib/draft.js) into the DRAFT band.")

    section = checklib.read_text(root / SECTION_74)
    if section is None:
        report.fail(f"{SECTION_74} (survey section 7.4) is missing.")
    elif not USES_HUB_DRAWDOWN.search(section) and SENTENCE not in section:
        report.fail(f"{SECTION_74}: section 7.4 does not show HubDraft.DRAWDOWN.")

    report_files = [n for n in checklib.repo_files(root) if n.startswith(TOOL_REPORT) and n.endswith((".js", ".mjs"))]
    if not report_files:
        report.fail(f"{TOOL_REPORT} has no report scripts.")
    elif not any(IMPORTS_TOOL_DRAFT.search(checklib.read_text(root / n) or "") for n in report_files):
        report.fail(f"{TOOL_REPORT}: no report script imports DRAWDOWN_DRAFT for the report sheets.")

    survey = files_text(root, SURVEY_REPORT)
    if not any(t and (USES_HUB_DRAWDOWN.search(t) or SENTENCE in t) for t in survey.values()):
        report.fail(f"the survey report ({' or '.join(SURVEY_REPORT)}) does not show HubDraft.DRAWDOWN on its sheets.")

    packet_page = checklib.read_text(root / PACKET_PAGE)
    packet_script = checklib.read_text(root / PACKET_SCRIPT)
    if packet_page is None or SENTENCE not in visible_text(packet_page):
        report.fail(f"{PACKET_PAGE}: the review packet page does not carry the drawdown sentence.")
    if packet_script is None or not (USES_HUB_DRAWDOWN.search(packet_script) or SENTENCE in packet_script):
        report.fail(f"{PACKET_SCRIPT}: the packet does not use HubDraft.DRAWDOWN.")

    methods = checklib.read_text(root / METHODS_PAGE)
    if methods is None:
        report.fail(f"{METHODS_PAGE} (the printable methods page) is missing.")
    elif SENTENCE not in visible_text(methods):
        report.fail(f"{METHODS_PAGE}: the methods page does not carry the drawdown sentence.")


def visible_text(page_text):
    """Page text with tags removed and spaces collapsed, so <b>DRAFT.</b> This ... still reads as one sentence."""
    words = re.sub(r"<[^>]+>", "", page_text)
    return " ".join(html.unescape(words).split())


def check_sitewide(report, root, site_value):
    readme = checklib.read_text(root / README)
    if readme is None or not re.search(r"\bDRAFT\b", readme):
        report.fail(f"{README}: no DRAFT label.")
    page = checklib.parse_page(root / HUB_PAGE)
    if page is None:
        report.fail(f"{HUB_PAGE} is missing.")
        return
    if not re.search(r"\b(Draft|DRAFT)\b", page.section_text("header")):
        report.fail(f"{HUB_PAGE}: the binding (<header>) has no Draft label.")
    footer_text = page.section_text("footer")
    shell = checklib.read_text(root / HUB_SHELL) or ""
    filled = [i for i in page.sections["footer"]["ids"]
              if re.search(r"getElementById\(\s*[\"']" + re.escape(i) + r"[\"']\s*\)", shell)]
    if not re.search(r"\bDRAFT\b", footer_text) and not (filled and USES_HUB_SITE.search(shell)):
        report.fail(f"{HUB_PAGE}: the footer has no DRAFT line (written there, or filled from HubDraft.SITE by {HUB_SHELL}).")
    about = checklib.read_text(root / ABOUT)
    if about is None:
        report.fail(f"{ABOUT} (the About plate) is missing.")
    elif not re.search(r"\bDRAFT\b", about) and not USES_HUB_SITE.search(about):
        report.fail(f"{ABOUT}: the About plate has no DRAFT label (DRAFT or HubDraft.SITE).")


def check_copies(report, root):
    """Wherever the site or the docs write part of the sentence, the whole sentence must be there, unchanged."""
    names = [n for n in checklib.repo_files(root)
             if (checklib.is_published_site_file(n) or n == README or (n.startswith("docs/") and n.endswith(".md")))
             and n.endswith((".html", ".js", ".mjs", ".json", ".md", ".css", ".txt"))]
    for name in names:
        text = checklib.read_text(root / name)
        if not text or not any(a in text for a in ANCHORS):
            continue
        for anchor in ANCHORS:
            for match in re.finditer(re.escape(anchor), text):
                window = text[max(0, match.start() - 300): match.end() + 300]
                plain = visible_text(window) if name.endswith((".html", ".md")) else " ".join(window.split())
                if SENTENCE not in plain:
                    report.fail(f"{name}:{checklib.line_of(text, match.start())}: a changed or partial copy of the drawdown sentence.")
                    break


def main():
    args = checklib.options(__doc__.strip().splitlines()[0])
    report = checklib.Report("disclaimers")
    site_value = check_constants(report, args.root)
    check_drawdown_places(report, args.root)
    check_sitewide(report, args.root, site_value)
    check_copies(report, args.root)
    report.finish("Drawdown sentence and sitewide DRAFT label looked for in the draft files, Plate 8, section 7.4, "
                  "both reports, the packet, the methods page, README, binding, footer and About.",
                  ok="All present and exact.")


if __name__ == "__main__":
    main()
