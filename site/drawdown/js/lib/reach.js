// What a neighbor's drought row says about the estimated pump, in the words the screens, the report and the downloads use.
// The engine sets each row's `status` (engine/drought.js STATUS). Only "reaches_pump" counts for the site test (rule I):
// a well whose water is already at or below the pump at drought levels, or that the nearby public pumping alone takes
// there, is listed apart, because this withdrawal is not what takes it there. A plain "No" for those rows would hide that.

/** The short cell words for each status. */
export const REACH_CELL = {
  reaches_pump: "Yes",
  clear: "No",
  short_before_pumping: "Already short",
  short_from_existing_pumping: "Nearby pumping alone",
};

/** The cell words for one row, from its status, else from `affected` (older saved runs have no status). */
export function reachCell(w) {
  if (!w) return "not available";
  if (w.status && Object.hasOwn(REACH_CELL, w.status)) return REACH_CELL[w.status];
  return w.affected === true ? "Yes" : w.affected === false ? "No" : "not available";
}

/** True for a row listed apart: short before any pumping, or taken to the pump by the nearby pumping alone. */
export const listedApart = (w) => w?.status === "short_before_pumping" || w?.status === "short_from_existing_pumping";

/** What the two listed-apart cell words mean, for under a table; empty when no row in the list uses them. */
export function reachKey(wells) {
  const parts = [];
  if (wells.some((w) => w.status === "short_before_pumping")) parts.push("Already short: at drought water levels the water is at or below the estimated pump before any new pumping.");
  if (wells.some((w) => w.status === "short_from_existing_pumping")) parts.push("Nearby pumping alone: the nearby public pumping already takes the water to the estimated pump, before this withdrawal.");
  return parts.length ? `${parts.join(" ")} Wells marked this way are not counted for the site test.` : "";
}

/** One sentence on a picked well: what the high case does at its estimated pump. Plain text; the caller escapes it. */
export function reachSentence(w, feet) {
  const drop = w.high_case_drop_ft === null || w.high_case_drop_ft === undefined ? "a drop that is not available" : `${feet(w.high_case_drop_ft)} ft`;
  const alone = Number.isFinite(w.existing_pumping_drop_ft) && w.existing_pumping_drop_ft > 0 ? ` The nearby public pumping alone gives ${feet(w.existing_pumping_drop_ft)} ft of it.` : "";
  if (w.status === "short_before_pumping") return `At drought water levels the water is already at or below the estimated pump, before any new pumping, so this well is listed apart and not counted for the site test.`;
  if (w.status === "short_from_existing_pumping") return `The high case takes ${drop}.${alone} The nearby pumping alone already reaches the estimated pump, before this withdrawal, so this well is listed apart and not counted for the site test.`;
  const verb = w.affected === true ? "reaches the pump" : w.affected === false ? "does not reach the pump" : "may or may not reach it";
  return `The high case takes ${drop}, which ${verb}.${alone}`;
}
