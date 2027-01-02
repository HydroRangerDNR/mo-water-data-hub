"""
Source: the Missouri governor's executive orders about drought, kept by
hand in pipeline/reference/drought_declarations.json.

What it is used for: the site survey shows, as a dated fact, which drought
orders the governor has signed and whether each order's text declares a
state of emergency citing section 44.100, RSMo. Section 640.406.12, RSMo,
reads:
  "Whenever a state of emergency is declared by the governor under section 44.100 for all or any part of the state, based on drought conditions, the department shall reevaluate any existing water exportation permit."
The file records what each order's own text says; it does not decide what
the statute requires.

Why by hand: the orders are published as documents, not as data, so a
person reads each order and types its facts into the reference file. This
script never changes those facts (but see "in force" below). Each run it
  1. checks the reference file (required fields, real YYYY-MM-DD dates,
     https web addresses, allowed status words, county names that match
     the Census county names, that "expired" agrees with today's date, and
     that as_of is not before the day any order was verified)
     and stops, publishing nothing new, if anything is wrong. An order
     still marked "in force" after the end date written in it is published
     as "expired", with a warning to look for an extension;
  2. looks at the first page of the governor's public list of executive
     orders and, if an order mentioning drought is not in the reference
     file yet, prints a warning for a person to read and add it (the
     warning never adds anything to the file, and a failed look is only
     noted in the log);
  3. publishes the checked copy as site/data/drought_declarations.json,
     with "checked" (when this run checked it) and the usual metadata.

The published file has as_of (the date a person last verified the list),
note (plain text: what the list covers and how to read it), checked, and
declarations: one record per order, with
  id                             "EO 25-29"
  title                          the Secretary of State's description of the order
  signed                         date signed, YYYY-MM-DD
  expires                        end date written in the order, or null
  status                         "in force", "expired", "rescinded" or "not verified"
  area                           "statewide" or a list of Census county names
  area_geoids                    the 5-digit county codes of area (same order)
  area_note                      what the area list covers
  later_counties_from            1 if the order also covers any county that
                                 later enters moderate drought (D1) or worse,
                                 2 if severe (D2) or worse, null if area_note
                                 says no such thing
  states_emergency_under_44_100  "Order's text declares a state of emergency
                                 citing section 44.100": true only if the
                                 order's text both declares a state of
                                 emergency and cites section 44.100; false if
                                 it does not; null if not verified
  extends, extended_by           links between an order and its extensions
  summary                        one neutral sentence
  url                            the order on the Secretary of State's website
  verified                       the date a person read the order's text
"""

import html
import json
import re
import urllib.request
from datetime import date

from pipeline.common import DATA_DIR, USER_AGENT
from pipeline.reference_check import (check_https_url, check_iso_date, check_required,
                                      check_text, iso_date_or_none, load_reference,
                                      same_as_published, stop_if_problems, write_checked_copy)
from pipeline.source_tools import central_today

SOURCE = {
    "name": "Governor's executive orders about drought (hand-kept list, checked each run)",
    "publisher": "Office of the Governor of Missouri; text published by the Missouri Secretary of State",
    "url": "https://www.sos.mo.gov/library/reference/orders",
}

REFERENCE_FILE = "drought_declarations.json"
OUTPUT_FILE = "drought_declarations.json"
CHECK_FILE = OUTPUT_FILE

# Checked every day, so a passed end date or a new order is noticed soon.
REFRESH_DAYS = 1

# The governor's public list of executive orders, newest first.
GOVERNOR_ORDERS_URL = "https://governor.mo.gov/actions/executive-orders"

# The words allowed in "status".
STATUSES = ("in force", "expired", "rescinded", "not verified")

# Fields every declaration must have.
REQUIRED_FIELDS = ("id", "title", "signed", "expires", "status", "area", "later_counties_from",
                   "states_emergency_under_44_100", "summary", "url", "verified")

# How area_note says an order also covers counties entering drought later, and later_counties_from for each.
LATER_COUNTIES = re.compile(r"\blater enters? (moderate|severe)\b")
LATER_LEVELS = {"moderate": 1, "severe": 2}

# An order number as the list writes it: "EO 25-29".
ORDER_ID = re.compile(r"^EO \d{2}-\d{2}$")

# The county names and codes the area lists must use.
COUNTIES_FILE = "missouri_counties.geojson"

# A warning is printed when the list was last verified this many days ago or more.
STALE_AFTER_DAYS = 90


def build():
    """Check the hand-kept list and publish it. Returns a summary."""
    today = central_today()
    print("Drought declarations: checking the hand-kept list")
    document, ended = with_ended_orders_expired(load_reference(REFERENCE_FILE), today)
    for order in ended:
        warn(f"{order} is marked in force in pipeline/reference/{REFERENCE_FILE}, but its end date has passed. It is "
             "published as expired. Look for an extension or rescission and update the list.")
    counties = county_codes()
    stop_if_problems(validate(document, counties, today), REFERENCE_FILE)

    age = (today - date.fromisoformat(document["as_of"])).days
    if age >= STALE_AFTER_DAYS:
        warn(f"The drought order list was last verified {age} days ago ({document['as_of']}); "
             f"please check for new orders.")
    for order in orders_not_in_list(document):
        warn(f"The governor's list shows {order}, which mentions drought and is not in "
             f"pipeline/reference/{REFERENCE_FILE}. Read the order and add it if it belongs.")

    declarations = document["declarations"]
    path = write_checked_copy(OUTPUT_FILE, published_fields(document), SOURCE, len(declarations),
                              data_date=document["as_of"])
    in_force = sum(1 for d in declarations if d["status"] == "in force")
    print(f"Drought declarations: published {len(declarations)} orders "
          f"({in_force} in force) to {path.name}")
    return {"file": OUTPUT_FILE, "records": len(declarations), **SOURCE}


def published_fields(document):
    """What the published file takes from the list."""
    return {name: document[name] for name in ("as_of", "note", "declarations")}


def is_published():
    """False if the list was edited since it was published. Every kind of run then checks and publishes it (build_all.py)."""
    return same_as_published(OUTPUT_FILE, lambda day: published_fields(
        with_ended_orders_expired(load_reference(REFERENCE_FILE), day)[0]))


def with_ended_orders_expired(document, today):
    """
    A copy of the list in which an order marked "in force" whose own end date
    has passed is "expired", and the ids of those orders. An order ends on its
    date whether or not a person has updated the list by then.
    """
    def ended(order):
        expires = iso_date_or_none(order.get("expires"))
        return order.get("status") == "in force" and expires is not None and expires < today

    orders = document.get("declarations")
    if not isinstance(orders, list):  # validate() reports it
        return document, []
    return ({**document, "declarations": [{**order, "status": "expired"} if ended(order) else order for order in orders]},
            [order.get("id") for order in orders if ended(order)])


def county_codes():
    """{Census county name: 5-digit code} for Missouri's 115 counties, from missouri_counties.geojson."""
    path = DATA_DIR / COUNTIES_FILE
    if not path.exists():
        raise RuntimeError(f"{COUNTIES_FILE} is needed to check county names and has not been built")
    with open(path, encoding="utf-8") as f:
        features = json.load(f)["features"]
    return {f["properties"]["name"]: f["properties"]["geoid"] for f in features}


def validate(document, counties, today):
    """
    Every problem with the hand-kept list, as plain sentences (an empty
    list means it is fine to publish).

    document: the reference file's content. counties: {name: code}.
    today: the date to judge "in force" and "expired" against.
    """
    problems = []
    check_required(problems, "the list", document, ("as_of", "note", "declarations"))
    check_iso_date(problems, "the list", "as_of", document.get("as_of"))
    check_text(problems, "the list", "note", document.get("note"))
    declarations = document.get("declarations")
    if not isinstance(declarations, list) or not declarations:
        problems.append("the list: declarations must be a non-empty list")
        return problems

    ids = [d.get("id") for d in declarations]
    for order_id in sorted({i for i in ids if ids.count(i) > 1}, key=str):
        problems.append(f"{order_id} is listed more than once")

    for record in declarations:
        where = record.get("id") or "a declaration with no id"
        check_required(problems, where, record, REQUIRED_FIELDS)
        if not (isinstance(record.get("id"), str) and ORDER_ID.match(record["id"])):
            problems.append(f"{where}: id must look like 'EO 25-29'")
        check_text(problems, where, "title", record.get("title"))
        check_summary(problems, where, record.get("summary"))
        check_https_url(problems, where, "url", record.get("url"))
        check_iso_date(problems, where, "signed", record.get("signed"))
        check_iso_date(problems, where, "expires", record.get("expires"), allow_null=True)
        check_iso_date(problems, where, "verified", record.get("verified"))
        check_dates_and_status(problems, where, record, today)
        check_emergency_flag(problems, where, record)
        check_area(problems, where, record, counties)
        check_later_counties(problems, where, record)

    check_as_of(problems, document, today)
    check_links(problems, declarations)
    return problems


def check_as_of(problems, document, today):
    """
    The list cannot have been checked before its newest order was read, or on
    a day still to come. The survey shows the orders in force on as_of, so an
    order added without moving as_of would be published and then left out.
    """
    as_of = iso_date_or_none(document.get("as_of"))
    if not as_of:  # check_iso_date() reports it
        return
    if as_of > today:
        problems.append(f"the list: as_of {as_of} is in the future")
    for record in document["declarations"]:
        verified = iso_date_or_none(record.get("verified"))
        if verified and verified > as_of:
            problems.append(f"{record.get('id')}: verified on {verified}, after as_of ({as_of}); move as_of to the day "
                            "the whole list was last checked")


def check_summary(problems, where, summary):
    """The summary must be one sentence of text: ending with a full stop and not too long."""
    check_text(problems, where, "summary", summary)
    if isinstance(summary, str) and (not summary.rstrip().endswith(".") or len(summary) > 300):
        problems.append(f"{where}: summary must be one sentence ending with '.' (300 characters at most)")


def check_dates_and_status(problems, where, record, today):
    """
    Dates must be in order and not in the future, and the status word must
    agree with today's date: an order "in force" cannot have an end date
    that has passed, and an "expired" order must have an end date that has.
    """
    signed = iso_date_or_none(record.get("signed"))
    expires = iso_date_or_none(record.get("expires"))
    verified = iso_date_or_none(record.get("verified"))
    status = record.get("status")
    if status not in STATUSES:
        problems.append(f"{where}: status must be one of {', '.join(STATUSES)}, found {status!r}")
    if signed and signed > today:
        problems.append(f"{where}: signed date {signed} is in the future")
    if signed and expires and expires <= signed:
        problems.append(f"{where}: expires ({expires}) must be after signed ({signed})")
    if verified and (verified > today or (signed and verified < signed)):
        problems.append(f"{where}: verified date {verified} must be between the signing date and today")
    if status == "in force" and expires and expires < today:
        problems.append(f"{where}: marked in force, but its end date {expires} has passed; "
                        f"check for an extension or rescission and update the list")
    if status == "expired" and (expires is None or expires > today):
        problems.append(f"{where}: marked expired, but its end date is {record.get('expires')!r}")


def check_emergency_flag(problems, where, record):
    """
    states_emergency_under_44_100 is true, false or null, and null goes
    with status "not verified" (and only with it), because an unread order
    cannot be said to declare, or not declare, a state of emergency.
    """
    flag = record.get("states_emergency_under_44_100")
    if flag not in (True, False, None):
        problems.append(f"{where}: states_emergency_under_44_100 must be true, false or null")
    if (flag is None) != (record.get("status") == "not verified"):
        problems.append(f"{where}: states_emergency_under_44_100 must be null exactly when "
                        f"status is 'not verified'")


def check_area(problems, where, record, counties):
    """The area is "statewide" or a list of Missouri county names (Census spelling), with matching codes."""
    area = record.get("area")
    if area == "statewide":
        if record.get("area_geoids") not in (None, "statewide"):
            problems.append(f"{where}: a statewide order has no area_geoids list")
        return
    if not isinstance(area, list) or not area:
        problems.append(f"{where}: area must be 'statewide' or a non-empty list of county names")
        return
    unknown = [name for name in area if name not in counties]
    if unknown:
        problems.append(f"{where}: area names not found in {COUNTIES_FILE}: {unknown}")
    if len(set(area)) != len(area):
        problems.append(f"{where}: area lists a county more than once")
    geoids = record.get("area_geoids")
    if geoids is not None and geoids != [counties.get(name) for name in area]:
        problems.append(f"{where}: area_geoids do not match the county names in area")


def check_later_counties(problems, where, record):
    """later_counties_from must say what area_note says: the survey reads the field, a person reads the note."""
    found = LATER_COUNTIES.search(record.get("area_note") or "")
    expected = LATER_LEVELS[found.group(1)] if found else None
    if record.get("later_counties_from") != expected:
        problems.append(f"{where}: later_counties_from is {record.get('later_counties_from')!r}, but area_note says {expected!r}")


def check_links(problems, declarations):
    """An extension names the order it extends, and that order lists the extension back."""
    by_id = {d.get("id"): d for d in declarations}
    for record in declarations:
        extends = record.get("extends")
        if extends is None:
            continue
        if not (isinstance(extends, str) and ORDER_ID.match(extends)):
            problems.append(f"{record.get('id')}: extends must be null or an id like 'EO 25-29'")
        elif extends in by_id and record.get("id") not in (by_id[extends].get("extended_by") or []):
            problems.append(f"{extends}: extended_by should list {record.get('id')}")


def orders_not_in_list(document):
    """
    Orders on the first page of the governor's public list that look like
    drought orders but are not in the hand-kept list: their description
    mentions drought, or they extend an order that is in the list (an
    extension's description often names only the order it extends).
    Written like "EO 27-03 (01/15/2027): ...". Returns an empty list if the
    page cannot be read (that is only noted in the log).
    """
    try:
        request = urllib.request.Request(GOVERNOR_ORDERS_URL, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(request, timeout=20) as response:
            page = response.read().decode("utf-8", "replace")
    except Exception as error:  # any network problem: note it and carry on
        print(f"  could not read the governor's list of orders ({error}); not checked tonight")
        return []
    # Drop the page's markup, turn codes such as "&ndash;" into characters,
    # and squeeze runs of spaces, leaving plain text.
    text = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", page)))
    known = {d["id"] for d in document["declarations"]}
    found = []
    # Each entry reads "12/16/2026 – Executive Order 26-24 — Gov. ... (description)";
    # the description runs to the next entry's date.
    entry = re.compile(r"(\d{2}/\d{2}/\d{4})\W+Executive Order (\d{2}-\d{2})\W+(.*?)"
                       r"(?=\d{2}/\d{2}/\d{4}\W+Executive Order|$)")
    for when, number, description in entry.findall(text):
        mentioned = {f"EO {n}" for n in re.findall(r"\b(\d{2}-\d{2})\b", description)}
        if f"EO {number}" in known:
            continue
        if "drought" in description.lower() or mentioned & known:
            found.append(f"EO {number} ({when}): {description.strip()[:120]}")
    return found


def warn(message):
    """Print a warning that GitHub also shows on the run's summary page."""
    print(f"::warning title=Drought declarations::{message}")
