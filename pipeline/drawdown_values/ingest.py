"""
Write the versioned values file from the DNR county workbook.

    python -m pipeline.drawdown_values.ingest --workbook PATH [--out PATH] [--made DATE]

or set MGS_WORKBOOK instead of --workbook. The output is
site/drawdown/data/values/county_values.json (ARCHITECTURE.md section 5.3).

What it writes, and why:

- One row per county and aquifer slot (360), with the workbook's own low,
  central and high T, S and leakance, its evidence rating and its
  DISAGREEMENT flag, exactly as the Aquifer Values sheet gives them. The
  rules (rules.py) are not run here; task 015 runs them and fills in
  "reproduced" and "reproduction", which stay empty (null) until then.
- The USGS Ozark model v1.1 values for the row's county, where the model
  covers the row's aquifer (Ozark, Springfield Plateau or St. Francois).
- For each DISAGREEMENT row, the value the workbook compared its local tests
  with (disagreement_against), so the engine runs that value as the second
  run: the model median, or the map, regional or Bootheel value the basis
  names.
- The basis text and the aquifer name after privacy.clean_text, and the
  sources by ID with their report names from the References sheet (and the
  Data Sources sheet for D IDs).
- provenance: for every number, the workbook cell it came from.
- County-level data only. No pump-test or public-well row, no well owner,
  address, MGS WL number, internal file name or staff name is written. The file is
  scanned with privacy.scan_values_file before it replaces the old one.

The output is deterministic: rows in workbook order, keys in a fixed order,
two-space indents, and "made" from --made (default: the review date), so a
rerun on the same workbook produces no diff.
"""

import argparse
import json
import math
import os
import re
import sys
import tempfile
from datetime import datetime
from pathlib import Path

from pipeline.drawdown_values import privacy
from pipeline.drawdown_values.read_workbook import (
    AQUIFER_VALUES, DATA_SOURCES, OZARK_MODEL, REFERENCES, START_HERE, WorkbookError,
    rating_words, read_workbook,
)

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_OUT = REPO_ROOT / "site" / "drawdown" / "data" / "values" / "county_values.json"

VALUES_VERSION = "mgs-2026-12-30.2"
TITLE = "County aquifer values from the DNR county workbook, reviewed by Missouri Geological Survey staff"
MADE_BY = "pipeline/drawdown_values/ingest.py"

# The sheets the values file draws its numbers and names from.
SHEETS_USED = [START_HERE, AQUIFER_VALUES, OZARK_MODEL, REFERENCES, DATA_SOURCES]

# The rule settings the workbook states (ARCHITECTURE.md 5.1 and 5.3). The
# workbook governs, so check_rules() stops the ingest if Start Here no longer
# says them; a person must then confirm the new rule before this file changes.
RULES = {
    "A3_floor": {"drawdown_ft": 5, "rate_gpm": 50,
                 "aquifers": ["Ozark", "Cambrian-Ordovician", "St. Francois", "Wilcox"]},
    "B1_fit_start_min": 15,
    "D_fallback_T": 984,
    "G_ratio": 3,
    "H_T_per_specific_capacity": 267,
    "F_plausible": [0.00001, 0.3],
    "F_karst": {"low": 0.0002, "high_max": 0.02},
    "large_withdrawal": None,
}

# The words on Start Here behind each setting above (F comes from the Methods
# sheet and the rules guide; H from the Aquifer Values basis text).
START_HERE_SAYS = {
    "B1_fit_start_min": "Straight-line (Cooper-Jacob) fits calculated for this workbook start at 15 minutes",
    "A3_floor": "less than 5 ft of drawdown or less than 50 gpm are not used for Ozark, "
                "Cambrian-Ordovician, St. Francois or Wilcox values",
    "A3_floor_not_drift": "these floors do not apply to glacial drift or alluvial aquifers",
    "D_fallback_T": "984 ft²/day",
    "G_ratio": "differ by more than 3 times",
    "large_withdrawal": 'leave a "large" withdrawal undefined',
}
BASIS_SAYS = {"H_T_per_specific_capacity": "267 ft²/day per gpm/ft"}


def _squash(text):
    return " ".join(text.split())


def check_rules(workbook):
    """The settings in RULES whose words are no longer in the workbook (empty when all are)."""
    start_here = _squash(" ".join(workbook.start_here.values()))
    missing = [name for name, words in START_HERE_SAYS.items() if _squash(words) not in start_here]
    bases = _squash(" ".join(row.basis for row in workbook.aquifer_rows))
    missing += [name for name, words in BASIS_SAYS.items() if _squash(words) not in bases]
    return missing


# ---------------------------------------------------------------- one row

def _range(values):
    """Range3 -> {"low", "central", "high"}."""
    return {"low": values.low, "central": values.central, "high": values.high}


def _range_cells(prefix, values, provenance):
    for part in ("low", "central", "high"):
        if part in values.cells:
            provenance[f"{prefix}.{part}"] = values.cells[part].ref()


def model_values(row, model):
    """
    The USGS Ozark model v1.1 values for this row's county, where the model covers
    the row's aquifer. Returns (model dict, provenance entries).

    The Ozark Model by County sheet gives the Ozark Aquifer's T percentiles, S
    and confining-unit leakance, and the medians for the Springfield Plateau
    and St. Francois aquifers. Alluvium, glacial drift, the Bootheel sands and
    the shallow northern bedrock are outside the model, so those rows get nulls.
    """
    empty = {"layer": None, "T": {"p10": None, "median": None, "p90": None},
             "S_median": None, "leakance": None}
    if model is None:
        return empty, {}
    cells = model.cells
    provenance = {}
    if row.slot == "Springfield Plateau":
        layer = "Springfield Plateau Aquifer"
        T = {"p10": None, "median": model.springfield_T_median, "p90": None}
        if "springfield_T_median" in cells:
            provenance["model.T.median"] = cells["springfield_T_median"].ref()
        S, leakance = None, None
    elif row.slot == "St. Francois" or row.aquifer.startswith("St. Francois Aquifer"):
        layer = "St. Francois Aquifer"
        T = {"p10": None, "median": model.st_francois_T_median, "p90": None}
        S = model.st_francois_S_median
        L = model.st_francois_leakance_median
        leakance = {"p10": None, "median": L, "p90": None} if L is not None else None
        for key, name in (("model.T.median", "st_francois_T_median"), ("model.S_median", "st_francois_S_median"),
                          ("model.leakance.median", "st_francois_leakance_median")):
            if name in cells:
                provenance[key] = cells[name].ref()
    elif row.slot == "Bedrock" and row.aquifer.startswith("Ozark Aquifer"):
        layer = "Ozark Aquifer"
        T = {"p10": model.T.low, "median": model.T.central, "p90": model.T.high}
        for part, key in (("low", "p10"), ("central", "median"), ("high", "p90")):
            if part in model.T.cells:
                provenance[f"model.T.{key}"] = model.T.cells[part].ref()
        S = model.S_median
        if "S_median" in cells:
            provenance["model.S_median"] = cells["S_median"].ref()
        # Leakance is the confining unit's, so it applies only where the model has one above the aquifer.
        leakance = None
        if model.confined_share and any(v is not None for v in (model.leakance.low, model.leakance.central,
                                                                  model.leakance.high)):
            leakance = {"p10": model.leakance.low, "median": model.leakance.central, "p90": model.leakance.high}
            for part, key in (("low", "p10"), ("central", "median"), ("high", "p90")):
                if part in model.leakance.cells:
                    provenance[f"model.leakance.{key}"] = model.leakance.cells[part].ref()
    else:
        return empty, {}
    if T["median"] is None and T["p10"] is None and T["p90"] is None:
        return empty, {}
    return {"layer": layer, "T": T, "S_median": S, "leakance": leakance}, provenance


# The workbook's own DISAGREEMENT sentence on a row (rule G as it writes it), in every wording the workbook uses:
#   "DISAGREEMENT: the local tests are 0.27 times the model median; run both."
#   "DISAGREEMENT: local tests are 0.3 times the model median; run both."
#   "DISAGREEMENT: the local test is 5.4 times the map value of 960; run both."
#   "DISAGREEMENT: the test is 0.072 times the Bootheel average; run both."
DISAGREEMENT_SAYS = re.compile(
    r"DISAGREEMENT: (?:the )?(?:local )?tests? (?:is|are) ([\d.,]+) times the "
    r"(model median|regional value|map value|Bootheel average)(?: of ([\d,]+))?; run both\.")

# Where the basis states the value a "regional value", "map value" or "Bootheel average" stands for, tried in this
# order. Each gives one number, or two for a map reading (then their geometric mean, as the workbook averages a range).
AGAINST_SAYS = [
    ("the earlier map value", re.compile(r"earlier map value of ([\d,]+)")),
    ("the Bootheel average", re.compile(r"Bootheel average of ([\d,]+)")),
    ("the USGS median for the region", re.compile(r"([\d,]+), the USGS median")),
    ("the borrowed regional value", re.compile(r"[Rr]egional value borrowed from [^,]+, ([\d,]+)")),
    ("the geometric mean of the USGS transmissivity map reading",
     re.compile(r"transmissivity maps \([^)]*\): about ([\d,]+) to ([\d,]+)")),
]


def _number_of(text):
    return float(text.replace(",", ""))


def _stated_numbers(basis):
    return [_number_of(n) for n in re.findall(r"(?<![\d.])\d[\d,]*(?:\.\d+)?", basis)]


def disagreement_against(row, model, model_provenance):
    """
    For a row the workbook flags DISAGREEMENT, the T it compared the local tests with, so the engine can run that value
    as the second run (rule G, "run both"). Returns (dict or None, provenance entries).

    {"T", "what", "how", "ratio_stated", "checked", "cell"}: T is the comparison value; what names it as the workbook
    does; how says where it was found; ratio_stated is the workbook's "N times"; cell is where T was read. checked is
    True when T is the value the sentence states or the model's own cell, or, for a value found elsewhere in the basis,
    when N times T is a number the basis states (the local test or tests), within the rounding of N.
    T is null, and how says why, when the basis names no value this code can find. Rows without the flag get None.
    """
    if not row.disagreement:
        return None, {}
    basis_cell = row.cells["basis"].ref()
    said = DISAGREEMENT_SAYS.search(row.basis or "")
    if not said:
        return {"T": None, "what": None, "how": "The DISAGREEMENT sentence is not in a wording this code reads.",
                "ratio_stated": None, "checked": False, "cell": basis_cell}, {"disagreement_against": basis_cell}
    ratio, what, stated = _number_of(said.group(1)), said.group(2), said.group(3)
    T, how, cell = None, None, basis_cell
    if stated:
        T, how = _number_of(stated), f"the {what} the DISAGREEMENT sentence states"
    elif what == "model median":
        T, how = model["T"]["median"], "the USGS Ozark model's county median (Ozark Model by County)"
        cell = model_provenance.get("model.T.median", basis_cell)
    else:
        for name, pattern in AGAINST_SAYS:
            found = pattern.search(row.basis)
            if found:
                numbers = [_number_of(g) for g in found.groups()]
                T = numbers[0] if len(numbers) == 1 else float(f"{math.sqrt(numbers[0] * numbers[1]):.4g}")
                how = f"{name}, as the row's basis states it"
                break
    if T is None:
        return {"T": None, "what": f"the {what}", "how": "The basis names no value for the comparison.",
                "ratio_stated": ratio, "checked": False, "cell": basis_cell}, {"disagreement_against": basis_cell}
    # A value the sentence states, or the model's own cell, is the workbook's comparison by its own words. A value found
    # elsewhere in the basis is checked: N times it must be a number the basis states (the local test or tests). N is
    # written to two significant figures, so it can miss by up to half a unit in its second figure; 3 percent covers
    # every N the workbook writes (0.0092 to 17).
    checked = bool(stated) or what == "model median" or any(
        abs(ratio * T - n) <= 0.03 * n for n in _stated_numbers(row.basis) if n > 0)
    if float(T).is_integer():
        T = int(T)
    provenance = {"disagreement_against": basis_cell, "disagreement_against.T": cell}
    return {"T": T, "what": f"the {what}", "how": how, "ratio_stated": ratio, "checked": checked,
            "cell": cell}, provenance


def source_names(row, workbook, terms):
    """[{id, name}] for the row's Source IDs, and the cell each name came from."""
    sources, provenance = [], {}
    for source_id in row.source_ids:
        reference = workbook.references.get(source_id) or workbook.data_sources.get(source_id)
        if reference is None:
            raise WorkbookError(f"{row.cells['source_ids'].ref()}: source {source_id} is not on the "
                                f"References or Data Sources sheet.")
        sources.append({"id": source_id, "name": privacy.clean_text(reference.short_name, terms)})
        provenance[f"sources.{source_id}"] = reference.cell.ref()
    return sources, provenance


def build_row(row, workbook, models, terms):
    """One county and aquifer-slot row of the values file."""
    provenance = {}
    _range_cells("T", row.T, provenance)
    _range_cells("S", row.S, provenance)
    if row.leakance is not None:
        _range_cells("leakance", row.leakance, provenance)
    if row.rating is not None:
        provenance["rating"] = row.cells["rating"].ref()
    model, model_provenance = model_values(row, models.get(row.county))
    provenance.update(model_provenance)
    against, against_provenance = disagreement_against(row, model, model_provenance)
    provenance.update(against_provenance)
    sources, source_provenance = source_names(row, workbook, terms)
    for name in ("key", "county", "slot", "aquifer", "method"):
        provenance[name] = row.cells[name].ref()
    provenance["rating_words"] = row.cells["rating"].ref()
    provenance["disagreement"] = row.cells["basis"].ref()
    provenance["basis"] = row.cells["basis"].ref()
    provenance["sources"] = row.cells["source_ids"].ref()
    provenance.update(source_provenance)

    return {
        "key": row.key,
        "county": row.county,
        "slot": row.slot,
        "aquifer": privacy.clean_text(row.aquifer, terms),
        "method": row.method,
        "T": _range(row.T),
        "S": _range(row.S),
        "leakance": _range(row.leakance) if row.leakance is not None else None,
        "rating": row.rating,
        "rating_words": privacy.clean_text(rating_words(row.rating_text), terms),
        "disagreement": row.disagreement,
        "disagreement_against": against,
        "model": model,
        "basis": privacy.clean_text(row.basis, terms),
        "sources": sources,
        "provenance": provenance,
        "reproduced": None,   # filled by task 015 (build_values.py)
    }


# ---------------------------------------------------------------- the whole file

def build_values(workbook, made=None, values_version=VALUES_VERSION, terms=None):
    """The values file as a dict, from a records.Workbook."""
    missing = check_rules(workbook)
    if missing:
        raise WorkbookError(
            "The workbook no longer states these rule settings in the expected words: "
            + ", ".join(missing) + ". Confirm the rules, then update RULES in ingest.py and ARCHITECTURE.md 5.3.")
    terms = terms if terms is not None else privacy.load_terms(workbook)
    models = {}
    for county in workbook.model_counties:
        if county.county in models:
            raise WorkbookError(f"{county.cell.ref()}: {county.county} appears twice on {OZARK_MODEL}.")
        models[county.county] = county
    return {
        "values_version": values_version,
        "title": TITLE,
        "reviewed": workbook.reviewed,
        "made": made or workbook.reviewed,
        "made_by": MADE_BY,
        "source": {
            "file_name": privacy.clean_text(Path(workbook.path).name, terms),
            "sha256": workbook.sha256,
            "sheets": list(SHEETS_USED),
        },
        "rules": RULES,
        "rows": [build_row(row, workbook, models, terms) for row in workbook.aquifer_rows],
        "reproduction": None,   # filled by task 015 (build_values.py)
    }


def to_json(values):
    """The exact text written: two-space indents, keys in the order built, one newline at the end."""
    return json.dumps(values, indent=2, ensure_ascii=False, allow_nan=False) + "\n"


def write_values(values, out_path, terms=None):
    """
    Write the file only if the privacy scan passes. The text goes to a temporary
    file in the same folder first and replaces the old file in one step, so a
    failed run never leaves a half-written or unscanned file behind.
    Returns the list of problems (empty when written).
    """
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    handle, temporary = tempfile.mkstemp(prefix=".county_values.", suffix=".json", dir=out_path.parent)
    try:
        with os.fdopen(handle, "w", encoding="utf-8", newline="\n") as f:
            f.write(to_json(values))
        os.chmod(temporary, 0o644)   # a temporary file starts private to its owner; the site file is public
        problems = privacy.scan_values_file(temporary, terms)
        if problems:
            return problems
        os.replace(temporary, out_path)
        return []
    finally:
        if os.path.exists(temporary):
            os.remove(temporary)


def _iso(text):
    """--made must be an ISO date or time, such as 2026-12-30 or 2026-12-30T22:00:00Z."""
    try:
        datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        raise argparse.ArgumentTypeError(f"{text!r} is not an ISO date or time")
    return text


def main(argv=None):
    parser = argparse.ArgumentParser(
        prog="python -m pipeline.drawdown_values.ingest",
        description="Write site/drawdown/data/values/county_values.json from the DNR county workbook.")
    parser.add_argument("--workbook", default=os.environ.get("MGS_WORKBOOK"),
                        help="path to the workbook (default: the MGS_WORKBOOK setting)")
    parser.add_argument("--out", default=str(DEFAULT_OUT), help="where to write the values file")
    parser.add_argument("--made", type=_iso, default=None,
                        help="the 'made' date or time to record (default: the workbook's review date)")
    parser.add_argument("--values-version", default=VALUES_VERSION, help="default: " + VALUES_VERSION)
    args = parser.parse_args(argv)
    if not args.workbook:
        parser.error("give --workbook PATH or set MGS_WORKBOOK")

    try:
        workbook = read_workbook(args.workbook)
        terms = privacy.load_terms(workbook)
        values = build_values(workbook, made=args.made, values_version=args.values_version, terms=terms)
    except WorkbookError as error:
        print(f"Stopped: {error}", file=sys.stderr)
        return 2
    problems = write_values(values, args.out, terms)
    if problems:
        print("Stopped: the privacy scan found problems, so nothing was written:", file=sys.stderr)
        for problem in problems:
            print(f"  {problem}", file=sys.stderr)
        return 1

    rows = values["rows"]
    ratings = {r: sum(1 for row in rows if row["rating"] == r) for r in range(1, 6)}
    print(f"Wrote {args.out}")
    print(f"  {len(rows)} rows; ratings {ratings}; "
          f"{sum(1 for row in rows if row['disagreement'])} with DISAGREEMENT; "
          f"{sum(1 for row in rows if row['model']['layer'])} with Ozark model values")
    print(f"  workbook SHA-256 {workbook.sha256}; values_version {values['values_version']}; made {values['made']}")
    print(f"  privacy lists used: {'; '.join(terms.sources)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
