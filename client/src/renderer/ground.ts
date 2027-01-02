import { Terrain, TileRecord } from "../generated/interface";
import { records, type View } from "../game/view";
import { clamp, hash, HEIGHT_STEP, mix, TILE } from "./scale";

/** Vertices per tile side. The mesh, the shaders and every CPU lookup share this one grid. */
export const SUBDIVISIONS = 2;
const CELL = TILE / SUBDIVISIONS;
const DEPTHS: Partial<Record<number, number>> = { [Terrain.shallow]: 0.75, [Terrain.water]: 1.7, [Terrain.deep]: 3 };
/** The surface lies this far below the land around it. */
const WATER_DROP = 0.32;
/** Level of a grid point with no water nearby. */
export const NO_WATER = -1000;

/** Tiles of the map and the smooth surface built from them. */
export class Ground {
  readonly size: number;
  readonly side: number;
  readonly terrain: Uint8Array;
  readonly height: Uint8Array;
  readonly feature: Uint8Array;
  readonly amount: Uint8Array;
  /** Surface height and water level in metres, interleaved, `side` by `side`. */
  readonly surface: Float32Array<ArrayBuffer>;
  /** Height in metres of the highest tile so far. */
  highest = 0;

  constructor(size: number) {
    this.size = size;
    this.side = size * SUBDIVISIONS + 1;
    this.terrain = new Uint8Array(size * size);
    this.height = new Uint8Array(size * size);
    this.feature = new Uint8Array(size * size);
    this.amount = new Uint8Array(size * size);
    this.surface = new Float32Array(this.side * this.side * 2);
  }

  /** Applies the tiles in a view. Returns the changed tiles and whether the surface moved with them. */
  apply(view: View): { tiles: number[]; surface: boolean } {
    const tiles: number[] = [];
    let surface = view.tiles.count === this.size * this.size;
    const reshaped: number[] = [];
    for (const at of records(view.tiles)) {
      const tile = TileRecord.index(view.words, at);
      const terrain = TileRecord.terrain(view.words, at);
      const height = TileRecord.height(view.words, at);
      if (terrain !== this.terrain[tile] || height !== this.height[tile]) reshaped.push(tile);
      this.terrain[tile] = terrain;
      this.height[tile] = height;
      this.highest = Math.max(this.highest, height * HEIGHT_STEP);
      this.feature[tile] = TileRecord.feature(view.words, at);
      this.amount[tile] = TileRecord.amount(view.words, at);
      tiles.push(tile);
    }
    if (surface) this.rebuild(0, 0, this.size, this.size);
    else for (const tile of reshaped) {
      const x = tile % this.size;
      const y = (tile / this.size) | 0;
      this.rebuild(x - 2, y - 2, x + 3, y + 3);
      surface = true;
    }
    return { tiles, surface };
  }

  isWater(x: number, y: number): boolean {
    const terrain = this.terrain[this.tileAt(x, y)]!;
    return terrain >= Terrain.shallow && terrain <= Terrain.deep;
  }

  tileAt(x: number, y: number): number {
    return clamp(y, 0, this.size - 1) * this.size + clamp(x, 0, this.size - 1);
  }

  /** Surface height in metres at a scene position. */
  heightAt(x: number, z: number): number {
    return this.sample(x, z, 0);
  }

  /** Height of whatever a boat, a shadow or the pointer rests on: water where there is some. */
  topAt(x: number, z: number): number {
    return Math.max(this.sample(x, z, 0), this.sample(x, z, 1));
  }

  waterAt(x: number, z: number): number {
    return this.sample(x, z, 1);
  }

  private sample(x: number, z: number, channel: 0 | 1): number {
    const gx = clamp(x / CELL, 0, this.side - 1);
    const gz = clamp(z / CELL, 0, this.side - 1);
    const ix = Math.min(gx | 0, this.side - 2);
    const iz = Math.min(gz | 0, this.side - 2);
    const at = (iz * this.side + ix) * 2 + channel;
    const s = this.surface;
    const row = this.side * 2;
    return mix(mix(s[at]!, s[at + 2]!, gx - ix), mix(s[at + row]!, s[at + row + 2]!, gx - ix), gz - iz);
  }

  private rebuild(x0: number, y0: number, x1: number, y1: number): void {
    const last = this.side - 1;
    for (let j = clamp(y0 * SUBDIVISIONS, 0, last); j <= clamp(y1 * SUBDIVISIONS, 0, last); j++) {
      for (let i = clamp(x0 * SUBDIVISIONS, 0, last); i <= clamp(x1 * SUBDIVISIONS, 0, last); i++) this.point(i, j);
    }
  }

  private point(i: number, j: number): void {
    const x = i / SUBDIVISIONS;
    const y = j / SUBDIVISIONS;
    // Tiles touching this point: one inside a tile, two on an edge, four on a corner.
    const left = Math.ceil(x) - 1;
    const top = Math.ceil(y) - 1;
    const right = Math.floor(x);
    const bottom = Math.floor(y);
    let low = Infinity;
    let high = -Infinity;
    let sum = 0;
    for (const ty of [top, bottom]) {
      for (const tx of [left, right]) {
        const h = this.height[this.tileAt(tx, ty)]!;
        low = Math.min(low, h);
        high = Math.max(high, h);
        sum += h;
      }
    }
    // Gentle steps become slopes. A big step keeps its upper edge and falls within the lower tile: a cliff.
    let land = (high - low <= 3 ? sum / 4 : high) * HEIGHT_STEP;

    let level = NO_WATER;
    let depth = 0;
    let dune = 0;
    let weight = 0;
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    for (let ty = cy - 2; ty <= cy + 2; ty++) {
      for (let tx = cx - 2; tx <= cx + 2; tx++) {
        const tile = this.tileAt(tx, ty);
        const terrain = this.terrain[tile]!;
        const w = Math.max(0, 1.5 - Math.abs(tx + 0.5 - x)) * Math.max(0, 1.5 - Math.abs(ty + 0.5 - y));
        weight += w;
        depth += w * (DEPTHS[terrain] ?? 0);
        if (terrain === Terrain.dune) dune += w;
        if (DEPTHS[terrain] !== undefined) level = Math.max(level, this.height[tile]! * HEIGHT_STEP - WATER_DROP);
      }
    }
    depth /= weight;
    dune /= weight;
    if (depth > 0) land -= depth * (0.85 + 0.3 * hash(i, j));
    if (dune > 0) land += dune * (0.35 * Math.sin(x * 0.55 + y * 0.21) + 0.2 * Math.sin(y * 0.8 - x * 0.3) + 0.3);
    const at = (j * this.side + i) * 2;
    this.surface[at] = land;
    this.surface[at + 1] = level;
  }
}
