"""
Source: power plants and their cooling water use, from the U.S. Energy
Information Administration (EIA).

What it is used for: the site report lists the power plants near a site
and along the stream below it, with how much water each plant withdraws
and consumes to cool its equipment. Steam power plants (coal, gas and
nuclear) are among the largest water users in Missouri.

Where the data come from (two public EIA spreadsheets, no key needed):
  1. The Preliminary Monthly Electric Generator Inventory (form EIA-860M):
     every operating generator in the country with its plant's location,
     capacity and fuel. The newest monthly file is used.
  2. The Thermoelectric Cooling Water Data: water withdrawn and consumed
     for cooling, by plant and month. The newest year EIA has published
     is used; its year is saved as water_year.

What is saved: plants in a box around Missouri (every place within about
28 miles of the state is inside it; at its corners it reaches up to about
155 miles past the state line), one point per plant: plant ID, name, main fuel, capacity, the water body
its cooling water comes from, and its average daily withdrawal and
consumption in million gallons per day (mgd) over the water year.
Plants with no cooling water data (for example wind, solar and most gas
turbine plants, which use little or no cooling water) have null water
values, never 0. The plant owner is not saved.

Withdrawal is water taken in; consumption is the part that does not go
back (mostly lost to evaporation).

Both files are Excel workbooks. They are read with a short reader written
in this file using only Python's built-in tools, so nothing extra has to
be installed.
"""

import calendar
import io
import json
import re
import xml.etree.ElementTree as ElementTree
import zipfile
from urllib.parse import urljoin

from pipeline.common import fetch_bytes, write_geojson

SOURCE = {
    "name": "Power plants (EIA-860M) with cooling water use (EIA thermoelectric cooling water data)",
    "publisher": "U.S. Energy Information Administration",
    "url": "https://www.eia.gov/electricity/data/eia860m/",
}

# The page that lists the cooling water spreadsheets.
COOLING_PAGE = "https://www.eia.gov/electricity/data/water/"

OUTPUT_FILE = "power_plants.geojson"
CHECK_FILE = OUTPUT_FILE

# The generator list is published monthly; download again every 30 days.
REFRESH_DAYS = 30

# The box around Missouri, as west, south, east, north (longitude and
# latitude in degrees): at least about 28 miles past the state line
# everywhere, and up to about 155 miles at its northeast corner.
AREA_BOX = (-96.3, 35.5, -88.6, 41.1)

# 5 decimal places is about 1 meter.
COORDINATE_DECIMALS = 5

MONTHS = ["january", "february", "march", "april", "may", "june", "july",
          "august", "september", "october", "november", "december"]

# EIA's fuel codes grouped into plain fuel names. A plant's primary fuel
# is the group with the most generating capacity at that plant.
FUEL_GROUPS = {
    "Coal": ("ANT", "BIT", "LIG", "SUB", "WC", "RC", "SGC"),
    "Natural Gas": ("NG",),
    "Petroleum": ("DFO", "JF", "KER", "PC", "PG", "RFO", "SGP", "WO"),
    "Other Gases": ("BFG", "OG", "H2"),
    "Nuclear": ("NUC",),
    "Hydroelectric": ("WAT",),
    "Wind": ("WND",),
    "Solar": ("SUN",),
    "Geothermal": ("GEO",),
    "Batteries": ("MWH",),
    "Biomass": ("AB", "BLQ", "LFG", "MSB", "MSW", "OBG", "OBL", "OBS", "SLW", "WDL", "WDS"),
}
FUEL_BY_CODE = {code: group for group, codes in FUEL_GROUPS.items() for code in codes}


# ---------------------------------------------------------------------------
# A small Excel (.xlsx) reader using only Python's built-in tools.
# An .xlsx file is a zip folder of text (XML) files: one per worksheet,
# plus one list of all the words used, which cells point to by number.
# ---------------------------------------------------------------------------

SHEET_NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
LINK_NS = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"


def column_number(cell_reference):
    """Turn a cell name such as 'C12' into a column number (A=0, B=1, C=2...)."""
    letters = re.match(r"[A-Z]+", cell_reference).group(0)
    number = 0
    for letter in letters:
        number = number * 26 + (ord(letter) - ord("A") + 1)
    return number - 1


def read_xlsx_sheet(xlsx_bytes, sheet_name=None):
    """
    Read one worksheet of an Excel file and return its rows as lists.

    sheet_name: the tab to read; the first tab when None.
    Numbers come back as numbers, text as text, empty cells as None.
    """
    with zipfile.ZipFile(io.BytesIO(xlsx_bytes)) as book:
        # Find which file inside the zip holds the requested tab.
        workbook = ElementTree.fromstring(book.read("xl/workbook.xml"))
        links = ElementTree.fromstring(book.read("xl/_rels/workbook.xml.rels"))
        targets = {link.get("Id"): link.get("Target") for link in links}
        tabs = workbook.find(SHEET_NS + "sheets")
        chosen = None
        for tab in tabs:
            if sheet_name is None or tab.get("name") == sheet_name:
                chosen = tab
                break
        if chosen is None:
            raise RuntimeError(f"The workbook has no tab named {sheet_name!r}.")
        target = targets[chosen.get(LINK_NS + "id")]
        sheet_path = target.lstrip("/") if target.startswith("/") else "xl/" + target

        # The shared list of words that text cells point to.
        words = []
        if "xl/sharedStrings.xml" in book.namelist():
            word_list = ElementTree.fromstring(book.read("xl/sharedStrings.xml"))
            for item in word_list.iter(SHEET_NS + "si"):
                pieces = item.findall(SHEET_NS + "t") + item.findall(f"{SHEET_NS}r/{SHEET_NS}t")
                words.append("".join(piece.text or "" for piece in pieces))

        rows = []
        with book.open(sheet_path) as sheet_file:
            # Read the sheet one row at a time to keep memory use low.
            for _event, element in ElementTree.iterparse(sheet_file):
                if element.tag != SHEET_NS + "row":
                    continue
                row = []
                for cell in element.iter(SHEET_NS + "c"):
                    position = column_number(cell.get("r")) if cell.get("r") else len(row)
                    while len(row) < position:
                        row.append(None)
                    row.append(cell_value(cell, words))
                rows.append(row)
                element.clear()
        return rows


def cell_value(cell, words):
    """The value of one spreadsheet cell."""
    kind = cell.get("t")
    if kind == "inlineStr":
        return "".join(piece.text or "" for piece in cell.iter(SHEET_NS + "t"))
    value = cell.find(SHEET_NS + "v")
    if value is None or value.text is None:
        return None
    if kind == "s":
        return words[int(value.text)]
    if kind in ("str", "e"):
        return value.text
    if kind == "b":
        return value.text == "1"
    number = float(value.text)
    return int(number) if number.is_integer() else number


def table_from_rows(rows, first_heading):
    """
    Turn sheet rows into a list of dictionaries keyed by column heading.
    The heading row is the first row whose first cell ends with first_heading
    (EIA puts a title and blank lines above the headings).
    """
    for position, row in enumerate(rows):
        if row and isinstance(row[0], str) and row[0].strip().endswith(first_heading):
            headings = [str(h).strip() if h is not None else "" for h in row]
            table = []
            for values in rows[position + 1:]:
                table.append({h: (values[i] if i < len(values) else None) for i, h in enumerate(headings)})
            return table
    raise RuntimeError(f"No heading row starting with {first_heading!r} was found.")


def number_or_none(value):
    """A number from a spreadsheet cell, or None when the cell is blank or text."""
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return value
    try:
        return float(str(value).strip())
    except (TypeError, ValueError):
        return None


def is_xlsx(data):
    """True if the downloaded bytes are an Excel workbook (a zip file starts with 'PK')."""
    return data[:2] == b"PK"


# ---------------------------------------------------------------------------
# Step 1: plants, locations, capacity and fuel (EIA-860M)
# ---------------------------------------------------------------------------

def newest_generator_inventory():
    """
    Download the newest monthly generator inventory listed on EIA's page.
    Returns (workbook bytes, year, month number).
    """
    page = fetch_bytes(SOURCE["url"]).decode("utf-8", errors="replace")
    # EIA sometimes hides upcoming files inside page comments; ignore those.
    page = re.sub(r"<!--.*?-->", "", page, flags=re.S)
    found = set()
    for path, month, year in re.findall(
            r'href="([^"]*?/([a-z]+)_generator(\d{4})\.xlsx)"', page):
        if month in MONTHS:
            found.add((int(year), MONTHS.index(month) + 1, path))
    # Newest first; use the first one that downloads as a real workbook.
    for year, month, path in sorted(found, reverse=True):
        url = urljoin(SOURCE["url"], path)
        print(f"Power plants: trying generator inventory {url}")
        try:
            data = fetch_bytes(url, tries=2, wait_seconds=5)
        except RuntimeError as error:
            print(f"  not available: {error}")
            continue
        if is_xlsx(data):
            return data, year, month
    raise RuntimeError("No monthly generator inventory could be downloaded from EIA.")


def plants_in_area(workbook):
    """
    Group operating generators into plants inside the area box.
    Returns {plant_id: plant details}.
    """
    west, south, east, north = AREA_BOX
    table = table_from_rows(read_xlsx_sheet(workbook, "Operating"), "Entity ID")
    plants = {}
    for row in table:
        plant_id = number_or_none(row.get("Plant ID"))
        lat = number_or_none(row.get("Latitude"))
        lon = number_or_none(row.get("Longitude"))
        if plant_id is None or lat is None or lon is None:
            continue
        if not (west <= lon <= east and south <= lat <= north):
            continue
        plant = plants.setdefault(int(plant_id), {
            "name": str(row.get("Plant Name") or "").strip() or None,
            "state": str(row.get("Plant State") or "").strip() or None,
            "lat": lat,
            "lon": lon,
            "capacity_mw": 0.0,
            "capacity_by_fuel": {},
        })
        capacity = number_or_none(row.get("Nameplate Capacity (MW)")) or 0.0
        code = str(row.get("Energy Source Code") or "").strip()
        fuel = FUEL_BY_CODE.get(code, "Other")
        # Water turbines that pump water uphill to store energy.
        if code == "WAT" and str(row.get("Prime Mover Code") or "").strip() == "PS":
            fuel = "Pumped Storage"
        plant["capacity_mw"] += capacity
        plant["capacity_by_fuel"][fuel] = plant["capacity_by_fuel"].get(fuel, 0.0) + capacity
    return plants


# ---------------------------------------------------------------------------
# Step 2: cooling water withdrawal and consumption
# ---------------------------------------------------------------------------

def newest_cooling_summary():
    """
    Download the newest yearly cooling water summary listed on EIA's page.
    Returns (workbook bytes, year).
    """
    page = fetch_bytes(COOLING_PAGE).decode("utf-8", errors="replace")
    page = re.sub(r"<!--.*?-->", "", page, flags=re.S)
    found = set()
    # File names have changed over the years (cooling_summary_2020.xlsx,
    # Cooling_Boiler_Generator_Data_Summary_2024.xlsx); match both.
    for path, year in re.findall(r'href="([^"]*?(?:cooling_summary|Data_Summary)_(\d{4})\.xlsx)"', page, flags=re.I):
        found.add((int(year), path))
    for year, path in sorted(found, reverse=True):
        url = urljoin(COOLING_PAGE, path)
        print(f"Power plants: trying cooling water summary {url}")
        try:
            data = fetch_bytes(url, tries=2, wait_seconds=5)
        except RuntimeError as error:
            print(f"  not available: {error}")
            continue
        if is_xlsx(data):
            return data, year
    raise RuntimeError("No cooling water summary could be downloaded from EIA.")


def cooling_water_by_plant(workbook, plant_ids):
    """
    Add up each plant's monthly cooling water withdrawal and consumption for
    the year (EIA reports them in millions of gallons), and collect the
    names of the water bodies the cooling water comes from.
    Only plants in plant_ids are kept.
    """
    table = table_from_rows(read_xlsx_sheet(workbook), "Utility ID")
    water = {}
    for row in table:
        plant_id = number_or_none(row.get("Plant Code"))
        if plant_id is None or int(plant_id) not in plant_ids:
            continue
        entry = water.setdefault(int(plant_id), {"withdrawal_mg": None, "consumption_mg": None, "sources": []})
        # Each row is one cooling system for one month. Blank cells mean
        # "not reported" and are skipped, so they never turn into 0.
        withdrawal = number_or_none(row.get("Water Withdrawal Volume (Million Gallons)"))
        consumption = number_or_none(row.get("Water Consumption Volume (Million Gallons)"))
        if withdrawal is not None:
            entry["withdrawal_mg"] = (entry["withdrawal_mg"] or 0.0) + withdrawal
        if consumption is not None:
            entry["consumption_mg"] = (entry["consumption_mg"] or 0.0) + consumption
        source_name = str(row.get("Water Source Name") or "").strip()
        if source_name and source_name not in entry["sources"]:
            entry["sources"].append(source_name)
    return water


def per_day(total_million_gallons, days):
    """Average million gallons per day over the year, or None if unknown."""
    if total_million_gallons is None:
        return None
    return round(total_million_gallons / days, 3)


# ---------------------------------------------------------------------------
# Main build
# ---------------------------------------------------------------------------

def build():
    """Download EIA plants and cooling water use and save them. Returns a summary."""
    inventory, inventory_year, inventory_month = newest_generator_inventory()
    plants = plants_in_area(inventory)
    print(f"Power plants: {len(plants):,} operating plants in the area "
          f"(inventory as of {MONTHS[inventory_month - 1].title()} {inventory_year})")

    cooling, water_year = newest_cooling_summary()
    water = cooling_water_by_plant(cooling, set(plants))
    days_in_year = 366 if calendar.isleap(water_year) else 365
    print(f"Power plants: cooling water data for {water_year} found for {len(water):,} of these plants")

    features = []
    for plant_id, plant in sorted(plants.items()):
        fuels = plant["capacity_by_fuel"]
        primary_fuel = max(fuels, key=fuels.get) if fuels else None
        use = water.get(plant_id, {})
        withdrawal = per_day(use.get("withdrawal_mg"), days_in_year)
        consumption = per_day(use.get("consumption_mg"), days_in_year)
        has_water_numbers = withdrawal is not None or consumption is not None
        features.append({
            "type": "Feature",
            "properties": {
                "plant_id": plant_id,
                "name": plant["name"],
                "primary_fuel": primary_fuel,
                "capacity_mw": round(plant["capacity_mw"], 1) if plant["capacity_mw"] else None,
                "cooling_water_source": "; ".join(use.get("sources", [])) or None,
                "withdrawal_mgd": withdrawal,
                "consumption_mgd": consumption,
                "water_year": water_year if has_water_numbers else None,
                "state": plant["state"],
            },
            "geometry": {
                "type": "Point",
                "coordinates": [round(plant["lon"], COORDINATE_DECIMALS),
                                round(plant["lat"], COORDINATE_DECIMALS)],
            },
        })

    path = write_geojson(OUTPUT_FILE, features, SOURCE)
    # The generator inventory describes the last day of its month.
    last_day = calendar.monthrange(inventory_year, inventory_month)[1]
    add_data_date(path, f"{inventory_year}-{inventory_month:02d}-{last_day:02d}")

    with_water = sum(1 for f in features if f["properties"]["water_year"] is not None)
    print(f"Power plants: saved {len(features):,} plants ({with_water} with cooling water use) to {path.name}")
    return {"file": OUTPUT_FILE, "records": len(features), **SOURCE}


def add_data_date(path, data_date):
    """Add the date the data describe to a saved file's metadata block."""
    with open(path, encoding="utf-8") as f:
        document = json.load(f)
    document["metadata"]["data_date"] = data_date
    with open(path, "w", encoding="utf-8") as f:
        json.dump(document, f, separators=(",", ":"))
