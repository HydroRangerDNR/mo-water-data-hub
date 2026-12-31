# Data sources and licenses

The project is a DRAFT:

> DRAFT. This site is a draft built from public data. It is not to be used for any purpose yet.

Each data file in `site/data/` records its source, publisher, source address
and retrieval date. The site shows the date beside every value. Plate 8,
Drawdown, keeps its own data in `site/drawdown/data/`; its sources are in
"Plate 8, Drawdown: data and value sources" below.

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
  supply wells are counted by county only, never mapped, by this pipeline.
  Plate 8, and section 7.4 of the Site survey on Plate 7, read the drawdown
  tool's own well files instead and map the wells near a site there; see
  "The tool's other data" below for what they show.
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
- Registered major water users: not in public data at the site level. The
  Missouri DNR Major Water Users program (§§ 256.400 to 256.433 RSMo) keeps
  each registered user's wells and average daily withdrawal in a sign-in
  system, so Plate 8 cannot add their pumping. Its method notes say so on
  every result.

## Plate 8, Drawdown: data and value sources

Plate 8's data live in `site/drawdown/data/` and load only when the plate,
or section 7.4 of the Site survey, needs them. None of it is in the
offline download or the installed app. Every file records where its
numbers came from. The tool's citations, one entry per source with its
report, page or table and link, are in
`site/drawdown/data/notes/citations.json` (96 sources); its printed reports
list them.

### Two value sources for the aquifer

Every drawdown result names, for every number, which of the two it used
(`values_used`), with `values_version` and the engine's `ENGINE_VERSION`.

**1. County values from the DNR county workbook, reviewed by Missouri
Geological Survey staff** (`site/drawdown/data/values/county_values.json`).
One row for each county and aquifer slot: 360 rows for the 114 counties and
the City of St. Louis (Alluvial 115, Bedrock 111, Upland drift 44, Buried
valley 25, Springfield Plateau 23, St. Francois 14, Shallow Mississippian
10, Tributary 7, McNairy 6, Wilcox 5).

- **What each row holds:** the workbook's low, central and high
  transmissivity (T, ft²/day) and storage (S), leakance where it gives one,
  the evidence rating (1, an aquifer test in the county, to 5, a regional or
  borrowed value), the DISAGREEMENT flag, the USGS Ozark model's values for
  the county where the model covers the aquifer, the basis in words, and the
  sources by report name.
- **Version:** `values_version` "mgs-2026-12-30.2", reviewed December 30,
  2026. The file names the SHA-256 of the exact workbook it was made from.
  It changes whenever a value changes, and every result, report and run
  receipt records it.
- **Provenance:** every number keeps the workbook cell it came from, such
  as `"T.central": "Aquifer Values!G5"`.
- **Reproduction:** `pipeline/drawdown_values/build_values.py` runs rules A
  to I on the workbook's own records for each row and compares the answer
  with the workbook's published numbers (within 0.6 percent, the workbook's
  three significant figures). The result is in each row (`reproduced`) and
  in `reproduction.json` and `reproduction.md` beside the file: of the 360
  rows, 66 match, 110 differ, each with a reason, and 184 have a number that
  cannot be checked from the records, each with a reason (December 30, 2026
  workbook). The published values always stay the workbook's numbers.
- **Sources cited by the rows:** U.S. Geological Survey reports
  (Professional Papers, Scientific Investigations Reports, Water-Resources
  Investigations Reports, Hydrologic Atlases and Open-File Reports, such as
  PP 1854 with the Ozark Plateaus model v1.1, SIR 2016-5137, WRI 82-27 and
  WRI 85-4102), Missouri DNR water resources reports (WR series), the
  Missouri DNR public drinking water wells layer, and pump tests compiled
  by the Missouri Geological Survey and the Missouri DNR.
- **Kept out:** the file holds only county-level values, ratings, sources by
  report name and cell references. The workbook itself is never committed,
  because its Pump Tests sheet holds per-well internal test analyses; no
  per-well test row, well owner name, address, internal file name or staff
  name is published. A row's basis sentence may name a public water supply
  well and give the T its test gave (for example "Pump tests: 1 well, T
  544" for a city well, or two city wells' T values), because that is how
  the workbook explains a county value that rests on one or two wells, and
  public water system names are published (DEC-70). It never gives the
  test's date, its readings, an MGS WL number or where the test file is
  kept. `pipeline/drawdown_values/privacy.py` scans the file,
  and the `privacy` check runs the scan.
- More in `site/drawdown/data/values/README.md`.

**2. The statewide grid** (`site/drawdown/data/grid/`, the calibrated
bedrock and sand maps, with a 400-draw range), as before. Its sources are
listed in `site/drawdown/data/value_sources.json`: Missouri DNR well logs
and public supply wells; USGS Professional Paper 1305 (transmissivity and
leakage maps); for sand, Missouri DNR driller logs and tested wells
(with Nebraska DNR and Kansas WWC5 tested wells for the big rivers), corrected
to the published Missouri River aquifer tests and the river values in USGS
WRI 82-27, USGS WRI 84-4277 and WRI 85-4102, the USGS Mississippi Alluvial
Plain test list and base-of-alluvium map, USGS PP 448-C, MERAS (USGS SIR
2008-5098), and Missouri DNR 1:100,000 bedrock maps.

**How the two relate.** The county values drive the worst case (low T), the
central value and its range, the evidence rating and the site-test flag for
the county and aquifer slot the well draws from. The statewide grid value
at the point runs as the second answer. When the two differ by more than 3
times, rule G flags DISAGREEMENT and both runs are shown. Where the county
file has no row for the slot, the statewide grid is used and the result
says so. As the Missouri DNR fact sheet PUB3025 ("Pump test", 2022) puts
it, due to Missouri's geology, transmissivity values "are only locally
accurate, and cannot be applied to other locations." The method is in
`docs/METHODS_DRAWDOWN.md`.

### Drought water levels (`site/drawdown/data/drought/levels.json`)

For comparing drawdown with the water above the pump in each neighbor well
at drought water levels.

- **Source:** U.S. Geological Survey, Water Data for the Nation: daily depth
  to water below land surface (parameter 72019), at the observation wells
  of the USGS and the Missouri Geological Survey
  (`https://waterdata.usgs.gov/monitoring-location/<id>/`). Made December
  30, 2026 from readings through December 29, 2026.
- **Rule:** for each of the 163 observation wells with at least 60 months of
  record in its last 15 years, the 90th percentile of the monthly average
  depth to water (only the driest 10 percent of months go that deep; USGS
  calls a level below its 10th percentile "much below normal") and the
  median. A neighbor's drought level is its own recorded water level plus
  that difference, from the nearest observation well in the same aquifer
  within 30 miles.
- **Pump depth, an estimate, always labeled so:** no public record gives
  the pump depth of a private well. The Missouri DNR public drinking water
  wells map (`https://gis.dnr.mo.gov/host/rest/services/water/PubDrinkingWaterWells_SWA/MapServer/0`,
  fields TOTDEPTH, STATICLEVE and PUMPDEPTH; 2,477 of 4,140 records usable,
  read December 30, 2026) gives the share of the water column above the
  pump, by size of water column. The tool applies that share to each
  neighbor's recorded depth and water level. Casing is not used: in the
  same records a rule built on casing missed by more (median miss 40
  percent, against 27 percent for the rule used).

### Public pumping rates (`site/drawdown/data/pumping/`)

For adding drawdown from nearby pumping wells, where a public source gives
what a well pumps on an average day.

| Source | Used for |
|---|---|
| Census of Missouri Public Water Systems, 2026 edition (Missouri DNR) | Each community water system's average daily consumption and its groundwater share, spread evenly over its active wells (an assumption, labeled so) |
| Missouri DNR public drinking water wells map | Well places, status and aquifer (its capacity fields are never used as rates) |
| U.S. Energy Information Administration thermoelectric cooling water data (the hub's copy, `site/data/power_plants.geojson`) | The plants whose only reported cooling water source is wells or an aquifer, placed at the plant |

Built December 30, 2026: 2,268 wells (1,988 with a rate, 277 listed with no
usable rate, 3 plants). Wells of homes, farms, businesses and industry,
noncommunity systems, and water systems in other states have no public
pumping rate, so their pumping is not added, and the method notes say so.
A driller's tested yield is a capacity and is never used as a rate. Every
source checked, and why each was used or not, is in
`site/drawdown/data/pumping/README.md`.

### The tool's other data
- **Wells:** Missouri DNR certified wells, public drinking water wells and
  observation wells; USGS observation wells; Kansas Geological Survey,
  Nebraska DNR, Iowa DNR, Illinois State Geological Survey and Oklahoma
  Water Resources Board well records; the USGS well inventory for Arkansas,
  Kentucky and Tennessee (`data/wells/`). Plate 8, and section 7.4 of the
  Site survey on Plate 7, map and list the well records near a site from
  these files. Public water supply wells are shown by system name and well
  number, as the Missouri DNR already publishes them on its public drinking
  water wells map (DEC-70), and observation wells by their public site
  number. Every other record (home, high-yield, shared home and other wells,
  the certified-well copies of public supply wells, and other states'
  records) is shown by kind, depth, water level, yield, casing, year and
  place only: it has no record identifier from its source (no state
  reference number, which is the key to the owner's name and address in
  DNR's well service), only an opaque id that holds for one file, and its
  place is rounded to 3 decimals (about 100 m), as the hub's own well layer
  is. A Missouri certified well that the hub's well layer
  (`site/data/water_wells/`) also shows has the hub's place exactly, so one
  well never has two published places that together would pin it closer.
  No owner name or address is in these files.
  `site/drawdown/tools/make_public_wells.py` writes them this way, and the
  privacy check fails on a private well record with a reference number or
  more than 3 decimals, or with a place other than the hub layer's for the
  same well, in the files or in commits not yet pushed
  (`site/drawdown/data/wells/README.md`).
- **Rivers:** USGS NHDPlus Version 2 flowlines, with modeled average and
  August flows (`data/rivers/`).
- **Streams and low flows:** USGS approved daily flows, the Watershed
  Boundary Dataset and NHDPlus Version 2; 7Q10 worked out for the tool with
  the method of USGS SIR 2013-5090 (`data/streams/`).
- **Usual water levels:** the same USGS daily depth to water as the drought
  levels (`data/normal/`).
- **Map base:** OpenStreetMap (Protomaps daily build of December 29, 2026),
  USGS National Hydrography Dataset, Census TIGERweb boundaries and Mapzen
  terrain tiles (USGS 3DEP), as plain files in `site/drawdown/basemap/`
  (credits and licenses in `site/drawdown/basemap/SOURCES.md`).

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
| MapLibre GL JS (Plate 8's map) | 5.24.2 | BSD 3-Clause | `site/drawdown/basemap/vendor/maplibre/` (self-hosted) |
| three.js (Plate 8's 3D block) | r159 | MIT | `site/drawdown/vendor/three.min.js` (self-hosted) |
