import { Scene } from "three/webgpu";
import { describe, expect, test } from "vitest";
import { BUILDINGS } from "../generated/data";
import { Anim, Feature, Terrain } from "../generated/interface";
import type { Buildings, Site } from "./buildings";
import type { Figures } from "./figures";
import { Flock } from "./flock";
import type { Ground } from "./ground";
import { TILE } from "./scale";
import { go, Soul, stay, type Life, type Spot } from "./soul";
import type { Stage } from "./stage";
import { Streets } from "./streets";
import { Townsfolk } from "./townsfolk";
import type { Track } from "./tracks";

const SIZE = 24;
/** Streets from rows of letters: `#` a house, `~` water, `^` a cliff, `T` a tree. */
function town(...rows: string[]): Streets {
  const at = (x: number, y: number) => rows[y]?.[x] ?? ".";
  const tiles = Array.from({ length: SIZE * SIZE }, (_, i) => at(i % SIZE, Math.floor(i / SIZE)));
  const terrain = Uint8Array.from(tiles, (c) => (c === "~" ? Terrain.deep : c === "^" ? Terrain.cliff : Terrain.sand));
  const feature = Uint8Array.from(tiles, (c) => (c === "T" ? Feature.tree : Feature.none));
  return new Streets({ size: SIZE, terrain, feature } as unknown as Ground, (x, y) => (at(x, y) === "#" ? 0 : undefined));
}
const center = (x: number, y: number): Spot => [(x + 0.5) * TILE, (y + 0.5) * TILE];
const settle = (soul: Soul, seconds: number, each: () => void = () => undefined) => { for (let t = 0; t < seconds; t += 0.05) { soul.update(0.05); each(); } };

describe("the streets", () => {
  test("a way leads around houses, water and trees, and never through them", () => {
    const streets = town("........", "..####..", "..~..T..", "..~..T..", "..####..", "........");
    const way = streets.route(center(1, 2), center(7, 3))!;
    let at = center(1, 2);
    for (const next of way) {
      for (let i = 0; i <= 20; i++) expect(streets.freeAt([at[0] + ((next[0] - at[0]) * i) / 20, at[1] + ((next[1] - at[1]) * i) / 20])).toBe(true);
      at = next;
    }
    expect(at).toEqual(center(7, 3));
    expect(way.length).toBeLessThan(6);
  });

  test("open ground is crossed in one straight line", () => {
    expect(town().route(center(1, 1), center(9, 6))).toEqual([center(9, 6)]);
  });

  test("nobody sets out for a place without a way, or for the middle of a house", () => {
    const streets = town(".....", ".###.", ".#.#.", ".###.");
    expect(streets.route(center(0, 0), center(2, 2))).toBeUndefined();
    expect(streets.route(center(0, 0), center(1, 1))).toBeUndefined();
    expect(streets.free(-1, 3)).toBe(false);
  });

  test("somebody who stands in a doorway gets out", () => {
    expect(town("..#..").route([2.5 * TILE, TILE * 0.95], center(2, 4))).toBeDefined();
  });
});

describe("a life on screen", () => {
  test("one beat follows another, and a finished life begins again", () => {
    const seen: string[] = [];
    function* day(self: Soul): Life { seen.push("morning"); yield go([self.x + 2, self.z], 1); seen.push("noon"); yield stay(1, "sit"); seen.push("night"); }
    const soul = new Soul("villager", 0.5, 1, 0, 0, day);
    settle(soul, 2.5);
    expect(soul.x).toBeCloseTo(2, 5);
    expect(soul.act).toBe("sit");
    expect(soul.travelled).toBeCloseTo(2, 5);
    settle(soul, 2);
    expect(seen).toEqual(["morning", "noon", "night", "morning"]);
  });

  test("a walk covers the same ground at any frame rate", () => {
    const far = (step: number) => {
      const soul = new Soul("child", 0.2, 1, 0, 0, function* () { yield go([3, 0], 2); yield go([3, 50], 2); });
      for (let i = 0; i < Math.round(6 / step); i++) soul.update(step);
      return soul.travelled;
    };
    expect(far(0.01)).toBeCloseTo(12, 0);
    expect(far(0.25)).toBeCloseTo(12, 0);
  });

  test("somebody without a way waits a moment and is told", () => {
    const heard: boolean[] = [];
    const soul = new Soul("woman", 0.1, 1, 0, 0, function* () { for (;;) heard.push(yield go([9, 9], 1)); });
    for (let i = 0; i < 40; i++) soul.update(0.05, () => undefined);
    expect(heard.length).toBeGreaterThan(1);
    expect(heard.length).toBeLessThan(6);
    expect(heard.every((found) => !found)).toBe(true);
    expect(soul.x).toBe(0);
  });

  test("danger interrupts a walk once, and life goes on when it is over", () => {
    let danger = false;
    let fled = 0;
    const soul = new Soul("woman", 0.1, 1, 0, 0, function* () { yield go([100, 0], 1); }, () => (danger ? (function* (): Life { fled++; yield go([0, 0], 4); yield { seconds: 1, hidden: true }; })() : undefined));
    settle(soul, 5);
    danger = true;
    settle(soul, 2.3);
    expect(soul.x).toBeCloseTo(0, 5);
    expect(soul.fade).toBeLessThan(1);
    danger = false;
    settle(soul, 6);
    expect(fled).toBe(1);
    expect(soul.x).toBeGreaterThan(2);
    expect(soul.fade).toBe(1);
  });
});

describe("a flock", () => {
  test("rises from footsteps and comes down where it was", () => {
    const flock = new Flock("dove", [10, 10], 6, 1);
    flock.update(0.05, true);
    for (let t = 0; t < 4; t += 0.05) flock.update(0.05, false);
    expect(Math.min(...flock.birds.map((bird) => bird.lift))).toBeGreaterThan(4);
    for (let t = 0; t < 9; t += 0.05) flock.update(0.05, false);
    expect(flock.birds.map((bird) => bird.lift)).toEqual(Array(6).fill(0));
    for (const bird of flock.birds) expect(Math.hypot(bird.x - 10, bird.z - 10)).toBeLessThan(4);
  });

  test("crows come from the sky, feed, and leave for good", () => {
    const flock = new Flock("crow", [0, 0], 4, 1, 20);
    flock.update(0.05, false);
    expect(flock.birds[0]!.lift).toBeGreaterThan(4);
    for (let t = 0; t < 14; t += 0.05) flock.update(0.05, false);
    expect(flock.birds[0]!.lift).toBe(0);
    for (let t = 0; t < 20 && !flock.over; t += 0.05) flock.update(0.05, false);
    expect(flock.over).toBe(true);
  });
});

describe("the people of a castle", () => {
  const kindOf = (key: string) => BUILDINGS.findIndex((def) => def.key === key);
  const site = (id: number, key: string, x: number, y: number): Site => {
    const [w, h] = BUILDINGS[kindOf(key)]!.size as [number, number];
    return { id, kind: kindOf(key), rotation: 0, x, y, w, h, cx: (x + w / 2) * TILE, cz: (y + h / 2) * TILE, yaw: 0, owner: 0, progress: 255 } as Site;
  };
  /** A small castle with everybody in it, and who was drawn in the last frame. */
  const castle = () => {
    const sites = new Map([site(1, "keep", 2, 1), site(2, "market", 12, 2), site(3, "well", 9, 12), ...[4, 5, 6, 7, 8, 9].map((id) => site(id, "house", 2 + ((id - 4) % 3) * 4, id < 7 ? 15 : 19))].map((s) => [s.id, s]));
    const at = (x: number, y: number) => [...sites.values()].find((s) => x >= s.x && y >= s.y && x < s.x + s.w && y < s.y + s.h);
    const flat = { size: SIZE, terrain: new Uint8Array(SIZE * SIZE).fill(Terrain.sand), feature: new Uint8Array(SIZE * SIZE), heightAt: () => 0 } as unknown as Ground;
    const stage = { scene: new Scene(), ground: flat, rig: { sees: () => true }, settings: { colorblind: false }, flames: { push: () => undefined } } as unknown as Stage;
    const streets = new Streets(flat, (x, y) => at(x, y)?.kind);
    const drawn: Soul[] = [];
    const figures = { push: (_: string, soul: Soul) => { drawn.push(soul); return true; } } as unknown as Figures;
    const around = { enemies: false, dark: 0, sand: false, mood: () => 70, danger: () => around.enemies, night: () => around.dark, storm: () => around.sand };
    const folk = new Townsfolk(stage, { sites } as unknown as Buildings, streets, figures, around);
    const live = (seconds: number, most = 99) => { for (let t = 0; t < seconds; t += 0.1) { drawn.length = 0; folk.update(0.1, most); } return drawn; };
    return { folk, sites, streets, around, live };
  };

  test("walk about without ever standing in a house", () => {
    const { live, streets, sites } = castle();
    const moved = new Map<Soul, number>();
    for (let i = 0; i < 120; i++) {
      for (const soul of live(0.5)) {
        moved.set(soul, soul.travelled);
        const inside = !streets.freeAt([soul.x, soul.z]);
        const [x, z] = [soul.x / TILE, soul.z / TILE];
        // Only the threshold of a door counts as part of a house.
        if (inside) expect([...sites.values()].every((s) => x < s.x + 0.35 || z < s.y + 0.35 || x > s.x + s.w - 0.35 || z > s.y + s.h - 0.35)).toBe(true);
      }
    }
    expect(moved.size).toBeGreaterThan(8);
    expect([...moved.values()].filter((far) => far > 5).length).toBeGreaterThan(5);
  });

  test("are never more than the picture can take", () => {
    const { folk, live } = castle();
    live(20);
    expect(folk.drawn).toBeGreaterThan(5);
    expect(live(1, 4).length).toBeLessThanOrEqual(4);
    expect(live(0.1, 0)).toHaveLength(0);
  });

  test("run home from soldiers, and come back when they are gone", () => {
    const { live, around } = castle();
    live(20);
    around.enemies = true;
    expect(live(30)).toHaveLength(0);
    around.enemies = false;
    expect(live(30).length).toBeGreaterThan(5);
  });

  test("sleep at night, except at the fire of the keep", () => {
    const { live, around } = castle();
    live(20);
    around.dark = 1;
    live(40);
    expect(live(20).map((soul) => soul.key).sort()).toEqual(["elder", "villager"]);
    around.dark = 0;
    expect(live(30).length).toBeGreaterThan(5);
  });

  test("wait for the end of a sandstorm behind their doors", () => {
    const { live, around } = castle();
    live(20);
    around.sand = true;
    expect(live(30)).toHaveLength(0);
    around.sand = false;
    expect(live(30).length).toBeGreaterThan(5);
  });

  test("do not step out at night to be seen going to bed", () => {
    const { live, around } = castle();
    around.dark = 1;
    for (let i = 0; i < 100; i++) expect(live(0.1).some((soul) => soul.key === "child" || soul.key === "woman")).toBe(false);
  });

  test("leave with the house they lived in", () => {
    const { live, sites } = castle();
    live(5);
    sites.clear();
    expect(live(0.1)).toHaveLength(0);
  });

  test("a peasant without work sits down at the fire of their own lord only", () => {
    const { folk, sites, live } = castle();
    live(0.2);
    const [x, z] = folk.hearth(sites.get(1)!)!;
    const idle = (owner: number, far: number) => folk.company({ id: 7, owner, anim: Anim.idle, gait: 0, x: x + far, z, yaw: 0 } as Track);
    expect(idle(0, 2)?.act).toMatch(/sit|talk/);
    expect(Math.sin(idle(0, 2)!.yaw)).toBeCloseTo(-1, 5);
    expect(idle(0, 12)).toBeUndefined();
    expect(idle(1, 2)).toBeUndefined();
  });
});
