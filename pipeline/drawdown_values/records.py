"""
The records the drawdown values pipeline passes between its parts.

The DNR county workbook (reviewed by Missouri Geological Survey staff on
December 30, 2026) is read once by read_workbook.py into these records.
The rules (rules.py, and the separately written rules_second.py) work only
on these records, never on the spreadsheet, so each rule can be tested with
a few hand-made records.

Every number read from the workbook keeps where it came from (a Cell: sheet,
row and column), so the values file can say, for each number, which cell it
came from.

Privacy: the workbook is not published. These records may hold a test's
well name and group while the pipeline runs, but nothing here that names a
person, a well owner, an address, an MGS WL number or a Basecamp file is
ever written to the values file (see ARCHITECTURE.md, "Values pipeline").

Contract rule: this file is shared by several tasks. Fields may be added at
the end of a record, with a default, but never renamed or removed without
updating every user (read_workbook.py, rules.py, rules_second.py,
build_values.py and their tests).
"""

from dataclasses import dataclass, field
from typing import Optional


@dataclass(frozen=True)
class Cell:
    """Where one number came from in the workbook, for example Aquifer Values!G5."""
    sheet: str
    row: int
    column: str  # column letter, such as "G"

    def ref(self):
        return f"{self.sheet}!{self.column}{self.row}"


@dataclass
class Range3:
    """A low, central and high value (T in ft²/day, S without a unit, leakance in 1/day)."""
    low: Optional[float]
    central: Optional[float]
    high: Optional[float]
    cells: dict = field(default_factory=dict)  # "low" / "central" / "high" -> Cell


@dataclass
class PumpTest:
    """One analysis on the Pump Tests sheet."""
    county: str
    well_group: str               # same group = same well; repeat analyses are averaged first (rule D)
    aquifer: Optional[str]        # aquifer name as written
    slot: Optional[str]           # aquifer slot as written ("Bedrock", "Tributary", ...)
    rate_gpm: Optional[float]
    minutes_pumped: Optional[float]
    analysis_method: Optional[str]  # "Cooper-Jacob straight line", "Neuman", ...
    T_values: list                # every T on the row, in the order written (more than one = several lines, rule B3)
    storage_reported: Optional[float]
    storage_check: Optional[str]  # "Plausible size", "Unrealistic", ... as written (rule F)
    used_in_workbook: Optional[bool]  # the workbook's own "Used for county value?" answer
    notes: str                    # MGS notes as written (rules A1, A2 read them)
    source_id: Optional[str]      # P01 ... P06
    cell: Cell                    # the row's first cell
    well_depth_ft: Optional[float] = None
    drawdown_ft: Optional[float] = None  # when the sheet gives one (rules A2, B2)
    # Added by the workbook reader (task 001). In memory only: never written to the values file.
    well: str = ""                # well name as written (may name a private owner; privacy.py)
    water_system_id: Optional[str] = None  # public water system ID, when the well has one
    wl_number: Optional[str] = None        # MGS WL number as written (never written out)
    test_date: Optional[str] = None        # ISO date, or the text as written ("2003")
    rate_text: Optional[str] = None        # pumping rate as written, such as "360-310"
    minutes_text: Optional[str] = None     # minutes pumped as written, such as "600 or more"
    storage_text: Optional[str] = None     # storage as written, such as "4*10^-25"
    location: Optional[str] = None         # "Location in source" as written (never written out)
    cells: dict = field(default_factory=dict)  # field name -> Cell, for every number on the row


@dataclass
class PublicWellTest:
    """One row of the Public Well Tests sheet (MoDNR public well layer: yield and drawdown)."""
    county: str
    water_system: str             # public water system name (public, DEC-70)
    well: str
    aquifer: Optional[str]
    depth_ft: Optional[float]
    casing_ft: Optional[float]
    static_level_ft: Optional[float]
    yield_gpm: Optional[float]
    drawdown_ft: Optional[float]
    specific_capacity: Optional[float]  # gpm per ft of drawdown
    T_estimated: Optional[float]  # ft²/day, Theis for 1 day, no well losses (rule B2)
    used_in_workbook: Optional[bool]
    cell: Cell
    # Added by the workbook reader (task 001).
    diameter_in: Optional[float] = None    # "Diameter used (in)"
    used_text: Optional[str] = None        # "Used for county value?" as written ("No: yield under 50 gpm")
    cells: dict = field(default_factory=dict)  # field name -> Cell, for every number on the row


@dataclass
class PublishedValue:
    """One row of the Published Values sheet (values as reported in a named report)."""
    aquifer: str
    county_or_area: str
    basis: str                    # "Fulbright, 64-day test at 2,382 gpm", ...
    T_text: Optional[str]         # as written, such as "2,146 to 2,821"
    T_values: list                # numbers read from T_text
    S: Optional[float]
    kind: Optional[str]           # "Aquifer test", "Model", ...
    source_id: Optional[str]      # R05 ...
    location: Optional[str]       # where in the source
    cell: Cell
    # Added by the workbook reader (task 001).
    S_text: Optional[str] = None           # "S or Sy" as written, such as "0.0001 to 0.002"
    S_values: list = field(default_factory=list)  # numbers read from S_text, in order
    K_text: Optional[str] = None           # "K (ft/day)" as written
    K_values: list = field(default_factory=list)  # numbers read from K_text, in order
    cells: dict = field(default_factory=dict)  # field name -> Cell (T_text, S_text, K_text)


@dataclass
class ModelCounty:
    """One row of the Ozark Model by County sheet (USGS Ozark model v1.1)."""
    county: str
    ozark_share: Optional[float]
    T: Range3                     # 10th percentile, median, 90th percentile
    S_median: Optional[float]
    leakance: Range3
    springfield_T_median: Optional[float]
    st_francois_T_median: Optional[float]
    st_francois_S_median: Optional[float]
    cell: Cell
    # Added by the workbook reader (task 001).
    thickness_median_ft: Optional[float] = None         # "Ozark thickness median (ft)"
    confined_share: Optional[float] = None              # "Share with confining unit above"
    st_francois_leakance_median: Optional[float] = None  # 1/day
    cells: dict = field(default_factory=dict)  # field name -> Cell, for every number on the row


@dataclass
class AquiferRow:
    """One of the 360 rows of the Aquifer Values sheet: the workbook's own answer for a county and aquifer slot."""
    key: str                      # "Adair|Bedrock"
    county: str
    slot: str                     # "Bedrock", "Alluvial", ...
    aquifer: str
    method: str                   # method code: B1 ... B6, A1 ... A3, D1, D2
    T: Range3
    S: Range3
    leakance: Optional[Range3]
    rating: Optional[int]         # evidence rating 1 to 5 (rule C)
    rating_text: str              # as written, "5 Regional or analog value"
    basis: str                    # "Where the values come from", as written (may need privacy cleaning)
    source_ids: list              # ["R08", "R09", "R17"]
    disagreement: bool            # True when the row says DISAGREEMENT (rule G)
    cell: Cell
    # Added by the workbook reader (task 001).
    cells: dict = field(default_factory=dict)  # "rating", "basis", "method", ... -> Cell


@dataclass
class Reference:
    """One row of the References sheet: a source by its ID and report name."""
    id: str
    short_name: str
    full_reference: str
    link: Optional[str]
    cell: Cell
    # Added by the workbook reader (task 001).
    read_status: Optional[str] = None      # "Read for this workbook?" as written
    used_for: Optional[str] = None         # "Used for" as written


@dataclass
class Workbook:
    """Everything read from one workbook file."""
    path: str
    sha256: str
    reviewed: str                 # "2026-12-30"
    aquifer_rows: list            # AquiferRow, 360 of them
    pump_tests: list              # PumpTest
    public_well_tests: list       # PublicWellTest
    published_values: list        # PublishedValue
    model_counties: list          # ModelCounty
    references: dict              # id -> Reference
    # Added by the workbook reader (task 001).
    data_sources: dict = field(default_factory=dict)  # id -> Reference, from the Data Sources sheet (D00 ...)
    reviewer_names: list = field(default_factory=list)  # staff names from the Start Here reviewer line;
                                                        # used only to strip them (privacy.py), never written
    stated_counts: dict = field(default_factory=dict)   # what the sheets say they hold -> (number, Cell)
    start_here: dict = field(default_factory=dict)      # cell reference -> text, for the rule checks
