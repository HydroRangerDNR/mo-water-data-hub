"""
Read the DNR county workbook into the records in records.py.

    from pipeline.drawdown_values.read_workbook import read_workbook
    workbook = read_workbook("/path/to/workbook.xlsx")

Why it works the way it does:

- Columns are found by their header words in row 4, never by position, so a
  column added or moved in the spreadsheet cannot shift a number into the
  wrong field. A missing header stops the read with a message that names the
  sheet and the header.
- openpyxl is opened with data_only=True, so a formula cell gives the value
  Excel saved with it (for example the specific capacity on Public Well Tests).
- Every number keeps the cell it came from (records.Cell), so the values file
  can say where each number came from.
- Text that holds several numbers keeps them all, in the order written. A T
  cell such as "328, 2,451, 513" (three straight lines on one test) becomes
  T_values [328, 2451, 513]; rule B3 picks the late-time line.

The workbook is never committed and nothing here writes a file. The records
may hold well names, WL numbers and owner names while the pipeline runs;
privacy.py makes sure none of them reach the values file.
"""

import hashlib
import re
import warnings
from datetime import date, datetime
from pathlib import Path

from pipeline.drawdown_values.records import (
    AquiferRow, Cell, ModelCounty, PublicWellTest, PublishedValue, PumpTest,
    Range3, Reference, Workbook,
)

HEADER_ROW = 4          # every table in the workbook has its headers in row 4
FIRST_DATA_ROW = 5

START_HERE = "Start Here"
AQUIFER_VALUES = "Aquifer Values"
PUMP_TESTS = "Pump Tests"
PUBLIC_WELL_TESTS = "Public Well Tests"
PUBLISHED_VALUES = "Published Values"
OZARK_MODEL = "Ozark Model by County"
REFERENCES = "References"
DATA_SOURCES = "Data Sources"

# The headers each sheet must have, as field name -> header words in row 4.
AQUIFER_HEADERS = {
    "key": "Lookup key",
    "county": "County",
    "slot": "Aquifer slot",
    "aquifer": "Aquifer",
    "method": "Method",
    "T_low": "T low",
    "T_central": "T central",
    "T_high": "T high",
    "S_low": "S low",
    "S_central": "S central",
    "S_high": "S high",
    "L_low": "Leakance low (1/day)",
    "L_central": "Leakance central (1/day)",
    "L_high": "Leakance high (1/day)",
    "rating": "Evidence rating",
    "basis": "Where the values come from",
    "source_ids": "Source IDs",
}

PUMP_TEST_HEADERS = {
    "county": "County",
    "well": "Well",
    "well_group": "Well group",
    "water_system_id": "Water system ID",
    "wl_number": "MGS WL number",
    "test_date": "Test date",
    "rate": "Pumping rate (gpm)",
    "minutes": "Minutes pumped",
    "analysis_method": "Analysis method",
    "T": "T (ft²/day)",
    "storage": "Storage, as reported",
    "storage_check": "Storage check",
    "aquifer": "Aquifer",
    "well_depth": "Well depth (ft)",
    "slot": "Aquifer slot",
    "used": "Used for county value?",
    "notes": "Notes",
    "source_id": "Source ID",
    "location": "Location in source",
}

PUBLIC_WELL_HEADERS = {
    "county": "County",
    "water_system": "Water system",
    "well": "Well",
    "aquifer": "Aquifer",
    "depth": "Depth (ft)",
    "casing": "Casing depth (ft)",
    "diameter": "Diameter used (in)",
    "static": "Static level (ft)",
    "yield": "Yield (gpm)",
    "drawdown": "Drawdown (ft)",
    "specific_capacity": "Specific capacity (gpm/ft)",
    "T": "Estimated T (ft²/day)",
    "used": "Used for county value?",
}

PUBLISHED_HEADERS = {
    "aquifer": "Aquifer",
    "area": "County or area",
    "basis": "Test or basis",
    "T": "T (ft²/day)",
    "S": "S or Sy",
    "K": "K (ft/day)",
    "kind": "Type",
    "source_id": "Source ID",
    "location": "Location in source and notes",
}

MODEL_HEADERS = {
    "county": "County",
    "ozark_share": "Share of county with Ozark Aquifer",
    "T_p10": "Ozark T 10th pct",
    "T_median": "Ozark T median",
    "T_p90": "Ozark T 90th pct",
    "thickness": "Ozark thickness median (ft)",
    "S_median": "Ozark S median (specific storage x thickness)",
    "confined_share": "Share with confining unit above",
    "L_p10": "Confining-unit leakance 10th pct (1/day)",
    "L_median": "Leakance median (1/day)",
    "L_p90": "Leakance 90th pct (1/day)",
    "springfield_T": "Springfield Plateau T median",
    "st_francois_T": "St. Francois T median",
    "st_francois_S": "St. Francois S median",
    "st_francois_L": "St. Francois confining-unit leakance median (1/day)",
}

REFERENCE_HEADERS = {
    "id": "ID",
    "short_name": "Short name",
    "full_reference": "Full reference",
    "read": "Read for this workbook?",
    "used_for": "Used for",
    "link": "Link",
}

DATA_SOURCE_HEADERS = {
    "id": "ID",
    "source": "Source",
    "holder": "Holder and layer",
    "provides": "What it provides",
    "link": "Link",
}

# One number as people write it in this workbook: 2,451 or 0.0001 or 5.9e-07
# or 4*10^-25 (scientific notation typed as text). No leading sign, because a
# dash between two numbers ("360-310") means "from 360 to 310", not minus.
NUMBER = re.compile(
    r"(?<![\w.])"
    r"(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|\.\d+)"   # 2,451 / 1,298.2 / 0.0001 / .5
    r"(?:\s*(?:\*|x|×)\s*10\s*\^\s*([+-]?\d+)"            # 4*10^-25
    r"|[eE]([+-]?\d+))?"                                    # 5.9e-07
)

MONTHS = {name: number for number, name in enumerate(
    ["January", "February", "March", "April", "May", "June", "July", "August",
     "September", "October", "November", "December"], start=1)}


class WorkbookError(ValueError):
    """The workbook is not in the shape this reader expects. The message says where."""


# ---------------------------------------------------------------- small helpers

def _normal(text):
    """Header words compared without case or extra spaces."""
    return " ".join(str(text).split()).casefold()


def _column_letter(index):
    """1 -> A, 27 -> AA (the same as openpyxl's get_column_letter)."""
    letters = ""
    while index:
        index, remainder = divmod(index - 1, 26)
        letters = chr(65 + remainder) + letters
    return letters


def find_columns(header_values, wanted, sheet):
    """
    Match header words to column numbers.

    header_values is row 4 as a list; wanted is field name -> header words.
    Returns field name -> 1-based column number. Stops with a clear error when
    a header is missing or appears twice, because guessing would put a number
    in the wrong field.
    """
    positions = {}
    for index, value in enumerate(header_values, start=1):
        if value is None or str(value).strip() == "":
            continue
        positions.setdefault(_normal(value), []).append(index)
    columns = {}
    for name, header in wanted.items():
        found = positions.get(_normal(header), [])
        if not found:
            seen = ", ".join(repr(str(v).strip()) for v in header_values if v not in (None, ""))
            raise WorkbookError(
                f"Sheet '{sheet}' has no column headed '{header}' in row {HEADER_ROW}. "
                f"Headers found: {seen}")
        if len(found) > 1:
            raise WorkbookError(
                f"Sheet '{sheet}' has more than one column headed '{header}' in row {HEADER_ROW}.")
        columns[name] = found[0]
    return columns


def numbers_in(text):
    """Every number in a piece of text, in the order written."""
    if text is None:
        return []
    if isinstance(text, bool):
        return []
    if isinstance(text, (int, float)):
        return [text]
    found = []
    for match in NUMBER.finditer(str(text)):
        digits, power_ten, power_e = match.groups()
        value = float(digits.replace(",", ""))
        power = power_ten or power_e
        if power is not None:
            value = float(f"{digits.replace(',', '')}e{int(power)}")
        elif value.is_integer() and "." not in digits:
            value = int(value)
        found.append(value)
    return found


def first_number(value):
    """The first number in a cell, or None. For cells such as '600 or more' or '360-310'."""
    found = numbers_in(value)
    return found[0] if found else None


def one_number(value, cell):
    """
    A cell that must hold one number (or nothing).

    Numbers stay as the workbook stored them (27 stays 27, 0.0001 stays
    0.0001), so the values file repeats the workbook's own values exactly.
    """
    if value is None or (isinstance(value, str) and value.strip() == ""):
        return None
    if isinstance(value, bool):
        raise WorkbookError(f"{cell.ref()} should hold a number, not {value!r}.")
    if isinstance(value, (int, float)):
        return value
    found = numbers_in(value)
    leftover = NUMBER.sub("", str(value)).strip()
    if len(found) == 1 and leftover == "":
        return found[0]
    raise WorkbookError(f"{cell.ref()} should hold one number, but holds {value!r}.")


def text_of(value):
    """Cell text with outer spaces removed; None for an empty cell."""
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    text = str(value).strip()
    return text or None


def yes_no(value, cell):
    """'Yes' -> True, 'No' or 'No: pump test used instead' -> False, empty -> None."""
    text = text_of(value)
    if text is None:
        return None
    lowered = text.casefold()
    if lowered.startswith("yes"):
        return True
    if lowered.startswith("no"):
        return False
    raise WorkbookError(f"{cell.ref()} should start with Yes or No, but holds {text!r}.")


def split_ids(value):
    """'R08, R09, R17' -> ['R08', 'R09', 'R17']."""
    text = text_of(value) or ""
    return [part.strip() for part in re.split(r"[,;]", text) if part.strip()]


def file_sha256(path):
    digest = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


# ---------------------------------------------------------------- reading a table

class Table:
    """The data rows of one sheet, with columns found by header."""

    def __init__(self, book, sheet, wanted):
        if sheet not in book.sheetnames:
            raise WorkbookError(f"The workbook has no sheet named '{sheet}'. Sheets: {book.sheetnames}")
        self.sheet = sheet
        rows = list(book[sheet].iter_rows(values_only=True))
        if len(rows) < HEADER_ROW:
            raise WorkbookError(f"Sheet '{sheet}' has no header row {HEADER_ROW}.")
        self.columns = find_columns(list(rows[HEADER_ROW - 1]), wanted, sheet)
        self.rows = []
        for row_number, values in enumerate(rows[FIRST_DATA_ROW - 1:], start=FIRST_DATA_ROW):
            picked = {name: (values[col - 1] if col - 1 < len(values) else None)
                      for name, col in self.columns.items()}
            # A row with nothing in any wanted column is a spacer, not a record.
            if all(v is None or (isinstance(v, str) and not v.strip()) for v in picked.values()):
                continue
            self.rows.append((row_number, picked))

    def cell(self, row_number, name):
        return Cell(self.sheet, row_number, _column_letter(self.columns[name]))


def _numbers(table, row_number, values, names):
    """Read several one-number cells; return (values by name, cells by name for the non-empty ones)."""
    got, cells = {}, {}
    for name in names:
        cell = table.cell(row_number, name)
        got[name] = one_number(values[name], cell)
        if got[name] is not None:
            cells[name] = cell
    return got, cells


def _range3(table, row_number, values, low, central, high):
    got, cells = _numbers(table, row_number, values, [low, central, high])
    return Range3(
        low=got[low], central=got[central], high=got[high],
        cells={part: cells[name] for part, name in (("low", low), ("central", central), ("high", high))
               if name in cells},
    )


# ---------------------------------------------------------------- the sheets

def read_aquifer_values(book):
    table = Table(book, AQUIFER_VALUES, AQUIFER_HEADERS)
    rows, seen = [], set()
    for row_number, v in table.rows:
        first = Cell(table.sheet, row_number, "A")
        county, slot = text_of(v["county"]), text_of(v["slot"])
        key = text_of(v["key"])
        if not county or not slot or not key:
            raise WorkbookError(f"{first.ref()}: a row needs a lookup key, county and aquifer slot.")
        if key != f"{county}|{slot}":
            raise WorkbookError(f"{first.ref()}: lookup key {key!r} does not match {county}|{slot}.")
        if key in seen:
            raise WorkbookError(f"{first.ref()}: lookup key {key!r} appears twice.")
        seen.add(key)

        rating_cell = table.cell(row_number, "rating")
        rating_text = text_of(v["rating"]) or ""
        rating = parse_rating(rating_text, rating_cell)
        leakance = _range3(table, row_number, v, "L_low", "L_central", "L_high")
        if leakance.low is None and leakance.central is None and leakance.high is None:
            leakance = None
        basis = text_of(v["basis"]) or ""
        rows.append(AquiferRow(
            key=key,
            county=county,
            slot=slot,
            aquifer=text_of(v["aquifer"]) or "",
            method=text_of(v["method"]) or "",
            T=_range3(table, row_number, v, "T_low", "T_central", "T_high"),
            S=_range3(table, row_number, v, "S_low", "S_central", "S_high"),
            leakance=leakance,
            rating=rating,
            rating_text=rating_text,
            basis=basis,
            source_ids=split_ids(v["source_ids"]),
            # The workbook writes the flag in capitals inside the basis text (rule G).
            disagreement="DISAGREEMENT" in basis,
            cell=first,
            cells={name: table.cell(row_number, name)
                   for name in ("key", "county", "slot", "aquifer", "method", "rating", "basis", "source_ids")},
        ))
    return rows


def parse_rating(text, cell):
    """'5 Regional or analog value' -> 5. Empty -> None. Anything else is an error."""
    if not text:
        return None
    match = re.match(r"^\s*([1-5])\b", text)
    if not match:
        raise WorkbookError(f"{cell.ref()}: evidence rating {text!r} does not start with 1 to 5.")
    return int(match.group(1))


def rating_words(text):
    """'5 Regional or analog value' -> 'Regional or analog value'."""
    return re.sub(r"^\s*[1-5]\s*", "", text or "").strip()


def read_pump_tests(book):
    table = Table(book, PUMP_TESTS, PUMP_TEST_HEADERS)
    tests = []
    for row_number, v in table.rows:
        first = Cell(table.sheet, row_number, "A")
        cells = {}

        def keep(field_name, column_name, value):
            if value is not None:
                cells[field_name] = table.cell(row_number, column_name)
            return value

        T_values = numbers_in(v["T"])
        if T_values:
            cells["T_values"] = table.cell(row_number, "T")
        depth = keep("well_depth_ft", "well_depth", one_number(v["well_depth"], table.cell(row_number, "well_depth")))
        tests.append(PumpTest(
            county=text_of(v["county"]) or "",
            well_group=text_of(v["well_group"]) or "",
            aquifer=text_of(v["aquifer"]),
            slot=text_of(v["slot"]),
            rate_gpm=keep("rate_gpm", "rate", first_number(v["rate"])),
            minutes_pumped=keep("minutes_pumped", "minutes", first_number(v["minutes"])),
            analysis_method=text_of(v["analysis_method"]),
            T_values=T_values,
            storage_reported=keep("storage_reported", "storage", first_number(v["storage"])),
            storage_check=text_of(v["storage_check"]),
            used_in_workbook=yes_no(v["used"], table.cell(row_number, "used")),
            notes=text_of(v["notes"]) or "",
            source_id=text_of(v["source_id"]),
            cell=first,
            well_depth_ft=depth,
            well=text_of(v["well"]) or "",
            water_system_id=text_of(v["water_system_id"]),
            wl_number=text_of(v["wl_number"]),
            test_date=text_of(v["test_date"]),
            rate_text=text_of(v["rate"]),
            minutes_text=text_of(v["minutes"]),
            storage_text=text_of(v["storage"]),
            location=text_of(v["location"]),
            cells=cells,
        ))
    return tests


def read_public_well_tests(book):
    table = Table(book, PUBLIC_WELL_TESTS, PUBLIC_WELL_HEADERS)
    tests = []
    numeric = ["depth", "casing", "diameter", "static", "yield", "drawdown", "specific_capacity", "T"]
    for row_number, v in table.rows:
        got, cells_by_column = _numbers(table, row_number, v, numeric)
        # Specific capacity is a formula (yield / drawdown). If Excel's saved value is missing,
        # the file was saved by a program that does not calculate; stop rather than guess.
        if got["specific_capacity"] is None and got["yield"] is not None and got["drawdown"]:
            raise WorkbookError(
                f"{table.cell(row_number, 'specific_capacity').ref()} is empty although yield and drawdown "
                "are given. Open the workbook in Excel and save it, so formula values are stored.")
        rename = {"depth": "depth_ft", "casing": "casing_ft", "diameter": "diameter_in",
                  "static": "static_level_ft", "yield": "yield_gpm", "drawdown": "drawdown_ft",
                  "specific_capacity": "specific_capacity", "T": "T_estimated"}
        tests.append(PublicWellTest(
            county=text_of(v["county"]) or "",
            water_system=text_of(v["water_system"]) or "",
            well=text_of(v["well"]) or "",
            aquifer=text_of(v["aquifer"]),
            depth_ft=got["depth"],
            casing_ft=got["casing"],
            static_level_ft=got["static"],
            yield_gpm=got["yield"],
            drawdown_ft=got["drawdown"],
            specific_capacity=got["specific_capacity"],
            T_estimated=got["T"],
            used_in_workbook=yes_no(v["used"], table.cell(row_number, "used")),
            cell=Cell(table.sheet, row_number, "A"),
            diameter_in=got["diameter"],
            used_text=text_of(v["used"]),
            cells={rename[name]: cell for name, cell in cells_by_column.items()},
        ))
    return tests


def read_published_values(book):
    table = Table(book, PUBLISHED_VALUES, PUBLISHED_HEADERS)
    values = []
    for row_number, v in table.rows:
        T_text, S_text, K_text = text_of(v["T"]), text_of(v["S"]), text_of(v["K"])
        S_values = numbers_in(v["S"])
        cells = {name: table.cell(row_number, column)
                 for name, column, text in (("T_text", "T", T_text), ("S_text", "S", S_text), ("K_text", "K", K_text))
                 if text is not None}
        values.append(PublishedValue(
            aquifer=text_of(v["aquifer"]) or "",
            county_or_area=text_of(v["area"]) or "",
            basis=text_of(v["basis"]) or "",
            T_text=T_text,
            T_values=numbers_in(v["T"]),
            S=S_values[0] if S_values else None,   # the first number; S_values keeps them all
            kind=text_of(v["kind"]),
            source_id=text_of(v["source_id"]),
            location=text_of(v["location"]),
            cell=Cell(table.sheet, row_number, "A"),
            S_text=S_text,
            S_values=S_values,
            K_text=K_text,
            K_values=numbers_in(v["K"]),
            cells=cells,
        ))
    return values


# Model column name -> the ModelCounty field it fills (for the cells dict).
MODEL_FIELD_NAMES = {
    "ozark_share": "ozark_share", "thickness": "thickness_median_ft", "S_median": "S_median",
    "confined_share": "confined_share", "springfield_T": "springfield_T_median",
    "st_francois_T": "st_francois_T_median", "st_francois_S": "st_francois_S_median",
    "st_francois_L": "st_francois_leakance_median",
}


def read_model_counties(book):
    table = Table(book, OZARK_MODEL, MODEL_HEADERS)
    counties = []
    numeric = ["ozark_share", "thickness", "S_median", "confined_share",
               "springfield_T", "st_francois_T", "st_francois_S", "st_francois_L"]
    for row_number, v in table.rows:
        got, cells = _numbers(table, row_number, v, numeric)
        counties.append(ModelCounty(
            county=text_of(v["county"]) or "",
            ozark_share=got["ozark_share"],
            T=_range3(table, row_number, v, "T_p10", "T_median", "T_p90"),
            S_median=got["S_median"],
            leakance=_range3(table, row_number, v, "L_p10", "L_median", "L_p90"),
            springfield_T_median=got["springfield_T"],
            st_francois_T_median=got["st_francois_T"],
            st_francois_S_median=got["st_francois_S"],
            cell=Cell(table.sheet, row_number, "A"),
            thickness_median_ft=got["thickness"],
            confined_share=got["confined_share"],
            st_francois_leakance_median=got["st_francois_L"],
            cells={MODEL_FIELD_NAMES[name]: cell for name, cell in cells.items()},
        ))
    return counties


def read_references(book):
    table = Table(book, REFERENCES, REFERENCE_HEADERS)
    references = {}
    for row_number, v in table.rows:
        ref_id = text_of(v["id"])
        if not ref_id:
            raise WorkbookError(f"{table.sheet}!A{row_number}: a reference needs an ID.")
        if ref_id in references:
            raise WorkbookError(f"{table.sheet}!A{row_number}: reference ID {ref_id} appears twice.")
        references[ref_id] = Reference(
            id=ref_id,
            short_name=text_of(v["short_name"]) or "",
            full_reference=text_of(v["full_reference"]) or "",
            link=text_of(v["link"]),
            # The cell of the short name, because that is the report name the values file shows.
            cell=table.cell(row_number, "short_name"),
            read_status=text_of(v["read"]),
            used_for=text_of(v["used_for"]),
        )
    return references


def read_data_sources(book):
    """The Data Sources sheet (D00 ...). Aquifer Values cites D02, the public drinking water wells layer."""
    table = Table(book, DATA_SOURCES, DATA_SOURCE_HEADERS)
    sources = {}
    for row_number, v in table.rows:
        source_id = text_of(v["id"])
        if not source_id:
            continue
        sources[source_id] = Reference(
            id=source_id,
            short_name=text_of(v["source"]) or "",
            full_reference=text_of(v["holder"]) or "",
            link=text_of(v["link"]),
            cell=table.cell(row_number, "source"),
            used_for=text_of(v["provides"]),
        )
    return sources


def read_start_here(book):
    """
    The Start Here sheet: its text by cell, the review date and the reviewers' names.

    The reviewer line reads like "Reviewed by MGS (Name One and Name Two) December 30,
    2026. ..." The names are kept only so privacy.py can strip them from anything
    written out; they are never typed into this repository.
    """
    if START_HERE not in book.sheetnames:
        raise WorkbookError(f"The workbook has no sheet named '{START_HERE}'.")
    texts = {}
    for row_number, values in enumerate(book[START_HERE].iter_rows(values_only=True), start=1):
        for column, value in enumerate(values, start=1):
            if isinstance(value, str) and value.strip():
                texts[f"{START_HERE}!{_column_letter(column)}{row_number}"] = value.strip()

    reviewer_ref = next((ref for ref, text in texts.items() if text.casefold().startswith("reviewed by")), None)
    if reviewer_ref is None:
        raise WorkbookError(f"Sheet '{START_HERE}' has no line starting 'Reviewed by'.")
    line = texts[reviewer_ref]
    names = []
    group = re.match(r"^Reviewed by[^(.]*\(([^)]*)\)", line, re.IGNORECASE)
    if group:
        for part in re.split(r",|\band\b|&", group.group(1)):
            part = part.strip()
            if part:
                names.append(part)
    reviewed = _first_date(line)
    if reviewed is None:
        raise WorkbookError(f"{reviewer_ref}: the reviewer line gives no date such as 'December 30, 2026'.")
    return texts, reviewed, names


def _first_date(text):
    match = re.search(r"\b(" + "|".join(MONTHS) + r")\s+(\d{1,2}),\s*(\d{4})\b", text)
    if not match:
        return None
    return date(int(match.group(3)), MONTHS[match.group(1)], int(match.group(2))).isoformat()


def stated_counts(start_here, book):
    """
    What the sheets say they hold, so the tests can compare with what is there.

    Start Here lists each sheet with a count ("634 pump-test analyses ..."), and
    some sheets repeat a count in their note in row 2 ("635 analyses: ...").
    Returns description -> (number, Cell).
    """
    counts = {}
    # Start Here: column A names the sheet, column B describes it, starting with a count.
    for ref, text in start_here.items():
        match = re.match(rf"^{re.escape(START_HERE)}!A(\d+)$", ref)
        if not match:
            continue
        described = start_here.get(f"{START_HERE}!B{match.group(1)}")
        number = re.match(r"^\s*(\d[\d,]*)\b", described or "")
        if described and number and text in book.sheetnames:
            counts[f"Start Here: {text}"] = (int(number.group(1).replace(",", "")),
                                             Cell(START_HERE, int(match.group(1)), "B"))
    # Row 2 notes on the data sheets.
    for sheet in (AQUIFER_VALUES, PUMP_TESTS, PUBLIC_WELL_TESTS):
        if sheet not in book.sheetnames:
            continue
        rows = list(book[sheet].iter_rows(min_row=2, max_row=2, max_col=1, values_only=True))
        note = rows[0][0] if rows else None
        number = re.search(r"\b(\d[\d,]*)\s+(?:analyses|wells|rows)\b", note or "")
        if number:
            counts[f"{sheet} note"] = (int(number.group(1).replace(",", "")), Cell(sheet, 2, "A"))
    return counts


# ---------------------------------------------------------------- the whole workbook

def read_workbook(path):
    """Read every sheet the values pipeline uses. Returns records.Workbook."""
    import openpyxl  # pinned in pipeline/requirements.txt

    path = Path(path)
    if not path.is_file():
        raise WorkbookError(f"No workbook at {path}.")
    with warnings.catch_warnings():
        # openpyxl warns that it drops Excel's data-validation drop-downs. We only read.
        warnings.filterwarnings("ignore", message="Data Validation extension is not supported")
        book = openpyxl.load_workbook(path, data_only=True, read_only=True)
    try:
        start_here, reviewed, reviewer_names = read_start_here(book)
        workbook = Workbook(
            path=str(path),
            sha256=file_sha256(path),
            reviewed=reviewed,
            aquifer_rows=read_aquifer_values(book),
            pump_tests=read_pump_tests(book),
            public_well_tests=read_public_well_tests(book),
            published_values=read_published_values(book),
            model_counties=read_model_counties(book),
            references=read_references(book),
            data_sources=read_data_sources(book),
            reviewer_names=reviewer_names,
            stated_counts=stated_counts(start_here, book),
            start_here=start_here,
        )
    finally:
        book.close()
    return workbook


def pump_test_count_check(workbook):
    """
    Count the pump-test analyses and compare with what the sheets say.

    Returns a dict with the count, the used and not-used counts, the number of
    wells (well groups) used, and each stated count with its cell.
    """
    used = [t for t in workbook.pump_tests if t.used_in_workbook]
    return {
        "counted": len(workbook.pump_tests),
        "used": len(used),
        "not_used": sum(1 for t in workbook.pump_tests if t.used_in_workbook is False),
        "wells_used": len({(t.county, t.well_group) for t in used}),
        "stated": {name: (number, cell.ref()) for name, (number, cell) in workbook.stated_counts.items()
                   if "Pump Tests" in name},
    }
