import { signal } from "@preact/signals";
import { expect, test } from "vitest";
import { BUILDINGS, UNITS } from "../../generated/data";
import { Anim, EventKind, NEUTRAL, SpyNews, UNITS_PER_TILE } from "../../generated/interface";
import type { MatchModel } from "../../input/model";
import { Happenings, onScreen } from "./happenings";

const unitKind = (key: string): number => UNITS.findIndex((def) => def.key === key);
const buildingKind = (key: string): number => BUILDINGS.findIndex((def) => def.key === key);
const RELATIONS = ["own", "friend", "enemy", "neutral"];

/** Just as much of a match as the map looks at, seen by player 0. */
function world() {
  let time = 0;
  let hear: (events: readonly object[]) => void = () => undefined;
  const frame = signal(0);
  const units: object[] = [];
  const buildings: object[] = [];
  const model = {
    viewer: 0, spectating: false, frame, units: (wanted: (kind: number) => boolean) => units.filter((unit) => wanted((unit as { kind: number }).kind)), buildings: () => buildings,
    relationTo: (owner: number) => RELATIONS[owner], onEvents: (listener: typeof hear) => { hear = listener; return () => undefined; },
  };
  const happenings = new Happenings(model as unknown as MatchModel, () => time);
  const pass = (ms: number): void => { time += ms; frame.value++; };
  return {
    model, units, buildings, pass, happenings,
    marks: () => happenings.list.value,
    unit: (x: number, y: number, owner: number, anim: number = Anim.shoot, key = "archer") => { units.push({ kind: unitKind(key), owner, anim, x: x * UNITS_PER_TILE, y: y * UNITS_PER_TILE }); },
    tell: (kind: number, x: number, y: number, more: object = {}) => { hear([{ kind, player: 0, a: 0, b: 0, x: x * UNITS_PER_TILE, y: y * UNITS_PER_TILE, ...more }]); pass(0); },
  };
}

test("a battle is one mark, and two battles are two", () => {
  const { unit, pass, marks } = world();
  for (let i = 0; i < 20; i++) { unit(20 + (i % 5), 20, 0); unit(20 + (i % 5), 24, 2); unit(60, 20 + (i % 5), 2, Anim.attack, "swordsman"); }
  pass(0);
  expect(marks()).toHaveLength(2);
  expect(marks().every(({ alarm, tone, icon }) => alarm && tone === "danger" && icon === "command.attack")).toBe(true);
  expect(marks()[0]!.y / UNITS_PER_TILE).toBeGreaterThan(20);
  expect(marks()[0]!.y / UNITS_PER_TILE).toBeLessThan(24);
});

test("a fight stays for a breath after the last blow, under the same name", () => {
  const { unit, units, pass, marks } = world();
  unit(20, 20, 2);
  pass(0);
  const { id } = marks()[0]!;
  units.length = 0;
  pass(3000);
  expect(marks().map((mark) => mark.id)).toEqual([id]);
  pass(3000);
  expect(marks()).toEqual([]);
});

test("soldiers on the march and working villagers are no fight", () => {
  const { unit, pass, marks } = world();
  unit(20, 20, 2, Anim.walk);
  unit(30, 30, 0, Anim.attack, "villager");
  pass(0);
  expect(marks()).toEqual([]);
});

test("the last place the other ruler spoke of is marked for a while", () => {
  const { happenings, marks, pass } = world();
  const look = { icon: "alarm", tone: "danger", alarm: true, title: "call.defend" } as const;
  happenings.point({ x: 5, y: 7 }, look);
  happenings.point({ x: 90, y: 20 }, look);
  pass(14_000);
  expect(marks()).toMatchObject([{ x: 90, y: 20, icon: "alarm", alarm: true }]);
  pass(2_000);
  expect(marks()).toEqual([]);
});

test("only what concerns the viewer raises the alarm", () => {
  const { unit, buildings, pass, marks } = world();
  unit(20, 20, 3);
  buildings.push({ kind: buildingKind("house"), owner: 2, fire: 200, x: 50, y: 50, rotation: 0 }, { kind: buildingKind("house"), owner: 0, fire: 200, x: 80, y: 80, rotation: 0 });
  pass(0);
  expect(marks().map(({ icon, alarm }) => [icon, alarm])).toEqual([["command.attack", false], ["fire", false], ["fire", true]]);
  // A neutral skirmish that the viewer's own soldiers join.
  unit(21, 20, 0);
  pass(0);
  expect(marks()[0]).toMatchObject({ icon: "command.attack", alarm: true, tone: "danger" });
  const watched = world();
  Object.assign(watched.model, { spectating: true });
  watched.unit(20, 20, 2);
  watched.pass(0);
  expect(watched.marks()).toMatchObject([{ alarm: false, tone: "info" }]);
});

test("the engine's own news is marked where it happened", () => {
  const { tell, pass, marks } = world();
  tell(EventKind.underAttack, 10, 10);
  tell(EventKind.wallBreached, 12, 10);
  tell(EventKind.buildingCompleted, 40, 40, { a: buildingKind("barracks") });
  // A wall is finished piece by piece, and others' news is not ours, unless raiders come.
  tell(EventKind.buildingCompleted, 60, 60, { a: buildingKind("sandstone_wall") });
  tell(EventKind.wallBreached, 70, 70, { player: 2 });
  tell(EventKind.raid, 90, 90, { player: 2 });
  tell(EventKind.caravanArrived, 0, 0);
  expect(marks().map(({ title }) => title)).toEqual(["event.battle", "event.wallBreached", "event.buildingDone", "event.raid.info"]);
  pass(9500);
  expect(marks().map(({ title }) => title)).toEqual(["event.battle"]);
});

test("of a spy's work only what the castle notices is marked", () => {
  const { tell, marks } = world();
  for (const b of [SpyNews.ready, SpyNews.home, SpyNews.lost]) tell(EventKind.spy, 20, 20, { a: 1 << 8, b });
  expect(marks()).toHaveLength(0);
  tell(EventKind.spy, 20, 20, { a: NEUTRAL << 8, b: SpyNews.betrayed });
  expect(marks()).toMatchObject([{ alarm: true, tone: "danger", title: "event.spy.betrayed" }]);
  tell(EventKind.spy, 60, 60, { player: 1, a: NEUTRAL << 8, b: SpyNews.poisoned });
  expect(marks()).toHaveLength(1);
});

test("a place on the ground is found on a turned screen", () => {
  // The corners of a camera that looks north-west, clockwise from the top left.
  const corners = [{ x: 0, y: 50 }, { x: 50, y: 0 }, { x: 100, y: 50 }, { x: 50, y: 100 }];
  expect(onScreen(corners, { x: 50, y: 50 })).toEqual({ x: 0.5, y: 0.5 });
  expect(onScreen(corners, { x: 100, y: 50 })).toEqual({ x: 1, y: 1 });
  expect(onScreen(corners, { x: 50, y: 150 })).toEqual({ x: -0.5, y: 1.5 });
});
