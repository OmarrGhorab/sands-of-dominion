#!/usr/bin/env node
// Plays whole matches between computer players and says who wins and how long it takes. Findings are in docs/BALANCE.md.
// balance.mjs duel|mirror|ladder|free|grudge|arms [worlds] [last day] [only this temper] [--json file] [--ends land,riches,reckoning] [--with weather]. Needs build/sod.wasm.
//   duel    every temper against every other, from both sides of each world
//   mirror  every temper against itself, to see whether one seat is better than the other
//   ladder  each difficulty against the next lower one, for every temper
//   free    the six tempers in one match, everyone against everyone
//   grudge  a steward in the seat of a person against three tempers, who don't know him, hate him or trust him
//   arms    each kind of soldier against every other, for the same gold. Takes no arguments
import { readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { Worker, isMainThread, parentPort } from "node:worker_threads";
import { Simulation } from "../../client/src/simulation/module.ts";
import { Command, MapKind, Mechanic, PlayerRecord, UnitRecord, ViewHeaderRecord } from "../../client/src/generated/interface.ts";
import { DIFFICULTIES, GOODS, NOMADS, PERSONALITIES, UNITS } from "../../client/src/generated/data.ts";
import { BY_FORCE, modeBits } from "../../client/src/game/ends.ts";
import { edit, Edit } from "../../client/src/game/edit.ts";
import { MECHANICS, withMechanic } from "../../client/src/game/mechanics.ts";
import { View, records } from "../../client/src/game/view.ts";

const DAY = 1200, TILE = 1024, HUMAN = 1, COMPUTER = 2;
const TEMPERS = PERSONALITIES.filter((lord) => !NOMADS.includes(lord));
const MAPS = [MapKind.oasis, MapKind.riverValley, MapKind.desert, MapKind.mountainPass, MapKind.coast, MapKind.plains, MapKind.forest, MapKind.ruins];
const HARD = DIFFICULTIES.indexOf("hard"), REGENT = TEMPERS.indexOf("iron_regent");
/** Soldiers that fight on open ground. */
const ARMS = UNITS.filter((unit) => unit.damage >= 8 && unit.class !== "siege" && !unit.limit);
const PURSE = 1600;
/** What the rulers bring along about the person, as regard + 101. */
const FEELINGS = { off: undefined, strangers: 0, hatred: 1, trust: 191 };

/** What a unit costs with its arms at market price, where prices are for ten. */
const worth = (unit) => Object.entries(unit.cost).reduce((sum, [good, n]) => sum + (good === "gold" ? n : (n * GOODS.find((g) => g.key === good).price) / 10), 0);

/** One match to its end or to `last`, with the state of the realms every fifth day. */
async function play(wasm, { lords, map, seed, size, last, mode, feeling }) {
  const config = [size, seed, 0, map, lords.length, 100, 0, mode, ...lords.flatMap(([temper, difficulty], team) => [feeling && team === 0 ? HUMAN : COMPUTER, team, temper, difficulty])];
  if (feeling && feeling !== "off") config[7] |= Mechanic.grudges;
  // One word of memory for each of them.
  if (config[7] & Mechanic.grudges) config.push(...lords.map((_, team) => (feeling && team > 0 ? FEELINGS[feeling] : 0)));
  const world = await Simulation.create(wasm, config);
  if (feeling) world.command(0, [Command.autopilot, lords[0][0] + 1, lords[0][1], 0, 0, 0]);
  const book = [];
  let winner = 255, day = 1, places = [];
  while (day < last && winner === 255) {
    world.step(DAY);
    const view = new View(world.view(255, false));
    winner = ViewHeaderRecord.winnerTeam(view.words, 0);
    day = ViewHeaderRecord.day(view.words, 0);
    const realms = [...records(view.players)].slice(0, lords.length);
    places = realms.map((at) => PlayerRecord.place(view.words, at));
    if (day % 5 && winner === 255) continue;
    const armies = lords.map(() => ({}));
    for (const at of records(view.units)) {
      const army = armies[UnitRecord.owner(view.words, at)], kind = UNITS[UnitRecord.kind(view.words, at)];
      if (army && kind.class !== "civilian") army[kind.key] = (army[kind.key] ?? 0) + 1;
    }
    book.push({ day, realms: realms.map((at, p) => ({
      people: PlayerRecord.population(view.words, at), gold: PlayerRecord.goods(view.words, at)[0], kills: PlayerRecord.kills(view.words, at), losses: PlayerRecord.losses(view.words, at), army: armies[p],
    })) });
  }
  return { winner: winner < lords.length ? winner : -1, day, places, book };
}

/** Two kinds meet on bare sand for the same gold. Returns what is left of each purse, from 0 to 1. */
async function brawl(wasm, { pair }) {
  const size = 64, world = await Simulation.create(wasm, [size, 7, 0, MapKind.plains, 2, 100, 1, 1, 1, 0, 0, 2, 1, 1, 0, 2]);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) world.command(0, edit(Edit.tile, x | (y << 16), 2 << 8));
  const men = pair.map((kind) => Math.round(PURSE / worth(UNITS[kind])));
  pair.forEach((kind, side) => world.command(0, edit(Edit.units, kind | (side << 8) | (Math.min(100, men[side]) << 16), (side ? 42 : 20) | (32 << 16))));
  world.command(0, edit(Edit.play));
  const armies = () => {
    const view = new View(world.view(255, false)), ids = [[], []];
    for (const at of records(view.units)) if (UnitRecord.kind(view.words, at) === pair[UnitRecord.owner(view.words, at)]) ids[UnitRecord.owner(view.words, at)].push(UnitRecord.id(view.words, at));
    return ids;
  };
  armies().forEach((ids, side) => world.command(side, [Command.attackMove, (side ? 20 : 42) * TILE, 32 * TILE, 2, 0, ids.length, ...ids]));
  world.step(DAY * 1.5);
  return armies().map((ids, side) => ids.length / men[side]);
}

if (!isMainThread) {
  const wasm = new WebAssembly.Module(readFileSync(process.env.SOD_WASM ?? new URL("../../build/sod.wasm", import.meta.url)));
  parentPort.on("message", (match) => void (match.pair ? brawl : play)(wasm, match).then((result) => parentPort.postMessage({ match, result }), (error) => {
    // A trap in the simulation is a bug: name the match, so that it can be played again.
    console.error(JSON.stringify(match));
    throw error;
  }));
} else {
  const args = process.argv.slice(2), take = (name) => { const at = args.indexOf(name); return at < 0 ? undefined : args.splice(at, 2)[1]; };
  const file = take("--json"), ends = modeBits({ ...BY_FORCE, ...Object.fromEntries((take("--ends") ?? "").split(",").map((end) => [end, true])) });
  const mechanics = (take("--with") ?? "").split(",").filter(Boolean).reduce((all, key) => {
    if (!MECHANICS.includes(key)) throw new Error(`No such rule: ${key}. There are ${MECHANICS.join(", ")}`);
    return withMechanic(all, key, true);
  }, 0);
  const [mode = "duel", worlds = "1", last = "60", only] = args;
  const matches = [];
  const ids = TEMPERS.map((_, i) => i), wanted = (...lords) => !only || lords.some((i) => TEMPERS[i] === only);
  for (let world = 0; world < (mode === "arms" ? 0 : Number(worlds)); world++) {
    const add = (lords, size) => matches.push({ lords, map: MAPS[world % MAPS.length], seed: 101 + world * 17, size, last: Number(last), mode: ends | mechanics });
    if (mode === "duel") for (const a of ids) for (const b of ids) { if (a !== b && wanted(a, b)) add([[a, HARD], [b, HARD]], 128); }
    if (mode === "mirror") for (const a of ids) { if (wanted(a)) add([[a, HARD], [a, HARD]], 128); }
    if (mode === "ladder") for (const a of ids) for (let d = 1; d < DIFFICULTIES.length; d++) { if (wanted(a)) add(world % 2 ? [[a, d], [a, d - 1]] : [[a, d - 1], [a, d]], 128); }
    if (mode === "grudge") for (const rivals of [[0, 1, 2], [3, 4, 5]]) for (const feeling of Object.keys(FEELINGS)) { add([[REGENT, HARD], ...rivals.map((i) => [i, HARD])], 192); matches.at(-1).feeling = feeling; }
    if (mode === "free") add(ids.map((i) => [(i + world) % ids.length, HARD]), 224);
  }
  if (mode === "arms") ARMS.forEach((a, i) => { for (const b of ARMS.slice(i + 1)) matches.push({ pair: [UNITS.indexOf(a), UNITS.indexOf(b)] }); });
  const results = await playAll(matches);
  if (file) writeFileSync(file, JSON.stringify(results));
  ({ duel: reportDuels, mirror: summary, ladder: reportLadder, free: reportFree, grudge: reportGrudge, arms: reportArms })[mode](results);
}

async function playAll(matches) {
  const results = [], total = matches.length;
  await Promise.all(Array.from({ length: Math.min(availableParallelism(), total) }, () => new Promise((done, fail) => {
    const worker = new Worker(new URL(import.meta.url));
    const next = () => { const match = matches.shift(); if (match) worker.postMessage(match); else { void worker.terminate(); done(); } };
    worker.on("error", fail);
    worker.on("message", (made) => { results.push(made); next(); });
    next();
  })));
  return results;
}

function table(head, rows) {
  console.log([head, head.map(() => "---"), ...rows].map((row) => `| ${row.join(" | ")} |`).join("\n"));
}

function summary(results) {
  const days = results.filter(({ result }) => result.winner >= 0).map(({ result }) => result.day).sort((a, b) => a - b);
  console.log(`\n${results.length} matches, ${days.length} decided, half of those by day ${days[days.length >> 1] ?? "-"}. First seat won ${results.filter(({ result }) => result.winner === 0).length}, last seat ${results.filter(({ match, result }) => result.winner === match.lords.length - 1).length}.`);
}

/** Each row: how often this temper beat the one in the column, as won-open-lost. */
function reportDuels(results) {
  const score = TEMPERS.map(() => TEMPERS.map(() => [0, 0, 0]));
  for (const { match, result } of results) {
    const [a, b] = match.lords.map(([temper]) => temper), i = result.winner < 0 ? 1 : result.winner * 2;
    score[a][b][i]++;
    score[b][a][2 - i]++;
  }
  table(["", ...TEMPERS, "all", "won"], TEMPERS.map((name, a) => {
    const all = score[a].reduce((sum, one) => sum.map((n, i) => n + one[i]), [0, 0, 0]);
    return [name, ...score[a].map((one, b) => a === b ? "" : one.join("-")), all.join("-"), `${Math.round((all[0] + all[1] / 2) / (all[0] + all[1] + all[2]) * 100)} %`];
  }));
  summary(results);
}

function reportLadder(results) {
  table(["", ...DIFFICULTIES.slice(1).map((d, i) => `${d} over ${DIFFICULTIES[i]}`)], TEMPERS.map((name, temper) => [name, ...DIFFICULTIES.slice(1).map((_, i) => {
    const tally = [0, 0, 0];
    for (const { match, result } of results) {
      const better = match.lords.findIndex(([t, d]) => t === temper && d === i + 1), worse = match.lords.findIndex(([t, d]) => t === temper && d === i);
      if (better >= 0 && worse >= 0) tally[result.winner < 0 ? 1 : result.winner === better ? 0 : 2]++;
    }
    return tally.join("-");
  })]));
  summary(results);
}

/** A realm that still stands shares the first place with the others that do. */
function reportFree(results) {
  table(["", "wins", "mean place"], TEMPERS.map((name, temper) => {
    const places = results.map(({ match, result }) => result.places[match.lords.findIndex(([t]) => t === temper)] || 1);
    return [name, results.filter(({ match, result }) => match.lords[result.winner]?.[0] === temper).length, (places.reduce((a, b) => a + b, 0) / places.length).toFixed(1)];
  }));
  summary(results);
}

/** How the steward fares. Nobody hears the pleas: they run out. */
function reportGrudge(results) {
  table(["", "won", "open", "lost", "mean place", "half of the lost by day"], Object.keys(FEELINGS).map((feeling) => {
    const some = results.filter(({ match }) => match.feeling === feeling).map(({ result }) => result);
    const fell = some.filter(({ places }) => places[0] > 1).map(({ book }) => book.find(({ realms }) => realms[0].people === 0)?.day ?? 0).sort((a, b) => a - b);
    return [feeling, some.filter(({ winner }) => winner === 0).length, some.filter(({ places }) => places[0] === 0).length, fell.length, (some.reduce((sum, { places }) => sum + (places[0] || 1), 0) / some.length).toFixed(1), fell[fell.length >> 1] ?? "-"];
  }));
}

/** Each cell: what is left of the row's purse less what is left of the column's, in percent. */
function reportArms(results) {
  const left = new Map(results.flatMap(({ match: { pair: [a, b] }, result: [x, y] }) => [[`${a} ${b}`, x - y], [`${b} ${a}`, y - x]]));
  table(["for the same gold", ...ARMS.map((unit) => unit.key), "mean"], ARMS.map((a) => {
    const row = ARMS.map((b) => left.get(`${UNITS.indexOf(a)} ${UNITS.indexOf(b)}`));
    const known = row.filter((n) => n !== undefined);
    return [`${a.key} (${Math.round(worth(a))})`, ...row.map((n) => n === undefined ? "" : Math.round(n * 100)), Math.round(known.reduce((x, y) => x + y, 0) / known.length * 100)];
  }));
}
