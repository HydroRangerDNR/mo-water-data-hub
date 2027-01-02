// The printed look of the statewide screen (the approved D1 "Survey atlas" plate) that the canvas and the Explanation need.
// Each rock unit's press ink, symbol and names live in js/lib/rocks.js, shared with every screen of Drawdown.

// The inks the canvas needs as values (the rest of the screen takes them from css/tokens.css, which holds the same D1 inks).
export const PAPER_HI = "#FAF7F0", INK = "#1D1A15", HYDRO = "#1F5F8B", GOLD = "#C98A12";
/** The serif of the plate's words, as css/tokens.css names it, for measuring words before they are drawn. */
let named = "";
export const serif = () => (named ||= getComputedStyle(document.documentElement).getPropertyValue("--serif").trim()) || "Georgia, serif";

/** What each symbol looks like and what it means, for the Explanation. In the order a geologic map's explanation reads. */
export const PATTERNS = [
  ["limestone", "Brick", "limestone"], ["shalelime", "Brick with dashes", "shale and tight limestone"], ["dolomite", "Slanted brick", "dolomite"],
  ["sandydolomite", "Slanted brick with dots", "dolomite and sandstone"], ["dolomitesand", "Slanted brick over dots", "dolomite over sandstone"],
  ["shale", "Dashes", "shale or clay"], ["sand", "Dots", "sand"], ["gravel", "Rings", "sand and gravel"], ["drift", "Rings and ticks", "clay with stones"],
  ["granite", "Crosses", "granite and other hard rock"], ["soil", "Sparse dots", "soil and loose material"]
];
