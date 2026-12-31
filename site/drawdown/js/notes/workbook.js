// The DNR county workbook page (#/notes/workbook): what the review of December 30, 2026 changed, rules A to I in a
// sentence each, whether the code gives the workbook's own answers, how the two value sources relate (DEC-85), what the
// values file holds, and the reviewed county values beside the statewide grid.
// The fixed words are in data/notes/pages.json (workbook). Every number about the values is read when the page opens
// from data/values/county_values.json and reproduction.json; one the files do not hold is shown as "not available".
// Only county-level values, ratings and sources by report name are shown, never a per-well test.
import { safe, whole, longDate, countyLabel } from "../lib/format.js";
import { showFigure } from "./figure.js";
import { nav, part, resultTable, sourceList, contents, near, foldSide, open } from "./kit.js";
import { valueFiles, valuesSummary, reproductionSummary, compareCounties } from "./values.js";

const NA = "not available";
const na = (v, show = whole) => (v === null || v === undefined ? NA : show(v));
const counted = (n, of) => (n === null || of === null ? NA : `${whole(n)} of ${whole(of)}`);
/** "Adair|Bedrock" as words: "Adair County, Bedrock". */
const rowName = (key) => { const [county, slot] = String(key ?? "").split("|"); return county ? `${countyLabel(county)}${slot ? ", " + slot : ""}` : "A row"; };
/** The first 12 characters of a file's SHA-256: enough for a reader to match it to the file. */
const shortHash = (h) => (typeof h === "string" && /^[0-9a-f]{12,}$/i.test(h) ? h.slice(0, 12) : null);

/** What the review changed: a numbered list, each item with where the workbook says it. */
const reviewList = (items) => `<ol class="nt-changes">${items.map((c) => `<li><h3>${safe(c.title)}</h3><p>${safe(c.say)}</p><p class="nt-where">${safe(c.where)}</p></li>`).join("")}</ol>`;

/** Rules A to I, one sentence each, with the functions that run them. */
const rulesTable = (rules) => resultTable(rules.map((r) => [`<span class="nt-code">${safe(r.rule)}</span><span class="nt-rname">${safe(r.name)}</span>`, `${safe(r.say)}<span class="nt-fn">${r.code.split(", ").map((f) => `<code>${safe(f)}</code>`).join(" ")}</span>`]), ["Rule", "What it says, and the functions that run it"], "nt-rules");

/** A folded list of rows (county and aquifer, what, why), for the rows that differ and the rows not traced. */
const rowList = (items, label, heads) => (items.length ? `<details class="nt-differ"><summary>${label}</summary>${resultTable(items.map((d) => [safe(rowName(d.key)), safe(d.what || NA), safe(d.why || NA)]), heads, "nt-rows")}</details>` : "");

/** Whether the code gives the workbook's own answers, read from the files. */
function reproductionPart(w, rep) {
  if (!rep) return `<p>${safe(w.reproduce_lead)}</p><p class="nt-na">The result of that comparison is not available. The values file has no reproduction record yet.</p>`
    + resultTable([["Rows compared", NA], ["Rows that match the workbook", NA], ["Rows that differ", NA]], ["What was compared", "Result"], "nt-two");
  const of = rep.checkedRows || null, rows = [
    ["Rows compared", na(rep.rows)],
    ["Rows that match the workbook", counted(rep.matched, rep.rows)],
    ["Rows that differ", whole(rep.differ.length)],
    ["Rows with a value the rules cannot trace", whole(rep.untraced.length)],
    ["Transmissivity: low, central and high all agree", counted(rep.parts.T, of)],
    ["Storage: low, central and high all agree", counted(rep.parts.S, of)],
    ["Evidence rating agrees", counted(rep.parts.rating, of)]
  ];
  const rest = rep.differ.length + rep.untraced.length;
  const say = rep.rows === null ? "" : rest ? `The code gives the workbook's own values and rating on ${counted(rep.matched, rep.rows)} rows. Each of the others is listed below with the reason.` : `The code gives the workbook's own values and rating on all ${whole(rep.rows)} rows.`;
  const n = (k, one, many) => `${whole(k)} ${k === 1 ? one : many}`;
  return `<p>${safe(w.reproduce_lead)}</p>${say ? `<p>${say}</p>` : ""}${resultTable(rows, ["What was compared", "Result"], "nt-two")}`
    + rowList(rep.differ, `The ${n(rep.differ.length, "row that differs", "rows that differ")}`, ["County and aquifer", "What differs", "Why"])
    + rowList(rep.untraced, `The ${n(rep.untraced.length, "row", "rows")} with a value the rules cannot trace`, ["County and aquifer", "Which value", "Why"]);
}

/** What the values file holds: version, dates, rows, counties, ratings and DISAGREEMENT flags. */
function holdsPart(sum) {
  if (!sum) return `<p class="nt-na">The values file did not open, so what it holds is not available.</p>`;
  const top = [
    ["Values version", `<span class="hold">${safe(na(sum.version, String))}</span>`],
    ["Reviewed", safe(na(sum.reviewed, longDate))],
    ["File made", safe(na(sum.made, longDate))],
    ["Made from", sum.workbook ? `${safe(sum.workbook)}${shortHash(sum.sha256) ? `, SHA-256 beginning <code>${shortHash(sum.sha256)}</code>` : ""}` : NA],
    ["County and aquifer rows", whole(sum.rows)],
    ["Counties", whole(sum.counties)],
    ["Rows flagged DISAGREEMENT", counted(sum.disagreements, sum.rows)]
  ];
  const ratings = sum.ratings.map((r) => [`<span class="nt-code">${r.value}</span>`, safe(r.words ?? NA), whole(r.rows)]);
  return `${resultTable(top, ["In the values file", "Value"], "nt-two")}<h3 class="nt-sub">Evidence ratings, all rows</h3>${resultTable(ratings, ["Rating", "What it means", "Rows"], "nt-ratings")}`
    + (sum.unrated ? `<p>${whole(sum.unrated)} ${sum.unrated === 1 ? "row has" : "rows have"} no rating.</p>` : "");
}

/** The reviewed county values beside the statewide grid, in numbers, worked out from the same files as Figure 1. */
function comparePart(w, cmp) {
  if (!cmp) return `<p>${safe(w.compare_lead)}</p><p class="nt-na">The comparison is not available: the values file did not open.</p>`;
  const s = cmp.summary, times = s.typical_ratio_area;
  const rows = [
    ["The workbook's central value inside the grid's one-spot range", `${whole(s.inside_spot)} of ${whole(s.counties)} counties`],
    ["Inside the tighter area range", `${whole(s.inside_area)} of ${whole(s.counties)} counties`],
    ["The grid's area value beside the workbook's central value, typical county", `${(+times.toPrecision(3)).toLocaleString("en-US")} times the workbook's`],
    [`The middle of the ${whole(s.counties)} counties, square feet a day`, `${whole(s.middle_grid_area)} in the grid, ${whole(s.middle_workbook)} in the workbook`]
  ];
  return `<p>${safe(w.compare_lead)}</p>${resultTable(rows, ["What was checked", "Result"], "nt-two")}`;
}

/** The PUB3025 sentence, word for word from the citations file, with its source. */
function pub3025(citations) {
  const c = citations?.items?.find((q) => q.id === "pub3025");
  if (!c?.quote) return "";
  return `<blockquote class="nt-quote"><p>“${safe(c.quote)}”</p><footer>${safe(c.report)}, ${safe(c.series)}, ${safe(c.where)}.</footer></blockquote>`;
}

/**
 * Puts the workbook page in el. data = { notes, pages, credit }; note = the workbook note from notes.json (its title,
 * limits and sources). Static words appear at once; the parts made from the values files fill in when they open.
 * Returns stop().
 */
export function workbookPage(el, { notes, pages, credit }, note) {
  const w = pages.workbook, i = notes.indexOf(note);
  let gone = false, stopFigure = () => {};
  el.innerHTML = `${nav("workbook", credit)}<div class="nt-page">${contents(pages, notes, note.id)}<article class="nt-wb">
    <header class="nt-head"><h1>${safe(w.title)}</h1><p>${safe(w.lede)}</p></header>
    ${part("What changed on December 30, 2026", `<p>${safe(w.review_lead)}</p>${reviewList(w.review)}`, "review-changes")}
    ${part("Rules A to I", `<p>${safe(w.rules_lead)}</p>${rulesTable(w.rules)}`, "rules")}
    ${part("Does the code give the workbook's answers?", '<div class="nt-live" data-live="reproduce"><p>Reading the values files.</p></div>', "reproduce")}
    ${part("Two sources of values", `<p>${safe(w.sources_lead)}</p>${resultTable(w.sources_rows.map((r) => r.map(safe)), ["Part of the answer", "Where its values come from"], "nt-two nt-plain")}<p>${safe(w.sources_after)}</p><p class="nt-live" data-live="flags"></p>`, "two-sources")}
    ${part("What the values file holds", '<div class="nt-live" data-live="holds"><p>Reading the values file.</p></div>', "holds")}
    <div class="nt-figbox"></div>
    ${part("Beside the statewide grid", '<div class="nt-live" data-live="compare"><p>Reading the values file.</p></div>', "compare")}
    ${part("What the tool takes from it", resultTable(w.adopted.map((r) => r.map(safe)), ["From the workbook", "How the tool uses it"], "nt-plain"))}
    ${part("What the tool adds", resultTable(w.adds.map((r) => r.map(safe)), ["Addition", "What it means"], "nt-plain"))}
    ${part("Where not to rely on it", `<ul class="nt-limits">${note.limits.map((t) => `<li>${safe(t)}</li>`).join("")}</ul><div class="nt-live" data-live="quote"></div>`)}
    ${part("Before the review", `<p>${safe(w.draft_link)} <a href="#/notes/audit">What the check of the draft covered</a></p>`)}
    ${part("Sources", sourceList(note.sources))}
    ${near(notes[i - 1], notes[i + 1])}</article></div>`;
  const fill = (name, html) => { const spot = el.querySelector(`[data-live="${name}"]`); if (spot) spot.innerHTML = html; };
  const unfold = foldSide(el);
  // The page was asked for at one part ("?at=two-sources"): go there once it is drawn.
  // Once more after the parts from the files are filled in, since they push the parts below them down.
  const at = new URLSearchParams(location.hash.split("?")[1] ?? "").get("at"), goTo = () => { if (!gone && at && /^[\w-]+$/.test(at)) el.querySelector(`#${at}`)?.scrollIntoView(); };
  requestAnimationFrame(goTo);

  showFigure(el.querySelector(".nt-figbox"), "workbook", 1).then((s) => { if (gone) s(); else stopFigure = s; });
  Promise.all([valueFiles(), open(new URL("../../data/notes/fig/counties.json", import.meta.url)).catch(() => null), open(new URL("../../data/notes/citations.json", import.meta.url)).catch(() => null)])
    .then(([{ values, reproduction }, counties, citations]) => {
      if (gone) return;
      const sum = valuesSummary(values);
      fill("reproduce", reproductionPart(w, reproductionSummary(values, reproduction)));
      fill("holds", holdsPart(sum));
      fill("compare", comparePart(w, compareCounties(counties, values)));
      fill("flags", sum ? `In the values file, ${counted(sum.disagreements, sum.rows)} county and aquifer rows are flagged DISAGREEMENT. Values version <span class="hold">${safe(na(sum.version, String))}</span>.` : "");
      fill("quote", pub3025(citations));
      requestAnimationFrame(goTo);
    });
  return () => { gone = true; unfold(); stopFigure(); };
}

