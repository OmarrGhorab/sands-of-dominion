import { BUILDINGS, UNITS, type BuildingKey, type UnitKey } from "../src/generated/data";
import {
  ABI_VERSION, Anim, BuildingFlag, BuildingRecord, EventKind, EventRecord, Feature, Fog, NEUTRAL, PlayerRecord, ProjectileKind, ProjectileRecord, Terrain,
  TileRecord, UnitFlag, UnitRecord, ViewHeaderRecord,
} from "../src/generated/interface";
import { View } from "../src/game/view";
import { hash } from "../src/renderer/scale";

/**
 * Hand-made views for working on the renderer without a simulation. Nothing here follows the rules of the game; it only
 * has to be valid `View` words that look like a busy settlement.
 */
const U = 1024;
const WALL_TOP = 2 * U;
/** Goods by id, for loads. */
const WOOD = 1;
const STONE = 2;
const WATER = 4;
const WHEAT = 5;

interface Soul {
  id: number; kind: number; owner: number; anim: number; flags: number; x: number; y: number; lift: number; facing: number; carrying: number; hp: number; morale: number;
  /** Corner points in tiles of a loop that it walks, and its speed in tiles per second. */
  path?: [number, number][]; speed?: number; offset?: number;
  /** A blow it repeats, and the ticks from one to the next. */
  blow?: number; every?: number;
}
interface House { id: number; kind: number; owner: number; rotation: number; flags: number; x: number; y: number; hp: number; progress: number; fire: number; work: number; workers: number; stock: number; good: number }
interface Shot { id: number; kind: number; owner: number; start: number; ticks: number; from: [number, number, number]; to: [number, number, number] }

export type Scenario = "settlement" | "siege" | "stress" | "fog" | "parade" | "bare";

export class Fixture {
  readonly terrain: Uint8Array;
  readonly height: Uint8Array;
  readonly feature: Uint8Array;
  readonly amount: Uint8Array;
  readonly units: Soul[] = [];
  readonly buildings: House[] = [];
  weather = 0;
  /** From 0 to 255. Every soldier has a torch. */
  night = 0;
  /** The mode word, the weather to come and the tick it comes at. */
  sky: [options: number, next: number, at: number] = [0, 0, 0];
  season = 0;
  /** Of the people, 0 to 100. */
  mood = 72;
  shots: Shot[] = [];
  private events: number[][] = [];
  private changed = new Set<number>();
  ids = 1;
  private first = true;

  constructor(readonly scenario: Scenario, readonly size = 128) {
    this.terrain = new Uint8Array(size * size);
    this.height = new Uint8Array(size * size).fill(8);
    this.feature = new Uint8Array(size * size);
    this.amount = new Uint8Array(size * size);
    if (scenario === "parade") this.parade();
    else if (scenario === "bare") this.terrain.fill(Terrain.sand);
    else {
      this.land();
      this.settlement();
      this.plants();
    }
    if (scenario === "stress") this.crowd();
  }

  /** The world at a tick. Ticks must not go backwards. */
  view(tick: number): View {
    for (const soul of this.units) this.walk(soul, tick);
    if (this.scenario === "siege") this.siege(tick);
    const tiles = this.first ? [...this.terrain.keys()] : [...this.changed];
    const shots = this.shots.filter((shot) => tick < shot.start + shot.ticks);
    for (const shot of this.shots) if (tick >= shot.start + shot.ticks) this.event(tick, EventKind.impact, shot.to[0] * U, shot.to[1] * U, shot.kind, 0);
    this.shots = shots;
    const fog = Math.ceil((this.size * this.size) / 16);
    const words = new Int32Array(
      ViewHeaderRecord.words + this.units.length * UnitRecord.words + this.buildings.length * BuildingRecord.words + shots.length * ProjectileRecord.words
      + this.events.length * EventRecord.words + tiles.length * TileRecord.words + fog + 2 * PlayerRecord.words,
    );
    words.set([ABI_VERSION, tick, 0, this.size, this.units.length, this.buildings.length, shots.length, this.events.length, tiles.length, fog, 2, this.season, 14, this.weather, NEUTRAL, 0, 0, 0, 0, 0, 0, 0, 0, 0, this.sky[0], this.night, this.night ? 1 : 0, this.sky[1], this.sky[2]]);
    let at: number = ViewHeaderRecord.words;
    const put = (...record: number[]) => { words.set(record, at); at += record.length; };
    for (const u of this.units) {
      const ground = this.height[Math.floor(u.y / U) * this.size + Math.floor(u.x / U)]! * 256;
      put(u.id, u.kind | (u.owner << 8) | (u.anim << 16) | ((u.flags | (this.night && UNITS[u.kind]!.class !== "civilian" ? UnitFlag.torch : 0)) << 24), u.x, u.y, (ground + u.lift) | (u.facing << 16) | (u.carrying << 24), u.hp | (u.morale << 8) | (200 << 16) | (1 << 24));
    }
    for (const b of this.buildings) {
      const work = BUILDINGS[b.kind]!.role === "farm" ? b.work : b.work && (tick * 3 + b.id * 40) % 256;
      put(b.id, b.kind | (b.owner << 8) | (b.rotation << 16) | (b.flags << 24), b.x | (b.y << 16), b.hp | (b.progress << 8) | (b.workers << 16) | (b.fire << 24), b.stock | (b.good << 16) | (work << 24));
    }
    for (const s of shots) {
      const progress = Math.min(65535, Math.round((Math.max(0, tick - s.start) / s.ticks) * 65535));
      put(s.id, s.kind | (s.owner << 8) | (progress << 16), s.from[0] * U, s.from[1] * U, s.to[0] * U, s.to[1] * U, (s.from[2] * U) | ((s.to[2] * U) << 16));
    }
    for (const event of this.events) put(...event);
    for (const tile of tiles) put(tile, this.terrain[tile]! | (this.height[tile]! << 8) | (this.feature[tile]! << 16) | (this.amount[tile]! << 24));
    for (let word = 0; word < fog; word++) {
      let bits = 0;
      for (let i = 0; i < 16; i++) bits |= this.sight(word * 16 + i) << (i * 2);
      put(bits);
    }
    for (const id of [0, 1]) { words[at] = id | (id << 8) | (1 << 16) | (1 << 24); words[at + 76] = this.mood; at += PlayerRecord.words; }
    this.events = [];
    this.changed.clear();
    this.first = false;
    return new View(words);
  }

  private sight(tile: number): number {
    if (this.scenario !== "fog") return Fog.visible;
    const d = Math.hypot((tile % this.size) - 62, Math.floor(tile / this.size) - 62);
    return d < 22 ? Fog.visible : d < 32 ? Fog.explored : Fog.hidden;
  }

  // Map ------------------------------------------------------------------------------------------------------------------

  paint(x: number, y: number, terrain: number): void {
    if (x >= 0 && y >= 0 && x < this.size && y < this.size) this.terrain[y * this.size + x] = terrain;
  }

  private river(x: number): number {
    return 31 + Math.sin(x * 0.085) * 4.5 + Math.sin(x * 0.19 + 1) * 1.6 + Math.max(0, x - 82) * 0.75;
  }

  private land(): void {
    const { size } = this;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const tile = y * size + x;
      const wave = Math.sin(x * 0.11 + 2) * Math.cos(y * 0.13) + Math.sin(x * 0.05 - y * 0.07) * 0.8;
      if (wave > 0.75) this.terrain[tile] = Terrain.dune;
      const off = Math.abs(y - this.river(x % 128));
      if (off < 11) this.terrain[tile] = hash(x, y) < 0.95 - off * 0.07 ? Terrain.grass : Terrain.sand;
      if (off < 6.3) this.terrain[tile] = Terrain.grass;
      if (off < 5.2) this.terrain[tile] = Terrain.shallow;
      if (off < 4) this.terrain[tile] = Terrain.water;
      if (off < 2.2) this.terrain[tile] = Terrain.deep;
      // A rocky bluff behind the quarry.
      const bluff = Math.hypot((x - 36) * 0.8, y - 84) + Math.sin(x * 0.7) + Math.cos(y * 0.9);
      if (bluff < 10) { this.terrain[tile] = Terrain.rock; this.height[tile] = bluff < 4.5 ? 20 : bluff < 7 ? 15 : 10; }
      const mesa = Math.hypot(x - 104, (y - 96) * 1.2) + Math.sin(x * 0.5) * 1.5;
      if (mesa < 14) { this.terrain[tile] = Terrain.cliff; this.height[tile] = mesa < 8 ? 24 : mesa < 11 ? 18 : 12; }
    }
    const road = (points: [number, number][], width = 1) => {
      for (let i = 1; i < points.length; i++) {
        const [a, b] = [points[i - 1]!, points[i]!];
        const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 2);
        for (let s = 0; s <= steps; s++) for (let w = 0; w < width; w++) for (let v = 0; v < width; v++) this.paint(Math.round(a[0] + ((b[0] - a[0]) * s) / steps) + w, Math.round(a[1] + ((b[1] - a[1]) * s) / steps) + v, Terrain.road);
      }
    };
    road([[65, 77], [65, 92], [74, 104], [88, 122]], 2);
    road([[65, 84], [52, 82], [46, 72], [44, 60], [43, 48]]);
    road([[65, 84], [84, 82], [90, 70], [90, 58]]);
    road([[65, 76], [65, 62]], 2);
    road([[56, 70], [76, 70]]);
    for (const [x, y, w, h] of [[28, 46, 16, 20]] as const) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (this.terrain[(y + j) * size + x + i] !== Terrain.road) this.paint(x + i, y + j, Terrain.fertile);
  }

  private plants(): void {
    const { size } = this;
    const taken = new Uint8Array(size * size);
    for (const b of this.buildings) {
      const [w, h] = BUILDINGS[b.kind]!.size;
      for (let j = -1; j <= Math.max(w, h); j++) for (let i = -1; i <= Math.max(w, h); i++) taken[(b.y + j) * size + b.x + i] = 1;
    }
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const tile = y * size + x;
      const terrain = this.terrain[tile]!;
      const roll = hash(x + 500, y + 900);
      const grow = (feature: number, amount: number) => { this.feature[tile] = feature; this.amount[tile] = amount; };
      if (taken[tile] || terrain === Terrain.road || (terrain >= Terrain.shallow && terrain <= Terrain.deep)) continue;
      const grove = Math.sin(x * 0.4 + 1) * Math.cos(y * 0.37) * 0.25;
      if (terrain === Terrain.grass) { if (roll < 0.34 + grove) grow(Feature.palm, 60 + roll * 400); else if (roll < 0.52) grow(Feature.bush, 20); else if (roll < 0.57) grow(Feature.tree, 100); }
      else if (terrain === Terrain.rock || terrain === Terrain.cliff) { if (roll < 0.2) grow(Feature.stone, 200); else if (roll < 0.23) grow(Feature.iron, 200); }
      else if (terrain === Terrain.sand) { const near = Math.hypot(x - 64, y - 62); if (roll < (near < 34 ? 0.075 + Math.max(0, grove) * 0.5 : 0.025)) grow(Feature.palm, 90); else if (roll < (near < 34 ? 0.16 : 0.07)) grow(Feature.bush, 20); else if (roll > 0.9985) grow(Feature.ruin, 100); else if (roll > 0.997) grow(Feature.game, 3); }
      else if (terrain === Terrain.dune && roll < 0.01) grow(Feature.bush, 10);
    }
  }

  // Buildings -------------------------------------------------------------------------------------------------------------

  build(key: BuildingKey, x: number, y: number, rotation = 0, over: Partial<House> = {}): House {
    const kind = BUILDINGS.findIndex((def) => def.key === key);
    const made = { id: this.ids++, kind, owner: 0, rotation, flags: BuildingFlag.connected, x, y, hp: 255, progress: 255, fire: 0, work: 120, workers: 2, stock: 30, good: 1, ...over };
    this.buildings.push(made);
    return made;
  }

  private settlement(): void {
    // The fortress: towers on the corners, walls between them, one gate to the south.
    const [west, north, east, south] = [52, 46, 79, 75];
    const wall = (x: number, y: number) => this.build("sandstone_wall", x, y);
    for (let x = west + 2; x < east - 1; x++) { if (Math.abs(x - 65) > 1) wall(x, south); if (Math.abs(x - 65) > 1) wall(x, north); }
    for (let y = north + 2; y < south - 1; y++) { if (Math.abs(y - 61) > 1) { wall(west, y); wall(east, y); } }
    for (const [x, y] of [[west, north], [east, north], [west, south], [east, south]] as const) this.build("round_tower", x - 1, y - 1);
    this.build("square_tower", west - 1, 60, 1);
    this.build("square_tower", east - 1, 60, 3);
    this.build("square_tower", 64, north - 1, 2);
    this.build("gatehouse", 64, south - 1, 0, { flags: BuildingFlag.gateOpen });
    this.build("stairs", 60, south - 1);
    this.build("keep", 62, 50);
    this.build("market", 69, 65);
    this.build("well", 61, 64);
    this.build("barracks", 55, 50, 0);
    this.build("house", 56, 57); this.build("house", 56, 64, 1); this.build("house", 59, 69);
    this.build("house", 55, 69, 1); this.build("mosque", 72, 50); this.build("house", 73, 57); this.build("tavern", 74, 61, 1);
    this.build("garden", 69, 58); this.build("house", 70, 62); this.build("house", 60, 60); this.build("house", 73, 70, 1); this.build("shrine", 58, 54); this.build("granary", 56, 60, 1); this.build("public_square", 64, 59);
    // Outside: farms and food to the west, industry to the south-west, a quay on the river.
    this.build("wheat_farm", 30, 48, 0, { work: 230 }); this.build("wheat_farm", 36, 48, 0, { work: 205 }); this.build("wheat_farm", 30, 54, 0, { work: 170 }); this.build("wheat_farm", 36, 54, 0, { work: 245 });
    this.build("orchard", 31, 61, 0, { work: 200 });
    this.build("windmill", 45, 51); this.build("bakery", 46, 58); this.build("livestock_farm", 37, 61);
    this.build("house", 47, 64); this.build("house", 48, 69, 1); this.build("house", 44, 67); this.build("house", 56, 79); this.build("house", 60, 80, 2); this.build("house", 51, 78);
    this.build("stone_quarry", 41, 76); this.build("lumber_camp", 55, 41); this.build("warehouse", 46, 75);
    this.build("stable", 70, 79); this.build("archery_range", 77, 79); this.build("blacksmith", 84, 73, 1); this.build("siege_workshop", 86, 77);
    this.build("fishing_dock", 70, 36, 2); this.build("house", 84, 60); this.build("house", 88, 62, 1); this.build("house", 84, 66); this.build("shrine", 88, 66);
    this.build("house", 88, 70); this.build("house", 80, 86, 1); this.build("house", 84, 88); this.build("house", 56, 84, 1); this.build("house", 46, 82); this.build("house", 92, 70, 0, { progress: 120 });
    this.build("trading_post", 92, 74, 0, { owner: 0 });
    // Flatten the ground under everything.
    for (const b of this.buildings) { const [w, h] = BUILDINGS[b.kind]!.size; for (let j = 0; j < Math.max(w, h); j++) for (let i = 0; i < Math.max(w, h); i++) this.height[(b.y + j) * this.size + b.x + i] = 8; }
    this.people();
  }

  // People ----------------------------------------------------------------------------------------------------------------

  unit(key: UnitKey, x: number, y: number, over: Partial<Soul> = {}): Soul {
    const kind = UNITS.findIndex((def) => def.key === key);
    const made = { id: this.ids++, kind, owner: 0, anim: Anim.idle as number, flags: 0, x: x * U, y: y * U, lift: 0, facing: 64, carrying: 0, hp: 255, morale: 200, ...over };
    this.units.push(made);
    return made;
  }

  private people(): void {
    const foot: UnitKey[] = ["swordsman", "spearman", "shieldman"];
    for (let i = 0; i < 30; i++) this.unit(foot[Math.floor(i / 10)]!, 67.5 + (i % 10) * 0.75, 87 + Math.floor(i / 10) * 0.95);
    for (let i = 0; i < 5; i++) this.unit(i === 2 ? "mounted_commander" : "light_cavalry", 77 + i * 1.3, 87.6);
    this.unit("standard_bearer", 71, 90.3);
    this.unit("catapult", 79, 91, { facing: 64 });
    const wallArcher = (x: number, y: number, facing: number) => this.unit("archer", x, y, { lift: WALL_TOP, flags: UnitFlag.onWall, facing });
    for (const x of [56.5, 58.5, 61.5, 69.5, 71.5, 74.5]) wallArcher(x, 75.5, 64);
    for (const y of [51.5, 55.5, 66.5, 70.5]) wallArcher(79.5, y, 0);
    for (const y of [54.5, 68.5]) wallArcher(52.5, y, 128);
    for (const [x, y] of [[52.5, 75.5], [79.5, 75.5], [79.5, 46.5]] as const) this.unit("archer", x, y, { lift: 6 * U, flags: UnitFlag.onWall, facing: 96 });
    const routes: [[number, number][], number, number][] = [
      [[[56, 42.5], [47, 46], [43.5, 50], [44.5, 62], [47, 73], [47.5, 78.5]], WOOD, 5],
      [[[43, 79.5], [47.5, 78.5]], STONE, 4],
      [[[38, 53.5], [43.5, 54], [45.5, 56.5]], WHEAT, 5],
      [[[62, 66.5], [68, 70.5], [65.5, 74], [65.5, 82]], WATER, 5],
      [[[56, 70.5], [64, 70.5], [75, 70.5]], 0, 6],
      [[[65.5, 77], [65.5, 92], [66.5, 78]], 0, 4],
      [[[84.5, 62.5], [88, 65], [90.5, 72], [84, 82]], 0, 4],
    ];
    for (const [path, carrying, count] of routes) for (let i = 0; i < count; i++) this.unit("villager", 0, 0, { path, speed: 1.1 + hash(i, carrying) * 0.5, offset: (i + hash(i, 7) * 0.5) / count, carrying, facing: 0 });
    for (const [x, y] of [[32.3, 50.2], [34.1, 51.7], [38.4, 50.9], [32.9, 56.5], [38.6, 57.4], [42.4, 78.2], [43.1, 77.1], [56.4, 43.3]] as const) this.unit("villager", x, y, { anim: Anim.work, facing: Math.floor(hash(x * 10, y * 10) * 255) });
    for (let i = 0; i < 12; i++) this.unit("villager", 69.3 + hash(i, 1) * 3.4, 65.2 + hash(i, 2) * 3.6, { facing: Math.floor(hash(i, 3) * 255) });
    this.unit("caravan", 0, 0, { path: [[88, 122], [74, 104], [66, 92], [66, 84], [84, 82.6], [90, 75]], speed: 0.9, offset: 0.4 });
  }

  private walk(soul: Soul, tick: number): void {
    if (soul.blow !== undefined) soul.anim = (tick + soul.id * 3) % soul.every! < 14 ? soul.blow : Anim.idle;
    if (!soul.path) return;
    const loop = [...soul.path, ...soul.path.slice(1, -1).reverse(), soul.path[0]!];
    let total = 0;
    for (let i = 1; i < loop.length; i++) total += Math.hypot(loop[i]![0] - loop[i - 1]![0], loop[i]![1] - loop[i - 1]![1]);
    let along = ((tick / 20) * soul.speed! + soul.offset! * total) % total;
    const outward = along < total / 2;
    for (let i = 1; i < loop.length; i++) {
      const [a, b] = [loop[i - 1]!, loop[i]!];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (along > length) { along -= length; continue; }
      const side = (hash(soul.id) - 0.5) * 0.9;
      const [dx, dy] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
      soul.x = Math.round((a[0] + dx * along - dy * side) * U);
      soul.y = Math.round((a[1] + dy * along + dx * side) * U);
      soul.facing = Math.round((Math.atan2(dy, dx) / (Math.PI * 2)) * 256) & 255;
      break;
    }
    soul.anim = soul.carrying && outward ? Anim.carry : Anim.walk;
  }

  /** Every kind of person and rider: a squad on the march, one who stands, and one who does what the kind does. */
  private parade(): void {
    this.terrain.fill(Terrain.sand);
    const kinds = UNITS.filter((def) => def.class !== "siege" && def.key !== "caravan");
    kinds.forEach((def, i) => {
      const mounted = def.class === "cavalry";
      const [x, y, gap] = [40 + Math.floor(i / 7) * 16, 50 + (i % 7) * 4, mounted ? 1.1 : 0.62];
      for (let k = 0; k < 8; k++) {
        const [dx, dy] = [Math.floor(k / 2) * gap * 1.3, (k % 2) * gap];
        this.unit(def.key, 0, 0, { path: [[x + dx, y + dy], [x + dx + 400, y + dy]], speed: def.speed, offset: 0, owner: i % 4 });
      }
      this.unit(def.key, x + 1, y + 2, { owner: i % 4, facing: 64 });
      const blow = "projectile" in def ? Anim.shoot : def.class === "civilian" || def.key === "medic" ? Anim.work : def.key === "engineer" ? Anim.repair : Anim.attack;
      this.unit(def.key, x + 3, y + 2, { owner: i % 4, facing: 32, blow, every: blow === Anim.work || blow === Anim.repair ? 14 : Math.round(def.cooldown * 20) });
      if (def.class === "civilian") this.unit(def.key, 0, 0, { owner: i % 4, carrying: WOOD, path: [[x + 5, y + 2], [x + 405, y + 2]], speed: def.speed, offset: 0 });
    });
  }

  private crowd(): void {
    const kinds: UnitKey[] = ["swordsman", "spearman", "shieldman", "archer", "heavy_infantry", "crossbowman", "light_cavalry", "halberdier", "longbowman", "lancer"];
    for (let i = 0; i < 2000; i++) {
      const squad = Math.floor(i / 50);
      const [x, y] = [30 + (squad % 8) * 9, 86 + Math.floor(squad / 8) * 7];
      const [dx, dy] = [(i % 10) * 0.7, (Math.floor(i / 10) % 5) * 0.8];
      const reach = 8 + (squad % 3) * 2;
      this.unit(kinds[squad % kinds.length]!, 0, 0, { owner: squad % 2, path: [[x + dx, y + dy], [x + dx + reach, y + dy]], speed: 1.4, offset: 0, hp: 120 + (i % 130) });
    }
    for (let i = 0; i < 1000; i++) {
      const x = 30 + hash(i, 11) * 62;
      const y = 44 + hash(i, 12) * 40;
      this.unit("villager", 0, 0, { path: [[x, y], [x + 4 + hash(i, 13) * 8, y + hash(i, 14) * 6]], speed: 1 + hash(i, 15), offset: hash(i, 16), carrying: i % 3 ? 0 : 1 + (i % 11) });
    }
  }

  // Siege -----------------------------------------------------------------------------------------------------------------

  event(tick: number, kind: number, x: number, y: number, a = 0, b = 0): void {
    this.events.push([tick, kind | (a << 16), Math.round(x), Math.round(y), b]);
  }

  private siege(tick: number): void {
    if (this.first) {
      for (let i = 0; i < 60; i++) this.unit(i % 3 ? "swordsman" : "archer", 66 + (i % 12) * 0.8, 78.4 + Math.floor(i / 12) * 1.1, { owner: 1, anim: i % 3 ? Anim.attack : Anim.shoot, facing: 192, hp: 90 + (i * 37) % 160, morale: i % 9 ? 160 : 10, flags: i % 9 ? 0 : UnitFlag.broken });
      this.unit("trebuchet", 72, 90, { owner: 1, anim: Anim.shoot, facing: 192 });
      this.unit("battering_ram", 65.5, 78.6, { owner: 1, anim: Anim.attack, facing: 192 });
      for (const b of this.buildings) if (BUILDINGS[b.kind]!.key === "house" && b.x < 62) { b.fire = 200; b.hp = 110; }
      for (const b of this.buildings) if (BUILDINGS[b.kind]!.role === "wall" && b.y === 75 && b.x > 67) b.hp = 90;
    }
    if (tick % 4 === 0) for (let i = 0; i < 3; i++) this.shots.push({ id: this.ids++, kind: i ? ProjectileKind.arrow : ProjectileKind.fireArrow, owner: 1, start: tick, ticks: 26, from: [68 + hash(tick, i) * 8, 82, 2.6], to: [57 + hash(tick, i + 9) * 18, 70, 2.5] });
    if (tick % 70 === 0) this.shots.push({ id: this.ids++, kind: ProjectileKind.boulder, owner: 1, start: tick, ticks: 50, from: [72, 90, 5], to: [72.5, 75.5, 3.4] });
    if (tick % 70 === 50) {
      const target = this.buildings.findIndex((b) => BUILDINGS[b.kind]!.role === "wall" && b.y === 75 && b.x >= 70 && b.x < 77);
      if (target >= 0) {
        const [gone] = this.buildings.splice(target, 1);
        this.event(tick, EventKind.buildingDestroyed, (gone!.x + 0.5) * U, (gone!.y + 0.5) * U, gone!.kind, gone!.id);
        this.event(tick, EventKind.wallBreached, (gone!.x + 0.5) * U, (gone!.y + 0.5) * U, gone!.kind, gone!.id);
      }
    }
    if (tick % 30 === 5) {
      const victim = this.units.findIndex((u) => u.owner === 1 && u.anim !== Anim.die && UNITS[u.kind]!.class !== "siege");
      if (victim >= 0) this.units[victim]!.anim = Anim.die;
    }
    if (tick % 30 === 25) { const at = this.units.findIndex((u) => u.anim === Anim.die); if (at >= 0) this.units.splice(at, 1); }
  }
}
