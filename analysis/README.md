# analysis/

The point query steps, written as plain Python, so the same code runs in the
nightly job's tests and in the visitor's browser (through Pyodide):

1. Enter the request (gallons per day to cubic feet per second)
2. Locate the point (county, watershed, aquifer, alluvium, service area, drought)
3. Trace the river (upstream and downstream along the stream network)
4. Search the radius
5. Surface water
6. Groundwater
7. Private well use
8. Drought

Files: `query.py` (steps 1 to 4 and the entry point `run_query`), `report.py`
(steps 5 to 8 and the report sections), `trace.py` (river miles along the
traced river), `geo.py` (distances and point-in-polygon), `grid.py` (which
grid squares to download). Tests are in `tests/`.
