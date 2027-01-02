"""
One Python file per public data source.

Each source file has:
  SOURCE        - name, publisher and web address of the data
  REFRESH_DAYS  - how often the data needs downloading again
  CHECK_FILE    - the main file it writes in site/data/ (its metadata holds the date)
  build()       - downloads the data and writes the file(s)

ALL_SOURCES below is the order they run in. Counties come first, because
the well and public water system sources use them to count by county. The
Missouri outline comes next: rivers.py uses it to keep rivers near
Missouri, and the streamgage, observation well and lake sources use it
(with the counties) to mark each record in_missouri. The detailed state
line and county outlines (for the site survey's distances to the state
line and county lines) follow.

The hand-kept tables (drought declarations, navigation targets) are only
checked and copied, so they take no time. The gage statistics and the gage
low flows come last: they need the streamgage list (and the statistics also
the state outline), and run once a month.
"""

from pipeline.sources import (
    aquifers,
    census_counties,
    corps_reservoirs,
    counties_detailed,
    dams,
    drought,
    drought_declarations,
    gage_low_flow,
    gage_statistics,
    karst,
    lakes,
    missouri_line,
    missouri_outline,
    navigation_targets,
    obs_wells,
    population_blocks,
    power_plants,
    pws_by_county,
    rivers,
    service_areas,
    streamgages,
    water_wells,
    watersheds,
)

ALL_SOURCES = [
    # Where the site sits (slow to change)
    census_counties,
    missouri_outline,
    missouri_line,
    counties_detailed,
    rivers,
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
    # Hand-kept tables from official documents, checked and published
    drought_declarations,
    navigation_targets,
    # Long-term flow statistics (need the streamgage list; monthly)
    gage_statistics,
    gage_low_flow,
]
