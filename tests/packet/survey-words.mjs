// The survey's drawdown part (site/js/survey-drawdown.js) run in Node.js, so
// its sentences can be read at many places in seconds, with no browser. The
// engine, its data and the part's own code are the real ones; only the page
// is a stand-in that keeps text. Used by survey-drawdown.test.mjs.
// Owner: survey-packet.

import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const SITE = new URL("../../site/", import.meta.url).href;

/** A page element that only keeps its children and attributes. */
class Box {
  constructor(tag, attrs = {}) { Object.assign(this, { tag, attrs: { ...attrs }, kids: [], dataset: {}, style: {}, classList: { add() {}, toggle() {} }, clientWidth: 440 }); }
  append(...kids) { this.kids.push(...kids.flat().filter((k) => k !== null && k !== undefined)); }
  replaceChildren(...kids) { this.kids = []; this.append(...kids); }
  insertBefore(kid) { this.kids.unshift(kid); }
  get textContent() { return this.kids.map((k) => (k instanceof Box ? k.textContent : String(k))).join(""); }
  set textContent(text) { this.kids = [String(text)]; }
  set innerHTML(html) { this.kids = [String(html).replace(/<[^>]*>/g, "")]; }
  get firstChild() { return this.kids[0]; }
  setAttribute(name, value) { this.attrs[name] = value; }
  addEventListener() {}
  closest() { return null; }
  querySelectorAll() { return []; }
  querySelector() { return null; }
  getContext() { return { measureText: (text) => ({ width: 7 * text.length }) }; }
  /** Every box below this one, in reading order. */
  *all() { for (const kid of this.kids) if (kid instanceof Box) { yield kid; yield* kid.all(); } }
  /** The first box with this attribute value (class: any one of its words). */
  find(name, value) { for (const box of this.all()) if (String(box.attrs[name] ?? "").split(name === "class" ? " " : "\n").includes(value)) return box; return null; }
}
const el = (tag, attrs, ...kids) => { const box = new Box(tag, attrs); box.append(...kids); return box; };

globalThis.window = globalThis;
globalThis.Node = Box;
globalThis.nextTurn = async () => {};
globalThis.addEventListener = () => {};
globalThis.document = { baseURI: SITE, documentElement: new Box("html"), createElement: (tag) => new Box(tag), createElementNS: (_, tag) => new Box(tag), createTextNode: String, createDocumentFragment: () => new Box("fragment"), querySelector: () => null };
globalThis.HubAtlas = { el, svg: (tag, attrs) => new Box(tag, attrs), longDate: String, neatLine() {}, graticule: () => null,
  figure: ({ title, caption, body }) => el("figure", {}, el("p", {}, title), ...[body].flat(), el("figcaption", {}, caption)),
  ruledKey: (items, { title }) => el("div", {}, title, ...items.map((i) => el("p", {}, `${i.words}, ${i.detail}: ${i.count}`))) };
const files = new Map();
globalThis.fetch = async (url) => {
  const path = fileURLToPath(url);
  if (!files.has(path)) files.set(path, readFile(path, "utf8"));
  const text = await files.get(path);
  return { ok: true, status: 200, headers: new Headers(), json: async () => JSON.parse(text) };
};
const require = createRequire(import.meta.url);
require("../../site/js/graphics.js");
require("../../site/js/survey-drawdown.js");

/**
 * What the survey says at a place. Returns { run (HubSurveyDrawdown.run's numbers and sentences), answer, facts (page one's
 * row), five (section 5, a Box), b5 (Appendix B5, a Box), line(id) (one of section 5's four lines, without its label) }.
 */
export async function surveyWords(lat, lon, { gpd = 1000000, days = 180, depth_ft = null, river = true, bands = null } = {}) {
  const survey = { scenario: { lat, lon, gpd, drawdown: { enabled: true, depth_ft, days, days_basis: "entered" } }, address: "#/survey",
    result: { graphics: { ...(river ? { profile: { river_word: "river" } } : {}), ...(bands ? { wells_bands: { bands } } : {}) } } };
  const five = new Box("div"), b5 = new Box("div");
  await globalThis.HubSurveyDrawdown.print(five, survey, b5);
  const run = await globalThis.HubSurveyDrawdown.run(survey);
  return { run, answer: run.page_answer, facts: run.page_facts.join(" "), five, b5, line: (id) => five.find("data-line", id).kids[1].textContent };
}
