/*
  The service worker: what lets the hub open with no connection, and be
  installed as an app.

  What a service worker is: a small script the browser keeps for this site.
  Once the hub has been opened online, the browser runs this script for
  every file the hub asks for, and the script decides whether to answer
  from the internet or from a copy the browser saved on this computer.
  The copies stay in the browser's own storage on this computer. Nothing
  is sent anywhere; the script only answers the hub's own requests.

  What is saved, and how each kind of file is answered:

    1. The app itself (pages, styles, scripts, fonts, icons: the list
       APP_FILES below). Saved when the service worker is installed, and
       answered from the saved copy, which is fast and works offline. Each
       publish of the site stamps APP_VERSION into this file, a fingerprint
       of the app's own files (.github/scripts/stamp_service_worker.sh).
       When an app file changed, the browser notices the next time the hub is
       opened, saves the new app files and deletes the old ones. That takes a
       few seconds, so the page just opened is still the old one: it offers to
       open again (js/shell.js), and does so by itself before the Site survey
       starts. A page of version 1.1 cannot, so this script opens it again
       (openOldPage below). A publish of new data alone leaves this file as
       it was, so nothing of the app is downloaded again.

    2. Data files (data/...). Always asked from the internet first, so a
       visitor who is online always sees the newest data. Each answer is
       saved; with no connection, the saved copy is used and marked
       (the "X-Hub-Offline-Copy" header), and the page then says
       "Offline: data as of <date>" in its header (site/js/shell.js). When
       the connection is there but does not answer, the page asks again with
       the header "X-Hub-Saved-Copy" and gets the saved copy at once. The
       data tabs' own files (DATA_FILES below) are saved when the service
       worker is installed, so every data tab works offline even if it was
       never opened, and so are the Site survey's newer statewide files
       (SURVEY_DATA_FILES). Other data files (chart histories, the rest of
       the Site survey's data) are saved when they are first used. An open
       window looks for newer data (js/shell.js) with the address
       data/manifest.json?check, which this script leaves alone: the saved
       manifest dates the saved copies, so it is replaced only after them.

    3. Python for the Site survey (vendor/pyodide/, about 13 MB). Never
       downloaded in advance: saved the first time the Site survey starts
       Python, then answered from the saved copy. Kept until the Pyodide
       version changes (PYODIDE_VERSION).

    4. The background map (basemap/missouri.pmtiles, about 180 MB). Never
       saved whole. The map asks for it in small pieces ("ranges"); the
       pieces for areas already viewed are saved (at most MAP_PIECES_KEPT),
       so those areas still show offline. Elsewhere, offline, the map shows
       the data on a plain background.

    5. Anything from another website (the live USGS and NOAA services the
       Site survey asks) is left alone: online it works as usual, offline
       it fails and the survey says "not available" for that part.

    6. Drawdown (everything under drawdown/: the drawdown tool,
       its engine and its data). Never saved and never listed below:
       Drawdown and section 7.4 of the Site survey need an internet
       connection. Its scripts, styles and data are left to the browser
       exactly as if this script did not exist. Opening one of its pages
       is passed straight to the internet; only when the internet cannot
       be reached is the answer a short notice made on the spot
       (drawdownNotice below) instead of the browser's own error page.
       Nothing is saved for either.
       The hub's own scripts that a Drawdown page uses come from the internet
       first too (appFile below), so they are as new as the page's others.
       (offline/tests/test_drawdown_excluded.py checks all of this.)

  The offline download package (offline/ in the repository) does not
  include this file: that copy runs from a small server on the visitor's
  own computer and needs no service worker. It leaves out drawdown/ too.
*/
"use strict";

// ---- Versions ---------------------------------------------------------------------
// Replaced by the publish workflow with a fingerprint of the app's files.
// "dev" means a copy that was not published (for example on a laptop).
const APP_VERSION = "dev";
// A copy that was not published is being worked on: its app files are then
// asked from the server first, so changes show at once (offline, the saved
// copy is still used).
const UNPUBLISHED = APP_VERSION === "dev";
// The Pyodide version in vendor/pyodide/. Change it when Pyodide is upgraded
// (an automated test checks it matches site/vendor/pyodide/README.md).
const PYODIDE_VERSION = "314.0.8";

// The browser's saved copies, by kind. Names start with "wdh-" (Water Data
// Hub) so this script never touches anything else on the same website.
const APP_CACHE = `wdh-app-${APP_VERSION}`;
const DATA_CACHE = "wdh-data";
const PYTHON_CACHE = `wdh-python-${PYODIDE_VERSION}`;
const MAP_CACHE = "wdh-basemap";
const CURRENT_CACHES = [APP_CACHE, DATA_CACHE, PYTHON_CACHE, MAP_CACHE];

// The header that marks an answer given from a saved copy because the
// internet could not be reached. site/js/shell.js reads it.
const OFFLINE_HEADER = "X-Hub-Offline-Copy";

// ---- The files saved at install --------------------------------------------------------
// Addresses are relative to this file, which sits in the site's top folder.
// An automated test (offline/tests/test_app_files.py) checks that every page,
// style, script and font the hub's pages (index.html, report.html and
// packet/packet.html) use is in this list, including the stylesheets they
// load through @import. Nothing under drawdown/ is ever listed here
// (offline/tests/test_drawdown_excluded.py).
const APP_FILES = [
  "./",
  "index.html",
  "report.html",
  "config.json",
  "manifest.webmanifest",
  "css/style.css",
  "css/views.css",
  "css/overview.css",
  "css/report-graphics.css",
  "js/basemap.js",
  "js/format.js",
  "js/fresh.js",
  "js/mapview.js",
  "js/shell.js",
  "js/components.js",
  "js/views/overview.js",
  "js/views/lakes.js",
  "js/views/groups.js",
  "js/views/streamflow.js",
  "js/views/groundwater.js",
  "js/views/drought.js",
  "js/views/about.js",
  "js/data.js",
  "js/engine.js",
  "js/engine-worker.js",
  "js/worker-guard.js",
  "js/graphics.js",
  "js/reviews.js",
  "js/render.js",
  "js/scroll-boxes.js",
  "js/survey.js",
  "js/report.js",
  "js/installable.js",
  "css/atlas/tokens.css",
  "css/atlas/binding.css",
  "css/atlas/plate.css",
  "css/plates/lakes.css",
  "css/plates/groups.css",
  "css/plates/streamflow.css",
  "css/plates/groundwater.css",
  "css/plates/drought.css",
  "css/plates/about.css",
  "css/survey.css",
  "css/agreement.css",
  "js/draft.js",
  "js/atlas.js",
  "js/survey-drawdown.js",
  "js/survey-packet.js",
  "js/agreement.js",
  "packet/packet.html",
  "packet/packet.css",
  "packet/packet.js",
  "packet/receipt.js",
  "packet/recheck.js",
  "vendor/leaflet/leaflet.js",
  "vendor/leaflet/leaflet.css",
  "vendor/protomaps-leaflet/protomaps-leaflet.js",
  "fonts/archivo-latin.woff2",
  "fonts/archivo-latin-ext.woff2",
  "fonts/archivo-italic-latin.woff2",
  "fonts/archivo-italic-latin-ext.woff2",
  "fonts/source-serif-4-italic-latin.woff2",
  "fonts/source-serif-4-italic-latin-ext.woff2",
  "icons/icon.svg",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "icons/apple-touch-icon.png",
];

// The data tabs' files (in data/), about 1.7 MB together. The same test
// checks that every file a data tab loads is in this list.
const DATA_FILES = [
  "manifest.json",
  "lakes.geojson",
  "lake_groups.json",
  "streamgages.geojson",
  "gage_low_flow.json",
  "obs_wells.geojson",
  "drought_by_county.json",
  "drought_state.json",
  "missouri_counties.geojson",
  "missouri_outline.geojson",
  "rivers.geojson",
];

// The Site survey's newer statewide files (about 1.1 MB together): the
// detailed state line and counties (distances to the line and the 30-mile
// band), flow statistics by gage, navigation flow targets and the
// governor's drought orders. Saved at install too, so a survey started
// offline has them even if this browser never ran one online. The other
// files a survey reads (grid squares, chart histories, larger layers) are
// saved the first time a survey uses them.
const SURVEY_DATA_FILES = [
  "missouri_line.geojson",
  "missouri_counties_detailed.geojson",
  "gage_statistics.json",
  "navigation_targets.json",
  "drought_declarations.json",
];

// ---- The background map ----------------------------------------------------------------
const MAP_FILE = "basemap/missouri.pmtiles";
// At most this many pieces of the map are kept (the oldest are removed
// first). Pieces are usually 10 to 100 KB, so this is at most a few
// tens of MB, and usually much less.
const MAP_PIECES_KEPT = 1500;

// ---- Drawdown ---------------------------------------------------------------
// Drawdown's folder. Everything in it needs the internet (see 6 above).
const DRAWDOWN_FOLDER = "drawdown";
// The two sentences of the offline notice. DRAWDOWN_DRAFT is the drawdown
// tool's draft sentence, word for word; a test checks that it equals
// HubDraft.DRAWDOWN in js/draft.js (a service worker cannot read that file,
// which is written for pages). DRAWDOWN_OFFLINE is the same sentence the
// Site survey's section 7.4 shows offline (ARCHITECTURE.md, section 7.1).
const DRAWDOWN_DRAFT = "DRAFT. This drawdown tool is still being built and checked. Its results are not to be used for any purpose yet.";
const DRAWDOWN_OFFLINE = "Drawdown needs an internet connection; not available offline.";

// The site's top folder as an address path, such as "/mo-water-data-hub/".
const SITE_PATH = new URL("./", self.location).pathname;

// ---- 1. Install: save the app and the data tabs' files ---------------------------------
self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    // "no-cache" asks the server whether the browser's ordinary short-term
    // copy is still the newest, so the files saved are the ones just
    // published, and what the page has just downloaded is not sent twice. If
    // any app file cannot be fetched, the install fails and the browser tries
    // again on the next visit.
    const app = await caches.open(APP_CACHE);
    await app.addAll(APP_FILES.map((file) => new Request(file, { cache: "no-cache" })));
    // Data files: a missing one (for example one not published yet) is
    // skipped; the tab that uses it says so.
    const data = await caches.open(DATA_CACHE);
    await Promise.all([...DATA_FILES, ...SURVEY_DATA_FILES].map(async (name) => {
      try {
        const response = await fetch(new Request(`data/${name}`, { cache: "no-cache" }));
        if (response.ok) await data.put(new URL(`data/${name}`, self.location).href, response);
      } catch (error) { /* skipped; saved later when the tab uses it */ }
    }));
    // Take over from an older version at once (it is deleted below).
    await self.skipWaiting();
  })());
});

// ---- 2. Activate: delete the copies an older version saved ------------------------------
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    let fromBefore12 = false;
    for (const name of await caches.keys()) {
      if (!name.startsWith("wdh-") || CURRENT_CACHES.includes(name)) continue;
      if (name.startsWith("wdh-app-")) {
        const files = await caches.open(name);
        if (await files.match("js/shell.js") && !(await files.match("js/fresh.js"))) fromBefore12 = true;
      }
      await caches.delete(name);
    }
    // Start answering for pages that are already open.
    await self.clients.claim();
    // Not waited for: the new page is answered only after this step has ended.
    if (fromBefore12) openOldPage();
  })());
});

/* Open the hub's page again when it is from before version 1.2 (its saved
   files have no js/fresh.js, which came with 1.2). Such a page knows nothing
   of newer files, and its Site survey would start with half of them and
   fail. Of several windows only the one used last, which the browser lists
   first, is opened again, and only if it is the hub: another one may hold a
   finished survey, which still works there. "?reopened": this script knows
   only the address a page was opened with, so the new page looks up which
   tab was open (js/shell.js, findTab). */
async function openOldPage() {
  // Tried again each second: a page that is still loading is not listed yet, and a click at the same moment cancels it.
  for (let i = 0; i < 10; i++) {
    const [page] = await self.clients.matchAll({ type: "window" });
    if (page) {
      const url = new URL(page.url);
      if (!["", "index.html"].includes(url.pathname.slice(SITE_PATH.length))) return;
      url.search = "?reopened";
      const opened = await page.navigate(url.href).catch(() => null);
      if (opened) return;
    }
    await new Promise((resolve) => { setTimeout(resolve, 1000); });
  }
}

// ---- 3. Answer each request --------------------------------------------------------------
self.addEventListener("fetch", (event) => {
  const request = event.request;
  // Only plain downloads ("GET") from this site; everything else (the live
  // USGS and NOAA services, for example) goes straight to the internet.
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(SITE_PATH)) return;
  const path = url.pathname.slice(SITE_PATH.length); // such as "data/lakes.geojson"
  // Drawdown is its own module with about 170 MB of data. It is
  // never saved for offline use: its scripts and data always come from the
  // internet, untouched by this script (no respondWith, so the browser
  // fetches them itself). Only opening one of its pages is answered here,
  // and only so that, with no connection, the visitor gets a notice.
  if (inDrawdown(path)) {
    if (request.mode === "navigate") event.respondWith(drawdownPage(event));
    return;
  }

  // An open window asking whether the data are newer (see 2 above).
  if (path === "data/manifest.json" && url.search === "?check") return;

  if (path === MAP_FILE) {
    event.respondWith(mapPiece(event));
  } else if (path.startsWith("data/")) {
    event.respondWith(internetFirst(event, DATA_CACHE));
  } else if (path.startsWith("vendor/pyodide/")) {
    event.respondWith(savedFirst(event, PYTHON_CACHE));
  } else if (request.mode === "navigate") {
    event.respondWith(page(event));
  } else if (!request.headers.has("range")) {
    event.respondWith(UNPUBLISHED ? internetFirst(event, APP_CACHE) : appFile(event));
  }
});

/* A copy of a saved answer, marked as coming from the saved copy because
   the internet could not be reached. */
function markedOffline(response, status = response.status) {
  const headers = new Headers(response.headers);
  headers.set(OFFLINE_HEADER, "1");
  return new Response(response.body, { status, statusText: status === 206 ? "Partial Content" : response.statusText, headers });
}

/* Data: the internet first; the saved copy only if the internet cannot be
   reached. A complete answer (200) replaces the saved copy. */
async function internetFirst(event, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    // The page has waited long enough for the internet (askFor in js/shell.js).
    if (event.request.headers.has("X-Hub-Saved-Copy") && await cache.match(event.request.url, { ignoreSearch: true })) throw new Error("no answer");
    const response = await fetch(event.request);
    if (response.status === 200) event.waitUntil(cache.put(event.request.url, response.clone()));
    return response;
  } catch (error) {
    const saved = await cache.match(event.request.url, { ignoreSearch: true });
    if (saved) return markedOffline(saved);
    throw error;
  }
}

/* App files and Python: the saved copy first; otherwise the internet, and
   the answer is saved for next time. "no-cache": never the browser's own
   short-term copy unasked, which can be the version before this one. */
async function savedFirst(event, cacheName) {
  const cache = await caches.open(cacheName);
  const saved = await cache.match(event.request.url);
  if (saved) return saved;
  const response = await fetch(event.request, { cache: "no-cache" });
  if (response.status === 200) event.waitUntil(cache.put(event.request.url, response.clone()));
  return response;
}

/* An app file: the saved copy, except a script that a Drawdown page or Worker
   asks for. Drawdown's own files always come from the internet, and in the
   seconds before a new version takes over, the saved script can lack what they
   need. That answer is not saved, so the saved copy stays all one version. */
async function appFile(event) {
  const asker = event.request.destination === "script" && event.clientId ? await self.clients.get(event.clientId) : null;
  if (asker && inDrawdown(new URL(asker.url).pathname.slice(SITE_PATH.length))) {
    const newest = await fetch(event.request).catch(() => null);
    if (newest && newest.ok) return newest;
  }
  return savedFirst(event, APP_CACHE);
}

/* Opening a page (index.html or report.html): the saved page, which works
   offline. If a page was never saved (or the copy is unpublished), the
   internet; if that fails too, the saved page or else the main page. */
async function page(event) {
  const cache = await caches.open(APP_CACHE);
  const saved = await cache.match(event.request.url, { ignoreSearch: true });
  if (saved && !UNPUBLISHED) return saved;
  try {
    return await fetch(event.request);
  } catch (error) {
    const main = saved || await cache.match(new URL("index.html", self.location).href);
    if (main) return main;
    throw error;
  }
}

// ---- Drawdown: only a notice when offline -------------------------------------

/* True for an address in Drawdown's folder: "drawdown", "drawdown/" and
   everything under it. */
function inDrawdown(path) {
  return path === DRAWDOWN_FOLDER || path.startsWith(`${DRAWDOWN_FOLDER}/`);
}

/* Opening a drawdown page: the internet, exactly as the browser would ask
   it. Only if the internet cannot be reached, the offline notice. Nothing
   is saved, so the next visit online gets the newest page. */
async function drawdownPage(event) {
  try {
    return await fetch(event.request);
  } catch (error) {
    return drawdownNotice();
  }
}

/* The short page shown when a drawdown page is opened with no connection:
   what is missing and why, the draft sentence, and a link back to the
   hub's main page (saved, so it opens offline). Made here each time and
   never saved. Status 503 ("Service Unavailable"): the page exists, but
   cannot be reached now. Its own security policy lets it use only its
   inline style and the hub's saved font. */
function drawdownNotice() {
  const hub = escapeHtml(`${SITE_PATH}index.html`);
  const font = escapeHtml(`${SITE_PATH}fonts/archivo-latin.woff2`);
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Drawdown (draft) | Missouri Water Data Hub</title>
<style>
@font-face { font-family: "Archivo"; src: url("${font}") format("woff2"); font-weight: 100 900; }
body { margin: 0; background: #EEF1F4; color: #1A2B42; font: 16px/1.5 "Archivo", system-ui, sans-serif; }
main { max-width: 36rem; margin: 48px auto; padding: 24px 32px 32px; background: #FFFFFF; border-top: 4px solid #F2A900; }
.kicker { margin: 0; color: #4A5869; font-size: 13px; letter-spacing: 0.04em; text-transform: uppercase; }
h1 { margin: 8px 0 16px; color: #1E3A62; font-size: 28px; line-height: 1.2; }
.lead { font-size: 18px; font-weight: 600; }
.draft { padding: 12px 16px; background: #F5E4DC; color: #7A1D14; font-weight: 600; }
a { color: #005A92; }
a:focus-visible { outline: 3px solid #005A92; outline-offset: 2px; }
</style>
</head>
<body>
<main>
<p class="kicker">Missouri Water Data Hub</p>
<h1>Drawdown (draft)</h1>
<p class="lead">${DRAWDOWN_OFFLINE}</p>
<p>The hub keeps an offline copy of every tab except this one: the drawdown tool and its data are not saved on this computer. Drawdown and the drawdown section of the Site survey work only with an internet connection.</p>
<p class="draft">${DRAWDOWN_DRAFT}</p>
<p><a href="${hub}">Back to the Water Data Hub</a></p>
</main>
</body>
</html>
`;
  return new Response(html, {
    status: 503,
    statusText: "Service Unavailable",
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'",
    },
  });
}

/* Text made safe to place inside HTML. */
function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// ---- 4. The background map, piece by piece -------------------------------------------------
// Each piece is saved under the map's address plus the piece's byte range,
// for example ".../missouri.pmtiles?piece=0-16383". The browser cannot save
// a "partial" (206) answer as it is, so the piece is saved as a complete
// answer and turned back into a partial one when it is used.
// When the map file is replaced (it is rebuilt each month), pieces of the
// old and new files must not be mixed, so all saved pieces are deleted the
// first time a piece of a new file arrives.

let mapSaving = Promise.resolve(); // saves run one after another
let mapSavesSinceTrim = 0;

async function mapPiece(event) {
  const range = event.request.headers.get("range");
  // The whole file is never saved (about 180 MB): pass the request on.
  if (!range) return fetch(event.request);
  const key = new URL(`${MAP_FILE}?piece=${encodeURIComponent(range.replace(/^bytes=/, ""))}`, self.location).href;
  try {
    const response = await fetch(event.request);
    if (response.status === 206) {
      const copy = response.clone();
      mapSaving = mapSaving.then(() => saveMapPiece(key, copy)).catch(() => {});
      event.waitUntil(mapSaving);
    }
    return response;
  } catch (error) {
    const cache = await caches.open(MAP_CACHE);
    const saved = await cache.match(key);
    if (!saved) throw error; // never viewed: this part of the map stays plain
    // The saved piece, as the partial answer (206) the map expects. It
    // carries no version mark (ETag), so the map never compares versions.
    return markedOffline(saved, 206);
  }
}

/* Save one piece of the map. */
async function saveMapPiece(key, response) {
  const cache = await caches.open(MAP_CACHE);
  // Which version of the map file this piece came from: its ETag, or else
  // its date, or else its total size (the number after "/" in Content-Range).
  const version = response.headers.get("ETag") || response.headers.get("Last-Modified")
    || (response.headers.get("Content-Range") || "").split("/")[1] || "unknown";
  const versionKey = new URL(`${MAP_FILE}?version`, self.location).href;
  const savedVersion = await cache.match(versionKey);
  if (!savedVersion || (await savedVersion.text()) !== version) {
    // A new map file: forget the pieces of the old one.
    for (const old of await cache.keys()) await cache.delete(old);
    await cache.put(versionKey, new Response(version));
  }
  const body = await response.arrayBuffer();
  await cache.put(key, new Response(body, {
    status: 200,
    headers: {
      "Content-Type": response.headers.get("Content-Type") || "application/octet-stream",
      "Content-Range": response.headers.get("Content-Range") || "",
      "Content-Length": String(body.byteLength),
    },
  }));
  // Every 25 saves, remove the oldest pieces beyond MAP_PIECES_KEPT.
  mapSavesSinceTrim += 1;
  if (mapSavesSinceTrim >= 25) {
    mapSavesSinceTrim = 0;
    const keys = (await cache.keys()).filter((request) => request.url !== versionKey);
    for (const old of keys.slice(0, Math.max(0, keys.length - MAP_PIECES_KEPT))) await cache.delete(old);
  }
}
