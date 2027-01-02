# Methods: the Site survey's scenario parts

How the Site survey measures and computes what it adds for a scenario: the
distance of each point to the Missouri state line, counties and county
lines, wells by distance band, flow context, the river profile, drought
declarations, the evidence board and the saved review package. The code is
in `analysis/` (one file per part, named below); the result fields are
listed in `docs/SURVEY_CONTRACT.md`.

**Drawdown is documented separately.** Section 5 of the survey and
the Drawdown tab use one drawdown engine (`site/drawdown/engine/`) and one method, with
county aquifer values from the DNR county workbook, reviewed by Missouri
Geological Survey staff. The equations, rules A to I, how the two value
sources relate, the Vernon County and Rolla cases worked step by step, and
pointers to the code are in [METHODS_DRAWDOWN.md](METHODS_DRAWDOWN.md),
which the Drawdown tab also prints as its "Methods and math" page. Section 7 below
describes the older Python drawdown screening, which the survey no longer
uses.

The whole project is a DRAFT. The survey's drawdown section and every drawdown result carry
this sentence:

> DRAFT. This drawdown tool is still being built and checked. Its results are not to be used for any purpose yet.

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

**Line used:** `missouri_line.geojson`, the detailed Census line
(generalized to about 10 m; U.S. Census Bureau, TIGERweb). If that file is
not published, the
simplified outline `missouri_outline.geojson` is used and every distance
is labeled "approximate, simplified line".

**How:** the distance is the shortest straight-line ("as the crow flies")
distance from the point to any piece of the line, measured on the WGS84
ellipsoid (the flattened earth model GPS coordinates use) with Vincenty's
inverse method (T. Vincenty, 1975, "Direct and inverse solutions of
geodesics on the ellipsoid with application of nested equations", Survey
Review 23(176), 88-93), in `analysis/geo.py`, with only the Python
standard library. Every other distance in the survey is measured the same
way. The closest spot on each piece is found on a small flat map around
the point that uses the ellipsoid's true size at that latitude. The
line's pieces are grouped in bundles of 32 with a box around each, and
bundles farther than the best distance found so far are skipped (a speed
step only; it never changes the answer). For points more than 5 miles
from the line, the closest spot on the nearest piece is refined by a
golden-section search on the ellipsoid distance.

**Checks:** against distances computed separately on the WGS84 ellipsoid
(Shapely and pyproj, the line densified to 15 m) on the same simplified
outline, the survey agrees to within 0.001 mile: 6.760 miles at the Clay
County test site, 1.534 miles in downtown Kansas City and 148.628 miles at
Wichita, Kansas. The straight line from the Clay County test site to
Wichita is 184.47 miles (pyproj gives the same to 0.0001 mile). Measuring
on a round earth, as the survey did before December 22, 2026, can be off
by up to about 0.3% in Missouri: east-west distances read short and
north-south ones slightly long (184.25 miles to Wichita; 6.74 miles at the
Clay County test site).

**Inside or outside:** a point is inside Missouri when it is inside the
state line's shape or inside a Missouri county (the two files are drawn a
little differently, so a point inside either counts; the data files use
the same rule). The survey accepts withdrawal points only inside Missouri.
The end use may be anywhere.

**Flags:** a point within 1 mile of the 30-mile distance is flagged "check
with a survey-grade line". The Census Bureau states that its boundary
lines "are not legal land descriptions" (TIGER/Line Shapefiles Technical
Documentation, chapter 1, "TIGER/Line Shapefile Legal Disclaimers",
https://www2.census.gov/geo/pdfs/maps-data/data/tiger/tgrshp2026/TGRSHP2026_TechDoc_Ch1.pdf).

## 2. County and county line (`analysis/border.py`)

**What it answers:** the county each withdrawal point is in, for the
county notice in § 640.406.4(7), and how close the point is to a county
line.

**Lines used:** `missouri_counties_detailed.geojson` (the detailed Census
county lines, generalized to about 10 m) when published, else the
simplified `missouri_counties.geojson` (labeled
"approximate, simplified line"). The site location section uses the same
file, so the report names one county.

**How:** the county is the polygon holding the point (on the simplified
lines, a point exactly on a line is looked for about 100 m around). The
distance to the county line is the shortest distance to that county's
boundary, measured as in section 1. The nearest other Missouri county is
found the same way. When the nearest other county is more than 0.05 mile
farther than the nearest county line, that line is the state line.

**Flag:** a point within 0.25 mile of a county line is flagged "check
against a survey-grade line". The Clay County test site is 0.10 mile from
the Jackson County line on the simplified lines and 0.17 mile on the
detailed Census lines (generalized to about 10 m).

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

- **Today's flow:** the latest daily mean (`streamgages.geojson`), and the
  amount to compare as a percent of it.
- **Monthly percentiles:** from `gage_statistics.json`. A month's 10th
  percentile is the flow that 10% of all the gage's approved daily mean
  flows in that month were below, all years of its record together (rank =
  0.1 x (n + 1)), and so on up to the 90th. For the months of use in the
  scenario, the lowest 10th percentile among them is used, and the month is named: "the
  amount is X% of the lowest 10th-percentile flow of the chosen months
  (Aug)".
- **Record low and median:** the lowest daily flow on record with its date,
  and the median daily flow, from the same file, labeled with the years
  of record: "Lowest daily flow, whole record (1928-2026)". The median is
  the middle one of all the approved daily mean flows ("Middle of all days
  on record"); `days` in the file says how many there are.
- **Check of the percentiles and the median:** on January 2, 2027 the same
  numbers were worked out at 13 gages from a separate download (the older USGS
  WaterServices) with another program (numpy). Every daily flow and every
  result was the same. So the older service's copy was used that day for the 206
  of 327 gages that the newer one's hourly limit kept waiting. Examples, all
  approved days:

  | Gage | Days | Median, cfs | Monthly 10th percentile, lowest month, cfs |
  |---|---|---|---|
  | Missouri River at Jefferson City (06910450) | 4,333 | 59,000 | 26,500 (January) |
  | Little Osage River at Horton (06917060) | 9,679 | 52.9 | 0.05 (October) |
  | Chariton River near Prairie Hill (06905500) | 35,631 | 390 | 30 (October) |
  | Grand River near Sumner (06902000) | 37,153 | 1,020 | 94 (October) |
  | Mississippi River at St. Louis (07010000) | 60,191 | 151,000 | 49,000 (December) |

  Until then the site gave the middle of the 365 daily medians in place of the
  median, and the middle of a month's daily percentiles in place of the month's.
  At 134 of the 325 gages with a median above zero, that one was more than 10% off.
- **Since the reservoir system filled (Missouri River main stem):** the
  U.S. Army Corps of Engineers' Missouri River Mainstem Reservoir System
  Master Water Control Manual (November 2018, section 1-04, page I-3,
  https://www.nwd-mr.usace.army.mil/rcc/reports/mmanual/MissouriMainstemMasterManual2018text.pdf)
  says the main-stem reservoir system "was originally filled and became
  fully operational in 1967." For main-stem gages whose record began by
  1967, `gage_statistics.json` also has a `regulated` block made the same
  way from the approved daily mean flows since October 1, 1967. The survey shows
  both: "Lowest daily flow, whole record (1928-2026)" and "Lowest daily
  flow since the reservoir system filled (Oct 1967-2026)", and the chosen
  months' percentiles for both periods. At Kansas City: 1,500 cfs on
  January 10, 1937, and 6,690 cfs on December 27, 1990 (both checked
  against the full USGS daily record in December 2026).
- **Notes printed with the numbers:** percentiles describe past daily mean
  flows in each month, so about 10% of days were lower than the 10th
  percentile. Today's flow is provisional; the
  percentiles and the record low use only final, reviewed data. Records
  that begin before 1967 are named, because long records include years
  before upstream dams changed flows.
- **Navigation targets:** on the Missouri River, the Corps of Engineers'
  full- and minimum-service flow targets from `navigation_targets.json`,
  matched to a gage when the target's place name (for example "Kansas
  City") appears in the gage's name.
- **Daily series:** the last 400 days of daily mean flow, from the same
  history file the Streamflow tab draws (`history/gages/<id>.json`).

Percents are rounded to 3 significant figures and written out in full
(0.00447%, never 4.47e-3). Each optional file that is missing reads "not
available".

## 4a. Low flow at the site

The low flow used is the 7-day, 10-year low flow (7Q10): the lowest 7-day
average flow of a year, at the level a year has a 1 in 10 chance of falling
to or below. USGS's Missouri low-flow report (Southard, 2013, Scientific
Investigations Report 2013-5090, https://pubs.usgs.gov/sir/2013/5090/, called
"the report" below) gives the order in which to estimate it where no gage
stands, page 22: first a curve through the gages of a stream that has several
(the report has such curves for 28 streams), then one gage's value scaled by
drainage area, and last the regional equations. The survey keeps that order,
with a line between the two nearest gages in place of the report's curves, for
the reasons under "Between two gages" below.

Where it is decided: `analysis/low_flow.py`, `at_site()`. Where to check it:
Appendix B2 of every report has a table, "The low flow at this point, and how
it was worked out", with the value, the gage, its years, both drainage areas,
the gages that were not used and why, and the StreamStats equation with its
inputs and the point it was worked out for. Appendix E has the steps for a
gage's value, as they are below. A saved survey and a run receipt
keep the value, its source and its date.

### At a gage (`pipeline/sources/gage_low_flow.py`, `gage_low_flow.json`)

To redo a value by hand:

1. Download the gage's daily mean flows from the USGS Water Data API
   (parameter 00060, statistic 00003) and keep the approved values.
2. Split them into climatic years, April 1 to March 31. Keep only the years
   with a value on every day, and only the years after the start date in
   step 7. At least 10 years are needed.
3. In each year find the lowest average of 7 days in a row, with all 7 days
   inside the year.
4. Take base-10 logarithms of the yearly lows above zero. Find their mean M,
   standard deviation S (dividing by n - 1) and skew G
   (n / ((n - 1)(n - 2)) times the sum of ((x - M) / S) cubed).
5. The 7Q10 is 10 to the power M + K x S. K is the Pearson type III frequency
   factor for skew G and a chance of 0.1. The code computes K exactly; the
   tables in USGS Bulletin 17B give the same numbers.
6. If a share p0 of the years has a low of zero, use the chance
   (0.1 - p0) / (1 - p0) in step 5 instead of 0.1. If p0 is 0.1 or more, the
   7Q10 is 0.
7. Start date. The whole record is used, except where large dams upstream
   changed the river's low flows. On the Missouri River, and the Mississippi
   River below it, the first climatic year used begins April 1, 1968, the
   first after the Corps of Engineers' reservoir system filled in 1967. Below
   other large dams it begins on April 1 after one full year has passed since
   the year the last dam was completed (National Inventory of Dams). For the
   Osage River below Bagnell Dam, that is April 1, 1981, after Truman Dam
   (1979). `regulated_rivers` in the file lists every such river, its dams and
   its start date.

The 5th and 10th percentiles beside it are plain percentiles of all daily
flows in the same years (rank = p x (n + 1)).

**Check against USGS.** Tables 10 and 11 of the report give USGS's own yearly
series and 7Q10 for each gage through March 2010, computed with its SWSTAT
program. In December 2026, 187 of those analyses for Missouri gages could be
repeated here with the same years. Where USGS gives 0.01 cfs or more (160 of
them), 159 agree within 1%, and half within 0.02%; the other is Brush Creek in
Kansas City, 0.10 cfs against 0.12 here. In the other 27 both are under 0.01
cfs. The published file uses more recent years, and on regulated rivers a
fixed start, so its values differ from USGS's by more:

| Gage | USGS 7Q10, cfs | Its years | This code, same years | This file | Its years |
|---|---|---|---|---|---|
| Missouri River at St. Joseph | 13,602 | 1973 to 2010 | 13,602 (0.0%) | 12,900 (-5.2%) | 1968 to 2026, 58 years |
| Missouri River at Kansas City | 14,759 | 1970 to 2010 | 14,759 (0.0%) | 14,100 (-4.5%) | 1968 to 2026, 58 years |
| Missouri River at Boonville | 17,975 | 1971 to 2010 | 17,975 (0.0%) | 17,400 (-3.2%) | 1968 to 2026, 58 years |
| Missouri River at Hermann | 20,469 | 1967 to 2010 | 20,469 (0.0%) | 21,600 (+5.5%) | 1968 to 2026, 58 years |
| Grand River near Sumner | 43.8 | 1925 to 2010 | 43.8 (0.0%) | 47.6 (+8.6%) | 1925 to 2026, 100 years |
| Gasconade River at Jerome | 352 | 1904 to 2010 | 352 (0.0%) | 362 (+2.9%) | 1905 to 2026, 104 years |
| Meramec River near Eureka | 311 | 1904 to 2010 | 311 (0.0%) | 317 (+1.9%) | 1904 to 2026, 106 years |
| Current River at Van Buren | 557 | 1922 to 2010 | 557 (0.0%) | 570 (+2.4%) | 1922 to 2026, 104 years |
| Jacks Fork at Eminence | 93.2 | 1922 to 2010 | 93.2 (0.0%) | 96.4 (+3.4%) | 1922 to 2026, 104 years |
| Elk River near Tiff City | 34 | 1940 to 2010 | 34.1 (0.0%) | 36.6 (+7.5%) | 1940 to 2025, 85 years |
| Logan Creek at Ellington | 0.942 | 1995 to 2010 | 0.942 (0.0%) | 0.817 (-13.3%) | 1995 to 2026, 31 years |
| North River at Palmyra | 0.282 | 1935 to 2010 | 0.282 (0.0%) | 0.315 (+11.7%) | 1935 to 2026, 91 years |

For the Missouri River the table shows USGS's value for its later, trend-free
period. For its whole record since 1929, before and after the dams, USGS gives
5,878 cfs at Kansas City and 11,576 cfs at Hermann.

**What USGS GageStats holds for Missouri.** The USGS GageStats service also
lists a 7Q10 for 71 Missouri gages in the hub, and cites the report. Those
values are not from the gages' flows. All 71 equal the report's table 17, the
values the regional equations predict from each gage's drainage basin. Against
the gages' own records (table 11), 45 of the 59 with a record value of 0.1 cfs
or more are within a factor of 2, and the worst is 18 times too high: Logan
Creek at Ellington, 17 cfs predicted and 0.94 cfs from the record. The file
keeps the GageStats values, labeled "regression estimate", beside the values
USGS computed from records, labeled "gage record", and the one computed here.

**Limits.**
- A record of 10 to 20 years may hold no severe drought, or more than its
  share. `short_record` marks these gages.
- No test for trends is made. The report found that low flows at many gages
  in northern Missouri have risen over the decades, and it also gives values
  for a shorter, trend-free period. The whole-record value used here is the
  lower of the two at 89 of the 133 gages that have both.
- Below a dam the lowest flows are set by how the dam is run, not by chance,
  so the 7Q10 describes the years since the dam and holds only while it is
  run the same way.
- Wastewater flows, town reservoirs and withdrawals also change low flows.
  They are part of the record; no correction is made.

### Between a gage and the site

**A gage at the point.** A gage within 0.1 river mile of the site, on its river,
is used as it is. The two drainage areas are not compared: the water it measures
is the water at the site, whatever number each was given for its land. At the
Bonhomme Creek gage near Clarkson Valley the land measured at the site is 1.05
times the gage's own number, and the value is still the gage's 0.271 cfs.

**A gage at a spring.** Three of Missouri's biggest springs have a USGS gage at the spring:
Bennett Spring (06923500), Greer Spring (07071000) and Big Spring (07067500).
Two things are different there. NLDI lists surface water sites only, and USGS
files these as springs, so its lists never have them; the survey finds them in
the hub's own gage file, when the traced line passes them and the stream has the
spring's name ("Bennett Spring Branch") or none. And a spring's water comes from
underground, so the land above it says nothing of its flow: 42.5 square miles at
Bennett Spring give 0.44 cfs in StreamStats, where the gage's 7Q10 is 72.4 cfs,
and 2.8 at Greer Spring give 0.38 cfs, where the gage's is 135. So a spring's
gage is used as it is at the spring and below it on the spring's own stream, no
areas are compared, and it is not used above the spring. In January 2027 all 229
active Missouri gages in the hub were looked up in NLDI: these three were
missing, and five more (New Madrid and four small streams in St. Louis County)
were there without a place on the stream network, so no trace lists them either.

**A gage at the point that can't be placed.** When a gage with a low flow stands
within 0.1 mile of the site and nothing shows whether it is on the site's stream,
the report names it, gives its own low flow, and gives no StreamStats estimate.

**Which gage, away from the point.** The nearest one by river miles, upstream or
downstream, that passes three tests, on every river:

1. It is on the site's own stream. The river trace upstream follows only the
   main stem, so a gage found there passes. A gage found downstream passes only
   if the site's reach is on the main stem above that gage; the USGS stream
   network service (NLDI) is asked. If it is not, the site is on a side stream
   and the gage measures a different river. Without this test a creek of 2.4
   square miles north of Jefferson City (38.625, -92.165) would be given the
   Missouri River's 17,500 cfs, where StreamStats estimates 0.002 cfs.
2. No large dam (10,000 acre-feet of storage or more) is between the two.
3. The ratio R, the site's drainage area divided by the gage's, is from 0.4 to
   1.5, the range the report supports. On a regulated river a gage with no
   drainage area on record still counts, because its value is not scaled.

When the nearest gage fails one of these, or has under 10 years of record, and
StreamStats has an estimate, page one says which it was. Appendix B2 gives the
reason for every gage on the river that was not used.

**A basin outside the equation's range.** USGS calls the error of such an
estimate unknown, so the report gives no percent for it and page one's bold
answer is that the low flow is not known; the estimate stands below it as a fact,
with the range the equation was made for. Appendix B2 quotes USGS's own note.

**From one gage.** On an unregulated stream the value is the gage's 7Q10 times R
(the report's equation 1); with R from 0.97 to 1.03 it is the gage's as it is. On
a river regulated by dams it is the gage's 7Q10 as it is, because the dams set
the flow.

**Between two gages.** When the site has a gage above it and one below it, no
large dam controls the river or parts them from the site, the site's land is
between theirs and at least one passes test 3, the value is on the line between
the two gages' values, with flow and land both on a log scale:
Q = Qa x (Qb / Qa)^(log(A / Aa) / log(Ab / Aa)), where a is the gage above and b
the one below. (Where the upper gage's value is 0, the line is straight.) This is
the report's curve, drawn through the two nearest gages with their records
through 2026. Where the lower gage has the smaller value, water leaves the river
somewhere between them, nothing says where, and the nearest gage is scaled
instead.

The report's own 28 curves are not used. They were fitted to records that end in
March 2010, and most are printed with one significant figure. At the 43 working
gages they were fitted to, the middle error against today's file is 15%. But at 9
gages they were not fitted to, it is 64%, and 3 of the 9 are within a factor of
2; the survey's rule, with each of those gages left out, gives 55% and 5 of 9. On
the Jacks Fork near Mountain View the curve gives 3.5 cfs, where the gage's
record gives 18.2.

**Big springs.** A big spring adds its water in one place, and the land around the
river says nothing of it. `analysis/springs.py` lists the six Missouri springs
with a 7Q10 in the report's table 11, and where each one's water joins its river.
Bennett, Greer and Big Spring have working gages. Maramec (60.6 cfs), Alley (58.7)
and Round Spring (12.6) had gages until 1986, 1979 and 1979; their values were
worked out from those records with the steps above and equal the report's. A
spring's 7Q10 is never scaled: it is taken out of the value of a gage below it
before the scaling, and added back whole when the spring joins above the site. A
gage below a spring is never carried alone to a site above it.

Above Greer Spring the only working gage on the Eleven Point River is at Bardley,
below the spring. So the closed gage near Thomasville (07070500, 1951 to 1976, 4.28
cfs) is used there as well. The report's table 13 shows what happens without it:
scaled from Bardley, the value at Thomasville is 91 cfs, and from the regional
equation 63. Checks with real points (January 1, 2027):

| Point | Land that drains to it, sq mi | Gages, cfs (sq mi) | Without the springs rule, cfs | With it, cfs | To compare |
|---|---|---|---|---|---|
| Eleven Point River above Greer Spring (36.8068, -91.3886) | 392 | Thomasville 4.28 (361), Bardley 206 (793); Greer Spring 135 left out | 102 | 5.7 | the report's curve gives about 8 |
| Niangua River below Bennett Spring (37.74727, -92.85743) | 450 | Windyville 17.1 (377), above Lake Niangua 125 (522); Bennett Spring 72.4 added | 20 | 104 | the two gages and the spring |
| Current River below Big Spring (36.9324, -90.9472) | 1,715 | Van Buren 570 (1,667); Big Spring 263 added | 570 | 849 | Doniphan, farther down, 999 |
| Jacks Fork below Alley Spring (37.1573, -91.4015) | 340 | Alley Spring gage 34.2 (298), Eminence 96.4 (398); Alley Spring 58.7 added | 39 | 94 | Eminence, 3.3 miles down, 96.4 |

Springs with no 7Q10 in the report (Ha Ha Tonka Spring, for example) are not
counted, which is one reason for the caution below.

**How far off it is.** The report made 86 comparisons of a scaled value with the
gage's own, with R from 0.4 to 1.5: the middle error is 26.6% (table 14), and a
quarter are off by more than 59% (from table 13). The survey's own rule was
tried on January 1, 2027 at every working gage that has another on its river and a
7Q10 of 0.1 cfs or more, with that gage left out: at 40 Missouri gages the middle
error is 43%, and 22 of them are within a factor of 2; at all 70 it is 48%. (The next
gage is often farther away there than the one the survey would use.) So with
every value worked out like this page one says "Half of such values are off by over
43%", and Appendix B2 says where that was tested. The percents it gives with
StreamStats values are standard errors, which about two values in three stay inside.
They are another measure, so a 43% here and a 51% there do not rank the two.
When the gage is more than a mile away and a spring or losing stream is mapped in
the search radius, it adds which way the value can be wrong.

**When two gages disagree.** When the value comes from one gage, the next gage that
passes the three tests is carried to the site too. If the two differ by more than
a factor of 2, and either is 0.1 cfs or more, both are given, on page one and in
Appendix B2. On the Niangua River near Camdenton (37.9793, -92.7765) the gage at
Tunnel Dam, a hydroelectric dam, gives 33 cfs, and the gage above Lake Niangua 158.

**The site's drainage area.** NLDI cuts streams into reaches, each from one
meeting of streams to the next, and outlines the land that drains to a reach's
lower end. A reach can gain a lot of land on the way, so the area at the lower
end is not the site's. Three numbers are worked out:

- bottom: the area at the lower end of the site's reach.
- top: the areas of the reaches that meet at its upper end, added up; 0 where
  the stream begins. If they add up to more than 1.05 times bottom, they are
  channels around an island that share their land, and the larger one is used.
- site: top + s x (bottom - top), where s is how far along the reach the site
  is, from 0 at the upper end to 1 at the lower.

Where StreamStats has drawn the basin at the site, its area is used instead of
this estimate. At 19 places tried in December 2026 whose estimate was over 0.1
square mile, StreamStats' area was 0.70 to 1.15 times the estimate. Example:
the reach of Brush Creek at 39.0404, -94.588 in Kansas City has 12.2 square miles
at its top and 23.7 at its bottom. The estimate for the site is 17.3 and
StreamStats draws 14.8. The gage at Ward Parkway has 12.2, so R is 1.21, not the
1.94 that the reach's lower end would give. Above 1,000 square miles one reach
gains too little to matter, and bottom is used for all three.

**On a side channel.** NLDI can put a point on a side channel of its river, as
it does at the Castor River gage at Zalma: the land it measures there is the
channel's 2 square miles, not the river's 423. Then the areas are not compared.
A gage on the river within a mile is used as it is, and StreamStats is not
asked, because it would estimate the channel.

**Below a large dam with no such gage** the survey gives no low flow. USGS left
gages below dams out when it made the regional equations (page 3) and limits
the equations to streams that people barely change (page 24), so their answer
is not this river's low flow. The rule applies when the river trace finds a dam
of 10,000 acre-feet of storage or more upstream of the site, or within 0.1
river mile of it, or when a gage upstream on the same river is on the
`regulated_rivers` list. The report names the dam. The StreamStats number stays in
the appendix, labeled as the estimate with no dam upstream. Where a gage below a
dam allows a check (January 1, 2027):

| Place | StreamStats, cfs | From the gage's record since the dam, cfs |
|---|---|---|
| East Fork Little Chariton River near Macon, below Long Branch Dam | 0.079 | 1.88 |
| Little Platte River at Smithville, below Smithville Dam | 0.204 | 3.47 |
| Salt River near Center, below Clarence Cannon Dam | 14.1 | 32.9 |
| Sac River at Highway J, below Stockton Dam | 38 | 44.4 |

There is no exception where the dam holds back only part of the basin: what a
dam lets out can be many times the stream's natural low flow, so the dam's share
of the land does not limit the error. Examples without a gage: the White River
at Branson (36.6425, -93.2130), 9.3 river miles below Table Rock Dam, where
StreamStats gives 247 cfs, and the stream just below Thomas Hill Reservoir Dam
(39.5495, -92.6445), where it gives 0.135 cfs. The trace does not see a dam
farther upstream than it reaches, or one on a side stream more than half a mile
from the river, so the report also says with every StreamStats estimate that it
assumes no large dam upstream.

### On a stream without a gage (`liveStreamStatsLowFlow` in `site/js/data.js`)

The page asks the USGS StreamStats services when the survey runs, and only
when no gage can stand for the site (`needs_estimate()` in
`analysis/low_flow.py`), or when one can but the site's reach gains more than a
quarter of its land along the way, so that the site's own area has to be
measured (never at a gage or below a gaged spring, where no areas are compared).
It waits 2 minutes at most. If there is no answer, the report says so
and gives no value. The services draw
the drainage basin, measure it, and work out the report's equation (table 16)
for its region. A is the drainage area in square miles, L the longest flow
path in miles, and V the streamflow-variability index, from a USGS map grid:

| Region | 7Q10, cfs | Standard error | Range the equation covers |
|---|---|---|---|
| 1, Central Lowlands | 0.057 x A^2.379 x L^-1.554 x e^(-6.650 V) | 81% | A 0.34 to 4,316; L 1.28 to 268; V 0.377 to 1.026 |
| 2, Ozark Plateaus | 2.197 x A^1.244 x e^(-10.807 V) | 51% | A 0.21 to 7,372; V 0.273 to 0.925 |
| 3, Mississippi Alluvial Plain | 8.182 x A^0.989 x e^(-11.228 V) | 74% | A 120 to 2,372; V 0.33 to 0.84 |

A basin in two regions gets the average of the two results, weighted by the
share of the basin in each.

To redo it: open https://streamstats.usgs.gov/ss/, choose Missouri, zoom in to
the point the survey used (`point` in the result), delineate the basin, choose
Low-Flow Statistics, and read "7 Day 10 Year Low Flow". The survey uses the
same services as that website.

**Checks the page makes.** The point is moved onto the stream the river trace
found, then onto StreamStats' own stream grid. The basin StreamStats draws there
must be at least 0.8 times top, at least half of site, and at most 1.25 times
bottom, in the terms of "The site's drainage area" above. Without this check, a
point beside a large river can fall on a small side stream: in testing, a point
near the Meramec River gage at Eureka got a basin of half a square mile instead
of 3,788. The second limit does the same where a stream begins and top is 0:
in Sullivan County (40.05, -93.10) the grid point nearest the stream drains 0.04
square mile of hillside, and the next, 9 meters from the stream, drains the
stream's 0.63. Up to four points on StreamStats' streams within 200 meters are
tried: first those within 60 meters of the traced line, then the others, nearest
first in each group, with points less than 5 meters apart counted once. If none
fits, no estimate is given. That happened on the Current River at Van Buren
(36.992, -91.008), where the two stream maps put the river in different places;
the river has a gage.

**Where it does not apply.**
- Streams changed by dams, diversions or wastewater. The equations were made
  from gages with little of any of these, and StreamStats does not check for
  them. "Below a large dam", above, says what the survey does.
- The Missouri River and parts of the Osage, Chariton and Nodaway Rivers, where
  USGS warns that the basin reaches beyond its Missouri data, and places
  outside Missouri.
- Springs. The equations see only the land, so beside a large spring they can be
  more than 100 times too low ("A gage at a spring", above). The report gives a caution with
  every estimate that has a mapped spring or losing stream in the search radius.
- Losing streams, which lose water into the ground. The report names Logan
  Creek and a gage in the Eleven Point River basin where its equations are
  too high, and says losing streams are hard to allow for (page 19).
- Results below 0.1 cfs, the floor used when the equations were made. They
  mean only "less than 0.1 cfs".
- In Region 1, StreamStats measures the longest flow path differently than the
  report did. USGS says its estimates there average 1.66% below the published
  ones, with some as much as 31.9% below.

## 5. River profile (`analysis/flow.py`)

Everything found on the traced river by signed river mile: negative
upstream of the site, positive downstream, the site at 0. Streamgages,
dams and power plants come from the river trace (step 3 of the survey).
Lakes are added when their dam (the location in `lakes.geojson` or
`corps_reservoirs.json`) lies within 1 mile of the traced line and within
the trace distance; a lake listed in both files is shown once.

## 6. Drought declarations (`analysis/declarations.py`)

§ 640.406.12 reads:

> "Whenever a state of emergency is declared by the governor under section 44.100 for all or any part of the state, based on drought conditions, the department shall reevaluate any existing water exportation permit."

A U.S. Drought Monitor category is a weekly map, so the two are shown side
by side and never merged. From
`drought_declarations.json`, the survey lists every order in force on the
file's data date (signed on or before it and not yet expired, unless the
file marks it expired) that names the site's county or the whole state,
with the column "Order's text declares a state of emergency citing section
44.100" (Yes, No, or "Not verified in the record"), a fact a person
recorded from each order's text. For context it also lists the five most
recent orders in the file that named the county, whatever their status.

## 7. The older Python drawdown screening (`analysis/drawdown.py`), no longer used by the survey

**Not used by the survey.** Since December 30, 2026 the survey no longer
asks Python for this screening and never draws it (DEC-86): section 5
uses the drawdown engine shared with the Drawdown tab, whose method is in
[METHODS_DRAWDOWN.md](METHODS_DRAWDOWN.md). The code and its tests stay in
`analysis/`, so this section still describes what they do.

**Label everywhere it appeared:** "Screening estimate with assumed aquifer
values; not a finding". It is off unless a request turns it on.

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
| Distance to the river, low end | measured from the site to the river's center line in the hub's rivers file | measured |
| Distance to the river, high end | the measured distance plus 1,800 ft, standing in for a river bed that passes water slowly | assumed |
| Any other aquifer | no values on file; the screening reads "not available" unless transmissivity and storativity are entered | entered |

The river distance is measured on the hub's simplified river line
(`rivers.geojson`, simplified for a statewide map to keep its shape within
about 100 m). At the Clay County test site it is 842 ft; the full national
line (National Hydrography Dataset, medium resolution, unsimplified) gives
about 750 ft. The high end of the range (measured plus 1,800 ft) covers
that difference.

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
the river's level fixed. A record whose straight line from the site
crosses any other channel in the hub's rivers file (stream order 5 and
larger, old channels included, such as the Old Channel Missouri River
that the Clay-Jackson county line follows) keeps its estimate, and its row
says: "A river channel lies between the site and this well; the estimate
does not account for it; staff check". At the Clay County test site the
nearest record (0.49 mile west-southwest) is one. Water above the bottom =
depth less water level, both from the drilling record (not today's level),
when both are recorded.

**Rings of equal drop (plan view):** 4, 2, 1 and 0.5 ft, for the high end
of the range. Each ring is traced along 120 rays from the site; on each ray
the distance where the drop falls to the ring's value is found by stepping
out 25% at a time and then halving the gap 30 times. A ray stops where it
first reaches the river's center line or leaves the mapped alluvium that
holds the site (the valley wall), so rings are cut at the river and
stopped at the valley wall. Because each ray stops at its first crossing,
alluvium reached only around a bend is left out. Rings are in miles east
(x) and north (y) of the site. They are a screening estimate, not an
impact zone.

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

One card per item: § 640.406.2(1), .2(2), .3, .4(1) to .4(7), .5(1), .7
(only with several withdrawal points), .9 and .12, in that order. Each card holds the statute's exact words (copied from the
statute; the tests compare them character for character with a saved
copy, `analysis/tests/fixtures/wpa_640_406_quotes.txt`), a plain heading,
facts taken from the report's sections (each linked to its section), and
one of three fixed statuses: "public facts" (shown as "Public facts in
this report"), "not in public data" (.2(2), .4(2), .4(4), .4(5), .9: information an
applicant or staff would supply) and "staff determination" (.4(6), .5(1)). The
status is fixed by the item, never by the facts, and no card is rated,
scored or colored. Above the .4(1) card the page shows the statute's
lead-in to the seven conditions, quoted exactly (the result's
`evidence_intro`):

> "The director shall review each water exportation permit application and all supporting materials to ensure all the following conditions have been met prior to accepting a water exportation permit application for public comment and review by the commission:"

## 9. Saved review package (`analysis/review.py`)

`build_package(scenario, result, app_version)` makes a small JSON record:
the scenario exactly as entered, the date of every data file the survey
read (`result["data_dates"]`: each file's data date, else the day it was
retrieved; grid layers by their index), the app and engine versions, and a
summary of key facts (`summary_of`). `diff(old_package, new_result)` runs
the same summary on a new result and lists every data date and key fact,
before and after, with `changed` true or false. A fact present on only one
side reads "not available" on the other.

## 10. The drawdown section, the review packet and the run receipt

- **Section 5, drawdown** (`site/js/survey-drawdown.js`): runs Drawdown's
  engine on the survey's main withdrawal point, amount and days, and shows
  the worst case (low transmissivity), the central value with its range,
  the evidence rating and whether a site test is needed. The method is in
  [METHODS_DRAWDOWN.md](METHODS_DRAWDOWN.md); the fields are in
  `docs/SURVEY_CONTRACT.md`, section 7.
- **Review packet and run receipt** (`site/js/survey-packet.js` and
  `site/packet/`): the run receipt is the run itself (the scenario as
  entered, the key facts of section 9, the data dates, the engine and
  values versions and the sources) in a link, with a check number, made and
  read in the browser. "Re-check with today's data" runs the same scenario
  again and compares the two runs item by item: results at 3 significant
  figures (the precision shown), whole numbers, words, dates and versions
  exactly, and a value missing from one run counts as a change.

## 11. Lakes: bad readings and lakes that do not answer (`pipeline/sources/lakes.py`)

Percent full, its look-backs and the lake charts come from the Corps of
Engineers' hourly readings. These rules keep a bad reading or an outage
from changing a lake's numbers. They apply to the 15 lakes in
`lakes.geojson` and the groups made of them, not to the Upper Missouri River
reservoirs (only the last paragraph is about those).

**What percent full measures.** The water in a lake's conservation pool as a
percent of that pool's size, both from the Corps. Water below the pool and
flood storage above it are left out, so the acre-feet on Lakes and Lake groups
are not all the water in a lake. Three things to know when reading it:

- *Pomme de Terre Lake reads about 92 percent at the top of its pool*, not
  100. The storage the Corps reports with the lake at that level is about 92
  percent of the pool size it publishes.
- *Wappapello Lake has one pool size here, the winter one* (top at 354.74
  feet), because that is all the Corps' data service gives. The St. Louis
  District keeps the lake at 359.74 feet from about May to mid-December
  (Wappapello Shoreline Management Plan, 2020, section 3.4; news release
  18-004), so in those months it reads 100 percent, with water in its
  flood pool, when it is at its normal level.
- *Four lakes have a larger pool in summer*: Table Rock, Bull Shoals, Norfork
  and Clearwater. Each day is measured against that day's pool. The same day a
  year ago had the same pool, but 3 or 6 months ago it can have been another.

Lake of the Ozarks and Lake Taneycomo are in no total, because their storage is
not published.

**Readings left out.** The reading before is used instead, or for a past
day the day's last good one. The limits come from the 15 lakes' own readings
of the 400 days to December 31, 2026.

- *A level* outside 200 to 2,000 feet above sea level, or more than 5 feet
  from the last good level for each hour between them. The fastest real
  change was 3.3 feet in an hour (Clearwater Lake, in the flood of July 10,
  2026).
- *Storage* of 0 or less.
- *Storage that does not fit the level*: more than 2 percent off what the
  lake usually holds at that level. "Usually" is the median of the lake's own
  storage readings of the last 400 days at that level, by tenth of a foot,
  one reading a day, at levels it stood at on 3 days or more. The Corps works
  storage out from the level, so good readings at one level agree closely. At
  a level with fewer days, storage may be no more than 2 percent under what
  the lake usually holds at the nearest lower level, or over what it holds at
  the nearest higher one. Example: on October 28 to 31, 2026, Truman Lake's
  storage read about 8 percent low at a level that had not changed, and its
  chart showed a drop that did not happen.
- *Storage that cannot be compared in full*, because there is no level
  reading beside it or the lake has been at that level on fewer than 3 days:
  more than 10 percent of the conservation pool from the last good reading,
  for each day between them (and for a shorter time). The fastest real change
  below the top of a pool was 6.7 percent in a day.

**When the Corps changes a lake's storage table**, new readings do not fit
the old ones at the same level. If no storage reading of the last 10 days
fits, all of the lake's readings are used as sent. Until then, and at each
level until the lake has been there on more days under the new table than
under the old, readings are left out: the chart misses days, and the percent
full can be some days old. It always shows its own date, and the lake is
marked "Stale" when that is over 2 days ago. The run's log counts the
readings left out at each lake, so a person can see it.

**A lake at or above the top of its conservation pool is 100 percent full**
even when its storage reads a little low (Truman Lake's read 95 to 97 percent
on December 10 to 16, 2026, with the lake above the top). Three things must
be true, so that a bad level cannot fill a lake: the level is at or above the
top at this reading and the one before, the storage reading is at least 90
percent of the pool, and the lake's usual storage with the level at the top is
within 2 percent of full. At Pomme de Terre Lake it is not: the Corps' storage
at the top of that pool is about 92 percent of its published size, so the lake
keeps the percent its storage gives. A lake that has not been at the top on 3
days of the last 400 is also judged by its storage alone.

**A lake that does not answer** keeps its last readings, their dates and its
chart for up to 10 days. Its status is worked out from the date of its percent
full, or of its level if it has no percent full ("Stale" after 2 days). After
10 days its level and percent full read "not available"; the chart stays. If
only its storage is missing that long, the lake shows its level and a chart of
its level. The charts are not kept in the repository. If the last chart is not
at hand on a run, the lake still keeps its readings, its chart is empty, and
its look-backs are those of the last file until they are more than 3 days off.
The same goes for a lake whose answer ends before its last reading: the newer
one stays, and the chart gets the days it lacks from the last chart.

**A pool that changes size** by more than 5 percent from one file to the next,
for the same day, is taken for an error in the published limits, because it
would move the lake, its past and every total it is in. The lake then keeps its
last percent full in the same way, and the run gives a warning. If the Corps
did change the pool, the new size is used once that last reading is over 10
days old. (The summer pools above are not affected: the same day is compared.)

**A group of lakes** keeps its last total and that total's date when the
lakes that did not answer hold over 10 percent of its capacity, also for up
to 10 days. After that it counts only the lakes with a percent full, and its
look-backs count the same lakes. The date of `lake_groups.json` is the
statewide total's own, so a total kept from an earlier day carries that day.
The Lakes and Lake groups tabs give such a total its own day, count its earlier
readings back from that day, and say that no newer one is available. A group
that is only late (its lakes answered, but their newest storage readings are
some days old) is also given its own day; its look-backs, like every other
group's, count back from the date of `lakes.geojson`.
With fewer than 8 lakes answering, no lake file is changed.

**The Upper Missouri River reservoirs** have a total only for a day all six
report. When one does not answer, the group keeps its last total, look-backs
and date for up to 10 days, like the other groups. After that it shows the
storage of the reservoirs that do report, and no percent.
