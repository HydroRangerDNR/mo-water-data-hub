"""
Rules A1 to I for the county drawdown values (first implementation).

These are the rules the DNR county workbook (reviewed by Missouri Geological
Survey staff on December 30, 2026) uses to turn pump tests, public-well
records, published reports and the USGS models into a low, central and high
value for each county and aquifer slot. Each rule is one small function that
works only on the records in records.py or on plain numbers, so it can be
tested with a few hand-made records and no workbook.

Where the older plain-language rules guide and the workbook's Start Here
sheet differ, the workbook governs:
  - Cooper-Jacob straight-line fits start at 15 minutes (the guide said 30).
  - The 5 ft and 50 gpm floors apply only to the Ozark, Cambrian-Ordovician,
    St. Francois and Wilcox aquifers, never to glacial drift or alluvium.
  - A "large" withdrawal is undefined, so no size alone triggers a site test.
  - SPADE well 1 and Eureka well 9 are removed (no measurable drawdown).
  - The St. Clair County test is listed, not used (1.25 ft is too small).

Every rule that the values file has to explain returns an Answer: the value,
a plain sentence saying why, and a few numbers behind it (detail). Missing
inputs give a value of None with a reason, never a made-up number.

The function names match ARCHITECTURE.md section 5.2, so the second
implementation (rules_second.py) can be checked against this one.
"""

import math
import re
import statistics
from dataclasses import dataclass, field
from typing import Optional

from .records import PublicWellTest, PumpTest, Range3


# ---------------------------------------------------------------------------
# The settings each rule uses. The values file's "rules" block is RULES_BLOCK.
# ---------------------------------------------------------------------------

FIT_START_MIN = 15            # B1: early readings mostly show water leaving the casing
FLOOR_DRAWDOWN_FT = 5         # A3: under this, reading error swamps the drop
FLOOR_RATE_GPM = 50           # A3: under this, the pump barely stresses the aquifer
FLOOR_AQUIFERS = ("Ozark", "Cambrian-Ordovician", "St. Francois", "Wilcox")
B2_PUMPING_DAYS = 1           # B2: the public well layer gives no test length
B2_STORAGE = {"bedrock": 0.0001, "drift": 0.001, "alluvium": 0.2}
D_FALLBACK_T = 984            # D: USGS median for 421 lower Ozark wells, ft²/day
G_RATIO = 3                   # G: more than 3 times apart is a disagreement
G_SAME_SHARE = 1e-9           # G: rounding share, so exactly 3 times is never flagged
H_T_PER_SPECIFIC_CAPACITY = 267   # H: ft²/day per gpm/ft
H_RANGE = (0.5, 1.5)          # H: low and high as multiples of the central value
F_PLAUSIBLE = (0.00001, 0.3)  # F: storage values outside this are unrealistic
KARST_LOW_S = 0.0002          # F: fast, deep response in karst
KARST_HIGH_MAX_S = 0.02       # F: long-term drainage in karst, no higher than this
SITE_TEST_RATINGS = (4, 5)    # I: placeholder evidence needs a site test
LARGE_WITHDRAWAL = None       # I: left undefined by the MGS review

RULES_BLOCK = {
    "A3_floor": {"drawdown_ft": FLOOR_DRAWDOWN_FT, "rate_gpm": FLOOR_RATE_GPM,
                 "aquifers": list(FLOOR_AQUIFERS)},
    "B1_fit_start_min": FIT_START_MIN,
    "D_fallback_T": D_FALLBACK_T,
    "G_ratio": G_RATIO,
    "H_T_per_specific_capacity": H_T_PER_SPECIFIC_CAPACITY,
    "F_plausible": list(F_PLAUSIBLE),
    "F_karst": {"low": KARST_LOW_S, "high_max": KARST_HIGH_MAX_S},
    "large_withdrawal": LARGE_WITHDRAWAL,
}

RATING_WORDS = {
    1: "Aquifer test in county",
    2: "Well tests (3 or more)",
    3: "Well tests (1 or 2) plus model",
    4: "Calibrated model only",
    5: "Regional or analog value",
}

# One gallon per minute is 192.5 cubic feet per day (0.13368 ft³ x 1,440 minutes).
FT3_PER_DAY_PER_GPM = 0.133680556 * 1440


@dataclass
class Answer:
    """A rule's answer: the value, a plain sentence saying why, and the numbers behind it."""
    value: object
    reason: str
    detail: dict = field(default_factory=dict)


# ---------------------------------------------------------------------------
# Small helpers shared by several rules
# ---------------------------------------------------------------------------

def round3(x):
    """Three significant figures, the way the workbook shows its values (1,436 -> 1,440)."""
    if x is None or x == 0:
        return x
    return float(f"{x:.3g}")


def geometric_mean(values):
    """Multiply, then take the root. T spans a factor of 100 or more, so a plain average
    would be pulled toward the biggest number; this splits the difference by ratio."""
    values = [v for v in values if v is not None]
    if not values or any(v <= 0 for v in values):
        return None
    return math.exp(sum(math.log(v) for v in values) / len(values))


def percentile(values, p):
    """The p-th fraction of the sorted values with straight-line steps between them
    (the same as the spreadsheet's PERCENTILE.INC)."""
    ordered = sorted(values)
    position = (len(ordered) - 1) * p
    below = math.floor(position)
    above = min(below + 1, len(ordered) - 1)
    return ordered[below] + (position - below) * (ordered[above] - ordered[below])


def slot_kind(text):
    """Sort an aquifer or slot name into bedrock, drift or alluvium.
    Buried valleys are filled with glacial drift, so 'buried' wins over 'alluvium'. Otherwise a
    name with alluvium in it is alluvium even when it names what lies below ("Alluvium over
    glacial till" is the alluvium)."""
    t = (text or "").lower()
    if "buried" in t:
        return "drift"
    if any(word in t for word in ("alluv", "tributary")):
        return "alluvium"
    if any(word in t for word in ("drift", "glacial", "till")):
        return "drift"
    return "bedrock"


def is_yield_record(record):
    """True for a yield-and-drawdown record: every public-well record, and the pump
    tests whose T was worked out from the rate and final drawdown instead of a curve."""
    if isinstance(record, PublicWellTest):
        return True
    method = (getattr(record, "analysis_method", None) or "").lower()
    return method.startswith("yield and drawdown") or "specific capacity" in method


# The Pump Tests sheet has no drawdown column. For the yield-and-drawdown records the
# workbook worked out itself, the drawdown is written in the notes: "Drawdown steady at
# 4.6 ft", "Drawdown 18 ft at the end", "drawdown only 1 ft 3 in".
DRAWDOWN_IN_NOTES = (
    re.compile(r"\bdrawdown (?:steady at |only |of )?([0-9][0-9,]*(?:\.[0-9]+)?) ft(?: ([0-9]+(?:\.[0-9]+)?) in)?"),
    re.compile(r"\blevel steady at ([0-9][0-9,]*(?:\.[0-9]+)?) ft of drawdown"),
)


def drawdown_of(record):
    """The drawdown of a yield-and-drawdown record in feet, or None. A drawdown given as a
    number wins; otherwise the first drawdown the notes state is read, so rule A3's 5 ft
    floor can be checked on the workbook's own yield records."""
    given = getattr(record, "drawdown_ft", None)
    if given is not None:
        return given
    notes = (getattr(record, "notes", None) or "").lower()
    for pattern in DRAWDOWN_IN_NOTES:
        found = pattern.search(notes)
        if found:
            feet = float(found.group(1).replace(",", ""))
            inches = found.group(2) if pattern.groups >= 2 else None
            return feet + (float(inches) / 12 if inches else 0.0)
    return None


def _ratio_words(x):
    """A ratio in two significant figures for sentences ('0.22 times')."""
    return f"{x:.2g}"


def _number_words(x):
    """A T value for sentences: whole numbers with commas, small values with decimals."""
    if x is None:
        return "not available"
    if abs(x) >= 100:
        return f"{round(x):,}"
    return f"{x:.3g}"


# ---------------------------------------------------------------------------
# Part A. Which tests count
# ---------------------------------------------------------------------------

# Words MGS used on its lists and analysis sheets when it judged a test unreliable.
# The workbook keeps those tests on the Pump Tests sheet but does not use them.
A1_FLAG_PHRASES = (
    "questionable", "bad pt", "don't use", "do not use",
    "did not stress", "not stress",           # "did not stress the well", "not stressed enough"
    "did not pump", "too short", "insufficient", "less than optimal",
    "not enough data", "poor quality", "poor intervals", "poor recovery", "poor data", "early data only",
    "revisit", "missing a page", "discrepency", "discrepancy",
    "less than the reported swl",
)

# Words that say the water level did not move enough to read a T from it.
A2_NO_DRAWDOWN_PHRASES = (
    "too small to measure", "no drawdown", "barely moved",
    "came back to static", "recovered while pumping",
    "below the end of the airline", "below the airline",
    "removed from the county value at modnr's direction",
    "rule a2", "rules a2",
)

# Removed at MoDNR's direction on December 30, 2026: (county, name word, well number).
A2_REMOVED_WELLS = (("Montgomery", "spade", "1"), ("St. Louis", "eureka", "9"))


def _notes(test):
    return (getattr(test, "notes", None) or "").lower()


# Words in an MGS note that set the test aside outright ("MGS note: do not use."), unless hedged ("could be moved to
# the questionable folder"). Other MGS note words are cautions on a result MGS still reported.
A1_NOTE_SET_ASIDE = ("do not use", "don't use", "bad pt", "bad test", "not usable", "unusable")
A1_HEDGES = re.compile(r"\b(could|might|may|possibly|would|should)\b")


def _set_aside_remarks(test):
    """The notes without any 'MGS note:' remark that only cautions. Those remarks are cautions
    an analyst wrote on a solution MGS still reported ("may not have stressed well, can at least
    calculate recovery"); the workbook uses those tests. An MGS note that sets the test aside
    outright stays. Remarks from MGS's list of set-aside tests, its analysis sheets and its chart
    notes are the ones that mark a test as not usable."""
    def keep_if_outright(found):
        words = found.group(0)
        outright = any(w in words for w in A1_NOTE_SET_ASIDE) and not A1_HEDGES.search(words)
        return words if outright else " "
    return re.sub(r"mgs note:[^.]*\.?", keep_if_outright, _notes(test))


def a1_flagged(test):
    """A1. Tests MGS marked questionable or bad are listed, not used.
    MGS staff who analyzed the tests already judged them; the rule does not second-guess that."""
    notes = _set_aside_remarks(test)
    for phrase in A1_FLAG_PHRASES:
        if phrase in notes:
            return Answer(True, f"Not used (rule A1): MGS flagged the test ('{phrase}').",
                          {"phrase": phrase})
    return Answer(False, "Not flagged by MGS (rule A1).")


def _system_number(name):
    """The water district's number, as in 'PWSD #2' or 'District 1', or None."""
    found = re.search(r"\b(?:pwsd|district)\s*#?\s*([0-9]+)", (name or "").lower())
    return found.group(1) if found else None


def _well_number(name):
    """The well's number as written: 'Well #15', 'well 19', '#12', or a leading '1B'.
    A district number ('PWSD #2') is not a well number, so it is taken out first."""
    t = re.sub(r"\b(?:pwsd|district)\s*#?\s*[0-9]+", " ", (name or "").lower())
    for pattern in (r"\bwell\s*#?\s*([0-9]+[a-z]?)\b", r"#\s*([0-9]+[a-z]?)\b", r"^\s*([0-9]+[a-z]?)\b"):
        found = re.search(pattern, t)
        if found:
            return found.group(1)
    return None


def _is_removed_well(test):
    """SPADE well 1 (Montgomery) and Eureka well 9 (St. Louis), matched by county and name; a
    record with no county is matched by its name alone, so a removed well is never let back in.
    The well name comes from the Pump Tests 'Well' column (record field 'well')."""
    name = (getattr(test, "well", None) or "").lower()
    county = (getattr(test, "county", None) or "").strip().lower()
    for removed_county, word, number in A2_REMOVED_WELLS:
        if county in ("", removed_county.lower()) and word in name and _well_number(name) == number:
            return True
    return False


def a2_no_measurable_drawdown(test):
    """A2. No measurable drawdown: not used.
    With almost no drawdown the worked-out T comes out very high, which would make drawdown
    at neighbor wells look smaller than it really is. Covers levels that barely moved, came
    back up while pumping, or fell below the end of the airline, and the two wells removed
    on December 30, 2026 (SPADE well 1 and Eureka well 9)."""
    if _is_removed_well(test):
        return Answer(True, "Not used (rule A2): removed at MoDNR's direction on December 30, 2026; "
                            "no measurable drawdown.", {"removed_well": True})
    text = _notes(test) + " " + (getattr(test, "analysis_method", None) or "").lower()
    for phrase in A2_NO_DRAWDOWN_PHRASES:
        if phrase in text:
            return Answer(True, f"Not used (rule A2): no measurable drawdown ('{phrase}').",
                          {"phrase": phrase})
    return Answer(False, "Drawdown was measurable (rule A2).")


def _floor_aquifer(record, aquifer):
    """Which of the four floored aquifers the record is in, or None.
    The record's own aquifer name wins; otherwise the county row's aquifer (the 'aquifer'
    argument); a slot named 'St. Francois' or 'Wilcox' also counts."""
    names = [getattr(record, "aquifer", None), aquifer, getattr(record, "slot", None)]
    for name in names:
        if not name:
            continue
        flat = name.lower().replace(" ", "-")
        for floored in FLOOR_AQUIFERS:
            if floored.lower().replace(" ", "-") in flat:
                return floored
    return None


def a3_below_floor(record, aquifer=None):
    """A3. A yield-and-drawdown record under 5 ft of drawdown or under 50 gpm is not used,
    for the Ozark, Cambrian-Ordovician, St. Francois and Wilcox aquifers only.
    Small pumps and small drops are dominated by reading error: an airline read to the
    nearest 5 ft or psi can swamp a 4 ft drop. Per the MGS review the floors do not apply
    to glacial drift or alluvium, and curve-type pump tests are judged by A1 and A2 instead.
    Value True means the record is below the floor (not used)."""
    if not is_yield_record(record):
        return Answer(False, "A curve-type pump test; the 5 ft and 50 gpm floors apply only to "
                             "yield-and-drawdown records (rule A3).")
    own_name = getattr(record, "aquifer", None) or getattr(record, "slot", None) or aquifer
    # The floors are for Ozark, Cambrian-Ordovician, St. Francois and Wilcox values, so a record that feeds a drift or
    # alluvium slot is exempt even when its own aquifer column names rock.
    kinds = [slot_kind(name) for name in (own_name, getattr(record, "slot", None)) if name]
    kind = next((k for k in kinds if k != "bedrock"), "bedrock")
    if kind != "bedrock":
        what = "glacial drift" if kind == "drift" else "alluvium"
        return Answer(False, f"The floors do not apply to {what} (rule A3, MGS review).", {"kind": kind})
    floored = _floor_aquifer(record, aquifer)
    if floored is None:
        return Answer(False, "The floors apply only to the Ozark, Cambrian-Ordovician, St. Francois "
                             f"and Wilcox aquifers; this record is in {own_name or 'an unnamed aquifer'} "
                             "(rule A3).")
    rate = record.yield_gpm if isinstance(record, PublicWellTest) else getattr(record, "rate_gpm", None)
    drawdown = drawdown_of(record)
    under = []
    if drawdown is not None and drawdown < FLOOR_DRAWDOWN_FT:
        under.append(f"under {FLOOR_DRAWDOWN_FT} ft of drawdown")
    if rate is not None and rate < FLOOR_RATE_GPM:
        under.append(f"under {FLOOR_RATE_GPM} gpm")
    detail = {"aquifer": floored, "rate_gpm": rate, "drawdown_ft": drawdown}
    if under:
        return Answer(True, f"Not used (rule A3, {floored}): " + " and ".join(under) + ".", detail)
    if rate is None and drawdown is None:
        return Answer(False, "Rate and drawdown not given, so the floors could not be checked (rule A3).",
                      detail)
    return Answer(False, f"At or above the 5 ft and 50 gpm floors (rule A3, {floored}).", detail)


def a_counts(test, aquifer=None):
    """Runs A1, A2 and A3 in order on one test or record; the first rule that says no wins."""
    for rule in (a1_flagged, a2_no_measurable_drawdown):
        if isinstance(test, PublicWellTest):
            break  # public-well records carry no MGS notes, so A1 and A2 have nothing to read
        answer = rule(test)
        if answer.value:
            return Answer(False, answer.reason, answer.detail)
    floor = a3_below_floor(test, aquifer)
    if floor.value:
        return Answer(False, floor.reason, floor.detail)
    return Answer(True, "Counts: passes rules A1, A2 and A3.")


# Words that say nothing about which system a well belongs to.
_GENERIC_WORDS = {
    "city", "of", "the", "pws", "pwsd", "well", "wells", "county", "co", "cons", "water",
    "district", "no", "mo", "missouri", "american", "utilities", "company", "inc", "village",
    "subdivision", "subd", "assn", "association", "hoa", "rural", "public", "supply", "system",
    "and", "test", "pt", "data", "new", "old", "local",
}


_DIRECTION_WORDS = {"north", "south", "east", "west"}


def _name_words(text):
    words = re.split(r"[^a-z0-9]+", (text or "").lower())
    return {w for w in words if len(w) >= 4 and not w.isdigit() and w not in _GENERIC_WORDS}


def _words_meet(a, b):
    """True when two names share a word, allowing a spelling ending ('Monett', 'Monette')."""
    for x in a:
        for y in b:
            if x == y or (min(len(x), len(y)) >= 5 and (x.startswith(y) or y.startswith(x))):
                return True
    return False


def same_well_by_name(test, record):
    """A pump test and a public-well record are the same well when they are in the same
    county, name the same district number (if both give one) and the same well number, and
    share a name word (the water system's, such as 'Monett', or the well's, such as 'Red
    Rock'). Names alone cannot settle every case (a renumbered well, or two systems that
    share a town name), so a4_test_beats_record accepts another same_well function."""
    if (test.county or "").strip().lower() != (record.county or "").strip().lower():
        return False
    test_name = getattr(test, "well", None) or ""
    test_district, record_district = _system_number(test_name), _system_number(record.water_system)
    if test_district and record_district and test_district != record_district:
        return False
    number = _well_number(record.well)
    if number is None or number != _well_number(test_name):
        return False
    # A direction word names a different system: "Osage Beach West PWS" is not the City of
    # Osage Beach. When the test's name lacks the record's direction word, the system's name
    # cannot match; only the well's own name ("Red Rock Well #2") still can.
    directions = _DIRECTION_WORDS & set(re.split(r"[^a-z]+", (record.water_system or "").lower()))
    if not directions <= set(re.split(r"[^a-z]+", test_name.lower())):
        return _words_meet(_name_words(test_name), _name_words(record.well))
    return _words_meet(_name_words(test_name), _name_words(record.water_system + " " + record.well))


def a4_test_beats_record(tests, records, same_well=same_well_by_name):
    """A4. A usable pump test replaces the public-well record of the same well.
    The pump test has many readings over time; the public record is one pair of numbers
    with no test length. Returns one Answer per record, in order: True means the record is
    replaced (not used). A pump test is usable when it passes A1, A2 and A3 and has a T."""
    usable = [t for t in tests if a_counts(t).value and b3_late_line(t.T_values).value is not None]
    answers = []
    for record in records:
        match = next((t for t in usable if same_well(t, record)), None)
        if match is None:
            answers.append(Answer(False, "No usable pump test of the same well (rule A4)."))
        else:
            answers.append(Answer(True, "Not used (rule A4): a pump test of the same well is used instead.",
                                  {"well_group": match.well_group, "test_cell": match.cell.ref()}))
    return answers


# ---------------------------------------------------------------------------
# Part B. Reading T from raw test sheets
# ---------------------------------------------------------------------------

def b1_fit_window(readings, end_min=None):
    """The readings a straight-line fit uses: from 15 minutes on (and up to end_min if given).
    In the first minutes much of the water comes from the casing itself, not the aquifer."""
    window = []
    for minutes, drawdown_ft in readings:
        if minutes is None or drawdown_ft is None or minutes < FIT_START_MIN:
            continue
        if end_min is not None and minutes > end_min:
            continue
        window.append((float(minutes), float(drawdown_ft)))
    return window


def b1_cooper_jacob(readings, rate_gpm, end_min=None):
    """B1. Cooper-Jacob straight line: drawdown against the log of time, from 15 minutes on.
    T = 2.303 Q / (4 pi ds), where ds is the drawdown change over one log cycle of time
    (Q in ft³/day, ds in ft, T in ft²/day). readings are (minutes, drawdown ft) pairs.
    A line that does not rise (the level leveled off or came back) gives no T; use B2."""
    window = b1_fit_window(readings, end_min)
    times = {m for m, _ in window}
    if rate_gpm is None or rate_gpm <= 0:
        return Answer(None, "No pumping rate, so no T from the straight line (rule B1).")
    if len(times) < 2:
        return Answer(None, f"Fewer than two readings from {FIT_START_MIN} minutes on, so no straight "
                            "line (rule B1); use yield and drawdown (rule B2).", {"readings": len(window)})
    xs = [math.log10(m) for m, _ in window]
    ys = [s for _, s in window]
    x_mean, y_mean = sum(xs) / len(xs), sum(ys) / len(ys)
    slope = sum((x - x_mean) * (y - y_mean) for x, y in zip(xs, ys)) / sum((x - x_mean) ** 2 for x in xs)
    detail = {"start_min": window[0][0], "end_min": window[-1][0], "readings": len(window),
              "ds_per_log_cycle_ft": slope}
    if slope <= 0:
        return Answer(None, "Drawdown did not rise along a line from 15 minutes on (rule B1); "
                            "use yield and drawdown (rule B2).", detail)
    T = math.log(10) * rate_gpm * FT3_PER_DAY_PER_GPM / (4 * math.pi * slope)
    detail["T"] = T
    return Answer(T, f"Cooper-Jacob straight line from {window[0][0]:g} to {window[-1][0]:g} minutes, "
                     f"{len(window)} readings, {slope:.3g} ft per log cycle (rule B1).", detail)


def theis_w(u):
    """The Theis well function W(u), also called the exponential integral E1(u).
    Small u (the usual case near a pumped well): the standard series.
    Larger u: a continued fraction, which stays accurate where the series would not."""
    if u <= 0:
        raise ValueError("W(u) needs u above zero")
    if u <= 1:
        total, term, k = 0.0, 1.0, 1
        while True:
            term *= -u / k                     # (-u)^k / k!
            piece = term / k                   # (-u)^k / (k * k!)
            total += piece
            if abs(piece) < 1e-17:
                break
            k += 1
        return -0.5772156649015329 - math.log(u) - total
    b = u + 1.0
    c = 1e300
    d = 1.0 / b
    h = d
    for i in range(1, 500):
        a = -i * i
        b += 2.0
        d = 1.0 / (a * d + b)
        c = b + a / c
        step = c * d
        h *= step
        if abs(step - 1.0) < 1e-15:
            break
    return h * math.exp(-u)


def theis_drawdown(T, S, rate_gpm, radius_ft, days):
    """Theis drawdown (ft) at radius_ft after days of pumping: s = Q / (4 pi T) W(r² S / (4 T t))."""
    Q = rate_gpm * FT3_PER_DAY_PER_GPM
    u = radius_ft ** 2 * S / (4 * T * days)
    return Q / (4 * math.pi * T) * theis_w(u)


def b2_storage(slot):
    """The storage B2 assumes: 0.0001 for bedrock, 0.001 for glacial drift, 0.2 for alluvium."""
    kind = slot_kind(slot)
    return kind, B2_STORAGE[kind]


def b2_theis_from_yield(rate_gpm, drawdown_ft, slot, diameter_in):
    """B2. No straight line: T from the pumping rate and the drawdown, by Theis for 1 day of
    pumping with no allowance for well loss, at the well's own radius (half of 'Diameter used
    (in)'). Solved by trying T values and halving the search range until the Theis drawdown
    matches the recorded one. Ignoring well loss tends to make T come out low."""
    if rate_gpm is None or drawdown_ft is None or rate_gpm <= 0 or drawdown_ft <= 0:
        return Answer(None, "Rate or drawdown missing or not above zero, so no T (rule B2).")
    if diameter_in is None or diameter_in <= 0:
        return Answer(None, "Well diameter not given, so no T (rule B2).")
    kind, S = b2_storage(slot)
    radius_ft = diameter_in / 2 / 12
    low, high = 1e-4, 1e8                 # ft²/day; far wider than any Missouri aquifer
    for _ in range(200):
        middle = math.sqrt(low * high)    # halve the range on a log scale
        if theis_drawdown(middle, S, rate_gpm, radius_ft, B2_PUMPING_DAYS) > drawdown_ft:
            low = middle                  # too much drawdown: the aquifer must pass water more easily
        else:
            high = middle
    T = math.sqrt(low * high)
    detail = {"S": S, "kind": kind, "radius_ft": radius_ft, "days": B2_PUMPING_DAYS}
    return Answer(T, f"Theis for 1 day of pumping, no well loss, S {S:g} ({kind}), "
                     f"{diameter_in:g} in well: T {_number_words(T)} ft²/day (rule B2).", detail)


def b3_late_line(T_values):
    """B3. When an analysis drew more than one straight line, use the last (late-time) one.
    Late readings reflect the wider aquifer, not the ground right around the well."""
    values = [v for v in (T_values or []) if v is not None]
    if not values:
        return Answer(None, "No T on the row (rule B3).")
    if len(values) == 1:
        return Answer(values[0], "One line (rule B3).", {"lines": 1})
    listed = ", ".join(_number_words(v) for v in values)
    return Answer(values[-1], f"Late-time line, the last of {len(values)} ({listed}) (rule B3).",
                  {"lines": len(values)})


# ---------------------------------------------------------------------------
# Part C. Evidence rating
# ---------------------------------------------------------------------------

def c_rating(evidence):
    """C. Evidence rating 1 to 5 from the best evidence behind the value.
    evidence is a dict: published_test_in_county (bool), local_wells (int, wells used after
    rules A and D) and model_value (bool, a USGS model or map value for the county).
    Returns the rating with the workbook's words for it."""
    published = bool(evidence.get("published_test_in_county"))
    wells = int(evidence.get("local_wells") or 0)
    model = bool(evidence.get("model_value"))
    if published:
        rating = 1
    elif wells >= 3:
        rating = 2
    elif wells >= 1:
        rating = 3
    elif model:
        rating = 4
    else:
        rating = 5
    return Answer(rating, RATING_WORDS[rating],
                  {"published_test_in_county": published, "local_wells": wells, "model_value": model})


def rating_from_text(text):
    """The rating number from the workbook's text, such as '5 Regional or analog value'."""
    found = re.match(r"\s*([1-5])\b", text or "")
    return int(found.group(1)) if found else None


# ---------------------------------------------------------------------------
# Part D. The central value
# ---------------------------------------------------------------------------

def _well_key_and_T(item, index):
    """Who a T belongs to, so repeat analyses of one well can be averaged first."""
    if isinstance(item, PumpTest):
        return ("test", item.county, item.well_group), b3_late_line(item.T_values).value
    if isinstance(item, PublicWellTest):
        return ("record", item.county, item.water_system, item.well), item.T_estimated
    return ("number", index), item


def well_values(items):
    """One T per well: repeat analyses of the same well (same well group) are averaged first,
    by geometric mean, so one well cannot count twice. Items may be PumpTest or PublicWellTest
    records or plain T numbers (each number is its own well)."""
    by_well = {}
    for index, item in enumerate(items or []):
        key, T = _well_key_and_T(item, index)
        if T is not None and T > 0:
            by_well.setdefault(key, []).append(T)
    return [geometric_mean(values) for values in by_well.values()]


def local_wells(pump_tests=(), yield_estimates=()):
    """The wells the central value and range rest on. With three or more pump-tested wells,
    the rough yield-and-drawdown estimates are left out; with fewer, they are added."""
    tested = well_values(pump_tests)
    if len(tested) >= 3:
        return Answer(tested, f"{len(tested)} pump-tested wells; yield-and-drawdown estimates left out.",
                      {"pump_tested": len(tested), "yield_estimates": 0})
    estimates = well_values(yield_estimates)
    return Answer(tested + estimates,
                  f"{len(tested)} pump-tested and {len(estimates)} yield-and-drawdown wells.",
                  {"pump_tested": len(tested), "yield_estimates": len(estimates)})


def d_central(pump_tests=(), yield_estimates=(), published=None, model_median=None,
              regional=None, fallback_T=D_FALLBACK_T):
    """D. The central T, from the first step of the ladder that applies:
      1. a published aquifer test in the county (several numbers for one test: geometric mean);
      2. the median of three or more wells (pump-tested; yield estimates only when fewer than 3);
      3. two wells: their geometric mean;
      4. one well: geometric mean of that well and the USGS model median, or else the
         regional or map value;
      5. no local well: geometric mean of the model median and 984 ft²/day (the USGS median
         for 421 lower Ozark wells), or else the value read from USGS maps (regional).
    Pass fallback_T=None where 984 does not apply (outside the Ozark aquifer); the model
    median is then used alone. The median keeps one odd well from dragging the value around."""
    if published is not None:
        numbers = list(published) if isinstance(published, (list, tuple)) else [published]
        value = geometric_mean(numbers)
        if value is not None:
            how = "" if len(numbers) == 1 else f" (geometric mean of {len(numbers)} reported values)"
            return Answer(value, f"Published aquifer test in the county{how} (rule D, step 1).", {"step": 1})
    wells = local_wells(pump_tests, yield_estimates)
    values, n = wells.value, len(wells.value)
    detail = {"wells": n, **wells.detail}
    if n >= 3:
        return Answer(statistics.median(values), f"Median of {n} wells (rule D, step 2). {wells.reason}",
                      {**detail, "step": 2})
    if n == 2:
        return Answer(geometric_mean(values), f"Geometric mean of the two wells (rule D, step 3). "
                                              f"{wells.reason}", {**detail, "step": 3})
    if n == 1:
        # Blend with the model median where there is one; otherwise the regional or map value.
        if model_median:
            other, label = model_median, "the USGS model median"
        else:
            other, label = regional, "the regional or map value"
        if other:
            return Answer(geometric_mean([values[0], other]),
                          f"Geometric mean of the one well ({_number_words(values[0])}) and {label} "
                          f"({_number_words(other)}) (rule D, step 4).", {**detail, "step": 4, "blend": other})
        return Answer(values[0], "One well and no model or regional value to blend it with (rule D, step 4).",
                      {**detail, "step": 4})
    if model_median and fallback_T:
        return Answer(geometric_mean([model_median, fallback_T]),
                      f"No local well: geometric mean of the USGS model median ({_number_words(model_median)}) "
                      f"and {fallback_T:,} ft²/day, the USGS median for 421 lower Ozark wells (rule D, step 5).",
                      {**detail, "step": 5})
    if model_median:
        return Answer(model_median, "No local well: the USGS model median (rule D, step 5).", {**detail, "step": 5})
    if regional:
        return Answer(regional, "No local well: the value read from USGS maps or a regional value "
                                "(rule D, step 5).", {**detail, "step": 5})
    return Answer(None, "Not available: no test, well, model or regional value (rule D).", detail)


# ---------------------------------------------------------------------------
# Part E. Low and high
# ---------------------------------------------------------------------------

def e_low_high(wells, model_range=None, also_cover=()):
    """E. Low and high T.
      - 5 or more wells: the 10th and 90th percentiles, so the single most extreme wells
        do not set the range;
      - 3 or 4 wells: the full spread of the wells;
      - 1 or 2 wells: the full spread, widened to cover the model (or map or regional) range;
      - no well: the model range.
    wells are one T per well (see local_wells). also_cover lists any other values the range
    must include, such as a published test's range or the 984 ft²/day used in the central
    value. Returns (low, high)."""
    wells = [w for w in (wells or []) if w is not None]
    if isinstance(model_range, Range3):
        model_range = (model_range.low, model_range.high)
    elif isinstance(model_range, dict):
        model_range = (model_range.get("low"), model_range.get("high"))
    model = [v for v in (model_range or ()) if v is not None]
    extra = [v for v in (also_cover or ()) if v is not None]
    n = len(wells)
    if n >= 5:
        low, high = percentile(wells, 0.1), percentile(wells, 0.9)
        how = f"10th and 90th percentiles of {n} wells"
    elif n >= 3:
        low, high = min(wells), max(wells)
        how = f"full spread of {n} wells"
    elif n >= 1:
        low, high = min(wells + model), max(wells + model)
        how = f"full spread of {n} well{'s' if n == 2 else ''}"
        if model:
            how += ", widened to cover the model range"
    elif model:
        low, high = min(model), max(model)
        how = "the model range (no local well)"
    elif extra:
        low, high = min(extra), max(extra)
        how = "the values the central value rests on (no local well and no model range)"
    else:
        return Answer(None, "Not available: no wells and no model range (rule E).", {"wells": 0})
    if extra and (min(extra) < low or max(extra) > high):
        low, high = min([low] + extra), max([high] + extra)
        how += ", widened to cover the other values given"
    return Answer((low, high), f"Low and high: {how} (rule E).", {"wells": n})


# ---------------------------------------------------------------------------
# Part F. Storage
# ---------------------------------------------------------------------------

def f_storage(usgs, reported=()):
    """F. Storage comes from USGS reports and models, not from the pump tests.
    Nearly all MGS tests measured water levels only in the pumped well, which gives a usable
    T but not a reliable storage value. Storage reported on test sheets is only checked for
    size (f_plausible) and listed; it never replaces the USGS value."""
    checked = [(S, f_plausible(S).value) for S in (reported or ()) if S is not None]
    detail = {"reported_checked": checked}
    if usgs is None:
        return Answer(None, "Not available: no USGS storage value (rule F).", detail)
    note = f" {len(checked)} test-sheet value(s) checked for size, not used." if checked else ""
    return Answer(usgs, "Storage from USGS reports and models (rule F)." + note, detail)


def f_plausible(S):
    """F. A storage value from 0.00001 to 0.3 (both ends included) is a plausible size;
    values far outside, such as 1x10^-10 or 14.1, are unrealistic."""
    if S is None:
        return Answer(None, "No storage value reported (rule F).")
    low, high = F_PLAUSIBLE
    if low <= S <= high:
        return Answer(True, "Plausible size (rule F).", {"S": S})
    return Answer(False, "Unrealistic (rule F): outside 0.00001 to 0.3.", {"S": S})


def f_karst_runs(S=None):
    """F. In the Ozark karst the drawdown is run twice: low storage (0.0002) for the fast,
    deep response, and high storage for long-term drainage, which is the county's high S but
    no more than 0.02. S is the county's high storage value; without one, or when it is below
    the low run, 0.02 is used.
    Returns {'low': ..., 'high': ...}."""
    if S is None:
        high, why = KARST_HIGH_MAX_S, "no county high storage given, so 0.02"
    elif S > KARST_HIGH_MAX_S:
        high, why = KARST_HIGH_MAX_S, f"the county's {S:g} capped at 0.02"
    elif S < KARST_LOW_S:
        # A high value below the low run would make both runs the same. The Methods sheet
        # gives the karst pair as low 0.0002 and high up to 0.02, so its 0.02 is used, as in
        # engine/rules.js, and the two runs still bracket the response.
        high, why = KARST_HIGH_MAX_S, f"the county's {S:g} is below the low run, so the Methods sheet's 0.02"
    else:
        high, why = S, f"the county's {S:g}"
    return Answer({"low": KARST_LOW_S, "high": high},
                  f"Karst runs (rule F): low storage 0.0002 and high storage {high:g} ({why}).",
                  {"S_given": S})


# ---------------------------------------------------------------------------
# Parts G, H and I
# ---------------------------------------------------------------------------

def g_disagreement(local_T, model_T):
    """G. When the local tests and the USGS model or map differ by more than 3 times, the
    values say DISAGREEMENT and both are run. Exactly 3 times is not more than 3.
    Value True means DISAGREEMENT; None means one of the two is missing."""
    if not local_T or not model_T or local_T <= 0 or model_T <= 0:
        return Answer(None, "Not available: a local or model value is missing (rule G).")
    ratio = local_T / model_T
    apart = max(local_T, model_T) / min(local_T, model_T)
    # Floating point can make exactly 3 times work out a hair over (2.1 / 0.7), so "more than
    # 3" allows a tiny share, as engine/rules.js does.
    flagged = apart > G_RATIO * (1 + G_SAME_SHARE)
    detail = {"ratio": ratio, "times_apart": apart, "run_both": flagged}
    if flagged:
        return Answer(True, f"DISAGREEMENT: the local value is {_ratio_words(ratio)} times the model "
                            "value; run both (rule G).", detail)
    return Answer(False, f"The local value is {_ratio_words(ratio)} times the model value, within "
                         f"{G_RATIO} times (rule G).", detail)


def h_pooled_alluvium(specific_capacity):
    """H. River alluvium reported by river, not county (WRI 82-27, table 8): T is 267 ft²/day
    per gpm/ft of specific capacity, and the range is half to 1.5 times that value.
    Returns a Range3 of low, central and high T."""
    if specific_capacity is None or specific_capacity <= 0:
        return Answer(None, "Not available: no specific capacity (rule H).")
    central = H_T_PER_SPECIFIC_CAPACITY * specific_capacity
    low, high = H_RANGE[0] * central, H_RANGE[1] * central
    return Answer(Range3(low, central, high),
                  f"Specific capacity {specific_capacity:g} gpm/ft times 267 ft²/day per gpm/ft; "
                  "range half to 1.5 times (rule H).", {"specific_capacity": specific_capacity})


def _affected_wells(high_case_affects_a_well):
    """Accepts True/False, one well label, or a list of labels."""
    value = high_case_affects_a_well
    if isinstance(value, str):
        return [value] if value.strip() else []
    if isinstance(value, (list, tuple)):
        return [str(v) for v in value if v]
    return ["a well"] if value else []


def i_site_test(rating, high_case_affects_a_well, withdrawal_gal_per_day=None):
    """I. A site aquifer test (method G2) is needed before a finding when the evidence rating
    is 4 or 5, or when the high-drawdown case would affect a neighbor well (drawdown against
    the water above the pump at drought water levels). MGS left a "large" withdrawal
    undefined, so the withdrawal size is accepted here only to say it was not used."""
    reasons = []
    if rating in SITE_TEST_RATINGS:
        reasons.append("rating 4 or 5")
    for label in _affected_wells(high_case_affects_a_well):
        reasons.append(f"the high case affects {label}")
    size_note = ("A large withdrawal is undefined, so the size of the withdrawal does not by itself "
                 "require a site test.")
    detail = {"reasons": reasons, "rating": rating, "withdrawal_gal_per_day": withdrawal_gal_per_day}
    if reasons:
        return Answer(True, "Site test needed (rule I): " + "; ".join(reasons) + ". " + size_note, detail)
    rating_words = "no evidence rating given" if rating is None else f"rating {rating}"
    return Answer(False, f"No site test required by rule I ({rating_words}, and the high case affects "
                         "no well). " + size_note, detail)
