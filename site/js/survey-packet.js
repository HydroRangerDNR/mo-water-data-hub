/*
  The Site survey's review packet and run receipt (the hub side).
  ARCHITECTURE.md, section 7.3. The receipt format, the printable packet
  page and the re-check comparison are shared with Plate 8 and live in
  packet/ as ES modules; this classic script loads them by address when
  first needed (they are in the installed app's files, so this works
  offline too).

    HubSurveyPacket.mount(toolbar, survey)
        js/survey.js (Plate 7) and js/report.js (the printable report) call
        it when a report is drawn. It puts one button in the toolbar:
        "Review packet and run receipt" opens the printable packet
        (packet/packet.html#r=...) in a new tab, and the toolbar line then
        offers the run receipt link, which reopens this survey.
    HubSurveyPacket.reopen(params)
        js/survey.js calls it when Plate 7 opens with run= in its address
        (index.html#/survey?run=<receipt>). It reads and checks the
        receipt, puts the saved scenario back in the form
        (HubSurvey.show), shows the saved results in the plate's run slot
        (HubSurvey.runSlot), and offers "Re-check with today's data", which
        runs the same scenario again (HubSurvey.run) and sets the saved run
        and today's run side by side. recheck=1 in the address does that
        on opening.
    HubSurveyPacket.runOf(survey)
        the run for a survey, { kind: "survey", inputs, results, ... }
        (a promise), as the receipt carries it.

  A survey = { scenario, result, address } (surveyOf in js/render.js). Its
  run: the scenario as entered (inputs), the key facts the saved-survey
  package keeps (results, analysis/review.py summary_of), the date of every
  data file the survey read, the survey engine's version and the sources
  by name. When section 7.4 is on, the numbers it shows
  (HubSurveyDrawdown.run(survey), js/survey-drawdown.js) are added with the
  drawdown engine's and the values' versions; when it has none, the run
  says why.

  A receipt can come from anyone, so nothing in it is ever put on the page
  as HTML: every value is set as text, and the side-by-side table comes
  from packet/recheck.js, which escapes every value it draws. A damaged or
  cut-short receipt is said in plain words. This file sends nothing
  anywhere; a re-check runs the survey again, which asks the survey's usual
  public USGS and NOAA services.

  Owner: survey-packet.
*/
"use strict";

(function () {
  const MODULES = ["packet/receipt.js", "packet/packet.js", "packet/recheck.js"];
  const STYLES = "packet/packet.css";
  // How long the packet waits for section 7.4's numbers before it goes without them.
  const DRAWDOWN_WAIT_MS = 20000;
  const SOMETHING_WRONG = "Something went wrong while reading this run receipt. Reload the page to try again.";

  // ---- The shared packet modules -------------------------------------------------------
  let loading = null;
  let modules = null;   // the modules once loaded, for drawing
  /* The three packet modules, loaded once: { receipt, packet, recheck }. Both
     hub pages (index.html, report.html) sit at the site's top, so the
     page's own address finds packet/. */
  function core() {
    if (!loading) {
      loading = Promise.all(MODULES.map((path) => import(new URL(path, document.baseURI).href)))
        .then(([receipt, packet, recheck]) => (modules = { receipt, packet, recheck }))
        .catch((error) => { loading = null; throw error; });
    }
    return loading;
  }

  /* The comparison table's styles (packet.css, section 4, every rule scoped
     to .rc), added once. */
  function addStyles() {
    if (document.querySelector("link[data-packet-css]")) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL(STYLES, document.baseURI).href;
    link.dataset.packetCss = "";
    document.head.append(link);
  }

  /* Makes an element: attrs set as attributes ("text" sets its text), then
     children as nodes or plain text. */
  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value === null || value === undefined || value === false) continue;
      if (key === "text") node.textContent = value;
      else node.setAttribute(key, value === true ? "" : String(value));
    }
    for (const child of children.flat()) {
      if (child === null || child === undefined || child === false) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  const isoNow = () => new Date().toISOString().replace(/\.\d+Z$/, "Z");

  // ---- The run for a survey ---------------------------------------------------------------
  // Words for the key facts (analysis/review.py summary_of) and for section
  // 7.4's settings. Facts named by withdrawal point ("withdrawal_2.county")
  // read well from their parts (packet/recheck.js labelFor).
  const LABELS = {
    "results.amount_cfs": "Amount to compare (cubic feet a second)",
    "results.flow.gage": "Streamgage used for the flow (USGS site number)",
    "results.flow.today_cfs": "Latest flow at that streamgage (cubic feet a second)",
    "results.flow.today_date": "Date of that flow reading",
    "results.river.name": "River at the main withdrawal point",
    "results.river.records_on_trace": "Records on the river trace",
    "results.wells.public_supply_in_county": "Public supply wells in the county",
    "results.declarations.facts": "Drought declarations and orders",
    "results.drought.site": "Drought category at the site",
    "results.drawdown.nearest_low_ft": "Earlier drawdown screening: low (feet)",
    "results.drawdown.nearest_high_ft": "Earlier drawdown screening: high (feet)",
    "results.section_7_4": "Section 7.4, drawdown",
    "inputs.drawdown.enabled": "Section 7.4, drawdown, included",
    "inputs.drawdown.depth_ft": "Section 7.4: well depth entered (feet)",
    "inputs.drawdown.days": "Section 7.4: days of pumping",
    "inputs.drawdown.days_basis": "Section 7.4: where the days came from",
  };

  /* Words for the counts of well records by distance ("wells.2_to_5_mi"). */
  function bandLabels(summary) {
    const labels = {};
    for (const key of Object.keys(summary)) {
      const band = /^wells\.(\d+(?:\.\d+)?)_to_(\d+(?:\.\d+)?)_mi$/.exec(key);
      if (band) labels[`results.${key}`] = `Well records ${band[1]} to ${band[2]} miles away`;
    }
    return labels;
  }

  /* The survey's sources by name, once each, with the date of their data
     (or the day this site read them when they publish none). */
  function sourcesOf(result) {
    const seen = new Set(), list = [];
    for (const section of (result && result.sections) || []) {
      for (const s of section.sources || []) {
        if (!s || !s.name) continue;
        const key = `${s.name}|${s.publisher || ""}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const date = s.data_date || (s.retrieved === "live" ? "read live" : s.retrieved ? `no date published; read ${s.retrieved}` : null);
        list.push({ name: s.publisher ? `${s.name}, ${s.publisher}` : s.name, ...(date ? { date } : {}) });
      }
    }
    return list;
  }

  // Words for section 7.4's numbers (HubSurveyDrawdown.run, js/survey-drawdown.js).
  const PART_LABELS = {
    answer: "answer, in words",
    depth_ft: "well depth used (feet)",
    depth_suggested: "depth suggested by the drawdown engine",
    at_mi: "reading distance (miles)",
    worst_ft: "worst case (low T), drop at the reading distance (feet)",
    central_ft: "central value, drop at the reading distance (feet)",
    central_low_ft: "central value, low end of its range (feet)",
    central_high_ft: "central value, high end of its range (feet)",
    rating: "evidence rating (1 is strongest, 5 weakest)",
    site_test: "site aquifer test called for (rule I)",
    disagreement: "DISAGREEMENT, in words (rule G, or the DNR county workbook's own flag on the row)",
    values_source: "values used",
  };
  // Why section 7.4 has no numbers, by the state HubSurveyDrawdown.run gives.
  const PART_STATES = {
    offline: "Not worked out: the drawdown engine needs an internet connection.",
    missing: "Not worked out: the survey does not give everything the drawdown engine needs.",
    error: "Not worked out: the drawdown could not be worked out on this page.",
  };

  /* Section 7.4's part of the run from js/survey-drawdown.js
     (HubSurveyDrawdown.run, the numbers the section shows), as
     { results, labels, engine_version, values_version, data_dates, sources },
     or { note } when the section has no numbers, or null when the section
     does not answer. It is given a while to finish its numbers. */
  async function drawdownPart(survey) {
    const part = window.HubSurveyDrawdown;
    if (!part || typeof part.run !== "function") return null;
    let timer = null, got = null;
    try {
      const late = new Promise((resolve) => { timer = setTimeout(() => resolve(null), DRAWDOWN_WAIT_MS); });
      got = await Promise.race([Promise.resolve(part.run(survey)), late]);
    } catch (error) {
      console.warn("Section 7.4 gave no numbers for the review packet:", error);
    } finally {
      clearTimeout(timer);
    }
    if (!got || typeof got !== "object") return null;
    if (got.state !== "ready" && got.state !== "no-answer") return { note: PART_STATES[got.state] || PART_STATES.error };
    const range = got.range_ft || {};
    const inputs = got.inputs || {};
    // What flagged a DISAGREEMENT and what the second run used, worded from
    // the engine's block by the shared packet module (packet/recheck.js),
    // lowered at the start as the section's labels are (unless an acronym leads).
    const split = {}, splitLabels = {};
    if (got.state === "ready" && got.disagreement_block) {
      const { recheck } = await core();
      for (const item of recheck.disagreementItems(got.disagreement_block)) {
        split[item.key] = item.value;
        splitLabels[item.key] = /^[A-Z][a-z]/.test(item.label) ? item.label.charAt(0).toLowerCase() + item.label.slice(1) : item.label;
      }
    }
    const results = got.state === "no-answer" ? { answer: got.answer || null } : {
      depth_ft: inputs.depth_ft ?? null,
      depth_suggested: Boolean(inputs.depth_suggested),
      at_mi: got.at_mi ?? null,
      worst_ft: got.worst_ft ?? null,
      central_ft: got.central_ft ?? null,
      central_low_ft: range.low ?? null,
      central_high_ft: range.high ?? null,
      rating: got.rating ?? null,
      site_test: Boolean(got.site_test_needed),
      disagreement: got.disagreement || "none",
      ...split,
      values_source: got.values_source === "county_workbook" ? "The DNR county workbook, reviewed by Missouri Geological Survey staff"
        : got.values_source === "statewide_grid" ? "The statewide map (no county workbook row for this aquifer)" : got.values_source || null,
    };
    const labels = {};
    for (const key of Object.keys(results)) labels[`results.${key}`] = PART_LABELS[key] || splitLabels[key] || key;
    const sources = got.values_source === "county_workbook"
      ? [{ name: `The DNR county workbook, reviewed by Missouri Geological Survey staff, values ${got.values_version || "not available"}`, note: "Section 7.4" }] : [];
    return { results, labels, engine_version: got.engine_version || null, values_version: got.values_version || null,
      data_dates: got.data_date ? { "data/grid/index.json": got.data_date } : {}, sources };
  }

  /* The run for a survey, as the receipt carries it (a promise). */
  async function runOf(survey) {
    const result = (survey && survey.result) || {};
    const pkg = result.package || {};
    const scenario = (survey && survey.scenario) || pkg.scenario || {};
    const summary = { ...(pkg.summary || {}) };
    const run = {
      kind: "survey",
      title: result.title || null,
      made: pkg.saved || isoNow(),
      engine_version: pkg.engine_version || result.engine_version || null,
      values_version: null,
      inputs: scenario,
      results: summary,
      data_dates: { ...(pkg.data_dates || result.data_dates || {}) },
      sources: sourcesOf(result),
      labels: { ...LABELS, ...bandLabels(summary) },
    };
    const on = Boolean(scenario.drawdown && typeof scenario.drawdown === "object" ? scenario.drawdown.enabled : scenario.drawdown);
    const part = on ? await drawdownPart(survey) : null;
    if (part && part.results) {
      // The drawdown engine's numbers sit under results.section_7_4; its
      // version joins the survey engine's, so a change in either shows.
      run.results.section_7_4 = part.results;
      if (part.engine_version) run.engine_version = `${run.engine_version || "not available"}; drawdown engine ${part.engine_version}`;
      run.values_version = part.values_version || null;
      for (const [name, date] of Object.entries(part.data_dates)) run.data_dates[`drawdown/${name}`] = date;
      run.sources.push(...part.sources);
      for (const [key, words] of Object.entries(part.labels)) run.labels[`results.section_7_4.${key.slice(8)}`] = `Section 7.4: ${words}`;
    } else if (on) {
      run.results.section_7_4 = (part && part.note) || "The section's numbers are not in this receipt. For a drawdown receipt, open the point in Plate 8 and use its review packet.";
    }
    return run;
  }

  // ---- The button in the report's toolbar -------------------------------------------------------
  /* Puts the "Review packet and run receipt" button in a toolbar, with a
     line for what happened. Returns { button }. */
  function mount(toolbar, survey) {
    if (!toolbar || !survey || !survey.result) return null;
    core().catch(() => {});   // loads ahead, so the new tab opens inside the click
    const button = el("button", { type: "button", class: "button button--secondary", text: "Review packet and run receipt" });
    const status = el("span", { class: "help sv-packet-status", role: "status", "aria-live": "polite" });
    // The line takes its own row under the toolbar's buttons.
    status.style.flexBasis = "100%";
    status.style.margin = "0";
    button.addEventListener("click", () => makePacket(survey, status));
    toolbar.replaceChildren(button, status);
    noteNewSurvey(survey);
    return { button };
  }

  /* Builds the run, opens its packet in a new tab and offers the receipt link. */
  async function makePacket(survey, status) {
    status.textContent = "Building the review packet...";
    try {
      const { receipt, packet } = await core();
      const run = await runOf(survey);
      // openPacket opens the tab at once, before its own waiting, so pop-up blockers let it through.
      const [opening, links] = await Promise.all([packet.openPacket(run), receipt.receiptLinks(run)]);
      status.replaceChildren(
        opening.opened ? "The review packet opened in a new tab. " : "The browser kept the new tab from opening. ",
        el("a", { href: opening.url, target: "_blank", rel: "noopener", text: opening.opened ? "Open it again" : "Open the review packet" }), ". ",
        el("a", { href: links.receipt, class: "sv-packet-receipt", text: "Run receipt link" }), " (reopens this survey).");
    } catch (error) {
      console.error(error);
      status.textContent = "The review packet could not be built here. Try again, or use a current version of Chrome, Edge, Firefox or Safari.";
    }
  }

  // ---- Reopening a run from its receipt --------------------------------------------------------
  // phase: "reading", "error", "ready" (saved run shown), "rechecking", "compared".
  let session = null;

  /* Opens the run in params.run on Plate 7. */
  function reopen(params) {
    const hub = window.HubSurvey;
    const slot = hub && typeof hub.runSlot === "function" ? hub.runSlot() : null;
    if (!slot) return null;
    addStyles();
    const r = String((params && params.run) || "");
    const mine = session = { r, slot, phase: "reading", saved: null, links: null, rows: null, fresh: null, message: "", other: null, note: "", running: false, focus: true };
    draw();
    core()
      // Read as an address part, so a run= that holds something other than a receipt is called damaged, not missing.
      .then(({ receipt }) => receipt.readReceipt(`?run=${encodeURIComponent(r)}`).then(async (saved) => {
        if (session !== mine) return;
        if (saved.kind !== "survey") {
          // A drawdown site result's receipt: it opens on Plate 8, with the same receipt.
          Object.assign(mine, { phase: "error", message: "This run receipt is for a drawdown site result, not a Site survey. It opens on Plate 8, Drawdown.",
            other: { href: receipt.siteUrl(receipt.runAddress("drawdown", r)), text: "Open it on Plate 8, Drawdown" } });
          draw();
          return;
        }
        const inputs = saved.inputs || {};
        if (!Number.isFinite(Number(inputs.lat)) || !Number.isFinite(Number(inputs.lon)) || inputs.lat === null || inputs.lon === null) {
          Object.assign(mine, { phase: "error", message: "This run receipt has no main withdrawal point (latitude and longitude) in it, so the survey cannot be put back." });
          draw();
          return;
        }
        mine.links = receipt.linksFor("survey", r, { sum: await receipt.receiptChecksum(saved) });
        if (session !== mine) return;
        mine.saved = saved;
        // Back in the form; no results are drawn, because a receipt keeps key results only.
        hub.show(inputs, null);
        mine.phase = "ready";
        draw();
        if (params && params.recheck === "1") recheck();
      }))
      .catch((error) => {
        if (session !== mine) return;
        const known = error && error.name === "ReceiptError";
        if (!known) console.error(error);
        Object.assign(mine, { phase: "error", message: known ? error.message : SOMETHING_WRONG });
        draw();
      });
    return mine;
  }

  /* Runs the saved scenario again on today's data and sets the two runs side by side. */
  async function recheck() {
    const mine = session;
    if (!mine || !mine.saved || mine.phase === "rechecking") return;
    Object.assign(mine, { phase: "rechecking", note: "" });
    draw();
    mine.running = true;
    try {
      await window.HubSurvey.run(mine.saved.inputs);
      const current = window.HubSurvey.current();
      const { recheck: compare } = await core();
      const fresh = await runOf(current);
      if (session !== mine) return;
      Object.assign(mine, { phase: "compared", fresh, rows: compare.compareRuns(mine.saved, fresh), focus: true });
    } catch (error) {
      if (session !== mine) return;
      Object.assign(mine, { phase: "ready", note: `The survey did not run again: ${(error && error.message) || "something went wrong"}` });
    } finally {
      mine.running = false;
    }
    draw();
  }

  /* A new report on the plate: when it is another scenario than the reopened
     run (not its own re-check), the saved run leaves the plate and the
     address, so neither claims a run that is not on screen. */
  function noteNewSurvey(survey) {
    const mine = session;
    if (!mine || mine.running || !mine.saved || !survey || !survey.scenario) return;
    core().then(({ recheck: compare }) => {
      if (session !== mine || mine.running) return;
      const differ = compare.compareRuns({ kind: "survey", inputs: mine.saved.inputs, results: {} }, { kind: "survey", inputs: survey.scenario, results: {} })
        .some((row) => row.group === "inputs" && row.changed);
      if (differ) close();
    }).catch(() => {});
  }

  /* Takes the reopened run off the plate, and run= and recheck= out of the address. */
  function close() {
    const mine = session;
    session = null;
    if (mine && mine.slot) { mine.slot.replaceChildren(); mine.slot.hidden = true; }
    const [path, query = ""] = location.hash.split("?");
    const q = new URLSearchParams(query);
    if (q.has("run") || q.has("recheck")) {
      q.delete("run"); q.delete("recheck");
      history.replaceState(null, "", `${path}${q.toString() ? `?${q}` : ""}`);
    }
  }

  // ---- Drawing the run slot -------------------------------------------------------------------
  function draw() {
    const s = session;
    if (!s || !s.slot) return;
    s.slot.hidden = false;
    s.slot.replaceChildren(el("div", { class: "panel sv-run__panel" }, ...partsFor(s)));
    if (s.focus && ["ready", "compared", "error"].includes(s.phase)) {
      s.focus = false;
      const target = s.slot.querySelector(s.phase === "compared" ? ".rc__title" : ".sv-run__title");
      if (target) { target.tabIndex = -1; target.focus(); }
    }
  }

  function partsFor(s) {
    const title = el("h3", { class: "sv-rh sv-run__title", text: s.phase === "error" ? "This run receipt could not be opened" : "Reopened from a run receipt" });
    if (s.phase === "reading") return [title, el("p", { class: "help", role: "status", text: "Reading the run receipt in this address..." })];
    if (s.phase === "error") {
      return [title, el("p", { class: "message--error", role: "alert", text: s.message }),
        el("div", { class: "button-row" },
          s.other ? el("a", { class: "button button--primary", href: s.other.href, text: s.other.text }) : null,
          closeButton())];
    }
    // The saved run is drawn only after the modules have read it, so they are in hand here.
    return modules ? partsReady(s, modules) : [title];
  }

  /* The saved run: when it was made and with what, the saved inputs and
     results, the re-check button, and the comparison once it has run. */
  function partsReady(s, { recheck: compare, receipt }) {
    const saved = s.saved;
    const show = (v, mode, key) => compare.formatValue(v, { mode, key });
    const title = el("h3", { class: "sv-rh sv-run__title", text: "Reopened from a run receipt" });
    const meta = el("p", { class: "help", text: `Saved survey made ${compare.formatMade(saved.made)}${saved.title ? `: ${compare.plainText(saved.title)}` : ""}. Engine ${show(saved.engine_version)}; values ${show(saved.values_version)}. Check number ${(s.links && s.links.sum) || "not available"}. ${receipt.CHECK_NUMBER_NOTE}` });
    const lede = el("p", { text: "The saved scenario is back in the form. The tables hold the key results as the receipt saved them. \"Re-check with today's data\" runs the same scenario again on today's data and sets the two side by side." });
    const again = el("button", { type: "button", class: "button button--primary", disabled: s.phase === "rechecking", text: s.phase === "compared" ? "Re-check again" : "Re-check with today's data" });
    again.addEventListener("click", recheck);
    const acts = el("div", { class: "button-row" }, again,
      el("a", { class: "button button--secondary", href: s.links && s.links.packet, target: "_blank", rel: "noopener", text: "Review packet of the saved run" }),
      closeButton());
    const status = el("p", { class: s.note ? "message--error" : "help", role: "status",
      text: s.phase === "rechecking" ? "Running the survey again with today's data..." : s.note });
    if (s.phase === "compared" && s.rows) {
      const box = el("div", { class: "sv-run__compare" });
      compare.renderComparison(box, s.rows, { saved, fresh: s.fresh, heading: "What changed since this run was saved", level: 4 });
      return [title, meta, acts, status, box];
    }
    // The scenario is in the form already, so its table waits behind a summary line; the key results show.
    const scenario = el("details", { class: "sv-run__scenario" },
      el("summary", { text: "The saved scenario, as the receipt holds it" }),
      itemsTable(compare, "inputs", saved.inputs, saved.labels, "Saved scenario", "exact"));
    return [title, meta, lede, acts, status,
      itemsTable(compare, "results", saved.results, saved.labels, "Saved key results", "rounded"), scenario];
  }

  /* A two-column table (item, saved value) of one part of the saved run,
     every value set as text, in the comparison's table style. */
  function itemsTable(compare, group, part, labels, caption, mode) {
    const rows = compare.flatten(part || {}).map(({ path, value }) => el("tr", {},
      el("th", { scope: "row", text: compare.labelFor(group, path, labels) }),
      el("td", { text: compare.formatValue(value, { mode, key: path.join(".") }) })));
    return el("div", { class: "rc__scroll" }, el("table", { class: "rc__table sv-run__table" },
      el("caption", { class: "rc__caption", text: caption }),
      el("thead", {}, el("tr", {}, el("th", { scope: "col", text: "Item" }), el("th", { scope: "col", text: "Saved value" }))),
      el("tbody", {}, rows.length ? rows : el("tr", {}, el("td", { colspan: "2", text: "None recorded." })))));
  }

  function closeButton() {
    const button = el("button", { type: "button", class: "button button--secondary", text: "Close" });
    button.addEventListener("click", close);
    return button;
  }

  window.HubSurveyPacket = Object.freeze({ mount, reopen, runOf });
})();
