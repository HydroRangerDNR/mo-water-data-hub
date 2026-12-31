# Reproduction of the DNR county workbook

Made by `pipeline/drawdown_values/build_values.py` from the DNR county workbook, reviewed by Missouri Geological Survey staff (2026-12-30). Workbook SHA-256 `f1755cc1a970aaeef37d47e021550824229400bc78a45b7dfb02454172c1f721`; values version `mgs-2026-12-30.2`. Do not edit by hand.

Rules A to I were run on the workbook's own records for each of its 360 Aquifer Values rows, and our low, central and high T and S and evidence rating were compared with the workbook's (columns F to K and O), within 0.6 percent because the workbook rounds to three significant figures. The published values stay the workbook's; ours are the check.

- Matched: 66 rows (every value agrees).
- Differ: 110 rows (listed below with the reason).
- Untraced: 184 rows (nothing differs, but at least one value is written nowhere the rules can read; listed at the end).
- By part: T agrees in 219 rows, differs in 106, untraced in 35; S agrees in 99, differs in 3, untraced in 258; the rating agrees in 338 and differs in 22.
- T values: 760 worked out from records, 201 as stated (borrowed values the basis states), 119 untraced. S values: 304 from records, 122 as stated, 654 untraced.

## Rows that differ

| Row | What differs (workbook, then ours) | Why |
|---|---|---|
| Audrain\|Bedrock | T central 870 (ours 894) | The workbook's T central, 870, comes from this basis sentence: "Central value stays with the calibrated Audrain value (870)." Rules D and E, run on the inputs the row names, give 894. (Ours: Map reading, as the basis states it (PP 1305, OFR 84-245): 613 to 1,132, central 833. Median of 8 wells (rule D, step 2). 8 pump-tested wells; yield-and-drawdown estimates left out. Low and high: 10th and 90th percentiles of 8 wells (rule E).) |
| Audrain\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Barry\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Barton\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Bates\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Benton\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Benton\|St. Francois | T central 524 (ours 2,960); T high 1,350 (ours 2,960); rating 5 (ours 4) | The USGS Ozark model v1.1 gives a St. Francois Aquifer median of 2,960 for this county, so rule D uses it alone. The workbook does not use the model's St. Francois layer: it borrows the USGS median for 30 St. Francois wells (524). Rule E widens the range to cover the model median the central value rests on (2,960); without the model the high end is 1,353, the largest combined-aquifer public-well test in Iron County, as in the workbook. Rule C rates 4 because the USGS model has a St. Francois value for the county; the workbook does not use that layer and rates the borrowed value 5. |
| Boone\|Alluvial | T low 24,100 (ours 54,400); T central 58,000 (ours 58,450); T high 63,300 (ours 94,080) | The workbook leaves out three Pump Tests analyses (source P04) that rules A1 to A4 keep, because the county value stays with the published aquifer test. The workbook takes the median of 54,400, 58,000 and 63,300 (58,000); rule D takes their geometric mean (58,450). The workbook's T low, 24,100, comes from this basis sentence: "Reach report HA-340: assumed 24,100, S 0.15." Rules D and E, run on the inputs the row names, give 54,400. (Ours: Reach value from HA-340, as the basis states it: 24,100. Published aquifer test in the county (geometric mean of 3 reported values) (rule D, step 1). Low and high: full spread of 3 wells, widened to cover the other values given (rule E).) |
| Buchanan\|Alluvial | T low 29,400 (ours 30,840) | The workbook's T low, 29,400, comes from this basis sentence: "Reach report HA-336: tests of 29,400 and 33,400." Rules D and E, run on the inputs the row names, give 30,840. The basis also says: "The private well pump test (402 gpm) gave 30,842, which agrees; its aquifer is assumed from the T." (Ours: Reach value from HA-336, as the basis states it: 31,340. Published aquifer test in the county (rule D, step 1). Low and high: full spread of 1 well, widened to cover the other values given (rule E).) |
| Butler\|McNairy | T central 2,290 (ours 2,113) | Rule D step 4 blends the county's one well (2,293) with the regional value, here the median of the McNairy public-well tests in the other Bootheel counties (1,947), giving 2,113. The workbook uses the one well alone. |
| Camden\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Camden\|St. Francois | T central 524 (ours 5,380); T high 1,350 (ours 5,380); rating 5 (ours 4) | The USGS Ozark model v1.1 gives a St. Francois Aquifer median of 5,380 for this county, so rule D uses it alone. The workbook does not use the model's St. Francois layer: it borrows the USGS median for 30 St. Francois wells (524). Rule E widens the range to cover the model median the central value rests on (5,380); without the model the high end is 1,353, the largest combined-aquifer public-well test in Iron County, as in the workbook. Rule C rates 4 because the USGS model has a St. Francois value for the county; the workbook does not use that layer and rates the borrowed value 5. |
| Cape Girardeau\|Alluvial | T low 8,000 (ours 67,100) | The workbook's T low, 8,000, comes from this basis sentence: "The low end stays at the USGS regional 8,000 for sites away from the well field." Rules D and E, run on the inputs the row names, give 67,100. The basis also says: "Wells are 63 to 123 ft deep and treated here as alluvial; the MoDNR layer lists three of them as Ozark." (Ours: Median of 4 wells (rule D, step 2). 4 pump-tested wells; yield-and-drawdown estimates left out. Low and high: full spread of 4 wells (rule E).) |
| Carter\|Bedrock | T high 279 (ours 269); S central 0.015 (ours 0.022) | The workbook takes the middle of a well's repeat analyses, where rule D uses their geometric mean. The basis says the central S is the USGS model's county median (0.022). The workbook writes 0.015 instead, as it does in each of the three B2 rows where that median is above 0.015 (Carter 0.022, Oregon 0.019, Ripley 0.044); the basis does not state this cap. |
| Carter\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Cass\|Bedrock | T central 1 (ours 59.4); T high 27 (ours 3,532); rating 5 (ours 3) | The workbook leaves out one Pump Tests analysis (source P02) that rules A1 to A4 keep, because its aquifer is not recorded; with that, rule C also gives the workbook's rating (5). |
| Cass\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Cedar\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Chariton\|Alluvial | T central 32,000 (ours 24,100) | The workbook's T central, 32,000, comes from this basis sentence: "Glasgow floodplain study just downstream: 32,000 to 52,500." Rules D and E, run on the inputs the row names, give 24,100. (Ours: Reach value from HA-340, as the basis states it: 24,100. No local well: the value read from USGS maps or a regional value (rule D, step 5). Not available: no wells and no model range (rule E).) |
| Chariton\|Tributary | T low 380 (ours 3,626); T high 7,020 (ours 6,159) | Rule E takes the 10th and 90th percentiles of the six Chariton wells (3,626 to 6,159). The workbook uses their full spread (3,472 to 7,024) and lowers the low end to 380, half the Mussel Fork test of 760 (the rule H range), so it covers that stream too. See T low: the workbook uses the full spread of the six wells, up to 7,024. |
| Christian\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Clark\|Alluvial | T high 88,400 (ours 80,000) | The workbook's T high, 88,400, comes from this basis sentence: "CPWSD 1 Well 3 (131 ft): two analyses of one test gave 20,353 and 88,358, so the result is uncertain." Rules D and E, run on the inputs the row names, give 80,000. (Ours: Geometric mean of the one well (42,407) and the regional or map value (36,100) (rule D, step 4). Low and high: full spread of 1 well, widened to cover the model range (rule E).) |
| Clark\|Buried valley | T low 4,410 (ours 240); T high 8,200 (ours 7,352) | Rule E widens the two Kahoka wells (6,014, the geometric mean of the first well's two analyses, and 7,352) to the northwest Missouri drift range, 240 to 3,600. The workbook's range runs from the published test's lower bound (more than 4,411) to the larger analysis of the first well (8,200); the northwest Missouri range is not county-specific. See T low: the workbook's high is one analysis of the first Kahoka well (8,200), not the well's average. |
| Clay\|Alluvial | T low 10,000 (ours 22,520); T high 79,700 (ours 28,100) | Rules D and E, run on the inputs the row names, give T low 22,520; the workbook's 10,000 is not stated in the basis. The workbook's T high, 79,700, comes from this basis sentence: "T up to 79,700 and Sy 0.15 to 0.2 (WRI 96-4250)." Rules D and E, run on the inputs the row names, give 28,100. (Ours: Reach value from HA-344, as the basis states it: 28,100. Geometric mean of the one well (22,522) and the regional or map value (28,100) (rule D, step 4). Low and high: full spread of 1 well, widened to cover the other values given (rule E).) |
| Cole\|Alluvial | T central 30,100 (ours 24,100) | The basis names two reach reports, HA-340 and HA-315, but states only HA-340's value (24,100), so rule D gives 24,100. The workbook's 30,100 is the arithmetic mean of 24,100 and HA-315's test of 36,100 (stated in other rows), which is also its high value. |
| Crawford\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Crawford\|St. Francois | T central 524 (ours 4,340); T high 1,350 (ours 4,340); rating 5 (ours 4) | The USGS Ozark model v1.1 gives a St. Francois Aquifer median of 4,340 for this county, so rule D uses it alone. The workbook does not use the model's St. Francois layer: it borrows the USGS median for 30 St. Francois wells (524). Rule E widens the range to cover the model median the central value rests on (4,340); without the model the high end is 1,353, the largest combined-aquifer public-well test in Iron County, as in the workbook. Rule C rates 4 because the USGS model has a St. Francois value for the county; the workbook does not use that layer and rates the borrowed value 5. |
| Dade\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Dallas\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| DeKalb\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Dent\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Dent\|St. Francois | T central 524 (ours 4,970); T high 1,350 (ours 4,970); rating 5 (ours 4) | The USGS Ozark model v1.1 gives a St. Francois Aquifer median of 4,970 for this county, so rule D uses it alone. The workbook does not use the model's St. Francois layer: it borrows the USGS median for 30 St. Francois wells (524). Rule E widens the range to cover the model median the central value rests on (4,970); without the model the high end is 1,353, the largest combined-aquifer public-well test in Iron County, as in the workbook. Rule C rates 4 because the USGS model has a St. Francois value for the county; the workbook does not use that layer and rates the borrowed value 5. |
| Douglas\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Dunklin\|McNairy | T low 1,200 (ours 1,935); T high 5,800 (ours 2,403) | With 3 local wells rule E gives their own spread (1,935 to 2,403). The workbook keeps the McNairy regional range, 1,200 (WR-46 tests) to 5,800 (the largest Bootheel McNairy public-well test, 5,778). |
| Greene\|Bedrock | T central 2,480 (ours 2,887) | Rule D step 1 averages every published Greene County test by geometric mean: the 64-day Fulbright test (2,146 and 2,821) and the two short-term tests (3,974) give 2,887. The workbook keeps only the Fulbright test and takes the arithmetic mean of its two values (2,484, shown as 2,480); their geometric mean would be 2,460. |
| Greene\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Grundy\|Buried valley | T central 3,300 (ours 1,964); rating 5 (ours 3) | The workbook leaves out one Pump Tests analysis (source P03) that rules A1 to A4 keep, because its aquifer is not recorded; with that, rule C also gives the workbook's rating (5). |
| Harrison\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Henry\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Hickory\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Holt\|Alluvial | T central 29,400 (ours 11,410) | Rule D step 1 averages both published Holt values, the Squaw Creek test (29,400) and the Forest City estimates (2,900 to 17,400), by geometric mean: 11,410. The workbook uses the Squaw Creek test alone. |
| Howard\|Alluvial | T low 24,100 (ours 32,000); T central 32,000 (ours 40,990); rating 3 (ours 1) | Published Values lists the Glasgow study under "Saline and Howard (Glasgow)", so rule C counts it as a published test in Howard County (rating 1) and rule D step 1 averages its two values (32,000 and 52,500: 40,990). The workbook counts the study for Saline only, rates Howard 3 and uses the Glasgow low value, 32,000, as the central value. The workbook's low, 24,100, is the HA-340 reach value; rule E, from the Glasgow study alone, gives 32,000. |
| Howell\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Iron\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Jackson\|Alluvial | T low 10,000 (ours 1,900); T central 64,800 (ours 13,170) | Rule D step 1 averages the county's published studies by geometric mean (Kansas City 10,000 and 16,000, Sugar Creek 64,800, Atherton 1,900 and 20,100: 13,170), and rule E covers their lowest value, 1,900. The workbook takes the median of seven sites, the three Tri-County wells and the earlier Kansas City, Sugar Creek and Atherton studies; that median is the Sugar Creek study, 64,800. Its low end is the Kansas City value, 10,000. See T central: the workbook's low is the Kansas City study value, 10,000; rule E covers Atherton's 1,900. |
| Jackson\|Buried valley | T low 1,600 (ours 240); T high 2,140 (ours 3,600) | With no local well, rule E takes the regional range, the northwest Missouri drift tests (240 to 3,600). The workbook uses the published Lake City range itself (1,604 to 2,139). |
| Jasper\|Bedrock | T high 6,840 (ours 6,336) | The workbook averages the repeat analyses of a well by the arithmetic mean, where rule D uses the geometric mean. |
| Jasper\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Jefferson\|St. Francois | T central 524 (ours 7,240); T high 1,350 (ours 7,240); rating 5 (ours 4) | The USGS Ozark model v1.1 gives a St. Francois Aquifer median of 7,240 for this county, so rule D uses it alone. The workbook does not use the model's St. Francois layer: it borrows the USGS median for 30 St. Francois wells (524). Rule E widens the range to cover the model median the central value rests on (7,240); without the model the high end is 1,353, the largest combined-aquifer public-well test in Iron County, as in the workbook. Rule C rates 4 because the USGS model has a St. Francois value for the county; the workbook does not use that layer and rates the borrowed value 5. |
| Johnson\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Knox\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Laclede\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Laclede\|St. Francois | T central 524 (ours 7,390); T high 1,350 (ours 7,390); rating 5 (ours 4) | The USGS Ozark model v1.1 gives a St. Francois Aquifer median of 7,390 for this county, so rule D uses it alone. The workbook does not use the model's St. Francois layer: it borrows the USGS median for 30 St. Francois wells (524). Rule E widens the range to cover the model median the central value rests on (7,390); without the model the high end is 1,353, the largest combined-aquifer public-well test in Iron County, as in the workbook. Rule C rates 4 because the USGS model has a St. Francois value for the county; the workbook does not use that layer and rates the borrowed value 5. |
| Lawrence\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Macon\|Upland drift | rating 2 (ours 5) | The WRI 85-4102 drift tests were made in Macon, Randolph, Chariton Counties. The workbook counts them as local wells for Macon and Randolph (rating 2); the Published Values sheet gives no count by county, so rule C has no local wells to count. |
| Madison\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Maries\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| McDonald\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Miller\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Monroe\|Bedrock | T central 820 (ours 838) | Rules D and E, run on the inputs the row names, give T central 838; the workbook's 820 is not stated in the basis. (Ours: Map reading, as the basis states it (PP 1305, OFR 84-245): 780 to 900, central 838. No local well: the value read from USGS maps or a regional value (rule D, step 5). Low and high: the model range (no local well) (rule E).) |
| Monroe\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Montgomery\|Alluvial | T central 20,000 (ours 36,100) | The workbook's T central, 20,000, comes from this basis sentence: "Hermann site in adjoining Warren County: 480 to 20,100." Rules D and E, run on the inputs the row names, give 36,100. (Ours: Reach value from HA-315, as the basis states it: 36,100. No local well: the value read from USGS maps or a regional value (rule D, step 5). Not available: no wells and no model range (rule E).) |
| Morgan\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Morgan\|St. Francois | T central 524 (ours 3,570); T high 1,350 (ours 3,570); rating 5 (ours 4) | The USGS Ozark model v1.1 gives a St. Francois Aquifer median of 3,570 for this county, so rule D uses it alone. The workbook does not use the model's St. Francois layer: it borrows the USGS median for 30 St. Francois wells (524). Rule E widens the range to cover the model median the central value rests on (3,570); without the model the high end is 1,353, the largest combined-aquifer public-well test in Iron County, as in the workbook. Rule C rates 4 because the USGS model has a St. Francois value for the county; the workbook does not use that layer and rates the borrowed value 5. |
| New Madrid\|Alluvial | T low 48,000 (ours 8,158) | Rules A1 to A4 keep the county's one yield-and-drawdown estimate (8,158), so rule E covers it. The workbook leaves it out because the county value stays with the published aquifer tests; its low, 48,000, is not stated in the basis. |
| New Madrid\|McNairy | T central 5,780 (ours 3,354) | Rule D step 4 blends the county's one well (5,778) with the regional value, here the median of the McNairy public-well tests in the other Bootheel counties (1,947), giving 3,354. The workbook uses the one well alone. |
| New Madrid\|Wilcox | T central 15,000 (ours 5,097); rating 5 (ours 3) | Rules D and C use the county's two Wilcox public-well records (rule B2: 13,050 and 1,990): geometric mean 5,097, rating 3. The workbook does not use them for the central value or the rating; it keeps the USGS expected value (15,000), rates 5, and uses the lower record only as the low end. |
| Newton\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Oregon\|Bedrock | T central 207 (ours 252); T high 14,100 (ours 4,902); S central 0.015 (ours 0.019); rating 3 (ours 2) | The workbook leaves out one public-well record that rules A1 to A4 keep, because the workbook replaces it with a pump test of the same well, which rule A4's name match does not pair with it; with that, rule C also gives the workbook's rating (3). The basis says the central S is the USGS model's county median (0.019). The workbook writes 0.015 instead, as it does in each of the three B2 rows where that median is above 0.015 (Carter 0.022, Oregon 0.019, Ripley 0.044); the basis does not state this cap. |
| Oregon\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Osage\|Bedrock | T low 984 (ours 1,063); T central 1,370 (ours 1,761); T high 3,020 (ours 5,880); rating 3 (ours 2) | The workbook leaves out one Pump Tests analysis (source P04) that rules A1 to A4 keep, because its airline may have been read in psi; the workbook's range also reaches 984 ft²/day (the lower Ozark median), where rule E widens one or two wells only to the model range; with that, rule C also gives the workbook's rating (3). |
| Ozark\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Pemiscot\|Alluvial | T low 32,000 (ours 15,000); T central 40,000 (ours 39,190); T high 48,000 (ours 54,000) | The workbook takes the arithmetic mean of 48,000 and 32,000 (40,000); rule D takes their geometric mean (39,190). The workbook's T low, 32,000, comes from this basis sentence: "Luckey sites 5 and 6: T 48,000 with S 0.0020, and 32,000 with S 0.0001 (Delta Center, 16 observation wells)." Rules D and E, run on the inputs the row names, give 15,000. The workbook's T high, 48,000, comes from this basis sentence: "Luckey sites 5 and 6: T 48,000 with S 0.0020, and 32,000 with S 0.0001 (Delta Center, 16 observation wells)." Rules D and E, run on the inputs the row names, give 54,000. (Ours: Regional range of the nine-site Bootheel program: 15,000 to 54,000 (Published Values, R11). Published aquifer test in the county (geometric mean of 2 reported values) (rule D, step 1). Low and high: the model range (no local well) (rule E).) |
| Pettis\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Pettis\|St. Francois | T central 524 (ours 3,140); T high 1,350 (ours 3,140); rating 5 (ours 4) | The USGS Ozark model v1.1 gives a St. Francois Aquifer median of 3,140 for this county, so rule D uses it alone. The workbook does not use the model's St. Francois layer: it borrows the USGS median for 30 St. Francois wells (524). Rule E widens the range to cover the model median the central value rests on (3,140); without the model the high end is 1,353, the largest combined-aquifer public-well test in Iron County, as in the workbook. Rule C rates 4 because the USGS model has a St. Francois value for the county; the workbook does not use that layer and rates the borrowed value 5. |
| Phelps\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Phelps\|St. Francois | T central 524 (ours 7,530); T high 1,350 (ours 7,530); rating 5 (ours 4) | The USGS Ozark model v1.1 gives a St. Francois Aquifer median of 7,530 for this county, so rule D uses it alone. The workbook does not use the model's St. Francois layer: it borrows the USGS median for 30 St. Francois wells (524). Rule E widens the range to cover the model median the central value rests on (7,530); without the model the high end is 1,353, the largest combined-aquifer public-well test in Iron County, as in the workbook. Rule C rates 4 because the USGS model has a St. Francois value for the county; the workbook does not use that layer and rates the borrowed value 5. |
| Polk\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Pulaski\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Pulaski\|St. Francois | T central 524 (ours 10,700); T high 1,350 (ours 10,700); rating 5 (ours 4) | The USGS Ozark model v1.1 gives a St. Francois Aquifer median of 10,700 for this county, so rule D uses it alone. The workbook does not use the model's St. Francois layer: it borrows the USGS median for 30 St. Francois wells (524). Rule E widens the range to cover the model median the central value rests on (10,700); without the model the high end is 1,353, the largest combined-aquifer public-well test in Iron County, as in the workbook. Rule C rates 4 because the USGS model has a St. Francois value for the county; the workbook does not use that layer and rates the borrowed value 5. |
| Randolph\|Upland drift | rating 2 (ours 5) | The WRI 85-4102 drift tests were made in Macon, Randolph, Chariton Counties. The workbook counts them as local wells for Macon and Randolph (rating 2); the Published Values sheet gives no count by county, so rule C has no local wells to count. |
| Ray\|Alluvial | T central 28,100 (ours 10,370) | The workbook's T central, 28,100, comes from this basis sentence: "These include well losses, so the central value stays at the HA-344 assumption of 28,100." Rules D and E, run on the inputs the row names, give 10,370. (Ours: Reach value from HA-344, as the basis states it: 28,100. Median of 4 wells (rule D, step 2). 0 pump-tested and 4 yield-and-drawdown wells. Low and high: full spread of 4 wells (rule E).) |
| Reynolds\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Reynolds\|St. Francois | T central 524 (ours 2,980); T high 1,350 (ours 2,980); rating 5 (ours 4) | The USGS Ozark model v1.1 gives a St. Francois Aquifer median of 2,980 for this county, so rule D uses it alone. The workbook does not use the model's St. Francois layer: it borrows the USGS median for 30 St. Francois wells (524). Rule E widens the range to cover the model median the central value rests on (2,980); without the model the high end is 1,353, the largest combined-aquifer public-well test in Iron County, as in the workbook. Rule C rates 4 because the USGS model has a St. Francois value for the county; the workbook does not use that layer and rates the borrowed value 5. |
| Ripley\|Bedrock | S central 0.015 (ours 0.044) | The basis says the central S is the USGS model's county median (0.044, above the karst high run of 0.02). The workbook writes 0.015 instead, as it does in each of the three B2 rows where that median is above 0.015 (Carter 0.022, Oregon 0.019, Ripley 0.044); the basis does not state this cap. |
| Saline\|Alluvial | T low 24,100 (ours 32,000); T central 32,000 (ours 40,990) | Rule D step 1 averages the Glasgow study's two values (32,000 and 52,500) by geometric mean: 40,990. The workbook uses the low value, 32,000, as the central value and the HA-340 reach value, 24,100, as the low end. See T central: the workbook's low is the HA-340 reach value, 24,100. |
| Scotland\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Shannon\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Shelby\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| St. Charles\|Alluvial | T central 36,100 (ours 17,710) | Rule D step 1 averages every published St. Charles County test by geometric mean (36,000; 50,400 and 60,200; 900 near Femme Osage Slough): 17,710. The workbook keeps HA-315's value for the 1967 well-field test, 36,100 (Published Values gives that test as 36,000). |
| St. Clair\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| St. Francois\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| St. Louis\|Bedrock | T low 984 (ours 73); T central 4,100 (ours 519) | The workbook leaves out one Pump Tests analysis (source P03) that rules A1 to A4 keep, because it pumped 28 gpm with levels read only in 5 ft steps; the workbook's range also reaches 984 ft²/day (the lower Ozark median), where rule E widens one or two wells only to the model range. |
| St. Louis City\|Bedrock | rating 5 (ours 4) | Rule C rates 4 from the USGS model value for the county. The workbook rates 5, a placeholder; its basis notes: "Mineralized water at depth limits use; confirm the target zone first." |
| Ste. Genevieve\|St. Francois | T central 524 (ours 5,250); T high 1,350 (ours 5,250); rating 5 (ours 4) | The USGS Ozark model v1.1 gives a St. Francois Aquifer median of 5,250 for this county, so rule D uses it alone. The workbook does not use the model's St. Francois layer: it borrows the USGS median for 30 St. Francois wells (524). Rule E widens the range to cover the model median the central value rests on (5,250); without the model the high end is 1,353, the largest combined-aquifer public-well test in Iron County, as in the workbook. Rule C rates 4 because the USGS model has a St. Francois value for the county; the workbook does not use that layer and rates the borrowed value 5. |
| Stoddard\|Bedrock | T high 4,300 (ours 1,760) | Rule E widens the one well (1,014) to the model range, 626 to 1,760. The workbook's high, 4,300, is the yield-and-drawdown T of the county's Ozark public-well record, which the workbook and rule A4 both replace with the pump test of the same well. |
| Stoddard\|Alluvial | T central 17,500 (ours 17,320); T high 47,000 (ours 54,000) | The workbook takes the arithmetic mean of 20,000 and 15,000 (17,500); rule D takes their geometric mean (17,320). Rules D and E, run on the inputs the row names, give T high 54,000; the workbook's 47,000 is not stated in the basis. The basis also says: "The Nestle Purina Well 2 test (158 gpm) gave a much lower 2,777, now the low value." (Ours: Regional range of the nine-site Bootheel program: 15,000 to 54,000 (Published Values, R11). Published aquifer test in the county (geometric mean of 2 reported values) (rule D, step 1). Low and high: full spread of 1 well, widened to cover the model range (rule E).) |
| Stoddard\|McNairy | T high 5,800 (ours 1,565) | Rules D and E, run on the inputs the row names, give T high 1,565; the workbook's 5,800 is not stated in the basis. The basis also says: "HA-719 gives 1,500 near Crowley's Ridge to over 4,000 in Kentucky; high value kept at the regional figure." (Ours: Analog: median of the 4 McNairy public-well tests in other Bootheel counties (2,348); regional range 1,200 (WR-46 tests) to 5,778 (largest Bootheel McNairy public-well test). Median of 3 wells (rule D, step 2). 0 pump-tested and 3 yield-and-drawdown wells. Low and high: full spread of 3 wells (rule E).) |
| Stone\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Taney\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Texas\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Vernon\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Warren\|Alluvial | T central 20,000 (ours 3,106); T high 36,100 (ours 20,100) | Rule D step 1 averages the Hermann study's range (480 to 20,100) by geometric mean: 3,106. The workbook uses about the top of that range, 20,000, as the central value and the HA-315 test, 36,100, as the high end. See T central: the workbook's high is the HA-315 test, 36,100. |
| Washington\|Bedrock | T high 984 (ours 553) | The workbook's range also reaches 984 ft²/day (the lower Ozark median), where rule E widens one or two wells only to the model range. |
| Washington\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Washington\|St. Francois | T central 430 (ours 1,799); T high 1,350 (ours 9,180) | The USGS Ozark model v1.1 gives a St. Francois Aquifer median of 9,180 for this county, so rule D uses it. The workbook does not use the model's St. Francois layer: it borrows the USGS median for 30 St. Francois wells (524). Rule E widens the range to cover the model median the central value rests on (9,180); without the model the high end is 1,353, the largest combined-aquifer public-well test in Iron County, as in the workbook. |
| Wayne\|St. Francois | T central 524 (ours 7,040); T high 1,350 (ours 7,040); rating 5 (ours 4) | The USGS Ozark model v1.1 gives a St. Francois Aquifer median of 7,040 for this county, so rule D uses it alone. The workbook does not use the model's St. Francois layer: it borrows the USGS median for 30 St. Francois wells (524). Rule E widens the range to cover the model median the central value rests on (7,040); without the model the high end is 1,353, the largest combined-aquifer public-well test in Iron County, as in the workbook. Rule C rates 4 because the USGS model has a St. Francois value for the county; the workbook does not use that layer and rates the borrowed value 5. |
| Webster\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |
| Wright\|Bedrock | T central 513 (ours 517); T high 521 (ours 1,430) | The workbook leaves out one Pump Tests analysis (source P05) that rules A1 to A4 keep, because the sheet places the well outside the county. |
| Wright\|Alluvial | T low 500 (ours 560) | The placeholder's K 28 to 180 ft/day times about 20 ft gives 560 to 3,600; the workbook's low end, 500, is not that product, and the basis gives no other source. |

## Sheet counts

| What | Stated | Counted | Why |
|---|---|---|---|
| Pump Tests analyses (Pump Tests note) at Pump Tests!A2 | 635 | 635 | Agrees. |
| Pump Tests analyses (Start Here: Pump Tests) at Start Here!B45 | 634 | 635 | The sheet's last row, the St. Clair County test (source P06, its only row), is listed and not used; the count at Start Here!B45 was not raised when it was added. The values do not change: the row is not used. |

## Rows with untraced values

| Row | Untraced | Why |
|---|---|---|
| Adair\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Adair\|Alluvial | S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Adair\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Andrew\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Andrew\|Alluvial | S low, S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Andrew\|Tributary | S low, S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Andrew\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Atchison\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Atchison\|Alluvial | S low, S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Atchison\|Tributary | S low, S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Atchison\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Audrain\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Audrain\|Shallow Mississippian | S central | S is assumed in the basis, with no source. |
| Barry\|Bedrock | S low | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Barry\|Springfield Plateau | T low, T high | The Ozark Model by County sheet gives only the Springfield Plateau median, so the model's 10th and 90th percentiles the workbook uses cannot be read from it. |
| Barton\|Bedrock | S low | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Barton\|Springfield Plateau | T low, T high | The Ozark Model by County sheet gives only the Springfield Plateau median, so the model's 10th and 90th percentiles the workbook uses cannot be read from it. |
| Bates\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Benton\|Springfield Plateau | T low, T high, S low, S central, S high | The Ozark Model by County sheet gives only the Springfield Plateau median, so the model's 10th and 90th percentiles the workbook uses cannot be read from it. Not stated in the basis or in the Published Values rows of the sources it cites. |
| Bollinger\|Alluvial | T central, S low, S central, S high | The basis names the nine-site program but not its average. Other rows state it as 40,000; the 8 sites with a T on Published Values average 39,500. Not stated in the basis or in the Published Values rows of the sources it cites. |
| Boone\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Boone\|Shallow Mississippian | S low, S central, S high | S is assumed in the basis, with no source. |
| Buchanan\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Buchanan\|Tributary | S low, S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Buchanan\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Caldwell\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Caldwell\|Alluvial | S low, S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Caldwell\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Callaway\|Alluvial | T low, T high, S low, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Callaway\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Callaway\|Shallow Mississippian | S low, S central, S high | S is assumed in the basis, with no source. |
| Carroll\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Carroll\|Alluvial | T low, T high, S low, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Carroll\|Tributary | S low, S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Carroll\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Cedar\|Bedrock | S low | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Cedar\|Springfield Plateau | T low, T high | The Ozark Model by County sheet gives only the Springfield Plateau median, so the model's 10th and 90th percentiles the workbook uses cannot be read from it. |
| Chariton\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Chariton\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Christian\|Bedrock | S low | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Christian\|Springfield Plateau | T low, T high | The Ozark Model by County sheet gives only the Springfield Plateau median, so the model's 10th and 90th percentiles the workbook uses cannot be read from it. |
| Clark\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Clark\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Clay\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Clay\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Clinton\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Clinton\|Alluvial | S low, S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Clinton\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Cooper\|Bedrock | S low | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Cooper\|Alluvial | T high, S low, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Cooper\|Springfield Plateau | T low, T high | The Ozark Model by County sheet gives only the Springfield Plateau median, so the model's 10th and 90th percentiles the workbook uses cannot be read from it. |
| Dade\|Bedrock | S low | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Dade\|Springfield Plateau | T low, T high | The Ozark Model by County sheet gives only the Springfield Plateau median, so the model's 10th and 90th percentiles the workbook uses cannot be read from it. |
| Daviess\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Daviess\|Alluvial | S low, S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Daviess\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| DeKalb\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| DeKalb\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Dunklin\|Alluvial | S low | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Dunklin\|Wilcox | S low, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Franklin\|Alluvial | T low, T high, S low, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Gasconade\|Alluvial | T low, T high, S low, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Gentry\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Gentry\|Alluvial | S low, S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Gentry\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Greene\|Springfield Plateau | T low, T high | The Ozark Model by County sheet gives only the Springfield Plateau median, so the model's 10th and 90th percentiles the workbook uses cannot be read from it. |
| Grundy\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Grundy\|Alluvial | S low, S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Grundy\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Harrison\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Harrison\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Henry\|Bedrock | S low | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Henry\|Springfield Plateau | T low, T high | The Ozark Model by County sheet gives only the Springfield Plateau median, so the model's 10th and 90th percentiles the workbook uses cannot be read from it. |
| Hickory\|Springfield Plateau | T low, T high, S low, S central, S high | The Ozark Model by County sheet gives only the Springfield Plateau median, so the model's 10th and 90th percentiles the workbook uses cannot be read from it. Not stated in the basis or in the Published Values rows of the sources it cites. |
| Holt\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Holt\|Tributary | S low, S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Holt\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Howard\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Howard\|Shallow Mississippian | S low, S central, S high | S is assumed in the basis, with no source. |
| Iron\|Bedrock | S central | The basis gives only the mine-dewatering range (0.0026 to 0.0085); no sheet says where the central S comes from. |
| Jackson\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Jasper\|Springfield Plateau | T low, T high | The Ozark Model by County sheet gives only the Springfield Plateau median, so the model's 10th and 90th percentiles the workbook uses cannot be read from it. |
| Jefferson\|Alluvial | S low, S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Johnson\|Bedrock | S low | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Johnson\|Springfield Plateau | T low, T high | The Ozark Model by County sheet gives only the Springfield Plateau median, so the model's 10th and 90th percentiles the workbook uses cannot be read from it. |
| Knox\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Knox\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Lafayette\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Lafayette\|Alluvial | T low, T high, S low, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Lawrence\|Bedrock | S low | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Lawrence\|Springfield Plateau | T low, T high | The Ozark Model by County sheet gives only the Springfield Plateau median, so the model's 10th and 90th percentiles the workbook uses cannot be read from it. |
| Lewis\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Lewis\|Alluvial | S low, S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Lewis\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Lincoln\|Alluvial | S low, S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Lincoln\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Lincoln\|Shallow Mississippian | S low, S central, S high | S is assumed in the basis, with no source. |
| Linn\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Linn\|Alluvial | S low, S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Linn\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Livingston\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Livingston\|Alluvial | S low, S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Livingston\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Macon\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Macon\|Alluvial | S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Madison\|Bedrock | S central | The basis gives only the mine-dewatering range (0.0026 to 0.0085); no sheet says where the central S comes from. |
| Marion\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Marion\|Alluvial | S low, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Marion\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| McDonald\|Bedrock | S low | Not stated in the basis or in the Published Values rows of the sources it cites. |
| McDonald\|Springfield Plateau | T low, T high | The Ozark Model by County sheet gives only the Springfield Plateau median, so the model's 10th and 90th percentiles the workbook uses cannot be read from it. |
| Mercer\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Mercer\|Alluvial | S low, S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Mercer\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Mississippi\|Alluvial | T central, S low | The basis names the nine-site program but not its average. Other rows state it as 40,000; the 8 sites with a T on Published Values average 39,500. Not stated in the basis or in the Published Values rows of the sources it cites. |
| Mississippi\|Wilcox | S low, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Moniteau\|Alluvial | T high, S low, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Monroe\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Monroe\|Shallow Mississippian | S low, S central, S high | S is assumed in the basis, with no source. |
| Montgomery\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Montgomery\|Shallow Mississippian | S low, S central, S high | S is assumed in the basis, with no source. |
| Newton\|Bedrock | S low | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Newton\|Springfield Plateau | T low, T high | The Ozark Model by County sheet gives only the Springfield Plateau median, so the model's 10th and 90th percentiles the workbook uses cannot be read from it. |
| Nodaway\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Nodaway\|Alluvial | S low, S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Nodaway\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Osage\|Alluvial | T low, T high, S low, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Pemiscot\|Wilcox | S low, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Perry\|Alluvial | S low, S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Pettis\|Bedrock | S low | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Pettis\|Springfield Plateau | T low, T high | The Ozark Model by County sheet gives only the Springfield Plateau median, so the model's 10th and 90th percentiles the workbook uses cannot be read from it. |
| Pike\|Alluvial | S low, S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Pike\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Pike\|Shallow Mississippian | S low, S central, S high | S is assumed in the basis, with no source. |
| Platte\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Platte\|Alluvial | S low, S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Platte\|Tributary | S low, S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Platte\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Polk\|Springfield Plateau | T low, T high, S low, S central, S high | The Ozark Model by County sheet gives only the Springfield Plateau median, so the model's 10th and 90th percentiles the workbook uses cannot be read from it. Not stated in the basis or in the Published Values rows of the sources it cites. |
| Putnam\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Putnam\|Alluvial | S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Putnam\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Ralls\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Ralls\|Alluvial | S low, S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Ralls\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Randolph\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Randolph\|Alluvial | S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Ray\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Ray\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Ripley\|Alluvial | T central, S low, S central, S high | The basis names the nine-site program but not its average. Other rows state it as 40,000; the 8 sites with a T on Published Values average 39,500. Not stated in the basis or in the Published Values rows of the sources it cites. |
| Saline\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Schuyler\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Schuyler\|Alluvial | S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Schuyler\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Scotland\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Scotland\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Scott\|Alluvial | S low | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Scott\|Wilcox | S low, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Shelby\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Shelby\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| St. Charles\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| St. Charles\|Shallow Mississippian | S low, S central, S high | S is assumed in the basis, with no source. |
| St. Clair\|Bedrock | S low | Not stated in the basis or in the Published Values rows of the sources it cites. |
| St. Clair\|Springfield Plateau | T low, T high | The Ozark Model by County sheet gives only the Springfield Plateau median, so the model's 10th and 90th percentiles the workbook uses cannot be read from it. |
| St. Francois\|Bedrock | S central | The basis gives only the mine-dewatering range (0.0026 to 0.0085); no sheet says where the central S comes from. |
| St. Louis\|Alluvial | T low, T high, S low, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| St. Louis\|Springfield Plateau | T low, T high | The Ozark Model by County sheet gives only the Springfield Plateau median, so the model's 10th and 90th percentiles the workbook uses cannot be read from it. |
| St. Louis City\|Alluvial | S low, S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| St. Louis City\|Springfield Plateau | T low, T high | The Ozark Model by County sheet gives only the Springfield Plateau median, so the model's 10th and 90th percentiles the workbook uses cannot be read from it. |
| Ste. Genevieve\|Alluvial | S low, S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Stone\|Bedrock | S low | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Stone\|Springfield Plateau | T low, T high | The Ozark Model by County sheet gives only the Springfield Plateau median, so the model's 10th and 90th percentiles the workbook uses cannot be read from it. |
| Sullivan\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Sullivan\|Alluvial | S low, S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Sullivan\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Vernon\|Bedrock | S low | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Vernon\|Springfield Plateau | T low, T high | The Ozark Model by County sheet gives only the Springfield Plateau median, so the model's 10th and 90th percentiles the workbook uses cannot be read from it. |
| Warren\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
| Warren\|Shallow Mississippian | S low, S central, S high | S is assumed in the basis, with no source. |
| Wayne\|Alluvial | S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Webster\|Springfield Plateau | T low, T high, S low, S central, S high | The Ozark Model by County sheet gives only the Springfield Plateau median, so the model's 10th and 90th percentiles the workbook uses cannot be read from it. Not stated in the basis or in the Published Values rows of the sources it cites. |
| Worth\|Bedrock | S low, S central, S high | S is assumed in the basis, with no source. |
| Worth\|Alluvial | S low, S central, S high | Not stated in the basis or in the Published Values rows of the sources it cites. |
| Worth\|Upland drift | S low, S central, S high | S is assumed in the basis, with no source. |
