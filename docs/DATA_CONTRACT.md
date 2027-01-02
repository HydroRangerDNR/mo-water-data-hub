# Data contract: the files in site/data/ and Drawdown's values file

The data refresh writes the files in `site/data/`; the point query and the
plates read them. If a field name changes here, the analysis code must
change with it. Drawdown reads its own files in
`site/drawdown/data/`; the ones this project writes are in "Drawdown: the
files this project writes" at the end.

The project is a DRAFT:

> DRAFT. This site is a draft built from public data. It is not to be used for any purpose yet.

Every file has a `metadata` block: `source`, `publisher`, `source_url`,
`retrieved_utc`, `record_count`, and, where the source publishes one,
`data_date` (the date the data describe, YYYY-MM-DD). Missing values are
JSON `null`, never 0. Coordinates are WGS84 longitude/latitude, 5 decimals
unless noted. Polygons are simplified to about 100 to 200 m.

`manifest.json` lists the files. Its `datasets` have `id`, `file`, `name`,
`publisher`, `url`, `records`, `retrieved_utc` (that source's own download
time), `data_date`, `refresh_days` and `refresh_note` (how often it is updated,
in words, when "daily" does not say it all; else null) and `kept`: null, or, when
the last try to refresh the source failed and its last good files are still in
use, `reason` ("the refresh did not finish", "the new files did not pass their
tests" or "the run's time was used up") and `last_good_utc` (when those files
were downloaded). The manifest's
`refreshed_utc` is the OLDEST download time among the sources that change daily, so "Daily
data refreshed" on a page is true of all of them: a streamflow update moves
`retrieved_utc` of `streamgages` and leaves `refreshed_utc` alone. To tell
whether anything is new, compare the `retrieved_utc` values, not
`refreshed_utc`.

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
| `streamgages.geojson` | points | `id` (USGS-########), `name`, `drainage_sqmi`, `flow_cfs`, `flow_date`, `percentile`, `percentile_class`, `q7_10_cfs`, `active`. `percentile` here and in `obs_wells.geojson`: the rank among USGS's statistics for the same calendar day, by straight lines between its published points, as the nearest whole number in the same class as the exact rank (9.9 is the 9th, "Much below normal"). A value equal to several points has the one nearest the 50th, so a dry stream is at the 25th on a date when a quarter of the past years were dry too | 1 day |
| `obs_wells.geojson` | points | `id`, `name`, `county`, `level_ft` (depth to water), `level_date`, `change_30d_ft`, `trend` (Rising/Falling/Steady/Not enough data), `percentile`, `percentile_class`. The change, trend and percentile are as of `level_date`, which can be months old: the Groundwater and Overview tabs give a well last read more than a week before `data_date` no 30-day trend and do not count it among the ranked wells | 1 day |
| `dams.geojson` | points | `nid`, `name`, `river`, `purposes`, `hazard`, `height_ft`, `normal_storage_acft`, `max_storage_acft`, `owner_type`, `year` | 30 days |
| `corps_reservoirs.json` | table | `data`: list of {`name`, `lat`, `lon`, `outflow_cfs`, `pool_elev_ft`, `storage_pct`, `value_date`, `mainstem` (true for Gavins Point)}. A lake that does not answer keeps its last values and their `value_date` for up to 10 days, and its place | 1 day |
| `power_plants.geojson` | points | `plant_id`, `name`, `primary_fuel`, `capacity_mw`, `cooling_water_source`, `withdrawal_mgd`, `consumption_mgd`, `water_year`, `state` | 30 days |
| `drought.geojson` | polygons | `dm` (0 to 4; D0 to D4), with `data_date` = map date | 1 day |
| `drought_by_county.json` | table | `data`: {county geoid: {`none`, `d0`, `d1`, `d2`, `d3`, `d4` (percent of area, D0 to D4 cumulative as the Drought Monitor publishes), `map_date`}} | 1 day |

Streamgages, observation wells, dams and power plants are downloaded for a
box around Missouri (96.3 to 88.6 degrees west, 35.5 to 41.1 degrees north),
so a trace that crosses the border still finds them. Every place within
about 28 miles of Missouri is inside the box, but it is a rectangle, so it
reaches much farther in places: up to about 155 miles past the state line
at its northeast corner, in central Illinois. In December 2026, 137 of the
262 streamgages outside Missouri were more than 30 miles past the state line
(the farthest about 150 miles, Vermilion River at Pontiac, Illinois), and 58
of the 144 observation wells outside Missouri (the farthest about 80 miles,
in Oklahoma). `in_missouri` (below) marks the gages, wells and lakes inside
the state line. The drought map is clipped to the same box. Population
blocks, well records, karst and service areas are Missouri only; near the
state line the report says what share of the radius is in Missouri and that
those counts cover the Missouri part only.

## Never published
Owner names and addresses, business names, site addresses, contractor and
driller names, and, in `site/data/`, the locations of public water supply
wells, intakes, treatment plants and tanks. Each well and facility test
fails if a field name suggests any of these. (Drawdown's own data show the
public drinking water wells the Missouri DNR already publishes on its map,
with the system's name and well number only; DEC-70.)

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
| `lakes.geojson` | points | `lake_id`, `lake_name`, `owner` (Corps district name or utility), `corps_district` (e.g. "Kansas City District (NWK)", null if not Corps), `river_basin` (HUC-4 name with code, e.g. "Osage (1029)"), `huc8`, `county`, `elev_ft`, `obs_date`, `top_cons_ft` (top of the conservation pool, ft, for the time of the latest level reading), `ft_above_cons_top` (`elev_ft` minus `top_cons_ft`, ft, 2 decimals; negative when the lake is below the top of its conservation pool; null when either is unknown), `cons_storage_af`, `cons_capacity_af`, `pct_full`, `pct_date`, `lb_today`, `lb_1wk`, `lb_1mo`, `lb_3mo`, `lb_6mo`, `lb_1yr` (percent full at each lookback, from the last reading of each day, as in the history file), `outflow_cfs` (the average release through the dam over one whole day, cfs), `outflow_date` (added in version 1.2: that day, usually a day or two before `obs_date`; null when `outflow_cfs` is null, and the other way round), `data_status` ("Current", "Stale" or "not available"; from the date of the percent full, or of the level when there is no percent full), `headline` (one plain sentence). A lake that does not answer keeps its last readings and their dates for up to 10 days (docs/METHODS.md, section 11) | 1 day |
| `lake_groups.json` | table | `data`: list of {`group_id` (`statewide` first, then `missouri_only`, `basin_<code>`, `district_<code>`), `group_type` ("Statewide", "River basin", "Corps district"; both `statewide` and `missouri_only` are "Statewide"), `group_name`, `pct_full` (sum of conservation storage / sum of conservation capacity, ratio of sums), `storage_af`, `capacity_af`, `lakes_counted`, `lakes_total`, `members` (list of lake_id), `as_of`, `lb_1wk` ... `lb_1yr`, `headline`, and `kept` (true) only on a group whose total is from an earlier run because too many of its lakes did not answer}. The file's `data_date` is the `statewide` group's `as_of`, so it is older than that of `lakes.geojson` while that total is kept; each group's own date is its `as_of`. Look-backs count back from the `data_date` of `lakes.geojson`, also in a group with an older `as_of`; those of a `kept` group count back from its own `as_of` | 1 day |
| `obs_wells.geojson` (added fields) | points | `county` now carries its state ("Jackson County, MO"), `aquifer` (national aquifer name or null), `lb_today` ... `lb_1yr` (depth to water, ft), `data_status`, `river_basin`, `huc8` | 1 day |
| `streamgages.geojson` (added fields) | points | `county` (with its state, "Jackson County, MO", "Johnson County, KS"), `river_basin`, `huc8`, `lb_today` ... `lb_1yr` (daily mean flow, cfs; `lb_today` is the daily mean of `data_date` exactly), `flow_kind` (what `flow_cfs` is: "daily mean", the mean of the latest complete day, or "latest reading", the gage's newest reading, used when it publishes no daily mean, or has none for `data_date` and its last one is 2 or more days older than its newest reading). `data_date` is the newest full day: the newest finished day USGS has posted for at least 90% of the gages. That is normally yesterday; before USGS posts it (about 2:05 to 2:50 AM Central) it is the day before, for every gage. `flow_cfs` and the look-backs can be negative where water backs up. Only a daily mean is ranked, because USGS builds the flow statistics from daily means: for a "latest reading" `percentile` is null. Whenever `percentile` is null, `percentile_class` is "Not ranked". | 1 day |
| `streamgages.geojson` (added in version 1.2) | points | The gage's newest reading, beside the daily mean: `latest_cfs` (flow, cfs; can be negative where water backs up), `latest_stage_ft` (stage, feet above the gage's own zero; can be negative), `latest_time` (when it was measured, UTC, "2026-12-31T18:45:00Z"). Each is a number or time, or null; `latest_time` is null exactly when both numbers are. A reading more than 24 hours old when the file was made is left out. Ice, backwater and equipment remarks give null, never 0 and never an older reading. One time covers both numbers: the flow's time, with the stage given only if measured within 15 minutes of it; with no flow, the stage's time. A gage with two stage sensors (above and below a dam) gets the one where its flow is measured; null if that sensor is silent or USGS does not say which it is, never the other sensor's stage. A reading is never ranked: `flow_cfs`, `flow_date`, `percentile` and the look-backs keep their meaning. | each run |
| `drought_by_county.json` (added keys per county) | table | `county_name`, `climate_division`, `cat_none`, `cat_d0` ... `cat_d4` (percent of area in each category alone), `d1_d4_pct`, `dm_class` (-1 = None, 0 to 4 = D0 to D4: the main drought category; rule changed 2026-12-22, see the last section: None now competes, so a mostly None county reads None), `dm_label`, `change_4wk`, `change_12wk` (change in D1 to D4 percent, percentage points, 1 decimal, 0.0 never written -0.0), `trend_4wk` ("Worse", "Better", "No change"; since 2026-12-22 from `dsci_change_4wk`, see the last section), `headline` (for example "Taney County: main drought category is D4 Exceptional drought, covering 50.8% of the county; 100.0% is in moderate drought or worse and 0.0% has no drought or abnormal dryness. Drought Severity and Coverage Index (0 to 500, higher is worse): 451, down 33 points in 4 weeks (Drought Monitor map of Dec 15, 2026)."). The older keys `none`, `d0` ... `d4` stay cumulative as before. | 1 day |
| `drought_state.json` | table | `data`: list of weekly {`map_date`, `none`, `d0`, `d1`, `d2`, `d3`, `d4`} for Missouri, percent of area in each category alone, last 104 weeks | 1 day |
| `history/lakes/<lake_id>.json`, `history/wells/<id>.json`, `history/gages/<id>.json` | series | `metadata` (as above, plus `unit` and `label`), `series`: list of [YYYY-MM-DD, value], daily, last 400 days; lakes give percent full (or elevation in ft when storage is not published, with `unit` saying so); wells give depth to water (ft); gages give daily mean flow (cfs). A lake's `series` is empty, and its `label` says why, when the lake did not answer and there was no earlier chart to keep | 1 day |

## Map-first overview: additional files and fields (2026-12-22)

| File or field | Content |
|---|---|
| `rivers.geojson` | Major rivers and streams for the statewide map: LineString or MultiLineString features with `name` (null if unnamed) and `order` (Strahler stream order, integer). From the USGS National Hydrography Dataset, medium resolution (1:100,000), with NHDPlus Version 2 stream order (The National Map NHD service, layer 4). Kept: order 5 and larger, plus every piece of the Missouri and Mississippi rivers; inside Missouri or within about 30 miles of the state line; side channels (NHDPlus minor flow paths) and pipelines left out. Pieces of one river (same name, same NHDPlus level path) with the same order are joined end to end, so a label can follow the river; a new line starts where the order steps up. Simplified to about 100 m, coordinates 4 decimals (about 10 m); under 4 MB (about 690 lines, 0.45 MB in December 2026). Refresh 180 days. |
| `missouri_outline.geojson` | One feature: the Missouri state boundary (Polygon or MultiPolygon), property `name` ("Missouri"). Census TIGERweb States layer, simplified to about 100 m. Refresh 365 days. |
| `in_missouri` on `streamgages.geojson`, `obs_wells.geojson`, `lakes.geojson` | true when the site (or lake dam location) is inside the Missouri state line: inside `missouri_outline.geojson` or a county in `missouri_counties.geojson` (the two are simplified differently, so a point inside either counts). This outline test is the rule even where USGS records a state; in December 2026 the two disagreed only for two Kansas gages within about 50 m of the line (USGS-06893390, USGS-06916600), which read true. Every statewide headline ("Missouri water today") counts only records with `in_missouri` true; maps may still show the others. December 2026: 231 of 493 gages, 283 of 427 wells, 13 of 15 lakes (Bull Shoals and Norfork dams are in Arkansas). |
| `county` on `streamgages.geojson`, `obs_wells.geojson` | Every county name carries its state: "Jackson County, MO", "Johnson County, KS" (before 2026-12-22 Missouri counties had no state). It is the county USGS records, except for a Missouri gage that stands over 0.1 mile outside it: that gage has the county it is in, by `missouri_counties_detailed.geojson` (three River Des Peres gages in the City of St. Louis). Lakes keep the plain county name from `missouri_counties.geojson`, null outside Missouri. |
| `drought_by_county.json` per county: `dm_class` / `dm_label` | Changed rule: the category covering the most area among None, D0, D1, D2, D3, D4 (ties go to the worse category). A county that is mostly None reads None (St. Louis County, 99.99% None and 0.01% D0 on the Dec 15, 2026 map, was D0 under the old rule and is now None). |
| `drought_by_county.json` per county: `dsci`, `dsci_4wk_ago`, `dsci_change_4wk` | Drought Severity and Coverage Index: the sum of the cumulative percent of area in D0 or worse, D1 or worse, D2 or worse, D3 or worse and D4 (0 to 500; higher is worse), a whole number, the same value the Drought Monitor publishes for each county. `dsci_4wk_ago` is the index on the map 4 weeks earlier, `dsci_change_4wk` = `dsci` minus `dsci_4wk_ago`; both null if the earlier map is not available. The 4-week change uses this index, so a county that moves from D3 to D4 shows as worse even when its D1 to D4 share stays at 100%. `trend_4wk` ("Worse", "Better", "No change") uses a change of more than 5 index points. The headline now names the index and its 4-week change. |
| `lake_groups.json` | The statewide group's `group_name` reads "Lakes in and near Missouri" (all 15 lakes, two of them owned by power companies: Lake of the Ozarks and Lake Taneycomo, listed but not counted; "Corps lakes in and near Missouri" before version 1.2); an added group `missouri_only` ("Lakes in Missouri", `group_type` "Statewide", second in the list) counts only lakes with `in_missouri` true. |

## Upper Missouri River reservoirs: one added group (version 1.2)

`lake_groups.json` ends with one more group, `group_id` `upper_missouri`
(`group_type` "Upper Missouri River", `group_name` "Upper Missouri River
reservoirs"): the six Corps reservoirs on the Missouri River upstream of
Missouri, Fort Peck to Gavins Point. They are not in `lakes.geojson`, have no
history file and are in no other group. The group has every field of the other
groups, with these differences, and three fields of its own:

| Field | Content |
|---|---|
| `storage_af` | All the water behind the dams on `as_of`, acre-feet, the reservoirs that reported added up. The other groups count only the conservation pool. |
| `capacity_af` | 56,128,227: the six reservoirs' storage at the base of the annual flood control and multiple use zone, the Corps' 56.1 million acre-feet (docs/DATA_SOURCES.md). A planning level, not the most the lakes can hold. |
| `pct_full`, `lb_1wk` ... `lb_1yr` | `storage_af` as a percent of `capacity_af`, 1 decimal; can pass 100. A look-back uses the nearest day within 3 days on which all six reported. |
| `lakes_counted` | How many of the six reported. Below 6, `pct_full`, `capacity_af` and `storage_1yr_af` are null, so a part of the system is never compared with the whole. The look-backs stay when all six reported on those days; a page showing them says so. |
| `members` | The Corps' codes, upstream to downstream: `FTPK`, `GARR`, `OAHE`, `BEND`, `FTRA`, `GAPT`. They are not `lake_id`s in `lakes.geojson`, so pages must not link them to the Lakes tab. |
| `as_of` | One day for all six: of the newest day with a reading and the 3 days before it, the one most reservoirs reported. Usually the day before `metadata.data_date`, because the Corps posts after the daily run (docs/DATA_SOURCES.md). Pages date this group, and count its look-backs, from `as_of`, and never call it "today" when the two differ. |
| `storage_1yr_af`, `date_1yr` | The six added up a year earlier, and that day. |
| `reservoirs` | List of {`lake_id`, `lake_name`, `dam_name`, `place` (state), `base_af` (its part of 56,128,227), `storage_af`, `storage_1yr_af`, `elev_ft`, `elev_1yr_ft`, `outflow_cfs`, `outflow_1yr_cfs`, `data_status` ("Current", "Stale" when `as_of` is more than 2 days before the run, or "not available"); pages show the word "Stale"}. Storage and level are the first reading of the day (midnight Central time); `outflow_cfs` is the average release over the 24 hours that ended then. |

Any reading that is missing is null. If one of the six, or all of them, do not
answer, the group keeps its last complete total for up to 10 days, with that
total's `as_of` and `kept` true, like the other groups. With no such total it is
saved with the reservoirs that answered (`lakes_counted`, 0 if none), and the
other groups are saved as usual.

## Site survey: additional files (2026-12-22)

These five files feed the site survey. Each also has the `metadata` block
described at the top, so the manifest and the "last refreshed" dates work
as for every other file. Missing values are `null` ("not available"),
never 0.

| File | Kind | Content | Refresh |
|---|---|---|---|
| `missouri_line.geojson` | line | One feature: the Missouri state boundary as a `MultiLineString` (each ring of the state outline becomes one closed line; Missouri has one). Properties: `source` (publisher, layer name and address), `vintage` (Census boundary date, e.g. "January 1, 2026"), `retrieved` (UTC, same as `metadata.retrieved_utc`), `offset_degrees` (simplification: no point of the original line is farther than this from the saved one; 0.0001 is about 10 m). Top level also has `offset_degrees` and `vintage`; `metadata.data_date` is the vintage date. Census TIGERweb States layer, coordinates 6 decimals; under 1.5 MB (if 0.0001 would exceed that, the next coarser step of 0.0002, 0.0005 or 0.001 is used and recorded). December 2026: about 4,000 points, 0.09 MB. For measuring distance to the state line; the map keeps `missouri_outline.geojson`. | 365 days |
| `missouri_counties_detailed.geojson` | polygons | 115 features (114 counties and the City of St. Louis), Polygon or MultiPolygon, properties `name` and `geoid` exactly as in `missouri_counties.geojson`. Top level: `offset_degrees` (0.0001 in December 2026, about 10 m) and `vintage`. Under 4 MB (December 2026: about 27,500 points, 0.64 MB). For deciding which county a point is in and its distance to the nearest county line; the map keeps `missouri_counties.geojson`. Counties are simplified one by one, so a point within about 10 m of a county line may fall in two outlines or none. | 30 days |
| `gage_statistics.json` | table | `retrieved` (UTC), `source`, `url`, `urls` (`daily_values`, `day_of_year_statistics`, `monthly_minimums`, `reservoir_system_master_manual`), `method` (plain text), `gages`: {USGS site number without prefix, e.g. "06893000": {`id` ("USGS-06893000", the `id` in `streamgages.geojson`), `name`, `in_missouri`, `monthly`: {"1" ... "12": {`p10`, `p25`, `p50`, `p75`, `p90` (cfs, 3 significant figures), `years`}}, `median_cfs`, `record_low_cfs`, `record_low_month` (YYYY-MM, most recent month at the record low), `record_low_date` (YYYY-MM-DD when the published statistics can tell the day, else null), `record_low_repeated` (true if the record low occurred on more than one day), `begin_year`, `end_year`, `days` (the number of approved daily mean flows behind the percentiles and the median), `statistics_date` (YYYY-MM-DD the gage's record was downloaded; about a third of the gages are redone in each run), `regulated` (only Missouri River main-stem gages whose record began by 1967: {`period` ("1967-10-01 to 2026-08-16", the first and last approved day used), `begin_year`, `end_year`, `monthly` (as above), `median_cfs`, `record_low_cfs`, `record_low_date` (the most recent day at that low), `record_low_repeated`, `note` (the Corps of Engineers' Master Manual statement that the reservoir system "was originally filled and became fully operational in 1967", with its section and page), `source_url` (the Master Manual)}, computed from USGS approved daily mean flows since October 1, 1967)}}. Gages: those in `streamgages.geojson` in Missouri or within 30 miles of the state line, with at least 10 years of approved record on at least 25 days of every month; others are left out. Monthly percentiles are those of all the approved daily mean flows in the month, all years together, and `median_cfs` is the middle one of all approved daily mean flows (see `method`). | 30 days |
| `gage_low_flow.json` | table | `method` (plain text), `regulated_rivers`: {river: {`dams`, `begins` (YYYY-MM-DD, first day of record allowed), `note`, `source_url`}}, `gages`: {USGS site number without prefix: {`id`, `name`, `in_missouri`, `drainage_sqmi` (or null), `q7_10_cfs` (7-day, 10-year low flow computed from the gage's daily flows; a real 0 means the stream stops for a week or more in at least 1 year in 10), `p5_cfs`, `p10_cfs` (the daily mean flow 5% and 10% of days were below), `begin`, `end` (first and last day of the period used, April 1 and March 31), `years` (complete climatic years used), `zero_flow_years`, `short_record` (true under 20 years), `regulated_by` (a key of `regulated_rivers`, or null when the whole record is used), `usgs` (list, may be empty, of values USGS published: {`q7_10_cfs`, `kind` ("gage record", "regression estimate", or null when USGS does not say), `period` (or null), `publication`}), `computed` (YYYY-MM-DD)}}. Flows in cfs, 3 significant figures. Gages with under 10 complete years are left out. A gage USGS did not answer for, or sent no flows for, keeps its last entry. The `q7_10_cfs` in `streamgages.geojson` is a different number: what USGS GageStats serves, which for Missouri gages is a regression estimate. The Streamflow tab and the Site survey both use the value in this file; Streamflow shows the GageStats one, named as such, only at a gage that is not in it. | 30 days |
| `drought_declarations.json` | table | `as_of` (date a person last verified the list), `note` (plain text, quotes § 640.406.12 exactly), `checked` (UTC time this run checked it), `declarations`: list of {`id` ("EO 25-29"), `title` (the Secretary of State's description of the order), `signed`, `expires` (end date written in the order, or null), `status` ("in force", "expired", "rescinded" or "not verified"), `area` ("statewide" or list of Census county names as in `missouri_counties.geojson`), `area_geoids` (their 5-digit codes, same order), `area_note`, `later_counties_from` (1 if the order also covers any county that later enters moderate drought (D1) or worse, 2 if severe (D2) or worse, null if `area_note` says no such thing; the daily check compares the two), `states_emergency_under_44_100` (true only if the order's own text declares a state of emergency and cites section 44.100; false if it does neither; null with status "not verified"), `extends` (id or null), `extended_by` (list of ids), `summary` (one neutral sentence), `url` (the order on sos.mo.gov), `verified` (date a person read the order's text)}. Dates YYYY-MM-DD. Hand-kept in `pipeline/reference/drought_declarations.json`; published only if every check passes. An order marked in force there whose end date has passed is published as "expired", also when that date is after `as_of`: to tell whether an order was in force on `as_of`, compare the dates. | 1 day (checked) |
| `navigation_targets.json` | table | `as_of`, `note`, `checked`, `service_levels_cfs` {`full_service`: 35000, `minimum_service`: 29000}, `targets`: list, upstream to downstream, of {`location` ("Sioux City, Iowa", "Omaha, Nebraska", "Nebraska City, Nebraska", "Kansas City, Missouri"), `full_service_cfs`, `minimum_service_cfs`, `season_opening`, `season_closing` (MM-DD for a normal 8-month season; null where the Corps documents do not give one)}, `season_at_mouth` {`opening`, `closing`}, `citations`: list of {`title`, `publisher`, `revision`, `where` (section, table, page), `supports`, `url`, `checked`}, `not_verified` (list of plain-text notes on values left out). Hand-kept in `pipeline/reference/navigation_targets.json`; published only if every check passes. | 30 days (checked) |

## Live low flow: what `liveStreamStatsLowFlow` returns (`site/js/data.js`)

Called as `liveStreamStatsLowFlow(lat, lon, trace)`, with `trace` from
`liveRiverTrace`. It never throws.

A trace that failed has `error`, a sentence to print. It also has `no_stream`
(true) only when the stream network service itself says no stream drains the
point; the low flow is then "not_applicable". With any other `error` the service
did not answer, and the low flow is "no_answer".

"ok" does not mean the estimate fits the river. Below a large dam it is not the
low flow: `docs/METHODS.md`, section 4a, "Between a gage and the site".

| Field | When | Meaning |
|---|---|---|
| `status` | always | "ok"; "not_applicable" (USGS says not to use StreamStats here, or no sound match); "no_answer" (StreamStats or the river trace failed, was busy or took over 2 minutes) |
| `time` | always | when it was asked (UTC) |
| `site_drainage_sqmi` | always (null if unknown) | square miles draining to the site: the basin StreamStats drew once one fits the stream, else the estimate `liveSiteDrainageArea` gives |
| `reach_drainage_sqmi` | always (null if unknown) | square miles draining to the lower end of the site's reach, from the national stream network. A reach can gain a lot of land on the way, so this can be far more than the site's |
| `reason` | not ok | a sentence to print |
| `detail` | "no_answer", sometimes | the technical message, for the browser console |
| `q7_10_cfs` | ok | estimated 7-day, 10-year low flow, cfs; under 0.1 reads "less than 0.1 cfs" |
| `drainage_sqmi` | ok | the basin StreamStats measured |
| `outside_range` | ok | true if a basin value is outside the range the equation covers |
| `regions` | ok | list of {`number`, `name`, `standard_error_pct`, `share_pct`, `q7_10_cfs`, `equation`, `disclaimer` (what USGS says when the basin is outside the range, else null), `inputs`: list of {`code`, `name`, `value`, `unit`, `min`, `max`, `in_range`}} |
| `point`, `moved_ft` | ok | the point used, and its distance from the site in feet |

`liveSiteDrainageArea(lat, lon, trace)` answers in about 1 second with
{`top`, `bottom`, `site`}, square miles draining to the upper end of the site's
reach, to its lower end, and (estimated) to the site. All three are null
when the network did not answer; `bottom` can be known when the others are
not. `docs/METHODS.md`, section 4a, says how they are worked out and used.

## Drawdown: the files this project writes

Drawdown and the drawdown section of the Site survey read these through the
drawdown engine (`site/drawdown/engine/`). They load only when one of the two
needs them, and are never in the offline download or the installed app.
Missing values are `null` ("not available"), never 0. The other files in
`site/drawdown/data/` hold public records as their sources give them.

### `site/drawdown/data/values/county_values.json`

The county aquifer values from the DNR county workbook, reviewed by
Missouri Geological Survey staff. **Made by a program; never edited by
hand:**

    MGS_WORKBOOK=/path/to/the/workbook.xlsx python -m pipeline.drawdown_values.build_values
    node site/drawdown/tools/make_slim_files.mjs

The second line cuts it into `site/drawdown/data/county_values/<county>.json`,
one small file for each county, which is what a screen opens. The engine
tests check that the small files and this one agree.

The workbook is never committed. Running the program again on the same
workbook changes nothing.

| Field | Content |
|---|---|
| `values_version` | "mgs-2026-12-30.2". Changes whenever a value changes. Written into every drawdown result (`result.meta.values_version`, `mgs_method.values_used.values_version`), report and run receipt. |
| `title` | "County aquifer values from the DNR county workbook, reviewed by Missouri Geological Survey staff" |
| `reviewed` | "2026-12-30", the date of the review |
| `made`, `made_by` | The build date and `pipeline/drawdown_values/build_values.py` |
| `source` | `file_name`, `sha256` (of the exact workbook file), `sheets` (the sheets read: Start Here, Aquifer Values, Ozark Model by County, References, Data Sources) |
| `rules` | The rule settings the workbook states: `A3_floor` (5 ft and 50 gpm, only for the Ozark, Cambrian-Ordovician, St. Francois and Wilcox aquifers), `B1_fit_start_min` (15), `D_fallback_T` (984 ft²/day), `G_ratio` (3), `H_T_per_specific_capacity` (267 ft²/day per gpm/ft), `F_plausible` ([0.00001, 0.3]), `F_karst` (low 0.0002, high at most 0.02), `large_withdrawal` (`null`: undefined, so no size alone calls for a site test). The build stops if the workbook no longer states them. |
| `rows` | 360 rows, one per county and aquifer slot (below) |
| `reproduction` | The whole file's comparison with the workbook: `rows` (360), `matched`, `differ` (each differing row with what differs and why), `untraced` (each row with a number that cannot be checked, and why), `tolerance` (0.006), `rows_by_part` (agree, differ and untraced for T, S and rating), `values_checked`, `sheet_counts` |

Each row:

| Field | Content |
|---|---|
| `key` | "County\|Slot", such as "Vernon\|Bedrock" |
| `county`, `slot`, `aquifer`, `method` | The county, the aquifer slot (Alluvial, Bedrock, Upland drift, Buried valley, Springfield Plateau, St. Francois, Shallow Mississippian, Tributary, McNairy, Wilcox), the aquifer in words, and the workbook's method code |
| `T` | `{ low, central, high }`, transmissivity, ft²/day |
| `S` | `{ low, central, high }`, storage coefficient (no unit) |
| `leakance` | `{ low, central, high }` in 1/day, or `null` where the workbook gives none |
| `rating`, `rating_words` | The evidence rating, 1 (an aquifer test in the county) to 5 (a regional or borrowed value), and its words |
| `disagreement` | `true` where the workbook's basis says DISAGREEMENT (local tests and the USGS model or map more than 3 times apart: run both) |
| `model` | The USGS Ozark Plateaus model v1.1 values for the county: `layer`, `T` (`p10`, `median`, `p90`), `S_median`, `leakance`; all `null` where the model does not cover the aquifer |
| `basis` | The workbook's "Where the values come from" text, after privacy cleaning |
| `sources` | `[{ id, name }]`, each source by its report name |
| `provenance` | The workbook cell of every number and text field, such as `"T.central": "Aquifer Values!G5"` |
| `reproduced` | `T`, `S`, `rating` (`true` same within the tolerance, `false` different, `null` cannot be checked), `note`, `route`, `how` (each number "from records", "as stated" or "untraced") and `ours` (the rules' own numbers; never used in place of the workbook's) |

Only county-level values, ratings, sources by report name and cell
references are written: never a per-well test row, a well owner's name, an
address, an internal file name or a staff name. `privacy.scan_values_file`
in `pipeline/drawdown_values/privacy.py` checks every key and string before
the file is replaced, and the `privacy` check runs it again.
`reproduction.json` and `reproduction.md` beside the file hold the same
comparison (the markdown lists every differing row with its reason).
`site/drawdown/data/values/README.md` has more.

### `site/drawdown/data/drought/levels.json`

Made by `site/drawdown/tools/make_drought_levels.mjs`; read by
`engine/drought.js`. Depths are feet from the ground down to the water (a
bigger number is lower water).

| Field | Content |
|---|---|
| `made`, `made_by`, `about` | Build date, the tool, a sentence |
| `drought` | The rule: `percentile` (90), `years` (15), `least_months` (60), `near_mi` (30), the `source` (USGS Water Data for the Nation, daily depth to water, parameter 72019) and `link`, `newest_reading`, `wells_read`, `wells_used`, `left_out` |
| `pump_rule` | The pump-depth estimate: `source` (the Missouri DNR public drinking water wells map), `read_on`, `records_read`, `records_used`, `left_out` by reason, `measure`, `bins` (by water column: `from_ft`, `to_ft`, `wells`, `share`, `share_p25`, `share_p75`) and `checked` (how well this rule and a casing rule did) |
| `wells` | One per observation well: `id`, `name`, `state`, `county`, `lat`, `lon`, `group` (aquifer group), `north` (north of the Missouri River), `percentile`, `drought_ft`, `median_ft`, `shift_ft` (drought minus median), `months`, `from`, `to`, `trend_ft_a_year` |

In each result, `mgs_method.drought.wells` gives, for each neighbor well:
`drought_level_ft`, `level_source`, `pump_depth_ft` with
`pump_depth_estimated: true`, `water_above_pump_ft`, `high_case_drop_ft`
and `affected`.

### `site/drawdown/data/pumping/`

Made by `site/drawdown/tools/make_pumping.py`; read by
`engine/nearby-pumping.js`. `index.json` holds the sources with links, the
rules, counts, the squares that hold wells, and every system or plant left
out with the reason. Each `<row>_<col>.json` (the same quarter-degree
squares as `data/wells`) is a list of wells: `id`, `label`, `lat`, `lon`,
`gpm` (average gallons per minute, or `null` with the reason in `why`),
`period`, `source`, `system` (public water system ID), `wells_sharing`,
`aquifer`, `unit`, `depth_ft`, `casing_ft`, `placed`, and `shares` for a
well listed under two systems. A rate is water actually pumped on an
average day, as reported to a public agency; tested yield, pump capacity
and supply capacity are never used as rates. A well with no usable rate is
listed with `gpm` null, never counted as pumping zero. Details in
`site/drawdown/data/pumping/README.md`.
