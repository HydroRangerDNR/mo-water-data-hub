/*
  Starting Python (Pyodide) and calling the analysis, in one place.

  js/engine.js starts this file in a Web Worker: a second thread of the browser, so the page keeps scrolling and answering
  while Python loads and works. In a browser that cannot start the Worker, engine.js adds this same file to the page as an
  ordinary script and calls the same two functions there; the answers are the same, but the page waits while Python works.
  That is why this file has no import or export lines.

  Nothing here knows about the survey. It downloads only the files engine.js names, all from this site, and sends nothing. In
  the Worker, js/worker-guard.js sees to that; in the page, the page's security policy does.
*/
"use strict";

let analysisPython = null;   // Pyodide, once started

/* Start Python and load the analysis files into it. site: the full address of the site's top folder; loader: Pyodide's own
   loader; folder and files: the Python files. */
async function startAnalysis({ site, loader, folder, files }) {
  const loaderAddress = new URL(loader, site).href;
  // In a Worker the loader is fetched here; engine.js has already added it to the page otherwise.
  if (typeof globalThis.loadPyodide !== "function") await import(loaderAddress);
  // The full address of Pyodide's folder, so Pyodide never looks elsewhere.
  const home = new URL(".", loaderAddress).href;
  const pyodide = await globalThis.loadPyodide({ indexURL: home, packageBaseUrl: home });
  // The analysis code, all files at once.
  pyodide.FS.mkdirTree("/home/pyodide/analysis");
  const texts = await Promise.all(files.map(async (name) => {
    const response = await fetch(new URL(folder + name, site));
    if (!response.ok) throw new Error(`Could not load ${name}`);
    return response.text();
  }));
  files.forEach((name, i) => pyodide.FS.writeFile(`/home/pyodide/analysis/${name}`, texts[i]));
  pyodide.runPython("import sys; sys.path.insert(0, '/home/pyodide'); from analysis import query, review");
  analysisPython = pyodide;
}

/* Call a Python function with JSON text in and JSON text out. module is "query" or "review" (both in the analysis folder);
   args is the JSON text of the list of arguments. */
function callAnalysis(module, functionName, args) {
  analysisPython.globals.set("call_args", args);
  return analysisPython.runPython(`import json\nfrom analysis import ${module}\njson.dumps(${module}.${functionName}(*json.loads(call_args)))`);
}

// In a Worker only: each message from engine.js is { id, start } or { id, call }, answered with { id, answer } or { id, error }.
if (typeof WorkerGlobalScope === "function") {
  globalThis.onmessage = async ({ data: { id, start, call } }) => {
    try {
      if (start) {
        await import(new URL("js/worker-guard.js", start.site).href);   // before anything else is loaded
        await startAnalysis(start);
        // What this Worker downloaded: the page's own list of downloads does not have it (survey.js, keepForOffline).
        globalThis.postMessage({ id, answer: performance.getEntriesByType("resource").map((entry) => entry.name) });
      } else {
        globalThis.postMessage({ id, answer: callAnalysis(...call) });
      }
    } catch (error) {
      globalThis.postMessage({ id, error: String((error && error.message) || error) });
    }
  };
}
