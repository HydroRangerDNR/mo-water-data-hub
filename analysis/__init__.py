"""
The point query, written as plain Python.

The same files run in two places:
  - in the visitor's web browser, through Pyodide (Python for the web), and
  - in the GitHub data refresh and its tests, with ordinary Python.

Nothing in this folder downloads anything. The web page (or a test) hands in
the data, and these functions do the math and return the results.
"""
