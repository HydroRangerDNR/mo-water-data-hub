"""
Rules A to I for the county drawdown values, written a second time.

This is the second, separate implementation that MASTER_BRIEF item 3 and
DEC-77 ask for. It was written from the brief, ARCHITECTURE.md sections 5.1
and 5.2, and the Start Here and Methods sheets of the DNR county workbook
(reviewed by Missouri Geological Survey staff on December 30, 2026), without
reading rules.py. tests/test_rules_agree.py runs both implementations on the
same cases and fails on any answer where they differ, so a slip in one of
them shows up as a disagreement instead of a wrong county value.

Where the older plain-language rules guide and the workbook differ, the
workbook governs (ARCHITECTURE 5.1):
  - Cooper-Jacob straight-line fits start at 15 minutes (the guide said 30).
  - The 5 ft and 50 gpm floors apply only to the Ozark, Cambrian-Ordovician,
    St. Francois and Wilcox aquifers, never to glacial drift or alluvium.
  - A "large" withdrawal is undefined, so no size alone calls for a site test.
  - SPADE well 1 and Eureka well 9 are removed.
  - The St. Clair County test (1.25 ft at 40 gpm) is listed, not used.

Every rule is a plain function that takes records from records.py (or plain
numbers) and returns an Answer: the value, a plain-language reason, and a
detail dict with the numbers behind it. Missing inputs give None ("not
available"), never zero.

Units: T in ft²/day, S without a unit, rates in gpm, drawdown in feet,
time in minutes for test readings and days for the Theis estimate.
"""

import math
import re
from dataclasses import dataclass, field
from typing import Optional

from pipeline.drawdown_values.records import Range3


# ---------------------------------------------------------------- settled numbers

FIT_START_MINUTES = 15                 # B1: Start Here says fits start at 15 minutes
FLOOR_DRAWDOWN_FT = 5                  # A3
FLOOR_RATE_GPM = 50                    # A3
FLOORED_AQUIFERS = ("Ozark", "Cambrian-Ordovician", "St. Francois", "Wilcox")  # A3, Start Here
THEIS_DAYS = 1                         # B2: one day of pumping, no well losses
B2_STORAGE = {"bedrock": 0.0001, "drift": 0.001, "alluvium": 0.2}
FALLBACK_T = 984                       # D: the USGS median for 421 lower Ozark wells
PLAUSIBLE_S = (0.00001, 0.3)           # F
KARST_LOW_S = 0.0002                   # F, Methods sheet B2
KARST_HIGH_S_MAX = 0.02                # F, Methods sheet B2: "high S (up to 0.02)"
KARST_METHOD = "B2"                    # Methods sheet: unconfined to semiconfined Ozark in karst
TIMES_APART = 3                        # G: "differ by more than 3 times"
T_PER_SPECIFIC_CAPACITY = 267          # H: ft²/day per gpm/ft (WRI 82-27, table 8)
H_LOW_SHARE, H_HIGH_SHARE = 0.5, 1.5   # H: range half to 1.5 times
SITE_TEST_RATINGS = (4, 5)             # I
LARGE_WITHDRAWAL = None                # I: MGS left "large" undefined on December 30, 2026

# One gallon is 231 cubic inches, so 1 gpm = 231 * 1440 / 1728 = 192.5 ft³/day.
CUBIC_FEET_PER_DAY_PER_GPM = 231 * 1440 / 1728

RATING_WORDS = {
    1: "Aquifer test in county",
    2: "Well tests (3 or more)",
    3: "Well tests (1 or 2) plus model",
    4: "Calibrated model only",
    5: "Regional or analog value",
}

# The settings as the values file states them (ARCHITECTURE 5.3, "rules").
SETTINGS = {
    "A3_floor": {"drawdown_ft": FLOOR_DRAWDOWN_FT, "rate_gpm": FLOOR_RATE_GPM,
                 "aquifers": list(FLOORED_AQUIFERS)},
    "B1_fit_start_min": FIT_START_MINUTES,
    "D_fallback_T": FALLBACK_T,
    "G_ratio": TIMES_APART,
    "H_T_per_specific_capacity": T_PER_SPECIFIC_CAPACITY,
    "F_plausible": list(PLAUSIBLE_S),
    "F_karst": {"low": KARST_LOW_S, "high_max": KARST_HIGH_S_MAX},
    "large_withdrawal": LARGE_WITHDRAWAL,
}


@dataclass
class Answer:
    """What a rule decided (value), why in plain words (reason), and the numbers behind it (detail)."""
    value: object
    reason: str
    detail: dict = field(default_factory=dict)


# ---------------------------------------------------------------- small helpers

def _text(value):
    return "" if value is None else str(value)


def _lower(value):
    return " ".join(_text(value).split()).casefold()


def _number(value):
    """A usable positive number, or None. Zero and negatives are not values here."""
    if value is None or isinstance(value, bool):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if math.isnan(number) or number <= 0:
        return None
    return number


def _fmt(number):
    """A number for a reason sentence: 3 significant figures, with thousands commas."""
    if number is None:
        return "not available"
    if number == 0:
        return "0"
    digits = 3 - int(math.floor(math.log10(abs(number)))) - 1
    rounded = round(number, digits)
    if rounded == int(rounded):
        return f"{int(rounded):,}"
    return f"{rounded:,.{max(digits, 0)}f}".rstrip("0").rstrip(".")


def sig3(number):
    """Round to 3 significant figures, as the workbook shows its values (2225.67 -> 2230)."""
    if number is None:
        return None
    if number == 0:
        return 0
    digits = 3 - int(math.floor(math.log10(abs(number)))) - 1
    rounded = round(number, digits)
    return int(rounded) if rounded == int(rounded) else rounded


def geometric_mean(values):
    """Multiply the values and take the root. Why: T ranges over factors of 100, so ratios matter, not sums."""
    values = [v for v in (_number(x) for x in values) if v is not None]
    if not values:
        return None
    return math.exp(sum(math.log(v) for v in values) / len(values))


def _median(values):
    ordered = sorted(values)
    n = len(ordered)
    if n == 0:
        return None
    middle = n // 2
    if n % 2:
        return ordered[middle]
    return (ordered[middle - 1] + ordered[middle]) / 2


def percentile(values, share):
    """
    The percentile with straight-line interpolation between ranked values
    (the same as Excel's PERCENTILE.INC): for 100, 200, 300, 400, 500 the
    10th percentile is 140.
    """
    ordered = sorted(values)
    if not ordered:
        return None
    position = (len(ordered) - 1) * share
    below = math.floor(position)
    above = min(below + 1, len(ordered) - 1)
    return ordered[below] + (ordered[above] - ordered[below]) * (position - below)


def aquifer_kind(text):
    """
    Sort an aquifer or slot name into bedrock, drift or alluvium.

    Why: B2's assumed storage and A3's exemptions depend on it. Buried
    valleys are drift; then "Tributary" and names with "alluvium" are
    alluvium (also "Alluvium over glacial till"); till and glacial deposits
    are drift; everything else is rock.
    """
    words = _lower(text)
    # A buried valley is glacial drift even when its name says alluvium ("Buried valley alluvium").
    if "buried" in words:
        return "drift"
    if "alluvi" in words or "tributary" in words:
        return "alluvium"
    if "drift" in words or "glacial" in words or "till" in words:
        return "drift"
    return "bedrock"


def floored_aquifer(text):
    """The A3 aquifer a name belongs to (Ozark, Cambrian-Ordovician, St. Francois or Wilcox), or None."""
    words = _lower(text).replace("saint ", "st. ").replace("st francois", "st. francois")
    if not words or aquifer_kind(words) != "bedrock":
        return None
    for name in ("Cambrian-Ordovician", "St. Francois", "Wilcox", "Ozark"):
        if name.casefold() in words.replace("cambrian ordovician", "cambrian-ordovician"):
            return name
    return None


def _late_T(item):
    """The T one analysis gives: a plain number, a pump test's last line (B3), or a public record's estimate."""
    if isinstance(item, (int, float)) and not isinstance(item, bool):
        return _number(item)
    values = getattr(item, "T_values", None)
    if values:
        return _number(values[-1])
    return _number(getattr(item, "T_estimated", None))


def _well_key(item, index):
    """Analyses of the same well share a key, so repeat analyses can be combined (rule D)."""
    group = getattr(item, "well_group", None)
    if group:
        return ("group", _lower(getattr(item, "county", "")), _lower(group))
    return ("single", index)


def well_values(items):
    """
    One T per well. Repeat analyses of one well are combined first with a
    geometric mean, so one well tested twice still counts once (Start Here:
    "Repeat analyses of one well are averaged first"; the county values in
    the workbook use the geometric mean, for example Barry 10th percentile 315).
    Items without a T are skipped.
    """
    grouped = {}
    for index, item in enumerate(items):
        T = _late_T(item)
        if T is None:
            continue
        grouped.setdefault(_well_key(item, index), []).append(T)
    return [geometric_mean(ts) for ts in grouped.values()]


# ---------------------------------------------------------------- Part A: which tests count

# Where a remark in the Notes column came from. Each source is judged on its own words.
_REMARK_START = re.compile(r"(MGS list:|MGS note:|MGS analysis|MGS plot|Chart note:)", re.IGNORECASE)

# Words that say a test is a problem. Used on MGS's list remarks and MGS's analyses.
_PROBLEM_WORDS = (
    "questionable", "bad pt", "bad test", "don't use", "do not use", "not usable", "unusable",
    "did not stress", "not stress", "stressed enough", "not enough data", "too few", "insufficient",
    "poor", "too short", "not long enough", "for long enough", "less than optimal", "duration",
    "discrep", "missing a page", "revisit", "retest", "conclusive", "reported swl",
)

# In an MGS note on a result MGS still reported, only an outright set-aside counts.
_SET_ASIDE_WORDS = ("bad pt", "bad test", "don't use", "do not use", "not usable", "unusable", "questionable")
_HEDGE_WORDS = re.compile(r"\b(could|might|may|possibly|would|should)\b")

# The workbook's own notes set a few tests aside for the same reasons A1 names (too short,
# too few readings): "Pump ran only about 10 minutes, too short to use", "Not used: too
# short", "Early data only". The workbook does not use those tests.
_TOO_SHORT_WORDS = ("too short", "early data only", "too few readings")


def _remarks(notes):
    """Split the Notes text into (source, words) remarks: 'MGS list', 'MGS note', ... or 'workbook'."""
    text = _text(notes)
    pieces = _REMARK_START.split(text)
    remarks = []
    if pieces and pieces[0].strip():
        remarks.append(("workbook", pieces[0].strip()))
    for marker, words in zip(pieces[1::2], pieces[2::2]):
        source = marker.rstrip(":").strip().casefold()
        remarks.append((source, (marker + words).strip()))
    return remarks


def a1_flagged(test):
    """
    A1. A test MGS marked questionable or bad is listed, not used.

    MGS's own remarks are the evidence: a remark from MGS's test list, an MGS
    analysis that says the test fell short, or a chart note such as "Bad PT -
    don't use". A remark MGS wrote on a result it still reported ("MGS note:
    may not have stressed well, can at least calculate recovery though") is a
    caution, not a flag, unless it sets the test aside outright. A workbook note
    that calls the test too short or early data only flags it too, as the rules
    guide's A1 ("too short, too few readings") and the workbook's Used column do.
    """
    for source, words in _remarks(getattr(test, "notes", "")):
        lowered = _lower(words)
        if source in ("mgs list", "mgs analysis", "chart note"):
            hits = [w for w in _PROBLEM_WORDS if w in lowered]
            if hits:
                return Answer(True, f"MGS marked this test as a problem ({words}), so it is listed, not used.",
                              {"source": source, "words": hits})
        elif source == "workbook":
            # The workbook's own note can set a test aside too ("Questionable test."), unless it only hedges.
            short = [w for w in _TOO_SHORT_WORDS if w in lowered]
            if short:
                return Answer(True, f"The test is too short to give T ({words}), so it is listed, not used.",
                              {"source": source, "words": short})
            aside = [w for w in _SET_ASIDE_WORDS if w in lowered] if not _HEDGE_WORDS.search(lowered) else []
            if aside:
                return Answer(True, f"The workbook's own note sets this test aside ({words}), so it is listed, not used.",
                              {"source": source, "words": aside})
        elif source == "mgs note":
            hits = [w for w in _SET_ASIDE_WORDS if w in lowered]
            if hits and not _HEDGE_WORDS.search(lowered):
                return Answer(True, f"An MGS note sets this test aside ({words}), so it is listed, not used.",
                              {"source": source, "words": hits})
    return Answer(False, "MGS did not mark this test questionable or bad.", {})


# Wells MoDNR directed be removed on December 30, 2026: (county, words that must all be in the name).
REMOVED_WELLS = (
    ("Montgomery", re.compile(r"\bspade\b.*\bwell\s*#?\s*1\b", re.IGNORECASE), "SPADE well 1"),
    ("St. Louis", re.compile(r"\beureka\b.*(?:\bwell\s*#?\s*|#\s*)9\b", re.IGNORECASE), "Eureka well 9"),
)

_NO_DRAWDOWN_WORDS = (
    "too small to measure", "came back to static while", "came back up while", "recovered while pumping",
    "below the end of the airline", "below the airline", "no drawdown recorded", "no drawdown to analyze",
    "barely moved", "rule a2", "rules a2",
)


def a2_no_measurable_drawdown(test):
    """
    A2. A test with no measurable drawdown is not used: the level barely
    moved, came back up while the pump still ran, or fell below the end of
    the airline so the true level is unknown. With almost no drawdown the
    computed T is far too high, which would make neighbors' drawdown look
    small. SPADE well 1 and Eureka well 9 were removed for this reason at
    MoDNR's direction on December 30, 2026.
    """
    name = _text(getattr(test, "well", ""))
    county = _lower(getattr(test, "county", ""))
    for removed_county, pattern, label in REMOVED_WELLS:
        if pattern.search(name) and (not county or county == removed_county.casefold()):
            return Answer(True, f"{label} was removed from the county value at MoDNR's direction on "
                                f"December 30, 2026: its drawdown was too small to measure T.",
                          {"removed_well": label})
    said = _lower(getattr(test, "notes", "")) + " | " + _lower(getattr(test, "analysis_method", ""))
    hits = [w for w in _NO_DRAWDOWN_WORDS if w in said]
    if hits:
        return Answer(True, "The test shows no measurable drawdown, so T cannot be read from it.",
                      {"words": hits})
    return Answer(False, "The test shows a measurable drawdown.", {})


_DRAWDOWN_IN_NOTES = (
    re.compile(r"\bdrawdown (?:steady at |only |of )?(\d[\d,]*(?:\.\d+)?) ft(?: (\d+(?:\.\d+)?) in)?", re.IGNORECASE),
    re.compile(r"\blevel steady at (\d[\d,]*(?:\.\d+)?) ft of drawdown", re.IGNORECASE),
)


def drawdown_of(record):
    """
    The drawdown of a yield-and-drawdown record in feet, or None.

    Public well records and some pump tests carry it as a number. Pump tests
    on the Pump Tests sheet have no drawdown column, so the first drawdown
    the notes state ("Drawdown steady at 4.6 ft", "drawdown only 1 ft 3 in")
    is read instead.
    """
    given = getattr(record, "drawdown_ft", None)
    if given is not None:
        return float(given)
    notes = _text(getattr(record, "notes", ""))
    for pattern in _DRAWDOWN_IN_NOTES:
        match = pattern.search(notes)
        if match:
            feet = float(match.group(1).replace(",", ""))
            inches = match.group(2) if match.lastindex and match.lastindex >= 2 else None
            return feet + (float(inches) / 12 if inches else 0.0)
    return None


def is_yield_record(record):
    """True for a yield-and-drawdown record: every public well record, and pump tests worked that way."""
    if hasattr(record, "yield_gpm"):
        return True
    method = _lower(getattr(record, "analysis_method", ""))
    return "yield and drawdown" in method or "specific capacity" in method


def a3_below_floor(record, aquifer=None):
    """
    A3. A yield-and-drawdown record with under 5 ft of drawdown or under
    50 gpm is not used for Ozark, Cambrian-Ordovician, St. Francois or Wilcox
    values. Per the MGS review these floors do not apply to glacial drift or
    alluvial aquifers. Curve-type tests are judged by A1 and A2, not floors.

    aquifer is the county row's aquifer, used when the record names none.
    """
    if not is_yield_record(record):
        return Answer(False, "Floors apply only to yield-and-drawdown records; this is a curve-type test.",
                      {"floored": False})
    named = getattr(record, "aquifer", None)
    slot = getattr(record, "slot", None)
    for text in (named, slot):
        kind = aquifer_kind(text) if text else None
        if kind == "drift":
            return Answer(False, "The 5 ft and 50 gpm floors do not apply to glacial drift (MGS review).",
                          {"floored": False, "kind": kind})
        if kind == "alluvium":
            return Answer(False, "The 5 ft and 50 gpm floors do not apply to alluvium (MGS review).",
                          {"floored": False, "kind": kind})
    which = floored_aquifer(named) or floored_aquifer(slot) or floored_aquifer(aquifer)
    if which is None:
        shown = named or aquifer or slot or "not given"
        return Answer(False, f"The aquifer ({shown}) is not one the floors apply to, or is not given.",
                      {"floored": False})
    # A rate of 0 gpm as written is a stated number under the 50 gpm floor, not a missing one.
    written = getattr(record, "yield_gpm", None) if hasattr(record, "yield_gpm") else getattr(record, "rate_gpm", None)
    rate = 0.0 if written == 0 and not isinstance(written, bool) else _number(written)
    drawdown = drawdown_of(record)
    short = []
    if drawdown is not None and drawdown < FLOOR_DRAWDOWN_FT:
        short.append(f"under {FLOOR_DRAWDOWN_FT} ft of drawdown ({_fmt(drawdown)} ft)")
    if rate is not None and rate < FLOOR_RATE_GPM:
        short.append(f"under {FLOOR_RATE_GPM} gpm ({_fmt(rate)} gpm)")
    detail = {"floored": True, "aquifer": which, "drawdown_ft": drawdown, "rate_gpm": rate}
    if short:
        return Answer(True, f"{which} yield-and-drawdown record " + " and ".join(short) +
                      ": listed, not used.", detail)
    if drawdown is None and rate is None:
        return Answer(False, "Neither the drawdown nor the rate is given, so the floors cannot be checked.", detail)
    return Answer(False, f"The record meets the {which} floors of {FLOOR_DRAWDOWN_FT} ft and {FLOOR_RATE_GPM} gpm.",
                  detail)


_GENERIC_NAME_WORDS = {
    "pws", "pwsd", "co", "county", "city", "of", "the", "water", "district", "public", "supply",
    "consolidated", "cons", "inc", "llc", "well", "wells", "test", "pump", "no", "and", "village",
    "town", "utilities", "utility", "company", "corp", "assn", "association", "system", "st", "mo",
    "rd", "hwy", "e", "w", "n", "s",
}


_DIRECTION_WORDS = {"north", "south", "east", "west"}


def _words(text):
    return {w for w in re.findall(r"[a-z]+", _lower(text)) if len(w) > 2 and w not in _GENERIC_NAME_WORDS}


def _district_number(text):
    match = re.search(r"\bpwsd\s*#?\s*(\d+)", _lower(text))
    return match.group(1) if match else None


def _well_number_of_record(record):
    """'Well #15, 770 Barry Co. Farm Rd.' -> '15'; 'Red Rock Well #2' -> '2'; '1B - Hill Well' -> '1b'."""
    text = _lower(getattr(record, "well", ""))
    match = re.search(r"\bwell\s*#?\s*(\d+[a-z]?)\b", text) or re.match(r"^#?\s*(\d+[a-z]?)\b", text)
    return match.group(1) if match else None


def _well_number_of_test(test):
    """
    'City of Monett well 19' -> '19'; 'Wayne-Butler CO PWSD 4 well 5' -> '5';
    'City of Monette #15' -> '15'; 'California_Well9 20150910' -> '9'.
    A district's number ('PWSD #1') is not the well's number.
    """
    text = _lower(getattr(test, "well", "")).replace("_", " ")
    found = re.findall(r"well\s*#?\s*(\d+[a-z]?)\b", text)
    if found:
        return found[-1]
    without_district = re.sub(r"\bpwsd\s*#?\s*\d+", " ", text)
    found = re.findall(r"#\s*(\d+[a-z]?)\b", without_district)
    return found[-1] if found else None


def same_well(test, record):
    """
    True when a pump test and a public well record are the same well.

    Both must be in the same county and give the same well number, and the
    names must point to the same owner: a shared distinctive word of the
    water system ("Testville"), the same district number for two districts,
    or a word of the well's own name ("Red Rock").
    """
    if _lower(getattr(test, "county", "")) != _lower(getattr(record, "county", "")):
        return False
    number = _well_number_of_record(record)
    if number is None or number != _well_number_of_test(test):
        return False
    test_name = _lower(getattr(test, "well", ""))
    system = getattr(record, "water_system", "")
    record_district, test_district = _district_number(system), _district_number(test_name)
    if record_district and test_district and record_district != test_district:
        return False
    squeezed = test_name.replace(" ", "")
    # The county's own name says nothing about the owner inside that county, and a
    # direction word names a different system ("Osage Beach West" is not "Osage Beach").
    system_words = _words(system) - _words(getattr(record, "county", ""))
    directions = system_words & _DIRECTION_WORDS
    if directions and not all(word in test_name for word in directions):
        system_words = set()
    if any(word in test_name or word in squeezed for word in system_words - _DIRECTION_WORDS):
        return True
    if record_district and record_district == test_district:
        return True
    own_name = re.split(r"\bwell\b", _lower(getattr(record, "well", "")))[0]
    return any(word in test_name for word in _words(own_name))


def usable_test(test, aquifer=None):
    """A pump test that counts: it has a T and rules A1, A2 and A3 leave it in."""
    return (_late_T(test) is not None and not a1_flagged(test).value
            and not a2_no_measurable_drawdown(test).value and not a3_below_floor(test, aquifer).value)


def a4_test_beats_record(tests, records, same_well=same_well):
    """
    A4. Where a well has both a usable pump test and a public-well yield and
    drawdown record, the pump test is used and the record is dropped. Why:
    the test has many readings over time; the record is one pair of numbers
    with no test length. Returns one Answer per record, in order.
    """
    good = [t for t in tests if usable_test(t)]
    answers = []
    for record in records:
        match = next((t for t in good if same_well(t, record)), None)
        if match is not None:
            answers.append(Answer(True, "A usable pump test of the same well replaces this yield record.",
                                  {"test_row": getattr(getattr(match, "cell", None), "row", None)}))
        else:
            answers.append(Answer(False, "No usable pump test of this well, so the yield record stays.", {}))
    return answers


# ---------------------------------------------------------------- Part B: reading T from raw tests

def b1_fit_window(readings, end_min=None):
    """The readings a straight-line fit uses: from 15 minutes on (and up to end_min when given)."""
    window = []
    for minutes, drawdown in readings:
        if minutes is None or drawdown is None or minutes < FIT_START_MINUTES:
            continue
        if end_min is not None and minutes > end_min:
            continue
        window.append((float(minutes), float(drawdown)))
    return window


def b1_cooper_jacob(readings, rate_gpm, end_min=None):
    """
    B1. Cooper-Jacob straight line: drawdown against the log of time, fitted
    from 15 minutes on (the MGS review moved the start from 30 to 15). Early
    readings are left out because water stored in the casing feeds the pump
    first. T = 2.303 Q / (4 pi ds), with ds the drawdown change per log
    cycle from a least-squares line. A flat or falling line gives no T (use B2).

    readings is a list of (minutes since pumping began, drawdown in ft).
    """
    window = b1_fit_window(readings, end_min)
    Q = _number(rate_gpm)
    detail = {"start_min": FIT_START_MINUTES, "readings": len(window), "end_min": end_min}
    if Q is None:
        return Answer(None, "No pumping rate, so no straight-line T.", detail)
    if len(window) < 2:
        return Answer(None, f"Fewer than two readings from {FIT_START_MINUTES} minutes on, so no line to fit.",
                      detail)
    xs = [math.log10(m) for m, _ in window]
    ys = [s for _, s in window]
    mean_x, mean_y = sum(xs) / len(xs), sum(ys) / len(ys)
    spread = sum((x - mean_x) ** 2 for x in xs)
    if spread == 0:
        return Answer(None, "All readings are at one time, so no line to fit.", detail)
    per_cycle = sum((x - mean_x) * (y - mean_y) for x, y in zip(xs, ys)) / spread
    detail["drawdown_per_log_cycle_ft"] = per_cycle
    if per_cycle <= 1e-9:
        return Answer(None, "The line is flat, so it gives no T; use yield and drawdown (rule B2).", detail)
    T = math.log(10) * Q * CUBIC_FEET_PER_DAY_PER_GPM / (4 * math.pi * per_cycle)
    return Answer(T, f"Straight line from {FIT_START_MINUTES} minutes on through {len(window)} readings: "
                     f"{_fmt(per_cycle)} ft per log cycle at {_fmt(Q)} gpm gives T {_fmt(T)} ft²/day.", detail)


_EULER = 0.5772156649015329


def well_function(u):
    """The Theis well function W(u), the exponential integral E1(u)."""
    if u <= 0:
        raise ValueError("u must be positive")
    if u < 1:
        # Power series: W(u) = -gamma - ln u + u - u²/(2*2!) + u³/(3*3!) - ...
        term, total, k = 1.0, 0.0, 0
        while True:
            k += 1
            term *= -u / k
            step = term / k
            total += step
            if abs(step) < 1e-17 * max(1.0, abs(total)):
                break
        return -_EULER - math.log(u) - total
    # Continued fraction (modified Lentz), good for u of 1 and more.
    tiny = 1e-300
    b = u + 1.0
    c = 1.0 / tiny
    d = 1.0 / b
    h = d
    for i in range(1, 1000):
        a = -i * i
        b += 2.0
        d = 1.0 / (a * d + b)
        c = b + a / c
        delta = c * d
        h *= delta
        if abs(delta - 1.0) < 1e-15:
            break
    return h * math.exp(-u)


def theis_drawdown(T, S, rate_gpm, r_ft, days):
    """Theis drawdown in ft: s = Q W(u) / (4 pi T), u = r² S / (4 T t)."""
    Q = rate_gpm * CUBIC_FEET_PER_DAY_PER_GPM
    u = r_ft * r_ft * S / (4.0 * T * days)
    return Q * well_function(u) / (4.0 * math.pi * T)


def b2_storage(slot):
    """The storage B2 assumes for an aquifer or slot: 0.0001 bedrock, 0.001 drift, 0.2 alluvium."""
    return B2_STORAGE[aquifer_kind(slot)]


def b2_theis_from_yield(rate_gpm, drawdown_ft, slot, diameter_in):
    """
    B2. When a test gives no straight line, T comes from the rate and the
    final drawdown: the Theis equation solved for T at the pumped well's own
    radius after 1 day, with no allowance for well losses (so T reads low),
    and an assumed S of 0.0001 for bedrock, 0.001 for drift and 0.2 for
    alluvium. The Public Well Tests sheet is built the same way.
    """
    S = b2_storage(slot)
    detail = {"S": S, "days": THEIS_DAYS, "kind": aquifer_kind(slot)}
    Q, s, d = _number(rate_gpm), _number(drawdown_ft), _number(diameter_in)
    if Q is None or s is None:
        return Answer(None, "The rate or the drawdown is missing or zero, so no T from yield and drawdown.", detail)
    if d is None:
        return Answer(None, "The well diameter is not given, so the Theis estimate has no well radius.", detail)
    radius = d / 2 / 12
    detail["radius_ft"] = radius
    # Theis drawdown is largest where u is about 0.43 and falls to zero on both sides, so
    # the search keeps to the side where u is small (T large), the only side a pumped
    # well's own drawdown can be on. There drawdown falls as T rises, so the bracket on
    # the log of T is halved until it closes.
    smallest_T = max(1e-6, radius * radius * S / (4.0 * THEIS_DAYS * 0.4))
    low, high = math.log(smallest_T), math.log(1e9)
    if theis_drawdown(math.exp(high), S, Q, radius, THEIS_DAYS) > s or \
            theis_drawdown(math.exp(low), S, Q, radius, THEIS_DAYS) < s:
        return Answer(None, "No T up to 1,000,000,000 ft²/day gives this drawdown at the well.", detail)
    for _ in range(200):
        middle = (low + high) / 2
        if theis_drawdown(math.exp(middle), S, Q, radius, THEIS_DAYS) > s:
            low = middle
        else:
            high = middle
        if high - low < 1e-13:
            break
    T = math.exp((low + high) / 2)
    return Answer(T, f"Theis for 1 day at the well, no well loss, S {S}: {_fmt(Q)} gpm and {_fmt(s)} ft "
                     f"in a {_fmt(d)} in well give T {_fmt(T)} ft²/day.", detail)


def b3_late_line(T_values):
    """
    B3. When an analysis drew more than one straight line, the last
    (late-time) line is used, because late readings reflect the wider
    aquifer. Example: the 1991 Norwood test, 328, 2,451 and 513: 513.
    """
    values = [v for v in (T_values or []) if v is not None]
    if not values:
        return Answer(None, "No T on the row.", {"lines": 0})
    if len(values) == 1:
        return Answer(values[0], "One line, so its T is used.", {"lines": 1})
    return Answer(values[-1], f"{len(values)} lines; the last (late-time) line, {_fmt(values[-1])} ft²/day, is used.",
                  {"lines": len(values)})


# ---------------------------------------------------------------- Part C: evidence rating

def c_rating(evidence):
    """
    C. The evidence rating 1 to 5 of the best evidence behind a county value,
    with the workbook's words. evidence is a dict with
    published_test_in_county (bool), local_wells (count) and model_value (bool).
    The reason is the rating's words.
    """
    evidence = evidence or {}
    wells = int(evidence.get("local_wells") or 0)
    if evidence.get("published_test_in_county"):
        rating = 1
    elif wells >= 3:
        rating = 2
    elif wells >= 1:
        rating = 3
    elif evidence.get("model_value"):
        rating = 4
    else:
        rating = 5
    return Answer(rating, RATING_WORDS[rating], {"local_wells": wells})


# ---------------------------------------------------------------- Part D: central value

def d_central(pump_tests=(), yield_estimates=(), published=None, model_median=None, regional=None,
              fallback_T=FALLBACK_T):
    """
    D. The county's central T: walk down the ladder and stop at the first step that applies.
      1. A published aquifer test in the county: its value.
      2. Three or more pump-tested wells: their median (yield estimates left out).
         With fewer, yield-and-drawdown estimates are added, and three or more
         wells in all also give the median.
      3. Two wells: their geometric mean.
      4. One well: the geometric mean of it and the USGS model median (or, with no
         model, a regional value).
      5. No local well: the geometric mean of the model median and 984 ft²/day,
         or a value read from USGS maps.
    Items are T numbers or records; repeat analyses of a well are combined first.
    """
    # One published test can be written as several numbers (a range, or one T per analysis); the county value is
    # then their geometric mean (METHODS_DRAWDOWN.md section 11), the same averaging as repeat analyses of a well.
    if isinstance(published, (list, tuple)):
        numbers = [n for n in (_number(v) for v in published) if n is not None]
        published_T = geometric_mean(numbers) if numbers else None
        several = f" (geometric mean of {len(numbers)} reported values)" if len(numbers) > 1 else ""
    else:
        published_T, several = _number(published), ""
    if published_T is not None:
        return Answer(published_T, f"A published aquifer test in the county gives {_fmt(published_T)} ft²/day"
                                   f"{several}.", {"step": 1, "wells": 0})
    tested = well_values(pump_tests)
    if len(tested) >= 3:
        central = _median(tested)
        return Answer(central, f"Median of {len(tested)} pump-tested wells: {_fmt(central)} ft²/day; "
                               "yield estimates left out.", {"step": 2, "wells": len(tested)})
    wells = tested + well_values(yield_estimates)
    if len(wells) >= 3:
        central = _median(wells)
        return Answer(central, f"Median of {len(wells)} wells ({len(tested)} pump-tested plus yield estimates): "
                               f"{_fmt(central)} ft²/day.", {"step": 2, "wells": len(wells)})
    if len(wells) == 2:
        central = geometric_mean(wells)
        return Answer(central, f"Geometric mean of two wells, {_fmt(wells[0])} and {_fmt(wells[1])}: "
                               f"{_fmt(central)} ft²/day.", {"step": 3, "wells": 2})
    model, other = _number(model_median), _number(regional)
    if len(wells) == 1:
        partner, named = (model, "the USGS model median") if model is not None else (other, "the regional value")
        if partner is None:
            return Answer(wells[0], f"One well, {_fmt(wells[0])} ft²/day; no model or regional value to blend.",
                          {"step": 4, "wells": 1})
        central = geometric_mean([wells[0], partner])
        return Answer(central, f"Geometric mean of one well ({_fmt(wells[0])}) and {named} ({_fmt(partner)}): "
                               f"{_fmt(central)} ft²/day.", {"step": 4, "wells": 1, "blend": partner})
    floor = _number(fallback_T)
    if model is not None and floor is not None:
        central = geometric_mean([model, floor])
        return Answer(central, f"No local well: geometric mean of the model median ({_fmt(model)}) and "
                               f"{_fmt(floor)} ft²/day: {_fmt(central)} ft²/day.", {"step": 5, "wells": 0})
    if model is not None:
        return Answer(model, f"No local well: the model median, {_fmt(model)} ft²/day.", {"step": 5, "wells": 0})
    if other is not None:
        return Answer(other, f"No local well and no model: the value read from USGS maps, {_fmt(other)} ft²/day.",
                      {"step": 5, "wells": 0})
    return Answer(None, "No published test, well, model or map value: not available.", {"step": None, "wells": 0})


# ---------------------------------------------------------------- Part E: low and high

def _ends(value):
    """A (low, high) pair from a list, tuple, Range3 or dict; None parts dropped."""
    if value is None:
        return []
    if isinstance(value, Range3):
        parts = [value.low, value.high]
    elif isinstance(value, dict):
        parts = [value.get("low"), value.get("high")]
    elif isinstance(value, (int, float)):
        parts = [value]
    else:
        parts = list(value)
    return [p for p in (_number(x) for x in parts) if p is not None]


def e_low_high(wells, model_range=None, also_cover=()):
    """
    E. Low and high T.
      - Five or more wells: the 10th and 90th percentile, so the single most
        extreme wells do not set the range.
      - Fewer than five: the full spread of the wells.
      - One or two wells: widened to cover the model or map range too.
      - No wells: the model range.
    also_cover lists values the range must reach as well (for example the 984
    blended into the central value, or a published test's own range).
    """
    values = [v for v in (_number(w) for w in (wells or [])) if v is not None]
    model = _ends(model_range)
    cover = [v for v in (_number(x) for x in (also_cover or [])) if v is not None]
    if len(values) >= 5:
        low, high = percentile(values, 0.10), percentile(values, 0.90)
        how = f"10th and 90th percentile of {len(values)} wells"
    elif values:
        low, high = min(values), max(values)
        how = f"full spread of {len(values)} well{'s' if len(values) > 1 else ''}"
        if len(values) <= 2 and model:
            low, high = min([low] + model), max([high] + model)
            how += ", widened to cover the model or map range"
    elif model:
        low, high = min(model), max(model)
        how = "the model or map range (no local well)"
    elif cover:
        low, high = min(cover), max(cover)
        how = "the values the range must cover (no well and no model range)"
        cover = []
    else:
        return Answer(None, "No wells and no model range: not available.", {"wells": 0})
    if cover and (min(cover) < low or max(cover) > high):
        low, high = min([low] + cover), max([high] + cover)
        how += ", widened to cover the other values used"
    return Answer((low, high), f"Low {_fmt(low)} and high {_fmt(high)} ft²/day: {how}.",
                  {"wells": len(values), "how": how})


# ---------------------------------------------------------------- Part F: storage

def f_plausible(S):
    """F. A storage value from about 0.00001 to 0.3 is a plausible size; far outside it is unrealistic."""
    if S is None or isinstance(S, bool):
        return Answer(None, "No storage value: not available.", {})
    value = float(S)
    low, high = PLAUSIBLE_S
    if low <= value <= high:
        return Answer(True, f"Storage {value:g} is a plausible size ({low:g} to {high:g}).", {})
    return Answer(False, f"Storage {value:g} is outside {low:g} to {high:g}, so it is unrealistic.", {})


def f_storage(usgs, reported=()):
    """
    F. Storage comes from USGS reports and models. Nearly all MGS tests
    measured only the pumped well, which gives T but not a reliable S, so a
    storage value reported on a test sheet is only checked for size.
    """
    checked = [(S, f_plausible(S).value) for S in (reported or [])]
    if usgs is None or (isinstance(usgs, (list, tuple)) and not any(x is not None for x in usgs)):
        return Answer(None, "No USGS storage value: not available. Pumped-well values are checked, not used.",
                      {"reported_checked": checked})
    return Answer(usgs, "Storage from USGS reports and models; pumped-well values are checked for size only.",
                  {"reported_checked": checked})


def _high_storage(S):
    if isinstance(S, Range3):
        return S.high
    if isinstance(S, dict):
        return S.get("high")
    return S


def f_karst_runs(S=None, method=None):
    """
    F. In the Ozark karst (Methods sheet code B2) Theis is run twice: a low
    storage of 0.0002 for the fast, deep response and a high storage of up
    to 0.02 for long-term drainage.

    S is the row's high storage (a number, or a Range3 or dict with "high").
    The high run uses it when it is a usable high value (a plausible size and
    no lower than the low run), capped at 0.02; otherwise the Methods sheet's
    own 0.02, so the two runs always bracket the response. With method given,
    rows of any other method are not karst and get None.
    """
    if method is not None and _lower(method).upper() != KARST_METHOD:
        return Answer(None, f"Method {method} is not the karst method {KARST_METHOD}, so storage is run once.", {})
    high = _high_storage(S)
    usable = high is not None and f_plausible(high).value and float(high) >= KARST_LOW_S
    if usable and float(high) > KARST_HIGH_S_MAX:
        chosen, why = KARST_HIGH_S_MAX, f"the row's {float(high):g} is capped at {KARST_HIGH_S_MAX:g}"
    elif usable:
        chosen, why = float(high), f"the row's own high storage, {float(high):g}"
    else:
        chosen, why = KARST_HIGH_S_MAX, f"no usable high storage, so the Methods sheet's {KARST_HIGH_S_MAX:g}"
    return Answer({"low": KARST_LOW_S, "high": chosen},
                  f"Karst runs: low storage {KARST_LOW_S:g}; high storage from {why}.",
                  {"row_high": high})


# ---------------------------------------------------------------- Part G: disagreement

def g_disagreement(local_T, model_T):
    """
    G. When the local tests and the USGS model or map differ by more than 3
    times, the row says DISAGREEMENT and both are run. Exactly 3 times is not
    more than 3 (a hair over from floating point counts as exactly 3).
    detail ratio is local / model; times_apart is the larger over the smaller.
    """
    local, model = _number(local_T), _number(model_T)
    if local is None or model is None:
        return Answer(None, "The local or the model value is not available, so they cannot be compared.",
                      {"ratio": None, "times_apart": None, "run_both": False})
    ratio = local / model
    apart = max(ratio, 1 / ratio)
    flagged = apart > TIMES_APART * (1 + 1e-9)
    detail = {"ratio": ratio, "times_apart": apart, "run_both": flagged}
    if flagged:
        return Answer(True, f"DISAGREEMENT: the local value is {_fmt(ratio)} times the model value "
                            f"({_fmt(local)} against {_fmt(model)} ft²/day); run both.", detail)
    return Answer(False, f"The local value is {_fmt(ratio)} times the model value, within 3 times.", detail)


# ---------------------------------------------------------------- Part H: river-pooled alluvium

def h_pooled_alluvium(specific_capacity):
    """
    H. WRI 82-27 (table 8) reports northwest Missouri alluvial wells by river,
    not county, as specific capacity (gpm per ft of drawdown). Each converts to
    T at 267 ft²/day per gpm/ft, with a range of half to 1.5 times.
    """
    sc = _number(specific_capacity)
    if sc is None:
        return Answer(None, "No specific capacity: not available.", {})
    central = T_PER_SPECIFIC_CAPACITY * sc
    T = Range3(low=central * H_LOW_SHARE, central=central, high=central * H_HIGH_SHARE)
    return Answer(T, f"Specific capacity {_fmt(sc)} gpm/ft at {T_PER_SPECIFIC_CAPACITY} ft²/day per gpm/ft gives "
                     f"{_fmt(central)} ft²/day, range {_fmt(T.low)} to {_fmt(T.high)}.",
                  {"factor": T_PER_SPECIFIC_CAPACITY})


# ---------------------------------------------------------------- Part I: site test

def i_site_test(rating, high_case_affects_a_well, withdrawal_gal_per_day=None):
    """
    I. A site aquifer test (method G2) is needed before a finding when the
    evidence rating is 4 or 5, or when the high-drawdown case would affect a
    neighboring well. MGS left a "large" withdrawal undefined on December 30,
    2026, so the withdrawal's size alone never calls for one; it is accepted
    here only to say so.

    high_case_affects_a_well is False or None, True, a well's name, or a list of names.
    """
    reasons = []
    if rating in SITE_TEST_RATINGS:
        reasons.append("rating 4 or 5")
    affected = high_case_affects_a_well
    if affected is True:
        reasons.append("the high case affects a well")
    elif isinstance(affected, str) and affected.strip():
        reasons.append(f"the high case affects {affected.strip()}")
    elif isinstance(affected, (list, tuple)):
        reasons.extend(f"the high case affects {name}" for name in affected if _text(name).strip())
    detail = {"reasons": reasons, "withdrawal_gal_per_day": withdrawal_gal_per_day, "large_withdrawal": None}
    if reasons:
        return Answer(True, "A site aquifer test is needed before a finding: " + "; ".join(reasons) + ".", detail)
    shown = "not available" if rating is None else str(rating)
    return Answer(False, f"No site test is called for by these rules (rating {shown}, no neighbor well affected). "
                         "A large withdrawal is undefined, so size alone never requires one.", detail)


# ---------------------------------------------------------------- the names build_values.py calls
#
# build_values.py runs the reproduction of all 360 Aquifer Values rows through one rules module. These names let it run
# through this one too (build_values.rules_from(rules_second)), so test_rules_agree.py can compare the two
# implementations on the real pipeline, row by row, and not only on hand-made cases. Each is written from this file's
# own rules; only the names follow the first implementation's.

D_FALLBACK_T = FALLBACK_T
KARST_HIGH_MAX_S = KARST_HIGH_S_MAX
H_RANGE = (H_LOW_SHARE, H_HIGH_SHARE)
FIT_START_MIN = FIT_START_MINUTES


def a_counts(test, aquifer=None):
    """
    Whether one test or record counts toward the county value: rules A1, A2 and A3 in that order, the first that sets
    it aside wins. A record with no notes (a public-well yield record) has nothing for A1 and A2 to read, so only the
    A3 floors apply to it.
    """
    if getattr(test, "notes", None) is not None:
        for rule in (a1_flagged, a2_no_measurable_drawdown):
            answer = rule(test)
            if answer.value:
                return Answer(False, answer.reason, answer.detail)
    floor = a3_below_floor(test, aquifer)
    if floor.value:
        return Answer(False, floor.reason, floor.detail)
    return Answer(True, "Counts: not set aside by rules A1, A2 or A3.", {})


def local_wells(pump_tests=(), yield_estimates=()):
    """
    One T per local well, as rule D counts them: the pump-tested wells, and the yield-and-drawdown estimates only when
    fewer than three wells were pump-tested (rule D step 2: "yield estimates left out" at three or more).
    """
    tested = well_values(list(pump_tests))
    if len(tested) >= 3:
        return Answer(tested, f"{len(tested)} pump-tested wells; yield-and-drawdown estimates left out.",
                      {"pump_tested": len(tested), "yield_estimates": 0})
    estimates = well_values(list(yield_estimates))
    return Answer(tested + estimates, f"{len(tested)} pump-tested and {len(estimates)} yield-and-drawdown wells.",
                  {"pump_tested": len(tested), "yield_estimates": len(estimates)})
