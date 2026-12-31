/*
  Section 7.4 of the Site survey: drawdown, worked out by the same engine
  as Plate 8 (drawdown/engine/), loaded only when this section is drawn.

  Contract (ARCHITECTURE.md 7.1 and 7.2, DEC-88):
    HubSurveyDrawdown.mount(container, survey)  draws section 7.4 on Plate 7
    HubSurveyDrawdown.print(container, survey)  draws it for the printed report
    HubSurveyDrawdown.openLink(survey)          the "Open in Drawdown" address
    HubSurveyDrawdown.run(survey)               a promise of the numbers 7.4
                                                shows (for the review packet)
  survey = { scenario, result, address } from js/render.js surveyOf, where
  scenario.drawdown = { enabled, depth_ft, days, days_basis } (depth_ft null
  lets the engine choose), scenario.gpd is the pumping rate in gallons a
  day, and address is the survey's own "#/survey?..." for the trip back.

  What it draws, for the main withdrawal point: the drawdown draft sentence
  (HubDraft.DRAWDOWN, word for word; js/render.js already sets it under the
  section's head, so it is added here only when it is not there), the
  worst case (low T) and the central value with its range at the reading
  distance, the evidence rating and the site-test flag (both runs when the
  two value sources disagree), a ring map and a drop profile (V2's Figure
  7.4), and "Open in Drawdown".

  Why its numbers equal Plate 8's: it calls the engine's own entry points
  the same way Plate 8 does (drawdown/js/store.js): loadSite with the
  5-mile well search Plate 8 starts with, Plate 8's reading of each number
  (drawdown/js/lib/units.js readNumber, so limits and rounding match), the
  engine's suggested depth when the survey gives none (suggestWell, else
  300 ft, as store.js fitDepth), Plate 8's starting settings, and the
  engine's own reading distance (1 mile unless a reader changes it on
  Plate 8). The results are result.mgs_method (engine/ENGINE.md).

  Plate 8 and its data are not in the offline download or the installed
  app's saved copy (DEC-87). Offline this section says so in one sentence.

  Owner: survey-packet (task-20261230-030).
*/
"use strict";

(function () {
  // ---- What this section shares with Plate 8 ----------------------------------------------------
  // Plate 8's folder, beside the hub's pages (index.html and report.html).
  const TOOL = "drawdown/";
  // The modules read from Plate 8: the engine, its names and number formats,
  // Plate 8's reading of numbers, and its well marks (the same shapes as on
  // Plate 8's maps, drawn here in the hub's inks).
  const MODULES = { engine: "engine/index.js", names: "engine/names.js", units: "js/lib/units.js", marks: "js/lib/symbols.js" };
  // The settings Plate 8 starts a site with (drawdown/js/store.js BLANK), so
  // the same inputs give the same numbers there.
  const PLATE8_START = { casing_ft: null, bedrock_ft: null, unit: null, T_override: null, S_override: null, leakance_override: null, river: "auto", walls: "auto", others: [], limit_ft: 10, radius_mi: 5 };
  // Plate 8's depth when its engine suggests none (store.js fitDepth).
  const FALLBACK_DEPTH_FT = 300;
  // Plate 8's amount and days when an address gives none (store.js BLANK).
  const PLATE8_RATE_GPD = 1000000;
  const PLATE8_DAYS = 180;
  // Word for word as the service worker and the offline server say it.
  const OFFLINE = "Drawdown needs an internet connection; not available offline.";
  // The rings drawn on the map, and the distances the engine works out.
  const MAP_RINGS_MI = [1, 2, 5, 10];

  // ---- Loading the engine and its data, once, when first needed ---------------------------------
  const toolUrl = (path) => new URL(TOOL + path, document.baseURI).href;
  let modules = null;
  /* The four modules, as { engine, names, units, marks }. A failed load is
     forgotten, so the next survey tries again. */
  function loadModules() {
    if (!modules) {
      const names = Object.keys(MODULES);
      modules = Promise.all(names.map((name) => import(toolUrl(MODULES[name]))))
        .then((loaded) => Object.fromEntries(names.map((name, i) => [name, loaded[i]])));
      modules.catch(() => { modules = null; });
    }
    return modules;
  }

  /* True for an answer that means "not here without the internet": the
     service worker's offline notice (503) or the offline download's own
     server (its header, or its "Not in the offline copy" 404). */
  const offlineAnswer = (reply) => reply.status === 503 || Boolean(reply.headers.get("X-Hub-Offline-Copy")) || /offline/i.test(reply.statusText || "");

  /* One of Plate 8's data files, parsed: get("data/grid/index.json") reads
     drawdown/data/grid/index.json. A failed read is tried once more after a
     short wait, as Plate 8 does (store.js getFile). */
  async function get(path, again = true) {
    let reply;
    try {
      reply = await fetch(toolUrl(path));
    } catch (error) {
      if (again) return pause(700).then(() => get(path, false));
      error.offline = true;   // no answer at all: no connection
      throw error;
    }
    if (!reply.ok) {
      const error = new Error(`${TOOL}${path} did not load (${reply.status})`);
      error.offline = offlineAnswer(reply);
      if (again && !error.offline) return pause(700).then(() => get(path, false));
      throw error;
    }
    return reply.json();
  }
  const pause = (ms) => new Promise((done) => setTimeout(done, ms));

  /* Why the engine did not load: "offline" when the internet or Plate 8's
     files cannot be reached from here, else "error". */
  async function whyNoEngine(error) {
    if (navigator.onLine === false || (error && error.offline)) return "offline";
    try {
      const reply = await fetch(toolUrl(MODULES.engine), { cache: "no-store" });
      return reply.ok ? "error" : offlineAnswer(reply) ? "offline" : "error";
    } catch (probeError) {
      return "offline";
    }
  }

  // Everything known about a place (loadSite), kept for the last few
  // places, so the plate and its packet do not load the same files twice.
  const sites = new Map();
  function siteFor(engine, lat, lon) {
    const key = `${lat},${lon}`;
    if (!sites.has(key)) {
      const loading = engine.loadSite({ lat, lon }, { radius_mi: PLATE8_START.radius_mi, get });
      loading.catch(() => sites.delete(key));
      sites.set(key, loading);
      while (sites.size > 3) sites.delete(sites.keys().next().value);
    }
    return sites.get(key);
  }

  // Town names for the ring map: Plate 8's own basemap overlay (OpenStreetMap,
  // drawdown/basemap/SOURCES.md), read once. A failed read leaves the map
  // without town names; it never stops the section.
  let towns = null;
  function townsFile() {
    if (!towns) {
      towns = get("basemap/overlays/towns.geojson")
        .then((file) => (file.features || []).filter((f) => f && f.geometry && Array.isArray(f.geometry.coordinates) && f.properties && f.properties.name)
          .map((f) => ({ name: f.properties.name, lon: Number(f.geometry.coordinates[0]), lat: Number(f.geometry.coordinates[1]), pop: Number(f.properties.pop) || 0 })))
        .catch((error) => { console.warn("Section 7.4: town names did not load.", error); towns = null; return []; });
    }
    return towns;
  }

  // ---- The inputs, read as Plate 8 reads them ----------------------------------------------------
  const positive = (v) => v !== null && v !== undefined && v !== "" && Number(v) > 0;
  // A coordinate as the link writes it: 5 decimals, no trailing zeros.
  const coordText = (v) => String(Number(Number(v).toFixed(5)));

  /*
    The run section 7.4 asks for: { lat, lon, rate_gpd, days, depth_ft,
    said, extra_points }, or { missing } when the survey gives no place or
    no amount. depth_ft null: the engine suggests the depth. said: Plate 8's
    sentences for a value it had to bring inside its limits.
  */
  function planOf(survey, units) {
    const s = (survey && survey.scenario) || {};
    const dd = s.drawdown || {};
    const lat = Number(s.lat), lon = Number(s.lon);
    if (s.lat === null || s.lat === undefined || s.lat === "" || !Number.isFinite(lat) || !Number.isFinite(lon)) return { missing: "place" };
    if (!positive(s.gpd)) return { missing: "amount" };
    const said = [];
    const read = (value, kind, fallback) => {
      if (!positive(value)) return fallback;
      const got = units.readNumber(String(value), kind);
      if (got.note) said.push(got.note);
      return got.value === null ? fallback : got.value;
    };
    return {
      lat: Number(lat.toFixed(5)), lon: Number(lon.toFixed(5)),
      rate_gpd: read(s.gpd, "rate", PLATE8_RATE_GPD),
      days: read(dd.days, "days", PLATE8_DAYS),
      depth_ft: read(dd.depth_ft, "depth", null),
      said,
      extra_points: Array.isArray(s.withdrawals) ? s.withdrawals.length : 0,
    };
  }

  /*
    The "Open in Drawdown" address (ARCHITECTURE 7.2), with Plate 8's own
    short names (js/store.js NUMBERS): depth is left out when the survey
    gives none, so Plate 8 chooses it, and rate when the survey gives no
    amount, so Plate 8 starts with its own (its strip says which).
  */
  function openLink(survey) {
    const s = survey && survey.scenario;
    if (!s) return null;
    const lat = Number(s.lat), lon = Number(s.lon);
    if (s.lat === null || s.lat === undefined || s.lat === "" || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const dd = s.drawdown || {};
    const parts = [`lat=${coordText(lat)}`, `lon=${coordText(lon)}`];
    if (positive(dd.depth_ft)) parts.push(`depth=${Math.round(Number(dd.depth_ft))}`);
    if (positive(s.gpd)) parts.push(`rate=${Math.round(Number(s.gpd))}`);
    if (positive(dd.days)) parts.push(`days=${Math.round(Number(dd.days))}`);
    parts.push("from=survey", `back=${encodeURIComponent((survey && survey.address) || "#/survey")}`);
    return `${TOOL}index.html#/site?${parts.join("&")}`;
  }

  // ---- Working it out ----------------------------------------------------------------------------
  /*
    The outcome for a survey: { state, ... }.
      off       section 7.4 was not included in the survey
      missing   no place or no amount to work with (missing says which)
      offline   Plate 8 and its data cannot be reached from here
      error     something else went wrong (the console has the details)
      no-answer the engine gave no drop (result.problems or headline say why)
      ready     plan, result, mgs (result.mgs_method), site, mods, depth
                (the depth used, suggested true when the engine chose it)
    Outcomes are kept for the last few runs, so section 7.4 and the review
    packet never work out the same run twice.
  */
  const outcomes = new Map();
  function outcomeOf(survey) {
    const dd = (survey && survey.scenario && survey.scenario.drawdown) || {};
    if (!dd.enabled) return Promise.resolve({ state: "off" });
    const key = JSON.stringify([openLink(survey), (survey.scenario.withdrawals || []).length]);
    if (!outcomes.has(key)) {
      const work = workOut(survey);
      // An outcome that may change on the next try (no connection, a
      // failed file) is not kept.
      work.then((out) => { if (out.state === "offline" || out.state === "error") outcomes.delete(key); });
      outcomes.set(key, work);
      while (outcomes.size > 4) outcomes.delete(outcomes.keys().next().value);
    }
    return outcomes.get(key);
  }

  async function workOut(survey) {
    if (navigator.onLine === false) return { state: "offline" };
    let mods;
    try {
      mods = await loadModules();
    } catch (error) {
      console.warn("Section 7.4: the drawdown engine did not load.", error);
      return { state: await whyNoEngine(error) };
    }
    const plan = planOf(survey, mods.units);
    if (plan.missing) return { state: "missing", missing: plan.missing, mods };
    try {
      const [site, townList] = await Promise.all([siteFor(mods.engine, plan.lat, plan.lon), townsFile()]);
      const suggested = plan.depth_ft === null;
      const suggestion = suggested ? mods.engine.suggestWell(site, { rate_gpd: plan.rate_gpd, days: plan.days }) : null;
      const depth_ft = suggested ? ((suggestion && suggestion.depth_ft) || FALLBACK_DEPTH_FT) : plan.depth_ft;
      const result = mods.engine.assess({ ...PLATE8_START, lat: plan.lat, lon: plan.lon, rate_gpd: plan.rate_gpd, days: plan.days, depth_ft }, site);
      const out = { plan, site, result, mods, depth: { ft: depth_ft, suggested }, towns: townList };
      if (!result.ok || !result.mgs_method) return { ...out, state: "no-answer" };
      return { ...out, state: "ready", mgs: result.mgs_method };
    } catch (error) {
      console.warn("Section 7.4: the drawdown could not be worked out.", error);
      return { state: navigator.onLine === false || error.offline ? "offline" : "error" };
    }
  }

  /* The numbers section 7.4 shows, plain, for the review packet (and the
     tests): a promise of { state, inputs, at_mi, worst_ft, central_ft,
     range_ft, rating, site_test_needed, disagreement (the engine's
     sentence), disagreement_block (what flagged it, rule G or the DNR county
     workbook's own row flag, and the second run, with "also" when both did),
     engine_version, values_version, values_source, data_date, link }. */
  function run(survey) {
    return outcomeOf(survey).then((out) => summaryOf(out, survey));
  }
  function summaryOf(out, survey) {
    const base = { state: out.state, link: openLink(survey) };
    if (out.state !== "ready" && out.state !== "no-answer") return base;
    const { plan, depth, result, mgs } = out;
    const inputs = { lat: plan.lat, lon: plan.lon, rate_gpd: plan.rate_gpd, days: plan.days, depth_ft: depth.ft, depth_suggested: depth.suggested };
    const meta = result.meta || {};
    if (!mgs) return { ...base, inputs, answer: result.headline && result.headline.answer, engine_version: meta.engine_version || null, values_version: meta.values_version || null, data_date: meta.data_date || null };
    return {
      ...base, inputs, at_mi: mgs.central.at_mi,
      worst_ft: mgs.worst.drop_ft_at_check, central_ft: mgs.central.drop_ft_at_check,
      range_ft: { low: mgs.central.range.low_ft, high: mgs.central.range.high_ft },
      rating: mgs.rating.value, site_test_needed: mgs.site_test.needed,
      disagreement: mgs.disagreement ? mgs.disagreement.text : null,
      disagreement_block: blockOf(mgs.disagreement),
      engine_version: meta.engine_version || mgs.values_used.engine_version || null,
      values_version: meta.values_version || mgs.values_used.values_version || null,
      values_source: mgs.values_used.source, data_date: meta.data_date || null,
    };
  }

  /* A DISAGREEMENT block, plain: what flagged it ("rule_g" or "workbook_row"),
     the ratio, the two values with their labels and drops, and "also". */
  function blockOf(block) {
    if (!block || typeof block !== "object") return null;
    const side = (v) => (v && typeof v === "object" ? { label: v.label || null, source: v.source || null, T: v.T ?? null, drop_ft_at_check: v.drop_ft_at_check ?? null } : null);
    return { by: block.by || null, ratio: block.ratio ?? null, local: side(block.local), model: side(block.model), also: blockOf(block.also) };
  }

  // ---- Drawing ---------------------------------------------------------------------------------
  const atlas = () => window.HubAtlas;
  const el = (tag, attrs, ...children) => atlas().el(tag, attrs, ...children);
  const svgEl = (tag, attrs) => atlas().svg(tag, attrs);
  const svgText = (attrs, words) => { const t = svgEl("text", attrs); t.textContent = words; return t; };
  // Source names may hold an em dash; it is shown as a comma (ARCHITECTURE 7.4, the em dash note).
  const plain = (text) => String(text === null || text === undefined ? "" : text).replace(/\s*\u2014\s*/g, ", ");
  const whole = (v) => Math.round(Number(v)).toLocaleString("en-US");
  const milesWords = (mi) => `${mi} mile${mi === 1 ? "" : "s"}`;
  const milesAdjective = (mi) => `${mi}-mile`;
  let drawCount = 0;   // gives each drawing's SVG ids their own number

  // The newest drawing asked for in each box: an older one that finishes
  // later is dropped, so a survey run again never shows the last run's numbers.
  const latest = new WeakMap();

  /* Draw section 7.4 into its box: on Plate 7 (paper false) or the printed
     report (paper true). Resolves once the box is filled. */
  async function draw(container, survey, { paper }) {
    if (!container) return null;
    const token = {};
    latest.set(container, token);
    container.dataset.state = "working";
    let out;
    try {
      out = await outcomeOf(survey);
      // Labels are placed by their measured width, so the fonts come first.
      if (out.state === "ready" && document.fonts && document.fonts.ready) await document.fonts.ready;
    } catch (error) {
      console.warn("Section 7.4 could not be drawn:", error);
      out = { state: "error" };
    }
    if (latest.get(container) !== token) return null;
    const level = headingLevel(container);
    const parts = [draftNotice(container)];
    try {
      parts.push(...partsFor(out, survey, { paper, level }));
    } catch (error) {
      console.warn("Section 7.4 could not be drawn:", error);
      out = { state: "error" };
      parts.push(...partsFor(out, survey, { paper, level }));
    }
    container.replaceChildren(...parts.filter(Boolean));
    container.dataset.state = out.state;
    markNumbers(container, out);
    if (atlas() && typeof atlas().renumber === "function") atlas().renumber(document);
    return out.state;
  }

  /* What the box holds for each outcome. */
  function partsFor(out, survey, ctx) {
    const link = openLink(survey);
    if (out.state === "ready") return readyParts(out, survey, ctx);
    if (out.state === "no-answer") return [noAnswerPart(out), handoff(out, survey, ctx)];
    if (out.state === "off") {
      return [el("p", { class: "report-drawdown__off" }, 'Not included in this survey. To include it, tick "Include section 7.4, drawdown" in the scenario and run the survey again.'),
        link && !ctx.paper ? el("p", { class: "sd-line" }, el("a", { href: link }, "Open this point in Plate 8, Drawdown"), ".") : null];
    }
    if (out.state === "offline") return [el("p", { class: "sd-offline", role: "status" }, OFFLINE)];
    if (out.state === "missing") {
      const why = out.missing === "amount"
        ? "Section 7.4 needs the amount to compare, in gallons a day, as the pumping rate. Enter it in the scenario and run the survey again."
        : "Section 7.4 needs the main withdrawal point's latitude and longitude.";
      return [el("p", { class: "sd-line" }, why), link && !ctx.paper ? el("p", { class: "sd-line" }, el("a", { href: link }, "Open this point in Plate 8, Drawdown"), ", which starts at 1,000,000 gallons a day.") : null];
    }
    return [el("p", { class: "sd-line" }, "The drawdown could not be worked out here. ",
      link ? el("a", { href: link }, "Open the point in Plate 8, Drawdown") : "Open the point in Plate 8, Drawdown", " instead.")];
  }

  /* The drawdown draft sentence, unless the section already shows it word
     for word (js/render.js sets it under the head of section 7.4). */
  function draftNotice(container) {
    const sentence = window.HubDraft && window.HubDraft.DRAWDOWN;
    if (!sentence) return null;
    const section = container.closest(".report-group--drawdown") || container.parentElement || container;
    const shown = [...section.querySelectorAll(".at-notice")].some((n) => !container.contains(n) && n.textContent.replace(/\s+/g, " ").trim() === sentence);
    if (shown) return null;
    const cut = sentence.indexOf(" ");
    return el("p", { class: "at-notice sd-draft", role: "note" }, el("span", { class: "at-draft" }, sentence.slice(0, cut)), sentence.slice(cut));
  }

  /* The heading level under the section's own heading (h4 on Plate 7, h2 on paper). */
  function headingLevel(container) {
    const section = container.closest(".report-group--drawdown");
    const head = section && section.querySelector(".report-group__title");
    const n = head ? Number(head.tagName.slice(1)) : 3;
    return Math.min(6, (Number.isFinite(n) ? n : 3) + 1);
  }

  /* The numbers, on the box, for anyone checking the section (the tests). */
  function markNumbers(container, out) {
    for (const name of ["centralFt", "worstFt", "lowFt", "highFt", "atMi", "rating", "siteTest", "depthFt"]) delete container.dataset[name];
    if (out.state !== "ready") return;
    const m = out.mgs;
    Object.assign(container.dataset, {
      centralFt: String(m.central.drop_ft_at_check), worstFt: String(m.worst.drop_ft_at_check),
      lowFt: String(m.central.range.low_ft), highFt: String(m.central.range.high_ft), atMi: String(m.central.at_mi),
      rating: m.rating.value === null ? "" : String(m.rating.value), siteTest: m.site_test.needed ? "needed" : "not needed", depthFt: String(out.depth.ft),
    });
  }

  // ---- The finished section ---------------------------------------------------------------------
  function readyParts(out, survey, ctx) {
    const words = el("div", { class: "sd-words" });
    if (!ctx.paper) words.append(handoff(out, survey, ctx));
    words.append(lede(out), facts(out));
    const split = disagreementPart(out);
    if (split) words.append(split);
    words.append(ringTable(out), ...wellLines(out), sourceLine(out));
    if (ctx.paper) words.append(paperLink(survey));
    const figures = el("div", { class: "sd-figures" }, ringFigure(out), profileFigure(out));
    const parts = [];
    if (out.plan.said.length || out.plan.extra_points) parts.push(inputNote(out));
    parts.push(el("div", { class: `sd-grid${ctx.paper ? " sd-grid--paper" : ""}` }, figures, words));
    return parts;
  }

  /* What Plate 8 changed in the inputs, and the other withdrawal points left out. */
  function inputNote(out) {
    const { said, extra_points: extra } = out.plan;
    const lines = said.length ? [`Plate 8's limits apply. ${said.join(" ")}`] : [];
    if (extra) lines.push(`Only the main withdrawal point is worked out here; the other ${extra === 1 ? "withdrawal point is" : `${extra} withdrawal points are`} not included.`);
    return el("p", { class: "sd-line sd-line--note" }, lines.join(" "));
  }

  /* "Open this well in Plate 8, Drawdown": the values carried over, and the gold link. */
  function handoff(out, survey, { level }) {
    const link = openLink(survey);
    const box = el("section", { class: "sd-handoff", "aria-label": "Open this well in Plate 8, Drawdown" });
    box.append(thumbnail(), el("div", { class: "sd-handoff__head" },
      el(`h${level}`, { class: "sd-handoff__title" }, "Open this well in Plate 8, Drawdown"),
      el("p", { class: "sd-handoff__what" }, "The plate draws it in full: the cut through the ground, the cone of drop, every neighbor's well and the days of pumping.")));
    const plan = out.plan || {};
    const county = out.result && out.result.place && out.result.place.county;
    const rows = [
      ["Place", plan.lat !== undefined ? `${coordText(plan.lat)}, ${coordText(plan.lon)}${county ? `, ${county} County` : ""}` : "not available"],
      ["Amount", plan.rate_gpd ? `${whole(plan.rate_gpd)} gallons a day` : "not available"],
      ["Pumping", plan.days ? `${whole(plan.days)} days` : "not available"],
      ["Well", out.depth ? `${whole(out.depth.ft)} ft deep${out.depth.suggested ? ", suggested" : ""}` : "not available"],
    ];
    box.append(el("dl", { class: "sd-slip" }, ...rows.map(([k, v]) => el("div", {}, el("dt", {}, k), el("dd", {}, v)))));
    const go = el("a", { class: "button button--action sd-handoff__go", href: link || `${TOOL}index.html` }, "Open in Drawdown");
    go.append(arrowIcon());
    box.append(el("div", { class: "sd-handoff__row" }, el("span", { class: "sd-handoff__note" }, "Your survey stays as it is."), go));
    return box;
  }
  /*
    A small picture of Plate 8's cut through the ground (V2's handoff card):
    a block of rock layers on Plate 8's warm paper, the well, and the cone
    of drop around it. A drawing, not data, so it is hidden from screen
    readers; it is drawn here, so nothing new is downloaded or precached.
  */
  function thumbnail() {
    const svg = svgEl("svg", { class: "sd-handoff__thumb", viewBox: "0 0 132 78", width: 132, height: 78, "aria-hidden": "true", focusable: "false" });
    const shape = (tag, attrs) => svg.append(svgEl(tag, attrs));
    // Plate 8's paper, then the block: the top face, the side and the front.
    shape("rect", { x: 0, y: 0, width: 132, height: 78, fill: "#F2EDE2" });
    shape("path", { d: "M4 18L24 4H128L108 18Z", fill: "#FAF7F0", stroke: "#2A2620", "stroke-width": 0.8 });
    // The layers, top to bottom: soil and shale, limestone, two dolomites, sandstone, granite. Each runs across
    // the front face and back along the side face, a shade darker there.
    const layers = [["#8FB8D4", 18, 26], ["#A6A6D2", 26, 34], ["#E99AB4", 34, 46], ["#DB6E98", 46, 60], ["#EDB89A", 60, 67], ["#8F8260", 67, 74]];
    for (const [fill, top, bottom] of layers) {
      shape("rect", { x: 4, y: top, width: 104, height: bottom - top, fill });
      shape("path", { d: `M108 ${top}L128 ${top - 14}V${bottom - 14}L108 ${bottom}Z`, fill });
    }
    shape("path", { d: "M108 18L128 4V60L108 74Z", fill: "#000000", "fill-opacity": 0.12, stroke: "#2A2620", "stroke-width": 0.8 });
    // The cone of drop: gold, widest at the water table, closing at the well's open rock.
    shape("path", { d: "M14 22C38 23 50 26 54 52L56 60L58 52C62 26 74 23 98 22Z", fill: "#F7D27A", stroke: "#2A2620", "stroke-width": 0.8 });
    shape("path", { d: "M4 22H108", stroke: "#2F6E9E", "stroke-width": 0.8, "stroke-dasharray": "2 1.5" });
    // The well, the site on the top face, a river across it and the block's edges.
    shape("path", { d: "M56 14V62", stroke: "#2A2620", "stroke-width": 1.6 });
    shape("path", { d: "M28 18V30M86 18V40", stroke: "#2A2620", "stroke-width": 0.8 });
    shape("circle", { cx: 56, cy: 11, r: 2.6, fill: "none", stroke: "#A91E23", "stroke-width": 1.2 });
    shape("path", { d: "M66 5C70 7 66 9 72 10S78 12 76 14S88 15 92 17", fill: "none", stroke: "#2F6E9E", "stroke-width": 1.1 });
    shape("rect", { x: 4, y: 18, width: 104, height: 56, fill: "none", stroke: "#2A2620", "stroke-width": 0.8 });
    return svg;
  }
  function arrowIcon() {
    const icon = svgEl("svg", { width: 13, height: 11, viewBox: "0 0 14 12", "aria-hidden": "true", focusable: "false" });
    icon.append(svgEl("path", { d: "M1 6H11M7.6 1.8L12.6 6L7.6 10.2", stroke: "currentColor", "stroke-width": 1.6, fill: "none" }));
    return icon;
  }
  function paperLink(survey) {
    const link = openLink(survey);
    return el("p", { class: "sd-src" }, "To see it in full: ", link ? el("a", { href: link }, "Open in Drawdown") : "Open in Drawdown", " (Plate 8 on the website).");
  }

  /* The answer in one sentence: the central value and its range at the reading distance. */
  function lede(out) {
    const { plan, depth, mgs, mods } = out;
    const ft = mods.engine.feetText, at = mgs.central.at_mi;
    const well = depth.suggested ? `a ${whole(depth.ft)}-foot well (the depth the drawdown engine suggests here)` : `a ${whole(depth.ft)}-foot well`;
    return el("p", { class: "sd-lede" },
      `Pumping ${whole(plan.rate_gpd)} gallons a day for ${whole(plan.days)} days from ${well} here lowers water in wells ${milesWords(at)} away by an estimated `,
      el("b", {}, `${ft(mgs.central.drop_ft_at_check)} ft`), `, the central value. Its range is ${ft(mgs.central.range.low_ft)} to ${ft(mgs.central.range.high_ft)} ft.`);
  }

  /* The ruled list: worst case, central value, evidence rating, site test, values used, the statewide map. */
  function facts(out) {
    const { mgs: m, mods, result } = out;
    const ft = mods.engine.feetText, { tText, sText } = mods.names;
    const at = milesWords(m.central.at_mi);
    const values = (c) => `T ${tText(c.T)} ft²/day, S ${sText(c.S)}`;
    const rating = m.rating.value === null || m.rating.value === undefined ? "not available"
      : `${m.rating.value} of 5, where 1 is strongest${m.rating.words ? `: ${lowerFirst(m.rating.words)}` : ""}.`;
    const test = m.site_test.needed ? `Needed: ${m.site_test.reasons.map(plain).join("; ")}.` : "Not called for by these rules.";
    const used = m.values_used;
    const usedText = used.source === "county_workbook"
      ? `${plain(used.label)}: the ${used.county} County ${plain(used.slot)} row, ${plain(used.aquifer)}, method ${plain(used.method)}. Values ${plain(used.values_version)}.`
      : "The statewide map: the county values file has no row for this aquifer here.";
    const ring = (result.rings || []).find((r) => r.mi === m.central.at_mi);
    const rows = [
      ["Worst case (low T)", el("span", {}, el("b", {}, `${ft(m.worst.drop_ft_at_check)} ft`), ` ${at} away. ${values(m.worst)}.`), "worst"],
      ["Central value", el("span", {}, el("b", {}, `${ft(m.central.drop_ft_at_check)} ft`), `, range ${ft(m.central.range.low_ft)} to ${ft(m.central.range.high_ft)} ft. ${values(m.central)}.`), "central"],
      ["Evidence rating", rating, "rating"],
      ["Site test", el("span", {}, el("b", {}, test), m.site_test.note ? el("span", { class: "sd-facts__more" }, plain(m.site_test.note)) : null), "site-test"],
      ["Values used", usedText, "values"],
    ];
    if (ring && used.source === "county_workbook") {
      // The second answer only. The worst case and central value above come from the county workbook (DEC-85).
      rows.push(["Statewide map", `${ft(ring.p50)} ft ${at} away, likely ${ft(ring.p10)} to ${ft(ring.p90)} ft. This is the second answer, worked out from the statewide rock and sand maps. The worst case and central value above come from the DNR county workbook.`, "grid"]);
    }
    return el("dl", { class: "sd-facts" }, ...rows.map(([k, v, id]) => el("div", { "data-fact": id }, el("dt", {}, k), el("dd", {}, v))));
  }
  const lowerFirst = (text) => { const t = plain(text); return t ? t[0].toLowerCase() + t.slice(1) : t; };

  /* Rule G: both runs, when the two value sources are more than 3 times apart; rule F's karst runs. */
  function disagreementPart(out) {
    const { mgs: m, mods } = out;
    const ft = mods.engine.feetText;
    const lines = [];
    if (m.disagreement) {
      lines.push(el("p", {}, el("span", { class: "sd-flag" }, "DISAGREEMENT"), " ", plain(m.disagreement.text)));
      if (m.disagreement.also && m.disagreement.also.text) lines.push(el("p", {}, plain(m.disagreement.also.text)));
    }
    if (m.karst) {
      lines.push(el("p", {}, `Karst storage runs (rule F): S ${mods.names.sText(m.karst.low_S.S)} gives ${ft(m.karst.low_S.drop_ft_at_check)} ft and S ${mods.names.sText(m.karst.high_S.S)} gives ${ft(m.karst.high_S.drop_ft_at_check)} ft ${milesWords(m.central.at_mi)} away.`));
    }
    return lines.length ? el("div", { class: "sd-split" }, ...lines) : null;
  }

  /* The drop at each distance the engine works out: central, worst case and the statewide map. */
  function ringTable(out) {
    const { mgs: m, mods, result, plan } = out;
    const ft = mods.engine.feetText;
    const byMi = (rings, mi) => (rings || []).find((r) => r.mi === mi);
    const table = el("table", { class: "sd-table" });
    table.append(el("caption", { class: "visually-hidden" }, `The drop after ${whole(plan.days)} days at each distance from the well, in feet`),
      el("thead", {}, el("tr", {}, ...["Miles from the well", "Central value, ft", "Worst case (low T), ft", "Statewide map, ft"].map((h) => el("th", { scope: "col" }, h)))));
    const body = el("tbody");
    for (const ring of m.central.rings) {
      const worst = byMi(m.worst.rings, ring.mi), grid = byMi(result.rings, ring.mi);
      const row = el("tr", { class: ring.mi === m.central.at_mi ? "is-read" : null },
        el("th", { scope: "row" }, String(ring.mi)), el("td", {}, ft(ring.drop_ft)), el("td", {}, worst ? ft(worst.drop_ft) : "not available"), el("td", {}, grid ? ft(grid.p50) : "not available"));
      body.append(row);
    }
    table.append(body);
    return el("div", { class: "sd-table-wrap" }, table);
  }

  /* The well and its aquifer, the wells on record, drought and nearby pumping. */
  function wellLines(out) {
    const { result, mgs: m, mods } = out;
    const ft = mods.engine.feetText, w = result.well || {};
    const lines = [];
    if (w.unit_name && Number.isFinite(w.open_from_ft) && Number.isFinite(w.open_to_ft)) {
      const water = Number.isFinite(w.static_ft) ? ` Water stands ${whole(w.static_ft)} ft down before pumping.` : "";
      lines.push(`The well draws from the ${plain(w.unit_name)}, open from ${whole(w.open_from_ft)} to ${whole(w.open_to_ft)} ft.${water}`);
    }
    const c = result.counts;
    if (c && Number.isFinite(c.total)) {
      const kinds = Object.entries(c.by_kind || {}).filter(([, n]) => n > 0)
        .map(([kind, n]) => `${whole(n)} ${n === 1 ? mods.marks.wellKind(kind).name.toLowerCase() : mods.marks.wellKind(kind).many}`);
      const radius = result.scenario && result.scenario.radius_mi;
      lines.push(`The drawdown engine counts ${whole(c.total)} well${c.total === 1 ? "" : "s"} on record within ${radius} miles${kinds.length ? `: ${listText(kinds)}` : ""}. Of these, ${whole(c.same_aquifer)} draw${c.same_aquifer === 1 ? "s" : ""} from the pumped aquifer.`);
    }
    if (m.drought && m.drought.note) lines.push(plain(m.drought.note));
    const near = m.nearby_pumping;
    if (near && near.available && near.wells.length && m.central.with_nearby_pumping_ft !== null) {
      lines.push(`With the ${whole(near.wells.length)} nearby pumping well${near.wells.length === 1 ? "" : "s"} that ha${near.wells.length === 1 ? "s" : "ve"} a public rate added, the central value is ${ft(m.central.with_nearby_pumping_ft)} ft and the worst case ${ft(m.worst.with_nearby_pumping_ft)} ft.`);
    } else if (near && near.note) {
      lines.push(plain(firstSentence(near.note)));
    }
    return lines.map((text) => el("p", { class: "sd-line" }, text));
  }
  const listText = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);
  const firstSentence = (text) => { const m = /^(.+?\.)(\s|$)/.exec(String(text)); return m ? m[1] : String(text); };

  /* The method, the versions and the date of the data, and the methods page. */
  function sourceLine(out) {
    const { result } = out;
    const meta = result.meta || {}, method = result.method || {};
    const date = atlas().longDate(meta.data_date) || "not available";
    return el("p", { class: "sd-src" },
      `Method ${plain(method.code)}: ${plain(method.equation)}. Engine ${plain(meta.engine_version)}, values ${plain(meta.values_version || "not available")}, data of ${date}. `,
      el("a", { href: `${TOOL}methods.html` }, "Methods and math"), ".");
  }

  /* No drop could be given (the well may not reach water, or one well cannot make the amount). */
  function noAnswerPart(out) {
    const h = out.result.headline || {};
    const problems = (out.result.problems || []).map(plain).join(" ");
    return el("p", { class: "sd-lede" }, [plain(h.answer), plain(h.range), problems].filter(Boolean).join(" "));
  }

  // ---- Figure: the ring map ------------------------------------------------------------------------
  // The map is 440 units square, drawn at 440 px so its text keeps its size;
  // the band outside the neat line carries the degree figures.
  const MAP = { size: 440, band: 26, reach_mi: 11.2, labelW: 108, labelH: 22, labelGap: 6, leaderDeg: 70 };

  function ringFigure(out) {
    const { mgs: m, plan, mods } = out;
    const ft = mods.engine.feetText;
    const { svg: body, named } = ringMap(out);
    const ringsText = MAP_RINGS_MI.map((mi) => `${milesWords(mi)}: ${ft(dropAt(m.central.rings, mi))} ft`).join("; ");
    const figure = atlas().figure({
      plate: 7, title: `The drop at 1, 2, 5 and 10 miles from the well after ${whole(plan.days)} days, central value.`,
      caption: `Each ring is labeled with the drop at its distance (${ringsText}). The ${milesAdjective(m.central.at_mi)} ring, where this section reads the drop, is tinted. Wells on record within ${out.result.scenario.radius_mi} miles, from the drawdown engine; filled marks draw from the pumped aquifer${named ? ", and the one named is the well with the largest high-case drop at drought water levels" : ""}. Hover a well for what it is. Town names © OpenStreetMap contributors.`,
      body: [body, wellKey(out)],
    });
    figure.classList.add("sd-figure", "sd-figure--map");
    return figure;
  }
  const dropAt = (rings, mi) => { const r = (rings || []).find((x) => x.mi === mi); return r ? r.drop_ft : null; };

  function ringMap(out) {
    const { mgs: m, site, result, mods } = out;
    const { size, band, reach_mi } = MAP;
    const box = { x: band, y: band, width: size - 2 * band, height: size - 2 * band };
    const k = box.width / 2 / reach_mi;                          // units per mile
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    const origin = site.point;
    const toXY = (lat, lon) => { const f = mods.engine.feetFrom(origin, { lat, lon }); return [cx + (f.x / 5280) * k, cy - (f.y / 5280) * k]; };
    const id = `sd${(drawCount += 1)}`;
    const ft = mods.engine.feetText;

    const svg = svgEl("svg", { class: "sd-map", viewBox: `0 0 ${size} ${size}`, width: size, height: size, role: "img", "aria-labelledby": `${id}-t` });
    const title = svgEl("title", { id: `${id}-t` });
    title.textContent = `Rings at ${MAP_RINGS_MI.join(", ")} miles around the main withdrawal point, labeled with the central drop: ${MAP_RINGS_MI.map((mi) => `${milesWords(mi)}, ${ft(dropAt(m.central.rings, mi))} ft`).join("; ")}.`;
    svg.append(title);
    const defs = svgEl("defs");
    const clipPath = svgEl("clipPath", { id: `${id}-c` });
    clipPath.append(svgEl("rect", { x: box.x, y: box.y, width: box.width, height: box.height }));
    defs.append(clipPath);
    svg.append(defs);
    svg.append(svgEl("rect", { class: "sd-map__ground", x: box.x, y: box.y, width: box.width, height: box.height }));
    const inside = svgEl("g", { "clip-path": `url(#${id}-c)` });
    svg.append(inside);

    // Rivers and streams, thicker for the bigger ones. Every line is kept
    // (lines), so no name is set across a river.
    const named = [], lines = [];
    for (const stream of site.streams || []) {
      const big = Number(stream.order) >= 5;
      for (const line of stream.lines || []) {
        if (!Array.isArray(line) || line.length < 2) continue;
        const pts = line.map(([lon, lat]) => toXY(lat, lon));
        lines.push(pts);
        inside.append(svgEl("path", { class: `sd-map__river${big ? " sd-map__river--big" : ""}`, d: "M" + pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L") }));
        if (stream.name) named.push({ name: plain(stream.name), order: Number(stream.order) || 0, flow: Number(stream.mean_cfs) || 0, pts });
      }
    }
    // The rings, the reading ring tinted under the others.
    const read = m.central.at_mi;
    if (MAP_RINGS_MI.includes(read)) inside.append(svgEl("circle", { class: "sd-map__read", cx, cy, r: (read * k).toFixed(1) }));
    for (const mi of MAP_RINGS_MI) inside.append(svgEl("circle", { class: `sd-map__ring${mi === read ? " is-read" : ""}`, cx, cy, r: (mi * k).toFixed(1) }));

    // The wells on record: shape by kind, filled when in the pumped aquifer.
    const wells = [], wellAt = new Map();
    for (const n of [...(result.neighbors || [])].sort((a, b) => Number(a.same_aquifer) - Number(b.same_aquifer))) {
      if (!Number.isFinite(n.lat) || !Number.isFinite(n.lon)) continue;
      const [x, y] = toXY(n.lat, n.lon);
      wells.push([x, y]);
      if (n.id) wellAt.set(n.id, [x, y]);
      const mark = mods.marks.wellKind(n.kind);
      const g = svgEl("g", { class: `sd-map__well${n.same_aquifer ? " is-same" : ""}`, transform: `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${n.same_aquifer ? 0.78 : 0.62})` });
      g.append(svgEl("path", { d: mark.path }));
      const tip = svgEl("title");
      tip.textContent = wellTip(n, mark);
      g.append(tip);
      inside.append(g);
    }
    // The pumping well: the survey's own site mark.
    inside.append(svgEl("circle", { class: "sd-map__site", cx, cy, r: 6.5 }));

    // Ring labels in a ruled column at the upper right, each on a leader to
    // its own ring at one bearing, so no two leaders cross.
    const taken = [], leaderLines = [];
    const colX = box.x + box.width - MAP.labelW - 10;
    const leaders = svgEl("g", { class: "sd-map__labels" });
    [...MAP_RINGS_MI].sort((a, b) => b - a).forEach((mi, i) => {
      const y = box.y + 12 + i * (MAP.labelH + MAP.labelGap);
      const a = (MAP.leaderDeg * Math.PI) / 180;
      const px = cx + mi * k * Math.cos(a), py = cy - mi * k * Math.sin(a);
      leaders.append(svgEl("path", { class: "at-map-leader", d: `M${colX} ${(y + MAP.labelH / 2).toFixed(1)}L${px.toFixed(1)} ${py.toFixed(1)}` }),
        svgEl("circle", { class: "sd-map__tick", cx: px.toFixed(1), cy: py.toFixed(1), r: 2.6 }),
        svgEl("rect", { class: `sd-map__label${mi === read ? " is-read" : ""}`, x: colX, y, width: MAP.labelW, height: MAP.labelH }),
        svgText({ class: `sd-map__labeltext${mi === read ? " is-read" : ""}`, x: colX + 8, y: y + 15.5 }, `${mi} mi: ${ft(dropAt(m.central.rings, mi))} ft`));
      taken.push({ x: colX - 4, y: y - 4, w: MAP.labelW + 8, h: MAP.labelH + 8 });
      leaderLines.push([[colX, y + MAP.labelH / 2], [px, py]]);
    });
    svg.append(leaders);

    // The scale bar (0, 2, 4 miles) at the lower left and north at the lower right.
    const sx = box.x + 16, sy = box.y + box.height - 18;
    const scale = svgEl("g", { class: "sd-map__scale" });
    for (let i = 0; i < 2; i += 1) scale.append(svgEl("rect", { class: i === 0 ? "is-dark" : "", x: (sx + i * 2 * k).toFixed(1), y: sy, width: (2 * k).toFixed(1), height: 5 }));
    [["0", 0], ["2", 2], ["4 mi", 4]].forEach(([words, mi]) => scale.append(svgText({ class: "at-map-scale", x: (sx + mi * k).toFixed(1), y: sy - 5, "text-anchor": "middle" }, words)));
    svg.append(scale);
    taken.push({ x: sx - 12, y: sy - 20, w: 4 * k + 32, h: 30 });
    const nx = box.x + box.width - 22, ny = box.y + box.height - 40;
    const north = svgEl("g", { class: "sd-map__north" });
    north.append(svgEl("path", { d: `M${nx} ${ny}l-6 16l6 -4l6 4z` }), svgText({ class: "at-map-scale", x: nx, y: ny + 30, "text-anchor": "middle" }, "N"));
    svg.append(north);
    taken.push({ x: nx - 12, y: ny - 4, w: 24, h: 40 });
    taken.push({ x: cx - 12, y: cy - 12, w: 24, h: 24 });

    // Then, in this order, each where it fits and never over another label,
    // a well, the site or a river line: the hardest-hit well's callout, the
    // river names, and the town names.
    // River names keep off every river line and leader; town names and the callout only off the leaders
    // (they may cross a creek, as on Plate 8, with the halo keeping them readable).
    const room = { box, taken, wells, lines: lines.concat(leaderLines), leaders: leaderLines };
    const callout = hardestCallout(out, wellAt, room);
    for (const label of riverLabels(named, room)) {
      inside.append(svgText({ class: "at-map-water sd-map__water", x: label.x.toFixed(1), y: label.y.toFixed(1) }, label.name));
    }
    const townMarks = svgEl("g", { class: "sd-map__towns" });
    for (const town of townLabels(out.towns || [], toXY, { ...room, cx, cy })) {
      townMarks.append(svgEl("rect", { class: "sd-map__town", x: (town.x - 3).toFixed(1), y: (town.y - 3).toFixed(1), width: 6, height: 6 }),
        svgText({ class: "sd-map__townname", x: town.tx.toFixed(1), y: town.ty.toFixed(1), "text-anchor": town.anchor }, town.name));
    }
    inside.append(townMarks);
    if (callout) {
      const words = svgEl("g", { class: "sd-map__callout" });
      callout.lines.forEach((line, i) => words.append(svgText({ class: i === 0 ? "sd-map__callout1" : "sd-map__callout2", x: callout.tx.toFixed(1), y: (callout.ty + i * 16).toFixed(1), "text-anchor": callout.anchor }, line)));
      inside.append(words);
    }

    // The atlas's neat line and degree ticks (every 0.1 degree), the crosses under the marks.
    atlas().neatLine(svg, box);
    const span = { west: origin.lon - 0.4, east: origin.lon + 0.4, south: origin.lat - 0.3, north: origin.lat + 0.3 };
    const grat = atlas().graticule(svg, ([lon, lat]) => toXY(lat, lon), 0.1, { box, extent: span, minGap: 56 });
    if (grat && grat.crosses) inside.insertBefore(grat.crosses, inside.querySelector(".sd-map__read, .sd-map__ring"));
    // named: whether a well is named on the map (the caption says so only then).
    return { svg, named: Boolean(callout) };
  }

  /* A well's name on hover: what it is, how far, how deep, and its rock. */
  function wellTip(n, mark) {
    const where = Number.isFinite(n.dist_mi) ? `, ${n.dist_mi.toFixed(1)} mi ${n.bearing || ""}`.trimEnd() : "";
    const deep = Number.isFinite(n.depth_ft) ? `, ${whole(n.depth_ft)} ft deep` : "";
    const rock = n.same_aquifer ? ", draws from the pumped aquifer" : ", draws from other rock (not estimated here)";
    return `${plain(n.name) || mark.name}${where}${deep}${rock}`;
  }

  // ---- Placing words on the ring map ---------------------------------------------------------
  // Every name is kept one label height inside the neat line, never over
  // another label, a well mark, the site or a river line, and drawn with a
  // halo in the map's paper color. A name that fits nowhere is left out.
  const LABEL_H = 17;
  const UI_FONT = "'Archivo', 'Segoe UI', 'Helvetica Neue', Arial, sans-serif";

  /* True when rectangle r touches anything already on the map. pad: room kept around well marks. */
  function blocked(r, { box, taken, wells, lines }, { inset = LABEL_H, pad = 6, skipWell = null } = {}) {
    if (r.x < box.x + inset || r.y < box.y + inset || r.x + r.w > box.x + box.width - inset || r.y + r.h > box.y + box.height - inset) return true;
    if (taken.some((t) => r.x < t.x + t.w && t.x < r.x + r.w && r.y < t.y + t.h && t.y < r.y + r.h)) return true;
    if (wells.some(([x, y]) => (x !== (skipWell && skipWell[0]) || y !== (skipWell && skipWell[1])) && x > r.x - pad && x < r.x + r.w + pad && y > r.y - pad && y < r.y + r.h + pad)) return true;
    return lines.some((pts) => crossesLine(pts, r));
  }

  /* True when a drawn line (a list of [x, y] points) passes through rectangle r. */
  function crossesLine(pts, r) {
    const inside = ([x, y]) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
    for (let i = 1; i < pts.length; i += 1) {
      const a = pts[i - 1], b = pts[i];
      // Segments wholly to one side of the rectangle are skipped quickly.
      if (Math.max(a[0], b[0]) < r.x || Math.min(a[0], b[0]) > r.x + r.w || Math.max(a[1], b[1]) < r.y || Math.min(a[1], b[1]) > r.y + r.h) continue;
      if (inside(a) || inside(b)) return true;
      const edges = [[[r.x, r.y], [r.x + r.w, r.y]], [[r.x, r.y + r.h], [r.x + r.w, r.y + r.h]], [[r.x, r.y], [r.x, r.y + r.h]], [[r.x + r.w, r.y], [r.x + r.w, r.y + r.h]]];
      if (edges.some(([c, d]) => segmentsCross(a, b, c, d))) return true;
    }
    return false;
  }
  function segmentsCross(a, b, c, d) {
    const side = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
    return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
  }

  /*
    River names: for each named river (bigger first, up to three names),
    the first spot along its line, from the middle of what shows outward,
    just above or below the line and to either side, where the name fits.
  */
  function riverLabels(named, room) {
    const placed = [];
    const seen = new Set();
    const rivers = named.sort((a, b) => b.order - a.order || b.flow - a.flow);
    for (const river of rivers) {
      if (seen.has(river.name) || seen.size >= 3) continue;
      // The name's width as drawn: the font, its letter spacing (0.03 em) and its halo.
      const width = textWidth(river.name, "italic 15px 'Source Serif 4', Georgia, serif") + 0.45 * river.name.length + 4;
      const { box } = room;
      const shown = river.pts.filter(([x, y]) => x > box.x + LABEL_H && x < box.x + box.width - LABEL_H && y > box.y + LABEL_H && y < box.y + box.height - LABEL_H);
      if (shown.length < 2) continue;
      const mid = Math.floor(shown.length / 2);
      const order = shown.map((_, i) => i).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid));
      // Baselines just above the line (-6) or below it (+19), the name starting at the point or ending there.
      const spots = [[5, -6], [5, 19], [-5 - width, -6], [-5 - width, 19]];
      search: for (const i of order) {
        const [x, y] = shown[i];
        for (const [dx, dy] of spots) {
          const r = { x: x + dx, y: y + dy - 13, w: width, h: LABEL_H };
          if (blocked(r, { ...room, taken: room.taken.concat(placed) })) continue;
          placed.push(r);
          room.taken.push(r);
          seen.add(river.name);
          river.label = { name: river.name, x: x + dx, y: y + dy };
          break search;
        }
      }
    }
    return rivers.filter((r) => r.label).map((r) => r.label).filter((l, i, all) => all.findIndex((o) => o.name === l.name) === i);
  }

  /*
    Town names (biggest first, up to five) from Plate 8's towns overlay: a
    small square at the town, its name beside it on the first side that is
    clear (right, left, above, below). Towns at the site itself are left out.
  */
  function townLabels(list, toXY, room) {
    const { box, cx, cy } = room;
    const out = [];
    const near = list.map((t) => ({ ...t, xy: toXY(t.lat, t.lon) }))
      .filter(({ xy: [x, y] }) => x > box.x + 10 && x < box.x + box.width - 10 && y > box.y + 10 && y < box.y + box.height - 10 && Math.hypot(x - cx, y - cy) > 18)
      .sort((a, b) => b.pop - a.pop);
    for (const town of near) {
      if (out.length >= 5) break;
      const [x, y] = town.xy;
      const name = plain(town.name);
      const w = textWidth(name, `500 13.5px ${UI_FONT}`) + 4;
      const mark = { x: x - 4, y: y - 4, w: 8, h: 8 };
      if (blocked(mark, { ...room, lines: room.leaders }, { inset: 6, pad: 3 })) continue;
      const sides = [
        { r: { x: x + 7, y: y - 9, w, h: LABEL_H }, tx: x + 9, ty: y + 4.5, anchor: "start" },
        { r: { x: x - 7 - w, y: y - 9, w, h: LABEL_H }, tx: x - 9, ty: y + 4.5, anchor: "end" },
        { r: { x: x - w / 2, y: y - 24, w, h: LABEL_H }, tx: x, ty: y - 11, anchor: "middle" },
        { r: { x: x - w / 2, y: y + 6, w, h: LABEL_H }, tx: x, ty: y + 19, anchor: "middle" },
      ];
      const side = sides.find((s) => !blocked(s.r, { ...room, lines: room.leaders }, { inset: 4 }));
      if (!side) continue;
      room.taken.push(mark, side.r);
      out.push({ name, x, y, tx: side.tx, ty: side.ty, anchor: side.anchor });
    }
    return out;
  }

  /*
    The hardest-hit well's callout: the well in the pumped aquifer with the
    largest high-case drop in the drought comparison (result.mgs_method,
    the county values), named with its distance and that drop, beside its
    mark. None when the comparison has no such well.
  */
  function hardestCallout(out, wellAt, room) {
    const { mgs: m, mods } = out;
    const compared = ((m.drought && m.drought.wells) || []).filter((w) => Number.isFinite(w.high_case_drop_ft) && wellAt.has(w.id));
    if (!compared.length) return null;
    const well = compared.reduce((a, b) => (b.high_case_drop_ft > a.high_case_drop_ft ? b : a));
    const [x, y] = wellAt.get(well.id);
    const lines = [plain(well.label), `high case: drops ${mods.engine.feetText(well.high_case_drop_ft)} ft`];
    const w = Math.max(textWidth(lines[0], `650 13.5px ${UI_FONT}`), textWidth(lines[1], `400 13.5px ${UI_FONT}`)) + 6;
    const sides = [
      { r: { x: x - 10 - w, y: y - 8, w, h: 34 }, tx: x - 10, ty: y + 5, anchor: "end" },
      { r: { x: x + 10, y: y - 8, w, h: 34 }, tx: x + 10, ty: y + 5, anchor: "start" },
      { r: { x: x - w / 2, y: y + 10, w, h: 34 }, tx: x, ty: y + 23, anchor: "middle" },
      { r: { x: x - w / 2, y: y - 44, w, h: 34 }, tx: x, ty: y - 31, anchor: "middle" },
    ];
    const side = sides.find((s) => !blocked(s.r, { ...room, lines: room.leaders }, { inset: 4, pad: 4, skipWell: [x, y] }));
    if (!side) return null;
    room.taken.push(side.r);
    return { lines, tx: side.tx, ty: side.ty, anchor: side.anchor };
  }
  let measurer = null;
  function textWidth(text, font) {
    measurer = measurer || document.createElement("canvas").getContext("2d");
    if (!measurer) return text.length * 8;
    measurer.font = font;
    return measurer.measureText(text).width;
  }

  /* The key under the map: each kind of well, how many, how many in the pumped aquifer. */
  function wellKey(out) {
    const { result, mods } = out;
    const kinds = new Map();
    for (const n of result.neighbors || []) {
      const k = kinds.get(n.kind) || { total: 0, same: 0 };
      k.total += 1;
      if (n.same_aquifer) k.same += 1;
      kinds.set(n.kind, k);
    }
    // Symbols are this file's own markup (a shape from Plate 8's marks), never data.
    const symbol = (kind, same) => `<svg width="16" height="16" viewBox="-8 -8 16 16" aria-hidden="true" focusable="false"><path class="sd-key__mark${same ? " is-same" : ""}" d="${mods.marks.wellKind(kind).path}"/></svg>`;
    const items = [...kinds.entries()].sort((a, b) => b[1].total - a[1].total).map(([kind, k]) => ({
      id: kind, symbol: symbol(kind, k.same > 0), words: mods.marks.wellKind(kind).name,
      detail: k.same ? `${whole(k.same)} in the pumped aquifer (filled)` : "Other rock, not estimated (open)", count: k.total,
    }));
    const total = items.reduce((a, b) => a + b.count, 0);
    const key = atlas().ruledKey(items, { title: "Key: wells on record", countLabel: "Wells", total: { words: `Within ${result.scenario.radius_mi} miles`, count: total } });
    key.classList.add("sd-key");
    // The site mark has no count, so it is named in the key's note.
    key.append(el("p", { class: "at-key__note" }, "The red ring is the main withdrawal point, the pumped well."));
    return key;
  }

  // ---- Figure: the drop profile ------------------------------------------------------------------
  const PROFILE = { w: 440, h: 252, left: 46, right: 18, top: 16, bottom: 196, maxMi: 10 };

  function profileFigure(out) {
    const { mgs: m, plan, mods } = out;
    const ft = mods.engine.feetText;
    const figure = atlas().figure({
      plate: 7, title: `The drop with distance after ${whole(plan.days)} days, drawn downward like the cone it makes.`,
      caption: `The solid line is the central value, the dashed line the worst case (low T); hatching lies between them. Dots are the engine's results at ${listText(m.central.rings.map((r) => String(r.mi)))} miles; the lines join them. The gold dot is the central value at ${milesWords(m.central.at_mi)}, ${ft(m.central.drop_ft_at_check)} ft; the ringed dot is the worst case there, ${ft(m.worst.drop_ft_at_check)} ft.`,
      body: [profile(out), profileKey()],
    });
    figure.classList.add("sd-figure", "sd-figure--profile");
    return figure;
  }

  function profile(out) {
    const { mgs: m, mods } = out;
    const ft = mods.engine.feetText;
    const P = PROFILE;
    const id = `sd${(drawCount += 1)}`;
    const central = m.central.rings.filter((r) => Number.isFinite(r.drop_ft));
    const worst = m.worst.rings.filter((r) => Number.isFinite(r.drop_ft));
    const top = niceTop(Math.max(...central.concat(worst).map((r) => r.drop_ft), 1));
    const X = (mi) => P.left + (mi / P.maxMi) * (P.w - P.left - P.right);
    const Y = (f) => P.top + (Math.min(f, top) / top) * (P.bottom - P.top);
    const svg = svgEl("svg", { class: "sd-profile", viewBox: `0 0 ${P.w} ${P.h}`, width: P.w, height: P.h, role: "img", "aria-labelledby": `${id}-t` });
    const title = svgEl("title", { id: `${id}-t` });
    title.textContent = `Drop with distance: central value ${central.map((r) => `${ft(r.drop_ft)} ft at ${r.mi} mi`).join(", ")}; worst case ${worst.map((r) => `${ft(r.drop_ft)} ft at ${r.mi} mi`).join(", ")}.`;
    svg.append(title);
    const defs = svgEl("defs");
    const hatch = svgEl("pattern", { id: `${id}-h`, patternUnits: "userSpaceOnUse", width: 6, height: 6, patternTransform: "rotate(45)" });
    hatch.append(svgEl("path", { class: "sd-profile__hatch", d: "M0 0V6" }));
    defs.append(hatch);
    svg.append(defs);
    svg.append(svgEl("rect", { class: "sd-profile__ground", x: P.left, y: P.top, width: P.w - P.left - P.right, height: P.bottom - P.top }));

    // Depth lines and their figures: 0 ft at the top, deeper down.
    for (const f of niceSteps(top)) {
      svg.append(svgEl("path", { class: `sd-profile__grid${f === 0 ? " is-zero" : ""}`, d: `M${P.left} ${Y(f).toFixed(1)}H${P.w - P.right}` }),
        svgText({ class: "at-gr", x: P.left - 7, y: (Y(f) + 4).toFixed(1), "text-anchor": "end" }, f === 0 ? "0 ft" : whole(f)));
    }
    // Distance ticks at the rings on the map.
    for (const mi of [0, ...MAP_RINGS_MI]) {
      svg.append(svgEl("path", { class: "sd-profile__tick", d: `M${X(mi).toFixed(1)} ${P.bottom}v5` }),
        svgText({ class: "at-gr", x: (X(mi) - (mi === P.maxMi ? 0 : 0)).toFixed(1), y: P.bottom + 18, "text-anchor": mi === P.maxMi ? "end" : "middle" }, mi === P.maxMi ? `${mi} mi` : String(mi)));
    }
    svg.append(svgText({ class: "at-gr sd-profile__axis", x: (P.left + (P.w - P.left - P.right) / 2).toFixed(1), y: P.h - 6, "text-anchor": "middle" }, "Miles from the well"));

    // The hatched band between the two lines, then the lines.
    const c = curve(central), wc = curve(worst);
    const toPath = (pts) => pts.map(([mi, f], i) => `${i ? "L" : "M"}${X(mi).toFixed(1)} ${Y(f).toFixed(1)}`).join("");
    svg.append(svgEl("path", { class: "sd-profile__band", d: `${toPath(c)}${toPath([...wc].reverse()).replace(/^M/, "L")}Z` }));
    svg.append(svgEl("path", { class: "sd-profile__band-hatch", d: `${toPath(c)}${toPath([...wc].reverse()).replace(/^M/, "L")}Z`, fill: `url(#${id}-h)` }));
    svg.append(svgEl("path", { class: "sd-profile__worst", d: toPath(wc) }), svgEl("path", { class: "sd-profile__central", d: toPath(c) }));

    // Dots on the central line at the map's rings; the reading in gold, with its label.
    for (const r of central.filter((x) => MAP_RINGS_MI.includes(x.mi))) {
      const on = r.mi === m.central.at_mi;
      svg.append(svgEl("circle", { class: `sd-profile__dot${on ? " is-read" : ""}`, cx: X(r.mi).toFixed(1), cy: Y(r.drop_ft).toFixed(1), r: on ? 5.5 : 3.4 }));
    }
    // The two readings at the reading distance, each labeled where its words
    // touch neither line, the frame nor the other label.
    const read = m.central.at_mi;
    const atCentral = central.find((r) => r.mi === read), atWorst = worst.find((r) => r.mi === read);
    if (atWorst) svg.append(svgEl("circle", { class: "sd-profile__dot is-worst", cx: X(read).toFixed(1), cy: Y(atWorst.drop_ft).toFixed(1), r: 3.6 }));
    const lines = [c, wc].map((pts) => pts.map(([mi, f]) => [X(mi), Y(f)]));
    const frame = { x: P.left + 2, y: P.top + 2, w: P.w - P.left - P.right - 4, h: P.bottom - P.top - 4 };
    const placed = [];
    for (const [ring, words] of [[atCentral, `${ft(atCentral && atCentral.drop_ft)} ft, central`], [atWorst, `${ft(atWorst && atWorst.drop_ft)} ft, worst case`]]) {
      if (!ring) continue;
      const x = X(ring.mi), y = Y(ring.drop_ft);
      const spot = labelSpot(x, y, textWidth(words, "600 13.5px Archivo, sans-serif") + 2, { lines, placed, frame });
      if (!spot) continue;
      placed.push(spot);
      if (spot.far) svg.append(svgEl("path", { class: "at-map-leader", d: `M${(spot.x - 3).toFixed(1)} ${(spot.y + spot.h / 2).toFixed(1)}L${x.toFixed(1)} ${y.toFixed(1)}` }));
      svg.append(svgText({ class: "sd-profile__label at-map-value", x: spot.x.toFixed(1), y: (spot.y + spot.h - 3).toFixed(1) }, words));
    }
    return svg;
  }

  /* Where a label of width w fits beside the point (x, y): the first of a
     few spots round it whose box stays in the frame and clear of the lines
     and the labels already set. null when none fits (the caption and the
     table still give the number). */
  function labelSpot(x, y, w, { lines, placed, frame }) {
    const h = 16;
    const tries = [[10, -h - 4], [10, 6], [10, -h / 2], [10, 20], [-w - 10, 6], [-w - 10, -h - 4], [10, 34], [10, 48], [-w / 2, 12], [-w / 2, -h - 10]];
    const near = (box) => lines.some((pts) => pts.some(([px, py], i) => {
      if (!i) return false;
      const [qx, qy] = pts[i - 1];
      for (let t = 0; t <= 1; t += 0.1) {
        const sx = qx + (px - qx) * t, sy = qy + (py - qy) * t;
        if (sx > box.x - 2 && sx < box.x + box.w + 2 && sy > box.y - 2 && sy < box.y + box.h + 2) return true;
      }
      return false;
    }));
    const fits = (box) => !(box.x < frame.x || box.y < frame.y || box.x + box.w > frame.x + frame.w || box.y + box.h > frame.y + frame.h)
      && !placed.some((o) => box.x < o.x + o.w + 4 && o.x < box.x + box.w + 4 && box.y < o.y + o.h + 4 && o.y < box.y + box.h + 4)
      && Math.hypot(Math.max(box.x - x, 0, x - box.x - box.w), Math.max(box.y - y, 0, y - box.y - box.h)) >= 4
      && !near(box);
    for (const [dx, dy] of tries) {
      const box = { x: x + dx, y: y + dy, w, h };
      if (fits(box)) return box;
    }
    // Nothing fits beside the dot: the nearest clear spot to its right and
    // below, joined to the dot by a leader.
    const spots = [];
    for (let bx = x + 12; bx + w <= frame.x + frame.w; bx += 8) {
      for (let by = frame.y; by + h <= frame.y + frame.h; by += 6) spots.push({ x: bx, y: by, w, h, far: true });
    }
    spots.sort((a, b) => Math.hypot(a.x - x, a.y + h / 2 - y) - Math.hypot(b.x - x, b.y + h / 2 - y));
    return spots.find(fits) || null;
  }

  /* Points along a line of drops for drawing: between two worked-out
     distances the drop is joined smoothly against the log of distance (as
     drawdown falls off with distance), from the first ring out to 10 miles. */
  function curve(rings) {
    const pts = [];
    for (let i = 0; i < rings.length - 1; i += 1) {
      const a = rings[i], b = rings[i + 1];
      for (let s = 0; s < 8; s += 1) {
        const t = s / 8, mi = Math.exp(Math.log(a.mi) + t * (Math.log(b.mi) - Math.log(a.mi)));
        pts.push([mi, a.drop_ft + t * (b.drop_ft - a.drop_ft)]);
      }
    }
    const last = rings[rings.length - 1];
    if (last) pts.push([last.mi, last.drop_ft]);
    return pts.filter(([mi]) => mi <= PROFILE.maxMi + 1e-9);
  }
  /* A round number at or above v for the depth axis, and the steps to it. */
  function niceTop(v) {
    const p = 10 ** Math.floor(Math.log10(v));
    const m = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((x) => x * p >= v);
    return m * p;
  }
  function niceSteps(top) {
    const p = 10 ** Math.floor(Math.log10(top));
    const step = [p / 5, p / 4, p / 2, p, 2 * p].find((s) => top / s <= 5) || top;
    const out = [];
    for (let f = 0; f <= top + 1e-9; f += step) out.push(Number(f.toPrecision(6)));
    return out;
  }
  /* The key under the profile: the two lines, in words. */
  function profileKey() {
    const line = (cls) => `<svg width="28" height="10" viewBox="0 0 28 10" aria-hidden="true" focusable="false"><path class="${cls}" d="M1 5H27"/></svg>`;
    const key = el("ul", { class: "sd-linekey" });
    for (const [cls, words] of [["sd-profile__central", "Central value"], ["sd-profile__worst", "Worst case (low T)"]]) {
      const item = el("li", {}, el("span", { class: "sd-linekey__sym" }), words);
      item.firstChild.innerHTML = line(cls);
      key.append(item);
    }
    return key;
  }

  // ---- The part's face -----------------------------------------------------------------------------
  window.HubSurveyDrawdown = {
    mount(container, survey) { return draw(container, survey, { paper: false }); },
    print(container, survey) { return draw(container, survey, { paper: true }); },
    openLink,
    run,
    OFFLINE,
  };
})();
