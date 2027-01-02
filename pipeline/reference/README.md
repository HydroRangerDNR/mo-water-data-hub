# Reference copies of small look-up tables

Names for codes that almost never change: river basin (HUC-4) names from the
USGS Watershed Boundary Dataset, national aquifer names from the USGS Water
Data API, and NOAA's county-to-climate-division list.

The data refresh job downloads these tables and keeps them in `pipeline/cache/`.
If a download fails and no saved copy exists yet (for example on the first
run on a new computer), the copy here is used instead, so one service
outage cannot leave a whole column empty. The `fetched` date in each file
says when the copy was made.

## Hand-kept tables from official documents

- `drought_declarations.json`: the governor's executive orders about
  drought, typed from each order's text on the Missouri Secretary of
  State's website. Add a new order only after reading its text; set
  `states_emergency_under_44_100` from that text alone (null, with status
  "not verified", if the text cannot be read). If the order also covers
  counties that enter drought later, say so in `area_note` with the words
  "later enters moderate" (or "severe") and set `later_counties_from` to 1
  (or 2); otherwise it is null. Update `as_of` whenever the list is checked
  against the governor's list of orders, and always when you add an order: the
  survey shows the orders in force on that day, so a list with an order verified
  after `as_of` is refused.
- `navigation_targets.json`: Missouri River navigation flow targets from
  the Corps of Engineers' Master Water Control Manual, with the section,
  table and page each value comes from.

The data refresh job checks both (`pipeline/sources/drought_declarations.py`,
`pipeline/sources/navigation_targets.py`) and publishes them to
`site/data/` unchanged, but for one thing: an order marked "in force" whose end
date has passed is published as "expired", with a warning. After an edit, the
next run that changes data publishes the table, or run
`python -m pipeline.build_all drought_declarations` (or `navigation_targets`)
and commit both files. A table with any problem is not published: the last good
copy stays, the other sources still publish, and the run shows a warning that
says what to fix.

## Fallback copy of the flow statistics

`gage_statistics.json` is a copy of `site/data/gage_statistics.json`,
used only for gages that USGS does not answer for and that have no entry in
the published file. Refresh it after a good build with
`python -m pipeline.save_reference_copies`.

## Low flows USGS has published

`usgs_published_low_flow.json` lists the 7-day, 10-year low flows USGS has
published for the hub's gages and says what each one is: computed from the
gage's flows, or predicted by a regional equation.
`pipeline/sources/gage_low_flow.py` prints them beside the values it computes.
Made with `python -m pipeline.make_low_flow_reference`.
