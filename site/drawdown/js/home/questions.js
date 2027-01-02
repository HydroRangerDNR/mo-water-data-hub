// The questions a visitor can ask, and how each one is answered for the whole state and for one place.
// Every question gives: ask (short sentence), classes (what the colors mean), cells (class of each cell),
// answer(share) for the state, readAt(cell) for a place, and table() by county. by = whose numbers they are, where the site it opens can lead with others.
import { ROCKS } from "../lib/rocks.js";
import { feet, whole } from "../lib/format.js";

/** A whole percent as text. `real` is the unrounded share, so a sliver reads "under 1", never 0. */
export const percent = (whole100, real) => (whole100 === 0 && real > 0 ? "under 1" : String(whole100));
/** Rock names as they read inside a sentence. */
export const SAY = {
  SOIL: "soil and loose material", ALV: "river sand and gravel", SEL: "Southeast Lowlands sand and gravel", DRF: "glacial drift", BVD: "buried-valley sand and gravel", WLX: "Wilcox sand", PCC: "Porters Creek clay", MCN: "McNairy sand",
  PEN: "Pennsylvanian shale and limestone", MIS: "Mississippian limestone", OCU: "shale and tight limestone", OZU: "upper Ozark rock", OZM: "middle Ozark dolomite", OZL: "lower Ozark dolomite and sandstone",
  SCU: "St. Francois shale", STF: "the St. Francois aquifer", PCB: "Precambrian basement rock"
};
/** Names on the map and in the key, where the short name alone says too little. */
export const LONGER = { OZU: "Upper Ozark rock", OZM: "Middle Ozark dolomite", OZL: "Lower Ozark dolomite", PEN: "Pennsylvanian shale", SCU: "St. Francois shale", BVD: "Buried-valley sand" };
export const capital = (s) => s[0].toUpperCase() + s.slice(1);

/** Layer tops are known to tens of feet at best, so they are shown that way. */
const ten = (v) => whole(Math.round(v / 10) * 10);
const DROPS = [0, 1, 5, 10, 25, 50, Infinity];
/** Gold is the water a pump takes: the deeper the drop, the darker the gold. */
const DROP_STYLES = [
  { label: "Under 1 ft", fill: "#FFFBEA", line: "#8A6A10", symbol: "" }, { label: "1 to 5 ft", fill: "#FFEDB0", line: "#8A6A10", symbol: "few" }, { label: "5 to 10 ft", fill: "#FFD766", line: "#7A5600", symbol: "wide", alpha: 0.3 },
  { label: "10 to 25 ft", fill: "#F5AE1C", line: "#6B4300", symbol: "hatch", alpha: 0.26 }, { label: "25 to 50 ft", fill: "#C97F10", line: "#4A2C00", symbol: "cross", alpha: 0.22 }, { label: "Over 50 ft", fill: "#8A5209", line: "#FFE7B0", symbol: "cross", ink: "#FFFFFF", alpha: 0.3 },
  { label: "One well cannot", fill: "#D3D8D0", line: "#4A5A52", symbol: "few" }
];
const WELL_STYLES = [
  { label: "No, one well cannot", tag: "One well cannot", fill: "#D3D8D0", line: "#4A5A52", symbol: "few" }, { label: "One well may", tag: "One well may", fill: "#CFE0F5", line: "#0B3FB8", symbol: "wide" }, { label: "Yes, one well can", tag: "One well can", fill: "#7FB2EE", line: "#0B3FB8", symbol: "" }
];
const PROOF_STYLES = [
  { label: "1 Strong", more: "Aquifer test in the county or within 10 miles", fill: "#4F4390", line: "#FFFFFF", symbol: "", ink: "#FFFFFF" }, { label: "2 Good", more: "Three or more well tests", fill: "#8E84C2", line: "#1F1B33", symbol: "" }, { label: "3 Fair", more: "One or two well tests, plus a model", fill: "#B9B2DA", line: "#1F1B33", symbol: "wide", alpha: 0.32 },
  { label: "4 Thin", more: "A model or drillers' logs only", fill: "#DCD8EC", line: "#1F1B33", symbol: "few" }, { label: "5 Weak", more: "Regional value, or one from similar ground", fill: "#F6F4F0", line: "#1F1B33", symbol: "cross", alpha: 0.2 }
];

const WORDS = ["Strong", "Good", "Fair", "Thin", "Weak"];
/** The aquifer the map picks, and whether one well can make the amount, both change with the amount, so the map cannot simply be scaled. */
const FIXED = "The map is worked out for a million gallons a day; to try another amount, open a place.";
/**
 * Whose numbers the drops and the ratings are. The map is made from the statewide map's rock values. Where the DNR county workbook
 * has a row for the county and the aquifer, the site screen leads with the workbook instead (js/site/lead.js), so the two can differ.
 */
const BY = "by the statewide map", LEADS = "Where the DNR county workbook has a row for the county and the aquifer, the answer at a place leads with the workbook's";
const middle = (list) => { if (!list.length) return null; const s = list.slice().sort((a, b) => a - b); return s[s.length >> 1]; };
/** Gathers the cells of each county once. */
export function byCounty(county, count) { const all = Array.from({ length: count }, () => []); for (let i = 0; i < county.length; i++) if (county[i] !== 255) all[county[i]].push(i); return all; }
/** Value that half of the state (by area) stays under. */
function half(lens, ground, keep) { const { county, grid } = ground, list = []; let all = 0; for (let i = 0; i < county.length; i++) if (county[i] !== 255 && keep(i)) { const v = lens.at(i); if (v !== null) { const w = grid.weight[(i / grid.cols) | 0]; list.push([v, w]); all += w; } } list.sort((a, b) => a[0] - b[0]); let run = 0; for (const [v, w] of list) if ((run += w) >= all / 2) return v; return null; }

/** Rock at one depth. The cells change with the depth, so home.js passes them in. */
export function rockQuestion(ground, layers) {
  const codes = [...ground.index.layers.codes, "SOIL"], classes = codes.map((code) => ({ ...ROCKS[code], code, label: LONGER[code] ?? ROCKS[code].short }));
  return {
    id: "rock", ask: "What rock is down there?", classes, note: "Pull either gold handle to cut deeper or shallower.",
    answer({ share, pct }, depth) {
      if (!depth) return "This is the land surface. Pull either gold handle down to cut into the state and see the rock you would hit.";
      const top = share.indexOf(Math.max(...share));
      return `At ${whole(depth)} feet, <b>${pct[top]} percent</b> of Missouri is in <b>${SAY[codes[top]]}</b>.`;
    },
    readAt(cell, column, depth) { const b = column.find((k) => k.top <= depth && k.bottom > depth) ?? column.at(-1); return { head: capital(SAY[codes[b.index]]), label: classes[b.index].label, text: b.bottom >= 2000 ? `From ${ten(b.top)} ft down` : `From ${ten(b.top)} to ${ten(b.bottom)} ft down` }; },
    table(groups, cells, depth) {
      return { note: `Rock ${whole(depth)} feet below ground. Share is the part of the county in that rock.`, columns: ["County", "Main rock", "Share, percent", "Second rock", "Share, percent"], numbers: [2, 4],
        rows: groups.map((list, i) => { const n = new Float64Array(codes.length); for (const k of list) n[cells[k]]++; const o = [...n].map((v, u) => [v / list.length, u]).sort((a, b) => b[0] - a[0]); return [ground.shapes.counties[i][0], classes[o[0][1]].label, Math.round(o[0][0] * 100), o[1][0] >= 0.005 ? classes[o[1][1]].label : "None", Math.round(o[1][0] * 100)]; }) };
    }
  };
}

/** The three pumping questions share one set of files. */
export function wellQuestions(ground, lens) {
  const { county, index } = ground, n = county.length, need = Math.round(index.well.rate_gpd / 1440), make = (fn) => { const out = new Uint8Array(n).fill(255); for (let i = 0; i < n; i++) if (county[i] !== 255) { const v = fn(i); out[i] = v === null ? 200 : v; } return out; };
  const unitAt = (i) => { const u = lens.unit.at(i); return u === null ? null : index.units[u]; }, salty = (i) => (lens.salty.at(i) === 1 ? " The water there is mapped as salty." : "");
  const can = (i) => lens.one_well.at(i) > 0;
  const best = (i) => lens.best_yield.at(i), rate = (v) => (v >= 2540 ? "2,540 or more" : v < 10 ? "under 10" : whole(v)), about = (v) => (v >= 2540 || v < 10 ? rate(v) : "about " + rate(v));
  /** Why one well can, may or cannot make the amount: what the formula allows, and the largest yield listed for a well in the same rock. Same rule as engine/capacity.js. */
  const reason = (i) => {
    const v = lens.one_well.at(i), b = best(i), m = lens.most_one_well.at(i), from = SAY[unitAt(i)], start = `This takes ${whole(need)} gallons a minute.`;
    if (v === 0) return `${start} The formula allows ${about(m)} in ${from}.`;
    if (v === 2) return m < need ? `${start} A well within 5 miles in ${from} lists that much, though the formula allows ${about(m)}.` : `${start} The formula allows ${about(m)} in ${from}, and the largest yield listed within 25 miles is ${rate(b)}.`;
    return b === null ? `${start} The formula allows ${about(m)} in ${from}, but no yield is listed within 25 miles.` : b < need ? `${start} The formula allows ${about(m)} in ${from}, but no well within 25 miles lists more than ${rate(b)}.` : `${start} The formula allows ${about(m)} in ${from}, but the water in the hole could drop close to its limit.`;
  };
  /** Places where a listed well makes the amount but the formula says the rock cannot: the drop rests on values that do not fit that well. */
  const unsure = (i) => (lens.one_well.at(i) === 2 && lens.most_one_well.at(i) < need ? ` Less certain: the formula allows ${about(lens.most_one_well.at(i))} gallons a minute here, yet a well within 5 miles lists enough.` : "");
  const nothing = { head: "Not available", text: "No aquifer here has a yield on record within 25 miles." };
  const drop = {
    id: "drop", by: BY, ask: "How far would a million gallons a day pull water down?", classes: DROP_STYLES, cells: make((i) => { const v = lens.drop1mi.at(i); return v === null ? null : !can(i) ? 6 : DROPS.findIndex((_, k) => v < DROPS[k + 1]); }),
    answer: ({ pct }) => `Typically <b>${feet(half(lens.drop1mi, ground, can))} feet</b> one mile away after 180 days, in the ${pct.slice(0, 6).reduce((a, b) => a + b)} percent of Missouri where one well can or may pump that much.`,
    note: `Drops are ${BY}. ${LEADS} value, which can be higher or lower. Each place uses the shallowest fresh aquifer where one well can or may make the amount, or a salty one if no fresh one can. Round edges show how far a well on record counts, 5 or 25 miles, not a change in the rock. ${FIXED}`,
    readAt: (i) => { const v = lens.drop1mi.at(i); return v === null ? nothing : !can(i) ? { head: "One well cannot make this amount", text: reason(i) } : { head: `${feet(v)} ft lower, one mile away`, text: `By the statewide map. Likely range ${feet(lens.drop1mi_low.at(i))} to ${feet(lens.drop1mi_high.at(i))} ft. Pumped from ${SAY[unitAt(i)]}, ${whole(lens.well_depth.at(i))} ft deep.${unsure(i)}${salty(i)}` }; },
    table: (groups) => ({ note: `Drop one mile from the pumping, ${BY}, after 180 days at 1,000,000 gallons a day. Middle value of the places in each county where one well can or may make that much. ${LEADS} value, which can be higher or lower.`, columns: ["County", "Drop, ft", "Low, ft", "High, ft", "One well can or may, percent of county", "Rock the well draws from"], numbers: [1, 2, 3, 4], rows: groups.map((all, i) => { const l = all.filter(can); return [ground.shapes.counties[i][0], ...["drop1mi", "drop1mi_low", "drop1mi_high"].map((k, n) => { const v = middle(l.map(lens[k].at).filter((x) => x !== null)); return v === null ? (n ? "Not available" : "One well cannot") : v < 0.01 ? "Under 0.01" : +feet(v).replace(",", ""); }), Math.round(100 * l.length / all.length), common((l.length ? l : all).map(unitAt))]; }) })
  };
  const common = (list) => { const n2 = {}; for (const u of list) if (u) n2[u] = (n2[u] ?? 0) + 1; const top = Object.entries(n2).sort((a, b) => b[1] - a[1])[0]; return top ? ROCKS[top[0]].short : "Not available"; };
  const one = {
    id: "well", ask: "Can one well make that much?", classes: WELL_STYLES, cells: make((i) => lens.one_well.at(i)),
    answer: ({ pct }) => `One well can make a million gallons a day in <b>${pct[2]} percent</b> of Missouri. One well may in ${pct[1]} percent, and cannot in ${pct[0]} percent.`,
    note: `A million gallons a day is ${whole(need)} gallons a minute, around the clock. Can: a well within 5 miles lists that much, or the formula allows it with room to spare and a well within 25 miles lists it. May: the formula allows it, with less certainty. Round patches show how far a well on record counts, not a change in the rock. ${FIXED}`,
    readAt: (i) => { const v = lens.one_well.at(i); return v === null ? nothing : { head: WELL_STYLES[v].label, text: reason(i) + salty(i) }; },
    table: (groups) => ({ note: `A million gallons a day is ${whole(need)} gallons a minute. Shares are parts of the county, in percent. The last column is the middle value for the county; 2,540 means 2,540 or more.`, columns: ["County", "One well can", "One well may", "One well cannot", "Largest yield listed within 25 miles, gal/min"], numbers: [1, 2, 3, 4], rows: groups.map((l, i) => { const s = [2, 1, 0].map((k) => Math.round(100 * l.filter((x) => lens.one_well.at(x) === k).length / l.length)); return [ground.shapes.counties[i][0], ...s, middle(l.map(best).filter((x) => x !== null))]; }) })
  };
  const proof = {
    id: "evidence", by: BY, ask: "How good is the evidence?", classes: PROOF_STYLES, cells: make((i) => { const v = lens.evidence.at(i); return v === null ? null : v - 1; }),
    answer: ({ pct }) => `The evidence is strong or good in <b>${pct[0] + pct[1]} percent</b> of Missouri, fair in ${pct[2]} percent, and thin or weak in ${pct[3] + pct[4]} percent.`,
    note: `Ratings are ${BY}, on the evidence scale of the DNR county workbook, 1 strongest to 5 weakest, for the aquifer a big well would use. ${LEADS} rating, which can be stronger or weaker.`,
    readAt: (i) => { const v = lens.evidence.at(i); return v === null ? nothing : { head: `Evidence: ${WORDS[v - 1].toLowerCase()}`, text: `By the statewide map. ${PROOF_STYLES[v - 1].more}. ${v} on the DNR county workbook's scale, where 1 is strongest.` }; },
    table: (groups) => ({ note: `Ratings are ${BY}, on the evidence scale of the DNR county workbook, 1 strongest to 5 weakest. Shares are parts of the county, in percent. ${LEADS} rating, which can be stronger or weaker.`, columns: ["County", "Middle of the county", "Strong or good", "Fair", "Thin or weak"], numbers: [2, 3, 4], rows: groups.map((l, i) => { const v = l.map(lens.evidence.at).filter((x) => x !== null), p = (t) => Math.round(100 * v.filter(t).length / Math.max(1, v.length)); return [ground.shapes.counties[i][0], v.length ? `${middle(v)} ${WORDS[middle(v) - 1]}` : "Not available", p((x) => x <= 2), p((x) => x === 3), p((x) => x >= 4)]; }) })
  };
  return [drop, one, proof];
}
