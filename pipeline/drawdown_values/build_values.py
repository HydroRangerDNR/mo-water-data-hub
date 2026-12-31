"""
Reproduce the DNR county workbook with rules A to I, and write the values file.

    python -m pipeline.drawdown_values.build_values --workbook PATH [--out-dir DIR] [--made DATE]

or set MGS_WORKBOOK instead of --workbook. It writes three files to
site/drawdown/data/values/ (ARCHITECTURE.md sections 3 and 5.3):

    county_values.json   the values file: the workbook's own numbers, as the ingest
                         writes them, plus "reproduced" on every row and
                         "reproduction" at the top
    reproduction.json    the same comparison, machine-readable, with our numbers
    reproduction.md      a plain table of every row that differs, with the reason

Why this exists. The workbook (reviewed by Missouri Geological Survey staff on
December 30, 2026) was built by hand. Rules A to I (rules.py) are the same
method written as code. This program runs the rules on the workbook's own
records, row by row, and compares our low, central and high T, our low,
central and high S and our evidence rating with the workbook's cells (Aquifer
Values columns F to K and O). The published values stay the workbook's
numbers; ours are the check. Nothing is forced to match: a row that differs
is listed with the reason. The reason is found by trying the workbook's own
choices one at a time (its own Used column, another way of averaging repeat
analyses, the 984 ft²/day in a short range) and seeing which one gives the
workbook's number; failing that, by quoting the basis sentence where the
workbook says what it decided. A few reasons were written by hand after
reading the row (HAND_WHY); they are used only for the workbook they were
written for.

What "ours" is made from, for each row:
  1. the Pump Tests and Public Well Tests records of the row's county and
     aquifer slot (rules A1 to A4 say which count, B2 and B3 give each T);
  2. the Ozark Model by County values where the USGS model covers the slot;
  3. the Published Values rows: a published test in the county, and the
     regional values the slot borrows (each found by its aquifer and area);
  4. only where an input is written nowhere else (a map reading, a river's
     specific capacity, a placeholder's K and thickness), the row's own basis
     text. Rules D, E, C and F then give the numbers.

Each of our numbers is marked:
  "from records"  the rules worked it out from the inputs above;
  "as stated"     no rule gives it: it is a borrowed or assumed number, and the
                  check is only that the row's basis, or a Published Values
                  row for its county from a source it cites, states it;
  "untraced"      written nowhere the rules can read, so it cannot be checked.
A row is "matched" when nothing differs and nothing is untraced, "differ" when
any value or the rating differs, and "untraced" otherwise. The three add up to
the 360 rows.

The output is deterministic (rows in workbook order, fixed key order and
formatting, "made" from --made, default the review date), so a rerun on the
same workbook changes nothing. Every file is privacy-scanned before it is
written; nothing here writes a well name, owner, WL number or staff name.
"""

import argparse
import os
import re
import statistics
import sys
import tempfile
from collections import defaultdict
from contextlib import contextmanager
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Optional

from pipeline.drawdown_values import ingest, privacy, rules
from pipeline.drawdown_values.read_workbook import (
    WorkbookError, numbers_in, pump_test_count_check, read_workbook,
)

REPO_ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = REPO_ROOT / "site" / "drawdown" / "data" / "values"
VALUES_NAME = "county_values.json"
REPRODUCTION_JSON = "reproduction.json"
REPRODUCTION_MD = "reproduction.md"
MADE_BY = "pipeline/drawdown_values/build_values.py"

# How close our number must be to the workbook's to count as the same.
# The workbook shows three significant figures, so its number can sit up to
# half a unit in the third figure, 0.5 percent, from the exact one (1,436 is
# shown as 1,440). Some of its inputs are rounded the same way before use (the
# Ozark Model by County sheet, "about 1,655" in a basis), which can move a
# geometric mean by about another 0.1 percent. 0.6 percent covers that and
# still catches a real change of method, such as an arithmetic mean in place of
# a geometric one (Greene County: 2,484 against 2,460, 0.9 percent).
TOLERANCE = 0.006

PARTS = ("low", "central", "high")
FROM_RECORDS, AS_STATED, UNTRACED = "from records", "as stated", "untraced"

# Published Values types that are a field test of the aquifer itself. A WR
# report's pump test of an alluvial or drift aquifer (with observation wells)
# counts too; the WR reports' bedrock pump tests are on the Pump Tests sheet
# and count as wells.
TEST_KINDS = ("aquifer test", "reported study")
NON_BEDROCK_TEST_KINDS = ("pump test",)

# Words that say a published T is a bound, not a value ("more than 4,411").
BOUND_WORDS = ("more than", "up to", "or less", "at least")


# ---------------------------------------------------------------------------
# Our numbers and how we got them
# ---------------------------------------------------------------------------

@dataclass
class Value:
    """One of our numbers: the value, how we got it, and a plain sentence saying so."""
    value: Optional[float]
    how: str
    why: str = ""


def from_records(value, why):
    return Value(value, FROM_RECORDS, why) if value is not None else None


@dataclass
class Ours:
    """Our answer for one row."""
    route: str
    T: dict                       # "low" / "central" / "high" -> Value or None (None: trace it)
    S: dict
    rating: Optional[int]
    rating_why: str
    steps: list = field(default_factory=list)   # plain sentences: how the T was worked out
    known: dict = field(default_factory=dict)   # "T.central", "rating", ... -> a reason known in advance
    mean_inputs: list = field(default_factory=list)  # the numbers rule D averaged for the central T
    step: Optional[int] = None    # the rule D step used
    untraced_why: dict = field(default_factory=dict)  # "T.low" ... -> why it cannot be traced


@dataclass(frozen=True)
class Options:
    """
    Which choices to make where the rules and the workbook may differ. The
    rules as written are the default; the other settings are the workbook's
    own choices, tried one at a time only to explain a difference.
    """
    flags: str = "rules"          # which tests count: "rules" (A1 to A4) or "workbook" (its Used column)
    repeats: str = "geometric"    # repeat analyses of one well: "geometric" (rule D), "arithmetic", "median"
    cover_984: bool = False       # widen a 1- or 2-well Ozark range to 984 ft²/day as well


RULES_AS_WRITTEN = Options()


def close(ours, theirs, tolerance=TOLERANCE):
    """True when two numbers agree within the tolerance (both missing also agrees)."""
    if ours is None or theirs is None:
        return ours is None and theirs is None
    if theirs == 0:
        return ours == 0
    return abs(ours - theirs) <= tolerance * abs(theirs)


def sig(x, figures=4):
    """A number to a few significant figures, for sentences and the files."""
    if x is None or x == 0:
        return x
    rounded = float(f"{x:.{figures}g}")
    return int(rounded) if rounded.is_integer() and abs(rounded) >= 1 else rounded


def words(x):
    """A number for a sentence: 2,460 or 0.0043."""
    if x is None:
        return "not available"
    x = sig(x, 3 if abs(x) < 1000 else 4)
    if abs(x) >= 1000:
        return f"{round(x):,}"
    return f"{x:g}"


# ---------------------------------------------------------------------------
# The workbook, indexed by county and slot
# ---------------------------------------------------------------------------

def drawdown_from_notes(test):
    """
    The pump test with its drawdown filled in from its notes (rules.drawdown_of).

    The Pump Tests sheet has no drawdown column. For the yield-and-drawdown
    records the workbook worked out itself, the drawdown is written in the
    notes ("Drawdown steady at 4.6 ft ..."). Rule A3's 5 ft floor needs it, and
    filling it in here keeps the number on the record for the reproduction.
    """
    if test.drawdown_ft is not None or not rules.is_yield_record(test):
        return test
    drawdown = rules.drawdown_of(test)
    return test if drawdown is None else replace(test, drawdown_ft=drawdown)


def record_slot(record, slots):
    """
    The aquifer slot a Public Well Tests record belongs to in its county.

    The sheet names the aquifer, not the slot. McNairy, Wilcox and alluvial
    records go to those slots; a St. Francois record goes to the county's St.
    Francois slot where it has one; everything else (Ozark, Cambrian-Ordovician,
    and the combined Ozark-St. Francois wells) is the county's bedrock.
    """
    aquifer = (record.aquifer or "").lower()
    if "mcnairy" in aquifer:
        return "McNairy"
    if "wilcox" in aquifer:
        return "Wilcox"
    if "alluv" in aquifer:
        return "Alluvial"
    if aquifer.startswith("st. francois") and "St. Francois" in slots:
        return "St. Francois"
    return "Bedrock"


class Index:
    """The workbook's records, found by county and aquifer slot."""

    def __init__(self, workbook):
        self.workbook = workbook
        self.rows = list(workbook.aquifer_rows)
        self.slots = defaultdict(dict)
        for row in self.rows:
            self.slots[row.county][row.slot] = row
        self.models = {m.county: m for m in workbook.model_counties}
        self.tests = defaultdict(list)
        for test in workbook.pump_tests:
            self.tests[(test.county, test.slot)].append(drawdown_from_notes(test))
        self.records = defaultdict(list)
        for record in workbook.public_well_tests:
            slot = record_slot(record, self.slots.get(record.county, {}))
            self.records[(record.county, slot)].append(record)
        self.published = list(workbook.published_values)

    def published_value(self, aquifer, area, basis=None):
        """The one Published Values row with this aquifer and area (and basis start, if given)."""
        found = [p for p in self.published
                 if p.aquifer == aquifer and p.county_or_area == area
                 and (basis is None or p.basis.startswith(basis))]
        if len(found) != 1:
            raise WorkbookError(
                f"Published Values should have one row for {aquifer!r} in {area!r}"
                f"{' (' + basis + ')' if basis else ''}, but has {len(found)}. The reproduction reads it as a "
                "regional value; check the sheet, then build_values.py.")
        return found[0]


def names_county(area, county):
    """True when a Published Values area names the county ('Southeast Audrain', 'Saline and Howard')."""
    return re.search(rf"(?<![\w.]){re.escape(county)}(?![\w])", area or "") is not None


def is_bound(published):
    text = (published.T_text or "").lower()
    return any(word in text for word in BOUND_WORDS)


def s_part(published):
    """The S numbers of a Published Values row, without the specific yield after 'Sy' ('0.0001 to 0.0002; Sy ...')."""
    text = published.S_text or ""
    before_sy = re.split(r"\bSy\b", text)[0]
    return numbers_in(before_sy) if before_sy.strip() else []


# ---------------------------------------------------------------------------
# Rules A and B: which tests and records count, and their T
# ---------------------------------------------------------------------------

@dataclass
class Evidence:
    """The local wells behind one row, after rules A1 to A4, B2 and B3."""
    tests: list                   # Pump Tests rows of this county and slot
    records: list                 # Public Well Tests rows of this county and slot
    counted_tests: list           # tests that count (by the rules, or by the workbook's Used column)
    counted_records: list         # records that count
    curve_items: list             # curve-type pump tests, or one averaged number per well
    yield_items: list             # yield-and-drawdown estimates: pump-test records and public-well T (rule B2)
    wells: rules.Answer           # rules.local_wells: one T per well


def averaged(tests, how):
    """
    The pump tests ready for rule D. With geometric averaging the tests go in
    as records, so rules.well_values does the averaging of repeat analyses
    itself; the other settings average each well here, to test the workbook's
    own choice.
    """
    if how == "geometric":
        return list(tests)
    by_well = defaultdict(list)
    for test in tests:
        by_well[(test.county, test.well_group)].append(rules.b3_late_line(test.T_values).value)
    combine = statistics.mean if how == "arithmetic" else statistics.median
    return [combine(values) for values in by_well.values()]


def record_T(record):
    """Rule B2: T from the record's yield and drawdown (Theis, 1 day, no well loss)."""
    return rules.b2_theis_from_yield(record.yield_gpm, record.drawdown_ft, record.aquifer, record.diameter_in).value


# Rule B1: straight-line (Cooper-Jacob) fits start at 15 minutes; the workbook governs over the older rules guide. The
# fits this workbook calculated name their window in the method column ("Cooper-Jacob, 1 to 40 min, calculated for this
# workbook"), so a fit whose window starts earlier is set aside. Early minutes mostly show water leaving the casing.
FIT_WINDOW = re.compile(r"Cooper-Jacob,\s*(?:late segment\s*)?([\d,]+)\s*to\s*([\d,]+)\s*min", re.IGNORECASE)


def fit_start_min(test):
    """The first minute of a named straight-line fit window, or None when the method names no window."""
    found = FIT_WINDOW.search(test.analysis_method or "")
    return float(found.group(1).replace(",", "")) if found else None


def b1_fit_in_time(test):
    """False when the test's straight-line fit starts before rule B1's 15 minutes; True otherwise."""
    start = fit_start_min(test)
    return start is None or start >= rules.FIT_START_MIN


def evidence(row, ix, opts):
    tests = ix.tests[(row.county, row.slot)]
    records = ix.records[(row.county, row.slot)]
    if opts.flags == "workbook":
        counted_tests = [t for t in tests if t.used_in_workbook]
        counted_records = [r for r in records if (r.used_text or "").lower().startswith("yes")]
    else:
        counted_tests = [t for t in tests if rules.a_counts(t, row.aquifer).value and b1_fit_in_time(t)]
        replaced = rules.a4_test_beats_record(tests, records)
        counted_records = [r for r, a in zip(records, replaced)
                           if not a.value and rules.a_counts(r, row.aquifer).value]
    with_T = [t for t in counted_tests if rules.b3_late_line(t.T_values).value is not None]
    curve = [t for t in with_T if not rules.is_yield_record(t)]
    yields = [t for t in with_T if rules.is_yield_record(t)]
    record_values = [T for T in (record_T(r) for r in counted_records) if T is not None]
    curve_items = averaged(curve, opts.repeats)
    yield_items = averaged(yields, opts.repeats) + record_values
    return Evidence(tests, records, counted_tests, counted_records, curve_items, yield_items,
                    rules.local_wells(curve_items, yield_items))


# ---------------------------------------------------------------------------
# Rules D, E and C on the evidence
# ---------------------------------------------------------------------------

def ladder(ours, ev, *, published=None, model=None, regional=None, fallback=None, range_=None,
           also_cover=(), cover_984=False):
    """
    Rule D (the central value) and rule E (low and high) on one row's evidence.
    model is (p10, median, p90) from the USGS model, or None; regional is the
    value the slot borrows; range_ is the range E widens one or two wells to
    when there is no model range (a map, a regional range or a published range).
    Fills ours.T and returns the number of local wells.
    """
    model = model or (None, None, None)
    model_range = (model[0], model[2]) if model[0] is not None and model[2] is not None else range_
    d = rules.d_central(ev.curve_items, ev.yield_items, published, model[1], regional, fallback)
    wells = ev.wells.value
    cover = list(also_cover)
    step = d.detail.get("step")
    # Rule E covers every value the central value rests on: the model or regional value one
    # or two wells are blended with (step 4), and the model median and 984 of step 5. With
    # no range at all (a model median alone) there is nothing to widen, so E stays empty.
    if step == 4 and d.detail.get("blend"):
        cover.append(d.detail["blend"])
    if step == 5 and model[1] and model_range:
        cover += [model[1]] + ([fallback] if fallback else [])
    if step == 1 and not wells and published and not model_range:
        model_range = (min(published), max(published))   # no model or regional range: the tests' own
    if cover_984 and 1 <= len(wells) <= 2:
        cover.append(rules.D_FALLBACK_T)
    e = rules.e_low_high(wells, model_range, cover)
    ours.step = step
    ours.steps += [d.reason, e.reason]
    ours.T["central"] = from_records(d.value, d.reason)
    if e.value is not None:
        ours.T["low"] = from_records(e.value[0], e.reason)
        ours.T["high"] = from_records(e.value[1], e.reason)
    if step == 1:
        ours.mean_inputs = list(published)
    elif step == 3:
        ours.mean_inputs = list(wells)
    elif step == 4 and d.detail.get("blend"):
        ours.mean_inputs = [wells[0], d.detail["blend"]]
    elif step == 5 and model[1] and fallback:
        ours.mean_inputs = [model[1], fallback]
    return len(wells)


def rate(ours, published_in_county, wells, model_value):
    answer = rules.c_rating({"published_test_in_county": published_in_county, "local_wells": wells,
                             "model_value": model_value})
    ours.rating = answer.value
    ours.rating_why = (f"Rule C: published test in the county {'yes' if published_in_county else 'no'}, "
                       f"{wells} local well{'' if wells == 1 else 's'}, model or map value "
                       f"{'yes' if model_value else 'no'}: {answer.value} {answer.reason}.")


def new_ours(route):
    return Ours(route=route, T={p: None for p in PARTS}, S={p: None for p in PARTS}, rating=None, rating_why="")


def published_tests(row, ix, aquifer_words, bedrock):
    """
    Published Values rows that are a field test of this aquifer in this county.
    A test whose T was "not determined" (it failed) is not evidence. A test
    whose T the sheet leaves blank still counts for the rating (rule C).
    """
    kinds = TEST_KINDS + (() if bedrock else NON_BEDROCK_TEST_KINDS)
    return [p for p in ix.published
            if (p.kind or "").lower() in kinds and names_county(p.county_or_area, row.county)
            and any(w in p.aquifer.lower() for w in aquifer_words)
            and "not determined" not in (p.T_text or "").lower()]


def step1_values(tests):
    """
    The numbers rule D step 1 averages: every T value of the county's
    published tests, as rules.d_central takes them ("several numbers for one
    test: geometric mean"). A bound ("more than 4,411") is not a value, so it
    only widens the range (cover_values).
    """
    return [v for p in tests if not is_bound(p) for v in p.T_values] or None


def cover_values(tests):
    """Every T a county's published tests give, bounds included: rule E's range must cover them."""
    return [v for p in tests for v in p.T_values]


def model_triple(row, ix):
    """(p10, median, p90) and the S median from the USGS Ozark model, where it covers the slot."""
    model, _ = ingest.model_values(row, ix.models.get(row.county))
    T = model["T"]
    return (T["p10"], T["median"], T["p90"]), model["S_median"]


# ---------------------------------------------------------------------------
# The routes: which inputs each kind of row uses
# ---------------------------------------------------------------------------

def ozark_bedrock(row, ix, opts):
    """Ozark Aquifer bedrock (methods B1 and B2): local wells, the USGS model and 984 ft²/day."""
    ours = new_ours("Ozark bedrock")
    ev = evidence(row, ix, opts)
    model, S_median = model_triple(row, ix)
    lower_ozark = ix.published_value("Lower Ozark Aquifer", "Missouri and Kansas").T_values[0]
    if lower_ozark != rules.D_FALLBACK_T:
        raise WorkbookError(f"Published Values gives {lower_ozark} for 421 lower Ozark wells, rules.py {rules.D_FALLBACK_T}.")
    tests = published_tests(row, ix, ("ozark aquifer",), bedrock=True)
    # Published county values that are not pump tests (those are on the Pump Tests sheet):
    # the range must cover them (rule E, "also cover").
    county_values = [v for p in ix.published
                     if names_county(p.county_or_area, row.county) and "ozark aquifer" in p.aquifer.lower()
                     and (p.kind or "").lower() != "pump test" for v in p.T_values]
    wells = ladder(ours, ev, published=step1_values(tests), model=model, fallback=rules.D_FALLBACK_T,
                   also_cover=county_values + cover_values(tests), cover_984=opts.cover_984)
    rate(ours, bool(tests), wells, model[1] is not None)
    if row.method == "B2":
        ours.S["low"] = from_records(rules.KARST_LOW_S, "Rule F karst run: low storage 0.0002.")
        ours.S["high"] = from_records(rules.KARST_HIGH_MAX_S, "Rule F karst run: high storage up to 0.02.")
    else:
        fulbright = ix.published_value("Ozark Aquifer", "Greene", "Fulbright")
        ours.S["central"] = from_records(fulbright.S, "Rule F: storage of the Fulbright aquifer test "
                                                      "(Greene County), the published Ozark test with storage.")
        ours.S["high"] = from_records(S_median, "Rule F: the USGS Ozark model's county S median.")
    if row.method == "B2":
        ours.S["central"] = from_records(S_median, "Rule F: the USGS Ozark model's county S median.")
    return ours


MAP_READING = re.compile(r"Read from the USGS transmissivity maps[^:]*:\s*about ([\d,]+) to ([\d,]+)")
EARLIER_MAP = re.compile(r"earlier map value of ([\d,]+)")


def map_reading(basis):
    """The workbook's reading of the USGS transmissivity maps (PP 1305, OFR 84-245): (low, high, central)."""
    found = MAP_READING.search(basis)
    if not found:
        return None
    low, high = (float(v.replace(",", "")) for v in found.groups())
    earlier = EARLIER_MAP.search(basis)
    central = float(earlier.group(1).replace(",", "")) if earlier else rules.geometric_mean([low, high])
    return low, high, central


def cambrian_ordovician(row, ix, opts):
    """Cambrian-Ordovician bedrock (B4): local wells and the USGS transmissivity maps."""
    ours = new_ours("Cambrian-Ordovician bedrock")
    ev = evidence(row, ix, opts)
    reading = map_reading(row.basis)
    tests = published_tests(row, ix, ("cambrian-ordovician",), bedrock=True)
    if reading:
        ours.steps.append(f"Map reading, as the basis states it (PP 1305, OFR 84-245): {words(reading[0])} to "
                          f"{words(reading[1])}, central {words(reading[2])}.")
    wells = ladder(ours, ev, published=step1_values(tests),
                   regional=reading[2] if reading else None, range_=reading[:2] if reading else None)
    rate(ours, bool(tests), wells, reading is not None)
    northern = ix.published_value("Cambrian-Ordovician Aquifer", "Northern Missouri")
    audrain = ix.published_value("Cambrian-Ordovician Aquifer", "Audrain")
    ours.S["low"] = from_records(min(s_part(northern)), "Rule F: the lowest S of PP 1305 (Published Values).")
    ours.S["high"] = from_records(max(s_part(audrain)), "Rule F: the highest S of OFR 84-245 (Published Values).")
    return ours


def st_francois(row, ix, opts):
    """St. Francois Aquifer (B3), as bedrock or as its own slot."""
    ours = new_ours("St. Francois Aquifer")
    ev = evidence(row, ix, opts)
    model, _ = model_triple(row, ix)
    median_30 = ix.published_value("St. Francois Aquifer", "Missouri and Kansas").T_values[0]
    mines = ix.published_value("St. Francois Aquifer", "Southeast Missouri mines")
    # "High end is the largest combined-aquifer well test in Iron County": the Iron County
    # public-well records open to both the Ozark and St. Francois aquifers, T by rule B2.
    combined = [record_T(r) for r in ix.workbook.public_well_tests
                if r.county == "Iron" and "ozark" in (r.aquifer or "").lower()
                and "st. francois" in (r.aquifer or "").lower()]
    high = max(T for T in combined if T is not None)
    ours.steps.append(f"Regional range: {words(min(mines.T_values))} (mine dewatering) to {words(high)} (largest "
                      f"combined-aquifer public-well test in Iron County, rule B2); regional value {words(median_30)} "
                      "(USGS median for 30 wells).")
    wells = ladder(ours, ev, model=(None, model[1], None), regional=median_30,
                   range_=(min(mines.T_values), high))
    rate(ours, False, wells, model[1] is not None)
    if model[1] is not None:
        ours.known["T.central"] = (
            f"The USGS Ozark model v1.1 gives a St. Francois Aquifer median of {words(model[1])} for this county, "
            f"so rule D uses it{' alone' if not wells else ''}. The workbook does not use the model's St. Francois "
            f"layer: it borrows the USGS median for 30 St. Francois wells ({words(median_30)}).")
        ours.known["rating"] = ("Rule C rates 4 because the USGS model has a St. Francois value for the county; "
                                "the workbook does not use that layer and rates the borrowed value 5.")
        if model[1] > high:
            ours.known["T.high"] = (f"Rule E widens the range to cover the model median the central value rests on "
                                    f"({words(model[1])}); without the model the high end is {words(high)}, the "
                                    "largest combined-aquifer public-well test in Iron County, as in the workbook.")
    ours.S["low"] = from_records(min(mines.S_values), "Rule F: mine-dewatering S, lowest (Published Values).")
    ours.S["high"] = from_records(max(mines.S_values), "Rule F: mine-dewatering S, highest (Published Values).")
    ours.untraced_why["S.central"] = (f"The basis gives only the mine-dewatering range ({words(min(mines.S_values))} "
                                      f"to {words(max(mines.S_values))}); no sheet says where the central S comes from.")
    return ours


BOOTHEEL_COUNTIES = ("Butler", "Dunklin", "Mississippi", "New Madrid", "Pemiscot", "Ripley", "Scott", "Stoddard")


def mcnairy(row, ix, opts):
    """McNairy Aquifer (B6): local wells, and the other Bootheel McNairy public-well tests as the analog."""
    ours = new_ours("McNairy Aquifer")
    ev = evidence(row, ix, opts)
    bootheel = [(r.county, record_T(r)) for county in BOOTHEEL_COUNTIES for r in ix.records[(county, "McNairy")]]
    others = [T for county, T in bootheel if county != row.county and T is not None]
    tests = ix.published_value("McNairy Aquifer", "Bootheel", "Several aquifer tests")
    analog = statistics.median(others) if others else None
    high = max(T for _, T in bootheel if T is not None)
    ours.steps.append(f"Analog: median of the {len(others)} McNairy public-well tests in other Bootheel counties "
                      f"({words(analog)}); regional range {words(min(tests.T_values))} (WR-46 tests) to "
                      f"{words(high)} (largest Bootheel McNairy public-well test).")
    wells = ladder(ours, ev, regional=analog, range_=(min(tests.T_values), high))
    rate(ours, False, wells, False)
    if wells == 1 and ours.step == 4:
        ours.known["T.central"] = (
            f"Rule D step 4 blends the county's one well ({words(ev.wells.value[0])}) with the regional value, here "
            f"the median of the McNairy public-well tests in the other Bootheel counties ({words(analog)}), giving "
            f"{words(ours.T['central'].value)}. The workbook uses the one well alone.")
    if wells >= 3 and close(row.T.low, min(tests.T_values)) and close(row.T.high, high):
        ours.known["T.low"] = ours.known["T.high"] = (
            f"With {wells} local wells rule E gives their own spread ({words(ours.T['low'].value)} to "
            f"{words(ours.T['high'].value)}). The workbook keeps the McNairy regional range, {words(row.T.low)} "
            f"(WR-46 tests) to {words(row.T.high)} (the largest Bootheel McNairy public-well test, {words(high)}).")
    ripley = ix.published_value("McNairy (Ripley)", "Tennessee and Kentucky")
    ours.S["low"] = from_records(min(ripley.S_values), "Rule F: McNairy (Ripley) tests, lowest S (PP 448-C).")
    ours.S["high"] = from_records(max(ripley.S_values), "Rule F: McNairy (Ripley) tests, highest S (PP 448-C).")
    ours.S["central"] = from_records(rules.geometric_mean(ripley.S_values),
                                     "Rule F: geometric mean of the two McNairy (Ripley) S values.")
    return ours


K_TIMES_THICKNESS = re.compile(r"K \(([\d.]+) ft/day\) times ([\d,]+) ft")


def wilcox(row, ix, opts):
    """Lower Wilcox Aquifer (B6): the USGS expected value, the HA-719 cap and the MERAS K."""
    ours = new_ours("Wilcox Aquifer")
    ev = evidence(row, ix, opts)
    expected = ix.published_value("Lower Wilcox Aquifer", "Bootheel", "Expected value")
    cap = ix.published_value("Claiborne and Wilcox", "Bootheel")
    meras = K_TIMES_THICKNESS.search(row.basis)
    low = float(meras.group(1)) * float(meras.group(2).replace(",", "")) if meras else None
    ours.steps.append(f"Regional value {words(expected.T_values[0])} (USGS expected), range {words(low)} (MERAS K "
                      f"times thickness, as the basis states them) to {words(cap.T_values[0])} (HA-719).")
    wells = ladder(ours, ev, regional=expected.T_values[0], range_=(low, cap.T_values[0]) if low else None)
    rate(ours, False, wells, False)
    ours.S["central"] = from_records(expected.S, "Rule F: the USGS expected S (WRI 84-4277).")
    return ours


def springfield_plateau(row, ix, opts):
    """Springfield Plateau Aquifer (B5): the USGS Ozark model's county median."""
    ours = new_ours("Springfield Plateau Aquifer")
    ev = evidence(row, ix, opts)
    model, _ = model_triple(row, ix)
    wells = ladder(ours, ev, model=model)
    rate(ours, False, wells, model[1] is not None)
    for part in ("T.low", "T.high"):
        ours.untraced_why[part] = ("The Ozark Model by County sheet gives only the Springfield Plateau median, so the "
                                   "model's 10th and 90th percentiles the workbook uses cannot be read from it.")
    return ours


def shallow_bedrock(row, ix, opts):
    """
    Shallow or low-yield bedrock (B5): borrowed values from Audrain, Weldon
    Spring and the Macon-Randolph coal area. No rule gives them; each must be
    stated in the basis. A local test that counts is blended with the stated
    central value (rule D, step 4).
    """
    ours = new_ours("Shallow bedrock")
    ev = evidence(row, ix, opts)
    if ev.wells.value:
        stated = row.T.central if stated_in(row.T.central, row, ix) else None
        wells = ladder(ours, ev, regional=stated, range_=(row.T.low, row.T.high))
        ours.steps.append("The regional value and range are the borrowed values the basis states.")
    else:
        wells = 0
        ours.steps.append("No local well: rule D step 5 takes the regional or analog value the basis states.")
    rate(ours, False, wells, False)
    return ours


def drift_regional(ix):
    """The northwest Missouri buried-valley tests (WRI 82-27, table 8): range and median."""
    nw = ix.published_value("Glacial drift (sand and gravel)", "Northwest Missouri")
    median = re.search(r"median ([\d,]+)", nw.T_text or "")
    return nw, min(nw.T_values), max(nw.T_values), float(median.group(1).replace(",", ""))


def buried_valley(row, ix, opts):
    """Buried preglacial valleys (D1): local wells, published tests and the northwest Missouri tests."""
    ours = new_ours("Buried valley")
    ev = evidence(row, ix, opts)
    nw, low, high, median = drift_regional(ix)
    tests = published_tests(row, ix, ("channel", "drift", "buried"), bedrock=False)
    wells = ladder(ours, ev, published=step1_values(tests), regional=median, range_=(low, high),
                   also_cover=cover_values(tests))
    rate(ours, bool(tests), wells, False)
    if not tests:
        S = s_part(nw)
        ours.S["low"] = from_records(min(S), "Rule F: northwest Missouri tests, lowest S (WRI 82-27).")
        ours.S["high"] = from_records(max(S), "Rule F: northwest Missouri tests, highest S (WRI 82-27).")
        ours.S["central"] = from_records(rules.geometric_mean([min(S), max(S)]),
                                         "Rule F: geometric mean of the northwest Missouri S range.")
    return ours


def upland_drift(row, ix, opts):
    """Upland glacial drift (D2): the Macon, Randolph and Chariton tests (WRI 85-4102)."""
    ours = new_ours("Upland drift")
    ev = evidence(row, ix, opts)
    tests = ix.published_value("Glacial drift", "Macon, Randolph, Chariton")
    wells = ladder(ours, ev, range_=(min(tests.T_values), max(tests.T_values)))
    if not ev.wells.value:
        ours.T["low"] = from_records(min(tests.T_values), "Rule E, no local well: the regional range (WRI 85-4102).")
        ours.T["high"] = from_records(max(tests.T_values), "Rule E, no local well: the regional range (WRI 85-4102).")
        ours.steps.append("No local well: rule D step 5 takes the analog value the basis states (one sand well).")
    rate(ours, False, wells, False)
    if names_county(tests.county_or_area, row.county):
        ours.known["rating"] = (f"The WRI 85-4102 drift tests were made in {tests.county_or_area} Counties. The "
                                "workbook counts them as local wells for Macon and Randolph (rating 2); the Published "
                                "Values sheet gives no count by county, so rule C has no local wells to count.")
    return ours


REACH = re.compile(r"Reach report (HA-[\d, ]+?):\s*(assumed|tests? of)\s+([\d,]+)(?:\s+and\s+([\d,]+))?")
REGIONAL_VALUE = re.compile(r"(?:regional value of|regional average from the nine-site program is|"
                            r"Bootheel average of|borrowed from the St\. Charles Missouri River test,)\s*([\d,]+)",
                            re.IGNORECASE)


def to_number(text):
    return float(text.replace(",", ""))


def big_river_alluvium(row, ix, opts):
    """
    Missouri and Mississippi River alluvium (A1) and Bootheel alluvium (A2):
    local wells, published tests in the county, and the reach or regional
    value the basis names.
    """
    ours = new_ours("River alluvium")
    ev = evidence(row, ix, opts)
    if row.method == "A2":
        family = ("southeast lowlands",)
        sites = [p for p in ix.published if p.aquifer == "Southeast Lowlands alluvium" and p.source_id == "R11"
                 and p.T_values]
        range_ = (min(v for p in sites for v in p.T_values), max(v for p in sites for v in p.T_values))
        ours.steps.append(f"Regional range of the nine-site Bootheel program: {words(range_[0])} to "
                          f"{words(range_[1])} (Published Values, R11).")
        site_values = [v for p in sites for v in p.T_values]
        ours.untraced_why["T.central"] = (
            "The basis names the nine-site program but not its average. Other rows state it as 40,000; the "
            f"{len(site_values)} sites with a T on Published Values average {words(statistics.mean(site_values))}.")
    else:
        family = ("missouri river", "mississippi river")
        range_ = None
        if "R28" in row.source_ids and "HA-730-D" in row.basis:
            valley = ix.published_value("Stream-valley alluvium", "Kansas, Missouri, Nebraska")
            range_ = (min(valley.T_values), max(valley.T_values))
    regional = None
    reach = REACH.search(row.basis)
    value = REGIONAL_VALUE.search(row.basis)
    if value:
        regional = to_number(value.group(1))
    elif "borrowed from the St. Charles Missouri River test" in row.basis:
        # The basis names the test without its number; Published Values gives it (St. Charles well 4).
        regional = ix.published_value("Missouri River alluvium", "St. Charles", "Well 4").T_values[0]
        ours.steps.append(f"Borrowed value: the St. Charles Missouri River test, {words(regional)} (Published Values).")
    elif reach:
        numbers = [to_number(v) for v in reach.groups()[2:] if v]
        regional = rules.geometric_mean(numbers)
        ours.steps.append(f"Reach value from {reach.group(1).strip()}, as the basis states it: {words(regional)}.")
    tests = published_tests(row, ix, family, bedrock=False)
    wells = ladder(ours, ev, published=step1_values(tests), regional=regional, range_=range_,
                   also_cover=cover_values(tests))
    rate(ours, bool(tests), wells, False)
    return ours


# One clause of the basis per river: "Nodaway River: T 2,500 (test)", "Chariton River: T 2,000,
# S 0.002 (test)" or "Platte River: specific capacity 4.1, about 1,095".
RIVER_CLAUSE = re.compile(r"^(?P<name>[A-Z][\w' ]*?):\s*(?:T (?P<T>[\d,]+)(?:,? S [\d.]+)?\s*\(test"
                          r"|specific capacity (?P<capacity>[\d.]+))")
PLACEHOLDER_K = re.compile(r"K of ([\d.]+) to ([\d.]+) ft/day.*?times about ([\d.]+) ft")


def pooled_rivers(basis):
    """
    The river-pooled values of WRI 82-27, table 8, as the basis lists them
    (the clauses before "From WRI 82-27"): name -> (T, how). A tested river
    gives its T; a specific capacity becomes T by rule H (267 ft²/day per gpm/ft).
    """
    text = basis.split("From WRI 82-27")[0]
    rivers = {}
    for clause in re.split(r";\s*|(?<=[a-z0-9)])\.\s+", text):
        found = RIVER_CLAUSE.match(clause.strip())
        if not found or found.group("name") in rivers:
            continue
        if found.group("T"):
            rivers[found.group("name")] = (to_number(found.group("T")), "test")
        else:
            T = rules.h_pooled_alluvium(float(found.group("capacity"))).value.central
            rivers[found.group("name")] = (T, "specific capacity")
    return rivers


def streams_of(aquifer):
    """The streams a row names: 'Tributary stream alluvium (Nodaway, Tarkio)' -> ['Nodaway', 'Tarkio']."""
    found = re.search(r"\(([^)]*)\)", aquifer or "")
    return [s.strip() for s in found.group(1).split(",")] if found else []


def same_stream(published, row):
    """True when a published alluvium test is of one of the streams the row names."""
    stream = re.sub(r"\s*(River\s+)?alluvium$", "", published.aquifer, flags=re.IGNORECASE).strip()
    return stream in streams_of(row.aquifer)


def stream_alluvium(row, ix, opts):
    """
    Stream-valley and tributary alluvium (A3): rule H on the river-pooled
    values, local wells, a published test in the county, or the placeholder.
    """
    ours = new_ours("Stream alluvium")
    ev = evidence(row, ix, opts)
    # The river-pooled tests of WRI 82-27 (R16) pool wells by river, not county, so they
    # are rule H inputs below, not a published test in the county.
    tests = [p for p in published_tests(row, ix, ("alluvium",), bedrock=False)
             if "R16" not in (p.source_id or "") and same_stream(p, row)]
    rivers = pooled_rivers(row.basis)
    pooled, range_ = None, None
    if rivers:
        values = [T for T, _ in rivers.values()]
        pooled = rules.geometric_mean(values)
        low, high = rules.H_RANGE
        range_ = (low * min(values), high * max(values))
        listed = ", ".join(f"{name} {words(T)} ({how})" for name, (T, how) in rivers.items())
        ours.steps.append(f"River-pooled values (WRI 82-27, table 8; rule H): {listed}. Several rivers are combined "
                          f"by geometric mean, {words(pooled)}; range half the lowest to 1.5 times the highest.")
    placeholder = PLACEHOLDER_K.search(row.basis) if row.basis.startswith("NO PUBLISHED VALUE FOUND") else None
    wells = ladder(ours, ev, published=step1_values(tests), regional=pooled, range_=range_,
                   also_cover=cover_values(tests))
    if placeholder and not ev.wells.value:
        k_low, k_high, thickness = (float(v) for v in placeholder.groups())
        ours.T["low"] = from_records(k_low * thickness, "Placeholder: the lowest K times the saturated thickness.")
        ours.T["high"] = from_records(k_high * thickness, "Placeholder: the highest K times the saturated thickness.")
        ours.T["central"] = None
        ours.untraced_why["T.central"] = (f"The placeholder gives K {k_low:g} to {k_high:g} ft/day times about "
                                          f"{thickness:g} ft, which is {words(k_low * thickness)} to "
                                          f"{words(k_high * thickness)}; nothing gives the central value.")
        for part, ours_value in (("low", k_low * thickness), ("high", k_high * thickness)):
            ours.known[f"T.{part}"] = (
                f"The placeholder's K {k_low:g} to {k_high:g} ft/day times about {thickness:g} ft gives "
                f"{words(k_low * thickness)} to {words(k_high * thickness)}; the workbook's {part} end, "
                f"{words(getattr(row.T, part))}, is not that product, and the basis gives no other source.")
    # WRI 82-27, table 8 is one published table, pooled by river, not county. Where it holds
    # an aquifer test of one of the row's streams, rule C counts the table as one test (the
    # workbook rates such rows 3); a specific capacity alone adds nothing (rating 5).
    tested_river = any(how == "test" for _, how in rivers.values())
    rate(ours, bool(tests), wells + (1 if tested_river else 0), False)
    return ours


def route_for(row):
    """The route (set of inputs) for a row, by its slot and method."""
    if row.slot == "Bedrock" and row.aquifer.startswith("Ozark Aquifer"):
        return ozark_bedrock
    routes = {"B4": cambrian_ordovician, "B3": st_francois, "D1": buried_valley, "D2": upland_drift,
              "A1": big_river_alluvium, "A2": big_river_alluvium, "A3": stream_alluvium}
    if row.slot == "McNairy":
        return mcnairy
    if row.slot == "Wilcox":
        return wilcox
    if row.slot == "Springfield Plateau":
        return springfield_plateau
    if row.method == "B5":
        return shallow_bedrock
    if row.method in routes:
        return routes[row.method]
    raise WorkbookError(f"{row.cell.ref()}: no reproduction route for method {row.method!r}, slot {row.slot!r}. "
                        "Add one to build_values.py.")


# ---------------------------------------------------------------------------
# Numbers no rule gives: the check is that the basis or a cited source states them
# ---------------------------------------------------------------------------

# Numbers in a basis that are names, not values: report numbers (SIR 2010-5227, PP 1305, WR-46),
# figure, table, plate and page numbers, well and site numbers, years and land survey numbers.
NOT_VALUES = re.compile(
    r"\b(?:SIR|WRIR|WRI|OFR|PP|HA|WR|PUB|Circular|M|R|P|D)[- ]?\d[\d-]*(?:-[A-Z])?\b"
    r"|\b(?:fig|figs|table|plate|p|PDF p|Sec|site|sites|well|wells|Well|Wells|No)\.?\s*\d+[A-Za-z]?"
    r"(?:(?:,\s*|\s+and\s+)\d+)*"
    r"|\b(?:19|20)\d\d\b|\bT\d+N\b|\bR\d+[EW]\b")


def value_numbers(text):
    """The numbers in a piece of text that are values, not names (see NOT_VALUES)."""
    return numbers_in(NOT_VALUES.sub(" ", text or ""))


def cited_numbers(row, ix):
    """
    Every value in the row's basis, and in the Published Values rows for the
    row's county from the sources it cites. (A regional Published Values row
    is an input the routes read on purpose; matching a number against every
    row of a large source such as WRI 82-27 would find coincidences.)
    """
    found = list(value_numbers(row.basis))
    cited = set(row.source_ids)
    for p in ix.published:
        ids = {part.strip() for part in (p.source_id or "").split(",")}
        if ids & cited and names_county(p.county_or_area, row.county):
            found += list(p.T_values) + list(p.S_values)
    return found


def stated_in(number, row, ix):
    """True when the number is written in the row's basis or a cited Published Values row."""
    return number is not None and any(close(n, number) for n in cited_numbers(row, ix))


def finish(ours, row, ix):
    """Every part the route did not work out is traced: as stated, or untraced."""
    for name in ("T", "S"):
        theirs = getattr(row, name)
        for part in PARTS:
            if getattr(ours, name)[part] is not None:
                continue
            number = getattr(theirs, part)
            route_why = ours.untraced_why.get(f"{name}.{part}")
            if number is None:
                getattr(ours, name)[part] = Value(None, FROM_RECORDS, "Not available in the workbook either.")
            elif route_why is None and stated_in(number, row, ix):
                getattr(ours, name)[part] = Value(number, AS_STATED, "Stated in the basis or a cited source.")
            else:
                why = route_why or (
                    "S is assumed in the basis, with no source." if name == "S" and "S is assumed" in row.basis
                    else "Not stated in the basis or in the Published Values rows of the sources it cites.")
                getattr(ours, name)[part] = Value(None, UNTRACED, why)
    return ours


def reproduce_row(row, ix, opts=RULES_AS_WRITTEN):
    return finish(route_for(row)(row, ix, opts), row, ix)


@contextmanager
def rules_from(module):
    """
    Run the reproduction with another implementation of rules A to I, such as rules_second.py, which was written
    separately. Every rule decision inside the block then comes from that module, so the two can be compared on all
    360 rows of the real pipeline (test_rules_agree.py), not only on hand-made cases.
    """
    global rules
    kept, rules = rules, module
    try:
        yield
    finally:
        rules = kept


def our_numbers(workbook, module=None):
    """
    Our low, central and high T and S and our rating for every Aquifer Values row, keyed by row key, made with
    rules.py or with the module given: {key: {"T": {...}, "S": {...}, "rating": n}}.
    """
    def numbers():
        ix = Index(workbook)
        out = {}
        for row in ix.rows:
            ours = reproduce_row(row, ix)
            out[row.key] = {"T": {part: ours.T[part].value for part in PARTS},
                            "S": {part: ours.S[part].value for part in PARTS}, "rating": ours.rating}
        return out
    if module is None:
        return numbers()
    with rules_from(module):
        return numbers()


# ---------------------------------------------------------------------------
# Comparing, and saying why a row differs
# ---------------------------------------------------------------------------

def compare_parts(ours, row):
    """{"T.low": "match" | "differ" | "untraced", ...} for every part."""
    result = {}
    for name in ("T", "S"):
        for part in PARTS:
            value, theirs = getattr(ours, name)[part], getattr(getattr(row, name), part)
            if value.how == UNTRACED:
                result[f"{name}.{part}"] = "untraced"
            else:
                result[f"{name}.{part}"] = "match" if close(value.value, theirs) else "differ"
    result["rating"] = "match" if ours.rating == row.rating else "differ"
    return result


def theirs_of(row, what):
    if what == "rating":
        return row.rating
    name, part = what.split(".")
    return getattr(getattr(row, name), part)


def ours_of(ours, what):
    if what == "rating":
        return ours.rating
    name, part = what.split(".")
    return getattr(ours, name)[part].value


def what_differs(ours, row, parts):
    """'T central 2,480 (ours 2,460); rating 1 (ours 2)'."""
    pieces = []
    for what, status in parts.items():
        if status == "differ":
            label = what.replace(".", " ")
            pieces.append(f"{label} {words(theirs_of(row, what))} (ours {words(ours_of(ours, what))})")
    return "; ".join(pieces)


# Variants tried, one at a time and then together, to find the workbook choice behind a difference.
VARIANTS = (
    Options(flags="workbook"),
    Options(repeats="arithmetic"),
    Options(repeats="median"),
    Options(cover_984=True),
    Options(flags="workbook", cover_984=True),
    Options(flags="workbook", repeats="arithmetic"),
    Options(flags="workbook", repeats="median"),
)


def best_variant(row, ix, parts):
    """
    The variant (one workbook choice, or two together) that brings the most of
    the differing T parts (and the rating) to the workbook's numbers, with the
    parts it fixes and its answer. None when no variant fixes a T part.
    """
    best = None
    for opts in VARIANTS:
        trial = reproduce_row(row, ix, opts)
        fixed = [w for w in parts if w.startswith("T.") and trial.T[w.split(".")[1]].value is not None
                 and close(trial.T[w.split(".")[1]].value, theirs_of(row, w))]
        if fixed and "rating" in parts and trial.rating == row.rating:
            fixed.append("rating")
        if fixed and (best is None or len(fixed) > len(best[1])):
            best = (opts, fixed, trial)
    return best


def describe_left_out(test):
    """A plain, county-level reason the workbook leaves a Pump Tests analysis out (never its notes as written)."""
    notes = (test.notes or "").lower()
    if "aquifer" in notes and ("not given" in notes or "does not say" in notes):
        return "its aquifer is not recorded"
    if "places the well" in notes or "probably in" in notes:
        return "the sheet places the well outside the county"
    if "psi" in notes:
        return "its airline may have been read in psi"
    if "nearest 5 ft" in notes or "5 ft steps" in notes:
        return f"it pumped {words(test.rate_gpm)} gpm with levels read only in 5 ft steps"
    if test.rate_gpm is not None and test.rate_gpm < rules.FLOOR_RATE_GPM:
        return f"it pumped {words(test.rate_gpm)} gpm"
    if "stays with the published" in notes:
        return "the county value stays with the published aquifer test"
    return "for a reason written only in the sheet's notes"


def describe_record(record):
    text = (record.used_text or "").lower()
    if "pump test used instead" in text:
        return ("the workbook replaces it with a pump test of the same well, which rule A4's name match does "
                "not pair with it")
    if "test rate" in text:
        return "the workbook corrects its test rate (" + record.used_text.split(":", 1)[1].strip() + ")"
    return "the workbook says: " + (record.used_text or "no reason given")


NUMBER_WORDS = {1: "one", 2: "two", 3: "three", 4: "four", 5: "five", 6: "six"}


def counted_phrase(n, thing):
    """'one Pump Tests analysis', 'three Pump Tests analyses'."""
    plural = {"Pump Tests analysis": "Pump Tests analyses", "public-well record": "public-well records"}
    return f"{NUMBER_WORDS.get(n, n)} {thing if n == 1 else plural[thing]}"


def flags_reason(row, ix):
    """What the workbook's own Used column changes against rules A1 to A4, in county-level words."""
    rules_ev = evidence(row, ix, RULES_AS_WRITTEN)
    book_ev = evidence(row, ix, Options(flags="workbook"))
    groups = defaultdict(int)       # (sentence pattern) -> how many
    for test in rules_ev.counted_tests:
        if test not in book_ev.counted_tests and test.T_values:
            groups[("ours", "Pump Tests analysis", test.source_id, describe_left_out(test))] += 1
    for test in book_ev.counted_tests:
        if test not in rules_ev.counted_tests and test.T_values:
            reason = (rules.a_counts(test, row.aquifer).reason.rstrip(".") if b1_fit_in_time(test) else
                      f"its straight-line fit starts at {words(fit_start_min(test))} minutes, before rule B1's "
                      f"{rules.FIT_START_MIN}")
            groups[("theirs", "Pump Tests analysis", test.source_id, reason)] += 1
    for record in rules_ev.counted_records:
        if record not in book_ev.counted_records:
            groups[("ours", "public-well record", None, describe_record(record))] += 1
    for record in book_ev.counted_records:
        if record not in rules_ev.counted_records:
            groups[("theirs", "public-well record", None, "rules A3 and A4 leave it out")] += 1
    sentences = []
    for (side, thing, source, reason), n in groups.items():
        where = f" (source {source})" if source else ""
        if side == "ours":
            sentences.append(f"the workbook leaves out {counted_phrase(n, thing)}{where} that rules A1 to A4 keep, "
                             f"because {reason}")
        else:
            sentences.append(f"the workbook uses {counted_phrase(n, thing)}{where} that the rules leave out "
                             f"({reason})")
    return sentences


def variant_reason(row, ix, opts):
    sentences = []
    if opts.flags == "workbook":
        sentences += flags_reason(row, ix)
    if opts.repeats == "arithmetic":
        sentences.append("the workbook averages the repeat analyses of a well by the arithmetic mean, where rule D "
                         "uses the geometric mean")
    if opts.repeats == "median":
        sentences.append("the workbook takes the middle of a well's repeat analyses, where rule D uses their "
                         "geometric mean")
    if opts.cover_984:
        sentences.append("the workbook's range also reaches 984 ft²/day (the lower Ozark median), where rule E "
                         "widens one or two wells only to the model range")
    text = "; ".join(sentences)
    return (text[0].upper() + text[1:] + ".") if text else ""


JUDGMENT_WORDS = ("stays", "kept", "set to", "borrowed", "covers", "low end", "high end", "high value",
                  "low value", "now the low", "treated here", "include well losses", "averaged first",
                  "lower of two", "reported under", "is assumed", "uncertain", "just downstream")


def basis_sentences(row, terms):
    """The row's basis, cleaned of private words, split into sentences."""
    return re.split(r"(?<=[.])\s+(?=[A-Z])", privacy.clean_text(row.basis, terms))


def judgment_sentences(row, terms):
    """Sentences in the basis where the workbook says what it decided."""
    return [s for s in basis_sentences(row, terms) if any(w in s.lower() for w in JUDGMENT_WORDS)]


def sentence_stating(number, row, terms):
    """The first basis sentence that writes this number, or None."""
    for sentence in basis_sentences(row, terms):
        if any(close(n, number) for n in value_numbers(sentence)):
            return sentence
    return None


def mean_reason(row, inputs, ours_central):
    """When the workbook's central T is the arithmetic mean or the median of the numbers rule D averaged."""
    if len(inputs) < 2:
        return None
    listed = ", ".join(words(v) for v in inputs[:-1]) + " and " + words(inputs[-1])
    if close(statistics.mean(inputs), row.T.central):
        return (f"The workbook takes the arithmetic mean of {listed} ({words(statistics.mean(inputs))}); rule D "
                f"takes their geometric mean ({words(ours_central)}).")
    if len(inputs) >= 3 and close(statistics.median(inputs), row.T.central):
        return (f"The workbook takes the median of {listed} ({words(statistics.median(inputs))}); rule D "
                f"takes their geometric mean ({words(ours_central)}).")
    return None


def leftover_reason(row, ours, parts, terms):
    """For parts nothing else explains: what the rules give, and what the basis says about the workbook's number."""
    pieces = []
    for what in parts:
        theirs = theirs_of(row, what)
        sentence = sentence_stating(theirs, row, terms) if what.startswith("T.") else None
        label = what.replace(".", " ")
        if sentence:
            pieces.append(f"The workbook's {label}, {words(theirs)}, comes from this basis sentence: \"{sentence}\" "
                          f"Rules D and E, run on the inputs the row names, give {words(ours_of(ours, what))}.")
        else:
            pieces.append(f"Rules D and E, run on the inputs the row names, give {label} "
                          f"{words(ours_of(ours, what))}; the workbook's {words(theirs)} is not stated in the basis.")
    quoted = [s for s in judgment_sentences(row, terms) if all(s not in p for p in pieces)]
    if quoted:
        pieces.append("The basis also says: \"" + " ".join(quoted) + "\"")
    steps = " ".join(s for s in ours.steps if s)
    if steps:
        pieces.append(f"(Ours: {steps})")
    return " ".join(pieces)


def why_row(row, ix, ours, parts, terms):
    """
    The reason a row differs, in plain sentences, T first, then the rating,
    then S. For each part: a reason written by hand or known to the route;
    else the workbook choice (variant) that gives the workbook's number; else
    an arithmetic mean or median in place of a geometric mean; else what the
    rules give and what the basis says.
    """
    left = [w for w in ("T.central", "T.low", "T.high", "rating", "S.central", "S.low", "S.high")
            if parts[w] == "differ"]
    hand = HAND_WHY.get(row.key, {}) if ix.workbook.sha256 == HAND_WHY_SHA256 else {}
    reasons = []

    def given(what):
        """Use the hand-written or route-known reason for one part, if there is one."""
        reason = hand.get(what) or ours.known.get(what)
        if reason:
            # "See T central." only marks the part as explained by another part's reason.
            if reason not in reasons and not re.fullmatch(r"See [^:]*\.", reason):
                reasons.append(reason)
            left.remove(what)

    for what in [w for w in left if w.startswith("T.")]:
        given(what)
    inputs, central = ours.mean_inputs, ours.T["central"].value
    found = best_variant(row, ix, left) if any(w.startswith("T.") for w in left) else None
    if found:
        opts, fixed, trial = found
        reason = variant_reason(row, ix, opts)
        if "rating" in fixed:
            reason = reason.rstrip(".") + f"; with that, rule C also gives the workbook's rating ({row.rating})."
        reasons.append(reason)
        left = [w for w in left if w not in fixed]
        inputs, central = trial.mean_inputs, trial.T["central"].value
    if "T.central" in left:
        reason = mean_reason(row, inputs, central)
        if reason:
            reasons.append(reason)
            left.remove("T.central")
    if "rating" in left:
        given("rating")
    if "rating" in left:
        reasons.append(ours.rating_why + f" The workbook rates {row.rating}.")
        left.remove("rating")
    for what in [w for w in left if w.startswith("S.")]:
        given(what)
    if left:
        reasons.append(leftover_reason(row, ours, left, terms))
    return " ".join(r for r in reasons if r)


# Reasons written by hand, after reading the row, for differences the steps
# above describe poorly: row key -> {part: reason}. Each was checked against the
# workbook named by HAND_WHY_SHA256 and is used only for that workbook, so a
# changed workbook never shows a stale reason (the automatic one is used
# instead). The tests check that every part listed here still differs.
HAND_WHY_SHA256 = "f1755cc1a970aaeef37d47e021550824229400bc78a45b7dfb02454172c1f721"
_S_CAP = ("The basis says the central S is the USGS model's county median ({model}). The workbook writes 0.015 "
          "instead, as it does in each of the three B2 rows where that median is above 0.015 (Carter 0.022, "
          "Oregon 0.019, Ripley 0.044); the basis does not state this cap.")
HAND_WHY = {
    "Greene|Bedrock": {"T.central": (
        "Rule D step 1 averages every published Greene County test by geometric mean: the 64-day Fulbright test "
        "(2,146 and 2,821) and the two short-term tests (3,974) give 2,887. The workbook keeps only the Fulbright "
        "test and takes the arithmetic mean of its two values (2,484, shown as 2,480); their geometric mean "
        "would be 2,460.")},
    "Carter|Bedrock": {"S.central": _S_CAP.format(model="0.022")},
    "Oregon|Bedrock": {"S.central": _S_CAP.format(model="0.019")},
    "Ripley|Bedrock": {"S.central": _S_CAP.format(model="0.044, above the karst high run of 0.02")},
    "St. Louis City|Bedrock": {"rating": (
        "Rule C rates 4 from the USGS model value for the county. The workbook rates 5, a placeholder; its basis "
        "notes: \"Mineralized water at depth limits use; confirm the target zone first.\"")},
    "Stoddard|Bedrock": {"T.high": (
        "Rule E widens the one well (1,014) to the model range, 626 to 1,760. The workbook's high, 4,300, is the "
        "yield-and-drawdown T of the county's Ozark public-well record, which the workbook and rule A4 both "
        "replace with the pump test of the same well.")},
    "Cole|Alluvial": {"T.central": (
        "The basis names two reach reports, HA-340 and HA-315, but states only HA-340's value (24,100), so rule D "
        "gives 24,100. The workbook's 30,100 is the arithmetic mean of 24,100 and HA-315's test of 36,100 (stated "
        "in other rows), which is also its high value.")},
    "Chariton|Tributary": {"T.low": (
        "Rule E takes the 10th and 90th percentiles of the six Chariton wells (3,626 to 6,159). The workbook uses "
        "their full spread (3,472 to 7,024) and lowers the low end to 380, half the Mussel Fork test of 760 (the "
        "rule H range), so it covers that stream too."),
        "T.high": "See T low: the workbook uses the full spread of the six wells, up to 7,024."},
    "Clark|Buried valley": {"T.low": (
        "Rule E widens the two Kahoka wells (6,014, the geometric mean of the first well's two analyses, and "
        "7,352) to the northwest Missouri drift range, 240 to 3,600. The workbook's range runs from the published "
        "test's lower bound (more than 4,411) to the larger analysis of the first well (8,200); the northwest "
        "Missouri range is not county-specific."),
        "T.high": "See T low: the workbook's high is one analysis of the first Kahoka well (8,200), not the well's average."},
    "Jackson|Buried valley": {"T.low": (
        "With no local well, rule E takes the regional range, the northwest Missouri drift tests (240 to 3,600). "
        "The workbook uses the published Lake City range itself (1,604 to 2,139)."),
        "T.high": "See T low."},
    "Jackson|Alluvial": {"T.central": (
        "Rule D step 1 averages the county's published studies by geometric mean (Kansas City 10,000 and 16,000, "
        "Sugar Creek 64,800, Atherton 1,900 and 20,100: 13,170), and rule E covers their lowest value, 1,900. The "
        "workbook takes the median of seven sites, the three Tri-County wells and the earlier Kansas City, Sugar "
        "Creek and Atherton studies; that median is the Sugar Creek study, 64,800. Its low end is the Kansas City "
        "value, 10,000."),
        "T.low": "See T central: the workbook's low is the Kansas City study value, 10,000; rule E covers Atherton's 1,900."},
    "Holt|Alluvial": {"T.central": (
        "Rule D step 1 averages both published Holt values, the Squaw Creek test (29,400) and the Forest City "
        "estimates (2,900 to 17,400), by geometric mean: 11,410. The workbook uses the Squaw Creek test alone.")},
    "St. Charles|Alluvial": {"T.central": (
        "Rule D step 1 averages every published St. Charles County test by geometric mean (36,000; 50,400 and "
        "60,200; 900 near Femme Osage Slough): 17,710. The workbook keeps HA-315's value for the 1967 well-field "
        "test, 36,100 (Published Values gives that test as 36,000).")},
    "Howard|Alluvial": {"T.central": (
        "Published Values lists the Glasgow study under \"Saline and Howard (Glasgow)\", so rule C counts it as a "
        "published test in Howard County (rating 1) and rule D step 1 averages its two values (32,000 and "
        "52,500: 40,990). The workbook counts the study for Saline only, rates Howard 3 and uses the Glasgow low "
        "value, 32,000, as the central value."),
        "T.low": "The workbook's low, 24,100, is the HA-340 reach value; rule E, from the Glasgow study alone, gives 32,000.",
        "rating": "See T central."},
    "Saline|Alluvial": {"T.central": (
        "Rule D step 1 averages the Glasgow study's two values (32,000 and 52,500) by geometric mean: 40,990. The "
        "workbook uses the low value, 32,000, as the central value and the HA-340 reach value, 24,100, as the low "
        "end."),
        "T.low": "See T central: the workbook's low is the HA-340 reach value, 24,100."},
    "Warren|Alluvial": {"T.central": (
        "Rule D step 1 averages the Hermann study's range (480 to 20,100) by geometric mean: 3,106. The workbook "
        "uses about the top of that range, 20,000, as the central value and the HA-315 test, 36,100, as the high "
        "end."),
        "T.high": "See T central: the workbook's high is the HA-315 test, 36,100."},
    "New Madrid|Alluvial": {"T.low": (
        "Rules A1 to A4 keep the county's one yield-and-drawdown estimate (8,158), so rule E covers it. The "
        "workbook leaves it out because the county value stays with the published aquifer tests; its low, "
        "48,000, is not stated in the basis.")},
    "New Madrid|Wilcox": {"T.central": (
        "Rules D and C use the county's two Wilcox public-well records (rule B2: 13,050 and 1,990): geometric "
        "mean 5,097, rating 3. The workbook does not use them for the central value or the rating; it keeps the "
        "USGS expected value (15,000), rates 5, and uses the lower record only as the low end."),
        "rating": "See T central."},
}


# ---------------------------------------------------------------------------
# The whole reproduction
# ---------------------------------------------------------------------------

def how_block(ours):
    return {name: {part: getattr(ours, name)[part].how for part in PARTS} for name in ("T", "S")}


def ours_block(ours):
    return {
        "T": {part: sig(ours.T[part].value) for part in PARTS},
        "S": {part: sig(ours.S[part].value, 3) for part in PARTS},
        "rating": ours.rating,
    }


def status_of(parts, name):
    """True (all agree), False (one differs) or None (none differs, one untraced)."""
    states = [s for w, s in parts.items() if w.startswith(name + ".")]
    if "differ" in states:
        return False
    if "untraced" in states:
        return None
    return True


def note_for(ours):
    """One plain sentence on how the row was checked."""
    hows = how_block(ours)
    T_how = sorted(set(hows["T"].values()))
    sentence = f"{ours.route}: T {', '.join(T_how)}"
    if ours.step:
        sentence += f" (rule D step {ours.step})"
    sentence += f"; S {', '.join(sorted(set(hows['S'].values())))}; rating by rule C."
    return sentence


def reproduce(workbook, terms):
    """Reproduce every row. Returns (per-row results in workbook order, reproduction summary)."""
    ix = Index(workbook)
    results, differ, untraced = [], [], []
    for row in ix.rows:
        ours = reproduce_row(row, ix)
        parts = compare_parts(ours, row)
        reproduced = {
            "T": status_of(parts, "T"),
            "S": status_of(parts, "S"),
            "rating": parts["rating"] == "match",
            "note": note_for(ours),
            "route": ours.route,
            "how": how_block(ours),
            "ours": ours_block(ours),
        }
        if "differ" in parts.values():
            reproduced["note"] += " Differs: see reproduction.differ."
            differ.append({"key": row.key, "what": what_differs(ours, row, parts),
                           "why": privacy.clean_text(why_row(row, ix, ours, parts, terms), terms)})
        elif "untraced" in parts.values():
            missing = [w.replace(".", " ") for w, s in parts.items() if s == "untraced"]
            whys = []
            for w, s in parts.items():
                if s == "untraced":
                    name, part = w.split(".")
                    why = getattr(ours, name)[part].why
                    if why not in whys:
                        whys.append(why)
            untraced.append({"key": row.key, "what": ", ".join(missing), "why": " ".join(whys)})
        results.append((row, reproduced))
    counts = {name: {how: sum(1 for _, r in results for part in PARTS if r["how"][name][part] == how)
                     for how in (FROM_RECORDS, AS_STATED, UNTRACED)} for name in ("T", "S")}
    by_part = {name: {label: sum(1 for _, r in results if r[name] is state)
                      for label, state in (("agree", True), ("differ", False), ("untraced", None))}
               for name in ("T", "S", "rating")}
    by_part["rating"].pop("untraced")
    summary = {
        "rows": len(results),
        "matched": len(results) - len(differ) - len(untraced),
        "differ": differ,
        "untraced": untraced,
        "tolerance": TOLERANCE,
        "rows_by_part": by_part,
        "values_checked": counts,
        "sheet_counts": sheet_counts(workbook),
    }
    return results, summary


def sheet_counts(workbook):
    """
    What the sheets say they hold against what they hold. The known one: Start
    Here says 634 pump-test analyses, the sheet holds 635. The extra row is the
    St. Clair County test (source P06), listed and not used, added last.
    """
    check = pump_test_count_check(workbook)
    found = []
    last = workbook.pump_tests[-1] if workbook.pump_tests else None
    for name, (stated, where) in sorted(check["stated"].items()):
        entry = {"what": f"Pump Tests analyses ({name})", "stated": stated, "stated_at": where,
                 "counted": check["counted"]}
        if stated == check["counted"]:
            entry["why"] = "Agrees."
        elif last is not None and stated == check["counted"] - 1 and last.used_in_workbook is False:
            only = sum(1 for t in workbook.pump_tests if t.source_id == last.source_id) == 1
            entry["why"] = (f"The sheet's last row, the {last.county} County test (source {last.source_id}"
                            f"{', its only row' if only else ''}), is listed and not used; the count at "
                            f"{where} was not raised when it was added. The values do not change: the row is "
                            "not used.")
        else:
            entry["why"] = "The count written on the sheet does not match the rows on the Pump Tests sheet."
        found.append(entry)
    return found


def build_values(workbook, made=None, terms=None):
    """The values file (dict) with "reproduced" on every row and "reproduction" filled."""
    terms = terms if terms is not None else privacy.load_terms(workbook)
    values = ingest.build_values(workbook, made=made, terms=terms)
    results, summary = reproduce(workbook, terms)
    values["made_by"] = MADE_BY
    for row_out, (row, reproduced) in zip(values["rows"], results):
        if row_out["key"] != row.key:
            raise WorkbookError(f"Row order changed at {row.key}.")
        row_out["reproduced"] = reproduced
    values["reproduction"] = {
        "rows": summary["rows"], "matched": summary["matched"], "differ": summary["differ"],
        "untraced": summary["untraced"], "tolerance": summary["tolerance"],
        "rows_by_part": summary["rows_by_part"], "values_checked": summary["values_checked"],
        "sheet_counts": summary["sheet_counts"],
    }
    return values


def reproduction_file(values):
    """reproduction.json: the comparison alone, with our numbers, for tools and reviewers."""
    rows = [{"key": r["key"], "workbook": {"T": r["T"], "S": r["S"], "rating": r["rating"]}, **r["reproduced"]}
            for r in values["rows"]]
    return {
        "values_version": values["values_version"],
        "made": values["made"],
        "made_by": MADE_BY,
        "source": {"file_name": values["source"]["file_name"], "sha256": values["source"]["sha256"]},
        "reproduction": values["reproduction"],
        "rows": rows,
    }


def cell_text(text):
    """Text for one table cell: a | inside it (as in a row key) is escaped so it stays one cell."""
    return (text or "").replace("|", "\\|").replace("\n", " ")


def reproduction_markdown(values):
    """reproduction.md: a plain table of every differing row, then the untraced values."""
    rep = values["reproduction"]
    checked, parts = rep["values_checked"], rep["rows_by_part"]
    lines = [
        "# Reproduction of the DNR county workbook",
        "",
        "Made by `pipeline/drawdown_values/build_values.py` from the DNR county workbook, reviewed by Missouri "
        f"Geological Survey staff ({values['reviewed']}). Workbook SHA-256 `{values['source']['sha256']}`; values "
        f"version `{values['values_version']}`. Do not edit by hand.",
        "",
        "Rules A to I were run on the workbook's own records for each of its "
        f"{rep['rows']} Aquifer Values rows, and our low, central and high T and S and evidence rating were compared "
        f"with the workbook's (columns F to K and O), within {rep['tolerance'] * 100:g} percent because the workbook "
        "rounds to three significant figures. The published values stay the workbook's; ours are the check.",
        "",
        f"- Matched: {rep['matched']} rows (every value agrees).",
        f"- Differ: {len(rep['differ'])} rows (listed below with the reason).",
        f"- Untraced: {len(rep['untraced'])} rows (nothing differs, but at least one value is written nowhere the "
        "rules can read; listed at the end).",
        f"- By part: T agrees in {parts['T']['agree']} rows, differs in {parts['T']['differ']}, untraced in "
        f"{parts['T']['untraced']}; S agrees in {parts['S']['agree']}, differs in {parts['S']['differ']}, untraced "
        f"in {parts['S']['untraced']}; the rating agrees in {parts['rating']['agree']} and differs in "
        f"{parts['rating']['differ']}.",
        f"- T values: {checked['T'][FROM_RECORDS]} worked out from records, {checked['T'][AS_STATED]} as stated "
        f"(borrowed values the basis states), {checked['T'][UNTRACED]} untraced. S values: "
        f"{checked['S'][FROM_RECORDS]} from records, {checked['S'][AS_STATED]} as stated, "
        f"{checked['S'][UNTRACED]} untraced.",
        "",
        "## Rows that differ",
        "",
        "| Row | What differs (workbook, then ours) | Why |",
        "|---|---|---|",
    ]
    for entry in rep["differ"]:
        lines.append(f"| {cell_text(entry['key'])} | {cell_text(entry['what'])} | {cell_text(entry['why'])} |")
    lines += ["", "## Sheet counts", "", "| What | Stated | Counted | Why |", "|---|---|---|---|"]
    for entry in rep["sheet_counts"]:
        lines.append(f"| {cell_text(entry['what'])} at {entry['stated_at']} | {entry['stated']} | {entry['counted']} "
                     f"| {cell_text(entry['why'])} |")
    lines += ["", "## Rows with untraced values", "", "| Row | Untraced | Why |", "|---|---|---|"]
    for entry in rep["untraced"]:
        lines.append(f"| {cell_text(entry['key'])} | {cell_text(entry['what'])} | {cell_text(entry['why'])} |")
    return "\n".join(lines) + "\n"


# ---------------------------------------------------------------------------
# Writing the files
# ---------------------------------------------------------------------------

def write_scanned(text, out_path, problems_of):
    """Write text to out_path in one step, only if problems_of(temporary path) is empty."""
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    handle, temporary = tempfile.mkstemp(prefix=f".{out_path.stem}.", suffix=out_path.suffix, dir=out_path.parent)
    try:
        with os.fdopen(handle, "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
        os.chmod(temporary, 0o644)
        problems = problems_of(temporary)
        if problems:
            return problems
        os.replace(temporary, out_path)
        return []
    finally:
        if os.path.exists(temporary):
            os.remove(temporary)


def markdown_problems(path, terms):
    text = Path(path).read_text(encoding="utf-8")
    return [f"{Path(path).name}: holds {kind}." for kind in privacy.problems_in_text(text, terms)]


def write_all(values, out_dir, terms):
    """Write the three files; returns the problems (empty when all were written)."""
    out_dir = Path(out_dir)
    problems = []
    problems += write_scanned(ingest.to_json(values), out_dir / VALUES_NAME,
                              lambda p: privacy.scan_values_file(p, terms))
    problems += write_scanned(ingest.to_json(reproduction_file(values)), out_dir / REPRODUCTION_JSON,
                              lambda p: privacy.scan_json(p, terms))
    problems += write_scanned(reproduction_markdown(values), out_dir / REPRODUCTION_MD,
                              lambda p: markdown_problems(p, terms))
    return problems


def main(argv=None):
    parser = argparse.ArgumentParser(
        prog="python -m pipeline.drawdown_values.build_values",
        description="Reproduce the DNR county workbook with rules A to I and write the values file.")
    parser.add_argument("--workbook", default=os.environ.get("MGS_WORKBOOK"),
                        help="path to the workbook (default: the MGS_WORKBOOK setting)")
    parser.add_argument("--out-dir", default=str(OUT_DIR), help="folder for the three files")
    parser.add_argument("--made", type=ingest._iso, default=None,
                        help="the 'made' date or time to record (default: the workbook's review date)")
    args = parser.parse_args(argv)
    if not args.workbook:
        parser.error("give --workbook PATH or set MGS_WORKBOOK")
    try:
        workbook = read_workbook(args.workbook)
        terms = privacy.load_terms(workbook)
        values = build_values(workbook, made=args.made, terms=terms)
    except WorkbookError as error:
        print(f"Stopped: {error}", file=sys.stderr)
        return 2
    problems = write_all(values, args.out_dir, terms)
    if problems:
        print("Stopped: the privacy scan found problems, so those files were not written:", file=sys.stderr)
        for problem in problems:
            print(f"  {problem}", file=sys.stderr)
        return 1
    rep = values["reproduction"]
    print(f"Wrote {VALUES_NAME}, {REPRODUCTION_JSON} and {REPRODUCTION_MD} to {args.out_dir}")
    print(f"  {rep['rows']} rows: {rep['matched']} matched, {len(rep['differ'])} differ, "
          f"{len(rep['untraced'])} untraced (tolerance {rep['tolerance'] * 100:g} percent)")
    for entry in rep["sheet_counts"]:
        if entry["stated"] != entry["counted"]:
            print(f"  {entry['what']}: {entry['stated']} stated at {entry['stated_at']}, {entry['counted']} counted")
    print(f"  workbook SHA-256 {values['source']['sha256']}; values_version {values['values_version']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
