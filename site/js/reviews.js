/*
  Saved surveys (window.HubReviews).

  A finished survey can be kept as a "review package": a small file that
  holds the scenario exactly as it was entered, the dates of the data it
  used, the versions of the app and the engine, and a few key facts. Opening
  the package later lets the survey run again on today's data and show what
  changed.

  Everything here happens in the visitor's browser. Nothing is sent
  anywhere: files are made and read on the visitor's own computer, and the
  list of recent surveys is kept in this browser on this device
  (IndexedDB, or the browser's simple local storage when IndexedDB is not
  available, as in some private windows).

    saveToFile(pkg)          downloads water-data-hub-survey-<date>.json
    openFromFile(input)      reads a chosen file; resolves with the package
                             or rejects with a plain-language message
    check(pkg)               "" when pkg is a package this hub can open,
                             otherwise the reason it is not
    recent.list()            the recent surveys on this device, newest first
    recent.add(pkg)          keeps a package (up to 20; the oldest goes)
    recent.get(id)           one kept package
    recent.remove(id)        forgets one
    recent.clear()           forgets them all
    panel(options)           a ready-made panel: save, open, recent list
    renderDiff(rows)         the table "What changed since this survey was saved"

  The package's shape (shared with the engine's review.py):
    { kind: "mo-water-data-hub-survey", version: 1, saved: ISO date-time,
      app_version, engine_version, scenario: { ...inputs as entered },
      data_dates: { file: date }, summary: { key fact: value } }
*/
"use strict";

(function () {
  const KIND = "mo-water-data-hub-survey";
  const VERSION = 1;
  const MAX_RECENT = 20;
  const MAX_FILE_BYTES = 5 * 1024 * 1024;   // a package is a few kilobytes; anything near this is not one
  const DB_NAME = "water-data-hub";
  const STORE = "saved-surveys";
  const LOCAL_KEY = "wdh-saved-surveys";
  const NOT_AVAILABLE_TEXT = "not available";

  // ---- Small helpers ---------------------------------------------------------------

  /* Make an HTML element with attributes and children (text or elements). */
  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === "text") node.textContent = value;
      else node.setAttribute(key, value === true ? "" : value);
    }
    for (const child of [].concat(children)) {
      if (child === null || child === undefined || child === false) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  /* A date or date-time as "Dec 22, 2026" (format.js's dayText when present). */
  function day(value) {
    if (!value) return NOT_AVAILABLE_TEXT;
    if (typeof window.dayText === "function") return window.dayText(String(value).slice(0, 10));
    return String(value).slice(0, 10);
  }

  /* Today's date in the visitor's own time zone, as YYYY-MM-DD. */
  function today() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  /* One value of a comparison as text: numbers with commas, dates as
     "Dec 22, 2026", missing values as "not available". */
  function valueText(v) {
    if (v === null || v === undefined || v === "") return NOT_AVAILABLE_TEXT;
    if (typeof v === "number") return v.toLocaleString("en-US", { maximumFractionDigits: 4 }).replace(/^-/, "−");
    if (typeof v === "boolean") return v ? "Yes" : "No";
    if (/^\d{4}-\d{2}-\d{2}/.test(String(v))) return day(v);
    if (typeof v === "object") return JSON.stringify(v);
    return String(v);
  }

  /* A short name for a package, for the recent list: where and how much. */
  function describe(pkg) {
    const sc = (pkg && pkg.scenario) || {};
    const parts = [];
    if (typeof sc.name === "string" && sc.name) parts.push(sc.name);
    else if (typeof sc.label === "string" && sc.label) parts.push(sc.label);
    if (typeof sc.lat === "number" && typeof sc.lon === "number") parts.push(`${sc.lat.toFixed(4)}, ${sc.lon.toFixed(4)}`.replace(/-/g, "−"));
    const amount = sc.amount_gpd ?? sc.gpd;
    if (typeof amount === "number") parts.push(`${amount.toLocaleString("en-US")} gal/day`);
    return parts.join("; ") || "Saved survey";
  }

  // ---- Checking a package --------------------------------------------------------------

  /* "" when pkg is a review package this hub can open; otherwise the reason, in plain words. */
  function check(pkg) {
    if (!pkg || typeof pkg !== "object" || Array.isArray(pkg)) return "This file is not a saved Water Data Hub survey.";
    if (pkg.kind !== KIND) return "This file is not a saved Water Data Hub survey (it is missing the survey's file type).";
    if (pkg.version !== VERSION) {
      return typeof pkg.version === "number" && pkg.version > VERSION
        ? `This saved survey uses a newer file format (version ${pkg.version}); this copy of the hub opens version ${VERSION}. Reload the hub to get the newest version.`
        : "This saved survey's file format version is missing or not one this hub opens.";
    }
    if (!pkg.scenario || typeof pkg.scenario !== "object" || Array.isArray(pkg.scenario)) return "This saved survey is incomplete: it has no scenario.";
    if (typeof pkg.saved !== "string" || Number.isNaN(Date.parse(pkg.saved))) return "This saved survey is incomplete: the date it was saved is missing.";
    return "";
  }

  // ---- Files ------------------------------------------------------------------------------

  /* The file name for a package: water-data-hub-survey-<date saved>.json. */
  function fileName(pkg) {
    const date = /^\d{4}-\d{2}-\d{2}/.test(String(pkg.saved || "")) ? String(pkg.saved).slice(0, 10) : today();
    return `water-data-hub-survey-${date}.json`;
  }

  /* Download the package as a file on the visitor's computer. Returns the
     file's name; throws an Error with a plain message if pkg is not a package. */
  function saveToFile(pkg) {
    const problem = check(pkg);
    if (problem) throw new Error(problem);
    const name = fileName(pkg);
    const blob = new Blob([JSON.stringify(pkg, null, 2) + "\n"], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = el("a", { href: url, download: name, hidden: true });
    document.body.append(link);
    link.click();
    link.remove();
    // Give the browser a moment to start the download before letting the file go.
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return name;
  }

  /* Read a package from a chosen file. input: a file field (<input
     type="file">), a list of files, or one file. Resolves with the package;
     rejects with an Error whose message says what is wrong and what to do. */
  async function openFromFile(input) {
    const file = input instanceof File ? input : input && input.files ? input.files[0] : input && input[0];
    if (!file) throw new Error("Choose a saved survey file (a .json file) first.");
    if (file.size > MAX_FILE_BYTES) throw new Error("This file is too large to be a saved survey. Choose the .json file the hub saved.");
    let text;
    try {
      text = await file.text();
    } catch (error) {
      throw new Error("The file could not be read. Try choosing it again.");
    }
    let pkg;
    try {
      pkg = JSON.parse(text);
    } catch (error) {
      throw new Error("This file is not a saved Water Data Hub survey: it could not be read as a survey file (JSON).");
    }
    const problem = check(pkg);
    if (problem) throw new Error(problem);
    return pkg;
  }

  // ---- The recent list on this device --------------------------------------------------------

  /* Open the browser's database (IndexedDB). Resolves with null when the
     browser does not offer one, so the simple local storage is used instead. */
  let dbPromise = null;
  /* Open this browser's saved-survey store once (IndexedDB); resolves with it, or null when the
     browser has none. */
  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      try {
        if (!window.indexedDB) { resolve(null); return; }
        const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
        request.onblocked = () => resolve(null);
      } catch (error) {
        resolve(null);
      }
    });
    return dbPromise;
  }

  /* Run one database step and wait for it; result of the request. */
  function dbStep(db, mode, work) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request ? request.result : undefined);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  /* The simple fallback: every entry in one local-storage item. */
  function localAll() {
    try { return JSON.parse(localStorage.getItem(LOCAL_KEY) || "[]"); } catch (error) { return []; }
  }
  /* Keep every entry in the one local-storage item. */
  function localSave(entries) {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(entries));
  }

  /* Every kept entry, newest first: { id, kept, saved, title, pkg }. */
  async function allEntries() {
    const db = await openDb();
    const entries = db ? await dbStep(db, "readonly", (store) => store.getAll()) : localAll();
    return (entries || []).sort((a, b) => String(b.kept).localeCompare(String(a.kept)));
  }

  const recent = {
    /* The recent surveys, newest first, without their contents. */
    async list() {
      return (await allEntries()).map(({ id, kept, saved, title }) => ({ id, kept, saved, title }));
    },
    /* Keep a package on this device. The same package kept twice stays once.
       Only the newest 20 are kept. Returns the entry's id. */
    async add(pkg) {
      const problem = check(pkg);
      if (problem) throw new Error(problem);
      const id = `${pkg.saved}|${describe(pkg)}`;
      const entry = { id, kept: new Date().toISOString(), saved: pkg.saved, title: describe(pkg), pkg };
      const db = await openDb();
      if (db) {
        await dbStep(db, "readwrite", (store) => store.put(entry));
        const extra = (await allEntries()).slice(MAX_RECENT);
        for (const old of extra) await dbStep(db, "readwrite", (store) => store.delete(old.id));
      } else {
        const entries = [entry, ...localAll().filter((e) => e.id !== id)].slice(0, MAX_RECENT);
        localSave(entries);
      }
      return id;
    },
    /* One kept package, or null. */
    async get(id) {
      const db = await openDb();
      const entry = db ? await dbStep(db, "readonly", (store) => store.get(id)) : localAll().find((e) => e.id === id);
      return entry ? entry.pkg : null;
    },
    /* Forget one kept survey. */
    async remove(id) {
      const db = await openDb();
      if (db) await dbStep(db, "readwrite", (store) => store.delete(id));
      else localSave(localAll().filter((e) => e.id !== id));
    },
    /* Forget every kept survey on this device. */
    async clear() {
      const db = await openDb();
      if (db) await dbStep(db, "readwrite", (store) => store.clear());
      else localSave([]);
    },
  };

  // ---- The comparison table -------------------------------------------------------------------

  /*
    renderDiff(rows): a table "What changed since this survey was saved".
    rows: [{ item, before, after, changed }] from the engine's diff. Changed
    rows say "Changed" in words and are set in bold (never color alone).
  */
  function renderDiff(rows) {
    const captionText = "What changed since this survey was saved";
    if (!Array.isArray(rows) || !rows.length) {
      return el("p", { class: "hg-diff-empty" }, [el("strong", { text: `${captionText}: ` }), "nothing to compare."]);
    }
    const id = `hgd-${Math.random().toString(36).slice(2, 8)}`;
    const wrapBox = el("div", { class: "table-wrap hg-table hg-diff", role: "region", "aria-labelledby": `${id}-cap`, tabindex: "0" });
    const t = el("table");
    t.append(el("caption", { id: `${id}-cap`, text: captionText }));
    const head = el("tr");
    for (const h of ["Item", "When saved", "Now", "Changed"]) head.append(el("th", { scope: "col", text: h }));
    t.append(el("thead", {}, [head]));
    const body = el("tbody");
    const changedCount = rows.filter((r) => r.changed).length;
    for (const r of rows) {
      const before = valueText(r.before), after = valueText(r.after);
      body.append(el("tr", { class: r.changed ? "is-changed" : null }, [
        el("th", { scope: "row", text: r.item || NOT_AVAILABLE_TEXT }),
        el("td", { class: before === NOT_AVAILABLE_TEXT ? "na" : null, text: before }),
        el("td", { class: after === NOT_AVAILABLE_TEXT ? "na" : null, text: after }),
        el("td", { text: r.changed ? "Changed" : "Same" }),
      ]));
    }
    t.append(body);
    wrapBox.append(t);
    const box = el("div", { class: "hg-diff-box" });
    box.append(el("p", { class: "hg-diff-count", text: `${changedCount} of ${rows.length} item${rows.length === 1 ? "" : "s"} changed.` }));
    box.append(wrapBox);
    return box;
  }

  // ---- A ready-made panel -------------------------------------------------------------------------

  /*
    panel(options): the saved-surveys panel.
      options.getPackage()   returns the package for the survey on screen (or
                             null when there is none); leave it out to hide Save
      options.onOpen(pkg)    called with a package the visitor opened (from a
                             file or the recent list)
      options.level          heading level (3 unless given)
      options.openTarget     an element elsewhere on the page to hold the
                             "Open a saved survey" file field (for example at
                             the top of a form); left out, it sits in the panel
    The panel saves to a file, opens a file, and lists, opens and deletes
    the recent surveys kept on this device. "Save" is switched off until
    there is a survey to save (box.setSaveEnabled(true) switches it on).
    Messages appear in a polite status line that screen readers announce;
    problems (a file that cannot be opened or saved) appear in an alert,
    read out at once, next to the field or button concerned.
  */
  function panel(options = {}) {
    const level = Math.min(6, Math.max(2, Number(options.level) || 3));
    const pid = `hgr-${Math.random().toString(36).slice(2, 8)}`;
    const box = el("section", { class: "hg-reviews", "aria-labelledby": `${pid}-h` });
    box.append(el(`h${level}`, { id: `${pid}-h`, class: "hg-reviews__title", text: "Saved surveys" }));
    box.append(el("p", { class: "hg-reviews__privacy", text: "Saved surveys stay on this device: files go to your own computer, and the recent list is kept in this browser. Nothing is sent anywhere." }));
    const status = el("p", { class: "hg-reviews__status", role: "status", "aria-live": "polite", tabindex: "-1" });
    // Problems with the panel's buttons, and with opening a file (beside the file field).
    const alertBox = el("p", { class: "hg-reviews__alert", role: "alert" });
    const openAlert = el("p", { class: "hg-reviews__alert", role: "alert" });
    /* Show a message: news in the status line (read out politely), a
       problem in the alert beside what it is about (read out at once).
       where: "open" for the file field's alert, else the panel's. */
    const say = (text, isError = false, where = "panel") => {
      for (const a of [alertBox, openAlert]) a.textContent = "";
      status.textContent = isError ? "" : text;
      if (isError) (where === "open" ? openAlert : alertBox).textContent = text;
    };
    const actions = el("div", { class: "button-row hg-reviews__actions" });
    let save = null;
    const saveHelp = el("p", { id: `${pid}-savehelp`, class: "help hg-reviews__savehelp", text: "Run a survey first; then it can be saved." });
    if (typeof options.getPackage === "function") {
      save = el("button", { type: "button", class: "button button--secondary", text: "Save this survey to a file", "aria-describedby": `${pid}-savehelp` });
      save.addEventListener("click", async () => {
        const pkg = options.getPackage();
        if (!pkg) { say("There is no finished survey to save yet. Run a survey first.", true); return; }
        try {
          const name = saveToFile(pkg);
          await recent.add(pkg).catch(() => null);
          say(`Saved as ${name} in your downloads, and kept in this browser's recent list.`);
          await refresh();
        } catch (error) {
          say(error.message, true);
        }
      });
      actions.append(save);
    }
    box.append(actions);
    if (save) box.append(saveHelp);
    box.append(alertBox);
    /* Switch "Save this survey to a file" on (a survey is on screen) or off. */
    box.setSaveEnabled = (on) => {
      if (!save) return;
      save.disabled = !on;
      saveHelp.hidden = Boolean(on);
    };
    box.setSaveEnabled(typeof options.getPackage === "function" && Boolean(options.getPackage()));
    // Opening a file: a labelled file field (keyboard and screen reader
    // friendly), in the panel or where the page asks (options.openTarget).
    const fileId = `${pid}-file`;
    const field = el("div", { class: "field hg-reviews__open" }, [
      el("label", { for: fileId, text: "Open a saved survey (.json file)" }),
      el("input", { id: fileId, type: "file", accept: ".json,application/json", "aria-describedby": `${pid}-filehelp` }),
      el("p", { id: `${pid}-filehelp`, class: "help", text: "A file named water-data-hub-survey-<date>.json, saved from this hub." }),
      openAlert,
    ]);
    if (options.openTarget) options.openTarget.append(field);
    else box.append(field);
    const input = field.querySelector("input");
    input.addEventListener("change", async () => {
      try {
        const pkg = await openFromFile(input);
        await recent.add(pkg).catch(() => null);
        say(`Opened the survey saved ${day(pkg.saved)}: ${describe(pkg)}.`);
        await refresh();
        if (typeof options.onOpen === "function") options.onOpen(pkg, "file");
      } catch (error) {
        say(error.message, true, "open");
      } finally {
        input.value = "";
      }
    });
    box.append(status);
    // The recent list.
    const listTitleId = `${pid}-rh`;
    box.append(el(`h${Math.min(6, level + 1)}`, { id: listTitleId, class: "hg-reviews__subtitle", text: "Recent surveys on this device" }));
    const list = el("ul", { class: "hg-recent", "aria-labelledby": listTitleId });
    const empty = el("p", { class: "hg-recent__empty", text: "None yet. Surveys you save or open appear here (up to 20)." });
    const clearAll = el("button", { type: "button", class: "button button--secondary hg-recent__clear", text: "Delete all recent surveys" });
    box.append(list, empty, clearAll);

    /* Draw the recent list again from what is kept. */
    async function refresh() {
      let entries = [];
      try { entries = await recent.list(); } catch (error) { say("The recent list could not be read in this browser.", true); }
      list.replaceChildren();
      for (const e of entries) {
        const when = day(e.saved);
        const open = el("button", { type: "button", class: "button button--secondary hg-recent__open", "aria-label": `Open the survey saved ${when}: ${e.title}`, text: "Open" });
        const del = el("button", { type: "button", class: "button button--secondary hg-recent__delete", "aria-label": `Delete the survey saved ${when}: ${e.title}`, text: "Delete" });
        open.addEventListener("click", async () => {
          const pkg = await recent.get(e.id);
          if (!pkg) { say("That survey is no longer kept in this browser.", true); await refresh(); return; }
          say(`Opened the survey saved ${when}: ${e.title}.`);
          if (typeof options.onOpen === "function") options.onOpen(pkg, "recent");
        });
        del.addEventListener("click", async () => {
          const items = [...list.children];
          const at = items.findIndex((li) => li.contains(del));
          await recent.remove(e.id);
          say(`Deleted the survey saved ${when} from this browser.`);
          await refresh();
          // Keep the keyboard in place: the next entry's Open button, or the list's heading.
          const next = list.children[Math.min(at, list.children.length - 1)];
          (next ? next.querySelector(".hg-recent__open") : clearAll.hidden ? status : clearAll).focus();
        });
        list.append(el("li", { class: "hg-recent__item" }, [
          el("span", { class: "hg-recent__text" }, [el("span", { class: "hg-recent__name", text: e.title }), el("span", { class: "hg-recent__when", text: `Saved ${when}` })]),
          el("span", { class: "hg-recent__buttons" }, [open, del]),
        ]));
      }
      list.hidden = entries.length === 0;
      empty.hidden = entries.length > 0;
      clearAll.hidden = entries.length === 0;
    }
    clearAll.addEventListener("click", async () => {
      if (!window.confirm("Delete every recent survey kept in this browser? Files you saved are not touched.")) return;
      await recent.clear();
      say("Deleted every recent survey kept in this browser.");
      await refresh();
      status.focus();
    });
    refresh();
    box.refresh = refresh;
    return box;
  }

  window.HubReviews = { KIND, VERSION, check, saveToFile, openFromFile, recent, renderDiff, panel, describe };
})();
