// Public wording for the report. The report names no staff: the county workbook is "the DNR county workbook", reviewed by
// Missouri Geological Survey staff. Some words reach the report from the engine and the notes files, which other parts of the
// app write, so the finished sheets are read once more here in public wording. The sentences the report writes itself already
// use the public names (words.js, parts.js, brief.js).
import { DRAWDOWN_DRAFT } from "../lib/draft.js";
import { publicWords as sitePublicWords } from "../site/public-names.js";

/** Who made the report, as every sheet's foot says it. */
export const PUBLISHER = "Missouri Water Data Hub, MoDNR Water Resources Center";
/** The public name of the county workbook, in a sentence and at its start. */
export const WORKBOOK = "the DNR county workbook", WORKBOOK_UP = "The DNR county workbook";
/** The review credit, word for word as the brief gives it. */
export const REVIEWED = "reviewed by Missouri Geological Survey staff";

/** The draft sentence split into its stamp ("DRAFT.") and the rest, so a sheet can set the stamp in a box. Never retyped. */
export function draftParts() {
  const at = DRAWDOWN_DRAFT.indexOf(" ");
  return { stamp: DRAWDOWN_DRAFT.slice(0, at), rest: DRAWDOWN_DRAFT.slice(at + 1) };
}

/**
 * The same text in public wording. No staff name is typed in this repository (the privacy check scans for them), so the
 * rule is general: a person's possessive name ("First Last's" or "Last's") in front of the county workbook's terms becomes
 * "the DNR county workbook" (js/site/public-names.js, the same rule the site screen uses). Text that holds no such name
 * comes back as it was.
 */
export function publicWords(text) {
  return sitePublicWords(text).replace(/\bthe the DNR/g, "the DNR").replace(/\bThe the DNR/g, "The DNR");
}

/**
 * Reads every piece of text under `root` once more in public wording, for words that reach the sheets from the engine and
 * the notes files. Gives the number of pieces changed.
 */
export function scrubNames(root) {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let changed = 0;
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    if (!/'s (county|evidence|codes|own value|central value|row|note|Methods sheet|scale)/.test(node.nodeValue)) continue;
    const plain = publicWords(node.nodeValue); if (plain !== node.nodeValue) { node.nodeValue = plain; changed++; }
  }
  return changed;
}

/** The printable methods page for technical reviewers ("Methods and math"), as a full address so it also reads on paper. */
export const METHODS_PAGE = new URL("../../methods.html", import.meta.url).href;
/** The address without its "https://", for printing. */
export const shortAddress = (href) => href.replace(/^https?:\/\//, "");
