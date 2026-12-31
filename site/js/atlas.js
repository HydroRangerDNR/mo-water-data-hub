/*
  The State water atlas's helpers, shared by every hub plate: window.HubAtlas.

  Every plate of the hub (Plates 1 to 7 and About) is set the same way: a
  plate head, then numbered figures with their captions, ruled keys, and
  an "Ask next" list; maps carry the atlas's linework (a neat line, degree
  ticks and figures, engraved crosses). These helpers draw those parts so
  every plate looks and reads alike. The styles are in css/atlas/plate.css
  (every class starts with "at-"), the values in css/atlas/tokens.css.
  The contract is ARCHITECTURE.md section 4; the look is DESIGN.md.

  Text given to these helpers is always set as text (never as HTML), so a
  name from a data file can never become markup. Where a helper also takes
  ready-made markup (a key's symbol), that markup must come from the
  plate's own code, never from data.

  HubAtlas.plateHead({ no, title, sentence, dataDate, meta, dateLabel, id })
      -> <header class="at-head">
      The plate head: the plate number block, the title, the editable
      sentence line, and the data date on the right.
        no         plate number (1 to 8), or null for About (no number block)
        title      what the plate shows, without its number or date
                   ("Statewide water conditions"). The heading reads
                   "Plate 1. Statewide water conditions, December 29, 2026".
        sentence   the sentence under the title: text, an element (such as
                   a blank from HubAtlas.blank), or an array of both
        dataDate   "YYYY-MM-DD" (from data/manifest.json or the plate's data
                   file); undefined while it loads (a gray bar holds its
                   place); null when it is not available (the words say so);
                   false for a plate without a data date (About)
        meta       text or an element (a gold action button, a short note)
                   shown on the right under the date line
        dateLabel  the words before the date on the right (default
                   "Data of"); false leaves the date line out
        id         optional: the title gets id "<id>-title", the sentence
                   "<id>-sentence"
      The title is the plate's first heading (an h2; the masthead holds the
      page's h1), so the shell moves focus to it when the plate opens.

  HubAtlas.setDate(head, dataDate)
      Write the data date into a head made by plateHead (when it arrives).

  HubAtlas.blank({ id, label, value, options, onChange }) -> <select class="at-blank">
      One underlined word or phrase of the editable sentence, which opens a
      choice: a real drop-down (keyboard and screen reader friendly), set
      as words. options: [{ value, label }]. label names it for screen
      readers ("Layer"). onChange(value) is called when it changes.

  HubAtlas.figure({ plate, title, caption, body, id }) -> <figure class="at-figure">
      A numbered figure: the body (an element or an array of elements),
      then "Figure N.M." and its caption under it. Figures are numbered in
      reading order on each plate: N is the plate, M counts its figures as
      a reader meets them (the main figure, then the rail beside it from
      the top, then what follows under the map; see readingOrder). The
      numbers are written (and kept right when figures are added later) by
      HubAtlas.renumber, which figure() calls itself once the figure is on
      the page.
        title    the caption's first sentence ("Lakes in Missouri at six readings.")
        caption  the rest of the caption: text, an element or an array

  HubAtlas.renumber(root)        Renumber every figure under root (default: the page).
  HubAtlas.caption(figure, caption)  Replace a figure's caption (its number stays).
  HubAtlas.figureLabel(figure)   "Figure 2.1", for a cross-reference in text.

  HubAtlas.ruledKey(items, { title, countLabel, total, note, bars, id }) -> <div class="at-keyblock">
      A ruled key that counts, never color alone: each row a symbol, its
      words (with a smaller range or detail under them) and how many
      records are in that class, in bold figures; a total row under a navy
      rule; a dated note under the table.
        items      [{ id, symbol, words, detail, count, share }]
                   symbol: an element, or SVG markup made by the plate's code
                   count: a number; null reads "not available"; undefined
                   draws a gray bar (still loading), so the key has its
                   final size from the start
        title      the key's title ("Key: percent full"), its table's caption
        countLabel the count column's header (default "Count")
        total      true: a "Total" row summing the counts; or { words, count }
        note       text under the key (the date and the source)
        bars       true: a bar beside each count, its length the row's share
                   (share, or count over the total); { scale: 2 } doubles it
        id         prefix for the count cells' ids ("<id>-<item id>"), so the
                   counts can also be filled later with HubUI.fillMapKey

  HubAtlas.askNext(items) -> <ul class="at-next">
      The "Ask next" list: each item { question, plate, href }. plate is
      the plate's number (or "About"); href defaults to that plate's own
      address from the plate index (Plate 8 is drawdown/index.html).

  HubAtlas.neatLine(svg, box) -> <g class="at-neat">
      A map's neat line: a 1.6 px navy line round box { x, y, width, height }
      and a hairline 3.5 px inside it. The box is remembered on the SVG, so
      graticule() can find the frame.

  HubAtlas.graticule(svg, projection, step, options) -> { ticks, crosses }
      The degrees on a map's frame: a tick at each meridian and parallel
      where it meets the neat line, its figure ("94°") in the band outside,
      and an engraved cross at each intersection inside the map.
        projection ([lon, lat]) -> [x, y] in the SVG's units (any map
                   projection: meridians need not be straight up and down)
        step       degrees between lines (default 1)
        options    { box (default: the neat line's), extent { west, east,
                   south, north } (default: around Missouri), figures,
                   ticks, crosses (each true by default) }
      The crosses come back in their own group, so a plate can move them
      under its symbols (as engraved plates draw them).

  HubAtlas.plateNo(viewId)       The plate number of a view, from the plate index.
  HubAtlas.dataDate(datasetId)   Promise of a dataset's data date from data/manifest.json.
  HubAtlas.longDate(iso)         "December 29, 2026" (or null).
  HubAtlas.draftTag()            The red "Draft" stamp, <span class="at-draft">.
  HubAtlas.el(tag, attrs, ...children), HubAtlas.svg(tag, attrs)   Small element makers.

  Owner: hub-plates. Loaded before js/shell.js and js/components.js.
*/
"use strict";

(function () {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const NA = "not available";
  // The area every graticule looks through unless told otherwise: Missouri
  // and the states around it, with room to spare.
  const AROUND_MISSOURI = { west: -100, east: -85, south: 34, north: 42.5 };

  // ---- Small element makers ------------------------------------------------------------

  /* Add content to an element: text (set as text), an element, or an array
     of either. null and undefined add nothing. */
  function append(parent, content) {
    if (content === null || content === undefined || content === false) return parent;
    if (Array.isArray(content)) { for (const part of content) append(parent, part); return parent; }
    if (content instanceof Node) { parent.appendChild(content); return parent; }
    parent.appendChild(document.createTextNode(String(content)));
    return parent;
  }

  /* An HTML element: el("p", { class: "at-note" }, "text", child). Attributes
     with null, undefined or false values are left off. */
  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attrs || {})) {
      if (value === null || value === undefined || value === false) continue;
      node.setAttribute(name, value === true ? "" : String(value));
    }
    return append(node, children);
  }

  /* An SVG element with its attributes. */
  function svg(tag, attrs = {}) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attrs || {})) {
      if (value !== null && value !== undefined && value !== false) node.setAttribute(name, String(value));
    }
    return node;
  }

  /* Markup written by a plate's own code (an SVG symbol) as nodes. Never
     used for text that comes from a data file. */
  function fromMarkup(markup) {
    const template = document.createElement("template");
    template.innerHTML = String(markup);
    return template.content;
  }

  /* A symbol given as an element or as markup made by the plate's code. */
  function symbolNode(symbol) {
    if (symbol === null || symbol === undefined || symbol === "") return null;
    return symbol instanceof Node ? symbol : fromMarkup(symbol);
  }

  // ---- Dates ---------------------------------------------------------------------------

  /* "December 29, 2026" for "2026-12-29", read as a calendar date so the
     day never shifts with the visitor's time zone; null when it is not a date. */
  function longDate(iso) {
    if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return null;
    const when = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
    if (Number.isNaN(when.getTime())) return null;
    return when.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  }

  /* A <time> for a date, or the words "not available", or a gray bar while
     it loads (undefined). The bar is as wide as a long date, so the line
     keeps its length when the date arrives. */
  function dateNode(iso) {
    if (iso === undefined) return el("span", { class: "at-skeleton", style: "width:9.5em" });
    const text = longDate(iso);
    if (!text) return el("span", { class: "at-na" }, NA);
    return el("time", { datetime: iso.slice(0, 10) }, text);
  }

  /* A dataset's data date from data/manifest.json ("YYYY-MM-DD"), or null.
     Accepts the dataset's id ("lakes") or its file name ("lakes.geojson"). */
  function dataDate(dataset) {
    const hub = window.Hub;
    if (!hub || typeof hub.file !== "function") return Promise.resolve(null);
    return hub.file("manifest.json").then((manifest) => {
      const list = (manifest && manifest.datasets) || [];
      const found = list.find((d) => d.id === dataset || d.file === dataset);
      return (found && found.data_date) || null;
    }).catch(() => null);
  }

  // ---- The plate index -------------------------------------------------------------------

  /* The plate index's links (index.html), the one list of plates. */
  function indexLinks() {
    return [...document.querySelectorAll('nav[aria-label="Hub sections"] a[data-plate], nav[aria-label="Hub sections"] a[href="#/about"]')];
  }

  /* The plate number of a view ("lakes" -> 2), or null. */
  function plateNo(viewId) {
    const link = document.querySelector(`nav[aria-label="Hub sections"] a[href="#/${CSS.escape(String(viewId))}"]`);
    return link && link.dataset.plate ? Number(link.dataset.plate) : null;
  }

  /* A plate's address and name from the index ("4" -> { href: "#/streamflow", name: "Streamflow" }). */
  function plateLink(plate) {
    const wanted = String(plate).toLowerCase();
    const link = indexLinks().find((a) => (a.dataset.plate || "about") === wanted);
    if (!link) return null;
    const name = link.querySelector(".at-index__name");
    return { href: link.getAttribute("href"), name: (name ? name.textContent : link.textContent).trim() };
  }

  // ---- The plate head ----------------------------------------------------------------------

  function plateHead({ no = null, title = "", sentence = null, dataDate: date, meta = null, dateLabel = "Data of", id = null } = {}) {
    const head = el("header", { class: no ? "at-head" : "at-head at-head--plain" });
    head.dataset.atNo = no ? String(no) : "";
    head.dataset.atTitle = String(title);
    head.dataset.atDateLabel = dateLabel === false ? "" : String(dateLabel);
    // The number block repeats the heading's "Plate N", so screen readers skip it.
    if (no) head.appendChild(el("p", { class: "at-pno", "aria-hidden": "true" }, el("span", {}, "Plate"), el("b", {}, String(no))));
    const words = el("div", { class: "at-head__words" },
      el("h2", { class: "at-head__title", id: id ? `${id}-title` : null, tabindex: "-1" }));
    if (sentence !== null && sentence !== undefined && sentence !== "") {
      words.appendChild(el("p", { class: "at-sentence", id: id ? `${id}-sentence` : null }, sentence));
    }
    head.appendChild(words);
    const side = el("div", { class: "at-head__meta" });
    if (dateLabel !== false && date !== false) side.appendChild(el("p", { class: "at-head__date" }));
    append(side, meta);
    if (side.childNodes.length) head.appendChild(side);
    setDate(head, date);
    return head;
  }

  /* Write the data date into a plate head: the title ("Plate 2. Lakes in
     and near Missouri, December 30, 2026") and the date line on the right. */
  function setDate(head, date) {
    if (!head) return;
    const title = head.querySelector(".at-head__title");
    const no = head.dataset.atNo;
    if (title) {
      title.replaceChildren(`${no ? `Plate ${no}. ` : ""}${head.dataset.atTitle || ""}`);
      if (date !== false) title.append(", ", dateNode(date));
    }
    const line = head.querySelector(".at-head__date");
    if (line) {
      const label = head.dataset.atDateLabel || "Data of";
      if (date === false) line.remove();
      else if (date !== undefined && !longDate(date)) line.replaceChildren(`${label.replace(/\s+of$/i, "")} date ${NA}.`);
      else line.replaceChildren(`${label} `, dateNode(date), ".");
    }
  }

  // ---- The editable sentence's blanks -------------------------------------------------------

  /* A choice set as underlined words. It is a real <select>, so the
     keyboard, screen readers and phones all work as usual; the style
     (plate.css) makes it read as part of the sentence. Its width follows
     the chosen words. */
  function blank({ id = null, label, value = null, options = [], onChange = null } = {}) {
    const select = el("select", { class: "at-blank", id, "aria-label": label });
    for (const option of options) {
      const node = el("option", { value: option.value }, option.label);
      if (value !== null && String(option.value) === String(value)) node.selected = true;
      select.appendChild(node);
    }
    fitBlank(select);
    select.addEventListener("change", () => {
      fitBlank(select);
      if (typeof onChange === "function") onChange(select.value);
    });
    return select;
  }

  // Browsers that size a <select> to its chosen words ("field-sizing")
  // need nothing more; for others the width is set from the words.
  const SIZES_ITSELF = typeof CSS !== "undefined" && CSS.supports && CSS.supports("field-sizing", "content");
  let measurer = null;
  function fitBlank(select) {
    if (SIZES_ITSELF) return;
    const option = select.options[select.selectedIndex];
    if (!option) return;
    measurer = measurer || document.createElement("canvas").getContext("2d");
    // The blank's font: Archivo 650 at 0.9 of the sentence (plate.css).
    measurer.font = '650 16.2px "Archivo", Arial, sans-serif';
    select.style.width = `${Math.ceil(measurer.measureText(option.textContent).width) + 22}px`;
  }

  // ---- Figures ---------------------------------------------------------------------------------

  let renumberQueued = false;
  /* Renumber the page's figures on the next frame (after the plate has put
     its new figure on the page). */
  function queueRenumber() {
    if (renumberQueued) return;
    renumberQueued = true;
    const run = () => { renumberQueued = false; renumber(document); };
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(run);
    else setTimeout(run, 0);
  }

  function figure({ plate, title = null, caption = null, body = null, id = null } = {}) {
    const fig = el("figure", { class: "at-figure", id, "data-plate": plate });
    append(fig, body);
    const cap = el("figcaption", { class: "at-caption" },
      el("b", { class: "at-caption__no" }, `Figure ${plate}.`), " ");
    if (title) cap.appendChild(el("span", { class: "at-caption__title" }, title));
    const rest = el("span", { class: "at-caption__text" });
    append(rest, caption);
    if (title && rest.childNodes.length) cap.appendChild(document.createTextNode(" "));
    cap.appendChild(rest);
    fig.appendChild(cap);
    queueRenumber();
    return fig;
  }

  /*
    A plate's figures in reading order, as the approved plates number them
    (V2: Plate 2's map is 2.1, the rail's ruler 2.2 and the chosen lake's
    card 2.3, and the table under the map 2.4). A reader takes in the main
    figure first, then the rail beside it from the top down, then what
    follows under the map. So: the first figure outside the rail, then
    every figure in that plate body's rail, then the rest in page order.
    A plate without a rail (or without rail figures) keeps page order. The
    order comes from where each figure sits in the page's structure, not
    from its measured position, so it is the same at every window size.
  */
  function readingOrder(figs) {
    const main = figs.find((f) => !f.closest(".at-rail"));
    const body = main && main.closest(".at-body");
    if (!body) return figs;
    const rail = figs.filter((f) => f !== main && body.contains(f) && f.closest(".at-rail"));
    if (!rail.length) return figs;
    return [main, ...rail, ...figs.filter((f) => f !== main && !rail.includes(f))];
  }

  /* "Figure N.M." on every figure under root, in reading order on each plate. */
  function renumber(root = document) {
    const byPlate = new Map();
    for (const fig of root.querySelectorAll(".at-figure[data-plate]")) {
      const plate = fig.dataset.plate;
      if (!byPlate.has(plate)) byPlate.set(plate, []);
      byPlate.get(plate).push(fig);
    }
    for (const [plate, figs] of byPlate) {
      readingOrder(figs).forEach((fig, i) => {
        fig.dataset.figure = `${plate}.${i + 1}`;
        const no = fig.querySelector(":scope > .at-caption .at-caption__no");
        if (no) no.textContent = `Figure ${plate}.${i + 1}.`;
      });
    }
  }

  /* Replace a figure's caption text (the number and title stay). */
  function caption(fig, content) {
    const rest = fig && fig.querySelector(":scope > .at-caption .at-caption__text");
    if (!rest) return;
    rest.replaceChildren();
    append(rest, content);
  }

  /* "Figure 2.1", for "see Figure 2.1" in a plate's text. */
  function figureLabel(fig) {
    if (!fig || !fig.isConnected) return "";
    renumber(document);
    return fig.dataset.figure ? `Figure ${fig.dataset.figure}` : "";
  }

  // ---- The ruled key ---------------------------------------------------------------------------

  /* A count as shown in a key: bold figures, "not available", or a gray
     bar while it loads. */
  function countNode(count) {
    if (count === undefined) return el("span", { class: "at-skeleton", style: "width:1.75rem" });
    if (count === null || typeof count !== "number" || !Number.isFinite(count)) return el("span", { class: "at-na" }, NA);
    return document.createTextNode(count.toLocaleString("en-US"));
  }

  function ruledKey(items, { title = null, countLabel = "Count", total = null, note = null, bars = false, id = null } = {}) {
    const known = items.map((i) => i.count).filter((c) => typeof c === "number" && Number.isFinite(c));
    const sum = known.reduce((a, b) => a + b, 0);
    const scale = bars && typeof bars === "object" && bars.scale ? bars.scale : 1;
    const table = el("table", { class: bars ? "at-key at-key--bars" : "at-key" });
    if (title) table.appendChild(el("caption", { class: "at-key__title" }, title));
    const headRow = el("tr", {}, el("td", { class: "at-key__s" }), el("th", { scope: "col" }, "Class"));
    if (bars) headRow.appendChild(el("td", { class: "at-key__bar" }));
    headRow.appendChild(el("th", { scope: "col", class: "at-key__n" }, countLabel));
    table.appendChild(el("thead", {}, headRow));
    const body = el("tbody");
    for (const item of items) {
      const row = el("tr", {},
        el("td", { class: "at-key__s" }, symbolNode(item.symbol)),
        el("th", { scope: "row" },
          el("span", { class: "at-key__words" }, item.words),
          item.detail ? el("span", { class: "at-key__detail" }, item.detail) : null));
      if (bars) {
        const share = typeof item.share === "number" ? item.share : (typeof item.count === "number" && sum > 0 ? item.count / sum : 0);
        // The bar is drawn for sighted readers; the count beside it says the same in words.
        row.appendChild(el("td", { class: "at-key__bar", "aria-hidden": "true" },
          el("i", { style: `width:${Math.max(0, Math.min(1, share * scale)) * 100}%` })));
      }
      row.appendChild(el("td", { class: "at-key__n", id: id && item.id !== undefined ? `${id}-${item.id}` : null }, countNode(item.count)));
      body.appendChild(row);
    }
    table.appendChild(body);
    if (total) {
      const words = total === true ? "Total" : total.words || "Total";
      const count = total === true ? (items.every((i) => i.count === undefined) ? undefined : sum) : total.count;
      const row = el("tr", {}, el("th", { scope: "row", colspan: bars ? 3 : 2, id: id ? `${id}-total-label` : null }, words));
      row.appendChild(el("td", { class: "at-key__n", id: id ? `${id}-total` : null }, countNode(count)));
      table.appendChild(el("tfoot", {}, row));
    }
    const block = el("div", { class: "at-keyblock" }, table);
    if (note) block.appendChild(el("p", { class: "at-key__note" }, note));
    return block;
  }

  // ---- Ask next ----------------------------------------------------------------------------------

  /* A small right arrow drawn in one stroke (decoration). */
  function arrow() {
    const icon = svg("svg", { class: "at-arrow", width: 13, height: 11, viewBox: "0 0 14 12", "aria-hidden": "true", focusable: "false" });
    icon.appendChild(svg("path", { d: "M1 6H11", stroke: "currentColor", "stroke-width": 1.6, fill: "none" }));
    icon.appendChild(svg("path", { d: "M7.6 1.8L12.6 6L7.6 10.2", stroke: "currentColor", "stroke-width": 1.6, fill: "none" }));
    return icon;
  }

  function askNext(items) {
    const list = el("ul", { class: "at-next" });
    for (const item of items || []) {
      const target = item.plate !== undefined && item.plate !== null ? plateLink(item.plate) : null;
      const href = item.href || (target && target.href) || "#/overview";
      const where = item.plate === undefined || item.plate === null ? null
        : /^\d+$/.test(String(item.plate)) ? `Plate ${item.plate}` : String(item.plate);
      // The question's last word, the arrow and where it leads ("Plate 4")
      // stay on one line, so the plate's name never wraps alone onto a
      // line of its own (as on the approved plates, the name is part of
      // the link, set small and not underlined).
      const words = String(item.question || "").trim().split(/\s+/);
      const last = words.pop() || "";
      // The plate's name starts with a no-break space, so a screen reader
      // says "... past year? Plate 4" (the arrow is decoration and silent)
      // while the space, inside the name's own box, is not underlined.
      const end = el("span", { class: "at-next__end" }, last, arrow(), where ? el("span", { class: "at-next__plate" }, `\u00a0${where}`) : null);
      const link = el("a", { href }, words.length ? `${words.join(" ")} ` : "", end);
      list.appendChild(el("li", {}, link));
    }
    return list;
  }

  // ---- Map linework ------------------------------------------------------------------------------

  /* The box a neat line was drawn round, kept on its SVG. */
  function boxOf(target) {
    const host = target.ownerSVGElement || target;
    const text = (target.dataset && target.dataset.atBox) || (host.dataset && host.dataset.atBox);
    if (text) {
      const [x, y, width, height] = text.split(" ").map(Number);
      return { x, y, width, height };
    }
    const vb = host.viewBox && host.viewBox.baseVal;
    return vb && vb.width ? { x: 0, y: 0, width: vb.width, height: vb.height } : { x: 0, y: 0, width: host.clientWidth, height: host.clientHeight };
  }

  function neatLine(target, box) {
    const host = target.ownerSVGElement || target;
    host.dataset.atBox = `${box.x} ${box.y} ${box.width} ${box.height}`;
    const g = svg("g", { class: "at-neat" });
    g.appendChild(svg("rect", { class: "at-neat__line", x: box.x, y: box.y, width: box.width, height: box.height }));
    const inset = 3.5;
    g.appendChild(svg("rect", { class: "at-neat__hair", x: box.x + inset, y: box.y + inset, width: Math.max(0, box.width - 2 * inset), height: Math.max(0, box.height - 2 * inset) }));
    target.appendChild(g);
    return g;
  }

  /* Where a line of points crosses the level `edge` of one coordinate
     (axis 0: x, axis 1: y): the other coordinate there, or null. */
  function crossing(points, axis, edge) {
    for (let i = 1; i < points.length; i += 1) {
      const a = points[i - 1];
      const b = points[i];
      if (!a || !b) continue;
      const da = a[axis] - edge;
      const db = b[axis] - edge;
      if (da === 0) return a[1 - axis];
      if (da * db < 0) {
        const t = da / (da - db);
        return a[1 - axis] + t * (b[1 - axis] - a[1 - axis]);
      }
    }
    return null;
  }

  /* "94°" for whole degrees; more decimals for finer steps. */
  function degreeText(value, step) {
    const decimals = step >= 1 ? 0 : step >= 0.1 && step !== 0.25 ? 1 : 2;
    return `${Math.abs(value).toFixed(decimals)}°`;
  }

  /* The whole-step values from lo to hi (no floating-point drift). */
  function stepsBetween(lo, hi, step) {
    const out = [];
    const first = Math.ceil(lo / step - 1e-9);
    const last = Math.floor(hi / step + 1e-9);
    for (let k = first; k <= last; k += 1) out.push(Number((k * step).toFixed(6)));
    return out;
  }

  function graticule(target, projection, step = 1, options = {}) {
    const box = options.box || boxOf(target);
    const extent = options.extent || AROUND_MISSOURI;
    const show = { figures: options.figures !== false, ticks: options.ticks !== false, crosses: options.crosses !== false };
    const tick = options.tick || 7;
    const left = box.x;
    const right = box.x + box.width;
    const top = box.y;
    const bottom = box.y + box.height;
    const project = (lon, lat) => { const p = projection([lon, lat]); return p && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? p : null; };
    const samples = 48;
    const lons = stepsBetween(extent.west, extent.east, step);
    const lats = stepsBetween(extent.south, extent.north, step);
    const ticks = svg("g", { class: "at-graticule" });
    const marks = [];
    // Degree figures never crowd: one at least this far from the last.
    const room = { x: options.minGap || 40, y: 18 };

    // Meridians: where each meets the top and bottom of the neat line.
    let lastTop = -Infinity;
    let lastBottom = -Infinity;
    for (const lon of lons) {
      const line = [];
      for (let i = 0; i <= samples; i += 1) line.push(project(lon, extent.south + (extent.north - extent.south) * (i / samples)));
      const xTop = crossing(line, 1, top);
      const xBottom = crossing(line, 1, bottom);
      if (xTop !== null && xTop > left + 4 && xTop < right - 4) {
        marks.push(`M${xTop.toFixed(1)} ${top}v${tick}`);
        if (show.figures && xTop - lastTop >= room.x) {
          ticks.appendChild(svg("text", { class: "at-gr", x: xTop.toFixed(1), y: top - 8, "text-anchor": "middle" })).textContent = degreeText(lon, step);
          lastTop = xTop;
        }
      }
      if (xBottom !== null && xBottom > left + 4 && xBottom < right - 4) {
        marks.push(`M${xBottom.toFixed(1)} ${bottom}v${-tick}`);
        if (show.figures && xBottom - lastBottom >= room.x) {
          ticks.appendChild(svg("text", { class: "at-gr", x: xBottom.toFixed(1), y: bottom + 17, "text-anchor": "middle" })).textContent = degreeText(lon, step);
          lastBottom = xBottom;
        }
      }
    }
    // Parallels: where each meets the left and right of the neat line. A
    // figure with decimals is set along the band, as printed maps do.
    const along = step < 1;
    let lastLeft = Infinity;
    let lastRight = Infinity;
    for (const lat of lats) {
      const line = [];
      for (let i = 0; i <= samples; i += 1) line.push(project(extent.west + (extent.east - extent.west) * (i / samples), lat));
      const yLeft = crossing(line, 0, left);
      const yRight = crossing(line, 0, right);
      const need = along ? room.x : room.y;
      if (yLeft !== null && yLeft > top + 4 && yLeft < bottom - 4) {
        marks.push(`M${left} ${yLeft.toFixed(1)}h${tick}`);
        if (show.figures && Math.abs(lastLeft - yLeft) >= need) {
          const t = along
            ? svg("text", { class: "at-gr", x: left - 9, y: yLeft.toFixed(1), "text-anchor": "middle", transform: `rotate(-90 ${left - 9} ${yLeft.toFixed(1)})` })
            : svg("text", { class: "at-gr", x: left - 6, y: (yLeft + 4.5).toFixed(1), "text-anchor": "end" });
          t.textContent = degreeText(lat, step);
          ticks.appendChild(t);
          lastLeft = yLeft;
        }
      }
      if (yRight !== null && yRight > top + 4 && yRight < bottom - 4) {
        marks.push(`M${right} ${yRight.toFixed(1)}h${-tick}`);
        if (show.figures && Math.abs(lastRight - yRight) >= need) {
          const t = along
            ? svg("text", { class: "at-gr", x: right + 9, y: yRight.toFixed(1), "text-anchor": "middle", transform: `rotate(90 ${right + 9} ${yRight.toFixed(1)})` })
            : svg("text", { class: "at-gr", x: right + 6, y: (yRight + 4.5).toFixed(1), "text-anchor": "start" });
          t.textContent = degreeText(lat, step);
          ticks.appendChild(t);
          lastRight = yRight;
        }
      }
    }
    if (show.ticks && marks.length) ticks.insertBefore(svg("path", { class: "at-graticule__ticks", d: marks.join("") }), ticks.firstChild);

    // Engraved crosses at each intersection inside the map (none hard
    // against the frame, where they would read as ticks).
    const crosses = svg("g", { class: "at-crosses" });
    if (show.crosses) {
      const half = (options.cross || 10) / 2;
      const parts = [];
      for (const lon of lons) {
        for (const lat of lats) {
          const p = project(lon, lat);
          if (!p || p[0] < left + 8 || p[0] > right - 8 || p[1] < top + 8 || p[1] > bottom - 8) continue;
          parts.push(`M${(p[0] - half).toFixed(1)} ${p[1].toFixed(1)}h${2 * half}M${p[0].toFixed(1)} ${(p[1] - half).toFixed(1)}v${2 * half}`);
        }
      }
      if (parts.length) crosses.appendChild(svg("path", { class: "at-crosses__path", d: parts.join("") }));
    }
    if (show.crosses) target.appendChild(crosses);
    if (show.ticks || show.figures) target.appendChild(ticks);
    return { ticks, crosses };
  }

  // ---- The Draft stamp ---------------------------------------------------------------------------

  function draftTag() {
    return el("span", { class: "at-draft" }, "Draft");
  }

  window.HubAtlas = Object.freeze({
    plateHead, setDate, blank, figure, renumber, caption, figureLabel,
    ruledKey, askNext, neatLine, graticule,
    plateNo, dataDate, longDate, draftTag, el, svg,
  });
})();
