# Survey contract: what goes into the Site survey engine and what comes out

The Site survey's engine is the Python in `analysis/`. The web page runs it
in the browser (Pyodide); the tests run the same files with ordinary
Python. This page lists every input, every output field and what each
means, in plain words. How each number is computed is in
`docs/METHODS.md`; the data files themselves are in `docs/DATA_CONTRACT.md`.

Rules that hold everywhere:

- A value that is not available is `null` (shown as "not available"),
  never 0. A count of zero is a real zero (records were searched and none
  were found).
- Distances are miles, flows cubic feet per second (cfs), amounts gallons
  per day (gal/day), drawdown feet, dates YYYY-MM-DD.
- The survey describes; it never decides. No field rates the scenario or
  says whether a part of § 640.406 RSMo applies.

## 1. Calls

| Call (in `analysis/`) | What it does |
|---|---|
| `query.files_needed(lat, lon, radius_mi, grid_indexes, scenario=None)` | The data files to download: the required statewide files and grid squares (well records out to 10 miles, other grid layers to the radius), then the optional files. Pass the scenario as the 5th argument so the rivers file is added when the drawdown screening is on. Missing optional files are fine. |
| `query.trace_request_km(trace_mi)` | Unchanged: how far to ask the river trace service to go. |
| `query.history_files_needed(data, live)` | After the river trace: the daily flow history files (`history/gages/<id>.json`) of the active gages on the trace. Download what you can and add them to `data` before `run_query`; each is optional. |
| `query.run_query(request, data, live)` | Runs the survey; JSON in, JSON out (or Python objects). Entry point unchanged. |
| `review.build_package(scenario, result, app_version)` | The saved review package (section 5). `scenario` is the request exactly as entered. |
| `review.read_package(text_or_object)` | Checks a file is a saved survey: returns `(package, None)` or `(None, plain message)`. |
| `review.diff(old_package, new_result)` | What changed between a saved survey and a new run of its scenario (section 5). |

The page must load these Python files (`site/js/engine.js`,
`PYTHON_FILES`): `__init__.py`, `grid.py`, `geo.py`, `trace.py`,
`query.py`, `report.py`, `scenario.py`, `border.py`, `flow.py`, `wells.py`,
`declarations.py`, `drawdown.py`, `evidence.py`, `review.py`.

## 2. The request (the scenario as described)

Everything except `lat` and `lon` is optional. Old requests (only `lat`,
`lon`, `gpd`, `radius_mi`, `trace_mi`) run exactly as before.

| Key | Meaning |
|---|---|
| `lat`, `lon` | Withdrawal 1, the main withdrawal point and the center of the survey. Must be inside Missouri. |
| `gpd` | Amount to compare, gallons per day. |
| `radius_mi` | Search radius, 0.5 to 5 miles (default 2). |
| `trace_mi` | River trace up and down, 5 to 100 miles (default 30). |
| `withdrawals` | Up to 4 more withdrawal points, a list of `{"lat", "lon"}` (or `[lat, lon]`). Checked for the state line and county only. Each must be inside Missouri. |
| `end_use` | The end-use point `{"lat", "lon"}`; may be outside Missouri. |
| `end_use_description` | Short text, as described (up to 300 characters). |
| `peak_gpm` | Peak rate, gallons per minute. |
| `months` | Months of use, numbers 1 to 12. Blank means all months. |
| `source_type` | `"surface"`, `"groundwater"`, `"both"` or `"not stated"` (as described). |
| `transport` | `"pipeline"`, `"other"` or `"not stated"` (as described). |
| `drawdown` | `true`/`false`, or `{"enabled", "days" (1 to 36,500, or "long term"), "transmissivity_gpd_ft": [low, high], "storativity": [low, high], "river_distance_ft": [low, high], "radius_mi" (0.1 to 10)}`. Off unless enabled. Values left out use the assumed values. |

Gentle checks: a problem that stops the survey comes back as
`{"ok": false, "problems": ["plain sentence", ...]}` (for example "Withdrawal
2 must be inside Missouri.", "Up to 4 more withdrawal points can be added;
5 were entered.", "End use: enter a latitude and a longitude, or leave both
blank."). Anything that can be set aside (a month of 13, an unknown
transport answer, a pumping time out of range) is left out with a sentence
in `scenario.notes`.

## 3. The result

Unchanged keys: `ok`, `request` (`lat`, `lon`, `radius_mi`, `trace_mi`,
`gpd`, `cfs`), `title`, `headline`, `sections`, `map`, `placeholders`. The
headline now starts with the border sentences ("Withdrawal 1: 6.7 miles
from the Missouri state line, in Clay County.", a county-line flag when
within 0.25 mile, the end use's side and distance) and says "Amount to
compare" instead of "Request".

New keys:

| Key | Meaning |
|---|---|
| `engine_version` | The engine's version text (also in saved packages). |
| `scenario` | The scenario, tidied (below). |
| `border` | Every point's border and county facts (below). |
| `graphics` | The data the graphics draw from (section 4). |
| `evidence_intro` | The statute's lead-in to the seven .4 cards, for the page to show above the `.4(1)` card (context, not a card, so no status): `{cite: ".4", label: "§ 640.406.4", quote (exact text: "The director shall review each water exportation permit application and all supporting materials to ensure all the following conditions have been met prior to accepting a water exportation permit application for public comment and review by the commission:"), before: ".4(1)", covers: [".4(1)", ..., ".4(7)"], source (the Revisor's page)}`. |
| `data_dates` | `{file name: date}` for every data file read: the date the data describe, else the day retrieved. Grid layers appear once as `"water_wells/"` and so on. Used by the saved package. |

### `scenario`

| Field | Meaning |
|---|---|
| `points` | List of `{label, role, lat, lon, main}`: "Withdrawal 1" (role `withdrawal`, `main` true), "Withdrawal 2" to "Withdrawal 5", then "End use" (role `end_use`) if entered. |
| `end_use_description` | As described, or `null`. |
| `amount_gpd`, `amount_cfs` | The amount to compare, in gal/day and cfs. |
| `peak_gpm`, `peak_cfs`, `peak_gpd` | The peak rate three ways, or `null`. |
| `months`, `months_text` | The months of use (1 to 12) and in words ("All months", "Jul to Sep", "Jan, Mar"). |
| `source_type`, `source_type_text` | As described, and in words. |
| `transport`, `transport_text` | As described, and in words. |
| `drawdown` | `{enabled, days, transmissivity_gpd_ft, storativity, river_distance_ft, radius_mi}` as entered (`null` = use the assumed value). |
| `notes` | Sentences about anything left out. |

### `border`

| Field | Meaning |
|---|---|
| `points` | One per scenario point, in order: the point's fields plus `miles_to_line` (always 0 or more), `line_point` ([lon, lat] of the nearest spot on the line), `inside_missouri`, `near_threshold` (within 1 mile of 30 miles), `county`, `geoid`, `county_line_miles`, `near_county_line` (within 0.25 mile), `nearest_other_county`, `nearest_other_miles`, `line_is_state_line` (the nearest county line is the state line), `file`, `approximate`. County fields are `null` outside Missouri. |
| `outside` | Labels of withdrawal points outside Missouri (the survey stops if any but Withdrawal 1; Withdrawal 1 outside stops it at the location step as before). |
| `line_file`, `line_approximate`, `line_source`, `line_as_of` | The state line used, and whether it is the simplified outline. |
| `county_file`, `county_approximate` | The county file used, and whether it is the simplified one. |
| `main_to_end_use_miles` | Straight-line miles from Withdrawal 1 to the end use, or `null`. |

### `sections` (in this order)

Each section is `{id, title, summary: [sentences], tables: [{id, caption,
columns: [{key, label}], rows, empty}], notes, sources}` as before. New
sections are marked *new*.

| Section id | Title | Tables (id: what each row is) |
|---|---|---|
| `scenario` *new* | Scenario and border | `scenario`: each scenario input (item, value). `border_points`: each point (label, lat, lon, inside, miles_to_line, near_threshold, county, county_line_miles, nearest_other, near_county_line). Notes quote § 640.406.2(1) and .3 (and .7 when there are several withdrawal points). |
| `location` | Site location | unchanged |
| `surface` | Surface water | unchanged (column labels now "Amount as % of ...") |
| `river` *new* | River profile | `profile`: each record on the traced river (river_mi signed, kind, label, detail). |
| `flow` *new* | Flow context | `flow_context`: each nearest gage (today's flow and date, amount as % of it, lowest 10th percentile of the chosen months and its month, amount as % of it). `flow_record`: for each gage, one row per fact and period (gage, item, cfs, date, amount as % of it): "Lowest daily flow, whole record (1928-2026)", on the Missouri River main stem also "Lowest daily flow since the reservoir system filled (Oct 1967-2026)", then the median daily flow for each period. `flow_months`: percentiles by gage, period ("Whole record (1928-2026)" or "Since the reservoir system filled (Oct 1967-2026)") and chosen month. `nav_targets` (Missouri River only): each target with season and amount as % of it. Notes: percentiles are medians of daily percentiles (approximate); today's flow is provisional; long records include years before upstream dams changed flows; on the main stem, the Master Manual's statement about 1967. |
| `groundwater` | Groundwater | unchanged |
| `wells` *new* | Wells by distance | `wells_bands`: each band (counts by type, total, in mapped alluvium). `wells_nearest`: nearest record of each type. `wells_public`: public supply well records in the county (count only). |
| `drawdown` *new, only when on* | Drawdown screening | `drawdown_inputs`: every input with its value and basis. `drawdown_wells`: each well record in the radius (label, miles, estimated drop range or "across the river: no estimate", water above the bottom, depth, water level, year, note: "A river channel lies between the site and this well; the estimate does not account for it; staff check (channel name)." when the straight line from the site crosses another channel in the rivers file, else blank). `drawdown_rings`: each ring (feet, farthest reach, stopped at the river or valley wall). The first summary line is the label "Screening estimate with assumed aquifer values; not a finding." |
| `drought` | Drought | unchanged |
| `declarations` *new* | Drought declarations | `declarations`: orders in force for the county or the state (order, title, signed, ends, area, and "Order's text declares a state of emergency citing section 44.100": Yes, No or "Not verified in the record"). `declarations_recent`: up to 5 most recent orders naming the county, any status. Notes quote § 640.406.12. |
| `uses` | Existing water uses | unchanged |
| `evidence` *new* | Evidence by § 640.406 item | `evidence`: each card (item, about, status, facts, statute text). The notes start with the § 640.406.4 lead-in, quoted. |
| `search` | Everything found | unchanged |

## 4. `graphics`

Follows the graphics contract (`border`, `profile`, `flow`, `wells_bands`,
`drawdown`, `evidence`). Every block has `note`, `source` and `as_of`. The
fields below are exactly what the engine writes, including additions.

**`graphics.border`**: `band_miles` (30), `points` (label, role, lat, lon,
miles_to_line, inside_missouri, near_threshold, county, county_line_miles,
near_county_line, nearest_other_county, line_is_state_line, line_point), `main_to_end_use_miles`, `line_approximate`,
`note` ("Approximate, simplified line: ..." when the outline was used,
else `null`), `source`, `as_of`. The ruler's signed position is
`-miles_to_line` inside Missouri and `+miles_to_line` outside.

**`graphics.profile`**: `upstream_mi`, `downstream_mi`, `river_name`,
`items` (river_mi signed, kind `site`/`gage`/`dam`/`power_plant`/`lake`,
label, detail), `today_cfs` and `today_gage` (the nearest gage),
`amount_cfs`, `note` (the reason when the trace did not run), `source`,
`as_of`. Confluences are not in the data, so no `confluence` items appear.

**`graphics.flow`**: `gage_label`, `gage_id` (nearest gage on the trace),
`months` (chosen, 1 to 12), `series` (`[{date, cfs}]`, up to 400 days, `[]`
when the history file was not downloaded), `monthly` (`{"1": {p10, p25,
p50, p75, p90, years}, ...}` for every month with data, all 12 when
published, so the chart can shade the whole year; `{}` when not
available), `record_low_cfs`, `record_low_date`, `median_cfs`, `period`
("1928 to 2025"), `targets` (`[{label, cfs}]`, Missouri River gages only),
`today_cfs`, `today_date`, `amount_cfs`, `amount_pct_today`,
`low_p10_cfs`, `low_p10_month` (1 to 12), `amount_pct_low_p10`, `note`,
`source`, `as_of`. Added for the two periods: `record_low_label` (the
exact row label, "Lowest daily flow, whole record (1928-2026)");
`regulated_monthly` (the same shape as `monthly`, for approved daily flows
since October 1, 1967; `{}` except on Missouri River main-stem gages whose
record began by 1967), `regulated_record_low_cfs`,
`regulated_record_low_date`, `regulated_period` ("1967-10-01 to
2026-08-16"), `regulated_median_cfs`, `regulated_record_low_label`
("Lowest daily flow since the reservoir system filled (Oct 1967-2026)"),
`regulated_low_p10_cfs`, `regulated_low_p10_month`,
`amount_pct_regulated_low_p10` (all `null` when there is no such block).
When `regulated_record_low_cfs` is present, show both record lows with
their labels, and the chosen months' percentiles for both periods.

**`graphics.wells_bands`**: `bands` (`[{from_mi, to_mi, counts: {domestic,
high_yield, multi_family, other}, in_alluvium: {same keys}, total}]` for
0 to 1, 1 to 2, 2 to 5 and 5 to 10 miles), `types` (`[{key, label}]` for
the types present, in drawing order), `nearest` (nearest record of each
type: type, type_as_filed, dist_mi, depth_ft, water_level_ft, yield_gpm,
year, in_alluvium), `public_supply_by_county` (`{county, count}`), `note`,
`source`, `as_of`. The public records' types are Domestic, High Yield and
Multi-Family; they have no irrigation or industrial type, so draw the bars
from `types`.

**`graphics.drawdown`**: when off, `{enabled: false, label, note}`. When on
but not computable, `{enabled: true, label, note (the reason), rings: [],
wells: [], section: null, ...}`. When computed:

| Field | Meaning |
|---|---|
| `enabled`, `label` | `true`; "Screening estimate with assumed aquifer values; not a finding". |
| `assumptions` | `transmissivity_gpd_ft` [low, high], `transmissivity_ft2_day` [low, high], `storativity` [low, high], `days` (number or "long term"), `rate_gpd`, `aquifer`, `river_boundary`, `river_distance_ft` [low, high] or `null`, `basis` ({transmissivity, storativity, river_distance}: "assumed", "entered" or "measured and assumed"), `ring_case`, `method`. |
| `frame` | `{width_mi, height_mi, center: [0, 0]}`: the drawing area, site at the center (0, 0), x east, y north, miles. Holds every ring and well. |
| `river_name`, `river_width_mi` | The river's name for the labels (or `null`); its width is not in public data, so `null` (the drawing uses its own default). |
| `river_line` | The longest piece of the river's center line inside the frame, `[[x, y], ...]`, or `null`. `river_lines` has every piece. |
| `valley_wall` | The mapped alluvium holding the site, clipped to the frame, as one closed ring `[[x, y], ...]` (edges along the frame are the frame, not the wall); `valley_wall_lines` has only the true wall lines inside the frame, for stroking. `null` when the site is not in alluvium. |
| `rings` | `[{feet, polygon}]` for 4, 2, 1 and 0.5 ft (high end), each polygon 120 points, closed by joining the last to the first; cut at the river and stopped at the valley wall. |
| `wells` | Every well record in the radius: `label` ("High-yield well, 0.5 mi W"), `type` (`domestic`, `high_yield`, `multi_family` or `other`, for the symbol), `x`, `y`, `distance_mi`, `low_ft`, `high_ft` (`null` when `across_river` is true), `water_column_ft`, `depth_ft`, `water_level_ft`, `across_river`, `channels_between` (names of other river channels in the rivers file, such as "Old Channel Missouri River", that the straight line from the site crosses; `[]` when none), `note` ("A river channel lies between the site and this well; the estimate does not account for it; staff check", or `null`). The estimate is kept; show the note on the well's row. |
| `section` | The nearest well with an estimate: `nearest_label`, `distance_mi`, `low_ft`, `high_ft`, `water_column_ft`, `depth_ft`, `water_level_ft`, `year`, `channels_between`, `note` (as for `wells`), `river_distance_mi`, `aquifer_thickness_ft` (`null`: not in public data), `profile_high` (`{toward_well: [[miles, feet], ...], toward_river: [[miles, feet], ...]}`, the high-end drop along each line, for drawing the cone). |

**`graphics.evidence`**: a list of cards in statute order (`.2(1)`, `.3`,
`.4(1)` to `.4(7)`, `.12`): `cite`, `quote` (exact statute text),
`heading`, `facts` (`[{text, section_id}]`, each `section_id` a section
in `sections`), `status` (`"public facts"`, `"not in public data"` or
`"staff determination"`, fixed by the item), `status_text` (the status in
words: "Public facts in this report", "Not in public data: applicant or
staff", "Staff determination"). Headings include ".4(1) Water
availability: volumes and withdrawal rates" and ".4(6) Conflict between
out-of-state and in-state use". Show `evidence_intro` (section 3) above
the `.4(1)` card.

## 5. Saved review package

```
{ "kind": "mo-water-data-hub-survey", "version": 1,
  "saved": "2026-12-22T20:37:09Z", "app_version": "...", "engine_version": "2.0.0 (2026-12-22)",
  "scenario": { ...the request exactly as entered... },
  "data_dates": { "streamgages.geojson": "2026-12-21", "water_wells/": "2026-12-21", ... },
  "summary": { "amount_cfs": 1.547, "withdrawal_1.miles_to_state_line": 6.74,
               "withdrawal_1.county": "Clay County", "flow.today_cfs": 34600, ... } }
```

Summary fact ids: `amount_cfs`; for each point `<label>.miles_to_state_line`,
`<label>.inside_missouri`, `<label>.near_30_miles`, and for withdrawal
points `<label>.county`, `<label>.miles_to_county_line` (label in lower
case with underscores, such as `withdrawal_1`, `end_use`); `flow.gage`,
`flow.today_cfs`, `flow.today_date`; `river.name`, `river.records_on_trace`;
`wells.0_to_1_mi` ... `wells.5_to_10_mi`, `wells.public_supply_in_county`;
`drawdown.nearest_low_ft`, `drawdown.nearest_high_ft` (when on);
`declarations.facts`; `drought.site`.

`diff(old_package, new_result)` returns rows `{item, before, after,
changed}`: first `engine version`, then `data date: <file>` for every file
in either, then every summary fact. An item on one side only reads "not
available" on the other.

## 6. Optional data files the engine reads

Each is optional; when missing, its part reads "not available" and the
survey still runs. The engine accepts these shapes.

| File | Shape read |
|---|---|
| `missouri_line.geojson` | Features with LineString/MultiLineString (closed lines also give the inside/outside test) or Polygon/MultiPolygon geometry; `metadata.source`, `metadata.data_date`. |
| `missouri_counties_detailed.geojson` | Polygon features with `name`, `geoid` (as `missouri_counties.geojson`). |
| `gage_statistics.json` | `gages`: `{site number or id: {id, monthly: {"1".."12": {p10, p25, p50, p75, p90, years}}, median_cfs, record_low_cfs, record_low_date, begin_year, end_year, regulated (optional: {period, begin_year, end_year, monthly, median_cfs, record_low_cfs, record_low_date, note})}}`. |
| `navigation_targets.json` | `targets`: `[{location ("Kansas City, Missouri"), full_service_cfs, minimum_service_cfs, season_opening, season_closing (MM-DD)}]`; or `[{gage_id, label, cfs}]`. |
| `drought_declarations.json` | `declarations`: `[{id, title, signed, expires, status, area (county names), area_geoids, area_note, states_emergency_under_44_100, url}]`; `metadata.data_date` is the date "in force" is judged on. |
| `history/gages/<id>.json` | As the Streamflow tab's history files: `series`: `[[date, cfs], ...]`. |
| `rivers.geojson` | The hub's rivers file (drawdown only). |
