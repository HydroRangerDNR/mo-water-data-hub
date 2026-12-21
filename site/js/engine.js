/*
  The analysis engine: Python running inside this web page (Pyodide).

  Loads Pyodide from this site's own vendor/pyodide folder (no outside
  websites), copies the analysis/*.py files into Python's file system, and
  offers three calls to the rest of the page:
    filesNeeded(lat, lon, radiusMi, gridIndexes) -> list of data files
    traceKm(traceMi)                              -> trace distance to request
    runQuery(request, data, live)                 -> the report
*/
"use strict";

// The Python files, copied next to the site when it is published.
const PYTHON_FOLDER = "py/analysis/";
const PYTHON_FILES = ["__init__.py", "grid.py", "geo.py", "trace.py", "query.py", "report.py"];

const engine = {
  ready: null,  // a promise that resolves when Python is ready
  python: null,
};

engine.ready = (async () => {
  // The full address of vendor/pyodide/, so Pyodide never looks elsewhere.
  const folder = new URL("vendor/pyodide/", document.baseURI).href;
  const pyodide = await loadPyodide({ indexURL: folder, packageBaseUrl: folder });
  pyodide.FS.mkdirTree("/home/pyodide/analysis");
  for (const name of PYTHON_FILES) {
    const response = await fetch(PYTHON_FOLDER + name);
    if (!response.ok) throw new Error(`Could not load ${name}`);
    pyodide.FS.writeFile(`/home/pyodide/analysis/${name}`, await response.text());
  }
  pyodide.runPython("import sys; sys.path.insert(0, '/home/pyodide'); from analysis import query");
  engine.python = pyodide;
  return pyodide;
})();

/* Call a Python function in analysis.query with JSON in and JSON out. */
function callPython(functionName, ...args) {
  const py = engine.python;
  py.globals.set("call_args", JSON.stringify(args));
  return JSON.parse(py.runPython(`import json\nfrom analysis import query\njson.dumps(query.${functionName}(*json.loads(call_args)))`));
}

engine.filesNeeded = (lat, lon, radiusMi, gridIndexes) => callPython("files_needed", lat, lon, radiusMi, gridIndexes);
engine.traceKm = (traceMi) => callPython("trace_request_km", traceMi);
engine.runQuery = (request, data, live) => JSON.parse(callPython("run_query", request, data, live));
