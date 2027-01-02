import { Matrix4, BoxGeometry, Vector3 } from "three/webgpu";
import { describe, expect, test } from "vitest";
import { Fixture } from "../../dev/fixture";
import { BUILDINGS } from "../generated/data";
import { ABI_VERSION, Anim, EventKind, Terrain, UnitFlag, ViewHeaderRecord, WEATHER } from "../generated/interface";
import { View } from "../game/view";
import { coarse } from "./coarse";
import { Ground } from "./ground";
import { ModelBuilder, STRIDE } from "./model";
import { Motion, motionOf } from "./motion";
import { hitBox, hitGround } from "./picking";
import { HEIGHT_STEP, yawOfFacing, yawOfRotation } from "./scale";
import { standIn } from "./standins";
import { presence, shortTurn, Tracks } from "./tracks";
import { footprint, openSides, yawOfSide } from "./walls";
import { moodOf } from "./weather";

const kindOf = (key: string) => BUILDINGS.findIndex((def) => def.key === key);

/** The first words of a view, and nothing in the rest of its header. */
const header = (...first: number[]): number[] => [...first, ...Array<number>(ViewHeaderRecord.words - first.length).fill(0)];

/** A view with only units: id, x and y in tiles, facing, flags, animation. `died` are the ids in its news. */
function unitView(units: { id: number; x: number; y: number; facing?: number; flags?: number; anim?: number }[], died: number[] = []): View {
  const words = header(ABI_VERSION, 0, 0, 0, units.length, 0, 0, died.length);
  for (const u of units) words.push(u.id, ((u.anim ?? 0) << 16) | ((u.flags ?? 0) << 24), u.x * 1024, u.y * 1024, 2048 | ((u.facing ?? 0) << 16), 255);
  for (const id of died) words.push(0, EventKind.unitDied, 1024, 1024, id);
  return new View(Int32Array.from(words));
}

/** A map from rows of terrain numbers, all at one height unless given. */
function groundOf(size: number, terrain: (x: number, y: number) => number, height: (x: number, y: number) => number = () => 8): Ground {
  const words = header(ABI_VERSION, 0, 0, size, 0, 0, 0, 0, size * size);
  for (let i = 0; i < size * size; i++) words.push(i, terrain(i % size, (i / size) | 0) | (height(i % size, (i / size) | 0) << 8));
  const ground = new Ground(size);
  ground.apply(new View(Int32Array.from(words)));
  return ground;
}

describe("tracks", () => {
  const flat = () => 1;

  test("a unit glides between views and never jumps when one is late", () => {
    const tracks = new Tracks();
    tracks.update(unitView([{ id: 1, x: 10, y: 10 }]), 0.1);
    tracks.advance(0.1, flat);
    tracks.update(unitView([{ id: 1, x: 10.5, y: 10 }]), 0.1);
    const track = tracks.all.get(1)!;
    let last = track.x;
    for (let i = 0; i < 5; i++) { tracks.advance(0.02, flat); expect(track.x - last).toBeCloseTo(0.2, 5); last = track.x; }
    expect(track.x).toBeCloseTo(21, 5);
    tracks.advance(0.5, flat);
    expect(track.x).toBeCloseTo(21, 5);
    // The next view starts from the screen position even if the last move was not finished.
    tracks.update(unitView([{ id: 1, x: 11, y: 10 }]), 0.1);
    tracks.advance(0.03, flat);
    const halfway = track.x;
    tracks.update(unitView([{ id: 1, x: 11.5, y: 10 }]), 0.03);
    tracks.advance(0.0001, flat);
    expect(Math.abs(track.x - halfway)).toBeLessThan(0.05);
  });

  test("turns take the short way and teleports do not slide", () => {
    expect(shortTurn(Math.PI * 1.75)).toBeCloseTo(-Math.PI * 0.25);
    const tracks = new Tracks();
    tracks.update(unitView([{ id: 1, x: 5, y: 5, facing: 250 }]), 0.1);
    tracks.update(unitView([{ id: 1, x: 50, y: 5, facing: 6 }]), 0.1);
    tracks.advance(0.001, flat);
    const track = tracks.all.get(1)!;
    expect(track.x).toBe(100);
    expect(Math.abs(track.toYaw - track.fromYaw)).toBeLessThan(0.4);
  });

  test("new units fade in, lost ones fade out, the dead lie longer, and a returning id is solid again", () => {
    const tracks = new Tracks();
    tracks.update(unitView([{ id: 1, x: 1, y: 1 }]), 0.1);
    expect(presence(tracks.all.get(1)!)).toBe(1);
    tracks.update(unitView([{ id: 2, x: 1, y: 1 }, { id: 3, x: 1, y: 1 }]), 0.1);
    expect(presence(tracks.all.get(2)!)).toBe(0);
    tracks.advance(0.3, flat);
    expect(presence(tracks.all.get(1)!)).toBeLessThan(0.2);
    expect(presence(tracks.all.get(2)!)).toBe(1);
    tracks.update(unitView([{ id: 1, x: 1, y: 1 }], [3]), 0.1);
    expect(tracks.all.get(3)!.anim).toBe(Anim.die);
    tracks.advance(0.5, flat);
    expect([tracks.all.has(1), tracks.all.has(2), tracks.all.has(3)]).toEqual([true, false, true]);
    tracks.advance(9, flat);
    expect([...tracks.all.keys()]).toEqual([1]);
  });

  test("units on walls keep the height of the simulation, others follow the ground", () => {
    const tracks = new Tracks();
    tracks.update(unitView([{ id: 1, x: 1, y: 1, flags: UnitFlag.onWall }, { id: 2, x: 1, y: 1 }]), 0.1);
    tracks.advance(0.1, flat);
    expect(tracks.all.get(1)!.y).toBe(4);
    expect(tracks.all.get(2)!.y).toBe(1);
  });
});

describe("ground", () => {
  test("flat land is flat, a small step is a slope and a big one a cliff that keeps its edge", () => {
    const step = (rise: number) => groundOf(8, () => Terrain.sand, (x) => (x < 4 ? 8 : 8 + rise));
    expect(groundOf(8, () => Terrain.sand).heightAt(7.3, 9.1)).toBeCloseTo(8 * HEIGHT_STEP);
    expect(step(2).heightAt(8, 8)).toBeCloseTo(9 * HEIGHT_STEP);
    expect(step(8).heightAt(8, 8)).toBeCloseTo(16 * HEIGHT_STEP);
    expect(step(8).heightAt(7, 8)).toBeCloseTo(8 * HEIGHT_STEP);
  });

  test("a river has a bed below its level, and dry land no water", () => {
    const ground = groundOf(16, (x) => (x >= 6 && x < 11 ? Terrain.deep : Terrain.sand));
    expect(ground.waterAt(17, 16)).toBeGreaterThan(ground.heightAt(17, 16) + 1);
    expect(ground.topAt(17, 16)).toBeCloseTo(ground.waterAt(17, 16));
    expect(ground.waterAt(2, 16)).toBeLessThan(0);
  });

  test("a later view changes only what it names", () => {
    const ground = groundOf(8, () => Terrain.sand);
    const words = Int32Array.from([...header(ABI_VERSION, 0, 0, 8, 0, 0, 0, 0, 1), 27, Terrain.sand | (20 << 8)]);
    expect(ground.apply(new View(words))).toEqual({ tiles: [27], surface: true });
    expect(ground.heightAt(7, 7)).toBeCloseTo(20 * HEIGHT_STEP);
    expect(ground.heightAt(13, 13)).toBeCloseTo(8 * HEIGHT_STEP);
    expect(ground.apply(new View(words)).surface).toBe(false);
  });
});

test("walls open towards everything that is not wall, tower or gate", () => {
  const wall = kindOf("sandstone_wall");
  const map = new Map([["1,0", wall], ["0,1", kindOf("round_tower")], ["-1,0", kindOf("house")]]);
  const open = openSides(wall, 0, 0, (x, y) => map.get(`${x},${y}`));
  expect(open).toBe(0b1100);
  // An edge modelled on +X lands on the side it is turned to.
  for (const [side, x, z] of [[0, 1, 0], [1, 0, 1], [2, -1, 0], [3, 0, -1]] as const) {
    const edge = new Vector3(1, 0, 0).applyMatrix4(new Matrix4().makeRotationY(yawOfSide(side)));
    expect([edge.x, edge.z].map((v) => Math.round(v) + 0)).toEqual([x, z]);
  }
});

test("rotations and facings turn models the way the map is read", () => {
  const front = (yaw: number) => { const v = new Vector3(0, 0, 1).applyMatrix4(new Matrix4().makeRotationY(yaw)); return [Math.round(v.x) + 0, Math.round(v.z) + 0]; };
  expect([0, 1, 2, 3].map((r) => front(yawOfRotation(r)))).toEqual([[0, 1], [-1, 0], [0, -1], [1, 0]]);
  expect([0, 64, 128, 192].map((f) => front(yawOfFacing(f)))).toEqual([[1, 0], [0, 1], [-1, 0], [0, -1]]);
  expect(footprint(kindOf("barracks"), 1)).toEqual([3, 4]);
});

test("rays meet hills and boxes where they should", () => {
  const ground = groundOf(32, () => Terrain.sand, (x) => (x < 16 ? 8 : 24));
  const down = new Vector3(0, -1, 0);
  expect(hitGround(ground, new Vector3(50, 90, 20), down, 200)!.y).toBeCloseTo(12, 2);
  const slanted = new Vector3(1, -1, 0).normalize();
  const hit = hitGround(ground, new Vector3(-14, 42, 20), slanted, 200)!;
  expect(hit.y).toBeCloseTo(4, 1);
  expect(hitGround(ground, new Vector3(0, 5, 0), new Vector3(1, 0, 0), 200)).toBeUndefined();
  expect(hitBox(new Vector3(5, 10, 5), down, [4, 0, 4], [6, 3, 6])).toBeCloseTo(7);
  expect(hitBox(new Vector3(9, 10, 5), down, [4, 0, 4], [6, 3, 6])).toBeUndefined();
});

test("model parts carry their material, motion and pivots", () => {
  const model = new ModelBuilder({ parts: { body: { pivot: [0, 1, 0] }, arm_r: { pivot: [0.2, 1.4, 0], parent: "body" } } })
    .add(new BoxGeometry(1, 1, 1), "team", "arm_r", new Matrix4().makeTranslation(0, 2, 0)).build();
  expect(model.vertices.length).toBe(24 * STRIDE);
  expect([...model.vertices.slice(7, 9)]).toEqual([Motion.armRight, Motion.torso]);
  expect(model.vertices[11]).toBeCloseTo(1.4);
  expect(model.height).toBeCloseTo(2.5);
  expect(motionOf("leg_l", true)).toBe(Motion.none);
  expect(motionOf("horse_leg_bl", true)).toBe(Motion.hoofBackLeft);
  expect(() => new ModelBuilder().add(new BoxGeometry(), "marble")).toThrow("marble");
});

test("the bench fixture makes valid views of the demonstration settlement", () => {
  const fixture = new Fixture("settlement");
  const view = fixture.view(0);
  expect(view.tiles.count).toBe(128 * 128);
  expect(fixture.view(2).tiles.count).toBe(0);
  const stress = new Fixture("stress").view(0);
  expect(stress.units.count).toBeGreaterThanOrEqual(3000);
});

describe("coarse models", () => {
  const box = (model: ReturnType<typeof coarse>) => {
    const points = Array.from({ length: model.vertices.length / STRIDE }, (_, i) => model.vertices.subarray(i * STRIDE, i * STRIDE + 3));
    return [0, 1, 2].map((axis) => [Math.min(...points.map((p) => p[axis]!)), Math.max(...points.map((p) => p[axis]!))] as const);
  };

  test("small steps and bars go, and the outline stays", () => {
    const builder = new ModelBuilder().add(new BoxGeometry(6, 5, 6), "stone", "", new Matrix4().makeTranslation(0, 2.5, 0));
    for (let i = 0; i < 20; i++) builder.add(new BoxGeometry(0.1, 0.1, 0.1), "wood", "", new Matrix4().makeTranslation(-2 + i * 0.2, 5.05, 0));
    const fine = builder.build(), made = coarse(fine);
    expect(fine.index.count / 3).toBe(12 + 20 * 12);
    expect(made.index.count / 3).toBeLessThan(40);
    box(made).forEach(([low, high], axis) => {
      expect(Math.abs(low - box(fine)[axis]![0])).toBeLessThan(0.16);
      expect(Math.abs(high - box(fine)[axis]![1])).toBeLessThan(0.16);
    });
  });

  test("a crown keeps its size with half the leaves", () => {
    const fine = standIn("tree_a"), made = coarse(fine);
    expect(made.index.count).toBeLessThan(fine.index.count * 0.7);
    expect(box(made)[1]![1]).toBeGreaterThan(box(fine)[1]![1] * 0.9);
    expect(Math.max(...made.index.array)).toBeLessThan(made.vertices.length / STRIDE);
  });
});

describe("weather", () => {
  const [clear, rain, storm] = (["clear", "rain", "sandstorm"] as const).map((key) => WEATHER.indexOf(key)) as [number, number, number];
  test("shows itself in the sky before it comes, but drops, grains and blindness wait for it", () => {
    const calm = moodOf(0, clear, true), ahead = moodOf(0, clear, true, { weather: storm, seconds: 1 }), here = moodOf(0, storm, true);
    expect(moodOf(0, clear, true, { weather: storm, seconds: 60 })).toEqual(calm);
    for (const key of ["hazeAmount", "wind"] as const) { expect(ahead[key]).toBeGreaterThan(calm[key]); expect(ahead[key]).toBeLessThan(here[key]); }
    expect([ahead.streaks, ahead.dust]).toEqual([0, 0]);
    expect([here.streaks, here.dust]).toEqual([1, 1]);
  });
  test("hides land only where it hides armies", () => {
    expect(moodOf(0, storm, false).dust).toBe(0);
    expect(moodOf(0, rain, true).dust).toBe(0);
  });
});
