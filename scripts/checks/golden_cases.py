"""
golden-cases: the recorded test cases of the drawdown method.

1. Vernon County and Rolla: site/drawdown/engine/tests/golden/cases.json names
   both cases, and tests/cases.test.js (which reruns them and compares with the
   recorded numbers) passes.
2. The 115-county sweep: the recorded report site/drawdown/tools/sweep_report.md
   covers all 115 counties and found 0 problems. If the report names the engine
   version it ran with, that must be today's ENGINE_VERSION (engine/version.js).
   The sweep takes minutes, so it is not rerun by default; with
   CHECK_RUN_SWEEP=1 it is rerun (node tools/sweep.mjs, which rewrites the report).
3. The published real pumping measurements: every case in
   site/drawdown/tools/hindcast_cases.json has its result recorded in
   site/drawdown/data/notes/hindcast.json (written by tools/hindcast.mjs,
   and shown on the public notes screen). The record must name today's
   ENGINE_VERSION and the values version of data/values/county_values.json,
   and, where Node.js is installed, every case is run again
   (scripts/checks/hindcast_rerun.mjs, which writes nothing, about a
   second) and its low, best and high and its county-method numbers must
   match the record. So a number-changing engine edit cannot leave the
   published record stale and still pass.
"""

import json
import math
import os
import re
import subprocess

import checklib

DRAWDOWN = "site/drawdown"
CASES = f"{DRAWDOWN}/engine/tests/golden/cases.json"
CASES_TEST = "tests/cases.test.js"
SWEEP_REPORT = f"{DRAWDOWN}/tools/sweep_report.md"
HINDCAST_CASES = f"{DRAWDOWN}/tools/hindcast_cases.json"
HINDCAST = f"{DRAWDOWN}/data/notes/hindcast.json"
VERSION_FILE = f"{DRAWDOWN}/engine/version.js"
VALUES_FILE = f"{DRAWDOWN}/data/values/county_values.json"
HINDCAST_TOOL = f"{DRAWDOWN}/tools/hindcast.mjs"
HINDCAST_RERUN = "scripts/checks/hindcast_rerun.mjs"   # in this repository's own scripts/checks/
# The numbers of each case that the rerun must give back: the statewide low, best and high (and the
# second run's best), and the county method's runs.
HINDCAST_NUMBERS = ("low", "best", "high", "second_best")
COUNTY_NUMBERS = ("worst", "central", "low", "high", "highest", "model")
COUNTIES = 115   # 114 counties and the City of St. Louis


def read_json(report, root, name):
    path = root / name
    if not path.is_file():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except ValueError as error:
        report.fail(f"{name} is not valid JSON ({error}).")
        return None


def words_in(value):
    """Every key and string in a JSON value, lowercased, for finding a case by its name."""
    if isinstance(value, dict):
        for key, item in value.items():
            yield str(key).lower()
            yield from words_in(item)
    elif isinstance(value, list):
        for item in value:
            yield from words_in(item)
    elif isinstance(value, str):
        yield value.lower()


def check_named_cases(report, root):
    data = read_json(report, root, CASES)
    if data is None:
        if not (root / CASES).is_file():
            report.fail(f"{CASES} is missing (the golden-cases task records the Vernon County and Rolla cases there).")
        return
    text = list(words_in(data))
    for case in ("vernon", "rolla"):
        if not any(case in word for word in text):
            report.fail(f"{CASES} has no {case.title()} case.")


def engine_version(root):
    text = checklib.read_text(root / VERSION_FILE) or ""
    match = re.search(r"ENGINE_VERSION\s*=\s*[\"'`]([^\"'`]+)[\"'`]", text)
    return match.group(1) if match else None


def check_sweep_report(report, root):
    text = checklib.read_text(root / SWEEP_REPORT)
    if text is None:
        report.fail(f"{SWEEP_REPORT} is missing (node tools/sweep.mjs in {DRAWDOWN} writes it).")
        return
    found = re.search(r"Problems found:\s*([\d,]+)", text)
    if not found:
        report.fail(f"{SWEEP_REPORT} does not say how many problems the sweep found.")
    elif int(found.group(1).replace(",", "")) != 0:
        report.fail(f"{SWEEP_REPORT}: the sweep found {found.group(1)} problems; it must find 0.")
    counties = re.search(r"all ([\d,]+) counties", text)
    if not counties or int(counties.group(1).replace(",", "")) != COUNTIES:
        report.fail(f"{SWEEP_REPORT} does not say it covered all {COUNTIES} counties.")
    # "Engine version: 2026.12.30-x" or "ENGINE_VERSION = ..."; a version has at least one digit.
    named = re.search(r"(?:ENGINE_VERSION|[Ee]ngine version)\s*[:=]?\s*[`\"']?([0-9A-Za-z][\w.\-]*?\d[\w.\-]*)", text)
    current = engine_version(root)
    named = named.group(1).rstrip(".-") if named else None   # a version at the end of a sentence keeps no full stop
    if named and current and named != current:
        report.fail(f"{SWEEP_REPORT} was made with engine {named}, but engine/version.js says {current}; "
                    f"rerun node tools/sweep.mjs in {DRAWDOWN}.")
    elif not named:
        report.note(f"{SWEEP_REPORT} does not name the engine version it ran with, so it cannot be told apart from a stale report.")


def values_version(report, root):
    data = read_json(report, root, VALUES_FILE)
    return data.get("values_version") if isinstance(data, dict) else None


def check_record_versions(report, root, recorded):
    """The published record must come from today's engine and values file, as the sweep report must."""
    for key, current, source in (("engine_version", engine_version(root), VERSION_FILE),
                                  ("values_version", values_version(report, root), VALUES_FILE)):
        named = recorded.get(key)
        if current is None:
            continue   # a made-up test repository without that file; the real one always has it
        if named is None:
            report.fail(f"{HINDCAST} does not name the {key.replace('_', ' ')} it ran with; "
                        f"rerun node tools/hindcast.mjs in {DRAWDOWN}.")
        elif named != current:
            report.fail(f"{HINDCAST} was made with {key.replace('_', ' ')} {named}, but {source} says {current}; "
                        f"rerun node tools/hindcast.mjs in {DRAWDOWN}.")


def printed_unit(value):
    """
    One unit in the last place hindcast.mjs prints (its short(): one significant digit under 0.01, two
    decimals under 10, one under 100, whole feet above). A rerun on another computer may land one unit
    away when the true value sits on a rounding edge; anything more is a real change.
    """
    size = abs(value)
    if size == 0:
        return 0.0
    if size < 0.01:
        return 10.0 ** math.floor(math.log10(size))   # 0.004 -> 0.001, 0.0004 -> 0.0001
    return 0.01 if size < 10 else 0.1 if size < 100 else 1.0


def same_number(a, b):
    if a is None or b is None:
        return a is None and b is None
    if not (number(a) and number(b)):
        return a == b
    return abs(a - b) <= max(printed_unit(a), printed_unit(b)) * 1.0001


def case_differences(rerun, row):
    """What a rerun gives that the record does not, in words, for one case."""
    out = []
    for key in HINDCAST_NUMBERS:
        if key in row or key in rerun:
            if not same_number(rerun.get(key), row.get(key)):
                out.append(f"{key} {row.get(key)} recorded, {rerun.get(key)} now")
    county_now, county_then = rerun.get("county") or {}, row.get("county") or {}
    keys = list(COUNTY_NUMBERS) + [f"karst.{k}" for k in ("low_S", "high_S")]
    for key in keys:
        if "." in key:
            group, part = key.split(".")
            now, then = (county_now.get(group) or {}).get(part), (county_then.get(group) or {}).get(part)
        else:
            now, then = county_now.get(key), county_then.get(key)
        if not same_number(now, then):
            out.append(f"county {key} {then} recorded, {now} now")
    if (county_now.get("row_key") or None) != (county_then.get("row_key") or None):
        out.append(f"county row {county_then.get('row_key')} recorded, {county_now.get('row_key')} now")
    return out


def rerun_real_cases(report, root, recorded):
    """Run every case again with the engine as it is now and compare with the record. Writes nothing."""
    helper = root / HINDCAST_RERUN
    if not helper.is_file():
        helper = checklib.REPO_TOP / HINDCAST_RERUN   # a made-up test repository uses this repository's helper
    if not (root / HINDCAST_TOOL).is_file():
        report.fail(f"{HINDCAST_TOOL} is missing (it writes {HINDCAST} and reruns its cases).")
        return False
    proc = subprocess.run(["node", str(helper), str(root / DRAWDOWN)], cwd=root, capture_output=True, text=True,
                          timeout=900)
    try:
        rerun = json.loads(proc.stdout.strip().splitlines()[-1]).get("cases", [])
    except (ValueError, IndexError, AttributeError):
        tail = (proc.stdout + proc.stderr).strip().splitlines()[-3:]
        report.fail("the real pumping measurements could not be run again: " + " | ".join(tail))
        return False
    rows = {r.get("case"): r for r in recorded.get("cases", []) if isinstance(r, dict)}
    changed = 0
    for now in rerun:
        row = rows.get(now.get("case"))
        if row is None:
            continue   # check_real_cases already names a case with no record
        differences = case_differences(now, row)
        if differences:
            changed += 1
            report.fail(f"{HINDCAST}: case {now.get('case')} no longer matches the engine ("
                        + "; ".join(differences[:4]) + (f"; {len(differences) - 4} more" if len(differences) > 4 else "")
                        + f"). Rerun node tools/hindcast.mjs in {DRAWDOWN} and review the change.")
    inside_now = sum(1 for r in rerun if r.get("inside") is True)
    if not changed and recorded.get("inside") is not None and recorded.get("inside") != inside_now:
        report.fail(f"{HINDCAST}: inside says {recorded.get('inside')}, but the rerun puts {inside_now} cases inside the range.")
    return not changed


def run_sweep(report, root):
    """CHECK_RUN_SWEEP=1: run the whole sweep again (several minutes)."""
    proc = subprocess.run(["node", "tools/sweep.mjs"], cwd=root / DRAWDOWN, capture_output=True, text=True, timeout=3600)
    found = re.search(r"cases\s+(\d+)\s+problems\s+(\d+)", proc.stdout)
    if proc.returncode != 0 or not found:
        tail = (proc.stdout + proc.stderr).strip().splitlines()[-3:]
        report.fail("node tools/sweep.mjs did not finish: " + " | ".join(tail))
    elif int(found.group(2)) != 0:
        report.fail(f"the sweep ran {found.group(1)} cases and found {found.group(2)} problems; it must find 0.")
    else:
        report.note(f"sweep rerun: {found.group(1)} cases, 0 problems (tools/sweep_report.md rewritten).")


def number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def check_real_cases(report, root):
    listed = read_json(report, root, HINDCAST_CASES)
    recorded = read_json(report, root, HINDCAST)
    if listed is None:
        if not (root / HINDCAST_CASES).is_file():
            report.fail(f"{HINDCAST_CASES} is missing (the published pumping measurements).")
        return 0
    if recorded is None:
        if not (root / HINDCAST).is_file():
            report.fail(f"{HINDCAST} is missing (node tools/hindcast.mjs in {DRAWDOWN} writes it).")
        return 0
    wanted = [c.get("case") for c in listed.get("cases", [])]
    rows = {r.get("case"): r for r in recorded.get("cases", []) if isinstance(r, dict)}
    for case in wanted:
        row = rows.get(case)
        if row is None:
            report.fail(f"{HINDCAST}: case {case} of {HINDCAST_CASES} has no recorded result.")
        elif not number(row.get("measured")):
            report.fail(f"{HINDCAST}: case {case} has no measured value.")
        elif not all(number(row.get(k)) for k in ("low", "best", "high")) and not row.get("note"):
            report.fail(f"{HINDCAST}: case {case} has no low, best and high result and no note saying why.")
    ran = sum(1 for r in rows.values() if number(r.get("best")))
    if recorded.get("cases_run") is not None and recorded.get("cases_run") != ran:
        report.fail(f"{HINDCAST}: cases_run says {recorded.get('cases_run')}, but {ran} cases have results.")
    check_record_versions(report, root, recorded)
    return len(wanted)


def main():
    args = checklib.options(__doc__.strip().splitlines()[0])
    report = checklib.Report("golden-cases")
    root = args.root
    check_named_cases(report, root)
    check_sweep_report(report, root)
    real = check_real_cases(report, root)
    recorded = read_json(report, root, HINDCAST) if real else None

    node = checklib.need_tool(report, "node", "the Vernon County and Rolla cases")
    ran_cases = reran_real = False
    if node and (root / CASES).is_file():
        engine = root / DRAWDOWN / "engine"
        if not (engine / CASES_TEST).is_file():
            report.fail(f"{DRAWDOWN}/engine/{CASES_TEST} is missing (it reruns the recorded cases).")
        else:
            code, counts, failed = checklib.run_node_tests(report, engine, [CASES_TEST])
            for name, error in failed:
                report.fail(f"{CASES_TEST}: {name}" + (f": {error}" if error else ""))
            if code == 0 and not counts.get("pass"):
                report.fail(f"{CASES_TEST} ran no tests.")
            ran_cases = True
        if recorded is not None:
            reran_real = rerun_real_cases(report, root, recorded)
        if os.environ.get("CHECK_RUN_SWEEP") == "1":
            run_sweep(report, root)
    checked = "Vernon County and Rolla cases, the 115-county sweep report and the real pumping measurements looked at."
    ok = (f"Vernon County and Rolla {'rerun and matched' if ran_cases else 'recorded'}; sweep: 0 problems in all "
          f"{COUNTIES} counties; {real} real pumping measurements {'rerun and matched' if reran_real else 'recorded'}.")
    skip = None
    if not node and not report.problems:
        skip = "Node.js (node) is not installed here, so the Vernon County and Rolla cases were not rerun (recorded files look right)."
    report.finish(checked, ok=ok, skip=skip)


if __name__ == "__main__":
    main()
