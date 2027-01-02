# analysis/

The point query steps, written as plain Python, so the same code runs in the
data refresh job's tests and in the visitor's browser (through Pyodide):

1. Describe the scenario (withdrawal points, end use, amount to compare,
   peak rate, months, source and transport as described)
2. Locate the point (county, watershed, aquifer, alluvium, service area, drought)
3. Trace the river (upstream and downstream along the stream network)
4. Search the radius
5. Surface water
6. Groundwater
7. Private well use
8. Drought

Then the scenario parts: the border and county check, flow context, river
profile, wells by distance to 10 miles, drought declarations, the drawdown
screening (only when turned on) and the evidence board.

Files:

- `query.py`: steps 1 to 4, the list of files to download, and the entry
  point `run_query`.
- `report.py`: steps 5 to 8 and the report sections; puts all parts together.
- `scenario.py`: reads and gently checks the scenario.
- `border.py`: distance from every point to the Missouri state line, inside
  or outside, county and county line.
- `flow.py`: flow context at the nearest gages, and the river profile.
- `wells.py`: well records by distance band, to 10 miles.
- `declarations.py`: governor's drought declarations in force.
- `drawdown.py`: the drawdown screening (Theis with a river image well).
- `evidence.py`: the evidence board, with the statute's exact words.
- `review.py`: the saved review package and what changed on a rerun.
- `trace.py` (river miles along the traced river), `geo.py` (distances and
  point-in-polygon), `grid.py` (which grid squares to download).

The result's fields are listed in `docs/SURVEY_CONTRACT.md`; the methods
are in `docs/METHODS.md`. Tests are in `tests/`; they run on a saved copy of
the data (`tests/saved_data.py`), so a refresh never changes their answers.
