// The review packet: a printable record of one run (a Site survey or a
// drawdown site result) with its run receipt. See ARCHITECTURE.md, section 7.3.
//
//   openPacket(run)              opens packet/packet.html#r=<receipt> in a new tab
//   renderPacket(container, run) draws the packet into a container (Promise)
//   packetHtml(run, links)       the packet as HTML text (used by both, and by the tests)
//
// On packet/packet.html this file also builds the page from the receipt in
// its address (#r=...), or says plainly why it cannot. The packet and the
// receipt are made in the browser; this file sends nothing anywhere.
//
// Owner: survey-packet.

import { RECEIPT_FORMAT, ReceiptError, readReceipt, receiptFrom, receiptLinks, linksFor, receiptChecksum, normalizeRun, encodeRun, packetAddress, siteUrl, CHECK_NUMBER_NOTE } from "./receipt.js";
import { flatten, labelFor, formatValue, formatResult, formatMade, todaysLabels, escapeHtml, plainText, SIGNIFICANT_FIGURES } from "./recheck.js";

const KIND_NAMES = { survey: "Site survey", drawdown: "Drawdown site result" };
// What leaves the browser, by kind of run. A drawdown run is worked out from
// this site's own files. A Site survey asks public USGS and NOAA services for
// the point's river and flows, so its packet does not say "nothing is sent".
const PRIVACY = {
  survey: "The packet and its receipt are made in your browser, and the receipt is kept in the link, not on a server. " +
    "Re-checking a Site survey asks the same public USGS and NOAA services for the point's river and flows.",
  drawdown: "Everything is worked out in your browser; nothing is sent anywhere.",
};
const HUB = "Missouri Water Data Hub";
const PILOT = "MoDNR Water Resources Center public-data pilot";

/**
 * The DRAFT sentence. It is written once for the hub (js/draft.js,
 * HubDraft.DRAWDOWN); a page without that script can pass it in, and the
 * packet page also carries it in its own markup. A packet is never drawn
 * without it.
 */
export function draftSentence(given = null) {
  const fromPage = typeof document !== "undefined" && document.querySelector("[data-draft-sentence]");
  const sentence = given || (globalThis.HubDraft && globalThis.HubDraft.DRAWDOWN) || (fromPage && fromPage.textContent.trim());
  if (!sentence) throw new Error("The DRAFT sentence is missing, so the packet is not drawn (load js/draft.js or pass { draft }).");
  return sentence;
}

/** A web address that is safe to link: http or https only. A receipt can come from anyone. */
function safeHref(url) {
  try {
    const parsed = new URL(String(url));
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null;
  } catch {
    return null;
  }
}

/** A two-column table (item, value) of one part of the run; mode "rounded" for results. */
function itemsTable(group, part, { mode, labels, head, empty }) {
  const items = flatten(part || {});
  if (!items.length) return `<p class="packet-empty">${escapeHtml(empty)}</p>`;
  const rows = items.map(({ path, value }) => `<tr><th scope="row">${escapeHtml(labelFor(group, path, labels))}</th>` +
    `<td>${escapeHtml(formatResult(value, { mode, key: path.join(".") }))}</td></tr>`).join("");
  return `<table class="packet-table"><thead><tr><th scope="col">${escapeHtml(head[0])}</th><th scope="col">${escapeHtml(head[1])}</th></tr></thead>` +
    `<tbody>${rows}</tbody></table>`;
}

/** The data dates, one row each. */
function datesTable(dates) {
  const names = Object.keys(dates || {});
  if (!names.length) return '<p class="packet-empty">No data dates were recorded with this run.</p>';
  const rows = names.map((name) => `<tr><th scope="row">${escapeHtml(name)}</th><td>${escapeHtml(formatValue(dates[name]))}</td></tr>`).join("");
  return `<table class="packet-table"><thead><tr><th scope="col">Data</th><th scope="col">Date</th></tr></thead><tbody>${rows}</tbody></table>`;
}

/** The sources, by report name, each linked when it has a web address. */
function sourcesList(sources) {
  const list = Array.isArray(sources) ? sources : [];
  if (!list.length) return '<p class="packet-empty">No sources were listed with this run.</p>';
  const items = list.map((source) => {
    const s = typeof source === "string" ? { name: source } : source || {};
    // A source named in a whole sentence ends in a period; when a date or a
    // note follows, that period is dropped so the line never reads "drain.. Statewide map".
    const words = String(s.name || s.title || s.url || "Source not named").trim();
    const name = escapeHtml(s.date || s.note ? words.replace(/\.+$/, "") : words);
    const href = s.url ? safeHref(s.url) : null;
    const named = href ? `<a href="${escapeHtml(href)}" rel="noopener">${name}</a>` : name;
    const date = s.date ? `, ${escapeHtml(s.date)}` : "";
    const note = s.note ? `. ${escapeHtml(s.note === "Section 7.4" ? "Drawdown" : s.note)}` : "";   // the old words (todaysLabels)
    const address = href ? `<span class="packet-print-only packet-source-url">${escapeHtml(href)}</span>` : "";
    return `<li>${named}${date}${note}${address}</li>`;
  }).join("");
  return `<ol class="packet-sources">${items}</ol>`;
}

/**
 * The whole packet as HTML. links: from receiptLinks() or linksFor()
 * ({ r, sum, receipt, open, recheck }). draft: the DRAFT sentence.
 * It is drawn as one table whose head row holds the DRAFT sentence and whose
 * foot row names the run, because browsers repeat a table's head and foot on
 * every printed page.
 */
export function packetHtml(run, links, { draft = draftSentence() } = {}) {
  const kindName = KIND_NAMES[run.kind] || "Run";
  const title = run.title ? `${kindName}: ${plainText(run.title)}` : kindName;
  const made = formatMade(run.made);
  const labels = todaysLabels(run.labels || null);
  const draftLine = `<p class="packet-draft" data-draft-sentence>${escapeHtml(draft)}</p>`;
  const versions = `<table class="packet-table"><tbody>` +
    `<tr><th scope="row">Engine version</th><td>${escapeHtml(formatValue(run.engine_version))}</td></tr>` +
    `<tr><th scope="row">Values version</th><td>${escapeHtml(formatValue(run.values_version))}</td></tr>` +
    `<tr><th scope="row">Run made</th><td>${escapeHtml(made)}</td></tr>` +
    `<tr><th scope="row">Receipt format</th><td>${RECEIPT_FORMAT}</td></tr>` +
    `<tr><th scope="row">Check number</th><td>${escapeHtml(links.sum || "not available")}</td></tr>` +
    `</tbody></table>` +
    `<p class="packet-note packet-check-note">${escapeHtml(CHECK_NUMBER_NOTE)}</p>`;
  const receipt = escapeHtml(links.receipt);
  return `<table class="packet-frame" role="presentation">` +
    `<thead><tr><td class="packet-frame__head">${draftLine}</td></tr></thead>` +
    `<tfoot><tr><td class="packet-frame__foot">${escapeHtml(`Review packet. ${title}. Run made ${made}. Check number ${links.sum || "not available"}.`)}</td></tr></tfoot>` +
    `<tbody><tr><td class="packet-frame__body">` +
    `<header class="packet-head">` +
      `<p class="packet-head__hub">${HUB} <span class="packet-head__pilot">${PILOT}</span></p>` +
      `<h1 class="packet-head__title">Review packet</h1>` +
      `<p class="packet-head__sub">${escapeHtml(title)}</p>` +
      `<p class="packet-head__meta">Run made ${escapeHtml(made)}. Engine version ${escapeHtml(formatValue(run.engine_version))}. ` +
      `Values version ${escapeHtml(formatValue(run.values_version))}.</p>` +
    `</header>` +
    `<p class="packet-lede">This packet records one run: what went in, what came out, and the data and versions behind it. ` +
      `The run receipt at the end reopens the same run. "Re-check with today's data" runs it again with the current data and engine ` +
      `and shows what changed, side by side. ${escapeHtml(PRIVACY[run.kind] || PRIVACY.drawdown)}</p>` +
    `<div class="packet-tools packet-no-print"><button type="button" class="packet-button packet-button--primary" data-print>Save as PDF or print</button></div>` +
    `<section class="packet-section" aria-labelledby="packet-inputs"><h2 id="packet-inputs">1. Inputs</h2>` +
      itemsTable("inputs", run.inputs, { mode: "exact", labels, head: ["Input", "Value"], empty: "No inputs were recorded with this run." }) +
    `</section>` +
    `<section class="packet-section" aria-labelledby="packet-results"><h2 id="packet-results">2. Results</h2>` +
      `<p class="packet-note">Whole numbers are shown in full; other numbers to ${SIGNIFICANT_FIGURES} significant figures.</p>` +
      itemsTable("results", run.results, { mode: "rounded", labels, head: ["Result", "Value"], empty: "No results were recorded with this run." }) +
    `</section>` +
    `<section class="packet-section" aria-labelledby="packet-dates"><h2 id="packet-dates">3. Data dates</h2>` +
      `<p class="packet-note">The date each data file describes, or the day it was read when it gives none.</p>` +
      datesTable(run.data_dates) +
    `</section>` +
    `<section class="packet-section" aria-labelledby="packet-versions"><h2 id="packet-versions">4. Engine and values versions</h2>` +
      versions +
    `</section>` +
    `<section class="packet-section" aria-labelledby="packet-sources"><h2 id="packet-sources">5. Sources</h2>` +
      sourcesList(run.sources) +
    `</section>` +
    `<section class="packet-section packet-receipt" aria-labelledby="packet-receipt-title"><h2 id="packet-receipt-title">6. Run receipt</h2>` +
      `<p>The receipt link holds this run's inputs, versions, data dates and key results. Keep it with the packet. ` +
      `Opening it reopens the same run and shows the saved results.</p>` +
      `<div class="packet-no-print">` +
        `<label class="packet-receipt__label" for="packet-receipt-link">Receipt link</label>` +
        `<div class="packet-receipt__row"><textarea id="packet-receipt-link" class="packet-receipt__link" readonly rows="4" spellcheck="false">${receipt}</textarea>` +
        `<button type="button" class="packet-button" data-copy>Copy</button></div>` +
        `<p class="packet-receipt__status" role="status" aria-live="polite" data-copy-status></p>` +
        `<p class="packet-receipt__links"><a class="packet-button packet-button--primary" href="${receipt}">Open this run</a>` +
        `<a class="packet-button" href="${escapeHtml(links.recheck)}">Re-check with today's data</a></p>` +
      `</div>` +
      `<div class="packet-print-only">` +
        // A link, so a saved PDF opens the run with a click: copied out of a PDF, the text picks up the page foot and is refused.
        `<p class="packet-receipt__label">Receipt link</p><p class="packet-receipt__print"><a href="${receipt}">${receipt}</a></p>` +
        `<p>To check this run again with today's data, open the receipt link and choose "Re-check with today's data", ` +
        `or open it with &amp;recheck=1 added to the end.</p>` +
      `</div>` +
    `</section>` +
    `</td></tr></tbody></table>`;
}

/** The packet's "cannot show this" page: the DRAFT sentence, the plain reason, and what to do. */
export function problemHtml(message, { draft = draftSentence() } = {}) {
  return `<table class="packet-frame" role="presentation"><thead><tr><td class="packet-frame__head">` +
    `<p class="packet-draft" data-draft-sentence>${escapeHtml(draft)}</p></td></tr></thead>` +
    `<tbody><tr><td class="packet-frame__body"><header class="packet-head">` +
    `<p class="packet-head__hub">${HUB} <span class="packet-head__pilot">${PILOT}</span></p>` +
    `<h1 class="packet-head__title">Review packet</h1></header>` +
    `<div class="packet-problem" role="alert"><p class="packet-problem__title">This packet cannot be shown.</p><p>${escapeHtml(message)}</p></div>` +
    `<p><a href="../index.html#/survey">Go to the Site survey</a> or <a href="../drawdown/index.html">go to the drawdown tool</a> to make a new run.</p>` +
    `</td></tr></tbody></table>`;
}

/** Copies text, with the old way as a fallback for browsers that withhold the clipboard. */
async function copyText(text, field) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    field.focus();
    field.select();
    try { return document.execCommand("copy"); } catch { return false; }
  }
}

/** Wires the packet's buttons (print, copy) after it is drawn. */
function wire(container, links) {
  const print = container.querySelector("[data-print]");
  if (print) print.addEventListener("click", () => window.print());
  const copy = container.querySelector("[data-copy]");
  const field = container.querySelector(".packet-receipt__link");
  const status = container.querySelector("[data-copy-status]");
  if (copy && field && status) {
    copy.addEventListener("click", async () => {
      const done = await copyText(links.receipt, field);
      status.textContent = done ? "Copied the receipt link." : "Could not copy here. Select the link above and copy it by hand.";
    });
  }
}

/**
 * Draws the packet for a run into a container. options: r (the receipt, when
 * already in hand, so it is not made again), draft (the DRAFT sentence),
 * base (the site's top address). Returns a Promise of { container, links }.
 */
export async function renderPacket(container, run, { r = null, draft = null, base } = {}) {
  const clean = normalizeRun(run);
  const links = r
    ? linksFor(clean.kind, r, { base, sum: await receiptChecksum(clean) })
    : await receiptLinks(clean, { base });
  container.innerHTML = packetHtml(clean, links, { draft: draftSentence(draft) });
  wire(container, links);
  return { container, links };
}

/**
 * Opens the printable packet for a run in a new tab. The tab is opened at
 * once, inside the click, so pop-up blockers allow it; its address is set
 * when the receipt is ready. Returns a Promise of { url, opened }: when the
 * browser blocked the tab, opened is false and the page can show url as a link.
 */
export async function openPacket(run, { base } = {}) {
  const tab = typeof window !== "undefined" && typeof window.open === "function" ? window.open("", "_blank") : null;
  let url;
  try {
    url = siteUrl(packetAddress(await encodeRun(run)), base);
  } catch (error) {
    if (tab) tab.close();
    throw error;
  }
  if (!tab) return { url, opened: false };
  try { tab.opener = null; } catch { /* some browsers do not allow it; the packet page never uses its opener */ }
  tab.location.replace(url);
  return { url, opened: true };
}

// ---- The packet page (packet/packet.html) ---------------------------------------------

/** Builds packet.html from the receipt in its address, or says plainly why it cannot. */
async function showPage() {
  const main = document.getElementById("packet");
  if (!main) return;
  main.setAttribute("aria-busy", "true");
  try {
    const run = await readReceipt(window.location.href);
    await renderPacket(main, run, { r: receiptFrom(window.location.href) });
    const kindName = KIND_NAMES[run.kind] || "Run";
    document.title = `Review packet: ${kindName}${run.title ? `, ${plainText(run.title)}` : ""} (${HUB}, DRAFT)`;
  } catch (error) {
    if (!(error instanceof ReceiptError)) console.error(error);
    const message = error instanceof ReceiptError ? error.message
      : "Something went wrong while building this packet. Reload the page to try again.";
    main.innerHTML = problemHtml(message);
    document.title = `Review packet (${HUB}, DRAFT)`;
  } finally {
    main.removeAttribute("aria-busy");
  }
}

if (typeof document !== "undefined" && document.body && document.body.hasAttribute("data-packet-page")) {
  showPage();
  // A new receipt pasted into the address redraws the page.
  window.addEventListener("hashchange", showPage);
}
