/*
  Lake groups (#/groups), in the State water atlas's form (the
  language of the approved V2 plates; V2 did not draw this plate, so it
  takes Lakes' parts): how full the lakes are statewide, by river basin
  and by Corps of Engineers district. "Statewide" has two groups: "Lakes in
  Missouri" (missouri_only, lakes whose dam is inside the state, the one the
  answer uses) and "Lakes in and near Missouri" (all 15 lakes, with
  Bull Shoals and Norfork, whose dams are in another state).

  The plate:
    - the head: "Lake groups in and near Missouri, <data date>",
      and a sentence whose underlined words are its controls: "Showing [all
      13 lake groups], today and [a year ago]." The first picks the kind of
      group, the second the earlier reading every bar is compared with.
    - Figure 1, the bars: one per group, under a ruled heading per kind,
      each the group's percent full today drawn as a gauge laid on its side
      (filled with water in its class color, fine water lines, an inked
      edge) on one scale from 0 to 100 percent, with a hollow dot for the
      earlier reading and both numbers written beside it. Each bar is a
      button that chooses its group.
    - the rail: the answer; the ruled key counting the groups shown in each
      class; the chosen group's card with its six readings (the look-back
      ruler Lakes uses, window.HubLakes) and its member lakes, each a link
      to it on Lakes (#/lakes?id=...); Ask next.
    - under them: the table of the same groups, latest back to a year ago,
      each look-back's date in its column header, with its CSV; the notes
      and sources; the plate's foot.
  Choosing a group in the bars or the table chooses it in both. A link such
  as #/groups?id=<group_id> opens the plate with that group chosen.

  A group's percent full adds up the water stored in its lakes and their
  capacity first, then divides, so large lakes count more than small ones.
  A missing value says "not available", never zero.

  The last group, the Upper Missouri River reservoirs, is read differently:
  its lakes are outside Missouri and on no other view, so their names are not
  links and the group carries their readings itself (g.reservoirs). Its
  percent is of the 56.1 million acre-feet the Corps plans around, and it is
  given only when all six reservoirs report. It is dated by its own day
  (g.as_of), usually the day before the other groups': the Corps posts the
  six storages after the hub's morning run. So nothing on this page may call
  its latest reading "today's" unless the two days are the same (ownDay).
  The same goes for any group whose as_of is before the page's day
  (olderTotals): its lakes' newest readings are late, or its last total was
  kept because too many of its lakes did not answer (kept: true). The page's
  own day is the lakes file's: the day most lakes' latest readings are from,
  and the day every group's look-backs count back from, kept totals and the
  Upper Missouri aside.

  Data: lake_groups.json, and lakes.geojson for the member lake list
  (docs/DATA_CONTRACT.md).
*/
"use strict";

(function () {
  const ui = window.HubUI;
  const atlas = window.HubAtlas;
  const lakes = window.HubLakes; // the lake drawings shared with Lakes (js/views/lakes.js)
  const esc = (text) => escapeHtml(text);
  const NA = ui.NA;
  const isMissing = ui.isMissing;
  const INK = "#1F2F45"; // the map symbols' outline (tokens.css --at-symbol-ink), for SVG markup
  const PATTERN = "lg-water";

  const UPPER = "Upper Missouri River";
  const TYPES = ["Statewide", "River basin", "Corps district", UPPER];
  const TYPE_TITLES = { Statewide: "Statewide", "River basin": "River basins", "Corps district": "Corps of Engineers districts", [UPPER]: "Missouri River, upstream of Missouri" };
  const COMPARE_WORDS = { "1wk": "a week ago", "1mo": "a month ago", "3mo": "three months ago", "6mo": "six months ago", "1yr": "a year ago" };
  const lookbackOf = (key) => ui.LOOKBACKS.find((lb) => lb.key === key);

  const STALE_WORDS = "These readings are more than 2 days old.";
  const HELP = "A group's percent full adds up the water stored in its lakes and their capacity first, then divides, so large lakes count more than small ones.";

  const NO_CHOICE = ui.emptyHtml("No group chosen.", "Choose a group's bar or its name in the table to see its six readings and list its lakes. Each lake links to its card on the Lakes tab.");

  const USUAL = { type: "", compare: "1yr" };   // the sentence's two choices until another is made
  const state = {
    groups: [], lakes: new Map(), ...USUAL, selected: null, pending: null, ready: false,
    dataDate: null, lakesDate: null, publisher: null, failed: false, keyTop: null, mouseTop: null, clickChose: false,
  };
  let el = {};
  let tbl = null;

  const plateNo = () => atlas.plateNo("groups") || 3;
  const pct1 = (v) => (isMissing(v) ? NA : Number(v).toFixed(1));
  const compareDate = (from) => ui.lookbackDate(from, lookbackOf(state.compare));
  const countsFrom = (g) => lakes.countsFrom(g, state.dataDate);
  const shown = () => state.groups.filter((g) => !state.type || g.group_type === state.type);

  const { listWords } = lakes;

  /* Group names are plural ("Lakes in Missouri", "Kansas City District
     (NWK) lakes"), except a district or basin named alone. */
  const verb = (name) => (/lakes\b/i.test(String(name)) ? "are" : "is");

  /* The Upper Missouri River group carries its own reservoirs' readings. */
  const isUpper = (g) => Array.isArray(g.reservoirs);
  const reportingWords = (g) => `${g.lakes_counted} of ${g.lakes_total} reservoirs reporting`;
  const allReport = (g) => g.lakes_counted === g.lakes_total;
  /* The storage its percent is of, known even on a day with no percent. */
  const baseOf = (g) => g.reservoirs.reduce((sum, r) => sum + r.base_af, 0);
  const isStale = (g) => isUpper(g) && g.reservoirs.some((r) => r.data_status === "Stale");
  const staleHtml = (g) => (isStale(g) ? ` ${ui.statusHtml("Stale")}` : "");
  /* 44,803,000 acre-feet as "44.8 million acre-feet". */
  const millionAcreFeet = (v) => (isMissing(v) ? NA : `${(v / 1e6).toFixed(1)} million acre-feet`);

  /* The Upper Missouri River group, when it is shown and its readings are of
     another day than the other groups'; else null. */
  const ownDay = () => shown().find((g) => isUpper(g) && g.as_of && g.as_of !== state.dataDate) || null;
  /* A sentence saying so, for the captions, the CSV and screen readers. */
  const ownDayWords = (g) => `The Upper Missouri River group's latest readings are from ${atlas.longDate(g.as_of)}, and its earlier ones count back from that day.`;
  /* The other groups shown whose latest readings are from before the page's day. */
  const olderTotals = () => shown().filter((g) => !isUpper(g) && lakes.isOlder(g, state.dataDate));
  /* "Totals from an earlier day: Lakes in Missouri, December 29, 2026; ..."
     for totals kept from an earlier run, "Latest readings from an earlier day:
     ..." for the other late groups, or "". */
  function olderWords(groups) {
    const list = (some) => some.map((g) => `${g.name}, ${atlas.longDate(g.as_of)}`).join("; ");
    const kept = groups.filter((g) => g.kept);
    const late = groups.filter((g) => !g.kept);
    return [
      kept.length ? `Totals from an earlier day: ${list(kept)}. No newer total is available, and their earlier readings count back from that day.` : "",
      late.length ? `Latest readings from an earlier day: ${list(late)}.` : "",
    ].filter(Boolean).join(" ");
  }
  /* "are 83.8 percent full", or "were 83.8 percent full on December 29, 2026" for an older total. */
  const fullWords = (g) => (lakes.isOlder(g, state.dataDate) ? `were ${pct1(g.pct_full)} percent full on ${atlas.longDate(g.as_of)}` : `${verb(g.name)} ${pct1(g.pct_full)} percent full`);

  /* The day the bars are drawn for, its name, and the day the dots count back
     from: the page's day, "Today", unless every group shown is from one other
     day (the Upper Missouri River group alone, or the statewide totals when
     both were kept). except: the Upper Missouri River group when its day is
     another than that, or null. */
  function shownDay() {
    const own = ownDay();
    const older = own ? [own, ...olderTotals()] : olderTotals();
    const dated = shown().filter((g) => !isMissing(g.as_of));
    const first = dated[0];
    const together = first && dated.every((g) => older.includes(g) && g.as_of === first.as_of && countsFrom(g) === countsFrom(first));
    return together
      ? { date: first.as_of, from: countsFrom(first), word: "Latest", except: null }
      : { date: state.dataDate, from: state.dataDate, word: "Today", except: own };
  }

  /* A short bar in a class color with water lines and an inked edge: the
     key's symbol for a class (the bars are drawn the same way). */
  function barSymbol(value) {
    if (isMissing(value)) {
      return `<svg width="26" height="14" viewBox="0 0 26 14" aria-hidden="true" focusable="false"><rect x="0.7" y="2.7" width="24.6" height="8.6" style="fill:var(--panel)" stroke="${INK}" stroke-width="1.3" stroke-dasharray="3 2"/></svg>`;
    }
    const color = ui.lakeScale.color(value);
    return `<svg width="26" height="14" viewBox="0 0 26 14" aria-hidden="true" focusable="false">` +
      `<rect x="0.7" y="2.7" width="24.6" height="8.6" fill="${color}"/><rect x="0.7" y="2.7" width="24.6" height="8.6" fill="url(#${PATTERN})"/>` +
      `<rect x="0.7" y="2.7" width="24.6" height="8.6" fill="none" stroke="${INK}" stroke-width="1.3"/></svg>`;
  }

  /* A look-back column's title: "1 wk ago (Dec 24)". While that day is in the
     year before (a year ago always is), its date goes on a second line with the
     year, so the table is no wider in January than in December and Water stored
     stays in view. */
  function lookbackTitle(lb, date) {
    const when = ui.lookbackDate(date, lb);
    const lastYear = when && when.slice(0, 4) !== String(date).slice(0, 4);
    return lastYear ? { label: lb.short, sub: `(${ui.shortDate(when, date)})` } : { label: ui.lookbackHeader(lb, date) };
  }

  /* The table columns. Look-back headers carry their dates, so they are
     built once the file's data date is known. */
  function columnsFor(date) {
    return [
      { key: "name", label: "Group", type: "text" },
      { key: "group_type", label: "Type", type: "text", value: (g) => TYPES.indexOf(g.group_type), text: (g) => g.group_type || NA },
      { key: "pct_full", label: "Latest", csvLabel: "Percent full, latest (%)", type: "number", text: (g) => ui.percent(g.pct_full), html: (g) => ui.textHtml(ui.percent(g.pct_full)) + staleHtml(g) },
      ...ui.LOOKBACKS.map((lb) => ({
        key: `lb_${lb.key}`, ...lookbackTitle(lb, date), type: "number", text: (g) => ui.percent(g[`lb_${lb.key}`]),
        csvLabel: `Percent full, ${lb.label} (${ui.lookbackDate(date, lb) || "date not available"}) (%)`,
      })),
      // On two lines, so the column keeps its width and its figures stay in view at 1440.
      { key: "storage_af", label: "Water stored (acre-ft)", sub: "in conservation pools", csvLabel: "Water stored in conservation pools (acre-ft)", type: "number", text: (g) => ui.number(g.storage_af, 0) },
      { key: "capacity_af", label: "Capacity (acre-ft)", type: "number", text: (g) => ui.number(g.capacity_af, 0) },
      { key: "lakes_counted", label: "Lakes counted", type: "number", text: (g) => (isMissing(g.lakes_counted) ? NA : `${g.lakes_counted} of ${g.lakes_total}`) },
      { key: "lakes_total", label: "Lakes in the group", type: "number", csvOnly: true },
      { key: "as_of", label: "As of", type: "date" },
      { key: "note", label: "Note", type: "text", csvOnly: true, value: (g) => (isUpper(g) ? upperCsvNote(g) : olderWords(olderTotals().filter((x) => x === g)) || null) },
    ];
  }

  /* What the Upper Missouri River group's numbers mean, for its row in the
     CSV, which has none of the page's notes. */
  function upperCsvNote(g) {
    const words = [`Water stored is all the water behind the six dams. Percent full is the water stored as a percent of ${millionAcreFeet(baseOf(g))}, the base of the Corps' annual flood control and multiple use zone, also given here as the capacity. The lakes can hold more.`];
    if (g.as_of && g.as_of !== state.dataDate) words.push(ownDayWords(g));
    if (isStale(g)) words.push(STALE_WORDS);
    return words.join(" ");
  }

  // ---- The plate's frame ----------------------------------------------------------------

  /* Write the plate: the head, the bars and the rail, the table, the notes
     and the foot, each waiting for its data in its final shape. */
  function frame(container) {
    const no = plateNo();
    container.innerHTML = `${lakes.waterDefs(PATTERN)}
      <div class="hub-view at-plate lg-plate" aria-busy="true">
        <div data-lg-slot="head"></div>
        <div class="at-body lg-body">
          <div class="lg-main"><div data-lg-slot="bars"></div></div>
          <div class="at-rail lg-rail">
            <section class="lg-answer" aria-labelledby="groups-answer-title">
              <h3 class="visually-hidden" id="groups-answer-title">In short</h3>
              <div class="lg-answer__body"><p class="hub-lead hub-lead--loading">Loading lake groups</p></div>
            </section>
            <section class="lg-keybox" aria-labelledby="groups-key-title">
              <h3 class="at-rh" id="groups-key-title">Key: percent full</h3>
              <div class="lg-key"></div>
            </section>
            <section class="hub-details lg-chosen" aria-labelledby="groups-details-title">
              <h3 class="at-rh" id="groups-details-title" tabindex="-1">Chosen group</h3>
              <div class="hub-details__body">${NO_CHOICE}</div>
            </section>
            <section class="lg-next" aria-labelledby="groups-next-title">
              <h3 class="at-rh" id="groups-next-title">Ask next</h3>
              <div data-lg-slot="next"></div>
            </section>
          </div>
        </div>
        <section class="at-section hub-tablebox" aria-labelledby="groups-table-title">
          <h3 class="at-section__title" id="groups-table-title">Every lake group, latest back to a year ago</h3>
          <div data-lg-slot="table"></div>
        </section>
        <section class="at-section hub-notes" aria-labelledby="groups-notes-title">
          <h3 class="at-section__title" id="groups-notes-title">Notes and sources</h3>
          <div class="hub-notes__body">
            <p class="hub-asof"><span class="hub-skeleton hub-skeleton--inline" style="width:min(26rem, 80%)"></span></p>
            <p class="hub-help">${esc(HELP)}</p>
          </div>
        </section>
        <div class="at-foot"><p></p><p>The hub describes water; it does not rate or approve any water use.</p></div>
      </div>`;
    const slot = (name) => container.querySelector(`[data-lg-slot="${name}"]`);

    // The head: the sentence's blanks arrive with the data.
    const head = atlas.plateHead({
      no, title: "Lake groups in and near Missouri", id: "groups", dateLabel: "Readings of",
      sentence: [atlas.el("span", { class: "at-skeleton", style: "width:min(24rem, 60%)" })],
      meta: atlas.el("span", { class: "lg-meta" }, atlas.el("span", { class: "at-skeleton", style: "width:14rem" })),
    });
    slot("head").replaceWith(head);

    // Figure 1: the bars, with how to read them above.
    const legend = atlas.el("ul", { class: "lg-legend", "aria-label": "How to read the bars" });
    const bars = atlas.el("div", { class: "lg-bars is-loading" });
    bars.innerHTML = ui.loadingHtml("Loading", 3);
    const barsFigure = atlas.figure({ plate: no, title: "Percent full by group.", caption: "Loading.", body: [legend, bars] });
    barsFigure.classList.add("lg-barsfig");
    slot("bars").replaceWith(barsFigure);

    // Figure 3 (2 until a group is chosen): the table.
    const tableSlot = atlas.el("div", { class: "hub-table-slot" });
    tableSlot.innerHTML = ui.loadingHtml("Loading lake groups", 4, "hub-loading--groups-table");
    const tableFigure = atlas.figure({
      plate: no,
      caption: tableCaption(),
      body: tableSlot,
    });
    slot("table").replaceWith(tableFigure);
    slot("next").replaceWith(atlas.askNext(askItems()));

    el = {
      root: container,
      view: container.querySelector(".hub-view"),
      head,
      legend,
      bars,
      barsFigure,
      answer: container.querySelector(".lg-answer__body"),
      key: container.querySelector(".lg-key"),
      detailsTitle: container.querySelector("#groups-details-title"),
      details: container.querySelector(".lg-chosen .hub-details__body"),
      next: container.querySelector(".lg-next"),
      tableSlot,
      tableFigure,
      notes: container.querySelector(".hub-notes__body"),
      foot: container.querySelector(".at-foot > p"),
    };
    drawKey([]);
    // Noted on the way down, before the bars and the table act on the click.
    container.addEventListener("click", (event) => {
      // The first click of a double click may have scrolled the page (showChoice), so the next one
      // falls on another bar, row or link. The visitor chose what the first one was on.
      if (event.detail > 1 && state.clickChose) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      state.clickChose = false;
      state.keyTop = ui.keyboardTop(event);
      // Where the row or bar pressed is in the window, so a way back puts it there again (showChoice).
      const pressed = event.target.closest("tr[data-id], .lg-bar");
      state.mouseTop = pressed ? (pressed.querySelector("button[data-id]") || pressed).getBoundingClientRect().top : null;
    }, true);
    // A click on a bar chooses its group.
    el.bars.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-id]");
      if (button) select(button.dataset.id, "chart");
    });
  }

  function tableCaption() {
    const own = ownDay();
    return ["The same groups as the bars, one row each. Choose a row to see the group's six readings and its lakes; \"Download table (CSV)\" saves the rows shown.",
      shown().some(isUpper) ? "For the Upper Missouri River reservoirs, water stored is all the water behind the dams." : "",
      own ? ownDayWords(own) : "", olderWords(olderTotals())].filter(Boolean).join(" ");
  }

  // ---- The sentence ----------------------------------------------------------------------

  /* "all 13 lake groups", "the 7 river basins". */
  function typeWords(type) {
    const n = state.groups.filter((g) => !type || g.group_type === type).length;
    if (!type) return n === 1 ? "the one lake group" : `all ${n} lake groups`;
    const one = { Statewide: "statewide total", "River basin": "river basin", "Corps district": "Corps district", [UPPER]: "Upper Missouri River group" }[type] || String(type).toLowerCase();
    const many = { Statewide: "statewide totals", "River basin": "river basins", "Corps district": "Corps districts", [UPPER]: "Upper Missouri River groups" }[type] || `${one} groups`;
    return n === 1 ? `the one ${one}` : `the ${n} ${many}`;
  }

  function buildSentence() {
    const present = TYPES.filter((t) => state.groups.some((g) => g.group_type === t));
    const type = atlas.blank({
      id: "groups-blank-type", label: "Groups shown", value: state.type,
      options: [{ value: "", label: typeWords("") }, ...present.map((t) => ({ value: t, label: typeWords(t) }))],
      onChange: (value) => applyType(value),
    });
    const compare = atlas.blank({
      id: "groups-blank-compare", label: "Earlier reading", value: state.compare,
      options: ui.LOOKBACKS.map((lb) => ({ value: lb.key, label: COMPARE_WORDS[lb.key] || lb.label })),
      onChange: (value) => applyCompare(value),
    });
    el.now = atlas.el("span", {});
    const sentence = el.root.querySelector("#groups-sentence");
    if (sentence) sentence.replaceChildren("Showing ", type, ", ", el.now, " and ", compare, ".");
    el.blanks = { type, compare };
  }

  /* The words that depend on which groups are shown: "today" in the
     sentence, the legend and the two captions. */
  function drawWords() {
    el.now.textContent = shownDay().word === "Today" ? "today" : "latest reading";
    drawLegend();
    atlas.caption(el.barsFigure, barsCaption());
    atlas.caption(el.tableFigure, tableCaption());
  }

  // ---- Figure 1: the bars ------------------------------------------------------------------

  function drawLegend() {
    const day = shownDay();
    const now = atlas.longDate(day.date);
    const then = atlas.longDate(compareDate(day.from));
    const own = day.except;
    el.legend.innerHTML = `
      <li><span class="lg-legend__bar" aria-hidden="true"></span>${day.word}${now ? `, ${esc(now)}` : ""}</li>
      <li><span class="lg-legend__dot" aria-hidden="true"></span>${esc(COMPARE_WORDS[state.compare].replace(/^./, (c) => c.toUpperCase()))}${then ? `, ${esc(then)}` : ""}</li>
      <li>Every bar runs from 0 to 100 percent full</li>
      ${own ? `<li>Upper Missouri River: ${esc(atlas.longDate(own.as_of))} and ${esc(atlas.longDate(compareDate(own.as_of)))}</li>` : ""}`;
  }

  /* One group's bar: a button with its name, the gauge on its side and its numbers. */
  function barRow(g) {
    const now = g.pct_full;
    const then = g[`lb_${state.compare}`];
    const at = (v) => Math.max(0, Math.min(100, v)).toFixed(2);
    const fill = isMissing(now) ? "" : `<i class="lg-bar__fill" style="width:${at(now)}%;background-color:${ui.lakeScale.color(now)}"></i>`;
    const dot = isMissing(then) ? "" : `<i class="lg-bar__then" style="left:${at(then)}%"></i>`;
    const ticks = [25, 50, 75].map((v) => `<i class="lg-bar__tick" style="left:${v}%"></i>`).join("");
    const measure = isUpper(g) ? `percent of ${millionAcreFeet(baseOf(g))}` : "percent full";
    const words = `${isMissing(now) ? `${measure} ${NA}` : `${pct1(now)} ${measure}`}; ${COMPARE_WORDS[state.compare]} ${isMissing(then) ? NA : `${pct1(then)} percent`}`;
    return `<li><button type="button" class="lg-bar" data-id="${esc(g.id)}" aria-pressed="${g.id === state.selected}">
        <span class="lg-bar__name">${esc(g.name)}</span>
        <span class="lg-bar__track" aria-hidden="true">${ticks}${fill}${dot}</span>
        <span class="lg-bar__value"><strong>${ui.textHtml(ui.percent(now))}</strong><span class="lg-bar__then-words">${esc(COMPARE_WORDS[state.compare])} ${ui.textHtml(ui.percent(then))}</span></span>
        <span class="visually-hidden">${esc(words)}</span>
      </button></li>`;
  }

  /* Under the Upper Missouri heading: which lakes these are (by their dams, as
     the Corps calls them), why the group is here, what its bar and dot measure,
     and their day when it is not the other groups'. */
  function upperNote(g) {
    const dams = listWords(g.reservoirs.map((r) => r.dam_name.replace(/ Dam$/, "")));
    const words = [`The Corps' six reservoirs on the Missouri River upstream of Missouri, by their dams: ${dams}.`, "These lakes are outside Missouri. Their storage and releases affect the Missouri River's flow in Missouri."];
    const basis = `as a percent of ${millionAcreFeet(baseOf(g))}, the base of the Corps' annual flood control and multiple use zone`;
    if (isMissing(g.pct_full)) {
      words.push(`${reportingWords(g)}, so there is no latest percent.`);
      if (!isMissing(g[`lb_${state.compare}`])) words.push(`The dot is for an earlier day when all six reported, ${basis}.`);
    } else {
      words.push(`The bar shows their water ${basis}.`);
    }
    if (g.as_of && g.as_of !== state.dataDate) words.push(`Latest readings: ${atlas.longDate(g.as_of)}.`);
    return `<p class="lg-kind__note">${esc(words.join(" "))}${staleHtml(g)}</p>`;
  }

  /* The bars under a ruled heading per kind of group, fullest first, on one 0 to 100 percent scale. */
  function drawBars() {
    const groups = shown();
    el.bars.classList.remove("is-loading");
    if (!groups.length) {
      el.bars.innerHTML = ui.emptyHtml("No groups to show.", "Choose \"all lake groups\" in the sentence above to see every group.");
      return;
    }
    const axis = `<div class="lg-axis" aria-hidden="true"><span></span><span class="lg-axis__scale">${[0, 25, 50, 75, 100].map((v) => `<i style="left:${v}%">${v}%</i>`).join("")}</span><span></span></div>`;
    el.bars.innerHTML = axis + TYPES.filter((t) => groups.some((g) => g.group_type === t)).map((type) => {
      const rows = groups.filter((g) => g.group_type === type)
        .sort((a, b) => (isMissing(a.pct_full) ? 1 : 0) - (isMissing(b.pct_full) ? 1 : 0) || (b.pct_full || 0) - (a.pct_full || 0) || a.name.localeCompare(b.name))
        .map(barRow).join("");
      const upper = type === UPPER ? groups.find(isUpper) : null;
      const older = olderWords(olderTotals().filter((g) => g.group_type === type));
      return `<h3 class="lg-kind">${esc(TYPE_TITLES[type] || type)}</h3>${upper ? upperNote(upper) : ""}${older ? `<p class="lg-kind__note">${esc(older)}</p>` : ""}<ul class="lg-bars__list">${rows}</ul>`;
    }).join("");
  }

  function barsCaption() {
    const day = shownDay();
    const now = atlas.longDate(day.date);
    const then = atlas.longDate(compareDate(day.from));
    const own = day.except;
    return `Each group's percent full ${now ? `on ${now}` : "today"} (the bar) and ${COMPARE_WORDS[state.compare]}${then ? `, on ${then}` : ""} (the hollow dot), ` +
      `on one scale from 0 to 100 percent, fullest first within each kind. ${own ? `${ownDayWords(own)} ` : ""}${olderTotals().length ? "A line under a heading names the groups whose readings are from an earlier day. " : ""}A bar is filled in its class's color from the key; its length and numbers say the same. ` +
      `Choose a bar to see the group's six readings and its lakes. Source: ${state.publisher || NA}.`;
  }

  // ---- The rail: the answer and the key ----------------------------------------------------------

  /* The answer: Lakes in Missouri, the lakes it leaves out, the statewide
     group with the lakes over the line, and the lowest river basin, all from
     the files. */
  function drawAnswer() {
    const inMissouri = state.groups.find((g) => g.id === "missouri_only") || null;
    const allLakes = state.groups.find((g) => g.id === "statewide") || state.groups.find((g) => g.group_type === "Statewide" && g !== inMissouri) || null;
    const lead = inMissouri || allLakes;
    if (!lead) {
      el.answer.innerHTML = `<p class="hub-lead">The statewide lake totals are not available.</p>`;
      return;
    }
    const more = [lakes.keptWords(lead), lakes.notCountedWords(lead, state.lakes)].filter(Boolean);
    if (inMissouri && allLakes && !isMissing(allLakes.pct_full)) {
      const extra = !isMissing(allLakes.lakes_total) && !isMissing(inMissouri.lakes_total) ? allLakes.lakes_total - inMissouri.lakes_total : null;
      more.push(`${allLakes.name}${extra ? `, which add${extra === 1 ? "s the lake whose dam is" : ` the ${extra} lakes whose dams are`} in another state,` : ""} ${fullWords(allLakes)}.`);
    }
    const basins = state.groups.filter((g) => g.group_type === "River basin" && !isMissing(g.pct_full));
    if (basins.length) {
      const low = basins.reduce((a, b) => (b.pct_full < a.pct_full ? b : a));
      const full = basins.filter((g) => g.pct_full >= 99.95).length;
      more.push(`Of the ${basins.length} river basins with a reading, ${low.name} is lowest, at ${pct1(low.pct_full)} percent${full ? `; ${full === 1 ? "one is" : `${full} are`} at 100.0 percent` : ""}.`);
    }
    const older = lakes.isOlder(lead, state.dataDate);
    el.answer.innerHTML = `<p class="hub-lead">${esc(lead.name)} ${older ? "were" : verb(lead.name)} <b>${isMissing(lead.pct_full) ? NA : `${pct1(lead.pct_full)} percent`}</b> full${older ? ` on ${esc(atlas.longDate(lead.as_of))}` : ""}.</p>
      ${more.length ? `<p class="lk-answer-more">${esc(more.join(" "))}</p>` : ""}`;
  }

  /* The key: the groups shown in each class, by their latest percent full. With no groups loaded there is nothing to
     count: undefined draws a gray bar while they load, and null reads "not available" when they could not be had. */
  function drawKey(groups) {
    const loaded = state.ready || groups.length > 0;
    const unknown = state.failed ? null : undefined;
    const count = (pred) => (loaded ? groups.filter(pred).length : unknown);
    const items = [
      ...ui.lakeScale.bins.map((b, i) => ({ id: `b${i}`, symbol: barSymbol(b.sample), words: b.label, count: count((g) => ui.lakeScale.bin(g.pct_full) === b) })),
      { id: "na", symbol: barSymbol(null), words: "Percent full not available", detail: "no lake in the group has a reading", count: count((g) => isMissing(g.pct_full)) },
    ];
    const day = shownDay();
    const own = day.except;
    const when = day.date ? `${atlas.longDate(day.date)}${own ? ` (Upper Missouri River: ${atlas.longDate(own.as_of)})` : ""}` : null;
    // A group with some of its reservoirs missing has readings but no percent.
    if (groups.some((g) => isUpper(g) && isMissing(g.pct_full))) items[items.length - 1].detail = "no reading, or a reservoir is missing from the total";
    const overlap = state.type === UPPER ? "" : "A lake is counted in its statewide totals, its river basin and its Corps district, so the groups overlap. The Upper Missouri River reservoirs are in no other group.";
    const key = atlas.ruledKey(items, {
      title: `Lake groups${state.type ? " shown" : ""} in each class, by their latest percent full.`, countLabel: "Groups", total: { words: state.type ? "Shown" : "Total", count: loaded ? groups.length : unknown },
      note: `${when ? `Latest readings, ${when}. ` : ""}${overlap}`,
    });
    el.key.replaceChildren(key);
  }

  // ---- The chosen group ------------------------------------------------------------------------

  /* How many of a group's lakes are counted, and the water in their
     conservation pools: "3 of its 4 lakes have a percent full and are
     counted. Together their conservation pools hold 2,113,571 of 2,293,997
     acre-feet." Four groups have a single lake: "Its one lake's conservation
     pool holds 34,161 of 34,161 acre-feet." With no percent full it says so. */
  function groupWords(g) {
    const one = g.lakes_total === 1;
    const words = g.kept ? [lakes.keptWords(g)] : [];
    if (isMissing(g.lakes_counted)) words.push(`Lakes counted: ${NA}.`);
    else if (one && g.lakes_counted === 0) words.push("Its one lake has no percent full right now, so there is no total.");
    else if (!one) words.push(`${g.lakes_counted} of its ${g.lakes_total} lakes have a percent full and ${g.lakes_counted === 1 ? "is" : "are"} counted.`);
    if (!isMissing(g.storage_af) && !isMissing(g.capacity_af)) words.push(`${one ? "Its one lake's conservation pool holds" : "Together their conservation pools hold"} ${ui.number(g.storage_af, 0)} of ${ui.number(g.capacity_af, 0)} acre-feet.`);
    else words.push(`Water stored: ${NA}.`);
    return words.join(" ");
  }

  /* The chosen group's card (its words, its percent full large, its six
     readings as Figure 2) and its member lakes, each a link to Lakes. */
  function drawDetails(g) {
    if (isUpper(g)) { drawUpper(g); return; }
    const members = (g.members || []).map((lakeId) => state.lakes.get(String(lakeId)) || { lake_id: lakeId, lake_name: null });
    members.sort((a, b) => (b.cons_capacity_af || 0) - (a.cons_capacity_af || 0));
    el.detailsTitle.textContent = g.name;
    el.details.replaceChildren();

    const big = atlas.el("p", { class: "lk-card__big" });
    if (isMissing(g.pct_full)) big.append(atlas.el("span", { class: "lk-card__na" }, NA), atlas.el("small", {}, "percent full"));
    else big.append(`${pct1(g.pct_full)}%`, atlas.el("small", {}, `full, ${ui.shortDate(g.as_of || state.dataDate, state.dataDate)}`));
    const card = atlas.el("div", { class: "lk-card" }, atlas.el("div", { class: "lk-card__top" }, atlas.el("p", { class: "lk-card__words" }, groupWords(g)), big));
    addReadings(g, card);

    const lakeYearAgo = ui.dateText(ui.lookbackDate(state.lakesDate, lookbackOf("1yr")));
    // Each lake's capacity is set under its name, so the table fits the rail.
    const rows = members.map((m) => `<tr>
        <th scope="row"><a href="#/lakes?id=${encodeURIComponent(m.lake_id)}">${esc(m.lake_name || m.lake_id)}</a>
          <span class="lg-members__cap">${isMissing(m.cons_capacity_af) ? `capacity ${NA}` : `${esc(ui.number(m.cons_capacity_af, 0))} acre-ft`}</span></th>
        <td class="num${isMissing(m.pct_full) ? " na" : ""}">${ui.textHtml(ui.percent(m.pct_full))}</td>
        <td class="num${isMissing(m.lb_1yr) ? " na" : ""}">${ui.textHtml(ui.percent(m.lb_1yr))}</td>
      </tr>`).join("");
    el.details.insertAdjacentHTML("beforeend", members.length
      ? `<h4 class="lg-members__title" id="groups-members-cap">${members.length === 1 ? "Its one lake" : `Its lakes <span class="hub-caption-count">(${members.length} lakes, largest first)</span>`}</h4>
        <div class="hub-table-wrap hub-table-wrap--short lg-members" role="region" aria-labelledby="groups-members-cap" tabindex="0">
          <table class="hub-table hub-table--plain">
            <thead><tr><th scope="col"><span class="hub-th">Lake<span class="hub-th__sub">and its capacity</span></span></th><th scope="col" class="num"><span class="hub-th">Latest<span class="hub-th__sub">percent full</span></span></th><th scope="col" class="num"><span class="hub-th">1 yr ago<span class="hub-th__sub">${esc(lakeYearAgo)}</span></span></th></tr></thead>
            <tbody>${rows}</tbody>
          </table></div>
        <p class="hub-help">Choose a lake's name to see its card on the Lakes tab.</p>`
      : ui.emptyHtml("No member lakes listed.", "This group's lake list is not published."));
  }

  /* The look-back ruler for a group. Its words for screen readers say
     "percent full"; the Upper Missouri River group's percent is of a
     planning level, so its words say that instead. */
  function rulerOf(g, stops) {
    const ruler = lakes.lookbackRuler({ stops, name: g.name }).el;
    const spoken = isUpper(g) ? ruler.querySelector(".visually-hidden") : null;
    if (spoken) spoken.textContent = spoken.textContent.replace("percent full at", `percent of ${millionAcreFeet(baseOf(g))} at`).replaceAll("percent full", "percent");
    return ruler;
  }

  /* Finish a group's card with its six readings on the look-back ruler, and add it as a figure. */
  function addReadings(g, card) {
    const stops = lakes.groupStops(g, state.dataDate);
    const have = stops.filter((s) => !isMissing(s.value));
    if (have.length) card.append(rulerOf(g, stops));
    else card.append(atlas.el("p", { class: "lk-card__none" }, `Percent full is ${NA} at any of the six readings.`));
    const caption = [];
    if (have.length) {
      const top = Math.max(...have.map((s) => s.value));
      const low = Math.min(...have.map((s) => s.value));
      const lowAt = have.filter((s) => s.value === low).map((s) => s.words.toLowerCase());
      const among = have.length === stops.length ? "of the six" : `of the ${["", "one", "two", "three", "four", "five"][have.length]} readings shown`;
      caption.push(top === low ? `It read ${pct1(top)} percent at every reading shown.` : `Its lowest ${among} was ${pct1(low)} percent (${listWords(lowAt)}); its highest ${pct1(top)} percent.`);
      const missing = stops.filter((s) => isMissing(s.value));
      if (missing.length) caption.push(`Not available: ${listWords(missing.map((s) => s.words.toLowerCase()))}.`);
    }
    caption.push("The stops are evenly spaced, not to a time scale.");
    el.details.append(atlas.figure({ plate: plateNo(), title: `${g.name} at six readings.`, caption: caption.join(" "), body: card }));
  }

  /* The six Upper Missouri River reservoirs: the system's card, then each
     reservoir's storage, level and release beside the same day a year ago.
     The names are plain text: these lakes have no card on the Lakes tab. */
  function drawUpper(g) {
    const complete = allReport(g) && !isMissing(g.pct_full);
    const day = ui.dateText(g.as_of, { month: "long", day: "numeric" });
    const words = [];
    if (complete) {
      const gap = g.storage_af - g.capacity_af;
      words.push(`On ${day} the six reservoirs held ${millionAcreFeet(g.storage_af)}.`);
      words.push(`That is ${millionAcreFeet(Math.abs(gap))} ${gap < 0 ? "below" : "above"} ${millionAcreFeet(g.capacity_af)}, the base of the annual flood control and multiple use zone.`);
      words.push(isMissing(g.storage_1yr_af) ? `A total for a year earlier is ${NA}.` : `A year earlier they held ${millionAcreFeet(g.storage_1yr_af)}.`);
    } else {
      words.push(`${reportingWords(g)}.`);
      if (g.lakes_counted) words.push(`On ${day} those reporting held ${millionAcreFeet(g.storage_af)}. That is not the whole system, so it is not compared with a year ago or with the flood control zone.`);
      else words.push(`Water stored: ${NA}.`);
      // The pipeline keeps the look-backs from days when all six reported.
      if (ui.LOOKBACKS.some((lb) => !isMissing(g[`lb_${lb.key}`]))) words.push("The earlier percents are from days when all six reported.");
    }
    if (isStale(g)) words.push(STALE_WORDS);
    const big = atlas.el("p", { class: "lk-card__big" });
    const when = ui.shortDate(g.as_of || state.dataDate, state.dataDate);
    if (complete) big.append(`${pct1(g.pct_full)}%`, atlas.el("small", {}, `of ${(g.capacity_af / 1e6).toFixed(1)} million, ${when}`));
    else big.append(atlas.el("span", { class: "lk-card__na" }, NA), atlas.el("small", {}, "system total"));
    // On a line of its own, so it takes no width from the words beside it.
    if (isStale(g)) big.insertAdjacentHTML("beforeend", `<small>${staleHtml(g)}</small>`);
    const card = atlas.el("div", { class: "lk-card" }, atlas.el("div", { class: "lk-card__top" }, atlas.el("p", { class: "lk-card__words" }, words.join(" ")), big));
    el.detailsTitle.textContent = g.name;
    el.details.replaceChildren();
    addReadings(g, card);

    // The unit is in the row's name, so both columns fit the rail at every width.
    const cell = (value, digits) => `<td class="num${isMissing(value) ? " na" : ""}">${ui.textHtml(ui.number(value, digits))}</td>`;
    const line = (label, now, then, digits) => `<tr><th scope="row">${label}</th>${cell(now, digits)}${cell(then, digits)}</tr>`;
    const bodies = g.reservoirs.map((r) => `<tbody>
        <tr class="lg-reservoir"><th scope="rowgroup" colspan="3">${esc(r.lake_name)}<span class="lg-members__cap">${esc(`${r.dam_name}, ${r.place}`)}</span></th></tr>
        ${line("Storage, acre-ft", r.storage_af, r.storage_1yr_af, 0)}
        ${line("Level, ft", r.elev_ft, r.elev_1yr_ft, 2)}
        ${line("Release, cfs", r.outflow_cfs, r.outflow_1yr_cfs, 0)}
      </tbody>`).join("");
    el.details.insertAdjacentHTML("beforeend", `<h4 class="lg-members__title" id="groups-members-cap">Its reservoirs <span class="hub-caption-count">(${g.reservoirs.length}, upstream to downstream)</span></h4>
      <div class="hub-table-wrap lg-members lg-members--upper" role="region" aria-labelledby="groups-members-cap" tabindex="0">
        <table class="hub-table hub-table--plain">
          <thead><tr><th scope="col"><span class="hub-th">Reservoir</span></th><th scope="col" class="num"><span class="hub-th">Latest<span class="hub-th__sub">${esc(ui.dateText(g.as_of))}</span></span></th><th scope="col" class="num"><span class="hub-th">1 yr ago<span class="hub-th__sub">${esc(ui.dateText(g.date_1yr))}</span></span></th></tr></thead>
          ${bodies}
        </table></div>
      <p class="hub-help">Storage and level are read at midnight, as the day begins. Release is the average over the day before.</p>`);
  }

  /* Choose a group. from: "chart", "table" or "address". */
  function select(id, from) {
    const g = state.groups.find((x) => x.id === String(id));
    if (!g) {
      el.detailsTitle.textContent = "Chosen group";
      el.details.innerHTML = ui.emptyHtml(`No lake group has the ID "${id}".`, "The link may be out of date. Choose a group from the bars or the table.");
      return;
    }
    state.selected = g.id;
    for (const b of el.bars.querySelectorAll("button[data-id]")) b.setAttribute("aria-pressed", String(b.dataset.id === g.id));
    tbl.select(g.id, { scroll: from !== "table" });
    drawDetails(g);
    drawAskNext();
    if (from !== "address") writeAddress();
    showChoice(g, from);
  }

  /* No group chosen again. */
  function dropChoice() {
    state.selected = null;
    for (const b of el.bars.querySelectorAll("button[data-id]")) b.setAttribute("aria-pressed", "false");
    tbl.select(null);
    ui.wayBack(el.detailsTitle, null);
    el.detailsTitle.textContent = "Chosen group";
    el.details.innerHTML = NO_CHOICE;
    drawAskNext();
    atlas.renumber(document);
  }

  /* After a choice on the page: bring the chosen group's panel into the window and speak the reading. A
     keyboard choice also moves the focus to the panel, with a link back to the bar or the row (ui.wayBack).
     A mouse choice gets the same link, in sight, when it took the page away from what was clicked. */
  function showChoice(g, from) {
    const list = { chart: el.bars, table: el.tableSlot }[from];
    const button = () => list.querySelector(`button[data-id="${CSS.escape(g.id)}"]`) || list.querySelector("button[data-id]") || list.querySelector(".hub-empty");
    const where = from === "chart" ? "the bars" : "the table";
    const goes = list && state.keyTop !== null;
    ui.wayBack(el.detailsTitle, goes ? button : null, state.keyTop, `Back to ${where}`);
    if (!list) return;
    state.clickChose = !goes;
    if (!goes) {
      el.detailsTitle.scrollIntoView({ block: "nearest", behavior: "instant" });
      const now = button().getBoundingClientRect();
      if (state.mouseTop !== null && (now.top < 0 || now.bottom > window.innerHeight)) ui.wayBack(el.detailsTitle, button, state.mouseTop, `Back to ${where}`, { inSight: true });
    }
    ui.announce(`${g.name} selected. Percent full: ${ui.percent(g.pct_full)}, ${ui.dateText(g.as_of || state.dataDate)}. A year ago: ${ui.percent(g.lb_1yr)}. ` +
      `Its six readings and its lakes are in the panel with its name.${goes ? ` The next link goes back to ${where}.` : ""}`);
  }

  /* Show one kind of group (or all): the bars, the key and the table follow. */
  function applyType(type) {
    state.type = type;
    drawWords();
    drawBars();
    drawKey(shown());
    tbl.setRows(shown());
    tbl.select(state.selected);
    writeAddress();
    ui.announce(`Showing ${typeWords(type)}.`);
  }

  /* Compare every bar with another earlier reading. */
  function applyCompare(key) {
    if (!lookbackOf(key)) return;
    state.compare = key;
    drawWords();
    drawBars();
    writeAddress();
    const day = shownDay();
    const own = day.except;
    const then = atlas.longDate(compareDate(day.from));
    ui.announce(`The hollow dots show each group ${COMPARE_WORDS[key]}${then ? `, on ${then}` : ""}.${own ? ` ${ownDayWords(own)}` : ""}`);
  }

  // ---- The address ---------------------------------------------------------------------------

  /* The address says which kind of group is shown, which earlier reading it
     is compared with and which group is chosen; all groups and a year ago,
     the usual choices, are left out. */
  function writeAddress() {
    ui.setAddress("groups", { type: state.type, compare: state.compare === USUAL.compare ? null : state.compare, id: state.selected });
  }

  /* Show what an address asks for, then write all that is shown. An address
     that names neither choice leaves both, and the chosen group, as they are
     (the tab's own link), except when Back or Forward has returned to one the
     tab wrote (HubUI.wroteAddress). Unknown values are ignored. */
  function takeAddress(params) {
    const asked = { type: ui.param(params, "type"), compare: ui.param(params, "compare") }, id = ui.param(params, "id");
    const wrote = ui.wroteAddress("groups");   // asked first: a choice put back below writes the address
    if (el.blanks && (asked.type || asked.compare || wrote)) {
      for (const [key, blank] of Object.entries(el.blanks)) {
        const value = [...blank.options].some((o) => o.value === asked[key]) ? asked[key] : USUAL[key];
        if (blank.value === value) continue;
        blank.value = value;
        blank.dispatchEvent(new Event("change"));   // as if the visitor had chosen it
      }
    }
    if (!id && wrote && state.selected) dropChoice();
    if (id && id !== state.selected) select(id, "address");
    if (!id || id === state.selected) writeAddress();   // not when there is no such group: the details say so
  }

  // ---- Ask next ------------------------------------------------------------------------------

  function askItems() {
    const g = state.selected ? state.groups.find((x) => x.id === state.selected) : null;
    const lowLake = g ? (g.members || []).map((id) => state.lakes.get(String(id))).filter((m) => m && !isMissing(m.pct_full)).sort((a, b) => a.pct_full - b.pct_full)[0] : null;
    return [
      lowLake
        ? { question: `How is ${lowLake.lake_name}${g.lakes_total === 1 ? "" : ", the group's lowest lake,"} doing?`, plate: 2, href: `#/lakes?id=${encodeURIComponent(lowLake.lake_id)}` }
        : { question: "Which single lakes are lowest?", plate: 2 },
      { question: "Are the rivers below the dams running low?", plate: 4, href: "#/streamflow?condition=any" }, // every gage, whatever was filtered there before
      { question: "Is the drought spreading or easing?", plate: 6 },
      { question: "What water is near a point in Missouri?", plate: 7 },
    ];
  }

  function drawAskNext() {
    const old = el.next.querySelector(".at-next");
    const list = atlas.askNext(askItems());
    if (old) old.replaceWith(list); else el.next.appendChild(list);
  }

  // ---- Loading -----------------------------------------------------------------------------------

  /* How the Upper Missouri River group is worked out, for the notes. */
  function upperNotes(g) {
    if (!g) return "";
    return `<p class="hub-help">The Upper Missouri River group counts all the water behind its six dams, as the Corps does. ` +
      `Its percent, and its "Capacity" in the table, use the storage at the base of the annual flood control and multiple use zone, 56.1 million acre-feet, the Corps' planning level for March 1. ` +
      `The lakes can hold more than that during a flood, so the percent can pass 100. If a reservoir does not report, no percent is given for that day. ` +
      `The Corps posts each day's storages in the morning, often after this site has read them, so this group can be a day behind the others. "Stale" marks readings more than 2 days old.</p>`;
  }

  /* The lakes came (or not: null): their readings by id, and their day. */
  function takeLakes(file) {
    for (const f of (file && file.features) || []) state.lakes.set(String(f.properties.lake_id), f.properties);
    state.lakesDate = ui.fileDate(file);
  }

  /* The lakes alone did not load with the totals: ask for them again, and write what names them. */
  async function loadLakes() {
    takeLakes(await ui.load("lakes.geojson"));
    if (!state.lakes.size) return;
    drawAnswer();
    const g = state.groups.find((x) => x.id === state.selected);
    if (g) drawDetails(g);
    drawAskNext();
  }

  /* Load the lake group totals and the lakes, then draw the bars, the rail
     and the table (or say what is missing). */
  async function loadData() {
    const [{ file: groupsFile, why }, lakesFile] = await Promise.all([ui.loadOrWhy("lake_groups.json"), ui.load("lakes.geojson")]);
    el.view.setAttribute("aria-busy", "false");
    state.failed = !groupsFile || !Array.isArray(groupsFile.data);
    if (state.failed) {
      const msg = ui.emptyHtml("Lake group totals are not available right now.",
        `${ui.whyWords(why, "the lake group file")} The Lakes tab may still list single lakes.`, { again: true });
      el.answer.innerHTML = msg;
      el.bars.classList.remove("is-loading");
      el.bars.innerHTML = msg;
      el.tableSlot.innerHTML = msg;
      el.legend.replaceChildren();
      atlas.setDate(el.head, null);
      const sentence = el.root.querySelector("#groups-sentence");
      if (sentence) sentence.textContent = "The lake group totals are not available right now.";
      const meta = el.root.querySelector(".lg-meta");
      if (meta) meta.textContent = `Source ${NA}.`;
      atlas.caption(el.barsFigure, `The bars are ${NA} right now.`);
      drawKey([]);
      el.foot.textContent = `Lake group totals ${NA}.`;
      return;
    }
    takeLakes(lakesFile);
    state.publisher = ui.fileSource(groupsFile);
    state.groups = groupsFile.data
      .filter((g) => g && !isMissing(g.group_id))
      .map((g) => ({ ...g, id: String(g.group_id), name: g.group_name || String(g.group_id),
        // The reservoirs' readings are all of the group's own day.
        ...(isUpper(g) && { reservoirs: g.reservoirs.map((r) => ({ ...r, data_status: ui.statusNow(r.data_status, g.as_of, ui.CURRENT_DAYS.lake) })) }) }));
    // The page's day is the lakes file's. The groups file has the statewide
    // total's day, which is older when that total was kept, and a day later
    // when a few lakes were read just after midnight.
    state.dataDate = state.lakesDate || ui.fileDate(groupsFile);
    atlas.setDate(el.head, state.dataDate);
    const meta = el.root.querySelector(".lg-meta");
    if (meta) meta.textContent = state.publisher ? `${state.publisher}. Each group adds its lakes' storage and capacity, then divides.` : `Source ${NA}.`;
    buildSentence();
    drawAnswer();
    drawWords();
    el.notes.innerHTML = `${ui.asOf(state.dataDate, { what: "Lake group totals", source: state.publisher })}
      <p class="hub-help">${esc(HELP)} A lake without a reading is left out of its groups' totals; "Lakes counted" says how many of a group's lakes are in. ${esc(lakes.SEASON_NOTE)}</p>
      <p class="hub-help">${esc(lakes.POOL_NOTE)}</p>${upperNotes(state.groups.find(isUpper))}`;
    el.foot.textContent = `Lake group totals as of ${ui.dateText(state.dataDate)}. Source: ${state.publisher || NA}.`;

    el.tableSlot.innerHTML = "";
    tbl = ui.table(el.tableSlot, {
      id: "groups-table",
      caption: "Lake groups, percent full latest back to a year ago",
      noun: { one: "group", many: "groups" },
      columns: columnsFor(state.dataDate),
      sort: { key: "group_type", dir: "ascending" },
      rowId: (g) => g.id,
      total: () => state.groups.length,
      onSelect: (id) => select(id, "table"),
      download: { name: "lake-groups", date: () => state.dataDate },
      selectText: "to see its six readings and its lakes",
      emptyHtml: () => ui.emptyHtml("No groups to show.", "Choose \"all lake groups\" in the sentence above to see every group."),
    });
    state.ready = true;
    drawBars();
    drawKey(shown());
    tbl.setRows(shown());
    takeAddress(state.pending);
  }

  let asking = null; // an ask under way; whoever asks meanwhile waits for the same one
  /* A file did not load the last time, and the visitor is back on the tab or pressed "Try again": ask once more. */
  async function loadAgain() {
    const lacksLakes = state.ready && !state.lakes.size;
    if (!state.failed && !lacksLakes) return;
    asking ??= (lacksLakes ? loadLakes() : loadData()).finally(() => { asking = null; });
    await asking;
  }

  window.Hub = window.Hub || {};
  window.Hub.views = window.Hub.views || {};
  window.Hub.views.groups = {
    id: "groups",
    label: "Lake groups",
    mount(container, params) {
      frame(container);
      state.pending = params;   // until the data arrive
      ui.onTryAgain(container, loadAgain);
      loadData();
    },
    update(params) {
      // While the data are not in, a link that asks for nothing (the tab's own) does not take the place of one still waiting.
      if (state.ready) takeAddress(params);
      else if (!state.pending || ["type", "compare", "id"].some((key) => ui.param(params, key))) state.pending = params;
      loadAgain();
    },
    shown() {
      loadAgain();
    },
  };
})();
