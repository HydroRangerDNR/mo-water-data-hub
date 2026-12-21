/*
  Shared building blocks for the Hub's data tabs: Overview, Lakes,
  Lake groups, Streamflow, Groundwater and Drought.

  Every tab is built from the same few pieces, so they look and behave the
  same way. This file puts them on window.HubUI (the shell also offers them
  as Hub.ui):

    Text helpers   numbers, percents, dates and signed changes; a missing
                   value always reads "not available", never 0.
    load           gets one data file, or null if it is not published yet,
                   so a missing file never stops a tab from working.
    Legends        the color and shape scales for lakes, streamflow,
                   groundwater and drought, used by the maps, the legends
                   and the tables, so all three always agree.
    asOf, statRow  the "data as of" date line and a compact row of numbers.
    table          a sortable table where a row can be selected. Column
                   headers are buttons; the first cell of each row is a
                   button that selects the record (Enter or click).
    filterSelect, searchBox   filters with visible labels.
    lineChart, bandChart      small charts drawn as plain SVG, each with its
                   numbers as a table, axis labels and units, and a readout
                   you can move with the arrow keys.
    pointLayer, areaLayer     map layers whose features can be selected.
                   They are drawn once; filters and selection change only
                   the features involved, so the map never redraws itself
                   as a whole.
    explorer       puts it all together for a "map + table + details" tab.

  It needs (loaded earlier on the page): Leaflet (the global L), and
  escapeHtml, formatCell and NOT_AVAILABLE from format.js.
  Everything is inside one function so its names cannot clash with the
  names in other script files.
*/
"use strict";

(function () {
  // ---- Text helpers ---------------------------------------------------------

  const NA = typeof NOT_AVAILABLE === "string" ? NOT_AVAILABLE : "not available";
  const esc = (text) => escapeHtml(text);

  /* True when a value is missing: null, absent, empty text or not a real number. */
  function isMissing(value) {
    return value === null || value === undefined || value === "" ||
      (typeof value === "number" && !Number.isFinite(value));
  }

  /* A number as text. With digits, exactly that many decimals; without, the
     site-wide rule in format.js (fewer decimals for larger numbers). */
  function number(value, digits) {
    if (isMissing(value)) return NA;
    if (typeof value !== "number") return String(value);
    if (digits === undefined) return formatCell("value", value);
    return value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }

  /* "80.3%", or "not available". */
  function percent(value, digits = 1) {
    return isMissing(value) ? NA : `${number(value, digits)}%`;
  }

  /* A number with its unit, such as "55.3 cfs". */
  function withUnit(value, unit, digits) {
    return isMissing(value) ? NA : `${number(value, digits)} ${unit}`;
  }

  /* A change with its sign, such as "+1.01 ft" or "−0.57 ft". The minus is
     a true minus sign, which screen readers read as "minus". */
  function signed(value, digits = 2, unit = "") {
    if (isMissing(value)) return NA;
    const sign = value > 0 ? "+" : value < 0 ? "−" : "";
    return `${sign}${number(Math.abs(value), digits)}${unit ? " " + unit : ""}`;
  }

  /* A YYYY-MM-DD date as "Dec 20, 2026". Read as a calendar date (UTC) so
     the day never shifts with the visitor's time zone. */
  function dateText(iso, options = { month: "short", day: "numeric", year: "numeric" }) {
    if (isMissing(iso)) return NA;
    const when = new Date(`${String(iso).slice(0, 10)}T00:00:00Z`);
    if (Number.isNaN(when.getTime())) return String(iso);
    return when.toLocaleDateString("en-US", { ...options, timeZone: "UTC" });
  }

  /* The date a number of days before a YYYY-MM-DD date. */
  function daysBefore(iso, days) {
    if (isMissing(iso)) return null;
    const when = new Date(`${String(iso).slice(0, 10)}T00:00:00Z`);
    if (Number.isNaN(when.getTime())) return null;
    return new Date(when.getTime() - days * 86400000).toISOString().slice(0, 10);
  }

  /* "1 lake" or "16 lakes". */
  function plural(count, one, many) {
    return `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;
  }

  /* "52nd percentile" */
  function ordinal(value) {
    if (isMissing(value)) return NA;
    const v = Math.round(value);
    const end = v % 100 >= 11 && v % 100 <= 13 ? "th" : { 1: "st", 2: "nd", 3: "rd" }[v % 10] || "th";
    return `${v}${end} percentile`;
  }

  /* A record's data status ("Current", "Stale") as a word in a box: never color alone. */
  function statusHtml(status) {
    if (isMissing(status) || status === NA) return `<span class="na">${NA}</span>`;
    return `<span class="hub-status hub-status--${status === "Stale" ? "stale" : "current"}">${esc(status)}</span>`;
  }

  /* Text for HTML, with "not available" shown in the quieter style. */
  function textHtml(text) {
    return text === NA ? `<span class="na">${NA}</span>` : esc(text);
  }

  /* The lookbacks every tab uses: label, field suffix and days back. */
  const LOOKBACKS = [
    { key: "1wk", label: "1 week ago", short: "1 wk ago", days: 7 },
    { key: "1mo", label: "1 month ago", short: "1 mo ago", days: 30 },
    { key: "3mo", label: "3 months ago", short: "3 mo ago", days: 91 },
    { key: "6mo", label: "6 months ago", short: "6 mo ago", days: 182 },
    { key: "1yr", label: "1 year ago", short: "1 yr ago", days: 365 },
  ];

  // ---- Data ------------------------------------------------------------------

  /* One data file, or null when it cannot be had (for example, it is not
     published yet). The tab then says "not available" and keeps working. */
  async function load(name) {
    try {
      const hub = window.Hub || {};
      if (typeof hub.file === "function") return await hub.file(name);
      const response = await fetch(`data/${name}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      console.info(`Data file not available: ${name} (${error.message})`);
      return null;
    }
  }

  /* The date a file's data describe (data_date), or else the day it was retrieved. */
  function fileDate(file) {
    const meta = (file && file.metadata) || {};
    return meta.data_date || (meta.retrieved_utc ? String(meta.retrieved_utc).slice(0, 10) : null);
  }

  /* "U.S. Geological Survey" or similar, for the date line. */
  function fileSource(file) {
    const meta = (file && file.metadata) || {};
    return meta.publisher || meta.source || null;
  }

  /* A polite message for screen readers (the shell's, when it is there). */
  function announce(text) {
    const hub = window.Hub || {};
    if (typeof hub.announce === "function") hub.announce(text);
  }

  /* Write the tab's address (for bookmarks) without adding a Back-button
     step and without asking the shell to reopen the tab. */
  function setAddress(viewId, params) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params || {})) {
      if (!isMissing(value)) query.set(key, value);
    }
    const text = query.toString();
    const hash = `#/${viewId}${text ? "?" + text : ""}`;
    if (location.hash !== hash) history.replaceState(history.state, "", hash);
  }

  /* Read one setting from the parameters the shell passes in (a plain
     object or URLSearchParams). */
  function param(params, key) {
    if (!params) return null;
    if (typeof params.get === "function") return params.get(key);
    return params[key] ?? null;
  }

  // ---- Shapes and colors -------------------------------------------------------
  // Each scale is used by the map, the legend and the table, so they agree.
  // Shapes differ as well as colors, so color is never the only cue.

  const INK = "#1F2F45"; // outlines, so every symbol stands out from the basemap
  const GRAY = "#B8BEC6"; // "not available" fill

  const SHAPES = {
    circle: '<circle cx="10" cy="10" r="6.5"/>',
    up: '<polygon points="10,3 17.5,16.5 2.5,16.5"/>',
    down: '<polygon points="10,17 17.5,3.5 2.5,3.5"/>',
    upDouble: '<polygon points="10,1.5 16.5,9.5 3.5,9.5"/><polygon points="10,9.5 16.5,17.5 3.5,17.5"/>',
    downDouble: '<polygon points="10,18.5 16.5,10.5 3.5,10.5"/><polygon points="10,10.5 16.5,2.5 3.5,2.5"/>',
    diamond: '<polygon points="10,2.5 17.5,10 10,17.5 2.5,10"/>',
    arrowUp: '<path d="M10 2 L17.5 10 H13 V18 H7 V10 H2.5 Z"/>',
    arrowDown: '<path d="M10 18 L17.5 10 H13 V2 H7 V10 H2.5 Z"/>',
    steady: '<rect x="2" y="7" width="16" height="6" rx="3"/>',
    square: '<rect x="3" y="3" width="14" height="14"/>',
    dot: '<circle cx="10" cy="10" r="4.5"/>',
  };

  /* One symbol as SVG. selected adds a navy ring around it. dashed draws a
     dashed outline (used for "not available"). */
  function symbol(shape, fill, { size = 20, selected = false, dashed = false } = {}) {
    // The selection ring is navy, the site's color for "chosen".
    const ring = selected ? '<circle cx="10" cy="10" r="11.5" fill="#fff" fill-opacity="0.85" stroke="#1E3A62" stroke-width="2.5"/>' : "";
    const dash = dashed ? ' stroke-dasharray="2 1.5"' : "";
    const box = selected ? "-3 -3 26 26" : "0 0 20 20";
    const px = selected ? Math.round(size * 1.3) : size;
    return `<svg viewBox="${box}" width="${px}" height="${px}" aria-hidden="true" focusable="false">${ring}` +
      `<g fill="${fill}" stroke="${INK}" stroke-width="1.4"${dash}>${SHAPES[shape] || SHAPES.circle}</g></svg>`;
  }

  /* A filled square swatch (for drought categories and bars). */
  function swatch(color) {
    return `<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><rect x="1.5" y="1.5" width="17" height="17" fill="${color}" stroke="${INK}" stroke-width="1.2"/></svg>`;
  }

  // Lakes: percent of the conservation pool that is full. Brown (low) to
  // blue (high); this pairing stays distinct for the common kinds of color
  // blindness. Gray with a dashed outline when not available.
  const LAKE_BINS = [
    { below: 50, color: "#A6611A", label: "Under 50% full" },
    { below: 75, color: "#DFC27D", label: "50 to 75% full" },
    { below: 90, color: "#F5F5F5", label: "75 to 90% full" },
    { below: 99.95, color: "#92C5DE", label: "90 to 99% full" },
    { below: Infinity, color: "#0571B0", label: "Full (100%)" },
  ];
  const lakeScale = {
    bins: LAKE_BINS,
    missing: { color: GRAY, label: "Percent full not available" },
    bin(value) {
      return isMissing(value) ? null : LAKE_BINS.find((b) => value < b.below);
    },
    color(value) {
      const bin = this.bin(value);
      return bin ? bin.color : GRAY;
    },
    label(value) {
      const bin = this.bin(value);
      return bin ? bin.label : this.missing.label;
    },
  };

  // Streamflow: today's flow compared with the same day in past years
  // (USGS percentile classes). Down triangles below normal, a circle for
  // normal, up triangles above normal; doubled triangles for "much".
  const FLOW_CLASSES = [
    { name: "Much below normal", range: "under the 10th percentile", color: "#A6611A", shape: "downDouble" },
    { name: "Below normal", range: "10th to 24th percentile", color: "#DFC27D", shape: "down" },
    { name: "Normal", range: "25th to 75th percentile", color: "#F5F5F5", shape: "circle" },
    { name: "Above normal", range: "76th to 90th percentile", color: "#92C5DE", shape: "up" },
    { name: "Much above normal", range: "over the 90th percentile", color: "#0571B0", shape: "upDouble" },
  ];
  const FLOW_UNRANKED = { name: "Not ranked", range: "no percentile: fewer than 10 years of records, or no reading", color: GRAY, shape: "diamond" };
  const flowScale = {
    classes: FLOW_CLASSES,
    unranked: FLOW_UNRANKED,
    of(className) {
      return FLOW_CLASSES.find((c) => c.name === className) || FLOW_UNRANKED;
    },
  };

  // Groundwater: the 30-day trend of the water level, as arrows and words.
  const TRENDS = [
    { name: "Rising", meaning: "water level up 0.1 ft or more in 30 days", color: "#0571B0", shape: "arrowUp" },
    { name: "Steady", meaning: "moved less than 0.1 ft in 30 days", color: "#F5F5F5", shape: "steady" },
    { name: "Falling", meaning: "water level down 0.1 ft or more in 30 days", color: "#A6611A", shape: "arrowDown" },
    { name: "Not enough data", meaning: "no reading from about 30 days earlier", color: GRAY, shape: "dot" },
  ];
  const trendScale = {
    trends: TRENDS,
    of(name) {
      return TRENDS.find((t) => t.name === name) || TRENDS[3];
    },
  };

  // Drought: the official U.S. Drought Monitor colors, always shown with
  // the category's name.
  const DROUGHT = [
    { cls: -1, key: "none", code: "None", name: "No drought", color: "#FFFFFF" },
    { cls: 0, key: "d0", code: "D0", name: "Abnormally dry", color: "#FFFF00" },
    { cls: 1, key: "d1", code: "D1", name: "Moderate drought", color: "#FCD37F" },
    { cls: 2, key: "d2", code: "D2", name: "Severe drought", color: "#FFAA00" },
    { cls: 3, key: "d3", code: "D3", name: "Extreme drought", color: "#E60000" },
    { cls: 4, key: "d4", code: "D4", name: "Exceptional drought", color: "#730000" },
  ];
  const droughtScale = {
    categories: DROUGHT,
    of(cls) {
      return DROUGHT.find((d) => d.cls === cls) || null;
    },
    label(cls) {
      const c = this.of(cls);
      if (!c) return NA;
      return c.cls < 0 ? c.name : `${c.code} ${c.name}`;
    },
  };

  /* A map legend: a list of symbols with their words. */
  function legend(label, items) {
    const rows = items.map((item) => `<li>${item.symbol}<span>${esc(item.text)}</span></li>`).join("");
    return `<ul class="legend hub-legend" aria-label="${esc(label)}">${rows}</ul>`;
  }

  // ---- Small pieces of HTML -------------------------------------------------------

  /* The "data as of" line. what: "Readings", "Map", etc. */
  function asOf(date, { what = "Data", source = null, note = null } = {}) {
    const when = isMissing(date)
      ? `${esc(what)} date not available`
      : `${esc(what)} as of <time datetime="${esc(String(date).slice(0, 10))}">${esc(dateText(date))}</time>`;
    return `<p class="hub-asof">${when}${source ? `. Source: ${esc(source)}` : ""}${note ? `. ${esc(note)}` : ""}.</p>`;
  }

  /*
    A row of numbers, each with its label and (where it helps) its date or
    a short note. Plain text at body size: this is a reading line, not a
    poster. items: [{ label, value, note, symbol }]
  */
  function statRow(items, { label = null } = {}) {
    // A date note adds nothing when the value itself is not available.
    const showNote = (item) => item.note && item.note !== NA && item.value !== NA;
    const parts = items.map((item) => `<div class="hub-stat">
        <dt>${item.symbol || ""}${esc(item.label)}</dt>
        <dd><span class="hub-stat__value">${textHtml(item.value)}</span>${showNote(item) ? `<span class="hub-stat__note">${esc(item.note)}</span>` : ""}</dd>
      </div>`).join("");
    return `<dl class="hub-stats"${label ? ` aria-label="${esc(label)}"` : ""}>${parts}</dl>`;
  }

  /* A definition list of facts for the details panel: [[label, text], ...]. */
  function facts(rows) {
    return `<dl class="hub-facts">${rows.map(([label, text, html]) =>
      `<div><dt>${esc(label)}</dt><dd>${html || textHtml(isMissing(text) ? NA : String(text))}</dd></div>`).join("")}</dl>`;
  }

  /* A loading placeholder: gray bars where content will be (no animation). */
  function loadingHtml(text, lines = 3) {
    const bars = Array.from({ length: lines }, (_, i) => `<span class="hub-skeleton" style="width:${[88, 64, 76, 52][i % 4]}%"></span>`).join("");
    return `<div class="hub-loading"><p class="hub-loading__text">${esc(text)}</p>${bars}</div>`;
  }

  /* An empty state that says what is missing and what to do next. */
  function emptyHtml(title, text) {
    return `<div class="hub-empty"><p class="hub-empty__title">${esc(title)}</p><p>${esc(text)}</p></div>`;
  }

  // ---- Sortable table with row selection ----------------------------------------

  /*
    table(container, options) draws a table and returns controls for it.
    options:
      id          unique id prefix
      caption     the table's name (a count of shown rows is added)
      noun        { one: "lake", many: "lakes" }
      columns     [{ key, label, type: "text" | "number" | "date",
                     value(row) for sorting, text(row) shown as text,
                     html(row) shown as HTML (already escaped) }]
                  The first column names the record: it becomes the row
                  header, holding the button that selects the row.
      rowId(row), sort: { key, dir: "ascending" | "descending" }
      onSelect(id) called when a row is chosen
      emptyHtml() what to say when no rows match
    Controls: setRows(rows), select(id, { scroll }), setColumns(columns)
  */
  function table(container, options) {
    const id = options.id;
    let columns = options.columns;
    let rows = [];
    let sortKey = (options.sort && options.sort.key) || columns[0].key;
    let sortDir = (options.sort && options.sort.dir) || "ascending";
    let selected = null;

    container.innerHTML = `
      <div class="hub-table-wrap" role="region" aria-labelledby="${id}-caption" tabindex="0">
        <table class="hub-table" id="${id}">
          <caption id="${id}-caption"></caption>
          <thead><tr></tr></thead>
          <tbody></tbody>
        </table>
      </div>
      <div class="hub-table-empty" hidden></div>`;
    const wrap = container.querySelector(".hub-table-wrap");
    const captionEl = container.querySelector("caption");
    const headRow = container.querySelector("thead tr");
    const body = container.querySelector("tbody");
    const emptyEl = container.querySelector(".hub-table-empty");

    const colByKey = () => new Map(columns.map((c) => [c.key, c]));
    const rawValue = (col, row) => (col.value ? col.value(row) : row[col.key]);
    const cellText = (col, row) => {
      if (col.text) return col.text(row);
      const value = rawValue(col, row);
      if (col.type === "date") return dateText(value);
      if (col.type === "number") return number(value);
      return isMissing(value) ? NA : String(value);
    };

    // Missing values always sort last, in either direction, so the rows
    // with numbers stay together at the top.
    function compare(a, b) {
      const col = colByKey().get(sortKey);
      const va = rawValue(col, a);
      const vb = rawValue(col, b);
      const ma = isMissing(va);
      const mb = isMissing(vb);
      if (ma || mb) return ma === mb ? 0 : ma ? 1 : -1;
      const order = typeof va === "number" && typeof vb === "number"
        ? va - vb
        : String(va).localeCompare(String(vb), "en-US", { numeric: true, sensitivity: "base" });
      return sortDir === "ascending" ? order : -order;
    }

    function drawHead() {
      headRow.innerHTML = columns.map((col) => {
        const sorted = col.key === sortKey;
        const cls = col.type === "number" ? ' class="num"' : "";
        const arrow = !sorted ? "M5 6.5 L8 3 L11 6.5 M5 9.5 L8 13 L11 9.5" : sortDir === "ascending" ? "M4 10 L8 5 L12 10" : "M4 6 L8 11 L12 6";
        return `<th scope="col"${cls}${sorted ? ` aria-sort="${sortDir}"` : ""}>` +
          `<button type="button" class="hub-sort${sorted ? " is-sorted" : ""}" data-key="${esc(col.key)}">` +
          `<span>${esc(col.label)}</span>` +
          `<svg class="hub-sort__icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><path d="${arrow}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>` +
          `</button></th>`;
      }).join("");
    }

    function drawBody() {
      const sortedRows = rows.slice().sort(compare);
      body.innerHTML = sortedRows.map((row) => {
        const rid = String(options.rowId(row));
        const isSel = rid === selected;
        const cells = columns.map((col, i) => {
          const text = cellText(col, row);
          const html = col.html ? col.html(row) : textHtml(text);
          const cls = [col.type === "number" ? "num" : "", text === NA ? "na" : "", col.className || ""].filter(Boolean).join(" ");
          if (i === 0) {
            return `<th scope="row"${cls ? ` class="${cls}"` : ""}><button type="button" class="hub-row-button" data-id="${esc(rid)}" aria-pressed="${isSel}">${html}</button></th>`;
          }
          return `<td${cls ? ` class="${cls}"` : ""}>${html}</td>`;
        }).join("");
        return `<tr data-id="${esc(rid)}"${isSel ? ' class="is-selected"' : ""}>${cells}</tr>`;
      }).join("");
      const total = options.total ? options.total() : rows.length;
      captionEl.innerHTML = `${esc(options.caption)} <span class="hub-caption-count">(${rows.length === total ? plural(total, options.noun.one, options.noun.many) : `${rows.length.toLocaleString("en-US")} of ${plural(total, options.noun.one, options.noun.many)} shown`})</span>` +
        `<span class="visually-hidden">. Column headers are buttons that sort the table. Choose a ${esc(options.noun.one)}'s name to select it on the map and show its details.</span>`;
      const none = rows.length === 0;
      wrap.hidden = none;
      emptyEl.hidden = !none;
      if (none) emptyEl.innerHTML = options.emptyHtml ? options.emptyHtml() : emptyHtml(`No ${options.noun.many} to show.`, "");
    }

    headRow.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-key]");
      if (!button) return;
      const key = button.dataset.key;
      sortDir = key === sortKey && sortDir === "ascending" ? "descending" : "ascending";
      sortKey = key;
      drawHead();
      drawBody();
      // Keep the keyboard focus on the header the visitor just used.
      const again = headRow.querySelector(`button[data-key="${CSS.escape(key)}"]`);
      if (again) again.focus();
      announce(`Sorted by ${colByKey().get(key).label}, ${sortDir}.`);
    });

    // A click anywhere in a row selects it; the name button gives the same
    // with Enter or Space. Links inside a row keep working as links.
    body.addEventListener("click", (event) => {
      if (event.target.closest("a")) return;
      const row = event.target.closest("tr[data-id]");
      if (row && options.onSelect) options.onSelect(row.dataset.id);
    });

    // Height of the column headers, which stay at the top of the table's
    // scroll area (the header cells are what stay on screen, not the row).
    const headHeight = () => wrap.clientTop + headRow.cells[0].offsetHeight;
    function alignUnderHead(tr) {
      const gap = tr.getBoundingClientRect().top - (wrap.getBoundingClientRect().top + headHeight());
      // Rounded up, so the row above ends up fully behind the headers.
      wrap.scrollTop = Math.ceil(wrap.scrollTop + gap);
    }

    /* Mark one row as selected. scroll: bring it into view inside the
       table's own scroll area (the page itself does not jump). */
    function select(rid, { scroll = false } = {}) {
      selected = rid === null || rid === undefined ? null : String(rid);
      for (const tr of body.querySelectorAll("tr.is-selected")) {
        tr.classList.remove("is-selected");
        const b = tr.querySelector(".hub-row-button");
        if (b) b.setAttribute("aria-pressed", "false");
      }
      if (selected === null) return;
      const tr = body.querySelector(`tr[data-id="${CSS.escape(selected)}"]`);
      if (!tr) return;
      tr.classList.add("is-selected");
      tr.querySelector(".hub-row-button").setAttribute("aria-pressed", "true");
      if (scroll && wrap.scrollHeight > wrap.clientHeight) {
        // If the row is out of view, scroll so it sits right under the
        // column headers. Lining it up exactly leaves no row half hidden
        // behind the headers (where it would be hard to tap).
        const box = wrap.getBoundingClientRect();
        const r = tr.getBoundingClientRect();
        if (r.top < box.top + headHeight() || r.bottom > box.bottom) {
          alignUnderHead(tr);
          // Check once more after the page settles, unless the visitor
          // has scrolled the table in the meantime.
          const placed = wrap.scrollTop;
          setTimeout(() => { if (wrap.scrollTop === placed && tr.isConnected) alignUnderHead(tr); }, 300);
        }
      }
    }

    drawHead();
    drawBody();
    return {
      setRows(newRows) { rows = newRows; drawBody(); },
      setColumns(newColumns) { columns = newColumns; if (!columns.some((c) => c.key === sortKey)) sortKey = columns[0].key; drawHead(); drawBody(); },
      select,
    };
  }

  // ---- Filters ------------------------------------------------------------------

  /*
    A drop-down filter with a visible label. options: [{ value, label }].
    The first choice ("All ...") has the value "".
  */
  function filterSelect({ id, label, allLabel, options, hint = null, disabled = false, onChange }) {
    const field = document.createElement("div");
    field.className = "field hub-field";
    const hintId = hint ? `${id}-hint` : null;
    field.innerHTML = `<label for="${id}">${esc(label)}</label>
      <select id="${id}"${hintId ? ` aria-describedby="${hintId}"` : ""}${disabled ? " disabled" : ""}>
        <option value="">${esc(allLabel)}</option>
        ${options.map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join("")}
      </select>
      ${hint ? `<p class="help" id="${hintId}">${esc(hint)}</p>` : ""}`;
    const select = field.querySelector("select");
    select.addEventListener("change", () => onChange(select.value));
    return field;
  }

  /* A search box with a visible label. Waits for a short pause in typing. */
  function searchBox({ id, label, hint = null, onInput }) {
    const field = document.createElement("div");
    field.className = "field hub-field";
    const hintId = hint ? `${id}-hint` : null;
    field.innerHTML = `<label for="${id}">${esc(label)}</label>
      <input id="${id}" type="search" autocomplete="off" spellcheck="false"${hintId ? ` aria-describedby="${hintId}"` : ""}>
      ${hint ? `<p class="help" id="${hintId}">${esc(hint)}</p>` : ""}`;
    const input = field.querySelector("input");
    let timer = null;
    input.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(() => onInput(input.value), 200);
    });
    return field;
  }

  // ---- Charts ---------------------------------------------------------------------
  // Plain SVG, drawn once when a record is chosen. Moving the readout
  // changes only one line and one dot; nothing else is redrawn.

  const DAY_MS = 86400000;
  const toTime = (iso) => Date.parse(`${String(iso).slice(0, 10)}T00:00:00Z`);

  /* About 4 to 6 round tick values covering lo..hi. */
  function niceTicks(lo, hi, count = 5) {
    if (lo === hi) { lo -= 1; hi += 1; }
    const raw = (hi - lo) / count;
    const power = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => raw <= s) || 10 * power;
    const start = Math.floor(lo / step) * step;
    const end = Math.ceil(hi / step) * step;
    const ticks = [];
    for (let v = start; v <= end + step / 2; v += step) ticks.push(Number(v.toFixed(10)));
    return ticks;
  }

  /* Tick values for a log scale: 1, 10, 100... plus 2 and 5 when the range is short. */
  function logTicks(lo, hi) {
    const first = Math.floor(Math.log10(lo));
    // At least one power of ten from bottom to top, even for a flat line.
    const last = Math.max(first + 1, Math.ceil(Math.log10(hi)));
    const ticks = [];
    for (let p = first; p <= last; p++) {
      for (const m of last - first <= 2 ? [1, 2, 5] : [1]) ticks.push(m * 10 ** p);
    }
    return ticks.filter((t) => t >= 10 ** first && t <= 10 ** last);
  }

  /* Month ticks for the time axis: first of each month, thinned to fit. */
  function monthTicks(t0, t1, width) {
    const ticks = [];
    const d = new Date(t0);
    let m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).getTime();
    while (m <= t1) {
      ticks.push(m);
      const n = new Date(m);
      m = Date.UTC(n.getUTCFullYear(), n.getUTCMonth() + 1, 1);
    }
    const every = Math.max(1, Math.ceil(ticks.length / Math.max(2, Math.floor(width / 70))));
    return ticks.filter((_, i) => i % every === 0);
  }

  function monthLabel(t, withYear) {
    return new Date(t).toLocaleDateString("en-US", { month: "short", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" });
  }

  let chartCount = 0;

  /*
    Shared frame for both charts: axes, gridlines, labels, the readout, the
    keyboard handling and the table of numbers.
      el          where to draw
      title       chart title (shown above it)
      yLabel      y axis title, with its unit
      points      [{ t (ms), date, values }] in time order
      yDomain     [lo, hi]; yTicks; yFormat(v)
      invert      true draws larger values lower (used for depth to water)
      log         true for a log scale
      drawData(x, y) returns the SVG for the data itself
      readout(point) text for one time step
      tableHead, tableRow(point) for the table of numbers
      describe    one sentence summary for screen readers
      note        a line under the chart (optional)
      controls    HTML of buttons above the chart (optional)
  */
  function chartFrame(el, cfg) {
    const n = ++chartCount;
    const width = Math.max(280, Math.min(720, Math.round(el.clientWidth || 360)));
    const height = 220;
    const m = { top: 12, right: 14, bottom: 30, left: 56 };
    const plotW = width - m.left - m.right;
    const plotH = height - m.top - m.bottom;
    const pts = cfg.points;
    const t0 = pts[0].t;
    const t1 = pts[pts.length - 1].t === t0 ? t0 + DAY_MS : pts[pts.length - 1].t;
    const [lo, hi] = cfg.yDomain;
    const x = (t) => m.left + ((t - t0) / (t1 - t0)) * plotW;
    const share = (v) => cfg.log ? (Math.log10(v) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo)) : (v - lo) / (hi - lo);
    const y = (v) => cfg.invert ? m.top + share(v) * plotH : m.top + plotH - share(v) * plotH;

    const yGrid = cfg.yTicks.map((v) => `<g><line x1="${m.left}" x2="${width - m.right}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="hub-chart__grid"/>` +
      `<text x="${m.left - 6}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end" class="hub-chart__tick">${esc(cfg.yFormat(v))}</text></g>`).join("");
    const months = monthTicks(t0, t1, plotW);
    const xTicks = months.map((t, i) => {
      // The year is written on the first tick and wherever the year changes.
      const withYear = i === 0 || new Date(t).getUTCFullYear() !== new Date(months[i - 1]).getUTCFullYear();
      return `<g><line x1="${x(t).toFixed(1)}" x2="${x(t).toFixed(1)}" y1="${m.top + plotH}" y2="${m.top + plotH + 4}" class="hub-chart__axis"/>` +
        `<text x="${x(t).toFixed(1)}" y="${m.top + plotH + 17}" text-anchor="middle" class="hub-chart__tick">${esc(monthLabel(t, withYear))}</text></g>`;
    }).join("");

    const svgId = `hub-chart-${n}`;
    el.innerHTML = `
      <figure class="hub-chart">
        <figcaption class="hub-chart__title">${esc(cfg.title)}</figcaption>
        ${cfg.controls || ""}
        <p class="hub-chart__ylabel" aria-hidden="true">${esc(cfg.yLabel)}</p>
        <div class="hub-chart__plot" tabindex="0" role="group" aria-label="${esc(cfg.title)}: chart readout" aria-describedby="${svgId}-hint">
          <svg viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-labelledby="${svgId}-desc" preserveAspectRatio="xMidYMid meet">
            <title id="${svgId}-desc">${esc(cfg.describe)}</title>
            ${yGrid}
            <line x1="${m.left}" x2="${width - m.right}" y1="${m.top + plotH}" y2="${m.top + plotH}" class="hub-chart__axis"/>
            ${xTicks}
            ${cfg.drawData(x, y, { top: m.top, bottom: m.top + plotH })}
            <line class="hub-chart__cursor" x1="0" x2="0" y1="${m.top}" y2="${m.top + plotH}" visibility="hidden"/>
            <circle class="hub-chart__dot" r="4.5" cx="0" cy="0" visibility="hidden"/>
          </svg>
        </div>
        <p class="hub-chart__readout" aria-hidden="true"></p>
        <p class="visually-hidden" aria-live="polite"></p>
        <p class="hub-chart__hint" id="${svgId}-hint">To read the chart by keyboard, select it and use the left and right arrow keys; Home and End go to the first and last ${esc(cfg.step || "day")}.</p>
        ${cfg.note ? `<p class="hub-chart__note">${esc(cfg.note)}</p>` : ""}
        <details class="hub-chart__data">
          <summary>Show the numbers as a table</summary>
          <div class="hub-table-wrap hub-table-wrap--short" role="region" aria-labelledby="${svgId}-cap" tabindex="0">
            <table class="hub-table">
              <caption id="${svgId}-cap">${esc(cfg.title)}, newest first</caption>
              <thead><tr>${cfg.tableHead.map((h, i) => `<th scope="col"${i ? ' class="num"' : ""}>${esc(h)}</th>`).join("")}</tr></thead>
              <tbody>${pts.slice().reverse().map((p) => `<tr>${cfg.tableRow(p).map((c, i) => i === 0
                ? `<th scope="row">${esc(c)}</th>`
                : `<td class="num${c === NA ? " na" : ""}">${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody>
            </table>
          </div>
        </details>
      </figure>`;

    const plot = el.querySelector(".hub-chart__plot");
    const svg = plot.querySelector("svg");
    const cursor = svg.querySelector(".hub-chart__cursor");
    const dot = svg.querySelector(".hub-chart__dot");
    const readoutEl = el.querySelector(".hub-chart__readout");
    const liveEl = el.querySelector("[aria-live]");
    let index = pts.length - 1;

    // Show one time step: move the cursor line and dot, and write the readout.
    function show(i, speak) {
      index = Math.max(0, Math.min(pts.length - 1, i));
      const p = pts[index];
      const xPos = x(p.t).toFixed(1);
      cursor.setAttribute("x1", xPos);
      cursor.setAttribute("x2", xPos);
      cursor.setAttribute("visibility", "visible");
      const v = cfg.dotValue ? cfg.dotValue(p) : null;
      if (isMissing(v) || (cfg.log && v <= 0)) {
        dot.setAttribute("visibility", "hidden");
      } else {
        dot.setAttribute("cx", xPos);
        dot.setAttribute("cy", y(v).toFixed(1));
        dot.setAttribute("visibility", "visible");
      }
      const text = cfg.readout(p);
      readoutEl.textContent = text;
      if (speak) liveEl.textContent = text;
    }

    plot.addEventListener("keydown", (event) => {
      const moves = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: -1, ArrowUp: 1, PageDown: -30, PageUp: 30 };
      if (event.key in moves) show(index + moves[event.key], true);
      else if (event.key === "Home") show(0, true);
      else if (event.key === "End") show(pts.length - 1, true);
      else return;
      event.preventDefault();
    });
    // Pointer: follow the nearest time step. Only the cursor moves.
    svg.addEventListener("pointermove", (event) => {
      const box = svg.getBoundingClientRect();
      const px = ((event.clientX - box.left) / box.width) * width;
      const t = t0 + ((px - m.left) / plotW) * (t1 - t0);
      let best = 0;
      let bestGap = Infinity;
      for (let i = 0; i < pts.length; i++) {
        const gap = Math.abs(pts[i].t - t);
        if (gap < bestGap) { bestGap = gap; best = i; }
      }
      if (best !== index || cursor.getAttribute("visibility") === "hidden") show(best, false);
    });
    show(index, false);
    return { show };
  }

  /* Split a list of [x, y] (y may be null) into an SVG path with gaps. */
  function pathWithGaps(coords) {
    let d = "";
    let pen = false;
    for (const [px, py] of coords) {
      if (py === null) { pen = false; continue; }
      d += `${pen ? "L" : "M"}${px.toFixed(1)} ${py.toFixed(1)}`;
      pen = true;
    }
    return d;
  }

  /*
    lineChart(el, options): one history series, such as percent full or
    depth to water.
      series     [[YYYY-MM-DD, value], ...] (value may be null)
      title, yLabel, unit ("cfs", "ft", "%"), valueText(v)
      invert     larger values drawn lower, with a note saying so
      allowLog   offer a "log scale" button (for streamflow)
      note       a line under the chart
  */
  function lineChart(el, options) {
    const points = (options.series || [])
      .filter((p) => Array.isArray(p) && p.length >= 2 && !Number.isNaN(toTime(p[0])))
      .map(([date, value]) => ({ t: toTime(date), date, value: isMissing(value) ? null : Number(value) }))
      .sort((a, b) => a.t - b.t);
    const values = points.map((p) => p.value).filter((v) => v !== null);
    if (points.length < 2 || values.length < 2) {
      el.innerHTML = emptyHtml("History chart not available.", "There are not enough readings to draw a chart for this record yet.");
      return;
    }
    const valueText = options.valueText || ((v) => withUnit(v, options.unit));
    // A log scale needs values above zero; offer it only when there are some.
    const allowLog = !!options.allowLog && values.some((v) => v > 0);
    let useLog = false;

    function draw() {
      const usable = useLog ? values.filter((v) => v > 0) : values;
      let lo = Math.min(...usable);
      let hi = Math.max(...usable);
      let ticks;
      if (useLog) {
        ticks = logTicks(lo, hi);
        lo = ticks[0];
        hi = ticks[ticks.length - 1];
      } else {
        ticks = niceTicks(lo, hi, 4);
        lo = ticks[0];
        hi = ticks[ticks.length - 1];
      }
      const first = points.find((p) => p.value !== null);
      const last = points.slice().reverse().find((p) => p.value !== null);
      const minV = Math.min(...values);
      const maxV = Math.max(...values);
      const describe = `${options.title}. From ${dateText(first.date)} to ${dateText(last.date)}. ` +
        `First reading ${valueText(first.value)}, latest ${valueText(last.value)}, lowest value ${valueText(minV)}, highest value ${valueText(maxV)}.` +
        (options.invert ? " The vertical scale is flipped so that up means higher water." : "");
      const controls = allowLog
        ? `<div class="hub-chart__controls"><button type="button" class="button button--secondary hub-small-button" aria-pressed="${useLog}">Log scale</button></div>`
        : "";
      chartFrame(el, {
        title: options.title,
        yLabel: options.yLabel + (useLog ? " (log scale)" : ""),
        points,
        yDomain: [lo, hi],
        yTicks: ticks,
        yFormat: (v) => number(v),
        invert: !!options.invert,
        log: useLog,
        describe,
        note: options.note || null,
        controls,
        drawData: (x, y) => {
          const d = pathWithGaps(points.map((p) => [x(p.t), p.value === null || (useLog && p.value <= 0) ? null : y(p.value)]));
          return `<path d="${d}" class="hub-chart__line"/>`;
        },
        dotValue: (p) => p.value,
        readout: (p) => `${dateText(p.date)}: ${valueText(p.value)}`,
        tableHead: ["Date", `${options.tableLabel || options.yLabel}`],
        tableRow: (p) => [dateText(p.date), isMissing(p.value) ? NA : number(p.value)],
      });
      const toggle = el.querySelector(".hub-chart__controls button");
      if (toggle) {
        toggle.addEventListener("click", () => {
          useLog = !useLog;
          draw();
          const again = el.querySelector(".hub-chart__controls button");
          if (again) again.focus();
          announce(useLog ? "Chart shows a log scale." : "Chart shows a normal scale.");
        });
      }
    }
    draw();
  }

  /*
    bandChart(el, options): shares of an area over time, drawn as stacked
    bands (used for the statewide drought chart).
      rows    [{ date, values: { key: percent } }] in any order
      bands   [{ key, label, color }] from the least to the most severe
      title, yLabel, step ("week")
    Each band is drawn from 0 up to its share plus all worse shares, the
    way the U.S. Drought Monitor draws its time series.
  */
  function bandChart(el, options) {
    const points = (options.rows || [])
      .filter((r) => r && !Number.isNaN(toTime(r.date)))
      .map((r) => ({ t: toTime(r.date), date: r.date, values: r.values }))
      .sort((a, b) => a.t - b.t);
    if (points.length < 2) {
      el.innerHTML = emptyHtml("Chart not available.", "There are not enough weeks of data to draw this chart yet.");
      return;
    }
    const bands = options.bands;
    // "From this band to the worst" for each week; null when a share is missing.
    const cumulative = (p, i) => {
      let sum = 0;
      for (const b of bands.slice(i)) {
        const v = p.values[b.key];
        if (isMissing(v)) return null;
        sum += v;
      }
      return sum;
    };
    const top = Math.max(...points.map((p) => cumulative(p, 0) || 0));
    const ticks = niceTicks(0, Math.min(100, Math.max(10, top)), 4).filter((t) => t <= 100);
    const total = (p) => cumulative(p, options.totalFrom || 0);
    const last = points[points.length - 1];
    const describe = `${options.title}. Weekly from ${dateText(points[0].date)} to ${dateText(last.date)}. ` +
      `${options.totalLabel}: ${percent(total(points[0]))} in the first week and ${percent(total(last))} in the latest week; ` +
      `highest ${percent(Math.max(...points.map((p) => total(p) || 0)))}.`;
    chartFrame(el, {
      title: options.title,
      yLabel: options.yLabel,
      points,
      yDomain: [0, ticks[ticks.length - 1]],
      yTicks: ticks,
      yFormat: (v) => `${number(v, 0)}%`,
      describe,
      step: options.step || "week",
      note: options.note || null,
      drawData: (x, y, { bottom }) => bands.map((band, i) => {
        // One filled shape per band, from the baseline up to its cumulative share.
        const tops = points.map((p) => [x(p.t), cumulative(p, i)]).filter(([, v]) => v !== null);
        if (!tops.length) return "";
        const line = tops.map(([px, v], j) => `${j ? "L" : "M"}${px.toFixed(1)} ${y(v).toFixed(1)}`).join("");
        const area = `${line}L${tops[tops.length - 1][0].toFixed(1)} ${bottom}L${tops[0][0].toFixed(1)} ${bottom}Z`;
        return `<path d="${area}" fill="${band.color}" stroke="${INK}" stroke-width="0.6" stroke-opacity="0.55"/>`;
      }).join(""),
      dotValue: (p) => total(p),
      readout: (p) => `${dateText(p.date)}: ` + bands.map((b) => `${b.label} ${percent(p.values[b.key])}`).join(", ") +
        `; ${options.totalLabel} ${percent(total(p))}`,
      tableHead: ["Map date", ...bands.map((b) => `${b.label} (%)`), `${options.totalLabel} (%)`],
      tableRow: (p) => [dateText(p.date), ...bands.map((b) => number(p.values[b.key], 1)), number(total(p), 1)],
    });
  }

  // ---- Maps -------------------------------------------------------------------------

  const MISSOURI = [[35.99, -95.78], [40.62, -89.09]];

  /* A Leaflet map from the shell (Hub.makeMap), with its basemap. */
  function makeMap(element) {
    const hub = window.Hub || {};
    if (typeof hub.makeMap === "function") return hub.makeMap(element, {});
    // Fallback for pages without the shell: mapview.js's own function.
    return window.makeMap(element, {});
  }

  /*
    pointLayer(map, records, options): one marker per record.
      latlng(r)  [lat, lon], or null to leave the record off the map
      icon(r, selected)  SVG for a shaped symbol (drawn as HTML markers), or
      circle(r, selected) Leaflet path style for a circle (radius in pixels)
      popup(r)   HTML for the popup that opens when the marker is clicked
      onSelect(id)
    Returns { show(idSet), select(id), reveal(id) }.
  */
  function pointLayer(map, records, options) {
    const group = L.layerGroup().addTo(map);
    const markers = new Map();
    let selected = null;
    for (const r of records) {
      const ll = options.latlng(r);
      if (!ll) continue;
      const rid = String(options.id(r));
      let marker;
      if (options.circle) {
        marker = L.circleMarker(ll, { ...options.circle(r, false), bubblingMouseEvents: false });
      } else {
        marker = L.marker(ll, { icon: divIcon(options.icon(r, false)), keyboard: false, title: options.title ? options.title(r) : "", riseOnHover: true });
      }
      marker.bindPopup(() => options.popup(r), { autoPan: false, closeButton: true });
      marker.on("click", () => options.onSelect(rid, "map"));
      marker.addTo(group);
      markers.set(rid, { marker, record: r });
    }

    function divIcon(svg) {
      const px = Number((svg.match(/width="(\d+)"/) || [0, 20])[1]);
      return L.divIcon({ html: svg, className: "map-symbol hub-symbol", iconSize: [px, px], iconAnchor: [px / 2, px / 2], popupAnchor: [0, -px / 2] });
    }

    function style(entry, on) {
      if (options.circle) {
        entry.marker.setStyle(options.circle(entry.record, on));
        // Only a circle that is on the map (not hidden by a filter) can be raised.
        if (on && group.hasLayer(entry.marker)) entry.marker.bringToFront();
      } else {
        entry.marker.setIcon(divIcon(options.icon(entry.record, on)));
        entry.marker.setZIndexOffset(on ? 1000 : 0);
      }
    }

    return {
      /* Show only these records (the rest stay hidden until filters change). */
      show(ids) {
        for (const [rid, entry] of markers) {
          const want = ids.has(rid);
          const has = group.hasLayer(entry.marker);
          if (want && !has) group.addLayer(entry.marker);
          else if (!want && has) group.removeLayer(entry.marker);
        }
      },
      select(rid) {
        const next = rid === null || rid === undefined ? null : String(rid);
        if (selected && markers.has(selected)) style(markers.get(selected), false);
        selected = next;
        if (selected && markers.has(selected)) style(markers.get(selected), true);
      },
      /* Pan (without animation) so the record is in view; do nothing if it already is. */
      reveal(rid) {
        const entry = markers.get(String(rid));
        if (!entry) return;
        const ll = entry.marker.getLatLng();
        if (!map.getBounds().pad(-0.05).contains(ll)) map.panTo(ll, { animate: false });
      },
      has(rid) { return markers.has(String(rid)); },
    };
  }

  /*
    areaLayer(map, geojson, options): one shape per feature (counties).
      id(feature), style(feature, selected, dimmed), popup(feature), onSelect(id)
    Shapes left out by a filter are dimmed, not removed, so the state keeps
    its outline. Returns { show(idSet), select(id), reveal(id) }.
  */
  function areaLayer(map, geojson, options) {
    const shapes = new Map();
    let selected = null;
    let shown = null;
    const layer = L.geoJSON(geojson, {
      style: (f) => options.style(f, false, false),
      onEachFeature: (f, lyr) => {
        const rid = String(options.id(f));
        shapes.set(rid, { layer: lyr, feature: f });
        lyr.bindPopup(() => options.popup(f), { autoPan: false });
        lyr.on("click", () => options.onSelect(rid, "map"));
      },
    }).addTo(map);
    const restyle = (rid) => {
      const entry = shapes.get(rid);
      if (!entry) return;
      entry.layer.setStyle(options.style(entry.feature, rid === selected, shown !== null && !shown.has(rid)));
      if (rid === selected) entry.layer.bringToFront();
    };
    return {
      show(ids) {
        shown = ids;
        for (const rid of shapes.keys()) restyle(rid);
      },
      select(rid) {
        const prev = selected;
        selected = rid === null || rid === undefined ? null : String(rid);
        if (prev) restyle(prev);
        if (selected) restyle(selected);
      },
      reveal(rid) {
        const entry = shapes.get(String(rid));
        if (!entry) return;
        const box = entry.layer.getBounds();
        if (!map.getBounds().contains(box)) map.panTo(box.getCenter(), { animate: false });
      },
      has(rid) { return shapes.has(String(rid)); },
      bounds() { return layer.getBounds(); },
    };
  }

  // ---- Explorer: one map + table + details tab ----------------------------------------

  /*
    explorer(container, config) builds a whole data tab:
      heading and one-sentence description, a summary line, filters,
      a map, a details panel and a table. The map and the table show the
      same records; choosing one in either selects it in both.

    config:
      id, title, intro           the tab's id, heading and description
      noun                       { one, many } ("lake", "lakes")
      loadingText                shown while the data load
      mapLabel                   the map's accessible name
      legendHtml                 legend under the map (built with HubUI.legend)
      filters                    [{ key, label, allLabel, value(r), missingLabel }]
      search                     { label, hint, text(r) } or null
      columns, sort              for the table
      caption                    the table's name
      emptyDetails               HTML for the details panel before a selection
      details(r, body)           fill the details panel for a record; returns its title
      buildLayer(map, records, onSelect)  returns a pointLayer or areaLayer
    Returns { setData(records, summaryHtml), fail(html), params(p), shown(), extraEl }.
  */
  function explorer(container, config) {
    const id = config.id;
    container.innerHTML = `
      <div class="hub-view" aria-busy="true">
        <div class="hub-head">
          <h2 id="${id}-title" tabindex="-1">${esc(config.title)}</h2>
          <p class="hub-intro">${esc(config.intro)}</p>
        </div>
        <div class="panel hub-summary" id="${id}-summary">${loadingHtml(config.loadingText, 2)}</div>
        <div class="hub-grid">
          <section class="panel hub-filters" aria-labelledby="${id}-filters-title">
            <h3 class="hub-panel-title" id="${id}-filters-title">Filter ${esc(config.noun.many)}</h3>
            <div class="hub-filter-fields">${loadingHtml("Loading filters", 2)}</div>
            <p class="hub-count" role="status"></p>
            <button type="button" class="button button--secondary hub-clear" hidden>Clear filters</button>
          </section>
          <section class="panel panel--map hub-mapbox" aria-labelledby="${id}-map-title">
            <h3 class="visually-hidden" id="${id}-map-title">Map of ${esc(config.noun.many)}</h3>
            <div class="hub-map" id="${id}-map" role="region" aria-label="${esc(config.mapLabel)}"></div>
            ${config.legendHtml}
          </section>
          <section class="panel hub-details" aria-labelledby="${id}-details-title">
            <h3 class="hub-panel-title" id="${id}-details-title" tabindex="-1">Details</h3>
            <div class="hub-details__body">${config.emptyDetails}</div>
          </section>
        </div>
        <section class="panel hub-tablebox" aria-labelledby="${id}-table-title">
          <h3 class="hub-panel-title" id="${id}-table-title">${esc(config.tableTitle || config.caption)}</h3>
          <div class="hub-table-slot">${loadingHtml(`Loading ${config.noun.many}`, 4)}</div>
        </section>
        <div class="hub-extra"></div>
      </div>`;

    const view = container.querySelector(".hub-view");
    const summaryEl = container.querySelector(".hub-summary");
    const fieldsEl = container.querySelector(".hub-filter-fields");
    const countEl = container.querySelector(".hub-count");
    const clearButton = container.querySelector(".hub-clear");
    const mapEl = container.querySelector(".hub-map");
    const detailsTitle = container.querySelector(`#${id}-details-title`);
    const detailsBody = container.querySelector(".hub-details__body");
    const tableSlot = container.querySelector(".hub-table-slot");

    const state = { records: [], byId: new Map(), filters: {}, search: "", selected: null, pending: null, ready: false, token: 0 };
    let tbl = null;
    let layer = null;

    // The map is made right away so its basemap can start loading. If the
    // tab is hidden now, shown() fits it to Missouri once it is visible.
    const map = makeMap(mapEl);
    let fitted = mapEl.clientWidth > 0;

    function matches(r) {
      for (const f of config.filters) {
        const want = state.filters[f.key];
        if (!want) continue;
        const have = f.value(r);
        if (want === "__none__" ? !isMissing(have) : String(have) !== want) return false;
      }
      if (config.search && state.search) {
        const words = state.search.toLowerCase().split(/\s+/).filter(Boolean);
        const text = config.search.text(r).toLowerCase();
        if (!words.every((w) => text.includes(w))) return false;
      }
      return true;
    }

    function applyFilters() {
      const shown = state.records.filter(matches);
      tbl.setRows(shown);
      tbl.select(state.selected);
      layer.show(new Set(shown.map((r) => String(r.id))));
      const total = state.records.length;
      countEl.textContent = shown.length === total
        ? `Showing all ${plural(total, config.noun.one, config.noun.many)}.`
        : `Showing ${shown.length.toLocaleString("en-US")} of ${plural(total, config.noun.one, config.noun.many)}.`;
      const any = Object.values(state.filters).some(Boolean) || !!state.search;
      clearButton.hidden = !any;
    }

    function buildFilters() {
      fieldsEl.innerHTML = "";
      for (const f of config.filters) {
        const counts = new Map();
        let missing = 0;
        for (const r of state.records) {
          const v = f.value(r);
          if (isMissing(v)) missing++;
          else counts.set(String(v), (counts.get(String(v)) || 0) + 1);
        }
        const opts = [...counts.entries()]
          .sort((a, b) => (f.order ? f.order(a[0]) - f.order(b[0]) : 0) || a[0].localeCompare(b[0], "en-US", { numeric: true }))
          .map(([value, count]) => ({ value, label: `${f.optionLabel ? f.optionLabel(value) : value}, ${plural(count, config.noun.one, config.noun.many)}` }));
        if (missing && counts.size) opts.push({ value: "__none__", label: `${f.missingLabel || "Not available"}, ${plural(missing, config.noun.one, config.noun.many)}` });
        const unavailable = counts.size === 0;
        fieldsEl.appendChild(filterSelect({
          id: `${id}-filter-${f.key}`,
          label: f.label,
          allLabel: f.allLabel,
          options: opts,
          disabled: unavailable,
          hint: unavailable ? `${f.label}: not available yet in the published data.` : (f.hint || null),
          onChange: (value) => { state.filters[f.key] = value; applyFilters(); },
        }));
      }
      if (config.search) {
        fieldsEl.appendChild(searchBox({
          id: `${id}-search`,
          label: config.search.label,
          hint: config.search.hint,
          onInput: (value) => { state.search = value.trim(); applyFilters(); },
        }));
      }
    }

    clearButton.addEventListener("click", () => {
      state.filters = {};
      state.search = "";
      for (const s of fieldsEl.querySelectorAll("select")) s.value = "";
      for (const s of fieldsEl.querySelectorAll("input")) s.value = "";
      applyFilters();
      const first = fieldsEl.querySelector("select:not([disabled]), input");
      if (first) first.focus();
    });

    /* Select a record. from: "table", "map" or "address" (a bookmarked link). */
    function select(rid, from) {
      if (!state.ready) { state.pending = rid; return; }
      if (rid === null || rid === undefined || rid === "") return;
      const key = String(rid);
      const record = state.byId.get(key);
      if (!record) {
        detailsTitle.textContent = "Details";
        detailsBody.innerHTML = emptyHtml(`No ${config.noun.one} has the ID "${key}".`,
          `The link may be out of date. Choose a ${config.noun.one} from the map or the table.`);
        return;
      }
      state.selected = key;
      tbl.select(key, { scroll: from !== "table" });
      layer.select(key);
      if (from !== "map") layer.reveal(key);
      const token = ++state.token;
      const title = config.details(record, detailsBody, () => token === state.token);
      detailsTitle.textContent = title;
      if (from !== "address") setAddress(id, { id: key });
      if (from === "map") announce(`${title} selected. Its details are shown with the map, and its row is marked in the table.`);
      else if (from === "table") announce(`${title} selected. Details are shown next to the map.`);
      if (!matches(record)) {
        detailsBody.insertAdjacentHTML("afterbegin", `<p class="hub-note">This ${esc(config.noun.one)} is hidden by the current filters.</p>`);
      }
    }

    function onSelect(rid, from) {
      select(rid, from || "table");
    }

    return {
      map,
      extraEl: container.querySelector(".hub-extra"),
      summaryEl,
      /* The data arrived: draw the filters, the map layer and the table. */
      setData(records, summaryHtml) {
        state.records = records;
        state.byId = new Map(records.map((r) => [String(r.id), r]));
        summaryEl.innerHTML = summaryHtml;
        buildFilters();
        layer = config.buildLayer(map, records, (rid) => onSelect(rid, "map"));
        tableSlot.innerHTML = "";
        tbl = table(tableSlot, {
          id: `${id}-table`,
          caption: config.caption,
          noun: config.noun,
          columns: config.columns,
          sort: config.sort,
          rowId: (r) => r.id,
          total: () => state.records.length,
          onSelect: (rid) => onSelect(rid, "table"),
          emptyHtml: () => state.records.length
            ? `${emptyHtml(`No ${config.noun.many} match these filters.`, `Choose "All" in a filter, clear the search, or use Clear filters to see every ${config.noun.one}.`)}`
            : emptyHtml(`No ${config.noun.many} are in the published data.`, "The nightly data refresh may not have run yet. The other tabs still work."),
        });
        state.ready = true;
        applyFilters();
        view.setAttribute("aria-busy", "false");
        if (state.pending) {
          const pending = state.pending;
          state.pending = null;
          select(pending, "address");
        }
      },
      /* The main data file is missing: say so, and say what still works. */
      fail(html) {
        summaryEl.innerHTML = html;
        fieldsEl.innerHTML = `<p class="help">Filters appear when the data are available.</p>`;
        tableSlot.innerHTML = html;
        state.ready = false;
        view.setAttribute("aria-busy", "false");
      },
      /* A new address (#/<tab>?id=...) for this tab. */
      params(p) {
        const rid = param(p, "id");
        if (rid && rid !== state.selected) select(rid, "address");
      },
      /* The tab became visible: let the map measure itself (once per size change). */
      shown() {
        map.invalidateSize({ animate: false, pan: false });
        if (!fitted && mapEl.clientWidth > 0) {
          map.fitBounds(MISSOURI, { animate: false });
          fitted = true;
          if (state.selected && layer) layer.reveal(state.selected);
        }
      },
    };
  }

  // ---- Shared summaries (used by Overview and by each tab, so the numbers match) ----

  /* Counts of streamgages by flow condition (active gages only). */
  function flowCounts(features) {
    const active = features.filter((f) => f.properties.active !== false);
    const counts = new Map(FLOW_CLASSES.map((c) => [c.name, 0]));
    let unranked = 0;
    for (const f of active) {
      const c = f.properties.percentile_class;
      if (counts.has(c)) counts.set(c, counts.get(c) + 1);
      else unranked++;
    }
    return { total: active.length, counts, unranked, ranked: active.length - unranked };
  }

  /* Counts of observation wells by 30-day trend. */
  function trendCounts(features) {
    const counts = new Map(TRENDS.map((t) => [t.name, 0]));
    for (const f of features) {
      const name = trendScale.of(f.properties.trend).name;
      counts.set(name, counts.get(name) + 1);
    }
    return { total: features.length, counts };
  }

  /*
    One county's drought numbers. Uses the published fields; where an
    older file lacks them, works them out from the cumulative shares the
    file has always had (none, d0 ... d4), by the same rule the contract
    gives: the category alone with the largest share among D0 to D4, ties
    going to the worse category.
  */
  function countyDrought(rec) {
    if (!rec) return null;
    const cum = ["d0", "d1", "d2", "d3", "d4"].map((k) => rec[k]);
    const alone = ["d0", "d1", "d2", "d3", "d4"].map((k, i) => {
      if (!isMissing(rec[`cat_${k}`])) return rec[`cat_${k}`];
      if (isMissing(cum[i])) return null;
      return Math.max(0, Math.round((cum[i] - (i < 4 ? cum[i + 1] || 0 : 0)) * 100) / 100);
    });
    let dmClass = rec.dm_class;
    if (isMissing(dmClass) && alone.every((v) => !isMissing(v))) {
      dmClass = -1;
      let best = 0;
      alone.forEach((v, i) => { if (v > 0 && v >= best) { best = v; dmClass = i; } });
    }
    return {
      none: !isMissing(rec.cat_none) ? rec.cat_none : rec.none,
      d0: alone[0], d1: alone[1], d2: alone[2], d3: alone[3], d4: alone[4],
      d1_d4: !isMissing(rec.d1_d4_pct) ? rec.d1_d4_pct : rec.d1,
      dm_class: isMissing(dmClass) ? null : dmClass,
    };
  }

  /*
    Missouri's statewide drought from drought_state.json: the latest week
    and the weeks 4 and 52 before it. Each share is "D1 to D4": the
    percent of Missouri's area in moderate drought or worse.
  */
  function droughtStatewide(stateFile) {
    const weeks = ((stateFile && stateFile.data) || []).filter((w) => w && w.map_date)
      .slice().sort((a, b) => a.map_date.localeCompare(b.map_date));
    const d1to4 = (w) => {
      if (!w) return null;
      const parts = ["d1", "d2", "d3", "d4"].map((k) => w[k]);
      return parts.some(isMissing) ? null : Math.round(parts.reduce((a, b) => a + b, 0) * 10) / 10;
    };
    const latest = weeks[weeks.length - 1] || null;
    const back = (n) => (latest ? weeks.find((w) => w.map_date === daysBefore(latest.map_date, n * 7)) || null : null);
    const week4 = back(4);
    const week52 = back(52);
    return {
      weeks,
      latest: { date: latest ? latest.map_date : null, value: d1to4(latest) },
      week4: { date: week4 ? week4.map_date : null, value: d1to4(week4) },
      week52: { date: week52 ? week52.map_date : null, value: d1to4(week52) },
    };
  }

  /* County counts from drought_by_county.json: how many have any area in
     D1 to D4, and how many got worse or better over 4 weeks. */
  function droughtCounties(countyFile) {
    const records = Object.values((countyFile && countyFile.data) || {});
    const withDrought = records.filter((r) => { const d = countyDrought(r); return d && !isMissing(d.d1_d4) && d.d1_d4 > 0; }).length;
    const hasTrend = records.some((r) => !isMissing(r.trend_4wk));
    return {
      total: records.length,
      withDrought,
      worse: hasTrend ? records.filter((r) => r.trend_4wk === "Worse").length : null,
      better: hasTrend ? records.filter((r) => r.trend_4wk === "Better").length : null,
      mapDate: (records.find((r) => r.map_date) || {}).map_date || fileDate(countyFile),
    };
  }

  /*
    The headline sentence and the row of numbers for each topic. Overview
    and each tab both use these, so the same numbers always read the same.
    Each returns { lead, items } for statRow (or null when the data are missing).
  */
  const summaries = {
    /* Lakes, from the Statewide row of lake_groups.json. keys: which lookbacks to show. */
    lakes(groupsFile, keys = ["1wk", "1mo", "1yr"]) {
      const group = ((groupsFile && groupsFile.data) || []).find((g) => g && g.group_type === "Statewide");
      if (!group) return null;
      return {
        group,
        lead: isMissing(group.pct_full) ? "The statewide percent full is not available." : `Lakes statewide are ${percent(group.pct_full)} full.`,
        items: [
          { label: "Today", value: percent(group.pct_full), note: dateText(group.as_of) },
          ...keys.map((k) => {
            const lb = LOOKBACKS.find((l) => l.key === k);
            return { label: lb.label, value: percent(group[`lb_${k}`]), note: dateText(daysBefore(group.as_of, lb.days)) };
          }),
          { label: "Lakes counted", value: isMissing(group.lakes_counted) ? NA : `${group.lakes_counted} of ${group.lakes_total}` },
        ],
      };
    },
    /* Streamflow: active gages by flow condition. */
    streamflow(gageFile) {
      if (!gageFile || !Array.isArray(gageFile.features)) return null;
      const c = flowCounts(gageFile.features);
      return {
        counts: c,
        lead: `${c.counts.get("Normal").toLocaleString("en-US")} of ${plural(c.ranked, "ranked streamgage", "ranked streamgages")} are flowing in the normal range for this time of year.`,
        items: [
          ...FLOW_CLASSES.map((k) => ({ symbol: symbol(k.shape, k.color, { size: 16 }), label: k.name, value: String(c.counts.get(k.name)) })),
          { symbol: symbol(FLOW_UNRANKED.shape, FLOW_UNRANKED.color, { size: 16 }), label: "Not ranked", value: String(c.unranked) },
        ],
      };
    },
    /* Groundwater: wells by 30-day trend. */
    groundwater(wellFile) {
      if (!wellFile || !Array.isArray(wellFile.features)) return null;
      const c = trendCounts(wellFile.features);
      return {
        counts: c,
        lead: `Water levels are rising at ${c.counts.get("Rising").toLocaleString("en-US")} of ${plural(c.total, "observation well", "observation wells")} over the last 30 days.`,
        items: TRENDS.map((t) => ({ symbol: symbol(t.shape, t.color, { size: 16 }), label: t.name, value: String(c.counts.get(t.name)) })),
      };
    },
    /* Drought: counties with any D1 to D4, and the statewide share over time. */
    drought(countyFile, stateFile) {
      if (!countyFile || !countyFile.data) return null;
      const counties = droughtCounties(countyFile);
      const state = droughtStatewide(stateFile);
      return {
        counties,
        state,
        lead: `${counties.withDrought} of ${counties.total} Missouri counties have some area in moderate drought or worse (D1 to D4).`,
        items: [
          { label: "Missouri's area in D1 to D4", value: percent(state.latest.value), note: dateText(state.latest.date) },
          { label: "4 weeks earlier", value: percent(state.week4.value), note: dateText(state.week4.date) },
          { label: "1 year earlier", value: percent(state.week52.value), note: dateText(state.week52.date) },
          { label: "Counties worse over 4 weeks", value: isMissing(counties.worse) ? NA : String(counties.worse) },
          { label: "Counties better", value: isMissing(counties.better) ? NA : String(counties.better) },
        ],
      };
    },
  };

  window.HubUI = {
    NA, isMissing, number, percent, withUnit, signed, dateText, daysBefore, plural, textHtml, ordinal, statusHtml, LOOKBACKS,
    load, fileDate, fileSource, announce, setAddress, param,
    symbol, swatch, legend, lakeScale, flowScale, trendScale, droughtScale,
    asOf, statRow, facts, loadingHtml, emptyHtml,
    table, filterSelect, searchBox, lineChart, bandChart,
    pointLayer, areaLayer, explorer, MISSOURI,
    flowCounts, trendCounts, countyDrought, droughtStatewide, droughtCounties, summaries,
  };
  // The shell lists the building blocks as Hub.ui.
  window.Hub = window.Hub || {};
  window.Hub.views = window.Hub.views || {};
  window.Hub.ui = window.HubUI;
})();
