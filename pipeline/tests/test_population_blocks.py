"""
Checks on the census block population files. If any check fails, the
nightly job turns red and the new data is not saved, so the website keeps
the last good copy.
"""

import json
import unittest

from analysis.grid import cell_key
from pipeline.common import DATA_DIR
from pipeline.sources import population_blocks
from pipeline.tests.helpers import age_days, load

CONTRACT_FIELDS = ["lat", "lon", "pop"]

# Missouri's total population in the 2020 Census.
MISSOURI_2020_POPULATION = 6_154_913

# Missouri's outline fits in this box.
MISSOURI_BOX = (-95.8, 35.9, -89.0, 40.7)  # west, south, east, north

ONE_MB = 1024 * 1024


class TestPopulationBlocks(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.index = load(population_blocks.CHECK_FILE)
        cls.rows = []
        cls.square_sizes = {}
        for key in cls.index["cells"]:
            path = DATA_DIR / population_blocks.GRID_FOLDER / f"{key}.json"
            cls.square_sizes[key] = path.stat().st_size
            with open(path, encoding="utf-8") as f:
                cls.rows.append((key, json.load(f)["rows"]))

    def test_only_contract_fields(self):
        self.assertEqual(self.index["fields"], CONTRACT_FIELDS)

    def test_count(self):
        # Missouri has 253,632 census blocks from 2020; 169,004 of them have
        # people living in them. The 2020 counts are fixed, so the number of
        # blocks with people must stay between 150,000 and 253,632.
        count = self.index["metadata"]["record_count"]
        self.assertGreater(count, 150_000)
        self.assertLessEqual(count, 253_632)
        self.assertEqual(sum(self.index["cells"].values()), count)
        self.assertEqual(sum(len(rows) for _k, rows in self.rows), count)

    def test_total_population(self):
        # Adding up every block must give Missouri's 2020 total, within 1%.
        total = sum(row[2] for _k, rows in self.rows for row in rows)
        self.assertAlmostEqual(total, MISSOURI_2020_POPULATION, delta=MISSOURI_2020_POPULATION * 0.01)

    def test_row_values(self):
        west, south, east, north = MISSOURI_BOX
        for key, rows in self.rows:
            for lat, lon, pop in rows:
                self.assertTrue(south <= lat <= north and west <= lon <= east, (lat, lon))
                self.assertEqual(cell_key(lat, lon), key)
                # Only blocks with people are saved.
                self.assertIsInstance(pop, int)
                self.assertGreater(pop, 0)

    def test_square_sizes(self):
        for key, size in self.square_sizes.items():
            self.assertLessEqual(size, ONE_MB, f"grid square {key} is larger than 1 MB")

    def test_data_date(self):
        # The counts describe Census Day 2020.
        self.assertEqual(self.index["metadata"]["data_date"], "2020-04-01")

    def test_date(self):
        # Refreshed every 365 days, plus 2 days of slack.
        self.assertLess(age_days(self.index), population_blocks.REFRESH_DAYS + 2)


if __name__ == "__main__":
    unittest.main()
