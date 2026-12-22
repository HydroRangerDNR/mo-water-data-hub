/*
  Report graphics for the Site survey (window.HubGraphics).

  Each function here takes one part of a finished survey (the "graphics"
  object the analysis engine adds to its result; docs/FRONTEND.md and
  docs/DATA_CONTRACT.md describe it) and returns a piece of the page:

    borderRuler(block)      distances from Missouri's state line, on one ruler
    riverProfile(block)     what lies along the river, by river mile
    flowContext(block)      a year of daily flow against the usual range
    wellsByBand(block)      well records counted by distance from the site
    drawdownPlan(block)     map of rings of equal estimated drop (screening)
    drawdownSection(block)  cross-section: river, aquifer, the site well and
                            the nearest well's water column (screening)
    drawdownTable(block)    every nearby well's estimated drop, as a table
    evidenceBoard(cards)    the statute's conditions, quoted, with the facts
                            the survey holds for each and one link to the
                            section that holds them (no ratings)

  The rules every picture follows (WCAG 2.2 AA and the project's rules):
  - Each picture is a <figure>. Its <figcaption> says what is shown, the
    source and the date; the drawing (SVG, drawn here by hand, no library)
    is labelled by that caption and described by a one-sentence summary.
  - Each picture has a real table with every number it shows (caption and
    column and row headers), so nobody needs to see the picture.
  - Nothing relies on color alone: symbols differ by shape, lines by dash,
    bar parts by pattern, and every color comes from the site's tokens.
  - Labels never overlap: each label's size is measured from the font
    before it is placed, and each takes the first clear spot from a list.
    A label's pale outline (its "halo") is drawn as a separate copy under
    it, in the color of the ground it sits on.
  - Missing data reads "not available", never 0. A missing part of the
    result shows "not available" with the reason, instead of a picture.
  - Nothing moves: there is no animation, so reduced-motion settings need
    nothing more.
  - Pictures are redrawn to fit their box when the window changes width
    (so they stay readable on a 390 px phone) and before printing.

  Needs format.js (dayText) before it on the page; uses its own small
  helpers otherwise. Draws nothing until a function is called.
*/
"use strict";

(function () {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const NOT_AVAILABLE_TEXT = "not available";
  const PRINT_WIDTH = 680;     // drawing width used for paper (about 7 inches)
  const DEFAULT_WIDTH = 720;   // drawing width before the figure is on the page
  const NARROW = 560;          // below this width, pictures use their phone layout
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  // ---- 1. Small helpers ---------------------------------------------------------

  /* Make text safe to put inside SVG or HTML markup. */
  function esc(text) {
    return String(text ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  /* True when a value is a real number (not missing, not text). */
  function isNum(v) {
    return typeof v === "number" && Number.isFinite(v);
  }

  /* A number with thousands commas and a set number of decimals; a true
     minus sign for negatives. Missing values read "not available". */
  function fmt(v, digits = 0) {
    if (!isNum(v)) return NOT_AVAILABLE_TEXT;
    return v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits }).replace(/^-/, "−");
  }

  /* Miles: up to two decimals under 10 miles (0.48, 2.36, 6.7), one under
     100, whole miles above. */
  function fmtMi(v) {
    if (!isNum(v)) return NOT_AVAILABLE_TEXT;
    const a = Math.abs(v);
    if (a >= 100) return fmt(v, 0);
    return v.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: a < 10 ? 2 : 1 }).replace(/^-/, "−");
  }

  /* Flow in cubic feet per second: whole numbers from 100 up, else decimals. */
  function fmtCfs(v) {
    if (!isNum(v)) return NOT_AVAILABLE_TEXT;
    return fmt(v, v >= 100 ? 0 : v >= 10 ? 1 : 2);
  }

  /* Feet of estimated drop: one decimal, and "under 0.1" for tiny values,
     so no screening number looks more precise than it is. */
  function fmtFt(v) {
    if (!isNum(v)) return NOT_AVAILABLE_TEXT;
    return v < 0.05 ? "under 0.1" : fmt(v, 1);
  }

  /* A YYYY-MM-DD date as "Dec 21, 2026" (format.js does this for the whole
     site; the copy here is used only if format.js is not on the page). */
  function day(ymd) {
    if (!ymd) return NOT_AVAILABLE_TEXT;
    if (typeof window.dayText === "function") return window.dayText(ymd);
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd));
    return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}` : String(ymd);
  }

  /* A YYYY-MM-DD date in full words: "December 21, 2026" (for captions). */
  function dayLong(ymd) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd || ""));
    return m ? `${MONTHS_LONG[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}` : NOT_AVAILABLE_TEXT;
  }

  /* A YYYY-MM-DD date as a time in milliseconds, read as a calendar day (UTC),
     so it never shifts with the visitor's time zone. */
  function dayMs(ymd) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd || ""));
    return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : NaN;
  }

  /* A county's name with "County" once: the engine writes "Clay County";
     a bare "Clay" gets the word added. */
  function countyName(name) {
    const text = String(name || "").trim();
    return /\b(County|City)$/i.test(text) ? text : `${text} County`;
  }

  /* Keep a value between a low and a high limit. */
  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  /* A short unique id for each figure, so ids never repeat on a page. */
  let idCount = 0;
  /* The next unused id with this prefix ("hg-3"). */
  function nextId(prefix) {
    idCount += 1;
    return `${prefix}-${idCount}`;
  }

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

  /* The site's colors, read from the tokens in style.css (DESIGN.md, "The
     Counted Ink Rule"); the values after each name are used only if the
     style sheet is missing. The symbol outline is the data scales' ink. */
  function palette() {
    const css = getComputedStyle(document.documentElement);
    const t = (name, fallback) => (css.getPropertyValue(`--${name}`).trim() || fallback);
    return {
      navy: t("navy", "#1E3A62"), gold: t("gold", "#F2A900"), ink: t("ink", "#1A2B42"), inkSoft: t("ink-soft", "#4A5869"),
      water: t("water", "#2F7FC1"), waterDeep: t("water-deep", "#1D5A8E"), waterFill: t("water-fill", "#B9D7EE"),
      land: t("land", "#F0EFE9"), landOut: t("land-outside", "#E4E8EC"), rule: t("rule", "#C6CFD9"),
      ruleSoft: t("rule-soft", "#DDE3EA"), field: t("field", "#6B7787"), tint: t("tint", "#E4EAF1"),
      tint2: t("tint-2", "#F4F6F9"), blue: t("blue", "#005A92"), red: t("red", "#A91E23"),
      panel: t("panel", "#FFFFFF"), outline: "#1F2F45",
    };
  }

  // ---- 2. Measuring text, so labels can be placed before they are drawn ------------

  // The text styles used inside drawings. report-graphics.css gives the
  // same sizes to the classes hg-strong, hg-label, hg-note, hg-tick and
  // hg-water; keep the two lists the same.
  const STYLES = {
    strong: { weight: 700, size: 13 },
    label: { weight: 600, size: 12.5 },
    note: { weight: 400, size: 12 },
    tick: { weight: 400, size: 12 },
    water: { weight: 600, size: 13.5, italic: true, serif: true, tracking: 0.035 },
  };
  const UI_FAMILY = 'Archivo, "Archivo Fallback", Arial, sans-serif';
  const SERIF_FAMILY = '"Source Serif 4", "Source Serif Fallback", Georgia, serif';
  const measureContext = document.createElement("canvas").getContext("2d");
  const widthCache = new Map();

  /* How wide a piece of text is, in pixels, in one of the styles above. */
  function textWidth(text, style) {
    const s = STYLES[style];
    const key = `${style}|${text}`;
    if (widthCache.has(key)) return widthCache.get(key);
    measureContext.font = `${s.italic ? "italic " : ""}${s.weight} ${s.size}px ${s.serif ? SERIF_FAMILY : UI_FAMILY}`;
    const w = measureContext.measureText(String(text)).width + (s.tracking || 0) * s.size * Math.max(0, String(text).length - 1);
    widthCache.set(key, w);
    return w;
  }

  /* The box a label's letters take: [left, top, right, bottom], for text
     drawn at (x, y) with its baseline at y and the given anchor. */
  function textBox(text, style, anchor, x, y) {
    const w = textWidth(text, style), size = STYLES[style].size;
    const x0 = anchor === "start" ? x : anchor === "end" ? x - w : x - w / 2;
    return [x0, y - 0.76 * size, x0 + w, y + 0.24 * size];
  }

  /* The box of several lines set one under the other (15 px apart). */
  function blockBox(lines, anchor, x, y, step = 15) {
    let box = null;
    lines.forEach(([style, text], i) => {
      const b = textBox(text, style, anchor, x, y + i * step);
      box = box ? [Math.min(box[0], b[0]), Math.min(box[1], b[1]), Math.max(box[2], b[2]), Math.max(box[3], b[3])] : b;
    });
    return box;
  }

  /* Split text into lines no wider than maxWidth, at spaces. */
  function wrap(text, style, maxWidth) {
    const words = String(text || "").split(/\s+/).filter(Boolean);
    const lines = [];
    let line = "";
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (line && textWidth(next, style) > maxWidth) { lines.push(line); line = word; }
      else line = next;
    }
    if (line) lines.push(line);
    return lines;
  }

  /* One label: a halo copy underneath in the ground's color (round joins),
     then the letters. The halo is a separate element, never paint-order,
     so no printer or browser can paint the halo over the letters. */
  function label(x, y, text, style, anchor, ground, extra = "") {
    const at = `x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${anchor}"${extra}`;
    return `<text class="hg-${style} hg-halo" ${at} fill="${ground}" stroke="${ground}" stroke-width="3.5" stroke-linejoin="round" aria-hidden="true">${esc(text)}</text>` +
      `<text class="hg-${style} hg-lbl" ${at}>${esc(text)}</text>`;
  }

  /* Several lines set one under the other, each with its halo. */
  function labelBlock(lines, anchor, x, y, ground, step = 15) {
    return lines.map(([style, text], i) => label(x, y + i * step, text, style, anchor, ground)).join("");
  }

  // ---- 3. Keeping labels clear of lines, symbols and each other -----------------------

  /* True when the straight line from p to q passes through the box r. */
  function segmentHitsBox(p, q, r) {
    let t0 = 0, t1 = 1;
    const dx = q[0] - p[0], dy = q[1] - p[1];
    const P = [-dx, dx, -dy, dy], Q = [p[0] - r[0], r[2] - p[0], p[1] - r[1], r[3] - p[1]];
    for (let k = 0; k < 4; k++) {
      if (P[k] === 0) { if (Q[k] < 0) return false; }
      else {
        const t = Q[k] / P[k];
        if (P[k] < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
        else { if (t < t0) return false; if (t < t1) t1 = t; }
      }
    }
    return true;
  }

  /* True when two boxes overlap. */
  function boxesOverlap(a, b) {
    return a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  }

  /* A record of what is already drawn (lines and boxes), used to find a
     clear spot for each new label. frame: the box labels must stay inside. */
  function makePlacer(frame) {
    const lines = [], boxes = [];
    return {
      boxes,
      /* Remember a drawn line (a list of points) and half its width. */
      line(points, halfWidth = 0.5) { if (points.length > 1) lines.push({ points, halfWidth }); },
      /* Remember a drawn box (a symbol, a label, a plate). */
      box(b) { boxes.push(b); },
      /* How many drawn things a box would touch (100 more when it leaves the frame). */
      hits(b, pad = 2) {
        let n = 0;
        for (const L of lines) {
          const r = [b[0] - pad - L.halfWidth, b[1] - pad - L.halfWidth, b[2] + pad + L.halfWidth, b[3] + pad + L.halfWidth];
          for (let i = 1; i < L.points.length; i++) {
            if (segmentHitsBox(L.points[i - 1], L.points[i], r)) { n += 1; break; }
          }
        }
        const grown = [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad];
        for (const o of boxes) if (boxesOverlap(grown, o)) n += 1;
        if (frame && (b[0] < frame[0] || b[1] < frame[1] || b[2] > frame[2] || b[3] > frame[3])) n += 100;
        return n;
      },
      /* Like hits, but counting only boxes and the frame (lines may pass under a label's halo). */
      boxHits(b, pad = 2) {
        let n = 0;
        const grown = [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad];
        for (const o of boxes) if (boxesOverlap(grown, o)) n += 1;
        if (frame && (b[0] < frame[0] || b[1] < frame[1] || b[2] > frame[2] || b[3] > frame[3])) n += 100;
        return n;
      },
      /* True when a straight leader line from p to q would cross a placed box. */
      leaderClear(p, q) {
        return !boxes.some((o) => segmentHitsBox(p, q, [o[0] - 1, o[1] - 1, o[2] + 1, o[3] + 1]));
      },
    };
  }

  // ---- 4. Symbols (the survey's own shapes, mapview.js, plus well types) --------------

  // Survey symbols on a 20 by 20 grid, as on the Site survey map: gold with a
  // navy edge. Well records use navy-blue shapes no other layer uses.
  const SURVEY_SHAPES = {
    gage: '<rect x="2.5" y="2.5" width="15" height="15" rx="2"/><path d="M5 11 C6.7 8 8.3 8 10 11 S13.3 14 15 11" fill="none" stroke-width="1.8" stroke-linecap="round"/>',
    dam: '<polygon points="7,4 13,4 18.5,16.5 1.5,16.5"/>',
    power_plant: '<polygon points="18.5,10 14.25,17.4 5.75,17.4 1.5,10 5.75,2.6 14.25,2.6"/><path d="M11 4.5 L6.5 11 H9.5 L8.7 15.5 L13.5 9 H10.5 Z" fill="NAVY" stroke="none"/>',
  };
  const WELL_SHAPES = {
    domestic: '<polygon points="10,2.5 17.5,8.6 17.5,17.5 2.5,17.5 2.5,8.6"/>',             // a house
    high_yield: '<path d="M7.2 2.5h5.6v4.7h4.7v5.6h-4.7v4.7H7.2v-4.7H2.5V7.2h4.7z"/>',      // a plus
    irrigation: '<polygon points="3,4 10,10 17,4 17,16 10,10 3,16"/>',                       // a bow tie
    industrial: '<polygon points="2.5,17.5 2.5,7 7.5,10.5 7.5,7 12.5,10.5 12.5,7 17.5,10.5 17.5,17.5"/>', // a saw-tooth roof
    other: '<path d="M3 3.5h14v4.5h-4.5v9.5h-5V8H3z"/>',                                     // a T (a well head)
  };
  const WELL_NAMES = { domestic: "Domestic", high_yield: "High yield", irrigation: "Irrigation", industrial: "Industrial", other: "Other or use not stated" };

  /* Which well type a record is, from its type field or the words of its label. */
  function wellType(well) {
    const t = String(well.type || well.label || "").toLowerCase();
    if (/public|community|municipal/.test(t)) return "public";
    if (/domestic/.test(t)) return "domestic";
    if (/irrigation/.test(t)) return "irrigation";
    if (/industrial/.test(t)) return "industrial";
    if (/high.?yield/.test(t)) return "high_yield";
    return "other";
  }

  /* One symbol, centered at (x, y), size pixels across. */
  function symbol(kind, x, y, size, C) {
    const k = size / 20;
    const at = `transform="translate(${(x - size / 2).toFixed(1)} ${(y - size / 2).toFixed(1)}) scale(${k.toFixed(3)})"`;
    if (kind === "site") return `<g class="hg-mark" ${at}><circle cx="10" cy="10" r="6" fill="#fff" stroke="${C.red}" stroke-width="3"/></g>`;
    if (kind === "end_use") return `<g class="hg-mark" ${at}><circle cx="10" cy="10" r="6" fill="#fff" stroke="${C.red}" stroke-width="2.5" stroke-dasharray="3.2 2.2"/></g>`;
    if (kind === "lake") return `<g class="hg-mark" ${at}><ellipse cx="10" cy="10" rx="8" ry="5.5" fill="${C.waterFill}" stroke="${C.water}" stroke-width="1.8"/></g>`;
    if (SURVEY_SHAPES[kind]) {
      return `<g class="hg-mark" ${at} fill="${C.gold}" stroke="${C.navy}" stroke-width="1.5" stroke-linejoin="round">${SURVEY_SHAPES[kind].replace("NAVY", C.navy)}</g>`;
    }
    const shape = WELL_SHAPES[kind] || WELL_SHAPES.other;
    return `<g class="hg-mark" ${at} fill="${C.waterDeep}" stroke="${C.outline}" stroke-width="1.5" stroke-linejoin="round">${shape}</g>`;
  }

  /* A small symbol, line or swatch for an HTML key (decoration: the key's
     words say what it is). */
  function keySwatch(inner, width = 22, height = 16) {
    return `<svg class="hg-key__mark" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" aria-hidden="true" focusable="false">${inner}</svg>`;
  }

  /* An HTML key: a list of [swatch markup, words]. */
  function keyList(items, name) {
    const ul = el("ul", { class: "hg-key", "aria-label": name });
    for (const [mark, words] of items) {
      const li = el("li");
      li.innerHTML = mark;
      li.append(document.createTextNode(words));
      ul.append(li);
    }
    return ul;
  }

  // ---- 5. Figures, tables and "not available" -----------------------------------------

  // Every figure on the page that redraws to fit its box.
  const live = new Set();
  const resizer = typeof ResizeObserver === "function" ? new ResizeObserver((entries) => {
    for (const entry of entries) {
      const fig = entry.target.__hgFigure;
      const w = Math.round(entry.contentRect.width);
      if (fig && w > 0 && Math.abs(w - fig.width) >= 1) fig.render(w);
    }
  }) : null;

  /* Redraw every figure at its box's width (after the fonts arrive, after
     printing). A figure not yet on the page waits; one that was on the page
     and has been taken off is forgotten. */
  function redrawAll() {
    for (const fig of live) {
      if (!fig.plot.isConnected) {
        if (fig.seen) { live.delete(fig); if (resizer) resizer.unobserve(fig.plot); }
        continue;
      }
      fig.render(fig.plot.clientWidth || fig.width || DEFAULT_WIDTH);
    }
  }

  // True from the moment a page is laid out for paper until printing ends;
  // a few drawings are set a little shorter on paper (flow chart, cross-section).
  let printing = false;

  /* Redraw every figure at the paper width, so labels keep their size on
     paper. A figure with its own paper width (the drawdown map, which
     prints with its key beside it) uses that instead. */
  function layoutForPrint(width = PRINT_WIDTH) {
    printing = true;
    for (const fig of live) if (fig.plot.isConnected) fig.render(fig.printWidth || width);
  }
  window.addEventListener("beforeprint", () => layoutForPrint());
  window.addEventListener("afterprint", () => { printing = false; redrawAll(); });
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => { widthCache.clear(); redrawAll(); });
    document.fonts.addEventListener?.("loadingdone", () => { widthCache.clear(); redrawAll(); });
  }

  /* The caption: title, what is shown with its date (serif italic, the
     date in navy), then the source. It is the figure's first child. */
  function caption(id, title, what, asOf, source) {
    const cap = el("figcaption", { id: `${id}-cap`, class: "hg-cap" });
    cap.append(el("span", { class: "hg-cap__title", text: title }));
    const line = el("span", { class: "hg-cap__what" }, [what]);
    if (asOf) {
      line.append(document.createTextNode(", "));
      line.append(el("time", { datetime: asOf, text: dayLong(asOf) }));
    }
    cap.append(line);
    cap.append(el("span", { class: "hg-cap__source", text: `Source: ${source || NOT_AVAILABLE_TEXT}.` }));
    return cap;
  }

  /*
    One graphic: the <figure> (caption, drawing, key, summary sentence),
    then its tables and note right after it, all in one box. The figure is
    kept whole on paper; the tables may run on. draw(width) returns
    { svg: markup, height }. The drawing is redrawn when its box changes width.
  */
  function figure(o) {
    const id = o.id || nextId("hg");
    const block = el("div", { class: `hg-block hg-block--${o.kind}` });
    const fig = el("figure", { class: `hg-figure hg-figure--${o.kind}`, id });
    block.append(fig);
    fig.append(caption(id, o.title, o.what, o.asOf, o.source));
    if (o.screening) fig.append(el("p", { class: "hg-screening", text: o.screening }));
    const plot = el("div", { class: "hg-plot" });
    fig.append(plot);
    const summaryId = `${id}-sum`;
    const state = {
      plot, width: 0, printWidth: o.printWidth || null,
      render(width) {
        const w = Math.max(280, Math.round(width));
        state.width = w;
        if (plot.isConnected) state.seen = true;
        const out = o.draw(w, id);
        plot.innerHTML = `<svg xmlns="${SVG_NS}" class="hg-svg" viewBox="0 0 ${w} ${Math.ceil(out.height)}" width="${w}" height="${Math.ceil(out.height)}" role="img" aria-labelledby="${id}-cap" aria-describedby="${summaryId}" focusable="false">${out.svg}</svg>`;
        if (o.afterDraw) o.afterDraw(out);
      },
    };
    plot.__hgFigure = state;
    state.render(o.width || DEFAULT_WIDTH);
    live.add(state);
    if (resizer) resizer.observe(plot);
    if (o.key) fig.append(o.key);
    fig.append(el("p", { class: "hg-summary", id: summaryId, text: o.summary }));
    for (const t of o.tables || []) if (t) block.append(t);
    if (o.note) block.append(el("p", { class: "hg-note", text: o.note }));
    return block;
  }

  /*
    A table in a scrolling box (keyboard users can scroll it: it takes focus
    and is named by its caption). head: column names; rows: lists of cells,
    the first cell is the row's header. A cell is text, a number already
    formatted, or { text, num, na } to set alignment. options: numeric
    (the columns set right as numbers), fit (the box as wide as the table),
    className (extra classes for the box).
    A table of more than 8 columns and at most 5 rows also gets a copy
    turned on its side, for paper only (see turnedTable); then the two are
    returned together.
  */
  function table(captionText, head, rows, options = {}) {
    const id = nextId("hgt");
    const turned = head.length > 8 && rows.length > 0 && rows.length <= 5;
    const wrapBox = el("div", { class: `table-wrap hg-table${options.fit ? " table-wrap--fit" : ""}${turned ? " table-wrap--wide" : ""}${options.className ? ` ${options.className}` : ""}`, role: "region", "aria-labelledby": `${id}-cap`, tabindex: "0" });
    const t = el("table", { id });
    t.append(el("caption", { id: `${id}-cap`, text: captionText }));
    const thead = el("thead");
    const hr = el("tr");
    head.forEach((h, i) => hr.append(el("th", { scope: "col", class: (options.numeric || []).includes(i) ? "num" : null, text: h })));
    thead.append(hr);
    t.append(thead);
    const tbody = el("tbody");
    for (const row of rows) {
      const tr = el("tr", { class: row.className || null });
      row.cells.forEach((cell, i) => {
        const c = cell && typeof cell === "object" ? cell : { text: cell };
        const text = c.text === null || c.text === undefined || c.text === "" ? NOT_AVAILABLE_TEXT : String(c.text);
        const cls = [(options.numeric || []).includes(i) ? "num" : "", text === NOT_AVAILABLE_TEXT ? "na" : "", c.className || ""].filter(Boolean).join(" ");
        tr.append(i === 0 ? el("th", { scope: "row", class: cls || null, text }) : el("td", { class: cls || null, text }));
      });
      tbody.append(tr);
    }
    t.append(tbody);
    wrapBox.append(t);
    if (!turned) return wrapBox;
    const both = document.createDocumentFragment();
    both.append(wrapBox, turnedTable(captionText, head, rows, `${id}-turned`));
    return both;
  }

  /*
    The print-only copy of a wide, short table, turned on its side: each
    column becomes a row (its name at the left) and each row a column
    (named by the row's first cell). On screen it is not shown at all
    (display: none, so screen readers skip it); on paper the wide table is
    hidden instead (report-graphics.css), so each table prints once.
  */
  function turnedTable(captionText, head, rows, id) {
    const box = el("div", { class: "table-wrap hg-table table-wrap--turned" });
    const t = el("table", { id });
    t.append(el("caption", { text: captionText }));
    // The words of one cell ("not available" when empty).
    const textOf = (cell) => {
      const c = cell && typeof cell === "object" ? cell : { text: cell };
      return c.text === null || c.text === undefined || c.text === "" ? NOT_AVAILABLE_TEXT : String(c.text);
    };
    const hr = el("tr", {}, [el("th", { scope: "col", text: head[0] })]);
    for (const row of rows) hr.append(el("th", { scope: "col", text: textOf(row.cells[0]) }));
    t.append(el("thead", {}, [hr]));
    const tbody = el("tbody");
    head.slice(1).forEach((name, j) => {
      const tr = el("tr", {}, [el("th", { scope: "row", text: name })]);
      for (const row of rows) {
        const text = textOf(row.cells[j + 1]);
        tr.append(el("td", { class: text === NOT_AVAILABLE_TEXT ? "na" : null, text }));
      }
      tbody.append(tr);
    });
    t.append(tbody);
    box.append(t);
    return box;
  }

  /* What shows in place of a picture whose data are missing: a navy title
     saying what is missing and a sentence with the reason. */
  function notAvailable(title, note, kind) {
    const box = el("div", { class: `hg-missing hg-missing--${kind}` });
    box.append(el("p", { class: "hg-missing__title", text: `${title}: not available` }));
    box.append(el("p", { class: "hg-missing__note", text: note || "This survey has no data for this part." }));
    return box;
  }

  /* The one arrowhead every drawing uses (the river's flow on the strip and
     in its key, the water moving in the cross-section): a solid triangle
     8 pixels long and 9 wide, its tip at (x + 8, y), pointing right. */
  function arrowHead(x, y) {
    return `M${x.toFixed(1)} ${(y - 4.5).toFixed(1)}l8 4.5l-8 4.5z`;
  }

  /* A list of lines as an SVG path ("M x y L x y ..."). */
  function pathOf(points) {
    return points.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join("");
  }

  /* A vertical hairline from y0 to y1 at x, broken where it would cross a label. */
  function brokenVLine(x, y0, y1, boxes, attrs) {
    const cuts = boxes.filter((b) => x >= b[0] - 2 && x <= b[2] + 2).map((b) => [b[1] - 3, b[3] + 3]).sort((a, b) => a[0] - b[0]);
    let out = "", y = Math.min(y0, y1);
    const end = Math.max(y0, y1);
    for (const [c0, c1] of cuts) {
      if (c1 < y || c0 > end) continue;
      if (c0 > y) out += `<line x1="${x}" y1="${y.toFixed(1)}" x2="${x}" y2="${c0.toFixed(1)}" ${attrs}/>`;
      y = Math.max(y, c1);
    }
    if (y < end) out += `<line x1="${x}" y1="${y.toFixed(1)}" x2="${x}" y2="${end.toFixed(1)}" ${attrs}/>`;
    return out;
  }

  // ---- 6. The border ruler ------------------------------------------------------------

  const ROLE_NAMES = { withdrawal: "Withdrawal point", end_use: "End use, as entered" };

  /*
    borderRuler(block): one ruler of distance from Missouri's state line.
    Points inside Missouri sit to the left of the line, points outside to
    the right; the band of `band_miles` (30) on each side is hatched. Each
    point is marked (withdrawal: solid red ring; end use: dashed red ring)
    and labelled with its distance and county. A point far outside is set
    past a break in the ruler, so the band stays readable.
  */
  function borderRuler(block) {
    const title = "Distance from Missouri's state line";
    if (!block || !Array.isArray(block.points) || !block.points.length) return notAvailable(title, block && block.note, "border");
    const band = isNum(block.band_miles) ? block.band_miles : 30;
    const points = block.points.map((p) => ({ ...p, signed: isNum(p.miles_to_line) ? (p.inside_missouri ? -p.miles_to_line : p.miles_to_line) : null }));
    const drawn = points.filter((p) => p.signed !== null);

    // One line of words for each point, used in the picture and the summary:
    // which side of the line it is on and how far ("6.72 mi inside Missouri").
    const sideText = (p) => (p.signed === null ? `distance ${NOT_AVAILABLE_TEXT}` : `${fmtMi(p.miles_to_line)} mi ${p.inside_missouri ? "inside" : "outside"} Missouri`);
    // The county line of a point's label: its county, and how far the
    // nearest county line is when it is close enough to check against a survey-grade line
    // ("Clay County; 0.17 mi from a county line"). A point outside Missouri
    // with no county gets no county line at all (null).
    const countyText = (p) => {
      if (!p.inside_missouri && !p.county) return null;
      const name = p.county ? countyName(p.county) : `County ${NOT_AVAILABLE_TEXT}`;
      if (p.near_county_line && isNum(p.county_line_miles)) return `${name}; ${fmtMi(p.county_line_miles)} mi from a county line`;
      return name;
    };

    /* Draw the ruler at a given width (W pixels); id keeps pattern names unique. */
    function draw(W, id) {
      const C = palette();
      const narrow = W < NARROW;
      const padL = 14, padR = 14;
      const lefts = drawn.filter((p) => p.signed < 0).map((p) => -p.signed);
      const rights = drawn.filter((p) => p.signed > 0).map((p) => p.signed);
      // Each side runs to 1.3 bands, or past its farthest point. A side whose
      // farthest point is more than 3 bands away is broken: the band and two
      // more bands keep their true scale, and the far part is squeezed.
      const side = (list) => {
        const far = Math.max(band * 1.3, ...list.map((v) => v * 1.08));
        return { far, broken: far > band * 3.2, core: far > band * 3.2 ? band * 2 : far };
      };
      const L = side(lefts), R = side(rights);
      const plotW = W - padL - padR;
      const gap = 16;                       // room for the break mark
      const outerW = (s) => (s.broken ? Math.round(plotW * (narrow ? 0.24 : 0.2)) : 0);
      const coreW = plotW - outerW(L) - outerW(R) - (L.broken ? gap : 0) - (R.broken ? gap : 0);
      const coreX0 = padL + outerW(L) + (L.broken ? gap : 0);
      const perMile = coreW / (L.core + R.core);
      const xLine = coreX0 + L.core * perMile;
      /* Where a signed distance sits on the ruler. */
      const X = (d) => {
        if (d >= -L.core && d <= R.core) return xLine + d * perMile;
        if (d > R.core) return coreX0 + coreW + gap + (d - R.core) / (R.far - R.core) * outerW(R);
        return coreX0 - gap - (-d - L.core) / (L.far - L.core) * outerW(L);
      };

      // Labels: one block per point (name, distance, county, and a note when
      // it is within a mile of the 30-mile line), in rows above the ruler,
      // each with a leader straight down to its mark. Missouri's state line
      // runs the full height of the drawing and no label ever crosses it: a
      // point inside Missouri has its label to the left of the line (set to
      // end at its mark), a point outside has it to the right, and the words
      // are wrapped to fit that side. The band is drawn under the labels'
      // rows, so its edges cross no label either.
      const edgeL = 2, edgeR = W - 2, linePad = 5;
      const blocks = drawn.map((p) => {
        const mx = X(p.signed);
        // The room on this point's side of the state line.
        const inside = p.signed < 0;
        // (A point very near the line keeps a sliver of room past its own mark.)
        const left = inside ? edgeL : Math.min(xLine + linePad, mx - 2);
        const right = inside ? Math.max(xLine - linePad, mx + 2) : edgeR;
        // Anchors in order of preference: inside points end at their mark
        // (the words run away from the line), outside points start at it,
        // unless the frame's edge leaves too little room that way.
        const room = {
          end: Math.min(mx + 6, right) - left,
          start: right - Math.max(mx - 6, left),
          middle: 2 * Math.min(mx - left, right - mx),
        };
        const order = inside ? ["end", "start", "middle"] : ["start", "end", "middle"];
        const c = countyText(p);
        const words = [["strong", p.label || ROLE_NAMES[p.role] || "Point"], ["note", sideText(p)]];
        if (c) words.push(["note", c]);
        if (p.near_threshold) words.push(["note", `within 1 mi of the ${fmt(band)}-mile line`]);
        // The lines of the label wrapped to a width, each line in its style.
        const linesAt = (width) => words.flatMap(([style, text]) => wrap(text, style, width).map((t) => [style, t]));
        const options = order.map((anchor) => {
          const width = Math.max(40, Math.min(narrow ? 170 : 270, room[anchor]));
          const x = anchor === "end" ? Math.min(mx + 6, right) : anchor === "start" ? Math.max(mx - 6, left) : mx;
          return { anchor, x, lines: linesAt(width), width };
        }).filter((o) => o.width >= 60 || o.anchor === "middle");
        return { p, mx, left, right, options };
      });
      // Labels sit in rows above the ruler; each has a leader straight down
      // to its mark, which must not cross another label.
      const rowsTop = 40, step = 15, FAR = 10000;
      const placer = makePlacer([edgeL, 0, edgeR, FAR]);
      placer.line([[xLine, 0], [xLine, FAR]], 2);
      blocks.sort((a, b) => a.mx - b.mx);
      for (const b of blocks) {
        let best = null;
        for (let row = 0; row < 12 && !best; row++) {
          const y = rowsTop + row * 18;
          for (const o of b.options) {
            const bx = blockBox(o.lines, o.anchor, o.x, y, step);
            // The block must stay on its side of the state line and meet its leader.
            if (bx[0] < b.left - 0.5 || bx[2] > b.right + 0.5 || bx[0] > b.mx || bx[2] < b.mx) continue;
            if (placer.hits(bx, 3) !== 0) continue;
            if (!placer.leaderClear([b.mx, bx[3] + 3], [b.mx, FAR])) continue;
            best = { anchor: o.anchor, lx: o.x, y, box: bx, lines: o.lines };
            break;
          }
        }
        if (!best) {
          // No clear row: the first option, under every other label (still on its side of the line).
          const o = b.options[0];
          const y = rowsTop + 12 * 18;
          best = { anchor: o.anchor, lx: o.x, y, box: blockBox(o.lines, o.anchor, o.x, y, step), lines: o.lines };
        }
        placer.box(best.box);
        placer.line([[b.mx, best.box[3] + 3], [b.mx, FAR]], 0.5);
        Object.assign(b, best);
      }
      const labelsBottom = Math.max(rowsTop + 20, ...blocks.map((b) => b.box[3]));
      // The band runs from just under the labels to the ruler.
      const bandTop = labelsBottom + 8;
      const markerY = bandTop + (printing ? 26 : 34);    // a little shorter on paper
      const axisY = markerY + 18;
      const H = axisY + (narrow ? 50 : 40);
      const hatch = `${id}-hatch`;
      let s = `<defs><pattern id="${hatch}" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" fill="#fff"/><line x1="0" y1="0" x2="0" y2="7" stroke="${C.navy}" stroke-width="1.2" stroke-opacity="0.24"/></pattern></defs>`;
      // The band, both sides of the line, hatched, with dashed edges.
      const xb0 = X(-band), xb1 = X(band);
      s += `<rect x="${xb0.toFixed(1)}" y="${bandTop}" width="${(xb1 - xb0).toFixed(1)}" height="${axisY - bandTop}" fill="url(#${hatch})"/>`;
      s += `<path d="M${xb0.toFixed(1)} ${bandTop}V${axisY}M${xb1.toFixed(1)} ${bandTop}V${axisY}" stroke="${C.navy}" stroke-width="1" stroke-dasharray="5 4" fill="none"/>`;
      // Missouri's state line, from the top of the drawing to the ruler, and the two sides named at the top.
      s += `<line x1="${xLine.toFixed(1)}" y1="22" x2="${xLine.toFixed(1)}" y2="${axisY}" stroke="${C.navy}" stroke-width="2.5"/>`;
      s += label(xLine - 8, 14, "Inside Missouri", "label", "end", "#fff");
      s += label(xLine + 8, 14, "Outside Missouri", "label", "start", "#fff");
      // The ruler: ticks every 10 miles in the true-scale part (20 when crowded).
      s += `<line class="hg-axis" x1="${padL}" y1="${axisY}" x2="${W - padR}" y2="${axisY}" stroke="${C.inkSoft}" stroke-width="1"/>`;
      const stepMi = perMile * 10 >= 34 ? 10 : perMile * 20 >= 34 ? 20 : 50;
      for (let d = -Math.floor(L.core / stepMi) * stepMi; d <= R.core + 1e-9; d += stepMi) {
        const x = X(d);
        s += `<line x1="${x.toFixed(1)}" y1="${axisY}" x2="${x.toFixed(1)}" y2="${axisY + 5}" stroke="${C.inkSoft}" stroke-width="1"/>`;
        s += label(x, axisY + 18, d === 0 ? "0" : fmt(Math.abs(d)), "tick", "middle", "#fff");
      }
      // Break marks where a side is squeezed.
      const breakMark = (x) => `<path d="M${(x - 5).toFixed(1)} ${axisY + 5}l4 -10M${(x + 1).toFixed(1)} ${axisY + 5}l4 -10" stroke="${C.inkSoft}" stroke-width="1.2" fill="none"/>` +
        `<rect x="${(x - 4).toFixed(1)}" y="${axisY - 1}" width="6" height="2" fill="#fff"/>`;
      if (R.broken) s += breakMark(coreX0 + coreW + gap / 2);
      if (L.broken) s += breakMark(coreX0 - gap / 2);
      s += label(narrow ? padL : xLine, axisY + 36, narrow ? "Miles from the state line" : "Miles from Missouri's state line", "tick", narrow ? "start" : "middle", "#fff");
      // The band's name, inside the band on the outside half, when it is clear
      // of the leaders and the band's edge (the key names the band too).
      const bandName = `${fmt(band)}-mile band, each side`;
      const bnBox = textBox(bandName, "note", "start", xLine + 6, bandTop + 14);
      placer.line([[xb0, bandTop], [xb0, axisY]], 1);
      placer.line([[xb1, bandTop], [xb1, axisY]], 1);
      if (placer.hits(bnBox, 2) === 0) { s += label(xLine + 6, bandTop + 14, bandName, "note", "start", "#fff"); placer.box(bnBox); }
      // Each point: leader up to its label, then its symbol on the ruler.
      for (const b of blocks) {
        const kind = b.p.role === "end_use" ? "end_use" : "site";
        s += `<line x1="${b.mx.toFixed(1)}" y1="${markerY - 9}" x2="${b.mx.toFixed(1)}" y2="${(b.box[3] + 3).toFixed(1)}" stroke="${C.navy}" stroke-width="1"/>`;
        s += symbol(kind, b.mx, markerY, 18, C);
        s += labelBlock(b.lines, b.anchor, b.lx, b.y, "#fff", step);
      }
      return { svg: s, height: H };
    }

    // The table: every number on the ruler, and the points' coordinates.
    const rows = points.map((p) => ({ cells: [
      p.label || ROLE_NAMES[p.role] || "Point",
      ROLE_NAMES[p.role] || p.role || NOT_AVAILABLE_TEXT,
      p.signed === null ? NOT_AVAILABLE_TEXT : p.inside_missouri ? "Inside" : "Outside",
      fmtMi(p.miles_to_line),
      p.signed === null ? NOT_AVAILABLE_TEXT : Math.abs(p.signed) <= band ? "Yes" : "No",
      p.near_threshold ? "Yes" : "No",
      p.county ? countyName(p.county) : p.inside_missouri ? NOT_AVAILABLE_TEXT : "Outside Missouri",
      // Miles to the nearest county line, with the county across it when known.
      isNum(p.county_line_miles) && p.nearest_other_county
        ? `${fmtMi(p.county_line_miles)} (${p.line_is_state_line ? "state line" : countyName(p.nearest_other_county)})`
        : p.county ? fmtMi(p.county_line_miles) : NOT_AVAILABLE_TEXT,
      p.county ? (p.near_county_line ? "Yes: check against a survey-grade line" : "No") : NOT_AVAILABLE_TEXT,
      isNum(p.lat) && isNum(p.lon) ? `${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}`.replace(/-/g, "\u2212") : NOT_AVAILABLE_TEXT,
    ] }));
    const t = table(`Distances from Missouri's state line, with the ${fmt(band)}-mile band on each side`,
      ["Point", "Role", "Side of the state line", "Miles to the line", `Within ${fmt(band)} mi`, `Within 1 mi of the ${fmt(band)}-mi mark`, "County", "Miles to the nearest county line", "Within 0.25 mi of a county line", "Latitude, longitude"],
      rows, { numeric: [3, 7] });
    const summary = `A ruler of distance from Missouri's state line, inside Missouri to the left and outside to the right, with a band ${fmt(band)} miles wide on each side of the line. ` +
      points.map((p) => `${p.label || ROLE_NAMES[p.role]}: ${sideText(p)}${countyText(p) ? `, ${countyText(p)}` : ""}.`).join(" ");
    const C0 = palette();
    const kid = nextId("hgk");
    const key = keyList([
      [keySwatch(symbol("site", 11, 8, 14, C0)), "Withdrawal point"],
      [keySwatch(symbol("end_use", 11, 8, 14, C0)), "End use, as entered"],
      [keySwatch(`<line x1="11" y1="1" x2="11" y2="15" stroke="${C0.navy}" stroke-width="2.5"/>`), "Missouri's state line"],
      [keySwatch(`<defs><pattern id="${kid}" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="5" stroke="${C0.navy}" stroke-width="1.2" stroke-opacity="0.4"/></pattern></defs><rect x="2" y="2" width="18" height="12" fill="url(#${kid})" stroke="${C0.navy}" stroke-dasharray="3 2"/>`), `${fmt(band)} miles each side of the line`],
    ], "Key to the ruler");
    return figure({ kind: "border", title, what: "Withdrawal and end use measured to Missouri's state line", asOf: block.as_of, source: block.source, summary, note: block.note, key, tables: [t], draw });
  }

  // ---- 7. The river profile --------------------------------------------------------------

  const KIND_NAMES = { site: "Site", gage: "Streamgage", dam: "Dam", power_plant: "Power plant", lake: "Lake", confluence: "River joins" };
  const TOP_KINDS = new Set(["site", "gage", "lake"]);

  /*
    riverProfile(block): the river as a straight strip, upstream at left and
    downstream at right, the site at river mile 0. Streamgages and lakes sit
    above the river, power plants, dams and joining rivers below, each on a
    short vertical stem at its river mile, with its name and detail on a
    vertical leader, read outward from the site. Features of one kind closer
    than a symbol's width share one symbol and one label ("2 dams", "29.0
    and 29.1 mi downstream"); a feature of another kind that close sits one
    step farther from the river. A label that finds no clear spot shows its
    number from the table instead.
  */
  function riverProfile(block) {
    const title = "Along the river";
    if (!block || !Array.isArray(block.items)) return notAvailable(title, block && block.note, "profile");
    const up = isNum(block.upstream_mi) ? block.upstream_mi : 30;
    const down = isNum(block.downstream_mi) ? block.downstream_mi : 30;
    const items = block.items.filter((it) => isNum(it.river_mi)).slice().sort((a, b) => a.river_mi - b.river_mi);
    items.forEach((it, i) => { it.__no = i + 1; });
    const river = block.river_name || "River";
    const siteItem = items.find((it) => it.kind === "site");
    const amountText = isNum(block.amount_cfs) ? `Amount ${fmtCfs(block.amount_cfs)} cfs` : null;

    /* Draw the river strip at a given width (W pixels). */
    function draw(W, id) {
      const C = palette();
      const narrow = W < NARROW;
      const padL = 16, padR = 26;
      // Where a river mile sits across the strip (upstream at left).
      const X = (mi) => padL + (mi + up) / (up + down) * (W - padL - padR);
      const RY = 0, SYM = 16, symOff = 21, tierStep = SYM + 6;

      // 1. Marks. Features of the same kind closer than one symbol's width
      //    become one mark with one label ("2 dams", "29.0 and 29.1 mi"). A
      //    mark of another kind that would touch its neighbour is set one
      //    tier farther from the river, on the same vertical stem, so every
      //    stem and leader stays vertical and every symbol sits at its river mile.
      const marks = [];
      for (const side of [-1, 1]) {
        const list = items.filter((it) => it.kind !== "site" && (TOP_KINDS.has(it.kind) ? -1 : 1) === side);
        const groups = [];
        for (const it of list) {
          const g = groups[groups.length - 1];
          const x = X(it.river_mi);
          if (g && g.kind === it.kind && it.kind !== "confluence" && x - g.xs[g.xs.length - 1] < SYM) { g.items.push(it); g.xs.push(x); }
          else groups.push({ kind: it.kind, items: [it], xs: [x] });
        }
        const placedX = [];   // [x, tier] of the marks on this side so far
        for (const g of groups) {
          const x = g.xs.reduce((a, v) => a + v, 0) / g.xs.length;
          let tier = 0;
          if (g.kind !== "confluence") {
            while (placedX.some(([px, pt]) => pt === tier && Math.abs(px - x) < SYM + 2)) tier += 1;
            placedX.push([x, tier]);
          }
          const y = g.kind === "confluence" ? RY + 26 : RY + side * (symOff + tier * tierStep);
          marks.push({ g, it: g.items[0], x, y, side, tier, kind: g.kind });
        }
      }
      if (siteItem) marks.push({ g: { items: [siteItem], kind: "site" }, it: siteItem, x: X(0), y: RY, side: -1, tier: 0, kind: "site", site: true });

      // The words of a mark's label: its name, then its detail wrapped.
      const PLURAL_NAMES = { gage: "streamgages", dam: "dams", power_plant: "power plants", lake: "lakes" };
      const maxW = narrow ? 150 : 230;
      const wordsOf = (m) => {
        if (m.site) return { name: "Site, river mile 0", detail: amountText || m.it.detail, style: "strong" };
        const n = m.g.items.length;
        if (n > 1) {
          const miles = m.g.items.map((it) => fmt(Math.abs(it.river_mi), 1));
          const list = miles.length === 2 ? miles.join(" and ") : `${miles.slice(0, -1).join(", ")} and ${miles[miles.length - 1]}`;
          return { name: `${n} ${PLURAL_NAMES[m.kind] || "features"}`, detail: `${list} mi ${m.g.items[0].river_mi < 0 ? "upstream" : "downstream"}`, style: "strong" };
        }
        return { name: m.it.label || KIND_NAMES[m.it.kind], detail: m.it.detail, style: m.kind === "confluence" ? "water" : "strong" };
      };

      /* What is drawn before any label: the river, the stems, the symbols, the joining rivers. */
      const basePlacer = () => {
        const pl = makePlacer([2, -2000, W - 2, 2000]);
        pl.line([[X(-up), RY], [X(down) + 10, RY]], 5);
        for (const m of marks) {
          if (m.site) { pl.box([m.x - 9, m.y - 9, m.x + 9, m.y + 9]); continue; }
          if (m.kind === "confluence") { pl.line([[m.x, RY + 26], [m.x + 18, RY + 3]], 1.5); continue; }
          pl.box([m.x - SYM / 2 - 1, m.y - SYM / 2 - 1, m.x + SYM / 2 + 1, m.y + SYM / 2 + 1]);
          pl.line([[m.x, RY], [m.x, m.y]], 0.5);
        }
        return pl;
      };
      const step = 15;

      // 2. Labels, placed one at a time; the order matters in crowded
      //    stretches. Four orders are tried (from the site outward, from the
      //    ends inward, left to right, right to left; the site always first)
      //    and the one that gives the most full labels, then the shortest
      //    leaders, is kept.
      const bySite = (f) => (a, b) => (a.site ? -1 : b.site ? 1 : f(a, b));
      const orders = [
        marks.slice().sort(bySite((a, b) => Math.abs(b.x - X(0)) - Math.abs(a.x - X(0)))),
        marks.slice().sort(bySite((a, b) => Math.abs(a.x - X(0)) - Math.abs(b.x - X(0)))),
        marks.slice().sort(bySite((a, b) => a.x - b.x)),
        marks.slice().sort(bySite((a, b) => b.x - a.x)),
      ];
      let chosen = null;
      for (const start of orders) {
        // A mark whose label found no room is moved to the front (after the
        // site) and the order tried again, up to three times: a label placed
        // first takes the row nearest the river, so its leader stays clear.
        let order = start;
        for (let pass = 0; pass < 4; pass++) {
          const tryOut = placeAll(order);
          if (!chosen || tryOut.score > chosen.score || (tryOut.score === chosen.score && tryOut.lead < chosen.lead)) chosen = tryOut;
          const missed = order.filter((m) => !tryOut.placed.some((p) => p.m === m && p.lines.length > 1));
          if (!missed.length) break;
          order = [...order.filter((m) => m.site), ...missed.filter((m) => !m.site), ...order.filter((m) => !m.site && !missed.includes(m))];
        }
      }
      const placer = chosen.placer, placed = chosen.placed;

      /* Place every label in one order. Score: 3 for a full label, 2 for the
         name alone, 1 for a number, a large penalty for none; lead: the
         total length of the leaders (shorter is better). Labels run outward
         from the site (upstream ones end at their mark and read to the left,
         downstream ones start at it and read to the right) unless the
         frame's edge leaves no room that way. Leaders are vertical. */
      function placeAll(order) {
        const pl = basePlacer();
        const out = [];
        let score = 0, lead = 0;
        const done = new Set();
        for (const m of order) {
          const { name, detail, style } = wordsOf(m);
          const full = [[style, name], ...wrap(detail, "note", maxW).map((t) => ["note", t])];
          // The full label, then the name alone, then (last resort) the item's number from the table.
          const tries = [full, [[style, name]], [["strong", String(m.it.__no)]]];
          const outward = m.site ? ["start", "end", "middle"] : m.it.river_mi < 0 ? ["end", "middle", "start"] : ["start", "middle", "end"];
          const edge = m.site ? 10 : m.kind === "confluence" ? 3 : SYM / 2 + 3;
          // For each try, the best spot and whether it would stand in the
          // way of a mark not yet labelled. The first try with a spot that
          // blocks nothing wins (a long label gives way to a shorter one
          // rather than leave a neighbour unlabelled); failing that, the
          // first try with any spot. The number is tried only when neither
          // the full label nor the name fits anywhere.
          let best = null, level = 0, fallback = null;
          for (const [ti, lines] of tries.entries()) {
            if (ti === 2 && fallback) break;    // a number only when no name fits at all
            const h = (lines.length - 1) * step;
            let bestCost = Infinity;
            best = null;
            for (let row = 0; row < 18; row++) {
              outward.forEach((anchor, ai) => {
                const dx = anchor === "start" ? -6 : anchor === "end" ? 6 : 0;
                // Above: the block's last line sits above the symbol; below: its first line under it.
                const y = m.side < 0 ? m.y - edge - 6 - row * 8 - h : m.y + edge + 12 + row * 8;
                const bx = blockBox(lines, anchor, m.x + dx, y, step);
                if (bx[0] > m.x - 1 || bx[2] < m.x + 1) return;      // the leader must meet the block
                if (pl.hits(bx, 5)) return;              // 5 px clear of everything, so separate labels never read as one
                const p0 = [m.x, m.side < 0 ? m.y - edge : m.y + edge];
                const p1 = [m.x, m.side < 0 ? bx[3] + 2 : bx[1] - 2];
                if (Math.abs(p1[1] - p0[1]) > 3 && !pl.leaderClear(p0, p1)) return;
                // Prefer short leaders, the outward side, and spots that leave
                // room for the leaders of marks not yet labelled.
                const blocked = marks.filter((o) => o !== m && !done.has(o) && o.side === m.side && o.x >= bx[0] - 3 && o.x <= bx[2] + 3).length;
                const cost = row + ai * 3 + blocked * 6;
                if (cost < bestCost) { bestCost = cost; best = { lines, anchor, x: m.x + dx, y, box: bx, lead: [p0, p1], blocked, level: 3 - ti }; }
              });
              if (bestCost <= row) break;    // no deeper row can do better
            }
            if (best && !best.blocked) { level = best.level; break; }
            if (best && !fallback) fallback = best;
            best = null;
          }
          if (!best && fallback) { best = fallback; level = fallback.level; }
          done.add(m);
          if (!best) { score -= 20; continue; }
          score += level;
          lead += Math.abs(best.lead[1][1] - best.lead[0][1]);
          pl.box(best.box);
          pl.line(best.lead, 0.5);
          out.push({ m, ...best });
        }
        return { placer: pl, placed: out, score, lead };
      }

      // 3. Draw. Height: from the highest label to the lowest, then the ruler.
      const minY = Math.min(RY - 40, ...placed.map((p) => p.box[1]), ...marks.map((m) => m.y - SYM));
      const maxY = Math.max(RY + 40, ...placed.map((p) => p.box[3]), ...marks.map((m) => m.y + SYM));
      const ty = -minY + 10;
      const axisY = maxY + 28;
      const H = axisY - minY + 10 + 46;
      let s = `<g transform="translate(0 ${ty.toFixed(1)})">`;
      // The site's line: dotted red from the river down to "site" on the ruler, broken around labels.
      s += brokenVLine(X(0), RY + 10, axisY, placed.map((p) => p.box).concat(marks.filter((m) => !m.site && m.kind !== "confluence").map((m) => [m.x - SYM / 2, m.y - SYM / 2, m.x + SYM / 2, m.y + SYM / 2])),
        `stroke="${C.red}" stroke-width="1" stroke-dasharray="2 3"`);
      // The river: solid blue upstream, dashed navy downstream (as on the survey map), arrow for the flow.
      s += `<rect x="${X(-up).toFixed(1)}" y="${RY - 4}" width="${(X(down) - X(-up)).toFixed(1)}" height="8" fill="${C.waterFill}"/>`;
      s += `<line x1="${X(-up).toFixed(1)}" y1="${RY}" x2="${X(0).toFixed(1)}" y2="${RY}" stroke="${C.blue}" stroke-width="2.5"/>`;
      s += `<line x1="${X(0).toFixed(1)}" y1="${RY}" x2="${X(down).toFixed(1)}" y2="${RY}" stroke="${C.navy}" stroke-width="2.5" stroke-dasharray="6 3"/>`;
      s += `<path d="${arrowHead(X(down) + 1, RY)}" fill="${C.navy}"/>`;
      // Joining rivers.
      for (const m of marks) if (m.kind === "confluence") s += `<path d="M${m.x.toFixed(1)} ${RY + 26}L${(m.x + 18).toFixed(1)} ${RY + 3}" stroke="${C.water}" stroke-width="3" stroke-linecap="round" fill="none"/>`;
      // Stems from the river to each symbol, then leaders, symbols and labels.
      for (const m of marks) {
        if (m.site || m.kind === "confluence") continue;
        s += `<line x1="${m.x.toFixed(1)}" y1="${RY + m.side * 4}" x2="${m.x.toFixed(1)}" y2="${(m.y - m.side * (SYM / 2)).toFixed(1)}" stroke="${C.navy}" stroke-width="1"/>`;
      }
      for (const p of placed) if (Math.abs(p.lead[1][1] - p.lead[0][1]) > 2) s += `<line x1="${p.lead[0][0].toFixed(1)}" y1="${p.lead[0][1].toFixed(1)}" x2="${p.lead[1][0].toFixed(1)}" y2="${p.lead[1][1].toFixed(1)}" stroke="${C.navy}" stroke-width="1"/>`;
      for (const m of marks) if (m.kind !== "confluence") s += symbol(m.site ? "site" : m.kind, m.x, m.y, m.site ? 18 : SYM, C);
      for (const p of placed) s += labelBlock(p.lines, p.anchor, p.x, p.y, "#fff", step);
      // The river's name, below the river near the upstream end, where it is clear.
      for (let x = X(-up) + 2; x < X(down) - 60; x += 12) {
        const bx = textBox(river, "water", "start", x, RY + 22);
        if (placer.hits(bx, 4) === 0) { s += label(x, RY + 22, river, "water", "start", "#fff"); placer.box(bx); break; }
      }
      // Ruler in river miles.
      s += `<line x1="${X(-up).toFixed(1)}" y1="${axisY}" x2="${X(down).toFixed(1)}" y2="${axisY}" stroke="${C.inkSoft}" stroke-width="1"/>`;
      const span = up + down, pxPerMi = (W - padL - padR) / span;
      const lstep = [5, 10, 20, 25, 50, 100].find((v) => v * pxPerMi >= (narrow ? 34 : 44)) || 100;
      for (let mi = -Math.floor(up / lstep) * lstep; mi <= down + 1e-9; mi += lstep) {
        const x = X(mi);
        s += `<line x1="${x.toFixed(1)}" y1="${axisY}" x2="${x.toFixed(1)}" y2="${axisY + 5}" stroke="${C.inkSoft}" stroke-width="1"/>`;
        s += label(x, axisY + 18, mi === 0 ? "site" : fmt(Math.abs(mi)), "tick", "middle", "#fff");
      }
      if (narrow) {
        s += label(X(-up), axisY + 36, "Upstream", "tick", "start", "#fff");
        s += label(X(down), axisY + 36, "Downstream", "tick", "end", "#fff");
      } else {
        s += label(X(-up), axisY + 34, "River miles upstream", "tick", "start", "#fff");
        s += label(X(down), axisY + 34, "River miles downstream", "tick", "end", "#fff");
      }
      s += `</g>`;
      return { svg: s, height: H };
    }

    // Table: every item along the river, in order, with its number.
    const where = (mi) => (mi === 0 ? "At the site" : `${fmt(Math.abs(mi), 1)} ${mi < 0 ? "upstream" : "downstream"}`);
    const rows = items.map((it) => ({ cells: [
      `${it.__no}. ${it.kind === "site" ? "Site" : it.label || KIND_NAMES[it.kind]}`,
      KIND_NAMES[it.kind] || it.kind,
      where(it.river_mi),
      it.kind === "site" && amountText ? [amountText, it.detail && !/amount/i.test(it.detail) ? it.detail : null].filter(Boolean).join("; ") : it.detail,
    ] }));
    const t = table(`Along the ${river}, ${fmt(up)} river miles up and ${fmt(down)} down from the site`, ["Feature", "Type", "River miles", "Detail"], rows, { numeric: [2] });
    const flowLine = isNum(block.today_cfs) ? `Flow ${fmtCfs(block.today_cfs)} cfs at ${block.today_gage || "the nearest gage"}${block.as_of ? ` on ${day(block.as_of)}` : ""}.` : "Flow today: not available.";
    const counts = {};
    for (const it of items) if (it.kind !== "site") counts[it.kind] = (counts[it.kind] || 0) + 1;
    const PLURAL = { gage: "streamgages", dam: "dams", power_plant: "power plants", lake: "lakes", confluence: "rivers joining" };
    const SINGLE = { gage: "streamgage", dam: "dam", power_plant: "power plant", lake: "lake", confluence: "river joining" };
    const countText = Object.entries(counts).map(([k, n]) => `${n} ${(n === 1 ? SINGLE : PLURAL)[k] || k}`).join(", ");
    const summary = `The ${river} drawn straight from ${fmt(up)} river miles upstream (left) to ${fmt(down)} downstream (right), the site at 0` +
      `${countText ? `, with ${countText}` : ""}; each is listed in the table below with its river mile. ${flowLine}${amountText ? ` ${amountText}.` : ""}`;
    const C0 = palette();
    const kinds = new Set(items.map((it) => it.kind));
    const keyItems = [
      [keySwatch(symbol("site", 11, 8, 14, C0)), "Site"],
      [keySwatch(`<line x1="1" y1="8" x2="21" y2="8" stroke="${C0.blue}" stroke-width="2.5"/>`), "River upstream"],
      [keySwatch(`<line x1="1" y1="8" x2="14" y2="8" stroke="${C0.navy}" stroke-width="2.5" stroke-dasharray="5 3"/><path d="${arrowHead(14, 8)}" fill="${C0.navy}"/>`), "River downstream, arrow shows the flow"],
    ];
    for (const k of ["gage", "power_plant", "dam", "lake"]) if (kinds.has(k)) keyItems.push([keySwatch(symbol(k, 11, 8, 15, C0)), KIND_NAMES[k]]);
    if (kinds.has("confluence")) keyItems.push([keySwatch(`<path d="M4 14L18 3" stroke="${C0.water}" stroke-width="3" stroke-linecap="round"/>`), "A river joining"]);
    const key = keyList(keyItems, "Key to the river strip");
    key.append(el("li", { class: "hg-key__plain", text: "Features of one kind closer than a symbol's width share one symbol and one label. Where a name does not fit, the strip shows the feature's number from the table below." }));
    return figure({ kind: "profile", title, what: `Features on the ${river} within ${fmt(up)} river miles up and ${fmt(down)} down, by river mile`, asOf: block.as_of, source: block.source, summary, note: block.note, key, tables: [t], draw });
  }

  // ---- 8. Flow context -------------------------------------------------------------------

  /*
    flowContext(block): daily mean flow over the last year or so, drawn over
    each month's usual range at the gage (10th to 90th percentile shaded
    light, 25th to 75th darker, the median as a line), with the lowest flow
    on record, any flow targets, and the amount of the scenario as a small
    bar at the right. When the amount would be too small to see on an
    ordinary (linear) scale, the scale is logarithmic, and the axis says so.
  */
  function flowContext(block) {
    const title = "Flow against the usual range";
    if (!block || (!(block.series || []).length && !Object.keys(block.monthly || {}).length)) return notAvailable(title, block && block.note, "flow");
    // The daily values with a date and a flow above zero, oldest first.
    const series = (block.series || []).filter((p) => p && p.date && isNum(p.cfs) && p.cfs > 0).map((p) => ({ t: dayMs(p.date), date: p.date, cfs: p.cfs })).sort((a, b) => a.t - b.t);
    const monthly = block.monthly || {};
    const months = Array.isArray(block.months) && block.months.length ? block.months.map(Number) : [];
    const someMonths = months.length > 0 && months.length < 12;
    // Flow targets that have a number.
    const targets = (block.targets || []).filter((t) => isNum(t.cfs));
    const amount = isNum(block.amount_cfs) ? block.amount_cfs : null;
    const last = series[series.length - 1] || null;
    // The time span: the daily values' own span, or one calendar year.
    const year = Number(String(block.as_of || "").slice(0, 4)) || new Date().getUTCFullYear();
    const t0 = series.length > 1 ? series[0].t : Date.UTC(year, 0, 1);
    const t1 = series.length > 1 ? series[series.length - 1].t : Date.UTC(year, 11, 31);
    // Every value the scale must hold.
    const shownMonths = [];
    for (let d = new Date(t0); d.getTime() <= t1;) {
      shownMonths.push({ y: d.getUTCFullYear(), m: d.getUTCMonth() });
      d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
    }
    // Since the reservoir system filled (when the engine gives it): each
    // month's percentiles and the lowest daily flow for those years only,
    // shown beside the whole record's. Absent, nothing extra is drawn.
    const regMonthly = block.regulated_monthly && typeof block.regulated_monthly === "object" && Object.keys(block.regulated_monthly).length ? block.regulated_monthly : null;
    const regLow = isNum(block.regulated_record_low_cfs) ? block.regulated_record_low_cfs : null;
    const regPeriod = block.regulated_period || null;
    const regYear = String(regPeriod || "").match(/\d{4}/);           // "1967" from "1967 to 2026"
    const sinceFilled = `since the reservoir system filled${regPeriod ? ` (${regPeriod})` : ""}`;
    const wholeRecord = `whole record${block.period ? ` (${block.period})` : ""}`;
    const values = series.map((p) => p.cfs);
    for (const sm of shownMonths) {
      for (const table of [monthly, regMonthly || {}]) {
        const st = table[String(sm.m + 1)];
        if (st) for (const k of ["p10", "p25", "p50", "p75", "p90"]) if (isNum(st[k])) values.push(st[k]);
      }
    }
    if (isNum(block.record_low_cfs)) values.push(block.record_low_cfs);
    if (regLow !== null) values.push(regLow);
    for (const t of targets) values.push(t.cfs);
    const top = Math.max(...values, amount || 0);
    const useLog = amount !== null ? amount / top < 0.02 : (Math.min(...values) / top) < 0.05;

    /* Draw the flow chart at a given width (W pixels). */
    function draw(W, id) {
      const C = palette();
      const narrow = W < NARROW;
      // The vertical scale.
      let lo, hi, gridValues;
      // niceUp(v): the first round number (1, 2 or 5 times a power of ten) at
      // or above v, for the top of the scale and the step between grid lines.
      const niceUp = (v) => { const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 5, 10].map((m) => m * p).find((x) => x >= v * 0.999); };
      if (useLog) {
        lo = 10 ** Math.floor(Math.log10(Math.min(...values, amount || Infinity) * 0.98));
        hi = niceUp(top * 1.04);
        gridValues = [];
        for (let v = lo; v <= hi * 1.0001; v *= 10) gridValues.push(v);
        if (gridValues[gridValues.length - 1] < hi) gridValues.push(hi);
      } else {
        lo = 0;
        hi = niceUp(top * 1.06);
        const stepV = niceUp(hi / 5);
        gridValues = [];
        for (let v = 0; v <= hi + 1e-9; v += stepV) gridValues.push(v);
      }
      const gridText = gridValues.map((v) => fmt(v, v < 1 ? 1 : 0));
      const ml = Math.ceil(Math.max(...gridText.map((t) => textWidth(t, "tick")))) + 12;
      // The labels in the right margin: words on wide screens, numbers on phones.
      const refs = [];
      if (last) refs.push({ v: last.cfs, text: narrow ? fmtCfs(last.cfs) : `${day(last.date).replace(/, \d{4}$/, "")}: ${fmtCfs(last.cfs)}`, style: "strong" });
      for (const t of targets) refs.push({ v: t.cfs, text: narrow ? fmtCfs(t.cfs) : `Target ${fmtCfs(t.cfs)}`, style: "note" });
      if (isNum(block.record_low_cfs)) refs.push({ v: block.record_low_cfs, text: narrow ? fmtCfs(block.record_low_cfs) : `Record low ${fmtCfs(block.record_low_cfs)}`, style: "note" });
      if (regLow !== null) refs.push({ v: regLow, text: narrow ? fmtCfs(regLow) : `Low since ${regYear ? regYear[0] : "filled"} ${fmtCfs(regLow)}`, style: "note" });
      if (amount !== null) refs.push({ v: amount, text: narrow ? fmtCfs(amount) : `Amount ${fmtCfs(amount)}`, style: "strong", isAmount: true });
      const mr = Math.ceil(Math.max(30, ...refs.map((r) => textWidth(r.text, r.style)))) + 26;
      const mt = 26 + (someMonths ? 10 : 0), mb = 46;
      const ph = printing ? 200 : narrow ? 230 : 280;   // the plot's height (shorter on paper)
      const pw = W - ml - mr;
      const amountGap = amount !== null ? 22 : 0;       // room at the right of the plot for the amount's bar
      const H = mt + ph + mb;
      const yOf = (v) => (useLog ? mt + (Math.log10(hi) - Math.log10(Math.max(v, lo))) / (Math.log10(hi) - Math.log10(lo)) * ph : mt + (hi - v) / (hi - lo) * ph);
      const Y = yOf;
      // Where a date sits across the plot (the right end is kept for the amount's bar).
      const X = (t) => ml + (t - t0) / Math.max(1, t1 - t0) * (pw - amountGap);
      let s = "";
      // Axis title above the plot.
      const axisTitle = useLog
        ? (narrow ? "Cubic feet per second, log scale" : "Cubic feet per second, logarithmic scale (each line is ten times the one below)")
        : "Cubic feet per second, linear scale";
      s += label(0, 12, axisTitle, "tick", "start", "#fff");
      // Grid lines and their values (a value too close to the one below it is not written).
      let lastLabelY = Infinity;
      gridValues.forEach((v, i) => {
        const y = Y(v);
        s += `<line x1="${ml}" y1="${y.toFixed(1)}" x2="${ml + pw}" y2="${y.toFixed(1)}" stroke="${C.ruleSoft}" stroke-width="1"/>`;
        if (lastLabelY - y >= 16) { s += label(ml - 6, y + 4, gridText[i], "tick", "end", "#fff"); lastLabelY = y; }
      });
      if (useLog) {
        for (let v = lo; v < hi; v *= 10) for (let m = 2; m <= 9; m++) {
          const w = v * m; if (w >= hi) break;
          s += `<line x1="${ml - 3}" y1="${Y(w).toFixed(1)}" x2="${ml}" y2="${Y(w).toFixed(1)}" stroke="${C.field}" stroke-width="1"/>`;
        }
      }
      // Each month's usual range, then its median.
      const monthEdges = shownMonths.map((sm) => {
        const a = Math.max(t0, Date.UTC(sm.y, sm.m, 1)), b = Math.min(t1, Date.UTC(sm.y, sm.m + 1, 1));
        return { ...sm, a, b };
      });
      for (const me of monthEdges) {
        const st = monthly[String(me.m + 1)];
        if (!st) continue;
        const xa = X(me.a), xb = X(me.b);
        if (isNum(st.p10) && isNum(st.p90)) s += `<rect x="${xa.toFixed(1)}" y="${Y(st.p90).toFixed(1)}" width="${(xb - xa).toFixed(1)}" height="${(Y(st.p10) - Y(st.p90)).toFixed(1)}" fill="${C.waterFill}" fill-opacity="0.45"/>`;
        if (isNum(st.p25) && isNum(st.p75)) s += `<rect x="${xa.toFixed(1)}" y="${Y(st.p75).toFixed(1)}" width="${(xb - xa).toFixed(1)}" height="${(Y(st.p25) - Y(st.p75)).toFixed(1)}" fill="${C.waterFill}"/>`;
        if (isNum(st.p50)) s += `<line x1="${xa.toFixed(1)}" y1="${Y(st.p50).toFixed(1)}" x2="${xb.toFixed(1)}" y2="${Y(st.p50).toFixed(1)}" stroke="${C.waterDeep}" stroke-width="1.25"/>`;
      }
      // Each month's median since the reservoir system filled, dashed navy.
      if (regMonthly) {
        for (const me of monthEdges) {
          const st = regMonthly[String(me.m + 1)];
          if (st && isNum(st.p50)) s += `<line x1="${X(me.a).toFixed(1)}" y1="${Y(st.p50).toFixed(1)}" x2="${X(me.b).toFixed(1)}" y2="${Y(st.p50).toFixed(1)}" stroke="${C.navy}" stroke-width="1.25" stroke-dasharray="4 2.5"/>`;
        }
      }
      // Scenario months: a navy bar above the plot over each month the scenario covers.
      if (someMonths) {
        for (const me of monthEdges) if (months.includes(me.m + 1)) s += `<rect x="${X(me.a).toFixed(1)}" y="${mt - 9}" width="${(X(me.b) - X(me.a)).toFixed(1)}" height="5" fill="${C.navy}"/>`;
      }
      // Reference lines: targets dashed navy, the record low dotted ink.
      for (const t of targets) s += `<line x1="${ml}" y1="${Y(t.cfs).toFixed(1)}" x2="${(ml + pw).toFixed(1)}" y2="${Y(t.cfs).toFixed(1)}" stroke="${C.navy}" stroke-width="1.25" stroke-dasharray="7 4"/>`;
      if (isNum(block.record_low_cfs)) s += `<line x1="${ml}" y1="${Y(block.record_low_cfs).toFixed(1)}" x2="${(ml + pw).toFixed(1)}" y2="${Y(block.record_low_cfs).toFixed(1)}" stroke="${C.ink}" stroke-width="1.25" stroke-dasharray="1.5 3"/>`;
      // The lowest flow since the reservoir system filled: a dot-dash ink line.
      if (regLow !== null) s += `<line x1="${ml}" y1="${Y(regLow).toFixed(1)}" x2="${(ml + pw).toFixed(1)}" y2="${Y(regLow).toFixed(1)}" stroke="${C.ink}" stroke-width="1.25" stroke-dasharray="8 3 1.5 3"/>`;
      // The daily flow, broken where days are missing, and its last day marked.
      if (series.length) {
        let d = "", prev = null;
        for (const p of series) {
          const gapDay = prev && p.t - prev.t > 1.5 * 86400000;
          d += `${!prev || gapDay ? "M" : "L"}${X(p.t).toFixed(1)} ${Y(p.cfs).toFixed(1)}`;
          prev = p;
        }
        s += `<path d="${d}" fill="none" stroke="${C.navy}" stroke-width="1.75" stroke-linejoin="round"/>`;
        s += `<circle class="hg-mark" cx="${X(last.t).toFixed(1)}" cy="${Y(last.cfs).toFixed(1)}" r="4" fill="${C.navy}" stroke="#fff" stroke-width="1.5"/>`;
      }
      // The amount, to scale, as a small bar at the right end of the plot.
      if (amount !== null) {
        const xa = ml + pw - 13;
        const yb = useLog ? mt + ph : Y(0);
        s += `<rect class="hg-mark" x="${xa}" y="${Y(amount).toFixed(1)}" width="9" height="${Math.max(1.5, yb - Y(amount)).toFixed(1)}" fill="${C.navy}"/>`;
      }
      // Axes.
      s += `<line x1="${ml}" y1="${mt}" x2="${ml}" y2="${mt + ph}" stroke="${C.inkSoft}" stroke-width="1"/>`;
      s += `<line x1="${ml}" y1="${mt + ph}" x2="${ml + pw}" y2="${mt + ph}" stroke="${C.inkSoft}" stroke-width="1"/>`;
      // Month names under the plot: each month (every third on phones), the year under January.
      for (const me of monthEdges) {
        const xa = X(me.a), xb = X(me.b);
        if (me.a === Date.UTC(me.y, me.m, 1)) s += `<line x1="${xa.toFixed(1)}" y1="${mt + ph}" x2="${xa.toFixed(1)}" y2="${mt + ph + 5}" stroke="${C.inkSoft}" stroke-width="1"/>`;
        const wide = xb - xa;
        const show = narrow ? me.m % 3 === 0 : true;
        if (show && wide >= (narrow ? 8 : 18) && (me.b - me.a) >= 10 * 86400000) {
          s += label((xa + xb) / 2, mt + ph + 18, MONTHS[me.m], "tick", "middle", "#fff");
          if (me.m === 0) s += label((xa + xb) / 2, mt + ph + 34, String(me.y), "tick", "middle", "#fff");
        }
      }
      // Margin labels, moved apart so none overlap, each with a leader to its line.
      const gx = ml + pw + 18;
      const lab = refs.map((r) => ({ ...r, y0: Y(r.v), y: Y(r.v) })).sort((a, b) => a.y0 - b.y0);
      for (let i = 1; i < lab.length; i++) lab[i].y = Math.max(lab[i].y, lab[i - 1].y + 15);
      const bottomLimit = mt + ph + 8;
      for (let i = lab.length - 1; i >= 0; i--) {
        const limit = i === lab.length - 1 ? bottomLimit : lab[i + 1].y - 15;
        if (lab[i].y > limit) lab[i].y = limit;
      }
      for (const r of lab) {
        const fromX = r.isAmount ? ml + pw - 4 : ml + pw;
        s += `<path d="M${fromX} ${r.y0.toFixed(1)}L${gx - 10} ${r.y0.toFixed(1)}L${gx - 3} ${r.y.toFixed(1)}" fill="none" stroke="${C.field}" stroke-width="1"/>`;
        s += label(gx, r.y + 4, r.text, r.style, "start", "#fff");
      }
      return { svg: s, height: H };
    }

    // Key: the same lines and fills as the drawing.
    const C0 = palette();
    const keyItems = [];
    if (series.length) keyItems.push([keySwatch(`<line x1="1" y1="8" x2="21" y2="8" stroke="${C0.navy}" stroke-width="1.75"/>`), "Daily mean flow"]);
    keyItems.push([keySwatch(`<rect x="1" y="1" width="20" height="14" fill="${C0.waterFill}" fill-opacity="0.45"/><rect x="1" y="4.5" width="20" height="7" fill="${C0.waterFill}"/><line x1="1" y1="8" x2="21" y2="8" stroke="${C0.waterDeep}" stroke-width="1.25"/>`),
      "Usual range for the month: 10th to 90th percentile (light), 25th to 75th (darker), median (line)"]);
    if (targets.length) keyItems.push([keySwatch(`<line x1="1" y1="8" x2="21" y2="8" stroke="${C0.navy}" stroke-width="1.25" stroke-dasharray="7 4"/>`), targets.map((t) => `${t.label}, ${fmtCfs(t.cfs)} cfs`).join("; ")]);
    if (regMonthly) keyItems.push([keySwatch(`<line x1="1" y1="8" x2="21" y2="8" stroke="${C0.navy}" stroke-width="1.25" stroke-dasharray="4 2.5"/>`), `Median for the month ${sinceFilled}`]);
    if (isNum(block.record_low_cfs)) keyItems.push([keySwatch(`<line x1="1" y1="8" x2="21" y2="8" stroke="${C0.ink}" stroke-width="1.25" stroke-dasharray="1.5 3"/>`), `Lowest daily flow, ${wholeRecord}: ${fmtCfs(block.record_low_cfs)} cfs (${day(block.record_low_date)})`]);
    if (regLow !== null) keyItems.push([keySwatch(`<line x1="1" y1="8" x2="21" y2="8" stroke="${C0.ink}" stroke-width="1.25" stroke-dasharray="8 3 1.5 3"/>`), `Lowest daily flow ${sinceFilled}: ${fmtCfs(regLow)} cfs${block.regulated_record_low_date ? ` (${day(block.regulated_record_low_date)})` : ""}`]);
    if (amount !== null) keyItems.push([keySwatch(`<rect x="7" y="2" width="8" height="13" fill="${C0.navy}"/>`), `Amount of the scenario, ${fmtCfs(amount)} cfs, to scale`]);
    if (someMonths) keyItems.push([keySwatch(`<rect x="1" y="5" width="20" height="5" fill="${C0.navy}"/>`), "Months in the scenario"]);
    const key = keyList(keyItems, "Key to the flow chart");

    // Tables: the reference values; each month's usual range; every daily value.
    const refRows = [];
    if (last) refRows.push({ cells: ["Latest daily mean flow", fmtCfs(last.cfs), day(last.date)] });
    if (series.length) {
      const hiP = series.reduce((a, p) => (p.cfs > a.cfs ? p : a)), loP = series.reduce((a, p) => (p.cfs < a.cfs ? p : a));
      refRows.push({ cells: ["Highest daily mean in the chart", fmtCfs(hiP.cfs), day(hiP.date)] });
      refRows.push({ cells: ["Lowest daily mean in the chart", fmtCfs(loP.cfs), day(loP.date)] });
    }
    for (const t of targets) refRows.push({ cells: [t.label, fmtCfs(t.cfs), "not dated"] });
    if (regLow !== null || regMonthly) {
      // Both periods, each named, when the engine gives the later one.
      refRows.push({ cells: [`Lowest daily flow, ${wholeRecord}`, fmtCfs(block.record_low_cfs), block.record_low_date ? day(block.record_low_date) : NOT_AVAILABLE_TEXT] });
      refRows.push({ cells: [`Lowest daily flow ${sinceFilled}`, fmtCfs(regLow), block.regulated_record_low_date ? day(block.regulated_record_low_date) : NOT_AVAILABLE_TEXT] });
    } else {
      refRows.push({ cells: ["Lowest daily flow on record", fmtCfs(block.record_low_cfs), block.record_low_date ? day(block.record_low_date) : NOT_AVAILABLE_TEXT] });
    }
    refRows.push({ cells: ["Amount of the scenario", amount === null ? NOT_AVAILABLE_TEXT : fmtCfs(amount), "as entered"] });
    const refTable = table(`Flow values at ${block.gage_label || "the gage"}, cubic feet per second`, ["Value", "Cubic feet per second", "Date"], refRows, { numeric: [1], fit: true });
    const monthRows = [];
    for (let m = 1; m <= 12; m++) {
      const st = monthly[String(m)];
      if (!st) continue;
      monthRows.push({ cells: [MONTHS_LONG[m - 1], fmtCfs(st.p10), fmtCfs(st.p25), fmtCfs(st.p50), fmtCfs(st.p75), fmtCfs(st.p90), months.length ? (months.includes(m) ? "Yes" : "No") : NOT_AVAILABLE_TEXT] });
    }
    const monthTable = monthRows.length ? table("Usual flow for each month (percentiles of daily mean flow), cubic feet per second",
      ["Month", "10th percentile", "25th", "Median", "75th", "90th", "In the scenario"], monthRows, { numeric: [1, 2, 3, 4, 5], className: "hg-table--months" }) : null;
    // The same table for the years since the reservoir system filled, when given.
    const regRows = [];
    for (let m = 1; m <= 12 && regMonthly; m++) {
      const st = regMonthly[String(m)];
      if (!st) continue;
      regRows.push({ cells: [MONTHS_LONG[m - 1], fmtCfs(st.p10), fmtCfs(st.p25), fmtCfs(st.p50), fmtCfs(st.p75), fmtCfs(st.p90), months.length ? (months.includes(m) ? "Yes" : "No") : NOT_AVAILABLE_TEXT] });
    }
    const regTable = regRows.length ? table(`Usual flow for each month ${sinceFilled} (percentiles of daily mean flow), cubic feet per second`,
      ["Month", "10th percentile", "25th", "Median", "75th", "90th", "In the scenario"], regRows, { numeric: [1, 2, 3, 4, 5], className: "hg-table--months-since" }) : null;
    let daily = null;
    if (series.length) {
      daily = el("details", { class: "hg-details" });
      daily.append(el("summary", { text: `Every daily value in the chart (${fmt(series.length)} days)` }));
      daily.append(table(`Daily mean flow at ${block.gage_label || "the gage"}, cubic feet per second`, ["Date", "Cubic feet per second"],
        series.map((p) => ({ cells: [day(p.date), fmtCfs(p.cfs)] })), { numeric: [1], fit: true }));
    }
    const share = amount !== null && last ? ` The amount, ${fmtCfs(amount)} cfs, is ${fmt(amount / last.cfs * 100, amount / last.cfs * 100 < 0.01 ? 4 : 2)}% of the latest daily flow.` : "";
    const summary = `${series.length ? `Daily mean flow at ${block.gage_label || "the gage"} from ${day(series[0].date)} to ${day(last.date)}, ${fmtCfs(last.cfs)} cfs on the last day` : `Usual flow by month at ${block.gage_label || "the gage"}; no daily values`}, ` +
      `drawn on a ${useLog ? "logarithmic" : "linear"} scale over each month's usual range.` +
      (targets.length ? ` Targets: ${targets.map((t) => `${t.label} ${fmtCfs(t.cfs)} cfs`).join(", ")}.` : "") +
      (isNum(block.record_low_cfs) ? ` Lowest daily flow, ${wholeRecord}: ${fmtCfs(block.record_low_cfs)} cfs (${day(block.record_low_date)}).` : "") +
      (regLow !== null ? ` Lowest daily flow ${sinceFilled}: ${fmtCfs(regLow)} cfs${block.regulated_record_low_date ? ` (${day(block.regulated_record_low_date)})` : ""}.` : "") +
      (regMonthly ? " A dashed line marks each month's median for those years." : "") +
      share + (someMonths ? ` Months in the scenario: ${months.map((m) => MONTHS_LONG[m - 1]).join(", ")}.` : "");
    return figure({ kind: "flow", title, what: `Daily mean flow at ${block.gage_label || "the gage"}${block.gage_id ? ` (${/^USGS/.test(block.gage_id) ? "" : "USGS "}${block.gage_id})` : ""} and its usual range by month`, asOf: block.as_of, source: block.source, summary, note: block.note, key, tables: [refTable, monthTable, regTable, daily], draw });
  }

  // ---- 9. Wells by distance band ---------------------------------------------------------

  const TYPE_ORDER = ["domestic", "irrigation", "industrial", "high_yield", "multi_family", "other"];
  const TYPE_NAMES = { domestic: "Domestic", irrigation: "Irrigation", industrial: "Industrial", high_yield: "High yield", multi_family: "Multi-family", other: "Other" };

  /* The fill and pattern for one well type in the bar chart (a second cue
     besides color: solid, diagonal lines, dots, cross-hatch, open). */
  function typeFill(type, id, C) {
    const p = `${id}-${type}`;
    const defs = {
      domestic: "",
      irrigation: `<pattern id="${p}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="${C.water}"/><line x1="0" y1="0" x2="0" y2="6" stroke="#fff" stroke-width="1.6"/></pattern>`,
      industrial: `<pattern id="${p}" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill="${C.inkSoft}"/><circle cx="3" cy="3" r="1.2" fill="#fff"/></pattern>`,
      high_yield: `<pattern id="${p}" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill="${C.waterDeep}"/><path d="M0 3H6M3 0V6" stroke="#fff" stroke-width="1"/></pattern>`,
      multi_family: `<pattern id="${p}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><rect width="6" height="6" fill="${C.navy}"/><line x1="0" y1="0" x2="0" y2="6" stroke="#fff" stroke-width="1.2"/></pattern>`,
      other: `<pattern id="${p}" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="#fff"/><line x1="0" y1="0" x2="0" y2="5" stroke="${C.field}" stroke-width="1.3"/></pattern>`,
    };
    const fill = type === "domestic" ? C.navy : `url(#${p})`;
    const stroke = type === "other" ? C.field : "none";
    return { def: defs[type] || defs.other, fill, stroke };
  }

  /*
    wellsByBand(block): one bar for each distance band from the site
    (0 to 1 mile, 1 to 2, 2 to 5, 5 to 10), split by well type. Counts sit
    on small white plates inside the parts wide enough to hold them; all
    counts are in the table. Public supply wells are never drawn as points:
    they appear as one count for the county.
  */
  function wellsByBand(block) {
    const title = "Well records by distance from the site";
    if (!block || !Array.isArray(block.bands) || !block.bands.length) return notAvailable(title, block && block.note, "wells");
    const bands = block.bands;
    const present = new Set();
    for (const b of bands) for (const k of Object.keys(b.counts || {})) present.add(k);
    const types = TYPE_ORDER.filter((t) => present.has(t)).concat([...present].filter((t) => !TYPE_ORDER.includes(t)));
    // A band's total of the counts given, and whether every type had a count.
    const totalOf = (b) => {
      const vals = types.map((t) => (b.counts || {})[t]);
      const known = vals.filter(isNum);
      return { sum: known.reduce((a, v) => a + v, 0), complete: known.length === vals.length };
    };
    // A band's name, such as "2 to 5 mi".
    const bandName = (b) => `${fmt(b.from_mi)} to ${fmt(b.to_mi)} mi`;
    const ps = block.public_supply_by_county;

    /* Draw the bars at a given width (W pixels). */
    function draw(W, id) {
      const C = palette();
      const narrow = W < NARROW;
      const labW = Math.ceil(Math.max(...bands.map((b) => textWidth(bandName(b), "label")))) + 12;
      const totW = Math.ceil(Math.max(...bands.map((b) => textWidth(`${fmt(totalOf(b).sum)} records`, "note")))) + 10;
      const x0 = labW, x1 = W - totW - 4;
      const maxTotal = Math.max(1, ...bands.map((b) => totalOf(b).sum));
      const per = (x1 - x0) / maxTotal;
      const rowH = 34, barH = 20, top = 8;
      const fills = Object.fromEntries(types.map((t) => [t, typeFill(t, id, C)]));
      let s = `<defs>${types.map((t) => fills[t].def).join("")}</defs>`;
      bands.forEach((b, i) => {
        const y = top + i * rowH;
        s += label(x0 - 10, y + barH / 2 + 4.5, bandName(b), "label", "end", "#fff");
        let x = x0;
        for (const t of types) {
          const v = (b.counts || {})[t];
          if (!isNum(v) || v <= 0) continue;
          const w = v * per;
          s += `<rect class="hg-mark hg-bar" x="${x.toFixed(1)}" y="${y}" width="${Math.max(1, w - 1.5).toFixed(1)}" height="${barH}" fill="${fills[t].fill}" stroke="${fills[t].stroke}" stroke-width="1"/>`;
          const tw = textWidth(fmt(v), "label");
          if (w - 1.5 >= tw + 10) {
            const cx = x + (w - 1.5) / 2;
            s += `<rect x="${(cx - tw / 2 - 3).toFixed(1)}" y="${y + 3}" width="${(tw + 6).toFixed(1)}" height="${barH - 6}" fill="#fff" rx="1"/>`;
            s += `<text class="hg-label hg-lbl hg-inbar" x="${cx.toFixed(1)}" y="${y + barH / 2 + 4.5}" text-anchor="middle">${fmt(v)}</text>`;
          }
          x += w;
        }
        const tot = totalOf(b);
        s += label(x + 6, y + barH / 2 + 4.5, `${fmt(tot.sum)} record${tot.sum === 1 ? "" : "s"}`, "note", "start", "#fff");
      });
      // Scale under the bars, in records.
      const ay = top + bands.length * rowH - 4;
      const stepV = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500].find((v) => v * per >= (narrow ? 36 : 48)) || 1000;
      s += `<line x1="${x0}" y1="${ay}" x2="${x1}" y2="${ay}" stroke="${C.inkSoft}" stroke-width="1"/>`;
      for (let v = 0; v <= maxTotal; v += stepV) {
        const x = x0 + v * per;
        s += `<line x1="${x.toFixed(1)}" y1="${ay}" x2="${x.toFixed(1)}" y2="${ay + 5}" stroke="${C.inkSoft}" stroke-width="1"/>`;
        s += label(x, ay + 18, fmt(v), "tick", "middle", "#fff");
      }
      s += label(x0, ay + 36, "Number of well records", "tick", "start", "#fff");
      let y = ay + 50;
      // Public supply: one dashed box with the county count, never points.
      const psText = ps && isNum(ps.count)
        ? `Public supply wells: ${fmt(ps.count)} in ${countyName(ps.county)}, counted by county only and never placed.`
        : "Public supply wells: county count not available; never placed.";
      const lines = wrap(psText, "note", W - x0 - 20);
      const boxH = 12 + lines.length * 15;
      s += `<rect x="${x0}" y="${y}" width="${(W - x0 - 2).toFixed(1)}" height="${boxH}" fill="#fff" stroke="${C.field}" stroke-dasharray="4 3"/>`;
      lines.forEach((t, i) => { s += `<text class="hg-note hg-lbl" x="${x0 + 10}" y="${y + 19 + i * 15}">${esc(t)}</text>`; });
      return { svg: s, height: y + boxH + 4 };
    }

    // Key: each type's fill, for the types the bars draw (a type with no
    // record in any band draws nothing, so it is left out of the key; the
    // table still lists it with its zeros).
    const C0 = palette();
    const kid = nextId("hgk");
    const drawnTypes = types.filter((t) => bands.some((b) => { const v = (b.counts || {})[t]; return !isNum(v) || v > 0; }));
    const keyItems = drawnTypes.map((t) => {
      const f = typeFill(t, kid, C0);
      const none = bands.every((b) => !isNum((b.counts || {})[t]));
      return [keySwatch(`<defs>${f.def}</defs><rect x="1" y="2" width="20" height="12" fill="${f.fill}" stroke="${f.stroke === "none" ? C0.outline : f.stroke}" stroke-width="1"/>`), `${TYPE_NAMES[t] || t}${none ? " (not available)" : ""}`];
    });
    const key = keyList(keyItems, "Key to the well bars");
    // Tables: counts by band and type; public supply by county.
    const rows = bands.map((b) => {
      const tot = totalOf(b);
      return { cells: [bandName(b), ...types.map((t) => fmt((b.counts || {})[t])), tot.complete ? fmt(tot.sum) : `${fmt(tot.sum)} counted; some types not available`] };
    });
    const t = table("Well records by distance band and type", ["Distance from the site", ...types.map((tp) => TYPE_NAMES[tp] || tp), "All records"], rows, { numeric: types.map((_, i) => i + 1).concat([types.length + 1]) });
    const psTable = table("Public supply wells, counted by county only (never placed)", ["County", "Public supply wells"],
      [{ cells: [ps && ps.county ? countyName(ps.county) : NOT_AVAILABLE_TEXT, ps && isNum(ps.count) ? fmt(ps.count) : NOT_AVAILABLE_TEXT] }], { numeric: [1], fit: true });
    const allKnown = bands.reduce((a, b) => a + totalOf(b).sum, 0);
    const missingTypes = types.filter((tp) => bands.every((b) => !isNum((b.counts || {})[tp])));
    const summary = `Bars of well records by distance from the site, split by type: ${fmt(allKnown)} counted within ${fmt(Math.max(...bands.map((b) => b.to_mi)))} miles, ` +
      bands.map((b) => `${fmt(totalOf(b).sum)} at ${bandName(b)}`).join(", ") + "." +
      (missingTypes.length ? ` Counts for ${missingTypes.map((tp) => (TYPE_NAMES[tp] || tp).toLowerCase()).join(" and ")} are not available.` : "") +
      " Every count is in the table below." +
      (ps && isNum(ps.count) ? ` Public supply wells: ${fmt(ps.count)} in ${countyName(ps.county)}, counted by county only.` : " Public supply wells: county count not available.");
    return figure({ kind: "wells", title, what: "Water well records in distance bands from the site, by type", asOf: block.as_of, source: block.source, summary, note: block.note, key, tables: [t, psTable], draw });
  }

  // ---- 10. Drawdown screening: plan view (concept B) ------------------------------------------

  /* Lines in the result may be one line (a list of points) or several. */
  function asLines(v) {
    if (!Array.isArray(v) || !v.length) return [];
    return isNum(v[0][0]) ? [v] : v.filter((l) => Array.isArray(l) && l.length > 1);
  }

  /*
    Join pieces of a line whose ends meet (within `tol` miles), so a river
    cut into pieces by the engine draws as one unbroken line. A piece may
    meet the next one end to start, or either may run the other way.
  */
  function joinLines(lines, tol = 0.01) {
    const pieces = lines.map((l) => l.slice());
    const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= tol;
    let joined = true;
    while (joined) {
      joined = false;
      for (let i = 0; i < pieces.length && !joined; i++) {
        for (let j = 0; j < pieces.length && !joined; j++) {
          if (i === j) continue;
          const a = pieces[i], b = pieces[j];
          // Turn b around when its far end is the one that meets a's end.
          let next = null;
          if (near(a[a.length - 1], b[0])) next = b;
          else if (near(a[a.length - 1], b[b.length - 1])) next = b.slice().reverse();
          if (!next) continue;
          pieces[i] = a.concat(next.slice(1));
          pieces.splice(j, 1);
          joined = true;
        }
      }
    }
    return pieces;
  }

  /* The shortest distance from a point to a line made of points. */
  function distToLine(p, line) {
    let best = Infinity;
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const len2 = dx * dx + dy * dy || 1;
      const t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2, 0, 1);
      best = Math.min(best, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy));
    }
    return best;
  }

  /* "1 well record is drawn by type." or "3 well records are drawn by type." */
  function wellsDrawnText(n) {
    return n === 1 ? "1 well record is drawn by type." : `${fmt(n)} well records are drawn by type.`;
  }

  /* A message used when the screening view is off or has no data. */
  function drawdownOff(title, block, kind) {
    if (!block) return notAvailable(title, null, kind);
    if (block.enabled === false) return notAvailable(title, block.note || "The drawdown screening view is off. It is drawn only when the screening view is turned on.", kind);
    return null;
  }

  /*
    drawdownPlan(block): a map around the site (north up, miles) with dashed
    rings of equal estimated drop in the water level (4, 2, 1 and 0.5 ft at
    the high end of the assumed range), the river, the valley wall, and well
    records drawn by type. The rings are a screening estimate, not an impact
    zone, and the map says so. Public supply wells are never drawn.
  */
  function drawdownPlan(block) {
    const title = "Drawdown screening: map view";
    const off = drawdownOff(title, block, "plan");
    if (off) return off;
    if (!block.frame || !isNum(block.frame.width_mi) || !isNum(block.frame.height_mi)) return notAvailable(title, block.note, "plan");
    const fw = block.frame.width_mi, fh = block.frame.height_mi;
    const center = Array.isArray(block.frame.center) ? block.frame.center : [0, 0];
    // Every piece of the river (the engine may cut it where it leaves the
    // frame or bends), joined where the pieces meet, so it crosses the map.
    const rivers = joinLines(asLines(block.river_lines || block.river_line));
    // The valley wall's real segments (valley_wall_lines); the older single
    // outline (valley_wall) runs along the frame's edges, so it is the fallback only.
    const walls = joinLines(asLines(block.valley_wall_lines || block.valley_wall));
    // Rings with a value and a shape, the largest drop (the innermost ring) first.
    const rings = (block.rings || []).filter((r) => isNum(r.feet) && Array.isArray(r.polygon) && r.polygon.length > 2).slice().sort((a, b) => b.feet - a.feet);
    // Well records with a place on the map; public supply wells are never drawn.
    const wells = (block.wells || []).filter((w) => isNum(w.x) && isNum(w.y) && wellType(w) !== "public");
    const riverName = block.river_name || "River";
    // True when a well lies inside the map's frame.
    const inFrame = (w) => Math.abs(w.x - center[0]) <= fw / 2 && Math.abs(w.y - center[1]) <= fh / 2;
    // How far each ring reaches from the site, within the map.
    const reach = rings.map((r) => Math.max(0, ...r.polygon.filter((p) => Math.abs(p[0] - center[0]) <= fw / 2 && Math.abs(p[1] - center[1]) <= fh / 2).map((p) => Math.hypot(p[0], p[1]))));

    /* Draw the drawdown map at a given width (W pixels): rings, river, valley wall, well records
       and labels, then the scale bar and north arrow under it. */
    function draw(W, id) {
      const C = palette();
      const narrow = W < NARROW;
      let H = Math.round(W * fh / fw);
      H = clamp(H, 220, 620);
      const k = Math.min((W - 2) / fw, (H - 2) / fh);
      const STRIP = 34;   // under the map: the scale bar and the north arrow
      const P = (p) => [W / 2 + (p[0] - center[0]) * k, H / 2 - (p[1] - center[1]) * k];
      const riverW = clamp((block.river_width_mi || 0.1) * k, 5, 26);
      const placer = makePlacer([3, 3, W - 3, H - 3]);
      const riverPx = rivers.map((l) => l.map(P));
      const wallPx = walls.map((l) => l.map(P));
      riverPx.forEach((l) => placer.line(l, riverW / 2 + 1));
      wallPx.forEach((l) => placer.line(l, 1.5));
      const [sx, sy] = P([0, 0]);
      placer.box([sx - 10, sy - 10, sx + 10, sy + 10]);
      // Wells by type, inside the map.
      const wellMarks = wells.filter(inFrame).map((w) => ({ w, type: wellType(w), p: P([w.x, w.y]) }));
      // Records closer than a symbol's width are nudged apart, as printed maps do.
      for (let pass = 0; pass < 30; pass++) {
        let moved = false;
        for (let i = 0; i < wellMarks.length; i++) for (let j = i + 1; j < wellMarks.length; j++) {
          const a = wellMarks[i].p, b = wellMarks[j].p;
          const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy);
          if (d >= 12.5) continue;
          const ux = d ? dx / d : 1, uy = d ? dy / d : 0, push = (12.5 - d) / 2;
          wellMarks[i].p = [a[0] - ux * push, a[1] - uy * push];
          wellMarks[j].p = [b[0] + ux * push, b[1] + uy * push];
          moved = true;
        }
        if (!moved) break;
      }
      for (const m of wellMarks) placer.box([m.p[0] - 7, m.p[1] - 7, m.p[0] + 7, m.p[1] + 7]);
      // Rings: each edge cut into short pieces; pieces lying on the river or
      // the valley wall (where the ring was cut) are not drawn.
      const ringPieces = rings.map((r) => {
        const pts = r.polygon.map(P);
        if (pts.length && (pts[0][0] !== pts[pts.length - 1][0] || pts[0][1] !== pts[pts.length - 1][1])) pts.push(pts[0]);
        const pieces = [];
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1], b = pts[i];
          const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3));
          for (let j = 0; j < n; j++) {
            const p = [a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n];
            const q = [a[0] + (b[0] - a[0]) * (j + 1) / n, a[1] + (b[1] - a[1]) * (j + 1) / n];
            const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
            const onRiver = riverPx.some((l) => distToLine(mid, l) <= riverW / 2 + 2.5);
            const onWall = wallPx.some((l) => distToLine(mid, l) <= 2.5);
            const onFrame = mid[0] < 2.5 || mid[0] > W - 2.5 || mid[1] < 2.5 || mid[1] > H - 2.5;
            pieces.push({ p, q, mid, hidden: onRiver || onWall || onFrame, gap: false });
          }
        }
        return { r, pieces };
      });
      // The north arrow, scale bar and screening note go in clear corners
      // first (clear of symbols, the river and the wall; they cover rings).
      const corners = makePlacer([3, 3, W - 3, H - 3]);
      riverPx.forEach((l) => corners.line(l, riverW / 2 + 1));
      wallPx.forEach((l) => corners.line(l, 1.5));
      placer.boxes.forEach((b) => corners.box(b));
      // The screening note goes in the clearest corner (it covers what lies under it).
      const noteLines = [["strong", "Screening estimate,"], ["strong", "not an impact zone"]];
      const nw = Math.max(...noteLines.map(([st, t]) => textWidth(t, st))) + 16;
      let noteBox = null, noteHits = Infinity;
      for (const c of ["lt", "rt", "lb", "rb"]) {
        const x = c[0] === "l" ? 8 : W - 8 - nw, y = c[1] === "t" ? 8 : H - 8 - 42;
        const b = [x, y, x + nw, y + 42], n = corners.hits(b, 2);
        if (n < noteHits) { noteHits = n; noteBox = b; }
        if (n === 0) break;
      }
      placer.box(noteBox);
      const scaleMi = [0.25, 0.5, 1, 2, 5].find((v) => v * k >= W * 0.14) || 5;
      const scaleW = scaleMi * k;
      const scaleText = `${fmt(scaleMi, scaleMi < 1 ? 2 : 0)} mi`;
      // Each ring's visible runs are lines the other labels keep clear of.
      const runsOf = (rp) => {
        const runs = [];
        let cur = null;
        for (const pc of rp.pieces) {
          if (pc.hidden || pc.gap) { cur = null; continue; }
          if (!cur) { cur = [pc.p]; runs.push(cur); }
          cur.push(pc.q);
        }
        return runs;
      };
      // Ring values, each on its own ring, where clear; the ring is broken there.
      const ringLabels = [];
      for (const rp of ringPieces) {
        const text = `${fmt(rp.r.feet, rp.r.feet % 1 ? 1 : 0)} ft`;
        const cands = rp.pieces.filter((pc) => !pc.hidden).map((pc) => {
          const ang = (Math.atan2(pc.mid[1] - sy, pc.mid[0] - sx) * 180 / Math.PI + 360) % 360;
          const cost = Math.min(Math.abs(ang - 200), 360 - Math.abs(ang - 200));
          return { pc, cost };
        }).sort((a, b) => a.cost - b.cost);
        // Leave this ring out of the check (its own pieces would block it).
        const own = new Set(rp.pieces);
        for (const { pc } of cands) {
          const x = pc.mid[0], y = pc.mid[1] + 4.5;
          const bx = textBox(text, "strong", "middle", x, y);
          let hits = 0;
          for (const other of ringPieces) {
            if (other === rp) continue;
            for (const o of other.pieces) if (!o.hidden && segmentHitsBox(o.p, o.q, [bx[0] - 2, bx[1] - 2, bx[2] + 2, bx[3] + 2])) { hits++; break; }
          }
          if (hits) continue;
          // Only boxes and the river and wall count here, not the ring's own line.
          const tmp = makePlacer([3, 3, W - 3, H - 3]);
          riverPx.forEach((l) => tmp.line(l, riverW / 2 + 1));
          wallPx.forEach((l) => tmp.line(l, 1.5));
          placer.boxes.forEach((b) => tmp.box(b));
          if (tmp.hits(bx, 2)) continue;
          const grown = [bx[0] - 2, bx[1] - 2, bx[2] + 2, bx[3] + 2];
          for (const o of own) if (o.mid[0] > grown[0] && o.mid[0] < grown[2] && o.mid[1] > grown[1] && o.mid[1] < grown[3]) o.gap = true;
          placer.box(grown);
          ringLabels.push({ x, y, text });
          break;
        }
      }
      // Now every ring's visible runs (with their label breaks) are drawn lines.
      for (const rp of ringPieces) for (const run of runsOf(rp)) placer.line(run, 0.8);
      // Labels for the site, the nearest record of each type, the river and the wall.
      const out = [];
      const ground = C.land;
      /* Put a label in the nearest clear spot around a point, with a thin leader when it sits away. */
      const putNear = (text, style, x, y, rad, maxd) => {
        for (let d = rad + 4; d <= maxd; d += d < 50 ? 4 : 8) {
          const n = Math.max(12, Math.round(d / 3));
          for (let q = 0; q < n; q++) {
            const th = (q / n) * 2 * Math.PI, ux = Math.cos(th), uy = Math.sin(th);
            const anchor = ux > 0.35 ? "start" : ux < -0.35 ? "end" : "middle";
            const cx = x + ux * d, cy = y + uy * d + 4;
            const bx = textBox(text, style, anchor, cx, cy);
            if (placer.hits(bx, 3)) continue;
            let lead = null;
            if (d > rad + 9) {
              const ex = clamp(x, bx[0] - 4, bx[2] + 4), ey = clamp(y, bx[1] - 4, bx[3] + 4);
              const L = Math.hypot(ex - x, ey - y);
              if (L < 4) continue;
              lead = [[x + (ex - x) / L * (rad + 1), y + (ey - y) / L * (rad + 1)], [ex, ey]];
              if (!placer.leaderClear(lead[0], lead[1])) continue;
            }
            placer.box([bx[0] - 2, bx[1] - 2, bx[2] + 2, bx[3] + 2]);
            if (lead) { placer.line(lead, 0.5); out.push(`<line x1="${lead[0][0].toFixed(1)}" y1="${lead[0][1].toFixed(1)}" x2="${lead[1][0].toFixed(1)}" y2="${lead[1][1].toFixed(1)}" stroke="${C.ink}" stroke-width="0.8"/>`); }
            out.push(label(cx, cy, text, style, anchor, ground));
            return true;
          }
        }
        return false;
      };
      putNear("Site", "strong", sx, sy, 9, 70);
      const nearestOf = {};
      for (const m of wellMarks) if (!nearestOf[m.type] || (m.w.distance_mi ?? Infinity) < (nearestOf[m.type].w.distance_mi ?? Infinity)) nearestOf[m.type] = m;
      for (const [type, m] of Object.entries(nearestOf)) {
        const dist = isNum(m.w.distance_mi) ? `${fmtMi(m.w.distance_mi)} mi` : "";
        const names = narrow ? [dist] : [`Nearest ${(WELL_NAMES[type] || "well").toLowerCase()}, ${dist}`, dist];
        names.filter(Boolean).some((t) => putNear(t, "label", m.p[0], m.p[1], 7, 60));
      }
      // The river's name: beside the river, along its course, where clear.
      if (riverPx.length) {
        const line = riverPx.slice().sort((a, b) => b.length - a.length)[0];
        const cands = [];
        for (let i = 1; i < line.length; i++) {
          const a = line[i - 1], b = line[i];
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          const nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
          for (let d = 0; d < len; d += 15) for (const off of [10, 18, 28, 42]) for (const sgn of [1, -1]) {
            const o = riverW / 2 + off;
            cands.push({ x: a[0] + (b[0] - a[0]) * d / len + nx * o * sgn, y: a[1] + (b[1] - a[1]) * d / len + ny * o * sgn + 4, off });
          }
        }
        cands.sort((p, q) => (Math.abs(p.x - W * 0.25) + p.off * 3) - (Math.abs(q.x - W * 0.25) + q.off * 3));
        for (const { x, y } of cands) {
          const bx = textBox(riverName, "water", "middle", x, y);
          if (placer.hits(bx, 3) === 0) { placer.box(bx); out.push(label(x, y, riverName, "water", "middle", ground)); break; }
        }
      }
      if (wallPx.length) {
        const line = wallPx.slice().sort((a, b) => b.length - a.length)[0];
        for (let i = Math.floor(line.length / 2), n = 0; n < line.length; n++, i = (i + 1) % line.length) {
          const [x, y] = line[i];
          const away = Math.atan2(y - sy, x - sx);
          const cx = x + Math.cos(away) * 14, cy = y + Math.sin(away) * 14 + 4;
          const bx = textBox("Valley wall", "note", "middle", cx, cy);
          if (placer.hits(bx, 3) === 0) { placer.box(bx); out.push(label(cx, cy, "Valley wall", "note", "middle", ground)); break; }
        }
      }

      const clip = `${id}-clip`;
      let s = `<defs><clipPath id="${clip}"><rect x="1" y="1" width="${W - 2}" height="${H - 2}"/></clipPath></defs>`;
      s += `<g clip-path="url(#${clip})"><rect x="0" y="0" width="${W}" height="${H}" fill="${C.land}"/>`;
      // Rings (dashed navy), drawn piece by piece with breaks at the cuts and labels.
      ringPieces.forEach((rp, i) => {
        const d = runsOf(rp).map(pathOf).join("");
        if (d) s += `<path d="${d}" fill="none" stroke="${C.navy}" stroke-width="${i === 0 ? 1.7 : 1.4}" stroke-dasharray="6 3.5"/>`;
      });
      // River: a band of water with blue edges.
      for (const l of riverPx) {
        s += `<path d="${pathOf(l)}" fill="none" stroke="${C.water}" stroke-width="${(riverW + 2).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>`;
        s += `<path d="${pathOf(l)}" fill="none" stroke="${C.waterFill}" stroke-width="${riverW.toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>`;
      }
      // Valley wall: the edge of the mapped river valley, a solid gray line.
      for (const l of wallPx) s += `<path d="${pathOf(l)}" fill="none" stroke="${C.field}" stroke-width="1.75" stroke-linejoin="round"/>`;
      // Wells by type, then the site.
      for (const m of wellMarks) s += symbol(m.type, m.p[0], m.p[1], 11, C);
      s += symbol("site", sx, sy, 16, C);
      // Labels.
      for (const r of ringLabels) s += label(r.x, r.y, r.text, "strong", "middle", ground);
      s += out.join("");
      // Screening note plate.
      s += `<rect x="${noteBox[0]}" y="${noteBox[1]}" width="${noteBox[2] - noteBox[0]}" height="${noteBox[3] - noteBox[1]}" fill="#fff" stroke="${C.navy}" stroke-width="1" rx="2"/>`;
      s += `<text class="hg-strong hg-lbl" x="${noteBox[0] + 8}" y="${noteBox[1] + 17}">${esc(noteLines[0][1])}</text><text class="hg-strong hg-lbl" x="${noteBox[0] + 8}" y="${noteBox[1] + 33}">${esc(noteLines[1][1])}</text>`;
      s += `</g><rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" fill="none" stroke="${C.navy}"/>`;
      // Under the map: the scale bar at left, "North is up" with an arrow at right.
      const by = H + 24;
      s += `<path d="M2 ${by - 5}V${by}H${(2 + scaleW).toFixed(1)}V${by - 5}" fill="none" stroke="${C.navy}" stroke-width="1.5"/>`;
      s += label(2 + scaleW + 6, by, scaleText, "tick", "start", "#fff");
      s += label(W - 16, by, "North is up", "tick", "end", "#fff");
      s += `<path d="M${W - 7} ${by - 14}L${W - 2} ${by}L${W - 7} ${by - 3}L${W - 12} ${by}Z" fill="${C.navy}"/>`;
      return { svg: s, height: H + STRIP };
    }

    // Key, in the same marks as the map.
    const C0 = palette();
    const types = [...new Set(wells.filter(inFrame).map(wellType))];
    const keyItems = [
      [keySwatch(`<line x1="1" y1="8" x2="21" y2="8" stroke="${C0.navy}" stroke-width="1.5" stroke-dasharray="6 3.5"/>`), `Equal estimated drop: ${rings.map((r) => `${fmt(r.feet, r.feet % 1 ? 1 : 0)}`).join(", ")} ft, high end of the range; screening estimate, not an impact zone`],
      [keySwatch(symbol("site", 11, 8, 14, C0)), "Well at the site (the scenario)"],
      [keySwatch(`<line x1="1" y1="8" x2="21" y2="8" stroke="${C0.water}" stroke-width="7"/><line x1="1" y1="8" x2="21" y2="8" stroke="${C0.waterFill}" stroke-width="5"/>`), riverName],
      [keySwatch(`<path d="M1 8H21" stroke="${C0.field}" stroke-width="1.75"/>`), "Valley wall (edge of the mapped river valley)"],
      ...types.map((t) => [keySwatch(symbol(t, 11, 8, 13, C0)), `${WELL_NAMES[t] || "Other"} well record`]),
    ];
    const key = keyList(keyItems, "Key to the drawdown map");
    key.append(el("li", { class: "hg-key__plain", text: "Public supply wells are not drawn; they are counted by county only." }));
    const ringTable = table("Rings of equal estimated drop, high end of the range", ["Ring", "Farthest point from the site within the map (mi)"],
      rings.map((r, i) => ({ cells: [`${fmt(r.feet, r.feet % 1 ? 1 : 0)} ft`, fmtMi(reach[i])] })), { numeric: [1], fit: true });
    const wellTable = table("Well records on the map", ["Well record", "Type", "Distance from the site (mi)", "On the map"],
      wells.map((w) => ({ cells: [w.label || "Well record", WELL_NAMES[wellType(w)] || "Other", fmtMi(w.distance_mi), inFrame(w) ? "Yes" : "Beyond the map's edge"] })), { numeric: [2], className: "hg-table--onmap" });
    const oneFt = rings.findIndex((r) => r.feet === 1);
    const summary = `Map of the site, north up, with dashed rings of equal estimated long-term drop of ${rings.map((r) => fmt(r.feet, r.feet % 1 ? 1 : 0)).join(", ")} feet at the high end of the assumed range, ` +
      `cut at the river and stopped at the valley wall.${oneFt >= 0 ? ` Within the map, the 1-foot ring reaches about ${fmtMi(reach[oneFt])} miles from the site.` : ""} ` +
      `${wellsDrawnText(wells.filter(inFrame).length)} ${block.label || "Screening estimate with assumed aquifer values; not a finding."}`;
    // On paper the map is drawn 420 pixels (4.4 inches) wide, so it is under
    // 3.8 inches tall with its key beside it (report-graphics.css).
    return figure({ kind: "plan", printWidth: 420, title, what: `Rings of equal estimated drop around the site, ${fmt(fw, 1)} by ${fmt(fh, 1)} miles`, asOf: block.as_of, source: block.source,
      screening: block.label || "Screening estimate with assumed aquifer values; not a finding", summary, note: block.note, key, tables: [ringTable, wellTable], draw });
  }

  // ---- 11. Drawdown screening: cross-section (concept C) ---------------------------------------

  /*
    drawdownSection(block): a slice through the ground from the river to the
    nearest well record. Depths are drawn to scale; distances are not. The
    river feeds the sand and gravel (the aquifer); the well at the site draws
    a shallow cone in the water level; the nearest well's water column is
    drawn with the estimated drop marked at its top.
  */
  function drawdownSection(block) {
    const title = "Drawdown screening: cross-section";
    const off = drawdownOff(title, block, "section");
    if (off) return off;
    const sec = block.section;
    if (!sec || !isNum(sec.high_ft) || !isNum(sec.water_level_ft) || !isNum(sec.depth_ft)) return notAvailable(title, block.note || "The nearest well's depth or water level is not available.", "section");
    const WTL = sec.water_level_ft, DEPTH = sec.depth_ft;
    const COL = isNum(sec.water_column_ft) ? sec.water_column_ft : DEPTH - WTL;
    const THICK = isNum(sec.aquifer_thickness_ft) ? sec.aquifer_thickness_ft : null;
    // rn: feet from the site well to the nearest well record (half a mile when not known).
    const rn = (isNum(sec.distance_mi) ? sec.distance_mi : 0.5) * 5280;
    // a: feet from the site well to the river (null when not known).
    const a = isNum(sec.river_distance_mi) ? sec.river_distance_mi * 5280 : null;
    const rateText = block.assumptions && isNum(block.assumptions.rate_gpd) ? `${fmt(block.assumptions.rate_gpd)} gal/day` : null;
    // The cone's shape: the river-fed (image well) form, scaled so it passes
    // through the high end of the drop at the nearest well; capped at three
    // times that drop at the site, since only the nearest well's drop is computed.
    const shape = (r) => (a ? Math.log((r + 2 * a) / r) : Math.log((4 * rn) / Math.min(r, 4 * rn)));
    const scaleK = sec.high_ft / shape(rn);
    // Above the nearest well's drop the cone is eased toward three times that
    // drop, so it stays shallow and smooth near the site well.
    const ease = (v) => {
      const cap = sec.high_ft * 3;
      return v <= sec.high_ft ? v : sec.high_ft + (cap - sec.high_ft) * (1 - Math.exp(-(v - sec.high_ft) / (cap - sec.high_ft)));
    };
    // The cone's depth below the water level at r feet from the site well.
    const coneAt = (r) => ease(Math.max(0, scaleK * shape(Math.max(r, 60))));

    /* Draw the cross-section at a given width (W pixels). */
    function draw(W, id) {
      const C = palette();
      const narrow = W < NARROW;
      const zMax = Math.max(THICK ? THICK + 18 : DEPTH * 1.3, DEPTH + 14, WTL + sec.high_ft * 3 + 10);
      const mt = 72, mb = 8;
      const H = printing ? 270 : narrow ? 300 : 320;     // the drawing's height (shorter on paper)
      const k = (H - mt - mb) / zMax;
      // How far down the drawing a depth (feet below the ground) sits.
      const Y = (ft) => mt + ft * k;
      // Where things sit across the drawing (pixels from the left edge; the
      // distances between them are not to scale):
      //   xr0, xr1  the river channel's left and right banks
      //   xw        the well at the site
      //   xn        the nearest well record
      const xr0 = 4, xr1 = Math.round(W * (narrow ? 0.17 : 0.14)), xw = Math.round(W * (narrow ? 0.36 : 0.34)), xn = Math.round(W * (narrow ? 0.6 : 0.66));
      // xr(x): how many feet a point x pixels across is from the site well, on
      // the river side (left of xw) or the far side (right of xw).
      const xr = (x) => (x <= xw ? (xw - x) / (xw - xr1) * (a || rn * 0.4) : (x - xw) / (xn - xw) * rn);
      // s0(x): the drop in the water level, in feet, x pixels across: none
      // under the river, fading toward the river, the cone on the far side.
      const s0 = (x) => {
        if (x <= xr1) return 0;
        if (x < xw) {
          // River side: the drop fades to nothing at the river.
          const d = Math.max(60, xr(x)), aa = a || rn * 0.4;
          return d >= aa ? 0 : ease(scaleK * Math.log((2 * aa - d) / d));
        }
        return coneAt(xr(x));
      };
      const ids = { sand: `${id}-sand`, rock: `${id}-rock`, hatch: `${id}-hx`, arrow: `${id}-arw`, chan: `${id}-chan` };
      const chan = `M${xr0} ${Y(0).toFixed(1)}C${xr0 + 14} ${Y(WTL + 26).toFixed(1)} ${xr1 - 14} ${Y(WTL + 26).toFixed(1)} ${xr1} ${Y(0).toFixed(1)}Z`;
      let s = `<defs>` +
        `<pattern id="${ids.sand}" width="9" height="9" patternUnits="userSpaceOnUse"><rect width="9" height="9" fill="#fff"/><circle cx="2" cy="2" r="1.05" fill="${C.field}" fill-opacity="0.5"/><circle cx="6.5" cy="6.5" r="0.85" fill="${C.field}" fill-opacity="0.4"/></pattern>` +
        `<pattern id="${ids.rock}" width="16" height="10" patternUnits="userSpaceOnUse"><rect width="16" height="10" fill="${C.landOut}"/><path d="M0 9.5H16M8 0V9.5" stroke="${C.field}" stroke-opacity="0.5" stroke-width="0.8"/></pattern>` +
        `<pattern id="${ids.hatch}" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="4" height="4" fill="#fff"/><line x1="0" y1="0" x2="0" y2="4" stroke="${C.navy}" stroke-width="1.6"/></pattern>` +
        `<marker id="${ids.arrow}" viewBox="0 0 8 9" refX="7" refY="4.5" markerWidth="8" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto"><path d="${arrowHead(0, 4.5)}" fill="${C.waterDeep}"/></marker>` +
        `<clipPath id="${ids.chan}"><path d="${chan}"/></clipPath></defs>`;
      const placer = makePlacer([2, 2, W - 2, H - 2]);
      // Ground: dry soil above the water level, sand and gravel below, bedrock under it.
      const bottomAq = THICK ? Y(THICK) : H;
      s += `<rect x="0" y="${Y(0).toFixed(1)}" width="${W}" height="${(Y(WTL) - Y(0)).toFixed(1)}" fill="${C.land}"/>`;
      s += `<rect x="0" y="${Y(WTL).toFixed(1)}" width="${W}" height="${(bottomAq - Y(WTL)).toFixed(1)}" fill="url(#${ids.sand})"/>`;
      if (THICK) {
        s += `<rect x="0" y="${bottomAq.toFixed(1)}" width="${W}" height="${(H - bottomAq).toFixed(1)}" fill="url(#${ids.rock})"/>`;
        s += `<line x1="0" y1="${bottomAq.toFixed(1)}" x2="${W}" y2="${bottomAq.toFixed(1)}" stroke="${C.field}" stroke-width="1"/>`;
      }
      // River channel with its water, and the land surface.
      s += `<path d="${chan}" fill="#fff"/>`;
      s += `<rect x="${xr0}" y="${Y(WTL).toFixed(1)}" width="${xr1 - xr0}" height="${(Y(WTL + 30) - Y(WTL)).toFixed(1)}" fill="${C.waterFill}" clip-path="url(#${ids.chan})"/>`;
      s += `<line x1="${xr0 + 8}" y1="${Y(WTL).toFixed(1)}" x2="${xr1 - 8}" y2="${Y(WTL).toFixed(1)}" stroke="${C.water}" stroke-width="1.3"/>`;
      s += `<path d="M0 ${Y(0).toFixed(1)}H${xr0}C${xr0 + 14} ${Y(WTL + 26).toFixed(1)} ${xr1 - 14} ${Y(WTL + 26).toFixed(1)} ${xr1} ${Y(0).toFixed(1)}H${W}" fill="none" stroke="${C.ink}" stroke-width="1.5"/>`;
      // Water level before pumping (dashed) and with pumping (the cone).
      s += `<line x1="${xr1}" y1="${Y(WTL).toFixed(1)}" x2="${W}" y2="${Y(WTL).toFixed(1)}" stroke="${C.water}" stroke-width="1.3" stroke-dasharray="5 3"/>`;
      const cone = [];
      for (let x = xr1; x <= W; x += 2) cone.push([x, Y(WTL + s0(x))]);
      s += `<path d="${pathOf(cone)}" fill="none" stroke="${C.waterDeep}" stroke-width="2"/>`;
      placer.line(cone, 1);
      placer.line([[xr1, Y(WTL)], [W, Y(WTL)]], 0.7);
      placer.line([[0, Y(0)], [W, Y(0)]], 0.8);
      if (THICK) placer.line([[0, bottomAq], [W, bottomAq]], 0.5);
      // River water moving through the sand and gravel to the well: three
      // arrows of the same length, one under another.
      const flowDepths = [0.45, 0.62, 0.79].map((f) => WTL + (Math.min(THICK || zMax, zMax) - WTL) * f);
      flowDepths.forEach((ft) => {
        const x1 = xr1 - 6, x2 = xw - 12;
        const d = `M${x1} ${Y(ft).toFixed(1)}Q${((x1 + x2) / 2).toFixed(1)} ${(Y(ft) - 7).toFixed(1)} ${x2} ${Y(ft - 3).toFixed(1)}`;
        s += `<path d="${d}" fill="none" stroke="${C.waterDeep}" stroke-width="1.5" marker-end="url(#${ids.arrow})"/>`;
        placer.line([[x1, Y(ft)], [(x1 + x2) / 2, Y(ft) - 5], [x2, Y(ft - 3)]], 1);
      });
      // The well at the site: casing, screen (hatched) and the site ring above.
      const siteBottom = Math.min(zMax - 6, THICK ? THICK - 8 : DEPTH * 1.1);
      const gy = Y(0);
      s += `<rect x="${xw - 4}" y="${(gy - 8).toFixed(1)}" width="8" height="${(Y(siteBottom) - gy + 8).toFixed(1)}" fill="#fff" stroke="${C.navy}" stroke-width="1.5"/>`;
      s += `<rect x="${xw - 4}" y="${Y(siteBottom - (siteBottom - WTL) * 0.4).toFixed(1)}" width="8" height="${((siteBottom - WTL) * 0.4 * k).toFixed(1)}" fill="url(#${ids.hatch})" stroke="${C.navy}" stroke-width="1.5"/>`;
      s += symbol("site", xw, gy - 18, 15, C);
      placer.box([xw - 6, gy - 27, xw + 6, Y(siteBottom)]);
      // The nearest well: casing, water above its bottom, the drop range at the top of the water.
      const lo = isNum(sec.low_ft) ? sec.low_ft : 0;
      s += `<rect x="${xn - 7}" y="${(gy - 4).toFixed(1)}" width="14" height="${(Y(DEPTH) - gy + 4).toFixed(1)}" fill="#fff" stroke="${C.navy}" stroke-width="1.6"/>`;
      s += `<rect x="${xn - 5.5}" y="${Y(WTL).toFixed(1)}" width="11" height="${(Y(DEPTH) - Y(WTL)).toFixed(1)}" fill="${C.waterFill}"/>`;
      s += `<rect class="hg-mark" x="${xn - 5.5}" y="${Y(WTL + lo).toFixed(1)}" width="11" height="${Math.max(1.5, Y(WTL + sec.high_ft) - Y(WTL + lo)).toFixed(1)}" fill="url(#${ids.hatch})" stroke="${C.navy}" stroke-width="0.8"/>`;
      s += `<line x1="${xn - 10}" y1="${Y(WTL).toFixed(1)}" x2="${xn + 10}" y2="${Y(WTL).toFixed(1)}" stroke="${C.navy}" stroke-width="2"/>`;
      placer.box([xn - 10, gy - 4, xn + 10, Y(DEPTH)]);
      // A bracket for the water above the bottom.
      const bx = xn + 13;
      s += `<path d="M${bx - 3} ${Y(WTL).toFixed(1)}H${bx}V${Y(DEPTH).toFixed(1)}H${bx - 3}" fill="none" stroke="${C.ink}" stroke-width="1"/>`;
      placer.line([[bx, Y(WTL)], [bx, Y(DEPTH)]], 1);
      // Distances, not to scale: dimension lines in the dry soil, each stopping short of its words.
      const dimY = Y(WTL * 0.5) + 4;
      const dim = (x1, x2, text) => {
        const tb = textBox(text, "note", "middle", (x1 + x2) / 2, dimY + 4);
        if (tb[2] - tb[0] + 14 > x2 - x1) return "";
        placer.box(tb);
        return `<path d="M${x1} ${dimY - 4}V${dimY + 4}M${x1} ${dimY}H${(tb[0] - 5).toFixed(1)}M${(tb[2] + 5).toFixed(1)} ${dimY}H${x2}M${x2} ${dimY - 4}V${dimY + 4}" fill="none" stroke="${C.inkSoft}" stroke-width="1"/>` +
          label((x1 + x2) / 2, dimY + 4, text, "note", "middle", C.land);
      };
      if (a) s += dim(xr1 + 3, xw - 8, a < 2640 ? `${fmt(Math.round(a / 10) * 10)} ft` : `${fmtMi(a / 5280)} mi`);
      s += dim(xw + 8, xn - 10, `${fmtMi(sec.distance_mi)} mi`);
      // Labels above the ground: the note on its own line, then the three names.
      const top1 = 14, top2 = 36;
      const depthNote = narrow ? "Distances not to scale" : "Depths to scale; distances not to scale";
      s += label(W - 4, top1, depthNote, "note", "end", "#fff"); placer.box(textBox(depthNote, "note", "end", W - 4, top1));
      const names = [
        [xr0, "start", block.river_name || "River", "water"],
        [xw, "middle", narrow ? "Site well" : `Well at the site${rateText ? `, ${rateText}` : ""}`, "strong"],
        [xn, "middle", narrow ? "Nearest well" : sec.nearest_label || "Nearest well record", "strong"],
      ];
      for (const [x, anchor, text, style] of names) {
        let y = top2, b = textBox(text, style, anchor, x, y);
        // Keep each name inside the picture, nudging along the line if needed.
        let dx = 0;
        if (b[0] < 2) dx = 2 - b[0];
        if (b[2] > W - 2) dx = W - 2 - b[2];
        b = textBox(text, style, anchor, x + dx, y);
        if (placer.hits(b, 2)) { y = top1; b = textBox(text, style, anchor, x + dx, y); }
        placer.box(b);
        s += label(x + dx, y, text, style, anchor, "#fff");
      }
      // Labels in the ground, each where clear (first of its candidate spots).
      const put = (lines, cands, ground) => {
        for (const [x, y, anchor] of cands) {
          const b = blockBox(lines, anchor, x, y);
          if (placer.hits(b, 2) === 0) { placer.box(b); s += labelBlock(lines, anchor, x, y, ground); return true; }
        }
        return false;
      };
      const dropLines = narrow
        ? [["strong", `Drop ${fmtFt(lo)} to ${fmtFt(sec.high_ft)} ft`], ["note", `of about ${fmt(COL)} ft`], ["note", "of water"]]
        : [["strong", `Estimated drop ${fmtFt(lo)} to ${fmtFt(sec.high_ft)} ft`], ["note", `of about ${fmt(COL)} ft of water above its bottom`]];
      const dy = Y(WTL) + 20;
      put(dropLines, [[bx + 8, dy, "start"], [bx + 8, Y(WTL + sec.high_ft) + 16, "start"], [xn - 14, dy + 14, "end"], [xn - 14, Y((WTL + DEPTH) / 2), "end"], [bx + 8, Y((WTL + DEPTH) / 2), "start"], [xn, Y(DEPTH) + 18, "middle"]], "#fff");
      put([["note", narrow ? "Water level" : "Water level before pumping"]], [[W - 6, Y(WTL) - 8, "end"], [xn + 20, Y(WTL) - 8, "start"], [xw + 14, Y(WTL) - 8, "start"]], C.land);
      put([["note", narrow ? "Shallow cone" : "Shallow cone in the water level"]], [[xw + 16, Y(WTL + s0(xw + 16)) + 18, "start"], [xw + 14, Y(WTL + coneAt(rn * 0.2)) + 30, "start"]], "#fff");
      if (THICK) put([["note", narrow ? "Sand and gravel (aquifer)" : `Sand and gravel (the aquifer), about ${fmt(THICK)} ft`]], [[xw + 14, bottomAq - 6, "start"], [xn + 20, bottomAq - 6, "start"], [W - 6, bottomAq - 6, "end"], [xr1 + 4, bottomAq - 6, "start"]], "#fff");
      if (THICK && H - bottomAq > 16) put([["note", "Bedrock"]], [[W - 6, H - 6, "end"], [xr0 + 4, H - 6, "start"]], C.landOut);
      put([["note", "River water moves"], ["note", "into the aquifer"]], [[xr0 + 4, Y(WTL) + 36, "start"], [xr0 + 4, (Y(WTL) + bottomAq) / 2, "start"]], "#fff");
      return { svg: s, height: H };
    }

    const C0 = palette();
    const kid = nextId("hgk");
    const key = keyList([
      [keySwatch(`<line x1="1" y1="8" x2="21" y2="8" stroke="${C0.water}" stroke-width="1.3" stroke-dasharray="5 3"/>`), "Water level before pumping"],
      [keySwatch(`<path d="M1 5C8 5 9 12 11 12S14 5 21 5" fill="none" stroke="${C0.waterDeep}" stroke-width="2"/>`), "Water level with pumping (the cone; its shape is drawn for the high end of the range)"],
      [keySwatch(`<defs><pattern id="${kid}" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="4" height="4" fill="#fff"/><line x1="0" y1="0" x2="0" y2="4" stroke="${C0.navy}" stroke-width="1.6"/></pattern></defs><rect x="6" y="2" width="10" height="12" fill="url(#${kid})" stroke="${C0.navy}"/>`), "Estimated drop at the nearest well, low to high end of the range"],
      [keySwatch(`<rect x="6" y="1" width="10" height="14" fill="${C0.waterFill}" stroke="${C0.navy}"/>`), "Water standing in the nearest well, above its bottom (drilling record)"],
    ], "Key to the cross-section");
    const rows = [
      ["Nearest well record", sec.nearest_label || NOT_AVAILABLE_TEXT],
      ["Distance from the site (mi)", fmtMi(sec.distance_mi)],
      ["Estimated drop, low end of the range (ft)", fmtFt(sec.low_ft)],
      ["Estimated drop, high end of the range (ft)", fmtFt(sec.high_ft)],
      ["Water above the well's bottom (ft)", fmt(COL)],
      ["Well depth (ft)", fmt(DEPTH)],
      ["Depth to water (ft)", fmt(WTL)],
      ["Distance from the site well to the river (ft)", a ? fmt(Math.round(a)) : NOT_AVAILABLE_TEXT],
      ["Aquifer thickness (ft)", THICK ? fmt(THICK) : NOT_AVAILABLE_TEXT],
    ].map((r) => ({ cells: r }));
    const t = table("Cross-section values (depths to scale in the drawing; distances not)", ["Item", "Value"], rows, { numeric: [1], fit: true });
    const summary = `Cross-section with depths to scale and distances not: the ${block.river_name || "river"} at left feeds the sand and gravel; the well at the site${rateText ? `, pumping ${rateText},` : ""} draws a shallow cone in the water level. ` +
      `The nearest well record, ${fmtMi(sec.distance_mi)} miles away, is ${fmt(DEPTH)} feet deep with water ${fmt(WTL)} feet below the ground, about ${fmt(COL)} feet of water above its bottom; ` +
      `its estimated drop is ${fmtFt(sec.low_ft)} to ${fmtFt(sec.high_ft)} feet. ${block.label || "Screening estimate with assumed aquifer values; not a finding."}`;
    return figure({ kind: "section", title, what: "How the river feeds the well, and the estimated drop at the nearest well record", asOf: block.as_of, source: block.source,
      screening: block.label || "Screening estimate with assumed aquifer values; not a finding", summary,
      note: "Depths to scale; distances not to scale. The cone's shape is drawn for the high end of the range; only the drop at the nearest well is a computed value.", key, tables: [t], draw });
  }

  // ---- 12. Drawdown screening: the table of every nearby well ------------------------------------

  /*
    drawdownTable(block): one row per nearby well record (all of them):
    distance, estimated drop over the assumed range, the water standing in
    the well above its bottom, the drop as a share of that water, and the
    well's depth and water level. Then the assumed aquifer values.
  */
  function drawdownTable(block) {
    const title = "Estimated drop at each nearby well";
    const off = drawdownOff(title, block, "table");
    if (off) return off;
    // Every well record except public supply wells, nearest first.
    const wells = (block.wells || []).filter((w) => wellType(w) !== "public").slice().sort((a, b) => (a.distance_mi ?? Infinity) - (b.distance_mi ?? Infinity));
    if (!wells.length) return notAvailable(title, block.note || "No well records near the site.", "table");
    // A percent as a whole number, or "under 1".
    const pct = (v) => (v < 0.5 ? "under 1" : String(Math.round(v)));
    /* The drop as a share of the water in the well, as a range of whole percents. */
    const share = (w) => {
      if (!isNum(w.water_column_ft) || w.water_column_ft <= 0 || !isNum(w.high_ft)) return NOT_AVAILABLE_TEXT;
      const a = pct((isNum(w.low_ft) ? w.low_ft : 0) / w.water_column_ft * 100), b = pct(w.high_ft / w.water_column_ft * 100);
      return a === b ? `${b}%` : a === "under 1" && b === "1" ? "1% or less" : `${a} to ${b}%`;
    };
    const box = el("div", { class: "hg-ddtable" });
    box.append(el("p", { class: "hg-screening", text: block.label || "Screening estimate with assumed aquifer values; not a finding" }));
    box.append(table(`${title} (long term, over the assumed range)${block.as_of ? `, ${day(block.as_of)}` : ""}`,
      ["Well record", "Distance (mi)", "Estimated drop (ft)", "Water above bottom (ft)", "Drop as share of that water", "Depth (ft)", "Depth to water (ft)"],
      wells.map((w) => ({ cells: [w.label || "Well record", fmtMi(w.distance_mi), isNum(w.high_ft) ? `${fmtFt(w.low_ft)} to ${fmtFt(w.high_ft)}` : NOT_AVAILABLE_TEXT,
        fmt(w.water_column_ft), share(w), fmt(w.depth_ft), fmt(w.water_level_ft)] })), { numeric: [1, 2, 3, 4, 5, 6] }));
    // The assumed values, in words.
    const as = block.assumptions || {};
    const range = (v, d = 0) => (Array.isArray(v) && v.length === 2 ? `${fmt(v[0], d)} to ${fmt(v[1], d)}` : NOT_AVAILABLE_TEXT);
    const dl = el("dl", { class: "hg-assumptions" });
    // Add one assumed value to the list.
    const add = (term, value) => { dl.append(el("dt", { text: term })); dl.append(el("dd", { text: value })); };
    add("Aquifer", as.aquifer || NOT_AVAILABLE_TEXT);
    add("Transmissivity (how easily water moves through it)", Array.isArray(as.transmissivity_gpd_ft) ? `${range(as.transmissivity_gpd_ft)} gallons per day per foot, assumed` : NOT_AVAILABLE_TEXT);
    add("Storativity (water released per foot of drop)", Array.isArray(as.storativity) ? `${range(as.storativity, 2)}, assumed` : NOT_AVAILABLE_TEXT);
    add("Pumping", isNum(as.rate_gpd) ? `${fmt(as.rate_gpd)} gallons per day${isNum(as.days) ? ` for ${fmt(as.days)} days` : ""}, from one well at the site` : NOT_AVAILABLE_TEXT);
    add("River supplies the aquifer", as.river_boundary === true ? "Yes, assumed" : as.river_boundary === false ? "No" : NOT_AVAILABLE_TEXT);
    add("Method", as.method || NOT_AVAILABLE_TEXT);
    box.append(el("h4", { class: "hg-assumptions__title", text: "Assumed values" }));
    box.append(dl);
    if (block.note) box.append(el("p", { class: "hg-note", text: block.note }));
    box.append(el("p", { class: "hg-note", text: `Source: ${block.source || NOT_AVAILABLE_TEXT}.` }));
    return box;
  }

  // ---- 13. The evidence board ------------------------------------------------------------------

  const STATUS_TEXT = {
    "public facts": "Public facts in this report",
    "not in public data": "Not in public data: applicant or staff",
    "staff determination": "Staff determination",
  };
  const STATUTE_URL = "https://revisor.mo.gov/main/OneSection.aspx?section=640.406";

  // The report's sections by id, for the "See:" link of each entry when the
  // page does not pass the titles (options.sections) itself.
  const SECTION_NAMES = {
    scenario: "Scenario and border", location: "Site location", surface: "Surface water", river: "River profile",
    flow: "Flow context", groundwater: "Groundwater", wells: "Wells by distance", drawdown: "Drawdown screening",
    drought: "Drought", declarations: "Drought declarations", uses: "Existing water uses", search: "Everything found",
  };

  /* True when an evidence item is the statute's lead-in to the items of
     subsection 4 (cite ".4", status "context"), not an item of its own. */
  function isLeadIn(c) {
    return Boolean(c) && String(c.status || "") === "context" && /^(§\s*640\.406)?\.4$/.test(String(c.cite || "").trim());
  }

  /* The lead-in, as one row of the board: the citation and the statute's
     words, quoted exactly as the engine gives them. intro: text, or
     { cite, heading, quote }. Returns null when there is no quote. */
  function leadInEntry(intro, level) {
    const o = typeof intro === "string" ? { quote: intro } : intro || {};
    if (!o.quote) return null;
    const cite = /^§/.test(o.cite || "") ? o.cite : `§ 640.406${o.cite || ".4"}`;
    const id = nextId("hge");
    const li = el("li", { class: "hg-entry hg-entry--lead" });
    const head = el(`h${level}`, { class: "hg-entry__title", id: `${id}-h` }, [el("span", { class: "hg-entry__cite", text: cite }), o.heading ? ` ${o.heading}` : ""]);
    li.append(el("div", { class: "hg-entry__side" }, [head]));
    li.append(el("div", { class: "hg-entry__main" }, [el("blockquote", { class: "hg-entry__quote", cite: STATUTE_URL }, [el("p", { text: o.quote })])]));
    return li;
  }

  /*
    evidenceBoard(cards, options): one entry per item of § 640.406: the
    statute's words quoted exactly, a plain heading, where the facts come
    from (its status), the facts this survey holds as plain sentences, and
    one "See:" link to the part of the report that holds most of them.
    Every entry looks the same: no ratings, no colors, no marks that could
    read as passing or failing.
    options:
      level     heading level of each entry (3 unless given)
      sections  { section id: title } of the page's report, for the "See:" links
      intro     the statute's lead-in to the items of subsection 4 (text or
                { cite, heading, quote }); an item with cite ".4" and status
                "context" in the cards serves too. It is set above the first
                ".4(...)" entry; nothing extra is drawn when there is none.
  */
  function evidenceBoard(cards, options = {}) {
    const title = "Facts by item of § 640.406";
    if (!Array.isArray(cards) || !cards.length) return notAvailable(title, "This survey has no evidence entries.", "board");
    const level = clamp(Number(options.level) || 3, 2, 6);
    const names = { ...SECTION_NAMES, ...(options.sections || {}) };
    const intro = options.intro || cards.find(isLeadIn) || null;
    const box = el("div", { class: "hg-board" });
    const list = el("ol", { class: "hg-board__list" });
    let introDone = false;
    for (const c of cards.filter((card) => !isLeadIn(card))) {
      // The lead-in goes just above the first item of subsection 4.
      if (intro && !introDone && /^(§\s*640\.406)?\.4\(/.test(String(c.cite || ""))) {
        const lead = leadInEntry(intro, level);
        if (lead) list.append(lead);
        introDone = true;
      }
      const id = nextId("hge");
      const li = el("li", { class: "hg-entry" });
      const cite = /^§/.test(c.cite || "") ? c.cite : `§ 640.406${c.cite || ""}`;
      const head = el(`h${level}`, { class: "hg-entry__title", id: `${id}-h` }, [el("span", { class: "hg-entry__cite", text: cite }), " ", c.heading || ""]);
      // The status in the board's own words, so every entry says it the same way.
      const status = STATUS_TEXT[c.status] || c.status_text || c.status || NOT_AVAILABLE_TEXT;
      const side = el("div", { class: "hg-entry__side" }, [head, el("p", { class: "hg-entry__status", text: status })]);
      const main = el("div", { class: "hg-entry__main" });
      if (c.quote) main.append(el("blockquote", { class: "hg-entry__quote", cite: STATUTE_URL }, [el("p", { text: c.quote })]));
      // The facts that have words, as plain sentences.
      const facts = (c.facts || []).filter((f) => f && f.text);
      if (facts.length) {
        const ul = el("ul", { class: "hg-entry__facts", "aria-label": `Facts for ${cite}` });
        for (const f of facts) ul.append(el("li", { text: f.text }));
        main.append(ul);
        // One link, to the section that holds most of this entry's facts.
        const counts = new Map();
        for (const f of facts) if (f.section_id) counts.set(f.section_id, (counts.get(f.section_id) || 0) + 1);
        const target = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
        if (target) {
          const name = names[target[0]] || "the section";
          main.append(el("p", { class: "hg-entry__see" }, ["See: ", el("a", { href: `#${target[0]}`, text: name })]));
        }
      } else {
        main.append(el("p", { class: "hg-entry__none", text: "No facts on this item in public data." }));
      }
      li.append(side, main);
      list.append(li);
    }
    box.append(list);
    const src = el("p", { class: "hg-note" }, ["Quotations: § 640.406 RSMo, ", el("a", { href: STATUTE_URL, text: "Missouri Revisor of Statutes" }), ". Each entry lists facts; none rates an item."]);
    box.append(src);
    return box;
  }

  // ---- 14. What the rest of the site can use ----------------------------------------------------

  window.HubGraphics = {
    borderRuler, riverProfile, flowContext, wellsByBand,
    drawdownPlan, drawdownSection, drawdownTable, evidenceBoard,
    redrawAll, layoutForPrint,
  };
})();
