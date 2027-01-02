#!/usr/bin/env node
// Plays the war for Arabia many times without fighting a battle, to see how long it takes and how hard it is. A simple
// steward sits on the person's side: he repairs, recruits, and attacks whoever he is sure to beat.
// conquest.mjs [wars per difficulty] [--map]. Needs build/sod.wasm. Fails if
// the steward loses a beginner's war.
import { readFileSync } from "node:fs";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { War } from "../../client/src/conquest/war.ts";
import { DIFFICULTIES, UNITS } from "../../client/src/generated/data.ts";
import { ConquestOrder, ConquestOutcome } from "../../client/src/generated/interface.ts";
import { REGIONS } from "../../client/src/generated/conquest.ts";

const wasm = new WebAssembly.Module(readFileSync(new URL("../../build/sod.wasm", import.meta.url)));
const WARS = Number(process.argv[2] ?? 6), LAST = 60;
const near = REGIONS.map((def) => def.near.map((key) => REGIONS.findIndex((other) => other.key === key)));
const unit = (key) => UNITS.findIndex((def) => def.key === key);
const sum = (force) => force.reduce((a, b) => a + b, 0);

/** The steward's turn. `needed` is the odds he wants before he attacks. */
function steward(war, needed, count) {
  for (let fights = 0; fights < 6; fights++) {
    const now = war.view();
    if (now.outcome !== ConquestOutcome.open) return;
    const mine = now.regions.flatMap((r, i) => (r.owner === 0 ? [i] : []));
    for (const i of mine) if (now.regions[i].repairGold > 0) war.command(ConquestOrder.repair, i);
    const edge = mine.filter((i) => near[i].some((n) => now.regions[n].owner !== 0));
    // The best odds from any castle.
    let best;
    for (const i of edge) for (const to of near[i]) {
      const r = war.view().regions[i];
      if (now.regions[to].owner === 0 || sum(r.ready) < 6) continue;
      const force = r.ready.map((n) => Math.floor(n * 0.9));
      if (war.march(i, to, force) !== 0) continue;
      const odds = war.view().march.odds;
      war.command(ConquestOrder.callOff);
      if (odds >= needed && odds > (best?.odds ?? 0)) best = { i, to, odds, force };
    }
    if (best) { war.march(best.i, best.to, best.force); war.command(ConquestOrder.delegate); count.attacks++; continue; }
    // Nobody to beat today: recruit at the edge, and bring up those who stand behind it.
    const weakest = [...edge].sort((a, b) => now.regions[a].power - now.regions[b].power);
    const wanted = ["swordsman", "archer", "catapult", "spearman", "militia"].map(unit);
    for (const i of weakest) for (const kind of wanted) for (let k = 0; k < (UNITS[kind].key === "catapult" ? 1 : 5); k++) {
      const v = war.view();
      if (v.gold - v.prices[kind] < 120) break;
      war.command(ConquestOrder.recruit, i, kind, 1);
    }
    for (const i of mine) if (!edge.includes(i)) {
      const ready = war.view().regions[i].ready, to = near[i].find((n) => edge.includes(n)) ?? near[i][0];
      if (sum(ready) > 0) war.march(i, to, ready);
    }
    return;
  }
}

async function play(seed, difficulty) {
  const war = await War.create(wasm, seed, difficulty, [0, 0, 0, 0, 0, 0]), count = { attacks: 0, attacked: 0, lost: 0 }, held = [];
  for (;;) {
    steward(war, 130 - Math.min(45, war.view().gold / 60), count);
    war.command(ConquestOrder.endTurn);
    while (war.view().march) { const to = war.view().march.to; count.attacked++; war.command(ConquestOrder.delegate); if (war.view().regions[to].owner !== 0) count.lost++; }
    const now = war.view();
    held.push(now.held);
    if (now.outcome !== ConquestOutcome.open || now.turn > LAST) return { now, count, held };
  }
}

async function report(d) {
  const wars = [], lines = [];
  for (let seed = 1; seed <= WARS; seed++) wars.push(await play(seed * 7919, d));
  const won = wars.filter((w) => w.now.outcome === ConquestOutcome.won).length, lost = wars.filter((w) => w.now.outcome === ConquestOutcome.lost).length;
  const mean = (read) => Math.round(wars.reduce((a, w) => a + read(w), 0) / wars.length);
  lines.push(`${DIFFICULTIES[d].padEnd(10)} won ${won} of ${WARS}, lost ${lost}, turns ${mean((w) => w.now.turn)}, attacks ${mean((w) => w.count.attacks)}, attacked ${mean((w) => w.count.attacked)}, castles lost ${mean((w) => w.count.lost)}, lords left ${mean((w) => w.now.realms.slice(1).filter((r) => r.regions > 0).length)}`);
  if (process.argv.includes("--map")) for (const w of wars) lines.push(`  held ${w.held.join(" ")} | lords ${w.now.realms.slice(1).map((r) => `${r.regions}/${r.power}`).join(" ")} | gold ${w.now.gold}`);
  return { text: lines.join("\n"), ok: d !== 0 || won === WARS };
}

if (!isMainThread) parentPort.postMessage(await report(workerData));
else {
  const reports = await Promise.all(DIFFICULTIES.map((_, d) => new Promise((done, fail) => new Worker(new URL(import.meta.url), { workerData: d, argv: process.argv.slice(2) }).once("message", done).once("error", fail))));
  for (const { text } of reports) console.log(text);
  if (!reports.every(({ ok }) => ok)) { console.error("A beginner's war was not won"); process.exit(1); }
}
