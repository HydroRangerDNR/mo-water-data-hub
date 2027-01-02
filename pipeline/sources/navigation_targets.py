"""
Source: Missouri River navigation flow targets from the U.S. Army Corps of
Engineers' Master Water Control Manual, kept by hand in
pipeline/reference/navigation_targets.json.

What it is used for: on the Missouri River the site survey can draw the
Corps' navigation flow targets beside the river's flow, as reference lines
with their source. The targets are flows (cubic feet per second) at four
places below Gavins Point Dam (Sioux City, Omaha, Nebraska City and Kansas
City) that the Corps uses to guide reservoir releases in the navigation
season: one value for "full service" and one for "minimum service".

Why by hand: the targets are in the Corps' Master Manual (a document, not
data) and change only when the Manual is revised. A person read them from
the Manual (2018 revision, Table VII-1) and the 2025-2026 Annual Operating
Plan (Plate 3), and recorded where each comes from. Any value that could
not be read in those documents is null, never guessed.

Each run this script
  1. checks the reference file (required fields, whole-number flows with
     minimum service below full service, month-day dates, at least one
     citation with title, revision, place in the document and an https
     address) and stops, publishing nothing, if anything is wrong; then
  2. publishes the checked copy as site/data/navigation_targets.json, with
     "checked" (when this run checked it) and the usual metadata.

The published file has as_of (when a person last checked the Corps
documents), note (plain text), checked, service_levels_cfs (the Manual's
full and minimum service levels), targets (one record per location:
location, full_service_cfs, minimum_service_cfs, season_opening and
season_closing as MM-DD for a normal 8-month season, null where not
published), season_at_mouth, citations and not_verified (what was left
out and why).
"""

import re

from pipeline.reference_check import (check_https_url, check_iso_date, check_required,
                                      check_text, load_reference, same_as_published,
                                      stop_if_problems, write_checked_copy)

SOURCE = {
    "name": "Missouri River navigation flow targets (Master Water Control Manual, 2018 revision)",
    "publisher": "U.S. Army Corps of Engineers, Northwestern Division",
    "url": "https://www.nwd-mr.usace.army.mil/rcc/reports/mmanual/MissouriMainstemMasterManual2018text.pdf",
}

REFERENCE_FILE = "navigation_targets.json"
OUTPUT_FILE = "navigation_targets.json"
CHECK_FILE = OUTPUT_FILE

# The targets change only when the Manual is revised; checked every 30 days, and after every edit (is_published).
REFRESH_DAYS = 30

# What the published file takes from the table: all of it.
FIELDS = ("as_of", "note", "service_levels_cfs", "targets", "season_at_mouth", "citations", "not_verified")

# The four target locations the Manual names, upstream to downstream.
LOCATIONS = ("Sioux City, Iowa", "Omaha, Nebraska", "Nebraska City, Nebraska", "Kansas City, Missouri")

# A month-day date, such as "03-28".
MONTH_DAY = re.compile(r"^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$")


def build():
    """Check the hand-kept navigation targets and publish them. Returns a summary."""
    print("Navigation targets: checking the hand-kept table")
    document = load_reference(REFERENCE_FILE)
    stop_if_problems(validate(document), REFERENCE_FILE)
    path = write_checked_copy(OUTPUT_FILE, published_fields(document), SOURCE, len(document["targets"]),
                              data_date=document["as_of"])
    print(f"Navigation targets: published {len(document['targets'])} locations to {path.name}")
    return {"file": OUTPUT_FILE, "records": len(document["targets"]), **SOURCE}


def published_fields(document):
    """What the published file takes from the table."""
    return {name: document[name] for name in FIELDS}


def is_published():
    """False if the table was edited since it was published. Every kind of run then checks and publishes it (build_all.py)."""
    return same_as_published(OUTPUT_FILE, lambda day: published_fields(load_reference(REFERENCE_FILE)))


def validate(document):
    """Every problem with the hand-kept table, as plain sentences (empty means fine)."""
    problems = []
    check_required(problems, "the table", document, FIELDS)
    check_iso_date(problems, "the table", "as_of", document.get("as_of"))
    check_text(problems, "the table", "note", document.get("note"))

    levels = document.get("service_levels_cfs") or {}
    check_flow_pair(problems, "service_levels_cfs", levels.get("full_service"),
                    levels.get("minimum_service"))

    targets = document.get("targets") or []
    if [t.get("location") for t in targets] != list(LOCATIONS):
        problems.append(f"targets must list exactly {', '.join(LOCATIONS)}, in that order")
    for target in targets:
        where = target.get("location") or "a target with no location"
        check_required(problems, where, target, ("location", "full_service_cfs", "minimum_service_cfs",
                                                 "season_opening", "season_closing"))
        check_flow_pair(problems, where, target.get("full_service_cfs"), target.get("minimum_service_cfs"))
        for field in ("season_opening", "season_closing"):
            check_month_day(problems, where, field, target.get(field))

    mouth = document.get("season_at_mouth") or {}
    for field in ("opening", "closing"):
        check_month_day(problems, "season_at_mouth", field, mouth.get(field))

    citations = document.get("citations")
    if not isinstance(citations, list) or not citations:
        problems.append("citations must be a non-empty list")
    for number, citation in enumerate(citations or [], start=1):
        where = f"citation {number}"
        for field in ("title", "publisher", "revision", "where", "supports"):
            check_text(problems, where, field, citation.get(field))
        check_https_url(problems, where, "url", citation.get("url"))
        check_iso_date(problems, where, "checked", citation.get("checked"))
    if not isinstance(document.get("not_verified"), list):
        problems.append("not_verified must be a list (empty if everything was verified)")
    return problems


def check_flow_pair(problems, where, full, minimum):
    """
    Full and minimum service flows: each a positive whole number of cubic
    feet per second, or null if not verified; when both are known, minimum
    service is below full service.
    """
    for name, value in (("full service", full), ("minimum service", minimum)):
        if value is not None and not (isinstance(value, int) and not isinstance(value, bool) and value > 0):
            problems.append(f"{where}: {name} flow must be a positive whole number of cfs or null, "
                            f"found {value!r}")
    if isinstance(full, int) and isinstance(minimum, int) and minimum >= full:
        problems.append(f"{where}: minimum service ({minimum}) must be below full service ({full})")


def check_month_day(problems, where, field, value):
    """A season date written MM-DD, or null when not published."""
    if value is not None and not (isinstance(value, str) and MONTH_DAY.match(value)):
        problems.append(f"{where}: {field} must be a month-day like '03-28' or null, found {value!r}")
