#!/usr/bin/env node
// Plays matches with grudges and tells what the rulers said and did to the person, whose seat a steward keeps.
// story.mjs [rulers, e.g. falcon,architect] [matches] [difficulty] [spare|refuse] [last day]. Each match hands its memories to the next. Needs build/sod.wasm.
import { readFileSync } from "node:fs";
import { Simulation } from "../../client/src/simulation/module.ts";
import { Command, Diplomacy, EventKind, EventRecord, MapKind, MAX_PLAYERS, Mechanic, MemoryRecord, PlayerRecord, Saying, ViewHeaderRecord } from "../../client/src/generated/interface.ts";
import { DIFFICULTIES, PERSONALITIES } from "../../client/src/generated/data.ts";
import { View, records } from "../../client/src/game/view.ts";

const DAY = 1200, NEUTRAL = 255;
const [who = "falcon,architect,scorpion", matches = "3", level = "normal", mercy = "refuse", last = "50"] = process.argv.slice(2);
const wasm = new WebAssembly.Module(readFileSync(process.env.SOD_WASM ?? new URL("../../build/sod.wasm", import.meta.url)));
const rulers = who.split(",").map((key) => PERSONALITIES.indexOf(key)), difficulty = DIFFICULTIES.indexOf(level);
const word = (names, value) => Object.entries(names).find(([, one]) => one === value)?.[0];
const nameOf = (p) => (p === 0 ? "YOU" : p < MAX_PLAYERS ? PERSONALITIES[rulers[p - 1]] : "nobody");
const told = (memory) => `${MemoryRecord.regard([memory], 0) - 101} (${word({ none: 0, crushed: 1, triumphed: 2, spared: 3, refused: 4, betrayed: 5, deceived: 6, helped: 7 }, MemoryRecord.deed([memory], 0))}, fell ${MemoryRecord.falls([memory], 0)}, won ${MemoryRecord.triumphs([memory], 0)})`;

let memories = rulers.map(() => 0);
for (let match = 0; match < Number(matches); match++) {
  const size = rulers.length > 3 ? 192 : 128;
  const world = await Simulation.create(wasm, [size, 31 + match, 0, MapKind.riverValley, rulers.length + 1, 100, 0, Mechanic.grudges, 1, 0, 0, 2, ...rulers.flatMap((one, i) => [2, i + 1, one, difficulty]), 0, ...memories]);
  world.command(0, [Command.autopilot, PERSONALITIES.indexOf("iron_regent") + 1, DIFFICULTIES.indexOf("hard"), 0, 0, 0]);
  console.log(`\n── Match ${match + 1}`);
  let winner = NEUTRAL;
  for (let t = 0; t < Number(last) * DAY && winner === NEUTRAL; t += 20) {
    world.step(20);
    const view = new View(world.view(0, false)), { words } = view;
    winner = ViewHeaderRecord.winnerTeam(words, 0);
    const say = (text) => console.log(`day ${String(1 + t / DAY).slice(0, 4)}: ${text}`);
    for (const at of records(view.events)) {
      const kind = EventRecord.kind(words, at), player = EventRecord.player(words, at), a = EventRecord.a(words, at), b = EventRecord.b(words, at);
      if (kind === EventKind.saying) say(`  ${nameOf(a)}: ${word(Saying, b)}`);
      if (kind === EventKind.betrayal) say(`${nameOf(player)} breaks the treaty with ${nameOf(a)}`);
      if (kind === EventKind.diplomacyChanged && player === 0) say(`relation with ${nameOf(a)} is now ${["war", "ceasefire", "peace", "alliance"][b]}`);
      if (kind === EventKind.diplomacyOffer && player === 0) say(`${nameOf(a)} offers ${word(Diplomacy, b)}`);
      if (kind === EventKind.playerDefeated) say(`${nameOf(player)} falls to ${nameOf(a)}`);
    }
    for (const at of records(view.players)) {
      const id = PlayerRecord.id(words, at);
      if (id) memories[id - 1] = PlayerRecord.memory(words, at);
      if (PlayerRecord.offer(words, at) === Diplomacy.begMercy) world.command(0, [Command.diplomacy, id, mercy === "spare" ? Diplomacy.accept : Diplomacy.reject, 0, 0, 0]);
    }
  }
  console.log(`won by ${winner === NEUTRAL ? "nobody yet" : nameOf(winner)}. Remembered: ${memories.map((one, i) => `${nameOf(i + 1)} ${told(one)}`).join("; ")}`);
}
