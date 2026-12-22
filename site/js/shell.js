/*
  The app shell: the tab bar, the page address, and the shared Hub object.

  The page has eight tabs (see docs/FRONTEND.md). The part of the address
  after "#" says which tab is open and with which settings, for example
  "#/lakes?id=HAST". Because the tab is in the address, every tab can be
  bookmarked or shared, and the browser's Back and Forward buttons move
  between tabs.

  What the shell does:
    - reads the tab list from the links in the tab bar (index.html), so the
      tabs are written down in one place only;
    - creates one <section> for a tab the first time it is opened, and asks
      that tab's code (its "view") to build its contents there;
    - hides the other tabs' sections (they keep their contents, so a map or
      a finished survey is still there when the visitor comes back);
    - marks the open tab in the tab bar (aria-current="page") and on
      <main> (data-open-tab), changes the browser tab's title, and moves
      keyboard focus to the new tab's heading;
    - shows a plain message in a tab whose code is missing or fails, while
      the rest of the site keeps working;
    - shows when the data were last refreshed (from data/manifest.json), in
      a header line that keeps one size so the page does not shift. With no
      connection (the installed app, or the offline download package), the
      line says "Offline: data as of <date>" instead.

  Each view file adds itself to Hub.views, for example
      Hub.views.lakes = { id, label, mount(container, params), update(params), shown() }.
*/
"use strict";

(function () {
  const DEFAULT_VIEW = "overview";
  const SITE_NAME = "Missouri Water Data Hub";
  const PILOT_LABEL = "MoDNR Water Resources Center public-data pilot";

  // ---- The tab list, read from the tab bar in index.html -----------------------
  const tabLinks = [...document.querySelectorAll('nav[aria-label="Hub sections"] a[href^="#/"]')];
  const tabs = new Map(tabLinks.map((link) => [link.getAttribute("href").slice(2), {
    id: link.getAttribute("href").slice(2),
    label: link.textContent.trim(),
    link,
  }]));
  const main = document.getElementById("main");

  // ---- Data files: each one downloaded once per visit -----------------------------
  const fileCache = new Map();
  // Data files answered from a copy saved on this computer instead of the
  // internet. Such an answer carries the header "X-Hub-Offline-Copy": the
  // service worker (sw.js) adds it when there is no connection, and the
  // offline download package's small server (offline/) adds it always.
  const offlineCopies = new Set();

  /* A file from this site's data/ folder, as JSON. The answer is kept, so
     asking again (from any tab) does not download the file again. A failed
     download is forgotten, so the next ask tries again. */
  function file(name, fetchOptions) {
    if (!fileCache.has(name)) {
      const request = fetch(`data/${name}`, fetchOptions).then((response) => {
        if (!response.ok) throw new Error(`data/${name}: HTTP ${response.status}`);
        if (response.headers.get("X-Hub-Offline-Copy")) offlineCopies.add(name);
        return response.json();
      });
      request.catch(() => fileCache.delete(name));
      fileCache.set(name, request);
    }
    return fileCache.get(name);
  }

  // ---- Screen reader messages ------------------------------------------------------
  const announcer = document.getElementById("hub-announcer");

  /* Say something to screen reader users without moving their focus. The
     region is emptied first, so the same message twice is still read. */
  function announce(text) {
    if (!announcer) return;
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

  /* Move keyboard focus to the tab's heading (or the section, if the tab
     has not drawn its heading yet) and bring the top of the page into view. */
  function focusView(entry) {
    const target = headingOf(entry.section) || entry.section;
    if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
    window.scrollTo(0, 0);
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
    const thisShow = ++showCount;

    // Tab bar and browser title. <main> also names the open tab
    // (data-open-tab), so the page's styles can give a tab its own layout:
    // the Overview's map runs the full width of the window
    // (css/overview.css).
    main.dataset.openTab = id;
    for (const tab of tabs.values()) {
      if (tab.id === id) tab.link.setAttribute("aria-current", "page");
      else tab.link.removeAttribute("aria-current");
    }
    document.title = `${tabs.get(id).label}: ${SITE_NAME} (${PILOT_LABEL})`;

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
    if (!target.matches("a[href], button, input, select, textarea, [tabindex]")) target.setAttribute("tabindex", "-1");
    target.scrollIntoView({ block: "start" });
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

  /* The header line: "Data refreshed <date>" online, or "Offline: data as
     of <date>" when the data on screen came from a copy saved on this
     computer, or the computer has lost its connection. */
  let refreshedUtc = null;

  /* True when the hub is working from its offline copy (the data file came from the device, or the
     browser says it is offline). */
  function isOffline() {
    return offlineCopies.has("manifest.json") || navigator.onLine === false;
  }

  /* Write "Data refreshed" and its time in the masthead ("Offline: data as of" when working
     from the offline copy). */
  function drawRefreshLine() {
    const line = document.getElementById("data-status");
    const text = refreshText(refreshedUtc);
    if (!line || !text) return;
    // A <time> element, so the exact moment is in the page for any tool that reads it.
    const time = document.createElement("time");
    time.dateTime = new Date(refreshedUtc).toISOString();
    time.textContent = text;
    line.replaceChildren(isOffline() ? "Offline: data as of " : "Data refreshed ", time);
  }

  /* Read the time of the last nightly data refresh and show it in the masthead. */
  function showRefreshDate() {
    const line = document.getElementById("data-status");
    if (!line) return;
    // Asked fresh from the server (not the browser's stored copy), so the
    // time is the latest one; other tabs then reuse this answer.
    file("manifest.json", { cache: "no-store" }).then((manifest) => {
      refreshedUtc = manifest && manifest.refreshed_utc;
      if (!refreshText(refreshedUtc)) throw new Error("manifest.json has no refresh time");
      drawRefreshLine();
    }).catch(() => { line.textContent = "Data refresh time not available"; });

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

  // ---- The shared Hub object -------------------------------------------------------------
  let uiOverride = null;
  window.Hub = {
    views: (window.Hub && window.Hub.views) || {},
    file: (name) => file(name),
    go,
    // A Leaflet map with the basemap, from site/js/mapview.js.
    makeMap: (element, options) => window.makeMap(element, options),
    // Shared building blocks from site/js/components.js (null until it loads).
    get ui() { return uiOverride || window.HubUI || null; },
    set ui(value) { uiOverride = value; },
    announce,
  };

  // Start once every script on the page has run (so every view has added itself).
  function start() {
    showRefreshDate();
    window.addEventListener("hashchange", show);
    show();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
