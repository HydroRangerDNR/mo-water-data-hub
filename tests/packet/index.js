// Runs every *.test.mjs file in this folder.
// "node --test tests/packet/" hands the folder itself to Node as one test
// file, and Node then loads the folder's index.js (this file). Without it that
// command fails before any test runs. "node --test" with no folder named does
// not pick this file up, so no test runs twice.
// Owner: survey-packet.
import { readdirSync } from "node:fs";

const here = new URL("./", import.meta.url);
for (const name of readdirSync(here).filter((file) => file.endsWith(".test.mjs")).sort()) {
  await import(new URL(name, here));
}
