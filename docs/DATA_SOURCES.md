# Data sources and licenses

Each data file in `site/data/` records its source, publisher, source address
and retrieval date. The site shows the date beside every value.

## In use now
| Data | Publisher | Source | Refresh | Terms |
|---|---|---|---|---|
| Missouri county boundaries | U.S. Census Bureau | TIGERweb State_County service, layer 1 | Nightly | U.S. government work, public domain |

## Planned (phase 2)
Built nightly into static files:
USGS groundwater observation wells; U.S. Army Corps of Engineers reservoirs (CWMS);
National Inventory of Dams; U.S. Drought Monitor; EIA power plants and plant water use;
Census population; public water service areas (MSDIS); watersheds; aquifers and alluvium;
karst features; Missouri Geological Survey well records (public fields only, no owner
names or addresses); public water systems as counts and population served only.

Called live from the visitor's browser:
USGS Water Data API (api.waterdata.usgs.gov); NOAA National Water Prediction Service;
USGS NLDI and StreamStats.

Shown as placeholders: registered major water users ("pending data agreement") and
Missouri Mesonet soil moisture ("future").

## Software
| Library | Version | License | Where |
|---|---|---|---|
| Leaflet | 1.9.4 | BSD 2-Clause | `site/vendor/leaflet/` (self-hosted) |
