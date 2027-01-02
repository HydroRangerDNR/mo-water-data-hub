// Where answers are worked out while the reader turns a dial: in a worker (js/answer-worker.js), so the engine never holds
// up the page. Every answer is the engine's own and complete, from the same code and the same files. Until the worker has
// a place ready, and in a browser where it cannot run, the page works the answer out itself.
import { assess, fromCopy, dropsOnDay } from "../engine/assess.js";

let worker = null, broken = false, asked = "", ready = "", count = 0;
const MOST_MS = 4000;                         // the slowest answer takes about a tenth of a second on an ordinary computer
const waiting = new Map();                    // question number -> what to do with its answer

const nameOf = ({ point, radius_mi }) => `${point.lat},${point.lon},${radius_mi}`;

/** Has the worker make a place ready, once. site = the place as the page has it; scenario = what is being asked there now. */
export function prepare(site, scenario) {
  if (broken || asked === nameOf(site)) return;
  asked = nameOf(site); ready = "";
  try { worker ??= start(); worker.postMessage({ open: { ...site.point, radius_mi: site.radius_mi }, name: asked, scenario }); }
  catch (error) { giveUp(error); }
}
function start() {
  const made = new Worker(new URL("./answer-worker.js", import.meta.url), { type: "module" });
  made.onmessage = ({ data }) => { if (data.ready) ready = data.ready; else { waiting.get(data.id)?.(data); waiting.delete(data.id); } };
  made.onerror = giveUp;
  return made;
}
/** No worker here: the page answers from now on, the questions already sent among them. */
function giveUp(error) {
  console.warn("The engine runs on the page:", error.message ?? "the worker did not start");
  broken = true; worker?.terminate(); for (const answer of waiting.values()) answer({ result: null }); waiting.clear();
}

/** Sends the worker one question and waits for what it says to it. Without a result or a film, the page works it out. */
async function send(question) {
  const late = setTimeout(() => giveUp(new Error("no answer came back")), MOST_MS);          // a browser can end a worker without a word
  const answer = await new Promise((done) => { waiting.set(++count, done); worker.postMessage({ id: count, ...question }); });
  clearTimeout(late); return answer;
}
const canAnswer = (site) => !broken && ready === nameOf(site);

/** The engine's answer for a scenario at a place, as assess() gives it. view = what the open view reads from it (js/answer-worker.js). */
export async function answerFor(scenario, site, view) {
  prepare(site, scenario);
  if (canAnswer(site)) { const { result, film } = await send({ scenario, view }); if (result) return fromCopy(result, site, film); }
  return assess(scenario, site);
}
/** dropsOnDay() for an answer, away from the page as well: the time player asks for many days of it once the hand rests. */
export async function filmFor(result, site, day) {
  if (canAnswer(site)) { const { film } = await send({ scenario: result.scenario, view: { day } }); if (film) return film.drops; }
  return dropsOnDay(result, site, day);
}
