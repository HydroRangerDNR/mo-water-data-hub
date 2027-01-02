"""
Drought declaration status, as a dated fact (§ 640.406.12).

§ 640.406.12 reads: "Whenever a state of emergency is declared by the governor under section 44.100 for all or any part of the state, based on drought conditions, the department shall reevaluate any existing water exportation permit."

A governor's order has an order number and a date. A U.S. Drought Monitor
category is a weekly map. The report shows the two side by side and never
merges them.

Reads site/data/drought_declarations.json (optional). Lists every order in
force on the file's data date that covers the site's county or the whole
state, with whether the order's text declares a state of emergency citing
section 44.100 (a fact a person recorded from each order's text). An order
that does declare one is listed whatever counties it names, because
subsection 12 covers "all or any part of the state"; so is an order whose
text has not been checked for that, so the survey never says "none" while
one is unknown. Some orders also cover any county that enters drought later
(later_counties_from). Whether such an order covers a county it does not name
takes reading the order, so the survey says to check it, with its link, and
never that no order covers the county. When the file is missing the section
reads "not available".

The data date is the day a person last checked the list. The data refresh marks
an order "expired" once its end date passes, which can be before the list is
checked again. The order was still in force on the data date, so the dates
decide, not the word, and the survey gives the end date wherever it names the
order. A later order can extend an earlier one as a whole (extended_by): then the
last of their end dates is the order's own.
"""

from datetime import date

from analysis.query import NOT_AVAILABLE, day_text
from analysis.words import count, listed

DECLARATIONS_FILE = "drought_declarations.json"
RECENT_SHOWN = 5   # how many past orders naming the county are listed for context
COUNTIES_NAMED = 6  # an emergency's counties are all named up to this many
# later_counties_from: the Drought Monitor level from which an order also covers counties it does not name.
LATER_LEVELS = {1: "moderate drought or worse", 2: "severe drought or worse"}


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


def counties_named(order, county_name=None):
    """
    Where an order applies, for a sentence: "the whole state", "Butler
    County", "Butler, Carter and Ripley Counties", or for a long list "31
    counties, among them Cole County" (the site's county when it is named).
    """
    if _covers(order, None, None):
        return "the whole state"
    names = order.get("counties") or order.get("area") or []
    names = [names] if isinstance(names, str) else [str(n) for n in names]
    if not names:
        return "counties not listed in the record"
    if len(names) > COUNTIES_NAMED:
        here = county_name if county_name and _covers(order, county_name, None) else listed(names[:3])
        return f"{len(names)} counties, among them {here}"
    if len(names) == 1:
        return names[0]
    return listed(n.replace(" County", "") for n in names) + " Counties"


def declaration_status(place, data):
    """
    Orders in force on the data date: every one that declares a drought
    emergency under section 44.100, wherever in the state; then the others
    that cover the site's county or the state, and any elsewhere whose text
    has not been checked for an emergency (under_44_100 is None). Returns {"available", "as_of",
    "orders": [...], "check", "source"}; an order's "covers_site" says whether it
    covers the site, and "emergency" whether it is a drought emergency.
    "ended" is true for one that was in force on the data date and has ended since.
    "check": when no order in force covers the site, those that also cover
    counties entering drought later, as [{"order", "text", "url"}].
    """
    raw = data.get(DECLARATIONS_FILE)
    if not raw:
        return {"available": False, "as_of": None, "orders": [], "check": [], "source": None}
    metadata = raw.get("metadata", {})
    as_of_text = (metadata.get("data_date") or raw.get("as_of")
                  or (metadata.get("retrieved_utc") or "")[:10] or None)
    as_of = _day(as_of_text)
    county = place.get("county") or {}
    orders, history, check = [], [], []
    items = raw.get("declarations", raw.get("data", raw.get("orders", [])))
    by_id = {order.get("id"): order for order in items if isinstance(order, dict)} if isinstance(items, list) else {}
    for order in items if isinstance(items, list) else []:
        if not isinstance(order, dict):
            continue
        covers = _covers(order, county.get("name"), county.get("geoid"))
        under_44_100 = _flag(order.get("states_emergency_under_44_100", order.get("under_44_100")))
        later = None if covers else LATER_LEVELS.get(order.get("later_counties_from"))
        if not covers and not later and under_44_100 is False:
            continue
        start = _day(order.get("effective") or order.get("signed") or order.get("date") or order.get("start"))
        end = _day(order.get("expires") or order.get("end") or order.get("end_date") or order.get("rescinded"))
        status = str(order.get("status") or "").strip().lower()
        own_end, longer = order.get("expires") or order.get("end") or order.get("end_date"), _extension(order, by_id, as_of)
        if longer and end and status != "rescinded":
            end, status = _day(longer["expires"]), str(longer.get("status") or "").strip().lower()
        else:
            longer = None
        ended = status == "expired"
        if status in ("rescinded", "ended", "superseded") or (ended and None in (as_of, start, end)):
            in_force = False
        elif as_of is None or start is None:
            in_force = status in ("in force", "active", "current")
        else:
            in_force = start <= as_of and (end is None or end >= as_of)
        row = {
            "order": order.get("order") or order.get("id") or order.get("number") or NOT_AVAILABLE,
            "title": order.get("title") or order.get("kind") or NOT_AVAILABLE,
            "signed": order.get("signed") or order.get("date") or order.get("effective"),
            "ends": longer["expires"] if longer else own_end,
            "own_end": own_end, "extended_by": longer["id"] if longer else None,
            "status": "In force" if in_force and not ended else (status.capitalize() or "Not in force"),
            "ended": ended,
            "area": ("Statewide" if _covers(order, None, None) else (county.get("name") or "the county") if covers
                     else counties_named(order)),
            "under_44_100": under_44_100,
            "covers_site": covers, "emergency": under_44_100 is True,
            "counties": counties_named(order, county.get("name")),
            "area_note": order.get("area_note"),
            "url": order.get("url") or order.get("source_url"),
        }
        if covers:
            history.append(row)
        if in_force and (covers or under_44_100 is not False):
            orders.append(row)
        if in_force and later:
            also = (f"{row['order']}, which ended {day_text(row['ends'])}, also covered counties that later entered" if ended
                    else f"{row['order']} also covers counties that later enter")
            check.append({"order": row["order"], "url": row["url"],
                          "text": f"{also} {later}. It does not name {county.get('name') or 'the county'}; check the order."})
    if any(o["covers_site"] for o in orders):
        check = []
    orders.sort(key=lambda r: (not r["emergency"], r["ended"]))   # emergencies first; otherwise the file's order
    history.sort(key=lambda r: str(r["signed"] or ""), reverse=True)
    return {"available": True, "as_of": as_of_text, "orders": orders, "history": history[:RECENT_SHOWN], "check": check,
            "source": metadata.get("source") or "Governor's executive orders"}


def _extension(order, by_id, as_of):
    """The order that carries this one on past its own end date (the last of them, signed by the data date); else None."""
    own = _day(order.get("expires"))
    later = [by_id[name] for name in order.get("extended_by") or [] if name in by_id]
    later = [o for o in later if own and _day(o.get("expires")) and _day(o["expires"]) > own
             and not (as_of and _day(o.get("signed")) and _day(o["signed"]) > as_of) and str(o.get("status")).lower() != "rescinded"]
    return max(later, key=lambda o: _day(o["expires"]), default=None)


def ends_words(order, show=day_text):
    """
    When an order ends: "Apr 1, 2026", or "Apr 1, 2026; extended to Sep 1, 2026 by EO 26-09". show writes each date: the
    orders tables pass str, which keeps the file's own form ("2026-04-01"), as in the rest of their two date columns.
    """
    if not order["extended_by"]:
        return show(order["ends"])
    return f"{show(order['own_end'])}; extended to {show(order['ends'])} by {order['extended_by']}"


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
        return {"order": o["order"], "title": o["title"], "signed": o["signed"], "ends": ends_words(o, str) if o["ends"] else "No end date stated",
                "status": o["status"], "area": o["area"], "under_44_100": flag_text(o["under_44_100"]),
                "area_note": o.get("area_note") or ""}
    rows = [row(o) for o in status["orders"]]
    emergencies = [o for o in status["orders"] if o["emergency"]]
    unknown = [o for o in status["orders"] if o["under_44_100"] is None and not o["covers_site"]]
    covering = [o for o in status["orders"] if o["covers_site"]]
    history_rows = [row(o) for o in status.get("history", [])]
    if not status["available"]:
        summary = ["Drought declarations by the governor: not available (the declarations file was not published "
                   "with this data)."]
        empty = "not available"
    elif covering:
        summary = [f"{count(len(covering), 'declaration')} in force on {day_text(status['as_of'])} {'covers' if len(covering) == 1 else 'cover'} "
                   f"{drought.get('county_name') or 'the site'} or the whole state."
                   + "".join(f" {o['order']} ended {day_text(o['ends'])}." for o in covering if o["ended"] and not o["emergency"])]
        empty = ""
    elif status["check"]:
        summary = [f"No drought declaration in force on {day_text(status['as_of'])} names "
                   f"{drought.get('county_name') or 'the county'} or covers the whole state."]
        empty = "No declaration in force names the county or covers the whole state."
    else:
        summary = [f"No drought declaration in force on {day_text(status['as_of'])} covers "
                   f"{drought.get('county_name') or 'the site'} or the whole state."]
        empty = "No declaration in force covers the county or the state."
    summary = [f"{o['order']}, signed {day_text(o['signed'])}"
               + (f" and ended {day_text(o['ends'])}, declared" if o["ended"] else ", declares")
               + f" a drought emergency under section 44.100 for {o['counties']}. Subsection 12 covers an emergency in any part "
               "of the state." for o in emergencies] + summary
    summary += [o["text"] for o in status["check"]]
    summary += [f"{o['order']}, signed {day_text(o['signed'])}, is in force for {o['counties']}. Whether it declares a drought "
                "emergency under section 44.100 is not verified." for o in unknown]
    summary.append(f"Separately, the U.S. Drought Monitor category at the site is {drought['site']}; "
                   "that is a weekly map, not a declaration.")
    return {
        "id": "declarations", "title": "Drought declarations",
        "summary": summary,
        "links": [{"after": o["text"], "text": f"Read {o['order']}", "url": o["url"]} for o in status["check"] if o["url"]],
        "tables": [
            table("declarations", "Governor's drought declarations in force for the county or the state"
                  + (", and drought emergencies anywhere in the state" if emergencies else "")
                  + (", and orders elsewhere not yet checked for an emergency" if unknown else ""),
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
