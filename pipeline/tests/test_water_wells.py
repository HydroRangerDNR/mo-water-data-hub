"""
Checks on the water well files. If any check fails, this source keeps its last
good files.

The most important checks here protect privacy:
  - no column name that suggests an owner, address, business or driller,
  - no well of type Public (public water supply wells are never mapped),
  - no location given to more than 3 decimal places (about 100 meters),
  - the same place for a well here and in Drawdown's well squares.
"""

import importlib.util
import json
import unittest
from datetime import datetime, timezone

from analysis.grid import cell_key
from pipeline.common import DATA_DIR, REPO_ROOT
from pipeline.sources import water_wells
from pipeline.tests.helpers import FORBIDDEN_FIELD_WORDS, age_days, load

# The columns the data contract promises, in order.
CONTRACT_FIELDS = ["lat", "lon", "type", "depth_ft", "water_level_ft", "yield_gpm", "year"]


ONE_MB = 1024 * 1024


def decimal_places(number):
    """How many digits a number has after the decimal point, as saved."""
    text = repr(float(number))
    if "e" in text or "E" in text:
        return 99  # very small or very large: treat as too precise
    return len(text.split(".")[1].rstrip("0"))


def privacy_look():
    """scripts/checks/private_wells.py, the part of the privacy check about well records."""
    spec = importlib.util.spec_from_file_location("private_wells", REPO_ROOT / "scripts/checks/private_wells.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class TestWaterWells(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.index = load(water_wells.CHECK_FILE)
        cls.public = load(water_wells.PUBLIC_COUNTS_FILE)
        cls.rows = []
        cls.square_sizes = {}
        for key in cls.index["cells"]:
            path = DATA_DIR / water_wells.GRID_FOLDER / f"{key}.json"
            cls.square_sizes[key] = path.stat().st_size
            with open(path, encoding="utf-8") as f:
                cls.rows.append((key, json.load(f)["rows"]))

    # --- privacy -----------------------------------------------------------

    def test_no_forbidden_field_names(self):
        for field in self.index["fields"]:
            for word in FORBIDDEN_FIELD_WORDS:
                self.assertNotIn(word, field.lower(), f"field {field!r} looks like personal information")

    def test_no_public_supply_wells_on_the_map(self):
        type_column = self.index["fields"].index("type")
        for _key, rows in self.rows:
            for row in rows:
                self.assertNotEqual(row[type_column], "Public", "a public supply well location was published")
                self.assertIn(row[type_column], water_wells.PUBLISHED_TYPES, row)

    def test_coordinates_have_at_most_3_decimals(self):
        for _key, rows in self.rows:
            for row in rows:
                self.assertLessEqual(decimal_places(row[0]), 3, row)
                self.assertLessEqual(decimal_places(row[1]), 3, row)

    def test_same_places_as_the_drawdown_squares(self):
        # The privacy check makes this look before every publish, and a
        # mismatch stops them all, streamflow too. Here it costs only this
        # file: last week's stays until site/drawdown/tools/make_public_wells.py
        # has been run again.
        private_wells = privacy_look()
        squares = REPO_ROOT / private_wells.WELLS_DIR
        index = json.loads((squares / "index.json").read_text(encoding="utf-8"))
        hub = private_wells.load_hub(DATA_DIR.parents[1])
        moved_hub = {well: [(lat + 0.001, lon) for lat, lon in places] for well, places in hub.items()}
        problems, matched, moved = [], 0, []
        for path in sorted(squares.glob("*_*.json")):
            square = (path.name, private_wells.read_json(path), index["kinds"], index["sources"])
            found, same = private_wells.cross_layer_problems(*square, hub)
            problems += found
            matched += same
            moved = moved or private_wells.cross_layer_problems(*square, moved_hub)[0]
        self.assertEqual(problems, [])
        self.assertGreater(matched, 1000, "the two layers hold the same wells, so many must match")
        self.assertTrue(moved, "the look finds wells that have moved")

    # --- fields ------------------------------------------------------------

    def test_only_contract_fields(self):
        self.assertEqual(self.index["fields"], CONTRACT_FIELDS)

    def test_row_values(self):
        this_year = datetime.now(timezone.utc).year
        # Inside the box around Missouri.
        west, south, east, north = water_wells.AREA_BOX
        for key, rows in self.rows:
            for row in rows:
                self.assertEqual(len(row), len(CONTRACT_FIELDS), row)
                lat, lon, _type, depth, level, well_yield, year = row
                self.assertTrue(south <= lat <= north and west <= lon <= east, row)
                # Each well must sit in the grid square file it was saved in.
                self.assertEqual(cell_key(lat, lon), key, row)
                # Missing values are null, never 0 or negative.
                for value in (depth, level, well_yield):
                    self.assertTrue(value is None or value > 0, row)
                self.assertTrue(year is None or 1850 <= year <= this_year, row)

    def test_most_wells_have_a_depth(self):
        # Nearly every record reports a total depth (about 98 percent today).
        depth_column = CONTRACT_FIELDS.index("depth_ft")
        total = sum(len(rows) for _k, rows in self.rows)
        with_depth = sum(1 for _k, rows in self.rows for row in rows if row[depth_column] is not None)
        self.assertGreater(with_depth, total * 0.9)

    # --- counts and sizes --------------------------------------------------

    def test_count(self):
        # The service held 197,306 records in December 2026, about 2,400 of
        # them public supply wells (not mapped). New records add a few
        # thousand a year, so 150,000 to 260,000 mapped wells is sane.
        count = self.index["metadata"]["record_count"]
        self.assertGreater(count, 150_000)
        self.assertLess(count, 260_000)
        self.assertEqual(sum(self.index["cells"].values()), count)
        self.assertEqual(sum(len(rows) for _k, rows in self.rows), count)

    def test_square_sizes(self):
        for key, size in self.square_sizes.items():
            self.assertLessEqual(size, ONE_MB, f"grid square {key} is larger than 1 MB")

    # --- public supply well counts by county -------------------------------

    def test_public_counts_by_county(self):
        data = self.public["data"]
        # One entry for each of Missouri's 115 counties (114 plus St. Louis city).
        self.assertEqual(len(data), 115)
        for geoid, count in data.items():
            self.assertTrue(geoid.startswith("29") and len(geoid) == 5, geoid)
            self.assertIsInstance(count, int)
            self.assertGreaterEqual(count, 0)
        total = sum(data.values())
        self.assertEqual(total, self.public["metadata"]["record_count"])
        # About 2,400 public supply well records statewide in December 2026.
        self.assertGreater(total, 1_500)
        self.assertLess(total, 4_000)

    def test_public_counts_file_has_no_locations(self):
        # The county file must hold only county codes and whole-number counts.
        for value in self.public["data"].values():
            self.assertIsInstance(value, int)

    # --- dates -------------------------------------------------------------

    def test_date(self):
        # Refreshed every 7 days, plus 2 days of slack for missed runs.
        limit = water_wells.REFRESH_DAYS + 2
        self.assertLess(age_days(self.index), limit)
        self.assertLess(age_days(self.public), limit)


if __name__ == "__main__":
    unittest.main()
