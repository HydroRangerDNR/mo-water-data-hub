// Reruns the published real pumping measurements through the drawdown engine and prints the results as JSON,
// without writing anything. golden_cases.py compares them with the record the notes screen shows
// (site/drawdown/data/notes/hindcast.json), so a number-changing engine edit cannot leave that record stale.
//
//   node scripts/checks/hindcast_rerun.mjs SITE/DRAWDOWN
//
// It uses runCase from SITE/DRAWDOWN/tools/hindcast.mjs, the same function that wrote the record, so the
// rerun and the record can differ only when the engine, its data or the cases changed. Importing that file
// runs nothing: its own main part runs only when node is started on it directly.
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const folder = resolve(process.argv[2] ?? "site/drawdown");
const { runCase } = await import(pathToFileURL(join(folder, "tools", "hindcast.mjs")).href);
const listed = JSON.parse(readFileSync(join(folder, "tools", "hindcast_cases.json"), "utf8")).cases;

// One case at a time, in the listed order, as hindcast.mjs runs them. A case off the map gives null there too.
const cases = [];
for (const c of listed) cases.push((await runCase(c)) ?? { case: c.case, best: null, low: null, high: null, county: null });
process.stdout.write(JSON.stringify({ cases }) + "\n");
