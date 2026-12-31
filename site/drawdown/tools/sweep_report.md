# Sweep: the whole tool at 415 spots

**Run:** 4,150 cases: the middle of all 115 counties and 300 random spots, at 60, 150, 400, 900, 1600 feet, 20,000 gallons a day for 365 days and 1,000,000 gallons a day for 180 days.
**Engine version: 2026.12.31.5.** Values version: mgs-2026-12-30.2. Run on 2026-12-31.
**Problems found: 0.** Time per answer: middle 20 ms, 95 in 100 under 127 ms, longest 497 ms, on a shared two-core machine.

Each case was checked for: errors, missing or impossible numbers (also in the time film: one case in four, on five days), negative drops, low-middle-high order, rings that match the engine called directly one draw at a time (1,699 cases, every one with a river, walls or several wells), note ids that exist, a suggested amount that one well can make, a capacity sentence that agrees with its numbers, the best answer inside every bar of what moves it most, a largest rate that gives back the limit when run again (every second case), a time film that ends on the answer, a rock column with no gaps, and the county method on every answer (mgs_method: its shape, the versions, the county row's values, worst case and central value inside the range, the highest pairing, karst storage, DISAGREEMENT runs, the site-test rule, every drought row and the nearby pumping total). Where rock makes under 25 gallons a minute a well and more than 25 wells would be needed, the tool gives no drop. Those cases are counted below.

## By method

| Method | Cases | Spots | T, middle (ft2/day) | Drop at 1 mile, 1 million gal/day, 180 days: middle (ft) | Largest (ft) | Can one well make it: yes / stretch / no | Cases with a largest rate | DNR county workbook's drop divided by ours, middle |
|---|---|---|---|---|---|---|---|---|
| A1 | 34 | 9 | 35,014 | 0.31 | 0.72 | 34 / 0 / 0 | 15 | 1.2 |
| A2 | 80 | 14 | 39,613 | 0.34 | 0.51 | 80 / 0 / 0 | 68 | 0.97 |
| A3 | 120 | 50 | 2,413 | 3.1 | 40 | 21 / 43 / 56 | 2 | 0.8 |
| B1 | 360 | 52 | 1,719 | 13 | 35 | 238 / 57 / 65 | 302 | 1.4 |
| B2 | 987 | 80 | 812 | 13 | 34 | 553 / 112 / 322 | 880 | 1 |
| B3 | 330 | 83 | 267 | 38 | 55 | 66 / 149 / 115 | 61 | 0.44 |
| B4 | 465 | 61 | 920 | 35 | 57 | 197 / 148 / 120 | 296 | 2.4 |
| B5 | 797 | 126 | 47 | 4.1 | 102 | 222 / 161 / 414 | 89 | 2.7 |
| B6 | 86 | 12 | 11,749 | 6.6 | 22 | 63 / 23 / 0 | 70 | 0.87 |
| D1 | 16 | 7 | 4,281 | 30 | 62 | 7 / 1 / 8 | 12 | 0.59 |
| D2 | 244 | 63 | 5.2 | 43 | 105 | 52 / 11 / 181 | 3 | 3.9 |

## The county method on each answer (result.mgs_method)

Values from the DNR county workbook, reviewed by Missouri Geological Survey staff (values mgs-2026-12-30.2) where the county has a row for the aquifer the well uses; the statewide map stands in where it has none. Drops at 1 mile, 1 million gallons a day for 180 days.

| Method | Cases | Cases with county values | Worst case (low T), middle (ft) | Central value, middle (ft) | Site test needed (cases) | DISAGREEMENT, both runs shown (cases) | Karst runs (cases) |
|---|---|---|---|---|---|---|---|
| A1 | 34 | 34 | 0.25 | 0.37 | 18 | 4 | 0 |
| A2 | 80 | 78 | 0.31 | 0.33 | 8 | 12 | 0 |
| A3 | 120 | 82 | 4.3 | 2.4 | 98 | 6 | 0 |
| B1 | 360 | 304 | 51 | 14 | 148 | 138 | 40 |
| B2 | 987 | 968 | 168 | 13 | 658 | 657 | 943 |
| B3 | 330 | 132 | 384 | 52 | 302 | 24 | 0 |
| B4 | 465 | 255 | 160 | 51 | 345 | 84 | 0 |
| B5 | 797 | 750 | 0 | 12 | 780 | 588 | 0 |
| B6 | 86 | 80 | 12 | 5.5 | 54 | 4 | 0 |
| D1 | 16 | 16 | 96 | 27 | 10 | 0 | 0 |
| D2 | 244 | 236 | 0 | 94 | 234 | 200 | 0 |

## Wells the tool turned down

- 233 cases: One well cannot make this amount here, and it would take more than # wells. No drop is given: one well in this rock makes under # gallons a minute, and a field that size would not be drilled. (for example Adair 40.1906, -92.6007, 150 ft)
- 332 cases: This well may not reach water: nearby wells find it at about # feet. (for example Barry 36.7099, -93.8291, 60 ft)
- 4 cases: A #-foot well ends in soil and loose material here, which gives little water. The next aquifer down, Lower Ozark (Roubidoux, Gasconade, Eminence, Potosi), starts at # feet. (for example Dent 37.6066, -91.5079, 60 ft)
- 58 cases: A #-foot well ends in Precambrian basement rock here, which gives little water. (for example Iron 37.5552, -90.7535, 60 ft)
- 2 cases: A #-foot well ends in soil and loose material here, which gives little water. The next aquifer down, St. Francois aquifer (Bonneterre, Lamotte), starts at # feet. (for example St. Francois 37.8103, -90.4723, 60 ft)
- 2 cases: A #-foot well ends in soil and loose material here, which gives little water. (for example Madison (random) 37.4613, -90.2574, 60 ft)

## Problems

None.

## Odd results, counted

- B5: county values over 5 times apart: 178 cases
- D2: county values over 5 times apart: 44 cases
- B2: county values over 5 times apart: 30 cases
- B4: county values over 5 times apart: 26 cases
- B4: can make 694 gpm with no tested well nearby: 21 cases
- B3: can make 694 gpm with no tested well nearby: 20 cases
- A3: county values over 5 times apart: 9 cases
- B1: county values over 5 times apart: 6 cases
- B3: county values over 5 times apart: 4 cases
- B2: can make 694 gpm with no tested well nearby: 3 cases
- A2: county values over 5 times apart: 2 cases
- B1: can make 694 gpm with no tested well nearby: 2 cases
- A1: county values over 5 times apart: 1 cases

Largest:

| Method | What | Spot | Depth, ft | Drop at 1 mile, ft | T or ratio |
|---|---|---|---|---|---|
| B5 | county values over 5 times apart | Mercer (random) 40.423, -93.656 | 1600 | 98 | 0.17 |
| B5 | county values over 5 times apart | Mercer (random) 40.492, -93.660 | 1600 | 97 | 0.19 |
| B5 | county values over 5 times apart | Mercer (random) 40.387, -93.712 | 1600 | 97 | 0.17 |
| B5 | county values over 5 times apart | Chariton (random) 39.514, -92.825 | 400 | 96 | 0.12 |
| B5 | county values over 5 times apart | Mercer 40.422, -93.569 | 1600 | 96 | 0.17 |
| B5 | county values over 5 times apart | Chariton 39.515, -92.963 | 400 | 95 | 0.12 |
| B5 | county values over 5 times apart | Bates (random) 38.187, -94.054 | 400 | 95 | 0.13 |
| B5 | county values over 5 times apart | Carroll (random) 39.302, -93.358 | 400 | 94 | 0.13 |
| B5 | county values over 5 times apart | Harrison 40.355, -93.992 | 1600 | 94 | 0.17 |
| B5 | county values over 5 times apart | Harrison (random) 40.136, -94.036 | 1600 | 94 | 0.17 |
| B5 | county values over 5 times apart | Linn 39.870, -93.107 | 900 | 93 | 0.13 |
| B5 | county values over 5 times apart | Mercer (random) 40.503, -93.487 | 1600 | 93 | 0.15 |

## A 900-foot well at the middle of every county, 1 million gallons a day, 180 days

The statewide map's answer, then the county method at 1 mile (values: the county row's slot, or the statewide map where the county has no row).

| County | Method | Rock | T, ft2/day | Drop at 1 mile, ft | Drop at 5 miles, ft | One well can make it | Evidence | Values | Worst case, ft | Central value (range), ft | Rating | Site test | DISAGREEMENT | County workbook / ours |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Adair | B5 | MIS | 34 | 92.86 | 0.00 | no | 3 | Bedrock | 332 | 72 (3 to 332) | 5 | yes | no | 0.77 |
| Andrew | B5 | PEN | 66 | 4.27 | 0.00 | no | 3 | Bedrock | 0 | 12 (0 to 72) | 5 | yes | yes | 2.78 |
| Atchison | B5 | PEN | 90 | 1.63 | 0.00 | yes | 5 | Bedrock | 0 | under 0.01 (0 to 43) | 5 | yes | yes | 0 |
| Audrain | B4 | OZM | 848 | 41.22 | 8.43 | no | 1 | Bedrock | 158 | 59 (24 to 158) | 1 | yes | no | 1.44 |
| Barry | B1 | OZL | 1998 | 6.09 | 0.09 | stretch | 1 | Bedrock | 39 | 9.8 (2.8 to 39) | 2 | yes | yes | 1.61 |
| Barton | B1 | OZL | 8862 | 5.53 | 2.05 | stretch | 1 | Bedrock | 12 | 7.4 (3.7 to 12) | 2 | no | no | 1.34 |
| Bates | B1 | OZM | 1991 | 15.40 | 2.34 | no | 4 | statewide map | 62 | 20 (5 to 62) | 4 | yes | no | none |
| Benton | B2 | OZL | 826 | 17.08 | 0.08 | yes | 2 | Bedrock | 171 | 15 (1.2 to 171) | 2 | yes | no | 0.9 |
| Bollinger | B2 | OZL | 497 | 11.45 | 0.00 | no | 2 | Bedrock | 192 | 9 (3.4 to 192) | 3 | yes | yes | 0.78 |
| Boone | B4 | OZL | 1673 | 20.04 | 3.82 | yes | 2 | Bedrock | 340 | 45 (12 to 340) | 2 | yes | no | 2.24 |
| Buchanan | B5 | PEN | 79 | 4.39 | 0.00 | no | 5 | Bedrock | 0 | 12 (0 to 72) | 5 | yes | yes | 2.71 |
| Butler | B2 | OZL | 1012 | 6.47 | 0.02 | stretch | 3 | Bedrock | 354 | 3 (1.4 to 354) | 2 | yes | yes | 0.46 |
| Caldwell | B5 | MIS | 40 | 84.25 | 0.00 | no | 5 | Bedrock | 0 | 12 (0 to 72) | 5 | yes | yes | 0.14 |
| Callaway | B4 | OZL | 1508 | 17.39 | 1.62 | stretch | 2 | Bedrock | 116 | 21 (3.2 to 116) | 2 | yes | yes | 1.23 |
| Camden | B2 | OZL | 905 | 16.56 | 0.10 | stretch | 2 | Bedrock | 319 | 22 (3.2 to 319) | 2 | yes | yes | 1.33 |
| Cape Girardeau | B2 | OZM | 1036 | 9.83 | 0.07 | yes | 3 | Bedrock | 385 | 4 (3.7 to 385) | 2 | yes | yes | 0.41 |
| Carroll | B4 | OZU | 1319 | 28.76 | 6.24 | no | 5 | statewide map | 117 | 35 (8 to 117) | 5 | yes | no | none |
| Carter | B2 | OZL | 574 | 6.78 | 0.00 | yes | 3 | Bedrock | 365 | 0.014 (0.014 to 365) | 2 | yes | yes | 0 |
| Cass | B5 | MIS | 80 | 85.46 | 0.02 | no | 4 | Bedrock | 0 | 16 (0 to 82) | 5 | yes | yes | 0.19 |
| Cedar | B1 | OZL | 8249 | 3.90 | 0.72 | yes | 2 | Bedrock | 6 | 4.7 (2 to 6) | 2 | no | no | 1.22 |
| Chariton | B4 | OZM | 841 | 40.28 | 7.50 | no | 4 | statewide map | 162 | 51 (12 to 162) | 4 | yes | no | none |
| Christian | B1 | OZL | 2316 | 9.55 | 0.72 | stretch | 2 | Bedrock | 50 | 22 (1.6 to 50) | 2 | yes | no | 2.34 |
| Clark | B5 | MIS | 208 | 1.46 | 0.00 | no | 2 | Bedrock | 315 | 74 (3.1 to 315) | 5 | yes | yes | 50.8 |
| Clinton | B5 | PEN | 62 | 4.11 | 0.00 | no | 5 | Bedrock | 0 | 12 (0 to 72) | 5 | yes | yes | 2.89 |
| Cole | B2 | OZL | 1168 | 13.39 | 0.11 | yes | 2 | Bedrock | 147 | 15 (3.3 to 147) | 2 | yes | yes | 1.13 |
| Cooper | B1 | OZL | 2063 | 10.88 | 0.87 | stretch | 2 | Bedrock | 108 | 39 (9.1 to 108) | 2 | yes | yes | 3.54 |
| Crawford | B2 | OZL | 736 | 16.70 | 0.05 | stretch | 2 | Bedrock | 178 | 24 (3.6 to 178) | 2 | yes | yes | 1.43 |
| Dade | B1 | OZL | 4038 | 9.05 | 2.17 | yes | 2 | Bedrock | 45 | 10 (2.4 to 45) | 2 | yes | no | 1.11 |
| Dallas | B2 | OZL | 1513 | 12.68 | 0.38 | yes | 2 | Bedrock | 56 | 18 (2.1 to 56) | 2 | yes | no | 1.39 |
| Daviess | B5 | MIS | 36 | 87.11 | 0.00 | no | 5 | Bedrock | 0 | 12 (0 to 72) | 5 | yes | yes | 0.14 |
| DeKalb | B5 | PEN | 54 | 3.83 | 0.00 | no | 5 | Bedrock | 0 | 12 (0 to 72) | 5 | yes | yes | 3.1 |
| Dent | B2 | OZL | 335 | 19.88 | 0.00 | no | 3 | Bedrock | 254 | 25 (5.1 to 254) | 2 | yes | yes | 1.26 |
| Douglas | B2 | OZL | 850 | 9.38 | 0.03 | stretch | 3 | Bedrock | 46 | 10 (3.8 to 46) | 2 | yes | yes | 1.09 |
| Dunklin | B6 | WLX | 16374 | 4.96 | 2.85 | yes | 2 | Wilcox | 12 | 5.5 (4.3 to 12) | 5 | yes | no | 1.1 |
| Franklin | B2 | OZL | 777 | 15.80 | 0.04 | yes | 1 | Bedrock | 127 | 15 (2.3 to 127) | 2 | yes | no | 0.93 |
| Gasconade | B2 | OZL | 1220 | 14.43 | 0.27 | yes | 2 | Bedrock | 160 | 16 (1.2 to 160) | 2 | yes | yes | 1.09 |
| Gentry | B5 | PEN | 39 | 3.21 | 0.00 | no | 3 | Bedrock | 0 | 12 (0 to 72) | 5 | yes | yes | 3.69 |
| Greene | B1 | OZL | 2800 | 12.61 | 2.56 | yes | 1 | Bedrock | 106 | 19 (0.96 to 106) | 1 | yes | no | 1.47 |
| Grundy | B5 | MIS | 29 | 88.84 | 0.00 | no | 5 | Bedrock | 0 | 12 (0 to 72) | 5 | yes | yes | 0.13 |
| Harrison | B5 | PEN | 37 | 3.08 | 0.00 | no | 5 | Bedrock | 0 | 12 (0 to 72) | 5 | yes | yes | 3.86 |
| Henry | B1 | OZL | 1596 | 15.69 | 1.99 | stretch | 2 | Bedrock | 32 | 22 (8.1 to 32) | 4 | yes | no | 1.43 |
| Hickory | B2 | OZL | 849 | 16.80 | 0.12 | stretch | 2 | Bedrock | 205 | 17 (3.3 to 205) | 3 | yes | yes | 1.02 |
| Holt | B5 | PEN | 84 | 4.75 | 0.00 | no | 3 | Bedrock | 0 | 15 (0 to 74) | 5 | yes | yes | 3.08 |
| Howard | B4 | OZL | 1069 | 30.82 | 5.89 | stretch | 2 | Bedrock | 97 | 66 (47 to 97) | 4 | yes | no | 2.15 |
| Howell | B2 | OZL | 549 | 8.36 | 0.00 | yes | 3 | Bedrock | 213 | 7.7 (3.8 to 213) | 2 | yes | yes | 0.92 |
| Jackson | B5 | MIS | 62 | 83.20 | 0.00 | no | 5 | Bedrock | 0 | 12 (0 to 72) | 5 | yes | yes | 0.14 |
| Jasper | B1 | OZL | 520 | 21.45 | 0.54 | stretch | 1 | Bedrock | 83 | 23 (5.2 to 83) | 2 | yes | yes | 1.08 |
| Jefferson | B2 | OZL | 862 | 13.58 | 0.03 | yes | 2 | Bedrock | 366 | 12 (3.9 to 366) | 2 | yes | no | 0.89 |
| Johnson | B1 | OZL | 1949 | 15.29 | 2.75 | yes | 2 | Bedrock | 21 | 9.7 (3.6 to 21) | 2 | no | yes | 0.63 |
| Knox | B4 | OZM | 894 | 39.37 | 8.55 | no | 3 | statewide map | 139 | 47 (11 to 139) | 3 | no | no | none |
| Laclede | B2 | OZL | 1316 | 13.84 | 0.31 | stretch | 2 | Bedrock | 227 | 27 (3.9 to 227) | 2 | yes | no | 1.94 |
| Lafayette | B1 | OZM | 1500 | 29.49 | 7.81 | no | 5 | statewide map | 95 | 34 (9.2 to 95) | 5 | yes | no | none |
| Lawrence | B1 | OZL | 1264 | 12.89 | 0.56 | yes | 2 | Bedrock | 51 | 20 (8 to 51) | 2 | yes | no | 1.57 |
| Lewis | B4 | OZU | 874 | 39.51 | 7.98 | no | 3 | statewide map | 158 | 48 (10 to 158) | 3 | no | no | none |
| Lincoln | B4 | OZM | 770 | 34.24 | 1.97 | no | 2 | Bedrock | 675 | 127 (66 to 675) | 2 | yes | no | 3 |
| Linn | B5 | MIS | 32 | 93.32 | 0.00 | no | 5 | Bedrock | 0 | 12 (0 to 72) | 5 | yes | yes | 0.13 |
| Livingston | B5 | MIS | 22 | 82.41 | 0.00 | no | 5 | Bedrock | 0 | 12 (0 to 72) | 5 | yes | yes | 0.14 |
| Macon | B4 | OZU | 792 | 43.16 | 8.80 | no | 4 | statewide map | 146 | 52 (13 to 146) | 4 | yes | no | none |
| Madison | B3 | STF | 148 | 7.62 | 0.00 | no | 3 | Bedrock | 1 | 11 (1 to 11) | 3 | no | yes | 1.42 |
| Maries | B2 | OZL | 680 | 14.71 | 0.02 | stretch | 2 | Bedrock | 116 | 15 (3.6 to 116) | 3 | yes | yes | 1.01 |
| Marion | B4 | OZU | 729 | 46.72 | 8.33 | no | 4 | statewide map | 179 | 56 (13 to 179) | 4 | yes | no | none |
| McDonald | B1 | OZL | 615 | 20.68 | 0.24 | stretch | 3 | Bedrock | 104 | 30 (9.2 to 104) | 2 | yes | yes | 1.45 |
| Mercer | B5 | MIS | 39 | 87.80 | 0.00 | no | 5 | Bedrock | 0 | 12 (0 to 72) | 5 | yes | yes | 0.14 |
| Miller | B2 | OZL | 355 | 21.03 | 0.00 | no | 3 | Bedrock | 149 | 18 (5.3 to 149) | 2 | yes | no | 0.84 |
| Mississippi | B6 | WLX | 9821 | 7.68 | 4.12 | yes | 2 | Wilcox | 12 | 5.5 (4.3 to 12) | 5 | yes | no | 0.71 |
| Moniteau | B2 | OZL | 1629 | 10.75 | 0.19 | yes | 2 | Bedrock | 72 | 14 (1.8 to 72) | 2 | yes | yes | 1.26 |
| Monroe | B4 | OZM | 799 | 43.76 | 8.73 | no | 4 | Bedrock | 83 | 64 (51 to 83) | 4 | yes | no | 1.46 |
| Montgomery | B4 | OZM | 1787 | 12.89 | 0.86 | stretch | 2 | Bedrock | 86 | 25 (11 to 86) | 3 | no | yes | 1.92 |
| Morgan | B2 | OZL | 1442 | 11.40 | 0.14 | yes | 2 | Bedrock | 102 | 11 (3.3 to 102) | 2 | yes | no | 0.92 |
| New Madrid | B6 | WLX | 11360 | 6.79 | 3.68 | stretch | 2 | Wilcox | 31 | 5.5 (4.3 to 31) | 5 | yes | no | 0.8 |
| Newton | B1 | OZL | 735 | 17.39 | 0.15 | stretch | 3 | Bedrock | 40 | 15 (12 to 40) | 2 | yes | yes | 0.86 |
| Nodaway | B5 | PEN | 77 | 4.91 | 0.00 | no | 5 | Bedrock | 0 | 16 (0 to 79) | 5 | yes | yes | 3.27 |
| Oregon | B2 | OZL | 493 | 9.23 | 0.00 | no | 3 | Bedrock | 177 | 2.7 (2 to 177) | 3 | yes | yes | 0.29 |
| Osage | B2 | OZL | 518 | 15.60 | 0.01 | yes | 3 | Bedrock | 46 | 13 (3.6 to 46) | 3 | yes | no | 0.83 |
| Ozark | B2 | OZL | 876 | 9.06 | 0.01 | no | 3 | Bedrock | 85 | 11 (5.2 to 85) | 2 | yes | yes | 1.2 |
| Pemiscot | B6 | WLX | 14608 | 5.48 | 3.11 | stretch | 2 | Wilcox | 12 | 4.8 (3.8 to 12) | 3 | no | no | 0.88 |
| Perry | B2 | OZM | 1494 | 7.74 | 0.04 | stretch | 2 | Bedrock | 190 | 3.3 (2.4 to 190) | 3 | yes | yes | 0.42 |
| Pettis | B1 | OZL | 1246 | 11.51 | 0.19 | stretch | 2 | Bedrock | 35 | 26 (7.2 to 35) | 2 | yes | no | 2.24 |
| Phelps | B2 | OZL | 941 | 12.30 | 0.08 | yes | 3 | Bedrock | 168 | 11 (3.5 to 168) | 2 | yes | no | 0.91 |
| Pike | B4 | OZM | 1052 | 24.82 | 2.49 | stretch | 2 | Bedrock | 1,221 | 282 (56 to 1,221) | 3 | yes | yes | 11.36 |
| Platte | B5 | PEN | 76 | 2.82 | 0.00 | no | 5 | Bedrock | 0 | 0.56 (0 to 66) | 5 | yes | yes | 0.2 |
| Polk | B2 | OZL | 2926 | 9.53 | 1.03 | yes | 2 | Bedrock | 107 | 18 (3.3 to 107) | 3 | yes | yes | 1.87 |
| Pulaski | B2 | OZL | 696 | 12.21 | 0.00 | yes | 1 | Bedrock | 124 | 13 (3.6 to 124) | 2 | yes | no | 1.03 |
| Putnam | B5 | MIS | 29 | 90.50 | 0.00 | no | 5 | Bedrock | 0 | 12 (0 to 72) | 5 | yes | yes | 0.13 |
| Ralls | B4 | OZM | 1134 | 29.88 | 4.62 | no | 4 | statewide map | 128 | 35 (8.1 to 128) | 4 | yes | no | none |
| Randolph | B4 | OZM | 868 | 41.46 | 8.50 | no | 3 | statewide map | 133 | 49 (13 to 133) | 3 | no | no | none |
| Ray | B5 | MIS | 45 | 85.77 | 0.00 | no | 5 | Bedrock | 0 | 12 (0 to 72) | 5 | yes | yes | 0.14 |
| Reynolds | B3 | STF | 215 | 45.41 | 0.07 | no | 1 | St. Francois | 5.2 | 16 (5 to 16) | 5 | yes | no | 0.35 |
| Ripley | B2 | OZL | 1249 | 6.46 | 0.03 | stretch | 3 | Bedrock | 369 | 2.7 (2.7 to 369) | 2 | yes | yes | 0.42 |
| Saline | B1 | OZL | 1168 | 27.22 | 4.54 | stretch | 2 | statewide map | 122 | 35 (7.8 to 122) | 2 | no | no | none |
| Schuyler | B5 | MIS | 37 | 90.23 | 0.00 | no | 3 | Bedrock | 332 | 72 (3 to 332) | 5 | yes | no | 0.79 |
| Scotland | B5 | MIS | 74 | 92.01 | 0.01 | no | 5 | Bedrock | 441 | 88 (3.8 to 441) | 5 | yes | no | 0.96 |
| Scott | B1 | OZM | 1572 | 0.15 | 0.00 | stretch | 2 | Bedrock | 366 | 6.2 (3 to 366) | 3 | yes | yes | 42.37 |
| Shannon | B2 | OZL | 531 | 20.01 | 0.06 | no | 3 | Bedrock | 235 | 29 (5.2 to 235) | 2 | yes | yes | 1.44 |
| Shelby | B4 | OZM | 864 | 42.99 | 9.06 | no | 4 | statewide map | 141 | 50 (13 to 141) | 4 | yes | no | none |
| St. Charles | B4 | OZM | 725 | 41.68 | 5.47 | no | 2 | Bedrock | 338 | 102 (24 to 338) | 2 | yes | no | 2.44 |
| St. Clair | B1 | OZL | 4156 | 6.25 | 0.82 | stretch | 2 | Bedrock | 30 | 13 (2.5 to 30) | 4 | yes | no | 2.03 |
| St. Francois | B3 | STF | 620 | 21.68 | 0.62 | yes | 1 | Bedrock | 29 | 16 (9.1 to 29) | 2 | no | no | 0.73 |
| St. Louis | B1 | OZU | 2274 | 7.16 | 0.39 | no | 2 | Bedrock | 28 | 7.2 (3.5 to 28) | 3 | no | no | 1.01 |
| St. Louis city | B1 | OZU | 2153 | 10.22 | 1.16 | no | 4 | Bedrock | 27 | 14 (5.2 to 27) | 5 | yes | no | 1.4 |
| Ste. Genevieve | B2 | OZL | 155 | 26.87 | 0.00 | no | 1 | Bedrock | 418 | 27 (4.4 to 418) | 3 | yes | no | 1.02 |
| Stoddard | B2 | OZM | 1494 | 6.65 | 0.09 | yes | 3 | Bedrock | 65 | 9.9 (3.2 to 65) | 3 | no | no | 1.49 |
| Stone | B2 | OZL | 1876 | 12.96 | 0.85 | stretch | 1 | Bedrock | 199 | 124 (14 to 199) | 2 | yes | yes | 9.59 |
| Sullivan | B5 | MIS | 19 | 86.24 | 0.00 | no | 3 | Bedrock | 0 | 12 (0 to 72) | 5 | yes | yes | 0.14 |
| Taney | B2 | OZL | 1375 | 12.04 | 0.14 | stretch | 2 | Bedrock | 176 | 15 (3.7 to 176) | 2 | yes | yes | 1.28 |
| Texas | B2 | OZL | 611 | 8.54 | 0.00 | yes | 3 | Bedrock | 97 | 11 (2.7 to 97) | 2 | yes | yes | 1.31 |
| Vernon | B1 | OZL | 10192 | 4.65 | 1.55 | yes | 2 | Bedrock | 68 | 12 (3.7 to 68) | 2 | no | yes | 2.65 |
| Warren | B4 | OZL | 1615 | 14.07 | 0.66 | stretch | 2 | Bedrock | 165 | 54 (34 to 165) | 2 | yes | no | 3.84 |
| Washington | B3 | STF | 364 | 36.02 | 0.48 | no | 1 | St. Francois | 4.6 | 7.1 (2.8 to 7.1) | 3 | no | no | 0.2 |
| Wayne | B2 | OZL | 480 | 17.92 | 0.00 | no | 1 | Bedrock | 133 | 17 (5.1 to 133) | 2 | yes | no | 0.97 |
| Webster | B1 | OZL | 1719 | 3.34 | 0.00 | yes | 2 | Bedrock | 66 | 2.4 (1.1 to 66) | 3 | yes | yes | 0.71 |
| Worth | B5 | PEN | 48 | 3.61 | 0.00 | no | 5 | Bedrock | 0 | 12 (0 to 72) | 5 | yes | yes | 3.29 |
| Wright | B2 | OZL | 947 | 14.14 | 0.09 | stretch | 2 | Bedrock | 80 | 20 (2.1 to 80) | 2 | yes | yes | 1.44 |

## What the odd results mean

- **No drop given.** Only for rock where one well makes under 25 gallons a minute and more than 25 wells would be needed. The tool then offers the most one well can make. Every suggested amount was run again and one well can make it.
- **More than one well.** Where one well cannot make the amount, the drop shown is for a field of up to 25 wells: a line along the valley in sand, 500 feet apart, and a compact block in rock, a quarter mile apart. The first well stands at the chosen point, and none stands across a river, bluff or fault.
- **"This well may not reach water."** Most of these are shallow wells tried on purpose. Neighbors in the same aquifer find water deeper than the hole goes, so no drop is given.
- **The tool turned a well down.** The hole ends in soil, or in basement granite near the St. Francois Mountains. Where an aquifer lies below, the message names it and its depth.
- **Two sources disagree.** In parts of the Ozarks the tested wells and the USGS model give rock values far apart. The tool shows both drops, and its range covers both.
- **The DNR county workbook's value far from ours in B5.** In 28 counties of northern and western Missouri (Andrew to Worth, south to Bates, Cass and Saline) the workbook's Bedrock row for this rock (method B5) has a central transmissivity of 1 ft²/day (low 0.003, high 27); its basis says coal-area bedrock tests in Macon and Randolph counties gave 0.003 to 1. The statewide map's middle value for the same rock at the sweep spots is in the By method table above. At 1, the drop is enormous beside the well and almost nothing at a mile.
- **The DNR county workbook's drop far below ours in A3 and D1.** That comparison runs the county's central values with one pumping well and no river or walls, and the workbook's own calculator takes the first image pair only ("Narrow valleys need more image wells or a model"). Narrow valleys need two walls, and the drop then runs along the valley.
- **Big rivers (A1).** The range covers an open, a partly silted and a silted riverbed. Beside the river the low and high ends can be 100 times apart. That is the real state of knowledge until someone tests the bed.
- **D2 shows near zero at 1 mile.** Glacial clay passes so little water that the drop stays close to the well, whatever the amount.
- **"Stretch" where the formula says yes.** The tool gives a plain yes only when a well on record has listed as much: one like it within 5 miles, or any in the same aquifer within 25 miles where the formula also agrees.
- **B4 without leakage.** East-central Missouri has shale on the map but no leakage value, so none is added there. Those drops lean high.

## What the county method shows

- **Every answer carries the county method.** Each of the 4,150 cases was checked for the county runs as well as the statewide map's answer. Where the county has a row for the aquifer the well uses, the DNR county workbook's low, central and high values set the worst case, the central value and its range, the rating and the site-test check; the statewide map's answer runs beside them as the second source.
- **The statewide map stands in for many B3 and B4 wells.** The workbook gives a St. Francois row in 14 counties only (method B3), and of the 44 counties north of the Missouri River, 10 have a Bedrock row for the deep Ozark rock (B4); the other 34 have a Bedrock row for the shallow rock (B5). A deep well there has no county row for its aquifer, so the statewide map's values and rating are used, and the method notes say so.
- **A worst case of zero at 1 mile in B5 and D2.** The workbook's low T is very small in these rows (0.003 ft²/day in the 28 B5 Bedrock rows above, 0.002 in all 44 upland drift rows). With so little T the drop stays beside the well, so the low-T case gives almost nothing at a mile. The workbook's calculator says the same: "Low T is not always the worst case at a distance." The central value and the highest of the nine T and S pairings carry the drop at a distance.
- **Most cases call for a site test.** No pumping size alone does (a "large" withdrawal is undefined). A rating of 4 or 5 does, and so does a high case that reaches the estimated pump of a neighboring well at drought water levels. The county method table above counts the cases for each method.
- **DISAGREEMENT shows both runs.** Rule G compares the county's central T with the statewide map at the point, and the workbook flags rows where its local tests and the USGS Ozark model differ. Either way, both drops are shown.
