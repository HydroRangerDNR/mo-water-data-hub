/*
  Plate 3, Lake groups (#/groups), in the State water atlas's form (the
  language of the approved V2 plates; V2 did not draw this plate, so it
  takes Plate 2's parts): how full the lakes are statewide, by river basin
  and by Corps of Engineers district. "Statewide" has two groups: "Lakes in
  Missouri" (missouri_only, lakes whose dam is inside the state, the one the
  answer uses) and "Corps lakes in and near Missouri" (all 15 lakes, with
  Bull Shoals and Norfork, whose dams are in another state).

  The plate:
    - the head: "Plate 3. Lake groups in and near Missouri, <data date>",
      and a sentence whose underlined words are its controls: "Showing [all
      12 lake groups], today and [a year ago]." The first picks the kind of
      group, the second the earlier reading every bar is compared with.
    - Figure 3.1, the bars: one per group, under a ruled heading per kind,
      each the group's percent full today drawn as a gauge laid on its side
      (filled with water in its class color, fine water lines, an inked
      edge) on one scale from 0 to 100 percent, with a hollow dot for the
      earlier reading and both numbers written beside it. Each bar is a
      button that chooses its group.
    - the rail: the answer; the ruled key counting the groups shown in each
      class; the chosen group's card with its six readings (the look-back
      ruler Plate 2 uses, window.HubLakes) and its member lakes, each a link
      to it on Plate 2 (#/lakes?id=...); Ask next.
    - under them: the table of the same groups, latest back to a year ago,
      each look-back's date in its column header, with its CSV; the notes
      and sources; the plate's foot.
  Choosing a group in the bars or the table chooses it in both. A link such
  as #/groups?id=<group_id> opens the plate with that group chosen.

  A group's percent full adds up the water stored in its lakes and their
  capacity first, then divides, so large lakes count more than small ones.
  A missing value says "not available", never zero.

  Data: lake_groups.json, and lakes.geojson for the member lake list
  (docs/DATA_CONTRACT.md).
*/
"use strict";

(function () {
  const ui = window.HubUI;
  const atlas = window.HubAtlas;
  const lakes = window.HubLakes; // the lake drawings shared with Plate 2 (js/views/lakes.js)
  const esc = (text) => escapeHtml(text);
  const NA = ui.NA;
  const isMissing = ui.isMissing;
  const INK = "#1F2F45"; // the map symbols' outline (tokens.css --at-symbol-ink), for SVG markup
  const PATTERN = "lg-water";

  const TYPES = ["Statewide", "River basin", "Corps district"];
  const TYPE_TITLES = { Statewide: "Statewide", "River basin": "River basins", "Corps district": "Corps of Engineers districts" };
  const COMPARE_WORDS = { "1wk": "a week ago", "1mo": "a month ago", "3mo": "three months ago", "6mo": "six months ago", "1yr": "a year ago" };
  const lookbackOf = (key) => ui.LOOKBACKS.find((lb) => lb.key === key);

  const HELP = "A group's percent full adds up the water stored in its lakes and their capacity first, then divides, so large lakes count more than small ones.";

  const state = {
    groups: [], lakes: new Map(), type: "", compare: "1yr", selected: null, pending: null, ready: false,
    dataDate: null, lakesDate: null, publisher: null,
  };
  let el = {};
  let tbl = null;

  const plateNo = () => atlas.plateNo("groups") || 3;
  const pct1 = (v) => (isMissing(v) ? NA : Number(v).toFixed(1));
  const compareDate = () => ui.lookbackDate(state.dataDate, lookbackOf(state.compare));
  const shown = () => state.groups.filter((g) => !state.type || g.group_type === state.type);

  /* "A, B and C". */
  function listWords(items) {
    if (items.length <= 1) return items.join("");
    return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
  }

  /* Group names are plural ("Lakes in Missouri", "Kansas City District
     (NWK) lakes"), except a district or basin named alone. */
  const verb = (name) => (/lakes\b/i.test(String(name)) ? "are" : "is");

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

  /* The table columns. Look-back headers carry their dates, so they are
     built once the file's data date is known. */
  function columnsFor(date) {
    return [
      { key: "name", label: "Group", type: "text" },
      { key: "group_type", label: "Type", type: "text", value: (g) => TYPES.indexOf(g.group_type), text: (g) => g.group_type || NA },
      { key: "pct_full", label: "Latest", csvLabel: "Percent full, latest (%)", type: "number", text: (g) => ui.percent(g.pct_full) },
      ...ui.LOOKBACKS.map((lb) => ({
        key: `lb_${lb.key}`, label: ui.lookbackHeader(lb, date), type: "number", text: (g) => ui.percent(g[`lb_${lb.key}`]),
        csvLabel: `Percent full, ${lb.label} (${ui.lookbackDate(date, lb) || "date not available"}) (%)`,
      })),
      { key: "storage_af", label: "Water stored (acre-ft)", type: "number", text: (g) => ui.number(g.storage_af, 0) },
      { key: "capacity_af", label: "Capacity (acre-ft)", type: "number", text: (g) => ui.number(g.capacity_af, 0) },
      { key: "lakes_counted", label: "Lakes counted", type: "number", text: (g) => (isMissing(g.lakes_counted) ? NA : `${g.lakes_counted} of ${g.lakes_total}`) },
      { key: "lakes_total", label: "Lakes in the group", type: "number", csvOnly: true },
      { key: "as_of", label: "As of", type: "date" },
    ];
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
              <div class="hub-details__body">${ui.emptyHtml("No group chosen.", "Choose a group's bar or its name in the table to see its six readings and list its lakes. Each lake links to its card on Plate 2.")}</div>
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

    // Figure 3.1: the bars, with how to read them above.
    const legend = atlas.el("ul", { class: "lg-legend", "aria-label": "How to read the bars" });
    const bars = atlas.el("div", { class: "lg-bars is-loading" });
    bars.innerHTML = ui.loadingHtml("Loading", 3);
    const barsFigure = atlas.figure({ plate: no, title: "Percent full by group.", caption: "Loading.", body: [legend, bars] });
    barsFigure.classList.add("lg-barsfig");
    slot("bars").replaceWith(barsFigure);

    // Figure 3.3 (3.2 until a group is chosen): the table.
    const tableSlot = atlas.el("div", { class: "hub-table-slot" });
    tableSlot.innerHTML = ui.loadingHtml("Loading lake groups", 4, "hub-loading--groups-table");
    const tableFigure = atlas.figure({
      plate: no,
      caption: "The same groups as the bars, one row each. Choose a row to see the group in the rail; \"Download table (CSV)\" saves the rows shown.",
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
    // A click on a bar chooses its group.
    el.bars.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-id]");
      if (button) select(button.dataset.id, "chart");
    });
  }

  // ---- The sentence ----------------------------------------------------------------------

  /* "all 12 lake groups", "the 7 river basins". */
  function typeWords(type) {
    const n = state.groups.filter((g) => !type || g.group_type === type).length;
    if (!type) return n === 1 ? "the one lake group" : `all ${n} lake groups`;
    const one = { Statewide: "statewide total", "River basin": "river basin", "Corps district": "Corps district" }[type] || String(type).toLowerCase();
    const many = { Statewide: "statewide totals", "River basin": "river basins", "Corps district": "Corps districts" }[type] || `${one} groups`;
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
    const sentence = el.root.querySelector("#groups-sentence");
    if (sentence) sentence.replaceChildren("Showing ", type, ", today and ", compare, ".");
  }

  // ---- Figure 3.1: the bars ------------------------------------------------------------------

  function drawLegend() {
    const today = atlas.longDate(state.dataDate);
    const then = atlas.longDate(compareDate());
    el.legend.innerHTML = `
      <li><span class="lg-legend__bar" aria-hidden="true"></span>Today${today ? `, ${esc(today)}` : ""}</li>
      <li><span class="lg-legend__dot" aria-hidden="true"></span>${esc(COMPARE_WORDS[state.compare].replace(/^./, (c) => c.toUpperCase()))}${then ? `, ${esc(then)}` : ""}</li>
      <li>Every bar runs from 0 to 100 percent full</li>`;
  }

  /* One group's bar: a button with its name, the gauge on its side and its numbers. */
  function barRow(g) {
    const now = g.pct_full;
    const then = g[`lb_${state.compare}`];
    const at = (v) => Math.max(0, Math.min(100, v)).toFixed(2);
    const fill = isMissing(now) ? "" : `<i class="lg-bar__fill" style="width:${at(now)}%;background-color:${ui.lakeScale.color(now)}"></i>`;
    const dot = isMissing(then) ? "" : `<i class="lg-bar__then" style="left:${at(then)}%"></i>`;
    const ticks = [25, 50, 75].map((v) => `<i class="lg-bar__tick" style="left:${v}%"></i>`).join("");
    const words = `${isMissing(now) ? `percent full ${NA}` : `${pct1(now)} percent full`}; ${COMPARE_WORDS[state.compare]} ${isMissing(then) ? NA : `${pct1(then)} percent`}`;
    return `<li><button type="button" class="lg-bar" data-id="${esc(g.id)}" aria-pressed="${g.id === state.selected}">
        <span class="lg-bar__name">${esc(g.name)}</span>
        <span class="lg-bar__track" aria-hidden="true">${ticks}${fill}${dot}</span>
        <span class="lg-bar__value"><strong>${ui.textHtml(ui.percent(now))}</strong><span class="lg-bar__then-words">${esc(COMPARE_WORDS[state.compare])} ${ui.textHtml(ui.percent(then))}</span></span>
        <span class="visually-hidden">${esc(words)}</span>
      </button></li>`;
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
      return `<h3 class="lg-kind">${esc(TYPE_TITLES[type] || type)}</h3><ul class="lg-bars__list">${rows}</ul>`;
    }).join("");
  }

  function barsCaption() {
    const today = atlas.longDate(state.dataDate);
    const then = atlas.longDate(compareDate());
    return `Each group's percent full ${today ? `on ${today}` : "today"} (the bar) and ${COMPARE_WORDS[state.compare]}${then ? `, on ${then}` : ""} (the hollow dot), ` +
      "on one scale from 0 to 100 percent, fullest first within each kind. A bar is filled in its class's color from the key; its length and numbers say the same. " +
      `Choose a bar to see the group's six readings and its lakes. Source: ${state.publisher || NA}.`;
  }

  // ---- The rail: the answer and the key ----------------------------------------------------------

  /* The answer: Lakes in Missouri, the statewide group with the lakes over
     the line, and the lowest river basin, all from the file. */
  function drawAnswer() {
    const inMissouri = state.groups.find((g) => g.id === "missouri_only") || null;
    const allLakes = state.groups.find((g) => g.id === "statewide") || state.groups.find((g) => g.group_type === "Statewide" && g !== inMissouri) || null;
    const lead = inMissouri || allLakes;
    if (!lead) {
      el.answer.innerHTML = `<p class="hub-lead">The statewide lake totals are not available.</p>`;
      return;
    }
    const more = [];
    if (inMissouri && allLakes && !isMissing(allLakes.pct_full)) {
      const extra = !isMissing(allLakes.lakes_total) && !isMissing(inMissouri.lakes_total) ? allLakes.lakes_total - inMissouri.lakes_total : null;
      more.push(`${allLakes.name}${extra ? `, which add${extra === 1 ? "s the lake whose dam is" : ` the ${extra} lakes whose dams are`} in another state,` : ""} ${verb(allLakes.name)} ${pct1(allLakes.pct_full)} percent full.`);
    }
    const basins = state.groups.filter((g) => g.group_type === "River basin" && !isMissing(g.pct_full));
    if (basins.length) {
      const low = basins.reduce((a, b) => (b.pct_full < a.pct_full ? b : a));
      const full = basins.filter((g) => g.pct_full >= 99.95).length;
      more.push(`Of the ${basins.length} river basins with a reading, ${low.name} is lowest, at ${pct1(low.pct_full)} percent${full ? `; ${full === 1 ? "one is" : `${full} are`} at 100.0 percent` : ""}.`);
    }
    el.answer.innerHTML = `<p class="hub-lead">${esc(lead.name)} ${verb(lead.name)} <b>${isMissing(lead.pct_full) ? NA : `${pct1(lead.pct_full)} percent`}</b> full.</p>
      ${more.length ? `<p class="lk-answer-more">${esc(more.join(" "))}</p>` : ""}`;
  }

  /* The key: the groups shown in each class, by their latest percent full. */
  function drawKey(groups) {
    const loaded = state.ready || groups.length > 0;
    const count = (pred) => (loaded ? groups.filter(pred).length : undefined);
    const items = [
      ...ui.lakeScale.bins.map((b, i) => ({ id: `b${i}`, symbol: barSymbol(b.sample), words: b.label, count: count((g) => ui.lakeScale.bin(g.pct_full) === b) })),
      { id: "na", symbol: barSymbol(null), words: "Percent full not available", detail: "no lake in the group has a reading", count: count((g) => isMissing(g.pct_full)) },
    ];
    const when = atlas.longDate(state.dataDate);
    const key = atlas.ruledKey(items, {
      title: `Lake groups${state.type ? " shown" : ""} in each class, by their latest percent full.`, countLabel: "Groups", total: { words: state.type ? "Shown" : "Total", count: loaded ? groups.length : undefined },
      note: `${when ? `Latest readings, ${when}. ` : ""}A lake is counted in its statewide totals, its river basin and its Corps district, so the groups overlap.`,
    });
    el.key.replaceChildren(key);
  }

  // ---- The chosen group ------------------------------------------------------------------------

  /* The chosen group's card (its words, its percent full large, its six
     readings as Figure 3.2) and its member lakes, each a link to Plate 2. */
  function drawDetails(g) {
    const members = (g.members || []).map((lakeId) => state.lakes.get(String(lakeId)) || { lake_id: lakeId, lake_name: null });
    members.sort((a, b) => (b.cons_capacity_af || 0) - (a.cons_capacity_af || 0));
    el.detailsTitle.textContent = g.name;
    el.details.replaceChildren();

    const words = [];
    words.push(isMissing(g.lakes_counted) ? `Lakes counted: ${NA}.` : `${g.lakes_counted} of its ${g.lakes_total} ${g.lakes_total === 1 ? "lake has" : "lakes have"} a percent full and ${g.lakes_counted === 1 ? "is" : "are"} counted.`);
    if (!isMissing(g.storage_af) && !isMissing(g.capacity_af)) words.push(`Together they hold ${ui.number(g.storage_af, 0)} of ${ui.number(g.capacity_af, 0)} acre-feet.`);
    else words.push(`Water stored: ${NA}.`);
    const big = atlas.el("p", { class: "lk-card__big" });
    if (isMissing(g.pct_full)) big.append(atlas.el("span", { class: "lk-card__na" }, NA), atlas.el("small", {}, "percent full"));
    else big.append(`${pct1(g.pct_full)}%`, atlas.el("small", {}, `full, ${lakes.stopWhen(g.as_of || state.dataDate, state.dataDate)}`));
    const card = atlas.el("div", { class: "lk-card" }, atlas.el("div", { class: "lk-card__top" }, atlas.el("p", { class: "lk-card__words" }, words.join(" ")), big));
    const stops = lakes.stopsFor(g, g.as_of || state.dataDate);
    const have = stops.filter((s) => !isMissing(s.value));
    if (have.length) card.append(lakes.lookbackRuler({ stops, name: g.name }).el);
    else card.append(atlas.el("p", { class: "lk-card__none" }, `Percent full is ${NA} at any of the six readings.`));
    const caption = [];
    if (have.length) {
      const top = Math.max(...have.map((s) => s.value));
      const low = Math.min(...have.map((s) => s.value));
      const lowAt = have.filter((s) => s.value === low).map((s) => s.words.toLowerCase());
      caption.push(top === low ? `It read ${pct1(top)} percent at every reading shown.` : `Its lowest of the six was ${pct1(low)} percent (${listWords(lowAt)}); its highest ${pct1(top)} percent.`);
      const missing = stops.filter((s) => isMissing(s.value));
      if (missing.length) caption.push(`Not available: ${listWords(missing.map((s) => s.words.toLowerCase()))}.`);
    }
    caption.push("The stops are evenly spaced, not to a time scale.");
    el.details.append(atlas.figure({ plate: plateNo(), title: `${g.name} at six readings.`, caption: caption.join(" "), body: card }));

    const lakeYearAgo = ui.dateText(ui.lookbackDate(state.lakesDate, lookbackOf("1yr")));
    // Each lake's capacity is set under its name, so the table fits the rail.
    const rows = members.map((m) => `<tr>
        <th scope="row"><a href="#/lakes?id=${encodeURIComponent(m.lake_id)}">${esc(m.lake_name || m.lake_id)}</a>
          <span class="lg-members__cap">${isMissing(m.cons_capacity_af) ? `capacity ${NA}` : `${esc(ui.number(m.cons_capacity_af, 0))} acre-ft`}</span></th>
        <td class="num${isMissing(m.pct_full) ? " na" : ""}">${ui.textHtml(ui.percent(m.pct_full))}</td>
        <td class="num${isMissing(m.lb_1yr) ? " na" : ""}">${ui.textHtml(ui.percent(m.lb_1yr))}</td>
      </tr>`).join("");
    el.details.insertAdjacentHTML("beforeend", members.length
      ? `<h4 class="lg-members__title" id="groups-members-cap">Its lakes <span class="hub-caption-count">(${esc(ui.plural(members.length, "lake", "lakes"))}, largest first)</span></h4>
        <div class="hub-table-wrap hub-table-wrap--short lg-members" role="region" aria-labelledby="groups-members-cap" tabindex="0">
          <table class="hub-table hub-table--plain">
            <thead><tr><th scope="col"><span class="hub-th">Lake<span class="hub-th__sub">and its capacity</span></span></th><th scope="col" class="num"><span class="hub-th">Latest<span class="hub-th__sub">percent full</span></span></th><th scope="col" class="num"><span class="hub-th">1 yr ago<span class="hub-th__sub">${esc(lakeYearAgo)}</span></span></th></tr></thead>
            <tbody>${rows}</tbody>
          </table></div>
        <p class="hub-help">Choose a lake's name to see its card on Plate 2.</p>`
      : ui.emptyHtml("No member lakes listed.", "This group's lake list is not published."));
  }

  /* Choose a group. from: "chart", "table" or "address". */
  function select(id, from) {
    if (!state.ready) { state.pending = id; return; }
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
    if (from !== "address") ui.setAddress("groups", { id: g.id });
    // The rail is beside the bars on wide screens and below them on narrow
    // ones, so the message names the panel, not where it is.
    if (from === "chart" || from === "table") ui.announce(`${g.name} selected. Its six readings and member lakes are shown in the panel titled ${g.name}.`);
  }

  /* Show one kind of group (or all): the bars, the key and the table follow. */
  function applyType(type) {
    state.type = type;
    drawBars();
    drawKey(shown());
    tbl.setRows(shown());
    tbl.select(state.selected);
    ui.announce(`Showing ${typeWords(type)}.`);
  }

  /* Compare every bar with another earlier reading. */
  function applyCompare(key) {
    if (!lookbackOf(key)) return;
    state.compare = key;
    drawLegend();
    drawBars();
    atlas.caption(el.barsFigure, barsCaption());
    ui.announce(`The hollow dots show each group ${COMPARE_WORDS[key]}${atlas.longDate(compareDate()) ? `, on ${atlas.longDate(compareDate())}` : ""}.`);
  }

  // ---- Ask next ------------------------------------------------------------------------------

  function askItems() {
    const g = state.selected ? state.groups.find((x) => x.id === state.selected) : null;
    const lowLake = g ? (g.members || []).map((id) => state.lakes.get(String(id))).filter((m) => m && !isMissing(m.pct_full)).sort((a, b) => a.pct_full - b.pct_full)[0] : null;
    return [
      lowLake
        ? { question: `How is ${lowLake.lake_name}, the group's lowest lake, doing?`, plate: 2, href: `#/lakes?id=${encodeURIComponent(lowLake.lake_id)}` }
        : { question: "Which single lakes are lowest?", plate: 2 },
      { question: "Are the rivers below the dams running low?", plate: 4 },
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

  /* Load the lake group totals and the lakes, then draw the bars, the rail
     and the table (or say what is missing). */
  async function loadData() {
    const [groupsFile, lakesFile] = await Promise.all([ui.load("lake_groups.json"), ui.load("lakes.geojson")]);
    el.view.setAttribute("aria-busy", "false");
    if (!groupsFile || !Array.isArray(groupsFile.data)) {
      const msg = ui.emptyHtml("Lake group totals are not available right now.",
        "The group file (lake_groups.json) is not published yet or could not be loaded. Plate 2 may still list single lakes.");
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
      atlas.caption(el.barsFigure, `The bars are ${NA}: the group file could not be loaded.`);
      state.ready = true;
      drawKey([]);
      el.foot.textContent = `Lake group totals ${NA}.`;
      return;
    }
    for (const f of (lakesFile && lakesFile.features) || []) state.lakes.set(String(f.properties.lake_id), f.properties);
    state.dataDate = ui.fileDate(groupsFile);
    state.lakesDate = ui.fileDate(lakesFile);
    state.publisher = ui.fileSource(groupsFile);
    state.groups = groupsFile.data
      .filter((g) => g && !isMissing(g.group_id))
      .map((g) => ({ ...g, id: String(g.group_id), name: g.group_name || String(g.group_id) }));
    atlas.setDate(el.head, state.dataDate);
    const meta = el.root.querySelector(".lg-meta");
    if (meta) meta.textContent = state.publisher ? `${state.publisher}. Each group adds its lakes' storage and capacity, then divides.` : `Source ${NA}.`;
    buildSentence();
    drawAnswer();
    drawLegend();
    atlas.caption(el.barsFigure, barsCaption());
    el.notes.innerHTML = `${ui.asOf(state.dataDate, { what: "Lake group totals", source: state.publisher })}
      <p class="hub-help">${esc(HELP)} A lake without a reading is left out of its groups' totals; "Lakes counted" says how many of a group's lakes are in.</p>`;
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
    state.type = "";
    drawBars();
    drawKey(shown());
    tbl.setRows(shown());
    if (state.pending) {
      const pending = state.pending;
      state.pending = null;
      select(pending, "address");
    }
  }

  window.Hub = window.Hub || {};
  window.Hub.views = window.Hub.views || {};
  window.Hub.views.groups = {
    id: "groups",
    label: "Lake groups",
    mount(container, params) {
      frame(container);
      const id = ui.param(params, "id");
      if (id) state.pending = id;
      loadData();
    },
    update(params) {
      const id = ui.param(params, "id");
      if (id && id !== state.selected) select(id, "address");
    },
    shown() {},
  };
})();
