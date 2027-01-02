import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";
import { MISSIONS } from "../campaign/missions";
import type { GameLink } from "../game/contract";
import { records, View } from "../game/view";
import { BUILDINGS } from "../generated/data";
import { CastleBuildingRecord, CastleHeaderRecord, CastleUnitRecord, Command, Controller, Mechanic, PlayerRecord, Reject, SpyState, SpyTask, UnitRecord } from "../generated/interface";
import { isStealthy, MatchModel } from "../input/model";
import { commands } from "../input/orders";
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

test("the interface reads what a ruler knows about spies", async () => {
  const config = [...CONFIG];
  [config[5], config[7]] = [400, Mechanic.spies];
  const simulation = await Simulation.create(wasm, config);
  let show: (view: View) => void = () => undefined;
  const model = new MatchModel({ onView: (listener: typeof show) => { show = listener; return () => undefined; } } as unknown as GameLink);
  const look = (ticks: number): void => { simulation.step(ticks); show(new View(simulation.view(0, false))); };
  look(1);
  const tavern = BUILDINGS.findIndex(({ key }) => key === "tavern"), keep = model.buildings((kind, owner) => owner === 0 && BUILDINGS[kind]!.key === "keep")[0]!;
  const steps = Array.from({ length: 30 }, (_, i) => i - 15);
  expect(steps.some((x) => steps.some((y) => simulation.command(0, commands.build(tavern, keep.x + x, keep.y + y, 0)) === Reject.ok))).toBe(true);
  expect(simulation.command(0, commands.sendSpy(1, SpyTask.plans))).toBe(Reject.needsBuilding);
  for (let i = 0; i < 40 && simulation.command(0, commands.sendSpy(1, SpyTask.plans)) !== Reject.ok; i++) look(60);
  look(20);
  const rival = () => model.players().find(({ id }) => id === 1)!;
  expect(model.plays("spies")).toBe(true);
  expect(rival().plot).toMatchObject({ task: SpyTask.plans, state: SpyState.road });
  expect(rival().report).toBeUndefined();
  expect(model.units((_, owner) => owner === 0).filter(isStealthy)).toHaveLength(1);
  expect(simulation.command(0, commands.setWatch(true))).toBe(Reject.ok);
  expect(simulation.command(0, commands.recallSpy(1))).toBe(Reject.ok);
  look(20);
  expect(model.me()!.watch).toBe(true);
  expect(rival().plot.state).toBe(SpyState.back);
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
