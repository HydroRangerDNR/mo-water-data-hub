// The one place every screen reads from and writes to. See contracts/APP.md.
//   route     "home" | "site" | "report" | "notes";  noteId = the part after #/notes/
//   scenario  what the user asked for;  site = everything known about the place;  result = the engine's answer
//   status    "idle" | "loading" | "ready" | "error";  message = plain words when something went wrong
//   day (null = the day pumping stops), selected, bearing, pinned { scenario, result, place }
//   checkMile = the distance the big number is read at: 1 mile until the reader changes it, never by itself
//   deep = settings of the longer questions under the site screen, plain names with numbers, for example { years: 10, months: 5 }
//   view "block" | "sheet";  camera "cut" | "above" | "front" inside the block;  notice = what an odd address was read as
//   back = the Site survey's own address (#/survey?...) for "Return to Plate 7";  arrival = what Plate 7 carried over
//   carry = address names this file does not use (run= from a run receipt, for example), kept so other parts can read them
import { loadSite } from "../engine/site.js";
import { assess } from "../engine/assess.js";
import { suggestWell } from "../engine/likely.js";
import { readNumber, KIND_OF } from "./lib/units.js";
import { ROCKS } from "./lib/rocks.js";

const APP = new URL("../", import.meta.url);
const BLANK = { lat: null, lon: null, rate_gpd: 1000000, days: 180, depth_ft: null, casing_ft: null, bedrock_ft: null, unit: null, T_override: null, S_override: null, leakance_override: null, river: "auto", walls: "auto", others: [], limit_ft: 10, radius_mi: 5 };
/** Values that belong to one spot. They are cleared when the well moves more than FAR_MI. */
const LOCAL = { casing_ft: null, bedrock_ft: null, unit: null, T_override: null, S_override: null, leakance_override: null, others: [] };
const FAR_MI = 3;
const READ_AT = 1;                            // miles; the same distance the statewide map uses

let state = { route: "home", noteId: null, scenario: { ...BLANK }, site: null, result: null, status: "idle", message: "", day: null, checkMile: READ_AT, checkChosen: false, depthChosen: false, selected: null, bearing: 90, view: "block", camera: "cut", notice: "", pinned: null, deep: {}, back: null, arrival: null, carry: {} };
const listeners = new Set();
let queued = 0, addressTimer = 0, trip = 0;

const get = () => state;
/** Shallow merge, then tells everyone which keys changed. */
function set(patch) {
  const keys = Object.keys(patch).filter((k) => patch[k] !== state[k]);
  if (!keys.length) return;
  state = { ...state, ...patch };
  // One painter that fails must not stop the others, nor the address and the engine run below.
  for (const fn of [...listeners]) { try { fn(state, keys); } catch (error) { console.error(error); } }
  if (keys.includes("checkMile") && state.site && state.status === "ready" && !queued) queued = requestAnimationFrame(() => { queued = 0; run(); });
  if (keys.some((k) => ["day", "checkMile", "selected", "bearing", "view", "camera", "scenario", "deep", "carry", "back", "arrival"].includes(k))) saveAddress();
}
function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }

/**
 * Reads any file of the app. A failed read is tried once more after a short wait, for shaky connections.
 * The index files (".../index.json") are read by several parts at once (the spine's data date and the engine read the grid
 * index; two paints of a question can ask for its index before the first read is back), so each is read once per visit
 * and shared. Callers only read what they get. Other files are read each time they are asked for, as before.
 */
const indexes = new Map();
export function getFile(path, again = true) {
  if (!/(^|\/)index\.json$/.test(path)) return readFile(path, again);
  if (!indexes.has(path)) indexes.set(path, readFile(path, again).catch((error) => { indexes.delete(path); throw error; }));
  return indexes.get(path);
}
async function readFile(path, again = true) {
  try {
    const reply = await fetch(new URL(path, APP));
    if (!reply.ok) throw new Error(`${path} did not load (${reply.status})`);
    return await reply.json();
  } catch (error) {
    if (!again) throw error;
    await new Promise((done) => setTimeout(done, 700));
    return readFile(path, false);
  }
}

/** Works out the answer for the present scenario and place: { result } or { failed: patch to set }. */
function work(extra) {
  try { return { result: assess({ ...state.scenario, check_mi: state.checkMile }, site()) }; }
  catch (error) { console.error(error); return { failed: { ...extra, result: null, status: "error", message: "The calculation stopped on this scenario. Change a value and try again." } }; }
}
const site = () => state.site;
/** Hands an answer to every screen. */
function deliver(result, extra) {
  const selected = result.neighbors.some((n) => n.id === state.selected) ? state.selected : null;
  set({ ...extra, result, selected, status: "ready", message: result.ok ? "" : result.problems.join(" "), ...settleArrival(extra.scenario ?? state.scenario) });
}

/** Runs the engine for the present scenario and place. */
function run(extra = {}) {
  if (!state.site) return;
  const done = work(extra);
  if (done.failed) { set(done.failed); return; }
  deliver(done.result, extra);
}

/**
 * New scenario values from a control. The engine runs at most once per drawn frame. While a dial is dragged this comes
 * many times a second, so the engine's work and the drawing of its answer are two separate steps: the page can answer
 * the hand between them, and neither step holds it for as long as both would.
 */
let handing = 0;
function change(patch) {
  const scenario = { ...state.scenario, ...patch }, extra = { scenario, notice: "" };
  if ("depth_ft" in patch) extra.depthChosen = true;
  if ("days" in patch) extra.day = null;
  if ("lat" in patch || "lon" in patch) { openSite(scenario.lat, scenario.lon); return; }
  state = { ...state, ...extra };
  if (queued) return;
  queued = requestAnimationFrame(() => {
    queued = 0;
    if (!state.site) return;
    const asked = state.scenario, place = state.site, done = work({ scenario: { ...asked }, notice: "" });
    clearTimeout(handing);
    handing = setTimeout(() => {
      if (state.site !== place) return;                            // another place opened meanwhile: its own run answers
      if (done.failed) { set(done.failed); return; }
      // The scenario the answer was worked out for. A newer one, set while the answer waited, is kept and has its own run queued.
      deliver(done.result, state.scenario === asked ? { scenario: { ...asked }, notice: "" } : { notice: "" });
    }, 0);
  });
  saveAddress();
}

/** The place whose files are in hand, and the address being opened. A place's own files must never be mixed with another's. */
let openPlace = "", opening = "";
const placeKey = (lat, lon) => `${(+lat).toFixed(5)},${(+lon).toFixed(5)}`;

const milesApart = (a, b) => Math.hypot((a.lat - b.lat) * 69, (a.lon - b.lon) * 69.17 * Math.cos(a.lat * Math.PI / 180));

/** The depth to start with where none was chosen: a well through the aquifer a large well would most likely use. */
const fitDepth = (s, site) => suggestWell(site, { rate_gpd: s.rate_gpd, days: s.days })?.depth_ft ?? 300;

/** Opens a place: loads its files, picks a fitting depth when the user has not chosen one, then runs the engine. */
async function openSite(lat, lon) {
  const mine = ++trip, old = state.scenario, far = old.lat === null || milesApart(old, { lat, lon }) > FAR_MI;
  const scenario = { ...old, ...(far && old.lat !== null ? LOCAL : {}), lat: +(+lat).toFixed(5), lon: +(+lon).toFixed(5) };
  const depthChosen = state.depthChosen && !(far && old.lat !== null);
  if (!depthChosen) scenario.depth_ft = null;
  set({ scenario, depthChosen, status: "loading", message: "", selected: null, day: null, result: far ? null : state.result });
  try {
    const site = await loadSite({ lat: scenario.lat, lon: scenario.lon }, { radius_mi: scenario.radius_mi, get: getFile });
    if (mine !== trip) return;
    if (scenario.depth_ft === null) scenario.depth_ft = fitDepth(scenario, site);
    openPlace = placeKey(scenario.lat, scenario.lon);
    state = { ...state, scenario: { ...state.scenario, depth_ft: state.scenario.depth_ft ?? scenario.depth_ft }, site };
    run({ site, scenario: { ...state.scenario } });
    for (const fn of [...listeners]) fn(state, ["site"]);
    writeAddress();
  } catch (error) {
    if (mine !== trip) return;
    console.error(error);
    set({ status: "error", result: null, message: "The files for this place did not load. Check the connection and try again." });
  }
}

/** Keeps this answer beside the next ones, or lets it go. */
function pin() { set({ pinned: state.pinned || !state.result?.ok ? null : { scenario: { ...state.scenario }, result: state.result, place: state.result.place } }); }

// ---- the address: every setting is in it, so any view can be sent as a link ---------------------------------
const NUMBERS = { rate: "rate_gpd", days: "days", depth: "depth_ft", casing: "casing_ft", bedrock: "bedrock_ft", limit: "limit_ft", radius: "radius_mi", t: "T_override", s: "S_override", leak: "leakance_override" };

// ---- the handoff from Plate 7, and address names that belong to other parts ----------------------------------------
// "Open in Drawdown" on the Site survey (js/survey-drawdown.js in the hub) opens
//   #/site?lat=..&lon=..&depth=..&rate=..&days=..&from=survey&back=<the survey's own address, encoded>
// with the short names above (depth may be left out, so this tool picks it).
//   from=survey  this run came from the survey. The page shows what was carried (js/main.js). The address keeps it
//                while the place, amount, days and depth are still the survey's; once the reader changes one, it is
//                left out, so a link sent on does not say the survey asked for something it did not.
//   filled       the carried names the survey left out and this tool filled in ("depth"). Written by this file next to
//                from=survey, so a reload still knows which value was the tool's own choice.
//   back         the survey's address, for "Return to Plate 7". Kept for the whole visit, even on screens whose
//                address has no room for it.
// Any other name this file does not use (run= from a run receipt, js/run/receipt-bridge.js, for example) is kept in
// the address as it came, so the part that owns it can read it. setCarry() changes or removes one.
/** Address names this file reads itself. */
const OWN = new Set(["lat", "lon", ...Object.keys(NUMBERS), "unit", "river", "walls", "more", "view", "mi", "mile", "day", "well", "line", "deep", "from", "filled", "back"]);
/** The values the survey hands over, by their short address names. */
const CARRIED = { rate: "rate_gpd", days: "days", depth: "depth_ft" };
const BACK_HOME = "#/survey";

/** The survey's address from back=, or null. Only a hash of the hub's own page is taken (the link always goes to ../index.html). */
const cleanBack = (text) => (typeof text === "string" && text.length <= 4000 && /^#\/[^\s"'<>`\\]*$/.test(text) ? text : null);
/** The link for "Return to Plate 7": the hub's page, at the survey's own address when the survey sent it. */
export const returnLink = () => `../index.html${state.back ?? BACK_HOME}`;

/**
 * What Plate 7 sent, read from an address that has from=survey.
 *   sent[key]    true when the survey gave a usable value; false when this tool fills it in
 *   adjusted     keys whose value this tool had to bring inside its limits
 *   values       the values as carried; a value the tool fills in is null until the first answer (settleArrival)
 */
function arrivalFrom(q, lat, lon) {
  const filled = new Set((q.get("filled") ?? "").split(",")), placed = Number.isFinite(lat) && Number.isFinite(lon);
  const arrival = { sent: { place: placed }, adjusted: [], values: { lat: placed ? +lat.toFixed(5) : null, lon: placed ? +lon.toFixed(5) : null } };
  for (const [short, key] of Object.entries(CARRIED)) {
    const got = q.has(short) && !filled.has(short) ? readNumber(q.get(short), KIND_OF[key]) : { value: null };
    arrival.sent[key] = got.value !== null;
    arrival.values[key] = got.value ?? (key === "depth_ft" ? null : BLANK[key]);
    if (got.value !== null && got.value !== parseFloat(q.get(short).replace(/,/g, ""))) arrival.adjusted.push(key);   // brought inside the limits
  }
  return arrival;
}
/** After the first answer, the depth this tool chose for a survey that sent none is fixed in the arrival record. */
function settleArrival(scenario) {
  const a = state.arrival;
  return a && a.values.depth_ft === null && scenario.depth_ft !== null ? { arrival: { ...a, values: { ...a.values, depth_ft: scenario.depth_ft } } } : {};
}
/** True while the place, amount, days and depth are still what the survey sent (or what this tool filled in for it). */
export function stillCarried(s = state.scenario) {
  const a = state.arrival?.values;
  if (!a || a.lat === null || s.lat === null) return false;
  return placeKey(a.lat, a.lon) === placeKey(s.lat, s.lon) && a.rate_gpd === s.rate_gpd && a.days === s.days && (a.depth_ft === null || a.depth_ft === s.depth_ft);
}
/** The names written after the tool's own settings: from=survey and filled while still carried, back, then kept names. */
function keptQuery() {
  const parts = [];
  if (stillCarried()) {
    parts.push("from=survey");
    const filled = Object.entries(CARRIED).filter(([, key]) => !state.arrival.sent[key]).map(([short]) => short);
    if (filled.length) parts.push(`filled=${filled.join(",")}`);        // fixed short names, nothing to encode
  }
  const other = new URLSearchParams();
  if (state.back) other.set("back", state.back);
  for (const [name, value] of Object.entries(state.carry)) other.set(name, value);
  if (other.toString()) parts.push(other.toString());
  return parts.join("&");
}
/** The handoff parts of an address: back= whenever it is there; from=survey and other names on the site and report screens. */
function readHandoff(q, route, lat, lon) {
  const patch = {}, back = cleanBack(q.get("back"));
  if (back) patch.back = back;
  if (route !== "site" && route !== "report") return patch;
  patch.carry = Object.fromEntries([...q].filter(([name]) => !OWN.has(name)));
  if (q.get("from") === "survey") patch.arrival = arrivalFrom(q, lat, lon);
  return patch;
}
/** Sets (or, with null, removes) an address name that belongs to another part, such as run= after a receipt is opened. */
function setCarry(name, value) {
  const carry = { ...state.carry };
  if (value === null || value === undefined) delete carry[name]; else carry[name] = String(value);
  set({ carry });
}

/** The settings as an address query. */
export function query() {
  const { scenario: s, view, camera, day, selected, bearing, checkMile, checkChosen } = state, q = new URLSearchParams();
  if (s.lat === null) return "";
  q.set("lat", s.lat); q.set("lon", s.lon);
  for (const [short, key] of Object.entries(NUMBERS)) if (s[key] !== null && !(key === "radius_mi" && s[key] === 5)) q.set(short, s[key]);
  if (s.unit) q.set("unit", s.unit);
  if (s.river === "off") q.set("river", "off");
  if (s.walls === "off") q.set("walls", "off");
  if (s.others.length) q.set("more", s.others.map((o) => [o.lat, o.lon, o.rate_gpd, o.depth_ft ?? ""].join(",")).join(";"));
  q.set("view", view === "block" && camera !== "cut" ? camera : view);
  if (checkChosen) q.set("mi", checkMile);
  if (day !== null) q.set("day", Math.round(day));
  if (selected) q.set("well", selected);
  if (bearing !== 90) q.set("line", bearing);
  const deep = Object.entries(state.deep).filter(([, v]) => v !== null && v !== undefined); if (deep.length) q.set("deep", deep.map(([k, v]) => `${k}:${v}`).join(","));
  const own = q.toString().replace(/%2C/g, ",").replace(/%3B/g, ";").replace(/%3A/g, ":"), kept = keptQuery();
  return kept ? `${own}&${kept}` : own;
}
const addressFor = (route, noteId = null) => (route === "home" ? "#/" : route === "notes" ? `#/notes${noteId ? "/" + noteId : ""}` : `#/${route}${query() ? "?" + query() : ""}`);
function saveAddress() {
  clearTimeout(addressTimer);
  addressTimer = setTimeout(writeAddress, 350);
}
/** Puts the present settings in the address without adding a step to Back. */
function writeAddress() {
  if (state.route !== "site" && state.route !== "report") return;
  const to = addressFor(state.route);
  if (to !== location.hash) history.replaceState(null, "", to);
}

/** Goes to another screen. patch may hold scenario values (lat, lon, rate_gpd...), a note id (id), or view, checkMile and the like. */
export function go(route, patch = {}) {
  const { id = null, ...rest } = patch, scenario = { ...state.scenario }, own = {};
  let moved = false, changed = false;
  for (const [k, v] of Object.entries(rest)) if (k in BLANK) { if (scenario[k] !== v) { if (k === "lat" || k === "lon") moved = true; else { scenario[k] = v; changed = true; } } } else own[k] = v;
  if ("checkMile" in own) own.checkChosen = true;
  if ("depth_ft" in rest && rest.depth_ft !== null) own.depthChosen = true;
  if (changed) own.scenario = scenario;
  if (Object.keys(own).length) state = { ...state, ...own };
  const name = route === "" ? "home" : route;
  if (moved) openSite(rest.lat, rest.lon); else if (changed && state.site) run({ scenario });
  const to = addressFor(name, id);
  if (to !== location.hash) { history.pushState(null, "", to); }
  set({ route: name, noteId: id, ...own });
}

/** Settings of the longer questions, written as "years:10,months:5". Only plain names with numbers are taken. */
const readDeep = (text) => Object.fromEntries((text ?? "").split(",").map((t) => t.split(":")).filter(([k, v]) => /^[a-z_]{1,20}$/.test(k) && v !== undefined && v !== "" && Number.isFinite(+v)).map(([k, v]) => [k, +v]));

/** Takes the settings out of the address: at the start, and when Back, Forward or a link changes it. */
export function readAddress() {
  if (state.route !== "home" && state.scenario.lat !== null && location.hash === addressFor(state.route, state.noteId)) return;   // already showing this
  if (state.status === "loading" && location.hash === opening) return;           // one step in the browser sends two events
  opening = location.hash;
  const [path, text = ""] = location.hash.replace(/^#\/?/, "").split("?"), [name = "", ...more] = path.split("/"), q = new URLSearchParams(text);
  const route = ["site", "report", "notes"].includes(name) ? name : "home", patch = { route, noteId: route === "notes" ? more.join("/") || null : null };
  const lat = parseFloat(q.get("lat")), lon = parseFloat(q.get("lon")), placed = Number.isFinite(lat) && Number.isFinite(lon);
  Object.assign(patch, readHandoff(q, route, lat, lon));
  if (route === "site" || route === "report") {
    if (!placed && (q.has("lat") || q.has("lon") || state.scenario.lat === null)) { trip++; set({ ...patch, scenario: { ...BLANK }, site: null, result: null, status: "idle", message: "" }); return; }
  }
  if (placed && patch.route !== "home" && patch.route !== "notes") {
    const s = { ...BLANK, lat, lon }, said = [];
    // The same reading rule as typing: units are converted, odd values are said, never swapped in silence.
    for (const [short, key] of Object.entries(NUMBERS)) {
      if (!q.has(short)) continue;
      const got = readNumber(q.get(short), KIND_OF[key]); if (got.value !== null) s[key] = got.value;
      if (got.note) said.push(got.value === null ? `The address gave ${short} as "${q.get(short).slice(0, 20)}", which could not be used.` : got.note);
    }
    // A rock unit is kept only when it is one of the tool's own codes; any other text is dropped and the notice says so.
    if (q.get("unit")) {
      const unit = q.get("unit");
      if (/^[A-Z][A-Z0-9_]{0,11}$/.test(unit) && Object.hasOwn(ROCKS, unit)) s.unit = unit;
      else said.push("The address gave a rock unit this tool does not know, so the depth picks the rock.");
    }
    if (q.get("river") === "off") s.river = "off";
    if (q.get("walls") === "off") s.walls = "off";
    s.others = (q.get("more") ?? "").split(";").map((t) => t.split(",").map(parseFloat)).filter((a) => a.length >= 3 && a.slice(0, 3).every(Number.isFinite)).map(([la, lo, rate_gpd, depth]) => ({ lat: la, lon: lo, rate_gpd, depth_ft: Number.isFinite(depth) ? depth : null, label: "Second well" }));
    const at = q.get("mi") ?? q.get("mile"), mile = at === null ? { value: null, note: "" } : readNumber(at, "miles"), day = parseFloat(q.get("day")), line = parseFloat(q.get("line")), view = q.get("view"); if (mile.note) said.push(mile.note);
    Object.assign(patch, { scenario: s, view: view === "sheet" ? "sheet" : "block", camera: ["above", "front"].includes(view) ? view : "cut", depthChosen: s.depth_ft !== null, checkMile: mile.value ?? READ_AT, checkChosen: mile.value !== null, deep: readDeep(q.get("deep")), bearing: Number.isFinite(line) ? ((line % 360) + 360) % 360 : 90, notice: said.join(" ") });
    const later = { selected: q.get("well"), day: Number.isFinite(day) && day >= 0 ? Math.min(day, 2 * s.days) : null }, here = state.site && state.status !== "loading" && openPlace === placeKey(lat, lon);
    if (here && s.depth_ft === null) s.depth_ft = fitDepth(s, state.site);          // the same place, from a link without a depth
    if (here) { set({ ...patch, ...later }); run({ day: later.day }); }
    else { const far = state.scenario.lat === null || milesApart(state.scenario, { lat, lon }) > FAR_MI; set({ ...patch, status: "loading", result: far ? null : state.result }); openSite(lat, lon).then(() => set({ day: later.day, notice: patch.notice, selected: state.result?.neighbors.some((n) => n.id === later.selected) ? later.selected : null })); }
    return;
  }
  set(patch);
}

export const store = { get, set, subscribe, change, openSite, pin, run: () => run(), blank: BLANK, setCarry, stillCarried, returnLink };
