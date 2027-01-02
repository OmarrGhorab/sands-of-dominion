import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";
import { MISSIONS } from "../campaign/missions";
import { records, View } from "../game/view";
import { CastleBuildingRecord, CastleHeaderRecord, CastleUnitRecord, Command, Controller, PlayerRecord, Reject, UnitRecord } from "../generated/interface";
import { configWords, tutorialSetup } from "../ui/screens/skirmish";
import { Simulation } from "./module";

const wasm = new WebAssembly.Module(await readFile(new URL("../../../build/sod.wasm", import.meta.url)));
const CONFIG = [96, 5, 0, 1, 2, 100, 0, 0, Controller.human, 0, 0, 2, Controller.computer, 1, 1, 2];

test("matches the pinned cross-host checksums", async () => {
  const pinned = JSON.parse(await readFile(new URL("../../../engine/tests/checksums.json", import.meta.url), "utf8")) as { config: number[]; checksums: Record<string, string> };
  const simulation = await Simulation.create(wasm, pinned.config);
  let tick = 0;
  for (const [at, checksum] of Object.entries(pinned.checksums)) {
    simulation.step(Number(at) - tick);
    tick = Number(at);
    expect(simulation.checksum(), `tick ${at}`).toBe(checksum);
  }
}, 30_000);

test("a view lists the player's people, and commands move them", async () => {
  const simulation = await Simulation.create(wasm, CONFIG);
  const view = new View(simulation.view(0, true));
  expect(view.tiles.count).toBe(96 * 96);
  const soldier = [...records(view.units)].find((at) => UnitRecord.owner(view.words, at) === 0 && UnitRecord.kind(view.words, at) !== 0)!;
  const id = UnitRecord.id(view.words, soldier);
  const x = UnitRecord.x(view.words, soldier);
  const y = UnitRecord.y(view.words, soldier);
  expect(simulation.command(1, [Command.move, x, y + 6 * 1024, -1, 0, 1, id])).toBe(Reject.notYours);
  expect(simulation.command(0, [Command.move, x, y + 6 * 1024, -1, 0, 1, id])).toBe(Reject.ok);
  simulation.step(200);
  const after = new View(simulation.view(0, false));
  expect(after.tiles.count).toBeLessThan(96 * 96);
  const moved = [...records(after.units)].find((at) => UnitRecord.id(after.words, at) === id)!;
  expect(UnitRecord.y(after.words, moved)).toBeGreaterThan(y + 3 * 1024);
});

test("a save continues exactly like the original", async () => {
  const original = await Simulation.create(wasm, CONFIG);
  original.step(2400);
  const copy = await Simulation.load(wasm, original.save());
  original.step(600);
  copy.step(600);
  expect(copy.checksum()).toBe(original.checksum());
  await expect(Simulation.load(wasm, new TextEncoder().encode("{}"))).rejects.toThrow("damaged");
});

test("reads one player's castle and soldiers", async () => {
  const castle = (await Simulation.create(wasm, CONFIG)).castle(1);
  const buildings = CastleHeaderRecord.buildings(castle, 0);
  const units = CastleHeaderRecord.units(castle, 0);
  expect([CastleHeaderRecord.player(castle, 0), CastleHeaderRecord.size(castle, 0), CastleHeaderRecord.hasKeep(castle, 0), buildings, units]).toEqual([1, 96, 1, 1, 10]);
  expect(castle).toHaveLength(CastleHeaderRecord.words + buildings * CastleBuildingRecord.words + units * CastleUnitRecord.words);
});

test("the setups the menu makes are accepted", async () => {
  await Simulation.create(wasm, configWords(tutorialSetup()));
  await expect(Simulation.create(wasm, [1, 2, 3])).rejects.toThrow("configuration");
});

test.each(MISSIONS.map((mission) => [mission.id, mission] as const))("mission %s starts, with its goals still open", async (_, mission) => {
  if ("save" in mission.start) throw new Error("Missions start from a configuration");
  const simulation = await Simulation.create(wasm, mission.start.config);
  for (const words of mission.start.setup ?? []) expect(simulation.command(0, words)).toBe(Reject.ok);
  simulation.step(60);
  const view = new View(simulation.view(0, true));
  const me = [...records(view.players)].find((at) => PlayerRecord.id(view.words, at) === 0)!;
  expect(PlayerRecord.alive(view.words, me)).toBe(1);
  // At least one goal still has to be earned.
  expect(PlayerRecord.objectives(view.words, me)).not.toBe((1 << mission.goals.length) - 1);
});
