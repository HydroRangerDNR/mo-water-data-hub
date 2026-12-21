# analysis/

The point query steps, written as plain Python, so the same code runs in the
nightly job and in the visitor's browser (through Pyodide). Added in phase 3:

1. Enter the request (gallons per day to cubic feet per second)
2. Locate the point (county, watershed, aquifer, alluvium, service area, drought)
3. Trace the river (upstream and downstream along the stream network)
4. Search the radius
5. Surface water
6. Groundwater
7. Private well use
8. Drought
