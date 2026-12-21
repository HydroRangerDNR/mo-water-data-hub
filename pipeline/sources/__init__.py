"""
One Python file per public data source.

Each source file has:
  SOURCE        - name, publisher and web address of the data
  REFRESH_DAYS  - how often the data needs downloading again
  CHECK_FILE    - the main file it writes in site/data/ (its metadata holds the date)
  build()       - downloads the data and writes the file(s)

ALL_SOURCES below is the order they run in. Counties come first, because
the well and public water system sources use them to count by county.
"""

from pipeline.sources import (
    aquifers,
    census_counties,
    corps_reservoirs,
    dams,
    drought,
    karst,
    lakes,
    obs_wells,
    population_blocks,
    power_plants,
    pws_by_county,
    service_areas,
    streamgages,
    water_wells,
    watersheds,
)

ALL_SOURCES = [
    # Where the site sits (slow to change)
    census_counties,
    watersheds,
    aquifers,
    karst,
    service_areas,
    population_blocks,
    # Existing uses
    water_wells,
    pws_by_county,
    dams,
    power_plants,
    # Water conditions (change daily or weekly)
    streamgages,
    obs_wells,
    corps_reservoirs,
    lakes,
    drought,
]
