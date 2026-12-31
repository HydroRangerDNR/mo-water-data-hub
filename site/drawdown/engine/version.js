// The engine's version, written into every result (result.meta.engine_version), every report and every run receipt.
// This is the only place it is set; assess.js and index.js pass it on. Change it whenever a change to engine/ or to the
// data the engine reads can change a number.
// 2026.12.31.1: county values from the DNR county workbook, reviewed by Missouri Geological Survey staff, drive the
// worst case, central value and range, rating and site-test check (result.mgs_method); drought and nearby pumping added.
// 2026.12.31.2: a site test names wells that share a label once, with their count; one-well drought note in the singular.
// 2026.12.31.3 (verify round 1): rule I is tested on the proposed withdrawal, so wells already at or below the estimated
// pump at drought levels, or taken there by nearby public pumping alone, are listed apart, not counted; a DISAGREEMENT row
// is run against the value the workbook compared it with (values mgs-2026-12-30.2, disagreement_against); the worst case
// and central value carry distance and day curves; drought well labels use the screens' kind names (Home well).
// 2026.12.31.4 (privacy): data/wells/ publishes record ids and full places only for public water supply and observation
// wells; every other well has an opaque id and its place rounded to 3 decimals (tools/make_public_wells.py), so neighbor
// distances, and the drought and site-test counts that use them, can move.
// 2026.12.31.5 (privacy, one place per well): a Missouri certified home, high-yield or multi-family well that the hub's
// well layer (site/data/water_wells) also publishes takes the hub's 3-decimal place, so the two layers never give one
// well two places (make_public_wells.py); about 22,700 private wells move by 0.001 degree, so neighbor distances and
// the drought and site-test counts can move.
// Owner: engine-method.
export const ENGINE_VERSION = "2026.12.31.5";
