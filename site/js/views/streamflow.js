/*
  Streamflow (#/streamflow).

  The latest daily flow at each active USGS streamgage in and near
  Missouri, and how it compares with flows on the same day in past years,
  set as a plate of the State water atlas (V2): the plate head, Figure 1
  (the map) with the table figure under it, the rail beside them, then
  the notes and the plate's foot. components.js (explorer) draws the frame of the plate;
  this file gives it the streamflow parts:
    - Head: "Streamflow at 487 streamgages, December 29, 2026"
      (the count and the date come from streamgages.geojson), and the
      editable sentence "Showing streamgages with [any flow condition] in
      [every river basin] and [every county]." Each underlined blank
      is a real drop-down, and its choices say how many gages each has.
    - Map (Figure 1): one symbol per gage. Down triangles are below
      normal, a circle is normal, up triangles are above normal (doubled
      for "much"), a gray diamond is not ranked. The colors repeat this;
      the words are in the key (which counts the gages in each condition)
      and the table. Four big-river gages carry their readings in ruled
      callouts. Hover a gage for its name; clicking chooses it and never
      moves or zooms the map.
    - Over the map: the search box, the count and "Clear filters", in one
      row under the sentence.
    - Rail, beside the map: the chosen gage first (a figure with its flow
      at six readings, a year ago to the latest; its facts; and a figure
      of its past year when that file is published), then the answer (how
      the ranked gages in Missouri compare with normal, and the big
      rivers), the key and "Ask next".
    - Table figure (under the map as V2 sets it; under the rail at 1100 px
      and less): the same gages, sortable, with flow, date, condition,
      percentile, the 7Q10 low flow with its years, and the lookbacks
      (each lookback's date is in its column header), with the CSV.
  Only gages inside the state line are counted in the answer and the key
  (in_missouri); the map also shows gages in neighboring states, up to
  about 150 miles away, because the data are downloaded for a rectangle
  around Missouri.
  A link such as #/streamflow?id=USGS-06893000 opens the plate with that
  gage chosen.

  flow_cfs is usually the daily mean for flow_date. For some gages it is
  the latest single reading instead, and flow_kind says so ("daily mean"
  or "latest reading"); the plate then says "latest reading" next to the
  value. Older files without flow_kind are shown as plain "flow".
  latest_cfs, latest_stage_ft and latest_time are the gage's newest single
  reading. The chosen gage's card gives it beside the daily mean, which is
  what the percentile compares; without them the card says nothing extra.

  This file also defines window.HubPlateParts (the look-back ruler, the
  sentence's blanks, the table under the map), which Groundwater
  (groundwater.js, loaded after this file) uses too.

  Data: streamgages.geojson, and gage_low_flow.json for the 7Q10 low flows
  (see docs/DATA_CONTRACT.md). The chart reads
  history/gages/<id>.json, which only the published site has.
  Styles: css/plates/streamflow.css (scoped to .view--streamflow).
*/
"use strict";

(function () {
  const ui = window.HubUI;
  const atlas = window.HubAtlas;
  const esc = (text) => escapeHtml(text);
  const SOURCE = "U.S. Geological Survey";
  let explorer = null;
  let dataDate = null; // the gage file's data date: lookback dates count back from it
  let plateNo = 4; // read from the plate index when the plate is mounted

  const HELP = "Condition compares the latest daily mean flow with flows on the same day in past years: normal is the 25th to 75th percentile. 7Q10 is the lowest 7-day average flow expected once in 10 years, worked out from the gage's own daily flows. Flow is in cubic feet per second (cfs).";

  // ---- Parts shared with Groundwater (window.HubPlateParts) -------------------------------------------

  /*
    The look-back ruler (V2's Figures 2.2 and 2.3): one record's readings
    at six stops, a year ago to the latest. Each reading is a dot at its
    height on the scale, with its value above it and a dashed line down
    to the scale's foot; the ruler under the dots names each stop and its
    date. The stops are evenly spaced (they are choices, not a time
    scale), and the caption says so. A stop with no reading is left empty,
    and "not available" is written once over each run of empty stops.
      stops   [{ short: "1 yr", date: "YYYY-MM-DD" or null, when: "Dec 2025",
                value: number or null, spoken: "1 year ago" }], oldest
                first; the last is the latest reading
      label   what is measured, for screen readers ("Daily mean flow")
      valueText(v)   the value as set above its dot ("1,230")
      spokenText(v)  the value with its unit, for screen readers
      tickText(v)    a scale figure at the left ("20,000")
      invert  true: larger values are drawn lower (depth to water, so up
              is higher water)
      fromZero  true: the scale starts at zero (flow)
    Returns an <svg> sized by its viewBox, so it takes its box's width;
    its text stays 11 px or more on screen down to a 300 px wide box.
  */
  const RULER = { width: 340, top: 30, foot: 108, right: 14, font: 13 };

  /* A generous width of a short label in the ruler's figures (Archivo at
     13, narrowed to 85 percent, streamflow.css), in the ruler's units:
     figures about 0.56 em, commas and spaces 0.28 em, letters 0.58 em.
     Used only to leave room for the scale's figures and to keep value
     labels from touching, so it errs on the wide side. */
  function labelWidth(text) {
    let em = 0;
    for (const ch of String(text)) em += /[0-9]/.test(ch) ? 0.56 : /[,.\s]/.test(ch) ? 0.28 : 0.58;
    return em * RULER.font;
  }

  /* A round step for about `parts` parts of a span: 1, 2, 2.5 or 5 times a power of ten. */
  function niceStep(span, parts) {
    const raw = span / parts;
    const power = 10 ** Math.floor(Math.log10(raw));
    const f = raw / power;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * power;
  }

  /* The ruler's scale: its low and high ends on round figures, with three
     or four ticks from end to end. */
  function rulerScale(values, fromZero) {
    let lo = values.length ? Math.min(...values) : 0;
    let hi = values.length ? Math.max(...values) : 1;
    if (fromZero) lo = Math.min(0, lo);
    if (hi - lo < 1e-9) {
      // One value, or all the same: give the scale some room round it.
      const pad = Math.max(Math.abs(hi) * 0.1, 0.5);
      hi += pad;
      lo = fromZero && lo >= 0 ? 0 : lo - pad;
    }
    const step = niceStep(hi - lo, 3);
    lo = Math.floor(lo / step + 1e-9) * step;
    hi = Math.ceil(hi / step - 1e-9) * step;
    const ticks = [];
    for (let k = 0; lo + k * step <= hi + step * 1e-6; k += 1) ticks.push(Number((lo + k * step).toPrecision(12)));
    return { lo, hi, ticks };
  }

  /* The day of a card's large figure: "Dec 30", with the year when it is not the page's ("Dec 30, 2026" in January). */
  const readingDay = (iso, pageDate) => (ui.isMissing(iso) ? "date not available" : ui.shortDate(iso, pageDate));

  /* The six stops for one record: the lookbacks (oldest first) and its
     latest reading, { value, date } and, if "Latest" is not its name, { short,
     spoken }. A short name longer than "Full day" would touch the one before it. */
  function lookbackStops(record, date, latest) {
    const value = (v) => (ui.isMissing(v) ? null : Number(v));
    const stop = (short, spoken, day, key, v) => ({ short, spoken, date: day || null, when: ui.stopWhen(day, key), value: value(v) });
    const back = [...ui.LOOKBACKS].reverse().map((lb) => stop(lb.short.replace(/ ago$/, ""), lb.label, ui.lookbackDate(date, lb), lb.key, record[`lb_${lb.key}`]));
    return [...back, stop(latest.short || "Latest", latest.spoken || "the latest reading", latest.date, "latest", latest.value)];
  }

  /* The note after a chosen record's facts: what its card's one-line caption leaves out. */
  const figureNote = (sentences) => atlas.el("p", { class: "hub-figure-note" }, sentences.filter(Boolean).join(" "));

  /* How many of the stops have a reading. */
  const readingsIn = (stops) => stops.filter((s) => s.value !== null).length;

  function lookbackRuler(stops, { label, valueText, spokenText = valueText, tickText = valueText, invert = false, fromZero = false }) {
    const s = atlas.svg;
    const { width: W, top: T, foot: B, right: R } = RULER;
    const values = stops.map((stop) => stop.value).filter((v) => v !== null);
    const scale = rulerScale(values, fromZero);
    const left = Math.ceil(Math.max(...scale.ticks.map((t) => labelWidth(tickText(t))))) + 12;
    const first = left + 22;
    const last = W - R - 20;
    const gap = (last - first) / (stops.length - 1);
    const xOf = (i) => first + i * gap;
    const span = scale.hi - scale.lo;
    const yOf = (v) => (invert ? T + ((v - scale.lo) / span) * (B - T) : T + ((scale.hi - v) / span) * (B - T));
    const rulerY = B + 22;
    const H = rulerY + 40;
    const spoken = stops.map((stop) => `${stop.spoken}${stop.date ? ` (${ui.dateText(stop.date)})` : ""}, ${stop.value === null ? ui.NA : spokenText(stop.value)}`).join("; ");
    const root = s("svg", { class: "pp-ruler", viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `${label} at six readings: ${spoken}.` });
    const add = (parent, tag, attrs, text) => {
      const node = parent.appendChild(s(tag, attrs));
      if (text !== undefined) node.textContent = text;
      return node;
    };

    // The scale: a rule at each tick, its figure at the left.
    for (const t of scale.ticks) {
      const y = yOf(t).toFixed(1);
      add(root, "path", { class: t === scale.ticks[invert ? scale.ticks.length - 1 : 0] ? "pp-ruler__base" : "pp-ruler__grid", d: `M${left} ${y}H${W - R + 4}` });
      add(root, "text", { class: "pp-ruler__ax", x: left - 6, y: (Number(y) + 4).toFixed(1), "text-anchor": "end" }, tickText(t));
    }

    // Missing readings: "not available" once over each run of empty stops
    // (on one line over two or more stops, on two lines over one), so the
    // words never run into each other.
    const mid = (T + B) / 2;
    for (let i = 0; i < stops.length; i += 1) {
      if (stops[i].value !== null) continue;
      let j = i;
      while (j + 1 < stops.length && stops[j + 1].value === null) j += 1;
      const x = ((xOf(i) + xOf(j)) / 2).toFixed(1);
      const na = add(root, "text", { class: "pp-ruler__na", x, y: (mid + (j > i ? 4 : -3)).toFixed(1), "text-anchor": "middle" });
      if (j > i) na.textContent = ui.NA;
      else {
        add(na, "tspan", { x, dy: 0 }, "not");
        add(na, "tspan", { x, dy: 14 }, "available");
      }
      i = j;
    }

    // The readings: a dashed line from the dot to the scale's foot, the
    // dot, and its value above it. A value label that would touch the one
    // before it goes under its dot instead.
    let before = null; // the last value label drawn: { x, y, w }
    stops.forEach((stop, i) => {
      const x = xOf(i);
      const isLatest = i === stops.length - 1;
      if (stop.value === null) {
        before = null;
        return;
      }
      const y = yOf(stop.value);
      add(root, "path", { class: "pp-ruler__drop", d: `M${x.toFixed(1)} ${y.toFixed(1)}V${B}` });
      add(root, "circle", { class: isLatest ? "pp-ruler__dot is-latest" : "pp-ruler__dot", cx: x.toFixed(1), cy: y.toFixed(1), r: isLatest ? 5.2 : 4.2 });
      const text = valueText(stop.value);
      const w = labelWidth(text);
      let ty = y - 9;
      if (before && Math.abs(before.y - ty) < 14 && Math.abs(before.x - x) < (before.w + w) / 2 + 6) {
        ty = y + 19 <= B + 4 ? y + 19 : before.y - 14;
      }
      add(root, "text", { class: isLatest ? "pp-ruler__v is-latest" : "pp-ruler__v", x: x.toFixed(1), y: ty.toFixed(1), "text-anchor": "middle" }, text);
      before = { x, y: ty, w };
    });

    // The ruler: its stops, each named with its date under it.
    add(root, "path", { class: "pp-ruler__line", d: `M${xOf(0).toFixed(1)} ${rulerY}H${xOf(stops.length - 1).toFixed(1)}` });
    stops.forEach((stop, i) => {
      const x = xOf(i).toFixed(1);
      const isLatest = i === stops.length - 1;
      add(root, "circle", { class: isLatest ? "pp-ruler__stop is-latest" : "pp-ruler__stop", cx: x, cy: rulerY, r: isLatest ? 5 : 3.2 });
      add(root, "text", { class: isLatest ? "pp-ruler__lb is-latest" : "pp-ruler__lb", x, y: rulerY + 20, "text-anchor": "middle" }, stop.short);
      if (stop.date) add(root, "text", { class: "pp-ruler__ax", x, y: rulerY + 35, "text-anchor": "middle" }, stop.when);
    });
    return root;
  }

  /*
    V2 sets a data plate's table figure under its map, in the plate's main
    column, with the rail running beside both (V2's Figures 1.2 and 2.4).
    The explorer draws the table section under the whole body, so on wide
    screens this moves it into the space it leaves under the map
    (belowMapEl). belowMapEl follows the rail in the page and the grid
    sets it under the map (views.css), so the reading and Tab order is
    the map, the rail (the chosen record first), then the table, and the
    figures are numbered in that order. At 1100 px and
    less the rail goes under the map (plate.css), and the table goes back
    under the body.
  */
  function tableUnderMap(container, explorer) {
    const box = container.querySelector(".hub-tablebox");
    if (!box || !explorer.belowMapEl) return;
    const home = document.createComment(" the table's place under the body, on narrow screens ");
    box.before(home);
    const narrow = typeof window.matchMedia === "function" ? window.matchMedia("(max-width: 1100px)") : null;
    const place = () => {
      if (narrow && narrow.matches) home.after(box);
      else explorer.belowMapEl.appendChild(box);
      atlas.renumber(document);
    };
    place();
    if (narrow) narrow.addEventListener("change", place, { signal: Hub.life(container) });
  }

  /*
    The editable sentence's blanks (V2: "Showing all 15 lakes in every
    river basin and every Corps district"), one per filter. Each is a real
    drop-down (HubAtlas.blank) whose choices are those of the explorer's
    own menu for that filter, which is kept out of sight, in words that
    read in the sentence. Choosing one sets that menu and fires its change,
    so the explorer filters as usual; when "Clear filters" runs, the count
    line changes, and the blanks are set to match. In the open list each
    choice says how many records it has ("below normal flow, 88
    streamgages"); the chosen one drops its count, so the sentence reads as
    a sentence. A search is said at its end ("whose name, county or ID matches ..."),
    for screen readers and on paper (streamflow.css): on screen the search box
    is just under the sentence.
      sentenceBlanks(viewId, blanks) -> { blank(key), search, wire(container) }
        blanks  [{ key, label, all, none, words(value) }]: key is the
                filter's key; all the words for every choice ("every
                county"); none the words for records without a value;
                words(value) one value as it reads in the sentence
        blank(key)  a disabled blank for the sentence, until the data arrive
        search      the place at the end for the search's words
        wire(container)  once the explorer has its data: give each blank
                    its menu's choices and keep the two in step
  */
  function sentenceBlanks(viewId, blanks) {
    const idOf = (key) => `${viewId}-blank-${key}`;
    const menuOf = (container, key) => container.querySelector(`#${viewId}-filter-${CSS.escape(key)}`);
    /* Put the counts on the choices that are not chosen. */
    function writeChoices(select) {
      for (const o of select.options) o.textContent = o.dataset.count && !o.selected ? `${o.dataset.words}, ${o.dataset.count}` : o.dataset.words;
    }
    const search = atlas.el("span", { class: "pp-sentence-search", id: `${viewId}-sentence-search` });
    function blank(key) {
      const b = blanks.find((item) => item.key === key);
      const select = atlas.blank({ id: idOf(key), label: b.label, value: "", options: [{ value: "", label: b.all }] });
      select.disabled = true;
      return select;
    }
    function wire(container) {
      let syncing = false;
      for (const b of blanks) {
        const menu = menuOf(container, b.key);
        const old = container.querySelector(`#${idOf(b.key)}`);
        if (!menu || !old) continue;
        const options = [...menu.options].map((o) => ({
          value: o.value,
          label: o.value === "" ? b.all : o.value === "__none__" ? b.none : b.words(o.value),
        }));
        const select = atlas.blank({
          id: old.id, label: b.label, value: menu.value, options,
          onChange: (value) => {
            if (syncing) return;
            menu.value = value;
            menu.dispatchEvent(new Event("change", { bubbles: true }));
          },
        });
        [...select.options].forEach((o, i) => {
          o.dataset.words = o.textContent;
          if (menu.options[i].dataset.count) o.dataset.count = menu.options[i].dataset.count;
        });
        writeChoices(select);
        // Capture, so the words are right before the blank fits its width to them.
        select.addEventListener("change", () => writeChoices(select), { capture: true });
        select.disabled = menu.disabled;
        old.replaceWith(select);
      }
      const searchBox = container.querySelector(`#${viewId}-search`);
      /* Set each blank to its menu, and say what the search matches. */
      const follow = () => {
        for (const b of blanks) {
          const menu = menuOf(container, b.key);
          const select = container.querySelector(`#${idOf(b.key)}`);
          if (!menu || !select || select.value === menu.value) continue;
          select.value = menu.value;
          // Its change event refits its width; syncing keeps it from setting the menu again.
          syncing = true;
          select.dispatchEvent(new Event("change"));
          syncing = false;
        }
        const text = searchBox ? searchBox.value.trim() : "";
        search.textContent = text ? ` whose name, county or ID matches "${text}"` : "";
      };
      const count = container.querySelector(".hub-count");
      if (count && typeof MutationObserver === "function") new MutationObserver(follow).observe(count, { childList: true, characterData: true, subtree: true });
      follow();
    }
    return { blank, search, wire };
  }

  /*
    A record's chart of its past year (HubUI.lineChart) as a numbered
    figure, once its history file arrives. Without one the figure gives way
    to a plain sentence, and the figures are renumbered: none ({ title, text })
    for a record that has no history file, else why it did not load.
      { plate, path, title, loadingText, none, source,
        chart (lineChart's options), stillWanted() }
  */
  function historyFigure({ plate, path, title, loadingText, none, source, chart, stillWanted }) {
    const slot = atlas.el("div", { class: "hub-chart-slot" });
    slot.innerHTML = ui.loadingHtml(loadingText, 2);
    const fig = atlas.figure({ plate, title, caption: `Source: ${source}.`, body: slot });
    fig.classList.add("pp-chartfig");
    ui.loadOrWhy(path).then(({ file, why }) => {
      if (!stillWanted()) return;
      if (!file || !Array.isArray(file.series)) {
        const empty = atlas.el("div", { class: "hub-chart-slot is-empty" });
        empty.innerHTML = ui.noChartHtml(why, none);
        fig.replaceWith(empty);
        atlas.renumber(document);
        return;
      }
      ui.lineChart(slot, { ...chart, series: file.series });
      const asOf = ui.fileDate(file);
      atlas.caption(fig, `${asOf ? `Data as of ${ui.dateText(asOf)}. ` : ""}Source: ${source}.`);
    });
    return fig;
  }

  window.HubPlateParts = Object.freeze({
    lookbackRuler, lookbackStops, readingsIn, figureNote, readingDay, tableUnderMap, sentenceBlanks, historyFigure,
  });

  /* [lat, lon] of a record with GeoJSON [lon, lat] coordinates, or null. */
  const latlngOfRecord = (r) => (r && Array.isArray(r.coords) ? [r.coords[1], r.coords[0]] : null);

  // ---- Words for one gage ----------------------------------------------------------------------

  const isLatestReading = (r) => r.flow_kind === "latest reading";
  /* What flow_cfs is, in a few words: "daily mean", "latest reading" or "flow". */
  function flowWords(r) {
    if (isLatestReading(r)) return "latest reading";
    if (r.flow_kind === "daily mean") return "daily mean";
    return "flow";
  }

  /* The same as a label: "Daily mean flow", "Latest reading" or "Flow". */
  const flowLabel = (r) => ({ "daily mean": "Daily mean flow", "latest reading": "Latest reading" }[flowWords(r)] || "Flow");

  /* The class name and its symbol, as one table cell or legend entry. */
  function conditionHtml(r) {
    const c = ui.flowScale.of(r.percentile_class);
    return `<span class="hub-with-symbol">${ui.symbol(c.shape, c.color, { size: 16 })}${esc(c.name)}</span>`;
  }
  // Sort conditions from the driest to the wettest; not ranked sorts last.
  const conditionRank = (r) => {
    const i = ui.flowScale.classes.findIndex((c) => c.name === r.percentile_class);
    return i < 0 ? null : i;
  };
  /* "normal", "much below normal", or null when the gage has no rank. */
  function conditionWords(r) {
    const i = conditionRank(r);
    return i === null ? null : ui.flowScale.classes[i].name.toLowerCase();
  }

  /* The USGS web page for one gage: the address uses the number without "USGS-". */
  const usgsPage = (id) => `https://waterdata.usgs.gov/monitoring-location/${encodeURIComponent(String(id).replace(/^USGS-/, ""))}/`;

  // The key's classes, driest first, then "Not ranked".
  const KEY_CLASSES = [...ui.flowScale.classes, ui.flowScale.unranked].map((c) => ({
    id: c.name, symbol: ui.symbol(c.shape, c.color, { size: 18 }), name: c.name,
    range: c === ui.flowScale.unranked ? "no percentile for this reading" : c.range,
  }));

  const UNDER_10 = "fewer than 10 complete years of record";
  const NOT_LOADED = "the low flows from gage records did not load";
  /*
    A gage's 7Q10 low flow, as { low_cfs, low_years, low_from, under_10 }: the value
    worked out from the gage's own daily flows (gage_low_flow.json, which the
    Site survey uses too), with the years of record behind it. Only a gage
    without one shows the value USGS GageStats serves (q7_10_cfs), named as
    such: for many gages that is a regional estimate, far from what the gage
    measured. low_from says where the value comes from, or why there is none,
    and low_brief the same in a few words.
    under_10: the gage has fewer than 10 complete years of flows.
    file: null while that file has not loaded. The words then say so beside a
    GageStats value too: the gage's own record may give another.
  */
  function lowFlow(r, file) {
    const published = { low_cfs: r.q7_10_cfs, low_years: null, low_from: "USGS GageStats, which may be a regional estimate", low_brief: "USGS GageStats" };
    const none = (why, brief) => ({ low_cfs: null, low_years: null, low_from: why, low_brief: brief, under_10: why === UNDER_10 });
    if (!file) {
      return ui.isMissing(r.q7_10_cfs)
        ? none(NOT_LOADED, "did not load")
        : { ...published, low_from: `${published.low_from}; ${NOT_LOADED}`, low_brief: `${published.low_brief}; ${NOT_LOADED}`, under_10: false };
    }
    const record = file.gages[String(r.id).replace(/^USGS-/, "")];
    if (record) {
      const [first, last] = [record.begin, record.end].map((day) => Number(day.slice(0, 4)));
      // Only years with a flow on every day count, so a record can have gaps.
      const only = record.short_record ? "only " : "";
      const period = last - first > record.years ? `complete years between ${first} and ${last}` : `years of record, ${first} to ${last}`;
      return { low_cfs: record.q7_10_cfs, low_years: record.years, low_from: `${only}${record.years} ${period}`, low_brief: `${only}${record.years} years`, under_10: false };
    }
    return ui.isMissing(r.q7_10_cfs)
      ? none(UNDER_10, "under 10 years")
      : { ...published, under_10: true };
  }
  /* "36.6", in 3 figures as the survey writes it; a stream that all but stops reads "less than 0.01", and a real 0 reads "0". */
  const lowText = (v) => (ui.isMissing(v) ? ui.NA : v > 0 && v < 0.01 ? "less than 0.01" : v.toLocaleString("en-US", { maximumSignificantDigits: 3 }));
  /* "36.6 cfs, from 85 years" for the facts (the card's note gives which years), or "not available: " and the reason. */
  const lowWords = (r) => (ui.isMissing(r.low_cfs) ? `${ui.NA}: ${r.low_from}` : `${lowText(r.low_cfs)} cfs, from ${r.low_brief}`);

  /* The table's columns for these gages (the kind column only when a gage has one). */
  function columnsFor(records, date) {
    const anyKind = records.some((r) => !ui.isMissing(r.flow_kind));
    return [
      // Gage names are water names, set in the atlas's serif (streamflow.css).
      { key: "name", label: "Streamgage", type: "text", className: "sf-name" },
      { key: "flow_cfs", label: "Flow (cfs)", type: "number" },
      // The date says when the flow is a single latest reading rather than a daily mean.
      { key: "flow_date", label: "Reading date", type: "date", text: (r) => `${ui.dateText(r.flow_date)}${isLatestReading(r) && !ui.isMissing(r.flow_date) ? ", latest reading" : ""}` },
      ...(anyKind ? [{ key: "flow_kind", label: "Flow is", type: "text", csvOnly: true }] : []),
      { key: "condition", label: "Condition", type: "text", value: conditionRank, text: (r) => ui.flowScale.of(r.percentile_class).name, html: conditionHtml },
      { key: "percentile", label: "Percentile", type: "number", text: (r) => ui.number(r.percentile, 0) },
      { key: "low_cfs", label: "7Q10 low flow (cfs)", type: "number", text: (r) => lowText(r.low_cfs) },
      { key: "low_from", label: "7Q10 is from", type: "text", value: (r) => r.low_years, text: (r) => r.low_from,
        html: (r) => `<span class="sf-from" data-brief="${esc(r.low_brief)}">${esc(r.low_from)}</span>` }, // on paper, which is narrow, the brief words (streamflow.css)
      ...ui.LOOKBACKS.map((lb) => ({
        key: `lb_${lb.key}`, label: ui.lookbackHeader(lb, date, "cfs"), type: "number",
        csvLabel: `Daily mean flow, ${lb.label} (${ui.lookbackDate(date, lb) || "date not available"}) (cfs)`,
      })),
      { key: "county", label: "County", type: "text" },
      { key: "river_basin", label: "River basin", type: "text", className: "sf-basin" },
      { key: "drainage_sqmi", label: "Drainage area (sq mi)", type: "number" },
      { key: "id", label: "USGS ID", type: "text" },
    ];
  }

  // ---- The chosen gage -------------------------------------------------------------------------

  const clock = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" });
  const clockDay = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric" });
  /* A moment in Central time, "12:45 PM Dec 31". Some browsers put a narrow space before PM; an ordinary one reads the
     same. The month and the day stay on one line. */
  const timeWords = (when) => `${clock.format(when).replace(/\s/g, " ")} ${clockDay.format(when).replace(" ", "\u00a0")}`;
  /* A gage's newest single reading with its Central time, "Latest reading
     1,240 cfs, stage 4.1 ft, 12:45 PM Dec 31.", or null when the file has none. A
     gage whose large figure is that reading gets only what the figure leaves
     out: "Stage 4.1 ft, read at 12:45 PM Dec 31." */
  function latestReading(r) {
    const when = ui.isMissing(r.latest_time) ? NaN : Date.parse(r.latest_time);
    const [flow, stage] = [!ui.isMissing(r.latest_cfs), !ui.isMissing(r.latest_stage_ft)];
    if (Number.isNaN(when) || (!flow && !stage)) return null;
    const [time, feet] = [timeWords(when), ui.withUnit(r.latest_stage_ft, "ft")];
    if (isLatestReading(r) && r.latest_cfs === r.flow_cfs) return stage ? `Stage ${feet}, read at ${time}.` : `Read at ${time}.`;
    const values = [flow && ui.withUnit(r.latest_cfs, "cfs"), stage && `stage ${feet}`];
    return `Latest reading ${[...values.filter(Boolean), time].join(", ")}.`;
  }

  /* How a gage's flow compares with past years, or why it has no rank: "Below normal for the date: 12th percentile." */
  function rankSentence(r) {
    if (!ui.isMissing(r.percentile)) {
      const rank = ui.rankWords(r.percentile);
      // At either end the rank itself names the date ("the lowest on record for this date"), so it is not said twice.
      return `${ui.flowScale.of(r.percentile_class).name}${rank.endsWith("date") ? "" : " for the date"}: ${rank}.`;
    }
    if (isLatestReading(r)) return "Not ranked: ranks use daily means, and this is a latest reading.";
    return r.under_10 ? `Not ranked: ${UNDER_10}.` : "Not ranked: USGS gives no percentile for this date.";
  }

  /* The chosen gage's card, as a numbered figure in the rail: how it
     compares with normal, its latest flow in large figures, and the
     look-back ruler. A gage with fewer than two of the six readings gets
     no ruler; the card says so instead. Returns { figure, note }: the
     figure's caption is one line, so that the facts are in the first
     screen, and the note, set after the facts, says how the ruler is drawn
     and where the numbers come from. */
  function chosenFigure(r) {
    const c = ui.flowScale.of(r.percentile_class);
    const ranked = !ui.isMissing(r.percentile);
    const card = atlas.el("div", { class: "pp-card" });
    const top = card.appendChild(atlas.el("div", { class: "pp-card__top" }));
    const say = top.appendChild(atlas.el("p", { class: "pp-card__words hub-with-symbol" }));
    say.innerHTML = `${ui.symbol(c.shape, c.color, { size: 16 })}<span>${esc(rankSentence(r))}</span>`;
    const big = top.appendChild(atlas.el("p", { class: "pp-card__big" }));
    if (ui.isMissing(r.flow_cfs)) {
      big.append(atlas.el("span", { class: "at-na" }, ui.NA), atlas.el("small", {}, "latest flow"));
    } else {
      big.append(ui.withUnit(r.flow_cfs, "cfs"), atlas.el("small", {}, flowWords(r)), atlas.el("small", {}, readingDay(r.flow_date, dataDate)));
    }
    const latest = latestReading(r);
    if (latest) card.appendChild(atlas.el("p", { class: "sf-latest" }, `${latest}${ranked ? " The percentile uses the daily mean." : ""}`));
    // Beside a latest reading, "Latest" would name two values: the ruler's last one is then named for what it is, a full day's mean.
    const lastIsMean = latest && !isLatestReading(r);
    const stops = lookbackStops(r, dataDate, { value: r.flow_cfs, date: r.flow_date, ...(lastIsMean && { short: "Full day", spoken: "the newest full day" }) });
    const drawn = readingsIn(stops) >= 2;
    if (drawn) {
      card.appendChild(lookbackRuler(stops, {
        label: "Flow at this gage",
        valueText: (v) => ui.number(v),
        spokenText: (v) => ui.withUnit(v, "cfs"),
        tickText: (v) => v.toLocaleString("en-US", { maximumFractionDigits: 2 }),
        fromZero: true,
      }));
    } else {
      card.appendChild(atlas.el("p", { class: "pp-card__none" }, `Daily means back to a year ago: ${ui.NA} for this gage.`));
    }
    return {
      figure: atlas.figure({ plate: plateNo, title: drawn ? "Flow at six readings, in cfs." : "Latest flow, in cfs.", body: card }),
      note: figureNote([
        "Flow is in cubic feet per second (cfs).",
        drawn && (lastIsMean
          ? "The figure's six readings are daily means, from a year ago to the newest full day, evenly spaced, not to a time scale."
          : "The figure's six readings run from a year ago to the latest, evenly spaced, not to a time scale; the look-backs are daily means."),
        isLatestReading(r) && "The latest value is a single reading, not a daily mean.",
        latest && "The latest reading's time is Central time.",
        latest && !ui.isMissing(r.latest_stage_ft) && "Stage is the height of the water measured from the gage's own zero mark, not its depth.",
        recordStart(r) && `This gage's flow record starts in ${recordStart(r)}, so its percentile compares only the years since then.`,
        drawn && !dataDate && "Dates not available.",
        !ui.isMissing(r.low_cfs) && (r.low_years ? `The 7Q10 low flow is worked out from this gage's own daily flows: ${r.low_from}.` : `The 7Q10 low flow is from ${r.low_from}.`),
        `Source: ${SOURCE}.`,
      ]),
    };
  }

  /* "624 cfs on Dec 31, 2026", or "not available". */
  const flowOn = (r) => (ui.isMissing(r.flow_cfs) ? ui.NA : `${ui.withUnit(r.flow_cfs, "cfs")} on ${ui.dateText(r.flow_date)}`);

  /* Fill the chosen gage's details: the card with its look-back ruler, its
     facts (what the card does not say first, the reading it does say last),
     the USGS link, the card's note and the chart of its past year. */
  function details(r, body, stillWanted) {
    const card = chosenFigure(r);
    body.replaceChildren(card.figure);
    const rest = atlas.el("div", { class: "pp-facts" });
    rest.innerHTML = `${ui.facts([
      ["USGS ID", r.id],
      ["7Q10 low flow", lowWords(r)],
      ["Drainage area", ui.withUnit(r.drainage_sqmi, "sq mi")],
      ["County", r.county],
      ["River basin", r.river_basin],
      ["Watershed (HUC8)", r.huc8],
      [flowLabel(r), flowOn(r)],
    ])}
      <ul class="hub-links"><li><a href="${esc(usgsPage(r.id))}">USGS monitoring location page for ${esc(r.id)}</a></li></ul>`;
    body.append(rest, card.note, historyFigure({
      plate: plateNo,
      path: `history/gages/${encodeURIComponent(r.id)}.json`,
      title: "Daily mean flow at this gage over the past year.",
      loadingText: "Loading this gage's flow history",
      none: { title: "No chart for this gage.", text: "USGS has no daily mean flows for it in the past year. The USGS page linked above has what it measures." },
      source: SOURCE,
      chart: {
        title: "Daily mean flow, past year",
        yLabel: "Flow (cubic feet per second)",
        tableLabel: "Flow (cfs)",
        unit: "cfs",
        allowLog: true,
        note: "A log scale spreads out low flows so they are easier to compare.",
      },
      stillWanted,
    }));
    return r.name;
  }

  // ---- The map's callouts -----------------------------------------------------------------------

  /*
    The four big-river gages that carry their readings on the map (as on
    V2's Overview): the Missouri River where it reaches the state's middle
    and near its mouth, and the Mississippi below the two rivers' meeting
    and again below the Ohio's mouth. since: the first year of a flow record
    too short to compare with the others'; the callout says it (New Madrid's
    daily flows start on February 23, 2016, U.S. Geological Survey).
    Each callout has a few places it may sit, best first, given as screen
    offsets from its gage (mapLabel's side, dx, dy). The first place where
    the whole label is inside the map's frame and clear of the callouts
    already placed is used, so no callout is cut by the frame at any
    window size. The places are worked out again when the map's size or
    view changes. A callout whose gage is hidden by the filters, or is
    outside the part of the map shown, is hidden with it. A click on a
    callout chooses its own gage, never one under the box.
  */
  const CALLOUTS = [
    { id: "USGS-06893000", river: "Missouri River", place: "Kansas City", spots: [
      { side: "left", dx: -22, dy: -40 }, { side: "above", dx: -40, dy: -36 }, { side: "left", dx: -22, dy: 44 }, { side: "right", dx: 26, dy: -44 }] },
    { id: "USGS-06934500", river: "Missouri River", place: "Hermann", spots: [
      { side: "above", dx: 34, dy: -58 }, { side: "above", dx: 0, dy: -46 }, { side: "below", dx: 0, dy: 44 }] },
    { id: "USGS-07010000", river: "Mississippi River", place: "St. Louis", spots: [
      { side: "right", dx: 40, dy: 34 }, { side: "below", dx: 24, dy: 42 }, { side: "left", dx: -30, dy: 48 }, { side: "right", dx: 40, dy: -40 }] },
    { id: "USGS-07024175", river: "Mississippi River", place: "New Madrid", since: 2016, spots: [
      { side: "above", dx: 70, dy: -50 }, { side: "above", dx: 50, dy: -20 }, { side: "above", dx: 20, dy: -44 }, { side: "left", dx: -40, dy: -30 }] },
  ];
  const isCallout = (r) => CALLOUTS.some((spec) => spec.id === String(r.id));
  /* The first year of a callout gage's flow record when it is a short one, or null. */
  const recordStart = (r) => (CALLOUTS.find((spec) => spec.id === String(r.id)) || {}).since || null;
  const CALLOUT_INSET = 8; // px kept clear inside the map's frame
  let callouts = []; // [{ id, marker }]
  let calloutGages = []; // [{ spec, record }] for the gages in the file
  let shownIds = null; // the gages the filters show (null: all)
  let chooseGage = null; // (id) => choose this gage, as a click on its symbol does

  /* "33,900 cfs, normal" for a callout, and "flow record since 2016" under it for a short record. */
  function calloutReading(r) {
    const flow = ui.isMissing(r.flow_cfs) ? "flow not available" : ui.withUnit(r.flow_cfs, "cfs");
    return [`${flow}, ${conditionWords(r) || "not ranked"}`, recordStart(r) && `flow record since ${recordStart(r)}`];
  }

  /* True when box a (a DOMRect) lies inside box b, at least `inset` px in. */
  const inside = (a, b, inset) => a.left >= b.left + inset && a.right <= b.right - inset && a.top >= b.top + inset && a.bottom <= b.bottom - inset;
  /* True when two boxes come within `gap` px of each other. */
  const touches = (a, b, gap) => a.left < b.right + gap && b.left < a.right + gap && a.top < b.bottom + gap && b.top < a.bottom + gap;

  /* Set each callout in its first place that fits (see CALLOUTS). */
  function placeCallouts(map) {
    for (const c of callouts) c.marker.remove();
    callouts = [];
    const frame = map.getContainer().getBoundingClientRect();
    const taken = [];
    const inView = ({ record }) => !frame.width || map.getBounds().contains([record.coords[1], record.coords[0]]);
    for (const { spec, record } of calloutGages.filter(inView)) {
      let marker = null;
      for (const [i, spot] of spec.spots.entries()) {
        marker = ui.mapLabel(map, [record.coords[1], record.coords[0]], {
          text: `${spec.river} at ${spec.place}`, sub: calloutReading(record), kind: "callout",
          side: spot.side, dx: spot.dx, dy: spot.dy, leader: true, ring: 11, onSelect: () => chooseGage(spec.id),
        });
        const label = marker.getElement() && marker.getElement().querySelector(".at-maplabel");
        const box = label ? label.getBoundingClientRect() : null;
        // A map with no size yet (its plate is hidden) keeps the first place.
        const fits = !box || !frame.width || (inside(box, frame, CALLOUT_INSET) && !taken.some((t) => touches(box, t, 6)));
        if (fits || i === spec.spots.length - 1) {
          if (box && frame.width) taken.push(box);
          break;
        }
        marker.remove();
      }
      const el = marker.getElement();
      if (el) {
        el.classList.add("sf-callout");
        el.classList.toggle("is-off", !!shownIds && !shownIds.has(spec.id));
      }
      callouts.push({ id: spec.id, marker });
    }
  }

  function drawCallouts(map, records) {
    calloutGages = CALLOUTS
      .map((spec) => ({ spec, record: records.find((rec) => String(rec.id) === spec.id) }))
      .filter((c) => c.record && Array.isArray(c.record.coords));
    placeCallouts(map);
    // The frame's size and the map's view decide which places fit; the
    // labels' widths settle once the fonts have loaded.
    map.on("resize zoomend moveend", () => placeCallouts(map));
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => placeCallouts(map));
  }

  /* Show a callout only while its gage is shown. */
  function showCallouts(ids) {
    shownIds = ids;
    for (const c of callouts) {
      const el = c.marker.getElement();
      if (el) el.classList.toggle("is-off", !ids.has(c.id));
    }
  }

  // ---- The rail's answer, the notes and the plate's foot -----------------------------------------

  /* "The Missouri River runs normal at Kansas City and Hermann." from the
     callout gages, river by river; nothing for a river with no gage in the file. */
  function bigRiverSentences(records) {
    const byRiver = new Map();
    for (const spec of CALLOUTS) {
      const r = records.find((rec) => String(rec.id) === spec.id);
      if (!r) continue;
      if (!byRiver.has(spec.river)) byRiver.set(spec.river, []);
      byRiver.get(spec.river).push({ place: spec.place, words: conditionWords(r) });
    }
    const out = [];
    for (const [river, places] of byRiver) {
      const ranked = places.filter((p) => p.words);
      const unranked = places.filter((p) => !p.words);
      if (ranked.length) {
        const same = ranked.every((p) => p.words === ranked[0].words);
        const where = same
          ? `${ranked[0].words} at ${joinWords(ranked.map((p) => p.place))}`
          : joinWords(ranked.map((p) => `${p.words} at ${p.place}`));
        out.push(`The ${river} runs ${where}.`);
      }
      if (unranked.length) out.push(`The ${river} at ${joinWords(unranked.map((p) => p.place))} has no rank for the date.`);
    }
    return out.join(" ");
  }

  /* "a", "a and b", "a, b and c". */
  function joinWords(list) {
    return list.length <= 2 ? list.join(" and ") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
  }

  /* The answer: how the ranked gages inside Missouri compare with normal,
     then the big rivers. The notes say how many gages the map shows and where. */
  function summaryParts(file, records) {
    const sum = ui.summaries.streamflow(file);
    const n = (v) => v.toLocaleString("en-US");
    const where = sum.flagged ? "in Missouri" : "in and near Missouri";
    const below = sum.counts.counts.get("Much below normal") + sum.counts.counts.get("Below normal");
    const above = sum.counts.counts.get("Above normal") + sum.counts.counts.get("Much above normal");
    const normal = sum.counts.counts.get("Normal");
    const ranked = sum.counts.ranked;
    const unranked = sum.counts.unranked;
    const answer = ranked
      ? `<p class="hub-lead"><b>${n(below)} of the ${n(ranked)}</b> ranked streamgages ${where} are below normal for the date.</p>`
      : `<p class="hub-lead">${esc(sum.lead)}</p>`;
    const more = ranked
      ? `${n(normal)} are in the normal range and ${n(above)} above normal.${unranked ? ` ${ui.plural(unranked, "more gage has", "more gages have")} no rank for the date.` : ""}`
      : "";
    const rivers = bigRiverSentences(records);
    const inside = records.filter((r) => r.in_missouri === true).length;
    const shows = sum.flagged
      ? `The map shows ${ui.plural(records.length, "active gage", "active gages")}: ${n(inside)} in Missouri and ${n(records.length - inside)} in neighboring states`
      : `The map shows ${ui.plural(records.length, "active gage", "active gages")} in and near Missouri`;
    return {
      headline: `${answer}${more || rivers ? `<p class="pp-answer-more">${esc([more, rivers].filter(Boolean).join(" "))}</p>` : ""}`,
      notes: `${ui.asOf(ui.fileDate(file), { what: "Flow readings", source: ui.fileSource(file), note: shows })}
        ${quiet.size ? `<p class="hub-help">${ui.plural(quiet.size, "more gage has", "more gages have")} sent no flow in the last 7 days, so ${quiet.size === 1 ? "it is" : "they are"} not on the map.</p>` : ""}
        <p class="hub-help">${esc(HELP)}</p>`,
    };
  }

  /* The plate's foot, once the date is known. */
  function fillFoot(container, file) {
    const cells = container.querySelectorAll(".at-foot > p");
    if (cells.length < 2) return;
    const date = ui.fileDate(file);
    cells[0].textContent = `Flow readings ${date ? `as of ${ui.dateText(date)}` : `date ${ui.NA}`}. Source: ${ui.fileSource(file) || SOURCE}.`;
  }

  // ---- The editable sentence ------------------------------------------------------------------------

  /* The sentence's blanks, one per filter (HubPlateParts.sentenceBlanks). */
  const BLANKS = [
    { key: "condition", label: "Flow condition", all: "any flow condition", none: "no rank for the date",
      words: (value) => `${value.toLowerCase()} flow` },
    { key: "basin", label: "River basin", all: "every river basin", none: "an unlisted river basin", words: (value) => value },
    { key: "county", label: "County", all: "every county", none: "an unlisted county", words: (value) => value },
  ];
  let sentence = null; // made at mount, so each mount has its own blanks
  let quiet = new Map(); // the gages that have stopped sending flow, by id: in the file, but not on the tab
  let gages = []; // the gages on the tab
  let lowFlows = null; // gage_low_flow.json, once it has loaded

  // ---- Loading the data ------------------------------------------------------------------------

  async function loadLowFlows() {
    const file = await ui.load("gage_low_flow.json");
    lowFlows = file && file.gages ? file : null;
  }

  /* The low flows did not load with the gages: ask for them again, and give each gage its own. */
  async function refill() {
    if (lowFlows) return;
    await loadLowFlows();
    if (!lowFlows) return;
    for (const r of gages) Object.assign(r, lowFlow(r, lowFlows));
    explorer.redrawRecords();
  }

  /* Load the streamgage file, then fill the map, table and key (or say it is missing). */
  async function loadData(container) {
    const [file] = await Promise.all([ui.load("streamgages.geojson"), loadLowFlows()]);
    if (!file || !Array.isArray(file.features)) {
      explorer.fail(ui.emptyHtml("Streamflow data are not available right now.",
        "The streamgage file could not be loaded. Other tabs still work.", { again: true }));
      return;
    }
    const isQuiet = (f) => f.properties && f.properties.active === false;
    quiet = new Map(file.features.filter(isQuiet).map((f) => [String(f.properties.id), f.properties]));
    gages = file.features
      .filter((f) => f.properties && !isQuiet(f))
      .map((f) => ({ ...f.properties, name: f.properties.name || f.properties.id, coords: f.geometry && f.geometry.coordinates, ...lowFlow(f.properties, lowFlows) }))
      .filter((r) => !ui.isMissing(r.id));
    dataDate = ui.fileDate(file);
    config.columns = columnsFor(gages, dataDate);
    explorer.setData(gages, summaryParts(file, gages), { dataDate });
    // The title says how many gages the plate shows.
    explorer.headEl.dataset.atTitle = `Streamflow at ${ui.plural(gages.length, "streamgage", "streamgages")}`;
    atlas.setDate(explorer.headEl, ui.isMissing(dataDate) ? null : String(dataDate).slice(0, 10));
    fillFoot(container, file);
    explorer.headEl.querySelector(".sf-newest").textContent = headNote(gages);
    sentence.wire(container);
  }

  /* The head's note at the right: the map's flows are daily means, and the gages' own newest readings, which come
     every few hours, are in their cards. In as many lines before the data are here as after. */
  function headNote(records) {
    const times = records.map((r) => Date.parse(r.latest_time)).filter(Number.isFinite);
    return `Daily mean flows ranked against the same day in past years. Latest readings${times.length ? ` to ${timeWords(Math.max(...times))}` : ""} are in the gages' cards.`;
  }

  /* Why a gage that is in the file is not on the tab, as { title, text }, or null for an unknown id. The gage's flow has
     stopped; its stage often has not, and the file then has that reading. */
  function whyAbsent(id) {
    const r = quiet.get(id);
    if (!r) return null;
    return {
      title: `${r.name || r.id} has sent no flow${ui.isMissing(r.flow_date) ? " lately" : ` since ${ui.dateText(r.flow_date)}`}, so it is not on the map.`,
      text: ui.isMissing(r.latest_stage_ft) ? "" : `It still reports its stage: ${ui.withUnit(r.latest_stage_ft, "ft")}, ${timeWords(Date.parse(r.latest_time))}.`,
    };
  }

  const config = {
    whyAbsent,
    refill,
    id: "streamflow",
    title: "Streamflow",
    sentence: null, // made at mount (see BLANKS)
    dateLabel: "Readings of",
    meta: null, // made at mount: what the map shows, and how new the latest readings are (headNote)
    noun: { one: "streamgage", many: "streamgages", short: "gages" },
    loadingText: "Loading streamgage readings",
    help: HELP,
    mapLabel: "Map of active streamgages. Symbol shape and color show the flow condition. Every gage on the map is also in the table below.",
    mapCaption: (date) => [`Each active streamgage in and near Missouri, drawn by how its flow${date ? ` on ${atlas.longDate(date)}` : ""} compares with flows on the same day in past years. ${ui.otherDays(gages, date, "table")}` +
      "Down triangles are below normal and up triangles above; a doubled triangle is much below or much above, a circle is normal and a diamond has no rank. " +
      "The colors repeat the shapes. ",
      atlas.el("span", { class: "sf-callout-words" }, "Four gages on the Missouri and Mississippi rivers carry their readings; the flow record at New Madrid starts in 2016. "),
      `Hover a gage for its name; clicking chooses it and never moves or zooms the map. Source: ${SOURCE}. State line: U.S. Census Bureau.`],
    tableCaption: "The same streamgages as the map, one row each, with the look-backs to a year ago (each column's date is in its header). Choose a row to mark it on the map and see its details; \"Download table (CSV)\" saves the rows shown. Source: U.S. Geological Survey.",
    key: {
      title: "Key: streamflow compared with normal",
      caption: "Active streamgages in Missouri by flow condition, and gages on the map in other states",
      classes: KEY_CLASSES,
      classOf: (r) => ui.flowScale.of(r.percentile_class).name,
      split: true,
      note: (date) => `Daily mean flow for ${ui.dateText(date)} compared with flows on the same day in past years; a gage whose newest value is a single reading is not ranked. Source: ${SOURCE}.`,
    },
    caption: "Active streamgages: flow, condition and lookbacks",
    tableTitle: "Every streamgage, latest flow back to a year ago",
    detailsFirst: true,
    longTable: true,
    hint: "Click a gage on the map or in the table to see it here.",
    filters: [
      {
        key: "condition", label: "Flow condition", allLabel: "All conditions",
        value: (r) => (conditionRank(r) === null ? null : r.percentile_class), missingLabel: "Not ranked",
        order: (value) => ui.flowScale.classes.findIndex((c) => c.name === value),
      },
      { key: "basin", label: "River basin", allLabel: "All river basins", value: (r) => r.river_basin, missingLabel: "River basin not available" },
      { key: "county", label: "County", allLabel: "All counties", value: (r) => r.county, missingLabel: "County not available" },
    ],
    search: { label: "Search by gage name, county or ID", hint: "For example, Boone or 06934000.", text: (r) => `${r.name} ${r.county || ""} ${r.id}` },
    columns: columnsFor([], null),
    sort: { key: "name", dir: "ascending" },
    details,
    reading: (r) => `${flowLabel(r)}: ${flowOn(r)}. ${rankSentence(r)}`,
    askNext: [
      { question: "Are groundwater levels rising or falling?", plate: 5 },
      { question: "Is the drought spreading or easing?", plate: 6 },
      { question: "How full are the lakes?", plate: 2 },
      { question: "What water facts are near one point in Missouri?", plate: 7 },
    ],
    foot: ["Flow readings. Source: U.S. Geological Survey.", "Missing values read \"not available\", never zero."],
    buildLayer: (map, records, onSelect) => {
      chooseGage = onSelect;
      const layer = ui.pointLayer(map, records, {
        id: (r) => r.id,
        latlng: latlngOfRecord,
        icon: (r, selected) => {
          const c = ui.flowScale.of(r.percentile_class);
          return ui.symbol(c.shape, c.color, { size: 16, selected });
        },
        title: (r) => r.name,
        // The chosen gage is also named on the map, so it can be found
        // without its color (a callout gage is named by its callout already).
        label: (r) => (isCallout(r) ? null : r.name),
        // Rarer, more extreme readings sit on top where gages crowd together
        // (the same order as the Overview), and a callout's gage on all of
        // them, so the middle of its ring is its own.
        zIndex: (r) => (isCallout(r) ? 1000 : [300, 200, 0, 200, 300][conditionRank(r)] ?? -100),
        popup: (r) => {
          const c = ui.flowScale.of(r.percentile_class);
          return ui.popupHtml({
            name: r.name,
            status: `${ui.symbol(c.shape, c.color, { size: 16 })}<span>${esc(c.name)}${ui.isMissing(r.percentile) ? "" : ` (${esc(ui.rankWords(r.percentile))})`}</span>`,
            facts: [[flowWords(r).replace(/^./, (ch) => ch.toUpperCase()), ui.withUnit(r.flow_cfs, "cfs")], ["Date", ui.dateText(r.flow_date)], ["County", r.county]],
          });
        },
        onSelect,
      });
      // The callouts follow the filters: when the map hides a gage, its callout goes too.
      const show = layer.show;
      layer.show = (ids) => { show(ids); showCallouts(ids); };
      return layer;
    },
    afterLayer: (map, layer, records) => drawCallouts(map, records),
  };

  window.Hub = window.Hub || {};
  window.Hub.views = window.Hub.views || {};
  window.Hub.views.streamflow = {
    id: "streamflow",
    label: "Streamflow",
    mount(container, params) {
      plateNo = atlas.plateNo("streamflow") || 4;
      sentence = sentenceBlanks("streamflow", BLANKS);
      config.sentence = ["Showing streamgages with ", sentence.blank("condition"), " in ", sentence.blank("basin"),
        " and ", sentence.blank("county"), sentence.search, "."];
      config.meta = atlas.el("span", { class: "sf-newest" }, headNote([]));
      config.reload = () => loadData(container);
      explorer = ui.explorer(container, config);
      tableUnderMap(container, explorer);
      explorer.params(params);
      loadData(container);
    },
    update(params) {
      if (explorer) explorer.params(params);
    },
    shown() {
      if (explorer) explorer.shown();
    },
  };
})();
