import { afterEach, describe, expect, it, vi } from "vitest";
import type { GameLink } from "../game/contract";
import { View } from "../game/view";
import { BUILDINGS, UNITS } from "../generated/data";
import { ABI_VERSION, BuildingRecord, Command, Controller, NEUTRAL, PlayerRecord, Relation, UnitRecord, ViewHeaderRecord } from "../generated/interface";
import { FULL, MatchModel, middlemost } from "./model";
import { ON_WALLS, QUEUE, smartOrder } from "./orders";

const unitKind = (key: string): number => UNITS.findIndex((def) => def.key === key);
const buildingKind = (key: string): number => BUILDINGS.findIndex((def) => def.key === key);
interface Scene { units?: [id: number, kind: string, owner: number][]; buildings?: [id: number, kind: string, owner: number, hp?: number][]; relations?: number[] }

function viewOf({ units = [], buildings = [], relations = [Relation.allied, Relation.war, Relation.peace, Relation.allied] }: Scene): View {
  const header = new Array<number>(ViewHeaderRecord.words).fill(0);
  Object.assign(header, [ABI_VERSION, 1, 0, 16, units.length, buildings.length, 0, 0, 0, 16, relations.length]);
  const pad = (words: number[], size: number): number[] => [...words, ...new Array<number>(size - words.length).fill(0)];
  return new View(Int32Array.from([
    ...header,
    ...units.flatMap(([id, kind, owner]) => pad([id, unitKind(kind) | (owner << 8), 0, 0, 0, FULL], UnitRecord.words)),
    ...buildings.flatMap(([id, kind, owner, hp = FULL]) => pad([id, buildingKind(kind) | (owner << 8), 0, hp | (FULL << 8), 0], BuildingRecord.words)),
    ...new Array<number>(16).fill(0),
    ...relations.flatMap((relation, id) => pad([id | (id << 8) | (Controller.human << 16) | (1 << 24), relation << 8], PlayerRecord.words)),
  ]));
}
function modelOf(scene: Scene): { model: MatchModel; show: (next: Scene) => void } {
  let show: (view: View) => void = () => undefined;
  const model = new MatchModel({ onView: (listener: (view: View) => void) => { show = listener; return () => undefined; } } as unknown as GameLink);
  show(viewOf(scene));
  return { model, show: (next) => show(viewOf(next)) };
}

describe("smart orders", () => {
  const { model } = modelOf({
    units: [[1, "archer", 0], [2, "engineer", 0], [3, "archer", 1], [4, "archer", 2], [5, "archer", 3], [6, "ruler", 0], [7, "captive", 1], [8, "captive", 0]],
    buildings: [[10, "sandstone_wall", 0, 50], [11, "keep", 1], [12, "barracks", 0], [13, "house", NEUTRAL]],
  });
  const ground = { x: 100, y: 200 };
  const order = (units: number[], target: { unit?: number; building?: number }, queue = false) => { model.select(units); return smartOrder(model, { ...ground, ...target }, 0, queue); };

  it("attacks enemies, follows friends and walks past neutrals", () => {
    expect(order([1], { unit: 3 })).toMatchObject({ mark: "attack", words: [Command.attackUnit, 3, 0, 0, 0, 1, 1] });
    expect(order([1], { unit: 5 })?.words[0]).toBe(Command.follow);
    expect(order([1], { unit: 4 })?.words[0]).toBe(Command.move);
    expect(order([1], { building: 11 })?.words[0]).toBe(Command.attackBuilding);
    expect(order([1], { building: 13 })?.words[0]).toBe(Command.move);
  });
  it("sends engineers to repair and everyone else onto the wall", () => {
    expect(order([2], { building: 10 })?.words[0]).toBe(Command.repair);
    expect(order([1, 2], { building: 10 })?.words.slice(0, 5)).toEqual([Command.move, 100, 200, 0, ON_WALLS]);
  });
  it("walks to a prisoner, whom nobody strikes", () => {
    expect(order([1], { unit: 7 })?.words[0]).toBe(Command.move);
    expect(order([1], { unit: 8 })?.words[0]).toBe(Command.follow);
  });
  it("leaves the ruler out of the army, who is sent in person", () => expect(model.ownArmy().map(({ id }) => id)).toEqual([1, 2]));
  it("queues with Shift", () => expect(order([1], {}, true)?.words[4]).toBe(QUEUE));
  it("sets the gathering point of a selected barracks", () => {
    model.select([], 12);
    expect(smartOrder(model, ground, 0, false)?.words.slice(0, 4)).toEqual([Command.setRally, 12, 100, 200]);
    model.select([], 11);
    expect(smartOrder(model, ground, 0, false)).toBeUndefined();
  });
});

it("finds the middlemost soldier, not the empty middle", () => {
  const ring = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 60, y: 70 }, { x: 0, y: 100 }];
  expect(middlemost(ring)).toBe(ring[2]);
  expect(middlemost([])).toBeUndefined();
});

describe("match model", () => {
  afterEach(() => { vi.useRealTimers(); });
  it("drops the dead from the selection, even in the very last view", () => {
    vi.useFakeTimers();
    const { model, show } = modelOf({ units: [[1, "archer", 0], [2, "archer", 0]] });
    model.select([1, 2]);
    const frame = model.frame.value;
    show({ units: [[2, "archer", 0]] });
    vi.advanceTimersByTime(250);
    expect(model.frame.value).toBe(frame + 1);
    expect([...model.selection.value.units]).toEqual([2]);
  });
});
