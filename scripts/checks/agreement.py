"""
agreement: the first-visit agreement box is on every full page of the site.

Every full HTML page under site/ (vendor code, fonts, map pieces, tests and
test fixtures left out) must have
  - the box's stylesheet (css/agreement.css) and script (js/agreement.js);
  - js/draft.js loaded before js/agreement.js: it holds
    HubDraft.AGREEMENT_VERSION, the version the box saves in the browser;
  - a <noscript> notice with class "agree-noscript" whose words are
    HubDraft.SITE exactly (a visitor without JavaScript sees no box).
And once for the site: draft.js sets a non-empty AGREEMENT_VERSION, and
agreement.js keeps it under the "wdh-agreement" key in localStorage and has
the "I agree" button.
"""

import re

import checklib

HUB_DRAFT = "site/js/draft.js"
BOX_SCRIPT = "site/js/agreement.js"
BOX_STYLE = "site/css/agreement.css"
STORAGE_KEY = "wdh-agreement"


def js_string(text, pattern):
    match = re.search(pattern + r"\s*([\"'`])((?:\\.|(?!\1).)*)\1", text or "", re.S)
    return match.group(2) if match else None


def check_page(report, root, name, site_sentence):
    page = checklib.parse_page(root / name)
    text = checklib.read_text(root / name) or ""
    styles = [checklib.resolve_link(name, a.get("href", "")) for t, a, _ in page.tags
              if t == "link" and "stylesheet" in a.get("rel", "").lower().split()]
    scripts = [checklib.resolve_link(name, a.get("src", "")) for t, a, _ in page.tags if t == "script" and a.get("src")]
    styles = [s[0] for s in styles if s]
    scripts = [s[0] for s in scripts if s]
    missing = []
    if BOX_STYLE not in styles:
        missing.append("the agreement.css stylesheet")
    if BOX_SCRIPT not in scripts:
        missing.append("the agreement.js script")
    if HUB_DRAFT not in scripts:
        missing.append("the draft.js script (it holds the version key)")
    elif BOX_SCRIPT in scripts and scripts.index(HUB_DRAFT) > scripts.index(BOX_SCRIPT):
        missing.append("draft.js before agreement.js (draft.js is loaded after it)")
    notices = checklib.noscript_notices(text, "agree-noscript")
    if not notices:
        missing.append('the <noscript> notice (class "agree-noscript")')
    elif site_sentence and site_sentence not in notices:
        missing.append("a <noscript> notice in the words of HubDraft.SITE")
    for part in missing:
        report.fail(f"{name}: missing {part}.")
    return not missing


def main():
    args = checklib.options(__doc__.strip().splitlines()[0])
    report = checklib.Report("agreement")
    root = args.root
    draft = checklib.read_text(root / HUB_DRAFT)
    box = checklib.read_text(root / BOX_SCRIPT)
    site_sentence = js_string(draft, r"\bSITE\s*:")
    if draft is None:
        report.fail(f"{HUB_DRAFT} is missing.")
    elif not js_string(draft, r"\bAGREEMENT_VERSION\s*:"):
        report.fail(f"{HUB_DRAFT}: AGREEMENT_VERSION (the agreement's version key) is missing or empty.")
    if box is None:
        report.fail(f"{BOX_SCRIPT} is missing.")
    else:
        if STORAGE_KEY not in box:
            report.fail(f"{BOX_SCRIPT}: does not save the agreement under the \"{STORAGE_KEY}\" key.")
        if "AGREEMENT_VERSION" not in box:
            report.fail(f"{BOX_SCRIPT}: does not read HubDraft.AGREEMENT_VERSION.")
        if "I agree" not in box:
            report.fail(f"{BOX_SCRIPT}: has no \"I agree\" button.")
    if not (root / BOX_STYLE).is_file():
        report.fail(f"{BOX_STYLE} is missing.")

    pages = checklib.site_pages(root)
    if not pages:
        report.fail("no HTML pages were found under site/.")
    good = sum(1 for name in pages if check_page(report, root, name, site_sentence))
    report.finish(f"{good} of {len(pages)} pages have the box, its stylesheet, the version key and the <noscript> notice: "
                  + ", ".join(p.removeprefix("site/") for p in pages) + ".")


if __name__ == "__main__":
    main()
