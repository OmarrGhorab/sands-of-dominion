#!/usr/bin/env node
// Lets computer armies attack the castles of the lords, from every side, and says which fall and when. Needs build/sod.wasm.
// siege.mjs [--castle key] [--army key] [--sides n] [--json file] [--check]
//   --check  fails unless every ready army can take the first castle, and the last one holds out against some
import { readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { Worker, isMainThread, parentPort } from "node:worker_threads";
import { armyEdits, castleEdits, challengeWords, readyArmy } from "../../client/src/challenge/castle.ts";
import { Edit, edit } from "../../client/src/game/edit.ts";
import { View, records } from "../../client/src/game/view.ts";
import { LORD_CASTLES } from "../../client/src/generated/castles.ts";
import { ARMIES, BUILDINGS, CASTLE_PRICES, CHALLENGE, GARRISON_PRICES, UNITS } from "../../client/src/generated/data.ts";
import { PlayerRecord, TICKS_PER_SECOND, ViewHeaderRecord } from "../../client/src/generated/interface.ts";
import { Simulation } from "../../client/src/simulation/module.ts";

const COMPUTER = 2, NOBODY = 255, STEP = TICKS_PER_SECOND * 5;

async function attack(wasm, { castle, army, side }) {
  const plan = LORD_CASTLES.find((one) => one.key === castle);
  const world = await Simulation.create(wasm, challengeWords(plan.land, COMPUTER));
  for (const words of [...castleEdits(plan), ...armyEdits(readyArmy(army, side)), edit(Edit.play)]) {
    const reason = world.command(0, words);
    if (reason !== 0) throw new Error(`${castle}, ${army}: refused ${reason}: ${words.join(" ")}`);
  }
  let winner = NOBODY, tick = 0, realms = [];
  while (winner === NOBODY) {
    world.step(STEP);
    const view = new View(world.view(NOBODY, false));
    winner = ViewHeaderRecord.winnerTeam(view.words, 0);
    tick = view.tick;
    realms = [...records(view.players)].map((at) => ({ men: PlayerRecord.army(view.words, at), lost: PlayerRecord.losses(view.words, at) }));
  }
  return { fell: winner === 0, seconds: tick / TICKS_PER_SECOND, attackers: realms[0], garrison: realms[1] };
}

if (!isMainThread) {
  const wasm = new WebAssembly.Module(readFileSync(process.env.SOD_WASM ?? new URL("../../build/sod.wasm", import.meta.url)));
  parentPort.on("message", (match) => void attack(wasm, match).then((result) => parentPort.postMessage({ match, result })));
} else {
  const option = (name) => { const at = process.argv.indexOf(`--${name}`); return at < 0 ? undefined : process.argv[at + 1]; };
  const sides = Number(option("sides") ?? 4);
  const jobs = LORD_CASTLES.filter(({ key }) => (option("castle") ?? key) === key).flatMap(({ key: castle }) => ARMIES.filter(({ key }) => (option("army") ?? key) === key).flatMap(({ key: army }) => Array.from({ length: sides }, (_, side) => ({ castle, army, side }))));
  const done = [];
  const queue = [...jobs];
  await Promise.all(Array.from({ length: Math.min(availableParallelism(), jobs.length) }, () => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url));
    const next = () => { const job = queue.shift(); if (job) worker.postMessage(job); else void worker.terminate().then(resolve); };
    worker.on("message", (one) => { done.push(one); next(); });
    worker.on("error", reject);
    next();
  })));
  const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;
  for (const { castle, army } of jobs.filter(({ side }) => side === 0)) {
    const runs = done.filter(({ match }) => match.castle === castle && match.army === army).sort((a, b) => a.match.side - b.match.side);
    console.log(`${castle.padEnd(12)} ${army.padEnd(8)} ${runs.map(({ result }) => `${result.fell ? `falls ${clock(result.seconds)}` : "stands    "} (army ${result.attackers.men}/${result.attackers.men + result.attackers.lost}, garrison ${result.garrison.men}/${result.garrison.men + result.garrison.lost})`).join("  ")}`);
  }
  const spent = ({ buildings, men }) => [...buildings.map(([kind]) => CASTLE_PRICES.get(BUILDINGS[kind].key)), ...men.map(([kind]) => GARRISON_PRICES.get(UNITS[kind].key))].reduce((sum, price) => sum + price, 0);
  console.log(LORD_CASTLES.map((castle) => `${castle.key} costs ${spent(castle)}`).join(", ") + ` of ${CHALLENGE.castleGold} gold.`);
  console.log(`${done.filter(({ result }) => result.fell).length} of ${done.length} attacks took the castle. ${CHALLENGE.days} days each.`);
  if (option("json")) writeFileSync(option("json"), JSON.stringify(done, null, 1));
  if (process.argv.includes("--check")) {
    const fell = (castle) => done.filter(({ match }) => match.castle === castle.key).map(({ result }) => result.fell);
    if (!fell(LORD_CASTLES[0]).every(Boolean) || fell(LORD_CASTLES.at(-1)).every(Boolean)) { console.error("The first castle must fall to everybody, and the last one must not."); process.exit(1); }
  }
}
