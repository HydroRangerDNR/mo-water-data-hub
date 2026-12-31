// Golden math cases: the engine against answers worked out by a separate program.
// The answers in golden/golden.json come from an independent SciPy program that integrates the same equations
// directly (it never read this engine). golden/README.md says how they were made, how many there are and which are missing.
// Run: node --test tests/golden.test.js
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dropAt, drawdown } from "../drawdown.js";
import { thinnedDrop } from "../thinning.js";
import { streamShare } from "../stream.js";

const GOLDEN = new URL("./golden/golden.json", import.meta.url);
const README = new URL("./golden/README.md", import.meta.url);

// How many cases of each kind golden.json must hold. These are the 224 math cases the separate program writes.
// The original set had 267: the other 43 came from MODFLOW 6 grid runs that are not in this copy (see the README).
// If the file is regenerated with different cases, change these numbers and the README together, on purpose.
const EXPECTED_BY_KIND = {
  leaky: 42, theis: 39, river_wall: 23, strip: 21, river: 20, recovery: 20,
  wall: 17, thinning: 14, stream_share: 12, multi: 10, pumping_well: 6,
};
const EXPECTED_TOTAL = 224;
const KNOWN_LEVELS = new Set(["core", "extra", "grid"]);

/** The bytes of golden.json. A missing file is a failure, never a skip, so the cases cannot drop out unnoticed. */
function goldenBytes() {
  assert.ok(existsSync(GOLDEN), "tests/golden/golden.json is missing. It holds the golden math cases; see tests/golden/README.md.");
  return readFileSync(GOLDEN);
}

/** golden.json, read and parsed. */
function loadGolden() {
  return JSON.parse(goldenBytes().toString("utf8"));
}

/** A golden boundary (the endless line x = at_ft or y = at_ft) as one of the engine's lines. */
function line({ kind, line: axis, at_ft }) {
  return axis === "x" ? { kind, x: at_ft, y: 0, bearing_deg: 0 } : { kind, x: 0, y: at_ft, bearing_deg: 90 };
}

/** The engine's inputs for a case that pumps: wells, aquifer, day, boundaries and the closest distance allowed. */
function engineInputs(kind, i) {
  const wells = i.wells
    ? i.wells.map((w) => ({ x: w.x_ft, y: w.y_ft, gpm: w.rate_gpm, startDay: w.start_day, stopDay: w.stop_day }))
    : [{ x: 0, y: 0, gpm: i.rate_gpm, stopDay: i.pump_days }];
  return {
    wells,
    aquifer: { T: i.T_ft2_day, S: i.S, leakance: i.leakance_per_day },
    day: i.days,
    boundaries: (i.boundaries ?? []).map(line),
    // At the pumping well the case asks for the drop at the well's own radius, which can be under the usual 1 ft floor.
    minRadiusFt: kind === "pumping_well" ? i.r_ft : 1,
  };
}

/** The direct sum (dropAt) and the fast path (drawdown, which reads a table) at the case's point. */
function bothPaths(input, point) {
  return [
    { path: "direct", value: dropAt({ ...input, point }) },
    { path: "fast", value: drawdown({ ...input, receptors: [point] }).drops[0] },
  ];
}

/** Every answer the engine gives for one case, each labeled with the path that gave it. */
function engineAnswers({ kind, inputs: i }) {
  if (kind === "stream_share") {
    // Glover-Balmer has one closed form, so there is only one path to check.
    const wall_ft = i.wall_behind_well_ft == null ? null : i.stream_distance_ft + i.wall_behind_well_ft;
    const value = streamShare({ T: i.T_ft2_day, S: i.S, distance_ft: i.stream_distance_ft, days: i.days,
      bedConductance: i.streambed_conductance_ft_day ?? null, wall_ft });
    return [{ path: "stream share", value }];
  }
  if (kind === "thinning" && !i.rate_gpm) {
    // A pure correction case: the full-thickness drop is given, only the thinning step is tested.
    return [{ path: "thinning", value: thinnedDrop(i.drop_full_thickness_ft, i.thickness_ft).drop_ft }];
  }
  const point = { x: i.x_ft, y: i.y_ft };
  const answers = bothPaths(engineInputs(kind, i), point);
  if (kind === "thinning") {
    // Full-thickness drop by each path, then the same thinning correction.
    return answers.map(({ path, value }) => ({ path, value: thinnedDrop(value, i.thickness_ft).drop_ft }));
  }
  return answers;
}

/** True when the engine's value is inside the case's allowed gap. A null answer means the engine must refuse too. */
function agrees(ours, golden) {
  if (golden.answer === null) return ours === null;
  return Number.isFinite(ours) && Math.abs(ours - golden.answer) <= golden.tolerance;
}

test("golden.json is there and holds the expected 224 math cases", (t) => {
  const golden = loadGolden();
  const byKind = {}, byLevel = {};
  for (const c of golden.cases) {
    byKind[c.kind] = (byKind[c.kind] ?? 0) + 1;
    byLevel[c.level] = (byLevel[c.level] ?? 0) + 1;
    assert.ok(c.kind in EXPECTED_BY_KIND, `golden.json has a kind of case this test does not read: ${c.kind} (${c.id})`);
    assert.ok(KNOWN_LEVELS.has(c.level), `golden.json has an unknown level: ${c.level} (${c.id})`);
  }
  t.diagnostic(`${golden.cases.length} cases; by level ${JSON.stringify(byLevel)}`);
  assert.equal(new Set(golden.cases.map((c) => c.id)).size, golden.cases.length, "every case id is used once");
  assert.equal(golden.count, golden.cases.length, "the count written in golden.json matches its cases");
  assert.equal(golden.cases.length, EXPECTED_TOTAL);
  assert.deepEqual(byKind, EXPECTED_BY_KIND);
});

test("golden.json is the file golden/README.md describes (same SHA-256)", (t) => {
  const actual = createHash("sha256").update(goldenBytes()).digest("hex");
  assert.ok(existsSync(README), "tests/golden/README.md is missing");
  // The README writes it on one line: SHA-256 of `golden.json`: `<64 hex digits>`
  const written = readFileSync(README, "utf8").match(/SHA-256 of `golden\.json`: `([0-9a-f]{64})`/);
  assert.ok(written, "golden/README.md does not give a SHA-256 for golden.json");
  t.diagnostic(`golden.json SHA-256 ${actual}`);
  assert.equal(actual, written[1], "golden.json changed but its README did not (or the reverse)");
});

test("the engine agrees with every golden case, by the direct sum and by the fast path", (t) => {
  const golden = loadGolden();
  const misses = [];
  let checks = 0, worst = { share: 0, id: null, path: null };
  for (const c of golden.cases) {
    for (const { path, value } of engineAnswers(c)) {
      checks++;
      if (!agrees(value, c)) {
        misses.push(`${c.id} (${path}): engine ${value}, golden ${c.answer}, allowed gap ${c.tolerance}`);
        continue;
      }
      // How much of the allowed gap was used, so a drift toward the limit shows before it fails.
      const share = c.answer === null ? 0 : Math.abs(value - c.answer) / c.tolerance;
      if (share > worst.share) worst = { share, id: c.id, path };
    }
  }
  t.diagnostic(`${golden.cases.length} cases, ${checks} engine answers checked, ${misses.length} outside the allowed gap`);
  t.diagnostic(`closest to its limit: ${worst.id} (${worst.path}), ${(100 * worst.share).toFixed(1)}% of the allowed gap`);
  for (const m of misses) t.diagnostic(`MISS ${m}`);
  if (misses.length) console.log(`Golden cases the engine does not match:\n${misses.join("\n")}`);
  assert.deepEqual(misses, []);
});
