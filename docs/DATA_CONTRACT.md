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

## Hub tabs: additional files and fields

These feed the data tabs (Overview, Lakes, Lake groups, Streamflow,
Groundwater, Drought). Existing fields above never change meaning or
disappear; new fields are only added. Lookback keys everywhere:
`today`, `1wk`, `1mo`, `3mo`, `6mo`, `1yr` (7, 30, 91, 182 and 365 days
back), counted back from the file's `data_date`. A lookback value is the
daily value on the target date, or the nearest day's within 3 days, else
`null`. Gages and lakes take their lookbacks from the same daily series
their history files hold, so each lookback is a value the chart shows;
wells also use hand measurements on days without a daily value. One
exception to the 3 days: a streamgage's `lb_today` is the daily mean of the
`data_date` itself, so it always equals that gage's history value for
`data_date`, or is `null`.

Headlines and other sentences write dates as "Dec 21, 2026"; date fields
stay YYYY-MM-DD.

| File | Kind | Properties / content | Refresh |
|---|---|---|---|
| `lakes.geojson` | points | `lake_id`, `lake_name`, `owner` (Corps district name or utility), `corps_district` (e.g. "Kansas City District (NWK)", null if not Corps), `river_basin` (HUC-4 name with code, e.g. "Osage (1029)"), `huc8`, `county`, `elev_ft`, `obs_date`, `top_cons_ft` (top of the conservation pool, ft, for the time of the latest level reading), `ft_above_cons_top` (`elev_ft` minus `top_cons_ft`, ft, 2 decimals; negative when the lake is below the top of its conservation pool; null when either is unknown), `cons_storage_af`, `cons_capacity_af`, `pct_full`, `pct_date`, `lb_today`, `lb_1wk`, `lb_1mo`, `lb_3mo`, `lb_6mo`, `lb_1yr` (percent full at each lookback, from the last reading of each day, as in the history file), `outflow_cfs`, `data_status` ("Current", "Stale" or "not available"), `headline` (one plain sentence) | 1 day |
| `lake_groups.json` | table | `data`: list of {`group_id`, `group_type` ("Statewide", "River basin", "Corps district"), `group_name`, `pct_full` (sum of conservation storage / sum of conservation capacity, ratio of sums), `storage_af`, `capacity_af`, `lakes_counted`, `lakes_total`, `members` (list of lake_id), `as_of`, `lb_1wk` ... `lb_1yr`, `headline`} | 1 day |
| `obs_wells.geojson` (added fields) | points | `aquifer` (national aquifer name or null), `lb_today` ... `lb_1yr` (depth to water, ft), `data_status`, `river_basin`, `huc8` | 1 day |
| `streamgages.geojson` (added fields) | points | `county`, `river_basin`, `huc8`, `lb_today` ... `lb_1yr` (daily mean flow, cfs; `lb_today` is the daily mean of `data_date` exactly), `flow_kind` (what `flow_cfs` is: "daily mean", the mean of the latest complete day, or "latest reading", the gage's newest reading, used when it publishes no daily mean or its newest daily mean is 2 or more days older than its newest reading). Only a daily mean is ranked, because USGS builds the flow statistics from daily means: for a "latest reading" `percentile` is null. Whenever `percentile` is null, `percentile_class` is "Not ranked". | 1 day |
| `drought_by_county.json` (added keys per county) | table | `county_name`, `climate_division`, `cat_none`, `cat_d0` ... `cat_d4` (percent of area in each category alone), `d1_d4_pct`, `dm_class` (-1 = none, 0 to 4 = D0 to D4: the main drought category, the category alone with the largest share among D0 to D4, ties to the worse; the share with no drought is not compared), `dm_label`, `change_4wk`, `change_12wk` (change in D1 to D4 percent, percentage points, 1 decimal, 0.0 never written -0.0), `trend_4wk` ("Worse", "Better", "No change", from the published change), `headline` (for example "Cass County: main drought category (D0 to D4) is D0 Abnormally dry, covering 8.0% of the county; 92.0% has no drought or abnormal dryness (Drought Monitor map of Dec 15, 2026)."). The older keys `none`, `d0` ... `d4` stay cumulative as before. | 1 day |
| `drought_state.json` | table | `data`: list of weekly {`map_date`, `none`, `d0`, `d1`, `d2`, `d3`, `d4`} for Missouri, percent of area in each category alone, last 104 weeks | 1 day |
| `history/lakes/<lake_id>.json`, `history/wells/<id>.json`, `history/gages/<id>.json` | series | `metadata` (as above, plus `unit` and `label`), `series`: list of [YYYY-MM-DD, value], daily, last 400 days; lakes give percent full (or elevation in ft when storage is not published, with `unit` saying so); wells give depth to water (ft); gages give daily mean flow (cfs) | 1 day |

## Map-first overview: additional files and fields (2026-12-22)

| File or field | Content |
|---|---|
| `rivers.geojson` | Major rivers and streams for the statewide map: LineString or MultiLineString features with `name` (null if unnamed) and `order` (Strahler stream order, integer). Missouri plus about 30 miles; simplified for statewide display; under 4 MB. |
| `missouri_outline.geojson` | One feature: the Missouri state boundary (Polygon or MultiPolygon), property `name`. |
| `in_missouri` on `streamgages.geojson`, `obs_wells.geojson`, `lakes.geojson` | true when the site (or lake dam location) is inside the Missouri state line. Every statewide headline ("Missouri water today") counts only records with `in_missouri` true; maps may still show the others. |
| `drought_by_county.json` per county: `dm_class` / `dm_label` | Changed rule: the category covering the most area among None, D0, D1, D2, D3, D4 (ties go to the worse category). A county that is mostly None reads None. |
| `drought_by_county.json` per county: `dsci`, `dsci_4wk_ago`, `dsci_change_4wk` | Drought Severity and Coverage Index: the sum of the cumulative percent of area in D0 or worse, D1 or worse, D2 or worse, D3 or worse and D4 (0 to 500; higher is worse). The 4-week change uses this index, so a county that moves from D3 to D4 shows as worse even when its D1 to D4 share stays at 100%. `trend_4wk` ("Worse", "Better", "No change") uses a change of more than 5 index points. |
| `lake_groups.json` | The statewide group's `group_name` reads "Corps lakes in and near Missouri"; an added group `missouri_only` ("Lakes in Missouri") counts only lakes with `in_missouri` true. |
