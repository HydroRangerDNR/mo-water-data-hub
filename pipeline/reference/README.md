# Reference copies of small look-up tables

Names for codes that almost never change: river basin (HUC-4) names from the
USGS Watershed Boundary Dataset, national aquifer names from the USGS Water
Data API, and NOAA's county-to-climate-division list.

The nightly job downloads these tables and keeps them in `pipeline/cache/`.
If a download fails and no saved copy exists yet (for example on the first
run on a new computer), the copy here is used instead, so one service
outage cannot leave a whole column empty. The `fetched` date in each file
says when the copy was made.

## Hand-kept tables from official documents

- `drought_declarations.json`: the governor's executive orders about
  drought, typed from each order's text on the Missouri Secretary of
  State's website. Add a new order only after reading its text; set
  `states_emergency_under_44_100` from that text alone (null, with status
  "not verified", if the text cannot be read). Update `as_of` whenever
  the list is checked against the governor's list of orders.
- `navigation_targets.json`: Missouri River navigation flow targets from
  the Corps of Engineers' Master Water Control Manual, with the section,
  table and page each value comes from.

The nightly job checks both (`pipeline/sources/drought_declarations.py`,
`pipeline/sources/navigation_targets.py`) and publishes them to
`site/data/` unchanged; a table with any problem is not published and the
run shows red with a list of what to fix.

## Fallback copy of the flow statistics

`gage_statistics.json` is a copy of `site/data/gage_statistics.json`,
used only for gages the USGS statistics service could not be asked about
on a given night. Refresh it after a good build with
`python -m pipeline.save_reference_copies`.
