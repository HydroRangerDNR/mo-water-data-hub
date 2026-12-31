# Golden math cases

`golden.json` holds 224 test problems for the drawdown engine, each with an answer worked out by a separate
program. `../golden.test.js` runs every one through the engine and fails if any answer falls outside its allowed gap.
It also fails, and does not skip, if `golden.json` is missing.

## What the cases are

Each case is one groundwater problem with a known answer: a pumping well at (0, 0), an aquifer (T, S and, for leaky
cases, leakance), a time, a point, and sometimes straight rivers or walls. The answer is the drop in feet at that
point, except for `stream_share`, where it is the share of pumping taken from a stream (0 to 1). Units and conventions
are written at the top of `golden.json`.

The test checks each pumping case two ways: the direct sum (`dropAt` in `drawdown.js`) and the fast path that reads
a table (`drawdown`). Thinning cases with a pumping rate are checked both ways, then corrected with `thinnedDrop`.
Pure thinning cases and stream share cases have one answer each. That is 425 engine answers for 224 cases.

| Kind | Cases | What it tests |
|---|---|---|
| leaky | 42 | Hantush-Jacob leaky aquifer, including two fully settled cases |
| theis | 39 | Theis, open confined aquifer |
| river_wall | 23 | A river on one side and a wall on the other, parallel or at right angles |
| strip | 21 | A valley between two walls |
| river | 20 | One straight river that holds its level |
| recovery | 20 | Drop still left after pumping stops |
| wall | 17 | One straight wall that passes no water |
| thinning | 14 | Jacob's correction for an unconfined aquifer that thins as it drains |
| stream_share | 12 | Share of pumping taken from a stream (Glover-Balmer, and three with a wall behind the well) |
| multi | 10 | Several wells with their own start and stop days |
| pumping_well | 6 | Aquifer drop at the pumped well's own radius |
| **Total** | **224** | 218 at level "core" (the engine must match) and 6 at level "extra" (beyond the contract) |

About a third of the cases (81) were drawn at random with a fixed seed over the full Missouri range of rates, T, S,
times and distances, so no corner of the range was picked by hand. One thinning case has no answer (`null`): the
full-thickness drop is more than half the thickness, so the well runs dry and the engine must refuse.

## How they were made

The answers come from an independent Python program written from the same equations as the engine, without reading
the engine's code. It integrates each equation directly with SciPy instead of using the textbook well-function series
or printed tables:

- Theis and leaky: the well-function integral, added up by `scipy.integrate.quad`. The 22 leaky cases picked by hand
  were also checked against de Hoog Laplace inversion and agree.
- Rivers, walls and valleys: the spread of water from the well, integrated over the days of pumping between the
  edges. The engine uses image wells for these, so the two methods are different routes to the same answer.
- Several wells and recovery: one well and one start or stop at a time, then added.
- Thinning: the exact root of s = d - d²/(2b).
- Stream share: the Glover-Balmer bell curve integrated numerically; the three walled cases by de Hoog Laplace
  inversion of the strip-aquifer answer.

The program is kept with the project's private lab notes. It is not published, and nothing in `golden.json` points to
it. `golden.json` holds only inputs, answers, allowed gaps and short descriptions of the math.

The allowed gap for each case is 0.1 percent of the answer or 0.0005 ft, whichever is larger (0.0001 for thinning and
stream share), rounded to three significant digits. On 2026-12-30 the engine used at most 0.3 percent of any allowed gap.

This copy was regenerated on 2026-12-30 with Python 3.14.4, SciPy 1.18.1, NumPy 2.5.2 and mpmath 1.3.0. It took about
23 seconds. Running the program a second time gave the same bytes.

## File fingerprint

SHA-256 of `golden.json`: `da7c5c188830bb1cf6304c1a6087bfa1ed93f8141307e298f181589ae6c31aa0`

The test checks this value, so `golden.json` cannot change without this file changing too. To regenerate: run the
program from the lab notes, copy its `golden.json` here, and update the SHA-256 above and the expected counts at the
top of `../golden.test.js` together.

## The 43 grid cases that are missing

The original set had 267 cases. The other 43 came from MODFLOW 6 (version 6.8.2) grid model runs, at a wider
allowed gap:

- 24 from eight confined problems, three cases each: Theis (3), leaky (6), river (3), wall (3), river and wall (3),
  strip valley (3), and three wells on and off (3);
- 15 thinning cases from five unconfined runs where the water table falls;
- 4 stream share cases from the two unconfined runs beside a stream.

Their saved grid results are not in this copy of the project, and the grid tools (MODFLOW 6 and flopy) are not
installed here, so they could not be regenerated. They are not in `golden.json`, and the count of 224 is not padded to
make up for them. When the grid results are available again, the program adds them when their case file is present,
and the counts in the test and in this file need to be raised to match.
