#!/usr/bin/env node
// Measures the simulation alone: milliseconds per tick for the scenarios of docs/PERFORMANCE_BUDGET.md. One scenario runs
// with its number as argument. Needs build/sod.wasm.
import { readFileSync } from "node:fs";
import { cpus } from "node:os";
import { Simulation } from "../../client/src/simulation/module.ts";
import { edit, Edit } from "../../client/src/game/edit.ts";
import { Command, MapKind, Mechanic, Mode, UnitRecord, ViewHeaderRecord } from "../../client/src/generated/interface.ts";
import { UNITS } from "../../client/src/generated/data.ts";
import { View, records } from "../../client/src/game/view.ts";

const wasm = readFileSync(new URL("../../build/sod.wasm", import.meta.url));
const unit = (key) => UNITS.findIndex((def) => def.key === key);
const TILE = 1024;

/** Two human realms on bare, flat sand, which the scenario fills. */
async function field(size, groups) {
  const simulation = await Simulation.create(wasm, [size, 7, 0, MapKind.plains, 2, 400, 1, 1, 1, 0, 0, 2, 1, 1, 0, 2]);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) simulation.command(0, edit(Edit.tile, x | (y << 16), 2 << 8));
  for (const [key, owner, count, x, y] of groups) {
    for (let left = count; left > 0; left -= 100) {
      const n = Math.min(left, 100), row = (count - left) / 100;
      const code = simulation.command(0, edit(Edit.units, unit(key) | (owner << 8) | (n << 16), (x + (row % 5) * 11) | ((y + Math.floor(row / 5) * 11) << 16)));
      if (code !== 0) throw new Error(`${key} refused: ${code}`);
    }
  }
  simulation.command(0, edit(Edit.play));
  return simulation;
}
const army = (simulation, owner) => {
  const view = new View(simulation.view(255, true));
  return [...records(view.units)].filter((at) => UnitRecord.owner(view.words, at) === owner && UnitRecord.kind(view.words, at) !== 0).map((at) => UnitRecord.id(view.words, at));
};
const march = (simulation, owner, x, y, order = Command.move, formation = -1) => {
  const ids = army(simulation, owner);
  const code = simulation.command(owner, [order, x * TILE, y * TILE, formation, 0, ids.length, ...ids]);
  if (code !== 0) throw new Error(`The army refused: ${code}`);
};
const RECKONING = Mode.reckoning, NIGHTS = Mechanic.nights;
const lords = (size, n, mode = 0) => Simulation.create(wasm, [size, 7, 0, MapKind.riverValley, n, 100, 0, mode, ...Array.from({ length: n }, (_, p) => [2, p, p % 6, 3]).flat()]);

/** Name, warm-up ticks, measured ticks, world, and what happens when measuring starts. */
const SCENARIOS = [
  ["Empty land, 512×512", 0, 600, () => field(512, [])],
  ["100 villagers", 200, 600, () => field(128, [["villager", 0, 80, 40, 40]])],
  ["500 villagers", 200, 600, () => field(256, [["villager", 0, 480, 60, 60]])],
  ["1,000 soldiers marching", 20, 600, () => field(256, [["spearman", 0, 1000, 40, 40]]), (s) => march(s, 0, 200, 200)],
  ["2,000 soldiers marching", 20, 600, () => field(256, [["spearman", 0, 2000, 40, 40]]), (s) => march(s, 0, 200, 200)],
  ["500 in one formation", 20, 600, () => field(256, [["spearman", 0, 500, 40, 40]]), (s) => march(s, 0, 200, 200, Command.move, 2)],
  ["Battle, 1,000 against 1,000", 20, 1200, () => field(256, [["swordsman", 0, 600, 70, 100], ["archer", 0, 400, 70, 80], ["swordsman", 1, 600, 140, 100], ["archer", 1, 400, 140, 80]]), (s) => { march(s, 0, 150, 105, Command.attackMove); march(s, 1, 80, 105, Command.attackMove); }],
  ["The demonstration settlement", 1200, 1200, () => Simulation.create(wasm, [128, 11, 0, MapKind.showcase, 2, 100, 0, 0, 1, 0, 0, 2, 2, 1, 1, 0])],
  ["Eight lords, 256×256, days 10 to 12", 12_000, 2400, () => lords(256, 8)],
  ["Ten lords, 320×320, days 10 to 12", 12_000, 2400, () => lords(320, 10, RECKONING)],
  ["Four lords, 192×192, days 30 to 32", 36_000, 2400, () => lords(192, 4)],
  ["Ten lords, 320×320, the night of days 10 and 11", 10_800, 2400, () => lords(320, 10, RECKONING | NIGHTS)],
];

const only = process.argv[2] && Number(process.argv[2]);
if (!only || only === 1) console.log(`${cpus()[0].model}, Node ${process.version}\n\n| # | Scenario | Units | Mean | 95 % | Worst | Memory |\n|---|---|---|---|---|---|---|`);
for (const [i, [name, warm, ticks, make, begin]] of SCENARIOS.entries()) {
  if (only && only !== i + 1) continue;
  const simulation = await make();
  if (warm) simulation.step(warm);
  const units = new View(simulation.view(255, true)).units.count;
  const times = [];
  begin?.(simulation);
  for (let tick = 0; tick < ticks; tick++) {
    const start = performance.now();
    simulation.step(1);
    times.push(performance.now() - start);
  }
  const mean = times.reduce((sum, time) => sum + time, 0) / ticks;
  times.sort((a, b) => a - b);
  const ms = (value) => `${value.toFixed(2)} ms`;
  console.log(`| ${i + 1} | ${name} | ${units.toLocaleString("en")} | ${ms(mean)} | ${ms(times[Math.floor(ticks * 0.95)])} | ${ms(times.at(-1))} | ${(simulation.bytes / 2 ** 20).toFixed(0)} MB |`);
}
