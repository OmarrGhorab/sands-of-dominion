#!/usr/bin/env node
// Plays every mission, the tutorial and survival from beginning to end and fails if one cannot be won. A steward sits in
// the person's seat, and what the mission asks for is built or saved on top. He is of normal skill, and hard in the last
// mission, which is meant for somebody who has played the others.
// missions.mjs [mission id] [--idle]. Idle shows what happens to somebody who does nothing. Needs build/sod.wasm.
import { readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { Worker, isMainThread, parentPort } from "node:worker_threads";
import { MISSIONS } from "../../client/src/campaign/missions.ts";
import { BUILDINGS, DIFFICULTIES, GOODS, PERSONALITIES, UNITS } from "../../client/src/generated/data.ts";
import { BuildingRecord, Command, OBJECTIVES, PlayerRecord, Relation, UnitRecord, ViewHeaderRecord } from "../../client/src/generated/interface.ts";
import { Edit } from "../../client/src/game/edit.ts";
import { View, records } from "../../client/src/game/view.ts";
import { Simulation } from "../../client/src/simulation/module.ts";
import { configWords, tutorialSetup } from "../../client/src/ui/screens/skirmish.ts";

const DAY = 1200, TILE = 1024, LAST = 90;
const good = (key) => GOODS.findIndex((def) => def.key === key), building = (key) => BUILDINGS.findIndex((def) => def.key === key);
const lord = (key) => PERSONALITIES.indexOf(key), level = (key) => DIFFICULTIES.indexOf(key);
const FOODS = GOODS.flatMap((def, i) => (def.food ? [i] : []));

const survival = { ...tutorialSetup(), seed: "7", startGoods: 100, opponents: [{ personality: lord("raiders"), difficulty: level("normal"), team: 1 }] };
const PLAYS = [
  ...MISSIONS.map(({ id, start }) => ({ id, start })),
  { id: "tutorial", start: { config: configWords({ ...tutorialSetup(), seed: "7" }), setup: [] } },
  { id: "survival", start: { config: configWords(survival), setup: [] } },
];

/** What the mission asks, read back from the commands that set it up. */
const goalsOf = (start) => (start.setup ?? []).filter((words) => words[1] === Edit.objective).map(([, , kind, what, amount]) => ({ kind: OBJECTIVES[kind], what, amount }));

async function play(wasm, { id, start, idle }) {
  const world = await Simulation.create(wasm, start.config);
  for (const words of start.setup ?? []) { const code = world.command(0, words); if (code) throw new Error(`${id}: the setup was refused with ${code}`); }
  const goals = goalsOf(start), log = [];
  const ask = (...words) => world.command(0, [...words, ...Array(6 - words.length).fill(0)]);
  if (!idle) ask(Command.autopilot, lord("iron_regent") + 1, level(id === "throne" ? "hard" : "normal"));
  for (let t = 0; t < LAST * DAY; t += DAY / 4) {
    world.step(DAY / 4);
    const view = new View(world.view(0, false)), w = view.words, me = view.players.start, day = ViewHeaderRecord.day(w, 0);
    const winner = ViewHeaderRecord.winnerTeam(w, 0);
    if (winner !== 255) return { id, won: winner === 0, day, log };
    if (!PlayerRecord.alive(w, me)) return { id, won: false, day, log };
    const goods = PlayerRecord.goods(w, me), met = PlayerRecord.objectives(w, me);
    if (t % DAY === 0) log.push(`day ${day}: ${PlayerRecord.population(w, me)} people, army ${PlayerRecord.army(w, me)}, gold ${goods[0]}, rivals ${[...records(view.players)].slice(1).filter((at) => PlayerRecord.controller(w, at) && PlayerRecord.alive(w, at)).length}, mood ${PlayerRecord.happiness(w, me)}, goals ${goals.map((_, i) => met >> i & 1).join("")}`);
    if (idle) continue;
    goals.forEach((goal, i) => { if (!(met >> i & 1)) pursue(world, view, ask, goal, goods, PlayerRecord.army(w, me), day); });
  }
  return { id, won: false, day: LAST, log };
}

/** One step towards a goal that a steward does not see. */
function pursue(world, view, ask, goal, goods, army, day) {
  const w = view.words, mine = [...records(view.buildings)].filter((at) => BuildingRecord.owner(w, at) === 0);
  if (goal.kind === "own_buildings") {
    if (mine.filter((at) => BuildingRecord.kind(w, at) === goal.what).length >= goal.amount) return;
    const keep = mine.find((at) => BUILDINGS[BuildingRecord.kind(w, at)].key === "keep"), cx = BuildingRecord.x(w, keep) + 3, cy = BuildingRecord.y(w, keep) + 3;
    for (let r = 6; r < 34; r++) for (let x = -r; x <= r; x++) for (let y = -r; y <= r; y += Math.abs(x) === r ? 1 : 2 * r) {
      if (world.checkBuild(0, goal.what, cx + x, cy + y, 0) === 0) { ask(Command.build, goal.what, cx + x, cy + y); return; }
    }
  } else if (goal.kind === "stock_good" && goal.what === good("gold") && day >= 12) {
    // Save instead of spending: the steward goes, the market stays busy, and the army meets whoever comes near.
    ask(Command.autopilot, 0);
    ask(Command.setTax, 3);
    for (let g = 1; g < GOODS.length; g++) { const spare = goods[g] - (FOODS.includes(g) ? 60 : 30); if (spare > 20 && GOODS[g].key !== "water") ask(Command.trade, g, -Math.min(50, spare)); }
    const barracks = mine.find((at) => BUILDINGS[BuildingRecord.kind(w, at)].key === "barracks");
    if (army < 26 && barracks !== undefined && goods[0] > 100) {
      if (goods[good("spears")] < 4) ask(Command.trade, good("spears"), 4);
      ask(Command.recruit, BuildingRecord.id(w, barracks), UNITS.findIndex((def) => def.key === "spearman"), 3);
    }
    defend(world, view);
  }
}

function defend(world, view) {
  const w = view.words, realms = [...records(view.players)], soldiers = [], keep = [...records(view.buildings)].find((at) => BuildingRecord.owner(w, at) === 0 && BUILDINGS[BuildingRecord.kind(w, at)].key === "keep");
  let foe;
  for (const at of records(view.units)) {
    if (UNITS[UnitRecord.kind(w, at)].class === "civilian") continue;
    const x = UnitRecord.x(w, at), y = UnitRecord.y(w, at), lord = realms[UnitRecord.owner(w, at)];
    if (UnitRecord.owner(w, at) === 0) soldiers.push(UnitRecord.id(w, at));
    else if (lord !== undefined && PlayerRecord.relation(w, lord) === Relation.war && Math.hypot(x / TILE - BuildingRecord.x(w, keep), y / TILE - BuildingRecord.y(w, keep)) < 26) foe = [x, y];
  }
  if (foe && soldiers.length) world.command(0, [Command.attackMove, ...foe, 0, 0, soldiers.length, ...soldiers]);
}

if (!isMainThread) {
  const wasm = new WebAssembly.Module(readFileSync(process.env.SOD_WASM ?? new URL("../../build/sod.wasm", import.meta.url)));
  parentPort.on("message", (one) => void play(wasm, one).then((made) => parentPort.postMessage(made), (error) => { throw error; }));
} else {
  const args = process.argv.slice(2), idle = args.includes("--idle"), only = args.find((arg) => !arg.startsWith("--"));
  const plays = PLAYS.filter(({ id }) => !only || id === only).map((one) => ({ ...one, idle })), made = [];
  await Promise.all(Array.from({ length: Math.min(availableParallelism(), plays.length) }, () => new Promise((done, fail) => {
    const worker = new Worker(new URL(import.meta.url));
    const next = () => { const one = plays.shift(); if (one) worker.postMessage(one); else { void worker.terminate(); done(); } };
    worker.on("error", fail);
    worker.on("message", (result) => { made.push(result); next(); });
    next();
  })));
  for (const { id } of PLAYS) {
    const result = made.find((one) => one.id === id);
    if (!result) continue;
    console.log(`${result.won ? "won " : "LOST"} ${id}, day ${result.day}`);
    if (only || (!result.won && !idle)) console.log(result.log.map((line) => `     ${line}`).join("\n"));
  }
  if (!idle && made.some(({ won }) => !won)) process.exitCode = 1;
}
