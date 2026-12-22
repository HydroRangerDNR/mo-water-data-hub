"""
Flow context and the river profile.

Flow context, for the nearest streamgages on the traced river:
  - today's flow (the nightly daily mean) and the amount to compare as a
    percent of it,
  - flow percentiles for the chosen months, from gage_statistics.json
    (published nightly; optional: "not available" when the file or the
    gage is missing), and the amount as a percent of the lowest 10th
    percentile among those months, naming that month,
  - the lowest daily flow on record,
  - on the Missouri River main stem, the same statistics since October
    1967, when the Corps of Engineers' reservoir system upstream had
    filled (the file's "regulated" block), beside the whole record,
  - on the Missouri River, the navigation flow targets from
    navigation_targets.json (optional),
  - the last 400 days of daily flow for the chart, from the same history
    files the Streamflow tab draws (history/gages/<id>.json), when the web
    page downloaded them.

River profile: the site, streamgages, dams, power plants and lakes along
the traced river, each with signed river miles (negative = upstream of the
site, positive = downstream).

Rule: a missing value stays None ("not available"), never zero.
"""

from analysis.geo import distance_miles, locate_on_line
from analysis.query import NOT_AVAILABLE, day_text, features, percent_text, point_of, show

GAGE_STATS_FILE = "gage_statistics.json"
TARGETS_FILE = "navigation_targets.json"
SERIES_DAYS = 400
LAKE_NEAR_RIVER_MILES = 1.0   # a lake's dam counts as on the traced river when this close to the line
PERCENTILES = ("p10", "p25", "p50", "p75", "p90")
MONTH_NAMES = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
# Gages whose records begin before this year are named in a note, because a
# long record includes years before upstream dams changed flows (the Corps
# of Engineers' Missouri River main-stem reservoirs filled in 1967).
DAMS_YEAR = 1967
# Today's flow is still provisional; the statistics use only values USGS has
# finished reviewing (USGS calls them "approved"; the survey says "final,
# reviewed" so no word in it reads as a verdict on a scenario).
PROVISIONAL_NOTE = ("Today's flow is provisional; percentiles and the record low use final, reviewed data "
                    "only (values USGS has finished checking).")


def percent(part, whole):
    """part as a percent of whole, to 3 significant figures; None when either is missing or whole is 0 or less."""
    if part is None or whole is None or whole <= 0:
        return None
    return float(f"{100.0 * part / whole:.3g}")


# ---- Reading the optional statistics file --------------------------------------------

def _number(value):
    """A number, or None for anything else."""
    return float(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else None


def _percentile_row(raw):
    """One month's percentiles as {p10, p25, p50, p75, p90}; accepts "p10", "10" or "pct10" keys."""
    if not isinstance(raw, dict):
        return None
    row = {}
    for key in PERCENTILES:
        number = key[1:]
        value = raw.get(key, raw.get(number, raw.get("pct" + number, raw.get(f"p{number}_cfs"))))
        row[key] = _number(value)
    if all(v is None for v in row.values()):
        return None
    years = raw.get("years") or raw.get("count_years") or raw.get("n_years")
    if years is not None:
        row["years"] = years
    return row


def _monthly(raw):
    """The 12 months of percentiles as {"1": {...}, ...}, from a list of 12 or a dictionary by month."""
    months = {}
    if isinstance(raw, list):
        for index, item in enumerate(raw[:12]):
            month = item.get("month", index + 1) if isinstance(item, dict) else index + 1
            row = _percentile_row(item)
            if row:
                months[str(int(month))] = row
    elif isinstance(raw, dict):
        for key, item in raw.items():
            month = None
            if str(key).isdigit():
                month = int(key)
            elif str(key)[:3].title() in MONTH_NAMES:
                month = MONTH_NAMES.index(str(key)[:3].title()) + 1
            row = _percentile_row(item)
            if month and 1 <= month <= 12 and row:
                months[str(month)] = row
    return months


def gage_statistics(data):
    """
    Statistics by gage id from gage_statistics.json, tidied to one shape:
    {gage id: {"monthly": {...}, "median_cfs", "record_low_cfs",
    "record_low_date", "period": text or None, "begin_year", "end_year",
    "regulated": the same for the period since October 1967, or None}}.
    Empty when the file is not available.
    """
    raw = data.get(GAGE_STATS_FILE) or {}
    body = raw.get("gages", raw.get("data", raw.get("sites", {})))
    if isinstance(body, list):
        body = {item.get("id") or item.get("gage_id"): item for item in body if isinstance(item, dict)}
    tidy = {}
    for key, item in (body or {}).items():
        if not isinstance(item, dict) or not key:
            continue
        # The file keys gages by site number ("06893000") and gives the full id
        # ("USGS-06893000", as in streamgages.geojson) inside each record.
        gage_id = item.get("id") or (key if str(key).startswith("USGS-") else f"USGS-{key}")
        low = item.get("record_low") if isinstance(item.get("record_low"), dict) else {}
        tidy[gage_id] = {
            "monthly": _monthly(item.get("monthly") or item.get("months") or {}),
            "median_cfs": _number(item.get("median_cfs")),
            "record_low_cfs": _number(item.get("record_low_cfs", item.get("min_cfs", low.get("cfs", low.get("value"))))),
            "record_low_date": item.get("record_low_date") or item.get("min_date") or low.get("date"),
            "period": item.get("period") or _period_text(item.get("begin_year") or item.get("por_start"),
                                                          item.get("end_year") or item.get("por_end")),
            "begin_year": _year(item.get("begin_year") or item.get("por_start")),
            "end_year": _year(item.get("end_year") or item.get("por_end")),
            "regulated": _regulated(item.get("regulated")),
        }
    return tidy


def _year(value):
    """A four-digit year from a year or a date ("1928" or "1928-10-01"); None if missing."""
    text = str(value or "")[:4]
    return int(text) if text.isdigit() else None


def _regulated(raw):
    """
    The statistics since October 1967 on the Missouri River main stem (the
    file's "regulated" block), tidied like the whole record; None when the
    gage has none.
    """
    if not isinstance(raw, dict):
        return None
    monthly = _monthly(raw.get("monthly") or {})
    low = _number(raw.get("record_low_cfs"))
    if not monthly and low is None:
        return None
    period = raw.get("period")
    return {
        "monthly": monthly,
        "median_cfs": _number(raw.get("median_cfs")),
        "record_low_cfs": low,
        "record_low_date": raw.get("record_low_date"),
        "period": period,
        "begin_year": _year(raw.get("begin_year") or period),
        "end_year": _year(raw.get("end_year") or (str(period).split(" to ")[-1] if period else None)),
        "note": raw.get("note"),
    }


def record_low_label(begin_year, end_year):
    """ "Lowest daily flow, whole record (1928-2026)", or without years when they are not available."""
    if begin_year and end_year:
        return f"Lowest daily flow, whole record ({begin_year}-{end_year})"
    return "Lowest daily flow, whole record (years not available)"


def regulated_low_label(end_year):
    """ "Lowest daily flow since the reservoir system filled (Oct 1967-2026)"."""
    return f"Lowest daily flow since the reservoir system filled (Oct 1967-{end_year or 'not available'})"


def _period_label(begin_year, end_year, regulated):
    """The period's name in a table: "Whole record (1928-2026)" or "Since the reservoir system filled (Oct 1967-2026)"."""
    if regulated:
        return f"Since the reservoir system filled (Oct 1967-{end_year or 'not available'})"
    if begin_year and end_year:
        return f"Whole record ({begin_year}-{end_year})"
    return "Whole record (years not available)"


def _lowest_p10(monthly, months):
    """(month, cfs) of the lowest 10th percentile among the chosen months, or (None, None)."""
    chosen = [(m, monthly[str(m)]["p10"]) for m in months
              if str(m) in monthly and monthly[str(m)].get("p10") is not None]
    return min(chosen, key=lambda pair: pair[1]) if chosen else (None, None)


def _period_text(start, end):
    """ "1928 to 2026" from two dates, or None."""
    if start and end:
        return f"{str(start)[:4]} to {str(end)[:4]}"
    return None


def _season_text(opening, closing):
    """ "Mar 28 to Nov 27" from two month-day dates ("03-28"), or None when either is missing."""
    def words(month_day):
        """ "Mar 28" from "03-28"; None when it is not a month and day."""
        try:
            month, day = (int(part) for part in str(month_day).split("-")[:2])
            return f"{MONTH_NAMES[month - 1]} {day}"
        except (ValueError, IndexError):
            return None
    first, last = words(opening), words(closing)
    return f"{first} to {last}" if first and last else None


def navigation_targets(data, gage):
    """
    The navigation flow targets that apply at a gage: listed for that gage's
    id, or for a place whose name appears in the gage's name ("Kansas City,
    Missouri" matches "Missouri River at Kansas City, MO"). A target place
    with full- and minimum-service flows gives two targets. Returns a list
    of {"label", "cfs", "season"}, largest first.
    """
    raw = data.get(TARGETS_FILE) or {}
    items = raw.get("targets", raw.get("data", []))
    if isinstance(items, dict):
        items = [{"gage_id": key, **value} if isinstance(value, dict) else {"gage_id": key, "cfs": value}
                 for key, value in items.items()]
    found = []
    name = (gage.get("name") or "").lower()
    for item in items or []:
        if not isinstance(item, dict):
            continue
        same_gage = item.get("gage_id") and item.get("gage_id") == gage.get("id")
        place = str(item.get("location") or item.get("place") or "").split(",")[0].strip().lower()
        same_place = not item.get("gage_id") and place and place in name
        if not (same_gage or same_place):
            continue
        season = item.get("season") or _season_text(item.get("season_opening"), item.get("season_closing"))
        if "full_service_cfs" in item or "minimum_service_cfs" in item:
            for key, label in (("full_service_cfs", "Full-service navigation target"),
                               ("minimum_service_cfs", "Minimum-service navigation target")):
                found.append({"label": label, "cfs": _number(item.get(key)), "season": season})
            continue
        cfs = _number(item.get("cfs", item.get("flow_cfs", item.get("target_cfs"))))
        label = item.get("label")
        if not label:
            service = str(item.get("service") or "").strip().lower()
            label = f"{service.title()}-service navigation target" if service else "Navigation target"
        found.append({"label": label, "cfs": cfs, "season": season})
    return sorted(found, key=lambda t: -(t["cfs"] or 0))


def series_for(data, gage_id):
    """The last 400 days of daily mean flow for a gage, as [{"date", "cfs"}], from its history file ([] if absent)."""
    history = data.get(f"history/gages/{gage_id}.json") or {}
    rows = [{"date": day, "cfs": value} for day, value in history.get("series", []) if value is not None]
    return rows[-SERIES_DAYS:], history.get("metadata", {})


# ---- Flow context --------------------------------------------------------------------

def flow_context(req, scenario, surface, trace, data):
    """
    The flow context for each nearest gage (one upstream, one downstream).
    Returns {"gages": [...], "chosen": the gage drawn in the chart or None,
    "has_stats": whether the statistics file arrived, "notes": [...]}.
    """
    stats = gage_statistics(data)
    has_stats = bool(data.get(GAGE_STATS_FILE))
    has_targets = bool(data.get(TARGETS_FILE))
    on_missouri = surface.get("on_missouri_mainstem", False)
    months = scenario["months"]
    amount = req.get("cfs")
    rows = []
    for gage in surface.get("gages", []):
        gage_stats = stats.get(gage["id"]) or {}
        monthly = gage_stats.get("monthly") or {}
        low_month, low_p10 = _lowest_p10(monthly, months)
        # Since October 1967 (Missouri River main stem only); None elsewhere.
        regulated = gage_stats.get("regulated") or {}
        reg_month, reg_p10 = _lowest_p10(regulated.get("monthly") or {}, months)
        targets = navigation_targets(data, gage) if on_missouri else []
        rows.append({
            "name": gage["name"], "id": gage["id"], "where": gage["where"], "river_mi": gage["river_mi"],
            "today_cfs": gage.get("flow_cfs"), "today_date": gage.get("flow_date"), "today_kind": gage.get("flow_kind"),
            "amount_pct_today": percent(amount, gage.get("flow_cfs")),
            "monthly": monthly,
            "low_p10_month": low_month,
            "low_p10_cfs": low_p10,
            "amount_pct_low_p10": percent(amount, low_p10),
            "median_cfs": gage_stats.get("median_cfs"),
            "record_low_cfs": gage_stats.get("record_low_cfs"),
            "record_low_date": gage_stats.get("record_low_date"),
            "amount_pct_record_low": percent(amount, gage_stats.get("record_low_cfs")),
            "period": gage_stats.get("period"),
            "begin_year": gage_stats.get("begin_year"), "end_year": gage_stats.get("end_year"),
            "record_low_label": record_low_label(gage_stats.get("begin_year"), gage_stats.get("end_year")),
            # The same facts since October 1967 (all None when the gage has no such block).
            "regulated_monthly": regulated.get("monthly") or {},
            "regulated_median_cfs": regulated.get("median_cfs"),
            "regulated_record_low_cfs": regulated.get("record_low_cfs"),
            "regulated_record_low_date": regulated.get("record_low_date"),
            "amount_pct_regulated_record_low": percent(amount, regulated.get("record_low_cfs")),
            "regulated_period": regulated.get("period"),
            "regulated_end_year": regulated.get("end_year"),
            "regulated_record_low_label": regulated_low_label(regulated.get("end_year")) if regulated else None,
            "regulated_low_p10_month": reg_month, "regulated_low_p10_cfs": reg_p10,
            "amount_pct_regulated_low_p10": percent(amount, reg_p10),
            "regulated_note": regulated.get("note"),
            "targets": [{**t, "amount_pct": percent(amount, t["cfs"])} for t in targets],
        })
    notes = []
    if not has_stats:
        notes.append("Flow percentiles by month and the record low: not available (the gage statistics file "
                     "was not published with this data).")
    if on_missouri and not has_targets:
        notes.append("Missouri River navigation targets: not available (the targets file was not published with this data).")
    # Long records: say which begin before upstream dams changed flows.
    with_regulated = [r for r in rows if r["regulated_record_low_cfs"] is not None]
    if with_regulated:
        notes.append(with_regulated[0]["regulated_note"] or (
            "The Corps of Engineers dates full operation of the Missouri River main-stem reservoir system to 1967."))
        notes.append("For " + _names(with_regulated) + ", the report shows the whole record and the period since "
                     "October 1967 side by side.")
    early = [r for r in rows if r["begin_year"] is not None and r["begin_year"] < DAMS_YEAR]
    if early:
        notes.append("Long records include years before upstream dams changed flows: "
                     + "; ".join(f"{r['name']} from {r['begin_year']}" for r in early) + ".")
    chosen = min(rows, key=lambda r: r["river_mi"]) if rows else None
    return {"gages": rows, "chosen": chosen, "has_stats": has_stats, "on_missouri": on_missouri, "notes": notes}


def _names(rows):
    """Gage names joined for a sentence: "A", "A and B", or "A, B and C"."""
    names = [r["name"] for r in rows]
    return names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1]


def flow_section(req, scenario, context, data):
    """
    The "Flow context" report section: one row per nearest gage, the record
    low and median for each period (whole record, and since October 1967 on
    the Missouri River main stem), the chosen months' percentiles for each
    period, and navigation targets.
    """
    from analysis.query import source_line, table
    months_label = scenario["months_text"]
    rows = []
    for g in context["gages"]:
        month = MONTH_NAMES[g["low_p10_month"] - 1] if g["low_p10_month"] else None
        rows.append({
            "name": g["name"], "id": g["id"], "where": g["where"], "river_mi": g["river_mi"],
            "today_cfs": g["today_cfs"], "today_date": g["today_date"],
            "amount_pct_today": g["amount_pct_today"],
            "low_p10_cfs": g["low_p10_cfs"],
            "low_p10_month": month or NOT_AVAILABLE,
            "amount_pct_low_p10": g["amount_pct_low_p10"],
        })
    # Record low and median, one row per gage and period.
    record_rows = []
    for g in context["gages"]:
        whole = _period_label(g["begin_year"], g["end_year"], False)
        record_rows.append({"gage": g["name"], "item": g["record_low_label"], "cfs": g["record_low_cfs"],
                            "date": g["record_low_date"], "amount_pct": g["amount_pct_record_low"]})
        if g["regulated_record_low_cfs"] is not None:
            record_rows.append({"gage": g["name"], "item": g["regulated_record_low_label"],
                                "cfs": g["regulated_record_low_cfs"], "date": g["regulated_record_low_date"],
                                "amount_pct": g["amount_pct_regulated_record_low"]})
        record_rows.append({"gage": g["name"], "item": f"Median daily flow, {whole[0].lower() + whole[1:]}",
                            "cfs": g["median_cfs"], "date": None, "amount_pct": percent(req.get("cfs"), g["median_cfs"])})
        if g["regulated_median_cfs"] is not None:
            since = _period_label(None, g["regulated_end_year"], True)
            record_rows.append({"gage": g["name"], "item": f"Median daily flow, {since[0].lower() + since[1:]}",
                                "cfs": g["regulated_median_cfs"], "date": None,
                                "amount_pct": percent(req.get("cfs"), g["regulated_median_cfs"])})
    # The chosen months' percentiles, for the whole record and (when present) since October 1967.
    month_rows = []
    for g in context["gages"]:
        periods = [(_period_label(g["begin_year"], g["end_year"], False), g["monthly"])]
        if g["regulated_monthly"]:
            periods.append((_period_label(None, g["regulated_end_year"], True), g["regulated_monthly"]))
        for label, monthly in periods:
            for m in scenario["months"]:
                row = monthly.get(str(m))
                month_rows.append({"gage": g["name"], "period": label, "month": MONTH_NAMES[m - 1],
                                   **{k: (row or {}).get(k) for k in PERCENTILES}})
    target_rows = [{"gage": g["name"], "label": t["label"], "season": t.get("season"), "cfs": t["cfs"],
                    "amount_pct": t["amount_pct"]} for g in context["gages"] for t in g["targets"]]
    summary = []
    chosen = context["chosen"]
    if chosen is None:
        summary.append("No streamgage on the traced river, so the flow context is not available.")
    else:
        summary.append(
            f"{chosen['name']}: {show(chosen['today_cfs'])} cubic feet per second on {day_text(chosen['today_date'])}; "
            f"the amount to compare is {percent_text(chosen['amount_pct_today'])}% of that flow.")
        if chosen["low_p10_cfs"] is not None:
            summary.append(
                f"Lowest 10th-percentile flow of the chosen months ({months_label}): {show(chosen['low_p10_cfs'])} cfs in "
                f"{MONTH_NAMES[chosen['low_p10_month'] - 1]}; the amount is {percent_text(chosen['amount_pct_low_p10'])}% of it.")
        else:
            summary.append(f"Flow percentiles for the chosen months ({months_label}): not available.")
        if chosen["regulated_low_p10_cfs"] is not None:
            summary.append(
                f"Since October 1967 (after the reservoir system filled), the lowest 10th-percentile flow of the chosen "
                f"months is {show(chosen['regulated_low_p10_cfs'])} cfs in "
                f"{MONTH_NAMES[chosen['regulated_low_p10_month'] - 1]}; the amount is "
                f"{percent_text(chosen['amount_pct_regulated_low_p10'])}% of it.")
        if chosen["record_low_cfs"] is not None:
            summary.append(f"{chosen['record_low_label']}: {show(chosen['record_low_cfs'])} cfs "
                           f"({day_text(chosen['record_low_date'])}).")
        if chosen["regulated_record_low_cfs"] is not None:
            summary.append(f"{chosen['regulated_record_low_label']}: {show(chosen['regulated_record_low_cfs'])} cfs "
                           f"({day_text(chosen['regulated_record_low_date'])}).")
    tables = [
        table("flow_context", f"Flow at the nearest gages, and the amount to compare ({months_label})",
              [("name", "Gage"), ("id", "Site ID"), ("where", "Where"), ("river_mi", "River miles"),
               ("today_cfs", "Flow (cfs)"), ("today_date", "Date"), ("amount_pct_today", "Amount as % of flow"),
               ("low_p10_cfs", "Lowest 10th percentile of the chosen months, whole record (cfs)"),
               ("low_p10_month", "In month"),
               ("amount_pct_low_p10", "Amount as % of that 10th percentile")],
              rows, "No streamgage on the traced river."),
        table("flow_record", "Lowest and median daily flow at the nearest gages, by period (final, reviewed data only)",
              [("gage", "Gage"), ("item", "Item"), ("cfs", "Flow (cfs)"), ("date", "Date"),
               ("amount_pct", "Amount as % of it")],
              record_rows if context["has_stats"] else [],
              "Record low and median: not available."),
        table("flow_months", f"Daily flow percentiles by month ({months_label})",
              [("gage", "Gage"), ("period", "Period"), ("month", "Month"), ("p10", "10th (cfs)"), ("p25", "25th (cfs)"),
               ("p50", "50th, median (cfs)"), ("p75", "75th (cfs)"), ("p90", "90th (cfs)")],
              month_rows if context["has_stats"] else [],
              "Flow percentiles by month: not available."),
    ]
    if context["on_missouri"]:
        tables.append(table("nav_targets", "Missouri River navigation flow targets at these gages",
                            [("gage", "Gage"), ("label", "Target"), ("season", "Season"), ("cfs", "Flow (cfs)"),
                             ("amount_pct", "Amount as % of target")],
                            target_rows, "Navigation targets: not available."))
    sources = [source_line(data, "streamgages.geojson")]
    for name in ("gage_statistics.json", "navigation_targets.json"):
        if data.get(name):
            sources.append(source_line(data, name))
    return {
        "id": "flow", "title": "Flow context",
        "summary": summary,
        "tables": tables,
        "notes": context["notes"] + [
            "Percentiles describe past daily mean flows in each month: about 10% of days were lower than the 10th "
            "percentile. Each month's value is the median of that month's daily percentiles (one for each calendar "
            "day), so it is approximate.",
            PROVISIONAL_NOTE,
            "The amount is compared with the lowest 10th percentile among the chosen months; the month is named.",
        ],
        "sources": sources,
    }


def flow_graphic(req, scenario, context, data):
    """graphics.flow for the nearest gage (see the graphics contract)."""
    chosen = context["chosen"]
    if chosen is None:
        return {"gage_label": None, "gage_id": None, "months": scenario["months"], "series": [], "monthly": {},
                "record_low_cfs": None, "record_low_date": None, "record_low_label": None,
                "regulated_monthly": {}, "regulated_record_low_cfs": None, "regulated_record_low_date": None,
                "regulated_period": None, "regulated_record_low_label": None, "regulated_median_cfs": None,
                "targets": [], "amount_cfs": req.get("cfs"),
                "note": "Not available: no streamgage on the traced river.", "source": None, "as_of": None}
    series, meta = series_for(data, chosen["id"])
    notes = list(context["notes"])
    if not series:
        notes.append("Daily flow series not available for this gage.")
    notes.append(PROVISIONAL_NOTE)
    return {
        "gage_label": chosen["name"], "gage_id": chosen["id"],
        "months": scenario["months"],
        "series": series,
        "monthly": chosen["monthly"],
        "record_low_cfs": chosen["record_low_cfs"], "record_low_date": chosen["record_low_date"],
        "median_cfs": chosen["median_cfs"], "period": chosen["period"],
        # The exact label for the whole-record low, "Lowest daily flow, whole record (1928-2026)".
        "record_low_label": chosen["record_low_label"],
        # Missouri River main stem only: the same facts since October 1967, when the
        # Corps of Engineers' reservoir system had filled. Empty or null elsewhere.
        "regulated_monthly": chosen["regulated_monthly"],
        "regulated_record_low_cfs": chosen["regulated_record_low_cfs"],
        "regulated_record_low_date": chosen["regulated_record_low_date"],
        "regulated_period": chosen["regulated_period"],
        "regulated_median_cfs": chosen["regulated_median_cfs"],
        # "Lowest daily flow since the reservoir system filled (Oct 1967-2026)", or null.
        "regulated_record_low_label": chosen["regulated_record_low_label"],
        "regulated_low_p10_cfs": chosen["regulated_low_p10_cfs"],
        "regulated_low_p10_month": chosen["regulated_low_p10_month"],
        "amount_pct_regulated_low_p10": chosen["amount_pct_regulated_low_p10"],
        "targets": [{"label": t["label"], "cfs": t["cfs"]} for t in chosen["targets"] if t["cfs"] is not None],
        "today_cfs": chosen["today_cfs"], "today_date": chosen["today_date"],
        "amount_cfs": req.get("cfs"),
        # The amount as a percent of today's flow, and of the lowest 10th percentile
        # among the chosen months (that month is named, 1 to 12).
        "amount_pct_today": chosen["amount_pct_today"],
        "low_p10_cfs": chosen["low_p10_cfs"], "low_p10_month": chosen["low_p10_month"],
        "amount_pct_low_p10": chosen["amount_pct_low_p10"],
        "note": " ".join(notes) or None,
        "source": "USGS daily mean flows (provisional)" + ("; flow statistics published with the hub's data"
                                                           if context["has_stats"] else ""),
        "as_of": (meta.get("data_date") or chosen["today_date"]),
    }


# ---- River profile ---------------------------------------------------------------------

def _joined_line(trace):
    """The traced river as one line in the direction of flow (upstream part, then downstream part)."""
    up, down = trace.get("up_line") or [], trace.get("down_line") or []
    return up + down[1:] if up and down else (up or down)


def river_profile(req, trace, surface, data):
    """
    Everything on the traced river by signed river mile, for graphics.profile
    and the "River profile" table. Lakes are added here (their dams on the
    traced line); gages, dams and plants come from the trace itself.
    """
    if not trace.get("available"):
        return {"items": [], "line_miles": None, "available": False, "reason": trace.get("reason")}
    items = [{"river_mi": 0.0, "kind": "site", "label": "Site", "detail": (
        f"Amount to compare: {show(req['cfs'], 2)} cfs" if req.get("cfs") is not None else "Amount not entered")}]
    for row in trace["rows"]:
        signed = -row["river_mi"] if row["where"] == "Upstream" else row["river_mi"]
        props = row.get("props") or {}
        if row["layer"] == "gage":
            detail = (f"{show(props.get('flow_cfs'))} cfs on {day_text(props.get('flow_date'))}"
                      if props.get("flow_cfs") is not None else "Flow not available")
            items.append({"river_mi": signed, "kind": "gage", "label": row["name"], "id": row["id"], "detail": detail})
        elif row["layer"] == "dam":
            items.append({"river_mi": signed, "kind": "dam", "label": row["name"], "id": row["id"],
                          "detail": f"Dam record {row['id']}"})
        elif row["layer"] == "plant":
            withdrawal = props.get("withdrawal_mgd")
            detail = (f"Withdrawal {show(withdrawal, 1)} million gal/day ({props.get('water_year') or 'year not available'})"
                      if withdrawal is not None else "Withdrawal not available")
            items.append({"river_mi": signed, "kind": "power_plant", "label": row["name"], "id": row["id"],
                          "detail": detail})
    items += _lakes_on_trace(req, trace, data)
    items.sort(key=lambda item: item["river_mi"])
    return {"items": items, "available": True, "reason": None}


def _lakes_on_trace(req, trace, data):
    """Lakes (Lakes tab file and Corps release records) whose dam sits on the traced river, within the trace distance."""
    line = _joined_line(trace)
    if len(line) < 2:
        return []
    site_along, _ = locate_on_line(req["lat"], req["lon"], line)
    found, seen = [], []
    candidates = []
    for feature in features(data, "lakes.geojson"):
        if (feature.get("geometry") or {}).get("coordinates"):
            lat, lon = point_of(feature)
            props = feature["properties"]
            detail = (f"Conservation pool {show(props.get('pct_full'), 0)}% full on {day_text(props.get('pct_date'))}"
                      if props.get("pct_full") is not None else "Percent full not available")
            candidates.append((lat, lon, props.get("lake_name") or props.get("lake_id"), detail))
    for record in (data.get("corps_reservoirs.json") or {}).get("data", []):
        if record.get("lat") is not None and record.get("lon") is not None:
            detail = (f"Release {show(record.get('outflow_cfs'))} cfs on {day_text(record.get('value_date'))}"
                      if record.get("outflow_cfs") is not None else "Release not available")
            candidates.append((record["lat"], record["lon"], record.get("name"), detail))
    for lat, lon, name, detail in candidates:
        if distance_miles(req["lat"], req["lon"], lat, lon) > req["trace_mi"] + LAKE_NEAR_RIVER_MILES:
            continue
        if any(distance_miles(lat, lon, s[0], s[1]) <= 2.0 for s in seen):
            continue  # the same lake from both files
        along, away = locate_on_line(lat, lon, line)
        signed = along - site_along
        if away <= LAKE_NEAR_RIVER_MILES and abs(signed) <= req["trace_mi"]:
            seen.append((lat, lon))
            found.append({"river_mi": signed, "kind": "lake", "label": name, "detail": detail})
    return found


def profile_section(req, profile, trace):
    """The "River profile" report section: every item on the traced river in order, upstream first."""
    from analysis.query import table
    kinds = {"site": "Site", "gage": "Streamgage", "dam": "Dam", "power_plant": "Power plant", "lake": "Lake"}
    rows = [{"river_mi": round(item["river_mi"], 1), "kind": kinds.get(item["kind"], item["kind"]),
             "label": item["label"], "detail": item["detail"]} for item in profile["items"]]
    return {
        "id": "river", "title": "River profile",
        "summary": ([f"{trace.get('river_name') or 'The traced river'}, {show(req['trace_mi'])} river miles up and down "
                     f"from the site: {len(rows) - 1} record(s) along it."] if profile["available"]
                    else ["River profile: not available. " + (profile.get("reason") or "")]),
        "tables": [table("profile", "Along the traced river, upstream (negative) to downstream (positive)",
                         [("river_mi", "River miles from the site"), ("kind", "Type"), ("label", "Name"),
                          ("detail", "Detail")],
                         rows, "River trace not available.")],
        "notes": ["River miles are measured along the traced line; negative is upstream of the site."],
        "sources": [],
    }


def profile_graphic(req, profile, trace, surface):
    """graphics.profile (see the graphics contract)."""
    nearest = min(surface.get("gages", []), key=lambda g: g["river_mi"], default=None)
    return {
        "upstream_mi": req["trace_mi"], "downstream_mi": req["trace_mi"],
        "river_name": trace.get("river_name"),
        "items": [{k: item[k] for k in ("river_mi", "kind", "label", "detail")} for item in profile["items"]],
        "today_cfs": nearest.get("flow_cfs") if nearest else None,
        "today_gage": nearest.get("name") if nearest else None,
        "amount_cfs": req.get("cfs"),
        "note": None if profile["available"] else "Not available: " + (profile.get("reason") or "the river trace did not run."),
        "source": "River trace: USGS Network-Linked Data Index; gages: USGS; dams: National Inventory of Dams; "
                  "plants: EIA; lakes: Corps of Engineers",
        "as_of": nearest.get("flow_date") if nearest else None,
    }
