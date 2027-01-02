import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";
import { Edit, edit } from "../game/edit";
import { records, View } from "../game/view";
import { LORD_CASTLES } from "../generated/castles";
import { ARMIES, BUILDINGS, UNITS } from "../generated/data";
import { Reject, UnitRecord, ViewHeaderRecord } from "../generated/interface";
import { Simulation } from "../simulation/module";
import { ARMY_SEAT, armyEdits, buildingEdit, castleEdits, challengeWords, marshal, readyArmy, type Castle } from "./castle";

const wasm = new WebAssembly.Module(await readFile(new URL("../../../build/sod.wasm", import.meta.url)));
const lay = async (castle: Castle, edits: number[][]): Promise<{ world: Simulation; reasons: number[] }> => {
  const world = await Simulation.create(wasm, challengeWords(castle.land));
  return { world, reasons: [...castleEdits(castle), ...edits].map((words) => world.command(ARMY_SEAT, words)) };
};
const [first] = LORD_CASTLES;

test.each(LORD_CASTLES)("the rules accept the castle of $key and every ready army before it", async (castle) => {
  for (const { key } of ARMIES) {
    const { reasons } = await lay(castle, [...armyEdits(readyArmy(key, 2)), edit(Edit.play)]);
    expect(new Set(reasons), key).toEqual(new Set([Reject.ok]));
  }
});

test("the attacker sees the walls from the camp, and not who stands on them", async () => {
  const { world } = await lay(first!, [...armyEdits(readyArmy("hammer", 0)), edit(Edit.play)]);
  const view = new View(world.view(ARMY_SEAT, true));
  expect(view.buildings.count).toBe(first!.buildings.length);
  const owners = new Set([...records(view.units)].map((at) => UnitRecord.owner(view.words, at)));
  expect(owners).toEqual(new Set([ARMY_SEAT]));
  expect(ViewHeaderRecord.winnerTeam(view.words, 0)).toBe(255);
});

test("a castle that costs too much or leaves its yard is refused", async () => {
  const kind = (key: string): number => BUILDINGS.findIndex((building) => building.key === key);
  const world = await Simulation.create(wasm, challengeWords(0));
  expect(world.command(ARMY_SEAT, buildingEdit([kind("keep"), 26, 0, 0]))).toBe(Reject.outsideYard);
  expect(world.command(ARMY_SEAT, buildingEdit([kind("market"), 14, 14, 0]))).toBe(Reject.notAvailable);
  // One below the other, as many as fit: the purse is empty first.
  const towers = Array.from({ length: 36 }, (_, i) => world.command(ARMY_SEAT, buildingEdit([kind("great_tower"), 5 + (i % 6) * 4, 5 + Math.floor(i / 6) * 4, 0])));
  expect(towers).toContain(Reject.tooExpensive);
});

test("an army is drawn up with its fighters in front and its engines behind", () => {
  const kinds = marshal([["catapult", 2], ["archer", 9], ["medic", 1], ["spearman", 4], ["scout", 0]].map(([key, count]) => [UNITS.findIndex((unit) => unit.key === key), count as number] as const)).map(([kind]) => UNITS[kind]!.key);
  expect(kinds).toEqual(["spearman", "archer", "medic", "catapult"]);
});
