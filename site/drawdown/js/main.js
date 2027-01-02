// Starts Drawdown: the frame around every screen (the atlas spine, the plate's masthead, the DRAFT band and the strip that
// shows what the Site survey carried over), the place search, and the screen that belongs to the address.
import { store, go, readAddress, query, getFile } from "./store.js";
import { safe, whole, longDate, countyLabel } from "./lib/format.js";
import { turnCss, plateTitle } from "./lib/screen.js";
import { DRAWDOWN_DRAFT } from "./lib/draft.js";

// Each screen is its own file and loads when first opened.
const SCREENS = {
  home: { file: "./home/home.js", css: "css/home.css", title: "Statewide" },
  site: { file: "./site/site.js", css: "css/site.css", title: "This site" },
  report: { file: "./report/report.js", css: "css/report.css", title: "Report" },
  notes: { file: "./notes/notes.js", css: "css/notes.css", title: "How this was made" }
};
// The browser tab: the screen's own name, then the tool ("This site | Drawdown (draft) | Missouri Water Data Hub").
const titleOf = (route) => plateTitle(route === "home" ? "" : SCREENS[route].title);
// outline = the state's shape from index.html, which the opening screen keeps until its real ground is drawn.
const stage = document.getElementById("stage"), ctx = { store, go, outline: document.querySelector("#opening .outline") };
let open = null, shown = null;

/** Adds a screen's stylesheet once and waits for it, so a screen never flashes unstyled. */
function addCss(href) {
  const have = document.querySelector(`link[data-screen-css][href="${href}"]`);
  if (have) { turnCss(have, true); return Promise.resolve(); }
  return new Promise((done) => { const l = document.createElement("link"); l.rel = "stylesheet"; l.href = href; l.dataset.screenCss = ""; l.onload = l.onerror = done; document.head.append(l); });
}
/** Turns off the styles of every other screen, so one screen's rules can never move things around on the next. */
function onlyCss(href) {
  for (const l of document.querySelectorAll("link[data-screen-css]")) turnCss(l, l.getAttribute("href") === href);
}

/** What shows when a screen's files did not load. (A listener, not an onclick attribute: the page's policy allows no inline script.) */
function broken(spot, route) {
  spot.innerHTML = `<div class="broken"><h1>${SCREENS[route].title}</h1><p>This part did not load. Reload the page to try again.</p><button class="solid" type="button">Reload</button></div>`;
  spot.querySelector("button").addEventListener("click", () => location.reload());
}

/** Swaps the screen when the route changes. */
async function show(route) {
  // The site screen starts over when a place is first chosen, or when an address has none.
  const want = route === "site" && store.get().scenario.lat === null ? "site without a place" : route;
  if (shown === want) return;
  shown = want; document.body.dataset.screen = route; document.title = titleOf(route);
  const spot = document.createElement("div"); spot.className = "screen screen-" + route;
  let screen = null;
  try {
    [screen] = await Promise.all([import(SCREENS[route].file), addCss(SCREENS[route].css)]);
  } catch (error) { console.error(error); }
  if (shown !== want) return;
  try { open?.unmount?.(); } catch (error) { console.error(error); }
  open = null; onlyCss(SCREENS[route].css); stage.replaceChildren(spot); scrollTo(0, 0);
  // Focus was on a control of the screen that was just replaced (a starting site, the map, a found place), or nowhere:
  // the new screen's heading takes it, as the notes screen does, so the next Tab goes on from there.
  // (Not on the first screen of a visit: there the first Tab goes to "Skip to the page", as on every page of the site.)
  const lost = !first && (!document.activeElement || document.activeElement === document.body || !document.activeElement.isConnected);
  try { if (!screen) throw new Error("missing"); open = screen.mount(spot, ctx); }
  catch (error) { if (screen) console.error(error); broken(spot, route); }
  if (lost || moved) focusHeading(spot);
  moved = false; first = false;
}
let moved = false, first = true;
/** Puts the keyboard on a screen's first heading, without scrolling (the screen starts at the top). */
function focusHeading(spot) {
  const h = spot.querySelector("h1") ?? spot.querySelector("h2");
  if (!h) return;
  if (!h.hasAttribute("tabindex")) h.tabIndex = -1;
  h.focus({ preventScroll: true });
}

// ---- the frame: DRAFT band, build date, the return trip to the Site survey, and the strip of carried values -------------
/** The DRAFT band on every screen: the exact sentence from js/lib/draft.js, its first word set as a stamp. */
function paintDraft() {
  const band = document.getElementById("draft"), [first, ...rest] = DRAWDOWN_DRAFT.split(" "), stamp = document.createElement("span");
  stamp.className = "stamp"; stamp.textContent = first;
  band.replaceChildren(stamp, " " + rest.join(" "));
  // The hub keeps the same sentence in ../js/draft.js (HubDraft.DRAWDOWN). If the two ever differ, say so where the checks look.
  if (window.HubDraft && window.HubDraft.DRAWDOWN !== DRAWDOWN_DRAFT) console.error("The DRAFT sentence in js/lib/draft.js is not the same as HubDraft.DRAWDOWN in js/draft.js.");
}

/** The day the rock grid was built, in the spine: the same date every result and report gives. It says what was built, since no measurement is from that day. */
function paintDataDate() {
  const line = document.getElementById("data-date");
  getFile("data/grid/index.json").then((index) => {
    if (!/^\d{4}-\d{2}-\d{2}/.test(index?.built ?? "")) throw new Error("the grid index has no build date");
    const time = document.createElement("time"); time.dateTime = index.built.slice(0, 10); time.textContent = longDate(index.built);
    line.replaceChildren("Rock layers built ", time);
  }).catch(() => { line.textContent = "Build date not available"; });
}

/** Everything above the screen, measured, so screens that fill the window can subtract it (--head in css/tokens.css). */
function measureHead() { document.documentElement.style.setProperty("--head", Math.round(stage.offsetTop) + "px"); }
new ResizeObserver(measureHead).observe(document.querySelector(".bind"));
for (const part of [".mast", "#draft", "#arrive"]) new ResizeObserver(measureHead).observe(document.querySelector(part));

const arrive = document.getElementById("arrive");
const ARROW = '<svg width="13" height="11" viewBox="0 0 14 12" aria-hidden="true"><path d="M13 6H3" stroke="currentColor" stroke-width="1.6"/><path d="M6.4 1.8L1.4 6L6.4 10.2" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
const CHANGED_WORDS = { place: "place", rate_gpd: "amount", days: "pumping days", depth_ft: "depth" };
/** The county of the carried place, once the place's files are in (only when the files are for that place). */
function carriedCounty(s, v) {
  const p = s.site?.point;
  return p && Math.abs(p.lat - v.lat) < 1e-5 && Math.abs(p.lon - v.lon) < 1e-5 ? countyLabel(s.site.county) : "";
}
/**
 * "Return to the survey" goes back to the survey's own address (back= in the address), or to the survey's start when it
 * sent none. Without a survey behind the visit there is nothing to return to, so the box in the spine stays away.
 * After "Open in Drawdown" the strip below the DRAFT band lists what the survey carried, on the site and report
 * screens; a value the survey left out is marked as filled in here, and the strip says when the reader has since changed one.
 */
function paintHandoff() {
  const s = store.get(), a = s.arrival, back = store.returnLink();
  for (const link of document.querySelectorAll("[data-return]")) link.href = back;
  document.getElementById("return").hidden = !s.back && !a;
  document.querySelector("#return small").textContent = back.includes("#/survey?") ? "Site survey, Drawdown section" : "Site survey";
  const showing = Boolean(a) && (s.route === "site" || s.route === "report");
  arrive.hidden = !showing;
  if (!showing) return;
  const v = a.values, note = (key) => (!a.sent[key] ? ' <span class="filled">filled in here</span>' : a.adjusted.includes(key) ? ' <span class="filled">adjusted here</span>' : "");
  const county = a.sent.place ? carriedCounty(s, v) : "";
  const items = [
    a.sent.place ? `${v.lat.toFixed(4)}, ${v.lon.toFixed(4)}${county ? ", " + safe(county) : ""}` : "No place was sent",
    `${whole(v.rate_gpd)} gallons a day${note("rate_gpd")}`,
    `${whole(v.days)} ${v.days === 1 ? "day" : "days"}${note("days")}`,
    v.depth_ft === null ? "Depth being chosen" : `${whole(v.depth_ft)} ft deep${note("depth_ft")}`
  ];
  const now = s.scenario, moved = now.lat === null || Math.abs(now.lat - v.lat) > 1e-5 || Math.abs(now.lon - v.lon) > 1e-5;
  const changed = !a.sent.place ? [] : [moved && "place", now.rate_gpd !== v.rate_gpd && "rate_gpd", now.days !== v.days && "days",
    v.depth_ft !== null && now.depth_ft !== null && now.depth_ft !== v.depth_ft && "depth_ft"].filter(Boolean);
  if (changed.length) items.push(`<span class="changed">Changed here: ${changed.map((k) => CHANGED_WORDS[k]).join(", ")}</span>`);
  arrive.innerHTML = `<p><b>From the Site survey:</b> ${items.map((t) => (t.startsWith("<span") ? t : `<span>${t}</span>`)).join("")}</p><a data-return href="${safe(back)}">${ARROW} Return to the survey</a>`;
}

// ---- header: the tool's screens -----------------------------------------------------------------------------------
function paintNav() {
  const { route, scenario } = store.get(), has = scenario.lat !== null;
  for (const a of document.querySelectorAll(".screens [data-go]")) {
    const to = a.dataset.go, needs = to === "site" || to === "report";
    a.setAttribute("aria-current", to === route ? "page" : "false"); a.hidden = needs && !has;
    a.href = to === "home" ? "#/" : needs ? `#/${to}?${query()}` : "#/" + to;
  }
}
// The plate's own links (its name, "Drawdown" in the spine, the screens) go through the router; the other tabs of the spine are plain links.
for (const part of document.querySelectorAll(".bind, .mast")) part.addEventListener("click", (e) => {
  const a = e.target.closest("[data-go]");
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault(); go(a.dataset.go);
});
// "Skip to the page" moves the focus without changing the address, which the router would read as a screen.
document.querySelector(".skip").addEventListener("click", (e) => { e.preventDefault(); stage.focus(); });

// ---- place search: towns, counties, rivers, lakes, or "38.02, -94.29" -------------------------------------------
const box = document.getElementById("find"), list = document.getElementById("found");
let places = null, hits = [], at = -1;
/** Two numbers typed as latitude and longitude, or null. West longitudes may be typed without the minus sign. */
function asPoint(text) {
  // Degrees, minutes and seconds: 38 30 00, 92 06 00
  const d = text.replace(/[NnWw°'"′″,;]+/g, " ").trim().split(/\s+/).map(Number);
  if (d.length === 6 && d.every(Number.isFinite)) { const turn = ([a, b, c]) => Math.abs(a) + b / 60 + c / 3600; return pointAt(turn(d.slice(0, 3)), turn(d.slice(3))); }
  const m = text.trim().match(/^(-?\d{2}(?:\.\d+)?)\s*[°N,\s]+\s*(-?\d{2}(?:\.\d+)?)\s*°?\s*W?$/i);
  if (!m) return null;
  return pointAt(+m[1], +m[2]);
}
/** Puts two numbers in the right order and checks they are near Missouri. */
function pointAt(a, b) {
  if (a < 0 || a > 60) [a, b] = [b, a];
  b = -Math.abs(b);
  return a > 35 && a < 42 && b < -88 && b > -97 ? { name: `${+a.toFixed(5)}, ${+b.toFixed(5)}`, kind: "point", lat: +a.toFixed(5), lon: +b.toFixed(5), county: "" } : null;
}
const WRITTEN_OUT = new Map([["st", "saint"], ["ste", "saint"], ["sainte", "saint"], ["mt", "mount"], ["ft", "fort"]]);
/**
 * A name as two spellings of it are compared: small letters, no accents or apostrophes, a space for a period or a hyphen, and
 * Saint (Ste. too), Mount and Fort written out. typing: the last word may be half typed, so it stays ("st" can become "stockton").
 */
function plain(name, typing = false) {
  const words = name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f'\u2018\u2019\u02bc`´]/g, "").replace(/[.\u2010-\u2013\s-]+/g, " ").trim().split(" ");
  return words.map((w, i) => (typing && i === words.length - 1 ? w : WRITTEN_OUT.get(w) ?? w)).join(" ");
}
/** The same name without its spaces, for "desoto" and "belnor". */
const closed = (name) => name.replace(/ /g, "");
/** What stands after a place's name in the list. The City of St. Louis is in no county. */
const kindOf = (p) => (p.kind === "county" && /\bcity$/i.test(p.name) ? "Independent city" : KINDS[p.kind] + (p.county && p.kind !== "county" ? ", " + safe(countyLabel(p.county)) : ""));
const KINDS = { town: "Town", community: "Community", county: "County", river: "River", lake: "Lake", point: "Go to this point" };
async function search() {
  const text = box.value.trim().toLowerCase().replace(/[, ]+(mo|missouri)\.?$/, ""), want = plain(text, true), point = asPoint(box.value);
  if (point) hits = [point];
  else if (want.length < 2) hits = [];
  else {
    places ??= getFile("data/places.json").then((p) => p.rows.map(([name, kind, lat, lon, county, size]) => ({ name, kind, lat, lon, county, size: size || 0, key: plain(name) })));
    try { await places; } catch { places = null; hits = []; at = -1; paintHits(); sayFound("The list of places did not load. Coordinates still work: 38.02, -94.29"); return; }
    const done = plain(text), rank = { town: 0, county: 1, community: 2, lake: 3, river: 4 }, all = await places;
    const starts = (p) => p.key.startsWith(want) || p.key.startsWith(done), same = (p) => p.key === want || p.key === done;
    hits = all.filter((p) => p.key.includes(want) || p.key.includes(done));
    if (!hits.length) hits = all.filter((p) => closed(p.key).includes(closed(want)));
    hits = hits.sort((a, b) => (starts(a) ? 0 : 1) - (starts(b) ? 0 : 1) || (same(a) ? 0 : 1) - (same(b) ? 0 : 1) || rank[a.kind] - rank[b.kind] || b.size - a.size).slice(0, 7);
  }
  at = hits.length ? 0 : -1; paintHits();
}
// A message for no match (or a list that did not load) is not an option, so it goes in its own status line outside the
// listbox, where screen readers hear it; the listbox stays closed (aria-expanded false) while it has no options.
const said = document.createElement("p"); said.className = "find-said"; said.setAttribute("role", "status"); said.hidden = true; list.after(said);
function sayFound(text) { said.textContent = text; said.hidden = !text; }
function paintHits() {
  const none = !hits.length && box.value.trim().length > 1;
  list.hidden = !hits.length; box.setAttribute("aria-expanded", hits.length > 0);
  sayFound(none ? (/^\d{5}$/.test(box.value.trim()) ? "ZIP codes are not covered. Type a town, a county, or coordinates." : "No Missouri town, county or river by that name. Coordinates work too: 38.02, -94.29") : "");
  list.innerHTML = hits.map((p, i) => `<li role="option" id="hit${i}" aria-selected="${i === at}"><b>${safe(p.name)}</b> <span>${kindOf(p)}</span></li>`).join("");
  at >= 0 && hits.length ? box.setAttribute("aria-activedescendant", "hit" + at) : box.removeAttribute("aria-activedescendant");
}
function choose(p) {
  if (!p) return;
  box.value = ""; hits = []; at = -1; paintHits();
  moved = true;                                                   // the place was asked for: the next screen takes the keyboard (show)
  shown === "home" && open?.drill ? open.drill(p.lat, p.lon) : go("site", { lat: p.lat, lon: p.lon });
}
box.addEventListener("input", search);
box.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (hits.length) at = (at + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length; paintHits(); }
  else if (e.key === "Enter") choose(hits[at]); else if (e.key === "Escape") { box.value = ""; hits = []; at = -1; paintHits(); }
});
box.addEventListener("blur", () => setTimeout(() => { list.hidden = true; sayFound(""); box.setAttribute("aria-expanded", false); box.removeAttribute("aria-activedescendant"); }, 150));
box.addEventListener("focus", () => { if (hits.length) paintHits(); });
list.addEventListener("pointerdown", (e) => { const li = e.target.closest("[role=option]"); if (li) { e.preventDefault(); choose(hits[+li.id.slice(3)]); } });

// ---- start ----------------------------------------------------------------------------------------------------------
const NAV_KEYS = ["route", "scenario", "view", "day", "selected", "checkMile", "deep", "carry", "back", "arrival"];
const HANDOFF_KEYS = ["route", "scenario", "site", "arrival", "back"];
store.subscribe((s, keys) => {
  if (keys.includes("route") || (keys.includes("scenario") && s.route === "site")) show(s.route);
  if (keys.some((k) => NAV_KEYS.includes(k))) paintNav();
  if (keys.some((k) => HANDOFF_KEYS.includes(k))) paintHandoff();
});
addEventListener("popstate", readAddress);
// When someone edits the address by hand while the statewide screen is open, that screen starts again with the new question.
addEventListener("hashchange", () => { const was = shown; readAddress(); if (was === "home" && store.get().route === "home") { shown = null; show("home"); } });
paintDraft(); paintDataDate();
readAddress(); show(store.get().route); paintNav(); paintHandoff(); measureHead();
