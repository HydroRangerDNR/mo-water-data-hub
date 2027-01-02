// The drawdown site result's review packet and run receipt (ARCHITECTURE.md, section 7.3).
//   mountRunTools(container, { store, go })   js/site/site.js calls it once the site screen is drawn. It puts the
//                                             "Review packet and run receipt" button under the answer.
// A run receipt opens as drawdown/index.html#/site?run=<receipt>. js/store.js keeps run= (and recheck=) in the
// address as "carry" names; this file reads them. Opening one:
//   1. reads and checks the receipt (packet/receipt.js); a damaged one is said in plain words, never guessed at;
//   2. puts the saved inputs back on the site screen, through the store's own address reading;
//   3. shows the saved results as the receipt holds them, in a panel under the sentence;
//   4. offers "Re-check with today's data": the engine runs the same inputs again on today's data and the panel
//      sets the saved run and today's run side by side (packet/recheck.js). recheck=1 does this on opening.
// When the reader then changes an input, the screen no longer shows the saved run, so run= leaves the address.
// Everything happens in the browser; nothing is sent anywhere. Text from a receipt is only ever set as text
// (textContent); the comparison table comes from packet/recheck.js, which escapes every value it draws.
// This module is loaded with the site screen. A bare receipt link has no place in it, so the screen first shows
// "Pick a place first" and never calls mountRunTools; the watch at the bottom of this file opens the run then.
// Owner: survey-packet.
import { readReceipt, receiptLinks, linksFor, runAddress, siteUrl, ReceiptError, receiptChecksum, CHECK_NUMBER_NOTE } from "../../../packet/receipt.js";
import { openPacket } from "../../../packet/packet.js";
import * as hubRecheck from "../../../packet/recheck.js";
import "../../../js/scroll-boxes.js";   // window.HubScrollBoxes
import { store, readAddress } from "../store.js";
import { drawdownRun, inputsOf, siteAddress, inputsProblem } from "./run-of.js";

// A browser that saved the hub before version 1.2 answers packet/recheck.js from that copy for the first seconds after a
// publish. It has no formatResult, and an import of that name would stop the whole screen.
const { compareRuns, renderComparison, flatten, labelFor, formatValue, formatMade } = hubRecheck;
const formatResult = hubRecheck.formatResult ?? formatValue;

const METHODS = new URL("../../methods.html", import.meta.url).href;
const PANEL_ID = "rt-open";
const SOMETHING_WRONG = "Something went wrong while reading this run receipt. Reload the page to try again.";

// The run tools' own stylesheet, added once. It is not a screen stylesheet (data-screen-css), so js/main.js
// leaves it on whichever screen is showing; every rule in it is scoped to the run tools.
function addStyles() {
  if (document.querySelector("link[data-run-css]")) return;
  const link = document.createElement("link");
  link.rel = "stylesheet"; link.href = new URL("../../css/run.css", import.meta.url).href; link.dataset.runCss = "";
  document.head.append(link);
}

/** Makes an element: attrs set as attributes (or text for "text"), children as nodes or plain text. */
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === "text") node.textContent = value; else node.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of children.flat()) if (child !== null && child !== undefined && child !== false) node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  return node;
}

/** The run of the result on screen, or null while there is none. An answer still on its way is worked out first, so that the run's values and its results belong together. */
function runNow() { if (store.asked()) store.run(); return drawdownRun(store.get(), { methods: METHODS }); }

/** Inputs that differ between two input sets, by the comparison's own rule (packet/recheck.js). */
const inputsDiffer = (a, b) => compareRuns({ kind: "drawdown", inputs: a ?? {}, results: {} }, { kind: "drawdown", inputs: b ?? {}, results: {} })
  .filter((row) => row.group === "inputs" && row.changed);

// ---- the session: one reopened run at a time --------------------------------------------------------------------
// phase: "reading" the receipt; "error" (message, link); "restoring" the inputs; "ready" (the saved run is on
// screen); "rechecking"; "compared" (rows of the side-by-side comparison).
let session = null;
let drawn = 0;          // bumps on every change, so the panel is rebuilt only when there is something new to show

function update(patch) {
  if (!session) return;
  Object.assign(session, patch);
  drawn += 1;
  drawPanel();
}

/** The receipt in the address, as the store keeps it (carry.run), or null. */
const carried = (state = store.get()) => (typeof state.carry?.run === "string" && state.carry.run ? state.carry.run : null);

async function openReceipt(r) {
  const mine = session = { r, phase: "reading", saved: null, links: null, baseline: null, rows: null, fresh: null, message: "", other: null, focus: true };
  drawn += 1; drawPanel();
  let saved;
  try {
    // Read as an address part, so a run= that holds something other than a receipt is called damaged, not missing.
    saved = await readReceipt(`?run=${encodeURIComponent(r)}`);
  } catch (error) {
    if (session !== mine) return;
    if (!(error instanceof ReceiptError)) console.error(error);
    update({ phase: "error", message: error instanceof ReceiptError ? error.message : SOMETHING_WRONG, baseline: inputsKey() });
    return;
  }
  if (session !== mine) return;
  if (saved.kind !== "drawdown") {
    // A Site survey's receipt: it opens on the Site survey, with the same receipt.
    update({ phase: "error", message: "This run receipt is for a Site survey, not a drawdown site result. It opens on the Site survey.", other: { href: siteUrl(runAddress("survey", r)), text: "Open it on the Site survey" }, baseline: inputsKey() });
    return;
  }
  const problem = inputsProblem(saved.inputs);
  if (problem) { update({ phase: "error", message: problem, baseline: inputsKey() }); return; }
  const links = linksFor("drawdown", r, { sum: await receiptChecksum(saved) });
  if (session !== mine) return;
  update({ phase: "restoring", saved, links });
  restore(saved);
}

/** Puts the saved inputs on the site screen through the store's address reading, unless they are there already. */
function restore(saved) {
  const state = store.get();
  // A reload of a reopened address already has the saved inputs (the store read them from it).
  const here = state.scenario.lat !== null && !inputsDiffer(inputsOf(state.scenario, state.checkMile), saved.inputs).length;
  if (!here) {
    const extra = { ...state.carry };       // run= and recheck= stay in the address
    history.replaceState(null, "", siteAddress(saved.inputs, extra));
    readAddress();
  }
  settle(store.get());
}

/** The inputs on screen as one text, to notice when the reader changes one. */
const inputsKey = (state = store.get()) => JSON.stringify(inputsOf(state.scenario, state.checkMile));

/** Moves the session along as the store answers: the saved place opens, then the reader may change something. */
function settle(state) {
  if (!session) return;
  if (session.phase === "restoring") {
    if (state.status === "error") { update({ phase: "error", message: state.message || "The saved place did not open.", baseline: inputsKey(state) }); return; }
    if (state.status !== "ready" || !state.result) return;
    update({ phase: "ready", baseline: inputsKey(state) });
    if (state.carry?.recheck === "1") recheck();
    return;
  }
  // After the saved run is on screen (or an error is shown), a changed input means the screen shows another run.
  if (session.baseline !== null && ["ready", "compared", "error"].includes(session.phase) && state.status === "ready" && inputsKey(state) !== session.baseline) {
    const reopen = session.links?.open ?? null;
    session = null; drawn += 1;
    store.setCarry("run", null); store.setCarry("recheck", null);
    drawPanel();
    notice(reopen);
  }
}

/** Runs the same inputs again with today's data and engine, and sets the two runs side by side. */
function recheck() {
  if (!session || !session.saved || session.phase === "rechecking") return;
  update({ phase: "rechecking" });
  // The engine reruns on the files this page read for the place when it opened (today's), with today's engine.
  store.run();
  const state = store.get(), fresh = drawdownRun(state, { methods: METHODS });
  if (!fresh) { update({ phase: "ready" }); return; }
  update({ phase: "compared", fresh, rows: compareRuns(session.saved, fresh), baseline: inputsKey(state), focus: true });
  if (state.carry?.recheck !== "1") store.setCarry("recheck", "1");
}

// ---- the panel under the sentence ------------------------------------------------------------------------------
/** The site screen on show, or null. */
const screen = () => document.querySelector("#stage > .screen-site");

/** Draws the session into its panel: under the sentence, or at the top of the screen when no place is open. */
function drawPanel() {
  const host = screen();
  let panel = host?.querySelector(`#${PANEL_ID}`) ?? null;
  if (!session) { panel?.remove(); return; }
  if (!host) return;
  if (!panel) {
    panel = el("section", { id: PANEL_ID, class: "rt-open", "aria-labelledby": "rt-open-h" });
    const say = host.querySelector(":scope > .say");
    if (say) say.after(panel); else host.prepend(panel);
    window.HubScrollBoxes.watch(panel);   // the comparison takes a Tab stop while it is too wide for the screen
  }
  if (panel.dataset.drawn === String(drawn)) return;
  panel.dataset.drawn = String(drawn);
  panel.replaceChildren(...partsFor(session));
  panel.classList.toggle("rt-open--error", session.phase === "error");
  if (session.focus && ["ready", "compared", "error"].includes(session.phase)) {
    session.focus = false;
    const target = panel.querySelector(session.phase === "compared" ? ".rc__title" : "#rt-open-h");
    if (target) { target.tabIndex = -1; target.focus({ preventScroll: false }); }
  }
}

function partsFor(s) {
  const head = el("h2", { id: "rt-open-h", class: "rt-open__h", text: s.phase === "error" ? "This run receipt could not be opened" : "Reopened from a run receipt" });
  if (s.phase === "reading") return [head, el("p", { class: "rt-open__lede", role: "status", text: "Reading the run receipt in this address..." })];
  if (s.phase === "error") {
    return [head, el("div", { class: "rt-open__problem", role: "alert" }, el("p", { text: s.message })),
      el("p", { class: "rt-open__acts" }, s.other ? el("a", { class: "solid", href: s.other.href, text: s.other.text }) : null,
        dismissButton(s.other ? "line" : "solid"))];
  }
  const saved = s.saved;
  const meta = el("p", { class: "rt-open__meta", text: `Saved run made ${formatMade(saved.made)}. Engine ${formatValue(saved.engine_version)}; values ${formatValue(saved.values_version)}. Check number ${s.links?.sum ?? "not available"}. ${CHECK_NUMBER_NOTE}` });
  const lede = el("p", { class: "rt-open__lede", text: s.phase === "restoring" ? "Opening the saved place and putting the saved inputs back in the sentence..."
    : "The saved inputs are back in the sentence above. The tables hold the results as the receipt saved them. The answer below works the same inputs out again with today's data and engine; \"Re-check with today's data\" sets the two side by side." });
  const busy = s.phase === "restoring" || s.phase === "rechecking";
  const recheckButton = el("button", { type: "button", class: "solid", "data-recheck": true, disabled: busy, text: s.phase === "compared" ? "Re-check again" : "Re-check with today's data" });
  recheckButton.addEventListener("click", recheck);
  const acts = el("p", { class: "rt-open__acts" }, recheckButton,
    el("a", { class: "line", href: s.links?.packet, target: "_blank", rel: "noopener", text: "Review packet of the saved run" }),
    dismissButton("plain"));
  const status = el("p", { class: "rt-open__status", role: "status", text: s.phase === "rechecking" ? "Working the saved inputs out again with today's data..." : "" });
  if (s.phase === "compared" && s.rows) {
    // The comparison holds the saved values beside today's, so the saved tables step aside.
    const compare = el("div", { class: "rt-open__compare" });
    renderComparison(compare, s.rows, { saved, fresh: s.fresh, heading: "What changed since this run was saved", level: 3 });
    return [head, meta, acts, status, compare];
  }
  const count = flatten(saved.inputs || {}).length + flatten(saved.results || {}).length;
  const all = el("details", { class: "rt-open__all" }, el("summary", { text: `All saved inputs and results (${count} items)` }),
    el("div", { class: "rt-open__tables" },
      itemsTable("inputs", saved.inputs, saved.labels, "Saved inputs", "exact"),
      itemsTable("results", saved.results, saved.labels, "Saved results", "rounded")));
  return [head, meta, lede, keyResults(saved), acts, status, all];
}

// The saved results shown first, before the full list: the answer, the worst case and the central value, the
// evidence rating, the site-test flag and the disagreement flag (ARCHITECTURE.md section 6).
const KEY_RESULTS = ["lead", "answer", "range", "worst_ft", "central_ft", "central_low_ft", "central_high_ft", "rating", "site_test", "disagreement"];

/** The key saved results as a short list of words and values, set as text. */
function keyResults(saved) {
  const results = saved.results || {}, items = KEY_RESULTS.filter((key) => key in results);
  if (!items.length) return null;
  return el("dl", { class: "rt-open__key", "aria-label": "Key saved results" }, items.map((key) => el("div", {},
    el("dt", { text: labelFor("results", [key], saved.labels) }),
    el("dd", { text: formatResult(results[key], { mode: "rounded", key }) }))));
}

/** A two-column table (item, saved value) of one part of the saved run, every value set as text. */
function itemsTable(group, part, labels, title, mode) {
  const rows = flatten(part || {}).map(({ path, value }) => el("tr", {},
    el("th", { scope: "row", text: labelFor(group, path, labels) }),
    el("td", { text: formatResult(value, { mode, key: path.join(".") }) })));
  return el("table", { class: "rt-table" },
    el("caption", { text: title }),
    el("thead", {}, el("tr", {}, el("th", { scope: "col", text: "Item" }), el("th", { scope: "col", text: "Saved value" }))),
    el("tbody", {}, rows.length ? rows : el("tr", {}, el("td", { colspan: 2, text: "None recorded." }))));
}

/** "Close": the saved run leaves the screen and the address; the inputs stay where they are. */
function dismissButton(kind) {
  const button = el("button", { type: "button", class: kind, text: "Close" });
  button.addEventListener("click", () => {
    session = null; drawn += 1;
    store.setCarry("run", null); store.setCarry("recheck", null);
    drawPanel();
  });
  return button;
}

/** After the reader changed an input: a short line under the answer, with the way back to the saved run. */
function notice(reopen) {
  const box = screen()?.querySelector(".rt__status");
  if (!box) return;
  box.replaceChildren("You changed an input, so the screen no longer shows the reopened run. ",
    reopen ? el("a", { href: reopen, text: "Reopen the saved run" }) : "", reopen ? "." : "");
}

// ---- the button under the answer ----------------------------------------------------------------------------------
/**
 * Puts the "Review packet and run receipt" button under the answer, shown while there is an answer to record.
 * Returns { unmount }.
 */
export function mountRunTools(container, ctx = {}) {
  if (!container) return null;
  addStyles();
  const st = ctx.store ?? store;
  const button = el("button", { type: "button", class: "line rt__packet", text: "Review packet and run receipt" });
  const note = el("p", { class: "rt__note", text: "A printable record of this answer: inputs, results, data dates, versions and sources, with a link that reopens it." });
  const status = el("p", { class: "rt__status", role: "status", "aria-live": "polite" });
  const box = el("div", { class: "rt" }, button, note, status);
  let shown = null;
  const paint = () => {
    const ok = Boolean(st.get().result?.ok) && st.get().status !== "loading";
    if (ok === shown) return;
    shown = ok;
    if (ok) container.replaceChildren(box); else container.replaceChildren();   // .run-tools:empty hides the box
  };
  button.addEventListener("click", async () => {
    const run = runNow();
    if (!run) { status.textContent = "There is no answer to record yet."; return; }
    status.textContent = "Building the review packet...";
    try {
      // openPacket opens the tab at once, inside the click, so pop-up blockers let it through.
      const [{ url, opened }, links] = await Promise.all([openPacket(run), receiptLinks(run)]);
      status.replaceChildren(opened ? "The review packet opened in a new tab. " : "The browser kept the new tab from opening. ",
        el("a", { href: url, target: "_blank", rel: "noopener", text: opened ? "Open it again" : "Open the review packet" }), ". ",
        el("a", { href: links.receipt, class: "rt__receipt", text: "Run receipt link" }), " (reopens this answer).");
    } catch (error) {
      console.error(error);
      status.textContent = "The review packet could not be built here. Try again, or use a current version of Chrome, Edge, Firefox or Safari.";
    }
  });
  paint();
  const stop = st.subscribe((_, keys) => { if (keys.some((k) => ["result", "status"].includes(k))) paint(); });
  drawPanel();
  return { unmount() { stop(); } };
}

// ---- the watch: run= in the address ------------------------------------------------------------------------------
// The store keeps run= while the site and report screens show; it leaves when the reader goes elsewhere or this
// file removes it. A new receipt pasted into the address opens that run instead.
function watch(state, keys) {
  if (keys.includes("carry") || keys.includes("route")) {
    const r = state.route === "site" || state.route === "report" ? carried(state) : null;
    if (r && r !== session?.r) { addStyles(); openReceipt(r); return; }
    if (!r && session && state.route !== "report") { session = null; drawn += 1; drawPanel(); return; }
  }
  if (keys.some((k) => ["status", "result", "scenario", "checkMile"].includes(k))) settle(state);
}
store.subscribe(watch);
// The screen is redrawn whole when the place first opens (js/main.js), so the panel is put back each time.
const stage = document.getElementById("stage");
if (stage) new MutationObserver(() => drawPanel()).observe(stage, { childList: true });
watch(store.get(), ["carry"]);
