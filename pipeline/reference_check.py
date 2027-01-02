"""
Checks shared by the sources that publish hand-kept tables from
pipeline/reference/ (drought_declarations.py, navigation_targets.py).

A person types those tables from official documents, so the pipeline
checks them every time before publishing: every required field is there,
dates are real dates written YYYY-MM-DD, web addresses are secure (https),
and so on. Each check collects plain-language problems in a list instead
of stopping at the first one, so one run reports everything to fix. The
source then stops the run if the list is not empty: a wrong table is
never published.

Python's built-in standard library only; nothing extra to install.
"""

import json
from datetime import date, datetime

from pipeline.common import DATA_DIR, now_utc_text
from pipeline.hub_tabs import REFERENCE_DIR
from pipeline.source_tools import to_central_date


def load_reference(filename):
    """Open a hand-kept table in pipeline/reference/. Stops if it is missing or unreadable."""
    path = REFERENCE_DIR / filename
    if not path.exists():
        raise RuntimeError(f"The hand-kept table {path} is missing")
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def iso_date_or_none(text):
    """The date for a YYYY-MM-DD text, or None if it is not exactly that form or not a real date."""
    if not isinstance(text, str) or len(text) != 10:
        return None
    try:
        return date.fromisoformat(text)
    except ValueError:
        return None


def check_iso_date(problems, where, field, value, allow_null=False):
    """Add a problem if value is not a YYYY-MM-DD date (or null, when allowed)."""
    if value is None and allow_null:
        return
    if iso_date_or_none(value) is None:
        problems.append(f"{where}: {field} must be a date written YYYY-MM-DD, found {value!r}")


def check_https_url(problems, where, field, value):
    """Add a problem if value is not a secure web address (https://...)."""
    if not (isinstance(value, str) and value.startswith("https://") and " " not in value
            and len(value) > len("https://x.xx")):
        problems.append(f"{where}: {field} must be an https:// web address, found {value!r}")


def check_required(problems, where, record, fields):
    """Add a problem for each required field that is missing from record."""
    for field in fields:
        if field not in record:
            problems.append(f"{where}: the field {field!r} is missing")


def check_text(problems, where, field, value):
    """Add a problem if value is not a non-empty piece of text."""
    if not (isinstance(value, str) and value.strip()):
        problems.append(f"{where}: {field} must be non-empty text, found {value!r}")


def stop_if_problems(problems, table_name):
    """Stop the run, listing every problem, if any were found."""
    if problems:
        listing = "\n  - ".join(problems)
        raise RuntimeError(f"{table_name} has {len(problems)} problem(s); "
                           f"nothing was published:\n  - {listing}")


def same_as_published(filename, fields_on):
    """
    True if site/data/<filename> holds what the hand-kept table holds now, so
    nobody has edited the table since. fields_on(day): the fields the table
    publishes on that day (Missouri's). The day is the one it was published
    on: an order that has ended since is not an edit.
    """
    try:
        with open(DATA_DIR / filename, encoding="utf-8") as f:
            published = json.load(f)
        checked = datetime.fromisoformat(published["checked"].replace("Z", "+00:00"))
        return all(published[name] == value for name, value in fields_on(to_central_date(checked)).items())
    except Exception:  # not published yet, or a table too broken to read: the source's own run says what is wrong
        return False


def write_checked_copy(filename, body, source, record_count, data_date=None):
    """
    Publish a checked hand-kept table as site/data/<filename>: the usual
    metadata block (source, publisher, address, retrieval time, record
    count and, when given, data_date), a "checked" time (when this run
    checked the table, UTC), then the table's own fields (body).
    """
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    checked = now_utc_text()
    metadata = {
        "source": source["name"],
        "publisher": source["publisher"],
        "source_url": source["url"],
        "retrieved_utc": checked,
        "record_count": record_count,
    }
    if data_date:
        metadata["data_date"] = data_date
    document = {"metadata": metadata, "checked": checked, **body}
    path = DATA_DIR / filename
    with open(path, "w", encoding="utf-8") as f:
        json.dump(document, f, ensure_ascii=False, separators=(",", ":"))
    return path
