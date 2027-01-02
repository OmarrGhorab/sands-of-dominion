#!/usr/bin/env node
// Makes the castles of data/conquest.json and writes them to data/conquest-castles.json: a lord builds a town, alone on his
// own land, and then it gets walls after one of the plans below. Run it again when maps, buildings or the way lords build
// change. Needs build/sod.wasm. grow-castles.mjs [region]
import { readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { Worker, isMainThread, parentPort } from "node:worker_threads";
import { edit, Edit } from "../../client/src/game/edit.ts";
import { Simulation } from "../../client/src/simulation/module.ts";
import { BUILDINGS, DIFFICULTIES, PERSONALITIES } from "../../client/src/generated/data.ts";
import { CastleBuildingRecord, CastleHeaderRecord, Controller, MapKind } from "../../client/src/generated/interface.ts";

const DAY = 1200, SIZE = 128, WEALTH = 400;
const EDITABLE = 1, SIEGE = 1024, RESTORED = 512;
const root = new URL("../../", import.meta.url);
const file = new URL("data/conquest-castles.json", root);
const camel = (key) => key.replace(/_(\w)/g, (_, c) => c.toUpperCase());
const KIND = Object.fromEntries(BUILDINGS.map(({ key }, kind) => [key, kind]));
const DEFENCES = new Set(["wall", "tower", "gate", "stairs"]);

// ── Plans ──────────────────────────────────────────────────────────────────────────────────────
// Places are tiles from the middle of the keep. Lords leave five tiles free around ring 12, and a lane for the gates in the
// north and south.
const SIDES = [-1, 1];
/** A square of walls. */
const square = (r, wall) => Array.from({ length: 2 * r + 1 }, (_, i) => i - r).flatMap((i) => [[wall, i, -r], [wall, i, r], [wall, -r, i], [wall, r, i]]);
/** A square without its corners. Diagonals go in steps, so that nobody slips through. */
const octagon = (r, half, wall) => [
  ...Array.from({ length: 2 * half + 1 }, (_, i) => i - half).flatMap((i) => [[wall, i, -r], [wall, i, r], [wall, -r, i], [wall, r, i]]),
  ...SIDES.flatMap((x) => SIDES.flatMap((y) => Array.from({ length: r - half }, (_, i) => [[wall, x * (half + i), y * (r - i)], [wall, x * (half + i + 1), y * (r - i)]]).flat())),
];
const gates = (r) => SIDES.map((y) => ["gatehouse", 0, y * r]);
const corners = (x, y, tower) => SIDES.flatMap((a) => SIDES.map((b) => [tower, a * x, b * y]));
/** Ways up, on the inside and on both sides of each gate. */
const stairs = (r, x = 4) => corners(x, r - 1, "stairs");
const PLANS = {
  town: [["gatehouse", 0, 12], ...corners(12, 12, "watchtower"), ...square(12, "palisade").filter(([, x, y]) => !(y === -12 && Math.abs(x) < 3))],
  ring: [...gates(12), ...corners(12, 12, "round_tower"), ...stairs(12), ...square(12, "sandstone_wall")],
  bastions: [...gates(12), ...corners(12, 12, "round_tower"), ...corners(6, 12, "square_tower"), ...corners(12, 4, "square_tower"), ...stairs(12, 3), ...square(12, "sandstone_wall")],
  octagon: [...gates(12), ...corners(12, 6, "round_tower"), ...corners(6, 12, "round_tower"), ...stairs(12, 3), ...octagon(12, 6, "sandstone_wall")],
  double: [...gates(14), ...gates(10), ...corners(14, 14, "round_tower"), ...SIDES.map((x) => ["round_tower", x * 14, 0]), ...corners(10, 10, "square_tower"), ...stairs(14), ...stairs(10), ...square(14, "sandstone_wall"), ...square(10, "reinforced_wall")],
  citadel: [...gates(12), ...corners(12, 12, "great_tower"), ...corners(4, 12, "round_tower"), ...SIDES.map((x) => ["great_tower", x * 12, 0]), ...stairs(12, 7), ...square(12, "reinforced_wall")],
};

/** The pieces of a player's castle: [kind, x, y, rotation]. */
function read(world, player) {
  const words = world.castle(player);
  return Array.from({ length: CastleHeaderRecord.buildings(words, 0) }, (_, i) => {
    const at = CastleHeaderRecord.words + i * CastleBuildingRecord.words;
    return [CastleBuildingRecord.kind(words, at), CastleBuildingRecord.x(words, at), CastleBuildingRecord.y(words, at), CastleBuildingRecord.rotation(words, at)];
  });
}

/** Like every battle there: two seats, the castle in the first. The other stays empty, and the army comes from there. */
async function grow({ map, seed, grown }) {
  const wasm = new WebAssembly.Module(readFileSync(new URL("build/sod.wasm", root)));
  const config = (mode) => [SIZE, seed, 0, MapKind[camel(map)], 2, WEALTH, 0, mode, Controller.computer, 0, PERSONALITIES.indexOf(grown.lord), DIFFICULTIES.indexOf("legendary"), Controller.none, 1, 0, 0];
  const world = await Simulation.create(wasm, config(0));
  world.step(grown.days * DAY);
  const town = read(world, 0).filter(([kind]) => !DEFENCES.has(BUILDINGS[kind].role) || BUILDINGS[kind].key === "watchtower");
  const [, keepX, keepY] = town.find(([kind]) => kind === KIND.keep);
  const walls = PLANS[grown.walls].map(([key, dx, dy]) => { const [wide, deep] = BUILDINGS[KIND[key]].size; return [KIND[key], keepX + 3 + dx - (wide >> 1), keepY + 3 + dy - (deep >> 1), 0]; });
  const land = await Simulation.create(wasm, config(EDITABLE | SIEGE));
  // What doesn't fit is left out: walls in water, and houses in the way of the walls.
  for (const [kind, x, y, rotation] of [...town.filter(([kind]) => kind === KIND.keep), ...walls, ...town.filter(([kind]) => kind !== KIND.keep)]) land.command(0, edit(Edit.building, kind | (rotation << 16), x | (y << 16), RESTORED));
  const pieces = {};
  for (const [kind, ...place] of read(land, 0)) (pieces[BUILDINGS[kind].key] ??= []).push(place);
  return pieces;
}

if (!isMainThread) parentPort.on("message", (region) => void grow(region).then((pieces) => parentPort.postMessage([region.key, pieces]), (error) => { throw error; }));
else {
  const only = process.argv[2], { regions } = JSON.parse(readFileSync(new URL("data/conquest.json", root), "utf8"));
  const todo = regions.filter(({ key }) => !only || key === only), made = new Map(only ? Object.entries(JSON.parse(readFileSync(file, "utf8"))) : []);
  await Promise.all(Array.from({ length: Math.min(availableParallelism(), todo.length) }, () => new Promise((done, fail) => {
    const worker = new Worker(new URL(import.meta.url));
    const next = () => { const region = todo.shift(); if (region) worker.postMessage(region); else { void worker.terminate(); done(); } };
    worker.on("error", fail);
    worker.on("message", ([key, pieces]) => { made.set(key, pieces); console.log(`${key}: ${Object.values(pieces).flat().length} buildings, ${Object.entries(pieces).filter(([kind]) => DEFENCES.has(BUILDINGS[KIND[kind]].role)).map(([kind, places]) => `${places.length} ${kind}`).join(", ")}`); next(); });
    next();
  })));
  writeFileSync(file, `{\n${regions.map(({ key }) => `  "${key}": {\n${Object.entries(made.get(key)).map(([kind, places]) => `    "${kind}": ${JSON.stringify(places)}`).join(",\n")}\n  }`).join(",\n")}\n}\n`);
}
