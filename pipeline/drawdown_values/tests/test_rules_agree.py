"""
The agreement test: rules.py and rules_second.py, written separately, must give the same answers.

MASTER_BRIEF item 3 and DEC-77 ask for a second implementation of rules A to I that must agree
with the first. This file runs both on:

  1. every case in fixtures/rules_cases.json (the hand-made cases of test_rules.py);
  2. every case in site/drawdown/engine/tests/fixtures/rules_shared.json, the F karst, G and I
     cases the browser's engine/rules.js is tested on, so Python and JavaScript agree too. When
     node is installed, rules.js itself is run on them as well;
  3. with MGS_WORKBOOK naming the DNR county workbook (reviewed by Missouri Geological Survey
     staff, December 30, 2026): every pump test, every public well record and every one of the
     360 Aquifer Values rows, both on a simplified route (county_chain) and through the real
     reproduction in build_values.py, run once with each implementation making every rule
     decision. These parts skip, saying so, when MGS_WORKBOOK is not set.

Any disagreement fails, naming the case and every answer (and, for workbook records, what the
workbook itself says, so a reader can tell which side is right). When a case fails, decide from
the workbook which implementation is wrong and fix that one; do not change a fixture or an
implementation just to make the two match.

Workbook records are named by sheet cell, county and well group, never by well or owner name.

Run from the top folder:
  python -m unittest pipeline.drawdown_values.tests.test_rules_agree -v
  MGS_WORKBOOK=/path/to/workbook.xlsx python -m unittest pipeline.drawdown_values.tests.test_rules_agree -v
"""

import collections
import dataclasses
import json
import math
import os
import re
import shutil
import subprocess
import unittest
from pathlib import Path

from pipeline.drawdown_values import rules as first
from pipeline.drawdown_values import rules_second as second
from pipeline.drawdown_values.records import Cell, PublicWellTest, PumpTest, Range3

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
CASES = json.loads((HERE / "fixtures" / "rules_cases.json").read_text(encoding="utf-8"))
SHARED_FILE = REPO / "site" / "drawdown" / "engine" / "tests" / "fixtures" / "rules_shared.json"
RULES_JS = REPO / "site" / "drawdown" / "engine" / "rules.js"

IMPLEMENTATIONS = (("rules.py", first), ("rules_second.py", second))

# Two numbers are the same answer when they agree to one part in a million. The workbook shows
# three significant figures, so this is far tighter than any number anyone reads.
SAME_REL = 1e-6

KARST_METHOD = "B2"   # Methods sheet: Theis run twice for the unconfined to semiconfined Ozark in karst
OZARK_FALLBACK_T = 984


# ---------------------------------------------------------------- comparing answers

def same(a, b):
    """Equal answers: numbers to SAME_REL, Range3 by its three values, lists, tuples and dicts item by item."""
    if isinstance(a, Range3) or isinstance(b, Range3):
        if not (isinstance(a, Range3) and isinstance(b, Range3)):
            return False
        return same((a.low, a.central, a.high), (b.low, b.central, b.high))
    numeric = (int, float)
    if isinstance(a, numeric) and isinstance(b, numeric) and not isinstance(a, bool) and not isinstance(b, bool):
        return math.isclose(a, b, rel_tol=SAME_REL, abs_tol=1e-12)
    if isinstance(a, (list, tuple)) and isinstance(b, (list, tuple)):
        return len(a) == len(b) and all(same(x, y) for x, y in zip(a, b))
    if isinstance(a, dict) and isinstance(b, dict):
        return a.keys() == b.keys() and all(same(a[k], b[k]) for k in a)
    return a == b


def shown(value):
    """An answer as text for a failure message."""
    if isinstance(value, Range3):
        return f"Range3(low={value.low!r}, central={value.central!r}, high={value.high!r})"
    return repr(value)


def ask(call):
    """Each implementation's answer to one question; an exception is an answer too, so it shows."""
    answers = {}
    for name, module in IMPLEMENTATIONS:
        try:
            answers[name] = call(module)
        except Exception as error:  # noqa: BLE001 - a crash in one implementation is a disagreement
            answers[name] = f"raised {type(error).__name__}: {error}"
    return answers


class AgreementCase(unittest.TestCase):
    """Collects every disagreement in a test and fails once, listing them all."""

    def setUp(self):
        self.found = []

    def check(self, label, answers, workbook=None):
        values = list(answers.values())
        if all(same(values[0], v) for v in values[1:]):
            return
        line = f"{label}: " + "; ".join(f"{name} gives {shown(v)}" for name, v in answers.items())
        if workbook is not None:
            line += f"; the workbook says {workbook}"
        self.found.append(line)

    def finish(self, what):
        if self.found:
            self.fail(f"{len(self.found)} disagreement(s) in {what}. Decide from the workbook which side is wrong:\n  "
                      + "\n  ".join(self.found))


# ---------------------------------------------------------------- 1. the hand-made fixture cases

# The same empty values test_rules.py gives the fields a fixture record leaves out, so every
# case means here what it means there.
PUMP_TEST_DEFAULTS = {
    "county": "Example", "well_group": "Example 01", "aquifer": None, "slot": "Bedrock",
    "rate_gpm": None, "minutes_pumped": None, "analysis_method": "Cooper-Jacob straight line",
    "T_values": [], "storage_reported": None, "storage_check": None, "used_in_workbook": None,
    "notes": "", "source_id": None,
}
PUBLIC_WELL_DEFAULTS = {
    "county": "Example", "water_system": "EXAMPLE PWS", "well": "Well #1", "aquifer": None,
    "depth_ft": None, "casing_ft": None, "static_level_ft": None, "yield_gpm": None,
    "drawdown_ft": None, "specific_capacity": None, "T_estimated": None, "used_in_workbook": None,
}


def fixture_record(kind, values, row=5):
    """A PumpTest or PublicWellTest from a fixture's values (fresh for each implementation)."""
    cls, defaults, sheet = {
        "PumpTest": (PumpTest, PUMP_TEST_DEFAULTS, "Pump Tests"),
        "PublicWellTest": (PublicWellTest, PUBLIC_WELL_DEFAULTS, "Public Well Tests"),
    }[kind]
    known = {f.name for f in dataclasses.fields(cls)}
    merged = {**defaults, **values}
    record = cls(cell=Cell(sheet, row, "A"), **{k: v for k, v in merged.items() if k in known})
    for key, value in merged.items():
        if key not in known:
            setattr(record, key, value)
    return record


def fixture_item(item, row=5):
    """A rule D item: a plain T number, or a record."""
    if isinstance(item, dict):
        return fixture_record(item["record"], item["values"], row)
    return item


class TestFixtureCases(AgreementCase):
    """Both implementations on every case in fixtures/rules_cases.json."""

    def test_A1(self):
        for c in CASES["A1"]:
            self.check(f"A1 {c['case']!r}", ask(lambda m: m.a1_flagged(fixture_record("PumpTest", c["test"])).value))
        self.finish("rule A1")

    def test_A2(self):
        for c in CASES["A2"]:
            self.check(f"A2 {c['case']!r}",
                       ask(lambda m: m.a2_no_measurable_drawdown(fixture_record("PumpTest", c["test"])).value))
        self.finish("rule A2")

    def test_A3(self):
        for c in CASES["A3"]:
            self.check(f"A3 {c['case']!r}", ask(lambda m: m.a3_below_floor(
                fixture_record(c["record"], c["values"]), c.get("aquifer")).value))
        self.finish("rule A3")

    def test_A4(self):
        fixture = CASES["A4"]

        def run(m):
            tests = [fixture_record("PumpTest", v, row) for row, v in enumerate(fixture["tests"], start=5)]
            records = [fixture_record("PublicWellTest", c["values"], row)
                       for row, c in enumerate(fixture["records"], start=5)]
            return [a.value for a in m.a4_test_beats_record(tests, records)]

        answers = ask(run)
        for index, c in enumerate(fixture["records"]):
            self.check(f"A4 {c['case']!r}", {name: (v[index] if isinstance(v, list) else v)
                                              for name, v in answers.items()})
        self.finish("rule A4")

    def test_B1(self):
        for c in CASES["B1"]:
            def run(m):
                answer = m.b1_cooper_jacob(c["readings"], c["rate_gpm"], c.get("end_min"))
                if answer.value is None:
                    return None
                return {"T": answer.value, "start_min": answer.detail["start_min"],
                        "readings": answer.detail["readings"]}
            self.check(f"B1 {c['case']!r}", ask(run))
        self.finish("rule B1")

    def test_B2(self):
        for c in CASES["B2"]:
            def run(m):
                answer = m.b2_theis_from_yield(c["rate_gpm"], c["drawdown_ft"], c["slot"], c["diameter_in"])
                return {"T": answer.value, "S": answer.detail.get("S") if answer.value is not None else None}
            self.check(f"B2 {c['case']!r}", ask(run))
        self.finish("rule B2")

    def test_B3(self):
        for c in CASES["B3"]:
            self.check(f"B3 {c['case']!r}", ask(lambda m: m.b3_late_line(c["T_values"]).value))
        self.finish("rule B3")

    def test_C(self):
        for c in CASES["C"]:
            self.check(f"C {c['case']!r}", ask(lambda m: (m.c_rating(c["evidence"]).value,
                                                         m.c_rating(c["evidence"]).reason)))
        self.finish("rule C")

    def test_D(self):
        for c in CASES["D"]:
            def run(m):
                kwargs = {
                    "pump_tests": [fixture_item(x, row) for row, x in enumerate(c.get("pump_tests", []), start=5)],
                    "yield_estimates": [fixture_item(x, row)
                                        for row, x in enumerate(c.get("yield_estimates", []), start=50)],
                    "published": c.get("published"), "model_median": c.get("model_median"),
                    "regional": c.get("regional"),
                }
                if "fallback_T" in c:
                    kwargs["fallback_T"] = c["fallback_T"]
                answer = m.d_central(**kwargs)
                return {"central": answer.value, "step": answer.detail.get("step") if answer.value is not None else None}
            self.check(f"D {c['case']!r}", ask(run))
        self.finish("rule D")

    def test_E(self):
        for c in CASES["E"]:
            self.check(f"E {c['case']!r}",
                       ask(lambda m: m.e_low_high(c["wells"], c.get("model_range"), c.get("also_cover", ())).value))
        self.finish("rule E")

    def test_F(self):
        for c in CASES["F"]["plausible"]:
            self.check(f"F plausible {c['case']!r}", ask(lambda m: m.f_plausible(c["S"]).value))
        for c in CASES["F"]["karst"]:
            self.check(f"F karst {c['case']!r}", ask(lambda m: m.f_karst_runs(c["S"]).value))
        for c in CASES["F"]["storage"]:
            def run(m):
                answer = m.f_storage(c["usgs"], c["reported"])
                return {"value": answer.value, "reported_checked": [list(x) for x in answer.detail["reported_checked"]]}
            self.check(f"F storage {c['case']!r}", ask(run))
        self.finish("rule F")

    def test_G(self):
        for c in CASES["G"]:
            def run(m):
                answer = m.g_disagreement(c["local_T"], c["model_T"])
                return {"flagged": answer.value, "ratio": answer.detail.get("ratio")}
            self.check(f"G {c['case']!r}", ask(run))
        self.finish("rule G")

    def test_H(self):
        for c in CASES["H"]:
            self.check(f"H {c['case']!r}", ask(lambda m: m.h_pooled_alluvium(c["specific_capacity"]).value))
        self.finish("rule H")

    def test_I(self):
        for c in CASES["I"]:
            def run(m):
                answer = m.i_site_test(c["rating"], c["affects"], c.get("withdrawal_gal_per_day"))
                return {"needed": answer.value, "reasons": answer.detail["reasons"]}
            self.check(f"I {c['case']!r}", ask(run))
        self.finish("rule I")


# ---------------------------------------------------------------- 2. the cases shared with rules.js

# Runs rules.js on every shared case and prints the raw answers as JSON, one per case, in order.
NODE_SCRIPT = r"""
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
const { karstStorageRuns, disagreement, siteTestNeeded } = await import(pathToFileURL(process.env.RULES_JS).href);
const shared = JSON.parse(readFileSync(process.env.SHARED_FILE, "utf8"));
const answers = shared.map(({ rule, input }) => {
  if (rule === "F_karst") {
    const runs = karstStorageRuns({ method: input.method, setting: input.setting, S: input.S });
    return runs && { low_S: runs.low_S.S, high_S: runs.high_S.S };
  }
  if (rule === "G") {
    const { flagged, ratio } = disagreement({ localT: input.local_T, modelT: input.model_T });
    return { flagged, ratio };
  }
  if (rule === "I") {
    const { needed, reasons } = siteTestNeeded({ rating: input.rating, affectedWells: input.high_case_affects_a_well });
    return { needed, reasons };
  }
  return { unknown_rule: rule };
});
process.stdout.write(JSON.stringify(answers));
"""


def js_answers():
    """rules.js's own answers to the shared cases, or (None, why) when node or rules.js is not here."""
    node = shutil.which("node")
    if node is None:
        return None, "node is not installed, so rules.js was not run (its expected answers in the fixture still count)"
    if not RULES_JS.is_file():
        return None, f"{RULES_JS} is missing"
    run = subprocess.run([node, "--input-type=module", "-e", NODE_SCRIPT], capture_output=True, text=True,
                         timeout=120, env={**os.environ, "RULES_JS": str(RULES_JS), "SHARED_FILE": str(SHARED_FILE)})
    if run.returncode != 0:
        raise AssertionError(f"rules.js could not be run on the shared cases:\n{run.stderr}")
    return json.loads(run.stdout), ""


def python_shared_answer(module, rule, data):
    """One implementation's answer to a shared case, in the fixture's shape."""
    if rule == "F_karst":
        # Karst rows are the Methods sheet's code B2; every other method runs storage once.
        if (data.get("method") or "").strip().upper() != KARST_METHOD:
            return None
        runs = module.f_karst_runs((data.get("S") or {}).get("high")).value
        return {"low_S": runs["low"], "high_S": runs["high"]}
    if rule == "G":
        answer = module.g_disagreement(data["local_T"], data["model_T"])
        ratio = answer.detail.get("ratio")
        return {"flagged": bool(answer.value), "ratio": None if ratio is None else max(ratio, 1 / ratio)}
    if rule == "I":
        answer = module.i_site_test(data["rating"], data["high_case_affects_a_well"])
        return reasons_shape(answer.value, answer.detail["reasons"])
    raise ValueError(f"unknown shared rule {rule}")


def reasons_shape(needed, reasons):
    return {"needed": needed, "by_rating": "rating 4 or 5" in reasons,
            "by_high_case": any(r.startswith("the high case affects ") for r in reasons)}


def js_shape(rule, raw):
    if rule == "I" and raw is not None:
        return reasons_shape(raw["needed"], raw["reasons"])
    return raw


class TestSharedCases(AgreementCase):
    """Both Python implementations, rules.js and the shared fixture's expected answers, on every shared case."""

    @classmethod
    def setUpClass(cls):
        cls.shared = json.loads(SHARED_FILE.read_text(encoding="utf-8"))
        cls.js, cls.js_note = js_answers()

    def answers_for(self, index, case):
        answers = {"the shared fixture": case["expected"]}
        if self.js is not None:
            answers["rules.js"] = js_shape(case["rule"], self.js[index])
        for name, module in IMPLEMENTATIONS:
            try:
                answers[name] = python_shared_answer(module, case["rule"], case["input"])
            except Exception as error:  # noqa: BLE001
                answers[name] = f"raised {type(error).__name__}: {error}"
        return answers

    def run_rule(self, rule):
        cases = [(i, c) for i, c in enumerate(self.shared) if c["rule"] == rule]
        self.assertTrue(cases, f"no shared {rule} cases")
        for index, case in cases:
            self.check(f"{rule} {case['name']!r}", self.answers_for(index, case))
        note = f" ({self.js_note})" if self.js_note else ""
        self.finish(f"the shared {rule} cases{note}")

    def test_F_karst(self):
        self.run_rule("F_karst")

    def test_G(self):
        self.run_rule("G")

    def test_I(self):
        self.run_rule("I")

    def test_every_shared_rule_is_covered(self):
        self.assertEqual({c["rule"] for c in self.shared}, {"F_karst", "G", "I"})
        self.assertGreaterEqual(len(self.shared), 35)


# ---------------------------------------------------------------- 3. the workbook

_WORKBOOK = {}


def workbook():
    """The workbook named by MGS_WORKBOOK, read once; skips, saying why, when it is not set."""
    path = os.environ.get("MGS_WORKBOOK")
    if not path:
        raise unittest.SkipTest("MGS_WORKBOOK is not set, so the workbook parts of the agreement test are skipped.")
    if path not in _WORKBOOK:
        from pipeline.drawdown_values.read_workbook import read_workbook
        _WORKBOOK[path] = read_workbook(path)
    return _WORKBOOK[path]


def where(record):
    group = getattr(record, "well_group", "")
    return f"{record.cell.ref()} ({record.county}{', ' + group if group else ''})"


def workbook_says(test):
    """What the workbook itself says about a pump test: its Used answer and its own 'Not used' reason."""
    used = {True: "used", False: "not used", None: "used: not stated"}[test.used_in_workbook]
    reason = re.search(r"Not used:[^.]*\.", test.notes or "")
    return used + (f" ({reason.group(0)[:140]})" if reason else "")


def is_yield_method(test):
    """A pump test worked from yield and drawdown (a yield estimate in rule D), not from a curve."""
    method = (test.analysis_method or "").casefold()
    return "yield and drawdown" in method or "specific capacity" in method


def record_slot(record, slots):
    """The Aquifer Values slot a public well record's aquifer belongs to in its county."""
    aquifer = (record.aquifer or "").casefold()
    for word, slot in (("mcnairy", "McNairy"), ("wilcox", "Wilcox"), ("st. francois aquifer", "St. Francois")):
        if word in aquifer and slot in slots:
            return slot
    if "alluvi" in aquifer:
        return "Alluvial"
    if "drift" in aquifer or "glacial" in aquifer:
        return "Upland drift"
    return "Bedrock"


def river_values(basis):
    """The specific capacities (gpm/ft) a river-pooled alluvium row names, for rule H."""
    return [float(x.replace(",", "")) for x in re.findall(r"specific capacity (\d[\d,]*(?:\.\d+)?)", basis)]


def county_chain(module, book):
    """
    One implementation's own path from the workbook's records to each row's county value, with
    the same evidence for both: the row's pump tests that A1 to A3 keep (curve tests as pump
    tests, yield-and-drawdown tests as yield estimates), the county's public records for the
    slot that A4 and A3 keep, and the USGS Ozark model for Ozark bedrock rows (with the 984
    fallback). Then D, E, C, G and I. Published values and map values are not read here, so
    this is an agreement check, not the 360-row reproduction (build_values.py does that).
    """
    replaced = {r.cell.row: a.value for r, a in
                zip(book.public_well_tests, module.a4_test_beats_record(book.pump_tests, book.public_well_tests))}
    slots = collections.defaultdict(set)
    for row in book.aquifer_rows:
        slots[row.county].add(row.slot)
    models = {m.county: m for m in book.model_counties}
    tests_by_row = collections.defaultdict(list)
    for test in book.pump_tests:
        tests_by_row[f"{test.county}|{test.slot}"].append(test)
    records_by_row = collections.defaultdict(list)
    for record in book.public_well_tests:
        records_by_row[f"{record.county}|{record_slot(record, slots[record.county])}"].append(record)

    def late(test):
        return module.b3_late_line(test.T_values).value

    def kept(test, aquifer):
        return (late(test) is not None and not module.a1_flagged(test).value
                and not module.a2_no_measurable_drawdown(test).value and not module.a3_below_floor(test, aquifer).value)

    def wells(items):
        grouped = collections.defaultdict(list)
        for index, item in enumerate(items):
            T = late(item) if isinstance(item, PumpTest) else item.T_estimated
            key = (item.county, item.well_group) if isinstance(item, PumpTest) else ("record", index)
            grouped[key].append(T)
        return [math.exp(sum(math.log(t) for t in ts) / len(ts)) for ts in grouped.values()]

    answers = {}
    for row in book.aquifer_rows:
        usable = [t for t in tests_by_row[row.key] if kept(t, row.aquifer)]
        curve = [t for t in usable if not is_yield_method(t)]
        yield_tests = [t for t in usable if is_yield_method(t)]
        records = [r for r in records_by_row[row.key] if r.T_estimated and not replaced[r.cell.row]
                   and not module.a3_below_floor(r, row.aquifer).value]
        model = models.get(row.county) if row.slot == "Bedrock" and "ozark" in row.aquifer.casefold() else None
        median = model.T.central if model else None
        central = module.d_central(pump_tests=curve, yield_estimates=yield_tests + records, model_median=median,
                                   fallback_T=OZARK_FALLBACK_T if model else None)
        local = wells(curve)
        if len(local) < 3:
            local += wells(yield_tests + records)
        model_range = (model.T.low, model.T.high) if model else None
        spread = module.e_low_high(local, model_range, [OZARK_FALLBACK_T] if model and not local else ())
        rating = module.c_rating({"published_test_in_county": False, "local_wells": len(local),
                                  "model_value": model is not None})
        disagreement = module.g_disagreement(central.value if local else None, median)
        answers[row.key] = {
            "central": central.value, "step": central.detail.get("step"), "low_high": spread.value,
            "rating": rating.value, "disagreement": bool(disagreement.value),
            "site_test": module.i_site_test(rating.value, False).value, "wells": len(local),
        }
    return answers


class TestWorkbook(AgreementCase):
    """Both implementations on every pump test, public well record and Aquifer Values row of the workbook."""

    @classmethod
    def setUpClass(cls):
        cls.book = workbook()
        cls.rows = {row.key: row for row in cls.book.aquifer_rows}

    def test_the_workbook_is_complete(self):
        self.assertEqual(len(self.book.aquifer_rows), 360)
        self.assertEqual(len(self.book.public_well_tests), 116)
        self.assertGreaterEqual(len(self.book.pump_tests), 634)

    def test_every_pump_test(self):
        for test in self.book.pump_tests:
            row = self.rows.get(f"{test.county}|{test.slot}")
            aquifer = row.aquifer if row else None
            label, says = where(test), workbook_says(test)
            self.check(f"A1 {label}", ask(lambda m: m.a1_flagged(test).value), says)
            self.check(f"A2 {label}", ask(lambda m: m.a2_no_measurable_drawdown(test).value), says)
            self.check(f"A3 {label}", ask(lambda m: m.a3_below_floor(test, aquifer).value), says)
            self.check(f"B3 {label}", ask(lambda m: m.b3_late_line(test.T_values).value))
            self.check(f"F plausible {label}", ask(lambda m: m.f_plausible(test.storage_reported).value),
                       f"storage check {test.storage_check!r}")
        self.finish(f"the {len(self.book.pump_tests)} pump tests")

    def test_every_public_well_record(self):
        for record in self.book.public_well_tests:
            row = self.rows.get(f"{record.county}|Bedrock")
            aquifer = row.aquifer if row else None
            label = where(record)
            self.check(f"A3 {label}", ask(lambda m: m.a3_below_floor(record, aquifer).value),
                       f"used: {record.used_text!r}")
            self.check(f"B2 {label}", ask(lambda m: m.b2_theis_from_yield(
                record.yield_gpm, record.drawdown_ft, record.aquifer, record.diameter_in).value),
                f"Estimated T {record.T_estimated}")
        answers = ask(lambda m: [a.value for a in m.a4_test_beats_record(self.book.pump_tests,
                                                                          self.book.public_well_tests)])
        for index, record in enumerate(self.book.public_well_tests):
            self.check(f"A4 {where(record)}", {name: (v[index] if isinstance(v, list) else v)
                                               for name, v in answers.items()}, f"used: {record.used_text!r}")
        self.finish(f"the {len(self.book.public_well_tests)} public well records")

    def test_every_aquifer_values_row(self):
        models = {m.county: m for m in self.book.model_counties}
        for row in self.book.aquifer_rows:
            label = row.key
            for part in ("low", "central", "high"):
                S = getattr(row.S, part)
                self.check(f"F plausible {label} S {part}", ask(lambda m: m.f_plausible(S).value))
            if row.method.strip().upper() == KARST_METHOD:
                self.check(f"F karst {label}", ask(lambda m: m.f_karst_runs(row.S.high).value), f"S high {row.S.high}")
            model = models.get(row.county)
            if model and row.slot == "Bedrock" and "ozark" in row.aquifer.casefold():
                self.check(f"G {label}", ask(lambda m: bool(m.g_disagreement(row.T.central, model.T.central).value)),
                           f"DISAGREEMENT {'written' if row.disagreement else 'not written'}")
            for sc in river_values(row.basis) if "converted at 267" in row.basis else []:
                self.check(f"H {label} specific capacity {sc}", ask(lambda m: m.h_pooled_alluvium(sc).value))
            for affects in (False, "a neighbor well"):
                self.check(f"I {label} affects={affects!r}",
                           ask(lambda m: (m.i_site_test(row.rating, affects).value,
                                          m.i_site_test(row.rating, affects).detail["reasons"])))
        self.finish("the 360 Aquifer Values rows")

    def test_every_county_value_from_the_records(self):
        chains = {name: county_chain(module, self.book) for name, module in IMPLEMENTATIONS}
        for row in self.book.aquifer_rows:
            says = (f"T {row.T.low}, {row.T.central}, {row.T.high}; rating {row.rating}"
                    f"{'; DISAGREEMENT' if row.disagreement else ''}")
            self.check(f"county value {row.key}", {name: chain[row.key] for name, chain in chains.items()}, says)
        self.finish("the county values worked from the records")

    def test_every_row_through_build_values(self):
        # county_chain above is a simplified route (no published tests, map or regional values, or rule H). This runs
        # the real 360-row reproduction (build_values.py) once with each implementation in charge of every rule
        # decision, and compares each row's low, central and high T and S and its rating.
        from pipeline.drawdown_values import build_values
        numbers = {name: build_values.our_numbers(self.book, module) for name, module in IMPLEMENTATIONS}
        self.assertIs(build_values.rules, first, "the reproduction goes back to rules.py after the run")
        for row in self.book.aquifer_rows:
            answers = {name: got[row.key] for name, got in numbers.items()}
            says = f"T {row.T.low}, {row.T.central}, {row.T.high}; S {row.S.low}, {row.S.central}, {row.S.high}; rating {row.rating}"
            self.check(f"build_values {row.key}", answers, says)
        self.finish("the 360 Aquifer Values rows through build_values.py")


if __name__ == "__main__":
    unittest.main()
