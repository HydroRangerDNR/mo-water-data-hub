// Opens the app's own files, for the page and for its workers.
const APP = new URL("../../", import.meta.url), indexes = new Map();

/**
 * Reads any file of the app. A failed read is tried once more after a short wait, for shaky connections.
 * The index files (".../index.json") are read by several parts at once (the spine's data date and the engine read the grid
 * index; two paints of a question can ask for its index before the first read is back), so each is read once per visit
 * and shared. Callers only read what they get. Other files are read each time they are asked for.
 */
export function getFile(path, again = true) {
  if (!/(^|\/)index\.json$/.test(path)) return readFile(path, again);
  if (!indexes.has(path)) indexes.set(path, readFile(path, again).catch((error) => { indexes.delete(path); throw error; }));
  return indexes.get(path);
}
async function readFile(path, again) {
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
