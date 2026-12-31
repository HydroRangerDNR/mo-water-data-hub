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
                   and the tables, so all three always agree. Every scale
                   has a cue besides color: shapes, the lake "fill level"
                   circle (lakeGlyph) and the drought hatching.
    Lookbacks      the 1 week to 1 year lookbacks and the date each one
                   describes (data date minus 7, 30, 91, 182 or 365 days).
    headHtml       a tab's head, the same on every tab and like the
                   Overview's plate: the title, a serif italic subtitle
                   that says what the tab shows and the date of its data,
                   and a navy rule under them.
    asOf, statRow  the "data as of" date line and a ruled row of numbers;
                   summaryLoading, a placeholder of the same shape.
    mapKey         the map key that counts: a ruled table of the map's
                   classes, each with its symbol, its range and how many
                   records are in it (the Overview's "Explanation" key).
    frameTicks     the degrees of latitude and longitude printed in the
                   band of a map's double navy frame.
    table          a sortable table where a row can be selected. Column
                   headers are buttons; the rows are one Tab stop, moved
                   with the arrow keys; Enter or a click selects the record.
                   "Download table (CSV)" saves the rows shown.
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

  /* A color token from style.css (for example token("navy")), for the few
     places that need a color as a value rather than a CSS rule: Leaflet
     draws map shapes with colors passed in code. Reading the token keeps
     style.css the one place each color is defined. */
  function token(name, fallback = "#1E3A62") {
    const value = getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
    return value || fallback;
  }

  /* "December 22, 2026", the long form used in a tab's serif subtitle. */
  const longDate = (iso) => dateText(iso, { month: "long", day: "numeric", year: "numeric" });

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
     a true minus sign, which screen readers read as "minus". The value is
     rounded first, so a change too small to show reads "0.0", never
     "+0.0" or "−0.0". */
  function signed(value, digits = 2, unit = "") {
    if (isMissing(value)) return NA;
    const rounded = Number(value.toFixed(digits));
    const sign = rounded > 0 ? "+" : rounded < 0 ? "−" : "";
    return `${sign}${number(Math.abs(rounded), digits)}${unit ? " " + unit : ""}`;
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

  /*
    The date a lookback value describes. The nightly job takes each lookback
    as the reading nearest to (data date minus N days), so that target date
    is what every lookback number is labelled with.
  */
  function lookbackDate(dataDate, lb) {
    return daysBefore(dataDate, lb.days);
  }

  /* "Dec 13", with the year added when it differs from the data date's
     ("Dec 20, 2025"), for column headers where space is short. */
  function shortDate(iso, refIso) {
    if (isMissing(iso)) return NA;
    const sameYear = !isMissing(refIso) && String(iso).slice(0, 4) === String(refIso).slice(0, 4);
    return dateText(iso, sameYear ? { month: "short", day: "numeric" } : undefined);
  }

  /* A lookback column header with its date: "1 wk ago (Dec 13)", or
     "1 wk ago (Dec 13), cfs" with a unit. Without a data date, just the
     lookback ("1 wk ago, cfs"). */
  function lookbackHeader(lb, dataDate, unit = "") {
    const when = lookbackDate(dataDate, lb);
    return `${lb.short}${when ? ` (${shortDate(when, dataDate)})` : ""}${unit ? `, ${unit}` : ""}`;
  }

  /* The lookback items for a details stat row: each value with its date.
     valueOf(lb) gives the text for one lookback. */
  function lookbackStats(dataDate, valueOf) {
    return LOOKBACKS.map((lb) => ({ label: lb.label, value: valueOf(lb), note: dateText(lookbackDate(dataDate, lb)) }));
  }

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
    // The selection ring: navy on paper, in the tokens' colors (style.css).
    // The maps add a gold disc behind it (the site's mark for "chosen").
    const ring = selected ? '<circle cx="10" cy="10" r="11.5" style="fill:var(--panel);stroke:var(--navy)" fill-opacity="0.85" stroke-width="2.5"/>' : "";
    const dash = dashed ? ' stroke-dasharray="2 1.5"' : "";
    const box = selected ? "-3 -3 26 26" : "0 0 20 20";
    const px = selected ? Math.round(size * 1.3) : size;
    return `<svg viewBox="${box}" width="${px}" height="${px}" aria-hidden="true" focusable="false">${ring}` +
      `<g fill="${fill}" stroke="${INK}" stroke-width="1.4"${dash}>${SHAPES[shape] || SHAPES.circle}</g></svg>`;
  }

  /* A filled square swatch (for drought categories and bars). fill may be a
     color or a pattern reference such as "url(#hub-dm-2)". */
  function swatch(color, fill = color) {
    return `<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><rect x="1.5" y="1.5" width="17" height="17" fill="${fill}" stroke="${INK}" stroke-width="1.2"/></svg>`;
  }

  // Lakes: percent of the conservation pool that is full. Brown (low) to
  // blue (high); this pairing stays distinct for the common kinds of color
  // blindness. The middle bin is a mid gray rather than near-white, so it
  // still shows on the light basemap. Color is never the only cue: each
  // lake's circle is filled with water up to its percent full (lakeGlyph).
  // Percent full stops at 100%: a lake with water in its flood pool reads
  // 100%, so the top class says that, and the Lakes tab shows how many
  // feet above the top of the conservation pool each lake is.
  const LAKE_BINS = [
    { below: 50, color: "#A6611A", label: "Under 50% full", sample: 35 },
    { below: 75, color: "#DFC27D", label: "50 to 75% full", sample: 62 },
    { below: 90, color: "#BDBDBD", label: "75 to 90% full", sample: 82 },
    { below: 99.95, color: "#92C5DE", label: "90 to 99% full", sample: 95 },
    { below: Infinity, color: "#0571B0", label: "At or above the top of the conservation pool", sample: 100 },
  ];

  /*
    One lake as a circle that is filled with water up to its percent full,
    like a gauge: the water's top edge is drawn as a dark line, so how full
    a lake is can be read without telling colors apart. The water takes its
    bin's color; the empty part is white. A lake without a reading is an
    empty circle with a dashed outline. diameter is in pixels; selected
    adds the navy selection ring used by every map.
  */
  function lakeGlyph(value, diameter, { selected = false } = {}) {
    const ring = selected ? 4.5 : 0;
    const pad = 1.5 + ring;
    const r = diameter / 2;
    const size = Math.ceil(diameter + pad * 2);
    const c = size / 2;
    const missing = isMissing(value);
    const share = missing ? 0 : Math.max(0, Math.min(1, value / 100));
    const color = lakeScale.color(value);
    let water = "";
    if (share >= 0.995) {
      water = `<circle cx="${c}" cy="${c}" r="${r}" fill="${color}"/>`;
    } else if (share > 0.005) {
      // The water is the part of the circle below the line y0 (a circular
      // segment): an arc from the left end of the line, round the bottom,
      // to its right end. It is the larger arc when the line is above the middle.
      const y0 = c + r - 2 * r * share;
      const dx = Math.sqrt(Math.max(0, r * r - (y0 - c) ** 2));
      const f = (v) => v.toFixed(2);
      water = `<path d="M${f(c - dx)} ${f(y0)} A${r} ${r} 0 ${share > 0.5 ? 1 : 0} 0 ${f(c + dx)} ${f(y0)} Z" fill="${color}"/>` +
        `<line x1="${f(c - dx)}" x2="${f(c + dx)}" y1="${f(y0)}" y2="${f(y0)}" stroke="${INK}" stroke-width="1.3"/>`;
    }
    const halo = selected ? `<circle cx="${c}" cy="${c}" r="${r + 3}" fill="none" style="stroke:var(--navy)" stroke-width="2.5"/>` : "";
    return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true" focusable="false">${halo}` +
      `<circle cx="${c}" cy="${c}" r="${r}" style="fill:var(--panel)"/>${water}` +
      `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${INK}" stroke-width="1.4"${missing ? ' stroke-dasharray="3 2"' : ""}/></svg>`;
  }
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
  // the category's name. "None" is the Drought Monitor's own word for no
  // drought area, used everywhere on the site.
  // On the map and in its legend each category also has its own hatching
  // (none, dots, sparse lines, dense lines, cross-hatching, dense
  // cross-hatching), getting denser as drought gets worse, so the map can
  // be read without telling colors apart.
  const DROUGHT = [
    { cls: -1, key: "none", code: "None", name: "None", color: "#FFFFFF" },
    { cls: 0, key: "d0", code: "D0", name: "Abnormally dry", color: "#FFFF00" },
    { cls: 1, key: "d1", code: "D1", name: "Moderate drought", color: "#FCD37F" },
    { cls: 2, key: "d2", code: "D2", name: "Severe drought", color: "#FFAA00" },
    { cls: 3, key: "d3", code: "D3", name: "Extreme drought", color: "#E60000" },
    { cls: 4, key: "d4", code: "D4", name: "Exceptional drought", color: "#730000" },
  ];
  // The hatching drawn over each category's color (SVG pattern contents,
  // in an 8 by 8 pixel tile). Lines are dark ink, white on the darkest red.
  const DROUGHT_HATCH = {
    0: `<circle cx="2" cy="2" r="1" fill="${INK}" fill-opacity="0.75"/><circle cx="6" cy="6" r="1" fill="${INK}" fill-opacity="0.75"/>`,
    1: `<path d="M-2 2 L2 -2 M0 8 L8 0 M6 10 L10 6" stroke="${INK}" stroke-opacity="0.7" stroke-width="1"/>`,
    2: `<path d="M-2 2 L2 -2 M0 8 L8 0 M6 10 L10 6 M-2 6 L6 -2 M2 10 L10 2" stroke="${INK}" stroke-opacity="0.75" stroke-width="1"/>`,
    3: `<path d="M-2 2 L2 -2 M0 8 L8 0 M6 10 L10 6 M-2 6 L2 10 M0 0 L8 8 M6 -2 L10 2" stroke="${INK}" stroke-opacity="0.8" stroke-width="1"/>`,
    4: `<path d="M-2 2 L2 -2 M0 8 L8 0 M6 10 L10 6 M-2 6 L6 -2 M2 10 L10 2 M-2 6 L2 10 M0 0 L8 8 M6 -2 L10 2 M2 -2 L10 6 M-2 2 L6 10" stroke="#fff" stroke-opacity="0.55" stroke-width="0.8"/>`,
  };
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
    /* The fill for a category: its hatched pattern (needs patternDefs() on
       the page), plain white for None, gray when not available. */
    fill(cls) {
      const c = this.of(cls);
      if (!c) return GRAY;
      return DROUGHT_HATCH[c.cls] ? `url(#hub-dm-${c.cls})` : c.color;
    },
    /* The SVG patterns, once per page section that uses fill(). They are
       drawn in a zero-size SVG (not display:none, which would stop
       browsers drawing the patterns). */
    patternDefs() {
      const patterns = DROUGHT.filter((c) => DROUGHT_HATCH[c.cls]).map((c) =>
        `<pattern id="hub-dm-${c.cls}" patternUnits="userSpaceOnUse" width="8" height="8"><rect width="8" height="8" fill="${c.color}"/>${DROUGHT_HATCH[c.cls]}</pattern>`).join("");
      return `<svg class="hub-defs" width="0" height="0" aria-hidden="true" focusable="false"><defs>${patterns}</defs></svg>`;
    },
    /* The category's swatch with its hatching, for the legend and table. */
    swatch(cls) {
      const c = this.of(cls);
      return swatch(c ? c.color : GRAY, this.fill(cls));
    },
  };

  /* A chart's legend: a list of symbols with their words. (Maps use the
     counting key, mapKey, instead.) */
  function legend(label, items) {
    const rows = items.map((item) => `<li>${item.symbol}<span>${esc(item.text)}</span></li>`).join("");
    return `<ul class="legend hub-legend" aria-label="${esc(label)}">${rows}</ul>`;
  }

  // ---- A plate's head -------------------------------------------------------------------

  /*
    The head of a plate, as HTML text, drawn by HubAtlas.plateHead
    (js/atlas.js): the plate number block (from the plate index), the
    title "Plate N. <title>, <data date>", the sentence under it, and an
    optional note at the right. Kept for the plates written before the
    atlas helpers (they build their page as one piece of HTML text).
      id        the plate's id (its view id); the title is #<id>-title (the
                shell moves focus there when the plate opens)
      title     what the plate shows, without its number or date
      subtitle  the sentence, written to run on into the data date
                ("Percent full of each lake's conservation pool, readings of")
      aside     optional short note at the right (HTML written by the
                plate's code, never data)
      no        the plate number; default: the plate index's number for id
                (About has none, and then no number block and no date in
                its title)
    The date is filled in by fillHeadDate once the data arrive. Until then
    a gray bar as wide as a long date holds its place in the title and in
    the sentence, so neither changes its line breaks when the date arrives.
  */
  function headHtml({ id, title, subtitle, aside = "", no }) {
    const atlas = window.HubAtlas;
    const plate = no !== undefined ? no : atlas.plateNo(id);
    const sentence = document.createElement("span");
    sentence.id = `${id}-subtitle`;
    sentence.className = "hub-subtitle-text";
    sentence.append(`${subtitle} `);
    const slot = document.createElement("span");
    slot.className = "hub-head__date";
    slot.innerHTML = '<span class="at-skeleton" style="width:9.5em"></span>';
    sentence.append(slot);
    const head = atlas.plateHead({ no: plate, title, sentence, dataDate: plate ? undefined : false, dateLabel: false, id });
    if (aside) {
      const note = document.createElement("p");
      note.className = "at-head__note";
      note.innerHTML = aside;
      let side = head.querySelector(".at-head__meta");
      if (!side) { side = document.createElement("div"); side.className = "at-head__meta"; head.append(side); }
      side.append(note);
    }
    return head.outerHTML;
  }

  /* Put the data date into a plate's head: its title ("Plate 2. Lakes,
     December 30, 2026") and its sentence. Without a date (the data could
     not be loaded) the title says the date is not available, and the
     sentence's last clause ("readings of") is replaced by a plain sentence
     saying so. */
  function fillHeadDate(root, id, iso) {
    const subtitle = root.querySelector(`#${id}-subtitle`);
    const head = (subtitle && subtitle.closest(".at-head")) || (root.querySelector(`#${id}-title`) || { closest: () => null }).closest(".at-head");
    if (head && head.dataset.atNo) window.HubAtlas.setDate(head, isMissing(iso) ? null : String(iso).slice(0, 10));
    const slot = subtitle && subtitle.querySelector(".hub-head__date");
    if (!slot) return;
    if (!isMissing(iso)) {
      slot.innerHTML = `<time datetime="${esc(String(iso).slice(0, 10))}">${esc(longDate(iso))}</time>`;
      return;
    }
    slot.remove();
    subtitle.textContent = `${subtitle.textContent.trim().replace(/[;,][^;,]*$/, "")}; the date of the data is ${NA} right now.`;
  }

  // ---- The map key that counts ----------------------------------------------------------

  /*
    mapKey(options) draws a map's key as a ruled table, the same form as
    the Overview's key: a symbol, the class name with its range in small
    type beneath it, and how many of the map's records are in that class,
    in bold navy figures; a total row under a navy rule; a note with the
    source and the date under the table (the caller adds the note).
      id         prefix for the cells' ids
      caption    what the key describes (for screen readers)
      classes    [{ id, symbol, name, range }] in the map's order
      countLabel the count column's header ("Streamgages")
      outside    true: the maps also show records outside Missouri. The
                 class rows then count records in Missouri only (what the
                 statewide headline counts), and a last row says how many
                 more the map shows in other states.
    The table is drawn with gray bars in the count cells until fillMapKey
    gives the numbers, so it has its final size from the start and the
    page does not move when the counts arrive.
  */
  function mapKey({ id, caption, classes, countLabel, outside = false }) {
    const bar = '<span class="hub-skeleton hub-skeleton--inline" style="width:1.75rem"></span>';
    const rows = classes.map((c) => `<tr>
        <td class="hub-keytable__symbol">${c.symbol}</td>
        <th scope="row"><span class="hub-keytable__name">${esc(c.name)}</span>${c.range ? `<span class="hub-keytable__range">${esc(c.range)}</span>` : ""}</th>
        <td class="num" id="${id}-${c.id}">${bar}</td>
      </tr>`).join("");
    const outsideRow = outside
      ? `<tr class="hub-keytable__outside"><th scope="row" colspan="2" id="${id}-outside-label">In other states (map only)</th><td class="num" id="${id}-outside">${bar}</td></tr>`
      : "";
    return `<table class="hub-keytable">
        <caption class="visually-hidden">${esc(caption)}</caption>
        <thead><tr><td></td><th scope="col">Class</th><th scope="col" class="num">${esc(countLabel)}</th></tr></thead>
        <tbody>${rows}</tbody>
        <tfoot><tr><th scope="row" colspan="2" id="${id}-total-label">Total</th><td class="num" id="${id}-total">${bar}</td></tr>${outsideRow}</tfoot>
      </table>`;
  }

  /* Write the counts into a key drawn by mapKey. counts: Map of class id
     to a number; outside: the count for the last row (if the key has it);
     totalLabel, outsideLabel: the words of those rows. */
  function fillMapKey(root, { id, classes, counts, outside = null, totalLabel = "Total", outsideLabel = null }) {
    const put = (cellId, value) => {
      const cell = root.querySelector(`#${CSS.escape(`${id}-${cellId}`)}`);
      if (!cell) return;
      if (isMissing(value)) cell.innerHTML = `<span class="na">${NA}</span>`;
      else cell.textContent = value.toLocaleString("en-US");
    };
    let total = 0;
    for (const c of classes) {
      const n = counts.get(c.id) || 0;
      total += n;
      put(c.id, n);
    }
    put("total", total);
    put("outside", outside);
    const label = root.querySelector(`#${CSS.escape(`${id}-total-label`)}`);
    if (label) label.textContent = totalLabel;
    const outLabel = root.querySelector(`#${CSS.escape(`${id}-outside-label`)}`);
    if (outLabel && outsideLabel) outLabel.textContent = outsideLabel;
  }

  // ---- The map's frame: the atlas's linework on a Leaflet map ---------------------------

  /*
    frameTicks(map, box) draws a Leaflet map's plate frame, the same
    linework the atlas's own SVG maps carry (HubAtlas.neatLine and
    HubAtlas.graticule, js/atlas.js):
      - the neat line round the map (1.6 px navy) and the hairline just
        inside it;
      - a tick at each whole degree of latitude and longitude where it
        meets the neat line, with its figure ("94°") in the band outside;
      - an engraved cross at each whole degree inside the map, drawn in a
        map pane under the data, so symbols and labels sit over them.
    box is the frame's overlay (".hub-ticks", inside ".hub-mapframe", which
    leaves a band round the map for the figures; views.css). When the map
    is zoomed in too far for two whole degrees to show, the lines step down
    to half, quarter and tenth degrees, so the band is never empty. They
    follow the map as it moves. Decoration only: hidden from screen
    readers, and on phones the band is not drawn.
    Returns { draw } (call draw() after the map's size changes).
  */
  function frameTicks(map, box) {
    const atlas = window.HubAtlas;
    // The crosses: an SVG in a pane of their own, above the background map
    // and under every data layer (overlays are 400 and up), never clickable.
    let pane = map.getPane("at-graticule");
    if (!pane) {
      pane = map.createPane("at-graticule");
      pane.style.zIndex = "350";
      pane.style.pointerEvents = "none";
    }
    const crossLayer = atlas.svg("svg", { class: "at-crosslayer", "aria-hidden": "true", focusable: "false" });
    pane.appendChild(crossLayer);

    /* Redraw the frame and the crosses for the part of the map in view
       (nothing while the map is hidden). */
    function draw() {
      const el = map.getContainer();
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (!w || !h || !box.offsetParent) return;
      const b = map.getBounds();
      const span = Math.min(b.getNorth() - b.getSouth(), b.getEast() - b.getWest());
      const step = [1, 0.5, 0.25, 0.1, 0.05, 0.02, 0.01].find((s) => span / s >= 2) || 0.01;
      const extent = { west: b.getWest() - step, east: b.getEast() + step, south: b.getSouth() - step, north: b.getNorth() + step };
      // Where the map sits inside the frame's overlay.
      const outer = box.getBoundingClientRect();
      const inner = el.getBoundingClientRect();
      const ox = inner.left - outer.left;
      const oy = inner.top - outer.top;
      const mapBox = { x: ox, y: oy, width: w, height: h };
      const lines = atlas.svg("svg", { class: "at-lines", width: outer.width, height: outer.height, viewBox: `0 0 ${outer.width} ${outer.height}`, "aria-hidden": "true", focusable: "false" });
      atlas.neatLine(lines, mapBox);
      const onFrame = ([lon, lat]) => { const p = map.latLngToContainerPoint([lat, lon]); return [p.x + ox, p.y + oy]; };
      atlas.graticule(lines, onFrame, step, { box: mapBox, extent, crosses: false });
      box.replaceChildren(lines);
      // The pane moves with the map while it is dragged, so its SVG is
      // placed at the map's top left in the pane's own coordinates.
      const corner = map.containerPointToLayerPoint([0, 0]);
      crossLayer.setAttribute("width", w);
      crossLayer.setAttribute("height", h);
      crossLayer.setAttribute("viewBox", `0 0 ${w} ${h}`);
      crossLayer.style.transform = `translate(${corner.x}px, ${corner.y}px)`;
      crossLayer.replaceChildren();
      const inMap = ([lon, lat]) => { const p = map.latLngToContainerPoint([lat, lon]); return [p.x, p.y]; };
      atlas.graticule(crossLayer, inMap, step, { box: { x: 0, y: 0, width: w, height: h }, extent, ticks: false, figures: false });
    }
    map.on("move zoom resize viewreset", draw);
    map.whenReady(draw);
    return { draw };
  }

  // ---- Names and readings set on a Leaflet map ---------------------------------------------

  /*
    Where a label's leader starts, in pixels from the labelled point (the
    marker's anchor, at 0, 0). For a callout, the point on its ruled box
    nearest the point. For a name with a reading under it, each line of
    words is a box of its own, as wide as its words (a shorter reading
    line does not stretch to the name's width): beside a line the leader
    leaves from the line's end at its middle height; above or below it,
    from its top or bottom edge. The nearest of those wins. A gap of 2 px
    keeps the line off the letters.
  */
  function leaderStart(label, anchorBox, boxed) {
    const GAP = 2;
    const rel = (b) => ({ x0: b.left - anchorBox.left, y0: b.top - anchorBox.top, x1: b.right - anchorBox.left, y1: b.bottom - anchorBox.top });
    const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
    if (boxed) {
      const b = rel(label.getBoundingClientRect());
      return [clamp(0, b.x0, b.x1), clamp(0, b.y0, b.y1)];
    }
    const lines = [];
    for (const span of label.querySelectorAll(".at-maplabel__name, .at-maplabel__sub")) {
      const range = document.createRange();
      range.selectNodeContents(span);
      const b = range.getBoundingClientRect();
      if (b.width > 0) lines.push(rel(b));
    }
    if (!lines.length) lines.push(rel(label.getBoundingClientRect()));
    let best = null;
    for (const b of lines) {
      const mid = (b.y0 + b.y1) / 2;
      let p;
      if (b.x1 < 0) p = [b.x1 + GAP, mid];
      else if (b.x0 > 0) p = [b.x0 - GAP, mid];
      else p = [0, b.y1 < 0 ? b.y1 + GAP : b.y0 - GAP];
      const d = Math.hypot(p[0], p[1]);
      if (!best || d < best.d) best = { p, d };
    }
    return best.p;
  }

  /*
    mapLabel(map, latlng, options) sets a name (and a reading under it) on
    the map beside a place, the way a printed plate letters its map, and
    returns the Leaflet marker that holds it (remove it with marker.remove()).
    Labels never take a click or the pointer: clicks pass through to the
    symbols under them, so choosing a record works as before.
      text    the name ("Table Rock Lake"); sub: an optional second line
              ("76.9% full")
      kind    "water" (serif italic, water blue: rivers and lakes), "town"
              (Archivo), "callout" (a ruled white box with a leader, for the
              readings a plate calls out) or "chosen" (the chosen record's
              name, in bold ink)
      side    where the label sits from the point: "right" (default),
              "left", "above" or "below"
      dx, dy  extra offset in screen pixels (the label keeps its distance
              at every zoom)
      leader  true: a hairline from the label to the point, started on
              the drawn words or box (leaderStart; a callout always has one)
      ring    radius in pixels of a navy ring drawn round the point (callouts)
    A label's place is chosen by the plate (as printed maps place names by
    hand); the plate keeps labels from overlapping.
  */
  function mapLabel(map, latlng, { text, sub = null, kind = "water", side = "right", dx = 0, dy = 0, leader = false, ring = 0 } = {}) {
    let pane = map.getPane("at-labels");
    if (!pane) {
      // Above the symbols (600) so names stay readable, under the
      // tooltips and popups; never clickable.
      pane = map.createPane("at-labels");
      pane.style.zIndex = "620";
      pane.style.pointerEvents = "none";
    }
    const gap = 8;
    const place = {
      right: { x: gap + dx, y: dy, shift: "translate(0, -50%)" },
      left: { x: -gap + dx, y: dy, shift: "translate(-100%, -50%)" },
      above: { x: dx, y: -gap + dy, shift: "translate(-50%, -100%)" },
      below: { x: dx, y: gap + dy, shift: "translate(-50%, 0)" },
    }[side] || { x: gap + dx, y: dy, shift: "translate(0, -50%)" };
    const lines = `<span class="at-maplabel__name">${esc(text)}</span>${sub ? `<span class="at-maplabel__sub">${esc(sub)}</span>` : ""}`;
    const html = `<svg class="at-maplabel__lines" width="1" height="1" aria-hidden="true" focusable="false"></svg>` +
      `<span class="at-maplabel at-maplabel--${esc(kind)}" style="left:${place.x}px;top:${place.y}px;transform:${place.shift}">${lines}</span>`;
    const icon = L.divIcon({ html, className: "at-maplabel-anchor", iconSize: [0, 0], iconAnchor: [0, 0] });
    const marker = L.marker(latlng, { icon, pane: "at-labels", interactive: false, keyboard: false }).addTo(map);
    const wantLeader = leader || kind === "callout";
    if (wantLeader || ring) {
      /* The leader runs from the label to the point (stopping at the
         ring), measured from what is drawn: a callout's box edge nearest
         the point, or else the nearest line of words itself (its end, at
         the middle of the line, or its top or bottom edge), so the line
         always starts on the words and never in the empty part of the
         label's box beside a shorter line. */
      // Measured (reads only) now, drawn (writes only) after every label in
      // the same frame has been measured; see queueLeader.
      const measure = () => {
        const anchor = marker.getElement();
        if (!anchor) return null;
        const label = anchor.querySelector(".at-maplabel");
        const lineSvg = anchor.querySelector(".at-maplabel__lines");
        const a = anchor.getBoundingClientRect();
        const r = label.getBoundingClientRect();
        if (!r.width) return null;
        const [ex, ey] = leaderStart(label, a, kind === "callout");
        const parts = [];
        const far = Math.hypot(ex, ey);
        const stop = ring ? ring + 1.5 : 0;
        if (wantLeader && far > stop + 2) {
          const k = (far - stop) / far;
          parts.push(`<path class="at-maplabel__leader" d="M${ex.toFixed(1)} ${ey.toFixed(1)}L${(ex * (1 - k)).toFixed(1)} ${(ey * (1 - k)).toFixed(1)}"/>`);
        }
        if (ring) parts.push(`<circle class="at-maplabel__ring" cx="0" cy="0" r="${ring}"/>`);
        return () => { lineSvg.innerHTML = parts.join(""); };
      };
      queueLeader(measure);
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => queueLeader(measure));
    }
    return marker;
  }

  /*
    The leaders and rings of every label set in one frame are measured
    first and drawn after: reading a label's place right after another
    label's lines were written makes the browser lay the page out again
    each time (dozens of times when a plate letters its map).
  */
  const leaderJobs = new Set();
  function queueLeader(measure) {
    leaderJobs.add(measure);
    if (leaderJobs.size > 1) return;
    requestAnimationFrame(() => {
      const jobs = [...leaderJobs];
      leaderJobs.clear();
      const draws = jobs.map((job) => job());
      for (const draw of draws) if (draw) draw();
    });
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
    A ruled row of numbers, each with its label above it and (where it
    helps) its date or a short note under it: a reading line set like a
    table's row, not a poster. items: [{ label, value, note, symbol }]
  */
  function statRow(items, { label = null } = {}) {
    // A date note adds nothing when the value itself is not available.
    const showNote = (item) => item.note && item.note !== NA && item.value !== NA;
    // While loading (value undefined), gray bars stand in for the value
    // and its note, each on its own line as the finished ones will be, so
    // the row has its final height and nothing below it moves.
    const valueHtml = (item) => item.value === undefined
      ? `<span class="hub-stat__value"><span class="hub-skeleton hub-skeleton--inline" style="width:${item.width || 3.5}rem"></span></span>` +
        (item.note ? '<span class="hub-stat__note"><span class="hub-skeleton hub-skeleton--inline" style="width:5.5rem"></span></span>' : "")
      : `<span class="hub-stat__value">${textHtml(item.value)}</span>${showNote(item) ? `<span class="hub-stat__note">${esc(item.note)}</span>` : ""}`;
    const parts = items.map((item) => `<div class="hub-stat">
        <dt>${item.symbol || ""}${esc(item.label)}</dt>
        <dd>${valueHtml(item)}</dd>
      </div>`).join("");
    return `<dl class="hub-stats"${label ? ` aria-label="${esc(label)}"` : ""}>${parts}</dl>`;
  }

  /*
    A summary while its data load: the same parts as the finished summary
    (lead sentence, row of numbers with their labels, date line, help
    text), with the loading message in place of the sentence and gray bars
    in place of the numbers. Because it has the same shape and height, the
    page does not move when the real summary replaces it.
      text   loading message ("Loading lake readings")
      items  the stat items with value left undefined (labels known ahead)
      help   the help text under the summary, if any
  */
  function summaryLoading(text, items = [], help = "") {
    return `<p class="hub-lead hub-lead--loading">${esc(text)}</p>
      ${items.length ? statRow(items) : ""}
      <p class="hub-asof"><span class="hub-skeleton hub-skeleton--inline" style="width:min(26rem, 80%)"></span></p>
      ${help ? `<p class="hub-help">${esc(help)}</p>` : ""}`;
  }

  /* A definition list of facts for the details panel: [[label, text], ...]. */
  function facts(rows) {
    return `<dl class="hub-facts">${rows.map(([label, text, html]) =>
      `<div><dt>${esc(label)}</dt><dd>${html || textHtml(isMissing(text) ? NA : String(text))}</dd></div>`).join("")}</dl>`;
  }

  /* A loading placeholder: gray bars where content will be (no animation).
     className adds a class, for example one that reserves the final height. */
  function loadingHtml(text, lines = 3, className = "") {
    const bars = Array.from({ length: lines }, (_, i) => `<span class="hub-skeleton" style="width:${[88, 64, 76, 52][i % 4]}%"></span>`).join("");
    return `<div class="hub-loading${className ? " " + className : ""}"><p class="hub-loading__text">${esc(text)}</p>${bars}</div>`;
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
      caption     the table's name (a count of shown rows is added). The
                  caption is for screen readers; the panel's visible
                  heading already names the table, so it is not shown twice.
      noun        { one: "lake", many: "lakes" }
      columns     [{ key, label, type: "text" | "number" | "date",
                     value(row) for sorting, text(row) shown as text,
                     html(row) shown as HTML (already escaped),
                     csv(row) the value written to the CSV file (optional),
                     csvLabel the CSV column name when it should differ,
                     csvOnly  true for a column that is only in the CSV }]
                  The first column names the record: it becomes the row
                  header, holding the button that selects the row.
      rowId(row), sort: { key, dir: "ascending" | "descending",
                          then: [{ key, dir }] tie-breakers }
      onSelect(id) called when a row is chosen
      emptyHtml() what to say when no rows match
      totalText(n) optional: how the caption names all n records
      download    { name, date() } adds a "Download table (CSV)" button;
                  the file is <name>-<date>.csv
      selectText  what choosing a row does, for the help line (default
                  "to see it on the map with its details")
    Controls: setRows(rows), select(id, { scroll }), setColumns(columns)

    Keyboard: the rows are one stop in the Tab order (a "roving tab stop"):
    only one row's button can be reached with Tab, and the Up and Down
    arrows, Home, End, Page Up and Page Down move between rows. Enter or
    Space selects the row. Without this, a table of 490 streamgages would
    take 490 presses of Tab to get past. The column header buttons stay in
    the Tab order.
  */
  function table(container, options) {
    const id = options.id;
    let columns = options.columns;
    let rows = [];
    let sorted = [];
    let sortKey = (options.sort && options.sort.key) || columns[0].key;
    let sortDir = (options.sort && options.sort.dir) || "ascending";
    const tieBreaks = (options.sort && options.sort.then) || [];
    let selected = null;
    let active = null; // the row whose button is the table's one Tab stop

    const many = options.noun.many;
    container.innerHTML = `
      <div class="hub-table-tools">
        <p class="hub-table-help" id="${id}-help">Choose a column header to sort, or a ${esc(options.noun.one)}'s name ${esc(options.selectText || "to see it on the map with its details")}. By keyboard, the rows are a single Tab stop: the Up and Down arrow keys (and Home, End, Page Up, Page Down) move between ${esc(many)}, and Enter selects one.</p>
        ${options.download ? '<button type="button" class="button button--secondary hub-download">Download table (CSV)</button>' : ""}
      </div>
      <div class="hub-table-wrap" role="region" aria-labelledby="${id}-caption" tabindex="0">
        <table class="hub-table" id="${id}" aria-describedby="${id}-help">
          <caption id="${id}-caption" class="visually-hidden"></caption>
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
    const downloadButton = container.querySelector(".hub-download");

    const shownColumns = () => columns.filter((c) => !c.csvOnly);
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
    function compareBy(key, dir, a, b) {
      const col = colByKey().get(key);
      if (!col) return 0;
      const va = rawValue(col, a);
      const vb = rawValue(col, b);
      const ma = isMissing(va);
      const mb = isMissing(vb);
      if (ma || mb) return ma === mb ? 0 : ma ? 1 : -1;
      const order = typeof va === "number" && typeof vb === "number"
        ? va - vb
        : String(va).localeCompare(String(vb), "en-US", { numeric: true, sensitivity: "base" });
      return dir === "ascending" ? order : -order;
    }
    // Ties are broken by the table's tie-breakers (for example, the worse
    // drought category first), then by name, so the order never looks random.
    function compare(a, b) {
      let order = compareBy(sortKey, sortDir, a, b);
      for (const t of tieBreaks) order = order || compareBy(t.key, t.dir, a, b);
      return order || compareBy(columns[0].key, "ascending", a, b);
    }

    /* Draw the header row: one sort button per shown column, with an arrow showing the sort order. */
    function drawHead() {
      headRow.innerHTML = shownColumns().map((col) => {
        const isSorted = col.key === sortKey;
        const cls = col.type === "number" ? ' class="num"' : "";
        const arrow = !isSorted ? "M5 6.5 L8 3 L11 6.5 M5 9.5 L8 13 L11 9.5" : sortDir === "ascending" ? "M4 10 L8 5 L12 10" : "M4 6 L8 11 L12 6";
        return `<th scope="col"${cls}${isSorted ? ` aria-sort="${sortDir}"` : ""}>` +
          `<button type="button" class="hub-sort${isSorted ? " is-sorted" : ""}" data-key="${esc(col.key)}">` +
          `<span>${esc(col.label)}</span>` +
          `<svg class="hub-sort__icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><path d="${arrow}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>` +
          `</button></th>`;
      }).join("");
    }

    /* Draw the rows in the current sort order, keeping one row in the keyboard's Tab order. */
    function drawBody() {
      sorted = rows.slice().sort(compare);
      const ids = sorted.map((row) => String(options.rowId(row)));
      // Keep the Tab stop on the same row when it is still shown; else on
      // the selected row; else on the first row.
      if (!ids.includes(active)) active = ids.includes(selected) ? selected : (ids[0] ?? null);
      const cols = shownColumns();
      body.innerHTML = sorted.map((row, r) => {
        const rid = ids[r];
        const isSel = rid === selected;
        const cells = cols.map((col, i) => {
          const text = cellText(col, row);
          const html = col.html ? col.html(row) : textHtml(text);
          const cls = [col.type === "number" ? "num" : "", text === NA ? "na" : "", col.className || ""].filter(Boolean).join(" ");
          if (i === 0) {
            return `<th scope="row"${cls ? ` class="${cls}"` : ""}><button type="button" class="hub-row-button" data-id="${esc(rid)}" aria-pressed="${isSel}" tabindex="${rid === active ? 0 : -1}">${html}</button></th>`;
          }
          return `<td${cls ? ` class="${cls}"` : ""}>${html}</td>`;
        }).join("");
        return `<tr data-id="${esc(rid)}"${isSel ? ' class="is-selected"' : ""}>${cells}</tr>`;
      }).join("");
      // Links inside rows (Plate 1's "Open in Streamflow") follow the row's
      // one Tab stop: only the active row's links are in the Tab order, so
      // the rows stay a single stop as the help above the table says.
      for (const tr of body.rows) rowLinks(tr, tr.dataset.id === active);
      const total = options.total ? options.total() : rows.length;
      const all = options.totalText ? options.totalText(total) : plural(total, options.noun.one, many);
      captionEl.textContent = `${options.caption} (${rows.length === total ? all : `${rows.length.toLocaleString("en-US")} of ${all} shown`})`;
      const none = rows.length === 0;
      wrap.hidden = none;
      emptyEl.hidden = !none;
      if (downloadButton) downloadButton.disabled = none;
      if (none) emptyEl.innerHTML = options.emptyHtml ? options.emptyHtml() : emptyHtml(`No ${many} to show.`, "");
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
      if (!row) return;
      setActive(row.dataset.id);
      if (options.onSelect) options.onSelect(row.dataset.id);
    });

    // Height of the column headers, which stay at the top of the table's
    // scroll area (the header cells are what stay on screen, not the row).
    const headHeight = () => wrap.clientTop + (headRow.cells[0] ? headRow.cells[0].offsetHeight : 0);
    /* Scroll the table's own area so this row sits just under the column headers. */
    function alignUnderHead(tr) {
      const gap = tr.getBoundingClientRect().top - (wrap.getBoundingClientRect().top + headHeight());
      // Rounded up, so the row above ends up fully behind the headers.
      wrap.scrollTop = Math.ceil(wrap.scrollTop + gap);
    }
    /* Scroll the table's own area just enough to show the whole row below
       the column headers. */
    function keepInView(tr) {
      const box = wrap.getBoundingClientRect();
      const r = tr.getBoundingClientRect();
      const top = box.top + headHeight();
      const bottom = box.top + wrap.clientTop + wrap.clientHeight;
      if (r.top < top) wrap.scrollTop -= Math.ceil(top - r.top);
      else if (r.bottom > bottom) wrap.scrollTop += Math.ceil(r.bottom - bottom);
    }

    /* Put a row's links (other than its name button) in the Tab order or take them out. */
    function rowLinks(tr, inOrder) {
      for (const link of tr.querySelectorAll("td a[href], td button")) link.tabIndex = inOrder ? 0 : -1;
    }

    /* Move the table's one Tab stop to this row (its name button and any links in it). */
    function setActive(rid) {
      if (rid === active) return;
      const old = active === null ? null : body.querySelector(`.hub-row-button[data-id="${CSS.escape(active)}"]`);
      if (old) { old.tabIndex = -1; rowLinks(old.closest("tr"), false); }
      active = rid;
      const now = body.querySelector(`.hub-row-button[data-id="${CSS.escape(rid)}"]`);
      if (now) { now.tabIndex = 0; rowLinks(now.closest("tr"), true); }
    }

    /*
      A focused control that is partly outside the table's own scroll box
      (a sort button at the right, or one under the sticky first column)
      is scrolled sideways into view; the browser does not do it for an
      element that is already partly visible. The sticky name column is
      treated as covering the box's left edge.
    */
    wrap.addEventListener("focusin", (event) => {
      const cell = event.target === wrap ? null : event.target.closest("th, td");
      if (!cell || cell.cellIndex === 0) return;
      const box = wrap.getBoundingClientRect();
      const first = cell.parentElement.cells[0];
      const left = box.left + wrap.clientLeft + (first ? first.getBoundingClientRect().width : 0);
      const right = box.left + wrap.clientLeft + wrap.clientWidth;
      const r = cell.getBoundingClientRect();
      if (r.left < left) wrap.scrollLeft -= Math.ceil(left - r.left);
      else if (r.right > right) wrap.scrollLeft += Math.ceil(Math.min(r.right - right, r.left - left));
    });

    // Arrow keys and friends move between rows (see the note above).
    body.addEventListener("keydown", (event) => {
      const button = event.target.closest(".hub-row-button");
      if (!button || event.altKey || event.ctrlKey || event.metaKey) return;
      const buttons = [...body.querySelectorAll(".hub-row-button")];
      const i = buttons.indexOf(button);
      const rowHeight = button.closest("tr").offsetHeight || 36;
      // A page is the rows that fit in the table's scroll area, less one,
      // so the row that had focus stays in view.
      const page = Math.max(1, Math.floor((wrap.clientHeight - headHeight()) / rowHeight) - 1);
      const target = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: buttons.length - 1, PageDown: i + page, PageUp: i - page }[event.key];
      if (target === undefined) return;
      event.preventDefault();
      const next = buttons[Math.max(0, Math.min(buttons.length - 1, target))];
      if (!next || next === button) return;
      setActive(next.dataset.id);
      const tr = next.closest("tr");
      keepInView(tr);
      next.focus({ preventScroll: true });
      // If the table itself is partly off screen, scroll the page just
      // enough to show the row (the table's own area is already right).
      const r = tr.getBoundingClientRect();
      if (r.top < 0 || r.bottom > window.innerHeight) tr.scrollIntoView({ block: "nearest" });
    });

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
      // Tab into the rows lands on the chosen record.
      setActive(selected);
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

    /* The shown rows, in the shown order, as CSV text (RFC 4180, CRLF line
       ends). Headers carry units and dates; numbers are written plainly
       (no thousands separators) and dates as YYYY-MM-DD so spreadsheets
       read them as numbers and dates; a missing value is an empty cell. */
    function csvText() {
      const csvValue = (col, row) => {
        if (col.csv) return col.csv(row);
        const value = rawValue(col, row);
        if (col.type === "number" && typeof value === "number") return value;
        if (col.type === "date") return isMissing(value) ? null : String(value).slice(0, 10);
        const text = cellText(col, row);
        return text === NA ? null : text;
      };
      const lines = [columns.map((col) => csvCell(col.csvLabel || col.label)).join(",")];
      for (const row of sorted) lines.push(columns.map((col) => csvCell(csvValue(col, row))).join(","));
      return lines.join("\r\n") + "\r\n";
    }

    if (downloadButton) {
      downloadButton.addEventListener("click", () => {
        const date = options.download.date ? options.download.date() : null;
        const name = `${options.download.name}${date ? "-" + date : ""}.csv`;
        saveFile(name, csvText(), "text/csv;charset=utf-8");
        announce(`Downloaded ${name}: ${plural(sorted.length, "row", "rows")}.`);
      });
    }

    drawHead();
    drawBody();
    return {
      setRows(newRows) { rows = newRows; drawBody(); },
      setColumns(newColumns) { columns = newColumns; if (!columns.some((c) => c.key === sortKey)) sortKey = columns[0].key; drawHead(); drawBody(); },
      select,
      csvText,
    };
  }

  /*
    One CSV cell. A cell that starts with = + - @ (or a tab or carriage
    return) could run as a formula when the file is opened in a
    spreadsheet, so it gets a leading apostrophe and is read as text. A
    real number (such as -0.57) is safe and stays a number.
  */
  function csvCell(value) {
    if (isMissing(value)) return "";
    let text = String(value);
    if (typeof value !== "number" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }

  /* Hand a file of text to the browser to save. The byte order mark lets
     spreadsheet programs read the file as UTF-8 (for words like "−"). */
  function saveFile(name, text, type) {
    const url = URL.createObjectURL(new Blob(["\uFEFF", text], { type }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.hidden = true;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  // ---- Filters ------------------------------------------------------------------

  /*
    A drop-down filter with a visible label. options: [{ value, label }].
    The first choice ("All ...") has the value "".
  */
  function filterSelect({ id, label, allLabel, options, hint = null, disabled = false, onChange, className = "" }) {
    const field = document.createElement("div");
    field.className = `field hub-field${className ? " " + className : ""}`;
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
  function searchBox({ id, label, hint = null, onInput, className = "" }) {
    const field = document.createElement("div");
    field.className = `field hub-field${className ? " " + className : ""}`;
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

  /* A month's short name for a chart axis ("Jan"), with the year when asked ("Jan 2026"). */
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
      tableText(v)  text for a value in the chart's table of numbers
                 (default: the plain number)
    The history files hold about 400 days; the chart shows the past year
    only (the latest date and 365 days before it), as its title says.
  */
  function lineChart(el, options) {
    const all = (options.series || [])
      .filter((p) => Array.isArray(p) && p.length >= 2 && !Number.isNaN(toTime(p[0])))
      .map(([date, value]) => ({ t: toTime(date), date, value: isMissing(value) ? null : Number(value) }))
      .sort((a, b) => a.t - b.t);
    const yearStart = all.length ? all[all.length - 1].t - 365 * DAY_MS : 0;
    const points = all.filter((p) => p.t >= yearStart);
    const values = points.map((p) => p.value).filter((v) => v !== null);
    if (points.length < 2 || values.length < 2) {
      el.classList.add("is-empty");
      el.innerHTML = emptyHtml("History chart not available.", "There are not enough readings to draw a chart for this record yet.");
      return;
    }
    const valueText = options.valueText || ((v) => withUnit(v, options.unit));
    // A log scale needs values above zero; offer it only when there are some.
    const allowLog = !!options.allowLog && values.some((v) => v > 0);
    let useLog = false;

    /* Draw the chart at its box's width: the scale (linear or logarithmic), the lines and the
       labels. */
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
        ? `<div class="hub-chart__controls"><button type="button" class="button button--secondary" aria-pressed="${useLog}">Log scale</button></div>`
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
        tableRow: (p) => [dateText(p.date), isMissing(p.value) ? NA : options.tableText ? options.tableText(p.value) : number(p.value)],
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

  /* A Leaflet map from the shell (Hub.makeMap), with its basemap. Quarter
     zoom steps (as on the Overview), so Missouri can fill the frame at any
     window size instead of jumping between whole zoom levels. */
  // Town and lake names are drawn above the data symbols, as on the
  // Overview, so a city's name stays readable among crowded symbols.
  const MAP_OPTIONS = { zoomSnap: 0.25, zoomDelta: 0.5, basemapLabelsAbove: true };
  /* Make a map in this element with the tabs' usual settings (the shell's map maker, or
     mapview.js's own on a page without the shell). */
  function makeMap(element) {
    const hub = window.Hub || {};
    if (typeof hub.makeMap === "function") return hub.makeMap(element, { ...MAP_OPTIONS });
    // Fallback for pages without the shell: mapview.js's own function.
    return window.makeMap(element, { ...MAP_OPTIONS });
  }

  /*
    Missouri's state line on a data tab's map, drawn the way the Overview
    draws it: the neighboring states faded under a pale veil (Missouri cut
    out of it), and the line itself in navy on a white edge, so it reads
    over any fill. Both sit above the county fills and below the symbols,
    and ignore the pointer, so every record can still be clicked. Without
    missouri_outline.geojson the map simply has no state line.
  */
  async function drawStateLine(map) {
    const outline = await load("missouri_outline.geojson");
    if (!outline || !Array.isArray(outline.features) || !outline.features.length) return;
    const rings = [];
    for (const f of outline.features) {
      const g = f.geometry || {};
      const polys = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
      for (const p of polys) if (p[0]) rings.push(p[0].map(([lon, lat]) => [lat, lon]));
    }
    if (!rings.length) return;
    for (const [name, z] of [["hub-veil", 395], ["hub-outline", 450]]) {
      const pane = map.createPane(name);
      pane.style.zIndex = String(z);
      pane.style.pointerEvents = "none";
    }
    const world = [[-85, -180], [85, -180], [85, 180], [-85, 180]];
    L.polygon([world, ...rings], { pane: "hub-veil", stroke: false, fillColor: token("land-outside"), fillOpacity: 0.66, interactive: false }).addTo(map);
    L.geoJSON(outline, { pane: "hub-outline", interactive: false, style: { color: token("panel", "#FFFFFF"), weight: 5, opacity: 0.9, fill: false } }).addTo(map);
    L.geoJSON(outline, { pane: "hub-outline", interactive: false, style: { color: token("navy"), weight: 1.75, opacity: 1, fill: false } }).addTo(map);
  }

  /*
    The small card that opens on a map when a record is clicked, in the
    same form as the Overview's: the record's name in navy, its class with
    its symbol, then a few ruled facts.
      name, status (HTML: symbol and words), facts [[label, text], ...]
  */
  function popupHtml({ name, status = "", facts: rows = [] }) {
    const items = rows.map(([label, text]) =>
      `<div><dt>${esc(label)}</dt><dd>${textHtml(isMissing(text) ? NA : String(text))}</dd></div>`).join("");
    return `<div class="hub-pop">
        <p class="hub-pop__name">${esc(name)}</p>
        ${status ? `<p class="hub-pop__status hub-with-symbol">${status}</p>` : ""}
        ${items ? `<dl class="hub-pop__facts">${items}</dl>` : ""}
      </div>`;
  }

  /*
    pointLayer(map, records, options): one marker per record.
      latlng(r)  [lat, lon], or null to leave the record off the map
      icon(r, selected)  SVG for a shaped symbol (drawn as HTML markers), or
      circle(r, selected) Leaflet path style for a circle (radius in pixels)
      popup(r)   HTML for the popup that opens when the marker is clicked
      label(r)   short text shown next to the selected record on the map
                 (optional), so the chosen record can be found without
                 relying on its color
      zIndex(r)  stacking order for icon markers (higher is on top)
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
        if (options.zIndex) marker.setZIndexOffset(options.zIndex(r));
      }
      marker.bindPopup(() => options.popup(r), { autoPan: false, closeButton: true, maxWidth: 300, minWidth: 200 });
      marker.on("click", () => options.onSelect(rid, "map"));
      marker.addTo(group);
      markers.set(rid, { marker, record: r });
    }

    // A chosen record's symbol also gets "hub-symbol--chosen", which draws
    // the gold disc behind it (views.css), as on the Overview.
    function divIcon(svg, chosen = false) {
      const px = Number((svg.match(/width="(\d+)"/) || [0, 20])[1]);
      return L.divIcon({ html: svg, className: `map-symbol hub-symbol${chosen ? " hub-symbol--chosen" : ""}`, iconSize: [px, px], iconAnchor: [px / 2, px / 2], popupAnchor: [0, -px / 2] });
    }

    /* Set one record's symbol to its plain or chosen look (on: chosen), raising a chosen circle
       above its neighbours. */
    function style(entry, on) {
      if (options.circle) {
        entry.marker.setStyle(options.circle(entry.record, on));
        // Only a circle that is on the map (not hidden by a filter) can be raised.
        if (on && group.hasLayer(entry.marker)) entry.marker.bringToFront();
      } else {
        entry.marker.setIcon(divIcon(options.icon(entry.record, on), on));
        const base = options.zIndex ? options.zIndex(entry.record) : 0;
        entry.marker.setZIndexOffset(on ? base + 5000 : base);
      }
      showLabel(entry.marker, on ? options.label && options.label(entry.record) : null);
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

  /* The short label next to the selected record (a permanent Leaflet
     tooltip), or none when text is empty. It ignores the pointer, so it
     never blocks a click on the map. */
  function showLabel(layer, text) {
    if (!text) { if (layer.getTooltip()) layer.unbindTooltip(); return; }
    if (layer.getTooltip()) layer.unbindTooltip();
    layer.bindTooltip(esc(text), { permanent: true, direction: "auto", offset: [10, 0], className: "hub-map-label", interactive: false, opacity: 1 });
  }

  /*
    areaLayer(map, geojson, options): one shape per feature (counties).
      id(feature), style(feature, selected, dimmed), popup(feature), onSelect(id),
      label(feature) short text shown on the selected shape (optional)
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
        lyr.bindPopup(() => options.popup(f), { autoPan: false, maxWidth: 300, minWidth: 200 });
        lyr.on("click", () => options.onSelect(rid, "map"));
      },
    }).addTo(map);
    const restyle = (rid) => {
      const entry = shapes.get(rid);
      if (!entry) return;
      entry.layer.setStyle(options.style(entry.feature, rid === selected, shown !== null && !shown.has(rid)));
      if (rid === selected) entry.layer.bringToFront();
      showLabel(entry.layer, rid === selected && options.label ? options.label(entry.feature) : null);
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
    explorer(container, config) builds a whole data plate (Lakes,
    Streamflow, Groundwater, Drought) in the atlas's form:
      the plate head (HubAtlas.plateHead: the plate number, the title
      "Plate N. <title>, <data date>", the sentence, the note at the right);
      the plate's body: Figure N.1, the map in its plate frame (neat line,
      degree ticks and figures, engraved crosses), filling the window
      below the head, and beside it the rail, which holds, in order, the
      answer (headline sentence and a few numbers), the filters, the map
      key that counts, the details of the chosen record, the plate's own
      rail parts (railEl) and "Ask next" (the rail scrolls on its own
      when it is longer than the map);
      under the body: the full row of numbers (latest back to a year ago),
      the table of the same records (a numbered figure, with the CSV
      download), any extra parts (extraEl: the drought chart), the notes
      and sources, and the plate's foot.
    Choosing a record on the map or in the table selects it in both.
    Figures are numbered in reading order (HubAtlas.figure), so a figure a
    plate adds in railEl or extraEl takes its place in the count.

    config:
      id, title, subtitle        the plate's view id, what it shows (the
                                 title, without number or date) and the
                                 sentence under it (it runs on into the
                                 data date, "readings of")
      sentence                   optional: the sentence as text, an element
                                 or an array (blanks from HubAtlas.blank);
                                 replaces subtitle, and then the data date
                                 is not added to it
      meta                       optional: text or an element for the head's
                                 right side (under "Data of <date>")
      dateLabel                  optional: the words before the date on
                                 the right ("Readings of"); false: no date line
      no                         optional: the plate number (default: from
                                 the plate index)
      noun                       { one, many } ("lake", "lakes")
      totalText(n)               optional: how to say "all n records" when
                                 the plain plural is not accurate (drought:
                                 "114 counties and the City of St. Louis")
      loadingText                shown while the data load
      headlineItems              the headline's few stat items, with no
                                 values, for the loading placeholder
      summaryTitle, summaryItems the full row of numbers under the map
                                 (its title, and its items with no values
                                 for the placeholder); no items, no section
      help                       the help text in the notes
      mapLabel                   the map's accessible name
      mapCaption                 optional: Figure N.1's caption, text or a
                                 function (dataDate) -> text (default:
                                 mapLabel and how the map behaves)
      tableCaption               optional: the table figure's caption
      askNext                    optional: [{ question, plate, href }] for
                                 the rail's "Ask next" (HubAtlas.askNext)
      foot                       optional: [left, right] texts for the
                                 plate's foot under a navy rule (its
                                 sources and date at the left, a note at
                                 the right); none by default
      defsHtml                   SVG definitions the map's fills use
                                 (the drought hatching), drawn once
      key                        the map key: { title, caption, classes
                                 [{ id, symbol, name, range }], classOf(r),
                                 split (true: count records in Missouri and
                                 in other states apart, from in_missouri),
                                 countLabel (the count column when not
                                 split), totalLabel(filtered) (optional
                                 words for the total row),
                                 outsideLabel(filtered) (optional words
                                 for the other-states row), note(dataDate) }
      filters                    [{ key, label, allLabel, value(r), missingLabel, hint }]
      search                     { label, hint, text(r) } or null
      columns, sort              for the table
      caption                    the table's name (for screen readers)
      tableTitle                 the table section's visible heading
      emptyDetails               HTML for the details panel before a selection
      details(r, body)           fill the details panel for a record; returns its title
      buildLayer(map, records, onSelect)  returns a pointLayer or areaLayer
      afterLayer(map, layer, records, dataDate)  optional: called once the
                                 map layer is drawn, for the plate's own
                                 map labels (mapLabel) and callouts
      onSelect(record, from)     optional: called after a record is chosen
                                 (from "map", "table" or "address"), for a
                                 plate's own parts that follow the choice
    Returns { setData(records, { headline, summary, notes }, { dataDate }),
      fail(html), params(p), shown(), map, layer(), headEl, railEl,
      belowMapEl, extraEl, mapFigure, tableFigure, selected() }.
      headEl      the plate head (HubAtlas.setDate(headEl, date) is done by setData)
      railEl      the plate's own rail parts, after the details
      belowMapEl  under Figure N.1, in the body's left column. In the page
                  it follows the rail (views.css places it under the map),
                  so Tab, screen readers and the figure numbers reach the
                  rail's controls before the rows they control
      extraEl     under the table

    No layout shift while loading: every placeholder has the shape and
    height of what replaces it (the headline and summary's parts, the
    filter fields themselves, the key's rows with gray bars for counts, a
    table-sized box), so nothing on the page moves when the data arrive.
  */
  function explorer(container, config) {
    const id = config.id;
    const totalText = config.totalText || ((n) => plural(n, config.noun.one, config.noun.many));
    // The filter fields are drawn right away, disabled, so the panel has its
    // final height; they get their choices when the data arrive.
    // The search box comes first, across the column; the drop-downs follow
    // two by two, and an odd last one takes the whole width, so the fields
    // always fill their rows.
    const wideIf = (i) => (i === config.filters.length - 1 && config.filters.length % 2 === 1 ? " hub-field--wide" : "");
    const filterFields = (config.search ? `<div class="field hub-field hub-field--wide"><label for="${id}-search">${esc(config.search.label)}</label><input id="${id}-search" type="search" disabled>` +
        `${config.search.hint ? `<p class="help">${esc(config.search.hint)}</p>` : ""}</div>` : "") +
      config.filters.map((f, i) => `<div class="field hub-field${wideIf(i)}"><label for="${id}-filter-${f.key}">${esc(f.label)}</label>` +
      `<select id="${id}-filter-${f.key}" disabled><option>${esc(f.allLabel)}</option></select>${f.hint ? `<p class="help">${esc(f.hint)}</p>` : ""}</div>`).join("");

    // The map key. With split, its classes count records in Missouri (as
    // the statewide headline does) and a last row counts the records the
    // map shows in other states.
    const keyCfg = config.key;
    const Many = config.noun.many.replace(/^./, (c) => c.toUpperCase());
    // The details panel's title until a record is chosen ("Chosen
    // streamgage"), as Plates 2 and 3 title theirs; a chosen record's own
    // name replaces it.
    const chosenTitle = `Chosen ${config.noun.one}`;
    const keySpec = { id: `${id}-key`, classes: keyCfg.classes };
    const summaryItems = config.summaryItems || [];

    const atlas = window.HubAtlas;
    const plateNo = config.no !== undefined ? config.no : atlas.plateNo(id);
    container.innerHTML = `${config.defsHtml || ""}
      <div class="hub-view hub-view--explorer at-plate" aria-busy="true">
        <div data-at-slot="head"></div>
        <div class="hub-hero at-body">
          <div class="hub-mapcol">
            <div data-at-slot="map"></div>
          </div>
          <div class="hub-side at-rail">
            <section class="hub-headline" aria-labelledby="${id}-headline-title">
              <h3 class="visually-hidden" id="${id}-headline-title">In short</h3>
              <div class="hub-headline__body">
                <p class="hub-lead hub-lead--loading">${esc(config.loadingText)}</p>
                ${(config.headlineItems || []).length ? statRow(config.headlineItems) : ""}
              </div>
            </section>
            <section class="hub-filters is-folded" aria-labelledby="${id}-filters-title">
              <div class="hub-filters__head">
                <h3 class="hub-panel-title at-rh" id="${id}-filters-title">Filter ${esc(config.noun.many)}</h3>
                <p class="hub-filter-status"><span class="hub-count" role="status">Loading ${esc(config.noun.many)}</span>
                  <button type="button" class="link-button hub-clear" hidden>Clear filters</button></p>
                <button type="button" class="button button--secondary hub-filters__toggle" aria-expanded="false" aria-controls="${id}-filter-fields">Show filters</button>
              </div>
              <div class="hub-filter-fields" id="${id}-filter-fields">${filterFields}</div>
            </section>
            <section class="hub-keybox" aria-labelledby="${id}-key-title">
              <h3 class="hub-panel-title at-rh" id="${id}-key-title">${esc(keyCfg.title || "Map key")}</h3>
              ${mapKey({ ...keySpec, caption: keyCfg.caption || `${Many} on the map in each class`, countLabel: keyCfg.split ? "In Missouri" : Many, outside: !!keyCfg.split })}
              <p class="hub-key__note"><span class="hub-skeleton hub-skeleton--inline" style="width:90%"></span></p>
            </section>
            <section class="hub-details" aria-labelledby="${id}-details-title">
              <h3 class="hub-panel-title at-rh" id="${id}-details-title" tabindex="-1">${esc(chosenTitle)}</h3>
              <div class="hub-details__body">${config.emptyDetails}</div>
            </section>
            <div class="hub-rail-more"></div>
            ${(config.askNext || []).length ? `<section class="hub-asknext" aria-labelledby="${id}-next-title">
              <h3 class="at-rh" id="${id}-next-title">Ask next</h3>
              <div data-at-slot="next"></div>
            </section>` : ""}
          </div>
          <div class="hub-below-map"></div>
        </div>
        ${summaryItems.length ? `<section class="at-section hub-summary" aria-labelledby="${id}-summary-title">
          <h3 class="at-section__title" id="${id}-summary-title">${esc(config.summaryTitle || "Latest back to a year ago")}</h3>
          <div class="hub-summary__body">${statRow(summaryItems)}</div>
        </section>` : ""}
        <section class="at-section hub-tablebox" aria-labelledby="${id}-table-title">
          <h3 class="at-section__title" id="${id}-table-title">${esc(config.tableTitle || config.caption)}</h3>
          <div data-at-slot="table"></div>
        </section>
        <div class="hub-extra"></div>
        <section class="at-section hub-notes" aria-labelledby="${id}-notes-title">
          <h3 class="at-section__title" id="${id}-notes-title">Notes and sources</h3>
          <div class="hub-notes__body">
            <p class="hub-asof"><span class="hub-skeleton hub-skeleton--inline" style="width:min(26rem, 80%)"></span></p>
            ${config.help ? `<p class="hub-help">${esc(config.help)}</p>` : ""}
          </div>
        </section>
        ${config.foot ? '<div class="at-foot"><p></p><p></p></div>' : ""}
      </div>`;

    // The plate head, the map figure and the table figure are built as
    // elements by the atlas helpers and put in their places.
    const slot = (name) => container.querySelector(`[data-at-slot="${name}"]`);
    const usesSentence = config.sentence !== undefined && config.sentence !== null;
    let sentence = config.sentence;
    if (!usesSentence) {
      // The older form: the subtitle runs on into the data date.
      sentence = document.createElement("span");
      sentence.id = `${id}-subtitle`;
      sentence.append(`${config.subtitle} `);
      const date = document.createElement("span");
      date.className = "hub-head__date";
      date.innerHTML = '<span class="at-skeleton" style="width:9.5em"></span>';
      sentence.append(date);
    }
    const headEl = atlas.plateHead({
      no: plateNo, title: config.title, sentence, dataDate: undefined, id,
      meta: config.meta || null, dateLabel: config.dateLabel === undefined ? (usesSentence ? "Data of" : false) : config.dateLabel,
    });
    slot("head").replaceWith(headEl);
    const frame = document.createElement("div");
    frame.className = "hub-mapframe";
    frame.innerHTML = `<div class="hub-map" id="${id}-map" role="region" aria-label="${esc(config.mapLabel)}"></div>
      <div class="hub-ticks" aria-hidden="true"></div>`;
    const mapTitle = document.createElement("h3");
    mapTitle.className = "visually-hidden";
    mapTitle.id = `${id}-map-title`;
    mapTitle.textContent = `Map of ${config.noun.many}`;
    const mapCaptionText = (date) => (typeof config.mapCaption === "function" ? config.mapCaption(date)
      : config.mapCaption || `${config.mapLabel} Hover a symbol for its name; clicking chooses it and never moves the map.`);
    const mapFigure = atlas.figure({ plate: plateNo || id, caption: mapCaptionText(null), body: [mapTitle, frame] });
    mapFigure.classList.add("hub-mapbox");
    mapFigure.setAttribute("aria-labelledby", `${id}-map-title`);
    slot("map").replaceWith(mapFigure);
    const tableSlotEl = document.createElement("div");
    tableSlotEl.className = "hub-table-slot";
    tableSlotEl.innerHTML = loadingHtml(`Loading ${config.noun.many}`, 4, "hub-loading--table");
    const tableFigure = atlas.figure({
      plate: plateNo || id,
      caption: config.tableCaption || `The same ${config.noun.many} as the map, one row each. Choose a row to mark it on the map and see its details; "Download table (CSV)" saves the rows shown.`,
      body: tableSlotEl,
    });
    slot("table").replaceWith(tableFigure);
    if ((config.askNext || []).length) slot("next").replaceWith(atlas.askNext(config.askNext));
    // The plate's foot: its own sources at the left, a note at the right
    // (the hub's public-data promise is in the colophon of every page).
    if (config.foot) {
      const footParts = container.querySelectorAll(".at-foot > p");
      footParts[0].textContent = config.foot[0] || "";
      footParts[1].textContent = config.foot[1] || "";
    }

    const view = container.querySelector(".hub-view");
    const headlineEl = container.querySelector(".hub-headline__body");
    const summaryEl = container.querySelector(".hub-summary__body");
    const notesEl = container.querySelector(".hub-notes__body");
    const sideEl = container.querySelector(".hub-side");
    const fieldsEl = container.querySelector(".hub-filter-fields");
    const countEl = container.querySelector(".hub-count");
    const clearButton = container.querySelector(".hub-clear");
    const mapEl = container.querySelector(".hub-map");
    const keyBox = container.querySelector(".hub-keybox");
    const keyNote = container.querySelector(".hub-key__note");
    const detailsPanel = container.querySelector(".hub-details");
    const detailsTitle = container.querySelector(`#${id}-details-title`);
    const detailsBody = container.querySelector(".hub-details__body");
    const tableSlot = container.querySelector(".hub-table-slot");

    const state = { records: [], byId: new Map(), filters: {}, search: "", selected: null, pending: null, ready: false, token: 0, dataDate: null };
    let tbl = null;
    let layer = null;

    // The map is made right away so its basemap can start loading. If the
    // tab is hidden now, shown() fits it to Missouri once it is visible.
    const map = makeMap(mapEl);
    let fitted = mapEl.clientWidth > 0;
    const ticks = frameTicks(map, container.querySelector(".hub-ticks"));

    // On a phone the filters fold away behind a button, so the map key
    // follows the map closely; on wider screens the button is hidden and
    // the fields always show (views.css).
    const filterPanel = container.querySelector(".hub-filters");
    const filterToggle = container.querySelector(".hub-filters__toggle");
    filterToggle.addEventListener("click", () => {
      const open = filterToggle.getAttribute("aria-expanded") !== "true";
      filterToggle.setAttribute("aria-expanded", String(open));
      filterToggle.textContent = open ? "Hide filters" : "Show filters";
      filterPanel.classList.toggle("is-folded", !open);
    });

    /*
      Keeping the map on Missouri while its tab is hidden.
      A hidden map has no size. When the window is resized while the tab
      is hidden, Leaflet measures the map as 0 by 0 and moves it; measuring
      it again when the tab returns would then keep the wrong corner and
      the map would drift off Missouri. So the view (center and zoom) is
      remembered whenever the map moves while it is visible, and put back
      when the tab is shown again. If the visitor never moved the map away
      from the Missouri view, Missouri is fitted again at the new size.
    */
    let saved = null; // the last view while visible: { center, zoom }
    let home = null; // the view right after fitting Missouri
    // Whether the map has a size on the page (read from the page, for the
    // moments before Leaflet is told the size changed) ...
    const visible = () => mapEl.clientWidth > 0 && mapEl.clientHeight > 0;
    // ... and by Leaflet's own record of it, which measures the page only
    // when the size may have changed, so a pan or zoom reads no layout.
    const visibleToMap = () => { const s = map.getSize(); return s.x > 0 && s.y > 0; };
    const viewNow = () => ({ center: map.getCenter(), zoom: map.getZoom() });
    const sameView = (a, b) => !!a && !!b && a.zoom === b.zoom && a.center.distanceTo(b.center) < 1;
    // A little padding, so symbols on the state line are not cut by the frame.
    function fitMissouri() {
      map.fitBounds(MISSOURI, { padding: [10, 10], animate: false });
      home = viewNow();
      saved = home;
    }
    map.on("moveend", () => { if (visibleToMap()) saved = viewNow(); });
    if (fitted) fitMissouri();

    // When the map's size changes while it is shown (the window is resized,
    // or the frame takes its final shape after the first paint), Missouri
    // is fitted again, unless the visitor has moved the map since.
    if (typeof ResizeObserver === "function") {
      let lastSize = `${mapEl.clientWidth}x${mapEl.clientHeight}`;
      new ResizeObserver(() => {
        const size = `${mapEl.clientWidth}x${mapEl.clientHeight}`;
        if (size === lastSize || !visible()) return;
        lastSize = size;
        const atHome = !saved || sameView(saved, home);
        map.invalidateSize({ animate: false, pan: false });
        if (atHome) fitMissouri();
        ticks.draw();
      }).observe(mapEl);
    }

    /* The key counts the records the map shows (so it follows the filters):
       by class, and in Missouri apart from other states when key.split. */
    /* The key counts the records the map shows, so it follows the filters.
       With split, a class row counts the records in Missouri, and the
       last row those in other states. A file published before in_missouri
       existed cannot say which records are in Missouri, so then every
       record is counted and the words say "in and near Missouri". */
    let flagged = true;
    /* Count the shown records in each class of the map key, and those outside Missouri apart. */
    function updateKey(shown) {
      const counts = new Map();
      let outside = 0;
      for (const r of shown) {
        if (keyCfg.split && flagged && r.in_missouri !== true) { outside++; continue; }
        const k = keyCfg.classOf(r);
        counts.set(k, (counts.get(k) || 0) + 1);
      }
      const filtered = shown.length !== state.records.length;
      const where = !keyCfg.split ? "" : flagged ? " in Missouri" : " in and near Missouri";
      fillMapKey(keyBox, {
        ...keySpec, counts,
        outside: keyCfg.split ? (flagged ? outside : null) : null,
        totalLabel: keyCfg.totalLabel ? keyCfg.totalLabel(filtered) : `${filtered ? "Shown" : "Total"}${where}`,
        outsideLabel: keyCfg.outsideLabel ? keyCfg.outsideLabel(filtered) : filtered ? "Shown in other states (map only)" : "In other states (map only)",
      });
    }

    /* True when a record passes every filter that is set. */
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

    /* Show only the records that pass the filters: in the table, on the map and in the key's
       counts. */
    function applyFilters() {
      const shown = state.records.filter(matches);
      tbl.setRows(shown);
      tbl.select(state.selected);
      layer.show(new Set(shown.map((r) => String(r.id))));
      updateKey(shown);
      const total = state.records.length;
      countEl.textContent = shown.length === total
        ? `Showing all ${totalText(total)}.`
        : `Showing ${shown.length.toLocaleString("en-US")} of the ${totalText(total)}.`;
      const any = Object.values(state.filters).some(Boolean) || !!state.search;
      clearButton.hidden = !any;
    }

    /* Build the search box and the filter menus from the tab's settings. */
    function buildFilters() {
      fieldsEl.innerHTML = "";
      if (config.search) {
        fieldsEl.appendChild(searchBox({
          id: `${id}-search`,
          label: config.search.label,
          hint: config.search.hint,
          className: "hub-field--wide",
          onInput: (value) => { state.search = value.trim(); applyFilters(); },
        }));
      }
      for (const [i, f] of config.filters.entries()) {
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
          className: wideIf(i).trim(),
          onChange: (value) => { state.filters[f.key] = value; applyFilters(); },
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
        detailsTitle.textContent = chosenTitle;
        detailsBody.innerHTML = emptyHtml(`No ${config.noun.one} has the ID "${key}".`,
          `The link may be out of date. Choose a ${config.noun.one} from the map or the table.`);
        return;
      }
      state.selected = key;
      tbl.select(key, { scroll: from !== "table" });
      layer.select(key);
      if (from !== "map") layer.reveal(key);
      // Where the clicked table row is on screen now. On narrower screens
      // the details panel is above the table, so filling it pushes the
      // row down; the page is then scrolled by the same amount, so the row
      // the visitor chose stays under their pointer. (On wide screens the
      // column beside the map has a fixed height and nothing moves.)
      const row = from === "table" ? container.querySelector(`#${id}-table tr[data-id="${CSS.escape(key)}"]`) : null;
      const rowTop = row ? row.getBoundingClientRect().top : 0;
      const token = ++state.token;
      const title = config.details(record, detailsBody, () => token === state.token);
      detailsTitle.textContent = title;
      // Beside the map (wide screens) the column scrolls on its own: bring
      // the chosen record's details to its top. This scrolls the column
      // only, never the page.
      if (sideEl.scrollHeight > sideEl.clientHeight + 1 && getComputedStyle(sideEl).overflowY !== "visible") {
        sideEl.scrollTop = detailsPanel.offsetTop; // the column is positioned, so this is the panel's place in it
      }
      if (row) {
        const moved = row.getBoundingClientRect().top - rowTop;
        if (Math.abs(moved) >= 1) window.scrollBy(0, moved);
      }
      if (from !== "address") setAddress(id, { id: key });
      // The Details panel is beside the map on wide screens and below it on
      // narrow ones, so the message names the panel, not where it is.
      if (from === "map") announce(`${title} selected. Its details are in the Details panel, and its row is marked in the table.`);
      else if (from === "table") announce(`${title} selected. Its details are in the Details panel, and it is marked on the map.`);
      if (!matches(record)) {
        detailsBody.insertAdjacentHTML("afterbegin", `<p class="hub-note">This ${esc(config.noun.one)} is hidden by the current filters.</p>`);
      }
      if (typeof config.onSelect === "function") {
        try { config.onSelect(record, from); } catch (error) { console.error(`The ${id} plate's onSelect failed:`, error); }
      }
    }

    /* A record was chosen in the table, on the map or from the address: mark it everywhere. */
    function onSelect(rid, from) {
      select(rid, from || "table");
    }

    return {
      map,
      /* The map layer (a pointLayer or areaLayer), once the data are drawn. */
      layer: () => layer,
      /* The id of the chosen record, or null. */
      selected: () => state.selected,
      headEl,
      mapFigure,
      tableFigure,
      railEl: container.querySelector(".hub-rail-more"),
      belowMapEl: container.querySelector(".hub-below-map"),
      extraEl: container.querySelector(".hub-extra"),
      /* The data arrived: draw the headline, numbers and notes, the
         filters, the map layer and the table.
         parts: { headline, summary, notes } as HTML.
         dataDate: the file's data date, for the subtitle and the CSV name. */
      setData(records, parts, { dataDate = null } = {}) {
        state.records = records;
        state.byId = new Map(records.map((r) => [String(r.id), r]));
        state.dataDate = dataDate;
        headlineEl.innerHTML = parts.headline || "";
        if (summaryEl) summaryEl.innerHTML = parts.summary || "";
        notesEl.innerHTML = parts.notes || "";
        fillHeadDate(container, id, dataDate);
        if (typeof config.mapCaption === "function") atlas.caption(mapFigure, config.mapCaption(dataDate));
        keyNote.textContent = keyCfg.note ? keyCfg.note(dataDate) : "";
        // A file published before in_missouri existed cannot say which
        // records are in Missouri, so the key does not pretend to.
        flagged = records.some((r) => typeof r.in_missouri === "boolean");
        if (keyCfg.split && !flagged) keyBox.querySelector("thead .num").textContent = "In and near Missouri";
        drawStateLine(map);
        buildFilters();
        layer = config.buildLayer(map, records, (rid) => onSelect(rid, "map"));
        if (typeof config.afterLayer === "function") {
          try { config.afterLayer(map, layer, records, dataDate); } catch (error) { console.error(`The ${id} plate's map labels failed:`, error); }
        }
        tableSlot.innerHTML = "";
        tbl = table(tableSlot, {
          id: `${id}-table`,
          caption: config.caption,
          noun: config.noun,
          columns: config.columns,
          sort: config.sort,
          rowId: (r) => r.id,
          total: () => state.records.length,
          totalText: config.totalText || null,
          onSelect: (rid) => onSelect(rid, "table"),
          download: { name: id, date: () => state.dataDate },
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
        headlineEl.innerHTML = html;
        if (summaryEl) summaryEl.innerHTML = `<p class="na">${NA}: the data could not be loaded.</p>`;
        notesEl.innerHTML = config.help ? `<p class="hub-help">${esc(config.help)}</p>` : "";
        fieldsEl.innerHTML = `<p class="help">Filters appear when the data are available.</p>`;
        countEl.textContent = "";
        fillHeadDate(container, id, null);
        keyNote.textContent = `Counts ${NA}: the data could not be loaded.`;
        for (const cell of keyBox.querySelectorAll("td.num")) cell.innerHTML = `<span class="na">${NA}</span>`;
        tableSlot.innerHTML = html;
        state.ready = false;
        view.setAttribute("aria-busy", "false");
      },
      /* A new address (#/<tab>?id=...) for this tab. */
      params(p) {
        const rid = param(p, "id");
        if (rid && rid !== state.selected) select(rid, "address");
      },
      /* The tab became visible: let the map measure itself, then put back
         the view it had (see "Keeping the map on Missouri" above). */
      shown() {
        if (!visible()) return;
        const before = saved;
        map.invalidateSize({ animate: false, pan: false });
        if (!fitted) {
          fitMissouri();
          fitted = true;
          if (state.selected && layer) layer.reveal(state.selected);
        } else if (!before || sameView(before, home)) fitMissouri();
        else map.setView(before.center, before.zoom, { animate: false });
        // The degree ticks are measured from the map, which had no size while hidden.
        ticks.draw();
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
    file has always had (none, d0 ... d4), by the rule the data contract
    gives since Dec 22, 2026: the main category is the one covering the
    most area among None, D0, D1, D2, D3 and D4, a tie going to the worse
    category. So a county that is mostly None reads None.
    Also passes on the Drought Severity and Coverage Index (dsci, 0 to
    500, higher is worse) and its 4-week change, where published.
  */
  function countyDrought(rec) {
    if (!rec) return null;
    const cum = ["d0", "d1", "d2", "d3", "d4"].map((k) => rec[k]);
    const alone = ["d0", "d1", "d2", "d3", "d4"].map((k, i) => {
      if (!isMissing(rec[`cat_${k}`])) return rec[`cat_${k}`];
      if (isMissing(cum[i])) return null;
      return Math.max(0, Math.round((cum[i] - (i < 4 ? cum[i + 1] || 0 : 0)) * 100) / 100);
    });
    const none = !isMissing(rec.cat_none) ? rec.cat_none : rec.none;
    let dmClass = rec.dm_class;
    if (isMissing(dmClass) && !isMissing(none) && alone.every((v) => !isMissing(v))) {
      // None, then D0 to D4: ">=" hands a tie to the later, worse category.
      let best = -Infinity;
      [none, ...alone].forEach((v, i) => { if (v >= best) { best = v; dmClass = i - 1; } });
    }
    return {
      none,
      d0: alone[0], d1: alone[1], d2: alone[2], d3: alone[3], d4: alone[4],
      d1_d4: !isMissing(rec.d1_d4_pct) ? rec.d1_d4_pct : rec.d1,
      dm_class: isMissing(dmClass) ? null : dmClass,
      dsci: isMissing(rec.dsci) ? null : rec.dsci,
      dsci_4wk_ago: isMissing(rec.dsci_4wk_ago) ? null : rec.dsci_4wk_ago,
      dsci_change_4wk: isMissing(rec.dsci_change_4wk) ? null : rec.dsci_change_4wk,
    };
  }

  /*
    How to name a set of Missouri counties when counting them. Missouri has
    114 counties and one independent city, the City of St. Louis (FIPS code
    29510), which the Drought Monitor lists with the counties. A count that
    includes it says so ("114 counties and the City of St. Louis"), so the
    number never reads as 115 counties.
  */
  const ST_LOUIS_CITY = "29510";
  /* A count of counties in words, naming the City of St. Louis apart when it is one of them ("3
     counties and the City of St. Louis"). */
  function countiesText(total, hasCity) {
    return hasCity && total > 1
      ? `${plural(total - 1, "county", "counties")} and the City of St. Louis`
      : plural(total, "county", "counties");
  }

  /*
    Keep only the records inside Missouri, for statewide headlines. Each
    record carries in_missouri (true inside the state line); a file
    published before that field existed has none, and then every record is
    kept and flagged is false, so the words can say "in and near Missouri"
    instead of claiming the state alone. (The Overview does the same.)
  */
  function inMissouri(features) {
    const flagged = features.some((f) => f && f.properties && typeof f.properties.in_missouri === "boolean");
    return { features: flagged ? features.filter((f) => f.properties.in_missouri === true) : features, flagged };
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
     D1 to D4, and how many got worse or better over 4 weeks (trend_4wk,
     from the Drought Severity and Coverage Index: a change of more than 5
     index points). hasCity: the City of St. Louis is among them. */
  function droughtCounties(countyFile) {
    const data = (countyFile && countyFile.data) || {};
    const records = Object.values(data);
    const withDrought = records.filter((r) => { const d = countyDrought(r); return d && !isMissing(d.d1_d4) && d.d1_d4 > 0; }).length;
    const hasTrend = records.some((r) => !isMissing(r.trend_4wk));
    return {
      total: records.length,
      hasCity: Object.prototype.hasOwnProperty.call(data, ST_LOUIS_CITY),
      withDrought,
      worse: hasTrend ? records.filter((r) => r.trend_4wk === "Worse").length : null,
      better: hasTrend ? records.filter((r) => r.trend_4wk === "Better").length : null,
      mapDate: (records.find((r) => r.map_date) || {}).map_date || fileDate(countyFile),
    };
  }

  /*
    The headline sentence and the row of numbers for each topic. Each tab
    uses these, so the same numbers always read the same. Statewide
    headlines count only records inside Missouri (in_missouri), even though
    the maps also show gages, wells and lakes in neighboring states.
    Each returns { lead, items } for statRow (or null when the data are missing).
    summaryItems.<topic>() gives the same items without values, for the
    loading placeholder, so the placeholder has the finished row's shape.
    Streamflow and groundwater have no row of numbers: their counts by
    class are in the map key, beside the map.
  */
  const lakeItems = (group, keys) => [
    { label: "Latest", value: group ? percent(group.pct_full) : undefined, note: group ? dateText(group.as_of) : true },
    ...keys.map((k) => {
      const lb = LOOKBACKS.find((l) => l.key === k);
      return { label: lb.label, value: group ? percent(group[`lb_${k}`]) : undefined, note: group ? dateText(lookbackDate(group.as_of, lb)) : true };
    }),
    { label: "Lakes counted", value: !group ? undefined : isMissing(group.lakes_counted) ? NA : `${group.lakes_counted} of ${group.lakes_total}` },
  ];
  // Wells with no 30-day trend are counted on their own, apart from the
  // rising, steady and falling wells the headline is about.
  const NO_TREND_LABEL = "No 30-day trend (not enough data)";
  const fourWeekSpan = (date) => `${shortDate(daysBefore(date, 28), date)} to ${shortDate(date, date)}`;
  const droughtItems = (counties, state) => [
    { label: "Missouri's area in D1 to D4", value: state ? percent(state.latest.value) : undefined, note: state ? dateText(state.latest.date) : true },
    { label: "4 weeks earlier", value: state ? percent(state.week4.value) : undefined, note: state ? dateText(state.week4.date) : true },
    { label: "1 year earlier", value: state ? percent(state.week52.value) : undefined, note: state ? dateText(state.week52.date) : true },
    // Worse or better by the Drought Severity and Coverage Index, over the
    // 4 weeks to the map date ("index up, Nov 17 to Dec 15").
    { label: "Counties worse over 4 weeks", value: !counties ? undefined : isMissing(counties.worse) ? NA : String(counties.worse), note: counties ? `index up, ${fourWeekSpan(counties.mapDate)}` : true, width: 2 },
    { label: "Counties better", value: !counties ? undefined : isMissing(counties.better) ? NA : String(counties.better), note: counties ? `index down, ${fourWeekSpan(counties.mapDate)}` : true, width: 2 },
  ];
  const summaryItems = {
    lakes: (keys = ["1wk", "1mo", "1yr"]) => lakeItems(null, keys),
    streamflow: () => [],
    groundwater: () => [],
    drought: () => droughtItems(null, null),
  };

  const summaries = {
    /*
      Lakes, from lake_groups.json: the "Lakes in Missouri" group
      (missouri_only, lakes whose dam is inside the state), or, in a file
      published before that group existed, the first Statewide group,
      named as it is ("Corps lakes in and near Missouri").
      keys: which lookbacks to show.
    */
    lakes(groupsFile, keys = ["1wk", "1mo", "1yr"]) {
      const all = (groupsFile && groupsFile.data) || [];
      const group = all.find((g) => g && g.group_id === "missouri_only") || all.find((g) => g && g.group_type === "Statewide");
      if (!group) return null;
      const name = group.group_name || "Lakes in Missouri";
      return {
        group,
        lead: isMissing(group.pct_full) ? `${name}: percent full ${NA}.` : `${name} are ${percent(group.pct_full)} full.`,
        items: lakeItems(group, keys),
      };
    },
    /* Streamflow: active gages in Missouri by flow condition. */
    streamflow(gageFile) {
      if (!gageFile || !Array.isArray(gageFile.features)) return null;
      const { features, flagged } = inMissouri(gageFile.features);
      const c = flowCounts(features);
      const where = flagged ? "in Missouri" : "in and near Missouri";
      const below = c.counts.get("Much below normal") + c.counts.get("Below normal");
      const above = c.counts.get("Above normal") + c.counts.get("Much above normal");
      return {
        counts: c,
        flagged,
        lead: c.ranked
          ? `${c.counts.get("Normal").toLocaleString("en-US")} of the ${plural(c.ranked, "ranked streamgage", "ranked streamgages")} ${where} are flowing in the normal range for this time of year; ${below.toLocaleString("en-US")} are below normal and ${above.toLocaleString("en-US")} above.`
          : `No active streamgage ${where} has a ranked reading.`,
        items: [],
      };
    },
    /*
      Groundwater: wells in Missouri by 30-day trend. The headline counts
      only the wells that have a trend (rising, steady or falling): a well
      with too few recent readings cannot be said to be rising or not, so
      counting it would understate the share that rose. Those wells are
      counted on their own in the map key.
    */
    groundwater(wellFile) {
      if (!wellFile || !Array.isArray(wellFile.features)) return null;
      const { features, flagged } = inMissouri(wellFile.features);
      const c = trendCounts(features);
      const withTrend = ["Rising", "Steady", "Falling"].reduce((sum, name) => sum + c.counts.get(name), 0);
      const rising = c.counts.get("Rising");
      const where = flagged ? "in Missouri" : "in and near Missouri";
      return {
        counts: c,
        flagged,
        withTrend,
        lead: withTrend
          ? `Water levels rose at ${rising.toLocaleString("en-US")} of the ${plural(withTrend, "observation well", "observation wells")} ${where} with a 30-day trend.`
          : `None of the observation wells ${where} has enough recent readings for a 30-day trend.`,
        items: [],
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
        lead: `Of Missouri's ${countiesText(counties.total, counties.hasCity)}, ${counties.withDrought.toLocaleString("en-US")} have some area in moderate drought or worse (D1 to D4).`,
        items: droughtItems(counties, state),
      };
    },
  };

  window.HubUI = {
    NA, isMissing, number, percent, withUnit, signed, dateText, longDate, daysBefore, plural, textHtml, ordinal, statusHtml, LOOKBACKS,
    lookbackDate, shortDate, lookbackHeader, lookbackStats, token,
    load, fileDate, fileSource, announce, setAddress, param,
    symbol, swatch, legend, lakeScale, lakeGlyph, flowScale, trendScale, droughtScale,
    headHtml, fillHeadDate, mapKey, fillMapKey, frameTicks, mapLabel, drawStateLine, popupHtml,
    asOf, statRow, summaryLoading, facts, loadingHtml, emptyHtml,
    table, csvCell, filterSelect, searchBox, lineChart, bandChart,
    makeMap, pointLayer, areaLayer, explorer, MISSOURI,
    flowCounts, trendCounts, countyDrought, droughtStatewide, droughtCounties, countiesText, inMissouri,
    summaries, summaryItems, NO_TREND_LABEL,
  };
  // The shell lists the building blocks as Hub.ui.
  window.Hub = window.Hub || {};
  window.Hub.views = window.Hub.views || {};
  window.Hub.ui = window.HubUI;
})();
