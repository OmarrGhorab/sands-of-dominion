import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import type { GameLink } from "../game/contract";
import { records, View } from "../game/view";
import { LORD_CASTLES } from "../generated/castles";
import { BUILDINGS, CHALLENGE, UNITS } from "../generated/data";
import { BuildingRecord, Reject, UnitRecord } from "../generated/interface";
import { commands } from "../input/orders";
import { Simulation } from "../simulation/module";
import { challengeWords, YARD_CORNER, type Castle } from "./castle";
import { CastleDraft, costOf, KEEP, same, type Man } from "./draft";

const OBSERVER = 255;
const wasm = readFileSync(new URL("../../../build/sod.wasm", import.meta.url));
const wall = kind("sandstone_wall"), tower = kind("round_tower"), palisade = kind("palisade"), stations = kind("oil_station");
const archer = UNITS.findIndex(({ key }) => key === "archer"), spearman = UNITS.findIndex(({ key }) => key === "spearman"), catapult = UNITS.findIndex(({ key }) => key === "catapult");
const at = (x: number, y: number): { x: number; y: number } => ({ x: x + YARD_CORNER, y: y + YARD_CORNER });
function kind(key: string): number { return BUILDINGS.findIndex((def) => def.key === key); }

/** A draft in front of the real engine, and what the engine makes of it. */
async function open(castle: Partial<Castle> = {}) {
  const sim = await Simulation.create(wasm, challengeWords(castle.land ?? 0));
  const link: GameLink = {
    onView: () => () => undefined, send: async (words) => sim.command(0, words), inspect: async () => undefined,
    checkBuild: async (k, x, y, r) => sim.checkBuild(OBSERVER, k, x, y, r), close: () => undefined,
  };
  const draft = new CastleDraft(link, { land: 0, buildings: [[KEEP, 12, 12, 0]], men: [], ...castle });
  const settle = (): Promise<void> => new Promise((done) => setTimeout(done));
  /** The world that is shown is the plan, and nothing else. */
  const agrees = async (): Promise<void> => {
    await settle();
    const view = new View(sim.view(OBSERVER, true)), { words } = view;
    const standing = [...records(view.buildings)].map((i) => [BuildingRecord.kind(words, i), BuildingRecord.x(words, i) - YARD_CORNER, BuildingRecord.y(words, i) - YARD_CORNER].join());
    const people = [...records(view.units)].map((i) => [UnitRecord.kind(words, i), (UnitRecord.x(words, i) >> 10) - YARD_CORNER, (UnitRecord.y(words, i) >> 10) - YARD_CORNER, UnitRecord.flags(words, i) & 2 ? 1 : 0].join());
    const plan = draft.plan.peek();
    expect(standing.sort()).toEqual(plan.buildings.map(([k, x, y]) => [k, x, y].join()).sort());
    expect(people.map((one) => one.split(",").slice(0, 3).join()).sort()).toEqual(plan.men.map(([k, x, y]) => [k, x, y].join()).sort());
  };
  const line = (k: number, x0: number, y0: number, x1: number, y1: number): Promise<number> => draft.send(commands.buildLine(k, x0 + YARD_CORNER, y0 + YARD_CORNER, x1 + YARD_CORNER, y1 + YARD_CORNER));
  const build = (k: number, x: number, y: number, turn = 0): Promise<number> => draft.send(commands.build(k, x + YARD_CORNER, y + YARD_CORNER, turn));
  await settle();
  return { sim, draft, settle, agrees, line, build };
}
const count = (castle: Castle, k: number): number => castle.buildings.filter(([one]) => one === k).length;

test("walls go up with men on them, and a tower replaces the wall it covers", async () => {
  const { draft, line, build, agrees } = await open();
  expect(await line(wall, 5, 5, 14, 5)).toBe(Reject.ok);
  draft.begin();
  draft.station(archer, 0, at(7, 5));
  draft.station(spearman, 1, at(7, 7));
  draft.end();
  await agrees();
  expect(draft.plan.value.men).toEqual([[archer, 7, 5, 1, 0], [spearman, 7, 7, 0, 1]]);
  // The archer stays where he is and now stands on the tower. The spearman is lifted up with it.
  expect(await build(tower, 6, 5)).toBe(Reject.ok);
  await agrees();
  expect(count(draft.plan.value, wall)).toBe(10 - 3);
  expect(new Set(draft.plan.value.men)).toEqual(new Set<Man>([[archer, 7, 5, 1, 0], [spearman, 7, 7, 1, 1]]));
  // Drawn across the tower, the wall leaves it standing.
  expect(await line(palisade, 5, 6, 10, 6)).toBe(Reject.ok);
  expect(count(draft.plan.value, tower)).toBe(1);
  expect(count(draft.plan.value, palisade)).toBe(3);
  // Nothing that has no top can take the place under somebody.
  draft.station(archer, 0, at(20, 20));
  expect(await build(stations, 20, 20)).toBe(Reject.ok);
  await agrees();
  expect(draft.plan.value.men).toHaveLength(2);
});

test("undo and redo walk through the strokes", async () => {
  const { draft, line, agrees } = await open();
  const first = draft.plan.peek();
  expect([draft.changed.value, draft.canUndo.value]).toEqual([false, false]);
  await line(wall, 5, 5, 10, 5);
  draft.begin();
  for (let x = 5; x <= 10; x++) draft.station(archer, 0, at(x, 5));
  draft.end();
  const last = draft.plan.peek();
  expect(last.men).toHaveLength(6);
  draft.begin();
  draft.erase(at(5, 5));
  draft.erase(at(5, 5));
  draft.erase(at(13, 13));
  draft.end();
  await agrees();
  expect([draft.plan.value.men.length, count(draft.plan.value, wall), count(draft.plan.value, KEEP)]).toEqual([5, 5, 1]);
  draft.undo();
  await agrees();
  expect(same(draft.plan.value, last)).toBe(true);
  draft.undo();
  draft.undo();
  await agrees();
  expect(same(draft.plan.value, first)).toBe(true);
  expect([draft.changed.value, draft.canUndo.value, draft.canRedo.value]).toEqual([false, false, true]);
  draft.redo();
  draft.redo();
  await agrees();
  expect(same(draft.plan.value, last)).toBe(true);
  draft.keep();
  expect(draft.changed.value).toBe(false);
});

test("the keep moves, even by one step, and comes back from where it can't be", async () => {
  const { draft, build, agrees } = await open();
  expect(await draft.checkBuild(KEEP, YARD_CORNER + 13, YARD_CORNER + 12, 0)).toBe(Reject.ok);
  expect(await build(KEEP, 13, 12)).toBe(Reject.ok);
  await agrees();
  expect(draft.plan.value.buildings).toEqual([[KEEP, 13, 12, 0]]);
  expect(await build(KEEP, 29, 12)).toBe(Reject.outsideYard);
  await agrees();
  expect(draft.plan.value.buildings).toEqual([[KEEP, 13, 12, 0]]);
  expect(await draft.checkBuild(wall, YARD_CORNER + 14, YARD_CORNER + 14, 0)).toBe(Reject.occupied);
  expect(await build(wall, 14, 14)).toBe(Reject.occupied);
});

test("what the engine refuses leaves the plan, and what it replaced returns", async () => {
  const { draft, line, settle, agrees } = await open();
  // Out of the yard.
  expect(await line(wall, 27, 3, 34, 3)).toBe(Reject.ok);
  await agrees();
  expect(count(draft.plan.value, wall)).toBe(4);
  expect(draft.refused.value).toBe(Reject.outsideYard);
  // A catapult can't stand on a wall, so the archer keeps his place.
  draft.station(archer, 0, at(28, 3));
  await settle();
  draft.begin();
  draft.station(catapult, 0, at(28, 3));
  await settle();
  draft.end();
  await agrees();
  expect(draft.plan.value.men).toEqual([[archer, 28, 3, 1, 0]]);
  expect(draft.refused.value).toBe(Reject.blockedTerrain);
  // No more than two of them.
  for (let i = 0; i < 4; i++) draft.station(catapult, 0, at(4 + i * 2, 24));
  await settle();
  await settle();
  await agrees();
  expect(draft.plan.value.men.filter(([unit]) => unit === catapult)).toHaveLength(2);
  expect(draft.refused.value).toBe(Reject.limitReached);
});

test("the purse has a bottom", async () => {
  const { draft, build, line, agrees } = await open();
  const great = kind("great_tower");
  let reason: number = Reject.ok;
  for (let i = 0; i < 20 && reason === Reject.ok; i++) reason = await build(great, 1 + (i % 7) * 4, i < 7 ? 1 : i < 14 ? 6 : 24);
  expect(reason).toBe(Reject.tooExpensive);
  await line(palisade, 0, 20, 30, 20);
  await line(palisade, 0, 21, 30, 21);
  // Stronger walls in the place of these: as many as the gold is good for, and the rest stay as they are.
  await line(kind("reinforced_wall"), 0, 20, 30, 20);
  await agrees();
  const spent = costOf(draft.plan.value);
  expect(spent).toBeLessThanOrEqual(CHALLENGE.castleGold);
  expect(spent).toBeGreaterThan(CHALLENGE.castleGold - 12);
  expect(draft.plan.value.buildings.filter(([, , y]) => y === 20)).toHaveLength(31);
  expect(draft.cost.value).toBe(spent);
});

test.each(LORD_CASTLES)("the castle of $key opens as it was made", async (castle) => {
  const { draft, agrees } = await open(castle);
  await agrees();
  expect(same(draft.plan.value, castle)).toBe(true);
  expect(draft.changed.value).toBe(false);
});
