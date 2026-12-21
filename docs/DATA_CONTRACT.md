# Data contract: the files in site/data/

The nightly job writes these files; the point query reads them. If a field
name changes here, the analysis code must change with it.

Every file has a `metadata` block: `source`, `publisher`, `source_url`,
`retrieved_utc`, `record_count`, and, where the source publishes one,
`data_date` (the date the data describe, YYYY-MM-DD). Missing values are
JSON `null`, never 0. Coordinates are WGS84 longitude/latitude, 5 decimals
unless noted. Polygons are simplified to about 100 to 200 m.

Large point layers are split into quarter-degree grid squares (see
`analysis/grid.py`): `site/data/<layer>/index.json` lists the columns
(`fields`, starting with `lat`, `lon`) and the squares; each square is
`site/data/<layer>/<row>_<col>.json` holding `{"rows": [[...], ...]}`.

| File | Kind | Properties / columns | Refresh |
|---|---|---|---|
| `missouri_counties.geojson` | polygons | `geoid`, `name` | 30 days |
| `watersheds_huc8.geojson` | polygons | `huc8`, `name`, `area_sqmi` | 90 days |
| `watersheds_huc12.geojson` | polygons | `huc12`, `name`, `huc8` | 90 days |
| `aquifers.geojson` | polygons | `aquifer`, `rock_type` (principal aquifers, Missouri area) | 180 days |
| `alluvium.geojson` | polygons | `name` (or null) | 180 days |
| `karst/` | grid points | `lat`, `lon`, `kind` (`spring` / `sinkhole`), `name` | 90 days |
| `losing_streams.geojson` | lines | `name` | 90 days |
| `service_areas.geojson` | polygons | `system_name`, `pws_id`, `population_served` (EPA community water system service areas, Missouri systems; areas may overlap) | 90 days |
| `population_blocks/` | grid points | `lat`, `lon`, `pop` (2020 Census block interior point, blocks with people only) | 365 days |
| `water_wells/` | grid points | `lat`, `lon` (3 decimals), `type` (Domestic, High Yield, Multi-Family), `depth_ft`, `water_level_ft`, `yield_gpm`, `year` | 7 days |
| `water_wells_public_by_county.json` | table | `data`: {county geoid: count of public-supply well records} | 7 days |
| `pws_by_county.json` | table | `data`: {county geoid: {`systems`, `community_systems`, `population_served`}} | 30 days |
| `streamgages.geojson` | points | `id` (USGS-########), `name`, `drainage_sqmi`, `flow_cfs`, `flow_date`, `percentile`, `percentile_class`, `q7_10_cfs`, `active` | 1 day |
| `obs_wells.geojson` | points | `id`, `name`, `county`, `level_ft` (depth to water), `level_date`, `change_30d_ft`, `trend` (Rising/Falling/Steady/Not enough data), `percentile`, `percentile_class` | 1 day |
| `dams.geojson` | points | `nid`, `name`, `river`, `purposes`, `hazard`, `height_ft`, `normal_storage_acft`, `max_storage_acft`, `owner_type`, `year` | 30 days |
| `corps_reservoirs.json` | table | `data`: list of {`name`, `lat`, `lon`, `outflow_cfs`, `pool_elev_ft`, `storage_pct`, `value_date`, `mainstem` (true for Gavins Point)} | 1 day |
| `power_plants.geojson` | points | `plant_id`, `name`, `primary_fuel`, `capacity_mw`, `cooling_water_source`, `withdrawal_mgd`, `consumption_mgd`, `water_year`, `state` | 30 days |
| `drought.geojson` | polygons | `dm` (0 to 4; D0 to D4), with `data_date` = map date | 1 day |
| `drought_by_county.json` | table | `data`: {county geoid: {`none`, `d0`, `d1`, `d2`, `d3`, `d4` (percent of area, D0 to D4 cumulative as the Drought Monitor publishes), `map_date`}} | 1 day |

Streamgages, observation wells, dams and power plants cover Missouri plus
about 30 miles past the state line, so a trace that crosses the border still
finds them. Population blocks, well records, karst and service areas are
Missouri only; near the state line the report says what share of the radius
is in Missouri and that those counts cover the Missouri part only.

## Never published
Owner names and addresses, business names, site addresses, contractor and
driller names, and the locations of public water supply wells, intakes,
treatment plants and tanks. Each well and facility test fails if a field
name suggests any of these.
