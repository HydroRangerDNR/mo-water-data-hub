// Public text names no staff. Some sentences that come from the engine (the evidence scale, the county value's label)
// still carry a staff member's name; the engine owners are changing them (engine-method). Until then the site screen
// shows them with the public name, "the DNR county workbook". The rule is general, so no name needs to be written here:
// a person's possessive name ("First Last's" or "Last's") in front of the workbook's terms becomes the public name.
// Remove this once the engine says it itself.
const PERSON = "\\b(?:[A-Z][a-z]+ )?[A-Z][a-z]+'s ";
const SWAPS = [
  [new RegExp(PERSON + "county workbook", "g"), "the DNR county workbook"],
  [new RegExp(PERSON + "county values?", "g"), "the DNR county workbook's value"],
  [new RegExp(PERSON + "(evidence )?scale", "g"), "the DNR county workbook's $1scale"],
  [new RegExp(PERSON + "(codes|own value|central value|row|note|Methods sheet)", "g"), "the DNR county workbook's $1"],
  [/\b(St\. Louis city) County\b/g, "$1"]          // the engine puts "County" after every name; this one is a city of its own
];
/** The same text with public names. A swap at the start of a sentence gets a capital letter. */
export function publicWords(text) {
  let out = String(text ?? "");
  for (const [find, put] of SWAPS) out = out.replace(find, put);
  return out.replace(/(^|[.!?]\s+|<[^>]+>)the DNR/g, "$1The DNR");
}
/** The evidence rating in the public wording: "2 on the DNR county workbook's scale, where 1 is strongest." */
export function scaleWords(evidence) {
  if (!evidence) return "";
  if (evidence.rated === false) return publicWords(evidence.scale ?? "").replace(/\.?$/, ".");
  return evidence.rating ? `${evidence.rating} on the DNR county workbook's scale, where 1 is strongest.` : "";
}
