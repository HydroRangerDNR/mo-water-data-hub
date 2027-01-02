#!/usr/bin/env python3
"""
Test that the hub keeps no code that nothing calls (version 1.2, I-55). It
reads the files in site/ and opens no browser. It checks that:
  1. every building block that js/components.js offers (window.HubUI) is used
     by another script, or by components.js itself;
  2. the pieces taken out in version 1.2 have not come back without a caller;
  3. every class with a rule in the hub's styles (site/css/) is named in a
     page, a script or the accessibility test page. A class put together from
     parts ("report-group--" and the group's name) counts when a script writes
     the part before its last dash.
It does not prove that a rule is ever seen; the other tests open the pages.

Run from the top folder of the repository:
    python3 tests/ui/test_v12_unused.py
Prints PASS or FAIL per check. Exit status 0 means every check passed.
"""

import re
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
SITE = REPO / "site"
RESULTS = []

# Names whose only use was their own definition. Each may come back with a caller, which then names it a second time.
TAKEN_OUT = {
    "js/components.js": ["lookbackStats", "summaryLoading", "setColumns", "lakeItems"],
    "js/mapview.js": ["mapLegendHtml", "drawSite"],
    "js/graphics.js": ["boxHits"],
    "js/engine.js": ["readPackage"],
}


def check(name, ok, detail=""):
    RESULTS.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok or not detail else f"\n    {detail}"), flush=True)


def without_comments(text):
    """A script or a style without its /* */ comments and its whole-line // comments."""
    return re.sub(r"^\s*//.*$", "", re.sub(r"/\*.*?\*/", "", text, flags=re.S), flags=re.M)


def uses(name, text):
    return len(re.findall(rf"(?<![\w$-]){re.escape(name)}(?![\w-])", text))


def main():
    scripts = {p.relative_to(SITE).as_posix(): without_comments(p.read_text(encoding="utf-8"))
               for p in sorted((SITE / "js").rglob("*.js"))}
    everything = "\n".join(scripts.values())

    parts = scripts["js/components.js"]
    offered = re.findall(r"\w+", re.search(r"window\.HubUI = \{(.*?)\};", parts, re.S)[1])
    others = "\n".join(text for name, text in scripts.items() if name != "js/components.js")
    # In components.js itself a name stands once where it is made and once in the list: a third time is a use.
    unused = [name for name in offered if not uses(name, others) and uses(name, parts) < 3]
    check(f"each of the {len(offered)} building blocks of components.js is used", len(offered) > 40 and not unused, unused)

    for file, names in TAKEN_OUT.items():
        alone = [name for name in names if uses(name, everything) == 1 or name in offered and name in unused]
        check(f"{file}: {', '.join(names)}: gone, or called", not alone, alone)

    pages = [*SITE.glob("*.html"), *(SITE / "packet").glob("*.*"), *(REPO / ".github" / "a11y" / "fixtures").glob("*.*")]
    named = everything + "\n".join(p.read_text(encoding="utf-8") for p in pages if p.suffix in (".html", ".js"))
    idle, seen = [], set()
    for sheet in sorted((SITE / "css").rglob("*.css")):
        selectors = re.sub(r"\{[^{}]*\}", "{}", without_comments(sheet.read_text(encoding="utf-8")))
        for name in re.findall(r"\.([a-zA-Z][\w-]+)", selectors):
            if name in seen or name.startswith("leaflet-"):   # Leaflet's own classes, set by its library
                continue
            seen.add(name)
            built = re.escape(name.rsplit("-", 1)[0]) + r"-+(?:\$\{|[\"'`])"
            if not uses(name, named) and not re.search(built, named):
                idle.append(f"{sheet.name}: .{name}")
    check(f"each of the {len(seen)} classes in the hub's styles is named by a page or a script", len(seen) > 300 and not idle, ", ".join(idle))

    print(f"{sum(RESULTS)} of {len(RESULTS)} checks passed")
    return 0 if all(RESULTS) else 1


if __name__ == "__main__":
    sys.exit(main())
