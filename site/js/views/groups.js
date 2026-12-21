/*
  Lake groups tab (#/groups).

  Compares how full lakes are statewide, by river basin and by Corps of
  Engineers district.
    - Bars: one per group, today's percent full, with a tick mark for a
      year ago. Each bar is a button that chooses the group, and its
      numbers are written next to it.
    - Table: the same groups, sortable, today back to a year ago.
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

  const state = { groups: [], lakes: new Map(), type: "", selected: null, pending: null, ready: false };
  let el = {};
  let tbl = null;

  const columns = [
    { key: "name", label: "Group", type: "text" },
    { key: "group_type", label: "Type", type: "text", value: (g) => TYPES.indexOf(g.group_type), text: (g) => g.group_type || ui.NA },
    { key: "pct_full", label: "Today", type: "number", text: (g) => ui.percent(g.pct_full) },
    ...ui.LOOKBACKS.map((lb) => ({ key: `lb_${lb.key}`, label: lb.short, type: "number", text: (g) => ui.percent(g[`lb_${lb.key}`]) })),
    { key: "storage_af", label: "Water stored (acre-ft)", type: "number", text: (g) => ui.number(g.storage_af, 0) },
    { key: "capacity_af", label: "Capacity (acre-ft)", type: "number", text: (g) => ui.number(g.capacity_af, 0) },
    { key: "lakes_counted", label: "Lakes counted", type: "number", text: (g) => (ui.isMissing(g.lakes_counted) ? ui.NA : `${g.lakes_counted} of ${g.lakes_total}`) },
    { key: "as_of", label: "As of", type: "date" },
  ];

  function frame(container) {
    container.innerHTML = `
      <div class="hub-view" aria-busy="true">
        <div class="hub-head">
          <h2 id="groups-title" tabindex="-1">Lake groups</h2>
          <p class="hub-intro">How full lakes are statewide, by river basin and by Corps of Engineers district, today back to a year ago.</p>
        </div>
        <div class="panel hub-summary">${ui.loadingHtml("Loading lake groups", 2)}</div>
        <div class="hub-groups-grid">
          <section class="panel" aria-labelledby="groups-bars-title">
            <h3 class="hub-panel-title" id="groups-bars-title">Percent full by group</h3>
            <div class="hub-groups-filter"></div>
            <ul class="hub-bar-key" aria-label="How to read the bars">
              <li><svg viewBox="0 0 24 12" width="24" height="12" aria-hidden="true" focusable="false"><rect x="0" y="2" width="24" height="8" fill="#005A92"/></svg>Today</li>
              <li><svg viewBox="0 0 12 16" width="12" height="16" aria-hidden="true" focusable="false"><rect x="5" y="0" width="2" height="16" fill="#1F2F45"/></svg>1 year ago</li>
            </ul>
            <div class="hub-group-list">${ui.loadingHtml("Loading", 3)}</div>
          </section>
          <section class="panel hub-details" aria-labelledby="groups-details-title">
            <h3 class="hub-panel-title" id="groups-details-title">Lakes in the group</h3>
            <div class="hub-details__body">${ui.emptyHtml("No group selected.", "Choose a group's bar or its name in the table to list its lakes. Each lake links to its details on the Lakes tab.")}</div>
          </section>
        </div>
        <section class="panel hub-tablebox" aria-labelledby="groups-table-title">
          <h3 class="hub-panel-title" id="groups-table-title">Lake groups: today back to a year ago</h3>
          <div class="hub-table-slot">${ui.loadingHtml("Loading lake groups", 4)}</div>
        </section>
      </div>`;
    el = {
      view: container.querySelector(".hub-view"),
      summary: container.querySelector(".hub-summary"),
      filter: container.querySelector(".hub-groups-filter"),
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
              <span class="hub-bar-row__value"><strong>${ui.textHtml(ui.percent(g.pct_full))}</strong>${ui.isMissing(g.pct_full) ? "" : " full"}<span class="hub-stat__note">, 1 yr ago ${ui.textHtml(ui.percent(g.lb_1yr))}</span></span>
            </button></li>`;
        }).join("");
      return `<h4>${esc(TYPE_TITLES[type] || type)}</h4><ul class="hub-bars">${rows}</ul>`;
    }).join("");
  }

  /* The chosen group's totals and its member lakes. */
  function drawDetails(g) {
    const members = (g.members || []).map((lakeId) => state.lakes.get(String(lakeId)) || { lake_id: lakeId, lake_name: null });
    members.sort((a, b) => (b.cons_capacity_af || 0) - (a.cons_capacity_af || 0));
    const rows = members.map((m) => {
      const pct = "lb_today" in m ? m.lb_today : m.pct_full;
      return `<tr>
        <th scope="row"><a href="#/lakes?id=${encodeURIComponent(m.lake_id)}">${esc(m.lake_name || m.lake_id)}</a></th>
        <td class="num${ui.isMissing(pct) ? " na" : ""}">${esc(ui.percent(pct))}</td>
        <td class="num${ui.isMissing(m.lb_1yr) ? " na" : ""}">${esc(ui.percent(m.lb_1yr))}</td>
        <td class="num${ui.isMissing(m.cons_capacity_af) ? " na" : ""}">${esc(ui.number(m.cons_capacity_af, 0))}</td>
      </tr>`;
    }).join("");
    el.detailsTitle.textContent = g.name;
    el.details.innerHTML = `
      ${g.headline ? `<p class="hub-lead">${esc(g.headline)}</p>` : ""}
      ${ui.facts([
        ["Percent full today", ui.isMissing(g.pct_full) ? ui.NA : `${ui.percent(g.pct_full)} on ${ui.dateText(g.as_of)}`],
        ["1 year ago", ui.percent(g.lb_1yr)],
        ["Water stored", ui.withUnit(g.storage_af, "acre-ft", 0)],
        ["Capacity", ui.withUnit(g.capacity_af, "acre-ft", 0)],
        ["Lakes counted", ui.isMissing(g.lakes_counted) ? ui.NA : `${g.lakes_counted} of ${g.lakes_total} (a lake without a reading is left out of the total)`],
      ])}
      ${members.length ? `<div class="hub-table-wrap hub-table-wrap--short" role="region" aria-labelledby="groups-members-cap" tabindex="0">
        <table class="hub-table hub-table--plain">
          <caption id="groups-members-cap">Lakes in ${esc(g.name)} <span class="hub-caption-count">(${ui.plural(members.length, "lake", "lakes")}, largest first)</span></caption>
          <thead><tr><th scope="col"><span class="hub-th">Lake</span></th><th scope="col" class="num"><span class="hub-th">Today</span></th><th scope="col" class="num"><span class="hub-th">1 yr ago</span></th><th scope="col" class="num"><span class="hub-th">Capacity (acre-ft)</span></th></tr></thead>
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
    if (from === "chart" || from === "table") ui.announce(`${g.name} selected. Its lakes are listed next to the bars.`);
  }

  function applyType(type) {
    state.type = type;
    drawBars();
    tbl.setRows(shown());
    tbl.select(state.selected);
  }

  async function loadData() {
    const [groupsFile, lakesFile] = await Promise.all([ui.load("lake_groups.json"), ui.load("lakes.geojson")]);
    el.view.setAttribute("aria-busy", "false");
    if (!groupsFile || !Array.isArray(groupsFile.data)) {
      const msg = ui.emptyHtml("Lake group totals are not available right now.",
        "The group file (lake_groups.json) is not published yet or could not be loaded. The Lakes tab may still list single lakes.");
      el.summary.innerHTML = msg;
      el.list.innerHTML = msg;
      el.tableSlot.innerHTML = msg;
      return;
    }
    for (const f of (lakesFile && lakesFile.features) || []) state.lakes.set(String(f.properties.lake_id), f.properties);
    state.groups = groupsFile.data
      .filter((g) => g && !ui.isMissing(g.group_id))
      .map((g) => ({ ...g, id: String(g.group_id), name: g.group_name || String(g.group_id) }));
    const statewide = state.groups.find((g) => g.group_type === "Statewide");
    el.summary.innerHTML = `
      ${statewide && statewide.headline ? `<p class="hub-lead">${esc(statewide.headline)}</p>` : ""}
      ${ui.statRow([
        { label: "Groups", value: String(state.groups.length) },
        { label: "River basins", value: String(state.groups.filter((g) => g.group_type === "River basin").length) },
        { label: "Corps districts", value: String(state.groups.filter((g) => g.group_type === "Corps district").length) },
        { label: "Statewide today", value: ui.percent(statewide ? statewide.pct_full : null), note: statewide ? ui.dateText(statewide.as_of) : null },
      ], { label: "Lake groups" })}
      ${ui.asOf(ui.fileDate(groupsFile), { what: "Lake group totals", source: ui.fileSource(groupsFile) })}
      <p class="hub-help">A group's percent full adds up the water stored in its lakes and their capacity first, then divides, so large lakes count more than small ones.</p>`;

    const typesPresent = TYPES.filter((t) => state.groups.some((g) => g.group_type === t));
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
      caption: "Lake groups, percent full today back to a year ago",
      noun: { one: "group", many: "groups" },
      columns,
      sort: { key: "group_type", dir: "ascending" },
      rowId: (g) => g.id,
      total: () => state.groups.length,
      onSelect: (id) => select(id, "table"),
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
