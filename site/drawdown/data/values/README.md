# County aquifer values (`county_values.json`)

This folder holds the drawdown tool's county values: one row for each Missouri county and aquifer slot (360 rows),
taken from the DNR county workbook, reviewed by Missouri Geological Survey staff on December 30, 2026.

**This file is made by a program. Never edit it by hand.** To change a value, change the workbook and run the
program again. A hand edit would break the link between each number and the workbook cell it came from.

## What each row holds

- `T`, `S` and `leakance`: the workbook's own low, central and high values from its Aquifer Values sheet. T is
  transmissivity in ft²/day, S is the storage coefficient (no unit) and leakance is in 1/day. `leakance` is null
  where the workbook gives none.
- `rating` and `rating_words`: the workbook's evidence rating, 1 (an aquifer test in the county) to 5 (a regional or
  borrowed value; treat it as a placeholder).
- `disagreement`: true where the workbook's basis says DISAGREEMENT, meaning local tests and the USGS model or map
  differ by more than 3 times. Run both.
- `disagreement_against` (DISAGREEMENT rows only, else null): the T the workbook compared its local tests with, so
  the engine can run that value as the second run. `T` is that value; `what` names it as the workbook does ("the
  model median", "the regional value", "the map value", "the Bootheel average"); `how` says where it was found (the
  model's own cell, the DISAGREEMENT sentence, or the basis: an earlier map value, a borrowed regional test, the
  Bootheel average, or the geometric mean of a USGS map reading such as "about 600 to 1,000"); `ratio_stated` is the
  workbook's "N times"; `cell` is where `T` was read; `checked` is true when `T` is the sentence's or the model's
  own value, or when N times `T` is a number the basis states (the local test or tests), within the rounding of N.
  `T` is null, and `how` says why, if the basis names no value the ingest can find.
- `model`: the USGS Ozark model v1.1 values for the county (Ozark Model by County sheet), where the model covers the
  row's aquifer: the Ozark Aquifer (T 10th percentile, median and 90th percentile, S median, and confining-unit
  leakance where the model has a confining unit), the Springfield Plateau Aquifer (T median) or the St. Francois
  Aquifer (T, S and leakance medians). Other aquifers are outside the model, so `layer` is null and the values are
  null, which means "not available", never zero.
- `basis`: the workbook's "Where the values come from" text, after the privacy cleaning described below.
- `sources`: the report IDs the workbook cites, with each report's short name from its References sheet. D IDs
  (such as D02, the public drinking water wells layer) come from its Data Sources sheet.
- `provenance`: for every number in the row, the workbook cell it came from, such as `"T.central": "Aquifer
  Values!G5"`. Text fields and report names have their cells too.
- `reproduced` (each row): what the rules (A to I) give when they are run on the workbook's own test records for
  the row, against the workbook's published numbers. `T`, `S` and `rating` are true (the same within the tolerance),
  false (different) or null (at least one number cannot be checked from the records). `note` says it in words and
  `route` names the kind of row (such as "Shallow bedrock" or "Ozark bedrock"). `how` says, for each T and S number,
  whether ours came "from records", was taken "as stated" (a borrowed or assumed number the basis states) or is
  "untraced". `ours` holds our T and S low, central and high and our rating. The published values in `T`, `S` and
  `rating` stay the workbook's numbers; `ours` never replaces them.
- `reproduction` (the whole file): `rows` (360), `matched`, `differ` (each differing row with what differs and why),
  `untraced` (each row with a number that cannot be checked, and why), `tolerance` (0.006: the workbook rounds to
  three significant figures, and 0.6 percent still catches an arithmetic mean used where the rules call for a
  geometric one), `rows_by_part` (agree, differ and untraced counts for T, S and rating), `values_checked` and
  `sheet_counts` (each count the workbook states against the count of its rows).
- `reproduction.json` and `reproduction.md`, beside this file, hold the same comparison. The markdown has a table of
  every row that differs, with its reason, for a reader.

The `rules` block records the workbook's rule settings: Cooper-Jacob straight-line fits start at 15 minutes; the 5 ft
and 50 gpm floors apply only to the Ozark, Cambrian-Ordovician, St. Francois and Wilcox aquifers, not to glacial
drift or alluvium; 984 ft²/day is the fallback median; more than 3 times apart is a disagreement; river-pooled
alluvium uses 267 ft²/day per gpm/ft of specific capacity; storage is plausible from 0.00001 to 0.3, and karst runs
use a low S of 0.0002 and a high S up to 0.02. A "large" withdrawal is left undefined (null): no size alone calls for
a site test. The ingest stops if the workbook no longer states the settings it gives in words (on Start Here: 15
minutes, the floors and where they apply, 984 ft²/day, 3 times and "large" left undefined; in the Aquifer Values
basis: 267 ft²/day per gpm/ft), so a person must confirm a changed rule before this file changes. The storage limits
come from the rules guide and the workbook's Methods sheet.

`source.sha256` names the exact workbook file the values came from. `values_version` changes whenever the values
change; every drawdown result, report and run receipt records it.

## How it is made

```
pip install -r pipeline/requirements.txt
MGS_WORKBOOK=/path/to/workbook.xlsx python -m pipeline.drawdown_values.build_values
```

or `python -m pipeline.drawdown_values.build_values --workbook PATH [--out-dir PATH] [--made DATE]`. It writes
`county_values.json`, `reproduction.json` and `reproduction.md`, and sets `made_by` to
`pipeline/drawdown_values/build_values.py`. The code is in `pipeline/drawdown_values/`: `read_workbook.py` reads the
sheets (columns are found by their header words in row 4, never by position), `privacy.py` cleans the text and scans
the file, `ingest.py` builds the rows, `rules.py` holds rules A to I, and `build_values.py` runs the rules on each
row's records, fills in `reproduced` and `reproduction`, and writes the files.

**Do not run the ingest alone** (`python -m pipeline.drawdown_values.ingest`) to make this file. It still works, but
it overwrites `county_values.json` with `reproduced: null`, `reproduction: null` and `made_by` set to `ingest.py`,
and leaves `reproduction.json` and `reproduction.md` out of step with it. The output is
deterministic: rows in workbook order, fixed key order and formatting, and `made` from `--made`, which defaults to
the review date. Running it again on the same workbook changes nothing.

The screens open one county at a time, from `data/county_values/<county>.json`: the same rows and the same words about
the whole file, cut by `node site/drawdown/tools/make_slim_files.mjs`. Run it after this file changes; the engine tests
check that the two agree.

The workbook itself is never committed, because its Pump Tests sheet holds per-well internal test analyses. Its
tests run where the workbook is present:

```
MGS_WORKBOOK=/path/to/workbook.xlsx python -m unittest pipeline.drawdown_values.tests.test_read_workbook pipeline.drawdown_values.tests.test_ingest pipeline.drawdown_values.tests.test_reproduce_workbook -v
```

Without the workbook, those tests skip and say why. A tiny workbook built in the tests still exercises the reader,
the cleaning and the ingest.

## What is kept out

Only county-level values, ratings, sources by report name and cell references are written. The file never holds a
pump-test or public-well row, a well owner's name, an address, an MGS WL number, an internal file name or location,
or a staff name. Public water system names in a basis are allowed (DEC-70). A basis sentence may name a public water
supply well and give the T its test gave (for example "Pump tests: 1 well, T 544" for a city well), because that is
how the workbook explains a county value resting on one or two wells. It never gives the test's date, its readings,
an MGS WL number or where the test file is kept. Before the file is replaced,
`privacy.scan_values_file` checks every key and string, and the ingest writes nothing if the scan finds a problem.
Staff names are never typed into this repository: the cleaning reads them at run time from the workbook's reviewer
line and from the maintainer's private internal-terms list. A private owner's name in a basis becomes "private"
("the private well").

## Notes on the December 30, 2026 workbook

- **Pump-test count.** The Start Here sheet says the Pump Tests sheet holds 634 analyses; the Pump Tests sheet's own
  note says 635. Counting the rows gives 635: 527 used and 108 listed but not used, from 436 wells, which matches
  the sheet note exactly. Start Here is one short because it was not updated for the last row added, the St. Clair
  County Brush Creek Public Use Area test (source P06, December 30, 2026). The Public Well Tests count, 116, agrees
  everywhere.
- **SPADE well 1 and Eureka well 9** are still rows on Pump Tests, marked not used, with the note "removed from the
  county value at MoDNR's direction, December 30, 2026." The Montgomery County and St. Louis County bedrock rows say
  they are listed but not used. SPADE well 2 is still used.
- **The St. Clair County Brush Creek test** is a Pump Tests row marked not used: 1.25 ft of drawdown at 40 gpm is under
  the 5 ft and 50 gpm floors. The St. Clair bedrock row keeps its model-based value and rating 4 (calibrated model
  only) and says the test is listed, not used.
- **Several lines on one test.** Every Pump Tests T cell in this workbook holds one number. The 1991 Norwood test
  (Wright County) was fit with three lines; its T cell holds the late line (512.9, shown as 513), and the other two
  (328 and 2,451) are in its notes. The reader would keep every number a T cell holds, in order, so a cell written
  "328, 2,451, 513" gives three values for rule B3.
