/*
  Lakes (#/lakes), in the State water atlas's form (the approved
  V2 mockup, B/ref/mockups/V2): how full each lake in and near Missouri is,
  today and at five look-backs (a week, a month, three months, six months
  and a year ago).

  The plate is built by HubUI.explorer (js/components.js), which draws the
  plate head, the map as Figure 1 in its plate frame, the rail, the
  table figure with its CSV, the notes and the foot. This file gives it the
  lake parts:
    - the head's sentence, whose underlined words are the plate's controls:
      "Showing [all 15 lakes] in [every river basin] and [every Corps
      district], on [December 30, 2026]." The first three are the plate's
      filters (they drive the explorer's own filter fields, which this
      plate keeps out of sight); the last sets the date the map shows.
    - the map: each lake as a gauge, a circle filled with water up to its
      percent full (the water's top edge inked, fine water lines in the
      fill), larger circles for larger lakes, the chosen lake in a gold
      ring; each lake's name and reading set beside it, on a leader when
      the name sits away from it. Hover a lake for its name; clicking
      chooses it and never moves or zooms the map.
    - the table, under the map: every lake today and a year ago, with a
      strip per lake (a hollow dot a year ago, a filled dot today, an inked
      arrow between). The CSV keeps every column, the four other
      look-backs, the reading date, basin, district and status included.
    - the rail, beside the map: the chosen lake's card with its own ruler,
      facts and a chart of its past year, once a lake is chosen; the answer
      for "Lakes in Missouri" (lake_groups.json) and the look-back ruler,
      six readings at evenly spaced stops whose gold dot sets the date the
      map shows; the ruled key, counting the lakes in Missouri in each
      class at that date; and Ask next.
  A link such as #/lakes?id=TRUM opens the plate with that lake chosen.

  "Today" is always the lake's own pct_full on its own pct_date, in the
  map, the table and the card alike, so the three always agree. A missing
  value says "not available", never zero.

  The lake drawings (the gauge, the ruler, the strip) are also used by
  Lake groups, so they are shared as window.HubLakes (js/views/groups.js).

  Data: lakes.geojson and lake_groups.json (docs/DATA_CONTRACT.md). If
  either file is not published yet or does not load, the plate says so,
  keeps working and asks for it again.
*/
"use strict";

(function () {
  const ui = window.HubUI;
  const atlas = window.HubAtlas;
  const esc = (text) => escapeHtml(text);
  const NA = ui.NA;
  const isMissing = ui.isMissing;
  // The dark outline every map symbol carries (tokens.css --at-symbol-ink),
  // written into SVG markup that is drawn outside any one style sheet.
  const INK = "#1F2F45";

  // ==== Shared lake drawings (Lakes and Lake groups) =======================================

  /* The six readings of the look-back ruler, oldest first. "today" is the
     latest reading; the others are the data refresh's look-backs. */
  const STOP_KEYS = ["1yr", "6mo", "3mo", "1mo", "1wk", "today"];
  const STOP_SHORT = { "1yr": "1 yr", "6mo": "6 mo", "3mo": "3 mo", "1mo": "1 mo", "1wk": "1 wk", today: "Today" };
  const STOP_WORDS = { "1yr": "1 year ago", "6mo": "6 months ago", "3mo": "3 months ago", "1mo": "1 month ago", "1wk": "1 week ago", today: "Today" };
  const lookbackOf = (key) => ui.LOOKBACKS.find((lb) => lb.key === key) || null;

  /* The date one stop describes: the data date itself, or the date the
     data refresh took the look-back for. */
  function stopDate(dataDate, key) {
    if (isMissing(dataDate)) return null;
    return key === "today" ? String(dataDate).slice(0, 10) : ui.lookbackDate(dataDate, lookbackOf(key));
  }

  const { stopWhen } = ui; // a stop's date under the ruler: "Jul 1", and "Dec 2025" for a year ago

  /* A lake's or a group's percent full at one stop. */
  function valueAt(item, key) {
    if (!item) return null;
    const v = key === "today" ? item.pct_full : item[`lb_${key}`];
    return isMissing(v) ? null : v;
  }

  /* The six stops for a lake or a group: [{ key, short, words, date, when, value }]. */
  function stopsFor(item, dataDate) {
    return STOP_KEYS.map((key) => {
      const date = stopDate(dataDate, key);
      return { key, short: STOP_SHORT[key], words: STOP_WORDS[key], date, when: stopWhen(date, key), value: valueAt(item, key) };
    });
  }

  const pct1 = (v) => (isMissing(v) ? NA : Number(v).toFixed(1));

  /* "A, B and C". */
  function listWords(items) {
    if (items.length <= 1) return items.join("");
    return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
  }

  // ---- Words about a group's total (lake_groups.json), the same on both plates ----

  /* True when a group's total is from before the page's day. Such a total is
     never called today's. A total dated after the page's day is not older:
     some of its lakes were read just after midnight, the rest just before. */
  const isOlder = (g, pageDate) => !isMissing(g.as_of) && !isMissing(pageDate) && g.as_of < pageDate;

  /* The day a group's earlier readings count back from: the page's (the lakes
     file's data_date), except for a total the data refresh kept from an earlier
     run because too many of its lakes did not answer (kept: true), and for the
     Upper Missouri River group (it has reservoirs). Those two count back from
     their own day. */
  const countsFrom = (g, pageDate) => ((g.kept || Array.isArray(g.reservoirs)) && g.as_of) || pageDate;

  /* Six stops with the last given its reading's own day: "Today" when that is
     the page's day, else "Latest, Dec 27". */
  function datedStops(stops, day, pageDate) {
    if (isMissing(day) || day === pageDate) return stops;
    return stops.map((s) => (s.key === "today" ? { ...s, short: "Latest", words: "Latest reading", date: day, when: stopWhen(day, s.key) } : s));
  }
  const groupStops = (g, pageDate) => datedStops(stopsFor(g, countsFrom(g, pageDate)), g.as_of, pageDate);

  /* Why a total is an older one, or "". */
  const keptWords = (g) => (g.kept ? `This is the latest total: newer readings have not arrived from ${g.lakes_total === 1 ? "its one lake" : "enough of its lakes"}.` : "");

  /* "Lake of the Ozarks and Lake Taneycomo are not counted: their storage is
     not available." byId: the lakes of lakes.geojson by id. "" when none is
     left out, or when tonight's lakes are not the ones an older total counted. */
  function notCountedWords(g, byId) {
    const out = (g.members || []).map((id) => byId.get(String(id))).filter((r) => r && isMissing(r.pct_full));
    if (!out.length || out.length !== g.lakes_total - g.lakes_counted) return "";
    return `${listWords(out.map((r) => r.lake_name || r.lake_id))} ${out.length === 1 ? "is not counted: its" : "are not counted: their"} storage is ${NA}.`;
  }

  // For the notes on both plates. The six-month and three-month look-backs are
  // the ones that can cross from one season's pool to the other's.
  const SEASON_NOTE = "At Table Rock, Bull Shoals, Norfork and Clearwater lakes the top of the conservation pool is higher in summer, so a reading from 3 or 6 months ago can be a percent of a different pool size than today's.";

  /* What the pools and an acre-foot are, for the notes on both plates and the same words on About. */
  const POOL_NOTE = "The conservation pool is the space for the water a lake normally keeps. The flood pool is the space above it, normally empty, for holding floods, so a lake at 100 percent can still take in more. An acre-foot is the water that covers one acre a foot deep, about 325,851 gallons.";

  /*
    The lake gauge (V2's engraved form of the WDH lake symbol), as SVG
    markup: a circle of radius r holding water up to its percent full, the
    water's top edge inked and fine water lines in the fill (the pattern
    made by waterDefs), so the level reads without telling colors apart; the
    water's color repeats its class. A lake with no percent full is an
    empty circle with a dashed edge. chosen adds the gold ring, edged in
    navy, that marks the chosen record on every plate.
  */
  function glyphSvg(value, r, { chosen = false, pattern = null } = {}) {
    const ring = chosen ? 6 : 0;
    const pad = chosen ? ring + 1.5 : 1.5;
    const size = Math.ceil(2 * (r + pad));
    const c = size / 2;
    const f = (v) => v.toFixed(2);
    const parts = [];
    if (chosen) parts.push(`<circle cx="${c}" cy="${c}" r="${f(r + ring)}" style="fill:var(--gold);stroke:var(--navy)" stroke-width="2.2"/>`);
    parts.push(`<circle cx="${c}" cy="${c}" r="${f(r)}" style="fill:var(--panel)"/>`);
    if (isMissing(value)) {
      parts.push(`<circle cx="${c}" cy="${c}" r="${f(r)}" fill="none" stroke="${INK}" stroke-width="1.3" stroke-dasharray="3 2"/>`);
    } else {
      const share = Math.max(0, Math.min(1, value / 100));
      const color = ui.lakeScale.color(value);
      const lines = pattern ? ` fill="url(#${pattern})"` : "";
      if (share >= 0.995) {
        parts.push(`<circle cx="${c}" cy="${c}" r="${f(r)}" fill="${color}"/>`);
        if (lines) parts.push(`<circle cx="${c}" cy="${c}" r="${f(r)}"${lines}/>`);
      } else if (share > 0.005) {
        // The water is the part of the circle under the line y0: an arc from
        // the line's left end round the bottom to its right end (the larger
        // arc when the line is above the middle).
        const y0 = c + r - 2 * r * share;
        const dx = Math.sqrt(Math.max(0, r * r - (y0 - c) ** 2));
        const seg = `M${f(c - dx)} ${f(y0)}A${f(r)} ${f(r)} 0 ${share > 0.5 ? 1 : 0} 0 ${f(c + dx)} ${f(y0)}Z`;
        parts.push(`<path d="${seg}" fill="${color}"/>`);
        if (lines) parts.push(`<path d="${seg}"${lines}/>`);
        parts.push(`<path d="M${f(c - dx)} ${f(y0)}H${f(c + dx)}" stroke="${INK}" stroke-width="1.4"/>`);
      }
      parts.push(`<circle cx="${c}" cy="${c}" r="${f(r)}" fill="none" stroke="${INK}" stroke-width="1.4"/>`);
    }
    return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true" focusable="false">${parts.join("")}</svg>`;
  }

  /* The fine water lines the gauges fill with, as a zero-size SVG holding
     one pattern (drawn once per plate; id must be unique on the page). */
  function waterDefs(id) {
    return `<svg class="hub-defs" width="0" height="0" aria-hidden="true" focusable="false"><defs>` +
      `<pattern id="${id}" patternUnits="userSpaceOnUse" width="6" height="3.2"><path d="M0 1.6H6" stroke="${INK}" stroke-width="0.5" opacity="0.28"/></pattern>` +
      `</defs></svg>`;
  }

  /*
    One row's strip (V2's per-lake strip), as HTML: a scale from lo to hi
    percent full with a hairline at each class edge, a hollow dot for the
    earlier reading, a filled dot in its class color for today, and an
    inked arrow from the one to the other when they are far enough apart to
    draw it. Built from positioned boxes, so it stretches to its column
    without bending the dots. Decoration only: the cell beside it says the
    same in words (screen readers get the words).
  */
  function stripHtml(then, now, { lo = 50, hi = 100 } = {}) {
    const pos = (v) => (((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * 100).toFixed(2);
    const edges = [...new Set([lo, 50, 75, 90, hi])].filter((v) => v >= lo && v <= hi);
    const parts = edges.map((v) => `<i class="lk-strip__tick" style="left:${pos(v)}%"></i>`);
    const hasThen = !isMissing(then);
    const hasNow = !isMissing(now);
    if (hasThen && hasNow && Math.abs(now - then) >= 3) {
      const a = Number(pos(then));
      const b = Number(pos(now));
      parts.push(`<i class="lk-strip__run lk-strip__run--${b > a ? "up" : "down"}" style="left:${Math.min(a, b).toFixed(2)}%;width:${Math.abs(b - a).toFixed(2)}%"></i>`);
    }
    if (hasThen) parts.push(`<i class="lk-strip__then" style="left:${pos(then)}%"></i>`);
    if (hasNow) parts.push(`<i class="lk-strip__now" style="left:${pos(now)}%;background:${ui.lakeScale.color(now)}"></i>`);
    return `<span class="lk-strip" aria-hidden="true"><span class="lk-strip__track">${parts.join("")}</span></span>`;
  }

  /* "down 11.7 points" or "up 0.2 points" or "no change", for the strip's words. */
  function changeWords(then, now) {
    if (isMissing(then) || isMissing(now)) return NA;
    const d = Number((now - then).toFixed(1));
    if (d === 0) return "no change";
    return `${d < 0 ? "down" : "up"} ${Math.abs(d).toFixed(1)} points`;
  }

  /*
    The look-back ruler (V2 Figures 2.2 and 2.3): six readings at evenly
    spaced stops, oldest at the left (the stops are choices, not a time
    scale), each dot at its percent full on a ruled scale, its value above
    it; under them the ruler with its stops, their names and dates.
      stops      from stopsFor()
      selected   the chosen stop's index (default: today, the last)
      label      the control's name for screen readers ("Date the map shows")
      name       what the readings are of ("Lakes in Missouri")
      onChange   called with the stop's key when the visitor moves the gold
                 dot (drag, click or arrow keys); without it the ruler is a
                 plain figure with no gold dot (Lake groups)
    It is drawn at its column's measured width, so its type stays at its
    set size at every window width, and redrawn when the column resizes.
    Returns { el, set(index), index() }.
  */
  function lookbackRuler({ stops, selected = stops.length - 1, label = "Date the map shows", name = "", onChange = null }) {
    const interactive = typeof onChange === "function";
    const wrap = atlas.el("div", { class: interactive ? "lk-ruler" : "lk-ruler lk-ruler--still" });
    const svg = atlas.svg("svg", { class: "lk-ruler__svg", focusable: interactive ? "true" : "false" });
    wrap.appendChild(svg);
    // The six readings in words, for screen readers.
    const words = stops.map((s) => `${s.words} (${isMissing(s.date) ? "date not available" : atlas.longDate(s.date)}): ${isMissing(s.value) ? NA : `${pct1(s.value)} percent full`}`).join("; ");
    const listId = `lk-ruler-${Math.random().toString(36).slice(2, 9)}`;
    wrap.appendChild(atlas.el("p", { class: "visually-hidden", id: listId }, `${name ? `${name}, ` : ""}percent full at six readings: ${words}.`));
    if (interactive) {
      svg.setAttribute("role", "slider");
      svg.setAttribute("tabindex", "0");
      svg.setAttribute("aria-label", label);
      svg.setAttribute("aria-valuemin", "0");
      svg.setAttribute("aria-valuemax", String(stops.length - 1));
      svg.setAttribute("aria-describedby", listId);
    } else {
      svg.setAttribute("aria-hidden", "true");
    }
    let index = selected;
    let geometry = null;

    // The scale runs from a round number under the lowest reading to 100.
    const values = stops.map((s) => s.value).filter((v) => !isMissing(v));
    const hi = Math.max(100, ...values.map((v) => Math.ceil(v)));
    const lo = values.length ? Math.max(0, Math.floor((Math.min(...values) - 3) / 10) * 10) : 80;
    const step = hi - lo <= 20 ? 5 : 10;

    function draw() {
      const W = Math.round(wrap.clientWidth);
      if (!W) return;
      // The y axis's figures take the left 38 px; the outer stops sit far
      // enough in that their dates ("Dec 2025") stay inside the figure.
      const L = 38;
      const R = 8;
      const T = 28;
      const B = 98;
      const ry = B + 20;
      const H = ry + 42;
      const first = L + 18;
      const last = W - 24;
      const xs = stops.map((_, i) => first + (i * (last - first)) / Math.max(1, stops.length - 1));
      const Y = (v) => T + ((hi - v) / (hi - lo)) * (B - T);
      geometry = { xs, W };
      const g = [];
      for (let v = lo; v <= hi; v += step) {
        g.push(`<path class="lk-ruler__grid${v === lo ? " is-base" : ""}" d="M${L} ${Y(v).toFixed(1)}H${W - R}"/>`);
        g.push(`<text class="lk-ruler__ax" x="${L - 6}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end">${v}%</text>`);
      }
      stops.forEach((s, i) => {
        const x = xs[i].toFixed(1);
        const on = interactive ? i === index : i === stops.length - 1;
        if (isMissing(s.value)) {
          // No reading: a dashed ring on the base line, and no value.
          g.push(`<circle class="lk-ruler__missing" cx="${x}" cy="${B}" r="4.2"/>`);
          return;
        }
        const y = Y(s.value);
        g.push(`<path class="lk-ruler__drop" d="M${x} ${(y + 4).toFixed(1)}V${B}"/>`);
        g.push(`<circle class="lk-ruler__dot${on ? " is-on" : ""}" cx="${x}" cy="${y.toFixed(1)}" r="${on ? 5.2 : 4.2}"/>`);
        g.push(`<text class="lk-ruler__v" x="${x}" y="${(y - 10).toFixed(1)}" text-anchor="middle">${pct1(s.value)}</text>`);
      });
      // The ruler: its track, filled in navy up to the chosen stop.
      const sel = interactive ? index : stops.length - 1;
      g.push(`<path class="lk-ruler__track" d="M${xs[0].toFixed(1)} ${ry}H${xs[xs.length - 1].toFixed(1)}"/>`);
      if (interactive) g.push(`<path class="lk-ruler__fill" d="M${xs[0].toFixed(1)} ${ry}H${xs[sel].toFixed(1)}"/>`);
      stops.forEach((s, i) => {
        const x = xs[i].toFixed(1);
        g.push(`<circle class="lk-ruler__stop" cx="${x}" cy="${ry}" r="3.2"/>`);
        g.push(`<text class="lk-ruler__lb${i === sel ? " is-on" : ""}" x="${x}" y="${ry + 21}" text-anchor="middle">${s.short}</text>`);
        g.push(`<text class="lk-ruler__ax" x="${x}" y="${ry + 37}" text-anchor="middle">${esc(s.when)}</text>`);
      });
      if (interactive) g.push(`<circle class="lk-ruler__handle" cx="${xs[sel].toFixed(1)}" cy="${ry}" r="7.5"/>`);
      svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
      svg.setAttribute("width", String(W));
      svg.setAttribute("height", String(H));
      svg.innerHTML = g.join("");
    }

    function describe() {
      if (!interactive) return;
      const s = stops[index];
      svg.setAttribute("aria-valuenow", String(index));
      svg.setAttribute("aria-valuetext", `${s.words}, ${isMissing(s.date) ? "date not available" : atlas.longDate(s.date)}: ${isMissing(s.value) ? `percent full ${NA}` : `${pct1(s.value)} percent full`}`);
    }

    /* Move the gold dot to stop i. tell: call onChange (a visitor's move). */
    function set(i, tell = false) {
      const next = Math.max(0, Math.min(stops.length - 1, i));
      if (next === index && geometry) return;
      index = next;
      describe();
      draw();
      if (tell && interactive) onChange(stops[index].key);
    }

    if (interactive) {
      // Arrow keys, Page keys, Home and End move the gold dot one stop at a time.
      svg.addEventListener("keydown", (event) => {
        const move = { ArrowLeft: -1, ArrowDown: -1, PageDown: -1, ArrowRight: 1, ArrowUp: 1, PageUp: 1 }[event.key];
        if (move) { event.preventDefault(); set(index + move, true); return; }
        if (event.key === "Home") { event.preventDefault(); set(0, true); }
        if (event.key === "End") { event.preventDefault(); set(stops.length - 1, true); }
      });
      // A click or a drag anywhere on the ruler takes the nearest stop.
      const nearest = (clientX) => {
        if (!geometry) return index;
        const box = svg.getBoundingClientRect();
        const x = ((clientX - box.left) / box.width) * geometry.W;
        let best = 0;
        geometry.xs.forEach((sx, i) => { if (Math.abs(sx - x) < Math.abs(geometry.xs[best] - x)) best = i; });
        return best;
      };
      svg.addEventListener("pointerdown", (event) => {
        if (event.button !== 0) return;
        svg.setPointerCapture(event.pointerId);
        set(nearest(event.clientX), true);
      });
      svg.addEventListener("pointermove", (event) => {
        if (svg.hasPointerCapture(event.pointerId)) set(nearest(event.clientX), true);
      });
    }
    describe();
    // Drawn once the ruler is on the page and has a width, then again
    // whenever its column changes width.
    if (typeof ResizeObserver === "function") {
      let lastWidth = 0;
      new ResizeObserver(() => {
        const w = Math.round(wrap.clientWidth);
        if (w && w !== lastWidth) { lastWidth = w; draw(); }
      }).observe(wrap);
    }
    requestAnimationFrame(draw);
    return { el: wrap, set, index: () => index };
  }

  window.HubLakes = Object.freeze({
    STOP_KEYS, STOP_SHORT, STOP_WORDS, stopDate, valueAt, stopsFor,
    listWords, isOlder, countsFrom, groupStops, keptWords, notCountedWords, SEASON_NOTE, POOL_NOTE,
    glyphSvg, waterDefs, stripHtml, changeWords, lookbackRuler,
  });

  // ==== Lakes ========================================================================

  const PATTERN = "lk-water";
  const HELP = "Percent full is the water in each lake's conservation pool divided by that pool's capacity. Statewide and group totals add storage and capacity first, then divide, so large lakes count more.";

  /*
    Where each lake's name is set, as printed maps place names by hand
    (from the approved V2 plate): the offset in screen pixels from the lake
    to the name's near end, and which side the name runs to. The offsets
    keep the three Kansas City lakes, the Truman and Lake of the Ozarks
    pair and the White River lakes on the Arkansas line apart. A lake not
    listed here is named at its right.
  */
  const LABELS = {
    SMIE: { dx: -118, dy: -22, side: "left" }, // Smithville Lake
    BSPM: { dx: -140, dy: 12, side: "left" }, // Blue Springs Lake
    LGVM: { dx: -140, dy: 50, side: "left" }, // Longview Lake
    LNGB: { dx: -22, dy: -24, side: "left" }, // Long Branch Lake
    MKTW: { dx: 20, dy: 26, side: "right" }, // Mark Twain Lake
    HAST: { dx: -30, dy: -30, side: "left" }, // Truman Lake
    BAGL: { dx: 22, dy: 18, side: "right" }, // Lake of the Ozarks
    PODT: { dx: 24, dy: 26, side: "right" }, // Pomme de Terre Lake
    STON: { dx: -26, dy: 26, side: "left" }, // Stockton Lake
    TABR: { dx: -30, dy: 10, side: "left" }, // Table Rock Lake
    TANY: { dx: 60, dy: -26, side: "right" }, // Lake Taneycomo
    BULL: { dx: -22, dy: 30, side: "left" }, // Bull Shoals Lake
    NORF: { dx: 28, dy: 2, side: "right" }, // Norfork Lake
    CLWA: { dx: 14, dy: -20, side: "right" }, // Clearwater Lake
    WAPP: { dx: 26, dy: 22, side: "right" }, // Wappapello Lake
  };

  // Everything the plate knows once its data are in.
  const plate = {
    explorer: null,
    lakesFile: null, // lakes.geojson, as it came
    records: [],
    byId: new Map(),
    dataDate: null,
    publisher: null,
    groups: [],
    group: null, // the statewide group the rail's answer describes
    period: "today", // the stop the map shows
    chosen: null, // the chosen lake's id
    pick: null, // chooses a lake clicked on the map, by its gauge or its name
    countyIds: null, // county name -> its id on the Drought tab (loadCountyIds)
    shownIds: null, // the lakes the filters leave on the map
    maxCapacity: 0,
    stripLow: 50,
    labels: [],
    places: null, // where the lakes' names sit round their gauges (drawLabels)
    outline: [], // Missouri's state line, rings of [lon, lat] (names keep off it)
    stateRuler: null,
    lakeRuler: null,
    blanks: null,
    container: null,
  };

  const readingDate = (r) => r.pct_date || r.obs_date;
  const plateNo = () => atlas.plateNo("lakes") || 2;
  const UPPER_ID = "upper_missouri"; // the group of reservoirs upstream of Missouri (lake_groups.json)
  const periodValue = (r) => valueAt(r, plate.period);
  const periodDate = () => stopDate(plate.dataDate, plate.period);

  /* A lake's radius on the map: by its conservation capacity (by area), as V2. */
  function radiusOf(r) {
    const cap = r.cons_capacity_af;
    return isMissing(cap) || !plate.maxCapacity ? 8 : 5.5 + 11 * Math.sqrt(cap / plate.maxCapacity);
  }

  /* "76.9% full", "level only" (a lake that reports a level but no percent
     full) or "not available" (a look-back with no reading). */
  function readingText(r, key = plate.period) {
    const v = valueAt(r, key);
    if (!isMissing(v)) return `${ui.percent(v)} full`;
    return isMissing(r.pct_full) && isMissing(r.cons_capacity_af) ? "level only" : NA;
  }

  /*
    The state a lake's dam is in, for the lakes whose dams are outside
    Missouri. lakes.geojson marks them (in_missouri false) but carries no
    state, so the state is taken from the National Inventory of Dams as the
    hub publishes it (data/dams.geojson): an NID id starts with the state's
    two letters. Bull Shoals Dam is AR00160 and Norfork Dam AR00159. A lake
    outside Missouri that is not listed here says "another state".
  */
  const DAM_STATE = { BULL: "Arkansas", NORF: "Arkansas" };
  const damState = (r) => (r && r.in_missouri === false ? DAM_STATE[String(r.id)] || null : null);

  /* The county column: the dam's county without the word "County", or the
     state ("Arkansas") for the lakes whose dams are outside Missouri. */
  function countyText(r) {
    if (!isMissing(r.county)) return String(r.county).replace(/ County$/, "");
    if (r.in_missouri !== false) return NA;
    return damState(r) || "Dam in another state";
  }

  /* "+0.53" or "−8.11": feet above (+) or below (−) the top of the conservation pool. */
  const aboveTopText = (r) => (isMissing(r.ft_above_cons_top) ? NA : ui.signed(r.ft_above_cons_top, 2));

  /* How far the lake is above or below the top of its conservation pool,
     in words (null when the file has no such field). */
  function floodPoolText(r) {
    if (!("ft_above_cons_top" in r)) return null;
    const ft = r.ft_above_cons_top;
    if (isMissing(ft)) return NA;
    const rounded = Number(ft.toFixed(2));
    if (rounded > 0) return `${ui.withUnit(rounded, "ft", 2)} into the flood pool`;
    if (rounded < 0) return `None (${ui.withUnit(-rounded, "ft", 2)} below the top of the conservation pool)`;
    return "None (at the top of the conservation pool)";
  }

  /* "Little Rock District" from "Little Rock District (SWL)". */
  const districtShort = (d) => String(d).replace(/\s*\([A-Z]+\)\s*$/, "");

  // ---- The map key ------------------------------------------------------------------

  const KEY_CLASSES = [
    ...ui.lakeScale.bins.map((b, i) => ({ id: `b${i}`, symbol: glyphSvg(b.sample, 9, { pattern: PATTERN }), name: b.label, range: null })),
    { id: "na", symbol: glyphSvg(null, 9), name: "Percent full not available", range: "lake level only" },
  ];
  /* The key counts each lake by its reading at the date the map shows. */
  function keyClassOf(r) {
    const i = ui.lakeScale.bins.indexOf(ui.lakeScale.bin(periodValue(r)));
    return i < 0 ? "na" : `b${i}`;
  }
  function keyNote() {
    const when = atlas.longDate(periodDate()) || "the date of the data";
    return `Lakes in each class on ${when}${plate.period === "today" ? "" : ` (${STOP_WORDS[plate.period]})`}. A lake counts as in Missouri when its dam is. Source: ${plate.publisher || "U.S. Army Corps of Engineers"}.`;
  }

  // ---- The table ----------------------------------------------------------------------

  /* Today's reading, with its own date when it is older than the file's,
     and the word "Stale" when the data refresh marked it so. */
  function todayHtml(r) {
    const parts = [ui.textHtml(ui.percent(r.pct_full))];
    const when = readingDate(r);
    if (!isMissing(r.pct_full) && !isMissing(when) && plate.dataDate && String(when).slice(0, 10) !== String(plate.dataDate).slice(0, 10)) {
      parts.push(`<span class="lk-when">${esc(ui.shortDate(when, plate.dataDate))}</span>`);
    }
    if (r.data_status === "Stale") parts.push(ui.statusHtml("Stale"));
    return parts.join(" ");
  }

  const yearChange = (r) => (isMissing(r.pct_full) || isMissing(r.lb_1yr) ? null : Number((r.pct_full - r.lb_1yr).toFixed(1)));

  /* The strip cell: the strip, and its words for screen readers. */
  function stripCell(r) {
    const words = isMissing(r.pct_full) && isMissing(r.lb_1yr)
      ? `percent full ${NA}`
      : `a year ago ${isMissing(r.lb_1yr) ? NA : `${pct1(r.lb_1yr)} percent`}, today ${isMissing(r.pct_full) ? NA : `${pct1(r.pct_full)} percent`}, ${changeWords(r.lb_1yr, r.pct_full)}`;
    return `${stripHtml(r.lb_1yr, r.pct_full, { lo: plate.stripLow })}<span class="visually-hidden">${esc(words)}</span>`;
  }

  /* The table's columns. On screen: V2's seven (lake, county, today, the
     strip, a year ago, feet from the top of the pool, capacity). The CSV
     keeps every column the plate has ever had: the reading date, the four
     other look-backs (dated), the basin, the district and the status. */
  function columnsFor(date) {
    const yearAgo = ui.lookbackDate(date, lookbackOf("1yr"));
    const lbColumn = (key, extra = {}) => {
      const lb = lookbackOf(key);
      return {
        key: `lb_${key}`, label: ui.lookbackHeader(lb, date), type: "number", text: (r) => ui.percent(r[`lb_${key}`]),
        csvLabel: `Percent full, ${lb.label} (${ui.lookbackDate(date, lb) || "date not available"}) (%)`, ...extra,
      };
    };
    return [
      { key: "name", label: "Lake", type: "text" },
      { key: "county", label: "County", type: "text", value: countyText, text: countyText, csv: (r) => (isMissing(r.county) ? (r.in_missouri === false ? countyText(r) : null) : r.county) },
      { key: "latest", label: "Today", csvLabel: "Percent full, latest (%)", type: "number", value: (r) => r.pct_full, text: (r) => ui.percent(r.pct_full), html: todayHtml },
      { key: "pct_date", label: "Reading date", type: "date", value: readingDate, csvOnly: true },
      {
        // A text column, so its header sits at the left over the strip; it
        // still sorts by the change (a number) and writes it to the CSV.
        key: "change", label: `A year ago to today, ${plate.stripLow} to 100% full`, type: "text", value: yearChange,
        text: (r) => changeWords(r.lb_1yr, r.pct_full), html: stripCell, className: "lk-strip-cell", csv: yearChange,
        csvLabel: "Change in percent full, 1 year ago to latest (percentage points)",
      },
      lbColumn("1wk", { csvOnly: true }),
      lbColumn("1mo", { csvOnly: true }),
      lbColumn("3mo", { csvOnly: true }),
      lbColumn("6mo", { csvOnly: true }),
      { ...lbColumn("1yr"), label: "A year ago", csvLabel: `Percent full, 1 year ago (${yearAgo || "date not available"}) (%)` },
      { key: "ft_above_cons_top", label: "Feet from top of pool", type: "number", text: aboveTopText, csvLabel: "Feet above the top of the conservation pool (negative: below)" },
      { key: "cons_capacity_af", label: "Capacity, acre-ft", csvLabel: "Capacity (acre-ft)", type: "number", text: (r) => ui.number(r.cons_capacity_af, 0) },
      { key: "river_basin", label: "River basin", type: "text", csvOnly: true },
      { key: "corps_district", label: "Corps district", type: "text", csvOnly: true, text: (r) => (isMissing(r.corps_district) ? "Not a Corps lake" : r.corps_district) },
      { key: "data_status", label: "Status", type: "text", csvOnly: true },
    ];
  }

  function tableCaptionText() {
    const today = atlas.longDate(plate.dataDate);
    const yearAgo = atlas.longDate(stopDate(plate.dataDate, "1yr"));
    const dates = today && yearAgo ? ` Readings of ${today} and ${yearAgo}.` : " Reading dates not available.";
    // Pomme de Terre's storage is used as the Corps sends it (docs/METHODS.md, section 11).
    const except = plate.byId.has("PODT") ? ", except Pomme de Terre Lake, where the Corps' storage reads about 92 percent at the top" : "";
    return `Each lake a year ago (hollow dot) and today (filled dot), on a scale from ${plate.stripLow} to 100 percent full, lowest first. ` +
      `A lake at the top of its conservation pool reads 100 percent${except}; the feet column says how far above or below that top its water stands.${dates} ` +
      `Choose a row to mark the lake on the map. "Download table (CSV)" saves every column, with the readings a week, a month, three and six months ago. ` +
      `Source: ${plate.publisher || "U.S. Army Corps of Engineers"}.`;
  }

  // ---- The map: the lake gauges and their names ---------------------------------------------

  /* A lake's reading at the map's date: "76.9% full on December 31, 2026". */
  function readingOn(r) {
    const when = atlas.longDate(periodDate());
    return `${readingText(r)}${when ? ` on ${when}` : ""}`;
  }

  /* What a lake's symbol says on hover: its name and its reading at the map's date. */
  const hoverText = (r) => `${r.name}: ${readingOn(r)}`;

  function popupFor(r) {
    const facts = [["Reading date", ui.dateText(readingDate(r))]];
    if (plate.period !== "today") facts.push([`${STOP_WORDS[plate.period]} (${ui.dateText(periodDate())})`, readingText(r)]);
    const pool = floodPoolText(r);
    if (pool !== null) facts.push(["Flood pool", pool]);
    return ui.popupHtml({
      name: r.name,
      status: `${glyphSvg(r.pct_full, 7, { pattern: PATTERN })}<span>${esc(isMissing(r.pct_full) ? "Percent full not available" : `${ui.percent(r.pct_full)} full today`)}</span>`,
      facts,
    });
  }

  /*
    The lakes' layer, with the same controls as HubUI.pointLayer (show,
    select, reveal, has) and one more: redraw(), which draws every gauge
    again at the date the map shows. Clicking a lake chooses it (and, on
    narrow screens, opens its card); the map never moves for a click.
    Smaller lakes sit on top of bigger ones, so every lake can be clicked.
  */
  function lakeLayer(map, records, onPick) {
    const group = L.layerGroup().addTo(map);
    const entries = new Map();
    let selected = null;
    const zOf = (r) => Math.round(2000 - radiusOf(r) * 40);
    const iconFor = (r, on) => {
      const svg = glyphSvg(periodValue(r), radiusOf(r), { chosen: on, pattern: PATTERN });
      const px = Number((svg.match(/width="(\d+)"/) || [0, 20])[1]);
      return L.divIcon({ html: svg, className: "map-symbol hub-symbol lk-symbol", iconSize: [px, px], iconAnchor: [px / 2, px / 2], popupAnchor: [0, -px / 2] });
    };
    for (const r of records) {
      if (!Array.isArray(r.coords)) continue;
      const rid = String(r.id);
      const marker = L.marker([r.coords[1], r.coords[0]], { icon: iconFor(r, false), keyboard: false, title: hoverText(r), riseOnHover: true });
      marker.setZIndexOffset(zOf(r));
      ui.setCard(marker, true, () => popupFor(r));
      marker.on("click", () => onPick(rid));
      marker.addTo(group);
      entries.set(rid, { marker, record: r });
    }
    function restyle(entry, on) {
      entry.marker.options.title = hoverText(entry.record);
      entry.marker.setIcon(iconFor(entry.record, on));
      entry.marker.setZIndexOffset(on ? zOf(entry.record) + 5000 : zOf(entry.record));
    }
    return {
      show(ids) {
        for (const [rid, entry] of entries) {
          const want = ids.has(rid);
          const has = group.hasLayer(entry.marker);
          if (want && !has) group.addLayer(entry.marker);
          else if (!want && has) group.removeLayer(entry.marker);
        }
        plate.shownIds = ids;
        drawLabels();
      },
      select(rid) {
        const next = isMissing(rid) ? null : String(rid);
        if (selected && entries.has(selected)) {
          if (selected !== next) entries.get(selected).marker.closePopup(); // its card would cover the lake chosen now
          restyle(entries.get(selected), false);
        }
        selected = next;
        if (selected && entries.has(selected)) restyle(entries.get(selected), true);
      },
      /* Pan, without animation, only when a lake chosen in the table is out of view. */
      reveal(rid) {
        const entry = entries.get(String(rid));
        if (!entry) return;
        const ll = entry.marker.getLatLng();
        if (!map.getBounds().pad(-0.05).contains(ll)) map.panTo(ll, { animate: false });
      },
      has(rid) { return entries.has(String(rid)); },
      /* Whether a click also opens a lake's card on the map. */
      cards(on) { for (const { marker, record } of entries.values()) ui.setCard(marker, on, () => popupFor(record)); },
      redraw() { for (const [rid, entry] of entries) restyle(entry, rid === selected); },
    };
  }

  /*
    Set every shown lake's name and reading beside it (HubUI.mapLabel), the
    chosen lake's in bold, the way a printed plate letters its map. Each
    name may take the place the approved plate set it (LABELS, scaled to
    the map's present scale) or one of sixteen directions round its gauge,
    close by first and farther out on a leader (placesFor). A place costs
    for every pixel it overlaps another name, a gauge or one of the map's
    own controls (zoom buttons, the scale bar, the north arrow, the
    credit), for each line of words the state line runs through (a navy
    line under thin italic letters reads as a strike-through, whatever the
    halo; the approved offsets were set for V2's one map scale, so at other
    window sizes the line is tested, not assumed clear), and for each
    leader that crosses another name. Names are kept inside the frame. The
    whole map is laid out in a few fixed orders and the cheapest layout is
    kept, so crowded lakes (the White River lakes on the Arkansas line) are
    not boxed in by names placed before them. A name set away from its
    gauge gets a leader that stops at the gauge's edge (mapLabel draws a
    leader only when the name is more than its ring away).
    While the zoom level and the map's size stay the same (a drag, another
    date, another lake chosen), a name the reader has already found keeps
    its place round its gauge: any other place costs it MOVE_COST. So only a
    name that would now be cut by the frame or cover something moves, and
    at most a neighbor or two with it.
  */
  // What a place costs: each square pixel of overlap with another name, a
  // gauge or a control costs OVERLAP_COST, and each line of words the state
  // line runs through costs LINE_COST. Overlapping letters are never
  // acceptable, so even a sliver of overlap (about 20 square pixels) costs
  // more than a line the halo can still mask.
  const OVERLAP_COST = 50;
  const LINE_COST = 900;
  // Two names may move to spare one the state line, no more.
  const MOVE_COST = 400;

  /* The state line's segments in the map's pixels, for the names to keep off. */
  function outlineSegments(map) {
    const segs = [];
    for (const ring of plate.outline) {
      let prev = null;
      for (const [lon, lat] of ring) {
        const p = map.latLngToContainerPoint([lat, lon]);
        if (prev) segs.push([prev.x, prev.y, p.x, p.y]);
        prev = p;
      }
    }
    return segs;
  }

  /* True when the segment (x1, y1)-(x2, y2) passes through the box. */
  function segmentHitsBox([x1, y1, x2, y2], b) {
    const bx1 = b.x + b.w;
    const by1 = b.y + b.h;
    if (Math.max(x1, x2) < b.x || Math.min(x1, x2) > bx1 || Math.max(y1, y2) < b.y || Math.min(y1, y2) > by1) return false;
    const inside = (x, y) => x >= b.x && x <= bx1 && y >= b.y && y <= by1;
    if (inside(x1, y1) || inside(x2, y2)) return true;
    // The segment crosses the box when the box's corners are not all on one side of it.
    const side = (x, y) => Math.sign((x2 - x1) * (y - y1) - (y2 - y1) * (x - x1));
    const s = [side(b.x, b.y), side(bx1, b.y), side(b.x, by1), side(bx1, by1)];
    return !(s.every((v) => v > 0) || s.every((v) => v < 0));
  }
  // Pixels per degree of longitude the LABELS offsets were set for (the V2 plate).
  const LABEL_SCALE = 83;
  function drawLabels() {
    const map = plate.explorer && plate.explorer.map;
    if (!map) return;
    for (const label of plate.labels) label.remove();
    plate.labels = [];
    const size = map.getSize();
    if (!size.x || !size.y) return; // hidden: drawn again when the plate is shown
    const frame = map.getContainer().getBoundingClientRect();
    const boxOf = (el, pad = 0) => {
      const b = el.getBoundingClientRect();
      return { x: b.left - frame.left - pad, y: b.top - frame.top - pad, w: b.width + 2 * pad, h: b.height + 2 * pad };
    };
    const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    // What a name must not cover: the map's controls and every shown gauge.
    const blocked = [...map.getContainer().querySelectorAll(".leaflet-control")].filter((el) => el.offsetWidth).map((el) => boxOf(el, 4));
    // (only lakes in view: the names of the others would pile up along the frame)
    const view = map.getBounds();
    const lakes = plate.records.filter((r) => Array.isArray(r.coords) && view.contains([r.coords[1], r.coords[0]]) && (!plate.shownIds || plate.shownIds.has(String(r.id))));
    // On a map as narrow as a phone's the names cannot all fit, so only the
    // chosen lake is named there (a tap on any lake opens its card).
    const narrow = size.x < 560;
    const pointOf = (r) => map.latLngToContainerPoint([r.coords[1], r.coords[0]]);
    for (const r of lakes) {
      const p = pointOf(r);
      const rad = radiusOf(r) + (String(r.id) === plate.chosen ? 6 : 0) + 2;
      blocked.push({ x: p.x - rad, y: p.y - rad, w: 2 * rad, h: 2 * rad });
    }
    const segs = outlineSegments(map);
    // Each line of words is tested on its own (with 2 px to spare), so a
    // short reading under a long name may sit beside the line.
    // A line's box is its drawn words (a Range), not its block, which is
    // as wide as the longest line.
    const linesOf = (label) => {
      const at = label.getBoundingClientRect();
      return [...label.querySelectorAll(".at-maplabel__name, .at-maplabel__sub")].map((span) => {
        const range = document.createRange();
        range.selectNodeContents(span);
        const r = range.getBoundingClientRect();
        return { dx: r.left - at.left, dy: r.top - at.top, w: r.width, h: r.height };
      });
    };
    const crossings = (box, lines, near = segs) => lines.filter((l) => {
      const line = { x: box.x + l.dx - 2, y: box.y + l.dy - 1, w: l.w + 4, h: l.h + 2 };
      return near.some((seg) => segmentHitsBox(seg, line));
    }).length;
    /* Only the state line's segments that pass near a set of boxes (the
       test runs for every place of every name, so the rest of the line is
       left out first). */
    const segmentsNear = (boxes) => {
      const x0 = Math.min(...boxes.map((b) => b.x)) - 4;
      const y0 = Math.min(...boxes.map((b) => b.y)) - 4;
      const x1 = Math.max(...boxes.map((b) => b.x + b.w)) + 4;
      const y1 = Math.max(...boxes.map((b) => b.y + b.h)) + 4;
      return segs.filter(([ax, ay, bx, by]) => Math.max(ax, bx) >= x0 && Math.min(ax, bx) <= x1 && Math.max(ay, by) >= y0 && Math.min(ay, by) <= y1);
    };
    const a = map.latLngToContainerPoint([38, -94]);
    const b = map.latLngToContainerPoint([38, -93]);
    const k = Math.max(0.6, Math.min(1.5, (b.x - a.x) / LABEL_SCALE));
    // Every name is set on the map first (so it can be measured), each with
    // the places it may take, nearest first.
    const order = [...lakes].sort((x, y) => (String(y.id) === plate.chosen) - (String(x.id) === plate.chosen));
    const names = [];
    for (const r of order) {
      const chosen = String(r.id) === plate.chosen;
      if (narrow && !chosen) continue;
      const rad = radiusOf(r) + (chosen ? 6 : 0);
      // A lake whose dam is in another state says which ("69.9% full, Arkansas").
      const state = damState(r);
      const marker = ui.mapLabel(map, [r.coords[1], r.coords[0]], {
        text: r.name, sub: `${readingText(r)}${state ? `, ${state}` : ""}`, kind: chosen ? "chosen" : "water", side: "right", leader: true, ring: rad,
        onSelect: () => plate.pick(String(r.id)),
      });
      plate.labels.push(marker);
      const label = marker.getElement() && marker.getElement().querySelector(".at-maplabel");
      if (label) names.push({ r, label, p: pointOf(r), w: label.offsetWidth, h: label.offsetHeight, lines: linesOf(label), tries: placesFor(r, rad, label, k), box: null });
    }
    // What each place costs on its own (overlapping a gauge or a control,
    // the state line through its words) is worked out once.
    const placeAt = (name, box, near) => ({
      box, base: OVERLAP_COST * blocked.reduce((sum, o) => sum + overlap(box, o), 0) + LINE_COST * crossings(box, name.lines, near),
    });
    const viewKey = `${map.getZoom()} ${size.x} ${size.y}`;
    if (!plate.places || plate.places.viewKey !== viewKey) plate.places = { viewKey, at: new Map() };
    /* The name's box where it was last set round its gauge, or null when that is not whole inside the frame. */
    const presentBox = (name) => {
      const was = plate.places.at.get(String(name.r.id));
      if (!was) return null;
      // Left of its gauge, a longer or shorter reading leaves the end near the gauge where it was.
      const x = name.p.x + was.x + (was.x + was.w / 2 < 0 ? was.w - name.w : 0);
      const y = name.p.y + was.y;
      const whole = x > 5.5 && y > 5.5 && x + name.w < size.x - 5.5 && y + name.h < size.y - 5.5;
      return whole ? { x, y, w: name.w, h: name.h } : null;
    };
    for (const name of names) {
      // Kept inside the frame, 6 px from its edge.
      const boxes = name.tries.map((t) => ({
        x: Math.max(6, Math.min(size.x - 6 - name.w, name.p.x + t.x)),
        y: Math.max(6, Math.min(size.y - 6 - name.h, name.p.y + t.y)),
        w: name.w, h: name.h,
      }));
      const near = segmentsNear(boxes);
      name.places = boxes.map((box) => placeAt(name, box, near));
      name.present = presentBox(name);
      if (name.present) {
        for (const place of name.places) place.base += MOVE_COST;
        name.places.unshift(placeAt(name, name.present, segmentsNear([name.present])));
      }
    }
    // A leader that runs through another name's words strikes them through,
    // whichever of the two names is placed first: a place costs for its own
    // leader crossing other names and for its box lying on their leaders.
    const leaderOf = (name, box) => {
      const cx = Math.max(box.x, Math.min(box.x + box.w, name.p.x));
      const cy = Math.max(box.y, Math.min(box.y + box.h, name.p.y));
      return Math.hypot(cx - name.p.x, cy - name.p.y) < 4 ? null : [cx, cy, name.p.x, name.p.y];
    };
    const pad = (n) => ({ x: n.box.x - 3, y: n.box.y - 2, w: n.w + 6, h: n.h + 4 });
    /* A name takes the first of its places that costs nothing, else the cheapest. */
    const placeOne = (name) => {
      const set = names.filter((n) => n !== name && n.box);
      const around = set.map(pad);
      const leaders = set.map((n) => leaderOf(n, n.box)).filter(Boolean);
      let best = null;
      for (const place of name.places) {
        let cost = place.base;
        if (cost >= (best ? best.cost : Infinity)) continue;
        const box = place.box;
        cost += OVERLAP_COST * around.reduce((sum, o) => sum + overlap(box, o), 0);
        const own = leaderOf(name, box);
        if (own) cost += LINE_COST * around.filter((o) => segmentHitsBox(own, o)).length;
        const inner = { x: box.x + 1, y: box.y + 1, w: box.w - 2, h: box.h - 2 };
        cost += LINE_COST * leaders.filter((seg) => segmentHitsBox(seg, inner)).length;
        if (!best || cost < best.cost) best = { box, cost };
        if (cost === 0) break;
      }
      name.box = best.box;
      name.cost = best.cost;
    };
    /* Lay every name out in this order, then place again each name that
       still costs something, with the others where they are. Returns the
       total cost and the boxes. */
    const layout = (sequence) => {
      for (const name of names) name.box = null;
      for (const name of sequence) placeOne(name);
      for (let pass = 0; pass < 3; pass++) for (const name of sequence) if (name.cost > 0) placeOne(name);
      return { total: names.reduce((sum, n) => sum + n.cost, 0), boxes: names.map((n) => n.box) };
    };
    // Several orders are tried and the cheapest whole layout is kept: the
    // chosen lake first, then the crowded lakes first (the White River lakes
    // on the Arkansas line, the Kansas City lakes), and a few fixed shuffles,
    // so the same map always gets the same names. Names with a place come
    // before new ones in the first.
    const crowd = (name) => names.filter((n) => Math.hypot(n.p.x - name.p.x, n.p.y - name.p.y) < 140).length;
    const chosenFirst = (a, b) => (String(b.r.id) === plate.chosen) - (String(a.r.id) === plate.chosen);
    const byCrowd = [...names].sort((a, b) => chosenFirst(a, b) || crowd(b) - crowd(a));
    const placedFirst = [...names].sort((a, b) => !!b.present - !!a.present);
    const orders = [placedFirst, byCrowd, [...byCrowd].reverse().sort(chosenFirst)];
    let seed = 7;
    const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 4; i++) orders.push([...names].map((n) => [random(), n]).sort((a, b) => a[0] - b[0]).map(([, n]) => n).sort(chosenFirst));
    let best = null;
    for (const sequence of orders) {
      const result = layout(sequence);
      if (!best || result.total < best.total) best = result;
      if (best.total === 0) break;
    }
    names.forEach((name, i) => {
      name.box = best.boxes[i];
      plate.places.at.set(String(name.r.id), { x: name.box.x - name.p.x, y: name.box.y - name.p.y, w: name.w });
    });
    // Place each box (mapLabel's own offset is replaced by this one); the
    // leader is measured from it on the next frame.
    for (const name of names) {
      name.label.style.transform = "none";
      name.label.style.left = `${(name.box.x - name.p.x).toFixed(1)}px`;
      name.label.style.top = `${(name.box.y - name.p.y).toFixed(1)}px`;
    }
  }

  /*
    The places a lake's name may take, as the top left corner of its box
    from the gauge's center. The approved place first (the name's first
    line on the offset's line, as the plate set it); then sixteen
    directions round the gauge, close by first and then farther out on a
    leader: the box's near edge (or its middle, straight above, below or
    beside) sits that far from the gauge in that direction.
  */
  function placesFor(r, rad, label, k) {
    const w = label.offsetWidth;
    const h = label.offsetHeight;
    const near = rad + 3;
    const tries = [];
    const set = LABELS[r.id];
    if (set) tries.push({ x: set.side === "left" ? set.dx * k - w : set.dx * k, y: set.dy * k - 14 });
    for (const d of [near, near + 14, near + 28, near + 44, near + 62, near + 84]) {
      for (let i = 0; i < 16; i++) {
        const angle = (i * Math.PI) / 8;
        const ax = d * Math.cos(angle);
        const ay = d * Math.sin(angle);
        const x = Math.cos(angle) > 0.3 ? ax : Math.cos(angle) < -0.3 ? ax - w : ax - w / 2;
        const y = Math.sin(angle) > 0.3 ? ay : Math.sin(angle) < -0.3 ? ay - h : ay - h / 2;
        tries.push({ x, y });
      }
    }
    return tries;
  }

  function mapCaptionText() {
    const outside = plate.records.filter((r) => r.in_missouri === false);
    // "Bull Shoals Lake and Norfork Lake have their dams in Arkansas.", one
    // sentence per state (or "in another state" when the state is not known).
    const byState = new Map();
    for (const r of outside) {
      const where = damState(r) ? `in ${damState(r)}` : "in another state";
      byState.set(where, [...(byState.get(where) || []), r.name]);
    }
    const outsideWords = [...byState].map(([where, names]) => `${listWords(names)} ${names.length === 1 ? "has its dam" : "have their dams"} ${where}.`).join(" ");
    const chosen = plate.chosen ? plate.byId.get(plate.chosen) : null;
    const when = atlas.longDate(periodDate());
    return [
      "Each lake as a gauge: the circle is filled with water to its percent full, so the level reads without telling colors apart, and a larger circle has a larger conservation pool.",
      "A dashed circle has a level but no percent full.",
      outsideWords,
      chosen ? `${chosen.name} is chosen.` : "",
      when ? `Readings of ${when}${plate.period === "today" ? "" : ` (${STOP_WORDS[plate.period].toLowerCase()}), the date set with the gold dot or in the sentence above the map`}.` : "",
      "Hover a lake for its name; clicking chooses it and never moves the map.",
      `Source: ${plate.publisher || "U.S. Army Corps of Engineers"}.`,
    ].filter(Boolean).join(" ");
  }

  // ---- The date the map shows ---------------------------------------------------------------

  /* Show the map (gauges, names, key counts and captions) at another stop.
     from: "ruler", "lake-ruler" or "sentence", so the control the visitor
     used is not set again under their hand, or "address" (a link, Back or
     Forward). */
  function setPeriod(key, from) {
    if (!STOP_KEYS.includes(key) || key === plate.period) return;
    plate.period = key;
    const i = STOP_KEYS.indexOf(key);
    if (plate.stateRuler && from !== "ruler") plate.stateRuler.set(i);
    if (plate.lakeRuler && from !== "lake-ruler") plate.lakeRuler.set(i);
    if (plate.blanks && from !== "sentence") plate.blanks.date.value = key;
    const layer = plate.explorer.layer();
    if (layer) layer.redraw();
    // The key counts follow the map's date: the explorer counts them again
    // when its filters are applied, so one of them is applied once more. It
    // then writes the address too, with this date (config.settings).
    reapplyFilters(); // this also places the lakes' names again (lakeLayer's show)
    const keyNoteEl = plate.container.querySelector(".hub-key__note");
    if (keyNoteEl) keyNoteEl.textContent = keyNote();
    atlas.caption(plate.explorer.mapFigure, mapCaptionText());
    // The title, the head's date line and the rail's answer state the date
    // the map shows, not the data date, once another stop is chosen.
    const head = plate.container.querySelector(".at-head");
    if (head) atlas.setDate(head, periodDate());
    drawHeadline();
    if (from === "address") return;
    const when = atlas.longDate(periodDate());
    ui.announce(`The map shows readings of ${when || "a date that is not available"}${key === "today" ? "" : `, ${STOP_WORDS[key].toLowerCase()}`}.`);
  }

  // ---- The sentence's blanks (the plate's controls) ------------------------------------------

  /* The explorer's own filter field for one filter (kept out of sight). */
  const hiddenSelect = (key) => plate.container.querySelector(`#lakes-filter-${key}`);

  /* Set one of the explorer's filters, as if its own field had changed. */
  function setFilter(key, value) {
    const select = hiddenSelect(key);
    if (!select) return;
    select.value = value;
    select.dispatchEvent(new Event("change"));
  }

  /* Apply the filters again (so the key counts the lakes at the map's date). */
  function reapplyFilters() {
    const select = hiddenSelect("where");
    if (select) select.dispatchEvent(new Event("change"));
  }

  // Each filter's value for a lake, the same as the explorer's filters.
  const FILTERS = [
    { key: "where", label: "Lakes", allLabel: "All lakes", value: (r) => (typeof r.in_missouri === "boolean" ? (r.in_missouri ? "Missouri" : "Another state") : null), optionLabel: (v) => (v === "Missouri" ? "Dam in Missouri" : "Dam in another state"), order: (v) => (v === "Missouri" ? 0 : 1), missingLabel: "Not known" },
    { key: "basin", label: "River basin", allLabel: "All river basins", value: (r) => r.river_basin, missingLabel: "River basin not available" },
    { key: "district", label: "Corps district", allLabel: "All lakes", value: (r) => r.corps_district, missingLabel: "Not a Corps lake" },
  ];

  /* True when a lake passes the filters set in the sentence, leaving out one. */
  function passes(r, except) {
    for (const f of FILTERS) {
      if (f.key === except) continue;
      const want = plate.blanks ? plate.blanks[f.key].value : "";
      if (!want) continue;
      const have = f.value(r);
      if (want === "__none__" ? !isMissing(have) : String(have) !== want) return false;
    }
    return true;
  }

  /* The first blank's words count the lakes the other two leave: "all 15
     lakes", "the 13 lakes in Missouri", "the 2 lakes with dams in another state". */
  function whichWords(value) {
    const pool = plate.records.filter((r) => passes(r, "where"));
    const n = value ? pool.filter((r) => (value === "__none__" ? isMissing(FILTERS[0].value(r)) : FILTERS[0].value(r) === value)).length : pool.length;
    const lakes = n === 1 ? "lake" : "lakes";
    if (!value) return n === 0 ? "no lakes" : n === 1 ? "the one lake" : `all ${n} lakes`;
    if (n === 0) return value === "Missouri" ? "no lakes in Missouri" : "no lakes with dams in another state";
    if (value === "Missouri") return `the ${n} ${lakes} in Missouri`;
    if (value === "Another state") return `the ${n} ${lakes} with ${n === 1 ? "its dam" : "dams"} in another state`;
    return `the ${n} ${lakes} not known to be in Missouri`;
  }

  /* Rewrite the first blank's choices after any filter changes. */
  function refreshWhich() {
    if (!plate.blanks) return;
    for (const option of plate.blanks.where.options) option.textContent = whichWords(option.value);
    fitSelect(plate.blanks.where);
  }

  /* A blank's width follows its chosen words (HubAtlas.blank does this on
     a change; this does it when the words themselves change). Browsers
     that size a select to its words ("field-sizing") need nothing. */
  const SIZES_ITSELF = typeof CSS !== "undefined" && CSS.supports && CSS.supports("field-sizing", "content");
  let measurer = null;
  function fitSelect(select) {
    if (SIZES_ITSELF) return;
    const option = select.options[select.selectedIndex];
    if (!option) return;
    measurer = measurer || document.createElement("canvas").getContext("2d");
    measurer.font = '650 16.2px "Archivo", Arial, sans-serif';
    select.style.width = `${Math.ceil(measurer.measureText(option.textContent).width) + 22}px`;
  }

  /* The sentence under the title, once the data are in: its blanks take
     their choices from the explorer's own filter fields, so the values match. */
  function buildSentence() {
    const optionsOf = (key, words) => [...(hiddenSelect(key) || { options: [] }).options].map((o) => ({ value: o.value, label: words(o.value) }));
    const basinWords = (v) => (!v ? "every river basin" : v === "__none__" ? "no listed river basin" : `the ${v} basin`);
    const districtWords = (v) => (!v ? "every Corps district" : v === "__none__" ? "no Corps district" : `the ${v}`);
    const onFilter = (key) => (value) => {
      setFilter(key, value);
      refreshWhich();
      const count = plate.container.querySelector(".hub-count");
      if (count) ui.announce(count.textContent);
    };
    const where = atlas.blank({ id: "lakes-blank-where", label: "Lakes", options: optionsOf("where", whichWords), value: "", onChange: onFilter("where") });
    const basin = atlas.blank({ id: "lakes-blank-basin", label: "River basin", options: optionsOf("basin", basinWords), value: "", onChange: onFilter("basin") });
    const district = atlas.blank({ id: "lakes-blank-district", label: "Corps district", options: optionsOf("district", districtWords), value: "", onChange: onFilter("district") });
    const dateOptions = [...STOP_KEYS].reverse().map((key) => {
      const long = atlas.longDate(stopDate(plate.dataDate, key)) || `${STOP_WORDS[key]} (date not available)`;
      return { value: key, label: key === "today" ? long : `${long} (${STOP_WORDS[key].toLowerCase()})` };
    });
    const date = atlas.blank({ id: "lakes-blank-date", label: "Date the map shows", options: dateOptions, value: plate.period, onChange: (key) => setPeriod(key, "sentence") });
    plate.blanks = { where, basin, district, date };
    const sentence = plate.container.querySelector("#lakes-sentence");
    if (sentence) sentence.replaceChildren("Showing ", where, " in ", basin, " and ", district, ", on ", date, ".");
    // An address can set the explorer's filters: the blanks then say so.
    for (const key of ["where", "basin", "district"]) {
      const follow = () => { plate.blanks[key].value = hiddenSelect(key).value; fitSelect(plate.blanks[key]); refreshWhich(); };
      hiddenSelect(key).addEventListener("change", follow);
      follow();
    }
  }

  // ---- The rail: the answer and the look-back ruler -------------------------------------------

  /* "Down from 91.4 percent a year ago and 88.8 percent a week ago." ("a
     year earlier" for a kept total, whose year counts back from its own day.) */
  function sinceWords(group) {
    const now = group.pct_full;
    const ago = countsFrom(group, plate.dataDate) === plate.dataDate ? "ago" : "earlier";
    const parts = [["1yr", `a year ${ago}`], ["1wk", `a week ${ago}`]]
      .map(([key, when]) => ({ when, then: group[`lb_${key}`] }))
      .filter((p) => !isMissing(p.then) && !isMissing(now))
      .map((p) => {
        const d = Number(now.toFixed(1)) - Number(p.then.toFixed(1));
        return { ...p, dir: Math.abs(d) < 0.05 ? "same" : d < 0 ? "down" : "up" };
      });
    if (!parts.length) return "";
    const phrase = (p) => (p.dir === "same" ? `the same as ${p.when}` : `${pct1(p.then)} percent ${p.when}`);
    const head = (dir) => (dir === "down" ? "Down from" : dir === "up" ? "Up from" : "");
    if (parts.length === 2 && parts[0].dir === parts[1].dir && parts[0].dir !== "same") {
      return `${head(parts[0].dir)} ${phrase(parts[0])} and ${phrase(parts[1])}.`;
    }
    const one = (p) => (p.dir === "same" ? `The same as ${p.when}` : `${head(p.dir)} ${phrase(p)}`);
    return `${parts.map((p, i) => (i === 0 ? one(p) : one(p).replace(/^./, (c) => c.toLowerCase()))).join("; ")}.`;
  }

  /* The headline (the answer and the ruler's place), the notes. The second file is lake_groups.json, as loadOrWhy gives it. */
  function summaryParts(lakesFile, { file: groupsFile, why }) {
    const all = (groupsFile && groupsFile.data) || [];
    const g = all.find((x) => x && x.group_id === "missouri_only") || all.find((x) => x && x.group_type === "Statewide") || null;
    const levelOnly = plate.records.filter((r) => isMissing(r.pct_full)).map((r) => r.name);
    const notes = `${ui.asOf(ui.fileDate(lakesFile), { what: "Lake readings", source: ui.fileSource(lakesFile) })}
      <p class="hub-help">${esc(HELP)}${levelOnly.length ? ` ${esc(listWords(levelOnly))} ${levelOnly.length === 1 ? "reports" : "report"} a level only.` : ""} ${esc(SEASON_NOTE)}</p>
      <p class="hub-help">${g && storageWords(g) ? `${esc(storageWords(g))} ` : ""}${esc(POOL_NOTE)}</p>`;
    if (!g) {
      return {
        headline: `<p class="hub-lead">The total for lakes in Missouri is not available.</p>
          <p class="lk-answer-more">${esc(ui.whyWords(why, "the lake group file"))} Each lake's own reading is on the map and in the table.</p>
          <p><button type="button" class="button button--secondary hub-again">Try again</button></p>`,
        notes,
      };
    }
    return {
      headline: `<p class="hub-lead">${leadHtml(g)}</p>
        <p class="lk-answer-more">${esc(moreText(g))}</p>
        <div class="lk-ruler-slot"></div>`,
      notes,
      group: g,
    };
  }

  /*
    The answer's first line, for the date the map shows: "Lakes in
    Missouri are 88.0 percent full." today; for a look-back, "On November
    30, 2026 (1 month ago), lakes in Missouri were 87.1 percent full.", so
    the rail always describes what the map shows.
  */
  function leadHtml(g, key = plate.period) {
    const name = g.group_name || "Lakes in Missouri";
    if (key === "today" && isOlder(g, plate.dataDate) && !isMissing(g.pct_full)) {
      return `${esc(name)} were <b>${pct1(g.pct_full)} percent</b> full on ${esc(atlas.longDate(g.as_of))}.`;
    }
    if (key === "today") {
      return isMissing(g.pct_full) ? `${esc(name)}: percent full ${NA}.` : `${esc(name)} are <b>${pct1(g.pct_full)} percent</b> full.`;
    }
    const when = atlas.longDate(stopDate(countsFrom(g, plate.dataDate), key));
    const on = `On ${when || `a date ${NA}`} (${STOP_WORDS[key].toLowerCase()})`;
    const lower = name.replace(/^./, (c) => c.toLowerCase());
    const then = valueAt(g, key);
    return isMissing(then) ? `${esc(on)}, the percent full of ${esc(lower)} is ${NA}.` : `${esc(on)}, ${esc(lower)} were <b>${pct1(then)} percent</b> full.`;
  }

  /* The answer's second line: the change since a year and a week ago and the
     lakes not counted (or how many are, when the records can't name the others);
     for a look-back it first says where they are today. An older total is dated
     instead. Kept short, so the key starts in the first screen; the storage is in
     the notes (storageWords). */
  function moreText(g, key = plate.period) {
    const left = notCountedWords(g, plate.byId) || (isMissing(g.lakes_counted) ? "" : `${g.lakes_counted} of the ${g.lakes_total} lakes are counted.`);
    if (key === "today") return [keptWords(g), sinceWords(g), left].filter(Boolean).join(" ");
    const older = isOlder(g, plate.dataDate);
    const day = older ? `On ${atlas.longDate(g.as_of)}` : "Today";
    const then = isMissing(g.pct_full) ? `${day} their percent full is ${NA}.` : `${day} they ${older ? "were" : "are"} ${pct1(g.pct_full)} percent full.`;
    return [then, left].filter(Boolean).join(" ");
  }

  /* The water behind the answer, for the notes: "Lakes in Missouri, January 1, 2027: 11 of the 13 lakes have a percent
     full; their conservation pools hold 3,634,583 of 4,140,316 acre-feet." */
  function storageWords(g) {
    if (isMissing(g.lakes_counted) || isMissing(g.storage_af) || isMissing(g.capacity_af)) return "";
    return `${g.group_name || "Lakes in Missouri"}, ${atlas.longDate(g.as_of) || `date ${NA}`}: ${g.lakes_counted} of the ${g.lakes_total} lakes have a percent full; their conservation pools hold ${ui.number(g.storage_af, 0)} of ${ui.number(g.capacity_af, 0)} acre-feet.`;
  }

  /* Write the answer again for the date the map shows. */
  function drawHeadline() {
    if (!plate.group || !plate.container) return;
    const lead = plate.container.querySelector(".hub-headline .hub-lead");
    const more = plate.container.querySelector(".hub-headline .lk-answer-more");
    if (lead) lead.innerHTML = leadHtml(plate.group);
    if (more) more.textContent = moreText(plate.group);
  }

  /* Figure 2 in the rail: the group's six readings, whose gold dot sets the map's date. */
  function placeStateRuler(group) {
    const slot = plate.container.querySelector(".lk-ruler-slot");
    if (!slot || !group) return;
    const stops = groupStops(group, plate.dataDate);
    plate.stateRuler = lookbackRuler({
      stops, selected: STOP_KEYS.indexOf(plate.period), name: group.group_name || "Lakes in Missouri",
      label: "Date the map shows", onChange: (key) => setPeriod(key, "ruler"),
    });
    const fig = atlas.figure({
      plate: plateNo(),
      title: `${group.group_name || "Lakes in Missouri"} at six readings.`,
      caption: "Drag the gold dot, or use the arrow keys, to set the map's date. The stops are not to a time scale.",
      body: plate.stateRuler.el,
    });
    fig.classList.add("lk-rulerfig");
    slot.replaceWith(fig);
  }

  // ---- The chosen lake's card ----------------------------------------------------------------

  /* The day a lake's release is the average of: "Dec 29", or "Dec 31, 2026"
     in another year than the other readings. */
  const releaseDay = (r) => (isMissing(r.outflow_date) ? `date ${NA}` : ui.shortDate(r.outflow_date, plate.dataDate));

  /* The release, which is a whole day's average and usually a day or two
     older than the level: "Released an average of 7,989 cfs on Dec 29." */
  function releaseWords(r) {
    if (isMissing(r.outflow_cfs)) return `Release ${NA}.`;
    const average = `Released an average of ${ui.number(r.outflow_cfs, 0)} cfs`;
    return isMissing(r.outflow_date) ? `${average} (${releaseDay(r)}).` : `${average} on ${releaseDay(r)}.`;
  }

  /* What two lakes' percent full leaves unsaid: a few words on the card,
     beside the numbers they explain (after "the top of its"), and the reason
     in full under the facts. */
  const LAKE_NOTES = {
    PODT: {
      top: "conservation pool, where it reads about 92 percent, not 100",
      why: "At the top of its conservation pool this lake reads about 92 percent full, because the storage the Corps reports at that level is about 92 percent of the pool size it publishes.",
    },
    WAPP: {
      top: "winter pool; the summer pool is about 5 ft higher",
      why: "The Corps' data give only this lake's winter pool. The St. Louis District keeps the lake about 5 ft higher from about May to mid-December, so in those months it reads full, with water in its flood pool, when it is at its normal level.",
    },
  };

  /* "6.59 ft below the top of its conservation pool. Released an average of 2,470 cfs on Dec 29. Taney County, Little Rock District." */
  function cardWords(r) {
    const words = [];
    const ft = r.ft_above_cons_top;
    if (isMissing(ft)) words.push(`Feet from the top of its conservation pool: ${NA}.`);
    else {
      const v = Number(ft.toFixed(2));
      const top = `the top of its ${LAKE_NOTES[r.id] ? LAKE_NOTES[r.id].top : "conservation pool"}`;
      if (v > 0) words.push(`${v.toFixed(2)} ft into its flood pool, above ${top}.`);
      else if (v < 0) words.push(`${(-v).toFixed(2)} ft below ${top}.`);
      else words.push(`At ${top}.`);
    }
    words.push(releaseWords(r));
    const where = isMissing(r.county) ? (r.in_missouri === false ? `Dam in ${damState(r) || "another state"}` : null) : r.county;
    const who = isMissing(r.corps_district) ? "not a Corps lake" : districtShort(r.corps_district);
    words.push(`${where ? `${where}, ` : ""}${who}.`.replace(/^./, (c) => c.toUpperCase()));
    return words.join(" ");
  }

  /* The note after the facts, about the ruler: the highest of its six readings, any missing, and its gold dot. */
  function extremesWords(stops) {
    const have = stops.filter((s) => !isMissing(s.value));
    const words = [];
    if (have.length) {
      const top = Math.max(...have.map((s) => s.value));
      const at = have.filter((s) => s.value === top);
      if (top >= 99.95) {
        words.push(at.length === have.length ? `The lake stood full at ${have.length === 6 ? "all six" : `all ${have.length}`} readings in the figure.` : `Of the six readings in the figure, the lake stood full on ${listWords(at.map((s) => atlas.longDate(s.date) || NA))}.`);
      } else {
        words.push(`The highest of the six readings in the figure was ${pct1(top)} percent, on ${atlas.longDate(at[0].date) || NA}.`);
      }
    }
    const missing = stops.filter((s) => isMissing(s.value));
    if (missing.length && have.length) words.push(`Not available: ${listWords(missing.map((s) => s.words.toLowerCase()))}.`);
    words.push("The figure's gold dot sets the map's date too.");
    return words.join(" ");
  }

  /* The line under the card's percent: the gauge the map and its key draw for
     today's class, then the words ("full, Dec 31"). The class itself is in
     words for screen readers; a lake with no percent full has the empty gauge. */
  function underPercent(r, words) {
    const line = atlas.el("small", {});
    const bin = ui.lakeScale.bin(r.pct_full);
    line.innerHTML = `${glyphSvg(r.pct_full, 7, { pattern: PATTERN })}<span>${esc(words)}${bin ? `<span class="visually-hidden"> (class: ${esc(bin.label)})</span>` : ""}</span>`;
    return line;
  }

  /* The details of one lake: its card (a figure, with its own ruler), its
     facts (what the card does not say first, what it does say last), the
     card's note and a chart of its past year. Returns their title. */
  function details(r, body, stillWanted) {
    plate.chosen = String(r.id);
    body.replaceChildren();
    const date = readingDate(r);
    const big = atlas.el("p", { class: "lk-card__big" });
    if (isMissing(r.pct_full)) big.append(atlas.el("span", { class: "lk-card__na" }, NA), underPercent(r, "percent full; this lake reports a level only"));
    else big.append(`${pct1(r.pct_full)}%`, underPercent(r, `full, ${ui.shortDate(date, plate.dataDate)}`));
    const card = atlas.el("div", { class: "lk-card" },
      atlas.el("div", { class: "lk-card__top" }, atlas.el("p", { class: "lk-card__words" }, cardWords(r)), big));
    const stops = datedStops(stopsFor(r, plate.dataDate), date, plate.dataDate);
    const hasRuler = stops.some((s) => !isMissing(s.value));
    plate.lakeRuler = null;
    if (hasRuler) {
      plate.lakeRuler = lookbackRuler({
        stops, selected: STOP_KEYS.indexOf(plate.period), name: r.name,
        label: `Date the map shows (${r.name}'s readings)`, onChange: (key) => setPeriod(key, "lake-ruler"),
      });
      card.append(plate.lakeRuler.el);
    } else {
      card.append(atlas.el("p", { class: "lk-card__none" }, `Percent full is ${NA} at any of the six readings: ${r.name} reports a lake level only.`));
    }
    body.append(atlas.figure({ plate: plateNo(), title: hasRuler ? "Percent full at six readings." : `${r.name}, latest reading.`, body: card }));

    const note = hasRuler ? extremesWords(stops) : "";
    const elevationNote = isMissing(r.elev_ft) ? NA : `${ui.withUnit(r.elev_ft, "ft", 2)} on ${ui.dateText(r.obs_date)}`;
    const floodPool = floodPoolText(r);
    body.insertAdjacentHTML("beforeend", `
      ${ui.facts([
        ["Water stored (conservation pool)", ui.withUnit(r.cons_storage_af, "acre-ft", 0)],
        ["Conservation pool capacity", ui.withUnit(r.cons_capacity_af, "acre-ft", 0)],
        ["Lake level", elevationNote],
        ["Top of conservation pool", ui.withUnit(r.top_cons_ft, "ft", 2)],
        ["River basin", r.river_basin],
        ["Data status", null, ui.statusHtml(r.data_status)],
        ["Operated by", r.owner],
        ["Percent full (conservation pool)", isMissing(r.pct_full) ? NA : `${ui.percent(r.pct_full)} on ${ui.dateText(date)}`],
        ...(floodPool === null ? [] : [["Flood pool", floodPool]]),
        ["Outflow", isMissing(r.outflow_cfs) ? NA : `${ui.withUnit(r.outflow_cfs, "cfs")}, daily average, ${releaseDay(r)}`],
        ["County", isMissing(r.county) && r.in_missouri === false ? `Dam in ${damState(r) || "another state"}` : r.county],
        ["Corps district", isMissing(r.corps_district) ? "Not a Corps lake" : r.corps_district],
      ])}
      ${LAKE_NOTES[r.id] ? `<p class="hub-figure-note">${esc(LAKE_NOTES[r.id].why)}</p>` : ""}
      ${note ? `<p class="hub-figure-note">${esc(note)}</p>` : ""}
      <div class="hub-chart-slot">${ui.loadingHtml("Loading this lake's history", 2)}</div>`);
    const slot = body.querySelector(".hub-chart-slot");
    ui.loadOrWhy(`history/lakes/${encodeURIComponent(r.id)}.json`).then(({ file, why }) => {
      if (!stillWanted()) return;
      if (!file || !Array.isArray(file.series)) {
        slot.classList.add("is-empty");
        slot.innerHTML = ui.noChartHtml(why, { title: "No chart for this lake.", text: "There are no daily readings for it. Its six readings are in the figure above." });
        return;
      }
      const meta = file.metadata || {};
      // Lakes without published storage give elevation in feet instead.
      const isPercent = !/^ft|feet/i.test(String(meta.unit || ""));
      ui.lineChart(slot, {
        title: isPercent ? "Percent full, past year" : "Lake level, past year",
        yLabel: isPercent ? "Percent of the conservation pool full" : "Lake level (ft above sea level)",
        tableLabel: isPercent ? "Percent full (%)" : "Lake level (ft)",
        series: file.series,
        top: isPercent ? 100 : null,
        valueText: isPercent ? (v) => (isMissing(v) ? NA : `${ui.percent(v)} full`) : (v) => ui.withUnit(v, "ft", 2),
        // The file's own label says what each value is (and, for lakes
        // shown in feet, why percent full is not available, in a sentence
        // that ends with its own period).
        note: `${meta.label ? `${String(meta.label).replace(/\.$/, "")}. ` : "Daily readings. "}${ui.fileDate(file) ? `Data as of ${ui.dateText(ui.fileDate(file))}.` : ""}`,
      });
    });
    return r.name;
  }

  // ---- Ask next -----------------------------------------------------------------------------

  /* The river basin group a lake belongs to (lake_groups.json), or null. */
  function basinGroupOf(r) {
    return plate.groups.find((g) => g.group_type === "River basin" && (g.members || []).map(String).includes(String(r.id))) || null;
  }

  function askItems() {
    const chosen = plate.chosen ? plate.byId.get(plate.chosen) : null;
    const basin = chosen ? basinGroupOf(chosen) : null;
    const county = chosen && plate.countyIds ? plate.countyIds.get(chosen.county) : null;
    const tableLabel = plate.explorer ? atlas.figureLabel(plate.explorer.tableFigure) : "";
    return [
      { question: "Which lakes fell most in the past year?", plate: tableLabel || "The table", href: "#/lakes", action: "sort" },
      { question: "Are the rivers below the dams running low?", plate: 4, href: "#/streamflow?condition=any" }, // every gage, whatever was filtered there before
      // With its county, or the Drought tab would show the one chosen there before. That tab knows no lake whose dam is in Arkansas.
      chosen && chosen.in_missouri === false
        ? { question: "Where in Missouri is the drought worst?", plate: 6, href: "#/drought?division=any&id=none" }
        : { question: chosen ? `Is there drought around ${chosen.name}?` : "Is there drought near the lakes?", plate: 6, href: county ? `#/drought?id=${county}` : null },
      basin
        ? { question: `How full is the ${basin.group_name || "river"} basin's group of lakes?`, plate: 3, href: `#/groups?id=${encodeURIComponent(basin.group_id)}` }
        : { question: "How full is each river basin's group of lakes?", plate: 3 },
      ...(plate.groups.some((g) => g.group_id === UPPER_ID)
        ? [{ question: "How much water do the reservoirs upstream on the Missouri River hold?", plate: 3, href: `#/groups?id=${UPPER_ID}` }] : []),
    ];
  }

  /* Each county's id on the Drought tab, by its name ("Cedar County"). Asked for when a lake is first chosen. */
  async function loadCountyIds() {
    plate.countyIds = new Map();
    const file = await ui.load("drought_by_county.json");
    if (!file || !file.data) { plate.countyIds = null; return; } // asked again at the next choice
    for (const [geoid, county] of Object.entries(file.data)) plate.countyIds.set(county.county_name, geoid);
    drawAskNext();
  }

  /* Draw Ask next again (it names the chosen lake and its basin). The
     first question sorts the table by the change in the past year and
     brings it into view. */
  function drawAskNext() {
    const section = plate.container.querySelector(".hub-asknext");
    if (!section) return;
    const items = askItems();
    const list = atlas.askNext(items);
    const old = section.querySelector(".at-next");
    if (old) old.replaceWith(list); else section.appendChild(list);
    const links = list.querySelectorAll("a");
    items.forEach((item, i) => {
      if (item.action !== "sort" || !links[i]) return;
      links[i].addEventListener("click", (event) => {
        event.preventDefault();
        const header = plate.container.querySelector('#lakes-table thead button[data-key="change"]');
        if (header && header.closest("th").getAttribute("aria-sort") !== "ascending") header.click();
        plate.explorer.tableFigure.scrollIntoView({ block: "start" });
        if (header) header.focus({ preventScroll: true });
      });
    });
  }

  // ---- Loading -----------------------------------------------------------------------------

  /* The group totals came: the rail's ruler, and the basin group that Ask next names. */
  function takeTotals(parts, groupsFile) {
    plate.groups = ((groupsFile && groupsFile.data) || []).filter(Boolean);
    plate.group = parts.group || null;
    placeStateRuler(plate.group);
    drawAskNext();
  }

  /* The group totals did not load with the lakes: ask for them again, and write the answer. */
  async function refill() {
    if (plate.group) return;
    const totals = await ui.loadOrWhy("lake_groups.json");
    const parts = summaryParts(plate.lakesFile, totals);
    plate.explorer.showParts(parts);
    takeTotals(parts, totals.file);
  }

  /* Load the lake file and the group totals, then fill the plate (or say what is missing). */
  async function loadData() {
    const [lakesFile, totals, outlineFile] = await Promise.all([ui.load("lakes.geojson"), ui.loadOrWhy("lake_groups.json"), ui.load("missouri_outline.geojson")]);
    plate.outline = [];
    for (const f of (outlineFile && outlineFile.features) || []) {
      const g = f.geometry || {};
      const polys = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
      for (const poly of polys) if (poly[0]) plate.outline.push(poly[0]);
    }
    const explorer = plate.explorer;
    if (!lakesFile || !Array.isArray(lakesFile.features)) {
      explorer.fail(ui.emptyHtml("Lake data are not available right now.",
        "The lake file could not be loaded. Other tabs still work.", { again: true }));
      const sentence = plate.container.querySelector("#lakes-sentence");
      if (sentence) sentence.textContent = "The lake readings are not available right now.";
      fillMeta(null);
      return;
    }
    plate.lakesFile = lakesFile;
    plate.dataDate = ui.fileDate(lakesFile);
    plate.publisher = ui.fileSource(lakesFile);
    plate.records = lakesFile.features.map((f) => ({
      ...f.properties,
      id: f.properties.lake_id,
      name: f.properties.lake_name || f.properties.lake_id,
      coords: f.geometry && f.geometry.coordinates,
      data_status: ui.statusNow(f.properties.data_status, f.properties.pct_date || f.properties.obs_date, ui.CURRENT_DAYS.lake),
    })).filter((r) => !isMissing(r.id));
    plate.byId = new Map(plate.records.map((r) => [String(r.id), r]));
    plate.maxCapacity = Math.max(0, ...plate.records.map((r) => r.cons_capacity_af || 0));
    // The strips run from 50 percent, or lower if any lake has been lower.
    const lows = plate.records.flatMap((r) => [r.pct_full, r.lb_1yr]).filter((v) => !isMissing(v));
    plate.stripLow = Math.min(50, lows.length ? Math.floor(Math.min(...lows) / 10) * 10 : 50);
    plate.config.columns = columnsFor(plate.dataDate);
    const parts = summaryParts(lakesFile, totals);
    plate.group = parts.group || null;   // an address may name a date, which setData applies
    explorer.setData(plate.records, parts, { dataDate: plate.dataDate });
    takeTotals(parts, totals.file);
    buildSentence();
    fillMeta(plate.publisher);
    atlas.caption(explorer.tableFigure, tableCaptionText());
    atlas.caption(explorer.mapFigure, mapCaptionText());
    const keyNoteEl = plate.container.querySelector(".hub-key__note");
    if (keyNoteEl) keyNoteEl.textContent = keyNote();
    const foot = plate.container.querySelectorAll(".at-foot > p");
    if (foot[0]) foot[0].textContent = `Lake readings as of ${ui.dateText(plate.dataDate)}. Source: ${plate.publisher || NA}.`;
  }

  /* The head's note at the right, under "Readings of <date>": the source. */
  function fillMeta(publisher) {
    const meta = plate.container.querySelector(".lk-meta");
    if (meta) meta.textContent = publisher ? `${publisher}, from each lake's level and storage.` : `Source ${NA}.`;
  }

  /* The explorer's settings for this plate (see the note at the top of components.js's explorer). */
  function makeConfig() {
    return {
      id: "lakes",
      title: "Lakes in and near Missouri",
      // The sentence's blanks arrive with the data (buildSentence).
      sentence: [atlas.el("span", { class: "at-skeleton", style: "width:min(30rem, 70%)" })],
      dateLabel: "Readings of",
      meta: atlas.el("span", { class: "lk-meta" }, atlas.el("span", { class: "at-skeleton", style: "width:14rem" })),
      noun: { one: "lake", many: "lakes" },
      loadingText: "Loading lake readings",
      headlineItems: [],
      help: HELP,
      defsHtml: waterDefs(PATTERN),
      mapLabel: "Map of lakes in and near Missouri. Each lake is a circle filled with water up to its percent full; a larger circle has a larger conservation pool. Every lake on the map is also in the table.",
      mapCaption: () => mapCaptionText(),
      tableTitle: "Every lake, a year ago and today",
      tableCaption: "Each lake a year ago and today.",
      caption: "Lakes, a year ago and today",
      key: {
        title: "Key: percent full",
        caption: "Lakes in Missouri in each class of percent full, and lakes on the map whose dams are in other states",
        classes: KEY_CLASSES,
        classOf: keyClassOf,
        split: true,
        // "In Arkansas (map only)" when every lake outside Missouri has its
        // dam in one known state, as on the approved plate.
        outsideLabel: (filtered) => {
          const states = new Set(plate.records.filter((r) => r.in_missouri === false).map((r) => damState(r)));
          const where = states.size === 1 && !states.has(null) ? [...states][0] : "other states";
          return `${filtered ? "Shown in" : "In"} ${where} (map only)`;
        },
        note: () => keyNote(),
      },
      detailsFirst: true,
      hint: "Click a lake on the map or in the table to see it here.",
      reading: (r) => `${readingOn(r).replace(/^l/, "L")}.`, // "Level only" starts the spoken sentence
      filters: FILTERS,
      // In the address beside the filters: the date the map shows, unless it is today.
      settings: { date: { get: () => (plate.period === "today" ? null : plate.period), set: (key) => setPeriod(STOP_KEYS.includes(key) ? key : "today", "address") } },
      search: null,
      columns: columnsFor(null),
      sort: { key: "latest", dir: "ascending" },
      details,
      buildLayer: (map, records, onPick) => { plate.pick = onPick; return lakeLayer(map, records, onPick); },
      afterLayer: (map) => {
        // The names are placed for the map's present view and size, so they
        // are placed again after a move, a zoom (a move too), a resize, and,
        // all of them afresh, once the fonts are in.
        const afresh = () => { plate.places = null; drawLabels(); };
        map.on("moveend resize", () => drawLabels());
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(afresh);
        afresh();
      },
      onSelect: (record) => {
        if (!record) { plate.chosen = null; plate.lakeRuler = null; }
        drawLabels();
        atlas.caption(plate.explorer.mapFigure, mapCaptionText());
        drawAskNext();
        if (record && !plate.countyIds) loadCountyIds();
      },
      askNext: [
        { question: "Which lakes fell most in the past year?", plate: 2 },
        { question: "Are the rivers below the dams running low?", plate: 4, href: "#/streamflow?condition=any" },
        { question: "Is there drought near the lakes?", plate: 6 },
        { question: "How full is each river basin's group of lakes?", plate: 3 },
      ],
      foot: ["Lake readings: loading.", "The hub describes water; it does not rate or approve any water use."],
    };
  }

  window.Hub = window.Hub || {};
  window.Hub.views = window.Hub.views || {};
  window.Hub.views.lakes = {
    id: "lakes",
    label: "Lakes",
    mount(container, params) {
      plate.container = container;
      plate.config = { ...makeConfig(), reload: loadData, refill };
      plate.explorer = ui.explorer(container, plate.config);
      // The table goes under the map, in the map's column, as on the
      // approved plate (the rail stays beside them).
      const tableBox = container.querySelector(".hub-tablebox");
      if (tableBox) plate.explorer.belowMapEl.appendChild(tableBox);
      atlas.renumber(container);
      plate.explorer.params(params);
      loadData();
    },
    update(params) {
      if (plate.explorer) plate.explorer.params(params);
    },
    shown() {
      if (!plate.explorer) return;
      plate.explorer.shown();
      // The leaders are measured from the drawn names, which have no size while the plate is hidden.
      drawLabels();
    },
  };
})();
