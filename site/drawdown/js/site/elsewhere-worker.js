// Runs the comparison of other spots away from the page, so the page never freezes. It reads the same files and the same engine as the page.
import "../../../js/worker-guard.js";         // first: from here on the Worker can ask only this site
import { tryAll } from "../../engine/elsewhere.js";

const APP = new URL("../../", import.meta.url);
const read = {};                              // size of each file opened, in characters (about one byte each)

/** Opens one file of the app. A failed read is tried once more after a short wait. */
async function get(path, again = true) {
  try {
    const reply = await fetch(new URL(path, APP)); if (!reply.ok) throw new Error(`${path} did not load`);
    const text = await reply.text(); read[path] = text.length; return JSON.parse(text);
  } catch (error) {
    if (!again) throw error;
    await new Promise((done) => setTimeout(done, 700)); return get(path, false);
  }
}

/** One question in, many small answers out. The page ends this worker when the reader presses Stop. */
onmessage = async ({ data }) => {
  try { await tryAll(data, { get, tell: (part) => postMessage(part) }); postMessage({ done: true, read }); }
  catch (error) { postMessage({ failed: String(error.message ?? error) }); }
};
postMessage({ ready: true });
