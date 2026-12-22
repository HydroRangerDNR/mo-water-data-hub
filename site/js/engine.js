/*
  The analysis engine: Python running inside this web page (Pyodide).

  Pyodide is large (about 13 MB), so it is downloaded only when it is
  needed: the first time the visitor opens the Site survey tab. The other
  tabs never download it.

  engine.load() starts it (once) and returns a promise that resolves when
  Python is ready. It loads Pyodide from this site's own vendor/pyodide
  folder (no outside websites), copies the analysis/*.py files into
  Python's file system, and then offers these calls to the rest of the page
  (docs/SURVEY_CONTRACT.md describes each one):
    filesNeeded(lat, lon, radiusMi, gridIndexes, scenario) -> data files to download
    historyFilesNeeded(data, live)  -> daily flow histories of the gages on the river trace
    traceKm(traceMi)                -> trace distance to request
    runQuery(request, data, live)   -> the report
    buildPackage(scenario, report, appVersion) -> a saved survey ("review package")
    readPackage(pkg)                -> { package, problem }: is this a saved survey?
    diff(pkg, report)               -> what changed between a saved survey and a new run

  The Python files are fetched like any other file of the site, so once a
  survey has run, the service worker (sw.js) keeps them for offline use.
*/
"use strict";

// The Python files, copied next to the site when it is published. Every
// module the analysis imports must be listed here (docs/SURVEY_CONTRACT.md).
const PYTHON_FOLDER = "py/analysis/";
const PYTHON_FILES = [
  "__init__.py", "grid.py", "geo.py", "trace.py", "query.py", "report.py",
  // The scenario, the state line and counties, flow context, wells by distance,
  // drought declarations, drawdown screening, evidence board and saved surveys.
  "scenario.py", "border.py", "flow.py", "wells.py", "declarations.py",
  "drawdown.py", "evidence.py", "review.py",
];
// Pyodide's own loader, kept on this site.
const PYODIDE_LOADER = "vendor/pyodide/pyodide.js";

const engine = {
  ready: null,  // a promise that resolves when Python is ready (set by engine.load)
  python: null,
};

/* Start Python, once. If starting fails (for example the network dropped),
   the next call tries again. */
engine.load = function load() {
  if (!engine.ready) {
    engine.ready = startPython();
    engine.ready.catch(() => { engine.ready = null; });
  }
  return engine.ready;
};

/* Start the Python engine once: load Pyodide's loader, start Python, and load the analysis files
   into it. */
async function startPython() {
  // 1. Pyodide's loader script, added to the page only now.
  if (typeof loadPyodide !== "function") {
    await new Promise((resolve, reject) => {
      const tag = document.createElement("script");
      tag.src = PYODIDE_LOADER;
      tag.onload = resolve;
      tag.onerror = () => { tag.remove(); reject(new Error(`Could not load ${PYODIDE_LOADER}`)); };
      document.head.appendChild(tag);
    });
  }
  // 2. Python itself. The full address of vendor/pyodide/, so Pyodide never looks elsewhere.
  const folder = new URL("vendor/pyodide/", document.baseURI).href;
  const pyodide = await loadPyodide({ indexURL: folder, packageBaseUrl: folder });
  // 3. The analysis code, all files at once.
  pyodide.FS.mkdirTree("/home/pyodide/analysis");
  const texts = await Promise.all(PYTHON_FILES.map(async (name) => {
    const response = await fetch(PYTHON_FOLDER + name);
    if (!response.ok) throw new Error(`Could not load ${name}`);
    return response.text();
  }));
  PYTHON_FILES.forEach((name, i) => pyodide.FS.writeFile(`/home/pyodide/analysis/${name}`, texts[i]));
  pyodide.runPython("import sys; sys.path.insert(0, '/home/pyodide'); from analysis import query, review");
  engine.python = pyodide;
  return pyodide;
}

/* Call a Python function with JSON in and JSON out. module is "query" or
   "review" (both in the analysis folder). */
function callPython(module, functionName, ...args) {
  const py = engine.python;
  py.globals.set("call_args", JSON.stringify(args));
  return JSON.parse(py.runPython(`import json\nfrom analysis import ${module}\njson.dumps(${module}.${functionName}(*json.loads(call_args)))`));
}

engine.filesNeeded = (lat, lon, radiusMi, gridIndexes, scenario) => callPython("query", "files_needed", lat, lon, radiusMi, gridIndexes, scenario || null);
engine.historyFilesNeeded = (data, live) => callPython("query", "history_files_needed", data, live);
engine.traceKm = (traceMi) => callPython("query", "trace_request_km", traceMi);
// run_query returns JSON text itself, so it is read twice.
engine.runQuery = (request, data, live) => JSON.parse(callPython("query", "run_query", request, data, live));
engine.buildPackage = (scenario, report, appVersion) => callPython("review", "build_package", scenario, report, appVersion);
engine.readPackage = (pkg) => {
  const [found, problem] = callPython("review", "read_package", pkg);
  return { package: found, problem };
};
engine.diff = (pkg, report) => callPython("review", "diff", pkg, report);
