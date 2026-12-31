// "How does that amount compare with the streams?"  The pumping beside the water that gaged streams carry when it is dry.
// The picture is drawn in one scale: a square twice as big in area is twice the water. Gold is the pumping, blue is the stream.
import { getFile } from "../store.js";
import { safe, whole, longDate, miles, plural } from "../lib/format.js";
import { basinsAround, watershedAt, chooseGages, mainGage, gpdToCfs, flowText, inWords, answerSentence, streamName, daysOld } from "../../engine/streams-near.js";
import { drawPlace } from "./deeper-streams-map.js";
import { caption, notAvailable, riverName } from "./deeper-common.js";

const UNIT = "cubic feet a second";
const COLUMNS = [["low", "Driest week in ten years"], ["august", "Usual August day"], ["now", "Latest flow"]];
const GROUPS = { own: "In the well's own watershed", down: "Downstream from there, in order", near: "Same river basin, but not downstream of the well" };

/** Today on the reader's own clock, as "2026-12-29". */
function todayHere() { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-"); }
const ago = (days) => (days <= 0 ? "today" : days === 1 ? "yesterday" : `${whole(days)} days ago`);

/** Opens the stream files for one place and picks the gages. */
async function streamsAt(point) {
  const [index, conditions] = await Promise.all([getFile("data/streams/index.json"), getFile("data/conditions.json")]);
  const basins = await Promise.all(basinsAround(index, point).map((code) => getFile(`data/streams/basin_${code}.json`)));
  const shed = watershedAt(basins, point), col = Object.fromEntries(conditions.streams.columns.map((name, i) => [name, i]));
  const today = new Map(conditions.streams.rows.map((r) => [r[col.id], { cfs: r[col.flow_cfs], date: r[col.flow_date], kind: r[col.flow_kind], level: r[col.percentile_class] }]));
  const gages = shed ? chooseGages(shed, index, point).map((g) => ({ ...g, now: today.get(g.id) ?? null })) : [];
  return { shed, gages, streams: basins.flatMap((b) => b.streams), index };
}

/** The flow in one column of the picture, or null when there is none. */
const flowIn = (gage, column) => (column === "low" ? gage.low?.cfs : column === "august" ? gage.august?.middle : gage.now?.cfs) ?? null;

const SMALLEST = 7;                           // pixels; a gold square smaller than this is hard to see

/**
 * Pixels for one side of the gold square, the same for every row. The largest flow that can be drawn whole just fits the space.
 * A stream too large for that is drawn with its corner cut off, and says so.
 */
function goldSide(amount, gages, room) {
  const flows = gages.flatMap((g) => COLUMNS.map(([c]) => flowIn(g, c))).filter((f) => f > 0 && room * Math.sqrt(amount / f) >= SMALLEST);
  return flows.length ? Math.min(room * 0.46, room * Math.sqrt(amount / Math.max(amount, ...flows))) : SMALLEST;
}

/** How the pumping measures against one flow, as a short sentence. */
function sentence(amount, flow) {
  if (flow < 0.005) return "The stream stops.";
  const words = inWords(amount, flow);
  return words === "about the same as" ? "The pumping is about the same." : words === "about twice" ? "The pumping is about twice this." : words.endsWith("times") ? `The pumping is ${words} this.` : `The pumping is ${words} this.`;
}

/** One cell: the stream as a blue square with the pumping standing beside it, then the numbers. high = the tallest square of the row. */
function cell(gage, column, title, amount, gold, room, high) {
  const flow = flowIn(gage, column), name = `<span class="st-name">${title}</span>`;
  if (flow === null) return `<td>${name}<span class="st-draw empty" style="height:${high}px" aria-hidden="true"></span><span class="st-none">Not available${column === "now" ? "" : ". The record is shorter than ten years"}.</span></td>`;
  const side = gold * Math.sqrt(flow / amount), drawn = Math.min(side, room).toFixed(1), kind = flow < 0.005 ? " dry" : side > room ? " cut" : "", size = kind === " dry" ? "" : `width:${drawn}px;height:${drawn}px`;
  return `<td>${name}<span class="st-draw" style="height:${high}px" aria-hidden="true"><span><i class="st-gold" style="width:${gold.toFixed(1)}px;height:${gold.toFixed(1)}px"></i><i class="st-blue${kind}" style="${size}"></i></span></span>
    <b>${flowText(flow)}</b> <span class="st-unit">${UNIT}</span><span class="st-part">${sentence(amount, flow)}${kind === " cut" ? " Too large to draw whole." : ""}</span></td>`;
}

/** The picture: a table, so that it also reads out loud and prints. */
function picture({ gages, shed }, amount, room) {
  const gold = goldSide(amount, gages, room), dates = [...new Set(gages.filter((g) => g.now).map((g) => g.now.date))]; let group = "", n = 0;
  const dated = (g) => (g?.now ? `Latest flow, ${shortDate(g.now.date)}` : "Latest flow");
  const rows = gages.map((g) => {
    const head = g.where !== group ? `<tr class="st-group"><th colspan="4" scope="colgroup">${GROUPS[g.where]}${g.where === "own" ? `, ${safe(shed.name)}` : ""}</th></tr>` : ""; group = g.where;
    const high = Math.ceil(Math.min(room, Math.max(gold, ...COLUMNS.map(([c]) => gold * Math.sqrt((flowIn(g, c) ?? 0) / amount))))) + 2;
    return `${head}<tr><th scope="row"><i class="st-no">${++n}</i><strong>${safe(g.river)}</strong> ${safe(g.spot)}<span>${miles(g.miles)} miles from the well${g.drains_sqmi ? `. Drains ${whole(g.drains_sqmi)} square miles` : ""}.</span></th>${COLUMNS.map(([c, t]) => cell(g, c, c === "now" ? dated(g) : t, amount, gold, room, high)).join("")}</tr>`;
  }).join("");
  return `<table class="st-table"><caption><i class="st-gold" style="width:16px;height:16px"></i> The pumping, ${flowText(amount)} ${UNIT}. <i class="st-blue" style="width:16px;height:16px"></i> The stream. Area shows the amount, in one scale for every square.</caption>
    <thead><tr><th scope="col">Stream and gage</th>${COLUMNS.map(([c, t]) => `<th scope="col">${c !== "now" ? t : dates.length === 1 ? dated(gages.find((g) => g.now)) : t}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table>`;
}
const shortDate = (iso) => new Date(iso + "T12:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });

/** How old the latest flows are, and how they rank for the season. */
function ageOf(gages) {
  const g = mainGage(gages); if (!g?.now) return "";
  const dates = [...new Set(gages.filter((x) => x.now).map((x) => x.now.date))], level = g.now.level ? `, ${g.now.level.toLowerCase()} for the season` : "";
  return `The latest flow of ${safe(streamName(g))} is ${g.now.kind === "daily mean" ? "the average for" : "one reading on"} ${longDate(g.now.date)}, ${ago(daysOld(g.now.date, todayHere()))}${level}.${dates.length > 1 ? ` The others: ${gages.filter((x) => x.now && x.now.date !== g.now.date).map((x) => `${safe(streamName(x))}, ${longDate(x.now.date)}`).join("; ")}.` : ""} The USGS marks new flows as provisional.`;
}

/** One line on August for the stream in the answer: a usual day and a dry one. */
const augustLine = (g) => (g?.where === "near" ? "That stream is in the same river basin, but not downstream of this well: no gage was found there. " : "") + (g?.august ? `On a usual August day that stream carries ${flowText(g.august.middle)} ${UNIT}. On one August day in ten it carries ${g.august.dry < 0.005 ? "nothing" : `${flowText(g.august.dry)} ${UNIT} or less`}.` : "");

/** What the river gives up, where the tool works that out. Otherwise, plainly, why it does not. */
function riverPart({ result, scenario }, gages) {
  const s = result?.ok ? result.stream : null, plain = "This compares amounts. It does not say the stream loses that much.";
  if (!s) return `<h3>Does the stream lose this much?</h3><p>${plain} A well first takes water stored in the ground, and a stream may feel it late, elsewhere or only in part. ${scenario.river === "off" ? "The river is turned off in your settings, so no share is worked out." : "The tool works out a share only for a well in the sand beside a river, where the distance and the sand between are known. For this well the link has not been measured."}</p>`;
  const taken = gpdToCfs(s.rate_gpd), same = gages.find((g) => g.river === s.name && g.low?.cfs > 0), share = Math.min(100, Math.max(0, s.share_pct));
  return `<h3>How much would come from the river?</h3><p>About ${share} percent of it would come from ${safe(riverName(s.name))} by day ${whole(s.days)}: ${flowText(taken)} ${UNIT}. ${s.share_low_pct !== s.share_high_pct ? `A silted bed gives ${s.share_low_pct} percent, an open bed ${s.share_high_pct} percent. ` : ""}${same ? `That part is ${inWords(taken, same.low.cfs)} what the river carries ${safe(same.spot)} in its driest week in ten years. ` : ""}</p>
    <p class="st-share" role="img" aria-label="${share} percent from the river, ${100 - share} percent from water stored in the sand"><i style="width:${share}%"></i></p><p class="st-split"><span>${share} percent from the river</span><span>${100 - share} percent from water stored in the sand</span></p><p>The squares above compare amounts. Only this part is worked out as water taken from the river.</p>`;
}

/** Springs, sinkholes and losing streams mapped close by. */
function karstPart(site) {
  const k = site.karst; if (!k || (!k.springs && k.losing_stream_mi === null)) return "";
  const found = [k.springs && plural(k.springs, "spring"), k.sinkholes && plural(k.sinkholes, "sinkhole")].filter(Boolean).join(" and ");
  const losing = k.losing_stream_mi === null ? "" : `${found ? "There is also a" : "The state has mapped a"} losing stream, one that sinks into the rock${k.losing_stream ? `: ${safe(k.losing_stream)}` : ""}, ${k.losing_stream_mi < 0.1 ? "less than 0.1 mile" : `${k.losing_stream_mi.toFixed(1)} miles`} away.`;
  return `<h3>${losing ? "Springs and losing streams" : "Springs"} close by</h3><p>${found ? `The state has mapped ${found} within 2 miles of the well. ` : ""}${losing} ${k.sinkholes || losing ? "In rock like this, water can travel through open channels, and under the hills that divide one watershed from the next. " : ""}Whether this well would draw from ${k.springs + (losing ? 1 : 0) > 1 ? "them" : "it"} was not measured.</p>`;
}

/** Where each number comes from, gage by gage. */
function recordTable(gages, index) {
  return `<details class="st-record"><summary>The record behind each number</summary><div><table><thead><tr><th scope="col">Gage</th><th scope="col">Driest week in ten years (7Q10)</th><th scope="col">Lowest week on record</th><th scope="col">One August day in ten is at or below</th></tr></thead><tbody>${gages.map((g) => `<tr><th scope="row"><a href="https://waterdata.usgs.gov/monitoring-location/${g.id}/" target="_blank" rel="noopener">${safe(`${g.river} ${g.spot}`)}</a>${g.after_dam ? `<span>Counted from ${g.after_dam.year}, after ${safe(g.after_dam.name)}.</span>` : ""}</th>
    <td>${g.low ? `${flowText(g.low.cfs)} ${UNIT}<span>${g.low.years} whole years, ${g.low.from} to ${g.low.to}</span>` : "Not available"}</td><td>${g.low ? `${flowText(g.low.lowest)} ${UNIT}` : "Not available"}</td><td>${g.august ? `${flowText(g.august.dry)} ${UNIT}<span>${g.august.years} Augusts, ${g.august.from} to ${g.august.to}</span>` : "Not available"}</td></tr>`).join("")}</tbody></table></div>
    <p>${safe(index.low)} ${safe(index.august)} Source: ${safe(index.source)}. Each gage's name opens its record at USGS.</p></details>`;
}

export function mount(el, ctx) {
  const { store } = ctx; let gone = false, place = "", found = null, trip = 0;
  el.innerHTML = `<div class="st"><div class="st-main"><p class="st-answer" aria-live="polite">Looking up the streams.</p><p class="st-august"></p><div class="st-missing"></div>
    <figure class="st-fig" hidden><div class="st-pic"></div><figcaption></figcaption></figure><div class="st-more"></div></div>
    <div class="st-side"><figure class="st-mapfig" hidden><div class="st-map"></div><figcaption></figcaption></figure><div class="st-words"></div></div></div>`;
  const $ = (name) => el.querySelector(".st-" + name);
  /** Finds the streams again only when the well has moved. */
  async function look() {
    const { site } = store.get(); if (!site) return;
    const key = `${site.point.lat},${site.point.lon}`; if (key === place) { paint(); return; }
    place = key; const mine = ++trip;
    try { const got = await streamsAt(site.point); if (gone || mine !== trip) return; found = got; paint(); drawMap(site.point, mine); }
    catch (error) { console.error(error); place = ""; if (!gone && mine === trip) $("answer").textContent = "The stream files did not load. Reload the page to try again."; }
  }
  /** The small map, drawn once for a place, with its caption. A place with no gage to show has no map. */
  async function drawMap(point, mine) {
    const fig = $("mapfig"), { shed, gages } = found; fig.hidden = true; if (!shed || !gages.length) return;
    try { await drawPlace($("map"), { ...found, point }); } catch (error) { console.error(error); return; }
    if (gone || mine !== trip) return; fig.hidden = false;
    fig.querySelector("figcaption").innerHTML = caption(`The well, its own small watershed (${safe(shed.name)}) and the ${gages.length === 1 ? "gage" : `${gages.length} gages`} in the list, numbered as there. North is up. Hover a gage for its name; the map never moves.`);
  }
  /** Writes everything for the present amount. */
  function paint() {
    const state = store.get(), { scenario, site } = state; if (!found || !site) return;
    const amount = gpdToCfs(scenario.rate_gpd), room = innerWidth <= 700 ? Math.min(92, (el.clientWidth - 24) / 3 - 22) : innerWidth < 1160 ? 104 : 128;
    $("answer").textContent = answerSentence(scenario.rate_gpd, mainGage(found.gages));
    $("august").textContent = augustLine(mainGage(found.gages));
    const has = found.gages.length > 0; $("fig").hidden = !has; $("pic").innerHTML = has ? picture(found, amount, room) : "";
    $("missing").innerHTML = has ? "" : notAvailable(found.shed ? "No streamgage with ten years of record is in this river basin or downstream of the well, so there is no stream to compare with." : "This place is outside the mapped watersheds, so there is no stream to compare with.");
    if (has) $("fig").querySelector("figcaption").innerHTML = caption(`${whole(scenario.rate_gpd)} gallons a day beside the gaged streams ${found.gages[0].where === "near" ? "of the same river basin" : "of the well's watershed and downstream"}. Gold is the pumping and blue is the stream. Area shows the amount, in one scale for every square; a cut corner means a stream too large to draw whole. The latest flows are provisional.`);
    $("words").innerHTML = `<div>${riverPart(state, found.gages)}</div>${karstPart(site) ? `<div>${karstPart(site)}</div>` : ""}<div><h3>How old is the latest flow?</h3><p>${ageOf(found.gages) || "The latest flow is not available for these gages."}${scenario.others.length ? " The amount here is your first well only." : ""}</p></div>`;
    const open = $("more").querySelector("details")?.open; $("more").innerHTML = found.gages.length ? recordTable(found.gages, found.index) : ""; if (open) $("more").querySelector("details").open = true;
  }
  let width = innerWidth; const onSize = () => { if (innerWidth !== width) { width = innerWidth; paint(); } };
  addEventListener("resize", onSize);
  const stop = store.subscribe((s, keys) => { if (keys.includes("site")) look(); else if (keys.includes("result") || keys.includes("scenario")) (s.site ? look() : null); });
  look();
  return { unmount() { gone = true; stop(); removeEventListener("resize", onSize); } };
}
