"""
Make pipeline/reference/usgs_published_low_flow.json: the 7-day, 10-year low
flows USGS has published for the hub's gages, each marked with what it is.

Run by hand from the top folder of the repository, about once a year or
when USGS publishes a new Missouri low-flow report:
    python -m pipeline.make_low_flow_reference

Why this file exists. USGS's GageStats database gives a "7 Day 10 Year Low
Flow" for a gage without saying in the number how it was made. For Missouri
gages it cites USGS Scientific Investigations Report 2013-5090 but holds
that report's table 17: what the regional equations predict from the gage's
drainage basin. The values computed from the gages' own flows are in the
report's table 11. The two can differ a lot (Elk River near Tiff City: 115
cfs predicted, 34 cfs from the record), so a page must not show the first
as if the river had been measured at it. This script checks each GageStats
value against table 17 and records which kind it is, and adds the table 11
values.

It reads the report's public tables (Excel files, with openpyxl) and one
GageStats record for each hub gage that has a value.
"""

import io
import json
import math
import re
import time
from datetime import date, datetime

from openpyxl import load_workbook

from pipeline.common import fetch_bytes
from pipeline.source_tools import fetch_json_polite
from pipeline.sources.gage_low_flow import PUBLISHED_FILE, hub_gages
from pipeline.sources.streamgages import GAGESTATS_STATION_URL

REPORT = "USGS Scientific Investigations Report 2013-5090"
REPORT_URL = "https://pubs.usgs.gov/sir/2013/5090/"
TABLES = REPORT_URL + "downloads/table_{}.xlsx"

FROM_RECORD = "gage record"
FROM_EQUATION = "regression estimate"

# GageStats values within this share of the equation's prediction are the prediction.
SAME_WITHIN = 0.01

NOTE = (
    "7-day, 10-year low flows (cfs) published by USGS. gagestats: the value in USGS GageStats "
    "(streamstats.usgs.gov/gagestatsservices), with kind \"regression estimate\" when it equals the "
    "prediction in table 17 of Scientific Investigations Report 2013-5090, \"gage record\" when it cites a "
    "report of statistics computed from gage records, and null when GageStats does not say. report_2013: "
    "the values computed from gage records in table 11 of that report, with the periods in its table 10."
)


def make_reference():
    """Read the USGS tables and GageStats, and write the reference file."""
    predicted = predictions(open_table(17))
    periods = record_periods(open_table(10))
    from_records = record_values(open_table(11), periods)
    gages = {}
    for site_no, gage in sorted(hub_gages().items()):
        entry = {}
        if gage["gagestats_q7_10"] is not None:
            entry["gagestats"] = gagestats_entry(site_no, gage["gagestats_q7_10"], predicted.get(site_no))
        if from_records.get(site_no):
            entry["report_2013"] = from_records[site_no]
        if entry:
            gages[site_no] = entry
    with open(PUBLISHED_FILE, "w", encoding="utf-8") as f:
        json.dump({"made": date.today().isoformat(), "note": NOTE, "source_url": REPORT_URL, "gages": gages},
                  f, indent=1)
        f.write("\n")
    print(f"Saved {len(gages)} gages to {PUBLISHED_FILE}")


def open_table(number):
    """One of the report's tables, as an openpyxl workbook."""
    return load_workbook(io.BytesIO(fetch_bytes(TABLES.format(number))), read_only=True)


def predictions(book):
    """
    {site number: the 7-day, 10-year low flow the regional equation gives},
    from the basin values in table 17 and the equations in table 16
    (table 17 holds formulas, so they are worked out here).
    """
    values = {}
    for row in book.worksheets[0].iter_rows(values_only=True):
        cells = [cell for cell in row if cell is not None]
        if len(cells) < 9 or not re.fullmatch(r"\d{8}", str(cells[1])) or str(cells[7]) not in "123":
            continue
        area, length, variability = cells[4], cells[5], float(cells[6])
        if str(cells[7]) == "1":
            # The report prints the constant as 0.057; its table uses exp(-2.861).
            flow = (math.exp(-2.861) * float(area) ** 2.379 * float(length) ** -1.554
                    * math.exp(-6.650 * variability))
        elif str(cells[7]) == "2":
            flow = 2.197 * float(area) ** 1.244 * math.exp(-10.807 * variability)
        else:
            flow = 8.182 * float(area) ** 0.989 * math.exp(-11.228 * variability)
        values[str(cells[1])] = flow
    return values


def record_periods(book):
    """
    {site number: ["1930-04-01 to 2010-03-31", ...]}: the climatic years
    behind each 7-day analysis in table 10, the whole record first and then
    the period with no trend. The table names a climatic year by the year it
    ends in, so its "first year of record" 4/1/1931 is the year that began
    on April 1, 1930.
    """
    periods, site_no = {}, None
    for row in book.worksheets[0].iter_rows(values_only=True):
        if row[1] and re.fullmatch(r"\d{8}", str(row[1]).strip()):
            site_no = str(row[1]).strip()
        for start in (i for i, cell in enumerate(row) if cell == "L007"):
            first, last = row[start + 4], row[start + 5]
            if isinstance(first, datetime) and isinstance(last, datetime):
                periods.setdefault(site_no, []).append(f"{first.year - 1}-04-01 to {last.year}-03-31")
    return periods


def record_values(book, periods):
    """
    {site number: [{"q7_10_cfs", "kind", "period", "publication"}]} from
    table 11, which has one sheet per gage: the row for a chance of 0.1 and
    the 7-day column, for the whole record and for the period with no trend.
    """
    values = {}
    for sheet in book.worksheets[1:]:
        rows = list(sheet.iter_rows(values_only=True, max_row=40))
        columns = [i for i, cell in enumerate(rows[2]) if str(cell) == "7"]
        chance_row = next(row for row in rows[3:] if str(row[0]) in ("0.1", "0.10"))
        flows = [chance_row[i] for i in columns]
        for period, flow in zip(periods.get(sheet.title, []), flows):
            if isinstance(flow, (int, float)):
                values.setdefault(sheet.title, []).append({
                    "q7_10_cfs": round(flow, 3), "kind": FROM_RECORD, "period": period,
                    "publication": f"{REPORT}, table 11"})
    return values


def gagestats_entry(site_no, value, predicted):
    """What the GageStats value of a gage is: its kind, period and publication."""
    station = fetch_json_polite(GAGESTATS_STATION_URL + site_no, tries=2, timeout=30)
    time.sleep(0.3)
    statistic = next(s for s in station["statistics"] if s["regressionType"]["code"] == "M7D10Y")
    title = str((statistic.get("citation") or {}).get("title") or "")
    report = re.search(r"Scientific Investigations Report (?:SIR )?(\d{4})\D(\d{4})", title)
    if predicted is not None and "2013" in title and abs(value - predicted) <= SAME_WITHIN * value + 0.001:
        kind = FROM_EQUATION
    else:
        kind = FROM_RECORD if report and "2013" not in title[:4] else None
    dates = re.search(r"(\d+)/(\d+)/(\d{4})\s*-\s*(\d+)/(\d+)/(\d{4})", str(statistic.get("comments") or ""))
    period = None
    if dates:
        m1, d1, y1, m2, d2, y2 = (int(part) for part in dates.groups())
        period = f"{date(y1, m1, d1)} to {date(y2, m2, d2)}"
    publication = "USGS GageStats"
    if report:
        publication += f", from USGS Scientific Investigations Report {report[1]}-{report[2]}"
    return {"q7_10_cfs": value, "kind": kind, "period": period, "publication": publication}


if __name__ == "__main__":
    make_reference()
