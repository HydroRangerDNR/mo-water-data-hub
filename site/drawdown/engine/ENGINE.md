# Groundwater engine: what each function answers

Plain JavaScript modules with no outside code. They run in Node 22 and in the browser. Import everything from `index.js`.
Tests: `node --test` in this folder.

**Version.** `ENGINE_VERSION` is set in `version.js` only (assess.js and index.js pass it on). Every result carries it in
`result.meta.engine_version`, beside `result.meta.values_version` (the county values file's version, null when that file
could not be opened) and `result.meta.data_date` (when the statewide map was built). Change `ENGINE_VERSION` whenever a
change here can change a number.

**Units everywhere:** feet, days, gallons per minute (gpm). T = how easily water moves through the rock (transmissivity),
ft²/day. S = storage coefficient, or specific yield where unconfined, no unit. Leakance = how easily water leaks in through
the confining layer, 1/day (null or 0 = none). x is feet east and y feet north of any origin. 1 gpm = 192.5 ft³/day exactly.

## The site answer and the county method (`result.mgs_method`)

`loadSite({ lat, lon }, { radius_mi, get })` (site.js) loads everything `assess(scenario, site)` (assess.js) needs, so
`assess` stays synchronous: the rock grid, wells, rivers and valleys, and three newer inputs. A file that cannot be opened
reads as "not available" and the answer still comes, from the statewide map alone, with the method notes saying so.
- `site.workbook`: this county's rows of `data/values/county_values.json` (values.js `countyValuesFor`), read from the
  county's own small file (`countyFile`, cut from it by `tools/make_slim_files.mjs`): the county
  values of the DNR county workbook, reviewed by Missouri Geological Survey staff, made by `pipeline/drawdown_values`.
  The older `data/county_workbook.json` (from a draft of the workbook) is retired.
- `site.drought`: `data/drought/levels.json` (drought.js), with only the observation wells that can matter within reach.
- `site.pumping[group]`: the wells with a public pumping rate within 10 miles, for each aquifer group (nearby-pumping.js
  `nearbyPumping`, with its method note).

**Quick steps.** A dial asks for many answers in a row, so `assess` keeps what the next one can use again: the drops while
only the rate changes, the well's own numbers, the tables of each draw. Three parts few screens read are worked out the first
time they are read: `result.time`, `result.peak` and `result.section`. While a dial is turned the site screen runs the engine in
a worker (`js/answers.js`, `js/answer-worker.js`). A result goes between the two as `toCopy(result)` and is made whole with
`fromCopy(copy, site)`. A part that did not come along would be worked out on the page, so the worker is told what the open view
reads (`view` in `js/answer-worker.js`) and sends it: `result.peak`, `result.section`, or the drops on the film's day.
None of this changes a digit: `tests/quick.test.js` compares each way with an answer worked out afresh.

**Two value sources** (ARCHITECTURE 5.4, DEC-85). The statewide map (`data/grid`: the calibrated rock and sand maps) is run
at the point as the second answer, with its 400-draw range (`result.headline`, `rings`, `profile`, `time` and everything the
screens drew before). The county values file gives one row per county
and aquifer slot, with the workbook's low, central and high values and evidence rating. `workbookRow` (method.js) picks the
row for the county and the aquifer the well uses (Ozark rock takes the Bedrock row only when that row is an Ozark method;
river sand takes the row of the same A1, A2 or A3 method). The row drives `result.mgs_method`; with no row the map's 10th
percentile, median and 90th percentile stand in, and `values_used.source` says `statewide_grid`. `result.workbook` (the county
central values beside the main answer, one well, no river or walls) is kept for the screens that show it.

`assess` keeps everything it returned before and adds `result.mgs_method` (null when the result is not ok), made by
method.js `prepareCounty` (everything that does not depend on the rate, kept with the main answer) and `countyMethod`:

| Field | What it holds |
|---|---|
| `values_used` | `source` ("county_workbook" or "statewide_grid"), `values_version`, `row_key` ("Vernon\|Bedrock"), `engine_version`, the row's `slot`, `aquifer`, `method`, `sources` by report name and `cells` (the workbook cell of each number) |
| `rating` | `{ value: 1 to 5 or null, words, source }`: the row's evidence rating, else the map's |
| `worst` | "Worst case (low T)": low T, low S, low leakance; `drop_ft_at_check`, `with_nearby_pumping_ft`, `rings`, `profile`, `time`, `at_mi` |
| `central` | Central T, S and leakance; `drop_ft_at_check`, `range: { low_ft, high_ft }` (from the high-T case, high T and high S, to the low-T case, always holding the central value), `with_nearby_pumping_ft`, `rings`, `profile`, `time` |
| (curves) | `profile: { mi, drop_ft }` at the main answer's profile distances, and `time: { days, series: [{ mi, drop_ft }], recovery: { days, series } }` at its time-chart distances and days, so a screen can draw the county runs as it draws the main answer. Recovery is the pumping drop on that day less the same pumping started when the pump stopped (superposition). |
| `highest` | The largest drop over the nine T and S pairings (the calculator's row 28: low T is not always the worst case at a distance) |
| `disagreement` | null, or `{ ratio, by, local, model, text, also }`. Rule G two ways: the county central T against the statewide map here (`by: "rule_g"`, more than 3 times apart; `model.drop_ft_at_check` is the main answer's middle), and the workbook's own DISAGREEMENT flag on the row (`by: "workbook_row"`, run against the value the workbook compared its local tests with: the row's `disagreement_against` in the values file, which is the USGS Ozark model's county median or the map, regional or Bootheel value the basis names; the statewide map stands in only when the row names none). Both runs are given; when both apply, the second is in `also`, so the workbook's flag is never dropped. |
| `karst` | null, or rule F for karst Ozark rock (B2): central T with S 0.0002 and with the row's high S (at most 0.02) |
| `site_test` | Rule I: `{ needed, reasons, note, wells_affected, wells_short_before_pumping, wells_short_from_existing_pumping, listed_apart }`. Rating 4 or 5, or the high case of this withdrawal affects a well. Never by size: "large" is undefined. Wells already at or below the estimated pump at drought levels, or taken there by the nearby public pumping alone, are counted on their own and said in `listed_apart`; they are not reasons. |
| `drought` | Step 4: `{ available, note, compared, reaches_pump, short_before_pumping, short_from_existing_pumping, wells }`; each well `{ id, label, drought_level_ft, level_source, pump_depth_ft, pump_depth_estimated: true, water_above_pump_ft, high_case_drop_ft, existing_pumping_drop_ft, affected, status, note }`. `high_case_drop_ft` includes the nearby pumping; `existing_pumping_drop_ft` is the nearby pumping alone (null when none is added). `status` is drought.js `STATUS`: reaches_pump, clear, short_before_pumping or short_from_existing_pumping. |
| `nearby_pumping` | Step 3: `{ available, note, radius_mi, at_mi, total_added_ft, wells: [{ id, label, gpm, source, period, link, distance_mi, drop_added_ft }], other_aquifer, no_rate }` |
| `notes` | Plain sentences: which values each number used, how the two sources relate (with PUB3025), every rule run |

How the county runs are made. Each case is one fixed set of values (values.js `mgsCases`), run on the same rivers, walls,
leakage setting, other wells, well layout and thinning as the main answer, with a river's bed at its middle state. For river
sand pumped 30 days or more the central storage takes the place of the low one (the calculator: "For long pumping in
unconfined alluvium, rely on the central and high columns"). The high case at a neighbor is the largest case there with
the nearby pumping wells added; because less storage always means more drop for any one T, that largest case is always one
of the three low-storage pairings (or the karst low-storage run), so only those are run for the nearby wells. A neighbor
that is itself a listed pumping well gets nothing from its own pumping. Rule I asks about the proposed withdrawal, so each
neighbor also gets the nearby pumping's own high case (the same cases with no new well). A well is affected only when the
high case with the new well reaches the water above its pump, there was water above the pump to begin with, and the nearby
pumping alone does not reach it. The nearby wells have pumped for years and much of their drop is already in the recorded
levels; restarting them on day 0, as the workbook's calculator adds wells, would otherwise let existing pumping set the site
test with no new pumping at all (at 100 gallons a day, 215 wells near Rolla before this rule). Neighbors with no drought level or pump depth keep
their drought rows without a drop. Fields and the drought rows that do not depend on pumping are kept per site, so a new
rate or number of days only refills tables; results do not depend on which question was asked first.

## Common inputs
- well: `{ x, y, gpm, startDay = 0, stopDay = never }`, or `{ x, y, periods: [{ gpm, startDay, stopDay }] }` for seasons
- receptor: `{ x, y }` (a neighbor's well, or any point)
- aquifer: `{ T, S, leakance }`
- boundary: `{ kind: "river" | "wall", x1, y1, x2, y2 }` or `{ kind, x, y, bearing_deg }` (0 = north, 90 = east)

## Functions
| Module | Function | What it answers | Gives back |
|---|---|---|---|
| drawdown.js | `drawdown({wells, receptors, aquifer, day, boundaries})` | Drop at many points | `drops` ft, `sides`, `notes`, `images`, `converged` |
| | `dropAt({wells, aquifer, point, day, boundaries})` | Drop at one point, added up directly | ft |
| | `drawdownOverTime({..., days})` | Drop through pumping and recovery | list of ft per day |
| | `makeField`, `fieldDrops`, `fieldDropsForDraws`, `reachNeeded` | The fast path, for reuse while a slider moves | ft |
| thinning.js | `thinnedDrop(fullDrop, thickness)` | Extra drop as an unconfined aquifer thins | `drop_ft` (null = runs dry), `status` |
| | `fullThicknessDrop(realDrop, thickness)` | The reverse | ft |
| stream.js | `streamShare({T, S, distance_ft, days, bedConductance, wall_ft})` | Share of pumping taken from a stream (rate) | 0 to 1 |
| | `streamVolumeShare({...})` | Share of all water pumped so far | 0 to 1 |
| | `streamLoss({periods, day, ...})` | Stream loss on a day, also after pumping stops | gpm |
| | `dropNearSiltyStream({...})` | Drop where the streambed lets water through slowly | ft |
| pumpingwell.js | `dropInsideWell({gpm, aquifer, days, wellRadius_ft, efficiency, ...})` | Drop in the pumped well | `aquifer_ft`, `inside_ft`, `status` |
| | `canMakeAmount({gpm, drops_ft, room_ft, thickness_ft})` | Can it make the amount | `verdict`, `max_gpm`, `share_of_room` |
| | `wellsNeeded({total_gpm, aquifer, days, room_ft, spacing_ft, ...})` | How many wells, counting their pull on each other | `wells`, `gpm_each`, `drop_ft` |
| | `largeDiameterDrop({gpm, aquifer, days, openRadius_ft, ...})` | Drop in a wide dug or bored well | `drop_ft`, `storage_cap_ft` |
| ensemble.js | `makeDraws({T, S, leakance})`, each `{p10, p50, p90}` | The 400 fixed sets of aquifer values | list of aquifers |
| | `runEnsemble({wells, receptors, boundaries, draws, day, limit_ft, thickness_ft})` | Range at each neighbor, chance over a limit | `p10`, `p50`, `p90` ft, `chanceOver`, `chanceDry` |
| | `summarize({sorted, nDraws, factor, ...})` | The same after a rate change, almost free | same |
| | `sensitivity({wells, point, day, T, S, leakance})` | Which unknown matters most | ft at p10 and p90 of each input |
| solve.js | `largestRate({wells, receptors, aquifer, day, limit_ft, thickness_ft})` | Most one well can pump before a neighbor reaches the limit | `gpm`, `controlling`, `alreadyOver` |
| | `radiusWhereDropIs({well, aquifer, day, drop_ft})` | How far a given drop reaches, open aquifer | ft |
| | `radiusAlong({wells, aquifer, day, boundaries, bearings_deg, drop_ft})` | A ring of equal drop, with rivers and walls | ft per bearing, `stoppedBy` |
| wellfunctions.js | `theisW(u)`, `leakyW(u, rOverB)`, `besselK0`, `besselK1`, `erfc`, `erfcx` | The special functions underneath | no unit |
| boundaries.js | `layOutBoundaries`, `imagesOfWell`, `sideOf` | Mirror-image wells for rivers and walls | |
| units.js | `gpdToGpm`, `gpmToGpd`, `checkAquifer` | Unit changes and input checks | |
| rules.js | `karstStorageRuns`, `disagreement`, `siteTestNeeded`, `storagePlausible`, `rulesMismatch` | Rules F, G and I for each result | |
| drought.js | `pumpComparison`, `wellBase`, `judgeWell`, `droughtLevel`, `pumpDepth`, `methodNotes`, `STATUS` | Drawdown against the water above the pump at drought levels, judged for the proposed withdrawal | rows per well |
| nearby-pumping.js | `nearbyPumping`, `addedDrops` | Wells with public pumping rates, and the drop they add | wells, ft |

## The DNR county workbook's method codes
| Code | Covered by | Not covered |
|---|---|---|
| B1 Ozark, confined and leaky | `drawdown` twice: leakance null (upper bound), then with leakance | |
| B2 Ozark at the surface, karst | `drawdown` twice: low S, then high S; `streamShare` for stream capture | Flow through conduits |
| B3 St. Francois | `drawdown`; add mine dewatering as another well | Direction along fractures |
| B4 Cambrian-Ordovician | `drawdown` with and without leakance; Cap au Gres fault as a wall | Saline water moving south |
| B5 Shallow, low-yield bedrock | `drawdown` for screening | A receptor well test is still the method |
| B6 McNairy and Wilcox | `drawdown`, leakance where the clay is thin, other wells added; Wilcox subcrop edge as a river line | |
| A1 Big-river alluvium | `drawdown` with a river, a wall, or both; run with and without the river; `dropNearSiltyStream` for a silty bed | Delayed yield (Neuman) |
| A2 Bootheel alluvium | `drawdown` with every irrigation well and its season | Delayed yield (Neuman) |
| A3 Tributary alluvium | `drawdown` with two walls and a river; `thinnedDrop`; `streamShare` | |
| D1 Buried valley | `drawdown` with two walls, with or without leakance | Valleys that bend or end |
| D2 Upland drift, wide wells | `largeDiameterDrop` | |
| G1 to G4 | None: these are well tests, signal analysis and flow models | All |

## Rules worth knowing
- **Zero across a river or beyond a wall.** A line is assumed to cut the whole aquifer, so the far side gets exactly 0 and
  `sides` says `across_river` or `beyond_wall`. Show those as "not reached by this method", never as a finding of no effect.
- **Image wells.** Two facing lines need images of images. They are kept out to the distance where u = 20 or r/B = 20,
  whichever is nearer. The amount left out has a written bound in `reachNeeded`.
- **Lines at odd angles.** Lines within 15 degrees of parallel or square are turned to match. At any other angle the farther
  line is left out. Both are reported in `notes`.
- **Thinning.** Add up all wells first, then correct once. Past half the thickness there is no answer: `drop_ft` is null.
- **Percentiles.** T, S and leakance are drawn separately, with no link between them. The 400 draws are the same on every run.
- **Verdict.** "yes" = the bad case (p90) fits in the available water; "stretch" = only the best estimate fits; "no" = neither.

## Speed and accuracy (measured 2026-12-29)
400 draws x 400 wells, processor time: open aquifer 12 ms, with leakage 12 ms, river and wall 52 ms, five wells switching
on and off at different times in a leaky valley 226 ms (over the 150 ms goal). A rate change alone: 0.14 ms. In a headless
Chromium-type browser on the busy shared machine: 73 ms typical, 130 ms on the first run, by the clock, with leakage.

| Check | Result |
|---|---|
| Published W(u), 54 values | all to the last printed digit |
| Published leaky W(u, r/B), 84 values | Rounded strictly: 74 to the last printed digit, 9 one unit off in it (most where the true value ends near a 5, such as 11.22485 printed 11.2248) and 1 two units off. Unrounded, 82 are within one unit (1e-4) and 2 are not: 11.8153 against 11.81542 and 2.9523 against 2.95252, which look like table slips (SciPy and direct integration agree with this engine to 1e-9) |
| Leaky W against SciPy and direct integration | better than 1e-9 for u 1e-12 to 50 and r/B 0 to 10 |
| Fast path | proven within 1.7e-8 in W per well or image; about 2 millionths of a foot at Q/(4πT) = 100 ft |
| Strip valleys against a separate wave-sum answer | within 1e-7 ft plus 1e-8 of the drop (direct), 2e-5 ft (fast), with up to more than 1,000 images |
| Papadopulos-Cooper | 5 digits against SciPy at the well; 31 of 32 published values within 0.6 percent |
| 400 draws against 60,000, 5 test aquifers (2026-12-29) | p10, p50 and p90 typically within 1.5 percent, worst 3.5 percent, for drops over 1 ft on those aquifers |
| 400 draws against 60,000, the two golden cases (2026-12-31, no rivers or walls) | Vernon County at 1 mile: within 2 percent (p50 6.93 against 7.07 ft). At 5 miles: p50 1.80 against 1.75 ft (+3.3 percent), p10 0.252 against 0.232 (+8.6 percent), p90 5.13 against 5.03 (+2.0 percent). Rolla at 1 mile: within 0.6 percent. At 5 miles: p90 within 2.1 percent, p50 0.147 against 0.120 ft (+22 percent; 0.124 with 20,000 draws), because the middle draw there sits on the steep front of the cone. So the sampling error can pass 3.5 percent for a drop over 1 ft (Vernon at 5 miles), and a middle under about 1 ft is good to one significant figure only |
| golden.json (`tests/golden.test.js`) | 224 cases from formulas (425 engine answers: drop cases run through both the direct and the fast path), all within their tolerances, rerun on every change. 43 more cases from a MODFLOW 6 grid model were checked once in the lab on 2026-12-29, against an earlier engine; their grid results are not in this repository, so they are not part of the test set (DEC-91) |

## Sources
Opened and used: Ferris and others (1962) USGS WSP 1536-E; Lohman (1972) USGS PP 708; Reed (1980) USGS TWRI 3-B3; Jenkins (1968)
USGS TWRI 4-D1; USGS Circular 1376, box C; USGS OFR 2008-1166; the Start Here, Methods, Drawdown Calculator and Aquifer Values
sheets of the DNR county workbook, reviewed by Missouri Geological Survey staff on December 30, 2026; MoDNR PUB3025.
Named but not read (formulas taken from the reports above or from standard use): Theis (1935); Hantush and Jacob (1955);
Glover and Balmer (1954); Jacob (1963); Papadopulos and Cooper (1967); Hunt (1999); Stehfest (1970); McKay and others (1979);
Hickernell (1998). The drop formula in `dropNearSiltyStream` is from Hunt (1999) by memory of its form, not from an opened copy; the
tests check it against the physics of the streambed and both limits.
