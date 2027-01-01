import { expect, test } from "vitest";
import { begin } from "../game/edit";
import { View } from "../game/view";
import type { GameLink } from "../game/contract";
import { BUILDINGS, UNITS } from "../generated/data";
import { Controller, Feature, Reject, Terrain, ViewHeaderRecord } from "../generated/interface";
import { MatchModel } from "../input/model";
import { commands } from "../input/orders";
import { Simulation } from "../simulation/module";
import { readFileSync } from "node:fs";
import { brushTiles, EditSession } from "./session";

const OBSERVER = 255;
const wasm = readFileSync(new URL("../../../build/sod.wasm", import.meta.url));
const kind = (key: string): number => BUILDINGS.findIndex((def) => def.key === key);

/** The editor on the real engine, without a worker in between. */
async function open() {
  const sim = await Simulation.create(wasm, [96, 7, 0, 5, 2, 100, 0, 1, Controller.human, 0, 0, 2, Controller.computer, 1, 0, 2]);
  let listener: (view: View) => void = () => undefined;
  const link: GameLink = {
    onView: (next) => { listener = next; return () => undefined; },
    send: async (words) => sim.command(0, words), inspect: async () => undefined,
    checkBuild: async (k, x, y, r) => sim.checkBuild(OBSERVER, k, x, y, r), close: () => undefined,
  };
  const model = new MatchModel(link);
  const look = async (): Promise<void> => { await new Promise((done) => setTimeout(done)); listener(new View(sim.view(OBSERVER, true))); };
  await look();
  return { sim, model, look, session: new EditSession(link, () => model) };
}

test("a brush is round and stays on the map", () => {
  expect(brushTiles({ x: 5, y: 5 }, 1, 96)).toEqual([{ x: 5, y: 5 }]);
  expect(brushTiles({ x: 5, y: 5 }, 3, 96)).toHaveLength(9 - 4);
  expect(brushTiles({ x: 0, y: 0 }, 3, 96).every(({ x, y }) => x >= 0 && y >= 0)).toBe(true);
});

test("painting changes the ground, and undo brings every tile back", async () => {
  const { model, look, session } = await open();
  const before = { terrain: model.terrain.slice(), height: model.height.slice(), feature: model.feature.slice() };
  session.begin();
  for (let x = 10; x < 16; x++) session.paint({ kind: "terrain", terrain: Terrain.water }, { x, y: 12 }, 5);
  session.end();
  await look();
  expect(model.terrain[12 * 96 + 12]).toBe(Terrain.water);
  expect(model.height[12 * 96 + 12]).toBe(0);
  session.begin();
  session.paint({ kind: "feature", feature: Feature.palm }, { x: 30, y: 12 }, 9);
  session.end();
  await look();
  expect(session.canUndo.value).toBe(true);
  session.undo();
  session.undo();
  await look();
  expect(model.terrain).toEqual(before.terrain);
  expect(model.height).toEqual(before.height);
  expect(model.feature).toEqual(before.feature);
  expect(session.canUndo.value).toBe(false);
});

test("buildings and people are placed, erased and brought back", async () => {
  const { model, look, session } = await open();
  session.begin();
  session.paint({ kind: "terrain", terrain: Terrain.sand }, { x: 48, y: 48 }, 15);
  session.end();
  session.begin();
  session.paint({ kind: "feature", feature: Feature.none }, { x: 48, y: 48 }, 15);
  session.end();
  session.owner.value = 1;
  const count = () => model.buildings((k, owner) => k === kind("house") && owner === 1).length;
  const houses = count();
  expect(await session.checkBuild(kind("house"), 48, 48, 0)).toBe(Reject.ok);
  expect(await session.send(commands.build(kind("house"), 48, 48, 0))).toBe(Reject.ok);
  await look();
  expect(count()).toBe(houses + 1);
  expect(await session.send(commands.build(kind("house"), 48, 48, 0))).toBe(Reject.occupied);
  session.begin();
  session.paint({ kind: "erase" }, { x: 48, y: 48 }, 1);
  session.end();
  await look();
  expect(count()).toBe(houses);
  session.undo();
  await look();
  expect(count()).toBe(houses + 1);

  const spears = UNITS.findIndex((def) => def.key === "spearman");
  const army = () => model.units((k, owner) => k === spears && owner === 1).length;
  const soldiers = army();
  session.begin();
  session.paint({ kind: "units", unit: spears, count: 10 }, { x: 44, y: 44 }, 1);
  session.end();
  await look();
  expect(army()).toBe(soldiers + 10);
  session.undo();
  await look();
  expect(army()).toBe(soldiers);
});

test("a saved map opens again and plays with its rules", async () => {
  const { sim } = await open();
  const copy = await Simulation.load(wasm, sim.save());
  expect(copy.command(0, commands.surrender())).toBe(Reject.notAvailable);
  for (const words of begin({ goals: [{ kind: "survive_until_day", what: 0, amount: 1 }], peace: [1] })) expect(copy.command(0, words)).toBe(Reject.ok);
  copy.step(40);
  const view = new View(copy.view(OBSERVER, true));
  expect(view.tick).toBe(40);
  expect(ViewHeaderRecord.winnerTeam(view.words, 0)).toBe(0);
});
