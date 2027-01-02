// Neighbor wells (Figure 4): every well on record within the search distance hung at its true depth over the rock at
// your well, and all of them in a table. Blue is a well's water; gold is the part this pumping takes, red past your number.
// Hovering a well says what it is; a click picks it (the block and the map mark it too). Nothing moves.
// Under the figure: the wells at drought water levels (result.mgs_method.drought, engine/drought.js): the drought water
// level, the estimated pump depth, the water above the pump and whether the high case reaches it (lib/reach.js words;
// wells already short, or taken to the pump by the nearby pumping alone, say so instead of a plain "No").
import { whole, feet, feetShort, miles, directionWord, safe, plural, withCommas } from "../lib/format.js";
import { ROCKS, layerName } from "../lib/rocks.js";
import { wellKind, recordShown, placeShown } from "../lib/symbols.js";
import { DRAWDOWN_DRAFT } from "../lib/draft.js";
import { INK, RED, HYDRO, GOLD, rockInk, patterns, label, wellSymbol, pumpSymbol, wellFill, wellKey, textWidth, SANS, touches, ticks, caption } from "./engrave.js";
import { wellNote } from "./plan.js";
import { leadOf, dayShown } from "./lead.js";
import { noRange, spanNote, hardestFirst, allTyped } from "./findings.js";
import { put } from "../lib/put.js";
import { reachCell, reachKey, reachSentence, listedApart } from "../lib/reach.js";

const f1 = (v) => v.toFixed(1), clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const CROWD = 150;            // past this many wells, only those that matter most are drawn in full
const SHOW_DRY = 5;          // drought rows listed under the figure; every row is in the table of all wells
/** One decimal at most: the engine gives drought levels and water above a pump in tenths of a foot. */
const tenth = (v) => (v === null || v === undefined || !Number.isFinite(v) ? "not available" : withCommas(+v.toFixed(1)));
let pumps = 0, thin = 0;          // estimated pumps drawn on the chart, and wells drawn as thin lines, for the caption

// How close in pixels the pointer must be, tried in turn: to a well drawn in full, to any other, then to the whole width of the
// symbol of one drawn in full, where nothing else is that near.
const NEAR = [[true, 3], [false, 5], [true, 6.5]];
/**
 * The well under the pointer on the chart, or null. A well drawn in full comes before a thin line near it. Where several
 * stand within a pixel or so of each other, each answers to its own part of the height, the shallowest at the top, so none is
 * out of reach. spots: [{ n, x, top, bottom, strong }].
 */
export function spotAt(spots, x, y) {
  for (const [strong, near] of NEAR) {
    const close = spots.filter((s) => s.strong === strong && Math.abs(s.x - x) <= near); if (!close.length) continue;
    const first = close.reduce((a, b) => (Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a)), group = close.filter((s) => Math.abs(s.x - first.x) <= 1.5).sort((a, b) => a.bottom - b.bottom);
    const top = group[0].top, low = group.at(-1).bottom; if (y < top || y > low) continue;
    return group[Math.min(group.length - 1, Math.floor((y - top) / (low - top) * group.length))].n;
  }
  return null;
}

export function mountLedger(el, { store }) {
  el.innerHTML = `<figure><h2 class="nh"></h2><div class="nbwrap"><svg class="nbchart" role="img"></svg><p class="hovertip" role="status" hidden></p></div><p class="nl"><button class="plain all" type="button" aria-haspopup="dialog"></button></p><p class="told"></p><figcaption></figcaption></figure><section class="drought" aria-label="Neighbor wells at drought water levels" hidden></section><dialog class="panel every" aria-labelledby="every-title"></dialog>`;
  const [title, svg, tip, all, told, cap, dry, box] = ["h2", ".nbchart", ".hovertip", ".all", ".told", "figcaption", ".drought", "dialog"].map((q) => el.querySelector(q)); let sort = { key: "drop", down: true }, onlyReached = false, film = null, spots = [];
  all.addEventListener("click", () => { paintTable(); box.showModal(); });
  box.addEventListener("click", (e) => {
    if (e.target === box) return box.close(); const b = e.target.closest("[data-sort],[data-act],[data-id]"); if (!b) return;
    if (b.dataset.sort) { sort = { key: b.dataset.sort, down: sort.key === b.dataset.sort ? !sort.down : ["drop", "share", "depth", "room", "high", "reach"].includes(b.dataset.sort) }; paintTable(b.dataset.sort); }
    else if (b.dataset.act === "close") box.close(); else if (b.dataset.act === "csv") download(); else if (b.dataset.act === "reached") { onlyReached = !onlyReached; paintTable("reached"); } else { store.set({ selected: b.dataset.id }); box.close(); }
  });
  // Hover names a well; a click picks it, or lets it go.
  const wellAt = (e) => { const b = svg.getBoundingClientRect(); return spotAt(spots, e.clientX - b.left, e.clientY - b.top); };
  svg.addEventListener("pointermove", (e) => {
    const n = wellAt(e); svg.style.cursor = n ? "pointer" : ""; if (!n) { tip.hidden = true; return; }
    const b = svg.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top; tip.innerHTML = wellNote(n, store.get().result, film ? { day: dayShown(store.get()), drop: dropOf(n, film) } : null); tip.hidden = false;
    tip.style.transform = `translate(${f1(clamp(x + 14, 0, b.width - tip.offsetWidth))}px, ${f1(Math.max(0, y - tip.offsetHeight - 10))}px)`;
  });
  svg.addEventListener("pointerleave", () => { tip.hidden = true; });
  svg.addEventListener("click", (e) => { const n = wellAt(e); if (n) store.set({ selected: store.get().selected === n.id ? null : n.id }); });

  /** Drop on the day the playhead shows, or on the last day of pumping. */
  const dropOf = (n, days) => (!n.drop ? null : days ? days.get(n.id) ?? 0 : n.drop.p50);
  /** Each neighbor's drought row (pump depth, water above it, the high case), by well id; kept per result. */
  let droughtFor = null, droughtRows = new Map();
  const droughtOf = (id) => { const r = store.get().result; if (r !== droughtFor) { droughtFor = r; droughtRows = new Map((r?.mgs_method?.drought?.wells ?? []).map((w) => [w.id, w])); } return droughtRows.get(id) ?? null; };

  /** The chart: rock at your well, pale, with each well hanging from the top at its distance and true depth. */
  function chart(result, days, selected) {
    const W = Math.round(svg.clientWidth); if (!W) return;
    const reach = result.scenario.radius_mi ?? 5, limit = result.scenario.limit_ft, list = result.neighbors, deepest = Math.max(100, ...list.map((n) => n.depth_ft ?? 0));
    const dmax = deepest * 1.08, marks = ticks(dmax, 4).filter((v) => v <= dmax), H = 322, x0 = 58, x1 = W - 16, y0 = 42, y1 = H - 36;
    const x = (mi) => x0 + mi / reach * (x1 - x0), y = (ft) => y0 + Math.min(ft, dmax) / dmax * (y1 - y0), g = [], words = [], took = [];
    const rocks = result.column.filter((c) => c.top_ft < dmax);
    g.push(`<defs>${patterns("nb", rocks.map((c) => c.code), { scale: 0.8, opacity: 0.4 })}</defs>`);
    for (const c of rocks) { const a = y(c.top_ft), b = y(c.bot_ft); g.push(`<rect x="${x0}" y="${f1(a)}" width="${f1(x1 - x0)}" height="${f1(b - a)}" fill="${rockInk(c.code).fill}" fill-opacity=".55"/><rect x="${x0}" y="${f1(a)}" width="${f1(x1 - x0)}" height="${f1(b - a)}" fill="url(#nb-${c.code})"/>`); }
    g.push(`<rect x="${x0}" y="${y0}" width="${f1(x1 - x0)}" height="${y1 - y0}" fill="none" stroke="${INK}" stroke-width="1"/>`);
    for (const v of marks) if (v <= dmax) g.push(`<path d="M${x0} ${f1(y(v))}h-5" stroke="${INK}"/>${label(x0 - 8, y(v) + 5, whole(v), "nb-t", { anchor: "end", halo: false })}`);
    g.push(label(x0 - 8, y0 - 16, "ft", "nb-t", { anchor: "end", halo: false }));
    for (let m = 0; m <= reach; m++) g.push(`<path d="M${f1(x(m))} ${y1}v5" stroke="${INK}"/>${label(x(m), y1 + 22, m ? `${m}${m === reach ? " mi" : ""}` : "Well", "nb-t", { anchor: m === 0 ? "start" : m === reach ? "end" : "middle", halo: false })}`);
    // The wells to name: the one that loses the most, and the one picked, if it is another.
    const hit = hardestFirst(result, (n) => dropOf(n, days)), named = [hit[0], list.find((n) => n.id === selected)].filter((n, i, all) => n && all.indexOf(n) === i);
    pumps = thin = 0; spots = [];
    // In a crowd, a well that is not named, picked or past the reader's number is a thin line, so the ones that are can be seen.
    const full = (n) => list.length <= CROWD || named.includes(n) || dropOf(n, days) > limit;
    for (const n of [...list].sort((a, b) => full(a) - full(b) || !!a.drop - !!b.drop || (a.id === selected) - (b.id === selected))) {
      const px = x(Math.min(n.dist_mi, reach)), pick = n.id === selected, d = dropOf(n, days), known = n.depth_ft !== null && n.depth_ft > 0, bottom = known ? y(n.depth_ft) : y0 + 12;
      spots.push({ n, x: px, top: y0 - 20, bottom: bottom + 4, strong: full(n) && (Boolean(n.drop) || pick) });
      if (!full(n)) { thin++; g.push(`<path class="w" data-id="${safe(n.id)}" d="M${f1(px)} ${y0}V${f1(bottom)}" stroke="${INK}" stroke-width=".7" stroke-opacity=".35"/>`); continue; }
      const parts = [`<path d="M${f1(px)} ${y0}V${f1(bottom)}" stroke="${INK}" stroke-width="${pick ? 2 : n.drop ? 1.2 : 0.9}" stroke-opacity="${n.drop || pick ? 1 : 0.8}"${known ? "" : ' stroke-dasharray="2 2"'}/>`];
      if (n.drop && known && n.room_ft !== null && n.water_ft !== null) {
        const wl = y(n.water_ft), lost = Math.max(3, y(n.water_ft + d) - wl), over = d > limit;
        parts.push(`<rect x="${f1(px - 3)}" y="${f1(wl)}" width="6" height="${f1(Math.max(0, bottom - wl))}" fill="${HYDRO}" stroke="${INK}" stroke-width=".9"/><rect x="${f1(px - 5)}" y="${f1(wl)}" width="10" height="${f1(Math.min(lost, Math.max(3, bottom - wl)))}" fill="${over ? RED : GOLD}" stroke="${INK}" stroke-width=".9"/>`);
      }
      const pump = known ? droughtOf(n.id)?.pump_depth_ft : null;          // the estimated pump depth, a short crossbar on the well's line
      if (pump > 0 && pump <= n.depth_ft) { parts.push(`<path d="M${f1(px - 6)} ${f1(y(pump))}h12" stroke="${INK}" stroke-width="2"/>`); pumps++; }
      parts.push(wellSymbol(n.kind, px, y0 - 12, { r: n.drop ? 4.2 : 3, fill: pick ? "#F1D38A" : wellFill(n, limit, d), width: pick ? 1.8 : 1.1 }));
      g.push(`<g class="w" data-id="${safe(n.id)}">${parts.join("")}</g>`);
    }
    g.push(`<path d="M${f1(x(0))} ${y0}V${y1}" stroke="${RED}" stroke-width="2.4"/>${pumpSymbol(x(0), y0 - 12, 0.62)}`);
    // Each named well's words, set to the side with more room, with a leader from its line; a second name moves down clear of the first.
    for (const n of named) {
      const px = x(Math.min(n.dist_mi, reach)), bottom = y(n.depth_ft ?? dmax * 0.1), left = px > (x0 + x1) / 2, d = dropOf(n, days);
      const a = `${wellKind(n.kind).name}${n.name ? " " + n.name : ""}, ${miles(n.dist_mi)} mi ${n.bearing}`;
      const b = n.drop ? dropWords(n, d, days) : n.depth_ft ? `${whole(n.depth_ft)} ft deep, not estimated` : "not estimated";
      const wa = textWidth(a, `700 15px ${SANS}`), wb = textWidth(b, `500 15px ${SANS}`), w = Math.max(wa, wb), tx = left ? Math.max(px - 12, x0 + 6 + w) : Math.min(px + 12, x1 - 6 - w), boxAt = (ly) => ({ x: left ? tx - w : tx, y: ly - 13, w, h: 36 });
      const base = y(clamp((n.depth_ft ?? 0) * 0.85, dmax * 0.3, dmax * 0.82)), tries = [0, 44, -44, 88, -88].map((dy) => clamp(base + dy, y0 + 18, y1 - 26));
      const ly = tries.find((t) => !took.some((q) => touches(q, boxAt(t)))) ?? tries[0];
      const from = Math.min(bottom, ly - 5);          // the leader starts on the well's own line, at or above its bottom
      g.push(`<path d="M${f1(px)} ${f1(from)}V${f1(ly - 5)}H${f1(tx + (left ? 4 : -4))}" fill="none" stroke="${INK}" stroke-width=".9"/>`);
      words.push(label(tx, ly, a, "nb-t b", { anchor: left ? "end" : "start" }), label(tx, ly + 20, b, "nb-t", { anchor: left ? "end" : "start" }));
      took.push(boxAt(ly));
    }
    // Rock names where a band has room and no words are there already.
    for (const c of rocks) {
      const a = y(c.top_ft), b = y(c.bot_ft), t = layerName(c), w = textWidth(t, `600 15px ${SANS}`), box = { x: x0 + 8, y: (a + b) / 2 - 7, w, h: 16 };
      if (b - a > 19 && !took.some((q) => touches(q, box))) { words.push(label(x0 + 8, (a + b) / 2 + 5, t, "nb-b")); took.push(box); }
    }
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("height", H); put(svg, g.join("") + words.join(""));
    svg.setAttribute("aria-label", `The ${plural(list.length, "well")} within ${reach} miles hung at their true depth over the rock at your well. ${named.map((n) => a11y(n, days)).join(" ")}`);
  }
  /** A named well's drop and range. A drop under 0.01 ft says so once: "drops under 0.01 ft, at most 2.8". */
  const noted = (n) => spanNote(store.get().result, n.drop), dropWords = (n, d, days) => (d < 0.01 ? `drops under 0.01 ft${days || n.drop.p90 < 0.01 ? "" : `, at most ${feet(n.drop.p90)}`}` : `drops ${feet(d)} ft${days ? "" : noted(n)}`);
  const a11y = (n, days) => `${wellKind(n.kind).name}, ${miles(n.dist_mi)} miles ${directionWord(n.bearing)}${n.drop ? `, drops ${feet(dropOf(n, days))} feet` : ""}.`;

  /** days: each neighbor's drop on the day of the film the screen shows, by id, or null on the day the pump stops. */
  function paint(days) {
    const { result, selected } = store.get(); if (!result?.ok) return; film = days;
    const { counts } = result, limit = result.scenario.limit_ft, reach = result.scenario.radius_mi ?? 5, hit = hardestFirst(result, (n) => dropOf(n, days)), chosen = result.neighbors.find((n) => n.id === selected);
    el.classList.toggle("none", !counts.total); chart(result, days, selected);
    const w = hit[0], ended = !days, share = counts.same_aquifer === counts.reached ? `${whole(counts.reached)} of ${plural(counts.total, "well")} within ${reach} miles ${counts.reached === 1 ? "shares" : "share"} this aquifer.` : `The drop is estimated for ${whole(counts.reached)} of ${plural(counts.total, "well")} within ${reach} miles.`, past = hit.filter((n) => dropOf(n, days) > limit).length;
    put(title, !counts.total ? `No wells are on record within ${reach} miles.` : !w ? (counts.total === 1 ? `The one well within ${reach} miles does not share this aquifer.` : `None of the ${plural(counts.total, "well")} within ${reach} miles ${counts.same_aquifer ? "can be estimated by this method" : "shares this aquifer"}.`) : `${share} ${past ? `<em>${past === 1 ? "One drops" : whole(past) + " drop"} more than ${limit} ft.</em>` : hit.every((n) => dropOf(n, days) < 0.01) ? "No drop there reaches 0.01 ft." : `The most affected ${ended ? "loses" : "is down"} ${feet(dropOf(w, days))}${w.room_ft ? ` of its ${whole(w.room_ft)}` : ""} ft${w.room_ft ? " of water" : ""}.`}`);
    all.textContent = counts.total === 1 ? "See the well" : `All ${plural(counts.total, "well")}`; all.hidden = !counts.total;
    put(told, chosen ? about(chosen, days, ended) : !counts.total ? "Wells drilled before records began, and unrecorded wells, do not show here." : !w ? `${sentenceWhy(result)} The table says why for each.` : "");
    told.hidden = !told.innerHTML;
    put(cap, caption(4, `Each well hangs at its true depth over the rock at your well. Blue is its water; gold${hit.some((n) => dropOf(n, days) > limit) ? `, or red past ${limit} ft,` : ""} is the part this pumping takes.${pumps ? " A short crossbar marks a well's estimated pump depth." : ""}${result.neighbors.some((n) => n.drop && n.room_ft === null) ? " Wells with no water level on record show no water." : ""}${thin ? ` ${whole(thin)} wells that drop no more than ${limit} ft, or draw from other rock, are thin lines; the table of all ${whole(counts.total)} wells has each one.` : ""} Hover a well for what it is.${leadOf(result) ? " The drops at the wells are by the statewide map: the county runs give the drop at the rings and at the reading distance." : ""}`));
    paintDrought(result);
  }

  // ---- at drought water levels ------------------------------------------------------------------------------------
  /** Water left above the pump once the high case is taken: the wells with the least to spare are listed first. */
  const spare = (w) => w.water_above_pump_ft - (w.high_case_drop_ft ?? 0);
  /** Reached first, then the rest compared, then the wells listed apart (already short, or short from nearby pumping alone). */
  const rank = (w) => (w.affected === true ? 0 : listedApart(w) ? 2 : 1);
  function paintDrought(result) {
    const d = result.mgs_method?.drought; dry.hidden = !d; if (!d) { put(dry, ""); return; }
    const compared = d.wells.filter((w) => w.water_above_pump_ft !== null), rows = [...compared].sort((a, b) => rank(a) - rank(b) || spare(a) - spare(b)).slice(0, SHOW_DRY);
    const row = (w) => `<tr class="${w.affected === true ? "over" : ""}"><th scope="row"><button class="plain" type="button" data-pick="${safe(w.id)}">${safe(w.label)}</button></th><td>${tenth(w.drought_level_ft)}</td><td>${whole(w.pump_depth_ft)}</td><td>${tenth(w.water_above_pump_ft)}</td><td>${w.high_case_drop_ft === null ? "not available" : feet(w.high_case_drop_ft)}</td><td>${reachCell(w)}</td></tr>`;
    const held = dry.contains(document.activeElement) ? document.activeElement.dataset.pick : null;          // the well whose button has the keyboard
    put(dry, `<h3>Neighbor wells at drought water levels</h3><p>${safe(d.note)}</p>${rows.length ? `<table class="pair dry"><thead><tr><th scope="col">Well</th><th scope="col">Drought level, ft down</th><th scope="col">Pump, ft, estimated</th><th scope="col">Water above pump, ft</th><th scope="col">High case, ft</th><th scope="col">Reaches pump</th></tr></thead><tbody>${rows.map(row).join("")}</tbody></table>` : ""}
      <p class="soft">${reachKey(rows) ? `${reachKey(rows)} ` : ""}${compared.length > rows.length ? `These are ${whole(rows.length)} of them: wells the high case reaches, then the least water to spare, then wells listed apart; all ${whole(compared.length)} are in the table of all wells. ` : ""}Pump depths are estimated, never recorded: no public record gives the pump depth of a private well. The high case is the largest drop of the county method's low-storage runs, with nearby pumping wells added.</p>`);
    if (held) [...dry.querySelectorAll("[data-pick]")].find((b) => b.dataset.pick === held)?.focus({ preventScroll: true });
  }
  dry.addEventListener("click", (e) => { const b = e.target.closest("[data-pick]"); if (b) store.set({ selected: b.dataset.pick }); });
  /** Which aquifers the wells here draw from, in plain names. */
  const sentenceWhy = (r) => { const units = [...new Set(r.neighbors.map((n) => n.unit).filter(Boolean))].slice(0, 3).map((u) => ROCKS[u]?.say); return units.length ? `${r.counts.total === 1 ? "It draws" : "They draw"} from ${units.join(", ").replace(/, ([^,]*)$/, " and $1")}.` : ""; };
  function about(n, days, ended) {
    const head = `${wellKey(n.kind, wellFill(n, store.get().result.scenario.limit_ft, dropOf(n, days)), 13)} <b>${wellKind(n.kind).name}${n.name ? " " + safe(n.name) : ""}, ${miles(n.dist_mi)} mi ${directionWord(n.bearing)}.</b>`, d = dropOf(n, days), rough = n.rough_location ? ` Drawn at a rough location (${n.rough_location}).` : "";
    const has = n.water_ft === null ? `${n.depth_ft === null ? "Its depth is" : `${whole(n.depth_ft)} ft deep. Its water level is`} not on record.` : n.room_ft === null ? "The record puts its water below its bottom, so the water in it is not available." : `Water stood ${whole(n.water_ft)} ft down in a ${whole(n.depth_ft)} ft well${n.year ? ` in ${n.year}` : ""}.`;
    return `${head} ${has} ${n.drop ? `It ${ended ? "drops" : "is down"} ${feet(d)} ft${ended ? noted(n) : ""}${n.room_ft ? `, leaving ${whole(Math.max(0, n.room_ft - d))} ft` : ""}.${n.likely_less ? " The real drop is likely less, because this well is shallower." : ""}` : safe(n.why_not)}${rough}${droughtWords(droughtOf(n.id))}`;
  }
  /** The picked well at drought water levels, in a sentence, or why that is not available. */
  function droughtWords(w) {
    if (!w) return "";
    if (w.water_above_pump_ft === null) return ` ${safe(w.note)}`;
    const where = w.water_above_pump_ft > 0 ? `, ${tenth(w.water_above_pump_ft)} ft above the estimated pump at ${whole(w.pump_depth_ft)} ft` : `, with the estimated pump at ${whole(w.pump_depth_ft)} ft`;
    return ` At drought water levels the water stands ${tenth(w.drought_level_ft)} ft down${where}. ${safe(reachSentence(w, feet)).replace("which reaches the pump", "which <b>reaches the pump</b>")}`;
  }

  // ---- every well, in a table -------------------------------------------------------------------------------------
  const COLUMNS = [["kind", "Well"], ["dist", "Miles"], ["drop", "Drop, ft"], ["share", "Share lost"], ["chance", "Chance of passing your number"], ["depth", "Depth, ft"], ["water", "Water at, ft"], ["room", "Water in it, ft"], ["unit", "Draws from"],
    ["dlevel", "Drought water level, ft"], ["pump", "Pump depth, ft, estimated"], ["above", "Water above the pump at drought, ft"], ["high", "High-case drop, ft"], ["reach", "High case reaches the pump"]];
  const dryOf = (n, k) => droughtOf(n.id)?.[k] ?? null;
  const valueOf = { kind: (n) => wellKind(n.kind).name, dist: (n) => n.dist_mi, unit: (n) => n.unit ?? "~", depth: (n) => n.depth_ft, water: (n) => n.water_ft, room: (n) => n.room_ft, drop: (n) => n.drop?.p50 ?? null, share: (n) => n.share_pct, chance: (n) => n.chance_over_limit,
    dlevel: (n) => dryOf(n, "drought_level_ft"), pump: (n) => dryOf(n, "pump_depth_ft"), above: (n) => dryOf(n, "water_above_pump_ft"), high: (n) => dryOf(n, "high_case_drop_ft"), reach: (n) => { const a = dryOf(n, "affected"); return a === null ? null : a ? 1 : 0; } };
  function ordered() {
    const { result } = store.get(), get = valueOf[sort.key], list = result.neighbors.filter((n) => !onlyReached || n.drop);
    return list.sort((a, b) => { const x = get(a), y = get(b); if (x === null && y === null) return a.dist_mi - b.dist_mi; if (x === null) return 1; if (y === null) return -1; return (typeof x === "string" ? x.localeCompare(y) : x - y) * (sort.down ? -1 : 1) || a.dist_mi - b.dist_mi; });
  }
  const none = '<span class="na">not available</span>';
  /** Whose numbers the table's drops are: the county runs give none at a well, and its high case is by the county method (engine/drought.js). */
  const dropsBy = (r) => { const typed = r.values.evidence.typed.length > 0; return `The drops, their ranges and the chances are by ${!typed ? "the statewide map" : allTyped(r) ? "the rock values you typed" : "the rock values you typed and the statewide map's for the rest"}; the high case is by the county method.`; };
  function paintTable(focus) {
    const { result } = store.get(), limit = result.scenario.limit_ft, list = ordered(), keep = box.querySelector(".scroll")?.scrollLeft ?? 0;
    box.innerHTML = `<div class="panel-head"><h2 id="every-title">${plural(result.counts.total, "well")} within 5 miles</h2><div><button class="line" data-act="csv">Download as CSV</button><button class="line" data-act="close">Close</button></div></div>
      <p>Drops are after ${plural(result.scenario.days, "day")} of pumping ${whole(result.scenario.rate_gpd)} gallons a day. ${dropsBy(result)} <button class="plain" data-act="reached" aria-pressed="${onlyReached}">${onlyReached ? "Show every well" : `Show only the ${whole(result.counts.reached)} estimated`}</button></p>
      <div class="scroll" tabindex="0"><table><thead><tr>${COLUMNS.map(([k, t]) => `<th scope="col" aria-sort="${sort.key === k ? (sort.down ? "descending" : "ascending") : "none"}"><button data-sort="${k}">${t}${sort.key === k ? `<svg width="9" height="9" viewBox="0 0 9 9" aria-hidden="true"><path d="${sort.down ? "M0 2h9L4.5 8z" : "M0 7h9L4.5 1z"}"/></svg>` : ""}</button></th>`).join("")}</tr></thead><tbody>
      ${list.map((n) => `<tr class="${n.drop && n.drop.p50 > limit ? "over" : ""}"><td><button class="plain" data-id="${n.id}">${wellKey(n.kind, wellFill(n, limit), 13)} ${safe(n.name ?? wellKind(n.kind).name)}</button></td><td>${miles(n.dist_mi)} ${n.bearing}</td>${n.drop ? `<td><b>${feetShort(n.drop.p50)}</b> <span>${noRange(result, n.drop) ? "" : `${feetShort(n.drop.p10)} to ${feetShort(n.drop.p90)}`}${n.likely_less ? "<br>likely less" : ""}</span></td><td>${n.share_pct === null ? none : n.share_pct < 0.1 ? "under 0.1%" : n.share_pct + "%"}</td><td>${Math.round(n.chance_over_limit * 100)}%</td>` : `<td colspan="3" class="why">${n.why_not}</td>`}<td>${n.depth_ft === null ? none : whole(n.depth_ft)}</td><td>${n.water_ft === null ? none : whole(n.water_ft)}</td><td>${n.room_ft === null ? none : whole(n.room_ft)}</td><td class="from">${n.unit ? ROCKS[n.unit].short : none}</td>${dryCells(n)}</tr>`).join("")}</tbody></table></div>`;
    box.querySelector(".scroll").scrollLeft = keep; if (focus) box.querySelector(`[data-sort=${focus}], [data-act=${focus}]`).focus();
  }
  /** The drought columns of one well: "not available" for each number the engine does not have. */
  function dryCells(n) {
    const w = droughtOf(n.id), cell = (v, show) => `<td>${v === null || v === undefined ? none : show(v)}</td>`;
    return w ? `${cell(w.drought_level_ft, tenth)}${cell(w.pump_depth_ft, whole)}${cell(w.water_above_pump_ft, tenth)}${cell(w.high_case_drop_ft, feet)}${cell(w.affected, () => (w.status === "reaches_pump" || (!w.status && w.affected) ? "<b>Yes</b>" : reachCell(w)))}` : `<td colspan="5" class="why">Not compared: no drop is estimated for this well.</td>`;
  }
  /** Saves the table as a CSV file on the user's own machine. It ends with the draft sentence, and has no record number of a private well, as every download (lib/symbols.js). */
  function download() {
    const { result } = store.get(), q = (v) => (v === null || v === undefined ? "not available" : /[",\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : v), head = ["record", "kind", "name", "latitude", "longitude", "miles", "direction", "unit", "depth_ft", "water_level_ft", "water_in_well_ft", "drop_low_ft", "drop_best_ft", "drop_high_ft", "share_lost_pct", "chance_past_limit", "why_not_estimated", "likely_less", "year", "source", "rough_location", "drought_level_ft", "pump_depth_ft_estimated", "water_above_pump_at_drought_ft", "high_case_drop_ft", "high_case_reaches_pump", "drought_status", "existing_pumping_drop_ft"];
    const yes = (a) => (a === true ? "yes" : a === false ? "no" : null);
    const rows = ordered().map((n) => [recordShown(n) ?? "not published", wellKind(n.kind).name, n.name ?? "", placeShown(n, n.lat), placeShown(n, n.lon), n.dist_mi, n.bearing, n.unit, n.depth_ft, n.water_ft, n.room_ft, n.drop?.p10, n.drop?.p50, n.drop?.p90, n.share_pct, n.chance_over_limit, n.why_not ?? "", n.likely_less ? "yes" : "", n.year, n.source, n.rough_location ?? "",
      dryOf(n, "drought_level_ft"), dryOf(n, "pump_depth_ft"), dryOf(n, "water_above_pump_ft"), dryOf(n, "high_case_drop_ft"), yes(dryOf(n, "affected")), dryOf(n, "status"), dryOf(n, "existing_pumping_drop_ft")]);
    const top = `# Screening estimate. ${result.scenario.rate_gpd} gallons a day for ${result.scenario.days} days from ${result.scenario.depth_ft} ft at ${result.scenario.lat}, ${result.scenario.lon}. Limit tested: ${result.scenario.limit_ft} ft. ${dropsBy(result)}\n`, a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([top + [head, ...rows, [DRAWDOWN_DRAFT]].map((r) => r.map(q).join(",")).join("\n")], { type: "text/csv" })); a.download = `neighbor-wells-${result.scenario.lat}-${result.scenario.lon}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  return { paint, openAll: () => all.click() };
}
