/*
  The analysis engine: Python running in the visitor's browser (Pyodide).

  Pyodide is large (about 13 MB), so it is downloaded only when it is
  needed: the first time the visitor opens the Site survey tab. The other
  tabs never download it.

  Python works in a Web Worker (js/engine-worker.js), a second thread of the
  browser, so the page stays smooth meanwhile. If a browser cannot start the
  Worker, Python runs in the page itself, as it did before version 1.2: the
  same answers, but the page waits.

  engine.load() starts it (once) and returns a promise that resolves when
  Python is ready. It loads Pyodide from this site's own vendor/pyodide
  folder (no outside websites), copies the analysis/*.py files into
  Python's file system, and then offers these calls to the rest of the page.
  Every one returns a promise, so callers must await it
  (docs/SURVEY_CONTRACT.md describes each one):
    filesNeeded(lat, lon, radiusMi, gridIndexes, scenario) -> data files to download
    historyFilesNeeded(data, live)  -> daily flow histories of the gages on the river trace
    traceKm(traceMi)                -> trace distance to request
    runQuery(request, data, live)   -> the report
    buildPackage(scenario, report, appVersion) -> a saved survey ("review package")
    diff(pkg, report)               -> what changed between a saved survey and a new run

  The Python files are fetched like any other file of the site, so once a
  survey has run, the service worker (sw.js) keeps them for offline use.
*/
"use strict";

// The Python files, copied next to the site when it is published. Every
// module the analysis imports must be listed here (docs/SURVEY_CONTRACT.md).
const PYTHON_FOLDER = "py/analysis/";
const PYTHON_FILES = [
  "__init__.py", "words.py", "grid.py", "geo.py", "trace.py", "rivers.py", "query.py", "report.py",
  // Page one, the main sections and the low flow at the site.
  "answers.py", "body.py", "low_flow.py", "springs.py",
  // The scenario, the state line and counties, flow context, wells by distance,
  // drought declarations, drawdown screening, evidence board and saved surveys.
  "scenario.py", "border.py", "flow.py", "wells.py", "declarations.py",
  "drawdown.py", "evidence.py", "review.py",
];
// Pyodide's own loader, kept on this site.
const PYODIDE_LOADER = "vendor/pyodide/pyodide.js";

// Starts Python and calls it: a Worker's script, or an ordinary one in the page.
const PYTHON_RUNNER = "js/engine-worker.js";

const engine = {
  ready: null,     // a promise that resolves when Python is ready (set by engine.load)
  call: null,      // (module, function name, JSON text) -> a promise of JSON text, once ready
  downloads: [],   // what the Worker downloaded (addresses), to keep for offline use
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

/* Start the Python engine once: in a Worker, or in the page when that fails. The Python files must be of the same version
   as this page. When newer ones have been published since, before the start or during it, the page opens again with them
   (Hub.openNewer, js/shell.js) and nothing here goes on. */
async function startPython() {
  const pageIsLeaving = new Promise(() => {});
  if (await Hub.openNewer()) return pageIsLeaving;
  try {
    await startAnywhere();
  } catch (error) {
    if (await Hub.openNewer()) return pageIsLeaving;
    throw error;
  }
}

async function startAnywhere() {
  const start = { site: new URL("./", document.baseURI).href, loader: PYODIDE_LOADER, folder: PYTHON_FOLDER, files: PYTHON_FILES };
  try {
    await startInWorker(start);
  } catch (error) {
    console.warn("Python could not start in a Worker, so it runs in the page:", error);
    await startInPage(start);
  }
}

/* Python in a Worker. Each question carries a number, and the answer brings the number back. */
async function startInWorker(start) {
  const worker = new Worker(PYTHON_RUNNER, { type: "module" });   // Pyodide runs only in a "module" Worker
  const waiting = new Map();   // number -> { resolve, reject }
  let asked = 0, stopped = null;   // stopped: why the Worker ended, once it has
  const ask = (message) => new Promise((resolve, reject) => {
    if (stopped) { reject(stopped); return; }
    const id = asked += 1;
    waiting.set(id, { resolve, reject });
    worker.postMessage({ id, ...message });
  });
  const call = (...question) => ask({ call: question });
  worker.onmessage = ({ data: { id, answer, error } }) => {
    const { resolve, reject } = waiting.get(id);
    waiting.delete(id);
    if (error === undefined) resolve(answer); else reject(new Error(error));
  };
  // The Worker itself failed: nothing it is asked will be answered, and the next engine.load() starts a new one.
  worker.onerror = (event) => {
    stopped = new Error(event.message || "The Worker could not start");
    worker.terminate();
    if (engine.call === call) engine.ready = null;   // not while it is starting: startPython then goes on in the page
    for (const { reject } of waiting.values()) reject(stopped);
    waiting.clear();
  };
  try {
    engine.downloads = await ask({ start });
  } catch (error) {
    worker.terminate();
    throw error;
  }
  engine.call = call;
}

/* Python in the page itself. */
async function startInPage(start) {
  if (typeof loadPyodide !== "function") await addScript(PYODIDE_LOADER);
  if (typeof startAnalysis !== "function") await addScript(PYTHON_RUNNER);
  await startAnalysis(start);
  engine.call = async (...call) => callAnalysis(...call);
}

/* Add one of this site's scripts to the page, only when it is needed. */
function addScript(address) {
  return new Promise((resolve, reject) => {
    const tag = document.createElement("script");
    tag.src = address;
    tag.onload = resolve;
    tag.onerror = () => { tag.remove(); reject(new Error(`Could not load ${address}`)); };
    document.head.appendChild(tag);
  });
}

/* Call a Python function with JSON in and JSON out. module is "query" or
   "review" (both in the analysis folder). */
async function callPython(module, functionName, ...args) {
  return JSON.parse(await engine.call(module, functionName, JSON.stringify(args)));
}

/* The same for a call that takes the survey's data files. They are written as JSON one at a time with a pause after each (nextTurn, js/render.js):
   several megabytes in one go would stop the page for about a quarter of a second. */
async function callWithFiles(module, functionName, request, files, live) {
  const parts = [];
  for (const [name, content] of Object.entries(files)) {
    parts.push(`${JSON.stringify(name)}:${JSON.stringify(content)}`);
    await nextTurn();
  }
  return JSON.parse(await engine.call(module, functionName, `[${JSON.stringify(request)},{${parts.join(",")}},${JSON.stringify(live)}]`));
}

engine.filesNeeded = (lat, lon, radiusMi, gridIndexes, scenario) => callPython("query", "files_needed", lat, lon, radiusMi, gridIndexes, scenario || null);
engine.historyFilesNeeded = (data, live) => callPython("query", "history_files_needed", data, live);
engine.traceKm = (traceMi) => callPython("query", "trace_request_km", traceMi);
// What the page has to ask StreamStats for: "low flow", "land" or null (analysis/low_flow.py).
engine.needsEstimate = (request, data, live) => callWithFiles("low_flow", "needs_estimate", request, data, live);
// run_query returns JSON text itself, so it is read twice.
engine.runQuery = async (request, data, live) => JSON.parse(await callWithFiles("query", "run_query", request, data, live));
engine.buildPackage = (scenario, report, appVersion) => callPython("review", "build_package", scenario, report, appVersion);
engine.diff = (pkg, report) => callPython("review", "diff", pkg, report);
