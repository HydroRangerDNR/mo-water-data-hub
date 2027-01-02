// One place to import the whole engine from. Section 7.4 of the Site survey loads this file on demand; Drawdown's screens
// import the modules they need directly. The names below come from one module each, so no name is ambiguous.
export * from "./units.js";
export * from "./wellfunctions.js";
export * from "./boundaries.js";
export * from "./drawdown.js";
export * from "./thinning.js";
export * from "./stream.js";
export * from "./pumpingwell.js";
export * from "./ensemble.js";
export * from "./solve.js";

// The site answer: load a place, then assess a well there. Every result carries result.meta.engine_version and
// values_version, and result.mgs_method (ARCHITECTURE section 6; ENGINE.md).
export { ENGINE_VERSION } from "./version.js";
export { loadSite, placeAlong, feetFrom, milesBetween } from "./site.js";
export { assess, dropsOnDay, sectionAt, RING_MI } from "./assess.js";
export { suggestWell, likelyAquifer, LIKELY_RULE } from "./likely.js";
export { feetText, UNITS, GROUPS, LOOSE_GROUPS, groupOf, EVIDENCE, WORKBOOK_FIRST, WORKBOOK_SHORT, riverName, RiverName } from "./names.js";

// The county values and the method rules that run for each result.
export { VALUES_PATH, countyValuesFor, plainNote, gridThree, mgsCases } from "./values.js";
export { workbookRow, chooseMethod } from "./method.js";
export { karstStorageRuns, disagreement, siteTestNeeded, storagePlausible, rulesMismatch, DISAGREEMENT_RATIO, KARST_LOW_S, KARST_HIGH_S_MAX } from "./rules.js";
export { pumpComparison, STATUS as DROUGHT_STATUS, LEVELS_PATH } from "./drought.js";
export { nearbyPumping, addedDrops, PUMPING_INDEX, PUMPING_RADIUS_MI } from "./nearby-pumping.js";
