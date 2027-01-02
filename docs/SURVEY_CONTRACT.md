# Survey contract: what goes into the Site survey and what comes out

The Site survey has two engines:

- **The Python in `analysis/`** writes page one, sections 1 to 4 and 6 and
  the appendices. The web page runs it in the browser (Pyodide); the tests
  run the same files with ordinary Python. Parts 1 to 6 below cover it.
- **The drawdown engine shared with the Drawdown tool**
  (`site/drawdown/engine/`, plain JavaScript) writes section 5, Drawdown,
  its appendix and page one's fifth row. Part 7 below covers how the page
  calls it, `scenario.drawdown`, and the handoff to the Drawdown tool and
  back. The Python drawdown screening (`analysis/drawdown.py`) is no longer
  requested or drawn by the survey; its code and tests stay (DEC-86).

Part 8 covers the review packet and run receipt (`HubSurveyPacket`) and
the page's own `HubSurvey` object.

Section 5 is a draft. Wherever it shows, it carries this sentence word for
word:

> DRAFT. This drawdown tool is still being built and checked. Its results are not to be used for any purpose yet.

### The report, in order

The Site survey tab and the printed report (`report.html`) show the same
content in the same order (`js/render.js`):

| Part | What it holds | Drawn from |
|---|---|---|
| Page one | The question, the what-if notice, the amount in everyday terms, six questions each with a bold answer, its facts and "see section N", then what is missing and who has it. One Letter page on paper. | `front`, `answers`, `missing` |
| 1. Where it is | Map, ruler (when a point is within 40 miles of the line), the place, what was entered | `body.border` |
| 2. River and flow | River profile, flow chart, the river's flow beside the amount | `body.river` |
| 3. Existing uses | Wells by distance, who uses water | `body.uses` |
| 4. Groundwater and wells | The nearest observation well, wells on record | `body.groundwater` |
| 5. Drawdown (draft) | What it assumes, the answer, the ring map, four short lines, "Open in Drawdown" | the drawdown engine (part 7) |
| 6. Drought | The drought map and the governor's orders | `sections`: `drought`, `declarations` |
| Appendix A | The law and the facts, item by item | `graphics.evidence` |
| Appendix B | Every table; B1 to B6 are numbered like the sections, and B6 is everything found | `sections` (`TABLE_PARTS` in `js/render.js`) and the tables the figures carry |
| Appendix C | Flow by month and by day | `graphics.flow` |
| Appendix D | Sources and every file used | `sections` sources, `data_dates` |
| Appendix E | Methods and limits | `js/render.js` |

Each section opens with page one's question and the same bold answer. One
function writes each answer (`analysis/answers.py`; for drawdown `answerOf`
in `js/survey-drawdown.js`), so page one and the section can't disagree. On
screen the appendices are folded; on paper all of them print. Figures are
numbered 1 up through the whole report.

This page lists every input, every output field and what each means, in
plain words. How each survey number is computed is in `docs/METHODS.md`;
the drawdown math is in `docs/METHODS_DRAWDOWN.md`; the data files
themselves are in `docs/DATA_CONTRACT.md`.

Rules that hold everywhere:

- A value that is not available is `null` (shown as "not available"),
  never 0. A count of zero is a real zero (records were searched and none
  were found).
- Distances are miles, flows cubic feet per second (cfs), amounts gallons
  per day (gal/day), drawdown feet, dates YYYY-MM-DD.
- The survey describes; it never decides. No field rates the scenario or
  says whether a part of § 640.406 RSMo applies. A sentence puts the amount
  beside a measurement and stops; it never says whether there is enough.
- Only gages on the site's own river are compared with the amount
  (`analysis/rivers.py`). The river trace follows the water downstream, so
  from a creek it soon runs down a big river whose gages measure that river.
  Gages that measure another river, or that could not be checked, are listed
  in Appendix B2 with the reason.

## 1. Calls

| Call (in `analysis/`) | What it does |
|---|---|
| `query.files_needed(lat, lon, radius_mi, grid_indexes, scenario=None)` | The data files to download: the required statewide files and grid squares (well records out to 10 miles, other grid layers to the radius), then the optional files. Missing optional files are fine. |
| `query.trace_request_km(trace_mi)` | How far to ask the river trace service to go. |
| `query.history_files_needed(data, live)` | After the river trace: the daily flow history files (`history/gages/<id>.json`) of the active gages on the trace, and of the ones beside it that the trace service does not list. Needs `data["streamgages.geojson"]` and `live["nldi"]` only. Download what you can and add them to `data` before `run_query`; each is optional. |
| `query.run_query(request, data, live)` | Runs the survey; JSON in, JSON out (or Python objects). `live` is described below. |
| `review.build_package(scenario, result, app_version)` | The saved review package (part 5). `scenario` is the request exactly as entered. |
| `review.read_package(text_or_object)` | Checks a file is a saved survey: returns `(package, None)` or `(None, plain message)`. |
| `review.diff(old_package, new_result)` | What changed between a saved survey and a new run of its scenario (part 5). |

The page must load these Python files (`site/js/engine.js`,
`PYTHON_FILES`): `__init__.py`, `words.py` (numbers and dates in words),
`grid.py`, `geo.py`, `trace.py`, `rivers.py` (which river, and which gages
measure it), `springs.py` (the big springs, and where each joins its river),
`query.py`, `report.py`, `answers.py` (page one), `body.py`
(sections 1 to 4), `low_flow.py` (the low flow at the site; `needs_estimate(request, data, live)`
tells the page whether to ask StreamStats), `scenario.py`,
`border.py`, `flow.py`, `wells.py`, `declarations.py`, `drawdown.py`,
`evidence.py`, `review.py`. (`drawdown.py` is still loaded because
`report.py` imports it to build the "off" drawdown block; the page never
asks it for a screening.)

### `live`: what the page asks other services when the survey runs

Every part is optional. With no answer the report says less, or says why.

| Key | Meaning |
|---|---|
| `nldi` | The river trace (USGS NLDI): `comid`, `reach_name`, the upstream and downstream lines and sites, or `error`. |
| `same_river` | `{gage id: true or false}` for the 2 nearest gages downstream: is the site's stream reach on the gage's own upstream main stem? A gage whose question got no answer is left out, and is then not used. |
| `site_drainage_sqmi`, `reach_drainage_sqmi`, `reach_top_sqmi` | The land that drains to the site (an estimate), to the lower end of its stream reach and to the upper end, square miles, or `null` (`js/data.js liveSiteDrainageArea`). Only the site's own may scale a low flow. |
| `streamstats` | The StreamStats low flow (`js/data.js liveStreamStatsLowFlow`; fields in docs/DATA_CONTRACT.md). Asked last, with a limit of 2 minutes, only when `low_flow.needs_estimate` says what for: `"low flow"` (no gage can stand for the site) or `"land"` (one can, and only the land that drains to the site is wanted, to scale its value). Left out otherwise. |
| `tributary_gages` | Ids of every gage on the streams above the site. Asked only when the nearest gage upstream measures much less land than the site has. Left out when the service did not answer. |
| `river_joins` | Where the site's water runs into bigger rivers: `{at: [the first traced reach of each bigger river, nearest first], all: true or false}`. `all` is true when every such place is known. Found by asking for the upstream main stem of the trace's lowest reach, then of the reach above each join (`js/survey.js liveRiverJoins`; one question on a big river, two to four on a creek). The engine drops a join with a river that the NOAA model names at the site: the site is then on a side channel of that river, and the gages below it still measure it (`rivers.without_side_channel`). |
| `nwm` | The NOAA model's flow at the site's reach: `flow_cfs` (`null` when the model has none; its service writes -9999 there, and any flow below zero is read as none), `time`, `reach_name`. |
| the Corps lakes | As before (`analysis/report.py` reads them for section 2 and Appendix B2). |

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
| `pumping_days` | Days of pumping typed for drawdown, only to compare with the months of use. |
| `source_type` | `"surface"`, `"groundwater"`, `"both"` or `"not stated"` (as described). |
| `transport` | `"pipeline"`, `"other"` or `"not stated"` (as described). |
| `drawdown` | The Python drawdown screening: `true`/`false`, or `{"enabled", "days" (1 to 36,500, or "long term"), "transmissivity_gpd_ft": [low, high], "storativity": [low, high], "river_distance_ft": [low, high], "radius_mi" (0.1 to 10)}`. Off unless enabled. Values left out use the assumed values. **The page never sends it:** the page keeps the Drawdown section's own settings under the same name (part 7) and takes `drawdown` out of the request before Python sees it (`pythonRequest` in `js/survey.js`). Kept for the Python tests. |

Gentle checks: a problem that stops the survey comes back as
`{"ok": false, "problems": ["plain sentence", ...]}` (for example "Withdrawal
2 must be inside Missouri.", "Up to 4 more withdrawal points can be added;
5 were entered.", "Place of use: enter a latitude and a longitude, or leave
both blank."). Anything that can be set aside (a month of 13, an unknown
transport answer, a pumping time out of range) is left out with a sentence
in `scenario.notes`. So are entries that don't agree with each other: a
peak rate below the daily amount, more days of pumping than the months hold,
two withdrawal points at one place.

## 3. The result

| Key | Meaning |
|---|---|
| `ok` | `true`. |
| `engine_version` | The engine's version text (also in saved packages). |
| `request` | `lat`, `lon`, `radius_mi`, `trace_mi`, `gpd`, `cfs`. |
| `title` | The river and the county. |
| `front` | The top of page one (below). |
| `answers` | Page one's six rows (below). |
| `missing` | Page one's last block (below). |
| `body` | Sections 1 to 4 (below). |
| `scenario` | The scenario, tidied (below). |
| `border` | Every point's border and county facts (below). |
| `sections` | Every table, by subject (below). |
| `graphics` | The data the graphics draw from (part 4). |
| `evidence_intro` | The statute's lead-in to the seven .4 cards, for the page to show above the `.4(1)` card (context, not a card, so no status): `{cite: ".4", label: "§ 640.406.4", quote (exact text), before: ".4(1)", covers: [".4(1)", ..., ".4(7)"], source (the Revisor's page)}`. |
| `low_flow` | The low flow at the site, as `low_flow.at_site` returns it (below). |
| `data_dates` | `{file name: date}` for every data file read: the date the data describe, else the day retrieved. Grid layers appear once as `"water_wells/"` and so on. Used by the saved package. |
| `map` | What the survey map draws: `site`, `radius_mi`, `up_line`, `down_line` and `points` (`{layer, name, lat, lon, where}`, each record once: everything on the traced line, and every active gage, dam, plant and observation well in the search circle; an observation well listed from outside it has its distance in `where`). `wells_note`: the caption's sentence about the nearest observation well when none is in the circle, else empty. `down_only`: `true` when the site is on a side channel, so only the river below it was followed. `offline`: `true` when the river was not traced because the survey ran without an internet connection (`nldi.offline`, set by the page). |
| `headline` | Kept for saved surveys and links made before version 1.2; the report does not show it. |

### `front`, `answers`, `missing`: page one

`front` is `{title, question, notice: {lead, text}, amount}`: page one's title
with the nearest town ("Missouri River at Jefferson City, Cole County"; the
result's own `title` stays without it, for saved surveys and receipts), the question the
report answers ("What if 1,000,000 gallons of water a day were taken here,
all year?"; "groundwater" or "surface water", and "moved by pipeline" or "moved
without a pipeline", when the form gave them), the what-if notice, and the amount in everyday terms with the
point. With several withdrawal points it ends by saying that sections 2 to 6
and their answers are about Withdrawal 1 only.

`answers` is six rows, in section order: `{id, question, answer, facts,
section, law}`.

| `id` | `section` | Written by |
|---|---|---|
| `border` | 1 | `where_row` |
| `river` | 2 | `river_row` |
| `uses` | 3 | `uses_row` |
| `groundwater` | 4 | `groundwater_row` |
| `drawdown` | 5 | the browser (`answerOf`, part 7); `answer` is `null` and `facts` empty here |
| `drought` | 6 | `drought_row` |

`answer` is one or two sentences, shown in bold. `facts` are the sentences
under it. `law` is the part of § 640.406 the row bears on, in short form
("law 4(1)").

`missing` is a list of `{lead, text}`: what is not available for this
point and why, what was not entered, what is not in public data, what an
applicant would have to show, and what the director and the commission
decide. A line with nothing to say is left out.

### `body`: sections 1 to 4

`{border, river, uses, groundwater}`, each a list of blocks in reading
order (`analysis/body.py`). A block is one of:

- `{text, law?, id?}`: a sentence. `id` marks one the page needs to find:
  `supply-wells`, and `obs-well`, which also carries `aquifer` so the
  drawdown engine can say whether a well there would draw from the same one.
- `{figure}`: `map`, `ruler`, `profile`, `flow` or `wells`.
- `{table}`: one table (`place`, `river_flows`, `users`, `typical_wells`),
  in the same form as the tables of `sections`. `stacks: true` turns each row
  into a block of its own on a phone.

### The low flow at the site: `analysis/low_flow.py`

`at_site(req, trace, data, live)` is the one place that decides it. Page
one, the flow table in section 2 (the row marked `row_id:
"low-flow-at-site"`), the flow chart and Appendix A all print what it
returns. Every key is always there; `null` means not available.

| Field | Meaning |
|---|---|
| `status` | `at_point` (a gage at or near the site, used as it is), `scaled` (scaled by drainage area from a gage on the same river, or worked out between two of them), `estimate` (USGS StreamStats), `gage_only` (a gage on the river has a low flow that can't be carried to the site), `short` (the nearest gage has under 10 years of record), `unknown` (no gage and no estimate), `no_trace` (the river trace did not run), `no_file` (`gage_low_flow.json` did not load). |
| `cfs` | The low flow at the site (`at_point`, `scaled` and `estimate` only). |
| `gage` | The gage used (of two, the nearest): `name`, `id`, `where`, `river_mi`, `town`, `at_point`, `spring` (it measures a spring), `drainage_sqmi`; from the low-flow file `q7_10_cfs`, `p5_cfs`, `p10_cfs`, `begin`, `end`, `years`, `zero_flow_years`, `short_record`, `usgs`; `closed` (the last year of a gage that no longer works, or `null`), `dams` (the large dams that control the river, or `null`), `ratio` (the site's basin over the gage's; `null` when it is not known or not compared: at the point, and for a spring) and `nearest` (`false` when a closer gage on the river has under 10 years). |
| `between` | The gage on the other side of the site, when the value was worked out between two, with the same fields; else `null`. |
| `springs` | The big springs whose low flow was kept apart from the scaling: `{id, name, q7_10_cfs, closed, added}`. `added`: `true` when the spring joins above the site, so all of its flow is in the value; `false` when it joins below and is left out. |
| `other` | The next gage that could stand for the site, with the same fields and `cfs`, the value it gives there, when that is more than 2 times higher or lower; else `null`. |
| `longer` | Another gage on the river with a longer record, when the one used has under 20 years: `{town, years, q7_10_cfs}`. |
| `error_pct`, `outside_range` | For `estimate`: how far off it typically is, and whether the basin is outside what the equation was made for. Then USGS calls the error unknown: no percent is printed, and page one says the low flow is not known. |
| `reason` | A finished sentence saying why there is no value at the site; empty when there is one. |
| `site_sqmi`, `passed_over`, `unmatched`, `dam`, `streamstats` | The land that drains to the site; the river's gages that were not used, `{name, id, why, said}` (`said`: the reason as page one's sentence); the gage at the point that could not be placed on this stream or off it, `{name, id, q7_10_cfs}`, or `null`; the sentence naming a large dam upstream when that rule applied; the StreamStats answer. For Appendix B2. |
| `source`, `date` | Where the value comes from, in words, and its date: the last day of the record used, or the day StreamStats was asked. |

The rules are in docs/METHODS.md, section 4a. Without the low-flow file the
row reads "not available" with the reason, and page one leads with a dry day
in the driest month entered instead.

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
| `notes` | Sentences about anything left out and entries that don't agree with each other. |

### `border`

| Field | Meaning |
|---|---|
| `points` | One per scenario point, in order: the point's fields plus `miles_to_line` (always 0 or more), `line_point` ([lon, lat] of the nearest spot on the line), `state_across` (the state on the other side there), `inside_missouri`, `near_threshold` (within 1 mile of 30 miles), `county`, `geoid`, `county_line_miles`, `near_county_line` (within 0.25 mile), `nearest_other_county`, `nearest_other_miles`, `line_is_state_line` (the nearest county line is the state line), `file`, `approximate`. County fields are `null` outside Missouri. |
| `outside` | Labels of withdrawal points outside Missouri (the survey stops if any but Withdrawal 1; Withdrawal 1 outside stops it at the location step as before). |
| `line_file`, `line_approximate`, `line_source`, `line_as_of` | The state line used, and whether it is the simplified outline. |
| `county_file`, `county_approximate` | The county file used, and whether it is the simplified one. |
| `main_to_end_use_miles` | Straight-line miles from Withdrawal 1 to the end use, or `null`. |

### `sections` (every table, by subject)

Each section is `{id, title, summary: [sentences], tables: [{id, caption,
columns: [{key, label}], rows, empty}], notes, sources}`. The report's
sentences are in `answers` and `body`, so `summary` is filled only for
drought and declarations, and `notes` only where a note depends on the run.
Shares are words ("1 part in 33,000", "13%"), never long decimals. "Shown
in" is where the report prints the table.

| Section id | Tables (id: what each row is) | Shown in |
|---|---|---|
| `scenario` | `scenario`: each input as entered. `border_points`: each point's distance to the state line and county facts. | B1 |
| `location` | `location`: what the point sits in. | B1 |
| `surface` | `gages`: the nearest gages up and down on the site's own river, with today's flow, the latest reading, the lowest 10th percentile of the months entered, and the amount as a share of each. `other_gages`: gages on the traced line that are not used, and why. `model`: the NOAA modeled flow. `corps`: lake levels and releases. `low_flow`: the low flow at the site, one fact a row: value, method, gage, record, drainage areas, gages not used, and the StreamStats equation with its inputs. | B2 |
| `river` | `profile`: each record on the traced river (river miles signed). | B2 |
| `flow` | `flow_record`: the lowest and middle daily flow at each gage, by period ("Lowest daily flow, whole record (1928-2026)", and on the Missouri River main stem also "Lowest daily flow since the reservoir system filled (Oct 1967-2026)"). `flow_months`: percentiles by gage, period and month. `nav_targets` (Missouri River only): each navigation flow target. | B2; `flow_months` in Appendix C |
| `groundwater` | `obs_wells`, `well_records`, `karst`. | B4 |
| `wells` | `wells_bands`: well records by distance band. `wells_nearest`: the nearest record of each type. `wells_public`: public supply well records in the county (count only). | B3 and B4 |
| `drawdown` *only when the request turns the Python screening on; the page never does* | `drawdown_inputs`, `drawdown_wells`, `drawdown_rings`. The first summary line is the label "Screening estimate with assumed aquifer values; not a finding." | not shown |
| `drought` | `drought`: share of the county by category. | section 6 |
| `declarations` | `declarations`: orders in force for the county or the state. `declarations_recent`: up to 5 most recent orders naming the county, any status. An order that cites section 44.100 is kept whatever county it names, because § 640.406.12 turns on it; so is one whose `states_emergency_under_44_100` is `null`, and nothing then says that no order declares an emergency. When an order in force does not name the county but has `later_counties_from`, `summary` says to check it, in place of "no declaration covers", and the section has `links`: `[{after, text, url}]`, a link to the order's own text and the sentence it follows. | section 6 |
| `uses` | `plants` (each row's `on_river`: `true` on the site's own river, `false` past the place where that runs into a bigger one, `null` not known or not on the trace; a plant whose record names a river on the trace as its water source is on that one; `river`: the bigger river's name, when known), `pws`, `private`. | B3 |
| `evidence` | `evidence`: each card as a row, for the spreadsheet of tables. | Appendix A |
| `search` | `found`, `trace`, `radius_gages`, `radius_dams`: every record found. | B6 |

## 4. `graphics`

`border`, `profile`, `flow`, `wells_bands`, `drawdown` and `evidence`.
Every block but `evidence` has `note`, `source` and `as_of`. The fields
below are exactly what the engine writes.

**`graphics.border`**: `band_miles` (30), `points` (label, role, lat, lon,
miles_to_line, inside_missouri, near_threshold, county, county_line_miles,
near_county_line, nearest_other_county, line_is_state_line, line_point), `main_to_end_use_miles`, `line_approximate`,
`note` ("Approximate, simplified line: ..." when the outline was used,
else `null`), `source`, `as_of`. The ruler's signed position is
`-miles_to_line` inside Missouri and `+miles_to_line` outside.

**`graphics.profile`**: `upstream_mi`, `downstream_mi`, `river_name`,
`river_word` ("river" or "stream"; `null` when the trace did not
run), `away_mi` (how far the site is from that stream's line when it is more
than half a mile, or a mile on the Missouri and Mississippi; else `null`:
the report then opens with "Water here drains to the Little River, 5.2 miles
away." and names the nearest gage in the circle that is not on it), `lead` (the caption's sentences: the nearest gage on this river, where
it runs into a bigger one, the plants and dams the strip passes; written by
`answers.along_the_river`, so they match page one),
`items` (river_mi signed, kind `site`/`gage`/`dam`/`power_plant`/`lake`,
label, detail), `joins` (where this river runs into a bigger one: `river_mi`,
`label` the bigger river's name or "A bigger stream", `detail`),
`upstream_traced_mi` (how far up the trace could follow it; a small stream
soon begins), `today_cfs` and `today_gage` (the nearest gage on this river),
`amount_cfs`, `note` (the reason when the trace did not run), `source`,
`as_of`.

**`graphics.flow`**: `gage_label`, `gage_id`, `gage_town` (the nearest gage
on the site's own river; `null` when none is),
`months` (chosen, 1 to 12), `series` (`[{date, cfs}]`, up to 400 days, `[]`
when the history file was not downloaded), `monthly` (`{"1": {p10, p25,
p50, p75, p90, years}, ...}` for every month with data, all 12 when
published, so the chart can shade the whole year; `{}` when not
available), `record_low_cfs`, `record_low_date`, `median_cfs`, `period`
("1928 to 2025"), `targets` (`[{label, cfs}]`, Missouri River gages only),
`today_cfs`, `today_date`, `low_flow_cfs` (that gage's own low flow, when
it is the gage the low flow comes from), `amount_cfs`, `note`, `source`, `as_of`. Added for the two
periods: `record_low_when` (the date in words, or that it came more than
once), `record_low_label` (the exact row label, "Lowest daily flow, whole
record (1928-2026)");
`regulated_monthly` (the same shape as `monthly`, for approved daily flows
since October 1, 1967; `{}` except on Missouri River main-stem gages whose
record began by 1967), `regulated_record_low_cfs`,
`regulated_record_low_date`, `regulated_record_low_when`, `regulated_period` ("1967-10-01 to
2026-08-16"), `regulated_median_cfs`, `regulated_record_low_label`
("Lowest daily flow since the reservoir system filled (Oct 1967-2026)")
(all empty when there is no such block).
When `regulated_record_low_cfs` is present, show both record lows with
their labels, and the chosen months' percentiles for both periods.

**`graphics.wells_bands`**: `bands` (`[{from_mi, to_mi, counts: {domestic,
high_yield, multi_family, other}, in_alluvium: {same keys}, total}]` for
0 to 1, 1 to 2, 2 to 5 and 5 to 10 miles), `types` (`[{key, label}]` for
the types present, in drawing order), `nearest` (nearest record of each
type: key, type, type_as_filed, dist_mi, depth_ft, water_level_ft, yield_gpm,
year, in_alluvium), `public_supply_by_county` (`{county, count}`),
`radius_mi` and `within_radius` (the search radius and the wells in it),
`note`, `source`, `as_of`. The public records' types are Domestic, High Yield and
Multi-Family; they have no irrigation or industrial type, so draw the bars
from `types`.

**`graphics.drawdown`** (the Python screening; with the page's requests it
is always the "off" form, and section 5 draws from the shared engine
instead): when off, `{enabled: false, label, note}`. When on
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

**`graphics.evidence`**: a list of cards in statute order (`.2(1)`, `.2(2)`, `.3`,
`.4(1)` to `.4(7)`, `.5(1)`, `.7` only when several withdrawal points were
entered, `.9`, `.12`):

| Field | Meaning |
|---|---|
| `cite`, `heading` | The item and its plain name. |
| `quotes` | The item's statute text, exact and whole, as a list of one. `quote` is the same text. `analysis/tests` checks every quotation against a saved copy of the statute. |
| `quote_notes` | Notes on the text itself, such as where the Revisor's page carries a footnote. |
| `facts` | `[{text, section_id, ...}]`, each `section_id` a section in `sections`. `fixed: true` marks a fact that is the same in every survey (left out of the saved package). `from_drawdown` names a fact the drawdown engine fills in; its `text` is empty here. |
| `status`, `status_text` | `"public facts"`, `"not in public data"` or `"staff determination"`, fixed by the item and never by the results, and the same in words. |

Show `evidence_intro` (part 3) above the `.4(1)` card.

## 5. Saved review package

```
{ "kind": "mo-water-data-hub-survey", "version": 1,
  "saved": "2026-12-22T20:37:09Z", "app_version": "...", "engine_version": "2.2.0 (2027-01-01)",
  "scenario": { ...the request exactly as entered... },
  "data_dates": { "streamgages.geojson": "2026-12-21", "water_wells/": "2026-12-21", ... },
  "summary": { "amount_cfs": 1.547, "withdrawal_1.miles_to_state_line": 6.74,
               "withdrawal_1.county": "Clay County", "flow.today_cfs": 34600, ... } }
```

Summary fact ids: `amount_cfs`; for each point `<label>.miles_to_state_line`,
`<label>.inside_missouri`, `<label>.near_30_miles`, and for withdrawal
points `<label>.county`, `<label>.miles_to_county_line` (label in lower
case with underscores, such as `withdrawal_1`, `end_use`); `flow.gage`,
`flow.today_cfs`, `flow.today_date`; `low_flow.cfs`, `low_flow.source` (the
reason when there is no value), `low_flow.date`; `river.name`, `river.records_on_trace`;
`wells.0_to_1_mi` ... `wells.5_to_10_mi`, `wells.public_supply_in_county`;
`drawdown.nearest_low_ft`, `drawdown.nearest_high_ft` (only when the
Python screening is on, so never from the page);
`declarations.facts`; `drought.site`.

`diff(old_package, new_result)` returns rows `{item, before, after,
changed}`: first `engine version`, then `data date: <file>` for every file
in either, then every summary fact. An item on one side only reads "not
available" on the other. A package saved by an older version still opens and
compares; facts it never held read "not available" there.

## 6. Optional data files the engine reads

Each is optional; when missing, its part reads "not available" and the
survey still runs. The engine accepts these shapes.

| File | Shape read |
|---|---|
| `missouri_line.geojson` | Features with LineString/MultiLineString (closed lines also give the inside/outside test) or Polygon/MultiPolygon geometry; `metadata.source`, `metadata.data_date`. |
| `missouri_counties_detailed.geojson` | Polygon features with `name`, `geoid` (as `missouri_counties.geojson`). |
| `gage_statistics.json` | `gages`: `{site number or id: {id, monthly: {"1".."12": {p10, p25, p50, p75, p90, years}}, median_cfs, record_low_cfs, record_low_date, record_low_month (YYYY-MM), record_low_repeated (true when it was reached on more than one day), begin_year, end_year, regulated (optional: {period, begin_year, end_year, monthly, median_cfs, record_low_cfs, record_low_date, note})}}`. |
| `gage_low_flow.json` | The 7-day, 10-year low flow of each gage (fields in docs/DATA_CONTRACT.md). Without it no low flow is given. |
| `../drawdown/data/places.json` | The Drawdown tool's list of towns (Census Bureau): the nearest one with 200 people or more, within 15 miles, is named on page one. Not in the offline copy; without it no town is named. |
| `navigation_targets.json` | `targets`: `[{location ("Kansas City, Missouri"), full_service_cfs, minimum_service_cfs, season_opening, season_closing (MM-DD)}]`; or `[{gage_id, label, cfs}]`. |
| `drought_declarations.json` | `declarations`: `[{id, title, signed, expires, status, area (county names), area_geoids, area_note, later_counties_from (1 or 2: also covers counties that later enter moderate, or severe, drought or worse; else null), states_emergency_under_44_100, url}]`; `metadata.data_date` is the date "in force" is judged on. |
| `history/gages/<id>.json` | As the Streamflow tab's history files: `series`: `[[date, cfs], ...]`. |
| `rivers.geojson` | The hub's rivers file, for the name of the river at the point. |

## 7. Section 5: drawdown from the shared engine (`js/survey-drawdown.js`)

Section 5 is drawn by `window.HubSurveyDrawdown`, not by Python. It
loads the Drawdown tool's engine on demand, the first time it is needed:
`import(new URL("drawdown/engine/index.js", document.baseURI))` (with
`engine/names.js`, `js/lib/units.js` and `js/lib/symbols.js` from the same
folder), and reads the tool's data with its own `get(path)`, which fetches
`drawdown/<path>`. Nothing of the tool loads until then.

### The calls

| Call | What it does |
|---|---|
| `HubSurveyDrawdown.mount(container, survey, full)` | Draws section 5 into `container` and, when given, Appendix B5 into `full`. |
| `HubSurveyDrawdown.print(container, survey, full)` | The same for the printed report (`report.html`). |
| `HubSurveyDrawdown.openLink(survey)` | The "Open in Drawdown" address (below), or `null` without a place. |
| `HubSurveyDrawdown.run(survey)` | A promise of the numbers and sentences shown, for page one, Appendix A and the review packet (below). |
| `HubSurveyDrawdown.OFFLINE` | "Drawdown needs an internet connection; not available offline." |

`survey = { scenario, result, address }` (`surveyOf` in `js/render.js`):
the scenario as entered, the Python result, and the survey's own
`#/survey?...` address (its whole scenario, opened at `section=drawdown`)
for the trip back, which may be made in another tab.

### `scenario.drawdown`

The page keeps section 5's settings in the scenario as entered
(`drawdownSettings` in `js/render.js`):

| Field | Meaning |
|---|---|
| `enabled` | The visitor ticked the drawdown box. Off by default. |
| `depth_ft` | The well depth in feet, or `null`: the engine suggests the depth a large well there would use (`suggestWell`), else 300 ft, as the Drawdown tool does. |
| `days` | Days of pumping: the number entered, else the months of use times 30.4 when fewer than all 12 months are chosen, else 180. |
| `days_basis` | `"entered"` or `"months"`: where `days` came from. |

The pumping rate is the scenario's amount to compare (`gpd`, gallons a
day). The section works on the main withdrawal point only. It calls the
engine exactly as the Drawdown tool does (`drawdown/js/store.js`):
`loadSite` with the 5-mile well search, the tool's reading and limits of
each number (`readNumber` in `js/lib/units.js`), its starting settings, and
the engine's reading distance (1 mile unless a reader changes it in the
tool), so the same inputs give the same numbers in both.

### What it shows

From the engine's `result.mgs_method` (fields in
`site/drawdown/engine/ENGINE.md`).

- **Section 5**: the drawdown DRAFT sentence; what it assumes (a well at
  this point, "not a river intake" when the site is at a river); the answer
  in bold; the ring map; can one well make the amount; which wells on record
  draw from the same ground, with a count that adds up (wells with no drop,
  and the wells checked against their pumps split into those nearby public
  pumping alone reaches, those this withdrawal reaches and the rest); how
  sure it is (the evidence rating in words, what the range comes from and
  whether a site test, a pumping test at the site, is called for); do other
  sources agree ("Yes", "Roughly" or "Not closely", by the rule at
  `otherSources`, then the numbers); and "Open in Drawdown". Page one and
  the card for subsection 4(3) give the same counts.
- **Appendix B5**: everything else. The drop profile; the central value and
  the worst case; the rating and the site test with its reasons; which values
  were used, `values_version` and `ENGINE_VERSION`; both runs when two value
  sources disagree by more than 3 times (rule G), and the karst storage runs
  (rule F); the drop at every distance; the well and its rock; the drought
  check; nearby pumping; every caution; the method.

When one well can't make the amount, the engine works out the drops of a
group of wells sharing it (`result.hypothetical`). The answer is then the
engine's own headline, and the map shows the statewide rings.

Outcomes other than a result: `off` (not included; the section says how to
include it), `missing` (no place or no amount; it says which), `offline`
(the OFFLINE sentence above), `error`, and `no-answer` (the engine gave no
drop and says why). Offline (the installed app or the offline download,
neither of which holds the Drawdown tool), the section shows the OFFLINE
sentence.

`run(survey)` always gives `{ state, link, page_answer, page_facts }`: page
one's bold answer and the facts under it. With a result it adds:

| Field | Meaning |
|---|---|
| `inputs` | `{ lat, lon, rate_gpd, days, depth_ft, depth_suggested, rate_gpd_limited }`. `rate_gpd_limited`: the tool's limits (100 to 20,000,000 gallons a day) changed the amount entered; the answer then says so. The form refuses such amounts. |
| `at_mi`, `worst_ft`, `central_ft`, `range_ft: { low, high }` | The drops at the reading distance. |
| `rating`, `site_test_needed` | The evidence rating (1 to 5, 1 strongest) and whether a site test is needed. |
| `hypothetical`, `capacity`, `capacity_sentence` | Whether the drops are for a group of wells, and what one well could make. |
| `neighbors`, `counts` | The sentence on wells in the same ground, and the counts behind it. |
| `below`, `well_group` | The aquifer the well reaches, when none is mapped at the surface, and its group's code. |
| `cautions` | `[{id, text}]`. |
| `statewide` | The statewide maps' `{p10, p50, p90}` at the reading distance, or `null`. |
| `disagreement`, `disagreement_block` | The engine's sentence when sources disagree, and what flagged it. |
| `engine_version`, `values_version`, `values_source`, `data_date` | What it was worked out with. |

### The handoff to the Drawdown tool and back

`openLink(survey)` returns

    drawdown/index.html#/site?lat=<>&lon=<>&depth=<ft>&rate=<gal/day>&days=<>&from=survey&back=<encodeURIComponent(survey address)>

with the tool's own short names (`js/store.js`): `depth` is left out when
the survey gives none, so the tool chooses it, and `rate` when the survey
gives no amount. The tool reads `from=survey`, shows the strip of values
carried over (and says which fell back to its own defaults), and points its
way back at `../index.html` plus the `back` value (default `#/survey`),
which reopens the survey at section 5 with the form as it was.
`tests/ui/test_survey_handoff.py` runs the trip both ways and checks that
section 5 and the tool give the same numbers.

### `section=` in a survey address

A part's own name (`section=drawdown`, `river`, `evidence`, `tables-b2`) or
its number (`5`, `A`, `B2`). Links made before version 1.2 carried the old
numbers, `7.1` to `7.9`; they still open the part that holds that content
now (`OLD_SECTION_NUMBERS` in `js/render.js`).

## 8. Review packet, run receipt and `HubSurvey`

### `HubSurveyPacket` (`js/survey-packet.js`)

| Call | What it does |
|---|---|
| `HubSurveyPacket.mount(toolbar, survey)` | `js/survey.js` (the Site survey tab) and `js/report.js` (the printable report) call it when a report is drawn. It adds **Review packet and run receipt**: the printable packet opens in a new tab (`packet/packet.html#r=<receipt>`) and the toolbar then offers the run receipt link. |
| `HubSurveyPacket.reopen(params)` | `js/survey.js` calls it when the survey opens with `run=` in its address (`index.html#/survey?run=<receipt>`). It reads and checks the receipt, puts the saved scenario back in the form, shows the saved results, and offers **Re-check with today's data**, which runs the same scenario again and sets the saved run and today's run side by side. `recheck=1` in the address does that on opening. |
| `HubSurveyPacket.runOf(survey)` | A promise of the survey's run, as the receipt carries it. |

A survey's run is `{ kind: "survey", inputs, results, data_dates,
engine_version, values_version, sources, made }`: the scenario as entered
(inputs), the key facts the saved-survey package keeps (results,
`summary_of` in `analysis/review.py`), the date of every data file the
survey read, the survey engine's version and the sources by name. When
drawdown is on, the numbers `HubSurveyDrawdown.run` gives are added with
the drawdown engine's and the values' versions; when it has none, the run
says why. They sit under `results.section_7_4`, the key receipts have always
used, so an old receipt and a new run still line up. Labels an old receipt
carries that name old section numbers are shown with today's names
(`currentLabels`).

The receipt format, the packet page and the comparison are shared with
the Drawdown tool (`site/packet/receipt.js`, `packet.js`, `recheck.js`; see
docs/FRONTEND.md). The comparison counts a result as changed at 3
significant figures, the precision shown; whole numbers, words, dates and
versions exactly; a value missing from one run counts as a change and reads
"not available" there. A receipt can come from anyone, so every value from
it is set as text, never as HTML. A damaged or cut-short receipt is said in
plain words. Nothing is sent anywhere.

### `HubSurvey` (`js/survey.js`)

| Call | What it does |
|---|---|
| `HubSurvey.run(scenario)` | Put a scenario in the form and run the survey on today's data; a promise of the finished result (rejected with the reason when it cannot run). |
| `HubSurvey.show(scenario, result)` | Put a scenario in the form and show a finished result without running anything (true), or, when `result` is not a whole survey result (a receipt keeps key results only), clear the results and return false, so the caller shows its own. |
| `HubSurvey.runAgain()` | Run the survey on screen again with the newest data, leaving the form as the visitor has it; a promise of the new result, or `null` when it cannot run (the one from before then stays). |
| `HubSurvey.formNow()`, `HubSurvey.putForm(form)` | The form as typed, finished or not, and the same put back after the page has been opened again. |
| `HubSurvey.current()` | The survey on screen, `{ scenario, result, address }`, or `null`. |
| `HubSurvey.runSlot()` | The empty box at the top of the tab for a reopened run's saved results and its comparison. |
