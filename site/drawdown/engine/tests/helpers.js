// Small checks shared by the test files.
import assert from "node:assert/strict";

/** Fails unless the two numbers agree within an absolute gap. */
export function near(actual, expected, gap, label = "") {
  assert.ok(Math.abs(actual - expected) <= gap, `${label} got ${actual}, expected ${expected} within ${gap}`);
}

/** Fails unless the two numbers agree within a share of the expected one. */
export function close(actual, expected, share, label = "") { near(actual, expected, Math.abs(expected) * share, label); }

/** Upright line x = at, as a boundary. */
export const upright = (kind, at) => ({ kind, x1: at, y1: -100, x2: at, y2: 100 });

/** Processor time used by one call, middle of several runs, in milliseconds. Other programs on the machine do not count. */
export function processorMs(run, times = 9) {
  const used = [];
  for (let i = 0; i < times; i++) {
    const before = process.cpuUsage();
    run();
    const after = process.cpuUsage(before);
    used.push((after.user + after.system) / 1000);
  }
  return used.sort((a, b) => a - b)[Math.floor(times / 2)];
}
