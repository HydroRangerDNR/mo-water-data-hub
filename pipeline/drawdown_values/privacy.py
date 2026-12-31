"""
Keep private words out of anything the drawdown values pipeline writes.

The values file is public. The workbook it comes from is not: its Pump Tests
sheet names private well owners, MGS WL numbers and internal file locations,
and its Start Here sheet names the staff who reviewed it. Two functions guard
the public file:

    clean_text(text, terms)     returns the text with private words removed
    scan_values_file(path)      returns a list of problems (empty when clean)

What is removed, and why:

- Staff names. They are never typed into this repository. They are taken at
  run time from the workbook's reviewer line on Start Here ("Reviewed by MGS
  (...)"), and from the private internal-terms list when it exists (the same
  list .githooks/check_internal_terms.sh reads: INTERNAL_TERMS_FILE, or
  ~/.config/mo-water-data-hub/internal-terms.txt). A name from the reviewer
  line becomes "MGS staff"; a term from the private list is dropped.
- The word Basecamp (an internal file system), with any file number after it.
- MGS WL numbers: "WL 12345" in any form, and the WL numbers the workbook's
  Pump Tests sheet lists, wherever they stand alone.
- Owner names. A well on Pump Tests with no public water system ID that is not
  named for a city, district or agency belongs to a private owner (a person or
  a business). Its owner name becomes "private" ("the Smith well" -> "the
  private well"). Public water system names are allowed (DEC-70), so they stay.
  A published test site named for a person, "The Smith test (site 2)", is
  written by its number, "The site 2 test".
- Street addresses (a house number and a street) and post office boxes.

Text with nothing to remove is returned unchanged, character for character.
Problems found by the scan are reported by place and kind, never by the
matching words, so the check output does not repeat a private word.
"""

import json
import os
import re
from dataclasses import dataclass, field
from pathlib import Path

INTERNAL_TERMS_DEFAULT = "~/.config/mo-water-data-hub/internal-terms.txt"

# Public place names (Census towns and communities, and counties) that the
# drawdown tool already publishes. A well named only for a town ("Salisbury
# production well") is that town's well, not a private owner's.
PLACES_FILE = Path(__file__).resolve().parents[2] / "site" / "drawdown" / "data" / "places.json"

STAFF_REPLACEMENT = "MGS staff"

BASECAMP = re.compile(r"\bBasecamp\b(?:\s+(?:files?|projects?)\s+(?:no\.\s*)?#?\d+)?", re.IGNORECASE)

# "WL 12345", "WL#12345", "WL-12345", "MGS WL number 12345", "WL no. 12345".
WL_NUMBER = re.compile(r"\b(?:MGS\s+)?WL(?:\s*(?:numbers?|nos?\.?|#|-)\s*|\s+)#?\s*\d{3,}\b")

# A house number, up to three capitalized words (or a direction such as "E."),
# and a street word: "600 E. County Rd.", "50 N. Eisenhower St.".
STREET_WORDS = (r"St|Street|Rd|Road|Ave|Avenue|Dr|Drive|Ln|Lane|Blvd|Boulevard|Hwy|Highway|Ct|Court|"
                r"Pkwy|Parkway|Pl|Place|Ter|Terrace|Cir|Circle|Trl|Trail")
ADDRESS = re.compile(rf"\b\d{{1,6}}\s+(?:[A-Z][\w'.-]*\s+){{1,3}}(?:{STREET_WORDS})\b\.?")
PO_BOX = re.compile(r"\bP\.?\s?O\.?\s+Box\s+\d+\b", re.IGNORECASE)

# A test site named for a person in a published report: "The Smith test (site 2)".
NAMED_TEST_SITE = re.compile(r"\b([Tt]he) ([A-Z][a-z]+) test \(site (\d+)\)")

# Words that mark a well as belonging to a public body (city, district, agency).
PUBLIC_BODY = re.compile(
    r"(?<!\w)(?:city|village|town|county|co\.|pwsd|public water|water district|water co\.?|water assn\.?|"
    r"water association|utilities|usace|u\.s\.|army|corps|ft\.|fort|afb|state|penitentiary|corr\.|"
    r"correctional|park board|school district|university|department|dept\.)(?!\w)",
    re.IGNORECASE)

# Words that show an owner name is a business or a place, not a person.
BUSINESS_WORDS = {
    "academy", "american", "apartments", "area", "arena", "board", "camp", "cement", "center", "church",
    "club", "company", "course", "dairy", "development", "district", "elec", "elect", "electric",
    "estates", "farm", "foods", "general", "golf", "grove", "hatchery", "hills", "hotel", "industrial",
    "inn", "lake", "lakes", "laundry", "lodge", "market", "mill", "motel", "mountain", "nursery", "park",
    "petcare", "plant", "production", "ranch", "resort", "school", "site", "store", "subdivision",
    "valley", "water",
}

# After an owner name, these words mean the name labels a well or a test.
WELL_CONTEXT = r"\s+(?:irrigation\s+|production\s+|test\s+|supply\s+)?(?:wells?|tests?|farm|site)\b"

NAME_WORD = re.compile(r"^(?:[A-Z][a-zA-Z']*[a-z][a-zA-Z']*|[A-Z]\.(?:\s?[A-Z]\.)*)$")


@dataclass
class Terms:
    """The private words to remove, collected at run time. Never saved anywhere."""
    staff: list = field(default_factory=list)          # full names, then surnames
    internal: list = field(default_factory=list)       # the private internal-terms list
    owner_phrases: list = field(default_factory=list)  # full owner names (people and businesses)
    owner_surnames: list = field(default_factory=list)  # surnames of private owners who are people
    owner_well_words: list = field(default_factory=list)  # a word removed only before "well" or "test"
    wl_numbers: set = field(default_factory=set)       # WL numbers listed on Pump Tests
    sources: list = field(default_factory=list)        # which lists were loaded, for check output
    _compiled: list = field(default=None, repr=False, compare=False)  # patterns, built once (_patterns)

    def merged(self, other):
        return Terms(
            staff=_unique(self.staff + other.staff),
            internal=_unique(self.internal + other.internal),
            owner_phrases=_unique(self.owner_phrases + other.owner_phrases),
            owner_surnames=_unique(self.owner_surnames + other.owner_surnames),
            owner_well_words=_unique(self.owner_well_words + other.owner_well_words),
            wl_numbers=set(self.wl_numbers) | set(other.wl_numbers),
            sources=self.sources + other.sources,
        )


def _unique(items):
    """Drop repeats and blanks, and sort longest first, so "Ann Lee" is matched before "Lee"."""
    seen, out = set(), []
    for item in items:
        key = item.casefold()
        if item and key not in seen:
            seen.add(key)
            out.append(item)
    return sorted(out, key=lambda s: (-len(s), s.casefold()))


# ---------------------------------------------------------------- collecting the terms

def internal_terms_path():
    """Where the private internal-terms list lives (same rule as .githooks/check_internal_terms.sh)."""
    return Path(os.path.expanduser(os.environ.get("INTERNAL_TERMS_FILE") or INTERNAL_TERMS_DEFAULT))


def read_internal_terms(path=None):
    """The private list, one term per line, blank lines dropped. Empty when the file does not exist."""
    path = Path(path) if path else internal_terms_path()
    if not path.is_file():
        return Terms(sources=["internal-terms list: not found"])
    lines = path.read_text(encoding="utf-8").splitlines()
    return Terms(internal=_unique([line.strip() for line in lines if line.strip()]),
                 sources=["internal-terms list"])


def owner_part(well_name):
    """
    The owner part of a well name: "Pat Smith well, 10 miles south" -> "Pat Smith",
    "Acme Cement #1" -> "Acme Cement", "Pat Lee irrigation well 3" -> "Pat Lee".
    """
    name = re.split(r"[,(*/]| - |- ", well_name)[0]
    name = re.sub(r"\s*#.*$", "", name)
    name = re.sub(r"\s+(?:(?:irrigation|production|test|city)\s+)?wells?\b.*$", "", name, flags=re.IGNORECASE)
    name = re.sub(r"\s+irrigation\b.*$", "", name, flags=re.IGNORECASE)
    name = re.sub(r"\s+(?:inc\.?|llc|co\.)$", "", name, flags=re.IGNORECASE)
    return name.strip()


def looks_like_a_person(owner):
    """Two or three name-shaped words ("Pat Lee", "S.R. Lee") with no business word."""
    words = owner.split()
    if not 2 <= len(words) <= 3:
        return False
    if any(w.casefold().strip(".") in BUSINESS_WORDS for w in words):
        return False
    if not all(NAME_WORD.match(w) for w in words):
        return False
    return not re.match(r"^[A-Z]\.", words[-1])   # the last word must be a surname, not an initial


def public_place_names(path=PLACES_FILE):
    """Town, community and county names from places.json, compared without case. Empty if the file is missing."""
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return set()
    names = set()
    for row in data.get("rows", []):
        if len(row) >= 2 and row[1] in ("town", "community", "county") and isinstance(row[0], str):
            names.add(row[0].casefold())
            names.add(re.sub(r"\s+county$", "", row[0], flags=re.IGNORECASE).casefold())
    return names


def _words(text):
    return {w.casefold() for w in re.findall(r"[A-Za-z][A-Za-z']{2,}", text or "")}


def terms_from_workbook(workbook):
    """
    Staff names, private owner names and WL numbers from a records.Workbook.

    Public names (counties, public water systems, wells named for a city or
    district) are collected too, but only to avoid removing a place name that
    a private owner happens to share; they are never removed.
    """
    staff = []
    for name in workbook.reviewer_names:
        staff.append(name)
        surname = name.split()[-1] if name.split() else ""
        if len(surname) >= 3:
            staff.append(surname)

    places = public_place_names()
    public_words = set()
    for place in places:
        public_words |= _words(place)
    for row in workbook.aquifer_rows:
        public_words |= _words(row.county)
    for test in workbook.public_well_tests:
        public_words |= _words(test.water_system) | _words(test.county)
    private_wells = []
    for test in workbook.pump_tests:
        if test.water_system_id or PUBLIC_BODY.search(test.well) or re.search(r"\bcity\s+well", test.well, re.I):
            public_words |= _words(test.well)
        elif test.well:
            private_wells.append(test.well)

    phrases, surnames, well_words = [], [], []
    for well in private_wells:
        owner = owner_part(well)
        if not owner or owner.casefold() in places:
            continue   # nothing left, or a town's own well ("Kahoka production well")
        phrases.append(owner)
        if looks_like_a_person(owner):
            surname = owner.split()[-1]
            # A surname that is also a public place name is removed only where it labels a well.
            (well_words if surname.casefold() in public_words else surnames).append(surname)
        else:
            first = owner.split()[0].strip(".,'")
            if len(first) >= 3 and first.casefold() not in public_words and first.casefold() not in BUSINESS_WORDS:
                well_words.append(first)

    wl_numbers = set()
    for test in workbook.pump_tests:
        wl_numbers |= set(re.findall(r"\d{5,}", test.wl_number or ""))

    return Terms(staff=_unique(staff), owner_phrases=_unique(phrases), owner_surnames=_unique(surnames),
                 owner_well_words=_unique(well_words), wl_numbers=wl_numbers,
                 sources=["workbook: reviewer line, Pump Tests owners and WL numbers"])


def load_terms(workbook=None, use_env_workbook=False):
    """
    Every list available here: the private internal-terms list, plus the given
    workbook (or, with use_env_workbook, the one MGS_WORKBOOK names).
    """
    terms = read_internal_terms()
    if workbook is None and use_env_workbook and os.environ.get("MGS_WORKBOOK"):
        path = Path(os.environ["MGS_WORKBOOK"])
        if path.is_file():
            from pipeline.drawdown_values.read_workbook import read_workbook
            workbook = read_workbook(path)
        else:
            terms.sources.append("workbook: MGS_WORKBOOK names no file")
    if workbook is not None:
        terms = terms.merged(terms_from_workbook(workbook))
    return terms


# ---------------------------------------------------------------- the patterns

def _any_of(terms):
    """One pattern for several terms, each as a whole word or phrase (the same idea as grep -w)."""
    return r"(?<![\w])(?:" + "|".join(re.escape(term) for term in terms) + r")(?![\w])"


def _owner_pattern(names, ignore_case, only_before_well):
    flags = re.IGNORECASE if ignore_case else 0
    tail = rf"(?:'s)?(?=({WELL_CONTEXT}))" if only_before_well else rf"(?:'s)?(?=({WELL_CONTEXT})?)"
    return re.compile(_any_of(names) + tail, flags)


def _owner_replacement(match):
    # Before "well" or "test", the name becomes the word "private": "the Smith well" -> "the private well".
    return "private" if match.group(1) else "a private owner"


def _patterns(terms):
    """
    (kind, compiled pattern, replacement) in the order they are applied.

    Terms of one kind are joined into one pattern (longest first, so a full
    name goes before the surname inside it), and the list is built once per
    Terms, because the scan runs it over every string in the values file.
    """
    if terms._compiled is not None:
        return terms._compiled
    out = []
    if terms.internal:
        out.append(("an internal term", re.compile(_any_of(terms.internal), re.IGNORECASE), ""))
    if terms.staff:
        out.append(("a staff name", re.compile(_any_of(terms.staff), re.IGNORECASE), STAFF_REPLACEMENT))
    out.append(("the word Basecamp", BASECAMP, ""))
    out.append(("an MGS WL number", WL_NUMBER, ""))
    if terms.wl_numbers:
        numbers = "|".join(sorted(terms.wl_numbers))
        out.append(("an MGS WL number", re.compile(r"(?<![\d,.])(?:" + numbers + r")(?![\d,])"), ""))
    out.append(("a street address", ADDRESS, ""))
    out.append(("a post office box", PO_BOX, ""))
    if terms.owner_phrases:
        out.append(("a private owner name", _owner_pattern(terms.owner_phrases, True, False), _owner_replacement))
    if terms.owner_surnames:
        out.append(("a private owner name", _owner_pattern(terms.owner_surnames, False, False), _owner_replacement))
    if terms.owner_well_words:
        out.append(("a private owner name", _owner_pattern(terms.owner_well_words, False, True), _owner_replacement))
    out.append(("a test site named for a person", NAMED_TEST_SITE, r"\1 site \3 test"))
    terms._compiled = out
    return out


_DEFAULT_TERMS = None


def _default_terms():
    global _DEFAULT_TERMS
    if _DEFAULT_TERMS is None:
        _DEFAULT_TERMS = load_terms()
    return _DEFAULT_TERMS


def _tidy(text):
    """Close up the gaps a removal leaves: double spaces, empty brackets, a space before a comma."""
    text = re.sub(r"\(\s*[,;]?\s*\)", "", text)
    text = re.sub(r"\(\s+", "(", text)
    text = re.sub(r"\s+([,.;:)])", r"\1", text)
    text = re.sub(r",\s*,", ",", text)
    text = re.sub(r"[,;]\s*(?=[.)]|$)", "", text)   # a comma left before a full stop or at the end
    text = re.sub(rf"\b{STAFF_REPLACEMENT}(?:,? and {STAFF_REPLACEMENT})+", STAFF_REPLACEMENT, text)
    text = re.sub(r"[ \t]{2,}", " ", text)
    return text.strip()


# ---------------------------------------------------------------- the two functions

def clean_text(text, terms=None):
    """
    The text with staff names, Basecamp, MGS WL numbers, private owner names and
    addresses removed. terms comes from load_terms(); without it only the
    private internal-terms list and the fixed patterns are used.
    """
    if text is None:
        return None
    terms = terms if terms is not None else _default_terms()
    cleaned = text
    for _kind, pattern, replacement in _patterns(terms):
        cleaned = pattern.sub(replacement, cleaned)
    if cleaned == text:
        return text
    return _tidy(cleaned)


def problems_in_text(text, terms=None):
    """The kinds of private words in a piece of text (empty when clean)."""
    terms = terms if terms is not None else _default_terms()
    kinds = []
    for kind, pattern, _replacement in _patterns(terms):
        if pattern.search(text) and kind not in kinds:
            kinds.append(kind)
    return kinds


# Keys that only per-well data would use. The values file holds county rows only.
PER_WELL_KEYS = {
    "well", "wells", "well_name", "well_group", "pump_test", "pump_tests", "public_well_test",
    "public_well_tests", "owner", "owners", "address", "addresses", "wl", "wl_number", "wl_numbers",
    "water_system_id", "test_date", "location_in_source",
}


def _walk(value, where):
    """Every (place, key or None, string) in a JSON value."""
    if isinstance(value, dict):
        for key, item in value.items():
            yield where, key, None
            yield from _walk(item, f"{where}.{key}" if where else key)
    elif isinstance(value, list):
        for index, item in enumerate(value):
            yield from _walk(item, f"{where}[{index}]")
    elif isinstance(value, str):
        yield where, None, value


def _read_json(path):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8")), []
    except (OSError, ValueError) as error:
        return None, [f"{path}: cannot be read as JSON ({error.__class__.__name__})."]


def scan_json(path, terms=None):
    """
    Problems in any JSON file written for the public site (for example the
    drawdown notes): every key and string is checked for a staff name, an
    internal term, Basecamp, an MGS WL number, a private owner name, a street
    address or a post office box, and for keys that only per-well data uses.
    """
    terms = terms if terms is not None else load_terms(use_env_workbook=True)
    data, problems = _read_json(path)
    if data is None:
        return problems
    return _scan_data(data, terms)


def _scan_data(data, terms):
    problems = []
    for where, key, text in _walk(data, ""):
        if key is not None:
            if key.casefold() in PER_WELL_KEYS:
                problems.append(f"{where or 'top'}: has a per-well key '{key}'.")
            for kind in problems_in_text(key, terms):
                problems.append(f"{where or 'top'}: a key holds {kind}.")
        else:
            for kind in problems_in_text(text, terms):
                problems.append(f"{where}: holds {kind}.")
    return problems


def scan_values_file(path, terms=None):
    """
    Problems in a values file, as plain sentences; an empty list means clean.

    Everything scan_json checks, plus the shape of a county file: a list of
    rows, one per county and aquifer slot, each keyed "County|Slot". Without
    terms it uses the internal-terms list and, when MGS_WORKBOOK is set, the
    workbook's own names.
    """
    terms = terms if terms is not None else load_terms(use_env_workbook=True)
    data, problems = _read_json(path)
    if data is None:
        return problems
    problems = _scan_data(data, terms)
    rows = data.get("rows") if isinstance(data, dict) else None
    if not isinstance(rows, list):
        problems.append("top: has no list of rows.")
    else:
        seen = set()
        for index, row in enumerate(rows):
            if not isinstance(row, dict) or not row.get("county") or not row.get("slot"):
                problems.append(f"rows[{index}]: is not a county and aquifer-slot row.")
                continue
            key = f"{row['county']}|{row['slot']}"
            if row.get("key") != key:
                problems.append(f"rows[{index}]: key does not match its county and slot.")
            if key in seen:
                problems.append(f"rows[{index}]: a second row for the same county and slot.")
            seen.add(key)
    return problems
