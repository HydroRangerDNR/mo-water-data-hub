"""
Checks on the karst files: springs and sinkholes (grid squares in
site/data/karst/) and losing streams (losing_streams.geojson). If any check
fails, the nightly job turns red and the new data is not saved, so the
website keeps the last good copy.

Checks:
  counts - a sensible number of springs, sinkholes and stream segments
  fields - each record has the fields the site needs, filled in
  public - no columns or fields beyond the ones the site publishes
  dates  - the data was retrieved recently
  size   - each grid square and file is small enough for a web browser
"""

import json
import unittest

from analysis.grid import cell_key
from pipeline.common import DATA_DIR
from pipeline.sources import karst
from pipeline.tests.helpers import age_days, load
from pipeline.tests.shape_checks import MAX_FILE_BYTES, file_bytes

# Largest size allowed for one grid square file.
MAX_SQUARE_BYTES = 1_000_000


def in_box(lon, lat):
    """True if a point is inside Missouri plus about 30 miles."""
    return karst.BOX_WEST <= lon <= karst.BOX_EAST and karst.BOX_SOUTH <= lat <= karst.BOX_NORTH


class TestKarst(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.index = load(karst.CHECK_FILE)
        # Read every grid square listed in the index.
        cls.squares = {}
        for key in cls.index["cells"]:
            with open(DATA_DIR / karst.GRID_FOLDER / f"{key}.json", encoding="utf-8") as f:
                cls.squares[key] = json.load(f)["rows"]
        cls.rows = [row for rows in cls.squares.values() for row in rows]
        cls.streams = load(karst.LOSING_STREAMS_FILE)

    def test_point_counts(self):
        springs = sum(1 for row in self.rows if row[2] == "spring")
        sinkholes = sum(1 for row in self.rows if row[2] == "sinkhole")
        # 4,456 mapped springs (December 2026). The inventory grows by a few
        # dozen a year, so 4,000 to 5,500 allows for growth but catches a
        # broken or partial download.
        self.assertGreaterEqual(springs, 4000)
        self.assertLessEqual(springs, 5500)
        # 16,000 mapped sinkholes (December 2026); 14,000 to 20,000 for the same reason.
        self.assertGreaterEqual(sinkholes, 14000)
        self.assertLessEqual(sinkholes, 20000)
        # The index must agree with the squares.
        self.assertEqual(self.index["metadata"]["record_count"], len(self.rows))
        for key, count in self.index["cells"].items():
            self.assertEqual(count, len(self.squares[key]), key)

    def test_stream_count(self):
        # 7,568 losing stream segments (December 2026). New stream checks add
        # a few each year; 6,500 to 9,000 catches a broken download.
        count = len(self.streams["features"])
        self.assertGreaterEqual(count, 6500)
        self.assertLessEqual(count, 9000)
        self.assertEqual(self.streams["metadata"]["record_count"], count)

    def test_point_fields(self):
        for key, rows in self.squares.items():
            for row in rows:
                self.assertEqual(len(row), 4, row)
                lat, lon, kind, name = row
                self.assertTrue(in_box(lon, lat), row)
                # Each point must sit in the square its file is named for.
                self.assertEqual(cell_key(lat, lon), key, row)
                self.assertIn(kind, ("spring", "sinkhole"), row)
                # Names are optional (most springs and all sinkholes have none),
                # but a name, when present, must be real text.
                self.assertTrue(name is None or (isinstance(name, str) and name.strip()), row)

    def test_stream_fields(self):
        named = 0
        for feature in self.streams["features"]:
            name = feature["properties"]["name"]
            self.assertTrue(name is None or (isinstance(name, str) and name.strip()), feature["properties"])
            named += name is not None
            geometry = feature["geometry"]
            self.assertIn(geometry["type"], ("LineString", "MultiLineString"))
            lines = [geometry["coordinates"]] if geometry["type"] == "LineString" else geometry["coordinates"]
            for lon, lat in (point for line in lines for point in line):
                self.assertTrue(in_box(lon, lat), (lon, lat))
        # Every segment is named today ("Tributary to ..." for small ones);
        # if most names vanished, the name field was lost in the download.
        self.assertGreater(named, 0.9 * len(self.streams["features"]))

    def test_only_public_fields(self):
        self.assertEqual(self.index["fields"], ["lat", "lon", "kind", "name"])
        for feature in self.streams["features"]:
            self.assertEqual(set(feature["properties"]), {"name"})

    def test_no_stray_squares(self):
        # Every square file in the folder must be listed in the index.
        on_disk = {p.stem for p in (DATA_DIR / karst.GRID_FOLDER).glob("*.json")} - {"index"}
        self.assertEqual(on_disk, set(self.index["cells"]))

    def test_dates(self):
        # Refreshed every 90 days, plus 2 days of slack for a missed night.
        limit = karst.REFRESH_DAYS + 2
        for document in (self.index, self.streams):
            self.assertLessEqual(age_days(document), limit)
            data_date = document["metadata"].get("data_date")
            if data_date is not None:
                self.assertRegex(data_date, r"^\d{4}-\d{2}-\d{2}$")

    def test_sizes(self):
        for key in self.index["cells"]:
            self.assertLessEqual(file_bytes(f"{karst.GRID_FOLDER}/{key}.json"), MAX_SQUARE_BYTES, key)
        self.assertLessEqual(file_bytes(karst.LOSING_STREAMS_FILE), MAX_FILE_BYTES)


if __name__ == "__main__":
    unittest.main()
