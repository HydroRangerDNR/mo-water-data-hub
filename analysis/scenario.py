"""
Step 1, the scenario: read and check what the visitor described.

A scenario is a description to compare against public data, not an
application. It can hold:
  - the main withdrawal point (the survey's center, as before),
  - up to 4 more withdrawal points (checked for the state line and county
    only),
  - an end-use point, which may be outside Missouri, and a short
    description of the end use,
  - the amount in gallons per day, and an optional peak rate in gallons
    per minute,
  - the months of use (1 to 12; all months when none are chosen),
  - the source type and the way the water would be moved, "as described"
    (the tool records them; it does not judge them),
  - whether to show the drawdown screening, and its optional settings.

Checks are gentle: a value that cannot be used is either reported as a
problem (when the survey cannot run without it) or left out with a plain
note saying so. Nothing is silently changed. Entries that don't agree with
each other get a plain note too, and never stop the survey.
"""

from analysis.geo import distance_miles

GALLONS_PER_DAY_PER_CFS = 646_317       # 1 cubic foot per second = 646,317 gallons per day
GALLONS_PER_MINUTE_PER_CFS = 448.831    # 1 cubic foot per second = 448.831 gallons per minute
MAX_MORE_WITHDRAWALS = 4                # besides the main withdrawal point
DEFAULT_DRAWDOWN_DAYS = 180             # how long the well is assumed to pump, unless the visitor changes it
MAX_DRAWDOWN_DAYS = 36_500              # 100 years
SAME_PLACE_MILES = 0.01                 # two points this close (about 50 feet) are one place
ROUNDED_PEAK = 0.99                     # a peak this close to the daily amount is the same rate, rounded

# The answers the form offers, and how each reads in the report.
SOURCE_TYPES = {
    "surface": "Surface water",
    "groundwater": "Groundwater",
    "both": "Surface water and groundwater",
    "not stated": "Not stated",
}
TRANSPORT_TYPES = {
    "pipeline": "Pipeline",
    "other": "Other (not a pipeline)",
    "not stated": "Not stated",
}
MONTH_NAMES = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
MONTH_DAYS = (31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31)


def _number(value):
    """A number from text or a number; None when blank or not a number."""
    if value is None or value == "":
        return None
    try:
        number = float(str(value).replace(",", "").strip())
    except ValueError:
        return None
    if number != number or number in (float("inf"), float("-inf")):  # not a number, or endless
        return None
    return number


def _point(raw):
    """(lat, lon) from {"lat": .., "lon": ..} or [lat, lon]; None when either is missing or not a number."""
    if isinstance(raw, dict):
        lat, lon = _number(raw.get("lat")), _number(raw.get("lon"))
    elif isinstance(raw, (list, tuple)) and len(raw) == 2:
        lat, lon = _number(raw[0]), _number(raw[1])
    else:
        return None
    if lat is None or lon is None:
        return None
    return lat, lon


def months_text(months):
    """The chosen months in words: "All months", "Jun to Sep" (a run), or "Jan, Mar, Jul"."""
    if not months or len(months) == 12:
        return "All months"
    ordered = sorted(months)
    is_run = ordered == list(range(ordered[0], ordered[-1] + 1))
    if is_run and len(ordered) > 2:
        return f"{MONTH_NAMES[ordered[0] - 1]} to {MONTH_NAMES[ordered[-1] - 1]}"
    return ", ".join(MONTH_NAMES[m - 1] for m in ordered)


def _months(raw, notes):
    """The months of use as a sorted list of 1 to 12. Anything else is left out, with a note."""
    if raw in (None, "", []):
        return list(range(1, 13))
    if not isinstance(raw, (list, tuple)):
        raw = [raw]
    chosen, dropped = set(), []
    for item in raw:
        number = _number(item)
        if number is not None and number == int(number) and 1 <= number <= 12:
            chosen.add(int(number))
        else:
            dropped.append(str(item))
    if dropped:
        notes.append("Months not understood and left out: " + ", ".join(dropped) + ".")
    return sorted(chosen) or list(range(1, 13))


def _choice(raw, options, what, notes):
    """One of the offered answers (lower case). Blank means "not stated"; an unknown answer gets a note."""
    text = str(raw or "").strip().lower()
    if not text:
        return "not stated"
    if text in options:
        return text
    notes.append(f"{what} \"{raw}\" is not one of the choices; it reads as not stated.")
    return "not stated"


def _range(raw, notes, what):
    """A low and high pair of positive numbers (put in order), or None with a note if not usable."""
    if raw in (None, "", []):
        return None
    if not isinstance(raw, (list, tuple)):
        raw = [raw, raw]
    values = [_number(v) for v in raw][:2]
    if len(values) == 1:
        values = values * 2
    if any(v is None or v <= 0 for v in values):
        notes.append(f"{what} was not two positive numbers, so the assumed values are used.")
        return None
    return [min(values), max(values)]


def _drawdown_settings(raw, notes):
    """
    The drawdown screening settings. It is off unless the visitor turns it
    on. raw may be true/false, or a dictionary with "enabled" and optional
    "days" (a number, or "long term"), "transmissivity_gpd_ft", "storativity"
    and "river_distance_ft" (each a low and high pair), and "radius_mi".
    """
    if isinstance(raw, bool) or raw is None:
        raw = {"enabled": bool(raw)}
    if not isinstance(raw, dict):
        raw = {"enabled": False}
    days_raw = raw.get("days")
    if isinstance(days_raw, str) and days_raw.strip().lower() in ("long term", "long-term", "steady"):
        days = "long term"
    else:
        days = _number(days_raw)
        if days_raw not in (None, "") and (days is None or not 1 <= days <= MAX_DRAWDOWN_DAYS):
            notes.append(f"Pumping time \"{days_raw}\" is not 1 to {MAX_DRAWDOWN_DAYS:,} days; "
                         f"{DEFAULT_DRAWDOWN_DAYS} days is used.")
            days = None
        days = days if days is not None else DEFAULT_DRAWDOWN_DAYS
    radius = _number(raw.get("radius_mi"))
    if radius is not None and not 0.1 <= radius <= 10:
        notes.append("The drawdown well radius must be 0.1 to 10 miles; the survey radius is used.")
        radius = None
    return {
        "enabled": bool(raw.get("enabled")),
        "days": days,
        "transmissivity_gpd_ft": _range(raw.get("transmissivity_gpd_ft"), notes, "Transmissivity"),
        "storativity": _range(raw.get("storativity"), notes, "Storativity"),
        "river_distance_ft": _range(raw.get("river_distance_ft"), notes, "River distance"),
        "radius_mi": radius,
    }


def _disagreements(points, gpd, peak_gpm, months, pumping_days):
    """One sentence for each pair of entries that don't agree with each other. None of them stops the survey."""
    said = []
    if gpd and peak_gpm is not None and peak_gpm * 1440 < ROUNDED_PEAK * gpd:
        said.append(f"The peak rate entered, {peak_gpm:,.10g} gallons a minute, is {peak_gpm * 1440:,.0f} gallons over a whole day, "
                    f"less than the {gpd:,.0f} gallons a day entered.")
    days = sum(MONTH_DAYS[month - 1] for month in months)
    if pumping_days and pumping_days > days and len(months) < 12:
        said.append(f"The {pumping_days:,.0f} days of pumping entered are more than the {days} days in the months of use "
                    f"({months_text(months)}).")
    places = [p for p in points if p["role"] == "withdrawal"]
    for i, place in enumerate(places):
        twin = next((p for p in places[:i] if distance_miles(p["lat"], p["lon"], place["lat"], place["lon"]) <= SAME_PLACE_MILES), None)
        if twin:
            said.append(f"{place['label']} is at the same place as {twin['label']}.")
    return said


def read_scenario(request, main_lat, main_lon, gpd):
    """
    Turn the visitor's scenario into one tidy dictionary, plus a list of
    problems that stop the survey (empty when it can run).

    main_lat, main_lon and gpd are the values step 1 has already checked.
    """
    problems, notes = [], []
    points = [{"label": "Withdrawal 1", "role": "withdrawal", "lat": main_lat, "lon": main_lon, "main": True}]

    more = request.get("withdrawals") or []
    if not isinstance(more, (list, tuple)):
        more = [more]
    if len(more) > MAX_MORE_WITHDRAWALS:
        problems.append(f"Up to {MAX_MORE_WITHDRAWALS} more withdrawal points can be added; {len(more)} were entered.")
    for number, raw in enumerate(more[:MAX_MORE_WITHDRAWALS], start=2):
        place = _point(raw)
        if place is None:
            problems.append(f"Withdrawal {number}: enter a latitude and a longitude.")
            continue
        points.append({"label": f"Withdrawal {number}", "role": "withdrawal",
                       "lat": place[0], "lon": place[1], "main": False})

    end_use = request.get("end_use")
    if end_use not in (None, "", {}):
        place = _point(end_use)
        if place is None or not (-90 <= place[0] <= 90 and -180 <= place[1] <= 180):
            problems.append("Place of use: enter a latitude and a longitude, or leave both blank.")
        else:
            points.append({"label": "End use", "role": "end_use", "lat": place[0], "lon": place[1], "main": False})
    description = str(request.get("end_use_description") or "").strip()[:300] or None

    peak_gpm = _number(request.get("peak_gpm"))
    if request.get("peak_gpm") not in (None, "") and (peak_gpm is None or peak_gpm < 0):
        problems.append("Enter the peak rate in gallons per minute, or leave it blank.")
        peak_gpm = None

    months = _months(request.get("months"), notes)
    source = _choice(request.get("source_type"), SOURCE_TYPES, "Source type", notes)
    transport = _choice(request.get("transport"), TRANSPORT_TYPES, "How the water would be moved", notes)
    drawdown = _drawdown_settings(request.get("drawdown"), notes)
    notes += _disagreements(points, gpd, peak_gpm, months, _number(request.get("pumping_days")))

    scenario = {
        "points": points,
        "end_use_description": description,
        "amount_gpd": gpd,
        "amount_cfs": gpd / GALLONS_PER_DAY_PER_CFS if gpd is not None else None,
        "peak_gpm": peak_gpm,
        "peak_cfs": peak_gpm / GALLONS_PER_MINUTE_PER_CFS if peak_gpm is not None else None,
        "peak_gpd": peak_gpm * 1440 if peak_gpm is not None else None,
        "months": months,
        "months_text": months_text(months),
        "source_type": source,
        "source_type_text": SOURCE_TYPES[source],
        "transport": transport,
        "transport_text": TRANSPORT_TYPES[transport],
        "drawdown": drawdown,
        "notes": notes,
    }
    return scenario, problems
