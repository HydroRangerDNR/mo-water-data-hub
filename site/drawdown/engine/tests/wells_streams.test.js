import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { thinnedDrop, fullThicknessDrop } from "../thinning.js";
import { streamShare, streamVolumeShare, streamLoss, dropNearSiltyStream } from "../stream.js";
import { dropInsideWell, canMakeAmount, wellsNeeded, papadopulosCooperF, largeDiameterDrop } from "../pumpingwell.js";
import { dropAt } from "../drawdown.js";
import { theisW } from "../wellfunctions.js";
import { JENKINS, WICHITA, WICHITA_THICKNESS, WIDE_WELL, WIDE_WELL_U } from "./published_tables.js";
import { near, close, upright } from "./helpers.js";

const scipy = JSON.parse(readFileSync(new URL("./scipy_reference.json", import.meta.url)));
const alluvium = { T: 20000, S: 0.15 };

test("thinning: matches the Wichita, Kansas test in Lohman (1972), both directions", () => {
  for (const [real, full] of WICHITA) {
    near(fullThicknessDrop(real, WICHITA_THICKNESS), full, 0.0101);        // the report rounds to 0.01 ft
    near(thinnedDrop(full, WICHITA_THICKNESS).drop_ft, real, 0.02);
  }
});

test("thinning: round trip, labels and the dry guard", () => {
  for (const s of [0.001, 1, 9, 30, 49.9]) close(fullThicknessDrop(thinnedDrop(s, 100).drop_ft, 100), s, 1e-12);
  assert.equal(thinnedDrop(5, 100).status, "small"); assert.equal(thinnedDrop(20, 100).status, "corrected");
  assert.equal(thinnedDrop(45, 100).status, "large"); assert.equal(thinnedDrop(50, 100).drop_ft, 100);
  assert.deepEqual(thinnedDrop(50.1, 100), { drop_ft: null, share_of_thickness: null, status: "dry" });
  assert.throws(() => thinnedDrop(1, 0));
});

test("stream share matches Jenkins (1968) table 1, rate and volume", () => {
  // distance^2 S / T = 1 day, so days = t/sdf
  for (const [t, rate, volume] of JENKINS) {
    near(streamShare({ T: 1, S: 1, distance_ft: 1, days: t }), rate, 0.00101, `rate at ${t}`);
    near(streamVolumeShare({ T: 1, S: 1, distance_ft: 1, days: t }), volume, 0.00151, `volume at ${t}`);
  }
});

test("after pumping stops the stream keeps losing water, as in Jenkins (1968) figure 4", () => {
  // 3,660 ft from the stream, T/S = 134,000 ft2/day, 35 days of pumping (sdf 100 days). The report says the peak is 0.27 of the
  // pumping rate about 10 days after the pump stops, and still about half the peak 45 days after.
  const at = (day) => streamLoss({ periods: [{ gpm: 1, stopDay: 35 }], day, T: 134000, S: 1, distance_ft: 3660 });
  const days = Array.from({ length: 80 }, (_, i) => 30 + i), values = days.map(at), peak = Math.max(...values);
  near(peak, 0.27, 0.005); near(days[values.indexOf(peak)], 45, 4); near(at(80) / peak, 0.5, 0.08);
});

test("silty streambed: tends to Glover-Balmer when the bed is open and to zero when it is sealed", () => {
  const s = { T: 5000, S: 0.1, distance_ft: 1000, days: 100 }, open = streamShare(s);
  close(streamShare({ ...s, bedConductance: 1e7 }), open, 1e-4);
  assert.equal(streamShare({ ...s, bedConductance: 0 }), 0);
  let last = 0;
  for (const c of [0.1, 1, 10, 100, 1000]) { const v = streamShare({ ...s, bedConductance: c }); assert.ok(v > last && v < open); last = v; }
  assert.ok(Number.isFinite(streamShare({ ...s, bedConductance: 1e5, days: 1e6 })));
});

test("a wall behind the well raises the stream share, and the water adds up", () => {
  const s = { T: 5000, S: 0.1, distance_ft: 1000 };
  assert.ok(streamShare({ ...s, days: 200, wall_ft: 3000 }) > streamShare({ ...s, days: 200 }));
  close(streamShare({ ...s, days: 1e5, wall_ft: 3000 }), 1, 1e-6);
  close(streamShare({ ...s, days: 200, wall_ft: 1e6 }), streamShare({ ...s, days: 200 }), 1e-12);
  // The volume share is the running average of the rate share.
  const steps = 4000, days = 200; let sum = 0;
  for (let i = 0; i < steps; i++) sum += streamShare({ ...s, days: days * (i + 0.5) / steps, wall_ft: 3000 }) / steps;
  near(streamVolumeShare({ ...s, days, wall_ft: 3000 }), sum, 1e-6);
});

test("drop near a silty stream obeys the streambed rule and its two limits", () => {
  const s = { gpm: 500, T: 5000, S: 0.1, distance_ft: 1000, days: 100, y_ft: 300 };
  const at = (x_ft, c) => dropNearSiltyStream({ ...s, x_ft, bedConductance: c });
  const wells = [{ x: 0, y: 0, gpm: 500 }], aquifer = { T: 5000, S: 0.1 };
  close(at(400, 0), dropAt({ wells, aquifer, point: { x: 600, y: 300 }, day: 100 }), 1e-12);
  close(at(400, 1e7), dropAt({ wells, aquifer, boundaries: [upright("river", 1000)], point: { x: 600, y: 300 }, day: 100 }), 1e-3);
  // Water passing through the bed equals the jump in slope across the stream: T (slope right - slope left) = c x drop.
  for (const c of [1, 20, 200]) {
    const h = 0.01, right = (at(h, c) - at(0, c)) / h, left = (at(0, c) - at(-h, c)) / h;
    close(5000 * (right - left), c * at(0, c), 1e-3, `bed ${c}`);
  }
});

test("inside the pumped well: efficiency, other wells, thinning", () => {
  const base = { gpm: 500, aquifer: { T: 5000, S: 0.0005 }, days: 180, wellRadius_ft: 0.5 }, one = dropInsideWell(base);
  close(one.inside_ft, 500 * 192.5 / (4 * Math.PI * 5000) * theisW(0.25 * 0.0005 / (4 * 5000 * 180)), 1e-12);
  close(dropInsideWell({ ...base, efficiency: 0.5 }).inside_ft, 2 * one.inside_ft, 1e-12);
  const pulled = dropInsideWell({ ...base, others: [{ x: 1000, y: 0, gpm: 300 }] });
  close(pulled.inside_ft - one.inside_ft, dropAt({ wells: [{ x: 1000, y: 0, gpm: 300 }], aquifer: base.aquifer, point: { x: 0, y: 0 }, day: 180 }), 1e-10);
  assert.ok(dropInsideWell({ ...base, thickness_ft: 100 }).inside_ft > one.inside_ft);
  assert.equal(dropInsideWell({ ...base, thickness_ft: 40 }).status, "dry");
  assert.equal(dropInsideWell({ ...base, thickness_ft: 40 }).inside_ft, null);
});

test("can the well make it: three verdicts, and the largest rate uses exactly the room", () => {
  const drops_ft = { p10: 20, p50: 40, p90: 90 };
  assert.equal(canMakeAmount({ gpm: 500, drops_ft, room_ft: 100 }).verdict, "yes");
  assert.equal(canMakeAmount({ gpm: 500, drops_ft, room_ft: 60 }).verdict, "stretch");
  assert.equal(canMakeAmount({ gpm: 500, drops_ft, room_ft: 30 }).verdict, "no");
  close(canMakeAmount({ gpm: 500, drops_ft, room_ft: 60 }).max_gpm, 750, 1e-12);
  assert.equal(canMakeAmount({ gpm: 500, drops_ft, room_ft: 0 }).verdict, "no");
  // Unconfined: at max_gpm the real drop is the room.
  const m = canMakeAmount({ gpm: 500, drops_ft, room_ft: 70, thickness_ft: 100 }).max_gpm;
  close(thinnedDrop(40 * m / 500, 100).drop_ft, 70, 1e-12);
});

test("number of wells: the middle well fits, one fewer does not", () => {
  const s = { total_gpm: 3000, aquifer: { T: 4000, S: 0.0005 }, days: 180, room_ft: 150, spacing_ft: 1000, wellRadius_ft: 0.5, efficiency: 0.7 };
  const n = wellsNeeded(s);
  assert.ok(n.wells > 1 && n.drop_ft <= 150);
  const worst = (count) => Math.max(...Array.from({ length: count }, (_, i) => dropInsideWell({ gpm: 3000 / count, aquifer: s.aquifer, days: 180, efficiency: 0.7,
    others: Array.from({ length: count }, (_, j) => ({ x: (j - i) * 1000, y: 0, gpm: 3000 / count })).filter((_, j) => j !== i) }).inside_ft));
  close(worst(n.wells), n.drop_ft, 1e-9); assert.ok(worst(n.wells - 1) > 150);
  assert.equal(wellsNeeded({ ...s, room_ft: 5 }).wells, null);
});

test("wide wells: Papadopulos-Cooper agrees with SciPy's direct integration to 4e-6, and to 4e-4 away from the well", () => {
  for (const [u, alpha, f] of scipy.papadopulosCooper_u_alpha_F) close(papadopulosCooperF(u, alpha), f, 5e-6, `u ${u}, alpha ${alpha}`);
  for (const [u, alpha, rho, f] of scipy.papadopulosCooper_u_alpha_rho_F) close(papadopulosCooperF(u, alpha, rho), f, 4e-4, `u ${u}, alpha ${alpha}, rho ${rho}`);
});

test("wide wells: 32 published values at the well (Reed 1980, table 8.1), 31 within 0.6 percent", () => {
  const misses = [];
  for (const alpha of [0.1, 0.01]) WIDE_WELL[alpha].forEach((f, i) => {
    if (Math.abs(papadopulosCooperF(WIDE_WELL_U[i], alpha) / f - 1) > 0.006) misses.push([WIDE_WELL_U[i], alpha]);
  });
  // At u = 2, alpha = 0.1 the table prints 0.0488. This engine and SciPy's direct integration of the published integral both
  // give 0.04719, so the printed value is taken to be 3 percent off.
  assert.deepEqual(misses, [[2, 0.1]]);
});

test("wide wells: never more than the water in the well, Theis in the end, and leakage lowers the drop", () => {
  const s = { gpm: 5, aquifer: { T: 10, S: 0.02 }, openRadius_ft: 1.5 };
  for (const days of [0.001, 0.01, 0.1, 1, 30]) {
    const d = largeDiameterDrop({ ...s, days }); assert.ok(d.drop_ft > 0 && d.drop_ft <= d.storage_cap_ft * (1 + 1e-6));
  }
  const early = largeDiameterDrop({ ...s, days: 1e-5 }); close(early.drop_ft, early.storage_cap_ft, 0.01);
  close(largeDiameterDrop({ ...s, days: 3650 }).drop_ft, dropAt({ wells: [{ x: 0, y: 0, gpm: 5 }], aquifer: s.aquifer, point: { x: 1.5, y: 0 }, day: 3650 }), 1e-3);
  assert.ok(largeDiameterDrop({ ...s, aquifer: { ...s.aquifer, leakance: 1e-2 }, days: 30 }).drop_ft < largeDiameterDrop({ ...s, days: 30 }).drop_ft);
  const refill = largeDiameterDrop({ ...s, days: 1, periods: [{ gpm: 5, startDay: 0, stopDay: 0.1 }] }).drop_ft;
  assert.ok(refill > 0 && refill < largeDiameterDrop({ ...s, days: 0.1 }).drop_ft);
});
