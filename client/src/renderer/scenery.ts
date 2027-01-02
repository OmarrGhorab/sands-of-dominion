import { Feature, Terrain } from "../generated/interface";
import { INSTANCE, instance, writeInstance, type Instance } from "./batch";
import { coarse } from "./coarse";
import { clamp, hash, TILE } from "./scale";
import { Batches, type Stage } from "./stage";

const CHUNK = 16;

/** Plants, rocks, deposits and ruins. Each chunk keeps its instances packed; moving the camera only joins lists. */
export class Scenery {
  private readonly solid: Batches;
  private readonly far: Batches;
  /** Small things that would cost a shadow draw without anyone missing it. */
  private readonly small: Batches;
  private readonly chunks: number;
  /** Tiles in view, or not long out of it, with wild animals on them, and how many. They move, so they are not drawn here. */
  readonly game = new Map<number, number>();
  private readonly packed = new Map<number, Map<string, Float32Array>>();
  private dirty = new Set<number>();
  private shown = "";

  constructor(private readonly stage: Stage, private readonly occupied: (x: number, y: number) => boolean) {
    this.solid = new Batches(stage, stage.stillSurface);
    this.far = new Batches(stage, stage.stillSurface, true, 0, coarse);
    this.small = new Batches(stage, stage.stillSurface, false);
    this.chunks = Math.ceil(stage.ground.size / CHUNK);
  }

  /** Marks tiles whose plants must be redone. */
  touch(tiles: Iterable<number>): void {
    const { size } = this.stage.ground;
    for (const tile of tiles) this.dirty.add(((tile / size / CHUNK) | 0) * this.chunks + (((tile % size) / CHUNK) | 0));
  }

  redo(): void {
    this.packed.clear();
    this.shown = "";
  }

  update(): void {
    // From high up pebbles and tufts are less than a pixel.
    const far = this.stage.rig.currentZoom < this.stage.settings.simpler;
    if (!this.stage.rig.moved && this.dirty.size === 0 && this.shown) return;
    for (const chunk of this.dirty) this.packed.delete(chunk);
    const metres = CHUNK * TILE;
    const visible: number[] = [];
    for (let y = 0; y < this.chunks; y++) for (let x = 0; x < this.chunks; x++) {
      if (this.stage.rig.sees((x + 0.5) * metres, (y + 0.5) * metres, metres * 0.75 + 8)) visible.push(y * this.chunks + x);
    }
    const shown = `${far}:${visible.join()}`;
    const same = shown === this.shown && !visible.some((chunk) => this.dirty.has(chunk));
    this.dirty.clear();
    if (same) return;
    this.shown = shown;
    for (const batches of [this.solid, this.far, this.small]) batches.begin();
    for (const chunk of visible) {
      let lists = this.packed.get(chunk);
      if (!lists) this.packed.set(chunk, (lists = this.pack(chunk)));
      for (const [key, list] of lists) {
        if (key[0] !== "~") (far ? this.far : this.solid).get(key).append(list);
        else if (!far) this.small.get(key.slice(1)).append(list);
      }
    }
    for (const batches of [this.solid, this.far, this.small]) batches.end();
  }

  dispose(): void {
    for (const batches of [this.solid, this.far, this.small]) batches.dispose();
  }

  private pack(chunk: number): Map<string, Float32Array> {
    const { ground, settings } = this.stage;
    const lists = new Map<string, Instance[]>();
    const plants = settings.plants;
    const add = (key: string, x: number, z: number, size: number, over: Partial<Instance> = {}) => {
      const seed = hash(Math.round(x * 97), Math.round(z * 89));
      const list = lists.get(key) ?? [];
      lists.set(key, list);
      list.push(instance({ x, y: ground.heightAt(x, z) - 0.04, z, yaw: seed * Math.PI * 2, sx: size, sy: size * (0.9 + seed * 0.2), sz: size, seed, light: 0.9 + hash(Math.round(z * 31), Math.round(x * 17)) * 0.2, ...over }));
    };
    const [cx, cy] = [(chunk % this.chunks) * CHUNK, ((chunk / this.chunks) | 0) * CHUNK];
    for (let ty = cy; ty < Math.min(cy + CHUNK, ground.size); ty++) for (let tx = cx; tx < Math.min(cx + CHUNK, ground.size); tx++) {
      const tile = ty * ground.size + tx;
      const terrain = ground.terrain[tile]!;
      const feature = ground.feature[tile]!;
      const amount = ground.amount[tile]!;
      this.game.delete(tile);
      const roll = (salt: number) => hash(tile, salt);
      const spot = (salt: number): [number, number] => [(tx + 0.18 + roll(salt) * 0.64) * TILE, (ty + 0.18 + roll(salt + 50) * 0.64) * TILE];
      const plenty = clamp(amount / 160, 0.35, 1);
      if (this.occupied(tx, ty)) continue;
      switch (feature) {
        case Feature.palm: {
          add(`palm_${"abc"[(roll(1) * 3) | 0]}`, ...spot(2), 0.82 + roll(3) * 0.4);
          if (roll(4) < 0.45 * plants) add(`palm_${"abc"[(roll(5) * 3) | 0]}`, ...spot(6), 0.5 + roll(7) * 0.35);
          if (roll(8) < 0.6 * plants) add(roll(9) < 0.5 ? "bush_a" : "bush_b", ...spot(10), 0.7 + roll(11) * 0.5);
          break;
        }
        case Feature.tree:
          add(roll(1) < 0.5 ? "tree_a" : "tree_b", ...spot(2), 0.85 + roll(3) * 0.35);
          break;
        case Feature.bush:
          add(roll(1) < 0.5 ? "bush_a" : "bush_b", ...spot(2), 0.8 + roll(3) * 0.6);
          if (roll(4) < plants * 0.5) add("bush_b", ...spot(5), 0.5 + roll(6) * 0.4);
          break;
        case Feature.stone: add("stone_deposit", ...spot(1), 0.65 + plenty * 0.45); break;
        case Feature.iron: add("iron_deposit", ...spot(1), 0.65 + plenty * 0.45); break;
        case Feature.ruin: add(roll(1) < 0.5 ? "ruin_a" : "ruin_b", (tx + 0.5) * TILE, (ty + 0.5) * TILE, 1, { yaw: Math.floor(roll(2) * 4) * (Math.PI / 2) }); break;
        case Feature.game: this.game.set(tile, clamp(amount, 1, 3)); break;
      }
      if (feature !== Feature.none) continue;
      if (terrain < Terrain.rock && roll(60) < 0.2 * plants && this.byBuilding(tx, ty)) {
        add(["crate", "barrel", "bush_a", "bush_b", "barrel", "bush_a"][(roll(61) * 6) | 0]!, ...spot(62), 0.8 + roll(63) * 0.3);
        continue;
      }
      // Dressing that means nothing to the game: pebbles, tufts and reeds.
      if (terrain === Terrain.shallow) {
        if (this.byLand(tx, ty)) {
          for (let i = 0; i < 3; i++) if (roll(20 + i) < 0.4 * plants) this.reed(add, ...spot(30 + i), roll(40 + i));
          if (roll(25) < 0.22) add(`rock_${"abc"[(roll(26) * 3) | 0]}`, ...spot(27), 0.6 + roll(28) * 1);
        }
      } else if (terrain === Terrain.grass) {
        for (let i = 0; i < 2; i++) if (roll(20 + i) < 0.42 * plants) add(roll(i) < 0.5 ? "~bush_a" : "~bush_b", ...spot(30 + i), 0.28 + roll(40 + i) * 0.35);
        if (roll(23) < 0.06) add("rock_b", ...spot(24), 0.4 + roll(25) * 0.6);
      } else if (terrain === Terrain.sand || terrain === Terrain.dune) {
        if (roll(20) < 0.05 * plants) add("~bush_b", ...spot(21), 0.25 + roll(22) * 0.3);
        if (roll(23) < 0.1 * plants) add(`~rock_${"abc"[(roll(24) * 3) | 0]}`, ...spot(25), 0.2 + roll(26) * 0.4);
      } else if (terrain === Terrain.rock || terrain === Terrain.cliff) {
        if (roll(20) < 0.5) add(`rock_${"abc"[(roll(21) * 3) | 0]}`, ...spot(22), 0.5 + roll(23) * 1.5);
        if (this.byDrop(tx, ty) && roll(24) < 0.6) add("cliff_a", ...spot(25), 0.5 + roll(26) * 0.5, { yaw: Math.floor(roll(27) * 4) * 1.57 });
      }
    }
    return new Map([...lists].map(([key, list]) => {
      const data = new Float32Array(list.length * INSTANCE);
      list.forEach((made, i) => writeInstance(data, i * INSTANCE, made));
      return [key, data];
    }));
  }

  private reed(add: (key: string, x: number, z: number, size: number) => void, x: number, z: number, roll: number): void {
    const { ground } = this.stage;
    if (ground.waterAt(x, z) - ground.heightAt(x, z) < 0.55) add("reeds", x, z, 0.7 + roll * 0.6);
  }

  private byBuilding(x: number, y: number): boolean {
    return this.occupied(x + 1, y) || this.occupied(x - 1, y) || this.occupied(x, y + 1) || this.occupied(x, y - 1);
  }

  private byLand(x: number, y: number): boolean {
    const { ground } = this.stage;
    return !ground.isWater(x + 1, y) || !ground.isWater(x - 1, y) || !ground.isWater(x, y + 1) || !ground.isWater(x, y - 1);
  }

  private byDrop(x: number, y: number): boolean {
    const { ground } = this.stage;
    const here = ground.height[ground.tileAt(x, y)]!;
    return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => ground.height[ground.tileAt(x + dx!, y + dy!)]! - here > 3);
  }
}
