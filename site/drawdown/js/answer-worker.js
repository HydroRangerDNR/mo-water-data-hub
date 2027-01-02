// The engine, away from the page: works out answers for js/answers.js while a dial is dragged, so the page stays free to
// follow the hand. It opens the place's files itself (the browser has them already) and runs the same engine as the page.
import "../../js/worker-guard.js";                            // first: from here on the Worker can ask only this site
import { loadSite } from "../engine/site.js";
import { assess, toCopy, dropsOnDay } from "../engine/assess.js";
import { leadOf, leadFilms } from "./site/lead.js";
import { getFile } from "./lib/files.js";

let site = null, opening = 0, last = { of: "", result: null };

/** The engine's answer. The last one is kept, for the days of its film. */
function answer(scenario) {
  const of = JSON.stringify(scenario);
  if (last.of !== of) last = { of, result: assess(scenario, site) };
  return last.result;
}

/**
 * The answer as the page can have it. The engine works some parts out only when they are read, and those the page reads at
 * every answer are read here, or the page would run the engine again for them: the drop after the pump stops where the
 * statewide map leads, the time player's curve where it cannot follow the county run, and what the open view asks for (parts).
 */
function copyOf(result, parts) {
  const copy = toCopy(result), lead = leadOf(result), send = new Set(parts); if (!result.ok) return copy;
  if (!lead) send.add("peak");
  if (!lead || !leadFilms(result, site, lead)) send.add("time");
  for (const part of send) copy[part] = result[part];
  return copy;
}

/**
 * { open: place, name, scenario } makes a place ready and says so. { id, scenario, view } asks for an answer there.
 * view = { parts, day }: parts = what the open view reads from every answer beside the usual, by name (reading() in
 * js/store.js), or none when only the film is wanted; day = the day of the film to give the drops of, or null.
 */
onmessage = async ({ data }) => {
  if (data.open) {
    const mine = ++opening;
    try {
      const next = await loadSite(data.open, { radius_mi: data.open.radius_mi, get: getFile });
      if (mine !== opening) return;                            // another place was asked for meanwhile
      site = next; last = { of: "", result: null }; answer(data.scenario);                // the first answer of a place takes longest, so it is not left to the first step of a dial
      postMessage({ ready: data.name });
    } catch (error) { console.warn("Answers for this place are worked out on the page:", error.message); }
    return;
  }
  try {
    const { parts, day } = data.view, result = answer(data.scenario);
    postMessage({ id: data.id, result: parts ? copyOf(result, parts) : null, film: result.ok && day !== null ? { day, drops: dropsOnDay(result, site, day) } : null });
  } catch { postMessage({ id: data.id, result: null, film: null }); }        // the page works it out itself, and says what is wrong
};
