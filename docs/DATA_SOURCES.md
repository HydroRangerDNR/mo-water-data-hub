# Data sources and licenses

Each data file in `site/data/` records its source, publisher, source address
and retrieval date. The site shows the date beside every value.

## Built nightly into static files

The nightly job (`.github/workflows/refresh.yml`) downloads each source when
its refresh interval has passed, checks it (counts, fields, dates), and saves
it in `site/data/`. See `docs/DATA_CONTRACT.md` for each file's fields.

| Data | Publisher | Source address | Refresh (days) | Records | Terms |
|---|---|---|---|---|---|
| Counties (TIGERweb, current vintage) | U.S. Census Bureau | https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/1 | 30 | 115 | U.S. government work, public domain |
| States (TIGERweb, current vintage): Missouri state line | U.S. Census Bureau | https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/0 | 365 | 1 | U.S. government work, public domain |
| National Hydrography Dataset flowlines (medium resolution, 1:100,000), stream order 5 and larger | U.S. Geological Survey | https://hydro.nationalmap.gov/arcgis/rest/services/nhd/MapServer/4 | 180 | 688 | U.S. government work, public domain |
| Watershed Boundary Dataset, 12-digit subwatersheds (HUC12) | U.S. Geological Survey | https://hydro.nationalmap.gov/arcgis/rest/services/wbd/MapServer/6 | 90 | 2,000 | U.S. government work, public domain |
| Principal Aquifers of the United States (2003), Missouri area | U.S. Geological Survey | https://www.usgs.gov/apps/ngwmn/geoserver/wfs?service=WFS&request=GetFeature&typeName=ngwmn:aquifrp025 | 180 | 91 | U.S. government work, public domain |
| Springs (water/water_springs) and sinkholes (geology/sinkholes) | Missouri Department of Natural Resources, Missouri Geological Survey | https://gis.dnr.mo.gov/host/rest/services | 90 | 20,456 | Missouri public record, published by the state |
| Community Water System Service Area Boundaries (Missouri systems) | U.S. Environmental Protection Agency | https://services.arcgis.com/cJ9YHowT8TU7DUyn/arcgis/rest/services/Water_System_Boundaries/FeatureServer/0 | 90 | 1,272 | U.S. government work, public domain |
| 2020 Census blocks, population (TIGERweb) | U.S. Census Bureau | https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Tracts_Blocks/MapServer/2 | 365 | 169,004 | U.S. government work, public domain |
| Water well records (Missouri Geological Survey), public fields only | Missouri Department of Natural Resources, Missouri Geological Survey | https://gis.dnr.mo.gov/host/rest/services/geology/water_wells/MapServer/1 | 7 | 194,934 | Missouri public record, published by the state |
| Public water systems by county (SDWIS, via Envirofacts) | U.S. Environmental Protection Agency | https://data.epa.gov/efservice/WATER_SYSTEM/PRIMACY_AGENCY_CODE/MO/PWS_ACTIVITY_CODE/A/JSON | 30 | 2,835 | U.S. government work, public domain |
| National Inventory of Dams | U.S. Army Corps of Engineers | https://geospatial.sec.usace.army.mil/dls/rest/services/NID/National_Inventory_of_Dams_Public_Service/FeatureServer/0 | 30 | 12,635 | U.S. government work, public domain |
| Power plants (EIA-860M) with cooling water use (EIA thermoelectric cooling water data) | U.S. Energy Information Administration | https://www.eia.gov/electricity/data/eia860m/ | 30 | 560 | U.S. government work, public domain |
| Streamgage flows, flow percentiles and 7Q10 low flows | U.S. Geological Survey | https://api.waterdata.usgs.gov/ogcapi/v1/collections/daily | 1 | 493 | U.S. government work, public domain |
| Groundwater observation wells: latest water levels | U.S. Geological Survey and Missouri Geological Survey | https://api.waterdata.usgs.gov/ogcapi/v1/collections/daily | 1 | 427 | Missouri public record, published by the state |
| Corps of Engineers reservoir releases, lake levels and storage (CWMS Data API) | U.S. Army Corps of Engineers | https://cwms-data.usace.army.mil/cwms-data/ | 1 | 23 | U.S. government work, public domain |
| U.S. Drought Monitor: county drought statistics and drought map | National Drought Mitigation Center (University of Nebraska-Lincoln), USDA and NOAA | https://usdmdataservices.unl.edu/api/CountyStatistics/GetDroughtSeverityStatisticsByAreaPercent | 1 | 115 | Public; credit "U.S. Drought Monitor, produced by NDMC, USDA and NOAA" |
| States (TIGERweb, current vintage): Missouri state line, detailed (`missouri_line.geojson`) | U.S. Census Bureau | https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/0 | 365 | 1 | U.S. government work, public domain |
| Counties (TIGERweb, current vintage), detailed (`missouri_counties_detailed.geojson`) | U.S. Census Bureau | https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/1 | 30 | 115 | U.S. government work, public domain |
| Streamgage flow statistics: monthly percentiles, median and record low (`gage_statistics.json`) | U.S. Geological Survey | https://api.waterdata.usgs.gov/statistics/v0/observationNormals | 30 | 327 | U.S. government work, public domain |
| Governor's executive orders about drought, hand-kept list (`drought_declarations.json`) | Office of the Governor of Missouri; text published by the Missouri Secretary of State | `https://www.sos.mo.gov/library/reference/orders` | 1 (checked) | 9 | Missouri public record |
| Missouri River navigation flow targets, hand-kept table (`navigation_targets.json`) | U.S. Army Corps of Engineers, Northwestern Division | `https://www.nwd-mr.usace.army.mil/rcc/reports/mmanual/MissouriMainstemMasterManual2018text.pdf` | 30 (checked) | 4 | U.S. government work, public domain |

The streamgage source reads four public USGS services: daily mean flows
(`https://api.waterdata.usgs.gov/ogcapi/v1/collections/daily`), latest
readings for gages without a recent daily mean (`.../collections/latest-continuous`),
day-of-year flow statistics (`https://api.waterdata.usgs.gov/statistics/v0/observationNormals`),
and 7Q10 low flows from GageStats, part of USGS StreamStats
(`https://streamstats.usgs.gov/gagestatsservices/stations/<gage number>`).
GageStats answers one gage per request, so its values are kept between runs
and each gage is looked up again every 180 days. StreamStats has had long
outages; the nightly job first sends one request with a 10-second limit and,
if GageStats does not answer, skips the 7Q10 step for that night, keeps the
values it already has and carries on.

The rivers file uses the National Map's medium-resolution NHD layer
("Flowline - Small Scale"), which carries the NHDPlus Version 2 attributes,
including Strahler stream order. The high-resolution NHDPlus HR service on
the same server also has stream order, but its queries over the Missouri
area timed out (over 2 minutes) in December 2026, so it is not used.

The Missouri state line decides `in_missouri` on gages, wells and lakes
(point inside the state outline or a Missouri county outline); USGS's own
state record for each site is not used for this.

Privacy screening built into the pipeline:
- Well records: only well type, depth, water level, yield and year are
  requested; owner, business, site address and driller fields are never
  requested. Coordinates are rounded to 3 decimals (about 100 m). Public water
  supply wells are counted by county only, never mapped.
- Public water systems: counts and population served by county only.
- Each well, dam, plant and water system test fails if a field name suggests
  an owner, address or contact.

## Added for the site survey (2026-12-22)

**Detailed boundaries.** `missouri_line.geojson` (the state line as lines)
and `missouri_counties_detailed.geojson` (county outlines) come from the
same Census TIGERweb layers as the display files, but simplified by only
0.0001 degree (about 10 m) instead of 100 to 200 m, so the site survey can
measure distances to the state line and county lines and name the county
right up to a line. If a file would exceed its size limit (1.5 MB for the
line, 4 MB for the counties), the next coarser step is used and recorded
in `offset_degrees`. Each county is simplified on its own, so neighbors'
copies of a shared line can differ by up to about 10 m.

**Flow statistics.** `gage_statistics.json` covers the streamgages in
`streamgages.geojson` that are in Missouri or within 30 miles of the state
line. It reads two parts of the public USGS Water Data Statistics API:
day-of-year statistics (`https://api.waterdata.usgs.gov/statistics/v0/observationNormals`,
shared with the Streamflow tab's saved copy in `pipeline/cache/`) and
monthly minimums (`https://api.waterdata.usgs.gov/statistics/v0/observationIntervals`,
50 gages per request). Only approved daily mean flows are used. USGS's own
month-of-year percentiles are percentiles of one monthly median per year,
not of daily flows, so a month's percentiles are computed as the median of
that month's daily percentiles; the file's `method` field explains this
and how close it came to the full daily record in a December 2026 check.
The date of a record low is given when the published statistics can tell
it; otherwise only its month (a record low of 0 cfs often lasted many
days). Dating every record low to the day would take one request per
gage, which the USGS limit of 1,000 requests an hour per computer without
a key does not allow. If the statistics service does not answer, each gage
it could not be asked about takes its entry from the reference copy in
`pipeline/reference/gage_statistics.json` (made after a good build with
`python -m pipeline.save_reference_copies`), and that
entry's `statistics_date` shows its age.

For Missouri River main-stem gages whose record began by 1967 (St. Joseph,
Kansas City, Waverly, Boonville and Hermann in Missouri; Rulo and Nebraska
City upstream), the file also has a `regulated` block: the same statistics
for approved daily mean flows since October 1, 1967, from the USGS Water
Data API daily values (`https://api.waterdata.usgs.gov/ogcapi/v1/collections/daily/items`,
one request per gage, about 22,000 days each). The U.S. Army Corps of
Engineers' Missouri River Mainstem Reservoir System Master Water Control
Manual (November 2018, section 1-04, page I-3,
`https://www.nwd-mr.usace.army.mil/rcc/reports/mmanual/MissouriMainstemMasterManual2018text.pdf`)
says the main-stem reservoir system "was originally filled and became fully
operational in 1967." At Kansas City the whole record's lowest daily flow
is 1,500 cfs (January 10, 1937); since October 1967 it is 6,690 cfs
(December 27, 1990). If a gage's daily values cannot be downloaded, its
block comes from the reference copy, or is left out.

**Hand-kept tables.** Two tables come from official documents rather than
data services, so a person types them into `pipeline/reference/` and the
nightly job checks and publishes them unchanged. (Their addresses below
are written as code so the link check does not open them: the Secretary
of State's website turns away automated visitors, and the Corps documents
are large PDF files.)

- `drought_declarations.json`: the governor's executive orders about
  drought from 2022 on, each read in full from the text the Missouri
  Secretary of State publishes (`https://www.sos.mo.gov/library/reference/orders`).
  For each order the list records whether its own text declares a state of
  emergency and cites section 44.100, RSMo (all nine orders from 2022 to
  Dec 22, 2026 are drought alerts or their extensions and do neither).
  Each night the job also reads the first page of the governor's public
  list of orders (`https://governor.mo.gov/actions/executive-orders`) and
  prints a warning on the run's summary page if an order that mentions
  drought, or extends a listed order, is not yet in the list. It never adds
  anything itself. The check stops the run if an order marked "in force"
  has passed the end date written in it, so a person must look for an
  extension.
- `navigation_targets.json`: the Missouri River navigation flow targets at
  Sioux City, Omaha, Nebraska City and Kansas City, from the Corps of
  Engineers' Missouri River Mainstem Reservoir System Master Water Control
  Manual (2018 revision, Table VII-1 and Table VII-4), confirmed in Plate 3
  of the 2025-2026 Annual Operating Plan
  (`https://www.nwd-mr.usace.army.mil/rcc/reports/pdfs/finalAOP2025-2026.pdf`).
  A value not found in those documents is null (the Nebraska City season
  closing date).

## Added for the hub tabs
| Data | Publisher | Source address | Used for |
|---|---|---|---|
| Corps lake levels, storage and conservation pools | U.S. Army Corps of Engineers | https://cwms-data.usace.army.mil/cwms-data/ (timeseries, levels) | Lakes and Lake groups tabs: percent full, lookbacks, one-year history |
| River basin (HUC-4) names | USGS Watershed Boundary Dataset | https://hydro.nationalmap.gov/arcgis/rest/services/wbd/MapServer (layer 2) | River basin labels on lakes, gages and wells |
| National aquifer names | USGS Water Data API | https://api.waterdata.usgs.gov/ (national-aquifer-codes) | Aquifer of each observation well |
| Daily flows and water levels, last 400 days | USGS Water Data API | https://api.waterdata.usgs.gov/ (daily, field-measurements) | Lookbacks and history charts |
| Missouri drought by category, last 104 weeks | U.S. Drought Monitor | https://usdmdataservices.unl.edu/api/ (StateStatistics, CountyStatistics) | Drought tab chart and county categories |
| County to climate division list | NOAA National Centers for Environmental Information | https://www.ncei.noaa.gov/pub/data/cirs/climdiv/ | Drought tab climate division filter |

The chart histories (`site/data/history/`) are rebuilt every night and passed
to the publishing job through GitHub's cache; they are not saved in the
repository.

## Called live from the visitor's browser
| Service | Publisher | Used for |
|---|---|---|
| Network-Linked Data Index (https://api.water.usgs.gov/nldi/) | USGS | River trace up and down from the site; USGS sites along it |
| National Water Prediction Service (https://api.water.noaa.gov/nwps/v1/) | NOAA | Modeled flow now at the site's river reach (National Water Model) |
| Water Data API (https://api.waterdata.usgs.gov/) | USGS | Latest flow reading at the traced streamgages |

StreamStats (ungaged low-flow estimates) is not yet connected; the report
shows "not available" for it. If a live service does not answer, the report
shows "not available" for that part only.

## Not in public data
- Registered major water users: not in public data.

## Background map
| Data | Publisher | Source | Refresh | Terms |
|---|---|---|---|---|
| Streets, places, rivers and lakes (Missouri and a margin around it) | OpenStreetMap contributors, packaged daily by Protomaps | build.protomaps.com daily world file, cut to Missouri by `.github/scripts/build_basemap.sh` | Monthly, while publishing | Open Database License; credit shown on the map |

The file (`site/basemap/missouri.pmtiles`, about 180 MB) is built while the
site is published and is never saved in the repository.

## Software
| Library | Version | License | Where |
|---|---|---|---|
| Leaflet | 1.9.4 | BSD 2-Clause | `site/vendor/leaflet/` (self-hosted) |
| protomaps-leaflet (draws the background map) | 5.1.0 | BSD 3-Clause | `site/vendor/protomaps-leaflet/` (self-hosted) |
| Pyodide (runs Python in the browser), core only | 314.0.8 | Mozilla Public License 2.0 | `site/vendor/pyodide/` (self-hosted) |
| pmtiles command-line tool (builds the background map; not part of the site) | 1.31.2 | BSD 3-Clause | Downloaded during publishing, checksum verified |
