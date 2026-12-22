"""
Drought declaration status, as a dated fact (§ 640.406.12).

§ 640.406.12 reads: "Whenever a state of emergency is declared by the governor under section 44.100 for all or any part of the state, based on drought conditions, the department shall reevaluate any existing water exportation permit."

A governor's order has an order number and a date. A U.S. Drought Monitor
category is a weekly map. The report shows the two side by side and never
merges them.

Reads site/data/drought_declarations.json (optional). Lists every order in
force on the file's data date that covers the site's county or the whole
state, with whether the order's text declares a state of emergency citing
section 44.100 (a fact a person recorded from each order's text). When the
file is missing the section reads "not available".
"""

from datetime import date

from analysis.query import NOT_AVAILABLE, day_text

DECLARATIONS_FILE = "drought_declarations.json"
RECENT_SHOWN = 5   # how many past orders naming the county are listed for context


def _day(value):
    """A date from YYYY-MM-DD text (a longer time is cut to its date); None if missing or not a date."""
    if not value:
        return None
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


def _flag(value):
    """True, False or None (unknown) from a yes/no field."""
    if isinstance(value, bool):
        return value
    text = str(value or "").strip().lower()
    if text in ("true", "yes", "y"):
        return True
    if text in ("false", "no", "n"):
        return False
    return None


def _covers(order, county_name, county_geoid):
    """True when an order covers the whole state, or names the county (by name or code)."""
    if _flag(order.get("statewide")) or str(order.get("area") or "").strip().lower() in ("statewide", "all"):
        return True
    listed = order.get("counties") or order.get("area") or []
    if isinstance(listed, str):
        listed = [listed]
    listed = list(listed) + list(order.get("area_geoids") or [])
    wanted = {str(county_geoid or ""), (county_name or "").lower(), (county_name or "").lower().replace(" county", "")}
    for item in listed:
        text = str(item).strip().lower()
        if text in ("all", "statewide") or text in wanted or text.replace(" county", "") in wanted:
            return True
    return False


def declaration_status(place, data):
    """
    Orders in force on the data date that cover the site's county or the state.
    Returns {"available", "as_of", "orders": [...], "source"}.
    """
    raw = data.get(DECLARATIONS_FILE)
    if not raw:
        return {"available": False, "as_of": None, "orders": [], "source": None}
    metadata = raw.get("metadata", {})
    as_of_text = (metadata.get("data_date") or raw.get("as_of")
                  or (metadata.get("retrieved_utc") or "")[:10] or None)
    as_of = _day(as_of_text)
    county = place.get("county") or {}
    orders, history = [], []
    items = raw.get("declarations", raw.get("data", raw.get("orders", [])))
    for order in items if isinstance(items, list) else []:
        if not isinstance(order, dict) or not _covers(order, county.get("name"), county.get("geoid")):
            continue
        start = _day(order.get("effective") or order.get("signed") or order.get("date") or order.get("start"))
        end = _day(order.get("expires") or order.get("end") or order.get("end_date") or order.get("rescinded"))
        status = str(order.get("status") or "").strip().lower()
        if status in ("expired", "rescinded", "ended", "superseded"):
            in_force = False
        elif as_of is None or start is None:
            in_force = status in ("in force", "active", "current")
        else:
            in_force = start <= as_of and (end is None or end >= as_of)
        row = {
            "order": order.get("order") or order.get("id") or order.get("number") or NOT_AVAILABLE,
            "title": order.get("title") or order.get("kind") or NOT_AVAILABLE,
            "signed": order.get("signed") or order.get("date") or order.get("effective"),
            "ends": order.get("expires") or order.get("end") or order.get("end_date"),
            "status": "In force" if in_force else (status.capitalize() or "Not in force"),
            "area": "Statewide" if _covers(order, None, None) else (county.get("name") or "the county"),
            "under_44_100": _flag(order.get("states_emergency_under_44_100", order.get("under_44_100"))),
            "area_note": order.get("area_note"),
            "url": order.get("url") or order.get("source_url"),
        }
        history.append(row)
        if in_force:
            orders.append(row)
    history.sort(key=lambda r: str(r["signed"] or ""), reverse=True)
    return {"available": True, "as_of": as_of_text, "orders": orders, "history": history[:RECENT_SHOWN],
            "source": metadata.get("source") or "Governor's executive orders"}


# The column heading for the section 44.100 fact: what a person found in the order's text.
FLAG_HEADING = "Order's text declares a state of emergency citing section 44.100"


def flag_text(value):
    """How the section 44.100 fact reads in a table, under FLAG_HEADING."""
    return {True: "Yes", False: "No", None: "Not verified in the record"}[value]


def declarations_section(status, drought, data, quote):
    """The "Drought declarations" section: orders in force, beside (not merged with) the Drought Monitor category."""
    from analysis.query import source_line, table
    def row(o):
        """One order as a table row."""
        return {"order": o["order"], "title": o["title"], "signed": o["signed"], "ends": o["ends"] or "No end date stated",
                "status": o["status"], "area": o["area"], "under_44_100": flag_text(o["under_44_100"]),
                "area_note": o.get("area_note") or ""}
    rows = [row(o) for o in status["orders"]]
    history_rows = [row(o) for o in status.get("history", [])]
    if not status["available"]:
        summary = ["Drought declarations by the governor: not available (the declarations file was not published "
                   "with this data)."]
        empty = "not available"
    elif rows:
        summary = [f"{len(rows)} declaration(s) in force on {day_text(status['as_of'])} cover "
                   f"{drought.get('county_name') or 'the site'} or the whole state."]
        empty = ""
    else:
        summary = [f"No drought declaration in force on {day_text(status['as_of'])} covers "
                   f"{drought.get('county_name') or 'the site'} or the whole state."]
        empty = "No declaration in force covers the county or the state."
    summary.append(f"Separately, the U.S. Drought Monitor category at the site is {drought['site']}; "
                   "that is a weekly map, not a declaration.")
    return {
        "id": "declarations", "title": "Drought declarations",
        "summary": summary,
        "tables": [
            table("declarations", "Governor's drought declarations in force for the county or the state",
                  [("order", "Order"), ("title", "Title"), ("signed", "Signed"), ("ends", "Ends"),
                   ("area", "Area"), ("under_44_100", FLAG_HEADING)], rows, empty),
            table("declarations_recent", f"Most recent drought orders in the file that named "
                                         f"{drought.get('county_name') or 'the county'} or the state (any status)",
                  [("order", "Order"), ("signed", "Signed"), ("ends", "Ends"), ("status", "Status"),
                   ("under_44_100", FLAG_HEADING), ("area_note", "What the order's area covers")],
                  history_rows, "None in the file." if status["available"] else "not available"),
        ],
        "notes": [f"§ 640.406.12: “{quote}”",
                  "A Drought Monitor category is shown in the Drought section; it is a different thing from a declaration."],
        "sources": [source_line(data, DECLARATIONS_FILE)] if status["available"] else [],
    }
