import { BUILDINGS, UNITS, type BuildingKey, type UnitKey } from "../../src/generated/data";
import { Anim, EventKind, Feature, Formation, ProjectileKind, Terrain, UnitFlag } from "../../src/generated/interface";
import { hash } from "../../src/renderer/scale";
import { Fixture } from "../fixture";
import { Play } from "./play";
import type { Scene } from "./shot";

const UNIT = 1024;
const STONE = 2;
const SOUTH = 64;

/** The castle on an ordinary day. */
export const town = (): Fixture => new Fixture("settlement");

/** Somebody carries one stone across sand where nothing stands. */
export function firstStone(): Scene {
  const set = new Fixture("bare");
  for (let y = 0; y < set.size; y++) for (let x = 0; x < set.size; x++) if (Math.sin(x * 0.19 + 1) * Math.cos(y * 0.16) + Math.sin((x + y) * 0.07) > 0.9) set.paint(x, y, Terrain.dune);
  set.unit("villager", 0, 0, { path: [[40, 52], [40, 24]], speed: 0.85, offset: 0, carrying: STONE });
  return set;
}

/** The first wall, and the people who build it. */
export function firstWall(): Scene {
  const set = new Fixture("bare");
  const wall = Array.from({ length: 7 }, (_, i) => set.build("sandstone_wall", 37 + i, 40, 0, { progress: i < 2 ? 255 : 1 }));
  for (const [x, y, facing] of [[38.7, 41.6, 192], [40.4, 41.7, 190], [42.6, 41.5, 200]] as const) set.unit("engineer", x, y, { blow: Anim.repair, every: 15, facing });
  set.unit("villager", 0, 0, { path: [[41.5, 54], [41, 42.6]], speed: 1, offset: 0.02, carrying: STONE });
  set.unit("villager", 0, 0, { path: [[44, 50], [43, 42.4]], speed: 1, offset: 0.2, carrying: STONE });
  return { size: set.size, view(tick) { wall.forEach((one, i) => { if (i > 1) one.progress = Math.min(255, Math.max(1, Math.round((tick / 20 - (i - 2) * 0.9) * 85))); }); return set.view(tick); } };
}

/** The whole castle out of bare ground, in `seconds`: the keep first, then outwards, and the people with it. */
export function rising(seconds: number): Scene {
  const set = town();
  const houses = set.buildings.splice(0);
  const people = set.units.splice(0);
  const early: Partial<Record<BuildingKey, number>> = { keep: -0.1, well: 0.05, sandstone_wall: 0.16, round_tower: 0.24, square_tower: 0.28, gatehouse: 0.34, mosque: 0.5 };
  const due = houses.map((house) => {
    const { key } = BUILDINGS[house.kind]!;
    const away = Math.hypot(house.x - 64, house.y - 62);
    const begin = key === "sandstone_wall" ? early[key]! + (Math.atan2(house.y - 61, house.x - 65) / Math.PI + 1) * 0.13 : early[key] ?? 0.18 + Math.min(0.5, away / 60) + hash(house.id, 3) * 0.12;
    return { house, begin: begin * seconds, takes: (key === "keep" || key === "mosque" ? 0.3 : 0.15) * seconds };
  });
  const arrive = people.map((soul, i) => ({ soul, at: (0.12 + hash(i, 5) * 0.75) * seconds }));
  return {
    size: set.size,
    view(tick) {
      const now = tick / 20;
      for (const { house, begin, takes } of due) {
        if (now < begin) continue;
        if (!set.buildings.includes(house)) set.buildings.push(house);
        house.progress = Math.min(255, Math.max(2, Math.round(((now - begin) / takes) * 255)));
      }
      for (const { soul, at } of arrive) if (now >= at && !set.units.includes(soul)) set.units.push(soul);
      return set.view(tick);
    },
  };
}

/** The guard before the gate, in ranks, with the commander walking past them. */
export function drill(): Scene {
  const set = town();
  // Nobody and nothing between the ranks and the lens.
  set.units.splice(0, set.units.length, ...set.units.filter((soul) => soul.flags & UnitFlag.onWall));
  clearYard(set);
  const ranks: readonly UnitKey[] = ["shieldman", "swordsman", "spearman", "spearman"];
  ranks.forEach((key, row) => { for (let i = 0; i < 14; i++) set.unit(key, 69 + i * 0.8, 80 + row * -0.95, { facing: SOUTH, ...(row === 1 ? { blow: Anim.attack, every: 40 } : {}) }); });
  for (let i = 0; i < 4; i++) set.unit("standard_bearer", 70.5 + i * 2.8, 76.8, { facing: SOUTH });
  set.unit("commander", 0, 0, { path: [[66, 81.5], [86, 81.5]], speed: 1.05, offset: 0.05 });
  return set;
}

/** Takes away what stands south of the wall. */
function clearYard(set: Fixture): void {
  const keep = set.buildings.filter((one) => one.y < 77 || one.x < 50);
  set.buildings.splice(0, set.buildings.length, ...keep);
}

/** Cuts down palms south of row `from`, so that the lens sees far. */
function bareYard(set: Fixture, share = 0.85, from = 76): void {
  for (let tile = from * set.size; tile < set.size * set.size; tile++) if (set.feature[tile] === Feature.palm && hash(tile) < share) set.feature[tile] = 0;
}

/** The archers on the south wall. */
export function guards(): Scene {
  const set = town();
  clearYard(set);
  bareYard(set, 1, 64);
  return set;
}

/** Merchants come home through the open gate. */
export function trade(): Scene {
  const set = town();
  bareYard(set, 1);
  set.units.splice(0, set.units.length, ...set.units.filter((soul) => soul.flags & UnitFlag.onWall || (UNITS[soul.kind]!.key === "villager" && soul.y < 76 * UNIT)));
  for (let i = 0; i < 4; i++) set.unit("caravan", 0, 0, { path: [[65.6, 104], [65.6, 60]], speed: 0.75, offset: 0.16 - i * 0.03 });
  for (let i = 0; i < 5; i++) set.unit(i % 2 ? "villager" : "scout", 0, 0, { path: [[64.2 + (i % 2) * 2.8, 104], [65.2 + (i % 2), 60]], speed: 0.75, offset: 0.175 - i * 0.025 });
  return set;
}

/** The guards see the army come: a dark line at the edge of the land. */
export function horizon(): Scene {
  const set = town();
  set.units.splice(0, set.units.length, ...set.units.filter((soul) => soul.flags & UnitFlag.onWall));
  clearYard(set);
  bareYard(set, 1, 64);
  for (let i = 0; i < 620; i++) {
    const [x, y] = [30 + (i % 124) * 0.62 + hash(i, 1) * 0.5, 119 + Math.floor(i / 124) * 1.3 + hash(i, 2) * 0.4];
    set.unit((["spearman", "swordsman", "shieldman", "lancer", "spearman"] as const)[Math.floor(i / 124)]!, 0, 0, { owner: 1, path: [[x, y], [x, y - 60]], speed: 0.9, offset: 0 });
  }
  for (let i = 0; i < 24; i++) set.unit("standard_bearer", 0, 0, { owner: 1, path: [[31 + i * 3.2, 118], [31 + i * 3.2, 58]], speed: 0.9, offset: 0 });
  return set;
}

/** One army on the march, banners first. */
export async function host(owner: number): Promise<Scene> {
  const play = await Play.open(96);
  play.clear(() => [Terrain.sand]);
  const column: readonly [UnitKey, number, number, number][] = [
    ["commander", 1, 0, 0], ["standard_bearer", 7, 2, 0], ["royal_guard", 24, 5, 0], ["halberdier", 24, 11, -4], ["shieldman", 24, 11, 4], ["spearman", 24, 17, -4], ["swordsman", 24, 17, 4],
    ["heavy_infantry", 24, 23, -4], ["spearman", 24, 23, 4], ["archer", 24, 29, -4], ["longbowman", 24, 29, 4], ["lancer", 14, 8, -14], ["heavy_cavalry", 14, 8, 14], ["lancer", 14, 17, -14], ["desert_rider", 14, 17, 14],
  ];
  const troops = column.map(([key, count, back, side]) => ({ ids: play.muster(owner, key, count, 42 - back, 48 + side), back, side }));
  play.start();
  for (const { ids, back, side } of troops) play.send(owner, ids, 44 - back, 48 + side, { formation: Formation.square });
  play.run(13);
  for (const { ids, back, side } of troops) play.send(owner, ids, 90 - back, 48 + side, { formation: Formation.square });
  return play;
}

/** The castle for a fight: nothing before the walls but sand, and `gaps` where the south wall is already down. */
async function besieged(gaps: readonly number[] = []): Promise<Play> {
  const play = await Play.castle({
    leave: (key, x, y) => (y >= 77 && x >= 48) || key === "fishing_dock" || (key === "sandstone_wall" && y === 75 && gaps.includes(x)),
    bare: (_, y) => y >= 76,
  });
  // The other realm is somewhere else.
  play.build("keep", 1, 118, 8);
  for (const x of [54, 56, 58, 60, 68, 76]) play.muster(0, "archer", 1, x, 75);
  return play;
}

/** An army storms the castle through a breach east of the gate, and the garrison stands in its way. */
export async function assault(): Promise<Scene> {
  const play = await besieged([70, 71, 72, 73]);
  const guards = [...play.muster(0, "shieldman", 30, 71, 72), ...play.muster(0, "swordsman", 50, 71, 69), ...play.muster(0, "spearman", 30, 70, 66), ...play.muster(0, "royal_guard", 12, 66, 66)];
  const waves = [
    [...play.muster(1, "swordsman", 70, 71, 86), ...play.muster(1, "standard_bearer", 2, 71, 89)], play.muster(1, "halberdier", 50, 72, 93), [...play.muster(1, "heavy_infantry", 50, 70, 100), ...play.muster(1, "standard_bearer", 2, 71, 97)],
    play.muster(1, "shieldman", 60, 60, 96), play.muster(1, "spearman", 60, 82, 96),
  ];
  const fire = [...play.muster(1, "fire_archer", 40, 58, 86), ...play.muster(1, "fire_archer", 40, 82, 86)];
  const engines = [...play.muster(1, "trebuchet", 1, 54, 95), ...play.muster(1, "trebuchet", 1, 88, 94)];
  play.muster(1, "battering_ram", 1, 65, 84).forEach((ram) => rams.push(ram));
  play.start();
  play.storm(1, engines, 77, 75);
  play.storm(1, rams.splice(0), 65, 75);
  play.send(1, fire, 68, 72, { attack: true });
  waves.forEach((wave, i) => play.cue(i * 1.5, () => play.send(1, wave, 71 + (i > 2 ? (i - 3.5) * 2 : 0), 68, { attack: true, formation: Formation.column })));
  play.hold(0, guards);
  return play;
}
const rams: number[] = [];

/** Engines in a line throw at the castle. */
export async function battery(): Promise<Scene> {
  const play = await besieged();
  const engines = [56, 62, 68, 74, 80].flatMap((x) => play.muster(1, "trebuchet", 1, x, 95));
  for (const x of [59, 71, 77]) play.muster(1, "engineer", 3, x, 97);
  play.muster(1, "heavy_infantry", 40, 66, 101);
  play.start();
  play.storm(1, engines, 71, 75);
  return play;
}

/** Stones strike the south wall, one piece after the other falls. By hand, because the blows have to come when the camera looks. */
export function breach(): Scene {
  const set = town();
  set.units.splice(0, set.units.length, ...set.units.filter((soul) => soul.flags & UnitFlag.onWall && (soul.x < 69 * UNIT || soul.x > 74 * UNIT)));
  clearYard(set);
  bareYard(set);
  const wall = (x: number) => set.buildings.findIndex((one) => one.x === x && one.y === 75);
  for (const one of set.buildings) if (one.y === 75 && one.x > 67 && one.x < 77) one.hp = 120;
  const blows = [[0.9, [71, 72]], [1.9, [70]], [2.9, [73, 74]]] as const;
  return {
    size: set.size,
    view(tick) {
      for (const [at, pieces] of blows) {
        const hit = Math.round(at * 10) * 2;
        if (tick === hit - 30) set.shots.push({ id: set.ids++, kind: ProjectileKind.boulder, owner: 1, start: tick, ticks: 30, from: [pieces[0] + 4, 96, 4], to: [pieces[0] + 0.5, 75.6, 2.6] });
        if (tick !== hit) continue;
        for (const x of pieces) {
          const [gone] = set.buildings.splice(wall(x), 1);
          for (const kind of [EventKind.buildingDestroyed, EventKind.wallBreached]) set.event(tick, kind, (gone!.x + 0.5) * UNIT, (gone!.y + 0.5) * UNIT, gone!.kind, gone!.id);
        }
      }
      return set.view(tick);
    },
  };
}

/** Ranks of archers loose burning arrows together, again and again, and the houses behind the wall begin to burn. By hand, for the timing. */
export function volley({ first = 1, every = 2.2, ranks = 4, wide = 40 } = {}): Scene {
  const set = town();
  set.units.splice(0, set.units.length, ...set.units.filter((soul) => soul.flags & UnitFlag.onWall));
  clearYard(set);
  bareYard(set);
  const archers = Array.from({ length: ranks * wide }, (_, i) => set.unit("fire_archer", 66 + ((i % wide) - wide / 2) * 0.85 + hash(i, 1) * 0.25, 94 + Math.floor(i / wide) * 1.1 + hash(i, 2) * 0.2, { owner: 1, facing: 188 + Math.floor(hash(i, 3) * 8) }));
  const roofs = set.buildings.filter((one) => one.y < 74 && one.x > 53 && one.x < 78 && ["house", "market", "barracks", "granary", "tavern"].includes(BUILDINGS[one.kind]!.key));
  return {
    size: set.size,
    view(tick) {
      const since = tick - Math.round(first * 10) * 2;
      const round = Math.round(every * 10) * 2;
      const beat = since < 0 ? -1 : since % round;
      for (const one of archers) one.anim = beat >= 0 && beat < 14 ? Anim.shoot : Anim.idle;
      // Not quite all at once: a few let go early, a few late.
      archers.forEach((one, i) => {
        if (beat !== 6 + Math.floor(hash(i, tick >> 5) * 4) * 2) return;
        set.shots.push({ id: set.ids++, kind: ProjectileKind.fireArrow, owner: 1, start: tick, ticks: 48, from: [one.x / UNIT, one.y / UNIT, 2.4], to: [52 + hash(i, tick) * 28, 52 + hash(i, tick + 9) * 21, 2.4] });
      });
      if (since > 48) roofs.forEach((one, i) => { if (hash(i, 4) < (since - 40) / 160) one.fire = Math.min(230, one.fire + 6); });
      return set.view(tick);
    },
  };
}

/** The garrison's riders break out of the open gate into the foot that waits there. */
export async function sally(): Promise<Scene> {
  const play = await besieged();
  const riders = [...play.muster(0, "mounted_commander", 1, 65, 73), ...play.muster(0, "lancer", 30, 65, 66), ...play.muster(0, "heavy_cavalry", 20, 65, 60), ...play.muster(0, "light_cavalry", 20, 65, 56)];
  const foot = [...play.muster(1, "spearman", 40, 62, 98), ...play.muster(1, "swordsman", 50, 70, 98), ...play.muster(1, "archer", 40, 66, 104)];
  play.start();
  play.send(1, foot, 66, 84, { attack: true });
  play.send(0, riders, 66, 104, { attack: true, formation: Formation.column });
  return play;
}

/** Riders out of the desert fall on a caravan. */
export async function raid(): Promise<Scene> {
  const play = await Play.open(96);
  play.clear((x, y) => (hash(x, y) < 0.012 && Math.abs(y - 48) > 5 ? [Terrain.sand, 8, Feature.palm, 60] : [Math.sin(x * 0.21 + 1) * Math.cos(y * 0.17) > 0.55 ? Terrain.dune : Terrain.sand]));
  // Caravans find their own way and take no orders. This one rests.
  for (let i = 0; i < 6; i++) play.muster(1, "caravan", 1, 46 + i * 2.2, 48 + (i % 2));
  const guards = play.muster(1, "spearman", 10, 53, 45);
  const riders = play.muster(0, "desert_rider", 16, 66, 30);
  const bows = play.muster(0, "mounted_archer", 14, 72, 38);
  play.start();
  play.send(1, guards, 55, 43);
  play.send(0, riders, 50, 49, { attack: true, formation: Formation.wedge });
  play.send(0, bows, 54, 46, { attack: true, formation: Formation.loose });
  return play;
}

/** The castle on the morning after: a hole in the wall, smoke, and a banner on the rubble. */
export function after(): Scene {
  const set = town();
  set.units.splice(0, set.units.length, ...set.units.filter((soul) => soul.flags & UnitFlag.onWall && (soul.x < 67 * UNIT || soul.x > 75 * UNIT)));
  clearYard(set);
  bareYard(set);
  for (const one of set.buildings) if (one.y >= 74 && one.y <= 76) one.hp = 110;
  set.unit("standard_bearer", 71.9, 75.4, { facing: 70, lift: 0.95 * UNIT, flags: UnitFlag.onWall });
  for (const [x, y] of [[68.7, 77.4], [69.7, 77.9], [73.4, 77.6], [74.8, 78.3], [67.9, 78.4]] as const) set.unit("shieldman", x, y, { facing: 60 + Math.floor(x * 7) % 12 });
  for (const [x, y] of [[68.3, 79.6], [75.9, 79.2]] as const) set.unit("spearman", x, y, { facing: 62 });
  return {
    size: set.size,
    view(tick) {
      if (tick === 2) for (const x of [70, 71, 72, 73]) {
        const [gone] = set.buildings.splice(set.buildings.findIndex((one) => one.x === x && one.y === 75), 1);
        set.event(tick, EventKind.buildingDestroyed, (gone!.x + 0.5) * UNIT, (gone!.y + 0.5) * UNIT, gone!.kind, gone!.id);
      }
      return set.view(tick);
    },
  };
}

// Night -------------------------------------------------------------------------------------------------------------------

/** Where the besiegers have lit their fires, in metres. */
export const FIRES: readonly (readonly [x: number, z: number])[] = Array.from({ length: 700 }, (_, i) => {
  const turn = -0.35 + hash(i, 1) * 3.85;
  const away = 74 + hash(i, 2) ** 0.7 * 78;
  return [131 + Math.cos(turn) * away * 1.05, 122 + Math.sin(turn) * away * 0.86] as const;
}).filter(([x, z], i, all) => x > 8 && x < 248 && z < 250 && (z > 172 || x < 84 || x > 186) && !all.slice(0, i).some(([a, b]) => Math.hypot(a - x, b - z) < 7.5));

const quiet = (set: Fixture): Fixture => {
  set.units.splice(0, set.units.length, ...set.units.filter((soul) => soul.flags & UnitFlag.onWall));
  for (const one of set.buildings) { if (BUILDINGS[one.kind]!.key === "gatehouse") one.flags = 0; one.workers = 0; }
  return set;
};

/** The last night: an army around its fires, as far as one can see. */
export function camp(): Scene {
  const set = quiet(town());
  clearYard(set);
  bareYard(set);
  const kinds: readonly UnitKey[] = ["spearman", "swordsman", "archer", "halberdier", "heavy_infantry"];
  FIRES.forEach(([x, z], i) => {
    for (let k = 0; k < 4; k++) {
      const turn = hash(i, k) * 1.2 + k * 1.57;
      set.unit(kinds[(i + k) % kinds.length]!, x / 2 + Math.cos(turn) * 0.95, z / 2 + Math.sin(turn) * 0.95, { owner: 1, facing: Math.round((turn / Math.PI / 2 + 0.5) * 256) & 255 });
    }
  });
  return set;
}

/** Inside the walls, where nobody sleeps. */
export function awake(): Scene {
  const set = quiet(town());
  for (const one of set.buildings) if (["bakery", "granary", "blacksmith"].includes(BUILDINGS[one.kind]!.key)) one.workers = 2;
  // Bread and wheat go into the granary.
  for (let i = 0; i < 5; i++) set.unit("villager", 0, 0, { path: [[62.5, 66.5], [60.4, 62.6], [57.6, 63.7]], speed: 0.9, offset: i / 5, carrying: i % 2 ? 7 : 5 });
  set.unit("villager", 58.7, 64.4, { anim: Anim.work, facing: 200 });
  set.unit("villager", 46.6, 60.8, { anim: Anim.work, facing: 190 });
  set.unit("villager", 48.2, 60.7, { anim: Anim.work, facing: 200 });
  set.unit("villager", 0, 0, { path: [[49.5, 62.5], [47.6, 61.1]], speed: 0.8, offset: 0.1, carrying: 5 });
  // Men at arms wait in the yard, and the medic goes from one to the next.
  const resting: readonly UnitKey[] = ["swordsman", "spearman", "shieldman", "archer", "halberdier", "militia"];
  for (let i = 0; i < 12; i++) set.unit(resting[i % 6]!, 62.2 + (i % 6) * 0.95 + hash(i, 1) * 0.2, 71.2 + Math.floor(i / 6) * 1.1, { facing: 40 + Math.floor(hash(i, 2) * 40) });
  set.unit("medic", 0, 0, { path: [[61.4, 73.6], [69.4, 73.4]], speed: 0.75, offset: 0.02 });
  return set;
}

/** People on the south wall. `lit` says when each of them lights an arrow and `loose` when they shoot, in seconds. */
export function watch({ lit, loose, commander = false, host = false }: { lit?: (place: number) => number; loose?: number; commander?: boolean; host?: boolean } = {}): Scene {
  const set = quiet(town());
  set.units.length = 0;
  clearYard(set);
  bareYard(set, 1, 64);
  const places = Array.from({ length: 32 }, (_, i) => 54 + i * 0.72).filter((x) => x < 63.6 || x > 67.2);
  const archers = places.map((x, i) => set.unit("archer", x, 75.62, { lift: 2 * UNIT, flags: UnitFlag.onWall, facing: 60 + Math.floor(hash(i, 1) * 9) }));
  if (commander) set.unit("commander", 0, 0, { path: [[63.2, 75.25], [53.4, 75.25]], speed: 0.95, offset: 0.06, lift: 2 * UNIT, flags: UnitFlag.onWall });
  if (host) for (let i = 0; i < 840; i++) set.unit(i % 40 === 7 ? "standard_bearer" : (["shieldman", "spearman", "swordsman"] as const)[i % 3]!, 41 + (i % 84) * 0.62 + hash(i, 1) * 0.25, 90 + Math.floor(i / 84) * 1.05 + hash(i, 2) * 0.3, { owner: 1, facing: 192 });
  const burning = UNITS.findIndex((def) => def.key === "fire_archer");
  return {
    size: set.size,
    view(tick) {
      if (lit) archers.forEach((one, i) => { if (tick / 20 > lit(places[i]!)) one.kind = burning; });
      if (loose !== undefined) {
        const beat = (tick - Math.round(loose * 10) * 2) % 46;
        const shooting = tick >= loose * 20 && beat < 14;
        archers.forEach((one, i) => {
          one.anim = shooting ? Anim.shoot : Anim.idle;
          // Each of them stands for those behind.
          if (tick >= loose * 20 && beat === 6) for (let k = 0; k < 6; k++) set.shots.push({ id: set.ids++, kind: ProjectileKind.fireArrow, owner: 0, start: tick + (k >> 1) * 2, ticks: 40, from: [places[i]!, 75.9, 5.1], to: [48 + hash(i * 6 + k, tick) * 37, 90 + hash(i * 6 + k, tick + 9) * 12, 0.6] });
        });
      }
      return set.view(tick);
    },
  };
}
