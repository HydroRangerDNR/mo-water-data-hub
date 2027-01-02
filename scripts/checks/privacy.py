"""
privacy: public data only, and no staff names.

1. The county values file (site/drawdown/data/values/county_values.json),
   scanned by pipeline/drawdown_values/privacy.py scan_values_file: county rows
   only, and no staff name, internal term, Basecamp, MGS WL number, private
   owner name, street address or post office box.
2. The other drawdown files written from the workbook or by this project for
   the public (data/notes/**/*.json, data/value_sources.json,
   data/county_workbook.json, data/values/reproduction.json), scanned by
   privacy.py scan_json for the same words, and data/values/reproduction.md,
   scanned by problems_in_text. A key that per-well data would use (such as "wells") is listed for
   review, not failed: in the figure data of the notes it holds counts and
   public well-log points, not internal test sheets.
3. Staff names and internal terms in every published file and doc. The names
   are never typed into this repository: they come, at run time, from the
   workbook's reviewer line (when MGS_WORKBOOK names the workbook) and from the
   private internal-terms list (INTERNAL_TERMS_FILE, or
   ~/.config/mo-water-data-hub/internal-terms.txt, or the INTERNAL_TERMS
   setting on GitHub). Without either, this part says it did not run. Public
   source data (site/data/ and the copy of it that the survey's tests run on,
   the drawdown tool's public records) fail on a full
   staff name or an internal term; a surname alone there is a place, dam or
   owner name from a public record and is only counted.
4. The same names and terms in commits that no remote branch has yet (as
   file-size does for sizes): every earlier version of every text file of
   the project (not only the published site: the whole repository is public,
   developer tools and tests too), and the commit messages. Pushing a branch
   publishes every commit on it, so a name removed in a later commit is still
   published by the push. A hit there says to squash or rewrite those commits
   before pushing. (On GitHub the commit being checked is already pushed, so
   this part finds nothing new there; it works in the pre-push hook.)
5. Private well records (scripts/checks/private_wells.py): no Missouri DNR state
   well reference number in any file under site/ or docs/ (it is the key to
   the owner's name and address in DNR's well service), and no private well
   (not a public water supply or observation well) with a record id or a
   place with more than 3 decimals, in the Drawdown well squares
   (site/drawdown/data/wells/) or in any other JSON file there. The hub's own
   rule is pipeline/sources/water_wells.py: no record ids, 3 decimals. And
   one place per well across the site: a Drawdown private record that matches
   one well in the hub's own well layer (site/data/water_wells/) must give the
   hub's place, because two different 3-decimal places for one well pin it
   to about 5 m.
6. Private well records in commits that no remote branch has yet: the
   reference-number, well-square and hub-layer looks of part 5 over every earlier
   version of every project text file in those commits (as part 4 does for
   names and file-size does for sizes). It needs no private list, so it always
   runs. Pushing a branch publishes every commit on it, so records removed in
   a later commit are still published by the push; a hit says to squash or
   rewrite those commits first.
Problems are reported by file and kind, never by the matching words.
"""

import os
import re
import subprocess
import sys
import tempfile

import checklib
import private_wells

VALUES = "site/drawdown/data/values/county_values.json"
DRAWDOWN_DATA = "site/drawdown/data/"
PUBLIC_JSON = ("site/drawdown/data/value_sources.json", "site/drawdown/data/county_workbook.json",
               "site/drawdown/data/values/reproduction.json")
# The reproduction record in words (build_values.py writes it beside the values file).
PUBLIC_TEXT = ("site/drawdown/data/values/reproduction.md",)
NOTES = "site/drawdown/data/notes/"
PER_WELL_KEY = "has a per-well key"
TEXT_TYPES = (".html", ".htm", ".js", ".mjs", ".css", ".json", ".geojson", ".md", ".txt", ".svg", ".webmanifest", ".csv")
# Every other kind of text file the repository holds, for the scan of commits not yet pushed.
CODE_TYPES = (".py", ".cjs", ".ts", ".sh", ".ps1", ".yml", ".yaml", ".toml", ".cfg", ".ini", ".xml", ".tsv")


def load_privacy(root):
    """The privacy module of the repository being checked."""
    sys.path.insert(0, str(root))
    from pipeline.drawdown_values import privacy   # noqa: E402 (path set just above)
    return privacy


def use_internal_terms_setting():
    """On GitHub the private list is the INTERNAL_TERMS setting; write it to a scratch file privacy.py can read."""
    words = os.environ.get("INTERNAL_TERMS")
    if not words or os.environ.get("INTERNAL_TERMS_FILE"):
        return None
    handle = tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False, encoding="utf-8")
    handle.write(words)
    handle.close()
    os.environ["INTERNAL_TERMS_FILE"] = handle.name
    return handle.name


# The survey's tests run on a saved, cut-down copy of the published data files, under the same names (analysis/tests/saved_data.py).
SAVED_COPY = "analysis/tests/fixtures/"


def is_source_data(name):
    if name.endswith(".md"):
        return False
    if name.startswith(SAVED_COPY + "site/data/"):
        name = name.removeprefix(SAVED_COPY)
    if name.startswith("site/data/"):
        return True
    return name.startswith(DRAWDOWN_DATA) and not name.startswith((NOTES, "site/drawdown/data/values/")) and name not in PUBLIC_JSON


def public_text_files(root):
    return [n for n in checklib.repo_files(root)
            if n.lower().endswith(TEXT_TYPES)
            and (checklib.is_published_site_file(n) or n == "README.md" or n.startswith("docs/"))]


def name_patterns(privacy, terms):
    """(strict, loose): full names and internal terms always fail; a surname alone fails outside public source data."""
    full = [s for s in terms.staff if " " in s.strip()]
    surnames = [s for s in terms.staff if " " not in s.strip()]
    strict = [re.compile(privacy._any_of(t), re.I) for t in (full, terms.internal) if t]
    loose = re.compile(privacy._any_of(surnames), re.I) if surnames else None
    return strict, loose


def name_problem(name, text, strict, loose):
    """'strict', 'loose' (a surname in the project's own text), 'surname' (only counted) or None."""
    if any(p.search(text) for p in strict):
        return "strict"
    if loose and loose.search(text):
        return "surname" if is_source_data(name) else "loose"
    return None


def scan_names(report, root, privacy, terms):
    """Staff names and internal terms in every published file and doc. Returns the number of files looked at."""
    strict, loose = name_patterns(privacy, terms)
    names = public_text_files(root)
    surname_only = []
    for name in names:
        text = checklib.read_text(root / name)
        if text is None:
            continue
        found = name_problem(name, text, strict, loose)
        if found == "strict":
            report.fail(f"{name}: holds a staff name or an internal term.")
        elif found == "loose":
            report.fail(f"{name}: holds a staff name.")
        elif found == "surname":
            surname_only.append(name)
    if surname_only:
        report.note(f"{len(surname_only)} public source data files hold a word that is also a staff surname "
                    "(place, dam or owner names in public records; not failed).")
    return len(names)


def is_project_text(name):
    """A text file of this project anywhere in the repository (other people's code, fonts and map pieces left out)."""
    return name.lower().endswith(TEXT_TYPES + CODE_TYPES) and checklib.is_ours(name)


def git(root, *args, text=True, input=None):
    return subprocess.run(["git", "-C", str(root), *args], capture_output=True, text=text, check=True, input=input).stdout


def unpushed_versions(root):
    """
    (path, blob id) of every version of a project text file in commits that
    no remote branch has yet, other than the published versions in the files
    now (scan_names reads those). In a repository with no remotes this is the
    whole history of HEAD.
    """
    try:
        listing = git(root, "rev-list", "--objects", "HEAD", "--not", "--remotes")
        staged = [line.split(None, 3) for line in git(root, "ls-files", "-s").splitlines()]
    except (OSError, subprocess.CalledProcessError):
        return []   # no commits yet
    scanned = set(public_text_files(root))
    current = {sha for _, sha, _, path in (row for row in staged if len(row) == 4) if path in scanned}
    seen, out = set(), []
    for line in listing.splitlines():
        sha, _, path = line.partition(" ")
        if path and sha not in current and sha not in seen and is_project_text(path):
            seen.add(sha)
            out.append((path, sha))
    return out


def blob_texts(root, versions):
    """(path, text) of each version, read in one git cat-file run. Versions that are not UTF-8 text are left out."""
    if not versions:
        return
    raw = git(root, "cat-file", "--batch", text=False, input=("\n".join(sha for _, sha in versions) + "\n").encode())
    at = 0
    for path, _ in versions:
        end = raw.index(b"\n", at)
        header = raw[at:end].split()
        at = end + 1
        if len(header) < 3 or header[1] != b"blob":
            continue   # "missing", or not a file: nothing to read
        size = int(header[2])
        body, at = raw[at:at + size], at + size + 1
        try:
            yield path, body.decode("utf-8")
        except UnicodeDecodeError:
            continue


def unpushed_messages(root):
    """(commit id, message) of every commit that no remote branch has yet."""
    try:
        out = git(root, "log", "--format=%H%x00%B%x00", "HEAD", "--not", "--remotes")
    except (OSError, subprocess.CalledProcessError):
        return []
    parts = out.split("\0")
    return [(parts[i].strip(), parts[i + 1]) for i in range(0, len(parts) - 1, 2) if parts[i].strip()]


def scan_history(report, root, privacy, terms):
    """Staff names and internal terms in commits not yet pushed. Returns the number of file versions looked at."""
    if not checklib.is_git_top(root):
        return 0
    strict, loose = name_patterns(privacy, terms)
    versions = unpushed_versions(root)
    hits = {}
    for path, text in blob_texts(root, versions):
        found = name_problem(path, text, strict, loose)
        if found in ("strict", "loose"):
            hits[path] = "a staff name or an internal term" if found == "strict" else "a staff name"
    for path, what in sorted(hits.items()):
        report.fail(f"{path} (a version in a commit not yet on GitHub): holds {what}. Pushing would publish it; "
                    "squash or rewrite those commits first.")
    for commit, message in unpushed_messages(root):
        if name_problem("", message, strict, loose) in ("strict", "loose"):
            report.fail(f"the message of commit {commit[:12]} (not yet on GitHub) holds a staff name or an internal "
                        "term; reword it before pushing.")
    return len(versions)


def scan_well_history(report, root):
    """Part 6: private well records in commits not yet pushed. Returns the number of file versions looked at."""
    if not checklib.is_git_top(root):
        return 0
    versions = unpushed_versions(root)
    index = private_wells.read_json(root / private_wells.WELLS_DIR / "index.json")
    index = index if isinstance(index, dict) else {}
    kinds = index.get("kinds") if isinstance(index.get("kinds"), list) else None
    hub = private_wells.load_hub(root)
    for problem in private_wells.history_problems(blob_texts(root, versions), kinds, index.get("sources"), hub):
        report.fail(problem)
    return len(versions)


def main():
    args = checklib.options(__doc__.strip().splitlines()[0])
    report = checklib.Report("privacy")
    root = args.root
    if not (root / "pipeline/drawdown_values/privacy.py").is_file():
        report.fail("pipeline/drawdown_values/privacy.py is missing.")
        report.finish("")
    scratch = use_internal_terms_setting()
    try:
        privacy = load_privacy(root)
        terms = privacy.load_terms(use_env_workbook=True)
    finally:
        if scratch:
            os.unlink(scratch)

    if not (root / VALUES).is_file():
        report.fail(f"{VALUES} is missing.")
    else:
        for problem in privacy.scan_values_file(root / VALUES, terms):
            report.fail(f"{VALUES}: {problem}")

    others = [n for n in checklib.repo_files(root)
              if (n.startswith(NOTES) and n.endswith(".json")) or n in PUBLIC_JSON]
    review = []
    for name in others:
        for problem in privacy.scan_json(root / name, terms):
            if PER_WELL_KEY in problem:
                review.append(f"{name}: {problem}")
            else:
                report.fail(f"{name}: {problem}")
    for line in review:
        report.note(f"for review (not failed): {line}")

    texts = [n for n in checklib.repo_files(root) if n in PUBLIC_TEXT]
    for name in texts:
        for problem in privacy.problems_in_text(checklib.read_text(root / name) or "", terms):
            report.fail(f"{name}: {problem}")

    well_problems, looked_at = private_wells.scan(root, checklib.repo_files(root))
    for problem in well_problems:
        report.fail(problem)
    wells_part = (f"private well records checked in {looked_at['squares']} well squares, {looked_at['json']} other "
                  f"JSON files and {looked_at['texts']} text files under site/ and docs/")
    if looked_at["hub_layer"]:
        wells_part += (f"; {looked_at['hub_matched']:,} Plate 8 records match a well in the hub's well layer "
                       f"({private_wells.HUB_WELLS}), and each must give the hub's place")
    elif looked_at["squares"]:
        wells_part += f" (the hub's well layer, {private_wells.HUB_WELLS}, is not in this copy, so no cross-layer look)"
    older_wells = scan_well_history(report, root)
    if older_wells:
        wells_part += (f", and reference numbers and well squares in {older_wells} file versions of commits not yet "
                       "on GitHub")

    lists = [s for s in terms.sources if "not found" not in s and "names no file" not in s]
    if terms.staff or terms.internal:
        looked = scan_names(report, root, privacy, terms)
        older = scan_history(report, root, privacy, terms)
        names_part = f"staff names and internal terms checked in {looked} published files ({'; '.join(lists)})"
        if older:
            names_part += f", and in {older} file versions and the messages of commits not yet on GitHub"
    else:
        names_part = ("staff names and internal terms not checked here: set MGS_WORKBOOK to the workbook, "
                      "or keep the private internal-terms list at ~/.config/mo-water-data-hub/internal-terms.txt")
    report.finish(f"Values file and {len(others) + len(texts)} other public drawdown files scanned; {wells_part}; "
                  f"{names_part}.",
                  ok="Nothing private found.")


if __name__ == "__main__":
    main()
