# Drawdown methods and math

DRAFT. This drawdown tool is still being built and checked. Its results are not to be used for any purpose yet.

This is the supplement for technical reviewers of Drawdown, a tool of the Missouri Water Data Hub, and of the
Drawdown section of the Site survey report, which runs the same engine. It writes out every equation the tool uses, the county rules A to
I, and two cases worked step by step so that a reviewer can redo them by hand. Each section names the file and the
function that carries the math, so the code can be read beside the text.

The page on the site, `site/drawdown/methods.html`, is made from `docs/METHODS_DRAWDOWN.md` by
`scripts/make_methods_page.py`. It is reached from Drawdown's "How this was made" screens and from the report's "Methods and math" line.

Worked with engine version `2026.12.31.5` and values version `mgs-2026-12-30.2`. Every number in the worked cases comes
from `site/drawdown/engine/tests/golden/cases.json`, which records those two versions. Every number in the small checks
comes from `site/drawdown/engine/tests/golden/golden.json`, the independent math cases, or from the test named beside it.

One caution governs everything below. The tool gives screening numbers from public data. Neither of its value sources
replaces a site aquifer test. MoDNR's pump-test guidance, PUB3025, says: "Due to Missouri’s geology, transmissivity
values are only locally accurate, and cannot be applied to other locations."

## Contents

- [1. Units and symbols](#1-units-and-symbols)
- [2. One well: Theis](#2-one-well-theis)
- [3. Water leaking in: Hantush and Jacob](#3-water-leaking-in-hantush-and-jacob)
- [4. Several wells, start and stop days, recovery](#4-several-wells-start-and-stop-days-recovery)
- [5. Rivers and barriers: image wells](#5-rivers-and-barriers-image-wells)
- [6. Reading T from a pump test: Cooper and Jacob](#6-reading-t-from-a-pump-test-cooper-and-jacob)
- [7. Specific capacity to T](#7-specific-capacity-to-t)
- [8. Thinning of unconfined aquifers](#8-thinning-of-unconfined-aquifers)
- [9. Stream share](#9-stream-share)
- [10. The likely range: how the 400 draws are built](#10-the-likely-range-how-the-400-draws-are-built)
- [11. The county values: rules A to I](#11-the-county-values-rules-a-to-i)
- [12. The two value sources and how they relate](#12-the-two-value-sources-and-how-they-relate)
- [13. Drought water levels and the water above the pump](#13-drought-water-levels-and-the-water-above-the-pump)
- [14. Other pumping wells nearby](#14-other-pumping-wells-nearby)
- [15. Worked case: Vernon County](#15-worked-case-vernon-county)
- [16. Worked case: 2 miles north of Rolla](#16-worked-case-2-miles-north-of-rolla)
- [17. How the method is checked](#17-how-the-method-is-checked)
- [18. What the method does not cover](#18-what-the-method-does-not-cover)
- [19. Where the code is](#19-where-the-code-is)
- [20. Sources](#20-sources)

## 1. Units and symbols

The engine works in feet, days and gallons per minute everywhere (`site/drawdown/engine/units.js`).

| Symbol | Meaning | Unit |
|---|---|---|
| Q | Pumping rate | gallons a minute (gpm), or ft³/day in the equations |
| T | Transmissivity: how easily water moves through the whole thickness of the aquifer | ft²/day |
| S | Storage coefficient (specific yield where the aquifer is unconfined) | none |
| L | Leakance of the confining layer above: its vertical conductivity divided by its thickness | 1/day |
| B | Leakage factor, B = √(T / L) | ft |
| r | Distance from the pumping well to the point read | ft |
| t | Time since pumping started | days |
| u | Theis argument, u = r² S / (4 T t) | none |
| s | Drop in water level (drawdown) | ft |
| W(u), W(u, r/B) | Theis and Hantush-Jacob well functions | none |
| b | Saturated thickness of an unconfined aquifer before pumping | ft |
| d | Distance from the pumping well to a stream | ft |

Conversions used in every case:

```equation
1 gpm = 1,440 minutes × 231 in³ ÷ 1,728 in³/ft³ = 192.5 ft³/day   (exactly)
1,000,000 gallons a day ÷ 1,440 = 694.444 gpm
694.444 gpm × 192.5 = 133,681 ft³/day
1 mile = 5,280 ft, so 5 miles = 26,400 ft
```

## 2. One well: Theis

The drop at distance r after t days of pumping at a steady rate Q from a confined aquifer with no leakage:

```equation
s = Q / (4 π T) × W(u)
u = r² S / (4 T t)
W(u) = ∫ from u to ∞ of e^(−y) / y dy
     = −0.5772 − ln u + u − u²/(2 × 2!) + u³/(3 × 3!) − ...
```

The aquifer is taken as uniform and endless, the well as open to its whole thickness, and the water as coming only from
storage. Rivers, walls, leakage and thinning are added by the sections that follow.

Check you can redo (golden case `theis-001`, the shared test case: 1 million gallons a day for 180 days):

| Step | Value |
|---|---|
| Inputs | Q = 694.4 gpm, T = 7,661 ft²/day, S = 0.000517, r = 5,280 ft, t = 180 days |
| Q in ft³/day | 694.4 × 192.5 = 133,672 |
| Q / (4 π T) | 133,672 / (4 π × 7,661) = 1.38850 ft |
| u | 5,280² × 0.000517 / (4 × 7,661 × 180) = 0.0026130 |
| W(u) | −0.5772 − ln 0.0026130 + 0.0026130 − ... = 5.37265 |
| s | 1.38850 × 5.37265 = 7.4599 ft |
| Independent answer | 7.459910811 ft (SciPy integration of the well-function integral) |

Code: `theisW` in `site/drawdown/engine/wellfunctions.js` (the series up to u = 1, a continued fraction above, about 14
correct digits); `wellFunctionAt` and `dropAt` in `site/drawdown/engine/drawdown.js`. The values pipeline has its own
copy for rule B2: `theis_w` and `theis_drawdown` in `pipeline/drawdown_values/rules.py`.

Sources: Theis (1935), p. 3, equation 4 of the 1952 reprint; Ferris and others (1962), p. 92 and 93; Lohman (1972), p. 15.

## 3. Water leaking in: Hantush and Jacob

Where a confining layer is mapped above the pumped rock (shale and tight limestone over the Ozark aquifer, or the St.
Francois shale over the St. Francois aquifer), water leaks down through it as the level below falls. The drop is then:

```equation
s = Q / (4 π T) × W(u, r/B)
W(u, r/B) = ∫ from u to ∞ of (1/y) × exp( −y − (r/B)² / (4 y) ) dy
B = √(T / L)
After a long time it settles at:  s = Q / (2 π T) × K0(r/B)
```

K0 is the modified Bessel function of the second kind, order zero. With L = 0 the leaky function is the Theis function.
The layer above is assumed to hold its own level, and the confining layer is assumed to give up no stored water of its
own. If the layer above also falls, the real drop is larger; if the confining layer releases stored water, the real
early drop is smaller.

Check you can redo (golden case `leaky-001`, the Theis case above with L = 0.000001 a day):

| Step | Value |
|---|---|
| B | √(7,661 / 0.000001) = 87,527 ft |
| r/B | 5,280 / 87,527 = 0.060324 |
| u | 0.0026130, as in section 2 |
| W(u, r/B) | 5.05824 (read from a table of the leaky well function, or integrate) |
| s | 1.38850 × 5.05824 = 7.0234 ft |
| Independent answer | 7.023353503 ft |
| Settled drop, for comparison | Q / (2 π T) × K0(0.060324) = 8.13 ft, not yet reached at 180 days |

Code: `leakyW` in `site/drawdown/engine/wellfunctions.js` (the Hantush and Jacob series, with the rule
W(u, b) = 2 K0(b) − W(b²/(4u), b) used first when u is below b/2; direct integration, `leakyByIntegration`, above r/B of
15) and `besselK0`. Leakance comes from the statewide map (`valuesFor` in `site/drawdown/engine/values.js`), or from the
county row for the county runs (section 12).

Sources: Hantush and Jacob (1955), formula as printed in Reed (1980), p. 21; Lohman (1972), p. 30; the Bessel table in
Ferris and others (1962), p. 115.

## 4. Several wells, start and stop days, recovery

The flow equation is linear in the drop, so drops from several wells, and from changes in one well's rate, add:

```equation
s(x, y, t) = Σ over wells i and their rate changes k of
             ΔQ(i,k) × 192.5 / (4 π T) × W( u(i,k), r(i)/B )
u(i,k) = r(i)² S / (4 T (t − t(i,k)))      counted only when t is after t(i,k)
```

A well that starts at day 0 is one change of +Q at day 0. A well that stops is a second change of −Q on its stop day: an
equal well starts putting water back. That is how recovery after pumping is worked out.

Two checks you can redo:

| Case | Steps | Drop | Independent answer |
|---|---|---|---|
| `multi-001`: wells at (0, 0) pumping 694.4 gpm and at (5,280 ft, 0) pumping 300 gpm, T 7,661, S 0.000517, 180 days, point halfway | r = 2,640 ft to each well; u = 2,640² × 0.000517 / (4 × 7,661 × 180) = 0.00065325; W = 6.75699; drops 694.4 × 192.5 / (4 π × 7,661) × 6.75699 = 9.38206 ft and 300 × 192.5 / (4 π × 7,661) × 6.75699 = 4.05331 ft | 13.4354 ft | 13.43536682 ft |
| `recovery-001`: 694.4 gpm for 180 days, read at day 181, 5,280 ft away, T 7,661, S 0.000517 | u at 181 days = 0.0025986, W = 5.37818; u at 1 day after the stop = 0.470341, W = 0.597424; s = 1.38850 × (5.37818 − 0.597424) | 6.6381 ft | 6.638061453 ft |

Adding drops is exact while the aquifer keeps its full thickness. In an unconfined aquifer it is close, and the thinning
correction of section 8 is applied once, to the total.

Code: `rateChanges` and `dropAt` in `site/drawdown/engine/drawdown.js` add the terms directly. For hundreds of points
and 400 sets of values, `makeField` and `fieldDropsForDraws` in the same file read the well function from a table in
ln(distance) with quintic Hermite steps. Its proven error is below 1.7 × 10⁻⁸ in W per well or image, about two millionths
of a foot when Q / (4 π T) is 100 ft. The tests hold both paths to the same answers.

Sources: Reed (1980), p. 3; Ferris and others (1962), p. 100 (recovery); Jacob (1963), p. 255 (when adding is exact);
Reeves (2008), p. 3.

## 5. Rivers and barriers: image wells

A straight river that cuts the whole aquifer holds its level. A straight barrier, such as a bluff, a valley side or a
sealing fault, passes no water. Each is replaced by an image well, the same distance beyond the line:

```equation
River:    image well puts water IN at rate Q     s = Q / (4 π T) × [ W(u_real) − W(u_image) ]
Barrier:  image well PUMPS at rate Q             s = Q / (4 π T) × [ W(u_real) + W(u_image) ]
u_image = r_image² S / (4 T t),  r_image = distance from the point to the image well
```

On a river the two terms cancel, so the river's level never moves. On a barrier they pull equally, so no water crosses
it. Two facing lines a distance w apart (a valley) act like two facing mirrors. With the well at position c measured
square to the lines, one line at position a and the other at a + w, the images are:

```equation
at c + 2 n w           with sign (sa × sb)^n
at 2a − c + 2 n w      with sign sa × (sa × sb)^n
for every integer n (..., −2, −1, 0, 1, 2, ...), negative as well as positive
sa = the sign of the line at a, sb = the sign of the line at a + w:
         −1 for a river line, +1 for a barrier line
```

Images are added outward until u reaches 20 or r/B reaches 20, whichever comes first. At u = 20 one image adds
W = 10⁻¹⁰. The bound on everything left out is written in `reachNeeded`. Lines within 15 degrees of parallel or of a
right angle are turned to match exactly; a line at any other angle is left out, and the method notes say so. A point on
the far side of a river or a barrier gets exactly 0 from that well, because the line is assumed to cut the whole aquifer.
The screens show that as "not reached by this method", never as a finding of no effect.

Which wells get these lines. `boundariesFor` in `site/drawdown/engine/method.js` makes river and barrier lines for three
kinds of well only, and no other well gets one at any distance:

| The well draws from | Lines | Where they come from |
|---|---|---|
| River and lowland sand (ALV) | The valley edges as barriers, and the river as a river line | The mapped valley's edges within 25 miles (5 miles in the Bootheel lowlands). The river is used only when it does not dry up and its August flow is at least the pumping rate. In the Bootheel lowlands a stream with a mean flow under 1,000 cubic feet a second (a ditch or small stream) is left out. |
| A buried glacial valley (BVD) | The two edges of the channel, as barriers | The cells where the buried valley is mapped. |
| The Ozark aquifer in a county north of the Missouri River (the Cambrian-Ordovician aquifer) | The Cap au Gres fault, as a barrier, when it is within 10 miles | The mapped fault line. |

Every other well, including every Ozark bedrock well south of the Missouri River, gets no river or barrier line. The
image well assumes the line cuts the whole aquifer, which a river over deep rock does not. A mapped fault within 5 miles
of a rock well is run only as a second look (`nearFault`), never in the answers.

Two checks you can redo (T 20,000 ft²/day, S 0.15, 1,000 gpm, 180 days, so Q / (4 π T) = 192,500 / (4 π × 20,000) =
0.765933 ft):

| Case | Steps | Drop | Independent answer |
|---|---|---|---|
| `river-001`: river along x = 2,000 ft, point at x = −1,000 ft | Real well 1,000 ft away: u = 1,000² × 0.15 / (4 × 20,000 × 180) = 0.0104167, W = 3.99752. Image at x = 4,000 ft, 5,000 ft away: u = 0.260417, W = 1.01265. s = 0.765933 × (3.99752 − 1.01265) | 2.2862 ft | 2.286209242 ft |
| `wall-001`: barrier along x = 2,000 ft, point at x = 1,000 ft | Real well 1,000 ft away: W = 3.99752. Image at x = 4,000 ft, 3,000 ft away: u = 0.09375, W = 1.88151. s = 0.765933 × (3.99752 + 1.88151) | 4.5029 ft | 4.502942359 ft |

The riverbed. Silt on the bed holds water back, which works like moving the river farther from the well. For a bed of
leakance L under a river of width w the extra distance is B / tanh(w / B), with B = √(T / L). Near a river the tool
mixes three states of the bed across its 400 draws: an open bed (no extra distance, 40 percent of draws), a partly
silted bed (270 ft, 40 percent) and a silted bed (1,800 ft, 20 percent). The 270 ft is the high end of the one published
case found, the Missouri River model at Kansas City (Kelly, 1996, table 1 and p. 31). No published value was found for a
badly silted reach, so 1,800 ft is assumed, the high end used by the hub's present public tool. The county runs use the
partly silted state.

Code: `layOutBoundaries`, `imagesOfWell` and `sideOf` in `site/drawdown/engine/boundaries.js`; `reachNeeded` in
`site/drawdown/engine/drawdown.js`; `RIVERBED`, `linesWithBed` and `makeMixedField` in
`site/drawdown/engine/riverbed.js`; where the lines come from (valley edges, river channels, faults): `boundariesFor`,
`valleyLines`, `channelLines`, `faultLine` and `nearFault` in `site/drawdown/engine/method.js`.

Sources: Ferris and others (1962), p. 145 to 148 and p. 156; Kelly (1996), table 1 and p. 31.

## 6. Reading T from a pump test: Cooper and Jacob

This is how T is read from the time-drawdown readings of a pump test (county rule B1). When u is small, the terms of the
Theis series after ln u are small, and the drop grows in a straight line with the logarithm of time:

```equation
W(u) ≈ −0.5772 − ln u
s ≈ Q / (4 π T) × ln( 2.25 T t / (r² S) )
  = 2.303 Q / (4 π T) × log10( 2.25 T t / (r² S) )
Δs per log cycle of time = 2.303 Q / (4 π T),  so  T = 2.303 Q / (4 π Δs)
```

How close the straight line is, on the Theis check of section 2 (u = 0.0026): 1.38850 × ln(2.25 × 7,661 × 180 / (5,280² ×
0.000517)) = 7.4589 ft, against 7.4599 ft from the full well function.

Rule B1 as the code runs it: keep the readings from 15 minutes on (the MGS-reviewed workbook governs; the older rules
guide said 30), fit drawdown against log10(minutes) by least squares, and take T from the slope. A slope that does not
rise gives no T, and rule B2 is used instead. Rule B3: when an analysis drew more than one line, the last (late-time)
line is used, because late readings reflect the wider aquifer. Storage is not taken from these tests (rule F).

Check you can redo (the test `TestB1.test_formula` in `pipeline/drawdown_values/tests/test_rules.py`):

| Step | Value |
|---|---|
| Readings | 10.0 ft at 15 minutes and 17.6 ft at 150 minutes, pumping 101.5 gpm |
| Δs per log cycle | 17.6 − 10.0 = 7.6 ft (one log cycle, 15 to 150 minutes) |
| Q in ft³/day | 101.5 × 192.5 = 19,538.75 |
| T | 2.3026 × 19,538.75 / (4 π × 7.6) = 44,990 / 95.504 = 471.1 ft²/day |
| `b1_cooper_jacob` | 471.07 ft²/day |

Code: `b1_fit_window`, `b1_cooper_jacob` and `b3_late_line` in `pipeline/drawdown_values/rules.py`; the same rules
written separately in `pipeline/drawdown_values/rules_second.py`.

Source: Cooper and Jacob (1946).

## 7. Specific capacity to T

Many public well records give only one pumping rate and one drawdown. Their ratio, Q/s in gpm per foot, is the specific
capacity. Two county rules turn it into T.

Rule B2 (no straight line to fit): solve the Theis equation at the well's own radius for one day of pumping, with no
allowance for well loss:

```equation
s_well = Q / (4 π T) × W( r_w² S / (4 T × 1 day) )
r_w = half the well diameter;  S = 0.0001 for bedrock, 0.001 for glacial drift, 0.2 for alluvium
Solve for T by halving the range on a log scale, from 0.0001 to 100,000,000 ft²/day (200 halvings)
```

Leaving out well loss tends to make T come out low.

Check you can redo (the inputs of `test_solved_T_gives_back_the_drawdown` in
`pipeline/drawdown_values/tests/test_rules.py`): 980 gpm and 25 ft of drawdown, a specific capacity of 39.2 gpm/ft, in a
10-inch alluvial well (r_w = 0.41667 ft, S = 0.2). `b2_theis_from_yield` gives T = 7,892.3 ft²/day (7,892 to the
foot). Back-substitution, with T = 7,892.3: u = 0.41667² × 0.2 / (4 × 7,892.3 × 1) = 1.0999 × 10⁻⁶, W(u) = 13.1431,
Q / (4 π T) = 188,650 / (4 π × 7,892.3) = 1.90214 ft, s = 1.90214 × 13.1431 = 25.000 ft. (Rounding T to 7,892 first
gives 1.90222 ft and 25.001 ft.)

Rule H (river alluvium reported by river, not by county, in USGS Water-Resources Investigations Report 82-27, table 8):

```equation
T = 267 × specific capacity   (ft²/day, with specific capacity in gpm per foot)
low = 0.5 × T,  high = 1.5 × T
```

Check you can redo, from the basis of the Andrew County Tributary row ("Platte River: specific capacity 4.1, about
1,095"): 267 × 4.1 = 1,094.7 ft²/day, with a range of 547 to 1,642 ft²/day.

Code: `b2_storage`, `b2_theis_from_yield` and `h_pooled_alluvium` in `pipeline/drawdown_values/rules.py`;
`pooled_rivers` and `stream_alluvium` in `pipeline/drawdown_values/build_values.py` read the river values from the row
bases.

Sources: Theis (1935); Skelton and others (1982), table 8, for the river values; the DNR county workbook, reviewed by
Missouri Geological Survey staff, for the 267 factor and the half to 1.5 times range.

## 8. Thinning of unconfined aquifers

In river and lowland sand the water table is the top of the aquifer, so pumping thins the very layer the water flows
through, and the drop is larger than the confined equations give. With s′ the drop worked out as if the aquifer kept its
full thickness b:

```equation
s′ = s − s² / (2 b)                       (Jacob, 1963)
s  = b × ( 1 − √(1 − 2 s′ / b) )
   = 2 s′ / ( 1 + √(1 − 2 s′ / b) )       (the same, written to keep every digit of a small drop)
No answer when s′ is more than b / 2: the aquifer cannot give that much water there ("could run dry").
```

The full-thickness drops of every well and image are added first, and the total is corrected once. The tool calls the
correction small under 10 percent of the thickness, corrected from 10 to 50 percent, and large over 50 percent, where a
flow model is the better tool. In rock the drop at a point is instead capped at the most the water can fall there: from
the resting water level to the bottom of the pumped aquifer.

Check you can redo (golden case `thinning-001`): s′ = 5 ft, b = 100 ft. s = 100 × (1 − √0.9) = 5.1317 ft (independent
answer 5.131670195 ft).

Code: `thinnedDrop` and `fullThicknessDrop` in `site/drawdown/engine/thinning.js`; applied to every draw in `summarize`
in `site/drawdown/engine/ensemble.js` and to each result in `assess` (`site/drawdown/engine/assess.js`).

Sources: Jacob (1963), p. 248, equation 5; Lohman (1972), p. 12, equation 33.

## 9. Stream share

The share of the pumping rate that comes out of a nearby stream after t days, for a stream that cuts the whole aquifer
with an open bed:

```equation
Qs / Q = erfc(z),   z = √( d² S / (4 T t) )
Share of all water pumped so far:  V / (Q t) = (1 + 2 z²) erfc(z) − (2 z / √π) × exp(−z²)
```

With a silted bed of conductance c (bed conductivity × stream width ÷ bed thickness, ft/day):

```equation
Qs / Q = erfc(z) − exp(a² + 2 a z) × erfc(a + z),   a = √( c² t / (4 S T) )
```

With a barrier behind the well, w from the stream, the image wells of section 5 give, with L = √(4 T t / S):

```equation
Qs / Q = Σ over k of (−1)^k × [ erfc( (2 k w + d) / L ) + erfc( (2 (k + 1) w − d) / L ) ]
```

After pumping stops the stream keeps losing water for a while; that is worked out by superposition, as in section 4.

Check you can redo (golden case `stream_share-001`): T 20,000 ft²/day, S 0.15, d = 2,000 ft, 180 days.
z = √(2,000² × 0.15 / (4 × 20,000 × 180)) = 0.204124; erfc(0.204124) = 0.77283 (independent answer 0.7728299927). So at
day 180, 77 percent of the water being pumped is water the stream would otherwise carry. The share of all the water
pumped by then is 0.6163.

Code: `streamShare`, `streamVolumeShare`, `streamLoss` and `dropNearSiltyStream` in `site/drawdown/engine/stream.js`;
used with the map's middle values in `assess` (`site/drawdown/engine/assess.js`).

Sources: Glover and Balmer (1954), formula as printed in Barlow and Leake (2012), p. 56, box C, equation C1; Jenkins
(1968), p. 17, equation 10, and p. 4; Reeves (2008), p. 4, equations 5 and 12, for the silted bed of Hunt (1999).

## 10. The likely range: how the 400 draws are built

The statewide map's answer and its likely range come from 400 draws of the map's values (section 12 says how this
answer relates to the county runs). For the pumped aquifer at the point the map gives a 10th percentile, a median and a
90th percentile of T, S and leakance. T for drops at a distance is the
average of the mapped values within 2 miles, on a log scale. S is the storage for the length of pumping.

Each value is drawn from a lognormal curve that passes through its three percentiles, with its own spread below and
above the median:

```equation
v(z) = p50 × exp( (z / 1.2815516) × ln(p50 / p10) )    when z < 0
v(z) = p50 × exp( (z / 1.2815516) × ln(p90 / p50) )    when z ≥ 0
1.2815516 = the 90th percentile of a standard bell curve (Z90 in ensemble.js)
```

The 400 draws are spread evenly (Latin hypercube sampling). Each value's range is cut into 400 slices of equal chance and
every slice is used once, at its middle: slice j has z = Φ⁻¹((j + 0.5) / 400), where Φ⁻¹ is the inverse of the standard
bell curve. Draw i takes T from slice i, S from slice (251 i + 57) mod 400 and leakance from slice (169 i + 46) mod 400,
a fixed order that covers the combinations of the three more evenly than shuffling. T, S and leakance are drawn
independently: no public Missouri data set was used to set a link between them. The 400 draws are the same on every run.
Near a river each draw also gets one of the three riverbed states of section 5, in their 40, 40 and 20 percent shares.

Every draw runs the whole problem (all wells and images, the riverbed, thinning), so each point gets 400 drops. They are
sorted, and percentiles are read with Hazen's rule: the p-th percentile sits at place 400 p − 0.5, counting the smallest
drop as place 0, with straight-line steps between places. So p10 is halfway between the 40th and 41st smallest drops, p50
halfway between the 200th and 201st, and p90 halfway between the 360th and 361st. The map's answer is the p50 drop, and
its likely range is p10 to p90. The p50 of 400 drops is not the drop at the median values (section 15 shows the difference).

Check you can redo (the first draw at Vernon County, from the statewide map values in section 15):

| Step | Value |
|---|---|
| Slice 0 for T | z = Φ⁻¹(0.5 / 400) = Φ⁻¹(0.00125) = −3.02334 |
| T | 5,198.33 × exp( (−3.02334 / 1.2815516) × ln(5,198.33 / 1,999.29) ) = 5,198.33 × exp(−2.35913 × 0.955545) = 545.58 ft²/day |
| Slices for S and leakance | (251 × 0 + 57) mod 400 = 57 and (169 × 0 + 46) mod 400 = 46 |
| All 400 T values | give back p10 1,999.27, p50 5,198.33 and p90 13,486.9 ft²/day, within 0.01 percent of the map's three values |

Accuracy. Against 60,000 draws, the 400 give p10, p50 and p90 typically within 1.5 percent and at worst within 3.5 percent,
for drops over 1 ft, in five test aquifers (`site/drawdown/engine/ENGINE.md`). Far out in the cone the error can be
larger. At the 5-mile reading point of the two worked cases, against 60,000 draws of the same values (`makeDraws` with a
count of 60,000): Vernon County's p50 of 1.804 ft is 3.3 percent high (1.747 ft), its p10 of 0.252 ft is 9 percent high
(0.232 ft) and its p90 of 5.127 ft is 2 percent high (5.028 ft); 2 miles north of Rolla the p50 of 0.147 ft is 22 percent
high (0.120 ft) and the p90 of 10.99 ft is 2 percent low (11.23 ft). At 1 mile every one of the six is within 2 percent.
The 400 draws are the same on every run, so the tool repeats these numbers exactly; the difference is the sampling error
of 400 draws, not a fault in the code.

Code: `normalPoint`, `evenScores`, `makeDraws`, `percentile`, `runEnsemble`, `summarize` and `sensitivity` in
`site/drawdown/engine/ensemble.js`; `valuesFor` in `site/drawdown/engine/values.js`; the riverbed state of each draw in
`site/drawdown/engine/riverbed.js`; `rangeAt` in `site/drawdown/engine/assess.js`.

Sources: McKay, Beckman and Conover (1979), as described in Wyss and Jorgensen (1998), p. 3.

## 11. The county values: rules A to I

The county values come from the DNR county workbook, reviewed by Missouri Geological Survey staff on December 30, 2026.
For each county and aquifer slot (360 rows) it gives a low, central and high T and S, leakance where it applies, an
evidence rating and the sources by report name. Rules A to I turn pump tests, public well records, published reports and
the USGS models into those numbers.

Where the older plain-language rules guide and the workbook's Start Here sheet differ, the workbook governs:

- Cooper-Jacob straight-line fits start at 15 minutes (the guide said 30).
- The 5 ft and 50 gpm floors apply only to the Ozark, Cambrian-Ordovician, St. Francois and Wilcox aquifers, not to
  glacial drift or alluvium.
- A "large" withdrawal is undefined, so no withdrawal size alone calls for a site test.
- SPADE well 1 and Eureka well 9 are removed: no measurable drawdown.
- The St. Clair County test is listed, not used.

| Rule | What it says | Function |
|---|---|---|
| A1 | Tests MGS marked questionable or bad (words such as "questionable", "do not use", "did not stress", "too short") are listed, not used. | `a1_flagged` |
| A2 | Tests with no measurable drawdown (too small to measure, barely moved, recovered while pumping, below the airline) are not used. With almost no drawdown the worked-out T comes out very high, which would make the drop at neighbors look too small. SPADE well 1 (Montgomery County) and Eureka well 9 (St. Louis County) are removed. | `a2_no_measurable_drawdown` |
| A3 | Yield-and-drawdown records under 5 ft of drawdown or under 50 gpm are not used, in the Ozark, Cambrian-Ordovician, St. Francois and Wilcox aquifers only. Reading error swamps a small drop. | `a3_below_floor` |
| A4 | A usable pump test replaces the public well record of the same well (same county, district number and well number, and a shared name word). | `a4_test_beats_record` |
| B1 | T from a Cooper-Jacob straight line, readings from 15 minutes on (section 6). | `b1_cooper_jacob` |
| B2 | No straight line: T from the rate and drawdown by Theis, 1 day, no well loss (section 7). | `b2_theis_from_yield` |
| B3 | Several lines on one analysis: the last (late-time) line. | `b3_late_line` |
| C | Evidence rating: 1 a published aquifer test in the county; 2 well tests at 3 or more wells; 3 well tests at 1 or 2 wells, plus a model; 4 a calibrated model only; 5 a regional or analog value. | `c_rating` |
| D | The central T, from the first step that applies: (1) a published aquifer test in the county (geometric mean of its values); (2) the median of 3 or more wells; (3) for 2 wells, their geometric mean; (4) for 1 well, the geometric mean of that well and the USGS model median, or else the regional or map value; (5) with no local well, the geometric mean of the USGS model median and 984 ft²/day (Ozark bedrock rows, methods B1 and B2, only; elsewhere the model median alone), or else the map or regional value. Repeat analyses of one well are averaged first (geometric mean). With 3 or more pump-tested wells the rough yield-and-drawdown estimates are left out. | `d_central`, `local_wells`, `well_values` |
| E | Low and high T: with 5 or more wells, the 10th and 90th percentiles; with 3 or 4, the full spread; with 1 or 2, the full spread widened to cover the model range; with none, the model range. The range is also widened to cover any other value the central value rests on (the model or regional value one or two wells are blended with; the model median and 984 ft²/day of step 5). In Ozark bedrock, buried valley and river alluvium rows it is also widened to cover every T the county's published tests give, and in Ozark bedrock rows every T the county's published reports give (the WR-41 range for Phelps County, section 16). | `e_low_high`, `ladder` and `cover_values` in `build_values.py` |
| F | Storage comes from USGS reports and models, not from the pump tests (nearly all measured only the pumped well). Values from 0.00001 to 0.3 are plausible. In karst Ozark rock (method B2) the drop is run twice: S 0.0002 for the quick, deep response and the row's high S, at most 0.02, for long-term draining. | `f_storage`, `f_plausible`, `f_karst_runs` |
| G | Local and model values more than 3 times apart: DISAGREEMENT, and both are run. Exactly 3 times is not flagged. | `g_disagreement` |
| H | River-pooled alluvium: T = 267 ft²/day per gpm/ft of specific capacity, range half to 1.5 times (section 7). | `h_pooled_alluvium` |
| I | A site aquifer test (method G2) is needed before a finding when the evidence rating is 4 or 5, or when this withdrawal's high case affects a neighboring well (section 13; a well already at its pump before any new pumping, or taken there by the nearby public pumping alone, does not count). Never by withdrawal size: a "large" withdrawal is undefined. | `i_site_test` |

The functions are in `pipeline/drawdown_values/rules.py`. The same rules were written a second time, separately, with
the same names, in `pipeline/drawdown_values/rules_second.py`, and `tests/test_rules_agree.py` holds the two together.
Rules F (karst runs), G and I also run in the browser for each result: `karstStorageRuns`, `disagreement` and
`siteTestNeeded` in `site/drawdown/engine/rules.js`, held to the Python answers by
`site/drawdown/engine/tests/fixtures/rules_shared.json`.

The 984 ft²/day in rule D is the middle value of 421 lower Ozark wells in Hays and others (2016), table 4, p. 25, so it is
used only for Ozark bedrock rows, methods B1 and B2 (`ozark_bedrock` in `build_values.py` passes it to `d_central`; the
other routes pass none). The
settings are written once, in the `rules` block at the top of `site/drawdown/data/values/county_values.json`:

| Setting | Value |
|---|---|
| A3 floors | 5 ft of drawdown and 50 gpm; Ozark, Cambrian-Ordovician, St. Francois and Wilcox only |
| B1 fit start | 15 minutes |
| D fallback T | 984 ft²/day |
| G ratio | 3 |
| H factor | 267 ft²/day per gpm/ft |
| F plausible storage | 0.00001 to 0.3 |
| F karst storage | low 0.0002, high at most 0.02 |
| Large withdrawal | not defined (null) |

How well the rules reproduce the workbook. `pipeline/drawdown_values/build_values.py` runs rules A to I on the workbook's
own records for each of its 360 Aquifer Values rows and compares our low, central and high T and S and the rating with
the workbook's, within 0.6 percent (the workbook rounds to three significant figures). The published values stay the
workbook's; ours are the check, and nothing is forced to match. Result, in
`site/drawdown/data/values/reproduction.md`: 66 rows match in every value, 110 differ (each listed with the reason), and
184 have nothing that differs but at least one value that is written nowhere the rules can read. By part: T agrees in
219 rows, differs in 106 and is untraced in 35; S agrees in 99, differs in 3 and is untraced in 258; the rating agrees in
338 and differs in 22.

## 12. The two value sources and how they relate

The tool has two sources for T, S and leakance.

- The statewide map (`site/drawdown/data/grid/`): the calibrated rock and sand maps, built from tested wells, driller
  logs and published USGS models. It changes from place to place and gives a 10th percentile, median and 90th percentile
  at every point. It gives the statewide answer, the middle of 400 draws with its likely range (section 10), as the tool
  always has.
- The county values file (`site/drawdown/data/values/county_values.json`, values version `mgs-2026-12-30.2`): one row
  per county and aquifer slot, made by `pipeline/drawdown_values` from the DNR county workbook, reviewed by Missouri
  Geological Survey staff. Each number keeps the workbook cell it came from.

For the county and the aquifer the well draws from, the county row sets the worst case, the central value and its
range, the evidence rating and the site-test check. The statewide map's answer at the point, with its 400-draw range,
is reported beside them as the second answer. Rule G compares the county's central T with the map's median T there
(the 2-mile average of section 10): when the two are more than 3 times apart, it flags a DISAGREEMENT and both runs are
shown. A row the workbook itself flags DISAGREEMENT is also run a second time, with the value the workbook compared its
local tests with: the USGS Ozark model's county median, or the map, regional or Bootheel value the row's basis names
(`disagreement_against` in the values file; `comparisonOf` in `site/drawdown/engine/method.js`). Where the county file
has no row for the slot, the statewide map's 10th percentile, median and 90th percentile stand in, and the result says
so (`values_used.source` is `statewide_grid`). Every result names the source it used, the row, the values version and
the engine version.

Which row: `workbookRow` in `site/drawdown/engine/method.js`, by the aquifer the well draws from. The first row named
that the county has is used:

| The well draws from | County row used |
|---|---|
| Ozark aquifer (and the Cambrian-Ordovician aquifer north of the Missouri River) | Bedrock, only when that row is an Ozark method (B1, B2 or B4): in some northern counties the Bedrock row is the shallow limestone |
| St. Francois aquifer | St. Francois; else Bedrock, only when that row is method B3 |
| Mississippian limestone | Springfield Plateau; else Shallow Mississippian; else Bedrock, only when that row is method B5 |
| Pennsylvanian rock | Bedrock, only when that row is method B5 |
| River and lowland sand | The row of the same method (A1 big river, A2 Bootheel, A3 stream valley), so a small valley never gets a big river's values |
| Glacial drift | Upland drift |
| Buried glacial valley | Buried valley |
| Wilcox | Wilcox |
| McNairy | McNairy |

With no such row, or a row missing a low, central or high T or S (`rowUsable` in `site/drawdown/engine/values.js`), the
statewide map's values stand in, as above.

The county runs. Each is one fixed set of values (no 400 draws), run on the same rivers, barriers, leakage setting, other
wells, well layout and thinning as the statewide answer, with a river's bed in its partly silted state:

| Run | T | S | Leakance | Use |
|---|---|---|---|---|
| Worst case (low T) | low | low | low | The workbook's "worst case (low T)" |
| Central value | central | central | central | The workbook's central T, with its range |
| High-T case | high | high | high | The other end of the range |
| Nine pairings | low, central, high | low, central, high | low | The highest drop over any T and S pairing |
| Karst runs (method B2 only) | central | 0.0002, and the row's high S up to 0.02 | central | Rule F |
| Second run | the value the workbook compared the row with (the USGS model's county median, or a map, regional or Bootheel value), where the row is flagged DISAGREEMENT | central | central | Rule G |

The range of the central value runs from the smallest to the largest of the worst case, the central value and the
high-T case. Low T is not always the worst case at a distance, so all nine pairings are run (section 16 shows one). For
river sand pumped 30 days or more, the central storage takes the place of the low one, as the workbook's calculator
says ("For long pumping in unconfined alluvium, rely on the central and high columns"). The high case at a neighboring
well is the largest drop there over the low-storage pairings (and the karst low-storage run), with the nearby pumping
wells of section 14 added: for any one T, less storage always gives more drop.

Code: `countyValuesFor`, `mgsCases`, `gridThree` and `rowUsable` in `site/drawdown/engine/values.js`;
`prepareCounty`, `countyMethod`, `disagreementOf`, `comparisonOf` and `droughtBlock` in `site/drawdown/engine/method.js`; the result is
`result.mgs_method` from `assess` in `site/drawdown/engine/assess.js`, with `ENGINE_VERSION` from
`site/drawdown/engine/version.js`.

## 13. Drought water levels and the water above the pump

The workbook's Start Here sheet, step 4: compare drawdown with the water above the pump in each well, at drought water
levels. This decides the well condition in rule I.

```equation
drought level        = recorded water level + (p90 − median) of the nearest observation well
                       (depths to water, feet below ground; same aquifer; within 30 miles;
                        monthly averages over up to its last 15 years; at least 60 months)
pump depth           = recorded water level + share × (well depth − recorded water level)
                       (always an estimate)
water above the pump = pump depth − drought level
high case            = the largest drop there over the high cases (section 12),
                       with the nearby public pumping wells added (section 14)
nearby pumping alone = the largest drop there over the same cases from the nearby wells only, no new well
affected             = high case ≥ water above the pump,
                       and nearby pumping alone < water above the pump
```

Rule I asks about the proposed withdrawal, so each compared well gets one of four words (`judgeWell` in
`site/drawdown/engine/drought.js`):

| Word | When | Counts for rule I |
|---|---|---|
| Reaches the pump | The high case reaches the water above the pump, and the nearby pumping alone does not | Yes: the well is affected |
| Clear | The high case does not reach it | No |
| Short before pumping | At drought levels the water is already at or below the estimated pump, before any pumping | No: listed apart |
| Short from existing pumping | The nearby public pumping alone already reaches the estimated pump, before this withdrawal | No: listed apart |

The nearby wells have pumped for years, so much of their drop is already in the recorded water levels. Running them
from day 0 beside the new well, as the workbook's calculator adds wells, gives the high case at each neighbor, but if
they could also set the site test it would be set with no new pumping at all.

The 90th percentile of depth to water is the 10th percentile of water level, below which USGS calls a level "much below
normal". No public record gives the pump depth of a private well, so it is always estimated and labeled so. The share
comes from Missouri's public drinking water well records, which do record pump depth: the median share in 2,477 of them,
by the height of water standing in the well (`site/drawdown/data/drought/levels.json`, `pump_rule`):

| Water standing in the well (ft) | Wells | Share |
|---|---|---|
| 0 to 100 | 257 | 0.63 |
| 100 to 200 | 153 | 0.69 |
| 200 to 400 | 427 | 0.55 |
| 400 to 800 | 810 | 0.38 |
| over 800 | 830 | 0.26 |

Casing is not used in the estimate. In the same records a rule built on casing depth missed the water above the pump by
a median of 40 percent, against 27 percent for the rule used. A well with no recorded water level, no depth or no
observation well close enough gets "not available", never zero.

Code: `droughtLevel`, `pumpDepth`, `pumpComparison`, `judgeWell` and `methodNotes` in
`site/drawdown/engine/drought.js`; `droughtBlock` in `site/drawdown/engine/method.js` (the high case and the nearby
pumping alone at each well); the levels file is made by `site/drawdown/tools/make_drought_levels.mjs`.

## 14. Other pumping wells nearby

The workbook's Start Here sheet, step 3, says to add results for every nearby pumping well. That needs each well's real
pumping rate. Only two public sources give one for wells at known places: the Census of Missouri Public Water Systems
(each community system's average daily use of its own groundwater, spread evenly over its active wells) and the U.S.
Energy Information Administration's cooling water data (plants whose only reported source is wells). A driller's
tested yield or a pump's capacity is what a well can pump, not what it does, so neither is used as a rate. Wells of
homes, farms, businesses and industry have no public pumping rates and are not included, and the method notes say so.

Wells within 10 miles that are open to the same aquifer are added by superposition (section 4); a well with no recorded
aquifer is counted as open to the same one. Each pumps its average rate for the same number of days as the new well, as
the workbook's calculator adds wells. A neighbor that is itself one of these wells gets nothing from its own pumping.
Each well is placed at its published latitude and longitude, in feet east and north of the new well (`feetFrom` in
`site/drawdown/engine/site.js`).

Where they are added. With the central values, each well's drop at the reading point is added to the central value. With
the worst-case values, their drops at the reading point are added to the worst case. At each neighboring well, their
drops for each low-storage pairing are added to the new well's drop for the same pairing, and the largest sum is the
high case there; the largest of their drops alone is the nearby pumping alone, which rule I sets apart (section 13).
Sections 15 and 16 write out one neighbor each.

Code: `nearbyPumping` and `addedDrops` in `site/drawdown/engine/nearby-pumping.js`; `nearbyCaseDrops` (the drops at
every ring, the reading point and each neighbor for the low-storage pairings) and `countyMethod` (`highAt` adds them to
the new well's drop) in `site/drawdown/engine/method.js`. The list is made by `site/drawdown/tools/make_pumping.py` into
`site/drawdown/data/pumping/`, which holds each well's rate, place and source.

## 15. Worked case: Vernon County

This is the Marmaton River case in Vernon County. Before the method upgrade the tool gave 1.8 ft at 5 miles, with a
likely range of 0.25 to 5.1 ft.

Inputs: 38.0191, −94.2937; a well 1,050 ft deep; 1,000,000 gallons a day for 180 days; read at 5 miles. The engine
places the well in the Lower Ozark unit (OZL) of the Ozark aquifer, open from 449 to 1,050 ft, method B1 (confined,
leaky). The resting water level is 123 ft and the most the water can fall there is 1,201 ft, far more than any drop
below, so that limit never acts.

No river or barrier line is used. This is an Ozark bedrock well south of the Missouri River, and in this method such a
well gets no river or barrier line at any distance (section 5). So the Marmaton River plays no part in these runs, and
neither does the nearest mapped stream, the Little Osage River, 548 ft from the point. The well draws from rock 449 ft
and more below the surface, not from the valley's sand.

Where the drops are read. With no river or barrier line, the rings and the reading point lie due east of the well
(`ringBearing` in `site/drawdown/engine/capacity.js` gives 90 degrees when there are no lines). In feet east (x) and
north (y) of the well, the 5-mile reading point is at x = 26,400, y = 0. The drop from the new well alone is the same in
every direction; the direction matters only for the other pumping wells in step 5.

Step 1: the county row. Vernon County, Bedrock (`Vernon|Bedrock`, Aquifer Values row 343):

| Value | Low | Central | High |
|---|---|---|---|
| T (ft²/day) | 470 | 3,620 | 11,000 |
| S | 0.0001 | 0.00016 | 0.0029 |
| Leakance (1/day) | 0.0000011 | 0.0000025 | 0.0000036 |
| USGS Ozark model, county T (ft²/day) | 8,410 (p10) | 13,500 (median) | 23,800 (p90) |

Evidence rating 2 (well tests at 3 or more wells), flagged DISAGREEMENT. The row's basis: "Pump tests: 3 wells, median
3,620 (range 470 to 11,000). USGS Ozark model v1.1 county median 13,519. Central value = median of the pump-tested wells;
low and high = full range. DISAGREEMENT: the local tests are 0.27 times the model median; run both. S: 0.00016 from the
Greene County test; high end from the model."

How the rules give it: rule D, step 2, the median of 3 wells, 3,620; rule E with 3 wells, the full spread, 470 to
11,000; rule C, 3 wells, rating 2; rule G, 3,620 / 13,519 = 0.27, so the two are 3.73 times apart, more than 3:
DISAGREEMENT. The reproduction matches T and the rating; the low S of 0.0001 is not stated in the basis, so it is
untraced.

Step 2: the pumping. Q = 1,000,000 ÷ 1,440 = 694.444 gpm = 133,681 ft³/day. r = 26,400 ft. t = 180 days. Leakage is on
(a confining layer is mapped above).

Step 3: the central value, written out.

```equation
u   = 26,400² × 0.00016 / (4 × 3,620 × 180) = 111,513.6 / 2,606,400 = 0.0427845
B   = √(3,620 / 0.0000025) = 38,053 ft,   r/B = 26,400 / 38,053 = 0.693777
W(0.0427845, 0.693777) = 1.31817
Q / (4 π T) = 133,681 / (4 π × 3,620) = 2.93866 ft
s   = 2.93866 × 1.31817 = 3.87367 ft
```

Step 4: every county run at 5 miles, the same way:

| Run | T | S | Leakance | u | r/B | W | Q/(4πT), ft | Drop, ft | Engine, ft |
|---|---|---|---|---|---|---|---|---|---|
| Worst case (low T) | 470 | 0.0001 | 0.0000011 | 0.205957 | 1.27718 | 0.530839 | 22.634 | 12.015 | 12.015 |
| Central value | 3,620 | 0.00016 | 0.0000025 | 0.0427845 | 0.693777 | 1.31817 | 2.93866 | 3.87367 | 3.87367 |
| High-T case | 11,000 | 0.0029 | 0.0000036 | 0.2552 | 0.477594 | 0.921437 | 0.967087 | 0.89111 | end of the range |
| Second run (model T) | 13,500 | 0.00016 | 0.0000025 | 0.0114726 | 0.359258 | 2.40231 | 0.787997 | 1.89302 | 1.89302 |

The W column was worked out by direct integration of the leaky integral (`wellFunction` in
`site/drawdown/tools/rolla.mjs`), separately from the engine's series. Of the nine pairings the highest is the worst case
itself, 12.015 ft (T 470, S 0.0001).

Step 5: what the result reports at 5 miles.

| Item | Value |
|---|---|
| Worst case (low T) | 12 ft (12.015) |
| Central value, with its range | 3.9 ft (3.87367), range 0.89 to 12 ft |
| Second run for the DISAGREEMENT (USGS model county median T 13,500) | 1.9 ft (1.89302) |
| Other pumping wells added | 1 community water system well within 10 miles (Walker PWS, well 1, 13.89 gpm, 8.96 miles from the new well and 8.42 miles from the reading point) adds 0.038 ft with the central values (central with it 3.91 ft) and 0.071 ft with the worst-case values (worst case with it 12.015 + 0.071 = 12.09 ft) |
| Evidence rating | 2, well tests at 3 or more wells |
| Statewide map, the second answer (400 draws) | 1.8 ft (1.804), likely 0.25 to 5.1 ft (0.252 to 5.127) |

The nearby well, written out. Walker PWS, well 1 stands at x = 18,149 ft, y = −43,711 ft (8.96 miles south-southeast of
the new well). It pumps its census average, 13.89 gpm = 13.89 × 192.5 = 2,673.8 ft³/day, for the same 180 days:

```equation
distance to the reading point = √((26,400 − 18,149)² + 43,711²) = 44,483 ft = 8.42 miles
central values (T 3,620, S 0.00016, leakance 0.0000025):
    u = 44,483² × 0.00016 / (4 × 3,620 × 180) = 0.121469
    r/B = 44,483 × √(0.0000025 / 3,620) = 1.16899
    W(0.121469, 1.16899) = 0.649604,   Q / (4 π T) = 2,673.8 / (4 π × 3,620) = 0.058778 ft
    drop = 0.058778 × 0.649604 = 0.0382 ft;   central with it = 3.87367 + 0.0382 = 3.91 ft
worst-case values (T 470, S 0.0001, leakance 0.0000011):
    u = 0.584732,   r/B = 2.15199,   W = 0.156953,   Q / (4 π T) = 2,673.8 / (4 π × 470) = 0.452715 ft
    drop = 0.452715 × 0.156953 = 0.0711 ft;   worst case with it = 12.015 + 0.071 = 12.09 ft
```

Why the numbers changed. The old answer, 1.8 ft with a likely range of 0.25 to 5.1 ft, is the statewide map's answer,
and it is still given, unchanged: 400 draws of the map's values here (T 1,999 to 13,486 ft²/day, middle 5,198; S
0.000103 to 0.0022, middle 0.000277; leakance 0.000000339 to 0.0000339, middle 0.00000339 a day). The method upgrade adds
the county runs beside it. The county's central T, S and leakance are each lower than the map's middles, and each lower
value raises the drop at 5 miles:

| Run once, at 5 miles | Drop, ft |
|---|---|
| The map's middle T, S and leakance (5,198.33, 0.000277, 0.00000339) | 2.74462 |
| The same with the county's central T only (3,620) | 3.18033 |
| The same with the county's central S only (0.00016) | 2.80798 |
| The same with the county's central leakance only (0.0000025) | 3.13322 |
| All three county central values | 3.87367 |

The first line is not the map's answer: the middle of 400 drops (1.804 ft) is not the drop at the middle values
(2.74462 ft). The county range, 0.89 to 12 ft, runs between the ends of the county's values; the old range was the 10th
to 90th percentile of 400 draws. No number was forced.

Step 6: drought and rule I. One neighboring well within 5 miles draws from the same aquifer, a domestic well 4.11 miles
southeast of the new well (21,718 ft, at a bearing of 155 degrees), 630 ft deep, with a recorded water level of 100 ft.
It is 4.86 miles (25,643 ft) from Walker PWS, well 1. Distances to a private well are measured to its published place,
rounded to 3 decimals (about 100 m), as every private well record is published (`site/drawdown/data/wells/README.md`).

```equation
Rich Hill observation well (10.45 miles away; 178 monthly averages, 2012-01 to 2026-12):
    90th percentile depth 105.5 ft, median 101.0 ft, difference 4.5 ft
drought level        = 100 + 4.5 = 104.5 ft
water column         = 630 − 100 = 530 ft, in the 400 to 800 ft row, share 0.38
pump depth           = 100 + 0.38 × 530 = 301.4, so 301 ft (estimated)
water above the pump = 301 − 104.5 = 196.5 ft
high case: the largest over the low-storage pairings there, with the nearby well added (section 12).
    The largest is T 470, S 0.0001, leakance 0.0000011 (the worst-case values):
    new well, 21,718 ft:      u = 21,718² × 0.0001 / (4 × 470 × 180) = 0.13938,   r/B = 1.05066,
                              W = 0.738402,   drop = 22.634 × 0.738402 = 16.713 ft
    Walker PWS, well 1, 25,643 ft:   u = 0.194322,   r/B = 1.24058,   W = 0.559500,
                              drop = 0.452715 × 0.559500 = 0.253 ft
high-case drop there = 16.713 + 0.253 = 16.97 ft, less than 196.5 ft
nearby pumping alone = 0.25 ft, less than 196.5 ft
the well is clear: not affected
```

With T 3,620 or 11,000 and the same low S the neighbor gets less (6.81 ft and 3.25 ft with the nearby well added), so
the worst-case values give the high case here.

Rule I: the rating is 2 (not 4 or 5) and this withdrawal's high case affects no well that was checked, so these rules
do not call for a site aquifer test. No withdrawal size alone requires one.

At 1 mile, for comparison (recorded): statewide map 6.93 ft (2.89 to 16.4); worst case 67.7 ft; central value 12.3 ft
(3.69 to 67.7); second run 4.33 ft.

## 16. Worked case: 2 miles north of Rolla

The point. Rolla's center is the U.S. Census Bureau town point in `site/drawdown/data/places.json`: 37.9464, −91.7611,
in Phelps County. `placeAlong(center, 2, 0)` in `site/drawdown/engine/site.js` moves 2 miles due north at 69 miles to a
degree of latitude:

```equation
latitude  = 37.9464 + 2 / 69 = 37.9464 + 0.0289855 = 37.975386
longitude = −91.7611 (unchanged, due north)
```

The well depth. The rock column at the point (`columnAt` in `site/drawdown/engine/column.js`):

| Layer | Top (ft) | Bottom (ft) |
|---|---|---|
| SOIL, soil and loose material | 0 | 11 |
| OZM, Middle Ozark (Cotter and Jefferson City dolomites) | 11 | 190 |
| OZL, Lower Ozark (Roubidoux, Gasconade, Eminence, Potosi) | 190 | 1,121 |
| SCU, St. Francois shale (confining unit) | 1,121 | 1,364 |
| STF, St. Francois aquifer (Bonneterre, Lamotte) | 1,364 | 1,781 |
| PCB, Precambrian basement rock | 1,781 | 1,981 |

The deepest Ozark layer is OZL, so the well is set to its bottom, 1,121 ft, and is open to the Ozark aquifer, the main
aquifer there. The engine takes unit OZL of the Ozark aquifer, method B2 (Ozark at the surface, karst), open from 82 to
1,121 ft, resting water level 295 ft, at most 826 ft for the water to fall, and no leakage (no confining layer is mapped
above). As at Vernon County, this is an Ozark bedrock well south of the Missouri River, so no river or barrier line is
used (section 5), and the rings and the reading point lie due east of the well. Pumping: 1,000,000 gallons a day for
180 days, read at 5 miles.

Step 1: the county row. Phelps County, Bedrock (`Phelps|Bedrock`, Aquifer Values row 257):

| Value | Low | Central | High |
|---|---|---|---|
| T (ft²/day) | 157 | 1,690 | 3,340 |
| S | 0.0002 | 0.0046 | 0.02 |
| Leakance | not used (none) | | |
| USGS Ozark model, county T (ft²/day) | 2,570 (p10) | 3,500 (median) | 4,530 (p90) |

Evidence rating 2 (well tests at 3 or more wells), not flagged. The row's basis: "Pump tests: 4 wells, median 1,687
(range 157 to 2,540). Yield-and-drawdown estimates (not used): 3 wells, median 1,920 (range 911 to 7,900). USGS Ozark
model v1.1 county median 3,502. Central value = median of the pump-tested wells; low and high = full range. WR-41 puts
the Rolla area at about 4,000 to 25,000 gpd/ft (535 to 3,340). S: 0.0002 for wells cased deep (USGS compilation), model
county median as central, 0.02 for the unconfined case (WRI 89-4079). The calibrated Branson model used 0.004."

How the rules give it: rule D, step 2, the median of 4 pump-tested wells, 1,687, shown as 1,690 at three significant
figures (with 3 or more pump-tested wells the yield-and-drawdown estimates are left out); rule E with 4 wells, the full
spread from 157, widened to cover the WR-41 range the basis cites (4,000 to 25,000 gpd/ft ÷ 7.48052 gallons per ft³ =
535 to 3,340 ft²/day); rule C, rating 2; rule F, karst (method B2): runs at S 0.0002 and 0.02; rule G: 1,690 against
the model's 3,500 is 2.07 times apart, and against the statewide map's 1,053 here is 1.61 times apart, so no
DISAGREEMENT. The reproduction matches T, S and the rating.

Step 2: the runs at 5 miles. Theis, no leakage, Q = 133,681 ft³/day, r = 26,400 ft, t = 180 days.

| Run | T | S | u | W(u) | Q/(4πT), ft | Drop, ft | Engine, ft |
|---|---|---|---|---|---|---|---|
| Worst case (low T) | 157 | 0.0002 | 1.23312 | 0.150342 | 67.7577 | 10.1868 | 10.1868 |
| Central value | 1,690 | 0.0046 | 2.63479 | 0.0208798 | 6.29465 | 0.131431 | 0.131431 |
| High-T case | 3,340 | 0.02 | 5.79641 | 0.000455041 | 3.18502 | 0.00144931 | 0.0014493 (end of the range) |
| Karst run, low storage | 1,690 | 0.0002 | 0.114556 | 1.70083 | 6.29465 | 10.7061 | 10.7061 |
| Karst run, high storage | 1,690 | 0.02 | 11.4556 | 0.000000855033 | 6.29465 | 0.00000538 | 0.00000540 |

Written out for the worst case: u = 26,400² × 0.0002 / (4 × 157 × 180) = 1.23312; Q / (4 π T) = 133,681 / (4 π × 157) =
67.7577 ft; s = 67.7577 × 0.150342 = 10.1868 ft.

Two things to see here. First, low T is not the worst case at 5 miles. With S 0.0002, T 157 gives 10.19 ft, but T
1,690 gives 10.71 ft, because water moves faster through the more open rock and the cone reaches 5 miles sooner. That is
why all nine pairings are run: the highest is T 1,690 with S 0.0002, 10.7061 ft. Second, the karst high-storage run
differs from the hand value by 0.00000002 ft; that is inside the fast path's proven bound (section 4).

Step 3: what the result reports at 5 miles.

| Item | Value |
|---|---|
| Worst case (low T) | 10 ft (10.1868) |
| Central value, with its range | 0.13 ft (0.131431), range under 0.01 to 10 ft (0.0014493 to 10.1868) |
| Highest of the nine pairings | 11 ft (10.7061), T 1,690 with S 0.0002 |
| Karst runs (central T 1,690) | 11 ft with S 0.0002; under 0.01 ft with S 0.02 |
| DISAGREEMENT | none |
| Other pumping wells added | 37 community water system wells within 10 miles add 1.38 ft (1.38008) with the central values: central 1.51 ft. With the worst-case values they add 48.33 ft: worst case with them 10.1868 + 48.3325 = 58.5 ft (58.5193). One more nearby system well has no usable census average and is not added. |
| Evidence rating | 2, well tests at 3 or more wells |
| Statewide map, the second answer (400 draws) | 0.15 ft (0.146679), likely under 0.01 to 11 ft (p10 0, p90 10.9911); map T 473 to 3,312 ft²/day, middle 1,053; S 0.000195 to 0.0183, middle 0.00412 |

Step 4: drought and rule I. Of 813 wells on record within 5 miles, 776 draw from the same aquifer. 506 of them have both
a drought level and an estimated pump depth; the other 270 lack one or the other. Of the 506, this withdrawal's high
case reaches the estimated pump in 100. In 214 more the nearby public pumping alone already reaches it; those are listed
apart and do not count for rule I. None is at or below its pump before any pumping. One of the 214, written out: a home
well 0.33 miles east of the new well (1,761.7 ft, at a bearing of 95 degrees, to its published place rounded to 3
decimals; its record places it at the middle of its 40-acre quarter-quarter section, and its label rounds the distance
to 0.3 miles), 270 ft deep, recorded water level 155 ft:

```equation
Observation well USGS-375907091432201 (1.91 miles away; 180 monthly averages, 2005-09 to 2020-08):
    90th percentile depth 325.7 ft, median 311.3 ft, difference 14.4 ft
drought level        = 155 + 14.4 = 169.4 ft
water column         = 270 − 155 = 115 ft, in the 100 to 200 ft row, share 0.69
pump depth           = 155 + 0.69 × 115 = 234.35, so 234 ft (estimated)
water above the pump = 234 − 169.4 = 64.6 ft
high case: the largest over the low-storage pairings and the karst low-storage run there,
    with the nearby wells added. The largest is T 157, S 0.0002 (the worst-case values; no leakage):
    new well, 1,761.7 ft:  u = 1,761.7² × 0.0002 / (4 × 157 × 180) = 0.00549143,   W(u) = 4.63283
                           drop = 67.7577 × 4.63283 = 313.91 ft
    37 nearby wells:       each at its census rate and its own distance, same T and S: 192.09 ft
                           (largest part: Rolla PWS, well 12, 71.27 gpm, 0.60 mi from this well, 24.05 ft)
high-case drop there = 313.91 + 192.09 = 506.00 ft, at least 64.6 ft
nearby pumping alone = 192.09 ft (the same T 157 and S 0.0002), also at least 64.6 ft
short from existing pumping: listed apart, not counted as affected by this withdrawal
```

So 38 percent of this well's high case, 192.09 ft, comes from the existing public wells, each run at the county's low T
and low S for the same 180 days, starting on day 0, as the workbook's calculator adds wells. Either part alone is more
than the 64.6 ft of water above the pump; because the nearby wells alone reach it, rule I does not count this well.
With T 1,690 (and for the karst low-storage run, also T 1,690 with S 0.0002) this well gets 44.09 + 50.79 = 94.88 ft,
and with T 3,340 it gets 24.48 + 31.36 = 55.84 ft. A well that does count: a home well 1.3 miles northwest, with
97.8 ft of water above its estimated pump, where the nearby wells alone give 97.67 ft and the high case with the new
well is 235.6 ft. The 37 rates, with each
well's distance from the new well, are in `site/drawdown/engine/tests/golden/cases.json` under
`mgs_method.nearby_pumping.wells`; each well's place is in `site/drawdown/data/pumping/` under the same id. The 506.00 ft
is the drop in the aquifer at this spot. It is more than the 115 ft of water standing in this well, so in the high case
the water would fall below the bottom of the well.

Rule I: the rating is 2, but this withdrawal's high case affects 100 wells, so a site aquifer test (method G2) is needed
before a finding. The withdrawal size alone played no part.

At 1 mile, for comparison (recorded): statewide map 12.9 ft (3.34 to 48.1); worst case 168 ft; central value 11.2 ft
(3.51 to 168); karst runs 30.3 ft (S 0.0002) and 3.86 ft (S 0.02).

To rerun both cases: `node tools/rolla.mjs` in `site/drawdown` prints every recorded number above; `node --test` in
`site/drawdown/engine` reruns them (`tests/cases.test.js`) and fails when a number moves by more than 0.1 percent. The
two parts of each written-out neighbor's high case (the new well and the nearby wells, in sections 15 and 16) are not
recorded on their own; they are worked by hand from the values shown, and their sums are the recorded high cases.

## 17. How the method is checked

- Math cases: 224 problems with answers from a separate program that integrates each equation with SciPy
  (`site/drawdown/engine/tests/golden/golden.json`, run by `tests/golden.test.js` through both the direct and the fast
  path, 425 engine answers). The original set had 267; the 43 that came from MODFLOW 6 grid runs are not in this copy and
  the count is not padded (`tests/golden/README.md`).
- The two site cases above: `tests/golden/cases.json`, run by `tests/cases.test.js`, which also works out the Rolla point
  and depth on its own and checks the county runs at 5 miles against the textbook formula.
- Rules: one test class per rule in `pipeline/drawdown_values/tests/test_rules.py`, the second implementation in
  `test_rules_second.py`, the two compared in `test_rules_agree.py`, and the 360-row reproduction in
  `test_reproduce_workbook.py` (it needs the workbook, which is not published).
- The sweep: 4,150 cases at 415 spots, the middle of every county and 300 random spots, 0 problems
  (`site/drawdown/tools/sweep_report.md`).
- Published measurements: in checks against 17 published measurements of how far pumping lowered water levels, 14 fell
  inside the statewide range; 14 of the 17 also helped set values somewhere in the build, so this is a consistency check,
  not a blind test. With the county values, 9 of 11 fell inside the range from the high-T case to the low-T case
  (`site/drawdown/data/notes/hindcast.json`).
- `scripts/check_all.sh` runs all of these before a push, and GitHub Actions runs it before every publish. It reruns
  the math cases, the two site cases, the rules tests and the 17 published measurements, which must give back the
  recorded numbers from today's engine and values versions. The sweep's recorded report must name today's engine
  version; GitHub Actions also reruns the whole sweep, which takes several minutes.

## 18. What the method does not cover

- Flow through karst conduits, delayed yield in sand (Neuman), flow along fractures, and saline water moving south in the
  Cambrian-Ordovician aquifer.
- A shallow neighbor of a deep well in the layered Ozark rock likely drops less than shown, because the layers pass water
  between them slowly.
- Zero across a river or beyond a barrier comes from the assumption that the line cuts the whole aquifer. It is "not
  reached by this method", not a finding of no effect.
- Well tests, signal analysis and flow models (the workbook's methods G1 to G4) are not run by the tool.
- Neither value source replaces a site aquifer test. As PUB3025 says, transmissivity values "are only locally accurate,
  and cannot be applied to other locations."

## 19. Where the code is

| What | File | Functions |
|---|---|---|
| Theis and leaky well functions, Bessel K0, erfc | `site/drawdown/engine/wellfunctions.js` | `theisW`, `leakyW`, `leakyByIntegration`, `besselK0`, `erfc` |
| Drop at points, adding wells and times, the fast path | `site/drawdown/engine/drawdown.js` | `dropAt`, `rateChanges`, `wellFunctionAt`, `reachNeeded`, `makeField`, `fieldDropsForDraws`, `drawdown` |
| Image wells for rivers and barriers | `site/drawdown/engine/boundaries.js` | `layOutBoundaries`, `imagesOfWell`, `sideOf` |
| Riverbed states | `site/drawdown/engine/riverbed.js` | `RIVERBED`, `linesWithBed`, `makeMixedField` |
| Thinning | `site/drawdown/engine/thinning.js` | `thinnedDrop`, `fullThicknessDrop` |
| Stream share | `site/drawdown/engine/stream.js` | `streamShare`, `streamVolumeShare`, `streamLoss`, `dropNearSiltyStream` |
| The 400 draws and the likely range | `site/drawdown/engine/ensemble.js` | `normalPoint`, `evenScores`, `makeDraws`, `percentile`, `runEnsemble`, `summarize`, `sensitivity` |
| Statewide map values and county rows | `site/drawdown/engine/values.js` | `valuesFor`, `countyValuesFor`, `mgsCases`, `gridThree`, `rowUsable` |
| The county method on each result | `site/drawdown/engine/method.js` | `workbookRow`, `boundariesFor`, `prepareCounty`, `nearbyCaseDrops`, `countyMethod` (its `highAt` adds the nearby wells to each high case), `disagreementOf`, `comparisonOf`, `droughtBlock` |
| Where the rings and the reading point lie | `site/drawdown/engine/capacity.js` | `ringBearing` (due east, 90 degrees, when there are no river or barrier lines) |
| Rules F, G and I in the browser | `site/drawdown/engine/rules.js` | `karstStorageRuns`, `disagreement`, `siteTestNeeded`, `storagePlausible` |
| Drought levels, pump depth and the well condition of rule I | `site/drawdown/engine/drought.js` | `droughtLevel`, `pumpDepth`, `pumpComparison`, `judgeWell`, `methodNotes` |
| Other pumping wells | `site/drawdown/engine/nearby-pumping.js`, `site/drawdown/engine/method.js` | `nearbyPumping`, `addedDrops`; `nearbyCaseDrops` |
| One whole answer | `site/drawdown/engine/assess.js`, `site/drawdown/engine/site.js` | `assess` (gives `result.mgs_method`), `loadSite`, `placeAlong` |
| Engine version | `site/drawdown/engine/version.js` | `ENGINE_VERSION` |
| Rules A to I | `pipeline/drawdown_values/rules.py`, `pipeline/drawdown_values/rules_second.py` | `a1_flagged` to `i_site_test` |
| Reading the workbook and writing the values file | `pipeline/drawdown_values/read_workbook.py`, `ingest.py`, `build_values.py` | `read_workbook`, `build_values`, `reproduce` |
| The two worked cases | `site/drawdown/tools/rolla.mjs` | `rollaInputs`, `vernonInputs`, `runCase`, `dropByHand`, `wellFunction` |
| The test of the two worked cases | `site/drawdown/engine/tests/cases.test.js` | imports `runCase`, `differences`, `sameNumber`, `TOLERANCE` and `OLD_VERNON` from `rolla.mjs` |
| This page | `scripts/make_methods_page.py` | `--check` fails when the page is older than this file |

## 20. Sources

Opened and used. Page numbers are the printed ones. The tool's full list, with what each source supports, is in
`site/drawdown/data/notes/citations.json` and on the "How this was made" screens.

- Barlow, P.M., and Leake, S.A., 2012, Streamflow depletion by wells: Understanding and managing the effects of
  groundwater pumping on streamflow: U.S. Geological Survey Circular 1376, 84 p. Used: p. 56, box C, equation C1; p. 66.
  [pubs.usgs.gov/publication/cir1376](https://pubs.usgs.gov/publication/cir1376)
- Ferris, J.G., Knowles, D.B., Brown, R.H., and Stallman, R.W., 1962, Theory of aquifer tests: U.S. Geological Survey
  Water-Supply Paper 1536-E, p. 69-174. Used: p. 92 and 93 (Theis), p. 100 (recovery), p. 115 (Bessel table), p. 145 to
  148 (image wells), p. 156 (two edges).
  [pubs.usgs.gov/publication/wsp1536E](https://pubs.usgs.gov/publication/wsp1536E)
- Hays, P.D., Knierim, K.J., Breaker, B.K., Westerman, D.A., and Clark, B.R., 2016, Hydrogeology and hydrologic
  conditions of the Ozark Plateaus aquifer system: U.S. Geological Survey Scientific Investigations Report 2016-5137.
  Used: table 4, p. 25 (984 ft²/day, the middle value of 421 lower Ozark wells); table 3, p. 24.
  [pubs.usgs.gov/publication/sir20165137](https://pubs.usgs.gov/publication/sir20165137)
- Jacob, C.E., 1963, Determining the permeability of water-table aquifers, in Bentall, Ray, compiler, Methods of
  determining permeability, transmissibility, and drawdown: U.S. Geological Survey Water-Supply Paper 1536-I,
  p. 245-271. Used: p. 248, equation 5; p. 253; p. 255.
  [pubs.usgs.gov/publication/wsp1536I](https://pubs.usgs.gov/publication/wsp1536I)
- Jenkins, C.T., 1968, Computation of rate and volume of stream depletion by wells: U.S. Geological Survey Techniques of
  Water-Resources Investigations, book 4, chap. D1, 17 p. Used: p. 17, equation 10; p. 16, equation 2; p. 4.
  [pubs.usgs.gov/publication/twri04D1](https://pubs.usgs.gov/publication/twri04D1)
- Kelly, B.P., 1996, Simulation of ground-water flow and contributing recharge areas in the Missouri River alluvial
  aquifer at Kansas City, Missouri and Kansas: U.S. Geological Survey Water-Resources Investigations Report 96-4250.
  Used: table 1 and p. 31 (the riverbed).
  [pubs.usgs.gov/publication/wri964250](https://pubs.usgs.gov/publication/wri964250)
- Lohman, S.W., 1972, Ground-water hydraulics: U.S. Geological Survey Professional Paper 708, 70 p. Used: p. 12
  (thinning, equation 33), p. 15 (Theis), p. 30 (leaky).
  [pubs.usgs.gov/publication/pp708](https://pubs.usgs.gov/publication/pp708)
- Missouri Department of Natural Resources, Missouri Geological Survey, 2022, Pump test: Water Resources Program fact
  sheet PUB3025, dated January 10, 2022. Used: section Pump Tests, second paragraph: "Due to Missouri’s geology,
  transmissivity values are only locally accurate, and cannot be applied to other locations."
  [dnr.mo.gov/print/document-search/pub3025](https://dnr.mo.gov/print/document-search/pub3025)
- Missouri Department of Natural Resources, Water Resources Center, 2026, the DNR county workbook (well drawdown methods
  and values for Missouri, by county), reviewed by Missouri Geological Survey staff December 30, 2026. Used: the Start
  Here, Methods, Aquifer Values and Published Values sheets. Not published online; the tool publishes only its county
  values, ratings and sources by report name.
- Reed, J.E., 1980, Type curves for selected problems of flow to wells in confined aquifers: U.S. Geological Survey
  Techniques of Water-Resources Investigations, book 3, chap. B3, 106 p. Used: p. 21 (leaky), p. 3 (adding effects).
  [pubs.usgs.gov/publication/twri03B3](https://pubs.usgs.gov/publication/twri03B3)
- Reeves, H.W., 2008, STRMDEPL08, an extended version of STRMDEPL with additional analytical solutions to calculate
  streamflow depletion by nearby pumping wells: U.S. Geological Survey Open-File Report 2008-1166, 22 p. Used: p. 4,
  equations 5 and 12; p. 3.
  [pubs.usgs.gov/publication/ofr20081166](https://pubs.usgs.gov/publication/ofr20081166)
- Richards, J.M., 2010, Groundwater-flow model and effects of projected groundwater use in the Ozark Plateaus aquifer
  system in the vicinity of Greene County, Missouri, 1907-2030: U.S. Geological Survey Scientific Investigations Report
  2010-5227, 106 p. Used: p. 17, table 2, and p. 62 (the 64-day Greene County test, storage 0.00016).
  [pubs.usgs.gov/publication/sir20105227](https://pubs.usgs.gov/publication/sir20105227)
- Skelton, John, Harvey, E.J., and Miller, D.E., 1982, Water information for northwestern Missouri, a planning document:
  U.S. Geological Survey Water-Resources Investigations Report 82-27. Used: table 8, p. 41 (the river values of rule H).
  [pubs.usgs.gov/publication/wri8227](https://pubs.usgs.gov/publication/wri8227)
- Theis, C.V., 1935, The relation between the lowering of the piezometric surface and the rate and duration of discharge
  of a well using ground-water storage: Transactions of the American Geophysical Union, v. 16, pt. 2, p. 519-524. Read
  in the U.S. Geological Survey reprint, Ground Water Notes, Hydraulics, no. 5, August 1952. Used: p. 3, equation 4.
  [water.usgs.gov/ogw/pubs/Theis-1935.pdf](https://water.usgs.gov/ogw/pubs/Theis-1935.pdf)
- Wyss, G.D., and Jorgensen, K.H., 1998, A user's guide to LHS, Sandia's Latin hypercube sampling software: Sandia
  National Laboratories Report SAND98-0210. Used: p. 3.
  [osti.gov/servlets/purl/573301](https://www.osti.gov/servlets/purl/573301)

Named, with the formula taken from a source above or from the record shown; the original was not opened for this
document:

- Cooper, H.H., Jr., and Jacob, C.E., 1946, A generalized graphical method for evaluating formation constants and
  summarizing well-field history: Transactions of the American Geophysical Union, v. 27, no. 4, p. 526-534. Record:
  [pubs.usgs.gov/publication/70214988](https://pubs.usgs.gov/publication/70214988)
- Glover, R.E., and Balmer, G.G., 1954, River depletion resulting from pumping a well near a river: Transactions of the
  American Geophysical Union, v. 35, no. 3, p. 468-470; DOI 10.1029/TR035i003p00468. Formula as printed in Barlow and
  Leake (2012), p. 56.
- Hantush, M.S., and Jacob, C.E., 1955, Non-steady radial flow in an infinite leaky aquifer: Transactions of the American
  Geophysical Union, v. 36, no. 1, p. 95-100; DOI 10.1029/TR036i001p00095. Formula as printed in Reed (1980), p. 21.
- Hunt, Bruce, 1999, Unsteady stream depletion from ground water pumping: Ground Water, v. 37, no. 1, p. 98-102; DOI
  10.1111/j.1745-6584.1999.tb00962.x. Formulas as printed in Reeves (2008) and in the USGS pycap-dss software release
  (Fienen and others, 2025).
- McKay, M.D., Beckman, R.J., and Conover, W.J., 1979, Comparison of three methods for selecting values of input
  variables in the analysis of output from a computer code: Technometrics, v. 21, no. 2, p. 239-245; DOI
  10.1080/00401706.1979.10489755. Method as described in Wyss and Jorgensen (1998).

Data: U.S. Census Bureau town points (Rolla's center); Missouri DNR public drinking water wells and certified well
records; U.S. Geological Survey and Missouri Geological Survey observation wells (drought levels); the Census of
Missouri Public Water Systems, 2026 edition (nearby pumping rates); the USGS Ozark Plateaus aquifer system model,
version 1.1 (Duncan and Clark, 2019; DOI 10.5066/P9H0PQ93). Each data set's link and date are in
`site/drawdown/data/notes/citations.json`.
