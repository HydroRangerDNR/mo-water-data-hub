// Methods and sources: each formula, value and data set used in THIS answer, with the source and page behind it.
// The list comes from data/notes/citations.json. While that file is missing, the sources named in the notes are used instead, and if those are missing too, the engine's own list.
import { safe, value, whole, longDate, countyLabel } from "../lib/format.js";
import { stuff } from "./words.js";

const APP = new URL("../../", import.meta.url).href;
/** The citations file, or null when it is not there. */
export const citationsFile = () => fetch(APP + "data/notes/citations.json").then((a) => (a.ok ? a.json() : null)).then((d) => (d?.items?.length ? d : null)).catch(() => null);

// Our short name for a source: its id in the citations file, and how to recognize it in the notes when that file is missing.
const SOURCES = {
  theis: ["theis-1935", /^theis,/i], hantush: ["hantush-jacob-1955", /hantush/i], reed: ["reed-1980", /3-?B3/i], lohman: ["lohman-1972", /\b708\b/i], ferris: ["ferris-1962", /1536-?E/i], jacob: ["jacob-1963", /1536-?I/i], papadopulos: ["papadopulos-cooper-1967", /papadopulos/i], stehfest: ["stehfest-1970", /stehfest/i], moridis: ["moridis-1992", /moridis/i],
  glover: ["glover-balmer-1954", /glover/i], barlow: ["barlow-leake-2012", /1376/], modflow: ["modflow6-program", /modflow/i], langevin: ["langevin-2017", /langevin/i], brown: ["theis-brown-meyer-1963", /1536-?I.*brown/i], patten: ["bennett-patten-1960", /patten/i], halford: ["halford-hanson-2002", null], mckay: ["mckay-1979", /mckay/i], wyss: ["wyss-jorgensen-1998", /wyss/i],
  ha550: ["ha550-1976", /atlas 550/i], ha491: ["ha491-1974", /atlas 491/i], greene: ["richards-2010", /2010-?5227/i], ozark: ["ozark-model-2019", /ozark plateaus groundwater model/i], clark: ["clark-2019", /1854/], hays: ["hays-2016", /2016-?5137/], imes: ["imes-1985", /1305/], viburnum: ["kleeschulte-2001", /00-?4293/i], stfstore: ["imes-emmett-1994", /1414-?D/i], bates: ["mesko-1987", /87-?4204/i], tristate: ["czarnecki-2009", /2009-?5148/i], cores: ["kleeschulte-seeger-2001", /01-?4270/i],
  kansascity: ["kelly-1996", /96-?4250/i], floodplain: ["kelly-2000", /00-?4052/i], leavenworth: ["kelly-2004", /03-?4234|leavenworth/i], stcharles: ["mugel-1993", /mugel/i], northwest: ["skelton-1982", /82-?27\b/i], macon: ["hall-davis-1986", /85-?4102/i], lowlands: ["luckey-1985", /84-?4277/i], alluvium: ["ikard-2022", /mississippi river valley alluvium/i], embayment: ["hart-2008-data", /2008-?5098/i], drained: ["clark-hart-2009", /2009-?5172/i], mcnairy: ["boswell-1965", /448-?C/i],
  iowa: ["iowa-pump-tests", /iowa geological/i], nebraska: ["nebraska-wells", /nebraska/i], logs: ["dnr-well-logs", /well logs/i], certified: ["dnr-certified-wells", /certified/i], public: ["dnr-public-wells", /public drinking/i], watched: ["dnr-observation-wells", /observation wells/i], kansas: ["kansas-wells", null], iowawells: ["iowa-wells", null], illinois: ["illinois-wells", null], oklahoma: ["oklahoma-wells", null], usgswells: ["usgs-site-service", null],
  pittsburg: ["macfarlane-2007", null], miami: ["reed-schoff-branson-1955", null], miamiagain: ["christenson-1990", null], audrain: ["emmett-imes-1984", null], springfield: ["imes-1989", null], branson: ["imes-1991", null], columbia: ["smith-richards-2008", null],
  bedrockmap: ["dnr-bedrock-500k", /1:500,000/i], bedrockfine: ["dnr-bedrock-100k", null], bedrockdepth: ["dnr-bedrock-depth", /depth to bedrock/i], faults: ["dnr-structures", /structural/i], terrain: ["terrain-tiles", /terrain/i], rivers: ["nhd", /hydrography/i], workbook: ["dnr-county-workbook", /county workbook/i], pub3025: ["pub3025", /pub ?3025/i], census: ["tigerweb-2026", null], streetmap: ["openstreetmap", null]
};
// Which sources stand behind the values of each kind of aquifer. A word after ":" picks the page that carries that use.
const VALUES = {
  B1: { T: ["logs", "public", "ha550", "ha491", "ozark"], S: ["greene:Fulbright", "ozark"], leak: ["ozark", "tristate"] }, B2: { T: ["logs", "public", "ha550", "ha491", "ozark"], S: ["greene:Fulbright", "ozark"], leak: ["ozark"] }, B4: { T: ["logs", "imes:figure 23"], S: ["imes:storage"], leak: ["imes:figure 24"] }, B3: { T: ["logs", "viburnum:mine"], S: ["ozark", "stfstore:storage"], leak: ["cores"] },
  MIS: { T: ["logs", "public"], S: ["ozark"] }, PEN: { T: ["logs", "bates"], S: ["bates", "workbook"] }, A1: { T: ["certified", "nebraska", "floodplain:table 11", "leavenworth:table 2", "stcharles"], S: ["kansascity:storage", "leavenworth:yield"] }, A3: { T: ["certified", "nebraska", "northwest"], S: ["kansascity:storage", "leavenworth:yield"] }, A2: { T: ["logs", "lowlands:table 2", "alluvium"], S: ["drained:yield", "lowlands:storage"] },
  WLX: { T: ["logs", "lowlands:Wilcox", "embayment"], S: [] }, MCN: { T: ["logs", "mcnairy"], S: ["mcnairy"] }, D1: { T: ["certified", "northwest", "iowa", "nebraska"], S: [] }, D2: { T: ["certified", "macon", "northwest"], S: [] }
};
const NEIGHBORS = [["certified", /missouri dnr certified/i], ["public", /public drinking/i], ["watched", /observation/i], ["kansas", /kansas(?! city)|wwc5/i], ["nebraska", /nebraska/i], ["iowawells", /iowa/i], ["illinois", /illinois/i], ["oklahoma", /oklahoma/i], ["usgswells", /usgs|arkansas|kentucky|tennessee/i]];
const three = (q, times = 1) => (q ? `${value(q.p50 * times)} (${value(q.p10 * times)} to ${value(q.p90 * times)})` : "not available");

/** What this answer used, in order: a name, what it came to here, and the sources that stand behind it. What does not apply is left out. */
function uses(r, { long, hindcast }) {
  const eq = r.method.equation, code = r.method.code, lines = r.method.boundaries, v = r.values, own = r.scenario, row = VALUES[r.well.group] ?? VALUES[r.well.unit] ?? VALUES[code] ?? VALUES.B2, leaky = /hantush/i.test(eq), kinds = new Set(lines.map((q) => q.kind)), list = [];
  const add = (key, group, name, here, from) => list.push({ key, group, name, here, from }), north = code === "B4";
  add("theis", "Formulas", "Drop at any distance and day", leaky ? "Theis equation, W(u), the base of the leaky formula" : "Theis equation, W(u)", ["theis", "lohman:Theis"]);
  if (leaky) add("leaky", "Formulas", "Water leaking in from above", "Hantush-Jacob equation, W(u, r/B)", ["hantush", "reed:leaky", "lohman:leaky"]);
  if (/papadopulos/i.test(eq)) add("wide", "Formulas", "Water stored in a wide well", "Papadopulos-Cooper equation", ["papadopulos", "reed:wide", "stehfest", "moridis"]);
  if (lines.length) add("images", "Formulas", kinds.size > 1 ? "River and valley walls" : kinds.has("river") ? "River" : "Edges of the aquifer", "Mirror-image wells", ["ferris:mirror"]);
  if (r.stream) add("depletion", "Formulas", "Share of the water taken from the river", `${whole(r.stream.share_pct)} percent on day ${whole(r.stream.days)}`, ["glover", "barlow:equation"]);
  if (r.checks.some((q) => q.id === "thinning")) add("thinning", "Formulas", "Sand that thins as it drains", "Jacob's correction", ["jacob:equation 5", "lohman:thinning"]);
  add("adding", "Formulas", "Adding wells together, and the rise after pumping stops", "Superposition", ["ferris:recovery", "reed:adding"]);
  add("range", "Formulas", "The likely range", "400 sets drawn evenly from the values below", ["mckay", "wyss"]);
  if (!own.T_override) add("yield", "Formulas", "From a well's yield and drawdown to how easily water moves", "Theis, Brown and Meyer method", ["brown:confined"]);
  if (["OZ", "STF"].includes(r.well.group)) add("layers", "Formulas", "A well open to several rock layers", "Layers added together", ["patten", "halford"]);
  add("T", "Values", "How easily water moves (transmissivity), square feet a day", own.T_override ? `${value(v.T.p50)}, typed in by the reader` : three(v.T), own.T_override ? null : row.T);
  // MoDNR's own caution on test values, quoted word for word in the list of sources.
  add("local", "Values", "How far a tested value holds", "Only near the test, so county values are a screening range", ["pub3025"]);
  if (r.second_answer) add("T2", "Values", "The second value, where two sources disagree", three(r.second_answer.T), north ? ["imes:figure 23"] : ["ozark", "clark:table 1"]);
  add("S", "Values", `Water the ${stuff(r)} gives up (storage)`, own.S_override ? `${value(v.S.p50)}, typed in by the reader` : three(v.S), own.S_override ? null : row.S);
  if (v.leakance) add("leak", "Values", "Leakage from above, per million days", three(v.leakance, 1e6), own.leakance_override ? null : row.leak ?? ["ozark"]);
  if (r.method.river_states) add("riverbed", "Values", "Silt on the riverbed, as extra distance to the river", `${r.method.river_states.map((q) => whole(q.extra_ft)).join(", ")} ft. The last is assumed, not measured`, ["kansascity:riverbed"]);
  const from = [...new Set(r.neighbors.map((q) => q.source).filter(Boolean))].join("; ");
  add("wells", "Data", "Neighbor wells", `${whole(r.counts.total)} on record within ${+r.scenario.radius_mi.toFixed(1)} miles`, NEIGHBORS.filter(([, find]) => find.test(from)).map(([key]) => key));
  add("column", "Data", "Rock layers under the site", `${r.column.length} layers`, ["logs", "certified", "bedrockmap", "bedrockdepth", ...(r.column.some((c) => ["WLX", "PCC", "MCN"].includes(c.code)) ? ["embayment", "bedrockfine"] : north ? [] : ["ozark"])]);
  add("level", "Data", "Water level before pumping", `${whole(r.well.static_ft)} ft down`, r.well.static_basis === "map" ? (r.well.unit === "SEL" ? ["alluvium"] : ["logs"]) : ["certified"]);
  if (r.fault) add("fault", "Data", "Mapped fault close by", `${r.fault.name}, ${r.fault.dist_mi} miles`, ["faults"]);
  if (kinds.has("river")) add("river", "Data", "Where the river runs, and its August flow", lines.find((q) => q.kind === "river").name, ["rivers"]);
  if (r.workbook) add("workbook", "Data", "County values shown beside ours", `${countyLabel(r.workbook.county)}, method ${r.workbook.method}`, ["workbook"]);
  add("ground", "Data", "Height of the land, and the map", `${whole(r.place.ground_ft)} ft above sea level`, ["terrain", "streetmap", "census"]);
  add("grid", "Checks", "The formulas, against a grid model", "MODFLOW 6", ["modflow", "langevin"]);
  if (hindcast?.cases_run) add("measured", "Checks", "The tool, against published measurements of real pumping", `${hindcast.inside} of ${hindcast.cases_run} inside the range`, long ? ["pittsburg", "miami", "miamiagain", "audrain", "springfield:drops", "greene:water levels", "branson:measured", "columbia:levels", "viburnum:Bixby", "lowlands:figures", "bates"] : "full");
  return list;
}

/** The sources to choose from: the citations file, else the sources of the notes, else what the engine names. */
function pool(r, file, notes) {
  if (file?.items) return file.items;
  const items = [], seen = new Set();
  for (const s of (notes ?? []).flatMap((q) => q.sources ?? [])) { if (seen.has(s.title)) continue; seen.add(s.title); items.push({ id: s.title, short: s.title.replace(/ \(.*\)$/, ""), full: s.title, link: s.link, year: /^\d{4}$/.test(s.date ?? "") ? s.date : null, page: null, read: s.read }); }
  return items.length ? items : r.values.sources.map((s) => ({ id: s.text, short: s.text.split(/[:,]/)[0], full: s.text, link: s.link, read: "opened" }));
}

/** The page that carries one use. "p. 12 (thinning), p. 15 (Theis)" with the word "Theis" gives "p. 15". */
function pageFor(item, word) {
  const parts = String(item.page ?? "").split(/;\s+|(?<=\)),\s+/), hit = parts.find((t) => t.toLowerCase().includes(word.toLowerCase()));
  return (hit ?? parts[0]).replace(/ \([^)]*\)/g, "").trim();
}
/** A source as it stands in a table row: who and when, then the page. One we could not open names the work it is quoted from. */
function shortName(item, word) {
  if (item.read === "not opened" || !item.page || !word) return item.short;
  const page = pageFor(item, word); return `${item.short.split(/, (?=(?:p\.|pp\.|sheet|table|figure|function))/)[0]}${page ? `, ${page}` : ""}`;
}

/**
 * Numbers the sources in the order this answer uses them. Gives:
 *   rows   what was used, each with its numbered sources
 *   items  the numbered sources
 *   mark(...keys)   the small numbers to set after a sentence that used them
 */
export function references(r, { file = null, notes = null, screen = false, long = true, hindcast = null } = {}) {
  const all = pool(r, file, notes), items = [], text = (q) => `${q.full} ${q.link ?? ""}`, fromFile = Boolean(file?.items);
  const find = (key) => (fromFile ? all.find((q) => q.id === SOURCES[key][0]) : SOURCES[key][1] && all.find((q) => SOURCES[key][1].test(text(q))));
  const numbered = (q) => { if (!items.includes(q)) items.push(q); return items.indexOf(q) + 1; };
  const rows = uses(r, { long, hindcast }).map((u) => { const found = []; for (const name of Array.isArray(u.from) ? u.from : []) { const [key, word] = name.split(":"), q = find(key); if (q && !found.some((z) => z.q === q)) found.push({ n: numbered(q), q, said: shortName(q, word) }); } return { ...u, found }; });
  const mark = (...keys) => { const ns = [...new Set(keys.flatMap((k) => rows.find((u) => u.key === k)?.found.map((q) => q.n) ?? []))].sort((a, b) => a - b); return ns.length ? `<sup class="cite">${ns.map((n) => (screen ? `<a href="#ref-${n}" data-to="ref-${n}" aria-label="Source ${n}">${n}</a>` : n)).join(",&#8202;")}</sup>` : ""; };
  return { rows, items: items.map((q, i) => ({ ...q, n: i + 1 })), mark, fromFile };
}

/**
 * One source in full, so a reader can find the same words years from now: the report and its series and number (in the full
 * reference), the page or table used, the exact words where the answer rests on a sentence, and the link.
 * long = also say what it holds. A source we could not open always says so, and where its content was read instead.
 */
function sourceLine(q, long) {
  const closed = q.read === "not opened", name = String(q.full).trim().replace(/\.$/, ""), web = q.link ? ` <span class="url">${/^https?:/.test(q.link) ? `<a href="${safe(q.link)}">${safe(q.link.replace(/^https?:\/\//, ""))}</a>` : safe(q.link)}</span>` : q.no_link ? ` ${safe(q.no_link)}` : "";
  const words = q.quote ? ` Its words: "${safe(q.quote)}"` : "";
  return `<li id="ref-${q.n}" tabindex="-1"><span class="no">${q.n}</span><span>${safe(name)}.${q.page && !closed ? ` Used: ${safe(q.page)}.` : ""}${words}${closed ? ` <b>Not opened.</b>${q.supports ? ` ${safe(q.supports)}` : ""}` : long && q.supports && !q.quote ? ` <span class="backs">${safe(q.supports)}</span>` : ""}${web}</span></li>`;
}

/** The blocks of the part "Methods and sources": what was used, then the numbered sources in full. */
export function methodBlocks(r, refs, { long = false } = {}) {
  const closed = refs.items.filter((q) => q.read === "not opened").length, blocks = [`<p>Each formula, value and data set behind this answer. The small numbers in the text point to the list below${refs.fromFile ? ", and each page is where the formula or value stands in its source" : ""}.${closed && refs.fromFile ? ` ${closed} of the ${refs.items.length} sources could not be opened, and the list says so.` : ""}</p>`]; let group = "", rows = [];
  const flush = () => { if (rows.length) blocks.push({ table: "used", title: group, head: `<colgroup><col style="width:32%"><col style="width:26%"><col style="width:42%"></colgroup><thead><tr><th>What was used</th><th>In this answer</th><th>Source</th></tr></thead>`, rows }); rows = []; };
  for (const u of refs.rows) { if (u.group !== group) { flush(); group = u.group; } rows.push(`<tr><td>${safe(u.name)}</td><td>${safe(u.here)}</td><td>${u.found.length ? u.found.map(({ n, said }) => `<span class="from"><b>${n}</b> ${safe(said)}</span>`).join(" ") : u.from === "full" ? "Listed in the full report" : u.from === null ? "Set by the reader" : u.key === "S" ? "A usual range for this kind of ground, not a measured one. See the note on storage" : '<span class="na">not listed</span>'}</td></tr>`); }
  flush();
  refs.items.forEach((q, i) => blocks.push(`${i ? "" : "<h3>The sources</h3>"}<ol class="refs">${sourceLine(q, long)}</ol>`));
  blocks.push(`<p class="fine">Data built ${longDate(r.meta.data_date)}. Engine version ${safe(r.meta.engine_version)}. Values version ${safe(r.meta.values_version ?? "not available")}.${long || !refs.fromFile ? "" : " The full report says what each source holds."}</p>`);
  return blocks;
}
