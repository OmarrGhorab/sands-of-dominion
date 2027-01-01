#!/usr/bin/env node
// Pins the checksums that Blood, Node, browsers and Wasmtime must all reproduce. Run with --write after a deliberate
// change to the rules.
import { readFileSync, writeFileSync } from "node:fs";
import { Simulation } from "../../client/src/simulation/module.ts";

const root = new URL("../../", import.meta.url);
const file = new URL("engine/tests/checksums.json", root);
const TICKS = [1, 100, 1200, 3600, 7200];
// Three computer players on a river map: every system runs within a few days.
const config = [128, 7, 0, 1, 3, 100, 0, 0, 2, 0, 0, 4, 2, 1, 1, 4, 2, 2, 3, 4];

const simulation = await Simulation.create(readFileSync(new URL("build/sod.wasm", root)), config);
const checksums = {};
let tick = 0;
for (const at of TICKS) {
  simulation.step(at - tick);
  tick = at;
  checksums[at] = simulation.checksum();
}
const text = `${JSON.stringify({ config, checksums }, null, 2)}\n`;
if (process.argv.includes("--write")) writeFileSync(file, text);
else if (readFileSync(file, "utf8") !== text) {
  console.error(`Checksums changed:\n${text}Run tools/testing/checksums.mjs --write if the rules changed on purpose.`);
  process.exit(1);
}
console.log(text);
