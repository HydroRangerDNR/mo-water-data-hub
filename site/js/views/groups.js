/*
  Lake groups tab (#/groups).

  Compares how full lakes are statewide, by river basin and by Corps of
  Engineers district. "Statewide" has two groups: "Lakes in Missouri"
  (missouri_only, lakes whose dam is inside the state, the one the
  headline uses) and "Corps lakes in and near Missouri" (all 15 lakes,
  with Bull Shoals and Norfork, whose dams are in Arkansas).
    - Bars: one per group, the latest percent full, with a tick mark for a
      year ago. Each bar is a button that chooses the group, and its
      numbers are written next to it. Every bar is drawn on the same scale
      (0 to 100%, the same track width), so bars can be compared by length.
    - Table: the same groups, sortable, latest back to a year ago; each
      lookback's date is in its column header.
    - Details: the chosen group's totals and its member lakes, each with
      a link that opens it on the Lakes tab (#/lakes?id=...).
  Choosing a group in the bars or the table chooses it in both.
  A link such as #/groups?id=<group_id> opens the tab with that group chosen.

  A group's percent full adds up the water stored in its lakes and their
  capacity first, then divides, so large lakes count more than small ones.

  Data: lake_groups.json, and lakes.geojson for the member lake list
  (see docs/DATA_CONTRACT.md).
*/
"use strict";

(function () {
  const ui = window.HubUI;
  const esc = (text) => escapeHtml(text);
  const TYPES = ["Statewide", "River basin", "Corps district"];
  const TYPE_TITLES = { Statewide: "Statewide", "River basin": "River basins", "Corps district": "Corps of Engineers districts" };
  const YEAR_AGO = ui.LOOKBACKS.find((lb) => lb.key === "1yr");

  const HELP = "A group's percent full adds up the water stored in its lakes and their capacity first, then divides, so large lakes count more than small ones.";
  // The summary's numbers: the two statewide groups, then how many groups
  // of each other kind there are.
  const SUMMARY_ITEMS = [
    { label: "Lakes in Missouri", note: true },
    { label: "Corps lakes in and near Missouri", note: true },
    { label: "River basins", width: 2 },
    { label: "Corps districts", width: 2 },
  ];

  const state = { groups: [], lakes: new Map(), type: "", selected: null, pending: null, ready: false, dataDate: null, lakesDate: null };
  let el = {};
  let tbl = null;

  /* The table columns. Lookback headers carry their dates, so they are
     built once the file's data date is known. */
  function columnsFor(date) {
    return [
      { key: "name", label: "Group", type: "text" },
      { key: "group_type", label: "Type", type: "text", value: (g) => TYPES.indexOf(g.group_type), text: (g) => g.group_type || ui.NA },
      { key: "pct_full", label: "Latest", csvLabel: "Percent full, latest (%)", type: "number", text: (g) => ui.percent(g.pct_full) },
      ...ui.LOOKBACKS.map((lb) => ({
        key: `lb_${lb.key}`, label: ui.lookbackHeader(lb, date), type: "number", text: (g) => ui.percent(g[`lb_${lb.key}`]),
        csvLabel: `Percent full, ${lb.label} (${ui.lookbackDate(date, lb) || "date not available"}) (%)`,
      })),
      { key: "storage_af", label: "Water stored (acre-ft)", type: "number", text: (g) => ui.number(g.storage_af, 0) },
      { key: "capacity_af", label: "Capacity (acre-ft)", type: "number", text: (g) => ui.number(g.capacity_af, 0) },
      { key: "lakes_counted", label: "Lakes counted", type: "number", text: (g) => (ui.isMissing(g.lakes_counted) ? ui.NA : `${g.lakes_counted} of ${g.lakes_total}`) },
      { key: "lakes_total", label: "Lakes in the group", type: "number", csvOnly: true },
      { key: "as_of", label: "As of", type: "date" },
    ];
  }

  /* Write the tab's frame: the head, the summary, the bars and the list, each waiting for its
     data. */
  function frame(container) {
    container.innerHTML = `
      <div class="hub-view" aria-busy="true">
        ${ui.headHtml({ id: "groups", title: "Lake groups", subtitle: "How full the lakes are statewide, by river basin and by Corps of Engineers district; readings of" })}
        <div class="panel hub-summary">${ui.summaryLoading("Loading lake groups", SUMMARY_ITEMS, HELP)}</div>
        <div class="hub-groups-grid">
          <section class="panel" aria-labelledby="groups-bars-title">
            <h3 class="hub-panel-title" id="groups-bars-title">Percent full by group</h3>
            <div class="hub-groups-filter"><div class="field hub-field"><label for="groups-filter-type">Show</label><select id="groups-filter-type" disabled><option>All groups</option></select></div></div>
            <ul class="hub-bar-key" aria-label="How to read the bars">
              <li><span class="hub-bar-key__fill" aria-hidden="true"></span>Latest</li>
              <li><span class="hub-bar-key__tick" aria-hidden="true"></span><span class="hub-bar-key__year">1 year ago</span></li>
              <li>Every bar runs from 0 to 100% full</li>
            </ul>
            <div class="hub-group-list is-loading">${ui.loadingHtml("Loading", 3)}</div>
          </section>
          <section class="panel hub-details" aria-labelledby="groups-details-title">
            <h3 class="hub-panel-title" id="groups-details-title">Lakes in the group</h3>
            <div class="hub-details__body">${ui.emptyHtml("No group selected.", "Choose a group's bar or its name in the table to list its lakes. Each lake links to its details on the Lakes tab.")}</div>
          </section>
        </div>
        <section class="panel hub-tablebox" aria-labelledby="groups-table-title">
          <h3 class="hub-panel-title" id="groups-table-title">Lake groups: latest reading back to a year ago</h3>
          <div class="hub-table-slot">${ui.loadingHtml("Loading lake groups", 4, "hub-loading--groups-table")}</div>
        </section>
      </div>`;
    el = {
      root: container,
      view: container.querySelector(".hub-view"),
      summary: container.querySelector(".hub-summary"),
      filter: container.querySelector(".hub-groups-filter"),
      yearKey: container.querySelector(".hub-bar-key__year"),
      list: container.querySelector(".hub-group-list"),
      detailsTitle: container.querySelector("#groups-details-title"),
      details: container.querySelector(".hub-details__body"),
      tableSlot: container.querySelector(".hub-table-slot"),
    };
    // A click on a bar chooses its group.
    el.list.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-id]");
      if (button) select(button.dataset.id, "chart");
    });
  }

  const shown = () => state.groups.filter((g) => !state.type || g.group_type === state.type);

  /* The bars, grouped under a small heading per group type. */
  function drawBars() {
    const groups = shown();
    if (!groups.length) {
      el.list.innerHTML = ui.emptyHtml("No groups to show.", "Choose \"All groups\" in Show to see every group.");
      return;
    }
    el.list.innerHTML = TYPES.filter((t) => groups.some((g) => g.group_type === t)).map((type) => {
      const rows = groups.filter((g) => g.group_type === type)
        .sort((a, b) => (ui.isMissing(a.pct_full) ? 1 : 0) - (ui.isMissing(b.pct_full) ? 1 : 0) || (b.pct_full || 0) - (a.pct_full || 0))
        .map((g) => {
          const width = ui.isMissing(g.pct_full) ? 0 : Math.max(0, Math.min(100, g.pct_full));
          const tick = ui.isMissing(g.lb_1yr) ? "" : `<span class="hub-bar-tick" style="left:${Math.max(0, Math.min(100, g.lb_1yr))}%"></span>`;
          return `<li><button type="button" class="hub-bar-button" data-id="${esc(g.id)}" aria-pressed="${g.id === state.selected}">
              <span class="hub-bar-row__label">${esc(g.name)}</span>
              <span class="hub-bar-track" aria-hidden="true"><span class="hub-bar-fill" style="width:${width}%"></span>${tick}</span>
              <span class="hub-bar-row__value"><span><strong>${ui.textHtml(ui.percent(g.pct_full))}</strong>${ui.isMissing(g.pct_full) ? "" : " full"}</span><span class="hub-stat__note">1 yr ago ${ui.textHtml(ui.percent(g.lb_1yr))}</span></span>
            </button></li>`;
        }).join("");
      return `<h4>${esc(TYPE_TITLES[type] || type)}</h4><ul class="hub-bars">${rows}</ul>`;
    }).join("");
  }

  /* The chosen group's totals and its member lakes. A member lake's
     percent full is its own latest reading, the same as on the Lakes tab. */
  function drawDetails(g) {
    const members = (g.members || []).map((lakeId) => state.lakes.get(String(lakeId)) || { lake_id: lakeId, lake_name: null });
    members.sort((a, b) => (b.cons_capacity_af || 0) - (a.cons_capacity_af || 0));
    const rows = members.map((m) => `<tr>
        <th scope="row"><a href="#/lakes?id=${encodeURIComponent(m.lake_id)}">${esc(m.lake_name || m.lake_id)}</a></th>
        <td class="num${ui.isMissing(m.pct_full) ? " na" : ""}">${esc(ui.percent(m.pct_full))}</td>
        <td class="num${ui.isMissing(m.lb_1yr) ? " na" : ""}">${esc(ui.percent(m.lb_1yr))}</td>
        <td class="num${ui.isMissing(m.cons_capacity_af) ? " na" : ""}">${esc(ui.number(m.cons_capacity_af, 0))}</td>
      </tr>`).join("");
    const yearAgo = ui.lookbackDate(g.as_of || state.dataDate, YEAR_AGO);
    // The date a lake's "1 yr ago" value describes, under the column's name.
    const lakeYearAgo = ui.dateText(ui.lookbackDate(state.lakesDate, YEAR_AGO));
    el.detailsTitle.textContent = g.name;
    el.details.innerHTML = `
      ${g.headline ? `<p class="hub-lead">${esc(g.headline)}</p>` : ""}
      ${ui.facts([
        ["Percent full, latest", ui.isMissing(g.pct_full) ? ui.NA : `${ui.percent(g.pct_full)} on ${ui.dateText(g.as_of)}`],
        ["1 year ago", ui.isMissing(g.lb_1yr) ? ui.NA : `${ui.percent(g.lb_1yr)} on ${ui.dateText(yearAgo)}`],
        ["Water stored", ui.withUnit(g.storage_af, "acre-ft", 0)],
        ["Capacity", ui.withUnit(g.capacity_af, "acre-ft", 0)],
        ["Lakes counted", ui.isMissing(g.lakes_counted) ? ui.NA : `${g.lakes_counted} of ${g.lakes_total} (a lake without a reading is left out of the total)`],
      ])}
      ${members.length ? `<div class="hub-table-wrap hub-table-wrap--short" role="region" aria-labelledby="groups-members-cap" tabindex="0">
        <table class="hub-table hub-table--plain">
          <caption id="groups-members-cap">Member lakes <span class="hub-caption-count">(${ui.plural(members.length, "lake", "lakes")}, largest first)</span></caption>
          <thead><tr><th scope="col"><span class="hub-th">Lake</span></th><th scope="col" class="num"><span class="hub-th">Latest<span class="hub-th__sub">percent full</span></span></th><th scope="col" class="num"><span class="hub-th">1 yr ago<span class="hub-th__sub">${esc(lakeYearAgo)}</span></span></th><th scope="col" class="num"><span class="hub-th">Capacity<span class="hub-th__sub">acre-ft</span></span></th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>
        <p class="hub-help">Choose a lake's name to see it on the Lakes tab.</p>`
        : ui.emptyHtml("No member lakes listed.", "This group's lake list is not published.")}`;
  }

  /* Choose a group. from: "chart", "table" or "address". */
  function select(id, from) {
    if (!state.ready) { state.pending = id; return; }
    const g = state.groups.find((x) => x.id === String(id));
    if (!g) {
      el.detailsTitle.textContent = "Lakes in the group";
      el.details.innerHTML = ui.emptyHtml(`No lake group has the ID "${id}".`, "The link may be out of date. Choose a group from the bars or the table.");
      return;
    }
    state.selected = g.id;
    for (const b of el.list.querySelectorAll("button[data-id]")) b.setAttribute("aria-pressed", String(b.dataset.id === g.id));
    tbl.select(g.id, { scroll: from !== "table" });
    drawDetails(g);
    if (from !== "address") ui.setAddress("groups", { id: g.id });
    // The lake list is beside the bars on wide screens and below them on
    // narrow ones, so the message does not say where it is.
    if (from === "chart" || from === "table") ui.announce(`${g.name} selected. Its totals and member lakes are shown in the panel titled ${g.name}.`);
  }

  /* Switch between grouping by river basin and by Corps district: redraw the bars and the table. */
  function applyType(type) {
    state.type = type;
    drawBars();
    tbl.setRows(shown());
    tbl.select(state.selected);
  }

  /* Load the lake group totals and the lakes, then draw the bars and the table (or say what is
     missing). */
  async function loadData() {
    const [groupsFile, lakesFile] = await Promise.all([ui.load("lake_groups.json"), ui.load("lakes.geojson")]);
    el.view.setAttribute("aria-busy", "false");
    el.list.classList.remove("is-loading");
    if (!groupsFile || !Array.isArray(groupsFile.data)) {
      const msg = ui.emptyHtml("Lake group totals are not available right now.",
        "The group file (lake_groups.json) is not published yet or could not be loaded. The Lakes tab may still list single lakes.");
      el.summary.innerHTML = msg;
      el.list.innerHTML = msg;
      el.tableSlot.innerHTML = msg;
      ui.fillHeadDate(el.root, "groups", null);
      return;
    }
    for (const f of (lakesFile && lakesFile.features) || []) state.lakes.set(String(f.properties.lake_id), f.properties);
    state.dataDate = ui.fileDate(groupsFile);
    state.lakesDate = ui.fileDate(lakesFile);
    state.groups = groupsFile.data
      .filter((g) => g && !ui.isMissing(g.group_id))
      .map((g) => ({ ...g, id: String(g.group_id), name: g.group_name || String(g.group_id) }));
    // The headline is the "Lakes in Missouri" group (lakes whose dam is in
    // the state); a file published before that group existed has only the
    // statewide group, named as it is.
    const inMissouri = state.groups.find((g) => g.id === "missouri_only") || null;
    const allLakes = state.groups.find((g) => g.id === "statewide") || state.groups.find((g) => g.group_type === "Statewide" && g !== inMissouri) || null;
    const lead = inMissouri || allLakes;
    const yearAgo = ui.lookbackDate(lead ? lead.as_of : state.dataDate, YEAR_AGO);
    if (yearAgo) el.yearKey.textContent = `1 year ago (${ui.dateText(yearAgo)})`;
    const pct = (g) => ({ value: ui.percent(g ? g.pct_full : null), note: g ? ui.dateText(g.as_of) : null });
    el.summary.innerHTML = `
      <p class="hub-lead">${esc(lead && lead.headline ? lead.headline : "The total for lakes in Missouri is not available.")}</p>
      ${ui.statRow([
        { label: inMissouri ? inMissouri.name : SUMMARY_ITEMS[0].label, ...pct(inMissouri) },
        { label: allLakes ? allLakes.name : SUMMARY_ITEMS[1].label, ...pct(allLakes) },
        { label: SUMMARY_ITEMS[2].label, value: String(state.groups.filter((g) => g.group_type === "River basin").length) },
        { label: SUMMARY_ITEMS[3].label, value: String(state.groups.filter((g) => g.group_type === "Corps district").length) },
      ], { label: "Lake groups, percent full" })}
      ${ui.asOf(state.dataDate, { what: "Lake group totals", source: ui.fileSource(groupsFile) })}
      <p class="hub-help">${esc(HELP)}</p>`;
    ui.fillHeadDate(el.root, "groups", state.dataDate);

    const typesPresent = TYPES.filter((t) => state.groups.some((g) => g.group_type === t));
    el.filter.innerHTML = "";
    el.filter.appendChild(ui.filterSelect({
      id: "groups-filter-type",
      label: "Show",
      allLabel: "All groups",
      options: typesPresent.map((t) => ({ value: t, label: TYPE_TITLES[t] || t })),
      onChange: applyType,
    }));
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
      selectText: "to list its lakes",
      emptyHtml: () => ui.emptyHtml("No groups to show.", "Choose \"All groups\" in Show to see every group."),
    });
    state.ready = true;
    applyType("");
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
