// "Is that a big drop for this place?" The drop beside what the nearest measured wells in the same aquifer do in a usual year.
// Records: data/normal/ (tools/make_normal.py). The matching and the comparing: engine/normal.js. The picture: deeper-normal-figure.js.
import { getFile } from "../store.js";
import { feet, whole, mileWords, miles, directionWord, plural, safe, longDate } from "../lib/format.js";
import { nearestWells, layDrop, timesWords, againstLowest, lowestYear, yearRows, isNorth, NEAR_MI } from "../../engine/normal.js";
import { readCurve, curveOf } from "./block.js";
import { twoAnswers, noRange } from "./findings.js";
import { leadOf } from "./lead.js";
import { drawFigure, reachOf, shortDay, yearWords } from "./deeper-normal-figure.js";
import { caption as numbered, notAvailable, colorsOf } from "./deeper-common.js";

export const title = "Is that a big drop for this place?";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const threeMonths = (from) => `${MONTHS[from - 1]} to ${MONTHS[(from + 1) % 12]}`;
const dayText = (iso) => longDate(iso).replace(/, \d{4}$/, ""), down = (v) => (v < 0 ? `${feet(-v)} ft above ground` : `${feet(v)} ft down`), yearOf = (iso) => iso.slice(0, 4);
const numberOf = (well) => +well.id.split("-")[1];                     // USGS numbers have 15 digits, so they fit in the address as plain numbers
const link = (well, index) => index.link.replace("{id}", well.id);
/** A measured well's name, with its county and state when it stands outside Missouri, where a USGS name alone can be a bare code. */
const nameOf = (well) => safe(well.state && well.state !== "Missouri" ? `${well.name} (${well.county ? `${well.county} County, ` : ""}${well.state})` : well.name);
const NO_DROP = { none: true, p10: 0, p50: 0, p90: 0, second: null };
/** How far and which way a measured well stands from this place, as it reads in a sentence: "6 miles northwest". */
const awayOf = (well) => `${mileWords(+well.dist_mi.toFixed(well.dist_mi < 1 ? 1 : 0) || 0.1)} ${directionWord(well.direction)}`;
const PAGE = `<div class="n-say" data-says aria-live="off"></div><div class="n-pick" role="group" aria-label="Measured well to compare with"></div>
  <figure class="n-figure" hidden><div class="n-draw"></div><div class="n-year"><button class="line" data-turn="-1">Earlier year</button><p></p><button class="line" data-turn="1">Later year</button></div>
  <figcaption></figcaption></figure><div class="n-facts"></div><div class="n-more"></div>`;

export function mount(el, { store }) {
  el.innerHTML = PAGE; const [say, pick, figure, draw, yearBar, caption, facts, more] = [".n-say", ".n-pick", ".n-figure", ".n-draw", ".n-year", "figcaption", ".n-facts", ".n-more"].map((q) => el.querySelector(q));
  let index = null, gone = false, shown = null, chart = null, turn = 0, tableOpen = false; const files = new Map();

  /** Reads one well's file once. */
  const open = (well) => { if (!files.has(well.id)) files.set(well.id, getFile(`data/normal/${well.id}.json`).catch((error) => { files.delete(well.id); throw error; })); return files.get(well.id); };
  const deep = (patch) => store.set({ deep: { ...store.get().deep, ...patch } });

  /**
   * The drop at the reader's distance on the last day, the same number the top of the screen shows: the DNR county
   * workbook's central value and its range where a county row leads (js/site/lead.js), else the statewide map's.
   */
  function dropNow(result, mile) {
    const lead = leadOf(result);
    if (lead && Math.abs(lead.at_mi - mile) < 1e-9) return { p10: lead.low, p50: lead.best, p90: lead.high, second: null };
    const c = curveOf(result), first = { p10: readCurve(c.mi, c.p10, mile), p50: readCurve(c.mi, c.p50, mile), p90: readCurve(c.mi, c.p90, mile) }, both = twoAnswers(result, mile, first);
    return { ...first, ...(both?.span ?? {}), p50: first.p50, second: both ? both.p50 : null };
  }

  /** Clears the picture and says one thing: why the answer is not available here, or what went wrong. */
  function only(text, missing = false) { say.innerHTML = missing ? notAvailable(text) : `<p class="n-answer">${text}</p>`; pick.replaceChildren(); figure.hidden = true; facts.replaceChildren(); more.replaceChildren(); shown = null; }

  async function paint() {
    const mine = ++turn, { result, site, status, checkMile, deep: set } = store.get(); if (!result || !site || status === "loading") return;
    if (!index) { try { index = await getFile("data/normal/index.json"); } catch (error) { console.error(error); if (!gone) only("The records of measured wells did not load. Reload the page to try again."); return; } if (gone || mine !== turn) return; }
    if (!result.well) return only("This well reaches no aquifer, so there is no drop to set beside a measured well.", true);
    const { group, group_name } = result.well, found = nearestWells(index.wells, site.point, group, isNorth(site));
    if (!found.wells.length) return only(`No measured well in this aquifer (${safe(group_name)}) has a long enough record in or near Missouri, so there is nothing to compare with.`, true);
    const well = found.wells.find((w) => numberOf(w) === set.normal_well) ?? found.wells[0]; let file; try { file = await open(well); } catch (error) { console.error(error); if (!gone && mine === turn) only("The record of this well did not load. Reload the page to try again."); return; }
    if (gone || mine !== turn) return;
    const rows = yearRows(file), drop = result.ok ? dropNow(result, checkMile) : null; shown = { well, rows, file, drop, measure: drop ?? NO_DROP, found, site, result, checkMile };
    writeAnswer(); writePick(); drawRecord(); writeFacts();
  }

  /** The plain answer, then where the drop would leave the water. */
  function writeAnswer() {
    const { well, rows, drop, found, site, result, checkMile } = shown, away = awayOf(well), days = plural(result.scenario.days, "day");
    const far = found.far ? `<p class="n-far"><b>Far away.</b> No measured well in this aquifer (${safe(result.well.group_name)}) is within ${NEAR_MI} miles. This is the nearest one, ${away}. Water here may behave differently.</p>` : "";
    const usual = `At the ${nameOf(well)} well, ${away}, water in ${found.far ? "the same kind of ground" : "the same aquifer"} moves about <b class="is-water">${feet(well.swing)}&nbsp;ft</b> in a usual year.`;
    if (!drop) { say.innerHTML = `${far}<p class="n-answer">${usual}</p>${notAvailable("No drop is given for this well and amount, so there is nothing to set beside that year.")}`; return; }
    const lay = layDrop(well, rows, drop.p50), size = drop.p50 < 0.01 ? "less than 0.01" : feet(drop.p50), where = againstLowest(lay.past_low_ft);
    const tail = drop.second === null ? `${size}&nbsp;ft</b> at ${mileWords(checkMile)}, ${timesWords(lay.times)}.` : `${size}&nbsp;ft</b> at ${mileWords(checkMile)} by well tests, ${timesWords(lay.times)}, or <b>${feet(drop.second)}&nbsp;ft</b> by the USGS model's rock values, ${timesWords(drop.second / well.swing)}.`;
    const rest = found.wells.filter((w) => w.id !== well.id).map((w) => `${feet(w.swing)} ft`), others = rest.length ? ` In a usual year the other ${rest.length === 1 ? "measured well" : "two measured wells"} nearby ${rest.length === 1 ? "moves" : "move"} ${rest.join(" and ")}.` : "";
    const low = where === "at" ? "about as low as the lowest on record" : `${feet(Math.abs(lay.past_low_ft))} ft ${where} the lowest on record`;
    say.innerHTML = `${far}<p class="n-answer">${usual} This pumping would add a drop of <b>${tail}</p>
      <p>Taken from that well's usual level, a drop this size would leave the water ${down(lay.level_ft)}, <b>${low}</b> (${dayText(well.lowest_day)}, ${yearOf(well.lowest_day)}). ${drop.p50 < 0.05 ? "" : `Water there moved more than ${size} ft in ${lay.years_more === lay.years_all ? `all ${whole(lay.years_all)}` : `${lay.years_more === 0 ? "none" : whole(lay.years_more)} of ${whole(lay.years_all)}`} full years.`}${others} The drop is after ${days} of pumping.</p>${otherGround(well, site, result)}`;
  }

  /** Says when the measured well sits in different ground than this place: another valley, or shale over one and not the other. */
  function otherGround(well, site, result) {
    if (result.well.group === "ALV" && well.valley && (site.valley?.name ?? "") !== well.valley) return `<p class="soft">That well stands in ${/^stream valley/i.test(well.valley) ? "another valley" : `the valley of the ${safe(well.valley)}`}. Sand beside another stream rises and falls with that stream.</p>`;
    if (result.well.group === "OZ") { const { row, col } = site.grid.cellOf(site.point.lat, site.point.lon), here = site.grid.at("confined_OZ", row, col) === 1; if (here !== well.under_shale) return `<p class="soft">Shale covers this aquifer ${here ? "here, but not at that well" : "at that well, but not here"}, so a usual year here may differ.</p>`; }
    return "";
  }

  /** One button for each measured well, nearest first. */
  function writePick() {
    const { found, well } = shown, had = pick.contains(document.activeElement); pick.hidden = found.wells.length < 2;
    pick.innerHTML = found.wells.map((w) => `<button data-well="${w.id}" aria-pressed="${w === well || w.id === well.id}"><b>${nameOf(w)}</b><span>${miles(w.dist_mi)} mi ${directionWord(w.direction)}, ${w.depth_ft ? `${whole(w.depth_ft)} ft deep` : "depth not on record"}</span><span>moves ${feet(w.swing)} ft in a usual year</span></button>`).join(""); if (had) pick.querySelector("[aria-pressed=true]")?.focus();
  }

  /** The picture, with the kept year lit: the full year that went lowest until the reader picks another. */
  function drawRecord() {
    const { well, rows, file } = shown; figure.hidden = false; if (!draw.clientWidth) return;
    const kept = store.get().deep.normal_year, year = rows.some((r) => r.water_year === kept) ? kept : lowestYear(rows); shown.year = year;
    const measure = shown.measure;
    const had = document.activeElement?.closest?.(".years") && el.contains(document.activeElement);
    chart = drawFigure(draw, { well, months: file.months, rows, drop: measure }, { year, colors: colorsOf(el), say: (r) => { const w = yearWords(r, measure, shortDay); return safe(`${w.head}. ${w.text}`); }, onYear });
    showYear(year); if (had) draw.querySelector('[data-year][tabindex="0"]')?.focus();
    const [one, two] = draw.clientWidth < 700 ? ["Top", "Below"] : ["Left", "Right"], bare = measure.none || noRange(shown.result, measure); caption.innerHTML = `${captionStart(well, measure)} ${one}: the blue bar is a usual year, standing where the water usually goes. ${measure.none ? "The lowest on record hangs" : "The drop and the lowest on record hang"} from the well's usual level, the middle of its last five years. The upright ${bare ? "mark shows" : "marks show"} how far a quiet and a restless year go, each one year in ten${bare ? "" : leadOf(shown.result) ? ", and the range of the drop by the DNR county workbook's values" : ", and the likely range of the drop"}.${reachOf(well, measure).cut ? " The arrow means that range goes on below the picture." : ""} ${two}: every month since ${yearOf(well.first)}, on the same scale. Dark line: monthly average. Shading: the month's highest and lowest day. Years run October to September. Click a year to keep it; the picture never moves.`;
  }
  /** The first sentence of the caption: what the figure is, and where. */
  function captionStart(well, measure) {
    return numbered(`Water in the ${nameOf(well)} well, ${awayOf(well)}: a usual year${measure.none ? "" : " beside the drop from this pumping"}, and every month of its record.`);
  }
  function showYear(year) {
    const r = shown.rows.find((q) => q.water_year === year), w = yearWords(r, shown.measure, shortDay); yearBar.querySelector("p").innerHTML = `<b>${w.head}.</b> ${w.text}`;
    const i = shown.rows.indexOf(r); yearBar.querySelector('[data-turn="-1"]').setAttribute("aria-disabled", i === 0); yearBar.querySelector('[data-turn="1"]').setAttribute("aria-disabled", i === shown.rows.length - 1);          // not disabled: that would drop the keyboard
  }
  /** look = under the pointer or the keyboard; keep = clicked or stepped to; leave = back to the kept year. */
  function onYear(year, how) {
    if (!shown) return; if (how === "keep") shown.year = year; const now = how === "leave" ? shown.year : year; chart.mark(now); showYear(now);
    if (how === "keep") { shown.quiet = true; deep({ normal_year: year }); }
  }

  /** What else the record says, each with its dates, and the way to the record itself. */
  function writeFacts() {
    const { well } = shown, t = well.trend, s = well.season, since = `${yearOf(well.first)} to ${yearOf(well.last)}`;
    const trend = !t ? ["Not tested", "Ten full years are needed."] : !t.clear || Math.abs(t.ft_a_year) < 0.005 ? ["No clear long trend", `${since}. The changes from year to year are too mixed to call it rising or falling.`] : [`${t.ft_a_year > 0 ? "Falling" : "Rising"} ${feet(Math.abs(t.ft_a_year))} ft a year`, `${since}, the middle slope of all pairs of years.`];
    const season = s.regular && s.ft >= 0.05 ? [`Lowest in ${threeMonths(s.low_from)}`, `Highest in ${threeMonths(s.high_from)}, about ${feet(s.ft)} ft higher. Held in ${s.held} of ${s.of} years.`] : ["No regular season", `The usual low months were lower in only ${s.held} of ${s.of} years.`];
    const list = [["A usual year", `Moves ${feet(well.swing)} ft`, `Quiet year ${feet(well.swing_quiet)} ft, restless year ${feet(well.swing_wild)} ft. ${well.full_years} full years.`], ["Lowest on record", down(well.lowest), `${longDate(well.lowest_day)}. Highest: ${down(well.highest)}, ${longDate(well.highest_day)}.${well.days_past_sensor ? ` On ${plural(well.days_past_sensor, "day")} the water was below the sensor, near ${feet(well.past_sensor_ft)} ft, so the true lowest is deeper.` : ""}`], ["Long trend", ...trend], ["Season", ...season]];
    facts.innerHTML = `<dl>${list.map(([a, b, c]) => `<div><dt>${a}</dt><dd><b>${b}</b><span>${c}</span></dd></div>`).join("")}</dl>`;
    more.innerHTML = `<p>${safe(well.name)}, ${safe(well.county)} County${well.state === "Missouri" ? "" : `, ${safe(well.state)}`}, well ${well.id}. Record ${longDate(well.first)} to ${longDate(well.last)}, ${well.kind === "daily average" ? "daily averages" : well.kind === "deepest of the day" ? "the deepest level of each day" : "one reading a day"}. Recent readings may still be corrected. <a href="${link(well, index)}" target="_blank" rel="noopener">Open this record at USGS</a></p>
      <button class="plain" data-table aria-expanded="${tableOpen}">${tableOpen ? "Close the table" : "Every year in a table"}</button><div class="n-table" ${tableOpen ? "" : "hidden"}></div>`; if (tableOpen) writeTable();
  }
  function writeTable() {
    const { rows } = shown; more.querySelector(".n-table").innerHTML = `<table><caption class="hide">Each year's highest and lowest water level, in feet below ground</caption><thead><tr><th scope="col">Year ending September</th><th scope="col">Highest, ft down</th><th scope="col">Lowest, ft down</th><th scope="col">Moved, ft</th><th scope="col">Days read</th></tr></thead><tbody>${[...rows].reverse().map((r) => `<tr><th scope="row">${r.water_year}</th><td>${r.high_ft.toFixed(1)} <i>${dayText(r.high_day)}</i></td><td>${r.low_ft.toFixed(1)} <i>${dayText(r.low_day)}</i></td><td>${r.full ? (r.low_ft - r.high_ft).toFixed(1) : "Not a full year"}</td><td>${r.days}</td></tr>`).join("")}</tbody></table>`;
  }

  pick.addEventListener("click", (e) => { const b = e.target.closest("[data-well]"); if (b) { deep({ normal_well: numberOf({ id: b.dataset.well }), normal_year: null }); } });
  yearBar.addEventListener("click", (e) => { const b = e.target.closest("[data-turn]"); if (!b || !shown) return; const i = shown.rows.findIndex((r) => r.water_year === shown.year) + +b.dataset.turn; if (shown.rows[i]) onYear(shown.rows[i].water_year, "keep"); });
  more.addEventListener("click", (e) => { if (!e.target.closest("[data-table]")) return; tableOpen = !tableOpen; writeFacts(); more.querySelector("[data-table]").focus(); });
  const stop = store.subscribe((_, keys) => { if (keys.length === 1 && keys[0] === "deep" && shown?.quiet) { shown.quiet = false; return; } if (keys.some((k) => ["result", "status", "checkMile", "site", "deep"].includes(k))) paint(); });
  let width = 0; const watch = new ResizeObserver(() => { if (shown && draw.clientWidth !== width) { width = draw.clientWidth; drawRecord(); } }); watch.observe(draw); paint();
  return { unmount() { gone = true; stop(); watch.disconnect(); } };
}
