/*
  The app shell: the binding (masthead and plate index), the page address,
  and the shared Hub object.

  The hub is set as a state water atlas (DESIGN.md, ARCHITECTURE.md
  section 4). Its plate index (index.html) lists them all, and Drawdown.
  Overview to Site survey, and About, are views of this page; Drawdown is its
  own page (drawdown/index.html), so its entry is an ordinary link and
  never a view here. The part of the address after "#" says which plate is
  open and with which settings, for example "#/lakes?id=HAST". Because the
  plate is in the address, every plate can be bookmarked or shared, and
  the browser's Back and Forward buttons move between plates.

  What the shell does:
    - reads the list of views from the plate index's links whose address
      starts with "#/" (nav[aria-label="Hub sections"] in index.html), so
      the plates are written down in one place only;
    - creates one <section> for a plate the first time it is opened, and
      asks that plate's code (its "view") to build its contents there;
    - hides the other plates' sections (they keep their contents, so a map
      or a finished survey is still there when the visitor comes back);
    - marks the open plate in the index (aria-current="page") and on
      <main> (data-open-tab), changes the browser tab's title, and moves
      keyboard focus to the new plate's heading;
    - shows a plain message in a plate whose code is missing or fails,
      while the rest of the site keeps working;
    - shows when the daily data were last refreshed (from data/manifest.json), in
      a masthead line that keeps one size so the page does not shift. With
      no connection (the installed app, or the offline download package),
      the line says "Offline: data as of <date>" instead;
    - looks for newer data while the window stays open, and shows them
      without losing what the visitor set (see "Newer data" below);
    - writes the sitewide draft sentence (HubDraft.SITE, from js/draft.js)
      into the colophon.

  Each view file adds itself to Hub.views, for example
      Hub.views.lakes = { id, label, mount(container, params), update(params), shown() }.
*/
"use strict";

(function () {
  const DEFAULT_VIEW = "overview";
  const SITE_NAME = "Missouri Water Data Hub";
  const PILOT_LABEL = "MoDNR Water Resources Center public-data pilot";

  // ---- The views, read from the plate index in index.html ---------------------------
  // Only the links whose address starts with "#/" are views of this page;
  // Drawdown's link (drawdown/index.html) opens its own page. A link's label
  // is its plate's name (".at-index__name").
  const tabLinks = [...document.querySelectorAll('nav[aria-label="Hub sections"] a[href^="#/"]')];
  const tabs = new Map(tabLinks.map((link) => {
    const name = link.querySelector(".at-index__name");
    return [link.getAttribute("href").slice(2), {
      id: link.getAttribute("href").slice(2),
      label: (name ? name.textContent : link.textContent).trim(),
      link,
    }];
  }));
  const main = document.getElementById("main");

  // ---- Data files: each one downloaded once, until a newer one is published ---------
  const fileCache = new Map();
  // Data files answered from a copy saved on this computer instead of the
  // internet. Such an answer carries the header "X-Hub-Offline-Copy": the
  // service worker (sw.js) adds it when there is no connection, and the
  // offline download package's small server (offline/) adds it always.
  const offlineCopies = new Set();

  // A connection can be there and answer nothing (weak wifi, a sign-in page). When the page's first question, for the
  // manifest, has no answer after this long, the page goes on with the copies saved on this computer, if it has any.
  const NO_ANSWER_MS = 8000;
  const hasSavedCopies = () => "serviceWorker" in navigator && Boolean(navigator.serviceWorker.controller);
  let useSavedCopies = null;
  let noAnswer = null;            // resolves (to nothing) when the connection is found not to answer
  const expectAnswers = () => { noAnswer = new Promise((resolve) => { useSavedCopies = resolve; }); };
  expectAnswers();

  /* Ask for a file in data/. On a connection that does not answer: the saved copy, which the service worker gives at once
     when a request carries this header. */
  async function askFor(name, cache) {
    const asked = fetch(`data/${name}`, { cache });
    const response = await Promise.race([asked, noAnswer]);
    if (response) return response;
    asked.catch(() => {});
    return fetch(`data/${name}`, { cache, headers: { "X-Hub-Saved-Copy": "1" } });
  }

  // The files each tab asked for: tab id -> Set of names. Newer data redraw only the tabs that use them.
  const usedBy = new Map();

  /* Download one file from data/, as JSON. "no-cache": the browser asks the
     server whether its own short-term copy (GitHub Pages allows 10 minutes)
     is still the newest, so a file is never older than the manifest. */
  async function download(name, cache = "no-cache") {
    const response = await askFor(name, cache);
    if (!response.ok) throw Object.assign(new Error(`data/${name}: HTTP ${response.status}`), { status: response.status });
    const body = await response.json();
    if (response.headers.get("X-Hub-Offline-Copy")) offlineCopies.add(name);
    else offlineCopies.delete(name);
    return body;
  }

  /* Keep a file's answer. A failed download is forgotten, so the next ask tries again. */
  function keep(name, request) {
    fileCache.set(name, request);
    request.catch(() => { if (fileCache.get(name) === request) fileCache.delete(name); });
    return request;
  }

  /* A file from this site's data/ folder, as JSON. The answer is kept, so
     asking again (from any tab) does not download the file again. */
  function file(name) {
    if (!usedBy.has(currentId)) usedBy.set(currentId, new Set());
    usedBy.get(currentId).add(name);
    return fileCache.get(name) || keep(name, name === "manifest.json" ? firstManifest() : download(name));
  }

  // ---- Screen reader messages ------------------------------------------------------
  const announcer = document.getElementById("hub-announcer");
  let quiet = false; // true while a tab is put back as it was: those steps are not the visitor's

  /* Say something to screen reader users without moving their focus. The
     region is emptied first, so the same message twice is still read. */
  function announce(text) {
    if (!announcer || quiet) return;
    announcer.textContent = "";
    window.setTimeout(() => { announcer.textContent = String(text || ""); }, 60);
  }

  // ---- Reading and writing the address ------------------------------------------------

  /* Turn the address after "#" into { id, params }. Returns null for an
     in-page link such as "#main", which is not a tab address. */
  function readAddress() {
    const hash = window.location.hash;
    if (hash && hash !== "#" && !hash.startsWith("#/")) return null;
    const [path, query = ""] = hash.slice(2).split("?");
    let id = "";
    try { id = decodeURIComponent(path).replace(/\/+$/, "").toLowerCase(); } catch (error) { id = ""; }
    const params = {};
    for (const [key, value] of new URLSearchParams(query)) params[key] = value;
    return { id, params, known: tabs.has(id) };
  }

  /* The address for a tab and its settings, such as "#/lakes?id=HAST". */
  function addressFor(id, params) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params || {})) {
      if (value !== null && value !== undefined && value !== "") query.set(key, value);
    }
    const text = query.toString();
    return `#/${id}${text ? `?${text}` : ""}`;
  }

  /* Open a tab, for example Hub.go("lakes", { id: "HAST" }). This adds a
     step to the browser's history, so Back returns to where the visitor was. */
  function go(route, params) {
    const id = String(route || "").replace(/^#?\/?/, "").toLowerCase();
    const address = addressFor(id, params);
    if (window.location.hash === address) show();
    else window.location.hash = address;
  }

  // ---- Showing a tab ------------------------------------------------------------------
  const entries = new Map(); // tab id -> { section, mounted: promise, failed }
  let currentId = null;
  let showCount = 0;
  let readyMarked = false;

  /* The first heading inside a tab's section. */
  function headingOf(section) {
    return section.querySelector("h1, h2, h3, h4, h5, h6");
  }

  /* Label the section with its heading, so screen readers name the region. */
  function labelSection(entry) {
    const heading = headingOf(entry.section);
    if (heading) {
      if (!heading.id) heading.id = `view-${entry.id}-title`;
      entry.section.setAttribute("aria-labelledby", heading.id);
      entry.section.removeAttribute("aria-label");
    } else {
      entry.section.setAttribute("aria-label", tabs.get(entry.id).label);
    }
  }

  // How far down the page was at each step of this window's history, so Back and Forward return there. The browser does so
  // too, but at a moment of its own, often before show() has the tab on screen. A step is known by the browser's key for
  // it, or by null in an older browser without such keys: there every tab opens at its top, as a new step does.
  const places = new Map();
  let stepShown = null;
  let stepIsNew = true; // not a step Back or Forward has returned to
  const stepNow = () => (window.navigation && window.navigation.currentEntry ? window.navigation.currentEntry.key : null);
  window.addEventListener("scroll", () => {
    if (stepShown !== null && stepShown === stepNow()) places.set(stepShown, window.scrollY);
  }, { passive: true });

  /* Move keyboard focus to the tab's heading (or the section, if the tab
     has not drawn its heading yet) and bring the page to its top, or to where
     it was when Back or Forward leads to a step seen before. The column beside
     the map scrolls by itself, so a link brings that to its top too. */
  function focusView(entry) {
    const target = headingOf(entry.section) || entry.section;
    if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
    window.scrollTo(0, places.get(stepShown) || 0);
    if (stepIsNew) for (const column of entry.section.querySelectorAll(".hub-side")) column.scrollTop = 0;
    target.focus({ preventScroll: true });
  }

  /* The plain message shown when a tab's code is missing or fails. */
  function showFailure(entry, error) {
    if (error) console.error(`The ${entry.id} tab could not load:`, error);
    entry.failed = true;
    // If focus was inside the tab, keep it there (on the new heading).
    const hadFocus = entry.section.contains(document.activeElement);
    entry.section.innerHTML = `
      <h2 tabindex="-1">${escapeText(tabs.get(entry.id).label)}</h2>
      <p class="load-error">This section could not load. Try reloading the page. The other tabs still work.</p>`;
    labelSection(entry);
    if (hadFocus && !entry.section.hidden) headingOf(entry.section).focus({ preventScroll: true });
  }

  /* Make text safe to put inside HTML (the five characters HTML treats specially become entities). */
  function escapeText(text) {
    return String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  /* Call one of a view's functions, catching any error so it cannot stop the shell. */
  function callView(entry, name, ...args) {
    const view = window.Hub.views[entry.id];
    if (entry.failed || !view || typeof view[name] !== "function") return undefined;
    try {
      const result = view[name](...args);
      if (result && typeof result.then === "function") {
        return result.catch((error) => console.error(`The ${entry.id} tab's ${name}() failed:`, error));
      }
      return result;
    } catch (error) {
      console.error(`The ${entry.id} tab's ${name}() failed:`, error);
      return undefined;
    }
  }

  /* Build a tab the first time it is opened. Returns a promise that settles
     when the tab has finished building (or has failed). */
  function mountView(entry, params) {
    const view = window.Hub.views[entry.id];
    if (!view || typeof view.mount !== "function") {
      showFailure(entry, new Error(`no view registered as Hub.views.${entry.id}`));
      return Promise.resolve();
    }
    try {
      const result = view.mount(entry.section, params);
      labelSection(entry);
      // Figures a view writes as markup (the Site survey's map) get their numbers here.
      window.HubAtlas.renumber(entry.section);
      return Promise.resolve(result)
        .catch((error) => showFailure(entry, error))
        .then(() => labelSection(entry));
    } catch (error) {
      showFailure(entry, error);
      return Promise.resolve();
    }
  }

  /* Show the tab named in the address. Runs on page load and whenever the
     address changes (a tab link, Hub.go, or the Back and Forward buttons). */
  function show() {
    const address = readAddress();
    // An in-page link (such as "#main") or a bare "#": stay on the open tab.
    if (currentId && (!address || window.location.hash === "#")) return;
    const known = Boolean(address && address.known);
    const id = known ? address.id : DEFAULT_VIEW;
    const params = known ? address.params : {};
    // An empty or unknown address opens the Overview, and the address says so.
    if (!known) window.history.replaceState(window.history.state, "", `#/${id}`);

    const firstLoad = currentId === null;
    const tabChanged = currentId !== id;
    currentId = id;
    stepShown = stepNow();
    stepIsNew = !places.has(stepShown);
    if (stepIsNew && stepShown !== null) places.set(stepShown, 0);
    const thisShow = ++showCount;
    stopRedraw(); // an unfinished redraw of the tab being left starts over when it is shown again

    // Plate index and browser title. <main> also names the open plate
    // (data-open-tab), so the page's styles can give a plate its own
    // layout (for example css/overview.css).
    main.dataset.openTab = id;
    for (const tab of tabs.values()) {
      if (tab.id === id) tab.link.setAttribute("aria-current", "page");
      else tab.link.removeAttribute("aria-current");
    }
    const open = tabs.get(id);
    document.title = `${open.label}: ${SITE_NAME} (${PILOT_LABEL})`;

    // Hide every other tab's section.
    for (const [otherId, other] of entries) other.section.hidden = otherId !== id;

    let entry = entries.get(id);
    let settled;
    if (!entry) {
      // First visit: make the section, show it (so maps get their real
      // size while they are built), then ask the view to build it.
      const section = document.createElement("section");
      section.id = `view-${id}`;
      section.className = `view view--${id}`;
      section.dataset.view = id;
      main.appendChild(section);
      entry = { id, section, failed: false };
      entries.set(id, entry);
      entry.mounted = mountView(entry, params);
      settled = entry.mounted;
    } else {
      entry.section.hidden = false;
      // Later visits, or new settings in the address for the open tab.
      settled = Promise.resolve(entry.mounted).then(() => callView(entry, "update", params));
    }

    if (tabChanged && !firstLoad) focusView(entry);

    settled.then(() => {
      if (thisShow !== showCount) return; // the visitor has already moved on
      // If focus was put on the section before the view drew its heading,
      // move it to the heading now.
      if (tabChanged && !firstLoad && document.activeElement === entry.section && headingOf(entry.section)) {
        focusView(entry);
      }
      if (tabChanged) callView(entry, "shown");
      markReady();
      const back = entry.visited ? null : putBackCarried(entry, params);
      entry.visited = true;
      Promise.resolve(back).then(followNews);
    });
  }

  /* Adds <span id="app-ready"> once the first tab has been drawn. The
     automated accessibility checks wait for it before testing the page. */
  function markReady() {
    if (readyMarked) return;
    readyMarked = true;
    const marker = document.createElement("span");
    marker.id = "app-ready";
    marker.hidden = true;
    document.body.appendChild(marker);
  }

  // ---- In-page links such as "Skip to main content" ------------------------------------
  // A link like href="#main" would replace the tab address. Instead, move
  // focus to the element it points to and leave the address alone.
  document.addEventListener("click", (event) => {
    const link = event.target.closest && event.target.closest('a[href^="#"]');
    if (!link || event.defaultPrevented || event.button !== 0) return;
    const href = link.getAttribute("href");
    if (href.startsWith("#/") || href === "#") return;
    let target = null;
    try { target = document.getElementById(decodeURIComponent(href.slice(1))); } catch (error) { target = null; }
    if (!target) return;
    event.preventDefault();
    target.scrollIntoView({ block: "start" });
    // A folded part (<details>) has no name of its own, and would be read out whole. Its title line has the name.
    if (target.matches("details")) target = target.querySelector("summary") || target;
    if (!target.matches("a[href], button, input, select, textarea, summary, [tabindex]")) target.setAttribute("tabindex", "-1");
    target.focus({ preventScroll: true });
  });

  // ---- Data refresh time in the header -------------------------------------------------

  /* "Dec 21, 5:56 PM Central": short, so the line stays one size and never
     moves the header. The year is added only when it is not this year. */
  function refreshText(utc) {
    const when = new Date(utc || "");
    if (Number.isNaN(when.getTime())) return null;
    const zone = "America/Chicago";
    const yearOf = (date) => date.toLocaleString("en-US", { year: "numeric", timeZone: zone });
    const day = when.toLocaleString("en-US", {
      month: "short", day: "numeric", timeZone: zone,
      ...(yearOf(when) === yearOf(new Date()) ? {} : { year: "numeric" }),
    });
    const time = when.toLocaleString("en-US", { hour: "numeric", minute: "2-digit", timeZone: zone });
    return `${day}, ${time} Central`;
  }

  /* The header line: "Daily data refreshed <date>" online, or "Offline: data
     as of <date>" when the data on screen came from a copy saved on this
     computer, or the computer has lost its connection. "Daily", because the
     readings of the streamgages come every few hours and can be newer. */
  let refreshedUtc = null;

  /* True when the hub is working from its offline copy (the data file came from the device, or the
     browser says it is offline). */
  function isOffline() {
    return offlineCopies.has("manifest.json") || navigator.onLine === false;
  }

  // The daily run comes every morning, so data older than this mean that one was missed.
  const OVERDUE_MS = 36 * 60 * 60 * 1000;
  /* True when the newest data on this site are old. Not asked of a saved copy: the site itself may have newer ones. */
  const isOverdue = () => !isOffline() && Boolean(known) && Date.now() - Date.parse(known.refreshed_utc) > OVERDUE_MS;

  /* Write "Daily data refreshed" and its time in the masthead, with ", update overdue" when the daily run has been missed
     ("Offline: data as of" when working from the offline copy). */
  function drawRefreshLine() {
    const line = document.getElementById("data-status");
    const text = refreshText(refreshedUtc);
    if (!line || !text) return;
    // A <time> element, so the exact moment is in the page for any tool that reads it.
    const time = document.createElement("time");
    time.dateTime = new Date(refreshedUtc).toISOString();
    time.textContent = text;
    line.replaceChildren(isOffline() ? "Offline: data as of " : "Daily data refreshed ", time, isOverdue() ? ", update overdue" : "");
  }

  /* Say when the data on screen were refreshed: in the masthead and, on the Site survey, in its own head. */
  function showTime(entry, utc) {
    if (!refreshText(utc)) return;
    if (refreshedUtc !== utc) {
      refreshedUtc = utc;
      drawRefreshLine();
    }
    if (entry.id !== "survey" || !window.Hub.ui) return;
    const day = new Date(utc).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
    const said = entry.section.querySelector("#survey-subtitle time");
    if (!said || said.dateTime !== day) window.Hub.ui.fillHeadDate(entry.section, "survey", day);
  }

  /* Read the time of the last data refresh and show it in the masthead. */
  function showRefreshDate() {
    const line = document.getElementById("data-status");
    if (!line) return;
    (fileCache.get("manifest.json") || keep("manifest.json", firstManifest())).then((manifest) => {
      known = manifest;
      refreshedUtc = manifest && manifest.refreshed_utc;
      if (!refreshText(refreshedUtc)) throw new Error("manifest.json has no refresh time");
      drawRefreshLine();
    }).catch(() => {
      known = known || {}; // the next look for newer data starts from nothing
      line.textContent = "Data refresh time not available";
    }).then(() => {
      // A survey kept from before may be older than this. Looked at after the survey tab has written its own date.
      setTimeout(followNews, 0);
    });

    // The connection drops or returns while the page is open: update the
    // line, and tell screen reader users.
    window.addEventListener("offline", () => {
      drawRefreshLine();
      const text = refreshText(refreshedUtc);
      announce(`You are offline. The hub shows the data it has${text ? `, as of ${text}` : ""}.`);
    });
    window.addEventListener("online", () => {
      drawRefreshLine();
      announce("You are back online.");
    });
  }

  // ---- Newer data while the window stays open ----------------------------------------------
  /*
    The window gets the focus, comes back into view, goes back online, or
    has been in view for 30 minutes: ask for data/manifest.json (about
    14 KB). If a source in it is newer than the one on the page:
      1. download the newer versions of the files in use, and of the copies
         the service worker keeps for offline use. If one fails, nothing
         changes and the next look tries again;
      2. mark the tabs that use them. A tab is drawn again when it is next
         shown, the open one at once (followNews):
           - quietly, when the visitor is not in the middle of something;
           - after "Newer data is available. Show it" is pressed, when the
             visitor is typing on the tab, or the hub's own code has changed
             as well (then the page reloads, and carry() keeps the choices);
      3. change the masthead's time when the tab on screen has the new data.
    "Drawn again" (redraw) is the tab's own code run afresh in a new section,
    under a still picture of the old one, with the visitor's choices put back
    (js/fresh.js). If that fails, the old section stays. A tab's code must not
    hold on to its section once it is gone, or every redraw would add a whole
    tab to the memory in use: see Hub.life below.
    The Site survey is never drawn again: its form and report stay. Each
    survey starts with the newest files (useNewestFiles in js/data.js), and a
    report keeps the times of the files it was made with. While those are
    older than the newest, the survey tab shows the report's own time and the
    button "Newer data is available. Run this survey again: Vernon County"
    (followInSurvey).
    When only the hub's own code is newer (the service worker, sw.js, took over
    with new files while the page was open), the button offers that version.
    The Site survey's analysis does not wait for it: its files must match the
    page, so the page opens again before the analysis starts (openNewer).
  */
  const LOOK_EVERY_MS = 30 * 60 * 1000;
  const LOOK_GAP_MS = 5000;      // at most one look in this time, however often the focus moves
  const STILL_MS = 1200;         // no key, press or scroll for this long: safe to draw the tab again
  const DRAW_LIMIT_MS = 20000;
  const SHOW_IT = "Newer data is available. Show it";
  const OPEN_IT = "A newer version of the hub is available. Open it";
  const RUN_IT = (report) => `Newer data is available. Run this survey again: ${surveyTitle(report)}`; // the form may hold another site by now
  const RUN_LATER = "Newer data is available. You can run this survey again when it finishes.";
  let known = null;              // the manifest of the data the hub now has
  let looking = false;
  let lastLook = -Infinity;
  let lastCodeLook = 0;          // the browser itself looks for newer code when the page opens
  let lookTimer = 0;
  let followTimer = 0;
  let codeChanged = false;       // the hub's own files changed since this page was opened
  let pressed = false;           // the visitor pressed the button
  let leaving = false;           // the page is about to open again with the hub's new files
  let redrawing = null;          // the redraw under way: { undo() }
  const stale = new Map();       // tab id -> changed(name), for tabs still showing older data
  const maps = new Set();        // every Leaflet map made with Hub.makeMap
  const mapsIn = (section) => [...maps].filter((map) => section.contains(map.getContainer()));
  const lives = new WeakMap();   // a tab's section -> the AbortController for what ends with it

  /* A signal that ends when the tab that holds this element is drawn again
     and its old section goes away. A tab gives it to every listener it adds
     to something that outlives the tab (the window, a media query):
       narrow.addEventListener("change", place, { signal: Hub.life(container) }); */
  function life(element) {
    const section = element.closest("#main > section") || element;
    if (!lives.has(section)) lives.set(section, new AbortController());
    return lives.get(section).signal;
  }

  /* data/manifest.json straight from the server. "?check" makes the service
     worker leave the request alone: the copy it keeps for offline use must
     not get a newer date than the data files kept beside it. Null when the
     answer is the offline download package's, which never changes. signal:
     ends the question. */
  async function askManifest(signal) {
    const response = await fetch("data/manifest.json?check", { cache: "no-store", signal });
    if (!response.ok) throw new Error(`data/manifest.json: HTTP ${response.status}`);
    return response.headers.get("X-Hub-Offline-Copy") ? null : response.json();
  }

  /* The manifest when the page opens: the server's, or else the saved copy. */
  async function firstManifest() {
    const limit = new AbortController();
    const timer = hasSavedCopies() ? setTimeout(() => { limit.abort(); useSavedCopies(); }, NO_ANSWER_MS) : 0;
    const now = await askManifest(limit.signal).catch(() => null);
    clearTimeout(timer);
    if (limit.signal.aborted) setTimeout(lookSoon, 60000); // the connection may only have been slow
    if (!now) return download("manifest.json", "no-store");
    // The saved copies are brought up to date a little later, out of the way of the first tab.
    setTimeout(() => updateSavedCopies(now).catch(() => {}), 3000);
    return now;
  }

  /* Bring the copies kept for offline use up to date with the manifest "now":
     the changed files first, and the manifest, which dates them all, last.
     (Chart histories and grid squares are kept as they are used.) */
  async function updateSavedCopies(now) {
    if (!("serviceWorker" in navigator) || !navigator.serviceWorker.controller || !window.caches) return;
    const folder = new URL("data/", document.baseURI).href;
    const copy = await caches.match(`${folder}manifest.json`);
    const changed = window.HubFresh.whatChanged(copy ? await copy.json() : null, now);
    if (!changed) return;
    const kept = (await (await caches.open("wdh-data")).keys()).map((request) => request.url)
      .filter((url) => url.startsWith(folder)).map((url) => url.slice(folder.length));
    // A file already downloaded on this page went through the service worker, which kept it.
    await Promise.all(kept.filter((name) => name !== "manifest.json" && !name.includes("/") && !fileCache.has(name) && changed(name)).map((name) => download(name)));
    await download("manifest.json", "no-store");
  }

  /* Look now, or as soon as LOOK_GAP_MS has passed since the last look. */
  function lookSoon() {
    clearTimeout(lookTimer);
    if (document.visibilityState !== "visible") return;
    lookTimer = setTimeout(look, Math.max(0, lastLook + LOOK_GAP_MS - performance.now()));
  }

  /* Ask for the manifest and, when it has newer data, get them (steps 1 and 2 above). */
  async function look() {
    if (looking || !known) return;
    looking = true;
    lastLook = performance.now();
    try {
      const now = await askManifest();
      if (!now) return;
      expectAnswers();
      // The manifest on the page came from the saved copy; the connection is back.
      if (offlineCopies.delete("manifest.json")) drawRefreshLine();
      const changed = window.HubFresh.whatChanged(known, now);
      if (!changed) {
        drawRefreshLine(); // the data may have become overdue while the page was open
        lookForCode();
        return;
      }
      if (window.HubApp && await window.HubApp.codeChanged()) codeChanged = true;
      await getNewer(changed);
      known = now;
      keep("manifest.json", Promise.resolve(now));
      updateSavedCopies(now).catch(() => {});
      for (const id of entries.keys()) markStale(id, changed);
      pressed = false;
      followNews();
    } catch (error) {
      console.info(`Newer data could not be fetched; the next look tries again: ${error.message}`);
    } finally {
      looking = false;
    }
  }

  /* Newer code can come without newer data. Asked for at most every 30 minutes; "hub-replaced" tells when it is here. */
  function lookForCode() {
    if (!window.HubApp || performance.now() - lastCodeLook < LOOK_EVERY_MS) return;
    lastCodeLook = performance.now();
    window.HubApp.codeChanged().catch(() => {});
  }

  /* Download the newer versions of the files on this page, then change them
     all at once. Of the chart histories, only the chosen record's is fetched
     now; the others are asked for when they are used. */
  async function getNewer(changed) {
    const names = [...fileCache.keys()].filter((name) => name !== "manifest.json" && changed(name));
    const chosen = (readAddress() || { params: {} }).params.id;
    const wanted = names.filter((name) => !name.startsWith("history/") || (chosen && name.endsWith(`/${chosen}.json`)));
    const files = await Promise.all(wanted.map(async (name) => {
      try {
        const body = await download(name);
        if (offlineCopies.has(name)) throw new Error("the connection was lost");
        return [name, body];
      } catch (error) {
        if (error.status === 404) return null; // no longer published: the tab says so when it asks
        throw error;
      }
    }));
    for (const name of names) fileCache.delete(name);
    for (const answer of files) if (answer) keep(answer[0], Promise.resolve(answer[1]));
  }

  /* Mark a tab that shows a changed file. The manifest alone counts only for
     a tab that uses nothing else (About). The Site survey is never marked:
     its report says how old it is (olderReport). */
  function markStale(id, changed) {
    if (id === "survey") return;
    const before = stale.get(id);
    const either = before ? (name) => before(name) || changed(name) : changed;
    const names = [...(usedBy.get(id) || [])];
    const data = names.filter((name) => name !== "manifest.json");
    if (data.length ? data.some(changed) : names.length) stale.set(id, either);
  }

  // When the visitor last did something on the page, and whether a button or finger is down.
  let lastTouch = -Infinity;
  let held = false;
  for (const type of ["pointerdown", "pointerup", "pointercancel", "keydown", "wheel", "scroll", "input"]) {
    window.addEventListener(type, () => {
      lastTouch = performance.now();
      if (type === "pointerdown") held = true;
      if (type.startsWith("pointer") && type !== "pointerdown") held = false;
    }, { capture: true, passive: true });
  }

  /* True while the visitor types in a field of this section, or has one of its lists open. */
  function typingIn(section) {
    const el = document.activeElement;
    if (!el || !section.contains(el)) return false;
    if (el.matches("textarea, input:not([type=checkbox], [type=radio], [type=button], [type=range])")) return true;
    try { return el.matches("select:open"); } catch (error) { return false; } // an older browser cannot tell
  }

  /* Bring the tab on screen up to date, now or when it is safe. Asks itself again until it is done. */
  function followNews() {
    clearTimeout(followTimer);
    const entry = entries.get(currentId);
    if (!entry || !known || redrawing || leaving || quiet) return; // each of these asks again when it is done
    if (entry.id === "survey") { followInSurvey(entry); return; }
    if (!stale.has(currentId)) {
      showTime(entry, known && known.refreshed_utc);
      followCode();
      return;
    }
    followTimer = setTimeout(followNews, 500);
    // The button stays while the keyboard is on it, though the visitor has left the field.
    if (!pressed && (codeChanged || typingIn(entry.section) || window.HubFresh.noticeHasFocus())) offer(SHOW_IT, "show it");
    else if (codeChanged) reload();
    else {
      if (!pressed) window.HubFresh.notice(null);
      const still = !held && performance.now() - lastTouch > STILL_MS && !document.querySelector("dialog[open], [aria-modal='true']");
      if (pressed || still) redraw(entry);
    }
  }

  /* The data on screen are the newest: offer the hub's newer code when there is some, or else take the button away. */
  function followCode() {
    if (!codeChanged) {
      pressed = false;
      window.HubFresh.notice(null);
    } else if (pressed) reload();
    else offer(OPEN_IT, "open it");
  }

  /* Show the button, and say it once to screen reader users. */
  function offer(words, what) {
    if (window.HubFresh.notice(words, () => { pressed = true; followNews(); })) announce(`${words.split(". ")[0]}. A button to ${what} follows the page's tabs.`);
  }

  /* True when the hub now has newer data than this finished survey was made with. */
  function olderReport(report) {
    if (!report || !known) return false;
    if (report.made_with) return Boolean(window.HubFresh.whatChanged(report.made_with, known));
    // The times of its data are not known: go by when it was run.
    return String((report.package && report.package.saved) || "") < String(known.refreshed_utc || "");
  }

  /*
    The Site survey. What decides is the report on screen: is it older than
    the hub's data? So it makes no difference how it came to be there (run in
    this window, or kept from before the page was opened again), or why a new
    run gave no report. The report and its time stay until a newer one is
    finished. "Run this survey again" runs the report's own scenario; the
    form keeps what the visitor has typed in it since (runAgain in js/survey.js).
  */
  function followInSurvey(entry) {
    const survey = window.HubSurvey;
    const current = survey && survey.current();
    const report = current && !entry.section.querySelector("#report").hidden ? current.result : null;
    const running = Boolean(entry.section.querySelector("#run:disabled, #run[aria-disabled='true']"));
    const older = olderReport(report);
    if (running || older) followTimer = setTimeout(followNews, 500);
    if (running) {
      const from = window.siteFilesFrom(); // the files this run uses
      if (!from || !window.HubFresh.whatChanged(from, known)) window.HubFresh.notice(null);
      else if (window.HubFresh.notice(RUN_LATER)) announce(RUN_LATER);
    } else if (!older) {
      showTime(entry, known && known.refreshed_utc);
      followCode();
    } else {
      if (report.made_with) showTime(entry, report.made_with.refreshed_utc);
      if (!pressed) offer(RUN_IT(report), "run this survey again");
      else if (codeChanged) reload({ runSurvey: true });
      else {
        pressed = false;
        window.HubFresh.notice(null);
        survey.runAgain().catch((error) => console.error("The survey could not be run again:", error));
      }
    }
  }

  // ---- What a reload for the hub's newer files keeps -----------------------------------------
  const CARRY_KEY = "wdh-carried";
  let carried = readCarried();

  /* What the page before this one left, read once. Null when it left nothing. */
  function readCarried() {
    try {
      const text = window.sessionStorage.getItem(CARRY_KEY);
      window.sessionStorage.removeItem(CARRY_KEY);
      return JSON.parse(text);
    } catch (error) {
      return null; // this browser keeps nothing, or not in this form
    }
  }

  /* Keep what the visitor set on the open tab, and the survey's form (also
     from another tab: typed entries are work). runSurvey: the survey on
     screen is to be run again once the page is open. runForm: a survey was
     waiting for the analysis to start, so the form is run then. */
  function carry(runSurvey) {
    const { section } = entries.get(currentId);
    const runForm = currentId === "survey" && Boolean(section.querySelector("#run[aria-disabled='true']"));
    const form = entries.has("survey") && window.HubSurvey ? window.HubSurvey.formNow() : carried && carried.form;
    const memory = window.HubFresh.remember(section, mapsIn(section));
    try {
      window.sessionStorage.setItem(CARRY_KEY, JSON.stringify({ address: window.location.hash, scroll: [window.scrollX, window.scrollY], memory, form, runSurvey, runForm }));
    } catch (error) {
      console.warn("The choices on this page could not be kept for the reload:", error);
    }
  }

  /* On the first visit of a tab after such a reload: put back what carry() kept for it. */
  async function putBackCarried(entry, params) {
    const note = carried;
    if (!note) return;
    const { address, memory } = note;
    note.address = null; // only the first tab opened gets the rest
    quiet = true;
    try {
      // A run receipt puts its own scenario in the form once it is read, so what was typed goes in after it.
      const receipt = entry.id === "survey" && params.run ? window.HubSurveyPacket : null;
      if (receipt) await receipt.opened();
      // A link that brings its own site to the survey wins over what was typed before.
      if (entry.id === "survey" && note.form) {
        if (address === window.location.hash || !(params.lat || params.run)) window.HubSurvey.putForm(note.form);
        note.form = null;
      }
      if (address !== window.location.hash) return;
      await drawn(entry);
      if (entries.get(currentId) !== entry) return;
      window.HubFresh.restore(entry.section, mapsIn(entry.section), memory);
      window.scrollTo(...note.scroll);
      // A receipt keeps key results only, so its report did not come back with the page: the receipt's re-check makes it again.
      if (note.runSurvey && receipt) {
        await file("manifest.json").catch(() => null); // the new report notes the times of its data, so they must be known
        receipt.recheck({ keepForm: true });
      } else if (note.runSurvey) pressed = true; // followNews comes next, and runs it
      else if (note.runForm && !receipt) entry.section.querySelector("#run").click();
    } catch (error) {
      console.warn("The choices made before the page opened again could not all be put back:", error);
    } finally {
      quiet = false;
    }
  }

  /* Open the page again with the hub's new files, once the service worker has saved them all. */
  function reload({ runSurvey = false } = {}) {
    leaving = true;
    const words = runSurvey || stale.has(currentId) ? "Opening the newer data" : "Opening the newer version of the hub";
    window.HubFresh.notice(`${words}...`);
    announce(`${words}.`);
    Promise.resolve(window.HubApp && window.HubApp.codeReady()).catch(() => {}).then(() => {
      carry(runSurvey);
      window.location.reload();
    });
  }

  /* For js/engine.js, which is about to start the Site survey's analysis or could not. True when the site's files are newer
     than this page: it then opens again with them, and everything typed is still there. False when they are not, or when
     the service worker could not save them (then the page goes on with what it has). */
  async function openNewer() {
    const app = window.HubApp;
    if (!leaving) {
      if (!app || !(await app.codeChanged()) || !(await app.codeReady(60))) return false;
      if (!leaving) reload();
    }
    return true;
  }

  /* Run a tab's own file again, so its code starts with nothing left over from the first time. */
  function runAgain(id) {
    const address = `js/views/${id}.js`;
    if (!document.querySelector(`script[src="${address}"]`)) return Promise.reject(new Error(`${address} is not on this page`));
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = address;
      script.onload = resolve;
      script.onerror = () => reject(new Error(`${address} could not be loaded`));
      document.body.appendChild(script);
      script.addEventListener("load", () => script.remove());
      script.addEventListener("error", () => script.remove());
    });
  }

  /* Resolves when a tab has drawn its data (its aria-busy is off), or after DRAW_LIMIT_MS. */
  async function drawn(entry) {
    const end = performance.now() + DRAW_LIMIT_MS;
    await Promise.race([entry.mounted, new Promise((resolve) => { setTimeout(resolve, DRAW_LIMIT_MS); })]);
    while (entry.section.querySelector("[aria-busy='true']")) {
      if (performance.now() > end) throw new Error("the tab took too long to draw");
      await new Promise((resolve) => { setTimeout(resolve, 30); });
    }
    await new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); });
  }

  /* While a tab is drawn again neither section takes a click (both are inert), so what is under the pointer in the picture,
     the old section, is kept for the new one. Returns { on: the button or link clicked last, or null, stop() }. */
  function keepClicks(old) {
    const clicks = { on: null, stop() { main.removeEventListener("click", keep); } };
    function keep(event) {
      if (!event.isTrusted) return; // HubFresh.restore works the new section's controls with clicks of its own
      old.inert = false;
      const el = document.elementFromPoint(event.clientX, event.clientY);
      old.inert = true;
      clicks.on = el && old.contains(el) ? el.closest("button, a[href], summary") : null;
    }
    main.addEventListener("click", keep);
    return clicks;
  }

  /* Cancel a redraw that is not finished: the old section is put back as it was. */
  function stopRedraw() {
    if (redrawing) redrawing.undo();
    redrawing = null;
  }

  /* Draw a tab again with the newer data, keeping what the visitor set (see "Newer data" above). */
  async function redraw(entry) {
    const old = entry.section;
    const view = window.Hub.views[entry.id];
    const address = window.location.hash;
    const mine = redrawing = { undo() { window.Hub.views[entry.id] = view; } };
    try {
      await runAgain(entry.id);
      if (redrawing !== mine) { window.Hub.views[entry.id] = view; return; }

      // The old section stays in sight, as a picture over the new one. Its
      // ids are taken off, since the new section has the same ones, and so
      // are its figures' plate names, or the new figures would be numbered
      // on from the old ones (HubAtlas.renumber).
      const memory = window.HubFresh.remember(old, mapsIn(old));
      const names = [[old, "id", old.id],
        ...[...old.querySelectorAll("[id]")].map((el) => [el, "id", el.id]),
        ...[...old.querySelectorAll(".at-figure[data-plate]")].map((el) => [el, "data-plate", el.dataset.plate])];
      const putNamesBack = () => { for (const [el, name, value] of names) el.setAttribute(name, value); };
      const style = old.getAttribute("style");
      const section = old.cloneNode(false);
      const clicks = keepClicks(old);
      quiet = true;
      mine.undo = () => {
        quiet = false;
        clicks.stop();
        window.Hub.views[entry.id] = view;
        letGo(section);
        section.remove();
        putNamesBack();
        if (style === null) old.removeAttribute("style"); else old.setAttribute("style", style);
        old.inert = false;
        main.style.minHeight = main.style.position = main.style.overflowAnchor = "";
      };
      main.style.minHeight = `${main.offsetHeight}px`;
      main.style.position = "relative";
      main.style.overflowAnchor = "none"; // or the browser scrolls the page to follow the parts being changed
      // Measured now that <main> is positioned: the picture's place counts from it.
      const box = { left: old.offsetLeft, top: old.offsetTop, width: old.offsetWidth, height: old.offsetHeight };
      for (const [el, name] of names) el.removeAttribute(name);
      const paper = window.getComputedStyle(document.body).backgroundColor;
      Object.assign(old.style, { position: "absolute", left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`, margin: "0", zIndex: "1100", background: paper });
      old.style.overflow = "clip"; // not "hidden": that would end position: sticky in it, and a side column would slip out of place
      old.inert = section.inert = true;
      old.after(section);

      const next = { id: entry.id, section, failed: false };
      next.mounted = mountView(next, (readAddress() || { params: {} }).params);
      await drawn(next);
      if (redrawing !== mine) return;
      if (next.failed) throw new Error("the tab could not be drawn again");
      callView(next, "shown");
      const scroll = [window.scrollX, window.scrollY];
      window.HubFresh.restore(section, mapsIn(section), memory);
      window.scrollTo(...scroll); // a sort button takes the focus, which scrolls the page to it
      await new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); });
      if (redrawing !== mine) return;

      letGo(old);
      old.remove();
      clicks.stop();
      section.inert = false;
      main.style.minHeight = main.style.position = main.style.overflowAnchor = "";
      window.HubFresh.restorePlace(section, memory);
      window.scrollTo(...scroll);
      if (window.location.hash !== address) window.history.replaceState(window.history.state, "", address);
      entries.set(entry.id, next);
      stale.delete(entry.id);
      redrawing = null;
      pressed = false;
      quiet = false;
      followNews();
      const time = refreshText(refreshedUtc);
      announce(`Newer data is now shown.${time ? ` Daily data refreshed ${time}.` : ""}`);
      if (clicks.on) {
        putNamesBack(); // a part is found again by its id
        const same = window.HubFresh.findSame(clicks.on, old, section);
        if (same) same.click();
      }
    } catch (error) {
      if (redrawing !== mine) return;
      console.warn(`The ${entry.id} tab keeps its older data:`, error);
      stopRedraw();
      codeChanged = true; // the button then reloads the page, which always works
      pressed = false;
      followNews();
    }
  }

  /* Let go of a section that is going away: its listeners (life) and its maps. */
  function letGo(section) {
    if (lives.has(section)) lives.get(section).abort();
    for (const map of mapsIn(section)) {
      maps.delete(map);
      try { map.remove(); } catch (error) { console.info(`An old map could not be cleared: ${error.message}`); }
      // When the map's box goes, the old tab's code measures and fits the map once more. There is nothing left to fit.
      map.invalidateSize = map.setView = () => map;
    }
  }

  /* Start looking for newer data (see "Newer data" above for when). */
  function watchForNews() {
    window.addEventListener("focus", lookSoon);
    window.addEventListener("online", lookSoon);
    document.addEventListener("visibilitychange", lookSoon);
    window.setInterval(lookSoon, LOOK_EVERY_MS);
    window.addEventListener("hub-replaced", () => { codeChanged = true; followNews(); });
  }

  // ---- The shared Hub object -------------------------------------------------------------
  let uiOverride = null;
  window.Hub = {
    views: (window.Hub && window.Hub.views) || {},
    file: (name) => file(name),
    go,
    // A Leaflet map with the basemap, from site/js/mapview.js.
    makeMap(element, options) {
      const map = window.makeMap(element, options);
      maps.add(map);
      return map;
    },
    // Ends listeners that would outlive a tab's section (see life above).
    life,
    openNewer,
    // True when there is no internet and the hub works from what this browser saved. (The offline download package has every
    // file of its own; the browser's word, navigator.onLine, is also "on line" on a network that leads nowhere.)
    offline: () => navigator.onLine === false || (offlineCopies.has("manifest.json") && hasSavedCopies()),
    // When the hub's data were published, as HubFresh.whatChanged compares them, or null when that is not known.
    dataTimes: () => (known && known.refreshed_utc
      ? { refreshed_utc: known.refreshed_utc, datasets: (known.datasets || []).map(({ file: name, retrieved_utc: time }) => ({ file: name, retrieved_utc: time })) }
      : null),
    // Shared building blocks from site/js/components.js (null until it loads).
    get ui() { return uiOverride || window.HubUI || null; },
    set ui(value) { uiOverride = value; },
    announce,
  };

  // ---- The sitewide draft sentence in the colophon ------------------------------------------
  /* js/draft.js (loaded first) holds the sentence; it is written only
     there, so the colophon reads it instead of repeating it. */
  function showDraftNotice() {
    const line = document.getElementById("site-draft");
    const draft = window.HubDraft;
    if (line && draft && draft.SITE) line.textContent = draft.SITE;
  }

  /* The service worker opened this page in place of one from before version 1.2 ("?reopened", openOldPage in sw.js). It
     knew only the address that page was opened with; the tab that was open is in the browser's list of this window's steps. */
  function findTab() {
    if (window.location.search !== "?reopened") return;
    const steps = window.navigation ? window.navigation.entries() : []; // an older browser has no list: the first tab then
    const before = steps[steps.length && window.navigation.currentEntry.index - 1];
    window.history.replaceState(null, "", window.location.pathname + (before ? new URL(before.url).hash : window.location.hash));
  }

  // Start once every script on the page has run (so every view has added itself).
  function start() {
    findTab();
    showDraftNotice();
    showRefreshDate();
    window.addEventListener("hashchange", show);
    show();
    watchForNews();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
