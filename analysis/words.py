"""
How the survey writes numbers and small phrases, in one place.

Every sentence of page one and of the sections takes its numbers from here,
so one value never reads two ways ("0.003" in one place and "0.00302%" in
another). js/graphics.js (HubGraphics.words) writes the same numbers on the
page; tests/ui/test_v12_survey.py checks both against one list.

Figures: a sentence gives 2 figures ("33 billion gallons a day"), a table 3
("33.2 billion"). A small real value never reads as 0.
"""

from datetime import datetime, timedelta, timezone
from math import floor, log10

GALLONS_PER_DAY_PER_CFS = 646_317   # 1 cubic foot per second = 646,317 gallons per day
MINUS = "\u2212"                    # a true minus sign; screen readers say "minus"
MONTHS = ("January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
          "November", "December")
NOT_AVAILABLE = "not available"
MORE_THAN_ALL = "more than all of it"
DRY_PLANTS = {"Solar": "solar", "Wind": "wind", "Batteries": "battery"}   # fuels in the power plants file that take no cooling water


# ---- Numbers -----------------------------------------------------------------------

def rounded(value, figures):
    """value to this many significant figures."""
    if not value:
        return 0.0
    places = figures - 1 - floor(log10(abs(value)))
    return round(value, places)


def number(value, figures, keep_zeros=False):
    """
    value to this many significant figures, with commas and never in
    scientific notation: 11310 gives "11,000" (2 figures), 19.0 gives "19",
    or "19.0" with 3 figures and keep_zeros (for a column of numbers).
    """
    if value is None:
        return NOT_AVAILABLE
    value = rounded(value, figures)
    if value == 0:
        return "0"
    places = max(0, figures - 1 - floor(log10(abs(value))))
    text = f"{value:,.{places}f}"
    if not keep_zeros and "." in text:
        text = text.rstrip("0").rstrip(".")
    return text.replace("-", MINUS)


def cfs(value):
    """A flow for a sentence: 3 figures from 100 up, 2 below ("17,500", "88", "0.35")."""
    return number(value, 3 if value is not None and abs(value) >= 100 else 2)


def cfs_exact(value):
    """A flow for a table: 3 figures ("51,300", "88.3", "0.853")."""
    return number(value, 3)


def gallons(flow, figures=2):
    """A flow as gallons a day, without the words "gallons a day": "33 billion", "57 million", "23,000"."""
    if flow is None:
        return NOT_AVAILABLE
    amount = rounded(flow * GALLONS_PER_DAY_PER_CFS, figures)
    for size, word in ((1e9, " billion"), (1e6, " million")):
        if abs(amount) >= size:
            return number(amount / size, figures, keep_zeros=figures > 2) + word
    return number(amount, figures)


def times(flow, amount):
    """How many times the amount a flow is: "about 11,000 times"."""
    return f"about {number(flow / amount, 2)} times"


def share(amount, flow, percent=False):
    """
    The amount as a share of a flow: "1 part in 33,000", "1.8%", "44 times
    the flow". A flow of 0 gives "more than all of it"; a flow below zero (water
    backing up at the gage) can't be compared. percent: a share under 1% is a
    percent too ("0.77%"), for a column that has percents in it.
    """
    if amount is None or flow is None:
        return NOT_AVAILABLE
    if flow < 0:
        return "not compared: the flow is below zero"
    if amount == 0:
        return "0%"
    if flow == 0:
        return MORE_THAN_ALL
    part = amount / flow
    if part >= 0.995:
        return f"{number(part, 2)} times the flow"
    if part >= 0.01:
        return f"{number(100 * part, 2, keep_zeros=True)}%"
    return f"{number(100 * part, 2)}%" if percent else f"1 part in {number(1 / part, 2)}"


def miles(value, places=1):
    """A measured distance with its unit: "85.1 miles", "4.0 miles", "0.02 mile"."""
    if value is None:
        return NOT_AVAILABLE
    if 0 < value < 10 ** -places / 2:
        return f"under {10 ** -places:.{places}f} mile"
    text = f"{value:,.{places}f}"
    return f"{text} mile{'' if 0 < float(text.replace(',', '')) <= 1 else 's'}"


def near_miles(value):
    """A short distance: hundredths under 10 miles ("0.19 mile", "1.63 miles"), tenths above."""
    return miles(value, 2 if value is not None and value < 10 else 1)


def chosen_miles(value):
    """A distance someone chose, as they chose it: "2 miles", "0.5 mile", "30 miles"."""
    return f"{value:g} mile{'' if value <= 1 else 's'}"


def count(n, one, many=None):
    """A count with its noun: "1 well", "22 wells", "1,567 wells"."""
    return f"{n:,} {one if n == 1 else many or one + 's'}"


def with_unit(text, one, many=None):
    """A number already written, with its unit: "1 gallon", "694 gallons", "0.69 gallons"."""
    return f"{text} {one if text == '1' else many or one + 's'}"


# ---- Phrases -----------------------------------------------------------------------

def listed(items):
    """ "a", "a and b", "a, b and c"."""
    items = list(items)
    if len(items) < 2:
        return "".join(items)
    return f"{', '.join(items[:-1])} and {items[-1]}"


def capital(text):
    """The text with its first letter a capital (the rest unchanged)."""
    return text[:1].upper() + text[1:]


def month_runs(months):
    """
    The months as runs of months in a row, each a list; December runs on into
    January. [7, 8, 9] gives [[7, 8, 9]]; [11, 12, 1, 6] gives [[6], [11, 12, 1]].
    """
    runs = []
    for month in sorted(set(months)):
        if runs and month == runs[-1][-1] + 1:
            runs[-1].append(month)
        else:
            runs.append([month])
    if len(runs) > 1 and runs[0][0] == 1 and runs[-1][-1] == 12:
        first = runs.pop(0)
        runs[-1] += first
    return runs


def months_words(months):
    """The months of use for a sentence: "all year", "from June to September", "in June, August and October"."""
    if not months or len(set(months)) == 12:
        return "all year"
    runs = month_runs(months)
    if len(runs) == 1 and len(runs[0]) > 2:
        return f"from {MONTHS[runs[0][0] - 1]} to {MONTHS[runs[0][-1] - 1]}"
    return "in " + listed(MONTHS[m - 1] for run in runs for m in run)


def the_stream(name):
    """A river's or stream's name in a sentence: "the Missouri River", "the Jacks Fork"; a creek's or a spring's stands alone, "Huzzah Creek"."""
    return name if name.split()[-1] in ("Creek", "Branch", "Run", "Brook", "Slough", "Bayou", "Spring", "Springs") else f"the {name}"


# ---- Missouri's clock ----------------------------------------------------------------

def _sunday(year, month, which):
    """The date of the first, second... Sunday of a month (which = 1, 2...)."""
    first = datetime(year, month, 1)
    return first + timedelta(days=(6 - first.weekday()) % 7 + 7 * (which - 1))


def central(iso):
    """
    A UTC time from a data service ("2026-12-31T20:00:00Z") on Missouri's
    clock, as (time, date): ("2 PM", "2026-12-31"). None when it is not a time.
    Worked out here because Python in the browser has no time zone files:
    daylight saving time runs from the second Sunday of March to the first
    Sunday of November, changing at 8 and 7 UTC (2 AM on the clock).
    """
    try:
        when = datetime.fromisoformat(str(iso).replace("Z", "+00:00"))
    except ValueError:
        return None
    if when.tzinfo:
        when = when.astimezone(timezone.utc).replace(tzinfo=None)
    summer = _sunday(when.year, 3, 2) + timedelta(hours=8) <= when < _sunday(when.year, 11, 1) + timedelta(hours=7)
    local = when - timedelta(hours=5 if summer else 6)
    minutes = f":{local.minute:02d}" if local.minute else ""
    return f"{local.hour % 12 or 12}{minutes} {'AM' if local.hour < 12 else 'PM'}", local.date().isoformat()
