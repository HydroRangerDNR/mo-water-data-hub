"""
The grid used to split large point layers into small files.

Statewide layers such as well records (about 200,000 points) are too big
for a visitor's browser to download all at once. The data refresh splits them
into grid squares a quarter of a degree on a side (about 17 miles by 14
miles in Missouri). The browser then downloads only the squares that touch
the search radius.

The data refresh and the browser both use this file, so they always agree on
which square a point belongs to.
"""

import math

# Size of one grid square, in degrees of latitude and longitude.
CELL_DEGREES = 0.25

# Miles per degree of latitude (nearly constant everywhere).
MILES_PER_DEGREE_LAT = 69.0


def cell_key(lat, lon):
    """Name of the grid square holding a point, for example '156_-378'."""
    row = math.floor(lat / CELL_DEGREES)
    col = math.floor(lon / CELL_DEGREES)
    return f"{row}_{col}"


def cells_near(lat, lon, radius_miles):
    """
    Names of every grid square that could hold a point within radius_miles.

    Works by finding the box around the circle and listing the squares in it.
    """
    lat_pad = radius_miles / MILES_PER_DEGREE_LAT
    # A degree of longitude gets shorter toward the poles.
    lon_pad = radius_miles / (MILES_PER_DEGREE_LAT * math.cos(math.radians(lat)))
    first_row = math.floor((lat - lat_pad) / CELL_DEGREES)
    last_row = math.floor((lat + lat_pad) / CELL_DEGREES)
    first_col = math.floor((lon - lon_pad) / CELL_DEGREES)
    last_col = math.floor((lon + lon_pad) / CELL_DEGREES)
    return [
        f"{row}_{col}"
        for row in range(first_row, last_row + 1)
        for col in range(first_col, last_col + 1)
    ]
