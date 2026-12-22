"""
Checks on the distance math in analysis/geo.py.

Reference values are from independent sources:
  - The quarter meridian (equator to pole) on the WGS84 ellipsoid is
    10,001,965.729 m (a standard geodesy value; also what pyproj.Geod gives).
  - One degree of longitude along the equator is 2 x pi x 6,378,137 m / 360
    = 111,319.49 m (the equator is a circle with the ellipsoid's equator radius).
  - The Clay County test site to Wichita, Kansas is 184.4732 miles and the
    Sugar Creek site to the nearest high-yield well record 2.0616 miles
    (pyproj.Geod("WGS84").inv, December 2026).
"""

import unittest

from analysis.geo import METERS_PER_MILE, _sphere_miles, distance_miles, to_local_miles

CLAY_SITE = (39.1269, -94.4653)
WICHITA = (37.6872, -97.3301)


class TestDistance(unittest.TestCase):

    def test_quarter_meridian(self):
        self.assertAlmostEqual(distance_miles(0.0, 0.0, 90.0, 0.0) * METERS_PER_MILE, 10_001_965.729, delta=0.01)

    def test_along_the_equator(self):
        self.assertAlmostEqual(distance_miles(0.0, 10.0, 0.0, 11.0) * METERS_PER_MILE, 111_319.49, delta=0.01)

    def test_clay_site_to_wichita(self):
        self.assertAlmostEqual(distance_miles(*CLAY_SITE, *WICHITA), 184.4732, places=3)
        # The same in either direction.
        self.assertAlmostEqual(distance_miles(*WICHITA, *CLAY_SITE), 184.4732, places=3)

    def test_short_distance(self):
        self.assertAlmostEqual(distance_miles(39.13274, -94.43694, 39.125, -94.474), 2.0616, places=4)

    def test_same_point_is_zero(self):
        self.assertEqual(distance_miles(*CLAY_SITE, *CLAY_SITE), 0.0)

    def test_round_earth_reads_short_in_missouri(self):
        # The old round-earth distance was about 0.12% short over this line.
        sphere = _sphere_miles(*CLAY_SITE, *WICHITA)
        self.assertAlmostEqual(sphere, 184.25, delta=0.02)
        self.assertLess(sphere, distance_miles(*CLAY_SITE, *WICHITA))

    def test_opposite_sides_of_the_earth_fall_back(self):
        # Vincenty's method does not settle here; the round-earth fallback gives
        # a sensible number (half the earth's circumference is about 12,430 miles).
        miles = distance_miles(10.0, 0.0, -10.0, 180.0)
        self.assertTrue(12_300 < miles < 12_500, miles)

    def test_local_map_matches_within_ten_miles(self):
        # The small flat map around a site agrees with the ellipsoid to well under 0.1%.
        for lat, lon in ((39.20, -94.4653), (39.1269, -94.30), (39.05, -94.55), (39.25, -94.35)):
            x, y = to_local_miles(lat, lon, *CLAY_SITE)
            flat = (x * x + y * y) ** 0.5
            true = distance_miles(*CLAY_SITE, lat, lon)
            self.assertAlmostEqual(flat / true, 1.0, delta=0.001, msg=(lat, lon))


if __name__ == "__main__":
    unittest.main()
