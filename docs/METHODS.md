# Methods: the Site survey's scenario parts

How the Site survey measures and computes what it adds for a scenario: the
distance of each point to the Missouri state line, counties and county
lines, wells by distance band, flow context, the river profile, drought
declarations, the drawdown screening, the evidence board and the saved
review package. The code is in `analysis/` (one file per part, named
below); the result fields are listed in `docs/SURVEY_CONTRACT.md`.

The survey describes; it never decides. No part of it rates a scenario,
says whether any part of § 640.406 RSMo applies, or says whether anyone
would be affected. Statute text is quoted exactly. A value that is not
available reads "not available", never zero.

## 1. Distance to the state line (`analysis/border.py`)

**What it answers:** how far each point of the scenario (up to five
withdrawal points and an end use) is from the Missouri state line, and
which side of the line it is on. § 640.406.2(1) and .3 refer to points
"within thirty miles of the border of the state" (quoted in full in the
report); the survey gives the distances and quotes the text.

**Line used:** `missouri_line.geojson`, the full-resolution state line
(U.S. Census Bureau, TIGERweb). If that file is not published, the
simplified outline `missouri_outline.geojson` is used and every distance
is labeled "approximate, simplified line".

**How:** the distance is the shortest great-circle ("as the crow flies")
distance from the point to any piece of the line, on a sphere of radius
3,958.8 miles (the same as every other distance in the survey). The line's
pieces are grouped in bundles of 32 with a box around each, and bundles
farther than the best distance found so far are skipped (a speed step
only; it never changes the answer). For points more than 5 miles from the
line, the closest spot on the nearest piece is refined by a golden-section
search on the great-circle distance.

**Checks:** against distances computed separately on the WGS84 ellipsoid
(Shapely and pyproj, the line densified to 15 m), the survey reads about
0.25% shorter, the difference between a sphere and the ellipsoid: 6.74
against 6.76 miles at the Clay County test site, 1.53 against 1.53 miles
in downtown Kansas City, and 148.3 against 148.6 miles at Wichita, Kansas.

**Inside or outside:** a point is inside Missouri when it is inside the
state line's shape or inside a Missouri county (the two files are drawn a
little differently, so a point inside either counts; the data files use
the same rule). Withdrawal points must be inside Missouri; the end use may
be anywhere.

**Flags:** a point within 1 mile of the 30-mile distance is flagged "check
with a survey-grade line". The Census Bureau states that its boundary
lines "are not legal land descriptions" (TIGER/Line Shapefiles Technical
Documentation, chapter 1, "TIGER/Line Shapefile Legal Disclaimers",
https://www2.census.gov/geo/pdfs/maps-data/data/tiger/tgrshp2026/TGRSHP2026_TechDoc_Ch1.pdf).

## 2. County and county line (`analysis/border.py`)

**What it answers:** the county each withdrawal point is in, for the
county notice in § 640.406.4(7), and how close the point is to a county
line.

**Lines used:** `missouri_counties_detailed.geojson` (full resolution) when
published, else the simplified `missouri_counties.geojson` (labeled
"approximate, simplified line"). The site location section uses the same
file, so the report names one county.

**How:** the county is the polygon holding the point (on the simplified
lines, a point exactly on a line is looked for about 100 m around). The
distance to the county line is the shortest distance to that county's
boundary, measured as in section 1. The nearest other Missouri county is
found the same way. When the nearest other county is more than 0.05 mile
farther than the nearest county line, that line is the state line.

**Flag:** a point within 0.25 mile of a county line is flagged "check the
parcel". The Clay County test site is 0.10 mile from the Jackson County
line on the simplified lines and 0.17 mile on the full-resolution lines.

## 3. Wells by distance band (`analysis/wells.py`)

Public water well records (Missouri Geological Survey, public fields only)
within 10 miles of the main withdrawal point are counted in four bands,
0 to 1, 1 to 2, 2 to 5 and 5 to 10 miles, by the type as filed (Domestic,
High Yield, Multi-Family; any other type is "Other"). A record exactly on a
band edge counts in the nearer band. For each type the nearest record is
listed with its depth, water level, yield and year. Each record is tested
against the mapped alluvium. Public water supply wells are never placed or
listed; they are counted by county only. The records cover Missouri only:
when the 10-mile circle reaches past the state line, the report says the
counts cover the Missouri part only.

The well grid squares are downloaded out to 10 miles whatever the search
radius (`query.WELL_BAND_MILES`).

## 4. Flow context (`analysis/flow.py`)

For the nearest active streamgage upstream and downstream on the traced
river:

- **Today's flow:** the nightly daily mean (`streamgages.geojson`), and the
  amount to compare as a percent of it.
- **Monthly percentiles:** from `gage_statistics.json` (its own `method`
  field describes how the monthly 10th to 90th percentiles are made from
  USGS day-of-year statistics). For the months of use in the scenario, the
  lowest 10th percentile among them is used, and the month is named: "the
  amount is X% of the lowest 10th-percentile flow of the chosen months
  (Aug)".
- **Record low and median:** the lowest daily flow on record with its date,
  and the median daily flow, from the same file.
- **Navigation targets:** on the Missouri River, the Corps of Engineers'
  full- and minimum-service flow targets from `navigation_targets.json`,
  matched to a gage when the target's place name (for example "Kansas
  City") appears in the gage's name.
- **Daily series:** the last 400 days of daily mean flow, from the same
  history file the Streamflow tab draws (`history/gages/<id>.json`).

Percents are rounded to 3 significant figures and written out in full
(0.00447%, never 4.47e-3). Each optional file that is missing reads "not
available".

## 5. River profile (`analysis/flow.py`)

Everything found on the traced river by signed river mile: negative
upstream of the site, positive downstream, the site at 0. Streamgages,
dams and power plants come from the river trace (step 3 of the survey).
Lakes are added when their dam (the location in `lakes.geojson` or
`corps_reservoirs.json`) lies within 1 mile of the traced line and within
the trace distance; a lake listed in both files is shown once.

## 6. Drought declarations (`analysis/declarations.py`)

§ 640.406.12 turns on a state of emergency declared by the governor under
section 44.100 "based on drought conditions". A U.S. Drought Monitor
category is a weekly map, not that act, so the two are shown side by side
and never merged. From `drought_declarations.json`, the survey lists every
order in force on the file's data date (signed on or before it and not yet
expired, unless the file marks it expired) that names the site's county or
the whole state, with whether it declares a state of emergency under
section 44.100. For context it also lists the five most recent orders in
the file that named the county, whatever their status.

## 7. Drawdown screening (`analysis/drawdown.py`)

**Label everywhere it appears:** "Screening estimate with assumed aquifer
values; not a finding". It is off unless the scenario turns it on.

**What it answers:** if one well at the site pumped the amount to compare,
how far could the water level drop at each nearby well record, as a range,
with every input printed.

**Method:**

- Theis nonequilibrium formula, as given in Ferris, Knowles, Brown and
  Stallman (1962), *Theory of aquifer tests*, U.S. Geological Survey
  Water-Supply Paper 1536-E, "Nonequilibrium formula" (p. 92),
  https://doi.org/10.3133/wsp1536E:
  s = Q / (4 pi T) x W(u), with u = r² S / (4 T t), where Q is the pumping
  rate (the amount to compare, constant, in cubic feet per day), T the
  transmissivity, S the storativity, t the pumping time and r the distance.
- W(u), the well function, is computed from its standard series for u up
  to 1 (W(u) = -0.5772 - ln u + u - u²/(2·2!) + u³/(3·3!) - ...) and from
  the equivalent continued fraction above 1, where the series loses
  accuracy. Both match the published W(u) values to 4 digits (tested at
  u = 0.00005 to 5).
- River boundary: when the site is in mapped alluvium and a large river
  (stream order 5 or more in the hub's rivers file, preferring the traced
  river's name; else the traced line) is within 1 mile, the river is
  treated as a straight line held at a fixed water level, by the method of
  images (Ferris and others, 1962, p. 145 and following): an image well the same distance beyond the river injects the
  same amount, and the drop is the pumping well's drop less the image
  well's. The line's direction is the direction from the site to the
  nearest point of the river's center line.
- Long term (optional): with the river boundary, the steady image-well
  form s = Q / (2 pi T) x ln(r_image / r). Without a river there is no
  steady state, so "long term" uses 180 days and says so.

**Values (each labeled where shown):**

| Input | Value | Basis |
|---|---|---|
| Pumping rate | the amount to compare, constant | entered |
| Pumping time | 180 days (or as entered, or long term) | assumed default |
| Transmissivity, Missouri River alluvium | 5,000 to 30,000 ft²/day (37,403 to 224,416 gal/day/ft) | assumed |
| Storativity, Missouri River alluvium | 0.15 (specific yield of an unconfined sand and gravel aquifer) | assumed |
| Distance to the river, low end | measured from the site to the river's center line | measured |
| Distance to the river, high end | the measured distance plus 1,800 ft, standing in for a river bed that passes water slowly | assumed |
| Any other aquifer | no values on file; the screening reads "not available" unless transmissivity and storativity are entered | entered |

None of these values was measured at a site. For context only: a U.S.
Geological Survey study of a well field in the Missouri River alluvial
aquifer near Kansas City found that 86.7 percent of the well field's
pumpage came from induced inflow from the river (Kelly, 2002,
Water-Resources Investigations Report 02-4208,
https://doi.org/10.3133/wri024208), which is why the river is treated as
a source that keeps refilling the aquifer.

**Ranges:** each well's low and high are the smallest and largest drops
over the eight combinations of low and high transmissivity, storativity and
river distance. The low end is usually high transmissivity, high
storativity and the near river; the high end the opposite.

**Wells:** well records within the survey radius (or the drawdown radius
entered, 0.1 to 10 miles), placed by their public coordinates in miles east
and north of the site. A record whose straight line from the site crosses
the river gets no estimate ("across the river"), because the method holds
the river's level fixed. Water above the bottom = depth less water level,
both from the drilling record (not today's level), when both are recorded.

**Rings of equal drop (plan view):** 4, 2, 1 and 0.5 ft, for the high end
of the range. Each ring is traced along 120 rays from the site; on each ray
the distance where the drop falls to the ring's value is found by stepping
out 25% at a time and then halving the gap 30 times. A ray stops where it
first reaches the river's center line or leaves the mapped alluvium that
holds the site (the valley wall), so rings are cut at the river and
stopped at the valley wall. Because each ray stops at its first crossing,
alluvium reached only around a bend is left out. Rings are in miles east
(x) and north (y) of the site. They are a screening picture, not an impact
zone.

**Cross-section:** the nearest well record with an estimate: its distance,
range, water above the bottom, depth and water level, the site's distance
to the river, and the high-end drop along the line to that well and along
the line to the river (for drawing the cone). Aquifer thickness is not in
public data.

**What the screening leaves out:** a partly penetrating well, the thinning
of an unconfined aquifer as it drains, other pumping wells, river stage
changes, a river bed that passes little water (other than through the
assumed extra distance), and well losses. An aquifer test at the site
would replace the assumed values.

## 8. Evidence board (`analysis/evidence.py`)

One card per item: § 640.406.2(1), .3, .4(1) to .4(7) and .12, in that
order. Each card holds the statute's exact words (copied from the
statute; the tests compare them character for character with a saved
copy, `analysis/tests/fixtures/wpa_640_406_quotes.txt`), a plain heading,
facts taken from the report's sections (each linked to its section), and
one of three fixed statuses: "public facts", "not in public data"
(.4(2), .4(4), .4(5): information an applicant or staff would supply) and
"staff determination" (.4(6)). The status is fixed by the item, never by
the facts, and no card is rated, scored or colored.

## 9. Saved review package (`analysis/review.py`)

`build_package(scenario, result, app_version)` makes a small JSON record:
the scenario exactly as entered, the date of every data file the survey
read (`result["data_dates"]`: each file's data date, else the day it was
retrieved; grid layers by their index), the app and engine versions, and a
summary of key facts (`summary_of`). `diff(old_package, new_result)` runs
the same summary on a new result and lists every data date and key fact,
before and after, with `changed` true or false. A fact present on only one
side reads "not available" on the other.
