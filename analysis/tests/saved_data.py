"""
The data files the survey's tests run on: a saved copy of the published ones.

The tests check the survey word for word and number for number ("72 wells are
on record within 2 miles"). On the published files, one new well or one
corrected population would fail them, and with them the publish that follows
every refresh, for every source. So they read this copy, in fixtures/site/,
with the names and folders of site/. It holds what the survey reads at the
places the tests ask about, and there the survey says the same from it as from
the files it was cut from.

What comes in each day is checked elsewhere: each source's files by its own
tests (pipeline/tests/), and that the survey runs on them by
test_todays_data.py.

When a test needs a place that is not in the copy, or a source gains a field
that a test reads, make the copy again from the repository's top folder:
    python -m analysis.tests.saved_data
It runs the tests on the published files to see which places they ask about,
then writes the copy. Numbers that have changed since the last copy then show
as failures: read each one, and correct the test's words.
"""

import functools
import json
import math
import os
import shutil
import sys
import unittest
from pathlib import Path
from unittest import mock

from analysis import query
from analysis.geo import distance_miles, geometry_bbox, point_in_geometry
from analysis.grid import MILES_PER_DEGREE_LAT, cells_near

TESTS = Path(__file__).resolve().parent
PUBLISHED = TESTS.parents[1] / "site" / "data"
SAVED = TESTS / "fixtures" / "site" / "data"
# SURVEY_TEST_DATA=published runs the same tests on the published files, to see what has changed since the copy was made.
DATA = PUBLISHED if os.environ.get("SURVEY_TEST_DATA") == "published" else SAVED

# The large map files are cut down to what the survey reads at a place; the others are saved whole. Of the watersheds that
# is the one around the point. Of the rest it is what is within the survey's radius and a mile, or more for the wells
# (counted out to 10 miles) and the alluvium they stand in.
AROUND_THE_POINT = ("watersheds_huc8.geojson", "watersheds_huc12.geojson")
NEAR_THE_POINT = ("alluvium.geojson", "dams.geojson", "losing_streams.geojson", "service_areas.geojson")
COUNTED_FARTHER = ("water_wells", "alluvium.geojson")
# Dams are also kept along the rivers that the recordings trace: in the same small square as the line, or the next one.
RIVER_SQUARE = 0.02  # degrees


@functools.cache
def load(name, folder=DATA):
    """One data file by its name in site/data/, read once. Copy it before changing anything in it."""
    return json.loads((folder / name).read_text(encoding="utf-8"))


def site_files(site, folder=DATA):
    """The data files the web page would download for a site: {name: content}, without the optional ones that are not there."""
    indexes = {layer: load(f"{layer}/index.json", folder) for layer in query.GRID_LAYERS}
    where = site["lat"], site["lon"], site["radius_mi"], indexes
    names = query.files_needed(*where, site)
    missing = [name for name in query.required_files(*where) if not (folder / name).exists()]
    if missing:
        raise FileNotFoundError(f"{missing[0]} is not in {folder}. For a new place, make the saved copy again: python -m analysis.tests.saved_data")
    data = {name: load(name, folder) for name in names if (folder / name).exists()}
    return {**data, **{f"{layer}/index.json": index for layer, index in indexes.items()}}


# ---- Making the copy -------------------------------------------------------

def places_asked_about():
    """The (lat, lon, radius in miles) of every survey in the tests, found by running them on the published files."""
    asked = set()
    files_needed = query.files_needed

    def noted(lat, lon, radius_mi, *rest):
        asked.add((lat, lon, radius_mi))
        return files_needed(lat, lon, radius_mi, *rest)

    os.environ["SURVEY_TEST_DATA"] = "published"  # before the tests load this file
    with mock.patch.object(query, "files_needed", noted):
        unittest.TextTestRunner(verbosity=0, buffer=True).run(
            unittest.defaultTestLoader.discover(str(TESTS), top_level_dir=str(TESTS.parents[1])))
    return sorted(asked)


def traced_squares():
    """The small squares (RIVER_SQUARE) that hold a traced river in any recording in fixtures/, and those around them."""
    squares = set()

    def walk(value):
        if isinstance(value, dict):
            for key, item in value.items():
                if key in ("um_flowlines", "dm_flowlines") and item:
                    for reach in item["features"]:
                        for lon, lat, *_ in reach["geometry"]["coordinates"]:
                            row, column = square(lat, lon)
                            squares.update((row + i, column + j) for i in (-1, 0, 1) for j in (-1, 0, 1))
                else:
                    walk(item)

    for path in (TESTS / "fixtures").glob("*.json"):
        walk(json.loads(path.read_text(encoding="utf-8")))
    return squares


def square(lat, lon):
    return math.floor(lat / RIVER_SQUARE), math.floor(lon / RIVER_SQUARE)


def miles_kept(name, radius_mi):
    """How far from a place the survey may read this layer."""
    return max(radius_mi, query.WELL_BAND_MILES) if name in COUNTED_FARTHER else radius_mi


def near_a_place(name, feature, places):
    """True if the survey reads this shape (or point) at one of the places. The box around a shape stands for it."""
    if name in AROUND_THE_POINT:
        return any(point_in_geometry(lon, lat, feature["geometry"]) for lat, lon, _ in places)
    west, south, east, north = geometry_bbox(feature["geometry"])
    for lat, lon, radius_mi in places:
        up = (miles_kept(name, radius_mi) + 1) / MILES_PER_DEGREE_LAT
        aside = up / math.cos(math.radians(lat))
        if south - up <= lat <= north + up and west - aside <= lon <= east + aside:
            return True
    return False


def cut_features(name, places, rivers):
    """A published map file with only the shapes near the places (and, for dams, along the traced rivers)."""
    document = json.loads((PUBLISHED / name).read_text(encoding="utf-8"))
    document["features"] = [
        feature for feature in document["features"]
        if near_a_place(name, feature, places)
        or (name == "dams.geojson" and square(*reversed(feature["geometry"]["coordinates"][:2])) in rivers)]
    return document


def cut_grid(layer, places):
    """{file name: content} of the grid squares the survey opens at the places, with only the rows near one of them."""
    index = load(f"{layer}/index.json", PUBLISHED)
    circles = [(lat, lon, miles_kept(layer, radius_mi)) for lat, lon, radius_mi in places]
    found = {f"{layer}/index.json": index}
    for key in {key for circle in circles for key in cells_near(*circle)} & set(index["cells"]):
        document = json.loads((PUBLISHED / layer / f"{key}.json").read_text(encoding="utf-8"))
        document["rows"] = [row for row in document["rows"]
                            if any(distance_miles(lat, lon, row[0], row[1]) <= miles for lat, lon, miles in circles)]
        found[f"{layer}/{key}.json"] = document
    return found


def main():
    """Write the saved copy again."""
    places = places_asked_about()
    rivers = traced_squares()
    shutil.rmtree(SAVED.parent, ignore_errors=True)
    found = {}
    for layer in query.GRID_LAYERS:
        found.update(cut_grid(layer, places))
    for name in dict.fromkeys([*query.STATEWIDE_FILES, *query.OPTIONAL_FILES]):
        found[name] = (cut_features(name, places, rivers) if name in AROUND_THE_POINT + NEAR_THE_POINT
                       else json.loads((PUBLISHED / name).read_text(encoding="utf-8")))
    for name, document in found.items():
        path = SAVED / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(document, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    size = sum(path.stat().st_size for path in SAVED.parent.rglob("*json")) / 1e6
    print(f"Saved {len(found)} files ({size:.1f} MB) for {len(places)} places in {SAVED}. Now run the tests:\n"
          "    python -m unittest discover -s analysis/tests -t .")


if __name__ == "__main__":
    sys.exit(main())
