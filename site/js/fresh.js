/*
  Newer data in a window that stays open (window.HubFresh).

  The hub is often left open all day, above all as an installed app, while
  new data are published several times a day. js/shell.js looks for newer
  data when the window gets the focus and every 30 minutes, and then draws
  the open tab again from its start. This file holds the three parts of that
  which know nothing about tabs or downloads:

    whatChanged(before, now)   which data files are newer, from two manifests;
    remember(section, maps)    what the visitor set on a tab, and
    restore(section, maps, m)  the same put back on the tab drawn again;
    findSame(el, old, section) a button of the old tab, in the new one;
    notice(words, onPress)     the small "Newer data is available" button, and
    noticeHasFocus()           whether the keyboard is on it.

  Used by js/shell.js only. Loaded before it.
*/
"use strict";

(function () {
  // ---- Which files are newer -----------------------------------------------------------
  // data/manifest.json lists one file per source, with the time it was
  // downloaded. These other files are written in the same run as the listed
  // one beside them (docs/DATA_CONTRACT.md). The grid squares of a layer
  // ("water_wells/150_-370.json") go with its index.json.
  const WRITTEN_WITH = [
    ["lake_groups.json", "lakes.geojson"],
    ["history/lakes/", "lakes.geojson"],
    ["history/wells/", "obs_wells.geojson"],
    ["history/gages/", "streamgages.geojson"],
    ["drought_state.json", "drought_by_county.json"],
    ["drought.geojson", "drought_by_county.json"],
    ["losing_streams.geojson", "karst/index.json"],
    ["alluvium.geojson", "aquifers.geojson"],
    ["watersheds_huc8.geojson", "watersheds_huc12.geojson"],
    ["water_wells_public_by_county.json", "water_wells/index.json"],
  ];

  /* The file the manifest lists for a data file, or null when it lists none. */
  function listedFile(name, listed) {
    if (listed.has(name)) return name;
    const pair = WRITTEN_WITH.find(([start]) => name.startsWith(start));
    const index = `${name.split("/")[0]}/index.json`;
    return pair ? pair[1] : listed.has(index) ? index : null;
  }

  /* Compare two manifests. Returns null when "now" has nothing newer, else a
     function: changed(name) is true when that data file may be newer. A file
     no source is known for counts as newer, so nothing old is ever kept by
     mistake. Times are UTC text of one form, so they compare as text. */
  function whatChanged(before, now) {
    const times = (manifest) => new Map(((manifest && manifest.datasets) || []).map((d) => [d.file, d.retrieved_utc || ""]));
    const old = times(before);
    const listed = times(now);
    const newer = new Set([...listed].filter(([file, time]) => time > (old.get(file) || "")).map(([file]) => file));
    const later = ((now && now.refreshed_utc) || "") > ((before && before.refreshed_utc) || "");
    if (!newer.size && !later) return null;
    return (name) => {
      if (name === "manifest.json" || !newer.size) return true;
      const file = listedFile(name, listed);
      return file === null || newer.has(file);
    };
  }

  // ---- What the visitor set on a tab ------------------------------------------------------

  /* Where an element is in its tab, in a form that finds the same element
     after the tab is drawn again: its id, a table row's or column's own
     name, or else its place among its neighbors. */
  function placeOf(el, section) {
    if (el === section) return ":scope";
    if (el.id) return `#${CSS.escape(el.id)}`;
    for (const name of ["id", "key"]) {
      if (el.dataset && el.dataset[name]) return `${placeOf(el.parentElement.closest("[id]") || section, section)} ${el.localName}[data-${name}="${CSS.escape(el.dataset[name])}"]`;
    }
    const nth = [...el.parentElement.children].indexOf(el) + 1;
    return `${placeOf(el.parentElement, section)} > :nth-child(${nth})`;
  }

  const FIELDS = "select, textarea, input:not([type=file], [type=button], [type=submit])";
  const isTick = (el) => el.type === "checkbox" || el.type === "radio";

  /* Everything a visitor can set on a tab, read from the page: fields, each
     table's sort, pressed and opened buttons, opened notes, scroll places,
     the keyboard's place and each map's view. maps: the tab's Leaflet maps.
     All of it can be written as JSON, so it can also outlast a reload. */
  function remember(section, maps) {
    const all = (selector, read) => [...section.querySelectorAll(selector)].map((el) => ({ at: placeOf(el, section), ...read(el) }));
    const active = document.activeElement;
    return {
      fields: all(FIELDS, (el) => ({ value: isTick(el) ? el.checked : el.value })),
      sorts: all("th[aria-sort] button[data-key]", (el) => ({ order: el.closest("th").getAttribute("aria-sort") })),
      buttons: ["aria-pressed", "aria-expanded"].flatMap((state) => all(`button[${state}]`, (el) => ({ state, value: el.getAttribute(state) }))),
      notes: all("details", (el) => ({ open: el.open })),
      scrolls: [...section.querySelectorAll("*")].filter((el) => el.scrollTop || el.scrollLeft)
        .map((el) => ({ at: placeOf(el, section), top: el.scrollTop, left: el.scrollLeft })),
      focus: active && active !== section && section.contains(active)
        ? { at: placeOf(active, section), from: active.selectionStart, to: active.selectionEnd } : null,
      maps: maps.map((map) => ({ at: placeOf(map.getContainer(), section), center: map.getCenter(), zoom: map.getZoom(), card: hasCard(map) })),
    };
  }
  const hasCard = (map) => Boolean(map.getContainer().querySelector(".leaflet-popup"));

  /* Put back what remember() read. Each control is worked the way a visitor
     works it (a change, a click), so the tab's own code follows. What no
     longer exists (a filter choice with no records now) is left as drawn. */
  function restore(section, maps, memory) {
    const find = (item) => section.querySelector(item.at);
    for (const item of memory.fields) {
      const el = find(item);
      if (!el || el.disabled || (isTick(el) ? el.checked : el.value) === item.value) continue;
      if (isTick(el)) el.checked = item.value;
      else if (el.localName !== "select" || [...el.options].some((option) => option.value === item.value)) el.value = item.value;
      else continue;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
    for (const item of memory.sorts) {
      // The header is drawn again at each click, so it is found again too. Two clicks reach either order.
      for (let i = 0; i < 2; i++) {
        const button = find(item);
        if (button && button.closest("th").getAttribute("aria-sort") !== item.order) button.click();
      }
    }
    for (const item of memory.buttons) {
      // A pressed row is the chosen record: only choosing is repeated. (After
      // a change of the hub's code the place may hold another button: that one
      // is left alone.)
      const button = find(item);
      if (button && button.hasAttribute(item.state) && button.getAttribute(item.state) !== item.value && !(button.matches(".hub-row-button") && item.value !== "true")) button.click();
    }
    for (const item of memory.notes) { const note = find(item); if (note) note.open = item.open; }
    for (const item of memory.maps) {
      const map = maps.find((m) => m.getContainer() === find(item));
      if (!map) continue;
      if (!item.card) map.closePopup();
      map.setView(item.center, item.zoom, { animate: false });
    }
    restorePlace(section, memory);
  }

  /* The scroll places and the keyboard's place (also used on their own, once more, after the page has settled). */
  function restorePlace(section, memory) {
    for (const item of memory.scrolls) {
      const el = section.querySelector(item.at);
      if (el) { el.scrollTop = item.top; el.scrollLeft = item.left; }
    }
    const el = memory.focus && section.querySelector(memory.focus.at);
    if (!el || section.inert) return; // nothing in an inert section can have the keyboard
    takeFocus(el);
    if (memory.focus.from !== null && memory.focus.from !== undefined && el.setSelectionRange) {
      try { el.setSelectionRange(memory.focus.from, memory.focus.to); } catch (error) { /* this kind of field has no text selection */ }
    }
  }

  /* The same button or link in the tab drawn again (section) as el in the old one, or null when it is gone or says something else now. */
  function findSame(el, old, section) {
    const same = section.querySelector(placeOf(el, old));
    return same && same.localName === el.localName && same.textContent === el.textContent ? same : null;
  }

  /* Put the keyboard on an element, also on one that only a script can focus (a heading). */
  function takeFocus(el) {
    el.focus({ preventScroll: true });
    if (document.activeElement === el) return;
    el.setAttribute("tabindex", "-1");
    el.focus({ preventScroll: true });
  }

  // ---- The notice --------------------------------------------------------------------------
  let box = null;
  let field = null;  // the field the visitor was typing in when the notice came up
  let before = null; // what had the keyboard just before the notice's button got it

  /* The button goes away once it is pressed, so the keyboard goes back first:
     to the field the visitor was typing in, or to what it was on before the
     button, or else to the open tab's heading. byKeys: the button was reached
     with the Tab key, so what came just before it is only its neighbor. */
  function giveFocusBack(byKeys) {
    const usable = (el) => Boolean(el) && el.isConnected && el.getClientRects().length > 0 && !el.closest("[inert]");
    const back = (byKeys ? [field, before] : [before, field]).find(usable) || document.querySelector("main > section:not([hidden]) :is(h1, h2, h3)");
    if (back) takeFocus(back);
  }

  /* True while the keyboard is on the notice's button. */
  const noticeHasFocus = () => Boolean(box) && box.contains(document.activeElement);

  /* Show one line at the foot of the window: a button when onPress is given,
     plain words when not. notice(null) takes it away. Returns true when what
     it shows changed, so the caller says it once to screen reader users. */
  function notice(words, onPress) {
    if (!words) {
      if (noticeHasFocus()) giveFocusBack(true);
      if (box) box.remove();
      box = null;
      return false;
    }
    const tag = onPress ? "button" : "p";
    if (box && box.firstChild.textContent === words && box.firstChild.localName === tag) return false;
    if (!box) {
      box = document.createElement("div");
      box.id = "newer-data";
      box.className = "at-newer no-print";
      const active = document.activeElement;
      field = active && active.matches(FIELDS) ? active : null;
      before = null;
      box.addEventListener("focusin", (event) => { before = event.relatedTarget || before; });
      // After the masthead in the page's order, so Tab reaches it before the tab's own controls.
      document.querySelector(".at-binding").after(box);
    }
    const line = document.createElement(tag);
    line.textContent = words;
    if (onPress) {
      line.type = "button";
      line.className = "button button--primary";
      line.addEventListener("click", (event) => {
        if (noticeHasFocus()) giveFocusBack(event.detail === 0); // 0: pressed with a key
        onPress();
      });
    }
    box.replaceChildren(line);
    return true;
  }

  window.HubFresh = Object.freeze({ whatChanged, remember, restore, restorePlace, findSame, notice, noticeHasFocus });
})();
