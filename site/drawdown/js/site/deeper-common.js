// Small parts the four longer questions share: the numbered figure caption, the "not available" sentence, the colors of the
// drawings and river names inside a sentence. The figure numbers ("Figure 8.8.") are filled in by deeper.js, which counts the
// figures of the whole site screen in reading order, so each question only marks where its number goes.

/** A figure caption in the atlas look: the number in bold (deeper.js writes it), then the words. */
export const caption = (words) => `<b class="fig-no" data-fig></b> ${words}`;

/** The plain sentence for a place the records do not reach. `why` says which record is missing. */
export const notAvailable = (why) => `<p class="deep-none"><b>Not available here.</b> ${why}</p>`;

/**
 * The colors of the drawings, read from the page's own color tokens, so a figure drawn in script follows the stylesheet.
 * The second value of each is only used when a token is missing.
 */
export function colorsOf(el) {
  const style = getComputedStyle(el), token = (name, other) => style.getPropertyValue(name).trim() || other;
  return {
    ink: token("--ink", "#1D1A15"), ink2: token("--ink-2", "#4F483D"), water: token("--water", "#1F5F8B"), pale: token("--water-pale", "#A9CBF2"),
    gold: token("--pump", "#C98A12"), rule: token("--rule-soft", token("--rule", "#B5AB98")), paper: token("--paper-hi", token("--white", "#FAF7F0"))
  };
}

/** A river's name as it reads inside a sentence ("the Osage River", but "Wears Creek"), and with a capital letter for the
 * start of a sentence. One rule for the engine and the screens, kept in engine/names.js. */
export { riverName, RiverName } from "../../engine/names.js";
