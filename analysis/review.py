"""
The saved review package: a small file that lets a survey be saved, opened
again later, run again on newer data, and compared.

A package holds the scenario exactly as it was entered, the date of every
data file the survey read, the engine version, and a short list of key
facts. diff() compares a saved package with a new run of the same scenario
and lists, item by item, what changed (data dates and key facts).

The package belongs to the person who saved it: the web page writes it to
a file on their device. Nothing is sent anywhere.
"""

import copy
import json
from datetime import datetime, timezone

KIND = "mo-water-data-hub-survey"
VERSION = 1
ENGINE_VERSION = "2.2.0 (2027-01-01)"


def _rounded(value, places=2):
    """Numbers rounded so tiny changes in the last digit do not show as a change."""
    return round(value, places) if isinstance(value, float) else value


def summary_of(result):
    """
    The key facts of a survey result, as {fact id: value}. The same function
    makes the summary in a saved package and the facts of a new run, so the
    two can be compared one for one.
    """
    facts = {}
    request = result.get("request") or {}
    facts["amount_cfs"] = _rounded(request.get("cfs"), 3)
    for point in (result.get("border") or {}).get("points", []):
        key = point["label"].lower().replace(" ", "_")
        facts[f"{key}.miles_to_state_line"] = _rounded(point.get("miles_to_line"))
        facts[f"{key}.inside_missouri"] = point.get("inside_missouri")
        facts[f"{key}.near_30_miles"] = point.get("near_threshold")
        if point["role"] == "withdrawal":
            facts[f"{key}.county"] = point.get("county")
            facts[f"{key}.miles_to_county_line"] = _rounded(point.get("county_line_miles"))
    graphics = result.get("graphics") or {}
    flow = graphics.get("flow") or {}
    facts["flow.gage"] = flow.get("gage_id")
    facts["flow.today_cfs"] = flow.get("today_cfs")
    facts["flow.today_date"] = flow.get("today_date")
    low = result.get("low_flow") or {}
    facts["low_flow.cfs"] = float(f"{low['cfs']:.3g}") if low.get("cfs") is not None else None
    facts["low_flow.source"] = low.get("source") or low.get("reason")
    facts["low_flow.date"] = low.get("date")
    profile = graphics.get("profile") or {}
    facts["river.name"] = profile.get("river_name")
    facts["river.records_on_trace"] = len([i for i in profile.get("items", []) if i.get("kind") != "site"]) \
        if profile.get("items") else None
    wells = graphics.get("wells_bands") or {}
    for band in wells.get("bands", []):
        facts[f"wells.{band['from_mi']}_to_{band['to_mi']}_mi"] = band.get("total")
    public = wells.get("public_supply_by_county") or {}
    facts["wells.public_supply_in_county"] = public.get("count")
    drawdown = graphics.get("drawdown") or {}
    section = drawdown.get("section") or {}
    if drawdown.get("enabled"):
        facts["drawdown.nearest_low_ft"] = section.get("low_ft")
        facts["drawdown.nearest_high_ft"] = section.get("high_ft")
    for card in graphics.get("evidence") or []:
        if card["cite"] == ".12":
            # (A fixed fact says what the subsection is about; it never changes, so it is not a finding.)
            facts["declarations.facts"] = " ".join(f["text"] for f in card["facts"] if not f.get("fixed"))
    headline = result.get("headline") or []
    facts["drought.site"] = next((line for line in headline if line.startswith("Drought category")), None)
    return facts


def build_package(scenario, result, app_version):
    """
    The package to save: the scenario exactly as entered, the data dates,
    the versions, and the key facts. Returns a dictionary (the web page
    writes it as a JSON file).
    """
    return {
        "kind": KIND,
        "version": VERSION,
        "saved": datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "app_version": app_version,
        "engine_version": ENGINE_VERSION,
        "scenario": copy.deepcopy(json.loads(scenario) if isinstance(scenario, str) else scenario),
        "data_dates": dict((result or {}).get("data_dates") or {}),
        "summary": summary_of(result or {}),
    }


def read_package(package):
    """
    Check that a file is a saved survey this engine understands. Returns
    (package, None) or (None, a plain message).
    """
    try:
        package = json.loads(package) if isinstance(package, str) else package
    except ValueError:
        return None, "This file is not a saved survey (it could not be read)."
    if not isinstance(package, dict) or package.get("kind") != KIND:
        return None, "This file is not a saved survey from the Missouri Water Data Hub."
    if package.get("version") != VERSION:
        return None, f"This saved survey is version {package.get('version')}; this page reads version {VERSION}."
    if not isinstance(package.get("scenario"), dict):
        return None, "This saved survey has no scenario to run."
    return package, None


def diff(old_package, new_result):
    """
    What changed between a saved survey and a new run of its scenario:
    every data date and every key fact, before and after, and whether it
    changed. Items only in one of the two show "not available" on the
    other side (never a made-up value).
    """
    old_package = json.loads(old_package) if isinstance(old_package, str) else old_package
    new_result = json.loads(new_result) if isinstance(new_result, str) else new_result
    rows = [{"item": "engine version", "before": old_package.get("engine_version"), "after": ENGINE_VERSION,
             "changed": old_package.get("engine_version") != ENGINE_VERSION}]
    before_dates = old_package.get("data_dates") or {}
    after_dates = new_result.get("data_dates") or {}
    for name in sorted(set(before_dates) | set(after_dates)):
        before = before_dates.get(name, "not available")
        after = after_dates.get(name, "not available")
        rows.append({"item": f"data date: {name}", "before": before, "after": after, "changed": before != after})
    before_facts = old_package.get("summary") or {}
    after_facts = summary_of(new_result)
    for key in list(before_facts) + [k for k in after_facts if k not in before_facts]:
        before = before_facts.get(key, "not available")
        after = after_facts.get(key, "not available")
        rows.append({"item": key, "before": before, "after": after, "changed": before != after})
    return rows
